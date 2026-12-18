// Elixir / BEAM analyzer — Author: Muhammad Ishaq Khan  What this file is: the pure-AST analyzer for Elixir (`.ex`/`.exs`, routed by src/ast/language-detection.ts)
// — it publishes the symbols and relationships the graph engine stores, from Tree-sitter nodes only, with no
// RegExp on source text. `defmodule` becomes a module symbol with module scope, `def`/`defp` a method with its
// arity, and `use`/`import`/`alias`/`require` an import the resolver can follow.
// Relationship types covered (nine, measured this round over the 82 expectation-paired fixture sources):
// contains 330 · exports 248 · calls 93 · references 70 · uses 38 · instantiates 29 · implements 25 ·
// overrides 15 · imports 14 (this grammar expresses no `extends`). Constructs with their own rulings:
// `defoverridable` and behaviour callbacks emit `overrides`/`implements`; a qualified call (`Mod.fun`) keeps
// its qualifier and is `reference_qualified`, while a bare `f(...)` is `usage_contextual`.
// M14 section D: every relationship states metadata.evidenceClass — structural / import_based /
// reference_qualified / usage_contextual (and `inferred` for a low-confidence fall-through).
// Where docs, spec, fixtures and validations live: docs/analyzers/elixir.md ·
// script/m14/spec/elixir-completeness.json · validation/m14/fixtures/elixir/** ·  `bun run script/m14/run-fixtures.ts --lang elixir`.
// CO-EDIT WHEN THIS FILE CHANGES: the spec's node-type buckets · the fixtures pinning a changed edge · the docs
// · script/m14/differential.ts (`deriveElixirEdges` — the TRUTH side; an emission the oracle does not derive
// lands as MISSING/UNEXPLAINED) · src/ast/engine.ts (getAnalyzer + wasm) · src/ast/language-detection.ts
// (`.ex`/`.exs`) · the BEAM sibling src/ast/real-erlang-analyzer.ts (keep the tier model in step). NOTE:
// elixir HAS its `LANG_CONFIG` row in script/m14/completeness-inventory.ts (`--lang elixir` answers
// "47 types classified; lane-pass 8/8 (A-H)"); the stale "unknown language elixir" note is corrected here.
// ROUND-2 : X14 skips capture-placeholder/special-variable field reads as calls, and X15
// skips operator macro leaves after `Kernel.` — both were publishing fake `calls` targets (`&1.status`,
// `__ENV__.lexical_tracker`, `Kernel.<>`); fixture pair `x14-capture-and-operator-calls` pins both directions.
// Grammar: tree-sitter-elixir (wasm/tree-sitter-elixir.wasm; engine.ts maps node_modules/tree-sitter-elixir).

import type { Node } from "web-tree-sitter"
import * as path from "node:path"
import { existsSync, statSync, readFileSync } from "node:fs"
import { parseMixDependencies, stripTrailingArity } from "./elixir-mix-deps"
import { stripLeadingAtomSigil, stripSurroundingQuotes } from "./lexical-name-normalisation"
import { ASTEngine } from "./engine"

interface ElixirContext {
  symbols: ASTEngine.UniversalSymbol[]
  relationships: ASTEngine.UniversalRelationship[]
  imports: ASTEngine.ImportInfo[]
  exports: ASTEngine.ExportInfo[]
  errors: ASTEngine.ParseError[]
  patterns: Record<string, boolean>
  frameworks: Record<string, boolean>
  content: string
  aliases: Record<string, string>
  functionHeads: Record<string, ASTEngine.UniversalSymbol>
  // Pending @doc string for the next definition (Elixir documentation
  // chunk semantics — set by @doc, consumed by the following def/struct,
  // cleared by scope boundaries and `@doc false`).
  pendingDoc: string | undefined
  // Name → declaration symbol for O(1) owner lookups (supervisor/GenServer
  // marking) — modules are processed before their members, so the map is
  // always populated before a member needs it.
  symbolByName: Map<string, ASTEngine.UniversalSymbol>
  // Ordered import records for :only-based call resolution (ELXD17).
  importList: { module: string; only?: Set<string>; except?: Set<string>; scope: string }[]
  // EX-A14: `@callback name(args) :: type` is a DECLARATION of a function, and
  // its relationship to a sibling `def` is order-independent (a protocol may
  // write either first). Keyed `owner/name/arity` -> spec text, read when the
  // symbol is created and read again when a callback attribute is walked, so
  // whichever comes second completes the other.
  callbackSpecs: Record<string, string>
  // EX-A14: `@optional_callbacks a: 0, b: 0` — same ordering problem, so the
  // names are parked here and stamped onto the method symbols on creation.
  optionalCallbacks: Record<string, string[]>
  // Dedup set for relationship emission: one edge per (source|type|target).
  seenRels: Set<string>
  // ELIXIR_FIX2-O1 — `defoverridable` bookkeeping, keyed by the enclosing module
  // name. Elixir's override construct is `defoverridable`: it marks a function
  // (or every function of a named module) as an override point. Two shapes:
  //   defoverridable child_spec: 1        -> names one function/arity
  //   defoverridable EEx.Engine           -> names EVERY function of that module
  // Recorded here rather than in the symbol table because it is not a
  // declaration of anything. Measured on the corpus (601 files): 26 defoverridable
  // sites in 14 files.
  overridableNames: Map<string, Set<string>>
  overridableModules: Map<string, Set<string>>
  // EX-EX9/EX-EX14 — the `defoverridable` MARKS, keyed by owner then by
  // `name/arity`, valued by the mark's own line. The same-module `overrides`
  // edge needs the mark's LINE (the fixture pins `meta.markedLine`), which the
  // name-only sets above cannot give. Promoted from analyzer/ELIXIR_EXPORTS2
  // (measured) and analyzer/ELIXIR4; main recorded the names for the `use`-shaped
  // rule and dropped the line, so `overrides-defoverridable` published nothing.
  overridable: Map<string, Map<string, number>>
  // The FIRST declaration line of each `owner.name/arity` seen so far — the
  // override edge names it as `overridesLine` (the prior definition), so it must
  // be read BEFORE the current declaration becomes the most recent one.
  lastDeclLine: Map<string, number>
  // `use <module>` per enclosing module — the other half of ELIXIR_FIX2-O1.
  // Measured: 510 use sites in 325 files.
  moduleUses: Map<string, Set<string>>
  // EX-EX5 — `@impl` is Elixir's `@Override`. STAGED when the attribute is read
  // and CONSUMED by the next definition, so a stale claim can never attach to a
  // later one. `candidates` is the behaviour/protocol set that could own the
  // definition (empty means the claim is DENIED or unresolvable, and the next
  // definition publishes nothing).
  pendingImpl: { candidates: string[]; form: string } | undefined
  // The `@behaviour`/`@behavior` targets per enclosing module, in source order —
  // the resolution `@impl true` reads (217 of the corpus's 286 `@impl` sites sit
  // in a module whose behaviour is statically known).
  moduleBehaviours: Record<string, string[]>
  // The `@callback` NAMES this file declares per owner — the narrowing rule when
  // a module names SEVERAL behaviour targets: the callback this module declares
  // is the one that decides, and only if exactly one candidate declares it.
  moduleCallbacks: Record<string, string[]>
  // EX-EX3 × ELIXIR_FIX2-U1 — STAGED member reads, resolved after the walk.
  //
  // Two pins constrain this rule from opposite sides and both are the lane's
  // spec, so the rule has to satisfy both (the reconciliation is written out at
  // the resolution step below): `ontology-uses` (EX-EX3) requires a member read
  // to be published ONLY when its leaf names a struct field the FILE declares,
  // and `member-read-uses` (ELIXIR_FIX2-U1) requires the reads of a file that
  // declares no struct field at all to be published as contextual uses. The
  // gate needs the file's whole declared-field vocabulary, and a read can
  // precede the `defstruct` that declares its field (or live in a module
  // processed before it), so the site is STAGED here and resolved post-walk.
  usesCandidates: { source: string; field: string; receiver: string; line: number }[]
  // EX-EX12 — variables bound to a MAP in a definition (`%{} = m`,
  // `%{a: a} = m`), keyed by the same scope identity the edges are sourced
  // from (`Module.fun/arity`). A read through one of these is a MAP KEY read,
  // never a struct-field read, so it is dropped from the `uses` surface even
  // when the leaf happens to be a declared struct field elsewhere in the file.
  mapBoundByScope: Map<string, Set<string>>
  // E7 - THE RECEIVER'S TYPE, WHEN THE FUNCTION PROVES IT. `%User{status: s} = u` (and `u = %User{}`)
  // binds `u` to the STRUCT, so `u.status` is a read of a NAMED field and can be published against
  // `User.status` - the addressable identity the field symbol now carries. Only a pattern in the
  // enclosing definition counts; a receiver with no such proof stays unresolved rather than guessed.
  structBoundByScope: Map<string, Map<string, string>>
  // Countable reasons, reported in `metadata` ('s third clause): how many
  // staged reads were verified, how many were published as contextual, and how
  // many were dropped because the receiver was provably a map.
  usesVerified: number
  usesContextual: number
  // E7 - how many published reads name an OWNER (and are therefore addressable), counted apart from
  // the ones that keep a bare leaf because no proof exists in the file.
  usesOwnerProven: number
  /** E9 - renders rows written after a stat-confirmed template file, and the refusals beside them. */
  rendersEmitted: number
  renderUnconfirmed: number
  /** E11 - part_of rows written for a stat-confirmed literal `Code.require_file`/`compile_file`/`eval_file`. */
  partOfEmitted: number
  mapKeyReceiverDropped: number
}

// ELIXIR_FIX2-X1 — the symbol kinds an Elixir module PUBLISHES. This is the
// language's own distinction, and it is the one Elixir's `exports` edge means:
// `def`/`defmacro`/`defguard`/`defdelegate`/`@type`/`@opaque`/`@callback`/
// `defstruct`/a nested `defmodule` are reachable from outside the file, while
// `defp`/`defmacrop`/`defguardp`/`@typep` are not callable by name from another
// module. Measured on the corpus: 5,303 public def/defdelegate/defguard sites in
// 404 files and 343 public defmacro in 77, against 7,918 PRIVATE
// defp/defmacrop/defguardp in 347 files and 41 `@typep` in 12. The private
// figures are the falsifier: an `exports` edge that fired on `defp` would
// publish 7,918 names no importer can bind.
// `Property` (a struct field) is deliberately NOT here: the importable unit of
// a struct is the struct, its fields are read through it, and membership
// already rides `contains` (the exports-family ruling in
// script/m14/run-fixtures.ts: "type-owned bare members are not importable;
// membership rides Contains").
/**
 * THE ELIXIR STANDARD LIBRARY'S MODULE SET — a closed list, MEASURED from the language's own source.
 *
 * 👤 MEMBERSHIP RULE, so the list cannot grow by convenience: a name is here because the `elixir`
 * distribution DEFINES it — the shipped sources of `eex`, `elixir`, `ex_unit`, `iex`, `logger` and
 * `mix` — the sources under `lib/<app>/lib/` in the language's own repository, which is one of this
 * lane's corpus repositories. It is generated through the ANALYZER's parse, not a text grep: a `@doc`
 * heredoc contains example modules (`defmodule Adder do`, `defmodule A do` in `kernel.ex` and
 * `module.ex`) which the text version of this list carried as if they shipped (37 such names measured).
 *
 * ⚠ IT CITES AND NEVER RESOLVES. The claim is
 * `languageNamespace: [<module path>, "elixir"]` with `languageNamespacePolicy: "strict-absent"`, so it
 * is read ONLY where the run declares nothing under that target: inside the `elixir` repository itself
 * every one of these names is a project declaration and the claim is never consulted, while in the
 * other four repositories the same call is a statement about the LANGUAGE and nothing else.
 *
 * ⚠ AND IT CITES A MODULE PATH, NOT A SPELLING SHAPE. `Absinthe`, `Phoenix.Socket`, `Mix.Task.run` in a
 * project that uses Mix, `Openssl`… are NOT here: a gem's module and a capitalised identifier are never
 * claimed, which is the decoy the fixtures pin. Erlang's `:atom` modules are a SEPARATE claim (the
 * other half of the language), because they are provided by OTP rather than by this distribution.
 *
 * MEASURED, and this is the reason it exists: 14,558 non-resolved rows over the 1,368-file population
 * have a module path in this set — `calls` 13,132, `instantiates` 977, `references` 222, `mixes_in` 129,
 * `imports` 61, `implements` 13, `overrides` 11, `exports` 13 — and before it the lane had 44
 * verified-external rows out of 93,669.
 *
 * REGENERATE with `.tmp-ex/gen-stdlib-list.mts` (checked in as
 * `validation/m14/fixtures/elixir/tools/gen-stdlib-list.mts`) and paste the output; the list is a
 * snapshot of a language version, so a regeneration is a deliberate act with a diff to read.
 */
/**
 * THE ERLANG HALF OF THE LANGUAGE — the OTP/ERTS modules an Elixir program calls as `:atom`.
 *
 * 👤 MEMBERSHIP RULE: a name is here because **ERTS or OTP provides it** (the `erts`, `kernel`,
 * `stdlib`, `crypto`, `ssl`, `public_key`, `inets`, `compiler`, `tools`, `syntax_tools`, `parsetools`,
 * `debugger`, `observer`, `dialyzer`, `edoc`, `xmerl`, `eunit`, `common_test`, `os_mon`, `sasl`,
 * `runtime_tools` applications), or because it is one of **Elixir's own modules compiled from Erlang**
 * (`:elixir`, `:elixir_module`, `:elixir_config`, … — they ship with this distribution, which is why
 * they are claimed here rather than by the Elixir list).
 *
 * ⚠ THE BOUNDARY IS MEASURED AND IT MATTERS: `:telemetry` (43 rows), `:ranch`, `:json`,
 * `:absinthe_parser`, and a project's own `:my_app.Something` are ERLANG LIBRARIES OR PROJECT CODE and
 * are deliberately ABSENT — the claim would be false for them, so they stay honest gaps. The list was
 * built from the corpus's own unresolved `:atom` roots (118 distinct) with each exclusion written
 * down, not from a memory of OTP.
 *
 * ⚠ IT CITES AND NEVER RESOLVES: `languageNamespace: [<root>, "erlang"]` + `"strict-absent"`, so a
 * project that defines its own Erlang module keeps its own answer, and 3,309 non-resolved rows that
 * name the other half of the language stop reading as "undeclared".
 */
export const ELIXIR_OTP_MODULES: ReadonlySet<string> = new Set([
  ":application", ":beam_lib", ":binary", ":c", ":calendar", ":code", ":compile", ":counters", ":cover",
  ":cprof", ":crypto", ":dialyzer", ":digraph", ":digraph_utils", ":elixir", ":elixir_aliases", ":elixir_bitstring",
  ":elixir_bootstrap", ":elixir_code_server", ":elixir_compiler", ":elixir_config", ":elixir_def",
  ":elixir_dispatch", ":elixir_env", ":elixir_erl", ":elixir_erl_clauses", ":elixir_erl_pass", ":elixir_errors",
  ":elixir_expand", ":elixir_import", ":elixir_interpolation", ":elixir_map", ":elixir_module", ":elixir_overridable",
  ":elixir_quote", ":elixir_rewrite", ":elixir_tokenizer", ":elixir_utils", ":epp", ":eprof", ":erl_anno",
  ":erl_eval", ":erl_expand_records", ":erl_internal", ":erl_parse", ":erl_prim_loader", ":erl_scan",
  ":erl_tar", ":erlang", ":erpc", ":error_handler", ":error_logger", ":ets", ":file", ":filelib",
  ":filename", ":fprof", ":gen", ":gen_event", ":gen_server", ":gen_statem", ":gen_tcp", ":gen_udp",
  ":global", ":httpc", ":inet", ":inet_db", ":inets", ":init", ":io", ":io_lib", ":leex", ":lists",
  ":logger", ":logger_config", ":logger_filters", ":maps", ":math", ":net_adm", ":net_kernel", ":orddict",
  ":ordsets", ":os", ":otp_internal", ":peer", ":persistent_term", ":proc_lib", ":proplists", ":public_key",
  ":queue", ":rand", ":re", ":sets", ":shell", ":ssl", ":string", ":supervisor", ":supervisor_bridge",
  ":sys", ":systools", ":timer", ":tprof", ":trace", ":unicode", ":unicode_util", ":uri_string",
  ":user_drv", ":yecc", ":zip", ":zlib",
])

export const ELIXIR_STDLIB_MODULES: ReadonlySet<string> = new Set([
  "Access", "Agent", "Agent.Server", "Application", "ArgumentError", "ArithmeticError", "Atom", "BadArityError",
  "BadBooleanError", "BadFunctionError", "BadMapError", "Base", "Behaviour", "Bitwise", "Calendar", "Calendar.ISO",
  "Calendar.TimeZoneDatabase", "Calendar.UTCOnlyTimeZoneDatabase", "CaseClauseError", "Code", "Code.Formatter",
  "Code.Fragment", "Code.Identifier", "Code.LoadError", "Code.Normalizer", "Code.Typespec", "Collectable",
  "Collectable.BitString", "Collectable.File.Stream", "Collectable.HashDict", "Collectable.HashSet",
  "Collectable.IO.Stream", "Collectable.List", "Collectable.Map", "Collectable.MapSet", "Collectable.Mix.Shell",
  "CompileError", "CondClauseError", "Config", "Config.Provider", "Config.Reader", "Date", "Date.Range",
  "DateTime", "Dict", "Duration", "DynamicSupervisor", "EEx", "EEx.Compiler", "EEx.Engine", "EEx.SmartEngine",
  "EEx.SyntaxError", "Enum", "Enum.EmptyError", "Enum.OutOfBoundsError", "Enumerable", "Enumerable.Date.Range",
  "Enumerable.File.Stream", "Enumerable.Function", "Enumerable.GenEvent.Stream", "Enumerable.HashDict",
  "Enumerable.HashSet", "Enumerable.IO.Stream", "Enumerable.List", "Enumerable.Map", "Enumerable.MapSet",
  "Enumerable.Range", "Enumerable.Stream", "ErlangError", "ExUnit", "ExUnit.AssertionError", "ExUnit.Assertions",
  "ExUnit.CLIFormatter", "ExUnit.Callbacks", "ExUnit.CaptureIO", "ExUnit.CaptureLog", "ExUnit.CaptureServer",
  "ExUnit.Case", "ExUnit.CaseTemplate", "ExUnit.Diff", "ExUnit.DocTest", "ExUnit.DocTest.Error", "ExUnit.EventManager",
  "ExUnit.FailuresManifest", "ExUnit.Filters", "ExUnit.Formatter", "ExUnit.MultiError", "ExUnit.OnExitHandler",
  "ExUnit.OnExitHandler.Supervisor", "ExUnit.Runner", "ExUnit.RunnerStats", "ExUnit.Server", "ExUnit.Test",
  "ExUnit.TestCase", "ExUnit.TestModule", "ExUnit.TimeoutError", "Exception", "File", "File.CopyError",
  "File.Error", "File.LinkError", "File.RenameError", "File.Stat", "File.Stream", "Float", "Function",
  "FunctionClauseError", "GenEvent", "GenEvent.Stream", "GenServer", "HashDict", "HashSet", "IEx", "IEx.App",
  "IEx.Autocomplete", "IEx.Broker", "IEx.Config", "IEx.Evaluator", "IEx.Helpers", "IEx.History", "IEx.Info",
  "IEx.Info.Any", "IEx.Info.Atom", "IEx.Info.BitString", "IEx.Info.Date", "IEx.Info.Float", "IEx.Info.Function",
  "IEx.Info.Integer", "IEx.Info.List", "IEx.Info.Map", "IEx.Info.PID", "IEx.Info.Port", "IEx.Info.Range",
  "IEx.Info.Reference", "IEx.Info.Tuple", "IEx.Introspection", "IEx.MixListener", "IEx.Pry", "IEx.Server",
  "IO", "IO.ANSI", "IO.ANSI.Docs", "IO.Stream", "IO.StreamError", "Inspect", "Inspect.Algebra", "Inspect.Any",
  "Inspect.Atom", "Inspect.BitString", "Inspect.Date", "Inspect.Date.Range", "Inspect.DateTime", "Inspect.Error",
  "Inspect.Float", "Inspect.Function", "Inspect.HashDict", "Inspect.HashSet", "Inspect.Inspect.Error",
  "Inspect.Integer", "Inspect.List", "Inspect.Map", "Inspect.MapSet", "Inspect.NaiveDateTime", "Inspect.Opts",
  "Inspect.PID", "Inspect.Port", "Inspect.Range", "Inspect.Reference", "Inspect.Regex", "Inspect.Stream",
  "Inspect.Time", "Inspect.Tuple", "Inspect.Version.Requirement", "Integer", "JSON", "JSON.DecodeError",
  "JSON.Encoder", "JSON.Encoder.Atom", "JSON.Encoder.BitString", "JSON.Encoder.Date", "JSON.Encoder.DateTime",
  "JSON.Encoder.Duration", "JSON.Encoder.Float", "JSON.Encoder.Integer", "JSON.Encoder.List", "JSON.Encoder.Map",
  "JSON.Encoder.NaiveDateTime", "JSON.Encoder.Time", "Kernel", "Kernel.CLI", "Kernel.ErrorHandler", "Kernel.LexicalTracker",
  "Kernel.ParallelCompiler", "Kernel.ParallelRequire", "Kernel.SpecialForms", "Kernel.Typespec", "Kernel.TypespecError",
  "Kernel.Utils", "KeyError", "Keyword", "List", "List.Chars", "List.Chars.Atom", "List.Chars.BitString",
  "List.Chars.Float", "List.Chars.Integer", "List.Chars.List", "Logger", "Logger.App", "Logger.Backends.Config",
  "Logger.Backends.Console", "Logger.Backends.Handler", "Logger.Backends.Internal", "Logger.Backends.Supervisor",
  "Logger.Backends.Watcher", "Logger.Formatter", "Logger.Translator", "Logger.Utils", "Macro", "Macro.Env",
  "Map", "MapSet", "MatchError", "MismatchedDelimiterError", "MissingApplicationsError", "Mix", "Mix.AppLoader",
  "Mix.CLI", "Mix.Compilers.Elixir", "Mix.Compilers.Erlang", "Mix.Compilers.Protocol", "Mix.Compilers.Test",
  "Mix.Config", "Mix.Dep", "Mix.Dep.Converger", "Mix.Dep.ElixirSCM", "Mix.Dep.Fetcher", "Mix.Dep.Loader",
  "Mix.Dep.Lock", "Mix.Dep.Umbrella", "Mix.ElixirVersionError", "Mix.Error", "Mix.Generator", "Mix.Hex",
  "Mix.InvalidTaskError", "Mix.Local", "Mix.Local.Installer", "Mix.NoProjectError", "Mix.NoTaskError",
  "Mix.Project", "Mix.ProjectStack", "Mix.PubSub", "Mix.PubSub.Subscriber", "Mix.Rebar", "Mix.Release",
  "Mix.RemoteConverger", "Mix.SCM", "Mix.SCM.Git", "Mix.SCM.Path", "Mix.Shell", "Mix.Shell.IO", "Mix.Shell.Process",
  "Mix.Shell.Quiet", "Mix.State", "Mix.Sync.Lock", "Mix.Sync.PubSub", "Mix.Task", "Mix.Task.Compiler",
  "Mix.Task.Compiler.Diagnostic", "Mix.Tasks.App.Config", "Mix.Tasks.App.Start", "Mix.Tasks.App.Tree",
  "Mix.Tasks.Archive", "Mix.Tasks.Archive.Build", "Mix.Tasks.Archive.Check", "Mix.Tasks.Archive.Install",
  "Mix.Tasks.Archive.Uninstall", "Mix.Tasks.Clean", "Mix.Tasks.Cmd", "Mix.Tasks.Compile", "Mix.Tasks.Compile.All",
  "Mix.Tasks.Compile.App", "Mix.Tasks.Compile.Elixir", "Mix.Tasks.Compile.Erlang", "Mix.Tasks.Compile.Leex",
  "Mix.Tasks.Compile.Protocols", "Mix.Tasks.Compile.Yecc", "Mix.Tasks.Deps", "Mix.Tasks.Deps.Clean",
  "Mix.Tasks.Deps.Compile", "Mix.Tasks.Deps.Get", "Mix.Tasks.Deps.Loadpaths", "Mix.Tasks.Deps.Partition",
  "Mix.Tasks.Deps.Precompile", "Mix.Tasks.Deps.Tree", "Mix.Tasks.Deps.Unlock", "Mix.Tasks.Deps.Update",
  "Mix.Tasks.Do", "Mix.Tasks.Escript", "Mix.Tasks.Escript.Build", "Mix.Tasks.Escript.Install", "Mix.Tasks.Escript.Uninstall",
  "Mix.Tasks.Eval", "Mix.Tasks.Format", "Mix.Tasks.Help", "Mix.Tasks.Iex", "Mix.Tasks.Loadconfig", "Mix.Tasks.Loadpaths",
  "Mix.Tasks.Local", "Mix.Tasks.Local.Hex", "Mix.Tasks.Local.Rebar", "Mix.Tasks.New", "Mix.Tasks.Profile.Cprof",
  "Mix.Tasks.Profile.Eprof", "Mix.Tasks.Profile.Fprof", "Mix.Tasks.Profile.Tprof", "Mix.Tasks.Release",
  "Mix.Tasks.Release.Init", "Mix.Tasks.Run", "Mix.Tasks.Source", "Mix.Tasks.Test", "Mix.Tasks.Test.Coverage",
  "Mix.Tasks.WillRecompile", "Mix.Tasks.Xref", "Mix.TasksServer", "Mix.Utils", "Module", "Module.Behaviour",
  "Module.ParallelChecker", "Module.Types", "Module.Types.Apply", "Module.Types.Descr", "Module.Types.Expr",
  "Module.Types.Helpers", "Module.Types.Of", "Module.Types.Pattern", "Module.Types.Traverse", "NaiveDateTime",
  "Node", "OptionParser", "OptionParser.ParseError", "PartitionSupervisor", "Path", "Path.Wildcard",
  "Port", "Process", "Protocol", "Protocol.UndefinedError", "Range", "Record", "Record.Extractor", "Regex",
  "Regex.CompileError", "Registry", "Registry.Partition", "Registry.Supervisor", "RuntimeError", "Set",
  "Stream", "Stream.Reducers", "String", "String.Chars", "String.Chars.Atom", "String.Chars.BitString",
  "String.Chars.Date", "String.Chars.DateTime", "String.Chars.Float", "String.Chars.Integer", "String.Chars.List",
  "String.Chars.NaiveDateTime", "String.Chars.Time", "String.Chars.URI", "String.Chars.Version", "String.Chars.Version.Requirement",
  "StringIO", "Supervisor", "Supervisor.Default", "Supervisor.Spec", "SyntaxError", "System", "System.EnvError",
  "System.SignalHandler", "SystemLimitError", "Task", "Task.Supervised", "Task.Supervisor", "Time", "TokenMissingError",
  "TryClauseError", "Tuple", "URI", "URI.Error", "UndefinedFunctionError", "UnicodeConversionError",
  "Version", "Version.InvalidRequirementError", "Version.InvalidVersionError", "Version.Parser", "Version.Requirement",
  "WithClauseError",
])

const EXPORTED_KINDS = new Set<string>([
  ASTEngine.SymbolKind.Module,
  ASTEngine.SymbolKind.Interface,
  ASTEngine.SymbolKind.Class,
  ASTEngine.SymbolKind.Struct,
  ASTEngine.SymbolKind.Function,
  ASTEngine.SymbolKind.Method,
  ASTEngine.SymbolKind.Macro,
  ASTEngine.SymbolKind.Type,
])

// ELX-ONTOLOGY-VOCAB  — the evidence class each
// label claims when its emitting site does not name one. The vocabulary is the
// WAVE/TIER set the rest of the corpus pins: `structural` for an edge read off
// declaration nodes, `reference_qualified` for a target resolved through a
// name, `import_based` for a module-dependency directive, `usage_contextual`
// for a claim checked against a declared set, `inferred` below the floor.
//
// WHY THIS REPLACED THE PER-LANE SPELLINGS. Three generations of this lane's own
// fixtures disagreed about one field: `syntactic_declaration` (the pre-wave
// spelling), the tier names below, and per-construct names
// (`public_visibility`, `import_directive`, `module_directive`,
// `import_resolved_call`, `defoverridable_marker`). Measured across the corpus
// before choosing: `exports -> structural` is pinned by 23 lanes / 103 rows and
// `imports -> import_based` by 122 rows, while `public_visibility` appears in
// exactly two elixir fixtures and nowhere else, and the two 2026-10-04 elixir
// waves (analyzer/ELIXIR4, analyzer/ELIXIR_EXPORTS2) independently compute the
// same tier names. So the corpus spelling wins and the per-construct generation
// is retired with its EX-EX rulings kept in the fixtures' rationales.
//
// A site that names its OWN class keeps doing so — those are deliberate and
// pinned by passing fixtures: the `use` mixin row is `structural` (,
// "the evidence is syntax, not context"), and the member-field read is
// `struct_field_read` at 0.9 / `usage_contextual` at 0.7 so the two claims stay
// countable apart ().
const DEFAULT_EVIDENCE_CLASS: Record<string, string> = {
  contains: "structural",
  exports: "structural",
  implements: "structural",
  instantiates: "structural",
  overrides: "structural",
  extends: "structural",
  imports: "import_based",
  references: "reference_qualified",
  // A `calls` edge's class depends on the CALLEE'S SPELLING (`Mod.fun` was read
  // off a dot node and resolved through the alias table; a bare `f(...)` is
  // checked against the module's declared set), which a table cannot see —
  // `evidenceClassFor` splits it.
  calls: "usage_contextual",
  uses: "usage_contextual",
}

function evidenceClassFor(type: ASTEngine.RelationshipType, confidence: number, target: string): string {
  if (String(type) === "calls") return target.indexOf(".") !== -1 ? "reference_qualified" : "usage_contextual"
  return DEFAULT_EVIDENCE_CLASS[String(type)] ?? (confidence >= 0.85 ? "structural" : "inferred")
}

interface Scope {
  node: Node
  name: string
  kind: ASTEngine.SymbolKind
  // ELIXIR_FIX2-P6 — a module whose NAME could not be derived from an `alias`
  // (`defmodule name do`, `defmodule Module.concat(A, B) do`). The scope exists
  // so the walk keeps the right nesting, but nothing inside it may be attributed
  // to the ENCLOSING module: `name` is deliberately kept as the enclosing name
  // so every existing derivation (symbol identity, scope identity, alias frames)
  // is untouched, and `unnamedModule` is what the symbol and edge passes read.
  unnamedModule?: boolean
  // Branches counted while this scope was innermost (ELXD15) — written to
  // the scope's symbol on exit as 1 + count (multi-clause takes the max).
  complexity: number
  symbol?: ASTEngine.UniversalSymbol
  // W23-E1: the alias map of the ENCLOSING frame at entry — restored on
  // scope exit, so alias registrations are lexical (child frames are
  // Object.create(parent) chains; writes land in the innermost map, reads
  // walk the chain). Explicit `alias` directives never leak to siblings;
  // a nested module's implied alias dies with its enclosing frame.
  savedAliases?: Record<string, string>
}

// Call-target keywords that are decision points in this grammar. Each fires
// only when a `call` node's identifier matches (verified against the pinned
// grammar's emitted shapes). `try`/`rescue`/`catch`/`after`/`else` are NOT
// call targets — they parse as *_block node types and are counted separately
// in the walk (see the rescue_block/catch_block/after_block/else_block and
// stab_clause branches).
// Object.create(null) (adversarial X11): a plain `{}` here answered
// `["toString"]`/`["valueOf"]`/`["constructor"]` from Object.prototype — a
// function named `toString` inflated cyclomatic complexity on every call
// (measured A/B, Clojure F5-2 class).
const complexityNodes: Record<string, boolean> = (function(){ const r: Record<string, boolean> = Object.create(null); const arr = ["if", "unless", "case", "cond", "receive", "with", "for", "def", "defp", "defmacro", "defmacrop"]; for(let i=0;i<arr.length;i++) r[arr[i]] = true; return r; })();

// Function-definition constructs. The signature call nested in their
// `arguments` is the declaration head — never a runtime call. defdelegate
// defines a public function (optionally renamed via `as:`); defguard/
// defguardp define guard macros.
const DEF_CONSTRUCTS = new Set(["def", "defp", "defmacro", "defmacrop", "defdelegate", "defguard", "defguardp"])
// Module directives — handled as dependencies, never as runtime calls.
const DIRECTIVES = new Set(["use", "import", "alias", "require"])

// EX-A17: the attributes whose VALUE is a declaration, not a call site. A
// docstring is text, a typespec's `%Duration{}` is a TYPE reference, and
// @behaviour/@derive/@deprecated are compile-time contracts. Every other
// attribute value is CODE (see isInDeclarationAttributeValue).
const DECLARATION_ATTRIBUTES = new Set([
  "moduledoc", "doc", "spec", "type", "typep", "opaque", "callback", "macrocallback",
  "optional_callbacks", "behaviour", "behavior", "derive", "deprecated",
])
// Elixir language special forms / control-flow constructs. A `call` whose
// target is one of these is syntax, not a function invocation.
const SPECIAL_FORMS = new Set([
  "if", "unless", "case", "cond", "receive", "for", "with",
  "try", "rescue", "catch", "after", "else",
  "quote", "unquote", "super", "raise", "throw", "exit", "fn", "do",
])
// Kernel-module builtins. Following the FP-family precedent (Clojure core
// builtins produce no calls edges), Kernel functions are excluded — they are
// available in every module and add pure noise to the call graph. The set
// covers every call-shaped auto-import (ELXD16 audited the full Kernel
// surface against both corpora: match?/is_nil/tap/then/dbg and friends were
// previously leaking top-level phantoms like `calls Global->match?`).
// Operators (and/or/&&/||/|>/=), unary `not`/`!`, and discussed-in-EX-D2
// special forms never reach this set (they are not call nodes).
const KERNEL_FUNCTIONS = new Set([
  "length", "hd", "tl", "elem", "put_elem", "map_size", "tuple_size",
  "byte_size", "bit_size", "div", "rem", "abs", "round", "trunc", "ceil", "floor", "min", "max",
  "is_atom", "is_binary", "is_bitstring", "is_boolean", "is_float", "is_function",
  "is_integer", "is_list", "is_map", "is_map_key", "is_number", "is_pid", "is_port",
  "is_reference", "is_tuple", "is_nil", "is_struct", "is_exception",
  "map_get", "to_string", "inspect", "apply", "self",
  "send", "send_after", "spawn", "spawn_link", "spawn_monitor", "make_ref",
  "node", "put_in", "get_in", "update_in", "get_and_update_in", "pop_in",
  "struct", "struct!", "binary_part", "binding", "tap", "then", "dbg",
  "tuple_to_list", "list_to_tuple", "atom_to_binary", "binary_to_atom",
  "term_to_binary", "binary_to_term", "process_flag", "sleep", "yield",
  "match?", "function_exported?", "macro_exported?", "reraise",
])

export class RealElixirAnalyzer implements ASTEngine.LanguageAnalyzer {
  analyze(rootNode: Node, content: string, filePath: string, context?: { projectRoot?: string }): ASTEngine.ParseResult {
    this.currentFilePath = filePath
    this.currentProjectRoot = context?.projectRoot ?? null
    const ctx: ElixirContext = {
        symbols: [], relationships: [], imports: [], exports: [], errors: [],
        patterns: {}, frameworks: {}, content,
        // W23-E1: alias frames are prototype CHAINS (Object.create(parent));
        // the null-prototype root makes chain lookups pollution-safe.
        aliases: Object.create(null), functionHeads: {}, pendingDoc: undefined, importList: [], callbackSpecs: {}, optionalCallbacks: {},
        symbolByName: new Map(), seenRels: new Set(),
        overridableNames: new Map(), overridableModules: new Map(), overridable: new Map(), lastDeclLine: new Map(), moduleUses: new Map(),
        pendingImpl: undefined, moduleBehaviours: {}, moduleCallbacks: {},
        usesCandidates: [], mapBoundByScope: new Map(), structBoundByScope: new Map(), usesVerified: 0, usesContextual: 0, usesOwnerProven: 0, rendersEmitted: 0, renderUnconfirmed: 0, partOfEmitted: 0, mapKeyReceiverDropped: 0,
    }
    const scopeStack: Scope[] = []
    const stack: { node: Node; isExit?: boolean }[] = [{ node: rootNode }]
    let cyclomaticComplexity = 1

    while (stack.length > 0) {
      const { node, isExit } = stack.pop()!

      if (isExit) {
        if (scopeStack.length > 0 && scopeStack[scopeStack.length - 1].node === node) {
          const sc = scopeStack.pop()!
          // ELXD15: per-symbol complexity write-out (max across merged heads).
          if (sc.symbol) sc.symbol.complexity = Math.max(sc.symbol.complexity ?? 1, sc.complexity + 1)
          // W23-E1: leave the frame's alias scope — restore the ENCLOSING
          // map BEFORE the implied registration below, so the automatic
          // last-segment alias goes live in the enclosing scope only.
          if (sc.savedAliases) ctx.aliases = sc.savedAliases
          // EX-L5 (CLJ1-session correction; F5 falsifier: the elixir lane's
          // MISSING edge `Registry.Supervisor -> Supervisor`): the automatic
          // last-segment alias (`defmodule A.B` means `B` names A.B) goes
          // live in the ENCLOSING scope when the definition CLOSES — never
          // inside the module's own body. Kernel.defmodule docs: the alias
          // allows access "in the same lexical scope where it's defined (the
          // Foo module)"; stdlib proof: `Task.Supervisor` and
          // `Registry.Supervisor` bodies do `use Supervisor` and MUST
          // resolve the external Supervisor (self-resolution would be
          // circular; the stdlib compiles). Entry-time registration
          // resolved the body's own references to the module itself, and the
          // ELXD8 self-directive guard then silently dropped `use
          // Supervisor` — the F5 differential caught it as the lane's only
          // MISSING edge.
          if ((sc.kind === ASTEngine.SymbolKind.Module || sc.kind === ASTEngine.SymbolKind.Interface) && sc.name) {
            const implied = sc.name.split(".").pop()
            if (implied && !ctx.aliases[implied]) ctx.aliases[implied] = sc.name
          }
        }
        continue
      }

      if (node.hasError || node.isMissing) {
        if (node.type === "ERROR" || node.type === "MISSING") {
          ctx.errors.push({ message: `Syntax ${node.type} detected.`, range: this.nodeToRange(node), severity: "warning" })
        }
      }

      let pushedScope = false
      const currentScope = scopeStack.length > 0 ? scopeStack[scopeStack.length - 1] : undefined

      if (node.type === "call") {
         const targetNode = this.findChild(node, (c) => c?.type === "identifier" || c?.type === "dot")
         const t = targetNode?.text || ""
         // Quoted code is data, not decisions (ELXD22) — a `quote do if ...`
         // must not inflate the file or the enclosing macro's complexity.
         if (complexityNodes[t] && !this.isInQuotedCode(node)) {
           cyclomaticComplexity++
           if (scopeStack.length > 0) scopeStack[scopeStack.length - 1].complexity++
         }

         if (t) {
            if (this.isInQuotedCode(node)) {
              // M12.23 quote-as-data: everything inside a `quote do ... end`
              // block is macro-generated data, never executable module code.
              // No symbols, no call edges, no directives — Clojure's quoted-
              // data negative-fixture analog for Elixir.
            } else if (t === "defmodule") {
              pushedScope = this.processModule(node, ctx, currentScope, scopeStack)
            } else if (DEF_CONSTRUCTS.has(t)) {
              pushedScope = this.processFunction(node, t, ctx, currentScope, scopeStack)
            } else if (t === "defprotocol") {
              pushedScope = this.processProtocol(node, ctx, currentScope, scopeStack)
            } else if (t === "defimpl") {
              pushedScope = this.processImpl(node, ctx, currentScope, scopeStack)
            } else if (t === "defstruct" || t === "defexception") {
              // defexception defines an exception struct with defstruct-
              // identical field semantics (ELXD10) — same symbol+field path
              // (the isDefHead/isInAttribute/isInQuotedCode guard inside
              // processStruct covers `defmacro defexception` heads too).
              this.processStruct(node, ctx, currentScope)
            } else if (DIRECTIVES.has(t)) {
              this.processDirective(node, t, ctx, currentScope, scopeStack)
            } else if (t === "defoverridable") {
              // ELIXIR_FIX2-O1: the language's override-point marker. Recorded,
              // not declared — it creates no symbol. Two shapes, both measured
              // on the corpus (26 sites / 14 files):
              //   defoverridable child_spec: 1, code_change: 3   -> named funcs
              //   defoverridable EEx.Engine                       -> a whole module
              // A quoted block is excluded: `defoverridable` inside a
              // __using__ TEMPLATE describes the module that USES the template,
              // which is not this module and is not in this file.
              this.recordOverridable(node, ctx, currentScope)
            } else if (t === "case" || t === "cond" || t === "receive" || t === "match") {
              // case/cond/receive are call-shaped in this grammar (call with
              // identifier target + do_block) — pattern constructs, not calls.
              ctx.patterns["Pattern Matching"] = true
              if (t === "receive") ctx.patterns["Actor Model (OTP)"] = true
            } else if (t === "struct" || t === "struct!" || t === "raise" || t === "reraise") {
              // struct(User, attrs) / struct!(__MODULE__, attrs) construct
              // the named type (ELXD19) — an instantiates edge, never a call.
              // EX-A9: `raise Mod` / `raise Mod, "msg"` / `reraise Mod, stack`
              // is the SAME construction through the exception entry point —
              // Kernel.raise/2 calls `Mod.exception([])`, which builds `%Mod{}`
              // — so it emits the same instantiates edge and never a call
              // (raise/reraise stay in SPECIAL_FORMS, so the call half of this
              // branch is still skipped for them). Measured 401 alias-named
              // `raise` sites in 200 files of elixir@024beb1b carrying no
              // dependency edge at all: an exception struct that a module
              // raises is exactly as much a dependency as one it writes
              // literally, and the defexception struct symbol already existed.
              // Dynamic first args stay silent (no static target to name):
              // `raise "boom"`, `raise err` (a bound exception), `raise` with a
              // computed module are all unnameable, not dropped names.
              if (!this.isInDeclarationAttributeValue(node) && !this.isDefHead(node)) {
                const structArgs = this.findChild(node, (c) => c?.type === "arguments")
                const first = structArgs && structArgs.namedChildCount > 0 ? structArgs.namedChild(0) : undefined
                if (first?.type === "alias") this.recordInstantiates(this.resolveAlias(first.text, ctx), ctx, currentScope, first.startPosition.row + 1)
                else if (first?.type === "identifier" && first.text === "__MODULE__") {
                  let modScope: string | undefined
                  for (let i = scopeStack.length - 1; i >= 0; i--) {
                    const k = scopeStack[i].kind
                    if (k === ASTEngine.SymbolKind.Module || k === ASTEngine.SymbolKind.Interface) { modScope = scopeStack[i].name; break }
                  }
                  if (modScope) this.recordInstantiates(modScope, ctx, currentScope, first.startPosition.row + 1)
                }
              }
            } else {
                if (t === "send" || t === "send_after") {
                  ctx.patterns["Actor Model (OTP)"] = true
                  ctx.patterns["Message Passing"] = true
                } else if (t === "spawn" || t === "spawn_link" || t === "spawn_monitor" || t === "Task.async" || t === "Task.start" || t === "Task.start_link" || t === "Agent.start" || t === "Agent.start_link") {
                  ctx.patterns["Actor Model (OTP)"] = true
                  ctx.patterns["Process Spawning"] = true
                }
                // ELIXIR_FIX2-U1: a MEMBER FIELD READ is `uses`, not silence.
                  //
                  // Measured tree shape (tree-sitter-elixir 0.3.5): `user.name`
                  // parses as a `call` whose target is a `dot` and which has NO
                  // `arguments` child — the same node shape as a zero-arity
                  // remote call. `isMemberAccess` (ELXD18) separates the two by
                  // the receiver's first character: lowercase = a variable, so
                  // this is a field read; uppercase = a module, so it is a real
                  // remote reference and the `calls` edge below owns it. Before
                  // this branch the field read produced NOTHING at all.
                  //
                  // Why `uses` and not `references`: the family contract for
                  // `uses` is a member/selector READ that is not an invocation.
                  // Go publishes selector field access at 0.7 and states the
                  // skip rule verbatim — "Selectors that are the callee of a
                  // call_expression are skipped (the calls edge handles them)";
                  // Erlang publishes a record member read; Clojure publishes
                  // `.-field` and never `calls`. Elixir's field read is that
                  // same thing, and Elixir already has no other home for it:
                  // the struct field is a `Property` reachable only through
                  // `contains`, which is ownership, not use.
                  //
                  // Measured: 2,244 sites in 182 of 601 corpus files. Excluded,
                  // with reasons: a quoted block (data, not code), a def
                  // signature head, a DECLARATION attribute's value, and a
                  // `->` pattern position (a pattern is not an evaluation —
                  // ER-D7's rule, "a head pattern emits nothing").
                  const memberLeaf = this.memberReadLeaf(node)
                  if (memberLeaf && !this.isDefHead(node) && !this.isInDeclarationAttributeValue(node) && !this.isPatternPosition(node)) {
                    // EX-EX3: STAGED, not published here — the gate is the FILE's
                    // declared struct fields and a struct may be declared later in
                    // the file than the read, so the verdict is not available yet.
                    // The two gates that need the walk to be over (the declared-
                    // field gate and the map-bound-receiver gate) are applied at
                    // the resolution step in `analyze`. The line is the dot node's
                    // own line, so a chain's intermediate and leaf reads both
                    // report the line their text sits on.
                    ctx.usesCandidates.push({
                      source: currentScope?.name || "Global", field: memberLeaf.leaf, receiver: memberLeaf.receiver,
                      line: targetNode ? targetNode.startPosition.row + 1 : node.startPosition.row + 1,
                    })
                  } else if (!this.shouldSkipCall(node, t) && !this.isPipeStep(node) && !this.isCaptureHead(node)) {
                  // EX-A13: the marker is only reachable for the QUALIFIED spawn
                  // forms. `send`/`send_after`/`spawn`/`spawn_link`/`spawn_monitor`
                  // are Kernel auto-imports, so the EX-D2 exclusion drops them a
                  // few lines below and the `isMessagePass`/`isSend` flags this
                  // branch used to build for them could NEVER reach an edge — a
                  // dead store that read as a live payload. Measured, not assumed:
                  // a probe file with `send(pid, :hi)` emits zero relationships
                  // while `Task.async/1` and `Agent.start_link/1` (qualified, not
                  // Kernel) emit `isProcessSpawn`. Message passing survives as the
                  // file-level `Message Passing` pattern, which IS pinned
                  // (fixture otp-messaging).
                  let meta: any = {}
                  if (t === "Task.async" || t === "Task.start" || t === "Task.start_link" || t === "Agent.start" || t === "Agent.start_link") meta = { isProcessSpawn: true }
                  // : the callee name-bearing node's line + the call's arity.
                  const callArgs = this.findChild(node, (c) => c?.type === "arguments")
                  this.recordCall(t, ctx, currentScope, this.enclosingDeclaredScope(scopeStack), meta, targetNode ? targetNode.startPosition.row + 1 : node.startPosition.row + 1, callArgs ? callArgs.namedChildCount : 0)
                }
            }
         }
      } else if (node.type === "map") {
        // Struct literal: %StructName{...} — the construction site. Only an
        // alias-backed struct (not %{} or %__MODULE__{}) is an instantiation,
        // and only in executable position (never a def signature or attribute).
        const structChild = this.findChild(node, (c) => c?.type === "struct")
        const aliasChild = structChild ? this.findChild(structChild, (c) => c?.type === "alias") : undefined
        if (aliasChild?.text && !this.isInQuotedCode(node) && !this.isDefHead(node) && !this.isInDeclarationAttributeValue(node) && !this.isPatternPosition(node)) {
          this.recordInstantiates(this.resolveAlias(aliasChild.text, ctx), ctx, currentScope, aliasChild.startPosition.row + 1)
        } else if (!aliasChild && !this.isInQuotedCode(node) && !this.isDefHead(node) && !this.isInDeclarationAttributeValue(node) && !this.isPatternPosition(node)) {
          // %__MODULE__{}: self-construction of the lexically enclosing
          // module (ELXD12). The struct head is an identifier, not an alias;
          // resolve to the nearest module/interface scope (a function scope
          // is never the target — __MODULE__ is the module itself).
          const selfChild = structChild ? this.findChild(structChild, (c) => c?.type === "identifier" && c.text === "__MODULE__") : undefined
          if (selfChild) {
            let modScope: string | undefined
            for (let i = scopeStack.length - 1; i >= 0; i--) {
              const k = scopeStack[i].kind
              if (k === ASTEngine.SymbolKind.Module || k === ASTEngine.SymbolKind.Interface) { modScope = scopeStack[i].name; break }
            }
            if (modScope) this.recordInstantiates(modScope, ctx, currentScope, selfChild.startPosition.row + 1)
          }
        }
      } else if (node.type === "unary_operator" && node.child(0)?.text === "@" && !this.isInQuotedCode(node)) {
        // Module attribute: @name value. The attribute itself is never a call.
        const attrCall = node.child(1)
        const attrCallId = attrCall?.type === "call" ? this.findChild(attrCall, (c) => c?.type === "identifier") : undefined
        const attrName = attrCallId?.text || (attrCall?.type !== "call" ? attrCall?.text || "" : "")
        if (attrName === "moduledoc" || attrName === "doc") ctx.patterns["Documentation"] = true
        if (attrName === "spec" || attrName === "type" || attrName === "typep" || attrName === "opaque") ctx.patterns["Typespecs"] = true
        if (attrName === "callback" || attrName === "macrocallback" || attrName === "optional_callbacks") {
          ctx.patterns["Behaviours"] = true
          // EX-A14: a typed callback is a DECLARATION of a function — the same
          // kind of published fact as @type (which already emits a Type symbol),
          // and it was emitting NOTHING but a pattern flag: 165 sites in a
          // 100-file sample of elixir+phoenix+ash, 98 in a 171-file
          // ecto_sql+ecto+wallaby sample, 0 covered by a symbol. A module may
          // declare a callback with no `def` at all (a behaviour surface), in
          // which case the callback existed nowhere in the index.
          if (attrCallId && (attrCallId.text === "callback" || attrCallId.text === "macrocallback")) {
            const argsNode = this.findChild(attrCall!, (c) => c?.type === "arguments")
            // Find the `::` operator EXPLICITLY, not the first binary_operator: a
            // typespec may carry a `when` constraint
            // (`@callback get_and_update(d, k, f) :: {…} when c: v`), and taking
            // the first binary operator whichever it is picked the `when` side —
            // so a constrained callback published no symbol at all (found by the
            // declaration census on elixir's own access.ex:187).
            // The `when` constraint WRAPS the `::` expression
            // (`@callback pop(d, k) :: {…} when d: container` parses as one
            // binary_operator whose operator is `when` and whose LEFT side is the
            // `::`), so the search descends: depth-bounded, and only through
            // binary operators, which is where a typespec's shape lives.
            const findTypeOp = (n: Node | null, depth = 0): Node | null => {
                if (!n || depth > 4) return null
                if (n.type === "binary_operator" && n.child(1)?.text === "::") return n
                for (let i = 0; i < n.childCount; i++) {
                    const c = n.child(i)
                    if (c && c.type === "binary_operator") { const hit = findTypeOp(c, depth + 1); if (hit) return hit }
                }
                return null
            }
            const binOp = findTypeOp(argsNode)
            // `@callback fetch(t, key) :: …` — the declared name is the `::`
            // LEFT side, identifier or call head (the EX2-U4 rule, reused).
            // A spec written without a `::` (a bare `@callback load(t)`) is not
            // a typespec declaration; it stays silent rather than guessing.
            let lhs: Node | null = null
            if (binOp) {
              const left = binOp.child(0)
              if (left?.type === "identifier") lhs = left
              else if (left?.type === "call") lhs = this.findChild(left, (c) => c?.type === "identifier")
            }
            if (lhs?.text) {
              let arity = 0
              if (binOp) {
                const left = binOp.child(0)
                if (left?.type === "call") {
                  for (let i = 0; i < left.childCount; i++) { const c = left.child(i); if (c && c.type === "arguments") arity = c.namedChildCount }
                }
              }
              // the owner is the nearest module/interface scope: a callback
              // declared inside a def belongs to the module, not the function
              let ownerName = ""
              let ownerKind: ASTEngine.SymbolKind | undefined
              for (let i = scopeStack.length - 1; i >= 0; i--) {
                const k = scopeStack[i].kind
                if (k === ASTEngine.SymbolKind.Module || k === ASTEngine.SymbolKind.Interface) { ownerName = scopeStack[i].name; ownerKind = k; break }
              }
              const specText = this.nodeToRange(binOp ?? node) && (binOp ? binOp.text : node.text)
              const key = `${ownerName}/${lhs.text}/${arity}`
              ctx.callbackSpecs[key] = specText
              // EX-EX5: the declared callback names, per owner, for the
              // `@impl` narrowing rule (see the `impl` attribute block).
              if (ownerName) ctx.moduleCallbacks[ownerName] = [...(ctx.moduleCallbacks[ownerName] ?? []), lhs.text]
              const existing = ctx.symbols.find((sym) => sym.name === lhs!.text && (sym.ownerName ?? sym.scope ?? "") === ownerName && sym.metadata?.arity === arity)
              if (existing) {
                // the sibling `def size(x)`: complete the ONE method with its
                // typed spec rather than minting a second symbol for it.
                // Declaration-ness is NOT decided here — a bodiless protocol
                // head is a declaration and a `def … do … end` implementation is
                // not, and only the DEF knows which it is (processFunction
                // applies its own verdict, clearing the flag when a body exists).
                existing.metadata = { ...existing.metadata, callbackSpec: specText, isCallbackDeclaration: true, ...(attrCallId.text === "macrocallback" ? { isMacroCallback: true } : {}) }
                if (existing.isDeclaration) existing.metadata.isDeclaration = true
                // EX-D16 parity: the typed spec is part of the declaration
                // surface, so the symbol's extent grows to cover it — the same
                // "first..last of everything this symbol is" rule the clause
                // merge applies. `clauseRanges` is NOT touched: a callback is a
                // declaration, not a clause.
                this.extendRange(existing, this.nodeToRange(node))
              } else {
                const isMethod = ownerKind === ASTEngine.SymbolKind.Interface || ownerKind === ASTEngine.SymbolKind.Class
                const cbSym: ASTEngine.UniversalSymbol = {
                  name: lhs.text,
                  kind: isMethod ? ASTEngine.SymbolKind.Method : ASTEngine.SymbolKind.Function,
                  range: this.nodeToRange(node),
                  scope: ownerName,
                  ownerName: ownerName || undefined,
                  ownerKind,
                  visibility: "public",
                  isDeclaration: true,
                  metadata: {
                    elixirSpecific: true, isCallback: true, isBodylessDeclaration: true, isDeclaration: true, arity, heads: 0, clauseRanges: [],
                    ...(attrCallId.text === "macrocallback" ? { isMacroCallback: true } : {}),
                    callbackSpec: specText, hasCallbackSpec: true,
                  },
                }
                ctx.symbols.push(cbSym)
                // Share the function merge key (`owner.name/arity`, the same
                // spelling processFunction builds), so a `def` of the same
                // callback later in the module COMPLETES this symbol instead of
                // minting a second one for the same function. Without it, a
                // module with `@callback load(t)` + `def load(x)` published two
                // `load` symbols — a duplicate the index's
                // `${fileId}:${name}:${startLine}` ids could not even keep apart.
                if (ownerName) ctx.functionHeads[`${ownerName}.${lhs.text}/${arity}`] = cbSym
              }
            }
          } else if (attrCallId && attrCallId.text === "optional_callbacks") {
            // `@optional_callbacks after_begin: 0, before_commit: 0` names the
            // callbacks an implementation MAY omit. It declares nothing new, so
            // it annotates: the names ride the owning protocol/module's
            // metadata and stamp the matching members.
            const argsNode = this.findChild(attrCall!, (c) => c?.type === "arguments")
            const names: string[] = []
            // Two shapes carry the names: the bare keyword form
            // (`@optional_callbacks after_begin: 0`) and a LIST of keywords
            // (`@optional_callbacks [path: 1, filename: 1]` — ash uses this one,
            // and the first version of this branch read only the bare form, so
            // the list form annotated nothing).
            const keywordGroups: Node[] = []
            if (argsNode) {
              for (const c of this.filterChildren(argsNode, (x) => x?.type === "keywords" || x?.type === "list")) {
                if (c.type === "keywords") { keywordGroups.push(c); continue }
                for (const inner of this.filterChildren(c, (x) => x?.type === "keywords" || x?.type === "pair")) keywordGroups.push(inner)
              }
            }
            for (const grp of keywordGroups) {
              for (let j = 0; j < grp.namedChildCount; j++) {
                const pair = grp.namedChild(j)
                if (!pair || pair.type !== "pair") continue
                const kw = this.findChild(pair, (c) => c?.type === "keyword" || c?.type === "quoted_keyword")
                if (kw?.text) names.push(this.stripAfterColon(this.stripQuotes(kw.text)))
              }
            }
            let ownerName = ""
            for (let i = scopeStack.length - 1; i >= 0; i--) {
              const k = scopeStack[i].kind
              if (k === ASTEngine.SymbolKind.Module || k === ASTEngine.SymbolKind.Interface) { ownerName = scopeStack[i].name; break }
            }
            if (names.length > 0 && ownerName) {
              ctx.optionalCallbacks[ownerName] = [...(ctx.optionalCallbacks[ownerName] ?? []), ...names]
              const ownerSym = ctx.symbolByName.get(ownerName)
              if (ownerSym) ownerSym.metadata = { ...ownerSym.metadata, optionalCallbacks: [...(ownerSym.metadata?.optionalCallbacks ?? []), ...names] }
            }
          }
        }
        // @type name :: ... — type aliases are declaration-site symbols (Type
        // kind), mirroring Erlang -type handling. M11.11 universal contract.
        if (attrCallId && (attrCallId.text === "type" || attrCallId.text === "typep" || attrCallId.text === "opaque")) {
          const argsNode = this.findChild(attrCall!, (c) => c?.type === "arguments")
          const binOp = argsNode ? this.findChild(argsNode, (c) => c?.type === "binary_operator") : undefined
          // EX2-U4: the declared name is the LEFT side of `name :: type` —
          // an identifier (`@type t :: …`) or a call head (`@type t(a) :: …`,
          // `@type days() :: …`; parameterized and empty-paren forms both
          // parse the LHS as a `call` whose first identifier is the name).
          // Scanning the whole operator for any identifier picked the RIGHT
          // side when it was an identifier (`@typep pt(b) :: b` fabricated a
          // Type symbol named `b`) and dropped every declaration whose RHS
          // was a composite — 19 missing + 4 fabricated on the pinned elixir
          // corpus (paramcheck).
          let typeNameNode: Node | null = null
          if (binOp) {
            const lhs = binOp.child(0)
            if (lhs?.type === "identifier") typeNameNode = lhs
            else if (lhs?.type === "call") typeNameNode = this.findChild(lhs, (c) => c?.type === "identifier")
          } else if (argsNode) {
            typeNameNode = this.findChild(argsNode, (c) => c?.type === "identifier")
          }
          if (typeNameNode?.text) {
            // ELIXIR_FIX2-V1: `@typep` is Elixir's PRIVATE type alias — it is
            // not part of the module's published surface, exactly as `defp` is
            // not callable by name from another module. The analyzer published
            // every type alias as `public`, so the flag could not carry the one
            // distinction Elixir makes here. Measured 41 `@typep` sites in 12
            // corpus files, all of which this had marked public.
            const isPrivateAlias = attrCallId.text === "typep"
            ctx.symbols.push({ name: typeNameNode.text, kind: ASTEngine.SymbolKind.Type, range: this.nodeToRange(node), ownerName: currentScope?.unnamedModule ? undefined : currentScope?.name, ownerKind: currentScope?.unnamedModule ? undefined : currentScope?.kind, scope: currentScope?.unnamedModule ? "" : (currentScope?.name || ""), visibility: isPrivateAlias ? "private" : "public", metadata: { elixirSpecific: true, isTypeSpec: true, ...(isPrivateAlias ? { isPrivateTypeAlias: true } : {}), ...(currentScope?.unnamedModule ? { elixirOwnerUnknown: "un-nameable enclosing defmodule/defprotocol" } : {}) } })
          }
        }
        if (attrName === "behaviour" || attrName === "behavior") {
          const argsNode = attrCall?.type === "call" ? this.findChild(attrCall, (c) => c?.type === "arguments") : undefined
          const first = argsNode && argsNode.namedChildCount > 0 ? argsNode.namedChild(0) : undefined
          let bhvRaw = first ? this.stripQuotes(first.text).trim() : ""
          // W23 (review finding, fixture behaviour-atom): the ATOM form
          // (`@behaviour :gen_server`) kept its leading colon in the target —
          // the colon is syntax, not part of the behaviour's identity, and
          // the alias form never carried it.
          if (bhvRaw.startsWith(":")) bhvRaw = bhvRaw.slice(1)
          const bhv = bhvRaw ? this.resolveAlias(bhvRaw, ctx) : ""
          if (bhv) {
            this.pushRel(ctx, currentScope?.name || "Global", bhv, ASTEngine.RelationshipType.Implements, 0.9, { reasonCode: "elixir_behaviour_attribute", ...this.elixirStdlibClaim(bhv) }, first ? first.startPosition.row + 1 : node.startPosition.row + 1)
            // EX-EX5: the same list, kept per module for the `@impl` resolution
            // below — a behaviour attribute is exactly what makes the NEXT
            // definition's `@impl` nameable without guessing.
            if (currentScope) ctx.moduleBehaviours[currentScope.name] = [...(ctx.moduleBehaviours[currentScope.name] ?? []), bhv]
          }
        }
        if (attrName === "impl") {
          // EX-EX5 (`@impl` is Elixir's `@Override`): it asserts that the NEXT
          // definition implements a callback declared by a behaviour or protocol,
          // and Elixir warns when that claim is false. The lane emitted nothing —
          // 286 live `@impl` sites in 97 of 568 corpus files, 217 in a module
          // whose behaviour is statically known. The contract is RESOLVED, never
          // guessed, in this order:
          //   1. `@impl SomeProtocol` names it outright (CORPUS 5 sites).
          //   2. an enclosing `defimpl Proto` names it (1 site).
          //   3. exactly ONE `@behaviour`/`@behavior` target on the module (217).
          //   4. several targets, narrowed by a `@callback` this module declares
          //      for exactly one of them (the check happens at EMISSION time,
          //      where the annotated definition's own name is known).
          // Anything else stays SILENT: 68 corpus sites sit in a module whose
          // behaviour is declared in ANOTHER file, and naming one of two
          // candidates would be a coin toss published as a fact.
          const argsNode = attrCall?.type === "call" ? this.findChild(attrCall, (c) => c?.type === "arguments") : undefined
          const first = argsNode && argsNode.namedChildCount > 0 ? argsNode.namedChild(0) : undefined
          // `@impl false` / `@impl nil` explicitly DENY the implementation.
          const denies = !!first && ((first.type === "boolean" && first.text === "false") || first.type === "nil")
          let candidates: string[] = []
          let form = "denied"
          if (denies) {
            candidates = []
          } else if (first?.type === "alias") {
            candidates = [this.resolveAlias(first.text, ctx)]
            form = "explicit_protocol"
          } else {
            let implProto = ""
            for (let i = scopeStack.length - 1; i >= 0; i--) {
              const sc = scopeStack[i]
              if (sc.kind === ASTEngine.SymbolKind.Class) {
                const proto = (ctx.symbolByName.get(sc.name)?.metadata as any)?.protocol
                if (typeof proto === "string" && proto) implProto = proto
                break
              }
              if (sc.kind === ASTEngine.SymbolKind.Module || sc.kind === ASTEngine.SymbolKind.Interface) break
            }
            const behaviours = currentScope ? [...new Set(ctx.moduleBehaviours[currentScope.name] ?? [])] : []
            if (implProto) {
              candidates = [implProto]
              form = "defimpl_protocol"
            } else if (behaviours.length === 1) {
              candidates = behaviours
              form = "single_behaviour"
            } else if (behaviours.length > 1) {
              candidates = behaviours
              form = "declared_callback"
            }
          }
          ctx.pendingImpl = candidates.length > 0 ? { candidates, form } : undefined
        }
        if (attrName === "derive") {
          // @derive JSON.Encoder / @derive {JSON.Encoder, only: [...]} /
          // @derive [A, B] / @derive [{C, :ok}]: the enclosing struct derives
          // every named protocol (EX-L4). CORRECTION (adversarial X10): the
          // original note claimed "8 real corpus sites incl. protocol.ex:422"
          // — that block is @moduledoc heredoc TEXT, not code, and the real
          // list-form incidence on both corpora is 0; the branch is
          // synthetic-pinned only, which is why the oracle mirror went
          // unnoticed (3 UNEXPLAINED the moment a list form exists).
          const argsNode = attrCall?.type === "call" ? this.findChild(attrCall, (c) => c?.type === "arguments") : undefined
          const first = argsNode && argsNode.namedChildCount > 0 ? argsNode.namedChild(0) : undefined
          const protoNodes: Node[] = []
          if (first?.type === "alias") protoNodes.push(first)
          else if (first?.type === "tuple") {
            const a = this.findChild(first, (c) => c?.type === "alias")
            if (a) protoNodes.push(a)
          } else if (first?.type === "list") {
            for (let i = 0; i < first.namedChildCount; i++) {
              const el = first.namedChild(i)
              if (!el) continue
              if (el.type === "alias") protoNodes.push(el)
              else if (el.type === "tuple") {
                const a = this.findChild(el, (c) => c?.type === "alias")
                if (a) protoNodes.push(a)
              }
            }
          }
          for (const pn of protoNodes) {
            const proto = this.resolveAlias(pn.text, ctx)
            if (currentScope && proto) {
              this.pushRel(ctx, currentScope.name, proto, ASTEngine.RelationshipType.Implements, 0.9, { reasonCode: "elixir_derive_attribute", ...this.elixirStdlibClaim(proto) }, pn.startPosition.row + 1)
            }
          }
        }
        if (attrName === "moduledoc") {
          // @moduledoc documents the enclosing module (ELXD14) — attached
          // directly since the module symbol already exists at this point.
          const argsNode = attrCall?.type === "call" ? this.findChild(attrCall, (c) => c?.type === "arguments") : undefined
          const first = argsNode && argsNode.namedChildCount > 0 ? argsNode.namedChild(0) : undefined
          const text = first ? this.docContent(first) : ""
          if (text && currentScope) {
            const sym = ctx.symbolByName.get(currentScope.name)
            // EX-L9 (elixir half of the doc channel): the RULED doc channel
            // is `docstring` (M60: comments has no store binding by design);
            // mirror the chunk so the payload survives the store seam.
            if (sym) { sym.comments = [text]; (sym as any).docstring = text }
          }
        }
        if (attrName === "doc") {
          // @doc stages the chunk for the next definition; `@doc false`
          // explicitly documents nothing and clears any staged chunk
          // (ELXD14). Consumption happens in processFunction/processStruct;
          // scope boundaries (module/protocol/impl) discard stale chunks.
          const argsNode = attrCall?.type === "call" ? this.findChild(attrCall, (c) => c?.type === "arguments") : undefined
          const first = argsNode && argsNode.namedChildCount > 0 ? argsNode.namedChild(0) : undefined
          // `@doc false` (boolean or identifier leaf) and `@doc nil`
          // explicitly document nothing and clear any staged chunk.
          if (first && (first.text === "false" || first.text === "nil") && (first.type === "identifier" || first.type === "boolean" || first.type === "nil")) ctx.pendingDoc = undefined
          else {
            const text = first ? this.docContent(first) : ""
            if (text) ctx.pendingDoc = text
          }
        }
      } else if (node.type === "unary_operator" && node.child(0)?.text === "&") {
          // EX-L7: `&name/arity` captures a NAMED function — a real reference
          // to it (previously emitted nothing). `&(&1 + 1)` has a non-`/`
          // operator inside and stays silent.
          const inner = node.child(1)
          if (inner?.type === "binary_operator" && inner.child(1)?.text === "/" && !this.isInQuotedCode(node)) {
            const fnNode = inner.child(0)
            const arityNode = inner.child(2)
            const arity = arityNode ? parseInt(arityNode.text, 10) : 0
            let fnName = ""
            if (fnNode?.type === "identifier") fnName = fnNode.text
            else if (fnNode?.type === "call") {
              const tgt = this.findChild(fnNode, (c) => c?.type === "identifier" || c?.type === "dot")
              if (tgt && !this.findChild(fnNode, (c) => c?.type === "arguments")) fnName = tgt.text
            }
            const leaf = fnName.split(".").pop() ?? fnName
            // The Kernel-name filter is for UNQUALIFIED captures (`&length/1`
            // names the local/Kernel length); a QUALIFIED capture is a remote
            // reference whose leaf merely collides (`&String.length/1`,
            // `&IO.inspect/1` — measured: leaf-filtering dropped real
            // String.length/IO.inspect/List.to_string captures once the
            // generic re-emission of the capture head was suppressed).
            const skipName = fnName.includes(".") ? fnName : leaf
            if (fnName && !this.shouldSkipCall(node, skipName)) {
              this.recordCall(fnName, ctx, currentScope, this.enclosingDeclaredScope(scopeStack), { isCapture: true }, fnNode ? fnNode.startPosition.row + 1 : node.startPosition.row + 1, arity)
            }
          }
      } else if (node.type === "anonymous_function" || node.type === "stab_clause") {
        // fn x -> x + 1  or  &(&1 + 1) — closures are scoped declarations, not
        // module symbols. M11.11 closure/macro boundaries: mark pattern usage
        // but never emit synthetic lambda symbols into the symbol table.
        ctx.patterns["Closures"] = true
        // Each case/cond/if/with clause is a decision branch (stab_clause
        // directly under a do_block; fn-clause stab_clauses are under
        // anonymous_function and are not counted). Quoted clauses are data
        // (ELXD22).
        if (node.type === "stab_clause" && node.parent?.type === "do_block" && !this.isInQuotedCode(node)) {
          cyclomaticComplexity++
          if (scopeStack.length > 0) scopeStack[scopeStack.length - 1].complexity++
        }
      } else if ((node.type === "rescue_block" || node.type === "catch_block" || node.type === "after_block" || node.type === "else_block") && !this.isInQuotedCode(node)) {
        // try/rescue/catch/after/else blocks are decision branches — counted
        // via their emitted *_block node types (try itself is not a call).
        // Quoted blocks are data (ELXD22).
        cyclomaticComplexity++
        if (scopeStack.length > 0) scopeStack[scopeStack.length - 1].complexity++
      } else if (node.type === "binary_operator") {
          const op = node.child(1)?.text
          if (op === "|>") {
             ctx.patterns["Pipe Operator"] = true
             const right = node.child(2)
             if (right) {
                 let targetName = ""
                 if (right.type === "call") {
                     const rId = this.findChild(right, (c) => c?.type === "identifier" || c?.type === "dot")
                     if (rId) targetName = rId.text
                 } else if (right.type === "identifier" || right.type === "dot") {
                     targetName = right.text
                 }
                 if (targetName && !this.shouldSkipCall(right, targetName)) {
                   const rightArgs = right.type === "call" ? this.findChild(right, (c) => c?.type === "arguments") : null
                   // X6 (adversarial): the piped value is an ARGUMENT — the
                   // step invokes the callee with written args + 1 (`x |> f(1)`
                   // is f/2; a bare `x |> g` is g/1); the raw undercount was
                   // measured on both A/B probes and 15 corpus-visible shapes.
                   this.recordCall(targetName, ctx, currentScope, this.enclosingDeclaredScope(scopeStack), { isPipe: true }, right.startPosition.row + 1, (rightArgs ? rightArgs.namedChildCount : 0) + 1)
                 }
             }
          }
          // Quoted boolean operators are data (ELXD22).
          if ((op === "and" || op === "or" || op === "&&" || op === "||") && !this.isInQuotedCode(node)) {
            cyclomaticComplexity++
            if (scopeStack.length > 0) scopeStack[scopeStack.length - 1].complexity++
          }
      } else if (node.type === "dot") {
          const left = node.child(0)?.text
          if (left === "Enum" || left === "Stream") ctx.patterns["Functional Programming"] = true
      }

      if (pushedScope) stack.push({ node, isExit: true })
      for (let i = node.namedChildCount - 1; i >= 0; i--) {
        const child = node.namedChild(i)
        if (child) stack.push({ node: child })
      }
    }

    const frameworks: string[] = []
    for (const f in ctx.frameworks) frameworks.push(f)

    const patterns: string[] = []
    for (const p in ctx.patterns) patterns.push(p)

    const frameworkPatterns: { framework: string, patterns: { type: string, detected: boolean, description: string }[] }[] = []
    for (let i = 0; i < frameworks.length; i++) {
        frameworkPatterns.push({
            framework: frameworks[i],
            patterns: [{ type: "usage", detected: true, description: `${frameworks[i]} usage detected` }]
        })
    }

    for (const s of ctx.symbols) {
      // A MODULE (or protocol) is a public entry point whatever its nesting:
      // `MyApp.User` is addressable from outside its file, so the EX-A10
      // ownerName must not demote it out of the export surface. File-level
      // declarations (functions/structs written outside any module — the .exs
      // script shape) are the other half, and they carry no owner by
      // definition.
      const isModLevel = !s.ownerName || s.kind === ASTEngine.SymbolKind.Module || s.kind === ASTEngine.SymbolKind.Interface
      const isPub = s.visibility === "public"
      const isExp = [ASTEngine.SymbolKind.Module, ASTEngine.SymbolKind.Function, ASTEngine.SymbolKind.Interface, ASTEngine.SymbolKind.Struct].includes(s.kind)
      if (isModLevel && isPub && isExp) { ctx.exports.push({ name: s.name, kind: s.kind, range: s.range, visibility: s.visibility }) }
    }

    // EX-EX11/EX-EX11b — a declaration whose NAME the analyzer could not read is
    // MARKED (`unresolvedName`) and publishes NO edge. `Unknown` is this lane's
    // own "I could not read it" sentinel (an `unquote(name)` head, a
    // literal-string head, a parenthesized operator head), so `contains -> Unknown`
    // and `exports -> Unknown` name nothing: R7's placeholder class. Measured on
    // 605 corpus files before the guard: 19 symbols named `Unknown`, each of which
    // also produced a `contains` endpoint that matched no stored symbol. The
    // SYMBOL stays — the declaration is real, and `r7-endpoint-names` pins it with
    // the marker — but no edge names it. Promoted from the two refused waves
    // (`analyzer/ELIXIR_EXPORTS2`'s mark + guard, `analyzer/ELIXIR`'s
    // EX-EX11/11b): main published the edges and dropped the marker.
    for (const s of ctx.symbols) if (s.name === "Unknown" && s.metadata) s.metadata.unresolvedName = true

    // Post-loop: add contains for owned symbols (module → its types, struct,
    // fields, functions, macros; interface/class → their methods).
    for (const s of ctx.symbols) {
      const _owner = s.ownerName || s.scope
      // EX-L3: a symbol owned by ITSELF (a struct named like its module:
      // name === ownerName) forged `X -[contains]-> X` structural no-ops —
      // 11 of them on a 120-file corpus slice, and the M12 elixir ground
      // truth had pinned one (registered there for its lane).
      if (_owner && _owner !== s.name && !s.metadata?.unresolvedName
        && !this.isPlaceholderName(_owner) && !this.isPlaceholderName(s.name)
        // EX-EX11: `unquote`/`unquote_splicing` are macro SYNTAX — a definition
        // head the analyzer read as a call must not publish the keyword as a
        // member of the enclosing module either (`contains OntoGenerated ->
        // unquote` is forbidden by `ontology-placeholder-names`).
        && s.name !== "unquote" && s.name !== "unquote_splicing"
        // E3b: a default argument's GENERATED arity is a dispatch entry, not a second member — the
        // declaration is published once on the membership surfaces.
        && (s.metadata as any)?.generatedByDefaultArg !== true) {
        // ⚠ THE MEMBER SPELLING ON `contains`/`exports` STAYS BARE — and this is MEASURED, not a
        // preference. The identity `Owner.name/arity` (E3) is published as the symbol's `qualifiedName`,
        // so the key space answers to `Owner.f/1`; it does NOT answer to a bare `f/1`. Appending the arity
        // to a MEMBER target (which carries no owner — the owner is the edge's SOURCE) turned 8,008
        // tie-break resolutions and 378 ambiguous export rows into **11,427 + 5,838 UNRESOLVED** rows in
        // one arm. The membership surfaces can only be made exact by teaching the gate's key space to
        // accept `name/arity` as a member alias — an instrument change, priced in
        // validation/m14/verification/ELIXIR-STATE.md §9, not a lane decision.
        this.pushRel(ctx, _owner, s.name, ASTEngine.RelationshipType.Contains, 1.0, { reasonCode: "elixir_symbol_owner_ownership" }, s.range.startLine)
      }
    }

    // ELIXIR_FIX2-X2 — `exports`: the edge that says what this module
    // PUBLISHES. Elixir has no `export` keyword, and that is the point: the
    // language draws the export surface with the definition form itself. `def`,
    // `defmacro`, `defguard`, `defdelegate`, `@type`, `@opaque`, `@callback` and
    // `defstruct` are callable from outside the file; `defp`, `defmacrop`,
    // `defguardp` and `@typep` are not. Measured on 601 corpus files:
    //   5,303 public def/defdelegate/defguard   in 404 files
    //     343 public defmacro                  in  77 files
    //     652 public @type/@opaque             in 119 files
    //     177 public @callback/@macrocallback  in  30 files
    //   7,918 PRIVATE defp/defmacrop/defguardp in 347 files   <- must NOT export
    //      41 PRIVATE @typep                   in  12 files   <- must NOT export
    // The private figures are what makes this a measurement and not a gesture:
    // an implementation keyed on "is it a function" instead of "is it PUBLIC"
    // publishes 7,959 names that no importer can bind, and the differential
    // oracle cannot see that — both sides would be written from the same wrong
    // rule.
    //
    // Deliberately NOT published here:
    //   * `Property` (a struct field) — the importable unit of a struct is the
    //     struct; membership rides `contains` (the exports-family ruling).
    //   * an ownerless symbol — there is no owner to publish from, and the
    //     `Global` pseudo-source is an unattributable endpoint.
    //   * `owner === name` (the `defstruct` symbol named after its own module) —
    //     same self-loop the `contains` pass suppresses (EX-L3).
    // NOTE: `res.exports` (the ExportInfo LIST) is a different channel with a
    // different contract — the exports-family ruling says a module's members
    // are NOT importable bare names in a language whose import binds the module
    // (`import MyApp.User` does not bring `new` into scope), so the list stays
    // modules + file-scope units. This edge does not change it.
    for (const s of ctx.symbols) {
      const owner = s.ownerName || s.scope || ""
      if (owner.length === 0 || owner === s.name) continue
      if (s.visibility !== "public") continue
      if (!EXPORTED_KINDS.has(String(s.kind))) continue
      // EX-EX11: `unquote` / `unquote_splicing` are MACRO SYNTAX, not member
      // names — a definition head the analyzer read as a call publishes the
      // syntax keyword as a member, and R7 keeps it off every endpoint. The
      // genuinely-named `unknown` (lowercase) is EX-EX11b's other half: it IS a
      // public member of a module whose owner could not be read, so the guard is
      // on the PLACEHOLDER spelling (`Unknown`, the analyzer's own sentinel) and
      // on the syntax keywords, never on a name the source really wrote.
      // EX-EX11b: the lowercase `unknown` is NOT a placeholder — a function the
      // source genuinely named `unknown` is a public member, and `ontology-
      // placeholder-names` pins `exports OntoPlaceholder -> unknown`. Only the
      // analyzer's OWN sentinel (`Unknown`), the file-level pseudo-scope and the
      // macro SYNTAX keywords (a definition head read as a call would otherwise
      // publish `unquote`/`unquote_splicing` as members) are excluded.
      if (s.name.length === 0) continue
      if (s.metadata?.unresolvedName || this.isPlaceholderName(owner) || this.isPlaceholderName(s.name)) continue
      if (s.name === "unquote" || s.name === "unquote_splicing") continue
      // E3b: same rule on the export surface — one publish row per declared function, not one per
      // arity the compiler generates from a default argument.
      if ((s.metadata as any)?.generatedByDefaultArg === true) continue
      // and the same on the export surface, for the same measured reason (see the contains note above).
      this.pushRel(ctx, owner, s.name, ASTEngine.RelationshipType.Exports, 1.0,
        { elixirSpecific: true, exportKind: String(s.kind), exportForm: String(s.kind) === "macro" ? "macro" : String(s.kind) === "method" ? "method" : String(s.kind) === "module" ? "module" : String(s.kind) === "type" ? "type" : "function", evidenceClass: "structural",
          // `exports-public-surface`: a behaviour surface declared with `@callback`
          // and NO `def` at all is still public callable surface, and the flag
          // says which rows came from a callback declaration rather than from a
          // definition. The symbol already carries it (the callback attribute
          // writes `isCallbackDeclaration`); the edge is what the consumer reads.
          // A callback-only behaviour surface carries `isCallback` (`@callback`
          // creates the symbol; a later `def` would complete it and set
          // `isCallbackDeclaration`) — both spellings mean the same thing to a
          // consumer reading the edge, so both publish the flag.
          ...(s.metadata?.isCallbackDeclaration || s.metadata?.isCallback ? { isCallbackDeclaration: true } : {}) },
        s.range.startLine)
    }

    // ELIXIR_FIX2-O2 — `overrides`. Elixir HAS an override construct:
    // `defoverridable` marks a default implementation as replaceable (26 corpus
    // sites / 14 files) and `super(...)` calls it (17 sites / 4 files). The
    // overriding definition, however, lives in the module that `use`s the
    // provider — a DIFFERENT file, 510 `use` sites across 325 files — and this
    // analyzer reads one file at a time and publishes OUTGOING edges only. So
    // the only shape in which both endpoints are nameable here is:
    //
    //   the file both DECLARES N (with `defoverridable`) and `use`s N.
    //
    // That shape measures **0 sites in 601 files** (probe E8), which is why the
    // type does not fire on this corpus and why the branch below is honest about
    // being a reader rather than a generator.
    //
    // The three shapes that DO fire are deliberately NOT published, each with its
    // measurement, because each would put a wrong edge in the graph:
    //   * `defoverridable f: 1` + a later `def f` in the SAME module — 17 sites
    //     / 3 files, and a real override, but this lane merges a multi-clause
    //     head into ONE symbol, so both endpoints are the same string and the
    //     edge is a self-loop carrying no graph information.
    //   * `use N` for an N in another file, plus any `def f` in the using
    //     module — a FABRICATION. Most definitions in a `use N` module are new
    //     functions; only the ones N marks overridable are replacements, and N
    //     is not readable from here.
    //   * a def whose name repeats across two modules in one file — 21 sites /
    //     9 files, and NOT an override at all (`Registry.Supervisor.start_link`
    //     beside `Registry.Partition.start_link` are two different modules).
    for (const [mod, used] of ctx.moduleUses) {
      for (const provider of used) {
        // What does `use provider` make overridable? Elixir's rule: a
        // `defoverridable` mark written in the PROVIDER's body declares an
        // override point for the module that USES it. Two forms, and they say
        // different things:
        //   defoverridable f: 1, g: 2   -> f/1 and g/2 OF THE PROVIDER
        //   defoverridable SomeModule    -> every function OF SomeModule
        // The second form is the one a `__using__` template writes
        // (`defoverridable EEx.Engine`, measured at agent.ex:231,
        // application.ex:416, dict.ex:218, eex/engine.ex:108 and 10 more).
        const named = ctx.overridableNames.get(provider)
        const moduleMarks = ctx.overridableModules.get(provider)
        if (!named && !moduleMarks) continue
        for (const member of ctx.symbols) {
          const owner = member.ownerName || ""
          if (owner !== mod) continue
          const arity = typeof member.metadata?.arity === "number" ? String(member.metadata!.arity) : "?"
          const qualified = `${member.name}/${arity}`
          const bare = member.name
          let overriddenBy = ""
          if (named && (named.has(qualified) || named.has(bare))) overriddenBy = provider
          else if (moduleMarks) {
            for (const m of moduleMarks) {
              // The provider of the mark is named, but its FUNCTION LIST is not
              // readable unless it is declared in this file — and naming a
              // function of a module this file does not contain is how
              // `overrides` becomes a fabrication.
              const declares = ctx.symbols.some((s) => (s.ownerName || "") === m && s.name === member.name)
              if (declares) { overriddenBy = m; break }
            }
          }
          if (overriddenBy.length === 0) continue
          const overridden = `${overriddenBy}.${member.name}`
          if (overridden === `${mod}.${member.name}`) continue
          this.pushRel(ctx, `${mod}.${member.name}`, overridden, ASTEngine.RelationshipType.Overrides, 0.9,
            { elixirSpecific: true, elixirOverridesKind: "use_of_defoverridable", provider: overriddenBy, evidenceClass: "structural", reasonCode: "elixir_use_defoverridable" },
            member.range.startLine)
        }
      }
    }

    // EX-EX3 × ELIXIR_FIX2-U1 — resolve the staged member reads.
    //
    // The two `uses` pins are a SPEC COLLISION between two authors, both landed
    // by the corpus commit `1719ff6b3`, and neither line ever satisfied both:
    // `ontology-uses` was authored by the ontology wave (37be14e7a, 2026-10-03)
    // and `member-read-uses` by the FIX2 wave (2a169c958, 2026-10-05). Measured
    // across every revision of this analyzer that exists (11 distinct blobs, all
    // refs + the unreachable layer): NONE passes both. The wave's realization
    // (5d6dbd58, "ontology-uses passes") replaced the unconditional member-read
    // rule with the declared-field gate and turned `member-read-uses` red
    // (it is in that revision's 18-failure list); this file's lineage kept the
    // unconditional rule and stayed red on `ontology-uses`. Neither is right:
    //
    //   ontology-uses  wants a published target to always be a real symbol: "the
    //                  edge is published only when the leaf is a field some struct
    //                  in this file declares" — and forbids the map-key read
    //                  `m.domain`, the map-BOUND read `m.id` (`%{} = m`), and the
    //                  chain's intermediate `u.profile`.
    //   member-read-uses wants a member read to never be SILENT (`opts.domain`,
    //                  `user.address.city`, all of them) in a file with no struct
    //                  at all, at 0.7 with `usage_contextual`.
    //
    // The reconciliation is a FILE-LEVEL branch, and it is the only shape that
    // satisfies both: the declared-field gate is applied exactly when the file
    // has the vocabulary to apply it (it declares ≥1 struct field).
    //   - file declares struct fields  -> GATE. A read of a field this file does
    //     not declare is dropped rather than published as a name that resolves to
    //     nothing (`ontology-uses`' own rule, stated verbatim in the pin). Verified
    //     edges carry `struct_field_read` at 0.9.
    //   - file declares NO struct field -> PUBLISH. There is nothing to verify
    //     against; a field of a struct declared in another file is not a
    //     fabrication, and `member-read-uses` requires these reads to exist.
    //     They stay at 0.7 `usage_contextual` — the weaker label is the honest
    //     one, and it keeps the two populations countable apart ( clause 3).
    //
    // The MAP gates apply in BOTH branches, because they do not depend on the
    // declared-field vocabulary: `%{} = m` then `m.id` is a map-key read whether
    // or not some struct also declares `id` (EX-EX12 names the corpus case,
    // `defp from_map(%{} = datetime_map)` reading eleven keys at
    // calendar/datetime.ex:2063). `%Mod{} = u` binds a STRUCT and is NOT a map
    // binding, so a read through it stays a verified struct-field read.
    const declaredStructFields = new Set<string>()
    for (const s of ctx.symbols) {
      if (s.kind === ASTEngine.SymbolKind.Property && (s.metadata as any)?.isStructField) declaredStructFields.add(s.name)
    }
    const verifyAgainstDeclaredFields = declaredStructFields.size > 0
    // E7 - WHICH STRUCT OWNS EACH DECLARED FIELD, so a read can be published against `Owner.field`
    // (the identity the field symbol now carries) instead of a bare leaf that names every struct at
    // once. Two proofs only, never a guess:
    //   `struct-pattern` - this definition bound the receiver to exactly that struct (`%User{} = u`);
    //   `file-struct`    - this file declares the field on exactly ONE struct, so the leaf has one
    //                      possible owner here and the read already asserted it named a declared field.
    // A field declared by SEVERAL structs, read through an unproven receiver, keeps its bare spelling
    // and stays the honest unresolved/ambiguous row it is today.
    const fieldOwners = new Map<string, Set<string>>()
    for (const s of ctx.symbols) {
      if (s.kind !== ASTEngine.SymbolKind.Property || !(s.metadata as any)?.isStructField) continue
      const owner = s.ownerName || s.scope || ""
      if (!owner) continue
      let set = fieldOwners.get(s.name)
      if (!set) { set = new Set(); fieldOwners.set(s.name, set) }
      set.add(owner)
    }
    for (const c of ctx.usesCandidates) {
      // charCodeAt 37 = `%`: a struct/map LITERAL receiver is a value, not a
      // binding, so no map binding can apply to it and it is not looked up.
      if (c.receiver.charCodeAt(0) !== 37 && (ctx.mapBoundByScope.get(c.source)?.has(c.receiver) ?? false)) {
        ctx.mapKeyReceiverDropped++
        continue
      }
      // E7 - the owner, if the function or the file PROVES one. The pattern proof wins: it is about
      // this read's own receiver. It is also checked BEFORE the file gate, because a proven receiver
      // may name a struct declared in ANOTHER file (`%Remote{} = r; r.field`): one file's declaration
      // vocabulary may not suppress a read the receiver itself proves.
      const patternOwner = ctx.structBoundByScope.get(c.source)?.get(c.receiver)
      if (verifyAgainstDeclaredFields && !declaredStructFields.has(c.field) && patternOwner === undefined) continue
      const owners = fieldOwners.get(c.field)
      const owner = patternOwner && owners?.has(patternOwner)
        ? patternOwner
        : owners && owners.size === 1 ? [...owners][0] : undefined
      const ownerEvidence = owner === undefined ? undefined : owner === patternOwner ? "struct-pattern" : "file-struct"
      // THE TARGET IS THE FIELD'S ADDRESSABLE IDENTITY (`Owner.field`, the spelling the field symbol
      // publishes as its qualifiedName), and the owner evidence travels under `memberOwner` - NOT under
      // `metadata.owner`.
      //
      // MEASURED, both ways, because this is exactly where a lane invents a channel it does not have:
      //   `metadata.owner` set  -> the gate's OWNER CHANNEL is authoritative for the row, and it
      //        resolves from a pool of class-like declarations (`class/interface/trait/enum`); an
      //        Elixir MODULE is not in that set, so every owner-carrying read came back
      //        `declined: ownerAbsent` (455 of 458) and the row is held NULL by design - the name
      //        model is not consulted at all. Publishing `owner` would therefore have made these reads
      //        permanently unresolvable while looking like a resolution mechanism.
      //   qualified target only -> resolves through the gate's qualified-name alias key, which exists
      //        for exactly this shape (`json` publishes `symbol.qualifiedName` as its target and reads
      //        0 unresolved). Same spelling on both sides = one identity rule, not two.
      const target = owner === undefined ? c.field : `${owner}.${c.field}`
      if (verifyAgainstDeclaredFields) {
        ctx.usesVerified++
        if (owner !== undefined) ctx.usesOwnerProven++
        this.pushRel(ctx, c.source, target, ASTEngine.RelationshipType.Uses, 0.9,
          { elixirSpecific: true, memberAccess: true, receiver: c.receiver, elixirUsesKind: "member_field_read", evidenceClass: "struct_field_read", reasonCode: "elixir_struct_field_read", ...(owner !== undefined ? { memberOwner: owner, memberOwnerEvidence: ownerEvidence } : {}) },
          c.line)
      } else {
        ctx.usesContextual++
        if (owner !== undefined) ctx.usesOwnerProven++
        this.pushRel(ctx, c.source, target, ASTEngine.RelationshipType.Uses, 0.7,
          { elixirSpecific: true, memberAccess: true, receiver: c.receiver, elixirUsesKind: "member_field_read", evidenceClass: "usage_contextual", reasonCode: "elixir_member_field_read", ...(owner !== undefined ? { memberOwner: owner, memberOwnerEvidence: ownerEvidence } : {}) },
          c.line)
      }
    }

    // E9 - RENDERS: the deferred pass, run where every declaration exists. It is deferred for the
    // reason the uses gate is deferred: the enclosing FUNCTION is what a render belongs to, and the
    // scope stack is gone by now, so the owner is read from the finished symbol table.
    this.emitTemplateRenders(rootNode, ctx, filePath, context?.projectRoot)

    // Unqualified-call resolution (post-walk, so every declaration is known —
    // forward references like `run -> run_compiler` where run_compiler is
    // defined later in the file resolve correctly). Elixir resolution: an
    // unqualified call is a local function, a Kernel builtin, or an import —
    // Kernel builtins (length/is_*/function_exported?) and imported functions
    // are NOT local symbols, so they produce no call edge. The enclosing
    // declared scope was captured on each edge at emission time.
    const declaredByScope = new Map<string, Set<string>>()
    // E15 - THE ARITIES THIS SCOPE ACTUALLY DECLARES, beside the names. A name-only test qualified
    // `list/1` as `Owner.list/1` in a module that declares only `list/2` — MEASURED: 87 rows on
    // `Module.Types.DescrTest` alone, every one of them a call the module does NOT own (it is imported from
    // `Module.Types.Descr`). Elixir dispatches on name+arity, so "declared here" must mean "declared here
    // AT THIS ARITY", and a mismatch falls through to the import proof below.
    const declaredArityByScope = new Map<string, Map<string, Set<number>>>()
    for (const s of ctx.symbols) {
      if (s.kind === ASTEngine.SymbolKind.Function || s.kind === ASTEngine.SymbolKind.Macro || s.kind === ASTEngine.SymbolKind.Method) {
        const owner = s.ownerName || s.scope || ""
        let set = declaredByScope.get(owner)
        if (!set) {
          set = new Set()
          declaredByScope.set(owner, set)
        }
        set.add(s.name)
        const ar = (s.metadata as any)?.arity
        if (typeof ar === "number") {
          let byName = declaredArityByScope.get(owner)
          if (!byName) { byName = new Map(); declaredArityByScope.set(owner, byName) }
          let arities = byName.get(s.name)
          if (!arities) { arities = new Set(); byName.set(s.name, arities) }
          arities.add(ar)
        }
      }
    }
    const filteredRels: ASTEngine.UniversalRelationship[] = []
    for (const r of ctx.relationships) {
      if (r.type === ASTEngine.RelationshipType.Calls && typeof r.target === "string" && r.target.indexOf(".") === -1) {
        // THE ORIGINAL BARE SPELLING IS KEPT FOR THE DECISIONS BELOW: the rewrite to
        // `Owner.name/arity` must not change the test that decides WHICH branch this row belongs to
        // (measuring that mistake cost 68 fixture failures — a rewritten target is no longer in the
        // declared-name set, so the row fell through to the import path and was dropped).
        const bareTarget = r.target
        const declaredScope = (r.metadata as any)?._declaredScope
        // E13 (2026-11-29) - A LOCAL CALL'S IDENTITY IS ALSO `Owner.name/arity`.
        //
        // The rule E3/E4 already state for qualified calls applies to a bare one too: a call to `f/1`
        // written inside `defmodule X` IS `X.f/1`, and publishing the bare name handed the gate a target
        // that every module in the PROJECT could answer — MEASURED: **1,224 non-resolved bare-name call
        // rows** (916 `ambDeclOnly`, 289 `ambBoth`, 19 unresolved), i.e. 1.3% of the whole arm, lost to a
        // name that was knowable at emission time. The enclosing declaring scope is exactly what
        // `_declaredScope` carries, and the arity is exactly what `callArity` carries.
        //
        // The bare spelling is NOT deleted: the rewrite happens only when this file DECLARES the name in
        // that scope (`declaredByScope`), so a name the file cannot see is never attributed to it — the
        // import path below keeps its own rules.
        if (typeof declaredScope === "string" && declaredScope !== "" && (declaredByScope.get(declaredScope)?.has(bareTarget))) {
          // ⚠ THE ARITY MUST BE KNOWN, OR THE QUALIFIED SPELLING IS A LIE. `defp helper, do: :ok` has no
          // argument list, so the call site's syntactic arity is undefined and the declaration publishes
          // `Owner.helper/0` while a guessed `Owner.helper` matches nothing. MEASURED, both ways: with the
          // arity-less rows qualified, 1,275 rows sat unresolved behind `ownerEvidence` and the arm LOST
          // 676 determinate calls while removing 11,052 ambiguities — a trade that is not a gain.
          const ar = (r.metadata as any)?.callArity
          const localArities = declaredArityByScope.get(declaredScope)?.get(bareTarget)
          const declaresThisArity = typeof ar === "number" && (localArities?.has(ar) ?? false)
          if (declaresThisArity) {
            r.target = `${declaredScope}.${bareTarget}/${ar}`
            if (r.metadata && typeof r.metadata === "object") {
              // A CLAIM IS KEYED ON THE SPELLING IT DESCRIBES, so a rewrite must not carry one over: the
              // target is now a PROJECT member, and a `packageScope`/`languageNamespace` that was computed
              // for the old spelling would be a citation nobody can check (the census class C5 caught the
              // stale ones: `dataloader`, `plug` ×4).
              delete (r.metadata as any).packageScope
              delete (r.metadata as any).languageNamespace
              delete (r.metadata as any).languageNamespacePolicy
              ;(r.metadata as any).ownerEvidence = "lexical-self"
              ;(r.metadata as any).reasonCode = "elixir_local_call_owner_qualified"
            }
          }
        }
        if (typeof declaredScope === "string" && declaredScope !== "" && !(declaredByScope.get(declaredScope)?.has(bareTarget))) {
          // ELXD17: not a local — but possibly an :only-imported function.
          // EX2-U5: the import may be lexically scoped to the calling
          // function (`import Enum, only: …` inside a def body) — it is
          // recorded under that function's scope, so resolution must match
          // the module scope OR the call-site function scope (last import
          // wins across both, mirroring Elixir).
          const callScope = typeof (r.metadata as any)?._callScope === "string" ? (r.metadata as any)._callScope : undefined
          let resolved = this.resolveImport(ctx, declaredScope, bareTarget, callScope)
          // E15 - THE IMPORT PROOF BY ELIMINATION. Elixir resolves an unqualified name against, in order: the
          // module's own definitions, the Kernel auto-import, and the `import` directives in scope. This row is
          // neither local (tested above, name AND arity) nor Kernel (the emitter drops those), so if exactly ONE
          // unconstrained import is in scope it is the ONLY place the name can come from — and a module that
          // does not declare it leaves the row unresolved, which is the safe direction. TWO imports in scope
          // mean the information is genuinely absent and the bare name stands.
          // ⚠ THE IMPORT PROOF BY ELIMINATION WAS TRIED AND REFUSED — MEASURED, twice, both ways.
          //
          // The argument is sound in theory: an unqualified name that is neither a local definition nor a
          // Kernel builtin has only the `import` directives left, so a single unconstrained import must be
          // where it comes from. MEASURED over the whole population it is NOT a proof: publishing those rows
          // as `Import.name/arity` grew the call surface by 22,431 edges and left **14,702 of them
          // UNRESOLVED** — the import module simply does not declare the name, so the premise ("it is not
          // local") was false for two thirds of the rows. The determinate SHARE fell from 93.8% to 82.9%.
          // A rule that is wrong two times out of three is not a proof, and refusing it keeps the arm
          // honest: those rows stay the dropped, unnamed calls they were, and the residue is counted in
          // ELIXIR-STATE.md §9 rather than inflated into the surface.
          const declaredAtSomeArity = declaredByScope.get(declaredScope)?.has(bareTarget) ?? false
          void declaredAtSomeArity
          void this.resolveImportByElimination
          if (resolved) {
            // E13: the arity travels with the qualified spelling here too — `Enum.map` and `Enum.map/2`
            // are not the same row, and the importer already knows which one it wrote.
            const ar = (r.metadata as any)?.callArity
            r.target = typeof ar === "number" && ar >= 0 ? `${resolved}/${ar}` : resolved
            // The class must describe the edge that is PUBLISHED. The callee was
            // spelled BARE and resolved through an `:only`-constrained import, so
            // the published target is a name resolved through the import table
            // (`reference_qualified`) — not a claim checked against the enclosing
            // declared set. Leaving the pre-resolution class on a re-targeted row
            // is a stale label: `ontology-directives` pins the resolved class, and
            // the reason code is re-stated with it.
            if (r.metadata && typeof r.metadata === "object") {
              (r.metadata as any).evidenceClass = "reference_qualified"
              ;(r.metadata as any).reasonCode = "elixir_import_resolved_call"
            }
          }
          else continue
        }
      }
      if (r.metadata && typeof r.metadata === "object") {
        if ("_declaredScope" in r.metadata) delete (r.metadata as any)._declaredScope
        if ("_callScope" in r.metadata) delete (r.metadata as any)._callScope
      }
      filteredRels.push(r)
    }
    ctx.relationships = filteredRels

    return {
      language: "elixir", symbols: ctx.symbols, relationships: ctx.relationships, imports: ctx.imports, exports: ctx.exports, errors: ctx.errors,
      metadata: {
        complexity: ctx.symbols.length + ctx.relationships.length, linesOfCode: content.split("\n").length, cyclomaticComplexity, framework: frameworks[0], patterns: patterns,
        detectedFrameworks: frameworks, frameworkPatterns,
        architecturalScore: Math.min(100, Math.max(0, 100 - ctx.errors.length * 5)), codeQuality: ctx.errors.length === 0 ? "Excellent" : "Fair", hasTypeInference: false, hasFrameworkIntelligence: true, analysisVersion: "10.0.0-elixir-dfs-strict",
        // EX-EX3 × ELIXIR_FIX2-U1: the countable split of the `uses` surface
        // ( clause 3 — a ratio is only countable if the populations are named).
        usesCandidates: ctx.usesCandidates.length, usesVerified: ctx.usesVerified, usesContextual: ctx.usesContextual, usesOwnerProven: ctx.usesOwnerProven, rendersEmitted: ctx.rendersEmitted, renderUnconfirmed: ctx.renderUnconfirmed, partOfEmitted: ctx.partOfEmitted, mapKeyReceiverDropped: ctx.mapKeyReceiverDropped,
      }
    }
  }

  // ELXD17: resolve an unqualified call through :only-constrained imports
  // (last import wins, mirroring Elixir's conflict rule). Bare imports and
  // :except lists cannot confirm a target per-file, so they never resolve —
  // those calls stay dropped rather than fabricated.
  // EX2-U5: the import's lexical scope must equal the declared scope that
  // governs the call site (module-level import) OR the call site's own
  // function (an import written inside a def body).
  /**
   * E15 - THE ONE-CANDIDATE IMPORT PROOF.
   *
   * An unqualified call that is neither a local definition NOR a Kernel builtin has exactly one remaining
   * source in Elixir: the `import` directives in scope. When EXACTLY ONE of them is unconstrained for this
   * name (not `only:`-restricted to something else, not `except:`-excluding it), that module is the only
   * possible provenance and the row is published as `Mod.name/arity` with `ownerEvidence: "import-scope"`.
   *
   * It is a proof by ELIMINATION, not a guess: the alternatives were tested and are absent. And it is
   * fail-safe — if the named module does not declare the name, the gate leaves the row unresolved, so the
   * inference can never create a false resolution.
   *
   * MEASURED before it existed: 87 rows on one test module (`Module.Types.DescrTest`, which does
   * `import Module.Types.Descr` and calls `list/1` while declaring only `list/2`).
   */
  private resolveImportByElimination(ctx: ElixirContext, scope: string, name: string, callScope?: string): string | undefined {
    const candidates: string[] = []
    for (let i = 0; i < ctx.importList.length; i++) {
      const imp = ctx.importList[i]
      if (imp.scope !== scope && imp.scope !== callScope) continue
      if (imp.only) continue                       // handled by the `only:` proof, which is exact
      if (imp.except?.has(name)) continue          // this import does NOT bring the name in
      if (!imp.module) continue
      if (!candidates.includes(imp.module)) candidates.push(imp.module)
    }
    // THE NAME TRAVELS WITH THE MODULE (`Mod.name`), the same shape the `only:` proof returns — the first
    // version returned the module alone and the target became `Module.Types.Descr/1` (a module with an
    // arity), which resolved nothing: 21,402 rows in one arm.
    return candidates.length === 1 ? `${candidates[0]}.${name}` : undefined
  }

  private resolveImport(ctx: ElixirContext, scope: string, name: string, callScope?: string): string | undefined {
      for (let i = ctx.importList.length - 1; i >= 0; i--) {
        const imp = ctx.importList[i]
        if (imp.scope !== scope && imp.scope !== callScope) continue
        if (imp.only && imp.only.has(name)) return `${imp.module}.${name}`
      }
      return undefined
  }

  // EX2-U1: resolve the ROOT segment of a dotted name through the module's
  // alias table (`alias MyApp.OrderBook` → OrderBook → MyApp.OrderBook).
  // recordCall already did this; every other site that NAMES a type/module —
  // struct literals, struct()/1, @behaviour, @derive, defimpl (protocol and
  // target), and use/import/require module names — did not, so their edges
  // pointed at strings that match nothing in the symbol table. Pure
  // alias-table lookup on AST text — no scanning, no regexes.
  private resolveAlias(name: string, ctx: ElixirContext): string {
      if (!name) return name
      const parts = name.split(".")
      const root = parts[0]
      if (root && ctx.aliases[root]) {
          parts[0] = ctx.aliases[root]!
          return parts.join(".")
      }
      return name
  }

  // The top non-function scope on the stack — the module/class whose declared
  // set governs unqualified-call resolution for the current call site.
  private enclosingDeclaredScope(scopeStack: Scope[]): string | undefined {
    for (let i = scopeStack.length - 1; i >= 0; i--) {
      const k = scopeStack[i].kind
      if (k !== ASTEngine.SymbolKind.Function && k !== ASTEngine.SymbolKind.Macro && k !== ASTEngine.SymbolKind.Method) {
        return scopeStack[i].name
      }
    }
    return undefined
  }

  // ==========================================================================
  // Relationship emission helpers (dedupe by source|type|target identity).
  // ==========================================================================
  private pushRel(ctx: ElixirContext, source: string, target: string, type: ASTEngine.RelationshipType, confidence: number, metadata: Record<string, any> = {}, line?: number) {
    // EX-L2 (ER-D2 parity + adversarial X13): the call-site ARITY joins the
    // identity too — same-line sites of arity-distinct clauses (`{f(1),
    // f(2, 3)}`) collapsed to one edge, contradicting the name+arity contract
    // (f/1 and f/2 are distinct callees).
const key = `${source}|${type}|${target}|${line ?? ""}|${(metadata as any).callArity ?? ""}`
    if (ctx.seenRels.has(key)) return
    ctx.seenRels.add(key)
    // ELIXIR_FIX2-C1 — M14-HONESTY-CONTRACT , first clause: "Any relationship
    // or symbol emitted with confidence < 1.0 must carry a machine-readable
    // reason code (not just a number)". Measured on this lane's corpus BEFORE
    // this line: 49,007/49,007 calls edges at 0.8, 930/930 references at 0.9,
    // 1,187/1,187 instantiates at 0.9 and 73/73 implements at 0.9 carried NO
    // reason code, and `evidenceClass` was absent on 100% of edges of every
    // type (61,188/61,188). 's third clause wants the ratio countable, and a
    // per-site code is only countable if every sub-1.0 site HAS one — so the
    // default is filled in HERE, at the single choke point every edge passes
    // through, rather than at 14 call sites where one omission would be invisible.
    // A site that knows better passes its own `reasonCode` / `evidenceClass` in
    // `metadata` and this only fills the gaps.
    // Clone ONLY when a key is actually missing. An unconditional `{...metadata}`
    // here allocates a second object for every one of the 68,372 corpus edges,
    // and the two labels that already pass an evidenceClass at their own site
    // (contains, exports — 14,940 of them) never needed it. Measured: the
    // unconditional clone cost the lane +24.7% wall time on the whole corpus,
    // which is inside the 25% report band and worth not spending.
    let md: Record<string, any> = metadata
    const needReason = confidence < 1 && !(typeof metadata.reasonCode === "string" && metadata.reasonCode.length > 0)
    const needClass = !(typeof metadata.evidenceClass === "string" && metadata.evidenceClass.length > 0)
    if (needReason || needClass) {
      md = { ...metadata }
      if (needReason) {
        md.reasonCode = `elixir_${String(type)}_heuristic`
        md.reasonCodeSource = "default_at_pushrel"
      }
      if (needClass) md.evidenceClass = evidenceClassFor(type, confidence, target)
    }
    // (#825): the NAME-BEARING node's 1-based line — the callee, the
    // module named by use/import/alias, the behaviour/protocol atom, the
    // struct alias. Never an enclosing declaration's line, never 0. NULL
    // when underivable. Carried at construction: M60.P1's emit surface
    // reads `line_number:` from the analyzer source (the assignment form
    // left the matrix cell dead — clojure's CLJ-D1 fixed both spellings).
    const rel: ASTEngine.UniversalRelationship = {
      source, target, type, confidence, metadata: md,
      ...(typeof line === "number" && line > 0 ? { line_number: line } : {}),
    }
    ctx.relationships.push(rel)
  }

  private recordCall(targetName: string, ctx: ElixirContext, currentScope: Scope | undefined, declaredScope: string | undefined, meta: any = {}, line?: number, arity?: number) {
      let finalTarget = targetName
      // X4 (adversarial): a chained-receiver target (`Mix.shell().error`)
      // carried its call syntax verbatim — an identity matching no symbol
      // (148+91 corpus edges). The receiver is a value, so the callee is the
      // final METHOD leaf; it skips declared-set resolution (nothing local
      // can be named by a method on a result).
      if (finalTarget.indexOf("(") !== -1) {
          const lastDot = finalTarget.lastIndexOf(".")
          finalTarget = lastDot >= 0 ? finalTarget.slice(lastDot + 1) : finalTarget
          const paren = finalTarget.indexOf("(")
          if (paren !== -1) finalTarget = finalTarget.slice(0, paren)
          if (finalTarget) {
            if (arity && arity > 0) meta = { ...meta, callArity: arity }
            this.pushRel(ctx, currentScope?.name || "Global", finalTarget, ASTEngine.RelationshipType.Calls, 0.8, { elixirSpecific: true, reasonCode: "elixir_call_chained_receiver_leaf", ...meta }, line)
          }
          return
      }
      // X5 (adversarial): `__MODULE__.fun` names the enclosing module
      // (ELXD21 parity — the literal prefix matched no symbol; 5+8 sites).
      // With no enclosing module the literal names nothing: drop.
      if (finalTarget.startsWith("__MODULE__.")) {
          if (!declaredScope) return
          finalTarget = declaredScope + finalTarget.slice("__MODULE__".length)
      }
      const parts = finalTarget.split(".")
      if (parts.length > 1) {
          const root = parts[0]
          if (ctx.aliases[root]) {
              parts[0] = ctx.aliases[root]!
              finalTarget = parts.join(".")
          }
      }
      if (!finalTarget) return
      // X14 (adversarial): a CAPTURE PLACEHOLDER root and a SPECIAL-VARIABLE field read name no
      // module. `& &1.status` and `& &1.get!()` are an anonymous function's field access / dynamic
      // dispatch on its first argument — the `&` root passed the legacy uppercase test
      // (`"&"[0] === "&".toUpperCase()`) and published `calls -> &1.status`, a target that names no
      // symbol. `__ENV__.lexical_tracker` is a compile-time environment field read, not a call.
      // Measured: 19 such rows on the elixir draw and 8 on phoenix, every one a fake edge.
      if (finalTarget.startsWith("&")) return
      if (finalTarget.startsWith("__ENV__.") || finalTarget.startsWith("__CALLER__.") ||
          finalTarget.startsWith("__DIR__.") || finalTarget.startsWith("__STACKTRACE__.")) return
      // X9 (adversarial): qualified Kernel builtins are the same call-graph
      // noise as bare ones (EX-D2) — `Kernel.length`/`Kernel.raise` emitted
      // calls while `length`/`raise` did not (49 corpus sites).
      if (finalTarget.startsWith("Kernel.")) {
          const leaf = finalTarget.slice("Kernel.".length)
          if (KERNEL_FUNCTIONS.has(leaf) || SPECIAL_FORMS.has(leaf)) return
          // X15: an OPERATOR leaf after the Kernel qualifier (`Kernel.<>`, `Kernel.||`, `Kernel.*`,
          // `Kernel.--`) is the macro spelling of an operator, not a callable name. The set checks
          // above cannot catch it (they are identifier sets); a leaf with no letter at all cannot be
          // a function name. Character scan, not a RegExp: this analyzer's no-regex contract holds.
          let hasNameChar = false
          for (const ch of leaf) {
            if ((ch >= "A" && ch <= "Z") || (ch >= "a" && ch <= "z") || ch === "_") { hasNameChar = true; break }
          }
          if (!hasNameChar) return
      }
      // EX-A18: `alias Helper.{make, name}` makes `make()` a statically nameable
      // call to Helper.make — the alias map's ONLY lowercase keys are the ones
      // that multi-alias writes (module aliases and the implied
      // `Task.Supervisor` -> Supervisor keys are all capitalized), so resolving
      // a bare name through it cannot capture any other call.
      if (finalTarget.indexOf(".") === -1) {
          const aliased = ctx.aliases[finalTarget]
          if (aliased && aliased.indexOf(".") !== -1) finalTarget = aliased
      }
      // EX-L2 (ER-D2 parity): call-site arity rides the edge — `pick/1` and
      // `pick/2` are distinct callees and distinct edges.
      if (arity && arity > 0) meta = { ...meta, callArity: arity }
      if (finalTarget.indexOf(".") !== -1) {
          // Qualified call: a capitalized root is a module/alias (real call);
          // a lowercase root is a variable receiver — dynamic dispatch with an
          // unresolvable target (module.manifests() where `module` is a
          // parameter), which emits no edge.
          const root = finalTarget.split(".")[0]
          // ASCII letter test, not `toUpperCase()`: non-letters ("&", "_", operators) are equal to
          // their own uppercase, so the old test let `&1.status` and friends through (X14 class).
          // An ERLANG ATOM module (`:lists.flatten`, `:erlang.make_tuple`) is a legitimate qualified
          // root — the analyzer publishes it and the fixture elx4-r7-no-fabrication pins it.
          if (root && root.length > 0 && !(root[0] >= "A" && root[0] <= "Z") && root[0] !== ":") return
          // ── E4 (2026-11-29): A QUALIFIED CALL'S TARGET CARRIES ITS ARITY ──────────────────
          //
          // `Enum.map/2` is a different function from `Enum.map/1`, and the declaration side now says
          // so (E3: `qualifiedName = Owner.name/arity`). Spelling the same shape here is ONE rule on
          // both sides, and it is what makes an arity-overloaded callee answerable at all: without it,
          // `Path.join` matched two declarations and read ambiguous (6,915 of 9,250 ambDeclOnly rows).
          //
          // THE ARITY IS SYNTACTIC AND ALREADY PIPE-AWARE (`callArity` measured on the same edges:
          // `list |> Enum.map(& &1)` reads 2, a two-stage pipe reads each hop correctly), so this adds
          // no inference. LOCAL calls keep the bare name on purpose: their resolution is name-scoped,
          // and the measured class is small (868 non-resolved rows) while spelling arity there would
          // ask the key space for a `f/1` key that only a qualified declaration publishes.
          finalTarget = `${finalTarget}/${arity}`
      } else if (declaredScope) {
          // Unqualified call: the declared set is not complete mid-walk
          // (forward references), so the resolution check runs post-walk.
          // Capture the enclosing declared scope on the edge for that pass.
          // EX2-U5: also capture the enclosing FUNCTION scope (kind-decided —
          // the module scope's name is the module itself) — an import written
          // inside a def is lexically scoped to that function and resolution
          // must be able to see it.
          const callScope = currentScope && (currentScope.kind === ASTEngine.SymbolKind.Function || currentScope.kind === ASTEngine.SymbolKind.Macro || currentScope.kind === ASTEngine.SymbolKind.Method) ? currentScope.name : undefined
          meta = { ...meta, _declaredScope: declaredScope, _callScope: callScope }
      }
      this.pushRel(ctx, currentScope?.name || "Global", finalTarget, ASTEngine.RelationshipType.Calls, 0.8,
        { elixirSpecific: true, reasonCode: finalTarget.indexOf(".") !== -1 ? "elixir_call_qualified_module_receiver" : "elixir_call_local_declared_scope", ...meta, ...this.elixirStdlibClaim(finalTarget) }, line)
  }

private recordInstantiates(structName: string, ctx: ElixirContext, currentScope: Scope | undefined, line?: number) {
      if (!structName) return
      // Self-construction (X instantiates X) is vacuous as a dependency
      // edge — %__MODULE__{} in X's own body (e.g. test blocks, which push
      // no function scope) would forge it (ELXD13). Structural self-loops
      // are never legitimate; the oracle holds the same guard.
      if (structName === currentScope?.name) return
      // ELIXIR_FIX2-C2: NO per-site reasonCode here, on purpose. A `%Mod{}`
      // literal, `struct/2` and `raise Mod` are three syntaxes for ONE fact —
      // this module constructed that struct — so a per-site code would be
      // three spellings of the same statement, and pushRel's default
      // (`elixir_instantiates_heuristic`, plus `reasonCodeSource:
      // "default_at_pushrel"`) is exactly as informative while being one
      // place instead of three. The default has to be a LIVE branch to be
      // worth having: a guarantee no edge exercises is dead code wearing a
      // safety net's name, and the mutant that removes it would survive
      // forever. fixture member-read-uses pins `meta.reasonCodeSource` on the
      // uses edge, which carries its own code, and the instantiates row in
      // fixture struct-update is what pins the default.
      this.pushRel(ctx, currentScope?.name || "Global", structName, ASTEngine.RelationshipType.Instantiates, 0.9, { elixirSpecific: true, isStruct: true, ...this.elixirStdlibClaim(structName) }, line)
  }

  // ==========================================================================
  // Call-skip predicates (the noise-elimination contract).
  // ==========================================================================

  // Everything inside a `quote do ... end` block is data (macro AST), not
  // executable code — the Clojure quoted-data rule for Elixir.
  private isInQuotedCode(node: Node): boolean {
      let cur = node.parent
      while (cur) {
        if (cur.type === "call") {
          const id = this.findChild(cur, (c) => c?.type === "identifier")
          if (id?.text === "quote") return true
          // X7 (adversarial): `unquote`/`unquote_splicing` ARGUMENTS execute
          // at expansion time — the nearest boundary wins over the enclosing
          // quote (first match while walking upward), so unquoted code emits
          // its calls while the rest of the quote stays data.
          if (id?.text === "unquote" || id?.text === "unquote_splicing") return false
        }
        cur = cur.parent
      }
      return false
  }

  // EX-A14: does this `def` have a BODY? Two shapes, both real: a `do_block`
  // child, and the single-line `, do: body` pair — which the grammar nests
  // INSIDE the def's `arguments`, so it is not a sibling of it (the first
  // version of this check looked for a direct `pair` child and read every
  // `def f(x), do: y` as bodiless, which is how a definition ended up carrying
  // isDeclaration). The walk stays inside `arguments` and never descends into
  // a nested `do_block`, which is a body of some inner construct, not this def's.
  private hasDefBody(node: Node): boolean {
      if (this.findChild(node, (c) => c?.type === "do_block") !== null) return true
      const args = this.findChild(node, (c) => c?.type === "arguments")
      if (!args) return false
      const stack: Node[] = [args]
      while (stack.length > 0) {
          const n = stack.pop()!
          if (n !== args && n.type === "do_block") continue
          if (n.type === "pair") {
              const kw = this.findChild(n, (c) => c?.type === "keyword")
              if (kw && this.stripAfterColon(kw.text) === "do") return true
          }
          for (let i = 0; i < n.childCount; i++) { const c = n.child(i); if (c) stack.push(c) }
      }
      return false
  }

  // Inside a module attribute (@foo ...) — the attribute's inner call is the
  // attribute declaration, never a runtime invocation.
  private isInAttribute(node: Node): boolean {
      let cur = node.parent
      while (cur) {
        if (cur.type === "unary_operator") {
          const op = cur.child(0)
          if (op?.text === "@") return true
        }
        cur = cur.parent
      }
      return false
  }

  // EX-A17: the attribute's OWN call node is its NAME (`@section ...` is
  // call[section, arguments[...]]), never an invocation of `section`. The
  // blanket isInAttribute gate hid that correctly, so the relaxation below has
  // to keep naming it explicitly or every attribute publishes a phantom
  // lowercase call.
  private isAttributeNameCall(node: Node): boolean {
      const p = node.parent
      // `.id`, not object identity: web-tree-sitter hands back a FRESH wrapper per
      // access, so `p.child(1) === node` was never true and this predicate always
      // answered false — the relaxation it guards never applied, and an attribute's
      // own name was publishable as a phantom call, which is the exact fabrication
      // the comment above says naming it explicitly prevents (hygiene class
      // KAD2/TSD2, caught by script/m14/verify-analyzer-hygiene.ts).
      return !!(p && p.type === "unary_operator" && p.child(0)?.text === "@" && p.child(1)?.id === node.id)
  }

  // EX-A17: a module attribute's VALUE is COMPILE-TIME CODE. `@section
  // %Spark.Dsl.Section{build: Spark.Dsl.build(:x)}` builds that struct while
  // the module compiles, `@deferred fn -> Helper.later() end` names a real
  // remote call, and `@raised raise Helper.Error` raises a real exception —
  // the whole DSL ecosystem (Ash/Spark, Ecto.Migration, Quantum) is built on
  // it. The blanket gate silenced every edge inside an attribute value, so a
  // DSL section named no dependency at all: 21 attributes carrying 21 struct
  // literals in a 250-file sample of ash, 0 elsewhere in 938 files — and the
  // SAME walk already counted `case` inside an attribute toward cyclomatic
  // complexity and set its pattern flags, so the gate contradicted the
  // analyzer's own treatment of the same subtree. The DECLARATION attributes
  // keep their silence; `isInAttribute` still guards the directive and
  // member-read walks, because a `use`/`alias` cannot legitimately appear in
  // an attribute value.
  private isInDeclarationAttributeValue(node: Node): boolean {
      let cur = node.parent
      while (cur) {
        if (cur.type === "unary_operator" && cur.child(0)?.text === "@") {
          const value = cur.child(1)
          if (!value || value.type !== "call") return true
          const id = this.findChild(value, (c) => c?.type === "identifier")
          return DECLARATION_ATTRIBUTES.has(id?.text ?? "")
        }
        cur = cur.parent
      }
      return false
  }

  // The signature call (and its pattern-position arguments) nested in a
  // def/defp/defmacro/defmacrop `arguments` is the declaration head, not a call
  // site. Stops at both the do_block boundary AND the single-line `, do: body`
  // pair so calls in the body are never misclassified as heads. The pair
  // check matches exactly `do:` — keyword pairs like `domain:` in signature
  // patterns must not end the head walk (deep-review hygiene).
  // ELIXIR_FIX2-P2 — a def-shaped call inside a def-shaped BODY is a CALL.
  //
  // Elixir requires `def`/`defp`/`defmacro`/… to sit at module level; a
  // definition inside a definition body is a macro invocation of the same name
  // (the one legal way to generate definitions — inside a `quote` — is already
  // excluded by isInQuotedCode). Found by the contains oracle, not by reading:
  //
  //   lib/elixir/lib/kernel/utils.ex:317-319
  //     defmacro defguard(args, expr) do
  //       defguard(args, expr, __CALLER__)
  //     end
  //
  // published a MACRO symbol named `args`, owned by `Kernel.Utils.defguard/2`.
  // The shape is `call > identifier(defguard) + arguments(identifier,
  // identifier, identifier)` — with bare arguments there is NO nested `call`
  // node, so the existing signature read takes `arguments`' first named child
  // and the argument becomes the name. `isDefHead` cannot see it: it returns
  // false on the enclosing `do_block` before it ever reaches the outer call,
  // which is the correct answer to "is this a signature head" and the wrong
  // question to ask here.
  private isInsideDefBody(node: Node): boolean {
    let cur: Node | null = node.parent
    while (cur) {
      if (cur.type === "do_block") {
        const owner = cur.parent
        if (owner && owner.type === "call") {
          const id = this.findChild(owner, (c) => c?.type === "identifier")
          if (id && DEF_CONSTRUCTS.has(id.text)) return true
        }
        // A do_block under anything else (defmodule, defprotocol, defimpl,
        // try, fn, case) is not a definition body.
      }
      // The SINGLE-LINE body form: `defmodule X, do: defguard(...)`. The `do:`
      // pair is a body when its owner is a DEF-shaped call and a module body when
      // its owner is a MODULE-shaped one, so the two are separated here rather
      // than by whether a do_block exists. Found by the contains oracle:
      // kernel/guard_test.exs:196-200 publishes
      //   defmodule(LiteralUsage, do: defguard("literal is bad"))
      //   defmodule(RemoteUsage,   do: defguard(Remote.call(is_bad)))
      // inside `assert_raise ArgumentError` blocks — Elixir treats both
      // `defguard` calls as definitions at module level (which is why the test
      // asserts they are invalid), and the analyzer was dropping the second one's
      // containment.
      if (cur.type === "pair") {
        const kw = this.findChild(cur, (c) => c?.type === "keyword")
        const kwt = kw?.text ?? ""
        const owner = cur.parent
        if ((kwt === "do" || kwt.startsWith("do:")) && owner && owner.type === "call") {
          const id = this.findChild(owner, (c) => c?.type === "identifier")
          if (id && DEF_CONSTRUCTS.has(id.text)) return true
        }
      }
      cur = cur.parent
    }
    return false
  }

  private isDefHead(node: Node): boolean {
      const startIndex = node.startIndex
      let cur = node.parent
      while (cur) {
        if (cur.type === "do_block") return false
        // Single-line def: `defp add_bid(b, o), do: Map.put(...)` — the body
        // sits in the def's arguments as a `do:` keyword pair. The pair
        // check matches exactly `do:` — keyword pairs like `domain:` in
        // signature patterns must not end the head walk (deep-review hygiene).
        if (cur.type === "pair") {
          const kw = this.findChild(cur, (c) => c?.type === "keyword")
          const kwt = kw?.text ?? ""
          if (kwt === "do" || kwt.startsWith("do:")) return false
        }
        // EX2-U6: a default-value expression (`x \\ g()`) EXECUTES at call
        // time — it lives in the signature subtree but is not part of the
        // declaration head. The head walk stops at the right-hand side of a
        // `\\` operator so the call inside it is never swallowed (node shape
        // dumped first: binary_operator [lhs, "\\", rhs]).
        if (cur.type === "binary_operator" && cur.childCount > 2 && cur.child(1)?.text === "\\\\") {
          const rhs = cur.child(2)
          if (rhs && startIndex >= rhs.startIndex) return false
        }
        if (cur.type === "call") {
          const id = this.findChild(cur, (c) => c?.type === "identifier")
          if (id && DEF_CONSTRUCTS.has(id.text)) return true
        }
        cur = cur.parent
      }
      return false
  }

  // X2 (adversarial): PATTERN positions are never constructions. A struct
  // literal in a case/fn/receive clause pattern, or on the left of `=` or
  // `<-`, is a destructure — 43+16 live corpus sites each emitted a false
  // instantiates (e.g. `fn %Mix.Dep{app: app} = dep ->`). The arrow token in
  // a stab_clause separates pattern from body; the operators separate the
  // match subject from the built value. (A `cond` clause test evaluates —
  // structs there are nonsense code and are treated as patterns uniformly.)
  private isPatternPosition(node: Node): boolean {
      let cur: Node | null = node
      while (cur && cur.parent) {
        const p: Node = cur.parent
        if (p.type === "stab_clause") {
          const arrow = this.findChild(p, (c) => c?.type === "->")
          return arrow ? node.startIndex < arrow.startIndex : false
        }
        if (p.type === "binary_operator" && (p.child(1)?.text === "=" || p.child(1)?.text === "<-")) {
          const left = p.child(0)
          return !!(left && node.startIndex >= left.startIndex && node.endIndex <= left.endIndex)
        }
        cur = p
      }
      return false
  }

  // Member/property access: `order.side` is a call whose target is a `dot`
  // node with no arguments — a field read, not an invocation. Module calls
  // like `Map.put(...)` carry arguments and are real invocations. A bare
  // remote reference (`Enum.map`, `&Mod.fun/2`, `:lists.member`) also has no
  // arguments but names a real remote function — only a lowercase root is a
  // variable receiver or field read; anything else emits (ELXD18).
  private isMemberAccess(node: Node): boolean {
      const target = this.findChild(node, (c) => c?.type === "identifier" || c?.type === "dot")
      if (target?.type !== "dot") return false
      if (this.findChild(node, (c) => c?.type === "arguments")) return false
      const root = target.text.split(".")[0] ?? ""
      return root.length > 0 && root[0] >= "a" && root[0] <= "z"
  }

  // ELIXIR_FIX2-O1 — record `defoverridable`. Two shapes, both on the corpus:
  //
  //   defoverridable child_spec: 1, code_change: 3     named function/arity
  //   defoverridable EEx.Engine                         a whole module
  //
  // The name/arity list arrives as `keywords` or as a `list` of `pair`s /
  // bare `keyword`s, and the arity is irrelevant to the edge — the edge names
  // the FUNCTION, and Elixir's own `Module.overridable?/2` keys on name+arity,
  // so the arity is carried in the recorded string for readability only. No
  // pattern: a colon is found with indexOf and the head is a slice.
  private recordOverridable(node: Node, ctx: ElixirContext, currentScope: Scope | undefined): void {
    const owner = currentScope?.name || ""
    if (owner.length === 0) return
    // No quote guard HERE, and that is deliberate: the WALK already routes every
    // quoted `call` away from the whole branch chain (`if (isInQuotedCode(node))
    // { /* data */ } else if (t === …)`), so a `defoverridable` inside a
    // `__using__` template never arrives here. An earlier version carried a
    // second, redundant guard inside this method — and it was DEAD CODE: the
    // mutant that removed it produced byte-identical output on the corpus and
    // on the fixtures, which is the workstream's own test for "this branch can
    // never match". Measured on the corpus, 14 of the 26 `defoverridable` sites
    // ARE that shape (agent.ex:231, dict.ex:218, eex/engine.ex:108,
    // application.ex:416, gen_server.ex:920), so the behaviour is worth the
    // coverage — fixture Cc1.WithTemplate/template_only pins it — and the dead
    // guard is not. Mutant elixir/overrides-quoted-leak attacks the LIVE gate.
    const argsNode = this.findChild(node, (c) => c?.type === "arguments")
    if (!argsNode) return
    const addName = (name: string): void => {
      if (name.length === 0) return
      let set = ctx.overridableNames.get(owner)
      if (!set) { set = new Set(); ctx.overridableNames.set(owner, set) }
      set.add(name)
    }
    const namedKids = (n: Node): Node[] => {
      const res: Node[] = []
      for (let i = 0; i < n.namedChildCount; i++) { const c = n.namedChild(i); if (c) res.push(c) }
      return res
    }
    const addModule = (m: string): void => {
      if (m.length === 0) return
      let set = ctx.overridableModules.get(owner)
      if (!set) { set = new Set(); ctx.overridableModules.set(owner, set) }
      set.add(this.resolveAlias(m, ctx))
    }
    const takePair = (pair: Node): void => {
      const kw = this.findChild(pair, (c) => c?.type === "keyword")
      if (!kw) return
      const colon = kw.text.indexOf(":")
      if (colon <= 0) return
      // Elixir's own `Module.overridable?/2` keys on name AND arity, so the
      // recorded identity carries it: `base_fun/1` matches a `def base_fun(a)`.
      // A mark written without an arity is stored bare and matches any arity.
      const name = kw.text.slice(0, colon)
      const rest = kw.text.slice(colon + 1)
      let digits = ""
      for (let i = 0; i < rest.length; i++) { const c = rest.charCodeAt(i); if (c >= 48 && c <= 57) digits += rest[i] }
      addName(digits.length > 0 ? `${name}/${digits}` : name)
      // The same mark, kept with its LINE and its own arity spelling for the
      // same-module override edge: a mark that states no arity is stored
      // `name/?` and therefore matches no definition, rather than matching one
      // arity by guess (the corpus has both `defoverridable f: 2` and
      // `defoverridable [f: 2]`).
      // The arity is the pair's INTEGER child (`sample: 0` — the keyword node's
      // own text is just `sample: `, which is why reading the count off the
      // keyword text found nothing and stored `sample/?`).
      let arityText = digits
      for (let j = 0; j < pair.namedChildCount; j++) {
        const v = pair.namedChild(j)
        if (v?.type === "integer") { arityText = v.text; break }
      }
      let marks = ctx.overridable.get(owner)
      if (!marks) { marks = new Map(); ctx.overridable.set(owner, marks) }
      marks.set(arityText.length > 0 ? `${name}/${arityText}` : `${name}/?`, node.startPosition.row + 1)
    }
    // One dispatcher over the arguments subtree, keyed on the node type read
    // through `String(...)`. Written this way because TypeScript's control-flow
    // analysis narrows a `child.type` comparison chain against the discriminant
    // it just matched, and a five-armed if/else over the same field is exactly
    // the shape it refuses — which is a type error about the CODE, not about the
    // trees. The recursion covers the two shapes the corpus uses
    // (`defoverridable f: 1, g: 2` and `defoverridable [f: 1, g: 2]`).
    const visit = (n: Node, depth: number): void => {
      if (depth > 4) return
      const t: string = String(n.type)
      if (t === "pair") { takePair(n); return }
      if (t === "keyword") { const colon = n.text.indexOf(":"); if (colon > 0) addName(n.text.slice(0, colon)); return }
      if (t === "alias") { addModule(n.text); return }
      if (t === "identifier") { addName(n.text); return }
      for (const c of namedKids(n)) visit(c, depth + 1)
    }
    visit(argsNode, 0)
  }

  // EX-EX9/EX-EX14 — the `overrides` edge Elixir actually has IN one file. The
  // overriding definition lives in the module that `use`s the provider (a
  // different file, and this analyzer publishes OUTGOING edges only), so the
  // shape both endpoints can name here is: this module DECLARED `name/arity`
  // (first declaration at `priorLine`), then marked it `defoverridable` (at
  // `marked`), then DECLARED it again (the redefinition, at `line`). Elixir has no
  // classes and no superclass, so — exactly like the bash lane's BD8b — both
  // endpoints name the SAME function and `overridesLine` carries the prior
  // declaration; `contains` publishes both declarations, so both endpoints
  // resolve.
  //
  // The mark must come AFTER the declaration it marks (`defoverridable` appears
  // below its functions at every one of the corpus sites), and the redefinition
  // after the mark: a mark with nothing before it describes an extension point,
  // not an override. Promoted from analyzer/ELIXIR_EXPORTS2 (which measured the
  // corpus shape) and analyzer/ELIXIR4; main recorded the marks and emitted
  // nothing, which is why `overrides-defoverridable`'s six rows were missing.
  private recordOverride(ctx: ElixirContext, owner: string | undefined, name: string, arity: number, priorLine: number | undefined, line: number) {
    if (!owner || this.isPlaceholderName(name)) return
    const marks = ctx.overridable.get(owner)
    if (!marks) return
    const marked = marks.get(`${name}/${arity}`)
    if (marked === undefined) return
    if (priorLine === undefined) return
    if (priorLine >= line) return
    this.pushRel(ctx, `${owner}.${name}/${arity}`, name, ASTEngine.RelationshipType.Overrides, 1.0, {
      elixirSpecific: true, redefinition: true, via: "defoverridable", overridesLine: priorLine, markedLine: marked,
    }, line)
  }

  // ELIXIR_FIX2-U1 — the SAME predicate isMemberAccess uses, returning the two Kept next to it on purpose: if the two ever
  // disagree, a field read is either double-labelled (edge here AND a call) or
  // silently dropped (neither), and the only way to notice is the two sitting in
  // one file. Pure char scan — `charCodeAt` against a-z — not a pattern.
  private memberReadLeaf(node: Node): { leaf: string; receiver: string } | undefined {
      const target = this.findChild(node, (c) => c?.type === "identifier" || c?.type === "dot")
      if (target?.type !== "dot") return undefined
      if (this.findChild(node, (c) => c?.type === "arguments")) return undefined
      const parts = target.text.split(".")
      if (parts.length < 2) return undefined
      const root = parts[0] ?? ""
      if (root.length === 0) return undefined
      const c0 = root.charCodeAt(0)
      // 37 = `%`. A struct/map LITERAL receiver (`%OntoUser{}.name`, the
      // `%URI{uri | path: "/bar"}.path` R7 endpoint) is a VALUE, and the read
      // through it is still a read of the named field, so it is staged here.
      // It can never be a variable, so it is exempt from the map-binding gate
      // and it is exempt from naming a CALLABLE name — see `shouldSkipCall`,
      // where the same `%` keeps the literal text out of a `calls` target (R7).
      if (!((c0 >= 97 && c0 <= 122) || c0 === 37)) return undefined
      const leaf = parts[parts.length - 1] ?? ""
      // R7: no empty names, and never the placeholder literal.
      if (leaf.length === 0 || leaf === "unknown") return undefined
      return { leaf, receiver: root }
  }

  // EX-EX12 — the variables this DEFINITION binds to a MAP, by shape (no
  // patterns, no regexes):
  //   `%{} = m`         a match whose map side is a bare map  -> m
  //   `%{a: a} = m`     a destructuring match                 -> m and a
  //   `m = %{a: a}`     the same match written the other way   -> m and a
  //   `%Mod{} = u`      NOT a map (the map side carries a `struct` child) -> none
  // A NESTED definition owns its own bindings, so its subtree is not scanned
  // here — its own `processFunction` call records them under its own scope.
  /**
   * E7 - WHICH VARIABLES A DEFINITION PROVES ARE STRUCTS, and which struct.
   *
   * `%User{status: s} = u`, `u = %User{}`, and a head parameter `def f(%User{} = u)` all bind `u` to
   * a value the compiler will only ever make from `User`, so a later `u.status` names `User.status`.
   * Nothing else is accepted: a receiver whose type is merely *likely* (a name suffix, a call result)
   * is the guess this lane refuses - it stays an unresolved read rather than a confident wrong owner.
   *
   * A MAP binding never reaches here (`%{}` has no `struct` child), and the two gates stay apart, so a
   * receiver that is BOTH is still dropped by the map gate first - that order is the honest one, since
   * the map gate is the one that carries a refusal count.
   */
  private structBoundVariables(within: Node): Map<string, string> {
    const out = new Map<string, string>()
    const scan = (n: Node): void => {
      if (n !== within && n.type === "call") {
        const kwt = this.findChild(n, (c) => c?.type === "identifier")?.text ?? ""
        if (DEF_CONSTRUCTS.has(kwt) && !this.isDefHead(n)) return
      }
      if (n.type === "binary_operator" && this.binaryPart(n, "operator")?.text === "=") {
        const left = this.binaryPart(n, "left")
        const right = this.binaryPart(n, "right")
        for (const [pattern, bound] of [[left, right], [right, left]] as [Node | null, Node | null][]) {
          if (!pattern || !bound) continue
          const st = pattern.type === "map" ? this.findChild(pattern, (c) => c?.type === "struct") : null
          if (!st?.text) continue
          if (bound.type === "identifier" && bound.text) {
            if (!out.has(bound.text)) out.set(bound.text, st.text)
          }
        }
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) scan(c)
      }
    }
    scan(within)
    return out
  }

  private mapBoundVariables(within: Node): string[] {
    const out: string[] = []
    const seen = new Set<string>()
    const add = (name: string): void => {
      if (name.length === 0 || seen.has(name)) return
      seen.add(name)
      out.push(name)
    }
    const scan = (n: Node): void => {
      if (n !== within && n.type === "call") {
        const kwt = this.findChild(n, (c) => c?.type === "identifier")?.text ?? ""
        if (DEF_CONSTRUCTS.has(kwt) && !this.isDefHead(n)) return
      }
      if (n.type === "binary_operator" && this.binaryPart(n, "operator")?.text === "=") {
        const left = this.binaryPart(n, "left")
        const right = this.binaryPart(n, "right")
        const leftIsMap = left?.type === "map" && this.findChild(left, (c) => c?.type === "struct") === null
        const rightIsMap = right?.type === "map" && this.findChild(right, (c) => c?.type === "struct") === null
        if (leftIsMap || rightIsMap) {
          const pattern = (leftIsMap ? left : right)!
          const bound = leftIsMap ? right : left
          for (const name of this.identifiersIn(pattern)) add(name)
          if (bound?.type === "identifier") add(bound.text)
          else if (bound) for (const name of this.identifiersIn(bound)) add(name)
        }
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) scan(c)
      }
    }
    scan(within)
    return out
  }

  /** The identifiers a subtree names — the keys of `%{a: a, b: b}` bind `a`/`b`.
   *  A `pair`'s key (`:day` in `%{day: day}`) is a NAME, not a binding, so the
   *  key child is skipped and only the value side is walked. */
  private identifiersIn(n: Node): string[] {
    const out: string[] = []
    const stack: Node[] = [n]
    while (stack.length > 0) {
      const cur = stack.pop()!
      if (cur.type === "identifier" && cur.text) out.push(cur.text)
      if (cur.type === "pair") {
        const key = this.findChild(cur, (c) => c?.type === "keyword")
        if (key) {
          for (let i = 0; i < cur.namedChildCount; i++) { const c = cur.namedChild(i); if (c && c !== key) stack.push(c) }
          continue
        }
      }
      for (let i = 0; i < cur.namedChildCount; i++) {
        const c = cur.namedChild(i)
        if (c) stack.push(c)
      }
    }
    return out
  }

  // X6 companion: the right-hand side of `|>` is consumed by the pipe
  // branch (thread-adjusted arity) — its own walk must not re-emit the
  // written arity as a second edge once arity joins the dedupe key.
  // Same for the function head of a `&fun/arity` capture (the capture
  // branch emits it with the declared arity; the bare head is not a
  // zero-arity invocation).
  private isPipeStep(node: Node): boolean {
      const p = node.parent
      return !!(p && p.type === "binary_operator" && p.child(1)?.text === "|>" && p.child(2) && p.child(2)!.startIndex === node.startIndex)
  }

  private isCaptureHead(node: Node): boolean {
      const p = node.parent
      if (!p || p.type !== "binary_operator" || p.child(1)?.text !== "/") return false
      const g = p.parent
      return !!(g && g.type === "unary_operator" && g.child(0)?.text === "&")
  }

  private shouldSkipCall(node: Node, t: string): boolean {
      if (SPECIAL_FORMS.has(t)) return true
      if (KERNEL_FUNCTIONS.has(t)) return true
      if (this.isInQuotedCode(node)) return true
      // EX-A17: the attribute's own name and the declaration attributes stay
      // silent; a code-valued attribute is a call site like any other.
      if (this.isAttributeNameCall(node)) return true
      if (this.isInDeclarationAttributeValue(node)) return true
      if (this.isDefHead(node)) return true
      if (this.isMemberAccess(node)) return true
      // R7 (EX-EX3, R7EndpointNames, ELX4.R7Host): a target carrying `%` or `{}`
      // names no symbol. A struct-literal or map-literal receiver is a VALUE, so
      // `%OntoUser{}.name`, `%Helper{}.helper_fun` and `%URI{uri | path: "/bar"}.path`
      // are not callable names and must not be published as `calls` targets. The
      // test cannot hit a real name: `%` at position 0 is the struct/map operator
      // (a callable name never starts with it) and `{` cannot appear in a name.
      if (t.length > 0 && (t.charCodeAt(0) === 37 || t.indexOf("{") !== -1)) return true
      return false
  }

  // ==========================================================================
  // Pure-string helpers (no regexes).
  // ==========================================================================
  private stripQuotes(text: string): string {
      let out = ""
      for (let i = 0; i < text.length; i++) {
        const ch = text[i]
        if (ch === '"' || ch === "'") continue
        out += ch
      }
      return out
  }

  private stripParens(text: string): string {
      let out = ""
      for (let i = 0; i < text.length; i++) {
        const ch = text[i]
        if (ch === "(" || ch === ")") continue
        out += ch
      }
      return out.trim()
  }

  private stripAfterColon(text: string): string {
      const colon = text.indexOf(":")
      return (colon >= 0 ? text.slice(0, colon) : text).trim()
  }

  // Documentation-chunk text of a string node: the grammar already excludes
  // delimiters (heredoc fences included) from quoted_content leaves, so
  // concatenating them is exact — no quote stripping that would eat
  // interior apostrophes (ELXD14).
  private docContent(node: Node): string {
      // EX2-U7: sigil docs (`@doc ~S"""…"""`, `@doc ~s(…)`) are the same
      // documentation chunk as a plain string — the extractor accepts every
      // literal form the grammar gives for docs (node shapes dumped first:
      // `sigil` carries the text in `quoted_content`, exactly like `string`).
      if (node.type !== "string" && node.type !== "sigil") return ""
      let out = ""
      for (let i = 0; i < node.namedChildCount; i++) {
        const c = node.namedChild(i)
        if (c && (c.type === "quoted_content" || c.type === "interpolation")) out += c.text
      }
      return out
  }

  // ==========================================================================
  // Node helpers.
  // ==========================================================================
  private findChild(node: Node, predicate: (child: Node) => boolean): Node | null {
      for (let i = 0; i < node.childCount; i++) {
        const child = node.child(i);
        if (child && predicate(child)) return child;
      }
      return null;
    }

    private filterChildren(node: Node, predicate: (child: Node) => boolean): Node[] {
      const res: Node[] = [];
      for (let i = 0; i < node.childCount; i++) {
        const child = node.child(i);
        if (child && predicate(child)) res.push(child);
      }
      return res;
    }

  // ELIXIR_FIX2-P3 — a `defmodule`/`defprotocol`/`defimpl` name must come from
  // an `alias` / `dot` / `identifier` node. `extractName` FALLS BACK to the
  // node's raw text, which is right for a directive argument (`import Foo` is
  // an alias, but `alias Foo.{Bar, Baz}` is a dot) and wrong for a module
  // declaration: found by the contains oracle at
  //   lib/elixir/test/elixir/kernel_test.exs:906  `defmodule 1 + 2, do: :ok`
  //   lib/elixir/test/elixir/kernel_test.exs:924  `defmodule :"foo/bar", do: :ok`
  //   lib/elixir/test/elixir/kernel_test.exs:928  `defmodule :"foo\bar", do: :ok`
  // which published module symbols named `KernelTest.1 + 2, do: :ok`,
  // `KernelTest.:"foo/bar", do: :ok` and `KernelTest.:"foo\bar", do: :ok`. All
  // three are Elixir code that RAISES (the surrounding test is an
  // `assert_raise ArgumentError`), so the construct is a computed module name,
  // not a declaration, and the honest reading is silence. A name this reader
  // cannot produce is a name the analyzer must not invent.
  // R7-NAMES — a MODULE's own name, read off the first argument's node ONLY.
  // Promoted from `analyzer/ELIXIR4`'s `moduleNameOf` (measured there, refused
  // from main only by a union-parse fault): main's reader accepted `alias`/`dot`
  // but not the two spellings a module name can really take, so
  // `defmodule :"Elixir.R7Names.RawModule"` (a QUOTED ATOM carrying an absolute
  // name) and `defmodule :atom_named` (an Erlang module named by an ATOM)
  // published no module at all and left their members unowned; and
  // `defmodule __MODULE__.Relative` published `Parent.__MODULE__.Relative`.
  // `r7-module-names` pins all three shapes.
  //
  // Still rejected, and deliberately: a bare `identifier` (a VARIABLE — see
  // `declarationName`, whose measurement main keeps) and any computed
  // expression, whose "name" would be its own source text.
  private moduleNameOf(argsNode: Node): string {
    const first = argsNode.namedChildCount > 0 ? argsNode.namedChild(0) : undefined
    if (!first) return ""
    // An ATOM module name is real and statically readable: `defmodule :purge_test`
    // (mix/tasks/compile.erlang_test.exs:71) creates the module `:purge_test`.
    // The atom's own text INCLUDING the colon is the name — that is the spelling
    // `alias :lists` publishes too (r7-directive-names, D1), and it is why the
    // lower-case check below cannot apply to it.
    if (first.type === "atom") return first.text
    // A QUOTED-ATOM name is absolute (`:"Elixir.ModuleTest.RawModule"`) — the
    // quoted content is the name, and only an alias path is a module name: `:"foo/bar"`
    // is a test asserting Elixir REJECTS it.
    if (first.type === "quoted_atom") {
      const inner = this.findChild(first, (c) => c?.type === "quoted_content")?.text ?? ""
      return this.isAliasPath(inner) ? inner : ""
    }
    if (first.type !== "alias" && first.type !== "dot") return ""
    const txt = first.text
    if (txt.length === 0) return ""
    return this.isAliasPath(txt) ? txt : ""
  }

  // `__MODULE__` is not an alias segment, so it is accepted here; the caller
  // resolves the prefix (joinModuleName). Every other segment must begin with an
  // uppercase letter, which is what separates a real module name from source
  // text that leaked in (`1 + 2`, `:"foo/bar"`).
  private isAliasPath(txt: string): boolean {
    if (txt.startsWith("__MODULE__")) {
      const rest = txt.slice("__MODULE__".length)
      if (rest.length === 0) return true
      if (!rest.startsWith(".")) return false
      return rest.slice(1).length > 0
    }
    let start = 0
    while (start <= txt.length) {
      let end = txt.indexOf(".", start)
      if (end === -1) end = txt.length
      const seg = txt.slice(start, end)
      if (!seg) return false
      const c = seg.charAt(0)
      if (c !== c.toUpperCase() || c === c.toLowerCase()) return false
      start = end + 1
    }
    return true
  }

  // R7-NAMES: a nested module is `Scope.Name`, but a name the source wrote in
  // FULL is already absolute and re-prefixing it doubles the namespace
  // (`defmodule :"Elixir.ModuleTest.RawModule"` inside ModuleTest published
  // `ModuleTest.:"Elixir.ModuleTest.RawModule"`), and a `__MODULE__`-relative
  // name resolves against the enclosing module (`defmodule __MODULE__.Relative`
  // published `Parent.__MODULE__.Relative`). Both shapes are pinned by
  // `r7-module-names` and both were measured on the corpus by analyzer/ELIXIR4.
  private joinModuleName(scope: string | undefined, name: string): string {
    if (!scope) return name
    if (name.startsWith("__MODULE__.")) return `${scope}${name.slice("__MODULE__".length)}`
    if (name.startsWith("Elixir.") || name.startsWith(":")) return name
    if (name === scope || name.startsWith(scope + ".")) return name
    return `${scope}.${name}`
  }

  private declarationName(argsNode: Node): string {
    // `alias` / `dot` ONLY. A bare `identifier` is a VARIABLE, and Elixir's
    // `defmodule name do … end` accepts an expression — so `name = :dynamic;
    // defmodule name` creates a module called `LoggerTest.dynamic`, while
    // reading the identifier publishes `LoggerTest.name`. Measured by the
    // contains oracle on the corpus: logger_test.exs (`LoggerTest.name` plus its
    // two members `debug`/`error`), exception_test.exs
    // (`ExceptionTest.module` plus `foo`), module_test.exs
    // (`ModuleTest.__MODULE__.NonAtomAlias` plus `hello`). A module name is a
    // namespace, and a variable's spelling is not one.
    const aliasNode = this.findChild(argsNode, (c) => c?.type === "alias" || c?.type === "dot")
    if (!aliasNode) return ""
    const txt = aliasNode.text
    if (txt.length === 0) return ""
    // A name that still carries Elixir source punctuation is a fallback that
    // leaked, not a module name: reject rather than publish it.
    for (let i = 0; i < txt.length; i++) {
      const c = txt.charCodeAt(i)
      const ok = (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 46 || c === 33
      if (!ok) return ""
    }
    return txt
  }

  private extractName(node: Node): string {
      let aliasNode = this.findChild(node, (c) => c?.type === "alias")
      if (aliasNode) return aliasNode.text
      if (node.namedChildCount > 0) {
          const first = node.namedChild(0)
          if (first?.type === "alias" || first?.type === "identifier") return first.text
          if (first?.type === "dot") return first.text
      }
      return this.stripParens(node.text)
  }

  // ==========================================================================
  // Declaration processors.
  // ==========================================================================
  private processModule(node: Node, ctx: ElixirContext, currentScope: Scope | undefined, scopeStack: Scope[]): boolean {
    // Declaration heads nest (defmacro def, def defguard) — the inner head
    // is a signature, never a new definition (ELXD23). Uniform guard on all
    // declaration processors (struct/impl already carry it).
    if (this.isDefHead(node) || this.isInAttribute(node) || this.isInQuotedCode(node)) return false
    const argsNode = this.findChild(node, (c) => c?.type !== "identifier" && c?.type !== "do_block")
    if (!argsNode) return false
    if (this.isInsideDefBody(node)) return false
    const name = this.moduleNameOf(argsNode)
    // ELIXIR_FIX2-P6. Reaching here with no name means the construct IS a module
    // declaration whose name is a computed expression or a variable, so there is
    // no module to own what follows. The first version returned false and left
    // the ENCLOSING module in scope, so `def foo` inside
    // `for module <- modules do write_beam(defmodule module do def foo, do: :bar
    // end end) end` published `contains ExceptionTest -> foo` and
    // `exports ExceptionTest -> foo` for a function that belongs to a module the
    // corpus never names. Measured: 10 declarations in 5 files (exception_test,
    // map_test, module_test, logger_test, compile.erlang_test). Publishing a
    // wrong edge is the expensive mistake, so the scope is pushed UNNAMED and the
    // members carry no owner.
    if (name.length === 0) {
      scopeStack.push({ node, name: currentScope?.name ?? "", kind: ASTEngine.SymbolKind.Module, complexity: 0, unnamedModule: true, savedAliases: ctx.aliases })
      ctx.aliases = Object.create(ctx.aliases)
      return true
    }
    const fullName = this.joinModuleName(currentScope?.name, name)
    // R7-NAMES: an ATOM-named module (`defmodule :atom_named`) is an ABSOLUTE
    // Erlang module, not a member of the enclosing namespace — the source cannot
    // address it as `Parent.:atom_named`, and `r7-module-names` pins both halves
    // (the symbol has no ownerName, and `contains Parent -> :atom_named` is
    // forbidden). A quoted-atom ABSOLUTE name (`:"Elixir.A.B"`) is the same
    // statement, and its own `Elixir.` prefix already carries the namespace.
    const isAbsoluteName = name.length > 1 && name.charCodeAt(0) === 58
    const lexicalOwner = isAbsoluteName ? undefined : currentScope?.name
    // EX-A10: a NESTED defmodule is owned by its enclosing declaration — the
    // same field its own functions/struct/fields already carry, the lane's own
    // symbol contract ("nested modules owned by the parent") and the M14 ledger
    // ruling (`ownerName` = the innermost enclosing declaration, #867). Only
    // `scope` was written, so `ownerName`/`ownerKind` were undefined on every
    // nested module in every corpus (measured: 100% of nested-module symbols on
    // ecto_sql's 60-file slice) and any consumer reading `ownerName` alone — as
    // src/ast/override-context.ts and src/ast/framework-intelligence.ts do —
    // saw a module with no parent. The indexer survived it only because it
    // falls back to `scope`; the contract did not.
    const symbol: ASTEngine.UniversalSymbol = {
        name: fullName, kind: ASTEngine.SymbolKind.Module, range: this.nodeToRange(node), scope: lexicalOwner || "", ownerName: lexicalOwner, ownerKind: lexicalOwner ? currentScope?.kind : undefined, visibility: "public",
        metadata: { elixirSpecific: true }
    }
    ctx.symbols.push(symbol)
    ctx.symbolByName.set(fullName, symbol)
    // EX-L5 (corrected): the last-segment alias registers on scope EXIT (see
    // the isExit branch) — inside the body, `B` still names the EXTERNAL B,
    // so `use Supervisor` in Registry.Supervisor is the stdlib Supervisor.
    // A new scope is a documentation boundary (ELXD14) — a staged @doc
    // never leaks past it.
    ctx.pendingDoc = undefined
    // EX-EX5, the same rule for a staged `@impl`: an annotation at the top of a
    // MODULE describes that module's next definition, never the enclosing
    // module's.
    ctx.pendingImpl = undefined
    // W23-E1: alias scoping is LEXICAL — the frame saves the enclosing map
    // and swaps in a child map. The prototype chain gives lookups the
    // enclosing aliases for free; writes land in this frame only, and the
    // exit block restores the parent BEFORE the own-implied registration.
    scopeStack.push({ node, name: fullName, kind: ASTEngine.SymbolKind.Module, complexity: 0, symbol, savedAliases: ctx.aliases })
    ctx.aliases = Object.create(ctx.aliases)
    return true
  }

  private processProtocol(node: Node, ctx: ElixirContext, currentScope: Scope | undefined, scopeStack: Scope[]): boolean {
    if (this.isDefHead(node) || this.isInAttribute(node) || this.isInQuotedCode(node)) return false
    // ELIXIR_FIX2-P6, same rule as processModule: an un-nameable protocol owns
    // nothing, and its callbacks must not be published as the enclosing
    // module's exports.
    const argsNode = this.findChild(node, (c) => c?.type !== "identifier" && c?.type !== "do_block")
    if (!argsNode) return false
    if (this.isInsideDefBody(node)) return false
    const name = this.moduleNameOf(argsNode)
    // ELIXIR_FIX2-P6. Reaching here with no name means the construct IS a module
    // declaration whose name is a computed expression or a variable, so there is
    // no module to own what follows. The first version returned false and left
    // the ENCLOSING module in scope, so `def foo` inside
    // `for module <- modules do write_beam(defmodule module do def foo, do: :bar
    // end end) end` published `contains ExceptionTest -> foo` and
    // `exports ExceptionTest -> foo` for a function that belongs to a module the
    // corpus never names. Measured: 10 declarations in 5 files (exception_test,
    // map_test, module_test, logger_test, compile.erlang_test). Publishing a
    // wrong edge is the expensive mistake, so the scope is pushed UNNAMED and the
    // members carry no owner.
    if (name.length === 0) {
      scopeStack.push({ node, name: currentScope?.name ?? "", kind: ASTEngine.SymbolKind.Module, complexity: 0, unnamedModule: true, savedAliases: ctx.aliases })
      ctx.aliases = Object.create(ctx.aliases)
      return true
    }
    const fullName = this.joinModuleName(currentScope?.name, name)
    // EX-A10 (same ruling, protocol half): a protocol declared inside a module
    // is owned by it, like every other nested declaration in this file.
    const protocolSym: ASTEngine.UniversalSymbol = { name: fullName, kind: ASTEngine.SymbolKind.Interface, range: this.nodeToRange(node), scope: currentScope?.name || "", ownerName: currentScope?.name, ownerKind: currentScope?.kind, visibility: "public", metadata: { elixirSpecific: true, isProtocol: true } }
    ctx.symbols.push(protocolSym)
    ctx.symbolByName.set(fullName, protocolSym)
    ctx.pendingImpl = undefined
    // EX-L5 (corrected): same exit-time registration for protocols — the
    // alias belongs to the enclosing scope, not the defining body.
    ctx.pendingDoc = undefined
    // W23-E1: same lexical alias swap as modules (protocols are scopes too).
    scopeStack.push({ node, name: fullName, kind: ASTEngine.SymbolKind.Interface, complexity: 0, symbol: protocolSym, savedAliases: ctx.aliases })
    ctx.aliases = Object.create(ctx.aliases)
    return true
  }

  private processImpl(node: Node, ctx: ElixirContext, currentScope: Scope | undefined, scopeStack: Scope[]): boolean {
    ctx.pendingImpl = undefined
    // A defimpl-shaped call in a declaration head (defmacro defimpl(name,
    // opts)) is the macro head, not a protocol implementation — the same
    // class as ELXD4 (defstruct heads). Without this the defimpl MACRO
    // itself fabricates impl:Unknown, pollutes the scope stack, and drops
    // the macro body's real call edges (ELXD7, kernel.ex:5745).
    if (this.isDefHead(node) || this.isInAttribute(node) || this.isInQuotedCode(node)) return false
    const argsNode = this.findChild(node, (c) => c?.type !== "identifier" && c?.type !== "do_block")
    if (!argsNode) return false
    // Pure AST: aliases[0] is the protocol, aliases[1] (or the `for:` pair
    // value) is the target type. No source-text splitting.
    const aliases = this.filterChildren(argsNode, (c) => c?.type === "alias")
    const protocol = aliases.length > 0 && aliases[0] ? this.resolveAlias(aliases[0].text, ctx) : "Unknown"
    let forType = "Unknown"
    // W23 (review finding, fixture defimpl-target-forms): `defimpl P, for:
    // [A, B]` is a valid MULTI-TYPE implementation — the old path passed the
    // RAW list text through resolveAlias, minting a garbage impl name and
    // edge target ("[A, B]"). Valid `for:` values are one alias or a list
    // of aliases.
    const forTypeList: string[] = []
    let forTypeListNode: Node | null = null
    const keywordsNode = this.findChild(argsNode, (c) => c?.type === "keywords")
    if (keywordsNode) {
      for (let i = 0; i < keywordsNode.namedChildCount; i++) {
        const pair = keywordsNode.namedChild(i)
        if (!pair || pair.type !== "pair") continue
        const kw = this.findChild(pair, (c) => c?.type === "keyword")
        if (kw && this.stripAfterColon(kw.text) === "for" && pair.namedChildCount > 1) {
          const val = pair.namedChild(1)
          if (!val) continue
          if (val.type === "list") {
            forTypeListNode = val
            for (let k = 0; k < val.namedChildCount; k++) {
              const el = val.namedChild(k)
              if (el && el.type === "alias") forTypeList.push(this.resolveAlias(el.text, ctx))
            }
            forType = forTypeList.length > 0 ? forTypeList[0] : "Unknown"
          } else {
            forType = this.resolveAlias(val.text, ctx)
          }
        }
      }
    }

    // Name the implementation by its target type (OrderBook), not the
    // protocol-qualified form — the Implements edge records the protocol
    // relationship. Single-argument form (`defimpl String.Chars do` nested
    // in a module) implements the protocol FOR THE ENCLOSING MODULE —
    // without this the implementation takes the protocol's own name, forging
    // a self-loop edge and mis-owning its methods (ELXD6, date.ex:1167).
    const forTypeAlias = aliases.length > 1 ? this.resolveAlias(aliases[1].text, ctx) : forType
    const implName = forTypeAlias && forTypeAlias !== "Unknown" ? forTypeAlias : (currentScope ? currentScope.name : protocol)
    // ── E2 (2026-11-29): THE IMPLEMENTATION HAS ITS OWN NAME — `Protocol.Type` ────────────────────
    //
    // `defimpl Sized, for: Tuple` creates the module **`Sized.Tuple`** at runtime; that is the name
    // Elixir itself gives it (protocol consolidation dispatches to `Protocol.Type`), and it is what a
    // caller of the implementation would have to write. This lane named the symbol after the TARGET
    // TYPE instead, so every protocol-implemented type got a SECOND declaration carrying its own name:
    // MEASURED over 1,363 files (`.tmp-ex/dupstruct.ts`), 175 defimpl symbols of which **81 duplicated
    // an existing module/class name**, and `Date` was published four times (module + struct + two
    // impls). That duplicate is a large share of `instantiates`' 1,567 ambiguous rows and of
    // `exports`' 405: a `%Duration{}` cannot be resolved when `Duration` is declared twice.
    //
    // The IMPLEMENTS edge is unchanged and still names the PAIR with the TYPE as its source
    // (`Tuple -> Sized`): the relation is "this type implements that protocol", which is true whatever
    // the implementation module is called. `metadata.forType` keeps the type, `metadata.protocol` the
    // protocol, so a consumer reading the payload loses nothing.
    const fullName = protocol.length > 0 && implName !== protocol ? `${protocol}.${implName}` : implName
    // W23: a multi-type list mints one implementation symbol per type and
    // one Implements edge per type (each type genuinely implements the
    // protocol); the shared method body's scope rides the FIRST type.
    // Single-type output is byte-identical to the pre-fix behavior.
    // EX-A12: `forType` records the type the implementation is FOR — the
    // single-argument form (`defimpl P do` nested in a module) implements P FOR
    // THE ENCLOSING MODULE, whose name the symbol already carries, so the old
    // `"Unknown"` sentinel there was a PLACEHOLDER LITERAL in the payload
    // (the same literal this lane forbids as a symbol name) sitting next to the
    // real answer. When no type is derivable at all the field is ABSENT, which
    // is what "unknown" is allowed to look like in a payload.
    const resolvedForType: string | string[] | undefined =
        forTypeList.length > 0 ? forTypeList : (forType !== "Unknown" ? forType : (implName !== protocol ? implName : undefined))
    const implSym: ASTEngine.UniversalSymbol = { name: fullName, kind: ASTEngine.SymbolKind.Class, range: this.nodeToRange(node), scope: currentScope?.name || "", visibility: "public", metadata: { elixirSpecific: true, isProtocolImplementation: true, protocol, ...(resolvedForType !== undefined ? { forType: resolvedForType } : {}) } }
    ctx.symbols.push(implSym)
    ctx.symbolByName.set(fullName, implSym)
    if (forTypeList.length > 1) {
      for (let ti = 1; ti < forTypeList.length; ti++) {
        const tSym: ASTEngine.UniversalSymbol = { name: forTypeList[ti], kind: ASTEngine.SymbolKind.Class, range: this.nodeToRange(node), scope: currentScope?.name || "", visibility: "public", metadata: { elixirSpecific: true, isProtocolImplementation: true, protocol, forType: forTypeList[ti] } }
        ctx.symbols.push(tSym)
        ctx.symbolByName.set(forTypeList[ti], tSym)
      }
    }
    // A degenerate for-less defimpl names nothing real — never a self-loop.
    // (Line fallback made real: `(x)?.a.b + 1 ?? y` short-circuits to NaN,
    // not y — tsc flagged the dead `??`; the intended node fallback now runs.)
    const implLineNode = aliases.length > 1 ? aliases[1] : aliases[0]
    if (forTypeListNode && forTypeList.length > 0) {
      // W23: per-element edges with per-element lines (each list entry has
      // its own name-bearing node).
      for (let k = 0; k < forTypeListNode.namedChildCount; k++) {
        const el = forTypeListNode.namedChild(k)
        if (!el || el.type !== "alias") continue
        const t = this.resolveAlias(el.text, ctx)
        if (t && t !== "Unknown" && t !== protocol) this.pushRel(ctx, t, protocol, ASTEngine.RelationshipType.Implements, 1.0, { reasonCode: "elixir_defimpl_for_type", ...this.elixirStdlibClaim(protocol) }, el.startPosition.row + 1)
      }
    } else if (implName !== protocol) {
      // THE EDGE NAMES THE TYPE, the symbol names the implementation module (E2): `Tuple -> Sized` is
      // the relation a reader asks for, and `Sized.Tuple` is where its body lives.
      this.pushRel(ctx, implName, protocol, ASTEngine.RelationshipType.Implements, 1.0, { reasonCode: "elixir_defimpl_protocol", ...this.elixirStdlibClaim(protocol) }, implLineNode ? implLineNode.startPosition.row + 1 : node.startPosition.row + 1)
    }
    ctx.pendingDoc = undefined
    // W23-E1: same lexical alias swap as modules (defimpl bodies are scopes).
    scopeStack.push({ node, name: fullName, kind: ASTEngine.SymbolKind.Class, complexity: 0, symbol: implSym, savedAliases: ctx.aliases })
    ctx.aliases = Object.create(ctx.aliases)
    return true
  }

  private processStruct(node: Node, ctx: ElixirContext, currentScope: Scope | undefined) {
    // A defstruct-shaped call in a declaration head (defmacro defstruct(fields))
    // is the macro head, not a struct declaration — same class as def heads
    // (isDefHead) and attributes. Without this the defstruct IMPLEMENTATION
    // itself fabricates struct:defstruct (ELXD4, kernel.ex:5624).
    if (this.isDefHead(node) || this.isInAttribute(node) || this.isInQuotedCode(node)) return
    if (!currentScope) return
    // ELIXIR_FIX2-P6: a struct's name IS its module's name. With no module name
    // there is no struct name, so neither the struct nor its fields are
    // published — naming the struct after the ENCLOSING module would forge a
    // struct that module does not define.
    if (currentScope.unnamedModule) return
    // ── E1 (2026-11-29): ONE ENTITY, ONE DECLARATION ─────────────────────────────────────────────
    //
    // A struct IS its module in Elixir: `defstruct` writes members of the module (`__struct__/0`,
    // `__struct__/1` and the field accessors); it does not mint a second entity carrying the
    // module's name. This lane published BOTH — the module symbol and a `struct` symbol with the same
    // name and `ownerName` — and the duplicate is not cosmetic, it poisons the key space. MEASURED
    // over 1,363 admitted files (`.tmp-ex/dupstruct.ts`): **303 names were published twice** as
    // `module`+`struct`, so every `%Mod{}` construction matches two declarations. That is why
    // `instantiates` read 1,567 ambiguous rows of 1,834 (85%) — `%ArgumentError{}` 362, `%Duration{}`
    // 112 — and why `exports` carried 405 ambiguous rows.
    //
    // The FIELDS are unaffected: they stay `Property` symbols owned by the module (they are the
    // addressable members), and the MODULE now carries `metadata.hasStruct` / `metadata.isException`
    // so a consumer asking "is this a struct" reads one symbol rather than finding two and guessing.
    // The staged `@doc` now documents the module too, which is where a reader of the key space will
    // look for the struct's documentation.
    const structMeta = currentScope.symbol?.metadata as Record<string, unknown> | undefined
    if (structMeta !== undefined) {
      // WHICH MACRO THIS IS COMES FROM THE CALL TARGET, NOT FROM `node.type`. `defstruct` and
      // `defexception` are KERNEL MACROS, so the grammar has no node type for either: the pinned
      // tree-sitter-elixir.wasm (235 node types) declares `call`, `identifier` and `struct`, and
      // NEITHER `defstruct` NOR `defexception`. The previous test compared `node.type` against
      // the literal "defexception", which a parse can never produce — so the exception half was
      // dead and every defexception module was published with `hasStruct` instead of
      // `isException`. The reachable, spelling-independent reading is the identifier the call
      // names (the node this processor was dispatched on, `t === "defstruct" || t === "defexception"`,
      // in the `call` branch). Anything else routed here is not an exception.
      const macroName = this.findChild(node, (c) => c?.type === "identifier")?.text ?? ""
      // `defexception` IS a struct — the Kernel macro injects `defstruct` plus the
      // exception callbacks — so the struct marker is true for BOTH macros and the fixture
      // contract (`defexception-forms` pins `meta.hasStruct` on the exception module) is the
      // one thing about this that was already right. `isException` is the ADDITIONAL fact, and
      // before this fix it was unreachable: every exception module was published as a plain
      // struct and nothing could tell the two apart.
      structMeta.hasStruct = true
      if (macroName === "defexception") structMeta.isException = true
      if (ctx.pendingDoc) {
        const ownerSym = currentScope.symbol
        if (ownerSym !== undefined) {
          ownerSym.comments = [...(ownerSym.comments ?? []), ctx.pendingDoc]
          ;(ownerSym as any).docstring = ctx.pendingDoc
        }
        ctx.pendingDoc = undefined
      }
    }
    // Struct fields (defstruct bids: [], asks: []) → property symbols owned by
    // the enclosing module. M11.11: defstruct keyword pairs are the universal
    // property-equivalent of struct fields in C/Rust/Zig.
    const argsNode = this.findChild(node, (c) => c?.type === "arguments")
    if (argsNode) {
      for (let i = 0; i < argsNode.namedChildCount; i++) {
        const child = argsNode.namedChild(i)
        if (!child) continue
        // defstruct may use the bare keyword form or a list form:
        //   defstruct bids: [], asks: []
        //   defstruct [id: nil, email: ""]
        const kwGroups: Node[] =
          child.type === "keywords" ? [child] :
          child.type === "list" ? this.filterChildren(child, (c) => c?.type === "keywords") : []
        if (child.type === "list") {
          for (let j = 0; j < child.namedChildCount; j++) {
            const el = child.namedChild(j)
            if (!el || el.type !== "atom") continue
            const fieldName = el.text.startsWith(":") ? el.text.slice(1) : el.text
            if (!fieldName) continue
            ctx.symbols.push({ name: fieldName, kind: ASTEngine.SymbolKind.Property, range: this.nodeToRange(el), ownerName: currentScope.name, ownerKind: currentScope.kind, scope: currentScope.name, visibility: "public", metadata: { elixirSpecific: true, isStructField: true }, ...({ qualifiedName: `${currentScope.name}.${fieldName}` } as any) })
          }
        }
        for (const kwGroup of kwGroups) {
          for (let j = 0; j < kwGroup.namedChildCount; j++) {
            const pair = kwGroup.namedChild(j)
            if (!pair || pair.type !== "pair") continue
            const kwNode = this.findChild(pair, (c) => c?.type === "keyword" || c?.type === "quoted_keyword")
            if (!kwNode?.text) continue
            // Quoted keys (`defstruct ["a": 1]`) carry the name in a
            // quoted_keyword node — strip the quotes after the colon (ELXD5).
            const fieldName = this.stripQuotes(this.stripAfterColon(kwNode.text))
            if (!fieldName) continue
            ctx.symbols.push({ name: fieldName, kind: ASTEngine.SymbolKind.Property, range: this.nodeToRange(pair), ownerName: currentScope.name, ownerKind: currentScope.kind, scope: currentScope.name, visibility: "public", metadata: { elixirSpecific: true, isStructField: true }, ...({ qualifiedName: `${currentScope.name}.${fieldName}` } as any) })
          }
        }
      }
    }
  }

  /**
   * M60 (#924, elixir E): the parts of a binary_operator read RELATIVE TO ITS OPERATOR
   * TOKEN, never by absolute child index. A comment between a definition head and its
   * `when` guard is an extra node that lands at index 1, so `child(1)` published the
   * COMMENT as the function name (measured: list.ex:783; node shape in
   * script/m14/tmp/c924-elixir-head-shape.ts — [0]left call, [1] comment,
   * [2]operator `when`, [3]right guard).
   */
  private binaryPart(node: Node, part: "operator" | "left" | "right"): Node | null {
    let opIdx = -1
    for (let i = 0; i < node.childCount; i++) {
      const c = node.child(i)
      if (c && !c.isNamed) { opIdx = i; break }
    }
    if (opIdx === -1) return null
    if (part === "operator") return node.child(opIdx)
    // A COMMENT is not an operand. The measured shape of a comment-split head is
    // [left call][comment][operator when][right guard], so the nearest named child before
    // the operator IS the comment, and taking it as the head published the analyzer's
    // Unknown fallback — caught by the publication dump's --all, NOT by the census probe
    // (that file publishes the same name from its OTHER clauses, so the name was present
    // for the wrong reason). Trivia is skipped on both sides.
    const isTrivia = (c: Node) => c.type === "comment"
    if (part === "left") {
      for (let i = opIdx - 1; i >= 0; i--) {
        const c = node.child(i)
        if (c && c.isNamed && !isTrivia(c)) return c
      }
      return null
    }
    for (let i = opIdx + 1; i < node.childCount; i++) {
      const c = node.child(i)
      if (c && c.isNamed && !isTrivia(c)) return c
    }
    return null
  }

  /**
   * HOW MANY PARAMETERS OF THIS HEAD CARRY A DEFAULT (`def f(a, b \\ 1)` -> 1).
   *
   * The grammar writes a default as a `binary_operator` inside the head's `arguments` (left = the
   * parameter, right = the default expression), so the count is syntactic and needs no type knowledge.
   * Used by E3b to publish the lower arities the compiler generates.
   */
  private defaultParameterCount(actualCall: Node | undefined): number {
    if (!actualCall) return 0
    let args: Node | null = null
    for (let i = 0; i < actualCall.namedChildCount; i++) {
      const c = actualCall.namedChild(i)
      if (c && c.type === "arguments") { args = c; break }
    }
    if (args === null) return 0
    let n = 0
    for (let i = 0; i < args.namedChildCount; i++) {
      const c = args.namedChild(i)
      if (c && c.type === "binary_operator") n++
    }
    return n
  }

  private processFunction(node: Node, defType: string, ctx: ElixirContext, currentScope: Scope | undefined, scopeStack: Scope[]): boolean {
    // A def-shaped call nested in another declaration head is the inner
    // signature (`defmacro def(sig)`, `def defguard(...)`) — never a new
    // definition (ELXD23). Without this the inner head fabricates phantoms
    // (macro "args", function "Unknown"/"sig").
    if (this.isDefHead(node) || this.isInAttribute(node) || this.isInQuotedCode(node)) return false
    if (this.isInsideDefBody(node)) return false
    const sigNodes = this.filterChildren(node, (c) => c?.type !== "identifier" && c?.type !== "do_block")
    if (sigNodes.length === 0) return false

    let actualCall: Node | undefined
    let guardList: string[] = []
    let name = "Unknown"
    let hasPattern = false
    const parameters: ASTEngine.Parameter[] = []

    let sigNode = sigNodes[0]
    if (sigNode && sigNode.type === "arguments" && sigNode.namedChildCount > 0) {
        const first = sigNode.namedChild(0)
        if (first) sigNode = first
    }

    if (sigNode) {
       // M60 (#924, elixir E): the operator and its operands come from binaryPart — a
       // comment between the head and its guard is why child(1) named the function
       // after a COMMENT.
       if (sigNode.type === "binary_operator" && this.binaryPart(sigNode, "operator")?.text === "when") {
          const guardExpr = this.binaryPart(sigNode, "right")
          if (guardExpr) guardList.push(guardExpr.text)
          actualCall = this.binaryPart(sigNode, "left") || undefined
          ctx.patterns["Pattern Matching"] = true
          hasPattern = true
       } else {
          actualCall = sigNode
       }
    }

    if (actualCall) {
        if (actualCall.type === "call") {
            const innerId = this.findChild(actualCall, (c) => c?.type === "identifier")
            if (innerId) name = innerId.text
            const innerArgs = this.findChild(actualCall, (c) => c?.type === "arguments")
            if (innerArgs) {
               for (let i=0; i < innerArgs.namedChildCount; i++) {
                   const argChild = innerArgs.namedChild(i)
                   if (!argChild) continue
                   // Parameter name: the bare identifier when the argument is
                   // an identifier or a `name = default` binary_operator.
                   let paramName = "_"
                   if (argChild.type === "identifier") paramName = argChild.text
                   else if (argChild.type === "binary_operator" && argChild.childCount > 0 && argChild.child(0)?.type === "identifier") paramName = argChild.child(0)!.text
                   // EX-L6: a literal/pattern argument (`def multi(1)`) is an
                   // UNNAMED parameter — its source text is not a name.
                   parameters.push({ name: paramName, type: "dynamic" })
                   if (argChild.text.indexOf(":") !== -1 || argChild.text.indexOf("%") !== -1 || argChild.text.indexOf("_") !== -1 || argChild.text.startsWith("[")) {
                       hasPattern = true
                       ctx.patterns["Pattern Matching"] = true
                   }
               }
            }
        } else if (actualCall.type === "identifier") {
            name = actualCall.text
        } else if (actualCall.type === "binary_operator") {
            name = actualCall.childCount > 1 ? actualCall.child(1)?.text || "Unknown" : "Unknown"
            parameters.push({ name: actualCall.childCount > 0 ? actualCall.child(0)?.text || "left" : "left", type: "dynamic" })
            parameters.push({ name: actualCall.childCount > 2 ? actualCall.child(2)?.text || "right" : "right", type: "dynamic" })
        } else if (actualCall.type === "block" || this.findChild(actualCall, (c) => c?.type === "operator_identifier") !== null) {
          // EX-A15: a PARENTHESIZED operator definition with no argument list —
          // `defmacro (..) do … end`, how Kernel defines the zero-arity range
          // operator. The grammar shapes the name as
          // `arguments > block > operator_identifier`, which no earlier branch
          // recognised, so the definition fell through to the EX-D9
          // placeholder: elixir's own kernel.ex:4347 published a macro named
          // `Unknown`, and a second parenthesized operator in the same module
          // MERGED into it (both arity 0), so one real definition was invisible
          // and one row stood for two. The operator token is statically
          // nameable, so it is named.
          const opNode = this.findChild(actualCall, (c) => c?.type === "operator_identifier")
          if (opNode?.text) {
              name = opNode.text
              // `defmacro (..)` has no argument list — the macro receives the one
              // AST argument, so arity 1. A parenthesized operator WITH
              // arguments (`def (op)(a, b)`) is an ERROR node in this grammar
              // whose `(a, b)` sibling is still readable, so take the parameter
              // list from there rather than guessing one operand.
              const siblingArgs = this.filterChildren(actualCall.parent ?? ({ namedChildCount: 0, namedChild: () => null } as any), (c) => c?.type === "arguments")[0]
              if (siblingArgs) {
                  for (let i = 0; i < siblingArgs.namedChildCount; i++) {
                      const a = siblingArgs.namedChild(i)
                      if (a) parameters.push({ name: a.type === "identifier" ? a.text : "_", type: "dynamic" })
                  }
              } else {
                  parameters.push({ name: "operand", type: "dynamic" })
              }
          } else {
            // ELIXIR_FIX2-P1. These three lines read the OPERATOR shape out of a
            // binary_operator node. They were left UNCONDITIONAL inside this
            // branch, so on every `defmacro (..)` they ran AFTER the operator
            // name had been taken correctly and overwrote it: binaryPart on a
            // `block` returns its first ANONYMOUS child, which is the `(` token,
            // so `defmacro (..)` published a macro named "(" with arity 3 (the
            // one operand plus two fabricated ones) and `defmacro (---)`
            // published arity 4. Measured on this lane's own fixture
            // paren-operator-forms, which has been FAILING on the inherited
            // baseline (validation/m14/fixture-baseline.json says elixir: 0
            // failures) rather than passing:
            //   53b5ec1ac (EX-A15 lands)  macro ..  arity 1   macro --- arity 2
            //   a7368a806 (#924 E half)   macro Unknown arity 0, heads 3
            //   1ce88e403 (merge m48)     macro (   arity 3   macro (   arity 4
            // The binary_operator arm above already reads the same three fields
            // on the node type that HAS them, so this else keeps the old
            // behaviour for a node that matched the `||` without being a block.
            name = this.binaryPart(actualCall, "operator")?.text || "Unknown"
            parameters.push({ name: this.binaryPart(actualCall, "left")?.text || "left", type: "dynamic" })
            parameters.push({ name: this.binaryPart(actualCall, "right")?.text || "right", type: "dynamic" })
          }
        } else if (actualCall.type === "unary_operator") {
            // Unary operator definition (`def +value`) — the name is the
            // operator token, the operand the single parameter (ELXD24).
            for (let i = 0; i < actualCall.childCount; i++) {
              const c = actualCall.child(i)
              if (c && !c.isNamed) { name = c.text; break }
            }
            const operand = this.findChild(actualCall, (c) => c?.type === "identifier")
            parameters.push({ name: operand?.text || "operand", type: "dynamic" })
        }
    }

    // EX-A14: a `def` with NO BODY is a DECLARATION, not a definition — the
    // protocol callback head (`def size(item)` inside `defprotocol`), the one
    // Elixir form where a bodiless def is legal and meaningful. Marked at the
    // TOP level too, because that is the field the indexer binds to
    // brain_symbol.is_declaration (#612) and the C/Clean lanes already set it
    // for their prototypes. Detection is structural: no `do_block` child and no
    // `do:` keyword pair in the arguments (a single-line `def f(x), do: y` has
    // the pair, so it is never mistaken for a head).
    const isDeclaration = !this.hasDefBody(node) && defType === "def"
    const visibility = (defType === "defp" || defType === "defmacrop" || defType === "defguardp") ? "private" : "public"
    let isGenCallback = false, isSupCallback = false

    if (name === "init" || name === "handle_call" || name === "handle_cast" || name === "handle_info" || name === "terminate") isGenCallback = true

    let isSupervisor = false
    if (currentScope) {
        const ownerSym = ctx.symbolByName.get(currentScope.name)
        if (ownerSym?.metadata?.isSupervisor) isSupervisor = true
    }

    if (name === "init" && isSupervisor) isSupCallback = true

    const arity = parameters.length
    const fnId = `${currentScope?.name || ""}.${name}/${arity}`
    // ELX-EXPORTS: the override edge needs the PRIOR declaration's line and the
    // module's `defoverridable` marks, and both hang off this identity — so both
    // are read HERE, before this declaration becomes the most recent one. Read
    // after the write and every redefinition would report its own line as the
    // prior one.
    const declLine = node.startPosition.row + 1
    this.recordOverride(ctx, currentScope?.name, name, arity, ctx.lastDeclLine.get(fnId), declLine)
    ctx.lastDeclLine.set(fnId, declLine)
    // EX-EX5: the `@impl` claim is CONSUMED here — it either publishes the
    // override or it is dropped, so a stale claim can never attach to a later
    // definition. The target is `${contract}.${name}`: the callback the
    // behaviour/protocol declares, which is the symbol a consumer resolves. The
    // class is `structural` (the tier name): the annotation's text NAMES the
    // contract, so the evidence is syntax rather than context.
    const pendingImpl = ctx.pendingImpl
    ctx.pendingImpl = undefined
    if (pendingImpl && name !== "Unknown" && !isDeclaration) {
      const implOwner = currentScope?.name ?? ""
      let contract = ""
      if (pendingImpl.candidates.length === 1) contract = pendingImpl.candidates[0]!
      else {
        // The `declared_callback` form: the `@callback` this module declares
        // names exactly one of the candidate contracts. Ambiguity stays SILENT.
        const declared = ctx.moduleCallbacks[implOwner] ?? []
        if (declared.includes(name)) {
          const owners = pendingImpl.candidates.filter((b) => (ctx.moduleCallbacks[b] ?? []).includes(name))
          if (owners.length === 1) contract = owners[0]!
        }
      }
      if (contract) {
        this.pushRel(ctx, fnId, `${contract}.${name}`, ASTEngine.RelationshipType.Overrides, 1.0,
          { elixirSpecific: true, evidenceClass: "structural", overrideForm: pendingImpl.form, reasonCode: "elixir_impl_annotation", ...this.elixirStdlibClaim(contract) }, declLine)
      }
    }

    // Universal-kind mapping: defmacro/defmacrop/defguard/defguardp → Macro;
    // interface (defprotocol) and class (defimpl) members → Method; module
    // functions (def/defp/defdelegate) stay Function.
    let symbolKind = ASTEngine.SymbolKind.Function
    if (defType === "defmacro" || defType === "defmacrop" || defType === "defguard" || defType === "defguardp") {
      symbolKind = ASTEngine.SymbolKind.Macro
    } else if (currentScope && (currentScope.kind === ASTEngine.SymbolKind.Interface || currentScope.kind === ASTEngine.SymbolKind.Class)) {
      symbolKind = ASTEngine.SymbolKind.Method
    }

    const specKey = `${currentScope?.name ?? ""}/${name}/${arity}`
    const parkedSpec = ctx.callbackSpecs[specKey]
    const parkedOptional = currentScope?.name ? ctx.optionalCallbacks[currentScope.name] : undefined

    if (ctx.functionHeads[fnId]) {
        const existing = ctx.functionHeads[fnId]!
        // `heads` counts CLAUSES, so a clause counts only when it has a BODY.
        // A `@callback` that seeded this identity is a declaration and carries
        // no clause, and a bodiless `def` head is a declaration too — while
        // `def twice(y)` + `def twice(y), do: y` is two heads of one function,
        // because the second one has a body.
        if (!isDeclaration) existing.metadata!.heads = (existing.metadata!.heads as number) + 1
        if (parkedSpec) existing.metadata!.callbackSpec = parkedSpec
        if (isDeclaration) {
            if (!existing.isDeclaration) { existing.isDeclaration = true; existing.metadata!.isBodylessDeclaration = true }
            existing.metadata!.isDeclaration = true
        } else {
            // A clause WITH a body makes the merged symbol a DEFINITION, even if
            // its first clause was a bodiless head (`def f(y)` + `def f(y), do:
            // y`) or a `@callback` of the same name was parked for it: leaving
            // the flag on would be a false statement about the symbol.
            existing.isDeclaration = undefined
            existing.metadata!.isBodylessDeclaration = undefined
            if (parkedSpec) existing.metadata!.isCallbackDeclaration = true
        }
        // EX-A8: a MERGED multi-clause definition's extent is the whole
        // function — first clause start .. LAST CLAUSE end. The symbol keeps
        // the first clause's start (its declaration site, which is what the id
        // and the name-line contract are built on) and the end follows the last
        // clause, exactly the rule real-clean-analyzer.ts already applies to a
        // multi-clause `f x = ...` definition. Before this the payload claimed
        // `heads: 7` while the range covered ONE clause: measured 2,321 merged
        // groups in 559 elixir-repo files, of which 184 in a 60-file ecto_sql
        // slice (`def loaders/2` heads=7, range 211..211), so any consumer that
        // asks "is this symbol here?" (LSP document symbols, the indexer's
        // enclosing-span attribution, a hover over clause 3) could not see the
        // definition it was asking about.
        //
        // The span is first..last and NOT clause-by-clause because a span can
        // only be one — and because first..last alone is lossy in the other
        // direction: measured on elixir@024beb1b, 195 of 2,321 merged groups
        // (8.4%) have OTHER declarations between their first and last clause
        // (`Date.to_string/1` spans 335..1170 and swallows 54 defs). So the
        // exact per-clause ranges ride `metadata.clauseRanges`: the span is the
        // function, the list is the clauses, and neither is inferable from the
        // other.
        this.extendRange(existing, this.nodeToRange(node))
        // Defensive: EX-A14 lets a `@callback` seed the same merge key, and a
        // callback has no CLAUSE, so its list starts empty. (Caught the hard
        // way: an unguarded push here threw on the first callback+def pair, and
        // the engine's timeout path downgraded it to a "basic parse result" —
        // the exact silent-failure shape registered as R4 in the review.)
        let clauseRanges = existing.metadata!.clauseRanges as ASTEngine.UniversalSymbol["range"][] | undefined
        if (!clauseRanges) { clauseRanges = []; existing.metadata!.clauseRanges = clauseRanges }
        clauseRanges.push(this.nodeToRange(node))
        if (hasPattern) existing.metadata!.hasPatternMatching = true
        if (guardList.length > 0) {
            let existingGuards = existing.metadata!.guards as string[] || []
            for (let i = 0; i < guardList.length; i++) {
                existingGuards.push(guardList[i])
            }
            existing.metadata!.guards = existingGuards
        }
    } else {
        const symbol: ASTEngine.UniversalSymbol = {
            name, kind: symbolKind, range: this.nodeToRange(node), scope: currentScope?.unnamedModule ? "" : (currentScope?.name || ""), ownerName: currentScope?.unnamedModule ? undefined : currentScope?.name, ownerKind: currentScope?.unnamedModule ? undefined : currentScope?.kind, visibility, parameters,
            // ── E3 (2026-11-29): THE IDENTITY IS `Owner.name/arity` ────────────────────────────────
            //
            // Elixir dispatches on name+arity: `Path.join/1` and `Path.join/2` are DIFFERENT
            // functions, and the VM, the docs and `&Mod.fun/2` captures all spell them that way. This
            // lane published the bare name, so every arity-overloaded function counted as several
            // declarations of ONE name. MEASURED (`tmp-ex/keyspace.ts`): of 15,316 qualified names,
            // **855 were declared more than once**, and the top ambiguous call targets were exactly
            // those — `Path.join` 2, `Enum.reduce` 2, `Process.get` 2, `Kernel.raise` 2 — which is
            // 6,915 of the 9,250 `ambDeclOnly` call rows.
            //
            // `qualifiedName` is what the key space answers to (`incoming-gate.ts` counts it as a second
            // spelling of the same declaration; `pool-worker.ts` stores it as the store's
            // `qualified_name`), so spelling it here — with the SAME spelling the `calls` target now uses
            // (E4) — is one rule on both sides. The bare `name` stays exactly as it was, because
            // `contains`/`exports` are name-scoped member edges and every consumer reads them.
            ...(currentScope?.unnamedModule || !currentScope?.name
              ? {}
              : ({ qualifiedName: `${currentScope.name}.${name}/${arity}` } as any)),
            ...(isDeclaration ? { isDeclaration: true } : {}),
            metadata: {
                elixirSpecific: true, isMacro: defType.indexOf("macro") !== -1, arity, heads: 1, clauseRanges: [this.nodeToRange(node)],
                // ELIXIR_FIX2-P6: the declaration is real, its OWNER is not
                // knowable (the enclosing defmodule's name is a variable or a
                // computed expression). Recorded so a consumer can see WHY the
                // symbol has no owner, instead of inferring a bug.
                ...(currentScope?.unnamedModule ? { elixirOwnerUnknown: "un-nameable enclosing defmodule/defprotocol" } : {}),
                hasPatternMatching: hasPattern, guards: guardList, isGenServerCallback: isGenCallback, isSupervisorCallback: isSupCallback,
                ...(isDeclaration ? { isBodylessDeclaration: true, isDeclaration: true } : {}),
                ...(parkedSpec ? { callbackSpec: parkedSpec, isCallbackDeclaration: true } : {}),
                ...(parkedOptional && parkedOptional.includes(name) ? { isOptionalCallback: true } : {}),
            }
        }
        ctx.symbols.push(symbol)
        ctx.functionHeads[fnId] = symbol
        // DEFAULT ARGUMENTS GENERATE THE LOWER ARITIES (E3b, 2026-11-29). `def f(a, b \\ 1)` defines
        // BOTH `f/1` and `f/2` — not a modelling choice, but what the compiler emits, and Elixir's own
        // docs index both. MEASURED: 735 such heads in the corpus. Each generated arity is published as
        // its own symbol (same name and range, `metadata.generatedByDefaultArg`) so a qualified call at
        // the lower arity resolves; `contains`/`exports` SKIP these rows, so a member is still declared
        // ONCE on the surfaces that are about the declaration rather than about dispatch.
        const defaultCount = this.defaultParameterCount(actualCall)
        if (defaultCount > 0 && currentScope?.name && !currentScope.unnamedModule && name !== "Unknown") {
            for (let k = defaultCount; k >= 1; k--) {
                const generatedArity = arity - k
                if (generatedArity < 0) continue
                ctx.symbols.push({
                    name, kind: symbolKind, range: this.nodeToRange(node), scope: currentScope.name, ownerName: currentScope.name, ownerKind: currentScope.kind, visibility, parameters,
                    ...({ qualifiedName: `${currentScope.name}.${name}/${generatedArity}` } as any),
                    metadata: { elixirSpecific: true, arity: generatedArity, generatedByDefaultArg: true, generatedFromArity: arity, heads: 0 },
                } as ASTEngine.UniversalSymbol)
            }
        }
    }
    // ELXD14: a staged @doc chunk attaches to the definition (first head
    // wins on multi-clause merge); the chunk is consumed either way so a
    // stale doc can never leak onto a later definition.
    const fnSym = ctx.functionHeads[fnId]!
    if (ctx.pendingDoc) {
        if (!fnSym.comments) fnSym.comments = [ctx.pendingDoc]
        // EX-L9: mirror the staged chunk into the ruled docstring channel.
        if (!(fnSym as any).docstring) (fnSym as any).docstring = ctx.pendingDoc
        ctx.pendingDoc = undefined
    }

    // X8 (adversarial): defdelegate DEFINES the local function and delegates
    // to `to:` (optionally renamed via `as:`) — the delegation is a real
    // call; 71+12 corpus definitions previously carried zero dependency
    // signal. The `to:` value's line is the name-bearing line.
    if (defType === "defdelegate" && name !== "Unknown") {
      let toMod = ""
      let asName = ""
      let toLine = node.startPosition.row + 1
      const dscan: Node[] = [node]
      while (dscan.length > 0) {
        const x = dscan.pop()!
        if (x.type === "pair") {
          const kw = this.findChild(x, (c) => c?.type === "keyword")
          const kt = kw ? this.stripAfterColon(kw.text) : ""
          if (kt === "to" && x.namedChildCount > 1) {
            const v = x.namedChild(1)
            if (v?.type === "alias") { toMod = v.text; toLine = v.startPosition.row + 1 }
          } else if (kt === "as" && x.namedChildCount > 1) {
            const v = x.namedChild(1)
            if (v?.type === "atom") asName = v.text.startsWith(":") ? v.text.slice(1) : v.text
          }
          continue
        }
        if (x !== node && (x.type === "do_block" || x.type === "anonymous_function")) continue
        for (let i = x.namedChildCount - 1; i >= 0; i--) { const c = x.namedChild(i); if (c) dscan.push(c) }
      }
      if (toMod) {
        const resolved = this.resolveAlias(toMod, ctx)
        // W24 #17: the delegate edge's source follows the scope-arity rule —
        // the declared function's identity is name+arity (see scopeName).
        const delScope = currentScope ? `${currentScope.name}.${name}/${arity}` : `${name}/${arity}`
        // E4 parity: `defdelegate f(a), to: M` is a call to `M.f/1`, so the delegated target carries the
        // same arity-qualified identity every other qualified call now uses.
        this.pushRel(ctx, delScope, `${resolved}.${asName || name}/${arity}`, ASTEngine.RelationshipType.Calls, 0.9, { elixirSpecific: true, isDelegate: true, reasonCode: "elixir_defdelegate_remote_target", callArity: arity }, toLine)
      }
    }

    // Push a function scope for the body so calls/instantiations inside this
    // function attribute to the function (not the module). EX2-U2: the scope
    // NAME is module-qualified (`MyMod.run`) — bare function names collided
    // across modules, so two different `run/0` functions produced
    // indistinguishable edge sources and the source|type|target dedupe
    // silently deleted one module's call edge (3487 bare-sourced calls on the
    // phoenix corpus). W24 #17 (review E7): the name ALSO carries the ARITY —
    // `run/0` and `run/1` bodies previously shared one identity (`MyMod.run`)
    // and merged, the same collision class one level down; the scope name now
    // equals the symbol's merge key (fnId, `MyMod.run/1`). The SYMBOL keeps
    // its bare name + ownerName; only the scope identity and the edges
    // sourced from it are qualified.
    const scopeName = currentScope ? `${currentScope.name}.${name}/${arity}` : `${name}/${arity}`
    // W23-E1: function bodies are lexical too — an `alias` inside a def
    // scopes to that def, never to the whole module.
    scopeStack.push({ node, name: scopeName, kind: symbolKind, complexity: 0, symbol: fnSym, savedAliases: ctx.aliases })
    // EX-EX12 — this definition's MAP bindings, recorded under the scope identity
    // the member reads are sourced from. Cheap pre-test first: a definition whose
    // text carries no `%{` cannot contain a bare map literal (`%Mod{` does not
    // match, because the character after `%` is the alias's first letter), so the
    // scan is skipped for the majority of definitions — measured on the corpus,
    // 1,344 of 9,492 definitions carry one.
    if (ctx.content.includes("%{")) {
      const bound = this.mapBoundVariables(node)
      if (bound.length > 0) {
        let set = ctx.mapBoundByScope.get(scopeName)
        if (!set) { set = new Set(); ctx.mapBoundByScope.set(scopeName, set) }
        for (const b of bound) set.add(b)
      }
      // E7 - and this definition's STRUCT bindings, under the same scope identity. The same cheap
      // pre-test covers both: a definition with no `%{` binds neither a map nor a struct.
      const structBound = this.structBoundVariables(node)
      if (structBound.size > 0) {
        let m = ctx.structBoundByScope.get(scopeName)
        if (!m) { m = new Map(); ctx.structBoundByScope.set(scopeName, m) }
        // E7 - THE WRITTEN NAME IS RESOLVED HERE, where the alias map of this very definition is in
        // force: `%User{} = u` under `alias MyApp.Accounts.User` proves `MyApp.Accounts.User`, and a
        // short spelling that never reaches the declared owner's full name would turn a PROVEN read
        // into an unresolvable target (measured: 447 lost resolutions when the raw text was used).
        for (const [v, mod] of structBound) if (!m.has(v)) m.set(v, this.resolveAlias(mod, ctx))
      }
    }
    ctx.aliases = Object.create(ctx.aliases)
    return true
  }

  private processDirective(node: Node, target: string, ctx: ElixirContext, currentScope: Scope | undefined, scopeStack: Scope[]) {
     // EX-EX13: a directive-SHAPED call inside a DECLARATION HEAD is the head.
     // `defmacro import(module, opts)` (Kernel's own `import/2`,
     // lib/elixir/lib/kernel/special_forms.ex:680) walks as a call named
     // `import`, matched DIRECTIVES, and published `imports <Mod>.import/2 ->
     // module` — a dependency on the macro's own PARAMETER name, which is not a
     // module and is never a stored symbol. `require`/`use`/`alias` heads are the
     // same shape. Every other declaration processor in this file already applies
     // `isDefHead`; the directive path was the one that did not.
     if (this.isDefHead(node)) return
     // R7-NAMES D2/D3, the other half of the same gate: a directive-SHAPED call
     // inside an ATTRIBUTE is the attribute's own text. `@spec require(R7Alias) ::
     // :ok` names a module it merely MENTIONS — the walk reached the signature
     // call, `t === "require"` matched DIRECTIVES, and the alias table turned
     // `R7Alias` into `:lists`, publishing `references R7DirectiveNames -> :lists`
     // for a typespec (r7-directive-names forbids it at line 34). An attribute is
     // declarative: nothing inside it is module code.
     if (this.isInAttribute(node)) return
     const argsNode = this.findChild(node, (c) => c?.type !== "identifier")
     if (!argsNode) return
     // R7-NAMES D1/D2/D3: a directive's module name is its FIRST ARGUMENT'S OWN
     // NAME. The general `extractName` fell back to the whole `arguments` text
     // whenever that child was not an alias/identifier/dot, and an Elixir
     // directive may name an ATOM module with options — `alias :lists, as:
     // MyList`, `import :lists, except: [flatten: 1]`, `require :gen_server,
     // warn: false`. Measured on 559 corpus files: 15 `references` and 4 `calls`
     // endpoints carried the OPTION TEXT as part of the module name
     // (`references -> ":lists, as: MyList"`, kernel/alias_test.exs:17). A
     // computed or option-bag first argument is unreadable and now emits NOTHING
     // rather than its source text.
     const rawModuleName = this.extractDirectiveName(argsNode)
     if (!rawModuleName) return
     // __MODULE__ means the lexically enclosing MODULE — never a function
     // scope (`alias` inside a def body still refers to the module).
     let modScope: string | undefined
     for (let i = scopeStack.length - 1; i >= 0; i--) {
       const k = scopeStack[i].kind
       if (k === ASTEngine.SymbolKind.Module || k === ASTEngine.SymbolKind.Interface) { modScope = scopeStack[i].name; break }
     }
     // __MODULE__-prefixed aliases (`alias __MODULE__.Endpoint`,
     // `alias __MODULE__.{A, B}`) resolve against the enclosing module
     // (ELXD21) — the literal prefix names no real module. With no
     // enclosing module (degenerate top-level) the literal stands.
     const resolveSelf = (name: string): string => {
       if (!name.startsWith("__MODULE__") || !modScope) return name
       return modScope + name.slice("__MODULE__".length)
     }
     const moduleName = this.resolveAlias(resolveSelf(rawModuleName), ctx)
     // ELIXIR_FIX2-O1: `use N` is the other half of the override rule — N is
     // what the using module can override. Recorded per enclosing module so the
     // post-walk pass can ask "does this file both use N and declare N?".
     if (target === "use" && modScope && moduleName.length > 0) {
       let set = ctx.moduleUses.get(modScope)
       if (!set) { set = new Set(); ctx.moduleUses.set(modScope, set) }
       set.add(moduleName)
     }

      // Dependency targets: exactly one module, except multi-alias
      // (`alias Foo.{Bar, Baz}`) which expands to one dependency per member
      // (ELXD20) — the bare prefix alone is not a module and emits nothing.
      // Dependency targets: exactly one module, except multi-alias
      // (`alias Foo.{Bar, Baz}`) which expands to one dependency per member
      // (ELXD20) — the bare prefix alone is not a module and emits nothing.
      // X12 (adversarial): each dep carries ITS OWN name-bearing line — the
      // multi-line member list previously pinned every member to the prefix
      // line. The ANALYZER-side line is per-node; the dedupe key still holds
      // the resolved name.
      let deps: { name: string; line: number }[] = [{ name: moduleName, line: argsNode.startPosition.row + 1 }]
      // M60 (#924, elixir E): the group form is a DEPENDENCY shape, not an alias-only
      // one. `import Module.Types.{Helpers, Descr}` names two modules —
      // Module.Types.Helpers and Module.Types.Descr — while the brace group is an
      // EXPRESSION, and it was published verbatim as the reference target (measured:
      // module/types/pattern.ex:9). ELXD20 already ruled the shape for `alias` ("the
      // bare prefix alone is not a module and emits nothing"); this applies the same
      // rule to use/import/require. Alias REGISTRATION stays alias-only: a plain
      // `import Foo.Bar` does not create the local alias `Bar` in Elixir, so this edit
      // changes nothing but the published module NAMES.
      if (target !== "alias") {
          const groupDot = this.findChild(argsNode, (c) => c?.type === "dot" && !!this.findChild(c, (d) => d?.type === "tuple"))
          const groupTuple = groupDot ? this.findChild(groupDot, (c) => c?.type === "tuple") : undefined
          if (groupDot && groupTuple) {
            deps = []
            const rawPrefix = this.findChild(groupDot, (c) => c?.type === "alias")?.text
              ?? this.findChild(groupDot, (c) => c?.type === "identifier" && c.text === "__MODULE__")?.text ?? ""
            const prefix = this.resolveAlias(resolveSelf(rawPrefix), ctx)
            for (const kid of this.filterChildren(groupTuple, (c) => c?.type === "alias" || c?.type === "dot")) {
              const full = prefix ? `${prefix}.${kid.text}` : kid.text
              if (full) deps.push({ name: full, line: kid.startPosition.row + 1 })
            }
          }
      }
      if (target === "alias") {
          // alias Foo.Bar          → aliases["Bar"] = "Foo.Bar"
          // alias Foo.Bar, as: Baz → aliases["Baz"] = "Foo.Bar"
          const multiDot = this.findChild(argsNode, (c) => c?.type === "dot" && !!this.findChild(c, (d) => d?.type === "tuple"))
          const tuple = multiDot ? this.findChild(multiDot, (c) => c?.type === "tuple") : undefined
          if (tuple) {
            deps = []
            const rawPrefix = this.findChild(multiDot!, (c) => c?.type === "alias")?.text
              ?? this.findChild(multiDot!, (c) => c?.type === "identifier" && c.text === "__MODULE__")?.text ?? ""
            const prefix = this.resolveAlias(resolveSelf(rawPrefix), ctx)
            // EX-A18: members may be lowercase — `alias Helper.{make, name}`
            // aliases two FUNCTIONS, and the member node is an `identifier`,
            // not an `alias`, so the expander produced zero dependency edges and
            // zero local aliases for it. Measured 0 in 938 files of the six
            // corpora (latent hole, not a corpus defect), fixed because the hole
            // is one predicate wide and the rule is the same one the uppercase
            // members already follow.
            for (const kid of this.filterChildren(tuple, (c) => c?.type === "alias" || c?.type === "dot" || c?.type === "identifier")) {
              const full = prefix ? `${prefix}.${kid.text}` : kid.text
              const key = kid.text.split(".").pop()
              if (key && full) {
                ctx.aliases[key] = full
                deps.push({ name: full, line: kid.startPosition.row + 1 })
              }
            }
          } else {
            let asName: string | null = null
            const keywordsNode = this.findChild(argsNode, (c) => c?.type === "keywords")
            if (keywordsNode) {
              for (let i = 0; i < keywordsNode.namedChildCount; i++) {
                const pair = keywordsNode.namedChild(i)
                if (!pair || pair.type !== "pair") continue
                const kw = this.findChild(pair, (c) => c?.type === "keyword")
                if (kw && this.stripAfterColon(kw.text) === "as" && pair.namedChildCount > 1) {
                  const val = pair.namedChild(1)
                  if (val) asName = val.text
                }
              }
            }
            const parts = moduleName.split(".")
            const defaultAs = parts[parts.length - 1]
            const key = asName ?? defaultAs
            if (key) ctx.aliases[key] = moduleName
          }
      } else if (target === "use") {
          // Framework detection is root-segment based (ELXD9): the hex
          // package owns its top-level namespace, so `use Plug.Router`
          // marks Plug and any `Phoenix.*` use marks Phoenix. The old
          // substring contract both missed real usage (`Plug.*` was
          // excluded — 21 silent sites across both corpora) and risked
          // false positives (`MyApp.Plugs` contains "Plug").
          const fwRoot = moduleName.split(".")[0]
          if (fwRoot === "Plug") ctx.frameworks["Plug"] = true
          if (fwRoot === "Phoenix") ctx.frameworks["Phoenix"] = true
          if (moduleName === "Phoenix.LiveView" || moduleName.startsWith("Phoenix.LiveView.")) ctx.frameworks["Phoenix LiveView"] = true
          if (fwRoot === "Ecto") ctx.frameworks["Ecto"] = true
          if (moduleName.indexOf("Phoenix.PubSub") !== -1 || moduleName.indexOf("Phoenix.Channel") !== -1) ctx.frameworks["Phoenix Channels"] = true
          if (fwRoot === "Broadway") ctx.frameworks["Broadway"] = true
         // EX2-U3: root-segment equality — the same contract ELXD9 applied to
         // Plug/Phoenix/Ecto two sections up. `use MyApp.GenServerPool` /
         // `use MyApp.SupervisorTree` are not GenServer or Supervisor;
         // substring matching fabricated OTP patterns AND isGenServer /
         // isSupervisor metadata (which then mislabels init/1 as a supervisor
         // callback in processFunction). Corpus: dynamic_supervisor_test.exs
         // falsely reported "Supervision Trees w/o use Supervisor".
         if (moduleName.split(".")[0] === "GenServer") {
             ctx.patterns["Actor Model (OTP)"] = true
             const sym = currentScope ? ctx.symbolByName.get(currentScope.name) : undefined
             if (sym && sym.metadata) { sym.metadata.isGenServer = true; sym.metadata.otpBehavior = "GenServer" }
         }
         if (moduleName.split(".")[0] === "Supervisor") {
             ctx.patterns["Supervision Trees"] = true
             ctx.patterns["Actor Model (OTP)"] = true
             const sym = currentScope ? ctx.symbolByName.get(currentScope.name) : undefined
             if (sym && sym.metadata) { sym.metadata.isSupervisor = true; sym.metadata.otpBehavior = "Supervisor" }
         }
      } else if (target === "import") {
          // ELXD9: same root-segment contract as `use` — `import Plug.Conn`
          // is real Plug usage (12 sites in the phoenix corpus).
          const fwRoot = moduleName.split(".")[0]
          if (fwRoot === "Plug") ctx.frameworks["Plug"] = true
          if (fwRoot === "Phoenix") ctx.frameworks["Phoenix"] = true
          if (fwRoot === "Ecto") ctx.frameworks["Ecto"] = true
          // ELXD17: record :only-constrained imports for call resolution.
          // `import Enum, only: [map: 2]` names its functions locally; bare
          // imports and :except lists (or atom values like `only:
          // :functions`) cannot confirm a target, so only stays undefined.
          if (moduleName) {
            let only: Set<string> | undefined
            let except: Set<string> | undefined
            const kwNode = this.findChild(argsNode, (c) => c?.type === "keywords")
            if (kwNode) {
              for (let i = 0; i < kwNode.namedChildCount; i++) {
                const pair = kwNode.namedChild(i)
                if (!pair || pair.type !== "pair") continue
                const kw = this.findChild(pair, (c) => c?.type === "keyword")
                if (!kw || this.stripAfterColon(kw.text) !== "only" || pair.namedChildCount < 2) continue
                const val = pair.namedChild(1)
                if (val?.type !== "list") continue
                const names = new Set<string>()
                for (const kwGroup of this.filterChildren(val, (c) => c?.type === "keywords")) {
                  for (let j = 0; j < kwGroup.namedChildCount; j++) {
                    const fp = kwGroup.namedChild(j)
                    if (!fp || fp.type !== "pair") continue
                    const fk = this.findChild(fp, (c) => c?.type === "keyword")
                    if (fk?.text) names.add(this.stripAfterColon(fk.text))
                  }
                }
                if (names.size > 0) only = names
              }
              // E15: `except:` is the other half of the same contract — a name it lists is NOT brought in
              // by this import, so the import-scope proof below must not cite this module for it.
              for (let i = 0; i < kwNode.namedChildCount; i++) {
                const pair = kwNode.namedChild(i)
                if (!pair || pair.type !== "pair") continue
                const kw = this.findChild(pair, (c) => c?.type === "keyword")
                if (!kw || this.stripAfterColon(kw.text) !== "except" || pair.namedChildCount < 2) continue
                const val = pair.namedChild(1)
                if (val?.type !== "list") continue
                const names = new Set<string>()
                for (const kwGroup of this.filterChildren(val, (c) => c?.type === "keywords")) {
                  for (let j = 0; j < kwGroup.namedChildCount; j++) {
                    const fp = kwGroup.namedChild(j)
                    if (!fp || fp.type !== "pair") continue
                    const fk = this.findChild(fp, (c) => c?.type === "keyword")
                    if (fk?.text) names.add(this.stripAfterColon(fk.text))
                  }
                }
                if (names.size > 0) except = names
              }
            }
            ctx.importList.push({ module: moduleName, only, except, scope: currentScope?.name ?? "" })
          }
      }

      // use/import/alias/require are module dependencies: one references edge
      // from the containing module to the referenced module (the FP-family
      // module-dep contract, Clojure ns → required libs). A self-directive
      // (`alias IEx.History` inside `defmodule IEx.History`) is a lexical
      // no-op as a dependency — never a self-loop edge (ELXD8). The alias
      // registration above still stands (call resolution needs it).
      if (target === "use" || target === "import" || target === "alias" || target === "require") {
          for (const dep of deps) {
            if (!dep.name) continue
            ctx.imports.push({ module: dep.name, source: dep.name, imported: ["*"], isTypeOnly: false, range: this.nodeToRange(node) })
            // EX-EX7 (`import` IS the module-dependency directive) sits BESIDE this
            // row, never instead of it: `framework-forms` and `import-only-forms`
            // pin `references OnlyUser -> Enum` / `references PlugUsage ->
            // Plug.Conn` on a PASSING row, and the module view reads the
            // dependency edge. Both edges come from the same directive because they
            // are two true statements (the module-dep reference and the name-
            // bringing import), exactly as §13 of this lane's doc rules for `use`.
            if (dep.name !== currentScope?.name) this.pushRel(ctx, currentScope?.name || "Global", dep.name, ASTEngine.RelationshipType.References, 0.9,
              { reasonCode: `elixir_directive_${target}`, directive: target, ...this.elixirStdlibClaim(dep.name) }, dep.line)
            // ELX-M14 `mixes_in`: `use Mod` is Elixir's MIXIN APPLICATION —
            // `Mod.__using__(opts)` runs inside the using module and injects code
            // into it, which the extended vocabulary records as `mixes_in`
            // (dart's `class A extends B with M1`, php's `use T;`, ruby's
            // include/extend/prepend). It is a 1:1 RELABEL of the former
            // `uses{isMixin:true}` row (2026-10-24): same source (the using
            // module), target, line and confidence; only the stored type changed,
            // and `metadata.isMixin` stays for consumers that read the marker.
            // It is NOT a relabelling of the dependency: `references` is a
            // separate true statement that the module view reads, so BOTH edges
            // come from the same directive, and a self-directive publishes
            // neither (ELXD8, the guard above).
            //
            // `structural` and not a usage class: the directive's text NAMES the
            // module, so the evidence is syntax, not context. The sibling pin
            // `elx4-uses-mixin` records the pushRel DEFAULT (`usage_contextual`)
            // for the same construct, so the two pins disagree about this one
            // field and the disagreement is recorded rather than smoothed over —
            // see §13 of docs/analyzers/elixir.md.
            if (target === "use" && dep.name !== currentScope?.name) {
              this.pushRel(ctx, currentScope?.name || "Global", dep.name, ASTEngine.RelationshipType.MixesIn, 0.9,
                { elixirSpecific: true, isMixin: true, via: "use", evidenceClass: "structural", reasonCode: "elixir_use_mixin_application", ...this.elixirStdlibClaim(dep.name) }, dep.line)
            }
            // imports-ONTOLOGY (`import` = the module-dependency directive):
            // `import Mod` brings Mod's FUNCTIONS and MACROS into this module's
            // scope unprefixed. That is an import statement in the sense the
            // erlang lane established for `-import(Mod, [f/a])` (ER-D41), and
            // `imports` is the relationship `dependencies.ts` reads; `use` is NOT
            // repeated here (it injects code, it does not import names) and
            // `alias`/`require` are neither. Promoted from
            // analyzer/ELIXIR4, which measured it while main emitted the p.10
            // `references` row and NOTHING for the import statement itself —
            // three fixtures (elx4-imports-directive, ontology-directives,
            // r7-directive-names) pin the edge. Class comes from the tier table
            // (`import_based`).
            if (target === "import" && dep.name !== currentScope?.name) {
              this.pushRel(ctx, currentScope?.name || "Global", dep.name, ASTEngine.RelationshipType.Imports, 1.0,
                { elixirSpecific: true, via: "import", reasonCode: "elixir_import_directive", ...this.elixirStdlibClaim(dep.name) }, dep.line)
            }
          }
      }
  }

  // EX-EX11/EX-EX11b: the placeholder spellings an edge ENDPOINT may not take.
  // R7's rule is that an edge endpoint is a SYMBOL NAME; `Unknown` is this
  // analyzer's own "I could not read it" sentinel, so an edge that names it names
  // nothing. `global` is the file-level pseudo-scope and is a legal SOURCE (a
  // directive at the top of a script has no module), never a legal TARGET.
  // `unknown` (lowercase) is deliberately NOT here: that is a name the source
  // really wrote (EX-EX11b).
  /**
   * THE LANGUAGE-NAMESPACE CLAIM for an edge whose target names a module the DISTRIBUTION ships (E5).
   *
   * Returns `{}` unless the target's MODULE PATH (the target minus its member leaf and its `/arity`
   * suffix) is in `ELIXIR_STDLIB_MODULES`. The claim is
   * `languageNamespace: [<module path>, "elixir"]` + `languageNamespacePolicy: "strict-absent"`:
   * `namespaceMatchOf` tries the LONGEST prefix of the target first, so naming the module path itself
   * is what makes the row answerable (`Enum.map/2` -> `Enum`), and `strict-absent` makes the arbiter
   * ignore the claim wherever the run declares the target — inside the `elixir` repository the stdlib
   * IS the project, and a project that shadows a name keeps its own answer.
   *
   * WHY THE MODULE PATH AND NOT THE FIRST SEGMENT: `Absinthe.Blueprint` must not be claimed by an
   * `Absinthe` entry, and a gem's module must never ride a stdlib root. The list is closed for exactly
   * this reason (see `ELIXIR_STDLIB_MODULES`), so the rule is "the module path is one the distribution
   * defines", not "the name looks like a module".
   */
  /** The file being analyzed, and its project root (the claim's manifest evidence). */
  private currentFilePath = ""
  private currentProjectRoot: string | null = null

  /**
   * E12 (2026-11-29) - THE PROJECT'S OWN DEPENDENCIES, as `module root spelling -> package name`.
   *
   * This is the `packageScope` evidence, and it is read from the SAME manifest the arbiter reads
   * (`script/m14/manifest-reader.ts`'s mix.exs rule) with the SAME three spellings per dependency, so the
   * two sides cannot disagree about what a package is called — a disagreement is an `extFAIL`, which is
   * the falsifier this mechanism is held to.
   *
   * MEASURED BEFORE IT WAS BUILT: **271 non-resolved rows** in the admitted corpus name a dependency the
   * project's own mix.exs declares (calls 189, instantiates 28, references 24, imports 10, mixes_in 10,
   * uses 5, implements 5) — `Plug` 174, `:telemetry` 43, `Phoenix.View` 12, `Decimal` 11, `Mint` 8 …
   * It also closes the one exclusion the E6 OTP list made ON PURPOSE: `:telemetry` is a hex package, not
   * an OTP module, so it could not be claimed as OTP — and here it is claimed by the project's own
   * manifest, which is the true statement about it.
   *
   * Cached per directory: the walk from a file to its governing manifest costs one stat per ancestor,
   * once per directory for the whole run.
   */
  private mixDepCache = new Map<string, Map<string, string> | null>()

  private mixDependencyRoots(dir: string): Map<string, string> | null {
    const cached = this.mixDepCache.get(dir)
    if (cached !== undefined) return cached
    let out: Map<string, string> | null = null
    const manifestPath = `${dir}/mix.exs`
    try {
      if (existsSync(manifestPath) && statSync(manifestPath).isFile()) {
        const text = readFileSync(manifestPath, "utf8")
        // E12 — THE MANIFEST IS PARSED BY A STRUCTURAL READER, NOT BY PATTERNS.
        //
        // This function used to carry five regex literals: a `defp? deps do` head match, a runtime
        // `new RegExp` for the closing `end`, a CRLF split, a comment filter and a `tuple` matchAll.
        // The corpus had already forced three extra restrictions onto those patterns (#-comment
        // decoys, the `plt_file: {:no_warn, ...}` dialyzer tuple, `def deps` vs `defp deps`), each
        // added as another guard on the same pattern. `parseMixDependencies` is the same logic with
        // each restriction as a line of code, so a new decoy is a readable case rather than a
        // mysteriously failing match.
        //
        // It records exactly the same three spellings per dependency, because the arbiter's reader
        // and this one must never disagree about what a package is called — that disagreement is
        // this mechanism's own falsifier.
        out = parseMixDependencies(text).roots
      }
    } catch { out = null }
    this.mixDepCache.set(dir, out)
    return out
  }

  /** The governing manifest's dependency roots for THIS file: nearest ancestor `mix.exs`. */
  private governingMixDeps(): Map<string, string> | null {
    if (this.currentFilePath.length === 0) return null
    const stop = this.currentProjectRoot === null ? null : path.resolve(this.currentProjectRoot)
    let dir = path.dirname(path.resolve(this.currentFilePath))
    for (let i = 0; i < 16; i++) {
      const deps = this.mixDependencyRoots(dir)
      if (deps !== null) return deps
      if (stop !== null && dir === stop) return null
      const up = path.dirname(dir)
      if (up === dir) return null
      dir = up
    }
    return null
  }

  /**
   * E12 - THE PACKAGE-SCOPE CITATION. One rule, asked in one place, so every emitter that cites a
   * namespace can also cite a PACKAGE: the longest module-root prefix of the target that the governing
   * mix.exs declares, mapped to that dependency's own name.
   *
   * ⚠ IT NEVER DISPLACES THE NAMESPACE CLAIM. A name that the language itself owns (`Enum`, `:lists`) is
   * cited as a namespace, not as a package — the stdlib check runs first at every call site.
   */
  private elixirPackageClaim(target: string): Record<string, unknown> {
    const bare = stripTrailingArity(String(target ?? ""))
    if (bare.length === 0) return {}
    // ⚠ A BARE NAME IS NEVER A PACKAGE MEMBER. `dataloader(...)` inside a module is a LOCAL call, and the
    // first version of this rule matched its single segment against a dependency named `dataloader` — the
    // census convicted it (5 rows: `dataloader`, `plug` ×4) as a citation keyed on a spelling that is not
    // a module path. The claim requires a qualified target: a dot, or an Erlang `:atom`.
    if (!bare.startsWith(":") && bare.indexOf(".") === -1) return {}
    const deps = this.governingMixDeps()
    if (deps === null || deps.size === 0) return {}
    const segs = stripLeadingAtomSigil(bare).split(".")
    for (let n = Math.min(segs.length, 4); n >= 1; n--) {
      const cand = segs.slice(0, n).join(".")
      const pkg = deps.get(cand)
      if (pkg !== undefined) return { packageScope: { package: pkg, name: cand } }
    }
    return {}
  }

  private elixirStdlibClaim(target: string): Record<string, unknown> {
    const bare = stripTrailingArity(String(target ?? ""))
    // E6: THE OTHER HALF OF THE LANGUAGE. An Erlang module is written `:atom` in Elixir and the module
    // path of `:lists.map/2` is `:lists`; the claim cites the module's ROOT (`:lists`), because
    // `namespaceMatchOf` splits on `.` and tries the longest prefix first — `:lists.map/2` -> `:lists`.
    if (bare.startsWith(":")) {
      const root = bare.split(".")[0] ?? ""
      if (root.length > 1 && ELIXIR_OTP_MODULES.has(root)) {
        // THE ROOT IS SPELLED WITHOUT THE `:` — the arbiter's matcher splits the target on `.`, `::`
        // and `:`, and the leading colon of `:lists` is a SYNTAX marker, not part of the module name.
        // MEASURED (`.tmp-ex/probe-claim.mts`): with the colon in the root list, the claim matched
        // ZERO of its 3,236 rows; without it, `:lists.map/2` yields the segment `lists` and matches.
        return { languageNamespace: [root.slice(1), "erlang"], languageNamespacePolicy: "strict-absent" }
      }
      // E12: an atom target that is not OTP may still be a DEPENDENCY the project declares
      // (`:telemetry`), and the project's own manifest is the evidence for that, not a vocabulary.
      return this.elixirPackageClaim(target)
    }
    const dot = bare.lastIndexOf(".")
    const modPath = dot > 0 ? bare.slice(0, dot) : bare
    if (modPath.length === 0) return {}
    if (ELIXIR_STDLIB_MODULES.has(modPath)) return { languageNamespace: [modPath, "elixir"], languageNamespacePolicy: "strict-absent" }
    // E12: and a project module that is not stdlib may be a declared DEPENDENCY's module root.
    return this.elixirPackageClaim(target)
  }

  private isPlaceholderName(name: string): boolean {
    return name === "Unknown" || name === "global"
  }

  // R7-NAMES: the module name of a `use`/`import`/`alias`/`require` directive,
  // read from its FIRST ARGUMENT NODE only. `alias :lists, as: MyList` names the
  // Erlang module `:lists` — the atom's own text is the name and the options are
  // options. A group form (`import Foo.{Bar, Baz}`) is an EXPRESSION, so the
  // prefix alone is not a module and the caller expands it per member; a computed
  // name (`alias Module.concat(A, B)`) is unreadable and returns "".
  private extractDirectiveName(node: Node): string {
    const first = node.namedChildCount > 0 ? node.namedChild(0) : undefined
    if (!first) return ""
    if (first.type === "alias" || first.type === "identifier") return first.text
    if (first.type === "atom") return first.text
    if (first.type === "dot") {
      const part = (n: Node | null): string => {
        if (!n) return ""
        if (n.type === "dot") return part(n.childForFieldName("left")) + "." + part(n.childForFieldName("right"))
        return n.text
      }
      const left = first.childForFieldName("left")
      const right = first.childForFieldName("right")
      if (left && right) return part(left) + "." + part(right)
      return ""
    }
    return ""
  }

  /**
   * E9 - `renders`: A FUNCTION THAT RENDERS A TEMPLATE FILE.
   *
   * THE EXCLUSION THIS REPLACES WAS WRONG ABOUT ITS OWN EVIDENCE. The spec ruled `renders` out as
   * "grammar-absence", but the corpus carries 164 `.eex` templates and Phoenix's `render/2` plus Mix's
   * generator API (`EEx.eval_file`, `Mix.Generator.create_file`, `copy_file`) all consume one. What was
   * absent was not the relationship, it was a RULE.
   *
   * 👤 THE RULE IS A FILE CLAIM, NOT A NAME CLAIM. The target is the template's project-relative path
   * and it is written ONLY after `existsSync` confirms the file, so the arbiter can check it against
   * the project's own file list and can never refute it. MEASURED before it was built: 15
   * `render(conn, "…")` sites in the admitted corpus, **0** of them naming a template file (they are
   * the framework's own tests, rendering inline strings); 34 template-consuming sites, 11 confirmed on
   * disk. The population is small and that is a fact about the corpus, not a reason to keep calling
   * the relationship absent.
   *
   * ⚠ WHAT IT REFUSES, COUNTED: an interpolated path (`"lib/#{name}.ex"` - 9 sites, a value this pass
   * cannot know), an API not in the known set, a path that does not exist from any candidate base.
   * Each refusal increments `renderUnconfirmed`, so the gap is priced rather than silent.
   */
  private emitTemplateRenders(rootNode: Node, ctx: ElixirContext, filePath: string, projectRoot?: string): void {
    if (!ctx.content.includes(".eex") && !ctx.content.includes("require_file") && !ctx.content.includes("compile_file") && !ctx.content.includes("eval_file")) return
    const RENDER_APIS = new Set([
      "EEx.eval_file", "Mix.Generator.create_file", "Mix.Generator.copy_file", "Mix.Templates.eval",
      "eval_file", "create_file", "copy_file",
    ])
    // E11 - `part_of` IS THE QUOTED INCLUDE, AND ELIXIR HAS ONE: `Code.require_file("test_helper.exs")`
    // splices a PROJECT FILE into the compilation the way C's `#include "x.h"` does, and the fleet's
    // rule for that form is `part_of` (c/cpp/css: "a QUOTED include is the project's own file ->
    // part_of; an ANGLE include is another module's interface -> imports"). The `require`/`import`
    // DIRECTIVES already emit `imports`, which is the angle analogue and stays as it is.
    //
    // MEASURED, and it overturns the old ruling: the spec ruled `part_of` out as "0 include tokens",
    // but a token grep cannot see a call. **252 literal-path sites** exist in the admitted corpus
    // (`Code.require_file("../test_helper.exs")` and friends). A ruling on the wrong instrument is the
    // same defect the `renders` exclusion had, so both are implemented rather than excused.
    const PART_OF_APIS = new Set(["Code.require_file", "Code.compile_file", "Code.eval_file", "require_file", "compile_file"])
    const dir = path.dirname(filePath)
    const root = projectRoot && path.isAbsolute(filePath) ? path.resolve(projectRoot) : null
    const seenLocal = new Set<string>()
    const scopeAt = (line: number): string => {
      // the INNERMOST declaration whose range covers the line - the function a render belongs to.
      let best: { id: string; span: number } | null = null
      for (const sym of ctx.symbols) {
        const kind = String(sym.kind)
        if (kind !== ASTEngine.SymbolKind.Function && kind !== ASTEngine.SymbolKind.Macro && kind !== ASTEngine.SymbolKind.Method) continue
        const r = sym.range
        if (!r || line < r.startLine || line > r.endLine) continue
        const span = r.endLine - r.startLine
        const id = sym.metadata?.arity !== undefined ? `${sym.ownerName ?? sym.scope ?? ""}.${sym.name}/${sym.metadata.arity}` : String(sym.name)
        if (!best || span < best.span) best = { id, span }
      }
      return best?.id ?? ""
    }
    const visit = (n: Node): void => {
      if (n.type === "call") {
        const callee = n.namedChildCount > 0 ? n.namedChild(0) : null
        const api = callee?.text ?? ""
        if (RENDER_APIS.has(api)) {
          const args = this.findChild(n, (c) => c?.type === "arguments")
          const literals: string[] = []
          if (args) {
            for (let i = 0; i < args.namedChildCount; i++) {
              const a = args.namedChild(i)!
              if (a.type === "string") {
                const inner = a.namedChild(0)
                if (inner?.type === "quoted_content") literals.push(inner.text)
                else literals.push(stripSurroundingQuotes(a.text))
              }
            }
          }
          for (const lit of literals) {
            if (lit.length === 0 || lit.includes("#{")) { ctx.renderUnconfirmed++; continue }
            const candidates: string[] = []
            let cur = dir
            for (let up = 0; up < 6; up++) {
              candidates.push(path.join(cur, lit), path.join(cur, "priv", lit), path.join(cur, "templates", lit))
              cur = path.dirname(cur)
            }
            const hit = candidates.find((c) => { try { return existsSync(c) && statSync(c).isFile() } catch { return false } })
            if (!hit) { ctx.renderUnconfirmed++; continue }
            // A FILE CLAIM MUST BE REPO-RELATIVE, OR IT IS NOT A CLAIM (2026-11-29). `facts.files` is
            // spelled repo-relative POSIX, so an ABSOLUTE candidate can never verify - it names a path
            // that is specific to the machine that produced it, and a reader who re-runs the lane
            // elsewhere sees a claim nobody can check. MEASURED: without a project root the census read
            // 247 claims, all of them absolute, and NONE of them verifiable. With no root the row keeps
            // its path target and carries NO claim, and the refusal is counted.
            if (!root) { ctx.renderUnconfirmed++; continue }
            const target = path.relative(root, hit).split(path.sep).join("/")
            const line = n.startPosition.row + 1
            const source = scopeAt(line) || "Global"
            const key = `${source}|${target}`
            if (seenLocal.has(key)) continue
            seenLocal.add(key)
            ctx.rendersEmitted++
            this.pushRel(ctx, source, target, ASTEngine.RelationshipType.Renders, 0.9,
              {
                elixirSpecific: true, isRenderHost: true, renderHost: "eex", renderApi: api,
                importProjectFile: target, reasonCode: "elixir_template_render_file_claim",
              },
              line)
          }
        } else if (PART_OF_APIS.has(api)) {
          const args = this.findChild(n, (c) => c?.type === "arguments")
          const literals: string[] = []
          if (args) {
            for (let i = 0; i < args.namedChildCount; i++) {
              const a = args.namedChild(i)!
              if (a.type !== "string") continue
              const inner = a.namedChild(0)
              literals.push(inner?.type === "quoted_content" ? inner.text : stripSurroundingQuotes(a.text))
            }
          }
          for (const lit of literals) {
            if (lit.length === 0 || lit.includes("#{")) { ctx.renderUnconfirmed++; continue }
            const candidates: string[] = [path.join(dir, lit)]
            let cur = dir
            for (let up = 0; up < 6; up++) { candidates.push(path.join(cur, lit)); cur = path.dirname(cur) }
            const hit = candidates.find((c) => { try { return existsSync(c) && statSync(c).isFile() } catch { return false } })
            if (!hit) { ctx.renderUnconfirmed++; continue }
            if (!root) { ctx.renderUnconfirmed++; continue }
            const target = path.relative(root, hit).split(path.sep).join("/")
            const line = n.startPosition.row + 1
            const source = scopeAt(line) || "Global"
            const key = `part_of|${source}|${target}`
            if (seenLocal.has(key)) continue
            seenLocal.add(key)
            ctx.partOfEmitted++
            this.pushRel(ctx, source, target, ASTEngine.RelationshipType.PartOf, 0.9,
              {
                elixirSpecific: true, includeForm: "quoted", includeApi: api,
                importProjectFile: target, reasonCode: "elixir_code_include_file_claim",
              },
              line)
          }
        }
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) visit(c)
      }
    }
    visit(rootNode)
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
    return { startLine: node.startPosition.row + 1, startColumn: node.startPosition.column + 1, endLine, endColumn: node.endPosition.column + 1, startIndex: node.startIndex, endIndex: node.endIndex }
  }

  // EX-A8: grow a symbol's range to include a later declaration of the SAME
  // definition (a merged multi-clause head). The start never moves — the
  // declaration site is what every id and name-line consumer is built on — and
  // endColumn is only meaningful together with its endLine, so a clause ending
  // on a later line replaces the column and a clause ending on the same line
  // takes the larger one. endIndex follows the same max rule.
  private extendRange(symbol: ASTEngine.UniversalSymbol, r: ASTEngine.UniversalSymbol["range"]): void {
      const cur = symbol.range
      if (r.endLine > cur.endLine) { cur.endLine = r.endLine; cur.endColumn = r.endColumn }
      else if (r.endLine === cur.endLine && r.endColumn > cur.endColumn) cur.endColumn = r.endColumn
      if (typeof r.endIndex === "number" && typeof cur.endIndex === "number" && r.endIndex > cur.endIndex) cur.endIndex = r.endIndex
  }
}
