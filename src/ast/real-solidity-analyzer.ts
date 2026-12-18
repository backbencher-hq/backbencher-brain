/**
 * Author: Muhammad Ishaq Khan
 *
 * Solidity analyzer. Walks the tree-sitter-solidity tree and publishes the declarations a contract
 * project depends on — contracts, interfaces, libraries, structs, enums, events, errors, modifiers,
 * functions, state variables and constants — plus the dependency edges between them. It is the family's
 * reference lane for `implements` and for the reserved-token / primitive-type guards the other lanes
 * copied.
 *
 * Relationship types it covers (all ten): contains, calls, references, uses, extends, implements,
 * instantiates, overrides, exports, imports.
 * Grammar: `wasm/tree-sitter-solidity.wasm` (pinned; grammar probes under
 * validation/m14/fixtures/solidity/).
 *
 * Where the rest of the lane lives: docs/analyzers/solidity.md · spec
 * script/m14/spec/solidity-completeness.json · fixtures validation/m14/fixtures/solidity/ · validation
 * validation/m14/results/ and validation/m14/verification/SOLIDITY-FIX.md.
 *
 * WHEN THIS FILE CHANGES, EDIT THESE TOO — a change here that skips them publishes a contract nobody
 * updated: `src/ast/solidity-reserved-tokens.ts` (the keyword/primitive/refused-name tables the guards
 * below read; a new guard almost always adds a row there) · `src/ast/engine.ts` and
 * `src/ast/project-index.ts` (the shared parse/context types) · the sibling analyzers that copied this
 * lane's `implements` and reserved-token reading (a clause change must be mirrored or the family
 * diverges) · `script/m14/spec/solidity-completeness.json` ·
 * `validation/m14/fixtures/solidity/*.expectation.json` · `script/m14/completeness-inventory.ts`
 * (Lead-owned: this lane's requiredKinds/docs rows) · `docs/analyzers/solidity.md`.
 */
import type { Node } from "web-tree-sitter"
import { ASTEngine } from "./engine"
import { fileClaimForTarget } from "./file-claim"
import { isReservedTarget, isPrimitiveTypeToken, ENGINE_FUNCTION_NAMES, EVM_BUILTIN_NAMES, STORE_REFUSED_SYMBOL_NAMES } from "./solidity-reserved-tokens"
import { applySolidityRemapping, findSolidityRemappingRoot, readSolidityRemappings } from "./solidity-remappings"
import { buildResolutionTables } from "./project-index"
// SOL-W8 (depth campaign, D7 CLAIMED): the fleet BINDING_SEP. A function-scope binding has no
// published declaration in this lane, so the family's claim is the SPELLING that can never be a
// declaration: `<declaring callable>\u0000<binding name>` + metadata.localBinding. The gate verifies
// the spelling and prints it in its own `bindOK` column — it is NEVER folded into `resolved`.
import { BINDING_SEP } from "./types"

/**
 * Solidity analyzer.
 *
 * Contract notes that are not obvious from the code. Each is a ruling, and each
 * names the measurement or the grammar line that forced it. Several were settled
 * by reading the vendored `grammar.js` rather than by writing Solidity and hoping
 * the tree looked the way memory said it would — which is section 5.4's "your own
 * instruments will lie to you", applied to the obvious failure mode of trusting a
 * language model about a language it cannot parse.
 *
 * ── THE SHAPE, AS MEASURED ────────────────────────────────────────────────────
 * Every construct below was read off the wired bytes with
 * `script/m60/solidity-type-census.ts`, over all 389 production files of
 * solidity@32b5b8c4 (OpenZeppelin/openzeppelin-contracts), draw digest
 * c1531019: 0 damaged files, 0 ERROR nodes, 0 MISSING nodes, and 112 of the 124
 * declared named types exercised. Three claims in the lane's handoff were WRONG
 * and are corrected here by the number that replaces them:
 *
 *   · "27 never-exercised named types" is a property of the 60-file DRAW, not of
 *     the corpus. Over the full 389-file production corpus it is 12.
 *   · "the corpus under-represents Yul" is FALSE, and had it been believed the
 *     lane would have been built wrong. OpenZeppelin is assembly-heavy: 2,800
 *     `yul_function_call`, 2,819 `yul_identifier`, 2,640 `yul_path`, 447
 *     `assembly_statement`. Yul is a first-class sub-language HERE and is
 *     analysed as one, including its own functions, variables, calls, paths and
 *     loops. Evidence: `validation/m60/results/solidity-type-census.json`.
 *   · "0 damage" was measured on the 60-file draw; it also holds on all 389.
 *
 *  - SOL-1  THE FILE IS THE MODULE, AND THE EXTENSION STAYS. A `.sol` file is a
 *    compilation unit holding SEVERAL top-level contracts — OpenZeppelin's
 *    `AccessControl.sol` holds `AccessControl` AND `AccessControlEnumerable`
 *    (measured: 389 files, 325 `contract_declaration`, 75 `interface_declaration`,
 *    65 `library_declaration`), so there is no single declaration to name the
 *    file. bash BD2 / PowerShell PS1's ruling is adopted: the module is a real
 *    symbol named after its own basename WITH the extension. No Solidity
 *    identifier can contain a `.`, so `AccessControl.sol` cannot collide with a
 *    project name, and it is machine-path-free so the index fingerprint is
 *    stable. NAMED LIMITATION: two files sharing a basename in different
 *    directories produce the same module name — inherited from bash and
 *    PowerShell, measured and declared in
 *    `docs/analyzers/solidity.md` §Verified limitations, not
 *    hidden.
 *
 *  - SOL-2  DECLARATION / REFERENCE / CALL / READ. A DECLARATION is a symbol; a
 *    type MENTION is a `uses` edge; a call is a `calls` edge. The fourth
 *    question — what is a READ — has the answer "an `identifier` whose PARENT is
 *    an `expression`", which is the grammar's own primary-expression position
 *    (grammar.js:805 `_primary_expression`). Stating it POSITIONALLY rather than
 *    as a name list is what keeps it honest: every declaration name in Solidity
 *    is the `name:` FIELD of its declaration node, so a declaration name can
 *    never sit under an `expression` and the two classes cannot overlap. The
 *    name-list version would have needed ~40 suppressions and would still have
 *    leaked. Measured consequence: 37,467 `identifier` nodes in the corpus, and
 *    the read pass claims only the ones in that position.
 *
 *  - SOL-3  THE PUBLIC STATE-VARIABLE GETTER IS PUBLISHED UNDER ITS REAL NAME,
 *    `bal()`. `uint256 public bal;` makes the compiler synthesise a getter that
 *    appears NOWHERE in the source, and the decision is which of three shapes to
 *    give it. The first draft chose "record it in the symbol's metadata and do not
 *    publish it", on the reasoning that a duplicate `bal` would collide with the
 *    state variable invisibly. MEASUREMENT KILLED THAT DRAFT: `parseFile` returns
 *    every symbol with `metadata: undefined`, because pool-worker.ts drops the
 *    whole object at the worker boundary — the same seam that cost the PowerShell
 *    lane its `is_static = 0` and its `annotations = null`. So "record it in
 *    metadata" was a decision the store never received, which is structurally the
 *    same failure as the PowerShell lane's pin record claiming 8 patches against
 *    bytes containing 7: an artifact agreeing with itself and disagreeing with what
 *    ships.
 *
 *    What ships instead: the getter is a real symbol, named with its EXTERNAL
 *    SIGNATURE `bal()`. A Solidity identifier cannot contain `(`, so this name can
 *    never collide with the state variable `bal`, with a function, or with
 *    anything else — the collision the first draft was avoiding does not exist
 *    under this spelling. It is navigable (`bb_graph`, search, the `contains` tree
 *    from the contract), and a `references` edge from the variable to the getter
 *    makes the pair a walk rather than two adjacent rows. It is a leaf of the call
 *    graph, which is CORRECT: a public getter has no in-repo caller unless the repo
 *    calls it. `metadata.getterSynthesised` is still set, because a pre-store
 *    consumer can use it — it is simply not what makes the fact true.
 *    352 `state_variable_declaration` nodes in the corpus; the public ones are
 *    counted as `getterSymbols` in the surface artifact.
 *
 *  - SOL-4  `constructor` IS WRITTEN IN THE SOURCE. `constructor_definition` has
 *    NO `name:` field — but unlike PowerShell's `Deployment(...)`, Solidity
 *    writes the literal keyword `constructor`, so the name is READ off the first
 *    token, not synthesised, and the line is the real name line with no null-line
 *    handling. `fallback_receive_definition` is ONE rule covering both `receive`
 *    and `fallback` (grammar.js:830) and is split by the same token read;
 *    11 occurrences in the corpus.
 *
 *  - SOL-5  `is` IS NOT ALWAYS `extends`. Solidity has ONE heritage construct:
 *    `contract C is A, B`. There is no `interface` keyword in the heritage list,
 *    so the tree does NOT say which relationship kind each ancestor is — that
 *    distinction lives in the ANCESTOR'S OWN DECLARATION. The rule: an ancestor
 *    bound to an `interface_declaration` in the same file is `implements`;
 *    everything else is `extends`. 544 `inheritance_specifier` occurrences in the
 *    corpus; the split is reported per-kind in
 *    `validation/m60/results/solidity-surface.json`. NAMED LIMITATION: an
 *    interface declared in ANOTHER file of the same project resolves as
 *    `extends`, because a per-file analyzer cannot see it. That is a wrong KIND,
 *    not a missing edge, and it is counted and reported as
 *    `implementsCrossFileUnresolved` rather than papered over.
 *
 *  - SOL-6  NOTHING IS EMITTED FROM A RECOVERY REGION — AND A RECOVERY REGION IS
 *    A RANGE OF SOURCE LINES, NOT AN ERROR NODE'S SUBTREE. bash BD5, extended.
 *    The first version skipped an ERROR/MISSING node's descendants, and the
 *    fixture written to test it proved the rule was too narrow: on
 *
 *        function good() public pure returns (uint256) { return 1; }
 *        this is not ) valid solidity ( at all
 *        function alsoGood() public pure returns (uint256) { return 2; }
 *
 *    the parser emits `ERROR` covering only `is not ) valid solidity ( at` and
 *    a MISSING `;`. The tokens `this` and `all` are SIBLINGS of that ERROR node,
 *    outside its subtree, so the subtree rule let both through and the file
 *    published a symbol named `all` and a type reference `this` — the parser's
 *    guess about garbage, stored as graph fact. What is actually unrecoverable is
 *    the SOURCE LINE, not the node: once a line is inside a recovery region the
 *    parser is inventing, and anything it reports there is an invention. So the
 *    rule is: pre-pass the tree for ERROR/MISSING line spans, and refuse any
 *    symbol or relationship whose line falls in one. Cost is one O(n) pre-pass and
 *    an O(1) Set lookup per emit.
 *    The corpus is 0% damaged so this is defensive, and the fixture
 *    `recovery-regions-sol6` forces an ERROR on purpose — otherwise a green
 *    0-damage corpus would leave the rule untested, which is how it stayed too
 *    narrow through a full surface measurement.
 *
 *  - SOL-7  A GLOBAL'S MEMBERS ARE NOT PROJECT MEMBERS. `msg.sender` parses as a
 *    `member_expression` with `object:`/`property:` fields, so the naive
 *    member-read pass publishes `uses -> sender` for a name no project can
 *    declare. `msg`, `block`, `tx`, `super`, `this` are NOT grammar tokens — the
 *    grammar declares 262 alphabetic anonymous tokens and none of these five is
 *    among them, and `externals` is an empty array — so GLOBAL_OBJECTS is a
 *    DECLARED set, sourced to Solidity's Global Variables page, and is labelled
 *    as declared in the source so nobody later reads it as measured. The member
 *    READ of a global is silent; a CALL through one is not — `this.f()` and
 *    `super.f()` are real calls to real overridable functions and keep their
 *    `calls` edge.
 *
 *  - SOL-8  AN EVM BUILTIN IS NOT A CALL. `yul_function_call`'s `function:` field
 *    is `choice(yul_identifier, yul_evm_builtin)` (grammar.js:442), so `add(1,2)`
 *    in assembly is an OPCODE, not a function, and `calls -> add` would put 2,800
 *    rows naming a name no Solidity identifier can hold. Skipped, and the EVM
 *    builtins are `internal_silent` in the F9 spec with this reason. The skip is
 *    LOSSLESS because the lexer makes it so: a bare `add` in Yul is always lexed
 *    `yul_evm_builtin`, so a user-defined Yul function can never be named `add`.
 *
 *  - SOL-9  THE CALLEE RESOLVER MUST BE GENERAL, BECAUSE THE GRAMMAR SAYS SO.
 *    The intuitive model of a Solidity call target is `identifier` or
 *    `member_expression`. The tree refutes it:
 *      · `t.call{value: 1}("")` parses as `call_expression` → `function:` →
 *        `expression` → **`struct_expression`** (grammar.js:801 places
 *        `struct_expression` in `_expression`; grammar.js:53 declares it
 *        conflicting with `layout_specifier`). 33 `call_struct_argument` and 13
 *        `struct_expression` occurrences exist in the corpus.
 *      · `payable(t).transfer(x)` puts a `payable_conversion_expression` under
 *        the member's `object:`. 2 occurrences.
 *    A resolver written to the intuitive model publishes NO callee for every
 *    option-bearing and payable-converted call in the language. So
 *    `calleeNameOf` descends through those wrappers and STOPS at the first
 *    name-bearing node, which is what makes it O(wrapper depth) per site rather
 *    than O(subtree) per call.
 *
 *  - SOL-10 TWO STRUCT LITERAL SPELLINGS, BOTH REAL. `S({a: 1})` is a
 *    `call_expression` with `call_struct_argument` children (named arguments);
 *    `S { a: 1 }` is a `struct_expression` with `struct_field_assignment`
 *    children (the pre-0.8.8 form). Both name a struct constructor and both
 *    yield a `calls` edge — which is the payoff of SOL-9's generality. Neither is
 *    the other: the 33 and the 13 are disjoint corpus counts.
 *
 *  - SOL-11 `overrides` IS `inferred`, AND THE LANGUAGE HELPS MORE THAN
 *    POWERSHELL'S DID. Solidity HAS the keyword — `override_specifier`, 394
 *    occurrences — so WHICH bases are overridden is settled by the tree. The
 *    TARGET is not: it is the same-named member inside the named base, located by
 *    matching. PowerShell's and csharp's ruling carries: a match is an inference
 *    and calling it `structural` would overstate it. When the base is not declared
 *    in the same file NO `overrides` edge is emitted — a fabricated target sits at
 *    zero `unknownTargets` while being wrong, which is exactly the failure the
 *    `isPlausibleSymbolName` note describes — so instead the function carries
 *    `metadata.overrideExternal: true` and a `references` edge to the base, and
 *    `overridesUnresolved` is reported in the surface artifact rather than
 *    hidden.
 *
 *  - SOL-12 `exports` HAS NO CONSTRUCT IN SOLIDITY, AND THE EDGE IS STILL
 *    EMITTED — as the compilation-unit surface, not as a statement. `exports` is
 *    one of the ontology's ten kinds, and a lane that silently omits it has a
 *    hole in the matrix. The reading: a `.sol` file's entire top-level surface is
 *    compiled into that unit's artifacts, and `solc` emits an ABI and an
 *    abstraction for every contract in the source unit, so every top-level
 *    declaration IS what this file offers its importers. Tier `structural` — the
 *    tree states which declarations are at file scope and which are members.
 *    Recorded as a design decision in the F9 spec, not as a silent absence.
 *
 * Complexity envelope (M60 R6): ONE iterative DFS with an explicit
 * `{node, exit}` stack (no recursion whose depth is input-bounded), a frame stack
 * whose depth is declaration nesting depth, a Map symbol dedupe keyed
 * `owner\u0000name\u0000kind`, a Set PER-SITE relationship dedupe (the line is in
 * the key, so two call sites of one callee are two rows), and descendant
 * searches that stop at the first hit. `overrides` resolution is a single pass
 * after the walk, because a base may be declared AFTER its subclass in source
 * order — legal, and the corpus does it. Measured by
 * `script/m60/solidity-surface-measure.ts`.
 *
 * ZERO REGEX — the policy, and the three helpers that satisfy it. Same policy as
 * PowerShell PS: NO REGEX IN THIS FILE DECIDES A FACT. Every symbol,
 * relationship, type and parameter is read off the AST. The character loops below
 * normalise AST-derived text (a basename, an import path, a quoted literal) and
 * are spelled out so `isSpaceCode` matches JavaScript's `\s` exactly rather than
 * the `c <= 32` approximation that silently stops matching NBSP. Enforced by
 * `script/m60/solidity-zero-regex.ts`, which COUNTS this file's own source, FAILS
 * if a regex returns, AND asserts the three helpers are still present — because a
 * zero-regex gate is trivially satisfiable by deleting the work, and a green
 * "zero regex" meaning "nothing left to be wrong about" is the vacuous pass this
 * repo refuses elsewhere.
 */

/**
 * JavaScript's `\s`, exactly: whitespace, line terminators and the Unicode
 * separators. Spelled out rather than approximated — `/[\s]/` also matches NBSP
 * and U+FEFF, and a `c <= 32` test would silently stop matching both.
 */
const isSpaceCode = (code: number): boolean =>
  code === 32 || (code >= 9 && code <= 13) ||
  code === 0xa0 || code === 0x1680 || (code >= 0x2000 && code <= 0x200a) ||
  code === 0x2028 || code === 0x2029 || code === 0x202f || code === 0x205f ||
  code === 0x3000 || code === 0xfeff

/**
 * F9 — could this string be a SYMBOL NAME at all?
 *
 * The question PowerShell's F9 asks, asked of Solidity text, and used to DROP an
 * edge rather than to keep one. Solidity identifiers are
 * `[A-Za-z_$][A-Za-z0-9_$]*`, so a `.` is not an identifier character — but the
 * MODULE symbol is `AccessControl.sol` and SOL-3's synthesised getter is `bal()`,
 * and both name real stored symbols. Rather than special-case either, `.`, `(` and
 * `)` are admitted here, and this test is applied only to edge TARGETS, never to a
 * declaration name. A target carrying a newline, a quote, a space or a brace names
 * nothing resolvable, and it would sit at zero `unknownTargets` for exactly as long
 * as it existed — the same invisibility the PowerShell here-string targets had.
 *
 * Admitting `(`/`)` is safe here precisely because no target is derived from
 * arbitrary source text: every target is an `identifier`'s text, a keyword the
 * analyzer refused earlier, or one of the two names the analyzer synthesises
 * itself (the module basename, a getter signature). MEASURED — with `(` refused the
 * SOL-3 `references bal -> bal()` edge was dropped by this very gate, so the getter
 * was published as a symbol and then never linked to the variable it reads, which
 * is the half of SOL-3 that makes it navigable.
 */
const isPlausibleSymbolName = (name: string): boolean => {
  if (name.length === 0) return false
  for (let i = 0; i < name.length; i++) {
    const c = name.charCodeAt(i)
    const ok =
      (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) ||
      c === 95 /* _ */ || c === 36 /* $ */ || c === 46 /* . */ ||
      c === 40 /* ( */ || c === 41 /* ) */
    if (!ok) return false
  }
  return true
}

/** `/^\s+/` — leading whitespace, so an indented keyword still compares equal. */
const skipLeadingSpace = (text: string): string => {
  let i = 0
  while (i < text.length && isSpaceCode(text.charCodeAt(i))) i++
  return text.slice(i)
}

/** One layer of matching surrounding quotes: `"` is 34 and `'` is 39. */
const unquote = (text: string): string => {
  if (text.length < 2) return text
  const first = text.charCodeAt(0)
  if (first !== 34 && first !== 39) return text
  if (text.charCodeAt(text.length - 1) !== first) return text
  return text.slice(1, -1)
}

/**
 * SOL-7 — the EVM global scope. DECLARED, not derived: the vendored grammar
 * declares 262 alphabetic anonymous tokens and none of these five is among them,
 * and `externals` is an empty array, so the grammar cannot answer this. Sourced
 * to Solidity's "Global Variables and Functions" page and labelled as declared so
 * nobody later reads the array as measured.
 *
 * `abi`, `type`, `gas`, `addmod`, `mulmod` are engine-supplied too but are
 * grammar keywords or EVM builtins, already covered by the reserved-target gate;
 * deliberately NOT duplicated here.
 */
const GLOBAL_OBJECTS = new Set(["msg", "block", "tx", "super", "this"])

/**
 * THE LANGUAGE'S NAMESPACES — objects whose members are BUILT-IN SURFACE, never project members.
 *
 * Distinct from `GLOBAL_OBJECTS` because the two answer different questions. A global (`msg`, `block`)
 * carries FIELDS the language defines. A namespace (`abi`, `type`) carries FUNCTIONS the language
 * defines, and the namespace NAME itself is not a value at all — `abi.decode(...)` reads no variable.
 *
 * MEASURED on the OpenZeppelin store: `uses -> "abi"` (1 row, `SignatureChecker.sol:155`) survived every
 * other guard because `abi` was absent from `GLOBAL_OBJECTS`, so `abi.decode(...)`'s RECEIVER was
 * published as a project name. `type(...)` was already handled on its own path; it is listed here so the
 * two namespace spellings cannot diverge.
 */
const NAMESPACE_OBJECTS = new Set(["abi", "type"])

/**
 * The BUILTIN conversion functions that yield an `address` value. A member read off one of these is a
 * member of the LANGUAGE's `address` type (`.balance`, `.code`, `.codehash`, `.transfer`, …), never a
 * project declaration — see `isEngineMemberObject`. Deliberately only these two: widening this set to
 * every call would silently swallow real member reads off project function results.
 */
const ADDRESS_CASTS = new Set(["address", "payable"])

/**
 * The DECLARED TYPES whose members are the language's `address` surface. Closed on purpose: a variable
 * of one of these types can only offer `.balance`, `.code`, `.codehash`, `.transfer`, `.send`, `.call`,
 * `.delegatecall`, `.staticcall` — all language members, none resolvable to a project declaration.
 *
 * THIS IS TYPE TEXT, NOT A NODE-TYPE TABLE. Every string here is compared against
 * `declaredVariableTypes`, which is filled from `typeTextOf(...)` — a DECLARED TYPE's spelling — and
 * never against `node.type`. Naming it `*_TYPES` made the grammar auditor read it as a node-type
 * table and report a finding; the fix is to say what the set actually holds, not to shrink it.
 */
const ADDRESS_TYPE_TEXTS: ReadonlySet<string> = new Set(["address", "payable"])

/**
 * The ONE type text that is a SOURCE SPELLING rather than a single type name.
 *
 * Solidity writes a payable address as TWO source words, `address payable`, and the grammar keeps both
 * in ONE `primitive_type` node whose `.text` is the whole phrase (measured: `primitive_type`'s direct
 * children are the anonymous tokens `address` and `payable`, so the node is composite by construction).
 * `typeTextOf` returns that text VERBATIM for this shape — its `user_defined_type` shortcut does not
 * fire on `address payable`, so the value falls through to `skipLeadingSpace(node.text).trim()`.
 *
 * So this is a real, reachable input to the guard below and it is NOT a node type: the pinned
 * `tree-sitter-solidity.wasm` declares no node named `address payable`. It is kept separate from
 * `ADDRESS_TYPE_TEXTS` so the two claims stay distinguishable — one is a type-name set, this is a
 * recognised multi-word spelling — and so a future reader cannot "tidy" them back into one set and
 * re-create a node-type claim the grammar does not support.
 */
const ADDRESS_PAYABLE_SOURCE_SPELLING = "address payable"

/** The DECLARED-TYPE TEXT predicate: a single type name, or the two-word payable-address spelling. */
const isAddressTypeText = (text: string): boolean =>
  ADDRESS_TYPE_TEXTS.has(text) || text === ADDRESS_PAYABLE_SOURCE_SPELLING

/**
 * The node types whose `parameter` children are already collected by `openFrame` via
 * `collectParameters`. ANY OTHER parent means the parameter is a try-clause named return, which is a
 * function-scope binding the frame must learn about for an assembly or selector read to be claimed.
 */
const CALLABLE_PARAMETER_OWNERS = new Set([
  "function_definition",
  "constructor_definition",
  "fallback_receive_definition",
  "modifier_definition",
  "event_definition",
  "error_definition",
])

// SOL-8 — `EVM_BUILTIN_NAMES` (the opcodes the grammar spells `yul_evm_builtin`)
// now lives in `./solidity-reserved-tokens` beside the other tables the guards read,
// because the truth oracle must skip exactly the same names and one shared table is
// the only way two instruments cannot drift. See that module's doc for the rule.

export class RealSolidityAnalyzer implements ASTEngine.LanguageAnalyzer {
  analyze(
    rootNode: Node,
    content: string,
    filePath: string,
    context?: ASTEngine.AnalyzeContext,
  ): ASTEngine.ParseResult & { metadata: Partial<ASTEngine.FileMetadata> } {
    // SOL-21 — OPTIONAL project knowledge. Absent means the per-file contract, which is
    // byte-for-byte what this analyzer did before the index existed.
    const projectIndex = context?.projectIndex
    let inheritanceKindsResolvedProjectWide = 0
    // SOL-6 — every SOURCE LINE the parser had to invent. Collected in one
    // pre-pass before the walk; consulted by both emit helpers.
    /** The node types a NatSpec comment may document. Declared once, here, because
     *  SOL-16 needs it and a second copy would be a second thing to forget. */
    /** SOL-18 — declared type name -> "contract" | "interface" | "library". */
    const typeKindByName = new Map<string, string>()
    const DECLARATION_NODE_TYPES = new Set([
      "contract_declaration", "interface_declaration", "library_declaration",
      "function_definition", "modifier_definition", "constructor_definition",
      "fallback_receive_definition", "struct_declaration", "enum_declaration",
      "event_definition", "error_declaration", "user_defined_type_definition",
      "state_variable_declaration", "variable_declaration",
    ])

    /**
     * SOL-23 — cross-check NatSpec AGAINST THE SIGNATURE.
     *
     * SOL-16 reads the documentation; this asks whether the documentation is TRUE. A
     * `@param` naming a parameter that does not exist, or a parameter with no `@param`,
     * is a real defect in the source — and it is the one class of NatSpec finding that
     * is fully decidable per file, because both halves are in the same tree.
     *
     * THE THREE VERDICTS, kept separate because they are different failures with
     * different owners:
     *
     *   undocumented-parameter  a parameter with no `@param`. Usually benign — plenty
     *     of code documents only the interesting ones.
     *   over-documented-parameter  a `@param` naming nothing. This one is a real error:
     *     the documentation describes a parameter the function does not have, and a
     *     reader following it will look for an argument that is not there.
     *   return-documented-without-return  a `@return` on a function that returns
     *     nothing. Also a real error, and the mirror of over-documented-parameter.
     *
     * Reported as COUNTS plus samples rather than as relationships. This is a finding
     * ABOUT the code, not a fact about the graph's shape: there is no second symbol and
     * no second file for an edge to connect, and inventing an edge to a parameter that
     * may not exist would put a target in the graph that no project declares — the
     * exact shape SOL-19 exists to refuse.
     *
     * Zero regex: the tag scan reads a leading `@` and takes the run of tag characters,
     * then the whitespace-delimited name after it. `@custom:` and friends fall out of
     * the same walk with no list to maintain.
     */
    const natSpecParamCheck = (
      doc: string,
      paramNames: string[],
      hasReturn: boolean,
    ): { undocumented: string[]; overDocumented: string[]; returnWithoutReturn: boolean } => {
      const undocumented = paramNames.filter((n) => n !== "")
      const overDocumented: string[] = []
      let returnWithoutReturn = false
      const documented = new Set<string>()
      for (const line of doc.split("\n")) {
        const t = line.trim()
        if (!t.startsWith("@")) continue
        let end = 1
        while (end < t.length) {
          const c = t.charAt(end)
          if (c === " " || c === "\t") break
          end++
        }
        const tag = t.slice(0, end)
        // `@param x …` names a parameter; the name runs to the next whitespace.
        if (tag === "@param") {
          let rest = end
          while (rest < t.length && (t.charAt(rest) === " " || t.charAt(rest) === "\t")) rest++
          let nameEnd = rest
          while (nameEnd < t.length && t.charAt(nameEnd) !== " " && t.charAt(nameEnd) !== "\t") nameEnd++
          const nm = t.slice(rest, nameEnd)
          if (nm === "") continue
          documented.add(nm)
          if (!paramNames.includes(nm)) overDocumented.push(nm)
        } else if (tag === "@return") {
          if (!hasReturn) returnWithoutReturn = true
        }
      }
      for (const n of documented) {
        const at = undocumented.indexOf(n)
        if (at >= 0) undocumented.splice(at, 1)
      }
      return { undocumented, overDocumented, returnWithoutReturn }
    }

    /**
     * SOL-22 — read the licence identifier off the file's first comment run.
     *
     * Solidity's own convention is `SPDX-License-Identifier: <id>`, and the grammar's
     * `comment` node holds the text verbatim, so the marker is found by scanning for the
     * literal rather than by matching a shape — no regex, consistent with this lane.
     * Only the FIRST run is considered, because a licence is a file-level statement and
     * a licence buried on line 400 is a remark that happens to contain the word.
     */
    const readSolcLicence = (root: Node): string | null => {
      const run: Node[] = []
      for (let i = 0; i < root.namedChildCount; i++) {
        const c = root.namedChild(i)
        if (!c) continue
        if (c.type === "comment") { run.push(c); continue }
        break
      }
      for (const c of run) {
        const text = readNatSpec(c.text).text
        if (text === "") continue
        for (const line of text.split("\n")) {
          const t = line.trim()
          if (!t.startsWith("SPDX-License-Identifier:")) continue
          const id = t.slice("SPDX-License-Identifier:".length).trim()
          if (id !== "") return id
        }
      }
      return null
    }

    /**
     * SOL-16 — NATSPEC. The language's documentation system, and this lane read NONE
     * of it: 5,254 `comment` nodes over the 389-file corpus, zero reaching a symbol.
     * Solidity's `///` line form and its slash-star block form are exactly what the
     * TypeScript lane extracts from JSDoc, so their absence was the single largest
     * depth gap between the two analyzers.
     *
     * ATTACHMENT, measured rather than assumed. A comment's `prevNamedSibling` is
     * NULL and its index in `parent.children` is -1, so the obvious "the comment
     * before this declaration" join does not exist. Its `nextNamedSibling` IS the
     * declaration it documents. Solidity attaches documentation to what FOLLOWS it,
     * which is also why the two forms can be told apart from position alone.
     *
     * MARKERS ARE STRIPPED WITH `startsWith`/`slice`, never a regex — this lane's
     * zero-regex gate is a real gate, and documentation parsing is exactly where a
     * whitespace-and-star matcher would have crept in and quietly become the
     * analyzer's first regular expression.
     */
    const readNatSpec = (raw: string): { text: string; kind: string } => {
      const lines = raw.split("\n")
      const out: string[] = []
      let sawNatspec = false
      for (const line of lines) {
        let t = line
        while (t.length > 0 && t.charAt(0) === " ") t = t.slice(1)
        // Block form, with a leading star on each continuation line for alignment.
        if (t.startsWith("*/")) t = t.slice(2)
        else if (t.startsWith("/**")) { t = t.slice(3); sawNatspec = true }
        else if (t.startsWith("///")) { t = t.slice(3); sawNatspec = true }
        else if (t.startsWith("//")) t = t.slice(2)
        else if (t.startsWith("*")) t = t.slice(1)
        if (t.startsWith(" ")) t = t.slice(1)
        out.push(t)
      }
      while (out.length > 0 && out[out.length - 1].trim() === "") out.pop()
      while (out.length > 0 && out[0].trim() === "") out.shift()
      return {
        text: out.join("\n").trim(),
        kind: sawNatspec ? (raw.indexOf("/**") === 0 ? "natspec-block" : "natspec-line") : "line",
      }
    }
    /** The `@tag` on each line, in order. NatSpec's structured payload, read
     *  mechanically: a line whose first non-space character is `@` contributes the
     *  run of tag characters. No regex, and no hand list of NatSpec tags — an
     *  unknown `@custom:` tag is reported like any other rather than dropped. */
    const natSpecTags = (text: string): string[] => {
      const tags: string[] = []
      for (const line of text.split("\n")) {
        const t = line.trim()
        if (!t.startsWith("@")) continue
        let end = 1
        while (end < t.length) {
          const c = t.charAt(end)
          if (c === " " || c === "\t") break
          end++
        }
        tags.push(t.slice(0, end))
      }
      return tags
    }
    /**
     * node id -> documentation for the declaration a comment documents, ACCUMULATED.
     *
     * A run of `///` lines is NOT one comment node: `/// @notice …`, `/// @dev …`,
     * `/// @param x …` and `/// @return y …` are four separate `comment` nodes whose
     * `nextNamedSibling` is the SAME declaration. The first version of this used
     * `docByNode.set(...)` and so kept only the LAST line of every docstring — which
     * is the opposite of what documentation means and would have shipped a lane that
     * read NatSpec while silently discarding 3 of every 4 lines. The corpus has 5,254
     * comment nodes against far fewer documented declarations for exactly this reason.
     */
    const docByNode = new Map<number, { text: string; kind: string; parts: string[] }>()
    let commentsRead = 0
    let commentsAttached = 0
    let documentedSymbols = 0
    let symbolsWithComplexity = 0
    let natSpecUndocumentedParams = 0
    let natSpecOverDocumentedParams = 0
    let natSpecReturnWithoutReturn = 0
    let symbolsWithUndocumentedParams = 0
    let symbolsWithOverDocumentedParams = 0
    const overDocumentedSamples: string[] = []
    const returnWithoutReturnSamples: string[] = []
    let symbolsWithQualifiedCalls = 0
    {
      // RUNS, not single comments — and the first version was wrong in a way that
      // looked correct. `nextNamedSibling` is the documented declaration only for
      // the LAST comment of a run, so `docByNode.set(...)` per comment kept exactly
      // one line of every NatSpec block: `library Docs` came out documented as
      // "@author Someone" and the `@title`/`@notice` above it were silently dropped.
      //
      // A comment RUN is a maximal set of line-ADJACENT comment siblings. Line
      // adjacency is the contiguity boundary, matching the TypeScript lane's own
      // rule: a blank line ends a docstring, so trailing remarks about the previous
      // declaration are not stolen onto the next one. Runs are collected per parent
      // because `source_file` and `contract_body` both hold them.
      const attachRun = (run: Node[], anchor: Node | null): void => {
        if (run.length === 0 || anchor === null) return
        if (!DECLARATION_NODE_TYPES.has(anchor.type)) return
        const parts: string[] = []
        let kind = "line"
        for (const c of run) {
          const read = readNatSpec(c.text)
          if (read.text === "") continue
          parts.push(read.text)
          if (read.kind !== "line") kind = read.kind
          commentsAttached++
        }
        if (parts.length === 0) return
        const prior = docByNode.get(anchor.id)
        if (prior === undefined) {
          docByNode.set(anchor.id, { text: parts.join("\n"), kind, parts })
        } else {
          prior.parts.push(...parts)
          prior.text = prior.parts.join("\n")
          if (kind !== "line") prior.kind = kind
        }
      }
      const stack: Node[] = [rootNode]
      while (stack.length > 0) {
        const p = stack.pop()!
        for (let i = 0; i < p.childCount; i++) {
          const c = p.child(i)
          if (c) stack.push(c)
        }
        let run: Node[] = []
        let anchor: Node | null = null
        const flush = (): void => {
          if (run.length > 0) attachRun(run, anchor)
          run = []
          // The anchor is CONSUMED. Without this reset a trailing run at the end of a
          // parent reused the PREVIOUS declaration: on natspec-sol16 the closing
          // remark of the file was published as part of `IThing`'s docstring, which is
          // the precise opposite of what a trailing remark is. Caught by the fixture
          // that exists to pin the trailing case.
          anchor = null
        }
        for (let i = 0; i < p.namedChildCount; i++) {
          const c = p.namedChild(i)
          if (!c) continue
          if (c.type === "comment") {
            commentsRead++
            const last = run.length > 0 ? run[run.length - 1] : null
            if (last !== null && c.startPosition.row > last.endPosition.row + 1) flush()
            run.push(c)
            continue
          }
          anchor = c
          flush()
        }
        // A run still open at the end of a parent documents nothing: it is a trailing
        // remark, and Solidity attaches documentation to what FOLLOWS.
        flush()
      }
    }

    const recoveryLines = new Set<number>()
    {
      const stack: Node[] = [rootNode]
      while (stack.length > 0) {
        const n = stack.pop()!
        if (n.type === "ERROR" || n.isMissing) {
          for (let r = n.startPosition.row + 1; r <= n.endPosition.row + 1; r++) recoveryLines.add(r)
        }
        for (let i = 0; i < n.childCount; i++) { const c = n.child(i); if (c) stack.push(c) }
      }
    }

    const symbols: ASTEngine.UniversalSymbol[] = []
    const relationships: ASTEngine.UniversalRelationship[] = []
    const imports: ASTEngine.ImportInfo[] = []
    const exports: ASTEngine.ExportInfo[] = []
    const relKeys = new Set<string>()

    const frameworks = new Set<string>(["Solidity"])
    const patterns = new Set<string>()

    // SOL-1 — the file's own basename, extension included.
    const fileName = this.basenameOf(filePath)
    const lines = content.split("\n")

    // SOL-22 — LICENCE. The module symbol is pushed here, BEFORE the NatSpec pre-pass
    // runs, so it was the one symbol that could never be documented — and the licence
    // lives on exactly that symbol.
    //
    // `// SPDX-License-Identifier: MIT` is the first comment in virtually every
    // Solidity file, and it reaches nothing for a structural reason: its next named
    // sibling is the `pragma_directive`, which is not a DECLARATION, so SOL-16's
    // attachment rule has no declaration to land on. The consequence was that ZERO of
    // 5,976 symbols carried a licence, on a corpus where every file states one.
    //
    // So the licence is read here, from the FILE'S FIRST comment run, and only when it
    // actually carries a licence identifier. A file whose first comment is an ordinary
    // remark gets no `license` key at all rather than a guess: absence is the honest
    // value, and `pool-worker` has no licence field, so this travels in metadata and as
    // a top-level symbol field beside `docstring`.
    const licence = readSolcLicence(rootNode)
    symbols.push({
      name: fileName,
      kind: ASTEngine.SymbolKind.Module,
      range: this.nodeToRange(rootNode),
      visibility: "public",
      ...(licence !== null ? { license: licence } : {}),
      metadata: {
        soliditySpecific: true,
        isCompilationUnit: true,
        ...(licence !== null ? { license: licence } : {}),
      },
    })

    let cyclomaticComplexity = 1

    /**
     * The frame stack. `owner` is the nearest DECLARATION container (the one a
     * `contains` edge names); `scope` is the nearest SCOPE (the one a `calls` /
     * `uses` edge is sourced from). They differ inside a contract: a function's
     * owner is the CONTRACT (containment) while its scope is the FUNCTION
     * (attribution), so calls made inside a method are attributed to the method
     * and a contract's incoming edges stay its own rather than its methods'.
     */
    interface Frame {
      owner: string; scope: string; containerLine: number; yul: boolean; isType?: boolean
      /** SOL-18 — branches seen inside THIS frame, and the symbol they belong to. */
      branches: number
      sym: ASTEngine.UniversalSymbol | null
      /** SOL-20 — qualified calls made from inside THIS frame. */
      qualifiedCalls: string[]
      /**
       * SOL-W8 — the FUNCTION-SCOPE BINDINGS declared by this frame's callable: its parameters and
       * its NAMED RETURN values (both from `collectParameters`, the same list the signature is
       * published from). Only callable frames carry bindings; the file frame, contract frames and
       * struct/enum frames are empty. A local declared with `variable_declaration` is deliberately
       * NOT here: this lane PUBLISHES locals as symbols, so a local read resolves correctly and
       * claiming it would remove a resolution the store can make (`SOL-W8-BINDING-CLAIM` §2).
       */
      bindings: Set<string>
    }
    // SOL-18/SOL-20 added `branches`, `sym` and `qualifiedCalls` to Frame, but this
    // seed literal was never given them, so the file-scope frame did not satisfy
    // its own interface. The values are the honest ones for file scope: no branch
    // has been seen, no symbol owns the file, and no qualified call has been made.
    const frames: Frame[] = [{ owner: fileName, scope: fileName, containerLine: 1, yul: false, branches: 0, sym: null, qualifiedCalls: [], bindings: new Set() }]
    const top = (): Frame => frames[frames.length - 1]
    const atFileScope = (): boolean => frames.length === 1
    const nodeKey = (n: Node): string => `${n.startIndex}:${n.endIndex}`

    /** SOL-11 — a frame is popped on the SAME node it was pushed for. A leaked
     *  frame re-owns every declaration after it, which PowerShell PS-A2 measured
     *  as worse than the bug it was fixing. */
    const openedFrames = new Set<string>()

    /** SOL-5 — declared type names that are INTERFACES in this file. */
    const interfaceNames = new Set<string>()
    /** Every declared contract/interface/library/user-defined-type name. */
    const typeNamesInFile = new Set<string>()
    /** `<owning type>` → its own declared member names, for SOL-11. */
    const membersByType = new Map<string, Set<string>>()
    /** `<contract>` → its direct base names, for SOL-5 and SOL-11. */
    const basesByContract = new Map<string, string[]>()
    /** SOL-15 — modifiers declared in THIS file, so a call to one is a modifier
     *  INVOCATION and not a call to some function that happens to share its name.
     *  `initializer()` is the corpus's clearest case: 24 rows, all of them the
     *  `Initializable` modifier, none of them a function. */
    const modifierNamesInFile = new Set<string>()
    /**
     * THE DECORATES DISCRIMINATOR IS RESOLUTION-BASED, so its declaration name space is collected
     * BEFORE the walk: a base-constructor call may name a type declared LATER in the file, and a
     * modifier may be applied ABOVE its own declaration — both legal Solidity. Deliberately
     * SEPARATE from `typeNamesInFile`: that set is filled DURING the walk and feeds SOL-5's
     * in-file interface decision, which must keep seeing only declarations read so far. Prefilling
     * it would silently re-decide the kind of a forward-declared base.
     *
     * MEASURED on the whole admitted population (script/m14/solidity-extended-census.ts): 222
     * `modifier_invocation` sites, 144 resolving to a declared `modifier_definition` and 78 to a
     * declared contract/interface/library, 0 ambiguous, 0 unresolved. The two classes are DISJOINT,
     * and no test on the invocation's spelling could have separated them — the tree is identical.
     */
    const declaredTypeNamesForCalls = new Set<string>()
    /** W7 — variable name -> the types it is declared with. A name declared with two types in one
     *  file is NOT resolved by this map; the pass skips it rather than choosing one. */
    const declaredVariableTypes = new Map<string, Set<string>>()
    const noteVariableType = (name: string, type: string | undefined): void => {
      if (name === "" || type === undefined || type === "") return
      const set = declaredVariableTypes.get(name)
      if (set === undefined) declaredVariableTypes.set(name, new Set([type]))
      else set.add(type)
    }
    /**
     * W14 — THE ELEMENT A CONTAINER YIELDS. `mapping(K => EnumerableSet.AddressSet) _roleMembers`
     * makes `_roleMembers[role]` an `AddressSet`, whose library is `EnumerableSet`; `Foo[] arr`
     * makes `arr[i]` a `Foo`. Neither is a declared variable's own type, so `declaredVariableTypes`
     * cannot answer the receiver question for an INDEX receiver — and that is the whole W14 class
     * (`_roleMembers[role].pos(index)`, 251 rows, every one naming a member the project declares).
     *
     * THE GRAMMAR FLATTENS BOTH FORMS INTO `type_name`: `mapping(bytes32 => EnumerableSet.AddressSet)`
     * arrives as `type_name(primitive_type, type_name(user_defined_type))`, and `Foo[]` as
     * `type_name(type_name(...))` — there is no `mapping` or `array_type` node to read. So the
     * element type is found STRUCTURALLY as the LAST `user_defined_type` in the type's subtree:
     * for a mapping that separates the VALUE from a possibly user-defined KEY, and a nested
     * `mapping(a => mapping(b => T))` still ends at T. No text parsing, no regex.
     */
    const containerElementTypes = new Map<string, string>()
    const noteContainerElementType = (name: string, typeNode: Node | null): void => {
      if (!typeNode || name === "") return
      const text = skipLeadingSpace(typeNode.text).trim()
      if (!text.startsWith("mapping") && !text.endsWith("]")) return
      const udts = findDescendants(typeNode, "user_defined_type")
      const last = udts[udts.length - 1]
      const head = udtName(last)
      if (head !== "") containerElementTypes.set(name, head)
    }
    /** Built once per file, and only when a header name actually needs the project's key space. */
    let projectResolutionTables: ReturnType<typeof buildResolutionTables> | null = null
    const projectTables = (): ReturnType<typeof buildResolutionTables> => {
      if (projectResolutionTables === null) projectResolutionTables = buildResolutionTables(projectIndex!)
      return projectResolutionTables
    }
    /** Deferred `overrides`: resolved after the whole file is read. */
    const overrideCandidates: {
      memberName: string; owner: string; line: number; explicit: string[]; anyBase: string[]
    }[] = []
    /** SOL-12 — the file-scope surface, for the module's `exports` edges. */
    const topLevelExports: { name: string; line: number }[] = []
    /** Import edge targets: a name per imported symbol, or `*` for the file. */
    const importEdges: { name: string; path: string; line: number; isNamespace?: boolean }[] = []
    /** SOL-7b — how many engine-function calls were refused at the emit site.
     *  COUNTED, not silent: a refusal nobody counts is how the next engine
     *  builtin lands as a fabricated edge with nothing to notice it. */
    let engineCallsSuppressed = 0
    /** SOL-14 — the declarations refused because the STORE would drop them anyway.
     *  Counted AND NAMED: `self` and `root` are real Solidity identifiers that
     *  pool-worker's UNIVERSAL denylist refuses, and an uncounted refusal is
     *  indistinguishable from the analyzer being wrong. The names (not just the
     *  count) are also what makes the rule testable from the result alone: a
     *  revert that reinstates them cannot be written without being told which
     *  ones, and a mutant that hard-codes `self` and `root` would measure the
     *  fixture rather than the behaviour. */
    const storeRefusedNames = new Set<string>()
    let storeRefusedDeclarations = 0
    /** SOL-6 — declarations refused because their line is a recovery line. */
    let symbolsSuppressedOnRecoveryLines = 0
    /** SOL-3 — how many synthesised public getters were published as symbols. */
    let getterSymbols = 0

    /** SOL-5 — counted, not hidden: an `extends` that may really be an
     *  `implements` because the interface is declared in another file. */
    let extendsUnresolvedAsInterface = 0

    /**
     * The EVIDENCE TIER, emitted CENTRALLY so no call site can forget it and
     * none can drift: the same shape as bash's `evidenceClassFor`.
     *
     *   structural        the tree states the fact. A container holds a declared
     *                      child; a header literally lists a base; `new_expression`
     *                      is a node type NAMED for the fact; file scope is
     *                      visible in the tree.
     *   usage_contextual  the edge comes from a node's POSITION rather than a
     *                      named field — a bare identifier under an `expression`
     *                      is a read and nothing in the tree says "read here";
     *                      `emit_statement`'s `name:` field is an event emission
     *                      by what the node is.
     *   import_based      an import edge.
     *   inferred          derived by MATCHING rather than reading. Exactly ONE
     *                      relationship kind in this lane is that: `overrides`,
     *                      whose target is located by matching a member name
     *                      inside a base the tree only names (SOL-11).
     */
    const evidenceClassFor = (
      type: ASTEngine.RelationshipType,
      isImport = false,
      confidence = 1,
    ): string => {
      if (isImport) return "import_based"
      switch (type) {
        case ASTEngine.RelationshipType.Contains:
        case ASTEngine.RelationshipType.Extends:
        case ASTEngine.RelationshipType.Implements:
        case ASTEngine.RelationshipType.Exports:
        case ASTEngine.RelationshipType.Instantiates:
          // SOL-19 — the tier is a function of the TYPE, and the first attempt made it
          // a function of CONFIDENCE as well ("below 1.0 is not structural"). That rule
          // is wrong, and the fixture suite said so within one run: `instantiates` is
          // emitted at 0.95 for conservatism while being structural evidence — the
          // `new_expression` states its type — and keying on the number relabelled it
          // `inferred`.
          //
          // So the discriminator is NOT how confident the number is. It is whether a
          // COMPONENT of the assertion was undecided — and the call site already says
          // so, in `kindUnresolved`. A conservative score and an undecided claim are
          // different facts, and conflating them would trade one wrong label for
          // another. The downgrade therefore stays at the call site, which is where the
          // knowledge is, and it is pinned by a fixture row and a mutant rather than by
          // a heuristic here — a heuristic cannot be right for both cases.
          return "structural"
        case ASTEngine.RelationshipType.Overrides:
          return "inferred"
        default:
          return "usage_contextual"
      }
    }

    /**
     * S2-30 — ONE CLAIM, TWO SPELLINGS, AND THE STORE ONLY READS ONE OF THEM.
     *
     * A row whose target is deliberately NOT bound to a project declaration says why in
     * `metadata`. The fleet writes that claim as `isExternalTarget`; this lane wrote it as
     * `externalTarget`, which nothing in the store reads. `target_basis` in
     * `src/brain/schema-ddl.ts` tests exactly `$.isExternalTarget`, so every row this
     * analyzer had ALREADY classified external fell into `unresolved` — the "nobody has
     * looked" bucket — and was counted as GAP by every census built on the taxonomy.
     *
     * MEASURED on the solidity store: 1,086 GAP rows, of which 1,033 (95%) carried
     * `externalTarget: true` and no `isExternalTarget`. The analyzer had the answer and the
     * reader could not hear it. This is not a resolution defect; it is a spelling mismatch.
     *
     * `externalTarget` is KEPT, not renamed. Readers outside this file may depend on it and
     * the proposal's option A (teaching the store both spellings) would still work; dropping
     * it would be a second, unasked-for change. This adds one key and removes none.
     *
     * APPLIED AT THE RETURN BOUNDARY, NOT AT `addRel`. The first attempt mirrored inside the
     * `addRel` metadata construction and the falsifier caught it: `extends` was mirrored and
     * `calls` was not. The reason is structural — the `calls` classification pass MUTATES
     * `rel.metadata` AFTER `addRel` returns (it writes `calleeKind`, then `externalTarget` at
     * SOL-26, then four further resolution passes that can rewrite it again). A mirror taken
     * at emit time sees the metadata object as it was, not as it ends up. Two sites set
     * `externalTarget` today — the unresolved-inheritance metadata (SOL-27) and the post-hoc
     * `calleeKind === "external"` call path (SOL-26) — and R5 says a fix at one of N sites is
     * not a fix. This single pass runs after every write site has finished, so it covers both
     * and cannot be defeated by a later mutation or a future third site.
     */
    const mirrorExternalFlag = (): void => {
      for (const rel of relationships) {
        const md = rel.metadata as Record<string, unknown>
        if (md.externalTarget === true) md.isExternalTarget = true
      }
    }

    // TEMP AUDIT INSTRUMENTATION — removed immediately after the census is written.
    // M60 CASE AUDIT. Off unless asked for: two object increments per node is nothing
    // next to the analysis itself, but "nothing next to" is not "free", and a production
    // path should not carry an instrument nobody reads. Read ONCE per file, not per node.
    const caseAudit = process.env.BB_SOLIDITY_CASE_AUDIT === "1"
    const __hits: Record<string, number> = {}
    const __emits: Record<string, number> = {}
    let __cur = "(pre)"
    const addRel = (
      source: string,
      target: string,
      type: ASTEngine.RelationshipType,
      confidence: number,
      line: number,
      metadata: Record<string, unknown> = {},
      /**
       * `pathTarget` — A MODULE SPECIFIER IS A PATH, NOT A SYMBOL NAME, and this is the one guard it must skip.
       *
       * `isPlausibleSymbolName` exists to keep fabricated symbols out of the graph, and every other type this
       * function emits names a SYMBOL: a call names a function, an inheritance edge names a contract. An
       * `imports` edge names a FILE — `"./AccessControl.sol"`, `"@openzeppelin/contracts/token/ERC20.sol"` —
       * and those spellings are precisely what the plausibility test rejects.
       *
       * MEASURED, WHICH IS WHY THIS PARAMETER EXISTS. The first attempt at emitting `imports` here went through
       * this function with no opt-out: over **358 corpus files whose source contains `import`** it produced
       * **ONE edge**, because 357 targets were paths and were dropped in silence by the guard four lines below.
       * The single survivor was a fixture whose target happened to be identifier-shaped (`anotherFile`). A guard
       * that silently discards legitimate output is the defect class this programme keeps finding, and it was
       * found here by counting emissions against a corpus census rather than by reading the code.
       *
       * EVERY OTHER GUARD STILL APPLIES — the line must be finite and positive, a recovery line is refused, a
       * reserved target is refused, and the `relKeys` dedup still runs — because those all mean something for a
       * path. Only the symbol-name shape test is inapplicable, so only it is skipped.
       */
      opts: { pathTarget?: boolean; bindingTarget?: boolean; dedupeAs?: string } = {},
    ) => {
      if (caseAudit) __emits[__cur] = (__emits[__cur] ?? 0) + 1
      if (!source || !target) return
      // SOL-W8 — a CLAIMED binding target is spelled `<callable><BINDING_SEP><binding>`, so it is
      // not identifier-shaped by construction and the plausibility guard would drop it. The guard
      // is NOT skipped: the two HALVES are tested separately (a callable-shaped owner, a
      // binding-shaped leaf, exactly one separator, both non-empty) — the same discipline the
      // `pathTarget` opt-out states, applied to the shape that actually has to hold here.
      if (opts.bindingTarget) {
        const at = target.lastIndexOf(BINDING_SEP)
        if (at <= 0 || at + BINDING_SEP.length >= target.length) return
        if (target.indexOf(BINDING_SEP) !== at) return
        const ownerPart = target.slice(0, at)
        const leafPart = target.slice(at + BINDING_SEP.length)
        if (!isPlausibleSymbolName(ownerPart) || !isPlausibleSymbolName(leafPart)) return
      } else if (!opts.pathTarget && !isPlausibleSymbolName(target)) return
      // SOL-1: EVERY edge carries the line of the node that BEARS ITS NAME, and
      // that line is part of the identity, so two call sites of one callee are
      // two rows — the store resolves a containment edge BY the line it carries,
      // and a per-set key swallows every site but the first. A line that is not
      // positive is REFUSED HERE rather than emitted as null, because line
      // coverage is meant to be a completeness check on the emit path and an
      // emit path that can produce a null cannot be checked.
      if (!Number.isFinite(line) || line < 1) return
      // SOL-6 — refuse anything on a line the parser invented.
      if (recoveryLines.has(line)) return
      // SOL-7b — a reserved TOKEN cannot be a call target or a constructed type.
      // `require(...)`, `assert(...)`, `keccak256(...)` and `type(...)` all parse
      // clean and would otherwise each become a graph fact about a function that
      // does not exist. The set is derived from the vendored grammar, not
      // remembered; see src/ast/solidity-reserved-tokens.ts.
      if (isReservedTarget(type, target, metadata)) return
      // SOL-7b — `require(ok, "x")` parses exactly like a call to a user function
      // named `require`, so the tree cannot settle it and a declared list must.
      if (type === ASTEngine.RelationshipType.Calls && ENGINE_FUNCTION_NAMES.has(target)) {
        engineCallsSuppressed++
        return
      }
      // SOL-W8 — a CLAIM re-spells a row; it does not ADD one. The dedupe key therefore uses the
      // BARE binding name (`dedupeAs`), the same key the unclaimed row used, so the claim cannot
      // turn one previous row into two (a claimed read and an unclaimed same-name read on one line
      // once collapsed to one row; the claim keeps that identity). Measured cause of the +49 rows
      // before this option: those splits. The D2 census edge total must stay 35,107.
      const key = `${source}\u0000${type}\u0000${opts.dedupeAs ?? target}\u0000${line}`
      if (relKeys.has(key)) return
      relKeys.add(key)
      const isImport = (metadata as { import?: boolean }).import === true
      relationships.push({
        source,
        target,
        type,
        confidence,
        line_number: line,
        // Caller metadata LAST so an explicit `evidenceClass` at a call site wins.
        metadata: { evidenceClass: evidenceClassFor(type, isImport, confidence), soliditySpecific: true, ...metadata },
      })
    }

    const symbolMap = new Map<string, ASTEngine.UniversalSymbol>()

    const pushSymbol = (
      name: string,
      kind: ASTEngine.SymbolKind,
      node: Node,
      meta: Record<string, unknown> = {},
      parameters?: ASTEngine.Parameter[],
    ): ASTEngine.UniversalSymbol | null => {
      const clean = name.trim()
      if (clean === "") return null
      // The over/under-documented sample strings below interpolate `${fileName}:${line}`,
      // but this function never took a line and `line` was not in scope -- the samples
      // would have thrown a ReferenceError the first time a NatSpec mismatch was
      // recorded, i.e. exactly when the diagnostic was most needed. The declaration's
      // own start row is the line the sample is about.
      const line = node.startPosition.row + 1
      // SOL-16 — documentation attaches at the SINGLE point every declaration kind
      // goes through, for the same reason SOL-14's store refusal does: a rule
      // repeated per declaration kind is a rule that will be applied to some kinds
      // and forgotten for the rest.
      const doc = docByNode.get(node.id)
      if (doc !== undefined && meta.docstring === undefined) {
        meta.docstring = doc.text
        meta.docstringKind = doc.kind
        // `comments` as an ARRAY, because that is the field the TypeScript lane
        // populates for the same job (`extractComments` returns `string[]`), and a
        // lane that reads comments off a Solidity symbol should not have to learn a
        // second shape. `docstring` is set too, because that one is a first-class
        // symbol field the store persists to `brain_symbol.docstring` — a column that
        // has been NULL for every Solidity symbol this lane has ever produced.
        meta.comments = doc.parts
        const tags = natSpecTags(doc.text)
        if (tags.length > 0) meta.docTags = tags
        documentedSymbols++
        // SOL-23 — documentation checked against the signature. Only for callables:
        // a struct field or a state variable has parameters in no sense, and running
        // the check on one would report every `@param` it documents as over-documented.
        if (parameters !== undefined && Array.isArray(parameters)) {
          const check = natSpecParamCheck(
            doc.text,
            parameters.map((pp) => pp.name).filter((n): n is string => typeof n === "string"),
            typeof meta.returnType === "string" && meta.returnType !== "",
          )
          if (check.undocumented.length > 0) {
            meta.undocumentedParameters = check.undocumented
            natSpecUndocumentedParams += check.undocumented.length
            symbolsWithUndocumentedParams++
          }
          if (check.overDocumented.length > 0) {
            meta.overDocumentedParameters = check.overDocumented
            natSpecOverDocumentedParams += check.overDocumented.length
            symbolsWithOverDocumentedParams++
            overDocumentedSamples.push(`${fileName}:${line} ${clean} documents @param ${check.overDocumented.join(", ")}`)
          }
          // ALWAYS set, for every callable the check ran on, true or false. A boolean
          // that is present only when TRUE cannot be told from "the check did not run"
          // — and the fixture runner calls `analyze()` directly, so it sees the RAW
          // symbol where the field was simply absent, and an expectation of `false`
          // failed against `undefined`. That is the same class of error as the
          // never-fired branch: an interface that cannot express "checked, and clean".
          meta.returnDocumentedWithoutReturn = check.returnWithoutReturn
          if (check.returnWithoutReturn) {
            natSpecReturnWithoutReturn++
            returnWithoutReturnSamples.push(`${fileName}:${line} ${clean} has @return but returns nothing`)
          }
        }
      }
      const owner = top().owner
      const key = `${owner}\u0000${clean}\u0000${kind}`
      const existing = symbolMap.get(key)
      if (existing) return existing
      const sym: ASTEngine.UniversalSymbol = {
        name: clean,
        kind,
        range: this.nodeToRange(node),
        scope: owner,
        ownerName: owner,
        visibility: (meta.visibility as string) ?? "public",
        parameters,
        // SOL-16 — top-level as well as in metadata, because `docstring` is a
        // FIRST-CLASS field on UniversalSymbol and the store reads `s.docstring`
        // (pool-worker.ts:673). Metadata alone left `brain_symbol.docstring` NULL for
        // every Solidity symbol while the analyzer believed it had published
        // documentation — the field existed in the payload and nothing read it.
        // SOL-17 — first-class symbol field, so it crosses the worker boundary and
        // reaches the store rather than living only in metadata.
        ...(Array.isArray(meta.decorators) ? { decorators: meta.decorators as string[] } : {}),
        // SOL-18 — `ownerKind` is a first-class symbol field (`pool-worker` forwards
        // it), so it is set top-level as well as in metadata, for the same reason
        // `docstring` is.
        ...(typeof meta.ownerKind === "string" ? { ownerKind: meta.ownerKind as ASTEngine.SymbolKind } : {}),
        // SOL-23 — top-level as well, because `parseFile` returns every symbol with
        // `metadata: undefined` (pool-worker drops the object at the worker boundary),
        // so a value only in metadata is invisible to a fixture — which is exactly how
        // the first version of this feature looked like it had never run.
        ...(typeof meta.stateLocation === "string" ? { stateLocation: meta.stateLocation as string } : {}),
        ...(Array.isArray(meta.undocumentedParameters)
          ? { undocumentedParameters: meta.undocumentedParameters as string[] } : {}),
        ...(Array.isArray(meta.overDocumentedParameters)
          ? { overDocumentedParameters: meta.overDocumentedParameters as string[] } : {}),
        ...(typeof meta.returnDocumentedWithoutReturn === "boolean"
          ? { returnDocumentedWithoutReturn: meta.returnDocumentedWithoutReturn } : {}),
...(typeof meta.docstring === "string" ? { docstring: meta.docstring } : {}),
        // Each of these is read out of `meta`, which is `Record<string, unknown>`, so
        // each is narrowed on its own rather than carried along by the docstring check:
        // `meta.docstringKind` being a string says nothing about `meta.docTags`. The
        // runtime shapes are unchanged -- only the proof that they hold is now stated.
        ...(typeof meta.docstringKind === "string" ? { docstringKind: meta.docstringKind } : {}),
        ...(Array.isArray(meta.docTags) ? { docTags: meta.docTags as string[] } : {}),
        // Also top-level: pool-worker's parseFile return shape does not carry
          // `metadata` on symbols at all, so anything only in metadata is invisible
          // to every consumer of this API — which is how `docstringKind` read `-`
          // on the first successful run of this feature.
          ...(Array.isArray(meta.comments) ? { comments: meta.comments as string[] } : {}),
        metadata: { soliditySpecific: true, ...meta },
      }
      // The payload the STORE actually reads. pool-worker.ts drops the whole
      // `metadata` object at the worker boundary except a narrow key, so
      // anything that must survive has to be a declared field — measured on the
      // PowerShell lane, where `isStatic` written only into metadata stored with
      // `is_static = 0` and `[ValidateSet(…)]` stored with `annotations = null`.
      if (typeof meta.isAbstract === "boolean") sym.isAbstract = meta.isAbstract
      if (typeof meta.returnType === "string" && meta.returnType) sym.returnType = meta.returnType
      symbols.push(sym)
      symbolMap.set(key, sym)
      return sym
    }

    /**
     * A DECLARATION: the symbol plus its ONE containment edge, bound together.
     * They MUST be bound because the relationship key is PER-SITE (it contains
     * the line), so a repeated name earns a second EDGE while `pushSymbol`
     * dedupes it to one SYMBOL — and the result is a `contains` edge pointing at a
     * name the file does not declare. Measured in a sibling lane: `$value = 1`
     * then `$value = $(…)` published TWO `contains` edges for one variable.
     * Bound once, here, for every kind.
     */
    const declareSymbol = (
      name: string,
      kind: ASTEngine.SymbolKind,
      node: Node,
      line: number,
      meta: Record<string, unknown> = {},
      parameters?: ASTEngine.Parameter[],
      containsLine: number | null = line,
    ): ASTEngine.UniversalSymbol | null => {
      const clean = name.trim()
      // SOL-18 — this now RETURNS the symbol it declared, so a caller can hold the
      // object and finish populating it later. It called `pushSymbol` and discarded
      // the result, which is why the first attempt at per-symbol complexity published
      // 1 for every function in the corpus: the frame carried `sym: null`, the exit
      // branch had nothing to write to, and `symbolsWithComplexity` was 0. A feature
      // that measures nothing still reports the pool-worker's default of 1, so it
      // looked configured rather than broken.
      if (clean === "") return null
      // SOL-16 — documentation attaches at the SINGLE point every declaration kind
      // goes through, for the same reason SOL-14's store refusal does: a rule
      // repeated per declaration kind is a rule that will be applied to some kinds
      // and forgotten for the rest.
      const doc = docByNode.get(node.id)
      if (doc !== undefined && meta.docstring === undefined) {
        meta.docstring = doc.text
        meta.docstringKind = doc.kind
        // `comments` as an ARRAY, because that is the field the TypeScript lane
        // populates for the same job (`extractComments` returns `string[]`), and a
        // lane that reads comments off a Solidity symbol should not have to learn a
        // second shape. `docstring` is set too, because that one is a first-class
        // symbol field the store persists to `brain_symbol.docstring` — a column that
        // has been NULL for every Solidity symbol this lane has ever produced.
        meta.comments = doc.parts
        const tags = natSpecTags(doc.text)
        if (tags.length > 0) meta.docTags = tags
        documentedSymbols++
        // SOL-23 — documentation checked against the signature. Only for callables:
        // a struct field or a state variable has parameters in no sense, and running
        // the check on one would report every `@param` it documents as over-documented.
        if (parameters !== undefined && Array.isArray(parameters)) {
          const check = natSpecParamCheck(
            doc.text,
            parameters.map((pp) => pp.name).filter((n): n is string => typeof n === "string"),
            typeof meta.returnType === "string" && meta.returnType !== "",
          )
          if (check.undocumented.length > 0) {
            meta.undocumentedParameters = check.undocumented
            natSpecUndocumentedParams += check.undocumented.length
            symbolsWithUndocumentedParams++
          }
          if (check.overDocumented.length > 0) {
            meta.overDocumentedParameters = check.overDocumented
            natSpecOverDocumentedParams += check.overDocumented.length
            symbolsWithOverDocumentedParams++
            overDocumentedSamples.push(`${fileName}:${line} ${clean} documents @param ${check.overDocumented.join(", ")}`)
          }
          // ALWAYS set, for every callable the check ran on, true or false. A boolean
          // that is present only when TRUE cannot be told from "the check did not run"
          // — and the fixture runner calls `analyze()` directly, so it sees the RAW
          // symbol where the field was simply absent, and an expectation of `false`
          // failed against `undefined`. That is the same class of error as the
          // never-fired branch: an interface that cannot express "checked, and clean".
          meta.returnDocumentedWithoutReturn = check.returnWithoutReturn
          if (check.returnWithoutReturn) {
            natSpecReturnWithoutReturn++
            returnWithoutReturnSamples.push(`${fileName}:${line} ${clean} has @return but returns nothing`)
          }
        }
      }
      // SOL-14 — the store refuses this name, so declaring it would publish a
      // `contains` edge pointing at a symbol that never reaches the store. Refuse
      // HERE, at the single point every declaration goes through, exactly as a
      // non-positive line is refused in `addRel`. See
      // src/ast/solidity-reserved-tokens.ts for the measured evidence: `self` at
      // CrosschainLinked.sol:59 and `root` at MerkleTreeMock.sol:15 are both real
      // Solidity identifiers the shared filter drops.
      if (STORE_REFUSED_SYMBOL_NAMES.has(clean)) {
        // Counted and NAMED here, at the single point every declaration kind goes
        // through. The state-variable path checks FIRST so it can also suppress the
        // SOL-3 getter; it breaks before reaching this line, so there is no double
        // count.
        storeRefusedDeclarations++
        storeRefusedNames.add(clean)
        return null
      }
      // SOL-6 — a declaration on a recovery line is the parser guessing.
      if (recoveryLines.has(line)) {
        symbolsSuppressedOnRecoveryLines++
        return null
      }
      // SOL-18 — `ownerKind`, the kind of the TYPE a member belongs to. The
      // TypeScript lane sets it from the scope stack and `pool-worker` forwards it, so
      // a consumer asking "is this method on an interface or a contract" gets an answer
      // for every language except this one. Read from the declaration table rather than
      // re-inspecting the tree, so it cannot disagree with the kind the owner was
      // DECLARED with.
      const ownerKindName = typeKindByName.get(top().owner)
      if (ownerKindName !== undefined && meta.ownerKind === undefined) {
        meta.ownerKind = ownerKindName
      }
      if (kind === ASTEngine.SymbolKind.Class || kind === ASTEngine.SymbolKind.Interface) {
        // SOL-19 — a LIBRARY is not a contract. `declareSymbol` maps both
        // `contract_declaration` and `library_declaration` to `SymbolKind.Class`, so
        // deriving ownerKind from the Kind reported every library member as a contract
        // member — a bug in the first version of SOL-18, caught by reading
        // `contracts/utils/Strings.sol` back. `declarationKeyword` is already on the
        // type's own metadata and is the tree's word for it.
        const kw = typeof meta.declarationKeyword === "string" ? meta.declarationKeyword : ""
        typeKindByName.set(
          clean,
          kind === ASTEngine.SymbolKind.Interface ? "interface"
            : kw === "library" ? "library"
              : "contract",
        )
      }
      const key = `${top().owner}\u0000${clean}\u0000${kind}`
      if (symbolMap.has(key)) return null
      const pushed = pushSymbol(clean, kind, node, meta, parameters)
      const owner = top().owner
      if (owner && owner !== clean) {
        addRel(owner, clean, ASTEngine.RelationshipType.Contains, 1.0, containsLine ?? line, {})
      }
      return pushed
    }

    // ---------------------------------------------------------------- tree reads

    const findChildren = (node: Node | null, type: string): Node[] => {
      const out: Node[] = []
      if (!node) return out
      for (let i = 0; i < node.namedChildCount; i++) {
        const c = node.namedChild(i)
        if (c && c.type === type) out.push(c)
      }
      return out
    }

    const findFirstChild = (node: Node | null, type: string): Node | null => {
      const found = findChildren(node, type)
      return found.length > 0 ? found[0] : null
    }

    /** First descendant of `type`, breadth-first, so the SHALLOWEST hit wins. */
    const findDescendant = (node: Node | null, type: string): Node | null => {
      if (!node) return null
      const work: Node[] = [node]
      while (work.length > 0) {
        const n = work.shift()!
        if (n.type === type) return n
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (c) work.push(c)
        }
      }
      return null
    }

    /** Every descendant of `type` at or below `root`, depth-first. */
    const findDescendants = (root: Node, type: string): Node[] => {
      const out: Node[] = []
      const work: Node[] = [root]
      while (work.length > 0) {
        const n = work.pop()!
        if (n !== root && n.type === type) out.push(n)
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (c) work.push(c)
        }
      }
      return out
    }

    /** A `user_defined_type`'s name: its single `identifier` child. */
    const udtName = (node: Node | null): string => {
      if (!node) return ""
      if (node.type === "identifier") return node.text
      if (node.type !== "user_defined_type") return ""
      for (let i = 0; i < node.namedChildCount; i++) {
        const c = node.namedChild(i)
        if (c && c.type === "identifier") return c.text
      }
      return ""
    }

    /**
     * A declared type's head: `S` for `S memory[3]`, `L.T` for `L.T`,
     * `uint256` for `mapping(address => uint256)`. `mapping`'s VALUE type is the
     * only interesting mention in a mapping, and it is found structurally.
     */
    const typeTextOf = (node: Node | null): string => {
      if (!node) return ""
      const udt = findFirstChild(node, "user_defined_type")
      if (udt) return udtName(udt)
      return skipLeadingSpace(node.text).trim()
    }

    /**
     * SOL-9 — the name a call is directed at, from ANY callee shape.
     *
     * `t.call{value: 1}("")` is a `call_expression` whose `function:` field is an
     * `expression` wrapping a `struct_expression`; `payable(t).transfer(x)` puts a
     * `payable_conversion_expression` under the member's `object:`. Written to the
     * intuitive `identifier`/`member_expression` model this returns nothing for
     * every option-bearing and payable-converted call in the language. The
     * recursion descends only through wrappers that can legally sit between a
     * call and its name, and STOPS at the first name-bearing node, so it is
     * O(wrapper depth) per site rather than O(subtree).
     */
    const calleeNameOf = (
      node: Node | null,
      depth = 0,
      viaMember = false,
    ): { name: string; line: number; viaMember: boolean } | null => {
      if (!node || depth > 6) return null
      const line = node.startPosition.row + 1
      switch (node.type) {
        case "identifier":
          return { name: node.text, line, viaMember }
        case "member_expression": {
          const prop = node.childForFieldName("property")
          return prop ? calleeNameOf(prop, depth + 1, true) : null
        }
        case "struct_expression":
          // SOL-10 — the call-with-options / named-argument form: the NAME lives
          // in the `type:` field, and the `struct_field_assignment` children are
          // option values, not names.
          return calleeNameOf(node.childForFieldName("type"), depth + 1, viaMember)
        case "user_defined_type": {
          const n = udtName(node)
          return n === "" ? null : { name: n, line, viaMember }
        }
        case "array_access":
          return calleeNameOf(node.childForFieldName("base"), depth + 1, viaMember)
        case "expression":
        case "payable_conversion_expression":
        case "parenthesized_expression": {
          for (let i = 0; i < node.namedChildCount; i++) {
            const c = node.namedChild(i)
            if (!c) continue
            const got = calleeNameOf(c, depth + 1, viaMember)
            if (got) return got
          }
          return null
        }
        default:
          return null
      }
    }

    /** SOL-15 companion — the INNER callee node. `call_expression`'s `function`
     *  field is an `expression` WRAPPER around the real callee, which is why
     *  `calleeNameOf` descends. The first version of the callee-object capture passed
     *  the WRAPPER to `memberObjectName`, whose `childForFieldName("object")` is null
     *  on a wrapper, so every member call got `calleeObject: ""` and all 270 of the
     *  corpus's namespace builtins (`abi.encode`) classified as `external` — the
     *  classification silently measuring nothing. Same descent as the name, so the
     *  two can never disagree about which node the callee is. */
    const innerCalleeOf = (node: Node | null, depth = 0): Node | null => {
      if (!node || depth > 6) return null
      if (node.type === "identifier" || node.type === "member_expression" ||
          node.type === "user_defined_type") return node
      // SOL-10 — for the call-WITH-OPTIONS form (`target.call{value: v}(…)`) the
      // callee is a `struct_expression` whose NAME lives in its `type:` field. Stopping
      // there, as this did, handed `memberObjectName` a wrapper with no `object` field
      // and every such call got `calleeObject: ""` — so `target.call` and a hypothetical
      // `super.call` became indistinguishable, which is the one distinction SOL-15
      // relies on to tell a namespace builtin from a project member.
      if (node.type === "struct_expression") {
        return innerCalleeOf(node.childForFieldName("type"), depth + 1)
      }
      for (let i = 0; i < node.namedChildCount; i++) {
        const c = node.namedChild(i)
        if (!c) continue
        const got = innerCalleeOf(c, depth + 1)
        if (got) return got
      }
      return null
    }

    /** SOL-7 companion — the OBJECT a member access hangs off. */
    const memberObjectName = (node: Node): string => {
      const obj = node.childForFieldName("object")
      if (!obj) return ""
      if (obj.type === "identifier") return obj.text
      if (obj.type === "expression" && obj.namedChildCount > 0) {
        const c = obj.namedChild(0)
        if (c && c.type === "identifier") return c.text
      }
      return ""
    }

    /**
     * W14 — the CONTAINER an indexed receiver reads from. `_m[k].pos(i)` puts an `array_access`
     * under the member expression's `object`, so `memberObjectName` returns "" (the object is not
     * an identifier) and the call publishes no object at all. The base identifier is what the
     * element-type table is keyed on; the element itself is `_m`'s value type, not `_m[k]`'s.
     * Returns "" for any deeper shape (`f().x`, `a.b[i].m`) — a guess is worse than a gap.
     */
    /**
     * W14b — THE TYPE A CONVERSION NAMES. `IAccessManager(authority()).get()` calls `get` on an
     * `IAccessManager`: the source states the receiver's type, and 90 of the ambiguous `calls` rows
     * are this shape. The member expression's object is a `call_expression` whose callee is the TYPE
     * — read structurally, never from the text — and the type itself must be a declared project type
     * before it can name a declarer (checked by the caller through `memberDeclarer`).
     */
    const conversionTypeOf = (node: Node | null): string => {
      if (!node) return ""
      if (node.type === "expression" && node.namedChildCount > 0) return conversionTypeOf(node.namedChild(0))
      if (node.type !== "call_expression") return ""
      // A CONVERSION is not a user call: the grammar fills no `function` field for it, so the
      // callee is the FIRST named child. Measured on `IAccessManager(authority()).get()` — with the
      // field-only read, `conversionTypeOf` returned "" and all 90 conversion rows stayed
      // `projectMemberCandidate` while the shape was right in front of it.
      const fn = node.childForFieldName("function") ?? node.namedChild(0)
      const inner = fn && fn.type === "expression" && fn.namedChildCount > 0 ? fn.namedChild(0) : fn
      if (!inner) return ""
      if (inner.type === "identifier") return inner.text
      if (inner.type === "user_defined_type") return udtName(inner)
      return ""
    }

    const indexedBaseOf = (node: Node | null): string => {
      if (!node) return ""
      if (node.type === "expression" && node.namedChildCount > 0) return indexedBaseOf(node.namedChild(0))
      if (node.type !== "array_access") return ""
      const base = node.namedChild(0)
      if (!base) return ""
      if (base.type === "identifier") return base.text
      if (base.type === "expression" && base.namedChildCount > 0) {
        const c = base.namedChild(0)
        if (c && c.type === "identifier") return c.text
      }
      return ""
    }

    /**
     * Is this node INSIDE the callee subtree of an enclosing call?
     *
     * Asked by walking up and asking whether any ancestor was CLAIMED by a
     * `call_expression`'s `function:` field (or an `emit_statement`'s `name:`
     * field) when that call was entered. The first version instead walked up and
     * tested "is my parent this call's `function:` field", with a hop limit of 3,
     * and it was wrong in a way the corpus showed immediately: for
     * `t.call{value: 1}("")` the `member_expression`'s ancestors are
     * `expression` → `struct_expression` → `expression` → `call_expression`, so
     * the `function:` comparison was against the WRONG node and the call's own
     * property was emitted a second time as a member read —
     * `calls f -> call` AND `uses f -> call` for one source call. An ancestor
     * test against a claimed set has no hop limit to get wrong, and the claim is
     * made on ENTER, before any child is visited.
     */
    const isClaimedCallee = (node: Node): boolean => {
      let cur: Node | null = node
      for (let hop = 0; hop < 6 && cur; hop++) {
        if (claimedCallees.has(cur.id)) return true
        cur = cur.parent
      }
      return false
    }

    /**
     * SOL-27 — a `member_expression` is suppressed only when it IS the claimed
     * callee, or a wrapper ON THE PATH to it. It is NEVER suppressed for sitting
     * in the callee's `object:` position, because that position is the RECEIVER,
     * and the receiver of a method call is a real read.
     *
     *     return uint128(self.accountGasLimits.extract_32_16(0));
     *
     * `self.accountGasLimits` is the `object:` of the outer `member_expression`,
     * which is the `function:` of the `call_expression`. The plain ancestor climb
     * (`isClaimedCallee`) saw the claimed outer node six hops up and suppressed
     * the INNER receiver too, so `uses -> accountGasLimits` vanished. Measured on
     * a 40-file draw: 15 MISSING `uses` rows, all one shape, all correct and all
     * absent — the same class as the SOL-2 defect the identifier branch already
     * fixed, left behind in the member branch.
     *
     * Why the `object:` test is the whole correction: on the path from a callee's
     * `function:` node down to its property the grammar never crosses an
     * `object:`-headed step except at the receiver itself. So "stop the climb the
     * moment I AM an object" suppresses exactly the callee subtree and nothing
     * else, while still reaching a property wrapped in `expression`/`type_name`.
     */
    const isClaimedCalleeOrWrapper = (node: Node): boolean => {
      let cur: Node | null = node
      for (let hop = 0; hop < 6 && cur; hop++) {
        if (claimedCallees.has(cur.id)) return true
        const parent: Node | null = cur.parent
        // Reached this node THROUGH its object: field? Then this node is a
        // RECEIVER, not part of the callee — the climb stops here.
        if (parent !== null && parent.type === "member_expression") {
          const obj = parent.childForFieldName("object")
          if (obj !== null && obj.id === cur.id) return false
        }
        cur = parent
      }
      return false
    }

    /**
     * SOL-2's callee suppression, for a BARE identifier read — and this one checks
     * the IMMEDIATE parent only, which is the correction the F5 differential
     * forced.
     *
     * `isClaimedCallee` climbs the whole ancestor chain, and that is right for a
     * `member_expression` (whose property can sit two wrappers below a call's
     * `function:` field) and WRONG for a bare identifier read. In
     *
     *     stringMap[key].getStringSlot().value
     *
     * the `array_access` base `stringMap` is an `expression` that is an ANCESTOR
     * of the claimed callee, so the climb suppressed it — and the RECEIVER of a
     * method call is a real read that the lane was dropping corpus-wide. The
     * differential reported it as 20 MISSING rows of the shape
     * `uses getStringStorage -> stringMap`; every one was correct and every one was
     * absent.
     *
     * Why the immediate parent is sufficient here: an identifier that genuinely IS
     * a callee has the claimed `function:`-field node as its DIRECT parent, so
     * nothing further up the chain needs consulting. The ancestor climb exists only
     * for the member case, and it stays.
     */
    const isClaimedCalleeDirect = (node: Node): boolean => {
      const parent = node.parent
      return parent !== null && claimedCallees.has(parent.id)
    }

    /**
     * SOL-7 — is this member access's OBJECT an engine-supplied thing rather than
     * a project value? Two shapes qualify and both were found by reading the tree
     * on real code rather than by reasoning about it:
     *   · `msg.sender` / `block.number` — the object is one of GLOBAL_OBJECTS.
     *   · `type(uint).max` — the object is a `meta_type_expression`, and `max`,
     *     `creationCode` and `runtimeCode` are members of the META TYPE. The
     *     `meta_type_expression` case sets `descend = false` so it does not read
     *     them, but the grammar puts the `.` and the property in a SEPARATE
     *     `member_expression` wrapping it, so that node is still walked. Measured:
     *     without this test the corpus emits `uses -> max` for every `type(…)` in
     *     it, naming a member no project can declare.
     */
    const isEngineMemberObject = (object: Node | null): boolean => {
      if (!object) return false
      if (object.type === "identifier" && (GLOBAL_OBJECTS.has(object.text) || NAMESPACE_OBJECTS.has(object.text))) return true
      if (object.type === "meta_type_expression") return true
      if (object.type === "expression" && object.namedChildCount > 0) {
        const c = object.namedChild(0)
        if (c && c.type === "meta_type_expression") return true
        if (c && c.type === "identifier" && (GLOBAL_OBJECTS.has(c.text) || NAMESPACE_OBJECTS.has(c.text))) return true
      }
      // --- `address(this).balance` — A CAST IS STILL A GLOBAL (SOL-46, 2026-12-13) ---------------
      //
      // `GLOBAL_OBJECTS` covers `msg`/`block`/`tx`/`super`/`this`, so `msg.sender` publishes nothing.
      // But `address(this)` and `payable(x)` wrap a global in a CAST, and the member then hung off the
      // CALL node rather than an identifier — so the guard returned false and `balance` / `code` /
      // `codehash` were published as bare PROJECT members.
      //
      // MEASURED on the OpenZeppelin store: 42 `uses` rows name `balance` (17) or `code` (25), every one
      // of them `address(...).member` or `addr.member` on a built-in member of the `address` type, and
      // NONE can name a project declaration. They were left as GAP because the analyzer never wrote
      // `externalTarget` for them.
      //
      // The rule added here is narrow on purpose: the object must be a CALL whose callee is the
      // `address` or `payable` BUILTIN CONVERSION — not an arbitrary call — so a project function
      // returning a struct keeps its member reads.
      // The node is a `type_cast_expression` whose first child is a `primitive_type`:
      //   `address(this)` -> primitive_type:"address" | call_argument:"this"
      //   `payable(x)`    -> primitive_type:"payable" | call_argument:"x"
      // (a value cast is NOT a call_expression — the first version of this guard tested for that and
      // therefore never fired, which is why the fixture still showed `uses -> balance`.)
      if (object.type === "type_cast_expression") {
        const t = object.namedChild(0)
        if (t && t.type === "primitive_type" && ADDRESS_CASTS.has(t.text)) return true
      }
      // `payable(x)` is NOT a `type_cast_expression` — the grammar gives it its own node,
      // `payable_conversion_expression`, with no `primitive_type` child at all. Verified on the tree:
      //   address(this) -> expression > type_cast_expression   > primitive_type:"address"
      //   payable(x)    -> expression > payable_conversion_expression
      // so a guard that only knows the cast node suppresses `.code` and MISSES `.balance`. Both shapes
      // are handled here, and the second was found by the falsifier rather than by reading.
      const inner = object.type === "expression" && object.namedChildCount === 1 ? object.namedChild(0) : object
      if (inner && inner.type === "type_cast_expression") {
        const t = inner.namedChild(0)
        if (t && t.type === "primitive_type" && ADDRESS_CASTS.has(t.text)) return true
      }
      if (inner && inner.type === "payable_conversion_expression") return true
      // --- A MEMBER OF AN `address`-TYPED VARIABLE IS ALSO A LANGUAGE MEMBER (S2-46b, 2026-12-13) --
      //
      // `instance.code`, `target.code.length`, `to.balance` — the receiver is a DECLARED VARIABLE, not a
      // cast, so the guard above cannot see it. `.code` / `.balance` / `.codehash` on an `address` are
      // members of the LANGUAGE type and can never name a project declaration.
      //
      // MEASURED on the OpenZeppelin store: 24 `uses -> "code"` rows survived the cast fix for exactly
      // this reason (`Clones.sol:262 instance.code.length`, `Address.sol:84 target.code.length`).
      //
      // The test uses `declaredVariableTypes` — the analyzer's own table, filled from the same
      // `collectParameters` the published signature comes from — so it is a fact about the declaration
      // and not a guess about the spelling. A name declared with MORE THAN ONE type is skipped rather
      // than chosen (the table's stated contract), which keeps the ambiguous case in the GAP where it
      // belongs.
      if (inner && inner.type === "identifier") {
        const types = declaredVariableTypes.get(inner.text)
        if (types && types.size === 1) {
          const only = [...types][0]!.trim()
          if (isAddressTypeText(only)) return true
        }
      }
      return false
    }

    /** Parameters of a function-like node: declared, then return parameters. */
    const collectParameters = (node: Node): ASTEngine.Parameter[] => {
      const lists: Node[] = []
      for (let i = 0; i < node.namedChildCount; i++) {
        const c = node.namedChild(i)
        if (!c) continue
        if (c.type === "parameter") lists.push(c)
        else if (c.type === "return_type_definition") lists.push(...findChildren(c, "parameter"))
      }
      const out: ASTEngine.Parameter[] = []
      for (const p of lists) {
        const nameNode = p.childForFieldName("name")
        if (!nameNode) continue
        out.push({ name: nameNode.text, type: typeTextOf(p.childForFieldName("type")) })
      }
      return out
    }

    /**
     * The modifiers on a declaration. Read from CHILD NODE TYPES, never from
     * `node.text.includes(...)`: substring-matching the source text to decide a
     * fact is the thing the zero-regex policy exists to prevent in a regex, and
     * doing it with `includes` instead is the same defect wearing a hat.
     */
    const modifiersOf = (node: Node): Record<string, unknown> => {
      const meta: Record<string, unknown> = {}
      const hasChildType = (t: string): boolean => {
        for (let i = 0; i < node.childCount; i++) {
          const c = node.child(i)
          if (c && c.type === t) return true
        }
        return false
      }
      for (let i = 0; i < node.childCount; i++) {
        const c = node.child(i)
        if (!c) continue
        if (c.type === "state_mutability") meta.stateMutability = c.text
        else if (c.type === "visibility") meta.visibility = c.text
        else if (c.type === "virtual") meta.isVirtual = true
        else if (c.type === "override_specifier") meta.hasOverrideSpecifier = true
        else if (c.type === "constant") meta.isConstant = true
        else if (c.type === "immutable") meta.isImmutable = true
      }
      // `abstract contract C` — the keyword precedes `contract`, so the check is
      // on the node's FIRST child token, which is what the tree settles.
      const first = node.childCount > 0 ? node.child(0) : null
      meta.isAbstract = first !== null && first.type === "abstract"
      const ret = node.childForFieldName("return_type")
      if (ret) {
        const types = findChildren(ret, "parameter").map((p) => typeTextOf(p.childForFieldName("type")))
        if (types.length === 1) meta.returnType = types[0]
        else if (types.length > 1) meta.returnType = `(${types.join(", ")})`
      }
      meta.hasBody = findFirstChild(node, "function_body") !== null
      // SOL-17 — APPLIED MODIFIERS are Solidity's annotation mechanism, and they are
      // what the TypeScript lane calls a decorator: `onlyOracle`, `nonReentrant`,
      // `initializer`. Published on the `decorators` field rather than as a
      // relationship, which is the FAMILY CONTRACT — C#, Java and F# all treat
      // decorators as metadata on the thing they decorate, and the
      // `modifier_invocation` case already emits the one edge that does carry
      // meaning (a `calls` edge, because invoking a modifier IS calling it).
      //
      // grammar.js:765 — `modifier_invocation` is an identifier path plus optional
      // arguments with NO field, so the name is the first `identifier` child. That
      // is the same read the relationship case performs, deliberately: a modifier
      // list and a modifier-call list that could disagree would be worse than
      // neither.
      const applied: string[] = []
      for (const inv of findChildren(node, "modifier_invocation")) {
        const id = findFirstChild(inv, "identifier")
        if (id) applied.push(id.text)
      }
      if (applied.length > 0) meta.decorators = applied
      return meta
    }

    /** Register a member name under its owner, for SOL-11's override resolution. */
    const noteMember = (owner: string, name: string) => {
      if (owner === fileName || owner === "") return
      let set = membersByType.get(owner)
      if (!set) { set = new Set<string>(); membersByType.set(owner, set) }
      set.add(name)
    }

    /**
     * Is this node a DECISION POINT for cyclomatic complexity?
     *
     * Solidity's branching constructs: `if`/`for`/`while`/`do`-`while`, the ternary
     * conditional, `catch`, `&&`, `||`, and the two Yul forms. `else` is part of
     * `if_statement` in this grammar (one node), so an `if`/`else` pair is ONE branch
     * — which is the standard reading, and the alternative would make the number a
     * measure of the grammar's node layout rather than of the code.
     *
     * The FIRST version counted `binary_expression` unconditionally, which is wrong
     * in both directions at once: it counted `a + b` as a decision point and missed
     * `if` entirely. Measured on all-kinds-sol it produced 3 for a file holding six
     * contracts, which is not a complexity anyone would recognise. The operator is
     * read STRUCTURALLY — `binary_expression` puts it between its `left:` and
     * `right:` fields as an anonymous token, so `node.child(i).type === "&&"` is a
     * fact about the tree rather than a substring match on source text.
     */
    const isBranchNode = (node: Node): boolean => {
      switch (node.type) {
        case "if_statement":
        case "for_statement":
        case "while_statement":
        case "do_while_statement":
        case "ternary_expression":
        case "catch_clause":
        case "yul_if_statement":
        case "yul_switch_statement":
          return true
        case "binary_expression": {
          for (let i = 0; i < node.childCount; i++) {
            const c = node.child(i)
            if (c && (c.type === "&&" || c.type === "||")) return true
          }
          return false
        }
        default:
          return false
      }
    }

    const openFrame = (
      node: Node, owner: string, scope: string, line: number,
      yul = false, isType = false, sym: ASTEngine.UniversalSymbol | null = null,
    ) => {
      openedFrames.add(nodeKey(node))
      // SOL-W8 — a CALLABLE frame carries its parameters + named returns as function-scope
      // bindings. The list is the SAME `collectParameters` the published signature is built from,
      // so a claimed binding and a published parameter cannot disagree.
      //
      // GATED ON THE NODE KIND, NOT ON THE SYMBOL, and that distinction is a MEASURED bug fix: an
      // OVERLOAD (`function _checkRole(bytes32 role)` and `function _checkRole(bytes32 role, address
      // account)` in one contract) gets `sym = null` from `declareSymbol` because the name is already
      // published — so gating on `sym !== null` silently left the SECOND overload's parameters
      // unclaimed (measured on AccessControl.sol:93-94, `role`/`account` reads stayed bare while the
      // one-arg overload's were claimed; 3 of 4 `_checkRole` reads across the corpus are in
      // duplicate-name overloads). The bindings are lexical facts of the NODE, so the node kind is
      // the right key. Yul frames are deliberately NOT here: a Yul function's parameters are not
      // this claim's population (the lane's W6 residual keeps them, fixture `yul-subset-sol` pins
      // them bare), so only the four Solidity callable definitions carry bindings.
      const CALLABLE_DEFINITION_TYPES = new Set([
        "function_definition", "constructor_definition", "fallback_receive_definition", "modifier_definition",
      ])
      let bindings: Set<string> = new Set()
      if (CALLABLE_DEFINITION_TYPES.has(node.type)) {
        for (const p of collectParameters(node)) {
          bindings.add(p.name)
          noteVariableType(p.name, p.type)
        }
      }
      frames.push({ owner, scope, containerLine: line, yul, isType, branches: 1, sym, qualifiedCalls: [], bindings })
    }

    /**
     * SOL-W8 — which CALLABLE declares `name` as a function-scope binding at this site.
     *
     * Walks the frame stack inward-out, EXCLUDING the file frame, and answers the nearest callable
     * whose own parameters/named returns contain the name. This is the positional part of the claim
     * (the analyzer already walks with the frame stack, so the read's enclosing callables are known
     * at the emit site); the claim is only made where this answers non-null.
     *
     * NEVER claimed, by construction rather than by a list: a `variable_declaration` local (published
     * symbol, resolves), a state variable (published symbol, resolves), an imported binding (a
     * `references` row, not a `uses` row), `this`/`super`/`msg`/`block`/`tx` (filtered before this is
     * consulted), and any name no callable's parameter list contains.
     */
    const bindingOwnerOf = (name: string): string | null => {
      for (let i = frames.length - 1; i >= 1; i--) {
        if (frames[i].bindings.has(name)) return frames[i].scope
      }
      return null
    }
    /** SOL-15 — the nearest enclosing TYPE. `top().owner` cannot answer this inside a
     *  function body, because SOL-13 makes a function frame its own owner, so
     *  `top().owner` there is the FUNCTION (`everything`), not the contract. Marking
     *  the type frames is what lets a call say which contract it was written in,
     *  which is the whole basis of resolving it. */
    const enclosingTypeOf = (): string => {
      for (let i = frames.length - 1; i >= 1; i--) if (frames[i].isType) return frames[i].owner
      return ""
    }

    // -------------------------------------------------------------- traversal

    // MODIFIER / TYPE DECLARATION PREPASS — the name space the decorates discriminator resolves
    // against. Recovery regions are skipped exactly as the walk skips them: a name the parser
    // invented while recovering from damage cannot become a resolution.
    {
      const prepass: Node[] = [rootNode]
      while (prepass.length > 0) {
        const n = prepass.pop()!
        if (n.type === "ERROR" || n.isMissing) continue
        switch (n.type) {
          case "modifier_definition": {
            const nameNode = n.childForFieldName("name")
            if (nameNode) modifierNamesInFile.add(nameNode.text)
            break
          }
          case "contract_declaration":
          case "interface_declaration":
          case "library_declaration":
          case "struct_declaration":
          case "enum_declaration":
          case "user_defined_type_definition": {
            const nameNode = n.childForFieldName("name")
            if (nameNode) declaredTypeNamesForCalls.add(nameNode.text)
            break
          }
        }
        for (let i = n.namedChildCount - 1; i >= 0; i--) {
          const c = n.namedChild(i)
          if (c) prepass.push(c)
        }
      }
    }

    const work: { node: Node; exit: boolean }[] = [{ node: rootNode, exit: false }]
    /** Nodes already claimed as a callee, so SOL-2 does not also read them. */
    const claimedCallees = new Set<number>()

    while (work.length > 0) {
      const { node, exit } = work.pop()!

      if (exit) {
        if (openedFrames.has(nodeKey(node))) {
          // SOL-18 — the frame is the LAST moment the symbol's own body has been seen,
          // so the branch count is final here. Attributed through the frame rather than
          // by re-walking each declaration's subtree: the file-level walk already
          // visits every node, and a second traversal per symbol is exactly the cost the
          // TypeScript lane measured and removed.
          const done = frames.pop()!
          if (done.sym !== null) {
            done.sym.metadata.complexity = done.branches
            done.sym.complexity = done.branches
            symbolsWithComplexity++
            // SOL-20 — `qualified_calls`, the field the TypeScript lane populates and
            // this one left unset: the qualified call expressions a symbol MAKES, e.g.
            // `token.transfer`. Collected on the frame and deduplicated on pop, which is
            // the only point where the frame's call set is final. It is charged to the
            // frame's OWN symbol, so a call inside a modifier or a Yul helper is
            // attributed to the code that contains it rather than to whatever
            // declaration the walk started from.
            if (done.qualifiedCalls.length > 0) {
              const uniq = [...new Set(done.qualifiedCalls)].sort()
              // Set under BOTH spellings: `pool-worker`'s symbol builder and the store
              // binding read `qualified_calls`, while the TypeScript lane's convention is
              // the snake name. One of the two is redundant today; which one is an
              // accident of which file reads it, so both are written rather than
              // guessing which side moves.
              done.sym.qualified_calls = uniq
              ;(done.sym as any).qualifiedCalls = uniq
              done.sym.metadata.qualifiedCalls = uniq
              symbolsWithQualifiedCalls++
            }
          }
          openedFrames.delete(nodeKey(node))
        }
        continue
      }

      // SOL-6 — nothing is emitted from a recovery region, and a recovery
      // region's whole SUBTREE is skipped rather than its direct children.
      if (node.type === "ERROR" || node.isMissing) continue

      // CYCLOMATIC COMPLEXITY, counted once per BRANCH and BEFORE the switch,
      // because half of Solidity's branching constructs (`if`, `for`, `while`,
      // `do`-`while`) are in the silent list below — counting them in `default` meant
      // the switch consumed them first and they were never counted at all. Measured
      // on a probe file carrying every branch construct in the language: 4, where
      // there are 7.
      if (isBranchNode(node)) {
        cyclomaticComplexity++
        top().branches++
      }

      let descend = true

      if (caseAudit) {
        __hits[node.type] = (__hits[node.type] ?? 0) + 1
        __cur = node.type
      }
      switch (node.type) {
        // ----------------------------------------------------- file structure
        case "source_file":
          break

        case "pragma_directive": {
          patterns.add(`pragma:${skipLeadingSpace(node.text).slice(0, 40)}`)
          break
        }

        case "import_directive": {
          const srcNode = node.childForFieldName("source")
          const rawPath = srcNode ? unquote(skipLeadingSpace(srcNode.text)) : ""
          const alias = node.childForFieldName("alias")
          // `{A, B}` — the grammar puts NO name in `import_name` for a braced
          // list, so every identifier inside the braces is read positionally.
          // Measured on the corpus: 826 `import_directive`, and the braced form is
          // the common one in OpenZeppelin.
          const braced: string[] = []
          let braceDepth = 0
          for (let i = 0; i < node.childCount; i++) {
            const c = node.child(i)
            if (!c) continue
            if (c.type === "{") braceDepth++
            else if (c.type === "}") braceDepth--
            else if (braceDepth === 1 && c.type === "identifier") braced.push(c.text)
          }
          const anySource = findFirstChild(node, "any_source_type") !== null
          const plainName = node.childForFieldName("import_name")
          const line = node.startPosition.row + 1
          const names = braced.length > 0 ? braced : (plainName ? [plainName.text] : [])
          for (const n of names) importEdges.push({ name: n, path: rawPath, line })
          if (names.length === 0 && alias) {
            // `import * as Utils from "./Utils.sol"` — the local BINDING is `Utils`,
            // and it is the only name the importing file can actually use. The
            // first version emitted nothing here, so a namespace import published
            // no `references` edge at all while a braced one published one per
            // name: measured on `tiny.sol`, 2 import statements → 1 edge.
            importEdges.push({ name: alias.text, path: rawPath, line, isNamespace: true })
          } else if (names.length === 0 && !alias) {
            importEdges.push({ name: "*", path: rawPath, line })
          }
          // --- THE SHAPE IS `ImportInfo`, AND THIS OBJECT WAS NOT ONE (SOL-32, 2026-12-13) -------
          //
          // `ASTEngine.ImportInfo` declares `module`, `items`, `isDefault`, `isNamespaceImport`,
          // `alias`, `path`, `importedNames` — and NOT `source` / `imported`, which is what this push
          // wrote. The `as ASTEngine.ImportInfo` cast silenced the compiler, and the persistence layer
          // reads `module`, so the row was written with an empty path and dropped.
          //
          // MEASURED on the OpenZeppelin store: solidity `brain_import` rows = **0**, while the
          // analyzer had been emitting 1,065 `imports` RELATIONSHIPS with a correct specifier and an
          // `importProjectFile` claim. `brain_import` is the table the import RESOLVER reads, so the
          // lane's import resolution had nothing to resolve — which is why 1,065 rows stayed unbound
          // through a full re-index even though the resolver arm is correct and binds 900 of them when
          // given the data.
          //
          // This is the campaign's signature defect: an analyzer that "emits imports" because it pushes
          // into an array, while the store never receives them.
          imports.push({
            module: rawPath,
            items: names.length > 0 ? names : ["*"],
            isDefault: names.length === 0 && !alias,
            isNamespaceImport: anySource,
            ...(alias ? { alias: alias.text } : {}),
            path: rawPath,
            metadata: { soliditySpecific: true, namedImports: names, isNamespaceImport: anySource },
          } as ASTEngine.ImportInfo)
          break
        }

        // ------------------------------------------------------ SOL-24: WITHDRAWN
        //
        // `using L for T` was published as `mixes_in` for part of 2026-10-27 and the
        // emission is WITHDRAWN. Why it looked right: the directive names a member set
        // and declares no conformance, so `extends`/`implements` are false and `uses`
        // (a name READ) seemed too weak.
        //
        // WHY IT IS FALSE, AND THE VOCABULARY'S OWN WORDS ARE THE TEST. `mixes_in`
        // (src/ast/types.ts) is "a class COMPOSES a mixin into its SUPERTYPE CHAIN …
        // the mixin is a supertype member" — the members enter the composing type, and
        // the whole fleet uses it that way: PHP trait `use` flattens the trait's
        // members into the class's method table (real-php-analyzer.ts isTraitUse), Go
        // embedding promotes the embedded type's methods and fields into the struct
        // (real-go-analyzer.ts), and the consumers of this value say so out loud
        // (src/intelligence/graph/graph-engine.ts ranks `mixes_in` as a supertype
        // composition, between `implements` and `renders`).
        //
        // SOLIDITY'S DIRECTIVE DOES NOT DO THAT. L's functions are never members of T:
        // no member is added to T's declared surface, T's ABI and inheritance chain are
        // untouched, and `t.f()` compiles as `L.f(t)` only where the directive is in
        // scope (`global` widening the scope, not the type). The composing ACTOR is the
        // SCOPE, not the type, so the row's source would be the wrong actor as well as
        // the wrong relation. Publishing it would have put `Price -> MathLib` in a
        // bucket two instruments read as "Price composes a supertype".
        //
        // THE DEPENDENCY IS NOT LOST: the `type_alias` case above already publishes the
        // library as a `references` edge, which is the true relation (the file read the
        // name). The construct population is measured, not dropped: 124 `using_directive`
        // sites in 76 files, of which 27 have a declared host and one library, 0 of which
        // add a member to the type — validation/m14/measurements/solidity-extended-census.json
        // and script/m14/tmp/sol24-mixes-counters.mts. The ruling and its falsifier live
        // in script/m14/spec/solidity-completeness.json (coverage.excluded.mixes_in).
        //
        // ⇒ A NODE TYPE WITH NO CASE HERE IS THE HONEST SHAPE OF THIS REFUSAL: an empty
        // `case` would look like a counter that was meant to fire.

        // ------------------------------------------------------ declarations
        case "contract_declaration":
        case "interface_declaration":
        case "library_declaration": {
          const nameNode = node.childForFieldName("name")
          if (!nameNode) break
          const name = nameNode.text
          const line = nameNode.startPosition.row + 1
          const kind = node.type === "interface_declaration"
            ? ASTEngine.SymbolKind.Interface
            : ASTEngine.SymbolKind.Class
          if (node.type === "interface_declaration") interfaceNames.add(name)
          typeNamesInFile.add(name)
          declareSymbol(name, kind, node, line, {
            ...modifiersOf(node),
            declarationKeyword: node.type.slice(0, -"_declaration".length),
          })
          if (atFileScope()) topLevelExports.push({ name, line })
          const bases: string[] = []
          for (const spec of findChildren(node, "inheritance_specifier")) {
            const anc = spec.childForFieldName("ancestor")
            const baseName = udtName(anc)
            if (baseName === "") continue
            bases.push(baseName)
            // SOL-5 — the kind depends on a DECLARATION this file may not hold.
            const isInterface = interfaceNames.has(baseName)
            if (!isInterface && typeNamesInFile.has(baseName)) {
              // A known non-interface base: settled, not an unresolved case.
            } else if (!isInterface && !typeNamesInFile.has(baseName) &&
                       projectIndex?.typeKinds.get(baseName) === undefined) {
              // SOL-21 — the index settles this question when it can, so a base the
              // index knows about is NOT counted as undecided. Without the clause this
              // counter reported 507 with the index present and 507 without it, which
              // is the shape of a metric that measures the instrument rather than the
              // thing: the number could not move, so it was not reporting anything.
              extendsUnresolvedAsInterface++
            }
            // SOL-19 — the confidence and the TIER were the defect, not the edge.
            //
            // The inheritance is structural: the tree states that `X` lists `B` in its
            // heritage, and that much is certain. But the ROW'S KIND is part of what it
            // asserts, and when `B` is declared in another file the kind was decided by
            // the ABSENCE of a declaration — the tree does not say whether `B` is an
            // interface. So `extends B` asserts "B is a contract", which is an
            // inference, and it was being published at confidence 1.0 with
            // `evidenceClass: "structural"`.
            //
            // That is the same failure class as a doc number that is accurate but
            // unjustified, and it is worse here: a consumer weighting by tier reads a
            // guess as a fact, and a consumer filtering `extends` to find contracts
            // inherits a mis-typed base. 537 corpus rows carried it.
            //
            // The edge is still emitted — omitting a TRUE inheritance edge to avoid
            // annotating an uncertain kind would trade a labelled fact for a silence,
            // and the label is the whole point. What changes is the claim: 0.9 and
            // `inferred`, with `kindUnresolved`, the kind that was ASSUMED, and a
            // reasonCode, so a consumer can select on exactly this population.
            // SOL-21 — the index answers the question the FILE cannot. `IFeed` in
            // another file is an interface or a contract depending on a declaration this
            // tree does not contain, so with NO index the kind is undecided and the row
            // is labelled `kindUnresolved` at 0.9. With one, it is SETTLED and the row
            // returns to 1.0/`structural` — not a guess being promoted, a guess that
            // stopped being a guess. The absent-index path is untouched, which is what
            // keeps every pre-existing gate meaningful.
            const projectKind = isInterface || typeNamesInFile.has(baseName)
              ? undefined
              : projectIndex?.typeKinds.get(baseName)
            if (projectKind !== undefined) inheritanceKindsResolvedProjectWide++
            const projectIsInterface = projectKind === "interface"
            const kindUnresolved = !isInterface && !typeNamesInFile.has(baseName) &&
              projectKind === undefined
            addRel(name, baseName,
              (isInterface || projectIsInterface)
                ? ASTEngine.RelationshipType.Implements
                : ASTEngine.RelationshipType.Extends,
              kindUnresolved ? 0.9 : 1.0, (anc ?? spec).startPosition.row + 1, {
                isSolidityInheritance: true,
                interfaceResolvedInFile: isInterface,
                ...(kindUnresolved
                  ? {
                    // The tier, stated at the site that knows the claim is undecided.
                    evidenceClass: "inferred",
                    kindUnresolved: true,
                    assumedKind: ASTEngine.RelationshipType.Extends,
                    reasonCode: "base-not-declared-in-file",
                    // SOL-27 — AND THE CLAIM THE PROJECT CAN ANSWER. `kindUnresolved` means NEITHER
                    // this file NOR the project index declares the base — the fact the arbiter checks
                    // (a claim is consulted only where `decls === 0`). MEASURED: 38 unresolved
                    // `extends`, led by `Test` 33 (forge-std's base contract, outside the corpus).
                    externalTarget: true,
                    externalVia: "base",
                  }
                  : {}),
                // SOL-21 — how the kind was settled, so a consumer can tell a settled
                // cross-file kind from an in-file one. `undefined` for the in-file case,
                // which is the pre-existing shape and needs no new key.
                ...(projectKind !== undefined
                  ? {
                    kindResolvedProjectWide: true,
                    baseDeclarationKind: projectKind,
                  }
                  : {}),
                ...(spec.childForFieldName("ancestor_arguments") ? { hasBaseConstructorArgs: true } : {}),
              })
          }
          basesByContract.set(name, bases)
          openFrame(node, name, name, line, false, true)
          break
        }

        case "struct_declaration": {
          const nameNode = node.childForFieldName("name")
          if (!nameNode) break
          const name = nameNode.text
          const line = nameNode.startPosition.row + 1
          declareSymbol(name, ASTEngine.SymbolKind.Struct, node, line, { declarationKeyword: "struct" })
          if (atFileScope()) topLevelExports.push({ name, line })
          openFrame(node, name, top().scope, line)
          break
        }

        case "enum_declaration": {
          const nameNode = node.childForFieldName("name")
          if (!nameNode) break
          const name = nameNode.text
          const line = nameNode.startPosition.row + 1
          declareSymbol(name, ASTEngine.SymbolKind.Enum, node, line, { declarationKeyword: "enum" })
          if (atFileScope()) topLevelExports.push({ name, line })
          openFrame(node, name, top().scope, line)
          break
        }

        // grammar.js:285 — `enum_body: commaSep(alias($.identifier, $.enum_value))`.
        // An `enum_value` has NO fields: the name IS the node's own text, because
        // the grammar aliased the identifier to the value node. Reading a `name:`
        // field here returns null and silently publishes nothing.
        case "enum_value": {
          const name = node.text.trim()
          if (name === "") break
          const line = node.startPosition.row + 1
          declareSymbol(name, ASTEngine.SymbolKind.EnumMember, node, line, { declarationKeyword: "enum value" })
          break
        }

        case "struct_member": {
          const nameNode = node.childForFieldName("name")
          if (!nameNode) break
          const line = nameNode.startPosition.row + 1
          declareSymbol(nameNode.text, ASTEngine.SymbolKind.Property, node, line, {
            declarationKeyword: "struct member",
            declaredType: typeTextOf(node.childForFieldName("type")),
          })
          break
        }

        case "function_definition": {
          const nameNode = node.childForFieldName("name")
          if (!nameNode) break
          const name = nameNode.text
          const line = nameNode.startPosition.row + 1
          const kind = atFileScope() ? ASTEngine.SymbolKind.Function : ASTEngine.SymbolKind.Method
          const meta = modifiersOf(node)
          const overrideSpec = findFirstChild(node, "override_specifier")
          if (overrideSpec) {
            const explicit = findChildren(overrideSpec, "user_defined_type")
              .map((u) => udtName(u)).filter((s) => s !== "")
            const anyBase = basesByContract.get(top().owner) ?? []
            const inFile = explicit.filter((b) => typeNamesInFile.has(b))
            meta.overrideExternal = inFile.length === 0
            overrideCandidates.push({ memberName: name, owner: top().owner, line, explicit, anyBase })
            for (const b of explicit) {
              // SOL-11 — an explicit `override(A)` names a base the tree settles.
              // If A is not in this file the edge is a REFERENCE to a name we can
              // read, never an `overrides` to a target we would have to invent.
              if (!typeNamesInFile.has(b)) {
                addRel(top().scope, b, ASTEngine.RelationshipType.References, 0.8, line,
                  { isOverrideBase: true, overrideBaseExternal: true })
              }
            }
          }
          const modSym = declareSymbol(name, kind, node, line, meta, collectParameters(node))
          noteMember(top().owner, name)
          // SOL-12, a stated boundary rather than an accident: a file-scope FREE
          // FUNCTION is deliberately NOT added to the module's `exports` surface.
          // `solc` emits an ABI and an abstraction for each contract/interface in
          // a source unit and for nothing else — a free function lives in the
          // unit's bytecode and contributes no ABI entry, so calling it an export
          // would claim a surface the language does not define. Counted in
          // `module-owner-sol1`'s expectRelationshipCount, so widening the
          // boundary is visible rather than silent.
          // SOL-13 — the frame's OWNER is the function itself, not the contract.
          // PowerShell PS3 deliberately keeps a method's owner as the class so a
          // `contains` edge from inside names the class; that is right for
          // PowerShell and WRONG for Solidity, whose locals are strictly
          // function-scoped. `contains C -> ok` says the contract contains a
          // variable it does not contain. The function's own place in the
          // contract is already served by the `contains C -> f` edge emitted at
          // its declaration site, one line above.
          openFrame(node, name, name, line, false, false, modSym)
          break
        }

        case "modifier_definition": {
          const nameNode = node.childForFieldName("name")
          if (!nameNode) break
          const name = nameNode.text
          const line = nameNode.startPosition.row + 1
          modifierNamesInFile.add(name)   // SOL-15
          const meta = modifiersOf(node)
          if (findFirstChild(node, "override_specifier")) {
            meta.overrideExternal = true
            overrideCandidates.push({
              memberName: name, owner: top().owner, line, explicit: [],
              anyBase: basesByContract.get(top().owner) ?? [],
            })
          }
          const fnSym = declareSymbol(name, ASTEngine.SymbolKind.Method, node, line, meta, collectParameters(node))
          noteMember(top().owner, name)
          openFrame(node, name, name, line, false, false, fnSym)   // SOL-13
          break
        }

        // SOL-4 — the name is READ off the `constructor` keyword token. Unlike
        // PowerShell's `Deployment(...)`, Solidity writes the word, so this is not
        // a synthesised name and the line is the real name line.
        case "constructor_definition": {
          const line = node.startPosition.row + 1
          const name = "constructor"
          const ctorSym = declareSymbol(name, ASTEngine.SymbolKind.Constructor, node, line,
            modifiersOf(node), collectParameters(node))
          noteMember(top().owner, name)
          openFrame(node, name, name, line, false, false, ctorSym)   // SOL-13
          break
        }

        // SOL-4 — `receive` and `fallback` share ONE grammar rule
        // (fallback_receive_definition), split by the leading keyword token.
        case "fallback_receive_definition": {
          const first = node.childCount > 0 ? node.child(0) : null
          const name = first !== null && first.type === "receive" ? "receive" : "fallback"
          const line = node.startPosition.row + 1
          const fbSym = declareSymbol(name, ASTEngine.SymbolKind.Method, node, line,
            { ...modifiersOf(node), isFallbackOrReceive: true }, collectParameters(node))
          noteMember(top().owner, name)
          openFrame(node, name, name, line, false, false, fbSym)   // SOL-13
          break
        }

        case "event_definition": {
          const nameNode = node.childForFieldName("name")
          if (!nameNode) break
          const name = nameNode.text
          const line = nameNode.startPosition.row + 1
          const paramNodes = findChildren(node, "event_parameter")
          const params: ASTEngine.Parameter[] = []
          const indexed: string[] = []
          let isAnonymous = false
          for (let i = 0; i < node.childCount; i++) {
            const c = node.child(i)
            if (c && c.type === "anonymous") isAnonymous = true
          }
          for (const p of paramNodes) {
            const n = p.childForFieldName("name")
            params.push({
              name: n ? n.text : "",
              type: typeTextOf(p.childForFieldName("type")),
            })
            for (let i = 0; i < p.childCount; i++) {
              const c = p.child(i)
              if (c && c.type === "indexed" && n) indexed.push(n.text)
            }
          }
          declareSymbol(name, ASTEngine.SymbolKind.Event, node, line, {
            declarationKeyword: "event",
            indexedParameters: indexed,
            isAnonymous,
          }, params)
          noteMember(top().owner, name)
          if (atFileScope()) topLevelExports.push({ name, line })
          break
        }

        // A custom error is a named, declared, ABI-visible entity with its own
        // parameter list. `Type` is the kind that says "a named type-ish
        // declaration" without claiming it is a class. Recorded as a decision in
        // the F9 spec, not an accident of convenience.
        case "error_declaration": {
          const nameNode = node.childForFieldName("name")
          if (!nameNode) break
          const name = nameNode.text
          const line = nameNode.startPosition.row + 1
          const params: ASTEngine.Parameter[] = findChildren(node, "error_parameter").map((p) => ({
            name: p.childForFieldName("name")?.text ?? "",
            type: typeTextOf(p.childForFieldName("type")),
          }))
          declareSymbol(name, ASTEngine.SymbolKind.Type, node, line,
            { declarationKeyword: "error" }, params)
          noteMember(top().owner, name)
          if (atFileScope()) topLevelExports.push({ name, line })
          break
        }

        case "state_variable_declaration": {
          const nameNode = node.childForFieldName("name")
          if (!nameNode) break
          const name = nameNode.text
          const line = nameNode.startPosition.row + 1
          const meta = modifiersOf(node)
          meta.declaredType = typeTextOf(node.childForFieldName("type"))
          noteVariableType(name, typeof meta.declaredType === "string" ? meta.declaredType : "")
          noteContainerElementType(name, node.childForFieldName("type"))
          if (node.childForFieldName("location")) {
            meta.stateLocation = node.childForFieldName("location")!.text
          }
          // SOL-14, checked BEFORE the getter so the two cannot disagree. The
          // fixture that found this had `root` refused as a declaration while
          // `root()` was still published and still linked by
          // `references root -> root()` — an edge whose SOURCE was not a symbol,
          // which is the same dangling shape SOL-14 exists to prevent, reached
          // through the getter path because the getter is published by
          // `pushSymbol` and the refusal lived in `declareSymbol`.
          if (STORE_REFUSED_SYMBOL_NAMES.has(name)) {
            storeRefusedDeclarations++
            storeRefusedNames.add(name)
            // `break`, NOT `return`: this is a `switch` case inside the walk's
            // `while`, so `return` would exit `analyze` itself and the whole file
            // would come back as `undefined` — which `JSON.stringify` renders as a
            // clean-looking absence rather than an error (M60 §5.5). Measured by
            // running it: `r.relationships` was not an object at all.
            break
          }
          // SOL-3 — the synthesised getter, published under its real name.
          if (meta.visibility === "public") {
            meta.getterSynthesised = true
            meta.getterVisibility = "public"
            meta.getterIsPayable = meta.stateMutability === "payable"
            // --- A NAME IS AN IDENTIFIER; `()` IS A CALL, NOT A NAME (SOL-31, 2026-12-13) ------
            //
            // The synthesised getter is published under the variable's own name. The first version
            // wrote `${name}()` — the DISPLAY spelling — into `brain_symbol.name`, so a public
            // constant `DEFAULT_ADMIN_ROLE` produced a SYMBOL literally named `DEFAULT_ADMIN_ROLE()`
            // and the `contains`/`references` edges pointed at it.
            //
            // MEASURED on the OpenZeppelin store: 84 symbols whose name ends in `()`. That is not a
            // cosmetic wart — no consumer can resolve it (it is not a declaration name), an
            // `extends`/`implements`/`imports` target can never match it, and every page that prints
            // the symbol shows `ADMIN_ROLE()` as though the function were named that way.
            //
            // The getter IS a real method on the contract, so the symbol stays; only its NAME is the
            // identifier. The call-shape lives where it belongs, on the reader's side.
            const getterName = name
            const getter = pushSymbol(getterName, ASTEngine.SymbolKind.Method, node, {
              ...meta,
              isSynthesisedGetter: true,
              declarationKeyword: "public state variable getter",
              getterFor: name,
              ...(meta.stateMutability === "view" || !meta.stateMutability
                ? { stateMutability: meta.stateMutability ?? "view" }
                : {}),
            })
            if (getter) {
              getterSymbols++
              // SOL-13 — the getter's owner is the CONTRACT, so `contains
              // Contract -> balance()` is emitted here. Without it the getter was
              // a symbol no containment edge reached: measured on the fixture that
              // wrote this decision down, `contains Vault -> balance()` was
              // absent while `balance()` existed as a symbol, so the contract's
              // member surface — the thing a reader opens the contract for — was
              // missing a function the contract really has. SOL-12's boundary is
              // about the MODULE's export surface and says nothing about contract
              // membership, so this edge is not in tension with it.
              const getterOwner = top().owner
              if (getterOwner && getterOwner !== getterName) {
                addRel(getterOwner, getterName, ASTEngine.RelationshipType.Contains, 1.0, line, {
                  isSynthesisedGetter: true,
                  getterOfVariable: name,
                })
              }
              // The pair is a WALK, not two adjacent rows.
              addRel(name, getterName, ASTEngine.RelationshipType.References, 1.0, line,
                { isGetterFor: true, getterOfVariable: name })
            }
          }
          declareSymbol(name, ASTEngine.SymbolKind.Property, node, line, meta)
          noteMember(top().owner, name)
          break
        }

        // grammar.js:177 — a FILE-SCOPE-only declaration, one of the twelve
        // members of `_declaration`. Inside a contract the same source text is a
        // `state_variable_declaration`, which is why 352 of those and only 6 of
        // these exist in the corpus.
        case "constant_variable_declaration": {
          const nameNode = node.childForFieldName("name")
          if (!nameNode) break
          const name = nameNode.text
          const line = nameNode.startPosition.row + 1
          declareSymbol(name, ASTEngine.SymbolKind.Constant, node, line,
            { ...modifiersOf(node), isConstant: true, declaredType: typeTextOf(node.childForFieldName("type")) })
          topLevelExports.push({ name, line })
          break
        }

        case "user_defined_type_definition": {
          const nameNode = node.childForFieldName("name")
          if (!nameNode) break
          const name = nameNode.text
          const line = nameNode.startPosition.row + 1
          declareSymbol(name, ASTEngine.SymbolKind.TypeAlias, node, line, {
            declarationKeyword: "type",
            underlyingType: findFirstChild(node, "primitive_type")?.text ?? "",
          })
          typeNamesInFile.add(name)
          // SOL-12 — the export is the COMPILATION-UNIT surface, so a UDVT declared
          // inside a library is a MEMBER of that library, not an export of the file.
          // The guard was missing here alone (the other five export-bearing kinds all
          // test `atFileScope()`), and the row it published also asserted
          // `isFileScopeDeclaration: true` about a nested declaration — a metadata
          // field contradicting the tree it was read from. Measured: `exports
          // Time.sol -> Delay` for `library Time { type Delay is uint112; }`, the one
          // MISSING row of the 2026-10-27 draw that was an ANALYZER defect rather
          // than an oracle gap. `contains Time -> Delay` and the symbol itself are
          // unchanged — the type is still declared and still reachable.
          if (atFileScope()) topLevelExports.push({ name, line })
          break
        }

        // ------------------------------------------------------------- locals
        case "variable_declaration": {
          const nameNode = node.childForFieldName("name")
          if (!nameNode) break
          const line = nameNode.startPosition.row + 1
          const isImmutable = findFirstChild(node, "immutable") !== null
          const declaredType = typeTextOf(node.childForFieldName("type"))
          noteVariableType(nameNode.text, declaredType)
          noteContainerElementType(nameNode.text, node.childForFieldName("type"))
          declareSymbol(nameNode.text,
            isImmutable ? ASTEngine.SymbolKind.Constant : ASTEngine.SymbolKind.Variable,
            node, line, {
              declaredType,
              ...(node.childForFieldName("value") ? { hasInitialiser: true } : {}),
              isImmutable,
            })
          break
        }

        // ----------------------------------------------------------------- Yul
        case "yul_variable_declaration": {
          const left = node.childForFieldName("left")
          if (!left) break
          const names = left.type === "identifier" ? [left] : findDescendants(left, "identifier")
          for (const n of names) {
            declareSymbol(n.text, ASTEngine.SymbolKind.Variable, n, n.startPosition.row + 1,
              { isYul: true, declaredType: "yul" })
          }
          break
        }

        case "yul_function_definition": {
          const idents = findChildren(node, "yul_identifier")
          const nameNode = idents.length > 0 ? idents[0] : findDescendant(node, "yul_identifier")
          if (!nameNode) break
          const name = nameNode.text
          const line = nameNode.startPosition.row + 1
          const params: ASTEngine.Parameter[] = idents.slice(1).map((p) => ({ name: p.text, type: "yul" }))
          declareSymbol(name, ASTEngine.SymbolKind.Function, node, line, { isYul: true }, params)
          noteMember(top().owner, name)
          openFrame(node, top().owner, name, line, true)
          // W6-a — THE YUL FRAME'S BINDINGS. `function twice(a) -> b` declares `a` and `b` in the
          // Yul function's OWN frame; the family contract publishes no symbol for either, so every
          // read of `a` or `b` in the body was a `yul_path` segment naming nothing (measured: 42 of
          // the W6 wall's rows are exactly this). The parameters are already collected above — the
          // frame simply never received them, because `openFrame` fills `bindings` only for the
          // grammar's Solidity callable types and `yul_function_definition` is not one.
          for (const p of params) top().bindings.add(p.name)
          break
        }

        // SOL-8 — a `yul_evm_builtin` is an OPCODE, not a function. The skip is
        // lossless: the lexer always spells a bare `add` as the builtin, so a
        // user-defined Yul function can never carry that name.
        case "yul_function_call": {
          const fn = node.childForFieldName("function")
          if (fn && fn.type === "yul_identifier") {
            addRel(top().scope, fn.text, ASTEngine.RelationshipType.Calls, 0.9, fn.startPosition.row + 1,
              { isYulCall: true })
          }
          break
        }

        case "yul_path": {
          // `sstore` / `x.slot` — the FIRST segment is the variable, the rest are
          // members. A segment the grammar spells as an EVM builtin is silent.
          //
          // The children are `yul_identifier`, NOT `identifier`: grammar.js:398
          // declares `yul_identifier: $ => $.identifier`, an ALIAS, so the node
          // type on the wire is `yul_identifier` wrapping an `identifier`. Reading
          // `identifier` children found none, and the first Yul fixture emitted
          // ZERO path reads — 2,640 `yul_path` nodes in the corpus, none of them
          // ever read. Read the alias, which is what the tree actually says.
          const segs = findChildren(node, "yul_identifier")
          const segTexts: Node[] = segs.length > 0 ? segs : findChildren(node, "identifier")
          segTexts.forEach((seg, i) => {
            if (EVM_BUILTIN_NAMES.has(seg.text)) return
            // SOL-W8 — a ONE-SEGMENT path read inside assembly whose name is a binding of the
            // ENCLOSING Solidity callable (a parameter or named return read in assembly) is claimed.
            // A multi-segment path's leaf is a MEMBER (not a binding), and a Yul `let` local is a
            // PUBLISHED symbol (yul_variable_declaration declares it) so it resolves and must not be
            // claimed — the contract's exemption, enforced structurally.
            // --- THE FIRST SEGMENT OF `a.b` IS STILL THE BINDING (SOL-45, 2026-12-13) ------------
            //
            // The guard required `segTexts.length === 1`, so a parameter read as `arr.slot` was never
            // claimed: `arr` is segment 0 of a TWO-segment path. The reasoning that produced the guard
            // — "a multi-segment path's leaf is a MEMBER (not a binding)" — is right about the LEAF and
            // was applied to the ROOT. In `arr.slot`, `arr` is the binding and `slot` is the member.
            //
            // MEASURED on the OpenZeppelin store: ~20 rows (`arr` 5, `self` 4, `retval` 3, `response` 2,
            // plus `array`/`ckpts`/`clockmode`) are Solidity parameters or named returns read inside
            // `assembly`, all published with `isYulVariableRead: true` and NO `localBinding`, so no
            // policy was written and the census filed them `unexplained`.
            //
            // The claim is still gated on `i === 0` (the ROOT only) and on `bindingOwnerOf` finding a
            // real enclosing declaration, so a genuine `slot := obj.field` where `obj` is a Yul local
            // resolves to that local's PUBLISHED symbol instead — unchanged.
            const isRootSegment = i === 0
            const yulBindOwner = isRootSegment ? bindingOwnerOf(seg.text) : null
            const yulLine = seg.startPosition.row + 1
            const yulBareRefused = isReservedTarget(ASTEngine.RelationshipType.Uses, seg.text,
              { isYulPathSegment: true, isYulVariableRead: true })
            if (yulBindOwner !== null && !yulBareRefused) {
              addRel(top().scope, `${yulBindOwner}${BINDING_SEP}${seg.text}`, ASTEngine.RelationshipType.Uses, 0.7,
                yulLine, { isYulPathSegment: true, isYulVariableRead: true, localBinding: true },
                { bindingTarget: true, dedupeAs: seg.text })
              return
            }
            addRel(top().scope, seg.text, ASTEngine.RelationshipType.Uses, 0.7, yulLine, {
              isYulPathSegment: true,
              ...(i === 0 ? { isYulVariableRead: true } : { isYulMemberReference: true }),
            })
          })
          break
        }

        // ---------------------------------------------------------- inheritance
        // Handled at the contract level, where the frame is pushed and the SOL-5
        // kind decision is made. Descending in here would emit every base twice.
        case "inheritance_specifier": {
          descend = false
          break
        }

        // ------------------------------------------------------- type mentions
        case "user_defined_type": {
          const parent = node.parent
          const ptype = parent ? parent.type : ""
          // Contexts that OWN this mention elsewhere. Staying silent here is what
          // keeps one mention from becoming two edges, and each of these owners
          // is a case in this switch.
          if (ptype === "inheritance_specifier" || ptype === "override_specifier" ||
              ptype === "new_expression" || ptype === "struct_expression" ||
              ptype === "catch_clause" || ptype === "meta_type_expression") break
          const name = udtName(node)
          // Defence in depth with SOL-2: a global is not a type either. The read
          // rule refuses `this`/`msg`/… but the user_defined_type case is a
          // different branch, and a recovery-region fragment that parses as a type
          // name reached it (measured: `uses -> this` with
          // `isTypeReference: true` on a line the parser could not handle).
          if (name !== "" && !GLOBAL_OBJECTS.has(name)) {
            addRel(top().scope, name, ASTEngine.RelationshipType.Uses, 0.85, node.startPosition.row + 1,
              { isTypeReference: true, typeReferenceSite: ptype })
          }
          break
        }

        // `using L for T` / `using {f as +} for T global` — the aliased entity.
        case "type_alias": {
          const id = findFirstChild(node, "identifier")
          if (id) {
            addRel(top().scope, id.text, ASTEngine.RelationshipType.References, 0.85,
              id.startPosition.row + 1, { isUsingDirectiveTarget: true })
          }
          break
        }

        // `using {eqCallType as ==} for CallType global;` — NEVER FIRED before
        // SOL-16. It looked for DIRECT `identifier` children, but the grammar nests
        // the name: `using_alias (user_defined_type (identifier))
        // (user_definable_operator)`, so `findChildren(node, "identifier")` was always
        // empty and the loop body never ran. Found by a per-case emit census over the
        // 389-file corpus — 4 `using_alias` nodes, all four in
        // contracts/account/utils/draft-ERC7579Utils.sol, 0 edges — which is the same
        // signature as the `revert_statement` dead branch, and the reason the census is
        // worth running rather than reading the code.
        //
        // The name is read the way every other type reference in this analyzer reads
        // one, through `udtName`, so it cannot disagree with the rest.
        case "using_alias": {
          const name = udtName(findDescendant(node, "user_defined_type"))
          if (name !== "") {
            addRel(top().scope, name, ASTEngine.RelationshipType.References, 0.85,
              (findDescendant(node, "user_defined_type") ?? node).startPosition.row + 1,
              { isUsingAliasFunction: true })
          }
          break
        }

        // `catch MyError(string memory reason)` names a declared error.
        // --- A `try … returns (bytes4 retval)` NAMED RETURN IS A LOCAL BINDING (SOL-48, 2026-12-13) --
        //
        // The grammar hangs the try clause's returns parameters off a `parameter` node under a
        // `statement`, NOT under a callable definition, so `collectParameters` (which only reads
        // `function_definition` & friends) never sees them and `retval` was never registered.
        // MEASURED on the OpenZeppelin store: 4 `uses -> retval` and 2 `uses -> response` rows, every one
        // a named return of a try clause, all filed unexplained.
        //
        // The test is structural: a `parameter` whose PARENT is not one of the callable definitions is a
        // try-clause binding. A callable's own parameters are already collected by `openFrame`, and
        // re-adding them here is a no-op on a Set.
        case "parameter": {
          const parent = node.parent
          if (parent && !CALLABLE_PARAMETER_OWNERS.has(parent.type)) {
            const nm = node.childForFieldName("name")
            if (nm) top().bindings.add(nm.text)
          }
          break
        }

        case "catch_clause": {
          // --- THE NAME IS IN A `parameter` NODE, NOT A BARE `identifier` (SOL-47, 2026-12-13) -----
          //
          // The grammar spells the clause as
          //   catch_clause: `catch` `(` parameter `)` block_statement
          // so `findFirstChild(node, "identifier")` finds NOTHING and this branch published no
          // `references` edge at all. Verified on the tree, not assumed:
          //   children: catch(anon) | ((anon) | parameter:"bytes memory reason" | )(anon) | block_statement
          //
          // Two consequences, both measured on the OpenZeppelin store:
          //   * the caught-error `references` edge never existed (the arm looked correct and was dead);
          //   * `reason` was never registered as a binding, so the assembly read
          //     `revert(add(reason, 0x20), mload(reason))` could not be claimed by `bindingOwnerOf`
          //     and stayed bare — the same failure S2-45 fixed for function parameters, in the one
          //     callable this file never listed.
          // 5 `uses -> "reason"` rows were filed `unexplained` because of it.
          const id = findFirstChild(node, "identifier") ?? findDescendant(node, "parameter")?.childForFieldName("name")
          if (id) {
            // The DECLARATION site. A `catch` parameter is a LOCAL BINDING and is never published as a
            // symbol, so this edge can never resolve to a project declaration — which is exactly what
            // `terminal-local-binding` states, the same policy the fleet writes for a proved local read.
            // Without it the row sat in GAP (5 rows, `reason`), and the census could only call it
            // unexplained.
            addRel(top().scope, id.text, ASTEngine.RelationshipType.References, 0.85,
              id.startPosition.row + 1, { isCaughtError: true, bindingPolicy: "terminal-local-binding" })
            top().bindings.add(id.text)
          }
          break
        }

        // `type(uint).max` / `type(C).creationCode` — the TYPE is the reference;
        // `max`/`creationCode` are members of the meta type, not of the project.
        case "meta_type_expression": {
          // Only a USER-DEFINED type is a project reference. `type(uint256).max`
          // names a language type; publishing `references -> uint256` would put a
          // resolvable-looking edge on a name no project declares.
          const udt = findDescendant(node, "user_defined_type")
          const name = udtName(udt)
          if (name !== "" && typeNamesInFile.has(name)) {
            addRel(top().scope, name, ASTEngine.RelationshipType.References, 0.85,
              udt!.startPosition.row + 1, { isMetaType: true })
          }
          descend = false
          break
        }

        // ------------------------------------------------------------- calls
        case "call_expression": {
          const fn = node.childForFieldName("function")
          // SOL-9 — claim the callee subtree so SOL-2 does not also read it.
          if (fn) claimedCallees.add(fn.id)
          const got = calleeNameOf(fn)
          if (got && got.name !== "") {
            // SOL-20 — the qualified form of the callee, recorded on the enclosing
            // frame so it lands on that symbol. Read here rather than in a post-pass
            // because `innerCalleeOf` is only in scope at the emit, and a post-pass
            // would have only the target NAME — which is exactly what cannot distinguish
            // `token.transfer` from `vault.transfer`, the two calls a reader most needs
            // told apart.
            // `innerCalleeOf` returns `Node | null` and `memberObjectName` takes a `Node`. The
            // null is reachable (a callee with no inner node), so the node is narrowed
            // once here rather than asserted at the call.
            const calleeNode = got.viaMember ? innerCalleeOf(fn) : null
            const qObj = calleeNode ? memberObjectName(calleeNode) : ""
            // `abi.encode` and `type(X).y` are LANGUAGE NAMESPACES, not calls on an
            // object — publishing them as qualified calls would put `abi.encode` beside
            // `target.call` in the same list, which is the distinction a reader of this
            // field most needs. `super.f()` and `this.f()` ARE object calls and are
            // kept: `super.supportsInterface` says something a bare `supportsInterface`
            // cannot. This reuses the `namespaceBuiltin` split SOL-15 already draws
            // rather than inventing a second judgement.
            if (qObj !== "" && qObj !== "abi" && qObj !== "type" && !ENGINE_FUNCTION_NAMES.has(got.name)) {
              top().qualifiedCalls.push(`${qObj}.${got.name}`)
            }
            // SOL-W8 — a call through a FUNCTION-TYPE PARAMETER (`op(store.latest(), delta)` where
            // `op` is declared `function(...) op`) is a call whose CALLEE IS A BINDING, not a
            // declaration. Claimed only for a BARE callee (`!got.viaMember`): `obj.m()` names a
            // member and is a different construct (W7 / SOL-15), never a function-scope binding.
            const callBindOwnerRaw = got.viaMember ? null : bindingOwnerOf(got.name)
            const callBareRefused = callBindOwnerRaw !== null &&
              (isReservedTarget(ASTEngine.RelationshipType.Calls, got.name, { isSolidityCall: true }) ||
                ENGINE_FUNCTION_NAMES.has(got.name))
            const callBindOwner = callBareRefused ? null : callBindOwnerRaw
            const callTarget = callBindOwner !== null ? `${callBindOwner}${BINDING_SEP}${got.name}` : got.name
            // W14 — an index receiver's CONTAINER name, read once here rather than at three emit sites.
            const calleeObjectNode = calleeNode ? calleeNode.childForFieldName("object") : null
            const callObjectBase = got.viaMember && qObj === "" ? indexedBaseOf(calleeObjectNode) : ""
            const callObjectConversion = got.viaMember && qObj === "" && callObjectBase === "" ? conversionTypeOf(calleeObjectNode) : ""
            addRel(top().scope, callTarget, ASTEngine.RelationshipType.Calls, 0.9, got.line, {
              isSolidityCall: true,
              ...(callBindOwner !== null ? { localBinding: true } : {}),
              // The member flag is REPORTED BY THE NAME RESOLVER, never by a second
              // traversal that re-decides the same question. The first version ran a
              // separate `isMemberLike(fn)` over the callee's DIRECT children, which
              // cannot see a `member_expression` nested under a `struct_expression`'s
              // `type:` field — so `t.call{value: 1}("")` resolved the name `call`
              // and then failed to say it was a member call, and the reserved-token
              // rule deleted the edge it had just resolved. `call`, `balance` and
              // `delegatecall` are EVM opcode TOKENS and also members of Solidity's
              // built-in types, so that deletion was silent and total. The name and
              // the fact about where it came from now cannot disagree.
              ...(got.viaMember ? { isMemberCall: true } : {}),
              // SOL-15 — the OBJECT a member call hangs off. `abi.encode(…)` and
              // `token.balanceOf(…)` are both `member_expression` callees, and only
              // the object separates a language builtin from a project member. Read
              // HERE, at the emit, because the post-pass has the callee NAME and
              // nothing else: `encode` alone cannot say which of the two it was.
              ...(got.viaMember ? { calleeObject: qObj } : {}),
              // W14 — the CONTAINER an index receiver reads from, kept apart from `calleeObject`
              // because the object of the member expression is `_m[k]`, not `_m`.
              ...(callObjectBase !== "" ? { calleeObjectBase: callObjectBase } : {}),
              // W14b — the TYPE a conversion receiver names (`IAccessManager(x).get()`).
              ...(callObjectConversion !== "" ? { calleeObjectConversion: callObjectConversion } : {}),
              // SOL-15 — the enclosing TYPE, captured here because the relationship's
              // SOURCE is the enclosing scope's LEAF name (`everything`, not
              // `Child.everything`), so the owner cannot be recovered from the row
              // afterwards. The first version tried, got no owner, and classified
              // every call as `inFileTypeMember` — a wrong answer produced by a
              // missing field rather than a wrong rule, which is the harder kind of
              // bug to see because the rule looks fine.
              ...(enclosingTypeOf() !== "" ? { calleeOwner: enclosingTypeOf() } : {}),
              ...(fn && findFirstChild(fn, "struct_expression") !== null ? { hasCallOptions: true } : {}),
            }, callBindOwner !== null ? { bindingTarget: true, dedupeAs: got.name } : {})
          }
          break
        }

        // `emit Transfer(...)` is NOT a call_expression — the grammar models the
        // whole thing as `emit_statement` with a `name:` field, and 168 exist in
        // the corpus. A callee pass over `call_expression` alone would publish
        // ZERO event edges for the entire language.
        case "emit_statement": {
          const nameNode = node.childForFieldName("name")
          if (nameNode) claimedCallees.add(nameNode.id)
          const got = calleeNameOf(nameNode)
          if (got && got.name !== "") {
            addRel(top().scope, got.name, ASTEngine.RelationshipType.Calls, 0.9, got.line,
              { isEventEmission: true })
          }
          break
        }

        // `revert MyError(...)` — a custom error is a CALL. The name is the first
        // NAMED child when it is a bare identifier; `revert("msg")` has no such
        // child, which is the structural difference (measured on the tree, not
        // assumed: `revert E(m)` puts the identifier and the `revert_arguments` as
        // SIBLINGS).
        // A CUSTOM ERROR is a call, and this case NEVER FIRED before SOL-15 measured
        // it. It tested `node.namedChild(0).type === "identifier"`, but the grammar
        // puts an `expression` WRAPPER there for all three spellings —
        // `revert Boom(1);`, `revert Solo;` and `revert("x");` each report
        // `expression` — so the guard was false for every possible input and the
        // branch was decoration. The corpus has custom errors declared in
        // `contracts/interfaces/draft-IERC6093.sol` and elsewhere, and not one
        // reached the graph as a call.
        //
        // The name is the same leaf the callee resolver reads, so `revert Boom(1)`
        // resolves through the call's `function` field and `revert Solo` through the
        // wrapper, and `revert("x")` resolves to nothing at all — a string is not a
        // name, which is the correct outcome rather than a missed row.
        case "revert_statement": {
          const first = node.namedChildCount > 0 ? node.namedChild(0) : null
          const calleeNode = first === null ? null
            : first.type === "call_expression" ? innerCalleeOf(first.childForFieldName("function"))
              : innerCalleeOf(first)
          const got = calleeNameOf(calleeNode)
          if (got && got.name !== "") {
            addRel(top().scope, got.name, ASTEngine.RelationshipType.Calls, 0.9,
              got.line, {
                isCustomErrorRevert: true,
                ...(enclosingTypeOf() !== "" ? { calleeOwner: enclosingTypeOf() } : {}),
              })
          }
          break
        }

        // `onlyOwner` in a function header, `Base(msg.sender)` in a constructor
        // header. grammar.js:765 — `modifier_invocation` is `$._identifier_path`
        // plus optional arguments, with NO field, so the name is the first
        // `identifier` child. `descend` stays TRUE so the arguments are read.
        //
        // TWO CONSTRUCTS WEAR ONE NODE TYPE, and the tree cannot tell them apart:
        // an APPLIED MODIFIER (`function f() onlyOwner`) and a BASE-CONSTRUCTOR CALL
        // (`constructor() Base(1)`). They are the same node with the same field-less
        // `identifier` child, so a test on the spelling cannot separate them — the
        // discriminator is RESOLUTION against the declaration name space (the prepass
        // above, plus the project index when one is present):
        //
        //   target resolves to a declared `modifier_definition` → DECORATES.
        //     The modifier is applied code that runs around the declaration's body;
        //     the decorated declaration is the source and the modifier is the target,
        //     the direction the vocabulary states ("a decorated declaration is
        //     decorated BY the decorator"). NOT a `calls` edge: an application is not
        //     a call site, and the fleet's relabel precedent is one site, one label.
        //   target resolves to a declared contract/interface/library → stays `calls`.
        //     It is the base constructor being invoked, not an annotation.
        //   neither → stays `calls` with `isModifierInvocation`, unresolved: the file
        //     and the index cannot say what the name is, so no decorates claim is made.
        //
        // MEASURED, whole admitted population (script/m14/solidity-extended-census.ts):
        // 144 decorates sites, 78 base-constructor calls, 0 ambiguous, 0 unresolved.
        // The 78 all sit in constructor definitions, and the 4 modifier applications
        // that also sit there are separated by the same resolution rule, not by the
        // enclosing declaration.
        case "modifier_invocation": {
          const id = findFirstChild(node, "identifier")
          if (id) {
            const name = id.text
            const line = id.startPosition.row + 1
            // in-file first: it is the strongest claim and needs no index.
            const inFileModifier = modifierNamesInFile.has(name)
            const inFileType = declaredTypeNamesForCalls.has(name)
            let projectType = false
            let projectMember = false
            let projectSymbol = false
            if (!inFileModifier && !inFileType && projectIndex) {
              projectType = projectIndex.typeKinds.has(name)
              if (!projectType) {
                projectMember = projectTables().memberOwners.has(name)
                projectSymbol = !projectMember && projectIndex.symbolNames.has(name)
              }
            }
            if (inFileModifier || projectMember || projectSymbol) {
              addRel(top().scope, name, ASTEngine.RelationshipType.Decorates,
                inFileModifier || projectMember ? 0.9 : 0.8, line, {
                  isModifierInvocation: true,
                  isAppliedModifier: true,
                  modifierResolution: inFileModifier ? "in-file"
                    : projectMember ? "project-member" : "project-symbol",
                  // W15b — the ENCLOSING TYPE, so a modifier applied on a contract whose base
                  // declares it can be resolved through that contract's inheritance closure. The
                  // edge had no owner at all, which is why the 17 cross-file modifier rows could
                  // not use the mechanism SOL-25 applied to calls.
                  ...(enclosingTypeOf() !== "" ? { decoratesOwner: enclosingTypeOf() } : {}),
                })
            } else {
              addRel(top().scope, name, ASTEngine.RelationshipType.Calls, 0.85, line, {
                isModifierInvocation: true,
                ...((inFileType || projectType) ? { isBaseConstructorCall: true } : {}),
              })
            }
          }
          break
        }

        case "new_expression": {
          // The `user_defined_type` is NOT a direct child: grammar.js nests it in
          // a `type_name` first, so `findFirstChild` returns null and the
          // `instantiates` edge silently disappears — which is exactly what the
          // first run measured (0 `instantiates` across a file containing
          // `A a = new A();`).
          const udt = findDescendant(node, "user_defined_type")
          const name = udtName(udt)
          if (name !== "") {
            addRel(top().scope, name, ASTEngine.RelationshipType.Instantiates, 0.95,
              (udt ?? node).startPosition.row + 1, { isNewExpression: true })
          }
          break
        }

        // SOL-10 — the OTHER struct spelling: `S { a: 1 }` in a primary-expression
        // position is a struct construction, and its NAME is in the `type:` field.
        // When it is a call's callee the `call_expression` case owns it, so
        // `isCalleeOf` is what keeps `t.call{value: 1}(...)` from emitting twice.
        case "struct_expression": {
          if (isClaimedCallee(node)) break
          const got = calleeNameOf(node.childForFieldName("type"))
          if (got && got.name !== "") {
            addRel(top().scope, got.name, ASTEngine.RelationshipType.Calls, 0.9, got.line,
              { isStructConstructor: true })
          }
          // `struct_field_assignment` / `call_struct_argument` names are bound by
          // the struct's and the function's own declarations; naming them from
          // the use site would produce an edge whose target resolves to a member
          // of a DIFFERENT owner, which is a different lie. Silent, and said so.
          descend = false
          break
        }

        // --------------------------------------------------------- references
        case "member_expression": {
          const prop = node.childForFieldName("property")
          if (!prop) break
          // SOL-27: the object-position receiver is a READ, not part of the callee.
          if (isClaimedCalleeOrWrapper(node)) break
          // SOL-7 — a global's members, and the META TYPE's members, are not
          // project members.
          const objectNode = node.childForFieldName("object")
          if (isEngineMemberObject(objectNode)) break
          const object = memberObjectName(node)
          // W14 — an INDEX receiver (`_m[k].pos`) names no object through `memberObjectName`.
          // The CONTAINER's name is recorded separately, so `viaObject` keeps its meaning
          // (the object the member hangs off) and the element-type table has a key to read.
          const objectBase = object === "" ? indexedBaseOf(objectNode) : ""
          addRel(top().scope, prop.text, ASTEngine.RelationshipType.Uses, 0.8,
            prop.startPosition.row + 1, {
              isMemberReference: true,
              ...(object !== "" ? { viaObject: object } : {}),
              ...(objectBase !== "" ? { viaObjectBase: objectBase } : {}),
            })
          break
        }

        case "identifier": {
          // SOL-2 — a READ is an identifier whose PARENT is an `expression`.
          const parent = node.parent
          if (!parent || parent.type !== "expression") break
          if (isClaimedCalleeDirect(node)) break
          if (top().yul) break
          // SOL-7 — `address(this).call(…)` puts a bare `this` under an
          // `expression`, so the positional read rule alone published
          // `uses -> this` for every occurrence. A global is not a read of
          // anything the file declares.
          if (GLOBAL_OBJECTS.has(node.text)) break
          // SOL-49 — a NAMESPACE NAME is not a value. `abi.decode(...)` puts a bare `abi` under an
          // `expression`, so this positional rule published `uses -> "abi"` (measured: 1 row,
          // `SignatureChecker.sol:155`). The member-object guard above already refuses `abi`/`type` as
          // RECEIVERS; this is the other end of the same construct, where the namespace name itself is
          // the identifier. Both are the language's surface, not the project's.
          if (NAMESPACE_OBJECTS.has(node.text)) break
          // SOL-W8 — a read of a function-scope BINDING (a parameter or a named return) is
          // published with the fleet binding spelling + `localBinding: true`, so the gate can
          // verify the claim in its own column instead of the name-keyed resolver answering with a
          // decoy declaration. Locals/state vars are NOT claimed: they are published symbols and
          // their reads resolve correctly (see bindingOwnerOf's refusal list).
          {
            const bindOwner = bindingOwnerOf(node.text)
            const bareLine = node.startPosition.row + 1
            // A claim RE-SPELLS a row this lane already emits. A name the lane's own SOL-7b
            // reserved-target guard refuses as a bare read (Yul builtin spellings such as
            // `caller`/`from`/`timestamp`/`chainid` used as parameter names — measured 204
            // whole-population rows) is NOT rescued into a claim: that would be an EMISSION
            // ADDITION with its own ruling, not a re-spelling, and the D2 edge total is an
            // invariant of this task. Those 204 are named as a measured opportunity in the
            // evidence page instead of being added silently.
            const bareRefused = isReservedTarget(ASTEngine.RelationshipType.Uses, node.text, { isVariableReference: true })
            if (bindOwner !== null && !bareRefused) {
              addRel(top().scope, `${bindOwner}${BINDING_SEP}${node.text}`, ASTEngine.RelationshipType.Uses, 0.75,
                bareLine, { isVariableReference: true, localBinding: true },
                { bindingTarget: true, dedupeAs: node.text })
            } else {
              addRel(top().scope, node.text, ASTEngine.RelationshipType.Uses, 0.75,
                bareLine, { isVariableReference: true })
            }
          }
          break
        }

        // ------------------------------------------------------------- silence
        // Named here so the F9 spec points at code rather than at an absence, and
        // so each reason lives beside the switch. Every one of these is either a
        // literal, a keyword, a wrapper, or a node whose whole content is
        // semantics the graph does not model.
        case "comment":
        case "string":
        case "string_literal":
        case "hex_string_literal":
        case "unicode_string_literal":
        case "number_literal":
        case "number_unit":
        case "boolean_literal":
        case "true":
        case "false":
        case "primitive_type":
        case "type_name":
        case "assembly_flags":
        case "assembly_statement":
        case "yul_evm_builtin":
        case "yul_boolean":
        case "yul_string_literal":
        case "yul_hex_string_literal":
        case "yul_hex_number":
        case "yul_decimal_number":
        case "yul_break":
        case "yul_continue":
        case "yul_leave":
        case "yul_label":
        case "layout_specifier":
        case "state_location":
        case "virtual":
        case "immutable":
        case "visibility":
        case "state_mutability":
        case "override_specifier":
        case "unchecked":
        case "enum_body":
        case "struct_body":
        case "contract_body":
        case "function_body":
        case "statement":
        case "expression":
        case "expression_statement":
        case "block_statement":
        case "yul_block":
        case "yul_assignment":
        case "if_statement":
        case "while_statement":
        case "for_statement":
        case "break_statement":
        case "continue_statement":
        case "do_while_statement":
        case "return_statement":
        case "return_parameter":
        case "revert_arguments":
        case "solidity_pragma_token":
        case "solidity_version":
        case "solidity_version_comparison_operator":
        case "pragma_value":
        case "any_pragma_token":
        case "any_source_type":
        case "inline_array_expression":
          break

        default: {
          // Every other construct: descend, emit nothing. The complexity count
          // happens above the switch — see the note there for why it cannot live in
          // this branch.
          break
        }
      }

      if (descend) {
        work.push({ node, exit: true })
        for (let i = node.childCount - 1; i >= 0; i--) {
          const c = node.child(i)
          if (c) work.push({ node: c, exit: false })
        }
      }
    }

    // ------------------------------------------------------------ SOL-11 pass
    // `overrides`, resolved AFTER the whole file, because a base may be declared
    // AFTER its subclass in source order — legal Solidity, and the corpus does
    // it. A candidate with no in-file target emits NOTHING: a fabricated target
    // sits at zero `unknownTargets` while being wrong.
    let overridesEmitted = 0
    let overridesEmittedExternal = 0
    let overridesUnresolved = 0
    /** SOL-11 — refused because a bare `override` over 2+ bases says one of them
     *  declares the member without saying which. A real ambiguity, not a gap. */
    let overridesAmbiguousBaseCount = 0
    for (const cand of overrideCandidates) {
      // SOL-11 — a bare `override` over SEVERAL header bases is genuinely
      // ambiguous (which base declares it?), and stays refused. An EXPLICIT list is
      // not: the compiler enforces that each named base declares the member.
      const bases = cand.explicit.length > 0
        ? cand.explicit
        : (cand.anyBase.length === 1 ? cand.anyBase : [])
      // `bases` IS the policy: an explicit list, else the single header base, else
      // empty for the 2+-bases case. So emptiness is the ONLY refusal condition,
      // and it is decided before the loop — gating inside the loop on `inFile` is
      // what made both an earlier draft drop the explicit-list case and a later one
      // drop the single-header-base case. Two bugs, one bad guard.
      if (bases.length === 0) {
        overridesUnresolved++
        overridesAmbiguousBaseCount++
        continue
      }
      let hit = false
      for (const base of bases) {
        // A contract listing ITSELF in `override(A, B)` is a diamond-inheritance
        // shape the grammar accepts; `overrides g -> B` inside `B` would be a
        // function overriding a member of its own owner, which is not a thing.
        if (base === cand.owner) continue
        if (!symbolMap.has(`${cand.owner}\u0000${cand.memberName}\u0000method`)) continue
        const members = membersByType.get(base)
        const inFile = members !== undefined && members.has(cand.memberName)
        // The shared companion hook, for the callers that DO populate it. Nothing
        // in production does — see the header — but reading it costs one lookup and
        // means this lane participates rather than only bypassing it.
        const companion = context?.overrideCompanion?.get(base)
        const viaCompanion = !inFile && companion !== undefined && companion.has(cand.memberName)
        const external = !inFile
        addRel(cand.memberName, base, ASTEngine.RelationshipType.Overrides, external ? 0.75 : 0.9, cand.line, {
          overridesMember: cand.memberName,
          baseType: base,
          ...(cand.explicit.length > 0 ? { baseNamedByOverrideSpecifier: true } : { baseFromContractHeader: true }),
          ...(external
            ? {
              externalBase: true,
              // A single header base is as strong as an explicit list: the compiler
              // requires SOME base to declare the member and there is only one
              // candidate. The reasonCode distinguishes them rather than merging
              // two different proofs under one label.
              reasonCode: cand.explicit.length > 0
                ? "named-by-override-specifier"
                : (viaCompanion ? "companion-index" : "single-header-base"),
              ...(viaCompanion ? { crossFileVerified: true } : {}),
            }
            : {}),
        })
        overridesEmitted++
        if (external) overridesEmittedExternal++
        hit = true
      }
      if (!hit) overridesUnresolved++
    }

    // ------------------------------------------------------------- SOL-15 calls
    // WHAT THIS IS FOR. Every `calls` edge used to be emitted from the callee NAME
    // ALONE, with no statement of whether that name is a symbol at all. The corpus
    // census then reported 1,786 targets "resolving to no declared symbol" and the
    // doc called the whole class expected — which is honest as far as it goes and
    // useless as a gate, because it lumps together four things that have nothing to
    // do with each other:
    //
    //   · `uint256(x)`, `address(p)` — a CONVERSION. Solidity's grammar models it as
    //     a `call_expression` whose callee is a `primitive_type`, so it is not a
    //     function call and its target is not a symbol. 40 in the corpus.
    //   · `abi.encode(…)`, `type(IERC20).interfaceId`, `super.f()`, `this.f()` — a
    //     language NAMESPACE, not a project member. 270.
    //   · a call to a modifier (`initializer()`), which invokes code but is not a
    //     function. 24 by name; see modifierNamesInFile.
    //   · and only then the real residue: a member or free function that this file
    //     cannot see because it is declared in ANOTHER file.
    //
    // So every `calls` edge now carries `calleeKind`, DERIVED — from the grammar for
    // the first two (the callee node's own type, and the member object), and from
    // this file's own declarations plus the inheritance closure for the rest. There
    // is deliberately NO hand-written list of "builtin member names" here. The first
    // draft of this measurement had one, containing `at`, `contains` and `length` —
    // and those are user-defined `EnumerableSet` methods declared in another file,
    // so the list would have silently reclassified real project edges as builtins.
    // A classification that needs a curated list to avoid eating live relationships
    // is not a classification.
    //
    // WHY A POST-PASS. Calls are emitted DURING the walk and a declaration may follow
    // its use — legal Solidity, and the corpus does it. Same reason SOL-11's override
    // resolution is a post-pass.
    const memberClosure = (owner: string, seen = new Set<string>()): Set<string> => {
      const out = new Set<string>()
      if (seen.has(owner)) return out
      seen.add(owner)
      for (const m of membersByType.get(owner) ?? []) out.add(m)
      for (const b of basesByContract.get(owner) ?? []) {
        for (const m of memberClosure(b, seen)) out.add(m)
      }
      return out
    }
    const closures = new Map<string, Set<string>>()
    for (const owner of membersByType.keys()) closures.set(owner, memberClosure(owner))

    const callKinds: Record<string, number> = {
      conversion: 0, namespaceBuiltin: 0, modifierInvocation: 0, baseConstructorCall: 0,
      localFunction: 0, inheritedMember: 0, inFileTypeMember: 0,
      crossFileInheritedMember: 0, projectMemberCandidate: 0,
      eventEmission: 0, errorRevert: 0, structConstructor: 0, external: 0, localBinding: 0,
      receiverTypedMember: 0, inheritedMemberQualified: 0, libraryStaticCall: 0,
    }
    // SOL-21 — the index's inheritance-closed member set per type, and the
    // name -> declaring-types table. Built once per file from the shared index rather
    // than per call, because a per-call walk of the inheritance graph is the shape of a
    // quadratic pass and this classifier runs on every call in the file.
    const projectAllMembers = new Map<string, Set<string>>()
    const projectMemberOwners = new Map<string, Set<string>>()
    /** W7 — the DECLARER of a member within a type's own inheritance closure, and how many
     *  project types declare that member name at all. `null` declarer = two bases declare it,
     *  which is a real conflict and not a resolution. */
    const projectMemberDeclarer = new Map<string, Map<string, string | null>>()
    const projectMemberDeclarers = new Map<string, number>()
    if (projectIndex) {
      const { memberOwners, allMembers, memberDeclarer, memberDeclarers } = buildResolutionTables(projectIndex)
      for (const [t, ms] of allMembers) projectAllMembers.set(t, ms)
      for (const [m, ts] of memberOwners) projectMemberOwners.set(m, ts)
      for (const [t, byName] of memberDeclarer) projectMemberDeclarer.set(t, byName)
      for (const [m, n] of memberDeclarers) projectMemberDeclarers.set(m, n)
    }
    for (const rel of relationships) {
      if (rel.type !== ASTEngine.RelationshipType.Calls) continue
      const md = rel.metadata as Record<string, unknown>
      // Bound once: `target` is optional on the relationship, and every branch below feeds it
      // to a Set/Map lookup or a (target: string) predicate. `?? ""` is what already happened at
      // runtime -- `has(undefined)` is `false`, and "" matches no member name -- so the
      // classification is unchanged and the "external" fallback still catches it.
      // MUTABLE because the resolution passes below REWRITE it, and every later pass must see the
      // spelling the earlier one published. It was a const while four passes each tested
      // `!target.includes(".")` against the ORIGINAL spelling: the static-library pass published
      // `Lib.shared` and the receiver pass, still reading the bare `shared`, overwrote it with its
      // own answer — a later pass silently undoing an earlier, better-evidenced one. MEASURED on the
      // SOL-25 fixture: `Lib.shared()` where `Lib` shadows the library reported `Lib2.shared`, i.e.
      // the static branch's own row was written and then replaced.
      let target = rel.target ?? ""
      // The SOURCE is the enclosing scope's qualified name, so the owner is
      // everything before the final separator. A file-scope source has no owner.
      const owner = typeof md.calleeOwner === "string" ? md.calleeOwner : ""
      const ownDirect = new Set<string>(membersByType.get(owner) ?? [])
      const ownInherited = new Set<string>()
      for (const b of basesByContract.get(owner) ?? []) {
        for (const m of memberClosure(b)) ownInherited.add(m)
      }
      let kind = ((): string => {
        // SOL-W8 — a CLAIMED function-scope binding callee is its own kind. Without this the
        // binding-spelled target (`f<NUL>op`) matches no declaration and falls through to
        // `external`, which would state something false about the row; the claim column and the
        // calleeKind must agree.
        if (md.localBinding === true) return "localBinding"
        // The three non-call shapes this language routes through `calls`, each tagged
      // by its OWN emit site: `emit E(...)`, `revert MyError(...)`, and `S{...}`.
      if (md.isEventEmission === true) return "eventEmission"
      if (md.isCustomErrorRevert === true) return "errorRevert"
      if (md.isStructConstructor === true) return "structConstructor"
      // A `modifier_invocation` whose target RESOLVED to a contract/interface/library is the
      // base constructor being invoked (`constructor() Base(1)`), not a modifier application —
      // the decorates discriminator split the node type by resolution before this pass runs.
      if (md.isBaseConstructorCall === true) return "baseConstructorCall"
        // A conversion's callee IS a primitive type word, which the reserved-token
        // module already recognises MECHANICALLY (`uint`/`int`/`bytes` + digits, or
        // a fixed type word) — so this needs no list of type names.
        if (isPrimitiveTypeToken(target)) return "conversion"
        const obj = typeof md.calleeObject === "string" ? md.calleeObject : ""
        if (obj === "abi" || obj === "type" || obj === "super" || obj === "this") return "namespaceBuiltin"
        if (modifierNamesInFile.has(target)) return "modifierInvocation"
        // ORDER MATTERS, and the first draft had it wrong in a way no corpus row
        // could catch: `own` was the member CLOSURE, which already contains the
        // inherited members, so `own.has(target)` was true for an inherited call and
        // EVERYTHING resolved as `localFunction` — leaving `inheritedMember`
        // unreachable. A classification whose most interesting branch cannot fire is
        // not tested by the corpus, because the corpus happens to have zero
        // same-file calls at all (measured: localFunction 0, inheritedMember 0 over
        // 3,878 edges — OpenZeppelin calls out of the file almost every time). The
        // fixture is what tests it, which is why validation/m14/fixtures/solidity/
        // call-resolution-sol15.sol exists.
        //
        // 1. declared directly on the enclosing type — a local function
        if (ownDirect.has(target)) return "localFunction"
        // 2. reachable through an in-file base — an inherited member
        if (ownInherited.has(target)) return "inheritedMember"
        // 3. a member of SOME OTHER in-file type reached through a receiver or a
        //    `using X for T` directive. Named `inFileTypeMember` rather than
        //    `libraryFunction` because a receiver can be a CONTRACT or a STRUCT too,
        //    and calling that "library" would state something the tree does not say.
        //
        // AND ONLY WHEN THERE IS A RECEIVER. A BARE callee is `this.f`-shaped: it can be declared
        // on the enclosing type, on its ancestors, or nowhere — it can NOT be a member of an
        // unrelated type in the same file. The first version ran this loop for bare callees too,
        // so `inherited()` on a contract whose base is in ANOTHER FILE was labelled
        // `inFileTypeMember` the moment any sibling type declared the same name, which both stated
        // something false and hid the row from the cross-file branch below. Measured on the SOL-25
        // fixture: `inherited()` in `Child is BaseA` read `inFileTypeMember` while `unique()` — the
        // name no sibling declares — read `crossFileInheritedMember`. The receiver-bearing shapes
        // (`x.twice()`, `Helpers.twice()`) are unchanged, which is what the SOL-15 fixture pins.
        if (obj !== "") {
          for (const [otherOwner, set] of membersByType) {
            if (otherOwner === owner) continue
            if (set.has(target)) return "inFileTypeMember"
          }
        }
        // SOL-21 — CROSS-FILE RESOLUTION, in two grades, and the grades are NOT
        // interchangeable. The project-wide census measured the split before this was
        // written, which is why it is two rows rather than one optimistic one:
        //
        //   crossFileInheritedMember  the OWNING contract's ancestors — followed
        //     through the index's inheritance graph — declare this name. The call site
        //     proves which type it means, because the owner is known and its ancestors
        //     are a fixed set. This is a RESOLUTION.
        //
        //   projectMemberCandidate  some project type declares this name, but WHICH one
        //     is undecidable: a Solidity `calls` edge carries no receiver type for a
        //     free function, so `toUint(x)` could be `SafeCast.toUint` or anything else
        //     that declares it. Naming the candidates is real information; calling it a
        //     resolution would not be.
        //
        // Collapsing these two would have turned 1,134 honest candidates into 1,134
        // confident facts, which is the exact failure this repo's evidence tiers exist
        // to prevent.
        if (projectIndex) {
          const closed = projectAllMembers.get(owner)
          if (closed?.has(target)) return "crossFileInheritedMember"
          const owners = projectMemberOwners.get(target)
          if (owners) return "projectMemberCandidate"
        }
        return "external"
      })()
      md.calleeKind = kind
      // SOL-26 — A CALL THIS ANALYZER HAS ALREADY CLASSIFIED EXTERNAL IS A DEPENDENCY NO PROJECT
      // DECLARATION ANSWERS. `calleeKind === "external"` is not a guess: the classifier reaches it
      // only after the file's own scope AND the project index both declined the name — so the claim
      // "the project declares nothing of this spelling" is exactly what it already measured, and the
      // arbiter verifies it against the same name model (it consults a claim only where `decls === 0`).
      // MEASURED class: 1,348 unresolved `calls`, dominated by the forge-std helpers (`assertEq`,
      // `vm.prank`, `deal`) that live OUTSIDE the admitted corpus — the lane's W3 wall, which is a
      // corpus/dependency boundary and not a resolver defect.
      if (kind === "external" && target !== "" && (rel.metadata as any).externalTarget !== true) {
        md.externalTarget = true
        md.externalVia = "call"
      }
      // W2 — A LANGUAGE NAMESPACE IS A CLAIM THE GATE CAN CHECK, not a bare name it must
      // guess at. `abi.encode` / `type(T).interfaceId` were published with target `encode` /
      // `interfaceId`, so the gate saw a bare name that names no declaration and counted it
      // unresolved (or ambiguous against an unrelated project `encode`). The namespace is
      // PART OF THE TARGET: publish `abi.encode` and the arbiter's list-verified
      // `languageNamespace` claim reads the root and verifies it. `super`/`this` are NOT
      // language namespaces — they are the receiver keywords of a real member call — so
      // they keep the bare target and their existing class.
      const namespaceObject = typeof md.calleeObject === "string" ? md.calleeObject : ""
      if (kind === "namespaceBuiltin" && (namespaceObject === "abi" || namespaceObject === "type") && target !== "" && !target.includes(".")) {
        rel.target = `${namespaceObject}.${target}`
        target = rel.target
        md.languageNamespace = [namespaceObject]
      }
      // W14 — STATIC LIBRARY CALL: the SOURCE spells the owner. `Math.min(…)`, `SafeCast.toUint(…)`
      // and `EnumerableSet.add(…)` all publish a bare member name today, so the gate has to choose
      // among every project declaration of `min` / `toUint` / `add`. But the call site already names
      // the library — publishing `<object>.<member>` states what the source says, and it is the
      // spelling the project's `qualifiedName` index resolves.
      //
      // TWO GUARDS, TWO DIFFERENT FACTS, and each was measured on the fixture after the other
      // proved insufficient:
      //  * the object's name must have exactly ONE project DECLARATION (`symbolCounts`) — two
      //    same-named libraries would make the qualified spelling ambiguous where the bare one
      //    resolved;
      //  * the object must not be a VALUE declared in this file — `Lib2.T internal Lib;` makes
      //    `Lib.shared()` a member call on a struct, and `symbolCounts` does NOT catch it (the
      //    index counts the library, not the variable: `Lib` still reads 1). Without this guard the
      //    row was published as `Lib.shared`, naming a library the call does not use.
      // `this` and `super` are not declarations and fall out on the count.
      if (projectIndex && typeof md.calleeObject === "string" && md.isMemberCall === true && target !== "" && !target.includes(".")) {
        const objectName = md.calleeObject
        if (objectName !== "" && !declaredVariableTypes.has(objectName) && (projectIndex.symbolCounts.get(objectName) ?? 0) === 1) {
          const declarer = projectMemberDeclarer.get(objectName)?.get(target)
          if (declarer !== undefined && declarer !== null) {
            rel.target = `${declarer}.${target}`
            target = rel.target
            md.ownerType = declarer
            md.calleeKind = "libraryStaticCall"
            kind = "libraryStaticCall"
          }
        }
      }
      // W7 — RECEIVER-TYPED MEMBER RESOLUTION, where the evidence is a DECLARED type and the
      // DECLARER that type's own inheritance closure names. `token.transfer(...)` is a bare
      // `transfer` today, so the gate has to choose among every project declaration of that
      // name; when the receiver is a state variable, local or parameter with ONE declared type,
      // and that type's closure contains the member, the owning declaration is determined by
      // the site, not guessed. The target becomes `<DeclaringType>.<member>` — the spelling the
      // project's own `qualifiedName` index resolves — and `receiverType` records the evidence.
      //
      // TWO GUARDS, EACH A MEASURED FAILURE:
      //  * the DECLARER's type name must be declared ONCE project-wide (`symbolCounts`) — that is
      //    what makes `<Declarer>.<member>` a single key. A first version instead required the BARE
      //    name to be declared by more than one type, a proxy that blocked 251 rows whose evidence
      //    is complete (`pos` is declared by one type but collides with non-member names) and that
      //    proved nothing about the qualified spelling.
      //  * a `null` declarer — two bases in the receiver's closure declare the member. Solidity
      //    requires an override to disambiguate that, so no single owner can be named here.
      // THE RECEIVER MAY BE A CONTAINER, NOT A VALUE (W14): `_m[k].pos(i)` has no `calleeObject`, so
      // the container name is read from `calleeObjectBase` and its ELEMENT type from the mapping/array
      // declaration. If the container's own name is declared with two types, the element type is not
      // a fact about the site and the row is left alone — the same rule as everywhere else here.
      // `calleeObject` is PRESENT AND EMPTY on an index receiver (the emit spells every member call's
      // object, and for `_m[k].pos` that object is not an identifier). Testing `typeof === "string"`
      // therefore selected "" and never the base — the container branch was unreachable by exactly
      // the shape it exists for. The fallback is on EMPTINESS, not on presence.
      const calleeObject = typeof md.calleeObject === "string" ? md.calleeObject : ""
      const receiverName = calleeObject !== ""
        ? calleeObject
        : (typeof md.calleeObjectBase === "string" ? md.calleeObjectBase : "")
      // W14b — a conversion receiver's TYPE is the site's own statement, so it is not looked up in
      // the declared-variable table at all; it must still be a declared project type to name a
      // declarer, and that is checked by the `memberDeclarer` lookup below.
      const conversionReceiver = typeof md.calleeObjectConversion === "string" ? md.calleeObjectConversion : ""
      // A CONVERSION receiver has NO variable name at all, so the outer test cannot be `name !== ""`:
      // measured, that single condition made all 90 conversion rows unreachable while every fact they
      // need (`calleeObjectConversion`) was already on the edge.
      if (projectIndex && (receiverName !== "" || conversionReceiver !== "") && target !== "" && !target.includes(".")) {
        const types = declaredVariableTypes.get(receiverName)
        const element = containerElementTypes.get(receiverName)
        // A CONTAINER receiver takes its ELEMENT type, not the container's own declared type:
        // `_roleMembers` is declared `mapping(...)`, and `_roleMembers[role]` is the value.
        const receiverType = types !== undefined && types.size !== 1
          ? undefined
          : (element ?? (types !== undefined ? [...types][0] : undefined))
        const isContainer = conversionReceiver !== "" || element !== undefined
        // A CONVERSION receiver states its own type, so it needs no lookup at all; a CONTAINER
        // receiver's type is the element; a VALUE receiver is the declared type. The two constructs
        // that are NOT a variable read answer the qualified-name question directly.
        const effectiveReceiverType = conversionReceiver !== "" ? conversionReceiver : receiverType
        // THE GUARD DIFFERS BY CONSTRUCT, AND EACH IS THE ONE ITS CONSTRUCT NEEDS. A container or
        // conversion receiver asks whether `<Type>.<member>` is ONE key (`symbolCounts` on the type
        // name) — the bare-name collision count had blocked all 251 W14 rows, and those rows' bare
        // names collide with NON-MEMBER symbols, which says nothing about the qualified spelling.
        // A value receiver keeps the established guard: rewrite only when the bare name is declared
        // by more than one type, so the pass touches only rows that can actually be ambiguous and
        // does not churn spellings that already resolve.
        const mayNameOneDeclaration = isContainer
          ? (projectIndex.symbolCounts.get(effectiveReceiverType ?? "") ?? 0) === 1
          : (projectMemberDeclarers.get(target) ?? 0) > 1
        if (effectiveReceiverType !== undefined && mayNameOneDeclaration) {
          const declarer = projectMemberDeclarer.get(effectiveReceiverType)?.get(target)
          if (declarer !== undefined && declarer !== null) {
            rel.target = `${declarer}.${target}`
            target = rel.target
            md.receiverType = effectiveReceiverType
            md.ownerType = declarer
            md.calleeKind = "receiverTypedMember"
            kind = "receiverTypedMember"
          }
        }
      }
      // W15 — THE IMPLICIT-`this` CALL: a bare callee that the analyzer has already placed in an
      // ancestor's member set (`crossFileInheritedMember`). The site proves the ENCLOSING TYPE, and
      // that type's inheritance closure names exactly one declarer — so the declaration is
      // determined by the site even though the bare spelling collides with every other type in the
      // project that declares the same member name. Publishing `<DeclaringType>.<member>` is the
      // spelling the project's own `qualifiedName` index resolves.
      //
      // THE GUARDS ARE THE SAME MEASURED ONES AS W7: the name must be declared by more than one
      // project type (otherwise the bare spelling already names one declaration, and a qualified
      // spelling can collide where the bare one did not), and the closure must name exactly one
      // declarer (two bases declaring the member is a Solidity conflict, not a resolution).
      if (projectIndex && (kind === "crossFileInheritedMember" || kind === "inheritedMember") && owner !== "" && target !== "" && !target.includes(".")) {
        if ((projectMemberDeclarers.get(target) ?? 0) > 1) {
          const declarer = projectMemberDeclarer.get(owner)?.get(target)
          if (declarer !== undefined && declarer !== null && declarer !== owner) {
            rel.target = `${declarer}.${target}`
            target = rel.target
            md.ownerType = declarer
            md.calleeKind = "inheritedMemberQualified"
            kind = "inheritedMemberQualified"
          }
        }
      }
      callKinds[kind] = (callKinds[kind] ?? 0) + 1
    }

    // W7 — the same receiver-typed resolution for member READS (`obj.m`), through the `viaObject`
    // the member_expression case already records. Kept separate from the calls loop because a read
    // has no calleeKind and must not be counted as one. The guards are the CALLS loop's guards,
    // for the same measured reasons.
    if (projectIndex) {
      for (const rel of relationships) {
        if (rel.type !== ASTEngine.RelationshipType.Uses) continue
        const md = rel.metadata as Record<string, unknown>
        if (md.isMemberReference !== true) continue
        // Same emptiness rule as the calls branch: an absent `viaObject` is not the only way a read
        // has no object — an index receiver has none, and the CONTAINER's name is the fallback.
        const viaObject = typeof md.viaObject === "string" ? md.viaObject : ""
        const receiverName = viaObject !== ""
          ? viaObject
          : (typeof md.viaObjectBase === "string" ? md.viaObjectBase : "")
        if (receiverName === "") continue
        const target = rel.target ?? ""
        if (target === "" || target.includes(".")) continue
        const types = declaredVariableTypes.get(receiverName)
        const element = types === undefined ? containerElementTypes.get(receiverName) : undefined
        const receiverType = types !== undefined && types.size === 1 ? [...types][0] : element
        if (receiverType === undefined) continue
        const declarer = projectMemberDeclarer.get(receiverType)?.get(target)
        if (declarer === undefined || declarer === null) continue
        rel.target = `${declarer}.${target}`
        md.receiverType = receiverType
        md.ownerType = declarer
      }
    }

    // W15b — THE INHERITED MODIFIER APPLICATION, through the same closure the calls pass reads.
    // `onlyBoss` applied in a contract whose base (in another file) declares it: the site proves the
    // enclosing type, that type's closure names one declarer, and the modifier name is declared by
    // more than one project type — so the bare spelling collides and the qualified one does not.
    if (projectIndex) {
      for (const rel of relationships) {
        if (rel.type !== ASTEngine.RelationshipType.Decorates) continue
        const md = rel.metadata as Record<string, unknown>
        if (typeof md.decoratesOwner !== "string" || md.decoratesOwner === "") continue
        const target = rel.target ?? ""
        if (target === "" || target.includes(".")) continue
        if ((projectMemberDeclarers.get(target) ?? 0) <= 1) continue
        const owner = md.decoratesOwner
        const declarer = projectMemberDeclarer.get(owner)?.get(target)
        if (declarer === undefined || declarer === null || declarer === owner) continue
        if ((projectIndex.symbolCounts.get(declarer) ?? 0) !== 1) continue
        rel.target = `${declarer}.${target}`
        md.ownerType = declarer
        md.modifierResolution = "inherited-member"
      }
    }

    // ---------------------------------------------------------- SOL-12 exports
    // The compilation-unit surface. Structural: the tree states which
    // declarations are at file scope and which are members.
    const exportedNames = new Set<string>()
    for (const { name, line } of topLevelExports) {
      if (exportedNames.has(name)) continue
      exportedNames.add(name)
      addRel(fileName, name, ASTEngine.RelationshipType.Exports, 1.0, line,
        { isCompilationUnitSurface: true })
      exports.push({
        name,
        range: this.lineRange(line),
        metadata: { soliditySpecific: true, isFileScopeDeclaration: true },
      })
    }

    // ------------------------------------------------------------------ imports
    /**
     * `imports` — THE DECLARED TYPE WAS PARSED, LABELLED, AND NEVER EMITTED.
     *
     * `import_directive` has been handled since the parser grew a Solidity grammar: the branch reads the
     * source path, the braced list, the alias and `any_source_type`, and pushes both `importEdges` (for the
     * `references` edges below) and a well-formed `ASTEngine.ImportInfo` into `imports`. What it never did
     * was mint an `imports` RELATIONSHIP: `grep -c 'RelationshipType.Imports' real-solidity-analyzer.ts`
     * was **0**, so a file could import six modules and the graph recorded no dependency on any of them —
     * the dependency existed only as a `references` edge carrying `import: true`, which is a claim about a
     * NAME, not about a FILE.
     *
     * WHY THE EMISSION IS PER PATH AND NOT PER NAME. This loop's `references` arm is per imported NAME,
     * because a reference is to a name: `import {A, B} from "./X.sol"` names two things and earns two
     * reference edges. A dependency is on a FILE, and that statement names one — emitting per name would
     * assert the same file dependency N times and inflate the type by the size of every braced list. The
     * braced form is the COMMON one (measured: 826 `import_directive`, "the braced form is the common one
     * in OpenZeppelin"), so the difference is not academic.
     *
     * THE TARGET IS THE SPECIFIER, matching every other lane in the fleet: `imports <fileModule> -> <path>`.
     * `verifyExternalClaim` will classify a path-like target `externalUnverified` — that is a CLAIM column,
     * never a resolution, and it is the same treatment `imports` gets in the lanes that have always emitted
     * it. Artifact: validation/m14/verification/TYPE-GAP-PLAN.md, gap 1.
     */
    /**
     * SOL-REMAP — THE PROJECT'S OWN REMAPPING TABLE, WHICH `solc` APPLIES BEFORE ITS FILE TEST.
     *
     * Foundry resolves `@openzeppelin/contracts/utils/Strings.sol` through `remappings.txt`
     * (`@openzeppelin/contracts/=contracts/`), so that specifier NAMES
     * `<root>/contracts/utils/Strings.sol` — a file that exists, and that the same target is imported
     * relatively elsewhere (`./Strings.sol`) where it binds. This analyzer tested the specifier
     * literally, found no such file, wrote `sourcePathClaim`, and
     * `solidity-external-declaration.ts` promoted it to EXTERNAL as
     * `solidity-import-path-outside-corpus`. MEASURED on the OpenZeppelin corpus: 73 rows, all 73
     * wrong, and the relative control binds 798/798 — one unapplied table, not 73 judgements.
     *
     * Read ONCE PER FILE, not once per edge, and only when the file actually imports something.
     * `forge-std=lib/forge-std/src` stays unaffected on the merits: the target directory holds no
     * `.sol` file, so the rewritten candidate still fails the existence test and the row is still
     * claimed absent — which is the correct answer, and the falsifier checks it.
     */
    const remapRoot = importEdges.length > 0 ? findSolidityRemappingRoot(filePath, context?.projectRoot) : null
    const remapTable = remapRoot !== null ? readSolidityRemappings(remapRoot) : null
    {
      const seenImportPath = new Set<string>()
      for (const e of importEdges) {
        if (!e.path || seenImportPath.has(e.path)) continue
        seenImportPath.add(e.path)
        // THE SPECIFIER, REMAPPED. `remapped` is what the specifier NAMES once the project's table
        // is applied. A relative specifier is never remapped (solc does not remap it either), and a
        // corpus with no table is a no-op — so this can only ADD resolution, never relocate a path
        // the source already located.
        const remapped = applySolidityRemapping(e.path, remapTable)
        // THE FILE CLAIM, WHERE THE FILE IS REALLY THERE. An `imports` target is a module
        // SPECIFIER, so the gate's declaration key space cannot resolve it — 932 rows read
        // `unresolved` by construction. That is not the same as "says nothing checkable":
        // the project can be asked whether it carries the file the specifier names, and
        // `fileClaimForTarget` answers that from the filesystem in this lane's admitted
        // extension. The guard writes the claim only when the file exists, so it can never
        // refute and can never excuse a missing dependency. The written path stays in
        // `importPath`; the claim is a separate, project-relative fact.
        const claim = typeof context?.projectRoot === "string" && context.projectRoot.length > 0
          ? fileClaimForTarget({
              projectRoot: context.projectRoot,
              filePath,
              admittedExtensions: ["sol"],
              // THE FILE TEST RUNS ON WHAT THE SPECIFIER NAMES, not on the literal spelling.
              written: remapped ?? e.path,
            })
          : null
        addRel(fileName, e.path, ASTEngine.RelationshipType.Imports, 1.0, e.line, {
          import: true,
          importPath: e.path,
          ...(claim !== null ? { importProjectFile: claim } : {}),
          // THE REWRITE IS PUBLISHED, NOT HIDDEN. A reader can see this row was resolved through
          // the project's table rather than from the specifier as written, so a remapped binding is
          // never mistaken for a literal one and a regression here is visible in the store.
          ...(remapped !== null ? { importSpecifierRemappedTo: remapped } : {}),
          // SOL-28 — AND WHEN THE PATH IS NOT A PROJECT FILE, THE SOURCE-PATH CLAIM IS THE TRUE ONE:
          // nothing the project ADMITS resolves to this written path (`forge-std/Test.sol`,
          // `@openzeppelin/contracts/utils/math/Math.sol`). Its polarity is the inverse of the file
          // claim's and the project's own admitted list is the whole evidence.
          ...(claim === null ? { sourcePathClaim: [e.path] } : {}),
          ...(e.isNamespace ? { isNamespaceImport: true } : {}),
        }, { pathTarget: true })
      }
    }

    for (const e of importEdges) {
      if (e.name === "*") {
        addRel(fileName, e.path, ASTEngine.RelationshipType.References, 1.0, e.line, {
          import: true,
          isNamespaceImport: true,
        })
        continue
      }
      addRel(fileName, e.name, ASTEngine.RelationshipType.References, 1.0, e.line, {
        import: true,
        importPath: e.path,
        // A namespace import IS a namespace import, and the ALIASED form
        // (`import * as Utils from …`) was not labelled as one — only the bare form
        // carried the marker. So nothing in the output said which edges came from a
        // namespace import, and the marker selected the wrong set: a filter keyed on
        // `isNamespaceImport` removed the bare import (which the F9 gate already
        // suppresses) and left the aliased one standing.
        ...(e.isNamespace ? { isNamespaceImport: true } : {}),
      })
    }

    const detectedPatterns = [...patterns]
    const detectedFrameworks = [...frameworks]

    // SOL-21 — ONE FLAG ON EVERY ROW, so the output is self-describing.
    //
    // The index is built from the file set the run is indexing, which for an INCREMENTAL
    // run is a subset of the project. That means the same edge can be `extends` +
    // `kindUnresolved` in one run and `implements` in the next, and a call can be
    // `external` in one and `crossFileInheritedMember` in the other. That is run-
    // dependence, and it is the one thing that would make this feature worse than
    // useless: a store that holds both would contain contradictory facts for one edge.
    //
    // It is not hidden, it is LABELLED. Every relationship carries
    // `projectIndexSupplied`, so a consumer can always tell "this is a per-file answer"
    // from "this was settled with project knowledge", and a row whose kind is
    // `kindUnresolved` is not in conflict with one that was settled — the first says it
    // does not know. Enrichment is then MONOTONIC: a full re-index can only add
    // resolution, never contradict a settled answer, because a settled answer is only
    // ever written when the index knew.
    if (projectIndex) {
      for (const rel of relationships) {
        const md = rel.metadata as Record<string, unknown>
        if (md.projectIndexSupplied === undefined) md.projectIndexSupplied = true
      }
    }

    // S2-30 — the LAST write to relationship metadata before the envelope is returned, so
    // every `externalTarget` a site above (or a pass below it) wrote is mirrored here. See
    // the helper's comment for why the emit-time chokepoint is the wrong place.
    mirrorExternalFlag()

    return {
      language: "solidity",
      symbols,
      relationships,
      imports,
      exports,
      errors: [],
      metadata: {
        complexity: symbols.length + relationships.length,
        linesOfCode: lines.length,
        cyclomaticComplexity,
        framework: detectedFrameworks[0],
        patterns: detectedPatterns,
        detectedFrameworks,
        frameworkPatterns: detectedPatterns.map((p) => ({
          framework: "Solidity",
          patterns: [{ type: "usage", detected: true, description: p }],
        })),
        architecturalInsights: [],
        architecturalScore: Math.min(100, 60 + relationships.length),
        codeQuality: "Excellent",
        hasTypeInference: false,
        hasFrameworkIntelligence: true,
        analysisVersion: "6.0-sol-module-owners-lines-tiers",
        // Reported rather than hidden — see the F9 spec and the surface measure.
        commentsRead,
        commentsAttached,
        documentedSymbols,
        symbolsWithComplexity,
        symbolsWithQualifiedCalls,
        ...(caseAudit ? { __caseHits: __hits, __caseEmits: __emits } : {}),
        inheritanceKindsResolvedProjectWide,
        natSpecCheck: {
          symbolsWithUndocumentedParams,
          symbolsWithOverDocumentedParams,
          undocumentedParams: natSpecUndocumentedParams,
          overDocumentedParams: natSpecOverDocumentedParams,
          returnDocumentedWithoutReturn: natSpecReturnWithoutReturn,
          overDocumentedSamples: overDocumentedSamples.slice(0, 10),
          returnWithoutReturnSamples: returnWithoutReturnSamples.slice(0, 10),
          _note: "SOL-23. Documentation checked against the signature, both halves in the same tree. `undocumentedParameters` is usually benign — plenty of code documents only the interesting parameters. The other two are real errors in the source: a `@param` naming a parameter the function does not have, and a `@return` on a function that returns nothing. Reported as counts and samples, never as relationships: there is no second symbol and no second file for an edge to connect, and an edge to a parameter that may not exist would put a target in the graph no project declares.",
        },
        callKinds,
        overridesEmitted,
        overridesEmittedExternal,
        overridesUnresolved,
        overridesAmbiguousBaseCount,
        engineCallsSuppressed,
        getterSymbols,
        storeRefusedDeclarations,
        storeRefusedNames: [...storeRefusedNames].sort(),
        symbolsSuppressedOnRecoveryLines,
        // The SET, not just the count, and for a testable reason: SOL-6's mutant
        // has to reinstate what the narrower rule would have emitted, and a revert
        // written from a count alone cannot be written generically — it would have
        // to hard-code the fixture's line, which measures the fixture rather than
        // the behaviour. The list is also the same fact at a resolution a reader
        // wants: which lines of this file the parser could not handle.
        recoveryLinesList: [...recoveryLines].sort((a, b) => a - b),
        implementsCrossFileUnresolved: extendsUnresolvedAsInterface,
      // Not `Partial<FileMetadata>`: the declared return type is
        // `FileMetadata & Partial<FileMetadata>`, and casting to the Partial half made
        // `complexity` optional even though it is set two lines into this literal, which
        // is what the assignment rejected. `FileMetadata` also carries
        // `[key: string]: any`, so the Solidity-specific keys above need no exemption.
      } as ASTEngine.FileMetadata,
    }
  }

  // ---------------------------------------------------------------- helpers

  /** SOL-1 — the file's own basename, extension included. */
  private basenameOf(filePath: string): string {
    const normalized = filePath.split("\\").join("/")
    const base = normalized.slice(normalized.lastIndexOf("/") + 1)
    return base.length > 0 ? base : "contract.sol"
  }

  private lineRange(line: number): ASTEngine.UniversalSymbol["range"] {
    return {
      startLine: line, startColumn: 1, endLine: line, endColumn: 1,
      startIndex: 0, endIndex: 0,
    }
  }

  private nodeToRange(node: Node): ASTEngine.UniversalSymbol["range"] {
    // W1: `endPosition.row + 1` is one past the last line when the node ends at the START
    // of the row after its final token — which is exactly what a whole-document node does in
    // a file whose last line is terminated. A symbol ending at the start of line L does not
    // occupy L, so the end is clamped by one. Measured: every such file stored its `module`
    // symbol as `1-<line_count + 1>`, breaking the invariant `line_end <= file.line_count`.
    const endRow = node.endPosition.row + 1
    const endsAtLineStart = node.endPosition.column === 0 && endRow > 1
    const endLine = endsAtLineStart ? endRow - 1 : endRow
    return {
      startLine: node.startPosition.row + 1,
      startColumn: node.startPosition.column + 1,
      endLine,
      endColumn: node.endPosition.column + 1,
      startIndex: node.startIndex,
      endIndex: node.endIndex,
    }
  }
}
