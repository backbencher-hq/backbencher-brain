import { notLike, sql, type SQL } from "drizzle-orm"
import { BrainFileTable, BrainSymbolTable } from "../brain/brain.sql"
import { isTestFileCandidate } from "./test-classification"

// Directory segments that hold generated reference output or third-party code.
// Files under these paths must never surface in analysis results.
const NOISE_DIR_SEGMENTS = new Set([
  "baselines",
  "snapshots",
  "__snapshots__",
  "__generated__",
  "generated",
  "gen",
  "fixtures",
  "node_modules",
  "vendor",
  "dist",
  "build",
  "coverage",
  "__pycache__",
])

// M57.T5: the test-dir segment set and the name-shape rules now live in
// test-classification.ts (ONE definition). TEST_DIR_SEGMENTS is kept only for
// the exclusion-SQL builders below, which need the raw segment list.
const TEST_DIR_SEGMENTS = new Set(["test", "tests", "__tests__", "spec", "specs", "e2e"])

const NOISE_FILE_PATTERNS = [
  /\.d\.[a-z]+$/,
  /\.(min|-min)\.[a-z]+$/,
  /\.(bundle|chunk)\.[a-z]+$/,
  /\.map$/,
  /\.(generated|gen)\.[a-z]+$/i,
  /\.g\.(cs|ts|js|fs)$/i,
  // NOTE: .json is deliberately absent — the JSON analyzer is a verified
  // contract (M12.34, P/R 1.000) whose module/class/property symbols must
  // reach the read surface. Genuinely noisy JSON (package-lock.json,
  // openapi.json, schema.json, *.min.json, Az.*.json, ...) is already
  // excluded at INDEX time by ParallelIndexerConfig.skipPatterns.
]

// Suffix patterns for LIKE-based SQL filtering (mirrors NOISE_FILE_PATTERNS).
const EXCLUDED_FILE_LIKES = [
  "%.d.ts",
  "%.d.mts",
  "%.d.cts",
  "%.min.%",
  "%-min.%",
  "%.bundle.%",
  "%.chunk.%",
  "%.generated.%",
  "%.map",
]

function allExcludedSegments(): string[] {
  return Array.from(new Set([...NOISE_DIR_SEGMENTS, ...TEST_DIR_SEGMENTS]))
}

/** Kept for the SQL LIKE builders; the predicate itself is test-classification.isTestFileCandidate. */
function isTestFileName(base: string): boolean {
  const lower = base.toLowerCase()
  if (lower.includes(".test.") || lower.includes(".spec.")) return true
  if (lower.startsWith("test_") || lower.startsWith("spec_")) return true
  if (/(_test|_spec)\.[a-z]+$/.test(lower)) return true
  const dot = lower.lastIndexOf(".")
  const stem = dot > 0 ? base.slice(0, dot) : base
  return /Tests?$/.test(stem)
}

// Build output, vendored code and minified bundles. Defined once (the cross-language
// and dependency paths both need it, and three copies would drift).
export { isMinifiedOrVendorAsset } from "../lsp/cross_language_hover"

export function isHardNoisePath(relativePath: string): boolean {
  const lower = relativePath.toLowerCase()
  if (NOISE_FILE_PATTERNS.some((pattern) => pattern.test(lower))) return true
  return lower.split("/").some((segment) => NOISE_DIR_SEGMENTS.has(segment))
}

export function isTestPath(relativePath: string): boolean {
  // M57.T5 (#793): delegate to the ONE canonical predicate. The path-shape
  // rules are identical; the file-type gate inside the predicate treats a
  // missing language as "unknown, decide by extension" — for extension-based
  // callers this is exactly the old behavior PLUS the gate, so *.json under a
  // /spec/ dir is no longer "test" here either (it was excluded downstream by
  // isHardNoisePath orderings before; now the predicate says so directly).
  return isTestFileCandidate(relativePath)
}

/**
 * Languages whose indexed "symbols" are structural keys, not executable
 * declarations.
 *
 * A YAML mapping key, a Markdown heading, a JSON property and a CSS selector
 * have no callers and never will, so offering them to any dead-code or
 * complexity rule is not a finding, it is noise — and because rule output is
 * confidence-ordered, that noise is what fills the page. Measured on a
 * 45,018-symbol repository: 1,188 of 5,190 orphan symbol candidates (23%) were
 * in these files, and the top-ranked `god-class` finding was a JSON file's
 * keys.
 *
 * These files are NOT excluded from the index, from search, or from
 * orphaned_file detection. Only their individual symbols stop being
 * code-rule candidates. Derived from the 24 distinct `brain_file.language`
 * values present across a 9-repository, 9-language corpus.
 *
 * ONE definition on purpose. The orphan engine and the anti-pattern rules both
 * need this, and a second, weaker copy of a path/language rule is precisely
 * how the qualified references and the import-stem collisions went missing in
 * the first place — see intelligence/patterns/orphans.ts.
 */
export const NON_CODE_LANGUAGES = new Set([
  "markdown", "yaml", "toml", "json", "xml", "css", "scss", "less",
  "html", "htm", "vue", "svelte",
  "ini", "cfg", "conf", "properties", "env", "csv", "tsv", "text", "plaintext",
  "rst", "tex", "bib", "org", "adoc", "asciidoc",
])

/** True when a file's language produces structural keys rather than executable
 *  declarations. A null/unknown language is NOT treated as non-code: an
 *  unrecognised language is still code, and guessing it away would hide real
 *  findings in languages this list has not been updated for. */
export function isNonCodeLanguage(language: string | null | undefined): boolean {
  return NON_CODE_LANGUAGES.has((language ?? "").toLowerCase())
}

/** SQL fragment for a WHERE clause over a brain_file alias. Excludes the
 *  non-code languages above, case-insensitively, with a bound parameter per
 *  language so the list stays data rather than string-built SQL. */
export function nonCodeLanguageSQL(fileAlias: string): { sql: string; params: string[] } {
  const params = [...NON_CODE_LANGUAGES]
  const placeholders = params.map(() => "?").join(",")
  return { sql: `LOWER(COALESCE(${fileAlias}.language, '')) NOT IN (${placeholders})`, params }
}

export function isAnalysisExcluded(relativePath: string): boolean {
  return isHardNoisePath(relativePath) || isTestPath(relativePath)
}

export function isNoiseSymbolName(name: string): boolean {
  if (!name) return true
  if (name.length > 500) return true
  // Synthesized placeholder symbols.
  if (/^(anonymous|anon|unnamed)[_-]/i.test(name)) return true
  if (/^(block|lambda)[_-]\d+/i.test(name)) return true
  if (/^object_\d+$/.test(name)) return true
  // Language keywords indexed as symbols by imperfect parsers.
  //
  // JSD44: `self` is NOT one of them, and this regex was a fourth copy of a list
  // src/ast/symbol-name-rules.ts now owns. Measured: `export function self(fn)` at
  // packages/svelte/src/internal/client/dom/legacy/event-modifiers.js:27 passed the
  // analyzer and `keepSymbol`, and was dropped HERE — it appeared in no symbol row
  // project-wide, so a consumer importing `self` could never resolve. The same
  // removal was already measured for `self` on six lanes (R 12 symbols over 9 files,
  // lua 236 declarations, sql 3 of 18,325, graphql `Query.me`, hcl H10, solidity's
  // store-vs-analyzer divergence); this file was the replica that kept dropping it.
  //
  // The names left in this regex are the UNMEASURED remainder, kept deliberately:
  // `this`/`super` are refused by the universal set for the same reasons, and
  // `global`/`window`/`arguments`/`undefined`/`null` have no lane measurement either
  // way — they are JS literals and JS globals, and legal identifiers in languages
  // this project parses, so a lane that measures one is free to remove it the same
  // way, with its count.
  if (/^(this|global|window|super|arguments|undefined|null)$/.test(name)) return true
  // Absolute file paths indexed as symbol names (indexer artifact).
  if (name.startsWith("/") && name.includes("/")) return true
  // NOTE: soft rules (quoted names, parenthesized names, numeric prefixes,
  // embedded whitespace, pure punctuation) AND dotted-chain names are
  // deliberately absent — they are VERIFIED symbol contracts (CSS selectors
  // like tr[data-order="1001"], F# active patterns (|Even|Odd|), Markdown
  // headings like "1.0.0 - 2026-01-01", YAML merge keys <<, and dotted
  // identifiers like Clojure namespaces com.example.clojure.service and HCL
  // resources aws_security_group.web) that the store layer now persists
  // intentionally. Property-access noise is already excluded at store time.
  return false
}

/**
 * Store-time artifact check for VERIFIED ANALYZER output: unambiguous garbage
 * that can never be a legitimate symbol. Deliberately narrow — quoted names
 * (CSS attribute selectors), parenthesized names (F# active patterns),
 * numeric prefixes and whitespace (Markdown version/heading symbols) and
 * punctuation-only names (YAML merge keys) are all VERIFIED symbol contracts
 * (P/R 1.000 against hand-audited ground truth) and must reach the index.
 * Dotted chains are NOT dropped here either — Dart named constructors
 * (Type.fromJson) are legitimate and must reach the index.
 */
/**
 * NAMES THAT ARE KEYWORDS IN SOME LANGUAGES AND ORDINARY IDENTIFIERS IN OTHERS.
 *
 * `arguments` is an implicit binding in JavaScript only. In Kotlin it is an ordinary identifier —
 * `abstract fun arguments()` in Exposed's Statement hierarchy, `override fun arguments()` 15 times
 * in the corpus — and the exclusion list dropped EVERY declaration of it at store time. Measured:
 * `brain_symbol` held 0 symbols named `arguments` in kotlin, java, c, rust, swift and typescript
 * stores, while the Kotlin corpus declares 27 of them. The cost was 17 `overrides` rows that a real
 * ancestor chain could not bind, plus 50 further unresolved Kotlin rows.
 *
 * The list is language-scoped rather than deleted, because on a JavaScript corpus `arguments` really
 * is an implicit binding and dropping it is correct there.
 */
const KEYWORD_NAMES_BY_LANGUAGE: Record<string, ReadonlySet<string>> = {
  javascript: new Set(["this", "global", "window", "super", "arguments", "undefined", "null"]),
  jsx: new Set(["this", "global", "window", "super", "arguments", "undefined", "null"]),
  typescript: new Set(["this", "global", "window", "super", "arguments", "undefined", "null"]),
  tsx: new Set(["this", "global", "window", "super", "arguments", "undefined", "null"]),
}

/** Languages where one of these spellings is still never a declared identifier. */
const UNIVERSAL_KEYWORD_NAMES = new Set(["this", "super", "undefined", "null"])

function isKeywordNameInLanguage(name: string, language: string | null | undefined): boolean {
  if (UNIVERSAL_KEYWORD_NAMES.has(name)) return true
  const lang = String(language ?? "").toLowerCase()
  const set = KEYWORD_NAMES_BY_LANGUAGE[lang]
  return set ? set.has(name) : false
}

export function isIndexArtifactName(name: string, language?: string | null): boolean {
  if (!name) return true
  if (name.length > 500) return true
  if (/^(anonymous|anon|unnamed)[_-]/i.test(name)) return true
  if (/^(block|lambda)[_-]\d+/i.test(name)) return true
  if (/^object_\d+$/.test(name)) return true
  // Keyword names are language-scoped. `arguments` is a JavaScript implicit binding and an ordinary
  // Kotlin/Java/C/Rust declaration; the blanket list dropped real declarations and cost 17 bindable
  // overrides rows plus 50 other Kotlin rows. See KEYWORD_NAMES_BY_LANGUAGE.
  if (language !== undefined && isKeywordNameInLanguage(name, language)) return true
  if (language === undefined && /^(this|global|window|super|arguments|undefined|null)$/.test(name)) return true
  // Absolute file paths indexed as symbol names.
  if (name.startsWith("/") && name.includes("/")) return true
  return false
}

/**
 * Full store-time artifact check for FALLBACK results (regex-extracted or
 * large-file structural extraction): the narrow hard set PLUS the soft rules
 * that are legitimate in verified analyzer output but pure garbage in regex
 * extraction — quoted string leaks, parenthesized placeholders, numeric
 * literals, embedded whitespace, and pure punctuation.
 */
export function isIndexArtifactNameStrict(name: string, language?: string | null): boolean {
  if (isIndexArtifactName(name, language)) return true
  if (name.includes('"') || name.includes("'")) return true
  if (name.startsWith("(")) return true
  // Numeric garbage parsed from fixtures (-1.0, 0.000…, 1.., .1, 1.2e-20).
  if (/^[+-]?[.\d]/.test(name)) return true
  // Embedded whitespace is a parse artifact; C++ operator names are the exception.
  if (name.includes(" ") && !name.startsWith("operator")) return true
  // Pure punctuation garbage.
  return !/[\p{L}]/u.test(name)
}

// Drizzle conditions for queries that join brain_file as BrainFileTable.
// Covers stale rows indexed before exclusion rules existed, so path checks
// are required even when is_test_file is correct.
export function analysisScopeConditions(): SQL[] {
  return [
    sql`COALESCE(${BrainFileTable.is_test_file}, 0) = 0`,
    ...allExcludedSegments().flatMap((segment) => [
      notLike(BrainFileTable.relative_path, `${segment}/%`),
      notLike(BrainFileTable.relative_path, `%/${segment}/%`),
    ]),
    ...EXCLUDED_FILE_LIKES.map((pattern) => notLike(BrainFileTable.relative_path, pattern)),
  ]
}

// Raw SQL variant for prepared statements that join brain_file under custom aliases.
export function analysisPathScopeSQL(...fileAliases: string[]): string {
  const clauses: string[] = []
  for (const alias of fileAliases) {
    clauses.push(`COALESCE(${alias}.is_test_file, 0) = 0`)
    for (const segment of allExcludedSegments()) {
      clauses.push(`${alias}.relative_path NOT LIKE '${segment}/%'`)
      clauses.push(`${alias}.relative_path NOT LIKE '%/${segment}/%'`)
    }
    for (const pattern of EXCLUDED_FILE_LIKES) {
      clauses.push(`${alias}.relative_path NOT LIKE '${pattern}'`)
    }
  }
  return clauses.join(" AND ")
}

// Symbol-name noise mirrors isIndexArtifactName for SQL-side filtering.
// Soft patterns (quoted names, parenthesized names like F# active patterns,
// numeric prefixes) are intentionally absent: they are VERIFIED symbol
// contracts (CSS attribute selectors, (|Even|Odd|), version headings) that
// the store layer now persists intentionally.
const NOISE_NAME_LIKES = ["anonymous%", "anon_%", "unnamed_%", "block_%", "lambda_%", "/%"]

const NOISE_NAME_GLOBS = ["object_[0-9]*"]
// SQL-side mirror of the regex above, and the same JSD44 removal applies: `self`
// left this list with the symbol filter, or the store would hide the very rows the
// filter now admits from every analysis query that builds on this condition.
// Only the UNIVERSAL four are unconditional here. `arguments` is a JavaScript implicit binding and
// an ordinary Kotlin/Java/C/Rust declaration; keeping it in the blanket list would hide from every
// analysis query the rows the store filter now admits, which is the exact mismatch the JSD44 note on
// `self` above warns about. It is excluded per-language below instead.
const NOISE_KEYWORD_NAMES = ["this", "super", "undefined", "null"]
const JS_ONLY_KEYWORD_NAMES = ["global", "window", "arguments"]
const JS_LANGUAGE_TAGS = ["javascript", "jsx", "typescript", "tsx"]

export function analysisSymbolNameConditions(): SQL[] {
  return [
    ...NOISE_NAME_LIKES.map((pattern) => notLike(BrainSymbolTable.name, pattern)),
    ...NOISE_NAME_GLOBS.map((pattern) => sql`${BrainSymbolTable.name} NOT GLOB ${pattern}`),
    sql`${BrainSymbolTable.name} NOT IN (${sql.join(NOISE_KEYWORD_NAMES.map((k) => sql`${k}`), sql`, `)})`,
    // `global` / `window` / `arguments` are implicit bindings ONLY in the JS family; on any other
    // language they are ordinary identifiers and dropping them loses real declarations.
    sql`(${BrainSymbolTable.name} NOT IN (${sql.join(JS_ONLY_KEYWORD_NAMES.map((k) => sql`${k}`), sql`, `)})
         OR EXISTS (SELECT 1 FROM brain_file _bf
                     WHERE _bf.id = ${BrainSymbolTable.file_id}
                       AND lower(COALESCE(_bf.language, '')) IN (${sql.join(JS_LANGUAGE_TAGS.map((l) => sql`${l}`), sql`, `)})))`,
    sql`LENGTH(${BrainSymbolTable.name}) < 200`,
    // Symbols without a real location can't be jumped to — indexer artifacts.
    sql`COALESCE(${BrainSymbolTable.line_start}, 0) > 0`,
    // Absolute paths indexed as names (indexer artifact).
    notLike(BrainSymbolTable.name, "/%/%"),
  ]
}

export function analysisSymbolNameScopeSQL(symbolAlias: string): string {
  const clauses = NOISE_NAME_LIKES.map((pattern) => `${symbolAlias}.name NOT LIKE '${pattern}'`)
  clauses.push(...NOISE_NAME_GLOBS.map((pattern) => `${symbolAlias}.name NOT GLOB '${pattern}'`))
  clauses.push(`${symbolAlias}.name NOT IN (${NOISE_KEYWORD_NAMES.map((k) => `'${k}'`).join(",")})`)
  clauses.push(
    `(${symbolAlias}.name NOT IN (${JS_ONLY_KEYWORD_NAMES.map((k) => `'${k}'`).join(",")})` +
      ` OR EXISTS (SELECT 1 FROM brain_file _bf WHERE _bf.id = ${symbolAlias}.file_id` +
      ` AND lower(COALESCE(_bf.language, '')) IN (${JS_LANGUAGE_TAGS.map((l) => `'${l}'`).join(",")})))`,
  )
  clauses.push(`LENGTH(${symbolAlias}.name) < 200`)
  clauses.push(`COALESCE(${symbolAlias}.line_start, 0) > 0`)
  clauses.push(`${symbolAlias}.name NOT LIKE '/%/%'`)
  return clauses.join(" AND ")
}

export * as AnalysisExclusions from "./analysis-exclusions"
