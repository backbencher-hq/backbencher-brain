# Solidity analyzer — `real-solidity-analyzer.ts`

Every number in this document is re-derivable by a command named beside it. Where a
number could not be derived, it says so. The three claims this lane's handoff
carried that turned out to be **wrong** are recorded where they bite rather than
quietly dropped, because a handoff is not evidence.

---

## Provenance

Two different claims, deliberately not merged.

**What upstream is.** `tree-sitter-solidity@1.2.13`, vendored at
`grammars/tree-sitter-solidity/`, with the generated `grammars/tree-sitter-solidity/src/grammar.json` and
`grammars/tree-sitter-solidity/src/node-types.json` checked in alongside `grammar.js` so the pin gate can compare
source to bytes. Declared in the `LANES` table of
`script/m14/verify-grammar-pins.ts`; the generated record is
`validation/m14/grammar-pins.json`.

**What we ship.** `wasm/tree-sitter-solidity.wasm`, sha256
`07420813d7668445152a5d5d2017e0fb84cb27342257e1add3cc7462eec7f811`, 508,582 bytes,
ABI 15, 531 node types, 35 fields, **byte-identical to the npm tarball's own wasm**
with **zero local patches**.

Those are different claims and the difference is the whole reason this lane's grammar
needs no work queue. A local rebuild would replace a published artifact with one that
merely resembles it: a rebuild's sha256 is not a function of its source across
toolchain versions, so nothing would object to drift. Byte-identity with a file
somebody else shipped is the only provenance kind structurally immune to the failure
the PowerShell lane hit — a pin record claiming 8 patches against bytes containing 7,
invisible to every structural check because sha, length and surface digest all agreed.

**There is no build step and none is wanted.** The package publishes a prebuilt wasm,
so the bytes are the maintainer's artifact. Re-derive the identity with
`npm pack tree-sitter-solidity@1.2.13` plus a `sha256sum` of the extracted wasm; the
pin gate additionally compares the wired bytes against a durable mirror at
`~/.bb/wasm/tree-sitter-solidity.npm-1.2.13.wasm`, so the claim survives that copy
disappearing.

**What the corpus is.** `OpenZeppelin/openzeppelin-contracts` at
`32b5b8c4655448291e27272d43607b9e3ae8c1d8`, 420 tracked `.sol` files of which **389
are production** (`test/` and `*.t.sol` excluded). Real production Solidity, not a
tutorial set — which is why the draw is 0% damaged and why this lane has no grammar
work queued.

---

## Language

- Analyzer file: `src/ast/real-solidity-analyzer.ts`
- Parser: `tree-sitter-solidity@1.2.13`, vendored at `grammars/tree-sitter-solidity/`, with the generated `grammar.json` and `node-types.json` checked in alongside `grammar.js`
- Language detection: extensions `.sol`
- Wired in: `engine.ts` `getAnalyzer` → `RealSolidityAnalyzer`

## Symbol contract

| Field | Supported? | How extracted |
| --- | --- | --- |
| name | yes | declaration node's name text |
| kind | yes | `ASTEngine.SymbolKind` per declaration: contract **and library** → `class`; interface → `interface`; function → `method` at contract scope, `function` at file scope; **modifier and fallback/receive → `method`** (a modifier is not a distinct kind); constructor → `constructor`; event → `event`; struct → `struct`; enum → `enum`; enum value → `enum_member`; state variable → `property`; constant/immutable → `constant`; local → `variable`; user-defined value type → `type`; file → `module` |
| qualified/container name | yes | contract-scoped declarations carry the contract as container; `qualified_calls` names the qualified call expressions a symbol makes (SOL-20) |
| ownerName / ownerKind | yes | members owned by their declaring contract/function; `ownerKind` is the enclosing declaration's kind — `contract`, `interface` or `library` (SOL-18) |
| range (start/end line + column) | yes | node positions |
| parameters | yes | function parameters from the parameter list |
| returnType / type | yes | return types from the function signature |
| documentation/comments | yes | NatSpec `///` and block form attach to the NEXT declaration as `docstring`, `comments`, `docstringKind` and `docTags` (SOL-16); `undocumentedParameters` / `overDocumentedParameters` / `returnDocumentedWithoutReturn` check the documentation against the signature (SOL-23) |
| complexity metrics | yes | per-symbol cyclomatic `complexity` attributed through the frame stack (1 + branch nodes inside that frame, nested declarations excluded) and `ownerKind` (SOL-18) |
| syntax errors | yes | syntax errors are engine-owned |
| decorators/attributes | yes | applied modifiers are published as the `decorators` name list on the decorated declaration (SOL-17); they are ALSO a relationship — `decorates`, see the claim table |

## Relationship ontology

The 14-value canonical register, one row per value, derived from the analyzer's own emission
sites (`src/ast/real-solidity-analyzer.ts`, `RelationshipType.` references) and no further. The
scope matters and is stated per row: most values are emitted per file, while `extends`,
`implements` and `decorates` gain resolution when production supplies
`AnalyzeContext.projectIndex` (SOL-21) — the arm numbers differ between the per-file and indexed
runs, and the D2/D3 sections carry both. **Code locations in this table are line numbers in
`src/ast/real-solidity-analyzer.ts` unless another file is named.**

| Relationship type | Emitted? | How resolved | Confidence model |
| --- | --- | --- | --- |
| `calls` | ✅ yes | The call-expression callee (`call_expression` :2519), the Yul call target (`yul_function_call` :2345), `emit E(…)` (:2567), `revert Err(…)` (:2598) and struct construction (`struct_expression` :2699); the callee is read through the grammar's wrappers by `calleeNameOf` (SOL-9), and every row is post-labelled `calleeKind` (SOL-15): `localFunction` · `inheritedMember` · `crossFileInheritedMember` · `inFileTypeMember` · `projectMemberCandidate` · `external` · `eventEmission` · `errorRevert` · `structConstructor` · `namespaceBuiltin` · `localBinding` · `modifierInvocation` (unresolved/base-constructor only) · `conversion` (no edge — a conversion is not a call). Engine builtins are refused at the emit site (SOL-7b). | `0.9` for ordinary/Yul/event/error/struct-constructor rows, `0.85` for the unresolved modifier-invocation fallback; `evidenceClass: usage_contextual`. |
| `extends` | ✅ yes | An `inheritance_specifier` whose ancestor is not bound to an in-file `interface_declaration` (and is not settled as an interface by the project index) — SOL-5. Emitted per file, and the kind is SETTLED when production supplies the index (SOL-21: 588→488 extends, 7→107 implements). | `1.0` / `structural` when the base's kind is settled in-file or by the index; `0.9` / `inferred` with `kindUnresolved: true`, `assumedKind: extends`, `reasonCode: "base-not-declared-in-file"` and `externalVia: "base"` when neither the file nor the index declares it (SOL-19/SOL-27). |
| `implements` | ✅ yes | The same heritage ternary (:1948): an ancestor bound to an in-file `interface_declaration`, or settled as an interface by the project index (SOL-5/SOL-21). Solidity has no `implements` clause — the value is reached by adapted semantics (SOL-R1), not by reading a keyword. | `1.0` / `structural` when the interface is settled; `0.9` / `inferred` when the base's kind is undecided (`kindUnresolved`). |
| `uses` | ✅ yes | Read positions, POSITIONAL not name-list (SOL-2): a type mention in a type position (`user_defined_type` :2413), a member read (`member_expression` :2724), a bare `identifier` read (:2765), a Yul path segment (:2380), and function-scope binding reads published as fleet claims `<callable>\0<binding>` with `localBinding: true` (:2375/:2761). **Declared scope limit:** a member of a built-in global (`msg.sender`, `block.timestamp`, `tx.gasprice`, `this`/`super` members) is refused (SOL-7), so `uses` names project members only. **A NAMESPACE NAME IS NOT A VALUE** (SOL-49, 2026-12-13): `abi` and `type` are the language's namespaces, so `abi.decode(...)` publishes neither a member read nor a bare identifier read — measured 1 row (`SignatureChecker.sol:155`) that survived every other guard because in that construct `abi` is the bare identifier, not a receiver. **A CAST OF A GLOBAL IS STILL A GLOBAL** (SOL-46, 2026-12-13): `address(this).balance`, `address(x).code`, `payable(x).balance` are members of the LANGUAGE's `address` type and are refused too. The guard took three attempts because the tree has two different shapes —
`address(this)` is `expression > type_cast_expression > primitive_type`, while `payable(x)` is `expression > payable_conversion_expression` (no `primitive_type` child at all) — so a guard that knew only the cast suppressed `.code` and still published `.balance` (42 rows). **An `address`-TYPED VARIABLE's member is ALSO a language member** (SOL-46b, 2026-12-13): `instance.code`, `target.code.length`, `to.balance` are refused too, because `declaredVariableTypes` (filled from the same `collectParameters` the published signature uses) proves the receiver's type — a name declared with TWO types is skipped rather than chosen, so the ambiguous case stays in the GAP. Measured 24 rows, then 2.
**A `try … returns (bytes4 retval)` NAMED RETURN is a function-scope binding** (SOL-48, 2026-12-13): the grammar hangs those parameters off a `parameter` node under a `statement`, not under a callable definition, so `collectParameters` never saw them and 4 `retval` / 2 `response` reads stayed bare. A `parameter` whose parent is not a callable definition is now registered into the frame's bindings.
**A Yul multi-segment path's FIRST segment is the binding** (SOL-45, 2026-12-13): `slot := arr.slot` publishes `<callable>\0arr` with `localBinding: true`, because `arr` is the binding and `slot` is the member. The guard had required a ONE-segment path — a right rule about the leaf applied to the root — which left ~20 parameter reads unpublished and counted as unexplained. | `0.7` Yul path segment · `0.75` bare read / binding claim · `0.8` member read · `0.85` type mention; `evidenceClass: usage_contextual`. |
| `imports` | ✅ yes | One edge per module PATH, not per imported name — `import {A,B} from "./X.sol"` is one file dependency and two `references` (SOL-R6); `import_directive` reads the source, braced list, alias and `any_source_type`, and the target is the module specifier as written, with the symbol-name guard bypassed only via `pathTarget` (:3362). Also published through the payload channel as `import-site: ImportInfo[]` — **`module`, `items`, `isDefault`, `isNamespaceImport`, `path`, `metadata`** (SOL-32, 2026-12-13). This cell previously said (`source`, `imported`), which is not what `ASTEngine.ImportInfo` declares: the object was pushed with those two field names under an `as ASTEngine.ImportInfo` cast, the compiler was silenced, and the persistence layer read `module` and wrote **no `brain_import` row at all** — measured, the store held **0** solidity rows in that table. `brain_import` is the table the import RESOLVER reads, so all 1,065 `imports` relationships were un-resolvable regardless of how correct the resolver was. After the shape fix and a re-index: `brain_import` populated, **`imports` 798 of 931 resolved**; the Foundry remapping table (SOL-29, `src/ast/solidity-remappings.ts`) then carried the remaining 73 remapped-spec rows, and the CURRENT store reads **871 of 931**. | `1.0` / `import_based`. The target names a FILE, so as a symbol it is unresolved by construction; where the project's admitted file set answers the path, `importProjectFile` carries the claim, and where it does not, `sourcePathClaim` does (SOL-28). |
| `exports` | ✅ yes | The compilation-unit surface: every file-scope declaration except a free function (SOL-12), sourced from the file's module symbol (:3308). Also `export-site: ExportInfo[]` (:3310). | `1.0` / `structural`. |
| `contains` | ✅ yes | The declaration container: file module → file-scope declarations; contract/interface/library → members (:1210); a function → its own locals (SOL-13); a struct → fields; an enum → values; a public state variable → its synthesised getter (`bal()`, SOL-3, :2234). | `1.0` / `structural`. |
| `references` | ✅ yes | Name positions that are neither calls nor reads: an imported binding (import-annotated with `importPath`, :3378/:3384), a `using`-directive target (:2423) and `using_alias` function (:2444) — a using-directory publishes a REFERENCE and no composition edge (SOL-R6/SOL-24) — a caught error (`catch (bytes memory reason)`, flagged `isCaughtError`, :2582), a `type(X)` mention of a project type (:2470), an external `override(A)` base (:2050), and the variable↔getter pair (:2240). **A catch parameter can never be a published symbol**, so its declaration carries `bindingPolicy: "terminal-local-binding"` (SOL-47b) — the same policy the fleet writes for a proved local. **The caught-error cell was DEAD until 2026-12-13** (SOL-47): the branch looked for a bare `identifier`, but the grammar puts the name inside a `parameter` node, so `findFirstChild(node, "identifier")` returned null for every `catch` clause and NOTHING was emitted — the row described a writer that could not fire. The same lookup also left the parameter unregistered as a binding, so an assembly read of it (`revert(add(reason, 0x20), mload(reason))`) stayed bare and counted as unexplained (5 rows). | `0.8` external override base · `0.85` using target/alias, caught error, meta type · `1.0` import binding and getter pair; `evidenceClass: usage_contextual`, `import_based` for imports. |
| `overrides` | ✅ yes | The `override` keyword, resolved in a POST-pass because a base may be declared after its subclass (SOL-11, :2897): an in-file base that declares the member is a verified target; an external base named by an explicit `override(A)` or the single header base is inferred; a bare `override` over 2+ header bases is REFUSED (the keyword says one of them declares the member, not which). `AnalyzeContext.overrideCompanion` is read when populated. | `0.9` for the in-file verified target, `0.75` for the external/named rows with a `reasonCode`; `evidenceClass: inferred` — the central classifier's tier for this type, so the tier is a function of the TYPE and not of the score (SOL-19). |
| `instantiates` | ✅ yes | `new_expression` only (SOL-R7, :2685); the `user_defined_type` is nested under a `type_name`, so it is read by descendant search. Struct construction in either spelling (`S({a:1})` / `S(1)`) is `calls`, never creation (SOL-10). | `0.95` / `structural` — the conservative score is not an inferred claim (SOL-19). |
| `decorates` | ✅ yes | An applied MODIFIER: a `modifier_invocation` whose target RESOLVES to a declared `modifier_definition` — in the file's own declaration prepass, or as a project member/symbol through the index (:2654, SOL-R3/SOL-17). Source = the decorated declaration, target = the modifier. The impostor is the SAME node type — a base-constructor call `constructor() Base(1)`; a target that resolves to a contract/interface/library stays `calls` with `isBaseConstructorCall` (:2667). Measured on the construct population: 144 modifier-resolving rows vs 78 base-constructor rows, 0 ambiguous, 0 unresolved. | `0.9` in-file/project-member · `0.8` project-symbol; `evidenceClass: usage_contextual`; `metadata.isAppliedModifier`, `modifierResolution`, `decoratesOwner`; a post-pass qualifies an inherited modifier through the enclosing type's closure (W15b, :3285). |
| `renders` | ❌ no | **Not emitted and not applicable.** 0 `RelationshipType.Renders` sites in the analyzer. The served grammar's 124 named types contain no template/component/element/render/markup node, and the vocabulary has no component `SymbolKind`; Solidity has no component model — a contract is DEPLOYED, not rendered, and the nearest construct (`new_expression`) is truthfully `instantiates` (SOLIDITY-D1 ruling; `script/m14/spec/solidity-completeness.json`). | — |
| `mixes_in` | ❌ no | **Not emitted — tried, shipped, and withdrawn the same day (SOL-24).** 0 `RelationshipType.MixesIn` sites. `using L for T` was published as `mixes_in` (27 rows, 1.0/`structural`) and removed: the vocabulary's contract requires the mixin to become a supertype MEMBER, and Solidity adds no member — after `using MathLib for Price`, `Price` is still `uint128`, has no `double`, and `p.double()` binds as `MathLib.double(p)` only where a directive is in scope; the composing actor is the SCOPE, not the type. The 27 `references` rows to the same libraries remain, and the 124 `using_directive` sites split 27 declared-host + 54 `for *` + 39 primitive host + 4 braced function set. | — |
| `part_of` | ❌ no | **Not emitted and not applicable.** 0 `RelationshipType.PartOf` sites. Solidity has no part-file directive: a file dependency is an `import` naming a MODULE compiled in its own scope (already `imports`, one edge per path), not a fragment sharing another unit's single scope. Declaration nesting — a struct inside a contract — is `contains`, and 0 of the grammar's 124 named types names a part construct. | — |

## Measured state, 2026-12-15 — 6 of 7 criteria met, criterion 2 NOT MET

```
edges 34,947 = resolved 23,619 + external 1,285 + by_design 9,990 + residual-policy 0 + gap 53
coverage 67.6% RAW (every emitted edge)  ·  70.2% net of external (denominator 33,662)
contract: closes    cross-check: agrees    store: 814/814 files, 0 errors, 0 syntax
verdict: POPULATION-NOT-QUOTABLE (GAP 53)
GAP 53 = 51 test-code (metadata.isTestCode=1; all 51 files import forge-std / halmos-cheatcodes / erc4626-tests, whose lib/ submodules are empty)
       + 2 address built-in .code (contracts/proxy/utils/Initializable.sol:118, ERC721Consecutive.sol:145; fixed in code, awaiting re-index)
         unexplained: 0  (p1-census.ts, P1-CENSUS-LIVE.txt; a row whose cause cannot be evidenced stays unexplained and the census exits 1)
```

The criterion that is not met (criterion 2) is recorded in `validation/second-lanes/solidity/DONE-AUDIT.md`; criterion 4's measurement and falsification triad are below:

- **Criterion 2 NOT MET** — the coverage line and both ratios are printed, but of the 1,285 external rows
  only **144 carry `externalReason`**; **1,141 do not** (`c2-reason-check.mts`: external 1285, extWithReason
  144; `c2-unreasoned-externals.ts` / `C2-UNREASONED-EXTERNALS.txt`: 1,141/1,141 classified, no write).
  The 1,141 split: 958 test-framework calls + 38 test-framework bases outside the corpus, 54 UDVT
  `.wrap/.unwrap` built-ins, 17 address built-ins, 2 `abi.encodeCall`, 4 `fv/harnesses` calls to functions
  defined only in `fv/diff/*.patch`; **52 refused rows and 16 test rows name a declaration the project
  itself declares** (e.g. `IERC20`, `IAccessManager`, `ClonesTest`, `TamperType`). No blanket reason was
  stamped: "external" is the wrong predicate for a project-declared target. The same store also has 136
  file-level `isExternalTarget` rows without a reason — **all 136 typescript, not solidity**.
- **Criterion 4 MET (D11 measurement + D12 falsification triad PASS)** — the wrong-rate measurement is
  **1,419 decided, 0 wrong, 0.000%**; the oracle's printed arms are **measurement strata**
  (ARM 1 plant-target 871 = 798 relative-spec + 73 remapped-spec · ARM 2 plant-plant 450 · ARM 3
  control-open 98), and they are not the PLAN's falsification triad. The PLAN's triad is measured by
  `falsify-solidity-oracle.ts` (re-runs `oracle-solidity.ts --verdicts` on store + corpus copies; exit 0;
  artifact `validation/second-lanes/solidity/FALSIFICATION.json`):
  **plant-target 1321/1321 caught as WRONG** (871 ARM 1 + 450 ARM 2; 0 refused, 0 false passes; the 98
  unbound ARM 3 control rows are not repointable) · **plant-text 1419/1419 stopped reading OK** (0 false
  passes) · **control-open 1419/1419 verdicts identical**; originals sha256 unchanged. The 1,419 / 0 /
  0.000% stands as a measurement (D11).
- **Criterion 5 MET after a fix this round** — `bash script/m14/no-regex-gate.sh` reports 5 regex
  literals in the 50 `real-*-analyzer.ts` (r 1 · ruby 4), **0 in `real-solidity-analyzer.ts`**;
  `script/m60/solidity-zero-regex.ts` passes (0 operations, 0 literals, 4/4 helpers). The censuses scan
  only `real-*-analyzer.ts` and were blind to the helpers: **6 regex literals had been added in
  `src/ast/solidity-*.ts`** — 5 in `solidity-remappings.ts` (d9672ec0c) and 1 in
  `solidity-external-declaration.ts:113` (5573c83d9). All 6 were replaced with character scans on
  2026-12-15 (commit `6b1ed985d`); a grep over `src/ast/solidity-*.ts` for regex operations now returns
  nothing, and `verify-remappings.ts` 4/4 / `verify-external-claims.ts` 6/6 are unchanged.

**The 73 remapped rows are the whole of the 5.144% this oracle first reported.** Foundry's
`remappings.txt` (`@openzeppelin/contracts/=contracts/`) was not honoured anywhere in the resolver;
`src/ast/solidity-remappings.ts` now rewrites a specifier before the existence test, and the same target
files that bound 798/798 when written relatively now bind when written through a remapping.

**The RAW ratio is quoted first on purpose.** `resolved / (edges - external)` removes 1,285 rows from the
denominator; quoting only 70.2% would describe a different population than the 67.6% above.

**Criterion-3 classification is live, not a claim.** `p1-census.ts <db> solidity` prints each of the 2
`address-builtin-code` rows with the source line it read (`address(this).code.length`), and exits 1 while
any row remains `unexplained`. Before the 2026-12-15 update the same census reported `unexplained 53 100%`
because `causeOf()` read neither `metadata.isTestCode` nor the address built-in shape; the
`p4-gap-decomposition.txt` figures were a manual probe, not the live census.

## Differential ground truth

The lane HAS an F5 differential instrument (`script/m14/differential.ts`), and THREE readings of it
are recorded. They answer different questions and are not interchangeable.

- **Canonical F5 pin — `{missing: 0, unexplained: 0}`, sample-set hash `e9708e750546e983`.**
  This is the row `validation/m14/differential-baseline.json` pins for `solidity:solidity`, and the
  value the completeness gate's section E validates the lane against. It is the canonical 60-file
  sample; re-derive with `bun run script/m14/differential.ts --lang solidity`.
- **`2 missing / 21 unexplained` — HISTORY (the SOL-SCOPE residual), not the current floor.** It is
  an earlier adjudication draw at the SAME sample hash (`e9708e75`): the MISSING rows are one class
  (a `type(IFoo).interfaceId` mention of an interface declared in another file) and the unexplained
  rows are `uses` naming a member of a built-in type. Both are SCOPE limits with a named class each;
  the floor was re-pinned to the canonical `0/0` row afterwards (the move and its reason are recorded
  under `floorMoves["solidity:solidity"]`). Read it as history, not as today's allowance.
- **Rotated draw — coverage 99.5%, MISSING 15, unexplained 0, sample-set hash `b7bb9c3a028f84c7`.**
  A fresh `--lang solidity` run on a rotated 60-file draw measured tree-truth 3,177, covered 3,162,
  analyzer edges 2,313. The 15 MISSING are one sampled class of member reads the tree oracle derives
  and this draw's analyzer output does not carry (samples: `verificationGasLimit` reading
  `accountGasLimits` in `contracts/account/utils/ERC4337Utils.sol`, `set` reading `_keys` in
  `EnumerableMap.sol`); unexplained is 0. A different draw has a different sample hash and is NOT the
  canonical pin.

Precision/recall against an external ground truth is still **unknown**: F5 compares the analyzer with
a tree-derived oracle, which is a consistency instrument, not an independent truth set.

## Corpus validation

- **Corpus:** `OpenZeppelin/openzeppelin-contracts` at `32b5b8c4655448291e27272d43607b9e3ae8c1d8` —
  420 tracked `.sol` files, **389 production** (`test/` and `*.t.sol` excluded). Draw digest
  `c1531019`, unbiased (hash of `repo/relative-path`).
- **Parse damage: 0.** 0 damaged files, 0 ERROR nodes, 0 MISSING tokens, 0 damage classes over the
  draw, measured by `script/m60/solidity-type-census.ts`. The census exercises 112 of the 124
  declared named types; each of the 12 never-exercised types was reached by a `--verify-silence`
  probe rather than assumed silent.
- **M12 corpus-validation artifact: none in-tree,** so an M12-specific corpus error/count claim is
  UNKNOWN and is not fabricated here. The census above is this lane's own measurement and is not an
  M12 artifact.

## Contract

Each concern, its ruling, and the measurement or grammar line that forced it. The
analyzer's own header carries the same rulings with their derivations; this table is
the index.

| # | Concern | Ruling | Forced by |
|---|---|---|---|
| SOL-1 | The file is the module | The `module` symbol is the file's basename **with** its extension, and it OWNS every file-scope declaration. No synthesised `global` scope symbol. | A `.sol` file holds several top-level declarations (389 files → 325 contracts, 75 interfaces, 65 libraries), so no single declaration names the file. `isIndexArtifactName` rejects `global`, so a synthetic scope makes every file-scope edge unresolvable. |
| SOL-2 | Declaration / reference / call / **read** | A read is an `identifier` whose **parent is an `expression`**. Positional, not a name list. | Every declaration name in Solidity is the `name:` field of its declaration node, so a declaration name can never sit under an `expression` and the two classes cannot overlap. A name list would need ~40 suppressions and would still leak. |
| SOL-3 | The public state-variable getter | **Published**, as a method named with its external signature — `bal()` — plus a `references` edge from the variable to it. | `uint256 public bal` makes the compiler synthesise a getter written nowhere in the source. A Solidity identifier cannot contain `(`, so `bal()` cannot collide with `bal`. **The first draft recorded the getter in `metadata` and published nothing, and measurement killed it**: `parseFile` returns every symbol with `metadata: undefined`, because `src/ast/pool-worker.ts` drops the object at the worker boundary — the same seam that cost PowerShell its `is_static = 0`. A decision the store never received. |
| SOL-4 | `constructor`, `receive`, `fallback` | Names **read off the maintainering keyword token**, not synthesised. | `constructor_definition` has no `name:` field — but Solidity writes the literal word, so the line is the real name line and needs no null-line handling. `fallback_receive_definition` is ONE rule for two keywords. |
| SOL-5 | `is` is not always `extends` | An ancestor bound to an `interface_declaration` **in this file** is `implements`; everything else is `extends`. | Solidity has one heritage construct with no `interface` keyword in the list, so the tree does not say which kind each ancestor is — the distinction lives in the ancestor's own declaration. |
| SOL-6 | Recovery regions | **Nothing** is emitted from a source line the parser invented. The rule is a line RANGE, not an `ERROR` subtree. | On `recovery-regions-sol6.sol` the parser emits an `ERROR` covering only `is not ) valid solidity ( at`; the tokens `this` and `all` are **siblings** of it. The subtree rule published a symbol named `all`. |
| SOL-7 | EVM globals | A global's **members** are not project members. `msg.sender` publishes nothing; `this.f()` and `super.f()` keep their `calls` edge. | `msg`/`block`/`tx`/`super`/`this` are **not** grammar tokens — 262 alphabetic anonymous tokens and none of these five is among them, `externals` is empty — so `GLOBAL_OBJECTS` is DECLARED and labelled as declared, not presented as measured. |
| SOL-7b | Engine functions | An identifier-spelled builtin is refused at the emit site, and the **residue is counted**. | `require(x)` and `function require() internal {}` produce **identical trees**. No `hasError`-keyed gate can see a fabricated `calls -> require` — exactly the PowerShell PS5 failure. |
| SOL-8 | EVM builtins | An opcode is not a Yul call. | `yul_function_call`'s `function:` is `choice(yul_identifier, yul_evm_builtin)`. The skip is **lossless**: the lexer always spells a bare `add` as the builtin, so no user Yul function can carry the name. |
| SOL-9 | The callee resolver | Recurses through the wrappers the grammar builds and stops at the first name. | `t.call{value: 1}("")` is a `call_expression` → `expression` → **`struct_expression`** (grammar.js:801, conflicting at :53). The intuitive `identifier`/`member_expression` model returns nothing for every option-bearing call in the language. |
| SOL-10 | Two struct spellings | `S({a: 1})` (call + `call_struct_argument`) and `S { a: 1 }` (`struct_expression`) both yield a constructor `calls`. | Both spellings exist: 33 and 13 corpus occurrences, disjoint. |
| SOL-11 | `overrides` | **Three tiers.** Base in-file **and** declaring the member → **0.9**, verified. Base **not** in-file but named by an explicit `override(…)` → **0.75**, `inferred`, `meta.reasonCode: "named-by-override-specifier"`, `meta.externalBase: true`. Bare `override` with **one** header base → **0.75**, `reasonCode: "single-header-base"`. Bare `override` with **two or more** header bases → **no edge**. `AnalyzeContext.overrideCompanion` is read when a caller populates it. | Solidity's compiler **rejects** `override(X)` unless `X` declares the member, so for any compiling source the edge is the language's own invariant, not a guess — which is why an external base may be emitted at all. Fifteen sibling analyzers get cross-file overrides from `overrideCompanion`, and **nothing in production ever populates it**; Solidity does not need it. The 2+-bases case stays refused because the keyword says *one* of them declares the member without saying which. |
| SOL-12 | `exports` | The **compilation-unit surface**: every file-scope declaration except a free function. | Solidity has no export construct. `solc` emits an ABI and abstraction for each contract, interface and library and nothing else; a free function contributes no ABI entry. |
| SOL-13 | A function is a declaration container | Its **locals belong to it**, so `contains f -> ok` rather than `contains C -> ok`. | Solidity locals are strictly function-scoped, so the contract-level edge is simply false. PowerShell PS3 deliberately keeps a method's owner as its class; that is right for PowerShell and wrong here, and the divergence is stated rather than inherited. |
| SOL-22 | A file's LICENCE | `// SPDX-License-Identifier: MIT` attaches to the **module** symbol as `license`, read from the file's **first comment run** only. | The licence reached nothing: its next named sibling is the `pragma_directive`, which is not a DECLARATION, so SOL-16's attachment rule had nothing to land on — and the module symbol is pushed before that pre-pass runs, so it was the one symbol that could never be documented. Zero of 5,976 symbols carried a licence on a corpus where 389 of 389 files state one; now 100%, MIT and BSD-3-Clause. A licence buried on line 400 is a remark that happens to contain the word, so only the first run is scanned, and a file whose first comment is an ordinary remark gets no key at all rather than a guess. |
| SOL-23 | NatSpec checked against the SIGNATURE | `undocumentedParameters`, `overDocumentedParameters` and `returnDocumentedWithoutReturn` per callable. Zero regex — the tag scan reads a leading `@` and the whitespace-delimited name after it. | SOL-16 reads the documentation; this asks whether it is TRUE, and both halves are in the same tree. An undocumented parameter is a coverage gap and usually benign (4,660 over the corpus). A `@param` naming a parameter that does not exist, and a `@return` on a void function, are real defects — and BOTH are **zero** across all 389 files. That zero is only meaningful because natspec-check-sol23 forces the branches: without it, "zero defects" and "the checker never ran" are indistinguishable, which is this repo's clean-looking-zero failure in its purest form. Reported as counts and samples, never as relationships — there is no second symbol to connect an edge to, and an edge to a parameter that may not exist would put a target in the graph no project declares. |
| SOL-21 | A PROJECT-WIDE INDEX, read when one is supplied | `AnalyzeContext.projectIndex` (`src/ast/project-index.ts`, optional and additive). With it: an inheritance kind declared elsewhere is SETTLED — 507 undecided → 0, of which **99 were genuinely mis-typed** — and a call to an ancestor's member becomes `crossFileInheritedMember` (456). `external` call targets fall **1,677 → 190**. | The ceiling was an unfilled parameter, not a language limit: fifteen sibling analyzers already read `AnalyzeContext` and nothing populated it. Two grades, NOT interchangeable — `crossFileInheritedMember` (the owner's ancestors declare the name, so the call SITE proves which type) versus `projectMemberCandidate` (some project type declares it, but a Solidity `calls` edge carries no receiver type for a free function, so WHICH is undecidable). Collapsing them would have turned 1,031 honest candidates into 1,031 confident facts. The index is built by reading the TREE, never by the analyzer it feeds, so it cannot inherit that analyzer's mistakes. **Production supplies it**: `parallel-indexer.ts` builds one per run for opted-in extensions and ships it to the workers; `fork()` serialises with JSON and cannot carry a `Map`, so it travels as an explicit wire format whose version is checked and whose loss is a no-enrichment outcome rather than a wrong answer. Every relationship carries `projectIndexSupplied`, so a per-file answer is always distinguishable from a settled one. |
| SOL-19 | An inheritance edge whose KIND was undecided says so | `extends B` where `B` is declared in **another file** is emitted at **0.9**, tier **`inferred`**, with `kindUnresolved: true`, `assumedKind`, `reasonCode: "base-not-declared-in-file"`. A base resolved in-file keeps 1.0/`structural`. | The inheritance is structural — the tree states it — but the row's KIND is part of what it asserts, and when the base is elsewhere the kind was decided by the ABSENCE of a declaration. It was published at **1.0/`structural`**: 507 corpus rows where a guess read as a fact, and a consumer filtering `extends` to find contracts inherited a mis-typed base. The edge is still emitted — omitting a TRUE edge to avoid annotating an uncertain KIND would trade a labelled fact for a silence. The tier is decided at the call site, not by a `confidence < 1` heuristic: that heuristic was tried and it relabelled `instantiates` (0.95, structural evidence) as inferred. A conservative score and an undecided claim are different facts. |
| SOL-20 | `qualified_calls` | The qualified call expressions a symbol **makes** (`token.transfer`, `super.supportsInterface`), accumulated on the frame that owns the code and deduplicated when it closes. `abi.` and `type.` receivers are excluded. | The TypeScript lane populates this and the lane left it unset, so a consumer could ask "which qualified calls does this symbol make" for every language but this one. `abi.`/`type.` are LANGUAGE NAMESPACES, not calls on an object — publishing them beside `Helpers.twice` would destroy the distinction a reader of this field most needs — while `super.f()` is kept, because `super.supportsInterface` says something the bare name cannot. Reuses the `namespaceBuiltin` split SOL-15 already draws. Measured: 601 symbols over 407 distinct names. |
| SOL-18 | Per-symbol `complexity` and `ownerKind` | Every function, modifier, constructor and fallback/receive carries a cyclomatic `complexity` attributed through the FRAME stack (1 + branch nodes inside that frame, nested declarations excluded); `ownerKind` is the kind of the enclosing type — `contract`, `interface` or **`library`** — read from the declaration table, and is ABSENT for a local whose owner is a function. | Before SOL-18 **every** Solidity symbol reported complexity 1: `pool-worker` defaults to `s.complexity || s.metadata?.complexity || 1` and the analyzer set neither, so the field was populated corpus-wide with a constant that reads as a measurement. It now reaches **25**, with 690 symbols above 1 and a mean of 1.214. The frame attribution costs one increment per branch node and no second traversal, which is the cost the TypeScript lane measured and removed. `else` is PART of `if_statement` in this grammar, so an if/else pair is ONE branch. |
| SOL-16 | NatSpec documentation | `///` and the slash-star block form attach to the **next** declaration and are published as `docstring` (first-class, persisted to `brain_symbol.docstring`), `comments` (per-comment array, the shape the TypeScript lane uses), `docstringKind` (`natspec-line` / `natspec-block` / `line`) and `docTags`. Markers stripped with `startsWith`/`slice`. A run of line-ADJACENT comments is one docstring; a blank line ends the run. | Solidity's documentation system, and the lane read none of it: 5,254 `comment` nodes, zero reaching a symbol. Attachment is measured, not assumed — a comment's `prevNamedSibling` is NULL, and only the LAST comment of a run has the declaration as its next sibling, so per-comment attachment keeps one line in three. A comment before an expression, or a trailing remark, documents nothing and is dropped. |
| SOL-17 | Applied modifiers are `decorators` | `function f() public onlyOwner nonReentrant` publishes `decorators: ["onlyOwner","nonReentrant"]` on the symbol; a DECLARED modifier with nothing applying it carries none. | Solidity's annotation mechanism is what the TypeScript lane calls a decorator, and this is the FAMILY CONTRACT: C#, Java and F# all treat decorators as metadata on the thing they decorate, and the `modifier_invocation` case already emits the one edge that carries meaning — a `calls` edge, because invoking a modifier IS calling it. Measured: 188 of 5,976 symbols, over 40 distinct names. **The INVOCATION half moved after this row was written:** a `modifier_invocation` that resolves to a declared modifier is published as `decorates`, a 1:1 relabel of the rows that used to be `calls` (`metadata.isModifierInvocation` kept), so the sentence above describes the state before that relabel and `decorates` is now IMPLEMENTED in this lane. |
| SOL-24 | `using L for T` is **NOT** `mixes_in` — tried, shipped, withdrawn | A `using_directive` whose composed set is ONE library and whose host is a declared type was published as `mixes_in` (source = host `T`, target = library `L`, 1.0/`structural`, carrying `isUsingDirective`, `usingForm: "library"`, `isMemberSetComposition`, `hostDeclaredInFile`), and the emission was **REMOVED the same day**. The braced function-set form, the `for *` form and a primitive or undeclared host stay counted, not dropped. | **THE VOCABULARY'S CONTRACT IS THE REASON, AND IT FAILED HERE.** `mixes_in` is "a class COMPOSES a mixin into its SUPERTYPE CHAIN … the mixin is a supertype MEMBER" (`src/ast/types.ts`), and every other user of the value satisfies that: PHP trait `use` flattens the trait's methods into the class's table where subclasses inherit them, Go embedding PROMOTES the embedded type's methods and fields into the outer struct's method set, ruby `include` and zig `usingnamespace` likewise. **Solidity adds no member:** after `using MathLib for Price`, `Price` is still `uint128`, has no `double`, and its ABI and inheritance chain are untouched — `p.double()` binds as `MathLib.double(p)` only where a directive is in scope, and `global` widens the SCOPE, not the type. So the composing actor is the SCOPE, not the type, and the refused row had the wrong source as well as the wrong relation. The cost was concrete: `graph-engine.ts` ranks `mixes_in` as supertype composition between `implements` and `renders` and `complexity.ts` carries it in the coupling set, so `Price -> MathLib` read as a supertype Price does not have. **MEASURED, whole 421-file population:** 124 `using_directive` sites in 76 files = 27 with a declared host and one library (23 struct, 3 interface, 1 struct+type) + 54 no-host (`for *`) + 39 primitive host + 4 braced function set, and **0 of the 27 adds a member to the host** — the census's own split is 120 − 54 − 39 = 27, and the analyzer's per-file buckets reproduce it (0 rows + 54 + 66 + 4 without the project index, the 66 being 39 primitives plus the 27 project-declared hosts). **NO DEPENDENCY WAS LOST:** the `type_alias` case already publishes a `references` edge to the library for every one of these directives (all 27 resolve), and `validation/m14/fixtures/solidity/using-directive-is-not-a-mix-in.sol` forbids `mixes_in` on all five forms including the two declared-host ones while firing that `references` row as the positive half. |
| SOL-25 | MEMBER RESOLUTION — the receiver's declared type, the enclosing type's own ancestry, and the call's own static object each name the DECLARER | Three mechanisms, each publishing `<DeclaringType>.<member>` — the spelling the project's own `qualifiedName` index carries — and each recording its evidence on the row: `calleeKind: receiverTypedMember` with `receiverType` for `t.shared()` where `t` is declared with ONE type whose inheritance closure names ONE declarer; `calleeKind: inheritedMemberQualified` with `ownerType` for a BARE inherited call (`inherited()`), where the enclosing type's closure names the declarer. Guards, each a measured requirement: the member name must be declared by MORE THAN ONE project type (otherwise the bare spelling already names one declaration, and a qualified spelling can collide where the bare one did not); the closure must name exactly ONE declarer (two bases declaring the member is a Solidity conflict, not a resolution); the receiver's name must be declared with exactly ONE type in the file; and the declarer must not be the enclosing type itself (its own override is a `localFunction`). | **THE LANE HAD TWO RELATED DEFECTS, AND BOTH WERE MEASURED, NOT ARGUED.** (1) `buildResolutionTables`' `memberOwners` maps a member to the types that EXPOSE it, not the ones that DECLARE it — `IERC20.transfer` puts every inheriting contract in the set — so the first version of this pass required `owners.size === 1`, which no inherited member can satisfy, and it rewrote 4 rows in the whole repository. The shared builder now also returns `memberDeclarer` (the one declarer in a type's closure, `null` on a conflict) and `memberDeclarers` (how many types declare the name), and the pass reads those. (2) The `calleeKind` chain tested "does SOME OTHER in-file type declare this name" for BARE callees too, so `inherited()` in a contract whose base is in another file was labelled `inFileTypeMember` the moment a sibling type declared the same name — stating something false and hiding the row from the cross-file branch; the loop now runs only when there IS a receiver (`x.twice()`, `Helpers.twice()`), which is what the SOL-15 fixture pins. **A THIRD MECHANISM, AND THE SAME EVIDENCE SHAPE — the STATIC LIBRARY CALL (W14).** `Math.min(…)`, `SafeCast.toUint(…)` and `EnumerableSet.add(…)` published a bare member name, so the gate had to choose among every declaration of `min` / `toUint` / `add` — while the SOURCE already spells the library. The object's name must have exactly ONE project DECLARATION (`symbolCounts`) and must not be a VALUE declared in the file; both guards were needed, and each proved its necessity by a mutant: with the value guard removed, `Lib2.T internal Lib; Lib.shared()` was published as `Lib.shared` — naming a library the call does not use — and the fixture went red on the forbidden row. **AND THE PASSES WERE READING A STALE LOCAL.** `target` was a `const` captured from the edge, so after the static pass wrote `Lib.shared` the receiver pass still tested the bare `shared`, decided it applied, and OVERWROTE the better-evidenced answer with `Lib2.shared`. Four passes mutate `rel.target`; the local is now updated at every mutation, which is what made the value-guard mutant fire at all. The corpus did not expose this — the fixture did. **MEASURED, whole 421-file population, A/B by analyzer digest with the same corpus and instrument:** resolved **22,123 → 22,750 (+627)**, amb(decl) **1,757 → 1,130 (−627)**, unresolved **1,348 unchanged**, extOK 948 and bindOK 8,923 unchanged, TOTAL 35,099 unchanged; row-level reconciliation on the gate's own `(label, target, file:line)` key: **627 rows DISAPPEARED from the non-resolved dump (ambiguous → resolved), 0 APPEARED** — no row regressed. `validation/m14/fixtures/solidity/sol25/` pins every rewrite AND four negatives (a name ONE type declares; an own override; a receiver name declared with two types; a value shadowing a library), and each pass was disabled in turn and went red on its own row. **A SAMPLED dump is now REFUSED by the classifier** (`script/m14/solidity-dump-classify.ts`): its marker join used to re-analyse without the project index, which reads an inherited member call as `calleeKind: external`, and 826 ambiguous `calls` rows were charged to W3 on the strength of a configuration no arm ran. With the index the class table is **W3 1,070 · W7 704 · W14 208 · W6 146 · W1 134 · W15 85 · W10 72 · W8 38 · W4 16 · W5 4 · W11 1** — W14 is now its own class (`projectMemberCandidate`: library members reached through an INDEX receiver, `_roleMembers[role].pos`, whose `calleeObject` is empty because the object is not an identifier) and W15 (`crossFileInheritedMember` left alone: the name is declared by ONE type but the BARE spelling still collides with non-member symbols, e.g. a state variable of that name — the index carries no count for those names (`symbolCounts` is type names only, 509 of them, and `symbolNames` is a set), so the falsifier is stated: **an index that carried a count for every published name would let W15 resolve its 85**. **THE CONTAINER AND CONVERSION HALVES OF W14 ARE NOW DONE AND MEASURED:** an INDEX receiver takes the container's VALUE TYPE (the grammar flattens `mapping(K => V)` into a `type_name`, so the element is read as the LAST `user_defined_type` in the type's subtree — which separates the value from a user-defined key and still lands on the innermost value of a nested mapping), and a CONVERSION receiver takes the type the source spells (`IAccessManager(x).get()`; the grammar fills no `function` field for a conversion, so it is the call's first named child). 45 more rows resolved, 0 appeared. **TWO SHAPE FACTS THE FIXTURE CAUGHT AND THE CORPUS DID NOT:** `calleeObject` is PRESENT AND EMPTY on an index receiver, so testing `typeof === "string"` selected `""` and never the container — the branch was unreachable by exactly the shape it exists for; and the outer `receiverName !== ""` test made every conversion row unreachable for the same reason. The 208 that remain are `bytes`/array builtins and objects whose name has two project declarations. |
| SOL-15 | Every `calls` edge carries a `calleeKind` | `localFunction` (declared on the enclosing type) · `inheritedMember` (reached through an in-file base) · `inFileTypeMember` (a member of another in-file type, via a receiver or `using X for T`) · `modifierInvocation` · `eventEmission` · `errorRevert` (a custom error) · `namespaceBuiltin` (`abi.` / `type.` / `super.` / `this.`) · `external` (declared in another file). Derived from the grammar and this file's declarations; **no hand-written list of builtin member names**. | A call edge used to be emitted from the callee NAME alone, so the census reported one undifferentiated "1,786 unresolved" class mixing a conversion, a language namespace, a custom error and a genuinely cross-file member. There is deliberately no builtin-name list: the first measurement had one containing `at`, `contains` and `length`, which are user-defined `EnumerableSet` methods — it would have silently reclassified live project edges. A conversion (`uint256(x)`) emits **no** edge at all, because `calleeNameOf` has no `primitive_type` case and a conversion is not a call. |
| SOL-14 | Store-refused names | Not declared. | `pool-worker.ts`'s `UNIVERSAL` denylist says such names are "never legitimate declarations in any language". For Solidity that is false: `self` (CrosschainLinked.sol:59) and `root` (MerkleTreeMock.sol:15) are both real. Measured as 2 unknown `contains` targets before the rule existed. |
| F9 | Edge targets | An edge target must be a name a stored symbol could have. | A target carrying `/` names nothing, and would sit at **zero** `unknownTargets` for as long as it existed — the metric asks whether a target *matches* a symbol, and a name matching nothing is no more detectable than one matching something. |

---

## ALL-OUT-OF-ALL phase 2 — D1 applicable set (grammar-derived, red-proven)

The D1 clause (programme page §9.1 — the `ALL-OUT-OF-ALL-PROGRAMME.md` it referenced was never committed to this repository, so the clause is recorded here rather than cited) asks for every
relationship type the language can express. The instrument is `script/m14/solidity-applicable-set.ts`;
the machine-readable table is `script/m14/spec/solidity-spec-table.json` (generated by
`script/m14/solidity-spec-table.ts`). Re-runnable:

```bash
bun run script/m14/solidity-applicable-set.ts --out validation/m14/fixtures/solidity/measurements/applicable-set.json
```

**Grammar, enumerated and reconciled:** the pinned wasm exposes **531 slots = 121 named types + 407
anonymous tokens** through the Language API. The other two counts a reader will meet are stated so they
are not confused with it: `grammar.js` declares **166 rules (121 visible + 45 hidden)**, and
`node-types.json` lists **124 "named" entries** because it also marks the literal spellings `true` /
`false` / `string`. sha256 `07420813…`.

**APPLICABLE 10/10 AT THE D1 GATE**, each with an emission site and ≥1 positive fixture row, and
**RED-PROVEN** by the real runner with that value's edges removed: calls 9 red fixtures · uses 9 ·
contains 11 · imports 1 · references 7 · exports 7 · extends 4 · implements 4 · overrides 3 ·
instantiates 1 (baseline 32 pass / 0 fail) — with **four** types ruled not applicable at that gate:
decorates (the modifier adjudication, SOL-R3), renders, mixes_in, part_of.

**THAT IS NOT THE CURRENT APPLICABLE SET, AND TWO OF THE FOUR RULINGS CHANGED.** As of
2026-10-27 the lane is **11 implemented / 11 applicable / 3 excluded**
(`bun run script/m14/coverage-block-gate.ts --json`): `decorates` was implemented as the 1:1
modifier-invocation relabel; `mixes_in` was implemented from `using_directive` (SOL-24), published 27 rows,
and was **WITHDRAWN the same day** when the vocabulary's own contract failed on it. **`renders`, `part_of`
and `mixes_in` are all RULED now**, each carrying a count and a falsifier in
`script/m14/spec/solidity-completeness.json` — `renders` and `part_of` as **grammar-remedy-ruled** (the
ladder was walked: R1, the latest published build is npm 1.2.13 and its 124 named types contain no such
node; R2, a clone+patch could add a node but would have to invent the component model/part-file semantics
the language does not have; R3, no existing node type carries the relation), `mixes_in` as
ontological (an emission tried and refused, so the claim is measured rather than argued): the served grammar's 124 named types contain 0
template/component/element/render/markup nodes and the vocabulary has 0 component `SymbolKind`s among
its 32, so there is no node a rendering edge could be read from (a contract is DEPLOYED, not rendered);
and `part_of` in this vocabulary is a PART-FILE directive — a compilation unit that SHARES another
library's single scope — where a Solidity file dependency is an `import` naming a MODULE, already
emitted per path as `imports` (932 edges). Declaration nesting — a struct inside a contract — is
`contains`, and 0 of the grammar's 124 named types names a part construct.

**The scope is stated because the numbers move with it.** Both arm artifacts were taken over the
same 421 files (per-file on 2026-10-27; the whole-population arm re-run 2026-10-28): `--index` (production's scope, SOL-21) reads calls 6,590 · decorates 144 · extends 488 ·
implements 107, and the per-file run reads calls 6,703 · decorates 31 · extends 588 ·
implements 7 — 113 cross-file modifier applications and 100 base-list entries change
label, and **no other type moves by one row**. (Both arms carried `mixes_in` 27 on the day it waspublished; that type is withdrawn — SOL-24.) The pair of gate JSONs originally cited here (`solidity-gate-whole-2026-10-28.json` and `solidity-gate-perfile-2026-10-27.json`) were never committed to this repository; the figures below are the surviving record and are re-derivable by re-running the incoming gate, so no committed artifact is claimed as their source. The same A→B delta is what D3 below already recorded for the heritage kinds. The 2026-10-28 whole-population run reads **contains 6,531 · references 1,452 · exports 526 · TOTAL 35,099** — the 61-row contains/references pair returned to its 2026-10-14 value by measurement, and exports fell 8 with the SOL-12 nested-UDVT fix. **The internal-import file claim then moved 798 of the 932 `imports` edges to project-verified `extOK` (0 refuted), leaving 134 the project does not carry; the `languageNamespace` claim moved another 150 `abi.*` calls to `extOK` (0 refuted) and the W2 class falls to 1 ambiguous** — clause 1 is 1,130 ambiguous + 1,348 unresolved, plus 948 verified claims — the 1,757 → 1,130 movement is SOL-25's member resolution, measured as 627 ambiguous rows becoming resolved with 0 rows appearing in the non-resolved dump.

**The value rulings, each settled by a measurement (full text in the spec table's `rulings`):**

- **SOL-R1 `implements` — APPLICABLE BY ADAPTED SEMANTICS.** No implements-clause production exists; the
  grammar's ONE heritage construct (`inheritance_specifier`) carries both readings, and an ancestor bound
  to an in-file `interface_declaration` is `implements` (SOL-5, site `:1726`).
- **SOL-R2 `exports` — APPLICABLE BY ADAPTED SEMANTICS.** No export construct exists; the value is the
  compilation-unit surface (SOL-12, site `:2703`).
- **SOL-R3 `decorates` — construct adjudicated, and the ruling CHANGED after it was written.** Modifiers
  are still published as `decorators` METADATA (SOL-17), but a `modifier_invocation` that RESOLVES to a
  declared modifier is now published as a `decorates` edge — a 1:1 relabel of the rows that were `calls`
  with `calleeKind: modifierInvocation`, the label move being forced by the impostor that looks identical
  in the tree: a base-constructor call `constructor() Base(1)` is the SAME node type, and only resolution
  separates them (a base-constructor target that resolves to a contract/interface/library stays `calls`).
  So there is no "no `decorates` edge" claim left to make: the type is implemented, 144 rows at index
  scope and 31 per file.
- **SOL-R4 `overrides`** — the `override_specifier`'s three tiers (SOL-11); the REFUSALS are the rule.
- **SOL-R5 `uses`** — positional read (SOL-2); measured 2026-10-19: assignment LHS is a uses
  (write-as-use), `return bal;` is a uses, parameter reads are uses by position (the binding wall).
- **SOL-R6 `imports`** — `import_directive` only (module path); imported bindings and using-directories
  are `references`. A using-directory publishes **no** composition edge (SOL-24): the `references` row says
  the file READ the library's name, which is the whole of what `using L for T` does to the file, and the
  host type acquires nothing — a member-set composition whose members do not enter the composing type is
  not this vocabulary's `mixes_in`.
- **SOL-R7 `instantiates`** — `new_expression` only; struct construction is `calls` (SOL-10).
- **SOL-R8 the synthesised getter** is a relationship (contains + references, SOL-3), not metadata.

The full construct table (14 rows: contracts/interfaces/libraries · inheritance · functions/constructor/
receive/fallback · state vars+getters · modifiers · events/errors/emit/revert/try-catch · structs/enums ·
imports · using-for · `new` · override · Yul/assembly · type aliases · NatSpec/pragma) is in the spec
table. Evidence page: the SOLIDITY-D1 page was never committed at that path — the surviving machine-readable record is `script/m14/spec/solidity-spec-table.json`, and the generated table plus its generator in `script/m14/spec/` are the re-runnable authority.

## ALL-OUT-OF-ALL phase 2 — D2/D3/D4/D5 (whole population, both arms, the audit)

**D2 — what the analyzer EMITS, whole population.** `script/m14/solidity-emission-census.ts` (lane-owned)
over **421/421 admitted `.sol` files · 2 repos · 0 parse failures · 0 degraded** → **TOTAL 35,107 rows**:
uses 17,880 · calls 6,734 · contains 6,531 · references 1,452 · imports 932 · extends 588 · exports 534 ·
overrides 423 · instantiates 26 · implements 7. Payloads: calls by `calleeKind` (external 3,707 ·
localFunction 1,980 · errorRevert 455 · namespaceBuiltin 362 · eventEmission 170 · modifierInvocation 31 ·
inFileTypeMember 22 · inheritedMember 7 — the SOL-15 taxonomy); overrides **all 423 `inferred`, 0
`verified`** at whole population (measured finding); uses variableReference 12,454 · yulPathSegment 2,420 ·
memberReference 1,967; imports path 931 + namespace 1; contains includes 61 synthesised getters (SOL-3).
Construct populations make the rulings numeric (Yul: 2,843 yul_function_calls each carrying an
yul_evm_builtin child, 487 assembly statements, **0 yul_function_definition sites** — a measured negative;
modifier_definition 23/invocation 222; pragma 421 / comment 5,787 ruled no-relationship). Evidence page:
`SOLIDITY-D2.md`. **THESE ROWS ARE THE CENSUS'S OWN AND TWO RELABELS CAME AFTER IT, so they are not the
current per-type counts:** 31 in-file modifier applications became `decorates` (calls 6,734 → 6,703 per
file), and at index scope 113 more cross-file applications and 100 base-list entries move as well (calls
6,590 · decorates 144 · extends 488 · implements 107) — see the D1 correction above and
the whole-population gate JSON cited here (`solidity-gate-whole-2026-10-28.json`) was never committed — re-run the incoming gate with `--repo=solidity` to reproduce the figures.

**D3 — resolution, BOTH whole-population arms.** Arm A (`incoming-gate solidity sol 0 --dump`,
`BB_DUMP_LIMIT=1000000`): **421/421 parsed · 2 repos · self-test PASS** · **TOTAL 35,107 = resolved 17,186 +
amb(decl) 13,380 + unresolved 4,541** (+collRes 3,491, amb(kind) 5,327) · claims/bindings/causes all 0 ·
dump rows 17,921 = TOTAL − resolved exactly · **arbitraryTwin 12,234** with exact intent closure. The D2
census TOTAL equals the arm TOTAL exactly (cross-instrument). D3 classification by
`script/m14/solidity-dump-classify.ts` (dump rows joined to the analyzer's own metadata markers per row;
381 files re-analysed, JOIN 17,921/17,921 misses 0) → control PASS, closure exact, **11 named walls**:
W8-function-scope-binding-read 9,805 (54.7% — parameter/return/Yul-local reads; see the claim-opportunity
note in `SOLIDITY-D4-AUDIT.md` §4) · W6-yul-path-segment 2,275 · W3-cross-file/unvendored 2,039 ·
W7-member-or-builtin 1,465 · W5-in-file-name-not-a-declaration 935 · W1-module-path 932 ·
W2-language-namespace 344 · W10-type-mention 72 · W4-declared-kind 47 · W12-export-surface 6 ·
W11-override-base 1. Clause 1 fails ONLY on these named classes; clause 4 clean by measurement.
**Arm B (`--index`) is the SOL-21 effect measured, not an artifact:** the gate builds **2 repo indexes (2
built, 0 damaged)**, and the A→B delta is exactly **extends 588→488 (−100 edges/resolved) and implements
7→107 (+100/+100)** with **every other per-type column 0**, TOTAL/resolved/ambiguous/unresolved unchanged,
arbitraryTwin unchanged (12,234), classifier classes identical — the project index settles heritage KINDS
and trades ZERO resolutions. Evidence page: `SOLIDITY-D3.md`.

**D4 — the audit, MEASURED on the wired digest (Lead `174f35fda` + lane `86e39a889`).** All ten emitted
labels derived AND admitted; `imports` was the last (m60: emitted 10 / audited 9). The lane found that
`normTarget` collapses every module path to its extension segment (`./A.sol` → `sol`), which would have
made the imports audit vacuous; the maintainer fixed the matcher globally for path-like imports. Post-wiring
draws: `--repo solidity --sample 60` → truth 2,567 · covered 2,565 (**99.9%**) · MISSING 2 · analyzer 1,875
· unexplained 21 (1.1%) · heuristic 0 · hash e9708e75; stride draw → truth 3,799 · covered 3,792 (**99.8%**)
· MISSING 7 · analyzer 2,414 · unexplained 33 (1.4%) · heuristic 0 · hash 8de36144 — **`imports`
contributes ZERO unexplained in both**, a label that can now fail and does not. Residual classified by
`script/m14/solidity-d4-audit.ts` (control fails on any unclassified row): own 60-file draw → MISSING 6 /
unexplained 101 in four named classes with deciding side (`truth-gap/uses-yul` 79 ·
`truth-gap/uses-variable` 21 · `truth-over-derivation/uses-inheritance-specifier` 6 ·
`truth-gap/calls-errorRevert` 1). Oracle contract: `solidity-oracle-verify.ts` 4/4 cases + self-test PASS.
Evidence page: `SOLIDITY-D4-AUDIT.md` (and the inventory/matcher narrative in `SOLIDITY-D4-ORACLE.md`).

**D5 — permissions.** Fixtures **32 pass / 0 fail** (exit 0, "no regressions"; no pre-existing pin, no
allowance consumed) · inventory **126 types / lane-pass 8/8** (caveat quoted) · **no-regex**: lane-owned
AST census CLEAN (0 regex literals, 0 constructors, 0 regex args; 6 allowed string arguments) and the lane
is **absent from the fresh shared census** (0 solidity rows); the older M60 gate PASSes but its own
`--selftest` reports `MUTANT 3` not caught — **a defect in that gate (outside this lane's write scope),
reported to the maintainer**, which is why the lane's D5 evidence uses its own AST census · **perf row** measured
on the M60 baseline's exact population/surface (389 production files × 2 trials, `parseFile`): min **11.494
ms/file** · median 21.544 · analyzer share 83.1% · 1.653 ms/KiB · ratio **0.19×** against the recorded
baseline 59.738 ms/file (which was itself load-29-contended and unqualified) — **UNSCORED** per the `#871`
no-re-pin ruling · **tsc**: 0 errors naming any solidity script / the analyzer (both configs; evidence
file). Spec table current (`solidity-spec-table.ts --check` passes).

**Named residuals and their owners** are listed in `SOLIDITY-DONE.md` §NAMED RESIDUALS; the single
candidate improvement is **`SOL-W8-BINDING-CLAIM`** (parameters + named returns as fleet binding claims —
priced by the lane's reverted 400-file experiment: unresolved −52.3%, amb −3,944, bindOK 6,504,
arbitraryTwin FELL 3,703, collRes unchanged; four fixtures pin the bare spelling and are reconcilable
under the task-9 ruling).

## DEPTH CAMPAIGN (D7, task-20) — the function-scope binding CLAIM

**`SOL-W8-BINDING-CLAIM`, charter §18 task-20, contract `SOLIDITY-LOCAL-BINDING-CONTRACT.md`.** A read of a
function-scope binding — a parameter or a named return, and a Solidity binding read inside `assembly` — is
now published with the FLEET claim spelling instead of the bare name:

```
target   = `<declaring callable>` + BINDING_SEP (`"\u0000"`) + `<binding name>`
metadata = { localBinding: true }
```

The claim says "this name is a binding, not a declaration"; the gate verifies the spelling and counts the row
in its own **`bindOK`** column — never in `resolved`. Three emission sites, each gated on the analyzer's own
frame stack: positional `identifier` reads (0.75), one-segment `yul_path` reads inside assembly whose name is
a binding of the enclosing Solidity callable (0.7), and a BARE `call_expression` callee that is a
function-type parameter (`calls`, 0.9, `calleeKind: "localBinding"`). **Never claimed:** `variable_declaration`
locals (this lane publishes them as symbols — they resolve, and claiming them would remove a correct
resolution), Yul `let` locals (published), state variables (published), imported bindings (`references`, not
`uses`), `this`/`super`/`msg`/`block`/`tx`, and reserved spellings. A claim RE-SPELLS a row: `dedupeAs` keeps
the old bare key in `relKeys` so the D2 edge total cannot move, and the 204 reads whose bare name the SOL-7b
guard refuses are deliberately NOT rescued (a named opportunity, `SOL-RESERVED-NAME-CLAIMABLE`). The binding
list is gated on the NODE KIND, not the published symbol — a measured fix: gating on `sym !== null` silently
left the parameters of every overload after the first unclaimed (`AccessControl.sol`'s two `_checkRole`s).

**MEASURED, whole population (421 files / 2 repos; both arms):** edges **35,107 unchanged**;
resolved 17,186→**16,288** (−898, all decoy rows: a claimed target names no declaration, so a row leaving
`resolved` had bound to a same-named declaration — the JS-precedent explanation); amb(decl) 13,380→7,666;
unresolved 4,541→2,230; **`bindOK` 0→8,923**; bindFAIL/extFAIL/causeFAIL 0; closure exact
`35,107 = 16,288 + 7,666 + 2,230 + 8,923`. Intent axes: intended unchanged 7,065; **arbitraryTwin
12,234→6,785 (−5,449, FELL)**. Classifier (both arms, control PASS, 9,896/9,896 joined, misses 0):
**W8 9,805→3,254** and **W6 2,275→819** (6,551 + 1,456 claimed; +18 calls rows from W3; +898 decoy = 8,923).
The W8/W6 residuals are EXACTLY split and CORRECTED TWICE (`solidity-w8-residual-split.ts`, control PASS
over all 9,896 residual rows), by what the bare target is declared as in its own file and project-wide:
W8 family = **2,008 duplicate-in-file** (locals reusing a name across functions — the one scope-resolvable
class; a resolver consulting the row's source callable/container could choose) + **1,177
single-in-file-declared-elsewhere-too** (ordinary cross-file name collision) + 21 nowhere + 4 other-file;
W6 = 488 + 192 + 119 + 20 = 819; W7 = 478 + 264 + 662 + 61 = 1,465. `UNIQUE-DECLARATION-IN-PROJECT` = **0
rows, measured** — so there is no "resolver ignored an unambiguous declaration" class. Two drafts were
corrected by measurement and the corrections are recorded in the page: (1) tuple-destructured locals ARE
published (`newDefaultAdmin`×2/`schedule`×3 in one file — it is a name-keyed scope question, not a
declaration-coverage gap); (2) the "single-declaration-but-residual" bucket is cross-file collision, not a
resolver-scope defect. D2 census TOTAL identical 35,107 per type; only `calls.external`
3,707→3,689 (−18) and the new `calleeKind: localBinding` 18. Arm B preserves SOL-21 exactly
(extends 588→488, implements 7→107, everything else 0). D4 draws: truth unchanged (2,567/2,565/2 · imports 0
unexplained); the differential's per-file `label|target` dedupe view rises 1,759→2,081 and unexplained
21→23 because re-spelled rows become distinct pairs and the tree oracle refuses `self` reads (the D4
truth-debt class); the lane audit (full row sets, `auditTarget` rule) is unchanged MISSING 6 / unexplained 101.
**D7 metric: verified-class (resolved + bindOK)/edges = 48.9% → 71.8% (+22.9 pp).** Fixtures 32/0 with the
four pinned expectations reconciled in a separate `task-9` commit (six rows re-spelled, old bare spellings
forbidden, controls for locals/state vars/Yul `let`/Yul function params kept asserted bare); no-regex AST
census clean; tsc 0; inventory 126/8/8.

## WALL DISPOSITIONS (2026-10-28, whole population)

Every non-resolved row is classified by `script/m14/solidity-dump-classify.ts`, whose join now runs WITH the
arm's project index (a sampled dump is refused — see SOL-25). **A class is a count; a DISPOSITION is a reason**,
and the classifier now asks the project index one further question per row, disjoint by construction:
**is the target a TYPE · a MEMBER some declared type declares · another published NAME · or ABSENT from the
project entirely?** Over the 2,540 non-resolved rows the answer splits the walls into defects and non-defects.

| wall | rows | target lives in the project as | disposition |
|---|---:|---|---|
| **W3 — cross-file / unvendored target** (`calls` 1,031 + `extends` 38 + 1 ambiguous) | 1,070 | **ABSENT: 1,070 of 1,070** | **NOT A RESOLVER DEFECT.** The project declares nothing of that name. The census is dominated by **forge-std's `Test` helpers, which live outside the admitted corpus**: `assertEq` 602 · `bound` 130 · `assertTrue` 40 · `assume` 37 · `expectRevert` 23 · `assertFalse` 23 · `assertNotEq` 9 · `deal` 8 · `roll` 8 · `assertLe` 8 — plus the LANGUAGE's own builtin members: `unwrap` 19 · `wrap` 35 (UDVT builtins) · `push` 24 · `slice` 14 · `call` 12 · `length` 9. **Falsifier:** a dependency index over the project's declared deps would name the forge-std rows; until then the wall is an owner/corpus decision, not an analyzer fix. |
| **W7 — member or builtin read** | 704 | member 545 · ABSENT 159 | **INSTRUMENT GAP: RECEIVER TYPING.** The member EXISTS in the project, but the receiver (`bytes`, an array, a mapping value) has no declared project type at the read site, so the name is ambiguous project-wide. The 159 ABSENT are language builtins (`length` on an array) — not a defect. |
| **W14 — library member candidate** | 208 | **member 208 · ABSENT 0** | **TWO THIRDS FIXED AND MEASURED.** The container and conversion halves are now resolved: an INDEX receiver takes the container's VALUE TYPE (`mapping(K => EnumerableSet.AddressSet)` makes `_m[k]` an `AddressSet`, whose library is `EnumerableSet`) and a CONVERSION receiver takes the type the source spells (`IAccessManager(x).get()`); 45 rows moved, 0 appeared. The 208 that remain are `bytes`/array BUILTINS (`data.slice(4)`, `arr.push()`) and calls whose object name has TWO project declarations (a struct and a library both named `Time`), where the qualified spelling would be ambiguous and the pass correctly stays out. |
| **W6 — Yul path-segment read** | 146 | member 42 · ABSENT 104 | **INSTRUMENT GAP (frame bindings).** The 42 are Yul function PARAMETERS / path segments whose declaring frame is not published; the D7 page already names this extension as ready (one measured change + one fixture). The 104 ABSENT are names inside assembly that no Solidity declaration answers. |
| **W1 — module path not a symbol** | 134 | **ABSENT 134** | **RULED by construction.** An `imports` target is a module SPECIFIER, not a symbol; the project's declared files answer it (798 already verified by the file claim) and these 134 name paths the project does not carry (`anotherFile`, `../patched/…`). |
| **W15 — inherited-member name collision** | 85 | **RULED (measured 2026-10-29), not an instrument gap.** Three probes, in order. (1) The lane's stated falsifier — "an index carrying a count for every published name" — was BUILT (`nameCounts` over types + members + name-only: **3,008** names against `symbolCounts`' 509) and moved **0 rows**. (2) The closure was then suspected and CLEARED: for `VestingWalletCliff`, `typeBases = ["VestingWallet"]` and `memberDeclarer["duration"] = "VestingWallet"` — the index names the declarer. (3) The guard itself was relaxed to a SINGLE declarer (`>= 1` instead of `> 1`) and measured: **2 rows resolved** (amb 1,130 → 1,128) and TWO fixtures went red — `sol21/sol21-derived` and `sol25/sol25-use`, whose NEGATIVE rows pin "a single-declarer call is not rewritten at all" (a qualified spelling can collide where the bare one did not). So the rule stands, and the class is RULED: the collision is with PARAMETERS and LOCALS, which the analyzer publishes as symbols and the index does not count, and the only spelling that would disambiguate them is the one the lane's own fixtures forbid. Falsifier that could reopen it: an index that counts parameters/locals AND a resolution that keeps the qualified spelling unambiguous where the bare one was not. |
| **W10 — type mention not in run** | 72 | type 7 · ABSENT 65 | **CORPUS** — the type (or the `using` library) is outside the admitted repos. |
| **W8 — function-scope binding read** | 38 | member 18 · ABSENT 20 | residual after the binding claim; the 18 are shadowed names, the 20 name nothing. |
| **W4 — declared kind not in run** | 16 | member 16 | **INSTRUMENT GAP (the INDEX does not record event members).** All 16 are `emit <Event>(…)` whose name two project types declare (a contract and its interface), so the gate must choose; the emission site's own type declares it and would settle it, exactly as SOL-25 settled calls. **A W4 resolution was written and REMOVED because it could not fire: `memberDeclarer.get(owner).get(event)` is `undefined` — `SOLIDITY_DECLARATION_SPEC` does not publish event declarations as `typeMembers`, and the arm measured 0 rows of movement.** Falsifier: an index whose declaration spec records events under their type turns all 16 into `<Type>.<Event>` keys; until then this is a declaration-spec gap, not a resolver defect. |
| **W5 — in-file name not a declaration** | 4 | member 4 | residual of the classifier's fallback; named, not claimed. |
| **W11 — override base outside run** | 1 | ABSENT 1 | corpus. |

**WHAT THIS TABLE DOES NOT DO:** it does not claim any row clean, and it does not turn a corpus wall into a
resolution claim. It does make the lane's remaining work FINITE and named: W14's 251 and W7's member half are
one typing pass (container value types), W15's 85 is one index fact, and W6's 42 is one frame-binding extension. Everything else is outside the analyzer.

## Complexity envelope

(M60 R6.) One iterative DFS with an explicit `{node, exit}` stack — no recursion
whose depth is input-bounded. A frame stack whose depth is declaration nesting depth,
carrying both `owner` (the nearest declaration container, which a `contains` edge
names) and `scope` (the nearest scope, which a `calls`/`uses` edge is sourced from);
they differ inside a contract, which is the point. A Map symbol dedupe keyed
`owner\0name\0kind`. A Set **per-site** relationship dedupe — the line is in the key,
so two call sites of one callee are two rows, because the store resolves a
containment edge *by* the line it carries. Descendant searches that stop at the
first hit. One O(n) pre-pass for SOL-6's recovery line set, consulted by an O(1)
`Set` lookup at each emit. `overrides` resolves in a single **post**-pass, because a
base may be declared after its subclass — legal Solidity, and the corpus does it.

Cyclomatic complexity is counted once per branch, **before** the switch (half the
branch constructs are in the silent list, and counting them in `default` meant the
switch consumed them first — measured 4 where there are 7), counting control flow and
short circuits only, with the operator read **structurally** rather than by matching
source text.

Measured: `bun run script/m60/solidity-surface-measure.ts` →
`10.41 ms/file, 8,299 facts/ms` over 389 files at `loadAvg1 4.68` on 8 cores, with
`perfIsQualified: true` — the box was quiet for this run, and the row says so rather than leaning on a
claim it cannot keep. THAT is the honest shape of a perf figure: the same unchanged analyzer measured
**28.42 ms/file at `loadAvg1 9.53`** an hour earlier on the same box, which is the contention the single
number always carried. A separate best-of-N run — **ms/file best-of-3**, median
98.545, worst 101.168, **spread x1.69** on an
UNCHANGED analyzer — is in `script/m60/solidity-perf.ts`, and the spread is the contention the single figure has
been carrying all along. Contention only ever adds time, so the fastest trial is an UPPER BOUND on the unloaded
figure, and it is still not a qualified one.

---

## Regex inventory

**Zero in the analyzer file, and zero in the lane's helpers after 2026-12-15.** 0 regex operations and
0 stored regex literals in `src/ast/real-solidity-analyzer.ts`, enforced — not asserted — by
`script/m60/solidity-zero-regex.ts` (PASS: 0 operations, 0 literals, 4/4 helpers). The tree-wide
`bash script/m14/no-regex-gate.sh` (5 literals, in r/ruby analyzers) and
`npx tsx script/m12/regex-census.ts --head` (50 analyzers, 5 usages) scan only `real-*-analyzer.ts`,
so they are blind to `src/ast/solidity-*.ts`. Those helpers **had** carried 6 regex literals added by
the lane's fixes — 5 in `src/ast/solidity-remappings.ts` (d9672ec0c) and 1 in
`src/ast/solidity-external-declaration.ts:113` (5573c83d9) — and all 6 were replaced with character
scans on 2026-12-15 (commit `6b1ed985d`); the remappings parser, the `foundry.toml` array scan, the
line split and the leading-`./` strip are char scans now. Criterion 5 ("no regex added") is **MET**; the
analyzer-file policy ("no regex decides a fact") stays intact.

The policy the analyzer's header states: **no regex in that file decides a fact.**
Every symbol, relationship, type and parameter is read off the AST. The four
character-loop helpers that remain normalise AST-derived text (a basename, an import
path, a quoted literal, a plausible-name test), and `isSpaceCode` spells out all 25
code points of JavaScript's `\s` rather than the `c <= 32` approximation that
silently stops matching NBSP.

The gate has a **second half**, which matters more than the first: it asserts the four
helpers are still PRESENT. Without that it is trivially satisfiable by deleting the
work, and a green "zero regex" meaning "nothing left to be wrong about" is the vacuous
pass this repo refuses elsewhere.

**The gate is itself checked in both directions.** `--selftest` runs it over three
mutated copies and requires all three to FAIL. It earned its place on its first run:
3 of 8 expectations failed and every failure was a defect in the **gate** —
`findStoredLiteral` tested the character immediately before the `/` (so
`const x = /ab+c/gi` scored 0 literals), one mutant's cut over-ran and took a second
helper with it, and one mutant injected `target.split(" ")`, which is not a regex
operation at all.

Re-derive: `bun run script/m60/solidity-zero-regex.ts --selftest`

---

## Supported constructs

All 126 named node types the gate's universe contains are classified exactly once in
`script/m14/spec/solidity-completeness.json`: **102 handled, 17 internal_silent,
0 gaps, 7 design_decision.** The 17 silences are wrappers and payloads whose content
is read by their children, and each names which child — "it is a wrapper" is not a
reason until you say which wrapper. (Four node types moved from silent to handled
when the analyzer began naming them: `binary_expression` and `ternary_expression`
through the complexity/read passes, and `yul_if_statement` / `yul_switch_statement`
through the Yul branch walk. The bucket is DERIVED — `script/m60/solidity-completeness-spec.ts`
reads the analyzer's own `case` labels — so the counts move with the source, and this
sentence is checked against the artifact by `script/m60/solidity-doc-truth.ts`.)

Yul is analysed as a **first-class sub-language**, and that is a measured decision
rather than a preference. The handoff proposed ruling it out on the grounds that the
corpus under-represents it; the census **refuted** that. Over the full 389-file
production corpus: 2,800 `yul_function_call`, 2,819 `yul_identifier`, 2,640
`yul_path`, 447 `assembly_statement`. Ruling Yul out would have removed more edges
than the entire contract layer's call graph. Yul functions, variables, calls, paths
and loops each get a case.

**The 126 is not 124, and the difference is not a detail.** `grammars/tree-sitter-solidity/src/node-types.json` declares
124 named types. The gate builds its universe from the wasm's own walk and then adds
an explicit universal `["ERROR", "MISSING"]` pair, because tree-sitter produces both
on every parser while listing neither in the wasm ABI. The first run of this section
therefore reported seven types unclassified — five of which the section had correctly
ruled, in a `type` field the gate does not read. Both corrected here, under the gate's
own rule that when two instruments disagree the fix is never to delete the correct
row.

Re-derive: `bun run script/m60/solidity-completeness-spec.ts --verify-silence`
(the silence bucket is verified against live sources, not asserted).

---

## Verified limitations

Named, with their measured size. None of these is hidden in a percentage.

1. **Cross-file inheritance resolves as `extends`.** 507 edges over the 389-file
   corpus: an ancestor that is really an interface declared in **another file** gets
   the wrong KIND — not a missing edge. Reported as `implementsCrossFileUnresolved`.
   The census in limitation 3 quantifies the same ceiling from the other side: 430
   `external` call targets resolve through an ancestor's member list, and some ancestor
   routes are **under-counted** here precisely because these 507 edges mis-type the very
   bases whose members are being looked for.
2. **`overrides` is now 422/100 emitted/unresolved — and the 100 are a real
   ambiguity, not a gap.** 414 of the 422 point at a base declared in **another file**
   (`overridesEmittedExternal`), carried at 0.75 with a `reasonCode`. That was not the
   first draft of this lane: it emitted **8** and reported **386 unresolved**, which
   is the JavaScript lane's failure mode wearing a different language — a true fact
   dropped for want of a companion index nobody builds. Solidity needs no guess,
   because the compiler enforces `override(X) ⟹ X declares it`. The remaining **100**
   are bare `override` over 2+ header bases: Solidity 0.8.8+ requires an explicit
   list precisely when more than one base declares a member, so the keyword says one
   of them does and not which. Reported as `overridesUnresolved` /
   `overridesAmbiguousBaseCount`.
3. **1,849 `calls` targets resolve to no local symbol** (553 distinct), and every one
   is now CLASSIFIED rather than pooled — `external` 1,625 (a member or free function
   declared in another file), `errorRevert` 148, `eventEmission` 59, `localBinding` 17.
   Two kinds are
   EXCLUDED from the figure because their target is not a project symbol by
   construction: `namespaceBuiltin` 269 (`abi.encode`, `type(X).y`, `super.f()`) and
   `conversion`. **Expected, and not meant to be 0**: Solidity has no syntax that
   separates `t.transfer(…)` from a user-defined member call, so suppressing the class
   would lose real edges. Note the figure ROSE from 1,786 while the lane got more
   correct — see limitation 11. Top
   targets are in the surface artifact as the adjudication surface.

   **The `external` class was then MEASURED rather than left as a ceiling.**
   `script/m60/solidity-projectwide-census.ts` audits all 1,677 of them against the whole
   389-file corpus and gives each one of four verdicts: `in-file` 35 (2.1% — the name
   matches a local declaration, so the *caller* is under-determined, not the target
   missing), `ancestor-member` 430 (25.6% — an ancestor declared in another file declares
   that member), `project-declared` 1,134 (67.6%), and `external` **78 (4.7%)**. So
   **93.3% is project-resolvable and 4.7% is the true floor** — low-level EVM members
   like `x.delegatecall` and library free functions from packages this corpus does not
   contain (solady's `ShortStrings.wrap`).

   The important part is not the ratio. **The ceiling is an unfilled parameter, not a
   language limit.** `AnalyzeContext` is this repo's own hook for project-wide knowledge,
   **fifteen sibling analyzers already read it**, and no production caller populates it —
   the JavaScript lane's external-override fixture says so in its own header. So this is
   the size of the prize for wiring one shared parameter fifteen lanes are already written
   to accept, not a shortfall in Solidity support. The census resolves nothing and
   publishes no relationship: every row is a measurement of what such a pass *would*
   find, kept separate from the graph so a measurement can never be read as a fact the
   index holds. Its denominator is asserted equal to the sum of its routes, because the
   first version counted 35 rows it never gave a verdict and every percentage was
   therefore computed against a number the numerators did not cover.
4. **Two store-refused names.** `self` and `root` are real Solidity identifiers that
   `pool-worker.ts`'s shared `UNIVERSAL` denylist drops. The lane refuses the
   declaration so no edge dangles, and the **drift between the two lists is checked**
   by `script/m60/solidity-reserved-words.ts`, which re-reads pool-worker's own source
   and fails if they disagree. The fix belongs in `pool-worker.ts`, which this lane
   does not own.
5. **Two files sharing a basename in different directories produce the same module
   name.** Inherited from the bash and PowerShell rulings that the module is named
   after its basename.
6. **The recovery rule is untested by the corpus.** 0 damaged files over all 389, so
   no corpus run can exercise SOL-6. That is precisely why
   `validation/m14/fixtures/solidity/recovery-regions-sol6.sol` forces an `ERROR` on
   purpose — otherwise a green 0-damage corpus would leave the rule untested, which is
   how it stayed too narrow through a full surface measurement.
7. **A bare import contributes no relationship edge.** `import "./X.sol";` binds no
   name; its fact lives in the `imports` payload, and the only string available as an
   edge target is a path the F9 gate refuses. Pinned by a `forbidRelationships` row
   and by the `references` count of 4 in `all-kinds-sol`.
8. **The grammar's generated parser C file was present in the working tree at the time of writing and is NOT part of what we ship.** *(Superseded 2026-12-02: the file is no longer on disk in this checkout, so the census now scores it missing — the false-green described below is historical, not current. Recorded because the defect class is the lesson.)* The pin lists it under `notVendored` (correctly: `tree-sitter generate` rebuilds
   it), but a 2.5 MB copy existed on disk and `.gitignore:46`
   (`grammars/tree-sitter-*/src/*`) excludes it from every commit. The citation
   census resolves against the **working tree**, so it then scored this lane
   the parser file as **present** — a false green that `git clean` or a fresh clone
   flips to missing, with nothing about the lane having changed. This is the §5.4
   defect class in its inverse: not a citation that fails to resolve, but one that
   resolves to a file which is not a deliverable. Verify with
   `git ls-files --error-unmatch grammars/tree-sitter-solidity/src/parser.c` (fails)
   against `git check-ignore -v` (matches). The file was left in place rather than
   deleted: it is gitignored and regenerable, and another agent may be mid-work on
   it. The census's own row for this lane is currently **7 citations, 0 missing, 0
   patches claimed**.
9. **One of the pin's evidence artifacts is another lane's.** The solidity entry in
   `script/m14/verify-grammar-pins.ts` cites
   `validation/m14/results/M14.0.F11.powershell.json` — F11 is the shared
   grammar-conformance gate and that file is its **PowerShell** instance. It exists,
   so the census passes, but it is not Solidity conformance evidence; a Solidity F11
   instance would be. Named rather than fixed, because the pin is a shared file and a
   working gate beats a clever one.
10. **The F5 floor is the canonical `0/0` pin (sample-set hash `e9708e750546e983`).**
    `2 missing / 21 unexplained` was the SOL-SCOPE residual on an earlier adjudication
    draw at the same sample hash, and it is HISTORY: the floor was re-pinned after the
    SOL-26/27/28 external claims and the oracle repairs, and the move and its reason are
    recorded in `validation/m14/differential-baseline.json` under
    `floorMoves["solidity:solidity"]`. The classes it named are kept because a rotated
    draw still surfaces them: the MISSING rows are `type(IFoo).interfaceId`-shaped
    mentions of a type declared in another file, and the unexplained rows are `uses`
    naming a member of a built-in type — both SCOPE limits, each with a named class, and
    **0 rows unclassifiable in either direction**. A rotated draw (different sample hash
    `b7bb9c3a028f84c7`) measured 99.5% coverage / MISSING 15 / unexplained 0; see
    Differential ground truth for what each reading is.
11. **Two dead instruments that agreed were reading as a pass.** The `revert_statement`
    case had **never fired** — in the analyzer *and* in the F5 oracle — because both
    tested `node.namedChild(0).type === "identifier"` and the grammar puts an
    `expression` wrapper there for `revert Boom(1)`, `revert Solo` and `revert("x")`
    alike. 453 custom-error call edges over the corpus did not exist in this lane, and
    F5 agreed at zero because truth was dead in the same place. Repairing only the
    analyzer then produced 37 "unexplained" edges that no re-run could clear, because
    `sweepStateKey` hashed every analyzer in `src/ast` but **not** `script/m14/oracles`
    — so an oracle edit left the journal key byte-identical and the next run printed
    `RESUMED` with the previous truth function's numbers. All three are fixed; the
    oracles are part of the sweep state now, and the oracle repair cut
    calls-unexplained from 47 to 2 on the adjudication draw.

    A **second** dead branch of the same kind was found by instrumenting every case in
    the analyzer's switch with a hit counter and an emit counter and reporting any case
    whose node type occurs in the corpus but which emitted nothing: `using_alias`
    searched for DIRECT `identifier` children while the grammar nests the name as
    `using_alias (user_defined_type (identifier)) (user_definable_operator)`, so its
    loop body never ran and the corpus's 4 nodes produced 0 edges. The census reports 56
    such cases; all but this one are containers (`statement`, `block_statement`,
    literals) or emit in a post-pass, which is why it is the only finding and why the
    instrument is worth keeping rather than running once.
13. **Per-symbol complexity is reported for every symbol but is only MEANINGFUL for
    declarations.** All 5,976 carry a value; the 690 above 1 are functions, modifiers and
    constructors. A state variable or a struct field is 1 by construction, which is the
    correct answer and not a measurement — stated so the mean of 1.214 is not read as a
    claim about the whole symbol table.
14. **THE PROJECT INDEX IS BUILT FROM THE RUN'S FILE LIST, so an INCREMENTAL run is
    UNDER-ENRICHED.** `parallel-indexer.ts` builds one index per run, from `files` — which
    for an incremental run is a subset of the project. A full re-index therefore resolves
    more than an incremental one, and that is run-dependence.
    It is contained rather than hidden, by two properties. Every relationship carries
    `projectIndexSupplied`, so a per-file answer is distinguishable from a settled one in
    the store, and a row with `kindUnresolved: true` is not in conflict with a settled one
    — the first says it does not know. And enrichment is MONOTONIC: a full re-index can
    only ADD resolution, never contradict a settled answer, because a settled answer is
    written only when the index knew. Resolving against the whole project on an
    incremental run needs a second discovery pass honouring `.bbignore` and `.git`
    boundaries; duplicating that logic is a worse risk than an under-enriched run, so the
    trade is made deliberately rather than overlooked.
    Every row the index settles carries `kindResolvedProjectWide: true` and which kind it
    read, so the provenance is on the row and not only in this document.
15. **`M60.solidity-perf` reports an UPPER BOUND, not a qualified figure.** Best of 3
    trials is 59.738 ms/file at `loadAvg1` [21.17, 22.58, 27.07], and `perfIsQualified` is **false**
    because no trial ran below the rule's `loadAvg1 < 8`. The box is shared: a
    14-minute poll during this change never saw it below 16, with other agents'
    processes at ~200% CPU. Contention only ever adds time, so the fastest trial is the
    closest available approach to the unloaded figure — and the ×1.69 spread across
    three runs of an UNCHANGED analyzer is exactly the noise the surface artifact's
    `perFileMs` has been carrying all along. Nothing here upgrades an unqualified figure
    by relabelling it.
16. **THE CASE AUDIT IS A PROOF, and it is pinned.** `script/m60/solidity-case-audit.ts`
    answers "can this switch case lose a row?" mechanically: a case whose body is only
    `break` cannot, by construction — 53 of 62 such cases are that — and
    the remaining 9 have a real body, are listed with a reason each, and the gate
    FAILS if that set grows or shrinks. Two dead branches were found this way
    (`revert_statement`, `using_alias`) and neither was visible to any count-based gate,
    because a branch that emits nothing changes no count. The first version of the
    expectation was hand-written from memory and the gate immediately rejected all three
    of its entries, which is the gate working.
17. **State-variable DATA LOCATION is read but the corpus cannot exercise it.** This
    grammar reports `transient` on the declaration's `location:` FIELD, not as a
    `layout_specifier` node — that node is the contract-level `layout at 0x100` clause,
    a different construct. Zero of 389 production files declare a data location, because
    no OpenZeppelin contract at this revision uses transient storage. So
    `state-location-transient.sol` is the only place that read is gated, and a zero in a
    census is not a broken path.
12. **NatSpec reaches 46.5% of symbols, and that is not 100%.** 2,773 of 5,976 carry a
    `docstring`; 5,254 comments were read and 2,895 attached. The gap is real and not a
    defect — a comment before an expression, or a trailing remark, documents nothing.
    What is NOT covered is the file-leading SPDX comment, whose anchor is a
    `pragma_directive` and therefore not a declaration, so **no symbol carries a
    licence**. Named rather than half-done: licence detection is the feature, and
    `pool-worker`'s symbol whitelist has no licence field to carry it yet.

---

## Evidence

Every number, and the instrument that produced it. Each is re-runnable.

| Claim | Number | Instrument |
|---|---|---|
| Corpus | 420 `.sol`, 389 production, rev `32b5b8c4` | `script/m60/solidity-type-census.ts` |
| Draw | 389 files, digest `c1531019`, unbiased (hash of `repo/relative-path`) | same |
| Parse damage | **0** damaged, 0 ERROR, 0 MISSING, 0 damage classes | same |
| Type coverage | **112 of 124** declared named exercised; **12** never | same |
| Never-exercised reachability | **12/12** probes reached their type; **8/8** negative controls correct | same, `--verify-silence` on the spec |
| Symbols / relationships | **5,976** / **27,625** | `script/m60/solidity-surface-measure.ts` |
| **Line coverage** | **27,625 / 27,625 = 100.00%** | same |
| `unknownTargets` | **0** | same |
| `dupKeys` | **0** | same |
| `reservedTargets` | **0** | same, via the imported predicate |
| Relationship kinds | `contains` 5587 · `uses` 14128 · `calls` 4300 · `extends` 537 · `exports` 479 · `references` 1307 · `imports` 826 · `implements` 7 · `overrides` 422 · `decorates` 31 · `instantiates` 1 | same. Three movements from the previous row, each accounted: `imports` is now published as its OWN kind (**+826**) instead of being described as import-annotated `references`; `decorates` was split out of `calls` (**31** modifier applications, `calls` 4331 → 4300); `exports` fell by **8** because a `type` declared inside a contract or library is a nested type, not a member of the compilation unit's export surface (the UDVT ruling, oracle-verified — see `solidity-type-census`). The net **+818** is 826 + 31 − 31 − 8, and it closes to the row above exactly. |
| Evidence tiers | structural 6104 · usage_contextual 18867 · import_based 1725 · inferred 929 | same, read from the analyzer's own central emitter. The 507 SOL-19 rows moved from `structural` to `inferred`, which is the point of that ruling. `import_based` is 899 import-annotated `references` **plus** the 826 rows now labelled `imports` (899 + 826 = 1,725) — one fact, two spellings, and the tier is the same for both. |
| Perf | 10.41 ms/file, 8,299 facts/ms, at `loadAvg1 4.68` / 8 cores — **`perfIsQualified: true`** | best-of-3 **59.738 ms/file** (median 98.545, worst 101.168, spread x1.69); `script/m60/solidity-perf.ts`. The unqualified 28.42 ms/file at `loadAvg1 9.53` is the figure the LANE budgets against: contention only ever adds time, so the unqualified number is the conservative one and the qualified one is not a budget. |
| Synthesised getters, both halves | **58** getters published, and **58 `contains` + 58 `references`** delivered through `parseFile` | `validation/m60/results/solidity-surface.json`. Measured, not assumed: the direct `analyze()` arm and the production arm were compared on one contract and disagreed by exactly these two rows. `filterNoiseRelationships` refuses a leaf carrying `(` because a call expression is the canonical SNIPPET — right about source text, wrong about `bal()`, which is a NAME this analyzer declares. The filter now answers that one shape test with the declaration itself (`declaredNames`), and the controls hold: an UNDECLARED `foo()` is still refused, `f(a, b)` and `f (a)` are still refused, and the 116 corpus rows came back on the same draw. The 58 `contains`/`references` in the kinds row above **are** this fix: before it, the analyzer emitted them and the store never received them. Controls: `script/m14/tmp/declared-signature-controls.mts` — a declared `balance()` kept, the SAME shape undeclared refused, `f(a, b)` / `f (a)` / `f(a)` refused; probe: `script/m14/tmp/sol-getter-probe.mts`, which runs `analyze()` and `parseFile` on one file and prints both counts. **F5 cannot see this class, and saying so is part of the row:** its production arm calls `ASTEngine.parseFile`, which does not pass through `filterNoiseRelationships` at all, so a deletion made by the shared filter is invisible to the differential BY CONSTRUCTION — which is why this fact is pinned in the surface artifact's `getterContainsDelivered` / `getterReferencesDelivered` instead. |
| Reserved tokens | **262** derived from `grammar.json`, byte-equal to the shared module; **28/28** negative controls | `script/m60/solidity-reserved-words.ts` |
| Engine builtins needing a declared entry | **15 of 17**; the other 2 (`type`, `revert`) have dedicated node types | same |
| Store denylist mirror | 15 names, **0 drift** in either direction | same |
| Completeness | **126/126** classified exactly once, **0 gaps** | `script/m60/solidity-completeness-spec.ts --verify-silence` |
| Fixtures | **37**, all passing (0 fail), every row read off measured output — including `using-directive-is-not-a-mix-in`, the control for the withdrawn `mixes_in` emission, and `sol25/`, which pins four member-resolution rewrites beside three negatives | `bun run script/m14/run-fixtures.ts --lang solidity` |
| Applicable set | **11 implemented / 11 applicable / 3 excluded** (renders, part_of — grammar-remedy-ruled after R1/R2/R3; mixes_in — ontological, emission tried and withdrawn); the three are also carried as measured NOT-EMITTED claim-table rows | `bun run script/m14/coverage-block-gate.ts --json` |
| `mixes_in` ruling | **0 rows.** The emission published **27** (all resolved, from 124 `using_directive` sites in 76 files; 54 no-host + 39 primitive host + 4 braced set skipped and counted) and was withdrawn the same day: 0 of the 27 adds a member to the host. The 27 `references` rows to the same libraries remain | `validation/m14/measurements/solidity-extended-census.json`; `script/m14/tmp/sol24-mixes-counters.mts`; `bun run script/m14/run-fixtures.ts --lang solidity` |
| Mutants | **Registered, count re-derived 2026-12-02:** 50 mutant ids in `script/m60/solidity-mutants.ts`, spread into the mutator table at `script/m14/mutate-analyzer.ts:2686`. The earlier "49, all caught" figure and its log (`mutants-solidity-2026-10-27.txt`) were never committed — the survivor/caught status is therefore **unproven in-repo** and is re-established this wave with a committed log. | `npx tsx script/m14/mutate-analyzer.ts --lang solidity` |
| Zero regex | 0 operations, 0 literals, 4/4 helpers; gate verified to fail 3 ways | `bun run script/m60/solidity-zero-regex.ts --selftest` |
| F5 differential | canonical pin **0/0** @ sample hash `e9708e75`; the D4 adjudication draw at the same hash read coverage 99.9% / MISSING 2 / unexplained 21; a rotated draw read 99.5% / MISSING 15 / unexplained 0 @ hash `b7bb9c3a` | `bun run script/m14/differential.ts --lang solidity`; `validation/m14/differential-baseline.json` |
| F5 adjudication | **0** unclassifiable in either direction | `script/m60/solidity-unexplained-adjudication.ts` |
| Project index over REAL IPC | **7/7** — the index crosses a `fork()` boundary and settles BOTH kinds there: `ERC2981 is IERC2981` → `implements`, `ERC2981 is ERC165` → `extends` | `bun run script/m60/solidity-ipc-wiring-gate.ts` |
| F5 floor / perf baseline | canonical `{missing 0, unexplained 0}`, sample-set hash `e9708e750546e983`; the SOL-SCOPE `2 / 21` residual is history (see limitation 10); 5.3 ms/file with its load recorded and flagged unqualified | `validation/m14/differential-baseline.json`; `script/m14/completeness-inventory.ts` (Lead-pinned `floorResidual`) |

### What the instruments are for, and what they are not

The surface measure is **not a truth oracle**. It measures what the analyzer emits
and how it changed; whether each edge is *correct* is F5's question, and everything
in the surface table can be green with every edge wrong.

Three instruments in this lane were themselves wrong, and each was caught by
cross-checking rather than by trusting:

- A first `unknownTargets` proxy resolved targets **per file** and reported 509
  unknowns, every one a legitimate cross-file base. Making it project-wide made it
  **worse** (1,116) until the real rule was stated: `contains` resolves per-file,
  because a containment edge cannot cross a file; `extends`/`implements`/
  `overrides`/`exports` resolve project-wide, because in Solidity they routinely do.
- A type-census run printed `NaN ERROR` because the destructured key names did not
  match the function's return. `NaN` serialises to `null`, so the artifact published
  `"errorNodes": null` while looking like a rendered number. Every accumulated counter
  is now `Number.isFinite`-checked.
- The differential's oracle was wrong six times before it was right, and each time the
  harness caught it: a bare callee read as a read (336 rows), an event emission read
  as a read (25 rows), an interface inheriting an interface not walked at all, a file
  scope closed by `source_file`, `new X()` reported twice, and a leftover `continue`
  that stopped the walk at the first declaration (209 rows). All six are recorded in
  the oracle's header with the number they produced.

### Three handoff claims this lane's measurements refuted

1. **"27 never-exercised named types"** is a property of a 60-file draw. Over the
   full 389-file production corpus it is **12**. Quoting the draw's number as the
   corpus's would have put 15 phantom work items in the lane.
2. **"the corpus under-represents Yul"** is **false**. See Supported constructs.
3. **"0 damage"** was measured on the 60-file draw; it also holds at full size.

And one number the handoff did not carry, which is the lane's most expensive lesson:
**RESERVED_TOKENS alone is not sufficient against a fabricated call.** `keccak256`
*is* one of the grammar's 262 tokens, and in call position the lexer still produces a
plain `identifier` — a token only appears where the grammar expects that literal, and
`NAME()` is not such a place. "It is a keyword, the token set covers it" reads as
obviously true and is wrong for **15 of 17** builtins. The first draft of
`solidity-reserved-words.ts` asserted the opposite split in its own header and the
instrument's negative control refuted it.
## Gate repairs, 2026-10-27

Four instruments in this lane were found measuring a stale subject while every lane gate was
green. They are repaired here, because a gate that passes for the wrong reason is the failure
mode this repo's own docs are loudest about.

- **`script/m60/solidity-completeness-spec.ts` no longer eats the `coverage` block.** The
  generator rebuilt the JSON from its four classification buckets and wrote it over the file;
  `coverage` — the hand-authored block the coverage gate reads, carrying every exclusion's
  evidence, count and falsifier — was not in the object it constructed, so the documented run
  deleted it (measured: 126 lines). It also reverted `using_directive` to "internal_silent"
  and restored the stale 20-fixture description. The generator now carries an existing
  `coverage` block verbatim and REFUSES to write if it would drop one. The classification
  counts are still derived: **126 types = 102 handled + 17 silent + 0 gaps + 7 decisions**,
  each exactly once.
- **`script/m60/solidity-doc-truth.ts` reads the lane's real counts.** It hardcoded
  `fixtures: 22` and `mutants: 24` — the values when it was written — and reported `NOT IN
  DOC` against a doc that says 34 and 49. The fixture count is now discovered recursively
  (two sources live in `sol21/`) and the mutant count is `SOLIDITY_MUTANTS.length`, so the
  instrument moves with its subject.
- **`script/m60/solidity-zero-regex.ts --selftest` is not stale.** Its MUTANT 3 injected
  `.replace(...)` by replacing a hardcoded analyzer line that a later change had rewrapped
  (`if (!opts.pathTarget && !isPlausibleSymbolName(target))`), so the mutant was byte-identical
  to the original and the gate reported 0 operations — reading as a failed gate rather than an
  aged test. The injection is now prepended and asserts that it changed the source.
- **The stale fixture allowance is gone.** `validation/m14/fixture-baseline.json` carried
  `solidity: 2`; the scoped suite measures 0 and the two free passes were retired, so the
  baseline now records `0`.

Verified after the repairs: fixtures **34/34**, mutants **49/49**, coverage gate
**11 implemented / 11 applicable / 3 excluded**, completeness **126/126 exactly once**,
doc truth **72/72 numbers agree**, zero-regex selftest **8/8**, cross-file gate **15/15**,
IPC-wiring gate **7/7**.

## SOL-26/27/28 (append-only record, 2026-10-29) — the dependency boundary gets its claim, and the wall falls to 1,275

The lane's unresolved residue was one shape wearing three labels: a dependency the project does not
declare, published with no reading at all. **W3 had already been dispositioned as a corpus boundary**
(`assertEq`, `vm.prank`, `deal` — forge-std, outside the admitted corpus) — and a corpus boundary is
exactly what an external claim is FOR.

| rule | shape | rows | claim |
|---|---|---:|---|
| **SOL-26** | a call the classifier already labelled `calleeKind: external` | 1,348 unresolved `calls` | `externalTarget` + `externalVia: "call"` |
| **SOL-27** | `contract C is Test` where `kindUnresolved` (neither file nor index declares the base) | 38 unresolved `extends` | `externalTarget` + `externalVia: "base"` |
| **SOL-28** | an import path the project does not admit (`forge-std/Test.sol`) | 134 unresolved `imports` | `sourcePathClaim` |

**THE CLAIMS ARE THE ANALYZER'S OWN MEASUREMENTS, STATED WHERE THE GATE CAN CHECK THEM.** `calleeKind:
external` is reached only after the file's scope AND the project index both declined the name, and
`kindUnresolved` is the same fact for a base; the arbiter consults a claim only where `decls === 0`, so
a name the project really declares keeps its resolved answer and none of these can refute.

**MEASURED, same population (421 files / 2 repos), A/B by analyzer digest:**

| column | before | after |
|---|---:|---:|
| unresolved | 1,348 | **145** (−1,203) |
| ambiguous | 1,130 | **1,130** |
| extOK | 948 | **2,151** (+1,203) |
| **extFAIL / bindFAIL / causeFAIL** | **0 / 0 / 0** | **0 / 0 / 0** |

**Wall 2,478 → 1,275.** The 145 that remain are `address.code` / `address.balance` (language builtins,
W2's ruled class), member names of untyped receivers, and 30 `references` rows — none claimable without
asserting something the language does not support. The 1,130 ambiguous are the cross-file name space.

**PINS.** New fixture `external-deps-sol26` (an external call, an unresolved base, an unadmitted import
path — each with its claim and a forbid twin); one new mutant (`external-call-unclaimed`), CAUGHT.
Lane battery **50 of 50**, suite **37 pass / 0 fail**, `tsc` 0.

---

# ARM DISCLOSURE (2026-12-02) — every number on this page must name its arm

**A number that cannot name its arm is not checkable.** The gate builds a project index for
eleven languages and states that for those the indexed population *is* production's. Solidity is
one of them, and the two arms differ by **11% on `calls`** — so the figures this page carries were
measured on the index-less arm unless stated otherwise, and the production figures are:

| type | index-less arm | **INDEXED arm (production)** |
| --- | --- | --- |
| `calls` | 6,700 edges · 4,561 resolved · 941 amb | **6,587 edges · 5,075 resolved · 314 amb** |
| `extends` | 588 · 550 | 488 · 450 |
| `implements` | 7 · 7 | 107 · 107 |
| `decorates` | 31 · 31 | 144 · 144 |
| uses / imports / references | unchanged | unchanged |

Whole-population instrument arm (`--json solidity sol 0 --index`, 421 files, 2 repos):
**`calls` 6,590 edges · 5,077 resolved · 314 ambiguous · 0 unresolved**.

The historical figures above are NOT retracted — they are what the index-less arm measures, and
each remains reproducible with that arm. The movement is a **reclassification proved row-by-row**,
not a loss: `calls −113 / decorates +113` are the same 113 modifier applications, and
`extends −100 / implements +100` are the same 100 interface inheritances, correctly relabelled when
the index supplies the declaration kind. Zero edges were lost. Full accounting and worked examples:
`validation/m14/verification/SOLIDITY-REVIEW-2026-12-02.md` §Unit 2.

Every receiver-separating pass in the analyzer (`W7` receiver-typed member, `W14` container element
type, `W14b` conversion receiver, `W15` implicit-`this` inherited call, and the `decorates`/`calls`
modifier discriminator) is gated on `if (projectIndex && …)`. On the index-less arm those channels
are switched OFF and their rows surface as ambiguity — which is why the ambiguous column reads 941
there and 314 here.

---

# Template sections supplied 2026-12-02 (WAVE4 sign-off repair)

Appended to close the three template sections this page was missing
(`verify-final-round-signoff.ts --lang solidity` read 8/11). Placed at the end rather than
interleaved so no earlier measured figure is displaced or renumbered.

## Unsupported / explicit-unknown constructs

Every construct here is a **declared silence**, not a silent drop. The authority is
`script/m14/spec/solidity-completeness.json`, which classifies all **124** named grammar types:
**102** are `handled_verified`, and the **17** below are `internal_silent` — the analyzer has no case
for the node type and correctly emits nothing, because the type is a literal, a keyword, or a
transparent wrapper whose content is read by its child (the named-field/slice/tuple forms all bind
constructs that are not symbols). The `gap` list is **empty by measurement, not by omission**: no
node type has content that reaches nothing.

`internal_silent` (17): `assignment_expression` · `augmented_assignment_expression` ·
`call_argument` · `error_parameter` · `event_parameter` · `parameter` · `return_type_definition` ·
`slice_access` · `try_statement` · `tuple_expression` · `type_cast_expression` · `unary_expression` ·
`update_expression` · `variable_declaration_statement` · `variable_declaration_tuple` ·
`yul_for_statement` · `yul_identifier`.

Seven node types carry an explicit **owner-facing design decision** rather than a
completeness verdict, because the silence is a ruling:

| Node type | Corpus count | Decision |
| --- | --- | --- |
| `ERROR` | 0 | `internal_silent` — refusal is by **source line**, not by subtree |
| `MISSING` | 0 | `internal_silent` — the more dangerous of the error pair, for a stated reason |
| `call_struct_argument` | 33 | `internal_silent` — the named fields bind **parameters**, which are not symbols |
| `struct_field_assignment` | 13 | `internal_silent` — same reasoning; the two spellings are kept distinct |
| `user_definable_operator` | 4 | `internal_silent` — names an **operator**, not an entity |
| `using_directive` | 102 | `internal_silent` — both children are handled, so it adds nothing |
| `yul_evm_builtin` | 2,800 | `internal_silent` — no edge, and the skip is **provably lossless**: an EVM opcode is not a callable function (`add(1,2)` in assembly is an opcode), so emitting `calls -> add` would name something no Solidity identifier can hold (SOL-8). No name this silence could swallow. |

`renders` is **not emitted and not applicable** (no component model in Solidity); the nearest
construct, `new_expression`, is truthfully `instantiates`. `part_of` is **Dart-only** by
`src/ast/types.ts:162-190`; `depends` has **0 emitters** in the vocabulary — neither is invented here.

## Evidence pointers

- Analyzer: `src/ast/real-solidity-analyzer.ts` (digest pinned in the instrument, below)
- Instrument: `validation/m14/instruments/solidity/incoming-declaration.json`
- Completeness / unsupported census: `script/m14/spec/solidity-completeness.json`
- Applicable-set table (D1, machine-readable): `script/m14/spec/solidity-spec-table.json`
- Applicable-set generator: `script/m14/solidity-applicable-set.ts`
- Fixtures: `validation/m14/fixtures/solidity/`
- Mutant battery: `script/m60/solidity-mutants.ts`, spread into `script/m14/mutate-analyzer.ts:2686`
- Grammar-node census: `validation/m14/measurements/solidity-grammar-nodes.json`
- Extended census: `validation/m14/measurements/solidity-extended-census.json`
- Wave contract / measured starting state:
  `validation/m14/verification/WAVE4-BRIEF-VUE-SVELTE-SOLIDITY-JULIA.md`
- This wave's review page: `validation/m14/verification/SOLIDITY-REVIEW-2026-12-02.md`
- Docs: this file

## Issue

Solidity's analyzer contract is **M60** (terminal milestone, `docs/milestones.md:24`), not an M12
sub-number: this lane was built under M60 and its gate evidence is `M60.solidity-*`. This wave closes
the **WAVE4 Solidity lane** — the last pass over Solidity, Vue, Svelte and Julia — recorded in
`validation/m14/verification/SOLIDITY-REVIEW-2026-12-02.md`. No issue closure is asserted here that
the owner has not spot-checked (§5.6); the wave record is the durable evidence and the closure
remains the owner's action.

## S2-30 (2026-12-13) — the external claim gets the spelling the store reads

The lane wrote `metadata.externalTarget`; the store's `target_basis` generated column
(`src/brain/schema-ddl.ts:139`) tests only `$.isExternalTarget`. A row the analyzer had **already**
classified external therefore landed in `unresolved` and was counted as GAP by every census built on
the taxonomy — 1,033 of 1,086 GAP rows in the solidity store (95%).

Two write sites set `externalTarget`, so R5 says a fix at one is not a fix:

| site | when | writes |
|---|---|---|
| SOL-27, unresolved-inheritance metadata | `contract C is Test`, `kindUnresolved` | `externalTarget: true`, `externalVia: "base"` |
| SOL-26, post-hoc call classification | `calleeKind === "external"` | `externalTarget: true`, `externalVia: "call"` |

`mirrorExternalFlag()` runs once at the **return boundary** — after every write site has finished — and
sets `isExternalTarget: true` on any row carrying `externalTarget: true`. It is placed there, not inside
`addRel`, because the `calls` classification mutates `rel.metadata` *after* `addRel` returns: an
emit-time mirror saw `extends` and missed `calls` entirely, which the falsifier caught on its first run.

`externalTarget` is **kept**, not renamed. This adds a key and removes none.

Evidence: `validation/second-lanes/solidity/verify-external-flag.ts` — three non-vacuous checks
(mirror, coverage across more than one edge kind, old key preserved). Measured 4,250 rows across 500
corpus files: 4,250 mirrored, 0 missing, on both `calls` and `extends`. Gate is falsifiable: with the
mirror call reverted it exits 1; restored it exits 0.

## SOL-REMAP (2026-12-13) — the import specifier is remapped before it is judged absent

Foundry resolves a specifier through the project's own `remappings.txt` **before** it looks for a
file. This lane tested the specifier literally, so every remapped import named no file, got a
`sourcePathClaim`, and `src/ast/solidity-external-declaration.ts` promoted it to EXTERNAL as
`solidity-import-path-outside-corpus`.

MEASURED on `<corpus-root>/bb_tests/repositories/solidity` (367 `.sol` files,
`remappings.txt` = `@openzeppelin/contracts/=contracts/`): **73** `imports` rows carry a remapped
specifier, **all 73** were claimed external, and all 73 name a file that exists —
`@openzeppelin/contracts/utils/Strings.sol` names `contracts/utils/Strings.sol`. **The control is
the same target files imported relatively (`./Strings.sol`): 798/798 bind.** So the whole wrongness
was one unapplied table, not 73 judgements, and it is the entire solidity criterion-4 error
(5.144% → the 73 rows are exactly the wrong set).

### Where the fix is, and why not in the resolver

`src/ast/import-resolution.ts` binds, but it plans from the STORE and its own contract says *"Pure:
no DB, no I/O"* — `ImportResolutionIndex` carries no project root and no filesystem handle. A
remapping needs a TABLE that lives in the corpus directory, so the resolver cannot reach it without
breaking the property that makes it exhaustively testable. The ANALYZER is handed `filePath` and
`context.projectRoot`, so it can walk up to the directory holding `remappings.txt` — and rewriting
there is also solc's own order: the remapping is part of what the specifier MEANS, not a fallback
after the file test failed.

### What changed

| file | change |
|---|---|
| `src/ast/solidity-remappings.ts` | new. `readSolidityRemappings(root)` parses `remappings.txt` and, when present, `foundry.toml`'s `remappings = [...]` array (optional, never blocking); `findSolidityRemappingRoot(filePath, projectRoot)` walks up to the declaring directory and stops at `projectRoot`; `applySolidityRemapping(specifier, table)` applies the longest matching prefix. The table is cached per root, so 367 files ask once, not once per row. |
| `src/ast/real-solidity-analyzer.ts` (:3613 imports block) | the table is read ONCE PER FILE (and only when the file imports something), and `fileClaimForTarget` is called with the REWRITTEN specifier. The row also publishes `importSpecifierRemappedTo`, so a remapped binding is visible in the store rather than only in a count. `importPath` still carries the WRITTEN form — the source said that; the rewrite is the resolution. |

### The rules this does NOT widen

- A RELATIVE specifier (`./x.sol`, `../x.sol`) is never remapped — solc does not remap it either,
  and rewriting one would relocate a path the source already located.
- `forge-std=lib/forge-std/src` is a live rule whose target directory holds **0** `.sol` files (empty
  submodule). The rewrite applies and the existence test still fails, so the row is STILL absent and
  `sourcePathClaim` still holds. The fix cannot launder a genuinely external import into coverage.
- A remapped path is never marked external unless the rewritten file genuinely does not exist — the
  existence test is still `fileClaimForTarget`'s, run against the corpus filesystem.

Evidence: `validation/second-lanes/solidity/verify-remappings.ts` — four checks (a) no
`@openzeppelin` import whose remapped target exists is claimed external, (b) every such row claims
the real rewritten path, (c) `forge-std` is still absent, (d) non-vacuity ≥ 20 remapped rows. Checks
(a) and (b) key their population on the SPECIFIER (a fact of the corpus), not on the analyzer's own
marker, so reverting the fix FAILS them with the 73 rows named instead of passing on an empty set.

| arm | result |
|---|---|
| GREEN (fix in place) | **exit 0** · 103 remapped rows over 56 specifiers · 73 `@openzeppelin` rows, 0 external, 0 wrong claims · 30 `forge-std` rows still absent |
| RED (fix reverted) | **exit 1** · (d) 0 rows, (a) 73 of 73 still external, (b) 73 checked / 73 wrong, (c) still absent |

`npx tsc --noEmit` exit 0.
