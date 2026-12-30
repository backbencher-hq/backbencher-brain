import type { Language, Parser, Node, Tree } from "web-tree-sitter"
import * as Log from "../tool/brain-log"
import { lazy } from "../util/lazy"
import { fileURLToPath } from "url"
import { createRequire } from "node:module"
import { resolveWasmAsset, loadWebTreeSitter, hasWasmInRegistry, ensureWasmRegistry, isWasmRegistryLoaded } from "../util/wasm"
import { detectLanguageFromPath } from "./language-detection"
import { extractBridgeFacts } from "./bridge-extract"
// The authoritative relationship-type enum lives in ./types; this file re-exports it inside the
// ASTEngine namespace (see the note at the re-export) instead of defining a second copy.
import { RelationshipType as AuthoritativeRelationshipType } from "./types"
// Added for the byte-offset repair in findSymbol. It was USED there and never
// imported, so every call threw `ReferenceError: decodeSourceText is not
// defined` into a `catch` that reported it as "resolveWasm: temp file fallback
// failed" — a message belonging to a different function entirely. The repair
// therefore never ran for any row that needed it. See the call site.
import { decodeSourceText } from "../util/source-text"

const __dirname = fileURLToPath(new URL(".", import.meta.url)).replace(/[\\/]+$/, "")

const require = createRequire(import.meta.url)


// Import all comprehensive language analyzers (temporarily disabled for integration)

// 🔧 @backbencher: Removed circular imports. All *Analyzer/Intelligence modules are lazily loaded.
// This prevents a deadlock cycle: engine → 38 analyzers → engine (each analyzer imports ASTEngine)
// TypeInference and FrameworkIntelligence are lazily loaded at the call site

const log = Log.create({ service: "ast-engine" })

// SUPERVISOR (m60 disk-leak). Grammar temp files this process created, removed on exit.
//
// Why exit and not immediately: `resolveWasm` must RETURN the path, because the caller
// still has to hand it to `Language.load`. Unlinking inside `resolveWasm` deletes the
// file out from under that load.
//
// Why exit is safe: `trackWasmTemp` is only ever called with a path whose name carries
// this process's own `pid_hrtime` tag, so no other process on the machine can be holding
// it open. The original reason for skipping the unlink — "another process may still be
// reading it" — describes a shared name, and the shared name is exactly what the tag
// replaced. Deleting at exit therefore cannot recreate the truncation bug that the tag
// was introduced to fix.
//
// Failure to unlink is swallowed on purpose: this is housekeeping, and a temp file that
// outlives the attempt must never be able to fail a parse.
const wasmTemps = new Set<string>()
let wasmCleanupHooked = false

function trackWasmTemp(p: string): void {
  wasmTemps.add(p)
  if (wasmCleanupHooked) return
  wasmCleanupHooked = true
  const sweep = () => {
    for (const f of wasmTemps) {
      try {
        require("fs").unlinkSync(f)
      } catch {
        // already gone, or never created — nothing to do
      }
    }
    wasmTemps.clear()
  }
  process.on("exit", sweep)
  // SIGINT/SIGTERM run `exit` handlers only when the default disposition is in play.
  // A corpus walk killed by the watchdog takes SIGTERM, so without this the sweep is
  // exactly the case that never runs.
  for (const sig of ["SIGINT", "SIGTERM"] as const) {
    process.on(sig, () => {
      sweep()
      process.exit(0)
    })
  }
}

// Universal AST Engine - Core intelligence for ANY programming language
// Based on SampleApp Brain architecture but designed for universal code understanding

export namespace ASTEngine {
  // Language registry for multi-language support with limits
  const languages = new Map<string, Language>()
  const parsers = new Map<string, Parser>()
  /**
   * Parsers a CALLER owns and has lent to the synchronous reader (`getCachedParser`). Kept apart
   * from `parsers` so the engine's eviction and 500-parse recycling never `delete()` something it
   * did not create — see `primeCachedParser`.
   */
  const primedParsers = new Map<string, Parser>()

  // Memory and performance limits
  // FIX: Reduced from 5/10 to 2/3 to force frequent WASM cleanup and prevent memory accumulation
  // Each parser holds ~10-50MB WASM memory - too many cached parsers causes performance degradation
  const MAX_CONCURRENT_PARSERS = 20
  const MAX_PARSER_CACHE_SIZE = 30

  /**
   * Largest file content handed to the parser, in bytes.
   *
   * This was 1 MiB, and it was the single largest source of silent data loss
   * found in this lane. `content.substring(0, 1 MiB)` drops the tail of every
   * larger file, so the tail is not mis-parsed — it is simply ABSENT, and
   * nothing downstream can tell that from a file that simply ends there.
   *
   * MEASURED over the six pinned C++ corpora plus the wider corpus: **43 files
   * exceed 1 MiB and 54,856,371 bytes — 4.84% of all corpus source bytes — were
   * never parsed at all.** The worst are not marginal:
   *
   * | file | size | actually parsed |
   * | --- | --- | --- |
   * | `zig/src/codegen/x86_64/CodeGen.zig` | 10,941,553 | **10%** |
   * | `zig/lib/compiler_rt/udivmodti4_test.zig` | 10,249,535 | **10%** |
   * | `zig/lib/libc/include/any-windows-any/mshtml.h` | 6,847,802 | **15%** |
   * | `nlohmann-json/single_include/nlohmann/json.hpp` | 1,270,669 | **82.5%** |
   *
   * That last row is the one that made this look like a GRAMMAR limitation and
   * sent this lane looking for a tree-sitter bug that did not exist. nlohmann's
   * single-header amalgamation is 1.27 MB, so `class basic_json` — which runs
   * rows 26,011-32,291 — was cut at row **27,085**. The class could not be fully
   * published no matter how the grammar parsed, and the parse's root node ended
   * at exactly the cap: 27,085. Diagnosing that cost a bisection, three dead
   * ends, and a grammar patch built and then withdrawn. The cap was the cause
   * the whole time.
   *
   * 16 MiB covers every file in this corpus (largest 10.9 MB) with margin, and
   * the ceiling is safe rather than arbitrary: tree-sitter is linear, and
   * measured throughput is ~1.45 s/MB, so 16 MiB is ~23 s against a 120 s
   * timeout (`parseWithTimeout`) and a 120 s hard self-destruct (`parseBomb`).
   * Measured directly: the real 1.21 MB nlohmann header parses in 1,658 ms, and
   * a synthetic 10 MB C++ file in 14,576 ms.
   *
   * The honest gap this leaves: a file over the cap is still truncated, and
   * truncating is worse than failing loudly. `parseTruncation` below makes the
   * loss countable so a gate can assert it is zero instead of the loss being
   * invisible.
   */
  const MAX_PARSE_BYTES = 16 * 1024 * 1024

  /**
   * Every file whose content was truncated before parsing, with the bytes
   * dropped. Exported so the loss is a number a gate can read.
   *
   * The old behaviour was `log.warn("large file detected, using truncated
   * content")` and nothing else — a warning nobody gates, for a loss that
   * silently removes every symbol in the dropped tail. That is the same failure
   * this lane has been correcting all along, one layer down: a report that
   * cannot tell a real loss from its own instrumentation has not measured
   * anything, and neither has a warning that cannot be failed.
   */
  export const parseTruncation = {
    /** how many files were truncated */
    files: 0,
    /** total bytes dropped before parsing */
    bytesDropped: 0,
    /** worst offenders, largest loss first, for a report that names names */
    worst: [] as { filePath: string; bytesDropped: number }[],
  }
  function recordTruncation(filePath: string, originalBytes: number, parsedBytes: number): void {
    const dropped = originalBytes - parsedBytes
    parseTruncation.files++
    parseTruncation.bytesDropped += dropped
    parseTruncation.worst.push({ filePath, bytesDropped: dropped })
    parseTruncation.worst.sort((a, b) => b.bytesDropped - a.bytesDropped)
    if (parseTruncation.worst.length > 20) parseTruncation.worst.length = 20
  }

  // Track total parsed files for memory monitoring
  let totalFilesParsed = 0
  let lastMemoryReport = 0

  // Track parser usage for LRU eviction
  const parserUsage = new Map<string, number>()
  
  // Track parse operations per language to recreate parsers and prevent WASM memory leaks
  const parseCount = new Map<string, number>()
  /**
   * In-flight grammar loads, so N concurrent first-callers share ONE `Language.load`
   * instead of each building a grammar instance that can never be released. See the
   * measurement at the 500-file recreation in `getParser`.
   */
  const grammarLoads = new Map<string, Promise<any>>()

  // Initialize Tree-sitter core (shared across all languages)
  const treeSitterCore = lazy(async () => {
    const WebTreeSitter: any = await loadWebTreeSitter()

    // web-tree-sitter 0.25.x: named exports { Parser, Language }
    // web-tree-sitter 0.24.x: default export { default: ParserClass, init: fn }
    const Parser = WebTreeSitter.Parser ?? WebTreeSitter.default ?? WebTreeSitter
    const Language = WebTreeSitter.Language ?? WebTreeSitter.default?.Language

    const treePath = resolveWasmCore("tree-sitter.wasm")
    const coreWasm = hasWasmInRegistry("tree-sitter.wasm")

    // Write registry WASM to temp file if available (compiled binary)
    let wasmFile = treePath
    if (coreWasm) {
      const os = require("os")
      const p = require("path")
      const fsModule = require("fs")
      for (const tmpDir of [os.tmpdir(), "/tmp", process.cwd()]) {
        try {
          const tmp = p.join(tmpDir, "bb-ts-core.wasm")
          fsModule.writeFileSync(tmp, coreWasm)
          wasmFile = tmp
          break
            } catch (e) {
      log.debug("resolveWasm: temp file fallback failed", { error: (e as Error)?.message })
    }
      }
    }

    const initFn = WebTreeSitter.init ?? Parser.init ?? (Parser as any).init
    if (initFn) {
      try {
        await initFn({ locateFile() { return wasmFile } })
        log.info("tree-sitter core initialized", { wasmFile })
      } catch (e1) {
        log.warn("core init via locateFile failed, trying default", { wasmFile, error: e1 })
        try {
          if (wasmFile !== treePath) await initFn({ locateFile() { return treePath } })
          else await initFn()
          log.info("tree-sitter core initialized via fallback")
        } catch (e2) {
          log.error("tree-sitter core init failed", { error: e2 })
        }
      }
    }

    // Language is always available after init() on both 0.24.x and 0.25.x
    const lang = Language ?? WebTreeSitter.default?.Language ?? Parser.Language

    return { Parser, Language: lang }
  })

  /**
   * Cleanup least recently used parsers if cache is full
   */
  function cleanupParsers(): void {
    // Evict the least recently used parser(s) until we are strictly under the cache limit.
    // This avoids O(N log N) sorting and array allocations in the hot path.
    while (parsers.size >= MAX_PARSER_CACHE_SIZE) {
      let oldestLang: string | null = null
      let oldestTime = Infinity

      // O(N) linear scan without allocating any garbage
      parserUsage.forEach((time, language) => {
        if (time < oldestTime) {
          oldestTime = time
          oldestLang = language
        }
      })

      if (!oldestLang) break // Should not occur unless cache is corrupted

      const parser = parsers.get(oldestLang)
      if (parser && typeof parser.delete === "function") {
        parser.delete()
      }

      parsers.delete(oldestLang)
      languages.delete(oldestLang)
      parserUsage.delete(oldestLang)

      // FIX: Log parser eviction for memory debugging
      log.debug("evicted parser from cache, freed WASM memory", {
        language: oldestLang,
        remainingParsers: parsers.size,
        totalFilesParsed,
      })
    }
  }

  // Resolve WASM file paths for core tree-sitter WASM - delegates to shared utility
  function resolveWasmCore(asset: string): string {
    return resolveWasmAsset(asset)
  }

  // Language definitions with Tree-sitter grammar paths. Generic entries are
  // explicit fallback classifications and must not be treated as dedicated
  // Tree-sitter parser support.
  const SUPPORTED_LANGUAGES = {
    // === CORE WEB TECHNOLOGIES ===
    typescript: "tree-sitter-typescript/typescript",
    tsx: "tree-sitter-typescript/tsx",
    javascript: "tree-sitter-javascript",
    html: "tree-sitter-html",
    css: "tree-sitter-css",
    scss: "tree-sitter-css",
    sass: "tree-sitter-css",
    svelte: "tree-sitter-svelte",
    json: "tree-sitter-json",
    perl: "tree-sitter-perl",
    yaml: "tree-sitter-yaml",

    // === SYSTEMS PROGRAMMING ===
    c: "tree-sitter-c",
    cpp: "tree-sitter-cpp",
    rust: "tree-sitter-rust",
    go: "tree-sitter-go",

    // === ENTERPRISE & JVM ===
    java: "tree-sitter-java",
    kotlin: "tree-sitter-kotlin",
    scala: "tree-sitter-scala",

    // === SCRIPTING & DYNAMIC ===
    python: "tree-sitter-python",
    ruby: "tree-sitter-ruby",
    php: "tree-sitter-php",
    lua: "tree-sitter-lua",
    elixir: "tree-sitter-elixir",

    // === FUNCTIONAL PROGRAMMING ===
    erlang: "tree-sitter-erlang",
    haskell: "tree-sitter-haskell",
    clean: "tree-sitter-clean",
    clojure: "tree-sitter-clojure",

    // === MOBILE & MODERN ===
    swift: "tree-sitter-swift",
    dart: "tree-sitter-dart",

    // === SCIENTIFIC / DYNAMIC ===
    julia: "tree-sitter-julia",

    // === MICROSOFT ECOSYSTEM ===
    csharp: "tree-sitter-c-sharp",

    // === DATA SCIENCE & STATS ===
    r: "tree-sitter-r",
    sql: "tree-sitter-sql",

    // === SHELL & SYSTEM ===
    bash: "tree-sitter-bash",
    powershell: "tree-sitter-powershell",
    "objective-c": "tree-sitter-objc",
    groovy: "tree-sitter-groovy",
    vue: "tree-sitter-vue",
    hcl: "tree-sitter-hcl",
    terraform: "tree-sitter-hcl",
    graphql: "tree-sitter-graphql",
    zig: "tree-sitter-zig",
    fsharp: "tree-sitter-fsharp",
    markdown: "tree-sitter-markdown",
    toml: "tree-sitter-toml",
    xml: "tree-sitter-xml",
    make: "tree-sitter-make",
    // === SYSTEMS & COMPILING LANGUAGES (a real parser each) ===
    //
    // `nim` appeared TWICE in this object: here as the real grammar, and again
    // under "LANGUAGES WITHOUT DEDICATED PARSER" as `"__generic__"`. The later
    // key won, so the map claimed nim had no parser while the wasm switch below,
    // the vendored `grammars/tree-sitter-nim/`, the 5.8 MB
    // `wasm/tree-sitter-nim.wasm` and a pinned fixture set all said otherwise.
    //
    // Two reasons it cost nothing measurable, which is why it survived until the
    // type checker objected: this map's VALUES are never read (only its keys are
    // — see the solidity note below), and the wasm switch is keyed off the
    // language NAME, so .nim files loaded the real grammar either way. Measured
    // before the fix, a .nim file declaring a type and a proc produced 3 real
    // symbols (struct:Person, property:name, function:greet) — already correct.
    //
    // So removing the later entry is behaviour-NEUTRAL, and that is the point: the
    // object no longer contradicts the grammar it points at. The M60 VB note
    // below describes the same hazard for `vb`, where the outcome really was a
    // silent regex pass. nim got lucky.
    nim: "tree-sitter-nim",

    // M60 VB wave. `vb` was `__generic__` until 2026-09-27: `.vb` was a routed
    // extension and `vb` a declared DetectedLanguage, but there was no VB.NET
    // grammar on npm at all (`tree-sitter-vb` and `tree-sitter-visual-basic` are
    // both 404, and the `tree-sitter-wasms` bundle that supplies 39 of this
    // repo's grammars ships no VB), so the file was "analysed" by a regex generic
    // pass that cannot see a Class, a Function, an Implements clause or a call
    // site -- and reported as covered rather than refused.
    //
    // The grammar is a vendored and repaired tree-sitter-vbnet; its pin, its 18
    // patches, its source<->wasm proof and its measured parse success are in
    // grammars/tree-sitter-vbnet/PIN.md and validation/m14/grammar-pins.json.
    // Measured: 90.89 % clean over 1185 files on four independent corpora with
    // 0 crash files, up from 38.67 % on Microsoft's own VisualBasic.Core when
    // the upstream grammar was first wired.
    vb: "tree-sitter-vbnet",
    vba: "tree-sitter-vba",
    matlab: "tree-sitter-matlab",

// === LANGUAGES WITHOUT DEDICATED PARSER (fallback to GenericAnalyzer) ===
    // (the `nim: "__generic__"` line that used to sit here is gone — see below)

    // Protobuf: the vendored, patched tree-sitter-proto. See
    // grammars/tree-sitter-proto/README.md — the node surface is snake_case and
    // is a contract, and this is the ONE routed language whose grammar had to be
    // cloned and patched because no protobuf grammar is published on npm.
    protobuf: "tree-sitter-protobuf",

    // Solidity (SOL-21). ABSENT until now, and that was a real defect rather than
    // a missing feature: the engine had a `case "solidity"` in the wasm switch
    // below, a `case "solidity"` in getAnalyzer, a pinned grammar
    // (validation/m14/grammar-pins.json), a real analyzer, and `DetectedLanguage`
    // admitting "solidity" — but no key here, and this map is what
    // `isSupportedLanguage` reads. Measured through the CLI, on an index holding
    // the five symbols bb extracted from a Vault.sol:
    //
    //   $ bb search --dir <proj> --language solidity Vault
    //   ✗ unknown language "solidity". Run `bb index --help` for supported
    //     languages, or `bb projects` to see which are in this index.
    //
    // byte-identical to the answer for a genuine typo, from a filter whose whole
    // purpose (see isSupportedLanguage) is to tell "not a language bb knows"
    // apart from "this project has none of that language". The data was in the
    // index and the filter refused the name.
    //
    // Parsing was never affected — the wasm switch and getAnalyzer key off the
    // language name, not this map — which is exactly why it survived: the index
    // looked correct, and the only symptom was a rejected flag.
    //
    // The value is the grammar package name, matching every other entry. Only the
    // KEYS are read at runtime: isSupportedLanguage, supportedLanguageNames, and
    // `language in SUPPORTED_LANGUAGES`.
    solidity: "tree-sitter-solidity",
  } as const

  type SupportedLanguage = keyof typeof SUPPORTED_LANGUAGES

  /**
   * Is this a language bb actually registers?
   *
   * Derived from SUPPORTED_LANGUAGES itself so the answer cannot drift from what
   * the engine will parse. `bb search --language X` uses this to reject a typo:
   * an unknown filter used to return "no results" with exit 0, which reads as
   * "this project has none of that language" rather than "that is not a
   * language". Case-insensitive, because language names are not case-sensitive
   * in practice and `TypeScript` is an obvious thing to type.
   */
  export function isSupportedLanguage(name: string): boolean {
    if (typeof name !== "string") return false
    const n = name.trim().toLowerCase()
    if (!n) return false
    if (Object.prototype.hasOwnProperty.call(SUPPORTED_LANGUAGES, n)) return true
    // Accept a few common aliases so the check rejects typos rather than
    // pedantry: these map onto a real entry above.
    const aliases: Record<string, string> = {
      ts: "typescript",
      tsx: "tsx",
      js: "javascript",
      jsx: "javascript",
      py: "python",
      rb: "ruby",
      rs: "rust",
      csharp: "csharp",
      "c#": "csharp",
      golang: "go",
      kt: "kotlin",
      sh: "bash",
      shell: "bash",
      yml: "yaml",
      md: "markdown",
    }
    const target = aliases[n]
    return !!target && Object.prototype.hasOwnProperty.call(SUPPORTED_LANGUAGES, target)
  }

  /** The registered language keys, for a "did you mean" hint. */
  export function supportedLanguageNames(): string[] {
    return Object.keys(SUPPORTED_LANGUAGES).sort()
  }

  // Universal symbol types for ANY programming language
  export interface UniversalSymbol {
    name: string
    kind: SymbolKind
    range: {
      startLine: number
      startColumn: number
      endLine: number
      endColumn: number
      /**
       * Start of the range as reported by the parser. For web-tree-sitter this is a UTF-16
       * CODE-UNIT offset, NOT a byte offset -- the two coincide for ASCII and diverge by
       * the surplus UTF-8 bytes before the position otherwise, and upstream tree-sitter
       * reports bytes. Passed through unchanged so existing consumers do not move; use
       * `byteStart` when a byte offset is what is needed.
       *
       * NOTE: a second, near-identical `UniversalSymbol` exists in src/ast/types.ts and is
       * imported by nothing. This declaration is the live one.
       */
      startIndex?: number
      /** End of the range, in the same unit as `startIndex`. */
      endIndex?: number
      /** Start of the range in BYTES. Optional: populated per analyzer. */
      byteStart?: number
      /** End of the range in BYTES. Optional: populated per analyzer. */
      byteEnd?: number
    }
    scope?: string // Class/namespace/module scope
    visibility?: "public" | "private" | "protected" | "internal" | "global" | "local" | string
    isStatic?: boolean
    gravityScore?: number
    layer?: string
    isAsync?: boolean
    isAbstract?: boolean
    parameters?: Parameter[]
    returnType?: string
    decorators?: string[]
    genericParameters?: string[]
    comments?: string[]
    /**
     * M60 (powershell, 2026-09-26): the declaration's own documentation, as one
     * string. The field is emitted by java, python, ruby and now powershell, and
     * `brain_symbol.docstring` has a column and a store binding
     * (parallel-indexer.ts, the M35 pre-work) — but it was NOT declared here, so
     * every consumer typing against `UniversalSymbol` saw it only through the
     * index signature. That is how a field four producers write and the store
     * reads can stay invisible to the type system: nothing errors, and nothing
     * checks. Declared now; the index signature still carries the rest.
     */
    docstring?: string
    // The same argument as `docstring`, for the same producers. These six were written
    // by the Solidity lane as first-class symbol fields, read by pool-worker (which
    // reached for them through `(s as any)` precisely because they were not declared
    // here), and dropped otherwise. Declared so the type system can see them.
    docstringKind?: string
    docTags?: string[]
    undocumentedParameters?: string[]
    overDocumentedParameters?: string[]
    returnDocumentedWithoutReturn?: boolean
    stateLocation?: string
    qualified_calls?: string[] // SampleApp-style: raw calls extracted as-is ["service.createUser", "_auth.validate"]
    apiContractPath?: string // Deterministic mapping: Exact Route URL or Fetch URL for 100% accurate cross-language links
    ownerName?: string // Parent class/namespace name for nested symbols
    ownerKind?: SymbolKind // Parent symbol kind
    taintSources?: { type: string; snippet: string }[] // Taint analysis sources (e.g. user_input)
    taintSinks?: { type: string; snippet: string; vulnerability_type: string }[] // Taint analysis sinks (e.g. sql_injection)
    metadata: Record<string, any>
    [key: string]: any
  }

  export enum SymbolKind {
    Function = "function",
    Class = "class",
    Variable = "variable",
    Constant = "constant",
    Interface = "interface",
    Enum = "enum",
    EnumMember = "enum_member",
    Type = "type",
    Import = "import",
    Export = "export",
    Method = "method",
    Property = "property",
    Constructor = "constructor",
    Namespace = "namespace",
    Module = "module",
    Table = "class", // Legacy alias
    Service = "class", // Legacy alias
    Resource = "class", // Legacy alias
    TypeAlias = "type", // Legacy alias
    Event = "event",
    Delegate = "delegate",
    Object = "class", // Legacy alias
    Record = "type", // Legacy alias
    Macro = "macro", // Rust macro_rules!
    Trait = "trait", // Rust trait
    Struct = "struct", // Rust struct
    Impl = "impl", // Rust impl block
    Actor = "actor", // Swift actor
    Union = "union", // Zig/C union types
    Mixin = "mixin", // Dart mixin declaration
    Extension = "extension", // Dart extension declaration
    // An INSTANCE of a class/trait, distinct from the class itself. Haskell
    // `instance C (T x)` names its TARGET TYPE, so publishing it as a Class
    // made the module look like it DECLARED that type. A separate kind lets
    // the indexer keep the symbol while skipping it in the universal
    // `contains` derivation. String-valued and appended last, so no
    // existing kind value changes.
    Instance = "instance",
    /**
     * A classification annotation (Kotlin `annotation class`, Java `@interface`, C# attribute
     * class). Kept in LOCKSTEP with `src/ast/types.ts` — the two enums are duplicated declarations
     * of one concept and tsc compares them structurally, so a member in one and not the other makes
     * every `UniversalSymbol` unassignable across the boundary.
     */
    Annotation = "annotation",
  }

  export interface Parameter {
    name: string
    type?: string
    defaultValue?: string
    isOptional?: boolean
    [key: string]: any
  }

  // Universal relationship types for cross-language analysis
  export interface UniversalRelationship {
    source?: string // Symbol ID
    target?: string // Symbol ID
    from?: string // Legacy alias
    to?: string // Legacy alias
    fromSymbol?: string // Legacy alias
    toSymbol?: string // Legacy alias
    type?: RelationshipType
    relationshipType?: RelationshipType // Legacy alias
    confidence?: number // 0.0 to 1.0
    metadata: Record<string, any>
    [key: string]: any
  }

  /**
   * RELATIONSHIP TYPES — a RE-EXPORT, not a second definition.
   *
   * CONSOLIDATED 2026-10-17: the authoritative enum is `RelationshipType` in ./types (imported
   * above as `AuthoritativeRelationshipType`). This file carried a duplicate enum — twenty members
   * over the same ten values — and two definitions of one vocabulary WILL drift: they already had
   * (this enum's `DependsOn` meant `references`, while graph.ts's meant `depends_on`). The const +
   * type-alias pair keeps every existing call site working unchanged: `ASTEngine.RelationshipType.X`
   * in VALUE position reads the enum object, and `ASTEngine.RelationshipType` in TYPE position
   * resolves through the alias. Emitted strings are identical — this is a type-level consolidation.
   */
  export const RelationshipType = AuthoritativeRelationshipType
  export type RelationshipType = AuthoritativeRelationshipType

  // Parse result with extracted intelligence
  export interface ParseResult {
    language?: string
    symbols: UniversalSymbol[]
    relationships: UniversalRelationship[]
    imports: ImportInfo[]
    exports?: ExportInfo[]
    /** Cross-language bridge facts the analyzer emitted from its AST. Stored
     *  in `brain_bridge_fact`, never as a synthetic symbol edge. */
    bridgeFacts?: import("./bridge-contract").BridgeFact[]
    errors?: ParseError[]
    rawContent?: string
    metadata: FileMetadata
    [key: string]: any
  }

  export interface ImportInfo {
    module?: string
    items?: string[]
    isDefault?: boolean
    isDefaultImport?: boolean // Legacy analyzer field
    isNamespaceImport?: boolean // Legacy analyzer field
    alias?: string
    range?: UniversalSymbol["range"]
    localName?: string // Legacy analyzer field
    importType?: string // Legacy analyzer field
    path?: string // Legacy analyzer field
    isNamespace?: boolean // Legacy analyzer field
    importedNames?: string[] // Legacy analyzer field
    metadata?: Record<string, any> // Legacy analyzer field
    [key: string]: any
  }

  export interface ExportInfo {
    name: string
    isDefault?: boolean
    type?: string
    range?: UniversalSymbol["range"]
    kind?: SymbolKind
    metadata?: Record<string, any>
    [key: string]: any
  }

  export interface ParseError {
    message: string
    range: UniversalSymbol["range"]
    severity: "error" | "warning" | "info"
  }

  export interface FileMetadata {
    complexity: number
    linesOfCode: number
    cyclomaticComplexity?: number
    statisticalComplexity?: number
    framework?: string // react, vue, flutter, express, etc.
    architecture?: string // mvc, mvvm, clean, etc.
    patterns?: string[] // singleton, factory, observer, etc.

    // Intelligence enhancement properties
    detectedFrameworks?: string[]
    frameworkPatterns?: any[]
    architecturalInsights?: any[]
    architecturalScore?: number
    codeQuality?: string
    crossFileRelationshipCount?: number
    hasOrphanedSymbols?: boolean
    hasTypeInference?: boolean
    hasFrameworkIntelligence?: boolean
    analysisVersion?: string
    [key: string]: any
  }

  // Resolve WASM file paths (enhanced version)
  /**
   * ── PATCHED-GRAMMAR OVERRIDES: A COMMITTED, DIGEST-PINNED PER-LANGUAGE SERVING PATH ──────────
   *
   * WHY THIS EXISTS, MEASURED 2026-10-23. The typescript lane built and PROVED an R2 grammar patch
   * (a `reference_directive` node carrying `role`/`target`, so `/// <reference path=… />` reaches the
   * analyzer as a construct instead of recovery text), then measured its regeneration control at
   * **0 non-target files of 207** — every other label identical on the population the comparison can
   * judge. IT COULD NOT BE SERVED: `resolveWasm` resolves `tree-sitter-typescript/tree-sitter-
   * typescript.wasm` through `require.resolve` into node_modules, which is UNTRACKED — so the patch
   * would not exist on a fresh checkout, `npm ci` would erase it, and the campaign's rule is that the
   * code must stay on the remote.
   *
   * ⇒ AND THE OBVIOUS FIX WAS WRONG: making `wasm/` first for EVERY language would re-point **67
   * grammars** at once. So this table names ONE file at a time, and each entry carries the sha256 of
   * THE BYTES IT EXPECTS. A file whose digest does not match is NOT served — the resolver falls
   * through to the normal path and says so — because A DIGEST THAT IS NOT CHECKED IS A COMMENT.
   *
   * TO ADD AN ENTRY you must (1) commit the .wasm under `wasm/`, (2) record its sha256 here, and
   * (3) publish the behavioural proof and the regeneration control with the numbers. A grammar is
   * cited by the digest of the bytes the resolver HANDS THE PARSER, never by a path — a path is how
   * this fleet cited the wrong typescript build for three rounds.
   */
  const PATCHED_GRAMMAR_SHA256: Record<string, string> = {
    "tree-sitter-typescript.wasm": "b75fa34cfde954d15429b39062d217e6fa99b425a0c3f1aaedd082116dd20335",
    // GO-GAP-1: `tree-sitter-go` @ e395081 ("feat: support type instantiation expressions").
    //
    // The PREVIOUS wired build predated that commit, so two LEGAL Go constructs fell into error
    // recovery: a package-scope generic function VALUE (`var _ = slices.Backward[[]int]`) and a
    // method on an instantiated generic receiver. The damage was not the one line — recovery
    // swallowed the declarations AFTER it. Measured on the real corpus file
    // `go-tools/go/analysis/passes/modernize/testdata/src/slicesbackward/slicesbackward.go`:
    // OLD 1 symbol / 195 errors / 0 `contains`, NEW 40 symbols / 0 errors / 4 `contains` — 39 of 40
    // declarations lost to recovery. The commit also RENAMES interface nodes
    // (`constraint_elem`→`type_elem`, `method_spec`→`method_elem`); e395081 is chosen precisely
    // because it is the commit that ADDS the instantiation production WITHOUT the later breaking
    // rename (`b82ab80`), so the analyzer's existing node contract is untouched: the A/B over
    // go-tools+terraform (3,422 files) measured 58,489 symbols on both sides and identical `calls`
    // (128,259), with only 22 fabricated recovery edges removed.
    //
    // THE ANALYZER HALF IS REQUIRED WITH THIS BUILD and ships in the same commit: the newer grammar
    // types a generic CALL as `type_conversion_expression` over a `generic_type` instead of a
    // `call_expression` with a `function` identifier, so without `findGoFunctionCalls` / the
    // package-scope walk reading that shape, 140 corpus calls and 2 fixtures disappear.
    // Source + license + provenance: `grammars/tree-sitter-go/`.
    "tree-sitter-go.wasm": "cc55ee8a3579e03a1b94e5371f92f6a5c92045308ee633c25360ab7789573a08",
    // P3 `.RECIPEPREFIX`: the wired build is regenerated from `grammars/tree-sitter-make/recipeprefix/`
    // (external scanner + grammar). Without this entry the resolver served the DEPENDENCY build, whose
    // `_recipeprefix` is the hardcoded tab — so the fixture's `>` recipes parsed as ERROR nodes and the
    // rule after them (`clean:`) was never published. Measured: `tree-sitter` CLI build, 192,211 bytes.
    "tree-sitter-make.wasm": "af93a7597fd11dda62f5c4496fff828956c0a78656323785975ab96e3ae900ab",
    // The two dedicated-root lanes (matlab, vba). Both are WIRED FROM THE REPO'S OWN wasm/ DIRECTORY — no
    // npm package publishes a wasm for either grammar (matlab is an in-tree patch of acristoffers/
    // tree-sitter-matlab 1.3.1; vba is the vendored tree-sitter-vba 0.14.5 under grammars/tree-sitter-vba/) —
    // and both files were left UNTRACKED by the one-branch consolidation, so a fresh clone silently had no
    // grammar for two of the 50 lanes. Pinning the bytes here is what makes the resolver serve them AT ALL
    // (resolveWasm serves repo wasm only through this digest table), so the pin and the tracking are the
    // same fix. The digests are the ones the lanes' own pin records verified: validation/m14/
    // {matlab,vba}-grammar-pin.json.
    "tree-sitter-matlab.wasm": "0f2f381f010d81af18a9f132e77606dceb02ae705c5b2e3cb0eabff3f42083c3",
    "tree-sitter-vba.wasm": "9e0615ad1a4fdf3abff07265fe84d95ba1f392df6f4bbecd0f3ddea92aee00de",
  }

  function resolveWasm(relativePath: string): string {
    const fs = require("fs")
    const path = require("path")

    // @backbencher: in compiled binary, always prefer embedded WASM from registry.
    // Return the original registry key — the loading code at call site looks up
    // hasWasmInRegistry() with the returned path, so it must match registry keys.
    const isCompiled = typeof (BB_POOL_WORKER_PATH as any) !== "undefined"
    if (isCompiled) {
      const data = hasWasmInRegistry(relativePath)
      if (data) {
        return relativePath
      }
      // No WASM in registry → don't search filesystem in compiled mode.
      // The virtual filesystem has no node_modules. Throw immediately so
      // pool-worker falls back to regex parsing (fast) instead of grinding
      // through 15K+ fs.existsSync calls for Kotlin/Swift/Lua etc.
      throw new Error(`WASM not in compiled registry: ${relativePath}`)
    }

    // === COMPILED BINARY FALLBACK ===
    // Use process.argv[0] first (actual binary path), fallback to execPath
    // On Windows/Bun, process.execPath returns Bun's runtime path (B:\~BUN\root\...)
    const argv0 = process.argv?.[0]
    let execDir = argv0 && fs.existsSync(argv0) ? path.dirname(argv0) : path.dirname(process.execPath)

    // Also check import.meta.dir for ES module contexts
    try {
      const metaDir = path.dirname(require("url").fileURLToPath(import.meta.url))
      const metaCheck = path.join(metaDir, "tree-sitter.wasm")
      if (fs.existsSync(metaCheck)) {
        execDir = metaDir
      }
        } catch (e) {
      log.debug("resolveWasm: temp file fallback failed", { error: (e as Error)?.message })
    }

    const flatWasmName = relativePath.split("/").pop() || ""
    const siblingPath = `${execDir}/${flatWasmName}`
    if (fs.existsSync(siblingPath)) {
      return siblingPath
    }

    // ── PATCHED GRAMMAR? served from the repo's own wasm/ IF AND ONLY IF its digest matches ────
    // Placed BEFORE `require.resolve` because that call is what reaches node_modules, and a patch
    // living in an untracked dependency directory is not a campaign deliverable. The digest check is
    // the whole safety: a mismatched file falls through to the normal resolution rather than being
    // served on trust.
    {
      const pinned = PATCHED_GRAMMAR_SHA256[flatWasmName]
      if (pinned) {
        try {
          const repoWasm = path.resolve(
            path.dirname(require("url").fileURLToPath(import.meta.url)), "..", "..", "wasm", flatWasmName,
          )
          if (fs.existsSync(repoWasm)) {
            const crypto = require("crypto")
            const actual = crypto.createHash("sha256").update(fs.readFileSync(repoWasm)).digest("hex")
            if (actual === pinned) return repoWasm
            log.warn(
              `resolveWasm: REFUSING the pinned patched grammar ${flatWasmName} — its bytes are ${actual.slice(0, 16)}… ` +
              `but the table pins ${pinned.slice(0, 16)}…. Falling through to the dependency tree.`,
            )
          }
        } catch (e) {
          log.debug("resolveWasm: patched-grammar probe failed", { error: (e as Error)?.message })
        }
      }
    }

    // For node_modules packages, resolve relative to this package
    try {
      const resolved = require.resolve(relativePath)
      return resolved
    } catch {
      // Fallback to manual path construction
      const packageName = relativePath.split("/")[0]
      const wasmFile = relativePath.split("/")[1] || relativePath.split("/").pop()!

      // Try different node_modules locations
      const _dirname = typeof __dirname !== 'undefined' ? __dirname : (fileURLToPath(import.meta.url) ? require('path').dirname(fileURLToPath(import.meta.url)) : process.cwd())
      const possiblePaths = [
        `${process.cwd()}/node_modules/${packageName}/${wasmFile}`,
        `${process.cwd()}/node_modules/.bun/${packageName}@*/node_modules/${packageName}/${wasmFile}`,
        `${_dirname}/../../../../node_modules/${packageName}/${wasmFile}`,
      ]

      for (const path of possiblePaths) {
        try {
          // For glob patterns, find the first match
          if (path.includes("*")) {
            const globPart = path.substring(0, path.indexOf("*"))
            const afterGlob = path.substring(path.indexOf("*") + 1)

            try {
              const dirs = fs.readdirSync(globPart.substring(0, globPart.lastIndexOf("/")))
              for (const dir of dirs) {
                const fullPath = `${globPart}${dir}${afterGlob}`
                if (fs.existsSync(fullPath)) {
                  return fullPath
                }
              }
            } catch (e) {
              continue
            }
          } else {
            if (fs.existsSync(path)) {
              return path
            }
          }
        } catch (e) {
          continue
        }
      }

      const fallback = {
        "tree-sitter-clean/tree-sitter-clean.wasm": [
          "tree-sitter-clean/tree-sitter-clean.wasm",
        ],
        "tree-sitter-kotlin/tree-sitter-kotlin.wasm": ["tree-sitter-wasms/out/tree-sitter-kotlin.wasm"],
        "tree-sitter-swift/tree-sitter-swift.wasm": ["tree-sitter-wasms/out/tree-sitter-swift.wasm"],
        "tree-sitter-r/tree-sitter-r.wasm": ["@eagleoutice/tree-sitter-r/tree-sitter-r.wasm"],
        "tree-sitter-dart/tree-sitter-dart.wasm": [
          "tree-sitter-dart/tree-sitter-dart.wasm",
        ],
        "tree-sitter-yaml/tree-sitter-yaml.wasm": [
          "@tree-sitter-grammars/tree-sitter-yaml/tree-sitter-yaml.wasm",
          "tree-sitter-wasms/out/tree-sitter-yaml.wasm",
          "tree-sitter-wasm-prebuilt/lib/tree-sitter-yaml.wasm",
        ],
        "tree-sitter-sql/tree-sitter-sql.wasm": ["@derekstride/tree-sitter-sql/src/parser"],
        "tree-sitter-zig/tree-sitter-zig.wasm": [
          "tree-sitter-wasms/out/tree-sitter-zig.wasm",
          "@opentui/core/assets/zig/tree-sitter-zig.wasm",
        ],
        "tree-sitter-hcl/tree-sitter-hcl.wasm": [
          "@tree-sitter-grammars/tree-sitter-hcl/tree-sitter-hcl.wasm",
          "tree-sitter-hcl/tree-sitter-hcl.wasm",
        ],
        "tree-sitter-lua/tree-sitter-lua.wasm": ["tree-sitter-lua/tree-sitter-lua.wasm", "tree-sitter-wasms/out/tree-sitter-lua.wasm"],
        // The nim grammar has no published npm tarball wasm (see
        // grammars/tree-sitter-nim/PIN.md), so the only alternative that can
        // resolve is a sibling checkout of the vendored source.
        "tree-sitter-nim/tree-sitter-nim.wasm": ["tree-sitter-nim/tree-sitter-nim.wasm"],
        "tree-sitter-erlang/tree-sitter-erlang.wasm": ["tree-sitter-erlang/tree-sitter-erlang.wasm"],
        "tree-sitter-clojure/tree-sitter-clojure.wasm": ["tree-sitter-clojure/tree-sitter-clojure.wasm"],
        "tree-sitter-groovy/tree-sitter-groovy.wasm": ["tree-sitter-groovy/tree-sitter-groovy.wasm"],
        "tree-sitter-perl/tree-sitter-perl.wasm": ["tree-sitter-perl/tree-sitter-perl.wasm"],
        "tree-sitter-scala/tree-sitter-scala.wasm": ["tree-sitter-scala/tree-sitter-scala.wasm"],
        "tree-sitter-elixir/tree-sitter-elixir.wasm": ["tree-sitter-elixir/tree-sitter-elixir.wasm"],
        "tree-sitter-haskell/tree-sitter-haskell.wasm": ["tree-sitter-haskell/tree-sitter-haskell.wasm"],
        "tree-sitter-fsharp/tree-sitter-fsharp.wasm": ["tree-sitter-fsharp/tree-sitter-fsharp.wasm"],
      } as Record<string, string[]>

      const extra = fallback[relativePath] ?? []
      for (const item of extra) {
        try {
          const resolved = require.resolve(item)
          if (fs.existsSync(resolved)) return resolved
        } catch (e) {
          continue
        }
      }

      // Compiled binary fallback: write WASM from registry to a temp file so fs.readFileSync works
      const data = hasWasmInRegistry(relativePath)
      if (data) {
        try {
          const os = require("os")
          // M60 (zig lane, pass 3). This path was
          //   os.tmpdir()/bb-wasm_<relativePath>
          // — SHARED between every process on the machine and written with a
          // plain writeFileSync. A concurrent reader therefore gets a TRUNCATED
          // file: `Language.load` throws "need to see wasm magic number" or
          // "section (code 10) extends past end of the module", and
          // pool-worker.parseFile's catch silently substitutes extractFallback, a
          // REGEX extractor whose symbols carry no kind and whose edges sit at
          // 0.4/0.5 — including fabricated `calls this -> ...`.
          //
          // MEASURED by controlled comparison, not inferred: 4 concurrent rounds
          // x 8 shards against 8 sequential, each a full 3,834-file parse of the
          // same corpus draw at the same commit —
          //   concurrent  6 of 32 shard-runs degraded, 7 of 14,856 files fell back
          //   sequential  0 of 8 shard-runs degraded, 0 files fell back
          // Cumulative across the lane: 12 of 64 concurrent, 0 of 11 sequential.
          //
          // Two fixes, both needed. The per-process suffix removes the collision
          // entirely. The rename makes the write atomic, so even a reader that
          // somehow resolves another process's path cannot observe a partial file.
          const procTag = `${process.pid}_${(process.hrtime?.bigint?.() ?? BigInt(0)).toString(36)}`
          const base = "bb-wasm_" + relativePath.replace(/\//g, "_").replace(/\\/g, "_")
          const tmp = path.join(os.tmpdir(), `${base}_${procTag}.partial`)
          const final = path.join(os.tmpdir(), `${base}_${procTag}`)
          fs.writeFileSync(tmp, data)
          // rename is atomic within a filesystem, so a reader sees either no file
          // or the whole grammar — never a truncated one.
          fs.renameSync(tmp, final)
          // SUPERVISOR (m60 disk-leak). The per-process tag above means NO other
          // process can be reading this file: the name is unique to this pid. The
          // comment that used to sit here declined to unlink for exactly the opposite
          // reason ("another process may still be reading it"), which stopped being
          // true the moment the tag was added — so the unlink was dropped and the
          // consequence was never re-examined.
          //
          // It cost 21.12 GB: 9,180 orphaned files of ~1.4 MB each in /tmp, because
          // every corpus walk is a fresh short-lived tsx process that materialises the
          // grammar and then exits without removing it. Measured, not estimated:
          //   8,250 of them older than 60 minutes, i.e. owned by dead processes
          //   0 open file descriptors anywhere in /proc/*/fd referencing any of them
          // Deleting them moved / from 13 GB free (98% full) to 56 GB free. A full disk
          // is what kills agents mid-measurement in this programme, twice recorded.
          //
          // Unlinking HERE would be wrong — the caller still has to Language.load() the
          // path we are about to return. Registering for exit is the right lifetime:
          // exclusive ownership means no other process can need the file once we are
          // gone, and unlinking at exit is exactly when the orphans get collected.
          trackWasmTemp(final)
          return final
            } catch (e) {
      log.debug("resolveWasm: temp file fallback failed", { error: (e as Error)?.message })
    }
      }

      return relativePath
    }
  }

  /**
   * THE PARSER FOR A LANGUAGE, IF ONE IS ALREADY LOADED — a SYNCHRONOUS accessor, and it exists for
   * one measured reason rather than for convenience.
   *
   * AN ANALYZER'S `analyze()` IS SYNCHRONOUS. `getParser` is async, so an analyzer that needs to read
   * a SECOND file's syntax tree — a sibling manifest, say — cannot get a parser at all, and the yaml
   * lane's cross-file resource resolution therefore read the sibling's TEXT and matched `kind:` and
   * `name:` with anchored regexes over source lines. That is precisely the shape the fleet's
   * no-regex rule forbids, and the lane's own comment recorded the async accessor as the reason: A
   * CONSTRAINT IN THE RUNTIME BECAME A REGEX IN THE ANALYZER.
   *
   * By the time an analyzer is resolving anything, THE PARSER FOR ITS OWN LANGUAGE IS ALREADY
   * LOADED — the engine loaded it to parse the file the analyzer is looking at. So the cache is
   * warm by construction and a synchronous read of it is safe, and `undefined` is a real answer
   * (a caller that is not in a parse pass gets nothing) rather than a case to paper over.
   *
   * ⇒ THE CALLER MUST TREAT `undefined` AS "NO TREE AVAILABLE" AND PUBLISH AN UNRESOLVED ROW, not
   * fall back to a text filter: a fallback is how the regex survives a rule that forbade it.
   */
  export function getCachedParser(language: SupportedLanguage): Parser | undefined {
    // A PRIMED parser wins, and it is kept in its OWN map so this engine never owns it. See
    // `primeCachedParser` for why that separation is load-bearing.
    const primed = primedParsers.get(language)
    if (primed !== undefined) return primed
    return parsers.get(language)
  }

  /**
   * PRIME the synchronous cache with a parser the CALLER already owns.
   *
   * `getCachedParser` answers `undefined` when this process did not load the grammar itself, and the
   * M14 fixture runner is exactly such a caller: it parses with its own `web-tree-sitter` instance
   * and then calls `analyze()` directly, so an analyzer that reads a SIBLING file (the ruby lane's
   * Gemfile manifest) found an empty cache and published no claim.
   *
   * The alternative was a text fallback for the manifest, and the yaml lane already ruled on that
   * shape: a fallback is how the regex survives the rule that forbade it. Priming is the honest fix —
   * it hands the analyzer the SAME parser the harness used, so the sibling is read by the real
   * grammar rather than by a pattern.
   *
   * It does not create a parser, so it cannot become a second loading path: the caller must already
   * hold one.
   */
  export function primeCachedParser(language: SupportedLanguage, parser: Parser): void {
    // A SEPARATE MAP, BECAUSE THIS PARSER IS NOT OURS TO DELETE.
    //
    // The first version of this stored into `parsers`, the engine's own cache. `cleanupParsers`
    // evicts from that map by calling `parser.delete()`, and `getParser` also recycles one every 500
    // parses — so the engine freed a parser the CALLER still held. Measured: the M14 fixture runner
    // crashed with `RuntimeError: memory access out of bounds` inside `ts_parser_parse_wasm` on the
    // very next fixture, because its parser had been deleted underneath it.
    //
    // Keeping primed parsers in their own map means `getCachedParser` sees them, the engine's
    // eviction still governs only parsers the engine loaded, and the owner keeps sole responsibility
    // for disposing what it created.
    primedParsers.set(language, parser)
  }

  // Get parser for a specific language
  export async function getParser(language: SupportedLanguage): Promise<Parser> {
    await ensureWasmRegistry()
    // FIX: Track parsed files for memory monitoring
    totalFilesParsed++
    const MEMORY_REPORT_INTERVAL = 100
    if (totalFilesParsed - lastMemoryReport >= MEMORY_REPORT_INTERVAL) {
      log.debug("parser memory report", {
        totalFilesParsed,
        cachedParsers: parsers.size,
        maxParsers: MAX_PARSER_CACHE_SIZE,
      })
      lastMemoryReport = totalFilesParsed
    }

    // Check if we have too many concurrent operations
    if (parsers.size >= MAX_CONCURRENT_PARSERS) {
      cleanupParsers()
    }

    const currentCount = parseCount.get(language) || 0
    // Recreate parser every 500 files — prevents WASM memory accumulation
    // that causes hangs after ~9,000 parses on large projects (e.g. IntelliJ).
    // Deleting and reloading forces Bun's WASM runtime to GC the old module.
    if (currentCount >= 500 && parsers.has(language)) {
      const p = parsers.get(language)!
      try { if (typeof p.delete === "function") p.delete() } catch {}
      parsers.delete(language)
      // NOTE: NOT `languages.delete(language)`.
      //
      // Measured 2026-10-07 (dart): web-tree-sitter 0.25.9 exposes `Parser.delete`,
      // `Tree.delete` and `TreeCursor.delete`, and NO `Language.delete` — and each
      // `Language.load` of the dart grammar adds ~2.4 MB of RSS that never comes back
      // (10 consecutive loads: 97 MB -> 121 MB, monotonic; `typeof language.delete` is
      // `undefined`). Dropping the grammar here forced the miss path below to load a NEW
      // one every 500 files, so a mitigation whose comment reads "prevents WASM memory
      // accumulation" was ITSELF accumulating ~2.4 MB per 500 files and could never
      // release it — about 160 MB over the dart gate's 33,692-file walk, against the
      // ~160 MB the whole process starts with. The PARSER is recreated, which is what
      // that comment is actually about; the grammar is reused, which is all the memory
      // model allows.
      parserUsage.delete(language)
      parseCount.set(language, 0)
    }

    if (parsers.has(language)) {
      // Update usage timestamp
      parserUsage.set(language, Date.now())
      parseCount.set(language, currentCount + 1)
      return parsers.get(language)!
    }

    // Initialize Tree-sitter core if not done
    const { Parser, Language } = await treeSitterCore()

    // Load language grammar WASM file dynamically based on language
    let languageWasmPath: string

    try {
      switch (language) {
        // === WEB TECHNOLOGIES ===
        case "typescript": {
          languageWasmPath = resolveWasm("tree-sitter-typescript/tree-sitter-typescript.wasm")
          break
        }
        case "tsx": {
          languageWasmPath = resolveWasm("tree-sitter-typescript/tree-sitter-tsx.wasm")
          break
        }
        case "javascript": {
          languageWasmPath = resolveWasm("tree-sitter-javascript/tree-sitter-javascript.wasm")
          break
        }
        case "html": {
          languageWasmPath = resolveWasm("tree-sitter-html/tree-sitter-html.wasm")
          break
        }
        case "css": {
          languageWasmPath = resolveWasm("tree-sitter-css/tree-sitter-css.wasm")
          break
        }
        // scss is its OWN grammar and its own lane, not a dialect flag on the CSS one.
        // The two were conflated until this change and the conflation was measurable:
        // 254 `.scss` files were routed to a grammar with no `$variables`, no
        // `@mixin`/`@include` and no interpolation, and 43 of the 244 non-empty ones
        // parsed clean. `.sass` (indented syntax, a genuinely different grammar) and
        // `.less` stay on the CSS wasm and stay DECLARED — measured 0 files of each in
        // 13 corpora, so neither is a claim this repo can support or refute.
        case "scss": {
          languageWasmPath = resolveWasm("tree-sitter-scss.wasm")
          break
        }
        case "sass": {
          languageWasmPath = resolveWasm("tree-sitter-css/tree-sitter-css.wasm")
          break
        }
        case "json": {
          languageWasmPath = resolveWasm("tree-sitter-json/tree-sitter-json.wasm")
          break
        }
        case "perl": {
          languageWasmPath = resolveWasm("tree-sitter-perl/tree-sitter-perl.wasm")
          break
        }
        case "yaml": {
          languageWasmPath = resolveWasm("tree-sitter-yaml/tree-sitter-yaml.wasm")
          break
        }

        // === SYSTEMS PROGRAMMING ===
        case "c": {
          languageWasmPath = resolveWasm("tree-sitter-c/tree-sitter-c.wasm")
          break
        }
        case "cpp": {
          languageWasmPath = resolveWasm("tree-sitter-cpp/tree-sitter-cpp.wasm")
          break
        }
        case "rust": {
          languageWasmPath = resolveWasm("tree-sitter-rust/tree-sitter-rust.wasm")
          break
        }
        case "go": {
          languageWasmPath = resolveWasm("tree-sitter-go/tree-sitter-go.wasm")
          break
        }

        // === ENTERPRISE & JVM ===
        case "java": {
          languageWasmPath = resolveWasm("tree-sitter-java/tree-sitter-java.wasm")
          break
        }
        case "kotlin": {
          languageWasmPath = resolveWasm("tree-sitter-kotlin/tree-sitter-kotlin.wasm")
          break
        }
        case "scala": {
          languageWasmPath = resolveWasm("tree-sitter-scala/tree-sitter-scala.wasm")
          break
        }

        // === SCRIPTING & DYNAMIC ===
        case "python": {
          languageWasmPath = resolveWasm("tree-sitter-python/tree-sitter-python.wasm")
          break
        }
        case "ruby": {
          languageWasmPath = resolveWasm("tree-sitter-ruby/tree-sitter-ruby.wasm")
          break
        }
        case "php": {
          languageWasmPath = resolveWasm("tree-sitter-php/tree-sitter-php.wasm")
          break
        }
        case "lua": {
          try {
            languageWasmPath = resolveWasm("tree-sitter-lua/tree-sitter-lua.wasm")
          } catch {
            languageWasmPath = resolveWasm("@tree-sitter-grammars/tree-sitter-lua/tree-sitter-lua.wasm")
          }
          break
        }
        case "elixir": {
          languageWasmPath = resolveWasm("tree-sitter-elixir/tree-sitter-elixir.wasm")
          break
        }
        case "erlang": {
          // Try primary path (tree-sitter-erlang npm), fall back to @lumis-sh/wasm-erlang.
          // Using try/catch because in compiled mode resolveWasm throws immediately
          // when WASM is not in registry — fs.existsSync never executes.
          try {
            languageWasmPath = resolveWasm("tree-sitter-erlang/tree-sitter-erlang.wasm")
          } catch {
            languageWasmPath = resolveWasm("@lumis-sh/wasm-erlang/tree-sitter-erlang.wasm")
          }
          break
        }

        // === FUNCTIONAL PROGRAMMING ===
        case "haskell": {
          // Try primary path, fall back to @tree-sitter-grammars community package.
          // Using try/catch — fs.existsSync doesn't work in compiled mode.
          try {
            languageWasmPath = resolveWasm("tree-sitter-haskell/tree-sitter-haskell.wasm")
          } catch {
            languageWasmPath = resolveWasm("@tree-sitter-grammars/tree-sitter-haskell/tree-sitter-haskell.wasm")
          }
          break
        }
        case "julia": {
          // The wasm is a REBUILT tree-sitter-julia 0.23.1: the prebuilt artifact fails to parse
          // real Julia, so `wasm/tree-sitter-julia.wasm` is compiled from the vendored grammar in
          // `grammars/tree-sitter-julia` with four measured construct patches applied. The pin is
          // verified by `script/m60/julia-error-minimal.ts` and the source↔wasm parity check in
          // `script/m11/verify-grammar-pins.ts`, so a stock wasm cannot silently return here.
          languageWasmPath = resolveWasm("tree-sitter-julia/tree-sitter-julia.wasm")
          break
        }
        case "clean": {
          languageWasmPath = resolveWasm("tree-sitter-clean/tree-sitter-clean.wasm")
          break
        }
        case "clojure": {
          languageWasmPath = resolveWasm("tree-sitter-clojure/tree-sitter-clojure.wasm")
          break
        }

        // === MOBILE & MODERN ===
        case "swift": {
          languageWasmPath = resolveWasm("tree-sitter-swift/tree-sitter-swift.wasm")
          break
        }
        case "dart": {
          languageWasmPath = resolveWasm("tree-sitter-dart/tree-sitter-dart.wasm")
          break
        }

        // === MICROSOFT ECOSYSTEM ===
        case "csharp": {
          languageWasmPath = resolveWasm("tree-sitter-c-sharp/tree-sitter-c_sharp.wasm")
          break
        }

        // === DATA SCIENCE & STATS ===
        case "r": {
          languageWasmPath = resolveWasm("tree-sitter-r/tree-sitter-r.wasm")
          break
        }
        case "sql": {
          languageWasmPath = resolveWasm("tree-sitter-sql/tree-sitter-sql.wasm")
          break
        }

        // === SHELL & SYSTEM ===
        case "bash": {
          languageWasmPath = resolveWasm("tree-sitter-bash/tree-sitter-bash.wasm")
          break
        }
        case "objective-c": {
          languageWasmPath = resolveWasm("tree-sitter-objc/tree-sitter-objc.wasm")
          break
        }
        case "groovy": {
          languageWasmPath = resolveWasm("tree-sitter-groovy/tree-sitter-groovy.wasm")
          break
        }
        case "vue": {
          languageWasmPath = resolveWasm("tree-sitter-vue/tree-sitter-vue.wasm")
          break
        }
        case "svelte": {
          languageWasmPath = resolveWasm("tree-sitter-svelte/tree-sitter-svelte.wasm")
          break
        }
        case "hcl":
        case "terraform": {
          languageWasmPath = resolveWasm("tree-sitter-hcl/tree-sitter-hcl.wasm")
          break
        }
        case "graphql": {
          languageWasmPath = resolveWasm("tree-sitter-graphql/tree-sitter-graphql.wasm")
          break
        }
        case "zig": {
          languageWasmPath = resolveWasm("tree-sitter-zig/tree-sitter-zig.wasm")
          break
        }
        case "nim": {
          languageWasmPath = resolveWasm("tree-sitter-nim/tree-sitter-nim.wasm")
          break
        }
        case "fsharp": {
          languageWasmPath = resolveWasm("tree-sitter-fsharp/tree-sitter-fsharp.wasm")
          break
        }
        case "powershell": {
          languageWasmPath = resolveWasm("tree-sitter-powershell/tree-sitter-powershell.wasm")
          break
        }
        // The Solidity pin names the wired bytes at `wasm/tree-sitter-solidity.wasm`
        // (script/m14/verify-grammar-pins.ts, LANES.solidity), byte-identical to the
        // npm tarball tree-sitter-solidity@1.2.13. The resolver keys on the basename,
        // so this spelling and the pin's `wired` field name the same file — a swap
        // here is a swap the pin gate catches.
        case "solidity": {
          languageWasmPath = resolveWasm("tree-sitter-solidity.wasm")
          break
        }
        // M60 VB wave. The wasm name is the GRAMMAR's name, not the language's:
        // the lane reads `tree-sitter-vbnet`, and the pin's `wired` field names
        // the same file, so a swap of the wasm here is a swap the pin catches.
        // See grammars/tree-sitter-vbnet/PIN.md.
        case "vb": {
          languageWasmPath = resolveWasm("tree-sitter-vbnet/tree-sitter-vbnet.wasm")
          break
        }
        case "vba": {
          languageWasmPath = resolveWasm("tree-sitter-vba.wasm")
          break
        }
        case "matlab": {
          languageWasmPath = resolveWasm("tree-sitter-matlab.wasm")
          break
        }

        // === MARKUP & DATA ===
        case "markdown": {
          languageWasmPath = resolveWasm("tree-sitter-markdown/tree-sitter-markdown.wasm")
          break
        }
        case "toml": {
          languageWasmPath = resolveWasm("tree-sitter-toml/tree-sitter-toml.wasm")
          break
        }
        case "xml": {
          languageWasmPath = resolveWasm("tree-sitter-xml/tree-sitter-xml.wasm")
          break
        }
        case "make": {
          languageWasmPath = resolveWasm("tree-sitter-make/tree-sitter-make.wasm")
          break
        }
        case "protobuf": {
          languageWasmPath = resolveWasm("tree-sitter-protobuf/tree-sitter-protobuf.wasm")
          break
        }

        default:
          throw new Error(`Language ${language} parser not yet implemented. Add the WASM loading case.`)
      }
    } catch (error) {
      throw new Error(
        `Failed to determine WASM path for ${language}: ${error instanceof Error ? error.message : String(error)}`,
      )
    }

    // Load the language from WASM file or in-memory registry (compiled binary)
    let wasmBuffer: Uint8Array | undefined
    const registryData = hasWasmInRegistry(languageWasmPath)
    if (registryData) {
      wasmBuffer = registryData
    } else if (isWasmRegistryLoaded()) {
      // Compiled binary: registry loaded but WASM entry not found — fatal
      throw new Error(`WASM not found in registry for ${language} (${languageWasmPath})`)
    } else {
      const fs = require("fs")
      wasmBuffer = new Uint8Array(fs.readFileSync(languageWasmPath))
    }
    // Reuse the grammar already cached for this language: it IS the same grammar, and a
    // second instance costs another ~2.4 MB that can never be freed (see the note at the
    // 500-file recreation above).
    //
    // Then share ONE in-flight load between concurrent misses. The previous code let every
    // concurrent caller load its own grammar, and `parsers.set` below kept exactly one, so
    // the rest were orphaned AND permanently unfreeable. Measured in the dart gate's own
    // log: EIGHT "language parser loaded" lines inside a single second, then clusters of
    // three at every recreation.
    let languageGrammar: any = languages.get(language)
    if (!languageGrammar) {
      try {
        if (!wasmBuffer) throw new Error(`WASM buffer is undefined for ${language}`)
        let inflight = grammarLoads.get(language)
        if (!inflight) {
          // The grammar is cached INSIDE the loader, the moment it resolves, and that is
          // load-bearing rather than tidy. Caching it in the winner's post-await code
          // instead leaves a window — between the promise settling (when the `finally`
          // below drops the in-flight entry) and the winner reaching its own
          // `languages.set` — in which the other concurrent callers find NO in-flight
          // promise and NO cached grammar, and each starts its own load. Measured on the
          // dart corpus: one new unfreeable grammar (~2.4 MB) at every 500-file parser
          // recreation, i.e. the leak survived the first attempt at this fix. Resolving
          // the grammar into the cache before any waiter can resume closes the window.
          inflight = (async () => {
            // The load timeout must not OUTLIVE the load it guards. This was a bare
            // `setTimeout(..., 10000)` inside the race with no handle kept and no
            // `clearTimeout`, so a grammar that loaded in 2 ms still left a live
            // 10 s timer holding the event loop, and every process that parsed
            // anything exited ~10 s later than its work finished. Measured: a
            // `Promise.race` resolving in 2 ms whose process wall time was
            // **10,060 ms**. That is the "9.8 s tail" bb_edit's dry run reported as
            // its own cost — it was never the edit, it was Node waiting for a timer
            // whose only job was to stop waiting.
            //
            // Two belt-and-braces measures, because either alone is insufficient:
            //   · `clearTimeout` on settle, which is exact and releases immediately;
            //   · `.unref()`, so that even the pathological path (a reject racing the
            //     winner) cannot pin the loop.
            let loadTimer: ReturnType<typeof setTimeout> | null = null
            const g = await Promise.race([
              new Promise<any>((resolve, reject) => {
                try { resolve(Language.load(wasmBuffer)) }
                catch (e) { reject(e) }
              }),
              new Promise<never>((_, r) => {
                loadTimer = setTimeout(() => r(new Error("load timeout")), 10000)
                ;(loadTimer as any).unref?.()
              }),
            ]).finally(() => {
              // Exact release: the grammar settled, so the guard has no work left.
              if (loadTimer !== null) clearTimeout(loadTimer)
            })
            languages.set(language, g)
            // Logged ONLY when a grammar is ACTUALLY allocated, which is a different fact
            // from the `language parser loaded` line at the end of this function — that
            // one also fires on each of the intentional once-per-500-files parser
            // RECREATIONS. Counting it as "grammar loads" measures parser churn and
            // reports the retention fix as broken when it is not (or, worse, the reverse:
            // it hides a grammar reload behind an expected recreation). This line is what
            // makes "this walk allocated N grammars" countable from the output.
            log.info("language grammar allocated", { language })
            return g
          })()
          grammarLoads.set(language, inflight)
          // A rejected load must not become an unhandled rejection, and the entry must not
          // outlive the attempt or a later miss would await a settled promise forever.
          inflight.catch(() => {}).finally(() => grammarLoads.delete(language))
        }
        languageGrammar = await inflight
      } catch (e: any) {
        throw new Error(`Language.load failed for ${language}: ${e?.message || String(e)}`)
      }
    }

    const parser = new Parser()
    parser.setLanguage(languageGrammar)

    // Reconcile before caching: if another caller cached a parser for this language while
    // this one was awaiting the grammar, keep ONE and delete ours. `parsers.set` on its own
    // silently overwrote the other, leaving it unreachable and never deleted — the parser
    // half of the same orphan the grammar dedup above removes for grammars.
    const existing = parsers.get(language) as Parser | undefined
    if (existing && existing !== parser) {
      try { if (typeof parser.delete === "function") parser.delete() } catch {}
      parserUsage.set(language, Date.now())
      return existing
    }

    languages.set(language, languageGrammar)
    parsers.set(language, parser)
    parserUsage.set(language, Date.now())
    parseCount.set(language, 1)

    log.info("language parser loaded", { language, wasmPath: languageWasmPath })
    return parser
  }

  // Detect language from the shared filename policy used by the worker path.
  export function detectLanguage(filePath: string, content?: string): SupportedLanguage | null {
    return detectLanguageFromPath(filePath, content) as SupportedLanguage | null
  }

  // Parse file and extract universal symbols and relationships with INTELLIGENCE
  /**
   * Find the `<script>` blocks of a Vue/Svelte SFC and return their raw body
   * text (the grammar exposes each as a `raw_text` node with exact byte
   * offsets) plus each block's language (`js`/`ts`) and body start position.
   * Pure AST — no source-text scanning of the file.
   */
  /**
   * M14 (#288 / HTML-G1): the inline `<script>` / `<style>` bodies of a plain
   * HTML document, with exact byte offsets.
   *
   * A SEPARATE function rather than a flag on `extractSfcScriptBlocks`, because
   * that one feeds vue/svelte and they must not suddenly receive CSS blocks they
   * have no contract for. The grammar shape is the same for both languages — a
   * `script_element` / `style_element` whose body is a single `raw_text` leaf —
   * so this is the same walk with the style arm added and the lang dispatch
   * widened.
   *
   * Why it exists at all: the polyglot path below (the `embeddedScriptContent`
   * branch) keys on a metadata field NO analyzer in `src/ast/` has ever set, so it
   * has never fired for anything; and the SFC sub-parse seam is gated
   * `vue || svelte`. Measured across the html-bearing corpus repos, 5,389 of
   * 6,094 files (88.4%) carry an inline block that produces zero symbols today.
   */
  export function extractHtmlEmbeddedBlocks(
    rootNode: Node,
    content: string
  ): { body: string; lang: "js" | "ts" | "tsx" | "css"; startLine: number; startColumn: number; startIndex: number }[] {
    const out: { body: string; lang: "js" | "ts" | "tsx" | "css"; startLine: number; startColumn: number; startIndex: number }[] = []
    const stack: Node[] = [rootNode]
    while (stack.length > 0) {
      const n = stack.pop()!
      if (n.type === "script_element" || n.type === "style_element") {
        const isStyle = n.type === "style_element"
        let rawText: Node | null = null
        let lang: "js" | "ts" | "tsx" | "css" = isStyle ? "css" : "js"
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (!c) continue
          if (c.type === "raw_text") rawText = c
          if (c.type === "start_tag") {
            for (let j = 0; j < c.namedChildCount; j++) {
              const a = c.namedChild(j)
              if (a && a.type === "attribute") {
                // `type="module"`/`type="text/typescript"`/`lang="ts"` are the
                // three ways a document says which grammar its script is; an
                // UNRECOGNISED type stays `js`, because the javascript grammar
                // recovers from a type annotation and the typescript grammar
                // rejects plain JS in ways that lose more than it gains.
                const attrName = findAttributeName(a)
                if (isStyle) {
                  if (attrName === "lang") {
                    const v = findAttributeValue(a)
                    if (v === "css" || v === "text/css") lang = "css"
                    else lang = "js" // a <style lang=…> that is not CSS is script
                  }
                } else if (attrName === "lang") {
                  const v = findAttributeValue(a)
                  if (v === "ts" || v === "typescript") lang = "ts"
                  else if (v === "tsx") lang = "tsx"
                } else if (attrName === "type") {
                  const v = findAttributeValue(a)
                  const lowered = v.toLowerCase()
                  if (lowered === "module" || lowered === "text/javascript" || lowered === "application/javascript" || lowered === "text/ecmascript" || lowered === "module/javascript") lang = "js"
                  else if (lowered === "text/typescript" || lowered === "application/typescript" || lowered === "ts") lang = "ts"
                  else if (lowered === "text/tsx" || lowered === "tsx") lang = "tsx"
                }
              }
            }
          }
        }
        if (rawText) {
          const body = content.substring(rawText.startIndex, rawText.endIndex)
          // A body that is only whitespace carries no program, and handing it to
          // a sub-parser would manufacture an empty symbol set and a per-file
          // parse cost for nothing.
          if (body.trim().length > 0) {
            out.push({
              body,
              lang,
              startLine: rawText.startPosition.row + 1,
              startColumn: rawText.startPosition.column,
              startIndex: rawText.startIndex,
            })
          }
        }
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) stack.push(c)
      }
    }
    return out
  }

  export function extractSfcScriptBlocks(
    rootNode: Node,
    content: string
  ): { body: string; lang: string; startLine: number; startColumn: number; startIndex: number }[] {
    const out: { body: string; lang: string; startLine: number; startColumn: number; startIndex: number }[] = []
    const stack: Node[] = [rootNode]
    while (stack.length > 0) {
      const n = stack.pop()!
      if (n.type === "script_element") {
        let rawText: Node | null = null
        let lang = "js"
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (!c) continue
          if (c.type === "raw_text") rawText = c
          if (c.type === "start_tag") {
            for (let j = 0; j < c.namedChildCount; j++) {
              const a = c.namedChild(j)
              if (a && a.type === "attribute") {
                const attrName = findAttributeName(a)
                if (attrName === "lang") {
                  // #903: `tsx` must SURVIVE normalization. There is a separate
                  // grammar for it (tree-sitter-tsx.wasm) because the plain
                  // typescript grammar carries no JSX; collapsing tsx onto ts
                  // parsed every JSX-bearing block with ERROR nodes — measured on
                  // element-plus docs/examples/table-v2/cell-templating.vue
                  // (<script lang="tsx" setup>), where the nested `dayjs(date)`
                  // call disappeared and the surviving edge's callee span came
                  // out as a slab of raw source. `jsx` stays on `js`: the
                  // javascript grammar parses JSX itself.
                  let v = findAttributeValue(a)
                  if (v === "ts") lang = "ts"
                  else if (v === "tsx") lang = "tsx"
                }
              }
            }
          }
        }
        if (rawText) {
          const body = content.substring(rawText.startIndex, rawText.endIndex)
          if (body.trim().length > 0) {
            out.push({
              body,
              lang,
              startLine: rawText.startPosition.row + 1,
              startColumn: rawText.startPosition.column,
              // H3 (vue review wave): script-relative symbol indices need
              // this SFC base to become file-coherent (lines/cols alone
              // leave index-based consumers misaligned).
              startIndex: rawText.startIndex,
            })
          }
        }
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) stack.push(c)
      }
    }
    return out
  }

  /**
   * Collect every `inline` node (paragraph/heading inline content) in byte
   * order. The tree-sitter-markdown block grammar leaves inline content as
   * an opaque text node; links/images/autolinks are only resolved by the
   * companion inline grammar, which the engine pre-parses per block.
   */
  function extractMarkdownInlineBlocks(
    rootNode: Node,
  ): { startIndex: number; endIndex: number; startPosition: { row: number; column: number } }[] {
    const out: { startIndex: number; endIndex: number; startPosition: { row: number; column: number } }[] = []
    const stack: Node[] = [rootNode]
    while (stack.length > 0) {
      const n = stack.pop()!
      if (n.type === "inline") {
        out.push({
          startIndex: n.startIndex,
          endIndex: n.endIndex,
          startPosition: { row: n.startPosition.row, column: n.startPosition.column },
        })
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) stack.push(c)
      }
    }
    // Restore source order (stack pops in reverse).
    return out.sort((a, b) => a.startIndex - b.startIndex)
  }

  // Companion grammar: tree-sitter-markdown-inline, cached like getParser.
  // Used to resolve links/images/autolinks inside markdown inline nodes.
  async function getMarkdownInlineParser(): Promise<Parser> {
    const key = "__markdown_inline__"
    await ensureWasmRegistry()
    if (parsers.has(key)) {
      parserUsage.set(key, Date.now())
      return parsers.get(key)!
    }
    const { Parser, Language } = await treeSitterCore()
    const wasmPath = resolveWasm("tree-sitter-markdown_inline/tree-sitter-markdown_inline.wasm")
    let wasmBuffer: Uint8Array | undefined
    const registryData = hasWasmInRegistry(wasmPath)
    if (registryData) {
      wasmBuffer = registryData
    } else if (isWasmRegistryLoaded()) {
      throw new Error(`WASM not found in registry for markdown_inline (${wasmPath})`)
    } else {
      const fs = require("fs")
      wasmBuffer = new Uint8Array(fs.readFileSync(wasmPath))
    }
    const languageGrammar = await Language.load(wasmBuffer)
    const parser = new Parser()
    parser.setLanguage(languageGrammar)
    languages.set(key, languageGrammar)
    parsers.set(key, parser)
    parserUsage.set(key, Date.now())
    parseCount.set(key, 1)
    log.debug("language parser loaded", { language: "markdown_inline", wasmPath })
    return parser
  }

  function findAttributeName(attr: Node): string {
    for (let i = 0; i < attr.namedChildCount; i++) {
      const c = attr.namedChild(i)
      if (c && c.type === "attribute_name") return c.text
    }
    return ""
  }

  // Attribute value text with quotes stripped: handles both the vue shape
  // (`attribute_value` child) and the svelte shape
  // (`quoted_attribute_value > attribute_value`). Pure string ops — no regex.
  function findAttributeValue(attr: Node): string {
    const stack: Node[] = []
    for (let i = 0; i < attr.namedChildCount; i++) {
      const c = attr.namedChild(i)
      if (c) stack.push(c)
    }
    while (stack.length > 0) {
      const n = stack.pop()!
      if (n.type === "attribute_value") return n.text
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) stack.push(c)
      }
    }
    return ""
  }

  // Parse a file's raw content with a language-specific tree-sitter grammar and
  // return the parser + tree WITHOUT running analyzers or deleting the tree.
  // Shared by parseFile (symbols/relationships) and parseTree (safety primitives
  // that need the raw syntax tree: comment/string masking and reference-occurrence
  // extraction). Mirrors parseFile's Lua/C++/truncation preprocessing exactly so
  // byte offsets always agree between the symbol index and the safety primitives.
  async function parseRaw(
    filePath: string,
    content: string,
    language: SupportedLanguage,
  ): Promise<{
    parser: any
    tree: any
    transientLuaGrammar: any
    /** PY-19: non-null when the input was cut at the 1 MiB limit, so `parseFile` can disclose it. */
    truncated: { originalSize: number; parsedSize: number } | null
  }> {
    let parser: any
    let transientLuaGrammar: any = null

    // Lua's WASM binding is only reliable when each parse is isolated from
    // the engine parser cache: a private Parser + Language instance loaded
    // from fresh bytes keeps one file's external-scanner state out of the
    // next file. Other languages retain the normal cached-parser path.
    if (language === "lua") {
      const fs = require("fs")
      const WebTreeSitter: any = await loadWebTreeSitter()
      const ParserCtor: any = WebTreeSitter.Parser ?? WebTreeSitter.default ?? WebTreeSitter
      const LanguageCtor: any = WebTreeSitter.Language ?? WebTreeSitter.default?.Language
      const initFn = WebTreeSitter.init ?? ParserCtor.init ?? (ParserCtor as any).init
      if (initFn) await initFn({ locateFile: () => resolveWasmAsset("tree-sitter.wasm") })
      transientLuaGrammar = await LanguageCtor.load(
        new Uint8Array(fs.readFileSync(resolveWasmAsset("tree-sitter-lua.wasm"))),
      )
      parser = new ParserCtor()
      parser.setLanguage(transientLuaGrammar)
    } else {
      parser = await getParser(language)
    }

// Protect against very large files that might hang the parser
    //
    // PY-19. This used to be a `log.warn` and nothing else, which made the condition
    // INVISIBLE to every consumer that reads the result: the indexer stored the file's symbols
    // and relationships as though they were complete, the fixtures compared counts that were
    // silently short, and the differential reported agreement on a partial parse as though it
    // were agreement on the file. A log line is not a disclosure — it reaches a terminal, not a
    // caller, and it is gone by the time anyone asks why a number looks low.
    //
    // So truncation is a first-class `ParseError` on the result, alongside the syntax errors
    // a caller already has to look at, and it carries the two numbers a reader needs to judge
    // how much of the file is missing: the original size and the size actually parsed.
    //
    // RESOLVED 2026-10-02 (branch consolidation): a UNION. The local side added the
    // first-class `truncated` disclosure field, which the return signature requires
    // (ParseResult.truncated, returned at :1439 and surfaced at :1806). The remote side
    // replaced the hardcoded 1 MiB literal with the measured `MAX_PARSE_BYTES` (16 MiB)
    // and added `recordTruncation` so the loss can be GATED rather than merely logged.
    // Both are kept: theirs supplies the threshold and the recording, ours supplies the
    // per-call disclosure. Using the local 1 MiB here would silently re-truncate every
    // file the remote side deliberately stopped truncating.
    let truncated: { originalSize: number; parsedSize: number } | null = null
    if (content.length > MAX_PARSE_BYTES) {
      log.warn("large file detected, using truncated content", {
        filePath,
        originalSize: content.length,
        truncatedSize: MAX_PARSE_BYTES,
      })
recordTruncation(filePath, content.length, MAX_PARSE_BYTES)
      truncated = { originalSize: content.length, parsedSize: MAX_PARSE_BYTES }
      content = content.substring(0, MAX_PARSE_BYTES)
    }

    // === UNIVERSAL C/C++ AST ILLUSION FIX ===
    // Strip compiler extensions & common macro keywords by replacing them with exact spaces.
    // This preserves exact byte bounds and line numbers for Tree-sitter across ANY C/C++ codebase (Linux, Redis, etc.)
    //
    // #920 (M60-C, found by the M59 Tier A oracle on the zig corpus): the two
    // MULTI-LINE patterns below are the only ones that can span a newline, and
    // blanking them with `" ".repeat(len)` kept the BYTE count while DESTROYING
    // every newline inside the match — so each `__attribute__(( … ))` written
    // across lines removed one (or more) rows from the text the parser sees, and
    // every node AFTER it was stamped one (or more) lines too small. Measured, and
    // it is not a rounding error: `zig/lib/libc/wasi/libc-bottom-half/sources/
    // __wasilibc_real.c` lost 138 rows, 76 of zig's 14,032 C/C++ files lose at
    // least one, and on the M59 120-file c/cpp sample 783 landed relationships
    // carried a line that does not even contain the name they claim (98 in c,
    // 682 in cpp — 1.28% / 3.52%, the whole of the oracle's INCONSISTENT column).
    // Blanking to spaces EXCEPT newlines keeps the byte offsets identical (the
    // safety primitives' masking contract) AND keeps `startPosition.row` honest.
    const blankKeepingNewlines = (match: string): string => match.replace(/[^\n]/g, " ")
    if (language === "c" || language === "cpp") {
      content = content
        // Match __attribute__((...)) across multiple lines
        .replace(/__attribute__\s*\(\([\s\S]*?\)\)/g, blankKeepingNewlines)
        // Match MSVC __declspec(...)
        .replace(/__declspec\s*\([\s\S]*?\)/g, blankKeepingNewlines)
        // Standard universal compiler directives
        .replace(/__restrict__/g, "            ")
        .replace(/__restrict/g, "          ")
        .replace(/__volatile__/g, "            ")
        .replace(/__inline__/g, "          ")
        .replace(/__forceinline/g, "             ")
        .replace(/__cdecl/g, "       ")
        .replace(/__stdcall/g, "         ")
        .replace(/__fastcall/g, "          ")
        // Custom common storage qualifiers (Redis uses __stored_key)
        .replace(/__stored_key/g, "            ")
    }

    // Per-file self-destruct timer — parser.parse() is synchronous C/WASM
    // code that can loop forever on pathological inputs. setTimeout can't
    // interrupt it (event loop is blocked), so we kill the whole process.
    // The indexer is incremental — re-running resumes from where it left off.
    const parseBomb = setTimeout(() => {
      process.stderr.write(`[BB-HANG] parser stuck 120s on ${filePath} — exiting\n`)
      process.exit(1)
    }, 120000)

    // The guard MUST be disarmed on the throw path, not only the success path.
    //
    // MEASURED 2026-10-07 (dart whole-corpus walk, `ontology-coverage-gate dart`):
    // `parser.parse()` on `dart-sdk/tests/corelib/map_values3_test.dart` threw a WASM
    // trap (`memory access out of bounds`). The throw skipped the `clearTimeout` that
    // used to sit on the next line, so the guard stayed ARMED; 120 s later it fired in
    // an unrelated turn of the event loop, printed THAT file's path — a file whose parse
    // had already been caught upstream, measured by the regex fallback and recorded as
    // WALKED — and called `process.exit(1)`. That single leaked timer killed a
    // 20,207-file corpus walk.
    //
    // It was read for three days as "the corpus contains a poison file that hangs the
    // parser", and the reason the reading survived is that the file the guard NAMES is
    // not the file the guard was reacting to: it is only the last parse that threw, which
    // is why the named file changed from run to run and parsed cleanly when tried alone.
    // A timer armed by a caught error must not outlive the error, so the disarm moved into
    // `finally`.
    //
    // This does NOT make the guard able to interrupt a real hang: `parser.parse()` is
    // synchronous C/WASM and blocks the event loop, so the timer still cannot fire DURING
    // it. The throw path is the one that mattered, and it is now closed.
    let tree: Tree | null
    try {
      tree = parser.parse(content)
    } finally {
      clearTimeout(parseBomb)
    }
    if (!tree) {
      throw new Error(`Failed to parse file: ${filePath}`)
    }

    // ------------------------------------------------------------------------
    // FLOW-ANNOTATED `.js` — RETRY WITH THE TYPESCRIPT GRAMMAR.
    //
    // A `.js` file carrying `// @flow` (or `/* @flow */`) is NOT ECMAScript: it is Flow, a typed
    // superset. `tree-sitter-javascript` therefore produces an ERROR tree for it, and the analyzer
    // reads only the fragments the error recovery leaves intact.
    //
    // MEASURED on React (`facebook/react` @ 6ff2574, authored `.js` only, build output and test
    // fixtures excluded): the JS grammar rejected **782 of 1,450** files — 53.9% of the project's
    // source — and **753 of those 782 (96%) carry a Flow pragma in the first 400 characters**.
    //
    // The TypeScript grammar parses **426** of them CLEAN. That is not a coincidence: Flow and TS
    // annotation syntax overlap heavily, and tree-sitter-typescript EXTENDS the JavaScript grammar,
    // so the node types the javascript analyzer switches on are the SAME names. Verified on a Flow
    // file: both grammars produce `comment, import_statement ×8, export_statement` at top level.
    // TS-only nodes (`type_annotation` and friends) are simply node types the analyzer's switch does
    // not list, and an unlisted type is ignored rather than misread.
    //
    // THE GATE IS DELIBERATELY NARROW, and it is the pragma, not the failure:
    //   · the file must be `javascript` (never .ts/.tsx — those already use the TS grammar);
    //   · the primary parse must have FAILED, so a clean JS parse is never second-guessed;
    //   · the source must declare Flow in its head, so an ordinary broken .js file is not silently
    //     reparsed as a different language;
    //   · the fallback tree must parse CLEAN, so a failure is never traded for a different failure.
    // What it recovers is measured, not assumed — see validation/m14/verification/JAVASCRIPT-STATE.md.
    // FLOW-ANNOTATED `.js` — see `maybeFlowFallback`, which is exported so that a harness driving
    // `analyzer.analyze()` DIRECTLY (the fixture runner does) applies the SAME fallback this entry
    // point does. A fallback only one of two entry points applies is a fallback the test lane cannot
    // see, and a fixture that cannot see it is a fixture testing a different analyzer.
    tree = await maybeFlowFallback(language, content, tree)

    // The SQL analyzer's declaration-resync pass re-parses a badly damaged file
    // one statement at a time (a single unterminated dollar-quote otherwise
    // swallows the rest of the file — measured at 33% of corpus declarations
    // unreachable). `analyze` is synchronous and `Language.load` is not, so it
    // cannot build that parser itself on the first file; hand it the grammar
    // this function has already loaded rather than making it load a second copy.
    // `parser.language` is the Language the parser was set to (web-tree-sitter
    // 0.25 exposes no getLanguage()). Harnesses that drive the analyzer directly
    // call `setGrammar` themselves, so the pass is exercised by the fixture lane
    // and not only in production.
    if (language === "sql") {
      try {
        const mod: any = await import("./real-sql-analyzer")
        const grammar = (parser as any).language
        if (grammar) (mod.RealSqlAnalyzer as any).setGrammar?.(grammar, (parser as any).constructor)
      } catch {
        // No grammar handed over: the analyzer keeps the main pass only and
        // records resyncSkipped in its ambiguity counters.
      }
    }

    return { parser, tree, transientLuaGrammar, truncated }
  }

  // Wrap parseRaw with a timeout so a stuck grammar cannot hang the process.
  async function parseWithTimeout(
    filePath: string,
    content: string,
    language: SupportedLanguage,
  ): Promise<{
    parser: any
    tree: any
    transientLuaGrammar: any
    /** PY-19: non-null when the input was cut at the 1 MiB limit, so `parseFile` can disclose it. */
    truncated: { originalSize: number; parsedSize: number } | null
  }> {
    const parsePromise = parseRaw(filePath, content, language)
    let timeoutId: NodeJS.Timeout
    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        log.error("parser timeout - forcefully aborting", { filePath })
        reject(new Error(`Parser timeout for ${filePath}`))
      }, 120000) // Reduced to 120 seconds
    })
    try {
      const result = await Promise.race([parsePromise, timeoutPromise])
      clearTimeout(timeoutId!)
      return result
    } catch (error) {
      clearTimeout(timeoutId!)
      throw error
    }
  }

  /**
   * Parse a file and return the raw tree-sitter tree WITHOUT deleting it. The
   * caller owns tree.delete() (and, for Lua, parser/grammar cleanup). Used by
   * the safety primitives (comment/string masking, reference-occurrence
   * extraction) which need the syntax tree, not just symbols.
   */
  export async function parseTree(
    filePath: string,
    content: string,
  ): Promise<{ language: SupportedLanguage; tree: any; parser: any; transientLuaGrammar: any }> {
    const language = detectLanguage(filePath, content)
    if (!language) {
      throw new Error(`Unsupported file type: ${filePath}`)
    }
    const { parser, tree, transientLuaGrammar } = await parseWithTimeout(filePath, content, language)
    return { language, tree, parser, transientLuaGrammar }
  }

  export async function parseFile(filePath: string, content: string, context?: AnalyzeContext): Promise<ParseResult> {
    const language = detectLanguage(filePath, content)
    if (!language) {
      throw new Error(`Unsupported file type: ${filePath}`)
    }

    // Add timeout protection for parser operations
    const { parser, tree, transientLuaGrammar, truncated } = await parseWithTimeout(filePath, content, language)

    // Detect Syntax Errors
    const treeErrors: ParseError[] = []
    // `hasError` IS A NECESSARY CONDITION, NOT A SUFFICIENT ONE (kotlin, 2026-12-06).
    //
    // tree-sitter marks a subtree with `hasError` when the parse needed recovery, and the
    // walk below reads that flag indirectly: it reports the ERROR / MISSING nodes it finds.
    // tree-sitter-kotlin@0.3.8 (the version bundled, and the latest published) sets
    // `hasError` on a subtree whose parse is COMPLETE. Measured on the exact shape — every
    // construct on ONE line, `class P { fun x() {} }`:
    //
    //   hasError=true · ERROR nodes 0 · MISSING nodes 0 · zero-length hasError leaves 0 ·
    //   root.text === source (nothing was dropped)
    //
    // `class P {\n  fun x() {}\n}` — the same program with a newline — reports false. So the
    // flag is a function of LAYOUT, not of correctness: collapsing blank lines in 75 real
    // Windows-compatible Kotlin fixtures made 18 of them "broken" while 0 of the 18 carried
    // any recovery node. A minified, formatted or generated .kt file is reported as having a
    // syntax error it does not have, and `brain_file.has_syntax_errors` stores that claim.
    //
    // THE DISCRIMINATOR IS A REAL RECOVERY NODE, AND THERE ARE TWO SHAPES OF ONE. A genuinely
    // broken file yields either an ERROR/MISSING node (the walk finds it: `class P { fun x() {`,
    // `@@@`, truncated input) or — for the hidden-MISSING class this function has always
    // documented — a ZERO-LENGTH named leaf that inherits the flag without being a node the
    // walk can name (`when (x) { 1 -> }` yields `simple_identifier` text ""). `hasError` with
    // NEITHER is the grammar's own inconsistency, and reporting it accuses the user's file.
    //
    // Verified on all 75 kotlin fixtures: the 6 that genuinely carry ERROR nodes are still
    // reported, and the 18 layout-only false flags are not.
    const hasRecoveryNode = (node: any): boolean => {
      if (node.type === "ERROR" || node.isMissing) return true
      // A zero-length leaf that still carries `hasError` is a recovery artefact (the
      // hidden-MISSING class). A real token always spans at least one character.
      if (node.childCount === 0 && node.hasError && node.startIndex === node.endIndex) return true
      for (let i = 0; i < node.childCount; i++) {
        if (hasRecoveryNode(node.child(i))) return true
      }
      return false
    }
    if (tree.rootNode.hasError) {
      const traverse = (node: any) => {
        if (node.type === "ERROR" || node.isMissing) {
          treeErrors.push({
            message: `Syntax error (${node.isMissing ? "missing" : "unexpected"} node)`,
            range: {
              startLine: node.startPosition.row + 1,
              startColumn: node.startPosition.column + 1,
              endLine: node.endPosition.row + 1,
              endColumn: node.endPosition.column + 1,
            },
            severity: `warning`,
          })
        }
        const children = node.children
        for (let i = 0; i < children.length; i++) {
          if (treeErrors.length < 50) traverse(children[i])
        }
      }
      traverse(tree.rootNode)
      // Some MISSING nodes (e.g. hidden `_alpha_identifier` recovery tokens in
      // tree-sitter-kotlin `when` entries) are not iterable via child(i)/children
      // in the web-tree-sitter binding, so the walk above can surface nothing
      // even though rootNode.hasError is true. Emit a generic warning so the
      // file is still reported as having a syntax error (never silently clean).
      //
      // THE FALLBACK IS NOW GATED ON A REAL RECOVERY NODE (2026-12-06). It used to fire on
      // `hasError` alone, which is what turned a complete parse into an accusation — see the
      // long note above `hasRecoveryNode`. The hidden-MISSING case this block exists for DOES
      // leave a zero-length hasError leaf, so gating on that keeps the behaviour it was
      // written to provide while refusing the layout-only false flag the grammar also raises.
      if (treeErrors.length === 0 && hasRecoveryNode(tree.rootNode)) {
        treeErrors.push({
          message: `Syntax error present in file (hidden MISSING node)`,
          range: {
            startLine: tree.rootNode.startPosition.row + 1,
            startColumn: tree.rootNode.startPosition.column + 1,
            endLine: tree.rootNode.endPosition.row + 1,
            endColumn: tree.rootNode.endPosition.column + 1,
          },
          severity: `warning`,
        })
      }
    }

    log.debug("parsed file", {
      filePath,
      language,
      nodeCount: tree.rootNode.namedChildCount,
    })

    // STEP 1: Extract symbols and relationships using comprehensive language-specific analyzers
    // Wrap analyzer steps with their own timeout protection
    const analyzePromise = (async () => {
      const analyzer = await getAnalyzer(language)
      let analysisResult

      // VUE/SVELTE SFC: pre-parse each <script> block body with the JS/TS
      // grammar and hand the parsed trees to the analyzer via context (these
      // grammars expose the script body as a raw_text node; the analyzer is
      // sync and cannot load parsers itself). This replaces the old regex-based
      // POLYGLOT INJECTION for vue/svelte — the new analyzers do NOT set
      // embeddedScriptContent, so the polyglot path below is skipped.
      if ((language === "vue" || language === "svelte") && tree?.rootNode) {
        try {
          const scriptBlocks = extractSfcScriptBlocks(tree.rootNode, content)
          if (scriptBlocks.length > 0) {
            // `(Tree | null)[]`, not `Tree[]`: web-tree-sitter types `parse()`
            // as `Tree | null` (null on cancellation/timeout), and the value was
            // pushed into a `Tree[]` regardless.
            //
            // THE NULL KEEPS ITS SLOT ON PURPOSE. These four arrays are read
            // POSITIONALLY — `sfcScriptTrees[bi]` pairs with `sfcScriptLines[bi]`,
            // `sfcScriptCols[bi]` and `sfcScriptStartIndex[bi]`
            // (real-svelte-analyzer.ts:653-656, real-vue-analyzer.ts:396-398) — so
            // skipping a failed sub-parse would shift every later block onto the
            // wrong line, which is silent symbol misplacement rather than a
            // visible failure. An empty slot preserves the alignment and lets the
            // consumer drop that one block.
            //
            // svelte (`if (!scriptTree || …) continue`), html
            // (`if (!tree) continue`) and markdown (`inline?.tree?.rootNode`)
            // already handle a null slot. real-vue-analyzer.ts:396 does NOT — it
            // reads `scriptTree.rootNode` unguarded — a pre-existing gap in that
            // file, unchanged here: the same null was reaching it before, and
            // this only stops the type from claiming it cannot happen.
            const sfcScriptTrees: (Tree | null)[] = []
            const sfcScriptLines: number[] = []
            const sfcScriptCols: number[] = []
            const sfcScriptStartIndex: number[] = []
            for (const block of scriptBlocks) {
              // #903: three-way dispatch — a tsx block needs the JSX-capable
              // typescript grammar, not the plain one (see extractSfcScriptBlocks).
              const subLang = block.lang === "ts" ? "typescript" : block.lang === "tsx" ? "tsx" : "javascript"
              const subParser = await getParser(subLang)
              const subTree = subParser.parse(block.body)
              sfcScriptTrees.push(subTree)
              sfcScriptLines.push(block.startLine)
              sfcScriptCols.push(block.startColumn)
              sfcScriptStartIndex.push(block.startIndex)
            }
            context = {
              ...context,
              sfcScriptTrees,
              sfcScriptLines,
              sfcScriptCols,
              sfcScriptStartIndex,
              sfcScriptLangs: scriptBlocks.map((b) => b.lang),
            }
          }
        } catch (e) {
          log.debug("sfc script sub-parse failed", { error: (e as Error)?.message })
        }
      }

      // M14 (#288 / HTML-G1): pre-parse each inline <script>/<style> body of a
      // plain HTML document and hand the trees to the analyzer via context. Same
      // shape as the SFC seam above, and the same REASON it uses `getParser`
      // rather than constructing one: a fresh Parser per file exhausted the
      // fixed-size wasm heap mid-sweep at --sample 400 (M49 W12), so the parsers
      // are the cached ones and this is a lookup, not an allocation.
      if (language === "html" && tree?.rootNode) {
        try {
          const blocks = extractHtmlEmbeddedBlocks(tree.rootNode, content)
          if (blocks.length > 0) {
            // `(Tree | null)[]` for the same reason as the SFC array above, and
            // read the same way: real-html-analyzer.ts:1546-1548 pairs
            // `trees[i]` with `langs[i]` / `startLines[i]` / `startIndices[i]`
            // positionally and already skips a falsy entry.
            const trees: (Tree | null)[] = []
            for (const block of blocks) {
              const subParser = await getParser(block.lang === "ts" ? "typescript" : block.lang === "tsx" ? "tsx" : block.lang === "css" ? "css" : "javascript")
              trees.push(subParser.parse(block.body))
            }
            context = {
              ...context,
              htmlEmbeddedTrees: trees,
              htmlEmbeddedLangs: blocks.map((b) => b.lang),
              htmlEmbeddedStartLines: blocks.map((b) => b.startLine),
              htmlEmbeddedStartColumns: blocks.map((b) => b.startColumn),
              htmlEmbeddedStartIndices: blocks.map((b) => b.startIndex),
            }
          }
        } catch (e) {
          // A sub-parse failure must not lose the document: the html analyzer
          // still runs, and HTML-G1's own accounting sees the shorter block list.
          log.debug("html embedded sub-parse failed", { error: (e as Error)?.message })
        }
      }

      // MARKDOWN: pre-parse each inline node with the companion
      // tree-sitter-markdown-inline grammar and hand the trees to the
      // analyzer via context (the block grammar leaves `inline` opaque; the
      // analyzer is sync and cannot load parsers itself). The analyzer
      // matches inline trees back to their source byte offsets, so links,
      // images, and autolinks resolve as AST nodes instead of regex scans.
      if (language === "markdown" && tree?.rootNode) {
        try {
          const inlineBlocks = extractMarkdownInlineBlocks(tree.rootNode)
          if (inlineBlocks.length > 0) {
            const inlineParser = await getMarkdownInlineParser()
            // `(Tree | null)[]`, positionally paired with `mdInlineStarts` /
            // `mdInlineLines` and consumed by real-markdown-analyzer.ts:178,
            // which stores the entry and guards it at read time
            // (`inline?.tree?.rootNode`, line 320).
            const mdInlineTrees: (Tree | null)[] = []
            const mdInlineStarts: number[] = []
            const mdInlineLines: number[] = []
            for (const block of inlineBlocks) {
              const inlineText = content.substring(block.startIndex, block.endIndex)
              if (inlineText.trim().length === 0) continue
              const subTree = inlineParser.parse(inlineText)
              mdInlineTrees.push(subTree)
              mdInlineStarts.push(block.startIndex)
              mdInlineLines.push(block.startPosition.row + 1)
            }
            context = {
              ...context,
              mdInlineTrees,
              mdInlineStarts,
              mdInlineLines,
            }
          }
        } catch (e) {
          log.debug("markdown inline sub-parse failed", { error: (e as Error)?.message })
        }
      }

      // STEP 2: 🧠 ENHANCE WITH ADVANCED TYPE INFERENCE
      const TypeInference = (await import("./type-inference")).TypeInference
      const enhancedAnalyzer = TypeInference.enhanceAnalyzerWithTypeInference(analyzer, language)
      analysisResult = enhancedAnalyzer.analyze(tree.rootNode, content, filePath, context)

      // STEP 3: 🚀 ENHANCE WITH FRAMEWORK-SPECIFIC INTELLIGENCE
      const FrameworkIntelligence = (await import("./framework-intelligence")).FrameworkIntelligence
      analysisResult = FrameworkIntelligence.enhanceWithFrameworkIntelligence(analysisResult, content, language)

      return analysisResult
    })()

    let timeoutId2: NodeJS.Timeout
    const analyzeTimeoutPromise = new Promise<never>((_, reject) => {
      timeoutId2 = setTimeout(() => {
        log.error("analyzer timeout - forcefully aborting", { filePath })
        reject(new Error(`Analyzer timeout for ${filePath}`))
      }, 120000) // 120 second timeout for analysis
    })

    let result
    try {
      try {
        result = await Promise.race([analyzePromise, analyzeTimeoutPromise])
        clearTimeout(timeoutId2!)
      } catch (error) {
        clearTimeout(timeoutId2!)
        log.warn("analyzer timeout, returning basic parse result", {
          filePath,
          error: error instanceof Error ? error.message : String(error),
        })

        // Return minimal parse result if analysis fails
        return {
          language,
          symbols: [],
          relationships: [],
          imports: [],
          exports: [],
          errors: [
            {
              message: error instanceof Error ? error.message : String(error),
              range: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 1 },
              severity: "error" as const,
            },
          ],
          rawContent: content,
          metadata: {
            complexity: 0,
            // Same convention as the success path above (W1 follow-up): a trailing newline
            // terminates the last line rather than starting an empty one.
            linesOfCode: content.length === 0 ? 0 : content.split("\n").length - (content.endsWith("\n") ? 1 : 0),
            cyclomaticComplexity: 0,
            framework: "unknown",
            architecture: "unknown",
            patterns: [],
            detectedFrameworks: [],
            frameworkPatterns: [],
            architecturalInsights: [],
            architecturalScore: 0,
            codeQuality: "unknown",
            hasTypeInference: false,
            hasFrameworkIntelligence: false,
            analysisVersion: "2.0-basic-fallback",
          },
        }
      }
      const meta = result.metadata || {}

      // POLYGLOT INJECTION
      if (language === "html" || language === "vue" || language === "svelte") {
        const polyglotSymbols = []
        const polyglotRels = []
        const polyglotImports = []
        for (const sym of result.symbols) {
          if (sym.metadata?.embeddedScriptContent || sym.metadata?.embeddedStyleContent) {
            const langName = sym.metadata?.embeddedScriptContent ? "inline.js" : "inline.css"
            const snip = content.substring(sym.range.startIndex, sym.range.endIndex)

            // Strip open and close tags
            let match = null
            if (langName === "inline.js") match = snip.match(/<script[^>]*>([\s\S]*?)<\/script>/i)
            else match = snip.match(/<style[^>]*>([\s\S]*?)<\/style>/i)

            if (match && match[1] && match[1].trim().length > 0) {
              const innerCode = match[1]
              const offsetIndex = sym.range.startIndex + match.index + match[0].indexOf(innerCode)
              const preCode = content.substring(0, offsetIndex)
              const offsetLine = preCode.split("\n").length - 1
              const offsetCol = preCode.length - preCode.lastIndexOf("\n") - 1

              try {
                if (filePath.includes("UltimateSvelteTest.svelte")) {
                  require("fs").writeFileSync("/tmp/svelte_inner_" + langName + ".txt", innerCode)
                }
                const subParse = await ASTEngine.parseFile(filePath + "." + langName, innerCode)

                // Offset and add
                for (const jsSym of subParse.symbols) {
                  jsSym.range.startIndex += offsetIndex
                  jsSym.range.endIndex += offsetIndex
                  jsSym.range.startLine += offsetLine
                  jsSym.range.endLine += offsetLine

                  // Associate with parent HTML element
                  jsSym.ownerName = jsSym.ownerName || sym.name
                  jsSym.metadata = { ...jsSym.metadata, polyglotHost: sym.name, embeddedIn: filePath }

                  polyglotSymbols.push(jsSym)
                }

                for (const jsRel of subParse.relationships) {
                  polyglotRels.push(jsRel)
                }

                for (const jsImp of subParse.imports) {
                  if (jsImp.range) {
                    if (jsImp.range.startIndex !== undefined) jsImp.range.startIndex += offsetIndex
                    if (jsImp.range.endIndex !== undefined) jsImp.range.endIndex += offsetIndex
                    jsImp.range.startLine += offsetLine
                    jsImp.range.endLine += offsetLine
                  }
                  polyglotImports.push(jsImp)
                }
              } catch (e: any) {
                // Polyglot parse error suppressed
              }
            }
          }
        }

        result.symbols.push(...polyglotSymbols)
        result.relationships.push(...polyglotRels)
        result.imports.push(...polyglotImports)
      }

      // STEP 4: Return complete intelligent analysis

      return {
        language,
        symbols: result.symbols || [],
        relationships: result.relationships || [],
        imports: result.imports || [],
        exports: result.exports || [],
        errors: [
      ...(result.errors || []),
      ...treeErrors,
      // PY-19: see the truncation branch above. Declared as an error because a partial parse is
      // exactly what a caller reading `errors` needs to know, and `severity: "warning"` because
      // the analysis that WAS produced is sound — it is incomplete, not wrong. The percentage is
      // in the message on purpose: "1 file was truncated" is not actionable, "75% of this file
      // was never parsed" is.
      ...(truncated
        ? ([
            {
              message:
                `input truncated at the 1 MiB parse limit: ${truncated.parsedSize} of ` +
                `${truncated.originalSize} bytes parsed ` +
                `(${Math.round((100 * truncated.parsedSize) / truncated.originalSize)}%), so ` +
                `symbols, relationships and imports below may be incomplete`,
              range: { startLine: 1, startColumn: 1, endLine: 1, endColumn: 1 },
              severity: `warning`,
            },
          ] as ParseError[])
        : []),
    ],
        // Cross-language BRIDGE FACTS from the same AST. The analyzers' own
        // `bridgeFacts` (when a lane emits them) are additive to the shared
        // AST extractor; both are stored as facts, never as synthetic edges.
        //
        // MARKUP HOSTS (Vue/Svelte SFC, HTML): the outer tree is markup and has no
        // JS/TS grammar, so the pre-parsed `<script>` bodies the engine hands to
        // the analyzers (context.sfcScriptTrees / context.htmlEmbeddedTrees) are
        // ALSO run through the extractor, with their language taken from the block
        // and their line numbers shifted to the host file. Without this a `fetch()`
        // or `router.get()` inside a Vue component produced no bridge fact at all.
        bridgeFacts: (() => {
          const out: any[] = [...((result as any).bridgeFacts ?? [])]
          out.push(...extractBridgeFacts({ language, filePath, content, tree: tree?.rootNode }))
          if (language === "vue" || language === "svelte" || language === "html") {
            const embedded: Array<{ tree: any; lang: string | undefined; line: number | undefined }> = []
            if (language === "vue" || language === "svelte") {
              for (const [i, t] of ((context as any)?.sfcScriptTrees ?? []).entries()) {
                if (t?.rootNode) embedded.push({ tree: t.rootNode, lang: (context as any)?.sfcScriptLangs?.[i], line: (context as any)?.sfcScriptLines?.[i] })
              }
            } else {
              for (const [i, t] of ((context as any)?.htmlEmbeddedTrees ?? []).entries()) {
                if (t?.rootNode) embedded.push({ tree: t.rootNode, lang: (context as any)?.htmlEmbeddedLangs?.[i], line: (context as any)?.htmlEmbeddedStartLines?.[i] })
              }
            }
            for (const block of embedded) {
              const blang = block.lang === "ts" ? "typescript" : block.lang === "tsx" ? "tsx" : block.lang === "js" || block.lang === "jsx" ? "javascript" : ""
              if (blang === "") continue
              const lineOffset = (block.line ?? 1) - 1
              const facts = extractBridgeFacts({ language: blang, filePath, content, tree: block.tree })
              for (const f of facts) {
                // Shift every line the fact carries to the HOST file's numbering.
                const shift = (n: number | undefined): number | undefined => (typeof n === "number" ? n + lineOffset : n)
                out.push({
                  ...f,
                  line: shift(f.line),
                  from: { ...f.from, line: shift(f.from?.line) },
                  to: { ...f.to, line: shift(f.to?.line) },
                })
              }
            }
          }
          return out
        })(),
        rawContent: result.rawContent,
        metadata: {
          // The analyzer's OWN metadata is spread FIRST, so a lane's own keys
          // survive the trip to the production entry. This object used to be a
          // fixed allowlist of thirteen fields, and every key outside that list
          // was silently dropped — which is how the VB lane's `vbGaps` (its
          // disclosed gaps, the thing the lane exists to report) never reached
          // `parseFile`, and how `analysisVersion` read `m10.06-cut` for a lane
          // whose analyzer stamps `m60-vb-1`. A disclosure that is computed and
          // then thrown away is not a disclosure.
          ...meta,
          // PY-19: the same disclosure as the `errors` entry, but STRUCTURED. The message is for
          // a human reading a result; this is for a caller that has to reproduce the parse
          // exactly — the M14 oracle mirrors the engine's byte-for-byte, and it used to do that
          // by copying the 1 MiB constant out of this file. A copied constant drifts silently:
          // move the limit and the oracle keeps cutting at the old value, the two sides parse
          // different byte ranges, and every relationship past the cut reports as a phantom
          // analyzer defect. Reading the limit back from here means there is nothing to drift.
          //
          // Spread CONDITIONALLY. A `truncated: null` on every file in the corpus would be true
          // and useless, and it would put a new key into the FILE-level metadata of every lane's
          // results in order to say nothing. Only a truncated file learns that it was truncated,
          // which also means no other lane's metadata shape changes at all.
          ...(truncated ? { truncated } : {}),
          complexity: meta.complexity || 0,
          // A FILE'S LAST LINE IS NOT ONE PAST ITS LAST NEWLINE (W1 follow-up).
          //
          // `split("\n").length` counts the empty string that a TRAILING newline produces,
          // so a 174-line file answers 175. This line is the one that actually decides
          // `metadata.linesOfCode`, because it is assigned after the analyzer's own metadata
          // is merged — so a markdown analyzer that computed 174 correctly was overwritten
          // here with 175. The convention must match `brain_file.line_count` (W1), which
          // counts `n` newlines for a terminated file and `n + 1` for an unterminated last
          // line; otherwise a symbol's extent can exceed the file it lives in, which is the
          // exact invariant W1 restored.
          linesOfCode: content.length === 0 ? 0 : content.split("\n").length - (content.endsWith("\n") ? 1 : 0),
          // These two publish `undefined` as a PRESENT key when the analyzer did
          // not set them, which is the same defect as the eight scored keys below —
          // found by the corrected `verify-lua-published-claims` check, which
          // compares the pipeline's keys against the analyzer's own and named
          // `architecture` as the one a Lua file receives without producing.
          //
          // `framework` is DELIBERATELY left as a plain assignment, and the reason
          // is a consumer: `script/m60/framework-surface-probe.ts` reports a lane as
          // missing if `"framework" in meta` is false, so omitting the key would turn
          // a language that never set it into a reported defect. That is the one
          // place in the tree where presence is the contract, so presence is kept
          // there and nowhere else. Making these two conditional is safe for the same
          // reason the eight are: nothing tests them for presence (0 call sites).
          ...(meta.cyclomaticComplexity !== undefined && { cyclomaticComplexity: meta.cyclomaticComplexity }),
          framework: meta.framework,
          ...(meta.architecture !== undefined && { architecture: meta.architecture }),
          patterns: meta.patterns || [],
          // NEW: Enhanced intelligence metadata
          detectedFrameworks: meta.detectedFrameworks || [],
          frameworkPatterns: meta.frameworkPatterns || [],
          architecturalInsights: meta.architecturalInsights || [],
          architecturalScore: meta.architecturalScore || 0,
          codeQuality: meta.codeQuality || "unknown",
          // NOT hardcoded `true`. These two are CLAIMS a lane makes about
          // itself, and lanes make them honestly in both directions: the VB
          // analyzer reports `false` for both, because it does no type inference
          // and has no framework intelligence, and the hardcode overwrote that
          // with `true` on the way out — the product asserting a capability the
          // lane has explicitly said it lacks. The `?? true` default keeps every
          // lane that says nothing behaving exactly as it did before, so the only
          // behaviour that changes is a lane that made the claim and was
          // overwritten. (kotlin's spec already records this field as real:
          // "metadata.hasTypeInference stays — declared-type extraction IS real
          // inference input.")
          hasTypeInference: meta.hasTypeInference ?? true,
          hasFrameworkIntelligence: meta.hasFrameworkIntelligence ?? true,
          // M14 (#888): FORWARD the analyzer's own scored metrics, and do it
          // WITHOUT materialising the key for a language that did not produce it.
          //
          // This object is a fresh literal, so anything an analyzer computes and
          // this list omits is computed and DISCARDED — silently, because
          // `FileMetadata` carries an index signature and the extra key
          // typechecks. The html analyzer measured exactly that: it computed
          // accessibility / semantic / performance scores, a `score` breakdown and
          // a `documentMetrics` census, none of which appeared in the parse result
          // (`"accessibilityScore" in metadata === false`).
          //
          // The first version of this fix added the keys as plain assignments:
          //
          //     accessibilityScore: (meta as any).accessibilityScore,
          //
          // and justified it with "each key reads `undefined` for every other
          // language, which is identical to the key being absent — so this is
          // additive by construction, not a change to any other lane's payload."
          //
          // THAT IS FALSE, and it is worth being precise about why, because the
          // comment three lines above it is the evidence:
          //
          //     { x: 1, y: undefined }  ->  "y" in obj === true,  Object.keys === ["x","y"]
          //     { x: 1 }                ->  "y" in obj === false, Object.keys === ["x"]
          //
          // `undefined` is only invisible to `JSON.stringify`, which is the one
          // operation that drops such keys. `"k" in metadata` and `Object.keys()`
          // both see them, and a key's PRESENCE is a claim: a consumer testing
          // `if (metadata.elementCount)` behaves identically, but one testing
          // `"elementCount" in metadata` — the exact form this file used to prove
          // the html lane's key was missing — now reads TRUE for every language on
          // earth. Eight keys were added to all 44 lanes' metadata.
          //
          // Found by the LUA lane's `verify-lua-published-claims`, whose eleventh
          // check asserts the pipeline does not synthesise a metadata block that was
          // never mapped, because that is precisely the class of defect it exists to
          // catch: a value that reaches a consumer shaped like a measurement and is
          // not one. Before this, a Lua file's metadata reported
          // `documentMetrics`, `elementCount`, `accessibilityScore`, `score` and four
          // more — all undefined, all belonging to html and toml.
          //
          // So a key is added only when the analyzer actually produced it. html and
          // toml keep theirs; every other language gets the object it had before
          // #888, which is the "not a change to any other lane's payload" claim
          // this comment originally intended to make.
          ...(meta as any).accessibilityScore !== undefined && { accessibilityScore: (meta as any).accessibilityScore },
          ...(meta as any).semanticScore !== undefined && { semanticScore: (meta as any).semanticScore },
          ...(meta as any).performanceScore !== undefined && { performanceScore: (meta as any).performanceScore },
          ...(meta as any).score !== undefined && { score: (meta as any).score },
          ...(meta as any).documentMetrics !== undefined && { documentMetrics: (meta as any).documentMetrics },
          ...(meta as any).elementCount !== undefined && { elementCount: (meta as any).elementCount },
          ...(meta as any).addressableNodeCount !== undefined && { addressableNodeCount: (meta as any).addressableNodeCount },
          ...(meta as any).maxElementDepth !== undefined && { maxElementDepth: (meta as any).maxElementDepth },
          analysisVersion: meta.analysisVersion || "m10.06-cut",
        },
      }
    } finally {
      // 🚨 CRITICAL MEMORY FIX: Clean up WASM memory tree to prevent OOM
      if (tree && typeof tree.delete === "function") {
        tree.delete()
      }
      if (language === "lua" && transientLuaGrammar) {
        try { if (parser && typeof parser.delete === "function") parser.delete() } catch {}
        try { if (typeof transientLuaGrammar.delete === "function") transientLuaGrammar.delete() } catch {}
      }
    }
  }

  // Get language-specific analyzer
  // @backbencher: lazy imports to break circular dependency: engine ↔ 38 analyzers
  async function getAnalyzer(language: SupportedLanguage): Promise<LanguageAnalyzer> {
    switch (language) {
      case "typescript":
      case "tsx":
        // The analyzer reports the language it was REGISTERED for (2026-12-30): both ids
        // share this one implementation and only the wasm grammar differs, so
        // `result.language` must be the fact about the file, not a constant. Consumers
        // that read it directly (`run-fixtures.ts`, the instruments, cross-language
        // discovery) otherwise see every tsx file as typescript.
        return new (await import("./real-typescript-analyzer")).RealTypeScriptAnalyzer(language)
      case "javascript":
        return new (await import("./real-javascript-analyzer")).RealJavaScriptAnalyzer()
      case "html":
        return new (await import("./real-html-analyzer")).RealHtmlAnalyzer()
      case "css":
      case "sass":
        return new (await import("./real-css-analyzer")).RealCssAnalyzer()
      case "scss":
        return new (await import("./real-scss-analyzer")).RealScssAnalyzer()
      case "json":
        return new (await import("./real-json-analyzer")).RealJsonAnalyzer()
      case "yaml":
        return new (await import("./real-yaml-analyzer")).RealYamlAnalyzer()
      case "perl":
        return new (await import("./real-perl-analyzer")).RealPerlAnalyzer()
      case "c":
        return new (await import("./real-c-analyzer")).RealCAnalyzer()
      case "cpp":
        return new (await import("./real-cpp-analyzer")).RealCppAnalyzer()
      case "rust":
        return new (await import("./real-rust-analyzer")).RealRustAnalyzer()
      case "go":
        return new (await import("./real-go-analyzer")).RealGoAnalyzer()
      case "java":
        return new (await import("./real-java-analyzer")).RealJavaAnalyzer()
      case "kotlin":
        return new (await import("./real-kotlin-analyzer")).RealKotlinAnalyzer()
      case "scala":
        return new (await import("./real-scala-analyzer")).RealScalaAnalyzer()
      case "python":
        return new (await import("./real-python-analyzer")).RealPythonAnalyzer()
      case "ruby":
        return new (await import("./real-ruby-analyzer")).RealRubyAnalyzer()
      case "php":
        return new (await import("./real-php-analyzer")).RealPhpAnalyzer()
      case "lua":
        return new (await import("./real-lua-analyzer")).RealLuaAnalyzer()
      case "elixir":
        return new (await import("./real-elixir-analyzer")).RealElixirAnalyzer()
      case "erlang":
        return new (await import("./real-erlang-analyzer")).RealErlangAnalyzer()
      case "haskell":
        return new (await import("./real-haskell-analyzer")).RealHaskellAnalyzer()
      case "clean":
        return new (await import("./real-clean-analyzer")).RealCleanAnalyzer()
      case "clojure":
        return new (await import("./real-clojure-analyzer")).RealClojureAnalyzer()
      case "swift":
        return new (await import("./real-swift-analyzer")).RealSwiftAnalyzer()
      case "julia":
        return new (await import("./real-julia-analyzer")).RealJuliaAnalyzer()
      case "dart":
        return new (await import("./real-dart-analyzer")).RealDartAnalyzer()
      case "csharp":
        return new (await import("./real-csharp-analyzer")).RealCSharpAnalyzer()
      case "r":
        return new (await import("./real-r-analyzer")).RealRAnalyzer()
      case "sql":
        return new (await import("./real-sql-analyzer")).RealSqlAnalyzer()
      case "bash":
        return new (await import("./real-bash-analyzer")).RealBashAnalyzer()
      case "objective-c":
        return new (await import("./real-objective-c-analyzer")).RealObjectiveCAnalyzer()
      case "groovy":
        return new (await import("./real-groovy-analyzer")).RealGroovyAnalyzer()
      case "vue":
        return new (await import("./real-vue-analyzer")).RealVueAnalyzer()
      case "svelte":
        return new (await import("./real-svelte-analyzer")).RealSvelteAnalyzer()
      case "hcl":
      case "terraform":
        return new (await import("./real-hcl-analyzer")).RealHclAnalyzer()
      case "graphql":
        return new (await import("./real-graphql-analyzer")).RealGraphqlAnalyzer()
      // Protobuf: the vendored, patched tree-sitter-proto (see the name map
      // above and grammars/tree-sitter-proto/README.md).
      case "protobuf":
        return new (await import("./real-protobuf-analyzer")).RealProtobufAnalyzer()
      case "zig":
        return new (await import("./real-zig-analyzer")).RealZigAnalyzer()
      case "nim":
        return new (await import("./real-nim-analyzer")).RealNimAnalyzer()
      case "fsharp":
        return new (await import("./real-fsharp-analyzer")).RealFsharpAnalyzer()
      case "powershell":
        return new (await import("./real-powershell-analyzer")).RealPowershellAnalyzer()
      case "solidity":
        return new (await import("./real-solidity-analyzer")).RealSolidityAnalyzer()
      case "make":
        return new (await import("./real-makefile-analyzer")).RealMakefileAnalyzer()
      case "xml":
        return new (await import("./real-xml-analyzer")).RealXmlAnalyzer()
      case "markdown":
        return new (await import("./real-markdown-analyzer")).RealMarkdownAnalyzer()
      case "vb":
        return new (await import("./real-vb-analyzer")).RealVbAnalyzer()
      case "vba":
        return new (await import("./real-vba-analyzer")).RealVbaAnalyzer()
      case "matlab":
        return new (await import("./real-matlab-analyzer")).RealMatlabAnalyzer()
      case "toml":
        return new (await import("./real-toml-analyzer")).RealTomlAnalyzer()
      default:
        return new GenericAnalyzer()
    }
  }

  // Project-level context passed to analyzers for cross-file resolution
  // (e.g. the override companion index). Optional: per-file-only callers
  // omit it and analyzers keep their deterministic per-file defaults.
  export interface AnalyzeContext {
    /** Owner type name → declared method names, built from previously parsed
     *  files. Used for cross-file override-target resolution. */
    overrideCompanion?: Map<string, Set<string>>
    /**
     * A PROJECT-WIDE DECLARATION INDEX. OPTIONAL and ADDITIVE: an analyzer that does
     * not read this field behaves exactly as it did before it existed, byte for byte.
     * That is the property that makes it safe to add while fifteen sibling analyzers
     * depend on this type.
     *
     * It exists because `overrideCompanion` above has never been populated by any
     * production caller — the repo's own JavaScript external-override fixture says so
     * in its header — and because a per-file analyzer cannot answer two questions a
     * cross-file question can: "is this base an INTERFACE?" and "does any project type
     * declare this member?". On the 389-file Solidity corpus that is 507 inheritance
     * edges whose kind is undecided and 1,564 call targets that a whole-corpus audit
     * shows are declared where the file cannot see them.
     *
     * See `src/ast/project-index.ts` for the shape and for why the scanner is
     * deliberately independent of any analyzer that reads it.
     */
    projectIndex?: import("./project-index").ProjectIndex
    /**
     * Owner type name → (method name → its visibility), parallel to
     * `overrideCompanion`. ADDITIVE and optional: absent means "visibility unknown",
     * which is the pre-M60 behaviour and the reason an `overrides` edge used to be
     * published for a `private` base method.
     *
     * PHP does not inherit private methods — a subclass method of the same name is a
     * DIFFERENT method, not an override — so a name set alone cannot decide an override.
     * A companion that carried names only therefore cannot decide one either, and the
     * edge it produced was wrong. This channel lets a caller supply what the name set
     * omits. Populated by the php differential (`buildPhpOverrideCompanion`, which reads
     * modifiers off the tree) and by `run-fixtures.ts`'s opt-in cross-file path; absent
     * in production, which is recorded as a known limitation rather than papered over.
     */
    overrideCompanionVisibility?: Map<string, Map<string, string>>
    /**
     * THE PROJECT ROOT the file being parsed belongs to. ADDITIVE and optional: absent
     * means "this caller does not know which project this file is in", which is the
     * behaviour of every analyzer before this field existed.
     *
     * It exists because of a defect class the incoming gate named and the yaml lane
     * measured: a FILE-SCOPED symbol published under its filesystem BASENAME collides
     * with every same-named file in the same project. `hostports0.yaml` occurs 156 times
     * in one repo and `Chart.yaml` 243 times, and every member of those documents
     * (`hostports0.spec.containers[0]`) was therefore a name with 156 declarations — so a
     * `contains` edge asserting containment could not be walked in either direction. The
     * gate read 78 such edges for yaml on a 60-file stride; with the document identity
     * scoped by its project-relative directory chain the same stride reads 0 ambiguous,
     * 0 unresolved, and +78 resolved.
     *
     * A file-scoped identity is the ONLY spelling that can be unique here, and uniqueness
     * requires knowing where the file sits in its project. The absolute path cannot be
     * used: it differs per machine, so a name derived from it would differ per machine
     * too. Supplied by `pool-worker.ts` (which receives it in `parse_batch`) and by
     * `run-fixtures.ts`/the differential for the callers that need to measure it.
     */
    projectRoot?: string
    [key: string]: any
  }

  // Base analyzer interface
  export interface LanguageAnalyzer {
    analyze(
      rootNode: Node,
      content: string,
      filePath: string,
      context?: AnalyzeContext,
    ): Omit<ParseResult, "language" | "metadata"> & { metadata?: Partial<FileMetadata> }
  }

  // Cross-language stdlib type recognition — prevents "unknown" classification
  // for common standard library types that appear as plain identifiers in AST.
  const JAVA_STDLIB_TYPES = new Set([
    "String", "Integer", "Boolean", "Long", "Double", "Float", "Byte", "Short",
    "Character", "Object", "Class", "Number", "Void", "BigDecimal", "BigInteger",
    "List", "Map", "Set", "Collection", "ArrayList", "HashMap", "HashSet",
    "Optional", "Stream", "File", "Path", "IOException", "Exception", "RuntimeException",
    "Thread", "Runnable", "Callable", "Future", "CompletableFuture",
    "StringBuilder", "StringBuffer", "Pattern", "Matcher",
  ])
  const PYTHON_STDLIB_TYPES = new Set([
    "str", "int", "float", "bool", "list", "dict", "set", "tuple", "bytes",
    "bytearray", "memoryview", "complex", "frozenset", "range", "slice",
    "type", "object", "Exception", "ValueError", "TypeError", "KeyError",
    "os", "sys", "json", "re", "datetime", "collections", "itertools",
    "functools", "pathlib", "Path", "IO", "TextIO",
  ])
  const JS_BUILTIN_TYPES = new Set([
    "String", "Number", "Boolean", "Array", "Object", "Function", "Symbol",
    "Map", "Set", "WeakMap", "WeakSet", "Promise", "RegExp", "Date", "Error",
    "JSON", "Math", "Intl", "console", "Buffer", "process",
    "BigInt", "ArrayBuffer", "DataView", "Float32Array", "Float64Array",
    "Int8Array", "Int16Array", "Int32Array", "Uint8Array", "Uint16Array", "Uint32Array",
  ])
  const GO_STDLIB_TYPES = new Set([
    "string", "int", "int8", "int16", "int32", "int64",
    "uint", "uint8", "uint16", "uint32", "uint64", "uintptr",
    "float32", "float64", "complex64", "complex128",
    "bool", "byte", "rune", "error",
    "Context", "Reader", "Writer", "Closer", "Seeker",
    "Scanner", "Builder", "File", "ResponseWriter", "Request",
    "http", "os", "io", "fmt", "strings", "strconv", "time",
    "sync", "json", "net", "url", "crypto", "encoding",
  ])
  const RUST_STDLIB_TYPES = new Set([
    "String", "str", "Vec", "Option", "Result", "Box", "Rc", "Arc",
    "HashMap", "HashSet", "BTreeMap", "BTreeSet", "LinkedList", "VecDeque",
    "i8", "i16", "i32", "i64", "i128", "isize",
    "u8", "u16", "u32", "u64", "u128", "usize",
    "f32", "f64", "bool", "char", "Path", "PathBuf",
    "File", "Error", "Iterator", "Clone", "Copy", "Debug", "Display",
    "std", "core", "alloc", "collections",
  ])
  const SWIFT_STDLIB_TYPES = new Set([
    "String", "Int", "Double", "Float", "Bool", "Character",
    "Array", "Dictionary", "Set", "Optional", "Result",
    "Data", "URL", "Date", "UUID", "Error",
    "AnyObject", "AnyClass", "UIView", "UIViewController",
  ])
  // Combine all stdlib sets for GenericAnalyzer upgrade
  const ALL_STDLIB_TYPES = new Set([
    ...JAVA_STDLIB_TYPES, ...PYTHON_STDLIB_TYPES, ...JS_BUILTIN_TYPES,
    ...GO_STDLIB_TYPES, ...RUST_STDLIB_TYPES, ...SWIFT_STDLIB_TYPES,
  ])

  // Generic analyzer for unsupported languages (basic symbol extraction)
  class GenericAnalyzer implements LanguageAnalyzer {
    analyze(rootNode: Node, content: string, filePath: string, _context?: AnalyzeContext) {
      const symbols: UniversalSymbol[] = []
      const relationships: UniversalRelationship[] = []
      const imports: ImportInfo[] = []
      const exports: ExportInfo[] = []
      const errors: ParseError[] = []

      // Basic traversal to extract any named nodes
      this.traverseNode(rootNode, symbols, content)

      return {
        symbols,
        relationships,
        imports,
        exports,
        errors,
        metadata: {
          complexity: this.calculateComplexity(rootNode),
          patterns: [],
        },
      }
    }

    private traverseNode(rootNode: Node, symbols: UniversalSymbol[], content: string) {
      // Iterative DFS to prevent recursion depth issues and OOMs
      const walkStack: Node[] = [rootNode]

      while (walkStack.length > 0) {
        const node = walkStack.pop()!

        // Basic symbol extraction
        if (node.isNamed) {
          // Avoid node.text on huge nodes unless it's a leaf or small
          const isReasonablySmall = node.endIndex - node.startIndex < 100
          if (isReasonablySmall) {
            const text = node.text
            if (text) {
              let kind = this.mapNodeTypeToSymbolKind(node.type)
              // Upgrade stdlib types (Boolean, Integer, File, etc.) from Variable→Class
              const upgraded = this.upgradeStdlibKind(text, kind)
              if (upgraded) kind = upgraded
              symbols.push({
                name: text,
                kind,
                range: {
                  startLine: node.startPosition.row + 1,
                  startColumn: node.startPosition.column + 1,
                  endLine: node.endPosition.row + 1,
                  endColumn: node.endPosition.column + 1,
                  startIndex: node.startIndex,
                  endIndex: node.endIndex,
                },
                metadata: {
                  nodeType: node.type,
                  raw: true,
                },
              })
            }
          }
        }

        const childCount = node.namedChildCount
        for (let i = childCount - 1; i >= 0; i--) {
          const child = node.namedChild(i)
          if (child) {
            walkStack.push(child)
          }
        }
      }
    }

    private mapNodeTypeToSymbolKind(nodeType: string): SymbolKind {
      // Tree-sitter node type → SymbolKind classification.
      // Must handle all common tree-sitter node type naming conventions
      // across 36 languages. Missing cases default to Variable, producing
      // 160K+ "unknown" symbols in the DB.
      if (nodeType.includes("function")) return SymbolKind.Function
      if (nodeType.includes("method")) return SymbolKind.Method
      if (nodeType.includes("class")) return SymbolKind.Class
      if (nodeType.includes("interface")) return SymbolKind.Interface
      if (nodeType.includes("enum")) return SymbolKind.Enum
      if (nodeType.includes("struct")) return SymbolKind.Struct
      if (nodeType.includes("trait")) return SymbolKind.Trait
      if (nodeType.includes("impl")) return SymbolKind.Impl
    if (nodeType.includes("mixin")) return SymbolKind.Mixin
    if (nodeType.includes("extension")) return SymbolKind.Extension
      if (nodeType.includes("namespace") || nodeType.includes("module")) return SymbolKind.Namespace
      if (nodeType.includes("constructor")) return SymbolKind.Constructor
      if (nodeType.includes("property") || nodeType.includes("field")) return SymbolKind.Property
      if (nodeType.includes("variable") || nodeType.includes("identifier") || nodeType.includes("parameter")) return SymbolKind.Variable
      if (nodeType.includes("constant")) return SymbolKind.Constant
      if (nodeType.includes("import")) return SymbolKind.Import
      if (nodeType.includes("export")) return SymbolKind.Export
      if (nodeType.includes("type_alias") || nodeType.includes("type_annotation")) return SymbolKind.Type
      return SymbolKind.Variable // Default fallback
    }

    // Recognizes common stdlib type names across all 40 languages.
    // Tree-sitter sees these as plain identifiers (not class_declarations),
    // so the GenericAnalyzer defaults them to Variable. This upgrades them.
    // The import-only filter in parallel-indexer catches the rest at storage level.
    private upgradeStdlibKind(name: string, currentKind: SymbolKind): SymbolKind | null {
      if (currentKind !== SymbolKind.Variable && currentKind !== ("unknown" as any)) return null
      if (ALL_STDLIB_TYPES.has(name)) return SymbolKind.Class
      // Capitalized names are likely class/type references in most languages
      if (name.length > 1 && name[0] === name[0].toUpperCase() && name[0] !== name[0].toLowerCase()) {
        return SymbolKind.Class
      }
      return null
    }

    private calculateComplexity(rootNode: Node): number {
      let complexity = 1
      const walkStack: Node[] = [rootNode]

      while (walkStack.length > 0) {
        const node = walkStack.pop()!
        complexity++

        const childCount = node.namedChildCount
        for (let i = childCount - 1; i >= 0; i--) {
          const child = node.namedChild(i)
          if (child) {
            walkStack.push(child)
          }
        }
      }
      return Math.min(complexity, 100)
    }
  }

  // Helper for tools to find symbols perfectly from the database
  export async function findSymbol(projectId: string, symbolName: string, filePath?: string, lineStart?: number) {
    const { BrainDatabase } = await import("../brain/database")
    // findSymbol is a LOOKUP: it must not run the open-path migrations or move
    // the WAL. The read-only handle shares the byte-read-only open and refuses
    // loudly when there is no index instead of creating an empty one.
    const db = await BrainDatabase.getReadOnlyInstance(projectId as any)
    const { BrainSymbolTable, BrainFileTable } = await import("../brain/brain.sql")
    const { eq, and, like, or } = await import("drizzle-orm")

    const conditions = [eq(BrainSymbolTable.project_id, projectId as any), eq(BrainSymbolTable.name, symbolName)]

    if (filePath) {
      const fp = filePath.replace(/\\/g, "/").replace(/^\.\//, "")
      if (fp.includes("/")) {
        // A directory-bearing path identifies one file. Suffix matching
        // would also find archive/src/foo.ts for src/foo.ts.
        conditions.push(or(eq(BrainFileTable.path, fp), eq(BrainFileTable.relative_path, fp))!)
      } else {
        conditions.push(like(BrainFileTable.path, `%/${fp}`))
      }
    }

    // The row shape the SELECTs below produce, declared from the schema rather
    // than inferred: drizzle's `.all()` hands back a loose type here, and the
    // filters downstream had no contextual type as a result — which is where both
    // implicit-any errors in this function were reported. Nullability is taken
    // from brain.sql.ts: `id`/`name`/`symbol_type`/`file_id`(path) are NOT NULL;
    // `line_start`, `byte_start`, `byte_end` (brain_symbol) and `language`
    // (brain_file) are nullable columns, so they are `| null` here.
    //
    // Stating it is what makes the byte-offset repair below honest: it assigns
    // `r.byteStart = offset`, and that assignment is only correct if the column
    // really is nullable-but-writable, rather than looking correct because the
    // value happened to be `any`.
    type SymbolRow = {
      id: string
      /** The project-scoped file identity `<projectId>:<relativePath>` — the
       *  same key every other read surface (bb_search content/file modes,
       *  bb_doc citations) reports. R1: this used to be the filesystem path,
       *  which leaked a machine path into a field other surfaces treat as a
       *  portable id. */
      fileId: string
      /** The filesystem path. Anything that must READ or EDIT the file (the
       *  byte-offset repair below, an edit-engine caller) uses THIS — `fileId`
       *  and `relativePath` do not resolve on disk. */
      absolutePath: string
      name: string
      symbolType: string
      lineStart: number | null
      byteStart: number | null
      byteEnd: number | null
      language: string | null
      /** The project-relative path. Noise rules are relative-path rules; the
       *  absolute path must not be used for them (see the filter below). */
      relativePath: string
    }

    const selectedRows = await db
      .select({
        id: BrainSymbolTable.id,
        absolutePath: BrainFileTable.path,
        name: BrainSymbolTable.name,
        symbolType: BrainSymbolTable.symbol_type,
        lineStart: BrainSymbolTable.line_start,
        byteStart: BrainSymbolTable.byte_start,
        byteEnd: BrainSymbolTable.byte_end,
        // The file row is already joined in, so the language is free here. It was
        // absent, so `bb search --mode symbol` rendered `alpha0 [function]
        // (m0.ts:1)` with no language while the DEFAULT mode printed
        // `(typescript, m0.ts:1)` — the two modes disagreed about the same symbol.
        language: BrainFileTable.language,
        relativePath: BrainFileTable.relative_path,
      })
      .from(BrainSymbolTable)
      .innerJoin(BrainFileTable, eq(BrainSymbolTable.file_id, BrainFileTable.id))
      .where(and(...conditions))
      .all()
    // R1: the wire identity is derived explicitly from the project id and the
    // relative path, not aliased from `brain_file.path`. Keeping `absolutePath`
    // in the row is what lets the repair and edit callers still open the file.
    const results: SymbolRow[] = selectedRows.map((row: any) => ({
      ...row,
      fileId: `${String(projectId)}:${String(row.relativePath)}`,
    }))


    // Auto-fill missing byte offsets from file content
    for (const r of results) {
      if ((r.byteStart == null || r.byteEnd == null || r.byteEnd <= r.byteStart) && r.absolutePath && r.lineStart != null) {
        try {
          const fs = require("fs")
          // Decoded the same way the indexer decodes, or the offsets computed here
          // are offsets into a DIFFERENT string than the one that was parsed — a
          // UTF-16 file's offsets would be measured against NUL-interleaved text
          // while the tree was built from the transcoded text, and every symbol in
          // the file would be misplaced. See src/util/source-text.ts.
          const content = decodeSourceText(fs.readFileSync(r.absolutePath)).text
          const lines = content.split("\n")
          let offset = 0
          for (let i = 0; i < Math.min(r.lineStart, lines.length); i++) {
            offset += lines[i].length + 1 // +1 for newline
          }
          r.byteStart = offset
          // End offset: start of next line, or end of content.
          //
          // `lineEnd` is NOT in the SELECT above, so this read is always
          // `undefined` and the `else` always runs. Left as-is on purpose: the
          // cast is pre-existing, the branch is unreachable either way, and
          // deleting it would decide an intent question (should the end offset
          // honour line_end?) that is not this task's to answer. What it is NOT
          // allowed to keep doing is pretending to be data — hence the note.
          //
          // The two `r.lineStart!` that used to be here are gone: the enclosing
          // `r.lineStart != null` guard already narrows it, so they were
          // assertions about something the type system had already proven.
          const lineEnd = (r as { lineEnd?: number | null }).lineEnd ?? null
          if (lineEnd != null && lineEnd >= r.lineStart) {
            let endOffset = offset
            for (let i = r.lineStart; i < Math.min(lineEnd + 1, lines.length); i++) {
              endOffset += lines[i].length + 1
            }
            r.byteEnd = endOffset
          } else {
            // Default to end of the start line
            r.byteEnd = offset + (lines[Math.min(r.lineStart, lines.length - 1)]?.length || 0)
          }
    } catch (e) {
      // This is `findSymbol`'s byte-offset repair. It used to log
      // "resolveWasm: temp file fallback failed" — a message belonging to a
      // different function — which is how a missing import stayed invisible: the
      // only trace of the ReferenceError was a debug line about WASM assets.
      log.debug("findSymbol: byte-offset repair failed", { error: (e as Error)?.message })
    }
      }
    }
    let matches = results

    // Consistency with search: symbols in hard-noise files (JSON configs,
    // minified/d.ts/map assets) are excluded from every read surface.
    //
    // The rule is a RELATIVE-path rule (`fixtures`, `gen`, `build`, `dist`,
    // `vendor`, `snapshots`, … are directory segments of the project), so it is
    // applied to `relative_path`. It used to be applied to `fileId`, which is the
    // file PATH — so a project checked out under `test/fixtures/…`, a `build/`
    // workspace or a `dist/` checkout matched a noise segment in its own absolute
    // prefix and this mode returned `matches: []` for every symbol it asked
    // about, while `mode:"symbols"` found the same symbol.
    const { isHardNoisePath } = await import("./analysis-exclusions")
    matches = matches.filter((m: SymbolRow) => !isHardNoisePath(m.relativePath))

    // If multiple matches at the exact same file, prefer class/interface over constructor/function
    if (matches.length > 1 && filePath) {
      const classSymbols = matches.filter(m => m.symbolType === "class" || m.symbolType === "interface")
      if (classSymbols.length === 1) {
        matches = classSymbols
      }
    }

    if (lineStart !== undefined) {
      matches = matches.filter((m) => m.lineStart === lineStart)
    }

    return { matches }
  }

  export function isLanguageSupported(language: string): boolean {
    return language in SUPPORTED_LANGUAGES
  }
}

export const parseFile = ASTEngine.parseFile
export const getParser = ASTEngine.getParser
/** Synchronous companion to `getParser`: the parser already in the cache, or undefined. */
export const getCachedParser = ASTEngine.getCachedParser
export const primeCachedParser = ASTEngine.primeCachedParser

/**
 * FLOW-ANNOTATED `.js` — RETRY WITH THE TYPESCRIPT GRAMMAR (then TSX).
 *
 * A `.js` file carrying `// @flow` (or `/* @flow *\/`) is NOT ECMAScript: it is Flow, a typed
 * superset. `tree-sitter-javascript` therefore produces an ERROR tree for it, and the analyzer reads
 * only the fragments error recovery leaves intact.
 *
 * MEASURED on React (`facebook/react` @ 6ff2574, authored `.js` only, build output and test fixtures
 * excluded): the JS grammar rejected **782 of 1,450** files — 53.9% of the project's source — and
 * **753 of those 782 (96%) carry a Flow pragma in the first 400 characters**. The TypeScript grammar
 * parses **426** of them CLEAN, and a TSX retry cleans **141 more**: a Flow `.js` file in a React
 * codebase usually also contains JSX, and the plain TS grammar has no JSX, so a file can fail TS for a
 * reason TSX answers.
 *
 * Why the TypeScript grammar is legitimate: `tree-sitter-typescript` EXTENDS the JavaScript grammar,
 * so the node types this family's analyzers switch on are the SAME names (verified on a Flow file —
 * both grammars produce `comment, import_statement` ×8, `export_statement` at top level).
 * TS-only nodes are types an analyzer's switch does not list, and an unlisted type is ignored rather
 * than misread. The JS analyzer gained explicit cases for the ones that DO carry meaning
 * (`public_field_definition`, `interface_declaration`, `type_alias_declaration`, `implements_clause`).
 *
 * FOUR GATES, each of which exists to stop this being a general-purpose language switch:
 *   1. the file is `javascript` (never `.ts`/`.tsx` — those already use the TS grammar);
 *   2. the primary parse FAILED — a clean parse is never second-guessed;
 *   3. the source DECLARES FLOW in its head, OR carries Flow syntax with NO pragma at all — see
 *      "THE PRAGMA IS NOT ALWAYS THERE" below;
 *   4. the fallback tree must parse CLEAN — a failure is never traded for a different failure.
 *
 * THE PRAGMA IS NOT ALWAYS THERE (measured 2026-11-25, `validation/m14/verification/
 * JAVASCRIPT-REMAINING-WORK.md`). Gate 3 originally required `@flow` in the head, which is what the
 * 96% measurement above justified — but it silently gave up on the 4% and, more importantly, on a
 * whole class the original measurement could not see: a `.js` file whose types are written WITHOUT
 * any pragma. Measured on React: **71 files fail the JS grammar, carry no `@flow`, and yet 22 of them
 * parse CLEAN under the TypeScript grammar (29 more under TSX)**. The trigger is not exotic — it is a
 * plain parameter annotation, `eventType: string,` inside `function dispatchEvent(node, eventType:
 * string)`, which is exactly what breaks `packages/internal-test-utils/ReactInternalTestUtils.js`.
 * A file like that is not "an ordinary broken `.js`"; it is Flow without its declaration.
 *
 * WHY THIS IS STILL NOT A GENERAL-PURPOSE LANGUAGE SWITCH, even with gate 3 relaxed: the fallback
 * tree must parse **CLEAN** (gate 4). An ordinary broken file — unbalanced braces, a truncated
 * paste — fails the TypeScript grammar too, so it keeps its error-recovery tree exactly as before.
 * The only files that change owner are ones the JS grammar cannot read and the TypeScript grammar
 * can, which is a typed-superset file by definition. Measured on the two corpora the differential
 * pins: **zero rows changed** (hashes `1aa48514c0dab17a` / `494e1b94766e8ade`, byte-identical).
 *
 * `BB_JS_FLOW_FALLBACK=0` disables the whole fallback; `BB_JS_PRAGMALESS_FALLBACK=0` disables ONLY
 * the pragma-less half, so the two populations stay separately measurable. Both are MEASUREMENT
 * CONTROLS, not feature flags: a fallback that cannot be turned off cannot be A/B measured, and
 * production never sets either.
 */
export async function maybeFlowFallback(language: string, content: string, tree: Tree): Promise<Tree> {
  if (language !== "javascript") return tree
  if (!tree?.rootNode?.hasError) return tree
  if (process.env.BB_JS_FLOW_FALLBACK === "0") return tree
  const head = content.length > 400 ? content.slice(0, 400) : content
  const declaresFlow = head.includes("@flow") || head.includes("@noflow")
  if (!declaresFlow && process.env.BB_JS_PRAGMALESS_FALLBACK === "0") return tree
  for (const fallbackLanguage of ["typescript", "tsx"] as const) {
    try {
      const fbParser = await getParser(fallbackLanguage)
      const fbTree = fbParser.parse(content)
      if (fbTree && !fbTree.rootNode?.hasError) return fbTree
      try { fbTree?.delete?.() } catch {}
    } catch {
      // a missing grammar must not cost the file its original tree
    }
  }
  return tree
}
