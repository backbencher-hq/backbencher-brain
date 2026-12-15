// Erlang / OTP analyzer — Author: Muhammad Ishaq Khan  What this file is: the pure-AST analyzer for Erlang (`.erl`/`.hrl`, routed by src/ast/language-detection.ts)
// — the OTP surface in full: `-module`/`-export`/`-behaviour` attributes become symbols and edges, function
// clauses become methods with arity-aware identity, and every relationship derives from Tree-sitter nodes
// (pure char scans; no RegExp on source). The full grammar classification lives in the spec, not here.
// Relationship types covered (NINE as of ER-D46, 2026-10-23): contains · references · exports · calls ·
// uses · implements · instantiates · imports · part_of. `part_of` is the `-include`/`-include_lib` file
// inclusion (it was `references` before ER-D46; see processInclude). This grammar expresses no `extends`,
// `overrides`, `decorates`, `renders` or `mixes_in`; each of those is ruled in the spec with a citation.
// ER-D1 — REMOTE-CALL TARGET CONVENTION, recorded so nobody "fixes" it: a remote call's target KEEPS the
// module qualifier on the EDGE (`calls target="lists:map"`, `"io:format"`), and NO symbol carries a
// `qualifiedName` alias. The two are consistent — the qualifier lives in the edge target, not in a symbol  name — and the evidence-tier split below uses that same colon as its signal.
// M14 section D: every relationship states metadata.evidenceClass — structural (contains/exports/implements/
// instantiates) · import_based (imports, and `part_of` per ER-D46 — both are directives) · reference_qualified
// (references + `mod:fn` calls) · usage_contextual (bare calls + uses).  Where docs, spec, fixtures and
// validations live: docs/analyzers/erlang.md ·
// script/m14/spec/erlang-completeness.json · validation/m14/fixtures/erlang/** ·
// `bun run script/m14/run-fixtures.ts --lang erlang` · validation/m14/verification/ERLANG-STATE.md (the
// supersession table and the current measured state) · validation/m14/verification/ERLANG-FINAL-ROUND.md
// (the round's work list and what it proved) · docs/analyzers/history/erlang-lane-notes.md (the lane's
// accumulated history — the three `reviews/erlang/` records live there now, because `reviews/` was emptied
// by the open-source sanitation commit and this header used to cite two paths under it that did not exist).
// CO-EDIT WHEN THIS FILE CHANGES: the spec's node-type buckets · the fixtures pinning a changed edge · the docs
// · script/m14/differential.ts (`deriveErlangEdges` — the TRUTH side; an emission the oracle does not derive
// lands as MISSING/UNEXPLAINED) · script/m14/completeness-inventory.ts (`erlang` LANG_CONFIG: requiredKinds is
// exactly the NINE above — this comment said "eight" for two waves after `part_of` made it nine, which is the
// drift a co-edit list exists to stop) · src/ast/engine.ts (getAnalyzer + wasm) · src/ast/language-detection.ts  (`.erl`/`.hrl`) · the BEAM sibling src/ast/real-elixir-analyzer.ts.
// Grammar: tree-sitter-erlang (wasm/tree-sitter-erlang.wasm; engine.ts resolves node_modules/tree-sitter-erlang).

import type { Node } from "web-tree-sitter"
import { ASTEngine } from "./engine"

// ============================================================================
// Erlang / BEAM analyzer — the OTP surface, in full.
//
// Every grammar fact below was MEASURED on the pinned
// `wasm/tree-sitter-erlang.wasm`. The PRODUCTION population is now 4,465 admitted
// `.erl`/`.hrl` files over 3 repositories (otp 4,148 · rebar3 269 · elixir 48;
// `BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories`, git ls-files, 1 MiB cap,
// 0 absent, 6 over cap) and the whole-population artifacts are
// `validation/m14/measurements/erlang-extended-census.json` and
// `validation/m14/measurements/erlang-gate-whole-2026-11-29.log`.
// The FIRST census was over 4,326 files (otp 3,874 / rebar3 264 / cowboy 188) and is
// SUPERSEDED, not deleted: cowboy is no longer in the corpus at all and elixir is.
// A figure below that still names 4,326 or 4,617 is that superseded reading, kept so a
// reader can tell an old number from a wrong one.
// Nothing in this file branches on a node type the census did not observe, and no node
// type the census observed is left without a decision — the full classification lives in
// `script/m14/spec/erlang-completeness.json` (handled / silent / ruled) and the evidence
// in `validation/m14/verification/ERLANG-STATE.md`.
//
// Pure AST: symbols and relationships derive from Tree-sitter nodes only. The
// string helpers at the bottom are pure char scans — there is no RegExp
// construction anywhere in this file (M12 regex census, M49 #849).
// ============================================================================

// OTP behaviours this analyzer knows how to reason about.
const OTP_BEHAVIOURS = new Set(["gen_server", "gen_statem", "gen_event", "supervisor", "application"])

// BIFs that spawn processes: a pattern flag only, never a calls edge (the
// FP-family builtin-exclusion rule — the negative fixture pins that `self/0`,
// `length/1` and `spawn/1` are not edges, because none of them is a symbol in
// this file).
const SPAWN_BIFS = new Set(["spawn", "spawn_link", "spawn_monitor"])

/**
 * THE PREDEFINED MACROS (R69, 2026-12-02). These are defined by `epp`, the Erlang preprocessor,
 * for EVERY compilation unit. A program cannot declare them and cannot avoid them:
 *
 *   ?FILE  the source path   ?LINE  the line number   ?MODULE          the enclosing module
 *   ?MODULE_STRING  ?MODULE as a string               ?MACHINE         the runtime machine
 *   ?OTP_RELEASE    the major release                 ?FUNCTION_NAME   the enclosing function
 *   ?FUNCTION_ARITY its arity                         ?BEAM            the emulator build
 *   ?BASE_MODULE / ?BASE_MODULE_STRING  the extension chain's base (OTP 25+)
 *
 * THE DEFECT THIS REPLACES, and it survived a full BOOM: every one was emitted as a plain
 * `references` edge with `context: "macro use"` and NO claim, so it landed in the arbiter's
 * `B2_bare_declared_nowhere_in_corpus` class — "the corpus does not declare this name" — when the
 * true statement is "this name is not a declaration and cannot be". 15,887 sites over 1,815 of the
 * 4,471 admitted files. A row that says the WRONG THING is worse than a missing row, because the
 * missing row is visible to nobody while the wrong one is visible and believed.
 *
 * THE TREATMENT IS TWO-WAY, and the split is the point rather than a convenience — see
 * `processMacroUse`. Collapsing the two would be the bug this file has already made twice
 * (D-2, D-3): a single rule applied to a shape with two different identities.
 */
const PREDEFINED_MACROS = new Set([
  "MODULE", "MODULE_STRING", "FILE", "LINE", "MACHINE",
  "FUNCTION_NAME", "FUNCTION_ARITY", "OTP_RELEASE", "BEAM",
  "BASE_MODULE", "BASE_MODULE_STRING",
])

/**
 * NO SELF-NAMING EXCEPTION — and this constant's ABSENCE is a correction worth recording.
 *
 * The first version of R69 split the 11 into two kinds, treating `?MODULE` and `?FUNCTION_NAME` as
 * "self-naming" because they expand to an atom this file already declares, and emitting them as
 * ordinary references so they would RESOLVE. That reasoning was wrong, and the whole-population arm
 * showed it: after that fix `?MODULE` still read 11,032 unresolved and `?FUNCTION_NAME` 2,668.
 *
 * The cause: the macro's TEXT is `MODULE`, while the declaration it "names" is called `elixir` —
 * so emitting the literal text names nothing, and emitting the EXPANDED value instead would
 * manufacture a synthetic self-edge (`f -> f` for `?FUNCTION_NAME`) that no reader asked for.
 *
 * The correct statement is uniform, and it is the owner's: a predefined macro is NOT a declaration
 * and must not be resolved to one. All 11 expand to compile-time VALUES, the three whose expansion
 * happens to look like an atom included. What makes the treatment safe is that `?MODULE:g()`
 * ALREADY emits a correct `calls -> pm:g/0` through the ordinary remote-call path, so claiming the
 * reference row costs no information about the dependency.
 */

// ER-D16 — node types whose SUBTREE is type syntax, never runtime code.
//
// Measured justification (parent sets from erlang-shapes-probe2.ts, 300 corpus
// files): `call` occurs under type_sig 859, ann_type 3,398, type_alias 145,
// field_type 89, fun_type_sig 38, opaque 16, nominal 4; `record_expr` occurs
// under ann_type 57, type_alias 35, opaque 1, field_type 1. So a
// -spec/-type/-opaque/-nominal/-callback body is a TYPE graph, not a call graph:
// its `call`/`atom` nodes become `references` edges from the declaring type,
// never `calls`. `ann_type` is a type context in BOTH positions — in a type
// signature AND in a guard, where `X :: integer()` is a type test while
// `is_integer(X)` beside it is a real call.
const TYPE_SCOPE_NODES = new Set([
  "spec",
  "callback",
  "type_alias",
  "opaque",
  "nominal",
  "type_sig",
  "fun_type_sig",
  "ann_type",
  "ann_var",
  "field_type",
  "fun_type",
  "range_type",
  "var_args",
  "type_name",
  "type_guards",
  "pipe",
])

/**
 * ER-D51 — THE BUILTIN TYPE VOCABULARY, and the externality claim it licenses.
 *
 * `-spec f(t()) -> …` applies a type, and in Erlang the type namespace has a
 * PRELUDE: these names are defined by the compiler for every module and can
 * never be declared by a project. A reference to one is therefore an external
 * target for exactly the reason `?MODULE` is an external target: no `-type`,
 * `-opaque` or record declaration can ever exist to bind it, in this file, in
 * an included header, or in any other file of the project. `integer()` is not
 * a missing dependency — it is a dependency outside every Erlang project.
 *
 * MEASURED (`validation/second-lanes/erlang/p2-type-reference-probe.ts`, rebar3
 * corpus, 266 files): of the 2,189 `type-reference-undeclared` GAP rows, **1,706
 * (77.9%)** name a member of this set. They were GAP only because the analyzer
 * never said what it already knew — the same silence `?MODULE` had before
 * `erlang-preprocessor-builtin`.
 *
 * THE LIST IS THE PREDEFINED TYPES ONLY. Built the honest way, name by name:
 * every member is one the Erlang/OTP reference manual defines as a predefined
 * type (there is no `-type` for any of them anywhere in an OTP installation),
 * and the list carries no stdlib module type (`file:name/0`, `filename`,
 * `chardata`, `io_device`, `uri_string` — those 325 rows in the same census
 * stay unclaimed, because `-type file:name() :: …` DOES exist and a project
 * can legitimately `-type … orelse …` against it). A name is on this list only
 * if it has no declaration site in the language at all. This is why the
 * falsifier's CONTROL is not a courtesy: a project `-type string() :: …` is a
 * legal shadow that MUST NOT be claimed external, and `ctx.declaredTypes` is
 * what refuses it — the file's own declaration wins, exactly as
 * `ctx.declaredMacros` decides the macro case.
 */
const BUILTIN_TYPES = new Set([
  "any", "arity", "atom", "binary", "bitstring", "boolean", "byte", "char",
  "cons", "float", "function", "identifier", "integer", "iodata", "iolist",
  "list", "map", "maybe_improper_list", "mfa", "module", "neg_integer",
  "nil", "no_return", "node", "none", "non_neg_integer", "nonempty_list",
  "nonempty_maybe_improper_list", "nonempty_string", "number", "pid", "port",
  "pos_integer", "reference", "string", "term", "timeout", "tuple",
])

// ER-D17 — decision points for the per-ARM complexity model (haskell's
// per-symbol contract, elixir's per-stab_clause parity). Measured arm nodes:
// cr_clause 10,968 (case + receive + try-of + `maybe … else`), if_clause 908,
// catch_clause 585, receive_after 929, andalso 142 / orelse 81. Comprehensions
// count as one point each (elixir-`for` parity): they are iteration, and a
// per-element filter is not a statically countable decision.
const ARM_NODES = new Set(["cr_clause", "if_clause", "catch_clause", "receive_after"])

// ER-D18 — comprehension constructs.
const COMPREHENSION_NODES = new Set(["list_comprehension", "binary_comprehension", "map_comprehension"])

// The only containers that hold top-level forms of their own, so the pre-pass
// descends into them and nowhere else (ER-D29).
//
// `ERROR` is in this set because of a MEASURED counter-example, not a guess: a
// malformed `-record #r{…}` (no parentheses) makes the grammar wrap the WHOLE
// file in one ERROR node and hoist every declaration into it — the
// `-module`, the record and the `-export` lists all become ERROR's children
// instead of source_file's (otp/lib/dialyzer/test/indent_SUITE_data/
// rec_remote_unknown.erl, hasError=true). A pre-pass that read only the top
// level therefore found no module name at all and attributed the whole file to
// the path; the corpus dual lens caught it, and it is why this set is not
// "source_file's children only".
const PRE_PASS_DESCEND = new Set([
  "pp_if", "pp_ifdef", "pp_ifndef", "pp_else", "pp_elif", "pp_endif", "ERROR",
])

// A `match_expr` / `cond_match_expr` / `lc_or_zc_expr` boundary operator: its
// LEFT side is a pattern, its right side is an evaluation. (`cond_match_expr` is
// OTP 28's `maybe` assertion `Pattern ?= Expr`; `<:=` is the binary-generator
// form of `<-`.)
const MATCH_OPERATORS = new Set(["=", "?=", "<-", "<:=", "<="])

// Declaration nodes that push an attribution frame: an edge inside one belongs
// to the DECLARATION, not to the module (ER-D12).
const DECL_NODES = new Set([
  "module_attribute",
  "fun_decl",
  "spec",
  "record_decl",
  "pp_define",
  "type_alias",
  "opaque",
  "nominal",
  "callback",
])

interface SpecInfo {
  /** Parameter type expressions, in order (node text). */
  params: string[]
  /** Return type expression text, when the signature has one. */
  ret?: string
  line: number
}

interface FunDeclInfo {
  name: string
  arity: number
  clauseCount: number
  /** The clause head is a MACRO use (`?NAME(X) -> …`) — 11 corpus sites. */
  macroHead: boolean
  startIndex: number
}

interface DeclFrame {
  /** The symbol every edge inside this declaration is attributed to. */
  source: string
  kind: string
}

interface ErlangContext {
  /** The file being analyzed — the fallback owner of a module-less file (see `ownerNameOf`). */
  filePath: string
  symbols: ASTEngine.UniversalSymbol[]
  relationships: ASTEngine.UniversalRelationship[]
  imports: ASTEngine.ImportInfo[]
  exports: ASTEngine.ExportInfo[]
  errors: ASTEngine.ParseError[]
  patterns: Record<string, boolean>
  seenRels: Set<string>

  // ---- pre-pass products (forward-reference resolution) ----
  funDecls: Map<number, FunDeclInfo>
  /**
   * "name/arity" identities this file declares — the local-call gate (ER-D45).
   *
   * This WAS a `Set<string>` of bare names, which is a different function whenever the
   * arities differ; see `processCall`. The set is now built alongside the map and is
   * what the gate reads, so a reader does not have to reconstruct why the bare name is
   * not enough from the call site alone.
   */
  declaredFnKeys: Set<string>
  /**
   * "name/arity" -> how many `function_clause` nodes in this file carry that
   * identity. Erlang has one function per (name, arity), so the FILE-WIDE tally
   * is the clause count, independent of how the grammar groups the clauses into
   * `fun_decl` nodes (ER-D26).
   */
  clauseCountByKey: Map<string, number>
  /** "name/arity" -> accumulated branch points, summed over every clause. */
  fnBranches: Map<string, number>
  /** "name/arity" -> the -spec that annotates it. */
  specs: Map<string, SpecInfo>
  /** "name/arity" entries named by -nifs / -on_load. */
  /**
   * Macro name -> the ATOM it expands to, for object-like macros whose body is a
   * bare atom (`-define(FILE_SUITE, file_SUITE).`). Filled by the pre-pass, so a
   * `-module(?M)` resolves no matter which side of the `-define` it sits on.
   * ER-D34.
   */
  macroAtoms: Map<string, string>
  /**
   * EVERY macro name this file `-define`s, whatever its body. Filled by the same pre-pass that
   * fills `macroAtoms`, from the same `pp_define` nodes — but `macroAtoms` only records the
   * subset whose body is ONE bare atom (that is all a `-module(?M)` needs), so it cannot answer
   * "is this macro declared in this file". This set can, and it is the CONTROL for the
   * preprocessor-externality claim: a macro declared here IS resolvable and must never be
   * published as an external target.
   */
  declaredMacros: Set<string>
  /**
   * EVERY type name this file declares — `-type`, `-opaque`, `-nominal`. The
   * CONTROL for ER-D51's builtin-type externality claim, and the same shape as
   * `declaredMacros`: a type the file itself declares is RESOLVABLE here and
   * must never be published as external, even when it shadows a predefined name
   * (`-type string() :: …` is legal Erlang and some projects do it). Read from
   * the declaration nodes themselves, never from source text.
   */
  declaredTypes: Set<string>
  /**
   * "name/arity" -> the LINE of the `-nifs` attribute that declared it.
   *
   * The line is kept because for an entry with no Erlang clause this attribute is
   * the ONLY declaration site (ER-D37), so the published symbol's line — and the
   * `contains` edge that carries it — is the attribute's line, not a line that
   * does not exist.
   */
  nifEntries: Map<string, number>
  onLoadEntries: Map<string, number>
  /** "name/arity" -> the function-or-callback symbol for that identity. */
  functionSymbolByKey: Map<string, ASTEngine.UniversalSymbol>

  // ---- walk state ----
  moduleName: string | undefined
  typeDepth: number
  macroDepth: number
  declStack: DeclFrame[]
  currentFun: { name: string; key: string; symbol: ASTEngine.UniversalSymbol; branches: number } | undefined
  totalBranches: number
  optionalCallbacks: string[]
  moduleSymbol: ASTEngine.UniversalSymbol | undefined
  /** Counts kept for the review's accounting, never for behaviour. */
  stats: { dynamicRemote: number; unresolvedNifs: number; macroHeadDecls: number }
  /** Whole-file grammar damage: no declaration of any kind survived the parse. */
  grammarDamaged: boolean
}

// ============================================================================
// M14 SECTION D — THE EVIDENCE TIER, stated by the analyzer rather than left to
// the consumer's fall-through.
//
// Measured 2026-10-17 (`.tmp-erlang-lane/tier-probe.ts`, every fixture source):
// **every row this analyzer emitted carried NO `metadata.evidenceClass`** — the
// tier was left to whatever the reader guessed, which is the "silence is guilt"
// shape section D exists to catch. The model below is the BEAM sibling's
// (`real-elixir-analyzer.ts`): a table for the kinds whose tier is fixed by the
// CONSTRUCT, plus one split a table cannot express — a `calls` edge whose target
// is module-qualified (`mod:fn`, ER-D1's kept spelling) is a RESOLVED reference,
// while a bare `f(...)` is context-dependent usage. Erlang writes the qualifier
// with a colon where Elixir writes a dot, which is the only adaptation.
//
// The vocabulary is the fleet's four (`script/m14/audit-analyzer-grammar.ts:146`:
// structural / import_based / usage_contextual / inferred) plus
// `reference_qualified`, the same fifth value elixir publishes and the fleet
// already gates on.
// ============================================================================
const DEFAULT_EVIDENCE_CLASS: Record<string, string> = {
  contains: "structural",
  exports: "structural",
  implements: "structural",
  instantiates: "structural",
  overrides: "structural",
  extends: "structural",
  imports: "import_based",
  references: "reference_qualified",
  calls: "usage_contextual",
  uses: "usage_contextual",
}

function evidenceClassFor(type: ASTEngine.RelationshipType | undefined, confidence: number, target: string): string {
  const t = String(type ?? "")
  // ER-D1: a remote call's target keeps `mod:fn`, so the colon is the signal that
  // the callee was named WITH its module — a reference resolved by spelling.
  if (t === "calls") return target.indexOf(":") !== -1 ? "reference_qualified" : "usage_contextual"
  return DEFAULT_EVIDENCE_CLASS[t] ?? (confidence >= 0.85 ? "structural" : "inferred")
}

export class RealErlangAnalyzer implements ASTEngine.LanguageAnalyzer {
  public analyze(rootNode: Node, content: string, filePath: string): ASTEngine.ParseResult {
    const ctx: ErlangContext = {
      filePath,
      symbols: [],
      relationships: [],
      imports: [],
      exports: [],
      errors: [],
      patterns: {},
      seenRels: new Set(),
      funDecls: new Map(),
      declaredFnKeys: new Set(),
      clauseCountByKey: new Map(),
      fnBranches: new Map(),
      specs: new Map(),
      macroAtoms: new Map(),
      declaredMacros: new Set(),
      declaredTypes: new Set(),
      nifEntries: new Map(),
      onLoadEntries: new Map(),
      functionSymbolByKey: new Map(),
      moduleName: undefined,
      typeDepth: 0,
      macroDepth: 0,
      declStack: [],
      currentFun: undefined,
      totalBranches: 0,
      optionalCallbacks: [],
      moduleSymbol: undefined,
      stats: { dynamicRemote: 0, unresolvedNifs: 0, macroHeadDecls: 0 },
      grammarDamaged: false,
    }

    // ---- pre-pass: every fact the main walk cannot derive in document order —
    // the function table (a call may name a function declared LATER in the same
    // file; the fixture erlang/call-resolution pins it), the -spec table (a spec
    // annotates the function it precedes), and the -nifs/-on_load tables (those
    // attributes annotate a declared function rather than minting a duplicate
    // symbol — ER-D22). ----
    this.collectPrePass(rootNode, ctx)

    // WHOLE-FILE GRAMMAR DAMAGE. Some Erlang files are not Erlang to this grammar:
    // wx's `api_gen` sources are code-GENERATION TEMPLATES whose body is markup
    // (`<<EXPORT:SortItems sortItems/2 SortItems:EXPORT>>`), and OTP's abstract-format
    // `-record #r{...}` is likewise unparseable. After such a construct the top level
    // comes back as a run of ERROR nodes with loose `call`/`atom`/`ann_type`
    // fragments between them — 32 top-level ERRORs in `wxListCtrl.erl`, and not one
    // `fun_decl` in the file.
    //
    // Every edge recoverable from those fragments is FABRICATED: the line numbers and
    // the nesting are whatever error recovery happened to produce, so
    // `wxe_util:get_cbId@31` points at a structure the source does not have. With the
    // ER-D32 file-path fallback in place the analyzer will happily derive them —
    // `currentSource` no longer returns undefined, so there is nothing left to stop
    // it. So the boundary is stated here, explicitly, and it is the same boundary the
    // independent oracle applies: a file with NO recoverable declaration of any kind
    // yields no symbols and no relationships, and says why through its error count.
    //
    // The guard is narrow on purpose. `epp_SUITE_data/mac2.erl` has no functions and
    // no `-module`, but its four `-define` blocks ARE declarations, so it is derived
    // normally — including the four file-scope macro references that ER-D32's edge
    // fallback exists to publish. 12 files corpus-wide are in the damaged state.
    const DECLARATION_FORMS = new Set([
      "fun_decl",
      "module_attribute",
      "pp_define",
      "record_decl",
      "type_alias",
      "opaque",
      "nominal",
      "import_attribute",
      "export_attribute",
      "export_type_attribute",
      // `-include` / `-include_lib` are declarations too. An include-ONLY header has
      // no symbol to publish but a real dependency to record, so calling it
      // "grammar damaged" would be as false as calling a comment-only header
      // damaged was.
      "pp_include",
      "pp_include_lib",
    ])
    //
    // AND there is EVIDENCE of damage. The first version fired on the absence of
    // declarations alone, which is not the same thing, and the unknown-symbols probe
    // caught it by reporting such files as SUSPECT: `ms_transform.hrl` and `qlc.hrl`
    // each hold a single `-compile({parse_transform, …})`, `enable.hrl` holds a
    // single `-feature(…)`, and two test headers hold nothing at all. None of those
    // is damaged — they are simply files with nothing to declare, and calling them
    // grammar-damaged would put a false claim in the evidence artifact. The
    // discriminator is the ERROR/MISSING nodes: damage is a parse that went wrong,
    // not a file that had nothing to say.
    // `rootNode.hasError`, not `ctx.errors.length`: this runs immediately after the
    // pre-pass and BEFORE the main walk, so the error list is still empty here and a
    // rule keyed on it silently stops firing — which is exactly what happened the
    // first time, and it showed up as wxListCtrl.erl quietly producing 20
    // relationships again.
    const hasErrorNodes = rootNode.hasError === true
    if (hasErrorNodes && !this.prePassForms(rootNode).some((f) => DECLARATION_FORMS.has(f.type))) {
      ctx.grammarDamaged = true
    }

    const stack: { node: Node; isExit?: boolean }[] = [{ node: rootNode }]

    while (stack.length > 0) {
      const { node, isExit } = stack.pop()!
      const type = node.type
      const named = node.isNamed

      // ---- scope exits. A marker pushed before the children is popped AFTER
      // them, so each counter is balanced. These are independent `if`s, not an
      // `else if` chain: `callback` and `type_alias` are BOTH a type scope and a
      // declaration frame, and a chain would decrement one and forget the other.
      if (isExit) {
        if (named && TYPE_SCOPE_NODES.has(type)) ctx.typeDepth--
        if (named && type === "pp_define") ctx.macroDepth--
        if (named && DECL_NODES.has(type)) ctx.declStack.pop()
        if (named && type === "fun_decl") {
          const done = ctx.currentFun
          if (done) ctx.fnBranches.set(done.key, (ctx.fnBranches.get(done.key) ?? 0) + done.branches)
          ctx.currentFun = undefined
        }
        continue
      }

      let pushScope = false
      if (named && TYPE_SCOPE_NODES.has(type)) ctx.typeDepth++
      if (named && type === "pp_define") ctx.macroDepth++
      // Every counter and frame this walk pushes needs its exit marker: the
      // marker is pushed BEFORE the children, so it pops AFTER them.
      if (named && (TYPE_SCOPE_NODES.has(type) || DECL_NODES.has(type) || type === "pp_define")) pushScope = true

      // A grammar failure is reported, never analysed as if it were whole
      // (elixir parity: the ERROR/MISSING node is the evidence). The type is
      // already in hand, so `type === "ERROR"` replaces the `isError` property
      // read on every node in the tree.
      if (type === "ERROR" || node.isMissing) {
        ctx.errors.push({
          message: `Erlang syntax ${node.isMissing ? "MISSING" : "ERROR"} node.`,
          range: this.nodeToRange(node),
          severity: "warning",
        })
      }

      if (named) {
        switch (type) {
          // ---- module-level declarations ----
          case "module_attribute":
            this.processModuleAttribute(node, ctx, filePath)
            break
          case "behaviour_attribute":
            this.processBehaviourAttribute(node, ctx, filePath)
            break
          case "export_attribute":
            this.processFaListAttribute(node, ctx, filePath, ASTEngine.SymbolKind.Function)
            break
          case "export_type_attribute":
            // `-export_type([t/0])` exports a TYPE: the same `fa` shape, a
            // different kind, so the two lists are distinguishable and never
            // merged.
            this.processFaListAttribute(node, ctx, filePath, ASTEngine.SymbolKind.Type)
            break
          case "import_attribute":
            this.processImportAttribute(node, ctx, filePath)
            break
          case "optional_callbacks_attribute":
            this.processOptionalCallbacksAttribute(node, ctx)
            break

          // ---- preprocessor ----
          case "pp_include":
          case "pp_include_lib":
            this.processInclude(node, ctx, type === "pp_include", filePath)
            break
          case "pp_define":
            this.processDefine(node, ctx)
            break

          // ---- type declarations: the type graph ----
          case "type_alias":
          case "opaque":
          case "nominal":
            this.processTypeDeclaration(node, ctx, type, filePath)
            break
          case "callback":
            // ER-G3: a behaviour's callback contract is a Method owned by the
            // module (haskell HS-D8 class-signature parity).
            this.processCallback(node, ctx, filePath)
            break
          case "spec":
            // ER-D3: a -spec declares no symbol — the fun_decl does that — but
            // ER-D27: its signature names the types the function's CONTRACT
            // depends on, so `f -> state` is a real edge of the same type graph
            // a `-type` body builds. The pre-pass already captured the
            // parameter/return association; the name atom is the skip span.
            this.processSpecTypes(node, ctx)
            break
          case "record_decl":
            this.processRecordDecl(node, ctx, filePath)
            break

          case "field_type":
            // A record field's type names types, and processRecordDecl already
            // walks the ones a well-formed `-record` owns. This branch is the
            // orphan case: a MALFORMED record declaration (a dialyzer fixture
            // written `-record #r{…}` with no parentheses) is hoisted into a
            // grammar ERROR, so the `field_type` reaches the walk with no
            // `record_decl` above it. The type dependency is real and its only
            // possible owner is whatever encloses it — measured on
            // otp/lib/dialyzer/test/indent_SUITE_data/src/rec_remote_unknown.erl,
            // where the corpus lens found the analyzer dropping the edge.
            this.processTypeReferences(node, undefined, this.currentSource(ctx) ?? "", ctx)
            break

          // ---- functions ----
          case "fun_decl":
            this.enterFunDecl(node, ctx, filePath)
            break
          // ---- evaluation-time edges ----
          case "call":
            this.processCall(node, ctx)
            break
          case "record_expr":
            this.processRecordExpr(node, ctx)
            break
          case "record_field_expr":
          case "record_index_expr":
            this.processRecordRead(node, ctx)
            break
          case "record_update_expr":
            this.processRecordUpdate(node, ctx)
            break
          case "macro_call_expr":
            this.processMacroUse(node, ctx)
            break
          case "internal_fun":
            this.processFunReference(node, ctx, false)
            break
          case "external_fun":
            this.processFunReference(node, ctx, true)
            break

          // ---- control constructs: patterns + decision points ----
          case "binary_op_expr":
            this.processBinaryOp(node, ctx)
            break
          case "receive_expr":
            ctx.patterns["Message Reception (receive)"] = true
            ctx.patterns["Actor Model (OTP)"] = true
            break
          case "case_expr":
          case "if_expr":
          case "try_expr":
          case "maybe_expr":
            // ER-D19: `maybe … of … else … end` is OTP 28's fourth
            // multi-way construct; it was invisible to the old model entirely.
            // Its `else` arms are cr_clauses and are counted by ARM_NODES, so the
            // construct itself adds no point — the same rule case/try follow.
            ctx.patterns["Pattern Matching"] = true
            break
          case "anonymous_fun":
            ctx.patterns["Higher-Order Functions"] = true
            break

          default:
            if (ARM_NODES.has(type)) this.countBranch(ctx)
            else if (COMPREHENSION_NODES.has(type)) {
              ctx.patterns["Comprehensions"] = true
              this.countBranch(ctx)
            }
            break
        }
      }

      if (pushScope) stack.push({ node, isExit: true })
      for (let i = node.childCount - 1; i >= 0; i--) {
        const child = node.child(i)
        if (child) stack.push({ node: child })
      }
    }

    // Per-symbol complexity = 1 + every branch point of every clause of that
    // identity (haskell's per-symbol contract, ER-D13's per-ARM counting).
    for (const [key, branches] of ctx.fnBranches) {
      const sym = ctx.functionSymbolByKey.get(key)
      if (sym) sym.complexity = 1 + branches
    }
    this.annotateNativeFunctions(ctx)
    if (ctx.grammarDamaged) {
      // Errors still travel: the file's own diagnostic is the honest output.
      return {
        language: "erlang",
        symbols: [],
        relationships: [],
        imports: [],
        exports: [],
        errors: ctx.errors,
        metadata: {
          complexity: 0,
          linesOfCode: content.split("\n").length,
          patterns: [],
          framework: "Erlang",
          hasFrameworkIntelligence: false,
          hasTypeInference: false,
          grammarDamaged: true,
        },
      } as ASTEngine.ParseResult
    }

    this.emitOwnership(ctx)

    if (ctx.moduleName) {
      ctx.patterns["OTP Module"] = true
      const ms = ctx.moduleSymbol
      if (ms && ctx.optionalCallbacks.length > 0) {
        ms.metadata = { ...(ms.metadata ?? {}), optionalCallbacks: ctx.optionalCallbacks }
      }
    }

    const pa: string[] = []
    for (const k in ctx.patterns) pa.push(k)

    // SECTION D: stamp every relationship that does not already state its tier.
    // Additive — a row that carries its own `evidenceClass` keeps it, so a
    // construct with a deliberate site-specific class (a resolved reference, an
    // inferred macro row) is never overwritten by this fall-through.
    for (const rel of ctx.relationships) {
      const md = (rel.metadata ?? {}) as Record<string, unknown>
      if (typeof md.evidenceClass !== "string" || md.evidenceClass.length === 0) {
        md.evidenceClass = evidenceClassFor(rel.type, Number(rel.confidence), String(rel.target ?? ""))
        rel.metadata = md
      }
    }

    return {
      language: "erlang",
      symbols: ctx.symbols,
      relationships: ctx.relationships,
      imports: ctx.imports,
      exports: ctx.exports,
      errors: ctx.errors,
      metadata: {
        complexity: 1 + ctx.totalBranches,
        linesOfCode: content.split("\n").length,
        patterns: pa,
        framework: "Erlang",
        hasFrameworkIntelligence: true,
        hasTypeInference: false,
      },
    }
  }

  // ==========================================================================
  // Pre-pass
  // ==========================================================================
  /**
   * ER-D29: every DECLARATION is a direct child of `source_file`. Measured over
   * the full 4,326-file census: module_attribute, behaviour_attribute,
   * export_attribute, export_type_attribute, import_attribute,
   * optional_callbacks_attribute, pp_include, pp_include_lib, pp_define,
   * type_alias, opaque, nominal, spec, callback, record_decl — every one of them
   * has `source_file` as its ONLY parent (the census's other "parent" entries are
   * the anonymous keyword token that shares the type's name, e.g. the `spec`
   * inside a `spec`).
   *
   * So the pre-pass reads the top level instead of walking all ~4,000 nodes per
   * file again. The one place a declaration can hide is inside conditional
   * compilation (`-ifdef … -endif`), whose bodies are top-level forms too, so
   * those containers are descended into explicitly.
   */
  private collectPrePass(rootNode: Node, ctx: ErlangContext) {
    // The module name ALONE, first: `?MODULE()` is a function head, so the name
    // must be known before any clause is read, and doing it in the same pass
    // would make the answer depend on traversal order.
    // ER-D34: a module attribute's name is not always an atom. Common Test
    // suites conventionally write `-module(?FILE_SUITE).` with the suite name in
    // a macro, so the attribute's child is a `macro_expr`, not an atom — and the
    // pre-ER3 reader, which required an atom, emitted NO module symbol at all.
    // The file then fell back to being owned by its path, so every one of its
    // edges, its export matching and its module identity were wrong, silently.
    // Measured on otp/lib/kernel/test/file_SUITE.erl. The macro table is filled
    // FIRST so the resolution does not depend on which side of the `-define` the
    // attribute sits.
    for (const form of this.prePassForms(rootNode)) {
      if (form.type !== "pp_define") continue
      const lhs = this.getChildByType(form, "macro_lhs")
      const nameNode = lhs ? (this.getChildByType(lhs, "var") ?? this.getChildByType(lhs, "atom")) : undefined
      if (!nameNode?.text) continue
      // EVERY declared macro name, before any body test. This is the file's own macro
      // DECLARATION LIST, read from `pp_define` nodes and never from source text: the name is the
      // `var`/`atom` child of `macro_lhs`. It is what makes the externality claim in
      // `processMacroUse` falsifiable — a macro in this set is resolvable in this file.
      ctx.declaredMacros.add(nameNode.text)
      // Only a body that is EXACTLY one atom is expandable without running the
      // preprocessor. `-define(X, some:expression)` or a concatenation stays
      // unresolved, and the module name stays unknown — which is the honest
      // answer, not a guess. The grammar puts that atom DIRECTLY under
      // pp_define (there is no value_expr wrapper), so the body is the first
      // named child that is an atom.
      for (let i = 0; i < form.namedChildCount; i++) {
        const body = form.namedChild(i)
        if (!body || body.type !== "atom" || !body.text) continue
        ctx.macroAtoms.set(nameNode.text, body.text)
        break
      }
    }
    for (const form of this.prePassForms(rootNode)) {
      if (form.type !== "type_alias" && form.type !== "opaque" && form.type !== "nominal") continue
      // ER-D51's control population. The name is the `type_name` child's atom —
      // the SAME extraction `processTypeDeclaration` publishes from, so the
      // claim-side and control-side lists cannot disagree about what this file
      // declares. A file that declares `string/0` or `term/0` has its own
      // declaration and the builtin claim is refused for it.
      const tName = this.getChildByType(form, "type_name")
      const tAtom = tName ? this.getChildByType(tName, "atom") : this.getChildByType(form, "atom")
      if (tAtom?.text) ctx.declaredTypes.add(tAtom.text)
    }

    for (const top of this.prePassForms(rootNode)) {
      if (top.type !== "module_attribute") continue
      const atom = this.getChildByType(top, "atom")
      if (atom?.text) {
        ctx.moduleName = atom.text
        break
      }
      // `-module(?FILE_SUITE).` parses as a module_attribute whose only named
      // child is a macro_call_expr, and the macro's NAME is a `var` (macros are
      // `?Name`, not atoms). Both shapes are accepted: macro_call_expr is what
      // the grammar produces here, macro_expr is the object-like form.
      const expanded = this.expandModuleNameMacro(top, ctx)
      if (expanded) {
        ctx.moduleName = expanded
        break
      }
    }
    // `prePassForms` is an O(forms) walk. Calling it in the loop CONDITION and
    // again in the loop BODY made the pre-pass O(forms^2) on every file — the
    // quadratic term the performance review could not attribute through six
    // ablations, because the ablations were ablating semantics rather than
    // looking at how often this function is invoked. One call, one array.
    const forms = this.prePassForms(rootNode)
    const stack: Node[] = []
    for (let i = forms.length - 1; i >= 0; i--) {
      const top = forms[i]
      if (top) stack.push(top)
    }
    while (stack.length > 0) {
      const node = stack.pop()!
      if (!node.isNamed) continue
      const type = node.type
      if (type === "fun_decl") {
        const clauses = this.collectChildrenByType(node, "function_clause")
        const head = this.readClauseHead(clauses[0], ctx.moduleName)
        if (head) {
          ctx.funDecls.set(node.startIndex, {
            name: head.name,
            arity: head.arity,
            clauseCount: clauses.length,
            macroHead: head.macroHead,
            startIndex: node.startIndex,
          })
          const key = this.fnKey(head.name, head.arity)
          ctx.declaredFnKeys.add(key)
          ctx.clauseCountByKey.set(key, (ctx.clauseCountByKey.get(key) ?? 0) + clauses.length)
          if (head.macroHead) ctx.stats.macroHeadDecls++
        }
      } else if (type === "spec") {
        const nameNode = this.getChildByType(node, "atom")
        const sig = this.getChildByType(node, "type_sig")
        if (nameNode?.text && sig) {
          const params = this.namedChildrenTexts(this.getChildByType(sig, "expr_args"))
          ctx.specs.set(this.fnKey(nameNode.text, params.length), {
            params,
            ret: this.typeSigReturnText(sig),
            line: nameNode.startPosition.row + 1,
          })
        }
      } else if (type === "wild_attribute") {
        const attrName = this.attrNameText(node)
        if (attrName === "nifs") this.collectAttributeFaEntries(node, ctx.nifEntries, ctx)
        else if (attrName === "on_load") this.collectAttributeFaEntries(node, ctx.onLoadEntries, ctx)
      } else if (PRE_PASS_DESCEND.has(type)) {
        // `-ifdef … -endif` holds top-level forms of its own, and a grammar
        // ERROR hoists them all into itself.
        for (let i = node.namedChildCount - 1; i >= 0; i--) {
          const c = node.namedChild(i)
          if (c) stack.push(c)
        }
      }
    }
  }

  /**
   * The forms the pre-pass reads: `source_file`'s named children, with any
   * conditional-compilation or grammar-ERROR container's children spliced in
   * (ER-D29). Every DECLARATION lives here — measured over the 4,326-file
   * census — so the pre-pass costs O(declarations) instead of a second walk of
   * all ~4,000 nodes per file.
   */
  private prePassForms(rootNode: Node): Node[] {
    const out: Node[] = []
    const stack: Node[] = []
    for (let i = rootNode.namedChildCount - 1; i >= 0; i--) {
      const c = rootNode.namedChild(i)
      if (c) stack.push(c)
    }
    while (stack.length > 0) {
      const n = stack.pop()!
      if (!n.isNamed) continue
      if (PRE_PASS_DESCEND.has(n.type)) {
        for (let i = n.namedChildCount - 1; i >= 0; i--) {
          const c = n.namedChild(i)
          if (c) stack.push(c)
        }
        continue
      }
      out.push(n)
    }
    return out
  }

  private fnKey(name: string, arity: number): string {
    return `${name}/${arity}`
  }

  /**
   * ER-D1 (RE-DECIDED 2026-11-29, by measurement — see
   * validation/m14/verification/ERLANG-STATE.md §ER-D1): a remote call's target spells the
   * callee ARITY-EXACTLY as `<module>:<name>/<arity>`.
   *
   * ## What was measured, and why the old spelling lost
   *
   * The old rule was "the target KEEPS `module:function`" and "no symbol carries a
   * `qualifiedName` alias" — a ruling recorded so nobody would fix it. The cause census priced
   * the consequence: **231,623 `calls` edges (87% of the lane's whole 265,730-row residual)
   * could not bind to anything**, because production's strategy 1 joins
   * `target_external = qualified_name` (`parallel-indexer.ts:6407`) over a table built
   * `GROUP BY qualified_name` (`:6396`), and the gate indexes a qualified key only when it
   * DIFFERS from the name (`incoming-gate.ts:1611`). With no alias published, a colon-spelled
   * target named nothing by construction.
   *
   * The half of ER-D1 that SURVIVES is the COMPOSITION half: the module qualifier stays on the
   * edge. Flattening `lists:map` to a bare `map` would conflate every module's `map/2`, and
   * nothing measured here supports that.
   *
   * The half that is OVERTURNED is the ARITY-LOSING half, and the number that decides it is
   * arity, exactly as the ruling's own counter-argument predicted:
   *
   *   Q-A  `module:name`          resolves 101,554 and AMBIGUATES 119,624  — net NEGATIVE, rejected
   *   Q-B  `module:name/arity`    resolves 221,181 of 231,702  (95.46%), ambiguates 0 BY CONSTRUCTION
   *
   * **15,039 qualified spellings in this corpus are declared at MORE THAN ONE arity**
   * (`elixir_tokenizer:tokenize` at {1,3,4,5}, `elixir_utils:get_line` at {1,2}, …). Erlang
   * identity is `(name, arity)` (ER-D2), so a spelling without the arity collapses two or more
   * DISTINCT functions into one key — which is why Q-A creates more ambiguity than it removes.
   *
   * ## Why the arity comes from `metadata.callArity` and is not recomputed
   *
   * The edge already carries it. Computing it a second time here would be a second counter for
   * one fact, and the two would eventually disagree — the lane has already paid for that shape
   * (ER-D45: the gate read the bare name while the edge recorded the arity).
   *
   * ## The `/` is load-bearing and it collides with exactly ONE mechanism
   *
   * Three slices of the arbiter split on `/`: the `sourcePathClaim` (which THIS lane never sets
   * — `grep sourcePathClaim src/ast/real-erlang-analyzer.ts` is empty), `namespaceSlash` (only
   * for a lane that opts in), and the CLAIM-CARRYING audit lines (`incoming-rule.ts:1389`,
   * `:1880`), which DESCRIBE a target rather than classify it and move no count. So the shape
   * collides with no count, and the re-run census is what proves that rather than this comment.
   */
  private qualifiedCallTarget(moduleColonName: string, arity: number): string {
    return `${moduleColonName}/${arity}`
  }

  /**
   * ER-D31 + Q2: a qualified TYPE target spells `<module>:<name>/<arity>`.
   *
   * The arity is the application's argument count at the SITE, read through the same `countArgs`
   * the call path uses, so a type's identity and a function's identity are counted by ONE counter
   * (ER-D2). A parameterised type is `-type dict(K, V)`; its application is `dict(atom(), term())`;
   * `countArgs` returns 2 for both, which is why the two ends can be compared at all.
   */
  private qualifiedTypeTarget(moduleColonName: string, callNode: Node): string {
    return `${moduleColonName}/${this.countArgs(this.getChildByType(callNode, "expr_args"))}`
  }

  /**
   * D-2 (2026-11-29, found in the final review pass): a REMOTE record `#mod:rec{}`.
   *
   * The pinned grammar has no production for it. `#mod:rec{x = 1}` parses as a `record_expr`
   * whose first named child is `record_name "#mod"` followed by an `ERROR ":rec"` — so reading
   * the `record_name`'s atom (what `processRecordExpr` did) names **the MODULE** and publishes
   * `instantiates -> mod`, a claim that the module is the instantiated type while the record's
   * own name never reaches the graph. Measured on `-record(item,{id,name})` +
   * `make() -> #other:item{id = 1}`: `instantiates -> other` and the declaration becomes a bare
   * `contains`. That is a fabrication in the strict sense — an edge whose target names something
   * the edge does not claim.
   *
   * Corpus reach: 117 occurrences in 11 files, effectively all of
   * `otp/erts/emulator/test/native_record_SUITE.erl` (OTP 28's remote-record feature test). Small,
   * but it is the kind of small that is entirely wrong rather than partly right.
   *
   * THE SPELLING IS `<module>:<record>`, ARITY-FREE, and the reason is the identity of the thing:
   * a record is a named tuple, not an applied declaration — unlike a type (`dict(K,V)`) and unlike
   * a function (`map/2`), it has NO arity to carry. So the qualified record spelling takes the
   * qualifier and stops, which is exactly the shape ER-D31 gives a qualified type whose
   * application carries no arguments.
   *
   * Returns undefined for a LOCAL record, so `#rec{}` keeps its bare-name target and the fixtures
   * that pin it are untouched.
   */
  private remoteRecordName(node: Node): { module: string; record: string } | undefined {
    const first = this.getChildByType(node, "record_name")
    if (!first?.text?.startsWith("#")) return undefined
    // The qualifier and the name are SPLIT across two siblings by the grammar error recovery:
    // `record_name "#mod"` then `ERROR ":rec"`. Read the ERROR sibling's text rather than
    // re-parsing the parent's whole text, so a field list can never leak into the name.
    for (let i = 0; i < node.namedChildCount; i++) {
      const sib = node.namedChild(i)
      if (!sib || sib.type !== "ERROR") continue
      const raw = sib.text ?? ""
      if (!raw.startsWith(":")) continue
      const rec = raw.slice(1).trim()
      if (!this.isErlangAtomName(rec)) continue
      return { module: first.text.slice(1), record: rec }
    }
    return undefined
  }

  /** The module a qualified spelling may name, or undefined when the file declares none (ER-D32). */
  private qualifiedModuleOf(ctx: ErlangContext): string | undefined {
    return ctx.moduleName && ctx.moduleName.length > 0 ? ctx.moduleName : undefined
  }

  /**
   * The inverse of `fnKey`, for the two places that must go back from a collected
   * "name/arity" entry to a symbol. Erlang function names cannot contain `/`, so
   * the LAST slash is the separator and a name like `mod/1` never appears here.
   */
  private splitFnKey(key: string): [string, string] {
    const i = key.lastIndexOf("/")
    return i === -1 ? [key, ""] : [key.slice(0, i), key.slice(i + 1)]
  }

  /**
   * A clause head's declared name and arity.
   *
   * ER-D25: the name is normally the head's `atom`, but a MACRO-headed
   * definition carries a `macro_call_expr` instead, and the real function name
   * only exists AFTER the preprocessor expands it. Measured over the whole
   * corpus, every one of the 79 such clauses is `?MODULE() -> …` — the OTP test
   * suite idiom — and `?MODULE` is a PREDEFINED macro whose value is this file's
   * module atom, so the expansion is exact: the function is `<module>/<arity>`.
   * That is the OTP `yes_2.erl` / `stacktrace.erl` shape, and resolving it
   * recovers 79 function definitions that previously produced NO symbol at all
   * (the "unreadable clause name" the pre-ER3 oracle had to mirror).
   *
   * Any OTHER macro head is refused on purpose. `-define(DOUBLE(X), helper(X))`
   * plus `?DOUBLE(X) -> X` declares `helper/1`, not `DOUBLE/1`: naming the macro
   * would FABRICATE a function that does not exist, and the analyzer does not
   * expand macros. The clause's body is then attributed to the module, and the
   * parse is reported by the error channel.
   */
  private readClauseHead(
    clause: Node | undefined,
    moduleName: string | undefined,
  ): { name: string; arity: number; macroHead: boolean } | undefined {
    if (!clause) return undefined
    const arity = this.countArgs(this.getChildByType(clause, "expr_args"))
    const direct = this.getChildByType(clause, "atom") ?? this.getChildByType(clause, "var")
    if (direct?.text) return { name: direct.text, arity, macroHead: false }
    const macro = this.getChildByType(clause, "macro_call_expr")
    const macroName = macro ? (this.getChildByType(macro, "var") ?? this.getChildByType(macro, "atom"))?.text : undefined
    if (macroName === "MODULE" && moduleName) return { name: moduleName, arity, macroHead: true }
    return undefined
  }

  /**
   * A parameter list's arity: the named children of `expr_args`, comments
   * excluded. ONE counter serves a clause head, a call site and a `fa`, so
   * `f/1` and `f/2` can never be confused anywhere in this analyzer (ER-D2).
   */
  private countArgs(args: Node | undefined): number {
    if (!args) return 0
    let n = 0
    for (let i = 0; i < args.namedChildCount; i++) {
      const c = args.namedChild(i)
      if (c && c.type !== "comment") n++
    }
    return n
  }

  private namedChildrenTexts(args: Node | undefined): string[] {
    if (!args) return []
    const out: string[] = []
    for (let i = 0; i < args.namedChildCount; i++) {
      const c = args.namedChild(i)
      if (c && c.type !== "comment") out.push(c.text)
    }
    return out
  }

  /** The text after a type signature's `->`, or undefined when it has none. */
  private typeSigReturnText(sig: Node): string | undefined {
    for (let i = 0; i < sig.childCount; i++) {
      const c = sig.child(i)
      if (c?.type !== "->") continue
      const t = sig.text.slice(c.endIndex - sig.startIndex).trim()
      return t.length > 0 ? t : undefined
    }
    return undefined
  }

  // ==========================================================================
  // Module-level declarations
  // ==========================================================================
  /**
   * The module name a `-module(?MACRO)` attribute expands to, or undefined when
   * it cannot be known without running the preprocessor.
   *
   * ER-D34. Common Test suites name themselves through a macro by convention, so
   * this is not exotic: otp/lib/kernel/test/file_SUITE.erl writes
   * `-module(?FILE_SUITE).` and is the only such file in the 4,326-file corpus
   * — rare, but the failure was silent and total. The attribute parsed as a
   * module_attribute with a macro_call_expr child, and a reader that required an
   * `atom` emitted no module symbol at all, so the file fell back to being owned
   * by its path: wrong owner on every edge, no module in the store, exports
   * unmatched.
   */
  private expandModuleNameMacro(attr: Node, ctx: ErlangContext): string | undefined {
    const macro =
      this.getChildByType(attr, "macro_call_expr") ?? this.getChildByType(attr, "macro_expr")
    if (!macro) return undefined
    const nameNode = this.getChildByType(macro, "var") ?? this.getChildByType(macro, "atom")
    if (!nameNode?.text) return undefined
    return ctx.macroAtoms.get(nameNode.text)
  }

  private processModuleAttribute(node: Node, ctx: ErlangContext, filePath: string) {
    if (ctx.moduleSymbol) return
    let nameNode = this.getChildByType(node, "atom")
    let moduleNameOverride: string | undefined
    if (!nameNode?.text) {
      // ER-D34: `-module(?FILE_SUITE).` — the name arrives through a macro. A
      // macro use is a macro use wherever it appears, so the reference is
      // emitted as well as the resolved name; dropping it would lose the fact
      // that this module's identity is a build-time decision.
      const macro =
        this.getChildByType(node, "macro_call_expr") ?? this.getChildByType(node, "macro_expr")
      const macroName = macro
        ? (this.getChildByType(macro, "var") ?? this.getChildByType(macro, "atom"))
        : undefined
      const expanded = this.expandModuleNameMacro(node, ctx)
      if (!macroName?.text) return
      // The macro use is recorded either way, because it happened either way.
      // When the body is a bare atom the source is the RESOLVED module; when it
      // is not expandable without the preprocessor the module name is unknown,
      // so the edge is sourced to the file — the same file-path owner ER-D32
      // gives a module-less file — and tagged so a consumer can tell an
      // unresolved module name from a resolved one. Dropping the unresolved case
      // silently loses the fact that this file's identity is macro-driven.
      const source = expanded ?? this.ownerNameOf(ctx) ?? node.text
      this.pushRel(
        ctx,
        source,
        macroName.text,
        ASTEngine.RelationshipType.References,
        0.9,
        {
          erlangSpecific: true,
          context: "macro use",
          isModuleNameMacro: true,
          moduleNameResolved: !!expanded,
        },
        macroName.startPosition.row + 1,
      )
      // No module symbol is minted from an unresolvable name: the honest
      // representation of "the module name needs a preprocessor" is no module
      // symbol, not a synthesised one.
      if (!expanded) return
      // The symbol is named by what the macro EXPANDS TO. Naming it
      // `FILE_SUITE` would put a macro name in the module slot, and every
      // consumer of a module symbol — exports, imports, cross-module calls —
      // would then look for a module that no compile can ever produce. The
      // macro's own line is kept so `contains`/reference lines stay on the
      // name-bearing node (ER-D33).
      moduleNameOverride = expanded
      nameNode = macroName
    }
    const moduleName = moduleNameOverride ?? nameNode.text
    const symbol: ASTEngine.UniversalSymbol = {
      name: moduleName,
      kind: ASTEngine.SymbolKind.Module,
      range: this.nodeToRange(node),
      metadata: {
        nodeType: "module_attribute",
        line: nameNode.startPosition.row + 1,
        ...(moduleNameOverride
          ? { nameFromMacro: nameNode.text, expandsTo: moduleNameOverride }
          : {}),
      },
    }
    ctx.moduleSymbol = symbol
    ctx.symbols.push(symbol)
    ctx.moduleName = moduleName
    ctx.declStack.push({ source: moduleName, kind: "module" })
    void filePath
  }

  private processBehaviourAttribute(node: Node, ctx: ErlangContext, filePath: string) {
    const beNode = this.getChildByType(node, "atom")
    if (!beNode?.text) return
    // ER-D6: a behaviour is a cross-module contract — the Implements edge only,
    // never a standalone symbol (there is no interface declaration to own).
    //
    // ER-D53: A KNOWN OTP BEHAVIOUR IS EXTERNAL BY CONSTRUCTION, and it must say so ON THE EDGE.
    //
    // MEASURED on the erlang store: 82 `implements` rows, of which 61 already carried a
    // `bindingPolicy` and 21 did not — the SAME construct with the claim on some rows and not others.
    // The cause is ordering inside this function: the edge is pushed BEFORE `OTP_BEHAVIOURS` is
    // consulted, so the knowledge that `gen_server` is an OTP behaviour was used to set a pattern flag
    // and never reached the row. A behaviour callback target (`gen_server`, `gen_statem`,
    // `supervisor`, `application`, `gen_event`) names an OTP module the corpus does not declare, so it
    // can never bind; a project-side behaviour (`-behaviour(my_own)` is legal) is NOT in the set and
    // stays unclaimed, which is the control.
    const isOtpBehaviour = OTP_BEHAVIOURS.has(beNode.text)
    this.pushRel(
      ctx,
      ctx.moduleName ?? filePath,
      beNode.text,
      ASTEngine.RelationshipType.Implements,
      1.0,
      {
        erlangSpecific: true,
        behaviour: beNode.text,
        context: "OTP behaviour callback implementation",
        ...(isOtpBehaviour
          ? { isExternalTarget: true, externalReason: "erlang-otp-behaviour", otpBehaviour: beNode.text }
          : {}),
      },
      beNode.startPosition.row + 1,
    )
    if (OTP_BEHAVIOURS.has(beNode.text)) {
      ctx.patterns["Actor Model (OTP)"] = true
      ctx.patterns["OTP Behaviours"] = true
    }
  }

  /** `-export` / `-export_type`: a list of `fa` nodes. */
  private processFaListAttribute(
    node: Node,
    ctx: ErlangContext,
    filePath: string,
    kind: ASTEngine.SymbolKind,
  ) {
    const owner = ctx.moduleName ?? filePath
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child?.type !== "fa") continue
      const fa = this.readFa(child, ctx.moduleName)
      if (!fa) continue
      ctx.exports.push({
        name: fa.name,
        arity: fa.arity,
        file: filePath,
        line: fa.line,
        kind,
        ...(kind === ASTEngine.SymbolKind.Type ? { metadata: { isTypeExport: true } } : {}),
      })
      // ER-D40: the export declaration is a public-surface fact of its own, and it
      // was carried only as ExportInfo on the side. `-export([f/1])` says "this is
      // the interface"; `contains` says "this is a member" — different statements,
      // and the store has a label for the first (`exports`) that 16 analyzers emit
      // and this one did not, so the type was stored and compared against nothing.
      //
      // The line is the `fa`'s own line, not the attribute's: M60 #278 requires the
      // name-bearing node, and the name is the `fa` inside the list.
      //
      // No declared-symbol guard, deliberately: `-export([f/1])` is true of the
      // module's interface whether or not `f/1` is defined here (a parse transform
      // or an included file can supply it), and the oracle derives the same set
      // from the same declaration, so the two sides agree without either one
      // having to guess.
      this.pushRel(
        ctx,
        owner,
        fa.name,
        ASTEngine.RelationshipType.Exports,
        1.0,
        {
          erlangSpecific: true,
          arity: fa.arity,
          exportForm: kind === ASTEngine.SymbolKind.Type ? "export_type" : "export",
          isTypeExport: kind === ASTEngine.SymbolKind.Type,
        },
        fa.line,
      )
    }
  }

  private processImportAttribute(node: Node, ctx: ErlangContext, filePath: string) {
    const modNode = this.getChildByType(node, "atom")
    if (!modNode?.text) return
    const funcs: string[] = []
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child?.type !== "fa") continue
      const fa = this.readFa(child, ctx.moduleName)
      if (fa) funcs.push(fa.name)
    }
    ctx.imports.push({
      module: modNode.text,
      path: modNode.text,
      importType: "named",
      // ER-D20: `-import(lists, …)` names an OTP module, which by construction
      // cannot be declared in this file — M60/#910's `is_external` contract,
      // which the file-dependency engine reads to keep system dependencies out
      // of internal resolution. The old code wrote no classification at all.
      isExternal: true,
      importedNames: funcs,
      items: funcs,
      file: filePath,
      line: modNode.startPosition.row + 1,
      isNif: false,
    })
    // ER-D41: `imports` was the one label the module-dependency pass reads
    // (`brain_import` rows, dependencies.ts:27-28, where `resolved_symbol_id` is
    // routinely null and only the specifier + `is_external` flag matter). Erlang
    // emitted only `references` for `-import`, so an Erlang `-import(lists, [map/2])`
    // was invisible to the pass that exists to report it — 19 analyzers emit `imports`,
    // and this one stored the fact under a label nothing was reading.
    //
    // Both labels stay: `imports` is the dependency, `references` is the mention.
    // Line is the module atom's own line — M60 #278's name-bearing node.
    this.pushRel(
      ctx,
      ctx.moduleName ?? filePath,
      modNode.text,
      ASTEngine.RelationshipType.Imports,
      1.0,
      { erlangSpecific: true, isModuleImport: true, importedFunctions: funcs, isExternal: true },
      modNode.startPosition.row + 1,
    )
    this.pushRel(
      ctx,
      ctx.moduleName ?? filePath,
      modNode.text,
      ASTEngine.RelationshipType.References,
      1.0,
      { erlangSpecific: true, isModuleImport: true, importedFunctions: funcs },
      modNode.startPosition.row + 1,
    )
  }

  /**
   * `-optional_callbacks([f/2, …])` names callbacks a behaviour MAY omit. It
   * declares nothing, so no symbol and no edge; the names are recorded on the
   * module symbol, which is the only place they are true.
   */
  private processOptionalCallbacksAttribute(node: Node, ctx: ErlangContext) {
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child?.type !== "fa") continue
      const fa = this.readFa(child, ctx.moduleName)
      if (fa) ctx.optionalCallbacks.push(this.fnKey(fa.name, fa.arity))
    }
  }

  // ==========================================================================
  // Preprocessor
  // ==========================================================================
  /**
   * `-include("x.hrl")` / `-include_lib("kernel/include/x.hrl")`.
   *
   * ER-D46 (2026-10-23): THE LABEL IS `part_of`, NOT `references`. An include is
   * FILE INCLUSION: the header is textually spliced into THIS module's single
   * compilation scope, it cannot be compiled as a unit of its own, and it
   * imports nothing — which is the vocabulary's `part_of` contract
   * (`src/ast/types.ts:PartOf`: "a library unit INCLUDES a part file … one
   * compilation unit"), the same construct php's include/require and fsharp's
   * `#load` were relabelled to. `references` said the path was MENTIONED; it
   * cannot say the file became part of this unit.
   *
   * DIRECTION AND ROLE follow the directive's own: source = the file carrying
   * the directive (its module symbol, else its path — ER-D32); target = the
   * path as written. `metadata.partRole:"library"` because THIS file is the
   * including library and names the part. `isExternal` keeps ER-D20's
   * classification: `-include_lib` resolves through the code path (a system
   * header), `-include` is this project's.
   *
   * NOT `imports`: `-import(Mod, [f/a])` stays imports + references (ER-D41) —
   * a name import creates binding scope, an include splices text. The two
   * constructs were distinguished by the fixture `imports-and-try` before this
   * change and are pinned apart by the `extended-part-of` fixture after it.
   *
   * THE TIER FOLLOWS THE CONSTRUCT, as php's `part_of` relabel did: a file
   * inclusion directive is `import_based`, confidence 1.0 (the directive IS the
   * syntax) — not the old row's 0.9/`reference_qualified`, which was the
   * mention reading the relabel exists to replace.
   *
   * M59 (#825): the line belongs to the NAME-BEARING node — the path STRING,
   * never the `-include` keyword. The fixture erlang/callsite-lines-825 splits
   * the attribute across three lines precisely to pin that difference.
   */
  private processInclude(node: Node, ctx: ErlangContext, isPlain: boolean, filePath: string) {
    const fNode = this.getChildByType(node, "string")
    if (!fNode) return
    const includePath = this.stripQuotes(fNode.text)
    const line = fNode.startPosition.row + 1
    ctx.imports.push({
      module: includePath,
      path: includePath,
      importType: isPlain ? "include" : "include_lib",
      // ER-D20: `-include_lib("kernel/include/…")` resolves through the code
      // path — a system dependency. `-include("local.hrl")` is this project's.
      isExternal: !isPlain,
      file: includePath,
      line,
      isNif: false,
    })
    this.pushRel(
      ctx,
      ctx.moduleName ?? filePath,
      includePath,
      ASTEngine.RelationshipType.PartOf,
      1.0,
      {
        erlangSpecific: true,
        // THE MANDATORY ROLE FIELD (part_of's contract): this file carries the
        // directive and names the part, so it is the library side of the pair.
        partRole: "library",
        isInclude: isPlain,
        isLibInclude: !isPlain,
        // A PATH TARGET, not a symbol: the include names a file. Consumers that
        // resolve names must not read it as one, and the declaration's
        // resolution caveat relies on this marker.
        isFileInclusion: true,
        // The tier follows the construct (ER-D46) — see the doc block above.
        evidenceClass: "import_based",
      },
      line,
    )
  }

  private processDefine(node: Node, ctx: ErlangContext) {
    const lhs = this.getChildByType(node, "macro_lhs")
    if (!lhs) return
    // A macro's NAME is the `var`; `var_args` holds its parameters.
    //
    // ER-D39: the kind splits on exactly the line the C analyzer already draws
    // (real-c-analyzer.ts:3989 — `isFunctionLikeMacro ? Macro : Constant`).
    // A function-like macro takes parameters, so it is not a value and the store's
    // LSP identity list already names `macro` (lsp/identity.ts:77) as a distinct
    // kind from `constant`; an object-like `-define(N, 3)` genuinely is a
    // compile-time constant and stays `Constant`. Publishing both as `constant`
    // claimed every `-define` was a value, and `macro` — one of the 25 kinds in the
    // store's enum — was emitted by no Erlang symbol at all.
    //
    // Erlang macros are still not FUNCTIONS: no call edge can resolve to one, and
    // `isFunctionLike` keeps recording that the body is a macro unit of code.
    const nameNode = this.getChildByType(lhs, "var") ?? this.getChildByType(lhs, "atom")
    if (!nameNode?.text) return
    const params = this.getChildByType(lhs, "var_args")
    const isFunctionLike = params !== undefined
    ctx.symbols.push({
      name: nameNode.text,
      kind: isFunctionLike ? ASTEngine.SymbolKind.Macro : ASTEngine.SymbolKind.Constant,
      range: this.nodeToRange(node),
      ownerName: this.ownerNameOf(ctx),
      ownerKind: ASTEngine.SymbolKind.Module,
      metadata: {
        nodeType: "macro_definition",
        isMacro: true,
        isFunctionLike,
        isFunctionLikeMacro: isFunctionLike,
        parameterCount: this.countArgs(params),
        line: nameNode.startPosition.row + 1,
      },
    })
    // ER-D12: an edge inside this declaration belongs to the MACRO, not to the
    // module — the macro body is its own unit of code.
    ctx.declStack.push({ source: nameNode.text, kind: "macro" })
  }

  // ==========================================================================
  // Types
  // ==========================================================================
  private processTypeDeclaration(node: Node, ctx: ErlangContext, type: string, filePath: string) {
    const typeNameNode = this.getChildByType(node, "type_name")
    const nameNode = typeNameNode ? this.getChildByType(typeNameNode, "atom") : this.getChildByType(node, "atom")
    const typeName = nameNode?.text ?? (typeNameNode ? this.stripFirstParen(typeNameNode.text) : undefined)
    if (!typeName) return
    const params = typeNameNode ? this.getChildByType(typeNameNode, "var_args") : undefined
    ctx.symbols.push({
      name: typeName,
      kind: ASTEngine.SymbolKind.Type,
      range: this.nodeToRange(node),
      ownerName: this.ownerNameOf(ctx),
      ownerKind: ASTEngine.SymbolKind.Module,
      metadata: {
        nodeType: type,
        isOpaque: type === "opaque",
        isNominal: type === "nominal",
        arity: this.countArgs(params),
        line: (nameNode ?? typeNameNode ?? node).startPosition.row + 1,
        // Q2 (2026-11-29): the DECLARATION side of the arity-exact qualified TYPE spelling,
        // the same contract `makeFunctionSymbol` publishes for functions and for the same
        // reason: production's strategy 1 joins `target_external = qualified_name`, so a
        // target spelled `mod:type/2` must meet a declaration spelled identically or the
        // reference names nothing and the wall merely moves. Rides `metadata.fqn`, which
        // `pool-worker.ts:1694` already normalises into `qualifiedName` and
        // `incoming-gate.ts:1604` already reads.
        ...(this.qualifiedModuleOf(ctx)
          ? { fqn: `${this.qualifiedModuleOf(ctx)}:${typeName}/${this.countArgs(params)}` }
          : {}),
      },
    })
    // Every type name in the BODY belongs to this type, and the body is a type
    // context (pushed by the caller), so its `call`/`atom` nodes are read as
    // type references here and skipped by processCall.
    ctx.declStack.push({ source: typeName, kind: "type" })
    this.processTypeReferences(node, typeNameNode, typeName, ctx)
  }

  /**
   * ER-G3: a behaviour's callback contract is a Method owned by the module.
   * The arity is the type signature's parameter count. A behaviour that also
   * DEFINES its callback (`-callback init/1` plus `init/1 -> …`) yields ONE
   * symbol: both declare the same (name, arity) identity.
   */
  private processCallback(node: Node, ctx: ErlangContext, filePath: string) {
    const nameNode = this.getChildByType(node, "atom")
    if (!nameNode?.text) return
    const sig = this.getChildByType(node, "type_sig")
    const key = this.fnKey(nameNode.text, this.countArgs(sig ? this.getChildByType(sig, "expr_args") : undefined))
    const existing = ctx.functionSymbolByKey.get(key)
    if (existing) {
      existing.metadata = {
        ...(existing.metadata ?? {}),
        isCallback: true,
        callbackLine: nameNode.startPosition.row + 1,
      }
    } else {
      const symbol: ASTEngine.UniversalSymbol = {
        name: nameNode.text,
        kind: ASTEngine.SymbolKind.Method,
        range: this.nodeToRange(node),
        ownerName: this.ownerNameOf(ctx),
        ownerKind: ASTEngine.SymbolKind.Module,
        metadata: {
          nodeType: "callback",
          isCallback: true,
          arity: this.countArgs(sig ? this.getChildByType(sig, "expr_args") : undefined),
          line: nameNode.startPosition.row + 1,
        },
      }
      ctx.functionSymbolByKey.set(key, symbol)
      ctx.symbols.push(symbol)
    }
    // ER-D27: a callback's SIGNATURE is the behaviour's contract, and it names
    // types: `-callback init_per_suite(Config :: ct_config()) -> …` makes
    // `init_per_suite -> ct_config` a real edge. Without it the behaviour
    // interface — the most valuable type graph in an OTP codebase — was
    // invisible: the corpus census measured 65 such edges dropped in 60 files.
    // The declaration's own name atom is the skip span, so a callback never
    // references itself.
    this.processTypeReferences(node, nameNode, nameNode.text, ctx)
    ctx.declStack.push({ source: nameNode.text, kind: "callback" })
  }

  private processSpecTypes(node: Node, ctx: ErlangContext) {
    const nameNode = this.getChildByType(node, "atom")
    if (!nameNode?.text) return
    this.processTypeReferences(node, nameNode, nameNode.text, ctx)
    // `-spec new() -> #rec{}.` is a dependency of NEW, not of the module: the
    // record reference inside a spec was landing on the module (21 unexplained
    // edges in the 60-file census, all of this shape).
    ctx.declStack.push({ source: nameNode.text, kind: "spec" })
  }

  /**
   * A record is the struct analog: one Struct symbol owned by the module, one
   * Property per field owned by the record. Field DEFAULTS are EVALUATIONS and
   * field TYPES are TYPE references, both attributed to the RECORD (ER-D12) —
   * `-record(state, {t = erlang:make_ref()})` calls a function from the record's
   * own declaration, and `-record(r, {f :: pid()})` names a type from it.
   */
  private processRecordDecl(node: Node, ctx: ErlangContext, filePath: string) {
    const nameNode = this.getChildByType(node, "atom")
    if (!nameNode?.text) return
    const recordName = nameNode.text
    // ER-D12: the record is the attribution frame for its OWN fields, so the
    // frame is pushed BEFORE the field loop — a field's type or default
    // (`-record(r, {f :: #other{}})`) belongs to `r`, not to the module.
    ctx.declStack.push({ source: recordName, kind: "record" })
    const fields: string[] = []
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child?.type !== "record_field") continue
      const fieldName = this.getChildByType(child, "atom")
      if (!fieldName?.text) continue
      fields.push(fieldName.text)
      const fieldType = this.getChildByType(child, "field_type")
      const defaultExpr = this.getChildByType(child, "field_expr")
      ctx.symbols.push({
        name: fieldName.text,
        kind: ASTEngine.SymbolKind.Property,
        range: this.nodeToRange(child),
        ownerName: recordName,
        ownerKind: ASTEngine.SymbolKind.Struct,
        metadata: {
          nodeType: "record_field",
          isRecordField: true,
          line: fieldName.startPosition.row + 1,
          ...(defaultExpr ? { defaultValue: defaultExpr.text } : {}),
          ...(fieldType ? { fieldType: fieldType.text } : {}),
        },
      })
      if (fieldType) this.processTypeReferences(fieldType, undefined, recordName, ctx)
    }
    ctx.symbols.push({
      name: recordName,
      kind: ASTEngine.SymbolKind.Struct,
      range: this.nodeToRange(node),
      ownerName: this.ownerNameOf(ctx),
      ownerKind: ASTEngine.SymbolKind.Module,
      metadata: {
        nodeType: "record_decl",
        fields,
        line: nameNode.startPosition.row + 1,
        // D-2's DECLARATION side, and it was missing when the reference side shipped.
        //
        // D-2 changed a remote record reference to spell `<module>:<record>`
        // (`#other:item{}` -> `instantiates -> other:item`), because naming the bare module was
        // a fabrication. But the record DECLARATION published no qualified spelling at all, so
        // the new target named a string nothing answers -- the wall simply moved from "names the
        // module" to "names nothing". This is the SAME failure D-3 caught one commit earlier, at
        // the same half of the same contract, which is why the check is now written down:
        // A SPELLING CHANGE IS A CONTRACT CHANGE -- every producer on BOTH sides must be found.
        //
        // ARITY-FREE, and here the reason is the identity rather than the syntax: a record is a
        // named tuple with no arity, so it cannot carry one. That is also why this is the one
        // qualified spelling in the lane without a `/N`.
        ...(this.qualifiedModuleOf(ctx)
          ? { fqn: `${this.qualifiedModuleOf(ctx)}:${recordName}` }
          : {}),
      },
    })
  }

  // ==========================================================================
  // Functions
  // ==========================================================================
  private enterFunDecl(node: Node, ctx: ErlangContext, filePath: string) {
    const info = ctx.funDecls.get(node.startIndex)
    if (!info) {
      // ER-D25: a macro-headed clause whose name cannot be resolved without
      // expansion. No symbol is minted — inventing one would fabricate a
      // function that does not exist — and the body is attributed to the module
      // rather than leaking onto the PREVIOUS function's frame.
      ctx.declStack.push({ source: ctx.moduleName ?? filePath, kind: "module" })
      return
    }
    const name = info.name
    const arity = info.arity
    const key = this.fnKey(name, arity)
    const clause = this.collectChildrenByType(node, "function_clause")[0]
    // ER-D26: the pinned grammar gives EVERY clause its own `fun_decl`, joined by
    // a trailing `;` (measured: 18,444 fun_decls for 18,409 function_clauses
    // across the corpus, and `;` is a child of fun_decl 7,059 times). Erlang
    // semantics are one function per (name, arity), so the symbol is created ONCE
    // per identity and every later clause of that identity folds into it — the
    // range grows, `clauseCount` accumulates, and the branch counts sum. Reading
    // one symbol per fun_decl is what made `handle_req/2` two rows with
    // `clauseCount` permanently 1.
    let symbol = ctx.functionSymbolByKey.get(key)
    if (symbol) {
      // ER-D44 (measured 2026-10-04): the RANGE ends on the `fun_decl`, not on its
      // `function_clause`. The two nodes differ by exactly the clause-terminating `.`:
      // for `pick(X) -> X.` the grammar gives `fun_decl` [85,98) and `function_clause`
      // [85,97), so extending to the clause dropped the final character of every
      // function in the corpus. `source.slice(startIndex, endIndex)` therefore returned
      // `pick(0) -> zero;\npick(X) -> X` — the text a consumer reads back for the symbol —
      // with the `.` missing, and the lane's own `script/m14/verify-erlang-identity.ts`
      // asserted the correct string and failed. The START is identical on both nodes
      // (measured on every shape in the corpus: the clause opens where the fun_decl
      // opens), so this changes the end and nothing else. It also makes the range
      // correct for a `fun_decl` that holds SEVERAL `;`-joined clauses, where the first
      // clause's end is nowhere near the declaration's.
      this.extendRange(symbol, node)
      // ER-D30: when a module both DECLARES a callback and DEFINES it — a
      // behaviour with a default implementation, the `tftp_logger` shape — the
      // DEFINITION decides the kind. The pre-ER3 order dependence was real: the
      // `-callback` line comes first, so the symbol stayed a Method and the
      // function's own parameters/complexity were never attached. `isCallback`
      // stays: the contract is true whether or not this file implements it.
      if (symbol.kind === ASTEngine.SymbolKind.Method && (symbol.metadata as any)?.isCallback) {
        symbol.kind = ASTEngine.SymbolKind.Function
        // `metadata.line` is the symbol's OWN name line (ER-D30/M59), and after
        // the merge the symbol IS the definition — so the line follows it, while
        // the contract's line stays in callbackLine. Leaving `line` on the
        // `-callback` would make `contains` point at a declaration that is not
        // this symbol.
        symbol.metadata = {
          ...(symbol.metadata ?? {}),
          definedHere: true,
          ...(clause
            ? { definitionLine: clause.startPosition.row + 1, line: clause.startPosition.row + 1 }
            : {}),
        }
        // The symbol's LINE is the definition's, not the contract's: the
        // definition is the thing that exists, and the contract's line stays in
        // metadata.callbackLine. The corpus lens showed the `contains` edge
        // still carrying the `-callback` line (tftp_logger: 51 wanted 66).
        if (clause) {
          const r = this.nodeToRange(clause)
          symbol.range.startLine = r.startLine
          symbol.range.startColumn = r.startColumn
          if (symbol.range.startIndex !== undefined && r.startIndex !== undefined) {
            symbol.range.startIndex = r.startIndex
          }
        }
      }
    } else {
      symbol = this.makeFunctionSymbol(ctx, name, arity, clause, node, info, filePath)
      ctx.functionSymbolByKey.set(key, symbol)
      ctx.symbols.push(symbol)
    }
    ctx.currentFun = { name, key, symbol, branches: 0 }
    // Each extra clause of a function is one more branch. The count is the
    // FILE-wide clause tally for this identity, so it holds whether the grammar
    // emits one fun_decl per clause or groups them.
    const extra = (ctx.clauseCountByKey.get(key) ?? 1) - 1
    for (let i = 0; i < extra; i++) this.countBranch(ctx)
    ctx.declStack.push({ source: name, kind: "function" })
  }

  private extendRange(symbol: ASTEngine.UniversalSymbol, node: Node) {
    const r = this.nodeToRange(node)
    symbol.range.endLine = Math.max(symbol.range.endLine, r.endLine)
    symbol.range.endColumn = Math.max(symbol.range.endColumn, r.endColumn)
    if (symbol.range.endIndex !== undefined && r.endIndex !== undefined) {
      symbol.range.endIndex = Math.max(symbol.range.endIndex, r.endIndex)
    }
  }

  /**
   * The name of the macro sitting in a remote-module position, or undefined when
   * the module is a plain atom.
   *
   * ER-D25 vs ER-D35. `?MODULE:f(X)` is the idiomatic self-dispatch and resolves
   * to this file's module. `?ANYTHING_ELSE:f(X)` does not: the macro is an
   * ordinary build-time constant whose value this analyzer does not expand, and
   * treating it as `?MODULE` fabricates a self-call. The distinction is the
   * macro's NAME, and the full-corpus draw is what forced it — otp's
   * `file_SUITE.erl` writes `?FILE_MODULE:read_file_info(Priv)`, and before this
   * check every one of those calls was reported as a call into its own module.
   */
  private remoteMacroModuleName(remoteModule: Node | undefined): string | undefined {
    if (!remoteModule) return undefined
    const macro =
      this.getChildByType(remoteModule, "macro_call_expr") ??
      this.getChildByType(remoteModule, "macro_expr")
    if (!macro) return undefined
    const nameNode = this.getChildByType(macro, "var") ?? this.getChildByType(macro, "atom")
    return nameNode?.text
  }

  private makeFunctionSymbol(
    ctx: ErlangContext,
    name: string,
    arity: number,
    clause: Node | undefined,
    declNode: Node,
    info: FunDeclInfo | undefined,
    filePath: string,
  ): ASTEngine.UniversalSymbol {
    const key = this.fnKey(name, arity)
    const spec = ctx.specs.get(key)
    const params: ASTEngine.Parameter[] = this.namedChildrenOf(
      clause ? this.getChildByType(clause, "expr_args") : undefined,
    ).map((c, i) => ({
      // ER-D21: a clause head is a PATTERN, not a declaration. The binding's
      // name is carried when the pattern is a plain variable; the pattern itself
      // is always carried, because that is what the head really says.
      name: c.type === "var" ? c.text : "",
      pattern: c.text,
      ...(spec?.params[i] ? { type: spec.params[i] } : {}),
    }))
    return {
      name,
      kind: ASTEngine.SymbolKind.Function,
      range: this.nodeToRange(declNode),
      ownerName: this.ownerNameOf(ctx),
      ownerKind: ASTEngine.SymbolKind.Module,
      parameters: params,
      ...(spec?.ret ? { returnType: spec.ret } : {}),
      complexity: 1,
      metadata: {
        nodeType: "function_clause",
        arity,
        clauseCount: ctx.clauseCountByKey.get(key) ?? 1,
        // ER-D1 (re-decided 2026-11-29): the DECLARATION side of the arity-exact qualified
        // spelling. `qualifiedCallTarget` publishes a remote call as
        // `<module>:<name>/<arity>`; production's strategy 1 joins that against
        // `brain_symbol.qualified_name`, so without an identical spelling on this side the
        // new target would name nothing at all and the wall would simply move.
        //
        // It rides `metadata.fqn` rather than a top-level `qualifiedName` field because
        // `pool-worker.ts:1694` already normalises `qualifiedName: s.qualifiedName ||
        // s.metadata?.fqn || …` and the gate reads `metadata.fqn` too
        // (`incoming-gate.ts:1604`) — so the store and the arbiter see the SAME spelling
        // without `UniversalSymbol` in the shared engine.ts needing a new field.
        //
        // ASSIGNED ONLY WHEN THE MODULE IS KNOWN. A module-less include fragment (ER-D32)
        // has no module half, so it gets no alias: a path-shaped fake would be worse than
        // the absent spelling, and `ownerNameOf` would hand it the file path.
        ...(this.qualifiedModuleOf(ctx) ? { fqn: `${this.qualifiedModuleOf(ctx)}:${name}/${arity}` } : {}),
        ...(clause ? { line: clause.startPosition.row + 1 } : {}),
        ...(info?.macroHead ? { isMacroHead: true } : {}),
        ...(spec ? { hasSpec: true, specLine: spec.line } : {}),
      },
    }
  }

  /**
   * ER-D22: `-nifs([f/1])` and `-on_load([g/0])` are ATTRIBUTES about functions,
   * not declarations. The old code minted a second Function symbol per entry —
   * and could not have: `attr_name.text` is `-nifs` (the dash is INSIDE the
   * node), so its `=== "nifs"` test never matched, and the entries are
   * `binary_op_expr` (`f/1`), not the `fa` the branch then looked for. Two
   * independent defects hid the same behaviour. The entries now annotate the
   * declared function, which is the honest surface: a NIF always has an
   * Erlang-visible stub.
   */
  private annotateNativeFunctions(ctx: ErlangContext) {
    // ER-D37: a `-nifs` entry with NO Erlang clause is PUBLISHED, not counted as
    // unresolved. The pre-fix comment here claimed "a NIF always has an
    // Erlang-visible stub"; that is false, and the corpus says so. A NIF is
    // implemented in C and its Erlang name is declared BY the attribute — the
    // compiler accepts `-nifs([n/1])` with no `n/1` clause anywhere in the file.
    // So for those entries the attribute is the ONLY declaration site: dropping
    // them made every call to that NIF dangle, with nothing in the graph saying a
    // function was declared. Measured on the co-agent's `imports-and-try`
    // fixture, where `-nifs([nif_one/0, nif_two/1])` declares two functions that
    // appear nowhere else in the file.
    //
    // `-on_load` is deliberately NOT extended the same way: the compiler REQUIRES
    // the named function to be defined in the module, so an entry with no symbol
    // is a genuine unresolved reference and stays counted.
    const owner = this.ownerNameOf(ctx)
    for (const [key, line] of ctx.nifEntries) {
      const sym = ctx.functionSymbolByKey.get(key)
      if (sym) {
        sym.metadata = { ...(sym.metadata ?? {}), isNif: true }
        continue
      }
      const [name, arityText] = this.splitFnKey(key)
      const arity = Number(arityText)
      if (!name || !Number.isFinite(arity)) {
        ctx.stats.unresolvedNifs++
        continue
      }
      const published: ASTEngine.UniversalSymbol = {
        name,
        kind: ASTEngine.SymbolKind.Function,
        range: { startLine: line, startColumn: 1, endLine: line, endColumn: 1 },
        ownerName: owner,
        ownerKind: ASTEngine.SymbolKind.Module,
        metadata: {
          nodeType: "nif_declaration",
          arity,
          clauseCount: 0,
          isNif: true,
          declaredByNifsAttribute: true,
          line,
        },
      }
      ctx.symbols.push(published)
      ctx.functionSymbolByKey.set(key, published)
    }
    for (const [key] of ctx.onLoadEntries) {
      const sym = ctx.functionSymbolByKey.get(key)
      if (sym) sym.metadata = { ...(sym.metadata ?? {}), isOnLoad: true }
    }
  }

  // ==========================================================================
  // Calls
  // ==========================================================================
  private processCall(node: Node, ctx: ErlangContext) {
    const callee = node.namedChild(0)
    if (!callee) return

    // D-4 (2026-11-29, final review): A NAME ALONE DECIDING AN EDGE -- the same defect class the
    // fleet found four times this round (powershell's `f`/`r` aliases, bash's `typeset -f`,
    // fsharp's builtin leaf test). Here the SPELLING `spawn`/`spawn_link`/`spawn_monitor` returned
    // BEFORE any edge was emitted, so a module that DECLARES its own `spawn/1` and calls it got NO
    // call edge at all -- and not even the pattern flags, because the early return happened above
    // the type/macro guards too.
    //
    // MEASURED before the fix, on a five-line module declaring and calling its own spawn/1:
    //     declared: go/0, spawn/1
    //     calls:    (none)
    //     patterns: (none)
    // The declaration was published and the call site silently produced nothing: the analyzer
    // contradicted itself within one file.
    //
    // Corpus reach: 5 files declare a spawn* of their own and call it, 37 call sites --
    // `erlang.erl` (the BIF module itself, 19), `proc_lib.erl` (14), `tracer_SUITE.erl` (2),
    // `int.erl` (1), `elixir_erl_compiler.erl` (1). Small, and every one of them a real call to a
    // real local declaration.
    //
    // THE FIX is the rule the whole round has been converging on: a DECLARATION outranks a
    // vocabulary. `ctx.declaredFnKeys` is the file's own (name, arity) table, so the test is
    // exact rather than a spelling guess (ER-D45 established the same primacy for the local-call
    // gate). A spawn* this file does not declare IS the BIF and keeps its old behaviour, which is
    // every ordinary call site in the corpus.
    if (callee.type === "atom" && SPAWN_BIFS.has(callee.text)) {
      // The pattern is a fact about the BIF, not about the name: an unqualified spawn that this
      // file does not declare is the runtime's. A LOCAL one is not, so it falls through to the
      // ordinary local-call path below and is emitted as an edge.
      const arity = this.countArgs(this.getChildByType(node, "expr_args"))
      if (!ctx.declaredFnKeys.has(this.fnKey(callee.text, arity))) {
        ctx.patterns["Actor Model (OTP)"] = true
        ctx.patterns["Process Spawning"] = true
        return
      }
    }

    // Type context: `term()`, `pid()` and friends inside a -spec/-type/-callback
    // are TYPE names. processTypeReferences already walked the body, so nothing
    // is emitted here.
    if (ctx.typeDepth > 0) return

    // ER-D11: a macro BODY is template text. Its expansion sites are unknown —
    // the grammar does not expand — so a call edge from the template would name
    // a line that is not a call site, and a per-use edge would have to be
    // fabricated. Macro USES inside a body ARE emitted (a macro-to-macro
    // dependency is a static fact, 123 sites per 300 corpus files), because
    // processMacroUse runs before this check.
    if (ctx.macroDepth > 0) return

    const source = this.currentSource(ctx)
    if (!source) return
    const arity = this.countArgs(this.getChildByType(node, "expr_args"))

    const remote = this.getChildByType(node, "remote")
    if (remote) {
      // ER-D14: STRUCTURAL extraction. The module is the `atom` (or the ?MODULE
      // macro) INSIDE `remote_module`; the function is the `atom` that is a
      // DIRECT child of `remote`. The pre-ER2 code took the first two atoms in
      // DFS order, which mis-picked whenever the module position held anything
      // but a bare atom.
      const remoteModule = this.getChildByType(remote, "remote_module")
      const modAtom = remoteModule ? this.getChildByType(remoteModule, "atom") : undefined
      const macroMod = this.remoteMacroModuleName(remoteModule)
      const fnAtom = this.getChildByType(remote, "atom")
      if (!fnAtom?.text) {
        ctx.stats.dynamicRemote++
        return
      }
      if (modAtom?.text) {
        this.pushRel(
          ctx,
          source,
          this.qualifiedCallTarget(`${modAtom.text}:${fnAtom.text}`, arity),
          ASTEngine.RelationshipType.Calls,
          0.9,
          { erlangSpecific: true, context: "remote function call", callArity: arity },
          fnAtom.startPosition.row + 1,
        )
        return
      }
      if (macroMod) {
        // `?MODULE:run(X)` — the idiomatic self-dispatch. The module IS known: it
        // is this file's module, so the call resolves exactly like a
        // module-qualified one. The ?MODULE use itself still emits its macro
        // reference from processMacroUse.
        //
        // Any OTHER macro in module position is ER-D35: not a self-dispatch. The
        // value lives in a preprocessor definition the analyzer does not expand,
        // so no callee is derivable. Substituting this module (what this branch
        // used to do for every macro) invents a self-call that does not exist in
        // the source — 922 of them over the corpus, every one of them wrong.
        const mod = macroMod === "MODULE" ? ctx.moduleName : undefined
        if (!mod) {
          ctx.stats.dynamicRemote++
          return
        }
        this.pushRel(
          ctx,
          source,
          this.qualifiedCallTarget(`${mod}:${fnAtom.text}`, arity),
          ASTEngine.RelationshipType.Calls,
          0.9,
          { erlangSpecific: true, context: "remote function call", callArity: arity, macroModule: true },
          fnAtom.startPosition.row + 1,
        )
        return
      }
      // ER-D23: a dynamic remote (`M:F(X)`, `erlang:F(X)`) has no statically
      // nameable callee. Naming the leaf alone would conflate every module's
      // `F`; naming nothing is the honest answer. Counted, never invented.
      ctx.stats.dynamicRemote++
      return
    }

    // A local call resolves only when the callee is DECLARED in this file, and
    // ER-D2 makes that declaration a (name, ARITY) pair: `countArgs` is the one counter
    // for a clause head and for a call site, so the two are directly comparable.
    //
    // ER-D45 (measured 2026-10-04): this gate used to test the BARE NAME. That is a
    // different function whenever the arities differ, and Erlang has enough
    // auto-imported BIFs whose NAME collides with a local declaration of another arity
    // for it to matter — `get/1` (the process dictionary) beside a local `get/2`,
    // `setelement/3` beside a local `setelement/1`, `module/0`, `type/0`, `sort/1`,
    // `binary_part/2,3`, `restriction/3`. Measured over the 3,939-file corpus:
    // **618 published `calls` edges in 40 files pointed at a name/arity the file does
    // not declare**, every one of them an edge to a BIF dressed as a local call
    // (`rec_env.erl:65` publishes `calls -> get` for `get(new_key_calls)`, and the
    // file's only `get` is `get/2`). The shared oracle gates on `name/arity`
    // (`differential.ts`, `declared.has(`${callee.text}/${arity}`)`), which is why
    // 755 `calls` rows sat in `unexplained` and nobody could say why: the analyzer was
    // right about the arity it recorded in `metadata.callArity` and wrong about the
    // arity it resolved against.
    //
    // The BIF exclusion the name-only gate was there for is KEPT and is now exact: a
    // call whose (name, arity) is not declared here is not a local call, whether the
    // name is absent from the file (`length/1`, `self/0`) or present at another arity.
    if (callee.type !== "atom" || !callee.text) return
    if (!ctx.declaredFnKeys.has(this.fnKey(callee.text, arity))) return
    this.pushRel(
      ctx,
      source,
      callee.text,
      ASTEngine.RelationshipType.Calls,
      0.9,
      { erlangSpecific: true, context: "local function call", callArity: arity },
      callee.startPosition.row + 1,
    )
  }

  // ==========================================================================
  // Records
  // ==========================================================================
  private processRecordExpr(node: Node, ctx: ErlangContext) {
    const nameNode = this.getChildByType(node, "record_name")
    const atom = nameNode ? this.getChildByType(nameNode, "atom") : undefined
    // D-2: a REMOTE record names `mod:rec`, not the module. Checked before the atom is read,
    // because for `#mod:rec{}` the atom IS the module and reading it is the defect.
    const remote = this.remoteRecordName(node)
    const recordTarget = remote ? `${remote.module}:${remote.record}` : atom?.text
    if (!recordTarget) return
    const source = this.currentSource(ctx)
    if (!source) return
    const line = (atom ?? nameNode ?? node).startPosition.row + 1
    if (ctx.typeDepth > 0) {
      // `#state{}` inside a -type/-spec is a type dependency, not a
      // construction — and it is the most valuable edge the record graph has: it
      // is how a behaviour's `state()` contract reaches the record.
      this.pushRel(
        ctx,
        source,
        recordTarget,
        ASTEngine.RelationshipType.References,
        1.0,
        // The context is the generic type-dependency label so the whole family
        // reads uniformly, and the record-ness is an explicit flag rather than a
        // second context string: a consumer asking "is this a dependency on a
        // record?" then has a boolean to read instead of a string to match.
        { erlangSpecific: true, context: "type reference", isRecordType: true },
        line,
      )
      return
    }
    // A head is a MATCH, not a construction (ER-D4).
    if (this.isPatternPosition(node)) return
    this.pushRel(
      ctx,
      source,
      recordTarget,
      ASTEngine.RelationshipType.Instantiates,
      1.0,
      { erlangSpecific: true, isRecordExpr: true, ...(remote ? { isRemoteRecord: true } : {}) },
      line,
    )
  }

  /**
   * ER-D24 (user finding #1, ER-G4): a member READ is the dominant OTP idiom —
   * every gen_server state transition reads the state record. Reads and index
   * reads emit `uses` to the RECORD and to the touched FIELD (java/kotlin
   * member-read parity, #739/#740). A read in PATTERN position is a match and
   * emits nothing.
   */
  private processRecordRead(node: Node, ctx: ErlangContext) {
    if (ctx.typeDepth > 0 || this.isPatternPosition(node)) return
    const source = this.currentSource(ctx)
    if (!source) return
    const recordAtom = this.atomIn(this.getChildByType(node, "record_name"))
    // D-2, second site: the READ path had the same defect as the construction path.
    // `R#other:item.id` parses as `record_name "#other"` + `ERROR ":item"`, so reading the
    // atom published `uses -> other` — the MODULE, as if it were the record being read.
    const remoteRead = this.remoteRecordName(node)
    const readTarget = remoteRead ? `${remoteRead.module}:${remoteRead.record}` : recordAtom?.text
    if (readTarget) {
      this.pushRel(
        ctx,
        source,
        readTarget,
        ASTEngine.RelationshipType.Uses,
        1.0,
        { erlangSpecific: true, context: "record member read", ...(remoteRead ? { isRemoteRecord: true } : {}) },
        (recordAtom ?? node).startPosition.row + 1,
      )
    }
    const fieldAtom = this.atomIn(this.getChildByType(node, "record_field_name"))
    if (fieldAtom) {
      this.pushRel(
        ctx,
        source,
        fieldAtom.text,
        ASTEngine.RelationshipType.Uses,
        1.0,
        { erlangSpecific: true, context: "record member read" },
        fieldAtom.startPosition.row + 1,
      )
    }
  }

  /**
   * ER-D4: an UPDATE is member mutation of an existing value, never a
   * construction — so `uses`, never `instantiates` — and it touches the RECORD
   * plus every ASSIGNED field.
   */
  private processRecordUpdate(node: Node, ctx: ErlangContext) {
    if (ctx.typeDepth > 0 || this.isPatternPosition(node)) return
    const source = this.currentSource(ctx)
    if (!source) return
    const recordAtom = this.atomIn(this.getChildByType(node, "record_name"))
    if (recordAtom) {
      this.pushRel(
        ctx,
        source,
        recordAtom.text,
        ASTEngine.RelationshipType.Uses,
        1.0,
        { erlangSpecific: true, context: "record field update" },
        recordAtom.startPosition.row + 1,
      )
    }
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child?.type !== "record_field") continue
      const fieldAtom = this.getChildByType(child, "atom")
      if (!fieldAtom?.text) continue
      this.pushRel(
        ctx,
        source,
        fieldAtom.text,
        ASTEngine.RelationshipType.Uses,
        1.0,
        { erlangSpecific: true, context: "record field update" },
        fieldAtom.startPosition.row + 1,
      )
    }
  }

  // ==========================================================================
  // Macros and fun values
  // ==========================================================================
  /**
   * ER-D9 (user finding #2, ER-G1): every `?MACRO` use is a reference to the
   * macro's Constant symbol, per site, whether or not the macro is defined in
   * this file. A use of a header-defined macro lands as an EXTERNAL target,
   * which is the honest answer — the declaration lives in another file, and the
   * fixture erlang/refs-er2 pins exactly that.
   *
   * The name is the `var` child when the macro takes no arguments and the `atom`
   * child when it does (`?FOO(A)` → atom + macro_call_args). Reading only the
   * `var` would drop every function-like macro use (measured: 2,691 of the 6,612
   * macro_call_expr sites in 300 corpus files carry a macro_call_args).
   */
  private processMacroUse(node: Node, ctx: ErlangContext) {
    // The module's OWN name macro is emitted by processModuleAttribute, tagged
    // `isModuleNameMacro` and sourced to the RESOLVED module. Firing here too
    // produced a second edge from a different source, because this generic path
    // reads `currentSource` — which is still the file path while the attribute's
    // children are walked — so one macro use became two edges with two sources.
    if (node.parent?.type === "module_attribute") return
    const nameNode = this.getChildByType(node, "var") ?? this.getChildByType(node, "atom")
    if (!nameNode?.text) return
    const source = this.currentSource(ctx)
    if (!source) return
    const line = nameNode.startPosition.row + 1

    // R69 — THE PREDEFINED-MACRO SPLIT. A `?NAME` use has THREE possible identities and the old
    // code collapsed all three into one `references` row with no claim, which is why 15,887 sites
    // sat in B2 as "the corpus does not declare this name" when the honest answer was never that.
    //
    // A. SELF-NAMING (?MODULE, ?FUNCTION_NAME). These expand to an atom this FILE ALREADY
    //    DECLARES — the `module` symbol and the enclosing function's symbol. The reference is REAL
    //    and INTERNAL, so it is emitted as a genuine reference TO THAT NAME. It then resolves
    //    through the ordinary name key space, because `module` and `function` symbols are counted
    //    there like any other. Claiming these external would assert that a dependency is outside
    //    the project when it is the file itself: the false-externality error this programme refuses.
    // B. VALUE-PROVIDED (?FILE, ?LINE, ?MACHINE, ?OTP_RELEASE, ?BEAM, ?MODULE_STRING,
    //    ?FUNCTION_ARITY, ?BASE_MODULE*). These expand to a compile-time VALUE — a path, a number,
    //    a version — and name NO declaration anywhere, ever. They are emitted WITH a priced claim
    //    (`languageNamespace` + `strict-absent`), so the arbiter verifies them against the declared
    //    list instead of filing them under a cause that says the corpus failed to declare them.
    //    The claim carries the list itself, so a reviewer diffs one array to see what is being
    //    excused, and a target NOT in the list is REFUTED rather than sheltered.
    // C. ANY OTHER MACRO. A user macro may be defined in this file, in an `-include`d header, or
    //    nowhere, and the existing edge is the honest statement.
    //
    // C1. A PREDEFINED MACRO IS A PROVEN EXTERNAL TARGET, under the TWO-VALUED rule that matters:
    //     a macro is resolved by the PREPROCESSOR, so no declaration of it can ever exist in the
    //     project, in a header, or anywhere else — an edge to it cannot bind and its target IS
    //     outside. This reverses R69's earlier refusal to claim it, and the reason R69 refused
    //     does not survive: R69 rejected the claim because claiming `?MODULE` external would put
    //     the row OUTSIDE the resolution logic it had just used to file 14,910 rows under
    //     `strict-absent`. But `strict-absent` was a made-up vocabulary, and "the target does not
    //     resolve, and cannot" is exactly what `isExternalTarget` records — the very definition
    //     this lane's P1 census used to bucket 309 preprocessor-macro rows. Two claims about one
    //     fact, one of them uncountable, is the shape this programme removes.
    //
    //     THE CONTROL, and why it is not a courtesy: `-define(FOO, foo).` + `?FOO` is a macro that
    //     RESOLVES — the pre-pass recorded the declaration, so `ctx.declaredMacros` holds it and
    //     the external claim is NOT made. `?MODULE` can never be in that set (no program can
    //     `-define` it for `epp`), but a program CAN `-define` a macro named like a builtin in
    //     principle, and on that day the file's own declaration wins. The test is the file's own
    //     `pp_define` list, never a text grep.
    //
    //     Both branches keep the macro-use reference; only the CLAIM differs. A locally declared
    //     macro stays exactly the row it was.
    if (PREDEFINED_MACROS.has(nameNode.text)) {
      if (!ctx.declaredMacros.has(nameNode.text)) {
        this.pushRel(
          ctx,
          source,
          nameNode.text,
          ASTEngine.RelationshipType.References,
          1.0,
          {
            erlangSpecific: true,
            context: "macro use",
            predefinedMacro: nameNode.text,
            // R69's priced claim is kept AND the store-facing externality is now stated, so a
            // reader of either vocabulary sees the same fact rather than two rival ones.
            languageNamespace: [...PREDEFINED_MACROS],
            languageNamespacePolicy: "strict-absent",
            isExternalTarget: true,
            externalReason: "erlang-preprocessor-builtin",
          },
          line,
        )
        return
      }
    }

    this.pushRel(
      ctx,
      source,
      nameNode.text,
      ASTEngine.RelationshipType.References,
      1.0,
      { erlangSpecific: true, context: "macro use" },
      line,
    )
  }

  /**
   * ER-D10 (user finding #4, ER-G2): `fun f/1` and `fun lists:map/2` name a
   * function VALUE. Taking a reference is not calling it, so these are
   * `references`, never `calls` (the fixture forbids a calls edge at the same
   * site). A qualified reference keeps its module (ER-D1); `fun ?MODULE:g/0`
   * expands to this module exactly like the remote-call rule.
   */
  private processFunReference(node: Node, ctx: ErlangContext, external: boolean) {
    if (ctx.typeDepth > 0 || ctx.macroDepth > 0) return
    const source = this.currentSource(ctx)
    if (!source) return
    const arityNode = this.getChildByType(node, "arity")
    const arity = arityNode ? this.digitsOf(this.getChildByType(arityNode, "integer")?.text) : 0
    if (!external) {
      const nameAtom = this.getChildByType(node, "atom")
      if (!nameAtom?.text) return
      this.pushRel(
        ctx,
        source,
        nameAtom.text,
        ASTEngine.RelationshipType.References,
        0.9,
        { erlangSpecific: true, context: "fun value reference", callArity: arity },
        nameAtom.startPosition.row + 1,
      )
      return
    }
    const fnAtom = this.getChildByType(node, "atom")
    if (!fnAtom?.text) return
    const modNode = this.getChildByType(node, "module")
    const modAtom = modNode ? this.getChildByType(modNode, "atom") : undefined
    const macroMod = this.remoteMacroModuleName(modNode)
    if (modAtom?.text) {
      // D-3 (2026-11-29, final review): the THIRD site of the qualified-spelling rule, and the
      // one Q-B missed. `fun lists:map/2` is a reference to the FUNCTION VALUE `lists:map/2` —
      // the arity is written IN THE SOURCE (`/2`), not inferred — yet this branch published
      // the bare `lists:map`, while the declaration side now publishes `f:map/2`. So every
      // qualified fun value named a string nothing answers, and the reference could not bind.
      // Same rule as Q-B, same reason: a spelling that omits the arity cannot join against a
      // declaration that carries it.
      this.pushRel(
        ctx,
        source,
        this.qualifiedCallTarget(`${modAtom.text}:${fnAtom.text}`, arity),
        ASTEngine.RelationshipType.References,
        0.9,
        { erlangSpecific: true, context: "fun value reference", callArity: arity },
        fnAtom.startPosition.row + 1,
      )
      return
    }
    // ER-D35, same distinction as the call site: only `?MODULE:f/1` names this
    // file's module. `?OTHER:f/1` names nothing derivable.
    if (macroMod === "MODULE" && ctx.moduleName) {
      this.pushRel(
        ctx,
        source,
        this.qualifiedCallTarget(`${ctx.moduleName}:${fnAtom.text}`, arity),
        ASTEngine.RelationshipType.References,
        0.9,
        { erlangSpecific: true, context: "fun value reference", callArity: arity, macroModule: true },
        fnAtom.startPosition.row + 1,
      )
    }
  }

  // ==========================================================================
  // Operators
  // ==========================================================================
  private processBinaryOp(node: Node, ctx: ErlangContext) {
    const op = node.child(1)?.text
    // `!` is the SEND operator and parses as a binary_op_expr in this grammar
    // (the `send_expression` shape the old doc described does not exist — the
    // full census has no such node type). A send calls no symbol.
    if (op === "!") {
      ctx.patterns["Message Passing"] = true
      ctx.patterns["Actor Model (OTP)"] = true
      return
    }
    // andalso / orelse are the only short-circuit operators: each is one more
    // branch. and / or / band / bor are bitwise and open no new path.
    if ((op === "andalso" || op === "orelse") && ctx.macroDepth === 0) {
      ctx.patterns["Pattern Matching"] = true
      this.countBranch(ctx)
    }
  }

  private countBranch(ctx: ErlangContext) {
    if (ctx.macroDepth > 0) return
    ctx.totalBranches++
    if (ctx.currentFun) ctx.currentFun.branches++
  }

  // ==========================================================================
  // Type references (the type graph)
  // ==========================================================================
  /**
   * ER-D10 (user finding #6, ER-G5's type half): a declared type's BODY names
   * other types, and that dependency graph is the whole value of reading a
   * `-type`. Inside a type context every `atom` and every applied `call` head is
   * a type name; `var` is a type parameter and `string` is a literal, so both are
   * silent.
   *
   * The declared type's OWN `type_name` is skipped by SPAN CONTAINMENT
   * (startIndex/endIndex), never by object identity: web-tree-sitter hands out a
   * FRESH wrapper per access, so `child !== skip` never matches and the type
   * would reference itself. That was a real defect the M14 hygiene gate caught
   * (KAD2/TSD2 class); the mirrored copy in the oracle was invisible because
   * both sides agreed.
   *
   * A self-reference that survives this filter is LEGAL Erlang (a recursive
   * type, `-type t() :: {t, integer()}`) and is emitted — the span filter removes
   * the declaration's name, not a genuine recursive dependency.
   */
  private processTypeReferences(declNode: Node, skipSpan: Node | undefined, declName: string, ctx: ErlangContext) {
    const stack: Node[] = [declNode]
    while (stack.length > 0) {
      const node = stack.pop()!
      // A `record_name` inside a type is the RECORD's edge, and processRecordExpr
      // emits it with the "record type reference" context; claiming it here too
      // would let the dedup keep the generic label and lose the distinction.
      if (node.isNamed && node.type === "record_name") continue
      // The module atom of a QUALIFIED type is not a second type name. Without
      // this skip `-record(opts, {env :: cowboy_middleware:env()})` emitted both
      // `cowboy_middleware:env` and the bare `cowboy_middleware` — 876 stray
      // edges over the 150-file census draw, every one of them a module name
      // masquerading as a type.
      if (node.isNamed && (node.type === "remote" || node.type === "remote_module")) continue
      // ER-D36: a type dependency is an APPLIED name, and only an applied name.
      // In Erlang type syntax a bare unquoted atom is the ATOM LITERAL of that
      // name, never a type called by that name — you must write `foo()` to apply
      // a type. So
      //     -type day() :: monday | tuesday.        % two atom literals
      //     -type job() :: #{id := job_id()}.       % `id` is a field DECLARATION
      // declare no dependency on anything named monday, tuesday or id, and
      // emitting one is a fabricated edge: it resolves to a same-named type or
      // record property elsewhere in the file and reads as a real dependency.
      // Measured by the M12 differential, which went 1.000 -> 0.784 with 19 false
      // positives, two of them exactly this (`job -> id`, `job -> kind`, the map
      // keys of a map type). The same walk also covers a record type's FIELD
      // names (`#state{q :: [job()]}`) — `q` is a declaration, `job()` is applied.
      if (node.isNamed && node.type === "call") {
        // ER-D31: a QUALIFIED type keeps its module, exactly as a qualified call
        // does (ER-D1). `-record(r, {f :: missing_mod:referenced_type()})` names
        // ONE type, `missing_mod:referenced_type`; reading the callee atom alone
        // would emit the bare `referenced_type` and conflate every module's type
        // of that name. Measured on
        // otp/lib/dialyzer/test/indent_SUITE_data/src/rec_remote_unknown.erl,
        // where the corpus lens showed the analyzer emitting the leaf and the
        // oracle emitting both halves.
        let name: string | undefined
        let nameNode: Node | undefined
        if (node.type === "call") {
          const remote = this.getChildByType(node, "remote")
          if (remote) {
            const remoteModule = this.getChildByType(remote, "remote_module")
            const modAtom = remoteModule ? this.getChildByType(remoteModule, "atom") : undefined
            const fnAtom = this.getChildByType(remote, "atom")
            if (modAtom?.text && fnAtom?.text) {
              // ER-D31 + the Q2 arity decision (2026-11-29): a QUALIFIED type reference
              // spells `<module>:<name>/<arity>`, the same arity-exact shape a qualified CALL
              // now carries (ER-D1, re-decided). The arity is the application's own argument
              // count, which is visible HERE at the site — `dict(atom(), term())` applies
              // `dict/2` — so no new derivation is needed and none was added.
              //
              // MEASURED before adopting it (script/m14/verify-erlang-qualified-type.ts): of
              // the 10,882 Q2 rows, 8,982 name a `module:name` their own repository declares at
              // EXACTLY ONE arity and only 211 name one declared at more than one. So unlike
              // CALLS -- where the arity-free spelling was net-NEGATIVE (101,554 resolved
              // against 119,624 ambiguated) -- a type spelling is net-positive, because a
              // parameterised type's arity is REAL and most type names are declared once.
              // The arity-exact form is chosen anyway: it costs nothing, binds the same rows,
              // and cannot collapse `maps:iterator/0` with `maps:iterator/2`.
              name = this.qualifiedTypeTarget(`${modAtom.text}:${fnAtom.text}`, node)
              nameNode = fnAtom
            }
          } else {
            nameNode = node.namedChild(0) ?? undefined
            name = nameNode?.text
          }
        }
        const inDeclarationName =
          skipSpan !== undefined && nameNode !== undefined && this.spanContains(skipSpan, nameNode)
        if (name && !inDeclarationName) {
          // ER-D51: a PREDEFINED type is a proven external target. The two
          // conditions are BOTH required, and each one is load-bearing:
          //
          //   `BUILTIN_TYPES.has(name)` — the name is in the language prelude, so
          //   no `-type`/`-opaque`/`-nominal` for it exists anywhere, in any
          //   project. Unlike the stdlib module types (`file:name/0`,
          //   `chardata/0`) which are real declarations in a ring we cannot see,
          //   these have NO declaration site in the language at all — the same
          //   two-valued fact that makes `?MODULE` external.
          //
          //   `!ctx.declaredTypes.has(name)` — THE CONTROL. Erlang lets a module
          //   shadow a predefined type (`-type string() :: my_string()`), and on
          //   that day this file's own declaration is plausibly the one meant.
          //   Claiming externality there would be a false externality — the
          //   error this programme refuses — so the file's declaration wins and
          //   the row stays an ordinary, bindable reference. The test is the
          //   pre-pass's declaration list, never a text grep.
          const builtinType = BUILTIN_TYPES.has(name) && !ctx.declaredTypes.has(name)
          this.pushRel(
            ctx,
            declName,
            name,
            ASTEngine.RelationshipType.References,
            0.9,
            builtinType
              ? {
                  erlangSpecific: true,
                  context: "type reference",
                  // The priced claim, in the token vocabulary ER-D51 shares with
                  // the preprocessor lane, so a reader of either sees one fact.
                  builtinType: name,
                  languageNamespace: [...BUILTIN_TYPES],
                  languageNamespacePolicy: "strict-absent",
                  isExternalTarget: true,
                  externalReason: "erlang-builtin-type",
                }
              : { erlangSpecific: true, context: "type reference" },
            (nameNode ?? node).startPosition.row + 1,
          )
        }
      }
      for (let i = node.childCount - 1; i >= 0; i--) {
        const child = node.child(i)
        if (child) stack.push(child)
      }
    }
  }

  // ==========================================================================
  // Ownership
  // ==========================================================================
  /**
   * `contains` for every owned symbol: module -> its functions, methods, types,
   * records and macros; record -> its fields. The line is the member's own
   * declaration line, which is where bb_graph's call hierarchy and the M59
   * symbol-line contract read it from.
   */
  /**
   * The owner of a module-scope declaration.
   *
   * Erlang has an honest gap here: a source file may declare NO `-module` at
   * all. OTP's own `lib/syntax_tools/examples/merl/basic_test.erl` is one — its
   * `-module` line is commented out because the file is textually included into
   * another module. Nothing in the file names the module it will end up in, and
   * the analyzer cannot know it. So the owner falls back to the FILE PATH: the
   * outermost container that definitely holds the declaration, and the only
   * identity the file has. (The alternative — inventing a module name from the
   * filename — would fabricate a module that does not exist.)
   *
   * Every module-scope declaration must route through here. The 400-file corpus
   * draw caught the one site that did not: macros took bare `ctx.moduleName`
   * while functions, records, types and callbacks took the fallback, so a
   * macro in a module-less file was emitted with NO owner while the function
   * beside it had one. A fallback that is duplicated per declaration is a
   * fallback that will drift.
   */
  private ownerNameOf(ctx: ErlangContext): string | undefined {
    return ctx.moduleName ?? ctx.filePath
  }

  private emitOwnership(ctx: ErlangContext) {
    for (const s of ctx.symbols) {
      const owner = s.ownerName
      if (!owner) continue
      // M59 (#825): the line belongs to the NAME-BEARING node, never to the
      // construct that contains it. `range.startLine` is the declaration
      // node's line, which for a multi-line `-define(\n  worker(S, …),\n …)` is
      // the `-define(` line — one ABOVE the macro's name. Every declaration
      // records its name's line in `metadata.line`, so that is what `contains`
      // carries. Measured on the 400-file corpus draw (the 150-file draw missed
      // it): otp/lib/snmp/src/manager/snmpm_net_if.erl wanted `contains ->
      // worker` at 209 and 220 and the analyzer said 208 and 219.
      const nameLine = (s.metadata as any)?.line
      const line = typeof nameLine === "number" && nameLine > 0 ? nameLine : s.range.startLine
      this.pushRel(
        ctx,
        owner,
        s.name,
        ASTEngine.RelationshipType.Contains,
        1.0,
        { erlangSpecific: true, isModuleMember: s.ownerKind === ASTEngine.SymbolKind.Module },
        line,
      )
    }
  }

  // ==========================================================================
  // Relationship emission
  // ==========================================================================
  /**
   * One edge per (source, type, target, line, callArity).
   *
   * ER-D2: call-site arity is part of call identity — `pick(1)` and `pick(1,2)`
   * are different callees and must not collapse into one row.
   * M59 (#825): the line is part of identity for per-SITE edges — `run/0` calling
   * `target/0` on four lines is four call sites, and the fixture pins all four.
   * The line also makes the ancestor-wins rule deterministic: in
   * `S#state{count = S#state.count + 1}` the update and the inner read share
   * (source, target, line), and because the outer node is visited first its
   * "record field update" edge is the one that survives.
   *
   * ER-D43 (measured 2026-10-03): the PUBLISHED IDENTITY is part of identity too. An
   * `exports` edge publishes a module's interface, and the interface is keyed by
   * `name/arity` (ER-D2), so `-export([start/0, start/1, complete/1, complete/0])` on
   * ONE line is four publications. The key carried `callArity` — which an `exports` edge
   * does not set — and `line`, which is the same line for all four, so the second
   * publication of each name was dropped and the module's interface was published at half
   * its real size with no error and no counter. 340 sites in a 204-file corpus draw;
   * `otp/lib/asn1/examples/test_driver.erl:10` and
   * `otp/lib/common_test/src/ct_doctest.erl:318` are two of them. `metadata.arity` is set
   * on the `exports` edge and on nothing else, so reading it here widens the key for that
   * one label and changes no other.
   */
  private pushRel(
    ctx: ErlangContext,
    source: string,
    target: string,
    type: ASTEngine.RelationshipType,
    confidence: number,
    metadata: Record<string, any> = {},
    line?: number,
  ) {
    const publishedIdentity = metadata.callArity ?? metadata.arity ?? ""
    const key = `${source}|${type}|${target}|${line ?? ""}|${publishedIdentity}`
    if (ctx.seenRels.has(key)) return
    ctx.seenRels.add(key)
    ctx.relationships.push({
      source,
      target,
      type,
      confidence,
      metadata,
      ...(typeof line === "number" && line > 0 ? { line_number: line } : {}),
    })
  }

  // ==========================================================================
  // Context helpers
  // ==========================================================================
  /** The symbol every edge inside the current declaration belongs to. */
  private currentSource(ctx: ErlangContext): string | undefined {
    const top = ctx.declStack[ctx.declStack.length - 1]
    // ER-D32, applied to EDGES and not only to ownership. This fell back to the
    // module name alone, so in a module-less include fragment a FILE-SCOPE edge had
    // no source at all and was silently dropped. The corpus found it:
    // `epp_SUITE_data/mac2.erl` is four `-define` blocks and one `-plupp({?p,
    // ?'p', ?P, ?'P'})` with no `-module` and no function, so all four macro uses
    // sat at file scope with no enclosing declaration — the analyzer published the
    // four macro constants and their `contains` edges and then dropped the four
    // references that say those macros are USED. `ownerNameOf` is the same fallback
    // ownership already uses, so the two can no longer disagree about who owns a
    // declaration that has no module.
    return top?.source ?? this.ownerNameOf(ctx)
  }

  /**
   * Is this node in PATTERN position — a clause head, a `case`/`receive`/`try`
   * arm pattern, the left side of a `=` / `?=` match, or a comprehension
   * generator's left side?
   *
   * A pattern is a MATCH, not an evaluation: `S#state.count` in a head is
   * destructuring, while `State#state{…}` in a body is a real update. The rule
   * climbs to the nearest boundary. A CLAUSE HEAD makes everything below it a
   * pattern (`case X of Y = #state{} -> …` binds, it does not construct). An
   * EVALUATION context (clause body, guard) makes only the pattern side of a
   * match or generator a pattern.
   */
  /**
   * Is this node in PATTERN position?
   *
   * A pattern is a MATCH, not an evaluation. The rule is "the NEAREST enclosing
   * boundary decides", which is the only formulation that survives Erlang's
   * nesting — three corpus shapes decided it, and each one is a case a
   * cumulative flag gets wrong:
   *
   *   `D#r.f == []` in a GUARD                -> evaluation (a guard computes).
   *     Climbing to the clause head would call it a pattern; the boundary is the
   *     guard, and a guard evaluates.
   *   `[C || #cert{der = C} <- Certs]`        -> pattern. The generator's left
   *     side binds, whatever expression holds the comprehension. The nearest
   *     boundary is the generator and the node is on its `<-` side, so the
   *     enclosing `= unzip4(…)` match is never consulted.
   *   `Y = #r{} -> …` in a case arm           -> pattern. The node is on the
   *     match's VALUE side, but the match itself sits in an arm head, so the
   *     rule re-asks the boundary's own context.
   *   `X = #r{}` in a clause body            -> evaluation.
   */
  private isPatternPosition(node: Node): boolean {
    let probe: Node = node
    for (;;) {
      const boundary = this.nearestPatternBoundary(probe.parent)
      if (!boundary) return false
      if (boundary.kind === "head") return true
      if (boundary.kind === "body" || boundary.kind === "guard") return false
      if (this.isOnPatternSide(node, boundary.node)) return true
      // On the value side: the boundary's OWN context decides, so re-ask from
      // just above it. Termination is guaranteed — each step climbs one level.
      probe = boundary.node
    }
  }

  private nearestPatternBoundary(
    from: Node | null,
  ): { node: Node; kind: "head" | "body" | "guard" | "match" } | undefined {
    let cur = from
    while (cur) {
      const t = cur.type
      if (t === "function_clause" || t === "fun_clause" || t === "cr_clause") return { node: cur, kind: "head" }
      if (t === "clause_body") return { node: cur, kind: "body" }
      if (t === "guard" || t === "guard_clause") return { node: cur, kind: "guard" }
      if (t === "match_expr" || t === "cond_match_expr" || t === "lc_or_zc_expr") return { node: cur, kind: "match" }
      cur = cur.parent
    }
    return undefined
  }

  /**
   * Does `node` sit left of the boundary operator of `owner`?
   *
   * The `<-` of a comprehension generator is NOT a direct child of the
   * `lc_or_zc_expr` — the grammar wraps it in a `generator` node (measured shape:
   * `lc_or_zc_expr → generator → {LHS, <-, RHS}`). Both this analyzer AND the
   * independent oracle first missed that and agreed with each other on the wrong
   * answer, which is precisely the case a mirror cannot see: only the authored
   * fixture `erlang/patterns-er3` catches it. The `generator` / `map_generator` /
   * `b_generator` wrapper is resolved here.
   *
   * A `lc_or_zc_expr` with NO generator is a comprehension FILTER, which
   * computes — no operator, so the answer is false.
   */
  private isOnPatternSide(node: Node, owner: Node): boolean {
    let target = owner
    if (owner.type === "lc_or_zc_expr") {
      const gen =
        this.getChildByType(owner, "generator") ??
        this.getChildByType(owner, "map_generator") ??
        this.getChildByType(owner, "b_generator")
      if (gen) target = gen
    }
    for (let i = 0; i < target.childCount; i++) {
      const c = target.child(i)
      if (c && MATCH_OPERATORS.has(c.type)) return node.startIndex < c.startIndex
    }
    return false
  }

  /** Span containment — the only correct way to compare two tree-sitter nodes. */
  private spanContains(outer: Node, inner: Node): boolean {
    return outer.startIndex <= inner.startIndex && inner.endIndex <= outer.endIndex
  }

  // ==========================================================================
  // Node readers
  // ==========================================================================
  /**
   * `name/arity` from an `fa`, with the NAME's line (M59).
   *
   * An `fa`'s name has THREE spellings in this grammar and a reader that takes only the
   * first loses rows SILENTLY — no error, no counter, and the label simply has fewer
   * members than the file publishes:
   *
   *   atom               `-export([run/0])`
   *   macro_call_expr    `-export([?MODULE/0])` — ER-D28: how OTP test suites export the
   *                      function their `?MODULE() -> …` clause declares. `?MODULE`
   *                      expands to the module atom, so the entry resolves exactly like
   *                      the clause head does. Any other macro in an `fa` needs expansion
   *                      and is refused.
   *   var                `-export([HEAD/1])` — ER-D42, measured 2026-10-03. An
   *                      identifier beginning with an UPPERCASE letter is a VARIABLE in
   *                      Erlang, so the grammar types it `var`, not `atom`, and this
   *                      reader required `atom`. Every all-caps export name was therefore
   *                      dropped: `-export([HEAD/1])` in the lane's own
   *                      `macros-er3.erl` fixture produced no `exports` row at all, and the
   *                      fixture did not catch it because nothing pinned the row. A macro
   *                      is a real Erlang function name here — `-define(HEAD(X), X).` plus
   *                      `-export([HEAD/1])` is ordinary code — so the name is read and the
   *                      arity with it.
   */
  private readFa(fa: Node, moduleName?: string): { name: string; arity: number; line: number } | undefined {
    const nameNode = this.getChildByType(fa, "atom")
    const arityNode = this.getChildByType(fa, "arity")
    const arity = arityNode ? this.digitsOf(this.getChildByType(arityNode, "integer")?.text) : 0
    if (nameNode?.text) return { name: nameNode.text, arity, line: nameNode.startPosition.row + 1 }
    const macro = this.getChildByType(fa, "macro_call_expr")
    const macroName = macro ? (this.getChildByType(macro, "var") ?? this.getChildByType(macro, "atom"))?.text : undefined
    if (macroName === "MODULE" && moduleName) {
      const at = this.getChildByType(macro!, "var") ?? this.getChildByType(macro!, "atom")
      return { name: moduleName, arity, line: (at ?? macro!).startPosition.row + 1 }
    }
    // ER-D42: an UPPERCASE name is a `var` in this grammar, and it is a real function
    // name here. Read AFTER the `?MODULE` branch so `?MODULE` — which is also a `var`
    // under its `macro_call_expr` — keeps resolving to the module and not to the literal
    // text "MODULE".
    const varNode = this.getChildByType(fa, "var")
    if (varNode?.text) return { name: varNode.text, arity, line: varNode.startPosition.row + 1 }
    return undefined
  }

  /**
   * `-nifs([f/1])` / `-on_load([g/0])` entries. The list holds
   * `binary_op_expr` (`f` `/` `1`), NOT an `fa` — the second half of the
   * dead-branch defect ER-D22 records. Both spellings are read, because the
   * grammar's own `-record`-in-`wild_attribute` error path produces `fa` nodes
   * for some vendor attributes.
   */
  private collectAttributeFaEntries(node: Node, out: Map<string, number>, ctx: ErlangContext) {
    const line = node.startPosition.row + 1
    const stack: Node[] = [node]
    while (stack.length > 0) {
      const n = stack.pop()!
      if (n.isNamed && n.type === "binary_op_expr" && n.child(1)?.type === "/") {
        // D-5 (final review): the LAST atom-only name reader. `-on_load(?MODULE/0)` and
        // `-on_load(INIT/0)` read as nothing here, because `?MODULE` is a `macro_call_expr` and
        // an UPPERCASE name is a `var` — the same two spellings ER-D28 and ER-D42 already taught
        // `readFa`. The consequence was narrower than theirs: this table only ANNOTATES
        // (`metadata.isOnLoad` / `isNif`) a symbol that is published anyway, so nothing was
        // dropped from the graph — the annotation was silently absent.
        //
        // MEASURED, and the number is the honest framing: this corpus has 24 `-on_load` and
        // 30 `-nifs` entries, and **ZERO** of them use a macro or an uppercase name. So this fix
        // changes nothing today. It is made because a reader that accepts three spellings in one
        // function (`readFa`) and two in another (`here`) will be the bug the next shape exposes,
        // and the cost of consistency is four lines.
        const nm = this.getChildByType(n, "atom") ?? this.getChildByType(n, "var")
        const macro = this.getChildByType(n, "macro_call_expr")
        let resolved: string | undefined = nm?.text
        if (!resolved && macro) {
          const macroName = (this.getChildByType(macro, "var") ?? this.getChildByType(macro, "atom"))?.text
          if (macroName === "MODULE") resolved = ctx.moduleName
          else if (macroName) resolved = macroName
        }
        if (resolved) {
          out.set(this.fnKey(resolved, this.digitsOf(this.getChildByType(n, "integer")?.text)), line)
        }
        continue
      }
      if (n.isNamed && n.type === "fa") {
        const fa = this.readFa(n, ctx.moduleName)
        if (fa) out.set(this.fnKey(fa.name, fa.arity), line)
        continue
      }
      for (let i = n.childCount - 1; i >= 0; i--) {
        const c = n.child(i)
        if (c) stack.push(c)
      }
    }
  }

  /** `-nifs`, not `nifs`: the dash is INSIDE the `attr_name` node. */
  private attrNameText(node: Node): string | undefined {
    const attrName = this.getChildByType(node, "attr_name")
    if (!attrName) return undefined
    return this.getChildByType(attrName, "atom")?.text ?? attrName.text
  }

  private atomIn(node: Node | undefined): Node | undefined {
    return node ? this.getChildByType(node, "atom") : undefined
  }

  private namedChildrenOf(args: Node | undefined): Node[] {
    if (!args) return []
    const out: Node[] = []
    for (let i = 0; i < args.namedChildCount; i++) {
      const c = args.namedChild(i)
      if (c && c.type !== "comment") out.push(c)
    }
    return out
  }

  private getChildByType(node: Node | undefined, targetType: string): Node | undefined {
    if (!node) return undefined
    for (let i = 0; i < node.childCount; i++) {
      const child = node.child(i)
      if (child?.type === targetType) return child
    }
    return undefined
  }

  private collectChildrenByType(node: Node, targetType: string): Node[] {
    const results: Node[] = []
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child && child.type === targetType) results.push(child)
    }
    return results
  }

  private digitsOf(text: string | undefined): number {
    if (!text) return 0
    const digits = this.keepDigits(text)
    return digits.length > 0 ? parseInt(digits, 10) || 0 : 0
  }

  // ==========================================================================
  // Pure-string helpers (no regex — M12 census, M49 #849)
  // ==========================================================================
  /**
   * Is this a bare Erlang atom name — `[a-zA-Z_][A-Za-z0-9_]*`?
   *
   * Character predicate, not a pattern. This runs on the text of an `ERROR` sibling node, which the
   * grammar produced by splitting `#mod:rec` under error recovery; the caller has already confirmed
   * the node TYPE and that the text starts with `:`, so only the remainder's spelling is in question
   * and a name that could not be an atom must not be published as one.
   */
  private isErlangAtomName(s: string): boolean {
    return isAtomLike(s)
  }

  private stripQuotes(text: string): string {
    let out = ""
    for (let i = 0; i < text.length; i++) {
      const ch = text[i]
      if (ch === '"' || ch === "'") continue
      out += ch
    }
    return out
  }

  private keepDigits(text: string): string {
    let out = ""
    for (let i = 0; i < text.length; i++) {
      const ch = text[i]
      if (ch >= "0" && ch <= "9") out += ch
    }
    return out
  }

  /** `name()` -> `name`; `maybe(T)` -> `maybe`. */
  private stripFirstParen(text: string): string {
    const paren = text.indexOf("(")
    return (paren >= 0 ? text.slice(0, paren) : text).trim()
  }

  private nodeToRange(node: Node) {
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

/** `[a-zA-Z_][A-Za-z0-9_]*`, decided by character class — never a pattern over source text. */
function isAtomLike(s: string): boolean {
  if (s.length === 0) return false
  const first = s[0]!
  const isAlpha = (c: string) => (c >= "a" && c <= "z") || (c >= "A" && c <= "Z")
  const isAlnum = (c: string) => isAlpha(c) || (c >= "0" && c <= "9")
  if (!(isAlpha(first) || first === "_")) return false
  for (let i = 1; i < s.length; i++) if (!isAlnum(s[i]!)) return false
  return true
}
