/**
 * REAL GO ANALYZER — Author: Muhammad Ishaq Khan.
 * WHAT THIS FILE IS. The production `LanguageAnalyzer` for Go (pinned `grammars/tree-sitter-go.wasm`):
 * parses one file and emits the relationships that apply — calls, uses, contains, imports, references,
 * exports, extends, implements, overrides, instantiates, mixes_in, renders. `renders` is Go's
 * TEMPLATE-EXECUTION render host: source = the symbol whose body executes an `html/template`,
 * target = the PUBLISHED template symbol (a package-level var whose initializer constructs it).
 * `text/template` is the measured IMPOSTOR class (151 corpus files, almost all code generators)
 * and publishes no row, and a name-only/runtime identity publishes no row because a name string
 * would let the arbiter bind an unrelated declaration. GO'S EMBEDDING IS SPLIT BY THE
 * CONTRACT AND BOTH HALVES ARE COUNTED: `type T struct{ E }` is implementation COMPOSITION with no
 * declared supertype — the embedded type's methods are promoted into T's method set and Go has no
 * inheritance clause — which is exactly what the `mixes_in` contract names ("the class composes this
 * mixin's implementation into its own supertype chain"), so the STRUCT half is `mixes_in`;
 * `type I interface { J }` composes NO implementation (an interface has none) and is the fleet's
 * interface-inheritance rule (java interface extends interface, rust trait supertrait), so the
 * INTERFACE half stays `extends`. Targets follow the family LEAF
 * contract (Rust M12.18): a selector call publishes its leaf (`strings.ToUpper` -> `ToUpper`) with
 * the qualified spelling in metadata (`callExpression`/`qualifiedType`/`selectorExpression`).
 * WHERE ITS EVIDENCE LIVES. Doc `docs/analyzers/go.md`; spec
 * `script/m14/spec/go-completeness.json`; fixtures `validation/m14/fixtures/go/**`; lane state
 * `validation/m14/verification/GO-STATE.md`; gate + arbiter `script/m14/incoming-gate.ts` and
 * `script/m14/incoming-rule.ts`.
 * WHEN THIS FILE CHANGES, EDIT TOO: the canonical doc, the spec's measured block and emission
 * sites, the fixture(s) pinning the changed surface, and GO-STATE (both axes, same cap); `script/m14/**` is not ours.
 * ARBITER CONTRACT. `classifyEdge` reads an `owner` claim (`isStdlib`, `isExternal`, ...) only where
 * the target names nothing; the declared cause `baseBeyondRunScope` also requires
 * `base === targetOwner(target)`, and a bare leaf has no owner — measured on this lane, 24,385/24,385
 * unresolved edges read `causeRefuted` when their own reasonCode is placed there. A leaf-target claim
 * must therefore be the external kind, and only where this file PROVES the target's origin (the
 * closed Go stdlib package set below), never a shape guess.
 */

// Utility functions to avoid array methods
function stringIncludes(str: string, val: string): boolean {
  if (!str) return false
  return str.indexOf(val) !== -1
}

function inArray(arr: any[], val: any): boolean {
  if (!arr) return false
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] === val) return true
  }
  return false
}

function filterSymbols(symbols: any[], predicate: (s: any) => boolean): any[] {
  const result: any[] = []
  if (!symbols) return result
  for (let i = 0; i < symbols.length; i++) {
    if (predicate(symbols[i])) result.push(symbols[i])
  }
  return result
}

function mapSymbols<T, U>(arr: T[], mapper: (item: T) => U): U[] {
  const result: U[] = []
  if (!arr) return result
  for (let i = 0; i < arr.length; i++) {
    result.push(mapper(arr[i]))
  }
  return result
}

function someSymbol(arr: any[], predicate: (s: any) => boolean): boolean {
  if (!arr) return false
  for (let i = 0; i < arr.length; i++) {
    if (predicate(arr[i])) return true
  }
  return false
}

function findSymbol(arr: any[], predicate: (s: any) => boolean): any | undefined {
  if (!arr) return undefined
  for (let i = 0; i < arr.length; i++) {
    if (predicate(arr[i])) return arr[i]
  }
  return undefined
}

function forEachSymbol(arr: any[], fn: (s: any) => void): void {
  if (!arr) return
  for (let i = 0; i < arr.length; i++) {
    fn(arr[i])
  }
}

function getObjectKeysLength(obj: any): number {
  if (!obj) return 0
  let count = 0
  for (const key in obj) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      count++
    }
  }
  return count
}

/**
 * VERIFY_GO9 — the reason an edge is published BELOW 1.0, per
 * `<relationshipType>|<metadata.relationshipType>`.
 *
 * docs/M14-HONESTY-CONTRACT.md section 4: "Any relationship or symbol emitted
 * with `confidence < 1.0` must (1) carry a machine-readable reason code (not
 * just a number)". Measured over `go-stdlib` at NFILES=200 through the
 * production path on 2026-10-04, before this table existed:
 *
 *   calls       6,718 rows @0.8   no reasonCode
 *   uses        3,390 rows @0.7/0.8   no reasonCode
 *   references  2,812 rows @0.95  no reasonCode
 *   instantiates   855 rows @0.6/0.8  no reasonCode
 *   imports       781 rows @0.9   no reasonCode
 *   extends        41 rows @0.8   no reasonCode
 *   overrides       4 rows @0.95  HAS one (promotion shadowing)
 *
 * 14,597 rows below 1.0, one type compliant. `*` is the fallback key for a
 * type whose edges all share one reason (imports carries no label).
 *
 * Each value names WHY the number is below 1.0 — the unresolved step in the
 * inference — not what the edge is called. `metadata.relationshipType`
 * already says what it is called; repeating that would be a restatement, and
 * section 4 asks for the reason.
 */
const GO_SUB_UNIT_REASON: Record<string, string> = {
  // The callee's LEAF name is recorded; the receiver or package that owns it is
  // not, and a leaf is a per-file-analyzer limit rather than a property of the
  // call. Measured endpoint resolution: 19.4% of `calls` targets bind to a
  // symbol in the same file.
  "calls|go_function_call": "callee_recorded_as_a_leaf_name_whose_owner_is_not_resolved_per_file",
  "calls|go_package_scope_call": "callee_recorded_as_a_leaf_name_whose_owner_is_not_resolved_per_file",
  // A selector read names the FIELD leaf. Whether the receiver is the declared
  // type, an embedded one, or an interface value is not resolved here.
  "uses|go_selector_use": "field_leaf_read_whose_receiver_type_is_not_resolved_per_file",
  // Channel send/receive records the channel's leaf name; the direction is in
  // `operationType` and the element type is not read.
  "uses|go_channel_operation": "channel_leaf_read_without_its_element_type",
  // A declared/return type position records the type's leaf. Measured: 32.0% of
  // `references` targets bind within the file.
  "references|declared_type": "declared_type_leaf_whose_declaring_file_is_out_of_scope",
  "references|return_type": "declared_type_leaf_whose_declaring_file_is_out_of_scope",
  // `struct { E }` promotes E's method set. Go has no inheritance declaration,
  // so the edge records a promotion that the compiler resolves, not an
  // extends-clause the author wrote. THE STORED TYPE IS `mixes_in` because that
  // same fact IS the mixin contract — composition of E's IMPLEMENTATION into
  // T's method set, no single base, no inheritance clause. The
  // `go_struct_embedding` construct id is KEPT: metadata identifies the
  // construct, so the label move is 1:1 and this reason still states the fact.
  "mixes_in|go_struct_embedding": "promotion_by_embedding_not_a_declared_supertype",
  "extends|go_interface_embedding": "interface_method_set_inclusion_not_a_declared_supertype",
  // The target is an import PATH (`net/http`, `encoding/json`), which names a
  // module and not any symbol this analyzer can bind.
  "imports|*": "target_is_a_module_path_not_a_symbol",
  // A composite literal's type is a real declared type, read from the tree.
  "instantiates|go_composite_literal_construction": "type_read_from_a_composite_literal_whose_declaration_may_be_in_another_file",
  // PascalCase naming is Go's constructor CONVENTION with no declaration behind
  // it. Measured false-positive class: `instantiates bitSizeError -> Itoa` at
  // src/strconv/number.go:285 is `strconv.Itoa`, a formatting function whose
  // name merely starts upper-case.
  "instantiates|go_instantiation": "pascal_case_name_is_a_constructor_convention_with_no_declaration",
  "instantiates|go_package_scope_instantiation": "pascal_case_name_is_a_constructor_convention_with_no_declaration",

  // ── THE BIND REASONS  — the same eleven facts, asked of a second question.
  //
  // The table above answers "WHY IS THIS EDGE BELOW 1.0". The D7 wall needs a
  // different answer: "WHY DID THE ARBITER NOT BIND THIS EDGE's TARGET" — and
  // those are NOT the same question, because an edge can be at confidence 1.0
  // (the analyzer is certain the edge is real) and still have a target the
  // arbiter cannot resolve to a declaration.
  //
  // MEASURED on the gql-gqlgen chunk (888 files, the gate's own run at the
  // pre-claim analyzer): 3,820 wall rows carried NO reasonCode, and EVERY ONE
  // OF THEM WAS confidence 1.0 — so the reasonCode publication loop, which
  // skips `conf >= 1.0`, CANNOT reach them, and a reasonCode stamped there
  // would break this analyzer's own invariant (a confidence-1.0 row must carry
  // no code — see the census at script/m14/go9-census.ts).
  //
  // SO THE BIND REASON IS A SECOND FIELD, `metadata.bindReason`, published on
  // every edge whose target is a REFERENCE to something rather than the
  // declaration itself. `contains` is excluded: its target IS the declaration
  // it contains, so there is no binding question to answer.
  //
  // The two fields share this table on purpose. One vocabulary, two questions.
  // A per-type `*` fallback makes the publication COMPLETE BY CONSTRUCTION:
  // no edge of a covered type can escape a named class, which is the property
  // the D7 census needs.
  //
  // A used identifier is a plain name; the file that declares it is not read.
  "uses|identifier_usage": "used_identifier_recorded_as_a_leaf_whose_declaring_file_is_out_of_scope",
  // A goroutine's call and a deferred call are calls; their owner is not
  // resolved per file, exactly as for a direct call.
  "uses|go_goroutine": "goroutine_call_recorded_as_a_leaf_name_whose_owner_is_not_resolved_per_file",
  "uses|go_defer": "deferred_call_recorded_as_a_leaf_name_whose_owner_is_not_resolved_per_file",
  // An exported name is the package's own; the edge records the name alone, so
  // which of the project's same-named exports it is, is not carried.
  "exports|go_exported_identifier": "exported_name_recorded_as_a_leaf_whose_owning_package_is_not_the_target",
  // An implemented interface is named by its leaf; the file that declares it is
  // not read here.
  "implements|go_interface_implementation": "implemented_interface_recorded_as_a_leaf_whose_declaring_file_is_out_of_scope",
  // A promoted method is recorded with its qualified owner (`Type.Method`);
  // the file declaring that type is not read.
  "overrides|go_method_promotion_shadowing": "promoted_method_recorded_with_its_qualified_owner_whose_declaring_file_is_out_of_scope",
  // A qualified type reference names a package and a type; the package's own
  // file is not carried on the edge.
  "references|reference_qualified": "qualified_type_reference_whose_declaring_file_is_out_of_scope",

  // ── THE PER-TYPE FALLBACKS: the general truth for the type, used when a
  // label of that type has no specific entry above. They make the bind
  // publication complete: a NEW label of a covered type still gets a named
  // class instead of escaping unclassified.
  "calls|*": "callee_recorded_as_a_leaf_name_whose_owner_is_not_resolved_per_file",
  "uses|*": "used_name_recorded_as_a_leaf_whose_declaring_file_is_out_of_scope",
  "references|*": "declared_type_leaf_whose_declaring_file_is_out_of_scope",
  "exports|*": "exported_name_recorded_as_a_leaf_whose_owning_package_is_not_the_target",
  "extends|*": "embedded_name_recorded_as_a_promotion_rather_than_a_declared_supertype",
  "implements|*": "implemented_interface_recorded_as_a_leaf_whose_declaring_file_is_out_of_scope",
  "overrides|*": "promoted_method_recorded_with_its_qualified_owner_whose_declaring_file_is_out_of_scope",
  "instantiates|*": "instantiated_name_recorded_as_a_leaf_whose_declaring_file_is_out_of_scope",
  "mixes_in|*": "embedded_name_recorded_as_a_promotion_rather_than_a_declared_supertype",
  // The rendered component is a template SYMBOL whose template-ness is read from
  // its own constructor call (tree-sitter-go has no type resolution), and the
  // execution is a method call — the render relation is inferred from those two
  // facts rather than declared by the language, which is why this row is 0.9.
  "renders|go_template_render": "render_relation_inferred_from_an_html_template_execution_and_the_template_symbols_own_construction",
}

/**
 * THE GO STANDARD LIBRARY'S SINGLE-SEGMENT IMPORT PATHS — a CLOSED set, so membership is a
 * DECIDABLE TEST rather than a shape heuristic (the same object graphql's five built-in scalars
 * are). It exists because the import edge is the ONE surface in this lane that can carry a claim
 * the arbiter can verify AND that costs nothing: `isStdlib` is one of the gate's recognised
 * external keys (`script/m14/incoming-rule.ts` EXTERNAL_KEYS), while this lane's real reason for
 * an import edge — `target_is_a_module_path_not_a_symbol` (`GO_SUB_UNIT_REASON` above) — rides on
 * `metadata.reasonCode`, which the cause channel does not read and which a bare leaf target cannot
 * reach anyway (bucket 3 requires the claim's base to BE the target's owner).
 *
 * WHY NOT THE FILE'S OWN `isGoStandardLibrary` (`:5194`): its last clause is
 * `|| !stringIncludes(importPath, ".")` — a SWEEP that answers "the path carries no dot", which is
 * true of a project-local `internal/util` too. Publishing THAT flag as an external claim would
 * have fabricated externality for project-local imports; a closed list claims exactly its members.
 * MEASURED on the 400-file stride: 830 of this lane's 2,740 unresolved imports are single-segment
 * members of this set and all 830 verify; the sweep would have claimed all of those plus every
 * dotless project-local path in the same population.
 *
 * DELIBERATELY CONSERVATIVE: a package left out leaves an edge unresolved (no harm), a package
 * wrongly included fabricates a claim (the one direction this programme does not accept).
 */
const GO_STDLIB_SINGLE_SEGMENT = new Set<string>([
  "bufio", "bytes", "cmp", "context", "crypto", "embed", "encoding", "errors", "expvar", "flag",
  "fmt", "hash", "html", "image", "io", "iter", "log", "maps", "math", "mime", "net", "os",
  "path", "plugin", "reflect", "regexp", "runtime", "slices", "sort", "strconv", "strings",
  "structs", "sync", "syscall", "testing", "time", "unicode", "unique", "unsafe", "weak",
])

/**
 * THE GO STANDARD LIBRARY'S TOP-LEVEL PACKAGE NAMES — the CLOSED set a qualified CALL can be checked
 * against, and a different object from `GO_STDLIB_SINGLE_SEGMENT` above.
 *
 * WHY A SECOND SET. The import claim (`isStdlib` on an `imports` edge) can only reach a
 * SINGLE-SEGMENT module path: the arbiter sends a path-shaped target (`encoding/json`) to
 * `externalUnverified`, which is a clause-1 failure exactly as `unresolved` is. A CALL edge has the
 * opposite shape — a bare leaf (`json.Marshal` publishes `Marshal`) — so the claim is read directly
 * and a bare identifier always verifies there. What the call edge needs is not the whole module path
 * but PROOF that the qualifier is a stdlib package, and `encoding` is the first segment of every
 * `encoding/...` import while no third-party module path starts with a stdlib top-level name
 * (third-party paths begin with a domain, and project-local paths begin with the module path).
 *
 * The set is the Go distribution's own top-level package directories, so membership is DECIDABLE and
 * closed (the same standard the import set meets): a name left out costs a claim (the edge stays
 * `unresolved`, which is honest); a name wrongly included would fabricate one. It is deliberately
 * NOT the file's `isGoStandardLibrary` sweep, whose last clause (`!stringIncludes(path, ".")`) calls
 * a project-local `internal/util` a stdlib package.
 */
export const GO_STDLIB_TOP_LEVEL = new Set<string>([
  "archive", "bufio", "bytes", "cmp", "compress", "container", "context", "crypto", "database",
  "debug", "embed", "encoding", "errors", "expvar", "flag", "fmt", "go", "hash", "html", "image",
  "index", "io", "iter", "log", "maps", "math", "mime", "net", "os", "path", "plugin", "reflect",
  "regexp", "runtime", "slices", "sort", "strconv", "strings", "structs", "sync", "syscall",
  "testing", "text", "time", "unicode", "unique", "unsafe", "weak",
])

/** Is this import path a Go standard library package path? First-segment membership in the closed
 *  top-level set; a domain (`github.com/...`), a project path (`internal/...`) and an aliased path
 *  are all correctly outside it, because none of those first segments is a stdlib directory. */
function isGoStdlibModulePath(module: string): boolean {
  const first = module.split("/")[0]
  return first.length > 0 && GO_STDLIB_TOP_LEVEL.has(first)
}

/**
 * PREDECLARED VALUE NAMES — the identifiers Go's own spec predeclares, which are NOT project
 * declarations and therefore can never be "a read of a package-scope value declared in a sibling
 * file".
 *
 * WHY THIS LIST EXISTS. The GO1 pass can now publish a cross-file value read as a LEAF (the file
 * that declares it is out of scope for a per-file analyzer). Opening the emission beyond
 * `fileValues` is only honest if the identifiers that are NOT project declarations stay silent:
 * without this list every `nil`, `true` and `len` in a read position would become a fabricated
 * dependency row. Types (`int`, `string`, `error`, `any`, …) are a separate closed set
 * (`GO_PREDECLARED_TYPES`) because they live in type positions; this is the VALUE half of the same
 * sentence.
 */
const GO_PREDECLARED_VALUES = new Set<string>(["true", "false", "nil", "iota"])

/** The predeclared BUILTIN FUNCTIONS. A builtin used as a value (`var f = len`) is not a project
 *  declaration read either, and a builtin in call position is already excluded by the callee gate.
 *  Kept beside the value set for the same reason. */
const GO_PREDECLARED_BUILTINS = new Set<string>([
  "append", "cap", "clear", "close", "complex", "copy", "delete", "imag", "len", "make",
  "max", "min", "new", "panic", "print", "println", "real", "recover",
])

/**
 * P1-1 phase 2: the module-identity decision lives in `src/ast/go-module.ts` — ONE home for
 * the pure `goImportExternality` rule, the bounded `readGoModulePath`/`readGoModuleInfo`
 * readers and the cached `moduleInfoForProject`. It is re-exported here so the existing
 * import sites (the analyzer's own import pass, `script/verify-analyze.ts`) keep one
 * spelling, and so the rule cannot drift into a second copy.
 */
export { goImportExternality, readGoModulePath } from "./go-module"

/**
 * GO26 (round 5): the ONE Go framework vocabulary for this analyzer.
 *
 * The file previously carried TWO of them, written independently:
 *
 *   - `detectGoFrameworks` (file level, `detectedFrameworks` + `framework`):
 *     gin, echo, fiber, net_http, gorilla_mux, grpc, testify;
 *   - `detectFrameworkFromGoImport` (per-import `metadata.framework`): gin,
 *     echo, fiber, gorilla_mux, gorm, sqlx, ent, grpc, golang_extended, fx,
 *     wire, zap, logrus.
 *
 * They disagreed in both directions: `gorm`/`zap`/`ent`/… were known to one
 * vocabulary and not the other, and `net_http`/`testify` only to the other.
 * The consequence was not cosmetic — `getGoFrameworkPatterns` switches on the
 * file-level names, and its `case "gorm"` (with `detectGORMPatterns`, a
 * written-out pattern set) could NEVER be reached, because nothing ever pushed
 * `gorm` into the file-level list. Dead code that a one-line addition to a
 * different function would have brought to life is exactly the drift this
 * table removes structurally: both readers now resolve a name through the same
 * row.
 *
 * `listed: false` marks the one row that is a CATEGORY rather than a framework:
 * `golang_extended` is what every `golang.org/x/...` import is (a namespace, not
 * a library), and it was already produced per-import. Promoting it into
 * `detectedFrameworks` would make almost every modern Go file report a
 * framework, which is a category error rather than a detection. That is a
 * deliberate exclusion, recorded here rather than left to a reader.
 *
 * Order is the previous file-level order, with the newly-consolidated rows
 * appended. That matters: `analyze()` publishes `framework: frameworks[0]`, so
 * the first matching row is the file's primary framework, and appending keeps
 * the primary framework of every file that imports none of the added rows
 * byte-identical to what the pre-fix code produced.
 */
interface GoFrameworkRule {
  name: string
  confidence: number
  /** Does this import path name the framework? */
  matches: (importPath: string) => boolean
  /** Does the framework belong in the file-level `detectedFrameworks` list? */
  listed: boolean
}

const GO_FRAMEWORK_RULES: GoFrameworkRule[] = [
  {
    name: "gin",
    confidence: 1.0,
    listed: true,
    matches: (p) => stringIncludes(p, "gin-gonic/gin"),
  },
  {
    name: "echo",
    confidence: 1.0,
    listed: true,
    matches: (p) => stringIncludes(p, "labstack/echo"),
  },
  {
    name: "fiber",
    confidence: 1.0,
    listed: true,
    matches: (p) => stringIncludes(p, "gofiber/fiber"),
  },
  {
    name: "net_http",
    // The only standard-library entry, and the only row that must NOT be a
    // substring test: `net/http` is a complete path, and a substring match
    // would also fire on a third-party module whose path merely contains it.
    confidence: 0.8,
    listed: true,
    matches: (p) => p === "net/http" || stringIncludes(p, "net/http/"),
  },
  {
    name: "gorilla_mux",
    confidence: 1.0,
    listed: true,
    matches: (p) => stringIncludes(p, "gorilla/mux"),
  },
  {
    name: "grpc",
    confidence: 1.0,
    listed: true,
    matches: (p) => stringIncludes(p, "google.golang.org/grpc"),
  },
  {
    name: "testify",
    confidence: 1.0,
    listed: true,
    matches: (p) => stringIncludes(p, "stretchr/testify"),
  },
  {
    name: "gorm",
    confidence: 1.0,
    listed: true,
    matches: (p) => stringIncludes(p, "gorm.io/gorm"),
  },
  {
    name: "sqlx",
    confidence: 1.0,
    listed: true,
    matches: (p) => stringIncludes(p, "jmoiron/sqlx"),
  },
  {
    name: "ent",
    confidence: 1.0,
    listed: true,
    matches: (p) => stringIncludes(p, "entgo.io/ent"),
  },
  {
    name: "fx",
    confidence: 1.0,
    listed: true,
    matches: (p) => p === "go.uber.org/fx" || stringIncludes(p, "go.uber.org/fx/"),
  },
  {
    name: "wire",
    confidence: 1.0,
    listed: true,
    matches: (p) => stringIncludes(p, "google/wire"),
  },
  {
    name: "zap",
    confidence: 1.0,
    listed: true,
    matches: (p) => p === "go.uber.org/zap" || stringIncludes(p, "go.uber.org/zap/"),
  },
  {
    name: "logrus",
    confidence: 1.0,
    listed: true,
    matches: (p) => stringIncludes(p, "sirupsen/logrus"),
  },
  {
    name: "golang_extended",
    // Category marker, not a framework — see the table's comment.
    confidence: 1.0,
    listed: false,
    matches: (p) => p === "golang.org/x" || stringIncludes(p, "golang.org/x/"),
  },
]

function getUniqueStrings(arr: string[]): string[] {
  // `Object.create(null)`, not `{}`: the keys are framework NAMES and symbol
  // names, and `seen["constructor"]` on a plain object is `Object` — truthy —
  // which would make a repeat of that one name look already-seen. Same class as
  // the analyzer's other name-keyed map (see analyzeGoInterfaceImplementation);
  // fixed here for the same reason, before it can bite.
  const seen: Record<string, boolean> = Object.create(null)
  const result: string[] = []
  if (!arr) return result
  for (let i = 0; i < arr.length; i++) {
    if (!seen[arr[i]]) {
      seen[arr[i]] = true
      result.push(arr[i])
    }
  }
  return result
}

// Real Go Intelligence Engine
// AST analysis for Go language

import type { Node } from "web-tree-sitter"
import { goImportExternality } from "./go-module"
import { ASTEngine } from "./engine"

export interface GoContext {
  content: string
  filePath: string
}

export class RealGoAnalyzer implements ASTEngine.LanguageAnalyzer {
  /**
   * the CALLEE node of each deduped call, keyed by the enclosing
   * function's `startIndex` and then by the call text. The calls lane iterates
   * `symbol.qualified_calls` — a deduped STRING list by design (M37 #604, GOD9)
   * — so the node an edge's line comes from has to be recorded where the scan
   * still holds it. Reset at the top of every `analyze()`: a `startIndex` is
   * file-local, so a retained map would attribute another file's line.
   */
  private goCallSites = new Map<number, Map<string, Node>>()

  /**
   * Every name BOUND anywhere inside each function body, keyed by the function's
   * `startIndex` (file-local, like `goCallSites`).
   *
   * WHY: a bare call target must be emitted even when no symbol in THIS file declares it —
   * `Correlate(...)` where `Correlate` lives in a sibling file of the same package is a real
   * call and was being dropped entirely, because `resolveGoFunctionCall`'s bare branch
   * required a SAME-FILE callable. The one thing that must still be suppressed is a call to a
   * name that is LOCALLY BOUND (a parameter, a `:=` variable, a range target, a closure
   * variable) — `done()` where `done := func(){}` is not a static call to a declared symbol,
   * and `LocalsAreNotSymbols` says locals are execution artifacts.
   *
   * The set is a CONSERVATIVE OVER-APPROXIMATION for the whole function rather than a
   * position-sensitive scope stack: a name bound anywhere in the body suppresses the bare-call
   * edge everywhere in that body. That errs toward silence, never toward fabrication — the
   * failure mode it can still have is missing a sibling-file call whose name happens to be
   * bound elsewhere in the same function, which is rare and is the safe direction.
   */
  private goBoundNames = new Map<number, Set<string>>()

  /**
   * Go's PREDECLARED TYPE identifiers (spec, Predeclared identifiers).
   *
   * `float64(x)` reaches the grammar as an ordinary `call_expression`, so the bare-call
   * relaxation would publish `calls -> float64` — but a CONVERSION is not a call. The
   * builtin-FUNCTION filter (`isGoBuiltin`) does not cover these because they are types:
   * `go/relationship-and-payloads` caught exactly one such row (`calls startWork ->
   * float64`) the moment the relaxation landed, which is the fixture doing its job.
   */
  private static readonly GO_PREDECLARED_TYPES: ReadonlySet<string> = new Set([
    "int", "int8", "int16", "int32", "int64",
    "uint", "uint8", "uint16", "uint32", "uint64", "uintptr",
    "float32", "float64", "complex64", "complex128",
    "string", "bool", "byte", "rune", "error", "any", "comparable",
  ])


  /**
   * The canonical signature text of each method symbol, keyed by the method
   * node's `startIndex` (file-local, so it cannot collide) — see `goCallSites`
   * for the same discipline. The pre-fix code re-derived it on EVERY
   * comparison: `checkGoInterfaceImplementation` compares each interface method
   * against every candidate method, and `collectGoPromotedMethods` re-derives it
   * again in each of its two shadowing tests, so one pass over a file with I
   * interfaces and C candidates rebuilt the same string O(I × C × methods) times
   * — the second half of the superlinear implements cost described at the hoist
   * site below. Reset per `analyze()` with the same reason: a `startIndex` is
   * file-local, so a retained map would leak one file's signatures into
   * another's comparison.
   */
  private goSignatures = new Map<number, string>()

  /** P1-1 phase 2: the project's Go module path, supplied per file through the analyzer
   *  context (the analyzer must NOT read go.mod itself — it is a per-file entry point).
   *  `null` when the caller supplied none (fixtures, direct analyzer calls) and then the
   *  analyzer publishes no externality claim at all, leaving the store's existing behaviour
   *  untouched. Reset at the top of every `analyze()` from the context, like the maps above. */
  private goModulePath: string | null = null

  analyze(rootNode: Node, content: string, filePath: string, context?: ASTEngine.AnalyzeContext): ASTEngine.ParseResult {
    const ctx: GoContext = { filePath, content }
    this.goModulePath = typeof (context as any)?.goModulePath === "string" ? String((context as any).goModulePath) : null
    this.goCallSites = new Map()
    this.goBoundNames = new Map()
    this.goSignatures = new Map()

    const symbols: ASTEngine.UniversalSymbol[] = []
    const relationships: ASTEngine.UniversalRelationship[] = []
    const imports: ASTEngine.ImportInfo[] = []
    const exports: ASTEngine.ExportInfo[] = []
    const errors: ASTEngine.ParseError[] = []

    if (rootNode.hasError) {
      const stack = [rootNode]
      while (stack.length > 0) {
        const n = stack.pop()!
        if (n.type === "ERROR" || n.isMissing) {
          errors.push({
            message: "Brain Engine (Go): Bypassed resilient parser error node",
            range: {
              startLine: n.startPosition.row + 1,
              startColumn: n.startPosition.column + 1,
              endLine: n.endPosition.row + 1,
              endColumn: n.endPosition.column + 1,
            },
            severity: `warning`,
          })
        }
        for (let i = n.childCount - 1; i >= 0; i--) {
          const child = n.child(i)
          if (child) stack.push(child)
        }
      }
    }

    // PHASE 0: Extract package declaration as a Module symbol
    const packageClause = this.findGoPackageClause(rootNode)
    const packageName = packageClause ? this.goPackageClauseName(packageClause) : undefined
    if (packageName && packageClause) {
      symbols.push({
        name: packageName,
        kind: ASTEngine.SymbolKind.Module,
        // The PACKAGE CLAUSE's own range, read from the node. The pre-fix code
        // hand-built the range from the NAME LENGTH — `startLine: 1,
        // startColumn: 1, startIndex: 0, endIndex: packageName.length + 8` —
        // which is only right when the clause is the first thing in the file.
        // Go puts a `//go:build` / `// +build` header ABOVE the clause, and
        // 158 of the pinned corpora's 3,924 files and 2,462 of kubernetes's
        // 17,848 do, so every byte of the published range pointed into the
        // build-tag comment: the symbol claimed line 1, column 1, bytes 0..8.
        // GO4's finding stands and is now structural rather than arithmetic —
        // `nodeToRange` derives the exclusive `endIndex` and the 1-based
        // `endColumn` from the node's own end position, and for a clause at
        // byte 0 those are byte-identical to the old hand-built values
        // (`endIndex: len+8`, `endColumn: len+9`), so the common case is
        // unchanged output and the header case becomes correct.
        range: this.nodeToRange(packageClause),
        visibility: "public",
        metadata: {
          nodeType: "package_clause",
          isGoPackage: true,
        },
      })
    }

    // PHASE 1: Extract Go symbols with proper understanding
    this.extractGoSymbols(rootNode, symbols)

    // GO-GAP-3 — DISAMBIGUATE THE RECEIVER OWNER, which is the one thing this analyzer CANNOT
    // decide per-file, made explicit instead of left silent.
    //
    // `func (T) NoName()` and `func (s) Untyped()` produce IDENTICAL trees — the lone identifier
    // lands in the receiver's TYPE slot either way — so the owner of a method is read from a slot
    // that cannot tell a type from a variable. The first is a legal method on a declared type; the
    // second names no type and does not compile. Go resolves it semantically, and this analyzer is
    // a PER-FILE entry point (`analyze(rootNode, content, filePath, context?)`), so it cannot ask
    // whether the identifier names a type declared in a SIBLING file of the same package.
    //
    // Deletion is not available as a remedy and the measurement is why: GO44 recorded 1,251
    // `contains` edges that legitimately name an owner declared in a sibling file, so a file-local
    // "is it declared here" test would delete every one of them to fix 1,203 rows in files that
    // cannot compile. The 1,203 stay. What they stop being is INDISTINGUISHABLE: each such
    // `contains` edge now says which side of the line it is on, so a consumer that needs certainty
    // can filter, and a consumer that needs coverage can keep the rows.
    //
    // `same_file_type`     the owner IS a type declared in this file — the method provably has a
    //                      type owner, no ambiguity at all.
    // `type_not_declared_in_this_file`
    //                      the owner is not declared here. This is the GO44 case (a sibling-file
    //                      type) OR the GO-GAP-3 case (a receiver that names no type). The two
    //                      are indistinguishable per-file BY CONSTRUCTION, and the label says
    //                      exactly that rather than pretending to resolve it.
    {
      const fileTypes = new Set(
        symbols
          .filter(
            (s) =>
              !s.ownerName &&
              (s.kind === ASTEngine.SymbolKind.Struct ||
                s.kind === ASTEngine.SymbolKind.Interface ||
                s.kind === ASTEngine.SymbolKind.Type),
          )
          .map((s) => s.name),
      )
      for (const s of symbols) {
        if (s.kind !== ASTEngine.SymbolKind.Method || !s.ownerName) continue
        s.metadata = {
          ...(s.metadata ?? {}),
          receiverOwnerScope: fileTypes.has(s.ownerName) ? "same_file_type" : "type_not_declared_in_this_file",
        }
      }
    }

    // PHASE 2: Analyze Go-specific relationships. The imports are read FIRST because the call,
    // reference and construction surfaces now need the qualifiers they declare (a `json.Marshal`
    // call can only be PROVED a stdlib call by the `encoding/json` import written in this same
    // file). `processGoImports` only fills `imports`; the import EDGES are still pushed below, so
    // emission order is unchanged.
    this.processGoImports(rootNode, imports, this.goModulePath)
    // One map for every surface: qualifier spelling -> stdlib import path, proved from this file's
    // own import list. Empty means no claim is attached anywhere (never a shape guess).
    const stdlibQualifiers = this.collectGoStdlibQualifiers(imports)
    this.analyzeGoRelationships(rootNode, relationships, symbols, ctx, stdlibQualifiers)

    // PHASE 2b: `renders` — the template-execution render host. Runs AFTER the imports are
    // read (the construct is gated on the file's own `html/template` import) and after the
    // symbol/relationship passes, so it adds one row per (rendering symbol, published
    // template symbol) and never replaces a `calls` row: the Execute call is a real
    // invocation AND a render, and both facts are true of the same site.
    this.analyzeGoTemplateRenders(rootNode, imports, relationships)

    // PHASE 3: (imports were processed above; this phase emits their edges)

    // PHASE 3b: Add DependsOn relationships for imports
    //
    // R7, THE IMPORT-PATH HALF. An EMPTY import path is not a dependency on nothing: Go's spec
    // requires `ImportPath` to be a non-empty string and the compiler rejects the file, so the edge
    // resolves to nothing and can never be followed by `src/ast/import-resolution.ts`. The guard
    // SUPPRESSES the edge and COUNTS the suppression in `metadata.invalidImportPathCount`, because
    // a guard that drops rows with nothing to show for it is indistinguishable from a guard that is
    // not running — and the count is what a consumer can see (`go/imports-empty-path` pins both
    // halves, and its FORBIDS carry the shape: the five real paths around the empty specs, two of
    // them inside the same grouped block, must all still emit).
    let invalidImportPathCount = 0
    for (const imp of imports) {
      if ((imp.module ?? "").length === 0) {
        invalidImportPathCount++
        continue
      }
      // ── GO-STDLIB MULTI-SEGMENT CLAIM (task-38, Lead ruling 2026-10-19: OPTION A-MODIFIED) ──────
      //
      // The existing `isStdlib` import claim can only reach a SINGLE-SEGMENT module path
      // (`fmt`, `io`): the arbiter's `pathLikeTarget` sends `encoding/json` to the path cases of
      // `verifyExternalClaim`, where an external claim reads `externalUnverified` — a clause-1
      // failure exactly as `unresolved` is. The lane therefore leaves the 200+ stdlib multi-segment
      // imports unresolved even though they cite a CLOSED, language-level vocabulary.
      //
      // THE RULED MECHANISM is the namespace citation with an OPT-IN slash separator: the
      // arbiter change splits the target on `/` IN ADDITION to `.`/`::`/`:` ONLY when the edge
      // carries `languageNamespaceSlash: true`, so every other lane's citation arms are
      // byte-identical. The lane emits it for `imports` edges ONLY, and only where ALL of these
      // hold — the fail-closed evidence chain:
      //   1. the module is READ from this file's own import literal (never inferred from a target's
      //      shape; the forbidden sweep is `!stringIncludes(path, ".")`, which calls a project-local
      //      `internal/util` a stdlib package — that shape heuristic is NOT used here);
      //   2. the module has ≥2 `/`-separated segments (single-segment rows keep the existing
      //      `isStdlib` claim, so the two claim families never meet on one edge);
      //   3. the FIRST segment is a member of the CLOSED `GO_STDLIB_TOP_LEVEL` set. A domain
      //      (`github.com/...`), a project path (`internal/...`) and an aliased path are all outside
      //      it by construction: no Go distribution directory is named `github.com` or `internal`.
      // A wrong/non-listed root is REFUTED by the arbiter (fail-closed), never silently resolved:
      // `languageNamespace` claims are checked against the cited list and refuted on mismatch.
      const importModule = String(imp.module ?? "")
      const moduleSegments = importModule.split("/")
      const stdlibRoot = moduleSegments.length >= 2 ? moduleSegments[0] ?? "" : ""
      const isMultiSegmentStdlib =
        stdlibRoot.length > 0 && stdlibRoot !== "." && stdlibRoot !== ".." && GO_STDLIB_TOP_LEVEL.has(stdlibRoot)
      relationships.push({
        source: packageName || filePath,
        target: imp.module || "",
        // The FAMILY'S first-class `imports` kind, not a `references` edge
        // (#799 round). An import names a MODULE, not a symbol: with the edge
        // labelled `references`, every import path landed in the lane's
        // references target surface, and an import path is a string literal
        // (`net/http`, `github.com/google/go-cmp/cmp`) whose separators — `/`,
        // `.`, `-` — no Go declaration may contain. R10 asks whether a target is
        // a NAME; the answer for a module specifier is that it is a dependency,
        // and the family's label for a dependency is `imports` (c moved to it in
        // #910; go's own requiredKinds has named `imports` since the wave). The
        // references surface is now separator-free, so a future foreign spelling
        // there fails R10 immediately instead of hiding behind a recorded
        // import-path convention.
        type: ASTEngine.RelationshipType.Imports,
        confidence: 0.9,
        // isImport:true + isGoImportDep keep the edge pinnable as the "imports"
        // relationship kind by completeness section B, which reads the MARKER
        // (script/m14/completeness-inventory.ts, section B) — so the kind is
        // claimed twice over and the evidence tier stays import_based.
        // the import_spec, whose line is the path's line for a
        // single import and for each entry of a grouped one (the spec starts
        // at its path — an alias would share the line).
        ...(imp.range?.startLine ? { line_number: imp.range.startLine } : {}),
        metadata: {
          // THE CONSTRUCT LABEL, which every other emitted type already carried and this
          // one did not. It is the key the sub-1.0 reason table reads
          // (`GO_SUB_UNIT_REASON[`${type}|${relationshipType}`]`) and the key a consumer
          // groups by to tell which construct produced an edge. `imports` earns its code
          // today through the `imports|*` wildcard alone, so the table was doing its job by
          // fallback rather than by name. Measured on go-tools + terraform (3,422 files,
          // 363,830 edges): `imports` 23,347 edges and `contains` 31,665 were the ONLY two
          // of the twelve firing types publishing no label — 55,012 edges, 15.1% of the
          // lane — and both now name their construct like everything else.
          relationshipType: "go_import_spec",
          isGoImportDep: true,
          isImport: true,
          packageName: imp.metadata?.packageName,
          // THE ONE EXTERNAL CLAIM AN IMPORT EDGE CAN CARRY, and it is a claim about the NAME'S
          // ORIGIN that the corpus cannot falsify because it is not about the corpus: the module is
          // a member of the Go standard library's own package set (`GO_STDLIB_SINGLE_SEGMENT`
          // above). `isStdlib` is one of the gate's recognised EXTERNAL_KEYS, so this converts a
          // silent hole into a STATED, verifiable claim — never into a resolution, and the rule
          // reads it only where the target names nothing, so no `resolved` row can move.
          //
          // ATTACHED ONLY TO SINGLE-SEGMENT PATHS, because the rule reaches a multi-segment one
          // (`encoding/json`) as a PATH: `pathLikeTarget` sends it to `externalUnverified`, which
          // is a clause-1 failure exactly as `unresolved` is. Claiming there would move an edge
          // from one failure column into another and make the table look better without answering
          // anything — so it is not done. MEASURED on the 400-file stride: this covers 830 of the
          // lane's 25,215 unresolved edges and all 830 verify; the other 24,385 are untouched.
          ...(GO_STDLIB_SINGLE_SEGMENT.has(imp.module ?? "") ? { isStdlib: true } : {}),
          // Multi-segment stdlib citation (ruled mechanism above; imports edges only). The root
          // listed is the MATCHED first segment, so the claim's vocabulary is exactly what the
          // closed set proved; `stdlibModule` is evidence kept beside the claim for a reviewer
          // (not a claim key). `isStdlib` is deliberately NOT added here: one claim family per
          // edge, and `externalClaimOf` resolves the namespace claim first anyway.
          ...(isMultiSegmentStdlib
            ? {
                languageNamespace: [stdlibRoot],
                languageNamespacePolicy: "strict-absent",
                languageNamespaceSlash: true,
                stdlibModule: importModule,
              }
            : {}),
        },
      })
    }

    // PHASE 4: Detect Go frameworks and patterns
    const frameworks = this.detectGoFrameworks(imports)
    const patterns = this.detectGoPatterns(rootNode, symbols)

    // PHASE 5: Exports — all public (exported) non-variable symbols
    // M49 JVM-closure exports invariant (F3 gate): export names must be
    // UNIQUE and top-level-resolvable. Go methods (value + pointer receivers
    // share the method name; iface impls redeclare it) duplicated `Run`/
    // `Notify`/`Close` — methods are members, membership rides Contains;
    // only package-level units export. First occurrence wins the export
    // slot (identical dedupe to the cpp/scalar fixes).
    const seenExportNames = new Set<string>()
    for (let i = 0; i < symbols.length; i++) {
      const s = symbols[i]
      const isPrivate = s.visibility === "private"
      const isMethod = s.kind === ASTEngine.SymbolKind.Method
      // GO7 (go review): owned members (struct fields with ownerName) are
      // not top-level units — the old predicate exported every PUBLIC
      // field (`X int` in any struct), tripping the harness-global
      // export-uniqueness invariant on the first fixture with an uppercase
      // field. Membership rides Contains (same rule as methods).
      // GO7 (go review), and one of the lane's TWO deliberate scope decisions: an exported
      // package-scope VARIABLE is NOT published as an `exports` edge, even though the Go spec
      // really does export it. The reason is the M49 JVM-closure F3 invariant, which requires
      // export names to be unique and top-level-resolvable — and Go permits `type Foo struct{}`
      // alongside `var Foo = ...` in one package, so a var can collide with a type of the same
      // name. `go/exports-contract` pins the exclusion with a forbid row on `ErrNoWidget` and
      // `go/exports-package-scope` on `WidgetRegistry`, and its rationale calls it a DECISION,
      // not a fact about the language. A later reading of the oracle differential tried to
      // widen this (exported vars looked like an oversight because nothing here said why) and
      // those two forbid rows caught it on the next run — which is exactly why they exist.
      const isVar = s.kind === ASTEngine.SymbolKind.Variable
      if (!isPrivate && !isVar && !isMethod && !s.ownerName && !seenExportNames.has(s.name)) {
        seenExportNames.add(s.name)
        exports.push({ name: s.name, kind: s.kind, range: s.range, visibility: s.visibility || "public" })
      }
    }

    // PHASE 5b: the same list as an EDGE. The `exports` ARRAY above has been
    // published for this lane since the M14 wave and consumed as "what this
    // package makes available", but no `exports` RELATIONSHIP was ever emitted,
    // so `bb_graph` could not answer "what does this module export?" — the
    // question the edge exists for, and the question the F3 export-uniqueness
    // invariant is written about.
    //
    // Read FROM the array rather than recomputed, deliberately: a second
    // predicate would be a second answer, and the day they disagreed the lane
    // would publish an export set that contradicts its own export list. One
    // source, two surfaces.
    //
    // Confidence 1.0: Go's rule is syntactic and total (spec, "Exported
    // identifiers": exported iff the first character of the name is an upper-case
    // Unicode letter), so this is a fact about the declaration and not an
    // inference about it. `classifyEvidenceTier` labels it `structural`.
    //
    // SCOPE, stated rather than hidden: the array's predicate excludes package-
    // scope VARIABLES and every METHOD, because membership rides `contains` and
    // the JVM-closure F3 invariant requires unique top-level names. Go DOES
    // export a capitalized package-level `var` (`http.ErrServerClosed`), so that
    // part of the surface is deliberately not carried here; the count is
    // measured in docs/analyzers/go.md rather than estimated.
    //
    // PACKAGE SCOPE IS RE-READ FROM THE GRAMMAR, and that is a second predicate
    // by design, because it answers a DIFFERENT question from the one above. The
    // array answers "is this symbol a top-level UNIT the export-uniqueness
    // invariant will accept" — a harness question, answered from the symbol
    // table. This asks "is this DECLARATION at package scope" — a question about
    // Go, and the grammar answers it: a `SourceFile`'s DIRECT named children are
    // package scope by definition, and nothing inside a function body is.
    //
    // WHY the edge needs it, measured: the lane deliberately publishes a
    // function-local `type` as a symbol (the declared-type pass attributes that
    // type's field types to it, so omitting the symbol would publish a
    // relationship whose SOURCE names nothing). Those symbols carry no
    // `ownerName`, so nothing in the symbol table distinguishes `type Widget
    // struct{}` at line 10 from the same declaration at line 2946 inside a
    // function body. Position is the only thing that tells them apart, so
    // position is what is read.
    //
    // The gate is on the DECLARATION's position, not on a flag the symbol pass
    // chose to set, because a flag would be exactly the thing that can be wrong.
    //
    // MEASURED, both directions, 500-file stride sample of go-stdlib
    // (validation/m14/go/go-mislabel-probe.ts): 4,165 `exports` edges published,
    // 11 of them (2 files) for a name declared inside a function body — Go does
    // not export those, no importer can bind to them, and each carried
    // `exportForm: "capitalized_package_scope_name"`, i.e. the edge was labelled
    // with the exact fact it contradicted:
    //   test/fixedbugs/bug285.go:20,26,32,38,41,48,55,56   exports -> B Z S T P C I1 I2
    //   src/cmd/compile/internal/test/align_test.go:78,84,90 exports -> X2 X4 X8
    //
    // Fixture validation/m14/fixtures/go/exports-package-scope pins both halves:
    // a package-scope capitalised name still exports, a function-local one does
    // not, and neither does one that only LOOKS capitalised.
    if (packageName) {
      const packageScopeNames = this.collectGoPackageScopeNames(rootNode)
      for (const e of exports) {
        if (!e.name || e.name === packageName) continue
        if (!packageScopeNames.has(e.name)) continue
        relationships.push({
          source: packageName,
          target: e.name,
          type: ASTEngine.RelationshipType.Exports,
          confidence: 1.0,
          // the exported declaration's own line.
          ...(e.range?.startLine ? { line_number: e.range.startLine } : {}),
          metadata: {
            relationshipType: "go_exported_identifier",
            exportForm: "capitalized_package_scope_name",
            symbolKind: String(e.kind ?? ""),
          },
        })
      }
    }

    // PHASE 5.5: Declared-type reference graph (M14): struct fields, params,
    // receivers, return values, var declarations. Absent until M14 — the
    // corpus oracle never checked it. qualified_type keeps its dotted
    // pkg.Type form; builtins are excluded. The same stdlib proof as the call
    // surface lets a qualified stdlib type use carry `isStdlib` without moving
    // its leaf target (see `goStdlibTypeClaim`).
    this.extractDeclaredTypeRefs(rootNode, relationships, stdlibQualifiers, symbols)

    // PHASE 5.6: #419-D evidence-tier classification for EVERY emitted
    // relationship (family rules — rust/c/cpp/cpp all classify; go did NOT,
    // so the completeness D-tier gate could never pin >=2 tiers for go).
    //
    // R7 CHOKE POINT — no relationship may carry an EMPTY endpoint, whichever of the push sites
    // produced it, and the drops are COUNTED. It sits here, once, rather than as a guard per site,
    // because each emitter reads a name from a node it believes is well formed and the grammar does
    // not always deliver one: a guard per site fixes the site it was written for and leaves the
    // others — which is exactly how the PHASE-3b import guard was bypassed by a raw-string spelling
    // (`go/imports-empty-path`). The filter is the reason a recovered hole costs exactly the ONE
    // edge whose name is unreadable and nothing else in the file: well-formed declarations either
    // side of it keep their rows, and a VALID file drops nothing (`go/r7-empty-endpoints` pins the
    // shapes and the zero, which is the control that tells an effective gate from an over-eager one).
    let r7DroppedEdges = 0
    {
      const kept: ASTEngine.UniversalRelationship[] = []
      for (const r of relationships) {
        if (String(r.source ?? "").length > 0 && String(r.target ?? "").length > 0) kept.push(r)
        else r7DroppedEdges++
      }
      if (r7DroppedEdges > 0) relationships.splice(0, relationships.length, ...kept)
    }
    this.classifyEvidenceTier(relationships)

    // AN EMBEDDED-INTERFACE ROW MUST NOT DUPLICATE A DECLARATION IN THE SAME FILE.
    //
    // A `constraint_elem` inside an interface produces a join row carrying
    // (ownerName, embedded leaf). That row is LOAD-BEARING — `getGoInterfaceMethods`
    // reads the pair to resolve the interface's PROMOTED method set — and it is
    // deliberately PUBLISHED too: `go/round5-surfaces` RULES that naming it is correct,
    // because "a predeclared interface embedded in an interface body is real
    // composition, exactly like `io.Closer`; `comparable` is Go's third predeclared
    // interface type." That ruling stands and this filter does not touch it.
    //
    // WHAT IT DOES FIX is the one shape the ruling does not cover: when the embedded
    // interface is declared in THIS file, publishing the row puts TWO entries with the
    // SAME name AND the SAME kind in one symbol list, distinguishable only by a metadata
    // key. `go/embedding-halves.go` is exactly that — it declares
    // `type Reader interface{...}` (line 39) and embeds it in `ReadCloser` (line 44), so
    // the list held `interface Reader` twice. A consumer grouping by (name, kind) cannot
    // tell the declaration from the reference, and the reference is the one that must go:
    // the declaration is the symbol, the embedding already has its `extends` row.
    //
    // An EXTERNAL embed (`io.Closer`, `http.Handler`, `comparable`) has no local
    // declaration to collide with, so it keeps its representative row — which is the
    // pinned, ruled-correct behaviour. MEASURED on go-tools + terraform (3,422 files,
    // 58,489 symbols): 86 embedded rows, of which this drops only the ones duplicating a
    // same-file declaration. `implements` is unaffected: that pass reads the rows BEFORE
    // this filter runs.
    {
      const localInterfaceNames = new Set(
        symbols
          .filter((s) => s.kind === ASTEngine.SymbolKind.Interface && s.metadata?.isEmbeddedInterface !== true)
          .map((s) => s.name),
      )
      const kept = symbols.filter(
        (s) => !(s.metadata?.isEmbeddedInterface === true && localInterfaceNames.has(s.name)),
      )
      if (kept.length !== symbols.length) symbols.splice(0, symbols.length, ...kept)
    }

    // GO26 (round 5): one traversal, one number, two keys. The pre-fix code
    // called `calculateCyclomaticComplexity(rootNode)` twice in the metadata
    // literal below, and each call is a full recursive walk of the tree — a
    // wasted whole-file traversal per file, for two keys of one object literal
    // that must agree by construction.
    const cyclomaticComplexity = this.calculateCyclomaticComplexity(rootNode)

    return {
      language: "go",
      symbols,
      relationships,
      imports,
      exports,
      errors,
      metadata: {
        // GO6 (go review): `complexity` was the synthetic
        // symbols+relationships heuristic while a real per-file
        // cyclomaticComplexity sat beside it — the exact disease the
        // family removed everywhere else. One contract: both report the
        // real cyclomatic number.
        complexity: cyclomaticComplexity,
        linesOfCode: ctx.content.split("\n").length,
        // GO26 (round 5): computed ONCE. The pre-fix code called the counter
        // twice on the same node, and each call is a full recursive walk of the
        // tree — one wasted whole-file traversal per file, for two keys of the
        // same object literal that must agree by construction.
        cyclomaticComplexity,
        framework: frameworks[0]?.name, // Primary framework
        patterns,

        // Go intelligence metadata
        detectedFrameworks: mapSymbols(frameworks, (f) => f.name),
        frameworkPatterns: this.getGoFrameworkPatterns(
          mapSymbols(frameworks, (f) => f.name),
          symbols,
        ),
        architecturalInsights: this.generateGoArchitecturalInsights(symbols, relationships),
        architecturalScore: this.calculateArchitecturalScore(symbols, relationships, patterns),
        codeQuality: this.assessCodeQuality(symbols, relationships, patterns),
        hasTypeInference: true,
        hasFrameworkIntelligence: true,
        analysisVersion: "3.0.1-go-iterative-stateless",
        // R7's two counters, published because a suppression a consumer cannot see is a
        // suppression it cannot trust: `r7DroppedEdges` is every relationship the choke point
        // refused for an empty source or target, `invalidImportPathCount` is the import subset of
        // them. A valid file reports 0/0, which is what makes a non-zero value evidence.
        r7DroppedEdges,
        invalidImportPathCount,
      },
    }
  }

  /**
   * #419-D evidence-tier classification for EVERY emitted relationship
   * (family rules — mirrors rust/c/cpp so the go analyzer is not the one
   * sibling that leaves edges untagged, keeping completeness section D
   * achievable). Metadata tags already set by the emitter are left intact.
   */
  private classifyEvidenceTier(relationships: ASTEngine.UniversalRelationship[]): void {
    for (const r of relationships) {
      const md = r.metadata ?? (r.metadata = {})
      if (md.evidenceClass) continue
      const t = String(r.type ?? "")
      const conf = typeof r.confidence === "number" ? r.confidence : 1
      if (t === "contains" || t === "exports") { md.evidenceClass = "structural"; continue }
      // The dedicated `imports` kind is an import-based fact (the JVM lanes'
      // T1/kotlin K8 regression class: the classifier's isImport branch fired
      // only for `references`, so the dedicated kind fell through to
      // usage_contextual). Go's import edges moved to this label this round.
      if (t === "imports") { md.evidenceClass = "import_based"; continue }
      // GO26 (round 5): the `isGoImportDep || isImport -> import_based`
      // alternative is removed. Both markers are written in exactly one place
      // — the PHASE-3b import edge — and that edge's `type` is `imports`, which
      // the branch above already classifies as `import_based`. The markers
      // reached this test only through the round-2 change that MOVED the go
      // import edge off the `references` label, so the alternative became
      // unreachable in the same commit that made the live branch above correct.
      // The `t === "exports"` branch is NO LONGER a family mirror: the
      // relationship-type workstream closed the `exports` GAP and the lane now
      // emits the edge (the export ARRAY always existed; see PHASE 5b), so that
      // branch is a live path and the comment that called it a mirror was the
      // kind of stale note that outlives the code it describes.
      //
      // TIER, measured not assumed: the export edge is `structural` because both
      // ends are DECLARATIONS in the same file and the rule is syntactic (Go
      // spec, "Exported identifiers"). The `overrides` edge below is NOT
      // `structural` and that is deliberate rather than an oversight: for the
      // extends/implements/overrides family this classifier derives the tier
      // from CONFIDENCE, so `extends` at 0.8 reads `inferred` and `overrides` at
      // 0.95 reads `usage_contextual`. One rule for the family beats a per-type
      // exception, and src/lsp/evidence_tier.ts rule 1 lets the stored claim win.
      if (t === "references") {
        md.evidenceClass =
          md.relationshipType === "declared_type" || md.relationshipType === "return_type" ? "reference_qualified"
          : "usage_contextual"
        continue
      }
      // `mixes_in` is in this family because it IS the relabelled struct half of
      // `extends`: the relabel contract says a label move must keep the
      // evidenceClass the row had (0.8 -> `inferred`), or a label move would
      // silently change the tier distribution.
      if (t === "extends" || t === "implements" || t === "overrides" || t === "mixes_in") {
        md.evidenceClass = conf >= 1 ? "structural" : conf >= 0.85 ? "usage_contextual" : "inferred"
        continue
      }
      if (t === "instantiates") {
        md.evidenceClass = md.relationshipType === "go_instantiation" || md.relationshipType === "go_package_scope_instantiation"
          ? "inferred" : "structural"
        continue
      }
      md.evidenceClass = "usage_contextual"
    }
    // VERIFY_GO9 — contract section 4, requirement 1. Every relationship with
    // confidence < 1.0 must carry a machine-readable reason code, not just the
    // number. Measured over go-stdlib at NFILES=200 through the production path
    // before this block existed: 14,597 rows sat below 1.0 with NO reasonCode —
    // 6,718 calls, 3,390 uses, 2,812 references, 855 instantiates, 781 imports,
    // 41 extends — and only `overrides` (4 rows) satisfied the rule. A
    // sub-1.0 edge with no stated reason is indistinguishable from a bug to
    // every downstream consumer, which is what section 4 exists to prevent.
    //
    // WHY A TABLE HERE RATHER THAN 20 EDITED PUSH SITES: `evidenceClass` above
    // already reads every edge from one place, so a second per-edge judgement
    // belongs beside it. The alternative — a reasonCode literal at each push
    // site — puts the same six facts in twenty places, and the census below is
    // the check that the table stayed complete.
    //
    // Each code states the reason the edge is below 1.0, not a restatement of
    // the label. `go_instantiation` is the sharpest case: `instantiates
    // bitSizeError -> Itoa` at src/strconv/number.go:285 is `strconv.Itoa`,
    // whose name is PascalCase and whose purpose is formatting. The code says
    // the name is a convention, which is why the edge is 0.6 and not a fact.
    for (const r of relationships) {
      const conf = typeof r.confidence === "number" ? r.confidence : 1
      // DEFENSIVE, and measured to be so: every key in GO_SUB_UNIT_REASON names
      // a site that publishes BELOW 1.0, so deleting this guard changes no
      // emitted row. That was tried — it is an EQUIVALENT MUTANT and
      // go/sub-unit-reason-codes cannot kill it, because no (type, label) pair
      // in this analyzer is published at both 1.0 and below 1.0 and so there is
      // no row a blanket stamp would alter. The guard stays to make the
      // invariant explicit rather than incidental; script/m14/go9-census.ts
      // checks the observable half (a confidence-1.0 row must carry no code).
      if (conf >= 1.0) continue
      const md = r.metadata ?? (r.metadata = {})
      if (typeof md.reasonCode === "string" && md.reasonCode.length) continue
      const t = String(r.type ?? "")
      const label = String(md.relationshipType ?? "")
      const code = GO_SUB_UNIT_REASON[`${t}|${label}`] ?? GO_SUB_UNIT_REASON[`${t}|*`]
      if (code) md.reasonCode = code
    }
    // VERIFY_GO9 — THE BIND REASON . The loop above answers "WHY
    // IS THIS EDGE BELOW 1.0". This one answers the ARBITER's question: "WHY
    // DID THIS EDGE's TARGET NOT BIND TO A DECLARATION". They are different
    // questions, and the difference is measurable, not stylistic.
    //
    // MEASURED on the gql-gqlgen chunk (888 files, the gate's own run at the
    // pre-claim analyzer, the arbiter of 2026-10-19): 3,820 WALL rows carried
    // NO reasonCode, and EVERY ONE OF THEM WAS confidence 1.0. The loop above
    // skips `conf >= 1.0`, so it cannot reach them; and a reasonCode stamped
    // there would break this analyzer's own invariant — a confidence-1.0 row
    // must carry NO code (the observable half is checked by
    // script/m14/go9-census.ts).
    //
    // SO THE BIND REASON IS ITS OWN FIELD, `metadata.bindReason`, and it is
    // published on every edge whose target is a REFERENCE rather than the
    // declaration itself. `contains` is excluded on purpose: its target IS the
    // declaration it contains, so there is no binding question to answer.
    //
    // The field is CLASS-NEUTRAL: the arbiter reads no metadata field, so
    // publishing it moves no edge between classes. That is the point — the
    // publication exists so that a wall row can be NAMED, not so that a number
    // moves.
    for (const r of relationships) {
      const t = String(r.type ?? "")
      // `contains` and `renders` are excluded because their TARGET IS the
      // declaration itself (a member; a published template symbol), so there is
      // no binding question to answer. `renders`' sub-1.0 REASON is still
      // published by the reasonCode loop above.
      if (t === "contains" || t === "renders") continue
      const md = r.metadata ?? (r.metadata = {})
      if (typeof md.bindReason === "string" && md.bindReason.length) continue
      const label = String(md.relationshipType ?? "")
      const code = GO_SUB_UNIT_REASON[`${t}|${label}`] ?? GO_SUB_UNIT_REASON[`${t}|*`]
      if (code) md.bindReason = code
    }
  }

  /**
   * The names this file declares at PACKAGE SCOPE, read from the grammar.
   *
   * WHY POSITION AND NOT THE SYMBOL TABLE. The lane publishes a function-local
   * `type` as a symbol on purpose (the declared-type pass attributes that type's
   * field types to it, so dropping the symbol would publish a `references` edge
   * whose SOURCE names nothing), and such a symbol carries no `ownerName`. So
   * the symbol table cannot answer "is this name in package scope" — nothing in a
   * `type_spec` symbol distinguishes line 10 from line 2946. The declaration's
   * position can, and position is what Go's own scoping rule is written about.
   *
   * WHY THE DIRECT CHILDREN OF `source_file`. That is the grammar's own
   * statement of package scope: `package_clause`, `import_declaration`, and the
   * declarations are its direct named children, and everything else is reachable
   * only by descending into a `function_declaration`, `method_declaration` or
   * `func_literal` body — a `block`, which is not a direct child of `source_file`
   * by construction.
   *
   * WHY ONE LEVEL OF SPEC DESCENT AND NO FURTHER. `type_declaration`,
   * `var_declaration` and `const_declaration` nest their `type_spec`,
   * `type_alias`, `var_spec`/`const_spec` children directly, and those two
   * levels are all a package-scope declaration needs. A nested
   * `function_declaration` is unreachable from here because it would be a child
   * of a `block`.
   *
   * `type_alias` IS a sibling of `type_spec`, not a variant of it:
   * `type_declaration` holds a choice of the two, so `type WidgetList =
   * []*Widget` arrives as `type_alias` and `type Widget struct{}` as
   * `type_spec`. Handling only `type_spec` dropped every exported ALIAS, which
   * the pre-existing fixture `exports-contract` caught on the first run — see
   * the commit for that row.
   *
   * `_` is the BLANK identifier. It has no name and names no graph node, so it is
   * left out: the answer to "is this name at package scope" is not yes.
   *
   * `Set<string>`, so a declaration named `constructor` or `toString` cannot be
   * confused with an inherited member — the same Object.prototype hazard the
   * interface and promotion passes defend against separately.
   */
  /**
   * Every TYPE PARAMETER name declared in this file, across all `type_parameter_list`s.
   *
   * A type parameter is a real Go declaration (spec, Type parameter declarations) but it is
   * SCOPED to its function or type, so it is not a symbol — the same reading LocalsAreNotSymbols
   * applies to locals. The lane still EMITS the reference (`Pair -> K` is a true fact: Pair uses
   * its parameter K), which is right. What was wrong is the EXPLANATION: with no set to consult,
   * those rows fell through to `declared_type_leaf_whose_declaring_file_is_out_of_scope`, which
   * says the declaring file is outside this one. It is not — the declaration is the
   * `type_parameter_list` on the very same line. Measured on `type Pair[K comparable, V any]`:
   * `Pair -> K` and `Pair -> V` both claimed an out-of-scope declaring file.
   */
  private collectGoTypeParameterNames(root: Node): Set<string> {
    const names = new Set<string>()
    const stack: Node[] = [root]
    while (stack.length > 0) {
      const n = stack.pop()!
      if (n.type === "type_parameter_list") {
        for (let i = 0; i < n.namedChildCount; i++) {
          const decl = n.namedChild(i)
          if (!decl) continue
          // `type_parameter_declaration` holds IdentifierList Type; the names are its
          // leading `identifier` children. Read them by TYPE, never by field, because this
          // grammar gives the declaration node no name field.
          for (let j = 0; j < decl.namedChildCount; j++) {
            const id = decl.namedChild(j)
            if (id && id.type === "identifier") {
              const text = String(id.text ?? "")
              if (text.length > 0 && text !== "_") names.add(text)
            }
          }
        }
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) stack.push(c)
      }
    }
    return names
  }

  private collectGoPackageScopeNames(root: Node): Set<string> {
    const names = new Set<string>()
    const addSpecNames = (spec: Node): void => {
      for (let i = 0; i < spec.namedChildCount; i++) {
        const c = spec.namedChild(i)
        if (!c) continue
        if (c.type !== "identifier" && c.type !== "type_identifier") continue
        const text = String(c.text ?? "")
        if (text.length === 0 || text === "_") continue
        names.add(text)
      }
    }
    for (let i = 0; i < root.namedChildCount; i++) {
      const d = root.namedChild(i)
      if (!d) continue
      if (d.type === "function_declaration" || d.type === "method_declaration") {
        // A method's NAME is package-scoped as a name but the edge's own
        // predicate drops every method, so including it here would be harmless
        // and excluding it would be a second scope rule. It is included: this
        // set answers one question, and the caller answers the other.
        const nm = d.childForFieldName?.("name")
        if (nm) {
          const text = String(nm.text ?? "")
          if (text.length > 0) names.add(text)
        }
        continue
      }
      if (d.type !== "type_declaration" && d.type !== "var_declaration" && d.type !== "const_declaration") continue
      for (let j = 0; j < d.namedChildCount; j++) {
        const spec = d.namedChild(j)
        if (!spec) continue
        if (spec.type === "type_spec" || spec.type === "type_alias") {
          const nm = spec.childForFieldName?.("name")
          if (nm) {
            const text = String(nm.text ?? "")
            if (text.length > 0) names.add(text)
          }
          continue
        }
        if (spec.type === "var_spec" || spec.type === "const_spec") {
          addSpecNames(spec)
        }
      }
    }
    return names
  }

  /**
   * M14 — declared-type reference graph. Go type positions: struct fields,
   * parameter declarations (params, receivers, and the SECOND parameter_list
   * holding return values), var/const specs, and composite literal types.
   * qualified_type keeps its dotted pkg.Type form per the M14 dotted-name
   * convention; pointer/array/map/etc. wrappers descend; builtins excluded.
   */
  private extractDeclaredTypeRefs(
    rootNode: Node,
    relationships: ASTEngine.UniversalRelationship[],
    stdlibQualifiers: Map<string, string> = new Map(),
    symbols: ASTEngine.UniversalSymbol[] = [],
  ): void {
    // The file's own package name, for the same reason the call surfaces read it: a qualifier equal
    // to it names a sibling declaration, never a stdlib package.
    const ownPackageName = this.goOwnPackageName(rootNode)
    // Type parameters are declared in this file but not symbols (see the method). Consulted per
    // edge so `Pair -> K` is explained as what it is instead of as an out-of-scope declaring file.
    const fileTypeParams = this.collectGoTypeParameterNames(rootNode)
    const emitted = new Set<string>()
    // Go's PREDECLARED identifiers (spec, Predeclared identifiers): the types
    // `bool`, the numeric types, `string`, `error`, and the two predeclared
    // ALIASES the generics-era spec added — `any` (= interface{}) and
    // `comparable` (the type-constraint interface). All three non-numeric ones
    // are usable as a declared type, and all three are spelled in ordinary
    // type position, so all three belong in the exclusion set.
    //
    // `comparable` was missing, and the pinned grammar types a generic
    // type-parameter list as `parameter_declaration` nodes, so
    // `type Pair[K comparable, V any] struct{...}` reached the
    // `parameter_declaration` case below and published a `declared_type`
    // target `Pair -> comparable`: a name no declaration in the file (or any
    // file) can define. `any` was in the set and `comparable` was not, which
    // is the tell — the set was built before generics and never revisited.
    const BUILTINS = new Set(["int", "int8", "int16", "int32", "int64", "uint", "uint8", "uint16", "uint32", "uint64", "uintptr", "float32", "float64", "complex64", "complex128", "string", "bool", "byte", "rune", "error", "any", "comparable"])

    // the node form of collectTypeNames — same traversal, same
    // BUILTINS guard, same first-wins dedupe, but it keeps the NODE the name is
    // written on so the edge can carry that line instead of the construct's.
    const collectTypeNameNodes = (n: Node, out: Node[], qualified?: string): void => {
      if (n.type === "qualified_type" || n.type === "type_identifier") {
        // R7, the EMPTY-NAME half. Error recovery types a hole as a real node
        // with no text: `src/cmd/compile/internal/syntax/testdata/tparams.go`
        // carries `func f[ /* ERROR empty type parameter list */ ]()`, and the
        // pinned grammar types the gap as a `type_identifier` whose `text` is
        // "". The walk used to collect it like any other type name and publish
        // `references f -> ""` — an endpoint no declaration can resolve, which
        // is the defect class rule R7 names. It is NOT guarded here: the node is
        // collected (once, by the dedupe below) and the CHOKE POINT before the
        // evidence-tier classifier drops the row and COUNTS it in
        // `metadata.r7DroppedEdges`. A guard at this site would make the drop
        // invisible, which is the half `go/r7-empty-endpoints` pins — and the
        // choke point also covers the other eight push sites by construction.
        if (!BUILTINS.has(n.text) && !out.some((x) => x.text === n.text)) out.push(n)
        return
      }
      if (n.type === "block" || n.type === "expression_list") return
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) collectTypeNameNodes(c, out, qualified)
      }
    }

    const resolveSource = (start: Node): string => {
      let p: Node | null = start.type === "field_declaration" ? start : start.parent
      let sawTypeSpec = false
      while (p) {
        // A NAMED package-scope var/const that owns this node through a
        // FUNCTION LITERAL. The `var_spec`/`const_spec` branch below stops the
        // walk only at the var_spec ITSELF; a declaration inside a func literal
        // in a package var's INITIALIZER walks straight past the literal, past
        // the var_spec (which is not a `type_spec` and not a function), and lands
        // on `global`:
        //
        //   var Registry = map[string]func() *Thing{
        //       "a": func() *Thing {
        //           var local Thing      ->  global->Thing   (defect)
        //       },
        //   }
        //
        // The named declaration that owns that func literal is `Registry`, and it
        // is exactly what `resolveGoWorkSource` answers for the same node — the
        // `uses`/`calls` passes already attribute to it. Same class as GOD11 and
        // the package-scope `instantiates` site: one pass resolved the named
        // ancestor and another fell through to the pseudo-source.
        if (p.type === "func_literal") {
          let q: Node | null = p.parent
          while (q) {
            if (q.type === "var_spec" || q.type === "const_spec") {
              for (let i = 0; i < q.namedChildCount; i++) {
                const c = q.namedChild(i)
                if (c && c.type === "identifier" && String(c.text ?? "") !== "_") return String(c.text ?? "")
              }
              break
            }
            if (q.type === "var_declaration" || q.type === "const_declaration" || q.type === "source_file") break
            q = q.parent
          }
        }
        // GO40 — A PACKAGE-SCOPE var/const REACHED WITHOUT A func_literal.
        //
        // The block above handles a type node that sits inside a func literal
        // owned by a named var (`var R = map[string]func(){ ... }`). It reaches
        // the var_spec only by climbing THROUGH that literal, so a declaration
        // whose type expression contains the node DIRECTLY had no branch at all
        // and fell through to `global`:
        //
        //   var sysStat func(fi FileInfo, h *Header) error
        //
        // The func TYPE's parameter declarations walk up parameter_list →
        // function_type → var_spec, and the walk then continued past the
        // var_spec to `global`. Measured on this exact declaration: FOUR rows
        // where the language has TWO facts — the var_spec branch publishes the
        // correct `sysStat -> FileInfo` / `sysStat -> Header`, and the
        // parameter pass publishes `global -> FileInfo` / `global -> Header`
        // beside them. A duplicate edge whose source names nothing is worse than
        // the missing edge GO39 fixed: a consumer that groups by source sees the
        // SAME fact twice, once unattributable, and cannot tell which to keep.
        //
        // Scope matters and is the reason this is not simply "return the spec's
        // name": LocalsAreNotSymbols makes a FUNCTION-LOCAL var/const not a
        // symbol, so attributing to it would trade a dangling source for an
        // unresolvable one. Package scope is the only place the name IS a
        // graph node, so the branch tests for it and otherwise keeps walking to
        // the enclosing function — which is what the `function_declaration`
        // branch below then answers.
        if (p.type === "var_spec" || p.type === "const_spec") {
          let inFn = false
          for (let q: Node | null = p.parent; q; q = q.parent) {
            if (q.type === "function_declaration" || q.type === "method_declaration" || q.type === "func_literal") { inFn = true; break }
          }
          if (!inFn) {
            for (let i = 0; i < p.namedChildCount; i++) {
              const c = p.namedChild(i)
              if (c && c.type === "identifier" && String(c.text ?? "") !== "_") return String(c.text ?? "")
            }
          }
        }
        // Struct fields attribute to the enclosing named struct/interface —
        // and `type_alias` counts, because `type Alias = struct{ Q Inner }` is
        // a type declaration that declares `Alias` (GO36). The pre-fix test read
        // `type_spec` only, so an alias's field types had no enclosing
        // declaration to attribute to and fell through to `global`:
        //
        //   type Inner struct{ Q int }
        //   type Plain  struct{ Q Inner }   ->  Plain->Inner  (correct)
        //   type Alias  = struct{ Q Inner }  ->  global->Inner  (defect)
        //
        // `global` is a pseudo-source, so the edge was unattributable: it says
        // "something in this file uses Inner" with no way to navigate back to the
        // declaration that wanted it. This is the SAME class round 5 fixed for
        // the `extends` edge (GO31a, which taught the embedding pass to accept
        // `type_alias`); the declared-type source attribution was the second half
        // of that fix and was missed. Found by the round-6 `references` truth
        // (`go-round6-references-shapes.ts` case S10), which is the first oracle
        // that can see this surface at all.
        if (!sawTypeSpec && (p.type === "type_spec" || p.type === "type_alias")) {
          for (let i = 0; i < p.namedChildCount; i++) {
            const c = p.namedChild(i)
            if (c && c.type === "type_identifier") return c.text
          }
          sawTypeSpec = true
        }
        if (p.type === "function_declaration" || p.type === "method_declaration") {
          for (let i = 0; i < p.namedChildCount; i++) {
            const c = p.namedChild(i)
            if (!c) continue
            if ((p.type === "method_declaration" && c.type === "field_identifier") || (p.type === "function_declaration" && c.type === "identifier")) return c.text
          }
        }
        p = p.parent
      }
      return "global"
    }

    const emit = (source: string, roots: (Node | null)[], relType: string, lineNode?: Node | null): void => {
      for (const r of roots) {
        if (!r) continue
        const names: Node[] = []
        collectTypeNameNodes(r, names)
        for (const t of names) {
          // R10 (#799 round): a QUALIFIED type USE is published under the name
          // the lane would publish for that type as a symbol — `io.Writer` ->
          // `Writer` — with the package-qualified spelling kept in
          // metadata.qualifiedType. One node kind, one answer: this is the
          // rule the same round applied to struct/interface embedding's
          // `extends` target, and it is what retires `references|.` for this
          // surface. The R10 census measures the separators in a lane's
          // TARGETS against the characters its own SYMBOLS use, and no Go
          // declaration may contain `.`; a qualified use is written `pkg.Name`
          // but DECLARES `Name`. (`uses` already targeted the leaf for
          // `pkg.Fn` selector uses, so the raw form was this surface alone.)
          const qualified = t.type === "qualified_type" ? t.text : undefined
          const dot = qualified ? qualified.lastIndexOf(".") : -1
          const target = qualified && dot > 0 ? qualified.slice(dot + 1) : t.text
          // ── EVERY TYPE REFERENCE CARRIES ITS OWN SHAPE, NOT ONLY THE QUALIFIED ONES ────────────
          //
          // `qualifiedType` above is written only when the use is spelled `pkg.Type`. An UNQUALIFIED
          // use (`AllocMetric`, `*TaskState`, `[]string`) recorded NO expression field at all, so a
          // downstream reader could not tell "the analyzer did not record a shape" from "there is no
          // shape to record" — and the stdlib-promoted receiver pass counted those rows as analyzer
          // debt they are not.
          //
          // MEASURED on the nomad store: 814 rows carry none of callExpression / selectorText /
          // qualifiedType, and 920 more carried only qualifiedType. Of the 814, this emission is the
          // single fix for every construct that reaches here — the text is already on the node
          // (`t.text`), it was simply never published.
          //
          // The key is `typeExpression`, deliberately NOT `qualifiedType`: reusing that name would
          // make an unqualified use look qualified to every existing reader that tests it, and the
          // R10 separator contract is measured on exactly those readers.
          const typeExpression = String(t.text ?? "")
          const key = `${source}|${target}|${relType}`
          if (emitted.has(key)) continue
          emitted.add(key)
          // THE CLAIM THE LEAF TARGET CAN CARRY — proved from this file's own import list: the USE
          // is written `pkg.Type` and `pkg` is an imported standard-library package. It states the
          // type's origin without moving the leaf target, so the R10 separator contract and every
          // fixture that pins the leaf stay untouched.
          const stdlibModule = qualified !== undefined
            ? this.goStdlibTypeClaim(qualified, target, symbols, stdlibQualifiers, ownPackageName)
            : null
          // The line is the DECLARATION's line, not the type node's. They differ
          // exactly when the type is INHERITED: `formatV7` has no type child, so
          // the root it borrows belongs to an EARLIER spec, and publishing that
          // spec's line would point the row at a declaration that is not the one
          // it describes. `lineNode` lets the caller name the declaring spec; the
          // default keeps every other call site byte-identical.
          const at = lineNode ?? t
          relationships.push({
            source,
            target,
            type: ASTEngine.RelationshipType.References,
            confidence: 0.95,
            ...(this.nodeLine(at) ? { line_number: this.nodeLine(at)! } : {}),
            metadata: {
              relationshipType: relType,
              ...(qualified ? { qualifiedType: qualified } : {}),
              ...(typeExpression.length > 0 ? { typeExpression } : {}),
              ...(stdlibModule !== null ? { isStdlib: true, stdlibPath: stdlibModule } : {}),
              // The same proof in the key the STORE reads. `qualified` is the written
              // `pkg.Type` text and `stdlibModule` is that package's stdlib path, so the
              // helper re-checks both and refuses anything that is not a direct member.
              ...(qualified ? this.goStdlibExternalClaim(qualified, stdlibModule, stdlibQualifiers) : {}),
              // A TYPE PARAMETER IS DECLARED HERE, not in an unreachable file. The default
              // explanation for a declared-type row is `declared_type_leaf_whose_declaring_file_is_out_of_scope`,
              // which is TRUE for a name that lives in another package and FALSE for `Pair`'s
              // own `K` — that parameter's declaration is the `type_parameter_list` on the same
              // line. Stamping both reasonCode and bindReason here wins over the reason table's
              // fallback because both publication loops skip a row that already carries one.
              ...(fileTypeParams.has(target)
                ? {
                    reasonCode: "type_parameter_declared_here_but_scoped_to_its_declaration_not_a_symbol",
                    bindReason: "type_parameter_declared_here_but_scoped_to_its_declaration_not_a_symbol",
                    isTypeParameter: true,
                  }
                : {}),
            },
          })
        }
      }
    }

    // Is this `parameter_declaration` part of a function's RESULT list?
    //
    // The old test was `n.namedChildCount === 1` — "a declaration with one
    // named child is a return value". That is a SHAPE heuristic, and Go has
    // two unrelated shapes it cannot tell apart: an unnamed PARAMETER
    // (`func f(*Server, Server)`) and an unnamed RESULT (`func h() (*S,
    // error)`) are both single-named-child `parameter_declaration` nodes, so
    // every unnamed parameter was published as a `return_type` reference.
    // The tree already says which list it is: the result list is the
    // `result` FIELD of the enclosing function/method/method_spec/func_literal
    // (probe-verified on all four node kinds), so read the field instead of
    // counting children.
    const isGoResultParameter = (decl: Node): boolean => {
      const list = decl.parent
      if (!list || list.type !== "parameter_list") return false
      const owner = list.parent
      if (!owner) return false
      if (
        owner.type !== "function_declaration" && owner.type !== "method_declaration" &&
        owner.type !== "method_spec" && owner.type !== "func_literal"
      ) return false
      const result = owner.childForFieldName("result")
      return !!result && result.id === list.id
    }

    const walk = (n: Node): void => {
      switch (n.type) {
        case "field_declaration": {
          // Struct field: type is everything after the name identifier.
          emit(resolveSource(n), [n], "declared_type")
          break
        }
        case "function_declaration":
        case "method_declaration":
        case "func_literal":
        case "method_spec": {
          // A result written WITHOUT parentheses.
          //
          // The grammar gives a function/method/func_literal/method_spec a
          // `result` FIELD that is EITHER one type node OR a `parameter_list`,
          // and Go's spec makes the unparenthesised single result the ordinary
          // spelling (`func f() *T`). Only the `parameter_list` half reached the
          // `parameter_declaration` case below, so `func f() *T` produced no
          // return-type reference at all: the walk descended through
          // `pointer_type` and matched no case.
          //
          // MEASURED, both directions, over a 200-file stride sample of
          // go-stdlib (validation/m14/go/go-return-type-probe.ts):
          //
          //   bare_type_result      262 sites / 46 files -> 265 expected edges,
          //                        1 published   (0.4%)
          //   parenthesised_result  156 sites / 33 files -> 167 expected,
          //                        162 published (97.0%)
          //
          // So the silent shape was the MAJORITY of the surface, and the shape
          // that worked was the minority. Fixture
          // validation/m14/fixtures/go/return-type-shapes pins both, plus the
          // three predeclared-only results that must publish nothing.
          //
// `resolveSource` is called on the RESULT node, matching what the
          // parenthesised half already does through its
          // `parameter_declaration`: resolveSource starts at `start.parent`, so
          // handing it the declaration itself would start the walk one level too
          // high and attribute every bare result to `global` — a pseudo-source
          // no consumer can navigate from, which is the same dangling-source
          // class GOD11 and GO36 were fixed for. Verified by the fixture, which
          // failed with `global -> Alpha` before this line was corrected.
          const result = n.childForFieldName("result")
          if (result && result.type !== "parameter_list") emit(resolveSource(result), [result], "return_type")
          break
        }
        case "parameter_declaration":
        case "variadic_parameter_declaration": {
          // Params, receivers, generic type-parameter constraints AND
          // anonymous return-value declarations. The result list is read from
          // the tree (isGoResultParameter), not inferred from arity.
          emit(resolveSource(n), [n], isGoResultParameter(n) ? "return_type" : "declared_type")
          break
        }
        case "var_spec":
        case "const_spec": {
          // GOD11 (round 7): a PACKAGE-SCOPE var/const attributed to `global`.
          // `resolveSource` walks up for a `type_spec`/`type_alias` (GO36) or an
          // enclosing function; a package-scope `var named Store` has neither, so
          // it fell through to the `global` pseudo-source and published
          //
          //     references global -> Store
          //
          // — a relationship whose source names nothing, the same dangling-source
          // class as GO36 and GO38, on the one declaration kind neither covered.
          // It also LOST rows rather than merely mis-sourcing them: `emitted` is
          // keyed `source|target|relType`, so every var_spec in a file that
          // shares a type collapsed into the FIRST one's row. Measured on a
          // six-declaration file: one row for six declarations, and the `[]Store`,
          // `map[string]Store` and `*Store` forms were indistinguishable from it.
          //
          // The fix is the rule the struct-field branch above already follows: a
          // declaration attributes to what it DECLARES. Each name is its own
          // binding, so `var second, third Store` publishes two rows and both
          // survive, instead of one row and one lost.
          //
          // FUNCTION-LOCAL is deliberately unchanged. LocalsAreNotSymbols makes a
          // local var/const not a symbol, so attributing to its name would trade a
          // dangling source for a different one; those keep attributing to the
          // enclosing function, which `resolveSource` already finds.
          const inFunction = (x: Node): boolean => {
            for (let q: Node | null = x; q; q = q.parent) {
              if (q.type === "function_declaration" || q.type === "method_declaration" || q.type === "func_literal") return true
            }
            return false
          }
          if (!inFunction(n)) {
            const declared: string[] = []
            for (let i = 0; i < n.namedChildCount; i++) {
              const c = n.namedChild(i)
              // `_` is the BLANK identifier: the declaration is discarded, so it
              // has no name and names no graph node. Attributing to it would
              // trade the `global` pseudo-source for a worse one — `var _ Reader =
              // (*Store)(nil)` became `references _ -> Reader`, which is a source
              // that can never be resolved by anything, including a reader. The
              // blank name falls back to `resolveSource`, i.e. `global`, which is
              // at least honest about not knowing.
              if (c && c.type === "identifier" && String(c.text ?? "") !== "_") declared.push(String(c.text ?? ""))
            }
            // THE INHERITED TYPE OF A CONST SPEC (GO39). Go's const grammar makes
            // the empty expression list a MACRO over the previous spec: "Within a
            // parenthesized const declaration list the empty expression list is
            // equivalent to the textual substitution of the first preceding
            // non-empty expression list and its type if present". So in
            //
            //     const (
            //         FormatUnknown Format = iota
            //         formatV7                 // type Format, by inheritance
            //         FormatUSTAR              // type Format, by inheritance
            //     )
            //
            // all three constants have type Format, and the latter two carry a
            // real type reference the graph was MISSING. `collectTypeNameNodes`
            // collects only `type_identifier`/`qualified_type`, so a spec whose
            // type child is absent produced no row at all — not a mis-sourced row
            // but an ABSENT one. Measured on the Go corpus: 2,305 of 2,450 const
            // groups use this form, so the gap was not an edge case but the
            // common case.
            //
            // The fix walks back to the nearest preceding sibling spec that HAS a
            // type child and takes THAT node as the type root. The emitter is
            // unchanged, so the qualified-type and dedupe rules apply identically
            // to an inherited type and a stated one. Two properties are
            // deliberate:
            //   (a) the walk is bounded by the enclosing group — a spec at the top
            //       of a new `const (...)` inherits nothing from the group above,
            //       and the byte-span scan stops at the parent's first child;
            //   (b) a spec with an EXPRESSION but no type (`x = 1`) is not a type
            //       source, and the walk skips it for the next one back that is —
            //       the macro substitutes the first preceding list "and its type
            //       if present", so a typeless list does not supply one.
            //
            // `prevSibling` does not exist on this binding and the wrapper objects
            // are not identity-stable across `children` reads, so the sibling is
            // located by byte span (startIndex/endIndex are unique per node) —
            // the same technique real-protobuf-analyzer's `prevSiblingOf` uses.
            let typeRoots: (Node | null)[] = [n]
            if (!n.childForFieldName("type")) {
              const parent = n.parent
              let inherited: Node | null = null
              if (parent) {
                const all = parent.children
                let idx = -1
                for (let i = 0; i < all.length; i++) {
                  const c = all[i]
                  if (c && c.startIndex === n.startIndex && c.endIndex === n.endIndex) { idx = i; break }
                }
                for (let i = idx - 1; i >= 0 && inherited === null; i--) {
                  const c = all[i]
                  if (!c || c.type !== "const_spec") continue
                  const ty = c.childForFieldName("type")
                  if (ty) inherited = ty
                }
              }
              typeRoots = [inherited ?? n]
            }
            if (declared.length === 0) emit(resolveSource(n), typeRoots, "declared_type", n)
            else for (const name of declared) emit(name, typeRoots, "declared_type", n)
          } else {
            emit(resolveSource(n), [n], "declared_type")
          }
          break
        }
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) walk(c)
      }
    }
    walk(rootNode)
  }

  /**
   * PHASE 1: Extract Go symbols with proper Go semantics understanding
   */
  private extractGoSymbols(node: Node, symbols: ASTEngine.UniversalSymbol[]) {
    // LocalsAreNotSymbols (C# M12.07 / Swift M12.21), with ONE exception, and
    // the exception is the family's, not this lane's: nim's own analyzer states
    // it in its header — "Parameters, generic parameters, concept parameters,
    // function-local `let`/`var`/`const`, anonymous routines … are execution
    // artifacts. THE ONE EXCEPTION IS AN OBJECT/ENUM/FIELD DECLARATION, WHICH IS
    // A SYMBOL BECAUSE THE OBJECT OWNS IT."
    //
    // GO38 (round 6): so a function-local VAR or CONST is not a symbol, and a
    // function-local TYPE is. The pre-fix walk `continue`d on every function and
    // method, so it never reached a local `type` declaration at all — the type,
    // its fields, and its `contains` edges were all absent. That is not a
    // neutral silence. The declared-type pass (extractDeclaredTypeRefs) DOES
    // walk function bodies and DOES attribute a local type's field types to
    // that type, so the lane was already publishing
    //
    //     references Local -> Host          where `Local` is NOT a symbol
    //
    // — a relationship whose SOURCE names nothing. The graph referred to a type
    // its own symbol table had never heard of. Found by the round-6 `contains`
    // truth, which derives membership from the DECLARATION side of the tree
    // (so a type the analyzer never published is a MISSING row rather than
    // invisible on both sides); 22 such memberships in 200 go-tools files, 0.07%
    // of the surface — the class a 60-file draw cannot see.
    //
    // So the walk descends into bodies, and `inFunction` gates WHICH
    // declarations are published: types yes, vars and consts no. That is the
    // contract stated exactly, and each half was already implemented.
    //
    // GO26 (round 5): the `parentStruct` parameter and the `parent` frame this
    // stack carried are removed. The single call site passed three arguments,
    // so `parentStruct` was permanently `undefined`, `parent` was seeded from
    // it and never reassigned, and therefore the two `ownerName: parentStruct`
    // / `ownerKind: …Class : undefined` writes below could never fire. The
    // owners that DO exist come from two other mechanisms — a struct's own name
    // (`extractStructFields(typeNode, symbols, typeName)`) and a method's
    // receiver type (`extractGoReceiver`) — which is the right one, because Go
    // has exactly two owner relations. The `ctx` parameter was read nowhere in
    // the body; the `GoContext` it was passed exists for the relationship passes.
    const stack: { node: Node; inFunction: boolean }[] = [{ node, inFunction: false }]

    while (stack.length > 0) {
      const { node: current, inFunction } = stack.pop()!

      switch (current.type) {
        case "function_declaration":
          this.extractGoFunction(current, symbols)
          // DESCEND, for a local TYPE declaration only (GO38). A local var/const
          // is gated below by `inFunction` and stays out of the symbol set.
          break
        case "method_declaration":
          this.extractGoMethod(current, symbols)
          break
        case "type_declaration": {
          // A FUNCTION-LOCAL type is a symbol (GO38, see the header above) but it is
          // NOT a package-scope declaration, and nothing said so. Measured: two
          // functions in one file each declaring `type localState struct{}` published
          // TWO `struct localState` rows with `ownerName: undefined` and no marker —
          // indistinguishable from a package-scope declaration, and therefore reading
          // as "this file declares localState twice", which is illegal Go and is not
          // what the file contains. Across go-tools + terraform that produced 14
          // apparent package-scope duplicates (objectpath.go `hasElem` x2,
          // module_merge_test.go `testCase` x4, and so on) — every one of them legal
          // Go whose only defect was the missing scope label.
          //
          // `isLocalDeclaration` is the FLEET's spelling for this fact (clean's
          // analyzer publishes the same key), so a consumer filters on one name across
          // lanes rather than learning a Go-specific one. Additive: no lookup reads it,
          // so no edge moves.
          const before = symbols.length
          this.extractGoTypeDeclaration(current, symbols)
          if (inFunction) {
            for (let i = before; i < symbols.length; i++) {
              const sym = symbols[i]
              sym.metadata = { ...(sym.metadata ?? {}), isLocalDeclaration: true }
            }
          }
          break
        }
        case "var_declaration":
        case "const_declaration":
          if (!inFunction) this.extractGoVariables(current, symbols)
          break
        case "import_declaration":
          // Handled in processGoImports
          break
      }

      // Entering a function body. `block` is the usual body node, but a
      // one-statement body and a `func_literal`'s own children are not blocks,
      // so the FUNCTION NODES themselves set the flag — otherwise a local
      // `var` in a body the grammar shaped differently would publish.
      const nextInFunction =
        inFunction ||
        current.type === "block" ||
        current.type === "function_declaration" ||
        current.type === "method_declaration" ||
        current.type === "func_literal"
      for (let i = current.namedChildCount - 1; i >= 0; i--) {
        const child = current.namedChild(i)
        if (child) stack.push({ node: child, inFunction: nextInFunction })
      }
    }
  }

  /**
   * Extract Go function declarations
   */
  private extractGoFunction(node: Node, symbols: ASTEngine.UniversalSymbol[]) {
    const nameNode = node.childForFieldName("name")
    if (!nameNode) return

    const functionName = nameNode.text

    // Extract parameters
    const parameters = this.extractGoParameters(node)

    // Extract return type(s)
    const returnType = this.extractGoReturnType(node)

    // Find function calls within this function
    const qualifiedCalls = this.findGoFunctionCalls(node)
    const bodyText = node.childForFieldName("body")?.text || ""

    const apiContractPath = this.extractGoApiContractPathFromComments(node)

    symbols.push({
      name: functionName,
      kind: ASTEngine.SymbolKind.Function,
      range: this.nodeToRange(node),
      parameters,
      returnType,
      qualified_calls: qualifiedCalls,
      apiContractPath,
      // Per-symbol cyclomatic complexity (family contract — rust/c/cpp all
      // emit symbol.complexity; go was the only sibling that didn't, so the
      // completeness section-C payload pin was impossible. Added go wave
      // 2026-08-28, same counter as calculateCyclomaticComplexity).
      complexity: this.calculateCyclomaticComplexity(node),
      visibility: this.isGoExported(functionName) ? "public" : "private",
      // A package-scope Go function has no owner, and that is a property of
      // the language rather than of a missing argument: Go declares functions
      // and methods at package scope only, and a nested function is a
      // `func_literal`, which LocalsAreNotSymbols keeps out of the symbol set
      // entirely. The two `!s.ownerName` constructor filters below are
      // therefore correct on a fact about Go, not by accident of a dead
      // parameter (GO26).
      metadata: {
        nodeType: node.type,
        isGoFunction: true,
        isExported: this.isGoExported(functionName),
        hasErrorHandling: this.hasGoErrorHandling(bodyText),
        isInit: functionName === "init",
        hasGenerics: !!findSymbol(node.children, (c) => c && c.type === "type_parameter_list"),
      },
    })
  }

  /**
   * Extract Go method declarations (methods with receivers)
   */
  private extractGoMethod(node: Node, symbols: ASTEngine.UniversalSymbol[]) {
    const nameNode = node.childForFieldName("name")
    if (!nameNode) return

    const methodName = nameNode.text

    // Extract receiver information
    const receiver = this.extractGoReceiver(node)

    // Extract parameters (excluding receiver)
    const parameters = this.extractGoParameters(node)

    // Extract return type(s)
    const returnType = this.extractGoReturnType(node)

    // Find method calls within this method
    const qualifiedCalls = this.findGoFunctionCalls(node)
    const bodyText = node.childForFieldName("body")?.text || ""

    const apiContractPath = this.extractGoApiContractPathFromComments(node)

    symbols.push({
      name: methodName,
      kind: ASTEngine.SymbolKind.Method,
      range: this.nodeToRange(node),
      parameters,
      returnType,
      qualified_calls: qualifiedCalls,
      apiContractPath,
      // Per-symbol cyclomatic complexity (family contract, go wave 2026-08-28).
      complexity: this.calculateCyclomaticComplexity(node),
      visibility: this.isGoExported(methodName) ? "public" : "private",
      ownerName: receiver?.typeName,
      ownerKind: ASTEngine.SymbolKind.Struct,
      metadata: {
        nodeType: node.type,
        isGoMethod: true,
        receiver: receiver,
        receiverType: receiver?.typeName,
        receiverKind: receiver?.isPointer ? "pointer" : "value",
        isPointerReceiver: receiver?.isPointer || false,
        isExported: this.isGoExported(methodName),
        hasErrorHandling: this.hasGoErrorHandling(bodyText),
        hasGenerics: !!findSymbol(node.children, (c) => c && c.type === "type_parameter_list"),
      },
    })
  }

  /**
   * Extract Go type declarations (structs, interfaces, type aliases)
   */
  private extractGoTypeDeclaration(node: Node, symbols: ASTEngine.UniversalSymbol[]) {
    // Go type_declaration contains type_spec children
    for (let i = 0; i < node.namedChildCount; i++) {
      const typeSpec = node.namedChild(i)
      if (typeSpec?.type === "type_spec" || typeSpec?.type === "type_alias") {
        this.extractGoTypeSpec(typeSpec, symbols)
      }
    }
  }

  /**
   * Extract individual type specifications (struct, interface, etc.)
   */
  private extractGoTypeSpec(node: Node, symbols: ASTEngine.UniversalSymbol[]) {
    const nameNode = node.childForFieldName("name")
    if (!nameNode) return

    const typeName = nameNode.text

    // Get the type definition (struct_type, interface_type, etc.)
    const typeNode = node.childForFieldName("type")
    if (!typeNode) return

    // Check for generics
    const typeParamsNode = findSymbol(node.children, (c) => c && c.type === "type_parameter_list")
    const hasGenerics = !!typeParamsNode

    let kind: ASTEngine.SymbolKind
    let isInterface = false

    switch (typeNode.type) {
      case "struct_type":
        // Systems family (Rust M12.18 / Swift M12.21): struct -> struct
        kind = ASTEngine.SymbolKind.Struct
        break
      case "interface_type":
        kind = ASTEngine.SymbolKind.Interface
        isInterface = true
        break
      default:
        kind = ASTEngine.SymbolKind.Type
    }

    symbols.push({
      name: typeName,
      kind,
      range: this.nodeToRange(node),
      visibility: this.isGoExported(typeName) ? "public" : "private",
      metadata: {
        nodeType: node.type,
        goType: typeNode.type,
        isInterface,
        isStruct: typeNode.type === "struct_type",
        isGoStruct: typeNode.type === "struct_type",
        isExported: this.isGoExported(typeName),
        isTypeAlias: node.type === "type_alias",
        hasGenerics,
      },
    })

    // Extract struct fields or interface methods
    if (typeNode.type === "struct_type") {
      this.extractStructFields(typeNode, symbols, typeName)
    } else if (typeNode.type === "interface_type") {
      this.extractInterfaceMethods(typeNode, symbols, typeName)
    }
  }

  /**
   * Extract struct fields
   */
  private extractStructFields(structNode: Node, symbols: ASTEngine.UniversalSymbol[], structName: string) {
    // Look for field_declaration_list
    for (let i = 0; i < structNode.namedChildCount; i++) {
      const child = structNode.namedChild(i)
      if (child?.type === "field_declaration_list") {
        // Process each field_declaration
        for (let j = 0; j < child.namedChildCount; j++) {
          const fieldDecl = child.namedChild(j)
          if (fieldDecl?.type === "field_declaration") {
            // #889: a grouped field declaration names ONE OR MORE fields
            // (`A, B int`), and the grammar's `name` field exposes only the
            // FIRST `field_identifier` — so `childForFieldName("name")`
            // published `A` and silently dropped `B` (and `D`/`E` of
            // `C, D, E string`). The name nodes are collected the same way
            // `extractGoVariables` already collects var/const names, because
            // it is the same rule: a declaration that names N names declares N
            // symbols. GO5's blank-identifier rule applies here too — Go
            // allows `_ int` as a padding field, and `_` is not a declaration.
            const fieldTypeNode = fieldDecl.childForFieldName("type")
            // Declared name NODES (a grouped declaration has several), deduped
            // by SOURCE POSITION rather than object identity: tree-sitter hands
            // out a fresh node wrapper per accessor call, so `includes()` never
            // matches and the first name would be published twice.
            const declaredNameNodes: Node[] = []
            const seenFieldStart = new Set<number>()
            const addDeclaredName = (n: Node | null | undefined) => {
              if (!n) return
              const at = n.startIndex ?? -1
              if (seenFieldStart.has(at)) return
              seenFieldStart.add(at)
              declaredNameNodes.push(n)
            }
            addDeclaredName(fieldDecl.childForFieldName("name"))
            for (let k = 0; k < fieldDecl.namedChildCount; k++) {
              const c = fieldDecl.namedChild(k)
              if (c && c.type === "field_identifier") addDeclaredName(c)
            }
            // Go's own rule (GO5, already applied to var/const): `_` declares
            // nothing. It is a NAME though — `_ bool` is not an embedded field,
            // so the embedded branch below must not fire for it (publishing a
            // field named `bool` was this fixture's first catch).
            const fieldNameNodes = declaredNameNodes.filter((n) => n.text !== "_")
            const hasDeclaredName = declaredNameNodes.length > 0
            // Extract struct tags like `json:"name"` — pure string scan over
            // the raw_string_literal content (backtick-delimited), no regex.
            const tagNode = fieldDecl.childForFieldName("tag")
            // `Object.create(null)`: the keys come from a struct TAG, which is
            // arbitrary text, and a tag key of `constructor`/`toString` on a
            // plain object would read back `Object` instead of the tag's own
            // value. Same prototype hazard as every other name-keyed map here.
            let structTags: Record<string, string> = Object.create(null)
            if (tagNode) {
              const tagText = this.stripRawStringDelimiters(tagNode.text)
              structTags = this.parseStructTags(tagText)
            }

            // Embedded field (`io.Reader`, `*S2`, `T[P]`): no explicit name, but
            // the language still declares a FIELD — named by the type's leaf.
            // Registered rather than silent, and the same leaf rule the
            // embedded-interface path already uses (#889's second surface).
            if (!hasDeclaredName && fieldTypeNode) {
              const embeddedName = this.goEmbeddedFieldName(fieldTypeNode)
              if (embeddedName) {
                symbols.push({
                  name: embeddedName,
                  kind: ASTEngine.SymbolKind.Property,
                  range: this.nodeToRange(fieldTypeNode),
                  returnType: fieldTypeNode.text,
                  visibility: this.isGoExported(embeddedName) ? "public" : "private",
                  ownerName: structName,
                  ownerKind: ASTEngine.SymbolKind.Struct,
                  metadata: {
                    structTags: getObjectKeysLength(structTags) > 0 ? structTags : undefined,
                    nodeType: fieldDecl.type,
                    isStructField: true,
                    fieldType: fieldTypeNode.text,
                    isExported: this.isGoExported(embeddedName),
                    isEmbeddedField: true,
                    embeddedField: fieldTypeNode.text,
                  },
                })
              }
            }

            for (const fieldNameNode of fieldNameNodes) {
              symbols.push({
                name: fieldNameNode.text,
                kind: ASTEngine.SymbolKind.Property,
                // The FIELD's own span, not the whole declaration: `A, B int`
                // names two fields at two positions, and a consumer that jumps
                // to `B` must land on `B` (#919's range rule).
                range: this.nodeToRange(fieldNameNode),
                returnType: fieldTypeNode?.text,
                visibility: this.isGoExported(fieldNameNode.text) ? "public" : "private",
                ownerName: structName,
                ownerKind: ASTEngine.SymbolKind.Struct,
                metadata: {
                  structTags: getObjectKeysLength(structTags) > 0 ? structTags : undefined,
                  nodeType: fieldDecl.type,
                  isStructField: true,
                  fieldType: fieldTypeNode?.text,
                  isExported: this.isGoExported(fieldNameNode.text),
                  // #889: this field shares its declaration with others
                  groupedFieldDeclaration: fieldNameNodes.length > 1,
                },
              })
            }
          }
        }
        break
      }
    }
  }

  /**
   * The NAME an embedded field declares.
   *
   * Go's spec: "A field declared with a type but no explicit field name is
   * called an embedded field ... The unqualified type name acts as the field
   * name." So `io.Reader` declares a field `Reader`, `*S2` declares `S2`, and
   * `T[P]` declares `T` — the same LEAF rule the embedded-INTERFACE path in
   * `extractInterfaceMethods` already applies. Wrappers are transparent; only
   * the leaf names the field.
   */
  private goEmbeddedFieldName(typeNode: Node): string | undefined {
    let cur: Node | undefined = typeNode
    for (let guard = 0; guard < 8 && cur; guard++) {
      const t = cur.type
      if (t === "pointer_type") {
        cur = (cur.namedChildCount > 0 ? cur.namedChild(0) : undefined) ?? undefined
        continue
      }
      if (t === "generic_type") {
        cur = (cur.namedChildCount > 0 ? cur.namedChild(0) : undefined) ?? undefined
        continue
      }
      break
    }
    if (!cur) return undefined
    if (cur.type !== "type_identifier" && cur.type !== "qualified_type") return undefined
    const raw = cur.text
    const dot = raw.lastIndexOf(".")
    const leaf = dot !== -1 ? raw.slice(dot + 1) : raw
    // A dot-imported external type still names its own leaf; a leaf that is not
    // an identifier (a qualified type with generics, an error-recovered node)
    // names nothing honest, so it contributes no symbol. The identifier SHAPE
    // test is `isPlainGoIdentifier` — the same char-scan helper the two
    // embedded-interface call sites use. This line was the analyzer's ONLY
    // regex literal (`/^[A-Za-z_][A-Za-z0-9_]*$/`): a second, hand-rolled copy
    // of a predicate the file already had, in a file whose own section banner
    // reads "no regex in this analyzer", and unregistered in
    // `validation/m49/regex-debt-register.json` — so `verify-r2-regex` was
    // reporting it as unjustified debt with no owner. Behaviour is identical
    // (the helper is the same ASCII A-Z/a-z/0-9/_ ranges), which is why this is
    // a debt payment and not a fix.
    return this.isPlainGoIdentifier(leaf) ? leaf : undefined
  }

  /**
   * Extract interface methods
   */
  private extractInterfaceMethods(interfaceNode: Node, symbols: ASTEngine.UniversalSymbol[], interfaceName: string) {
    // Look for method signatures in interface
    for (let i = 0; i < interfaceNode.namedChildCount; i++) {
      const method = interfaceNode.namedChild(i)
      // method_spec is the ONLY interface-method node in the pinned
      // tree-sitter-go grammar (probe-verified 2026-08-28). 'method_elem'
      // was a dead literal from an older grammar — referencing it FAILED the
      // F1 grammar audit (unknown node type), so it is removed here.
      if (method?.type === "method_spec") {
        const methodName = method.childForFieldName("name")
        // GO26 (round 5): the no-name `else` branch is removed. `method_spec`
        // carries a MANDATORY `name` field in the pinned grammar, so the branch
        // could never fire — and the file's own comment below already said so,
        // describing the embedded-interface handling as living in a
        // `method_spec` else-branch that `constraint_elem` never reaches. It
        // was also the one place in this function that took a leaf from
        // arbitrary `rawText` with NO identifier-shape guard, while the live
        // `constraint_elem` branch below requires `isPlainGoIdentifier` — so
        // dead code that would have fabricated a member name if the grammar
        // ever changed. Probe: 8 adversarial interface bodies (6 `method_spec`
        // nodes seen) produced 0 nameless ones.
        // `script/m14/tmp/go-round5-verify.ts` case P1.
        if (methodName) {
          const parameters = this.extractGoMethodSpecParameters(method)
          const returnType = this.extractGoMethodSpecReturnType(method)
          symbols.push({
            name: methodName.text,
            kind: ASTEngine.SymbolKind.Method,
            range: this.nodeToRange(method),
            isAbstract: true, // Interface methods are abstract
            parameters,
            returnType,
            visibility: this.isGoExported(methodName.text) ? "public" : "private",
            ownerName: interfaceName,
            ownerKind: ASTEngine.SymbolKind.Interface,
            metadata: {
              nodeType: method.type,
              isInterfaceMethod: true,
              isExported: this.isGoExported(methodName.text),
            },
          })
        }
        continue
      }

      // Embedded interface — parsed as a constraint_elem whose single named
      // child is the type node (type_identifier for `Reader`, qualified_type
      // for `io.Closer`). The pre-fix code only handled embedded interfaces
      // in the method_spec ELSE branch (no-name), which constraint_elem never
      // reached — so embedded-interface symbols were never emitted, the
      // embedding interface's method set lost promoted methods, and a struct
      // with only Close() was (wrongly) declared to implement ReadCloser (or
      // not recognized as implementing ReadCloser when it satisfied the
      // promoted Read too). go wave deep-review 2026-08-29.
      // GO2 (go review): union/tilde constraint members (`int | string`,
      // `~int`) are NOT embedded interfaces — the old code minted Interface
      // symbols named `~int | ~string` and extends edges to the whole
      // operator text. Only plain type references embed; the rest stay
      // silent (union members as individuals is a wave of its own).
      if (method?.type === "constraint_elem") {
        const embeddedNode = method.namedChildCount > 0 ? method.namedChild(0) : undefined
        if (
          embeddedNode &&
          (embeddedNode.type === "type_identifier" || embeddedNode.type === "qualified_type")
        ) {
          const rawText = embeddedNode.text
          const leaf = rawText.lastIndexOf(".") !== -1 ? rawText.slice(rawText.lastIndexOf(".") + 1) : rawText
          if (leaf && this.isPlainGoIdentifier(leaf)) {
            symbols.push({
              name: leaf,
              kind: ASTEngine.SymbolKind.Interface,
              range: this.nodeToRange(method),
              visibility: "public",
              ownerName: interfaceName,
              ownerKind: ASTEngine.SymbolKind.Interface,
              metadata: {
                nodeType: method.type,
                isEmbeddedInterface: true,
                embeddedInterface: rawText,
              },
            })
          }
        }
      }
    }
  }

  /**
   * Extract Go variables and constants
   */
  private extractGoVariables(node: Node, symbols: ASTEngine.UniversalSymbol[]) {
    // Process var/const spec children
    for (let i = 0; i < node.namedChildCount; i++) {
      const spec = node.namedChild(i)
      if (spec?.type === "var_spec" || spec?.type === "const_spec") {
        const nameNodes: Node[] = []
        for (let j = 0; j < spec.namedChildCount; j++) {
          const c = spec.namedChild(j)
          // GO5 (go review): blank `_` is not a declaration — `var _ = f()`
          // minted a "_" Variable symbol. The grammar types it `identifier`.
          if (c && c.type === "identifier" && c.text !== "_") nameNodes.push(c)
        }
        if (nameNodes.length > 0) {
          const isConst = spec.type === "const_spec"
          // A PACKAGE-SCOPE variable whose declared type is a function is
          // CALLABLE, and its calls were dropped. `isGoPackageCallable` below
          // accepts only Function/Method kinds, so a hook/override injection
          // var — `var testChecksumHook func()` then `testChecksumHook()` —
          // resolved to nothing and published no `calls` edge, while the same
          // call to a `func` DECLARATION did. Measured ~85 files across seven
          // repos using the pattern (terraform, boundary, docker, kubernetes,
          // consul, vault, go-tools); the `uses` pass still saw the name (the
          // nil check), so the graph carried the reference but not the call.
          //
          // The test is on the GRAMMAR's own shape, never on the name:
          //   var A = func() int { ... }   -> expression_list[ func_literal ]
          //   var B func() int             -> function_type
          //   var C = someOtherFunc        -> identifier (NOT claimed here; it
          //                                   needs a symbol resolution, and a
          //                                   shape guess would claim any var
          //                                   initialized from a function-valued
          //                                   field or call result)
          // The blank name is excluded by the same rule as everywhere else.
          let isFuncTyped = false
          for (let j = 0; j < spec.namedChildCount && !isFuncTyped; j++) {
            const c = spec.namedChild(j)
            if (!c) continue
            if (c.type === "function_type") isFuncTyped = true
            else if (c.type === "expression_list") {
              for (let k = 0; k < c.namedChildCount; k++) {
                const e = c.namedChild(k)
                if (e && e.type === "func_literal") { isFuncTyped = true; break }
              }
            }
          }
          for (const nameNode of nameNodes) {
            if (!nameNode) continue
            symbols.push({
              name: nameNode.text,
              kind: isConst ? ASTEngine.SymbolKind.Constant : ASTEngine.SymbolKind.Variable,
              // The NAME's own span, not the whole `var_spec` — the same
              // #919 range rule the struct-field path applies (and the reason
              // it exists: `A, B int` names two fields at two positions, and a
              // consumer that jumps to `B` must land on `B`). The var/const
              // path kept the declaration's range, so on
              // `var alpha,\n\tbeta int` BOTH names reported `3:5` — `beta`'s
              // own position never appeared anywhere in the index.
              range: this.nodeToRange(nameNode),
              visibility: this.isGoExported(nameNode.text) ? "public" : "private",
              metadata: {
                nodeType: spec.type,
                isConst,
                isExported: this.isGoExported(nameNode.text),
                // PACKAGE-SCOPE ONLY, and only when the shape proves it: a
                // function-local `var h func()` is not a package callable and
                // must not become one. The enclosing-function test is the same
                // one the rest of this analyzer uses for scope.
                ...(isFuncTyped && !this.hasFunctionAncestor(spec) ? { isGoFuncTypedVar: true } : {}),
              },
            })
          }
        }
      }
    }
  }

  // HELPER METHODS

  /** Is this node inside a function/method/func-literal body? The scope test the
   *  rest of this analyzer uses for "package scope vs local". Used to keep the
   *  func-typed-var callable marker PACKAGE-SCOPE only: a function-local
   *  `var h func()` is not a package callable and must not become one. */
  private hasFunctionAncestor(node: Node): boolean {
    for (let q: Node | null = node.parent; q; q = q.parent) {
      if (q.type === "function_declaration" || q.type === "method_declaration" || q.type === "func_literal") return true
    }
    return false
  }

  /** GO3: file has a dot-import (`import . "fmt"`) — bare identifiers may
   *  name dot-imported package members, which no local symbol can resolve.
   *  Calls resolve leniently (documented); bare READS stay strict. */
  private hasGoDotImport(rootNode: Node): boolean {
    const stack: Node[] = [rootNode]
    while (stack.length > 0) {
      const n = stack.pop()!
      if (n.type === "import_spec") {
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (c && c.type === "dot") return true
        }
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) stack.push(c)
      }
    }
    return false
  }

  /** GO1: identifiers under a qualified_type (`pkg.Foo`) name types, never
   *  values — the composite-literal and declared-type passes own those. */
  private hasGoQualifiedAncestor(node: Node): boolean {
    let cur: Node | null = node.parent
    while (cur) {
      if (cur.type === "qualified_type") return true
      if (
        cur.type === "call_expression" || cur.type === "field_declaration" ||
        cur.type === "function_declaration" || cur.type === "method_declaration" ||
        cur.type === "block" || cur.type === "composite_literal" ||
        cur.type === "var_spec" || cur.type === "const_spec" ||
        cur.type === "short_var_declaration" || cur.type === "assignment_statement"
      ) return false
      cur = cur.parent
    }
    return false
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

  /**
   * Is a Go identifier EXPORTED?
   *
   * Go's spec: "An identifier is exported if the first character of the
   * identifier's name is a Unicode upper case letter" — the rule is
   * `unicode.IsUpper`, NOT an ASCII range. The old test here was
   * `name[0] >= "A" && name[0] <= "Z"`, so every legal Go identifier with a
   * non-ASCII head (`Ünï`, `Ö`, `Ñ`) was published `visibility: "private"`,
   * which fails the PHASE-5 export predicate below and removed it from the
   * public-API list the product serves. Go identifiers may use any Unicode
   * letter (spec, Identifiers), so this was a real hole in the export
   * surface, not a cosmetic classification.
   *
   * The implementation is a no-regex upper-case test on the FIRST CODE POINT
   * using the JS runtime's own Unicode case mappings (the same ICU tables the
   * grammar's identifier rule is written against):
   *
   *     c is an UPPER CASE letter  <=>  toUpperCase(c) === c  AND  toLowerCase(c) !== c
   *
   * which is exactly `unicode.IsUpper`'s definition — Go's own spec words the
   * category test as "the uppercase version of the letter is different from
   * its lowercase version". Spot-checked against the categories that matter:
   * `A` upper, `a` not, `Ü` upper, `ü` not, `ß` not (Go: Ll, not Lu), CJK
   * `U+4E2D` not (Lo, not Lu), titlecase `ǅ` not (Lt, not Lu). The only residual is
   * a code point the runtime's tables do not know, which is then not-upper —
   * the conservative direction (a symbol stays private rather than being
   * published as public API on a guess).
   */
  private isGoExported(name: string): boolean {
    if (!name) return false
    const c = String.fromCodePoint(name.codePointAt(0) as number)
    if (c.length === 0) return false
    // An unpaired surrogate is not a letter in any Unicode version.
    if (c === "\uFFFD" && name.charCodeAt(0) >= 0xd800 && name.charCodeAt(0) <= 0xdfff) return false
    const upper = c.toUpperCase()
    if (upper !== c) return false
    return c.toLowerCase() !== c
  }

  private extractGoApiContractPathFromComments(node: Node): string | undefined {
    let prevNode = node.previousNamedSibling
    // Gather all preceding comments
    const comments: string[] = []
    while (prevNode && prevNode.type === "comment") {
      comments.unshift(prevNode.text)
      prevNode = prevNode.previousNamedSibling
    }

    for (const comment of comments) {
      // Swaggo annotation: @Router /path/to/endpoint [method] — pure string
      // scan (case-insensitive marker, whitespace-tolerant), no regex.
      const router = this.parseRouterAnnotation(comment)
      if (router) return router
    }
    return undefined
  }

  private extractGoReceiver(methodNode: Node): { name: string; typeName: string; isPointer: boolean } | undefined {
    // Method receiver is the first parameter_list in method_declaration
    let receiverList: Node | null = null

    // Find the receiver parameter list (should be first parameter_list)
    for (let i = 0; i < methodNode.namedChildCount; i++) {
      const child = methodNode.namedChild(i)
      if (child?.type === "parameter_list") {
        receiverList = child
        break
      }
    }

    if (!receiverList) return undefined

    const receiverParam = receiverList.namedChild(0)
    if (!receiverParam || receiverParam.type !== "parameter_declaration") return undefined

    const receiverName = receiverParam.childForFieldName("name")
    const receiverType = receiverParam.childForFieldName("type")

    if (!receiverType) return undefined

    const typeName = receiverType.text
    const isPointer = typeName.startsWith("*")
    let actualTypeName = isPointer ? typeName.substring(1) : typeName
    // Generic receivers (`func (m MapLattice[Key, Elem, L]) Ident() ...`)
    // carry their type ARGUMENTS — strip them so the method owner resolves to
    // the declared type name (`MapLattice`), or the receiverType never matches
    // the type_spec name and generic types can never be interface-checked
    // (M37 #604: go-tools MapLattice methods were orphaned). The oracle's
    // deriveGoImplements strips `<.*$` the same way.
    const lt = actualTypeName.indexOf("[")
    if (lt > 0) actualTypeName = actualTypeName.slice(0, lt)

    return {
      name: receiverName?.text || "",
      typeName: actualTypeName,
      isPointer,
    }
  }

  private extractGoParameters(node: Node): ASTEngine.Parameter[] {
    const parameters: ASTEngine.Parameter[] = []

    // Find parameter_list (skip receiver for methods)
    let paramLists = []
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child?.type === "parameter_list") {
        paramLists.push(child)
      }
    }

    // For methods, skip first parameter_list (receiver)
    const targetParamList = node.type === "method_declaration" ? paramLists[1] : paramLists[0]
    if (!targetParamList) return parameters

    for (let i = 0; i < targetParamList.namedChildCount; i++) {
      const param = targetParamList.namedChild(i)
      if (param?.type === "parameter_declaration" || param?.type === "variadic_parameter_declaration") {
        // GO20 (#914): a variadic parameter keeps its variadic-ness in the
        // payload (`args ...T`) — `type` stays the ELEMENT type (the pinned
        // payload contract), and `isVariadic` carries the marker so the
        // signature compare can render `...T`. Without it `Logf(format
        // string, args ...any)` compared EQUAL to `Logf(format string, args
        // []any)` — a duck-typing check Go would refuse.
        const isVariadic = param.type === "variadic_parameter_declaration"
        const nameNodes: Node[] = []
        for (let j = 0; j < param.namedChildCount; j++) {
          const c = param.namedChild(j)
          if (c && c.type === "identifier") nameNodes.push(c)
        }
        const typeNode = param.childForFieldName("type")

        if (nameNodes.length > 0) {
          for (const nameNode of nameNodes) {
            if (!nameNode) continue
            parameters.push({
              name: nameNode.text,
              type: typeNode?.text,
              isOptional: false, // Go doesn't have optional parameters
              ...(isVariadic ? { isVariadic: true } : {}),
            })
          }
        } else if (typeNode) {
          parameters.push({
            name: `arg${parameters.length}`,
            type: typeNode?.text,
            isOptional: false, // Go doesn't have optional parameters
            ...(isVariadic ? { isVariadic: true } : {}),
          })
        }
      }
    }

    return parameters
  }

  private extractGoReturnType(node: Node): string | undefined {
    const resultNode = node.childForFieldName("result")
    if (resultNode) {
      // Named-result parameter_list (`(result any, err error)`) must reduce
      // to its TYPES, or an interface method that names its results
      // (`Handle(...) (result any, err error)`) can never textually match an
      // implementation that does not (`Handle(...) (any, error)`) — silently
      // dropping real implements edges (M37 #604 go-tools: defaultHandler,
      // jsonrpc2 Handler/Preempter). Canonical form: `T` for a single
      // result, `(T1, T2)` for several.
      if (resultNode.type === "parameter_list") {
        const types: string[] = []
        for (let i = 0; i < resultNode.namedChildCount; i++) {
          const p = resultNode.namedChild(i)
          if (!p || p.type !== "parameter_declaration") continue
          const t = p.childForFieldName("type")
          if (!t) continue
          // `a, b int` is ONE declaration naming TWO results of type int.
          let names = 0
          for (let j = 0; j < p.namedChildCount; j++) {
            const c = p.namedChild(j)
            if (c && c.type === "identifier") names++
          }
          for (let k = 0; k < Math.max(1, names); k++) types.push(t.text)
        }
        if (types.length === 1) return types[0]
        if (types.length > 1) return `(${types.join(", ")})`
        return resultNode.text
      }
      return resultNode.text
    }

    // Fallback: look for common return type nodes. NOTE: parameter_list is
    // deliberately NOT in this list. In tree-sitter-go the named result list
    // (func f() (int, error)) is the `result` FIELD, handled above; bare
    // parameter_list children are the RECEIVER (methods) and the PARAMETERS.
    // Scanning for parameter_list here made `func (v *S) HelpPrompt() {}`
    // return "(v *S)" (the receiver!) and made method_spec/method
    // `Diagnostics(diags X)` return the parameters as a fake return type.
    // Those corrupt signatures silently broke interface implements
    // detection (terraform views.Plan -> PlanHuman/PlanJSON, go wave
    // deep-review 2026-08-29: analyzer emitted 0 implements edges where
    // duck typing clearly holds).
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (
        child &&
        inArray(
          [
            "type_identifier",
            "qualified_type",
            "pointer_type",
            "slice_type",
            "array_type",
            "map_type",
            "channel_type",
            "function_type",
          ],
          child.type,
        )
      ) {
        return child.text
      }
    }
    return undefined
  }

  /**
   * the 1-based line of a syntax node, or `undefined` when the
   * node is absent. Never 0 — a site that cannot be named is OMITTED from the
   * edge (the #820 rule), so a reader can tell "no line" from "line 1".
   */
  private nodeLine(node: Node | null | undefined): number | undefined {
    if (!node || !node.startPosition || typeof node.startPosition.row !== "number") return undefined
    return node.startPosition.row + 1
  }

  /**
   * the node that NAMES a call. A `selector_expression` starts at
   * its RECEIVER, and a receiver-continued chain is valid Go — `.` does not
   * insert a semicolon, so `builder.` + newline + `Reset()` parses — which makes
   * the selector's own start the wrong site exactly as the c lane measured on a
   * newline-continued function-pointer call. The `field` child is the leaf the
   * edge's target is built from, so it is the leaf that carries the line.
   */
  private goCalleeNameNode(funcNode: Node | null | undefined): Node | undefined {
    if (!funcNode) return undefined
    if (funcNode.type === "selector_expression") {
      return funcNode.childForFieldName("field") ?? funcNode
    }
    return funcNode
  }

  /**
   * the callee leaf of a STATEMENT-level call — `defer`/`go`
   * statements. The statement starts at its keyword (and `defer` does not insert
   * a semicolon, so `defer` + newline + `cleanup()` is valid Go), so the keyword
   * is not where the target is named.
   */
  private goStatementCalleeNode(node: Node): Node | undefined {
    const callExpr = this.findChildByType(node, "call_expression")
    return callExpr ? this.goCalleeNameNode(callExpr.childForFieldName("function")) : undefined
  }

  private findGoFunctionCalls(functionNode: Node): string[] {
    const calls: string[] = []
    const sites = new Map<string, Node>()
    const seen = new Set<string>()

    const bodyNode = functionNode.childForFieldName("body")
    if (bodyNode) {
      const stack = [bodyNode]
      while (stack.length > 0) {
        const node = stack.pop()!
        // GO-GAP-1, the ANALYZER half. A newer tree-sitter-go types a generic
        // function CALL as `type_conversion_expression` over a `generic_type`
        // rather than a `call_expression` with a separate `type_arguments`
        // child, because Go's grammar cannot tell a conversion from a generic
        // instantiation without knowing whether the name denotes a type or a
        // function. Measured on `identity[int](x)`:
        //
        //   PINNED grammar   call_expression > identifier "identity" + type_arguments
        //   NEWER grammar    type_conversion_expression > type: generic_type "identity[int]"
        //
        // The PINNED shape reaches `buildGoCallExpression` through the
        // `function` field and publishes `calls -> identity`; the NEWER shape
        // matched nothing and the call DISAPPEARED (2 fixtures, 140 corpus
        // calls). This branch restores it, and it is safe by CONSTRUCTION, not
        // by inspection: the resolved name is pushed into `qualified_calls` and
        // `resolveGoFunctionCall` only emits a row when `isGoPackageCallable`
        // accepts the symbol, so a genuine conversion to a generic TYPE
        // (`Vec[int](x)`, `Vec` being a struct) still publishes no `calls` row.
        // The type/conversion decision stays semantic, where Go puts it.
        if (node.type === "type_conversion_expression") {
          const ty = node.childForFieldName("type")
          if (ty && ty.type === "generic_type") {
            const callExpression = this.buildGoCallExpression(ty)
            if (callExpression && !this.isGoBuiltin(callExpression) && !seen.has(callExpression)) {
              seen.add(callExpression)
              calls.push(callExpression)
              const base = ty.childForFieldName("type")
              sites.set(callExpression, base ?? ty)
            }
          }
          for (let i = node.namedChildCount - 1; i >= 0; i--) {
            const child = node.namedChild(i)
            if (child) stack.push(child)
          }
          continue
        }
        if (node.type === "call_expression") {
          const funcNode = node.childForFieldName("function")
          if (funcNode) {
            const callExpression = this.buildGoCallExpression(funcNode)
            // Dedupe per symbol (M37 #604 wave-3, GOD9): the #383 rust lesson
            // — qualified_calls is a UNIQUE set of callee paths per function;
            // the pre-fix list pushed one row per CALL SITE, so a function
            // calling fmt.Println at 5 sites carried 5 identical entries
            // (29,463 excess rows across go-tools+terraform, 4,719 symbols).
            if (callExpression && !this.isGoBuiltin(callExpression) && !seen.has(callExpression)) {
              seen.add(callExpression)
              calls.push(callExpression)
              // The callee's LEAF is the naming node the edge's line comes
              // from, not the selector (which starts at its receiver). The
              // first site wins, exactly like the dedup above keeps the first
              // occurrence.
              sites.set(callExpression, this.goCalleeNameNode(funcNode) ?? funcNode)
            }
          }
        }
        for (let i = node.namedChildCount - 1; i >= 0; i--) {
          const child = node.namedChild(i)
          if (child) stack.push(child)
        }
      }
    }

    this.goCallSites.set(functionNode.startIndex, sites)
    this.goBoundNames.set(functionNode.startIndex, this.collectGoBoundNames(functionNode))
    return calls
  }

  private buildGoCallExpression(funcNode: Node): string | undefined {
    // Non-nameable callees (inline func-literals func(){...}(), parenthesized
    // empty, generics) have no static callable name — skip them. Pre-fix the
    // default branch returned the WHOLE func-literal text, polluting
    // qualified_calls with garbage that resolveGoFunctionCall then emitted
    // as fabricated calls targets (Go wave 2026-08-28, same class as Rust's
    // `(self.0)` — the differential found `depth--\n\t}`, closure bodies etc.
    // as `calls` targets). Identifier and selector callees keep leaf targets.
    switch (funcNode.type) {
      case "identifier":
        return funcNode.text

      case "selector_expression":
        return this.buildGoSelectorExpression(funcNode)

      // GO-GAP-1 (analyzer half): `generic_type` is the callee shape a NEWER
      // grammar gives a generic function call — `identity[int]` — where the
      // PINNED grammar puts the base name in the `function` field and the
      // arguments in a sibling `type_arguments` node. The base is the `type`
      // FIELD of the `generic_type` (`grammar.js`: `field('type',
      // choice($._type_identifier, $.qualified_type, $.negated_type))`), and a
      // QUALIFIED base (`pkg.identity[int]`) keeps its dotted spelling so
      // `resolveGoFunctionCall` can take the leaf exactly as it does for a
      // selector callee. A `negated_type` (`~T`) is a constraint and names no
      // callable, so it is not read here.
      case "generic_type": {
        const base = funcNode.childForFieldName("type")
        if (!base) return undefined
        if (base.type === "qualified_type" || base.type === "type_identifier") return base.text
        return undefined
      }

      default:
        return undefined
    }
  }

  private buildGoSelectorExpression(node: Node): string {
    const object = node.childForFieldName("operand")
    const field = node.childForFieldName("field")

    if (!object || !field) return node.text

    const objectText = object.type === "selector_expression" ? this.buildGoSelectorExpression(object) : object.text

    return `${objectText}.${field.text}`
  }

  private isGoBuiltin(call: string): boolean {
    const builtins = [
      "make",
      "new",
      "len",
      "cap",
      "append",
      "copy",
      "delete",
      "panic",
      "recover",
      "print",
      "println",
      "close",
    ]
    // GO13 (second review): match the CALLEE LEAF, never the receiver. The
    // old first-segment test dropped every qualified call on a
    // builtin-named package (`copy.DeepCopyValue(x)` from
    // terraform/internal/copy never emitted — lane MISSING), while the
    // oracle filters by resolved leaf. Leaf semantics keeps every other
    // call site identical (they already pass leaves or pop() explicitly)
    // and preserves the deliberate `v.len()` method/builtin rule.
    const segs = call.split(".")
    return inArray(builtins, segs[segs.length - 1])
  }

  /**
   * Resolve a goroutine/defer call target through the SAME bare-call symbol
   * contract as analyzeGoFunctionCalls: package-qualified (has a dot) emits
   * the leaf unconditionally; bare names emit only if they name an in-file
   * declared function/method symbol. This drops closure-variable callees
   * (`go done()`, `defer release()` where done/release are var-assigned
   * funcs, NOT declared symbols) so goroutine/defer edges stay consistent
   * with the analyzer's own call resolution and with the differential
   * oracle — which derives only declared-function + qualified leaves.
   * GO3: with a dot-import in the file, bare names may be dot-imported
   * members — resolve leniently (besides builtins, filtered by callers).
   */
  /**
   * Is this symbol a name a BARE call expression in this file could resolve to?
   *
   * A Go `method_spec` is published as `kind: Method` (it is a method
   * declaration, in an interface body), and both the bare-call resolver and the
   * package-scope-call predicate accepted it. So a name that exists in the file
   * ONLY as an interface method — `type I interface{ Handle(x int) error }`
   * with no `func Handle` anywhere — resolved as a package-scope callable and
   * the analyzer emitted `calls global -> Handle`.
   *
   * That edge is a FABRICATION, and the differential called it one
   * (`UNEXPLAINED`): the F5 oracle's `declaredFns` is built from
   * `function_declaration` + `method_declaration` only, because those are the
   * only two forms a bare callee can name in Go. A `method_spec` is not in
   * scope as a package identifier at all — `Handle(1)` in that file does not
   * compile. The two sides disagreed, which is the C5 asymmetry class (the
   * mirror-image defect the lane hit in round 4), and the corpora could not
   * see it: a file that declares an interface method and calls that name bare
   * is not a shape either pinned corpus happens to contain.
   *
   * The rule is one predicate, applied at all three call-resolution sites, so
   * the resolver and the two go/defer handlers cannot drift apart again.
   */
  private isGoPackageCallable(s: ASTEngine.UniversalSymbol): boolean {
    // A package-scope VARIABLE whose declared type is a function is callable —
    // `var testChecksumHook func()` then `testChecksumHook()`. The marker is set
    // in extractGoVariables ONLY when the grammar proves the func type (a
    // `function_type` child, or a `func_literal` initializer) AND the spec is at
    // package scope, so this is not a name-based guess and cannot claim a var
    // initialized from a call result or a struct field.
    if (s.kind === ASTEngine.SymbolKind.Variable && s.metadata?.isGoFuncTypedVar === true) return true
    if (s.kind !== ASTEngine.SymbolKind.Function && s.kind !== ASTEngine.SymbolKind.Method) return false
    if (s.metadata?.isInterfaceMethod) return false
    return true
  }

  private isGoResolvableCallTarget(target: string | undefined, symbols: ASTEngine.UniversalSymbol[], dotImported = false): boolean {
    if (!target) return false
    if (target.indexOf(".") !== -1) return true // qualified -> leaf kept
    if (dotImported) return true
    return someSymbol(symbols, (s) => this.isGoPackageCallable(s) && s.name === target)
  }

  /**
   * Resolve the callable LEAF name of a callee node, for goroutine/defer/
   * channel handlers. Anonymous func-literal callees (`go func(){...}()`,
   * `defer func(){...}()`) and non-named callees have NO static name and
   * must be skipped — the pre-fix handlers returned the whole func-literal
   * text / "anonymous_closure", fabricating garbage calls targets (found
   * #261-family Go wave 2026-08-28, same class as Rust's `(self.0)` fix).
   * Selector callees (`s.start`) resolve to the field LEAF (family contract).
   */
  private resolveGoCallLeaf(funcNode: Node | null | undefined): string | undefined {
    if (!funcNode) return undefined
    if (funcNode.type === "identifier") return funcNode.text
    if (funcNode.type === "selector_expression") {
      const field = funcNode.childForFieldName("field")
      return field?.text
    }
    // GO-GAP-1 (analyzer half): a NEWER grammar puts a generic callee in a
    // `generic_type` whose `type` FIELD is the base name. Read the LEAF, the
    // same contract this function applies to a selector callee — `pkg.Fn[int]`
    // names the leaf `Fn` and keeps the qualified spelling in metadata.
    if (funcNode.type === "generic_type") {
      const base = funcNode.childForFieldName("type")
      if (!base) return undefined
      if (base.type === "qualified_type") {
        const dot = base.text.lastIndexOf(".")
        return dot > 0 ? base.text.slice(dot + 1) : base.text
      }
      if (base.type === "type_identifier") return base.text
      return undefined
    }
    // func_literal / parenthesized / index / generic callees: no static name.
    return undefined
  }

  // Framework detection
  private detectGoFrameworks(
    imports: ASTEngine.ImportInfo[],
  ): { name: string; confidence: number; patterns: string[] }[] {
    const frameworks: { name: string; confidence: number; patterns: string[] }[] = []
    const modules = mapSymbols(imports, (imp) => imp.module || "")

    // Deterministic module-path detection, NO code string-matching: every rule
    // is an import-path test, never a scan of the file's text. One table, read
    // by both framework readers (see GO_FRAMEWORK_RULES).
    forEachSymbol(GO_FRAMEWORK_RULES, (rule) => {
      if (!rule.listed) return
      if (!someSymbol(modules, (m) => rule.matches(m))) return
      frameworks.push({ name: rule.name, confidence: rule.confidence, patterns: [rule.name] })
    })

    return frameworks
  }

  private detectGoPatterns(rootNode: Node, symbols: ASTEngine.UniversalSymbol[]): string[] {
    const patterns: string[] = []

    const stack = [rootNode]
    while (stack.length > 0) {
      const node = stack.pop()!

      switch (node.type) {
        case "go_statement":
          if (!inArray(patterns, "goroutines")) patterns.push("goroutines")
          break
        case "defer_statement":
          if (!inArray(patterns, "defer")) patterns.push("defer")
          break
        case "send_statement":
        case "receive_statement":
        case "communication_case":
        case "channel_type":
          if (!inArray(patterns, "channels")) patterns.push("channels")
          break
        case "interface_type":
          if (node.namedChildCount === 0) {
            if (!inArray(patterns, "empty_interface")) patterns.push("empty_interface")
          }
          break
        case "if_statement":
          // Check for standard Go error handling: if err != null
          const condition = node.childForFieldName("condition")
          if (condition && stringIncludes(condition.text, "err") && stringIncludes(condition.text, "!=")) {
            if (!inArray(patterns, "error_handling")) patterns.push("error_handling")
          }
          break
      }

      for (let i = node.namedChildCount - 1; i >= 0; i--) {
        const child = node.namedChild(i)
        if (child) stack.push(child)
      }
    }

    // The pre-fix guards tested `!inArray(patterns, "$1")` — a template
    // leftover literal that never matched, making the dedupe dead code. The
    // pushes were safe only because detectGoPatterns runs once per file; the
    // guards now test the actual pattern name (M37 #604 hygiene).
    if (someSymbol(symbols, (s) => s.metadata?.isInterface)) if (!inArray(patterns, "interfaces")) patterns.push("interfaces")
    if (someSymbol(symbols, (s) => s.metadata?.isStruct)) if (!inArray(patterns, "structs")) patterns.push("structs")


    return patterns
  }

  /**
   * Go Relationship Analysis
   * Analyzes Go-specific relationships: struct embedding, interface implementation, method receivers, package dependencies
   */
  private analyzeGoRelationships(
    rootNode: Node,
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
    _ctx: GoContext,
    stdlibQualifiers: Map<string, string> = new Map(),
  ) {
    // 1. Analyze struct embedding relationships (extends only)
    this.analyzeGoStructEmbedding(rootNode, relationships)

    // 1b. Method SHADOWING of a promoted method (`overrides`). Runs after the
    // embedding pass because it reads the `extends` edges that pass wrote, and
    // before the interface pass because that pass's promotion dedupe already
    // computes the same shadow relation — the edge was known and discarded.
    this.analyzeGoMethodPromotionShadowing(relationships, symbols)

    // 2. Analyze interface implementation relationships
    this.analyzeGoInterfaceImplementation(rootNode, relationships, symbols)

    // 3. Analyze function call relationships (leaf targets, incl. stdlib)
    this.analyzeGoFunctionCalls(rootNode, relationships, symbols, stdlibQualifiers)

    // 3.5. Package-scope call expressions (var/const initializers, e.g.
    // `var _ = intVar(123)`, `var r = regexp.MustCompile(...)`). These are
    // real calls at package level that findGoFunctionCalls (body-only) never
    // captures — a genuine analyzer gap (Go wave 2026-08-28: newexpr.go,
    // session.go NewString, semtok.go MustCompile all leaked as MISSING).
    this.analyzeGoPackageScopeCalls(rootNode, relationships, symbols, stdlibQualifiers)

    // 3.6. Composite-literal construction (`Foo{...}`, `&Foo{...}`,
    // `pkg.Foo{...}`) — Go's primary construction syntax, which emits NO
    // instantiates today (M37 #604: 65,843 composite literals across
    // go-tools+terraform with zero construction edges; rust emits
    // instantiates for `Foo { ... }` struct literals, csharp for `new Foo()`
    // — family parity). Source = containing fn/method ("global" at package
    // scope), target = the literal's type leaf. Slice/map/array literals and
    // elided element types (no type child) are skipped.
    this.analyzeGoCompositeLiteralConstruction(rootNode, relationships, symbols, stdlibQualifiers)

    // 4. Analyze Go-specific patterns (channels, goroutines, defer)
    this.analyzeGoSpecificPatterns(rootNode, relationships, symbols)

    // 5. Analyze selector expression Uses (field access)
    this.analyzeGoSelectorUses(rootNode, relationships, symbols, stdlibQualifiers, this.goOwnPackageName(rootNode))

    // 5.5. Bare-identifier value reads (GO1). The analyzer previously
    // emitted NO bare-identifier edges at all (`return G` produced zero
    // relationships) while call args, index/key operands, range values and
    // return operands all read file-visible values. C-family discipline
    // with lexical scope stack (params/receiver/locals bind, shadowing
    // suppresses) and resolvability required (package-scope vars/consts/
    // funcs only — dot-imported names stay silent, recorded limitation).
    this.analyzeGoBareIdentifierUses(rootNode, relationships, symbols)

    // 5.6. Type arguments of the BUILTINS `new` and `make`.
    //
    // `new(T)` and `make(T, ...)` name a TYPE in EXPRESSION position. Every other
    // type-use surface (declarations, parameters, results, composite literals,
    // conversions) was covered; this one was not, so the type was invisible to the
    // graph. Found by the ORACLE DIFFERENTIAL, not by any internal invariant — the
    // lane's own coverage checks were all green while the edge was missing, which is
    // exactly why an independent oracle has to exist.
    //
    // MINIMAL REPRODUCTION (this is the whole bug):
    //
    //     type Thing struct{ N int }
    //     type MSet map[string]int
    //     func build() { p := new(Thing); m := make(MSet); _ = p; _ = m }
    //
    // emitted `Thing contains -> N`, `nm exports -> Thing`, `nm exports -> MSet` and
    // NOTHING for the two uses. MEASURED on go-tools + terraform (3,422 files): 636
    // `new`/`make` call sites, of which 180 pass a type declared in the SAME FILE —
    // 180 uses the graph did not record.
    this.analyzeGoBuiltinTypeArguments(rootNode, relationships)

    // 5.7. Type ARGUMENTS of an explicit instantiation in expression position.
    //
    // `is[*Named](t)` is a generic function CALL, and the lane already publishes the call
    // (`calls -> is`). What it did not publish is that the call also USES the type `Named`:
    // the type argument lives under `type_arguments` inside a `generic_type`, and no pass read
    // it, so the type was invisible to the graph. Found by the oracle differential on
    // `go/analysis/passes/modernize/maps.go:278` — the oracle expected `references -> Named`
    // and the analyzer emitted nothing.
    //
    // This is the EXPRESSION-position counterpart of the declaration pass, which already reads
    // a generic TYPE's arguments in type position. The distinction the grammar forces: in
    // `var x Box[int]` the `Box[int]` is a type node and the declaration pass owns it, while in
    // `f[int](x)` / `Box[int]{...}` the instantiation sits in an expression and nothing else
    // reads it.
    this.analyzeGoTypeArgumentUses(rootNode, relationships)

    // 6. OwnerName contains pass (Rust M12.18 contract): every symbol with an
    // owner gets ONE `contains owner -> member` edge — covers struct fields,
    // interface methods, and methods uniformly. Replaces the old
    // receiver-only contains and the package-export contains noise.
    for (const s of symbols) {
      const owner = s.ownerName
      if (owner && owner !== s.name) {
        // THE CONSTRUCT LABEL. `contains` was the second of the lane's two types publishing
        // a BARE `metadata: {}` — no construct, no reason, nothing a consumer could group
        // by (measured: 31,665 edges, and with `imports` the whole 55,012-edge, 15.1% gap in
        // the "every edge names its construct" dimension). This pass is the ONE place that
        // knows which KIND of membership it is emitting — it iterates the members — so the
        // label is read off the member rather than guessed: a `property` is a struct field,
        // a `method` owned by an interface is an interface method, a `method` owned by
        // anything else is a method on its receiver type. Three constructs, one per Go
        // ownership relation, which is the whole point of labelling them.
        const membership =
          s.kind === ASTEngine.SymbolKind.Property ? "go_struct_field"
            : s.kind === ASTEngine.SymbolKind.Method
              ? (s.ownerKind === ASTEngine.SymbolKind.Interface ? "go_interface_method" : "go_method_on_receiver")
              : "go_owner_membership"
        relationships.push({
          source: owner,
          target: s.name,
          type: ASTEngine.RelationshipType.Contains,
          confidence: 1.0,
          // the member's own declaration line (its name node, so
          // a wrapped declaration reports where the name is written).
          ...(s.range?.startLine ? { line_number: s.range.startLine } : {}),
          // `receiverOwnerScope` rides along ONLY on method members: it is the GO-GAP-3
          // disambiguator stamped in PHASE 1, and it tells a consumer whether this ownership
          // edge rests on a type declared in this file or on a receiver whose owner cannot be
          // verified from here. Fields need no such label — a field's owner is the named struct
          // or interface its declaration sits in, read directly off the tree.
          metadata: {
            relationshipType: membership,
            ...(typeof s.metadata?.receiverOwnerScope === "string"
              ? { receiverOwnerScope: s.metadata.receiverOwnerScope }
              : {}),
          },
        })
      }
    }
  }

  /**
   * Go method promotion SHADOWING — the `overrides` relationship.
   *
   * WHY THIS IS AN OVERRIDE AND NOT AN INVENTED EDGE. Go has no `override`
   * keyword, but it has the SEMANTIC: a method declared on the outer type at
   * depth 0 replaces the promoted method of the same name at depth 1 for every
   * selector `x.M` (Go spec, selectors: the shallowest depth wins). The family
   * already models this half — the embedding itself is a `mixes_in` edge
   * (`go_struct_embedding`: the STRUCT half; the interface half is `extends`).
   * What was missing is the second half: the analyzer
   * COMPUTED the shadowing inside `collectGoPromotedMethods` and THREW IT AWAY,
   * dropping the promoted method from the method set without recording that it
   * had been displaced. So the relationship was derivable from this file's own
   * evidence, was never emitted, and the differential could not charge for it —
   * the exact shape `overrides` was omitted for in bash.
   *
   * MEASURED, not ruled — `script/m14/go-ontology-census.ts` probe B2/B3 on
   * go-stdlib + cobra. See docs/analyzers/go.md for the counts.
   *
   * ENDPOINT SPELLING follows the family: a method has no package-scope name of
   * its own, so the SHADOWING end is `Receiver.Method` (perl, objc, python,
   * kotlin, dart, swift, php, cpp all publish `overrides|.` as a recorded
   * separator triple in validation/m60/target-spelling-register.json).
   *
   * THE TARGET IS THE MEMBER NAME ALONE (name-surface round, #924). A
   * relationship target is a NAME the lane publishes, and `Embedder.Method` is a
   * selector chain — Go has no qualified declaration names. So the promoted
   * method publishes as its bare name, with `metadata.embedder` and
   * `metadata.targetQualified` preserving the pair `Embedder.Method` that names
   * WHICH declaration was displaced. The source keeps its qualified spelling
   * because a Go method has no package-scope name of its own (the endpoint
   * ambiguity the fixtures pin); only the target was ever source text on a
   * name-bearing surface, and this is the rule that built it, fixed at the
   * source rather than filtered afterwards.
   *
   * THE NAME RULE IS GO's, not the family's: the match is on the method NAME
   * alone. A signature-compatible shadow is the only shape other languages
   * accept, but Go permits `T.M` and `E.M` to have different signatures, and
   * `x.M` selects T's either way — so name-only is the fact, and a
   * signature-matching subset would under-report it. `sameSignature` records
   * which of the two it is, so a consumer can tell a substitutable shadow from a
   * hiding one without re-deriving the signature.
   *
   * CONFIDENCE 0.95, BELOW 1.0 AND NOT 1.0, with a reason code per the M14
   * contract : the two declarations are read from this file, but the outer
   * type's promoted set is resolved against the embedding closure as THIS FILE
   * declares it. A method promoted from another file of the same package is not
   * in the closure, so this edge's absence is not evidence of absence — see the
   * lane's declared limitations.
   */
  private analyzeGoMethodPromotionShadowing(
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
  ): void {
    // source -> embedded leaves, read from the `extends` edges the embedding pass
    // just wrote. `Object.create(null)`, NOT `{}`: the key is a Go TYPE NAME and
    // Go identifiers may be any Unicode letter — which includes `constructor`,
    // `toString` and every other Object.prototype member, so a plain literal
    // hands a type named `constructor` its own inherited members here too. The
    // interface pass reached the identical hazard and defends it the same way.
    const embeddedOf: Record<string, string[]> = Object.create(null)
    for (const r of relationships) {
      // THE CONSTRUCT ID IS METADATA, NOT THE STORED TYPE. This pass reads the
      // STRUCT embedding rows; after the contract relabel those are `mixes_in`
      // (the interface half is `extends` and is not this pass's input). The
      // accept-both test is deliberate: a reader keyed on the stored type alone
      // is exactly the intra-analyzer consumer a relabel breaks SILENTLY (the
      // dart lane's lesson), so the metadata identifies the construct and the
      // type only has to be one of the two labels this construct has ever had.
      {
        const rt = String(r.type || r.relationshipType || "")
        const constructId = (r.metadata as any)?.relationshipType
        if (
          constructId !== "go_struct_embedding" ||
          (rt !== ASTEngine.RelationshipType.MixesIn && rt !== ASTEngine.RelationshipType.Extends)
        ) {
          continue
        }
      }
      const src = String(r.source ?? r.from ?? "")
      const tgt = String(r.target ?? r.to ?? r.toSymbol ?? "")
      if (!src || !tgt) continue
      // A QUALIFIED embed names a type in ANOTHER PACKAGE, and this pass cannot
      // see that package's method set. Following it by leaf is not a small
      // imprecision, it invents edges: `src/archive/zip/writer.go` declares
      // `type nopCloser struct{ io.Writer }` AND `type Writer struct{...}` with
      // its own `Close()`, so the leaf-keyed walk read the stdlib embed as the
      // local type and published `overrides nopCloser.Close -> Writer.Close` —
      // a fact about `zip.Writer` that is not true of `nopCloser`, whose
      // promoted set comes from `io.Writer`, an interface with no `Close` at
      // all. The `extends` edge keeps the raw spelling in
      // `metadata.embeddedStruct`, so the distinction is available here.
      const raw = String((r.metadata as any)?.embeddedStruct ?? tgt)
      if (raw.includes(".")) continue
      if (!embeddedOf[src]) embeddedOf[src] = []
      if (!embeddedOf[src].includes(tgt)) embeddedOf[src].push(tgt)
    }
    if (Object.keys(embeddedOf).length === 0) return

    const methods = filterSymbols(symbols, (s) => s.kind === ASTEngine.SymbolKind.Method)
    // receiver -> its own methods, indexed ONCE. The first version re-scanned the
    // whole method list for every embedded type of every method, which is
    // O(methods^2 x embeds) on a single file — `src/go/types` and
    // `cmd/compile/internal/types2` carry hundreds of methods each — and the
    // pass had no measured budget to hide behind. Same answers, one pass.
    // `Object.create(null)`: the key is a Go TYPE NAME (see above).
    const byReceiver: Record<string, ASTEngine.UniversalSymbol[]> = Object.create(null)
    for (const m of methods) {
      const r = m.metadata?.receiverType || m.metadata?.receiver?.typeName
      if (typeof r !== "string" || !r) continue
      if (!byReceiver[r]) byReceiver[r] = []
      byReceiver[r].push(m)
    }
    if (Object.keys(byReceiver).length === 0) return
    /** Every (outerType, embedderType, methodName) shadowing this file proves,
     *  with the shallowest depth each was reached at (Go's selector rule). */
    const depths = new Map<string, number>()
    for (const m of methods) {
      const outer = m.metadata?.receiverType || m.metadata?.receiver?.typeName
      if (typeof outer !== "string" || !outer) continue
      // Normalised on BOTH sides, and by the SAME normaliser the `implements`
      // pass compares with. A raw string compare would call `M(a int)` and
      // `M( a int )` different methods, and `sameSignature` is a published field:
      // a consumer must not have to re-derive whitespace and variadic spacing to
      // read it.
      const ownSig = this.normalizeGoSignature(this.buildGoMethodSignature(m))
      /** `Embedder.Method` pairs promoted onto `outer`, each with the depth it was
       *  found at, path-marked rather than globally visited (a diamond embedding
       *  must reach the second path). */
      const promoted = (
        tname: string,
        depth: number,
        visiting: Set<string>,
      ): { m: ASTEngine.UniversalSymbol; depth: number }[] => {
        const out: { m: ASTEngine.UniversalSymbol; depth: number }[] = []
        if (depth > 4 || visiting.has(tname)) return out
        visiting.add(tname)
        for (const et of embeddedOf[tname] ?? []) {
          for (const em of byReceiver[et] ?? []) out.push({ m: em, depth: depth + 1 })
          for (const em of promoted(et, depth + 1, visiting)) out.push(em)
        }
        visiting.delete(tname)
        return out
      }
      for (const entry of promoted(outer, 0, new Set())) {
        const em = entry.m
        if (!em || em.name !== m.name) continue
        const embedder = em.metadata?.receiverType || em.metadata?.receiver?.typeName
        if (typeof embedder !== "string" || !embedder || embedder === outer) continue
        const key = `${outer}.${m.name}|${embedder}.${em.name}`
        // Go spec, selectors: the SHALLOWEST depth wins, so when the same
        // declaration is reachable by two embedding paths (a diamond — `Diamond`
        // embeds `Left` and `Right`, both of which embed `Base`) the recorded
        // depth is the shallowest of them. One method at one depth is not an
        // ambiguous selector, which is why the diamond emits ONE edge and not
        // two: `Left` and `Right` declare no `Read` of their own, so a target
        // `Left.Read` would name a method that does not exist anywhere.
        const prior = depths.get(key)
        if (prior !== undefined && prior <= entry.depth) continue
        depths.set(key, entry.depth)
        relationships.push({
          source: `${outer}.${m.name}`,
          // THE TARGET IS THE MEMBER NAME, NOT A SELECTOR CHAIN (name-surface
          // round, #924): a relationship target is a NAME the lane publishes,
          // and `Embedder.Method` is source text with a separator in it — Go has
          // no qualified declaration names. The SHADOWING declaration keeps its
          // qualified spelling on the SOURCE (a Go method has no package-scope
          // name of its own; that is the endpoint-ambiguity rule the fixtures
          // pin), and the promoting pair moves to `metadata.targetQualified` /
          // `metadata.embedder` so no fact is lost with the spelling.
          target: em.name,
          type: ASTEngine.RelationshipType.Overrides,
          confidence: 0.95,
          // the SHADOWING declaration's own line — the site that
          // makes `x.M` select this method rather than the promoted one.
          ...(m.range?.startLine ? { line_number: m.range.startLine } : {}),
          metadata: {
            relationshipType: "go_method_promotion_shadowing",
            isOverride: true,
            // THE PROMOTING TYPE, and the pair spelling it used to publish as the
            // TARGET before the name-surface round. The target is now the member
            // name alone, so these two fields carry the identity that distinguishes
            // two embedders declaring the same method name.
            embedder,
            targetQualified: `${embedder}.${em.name}`,
            // contract : confidence < 1.0 carries a machine-readable reason.
            reasonCode: "promoted-method-shadowed-by-outer-declaration",
            // True when the two signatures match, i.e. this is a substitutable
            // override; false when the outer method merely HIDES the promoted one
            // (legal in Go, and still the method `x.M` selects).
            sameSignature: this.normalizeGoSignature(this.buildGoMethodSignature(em)) === ownSig,
            shadowedAtDepth: 0,
            promotedAtDepth: entry.depth,
          },
        })
      }
    }
  }

  /**
   * Go Struct Embedding Analysis
   * Analyzes struct embedding (anonymous fields) which is Go's composition pattern
   */
  private analyzeGoStructEmbedding(
    rootNode: Node,
    relationships: ASTEngine.UniversalRelationship[],
  ) {
    const stack = [rootNode]
    while (stack.length > 0) {
      const node = stack.pop()!
      if (node.type === "type_declaration") {
        // `type_spec` AND `type_alias`: `type A = struct{ *Inner }` is legal
        // Go, and the SYMBOL path already accepted both (extractGoTypeSpec
        // reads `type_spec || type_alias`) — so `Inner` was published as a
        // member of `A` and then no composition edge was emitted for it. The
        // member symbol and the `extends` edge come from the same tree node;
        // publishing one without the other left the graph claiming `A`
        // contains `Inner` while `A` extends nothing. The oracle read
        // `type_spec` only, so the differential agreed on the omission and
        // could not charge it — the class round 4 called out by name.
        const typeSpecs: Node[] = []
        for (let ti = 0; ti < node.namedChildCount; ti++) {
          const ts = node.namedChild(ti)
          if (ts?.type === "type_spec" || ts?.type === "type_alias") typeSpecs.push(ts)
        }
        for (const typeSpec of typeSpecs) {
          const nameNode = typeSpec.childForFieldName("name")
          const typeName = nameNode?.text
          if (!typeName) continue
          // (a) Struct embedding = anonymous-field composition with method
          // promotion. THE CONTRACT, NOT THE CONSTRUCT'S NAME, DECIDES THE
          // LABEL, and it decides `mixes_in`: the embedded type's
          // IMPLEMENTATION is composed into T's method set, there is no single
          // base (a struct may embed several), the embed list is not an
          // inheritance clause, and no conformance is declared — which is the
          // `mixes_in` member's own definition and its own "not extends / not
          // implements" test. The row used to be published as `extends` with a
          // reason code that ALREADY said
          // `promotion_by_embedding_not_a_declared_supertype`: the construct was
          // never a declared supertype, and the stored type now says what the
          // reason said. ONE `mixes_in` edge, no contains twin; the embedded
          // type is a member via the ownerName contains pass below, and
          // field-type dependency edges are NOT emitted (Rust M12.18 contract —
          // fields get contains only, no dangling type-text targets).
          const structSpec = this.findChildByType(typeSpec, "struct_type")
          if (structSpec) {
            const embeddedTypeNodes = this.extractGoEmbeddedTypeNodes(structSpec)
            forEachSymbol(embeddedTypeNodes, (embeddedType) => {
              // R10 (#889 round): the target is the embedded type's LEAF, the
              // same rule the interface branch below applies and the same way
              // this lane spells every other name surface (its own
              // embedded-interface member symbol is `Closer`, `contains`/
              // `references`/`uses` all resolve to leaves). Publishing RAW
              // source text (`io.Reader`, or `Pair[int, string]` for an
              // embedded generic instantiation) made one relationship kind
              // spell the same type two ways inside one file, and it is what
              // put `extends|.` in the lane's unruled separator vocabulary. A
              // local leaf still resolves; an external one stays a
              // dangling-but-real target, exactly like `io.Closer` in the
              // interface branch. The raw spelling is KEPT in metadata.
              const rawEmbedded = String(embeddedType.text)
              const embedLeaf = this.goEmbeddedFieldName(embeddedType)
              if (!embedLeaf) return
              relationships.push({
                source: typeName,
                target: embedLeaf,
                // THE RELABEL: stored type `extends` -> `mixes_in`, with the
                // confidence (0.8) and therefore the evidenceClass UNCHANGED —
                // that is the relabel contract, and it is what keeps this a
                // label move rather than a distribution change.
                type: ASTEngine.RelationshipType.MixesIn,
                confidence: 0.8,
                // the EMBEDDED TYPE's line — the site the
                // embedded declaration is written on.
                ...(this.nodeLine(embeddedType) ? { line_number: this.nodeLine(embeddedType)! } : {}),
                metadata: {
                  // THE CONSTRUCT ID IS KEPT: `go_struct_embedding` names the
                  // construct and is what every consumer (including this
                  // analyzer's own two passes) keys on, so the label move does
                  // not need a metadata move as well.
                  relationshipType: "go_struct_embedding",
                  isEmbedding: true,
                  isAnonymous: true,
                  isMixin: true,
                  embedType: "struct_composition_mixes_in",
                  embeddedStruct: rawEmbedded,
                },
              })
            })
          }
          // (b) Interface embedding (`interface { Reader; io.Closer }`) is
          // Go's interface inheritance — the family contract (java interface
          // extends interface, rust trait supertrait) gives an EXTENDS edge.
          // IT IS NOT `mixes_in` AND THE SPLIT IS THE POINT: an interface has no
          // implementation, so `mixes_in`'s own definition ("composes this
          // mixin's IMPLEMENTATION into its supertype chain") is FALSE of it,
          // while a declared interface-superset relationship is exactly what
          // `extends` asserts. BOTH HALVES ARE COUNTED — struct -> mixes_in
          // (the branch above), interface -> extends (here), once per embedded
          // type. GOD4/M37 #604: the pre-fix analyzer
          // emitted only a member-symbol contains for embedded interfaces, so
          // the embedding relationship never appeared as extends (measured
          // 156 embedding sites across go-tools+terraform). Target is the
          // LEAF (`Reader`, `Closer`) so a local declaration resolves; an
          // external `io.Closer` keeps its leaf as a dangling-but-real target
          // (rust pins external supertrait leaves the same way).
          const interfaceSpec = this.findChildByType(typeSpec, "interface_type")
          if (interfaceSpec) {
            for (let j = 0; j < interfaceSpec.namedChildCount; j++) {
              const elem = interfaceSpec.namedChild(j)
              if (!elem || elem.type !== "constraint_elem") continue
              const inner = elem.namedChildCount > 0 ? elem.namedChild(0) : undefined
              if (!inner) continue
              // GO2: union/tilde members (`int | string`, `~int`) are not
              // embedded interfaces — only plain type references extend.
              if (inner.type !== "type_identifier" && inner.type !== "qualified_type") continue
              const raw = inner.text
              const leaf = raw.lastIndexOf(".") !== -1 ? raw.slice(raw.lastIndexOf(".") + 1) : raw
              if (!leaf || !this.isPlainGoIdentifier(leaf)) continue
              relationships.push({
                source: typeName,
                target: leaf,
                type: ASTEngine.RelationshipType.Extends,
                confidence: 0.8,
                // the embedded interface reference's own line.
                ...(this.nodeLine(inner) ? { line_number: this.nodeLine(inner)! } : {}),
                metadata: {
                  relationshipType: "go_interface_embedding",
                  isEmbedding: true,
                  isAnonymous: true,
                  embedType: "interface_inheritance_extends",
                  embeddedInterface: raw,
                },
              })
            }
          }
        }
      }
      for (let i = node.namedChildCount - 1; i >= 0; i--) {
        const child = node.namedChild(i)
        if (child) stack.push(child)
      }
    }
  }

  /**
   * RENDERS — Go's render host is the TEMPLATE EXECUTION, and the rendered
   * component must be a PUBLISHED SYMBOL.
   *
   * WHY THIS IS A RELATION AND NOT A CALL. `pageTemplate.Execute(w, data)` is a
   * method call and the `calls` pass already publishes it; `renders` asserts the
   * DIFFERENT fact the call performs: this symbol puts THIS template's output on
   * the wire. The family's renders contract is "the symbol whose body creates
   * the rendered component renders it" (jsx/tsx; dart's build method returning a
   * Widget), and Go's standard-library equivalent is `html/template` execution —
   * the template IS the rendered component. The call edge stays: it is a real
   * invocation, and one site can honestly carry both facts.
   *
   * THE RENDER HOST FILTER IS THE IMPORT, NOT THE NAME. The file must import
   * `html/template`, the HTML renderer. `text/template` is the measured IMPOSTOR
   * class — 151 of the corpus's template-importing files use it and almost all
   * are CODE GENERATORS, not renderers — so a text/template-only file publishes
   * no renders row, and a file that aliases text/template as a SECOND import
   * cannot smuggle one in: the constructor's QUALIFIER is resolved against the
   * html/template import's own local name, never against the spelling
   * "template". A dot-imported (`import . "html/template"`) constructor cannot
   * be qualified, so it publishes no row — declared MUST-NOT, not a guess.
   *
   * THE TARGET MUST BE A PUBLISHED SYMBOL. A template value is a component only
   * when the program NAMES it: a package-level var whose initializer constructs
   * a template (`var page = template.Must(template.New("page").Parse(...))`).
   * A local template (`tpl := template.Must(...)`), a parameter, a struct field,
   * a call result or an expression receiver publishes NO row: Go locals are not
   * symbols (LocalsAreNotSymbols), and a NAME STRING would let the arbiter bind
   * an unrelated declaration — the false-edge direction this programme refuses.
   * Cross-file execution is therefore silent too: a per-file analyzer cannot
   * prove that a bare identifier from ANOTHER file of the package is a template,
   * and the limitation is declared rather than fabricated around.
   *
   * LINE: the OPERAND's line — the rendered symbol's own name at the call site.
   * A method selector can wrap (`pageTemplate.\n\tExecute(...)`), so the Execute
   * token's line is a different, wrong site (a row's line is the
   * name-bearing node's line).
   *
   * CONFIDENCE 0.9 / usage_contextual, the render family's tier: both ends are
   * read from this file, but the template's identity is recognised from its
   * CONSTRUCTOR CALL rather than a declared type (tree-sitter-go has no type
   * resolution), so the row is not `structural`.
   */
  private analyzeGoTemplateRenders(
    rootNode: Node,
    imports: ASTEngine.ImportInfo[],
    relationships: ASTEngine.UniversalRelationship[],
  ): void {
    // 1. THE RENDER HOST FILTER — the html/template import's own local name.
    let hostName: string | undefined
    let dotImported = false
    for (const imp of imports) {
      if ((imp.module ?? "") !== "html/template") continue
      const alias = typeof (imp as any).alias === "string" ? String((imp as any).alias) : ""
      if (alias === "_") continue
      if (alias === ".") {
        dotImported = true
        continue
      }
      hostName = alias.length > 0 ? alias : "template"
      break
    }
    if (!hostName || dotImported) return

    // 2. THE PUBLISHED COMPONENT SET — package-level var whose initializer
    //    constructs a template THROUGH THE HOST'S OWN QUALIFIER. The value is
    //    the template's own `template.New("<literal>")` name when it has one
    //    ("" means the name is a runtime value and nothing is published for it).
    const templateSymbols = new Map<string, string>()
    for (let i = 0; i < rootNode.namedChildCount; i++) {
      const decl = rootNode.namedChild(i)
      if (!decl || decl.type !== "var_declaration") continue
      for (let j = 0; j < decl.namedChildCount; j++) {
        const spec = decl.namedChild(j)
        if (!spec || spec.type !== "var_spec") continue
        const value = spec.childForFieldName?.("value")
        if (!value) continue
        const constructed = this.goTemplateConstructionName(value, hostName)
        if (constructed === null) continue // not a template construction
        for (let k = 0; k < spec.namedChildCount; k++) {
          const c = spec.namedChild(k)
          if (!c || c.type !== "identifier") continue
          const text = String(c.text ?? "")
          if (text.length === 0 || text === "_") continue
          templateSymbols.set(text, constructed)
        }
      }
    }
    if (templateSymbols.size === 0) return

    // 3. THE RENDER SITES — `<published template symbol>.Execute(...)` /
    //    `.ExecuteTemplate(...)`. One row per (source, target): the relationship
    //    is "this symbol renders that template", so a body that executes the
    //    same template twice is one fact at the first site's line (the lane's
    //    per-set-with-first-site convention, GO32).
    const seen = new Set<string>()
    const stack = [rootNode]
    while (stack.length > 0) {
      const node = stack.pop()!
      if (node.type === "call_expression") {
        const fn = node.childForFieldName("function")
        if (fn && fn.type === "selector_expression") {
          const field = fn.childForFieldName("field")
          const operand = fn.childForFieldName("operand")
          const method = field ? String(field.text ?? "") : ""
          if (
            (method === "Execute" || method === "ExecuteTemplate") &&
            operand && operand.type === "identifier"
          ) {
            const target = String(operand.text ?? "")
            const constructedName = templateSymbols.get(target)
            if (constructedName !== undefined) {
              const source = this.findContainingGoFunction(node)
              const key = `${source ?? ""}|${target}`
              if (source && !seen.has(key)) {
                seen.add(key)
                const templateName = method === "ExecuteTemplate"
                  ? this.goTemplateRenderNameArgument(node, constructedName)
                  : constructedName
                relationships.push({
                  source,
                  target,
                  type: ASTEngine.RelationshipType.Renders,
                  confidence: 0.9,
                  ...(this.nodeLine(operand) ? { line_number: this.nodeLine(operand)! } : {}),
                  metadata: {
                    relationshipType: "go_template_render",
                    isRenderHost: true,
                    renderHost: "html/template",
                    renderMethod: method,
                    ...(templateName ? { templateName } : {}),
                  },
                })
              }
            }
          }
        }
      }
      for (let i = node.namedChildCount - 1; i >= 0; i--) {
        const child = node.namedChild(i)
        if (child) stack.push(child)
      }
    }
  }

  /**
   * Does this initializer construct an `html/template` through the import's own
   * local name? `null` when it does not construct a template at all; the
   * template's own `template.New("<literal>")` name when it does; `""` when it
   * constructs one whose name is a runtime value.
   *
   * Recognised root constructors are the standard library's own: Must, New,
   * ParseFiles, ParseGlob, ParseFS. `Parse` is deliberately NOT a root
   * constructor: it is a METHOD on a template (`tpl.Parse(...)`), so an
   * initializer whose root call is `Parse` is not constructing one; the
   * `template.Must(template.New(...).Parse(...))` chain is recognised through
   * Must and its arguments are searched for the `New` literal.
   */
  private goTemplateConstructionName(node: Node, hostName: string): string | null {
    const constructors = ["Must", "New", "ParseFiles", "ParseGlob", "ParseFS"]
    const asHostCall = (n: Node): Node | null => {
      if (n.type !== "call_expression") return null
      const fn = n.childForFieldName("function")
      if (!fn || fn.type !== "selector_expression") return null
      const operand = fn.childForFieldName("operand")
      const field = fn.childForFieldName("field")
      if (!operand || operand.type !== "identifier") return null
      if (String(operand.text ?? "") !== hostName) return null
      if (!field || !inArray(constructors, String(field.text ?? ""))) return null
      return n
    }
    const nameOfNew = (call: Node): string => {
      const args = call.childForFieldName("arguments")
      const first = args?.namedChild(0)
      if (!first || first.type !== "interpreted_string_literal") return ""
      return this.stripQuotedString(String(first.text ?? ""))
    }
    /** null = no template construction anywhere; "" = runtime name; else the written name. */
    const found = (n: Node, depth: number): string | null => {
      if (depth > 6) return null
      const root = asHostCall(n)
      if (root) {
        const field = root.childForFieldName("function")?.childForFieldName("field")
        if (String(field?.text ?? "") === "New") return nameOfNew(root)
        const args = root.childForFieldName("arguments")
        for (const a of args?.namedChildren ?? []) {
          if (!a) continue
          const r = found(a, depth + 1)
          if (r !== null && r.length > 0) return r
        }
        return ""
      }
      let sawConstruction = false
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (!c) continue
        const r = found(c, depth + 1)
        if (r !== null) {
          sawConstruction = true
          if (r.length > 0) return r
        }
      }
      if (!sawConstruction) return null
      return ""
    }
    return found(node, 0)
  }

  /**
   * The rendered sub-template's name, for `ExecuteTemplate(w, "name", data)`:
   * its SECOND argument when that argument is a string literal; otherwise the
   * template's own construction name. `undefined` when neither names it — no
   * NAME is ever invented for metadata.
   */
  private goTemplateRenderNameArgument(call: Node, constructedName: string): string | undefined {
    const args = call.childForFieldName("arguments")
    const second = args?.namedChild(1)
    if (second && second.type === "interpreted_string_literal") {
      const name = this.stripQuotedString(String(second.text ?? ""))
      if (name.length > 0) return name
    }
    return constructedName.length > 0 ? constructedName : undefined
  }


  /**
   * Go Interface Implementation Analysis
   * Analyzes implicit interface implementation (Go's duck typing)
   */
  private analyzeGoInterfaceImplementation(
    _rootNode: Node,
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
  ) {
    // Get all interfaces and their methods. Implementor candidates are ALL
    // declared non-interface types with receivers — structs AND named
    // non-struct types (`type HandlerFunc func(...)`, `type subcommands
    // []command`) can carry methods in Go and therefore satisfy interfaces
    // (M37 #604 go-tools: HandlerFunc/PreempterFunc/subcommands implements
    // were silently missed because only isStruct symbols were checked). The
    // method sets below filter by receiverType anyway, so extra candidates
    // with no methods contribute nothing.
    const interfaces = filterSymbols(symbols, (s) => s.metadata?.isInterface)
    const structs = filterSymbols(
      symbols,
      (s) =>
        (s.kind === ASTEngine.SymbolKind.Struct || s.kind === ASTEngine.SymbolKind.Type) &&
        !s.metadata?.isInterface,
    )
    const methods = filterSymbols(symbols, (s) => s.kind === ASTEngine.SymbolKind.Method)

    // GO20 (#914): the implementor candidates are the file's RECEIVER TYPE
    // NAMES, not merely the types DECLARED in it. Go's method set is a
    // PACKAGE-level property: `func (s *clientDispatcher) LogTrace(...)` in
    // tsclient.go says everything this file knows about `clientDispatcher`
    // (gopls declares the struct in protocol.go, a different file) and all 21
    // of Client's methods are declared right here, so the pair is provable
    // from this file's own evidence. Requiring a same-file `type` declaration
    // silently dropped every such row. The differential oracle has always
    // keyed its implementor map by receiver name, so this removes an
    // asymmetry rather than creating one — mirrored exactly: no generics skip
    // is possible for a name with no declaration in the file, and no
    // promotion is possible for a type whose embedding is declared elsewhere.
    // GO26 (round 5): `SymbolKind.Class` is in this predicate and in four more
    // places below, but the go analyzer has NEVER produced a Class symbol — the
    // only two writes of the value are `ownerKind` on a package-scope function
    // and variable, and the `parentStruct` that gates them is permanently
    // undefined (extractGoSymbols is called with three arguments, so the
    // parameter is always `undefined`; removed in this round). Go's struct is
    // `SymbolKind.Struct` (M12.18 systems contract), so every `kind === Class`
    // test was vacuously FALSE. Two of them are product features that have
    // therefore never once fired:
    //   - `generateGoArchitecturalInsights`: `structs` was always empty, so the
    //     whole `struct_design` insight (struct count, method:struct ratio,
    //     anemic/balanced/rich verdict) was NEVER emitted for any Go file, and
    //   - `calculateArchitecturalScore`: the `+3` "proper struct design" bonus
    //     could never be granted, so every Go file's score was computed
    //     without it;
    // and `detectGRPCPatterns`' `grpc_services` pattern and the gorm
    // `hasModels` characteristic were dead for the same reason. The predicate
    // now names the kind Go actually emits. Measured, not assumed: see
    // reviews/go/sixth-review.md.
    const declaredTypeNames = new Set<string>()
    for (const s of symbols) {
      if (
        s.kind === ASTEngine.SymbolKind.Struct ||
        s.kind === ASTEngine.SymbolKind.Interface ||
        s.kind === ASTEngine.SymbolKind.Type
      ) {
        declaredTypeNames.add(s.name)
      }
    }
    const candidates: Array<{ name: string; hasGenerics: boolean }> = mapSymbols(structs, (s) => ({
      name: s.name,
      hasGenerics: !!s.metadata?.hasGenerics,
    }))
    for (const m of methods) {
      const receiverType = m.metadata?.receiverType || m.metadata?.receiver?.typeName
      if (typeof receiverType !== "string" || !receiverType) continue
      if (declaredTypeNames.has(receiverType)) continue
      if (someSymbol(candidates, (c) => c.name === receiverType)) continue
      candidates.push({ name: receiverType, hasGenerics: false })
    }

    // Embedded-struct method promotion: `type Worker struct { *Shape }`
    // promotes Shape's methods into Worker's method set (Go spec — a
    // promoted method is an element of the embedding struct's method set, so
    // Worker implements any interface Shape implements). The pre-promotion
    // analyzer (and the differential oracle) silently omitted this — Worker
    // could never satisfy an interface via an embedded type, so real
    // satisfied interfaces were missed (and, absent promotion, a struct with
    // only Shape embedded appeared NOT to implement an interface it does).
    // Resolve embedding via the go_struct_embedding `mixes_in` edges (source =
    // embedding struct, target = embedded type; the construct id in metadata is
    // what identifies them after the extends -> mixes_in relabel).
    //
    // `Object.create(null)`, NOT `{}`. The key is a Go TYPE NAME, and Go
    // identifiers may be any Unicode letter followed by letters and digits —
    // which includes `constructor`, `toString`, `valueOf` and every other
    // `Object.prototype` member. On a plain object literal,
    // `embeddedOf["constructor"]` returns the `Object` constructor: truthy, so
    // the `if (embeddedTypes)` guard in collectGoPromotedMethods passes, and
    // `for (const et of embeddedTypes)` then throws `TypeError: {} is not
    // iterable`. The F5 oracle already builds all five of its name-keyed maps
    // this way for exactly this reason, with the comment "a legal Go type named
    // `constructor`/`toString`/`valueOf` once made the go lane CRASH OUTRIGHT on
    // go-tools/go/callgraph/vta/vta.go" — the analyzer never got the same
    // defence, and the defect stayed latent only because
    // collectGoPromotedMethods used to be reached for fewer candidates.
    // FOUND BY THE FULL-EXTENT READ, NOT BY A GATE: `go-799-surface.ts` over
    // go-tools (1,931 files) crashed on
    // `go/callgraph/vta/vta.go`, whose `constructor` type is exactly the name in
    // the oracle's comment. See reviews/go/sixth-review.md .
    const embeddedOf: Record<string, string[]> = Object.create(null)
    for (const r of relationships) {
      // Same relabel discipline as the promotion-shadowing pass above: the
      // STRUCT embedding rows are `mixes_in` now, the construct id in metadata
      // identifies them, and the interface half (`extends`) is not an input.
      {
        const rt = String(r.type || r.relationshipType || "")
        const constructId = (r.metadata as any)?.relationshipType
        if (
          constructId !== "go_struct_embedding" ||
          (rt !== ASTEngine.RelationshipType.MixesIn && rt !== ASTEngine.RelationshipType.Extends)
        ) {
          continue
        }
        const src = String(r.source ?? r.from ?? "")
        const tgt = String(r.target ?? r.to ?? r.toSymbol ?? "")
        if (src && tgt) { if (!embeddedOf[src]) embeddedOf[src] = []; embeddedOf[src].push(tgt) }
      }
    }

    // The promoted-method set for a candidate is a property of the CANDIDATE
    // ALONE — it depends on the candidate's receiver methods and on the
    // embedding closure, never on the interface being tested. The pre-fix code
    // recomputed it inside the candidate loop, i.e. once per (interface ×
    // candidate) PAIR, and `collectGoPromotedMethods` re-filtered the whole
    // method list at every embedding hop while re-deriving every method
    // signature on every comparison. Measured on synthetic files: 80×80 with
    // embedding cost 17.4 s, and ms/KB climbed 35 → 64 → 361 → 662 as the file
    // doubled, i.e. superlinear in a way LANE-AUDIT-FORMULA 's "flat ms/KB
    // means linear" check exists to catch. Hoisting it below makes the closure
    // O(candidates × embedding depth) instead of O(interfaces × candidates ×
    // depth), which is the same set for every interface by construction.
    const promotedByCandidate = new Map<string, ASTEngine.UniversalSymbol[]>()
    forEachSymbol(candidates, (candidate) => {
      promotedByCandidate.set(
        candidate.name,
        this.collectGoPromotedMethods(candidate.name, methods, symbols, embeddedOf, new Set()),
      )
    })

    forEachSymbol(interfaces, (interfaceSymbol) => {
      // Generic-instantiation guard (M37 #604): neither a generic interface
      // (`Semilattice[Elem]`) nor a generic implementor (`MapLattice[K, E,
      // L]`) can be verified textually — satisfaction requires type
      // UNIFICATION over instantiations (Elem := map[Key]Elem), which no
      // signature comparison can decide. Both this analyzer and the oracle
      // refuse rather than guess (the differential stays symmetric).
      if (interfaceSymbol.metadata?.hasGenerics) return
      const interfaceMethods = this.getGoInterfaceMethods(interfaceSymbol, symbols)

      forEachSymbol(candidates, (candidate) => {
        if (candidate.hasGenerics) return
        const structName = candidate.name
        // A type does not implement itself. The oracle has always carried this
        // guard (`if (structName === iface) continue`); the analyzer did not,
        // so a tree carrying two declarations of the same name — invalid Go,
        // but the grammar accepts it and error recovery produces it — made the
        // analyzer publish `implements I -> I` while the truth side refused the
        // pair. A rule present on one side of a compared label only is the
        // asymmetry class this lane treats as a fabrication, so the guard is
        // added here rather than argued away.
        if (structName === interfaceSymbol.name) return
        // Promoted methods: direct + transitive embedding closure (Go
        // method promotion — an embedded type's methods are elements of the
        // embedding struct's method set). We promote the FULL method set
        // (value + pointer receivers) because the overwhelmingly common and
        // spec-valid form is value embedding of a pointer (`*Shape`), which
        // promotes both. This mirrors the oracle exactly.
        const promoted = promotedByCandidate.get(structName) ?? []

        const valueMethods = [
          ...filterSymbols(methods, (m) => {
            const receiverType = m.metadata?.receiverType || m.metadata?.receiver?.typeName
            const isPointer = !!(m.metadata?.isPointerReceiver || m.metadata?.receiver?.isPointer)
            return receiverType === structName && !isPointer
          }),
          ...promoted,
        ]
        const pointerMethods = [
          ...filterSymbols(methods, (m) => {
            const receiverType = m.metadata?.receiverType || m.metadata?.receiver?.typeName
            return receiverType === structName
          }),
          ...promoted,
        ]

        // In Go method sets: T has value methods only; *T has value + pointer methods.
        const valueImpl = this.checkGoInterfaceImplementation(interfaceMethods, valueMethods)
        const pointerImpl = this.checkGoInterfaceImplementation(interfaceMethods, pointerMethods)

        if (valueImpl.implements) {
          relationships.push({
            source: structName,
            target: interfaceSymbol.name,
            type: ASTEngine.RelationshipType.Implements,
            confidence: valueImpl.confidence,
            // the interface declaration's own line — the site
            // that NAMES the target (the struct's line would name the source).
            ...(interfaceSymbol.range?.startLine ? { line_number: interfaceSymbol.range.startLine } : {}),
            metadata: {
              relationshipType: "go_interface_implementation",
              isImplicit: true,
              matchedMethods: valueImpl.matchedMethods,
              implementationType: "duck_typing",
              receiverSet: "value",
            },
          })
        }

        if (!valueImpl.implements && pointerImpl.implements) {
          relationships.push({
            source: structName,
            target: interfaceSymbol.name,
            type: ASTEngine.RelationshipType.Implements,
            confidence: pointerImpl.confidence,
            ...(interfaceSymbol.range?.startLine ? { line_number: interfaceSymbol.range.startLine } : {}),
            metadata: {
              relationshipType: "go_interface_implementation",
              isImplicit: true,
              matchedMethods: pointerImpl.matchedMethods,
              implementationType: "duck_typing",
              receiverSet: "pointer",
            },
          })
        }
      })    })
  }

  /**
   * Go embedded-struct method promotion (Go spec, promoted methods).
   * Returns the method-symbol set reachable on `structName` through embedded
   * structs (the go_struct_embedding closure built in
   * analyzeGoInterfaceImplementation). `worker struct { *shape; name string }`
   * promotes shape's methods into worker's method set, so worker satisfies
   * any interface shape satisfies. Transitive and cycle-safe. NOTE: deduped
   * by method signature (name+params+return); a struct defining its own
   * method with the same signature as a promoted one shadows the promotion
   * (Go rule: a promoted method at shallower depth wins / is shadowed by an
   * explicit method).
   */
  private collectGoPromotedMethods(
    structName: string,
    methods: ASTEngine.UniversalSymbol[],
    symbols: ASTEngine.UniversalSymbol[],
    embeddedOf: Record<string, string[]>,
    visiting: Set<string>,
  ): ASTEngine.UniversalSymbol[] {
    if (visiting.has(structName)) return []
    visiting.add(structName)
    const acc: ASTEngine.UniversalSymbol[] = []
    const embeddedTypes = embeddedOf[structName]
    if (embeddedTypes) {
      for (const et of embeddedTypes) {
        // Only promote methods belonging to a type ACTUALLY declared in this
        // file (external embedded types have no local methods).
        const embeddedMethods = filterSymbols(
          methods,
          (m) => (m.metadata?.receiverType || m.metadata?.receiver?.typeName) === et,
        )
        const ownSig = (m: ASTEngine.UniversalSymbol) => this.buildGoMethodSignature(m)
        forEachSymbol(embeddedMethods, (m) => {
          // Shadowing: an explicit/shallower method with the same signature
          // wins over a promoted one.
          const shadowed = someSymbol(
            [...filterSymbols(methods, (sm) => (sm.metadata?.receiverType || sm.metadata?.receiver?.typeName) === structName), ...acc],
            (x) => x !== m && this.buildGoMethodSignature(x) === ownSig(m),
          )
          if (!shadowed && !someSymbol(acc, (x) => this.buildGoMethodSignature(x) === ownSig(m))) {
            acc.push(m)
          }
        })
        // Transitive: embedded struct may itself embed another.
        const transitive = this.collectGoPromotedMethods(et, methods, symbols, embeddedOf, visiting)
        forEachSymbol(transitive, (m) => {
          const shadowed = someSymbol(
            [...filterSymbols(methods, (sm) => (sm.metadata?.receiverType || sm.metadata?.receiver?.typeName) === structName), ...acc],
            (x) => x !== m && this.buildGoMethodSignature(x) === this.buildGoMethodSignature(m),
          )
          if (!shadowed && !someSymbol(acc, (x) => this.buildGoMethodSignature(x) === this.buildGoMethodSignature(m))) {
            acc.push(m)
          }
        })
      }
    }
    visiting.delete(structName)
    return acc
  }

  /**
   * THE FILE'S STDLIB PACKAGE QUALIFIERS: the spelling a call site may use for an imported stdlib
   * package -> that package's import path.
   *
   * Go lets a file qualify a package member by the import's LOCAL NAME: the alias when written
   * (`j "encoding/json"`), otherwise the package's own name, which for the standard library is the
   * last path segment except for the few packages whose name differs from their directory (and
   * those are aliased by every consumer that needs the distinction). `_` and `.` imports qualify
   * nothing and are skipped; two distinct modules claiming one qualifier cannot be distinguished at
   * a call site, so the qualifier is dropped rather than guessed.
   */
  private collectGoStdlibQualifiers(imports: ASTEngine.ImportInfo[]): Map<string, string> {
    const out = new Map<string, string>()
    const conflicted = new Set<string>()
    for (const imp of imports) {
      const module = String(imp.module ?? "")
      if (module.length === 0 || !isGoStdlibModulePath(module)) continue
      const alias = typeof imp.alias === "string" ? imp.alias : ""
      if (alias === "_" || alias === ".") continue
      const packageName = String(imp.metadata?.packageName ?? this.getGoPackageName(module))
      const qualifier = alias.length > 0 ? alias : packageName
      if (qualifier.length === 0) continue
      if (out.has(qualifier) && out.get(qualifier) !== module) {
        conflicted.add(qualifier)
        continue
      }
      if (!conflicted.has(qualifier)) out.set(qualifier, module)
    }
    for (const q of conflicted) out.delete(q)
    return out
  }

  /**
   * THE ONE CLAIM A LEAF CALL TARGET CAN CARRY — `isStdlib` when the call is a DIRECT member of a
   * standard-library package this file imports.
   *
   * WHY THIS IS THE CHANNEL. The gate reads `metadata.reasonCode` nowhere; the claims it reads are
   * `EXTERNAL_KEYS` (verified against the key space) and `baseBeyondRunScope` (verified by spelling
   * + owner consistency). This lane's unresolved calls are BARE LEAVES (`fmt.Println` publishes
   * `Println`), and `targetOwner("Println")` is null, so a declared cause can never be attached to
   * one: measured over the 400-file stride, all 24,385 unresolved edges read `causeRefuted` when
   * their own reason is placed on that key. The external channel is different by construction — a
   * bare identifier is looked up directly and, because the claim is read only where the target names
   * nothing, the lookup returns 0 and the claim verifies without ever being able to manufacture a
   * refutation. What makes it HONEST is the proof in front of it, not the arbiter: the qualifier is
   * a package the file itself imports, and the import path's first segment is a member of the Go
   * standard library's closed top-level set. A receiver variable (`r.reader.SearchWhere`), a local
   * shadow of an import name, a project-local package and a third-party module all fail that proof
   * and are left silent.
   *
   * WHAT IT DOES NOT DO. It never raises `resolved`, it does not change the emitted target, and it
   * does not claim anything about a leaf this FILE publishes (then the edge is not external at the
   * per-file scope the analyzer actually knows). Returns the import path when the claim is true.
   */
  private goStdlibCallClaim(
    callExpression: string,
    leaf: string,
    symbols: ASTEngine.UniversalSymbol[],
    qualifiers: Map<string, string>,
    ownPackageName: string,
  ): string | null {
    const firstDot = callExpression.indexOf(".")
    // A bare callee, or a DEEPER chain (`pkg.Sub.Field`, `pkg.Value.Method`): the leaf is not the
    // direct member of the package the qualifier names, so the proof does not hold. Deliberately
    // excluded — the same boundary `baseBeyondRunScope` calls "unspellable".
    if (firstDot <= 0) return null
    if (callExpression.indexOf(".", firstDot + 1) !== -1) return null
    const qualifier = callExpression.slice(0, firstDot)
    const module = qualifiers.get(qualifier)
    if (module === undefined) return null
    if (qualifier === ownPackageName) return null
    // A declaration in this file that carries the qualifier's spelling shadows the package name at
    // some scope, so the call site may be reading that binding rather than the package. No claim.
    if (findSymbol(symbols, (s) => s.name === qualifier)) return null
    // If this file publishes the leaf, the edge has an in-file declaration to answer it and is not
    // external at the scope this analyzer can see.
    if (findSymbol(symbols, (s) => this.isGoPackageCallable(s) && s.name === leaf)) return null
    return module
  }

  /**
   * THE STDLIB CLAIM IN THE KEY THE STORE ACTUALLY READS.
   *
   * WHY THIS EXISTS. `goStdlibCallClaim`/`goStdlibTypeClaim` return the stdlib module path only
   * when the reference is a DIRECT member of a stdlib package THIS FILE imports — that is the
   * proof. They publish it as `metadata.isStdlib`, which is one of the arbiter's EXTERNAL_KEYS,
   * so the incoming GATE can verify the claim. But the STORE cannot see it: `target_basis` is a
   * generated column whose external branch tests exactly `$.isExternalTarget`, so every isStdlib
   * row reads `unresolved` and the claim is invisible to every read surface.
   *
   * WHY PROMOTING IT HERE IS SAFE WHEN PROMOTING `isStdlib` WHOLESALE WAS NOT. The lead measured
   * that a project may legitimately declare its own `T`, `Errorf`, `Context`, so a bare leaf-name
   * claim can be refuted by the corpus. This helper is called ONLY where the qualified proof
   * already holds, and it re-checks that proof itself rather than trusting the caller: the
   * expression must be exactly `pkg.Leaf` (one dot — a deep chain is not a direct package member)
   * and `pkg` must be a stdlib import of the file whose path matches the claimed module. Under
   * that evidence `pkg.Leaf` CANNOT denote the project's declaration of `Leaf`, because Go
   * resolves the qualifier to the imported package — the corpus declaring a `Leaf` does not
   * falsify it. So there is no need for the refutability guard the wholesale promotion needed:
   * the qualifying import IS the guard.
   *
   * MEASURED on the 1,731-file consul draw before writing this: of 23,181 isStdlib rows, 19,111
   * (82.4%) are qualified exactly this way and 7 are bare; the collision names the lead worried
   * about are 100% qualified (`testing.T` 4,545/4,545, `fmt.Errorf` 1,657/1,657,
   * `context.Context` 747/747). Not one of the refutable bare reads exists on the referential
   * surface this helper is applied to.
   *
   * PROVENANCE STAYS VISIBLE: the row keeps `isStdlib` (the analyzer's own key, unchanged) and
   * gains `externalReason: "stdlib-qualified-import"` plus `externalProof`, so a reviewer can
   * tell a promoted claim from one the analyzer published on `isExternalTarget` directly. It
   * never touches a row that already has a target — the store only reads this key where the
   * target names nothing.
   */
  private goStdlibExternalClaim(
    expression: string,
    stdlibModule: string | null,
    qualifiers: Map<string, string>,
  ): Record<string, unknown> {
    if (stdlibModule === null || stdlibModule.length === 0) return {}
    const expr = expression.trim()
    // Exactly `pkg.Leaf`. A deep chain (`pkg.Sub.Field`) is NOT a direct package member, so the
    // proof does not hold there — the same boundary the claim functions apply.
    if (expr.indexOf(".") <= 0) return {}
    const parts = expr.split(".")
    if (parts.length !== 2) return {}
    const [qualifier] = parts
    // Re-derive the proof from the file's own import bindings rather than trusting the caller:
    // the qualifier must still map to exactly the module claimed.
    if (qualifiers.get(qualifier) !== stdlibModule) return {}
    return {
      isExternalTarget: true,
      externalReason: "stdlib-qualified-import",
      externalProof:
        "the reference is written pkg.Leaf and pkg is a standard-library import of this file; " +
        "Go resolves that qualifier to the imported package, so the declaration cannot be this " +
        "project's same-named symbol",
    }
  }

  /**
   * THE SELECTOR-READ CLAIM — `time.Second`, `http.StatusOK`: a PACKAGE MEMBER READ.
   *
   * WHY IT IS A SEPARATE ENTRY POINT. `goStdlibCallClaim` takes a call expression and a leaf;
   * a selector READ passes the same shape, but the caller also wants the promoted
   * `isExternalTarget` in the same breath, and both facts rest on ONE proof. Wrapping the call
   * claim keeps a single implementation of the proof — a second copy would be a second rule, and
   * this campaign's repeated defect is a guard added to one of N sites.
   *
   * WHAT MAKES IT SAFE. The reused claim already refuses a BARE name, a DEEP chain
   * (`pkg.Sub.Field` — `http.DefaultClient.Transport` is a field of a value, not a package
   * member), a non-imported qualifier (so every receiver field read is untouched), a
   * non-stdlib import (third-party stays `isStdlib`-less), a qualifier shadowed by an in-file
   * declaration, and a leaf this file itself declares. Only when all seven hold does the read
   * name something outside the project.
   */
  private goGoSelectorStdlibClaim(
    selectorText: string,
    symbols: ASTEngine.UniversalSymbol[],
    qualifiers: Map<string, string>,
    ownPackageName: string,
  ): Record<string, unknown> {
    const expr = selectorText.trim()
    if (expr.indexOf(".") <= 0) return {}
    const parts = expr.split(".")
    if (parts.length !== 2) return {}
    const module = this.goStdlibCallClaim(expr, parts[1], symbols, qualifiers, ownPackageName)
    if (module === null) return {}
    return {
      isStdlib: true,
      stdlibPath: module,
      ...this.goStdlibExternalClaim(expr, module, qualifiers),
    }
  }

  /**
   * THE SAME PROOF FOR A QUALIFIED TYPE SPELLING — the shared shape behind the `references` and
   * `instantiates` claims: `context.Context`, `http.Server`, `time.Duration`.
   *
   * The differences from `goStdlibCallClaim` are deliberate and are the two ways a type use differs
   * from a call: the leaf is a TYPE, so any declaration of that name in this file is enough to stop
   * the claim (a call needs a callable); and a qualified spelling is held for the USE even when the
   * file also declares the leaf, which is exactly the case where the edge may bind to the wrong
   * declaration — so the guard matters more here, not less. A deeper chain (`pkg.Sub.Type`) is not
   * a direct package member and is refused, as on the call surface.
   */
  private goStdlibTypeClaim(
    qualified: string,
    leaf: string,
    symbols: ASTEngine.UniversalSymbol[],
    qualifiers: Map<string, string>,
    ownPackageName: string,
  ): string | null {
    const firstDot = qualified.indexOf(".")
    if (firstDot <= 0) return null
    if (qualified.indexOf(".", firstDot + 1) !== -1) return null
    const qualifier = qualified.slice(0, firstDot)
    const module = qualifiers.get(qualifier)
    if (module === undefined) return null
    if (qualifier === ownPackageName) return null
    if (findSymbol(symbols, (s) => s.name === qualifier)) return null
    if (findSymbol(symbols, (s) => s.name === leaf)) return null
    return module
  }

  /**
   * Go Function Call Analysis
   * Analyzes Go function calls including package-qualified calls.
   * Family contract (Rust M12.18): calls emit LEAF targets — a receiver chain
   * `s.repo.Save(user)` emits `calls Save -> Save` exactly like Rust's
   * `self.repository.find(id)` emits `calls find -> find`, and stdlib calls
   * (`strings.ToUpper`) emit `calls transform -> ToUpper` like Rust's
   * `calls normalize -> println`. Instantiates fires ONLY for PascalCase
   * top-level FUNCTION symbols (Go constructor convention `NewXxx`) — never
   * for methods or unresolved stdlib leaves.
   */
  private analyzeGoFunctionCalls(
    rootNode: Node,
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
    stdlibQualifiers: Map<string, string>,
  ) {
    const functions = filterSymbols(
      symbols,
      (s) => s.kind === ASTEngine.SymbolKind.Function || s.kind === ASTEngine.SymbolKind.Method,
    )

    // GO3: dot-import leniency for bare callees (mirrored by the oracle).
    const dotImported = this.hasGoDotImport(rootNode)
    // For the `instantiates` callee-shape guard only. The `calls` edge above
    // deliberately keeps receiver selectors — `s.repo.Save(user)` ->
    // `calls Save -> Save` is the family's leaf contract — so this is not
    // consulted for `calls`.
    const ownPackageName = this.goOwnPackageName(rootNode)
    forEachSymbol(functions, (func) => {
      const qualifiedCalls = func.qualified_calls || []
      // the callee leaf recorded by findGoFunctionCalls, keyed by
      // the enclosing symbol's startIndex (file-local, so it cannot collide).
      const callSites = this.goCallSites.get(func.range?.startIndex ?? -1)
      forEachSymbol(qualifiedCalls, (call) => {
        const callLine = this.nodeLine(callSites?.get(call))
        // Handle package-qualified calls (package.Function) — leaf target
        // The LOCAL-BINDING set for THIS function: a bare callee that resolves to nothing in
        // this file is still a real call when the name is not locally bound — it names a
        // sibling-file package function (GO-GAP-4).
        const boundNames = this.goBoundNames.get(func.range?.startIndex ?? -1)
        const targetFunction = this.resolveGoFunctionCall(call, symbols, dotImported, boundNames)
        // Builtin-leaf guard (deep-review 2026-08-29, go-tools @200): the
        // oracle filters Go builtins by RESOLVED leaf name. findGoFunctionCalls
        // checks the FULL call text (`v.len` -> prefix `v`), so a method call
        // like `v.len()` on a receiver whose leaf collides with a builtin
        // (`len`) slips through and emits a fabricated `calls len`. Skip any
        // call edge whose resolved target is a Go builtin, mirroring the
        // differential oracle exactly.
        if (targetFunction && this.isGoBuiltin(targetFunction)) {
          return
        }
        if (targetFunction) {
          // THE CLAIM A LEAF TARGET CAN CARRY — see `goStdlibCallClaim`: only a DIRECT member of a
          // stdlib package this file imports, never a receiver selector and never a deeper chain.
          const stdlibModule = this.goStdlibCallClaim(call, targetFunction, symbols, stdlibQualifiers, ownPackageName)
          relationships.push({
            source: func.name,
            target: targetFunction,
            type: ASTEngine.RelationshipType.Calls,
            confidence: 0.8,
            ...(callLine ? { line_number: callLine } : {}),
            metadata: {
              relationshipType: "go_function_call",
              callExpression: call,
              isPackageQualified: stringIncludes(call, "."),
              // `isStdlib` is one of the gate's recognised EXTERNAL_KEYS, and the PROOF is the
              // import written in this file plus the closed top-level stdlib set (`stdlibPath` is
              // the evidence, kept beside the claim for a reviewer; it is not a claim key).
              ...(stdlibModule !== null ? { isStdlib: true, stdlibPath: stdlibModule } : {}),
              // Promoted in the key the store reads — see goStdlibExternalClaim. The call
              // TEXT is the proof source: `fmt.Errorf` with `fmt` an import of this file.
              ...this.goStdlibExternalClaim(call, stdlibModule, stdlibQualifiers),
            },
          })
          // Go constructors: NewFoo() — PascalCase top-level function.
          // Methods and unresolved stdlib leaves never instantiate.
          //
          // The CALLEE'S SHAPE is now part of the rule, and it has to be:
          // `ctorSymbol` above matches on NAME, so `bufio.NewReader(r)` in a
          // file that declares its own `NewReader` resolved to that function
          // and published a construction of the wrong symbol. The comment's own
          // claim ("methods never instantiate") was not enforced. The check is
          // on the callee NODE recorded by findGoFunctionCalls, so it reads the
          // shape the grammar gives rather than re-deriving the call text.
          const ctorSymbol = findSymbol(
            symbols,
            (s) =>
              s.name === targetFunction &&
              s.kind === ASTEngine.SymbolKind.Function &&
              !s.ownerName,
          )
          // `goCalleeNameNode` records the LEAF for a selector callee, so the
          // selector itself is its parent.
          const calleeLeaf = callSites?.get(call)
          const calleeNode = calleeLeaf && calleeLeaf.parent?.type === "selector_expression" ? calleeLeaf.parent : calleeLeaf
          if (
            ctorSymbol &&
            this.isGoTopLevelFunctionCallee(calleeNode, ownPackageName) &&
            ctorSymbol.name[0] === ctorSymbol.name[0].toUpperCase() &&
            ctorSymbol.name[0] !== ctorSymbol.name[0].toLowerCase()
          ) {
            relationships.push({
              source: func.name,
              target: targetFunction,
              type: ASTEngine.RelationshipType.Instantiates,
              confidence: 0.6,
              ...(callLine ? { line_number: callLine } : {}),
              metadata: { relationshipType: "go_instantiation", callExpression: call },
            })
          }
        }
      })
    })
  }

  /**
   * Package-scope call analysis. Captures call_expression nodes that sit at
   * package level (var/const initializers, top-level assignments) — e.g.
   * `var _ = intVar(123)`, `var r = regexp.MustCompile(...)`, or
   * `keys.NewString("view_type", "")`. findGoFunctionCalls only walks
   * function/method bodies, so these real calls were NEVER emitted (Go wave
   * 2026-08-28: newexpr.go, session.go NewString, semtok.go MustCompile all
   * leaked as differential MISSING). Emitted with source = package/"global"
   * (no enclosing function). Mirrors resolveGoFunctionCall: bare callee emits
   * only if it names an in-file declared function/method; qualified callee
   * emits the leaf unconditionally; builtins and func-literals skipped.
   */
  private analyzeGoPackageScopeCalls(
    rootNode: Node,
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
    stdlibQualifiers: Map<string, string>,
  ) {
    const declared = new Set<string>()
    // GO3: dot-import leniency for bare package-scope callees (mirrored).
    const dotImported = this.hasGoDotImport(rootNode)
    // Callee-shape guard for the `instantiates` edge below only.
    const ownPackageName = this.goOwnPackageName(rootNode)
    // Instantiates contract (family, mirrored in the differential oracle
    // deriveGoEdges.ctorFns): only PascalCase TOP-LEVEL FUNCTION symbols
    // instantiate — never methods and never unresolved stdlib/external leaves.
    // `flag.String(...)` at package scope must NOT emit instantiates->String
    // even when a same-named method `func (f T) String()` exists in-file
    // (measured as 2 UNEXPLAINED on go-tools beyond the 60-file floor).
    const ctorFns = new Set<string>()
    for (const s of symbols) {
      // `isGoPackageCallable`, not a raw kind test: an interface METHOD name is
      // published as kind=Method, and accepting it here made `Handle(1)`
      // resolve against `type I interface{ Handle(int) error }` and fabricate a
      // `calls` edge the oracle cannot derive (see isGoPackageCallable).
      if (this.isGoPackageCallable(s)) {
        declared.add(s.name)
      }
      if (s.kind === ASTEngine.SymbolKind.Function && !s.ownerName) {
        ctorFns.add(s.name)
      }
    }
    const stack: Node[] = [rootNode]
    const emitted = new Set<string>()
    while (stack.length > 0) {
      const node = stack.pop()!
      // Do not descend into function/method bodies — already handled by
      // findGoFunctionCalls on the function/method symbols.
      if (node.type === "function_declaration" || node.type === "method_declaration") continue
      // Deep-review alignment 2026-08-29 (go family final pass): a
      // package-scope IMMEDIATELY-invoked func literal (`var x = func(){...}()`,
      // where the func_literal's parent is a call_expression) RUNS at package
      // init, so its qualified stdlib calls ARE real top-level calls and MUST
      // be emitted (they were silently dropped before — measured 12 MISSING on
      // go-tools beyond the 60-file floor; `var cwd = func(){ os.Getwd() }()`
      // lost Getwd/Fatalf). A STORED closure (`var h = func(){...}` whose
      // parent is NOT a call_expression) is a template that is not statically
      // executed at init — descending it would over-emit, so it is skipped
      // (children pushed only for immediately-invoked bodies).
      if (node.type === "func_literal" && node.parent?.type !== "call_expression") continue
      // GO-GAP-1 (analyzer half, package-scope site). A NEWER grammar types a
      // package-scope generic CALL as `type_conversion_expression` over a
      // `generic_type` (`var _ = Backward[[]int](tail(nil))`), where the PINNED
      // grammar gives a `call_expression` with a plain identifier callee. Without
      // this branch the call is not merely unnamed — it is INVISIBLE, and the
      // fixture `go/error-region-callee-descend-799` measures exactly that row.
      // Read the callee out of the `type` field and fall through the SAME
      // emission rules as a call_expression, so the builtin guard, the
      // `declared` gate, the GOD12 source and the ctor rule all apply unchanged.
      if (node.type === "type_conversion_expression") {
        const ty = node.childForFieldName("type")
        const generic = ty && ty.type === "generic_type" ? ty : null
        const leaf = generic ? this.resolveGoCallLeaf(generic) : undefined
        if (generic && leaf) {
          const qualified = generic.childForFieldName("type")?.type === "qualified_type"
          const emit = !this.isGoBuiltin(leaf) && (qualified || dotImported || declared.has(leaf))
          const callSrc = this.resolveGoWorkSource(node)
          const callKey = `call:${callSrc}:${leaf}`
          if (emit && !emitted.has(callKey)) {
            emitted.add(callKey)
            const stdlibModule = this.goStdlibCallClaim(generic.text, leaf, symbols, stdlibQualifiers, ownPackageName)
            relationships.push({
              source: callSrc,
              target: leaf,
              type: ASTEngine.RelationshipType.Calls,
              confidence: 0.8,
              ...(this.nodeLine(generic.childForFieldName("type")) ? { line_number: this.nodeLine(generic.childForFieldName("type"))! } : {}),
              metadata: {
                relationshipType: "go_package_scope_call",
                callExpression: generic.text,
                isPackageQualified: qualified,
                ...(stdlibModule !== null ? { isStdlib: true, stdlibPath: stdlibModule } : {}),
                ...this.goStdlibExternalClaim(generic.text, stdlibModule, stdlibQualifiers),
              },
            })
          }
        }
        // Descend regardless: a conversion's operand can hold real calls, and an
        // unnameable callee is never a reason to prune the subtree (#799 round).
        for (let i = node.namedChildCount - 1; i >= 0; i--) {
          const child = node.namedChild(i)
          if (child) stack.push(child)
        }
        continue
      }
      if (node.type === "call_expression") {
        const fn = node.childForFieldName("function")
        if (fn) {
          const leaf = this.resolveGoCallLeaf(fn)
          // func-literal callee = an IMMEDIATELY-invoked package closure
          // (`var x = func(){...}()`), which RUNS at package init. No call
          // edge to the anonymous func itself, but DESCEND its body so real
          // qualified calls inside it (`os.Getwd`) are emitted (deep-review
          // go family final pass 2026-08-29 — previously dropped, measured
          // 12 MISSING on go-tools beyond the 60-file floor). Stored,
          // non-invoked closures are skipped by the func_literal guard above.
          if (fn.type === "func_literal") {
            for (let i = fn.namedChildCount - 1; i >= 0; i--) {
              const fc = fn.namedChild(i)
              if (fc) stack.push(fc)
            }
            continue
          }
          if (!leaf) {
            // #799 round: an UNNAMEABLE callee is not a reason to abandon the
            // subtree. resolveGoCallLeaf returns undefined for parenthesized,
            // index/generic-instantiation and PARSE-RECOVERY callees; the old
            // `continue` therefore pruned real code nested under debris. The
            // measured case (go-tools @full extent, the two `calls` MISSING
            // rows of slicesbackward.go): the pinned grammar's error recovery
            // wraps `func indexExprMethodCall(s []sync.Mutex) {...}` in
            // `call_expression` chains whose callee is another call_expression,
            // so `s[i].Lock()` / `s[i].Unlock()` were never reached while
            // `s[i].String()` twelve lines later was — the difference was
            // recovery luck, not source. No edge is claimed here (an unnamed
            // callee names no target); the walk descends, exactly like the
            // oracle's flat DFS, so nested real calls are found and nested
            // debris is judged by the same rules everywhere in the file.
            for (let i = node.namedChildCount - 1; i >= 0; i--) {
              const child = node.namedChild(i)
              if (child) stack.push(child)
            }
            continue
          }
          const qualified = fn.type === "selector_expression"
          const isCtor = leaf[0] === leaf[0].toUpperCase() && leaf[0] !== leaf[0].toLowerCase()
          // GO26 (round 5): the trailing `(isCtor && declared.has(leaf))` was a
          // dead disjunct — `declared.has(leaf)` already subsumes it, so it could
          // never be the reason an edge was emitted. `isCtor` is still computed
          // because the INSTANTIATES rule below is the one that consults it.
          const emit = !this.isGoBuiltin(leaf) && (qualified || dotImported || declared.has(leaf))
          // GOD12: the source is the DECLARATION that is doing the call, not the
          // `global` pseudo-source — `var re = regexp.MustCompile(...)` is work the
          // binding `re` exists to hold, and `re` is already a published symbol.
          // The dedupe key gains the source for the same reason: keyed on the leaf
          // alone, `var a = time.Second` and `var b = time.Second` collapsed into
          // one row and one of the two declarations vanished, which is the lost-row
          // half of the class GOD11 fixed on the declared-type side.
          const callSrc = this.resolveGoWorkSource(node)
          const callKey = `call:${callSrc}:${leaf}`
          if (emit && !emitted.has(callKey)) {
            emitted.add(callKey)
            // Same leaf-target claim as the function-body site (`goStdlibCallClaim`): the proof is
            // the import written in this file, not the shape of the leaf.
            const stdlibModule = this.goStdlibCallClaim(fn.text, leaf, symbols, stdlibQualifiers, ownPackageName)
            relationships.push({
              source: callSrc,
              target: leaf,
              type: ASTEngine.RelationshipType.Calls,
              confidence: 0.8,
              // the package-scope walk holds the callee node
              // directly — its LEAF's line, not the statement's.
              ...(this.nodeLine(this.goCalleeNameNode(fn)) ? { line_number: this.nodeLine(this.goCalleeNameNode(fn))! } : {}),
              metadata: {
                relationshipType: "go_package_scope_call",
                callExpression: fn.text,
                isPackageQualified: qualified,
                ...(stdlibModule !== null ? { isStdlib: true, stdlibPath: stdlibModule } : {}),
                ...this.goStdlibExternalClaim(fn.text, stdlibModule, stdlibQualifiers),
              },
            })
          }
          // Instantiates contract (family): ONLY PascalCase top-level
          // FUNCTION symbols — flag.String(...) must not instantiate->String
          // when a method String() exists (deep-review 2026-08-29, go-tools
          // @200 measured 2 UNEXPLAINED). ctorFns = top-level functions only.
          //
          // Same callee-shape guard as the other 0.6 site, for the same reason:
          // `ctorFns.has(leaf)` is a NAME test, so a receiver selector whose
          // field happens to share a top-level function's name passed it.
          //
          // THE SOURCE IS THE DECLARATION, SAME AS THE `calls` ROW BESIDE IT
          // (GOD12, carried to this site). The comment that used to stand here
          // claimed "a package-scope `var x = NewThing()` has no enclosing
          // declaration that could own the call" — that is FALSE, and the proof
          // is nine lines up: `resolveGoWorkSource(node)` answers `x` for that
          // very node and the `calls` row already uses it. The result was one
          // expression publishing two different sources — `calls Default ->
          // NewThing` and `instantiates global -> NewThing` at the same line —
          // and a consumer keying on source saw the declaration own the call and
          // a pseudo-source own the construction. The dedupe key gains the
          // source for the same reason the `calls` key did: keyed on the leaf
          // alone, two declarations constructing the same type collapsed into one
          // row and one of them vanished.
          const instSrc = callSrc
          const instKey = `inst:${instSrc}:${leaf}`
          if (isCtor && ctorFns.has(leaf) && this.isGoTopLevelFunctionCallee(fn, ownPackageName) && !emitted.has(instKey)) {
            emitted.add(instKey)
            relationships.push({
              source: instSrc,
              target: leaf,
              type: ASTEngine.RelationshipType.Instantiates,
              confidence: 0.6,
              ...(this.nodeLine(this.goCalleeNameNode(fn)) ? { line_number: this.nodeLine(this.goCalleeNameNode(fn))! } : {}),
              metadata: { relationshipType: "go_package_scope_instantiation", callExpression: fn.text },
            })
          }
        }
      }
      for (let i = node.namedChildCount - 1; i >= 0; i--) {
        const child = node.namedChild(i)
        if (child) stack.push(child)
      }
    }
  }

  /**
   * Go-Specific Pattern Analysis
   * Analyzes goroutines, channels, defer statements, and Go idioms
   */
  /**
   * Go composite-literal construction analysis. `Foo{...}`, `&Foo{...}` and
   * `pkg.Foo{...}` are Go's primary construction syntax — but before M37
   * #604 instantiates fired ONLY for NewXxx constructor calls, so struct
   * construction by literal was invisible to the graph (65,843 composite
   * literals across go-tools+terraform with zero construction edges). Rust
   * emits instantiates for struct literals (`Foo { ... }`), csharp for
   * `new Foo()` — this is family parity, not a new edge kind. Target is the
   * literal's type LEAF (dotted pkg.Foo -> Foo, matching the calls leaf
   * contract); source is the containing fn/method or "global" at package
   * scope. Slice/map/array literals carry a wrapper type child (not a named
   * type) and elided element literals have no type child — both are skipped
   * naturally by the type-child gate below.
   */
  /**
   * The NAMED type a composite literal's type node constructs, looking THROUGH the Go wrapper
   * types: `[]T{...}`, `[N]T{...}`, `map[K]V{...}`, `*T{...}` and `chan T{...}` all construct
   * (or require) T, and `pkg.T` inside them keeps its qualifier.
   *
   * WHY: the pass handled only a bare `type_identifier`, `qualified_type` or `generic_type` and
   * its comment declared that wrapper types "yield no named target" — so `[]Item{{...}}` published
   * NOTHING while `Item{...}` published a construction. Found by the oracle differential on
   * `go-tools/internal/refactor/inline/inline_test.go`, where `runTests(t, []testcase{...})` occurs
   * eight times and only the one direct `testcase{...}` had a row.
   *
   * A MAP literal constructs its KEY and VALUE types too, so both are returned; every other wrapper
   * yields the single element/named type.
   */
  private goCompositeLiteralTargets(typeNode: Node): Array<{ leaf: string; raw: string }> {
    const out: Array<{ leaf: string; raw: string }> = []
    const add = (n: Node | null | undefined): void => {
      if (!n) return
      if (n.type === "type_identifier") {
        const raw = String(n.text ?? "")
        // A PREDECLARED type is a primitive, not a declaration this graph names:
        // `map[string]Item{}` constructs Item, and its key `string` is not an edge.
        if (raw.length > 0 && raw !== "_" && !RealGoAnalyzer.GO_PREDECLARED_TYPES.has(raw)) out.push({ leaf: raw, raw })
      } else if (n.type === "qualified_type") {
        const raw = String(n.text ?? "")
        const dot = raw.lastIndexOf(".")
        const leaf = dot !== -1 ? raw.slice(dot + 1) : raw
        if (leaf.length > 0) out.push({ leaf, raw })
      } else if (n.type === "generic_type") {
        add(n.namedChildCount > 0 ? n.namedChild(0) : null)
      } else if (n.type === "pointer_type" || n.type === "slice_type" || n.type === "array_type" || n.type === "channel_type") {
        // `[N]T` carries the length as an expression child; the element type is the last named child.
        const kids: Node[] = []
        for (let i = 0; i < n.namedChildCount; i++) { const c = n.namedChild(i); if (c) kids.push(c) }
        add(kids.length > 0 ? kids[kids.length - 1] : null)
      } else if (n.type === "map_type") {
        for (let i = 0; i < n.namedChildCount; i++) add(n.namedChild(i))
      }
    }
    add(typeNode)
    return out
  }

  private analyzeGoCompositeLiteralConstruction(
    rootNode: Node,
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[] = [],
    stdlibQualifiers: Map<string, string> = new Map(),
  ) {
    const ownPackageName = this.goOwnPackageName(rootNode)
    const stack: Node[] = [rootNode]
    const seen = new Set<string>()
    while (stack.length > 0) {
      const node = stack.pop()!
      // A GRAMMAR error region is not evidence of a construction. The pinned
      // tree-sitter-go errors on two legal constructs — a package-scope generic
      // function VALUE (`var _ = slices.Backward[[]int]`) and a method whose
      // receiver is an instantiated generic type (`func (Either[A, B]) A() A`)
      // — and error RECOVERY re-reads the following declaration's text as a
      // composite literal: for `func caller(s []int) {` it produced
      // `composite_literal "s []int) { _ = s }"` and this pass published
      // `instantiates -> s`, i.e. a construction edge to a NAME the source
      // never constructs (and named after a parameter). The oracle mirrored the
      // same fabrication from the same broken tree, so the differential agreed
      // with it. Neither side derives construction from an ERROR subtree now.
      if (node.type === "ERROR" || node.isMissing) continue
      // Package-scope stored-closure contract (mirrors
      // analyzeGoPackageScopeCalls and the oracle): a func_literal that is
      // NOT immediately invoked AND has no enclosing function/method is a
      // stored package template (`var factory = func(){ &Result{} }`) that
      // does not statically run at init — composite literals inside it are
      // not statically construction. Local closures inside bodies keep the
      // enclosing fn as source (findContainingGoFunction succeeds).
      if (
        node.type === "func_literal" &&
        node.parent?.type !== "call_expression" &&
        !this.findContainingGoFunction(node)
      ) {
        continue
      }
      if (node.type === "composite_literal") {
        const typeNode = node.childForFieldName("type") ?? (node.namedChildCount > 0 ? node.namedChild(0) : undefined)
        const targets = typeNode ? this.goCompositeLiteralTargets(typeNode) : []
        // One construction row per NAMED type the literal's type node reaches. A bare `Item{...}`
        // yields one; `[]Item{...}`, `[N]Item{...}`, `map[K]V{...}`, `*Item{...}` and
        // `chan Item` yield their element/key/value types. The ELIDED inner literal
        // (`[]Item{{...}}`) still yields Item, because the OUTER type node names it.
        // Builtin-guard: a composite literal cannot construct a predeclared type.
        for (const { leaf: target, raw: qualifiedRaw } of targets) {
          if (!target || this.isGoBuiltin(target)) continue
          const src = this.resolveGoWorkSource(node)
          // KEY PER SITE, not per (source, target): the lane's other passes dedupe by name, but a
          // function that builds `[]Item{...}` on four different lines has four real constructions,
          // and collapsing them to one row also collapsed their line numbers to the first. The
          // at-a-line term keeps every site while still suppressing a genuine re-visit of the same
          // node (the walker can reach one literal through more than one path).
          const at0 = this.nodeLine(typeNode)
          const key = `${src}.${target}@${at0 ?? 0}`
          if (!seen.has(key)) {
            seen.add(key)
            // The constructed type is written `pkg.Type`; when `pkg` is a stdlib package this file
            // imports, the construction names a stdlib declaration and can say so on a LEAF target.
            const stdlibModule = qualifiedRaw !== undefined
              ? this.goStdlibTypeClaim(qualifiedRaw, target, symbols, stdlibQualifiers, ownPackageName)
              : null
            relationships.push({
              source: src,
              target,
              type: ASTEngine.RelationshipType.Instantiates,
              confidence: 0.8,
              // the constructed TYPE's line.
              ...(this.nodeLine(typeNode) ? { line_number: this.nodeLine(typeNode)! } : {}),
              metadata: {
                relationshipType: "go_composite_literal_construction",
                isConstructor: true,
                ...(qualifiedRaw !== undefined ? { qualifiedType: qualifiedRaw } : {}),
                ...(stdlibModule !== null ? { isStdlib: true, stdlibPath: stdlibModule } : {}),
                ...(qualifiedRaw !== undefined
                  ? this.goStdlibExternalClaim(qualifiedRaw, stdlibModule, stdlibQualifiers)
                  : {}),
              },
            })
          }
        }
      }
      for (let i = node.namedChildCount - 1; i >= 0; i--) {
        const child = node.namedChild(i)
        if (child) stack.push(child)
      }
    }
  }

  /**
   * Go-Specific Pattern Analysis
   * Analyzes goroutines, channels, defer statements, and Go idioms
   */
  private analyzeGoSpecificPatterns(
    rootNode: Node,
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
  ) {
    // GO3: dot-import leniency for goroutine/defer callees.
    const dotImported = this.hasGoDotImport(rootNode)
    // Dedup against calls edges already emitted by analyzeGoFunctionCalls
    // (qualified_calls includes call_expressions inside go/defer bodies) —
    // goroutine/defer spawns are calls, one edge per (source, target) pair.
    const emittedCalls = new Set<string>()
    for (const r of relationships) {
      if ((r.type || r.relationshipType || "") === ASTEngine.RelationshipType.Calls) {
        emittedCalls.add(`${r.source}->${r.target}`)
      }
    }
    // Channel-op dedup (GOD8): one row per (fn, channel, direction).
    const emittedChannelUses = new Set<string>()

    const stack = [rootNode]
    while (stack.length > 0) {
      const node = stack.pop()!
      if (node.type === "go_statement") {
        const functionCall = this.extractGoRoutineFunction(node)
        // Drop unresolvable bare closure-var goroutines (see
        // isGoResolvableCallTarget): `go done()` where done is a local func
        // var is not a static call to a declared symbol.
        if (functionCall && this.isGoResolvableCallTarget(functionCall, symbols, dotImported)) {
          // GO3: dot-import leniency must not resurrect builtins (`go len()`
          // is nonsense) — builtins stay excluded on both sides.
          if (this.isGoBuiltin(functionCall.split(".").pop() ?? functionCall)) {
            continue
          }
          const containingFunction = this.findContainingGoFunction(node)
          if (containingFunction && !emittedCalls.has(`${containingFunction}->${functionCall}`)) {
            emittedCalls.add(`${containingFunction}->${functionCall}`)
            relationships.push({
              source: containingFunction,
              target: functionCall,
              type: ASTEngine.RelationshipType.Calls,
              confidence: 0.9,
              // the callee leaf of the `go` statement.
              ...(this.nodeLine(this.goStatementCalleeNode(node)) ? { line_number: this.nodeLine(this.goStatementCalleeNode(node))! } : {}),
              metadata: {
                relationshipType: "go_goroutine",
                isAsynchronous: true,
                pattern: "goroutine_spawn",
              },
            })
          }
        }
      }

      // Channel send/receive/select ops (M37 #604 wave-3 ruling GOD8): emit
      // a DEDUPED uses edge to the channel target with send/receive
      // direction, and ONLY when the operand resolves to a DECLARED channel:
      // a bare package-scope var/const OR a member selector (leaf = field
      // name). The pre-fix handler pushed the raw operand text with no
      // dedup, fabricating 79 duplicate rows and garbage targets at corpus
      // scale: member channels (`h.jobs <- v`) as dotted `h.jobs`, method-
      // result channels (`<-ctx.Done()`) as `ctx.Done()`, and bare
      // LOCAL/param channels (`c <- v`) as `c` — LocalsAreNotSymbols, so a
      // local name is not a valid relationship target (same resolvability
      // gate the goroutine/defer branches apply via
      // isGoResolvableCallTarget). Measured go-tools+terraform 3,924 files:
      // 156 selector / 160 bare / 169 call operands, of which only 27 bare
      // identifiers name a package-scope var.
      //
      // Parse shapes (probe-verified 2026-09): a select/communication_case
      // WRAPS its inner send_statement/receive_statement (case <-c: is
      // communication_case > receive_statement > unary_expression), so
      // handling send_statement/receive_statement/unary-receive alone covers
      // select cases — no separate communication_case branch (the pre-fix
      // double-counted via both). Dedup per (fn, channel, direction) so two
      // sends on one channel collapse to one row.
      if (node.type === "send_statement" || node.type === "receive_statement" || this.isGoReceiveExpression(node)) {
        const channelVar = this.extractGoChannelVariable(node)
        // GOD9 (M37 #604, round 6): the gate used to be
        // `channelVar && containingFunction && ...`, and `containingFunction` is
        // undefined for a FUNC LITERAL — so a channel read inside a closure was
        // DROPPED by this pass while the selector/identifier read passes
        // published the same physical read as `global -> <target>`. The lane
        // disagreed with ITSELF on one read: `uses` coverage was 100% only
        // because the truth was written to mirror the drop. The two corpus
        // rows it cost are `var _ = func() int { ... case <-c: ... }` in
        // go/analysis/passes/unreachable/testdata/src/a/a.go (lines 1611 and
        // 1621), where `c` is a package var and the read is unambiguous. The
        // fix is the `global` fallback the read passes already use, not a new
        // naming scheme: `findContainingGoFunction` returns undefined only when
        // the read has no named owner at all — file scope, a blank-identifier
        // var (`var _ = func(){ ... }`), or a func literal that is a call
        // argument or a return value. A func literal that initializes a NAMED
        // PACKAGE-SCOPE var answers the var's name, so a read inside one is no
        // longer a pseudo-source (go/closure-package-scope pins it).
        const containingFunction = this.findContainingGoFunction(node) ?? "global"
        if (channelVar && (channelVar.member || this.isGoDeclaredPackageVar(channelVar.name, symbols))) {
          const isSend = node.type === "send_statement"
          const key = `${containingFunction}->${channelVar.name}->${isSend ? "send" : "receive"}`
          if (!emittedChannelUses.has(key)) {
            emittedChannelUses.add(key)
            relationships.push({
              source: containingFunction,
              target: channelVar.name,
              type: ASTEngine.RelationshipType.Uses,
              confidence: 0.8,
              // the send/receive statement's line.
              ...(this.nodeLine(node) ? { line_number: this.nodeLine(node)! } : {}),
              metadata: {
                relationshipType: "go_channel_operation",
                operationType: isSend ? "send" : "receive",
                pattern: "channel_communication",
              },
            })
          }
        }
      }

      if (node.type === "defer_statement") {
        const deferredFunction = this.extractDeferredFunction(node)
        const containingFunction = this.findContainingGoFunction(node)
        // Drop unresolvable bare closure-var defers (see
        // isGoResolvableCallTarget): `defer release()` where release is a
        // local func var is not a static call to a declared symbol.
        // GO3: builtins stay excluded under dot-import leniency.
        if (deferredFunction && this.isGoResolvableCallTarget(deferredFunction, symbols, dotImported) && !this.isGoBuiltin(deferredFunction.split(".").pop() ?? deferredFunction) && containingFunction && !emittedCalls.has(`${containingFunction}->${deferredFunction}`)) {
          emittedCalls.add(`${containingFunction}->${deferredFunction}`)
          relationships.push({
            source: containingFunction,
            target: deferredFunction,
            type: ASTEngine.RelationshipType.Calls,
            confidence: 0.9,
            // the callee leaf of the `defer` statement.
            ...(this.nodeLine(this.goStatementCalleeNode(node)) ? { line_number: this.nodeLine(this.goStatementCalleeNode(node))! } : {}),
            metadata: {
              relationshipType: "go_defer",
              isDeferred: true,
              pattern: "defer_cleanup",
            },
          })
        }
      }

      for (let i = node.namedChildCount - 1; i >= 0; i--) {
        const child = node.namedChild(i)
        if (child) stack.push(child)
      }
    }
  }

  /**
   * GO1: bare-identifier value reads. Every bare `identifier` that names a
   * file-visible VALUE (package-scope var/const/func) is a Uses edge, with:
   * -walked with a lexical scope stack (function/method/func-literal
   *  params+receivers bind at entry; block/short-var/var/range/for/if-init/
   *  select-assign/type-switch-guard bindings bind in walk order, so reads
   *  before any binding still resolve outward — C-family flow discipline);
   * - declaration positions never read (entity names via first-identifier
   *  rule; composite-literal struct keys skipped; labels/package/import
   *  paths/blank `_` excluded);
   * - call callees (span-matched; generic/index wrappers climbed),
   *  member leaves (selector path owns them; objects stay readable),
   *  qualified non-leaves, channel operands (channel pass owns them),
   *  assignment/inc/dec LHS writes, go/defer callees all excluded;
   * - resolvability required: unknown names (std/dot-imported/external)
   *  stay silent — no junk edges.
   */
  /**
   * Type arguments of the builtins `new` and `make` — a TYPE named in EXPRESSION position.
   *
   * WHY THIS IS A REFERENCE AND NOT A CALL. `new(T)` reads T; it does not call T. The
   * callee is the builtin `new`, which the lane deliberately does not publish as a call
   * (builtin leaves are filtered). So the dispatch is not a `calls` edge, and the only
   * fact left is that the enclosing declaration USES the type T — a `references` row,
   * the same label the lane already uses for a declared type named in type position.
   *
   * SHAPE. tree-sitter-go types `new(Thing)` as a plain `call_expression` whose
   * `arguments` holds one `type_identifier`, and `make(MSet)` the same. `make([]T, 0)`
   * and `make(map[K]V)` put a composite type node there instead, whose own element
   * types are the DECLARATION pass's business (they are type positions) — so only a
   * bare `type_identifier` (one name) or a `qualified_type` (pkg.T) is taken here, and
   * a composite node is left alone rather than mined for extra rows.
   *
   * SOURCE is the enclosing function/method via the same resolver the other expression
   * surfaces use, so a package-scope `var x = new(T)` attributes to the `global`
   * pseudo-source exactly like every other package-scope call site — consistency with
   * the rest of the lane, not a new rule.
   */
  private analyzeGoBuiltinTypeArguments(
    rootNode: Node,
    relationships: ASTEngine.UniversalRelationship[],
  ): void {
    const BUILTIN_TYPE_CTORS = new Set(["new", "make"])
    const seen = new Set<string>()

    // Collect the NAMES a TYPE node reaches: a bare `type_identifier` is one name, a
    // `qualified_type` is `pkg.Name` (leaf + full spelling), and a composite
    // (`*T`, `[]T`, `map[K]V`, `func(T)`, `interface{...}`) is walked so its inner named
    // types are reached too — because in a type ASSERTION or a type SWITCH the whole
    // type is the operand, so `case []Thing:` genuinely reads `Thing`.
    const collectTypeLeaves = (n: Node, out: Array<{ leaf: string; raw: string }>): void => {
      if (n.type === "type_identifier") {
        const raw = String(n.text ?? "")
        // A predeclared type is a primitive, not a declaration this graph can name.
        if (raw.length > 0 && raw !== "_" && !RealGoAnalyzer.GO_PREDECLARED_TYPES.has(raw)) out.push({ leaf: raw, raw })
        return
      }
      if (n.type === "qualified_type") {
        const raw = String(n.text ?? "")
        const leaf = raw.lastIndexOf(".") !== -1 ? raw.slice(raw.lastIndexOf(".") + 1) : raw
        if (leaf.length > 0) out.push({ leaf, raw })
        return
      }
      // A hole from error recovery has no text and no children worth reading.
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) collectTypeLeaves(c, out)
      }
    }

    const emit = (source: Node, typeNode: Node, construct: string, extra: Record<string, unknown>): void => {
      const leaves: Array<{ leaf: string; raw: string }> = []
      collectTypeLeaves(typeNode, leaves)
      for (const { leaf, raw } of leaves) {
        const src = this.resolveGoWorkSource(source)
        const key = `${src}|${leaf}|${raw}`
        if (seen.has(key)) continue
        seen.add(key)
        const at = this.nodeLine(typeNode) ?? this.nodeLine(source)
        relationships.push({
          source: src,
          target: leaf,
          type: ASTEngine.RelationshipType.References,
          confidence: 0.95,
          ...(at ? { line_number: at } : {}),
          metadata: {
            relationshipType: construct,
            ...extra,
            ...(raw !== leaf ? { qualifiedType: raw } : {}),
            // THE SAME FIX AS THE DECLARATION-POSITION EMIT ABOVE, for this second emission path.
            // `qualifiedType` is written only when the use is spelled `pkg.Type`; an UNQUALIFIED use
            // (`K`, `S`, `ServerError`, `*ObjectList`) recorded no shape at all, so a downstream
            // reader could not distinguish "no shape recorded" from "no shape exists". MEASURED:
            // 17 of 72 type-reference rows on three corpus files carried no expression field, and
            // every one of them is this path (go_type_argument, go_type_assertion,
            // go_type_switch_case, go_builtin_type_argument).
            ...(raw.length > 0 ? { typeExpression: raw } : {}),
            reasonCode: "type_named_in_expression_position_read_as_a_leaf",
            bindReason: "type_named_in_expression_position_read_as_a_leaf",
          },
        })
      }
    }

    // Which child of a `type_case` is the TYPE? The grammar puts the type node first and
    // an optional `assignment_statement` after it; `default:` has no type child at all, and
    // `case nil:` carries a bare `nil` identifier — neither is a type use, so both fall
    // through because `nil` is not a `type_identifier`.
    const TYPE_NODE_TYPES = new Set([
      "type_identifier", "qualified_type", "pointer_type", "slice_type", "array_type",
      "map_type", "channel_type", "function_type", "interface_type", "struct_type",
      "generic_type", "type_instantiation_expression", "parenthesized_type",
    ])

    const stack: Node[] = [rootNode]
    while (stack.length > 0) {
      const node = stack.pop()!
      if (node.type === "call_expression") {
        const fn = node.childForFieldName("function")
        const args = node.childForFieldName("arguments")
        // The callee must be the BARE builtin, never `pkg.new` / a method named `New`.
        if (fn && fn.type === "identifier" && BUILTIN_TYPE_CTORS.has(fn.text) && args) {
          const first = args.namedChild(0)
          // ANY type node, not just a bare name: `make([]Wset, n)` names `Wset` and published
          // nothing while the branch required `type_identifier`/`qualified_type`. Found on
          // goyacc's `wsets = make([]Wset, nnonter+WSETINC)`. Composite nodes are WALKED
          // (the same collector the assertion and case branches use), so the element types of a
          // slice/map/chan/allocation are reached; predeclared types are filtered in the walker.
          if (first && TYPE_NODE_TYPES.has(first.type)) {
            emit(node, first, "go_builtin_type_argument", { builtin: fn.text })
          }
        }
      }
      // A TYPE ASSERTION `x.(*T)` — the type is a real use of T.
      else if (node.type === "type_assertion_expression") {
        const last = node.namedChild(node.namedChildCount - 1)
        if (last && TYPE_NODE_TYPES.has(last.type)) emit(node, last, "go_type_assertion", {})
      }
      // A TYPE SWITCH case `case *T:` — one row per named type in the case's type node.
      else if (node.type === "type_case") {
        // A case may name SEVERAL types: `case *A, *B, *C:` is one `type_case` with three type
        // children. Reading only `namedChild(0)` published the first and silently dropped the
        // rest — found on `go/ssa/interp/value.go:437`
        // (`case *ssa.Function, *ssa.Builtin, *closure:`), where `Builtin` reached the oracle
        // and not the analyzer. Every type child is a use, so every type child is read; the
        // clause's optional `expression_list`/`assignment_statement` is not a type node and
        // falls through the guard.
        for (let i = 0; i < node.namedChildCount; i++) {
          const c = node.namedChild(i)
          if (c && TYPE_NODE_TYPES.has(c.type)) emit(node, c, "go_type_switch_case", {})
        }
      }
      for (let i = node.namedChildCount - 1; i >= 0; i--) {
        const c = node.namedChild(i)
        if (c) stack.push(c)
      }
    }
  }

  /**
   * Every name BOUND anywhere inside a function: parameters, the receiver, generic type
   * parameters, `:=` targets, `var`/`const` spec names, range targets and type-switch
   * scrutinee bindings. Used by the bare-call resolver to keep a call to a LOCAL binding out
   * of the graph while letting a call to a sibling-file package function through.
   *
   * CONSERVATIVE BY DESIGN: this is a flat set for the whole function, not a position-sensitive
   * stack. A name bound in one branch suppresses the bare-call edge in every branch. That can
   * only ever MISS an edge (a sibling-file call whose name is also a local elsewhere in the same
   * body); it can never fabricate one, and fabrication is the failure this lane must not have.
   */
  private collectGoBoundNames(functionNode: Node): Set<string> {
    const names = new Set<string>()
    const bindIdentifiersUnder = (root: Node): void => {
      const walk: Node[] = [root]
      while (walk.length > 0) {
        const m = walk.pop()!
        if (m.type === "identifier" && m.text !== "_") names.add(String(m.text))
        for (let i = 0; i < m.namedChildCount; i++) {
          const c = m.namedChild(i)
          if (c) walk.push(c)
        }
      }
    }
    const walk: Node[] = [functionNode]
    while (walk.length > 0) {
      const n = walk.pop()!
      switch (n.type) {
        // Parameters, receivers and generic type parameters all live in one of these lists.
        // Binding every identifier under them is deliberate: an unnamed parameter's type
        // identifier is a type, and over-binding it can only suppress an edge.
        case "parameter_list":
        case "type_parameter_list":
          bindIdentifiersUnder(n)
          break
        case "short_var_declaration": {
          const left = n.childForFieldName("left") ?? (n.namedChildCount > 0 ? n.namedChild(0) : null)
          if (left) bindIdentifiersUnder(left)
          break
        }
        case "var_spec":
        case "const_spec":
          for (let i = 0; i < n.namedChildCount; i++) {
            const c = n.namedChild(i)
            if (c && c.type === "identifier" && c.text !== "_") names.add(String(c.text))
          }
          break
        case "range_clause": {
          // Every child except the LAST (the ranged-over expression) binds.
          for (let i = 0; i < n.namedChildCount - 1; i++) {
            const c = n.namedChild(i)
            if (c) bindIdentifiersUnder(c)
          }
          break
        }
        case "type_switch_statement":
          // `switch t := x.(type)` binds only when a scrutinee follows the expression list.
          if (n.namedChildCount > 2) {
            const first = n.namedChild(0)
            if (first) bindIdentifiersUnder(first)
          }
          break
        default:
          break
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) walk.push(c)
      }
    }
    return names
  }

  /**
   * Type ARGUMENTS of an explicit instantiation written in EXPRESSION position.
   *
   * `is[*Named](t)` and `Box[int]{...}` both carry a `type_arguments` child under a
   * `generic_type`. The lane published the CALL (or the construction) but never the fact that
   * the expression NAMES those types, so `Named` and `int` were absent from the graph
   * entirely. Found by the oracle differential; the oracle's "every type_identifier outside a
   * qualified_type is a reference" rule expects a row for each argument.
   *
   * Declaration-position arguments (`var x Box[int]`, `type T = Box[int]`) are NOT this pass's
   * business — `extractDeclaredTypeRefs` already walks type nodes there. The guard below skips
   * any `generic_type` with an enclosing `type_spec`, so the two passes cannot double-emit.
   */
  private analyzeGoTypeArgumentUses(
    rootNode: Node,
    relationships: ASTEngine.UniversalRelationship[],
  ): void {
    const seen = new Set<string>()
    const collect = (n: Node, out: string[]): void => {
      if (n.type === "type_identifier" || n.type === "qualified_type") {
        const raw = String(n.text ?? "")
        const dot = raw.lastIndexOf(".")
        const leaf = dot !== -1 ? raw.slice(dot + 1) : raw
        if (leaf.length > 0 && leaf !== "_" && !RealGoAnalyzer.GO_PREDECLARED_TYPES.has(leaf) && !out.includes(leaf)) {
          out.push(leaf)
        }
        return
      }
      if (n.type === "generic_type") {
        // A nested instantiation: its base is a type too, so read it as well as its arguments.
        const base = n.namedChildCount > 0 ? n.namedChild(0) : null
        if (base) collect(base, out)
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) collect(c, out)
      }
    }
    const stack: Node[] = [rootNode]
    while (stack.length > 0) {
      const node = stack.pop()!
      // EXPRESSION POSITION ONLY. A `generic_type` in a TYPE position belongs to the declaration
      // pass: `type Box[T any] struct{...}` (the `Box[T]` is the declared name, and `T` there is
      // the type PARAMETER), `func f(x Box[string])` (a parameter type), a struct field type, a
      // result type. Reading those here published `references Box -> T` for a type parameter that
      // is not a use of anything — which is also why the `global` count and the dangling rate
      // jumped when this pass first ran. The enclosing-node test is the cheap, exact discriminator.
      const t = node.parent?.type
      const inTypePosition =
        t === "type_spec" || t === "type_parameter_list" || t === "type_parameter_declaration" ||
        t === "parameter_declaration" || t === "field_declaration" ||
        t === "type_arguments" || t === "type_declaration"
      if (node.type === "generic_type" && !inTypePosition) {
        const args = node.childForFieldName("type_arguments")
        if (args) {
          const names: string[] = []
          collect(args, names)
          const src = this.resolveGoWorkSource(node)
          // The type-argument LIST's own text is the shape: `Box[string]` -> `[string]`. Recorded
          // once per list rather than per leaf, because every leaf in this list was written as part
          // of the same expression — the third emission path needing the fix (17 rows measured on
          // three corpus files, all of them this or the assertion/switch path).
          const argListText = String(args.text ?? "")
          for (const leaf of names) {
            const key = `${src}|${leaf}|arg`
            if (seen.has(key)) continue
            seen.add(key)
            const at = this.nodeLine(node)
            relationships.push({
              source: src,
              target: leaf,
              type: ASTEngine.RelationshipType.References,
              confidence: 0.95,
              ...(at ? { line_number: at } : {}),
              metadata: {
                relationshipType: "go_type_argument",
                ...(argListText.length > 0 ? { typeExpression: argListText } : {}),
                reasonCode: "type_argument_of_an_instantiation_read_as_a_leaf",
                bindReason: "type_argument_of_an_instantiation_read_as_a_leaf",
              },
            })
          }
        }
      }
      for (let i = node.namedChildCount - 1; i >= 0; i--) {
        const c = node.namedChild(i)
        if (c) stack.push(c)
      }
    }
  }

  private analyzeGoBareIdentifierUses(
    rootNode: Node,
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
  ): void {
    const fileValues = new Set<string>()
    for (const s of symbols) {
      if (
        !s.ownerName &&
        (s.kind === ASTEngine.SymbolKind.Variable ||
          s.kind === ASTEngine.SymbolKind.Constant ||
          s.kind === ASTEngine.SymbolKind.Function)
      ) {
        fileValues.add(s.name)
      }
    }
    // Package identifiers this file's import declarations bind. They are not reads of a
    // project value — a bare `fmt` is the import itself, not a use of a declaration — and
    // the qualified form (`fmt.Println`) is already excluded by the qualified-ancestor
    // gate. This closes the bare form so the cross-file branch below cannot fabricate it.
    const importBoundNames = new Set<string>()
    {
      const importWalk: Node[] = [rootNode]
      while (importWalk.length > 0) {
        const n = importWalk.pop()!
        if (n.type === "import_spec") {
          const nameNode = n.childForFieldName("name")
          const pathNode = n.childForFieldName("path")
          if (nameNode) {
            if (nameNode.text !== "_" && nameNode.text !== ".") importBoundNames.add(nameNode.text)
          } else if (pathNode) {
            const specifier = this.stripQuotedString(pathNode.text)
            const segments = specifier.split("/")
            const leaf = segments[segments.length - 1]
            if (leaf) importBoundNames.add(leaf)
          }
          continue
        }
        for (let i = n.namedChildCount - 1; i >= 0; i--) {
          const c = n.namedChild(i)
          if (c) importWalk.push(c)
        }
      }
    }
    const emitted = new Set<string>()
    interface ScopeFrame {
      names: Set<string>
    }
    const scopeStack: ScopeFrame[] = []
    const isShadowed = (name: string): boolean => {
      for (let i = scopeStack.length - 1; i >= 0; i--) {
        if (scopeStack[i].names.has(name)) return true
      }
      return false
    }
    // A bare read whose name is declared in a SIBLING file of the same package. The
    // analyzer is per-file (`analyze(rootNode, content, filePath)` has no package
    // context), so it cannot VERIFY that declaration; what it can do is stop discarding
    // the read. Every exclusion the same-file branch below enforces still applies; this
    // adds only the two things a per-file analyzer can know for certain — Go's
    // predeclared names and this file's own import bindings — plus the existing
    // local-scope gate. The published row is the documented LEAF at an
    // out-of-scope-declaration confidence, and the reason table names the gap:
    // `used_identifier_recorded_as_a_leaf_whose_declaring_file_is_out_of_scope`.
    const isCrossFileValueRead = (name: string): boolean =>
      !fileValues.has(name) &&
      !GO_PREDECLARED_VALUES.has(name) &&
      !GO_PREDECLARED_BUILTINS.has(name) &&
      !RealGoAnalyzer.GO_PREDECLARED_TYPES.has(name) &&
      !importBoundNames.has(name)
    // GO1 (fix campaign P1-2): a parameter NAME inside a
    // parameter_declaration / variadic_parameter_declaration is a BINDING, not a
    // value read. Function-declaration parameters are already bound by the GO10
    // frame pass below and cannot reach this branch; a function TYPE declaration
    // (`exec func(args []string, s *Session) error`) has no frame, so without
    // this guard its parameter names were published as cross-file value reads
    // (measured: 56 fabricated rows over bettercap session/, e.g. args/s/
    // newValue/format). Only the leading identifier children are the param
    // NAMES; a type-position identifier (`[N]int` in a param type) is untouched.
    const isParameterNameOccurrence = (node: Node): boolean => {
      const p = node.parent
      if (!p) return false
      if (p.type !== "parameter_declaration" && p.type !== "variadic_parameter_declaration") return false
      for (let i = 0; i < p.namedChildCount; i++) {
        const c = p.namedChild(i)
        if (!c) continue
        if (c.id === node.id) return true
        if (c.type !== "identifier") break
      }
      return false
    }
    // Bind every bare identifier under `node`, except inside nested calls,
    // composite literals and func literals (their identifiers read or
    // belong to inner scopes) and blank `_`.
    const bindNamesUnder = (node: Node, frame: ScopeFrame): void => {
      const walk: Node[] = [node]
      while (walk.length > 0) {
        const m = walk.pop()!
        if (m !== node && (m.type === "call_expression" || m.type === "composite_literal" || m.type === "func_literal")) {
          continue
        }
        if (m.type === "identifier" && m.text !== "_") frame.names.add(m.text)
        for (let i = m.namedChildCount - 1; i >= 0; i--) {
          const c = m.namedChild(i)
          if (c) walk.push(c)
        }
      }
    }
    // Parameters (and method receivers): bind the identifiers of each
    // parameter_declaration / variadic_parameter_declaration.
    //
    // GO10 (second review): bind the leading NAME identifiers only, not
    // the whole subtree. Go params are names-first (`a, b int` binds a
    // AND b), so everything before the first type-ish child is a name —
    // but an array length (`a [N]int`) or any type-position identifier is
    // a VALUE read, not a binding (probe: `f(a [N]int)` with file const N
    // suppressed the genuine `return N` read). Types are usually
    // type_identifier-typed (auto-skipped), but array lengths and similar
    // are bare identifiers. Unnamed params (`f(int, string)`) bind nothing.
    const bindParamsOf = (declNode: Node | null, frame: ScopeFrame): void => {
      if (!declNode) return
      const seen: Node[] = [declNode]
      while (seen.length > 0) {
        const m = seen.pop()!
        if (m.type === "parameter_declaration" || m.type === "variadic_parameter_declaration") {
          for (let i = 0; i < m.namedChildCount; i++) {
            const c = m.namedChild(i)
            if (!c) continue
            if (c.type === "identifier") {
              if (c.text !== "_") frame.names.add(c.text)
            } else {
              break
            }
          }
          continue
        }
        for (let i = m.namedChildCount - 1; i >= 0; i--) {
          const c = m.namedChild(i)
          if (c) seen.push(c)
        }
      }
    }
    // Keyed-element struct keys (`Point{X: y}`) never read; map-literal
    // variable keys are the documented residual (shapes identical).
    //
    // GO11 (second review): the shapes are NOT identical — a keyed element
    // belongs to the nearest composite literal, and that literal's TYPE
    // tells struct keys (field names, never read) from map keys (key
    // EXPRESSIONS, genuinely read: `map[Color]int{Red: 1}` reads Red).
    // Probe-verified missing pair on both... (uses is uncompared for go,
    // so the lane cannot see it — fixtures gate it). Elided inner
    // literals (`[]Point{{X: 1}}`) and non-map literals stay silent
    // (conservative = old behavior).
    const isCompositeKey = (node: Node): boolean => {
      let cur: Node | null = node.parent
      let keyed: Node | null = null
      while (cur) {
        if (cur.type === "keyed_element") {
          const first = cur.namedChildCount > 0 ? cur.namedChild(0) : null
          if (first && node.startIndex >= first.startIndex && node.endIndex <= first.endIndex) {
            keyed = cur
            break
          }
          return false
        }
        if (
          cur.type === "composite_literal" || cur.type === "call_expression" ||
          cur.type === "field_declaration" || cur.type === "function_declaration" ||
          cur.type === "method_declaration" || cur.type === "block"
        ) return false
        cur = cur.parent
      }
      if (!keyed) return false
      cur = keyed.parent
      while (cur) {
        if (cur.type === "composite_literal") {
          for (let i = 0; i < cur.namedChildCount; i++) {
            const c = cur.namedChild(i)
            if (c && c.type === "map_type") return false
          }
          return true
        }
        if (
          cur.type === "call_expression" || cur.type === "field_declaration" ||
          cur.type === "function_declaration" || cur.type === "method_declaration" ||
          cur.type === "block"
        ) return true
        cur = cur.parent
      }
      return true
    }
    // Channel operands belong to the channel-op pass (leaf + direction).
    const isChannelOperand = (node: Node): boolean => {
      let cur: Node | null = node.parent
      let steps = 0
      while (cur && steps < 4) {
        if (cur.type === "send_statement") {
          const ch = cur.childForFieldName("channel")
          return !!ch && node.startIndex >= ch.startIndex && node.endIndex <= ch.endIndex
        }
        if (cur.type === "unary_expression") {
          const op = cur.child(0)
          if (op && op.type === "<-") return true
        }
        if (cur.type === "receive_statement" || cur.type === "communication_case") return true
        if (
          cur.type === "call_expression" || cur.type === "field_declaration" ||
          cur.type === "function_declaration" || cur.type === "method_declaration" ||
          cur.type === "block" || cur.type === "expression_list"
        ) return false
        cur = cur.parent
        steps++
      }
      return false
    }
    const isCallCallee = (node: Node): boolean => {
      let top: Node = node
      let p: Node | null = node.parent
      while (p && (p.type === "index_expression" || p.type === "generic_type")) {
        top = p
        p = p.parent
      }
      if (!p || p.type !== "call_expression") return false
      const fnField = p.childForFieldName("function")
      if (fnField) return fnField.startIndex === top.startIndex && fnField.endIndex >= top.endIndex
      const first = p.namedChild(0)
      return !!first && first.startIndex === top.startIndex && first.endIndex >= top.endIndex
    }
    // GO9 (second review): assignment LHS is a WRITE — but EVERY side of
    // every assignment wraps in expression_list (`a = 1` is
    // assignment > [expression_list[a], expression_list[1]]), so the old
    // direct-parent check never fired and every written name leaked as a
    // use whenever it resolved (probe: `a, b = 1, 2` with no reads at all
    // emitted f->a, f->b). Climb through expression_lists only: landing in
    // the FIRST child subtree of an assignment_statement is a write;
    // stopping anywhere else (index/call/selector/unary = a genuine read
    // like `arr[i]`, `*p`, `s.f`) is not. `=` and `+=` are both writes
    // (family parity with the selector pass, which got this gate in S1).
    // F6 note: go has no `compound_assignment_statement` node — `a += 1`
    // and `a = 1` are both `assignment_statement` (operator is anonymous).
    const isAssignLhsWrite = (node: Node): boolean => {
      let cur: Node | null = node
      let p: Node | null = node.parent
      while (p && p.type === "expression_list") {
        const gp = p.parent
        if (gp && gp.type === "assignment_statement") {
          const lhs = gp.namedChild(0)
          return !!lhs && cur.startIndex >= lhs.startIndex && cur.endIndex <= lhs.endIndex
        }
        cur = p
        p = p.parent
      }
      return false
    }
    const isEntityName = (node: Node): boolean => {
      const p = node.parent
      if (!p) return false
      if (
        p.type === "function_declaration" || p.type === "method_declaration" ||
        p.type === "type_spec" || p.type === "field_declaration" ||
        p.type === "package_clause" || p.type === "label_name"
      ) {
        for (let i = 0; i < p.namedChildCount; i++) {
          const c = p.namedChild(i)
          if (c && (c.type === "identifier" || c.type === "type_identifier" || c.type === "field_identifier")) {
            return c.startIndex === node.startIndex && c.endIndex === node.endIndex
          }
        }
      }
      // var/const specs: an identifier declares iff it is the first
      // identifier child, or a non-identifier sibling follows it (the
      // type/value section): `var x, y = f()` (x, y declare), `var G int`
      // (G declares), `var x = y` (x declares, y reads).
      if (p.type === "var_spec" || p.type === "const_spec") {
        let seenIdent = false
        let isFirstIdent = false
        let laterNonIdent = false
        let found = false
        for (let i = 0; i < p.namedChildCount; i++) {
          const c = p.namedChild(i)
          if (!c) continue
          if (c.type === "identifier") {
            if (c.startIndex === node.startIndex && c.endIndex === node.endIndex) {
              if (!seenIdent) isFirstIdent = true
              found = true
            }
            seenIdent = true
          } else if (found) {
            laterNonIdent = true
          }
        }
        return isFirstIdent || laterNonIdent
      }
      // short_var: names live in the left field (`x, y := ..`).
      if (p.type === "short_var_declaration" || (p.type === "expression_list" && p.parent && p.parent.type === "short_var_declaration")) {
        const decl = p.type === "short_var_declaration" ? p : p.parent
        const left = decl!.childForFieldName("left") ?? decl!.namedChild(0)
        return !!left && node.startIndex >= left.startIndex && node.endIndex <= left.endIndex
      }
      if (
        p.type === "goto_statement" || p.type === "break_statement" ||
        p.type === "continue_statement" || p.type === "labeled_statement"
      ) return true
      return false
    }
    const stack: Array<{ node: Node; exit: boolean; pushed: boolean }> = [{ node: rootNode, exit: false, pushed: false }]
    while (stack.length > 0) {
      const { node, exit, pushed } = stack.pop()!
      if (exit) {
        if (pushed) scopeStack.pop()
        continue
      }
      const t = node.type
      let pushedScope = false
      if (t === "function_declaration" || t === "method_declaration" || t === "func_literal") {
        const frame: ScopeFrame = { names: new Set<string>() }
        for (let i = 0; i < node.namedChildCount; i++) {
          const c = node.namedChild(i)
          if (!c) continue
          // GO14 (second review): generic type parameters bind too
          // (`func f[T any]` shadows a file value T — types and values
          // share scope in Go). They parse as parameter_declaration nodes
          // under type_parameter_list, which this loop never visited, so a
          // colliding file value misattributed (probe: `return T` emitted
          // f->T for the const instead of staying silent for the param).
          if (c.type === "parameter_list" || c.type === "type_parameter_list") bindParamsOf(c, frame)
        }
        // Method receivers live in the FIRST parameter_list; the loop above
        // already covers every parameter_list, receiver included.
        scopeStack.push(frame)
        pushedScope = true
      } else if (t === "block" || t === "for_statement") {
        // `for_statement` gets its OWN frame: a range target (`for N := range
        // xs`) is scoped to the loop (Go spec, For statements: "The scope of
        // a variable declared in a for statement is the for statement itself"),
        // and the init/cond/post variables of a 3-clause loop are scoped there
        // too. Without this frame the range target binds into the ENCLOSING
        // block and shadows the rest of it — the loop's `block` child pops its
        // own frame, so the leak survives the loop and every later read of that
        // name in the enclosing block is dropped (probe: `for N := range xs {}`
        // then `_ = N` emits nothing, while an identical trailing read of a
        // non-colliding name still emits).
        scopeStack.push({ names: new Set<string>() })
        pushedScope = true
      } else if (
        t === "var_spec" || t === "const_spec" || t === "short_var_declaration" ||
        t === "range_clause" || t === "type_switch_statement"
      ) {
        // Bindings mirror the isEntityName declaring rules exactly (same
        // predicate family — a name the gate treats as declaring must bind
        // here, or reads leak; a name it treats as reading must not bind,
        // or genuine uses vanish).
        const top = scopeStack.length > 0 ? scopeStack[scopeStack.length - 1] : null
        if (top) {
          if (t === "range_clause") {
            // All children except the LAST (the ranged-over value) bind.
            for (let i = 0; i < node.namedChildCount - 1; i++) {
              const c = node.namedChild(i)
              if (c) bindNamesUnder(c, top)
            }
          } else if (t === "type_switch_statement") {
            // `switch t := x.(type)` — first-child expression_list binds
            // when a scrutinee follows; bare `switch x.(type)` reads.
            if (node.namedChildCount > 2) {
              const first = node.namedChild(0)
              if (first) bindNamesUnder(first, top)
            }
          } else {
            // var/const/short: bind exactly the declaring occurrences.
            const walk: Node[] = [node]
            while (walk.length > 0) {
              const m = walk.pop()!
              if (m !== node && (m.type === "call_expression" || m.type === "composite_literal" || m.type === "func_literal")) {
                continue
              }
              if (m.type === "identifier" && m.text !== "_" && isEntityName(m)) top.names.add(m.text)
              for (let i = m.namedChildCount - 1; i >= 0; i--) {
                const c = m.namedChild(i)
                if (c) walk.push(c)
              }
            }
          }
        }
      } else if (t === "receive_statement") {
        // `case r := <-ch`: expression_list DIRECT children bind (assigned
        // targets); the `<-` operand reads (channel pass owns it — skipped
        // at emission, never bound here).
        //
        // WRITE-GATE (family parity with the selector pass's S1 gate above):
        // tree-sitter-go gives `receive_statement` an `=` token child for an
        // ASSIGNMENT (`case N = <-ch`) and a `:=` token for a DECLARATION
        // (`case N := <-ch`) — the same shape as an assignment_statement, and
        // the same distinction the rest of the pass already enforces. Binding
        // the expression_list unconditionally treated an assignment as a
        // declaration, so the target was pushed into the enclosing frame and
        // shadowed the rest of the block: `select { case N = <-ch: ... }` then
        // `_ = N` emitted nothing, while the identical select with no receive
        // emitted it. Only `:=` declares; `=` writes and binds nothing.
        const isDecl = node.children.some((c) => c?.type === ":=")
        const top = scopeStack.length > 0 ? scopeStack[scopeStack.length - 1] : null
        if (top && isDecl) {
          for (let i = 0; i < node.namedChildCount; i++) {
            const c = node.namedChild(i)
            if (c && c.type === "expression_list") bindNamesUnder(c, top)
          }
        }
      } else if (t === "identifier") {
        const name = node.text
        const p = node.parent
        if (
          name && name !== "_" &&
          !isEntityName(node) &&
          !isCompositeKey(node) &&
          !isChannelOperand(node) &&
          !isCallCallee(node) &&
          // F6 audit: `field_expression` is not a tree-sitter-go type (that is
          // rust's name for the shape `r.cfg` here — go uses
          // `selector_expression`), so the old guard could never fire. It is
          // also not needed: a selector's receiver is a genuine read
          // (`x := db.cfg` reads db — probe-verified `f->cfg f->db`), and a
          // selector that is a call callee is already excluded by
          // isCallCallee above. Removed rather than re-pointed at
          // selector_expression, which would silently drop the receiver read.
          !this.hasGoQualifiedAncestor(node) &&
          // GO9 (second review): assignment LHS is a WRITE — but EVERY
          // side of every assignment wraps in expression_list, so the old
          // direct-parent check never fired (see isAssignLhsWrite above).
          !isAssignLhsWrite(node) &&
          !(p && (p.type === "inc_statement" || p.type === "dec_statement")) &&
          !(p && (p.type === "goto_statement" || p.type === "break_statement" || p.type === "continue_statement" || p.type === "labeled_statement")) &&
          !isShadowed(name) &&
          (fileValues.has(name) || (isCrossFileValueRead(name) && !isParameterNameOccurrence(node)))
        ) {
          const sameFile = fileValues.has(name)
          const src = this.resolveGoWorkSource(node)
          const key = `${src}::uses::${name}`
          if (!emitted.has(key)) {
            emitted.add(key)
            relationships.push({
              source: src,
              target: name,
              type: ASTEngine.RelationshipType.Uses,
              // Same-file: a name this file declares (the store can bind it here).
              // Cross-file: the declaring file is out of scope for a per-file analyzer,
              // so the row is a leaf at the confidence the reason table explains.
              confidence: sameFile ? 1.0 : 0.6,
              // the identifier's own line.
              ...(this.nodeLine(node) ? { line_number: this.nodeLine(node)! } : {}),
              metadata: sameFile
                ? { relationshipType: "identifier_usage", nodeType: node.type }
                : { relationshipType: "identifier_usage", nodeType: node.type, crossFileValueRead: true },
            })
          }
        }
      }
      stack.push({ node, exit: true, pushed: pushedScope })
      for (let i = node.namedChildCount - 1; i >= 0; i--) {
        const child = node.namedChild(i)
        if (child) stack.push({ node: child, exit: false, pushed: false })
      }
    }
  }

  /**
   * Go Selector Expression Uses Analysis
   * Tracks field access on structs (e.g., b.name, s.users).
   * Family contract (Rust M12.18): source = containing function/method,
   * target = FIELD LEAF (not the receiver variable). Selectors that are the
   * callee of a call_expression (`s.repo.Save(...)`, `strings.ToUpper(...)`)
   * are handled by the calls analysis and skipped here — one edge per pair.
   */
  private analyzeGoSelectorUses(
    rootNode: Node,
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
    stdlibQualifiers: Map<string, string> = new Map(),
    ownPackageName = "",
  ) {
    const stack = [rootNode]
    const seen = new Set<string>()
    while (stack.length > 0) {
      const node = stack.pop()!
      if (node.type === "selector_expression") {
        const operand = node.childForFieldName("operand")
        const field = node.childForFieldName("field")
        // Skip selectors that are the callee of a call — the calls analysis
        // emits the leaf-target calls edge (Rust: field_expression inside a
        // call_expression is skipped for uses).
        // S1 write-gate (GOD4-class, M37 #604): assignment-LHS and inc/dec
        // operands are WRITES, never read-uses — the family write-gate that
        // cpp/c/php/ruby/python/groovy/objc/ts all enforce and go was missing
        // (measured 204 pure-write selector sites across go-tools+terraform
        // 3,924 files, e.g. `r.cfg = newCfg` emitting `uses apply -> cfg`).
        // tree-sitter-go wraps the LHS in the FIRST expression_list child of
        // an assignment_statement (`=` AND `+=` — the operator is an
        // anonymous token, both are writes per SCD1 family parity); a
        // chained operand selector (`r.cfg` inside `r.cfg.V = v`) is a
        // GENUINE read (fetch the struct to reach V) and keeps its edge.
        // inc_statement/dec_statement operands (`r.cfg.V++`) are writes.
        // Node identity is compared by .id — two wrapper objects for the
        // same tree node are not === (web-tree-sitter wraps per retrieval).
        const isWritePos =
          (node.parent?.type === "inc_statement" || node.parent?.type === "dec_statement") ||
          (node.parent?.type === "expression_list" &&
            node.parent.parent?.type === "assignment_statement" &&
            node.parent.parent?.namedChild(0)?.id === node.parent.id)
        // GOD8: a selector that is a channel SEND/RECEIVE operand
        // (`h.jobs <- v`, `<-h.jobs`) is owned by the channel-op pass in
        // analyzeGoSpecificPatterns (leaf + send/receive direction); the
        // selector pass skips it so member channels get ONE row, not two.
        const isChannelOperand =
          node.parent?.type === "send_statement" ||
          node.parent?.type === "communication_case" ||
          (node.parent?.type === "unary_expression" && node.parent.child(0)?.type === "<-") ||
          (node.parent?.type === "receive_statement" && node.parent.parent?.type === "communication_case")
        if (operand && field && node.parent?.type !== "call_expression" && !isWritePos && !isChannelOperand) {
          const src = this.resolveGoWorkSource(node)
          const tgt = field.text
          const key = `${src}.${tgt}`
          if (!seen.has(key)) {
            seen.add(key)
            relationships.push({
              source: src,
              target: tgt,
              type: ASTEngine.RelationshipType.Uses,
              confidence: 0.7,
              // the FIELD identifier's line, not the receiver's —
              // the c lane's receiver-start lesson applied to `a.b`.
              ...(this.nodeLine(field) ? { line_number: this.nodeLine(field)! } : {}),
              // `selectorExpression` is the (resolved source . field leaf) PAIR, pinned by
              // `go/incoming-resolve-outgoing-only` as `Describe.Label` for source text `p.Label`,
              // so it is deliberately unchanged here. But that pair cannot disambiguate a LEAF
              // COLLISION, and this pass is where the lane's worst collisions live: measured on
              // go-tools+terraform (3,422 files) 301 `uses` self-loops carried no field naming the
              // receiver at all, e.g. `Analyzer uses -> Analyzer` for the source text
              // `inspect.Analyzer` — the target leaf and the enclosing var simply share a name.
              // The LITERAL selector text is what tells those apart, so it is published beside the
              // pair. Additive: no pinned key moves, and a consumer that ignores it is unaffected.
              metadata: {
                relationshipType: "go_selector_use",
                selectorExpression: key,
                selectorText: node.text,
                // A PACKAGE MEMBER READ IS THE SAME PROOF AS A PACKAGE MEMBER CALL.
                //
                // `time.Second` / `http.StatusOK` name a declaration in the imported package and
                // are not a receiver field read, so the claim applies to them for exactly the
                // reason it applies to `fmt.Errorf`: Go resolves the qualifier to the import.
                // This pass published no claim at all before, so a stdlib constant read was
                // indistinguishable from a struct field read.
                //
                // MEASURED on the 219-file consul draw: 418 unresolved `go_selector_use` rows, of
                // which 223 have a qualifier that IS an import of their own file and 195 are
                // receiver/field reads (`tc.RulesJSON`) the package rule must not touch.
                //
                // `goStdlibCallClaim` is reused rather than reimplemented: it already requires a
                // one-dot expression, the qualifier to be an import of THIS file, the import to
                // be a stdlib path, no same-named local declaration shadowing the qualifier, and
                // no in-file declaration of the leaf. Every one of those guards is what makes the
                // claim refutable rather than asserted.
                ...this.goGoSelectorStdlibClaim(node.text, symbols, stdlibQualifiers, ownPackageName),
              },
            })
          }
        }
      }
      for (let i = node.namedChildCount - 1; i >= 0; i--) {
        const child = node.namedChild(i)
        if (child) stack.push(child)
      }
    }
  }

  /**
   * Go Import Processing
   * Handles Go module paths, vendor imports, and package resolution
   */
  private processGoImports(rootNode: Node, imports: ASTEngine.ImportInfo[], modulePath: string | null) {
    const stack = [rootNode]
    while (stack.length > 0) {
      const node = stack.pop()!
      // GOD10 (round 7): key on the `import_spec`, not on its `import_declaration`
      // wrapper. When an import block is left unterminated the grammar does not
      // produce a degraded import_declaration — it produces a BARE `ERROR` node
      // that directly holds the specs:
      //
      //   ERROR "import ("
      //     import_spec "\"fmt\""
      //     import_spec "\"os\""
      //     ERROR "var _ = fmt."
      //
      // so keying on the wrapper loses the whole block. The path is not a value
      // read out of a recovery, which is what the GO15/GO17 error-region ruling
      // suppresses: it is a declaration the grammar handed back WHOLE, with its
      // string literal intact, and GO16's precedent is explicit that recovery must
      // not swallow a declaration the tree can still see. Found by the round-7
      // `imports` shapes probe (case `import-in-error-region`), whose control half
      // is what makes it a finding rather than a disagreement: 0 corpus instances
      // across 6,836 files, so no full-extent read can see it, and the surface
      // itself had no oracle at all before this round.
      let claimed = false
      if (node.type === "import_spec") {
        this.processGoImportSpec(node, imports, modulePath)
        claimed = true
      } else if (node.type === "import_declaration") {
        // `extractGoImportStatement` already collects every spec beneath this node,
        // so the walk must NOT descend as well. It did, and each import in a
        // NORMAL file was emitted TWICE — a real regression from the GOD10 change
        // above, invisible to the differential (the harness dedupes the analyzer
        // side by label|target) and caught only by re-dumping a fixture that had
        // passed the same check a moment earlier.
        this.extractGoImportStatement(node, imports, modulePath)
        claimed = true
      }
      if (!claimed) {
        for (let i = node.namedChildCount - 1; i >= 0; i--) {
          const child = node.namedChild(i)
          if (child) stack.push(child)
        }
      }
    }
  }

  /**
   * Extract Go import statement with proper module path handling
   */
  private extractGoImportStatement(node: Node, imports: ASTEngine.ImportInfo[], modulePath: string | null) {
    const specs: Node[] = []

    const stack = [node]
    while (stack.length > 0) {
      const current = stack.pop()!
      if (current.type === "import_spec") {
        specs.push(current)
        continue
      }
      for (let i = current.namedChildCount - 1; i >= 0; i--) {
        const child = current.namedChild(i)
        if (child) stack.push(child)
      }
    }

    for (const spec of specs) {
      this.processGoImportSpec(spec, imports, modulePath)
    }
  }

  /**
   * Process individual Go import specification
   */
  private processGoImportSpec(spec: Node, imports: ASTEngine.ImportInfo[], modulePath: string | null) {
    const pathNode = spec.childForFieldName("path")
    const aliasNode = spec.childForFieldName("name")

    if (pathNode) {
      // interpreted_string_literal — strip the surrounding double quotes
      // with a pure first/last-char check (no regex).
      const importPath = this.stripQuotedString(pathNode.text)
      const alias = aliasNode?.text
      const packageName = this.getGoPackageName(importPath)
      const framework = this.detectFrameworkFromGoImport(importPath)
      // P1-1 phase 2 — THE ANALYZER DECLARES THE IMPORT'S IDENTITY.
      //
      // Pre-fix the analyzer published no externality at all (only stdlib/third-party
      // METADATA), so the shared store fallback — the JS/TS idiom "a bare specifier is
      // external" — classified every Go import external: stdlib, third-party AND the
      // project's own packages. The file-dependency engine only resolves `!external`
      // rows, so no Go file ever got an internal dependency or a dependent (ISSUE-03).
      //
      // `goImportExternality` is the same pure rule the indexer store phase uses as its
      // fallback; with `modulePath` from the analyzer context the same-module answer is
      // `false`. When the module path is unknown the answer is `null` for a domain-shaped
      // specifier — undecidable — and NOTHING is published here rather than guessed, so
      // the store's previous behaviour stands byte for byte.
      const declaredExternal = goImportExternality(importPath, modulePath)

      imports.push({
        module: importPath,
        isDefault: false,
        alias,
        items: [packageName],
        range: this.nodeToRange(spec),
        ...(declaredExternal === null ? {} : { isExternal: declaredExternal }),
        metadata: {
          isGoImport: true,
          packageName,
          framework,
          isStandardLibrary: this.isGoStandardLibrary(importPath),
          isThirdParty: this.isGoThirdPartyPackage(importPath),
          ...(declaredExternal === null ? {} : { isExternal: declaredExternal }),
        },
      })
    }
  }

  /**
   * Go Framework Pattern Analysis
   */
  private getGoFrameworkPatterns(frameworks: string[], symbols: ASTEngine.UniversalSymbol[]): any[] {
    const patterns: any[] = []

    for (const framework of frameworks) {
      switch (framework) {
        case "gin":
          patterns.push({
            framework: "Gin Web Framework",
            type: "web_framework",
            patterns: this.detectGinPatterns(symbols),
            confidence: 0.9,
            characteristics: {
              hasRoutes: someSymbol(symbols, (s) =>
                someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "gin.") || stringIncludes(c, "router.")),
              ),
              hasMiddleware: someSymbol(symbols, (s) =>
                someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "Use(")),
              ),
              hasHandlers: someSymbol(symbols, (s) => stringIncludes(s.name.toLowerCase(), "handler")),
            },
          })
          break

        case "echo":
          patterns.push({
            framework: "Echo Web Framework",
            type: "web_framework",
            patterns: this.detectEchoPatterns(symbols),
            confidence: 0.9,
            characteristics: {
              hasRoutes: someSymbol(symbols, (s) =>
                someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "echo.") || stringIncludes(c, "e.")),
              ),
              hasMiddleware: someSymbol(symbols, (s) =>
                someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "Use(")),
              ),
              hasContext: someSymbol(symbols, (s) =>
                someSymbol(s.parameters || [], (p) => stringIncludes(p.type || "", "Context")),
              ),
            },
          })
          break

        case "fiber":
          patterns.push({
            framework: "Fiber Web Framework",
            type: "web_framework",
            patterns: this.detectFiberPatterns(symbols),
            confidence: 0.9,
            characteristics: {
              hasRoutes: someSymbol(symbols, (s) =>
                someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "fiber.") || stringIncludes(c, "app.")),
              ),
              hasFastHTTP: someSymbol(symbols, (s) =>
                someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "fasthttp")),
              ),
            },
          })
          break

        case "gorilla_mux":
          patterns.push({
            framework: "Gorilla Mux Router",
            type: "router",
            patterns: this.detectGorillaMuxPatterns(symbols),
            confidence: 0.8,
            characteristics: {
              hasRoutes: someSymbol(symbols, (s) =>
                someSymbol(
                  s.qualified_calls || [],
                  (c) => stringIncludes(c, "mux.") || stringIncludes(c, "HandleFunc"),
                ),
              ),
              hasSubrouters: someSymbol(symbols, (s) =>
                someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "PathPrefix")),
              ),
            },
          })
          break

        case "gorm":
          patterns.push({
            framework: "GORM ORM",
            type: "orm",
            patterns: this.detectGORMPatterns(symbols),
            confidence: 0.9,
            characteristics: {
              hasModels: someSymbol(symbols, (s) => s.kind === ASTEngine.SymbolKind.Struct && s.metadata?.isGoStruct),
              hasMigrations: someSymbol(symbols, (s) =>
                someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "AutoMigrate")),
              ),
              hasQueries: someSymbol(symbols, (s) =>
                someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "Find") || stringIncludes(c, "Create")),
              ),
            },
          })
          break

        case "grpc":
          patterns.push({
            framework: "gRPC",
            type: "rpc_framework",
            patterns: this.detectGRPCPatterns(symbols),
            confidence: 0.9,
            characteristics: {
              hasServices: someSymbol(symbols, (s) => stringIncludes(s.name.toLowerCase(), "service")),
              hasProtobuf: someSymbol(symbols, (s) =>
                someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "proto")),
              ),
              hasStreamingMethods: someSymbol(symbols, (s) =>
                someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "stream")),
              ),
            },
          })
          break
      }
    }

    return patterns
  }

  /**
   * Go Architectural Insights
   */
  private generateGoArchitecturalInsights(
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
  ): any[] {
    const insights: any[] = []

    // Analyze function complexity
    const complexFunctions = filterSymbols(
      symbols,
      (s) =>
        (s.kind === ASTEngine.SymbolKind.Function || s.kind === ASTEngine.SymbolKind.Method) &&
        !!s.qualified_calls &&
        s.qualified_calls.length > 12,
    )
    if (complexFunctions.length > 0) {
      insights.push({
        type: "complexity_analysis",
        category: "function_complexity",
        message: `${complexFunctions.length} functions with high complexity detected`,
        functions: mapSymbols(complexFunctions, (f) => f.name),
        recommendation: "Consider breaking down complex functions into smaller, focused functions",
        severity: "warning",
      })
    }

    // Analyze Go-specific patterns
    const goroutineFunctions = getUniqueStrings(
      mapSymbols(
        filterSymbols(relationships, (r) => r.metadata?.relationshipType === "go_goroutine" && !!r.source),
        (r) => r.source as string,
      ),
    )
    if (goroutineFunctions.length > 0) {
      insights.push({
        type: "concurrency_pattern",
        category: "goroutines",
        message: `Goroutine usage detected in ${goroutineFunctions.length} functions`,
        functions: goroutineFunctions,
        recommendation: "Ensure proper goroutine lifecycle management and channel synchronization",
      })
    }

    // Analyze channel usage
    const channelFunctions = getUniqueStrings(
      mapSymbols(
        filterSymbols(relationships, (r) => r.metadata?.relationshipType === "go_channel_operation" && !!r.source),
        (r) => r.source as string,
      ),
    )
    if (channelFunctions.length > 0) {
      insights.push({
        type: "concurrency_pattern",
        category: "channels",
        message: `Channel communication pattern detected in ${channelFunctions.length} functions`,
        functions: channelFunctions,
        recommendation: "Follow channel ownership patterns and avoid goroutine leaks",
      })
    }

    // Analyze struct-based design
    const structs = filterSymbols(symbols, (s) => s.kind === ASTEngine.SymbolKind.Struct && s.metadata?.isGoStruct)
    const methods = filterSymbols(symbols, (s) => s.kind === ASTEngine.SymbolKind.Method)

    if (structs.length > 0) {
      const methodToStructRatio = methods.length / structs.length
      insights.push({
        type: "design_pattern",
        category: "struct_design",
        message: `${structs.length} structs with ${methods.length} methods (ratio: ${methodToStructRatio.toFixed(2)})`,
        structs: mapSymbols(structs, (s) => s.name),
        quality: methodToStructRatio > 3 ? "rich_behavior" : methodToStructRatio > 1 ? "balanced" : "anemic_structs",
        recommendation:
          methodToStructRatio < 1
            ? "Consider adding methods to structs for better encapsulation"
            : "Good struct-method balance",
      })
    }

    // Analyze error handling patterns
    const errorHandling = this.analyzeGoErrorHandling(symbols)
    if (errorHandling.functions > 0) {
      insights.push({
        type: "error_handling",
        category: "go_errors",
        message: `Error handling detected in ${errorHandling.functions} functions`,
        coverage: `${((errorHandling.withErrorHandling / errorHandling.functions) * 100).toFixed(1)}%`,
        recommendation:
          errorHandling.withErrorHandling / errorHandling.functions < 0.7
            ? "Improve error handling coverage"
            : "Good error handling practices",
      })
    }

    // Analyze interface usage
    const interfaces = filterSymbols(symbols, (s) => s.kind === ASTEngine.SymbolKind.Interface)
    if (interfaces.length > 0) {
      insights.push({
        type: "design_pattern",
        category: "interfaces",
        message: `${interfaces.length} interfaces promoting loose coupling`,
        interfaces: mapSymbols(interfaces, (i) => i.name),
        recommendation: "Good use of Go interfaces for abstraction",
      })
    }

    return insights
  }

  // ======================== GO FRAMEWORK DETECTION METHODS ========================

  private detectGinPatterns(symbols: ASTEngine.UniversalSymbol[]): string[] {
    const patterns: string[] = []

    if (
      someSymbol(symbols, (s) =>
        someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "gin.Default") || stringIncludes(c, "gin.New")),
      )
    ) {
      patterns.push("gin_router_setup")
    }
    if (
      someSymbol(symbols, (s) =>
        someSymbol(
          s.qualified_calls || [],
          (c) => stringIncludes(c, "GET") || stringIncludes(c, "POST") || stringIncludes(c, "PUT"),
        ),
      )
    ) {
      patterns.push("rest_endpoints")
    }
    if (someSymbol(symbols, (s) => someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "Group(")))) {
      patterns.push("route_grouping")
    }
    if (someSymbol(symbols, (s) => someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "Use(")))) {
      patterns.push("middleware_usage")
    }

    return patterns
  }

  private detectEchoPatterns(symbols: ASTEngine.UniversalSymbol[]): string[] {
    const patterns: string[] = []

    if (someSymbol(symbols, (s) => someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "echo.New")))) {
      patterns.push("echo_setup")
    }
    if (
      someSymbol(symbols, (s) => someSymbol(s.parameters || [], (p) => stringIncludes(p.type || "", "echo.Context")))
    ) {
      patterns.push("echo_context_usage")
    }
    if (someSymbol(symbols, (s) => someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "Bind(")))) {
      patterns.push("request_binding")
    }

    return patterns
  }

  private detectFiberPatterns(symbols: ASTEngine.UniversalSymbol[]): string[] {
    const patterns: string[] = []

    if (someSymbol(symbols, (s) => someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "fiber.New")))) {
      patterns.push("fiber_app_setup")
    }
    if (someSymbol(symbols, (s) => someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "BodyParser(")))) {
      patterns.push("request_parsing")
    }

    return patterns
  }

  private detectGorillaMuxPatterns(symbols: ASTEngine.UniversalSymbol[]): string[] {
    const patterns: string[] = []

    if (someSymbol(symbols, (s) => someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "mux.NewRouter")))) {
      patterns.push("gorilla_router_setup")
    }
    if (someSymbol(symbols, (s) => someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "HandleFunc(")))) {
      patterns.push("route_handlers")
    }
    if (someSymbol(symbols, (s) => someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "PathPrefix(")))) {
      patterns.push("path_prefixes")
    }

    return patterns
  }

  private detectGORMPatterns(symbols: ASTEngine.UniversalSymbol[]): string[] {
    const patterns: string[] = []

    if (someSymbol(symbols, (s) => someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "gorm.Open")))) {
      patterns.push("gorm_connection")
    }
    if (someSymbol(symbols, (s) => someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "AutoMigrate(")))) {
      patterns.push("auto_migration")
    }
    if (
      someSymbol(symbols, (s) =>
        someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "Create(") || stringIncludes(c, "Find(")),
      )
    ) {
      patterns.push("crud_operations")
    }

    return patterns
  }

  private detectGRPCPatterns(symbols: ASTEngine.UniversalSymbol[]): string[] {
    const patterns: string[] = []

    if (
      someSymbol(
        symbols,
        (s) => stringIncludes(s.name.toLowerCase(), "service") && s.kind === ASTEngine.SymbolKind.Struct,
      )
    ) {
      patterns.push("grpc_services")
    }
    if (someSymbol(symbols, (s) => someSymbol(s.qualified_calls || [], (c) => stringIncludes(c, "grpc.NewServer")))) {
      patterns.push("grpc_server_setup")
    }

    return patterns
  }

  // ======================== GO HELPER METHODS ========================

  // GO2: plain-identifier shape check (no regex): letter/underscore head,
  // word-class tail. Recovery-artifact names (qualified, templated,
  // operator-soup like `~int | ~string`) fail and emit no symbol/edge.
  private isPlainGoIdentifier(s: string): boolean {
    if (s.length === 0) return false
    const c0 = s.charCodeAt(0)
    const firstOk = (c0 >= 65 && c0 <= 90) || (c0 >= 97 && c0 <= 122) || c0 === 95
    if (!firstOk) return false
    for (let i = 1; i < s.length; i++) {
      const c = s.charCodeAt(i)
      const ok = (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95
      if (!ok) return false
    }
    return true
  }

  // ---- Pure-string helpers (M12.22: no regex in this analyzer) ----

  /** Strip surrounding backticks/quote chars from a raw string literal. */
  private stripRawStringDelimiters(text: string): string {
    if (text.length >= 2) {
      const first = text[0]
      const last = text[text.length - 1]
      if ((first === "`" && last === "`") || (first === "'" && last === "'")) {
        return text.slice(1, -1)
      }
    }
    return text
  }

  /** Strip surrounding double quotes from an interpreted string literal. */
  private stripQuotedString(text: string): string {
    // A Go `string_lit` IS `interpreted_string_lit | raw_string_lit` (the pinned grammar's own
    // alternative), so the delimiters are `"` OR a backtick pair — and only the interpreted pair was
    // stripped. The omission was not cosmetic: the import path of ``import `...` `` reached the edge
    // WITH its backticks, so an EMPTY raw string produced the target "``", which is not empty, and
    // the empty-endpoint guard never saw it. A guard that a one-character difference in the source
    // walks past is the worst shape a guard can have, because it looks effective
    // (`go/imports-empty-path`, defect 2).
    const q = text.length >= 2 ? text[0] : ""
    if ((q === '"' || q === "`") && text[text.length - 1] === q) {
      return text.slice(1, -1)
    }
    return text
  }

  /** Parse struct tags `json:"name" db:"x"` into key -> value (no regex). */
  private parseStructTags(tagText: string): Record<string, string> {
    const result: Record<string, string> = Object.create(null)
    let i = 0
    const n = tagText.length
    while (i < n) {
      // Skip whitespace
      while (i < n && (tagText[i] === " " || tagText[i] === "\t")) i++
      if (i >= n) break
      // Key: [a-z0-9_]+ up to ':'
      const keyStart = i
      while (i < n && tagText[i] !== ":" && tagText[i] !== " " && tagText[i] !== "\t") i++
      if (i >= n || tagText[i] !== ":") break
      const key = tagText.slice(keyStart, i)
      i++ // skip ':'
      // Value: double-quoted string
      if (i < n && tagText[i] === '"') {
        i++
        let value = ""
        while (i < n && tagText[i] !== '"') {
          if (tagText[i] === "\\" && i + 1 < n) {
            value += tagText[i + 1]
            i += 2
          } else {
            value += tagText[i]
            i++
          }
        }
        i++ // skip closing quote
        if (key) result[key] = value
      }
    }
    return result
  }

  /**
   * Swaggo @Router annotation: `@Router /path/to/endpoint [method]`.
   * Case-insensitive marker, whitespace-tolerant pure scan (no regex).
   */
  private parseRouterAnnotation(comment: string): string | undefined {
    const marker = "@Router"
    const idx = this.indexOfIgnoreCase(comment, marker)
    if (idx < 0) return undefined

    const after = comment.slice(idx + marker.length)
    const path = this.readToken(after)
    if (!path) return undefined

    // Find the [method] bracket after the path.
    const open = after.indexOf("[", after.indexOf(path) + path.length)
    if (open < 0) return undefined
    const close = after.indexOf("]", open)
    if (close < 0) return undefined
    const method = after.slice(open + 1, close).trim()
    if (!method) return undefined

    return `${method.toUpperCase()} ${path}`
  }

  private indexOfIgnoreCase(text: string, search: string): number {
    const lower = text.toLowerCase()
    const target = search.toLowerCase()
    return lower.indexOf(target)
  }

  /** Read the next whitespace-delimited token. */
  private readToken(text: string): string | undefined {
    const n = text.length
    let i = 0
    while (i < n && (text[i] === " " || text[i] === "\t")) i++
    if (i >= n) return undefined
    const start = i
    while (i < n && text[i] !== " " && text[i] !== "\t") i++
    return text.slice(start, i)
  }

  /** Normalize a Go signature: collapse whitespace, variadic, interface{} (no regex). */
  private normalizeGoSignature(sig: string): string {
    // Collapse runs of whitespace to a single space.
    let collapsed = ""
    let prevSpace = false
    for (let i = 0; i < sig.length; i++) {
      const ch = sig[i]
      if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") {
        if (!prevSpace && collapsed.length > 0) collapsed += " "
        prevSpace = true
      } else {
        collapsed += ch
        prevSpace = false
      }
    }
    // `x ...T` -> `...x` is wrong; actual Go normalize: `...T` stays. Here we
    // mirror the old regex (variadic expansion) by removing space before `...`.
    let variadic = ""
    for (let i = 0; i < collapsed.length; i++) {
      const ch = collapsed[i]
      if (ch === "." && collapsed[i + 1] === "." && collapsed[i + 2] === ".") {
        // trim trailing space before the dots
        if (variadic.length > 0 && variadic[variadic.length - 1] === " ") {
          variadic = variadic.slice(0, -1)
        }
        variadic += "..."
        i += 2
      } else {
        variadic += ch
      }
    }
    // interface{} -> any
    let result = ""
    let k = 0
    while (k < variadic.length) {
      if (
        variadic[k] === "i" &&
        variadic.slice(k, k + 11) === "interface{}"
      ) {
        result += "any"
        k += 11
      } else {
        result += variadic[k]
        k++
      }
    }
    // Trim leading/trailing spaces
    let start = 0
    let end = result.length
    while (start < end && result[start] === " ") start++
    while (end > start && result[end - 1] === " ") end--
    return result.slice(start, end)
  }

  private getGoPackageName(importPath: string): string {
    const parts = importPath.split("/")
    return parts[parts.length - 1]
  }

  private detectFrameworkFromGoImport(importPath: string): string | undefined {
    // The same table the file-level detector reads, so the two cannot name the
    // same import differently (GO26, round 5). Order decides a tie, and the
    // pre-fix per-import chain is a subsequence of the table in the same
    // relative order, so every import that resolved before still resolves to
    // the same name.
    for (const rule of GO_FRAMEWORK_RULES) {
      if (rule.matches(importPath)) return rule.name
    }
    return undefined
  }

  private isGoStandardLibrary(importPath: string): boolean {
    const stdLibPrefixes = [
      "fmt",
      "net/http",
      "os",
      "io",
      "strings",
      "strconv",
      "time",
      "json",
      "context",
      "sync",
      "log",
      "bufio",
      "bytes",
      "crypto",
      "database/sql",
      "encoding",
      "errors",
      "flag",
      "html",
      "math",
      "path",
      "reflect",
      "regexp",
      "runtime",
      "sort",
      "testing",
      "unicode",
      "unsafe",
    ]

    return (
      someSymbol(stdLibPrefixes, (prefix) => importPath === prefix || importPath.startsWith(prefix + "/")) ||
      !stringIncludes(importPath, ".")
    )
  }

  private isGoThirdPartyPackage(importPath: string): boolean {
    return stringIncludes(importPath, ".") && !this.isGoStandardLibrary(importPath)
  }

  private analyzeGoErrorHandling(symbols: ASTEngine.UniversalSymbol[]): {
    functions: number
    withErrorHandling: number
  } {
    const functions = filterSymbols(
      symbols,
      (s) => s.kind === ASTEngine.SymbolKind.Function || s.kind === ASTEngine.SymbolKind.Method,
    )

    let withErrorHandling = 0
    for (const func of functions) {
      if (func.metadata?.hasErrorHandling) {
        withErrorHandling++
      }
    }

    return { functions: functions.length, withErrorHandling }
  }

  /**
   * Go Architectural Score Calculation
   */
  private calculateArchitecturalScore(
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
    patterns: string[],
  ): number {
    let score = 75 // Base score for Go

    // Reward Go best practices
    if (inArray(patterns, "error_handling")) score += 8
    if (inArray(patterns, "goroutines")) score += 6
    if (inArray(patterns, "channels")) score += 6
    if (inArray(patterns, "interfaces")) score += 5
    if (inArray(patterns, "dependency_injection")) score += 4

    // Reward proper struct design
    const structs = filterSymbols(symbols, (s) => s.kind === ASTEngine.SymbolKind.Struct && s.metadata?.isGoStruct)
    const methods = filterSymbols(symbols, (s) => s.kind === ASTEngine.SymbolKind.Method)
    if (structs.length > 0) {
      const methodToStructRatio = methods.length / structs.length
      if (methodToStructRatio >= 1 && methodToStructRatio <= 5) score += 3
    }

    // Reward interface usage
    const interfaces = filterSymbols(symbols, (s) => s.kind === ASTEngine.SymbolKind.Interface)
    if (interfaces.length > 0) {
      score += Math.min(interfaces.length * 2, 6)
    }

    // Penalize complexity issues
    const complexFunctions = filterSymbols(symbols, (s) => !!s.qualified_calls && s.qualified_calls.length > 12)
    score -= complexFunctions.length * 2

    return Math.max(40, Math.min(100, score))
  }

  /**
   * Go Code Quality Assessment
   */
  private assessCodeQuality(
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
    patterns: string[],
  ): string {
    const score = this.calculateArchitecturalScore(symbols, relationships, patterns)

    if (score >= 90) return "exceptional"
    if (score >= 80) return "excellent"
    if (score >= 70) return "good"
    if (score >= 60) return "fair"
    if (score >= 50) return "needs_improvement"
    return "poor"
  }

  /**
   * Go Cyclomatic Complexity Calculation
   * Calculates complexity for Go code including goroutines, channels, defer, type switches, and Go-specific patterns
   */
  private calculateCyclomaticComplexity(node: Node): number {
    let complexity = 1 // Base complexity

    // SCD10 family parity (M37 #599 pre-wave): ARMS are the decisions,
    // wrappers are not — java counts switch_block_statement_group but not
    // switch_statement; kotlin counts when_entry but not when_expression.
    // The previous counter counted BOTH the wrapper (expression/type/
    // select switch) AND its arms, double-counting every switch, and
    // missed type_case (type-switch arms) entirely. Probe-verified arm
    // node names on the pinned grammar: expression_case, type_case,
    // communication_case, default_case.
    const traverse = (n: Node) => {
      switch (n.type) {
        case "if_statement":
        case "for_statement":
        case "expression_case":
        case "type_case":
        case "communication_case":
        case "default_case":
          complexity++
          break
        case "binary_expression": {
          const txt = n.text
          if (stringIncludes(txt, "&&") || stringIncludes(txt, "||")) complexity++
          break
        }
      }

      for (let i = 0; i < n.namedChildCount; i++) {
        const child = n.namedChild(i)
        if (child) traverse(child)
      }
    }

    traverse(node)
    return complexity
  }

  // ===== GO HELPER METHODS FOR RELATIONSHIP ANALYSIS =====

  /**
   * Find child node by type
   */
  private findChildByType(node: Node, type: string): Node | null {
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child?.type === type) return child
    }
    return null
  }

  private findChildrenByType(node: Node, type: string): Node[] {
    const results: Node[] = []
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child?.type === type) results.push(child)
    }
    return results
  }

  /**
   * The embedded fields of a struct, as NODES. the `extends`
   * edge these feed carries the embedded TYPE's own line, so the walk has to
   * return the node the name is written on and not just its text.
   *
   * GO26 (round 5): the `extractGoEmbeddedTypes` TEXT form is removed. It was
   * defined to delegate here and had no call site anywhere in the repository —
   * a second entry point onto the same walk, and therefore a second thing that
   * could drift from it. There is now exactly one.
   */
  private extractGoEmbeddedTypeNodes(structNode: Node): Node[] {
    const embeddedTypes: Node[] = []
    const fieldList = this.findChildByType(structNode, "field_declaration_list")

    if (fieldList) {
      for (let i = 0; i < fieldList.namedChildCount; i++) {
        const field = fieldList.namedChild(i)
        if (field?.type === "field_declaration") {
          // Check if it's an embedded field (no field name, just type)
          const fieldNames = []
          for (let j = 0; j < field.namedChildCount; j++) {
            const c = field.namedChild(j)
            if (c && (c.type === "field_identifier" || c.type === "identifier")) fieldNames.push(c)
          }
          if (fieldNames.length === 0) {
            // This is an embedded field
            const typeNode = field.childForFieldName("type") || this.findChildByType(field, "type_identifier")
            if (typeNode) {
              embeddedTypes.push(typeNode)
            }
          }
        }
      }
    }

    return embeddedTypes
  }

  /**
   * Get interface methods from interface symbol
   */
  private getGoInterfaceMethods(
    interfaceSymbol: ASTEngine.UniversalSymbol,
    symbols: ASTEngine.UniversalSymbol[],
    visiting?: Set<string>,
  ): Array<{ name: string; signature: string }> {
    // G12 (go review): cycle guard — `interface A { B }; interface B { A }`
    // (invalid Go, parseable tree) recursed forever → stack overflow. The
    // promoted-methods collector already carries a visiting set; this one
    // did not.
    const seen = visiting ?? new Set<string>()
    if (seen.has(interfaceSymbol.name)) return []
    seen.add(interfaceSymbol.name);
    const interfaceMethods: Array<{ name: string; signature: string }> = []

    // Find methods that belong to this interface
    const methods = filterSymbols(
      symbols,
      (s) => s.kind === ASTEngine.SymbolKind.Method && s.ownerName === interfaceSymbol.name,
    )

    forEachSymbol(methods, (method) => {
      const signature = this.buildGoMethodSignature(method)
      interfaceMethods.push({
        name: method.name,
        signature,
      })
    })

    const embedded = filterSymbols(
      symbols,
      (s) =>
        s.ownerName === interfaceSymbol.name &&
        s.ownerKind === ASTEngine.SymbolKind.Interface &&
        s.metadata?.isEmbeddedInterface,
    )
    forEachSymbol(embedded, (entry) => {
      const target = findSymbol(
        symbols,
        (s) => s.kind === ASTEngine.SymbolKind.Interface && s.name === entry.name && !s.metadata?.isEmbeddedInterface,
      )
      if (!target) return

      const inherited = this.getGoInterfaceMethods(target, symbols, seen)
      forEachSymbol(inherited, (m) => {
        if (!someSymbol(interfaceMethods, (x) => x.name === m.name && x.signature === m.signature)) {
          interfaceMethods.push(m)
        }
      })
    })

    // GO20 (#914): release the visiting mark on the way OUT, so it is a
    // PATH mark and not a global "seen" set. Left in place (the pre-fix
    // behaviour, mirrored by the oracle) it poisoned DIAMONDS: for
    // `interface A { B; C }` with `B { D }` and `C { D }`, the first branch
    // marked D visited and the second branch's `D` lookup returned NOTHING — so
    // A silently lost D's methods depending on declaration order. The mark is
    // still checked on entry, so the `A { B }; B { A }` cycle guard G12 relies
    // on is unchanged.
    seen.delete(interfaceSymbol.name)

    return interfaceMethods
  }

  /**
   * Check if struct implements interface (Go's implicit interface implementation)
   */
  private checkGoInterfaceImplementation(
    interfaceMethods: Array<{ name: string; signature: string }>,
    structMethods: ASTEngine.UniversalSymbol[],
  ): { implements: boolean; confidence: number; matchedMethods: string[] } {
    const matchedMethods: string[] = []
    const totalMethods = interfaceMethods.length

    if (totalMethods === 0) {
      return { implements: false, confidence: 0, matchedMethods: [] }
    }

    // GO34 (round 5): the implementor's method set is indexed ONCE per
    // (candidate, value/pointer) instead of being re-scanned for every
    // interface method. The pre-fix code ran `findSymbol(structMethods, …)`
    // inside the interface-method loop, so one candidate cost
    // `interfaces × methods` signature comparisons, and a file with I
    // interfaces and C candidates cost O(I × C × M). Measured on the
    // deterministic synthetic shape below: ms/KB grew 9.15x from the smallest
    // to the largest file pre-fix and 3.12x after the two GO34 changes; this
    // index is what removes the remaining per-pair scan.
    //
    // The key is the SAME predicate the scan used — method NAME plus normalized
    // signature — so the boolean answer per interface method and the
    // `matchedMethods` list are identical to the linear scan's. A duplicate
    // method (same name and signature) collapsing in the set changes nothing:
    // the scan only ever asked whether AT LEAST ONE method matched, and pushed
    // the interface method's name once.
    const available = new Set<string>()
    forEachSymbol(structMethods, (m) => {
      available.add(`${m.name}\u0000${this.normalizeGoSignature(this.buildGoMethodSignature(m))}`)
    })

    forEachSymbol(interfaceMethods, (interfaceMethod) => {
      if (available.has(`${interfaceMethod.name}\u0000${this.normalizeGoSignature(interfaceMethod.signature)}`)) {
        matchedMethods.push(interfaceMethod.name)
      }
    })

    const doesImplement = matchedMethods.length === totalMethods
    const confidence = doesImplement ? 1.0 : matchedMethods.length / totalMethods

    return { implements: doesImplement, confidence, matchedMethods }
  }

  /**
   * Build Go method signature for comparison
   */
  private buildGoMethodSignature(method: ASTEngine.UniversalSymbol): string {
    // GO20 (#914): a variadic parameter renders as `...T`. The parameter TYPE
    // is not part of Go's notion of a varying `...T` vs `[]T` — they are
    // DIFFERENT types, and an interface satisfied by one is not satisfied by
    // the other. Normalization keeps it (normalizeGoSignature only drops the
    // space before the dots).
    //
    // Memoized per method node (see `goSignatures`): the string is a pure
    // function of the method symbol, and the implements pass compares it
    // O(interfaces × candidates) times.
    const key = method.range?.startIndex
    if (typeof key === "number") {
      const hit = this.goSignatures.get(key)
      if (hit !== undefined) return hit
    }
    const params = mapSymbols(method.parameters || [], (p) => (p.isVariadic ? "..." : "") + (p.type || "interface{}")).join(", ") || ""
    const returnType = method.returnType || "void"
    const sig = `${method.name}(${params}) ${returnType}`
    if (typeof key === "number") this.goSignatures.set(key, sig)
    return sig
  }

  /**
   * The name of THIS file's own package, read from the grammar.
   *
   * `package_clause` has NO fields in tree-sitter-go 0.25.0's node-types.json:
   * the identifier is a plain named child. Reading `childForFieldName("name")`
   * here returns "" and the caller would then reject EVERY selector callee,
   * silently deleting the self-qualified constructions the edge is supposed to
   * carry — the same class of silent total loss the oracle hit on its first run.
   */
  private goOwnPackageName(rootNode: Node): string {
    const pkgClause = this.findChildByType(rootNode, "package_clause")
    if (!pkgClause) return ""
    for (let i = 0; i < pkgClause.namedChildCount; i++) {
      const c = pkgClause.namedChild(i)
      if (c && c.type === "package_identifier") return String(c.text ?? "")
    }
    return ""
  }

  /**
   * Can this call's callee be the top-level function THIS FILE declares?
   *
   * The `instantiates` edge's target is always a symbol from this file's own
   * symbol table, so the question is not "is this a package-qualified call" —
   * it is "does this call select something this file could be responsible for".
   * Two shapes qualify:
   *
   *   `NewReader(1)`          a bare identifier call. In Go a bare call at
   *                           package scope can only reach a name in this
   *                           package (or a dot-imported one, which the
   *                           leniency parameter already handles).
   *   `calleeshape.NewReader(3)` the file's OWN package name as the qualifier.
   *                           Legal Go — `src/html/template/escape.go:977` is
   *                           `func HTMLEscape(...) { template.HTMLEscape(w, b) }`
   *                           — and it selects this file's top-level function.
   *
   * Any OTHER qualifier does not qualify, and the reason is the bug this method
   * exists for. `bufio.NewReader(r)` is a top-level function of `bufio`, but the
   * `instantiates` target had to come from THIS file's symbol table, so a file
   * that happened to declare its own `NewReader` published
   * `instantiates ReceiverCollision -> NewReader` for a construction it did not
   * perform. The callee's shape was right; the callee's PACKAGE was not the one
   * the target symbol lives in. Counting import aliases as qualifiers does not
   * fix this — an alias can collide with a same-named local function just as
   * easily as a package name can.
   *
   * Measured over a 500-file stride sample of go-stdlib: 155 `instantiates`
   * edges at confidence 0.6, 8 of them (6 files) naming a symbol in the wrong
   * package. See validation/m14/go/go-mislabel-probe.ts and the fixture
   * `instantiates-callee-shape`.
   */
  private isGoTopLevelFunctionCallee(calleeNode: Node | null | undefined, ownPackageName: string): boolean {
    if (!calleeNode) return false
    if (calleeNode.type === "identifier") return true
    if (calleeNode.type !== "selector_expression") return false
    const operand = calleeNode.childForFieldName("operand")
    if (!operand || operand.type !== "identifier") return false
    if (ownPackageName.length === 0) return false
    return String(operand.text ?? "") === ownPackageName
  }

  /**
   * Resolve Go function call to find target
   */
  private resolveGoFunctionCall(
    callExpression: string,
    symbols: ASTEngine.UniversalSymbol[],
    dotImported = false,
    boundNames?: Set<string>,
  ): string | undefined {
    // Handle package-qualified calls (package.Function) — always resolve to
    // the LEAF name (Rust M12.18 contract): `strings.ToUpper` -> `ToUpper`,
    // `s.repo.Save` -> `Save`. Stdlib/external leaves are kept as call
    // targets even when no local symbol matches (`calls normalize -> println`).
    if (stringIncludes(callExpression, ".")) {
      const parts = callExpression.split(".")
      const functionName = parts[parts.length - 1]
      if (!functionName) return undefined

      // Local symbol with a matching name wins (method/function leaf).
      const fallback = findSymbol(symbols, (s) => this.isGoPackageCallable(s) && s.name === functionName)
      return fallback?.name ?? functionName
    }

    // Handle direct function calls. GO3: with a dot-import in the file,
    // bare names may be dot-imported members (besides builtins, filtered
    // by callers) — resolve leniently, mirrored by the oracle.
    if (dotImported) return callExpression || undefined
    const targetFunction = findSymbol(symbols, (s) => this.isGoPackageCallable(s) && s.name === callExpression)
    if (targetFunction) return targetFunction.name

    // GO-GAP-4: not declared in THIS file, but still a real call. A bare callee that is not
    // LOCALLY BOUND names a package-level function that may live in a SIBLING file of the same
    // package — `Correlate(...)` declared in compare.go and called from benchcmp.go is the
    // measured case, and it published NO edge at all before this branch existed. Emitting the
    // leaf is the same contract the qualified branch above already applies to an unresolved
    // `strings.ToUpper` -> `ToUpper`: an external leaf is kept as the target rather than
    // dropped. What stays silent is a callee the enclosing function BINDS (parameter, `:=`
    // target, range variable, closure variable): `done()` where `done := func(){}` is not a
    // static call to a declared symbol, and LocalsAreNotSymbols keeps locals out of the graph.
    // A CONVERSION is not a call: `float64(x)` has call_expression shape but names a
    // predeclared TYPE. `go/relationship-and-payloads` forbids `calls -> float64` and
    // caught the relaxation publishing exactly that, so the guard lives here.
    //
    // A NAME THIS FILE DECLARES AS A NON-CALLABLE IS NOT A SIBLING-FILE CALL. An interface
    // `method_spec` is published as a Method symbol but is not a package-scope callable
    // (`isGoPackageCallable` excludes it); the sibling-file fallback above must not resurrect
    // it as `calls -> Handle` when the only same-file declaration of that name is the
    // interface method. The probe pins exactly this (`F9-PROBE-GO-BARE-CALLABLE-SET`): the
    // F5 oracle's declaredFns holds function_declaration + method_declaration only, so the
    // fallback firing here was a fabrication the oracle correctly refused.
    if (findSymbol(symbols, (s) => s.name === callExpression && !this.isGoPackageCallable(s))) return undefined
    if (RealGoAnalyzer.GO_PREDECLARED_TYPES.has(callExpression)) return undefined
    if (boundNames && !boundNames.has(callExpression)) return callExpression
    return undefined
  }

  /**
   * Extract Go package name from content
   */
  private findGoPackageClause(rootNode: Node): Node | undefined {
    return this.findChildByType(rootNode, "package_clause") ?? undefined
  }

  /**
   * The package name a `package_clause` declares. M14.0.F1 (#880):
   * `package_clause` declares NO fields in this grammar, so the old
   * `childForFieldName("package_identifier")` could never match (that is a
   * node TYPE, not a field) and the named-child fallback carried the value all
   * along. Read the node by TYPE, so the audit's field table and this lookup
   * agree.
   */
  private goPackageClauseName(clause: Node): string | undefined {
    const pkgId = this.findChildByType(clause, "package_identifier") ?? clause.namedChild(0)
    return pkgId ? pkgId.text : undefined
  }

  /**
   * Extract function called in goroutine
   */
  private extractGoRoutineFunction(node: Node): string | undefined {
    const callExpr = this.findChildByType(node, "call_expression")
    if (callExpr) {
      const functionNode = callExpr.childForFieldName("function")
      // Leaf resolution (skips anonymous func-literal / non-named callees).
      // Pre-fix this returned "anonymous_closure" / full text — garbage
      // `calls` targets that no static callee name supports (Go wave 2026).
      return this.resolveGoCallLeaf(functionNode)
    }
    return undefined
  }

  /**
   * Find containing Go function for a node
   */
  private findContainingGoFunction(node: Node): string | undefined {
    let current = node.parent
    while (current) {
      if (current.type === "function_declaration" || current.type === "method_declaration") {
        const nameNode = current.childForFieldName("name")
        return nameNode?.text
      }
      // A FUNC LITERAL that is the initializer of a NAMED package-scope var has
      // an owner, and it is the var. Without this the walk ran past the literal
      // and past the var_spec to the file, so the callers' `?? "global"` fallback
      // answered a pseudo-source for work a named declaration owns:
      //
      //   var Handler = func() int { <-Ch; return 0 }
      //
      // published `uses global -> Ch` (the channel pass), when the read is work
      // the binding `Handler` exists to hold. Same class as GOD11 / the
      // package-scope `instantiates` site / the declared-type `resolveSource`
      // gap: one pass resolved the named ancestor and another fell through.
      //
      // The blank name is excluded by the same rule as everywhere else: `_` can
      // never be resolved, so `global` is the honest answer for
      // `var _ = func(){ ... }`. And a func literal with NO enclosing named
      // var_spec (a call argument, a return value, a nested literal) keeps
      // returning undefined — there is no named declaration to attribute to.
      //
      // PACKAGE-SCOPE ONLY, and the first cut of this got that wrong: a
      // function-LOCAL `inner := func(){ <-c }` was attributed to `inner`,
      // which LocalsAreNotSymbols makes an invalid source — the same error in a
      // different direction. `closureInsideFunction` in
      // go/closure-channel-read pins it, and it failed here until the
      // PACKAGE-SCOPE ONLY, and this needed two cuts to get right. A
      // function-LOCAL `inner := func(){ <-c }` must NOT be attributed to
      // `inner` — LocalsAreNotSymbols makes a local an invalid source — but it
      // must still reach the ENCLOSING function, which is what
      // go/closure-channel-read pins (`closureInsideFunction -> c`). The rule is
      // therefore: a func literal does not STOP the walk, it only stops it when
      // the literal is the initializer of a NAMED PACKAGE-SCOPE var. A literal
      // inside a function keeps climbing to its function; a literal inside a
      // package var stops there with the var's name; a literal with neither
      // (a call argument, a return value) climbs to the file and answers
      // undefined, so the callers' own fallback applies.
      if (current.type === "func_literal") {
        if (this.hasFunctionAncestor(current)) {
          current = current.parent
          continue
        }
        let q: Node | null = current.parent
        while (q) {
          if (q.type === "var_spec" || q.type === "const_spec") {
            for (let i = 0; i < q.namedChildCount; i++) {
              const c = q.namedChild(i)
              if (c && c.type === "identifier" && String(c.text ?? "") !== "_") return String(c.text ?? "")
            }
            return undefined
          }
          if (q.type === "var_declaration" || q.type === "const_declaration" || q.type === "source_file") return undefined
          q = q.parent
        }
        return undefined
      }
      current = current.parent
    }
    return undefined
  }

  /**
   * GOD12 (round 7): the SOURCE for work done inside a PACKAGE-SCOPE initializer.
   *
   * `findContainingGoFunction` walks up for a `function_declaration` or
   * `method_declaration` and returns undefined when there is none, and every
   * caller turned that into the `global` pseudo-source. That is correct for a
   * statement at file scope and wrong for the very common
   *
   *     var re = regexp.MustCompile(`...`)
   *     var api = http.Client{Timeout: time.Second}
   *     var host = os.Getenv("HOST") + ".example.com"
   *
   * where the call, the construction and the selector read are all work the
   * DECLARATION is doing, for a binding the analyzer has already published as a
   * symbol. At full extent that was 6,719 edges whose source named nothing:
   * 3,396 `uses`, 1,391 `calls`, 985 `instantiates` (the three kinds this
   * function feeds) plus 947 `references`, which belong to the DECLARED-TYPE
   * pass and its own resolver (`resolveSource`, GO36/GO38), not to this one.
   *
   * THOSE ARE TWO RESOLVERS, NOT ONE MEASUREMENT, and the figure was stated
   * as one. The four terms were reported together under a `6,723` total while
   * they sum to 6,719; the 4-edge gap is the arithmetic, and the reason it
   * was never caught is that the list mixes callers. `resolveGoWorkSource`
   * answers `calls`, `instantiates` and `uses` (see its four call sites); the
   * `references` count comes from `resolveSource`, a different function with a
   * different rule and a different history (GO36 for `type_alias`, GO38 for a
   * local type's symbol). The per-resolver split is stated here so neither is
   * read as the other's number. The original instrument
   * (`go-round7-dangling-sources.ts`) is deleted and no artifact for it
   * survives in `validation/`, so this table is transcribed rather than
   * re-derived; the split is a claim about which function produced each term,
   * which the call sites above settle directly.
   *
   * The rule is the one the declared-type pass already follows: a declaration
   * attributes to what it declares. `global` remains the answer for work that is
   * genuinely at file scope, and a FUNCTION-LOCAL `var` deliberately does not
   * use its name — LocalsAreNotSymbols makes a local var not a symbol, so
   * naming it would trade one unresolvable source for another. A `func_literal`
   * is skipped rather than treated as a stop, which is the pre-existing
   * behaviour and is also what makes `var y = func() { f() }()` attribute to `y`.
   */
  private resolveGoWorkSource(node: Node): string {
    const declaredNameOf = (spec: Node): string | undefined => {
      // A var_spec inside a function body is a LOCAL: keep walking for the
      // enclosing function, and if there is none, answer `global`.
      for (let q: Node | null = spec.parent; q; q = q.parent) {
        if (q.type === "function_declaration" || q.type === "method_declaration" || q.type === "func_literal") return undefined
      }
      for (let i = 0; i < spec.namedChildCount; i++) {
        const c = spec.namedChild(i)
        if (c && c.type === "identifier" && String(c.text ?? "") !== "_") return String(c.text ?? "")
      }
      return undefined
    }
    for (let q: Node | null = node; q; q = q.parent) {
      if (q.type === "function_declaration" || q.type === "method_declaration") {
        for (let i = 0; i < q.namedChildCount; i++) {
          const c = q.namedChild(i)
          if (!c) continue
          if ((q.type === "method_declaration" && c.type === "field_identifier") || (q.type === "function_declaration" && c.type === "identifier")) return String(c.text ?? "")
        }
        return "global"
      }
      if (q.type === "var_spec" || q.type === "const_spec") {
        const nm = declaredNameOf(q)
        if (nm) return nm
        // A function-LOCAL var_spec, or a blank name. KEEP WALKING for the
        // enclosing function rather than stopping: `break` here answered `global`
        // for every function-local `var x = T{}`, which regressed two existing
        // pins (go/relationship-and-payloads expects `instantiates work -> Worker`
        // and the round-7 convention case expects `instantiates run -> Box`).
        // Both are function-local constructions that must keep their function as
        // the source.
      }
    }
    return "global"
  }

  /**
   * Extract channel variable from channel operation
   */
  // GOD8 (M37 #604 wave-3): channel-op target resolution. Returns the
  // channel's declared-name LEAF for (a) a bare identifier naming a
  // PACKAGE-scope var/const (caller gates via isGoDeclaredPackageVar) and
  // (b) a member selector (leaf = field name — the channel-op pass owns
  // member channel edges with send/receive direction, so the selector pass
  // skips channel operands). Call results (`<-ctx.Done()`) and bare
  // LOCAL/param channels (`c <- v`) have no declared channel symbol and
  // return undefined (LocalsAreNotSymbols — same resolvability gate the
  // goroutine/defer branches apply via isGoResolvableCallTarget).
  private extractGoChannelVariable(node: Node): { name: string; member: boolean } | undefined {
    const operandNode = (n: Node): Node | undefined => {
      if (n.type === "send_statement") {
        const c = n.childForFieldName("channel")
        return c?.type === "identifier" || c?.type === "selector_expression" ? c : undefined
      }
      // receive_statement wraps a unary `<-` expression; both carry the
      // operand.
      const direct = n.childForFieldName("operand") || (n.namedChildCount > 0 ? n.namedChild(0) : undefined)
      const unwrapped =
        direct && (direct.type === "unary_expression" || direct.type === "receive_statement")
          ? (direct.namedChildCount > 0 ? direct.namedChild(0) : undefined)
          : direct
      return unwrapped?.type === "identifier" || unwrapped?.type === "selector_expression" ? unwrapped : undefined
    }
    if (node.type === "send_statement" || node.type === "receive_statement" || this.isGoReceiveExpression(node)) {
      const op = operandNode(node)
      if (!op) return undefined
      if (op.type === "identifier") return { name: op.text, member: false }
      if (op.type === "selector_expression") {
        const f = op.childForFieldName("field")
        return f ? { name: f.text, member: true } : undefined
      }
    }
    return undefined
  }

  private isGoReceiveExpression(node: Node): boolean {
    return node.type === "unary_expression" && node.child(0)?.type === "<-"
  }

  // GOD8: a bare identifier is a valid channel-op target only when it names a
  // declared PACKAGE-scope var/const (LocalsAreNotSymbols — locals/params
  // never qualify; the same resolvability gate the goroutine/defer branches
  // apply via isGoResolvableCallTarget). Member selectors (member=true) are
  // always valid — the field is a declared member.
  private isGoDeclaredPackageVar(name: string, symbols: ASTEngine.UniversalSymbol[]): boolean {
    return someSymbol(
      symbols,
      (s) =>
        s.name === name &&
        (s.kind === ASTEngine.SymbolKind.Variable || s.kind === ASTEngine.SymbolKind.Constant) &&
        !s.ownerName,
    )
  }

  /**
   * Extract deferred function from defer statement
   */
  private extractDeferredFunction(node: Node): string | undefined {
    const callExpr = this.findChildByType(node, "call_expression")
    if (callExpr) {
      const functionNode = callExpr.childForFieldName("function")
      // Leaf resolution (skips anonymous func-literal / non-named callees).
      // Pre-fix this returned the whole func-literal text — garbage `calls`
      // targets for `defer func(){...}()` (Go wave 2026-08-28).
      return this.resolveGoCallLeaf(functionNode)
    }
    return undefined
  }

  private extractGoMethodSpecParameters(node: Node): ASTEngine.Parameter[] {
    const parameters: ASTEngine.Parameter[] = []
    const paramList = this.findChildByType(node, "parameter_list")
    if (!paramList) return parameters

    for (let i = 0; i < paramList.namedChildCount; i++) {
      const param = paramList.namedChild(i)
      // GO20 (#914): `variadic_parameter_declaration` was rejected outright, so
      // EVERY variadic interface method lost its last parameter and no struct
      // could ever be shown to satisfy it — the analyzer's half of the grpc
      // generated-code rows (`Foo(ctx, in *X, opts ...grpc.CallOption)` lost
      // `opts`, the implementation kept it as a plain param, and the textual
      // signature compare then refused a pair Go accepts). The declared and
      // implemented sides must read the same node set or the compare is not a
      // comparison of signatures at all.
      const isVariadic = param?.type === "variadic_parameter_declaration"
      if (param?.type !== "parameter_declaration" && !isVariadic) continue

      const typeNode = param.childForFieldName("type")
      const nameNodes: Node[] = []
      for (let j = 0; j < param.namedChildCount; j++) {
        const c = param.namedChild(j)
        if (c && c.type === "identifier") nameNodes.push(c)
      }
      if (nameNodes.length > 0) {
        for (const nameNode of nameNodes) {
          if (!nameNode) continue
          parameters.push({
            name: nameNode.text,
            type: typeNode?.text,
            isOptional: false,
            ...(isVariadic ? { isVariadic: true } : {}),
          })
        }
      } else if (typeNode) {
        parameters.push({
          name: `arg${parameters.length}`,
          type: typeNode.text,
          isOptional: false,
          ...(isVariadic ? { isVariadic: true } : {}),
        })
      }
    }

    return parameters
  }

  private extractGoMethodSpecReturnType(node: Node): string | undefined {
    const resultNode = node.childForFieldName("result")
    if (resultNode) {
      // Same named-result reduction as extractGoReturnType (M37 #604):
      // interface `Ident() Elem` vs generic-impl canonical types must compare
      // by TYPE only.
      if (resultNode.type === "parameter_list") {
        const types: string[] = []
        for (let i = 0; i < resultNode.namedChildCount; i++) {
          const p = resultNode.namedChild(i)
          if (!p || p.type !== "parameter_declaration") continue
          const t = p.childForFieldName("type")
          if (!t) continue
          let names = 0
          for (let j = 0; j < p.namedChildCount; j++) {
            const c = p.namedChild(j)
            if (c && c.type === "identifier") names++
          }
          for (let k = 0; k < Math.max(1, names); k++) types.push(t.text)
        }
        if (types.length === 1) return types[0]
        if (types.length > 1) return `(${types.join(", ")})`
        return resultNode.text
      }
      return resultNode.text
    }

    // Same guard as extractGoReturnType: parameter_list is NOT a return type
    // here. method_spec children are [name, parameter_list(parameters)] and
    // an optional result field; scanning for parameter_list returned the
    // PARAMETERS as a fake return type for `Diagnostics(diags X)` ("(diags
    // tfdiags.Diagnostics)"), silently breaking interface implements
    // detection (terraform views.Plan -> PlanHuman/PlanJSON, go wave
    // deep-review 2026-08-29).
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (
        child &&
        inArray(
          [
            "type_identifier",
            "qualified_type",
            "pointer_type",
            "slice_type",
            "array_type",
            "map_type",
            "channel_type",
            "function_type",
          ],
          child.type,
        )
      ) {
        return child.text
      }
    }

    return undefined
  }

  private hasGoErrorHandling(text: string): boolean {
    if (!text) return false
    return (
      stringIncludes(text, "err != nil") ||
      stringIncludes(text, "fmt.Errorf(") ||
      stringIncludes(text, "errors.New(") ||
      stringIncludes(text, "panic(")
    )
  }
}
