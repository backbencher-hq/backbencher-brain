// R Intelligence Engine — Author: Muhammad Ishaq Khan
// What this file is: the pure-AST analyzer for R (.r/.R, routed by src/ast/language-detection.ts); it
// produces the symbols and relationships the graph engine stores, with string logic on AST-extracted
// values only.
// Relationship types covered: contains, references, calls, uses, imports, exports, extends,
// implements, overrides, instantiates — per-type rulings and emission sites in
// script/m14/spec/r-completeness.json; lane doc docs/analyzers/r.md.
// Where its scripts and validations live: script/m14/spec/r-completeness.json · fixtures
// validation/m14/fixtures/r/** (`bun run script/m14/run-fixtures.ts --lang r`).
// WHEN THIS FILE CHANGES, EDIT THESE TOO (the co-edit list): docs/analyzers/r.md, the
// spec JSON's emission sites, and every fixture/expectation pinning an edge whose type or target moved.
// Grammar: tree-sitter-r (wasm/tree-sitter-r.wasm).

import type { Node } from "web-tree-sitter"
import { ASTEngine } from "./engine"

/**
 * R assignment operators. The TARGET of an assignment is the side the arrow
 * points away from: `<-`/`<<-`/`=` bind the LEFT side, `->`/`->>` bind the
 * RIGHT side. The grammar exposes `lhs`/`rhs`/`operator` fields, so the target
 * is read from a field rather than from a child index.
 */
const LEFT_BINDING_OPERATORS = new Set(["<-", "<<-", "="])
const RIGHT_BINDING_OPERATORS = new Set(["->", "->>"])
const ASSIGNMENT_OPERATORS = new Set([...LEFT_BINDING_OPERATORS, ...RIGHT_BINDING_OPERATORS])

/** `pkg::name` and `pkg:::name` are both namespace access; the operator field
 *  distinguishes them and the RHS field carries the bare name. */
const NAMESPACE_OPERATORS = new Set(["::", ":::"])

/** Apply-family constructors. An exact set, not a substring test: `indexOf("apply")`
 *  also matched `rapply`, `apply_patch` and any user function containing the word. */
const APPLY_FAMILY = new Set([
  "apply", "sapply", "lapply", "vapply", "mapply", "rapply", "tapply",
  "Map", "mapply", "Reduce", "Filter", "Negate",
])

const TIDYVERSE_NSE = new Set([
  "mutate", "select", "filter", "summarise", "summarize", "group_by", "arrange",
  "aes", "vars", "transmute", "distinct", "slice", "pull", "rename", "relocate",
])

const REACTIVE_CONSTRUCTORS = new Set([
  "reactive", "observe", "observeEvent", "eventReactive", "reactiveVal",
  "reactiveValues", "reactiveExpr", "reactivePoll", "reactiveFileReader",
  "bindCache", "freezeReactiveValue",
])

const STATISTICAL_MODELS = new Set(["lm", "glm", "summary", "glm.nb", "MASS::rlm"])
const DATA_FRAME_CONSTRUCTORS = new Set(["data.frame", "tibble", "as.data.frame", "data.table"])
const ERROR_HANDLERS = new Set(["tryCatch", "withCallingHandlers", "try", "tryCatch"])
const CLEANUP_HANDLERS = new Set(["on.exit", "onLoad", "onUnload"])
const NSE_CAPTURERS = new Set([
  "substitute", "quote", "bquote", "match.call", "match.arg", "enquo", "enquos",
  "expr", "enexpr", "eval", "rlang::enquo", "ensym", "enname", "quo", "quos",
])

/** R6/R5 member lists whose non-function entries are DATA MEMBERS. */
const CLASS_MEMBER_LISTS = new Set(["public", "private", "active"])

/** R5 reference classes declare data in `fields=` and behaviour in `methods=`;
 *  R6 uses `public=`/`private=`/`active=` for both. */
const R5_MEMBER_LISTS = new Set(["fields", "methods"])
/** Lists whose entries are data members by construction, so even a function value
 *  is a declared field rather than a method. */
const DATA_MEMBER_LISTS = new Set(["fields"])

/**
 * THE PACKAGE-NAMESPACE CLAIM — the edge subtypes whose TARGET is a PACKAGE, not a declaration.
 *
 * The three spellings `handleLibrary` (`:2174`, `:2195`) and the `::` branch (`:1968`, `:1993`)
 * write. Membership is a fact about how the edge was EMITTED, never a guess from the target's
 * shape, so the claim cannot creep onto an edge whose target is a member or a file path —
 * `r_source` (`source("helpers.R")`) names a FILE and is deliberately absent.
 */
const PACKAGE_NAMESPACE_SUBTYPES = new Set([
  "library_import",
  "library_dependency",
  "namespace_access",
])

/**
 * Whether a name has the SHAPE of an R PACKAGE NAME, which is not an R identifier.
 *
 * R's `DESCRIPTION` `Package:` field allows letters, digits and dots, requires the name to
 * START with a letter and to END with a letter or digit, and admits a one-letter name. That
 * is a narrower vocabulary than an R identifier: an identifier may contain `_` (illegal in a
 * package name) and may end in a dot (illegal here), and `lmArmadillo.R` is a FILE — the
 * trailing `R` is one reason the subtype guard at the call site runs FIRST and this shape
 * test is the second line of defence, never the only one.
 *
 * Character codes, not a pattern: this analyzer carries no pattern matching at all (the
 * fleet's grammar-conformance audit counts regex literals and would correctly fail on one).
 */
function isPackageNameShape(name: string): boolean {
  if (name.length === 0) return false
  const first = name.charCodeAt(0)
  const firstIsLetter = (first >= 65 && first <= 90) || (first >= 97 && first <= 122)
  if (!firstIsLetter) return false
  if (name.length === 1) return true
  const last = name.charCodeAt(name.length - 1)
  const lastIsAlnum =
    (last >= 65 && last <= 90) || (last >= 97 && last <= 122) || (last >= 48 && last <= 57)
  if (!lastIsAlnum) return false
  for (let i = 1; i < name.length - 1; i++) {
    const c = name.charCodeAt(i)
    const ok = (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 46
    if (!ok) return false
  }
  return true
}

/**
 * THE CLAIM IS READ BEFORE THE COUNT, which is the whole point and the whole risk.
 *
 * `classifyEdge` reads `metadata.languageNamespace` in its OWN branch and returns
 * `externalVerified`/`externalRefuted` from it without ever consulting the symbol table
 * (`incoming-rule.ts:1077-1092`: *"the claim is the sole authority for the OUTCOME and returning
 * early is the point"*). So this claim can never create a tie-break — `resolvedAmongCollision` is
 * untouched by construction, which is the axis this programme measures at ~75% wrong — and it can
 * also take an outcome AWAY from `resolved` where the target happens to be declared. Both
 * directions are measured before it is attached, in
 * `validation/m14/fixtures/r/namespace-claim-price.ts`, and the report
 * (`validation/m14/verification/R-FIX.md`) prints all three.
 */


const PACKAGE_NAMESPACE_LABELS: ReadonlySet<string> = new Set([
  ASTEngine.RelationshipType.Imports,
  ASTEngine.RelationshipType.References,
])




/**
 * THE BASE-R NAMESPACES — the CLOSED, documented set of functions the R BASE PACKAGE puts in
 * scope in every session, and therefore a name no project can declare as its own dependency.
 *
 * ## The gap this closes, measured on THIS corpus (not a sample)
 *
 * Of this lane's 39 unresolved edges in the live store, **25 name one of the spellings below and
 * the project declares NONE of them** (`paste` 1, `tryCatch` 2, `is.symbol` 1, `nzchar` 2,
 * `as.character` 3, `is.name` 2, `return` 3, `is.logical` 1, `is.na` 2, `is.call` 1, `seq.int` 1,
 * `rm` 1, `is.character` 1, `seq_len` 1, `gsub` 1, `nchar` 1, `substr` 1). A bare `paste(...)` in a
 * project that declares no `paste` can only be `base::paste`: the R base package is attached to
 * every session's search path before any file runs, so the name is in scope without an import and
 * no R file on earth can make it a project declaration unless it writes one. The row is not
 * ambiguous and it is not a defect — it is a MISSING CLAIM, and the claim is provable.
 *
 * ## WHY THIS IS NOT THE NAME-MATCH GUESS THE PROGRAMME RETRACTED
 *
 * The retracted rule bound a member call to a declaration by unique name. This does the OPPOSITE:
 * it publishes a claim that the target is NOT a project declaration, and that claim is REFUTABLE
 * two ways — by the name count (a project that declares `length` refutes it, which is why the
 * `strict-absent` policy below makes 4 of this corpus's 5 `length` rows keep their declaration
 * answer instead of being certified) and by the arbiter's own `namespaceMatchOf` check against
 * this list. Every entry is a function documented in R's `base` package, not a name pattern:
 * there is no prefix rule, no case folding, no "looks like a base function".
 *
 * ## Why `strict-absent` is the safety, and why that is worth stating
 *
 * `classifyEdge` honors a `strict-absent` namespace claim ONLY where the run declares nothing for
 * the target (`incoming-rule.ts:2145`: `strictAbsent === true && decls > 0` falls through to the
 * name model). So this claim can ONLY turn an unresolved row into a verified-external one: it has
 * no direction in which it can displace a resolution. That is the same structural argument the
 * rust lane's prelude claim (`real-rust-analyzer.ts` `RUST_PRELUDE_NAMES`) rests on, and the same
 * policy string, so a reader who has verified one has verified this one.
 *
 * ## THE FALSIFIER, PRE-REGISTERED BEFORE THE EMISSION WAS WRITTEN
 *
 * **Any `externalRefuted` on a row this reaches REFUTES the emission rule.** A claim that turns
 * out refuted is a false statement the gate must catch, not a recall improvement.
 *
 * ## WHAT IS DELIBERATELY ABSENT
 *
 * `library()`/`require()` package names are NOT in this list: `cli`, `withr`, `Rcpp` are packages,
 * not base functions, and the separate `certifyPackageNamespaces` claim above already owns them via
 * the file's own declared dependency set. Putting them here would certify a package the file never
 * names, which is the laundering shape this claim exists to avoid.
 */
const R_BASE_NAMESPACE_NAMES: readonly string[] = [
  // ── strings and formatting ───────────────────────────────────────────────────────────────────
  "paste", "paste0", "sprintf", "format", "formatC", "nchar", "nzchar", "substr", "substring",
  "gsub", "sub", "grepl", "grep", "strsplit", "toupper", "tolower", "trimws", "enc2utf8",
  // ── coercion and type predicates ─────────────────────────────────────────────────────────────
  "as.character", "as.numeric", "as.integer", "as.logical", "as.double", "as.complex", "as.raw",
  "as.list", "as.vector", "as.matrix", "as.data.frame", "as.factor", "as.Date", "as.POSIXct",
  "is.character", "is.numeric", "is.integer", "is.logical", "is.double", "is.na", "is.null",
  "is.function", "is.list", "is.matrix", "is.data.frame", "is.factor", "is.call", "is.name",
  "is.symbol", "is.language", "is.environment", "is.atomic", "is.recursive",
  // ── shape, sequence and selection ────────────────────────────────────────────────────────────
  "length", "lengths", "names", "unname", "unlist", "seq_len", "seq_along", "seq.int", "seq",
  // THE FRAME AND DIMENSION VOCABULARY. Added 2026-12-07 after a CONSTRUCTED corpus
  // (`data.frame` shaping, `subset`/`transform` pipelines, S3 dispatch) exercised every one of
  // these and the list did not carry them, so 9 edges read `unresolved` on names the project
  // declares nowhere. All eleven are `package:base`.
  "dim", "nrow", "ncol", "rownames", "colnames", "structure", "subset", "transform",
  "UseMethod", "stopifnot", "list.files",
  "rep", "rep_len", "rev", "sort", "order", "unique", "match", "which", "which.max", "which.min",
  "c", "list", "vector", "numeric", "character", "integer", "logical", "double", "raw", "complex",
  "matrix", "array", "factor", "data.frame", "split", "unsplit",
  // ── the functional core ──────────────────────────────────────────────────────────────────────
  "do.call", "lapply", "sapply", "vapply", "mapply", "Map", "Reduce", "Filter", "Find", "Position",
  "apply", "tapply",
  // ── conditions, handlers and scoping ─────────────────────────────────────────────────────────
  "stop", "warning", "message", "tryCatch", "try", "withCallingHandlers", "suppressWarnings",
  "suppressMessages", "on.exit", "invisible", "return", "missing", "nargs", "match.arg",
  // ── namespaces and environments ──────────────────────────────────────────────────────────────
  "library", "require", "requireNamespace", "loadNamespace", "getNamespace", "asNamespace",
  "assign", "get", "exists", "mget", "rm", "ls", "environment", "parent.frame", "sys.call",
  "sys.function", "sys.nframe",
  // ── evaluation and output ────────────────────────────────────────────────────────────────────
  "substitute", "deparse", "parse", "eval", "quote", "bquote", "expression",
  "print", "cat", "writeLines", "readLines",
  // ── filesystem ───────────────────────────────────────────────────────────────────────────────
  "file.exists", "file.path", "dir.create", "basename", "dirname", "normalizePath",
  // ── arithmetic and aggregation ───────────────────────────────────────────────────────────────
  "abs", "sqrt", "exp", "log", "log2", "log10", "sign", "ceiling", "floor", "round", "trunc",
  "sum", "prod", "min", "max", "range", "mean", "cumsum",
  "any", "all", "identical", "setequal", "isTRUE", "isFALSE", "xor", "ifelse", "switch",
]

/** Membership as a Set, for the certifier that asks it once per edge. */
const R_BASE_NAMESPACE_SET: ReadonlySet<string> = new Set(R_BASE_NAMESPACE_NAMES)

/**
 * How a call was attributed to a source symbol, and how much to trust it.
 * M14 requires every sub-1.0 edge to carry a reason code, so the reason travels
 * with the edge rather than living only in a doc comment.
 */
interface CallAttribution {
  name: string
  confidence: number
  subType: string
  reason: string
}

export class RealRAnalyzer implements ASTEngine.LanguageAnalyzer {
  /**
   * UTF-16 code-unit index -> byte offset, set for the duration of an `analyze` call and
   * cleared on return, so that every `getRange` call populates `byteStart`/`byteEnd`
   * without each of them having to be handed the source text.
   */
  private byteOffsetOf: ((utf16Index: number) => number) | null = null

  analyze(
    rootNode: Node,
    content: string,
    filePath: string,
  ): Omit<ASTEngine.ParseResult, "language" | "metadata"> & { metadata?: Partial<ASTEngine.FileMetadata> } {
    const symbols: ASTEngine.UniversalSymbol[] = []
    const imports: ASTEngine.ImportInfo[] = []
    const exports: ASTEngine.ExportInfo[] = []
    const relationships: ASTEngine.UniversalRelationship[] = []
    const declaredTypes = new Set<string>()
    const metadata: Partial<ASTEngine.FileMetadata> = {
      detectedFrameworks: [],
      patterns: [],
      architecturalInsights: [],
      cyclomaticComplexity: 1,
      linesOfCode: 0,
      dataManipulationIntensity: 0,
      statisticalFocus: 0,
      codeQuality: "excellent",
      architecturalScore: 100,
    }

    if (!rootNode) return { symbols, imports, errors: [] }

    // UTF-16 index -> byte offset, for `byteStart`/`byteEnd` on every range.
    //
    // web-tree-sitter reports startIndex/endIndex as UTF-16 CODE UNITS, while upstream
    // tree-sitter reports BYTES and `range.startIndex` is widely read as a byte offset. The
    // two agree for ASCII and diverge by the surplus UTF-8 bytes before the position, so on
    // a file with an accented character at byte 0 a byte-index consumer slices the wrong
    // span. The existing fields are left exactly as they are -- changing them would break
    // every lane that already reads them -- and the byte offsets are added ALONGSIDE.
    //
    // The index stores only the positions where a character is not one ASCII byte, which for
    // nearly all source files means it is empty and `byteOffset` is the identity. The
    // alternative, a table with one entry per character, would cost memory proportional to
    // file size on every parse to serve a case that is rare.
    const nonAscii: number[] = []   // UTF-16 index of each non-ASCII character
    const surplus: number[] = []    // surplus bytes accumulated BEFORE that index
    for (let i = 0, extra = 0; i < content.length; i++) {
      const c = content.charCodeAt(i)
      if (c < 128) continue
      // Surrogate pairs are two UTF-16 units for one character; count the character once.
      const cp = c >= 0xd800 && c <= 0xdbff ? content.codePointAt(i)! : c
      const units = cp > 0xffff ? 2 : 1
      const bytes = cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4
      nonAscii.push(i)
      surplus.push(extra)
      extra += bytes - units
      if (units === 2) i++
    }
    /** UTF-16 code-unit index -> byte offset, by counting surplus bytes before it. */
    const byteOffset = (utf16Index: number): number => {
      if (nonAscii.length === 0) return utf16Index
      let lo = 0
      let hi = nonAscii.length - 1
      let lastBefore = -1
      while (lo <= hi) {
        const mid = (lo + hi) >> 1
        if (nonAscii[mid] <= utf16Index) { lastBefore = mid; lo = mid + 1 } else { hi = mid - 1 }
      }
      return lastBefore < 0 ? utf16Index : utf16Index + surplus[lastBefore]
    }
    // Held as analyzer state for the rest of this call rather than threaded through the 23
    // `getRange` call sites: a parameter would be noise at every one of them, and omitting
    // it at a site would silently leave the byte fields absent instead of failing.
    this.byteOffsetOf = byteOffset

    /** name -> the line the NAME is written on, so an edge that names the symbol
     *  points at the name rather than at the start of a multi-line declaration. */
    const symbolLine = new Map<string, number>()
    /** (owner, member) -> the line that member's own name is written on. */
    const memberLine = new Map<string, number>()
    /**
     * One class DECLARATION, for the file-scoped `overrides` pass. A NAME is not a
     * declaration: R6 and S7 test suites redeclare `AC` in every `test_that()` block, so
     * keying by name unions member sets that never coexisted.
     */
    type ClassDecl = { line: number; endLine: number; members: Map<string, number>; bases: string[] }
    /** class name -> its declarations in this file, in line order. */
    const classDecls = new Map<string, ClassDecl[]>()

    /** Ambiguity counters, surfaced in metadata so a claim of completeness can be audited. */
    const ambiguity = {
      callsUnresolvedScope: 0,
      callsAttributedThroughClosure: 0,
      heuristicS3Generic: 0,
      // A call whose callee is not a name at all -- `(if (uplo == "U") triu else
      // tril)(x)`. Counted, because the alternative is that these vanish from the totals
      // and a reader cannot tell "no such calls" from "not measured".
      callsToUnnameableCallee: 0,
      // `uses` accounting. The three numbers the `uses` surface cannot hide behind:
      // a member read already carried by `calls`, a member WRITE, and a read with no
      // enclosing named symbol to attribute to. Each is counted rather than dropped,
      // for the reason the counter above states.
      memberReadsSuppressedByCall: 0,
      memberWrites: 0,
      memberReadsUnresolvedScope: 0,
      memberReadsWithComputedIndex: 0,
      // `overrides` accounting, for the same reason: the pass declines to assert an edge
      // when no EARLIER declaration of the base name exists in the file, and the count of
      // those declines is otherwise indistinguishable from "there was nothing to inherit".
      overridesEdgesEmitted: 0,
      overridesBasesNotDeclaredEarlierInFile: 0,
    }

    if (rootNode.hasError) {
      const errStack: Node[] = [rootNode]
      while (errStack.length > 0) {
        const n = errStack.pop()!
        if (n.type === "ERROR" || n.isMissing) {
          if (!metadata.errors) metadata.errors = []
          metadata.errors.push({
            message:
              n.type === "ERROR"
                ? `Unrecoverable syntax region: tree-sitter-r could not parse this subtree. Extraction continued on a best-effort basis, so symbols and relationships inside this range may be missing.`
                : `Missing ${n.type} token: the source is syntactically incomplete at this point. Extraction continued on a best-effort basis.`,
            range: this.getRange(n),
            severity: "warning",
          })
        }
        for (let i = n.namedChildCount - 1; i >= 0; i--) {
          const child = n.namedChild(i)
          if (child) errStack.push(child)
        }
      }
    }

    let loc = 1
    for (let i = 0; i < content.length; i++) {
      if (content[i] === "\n") loc++
    }
    metadata.linesOfCode = loc

    // The walk keeps the chain of ENCLOSING function definitions on an explicit
    // stack, so attributing a call to its enclosing symbol is O(number of nested
    // functions) instead of O(tree depth). Walking `node.parent` per call was
    // quadratic in nesting: a 12,000-deep call chain cost 73 s, because each of
    // the 12,000 calls climbed ~12,000 ancestors.
    const EXIT_MARKER = Symbol("r-exit")
    const stack: Array<Node | symbol> = [rootNode]
    const fnStack: Array<{ node: Node; attribution: CallAttribution | null }> = []

    while (stack.length > 0) {
      const item = stack.pop()
      if (item === EXIT_MARKER) {
        fnStack.pop()
        continue
      }
      if (!item) continue
      const current = item as Node

      const type = current.type

      if (type === "binary_operator") {
        this.handleBinaryOperator(current, symbols, exports, relationships, metadata, declaredTypes, fnStack.length > 0)
      } else if (type === "call") {
        this.handleCall(current, symbols, imports, exports, relationships, metadata, declaredTypes, ambiguity, fnStack)
      } else if (type === "comment") {
        this.handleComment(current, metadata)
      } else if (type === "function_definition") {
        // A `function_definition` nested directly inside another one is tree-sitter-r's
        // wrapper for the body; the outer definition owns the symbol. A definition that
        // is the VALUE of an assignment is emitted by the binary_operator handler.
        const fnParent = current.parent
        const isNestedWrapper = fnParent && fnParent.type === "function_definition"
        const isAssignmentTarget =
          fnParent && fnParent.type === "binary_operator" && this.assignmentTarget(fnParent) === current
        // Anonymous function expressions are executable values, not stable
        // declarations. Named R functions are emitted by the assignment handler;
        // R6/R5 members by the class handlers; S4 generics/methods by handleCall.
        if (!isNestedWrapper && !isAssignmentTarget) {
          this.pushIfUnique(metadata.patterns, "Anonymous Functions")
        }
        // Resolve this definition's owner ONCE, on entry, and remember it for
        // every call in its body.
        fnStack.push({ node: current, attribution: this.resolveFunctionOwner(current) })
        stack.push(EXIT_MARKER)
      } else if (type === "subset" || type === "subset2") {
        this.pushIfUnique(metadata.patterns, "Vectorized Subsetting")
        // `df[["col"]]` is the base-R spelling of a member read and `df$col` is the
        // tidyverse one; both name a member, so both belong to the same surface.
        //
        // This MUST be inside this branch rather than a following `else if`. The walk
        // is one `if / else if` chain, so a separate `else if (type === "subset2" && …)`
        // is unreachable — `type === "subset2"` has already matched above — and the
        // `[[` surface emitted nothing while this fixture reported it missing. A gate
        // that cannot be reached is not a gate.
        if (type === "subset2" && this.stringSubsetIndex(current)) {
          this.handleMemberRead(current, fnStack, relationships, ambiguity)
        }
      } else if (type === "extract_operator") {
        this.handleMemberRead(current, fnStack, relationships, ambiguity)
      } else if (type === "unary_operator" && current.childForFieldName("operator")?.text === "~") {
        this.pushIfUnique(metadata.patterns, "Formula Interface")
        if (metadata.statisticalFocus !== undefined) metadata.statisticalFocus += 10
      }

      if (
        type === "if_statement" ||
        type === "for_statement" ||
        type === "while_statement" ||
        type === "repeat_statement"
      ) {
        if (metadata.cyclomaticComplexity !== undefined) {
          metadata.cyclomaticComplexity++
        }
      }

      // A branch R can never execute declares nothing.
      //
      //     if (FALSE) { sNms <- c("Dim","i","p","x"); L <- lapply(sNms, ...) }
      //
      // is not a declaration, and publishing one is a false positive of a kind the
      // R-oracle could not see: its walk descended into the branch too, so the two agreed on
      // the wrong answer and 8,798/8,798 stayed at 1.0. Found by a red-team cross-check that
      // EVALUATED each file and asked R what it held -- Matrix/data/CAex.R binds `CAex` and
      // nothing else, and the analyzer published three names for it.
      //
      // Only the LITERAL constants FALSE/F/false count. R's parser does not constant-fold, so
      // a variable that happens to hold FALSE is not statically knowable, and treating it as
      // dead would silently drop real declarations -- the failure mode of guessing.
      if (type === "if_statement" && this.isStaticallyFalseCondition(current)) {
        const elseBranch = current.childForFieldName("alternative")
        if (elseBranch) {
          for (let i = elseBranch.childCount - 1; i >= 0; i--) {
            const c = elseBranch.child(i)
            if (c) stack.push(c)
          }
        }
        continue
      }

      for (let i = current.childCount - 1; i >= 0; i--) {
        const child = current.child(i)
        if (child) {
          stack.push(child)
        }
      }
    }

    // `overrides` needs each class DECLARATION's own members and its own bases, and the
    // two have to come from the same declaration. Keying either by name is what produced
    // `Dog -overrides-> name (overrides Pet)` at S7/inst/doc/S7.R:12, where the `Dog` at
    // line 9 declares `properties` but names no parent, and the `parent = Pet` belongs to
    // a DIFFERENT `Dog` at line 74: `classBases` kept the last declaration of a name
    // (:320) while `classMembers` kept the union of all of them, so the two maps
    // described two different classes and every edge between them was invented.
    for (const s of symbols) {
      if (!symbolLine.has(s.name)) symbolLine.set(s.name, this.nameLineOf(s, content))
      if (s.kind !== ASTEngine.SymbolKind.Class) continue
      const line = s.range.startLine
      const bases = (s.metadata?.baseClasses as string[] | undefined) ?? []
      const parent = s.metadata?.parent
      const all = Array.isArray(parent) ? (parent as string[]) : bases
      const decls = classDecls.get(s.name) ?? []
      decls.push({ line, endLine: s.range.endLine, members: new Map(), bases: all })
      classDecls.set(s.name, decls)
    }
    for (const decls of classDecls.values()) decls.sort((a, b) => a.line - b.line)

    // A member belongs to the declaration whose line range contains it. `ownerName` alone
    // cannot say which, because every `AC` in the file reports `ownerName: "AC"`.
    for (const s of symbols) {
      if (!s.ownerName) continue
      if (s.kind !== ASTEngine.SymbolKind.Method && s.kind !== ASTEngine.SymbolKind.Property) continue
      const line = this.nameLineOf(s, content)
      const decls = classDecls.get(s.ownerName)
      if (!decls?.length) continue
      let owner = decls.find(d => line >= d.line && line <= d.endLine)
      if (!owner) {
        // S7 attaches a method to an existing class from OUTSIDE that class's
        // declaration: `method(describe, Dog) <- function(x) …` at
        // S7/inst/doc/S7.R:91 declares a member of the `Dog` declared at line 74. So a
        // member line can sit outside every declaration of its owner, and the binding in
        // scope is the nearest PRECEDING one — the last declaration would be a different
        // class whenever the owner is redeclared later in the file.
        const prior = decls.filter(d => d.line < line)
        owner = prior.length ? prior[prior.length - 1] : decls[0]
      }
      if (!owner.members.has(s.name)) owner.members.set(s.name, line)
    }

    // `exports` edges. The ExportInfo array is the source of truth (it is what
    // roxygen `@export` feeds), and one pass over it means no declaration site
    // can forget to publish the edge. Without this the exported surface existed
    // in the parse result but in no relationship, so it was absent from
    // graph_usages' exports view and from relations.ts' declaration set.
    for (const e of exports) {
      this.pushRel(
        relationships,
        "global",
        e.name,
        ASTEngine.RelationshipType.Exports,
        1.0,
        { rSpecific: true, relationshipSubType: "roxygen_export", declaredKind: e.kind },
        symbolLine.get(e.name) ?? null,
      )
    }

    // `overrides` edges, FILE-SCOPED. A class method that shadows a method of a
    // base class DECLARED IN THIS SAME FILE is a provable override. A base that
    // lives in another package cannot be resolved from syntax, so no edge is
    // invented for it — the scope limit is stated on the edge.
    //
    // DIRECTION. This used to push `(base, member)`, which says "the BASE class's
    // member overrides something". `Child2$render` is what overrides `Base2$render`;
    // the derived declaration is the override and the base declaration is what it
    // overrides. Every other analyzer in this repo runs the edge the other way —
    // real-kotlin-analyzer.ts:537 emits `${ownerName}.${s.name}` -> `${parent}.${s.name}`,
    // real-java-analyzer.ts:1866 emits the overriding task's FQN -> the overridden
    // FQN, and script/m60/objc-line-truth.ts:77 states the line contract in as many
    // words: "an override's line is the overriding declaration". The old direction
    // also put the answer in metadata (`overriddenBy`) while asserting the opposite
    // in the source position, and F12-edges.R is the fixture that shows it: three
    // classes declare `render`, and the single edge read `overrides Base2 -> render`.
    //
    // TARGET stays the bare member name because that is the name R publishes the
    // method under (`name: "render"`, `ownerName: "Base2"`), and an edge whose target
    // resolves to nothing is an edge the graph cannot walk. That leaves a real
    // ambiguity when two classes in one file declare the same member name, so both
    // qualified names ride in metadata where a consumer can read them.
    //
    // BASE RESOLUTION IS BY POSITION. `inherit = AC` is an ordinary lookup evaluated when
    // R6Class() runs, so the base in scope is the nearest PRECEDING declaration of the
    // name — never the union of every declaration of it. Over the admitted corpus this
    // moved the rate at which an independent tree walker re-derives the emitted edges
    // from 45.8% (nearest-first) / 29.9% (nearest-last) to the analyzer and the walker
    // agreeing on one resolution rule; measured by
    // `validation/m14/fixtures/r/probe-overrides-scoping.ts`, whose BLOCK D lists the
    // 6 of 9 files that redeclare a class name (`AC` 19 times in R6's test-clone.R).
    let overridesEdges = 0
    let overridesBasesUnresolved = 0
    for (const [className, decls] of classDecls) {
      for (const decl of decls) {
        if (!decl.members.size || !decl.bases.length) continue
        for (const base of decl.bases) {
          const prior = (classDecls.get(base) ?? []).filter(d => d.line < decl.line)
          const baseDecl = prior.length ? prior[prior.length - 1] : null
          if (!baseDecl) {
            overridesBasesUnresolved++
            continue
          }
          for (const member of baseDecl.members.keys()) {
            if (!decl.members.has(member)) continue
            overridesEdges++
            this.pushRel(relationships, className, member, ASTEngine.RelationshipType.Overrides, 0.95, {
              rSpecific: true,
              relationshipSubType: "object_system_method_override",
              overridingMember: `${className}$${member}`,
              overriddenMember: `${base}$${member}`,
              overriddenClass: base,
              reasonCode: "base_class_declared_in_same_file",
              reason: `\`${className}$${member}\` shadows \`${base}$${member}\`, whose class is declared earlier in this file, so the shadowing member is provably an override`,
              // The OVERRIDING declaration's line, not the overridden one's. Taking the
              // line out of `baseDecl` instead of `decl` put `BC -overrides-> x` on AC's
              // `x` at R6/tests/testthat/test-portable-inheritance.R:194, four lines
              // above the `BC` that declares it.
            }, decl.members.get(member)!)
          }
        }
      }
    }
    ambiguity.overridesBasesNotDeclaredEarlierInFile = overridesBasesUnresolved
    ambiguity.overridesEdgesEmitted = overridesEdges

    this.detectFrameworksFromImports(imports, metadata)

    // Post-loop: add contains for owned symbols (R is top-level, default owner is 'global').
    // The set-based pass keeps relationship generation linear and removes the
    // duplicate contains edges emitted by R6/R5 member extraction.
    const containsKeys = new Set<string>()
    for (const rel of relationships) {
      if (rel.type === ASTEngine.RelationshipType.Contains && rel.source && rel.target) {
        containsKeys.add(`${rel.source}\u001f${rel.target}`)
      }
    }
    for (const s of symbols) {
      const _owner = s.ownerName || s.scope || "global"
      if (_owner) {
        const key = `${_owner}\u001f${s.name}`
        if (containsKeys.has(key)) continue
        containsKeys.add(key)
        this.pushRel(
          relationships,
          _owner,
          s.name,
          ASTEngine.RelationshipType.Contains,
          1.0,
          {},
          symbolLine.get(s.name) ?? s.range,
        )
      }
    }

    // Relationship identity is source/type/target. Preserve one edge per
    // semantic fact even when the same call appears in multiple AST wrappers.
    const uniqueRelationships: ASTEngine.UniversalRelationship[] = []
    const relationshipKeys = new Set<string>()
    for (const rel of relationships) {
      const key = `${rel.type || rel.relationshipType || ""}\u001f${rel.source || rel.from || ""}\u001f${rel.target || rel.to || ""}`
      if (relationshipKeys.has(key)) continue
      relationshipKeys.add(key)
      uniqueRelationships.push(rel)
    }

    // THE PACKAGE-NAMESPACE CLAIM, attached here — after the (type, source, target) collapse, so
    // it is applied to the edges the RESULT carries rather than to emissions that were folded
    // away, and before every counter below reads the list. ADDITIVE ONLY: one metadata key.
    this.certifyPackageNamespaces(uniqueRelationships, symbols)
    // THE BASE-R NAMESPACE CLAIM, attached at the same point and for the same reasons: after the
    // (type, source, target) collapse, so it stamps the edges the RESULT carries; before every
    // counter below reads the list. ADDITIVE ONLY — one metadata key and its policy.
    this.certifyBaseNamespaces(uniqueRelationships, symbols)

    // WHAT THE RESULT ACTUALLY CARRIES, counted AFTER the collapse above.
    //
    // `ambiguity.overridesEdgesEmitted` counts EMISSIONS: one per (class, base, member) triple.
    // Two bases declaring the same member name for one class emit the same (source, target) edge
    // twice, and the loop above keeps one — correctly, because that is one semantic fact. But the
    // analyzer then published the EMISSION count under the name `overridesEdgesEmitted`, so its own
    // report read 118 while the result carried 95, and a whole-corpus census counting the result
    // could not reconcile them. MEASURED:
    // validation/m14/fixtures/r/probe-overrides-edge-accounting.ts — 118 self-reported, 95 after
    // this collapse, 95 through production `parseFile`; the 23 are 14 in
    // R6/tests/testthat/test-clone.R, 8 in R6/tests/testthat/test-finalizer.R and 1 in
    // R6/tests/testthat/test-portable-inheritance.R. A counter that contradicts the census is a
    // defect in one of them, and the fix belongs here: the published key now counts what the RESULT
    // carries, and the collapse is carried beside it rather than dropped.
    const overridesInResult = uniqueRelationships.filter(
      (r) => (r.type || (r as any).relationshipType) === ASTEngine.RelationshipType.Overrides,
    ).length

    // Deduplicate imports by (module, range) so one namespace access is one row.
    const uniqueImports: ASTEngine.ImportInfo[] = []
    const importKeys = new Set<string>()
    for (const imp of imports) {
      const r = imp.range
      const key = `${imp.module ?? ""}\u001f${r ? `${r.startLine}:${r.startColumn}-${r.endLine}:${r.endColumn}` : ""}`
      if (importKeys.has(key)) continue
      importKeys.add(key)
      uniqueImports.push(imp)
    }

    metadata.architecturalInsights = [
      `r.ambiguity.callsUnresolvedScope=${ambiguity.callsUnresolvedScope}`,
      `r.ambiguity.callsAttributedThroughClosure=${ambiguity.callsAttributedThroughClosure}`,
      `r.ambiguity.heuristicS3Generic=${ambiguity.heuristicS3Generic}`,
    ]

    // The comment on the counter's declaration has claimed these are "surfaced in
    // metadata so a claim of completeness can be audited" since the counter was
    // introduced. They were not: the object was created, incremented, and dropped on the
    // floor. That is not a cosmetic gap. `callsUnresolvedScope` is the count of calls the
    // analyzer could not attribute to any symbol, and because 55.6% of call sites in R sit
    // at FILE SCOPE -- R packages are mostly top-level code -- it is the single largest
    // hole in this lane's coverage. A completeness claim that cannot be read is not
    // auditable, and the number that would have exposed it was being discarded.
    //
    // Surfaced as a copy so a later increment cannot mutate the metadata a caller already
    // holds, and under a name that says what it is rather than repeating the internal one.
    ;(metadata as any).callAttribution = {
      unresolvedScope: ambiguity.callsUnresolvedScope,
      throughClosure: ambiguity.callsAttributedThroughClosure,
      heuristicS3Generic: ambiguity.heuristicS3Generic,
      unnameableCallee: ambiguity.callsToUnnameableCallee ?? 0,
      memberReadsSuppressedByCall: ambiguity.memberReadsSuppressedByCall,
      memberWrites: ambiguity.memberWrites,
      memberReadsUnresolvedScope: ambiguity.memberReadsUnresolvedScope,
      memberReadsWithComputedIndex: ambiguity.memberReadsWithComputedIndex,
      // Counts what the RESULT carries, after the (type, source, target) collapse — not the
      // emissions the pass made. See `overridesInResult` above; the two disagree by exactly the
      // number of times two bases of one class declare the same member name.
      overridesEdgesEmitted: overridesInResult,
      /** The pass's raw emission count, before the collapse. */
      overridesEmissionsBeforeDedup: ambiguity.overridesEdgesEmitted,
      /** Emissions collapsed into an edge already present: 23 over the lane's corpus, not lost. */
      overridesEmissionsCollapsedByDedup: ambiguity.overridesEdgesEmitted - overridesInResult,
      // Bases named by `inherit=`/`contains=`/`parent=` that no EARLIER declaration of
      // that name in the same file satisfies. Counted rather than dropped so a reader can
      // see how much of the inheritance graph this pass declines to assert.
      overridesBasesNotDeclaredEarlierInFile: ambiguity.overridesBasesNotDeclaredEarlierInFile,
    }

    this.byteOffsetOf = null
    return {
      symbols,
      imports: uniqueImports,
      relationships: uniqueRelationships,
      exports,
      metadata,
      errors: metadata.errors || [],
    }
  }

  private detectFrameworksFromImports(imports: ASTEngine.ImportInfo[], metadata: Partial<ASTEngine.FileMetadata>) {
    let hasTidyverse = false
    let hasGgplot2 = false
    let hasShiny = false
    let hasPlumber = false
    let hasDataTable = false
    let hasRcpp = false

    for (let i = 0; i < imports.length; i++) {
      const module = imports[i].module
      if (module === "dplyr" || module === "ggplot2" || module === "tidyr" || module === "tidyverse")
        hasTidyverse = true
      if (module === "ggplot2") hasGgplot2 = true
      if (module === "shiny") hasShiny = true
      if (module === "plumber") hasPlumber = true
      if (module === "data.table") hasDataTable = true
      if (module === "Rcpp") hasRcpp = true
    }

    if (hasTidyverse) this.pushIfUnique(metadata.detectedFrameworks, "Tidyverse")
    if (hasGgplot2) this.pushIfUnique(metadata.detectedFrameworks, "ggplot2")
    if (hasShiny) {
      this.pushIfUnique(metadata.detectedFrameworks, "Shiny")
      if (!metadata.frameworkPatterns) metadata.frameworkPatterns = []
      metadata.frameworkPatterns.push({ framework: "Shiny", pattern: "ui/server" })
    }
    if (hasPlumber) this.pushIfUnique(metadata.detectedFrameworks, "Plumber")
    if (hasDataTable) this.pushIfUnique(metadata.detectedFrameworks, "data.table")
    if (hasRcpp) this.pushIfUnique(metadata.detectedFrameworks, "Rcpp")
  }

  private pushIfUnique(arr: string[] | undefined, value: string) {
    if (!arr) return
    let exists = false
    for (let i = 0; i < arr.length; i++) {
      if (arr[i] === value) {
        exists = true
        break
      }
    }
    if (!exists) arr.push(value)
  }

  // ---------------------------------------------------------------- assignments

  /**
   * The two SIDES of an assignment, without deciding which is a declaration.
   *
   * `<-`/`<<-`/`=` bind their LEFT operand. `->`/`->>` bind their RIGHT operand and
   * nothing else — the left side is always a VALUE.
   *
   * This is not a stylistic choice, it is what R does, and it was measured
   * against R 4.4.3's own runtime rather than assumed:
   *
   *     2 -> b          OK, binds b
   *     2 ->> cc        OK, binds cc
   *     identity(1) -> gg   OK, binds gg
   *     bb -> 2         Error: invalid (do_set) left-hand side to assignment
   *     cc ->> 2        Error: invalid (do_set) left-hand side to assignment
   *
   * R desugars both rightward forms to `<-`(value, name) at parse time, so a
   * name on the LEFT of `->` is not a declaration — it is a runtime error, and
   * publishing a symbol for it would invent a binding R refuses to make.
   * tree-sitter-r does NOT desugar (it keeps `->` as an operator), which is
   * exactly why the two sides have to be distinguished here.
   *
   * An earlier revision of this analyzer read whichever side happened to be an
   * identifier. That published `variable e` for `e -> 6` — a construct R
   * rejects. Caught by the R oracle, not by the fixtures, because the fixture
   * had been written to match the same wrong belief.
   */
  private assignmentSides(node: Node): { target: Node | null; value: Node | null } {
    const operator = node.childForFieldName("operator")?.text
    if (operator === undefined) return { target: null, value: null }
    const lhs = node.childForFieldName("lhs")
    const rhs = node.childForFieldName("rhs")
    if (LEFT_BINDING_OPERATORS.has(operator)) return { target: lhs ?? null, value: rhs ?? null }
    if (RIGHT_BINDING_OPERATORS.has(operator)) return { target: rhs ?? null, value: lhs ?? null }
    return { target: null, value: null }
  }

  /**
   * The IDENTIFIER node an assignment binds, or null when it binds something
   * other than a simple name. `->>` is handled here too; it was absent from the
   * operator set entirely, so rightward superassignment produced no symbol.
   */
  private assignmentTarget(node: Node): Node | null {
    const { target } = this.assignmentSides(node)
    return target && target.type === "identifier" ? target : null
  }

  private handleBinaryOperator(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
    exports: ASTEngine.ExportInfo[],
    relationships: ASTEngine.UniversalRelationship[],
    metadata: Partial<ASTEngine.FileMetadata>,
    declaredTypes: Set<string>,
    insideFunction: boolean,
  ): void {
    const operator = node.childForFieldName("operator")?.text
    if (operator === undefined) return

    if (operator === "%>%" || operator === "|>") {
      this.pushIfUnique(metadata.patterns, "Pipe Operations")
      if (metadata.dataManipulationIntensity !== undefined) metadata.dataManipulationIntensity += 20
    }

    if (!ASSIGNMENT_OPERATORS.has(operator)) return

    const { target: targetNode, value } = this.assignmentSides(node)
    if (!targetNode || !value) return

    // S7 method definition: `S7::method(generic, class) <- function(self, ...)`.
    // The bound "name" is a CALL, not an identifier, so it is invisible to the
    // identifier rule below; S7 is the object system current tidyverse and
    // ggplot2 code uses, and 31 method definitions appear in ggplot2 alone.
    if (targetNode.type === "call") {
      this.handleS7Assignment(node, targetNode, value, symbols, relationships, metadata, insideFunction)
      return
    }

    // A name being bound is a declaration. Subsets and `$`/`@` extraction targets are
    // mutations, not stable variable identities, so those are still excluded -- but a
    // target may be written as a STRING as well as bare or backticked, and R accepts all
    // three:
    //
    //     "%+replace%" <- function(e1, e2) ...      # ggplot2/R/theme-current.R:130
    //     "plain quoted" <- 42
    //     `backticked`   <- 1
    //
    // Requiring `identifier` dropped the quoted form entirely, so a name R binds was
    // published by nobody. Found by a red-team cross-check that EXECUTED each file and asked
    // R what it bound: R reported 4 names, the analyzer reported 2. The R-oracle missed it
    // too -- its walk also required a name node -- so 8,798/8,798 was blind to this on BOTH
    // sides, which is the failure mode an oracle written by the same author can have.
    if (targetNode.type === "string") {
      // A quoted target cannot be an S3 `generic.class` name: R dispatches on the literal
      // name, and `"a.b" <- function()` is one name, not a method. So the S3 logic below is
      // deliberately not reached from here.
      const strName = this.unquoteString(targetNode.text)
      if (!strName) return
      if (insideFunction) return
      if (this.hasLocalBoundary(node)) return
      symbols.push({
        name: strName,
        kind: value.type === "function_definition" ? ASTEngine.SymbolKind.Function : ASTEngine.SymbolKind.Variable,
        range: this.getRange(node),
        docstring: this.extractDocstring(node),
        metadata: { rSpecific: true, quotedAssignmentTarget: true, declarationOperator: node.childForFieldName("operator")?.text },
      })
      return
    }
    if (targetNode.type !== "identifier") return
    const name = this.unquoteIdentifier(targetNode.text)
    if (!name) return
    const doc = this.extractDocstring(node)

    // Function-local and `local()`-scoped assignments are execution locals, not
    // file-level declarations. The walk already knows whether an enclosing
    // function is on the stack, so that part is O(1).
    if (insideFunction) return
    if (this.hasLocalBoundary(node)) return

    if (value.type === "function_definition") {
      // An S3 method is registered under `generic.class`; the dot is part of the
      // name, so the generic is the prefix. A leading dot is not a separator.
      const isS3Method = name.indexOf(".") > 0

      symbols.push({
        name,
        kind: isS3Method ? ASTEngine.SymbolKind.Method : ASTEngine.SymbolKind.Function,
        range: this.getRange(node),
        signature: this.extractSignature(value),
        docstring: doc,
        parameters: this.extractParameters(value),
        metadata: { rSpecific: true, isS3Method, declarationOperator: operator },
      })

      if (isS3Method) {
        this.pushIfUnique(metadata.patterns, "S3 Object System")
        const toName = name.substring(0, name.indexOf("."))
        // A dotted name is R's registration convention, but nothing in the FILE
        // proves the generic exists, so the edge is a labelled heuristic.
        this.pushRel(
          relationships,
          name,
          toName,
          ASTEngine.RelationshipType.Implements,
          0.8,
          {
            relationshipSubType: "s3_method",
            reasonCode: "s3_dotted_name_convention",
            reason:
              "R registers S3 methods by the `generic.class` naming convention; the generic itself is not declared in this file, so the target is inferred from the name.",
          },
          node,
        )
      }

      if (doc && this.roxygenHasTag(doc, "@export"))
        exports.push({ name, kind: isS3Method ? ASTEngine.SymbolKind.Method : ASTEngine.SymbolKind.Function })
      return
    }

    if (value.type === "call") {
      const handled = this.handleClassSystemAssignment(
        node,
        name,
        value,
        symbols,
        exports,
        relationships,
        metadata,
        declaredTypes,
        doc,
        insideFunction,
      )
      if (handled) return
    }

    // Reached only for module-level identifier assignments whose value is not a
    // function and not a recognized class-system constructor; field mutations
    // and all function-local assignments returned above.
    symbols.push({
      name,
      kind: this.isAllCapsName(name) ? ASTEngine.SymbolKind.Constant : ASTEngine.SymbolKind.Variable,
      range: this.getRange(node),
      docstring: doc,
      metadata: { rSpecific: true, declarationOperator: operator },
    })
    if (doc && this.roxygenHasTag(doc, "@export"))
      exports.push({ name, kind: this.isAllCapsName(name) ? ASTEngine.SymbolKind.Constant : ASTEngine.SymbolKind.Variable })
  }

  /**
   * Declare an R5 reference class from its constructor call, for BOTH spellings.
   *
   * R5's `setRefClass("Name", fields=, methods=, contains=)` registers a generator under
   * the DECLARED name whether or not the call is bound to a variable — reference classes
   * are registered in the package's namespace at evaluation time. The corpus says so
   * plainly: `r-Rcpp/R/00_classes.R` declares `C++Field`, `C++OverloadedMethods` and
   * `C++Constructor` as BARE statements, and the analyzer published none of them, because
   * the only path that recognised the constructor was the assignment-RHS one. The loss is
   * not only three symbols: a statement-form class's `contains=` clause produced no
   * `extends`/`mixes_in` edge either.
   *
   * `rangeNode` is the node the symbol's range is taken from: the assignment when the call
   * is bound to a name (the declaration begins at the binding), the CALL itself when it is
   * a statement.
   *
   * The class name must be a literal string in the first positional argument. An R5 class
   * whose name is computed at runtime (`setRefClass(Class, ...)` in a factory) has no
   * publishable identity, and naming it after a variable would fabricate a declaration —
   * so those publish nothing, deliberately.
   */
  private declareR5Class(
    rangeNode: Node,
    name: string,
    callNode: Node,
    symbols: ASTEngine.UniversalSymbol[],
    exports: ASTEngine.ExportInfo[],
    relationships: ASTEngine.UniversalRelationship[],
    declaredTypes: Set<string>,
    doc: string | undefined,
    patterns: string[] | undefined,
  ): void {
    const baseClasses = this.extractNamedArguments(callNode, "contains")
    const composesList = this.compositionClauseIsList(callNode, "contains")
    symbols.push({
      name,
      kind: ASTEngine.SymbolKind.Class,
      range: this.getRange(rangeNode),
      docstring: doc,
      metadata: { rSpecific: true, type: "R5", isR5Class: true, baseClasses },
    })
    declaredTypes.add(name)
    if (patterns) this.pushIfUnique(patterns, "R5 Reference Classes")
    for (const bc of baseClasses) {
      // Same split as S4's `setClass`: the keyword is the same, so the shape decides the
      // label — one class is a supertype (`extends`), a list composes member providers
      // (`mixes_in`). R5's `contains=` is the reference-class spelling of S4's.
      const type = composesList
        ? ASTEngine.RelationshipType.MixesIn
        : ASTEngine.RelationshipType.Extends
      const subType = composesList ? "r5_composes" : "r5_inherits"
      this.pushRel(relationships, name, bc, type, 1.0, { relationshipSubType: subType }, this.namedArgumentNode(callNode, "contains", bc))
    }
    this.extractR5Members(callNode, name, symbols, relationships, doc)
    if (doc && this.roxygenHasTag(doc, "@export")) exports.push({ name, kind: ASTEngine.SymbolKind.Class })
  }

  /** Returns true when the call was recognized as a class-system constructor. */
  private handleClassSystemAssignment(
    node: Node,
    name: string,
    callNode: Node,
    symbols: ASTEngine.UniversalSymbol[],
    exports: ASTEngine.ExportInfo[],
    relationships: ASTEngine.UniversalRelationship[],
    metadata: Partial<ASTEngine.FileMetadata>,
    declaredTypes: Set<string>,
    doc: string | undefined,
    insideFunction: boolean,
  ): boolean {
    const fnNode = callNode.childForFieldName("function")
    const fnName = this.calleeName(fnNode)

    if (fnName === "R6Class") {
      const baseClasses = this.extractNamedArguments(callNode, "inherit")
      symbols.push({
        name,
        kind: ASTEngine.SymbolKind.Class,
        range: this.getRange(node),
        docstring: doc,
        metadata: { rSpecific: true, type: "R6", isR6Class: true, baseClasses },
      })
      declaredTypes.add(name)
      for (const bc of baseClasses) {
        this.pushRel(relationships, name, bc, ASTEngine.RelationshipType.Extends, 1.0, { relationshipSubType: "r6_inherits" }, this.namedArgumentNode(callNode, "inherit", bc))
      }
      this.extractR6Members(callNode, name, symbols, relationships, doc)
      if (doc && this.roxygenHasTag(doc, "@export")) exports.push({ name, kind: ASTEngine.SymbolKind.Class })
      return true
    }

    if (fnName === "setRefClass") {
      this.declareR5Class(node, name, callNode, symbols, exports, relationships, declaredTypes, doc, metadata.patterns)
      return true
    }

    // ── ggproto: ggplot2's OWN inheritance idiom, and the ONE R object system unmodelled ────────
    //
    // `StatBin <- ggproto("StatBin", Stat, ...)` declares a class whose PARENT is the positional
    // second argument — not `contains=` (R5) and not `inherit` (R6). Measured on the ggplot2
    // corpus: 219 `ggproto(` declarations, 143 `X <- ggproto("X", ...)` class declarations of which
    // 130 name a non-NULL parent, 13 are roots, 36 distinct parents, and EVERY parent is an indexed
    // R symbol (`Geom` 27, `Stat` 30, `Coord` 5, `Position` 6, `Guide` 5, `Scale`, `Layer`).
    //
    // THE DEFECT THIS CLOSES: the analyzer contained ZERO occurrences of the string `ggproto`, so
    // the store reported `extends = 9` (all S7) and `super_types` populated for 0 of 4,032 R
    // symbols. A clean 9 over 130 real inheritance edges is a zero that was never measured — the
    // campaign's recurring hazard — and it failed the "all kinds implemented" and "no unknown"
    // criteria through the same cause.
    //
    // The parent is POSITIONAL, so `extractNamedArguments` cannot find it; a named-argument scan for
    // `contains`/`inherit` returns nothing on this corpus.
    if (fnName === "ggproto") {
      const args = this.getArgumentsNode(callNode)
      let parentName: string | null = null
      let parentNode: Node | null = null
      if (args) {
        // arg 0 is the class's own name as a string literal; arg 1 is the parent.
        const positional: Node[] = []
        for (let i = 0; i < args.namedChildCount; i++) {
          const a = args.namedChild(i)
          if (a && a.type === "argument" && !a.childForFieldName("name")) positional.push(a)
        }
        const second = positional[1] ?? null
        if (second) {
          const valNode = second.childForFieldName("value") ?? second.namedChild(0)
          if (valNode) {
            const text = valNode.text.trim()
            // `NULL` is an explicit root class, not a parent. Anything that is a bare identifier
            // names a parent; a call or a string is not a static supertype.
            // Character scan, not a regexp: `real-r-analyzer.ts` carries no pattern matching
            // (criterion 8; the M12 census enforces it). Equivalent to
            // `/^[A-Za-z.][A-Za-z0-9._]*$/`: first char letter or '.', rest letters/digits/'.'/'_'.
            if (valNode.type !== "null" && text !== "NULL" && this.isBareIdentifierShape(text)) {
              parentName = text
              parentNode = valNode
            }
          }
        }
      }

      symbols.push({
        name,
        kind: ASTEngine.SymbolKind.Class,
        range: this.getRange(node),
        docstring: doc,
        metadata: {
          rSpecific: true,
          type: "ggproto",
          isGgprotoClass: true,
          baseClasses: parentName ? [parentName] : [],
        },
      })
      declaredTypes.add(name)
      if (metadata.patterns) this.pushIfUnique(metadata.patterns, "ggproto classes")
      if (parentName) {
        this.pushRel(
          relationships,
          name,
          parentName,
          ASTEngine.RelationshipType.Extends,
          1.0,
          {
            rSpecific: true,
            relationshipSubType: "ggproto_inherits",
            reasonCode: "ggproto-parent-is-a-positional-static-argument",
            reason: `\`${name} <- ggproto("${name}", ${parentName})\` names \`${parentName}\` as its parent in argument position 2, which is a static inheritance edge in ggplot2's object system`,
          },
          parentNode,
        )
      }
      // Members are the call's NAMED arguments after the parent — `compute_group = function(...)`.
      // `extractMemberLists` reads only arguments that HAVE a name, so the two positional ones
      // (the class's own name and its parent) are skipped by construction — no extra parameter.
      this.extractMemberLists(callNode, name, symbols, relationships, new Set<string>(), {
        methodMeta: { isR6Method: true },
        methodSubType: "ggproto_method",
        system: "ggproto",
      })
      if (doc && this.roxygenHasTag(doc, "@export")) exports.push({ name, kind: ASTEngine.SymbolKind.Class })
      return true
    }

    if (fnName === "moduleServer") {
      symbols.push({
        name,
        kind: ASTEngine.SymbolKind.Function, // Mapped as functional component
        range: this.getRange(node),
        docstring: doc,
        metadata: { rSpecific: true, isShinyModuleServer: true, framework: "Shiny" },
      })
      this.pushIfUnique(metadata.patterns, "Shiny Modules")
      if (doc && this.roxygenHasTag(doc, "@export")) exports.push({ name, kind: ASTEngine.SymbolKind.Function })
      return true
    }

    if (fnName === "cppFunction" || fnName === "cxxfunction") {
      symbols.push({
        name,
        kind: ASTEngine.SymbolKind.Function,
        range: this.getRange(node),
        docstring: doc,
        metadata: { rSpecific: true, isInlineCpp: true, crossLanguage: "cpp" },
      })
      this.pushIfUnique(metadata.patterns, "Rcpp / Inline C++")
      if (doc && this.roxygenHasTag(doc, "@export")) exports.push({ name, kind: ASTEngine.SymbolKind.Function })
      return true
    }

    if (REACTIVE_CONSTRUCTORS.has(fnName)) {
      symbols.push({
        name,
        kind: ASTEngine.SymbolKind.Function,
        range: this.getRange(node),
        docstring: doc,
        metadata: { rSpecific: true, isReactive: true, reactiveType: fnName },
      })
      return true
    }

    // S4 declarations assigned to a name (`Gen <- setGeneric("foo")`) get their
    // symbol from handleCall under the DECLARED name; the binding itself is also a
    // real R object, so it is recorded and linked rather than silently dropped.
    if (fnName === "new_class" || fnName === "new_base_class") {
      // `Foo <- S7::new_class("Foo", ...)`; when the binding and the declared
      // class name differ (`class_gg <- S7::new_class("gg", ...)`) the DECLARED
      // name is the class identity — it is what `S7::method(print, gg)` names —
      // and the binding is a real R object in its own right, so both are emitted
      // and linked rather than one silently replacing the other.
      const s7Args = this.getArgumentsNode(callNode)
      // The node as well as the text: it is the line that NAMES the class, which is not
      // necessarily the line the call starts on.
      const declaredNode = this.stringArgumentNodeAt(s7Args, 0)
      const declared = declaredNode ? this.stringNodeText(declaredNode) : undefined
      const className = declared || name
      // With no declared string, `className` falls back to the binding name, which the
      // enclosing assignment already names. Falling back to the CALL node then keeps the
      // edge on a line that mentions the binding, rather than inventing a position.
      const classNameNode = declaredNode ?? node
      symbols.push({
        name: className,
        kind: ASTEngine.SymbolKind.Class,
        range: this.getRange(node),
        docstring: doc,
        metadata: { rSpecific: true, type: "S7", isS7Class: true, parent: this.extractNamedArguments(callNode, "parent") },
      })
      declaredTypes.add(className)
      this.pushIfUnique(metadata.patterns, "S7 Object System")
      if (declared && declared !== name) {
        symbols.push({
          name,
          kind: ASTEngine.SymbolKind.Variable,
          range: this.getRange(node),
          docstring: doc,
          metadata: { rSpecific: true, isS7ClassBinding: true, boundClass: className },
        })
        this.pushRel(relationships, name, className, ASTEngine.RelationshipType.References, 1.0, { rSpecific: true, relationshipSubType: "s7_class_binding" }, classNameNode)
      }
      for (const parent of this.extractNamedArguments(callNode, "parent")) {
        this.pushRel(relationships, className, parent, ASTEngine.RelationshipType.Extends, 1.0, { rSpecific: true, relationshipSubType: "s7_parent" }, this.namedArgumentNode(callNode, "parent", parent))
      }
      const propertyHolder = this.namedArgumentValue(callNode, "properties")
      if (propertyHolder && propertyHolder.type === "call" && this.calleeName(propertyHolder.childForFieldName("function")) === "list") {
        const entries = this.getArgumentsNode(propertyHolder)
        if (entries) {
          for (let i = 0; i < entries.namedChildCount; i++) {
            const entry = entries.namedChild(i)
            if (entry?.type !== "argument") continue
            const propName = entry.childForFieldName("name")
            if (!propName) continue
            const prop = this.unquoteIdentifier(propName.text)
            symbols.push({
              name: prop,
              kind: ASTEngine.SymbolKind.Property,
              range: this.getRange(propName),
              ownerName: className,
              ownerKind: ASTEngine.SymbolKind.Class,
              docstring: "",
              metadata: { rSpecific: true, isS7Property: true, objectSystem: "S7" },
            })
            this.pushRel(relationships, className, prop, ASTEngine.RelationshipType.Contains, 1.0, { rSpecific: true, relationshipSubType: "s7_property" }, propName)
          }
        }
      }
      // The EXPORT names the R BINDING, not the declared class name.
      //
      // `#' @export` on `class_logical <- new_base_class("logical")` marks the object
      // bound on the LEFT for export, so roxygen2 writes `export(class_logical)`. This
      // line pushed `className`, so it emitted `exports global -> logical` and no
      // `exports global -> class_logical` — and the symbol layer eleven lines above
      // had already published BOTH names and linked them with an `s7_class_binding`
      // edge, so the graph simultaneously asserted that `logical` is not the package's
      // export and that the package exports `logical`.
      //
      // S7's own roxygen-generated NAMESPACE settles which is right, and it is not a
      // matter of opinion: `export(class_logical)` is at S7/NAMESPACE:66, there are 25
      // `export(class_*)` lines, and `export(logical)` / `export(double)` /
      // `export(integer)` appear ZERO times in the file. Found by the lane oracle
      // (validation/m14/fixtures/r/oracle-r.ts) as 17 UNEXPLAINED `exports` edges.
      //
      // The kind follows the symbol actually published under `name`: the binding is a
      // `Variable` when the declared name differs (line 814) and the `Class` itself when
      // it does not.
      if (doc && this.roxygenHasTag(doc, "@export")) {
        exports.push({ name, kind: declared && declared !== name ? ASTEngine.SymbolKind.Variable : ASTEngine.SymbolKind.Class })
      }
      return true
    }

    if (fnName === "setGeneric" || fnName === "setMethod" || fnName === "setClass" || fnName === "setValidity") {
      symbols.push({
        name,
        kind: ASTEngine.SymbolKind.Variable,
        range: this.getRange(node),
        docstring: doc,
        metadata: {
          rSpecific: true,
          isS4Binding: true,
          bindingFor: fnName,
          note: "R binds the S4 generator/definition to this name; the declaration itself is emitted under its declared class/generic name.",
        },
      })
      this.pushRel(relationships, name, name, ASTEngine.RelationshipType.References, 1.0, { rSpecific: true, relationshipSubType: "s4_binding" }, node)
      return true
    }

    return false
  }

  private sameNode(a: Node | null | undefined, b: Node | null | undefined): boolean {
    if (!a || !b) return false
    return a.startIndex === b.startIndex && a.endIndex === b.endIndex
  }

  /**
   * Push one relationship, stamping `line_number` with the 1-based line of the
   * node that NAMES the edge.
   *
   * M59.A7 (#825) established this convention across the analyzer family (33 of
   * 44 analyzers carry it): the line is the node the edge's TARGET is written as
   * — a call's callee leaf, a member's own entry, a base class's argument — not
   * the construct that merely contains it. A missing line is honest, so a call
   * with no node to ask omits the field rather than writing a fabricated 0.
   * The R analyzer previously carried no line on any edge, so every R
   * relationship was unlocatable in the graph and the LSP.
   */
  private pushRel(
    out: ASTEngine.UniversalRelationship[],
    source: string | undefined,
    target: string | undefined,
    type: ASTEngine.RelationshipType,
    confidence: number,
    metadata: Record<string, any>,
    namingNode?: { startPosition: { row: number }; startLine?: number } | { startLine?: number } | Node | number | null,
  ): void {
    if (!source || !target) return
    const rel: ASTEngine.UniversalRelationship = { source, target, type, confidence, metadata }
    // A `Node` is 0-based; a symbol range and a bare `number` are already
    // 1-based. Only a real, positive line is written: a missing line is honest,
    // a fabricated 0 is not.
    let line: number | undefined
    if (typeof namingNode === "number") line = namingNode
    else if (namingNode) {
      const row = (namingNode as any).startPosition?.row
      line = typeof row === "number" ? row + 1 : (namingNode as any).startLine
    }
    if (typeof line === "number" && Number.isFinite(line) && line > 0) rel.line_number = line
    out.push(rel)
  }

  /**
   * CERTIFY THE EDGES WHOSE TARGET IS A PACKAGE NAMESPACE — R's base and dependency packages are
   * not repositories in this corpus, so no key space it can build will ever answer them.
   *
   * THE DEFECT THIS CLOSES. `library(cli)` and `cli::cli_abort()` reach the graph as a dependency
   * on `cli`, and the arbiter reads `imports`/`references` target `cli` and finds no declaration
   * of it anywhere in the project — which is TRUE, and which is what `unresolved` means. The lane
   * measures this class at **660 of its 8,785-edge residual** on its own 400-file draw
   * (`validation/m14/verification/R-FIX.md` §3: `imports:bare-name 330 · references:bare-name
   * 330`, top targets `cli 61 · withr 38 · lifecycle 19 · utils 18 · testthat 14 · Rcpp 13`), while
   * publishing NOTHING the arbiter reads. This is the fleet's finding (a) in its claim form: the
   * analyzer already HOLDS the namespace — it is the edge's target — and never declares it.
   *
   * WHY THIS IS NOT A BLANKET EXTERNAL MARKER, and the distinction is the one that matters. The
   * claim does not say "this did not resolve". It says **the target's ROOT is a language
   * namespace, and here is the closed list of packages this FILE names** — decidable from R's own
   * semantics, because `library(x)` LOADS a package and `x::f` is only legal when `x` IS one. It is
   * the shape five other lanes already carry: hcl's `BUILTIN_ROOTS`, python's
   * `PY_BUILTIN_NAMESPACE` (whose class is this class in its own words — *"Python's runtime
   * namespace is not a project, so `dict`, `tuple`, `object` … can never be answered by any key
   * space this corpus builds"*), zig's `["std"]`, powershell's `["System"]`, graphql's built-in
   * scalars. The evidence list is the file's own dependency set, so widening it is a visible act on
   * the edge rather than an opaque boolean (property 2 of `NAMESPACE_CLAIM_KEY`).
   *
   * FIVE GUARDS, each evidential, mirroring the python lane's `certifyLanguageNamespaceRoutes`:
   *   1. the edge's SUBTYPE is one whose target is a package by construction
   *      (`PACKAGE_NAMESPACE_SUBTYPES`) — never inferred from the spelling alone;
   *   2. the target IS in the file's declared package list — the claim's evidence;
   *   3. the target is package-name-shaped (`isPackageNameShape`) as well as listed;
   *   4. the file does not DECLARE the name itself — `cli <- function(...)` makes `cli` a
   *      declaration in this file and the claim would then be false;
   *   5. the edge carries no claim already (`languageNamespace` is undefined), so an edge that
   *      another mechanism already explains keeps that mechanism.
   *
   * THE TARGET IS NEVER REWRITTEN AND NO PRE-EXISTING FIELD CHANGES: one additive metadata key.
   * Every other byte of every edge this lane emitted is identical, which is what makes the
   * before/after table a measurement of this claim and of nothing else.
   *
   * WHAT IT CANNOT DO, stated here rather than discovered later. The analyzer sees ONE FILE, so
   * guard 4 covers only the file's own declarations: where the PROJECT declares a symbol that
   * shares a package's name — `methods()` in S7, the `Matrix` CLASS in the Matrix package — the
   * claim still wins and the edge reads `externalVerified` instead of `resolved`. That is 40 edges
   * on the 400-file draw, each one a name-coincidence in ANOTHER file (gate intent:
   * `arbitraryTwin`, the class this programme's brief calls the cross-file hazard), and they are
   * enumerated in `namespace-claim-price.ts` and in the report rather than absorbed.
   */
  /**
   * THE BASE-R NAMESPACE CLAIM — `strict-absent`, and the rule is stated where the list is.
   *
   * THE FOUR GUARDS, each one a fact rather than a preference:
   *
   *   1. **CALLS AND USES ONLY.** The two edge types whose target IS a name looked up on the
   *      search path. Every other type names something else — a `contains` edge has no lookup at
   *      all, and `imports`/`references` targets of a package are the OTHER claim's business.
   *   2. **EXACT SPELLING IN THE CLOSED LIST.** No prefix, no case folding, no "looks like a base
   *      function". `R_BASE_NAMESPACE_NAMES` is transcribed from the base package's own function
   *      names, one per line, so a reader can check any single entry.
   *   3. **NO SECOND CLAIM.** An edge already certified keeps its mechanism, so a reader can always
   *      see which one spoke. This is the same guard `certifyPackageNamespaces` runs.
   *   4. **NOT A NAME THIS FILE DECLARES.** The second line of defence behind `strict-absent`: a
   *      file that writes `length <- function(...)` is naming ITS OWN function, and certifying it
   *      external would be wrong even though the arbiter would then fall through and let the
   *      declaration win. Stated here so the emission is honest on its own terms.
   *
   * THE TARGET IS NEVER REWRITTEN AND NO PRE-EXISTING FIELD CHANGES: one additive metadata key
   * plus its policy. Every other byte of every edge this lane emitted is identical, which is what
   * makes the before/after a measurement of this claim and of nothing else.
   *
   * RETURNS the number of edges certified, so the caller can print it and a probe can assert it.
   */
  private certifyBaseNamespaces(
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
  ): number {
    /** GUARD 4 — a name this FILE declares is a declaration here, not the base package's. */
    const declaredHere = new Set<string>()
    for (const s of symbols) {
      const name = String(s?.name ?? "")
      if (name.length > 0) declaredHere.add(name)
    }
    let certified = 0
    for (const rel of relationships) {
      const md = rel.metadata as Record<string, any> | undefined
      if (!md || typeof md !== "object") continue
      /** GUARD 1 — only the two edge types whose target is a search-path lookup. */
      const label = String(rel.type || (rel as any).relationshipType || "")
      if (label !== ASTEngine.RelationshipType.Calls && label !== ASTEngine.RelationshipType.Uses) continue
      /** GUARD 3 — one claim per edge. */
      if (md.languageNamespace !== undefined || md.packageScope !== undefined ||
          md.importedName !== undefined || md.external !== undefined ||
          md.isExternal !== undefined || md.isExternalTarget !== undefined) continue
      const target = String(rel.target ?? "")
      /** GUARD 2 — a bare name, spelled exactly as the list carries it. */
      if (target.length === 0 || target.indexOf(":") >= 0 || target.indexOf("$") >= 0) continue
      if (!R_BASE_NAMESPACE_SET.has(target)) continue
      if (declaredHere.has(target)) continue
      // Literal keys, not the arbiter's exported constants: this analyzer imports nothing from
      // script/, which is a verification tree — an analyzer that imported from the gate could
      // drift the gate's own contract into the product without anyone noticing.
      md.languageNamespace = [target]
      md.languageNamespacePolicy = "strict-absent"
      md.languageClaimSet = "r-base-namespace"
      certified++
    }
    return certified
  }

  private certifyPackageNamespaces(
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
  ): number {
    /** GUARD 1 + 2 — the declared evidence list: the packages THIS FILE names. */
    const packages = new Set<string>()
    for (const rel of relationships) {
      const label = String(rel.type || (rel as any).relationshipType || "")
      if (!PACKAGE_NAMESPACE_LABELS.has(label)) continue
      const md = (rel.metadata ?? {}) as Record<string, any>
      if (!PACKAGE_NAMESPACE_SUBTYPES.has(String(md.relationshipSubType ?? ""))) continue
      const tgt = String(rel.target ?? "")
      // GUARD 3 — a file PATH (`cpp/attributes.cpp`) is never admitted to the list.
      if (isPackageNameShape(tgt)) packages.add(tgt)
    }
    if (packages.size === 0) return 0
    const roots = [...packages].sort()
    /** GUARD 4 — a name this file declares is a declaration here, not a namespace. */
    const declaredHere = new Set<string>()
    for (const s of symbols) {
      const name = String(s?.name ?? "")
      if (name.length > 0) declaredHere.add(name)
    }
    let certified = 0
    for (const rel of relationships) {
      const md = rel.metadata as Record<string, any> | undefined
      if (!md || typeof md !== "object") continue
      // GUARD 5 — one claim per edge, and an edge that already carries this one is left alone.
      if (md.languageNamespace !== undefined) continue
      const label = String(rel.type || (rel as any).relationshipType || "")
      if (!PACKAGE_NAMESPACE_LABELS.has(label)) continue
      if (!PACKAGE_NAMESPACE_SUBTYPES.has(String(md.relationshipSubType ?? ""))) continue
      const tgt = String(rel.target ?? "")
      if (!packages.has(tgt)) continue
      if (declaredHere.has(tgt)) continue
      md.languageNamespace = [...roots]
      certified++
    }
    return certified
  }

  /**
   * The bare name a call/namespace refers to, read from grammar FIELDS.
   *
   *   identifier          -> its own text
   *   namespace_operator -> the `rhs` field (`R6::R6Class` -> `R6Class`,
   *                         `R6:::R6Class` -> `R6Class`, `base::sqrt` -> `sqrt`)
   *   extract_operator   -> the `rhs` field (`obj$method` -> `method`)
   *
   * The previous `fnNode.text.split("::")` was both a source-text scan and
   * wrong: it turned `R6:::R6Class` into `:R6Class`, and it silently missed every
   * namespaced call whose `::` form differed from the bare name.
   */
  private calleeName(fnNode: Node | null | undefined): string {
    if (!fnNode) return ""
    if (fnNode.type === "namespace_operator" || fnNode.type === "extract_operator") {
      const rhs = fnNode.childForFieldName("rhs")
      if (rhs) {
        if (rhs.type === "identifier" || rhs.type === "dots") return this.unquoteIdentifier(rhs.text)
        return this.unquoteIdentifier(rhs.text)
      }
      return ""
    }
    if (fnNode.type === "identifier") return this.unquoteIdentifier(fnNode.text)
    // A callee is nameable when its own text IS an R name -- and it is that simple, with
    // no list of node types involved.
    //
    // The previous version of this line was a blanket `return unquoteIdentifier(
    // fnNode.text)`, which turned ANY node's source text into a function's name. R can
    // CALL a non-name, and when it does the text became the target:
    //
    //     chol2inv((if (uplo == "U") triu else tril)(x), ...)
    //
    // produced a `calls` edge whose target was the whole string
    // `(if (uplo == "U") triu else tril)`. 75 such edges in the pinned corpora. A
    // relationship target that is a copy of the caller's own source is not a
    // relationship; it is the analysis quoting its input back.
    //
    // An earlier attempt at this fix ALLOWLISTED node types, which was the wrong axis and
    // cost real coverage: the grammar gives `return` its own node type, so every
    // `return(x)` in the corpus stopped producing an edge -- 1,089 removals the audit
    // could not explain. `return` is a name; it is a name the grammar happens to
    // tokenize specially. Asking whether the TEXT is a name gets that right without
    // enumerating the grammar, and it stays right if the grammar adds a node type.
    if (this.isRName(fnNode.text)) return this.unquoteIdentifier(fnNode.text)
    return ""
  }

  /**
   * Is this text an R name? R's rule: a letter or a `.` not followed by a digit, then
   * letters, digits, `.` and `_`; or a backtick-quoted name, inside which almost
   * anything is legal. Letters beyond ASCII are accepted, since R source is frequently
   * UTF-8 and a name is a name in any alphabet.
   *
   * Character codes rather than a regexp, to keep the analyzer free of pattern matching.
   * This is the only place the analyzer inspects a node's TEXT to decide what it is -- the
   * grammar's node types do not carry a "this is a name" flag -- and it is listed in the
   * documentation's inventory of text operations.
   */
  /**
   * `^[A-Za-z.][A-Za-z0-9._]*$` as a character scan. A bare R identifier shape for the ggproto
   * parent argument: first char letter or '.', the rest letters, digits, '.' or '_'. No regexp.
   */
  private isBareIdentifierShape(text: string): boolean {
    if (text.length === 0) return false
    const c0 = text.charCodeAt(0)
    const firstOk = (c0 >= 65 && c0 <= 90) || (c0 >= 97 && c0 <= 122) || c0 === 46
    if (!firstOk) return false
    for (let i = 1; i < text.length; i++) {
      const c = text.charCodeAt(i)
      const ok =
        (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 46 || c === 95
      if (!ok) return false
    }
    return true
  }

  private isRName(text: string): boolean {
    if (text.length === 0) return false
    if (text.charCodeAt(0) === 96) {
      return text.length >= 2 && text.charCodeAt(text.length - 1) === 96
    }
    const isLetter = (c: number) =>
      (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 0xc0 && c <= 0x24f) || (c >= 0x370 && c <= 0x1fff)
    const isDigit = (c: number) => c >= 48 && c <= 57
    const first = text.charCodeAt(0)
    let i = 0
    if (first === 46) {
      i = 1
      if (i < text.length && isDigit(text.charCodeAt(i))) return false
    } else if (!isLetter(first)) {
      return false
    }
    for (; i < text.length; i++) {
      const c = text.charCodeAt(i)
      if (isLetter(c) || isDigit(c) || c === 46 || c === 95) continue
      return false
    }
    return true
  }

  /**
   * R identifiers may be backtick-quoted; the backticks are syntax, not part of
   * the name. tree-sitter-r reports a quoted identifier as a plain `identifier`
   * whose text still carries the backticks, so exactly one leading/trailing
   * backtick pair is removed. Nothing else is inspected.
   */
  private unquoteIdentifier(text: string): string {
    if (text.length >= 2 && text.charCodeAt(0) === 96 && text.charCodeAt(text.length - 1) === 96) {
      return text.substring(1, text.length - 1)
    }
    return text
  }

  /**
   * S7 (rlang's object system) declarations, whose assigned name is a CALL:
   *
   *   `Foo        <- S7::new_class("Foo", parent = Bar, properties = list(...))`
   *   `S7::method(print, class_foo) <- function(self, ...) ...`
   *
   * Neither has an identifier on the left, so both were previously invisible:
   * no symbol, and calls inside the body attributed to a source string that was
   * never a symbol.
   */
  private handleS7Assignment(
    node: Node,
    targetCall: Node,
    value: Node,
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
    metadata: Partial<ASTEngine.FileMetadata>,
    insideFunction: boolean,
  ) {
    const base = this.calleeName(targetCall.childForFieldName("function"))
    if (insideFunction) return

    if (base === "method" || base === "S7_method") {
      if (value.type !== "function_definition") return
      const tArgs = this.getArgumentsNode(targetCall)
      const genericNode = this.firstPositionalValue(tArgs)
      const classNode = this.secondPositionalValue(tArgs)
      if (!genericNode) return
      const generic = this.nodeAsName(genericNode)
      // S7 dispatches on a SET of classes: `S7::method(`+`, list(class_a, class_b))`.
      // The owner is the first class in that list, and it must be the first
      // NAMED argument, so a positionally-indexed list is not mistaken for one.
      let owner: string | undefined
      if (classNode) {
        owner = this.nodeAsName(classNode) || undefined
        if (!owner && classNode.type === "call" && this.calleeName(classNode.childForFieldName("function")) === "list") {
          const listArgs = this.getArgumentsNode(classNode)
          for (let i = 0; listArgs && i < listArgs.namedChildCount; i++) {
            const entry = listArgs.namedChild(i)
            if (entry?.type !== "argument") continue
            if (entry.childForFieldName("name")) continue
            const v = this.nodeAsName(entry.childForFieldName("value"))
            if (v) { owner = v; break }
          }
        }
      }
      if (!generic) return
      this.pushIfUnique(metadata.patterns, "S7 Object System")
      symbols.push({
        name: generic,
        kind: ASTEngine.SymbolKind.Method,
        range: this.getRange(node),
        ownerName: owner,
        ownerKind: owner ? ASTEngine.SymbolKind.Class : undefined,
        signature: this.extractSignature(value),
        parameters: this.extractParameters(value),
        docstring: this.extractDocstring(node),
        metadata: {
          rSpecific: true,
          isS7Method: true,
          s7Generic: generic,
          s7Class: owner,
          objectSystem: "S7",
        },
      })
      if (owner) {
        this.pushRel(relationships, owner, generic, ASTEngine.RelationshipType.Contains, 1.0, { rSpecific: true, relationshipSubType: "s7_method" }, genericNode)
      }
      return
    }

    if (base === "new_class" || base === "new_base_class") {
      const cArgs = this.getArgumentsNode(targetCall)
      const declared = cArgs ? this.stringArgumentAt(cArgs, 0) : undefined
      const name = declared || (value.type === "identifier" ? this.unquoteIdentifier(value.text) : "")
      if (!name) return
      this.pushIfUnique(metadata.patterns, "S7 Object System")
      symbols.push({
        name,
        kind: ASTEngine.SymbolKind.Class,
        range: this.getRange(node),
        docstring: this.extractDocstring(node),
        metadata: { rSpecific: true, type: "S7", isS7Class: true },
      })
      for (const parent of this.extractNamedArguments(targetCall, "parent")) {
        this.pushRel(relationships, name, parent, ASTEngine.RelationshipType.Extends, 1.0, { rSpecific: true, relationshipSubType: "s7_parent" }, this.namedArgumentNode(targetCall, "parent", parent))
      }
      const propertyHolder = this.namedArgumentValue(targetCall, "properties")
      if (propertyHolder && propertyHolder.type === "call" && this.calleeName(propertyHolder.childForFieldName("function")) === "list") {
        const entries = this.getArgumentsNode(propertyHolder)
        if (entries) {
          for (let i = 0; i < entries.namedChildCount; i++) {
            const entry = entries.namedChild(i)
            if (entry?.type !== "argument") continue
            const propName = entry.childForFieldName("name")
            if (!propName) continue
            symbols.push({
              name: this.unquoteIdentifier(propName.text),
              kind: ASTEngine.SymbolKind.Property,
              range: this.getRange(propName),
              ownerName: name,
              ownerKind: ASTEngine.SymbolKind.Class,
              docstring: "",
              metadata: { rSpecific: true, isS7Property: true, objectSystem: "S7" },
            })
            this.pushRel(relationships, name, this.unquoteIdentifier(propName.text), ASTEngine.RelationshipType.Contains, 1.0, { rSpecific: true, relationshipSubType: "s7_property" }, propName)
          }
        }
      }
    }
  }

  /** An identifier or string node read as a name. */
  private nodeAsName(node: Node | null | undefined): string {
    if (!node) return ""
    if (node.type === "string") return this.stringNodeText(node)
    if (node.type === "identifier" || node.type === "dots") return this.unquoteIdentifier(node.text)
    return ""
  }

  /** The value of a named argument of a call, or null. */
  /**
   * True when the node sits inside a `local({ ... })` body.
   *
   * `local()` is the one construct in ordinary R that evaluates an expression in a
   * NEW environment without introducing a `function_definition` node, so the
   * function-ancestor test cannot see it. Assignments inside it are NOT file-level
   * bindings: R's `local()` creates a child environment and nothing escapes.
   *
   * Found by the R oracle, not by reading: dplyr's test-across.R binds
   * `_local_var` inside `local({ ... })` and the analyzer was publishing it as a
   * global variable. A plain `{ ... }` block inside a call is deliberately NOT
   * treated as a boundary, because R evaluates that in the CALLING frame and the
   * binding really is global.
   */
  private hasLocalBoundary(node: Node): boolean {
    let current: Node | null = node
    while (current) {
      const parent: Node | null = current.parent
      if (!parent) return false
      // NOT a boundary, and this was measured rather than assumed: R binds a name
      // assigned inside a SUBSET index, inside parentheses, and as a call argument.
      // Verified on R 4.4.3:
      //   m[ci <- 1]                 binds ci
      //   (r12 <- 5)[-1]             binds r12
      //   f(r12 <- 5)                binds r12
      //   tru[i.lt <- 1] <- c(2,3,4) binds i.lt AND tru
      // An earlier revision treated a `subset` ancestor as a scope boundary on the
      // reasoning that a complex assignment is evaluated "in the indexing context".
      // That is wrong, and it silently dropped four real bindings; the R oracle
      // caught it. Only `local()` and function bodies are boundaries.
      if (parent.type === "braced_expression" || parent.type === "parenthesized_expression") {
        // The block is usually the VALUE of an argument, so the chain to the call
        // is block -> argument -> arguments -> call, not block -> call.
        let owner: Node | null = parent
        for (let hop = 0; hop < 3 && owner; hop++) {
          const up: Node | null = owner.parent
          if (!up) break
          if (up.type === "call") {
            const fn = up.childForFieldName("function")
            if (fn && this.calleeName(fn) === "local") return true
            break
          }
          owner = up
        }
      }
      current = parent
    }
    return false
  }

  /**
   * The line a symbol's NAME is written on.
   *
   * A declaration's range starts where the declaration starts, which for a
   * multi-line `Cls <- R6Class(` is the line ABOVE the name, and for an S4 slot
   * is the whole `setClass` call. M59.A7's convention is the line that NAMES the
   * edge, so a `contains` edge is stamped with the name's own line, found by
   * searching the symbol's own range for its name text. Falls back to the range's
   * start when the name is synthesized (an S4 `validity` method has no literal
   * token in the source).
   */
  /**
   * Whether `at` is the start of the IDENTIFIER `name` in `segment`, rather than a place
   * where those characters merely occur.
   *
   * R identifiers continue with letters, digits, `.` and `_`, so `theme` occurs inside
   * `class_theme` and `sizes` inside `resize`. A substring search cannot tell those apart
   * from the real thing, and the consequence is a relationship pointing at a line that
   * does not name its target: `class_theme <- S7::new_class(` on line 219 matched
   * `theme`, so `global exports theme` and `global contains theme` were attributed to 219
   * while the class name is written on 220. Eight such edges in ggplot2's all-classes.R.
   *
   * A backtick-quoted name is a special case: inside backticks almost anything is legal,
   * so only the closing backtick is excluded, and the backticks themselves are not part of
   * the name.
   */
  private isIdentifierOccurrence(segment: string, at: number, name: string): boolean {
    // Character codes, not a regexp: the analyzer carries no pattern matching at all, and
    // the grammar-conformance audit counts regex literals and would (correctly) fail on
    // one. The first version of this line was `/[A-Za-z0-9._]/.test(ch)`.
    const isPart = (ch: string | undefined) => {
      if (ch === undefined) return false
      const c = ch.charCodeAt(0)
      return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 46 || c === 95
    }
    const before = at > 0 ? segment[at - 1] : undefined
    if (before === "`") {
      // Inside backticks almost anything is legal, so a backticked name ends only at the
      // closing backtick.
      return segment[at + name.length] === "`"
    }
    // The only thing that disqualifies a position is a preceding identifier character.
    // An allowlist of "acceptable" delimiters would be longer, easier to get wrong, and
    // would reject the exotic ones; `$`, `::`, `=`, `(`, `,` and whitespace all work here
    // for free because none of them is an identifier part.
    if (isPart(before)) return false
    const after = segment[at + name.length]
    return !isPart(after)
  }

  private nameLineOf(symbol: ASTEngine.UniversalSymbol, content: string): number {
    const start = symbol.range.startIndex
    const end = symbol.range.endIndex
    if (typeof start !== "number" || typeof end !== "number" || end > content.length || end <= start) {
      return symbol.range.startLine
    }
    const segment = content.substring(start, end)
    // Every occurrence is examined, not just the first: a later one may be the real
    // identifier while an earlier one is a substring. The scan is over the symbol's own
    // range, so it is bounded by the declaration and cannot walk the file.
    let at = -1
    for (let from = 0; from <= segment.length - symbol.name.length; from++) {
      const i = segment.indexOf(symbol.name, from)
      if (i === -1) break
      if (this.isIdentifierOccurrence(segment, i, symbol.name)) { at = i; break }
      from = i
    }
    if (at === -1) return symbol.range.startLine
    let line = symbol.range.startLine
    for (let i = 0; i < at; i++) if (segment.charCodeAt(i) === 10) line++
    return line
  }

  /**
   * The node that NAMES `wanted` inside a named argument's value, used to stamp a
   * relationship's line. Looks in `c(...)`/`list(...)` element lists first, then
   * in the argument's own value, so `inherit = c("A","B")`, `inherit = "A"` and
   * `parent = Bar` all resolve to the node that actually spells the name.
   */
  private namedArgumentNode(node: Node, argName: string, wanted: string): Node | null {
    const args = this.getArgumentsNode(node)
    if (!args) return null
    for (let i = 0; i < args.namedChildCount; i++) {
      const arg = args.namedChild(i)
      if (arg?.type !== "argument") continue
      if (arg.childForFieldName("name")?.text !== argName) continue
      const value = arg.childForFieldName("value")
      if (!value) continue
      if (value.type === "call") {
        const inner = this.getArgumentsNode(value)
        if (inner) {
          for (let j = 0; j < inner.namedChildCount; j++) {
            const entry = inner.namedChild(j)
            if (!entry) continue
            if (entry.type === "argument") {
              const nm = entry.childForFieldName("name")
              const v = entry.childForFieldName("value")
              const text = nm?.text ?? (v ? this.baseClassNodeName(v) : "")
              if (text === wanted) return nm ?? v ?? entry
            } else {
              if (this.baseClassNodeName(entry) === wanted) return entry
            }
          }
        }
        if (this.baseClassNodeName(value) === wanted) return value
        continue
      }
      // `baseClassNodeName` and not `nodeAsName`: the five callers are all base-class
      // arguments, and `nodeAsName` returns "" for the `pkg::Parent` spelling, which left the
      // edge real but unstamped — `BC -extends-> AC` published with no line. An edge whose
      // line is unknown is not wrong, but it is unattributable, and this one is attributable.
      if (this.baseClassNodeName(value) === wanted) return value
    }
    return null
  }

  private namedArgumentValue(node: Node, argName: string): Node | null {
    const args = this.getArgumentsNode(node)
    if (!args) return null
    for (let i = 0; i < args.namedChildCount; i++) {
      const arg = args.namedChild(i)
      if (arg?.type !== "argument") continue
      if (arg.childForFieldName("name")?.text === argName) return arg.childForFieldName("value")
    }
    return null
  }

  /** The second positional argument value of a call. */
  private secondPositionalValue(args: Node | null): Node | null {
    if (!args) return null
    let seen = 0
    for (let i = 0; i < args.namedChildCount; i++) {
      const arg = args.namedChild(i)
      if (!arg || arg.type === "comma") continue
      if (arg.type === "argument") {
        if (arg.childForFieldName("name")) continue
        const v = arg.childForFieldName("value")
        if (seen === 1) return v
        seen++
        continue
      }
      if (seen === 1) return arg
      seen++
    }
    return null
  }

  private isAllCapsName(name: string): boolean {
    if (!name || name.length < 2) return false
    let hasLetter = false
    for (let i = 0; i < name.length; i++) {
      const c = name[i]
      if ((c >= "a" && c <= "z") || (c >= "A" && c <= "Z")) {
        hasLetter = true
        if (c >= "a" && c <= "z") return false
      }
    }
    return hasLetter
  }

  // ------------------------------------------------------------ R6 / R5 members

  /**
   * R6 members. Inside `public=`/`private=`/`active=` a named entry is either a
   * METHOD (value is a `function_definition`) or a DATA MEMBER (any other value).
   * Data members are declarations too: they are the class's public surface and
   * are read as `self$name`, so omitting them hides the class API entirely.
   *
   * Only entries with a real `name` FIELD are members. The earlier
   * `childForFieldName("name") || child(0)` fallback turned an unnamed list
   * element holding a function into a Method whose "name" was the function's own
   * source text — a phantom declaration invented from syntax.
   */
  private extractR6Members(
    callNode: Node,
    className: string,
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
    _doc: string | undefined,
  ) {
    this.extractMemberLists(callNode, className, symbols, relationships, CLASS_MEMBER_LISTS, {
      methodMeta: { isR6Method: true },
      methodSubType: "r6_method",
      system: "R6",
    })
  }

  private extractR5Members(
    callNode: Node,
    className: string,
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
    _doc: string | undefined,
  ) {
    this.extractMemberLists(callNode, className, symbols, relationships, R5_MEMBER_LISTS, {
      methodMeta: { isR5Method: true },
      methodSubType: "r5_method",
      system: "R5",
    })
  }

  private extractMemberLists(
    callNode: Node,
    className: string,
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
    listNames: Set<string>,
    opts: { methodMeta: Record<string, any>; methodSubType: string; system: string },
  ) {
    const argsNode = this.getArgumentsNode(callNode)
    if (!argsNode) return
    for (let i = 0; i < argsNode.childCount; i++) {
      const arg = argsNode.child(i)
      if (!arg || arg.type !== "argument") continue
      const argNameNode = arg.childForFieldName("name")
      if (!argNameNode) continue
      const listName = argNameNode.text
      if (!listNames.has(listName)) continue
      const listNode = arg.childForFieldName("value")
      if (!listNode || listNode.type !== "call") continue
      if (this.calleeName(listNode.childForFieldName("function")) !== "list") continue
      const entries = this.getArgumentsNode(listNode)
      if (!entries) continue

      for (let j = 0; j < entries.childCount; j++) {
        const entry = entries.child(j)
        if (!entry || entry.type !== "argument") continue
        // A member without a name field is not a member.
        const memberNameNode = entry.childForFieldName("name")
        const memberValue = entry.childForFieldName("value")
        if (!memberNameNode || !memberValue) continue
        const memberName = this.unquoteIdentifier(memberNameNode.text)
        if (!memberName) continue

        // A `fields=` list is data by construction (R5 reference classes), so a
        // function stored there is a declared field, not a method. In
        // `public=`/`private=`/`active=`/`methods=` a function value is a method.
        const isMethod = memberValue.type === "function_definition" && !DATA_MEMBER_LISTS.has(listName)
        if (isMethod) {
          symbols.push({
            name: memberName,
            kind: ASTEngine.SymbolKind.Method,
            range: this.getDeclarationRange(memberNameNode, memberValue),
            signature: this.extractSignature(memberValue),
            parameters: this.extractParameters(memberValue),
            docstring: "",
            ownerName: className,
            ownerKind: ASTEngine.SymbolKind.Class,
            metadata: {
              rSpecific: true,
              ...opts.methodMeta,
              memberList: listName,
              ownerClass: className,
              objectSystem: opts.system,
            },
          })
        } else {
          symbols.push({
            name: memberName,
            kind: ASTEngine.SymbolKind.Property,
            range: this.getDeclarationRange(memberNameNode, memberValue),
            ownerName: className,
            ownerKind: ASTEngine.SymbolKind.Class,
            docstring: "",
            metadata: {
              rSpecific: true,
              isObjectSystemField: true,
              memberList: listName,
              ownerClass: className,
              objectSystem: opts.system,
            },
          })
        }
        this.pushRel(
          relationships,
          className,
          memberName,
          ASTEngine.RelationshipType.Contains,
          1.0,
          {
            relationshipSubType: isMethod ? opts.methodSubType : `${opts.system.toLowerCase()}_field`,
            visibility: listName,
            memberKind: isMethod ? "method" : "field",
          },
          memberNameNode,
        )
      }
    }
  }

  // ----------------------------------------------------------------- parameters

  private getParametersNode(node: Node): Node | null {
    const byField = node.childForFieldName("parameters")
    if (byField) return byField
    for (let i = 0; i < node.childCount; i++) {
      const c = node.child(i)
      if (c && c.type === "parameters") return c
    }
    return null
  }

  /**
   * A parameter's default lives in the grammar's `default` FIELD. The analyzer
   * asked for `default_value`, which this grammar does not define, so the lookup
   * was always null and the analyzer fell back to scanning the parameter's raw
   * text for an `=`. Using the field removes the dead branch, removes the text
   * scan, and additionally recovers the default EXPRESSION, which was being
   * computed and then discarded.
   *
   * `...` arrives as a `parameter` whose `name` field is a `dots` node, so rest
   * parameters are recognized by node type rather than by their text.
   */
  private extractParameters(node: Node): ASTEngine.Parameter[] {
    const params: ASTEngine.Parameter[] = []
    const parametersNode = this.getParametersNode(node)
    if (parametersNode) {
      for (let i = 0; i < parametersNode.childCount; i++) {
        const p = parametersNode.child(i)
        if (p && p.type === "parameter") {
          const nameNode = p.childForFieldName("name")
          if (!nameNode) continue
          const defaultValueNode = p.childForFieldName("default")
          const isRest = nameNode.type === "dots"
          const param: ASTEngine.Parameter = {
            name: this.unquoteIdentifier(nameNode.text),
            isOptional: !!defaultValueNode,
          }
          if (defaultValueNode) param.defaultValue = defaultValueNode.text
          if (isRest) param.isRest = true
          params.push(param)
        }
      }
    }
    return params
  }

  private handleComment(node: Node, metadata: Partial<ASTEngine.FileMetadata>): void {
    if (node.text.startsWith("#'")) {
      this.pushIfUnique(metadata.patterns, "Roxygen Documentation")
    }
  }

  /**
   * Roxygen tags live inside a single `comment` token — the grammar exposes no
   * sub-structure for them — so a tag is recognised only at a tag position
   * (start of line, after `#'` and optional spaces). A loose substring test also
   * fired on prose such as "not @exported".
   */
  private roxygenHasTag(doc: string, tag: string): boolean {
    let lineStart = 0
    while (lineStart <= doc.length) {
      let lineEnd = doc.indexOf("\n", lineStart)
      if (lineEnd === -1) lineEnd = doc.length
      const line = doc.substring(lineStart, lineEnd)
      if (line.startsWith("#'")) {
        let i = 2
        while (i < line.length && (line[i] === " " || line[i] === "\t")) i++
        if (line.startsWith(tag, i)) {
          const after = line.charAt(i + tag.length)
          if (after === "" || after === " " || after === "\t") return true
        }
      }
      lineStart = lineEnd + 1
    }
    return false
  }

  private getArgumentsNode(node: Node): Node | null {
    const byField = node.childForFieldName("arguments")
    if (byField) return byField
    for (let i = 0; i < node.childCount; i++) {
      const c = node.child(i)
      if (c && c.type === "arguments") return c
    }
    return null
  }

  /** Positional arguments of a call, in source order, `argument` nodes unwrapped. */
  private positionalArguments(args: Node): Node[] {
    const out: Node[] = []
    for (let i = 0; i < args.namedChildCount; i++) {
      const arg = args.namedChild(i)
      if (!arg || arg.type === "comma") continue
      if (arg.type !== "argument") {
        out.push(arg)
        continue
      }
      // A named argument is an option, not a positional value; keep it visible
      // to callers that care (library/require) by leaving the wrapper in place.
      out.push(arg)
    }
    return out
  }

  /** The first POSITIONAL (unnamed) argument value of a call, or null. */
  private firstPositionalValue(args: Node | null): Node | null {
    if (!args) return null
    for (let i = 0; i < args.namedChildCount; i++) {
      const arg = args.namedChild(i)
      if (!arg || arg.type === "comma") continue
      if (arg.type === "argument") {
        if (arg.childForFieldName("name")) continue // named -> an option
        return arg.childForFieldName("value")
      }
      return arg
    }
    return null
  }

  // ------------------------------------------------------------------ member reads

  /**
   * The `arguments` of a `subset2`, i.e. `x[[ ... ]]` -- not the same node as the
   * `arguments` of a `call`. The grammar gives the field the same name in both, so
   * reading it off the wrong node kind returns null and the count is 0 rather than
   * wrong, which is the failure mode worth avoiding here.
   */
  private subset2Arguments(node: Node): Node | null {
    if (node.type !== "subset2") return null
    return node.childForFieldName("arguments")
  }

  /**
   * The NAME a `subset2` indexes by, when it indexes by a string literal:
   * `df[["col"]]` -> `col`. Returns null for `df[[i]]` and `df[[get_col()]]`,
   * because a computed index does not name a member and naming one anyway would be
   * the fabrication this lane's ontology workstream warns about.
   *
   * Only `[[` is read, never `[`. In R the two are not interchangeable: `df[["col"]]`
   * is a member lookup, while `df["col"]` on a plain list is a CHARACTER SUBSET that
   * evaluates to NULL, and on a data.frame it is a column selection by a rule R
   * documents separately (exact, then partial match). Publishing the string index of
   * a `[` as a member name would put a `uses` edge on an expression R does not treat
   * as a member read at all.
   */
  private stringSubsetIndex(node: Node): string | null {
    const args = this.subset2Arguments(node)
    if (!args) return null
    for (let i = 0; i < args.namedChildCount; i++) {
      const arg = args.namedChild(i)
      if (!arg || arg.type !== "argument") continue
      const value = arg.childForFieldName("value")
      if (value && value.type === "string") {
        const name = this.stringNodeText(value)
        if (name) return name
      }
    }
    return null
  }

  /**
   * The MEMBER NAME an `extract_operator` reads, or null when the right side does
   * not name one. `obj$member` and `obj@slot` name a member by construction; a
   * computed right side (`obj[[which()]]` is a different node, but `obj$f()`-shaped
   * and interpolated forms exist) does not, so no edge is emitted and the case is
   * counted.
   */
  private extractOperatorMember(node: Node): string | null {
    if (node.type !== "extract_operator") return null
    const operator = node.childForFieldName("operator")?.text
    if (operator !== "$" && operator !== "@") return null
    const rhs = node.childForFieldName("rhs")
    if (!rhs) return null
    if (rhs.type === "identifier") return this.unquoteIdentifier(rhs.text) || null
    if (rhs.type === "string") return this.stringNodeText(rhs) || null
    return null
  }

  /**
   * Is this node the `function` field of an enclosing `call`?
   *
   * Compared by RANGE and not by object identity: web-tree-sitter allocates a fresh
   * JS wrapper on every accessor call, so `parent.childForFieldName("function") === n`
   * is false for the very node it just returned. The walk that built this gate first
   * compared identities and reported zero callee-position nodes out of 11,216 --
   * a number that reads as a fact about R and is a bug in the gate.
   *
   * `pkg::obj$fn(...)` is the wrapped form the second clause exists for: the
   * `namespace_operator` occupies the call's function field and the `extract_operator`
   * is its `rhs`.
   */
  private isCalleePosition(node: Node): boolean {
    const parent = node.parent
    if (!parent) return false
    if (parent.type === "call") return this.sameNode(parent.childForFieldName("function"), node)
    if (parent.type === "extract_operator" || parent.type === "namespace_operator") {
      if (this.sameNode(parent.childForFieldName("rhs"), node)) return this.isCalleePosition(parent)
    }
    return false
  }

  /**
   * Is this member access the TARGET of an assignment, i.e. a write?
   * `obj$field <- v` and `obj$field <<- v` store into the member; they do not read
   * it. `x <- obj$field` reads. The two sides are read off the grammar's operator
   * field through `assignmentSides`, so the rightward forms are handled by the same
   * rule that already decides which side an assignment binds -- not by a second,
   * possibly disagreeing, test.
   */
  private isMemberWrite(node: Node): boolean {
    const parent = node.parent
    if (!parent || parent.type !== "binary_operator") return false
    return this.sameNode(this.assignmentSides(parent).target, node)
  }

  /**
   * A `uses` edge for one member read of a value.
   *
   * THE RULE, and why it is this rule: in R, `obj$member`, `obj@slot` and
   * `df[["col"]]` all READ a named member of something. Reading a member is not
   * calling anything, so it is not a `calls` edge, and it is not a package
   * dependency, so it is not an `imports` edge. It is the same construct the Python
   * and Julia lanes publish as `uses` (`python:1425` `isMemberRead`,
   * `script/m14/oracles/julia-refs.ts` on `a.b`), and it is by a wide margin the
   * largest thing this analyzer was not reading: measured over 1,890 real R files
   * (`validation/m14/fixtures/r/probe-surfaces.ts`), the corpus holds 9,108
   * `extract_operator` nodes of which **1,012 are the callee of a call** and
   * **8,096 are not**. Before this method all 8,096 produced nothing.
   *
   * FOUR GATES, each of which exists because the alternative is a false edge:
   *
   *   1. not the callee of a call -- `obj$method()` is already a `calls` edge whose
   *      target is `obj$method`. Publishing a second edge to `method` would be the
   *      same fact under two labels, which is the `uses`/`references`/`calls`
   *      confusion the workstream names as question 4.
   *   2. not the target of an assignment -- `obj$field <- v` writes.
   *   3. the member must be NAMEABLE -- a computed right side yields no edge, and is
   *      counted rather than dropped.
   *   4. an enclosing named symbol must exist -- the same attribution rule `calls`
   *      uses, including the 0.7 closure case, so the two surfaces cannot disagree
   *      about who owns a body. 55.6% of R's call sites are at file scope, so this
   *      gate suppresses a large number and that number is reported in
   *      `metadata.callAttribution.memberReadsUnresolvedScope` rather than lost.
   *
   * CONFIDENCE is the ATTRIBUTION's, not a constant, and that is the whole point of
   * reading it from `enclosingAttribution` rather than writing 1.0: the member name
   * is a certain parse fact, but the OWNER of a body reached through an anonymous
   * function is inferred, so the edge is 0.7 there exactly as a `calls` edge in the
   * same body is. A `uses` edge that reported 1.0 while the `calls` edge beside it
   * reported 0.7 would be a confidence that measures the label rather than the
   * evidence, and the honesty contract §4 ratio would then understate this lane's
   * guesswork by exactly the closure cases. Every edge below 1.0 carries a
   * `reasonCode` and a `reason`.
   *
   * The RECEIVER is recorded in metadata, not in the edge target, so the edge binds
   * to a symbol with the member's own name -- which is what makes it joinable with
   * the `property` symbols R6/R5/S4/S7 publish, and is the convention the Python and
   * Julia lanes follow.
   */
  private handleMemberRead(
    node: Node,
    fnStack: Array<{ node: Node; attribution: CallAttribution | null }>,
    relationships: ASTEngine.UniversalRelationship[],
    ambiguity: {
      memberReadsSuppressedByCall: number
      memberWrites: number
      memberReadsUnresolvedScope: number
      memberReadsWithComputedIndex: number
    },
  ): void {
    const member = node.type === "extract_operator" ? this.extractOperatorMember(node) : this.stringSubsetIndex(node)
    if (!member) {
      if (node.type === "extract_operator") ambiguity.memberReadsWithComputedIndex++
      return
    }
    if (this.isCalleePosition(node)) {
      ambiguity.memberReadsSuppressedByCall++
      return
    }
    if (this.isMemberWrite(node)) {
      ambiguity.memberWrites++
      return
    }
    const attribution = this.enclosingAttribution(fnStack)
    if (!attribution) {
      ambiguity.memberReadsUnresolvedScope++
      return
    }
    const receiver = this.memberReadReceiver(node)
    const inferred = attribution.subType !== "function"
    this.pushRel(
      relationships,
      attribution.name,
      member,
      ASTEngine.RelationshipType.Uses,
      attribution.confidence,
      {
        rSpecific: true,
        relationshipSubType: "member_read",
        memberAccessOperator: node.type === "extract_operator" ? node.childForFieldName("operator")?.text : "[[",
        ...(receiver ? { receiver } : {}),
        ...(inferred
          ? { attributionSubType: attribution.subType, reasonCode: attribution.reason, reason: attribution.reason }
          : {}),
      },
      this.memberNameNode(node),
    )
  }

  /**
   * The receiver of a member read, when it is itself a plain NAME, for metadata
   * only. A receiver that is an expression (`pkg::obj$fn`, `get_obj()$field`) is
   * omitted rather than interpolated: the edge target never carries source text, and
   * a metadata field that quotes the input back is the same smell in a place where
   * nobody is looking at it.
   */
  private memberReadReceiver(node: Node): string | null {
    const lhs = node.type === "extract_operator" ? node.childForFieldName("lhs") : node.childForFieldName("function")
    if (!lhs) return null
    if (lhs.type === "identifier") return this.unquoteIdentifier(lhs.text) || null
    return null
  }

  /** The node that WRITES the member name, which is where the edge's line comes from. */
  private memberNameNode(node: Node): Node {
    if (node.type === "extract_operator") {
      const rhs = node.childForFieldName("rhs")
      if (rhs && (rhs.type === "identifier" || rhs.type === "string")) return rhs
    }
    const args = this.subset2Arguments(node)
    if (args) {
      for (let i = 0; i < args.namedChildCount; i++) {
        const arg = args.namedChild(i)
        if (!arg || arg.type !== "argument") continue
        const value = arg.childForFieldName("value")
        if (value && value.type === "string") return value
      }
    }
    return node
  }

  // ----------------------------------------------------------------------- call

  private handleCall(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
    imports: ASTEngine.ImportInfo[],
    exports: ASTEngine.ExportInfo[],
    relationships: ASTEngine.UniversalRelationship[],
    metadata: Partial<ASTEngine.FileMetadata>,
    declaredTypes: Set<string>,
    ambiguity: { callsUnresolvedScope: number; callsAttributedThroughClosure: number; heuristicS3Generic: number; callsToUnnameableCallee: number },
    fnStack: Array<{ node: Node; attribution: CallAttribution | null }>,
  ): void {
    const fnNode = node.childForFieldName("function")
    if (!fnNode) return

    const fnName = this.calleeName(fnNode)
    const args = this.getArgumentsNode(node)

    // Namespace access is a dependency. Both `::` and `:::` are matched off the
    // `operator` FIELD: the previous `child(1)?.text === "::"` test missed every
    // `pkg:::internal()` call, which is how packages reach other packages'
    // internals.
    if (fnNode.type === "namespace_operator") {
      const ns = fnNode.childForFieldName("lhs")
      const op = fnNode.childForFieldName("operator")?.text
      if (ns && op && NAMESPACE_OPERATORS.has(op)) {
        imports.push({
          module: this.unquoteIdentifier(ns.text),
          names: [],
          range: this.getRange(fnNode),
          isWildcard: true,
          metadata: { rSpecific: true, accessOperator: op },
        })
        this.pushRel(relationships, "global", this.unquoteIdentifier(ns.text), ASTEngine.RelationshipType.Imports, 1.0, {
          rSpecific: true,
          relationshipSubType: "namespace_access",
          accessOperator: op,
        }, ns)
        // The same dependency, published as `references` too, because that is the
        // type every OTHER R dependency form already carries both of.
        //
        // `src/ast/types.ts:72` declares `DependsOn = "references"`, so `references`
        // IS this ontology's dependsOn type, and `base::det` (Matrix/R/kappa.R:19) is a
        // dependsOn exactly as `library(base)` is — R must load the namespace to evaluate
        // it, so it is a hard dependency, not a mention. The asymmetry was measurable:
        // library()/require() (:2108) and source()/sourceCpp() (:2141) each
        // emitted the pair, and namespace access did not, which left `references` at 387
        // edges on the oracle's 2,058-file sample where the independent oracle derives
        // 2,171 — recall 16.9%, the lowest of the ten types by a factor of four. (387 is
        // that sample's count; over the full 2,184-file admitted population the same
        // pre-fix walk read 389, and both are correct for their own population.)
        //
        // Same confidence (1.0) and the same `namespace_access` subtype as the `imports`
        // edge beside it, deliberately: `rcpp_source` and `r_source` are already carried
        // by both types under one name, so a consumer keying on the subtype sees the pair
        // rather than an unexplained extra edge. The cost is stated rather than assumed:
        // 1,751 of the 2,095 `imports` edges in this corpus are namespace access, so this
        // takes `references` from 389 to about 2,140 and the lane's total by 2.2%.
        this.pushRel(relationships, "global", this.unquoteIdentifier(ns.text), ASTEngine.RelationshipType.References, 1.0, {
          rSpecific: true,
          relationshipSubType: "namespace_access",
          accessOperator: op,
        }, ns)
      }
    }

    if (fnName === "UseMethod") {
      this.pushIfUnique(metadata.patterns, "S3 Object System (Generics)")
    }

    if (APPLY_FAMILY.has(fnName)) this.pushIfUnique(metadata.patterns, "Apply Family")
    if (DATA_FRAME_CONSTRUCTORS.has(fnName)) this.pushIfUnique(metadata.patterns, "Data Frames")
    if (STATISTICAL_MODELS.has(fnName) || STATISTICAL_MODELS.has(fnNode.text)) {
      if (metadata.statisticalFocus !== undefined) metadata.statisticalFocus += 30
    }
    if (TIDYVERSE_NSE.has(fnName)) {
      this.pushIfUnique(metadata.patterns, "Tidyverse Data Masking (NSE)")
      if (metadata.dataManipulationIntensity !== undefined) metadata.dataManipulationIntensity += 10
    }
    if (fnName === "NS") this.pushIfUnique(metadata.patterns, "Shiny Module Namespace (NS)")
    if (ERROR_HANDLERS.has(fnName)) this.pushIfUnique(metadata.patterns, "Error Handling")
    if (CLEANUP_HANDLERS.has(fnName)) this.pushIfUnique(metadata.patterns, "Cleanup Handlers")
    if (NSE_CAPTURERS.has(fnName)) this.pushIfUnique(metadata.patterns, "Non-Standard Evaluation (NSE)")

    const attribution = this.enclosingAttribution(fnStack)
    if (attribution) {
      const relMeta: Record<string, any> = { rSpecific: true }
      if (attribution.subType !== "function") {
        relMeta.relationshipSubType = attribution.subType
        if (attribution.reason) {
          relMeta.reasonCode = attribution.reason
          relMeta.reason = attribution.reason
        }
      }
      // The edge target is the callee AS WRITTEN (`pkg::fn`, `obj$method`,
      // `Cls$new`), because the qualified form is the information a reader needs;
      // `calleeName` is the bare name used only for dispatch decisions.
      const callTarget = this.callTargetName(fnNode, fnName)
      // An unnameable callee produces no edge. Counting it keeps the gap visible instead
      // of letting it vanish into a total.
      if (!callTarget) ambiguity.callsToUnnameableCallee++
      else this.pushRel(relationships, attribution.name, callTarget, ASTEngine.RelationshipType.Calls, attribution.confidence, relMeta, this.callTargetNode(fnNode, callTarget))
      if (attribution.confidence < 1.0) ambiguity.callsAttributedThroughClosure++

      // R6/R5 construction is only certain when the receiver was declared as a
      // class in this file. Capitalized external calls are not guessed as
      // instantiation, avoiding false positives such as `I()` and `DataMask$new()`.
      const constructorName = this.constructorTarget(fnNode)
      if (constructorName && declaredTypes.has(constructorName)) {
        this.pushRel(relationships, attribution.name, constructorName, ASTEngine.RelationshipType.Instantiates, 0.9, { isRConstructor: true, reasonCode: "declared_class_constructor" }, fnNode)
      }
      // S4 construction: new("Cls") instantiates a class generator.
      if (fnName === "new") {
        const cls = this.firstStringArgumentOf(node, 0)
        if (cls && declaredTypes.has(cls)) {
          this.pushRel(relationships, attribution.name, cls, ASTEngine.RelationshipType.Instantiates, 0.9, { isS4Constructor: true, reasonCode: "declared_class_constructor" }, fnNode)
        }
      }
    } else {
      ambiguity.callsUnresolvedScope++
    }

    if (fnName === "library" || fnName === "require") {
      this.handleLibraryCall(node, args, imports, relationships)
      return
    }

    // `rm(x)` at file level UNBINDS, so `x` is not a name the file leaves behind.
    //
    // A package that defines a helper, uses it to register S4 methods, and removes it is
    // ordinary practice -- Matrix does it in at least 8 files, and Cholesky.R does it twice
    // in one file. The analyzer published those helpers as declarations, which R's
    // cross-check (execute the file, ask the environment) says is wrong: 59 of them.
    //
    // This is the same judgement already applied to `local()` and to function-local
    // assignments -- a name that does not exist at file level when the file has finished is
    // not a file-level binding -- so handling `rm` makes the analyzer internally consistent
    // rather than introducing a new rule.
    //
    // Only at file level. `rm()` inside a function removes a local, and a local was never
    // published, so there is nothing to do.
    if (fnName === "rm" && fnStack.length === 0) {
      const removed = this.removeTopLevelBindings(node, args, symbols, relationships, metadata)
      if (removed) {
        if (metadata.ambiguity === undefined) (metadata as any).ambiguity = {}
        ;(metadata as any).ambiguity.removedByTopLevelRm = ((metadata as any).ambiguity.removedByTopLevelRm ?? 0) + removed
      }
      return
    }

    if (fnName === "sourceCpp") {
      this.pushIfUnique(metadata.patterns, "Rcpp / C++ Integration")
      this.handleSourceCall(node, args, imports, relationships, {
        relationshipSubType: "rcpp_source",
        language: "cpp",
        crossLanguage: true,
      })
      return
    }

    if (fnName === "source") {
      this.handleSourceCall(node, args, imports, relationships, { relationshipSubType: "r_source" })
      return
    }

    if (fnName === "setClass") {
      this.pushIfUnique(metadata.patterns, "S4 Object System")
      this.handleSetClass(node, args, symbols, exports, relationships, declaredTypes)
      return
    }

    if (fnName === "setRefClass") {
      // THE STATEMENT FORM IS A DECLARATION, and it was invisible.
      //
      // `setRefClass("Name", ...)` registers the generator under the DECLARED name whether
      // or not the call is assigned, and the corpus writes it bare at file level
      // (`r-Rcpp/R/00_classes.R:27,37,58`). The assignment spelling is owned by
      // `handleClassSystemAssignment` — so three guards keep this branch from
      // double-publishing it, from declaring a function-local class as a file-level one,
      // and from inventing an identity for a class whose name is computed at runtime.
      const parent = node.parent
      // `sameNode`, not `===`: tree-sitter builds a fresh JS wrapper per access, so two
      // references to the SAME node are different objects. The analyzer already compares
      // by index range everywhere else for this reason, and an identity test here silently
      // failed and double-published every assigned R5 class.
      const isAssignmentValue =
        parent?.type === "binary_operator" && this.sameNode(this.assignmentSides(parent).value, node)
      if (!isAssignmentValue && fnStack.length === 0 && !this.hasLocalBoundary(node)) {
        const declared = this.firstStringArgumentOf(node, 0)
        if (declared) {
          this.declareR5Class(
            node,
            declared,
            node,
            symbols,
            exports,
            relationships,
            declaredTypes,
            this.extractDocstring(node),
            metadata.patterns,
          )
        }
      }
      return
    }

    if (fnName === "setGeneric") {
      this.handleSetGenericOrMethod(node, args, symbols, exports, relationships, ambiguity)
      return
    }

    if (fnName === "setMethod") {
      this.handleSetGenericOrMethod(node, args, symbols, exports, relationships, ambiguity)
      return
    }

    if (fnName === "setValidity") {
      this.handleSetValidity(node, args, symbols, relationships)
      return
    }
  }

  /**
   * `library(pkg)` / `require(pkg)` declare ONE dependency: the first POSITIONAL
   * argument. Every other argument is an option — `warn.conflicts`, `quietly`,
   * `character.only`, `pos`, `lib.loc`, `mask.ok`, `exclude`, `include.only`,
   * `attach.required` — and the previous implementation turned each of those
   * option NAMES into both an import and a `references` edge, publishing phantom
   * packages. `library(dplyr, warn.conflicts = FALSE)` is the polite form and is
   * everywhere in CRAN code.
   *
   * Confidence is 1.0 for a string literal (`library("dplyr")` names the package
   * outright) and 0.8 for a bare identifier, which with `character.only = TRUE`
   * may hold a computed package name.
   */
  private handleLibraryCall(
    node: Node,
    args: Node | null,
    imports: ASTEngine.ImportInfo[],
    relationships: ASTEngine.UniversalRelationship[],
  ) {
    if (!args) return
    let value: Node | null = null
    for (let i = 0; i < args.namedChildCount && !value; i++) {
      const arg = args.namedChild(i)
      if (!arg || arg.type === "comma") continue
      if (arg.type === "argument") {
        const nameNode = arg.childForFieldName("name")
        if (nameNode) {
          // `library(package = "dplyr")` is legal and still names the package.
          if (nameNode.text === "package") value = arg.childForFieldName("value")
          continue
        }
        value = arg.childForFieldName("value")
      } else {
        value = arg
      }
    }
    if (!value) return

    let moduleName = ""
    let confidence = 0.8
    if (value.type === "string") {
      moduleName = this.stringNodeText(value)
      confidence = 1.0
    } else if (value.type === "identifier") {
      moduleName = this.unquoteIdentifier(value.text)
    }
    if (!moduleName) return

    imports.push({
      module: moduleName,
      names: [],
      range: this.getRange(node),
      isWildcard: true,
      metadata: { rSpecific: true, declaredBy: "library" },
    })
    this.pushRel(
      relationships,
      "global",
      moduleName,
      ASTEngine.RelationshipType.References,
      confidence,
      {
        rSpecific: true,
        relationshipSubType: "library_dependency",
        reasonCode: confidence < 1 ? "library_bare_identifier" : "library_string_literal",
      },
      value,
    )
    // The dependency is also published as an `imports` edge. `references` is the
    // generic dependency type, but `imports` is what graph_usages reads to build
    // the imports/exports view and what evidence_tier classifies as an import
    // kind, so R dependencies were invisible to both while existing.
    this.pushRel(relationships, "global", moduleName, ASTEngine.RelationshipType.Imports, confidence, {
      rSpecific: true,
      relationshipSubType: "library_import",
      reasonCode: confidence < 1 ? "library_bare_identifier" : "library_string_literal",
    }, value)
  }

  /**
   * `source("helpers.R")` / `sourceCpp("code.cpp")` declare a file dependency.
   * The first argument is read as the first `argument` child of the `arguments`
   * node; indexing `child(0)` instead returned the `(` token, so the guard never
   * matched and these calls produced no dependency at all while still advertising
   * the Rcpp pattern in metadata.
   */
  private handleSourceCall(
    node: Node,
    args: Node | null,
    imports: ASTEngine.ImportInfo[],
    relationships: ASTEngine.UniversalRelationship[],
    meta: Record<string, any>,
  ) {
    const value = this.firstPositionalValue(args)
    if (!value || value.type !== "string") return
    const path = this.stringNodeText(value)
    if (!path) return
    imports.push({
      module: path,
      names: [],
      range: this.getRange(node),
      isWildcard: true,
      metadata: { rSpecific: true, ...meta },
    })
    this.pushRel(relationships, "global", path, ASTEngine.RelationshipType.References, 1.0, { ...meta, relationshipSubType: meta.relationshipSubType }, value)
    this.pushRel(relationships, "global", path, ASTEngine.RelationshipType.Imports, 1.0, { ...meta, relationshipSubType: meta.relationshipSubType }, value)
  }

  private handleSetClass(
    node: Node,
    args: Node | null,
    symbols: ASTEngine.UniversalSymbol[],
    exports: ASTEngine.ExportInfo[],
    relationships: ASTEngine.UniversalRelationship[],
    declaredTypes: Set<string>,
  ) {
    if (!args) return
    const className = this.firstStringArgumentOf(node, 0)
    if (!className) return
    const baseClasses = this.extractNamedArguments(node, "contains")
    const composesList = this.compositionClauseIsList(node, "contains")
    const doc = this.extractDocstring(node)
    symbols.push({
      name: className,
      kind: ASTEngine.SymbolKind.Class,
      range: this.getRange(node),
      docstring: doc,
      metadata: { rSpecific: true, type: "S4", isS4Class: true, baseClasses },
    })
    declaredTypes.add(className)

    // Slots may be declared as `slots = c(a = "numeric")` (current idiom) or
    // `representation(a = "numeric")` (the original S4 idiom, still the form R
    // Core itself uses). The earlier implementation read only `slots`, so every
    // `representation()` class analysed to a class with no members.
    const slotNames = new Map<string, { name: string; range: ASTEngine.UniversalSymbol["range"]; via: string }>()
    for (const slot of this.extractSlotKeys(node)) {
      if (!slotNames.has(slot.name)) slotNames.set(slot.name, slot)
    }
    for (const slotName of slotNames.values()) {
      symbols.push({
        name: slotName.name,
        kind: ASTEngine.SymbolKind.Property,
        range: slotName.range ?? this.getRange(node),
        ownerName: className,
        ownerKind: ASTEngine.SymbolKind.Class,
        docstring: "",
        metadata: { rSpecific: true, isS4Slot: true, declaredVia: slotName.via },
      })
    }
    for (const bc of baseClasses) {
      // THE TWO SHAPES OF `contains=` ARE TWO CONSTRUCTS. A one-class clause names a
      // supertype and stays `extends`; a list clause composes several member providers and
      // is `mixes_in`. Both are relations R itself can answer for (`is()` is TRUE for a
      // composed class too), so the split is the fleet's composition-clause reading, not a
      // claim that the list shape is conformance-free — stated here because a future reader
      // who knows S4 will ask.
      const type = composesList
        ? ASTEngine.RelationshipType.MixesIn
        : ASTEngine.RelationshipType.Extends
      const subType = composesList ? "s4_composes" : "s4_inherits"
      this.pushRel(relationships, className, bc, type, 1.0, { relationshipSubType: subType }, this.namedArgumentNode(node, "contains", bc))
    }
    if (doc && this.roxygenHasTag(doc, "@export")) exports.push({ name: className, kind: ASTEngine.SymbolKind.Class })
  }

  private handleSetGenericOrMethod(
    node: Node,
    args: Node | null,
    symbols: ASTEngine.UniversalSymbol[],
    exports: ASTEngine.ExportInfo[],
    relationships: ASTEngine.UniversalRelationship[],
    ambiguity: { callsUnresolvedScope: number; callsAttributedThroughClosure: number; heuristicS3Generic: number; callsToUnnameableCallee: number },
  ) {
    if (!args) return
    const fnName = this.calleeName(node.childForFieldName("function"))
    const methodName = this.firstStringArgumentOf(node, 0)
    if (!methodName) return

    let ownerName: string | undefined
    if (fnName === "setMethod") {
      // The owning class is the SECOND argument: either `"Class"` or
      // `signature("Class", "missing")`. Reading only a bare string lost the
      // owner for every signature()-form setMethod, which then published the
      // method as a global symbol of the same name.
      ownerName = this.setMethodOwner(args)
    }

    // The generic's own `function(x) ...` body, when present, is the declaration
    // of the generic, so its parameters belong to the symbol.
    const body = this.lastPositionalValue(args)
    let parameters: ASTEngine.Parameter[] | undefined
    let signature: string | undefined
    if (body && body.type === "function_definition") {
      parameters = this.extractParameters(body)
      signature = this.extractSignature(body)
    }

    const doc = this.extractDocstring(node)
    symbols.push({
      name: methodName,
      kind: fnName === "setMethod" ? ASTEngine.SymbolKind.Method : ASTEngine.SymbolKind.Function,
      range: this.getRange(node),
      ownerName,
      ownerKind: ownerName ? ASTEngine.SymbolKind.Class : undefined,
      signature,
      parameters,
      docstring: doc,
      metadata: {
        rSpecific: true,
        type: fnName === "setGeneric" ? "S4_Generic" : "S4_Method",
        isS4Generic: fnName === "setGeneric",
        isS4Method: fnName === "setMethod",
      },
    })
    if (doc && this.roxygenHasTag(doc, "@export"))
      exports.push({
        name: methodName,
        kind: fnName === "setMethod" ? ASTEngine.SymbolKind.Method : ASTEngine.SymbolKind.Function,
      })
    if (fnName === "setMethod" && ownerName) {
      this.pushRel(relationships, ownerName, methodName, ASTEngine.RelationshipType.Contains, 1.0, { rSpecific: true, relationshipSubType: "s4_method" }, node)
    }
    void ambiguity
  }

  /**
   * `setValidity("Class", function(object) ...)` declares a class-level
   * validator. It was not handled at all, so a validation rule attached to an
   * S4 class was invisible.
   */
  private handleSetValidity(
    node: Node,
    args: Node | null,
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
  ) {
    if (!args) return
    const className = this.firstStringArgumentOf(node, 0)
    if (!className) return
    const body = this.lastPositionalValue(args)
    let parameters: ASTEngine.Parameter[] | undefined
    let signature: string | undefined
    if (body && body.type === "function_definition") {
      parameters = this.extractParameters(body)
      signature = this.extractSignature(body)
    }
    symbols.push({
      name: "validity",
      kind: ASTEngine.SymbolKind.Method,
      range: this.getRange(node),
      ownerName: className,
      ownerKind: ASTEngine.SymbolKind.Class,
      signature,
      parameters,
      docstring: this.extractDocstring(node),
      metadata: { rSpecific: true, isS4Validity: true, ownerClass: className, objectSystem: "S4" },
    })
    this.pushRel(relationships, className, "validity", ASTEngine.RelationshipType.Contains, 1.0, { rSpecific: true, relationshipSubType: "s4_validity" }, node)
  }

  /** The class named by a `setMethod` second argument, string or `signature(...)`. */
  private setMethodOwner(args: Node): string | undefined {
    let seen = 0
    for (let i = 0; i < args.namedChildCount; i++) {
      const arg = args.namedChild(i)
      if (!arg || arg.type === "comma") continue
      if (arg.type === "argument") {
        if (arg.childForFieldName("name")) continue
        const value = arg.childForFieldName("value")
        if (!value) continue
        if (seen === 1) {
          if (value.type === "string") return this.stringNodeText(value)
          if (value.type === "call" && this.calleeName(value.childForFieldName("function")) === "signature") {
            const inner = this.getArgumentsNode(value)
            const first = this.firstPositionalValue(inner)
            if (first && first.type === "string") return this.stringNodeText(first)
          }
          return undefined
        }
        seen++
        continue
      }
      if (seen === 1) {
        if (arg.type === "string") return this.stringNodeText(arg)
        return undefined
      }
      seen++
    }
    return undefined
  }

  /**
   * Attribute a call to the nearest enclosing symbol that the SYNTAX actually
   * names, and say how sure we are.
   *
   * Resolution order for each enclosing `function_definition`, innermost first:
   *   1. assigned to a name                  -> confidence 1.0
   *   2. a named R6/R5 list member           -> confidence 1.0
   *   3. the body of a `setGeneric`/`setMethod` -> confidence 1.0
   *   4. any other closure                   -> attributed to the nearest
   *      enclosing NAMED symbol, confidence 0.7, with a reason code; if there is
   *      no enclosing symbol the call is counted unresolved rather than given an
   *      invented source.
   *
   * Case 4 is the common case in idiomatic R: `lapply(x, function(v) f(v))`,
   * `tryCatch(..., error = function(e) ...)`, `shiny::moduleServer(id, function(id)
   * ...)`. The earlier implementation returned null for every one of them, so
   * idiomatic functional R contributed no call edges at all.
   */
  private enclosingAttribution(fnStack: Array<{ node: Node; attribution: CallAttribution | null }>): CallAttribution | null {
    for (let i = fnStack.length - 1; i >= 0; i--) {
      const resolved = fnStack[i].attribution
      if (!resolved) continue
      if (i === fnStack.length - 1) return resolved
      return {
        name: resolved.name,
        confidence: 0.7,
        subType: "closure_call",
        reason:
          "call appears inside an anonymous function expression; attributed to the nearest enclosing named symbol",
      }
    }
    return null
  }

  /** The symbol a `function_definition` node is the body of, if the syntax names one. */
  private resolveFunctionOwner(fnDef: Node): CallAttribution | null {
    const parent = fnDef.parent
    if (!parent) return null

    if (parent.type === "binary_operator") {
      const { target, value } = this.assignmentSides(parent)
      if (target?.type === "identifier" && value && this.sameNode(value, fnDef)) {
        return {
          name: this.unquoteIdentifier(target.text),
          confidence: 1.0,
          subType: "function",
          reason: "",
        }
      }
      // S7 method: the assigned name is a `S7::method(generic, class)` call, so
      // the body belongs to the GENERIC symbol.
      if (value && this.sameNode(value, fnDef)) {
        const s7 = this.findOwningS7Method(fnDef)
        if (s7) return { name: s7, confidence: 1.0, subType: "s7_method", reason: "" }
      }
      return null
    }

    if (parent.type === "argument") {
      // These two constructs are identified by the ENCLOSING CALL, not by the
      // argument: a `setGeneric`/`setMethod` body and an R6/R5 member are both
      // passed as UNNAMED arguments, so requiring a name here first would drop
      // every call inside an S4 method body.
      const memberOwner = this.findOwningObjectSystem(fnDef)
      if (memberOwner) {
        // The edge source is the MEMBER's own name, because that is the symbol the
        // method was emitted as (the class lives in `ownerName`); sourcing from the
        // class instead would point at a different symbol than the one holding the body.
        return {
          name: memberOwner.methodName,
          confidence: 1.0,
          subType: memberOwner.subType,
          reason: "",
        }
      }

      // setGeneric / setMethod body: the declaration is named by the string arg.
      const s4 = this.findOwningS4Declaration(fnDef)
      if (s4) {
        return { name: s4, confidence: 1.0, subType: "s4_method", reason: "" }
      }

      // Any other argument: a named argument is a callback, not a declaration,
      // and an unnamed one has no name to attribute to. Either way the call is
      // attributed to the nearest enclosing NAMED symbol by enclosingAttribution.
      return null
    }

    return null
  }

  /** If this function is the body of an `S7::method(...) <-` definition, name the generic. */
  private findOwningS7Method(fnDef: Node): string | null {
    const parent = fnDef.parent
    if (!parent || parent.type !== "binary_operator") return null
    const { target, value } = this.assignmentSides(parent)
    if (!value || !this.sameNode(value, fnDef)) return null
    if (!target || target.type !== "call") return null
    const base = this.calleeName(target.childForFieldName("function"))
    if (base !== "method" && base !== "S7_method") return null
    const generic = this.firstPositionalValue(this.getArgumentsNode(target))
    return generic ? this.nodeAsName(generic) || null : null
  }

  /**
   * If this function is a member of an R6Class/setRefClass list, name its class.
   *
   * The chain is: function_definition -> argument (the `go = function() ...`
   * entry) -> arguments (of the `list(...)`) -> call (`list`) -> argument
   * (`public = list(...)`) -> arguments (of `R6Class`) -> call (`R6Class`).
   * The member-list NAME is on the argument wrapping the `list` call, not on the
   * method's own argument.
   */
  private findOwningObjectSystem(fnDef: Node): { className: string; methodName: string; subType: string } | null {
    const methodArg = fnDef.parent
    if (!methodArg || methodArg.type !== "argument") return null
    const methodName = methodArg.childForFieldName("name")?.text ?? ""
    if (!methodName) return null

    const listArgs = methodArg.parent
    if (!listArgs || listArgs.type !== "arguments") return null
    const listCall = listArgs.parent
    if (!listCall || listCall.type !== "call") return null
    if (this.calleeName(listCall.childForFieldName("function")) !== "list") return null

    const memberArg = listCall.parent
    if (!memberArg || memberArg.type !== "argument") return null
    const listName = memberArg.childForFieldName("name")?.text ?? ""
    if (!CLASS_MEMBER_LISTS.has(listName) && !R5_MEMBER_LISTS.has(listName)) return null

    const classArgs = memberArg.parent
    if (!classArgs || classArgs.type !== "arguments") return null
    const classCall = classArgs.parent
    if (!classCall || classCall.type !== "call") return null
    const base = this.calleeName(classCall.childForFieldName("function"))
    if (base !== "R6Class" && base !== "setRefClass") return null

    return {
      className: this.assignmentTargetForCall(classCall) ?? "",
      methodName,
      subType: base === "R6Class" ? "r6_method" : "r5_method",
    }
  }

  /** If this function is the body of a setGeneric/setMethod, return the declared name. */
  private findOwningS4Declaration(fnDef: Node): string | null {
    const parent = fnDef.parent
    if (!parent) return null
    let p: Node | null = parent
    let depth = 0
    while (p && depth < 4) {
      if (p.type === "call") {
        const base = this.calleeName(p.childForFieldName("function"))
        if (base === "setGeneric" || base === "setMethod") {
          const args = this.getArgumentsNode(p)
          const first = this.firstPositionalValue(args)
          if (first && first.type === "string") return this.stringNodeText(first)
        }
        return null
      }
      if (p.type === "function_definition") return null
      p = p.parent
      depth++
    }
    return null
  }

  /** The name a class-constructor call is assigned to, used to label R6 members. */
  private assignmentTargetForCall(callNode: Node): string | null {
    const parent = callNode.parent
    if (parent && parent.type === "binary_operator") {
      const target = this.assignmentTarget(parent)
      if (target) return this.unquoteIdentifier(target.text)
    }
    return null
  }

  /**
   * The receiver of a constructor call, read from grammar FIELDS.
   *   `Cls$new()`        -> extract_operator(lhs=Cls, operator=$, rhs=new)
   *   `pkg::Cls$new()`   -> namespace_operator(rhs=extract_operator(...))
   * The previous `text.indexOf("$new")` was a source-text scan that also fired on
   * arguments and strings containing that sequence.
   */
  private constructorTarget(fnNode: Node): string | null {
    const candidate =
      fnNode.type === "namespace_operator" ? fnNode.childForFieldName("rhs") : fnNode
    if (!candidate) return null
    if (candidate.type !== "extract_operator") return null
    const op = candidate.childForFieldName("operator")?.text
    if (op !== "$" && op !== "@") return null
    const rhs = candidate.childForFieldName("rhs")
    if (!rhs || rhs.type !== "identifier" || rhs.text !== "new") return null
    const lhs = candidate.childForFieldName("lhs")
    if (!lhs || lhs.type !== "identifier") return null
    return this.unquoteIdentifier(lhs.text)
  }

  /**
   * The name a `calls` edge should carry: the callee as written, so a reader can
   * see `dplyr::filter`, `obj$method` and `Cls$new` rather than three different
   * functions that all end in the same word. Falls back to the bare name when the
   * function slot is not a simple callable form.
   */
  private callTargetName(fnNode: Node, bare: string): string {
    if (!bare) return ""
    if (fnNode.type === "identifier") return bare
    if (fnNode.type === "namespace_operator" || fnNode.type === "extract_operator") {
      const ns = fnNode.childForFieldName("lhs")
      const op = fnNode.childForFieldName("operator")?.text
      const rhs = fnNode.childForFieldName("rhs")
      if (ns && op && rhs) {
        // The receiver must itself be NAMEABLE for a qualified target to mean anything.
        // R's promises package chains, so the LHS is routinely a call:
        //
        //     promises::promise(function(resolve, reject) { ... })$then
        //
        // and interpolating that LHS verbatim made the target a copy of the caller's
        // source again -- the same failure the if-expression callee had, one level down
        // and reached through a different branch. 4 such edges in testthat.
        //
        // When the receiver is a plain name or a chain of them, the qualified form is the
        // information a reader wants (`pkg::fn`, `obj$method`, `Cls$new`). When it is not,
        // the bare method name is the honest target: the call is still to `then`, and the
        // receiver is an expression rather than a thing with a name.
        const receiver = this.calleeName(ns)
        if (!receiver) return bare
        const rhsName = rhs.type === "identifier" ? this.unquoteIdentifier(rhs.text) : rhs.text
        return `${receiver}${op}${rhsName}`
      }
      return bare
    }
    return bare
  }

  /**
   * The node that WRITES the edge's target, which is the node the edge's `line_number`
   * must come from.
   *
   * The rule is: **the line where the target's LAST name component is written.** For
   * `pkg::fn` and `obj$method` on one line that is the same line either way, so the
   * common case is unaffected. It matters when R splits a chain, which the promises
   * package does routinely:
   *
   *     p$value <- p$value$          <- line 743: `value` is here
   *       then(function(value) {     <- line 744: `then` is HERE
   *
   * The target is `value$then`, and the method name is what identifies the call and what
   * a reader searches for. Preferring the rhs puts the edge on 744. Preferring the
   * expression start put it on 743, a line that does not contain the string `then` at
   * all -- and "the line where the expression happens to begin" is not a stable property
   * of the call, it is an artifact of where the author pressed return.
   */
  private callTargetNode(fnNode: Node, _target: string): Node {
    if (fnNode.type !== "namespace_operator" && fnNode.type !== "extract_operator") return fnNode
    const rhs = fnNode.childForFieldName("rhs")
    if (rhs && rhs.type === "identifier") return rhs
    return fnNode
  }

  private stringArgumentAt(args: Node | null, index: number): string | undefined {
    const n = this.stringArgumentNodeAt(args, index)
    return n ? this.stringNodeText(n) : undefined
  }

  /**
   * The Nth positional STRING argument of a call, as the NODE rather than the text.
   *
   * The node matters because an edge's `line_number` is the line of the node that NAMES
   * the target, and the name of an S7 class lives in a string that need not be on the
   * same line as the call:
   *
   *     class_theme <- S7::new_class(        <- line 219
   *       "theme", class_S3_gg,              <- line 220: this is where `theme` is named
   *       ...
   *
   * Attributing the edge to the call put `class_theme references theme` on line 219, a
   * line that does not contain the word `theme` anywhere. The R-positions oracle found 6
   * such edges in ggplot2 alone. Passing the string node puts the edge on the line that
   * actually names the class, which is the line a reader needs.
   */
  private stringArgumentNodeAt(args: Node | null, index: number): Node | null {
    if (!args) return null
    let seen = 0
    // The grammar exposes commas as named children too, so skip punctuation
    // explicitly while retaining source-order positional arguments.
    for (let i = 0; i < args.namedChildCount; i++) {
      const arg = args.namedChild(i)
      if (!arg || arg.type === "comma") continue
      if (arg.type === "argument") {
        if (arg.childForFieldName("name")) continue
        const value = arg.childForFieldName("value")
        if (!value) continue
        if (seen === index) return value.type === "string" ? value : null
        seen++
        continue
      }
      if (seen === index) return arg.type === "string" ? arg : null
      seen++
    }
    return null
  }

  /** The Nth positional STRING argument of a call, unquoted. */
  private firstStringArgumentOf(node: Node, index: number): string | undefined {
    return this.stringArgumentAt(this.getArgumentsNode(node), index)
  }

  /** The last positional argument value of a call (the function body, for setGeneric/setMethod). */
  private lastPositionalValue(args: Node | null): Node | null {
    if (!args) return null
    let last: Node | null = null
    for (let i = 0; i < args.namedChildCount; i++) {
      const arg = args.namedChild(i)
      if (!arg || arg.type === "comma") continue
      if (arg.type === "argument") {
        if (arg.childForFieldName("name")) continue
        last = arg.childForFieldName("value")
      } else {
        last = arg
      }
    }
    return last
  }

  /** The text of a `string` node: the grammar's `content` field, else the raw token. */
  private stringNodeText(value: Node): string {
    const content = value.childForFieldName("content")
    if (content) return content.text
    return this.unquoteString(value.text)
  }

  /**
   * Slot names of an S4 class, each with the RANGE OF ITS OWN NAME NODE so a
   * slot's symbol points at the slot rather than at the whole `setClass` call.
   *
   * Two shapes declare slots and both are in real use:
   *   slots = c(a = "numeric")        the current idiom
   *   representation(a = "numeric")   the original S4 idiom, still written by
   *                                  R Core itself in Matrix
   * Reading only the first left every `representation()` class with no members.
   */
  private extractSlotKeys(node: Node): Array<{ name: string; range: ASTEngine.UniversalSymbol["range"]; via: string }> {
    const results: Array<{ name: string; range: ASTEngine.UniversalSymbol["range"]; via: string }> = []
    const args = this.getArgumentsNode(node)
    if (!args) return results
    for (let i = 0; i < args.namedChildCount; i++) {
      const arg = args.namedChild(i)
      if (arg?.type !== "argument") continue
      const nameNode = arg.childForFieldName("name")
      const value = arg.childForFieldName("value")
      if (!value) continue

      // `representation(a = "numeric")` is R TAG syntax: tree-sitter-r gives it an
      // argument with NO name field whose value is the `representation` call, so
      // the slot declaration is identified by the CALLEE, not by an argument name.
      const argName = nameNode?.text
      const callee = value.type === "call" ? this.calleeName(value.childForFieldName("function")) : ""

      if (argName === "slots" && callee === "c") {
        for (const slot of this.namedArgumentNameKeys(value, "slots")) results.push(slot)
        continue
      }
      if ((argName === "representation" || callee === "representation") && value.type === "call") {
        for (const slot of this.namedArgumentNameKeys(value, "representation")) results.push(slot)
      }
    }
    return results
  }

  /** The names (with ranges) of the named arguments of a call. */
  private namedArgumentNameKeys(
    callNode: Node,
    via: string,
  ): Array<{ name: string; range: ASTEngine.UniversalSymbol["range"]; via: string }> {
    const results: Array<{ name: string; range: ASTEngine.UniversalSymbol["range"]; via: string }> = []
    const args = this.getArgumentsNode(callNode)
    if (!args) return results
    for (let i = 0; i < args.namedChildCount; i++) {
      const entry = args.namedChild(i)
      if (entry?.type !== "argument") continue
      const entryName = entry.childForFieldName("name")
      if (entryName?.text) {
        // An argument name can be written three ways -- bare (`Dim = ...`), backticked
        // (`` `odd name` = ... ``) or as a string (`"a" = ...`) -- and R requires the
        // last form in places. The S4 idiom
        //
        //     setClass("new_class", slots = c("a" = "numeric"))
        //
        // names its slot with a string, and this function stripped only backticks, so the
        // published symbol was literally `"a"`, quotes included. That name exists in
        // exactly one R file in the pinned corpora, and the R-positions oracle found it
        // because R has no token whose text is `"a"`. Backticks then quotes, because a
        // backticked name may itself contain a double quote.
        const name = this.unquoteString(this.unquoteIdentifier(entryName.text))
        results.push({ name, range: this.getRange(entryName), via })
      }
    }
    return results
  }

  private unquoteString(text: string): string {
    const trimmed = text.trim()
    if (trimmed.length >= 2) {
      const first = trimmed[0]
      const last = trimmed[trimmed.length - 1]
      if ((first === '"' || first === "'") && first === last) return trimmed.substring(1, trimmed.length - 1)
    }
    return trimmed
  }

  private extractSignature(node: Node): string | undefined {
    const parameters = this.getParametersNode(node)
    return parameters ? parameters.text : undefined
  }

  private extractDocstring(node: Node): string | undefined {
    let prev: Node | null = node.previousSibling
    const docsStack: string[] = []
    while (prev) {
      if (prev.type === "comment") {
        docsStack.push(prev.text)
        prev = prev.previousSibling
      } else if (prev.type === "return") {
        prev = prev.previousSibling
      } else {
        break
      }
    }

    if (docsStack.length === 0) return undefined

    let combined = ""
    for (let i = docsStack.length - 1; i >= 0; i--) {
      combined += docsStack[i]
      if (i > 0) combined += "\n"
    }
    return combined
  }

  private extractNamedArguments(node: Node, argName: string): string[] {
    const results: string[] = []
    const args = this.getArgumentsNode(node)
    if (!args) return results
    for (let i = 0; i < args.namedChildCount; i++) {
      const arg = args.namedChild(i)
      if (!arg || arg.type !== "argument") continue
      const nameNode = arg.childForFieldName("name")
      if (!nameNode || nameNode.text !== argName) continue
      const valNode = arg.childForFieldName("value")
      if (!valNode) continue
      if (valNode.type === "call" && this.calleeName(valNode.childForFieldName("function")) === "c") {
        const cArgs = this.getArgumentsNode(valNode)
        if (cArgs) {
          for (let j = 0; j < cArgs.namedChildCount; j++) {
            const ca = cArgs.namedChild(j)
            if (!ca || ca.type === "comma") continue
            if (ca.type === "argument") {
              const v = ca.childForFieldName("value")
              const text = v ? this.baseClassNodeName(v) : ""
              if (text) results.push(text)
            } else {
              const text = this.baseClassNodeName(ca)
              if (text) results.push(text)
            }
          }
        }
      } else {
        const text = this.baseClassNodeName(valNode)
        if (text) results.push(text)
      }
    }
    return results
  }

  /**
   * Whether a class-construction argument is a LIST-shaped composition clause.
   *
   * `setClass(contains=)` and `setRefClass(contains=)` are R's composition clauses, and they
   * come in two shapes that are not the same construct:
   *
   *   contains = "Base"                 ONE class — a single supertype; R's own `is()` and
   *                                     `extends()` answer TRUE for it, so the relation is a
   *                                     conformance edge (`extends`).
   *   contains = c("A", "B")            SEVERAL classes — a member-set clause with no single
   *                                     base. This is the shape the fleet's `mixes_in` names
   *                                     ("no single base and the `with` list is not an
   *                                     inheritance clause", `src/ast/types.ts:156-160`), the
   *                                     same reading the Scala `extends A with B, C` clause
   *                                     takes for its later positions.
   *
   * The count is taken from the VALUE node, not from the names that resolve: `c("A", pkg)` has
   * two entries even though only one is nameable, and the clause is a list either way. `comma`
   * is a named node type in this grammar, so the entries alternate argument/comma; commas are
   * skipped or every two-element list would read as four.
   *
   * A single-base `contains=` is deliberately NOT relabelled: R says it is conformance, and
   * moving it to `mixes_in` would publish a false edge. The conformance fact is carried as a
   * stated caveat on the list-shaped branch rather than dropped — R's `contains=` also makes
   * `is()` TRUE for the composed classes, and the fleet's label is the composition-clause
   * reading, not a claim that no conformance exists.
   */
  private compositionClauseIsList(node: Node, argName: string): boolean {
    const args = this.getArgumentsNode(node)
    if (!args) return false
    for (let i = 0; i < args.namedChildCount; i++) {
      const arg = args.namedChild(i)
      if (!arg || arg.type !== "argument") continue
      if (arg.childForFieldName("name")?.text !== argName) continue
      const value = arg.childForFieldName("value")
      if (!value || value.type !== "call") return false
      const callee = this.calleeName(value.childForFieldName("function"))
      if (callee !== "c" && callee !== "list") return false
      const entries = this.getArgumentsNode(value)
      if (!entries) return false
      let count = 0
      for (let j = 0; j < entries.namedChildCount; j++) {
        const entry = entries.namedChild(j)
        if (!entry || entry.type === "comma") continue
        if (entry.type === "argument" && !entry.childForFieldName("value")) continue
        count++
      }
      return count > 1
    }
    return false
  }

  /**
   * The class name a base-class ARGUMENT node carries, or "".
   *
   * R writes a base class three ways and this reads all three:
   *
   *   inherit = Parent            identifier      -> Parent
   *   contains = "Parent"         string          -> Parent
   *   inherit = pkg::Parent       namespace_operator
   *
   * The third was dropped. R6 documents it — `inherit` may name a class in another package,
   * and R6's own test suite uses it: `R6/tests/manual/test-inheritance.R:126` writes
   * `BC <- R6Class(inherit = R6testA::AC, ...)`, where `AC` is declared 9 lines above in the
   * same file inside the `R6testA = {...}` argument. A census of every class-constructor call
   * in the corpus (738 of them across 2,342 R files: `new_class` 283, `R6Class` 229,
   * `setClass` 201, `new_base_class` 12, `setRefClass` 9) found exactly ONE qualified base
   * class, so this is a 1-edge gap and is recorded as one rather than dressed up. It is a
   * deterministic parse fact, so the edge it produces is a fact and not a heuristic.
   *
   * The qualifier is dropped and the BARE name kept: `pkg::Parent` names the class `Parent`,
   * which is what `class(x)` returns and what dispatch keys on, and a symbol named
   * `pkg::Parent` binds to nothing in any file.
   */
  private baseClassNodeName(node: Node | null | undefined): string {
    if (!node) return ""
    if (node.type === "string") return this.stringNodeText(node)
    if (node.type === "identifier") return this.unquoteIdentifier(node.text)
    if (node.type === "namespace_operator") {
      // `pkg::Parent` — the `rhs` field is the name. `pkg:::Parent` reaches here as the same
      // node type; `calleeName` already normalises `:::` to `::` and the class name is the
      // same token either way.
      const rhs = node.childForFieldName("rhs")
      return rhs ? this.unquoteIdentifier(rhs.text) : ""
    }
    return ""
  }

  /**
   * The range of a member DECLARATION: from the declared name to the end of its value.
   *
   * A member is written `name = value`, and a range taken from `value` alone starts at
   * the value. For an R6 or R5 method that means the range begins at the `function`
   * keyword and so EXCLUDES the name the symbol is published under -- a range that does
   * not contain the thing it names. The R-positions oracle found 833 of these across the
   * pinned corpora (dplyr, shiny, testthat), every one a method, all of them off by the
   * length of `name = `.
   *
   * Both nodes are required, so a member with no name is not representable here and the
   * caller is forced to decide what it means rather than being handed a range that
   * silently omits the name.
   */
  private getDeclarationRange(nameNode: Node, valueNode: Node) {
    const r: ASTEngine.UniversalSymbol["range"] = {
      startLine: nameNode.startPosition.row + 1,
      startColumn: nameNode.startPosition.column + 1,
      endLine: valueNode.endPosition.row + 1,
      endColumn: valueNode.endPosition.column + 1,
      startIndex: nameNode.startIndex,
      endIndex: valueNode.endIndex,
    }
    // The byte fields from the same analyzer state `getRange` uses, so a member range is
    // not the one kind of range that quietly lacks them.
    const toBytes = this.byteOffsetOf
    if (toBytes) {
      r.byteStart = toBytes(nameNode.startIndex)
      r.byteEnd = toBytes(valueNode.endIndex)
    }
    return r
  }

  /**
   * The range of a node.
   *
   * `startIndex`/`endIndex` are whatever the parser reported -- UTF-16 code units, for
   * web-tree-sitter -- and are passed through unchanged so nothing that already reads them
   * moves. `byteStart`/`byteEnd` are the same positions in BYTES, added alongside, which is
   * what a consumer slicing a Buffer needs. `byteOffset` is supplied by `analyze`, which is
   * the only place that has the source text; a node range built outside an analyze call
   * simply omits the byte fields rather than reporting a wrong one.
   */
  /**
   * Is this `if` condition the literal FALSE, so the `then` branch never executes?
   *
   * Only the literals. A variable holding FALSE is not statically knowable, and R does not
   * constant-fold, so guessing there would drop real declarations.
   */
  /**
   * Remove the symbols a top-level `rm(...)` unbinds, and any relationship that named one
   * as its source. Returns how many were removed, so the removal is countable rather than
   * silent.
   */
  private removeTopLevelBindings(
    node: Node,
    args: Node | null,
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
    metadata: Partial<ASTEngine.FileMetadata>,
  ): number {
    if (!args) return 0
    const doomed = new Set<string>()
    for (let i = 0; i < args.namedChildCount; i++) {
      const arg = args.namedChild(i)
      if (!arg) continue
      // `rm(x)` and `rm(x = ...)` are both legal; only the former carries a bare name.
      if (arg.childForFieldName("name")) continue
      const v = arg.childForFieldName("value") ?? (arg.type === "identifier" ? arg : null)
      if (!v) continue
      const nm = v.type === "identifier" ? this.unquoteIdentifier(v.text) : v.type === "string" ? this.unquoteString(v.text) : null
      if (nm) doomed.add(nm)
    }
    if (doomed.size === 0) return 0
    const before = symbols.length
    for (let i = symbols.length - 1; i >= 0; i--) {
      const s = symbols[i]
      if (s.ownerName || !doomed.has(s.name)) continue   // a CLASS MEMBER is not a binding
      symbols.splice(i, 1)
    }
    for (let i = relationships.length - 1; i >= 0; i--) {
      const r = relationships[i]
      if (doomed.has(String(r.source))) relationships.splice(i, 1)
    }
    void node; void metadata
    return before - symbols.length
  }

  private isStaticallyFalseCondition(ifNode: Node): boolean {
    const cond = ifNode.childForFieldName("condition")
    if (!cond) return false
    // The grammar gives the LITERAL its own node type. Measured, not assumed:
    //
    //     if(FALSE) { ... }   -> condition.type = "false"     (a dedicated node)
    //     if (F) ...          -> condition.type = "identifier" (F is just a name)
    //
    // A first version of this checked for `identifier` only, so it handled `if (F)` and
    // silently missed every `if (FALSE)` -- which is the form packages actually write, and
    // exactly the one the red-team finding was about. The instrumentation printed
    // `staticallyFalse=false` for a condition whose text was plainly "FALSE", which is what
    // sent me to the grammar instead of to another guess.
    if (cond.type === "false") return true
    if (cond.type !== "identifier") return false
    const t = this.unquoteIdentifier(cond.text)
    return t === "F" || t === "FALSE" || t === "false"
  }

  private getRange(node: Node, byteOffset?: (i: number) => number) {
    const toBytes = byteOffset ?? this.byteOffsetOf
    // W1: `endPosition.row + 1` is one past the last line when the node ends at the START
    // of the row after its final token — which is exactly what a whole-document node does in
    // a file whose last line is terminated. A symbol ending at the start of line L does not
    // occupy L, so the end is clamped by one. Measured: every such file stored its `module`
    // symbol as `1-<line_count + 1>`, breaking the invariant `line_end <= file.line_count`.
    const endRow = node.endPosition.row + 1
    const endsAtLineStart = node.endPosition.column === 0 && endRow > 1
    const endLine = endsAtLineStart ? endRow - 1 : endRow
    const r: ASTEngine.UniversalSymbol["range"] = {
      startLine: node.startPosition.row + 1,
      startColumn: node.startPosition.column + 1,
      endLine,
      endColumn: node.endPosition.column + 1,
      startIndex: node.startIndex,
      endIndex: node.endIndex,
    }
    if (toBytes) {
      r.byteStart = toBytes(node.startIndex)
      r.byteEnd = toBytes(node.endIndex)
    }
    return r
  }
}
