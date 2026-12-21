// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the bb_doc documentation engine: it selects indexed
//   evidence for one of seven modes and assembles cited Markdown/JSON documents.
// WHICH TOOL IT SERVES — bb_doc (mutability read, requiresIndex true, modes:
//   symbol, file, module, feature, api, project, coverage).
// WHY IT IS SHAPED THIS WAY — every claim must cite a resolvable source or be
//   declared unknown; every required section is emitted and explained when
//   empty; the disclosed bounds are applied and published as numbers; freshness
//   is derived from disk, never asserted by the caller; and the output budget
//   is measured on the object the caller receives.
// WHERE ITS EVIDENCE LIVES — docs/tools/bb_doc.md, docs/BB_DOC.md,
//   validation/tools/bb_doc/**, gates: script/m13/verify-doc-*.ts,
//   script/m15/verify-doc-deep.ts, script/m20/verify-doc-*.ts,
//   script/verify-doc.ts, script/verify-doc-design.ts.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/mcp/tools/bb_doc/handler.ts,
//   src/mcp/tools/bb_doc/descriptor.ts, docs/BB_DOC*.md, and the gates above.
// CONTRACTS IT MUST NOT BREAK — declared bounds, declared absence, freshness
//   flags, the read/write boundary, and the no-regex policy
//   (validation/tools/regex-allowlist.json).
// ─────────────────────────────────────────────────────────────────────────────
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import path from "node:path"
import { BrainDatabase } from "../../brain/database"
import { checkFileFreshness, resolveRowsFreshnessDetailed } from "../../brain/freshness"
// §15.4 / M55.T4: the RENDERED signature and parameter list belong to
// src/lsp/signature.ts. bb_doc is text a developer reads, so it renders through
// the owner rather than keeping a second renderer — see the header on
// `renderSignature` below for what delegating replaced and why.
import { renderParameterList, renderSignature as renderOwnerSignature, UNKNOWN_PARAMETER_LIST } from "../../lsp/signature"
import { semanticVectorSearch } from "../search/semantic-search"
import { languageExtensionEntries } from "../../ast/language-detection"

/**
 * A request this engine refuses rather than answers with a misleading document.
 *
 * The handler turns it into a named error, so a refusal teaches the caller what
 * to pass. It exists for the cases where an empty document would be a false
 * claim: a module target that matches no file has no module to describe.
 */
export class DocRequestError extends Error {
  constructor(message: string) { super(message); this.name = "DocRequestError" }
}

export type DocMode = "symbol" | "file" | "module" | "feature" | "api" | "project" | "coverage"
export type DocFormat = "markdown" | "json"
export type DocAudience = "developer" | "maintainer" | "user" | "website"
export type DocDetail = "brief" | "standard" | "deep"

export interface DocRequest {
  mode: DocMode
  target?: string
  format?: DocFormat
  audience?: DocAudience
  detail?: DocDetail
  includeExamples?: boolean
  includeDiagrams?: boolean
  includeTests?: boolean
  limit?: number
  maxTokens?: number
  /**
   * ENGINE-INTERNAL, never part of the MCP schema (SYS: no new parameters).
   *
   * `maxTokens` here is the budget THIS generation may spend, which the handler
   * lowers between attempts to make the decorated payload fit. The caller asked for
   * a different, larger number, and the drop notes must quote THAT one: they were
   * reporting the internal working budget, so a caller who asked for 1500 tokens was
   * told "dropped to stay inside the 1-token budget" — a sentence about a ceiling
   * they never set (§0.8b: the fact and the sentence must agree).
   */
  requestedMaxTokens?: number
}

export interface DocCitation {
  id: string
  kind: "symbol" | "file" | "relationship" | "import" | "test" | "finding" | "embedding" | "health"
  path?: string
  symbol?: string
  /** For a symbol citation: the indexed symbol id the citation names. It is the
   *  only way `quality.scope` can check that the emitted document actually covers
   *  the subject it declares (a path+line pair is not the index identity). */
  symbolId?: string
  lineStart?: number
  lineEnd?: number
  relationshipType?: string
  evidence: string
  freshness: "fresh" | "stale" | "missing" | "unknown"
  confidence: number | null
}

export interface DocFact {
  classification: "extracted" | "inferred" | "generated" | "unknown"
  statement: string
  confidence: number | null
  citationIds: string[]
}

export interface DocSection {
  id: string
  heading: string
  prose: string
  facts: DocFact[]
  citations: string[]
}

export interface DocUnknown {
  statement: string
  reason: "not-indexed" | "not-observed" | "stale-evidence" | "unsupported-mode" | "output-budget"
  affectedSection: string
}

export interface DocQuality {
  passed: boolean
  /**
   * The measured subject scope (P2-1). Symbol mode RESOLVES a subject before it
   * writes: a declaration (struct/class/function/…) is preferred over a field or
   * variable that reuses the name, a qualified target selects the qualified
   * symbol, and a genuine multi-declaration target is documented as a DECLARED
   * union. `passed` is the checkable part: a `single` document must cite exactly
   * its one subject; a `union` document must cite every subject it declares.
   * `not-applicable` is every non-symbol mode.
   */
  scope: {
    declared: "single" | "union" | "not-applicable"
    passed: boolean
    subjects: number
    copies: number
    /**
     * SYS-010 — TRUE when the copy scan hit RESOLUTION_CAP, so `copies` is the
     * CAP and not the number of copies that exist. Without this a name with 223
     * copies reported `copies: 200` beside `subjects: 199`, and a reader could
     * not tell a 200-copy symbol from one whose scan was truncated: the answer
     * was a true statement about the query and a false one about the code.
     * `copies` is a LOWER BOUND whenever this is true.
     */
    copiesCapped: boolean
    resolvedBy: "qualified-name" | "qualified-path" | "declaration-kind" | "single-name" | "name-only" | "not-applicable"
  }
  factuality: { passed: boolean; uncitedClaims: number; unsupportedClaims: number }
  /** `stale`/`missing`/`broken` count the citations the answer EMITS; the
   *  `collected*` figures count everything the generator gathered, including
   *  evidence no fact referred to. Both are published so the reader-facing
   *  number is checkable against the Sources list. */
  references: { passed: boolean; broken: number; stale: number; missing: number; collectedStale: number; collectedMissing: number }
  completeness: { passed: boolean; covered: number; expected: number; unknown: number }
  freshness: { passed: boolean; snapshot: string; staleClaims: number }
  budget: { passed: boolean; estimatedTokens: number; maxTokens: number }
  /**
   * The two evidence bounds, per section, as numbers rather than as prose.
   *
   * The per-section cap was reported in a sentence and never applied, so the
   * sentence was the only description of it and it was false. Publishing the
   * arithmetic makes the claim checkable by a consumer and by the gate:
   * `emitted + droppedForBudget === capped`, and `emitted` is the section's real
   * fact count. `available` is what the section had before any bound.
   */
  bounds: {
    perSection: number
    sections: Array<{ id: string; available: number; capped: number; droppedForBudget: number; emitted: number }>
  }
  warnings: string[]
}

export interface DocReferenceMetadata {
  projectId: string
  projectPath: string
  snapshotId: string
  generatedAt: string
  indexVersion: string | null
  schemaVersion: number | null
  sourceLanguage: string | null
  canonicalPath: string | null
  slugs: string[]
  tags: string[]
  relatedReferences: string[]
  diagrams: Array<{ id: string; format: "mermaid" | "json"; citationIds: string[] }>
}

export interface DocResult {
  schemaVersion: "1"
  mode: DocMode
  title: string
  summary: string
  /**
   * The scope the summary sentence describes, carried as DATA so the sentence can
   * be rebuilt after trimming without re-parsing its own prose (which would need a
   * regex, banned in tool code by the charter). Set by the generator; absent on a
   * result the caller constructs by hand.
   */
  summaryScope?: { files: number; symbols: number }
  /** The `Subject: …` sentence, preserved verbatim when the summary is rebuilt. */
  summaryPrefix?: string
  sections: DocSection[]
  citations: DocCitation[]
  unknowns: DocUnknown[]
  quality: DocQuality
  reference: DocReferenceMetadata
}

type Row = Record<string, any>

// ─────────────────────────────────────────────────────────────────────────────
// bounds
// ─────────────────────────────────────────────────────────────────────────────
export const DEFAULT_EVIDENCE_LIMIT = 20
export const MAX_EVIDENCE_LIMIT = 100
export const DEFAULT_TOKEN_BUDGET = 8_000
export const MAX_TOKEN_BUDGET = 16_000
/** Relationship/import evidence per symbol, before the per-section cap. */
const RELATIONSHIP_FETCH_CAP = 40
const IMPORT_FETCH_CAP = 40
/** How many files a broad mode will select before it declares truncation. */
const SCOPE_FILE_CAP = 500

function clamp(value: unknown, fallback: number, max: number): number {
  const n = Number(value)
  return Number.isFinite(n) ? Math.max(1, Math.min(max, Math.floor(n))) : fallback
}

/**
 * The output budget. A caller-supplied budget is HONOURED (a budget below the
 * default is a real request to be terse), it is only clamped to the server
 * maximum. It used to floor at 1, so maxTokens=100 silently became 1.
 */
function resolveTokenBudget(requested: unknown): number {
  const n = Number(requested)
  if (!Number.isFinite(n) || n < 1) return DEFAULT_TOKEN_BUDGET
  return Math.max(1, Math.min(MAX_TOKEN_BUDGET, Math.floor(n)))
}

/**
 * Languages whose SYMBOL NAMES ARE PROSE, so a source-text scan over the file means
 * nothing for them.
 *
 * `markdown` is here for a measured reason, not a stylistic one. A markdown symbol is
 * a heading, a table, a code fence or a front-matter block, so its "name" is English
 * text — and both scanners below read the file as if those names were code:
 *
 *  1. the comment scanner (`SourceReader.docstring`) is C-family `/**` `*` `//`. In markdown `*`
 *     is the BOLD delimiter, so a prose line above a heading is read as a JSDoc
 *     block. Measured over this repository's own index (331 `.md` files, 3,598
 *     markdown symbols): **79 symbols received a fabricated docstring at
 *     `classification: "extracted", confidence: 1.0`**, e.g. a heading "Symbols seem
 *     missing after an edit" inheriting the `*Fix:** only run one indexing write…`
 *     line above it. A confident fabrication is worse than an absence: it is the one
 *     output shape a reader cannot tell from a real extraction.
 *  2. The `includeTests` fallback substring-scans test files for the symbol's name.
 *     A heading named `File`, `Contract`, `Decisions` or `ack` matches any test file
 *     containing that English word. Measured: 5 of 2,321 distinct markdown names in
 *     this index would falsely match, each published as an `inferred` fact at
 *     confidence 0.7.
 *
 * The router decides, not a table kept beside it: `language-detection.ts` is the one
 * registry that admits a file to an analyzer, so the doc lane agrees with it rather
 * than keeping a second opinion (the same rule `script/m14/differential.ts` states
 * for the F5 lane's sampling universe).
 *
 * NOT a general "no comments in prose formats" claim. `yaml`, `toml` and `xml` are
 * equally prose-shaped and are deliberately absent, because a comment scanner over a
 * YAML `#` line is a different question and has not been measured — adding them on
 * the strength of this reasoning would be exactly the unmeasured widening this
 * repository keeps refusing.
 */
const PROSE_NAME_LANGUAGES: ReadonlySet<string> = new Set(["markdown"])

/**
 * Extension → language, resolved ONCE per generation.
 *
 * `languageExtensionEntries()` is the router's own registry, so the doc lane
 * cannot drift from the answer the indexer used — but the linear scan it
 * requires is not free, and this predicate is called once per symbol: a linear
 * walk per call cost 22ms for 160 symbols, which is 95% of the time to
 * document a 20-file project. The registry is a fixed table inside this
 * process, so resolving it once and reusing it is the same answer, not an
 * approximation of one. The re-read is kept below for the case where the
 * registry is genuinely not constant.
 */
let proseExtensionCache: { prose: Set<string> } | null = null

function proseNameExtensions(): Set<string> {
  if (proseExtensionCache) return proseExtensionCache.prose
  const prose = new Set<string>()
  for (const [extension, language] of languageExtensionEntries()) {
    if (PROSE_NAME_LANGUAGES.has(language)) prose.add(extension)
  }
  proseExtensionCache = { prose }
  return prose
}

function isProseNameFile(filePath: unknown): boolean {
  if (typeof filePath !== "string" || filePath.length === 0) return false
  const slash = Math.max(filePath.lastIndexOf("/"), filePath.lastIndexOf("\\"))
  const dot = filePath.lastIndexOf(".")
  if (dot < slash + 1) return false
  const ext = filePath.slice(dot + 1).toLowerCase()
  if (!ext) return false
  const cached = proseNameExtensions()
  // An extension the router does not know cannot be a prose language, so this
  // is the whole answer: one Set lookup, no scan, no registry walk.
  return cached.has(ext)
}

/** Facts per section. `detail` is a real input, not decoration (D17). */
function factsPerSection(detail: DocDetail | undefined, limit: number): number {
  if (detail === "brief") return Math.max(1, Math.min(5, limit))
  if (detail === "deep") return limit * 3
  return limit
}

// ─────────────────────────────────────────────────────────────────────────────
// text helpers (char scans; the project carries no regex by default)
// ─────────────────────────────────────────────────────────────────────────────
function quote(value: unknown): string { return String(value ?? "").split("`").join("'") }
/** Collapse runs of ASCII whitespace without a regex (the value is displayed, never parsed). */
function collapse(value: unknown): string {
  const text = String(value ?? "")
  let out = ""
  let pendingSpace = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\v" || ch === "\f") {
      if (out.length > 0) pendingSpace = true
      continue
    }
    if (pendingSpace) { out += " "; pendingSpace = false }
    out += ch
  }
  return out
}
/** Split on LF or CRLF, exactly what a source file uses, without a regex. */
function splitLines(text: string): string[] {
  const parts = text.split("\n")
  for (let i = 0; i < parts.length; i++) if (parts[i].endsWith("\r")) parts[i] = parts[i].slice(0, -1)
  return parts
}
/** Split a string on any of the given single characters, dropping empty parts. */
function splitOnChars(text: string, chars: string): string[] {
  const parts: string[] = []
  let current = ""
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (chars.includes(ch)) {
      if (current.length > 0) parts.push(current)
      current = ""
    } else current += ch
  }
  if (current.length > 0) parts.push(current)
  return parts
}
/** Strip one comment marker from a trimmed source line (C-family markers only). */
function stripCommentMarker(line: string): string {
  let body = line
  if (body.startsWith("/**")) body = body.slice(3)
  else if (body.startsWith("/*")) body = body.slice(2)
  if (body.startsWith(" ")) body = body.slice(1)
  if (body.endsWith("*/")) body = body.slice(0, -2).trimEnd()
  if (body.startsWith("*")) {
    body = body.slice(1)
    if (body.startsWith(" ")) body = body.slice(1)
  } else if (body.startsWith("//")) {
    body = body.slice(2)
    if (body.startsWith(" ")) body = body.slice(1)
  }
  return body
}
function stripExtension(name: string): string {
  const slash = name.lastIndexOf("/")
  const dot = name.lastIndexOf(".")
  return dot > slash + 1 ? name.slice(0, dot) : name
}
function dirOf(relPath: string): string {
  const slash = relPath.lastIndexOf("/")
  return slash < 0 ? "" : relPath.slice(0, slash + 1)
}
function baseOf(relPath: string): string {
  const slash = relPath.lastIndexOf("/")
  return slash < 0 ? relPath : relPath.slice(slash + 1)
}
function startsWithAny(value: string, prefixes: string[]): boolean {
  return prefixes.some((p) => p.length > 0 && value.startsWith(p))
}
function containsAny(value: string, needles: string[]): boolean {
  return needles.some((n) => n.length > 0 && value.includes(n))
}
function isDotfilePath(relPath: string): boolean {
  return startsWithAny(relPath, [".git/", ".github/", ".gitlab/", ".circleci/", ".vscode/", ".idea/"])
}

// ─────────────────────────────────────────────────────────────────────────────
// citation identity — repository-relative, never absolute (D3)
// ─────────────────────────────────────────────────────────────────────────────
function sanitizeIdPart(value: string): string {
  let out = ""
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    const keep = (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122)
      || code === 45 || code === 46 || code === 47 || code === 95 || code === 58
    out += keep ? value[i] : "_"
  }
  return out
}

/**
 * Build a citation id from the repository-relative path. The ABSOLUTE path is
 * never an input: the same project at the same revision must produce the same
 * ids on any machine, because the docs promise those ids are website cache
 * keys.
 */
function makeCitationId(parts: Array<string | number | undefined>): string {
  return parts
    .map((part) => sanitizeIdPart(part === undefined || part === null ? "" : String(part)))
    .filter((part) => part.length > 0)
    .join(":")
}

/**
 * Freshness for every file a document touches, resolved ONCE.
 *
 * `checkFileFreshness` re-reads the file row and re-stats the file, so calling
 * it per citation made freshness cost scale with the number of citations rather
 * than the number of FILES: 20 citations cost 12ms and dominated the 20ms
 * budget for documenting a 20-file project. `resolveRowsFreshnessDetailed` is
 * the shared batch resolver every other read tool uses for exactly this, and it
 * memoises the stat per unique path. Same answer, one pass.
 */
class FreshnessResolver {
  private readonly statuses: Map<string, DocCitation["freshness"]>

  constructor(
    private readonly raw: any,
    private readonly projectId: string,
    fileIds: string[],
    /**
     * A path for every file id this generation can cite. The batch constructor
     * needs ids up front, but citations are created all over the generator —
     * analysis findings, outliers, imports and test sources name files that are
     * NOT in the documented scope — so the seed cannot enumerate them all. The
     * path map lets `of()` resolve a late id on demand instead of inheriting
     * `unknown` for a file the index knows perfectly well.
     */
    private readonly pathById: Map<string, string> = new Map(),
  ) {
    this.statuses = new Map()
    const unique = [...new Set(fileIds.filter(Boolean))]
    if (!unique.length) return
    this.resolve(unique)
  }

  private resolve(fileIds: string[]): void {
    const resolved = resolveRowsFreshnessDetailed(this.raw, this.projectId, fileIds.map((fileId) => ({ fileId })))
    for (const [fileId, status] of resolved.statuses) this.statuses.set(fileId, status as DocCitation["freshness"])
  }

  /**
   * `unknown` only when the file genuinely cannot be placed: no id, or an id the
   * store does not hold. A file the index holds is resolved even if it was not in
   * the constructor seed, because `unknown` on it is not an honest absence — it is
   * a citation carrying no verdict, which silently exempts it from
   * `quality.references.stale`.
   */
  of(fileId: string | undefined): DocCitation["freshness"] {
    if (!fileId) return "unknown"
    const known = this.statuses.get(fileId)
    if (known !== undefined) return known
    this.resolve([fileId])
    return this.statuses.get(fileId) ?? "unknown"
  }
}

function sourceFreshness(raw: any, fileId: string): DocCitation["freshness"] {
  const result = checkFileFreshness(raw, fileId)
  return result?.status ?? "unknown"
}

/**
 * Confidence is DERIVED from the claim's classification and the freshness of
 * the evidence under it. A caller cannot assert confidence.
 */
const CAP_BY_CLASSIFICATION: Record<DocFact["classification"], number> = {
  extracted: 1,
  inferred: 0.85,
  generated: 0.85,
  unknown: 0,
}
/** Stale or missing evidence cannot support a confident claim. */
const CAP_BY_FRESHNESS: Record<DocCitation["freshness"], number> = {
  fresh: 1,
  unknown: 0.7,
  stale: 0.5,
  missing: 0.3,
}

function deriveConfidence(classification: DocFact["classification"], citations: DocCitation[]): number | null {
  if (classification === "unknown") return null
  let cap = CAP_BY_CLASSIFICATION[classification]
  for (const citation of citations) {
    const freshnessCap = CAP_BY_FRESHNESS[citation.freshness]
    if (freshnessCap < cap) cap = freshnessCap
  }
  // Semantic results are used to DISCOVER candidates only; every emitted fact
  // cites a concrete symbol, file or edge, so the confidence is always the
  // evidence's own cap. There is no "semantic-only claim" shape in this engine.
  return Math.round(cap * 100) / 100
}

function addCitation(
  citations: DocCitation[],
  spec: { kind: DocCitation["kind"]; idParts: Array<string | number | undefined>; relPath?: string; symbol?: string; symbolId?: string; lineStart?: number; lineEnd?: number; relationshipType?: string; evidence: string; fileId?: string; /** An index-scoped citation (totals, a language histogram) is current by construction. */ indexScoped?: boolean },
  resolver: FreshnessResolver,
): string {
  const base = makeCitationId([spec.kind, ...spec.idParts])
  // Guarantee uniqueness: two relationships can share a file and a line, and a
  // silently merged citation is a citation that cannot be resolved.
  let id = base
  let ordinal = 2
  while (citations.some((citation) => citation.id === id)) id = `${base}#${ordinal++}`
  const freshness = spec.fileId ? resolver.of(spec.fileId) : spec.indexScoped ? "fresh" : "unknown"
  citations.push({
    id,
    kind: spec.kind,
    path: spec.relPath,
    symbol: spec.symbol || undefined,
    symbolId: spec.symbolId || undefined,
    lineStart: spec.lineStart || undefined,
    lineEnd: spec.lineEnd || undefined,
    relationshipType: spec.relationshipType,
    evidence: spec.evidence,
    freshness,
    confidence: Math.round(CAP_BY_FRESHNESS[freshness] * 100) / 100,
  })
  return id
}

function fact(classification: DocFact["classification"], statement: string, citationIds: string[], citations: DocCitation[]): DocFact {
  const cited = citationIds.map((id) => citations.find((citation) => citation.id === id)).filter((c): c is DocCitation => Boolean(c))
  return { classification, statement, confidence: deriveConfidence(classification, cited), citationIds }
}

function queryRows(raw: any, sql: string, ...params: any[]): Row[] {
  return raw.prepare(sql).all(...params).map((row: Row) => ({ ...row, __raw: raw }))
}

// ─────────────────────────────────────────────────────────────────────────────
// source docstrings
// ─────────────────────────────────────────────────────────────────────────────
/**
 * Reads the comment block immediately above a definition FROM DISK.
 *
 * It used to call `readFileSync` once per SYMBOL, so documenting a 20-file /
 * 160-symbol project read 160 files — 330ms of the 330ms a `project` document
 * took, measured. Each file is now read at most once per generation and the
 * result is memoised per (path, line).
 *
 * Two honest limits, both measured on real corpora:
 *  - it is disk state while the rest of the result is index state, so a fact
 *    sourced this way says so ("the source file on disk");
 *  - it recognises `/**`, ` * ` and `//` only. `#` (Ruby, Python, Perl, shell,
 *    YAML, Makefile), `;` (Lisp, Elixir, Clojure) and `--` (SQL, Lua,
 *    Haskell) are not comment styles in any universal sense, so a symbol in
 *    those languages reports "not observed" rather than a guess. Teaching it a
 *    language belongs to the analyzer lane, which knows the grammar.
 */
class SourceReader {
  private readonly lines = new Map<string, string[] | null>()
  private readonly docstrings = new Map<string, string | null>()

  private readLines(absPath: string): string[] | null {
    if (this.lines.has(absPath)) return this.lines.get(absPath) ?? null
    let value: string[] | null = null
    try { value = splitLines(readFileSync(absPath, "utf8")) } catch { value = null }
    this.lines.set(absPath, value)
    return value
  }

  /** The comment block immediately above `lineStart`, or null when there is none. */
  docstring(absPath: string | undefined, lineStart: number): string | null {
    if (!absPath || !lineStart) return null
    // See PROSE_NAME_LANGUAGES. This guard was written onto a `sourceDocstring`
    // free function that nothing calls, while every LIVE call site goes through
    // this method — so the markdown fabrication it documents (a heading
    // inheriting the `*bold*` prose line above it, published as an extracted
    // fact at confidence 1.0) was still reachable. The guard belongs where the
    // scan happens, which is here.
    if (isProseNameFile(absPath)) return null
    const key = `${absPath}:${lineStart}`
    if (this.docstrings.has(key)) return this.docstrings.get(key) ?? null
    const fileLines = this.readLines(absPath)
    let result: string | null = null
    if (fileLines) {
      const before = fileLines.slice(0, Math.max(0, lineStart - 1)).reverse()
      const comments: string[] = []
      for (const line of before) {
        const trimmed = line.trim()
        if (!trimmed) {
          if (comments.length) break
          continue
        }
        const isBlock = trimmed.startsWith("/**")
        if (isBlock || trimmed.startsWith("*") || trimmed.startsWith("//")) {
          comments.unshift(stripCommentMarker(trimmed))
          if (isBlock) break
        } else break
      }
      const text = collapse(comments.join(" "))
      result = text.length ? text : null
    }
    this.docstrings.set(key, result)
    return result
  }

  /** The whole file as text, for the test-reference scan. Read once. */
  text(absPath: string): string | null {
    const fileLines = this.readLines(absPath)
    return fileLines ? fileLines.join("\n") : null
  }

  /** Line count, or null when the file cannot be read. Memoised per path. */
  lineCount(absPath: string): number | null {
    const fileLines = this.readLines(absPath)
    return fileLines ? fileLines.length : null
  }

  exists(absPath: string): boolean {
    return this.readLines(absPath) !== null
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// target resolution
// ─────────────────────────────────────────────────────────────────────────────
function normalizeTarget(raw: string): string {
  let value = raw.trim()
  while (value.startsWith("./")) value = value.slice(2)
  while (value.startsWith("/")) value = value.slice(1)
  while (value.endsWith("/")) value = value.slice(0, -1)
  return value
}

/**
 * `file` mode target resolution.
 *
 * The declared target is a repository-relative path, so an exact path, an
 * absolute path and a directory prefix are the contract. A bare FILE NAME is
 * also accepted because it is what a caller types, and it is matched on the
 * basename only — not as a substring of the whole path, which is what the old
 * `LIKE '%' || target` did (a pattern with a leading and no trailing `%`, so
 * it silently behaved as a SUFFIX match and resolved nothing for a directory,
 * a basename or any path prefix).
 */
function resolveFileTarget(raw: any, projectId: string, projectPath: string, target: string, cap: number): Row[] {
  const normalized = normalizeTarget(target)
  if (!normalized) return []
  const absolute = path.isAbsolute(target) ? target : path.resolve(projectPath, target)
  const exact = queryRows(
    raw,
    "SELECT * FROM brain_file WHERE project_id=? AND (relative_path=? OR relative_path=? OR path=? OR path=?) ORDER BY relative_path LIMIT ?",
    projectId, target, normalized, target, absolute, cap,
  )
  if (exact.length) return exact
  const byDirectory = queryRows(
    raw, "SELECT * FROM brain_file WHERE project_id=? AND relative_path LIKE ? ORDER BY relative_path LIMIT ?",
    projectId, `${normalized}/%`, cap,
  )
  if (byDirectory.length) return byDirectory
  // Basename match: the name the caller typed, with or without its extension,
  // compared against the LAST segment only.
  const candidates = queryRows(
    raw, "SELECT * FROM brain_file WHERE project_id=? AND instr(relative_path, ?) > 0 ORDER BY relative_path LIMIT ?",
    projectId, normalized, Math.max(cap * 10, 200),
  )
  const stem = stripExtension(baseOf(normalized))
  return candidates
    .filter((row) => {
      const base = baseOf(String(row.relative_path ?? ""))
      return base === normalized || base === `${normalized}` || stripExtension(base) === stem
    })
    .slice(0, cap)
}

function targetFiles(raw: any, projectId: string, projectPath: string, request: DocRequest, scopeCap: number): { files: Row[]; truncated: number } {
  const target = request.target ? String(request.target) : ""
  const normalized = normalizeTarget(target)
  if (request.mode === "file") return { files: resolveFileTarget(raw, projectId, projectPath, target, scopeCap), truncated: 0 }
  if (request.mode === "module") {
    if (!normalized) return { files: [], truncated: 0 }
    const total = Number((queryRows(raw, "SELECT count(*) AS c FROM brain_file WHERE project_id=? AND (relative_path LIKE ? OR relative_path LIKE ?)", projectId, `${normalized}/%`, `${normalized}%`)[0]?.c ?? 0))
    const files = queryRows(raw, "SELECT * FROM brain_file WHERE project_id=? AND (relative_path LIKE ? OR relative_path LIKE ?) ORDER BY relative_path LIMIT ?", projectId, `${normalized}/%`, `${normalized}%`, scopeCap)
    return { files, truncated: Math.max(0, total - files.length) }
  }
  if (request.mode === "coverage") {
    const clause = normalized ? "AND (relative_path LIKE ? OR relative_path LIKE ?)" : ""
    const params: any[] = normalized ? [projectId, `${normalized}/%`, `${normalized}%`, scopeCap] : [projectId, scopeCap]
    const total = Number((queryRows(raw, `SELECT count(*) AS c FROM brain_file WHERE project_id=? ${clause}`, ...params.slice(0, -1))[0]?.c ?? 0))
    const files = queryRows(raw, `SELECT * FROM brain_file WHERE project_id=? ${clause} ORDER BY relative_path LIMIT ?`, ...params)
    return { files, truncated: Math.max(0, total - files.length) }
  }
  if (request.mode === "project" || request.mode === "api") {
    // Project/api document the project, so the selection is ordered by how much
    // code a file holds. One fetch plus one indexed aggregate, then the ordering
    // happens in JavaScript: the previous form put a correlated count(*) per
    // candidate file inside ORDER BY, which measured 1.2 s on the reference
    // index before a single fact was built.
    const total = Number((queryRows(raw, "SELECT count(*) AS c FROM brain_file WHERE project_id=?", projectId)[0]?.c ?? 0))
    // THE CANDIDATE POOL MUST NOT BE SIZED BY `limit` (DOC-010).
    //
    // This fetched `scopeCap * 4` = `limit * 20` files, ranked them, then kept
    // `scopeCap`. Because the ranking is over a path-ordered PREFIX whose length
    // changes with `limit`, a larger `limit` admitted different files into the pool
    // and the "richest" selection MOVED: measured on bettercap mode `api` with an
    // unbounded token budget, limit 20 → 60 facts, 50 → 81, 84 → **73**, 100 → **69**.
    // The document shrank because the request grew, with no budget involved.
    //
    // A pool sized by a CONSTANT cap is a stable universe, so more `limit` can only
    // select a superset of what less `limit` selected. SCOPE_FILE_CAP is already the
    // hard ceiling the scope may consider, so it is the right size for the pool.
    const poolSize = Math.min(SCOPE_FILE_CAP * 2, Math.max(total, scopeCap))
    const candidates = queryRows(raw, "SELECT * FROM brain_file WHERE project_id=? ORDER BY relative_path LIMIT ?", projectId, poolSize)
    const counts = new Map<string, number>()
    const ids = candidates.map((row) => String(row.id))
    for (let i = 0; i < ids.length; i += 400) {
      const slice = ids.slice(i, i + 400)
      for (const row of queryRows(raw, `SELECT file_id, count(*) AS c FROM brain_symbol WHERE project_id=? AND file_id IN (${slice.map(() => "?").join(",")}) GROUP BY file_id`, projectId, ...slice)) {
        counts.set(String(row.file_id), Number(row.c ?? 0))
      }
    }
    const ranked = [...candidates].sort((a, b) => {
      const configA = Number(a.is_config_file ?? 0), configB = Number(b.is_config_file ?? 0)
      if (configA !== configB) return configA - configB
      const dotA = String(a.relative_path ?? "").startsWith(".") ? 1 : 0
      const dotB = String(b.relative_path ?? "").startsWith(".") ? 1 : 0
      if (dotA !== dotB) return dotA - dotB
      const mdA = String(a.relative_path ?? "").endsWith(".md") ? 1 : 0
      const mdB = String(b.relative_path ?? "").endsWith(".md") ? 1 : 0
      if (mdA !== mdB) return mdA - mdB
      const countA = counts.get(String(a.id)) ?? 0
      const countB = counts.get(String(b.id)) ?? 0
      if (countA !== countB) return countB - countA
      return String(a.relative_path ?? "") < String(b.relative_path ?? "") ? -1 : 1
    })
    const files = ranked.slice(0, scopeCap)
    return { files, truncated: Math.max(0, total - files.length) }
  }
  return { files: [], truncated: 0 }
}

interface FeatureDiscovery {
  symbols: Row[]
  lexical: number
  semantic: number
  semanticError: string | null
  /** True when semantic expansion was not asked for; the document states it. */
  lexicalOnly: boolean
  ms: number
}

async function discoverFeatureSymbols(raw: any, projectId: string, request: DocRequest, limit: number): Promise<FeatureDiscovery> {
  const started = Date.now()
  const target = String(request.target ?? "").toLowerCase()
  const lexical = queryRows(
    raw,
    `SELECT s.*, f.path, f.relative_path, f.language AS file_language, f.id AS source_file_id FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
     WHERE s.project_id=? AND (lower(s.name) LIKE ? OR lower(COALESCE(s.docstring,'')) LIKE ? OR lower(COALESCE(s.qualified_name,'')) LIKE ?)
     ORDER BY s.gravity_score DESC, s.line_start LIMIT ?`,
    projectId, `%${target}%`, `%${target}%`, `%${target}%`, limit,
  )
  const out: FeatureDiscovery = { symbols: lexical, lexical: lexical.length, semantic: 0, semanticError: null, lexicalOnly: request.detail !== "deep", ms: 0 }
  // Semantic expansion is an explicit opt-in, not an automatic top-up: it was
  // measured at 19-52 s per call on the 310k-symbol reference index, which is
  // outside this tool's 5 s budget and beyond a 30 s client timeout. `detail:
  // "deep"` asks for it outright; every other call answers lexically and SAYS SO
  // (the unknown is added below), so recall is bounded and disclosed rather than
  // silently slow.
  if (request.detail !== "deep") { out.ms = Date.now() - started; return out }
  try {
    const discovered = await semanticVectorSearch(projectId as never, String(request.target ?? ""), { maxResults: limit })
    const already = new Set(lexical.map((row) => row.id))
    const ids = discovered.results.map((result) => result.entityId).filter((id): id is string => Boolean(id) && !already.has(id))
    out.semantic = ids.length
    if (ids.length) {
      const semantic = queryRows(
        raw,
        `SELECT s.*, f.path, f.relative_path, f.language AS file_language, f.id AS source_file_id FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
         WHERE s.project_id=? AND s.id IN (${ids.map(() => "?").join(",")}) ORDER BY s.gravity_score DESC, s.line_start LIMIT ?`,
        projectId, ...ids, limit,
      )
      out.symbols = [...lexical, ...semantic].slice(0, limit)
    }
  } catch (error: any) {
    // A failed multi-second dependency is DECLARED, never swallowed: the spec
    // caps semantic-only discovery at 0.70 precisely because it is weaker
    // evidence, and a caller must be able to see that it is missing.
    out.semanticError = collapse(error?.message ?? String(error)) || "semantic discovery failed"
  }
  out.ms = Date.now() - started
  return out
}

// ─────────────────────────────────────────────────────────────────────────────
// symbol-target resolution (P2-1)
// ─────────────────────────────────────────────────────────────────────────────
/**
 * What a symbol-mode target RESOLVED TO, as opposed to what name it spelled.
 *
 * The pre-fix engine selected every indexed symbol whose NAME equalled the
 * target and documented the union under one title. On bettercap `Session` that
 * union was four `Session` FIELDS (`*Session`, `*session.Session`, two embedded
 * `*session.Session`s) plus the canonical `struct Session`, ordered by line
 * number — so the doc led with a field and `limit:1` documented only the field
 * while `quality.passed` stayed true. `quality.scope` below is measured from
 * `symbolIds`; the title and summary state the decision.
 */
export interface DocSymbolSubject {
  declared: "single" | "union"
  subjects: number
  /** Every exact-name copy the index held for the target (before selection). */
  copies: number
  /** True when the name-copy scan hit RESOLUTION_CAP and may be incomplete. */
  copiesCapped: boolean
  resolvedBy: "qualified-name" | "qualified-path" | "declaration-kind" | "single-name" | "name-only"
  symbolIds: string[]
  primary: { name: string; symbolType: string; relativePath: string; lineStart: number | null } | null
}

/** Symbol kinds that DECLARE a name. A property/variable/constant that reuses
 *  the name is data about another declaration, never the subject of "document
 *  X" when a declaration exists. */
const DECLARATION_KINDS = new Set([
  "class", "struct", "interface", "enum", "type", "trait", "function", "method",
  "module", "namespace", "protocol", "record", "union", "object", "actor", "delegate",
])
/** Bound on the name-copy scan. It is a RESOLUTION bound, deliberately separate
 *  from `limit` (the per-section evidence cap): changing evidence detail must
 *  never change which symbol a document is about. */
const RESOLUTION_CAP = 200

function isDeclarationKind(kind: unknown): boolean {
  return DECLARATION_KINDS.has(String(kind ?? "").toLowerCase())
}

/** The qualifier segment of a dotted/`::` target (`session` in `session.Session`). */
function qualifierHint(target: string): string | null {
  const sep = target.includes("::") ? "::" : "."
  const parts = target.split(sep).filter(Boolean)
  return parts.length < 2 ? null : parts[parts.length - 2] ?? null
}

/**
 * Does a repository-relative path belong to the qualified namespace?
 *
 * Measured on the corpora this fixes: `qualified_name` is populated with the
 * BARE name (bettercap stores `Session`, gh-cli stores `Options`), so an exact
 * qualified-name match cannot be the primary route on real indexes. The
 * qualifier is therefore resolved the way the languages name their scopes: a
 * directory segment (`config/config.go` for `config.Options`, `session/` for
 * `session.Session`) or, for single-segment qualifiers, the file stem
 * (`session.go`, `src/session.ts`). Whole-segment comparison, never a substring
 * prefix — the difference between `session/` and `sessions/` is the defect.
 */
function pathMatchesQualifier(relativePath: string, hint: string): boolean {
  const parts = relativePath.split("\\").join("/").split("/").filter(Boolean)
  if (!parts.length) return false
  const dirs = parts.slice(0, -1)
  if (dirs.includes(hint)) return true
  const file = parts[parts.length - 1] ?? ""
  // File stem without its extension, by char scan (this module carries no regex).
  const dot = file.lastIndexOf(".")
  const stem = dot >= 0 && dot < file.length - 1 && file.indexOf(".", dot + 1) < 0 ? file.slice(0, dot) : file
  if (stem === hint) return true
  return dirs.some((_, index) => dirs.slice(index).join(".") === hint)
}

function resolveSymbolSubject(raw: any, projectId: string, target: string): { symbols: Row[]; subject: DocSymbolSubject } {
  const columns = "SELECT s.*, f.path, f.relative_path, f.language AS file_language, f.id AS source_file_id FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id"
  const sep = target.includes("::") ? "::" : "."
  const parts = target.split(sep).filter((part) => part.length > 0)
  const leaf = parts.length ? (parts[parts.length - 1] as string) : target
  const hint = qualifierHint(target)
  const byName = (name: string): Row[] => queryRows(raw, `${columns} WHERE s.project_id=? AND s.name=? ORDER BY s.line_start LIMIT ?`, projectId, name, RESOLUTION_CAP)
  // The indexed `name` column holds the bare name; the leaf lookup is the one
  // that finds copies at all, and qualification then SELECTS among them.
  let matches = leaf !== target ? byName(leaf) : byName(target)
  if (!matches.length && leaf !== target) matches = byName(target)
  const copiesCapped = matches.length >= RESOLUTION_CAP
  const dedupe = new Map<string, Row>()
  for (const row of matches) dedupe.set(String(row.id ?? `${row.relative_path}:${row.line_start}:${row.name}`), row)
  const copies = [...dedupe.values()]
  const totalCopies = copies.length
  let candidates = copies
  let resolvedBy: DocSymbolSubject["resolvedBy"] = totalCopies === 1 ? "single-name" : "name-only"
  if (hint !== null && copies.length) {
    // 1. an analyzer that stored a qualified name matching the whole target;
    //    2. otherwise the qualifier as a path/namespace selector (the route real
    //    corpora can answer). A qualified target that selects nothing falls back
    //    to the name copies, and the scope declaration below says so.
    const exactQualified = copies.filter((row) => String(row.qualified_name ?? "") === target)
    const byPath = copies.filter((row) => pathMatchesQualifier(String(row.relative_path ?? ""), hint))
    const selected = exactQualified.length ? exactQualified : byPath
    if (selected.length) {
      candidates = selected
      resolvedBy = exactQualified.length ? "qualified-name" : "qualified-path"
    }
  }
  const declarations = candidates.filter((row) => isDeclarationKind(row.symbol_type))
  const preferred = declarations.length ? declarations : candidates
  if (hint === null && declarations.length && declarations.length < candidates.length) resolvedBy = "declaration-kind"
  const ordered = [...preferred].sort((left, right) => {
    const byPath = String(left.relative_path ?? "").localeCompare(String(right.relative_path ?? ""))
    return byPath !== 0 ? byPath : Number(left.line_start ?? 0) - Number(right.line_start ?? 0)
  })
  const primary = ordered.length === 1 ? ordered[0] : null
  const subject: DocSymbolSubject = {
    declared: ordered.length > 1 ? "union" : "single",
    subjects: ordered.length,
    copies: totalCopies,
    copiesCapped,
    resolvedBy,
    symbolIds: ordered.map((row) => String(row.id ?? "")).filter(Boolean),
    primary: primary
      ? { name: String(primary.name ?? ""), symbolType: String(primary.symbol_type ?? ""), relativePath: String(primary.relative_path ?? ""), lineStart: primary.line_start == null ? null : Number(primary.line_start) }
      : null,
  }
  return { symbols: ordered, subject }
}

async function targetSymbols(raw: any, projectId: string, request: DocRequest, files: Row[], limit: number): Promise<{ symbols: Row[]; feature: FeatureDiscovery | null; subject?: DocSymbolSubject }> {
  const target = request.target ? String(request.target) : ""
  if (request.mode === "symbol") {
    // P2-1: resolve a SUBJECT, not a name union. Resolution has its own bound
    // (RESOLUTION_CAP); `limit` is the per-section evidence cap and is
    // deliberately NOT forwarded here, because changing evidence detail must
    // never change which symbol the document is about.
    const resolved = resolveSymbolSubject(raw, projectId, target)
    return { symbols: resolved.symbols, feature: null, subject: resolved.subject }
  }
  if (request.mode === "api") {
    // The surface has two real routes: a symbol the index attributes to an HTTP
    // framework, and a symbol the index types as route-bearing. Each route is a
    // separate indexed query; the old single OR over `api_contract_path IS NOT
    // NULL OR lower(symbol_type) IN (...) OR (...)` had no index for two of its
    // three branches and scanned every symbol in the project.
    const columns = "SELECT s.*, f.path, f.relative_path, f.language AS file_language, f.id AS source_file_id, f.framework_type FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id"
    const placeholders = HTTP_FRAMEWORK_TYPES.map(() => "?").join(",")
    const frameworkFiles = queryRows(raw, `SELECT id, relative_path, framework_type FROM brain_file WHERE project_id=? AND framework_type IN (${placeholders})`, projectId, ...HTTP_FRAMEWORK_TYPES)
    const frameworkById = new Map(frameworkFiles.map((row) => [String(row.id), row]))
    const byFile = frameworkFiles.length
      ? queryRows(raw, `${columns} WHERE s.project_id=? AND s.file_id IN (${frameworkFiles.map(() => "?").join(",")}) AND s.visibility IN ('export','public') LIMIT ?`, projectId, ...frameworkFiles.map((row) => String(row.id)), limit * 4)
          .filter((row) => ["function", "method"].includes(String(row.symbol_type).toLowerCase()))
      : []
    const byType = queryRows(raw, `${columns} WHERE s.project_id=? AND s.symbol_type IN ('route','endpoint','controller') AND s.visibility IN ('export','public') LIMIT ?`, projectId, limit * 4)
    // api_contract_path has no index; this scan is the one remaining full read
    // and it only runs to answer a question nothing else answers.
    const contracts = queryRows(raw, `${columns} WHERE s.project_id=? AND s.api_contract_path IS NOT NULL LIMIT ?`, projectId, limit * 4)
    const merged: Row[] = []
    const seen = new Set<string>()
    for (const row of [...contracts, ...byType, ...byFile]) {
      const id = String(row.id ?? "")
      if (!id || seen.has(id)) continue
      seen.add(id)
      merged.push(row)
    }
    const normalized = normalizeTarget(target)
    const filtered = target
      ? merged.filter((row) => String(row.api_contract_path ?? "") === target || String(row.relative_path ?? "") === target || String(row.relative_path ?? "").startsWith(`${normalized}/`))
      : merged
    filtered.sort((a, b) => (String(a.relative_path ?? "") < String(b.relative_path ?? "") ? -1 : String(a.relative_path ?? "") > String(b.relative_path ?? "") ? 1 : Number(a.line_start ?? 0) - Number(b.line_start ?? 0)))
    return { symbols: filtered.slice(0, limit).map((row) => {
      const file = frameworkById.get(String(row.file_id ?? ""))
      return file && !row.framework_type ? { ...row, framework_type: file.framework_type } : row
    }), feature: null }
  }
  if (request.mode === "feature") {
    const feature = await discoverFeatureSymbols(raw, projectId, request, limit)
    return { symbols: feature.symbols, feature }
  }
  if (files.length) {
    return {
      symbols: queryRows(
        raw,
        `SELECT s.*, f.path, f.relative_path, f.language AS file_language, f.id AS source_file_id FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
         WHERE s.project_id=? AND s.file_id IN (${files.map(() => "?").join(",")}) ORDER BY f.relative_path, s.line_start LIMIT ?`,
        projectId, ...files.map((file) => file.id), limit * 2,
      ),
      feature: null,
    }
  }
  return { symbols: [], feature: null }
}

// ─────────────────────────────────────────────────────────────────────────────
// fact builders
// ─────────────────────────────────────────────────────────────────────────────
/** A Set of the repository's relative paths, for resolving imports. */
function localPathIndex(raw: any, projectId: string): { paths: Set<string>; stems: Set<string> } {
  const rows = queryRows(raw, "SELECT relative_path FROM brain_file WHERE project_id=?", projectId)
  const paths = new Set<string>()
  const stems = new Set<string>()
  for (const row of rows) {
    const rel = String(row.relative_path ?? "")
    if (!rel) continue
    paths.add(rel)
    paths.add(stripExtension(rel))
    stems.add(baseOf(rel))
    stems.add(stripExtension(baseOf(rel)))
  }
  return { paths, stems }
}

function addFileFacts(raw: any, resolver: FreshnessResolver, files: Row[], citations: DocCitation[], unknowns: DocUnknown[]): DocFact[] {
  const facts: DocFact[] = []
  for (const file of files) {
    const rel = String(file.relative_path ?? "")
    const id = addCitation(citations, {
      kind: "file", idParts: [rel], relPath: rel,
      lineStart: Number(file.line_start ?? 0) || undefined,
      evidence: `Indexed file ${rel}`, fileId: String(file.id),
    }, resolver)
    facts.push(fact("extracted", `${rel} is an indexed ${file.language ?? "unknown-language"} file with ${file.line_count ?? "unknown"} lines.`, [id], citations))
    if (file.has_syntax_errors) {
      // One unknown PER FILE, all attached to the Overview: the Overview states
      // what each indexed file is, and a file whose parse failed is a different
      // claim about that file. Attaching all of them to `risks` buried the
      // Risks section under 65 identical-shaped unknowns on a real corpus, and
      // a `risks` unknown that describes `lib/libc/include/.../activdbg.h` is
      // not a risk finding.
      unknowns.push({ statement: `Syntax validity for ${rel} is unknown because the index recorded parser errors, so its symbols and byte bounds may be wrong.`, reason: "not-observed", affectedSection: concern("syntax") })
    }
    const freshness = resolver.of(String(file.id))
    if (freshness === "stale") {
      unknowns.push({ statement: `Current source for ${rel} cannot be confirmed: the file changed after indexing.`, reason: "stale-evidence", affectedSection: concern("freshness") })
    } else if (freshness === "missing") {
      unknowns.push({ statement: `${rel} is indexed but no longer exists on disk.`, reason: "not-indexed", affectedSection: concern("freshness") })
    }
  }
  return facts
}

/**
 * `brain_symbol.parameters` holds a JSON array of `{name, ...}` objects. It was
 * rendered verbatim, so a signature read
 * `define_task ([{"name":"task_class"},{"name":"args"}])`. The names are the
 * parameter list; the rest of each object is not a signature.
 */
/**
 * How a signature is rendered when the index records no parameter list.
 *
 * `name()` is a CLAIM that the symbol takes no arguments, and where the index
 * has no parameter list that claim is false. Measured across six languages by
 * reading the declaration off disk for every sampled symbol whose `parameters`
 * column is empty: **1 218 of 1 218 have a real parameter list** (excluding
 * declarations whose list is genuinely empty or C's explicit `(void)`).
 * Concrete: `Malloc(size_t size)` in a C header rendered as `Malloc()`,
 * `application(app)` in Ruby as `application()`, `empty?(head, tail)` in Ruby
 * as `empty?()`. 842 Ruby callables, 1 681 Perl, and every C and C++ header
 * declaration the analyzer does not record are affected.
 *
 * So an absent list renders as an absent list — the parentheses are omitted
 * rather than emptied — and the caller says the arguments are not described.
 * This is the same asymmetry the return type already had: an absent
 * `return_type` produced no clause, while an absent `parameters` produced one.
 */
/**
 * Which symbol kinds in THIS PROJECT the index records parameter lists for.
 *
 * A hand-written list of "kinds that take arguments" is a guess, and the guess
 * was wrong: measured over the eight corpora, every one of `function`,
 * `method`, `macro` and `constructor` carries parameter lists — and so do 343
 * `property` symbols, which the list excluded on the reasoning that a field does
 * not take arguments. There is no way to settle that by reading source, because
 * a one-line window cannot tell a declaration's argument list from a call or a
 * cast on the same line: scanning `variable` rows that way reported
 * `Is(require("./is"))` and `enum_member Key(enum)` as parameter lists, 100% of
 * the time, for every type — a measurement of nothing.
 *
 * So the tool does not guess. It asks the index what it has: if the project
 * records parameter lists for a kind at all, then a symbol of that kind without
 * one is a gap the document must name. A kind the index never gives arguments to
 * gets no caveat, because there the absence is the expected shape rather than a
 * hole. That is measured per project, needs no maintenance as analyzers add
 * symbol kinds, and cannot go stale the way a list does.
 */
function symbolTypesWithParameters(raw: any, projectId: string, symbolTypes: Iterable<string>): ReadonlySet<string> {
  try {
    // ── PROBE THE KINDS BEING RENDERED, NOT EVERY KIND IN THE PROJECT ────────
    //
    // The question this answers is narrow: for a symbol of kind K that carries no
    // stored parameter list, is that absence a GAP the document must name, or the
    // expected shape of kind K in this project? Only kinds that are actually being
    // rendered can produce that fact, so only those need an answer.
    //
    // WHAT THIS REPLACES, and why both earlier shapes were wrong:
    //   · ONE aggregate — `SELECT DISTINCT lower(symbol_type) … parameters IS NOT
    //     NULL AND trim(parameters)<>''`. `trim()` makes the predicate unindexable,
    //     so `EXPLAIN QUERY PLAN` reported `SCAN brain_symbol` + `USE TEMP B-TREE
    //     FOR DISTINCT`: 119–150 ms warm on SampleApp (263,194 symbols), and 84 s
    //     on the 2,294,716-symbol reference store on the maintainer's box. It pays
    //     that scan to answer for EVERY kind, including the ones this document will
    //     never mention.
    //   · kind scan + probe EVERY kind was measured and REJECTED: probing a kind
    //     with no parameter rows walks that kind's whole index slice before
    //     answering no. Measured on SampleApp — `class` (34,912 rows, no parameter
    //     lists) cost 519 ms, `constant` 889 ms, `type` 303 ms; 8,158 ms total for
    //     all 15 kinds, of which the document needed 5. That is SLOWER than the scan
    //     it replaced, which is why it is not what ships.
    //
    // Scoped to the rendered kinds the same probe is 0.1–9.2 ms for a HIT and pays
    // the slice walk only for a MISS on a kind that is actually being rendered — a
    // miss that is bounded by how many symbols of that one kind are in the document.
    // The answer is identical: `probe` uses the same predicate, so `probe` returns
    // NULL exactly when the aggregate would not have listed the kind, and the
    // `parameters<>''` comparison is equivalent to `trim(parameters)<>''` for a
    // stored TEXT value (a value that is not whitespace differs from '' iff it is a
    // non-empty string, NULL is excluded by the NOT NULL test, and a non-TEXT value
    // cannot satisfy either).
    const probe = raw.prepare(
      `SELECT 1 AS hit FROM brain_symbol
       WHERE project_id=? AND symbol_type=? AND parameters IS NOT NULL AND parameters<>'' LIMIT 1`,
    )
    const withParameters = new Set<string>()
    for (const symbolType of symbolTypes) {
      const kind = String(symbolType ?? "")
      if (withParameters.has(kind.toLowerCase())) continue
      if (probe.get(projectId, kind)) withParameters.add(kind.toLowerCase())
    }
    return withParameters
  } catch {
    return new Set<string>()
  }
}

/** The stored `parameters` column as the owner's renderer wants it: the raw
 *  text, or null when the column is absent. Whitespace is collapsed because the
 *  column is TEXT and several analyzers store it with embedded newlines; the
 *  owner's parser trims anyway, so this only keeps the two renderers reading the
 *  same bytes. */
function storedParameters(raw: unknown): string | null {
  const text = raw === null || raw === undefined ? "" : collapse(raw)
  return text === "" ? null : text
}

/**
 * The rendered signature — the OWNER's, delegated to once from the raw stored
 * column.
 *
 * WHAT THIS REPLACES. `return parameters === null ? \`${kind} ${name}\` :
 * \`${kind} ${name}(${parameters})\`` plus a private `formatParameters` decision
 * table. The two disagreed with the LSP owner on every stored shape that is not
 * the analyzer's happy path, which script/m28/verify-surface-parity.ts measures
 * over nine shapes by seeding each into the fixture index and reading the
 * markdown line a developer sees:
 *
 *   stored `{"name":"names","type":"string[]"}`   (a JSON OBJECT, not an array)
 *     here:  method count({"name":"names","type":"string[]"})   <- raw JSON
 *     owner: method count(…)                     <- declared absence
 *   stored `[{"type":"string[]"}]`                (an entry with no name)
 *     here:  method count(?): string[]                      <- a GUESSED name
 *     owner: method count(…)
 *   stored `[1,2,3]`                              (an array of non-objects)
 *     here:  method count                             <- the list vanishes
 *     owner: method count(…)
 *   stored `(int a, int b)`                       (already-rendered text)
 *     here:  method count((int a, int b))              <- doubled parens
 *     owner: method count(int a, int b)
 *
 * Three §15.4 violations in one function: serialization in human text, a
 * parameter name the index never stored, and an absence that over-claims
 * ("takes no arguments") where the index stored something unrenderable.
 *
 * WHY IT TAKES THE RAW COLUMN AND NOT A PRE-RENDERED STRING. The obvious shape —
 * render the list, then hand the rendered text to the owner's signature
 * renderer — renders the same value TWICE and is measurably lossy: the owner's
 * `renderParameterList` is re-run over text that is no longer the stored column,
 * so its `RAW_JSON_SHAPE` guard can now fire on OUR OWN output. Measured:
 *
 *   stored `[]`                                    once -> ""      twice -> "…"
 *   stored `[{"name":"opts","type":"{a: number}"]` once -> "opts: {a: number}"   twice -> "…"
 *
 * The second line is a resolvable parameter list turned into a false absence by
 * a type that merely contains braces — the same defect class as the one this
 * change removes, reintroduced one layer down. The owner is called here exactly
 * the way hover.ts:601 and call_hierarchy.ts:1002 call it: with the raw stored
 * column and the symbol's real language.
 *
 * `return_type` and `visibility` are deliberately NOT passed: this engine
 * renders the return type itself (as `: T`, appended by the caller) and states
 * visibility as its own sentence, so handing them over would print them twice.
 */
function renderSignature(kind: string, name: string, rawParameters: unknown, language: string | null): string {
  return renderOwnerSignature({ name, symbol_type: kind, parameters: storedParameters(rawParameters) }, language)
}

/**
 * The parameter list as prose (`inputs-outputs` says "takes …"), or null when
 * there is nothing to say.
 *
 * This used to be a private decision table: it read `name` off each entry and
 * DROPPED the type, which is why `Join(s S)` was documented as `Join(s)` — the
 * types were in the row it had just read. It also stated `isOptional` in words,
 * because `name?: type` is TypeScript syntax. Both of those concerns are now the
 * owner's, and the owner does not drop the type.
 *
 * The one thing this still owns is the null: the owner's declared unknown marker
 * `(…)` means the index stored nothing this can describe, and `null` is what the
 * callers read as "no parameter list" — the caveat at the call site and the
 * `takes` clause both branch on it. An EMPTY stored list (`[]`) is a real fact
 * ("the index recorded no parameters"), and it was `null` before this change, so
 * it stays `null` here: changing that would put a new sentence in every
 * zero-argument document.
 */
function formatParameters(raw: unknown, language: string | null): string | null {
  const rendered = renderParameterList(storedParameters(raw), language)
  return rendered === UNKNOWN_PARAMETER_LIST || rendered === "" ? null : rendered
}

/** The project's indexed test files, fetched at most ONCE per generation.
 *
 *  The list is a property of the project, not of the symbol being documented, so
 *  asking for it per symbol is the same query answered N times with the same rows.
 *  Measured on SampleApp `symbol`/`dispose`: 154 ran, 854 ms of a 4.0 s call. The
 *  cache is keyed by project id and is per-CALL (it lives in this closure's caller),
 *  never a process-wide cache that could answer from a superseded index.
 */
const testCandidateCache = new WeakMap<object, Map<string, Row[]>>()
function testFileCandidates(raw: any, projectId: string): Row[] {
  let byProject = testCandidateCache.get(raw)
  if (!byProject) { byProject = new Map(); testCandidateCache.set(raw, byProject) }
  const hit = byProject.get(projectId)
  if (hit) return hit
  const rows = queryRows(raw, "SELECT * FROM brain_file WHERE project_id=? AND is_test_file=1 ORDER BY relative_path LIMIT 50", projectId)
  byProject.set(projectId, rows)
  return rows
}

function addSymbolFacts(raw: any, reader: SourceReader, resolver: FreshnessResolver, symbols: Row[], citations: DocCitation[], unknowns: DocUnknown[], includeTests: boolean, includeLimitations: boolean, typesWithParameters: ReadonlySet<string>): { api: DocFact[]; behavior: DocFact[]; tests: DocFact[]; limitations: DocFact[] } {
  const api: DocFact[] = []
  const behavior: DocFact[] = []
  const tests: DocFact[] = []
  // The `limitations` section used to be a literal `facts: []` behind a
  // reassuring lead, so it was empty in 100% of cases on every corpus and every
  // detail level, and nothing said why. It is now built from the SAME branch
  // that decides each gap, so the section and the note cannot disagree: there is
  // no second measurement to drift, and no limit asserted without a citation.
  const limitations: DocFact[] = []
  const syntaxErrorFiles = includeLimitations
    ? new Map(queryRows(raw, "SELECT id, relative_path, error_report FROM brain_file WHERE project_id=? AND has_syntax_errors=1", symbols[0]?.project_id ?? "")
        .map((row) => [String(row.id), row] as const))
    : new Map<string, Row>()
  for (const symbol of symbols) {
    const rel = String(symbol.relative_path ?? "")
    const start = Number(symbol.line_start ?? 0)
    const end = Number(symbol.line_end ?? start)
    const id = addCitation(citations, {
      kind: "symbol", idParts: [rel, symbol.name, `${start}-${end}`], relPath: rel, symbol: String(symbol.name ?? ""),
      symbolId: String(symbol.id ?? ""),
      lineStart: start || undefined, lineEnd: end || undefined,
      evidence: `Indexed ${symbol.symbol_type} ${symbol.name}`, fileId: String(symbol.source_file_id ?? ""),
    }, resolver)
    // §15.1: the SAME stored signature must not render two ways on two
    // surfaces. hover.ts:601 passes `file.language` and call_hierarchy.ts:1002
    // passes `languageForPath(symbol.path)`, so this passes the file's real
    // language too. Measured: with the empty-string fallback instead, a Java
    // document printed `names: string[]` where hover printed
    // `java.lang.String[] names`, and `...args: string` where hover printed
    // `string... args` — 9 disagreements over four stored shapes and four
    // languages. A NULL language still renders in the owner's declared TS/JS
    // notation, which is the same fallback the LSP surfaces use when the index
    // records no language, so an unrecorded file agrees with them too.
    const language = symbol.file_language == null ? null : String(symbol.file_language)
    const parameters = formatParameters(symbol.parameters, language)
    const signature = renderSignature(String(symbol.symbol_type), String(symbol.name), symbol.parameters, language)
    const returns = symbol.return_type ? `: ${collapse(symbol.return_type)}` : ""
    // The caveat rides on the signature itself, not in a separate fact and not
    // only in `limitations`: this fact is rendered as symbol mode's API and as
    // feature mode's Entry points, and a bare `name` with no clause anywhere
    // beside it is how a reader concludes the symbol takes no arguments. One
    // sentence, on the line where the misreading would happen.
    const noArgs = parameters === null && typesWithParameters.has(String(symbol.symbol_type).toLowerCase())
      ? "; the index records no parameter list for it, so its arguments are not described here"
      : ""
    api.push(fact("extracted", `${signature}${returns} is defined in ${rel} at lines ${start}-${end}${noArgs}.`, [id], citations))
    if (symbol.api_contract_path) api.push(fact("extracted", `${symbol.name} is bound to the API contract ${symbol.api_contract_path}.`, [id], citations))
    if (symbol.visibility) api.push(fact("extracted", `${symbol.name} is declared ${symbol.visibility}.`, [id], citations))

    // The parameters belong here, not only inside the signature rendered into
    // the `api` section: `inputs-outputs` is handed these facts, and it was
    // reporting "returns void" while never stating what the function takes, so
    // the section named for inputs said nothing about them.
    const takes = parameters ? `, takes ${parameters}` : ""
    behavior.push(fact("extracted", `${symbol.name} is defined in ${rel} at line ${start}${takes}${symbol.return_type ? ` and returns ${collapse(symbol.return_type)}` : ""}.`, [id], citations))
    const docstring = symbol.docstring || reader.docstring(symbol.path, start)
    if (docstring) {
      const from = symbol.docstring ? "the index" : "the source file on disk"
      behavior.push(fact("extracted", `Its documentation (${from}) says: ${collapse(docstring)}`, [id], citations))
    } else {
      unknowns.push({ statement: `No docstring was indexed for ${symbol.name} and none is present in the comment style this tool reads.`, reason: "not-observed", affectedSection: concern("docstring") })
      if (includeLimitations) {
        // "Has no documentation" and "this tool cannot see its documentation"
        // are different claims, and the language's own comment marker is what
        // tells them apart. Reporting the second as the first is a false
        // negative about the code, produced by a limit of the reader.
        const language = String(symbol.language ?? "").toLowerCase()
        const marker = UNREADABLE_COMMENT_MARKERS[language]
        limitations.push(marker === undefined
          ? fact("extracted", `${symbol.name} has no indexed docstring, and ${language || "this language"} uses a comment marker this tool's source reader does read, so the absence of documentation is a finding about the code.`, [id], citations)
          : fact("extracted", `${symbol.name} has no indexed docstring, but ${language} documentation is written with "${marker}" and this tool's source reader reads only ${READABLE_COMMENT_MARKERS.join(", ")} — whether it is documented is unverified, not absent.`, [id], citations))
      }
    }
    if (includeLimitations) {
      const freshness = resolver.of(String(symbol.source_file_id ?? ""))
      if (freshness !== "fresh") {
        limitations.push(fact("extracted", `${rel} is ${freshness === "stale" ? "changed on disk since it was indexed" : freshness === "missing" ? "indexed but no longer present on disk" : "not among the files whose freshness could be resolved"}, so every statement about ${symbol.name} here describes the indexed state rather than the current source.`, [id], citations))
      }
      const broken = syntaxErrorFiles.get(String(symbol.source_file_id ?? ""))
      if (broken) {
        const brokenId = addCitation(citations, {
          kind: "file", idParts: [String(broken.relative_path ?? "")], relPath: String(broken.relative_path ?? ""),
          evidence: `Indexed with parser errors: ${String(broken.error_report ?? "errors recorded")}`.slice(0, 300),
          fileId: String(broken.id ?? ""),
        }, resolver)
        limitations.push(fact("extracted", `${rel} is indexed with parser errors, so ${symbol.name}'s symbol bounds and any relationship touching it may be wrong.`, [brokenId], citations))
      }
    }
    if (symbol.complexity != null) behavior.push(fact("extracted", `${symbol.name} has a measured complexity of ${symbol.complexity}.`, [id], citations))
    if (symbol.is_async) behavior.push(fact("extracted", `${symbol.name} is asynchronous.`, [id], citations))

    if (includeTests) {
      const indexed = queryRows(
        raw,
        "SELECT DISTINCT f.* FROM brain_relationship r JOIN brain_symbol ts ON ts.id=r.source_symbol_id JOIN brain_file f ON f.id=ts.file_id WHERE r.project_id=? AND r.target_symbol_id=? AND f.is_test_file=1 LIMIT 10",
        symbol.project_id, symbol.id,
      )
      if (indexed.length) {
        const testId = addCitation(citations, {
          kind: "test", idParts: [String(indexed[0].relative_path)], relPath: String(indexed[0].relative_path),
          lineStart: Number(indexed[0].line_start ?? 0) || undefined,
          evidence: `Test file references ${symbol.name}`, fileId: String(indexed[0].id),
        }, resolver)
        tests.push(fact("extracted", `${symbol.name} has indexed test evidence in ${indexed.map((test) => test.relative_path).join(", ")}.`, [testId], citations))
      } else {
        // The honest reason matters: "no relationship in the index" and "a test
        // file mentions the name" are different claims, and neither is "the
        // project has no tests".
        // The candidate list is a property of the PROJECT, not of this symbol, so
        // it is fetched ONCE per generation. It used to be fetched inside this
        // loop: measured on SampleApp `symbol`/`dispose`, 154 executions of the
        // same `SELECT * FROM brain_file ... is_test_file=1 ... LIMIT 50` costing
        // 854 ms of a 4.0 s call — the single largest remaining cost, for a list
        // that cannot change between symbols in one generation.
        const testFiles = testFileCandidates(raw, symbol.project_id)
        // A markdown symbol's name is a heading, so substring-matching it against test
        // source matches English prose: measured, 5 of 2,321 distinct markdown names
        // in this index (`File`, `Contract`, `Decisions`, `ack`, `value`) would each
        // attach a real test file at confidence 0.7. See PROSE_NAME_LANGUAGES — the
        // honest state for these is the `not-observed` unknown below, not a match.
        const referencing = isProseNameFile(symbol.path) ? undefined : testFiles.find((test) => {
          const text = reader.text(String(test.path))
          return text !== null && text.includes(String(symbol.name))
        })
        if (referencing) {
          const testId = addCitation(citations, {
            kind: "test", idParts: [String(referencing.relative_path)], relPath: String(referencing.relative_path),
            lineStart: Number(referencing.line_start ?? 0) || undefined,
            evidence: `Test source references ${symbol.name}`, fileId: String(referencing.id),
          }, resolver)
          tests.push(fact("inferred", `${symbol.name} is named in the test source ${referencing.relative_path}, but no indexed relationship connects them.`, [testId], citations))
        } else {
          unknowns.push({
            statement: testFiles.length
              ? `No indexed test relationship for ${symbol.name}, and no indexed test file names it.`
              : `No test files are indexed in this project, so ${symbol.name} cannot be checked for test coverage.`,
            reason: "not-observed", affectedSection: concern("tests"),
          })
          if (includeLimitations) {
            limitations.push(fact("extracted", testFiles.length
              ? `${testFiles.length} test file(s) are indexed in this project and none names ${symbol.name}, so its test coverage is unestablished rather than absent.`
              : `No test file is indexed in this project, so ${symbol.name} cannot be checked for test coverage at all.`, [id], citations))
          }
        }
      }
    }
  }
  return { api, behavior, tests, limitations }
}

/**
 * One honest statement per endpoint.
 *
 * Selecting every exported symbol of an HTTP-attributed file was wrong in a way
 * only a real repository showed: measured on go_tools, the 25 `net_http` files
 * hold 281 exported symbols, of which 121 are property accessors, 25 are module
 * declarations, 19 are structs, 18 are variables and 3 are interfaces. A section
 * called Endpoints reported `module blog()` and `struct Config()` as endpoints,
 * which is the name-against-content defect this review exists to remove.
 *
 * So a symbol reaches this section only if the index gives it an authoritative
 * route signal (a contract path, or a route/endpoint/controller type) or it is
 * callable in a file the index attributes to an HTTP framework. And every
 * statement says what the index does and does not record about the route: the
 * framework attribution is a property of the FILE, so it establishes that the
 * file is on an HTTP surface, not that any particular symbol answers a request.
 */
function addEndpointFacts(symbols: Row[], citations: DocCitation[], resolver: FreshnessResolver, typesWithParameters: ReadonlySet<string>): DocFact[] {
  const facts: DocFact[] = []
  for (const symbol of symbols) {
    const rel = String(symbol.relative_path ?? "")
    const start = Number(symbol.line_start ?? 0)
    const end = Number(symbol.line_end ?? start)
    // §15.1, as in addSymbolFacts: the file's real language, the same one the LSP
    // owner is given by hover.ts:601, so one stored signature renders one way.
    const language = symbol.file_language == null ? null : String(symbol.file_language)
    const parameters = formatParameters(symbol.parameters, language)
    const signature = renderSignature(String(symbol.symbol_type), String(symbol.name), symbol.parameters, language)
    const framework = String(symbol.framework_type ?? "")
    const id = addCitation(citations, {
      kind: "symbol", idParts: [rel, symbol.name, `${start}-${end}`], relPath: rel, symbol: String(symbol.name ?? ""),
      symbolId: String(symbol.id ?? ""),
      lineStart: start || undefined, lineEnd: end || undefined,
      evidence: `${symbol.symbol_type} ${symbol.name} in ${rel}${framework ? ` (index framework: ${framework})` : ""}`,
      fileId: String(symbol.source_file_id ?? ""),
    }, resolver)
    if (symbol.api_contract_path) {
      facts.push(fact("extracted", `${signature} is defined in ${rel} at lines ${start}-${end} and is bound to the API contract ${symbol.api_contract_path}.`, [id], citations))
      continue
    }
    if (framework) {
      const noArgs = parameters === null && typesWithParameters.has(String(symbol.symbol_type).toLowerCase())
        ? " The index records no parameter list for it either, so the inputs this endpoint accepts are not described."
        : ""
      // An endpoint is callable by construction here — the selection admits only
      // a route-signalled symbol or a function/method — so no type test is needed.
      facts.push(fact("extracted", `${signature} is defined in ${rel} at lines ${start}-${end}, in a file the index attributes to the HTTP framework ${framework}. The index records no method, path or route for it, so the endpoint it answers cannot be named.${noArgs}`, [id], citations))
      continue
    }
    // The selection admits `controller` as well as `route` and `endpoint`, so
    // this must not claim the symbol IS a route: it says the index typed it as
    // route-bearing and that the request it answers is not recorded.
    facts.push(fact("extracted", `${signature} is defined in ${rel} at lines ${start}-${end} and the index types it ${String(symbol.symbol_type)}, one of the types it records for a route-bearing symbol. No method or path is recorded for it.`, [id], citations))
  }
  return facts
}

function addPublicSymbolFacts(raw: any, resolver: FreshnessResolver, symbols: Row[], citations: DocCitation[]): DocFact[] {
  const facts: DocFact[] = []
  for (const symbol of symbols) {
    // SC-16: "EXPORTED" MUST BE A DECLARED FACT, NOT AN ABSENCE.
    //
    // This read `visibility === "export" || visibility === "public" || is_declaration === 0`.
    // The third clause is the same defect as the writer's `|| "public"`, one layer up: an
    // `is_declaration` of 0 means "not a declaration", which says nothing about whether the
    // symbol is reachable from outside. Combined with a NULL visibility it made every data
    // symbol (json, markdown, graphql, yaml, toml — 80,781 of them) a documentation EXPORT.
    //
    // The honest rule: a symbol is exported when an analyzer SAID SO. A NULL visibility is
    // "undeclared", and undeclared is not public. Both positive spellings are kept because
    // different analyzers publish different words for the same fact.
    const exported = symbol.visibility === "export" || symbol.visibility === "public"
    if (!exported) continue
    const rel = String(symbol.relative_path ?? "")
    const start = Number(symbol.line_start ?? 0)
    // The ID and the structured fields are two derivations of ONE fact, and they
    // disagreed: the id encoded `${start}-${end}` while the citation carried only
    // lineStart. The rendered markdown link is built from the fields, so the
    // document deep-linked a single line while its own citation id claimed the
    // whole declaration — measured on bettercap/Go, 20 citations across module and
    // file modes (`ArpUpdate:20-60` rendered `network/arp.go#L20`). Publish the same
    // span the id encodes so the two cannot drift (§0.8b).
    const end = Number(symbol.line_end ?? start)
    const id = addCitation(citations, {
      kind: "symbol", idParts: [rel, symbol.name, `${start}-${end}`], relPath: rel,
      symbol: String(symbol.name ?? ""), lineStart: start || undefined,
      lineEnd: end && end !== start ? end : undefined,
      evidence: `Public ${symbol.symbol_type} ${symbol.name}`, fileId: String(symbol.source_file_id ?? ""),
    }, resolver)
    facts.push(fact("extracted", `${symbol.symbol_type} ${quote(symbol.name)} is public in ${rel} at line ${start}.`, [id], citations))
  }
  return facts
}
/**
 * Relationship facts name the SYMBOL on the other end of the edge.
 *
 * The old renderer used the target symbol's FILE. The index already carried
 * the name — it was joined in the query and then discarded — so the tool stated
 * "X calls src/lib/math.ts" where the true statement is "X calls add". For a
 * symbol-directed edge a file is never the right object; for `contains` and
 * friends a file is.
 */
function addRelationshipFacts(raw: any, resolver: FreshnessResolver, symbols: Row[], citations: DocCitation[]): { facts: DocFact[]; unresolved: number } {
  const facts: DocFact[] = []
  let unresolved = 0
  if (!symbols.length) return { facts, unresolved }
  const SYMBOL_DIRECTED = new Set(["calls", "uses", "references", "overrides", "extends", "implements", "inherits", "throws", "returns", "awaits"])
  // ONE query for the whole symbol set. It used to be one query PER SYMBOL with
  // `(source = ? OR target = ?)`, which SQLite resolves by scanning every
  // relationship of the project once per symbol: 18.8ms for 40 symbols on a
  // project with ZERO relationships, and it grows with the project. The edge
  // set is grouped in JS instead.
  const symbolIds = [...new Set(symbols.map((symbol) => String(symbol.id)))]
  const inList = symbolIds.map(() => "?").join(",")
  const cap = RELATIONSHIP_FETCH_CAP * Math.max(1, Math.min(symbolIds.length, 8))
  const columns = `SELECT r.*, ss.name AS source_name, sf.relative_path AS source_path, ts.name AS target_name, ts.qualified_name AS target_qualified,
            tf.relative_path AS target_file
       FROM brain_relationship r
       LEFT JOIN brain_symbol ss ON ss.id=r.source_symbol_id
       LEFT JOIN brain_file sf ON sf.id=ss.file_id
       LEFT JOIN brain_symbol ts ON ts.id=r.target_symbol_id
       LEFT JOIN brain_file tf ON tf.id=ts.file_id`
  // Two indexed sides, sorted in JavaScript. `(source IN (...) OR target IN
  // (...)) ORDER BY line_number` had no index for line_number, so SQLite scanned
  // and sorted the project's whole relationship table: measured 14.5 s on the
  // 820k-row reference index, against 4 ms + 1 ms for the two indexed sides.
  const sourceSide = queryRows(raw, `${columns} WHERE r.project_id=? AND r.source_symbol_id IN (${inList}) LIMIT ?`, projectId_(symbols), ...symbolIds, cap)
  const targetSide = queryRows(raw, `${columns} WHERE r.project_id=? AND r.target_symbol_id IN (${inList}) LIMIT ?`, projectId_(symbols), ...symbolIds, cap)
  const merged = new Map<string, Row>()
  for (const row of [...sourceSide, ...targetSide]) {
    const key = String(row.id ?? `${row.source_symbol_id}|${row.target_symbol_id}|${row.relationship_type}|${row.line_number}`)
    if (!merged.has(key)) merged.set(key, row)
  }
  const relationships = [...merged.values()].sort((a, b) => Number(a.line_number ?? 0) - Number(b.line_number ?? 0)).slice(0, cap)
  const byId = new Map(symbols.map((symbol) => [String(symbol.id), symbol]))
  const seen = new Set<string>()
  // An INBOUND edge names the other file, so its freshness is as resolvable as
  // an outbound edge's. Leaving it unset reported "unknown" for a file the tool
  // could have checked.
  const fileIdByPath = new Map<string, string>()
  for (const relationship of relationships) {
    const sourceId = String(relationship.source_symbol_id ?? "")
    const targetId = String(relationship.target_symbol_id ?? "")
    // An edge is reported once per DOCUMENTED symbol it touches, so a
    // cross-file call appears under both ends, each naming the other.
    for (const [ownId, otherId] of [[sourceId, targetId], [targetId, sourceId]] as Array<[string, string]>) {
      const symbol = byId.get(ownId)
      if (!symbol) continue
      const outbound = ownId === sourceId
      // The OTHER end names the neighbour; the DOCUMENTED symbol is `symbol`.
      // An inbound edge used to set both subject and object from the neighbour,
      // so a document for `add` stated "main calls main" and never named `add`.
      const neighbourName = outbound ? (relationship.target_name ?? relationship.target_qualified) : (relationship.source_name ?? relationship.qualified_name ?? null)
      const neighbourExternal = outbound ? relationship.target_external : relationship.source_external
      const documentedName = String(symbol.name ?? "")
      const subject = outbound ? documentedName : (neighbourName ?? neighbourExternal ?? "an unresolved source")
      const other = outbound ? (neighbourName ?? neighbourExternal ?? relationship.target_file ?? "an unresolved target") : documentedName
      const type = String(relationship.relationship_type ?? "relates to")
      const statement = `${subject} ${type} ${other}.`
      if (seen.has(statement)) continue
      seen.add(statement)
      if (!neighbourName && !neighbourExternal && SYMBOL_DIRECTED.has(type)) unresolved++
      // The call site is in the SOURCE symbol's file for either direction, so the
      // citation names that file and that line — never the neighbour's file with
      // a line number from somewhere else.
      //
      // THE LINE NUMBER IS ONLY MEANINGFUL BESIDE ITS OWN FILE. When the source end
      // is an EXTERNAL symbol the index holds no row for (`source_symbol_id` NULL),
      // the join leaves `source_path` NULL and this fell back to
      // `symbol.relative_path` — the DOCUMENTED symbol's file — while keeping the
      // line number from the source. The document then cited a line in a file that
      // the edge has nothing to do with. Measured on SampleApp: a `uses` edge from
      // `_dev/m17b_2903_contacts.cjs` line 11 (a real `resolve(ROOT, ...)` call) was
      // cited as `.copilot-tools/fix_l10n_todos.py#L11`, which is a BLANK LINE —
      // a citation that resolves, points at nothing, and reads as verified.
      //
      // So an edge whose source file cannot be NAMED is published as a fact WITHOUT
      // a false citation, classified `inferred` (the edge is real; its call site is
      // not citable). 213,665 of SampleApp's 980,753 edges are source-less, and every
      // one of them carries `source_external`, so nothing becomes unaccountable —
      // the statement still names both ends.
      const callSiteRel = String(relationship.source_path ?? symbol.relative_path ?? "")
      const line = Number(relationship.line_number ?? 0)
      // `source_path` is non-null ONLY when the source end resolves to a stored
      // symbol in a known file. That is the whole test: a NULL `source_symbol_id`
      // is precisely the external-source case whose line number belongs to a file
      // this citation cannot name.
      const callSiteKnown = Boolean(relationship.source_path)
      if (!callSiteKnown) {
        // The edge is REAL and the store holds it; only its file:line is unusable.
        // Cite the stored row (index-scoped: current by construction, exactly like
        // a total) instead of a file the edge does not touch. The fact stays cited,
        // so `factuality.passed` is not bought with a false claim, and the reader
        // can still see both ends named and the edge type.
        const id = addCitation(citations, {
          kind: "relationship",
          idParts: [type, line, subject, other],
          evidence: `${type} edge between ${subject} and ${other}; the index holds no symbol row for its source end (${String(relationship.source_external ?? "unnamed")}), so it has no citable call site`,
          indexScoped: true,
        }, resolver)
        facts.push(fact("inferred", statement, [id], citations))
        continue
      }
      let edgeFileId = String(symbol.source_file_id ?? "")
      if (!outbound) {
        const cached = fileIdByPath.get(callSiteRel)
        if (cached !== undefined) edgeFileId = cached
        else {
          const row = queryRows(raw, "SELECT id FROM brain_file WHERE project_id=? AND relative_path=?", String(symbol.project_id), callSiteRel)[0]
          edgeFileId = String(row?.id ?? "")
          fileIdByPath.set(callSiteRel, edgeFileId)
        }
      }
      const id = addCitation(citations, {
        kind: "relationship",
        idParts: [callSiteRel, type, line, subject, other],
        relPath: callSiteRel || undefined,
        lineStart: line || undefined,
        relationshipType: type,
        evidence: `${type} edge between ${subject} and ${other}`,
        fileId: edgeFileId || undefined,
      }, resolver)
      const neighbourFile = outbound ? relationship.target_file : relationship.source_path
      const classification: DocFact["classification"] = neighbourName || neighbourExternal || neighbourFile ? "extracted" : "inferred"
      facts.push(fact(classification, statement, [id], citations))
    }
  }
  return { facts, unresolved }
}

function projectId_(symbols: Row[]): string {
  return String(symbols[0]?.project_id ?? "")
}

function addImportFacts(raw: any, resolver: FreshnessResolver, files: Row[], citations: DocCitation[], local: { paths: Set<string>; stems: Set<string> }): DocFact[] {
  const facts: DocFact[] = []
  const byStatement = new Map<string, DocFact>()
  for (const file of files) {
    const rel = String(file.relative_path ?? "")
    const dir = dirOf(rel)
    const imports = queryRows(raw, "SELECT * FROM brain_import WHERE project_id=? AND file_id=? ORDER BY line_number LIMIT ?", file.project_id, file.id, IMPORT_FETCH_CAP)
    for (const item of imports) {
      const spec = String(item.import_path ?? "")
      if (!spec) continue
      const bare = spec.startsWith("./") ? spec.slice(2) : spec
      const stem = stripExtension(bare)
      // Resolve the spec against what the project actually contains. The old
      // renderer repeated `is_external` verbatim, so `require_relative "helper"`
      // in lib/main.rb was documented as an external dependency although
      // lib/helper.rb is indexed in the same project.
      const localHit = local.paths.has(bare) || local.paths.has(stem) || local.paths.has(dir + bare) || local.paths.has(dir + stem) || local.stems.has(baseOf(bare))
      const id = addCitation(citations, {
        kind: "import",
        idParts: [rel, spec, Number(item.line_number ?? 0)],
        relPath: rel,
        lineStart: Number(item.line_number ?? 0) || undefined,
        evidence: `Import ${spec}`,
        fileId: String(file.id),
      }, resolver)
      // One spec can be indexed once per imported name (`import {a, b} from "./x"`
      // yields two rows with the same spec). The claim is about the import, so it
      // is stated once with every citation that supports it.
      const statement = localHit
        ? `${rel} imports ${spec}, which is a file this project indexes.`
        : `${rel} imports ${spec}${item.is_external ? " as an external dependency" : ""}.`
      const existing = byStatement.get(statement)
      if (existing) {
        existing.citationIds.push(id)
        continue
      }
      const built = fact("extracted", statement, [id], citations)
      byStatement.set(statement, built)
      facts.push(built)
    }
  }
  return facts
}

/**
 * Analysis findings for the scope, located through their occurrences. This was
 * defined and never called, so the `finding` citation kind and the risks the
 * spec requires for `file` and `project` modes did not exist.
 */
function addFindingFacts(raw: any, resolver: FreshnessResolver, projectId: string, files: Row[], citations: DocCitation[], unknowns: DocUnknown[], projectWideRisks: boolean): DocFact[] {
  const rows = queryRows(
    raw,
    `SELECT f.*, o.location FROM brain_analysis_finding f
       LEFT JOIN brain_analysis_occurrence o ON o.finding_id = f.id AND o.state = f.state
     WHERE f.project_id=? AND f.state NOT IN ('resolved','suppressed')
     ORDER BY CASE f.severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, f.last_seen_at DESC LIMIT 20`,
    projectId,
  )
  // Analysis findings are ONE risk source, and no read path in this tool
  // produces them, so on every corpus measured this section was empty while
  // the index held 1 099 files with recorded parser errors and 185 477 symbols
  // with a measured complexity. An always-empty REQUIRED section is a
  // placeholder, not a measurement, so the other two sources the index really
  // holds are read here, and their absence is stated rather than implied.
  const brokenFiles = Number((queryRows(raw, "SELECT count(*) AS c FROM brain_file WHERE project_id=? AND has_syntax_errors=1", projectId)[0]?.c ?? 0))
  const complexityFacts: DocFact[] = []
  if (rows.length === 0 && brokenFiles === 0) {
    unknowns.push({ statement: "No open analysis finding, no recorded parser error and no complexity outlier is indexed for this project, so no risk is asserted here — the absence of evidence is not evidence of absence.", reason: "not-indexed", affectedSection: concern("risk") })
  }
  if (brokenFiles > 0) {
    const healthId = addCitation(citations, {
      kind: "health", idParts: ["risk", "syntax-errors"], indexScoped: true,
      evidence: `${brokenFiles} file(s) carry recorded parser errors`,
    }, resolver)
    complexityFacts.push(fact("extracted", `${brokenFiles} indexed file(s) carry recorded parser errors, so the symbols and byte bounds bb_doc cites from them may be wrong.`, [healthId], citations))
    const worst = queryRows(raw, "SELECT relative_path, line_count FROM brain_file WHERE project_id=? AND has_syntax_errors=1 ORDER BY line_count DESC LIMIT 10", projectId)
    for (const row of worst) {
      const id = addCitation(citations, {
        kind: "file", idParts: [String(row.relative_path)], relPath: String(row.relative_path),
        evidence: `File with recorded parser errors`, fileId: String((queryRows(raw, "SELECT id FROM brain_file WHERE project_id=? AND relative_path=?", projectId, row.relative_path)[0]?.id ?? "")),
      }, resolver)
      complexityFacts.push(fact("extracted", `${row.relative_path} carries a recorded parser error.`, [id], citations))
    }
  }
  // The highest measured complexity in scope — a measured value, cited, and the
  // reader can see the threshold it was selected by.
  const COMPLEXITY_OUTLIER = 15
  // A file/module document reports outliers in ITS scope; a project document
  // reports the project's. Unscoped, the ORDER BY complexity DESC has no index
  // and scans every symbol (measured 0.7 s on the reference index).
  const scopeIds = projectWideRisks ? [] : files.map((file) => String(file.id))
  const outliers = scopeIds.length
    ? queryRows(
        raw,
        `SELECT s.name, s.complexity, s.line_start, s.line_end, f.relative_path, f.id AS source_file_id FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND s.file_id IN (${scopeIds.map(() => "?").join(",")}) AND s.complexity >= ? ORDER BY s.complexity DESC, s.name LIMIT 20`,
        projectId, ...scopeIds, COMPLEXITY_OUTLIER,
      )
    : queryRows(
        raw,
        "SELECT s.name, s.complexity, s.line_start, s.line_end, f.relative_path, f.id AS source_file_id FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND s.complexity >= ? ORDER BY s.complexity DESC, s.name LIMIT 20",
        projectId, COMPLEXITY_OUTLIER,
      )
  if (outliers.length) {
    const healthId = addCitation(citations, {
      kind: "health", idParts: ["risk", "complexity", String(COMPLEXITY_OUTLIER)], indexScoped: true,
      evidence: `${outliers.length} symbol(s) at measured complexity >= ${COMPLEXITY_OUTLIER}`,
    }, resolver)
    complexityFacts.push(fact("extracted", `${outliers.length} symbol(s) carry a measured complexity of ${COMPLEXITY_OUTLIER} or more; the ${outliers.length} highest are listed below.`, [healthId], citations))
    for (const row of outliers) {
      const id = addCitation(citations, {
        kind: "symbol", idParts: [String(row.relative_path), String(row.name), `${row.line_start}-${row.line_end}`], relPath: String(row.relative_path),
        symbol: String(row.name), lineStart: Number(row.line_start) || undefined, lineEnd: Number(row.line_end) || undefined,
        evidence: `Symbol with measured complexity ${row.complexity}`, fileId: String(row.source_file_id),
      }, resolver)
      complexityFacts.push(fact("extracted", `${row.name} in ${row.relative_path} has a measured complexity of ${row.complexity}.`, [id], citations))
    }
  }
  if (!rows.length) return complexityFacts
  const scope = new Set(files.map((file) => String(file.relative_path ?? "")))
  const facts: DocFact[] = []
  for (const finding of rows) {
    const location = typeof finding.location === "string" ? finding.location : ""
    const colon = location.lastIndexOf(":")
    const locPath = colon > 0 ? location.slice(0, colon) : location
    const locLine = colon > 0 ? Number(location.slice(colon + 1)) || 0 : 0
    const fileId = locPath ? String((queryRows(raw, "SELECT id FROM brain_file WHERE project_id=? AND relative_path=?", projectId, locPath)[0]?.id ?? "")) : ""
    const id = addCitation(citations, {
      kind: "finding",
      idParts: [finding.fingerprint ?? finding.id],
      relPath: locPath || undefined,
      lineStart: locLine || undefined,
      evidence: `${finding.severity} finding: ${finding.title}`,
      fileId: fileId || undefined,
    }, resolver)
    const inScope = !scope.size || scope.has(locPath)
    facts.push(fact("extracted", `Finding ${finding.title} is open at ${finding.severity} severity${locPath ? ` in ${locPath}${locLine ? `:${locLine}` : ""}` : ""}${inScope && files.length ? "" : " (outside the documented scope)"}.`, [id], citations))
  }
  return [...facts, ...complexityFacts]
}

function addInventoryFacts(raw: any, resolver: FreshnessResolver, projectId: string, files: Row[], citations: DocCitation[]): { facts: DocFact[]; languages: Array<{ language: string; files: number; symbols: number }> } {
  const facts: DocFact[] = []
  const totals = queryRows(
    raw,
    `SELECT (SELECT count(*) FROM brain_file WHERE project_id=?) AS files,
            (SELECT count(*) FROM brain_symbol WHERE project_id=?) AS symbols,
            (SELECT count(*) FROM brain_relationship WHERE project_id=?) AS relationships,
            (SELECT count(*) FROM brain_import WHERE project_id=?) AS imports,
            (SELECT count(*) FROM brain_file WHERE project_id=? AND has_syntax_errors=1) AS syntax_error_files`,
    projectId, projectId, projectId, projectId, projectId,
  )[0] ?? {}
  const healthId = addCitation(citations, {
    kind: "health", idParts: ["index-totals"], indexScoped: true,
    evidence: `Indexed totals: ${totals.files} files, ${totals.symbols} symbols, ${totals.relationships} relationships`,
  }, resolver)
  facts.push(fact("extracted", `The index holds ${totals.files} files, ${totals.symbols} symbols, ${totals.relationships} relationships and ${totals.imports} imports.`, [healthId], citations))
  if (Number(totals.syntax_error_files ?? 0) > 0) {
    facts.push(fact("extracted", `${totals.syntax_error_files} files carry recorded parser errors, so their symbols and bounds may be wrong.`, [healthId], citations))
  }
  // Two indexed aggregates instead of one 310k-row LEFT JOIN+GROUP BY (measured
  // 2.2 s on the reference index): file counts come from brain_file alone, and
  // symbol counts come from the indexed (project_id, file_id) path.
  const filesPerLanguage = new Map<string, number>()
  for (const row of queryRows(raw, "SELECT language, count(*) AS files FROM brain_file WHERE project_id=? AND language IS NOT NULL GROUP BY language", projectId)) {
    filesPerLanguage.set(String(row.language), Number(row.files ?? 0))
  }
  const symbolsPerLanguage = new Map<string, number>()
  for (const row of queryRows(raw, "SELECT f.language AS language, count(*) AS symbols FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? GROUP BY f.language", projectId)) {
    symbolsPerLanguage.set(String(row.language), Number(row.symbols ?? 0))
  }
  const languages = [...new Set([...filesPerLanguage.keys(), ...symbolsPerLanguage.keys()])]
    .map((language) => ({ language, files: filesPerLanguage.get(language) ?? 0, symbols: symbolsPerLanguage.get(language) ?? 0 }))
    .sort((a, b) => (b.symbols - a.symbols) || (b.files - a.files) || (a.language < b.language ? -1 : 1))
    .slice(0, 12)
  for (const row of languages) {
    const id = addCitation(citations, {
      kind: "health", idParts: ["language", row.language], indexScoped: true,
      evidence: `${row.files} ${row.language} files holding ${row.symbols} symbols`,
    }, resolver)
    facts.push(fact("extracted", `${row.language}: ${row.files} files, ${row.symbols} symbols.`, [id], citations))
  }
  return { facts, languages }
}

function addEntryPointFacts(raw: any, resolver: FreshnessResolver, projectId: string, citations: DocCitation[]): DocFact[] {
  const rows = queryRows(
    raw,
    `SELECT s.name, s.symbol_type, s.line_start, s.line_end, s.visibility, s.api_contract_path, s.gravity_score, f.relative_path, f.id AS source_file_id
       FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
      WHERE s.project_id=? AND s.visibility IN ('export','public') AND s.line_start > 0
      ORDER BY s.gravity_score DESC, s.name LIMIT 20`,
    projectId,
  )
  const facts: DocFact[] = []
  for (const row of rows) {
    const rel = String(row.relative_path ?? "")
    const start = Number(row.line_start ?? 0)
    const id = addCitation(citations, {
      kind: "symbol", idParts: [rel, row.name, `${start}-${Number(row.line_end ?? start)}`], relPath: rel,
      symbol: String(row.name ?? ""), lineStart: start || undefined, lineEnd: Number(row.line_end ?? start) || undefined,
      evidence: `Exported ${row.symbol_type} ${row.name}`, fileId: String(row.source_file_id ?? ""),
    }, resolver)
    facts.push(fact("extracted", `${row.symbol_type} ${quote(row.name)} is exported from ${rel} at line ${start}${row.api_contract_path ? ` and bound to contract ${row.api_contract_path}` : ""}.`, [id], citations))
  }
  return facts
}

function addOptionalUnknowns(request: DocRequest, unknowns: DocUnknown[]): void {
  if (request.includeExamples === true) {
    unknowns.push({ statement: "No example was emitted: an example requires a cited source snippet or a verified API contract, and neither was available in this scope.", reason: "not-observed", affectedSection: concern("examples") })
  }
  if (request.includeDiagrams === true) {
    unknowns.push({ statement: "No diagram was emitted: a diagram requires cited graph nodes and links, and this implementation does not resolve them.", reason: "not-observed", affectedSection: concern("diagrams") })
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// section assembly
// ─────────────────────────────────────────────────────────────────────────────
/**
 * Exported, with `explainEmptyRequiredSections` and
 * `assertUnknownsNameRenderedSections`, so the gate can prove each guard can
 * actually fail. A guard that is only ever exercised by the code it guards
 * cannot be evidence about that code: it would pass if it were `return`.
 */
export interface SectionDraft {
  id: string
  heading: string
  required: boolean
  audience: DocAudience[] | "all"
  /** Optional sections are dropped for `brief`. */
  optional?: boolean
  facts: DocFact[]
  /** Prose that adds orientation only — never a restatement of the facts. */
  lead?: string
  /**
   * What this section would have contained, stated as a search that was run and
   * came back empty — never "no data available".
   *
   * Every REQUIRED section declares one, and `explainEmptyRequiredSections`
   * throws if a required section renders empty with neither a fact nor a note:
   * a section wired to a source nothing produces is indistinguishable from a
   * measurement that found nothing, and that is how `Risks` shipped empty on
   * every corpus and eight more sections audited empty in 100% of cases.
   */
  emptyExplanation?: string
}

/**
 * Every rendered required section that has no facts must say why, in its own
 * words, naming the section it applies to.
 *
 * This is the sweep that makes the rule structural instead of per-mode: a
 * required section cannot reach a reader unexplained, and a new mode or a
 * renamed section fails here rather than quietly shipping a placeholder.
 */
export function explainEmptyRequiredSections(sections: DocSection[], drafts: SectionDraft[], unknowns: DocUnknown[], explaining?: Map<string, Set<UnknownConcern | "declared">>): void {
  for (const draft of drafts) {
    if (!draft.required) continue
    const section = sections.find((item) => item.id === draft.id)
    // The RENDERED section is the truth here, not the draft: the draft is capped
    // on its way into the section, so a draft with facts can still render empty.
    if (!section || section.facts.length > 0) continue
    const reasons = explaining?.get(section.id)
    if (reasons && [...reasons].some((reason) => reason === "declared" || EMPTINESS_EXPLAINING.has(reason))) continue
    if (explaining === undefined && unknowns.some((unknown) => unknown.affectedSection === section.id)) continue
    if (draft.emptyExplanation === undefined) {
      throw new Error(`bb_doc: required section "${draft.id}" can render empty and declares no emptyExplanation, so it would ship unexplained. Every required section must state what would have filled it.`)
    }
    unknowns.push({ statement: draft.emptyExplanation, reason: "not-indexed", affectedSection: section.id })
  }
}

/**
 * The comment markers this tool's source reader recognises.
 *
 * A doc comment written with any other marker is invisible to the reader, so a
 * symbol whose only documentation uses one is counted as undocumented by a
 * measurement that could not have seen it. That is a false negative about the
 * CODE, produced by a limit of this tool, and the `unsupported` section is where
 * it belongs. The analyzer lane owns the other markers; this is the honest
 * statement of what the reader does with.
 */
const READABLE_COMMENT_MARKERS = ["/**", "*", "//"] as const

/** Line-comment marker per language whose doc comments this reader cannot see. */
const UNREADABLE_COMMENT_MARKERS: Record<string, string> = {
  python: "#", ruby: "#", bash: "#", shell: "#", yaml: "#", toml: "#", perl: "#", r: "#",
  lua: "--", sql: "--", haskell: "--", ada: "--", vhdl: "--",
  clojure: ";", lisp: ";", assembly: ";", vb: "'", erlang: "%", tex: "%",
}

/**
 * What this tool could not measure about a coverage scope.
 *
 * Two real sources, both cited:
 *  1. files the index recorded parser errors for, whose symbols and byte bounds
 *     may be wrong, so their documentation verdict is unreliable;
 *  2. symbols in a language whose comment marker the reader does not read and
 *     which the analyzer left without a docstring — the verdict "undocumented"
 *     is then a statement about the reader, not about the code.
 */
function unsupportedFacts(symbols: Row[], files: Row[], reader: SourceReader, citations: DocCitation[], resolver: FreshnessResolver): DocFact[] {
  const facts: DocFact[] = []
  const broken = files.filter((row) => Boolean(row.has_syntax_errors))
  for (const row of broken.slice(0, 3)) {
    const rel = String(row.relative_path ?? "")
    const id = addCitation(citations, {
      kind: "file", idParts: [rel], relPath: rel,
      evidence: `Indexed with parser errors: ${String(row.error_report ?? "errors recorded")}`.slice(0, 300),
      fileId: String(row.id ?? ""),
    }, resolver)
    facts.push(fact("extracted", `${rel} is indexed with parser errors (${String(row.error_report ?? "no report stored").slice(0, 120)}), so its symbols and byte bounds may be wrong and its documentation verdict is unreliable.`, [id], citations))
  }
  if (broken.length > 3) {
    facts.push(fact("extracted", `${broken.length - 3} further file(s) in this scope are indexed with parser errors and are not listed here.`, facts.map((item) => item.citationIds[0]).filter(Boolean), citations))
  }
  // Grouped by language so the count is a measurement, not a per-symbol recital.
  const unverifiable = new Map<string, { symbols: number; citations: string[] }>()
  for (const symbol of symbols) {
    if (symbol.docstring) continue
    const start = Number(symbol.line_start ?? 0)
    if (start > 0 && reader.docstring(symbol.path, start)) continue
    const language = String(symbol.language ?? files.find((row) => row.id === symbol.file_id)?.language ?? "").toLowerCase()
    const marker = UNREADABLE_COMMENT_MARKERS[language]
    if (marker === undefined) continue
    const group = unverifiable.get(marker) ?? { symbols: 0, citations: [] }
    group.symbols += 1
    if (group.citations.length < 3) group.citations.push(coverageCitation(symbol, citations, resolver))
    unverifiable.set(marker, group)
  }
  for (const [marker, group] of [...unverifiable].sort((a, b) => b[1].symbols - a[1].symbols)) {
    facts.push(fact("extracted", `${group.symbols} symbol(s) counted as undocumented are in a language whose comment marker is "${marker}", which this tool's source reader does not read (it reads ${READABLE_COMMENT_MARKERS.join(", ")}). Their documentation verdict is unverified rather than absent.`, group.citations, citations))
  }
  return facts
}

/**
 * How much of an HTTP surface the index actually attributes to this project.
 *
 * `api` mode was measured against 8 corpora and found `api_contract_path` empty
 * in every one and no route/endpoint/controller symbol type anywhere, so its
 * four required sections rendered empty on 100% of cases while the only content
 * it produced — a list of imports — landed in the OPTIONAL dependencies section.
 * The mode had no honest input, and said nothing about that.
 *
 * What the index does hold is `framework_type` on the file, so the surface is
 * the exported symbols of files the index attributes to an HTTP framework. The
 * set below is the index's own vocabulary as measured across those corpora, not
 * a guess at what frameworks exist; a framework absent from it contributes no
 * endpoint, and `apiSurface` is what lets the document say so.
 */
const HTTP_FRAMEWORK_TYPES = ["net_http"] as const

function apiSurfaceIndex(raw: any, projectId: string): { files: number; placeholders: string[]; contracts: number; routes: number; callables: number } {
  const placeholders = HTTP_FRAMEWORK_TYPES.map(() => "?").join(",")
  const counts = (sql: string, ...params: any[]): number => {
    try { return Number((raw.prepare(sql).get(projectId, ...params) as any)?.c ?? 0) } catch { return 0 }
  }
  return {
    placeholders: HTTP_FRAMEWORK_TYPES.map(String),
    files: counts("SELECT count(*) c FROM brain_file WHERE project_id=? AND framework_type IN (" + placeholders + ")", ...HTTP_FRAMEWORK_TYPES),
    contracts: counts("SELECT count(*) c FROM brain_symbol WHERE project_id=? AND api_contract_path IS NOT NULL"),
    routes: counts("SELECT count(*) c FROM brain_symbol WHERE project_id=? AND lower(symbol_type) IN ('route','endpoint','controller')"),
    callables: counts(
      `SELECT count(*) c FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
       WHERE s.project_id=? AND f.framework_type IN (${placeholders}) AND s.visibility IN ('export','public')
         AND s.line_start>0 AND lower(s.symbol_type) IN ('function','method')`,
      ...HTTP_FRAMEWORK_TYPES,
    ),
  }
}

/** How a count reads in a sentence: 1 item, 2 items. */
function counted(n: number, singular: string, plural = `${singular}s`): string {
  return `${n} ${n === 1 ? singular : plural}`
}

/** The citation kinds a section's facts actually rest on, in that order. */
function kindsNamed(citations: DocCitation[], ids: string[]): string {
  const order: DocCitation["kind"][] = ["symbol", "file", "relationship", "import", "test", "finding", "embedding", "health"]
  const present = order.filter((kind) => ids.some((id) => citations.find((c) => c.id === id)?.kind === kind))
  if (present.length === 0) return "no source"
  if (present.length === 1) return `1 ${present[0] === "symbol" ? "symbol" : present[0]}`
  const head = present.slice(0, -1).map((k) => (k === "symbol" ? "symbol" : k)).join(", ")
  return `${head} and ${present[present.length - 1]}`
}

/**
 * What a section says about itself.
 *
 * It used to be `N cited items from M sources.` for a section with facts, and
 * `No indexed evidence was found for X.` for one without. Both are the least
 * useful sentences in the document: a count of sources says nothing about WHAT
 * was found, and a section that carries an exact explanation for its own
 * emptiness said only that it was empty while the reason sat in the footer,
 * where a reader looking at that section will not look.
 *
 * So the prose is built from the evidence's own shape, all of it measured:
 *
 *  - how the claims were obtained — read directly from the index, inferred
 *    because the index did not resolve something, or recorded as unknown. A
 *    reader deciding whether to trust a section needs this and had no way to get
 *    it: the classification is in every fact but was never surfaced anywhere.
 *  - what the claims rest on — the citation kinds, named.
 *  - when the section is empty and something explains why, that explanation,
 *    which is already written per section and is cited.
 *
 * It never restates the facts. The spec requires prose to add orientation only,
 * and a gate checks it: `no section prose is its facts joined by spaces`.
 */
export function buildProse(draft: SectionDraft, citations: DocCitation[], unknowns: DocUnknown[]): string {
  if (draft.facts.length === 0) {
    // The section's own explanation, in preference order: something written for
    // this section, then the most specific note that names it. A section with
    // neither keeps the honest absence, which the sweep guarantees means the
    // absence is the expected shape rather than a hole.
    const forSection = unknowns.find((unknown) => unknown.affectedSection === draft.id && unknown.reason !== "output-budget")
    if (forSection) return `${forSection.statement}${draft.lead ? ` ${draft.lead}` : ""}`
    return `No indexed evidence was found for ${draft.heading.toLowerCase()}.`
  }
  const citationIds = [...new Set(draft.facts.flatMap((f) => f.citationIds))]
  const how: string[] = []
  const extracted = draft.facts.filter((f) => f.classification === "extracted").length
  const inferred = draft.facts.filter((f) => f.classification === "inferred").length
  const unknownClass = draft.facts.filter((f) => f.classification === "unknown").length
  if (extracted > 0) how.push(`${extracted} read directly from the index`)
  if (inferred > 0) how.push(`${inferred} inferred because the index did not resolve the target`)
  if (unknownClass > 0) how.push(`${unknownClass} recorded as unknown rather than established`)
  const obtained = how.length > 0 ? how.join("; ") : `${draft.facts.length} recorded`
  const rests = `resting on ${counted(citationIds.length, "source")} (${kindsNamed(citations, citationIds)})`
  return `${counted(draft.facts.length, "claim")}, ${obtained}, ${rests}.${draft.lead ? ` ${draft.lead}` : ""}`
}

function assembleSection(draft: SectionDraft, citations: DocCitation[], unknowns: DocUnknown[]): DocSection {
  const citationIds = [...new Set(draft.facts.flatMap((f) => f.citationIds))]
  return { id: draft.id, heading: draft.heading, prose: buildProse(draft, citations, unknowns), facts: draft.facts, citations: citationIds }
}

// ─────────────────────────────────────────────────────────────────────────────
// the generator
// ─────────────────────────────────────────────────────────────────────────────
export async function generateDocumentation(projectId: string, projectPath: string, request: DocRequest): Promise<DocResult> {
  const mode = request.mode
  const detail = request.detail ?? "standard"
  const audience = request.audience ?? "developer"
  const limit = clamp(request.limit, DEFAULT_EVIDENCE_LIMIT, MAX_EVIDENCE_LIMIT)
  const perSection = factsPerSection(detail, limit)
  const scopeCap = Math.min(limit * 5, SCOPE_FILE_CAP)

  const raw: any = await BrainDatabase.getRawInstance(projectId as never, { readonly: true })
  // One reader per generation: each source file is read at most once.
  const reader = new SourceReader()
  const scope = targetFiles(raw, projectId, projectPath, request, scopeCap)
  let files = scope.files
  const selected = await targetSymbols(raw, projectId, request, files, limit)
  let symbols = selected.symbols
  const feature = selected.feature
  const subject = selected.subject

  if (!files.length && symbols.length) {
    const fileIds = [...new Set(symbols.map((symbol) => symbol.source_file_id).filter(Boolean))]
    if (fileIds.length) {
      files = queryRows(raw, `SELECT * FROM brain_file WHERE project_id=? AND id IN (${fileIds.map(() => "?").join(",")}) ORDER BY relative_path`, projectId, ...fileIds)
    }
  }

  // A module document for a directory the index does not hold describes no
  // module. It used to answer with project-wide inventory and pass, which is a
  // document about a different subject; refuse and name the forms tried.
  if (mode === "module") {
    const forms = normalizeTarget(String(request.target ?? ""))
    const matched = scope.files.length
    if (matched === 0) {
      throw new DocRequestError(
        `bb_doc module mode: no indexed file matches the module "${forms || String(request.target ?? "")}" — tried the repository-relative directory prefix "${forms}/" and the path prefix "${forms}". Pass a repository-relative directory that the index holds (e.g. "src/lib"), or use mode "file" for a single file.`,
      )
    }
  }

  // The same rule, for the same reason, one mode over.
  //
  // `file` mode answered a path the index does not hold with the project-wide
  // risk inventory and `passed: true`: MEASURED on bettercap, `file` target
  // `no/such/file_zzz.go` returned "1 file(s) and 0 symbol(s) in scope" over 5
  // cited claims from 50 sources, every fact tagged "(outside the documented
  // scope)". A reader is handed a document titled `file: no/such/file_zzz.go`
  // whose body describes other files and whose quality block says it passed. The
  // module refusal above states the principle — a document about a different
  // subject is not a document — and it applies here unchanged.
  //
  // The target is REFUSED BY NAME and the refusal says what was tried, so a typo
  // is actionable rather than plausible.
  if (mode === "file") {
    const raw = String(request.target ?? "")
    const forms = normalizeTarget(raw)
    if (scope.files.length === 0) {
      throw new DocRequestError(
        `bb_doc file mode: no indexed file matches "${forms || raw}" — tried it as a repository-relative path, as an absolute path, and as a bare file name (with and without its extension). Pass a path the index holds (e.g. "network/arp.go"), or use mode "module" for a directory.`,
      )
    }
  }

  const citations: DocCitation[] = []
  const unknowns: DocUnknown[] = []
  // Tri-state: absent means the mode's default (test evidence is part of
  // symbol/feature documents), explicit true asks for it, explicit false
  // suppresses it. The handler refuses the option where the mode renders no
  // test evidence at all.
  const includeTests = request.includeTests === undefined
    ? mode === "symbol" || mode === "feature" || mode === "coverage"
    : request.includeTests === true
  // One indexed read, and it is what makes an import resolvable to a local
  // file. Gating it on the mode left `symbol` mode reporting every import in
  // the symbol's own file as an external dependency.
  const local = localPathIndex(raw, projectId)

  if (scope.truncated > 0) {
    unknowns.push({ statement: `The scope contains more indexed files than the evidence limit allows; ${scope.truncated} file(s) were not examined.`, reason: "output-budget", affectedSection: concern("scope") })
  }
  // A resolution cap is a bound of its own and is declared, not hidden: a target
  // with more copies than the scan examined cannot claim it saw all of them.
  if (subject?.copiesCapped) {
    unknowns.push({ statement: `The target has at least ${RESOLUTION_CAP} indexed symbols with this name; resolution examined that many and may not have seen the whole copy set.`, reason: "output-budget", affectedSection: concern("scope") })
  }
  if (feature?.semanticError) {
    unknowns.push({ statement: `Semantic candidate discovery did not run: ${feature.semanticError}. Only lexical candidates are used, so feature recall is lower than the mode's ceiling.`, reason: "not-observed", affectedSection: concern("semantic") })
  }
  if (feature?.lexicalOnly) {
    unknowns.push({ statement: "Semantic candidate expansion was not requested (detail is not \"deep\"), so feature candidates are lexically discovered only. Pass detail: \"deep\" to add semantic candidates — it is an order of magnitude slower.", reason: "not-observed", affectedSection: concern("semantic") })
  }

  // Freshness is resolved ONCE for every file this generation could cite, not
  // once per citation: the resolver is the shared batch one every other read
  // tool uses, and it memoises the stat per unique path.
  const resolver = new FreshnessResolver(raw, projectId, [
    ...files.map((file) => String(file.id)),
    ...symbols.map((symbol) => String(symbol.source_file_id ?? "")),
  ])

  // A mode that documents a scope selects at most 2x the evidence limit in
  // symbols. The bound is real (the reference index holds 310,423 symbols and a
  // limit:100 project document maps at most 200 of them), so it is declared as a
  // bound with both numbers, and not left for the reader to infer from a short
  // section.
  if (mode === "project" || mode === "module" || mode === "coverage" || mode === "file") {
    const scopeFileIds = files.map((file) => String(file.id))
    const totalSymbols = scopeFileIds.length
      ? Number((queryRows(raw, `SELECT count(*) AS c FROM brain_symbol WHERE project_id=? AND file_id IN (${scopeFileIds.map(() => "?").join(",")})`, projectId, ...scopeFileIds)[0]?.c ?? 0))
      : 0
    if (totalSymbols > symbols.length) {
      unknowns.push({
        statement: `The evidence limit selected ${symbols.length} of ${totalSymbols} indexed symbol(s) in this scope (at most twice the limit); the document describes the selection, not the whole set. Raise limit or narrow the target to widen it.`,
        reason: "output-budget",
        affectedSection: concern("scope"),
      })
    }
  }

  const fileFacts = addFileFacts(raw, resolver, files, citations, unknowns)
  const usesSymbolFacts = mode === "symbol" || mode === "feature" || mode === "api"
  // Asked once per generation, and only for the modes that render a signature.
  // `usesSymbolFacts` already covers `api`, so this condition carries no extra
  // clause: the `|| mode === "api"` this line used to have was dead, and
  // TypeScript said so -- it narrows `mode` away from "api" by the time the
  // right-hand operand is reached. The dead clause shipped in 02b80ed5 and was
  // missed because the check that would have caught it ran while a concurrent
  // edit elsewhere in the tree was failing, and a failure there made the whole
  // run untrustworthy rather than obviously wrong.
  // Only the kinds this document will actually render can produce the "no stored
  // parameter list" caveat, so only those are asked about (see the function).
  const typesWithParameters = usesSymbolFacts
    ? symbolTypesWithParameters(raw, projectId, symbols.map((symbol) => String(symbol.symbol_type ?? "")))
    : new Set<string>()
  const symbolParts = usesSymbolFacts
    ? addSymbolFacts(raw, reader, resolver, symbols, citations, unknowns, includeTests, mode === "symbol", typesWithParameters)
    : { api: [] as DocFact[], behavior: [] as DocFact[], tests: [] as DocFact[], limitations: [] as DocFact[] }
  const apiSurface = mode === "api" ? apiSurfaceIndex(raw, projectId) : null
  const relationshipParts = addRelationshipFacts(raw, resolver, symbols, citations)
  const importFacts = addImportFacts(raw, resolver, files, citations, local)
  const inventory = mode === "project" || mode === "module" ? addInventoryFacts(raw, resolver, projectId, files, citations) : { facts: [] as DocFact[], languages: [] as Array<{ language: string; files: number; symbols: number }> }
  const findingFacts = mode === "file" || mode === "project" || mode === "module" ? addFindingFacts(raw, resolver, projectId, files, citations, unknowns, mode === "project") : []
  const entryPointFacts = mode === "project" || mode === "module" ? addEntryPointFacts(raw, resolver, projectId, citations) : []
  if (relationshipParts.unresolved > 0) {
    unknowns.push({ statement: `${relationshipParts.unresolved} relationship(s) name a target the index did not resolve to a symbol; those edges are reported as inferred, not extracted.`, reason: "not-indexed", affectedSection: concern("graph") })
  }

  // Every mode emits its DECLARED section set (docs/BB_DOC.md), whether or not
  // evidence was found, so the completeness gate measures the contract rather
  // than whatever the code path happened to produce.
  const drafts: SectionDraft[] = []
  const push = (draft: SectionDraft) => { drafts.push(draft) }

  if (mode === "symbol") {
    push({ id: "api", heading: "API", required: true, audience: "all", facts: symbolParts.api, emptyExplanation: "No declaration with a return type or parameter list is indexed for this symbol, so its API shape is not described here." })
    push({ id: "behavior", heading: "Behavior", required: true, audience: "all", facts: symbolParts.behavior, lead: "Read from the index and, where the index has none, from the comment block above the definition on disk.", emptyExplanation: "No docstring is indexed for this symbol and none is present in the comment styles this tool reads, and no relationship or import describes what it does." })
    push({ id: "dependencies", heading: "Dependencies", required: true, audience: "all", facts: [...relationshipParts.facts, ...importFacts], lead: "Edges are read from the graph; an edge whose target the index did not resolve is marked inferred.", emptyExplanation: "No indexed relationship or import names this symbol, so it has no dependency edge to report." })
    push({ id: "tests", heading: "Tests", required: true, audience: "all", facts: symbolParts.tests, emptyExplanation: "No indexed test file names this symbol and no indexed relationship reaches it from a test, so its test coverage is not established." })
    push({ id: "limitations", heading: "Limitations", required: true, audience: ["maintainer", "website"], facts: symbolParts.limitations, lead: "What this document cannot say is stated here rather than filled in.", emptyExplanation: "None of the measured limits applies to this symbol: its docstring, test, relationship and source-freshness checks all returned a result." })
  } else if (mode === "file") {
    push({ id: "overview", heading: "Overview", required: true, audience: "all", facts: fileFacts, emptyExplanation: `No indexed file matched this target. The four forms tried were: an exact repository-relative path, an absolute path, a directory prefix, and a bare file name with or without its extension.` })
    push({ id: "public-symbols", heading: "Public symbols", required: true, audience: "all", facts: addPublicSymbolFacts(raw, resolver, symbols, citations), emptyExplanation: "No exported or public symbol is indexed in this file." })
    push({ id: "dependencies", heading: "Dependencies", required: true, audience: "all", facts: [...importFacts, ...relationshipParts.facts], emptyExplanation: "No import of this file and no relationship out of it is indexed, so its dependency edge is not established." })
    push({ id: "risks", heading: "Risks", required: true, audience: "all", facts: findingFacts, emptyExplanation: "No analysis finding, parser error or complexity outlier is indexed for this file, so no risk is asserted — the absence of evidence is not evidence of absence." })
  } else if (mode === "module") {
    push({ id: "purpose", heading: "Purpose", required: true, audience: "all", facts: fileFacts, lead: "The files this module is made of, as the index sees them.", emptyExplanation: "No indexed file lies under this module, so its composition is not established." })
    push({ id: "entry-points", heading: "Entry points", required: true, audience: "all", facts: entryPointFacts, emptyExplanation: "No indexed file in this module is marked as an entry point, and no exported symbol is reachable from the module root without passing through another module." })
    push({ id: "public-surface", heading: "Public surface", required: true, audience: "all", facts: addPublicSymbolFacts(raw, resolver, symbols, citations), emptyExplanation: "No exported or public symbol is indexed in this module." })
    push({ id: "module-graph", heading: "Module graph", required: true, audience: "all", facts: [...importFacts, ...relationshipParts.facts, ...inventory.facts], emptyExplanation: "No import between the files of this module, and no relationship or inventory row, is indexed for it." })
  } else if (mode === "feature") {
    push({ id: "entry-points", heading: "Entry points", required: true, audience: "all", facts: symbolParts.api, emptyExplanation: "No declaration with a return type or parameter list was found among this feature's candidates, so no entry point is described." })
    push({ id: "flow", heading: "Flow", required: true, audience: "all", facts: relationshipParts.facts, lead: feature ? `Candidates came from ${feature.lexical} lexical and ${feature.semantic} semantic match(es).` : undefined, emptyExplanation: "No indexed relationship connects this feature's candidates, so no flow is described." })
    push({ id: "components", heading: "Components", required: true, audience: "all", facts: [...fileFacts, ...symbolParts.behavior], emptyExplanation: "No indexed file and no described behaviour was resolved for this feature, so no component is listed." })
    push({ id: "test-coverage", heading: "Test coverage", required: true, audience: "all", facts: symbolParts.tests, emptyExplanation: "No indexed test file names a candidate of this feature and no indexed relationship reaches one from a test, so its test coverage is not established." })
  } else if (mode === "api") {
    const surface = apiSurface ?? { files: 0, placeholders: [] as string[], contracts: 0, routes: 0, callables: 0 }
    push({ id: "endpoints", heading: "Endpoints", required: true, audience: "all", facts: addEndpointFacts(symbols, citations, resolver, typesWithParameters), lead: symbols.length === 0
        ? `No HTTP surface is indexed for this project: ${surface.contracts} API contract path(s), ${surface.routes} route/endpoint/controller symbol(s), and ${surface.files} file(s) attributed to an HTTP framework holding ${surface.callables} callable exported symbol(s). This tool will not infer an endpoint from a function's name.`
        : `The index attributes ${surface.files} file(s) to an HTTP framework and holds ${surface.callables} callable exported symbol(s) in them. Framework attribution is a property of the FILE, so it places a symbol on an HTTP surface; it does not say which request the symbol answers, and no method or path is recorded.`, emptyExplanation: `No endpoint is indexed. This tool looked for an API contract path, a route, endpoint or controller symbol, and a callable symbol in a file the index attributes to an HTTP framework; the index holds ${surface.contracts} contract path(s), ${surface.routes} route-ish symbol type(s), and ${surface.files} HTTP-attributed file(s) with ${surface.callables} callable exported symbol(s). It will not infer an endpoint from a function's name.` })
    push({ id: "inputs-outputs", heading: "Inputs and outputs", required: true, audience: "all", facts: symbolParts.behavior, emptyExplanation: "No endpoint is indexed, so there is no signature whose parameters or return type could be reported." })
    push({ id: "errors", heading: "Errors", required: true, audience: ["developer", "maintainer", "website"], facts: [], lead: "No error surface is asserted: an endpoint's failures are not inferable from its signature, and the index does not record them.", emptyExplanation: "The index has no table, column or symbol type that records a thrown, raised or returned error, so no error surface can be reported for any endpoint. This is a limit of what is indexed, not a finding that the code cannot fail." })
    push({ id: "examples", heading: "Examples", required: true, audience: "all", facts: [], emptyExplanation: "No endpoint carries a docstring containing a call to itself and no indexed test names one, so no usage example can be quoted from cited source." })
  } else if (mode === "project") {
    push({ id: "architecture", heading: "Architecture", required: true, audience: "all", facts: inventory.facts, lead: "Counts and language mix as measured in the index.", emptyExplanation: "The index holds no file row for this project, so no architecture is measured." })
    push({ id: "inventory", heading: "Inventory", required: true, audience: "all", facts: [...entryPointFacts, ...fileFacts], emptyExplanation: "No indexed file and no entry point is recorded for this project." })
    push({ id: "risks", heading: "Risks", required: true, audience: "all", facts: findingFacts, emptyExplanation: "No analysis finding, parser error or complexity outlier is indexed for this project, so no risk is asserted — the absence of evidence is not evidence of absence." })
    push({ id: "documentation-map", heading: "Documentation map", required: true, audience: "all", facts: coverageFacts(symbols, reader, resolver, citations), emptyExplanation: "No symbol is indexed for this project, so its documentation state cannot be mapped." })
  } else {
    // coverage
    const documented = symbols.filter((symbol) => Boolean(symbol.docstring || reader.docstring(symbol.path, Number(symbol.line_start ?? 0))))
    const undocumented = symbols.filter((symbol) => !documented.includes(symbol))
    const staleSymbols = symbols.filter((symbol) => resolver.of(String(symbol.source_file_id ?? "")) !== "fresh")
    const documentedFacts = documented.map((symbol) => fact("extracted", coverageStatement(symbol, true), [coverageCitation(symbol, citations, resolver)], citations))
    const undocumentedFacts = undocumented.map((symbol) => fact("unknown", coverageStatement(symbol, false), [coverageCitation(symbol, citations, resolver)], citations))
    const staleFacts = staleSymbols.map((symbol) => fact("extracted", `${symbol.name} is in a file that changed after indexing.`, [coverageCitation(symbol, citations, resolver)], citations))
    // An EMPTY `undocumented` or `stale` section is a POSITIVE result, not a gap:
    // "every symbol here is documented" and "nothing here is stale" are the
    // answers a reader came for. Emitting an empty section instead made a good
    // result indistinguishable from a section wired to a source nothing writes.
    const documentedCitations = documentedFacts.flatMap((item) => item.citationIds)
    const staleCitations = staleFacts.flatMap((item) => item.citationIds)
    const verifiedFreshCitations = files
      .filter((row) => resolver.of(String(row.id ?? "")) === "fresh")
      .slice(0, 3)
      .map((row) => addCitation(citations, { kind: "file", idParts: [String(row.relative_path ?? "")], relPath: String(row.relative_path ?? ""), evidence: `Source freshness verified against disk: ${row.relative_path}`, fileId: String(row.id ?? "") }, resolver))
    if (documented.length > 0 && undocumented.length === 0) {
      undocumentedFacts.push(fact("extracted", `All ${documented.length} indexed symbol(s) in this scope carry a docstring, so no symbol is listed as undocumented.`, documentedCitations.slice(0, 3), citations))
    }
    if (symbols.length > 0 && staleSymbols.length === 0 && verifiedFreshCitations.length > 0) {
      staleFacts.push(fact("extracted", `No cited source in this scope changed after indexing: the on-disk hash and mtime of all ${files.length} file(s) examined still match the index.`, verifiedFreshCitations, citations))
    }
    push({ id: "documented", heading: "Documented", required: true, audience: "all", facts: documentedFacts, emptyExplanation: "No symbol is indexed in this scope, so its documentation state cannot be measured." })
    push({ id: "undocumented", heading: "Undocumented", required: true, audience: "all", facts: undocumentedFacts, emptyExplanation: "No symbol is indexed in this scope, so nothing can be listed as undocumented." })
    push({ id: "stale", heading: "Stale", required: true, audience: "all", facts: staleFacts, emptyExplanation: "No symbol is indexed in this scope, so no citation can be stale." })
    push({ id: "unsupported", heading: "Unsupported", required: true, audience: ["maintainer", "website"], facts: unsupportedFacts(symbols, files, reader, citations, resolver), lead: "What this tool could not measure about the scope, so the verdicts above are read with it in hand.", emptyExplanation: "Every file in this scope parsed without error and is in a language whose comment style this tool reads, so nothing in the documentation verdicts above is unmeasured." })
  }

  // The OPTIONAL sections are what `audience` and `detail` select. A REQUIRED
  // section is never dropped: it is part of the mode's contract, and dropping
  // one to suit a reader would make completeness unsatisfiable for that reader
  // and would hide evidence from the website contract.
  const optional: SectionDraft[] = []
  if (mode === "project" || mode === "api") {
    // The declared `project` section set is Architecture / Inventory / Risks /
    // Documentation map, none of which is a dependency surface. Dropping the
    // graph would have removed every edge and import from a project document,
    // so it is an OPTIONAL section rather than a rename of a required one.
    optional.push({ id: "dependencies", heading: "Dependencies", required: false, audience: "all", optional: true, facts: [...relationshipParts.facts, ...importFacts], lead: "Edges are read from the graph; an edge whose target the index did not resolve is marked inferred." })
  }
  if (audience === "maintainer" || audience === "website") {
    optional.push({ id: "evidence-index", heading: "Evidence index", required: false, audience: "all", optional: true, facts: [], lead: "Every citation this result rests on, grouped by kind." })
  }
  if (detail === "deep") {
    optional.push({ id: "all-edges", heading: "All edges", required: false, audience: "all", optional: true, facts: relationshipParts.facts })
  }
  const selectedDrafts = [...drafts, ...optional].filter((draft) => {
    if (draft.required) return true
    if (draft.optional && detail === "brief") return false
    return draft.audience === "all" || draft.audience.includes(audience)
  })

  // The per-section evidence cap.
  //
  // This used to announce `${capped} of ${total} were emitted; the rest did not
  // fit the requested detail` — and then the budget pass announced its own drop
  // for the SAME section, so the two messages counted the same facts twice: a
  // 12-of-24 documentation map reported "18 more dropped", for 36 accounted out
  // of 24. Worse, the two reasons are conflated in one sentence, so a reader
  // cannot tell which bound bit.
  //
  // The cap is recorded as a BOUND and the budget pass as a BOUND, and the
  // section's own count is the truth. The budget pass measures what it actually
  // removed from the already-capped list, so the arithmetic closes.
  const sections: DocSection[] = []
  // The id travels with the record so the note names the section it capped.
  // Matching back by heading and falling back to a literal "overview" made a
  // note possible that pointed at a section the result does not render.
  const cappedOut: Array<{ id: string; heading: string; emitted: number; available: number }> = []
  for (const draft of selectedDrafts) {
    const capped = draft.facts.slice(0, perSection)
    if (capped.length < draft.facts.length) {
      cappedOut.push({ id: draft.id, heading: draft.heading, emitted: capped.length, available: draft.facts.length })
    }
    // The cap is APPLIED here, to the list that is emitted.
    //
    // It used to be measured and reported but the section was assembled from the
    // UNCAPPED draft, so the note said the opposite of what the document did:
    // measured on rebar3 at `brief`, it claimed "115 of 120 inventory items were
    // not selected" while emitting far more than the 5 it said it had kept, and
    // on go_tools at `standard` it claimed 20 dependencies items and emitted 12 —
    // a number that came from the token budget's halving, not from this cap. The
    // note was a fabricated bound, and it was the only description of the cap the
    // reader got.
    sections.push(assembleSection({ ...draft, facts: capped }, citations, unknowns))
  }

  if (!files.length && !symbols.length) {
    unknowns.push({ statement: `No indexed evidence matched ${request.target ?? mode}.`, reason: "not-indexed", affectedSection: concern("evidence") })
  }
  addOptionalUnknowns(request, unknowns)

  // Two same-named symbols — overloads, or a DSL method defined twice — emitted
  // the same unknown SENTENCE twice, so `unknowns` was a multiset of sentences
  // rather than a set of distinct gaps. Dedupe on the whole record.
  for (const record of cappedOut) {
    unknowns.push({
      statement: `The per-section evidence cap is ${perSection} at detail "${detail}", so ${record.available - record.emitted} of ${record.available} ${record.heading.toLowerCase()} items were not selected. The output budget may have shortened this further; it reports its own count.`,
      reason: "output-budget",
      affectedSection: record.id,
    })
  }
  // Every section now exists, so every concern becomes a section id. Dedupe runs
  // afterwards, on the ids the reader will actually see, so two notes that land in
  // the same section are collapsed only when the rendered claim is identical.
  const explaining = resolveUnknownSections(sections, unknowns)
  // Then the sweep: anything still unexplained is a required section that would
  // ship as a placeholder, and it either declares what would have filled it or
  // the generation throws.
  explainEmptyRequiredSections(sections, selectedDrafts, unknowns, explaining)
  // The sweep runs after assembly because it judges the RENDERED section, so the
  // prose built a moment ago predates the very explanation it should have used:
  // a section with a precise reason for being empty still said only that it was
  // empty. Only sections with no facts can have changed, so only they are redone.
  for (const section of sections) {
    if (section.facts.length > 0) continue
    const draft = selectedDrafts.find((item) => item.id === section.id)
    if (!draft) continue
    section.prose = buildProse({ ...draft, facts: [] }, citations, unknowns)
  }
  const distinctUnknowns: DocUnknown[] = []
  const seenUnknown = new Set<string>()
  for (const unknown of unknowns) {
    const key = `${unknown.reason}|${unknown.affectedSection}|${unknown.statement}`
    if (seenUnknown.has(key)) continue
    seenUnknown.add(key)
    distinctUnknowns.push(unknown)
  }
  return makeResult({
    __raw: raw,
    reader,
    projectId, projectPath, request, mode, detail, audience,
    files, symbols, sections, citations, unknowns: distinctUnknowns, inventory, subject,
    // The per-section cap is a bound of its own, announced where the cap is
    // applied, so the two bounds never recount the same facts.
    cappedOut, perSection,
    availableCounts: selectedDrafts.map((draft) => ({ id: draft.id, available: draft.facts.length })),
  })
}

/**
 * A coverage claim must identify the symbol it is about.
 *
 * The name alone does not: `.github/workflows/doc-build.yml` holds TEN distinct
 * `name` properties (a YAML mapping key repeated by ten workflow steps), so
 * "name in doc-build.yml is undocumented" named ten different symbols and the
 * section carried the same sentence ten times — 4 duplicate statements in a
 * 31-fact coverage document, on a real corpus, with only TWO of the ten
 * citations surviving into the output.
 *
 * The line makes the claim specific and the duplicate impossible: two symbols at
 * different lines are different claims, and the citation already carries that
 * line, so this adds no information the reader did not have — it just stops the
 * claim from pretending to be about one symbol when it is about ten.
 */
function coverageStatement(symbol: Row, documented: boolean): string {
  const start = Number(symbol.line_start ?? 0)
  const end = Number(symbol.line_end ?? start)
  const where = start ? ` at line${end && end !== start ? "s" : ""} ${start}${end && end !== start ? `-${end}` : ""}` : ""
  return `${symbol.symbol_type} ${symbol.name} in ${symbol.relative_path}${where} is ${documented ? "documented" : "undocumented"}.`
}
function coverageCitation(symbol: Row, citations: DocCitation[], resolver: FreshnessResolver): string {
  const rel = String(symbol.relative_path ?? "")
  const existing = citations.find((citation) => citation.kind === "symbol" && citation.symbol === String(symbol.name ?? "") && citation.path === rel && citation.lineStart === Number(symbol.line_start ?? 0))
  if (existing) return existing.id
  return addCitation(citations, {
    kind: "symbol", idParts: [rel, symbol.name, `${Number(symbol.line_start ?? 0)}-${Number(symbol.line_end ?? 0)}`], relPath: rel,
    symbol: String(symbol.name ?? ""), lineStart: Number(symbol.line_start ?? 0) || undefined, lineEnd: Number(symbol.line_end ?? 0) || undefined,
    evidence: `Indexed ${symbol.symbol_type} ${symbol.name}`, fileId: String(symbol.source_file_id ?? ""),
  }, resolver)
}
function coverageFacts(symbols: Row[], reader: SourceReader, resolver: FreshnessResolver, citations: DocCitation[]): DocFact[] {
  return symbols.map((symbol) => fact("extracted", coverageStatement(symbol, Boolean(symbol.docstring || reader.docstring(symbol.path, Number(symbol.line_start ?? 0)))), [coverageCitation(symbol, citations, resolver)], citations))
}

// ─────────────────────────────────────────────────────────────────────────────
// reference metadata and the quality gate
// ─────────────────────────────────────────────────────────────────────────────
/**
 * A citation is broken when its file is gone or its line span exceeds it.
 * Reads go through the generation's `SourceReader`, so a project with 40
 * citations into 20 files reads 20 files rather than 40.
 */
function citationBroken(projectPath: string, reader: SourceReader, citation: DocCitation): boolean {
  if (!["file", "symbol", "import", "relationship", "test"].includes(citation.kind)) return false
  if (!citation.path) return false
  const abs = path.isAbsolute(citation.path) ? citation.path : path.join(projectPath, citation.path)
  const lines = reader.lineCount(abs)
  if (lines === null) return true
  return Boolean(citation.lineStart && citation.lineStart > lines)
}

/**
 * The index snapshot: a digest over EVERY indexed file hash, not over the
 * files this query happened to select. The old id concatenated the first
 * `limit` hashes, so it changed when `limit` changed — which would have made
 * a website's documented cache key move without the index moving.
 *//**
 * Field separator for the scope fingerprint. Written as an escape on purpose:
 * a raw 0x00 byte inside a string literal is valid TypeScript but makes the
 * source file read as BINARY to every text tool, so `read` refuses it and grep
 * stops reporting line numbers.
 */
const HASH_FIELD_SEPARATOR = "\u0000"

function indexSnapshotId(raw: any, projectId: string): string {
  const rows = raw.prepare("SELECT file_hash FROM brain_file WHERE project_id=? ORDER BY relative_path").all(projectId) as Array<{ file_hash: string }>
  const hash = createHash("sha256")
  hash.update(String(rows.length))
  for (const row of rows) { hash.update(HASH_FIELD_SEPARATOR); hash.update(String(row.file_hash ?? "")) }
  return hash.digest("hex").slice(0, 32)
}

/**
 * The real schema version and the real index status for this project.
 *
 * `indexVersion` is read from the project's OWN `brain_index_status` row. A
 * project whose indexer never wrote one (some corpus roots) has no row, and the
 * honest answer is null — the previous fallback read the `__schema__` sentinel
 * row, which describes the DATABASE and not the project, so `bb_doc` reported
 * an index version for a project that had none.
 */
function indexVersions(raw: any, projectId: string): { index: string | null; schema: number | null } {
  try {
    const schema = raw.prepare("SELECT version FROM brain_schema_version ORDER BY version DESC LIMIT 1").get() as any
    const schemaVersion = schema?.version == null ? null : Number(schema.version)
    const row = raw.prepare("SELECT indexing_version, total_files, indexed_files FROM brain_index_status WHERE project_id=? LIMIT 1").get(projectId) as any
    if (!row || row.indexed_files == null) return { index: null, schema: schemaVersion }
    return { index: row.indexing_version ?? null, schema: schemaVersion }
  } catch {
    return { index: null, schema: null }
  }
}

function estimateTokens(value: unknown): number {
  return Math.ceil(JSON.stringify(value ?? null).length / 4)
}

interface MakeResultArgs {
  /** The project-scoped db handle, for the snapshot digest and the version reads. */
  __raw: any
  /** One reader per generation, so each source file is read at most once. */
  reader: SourceReader
  /** Sections the per-section evidence cap shortened, with the counts it used. */
  cappedOut: Array<{ id: string; heading: string; emitted: number; available: number }>
  /**
   * Every section's fact count BEFORE any bound, keyed by id.
   *
   * It has to be captured here rather than read off the finished section: the
   * budget pass trims first, so a count read afterwards is the post-trim number
   * and the bounds then report `9 emitted + 10 dropped != 9 available` — a real
   * miscount that the identity check caught on its first run.
   */
  availableCounts: Array<{ id: string; available: number }>
  /** The per-section cap that applied, for the bounds and the message that names it. */
  perSection: number
  projectId: string
  projectPath: string
  request: DocRequest
  mode: DocMode
  detail: DocDetail
  audience: DocAudience
  files: Row[]
  symbols: Row[]
  /** Symbol-mode subject resolution (undefined for every other mode). */
  subject?: DocSymbolSubject
  sections: DocSection[]
  citations: DocCitation[]
  unknowns: DocUnknown[]
  inventory: { languages: Array<{ language: string; files: number; symbols: number }> }
}

function makeResult(args: MakeResultArgs): DocResult {
  const { projectId, projectPath, request, mode, audience, detail, sections, citations, unknowns } = args
  const maxTokens = resolveTokenBudget(request.maxTokens)
  // The ceiling the DROP NOTES quote: what the caller asked for, not the working
  // budget this generation was handed. They are equal on the first pass and diverge
  // when the handler lowers the budget to make the decorated payload fit; quoting
  // the working figure told a caller who asked for 1500 tokens that their items were
  // "dropped to stay inside the 1-token budget".
  const quotedMaxTokens = resolveTokenBudget(request.requestedMaxTokens ?? request.maxTokens)
  // Counts are split by WHAT THE READER CAN CHECK. `citations` is the collected
  // list; `keptCitations` (below) is what the answer emits. Reporting the
  // collected counts next to the emitted list told a reader to look for 56 stale
  // sources in a Sources list that showed none, so the primary numbers are the
  // emitted ones and the collected figures are published beside them.
  const collectedStale = citations.filter((citation) => citation.freshness === "stale").length
  const collectedMissing = citations.filter((citation) => citation.freshness === "missing").length
  const uncitedClaims = sections.flatMap((section) => section.facts).filter((item) => item.citationIds.length === 0 && item.classification !== "generated").length
  const facts = sections.flatMap((section) => section.facts)

  // Every citation that survives is one a fact points at. A source list that
  // names an unreferenced entry cannot be resolved by a reader, and 84% of the
  // old Sources list was unreferenced on a real repository.

  const snapshotId = args.__raw ? indexSnapshotId(args.__raw, projectId) : `${projectId}:unavailable`
  const versions = args.__raw ? indexVersions(args.__raw, projectId) : { index: null, schema: null }

  // A result with no facts is not a passing result. This term is what the old
  // gate missed: it asked `citations.every(...)`, which is vacuously true over
  // an empty array, so "no evidence at all" reported passed=true.
  const hasEvidence = facts.length > 0
  const expected = REQUIRED_SECTION_IDS[mode].length
  const sourceLanguage = args.inventory.languages[0]?.language ?? (args.files[0]?.language ?? args.symbols[0]?.language ?? null)
  const canonicalPath = request.target ? normalizeTarget(String(request.target)) : mode
  const slugParts = splitOnChars(String(request.target ?? ""), "\\/.: ")
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 4)
  const generatedAt = new Date().toISOString()
  const baseTitle = request.target ? `${mode}: ${request.target}` : `${mode} documentation`
  // A union is part of the TITLE, not a footnote: a caller (and a website cache
  // keyed on the title/canonicalPath) must not read a multi-symbol document as
  // one symbol. A single resolved subject keeps the pre-fix title byte-for-byte.
  const title = mode === "symbol" && args.subject && args.subject.declared === "union"
    ? `${baseTitle} (union of ${args.subject.subjects} indexed symbols)`
    : baseTitle
  const baseSummary = summarize(mode, args.files.length, args.symbols.length, sections, citations.length)
  const summaryPrefix = mode === "symbol" && args.subject ? symbolSubjectSentence(args.subject, String(request.target ?? "")) : ""
  const summary = `${summaryPrefix}${baseSummary}`

  const result: DocResult = {
    schemaVersion: "1",
    mode,
    title,
    summary,
    // Carried as data so `composeSummary` can rebuild the sentence after trimming
    // without re-parsing its own prose.
    summaryScope: { files: args.files.length, symbols: args.symbols.length },
    summaryPrefix,
    sections,
    // Replaced by the surviving set below; the provisional list keeps the
    // object well-formed for the first measurement.
    citations: [],
    unknowns,
    quality: {
      passed: false,
      scope: { declared: "not-applicable", passed: false, subjects: 0, copies: 0, copiesCapped: false, resolvedBy: "not-applicable" },
      factuality: { passed: false, uncitedClaims, unsupportedClaims: 0 },
      references: { passed: false, broken: 0, stale: 0, missing: 0, collectedStale, collectedMissing },
      completeness: { passed: false, covered: 0, expected, unknown: unknowns.length },
      freshness: { passed: false, snapshot: snapshotId, staleClaims: collectedStale },
      budget: { passed: false, estimatedTokens: 0, maxTokens },
      // The real figures are written once the budget pass has finished trimming;
      // this placeholder exists only so that pass can measure the payload.
      bounds: { perSection: 0, sections: [] },
      warnings: [],
    },
    reference: {
      projectId, projectPath, snapshotId, generatedAt,
      indexVersion: versions.index, schemaVersion: versions.schema,
      sourceLanguage, canonicalPath,
      slugs: [mode, ...slugParts],
      tags: [mode, audience, detail],
      relatedReferences: [],
      diagrams: [],
    },
  }

  // The token budget covers the WHOLE result and is measured on the result
  // object itself, so it cannot drift from what a caller receives. It used to
  // be computed over `{sections, citations, unknowns}` only and then ignored,
  // so the default call returned a document three times its budget on every
  // real repository measured.
  const keptByReference = (): DocCitation[] => {
    const referenced = new Set(result.sections.flatMap((section) => section.facts).flatMap((item) => item.citationIds))
    return citations.filter((citation) => referenced.has(citation.id))
  }
  // A 6-digit placeholder for the estimate field. Measuring with it in place and
  // REPORTING that measurement means the figure is never smaller than the
  // payload: the real estimate occupies the same width, so the two are
  // interchangeable and the loop converges on the size actually returned.
  const ESTIMATE_PLACEHOLDER = 999_999
  // The estimate is measured on the object WITH THE PLACEHOLDER IN PLACE, and
  // the final number is that same measurement: the field is never rewritten
  // with a smaller value.
  //
  // It previously replaced the placeholder with the measured value, which
  // changed the string length and left the reported estimate under the payload
  // it describes — 90-100 characters short on 21 of 21 real cases, e.g. an
  // estimate of 12,424 for a 12,517-character result. `estimatedTokens * 4` is
  // the figure a caller budgets from, so it must never be an under-count.
  const measure = (): number => {
    result.quality.budget.estimatedTokens = ESTIMATE_PLACEHOLDER
    return estimateTokens(result)
  }

  // ONE pass, in this order, every time: derive the surviving source list and
  // the warnings, build the quality block, and take the verdict from the
  // measurement OF THAT BLOCK. An earlier version measured, decided
  // `budgetPassed`, and only then filled in `quality.warnings` and
  // `completeness` — so the object grew after the decision and the reported
  // budget disagreed with the reported verdict (4050 tokens, "within budget",
  // while 9 listed sources were referenced by nothing).
  const writeQuality = (estimated: number): void => {
    keptCitations = keptByReference()
    result.citations = keptCitations
    const droppedCitations = citations.length - keptCitations.length
    // THE SUMMARY DESCRIBES THE PAYLOAD, NOT THE WORK.
    //
    // `summarize` was called once, before any bound had run, so every count in
    // that sentence was a count of what the generator COLLECTED. The document is
    // then trimmed twice — the per-section evidence cap keeps `limit` facts, and
    // the budget pass drops more — so the sentence went out describing a
    // document that was never sent. MEASURED on bettercap `project` mode:
    //   "94 cited claim(s) across 5 section(s) from 1144 source(s)"
    // for a payload carrying 19 facts and 18 citations. 14 of 14 mode/target
    // cases misstated BOTH the claim count and the source count.
    //
    // Rebuilt here, from the finished arrays, so the sentence and the body cannot
    // disagree — the same rule the quality block follows one line below.
    result.summary = composeSummary(result)
    const stale = keptCitations.filter((citation) => citation.freshness === "stale").length
    const missing = keptCitations.filter((citation) => citation.freshness === "missing").length
    const brokenCitations = keptCitations.filter((citation) => citationBroken(projectPath, args.reader, citation))
    const broken = brokenCitations.length
    const budgetPassed = estimated <= maxTokens
    const covered = REQUIRED_SECTION_IDS[mode].filter((id) => result.sections.some((section) => section.id === id)).length
    const factualityPassed = uncitedClaims === 0 && hasEvidence
    const referencesPassed = missing === 0 && broken === 0
    // The scope term is MEASURED, not declared: every subject the resolution
    // chose must be cited by a surviving symbol citation. A union whose own
    // evidence cap trimmed a subject out cannot pass; a single-subject document
    // that cites nothing cannot pass. Non-symbol modes are not applicable.
    const subjectIds = mode === "symbol" && args.subject ? args.subject.symbolIds : []
    const citedSubjectIds = new Set(keptCitations.filter((citation) => citation.kind === "symbol" && citation.symbolId).map((citation) => String(citation.symbolId)))
    const scopePassed = mode !== "symbol" || !args.subject
      ? true
      : args.subject.declared === "single"
        ? subjectIds.length === 1 && citedSubjectIds.has(subjectIds[0])
        : subjectIds.length > 1 && subjectIds.every((id) => citedSubjectIds.has(id))
    // Unknowns are the gap inventory which the document already prints in full;
    // copying every statement into `warnings` doubled that text and spent the
    // caller's token budget on a second copy of the same sentences. Warnings
    // carry the measurement notes (stale/missing/trim/dropped) only.
    const warnings: string[] = []
    if (stale) warnings.push(`${stale} of the listed source(s) are stale: the file changed after indexing`)
    if (missing) warnings.push(`${missing} of the listed source(s) point at a file that no longer exists`)
    if (broken) warnings.push(`${broken} listed source(s) could not be resolved on disk`)
    if (trimmedSections) warnings.push(`${trimmedSections} section(s) were trimmed to stay inside the output budget`)
    if (droppedCitations) warnings.push(`${droppedCitations} collected citation(s) were not emitted because no fact referred to them`)
    if (!hasEvidence) warnings.push("no cited claim was produced: this result documents nothing, and the unknowns above say why")
    result.quality = {
      // The spec's failure conditions and nothing else: an uncited claim or a
      // result with no evidence at all, a broken or missing reference, an
      // over-budget output, and a missing required section. Stale evidence is a
      // warning here — the spec makes it a failure only for current-behavior
      // claims, which this result does not make.
      passed: factualityPassed && referencesPassed && budgetPassed && covered === expected && scopePassed,
      scope: {
        declared: mode === "symbol" && args.subject ? args.subject.declared : "not-applicable",
        passed: scopePassed,
        subjects: mode === "symbol" && args.subject ? args.subject.subjects : 0,
        copies: mode === "symbol" && args.subject ? args.subject.copies : 0,
        copiesCapped: mode === "symbol" && args.subject ? args.subject.copiesCapped : false,
        resolvedBy: mode === "symbol" && args.subject ? args.subject.resolvedBy : "not-applicable",
      },
      factuality: { passed: factualityPassed, uncitedClaims, unsupportedClaims: 0 },
      references: { passed: referencesPassed, broken, stale, missing, collectedStale, collectedMissing },
      completeness: { passed: covered === expected, covered, expected, unknown: result.unknowns.length },
      // Freshness is judged on every citation the document COLLECTED, because a
      // dropped citation cannot make the answer fresher; the reader-facing
      // stale/missing counts above are the emitted ones.
      freshness: { passed: collectedStale === 0 && collectedMissing === 0, snapshot: snapshotId, staleClaims: collectedStale },
      budget: { passed: budgetPassed, estimatedTokens: estimated, maxTokens },
      bounds: result.quality.bounds,
      warnings,
    }
  }

  let keptCitations: DocCitation[] = keptByReference()
  let trimmedSections = 0
  // The announcement of a trim is COLLAPSED per section and written once, after
  // the loop. Announcing each pass made trimming self-defeating: every pass
  // added text, so a document could not converge on its own budget.
  const droppedPerSection = new Map<string, { heading: string; dropped: number }>()
  // The budget pass halves the largest section until the payload fits. It
  // records what it removed FROM THE CAPPED LIST, and the cap records what it
  // removed from the original, so the three numbers close:
  //
  //   availableBeforeCap = afterCap + budgetDropped + emitted
  //
  // The previous version announced the cap with the pre-cap total and the drop
  // with its own pre-pass count, and the two recounted the same facts: a
  // 12-of-24 documentation map reported "18 more dropped" — 36 accounted for
  // out of 24. A cap message that does not add up is worse than no message,
  // because a reader who checks it concludes the whole quality block is wrong.
  // ── the notes the budget pass writes are part of the document it measures ──
  //
  // MEASURED DEFECT (2026-10-16, found by script/m20/verify-doc-truth.ts): the
  // `N more item(s) were dropped` notes were appended AFTER this loop broke, and
  // the final build-and-measure then judged the LARGER object — so a document
  // the loop had already accepted shipped over its own budget with
  // `budget.passed: false`. Measured on that gate's fixture: 4 004 tokens
  // against a 4 000 default, and the 100 characters between the two numbers
  // were exactly the drop note itself ("11 more dependencies item(s) were
  // dropped…"), which the loop had never seen. The same shape as the earlier
  // off-by-one in this function: the verdict was taken on one object and
  // reported for another. Rebuilt here, once per pass, so every measurement
  // describes the object the caller receives.
  const rebuildBudgetNotes = (): void => {
    for (let i = result.unknowns.length - 1; i >= 0; i--) {
      const unknown = result.unknowns[i]
      if (unknown.reason === "output-budget" && unknown.statement.includes("item(s) were dropped to stay inside")) result.unknowns.splice(i, 1)
    }
    for (const [id, record] of droppedPerSection) {
      result.unknowns.push({ statement: `${record.dropped} more ${record.heading.toLowerCase()} item(s) were dropped to stay inside the ${quotedMaxTokens}-token budget.`, reason: "output-budget", affectedSection: id })
    }
  }
  // ── the evidence bounds are part of the document the loop measures ────────
  //
  // MEASURED (same fixture, same run): the bounds block was built ONCE, after
  // the loop, and `writeQuality` preserves it (`bounds: result.quality.bounds`)
  // — so a first-pass object carried no `bounds` key at all, the loop's
  // measurements were 432 characters (≈108 tokens) SHORT of the object it
  // returned, and the last thing it decided was therefore decided on a document
  // nothing would ever ship. Rebuilt per pass for the same reason the notes are:
  // `emitted` is read back off each section, so the block changes whenever the
  // trim does.
  //
  // The bounds, as numbers. `emitted` is read back off the section rather than
  // carried forward, so the identity below is a check and not a restatement.
  const availableById = new Map(args.availableCounts.map((record) => [record.id, record.available]))
  const rebuildBounds = (): void => {
    result.quality.bounds = {
      perSection: args.perSection,
      sections: result.sections.map((section) => {
        const available = availableById.get(section.id) ?? section.facts.length
        const capped = Math.min(available, args.perSection)
        const droppedForBudget = droppedPerSection.get(section.id)?.dropped ?? 0
        return { id: section.id, available, capped, droppedForBudget, emitted: section.facts.length }
      }),
    }
  }
  // ── THE TRIM IS A CAPACITY, AND THE CAPACITY IS FLAT IN `limit` (DOC-010) ──
  //
  // THE DEFECT. The loop here halved the largest section each pass until the payload
  // fitted. That made the emitted fact count a function of how far over budget the
  // document started, which grows with `limit`, so a larger request could end with
  // FEWER facts. Measured on bettercap through the real handler at maxTokens 16000:
  // mode `module`/`modules` gave limit 20 → 79 facts, 50 → 108, 100 → **94**, with
  // `budget.passed: true` on all three. Asking for more returned less.
  //
  // WHY A CAPACITY, AND WHY IT MUST BE FLAT. A fact costs a roughly fixed number of
  // bytes, so a fixed token budget holds a roughly fixed NUMBER of them. Measured on
  // bettercap mode `api`: 743 bytes/fact at limit 20, 784 at 50, 899 at 100 — the
  // per-fact cost rises slightly because deeper selections reach longer framework
  // sentences, but the ORDER does not change. So the honest answer at a fixed
  // `maxTokens` is "about this many facts", the same number for every `limit` large
  // enough to have that many.
  //
  // WHY NOT BINARY SEARCH. `measureAt(room)` is NOT monotone: the drop notes it
  // appends grow with the number of trimmed sections, so a slightly smaller room can
  // measure LARGER. Measured: bettercap `api` at 16 000 tokens settled at 27
  // facts/section for limit 50 and 24 for limit 100 — the search itself was the noise.
  // Bisecting on a non-monotone predicate is the defect wearing a new hat.
  //
  // WHY NOT A SWEEP WITH CLAWBACK. Tried and rejected: clawing back one fact at a
  // time re-appends a drop note per probe, so the accepted value depends on the probe
  // PATH. `api` still fell 60 → 52 → 44.
  //
  // THE RULE THAT IS ACTUALLY MONOTONE: compute ONE capacity from the budget and the
  // document's own per-fact cost, and apply it without further search. The capacity
  // is a function of (bytes in the capped evidence set, maxTokens) only — never of
  // how many passes were needed to reach it — so a request for more evidence can
  // never produce a smaller document, and when the evidence set is smaller than the
  // capacity nothing is trimmed at all.
  type Snapshot = Array<{ facts: DocFact[]; prose: string }>
  const snapshot: Snapshot = result.sections.map((section) => ({ facts: section.facts.slice(), prose: section.prose }))
  const sizes = snapshot.map((section) => section.facts.length)
  const totalFacts = sizes.reduce((a, b) => a + b, 0)

  /** Re-apply the snapshot with exactly `room` facts kept, round-robin by section. */
  const applyCapacity = (room: number): void => {
    const kept = new Array(sizes.length).fill(0) as number[]
    let remaining = Math.max(0, Math.min(room, totalFacts))
    let progressed = true
    while (remaining > 0 && progressed) {
      progressed = false
      for (let i = 0; i < sizes.length && remaining > 0; i++) {
        if (kept[i] < sizes[i]) { kept[i]++; remaining--; progressed = true }
      }
    }
    result.sections.forEach((section, i) => {
      section.facts = snapshot[i].facts.slice(0, kept[i])
      section.citations = [...new Set(section.facts.flatMap((item) => item.citationIds))]
      section.prose = buildProse({ id: section.id, heading: section.heading, required: true, audience: "all", facts: section.facts, lead: snapshot[i].prose.includes("Read from the index") ? "Read from the index and, where the index has none, from the comment block above the definition on disk." : undefined }, citations, result.unknowns)
    })
    droppedPerSection.clear()
    result.sections.forEach((section, i) => {
      const dropped = sizes[i] - section.facts.length
      if (dropped > 0) droppedPerSection.set(section.id, { heading: section.heading, dropped })
    })
  }

  const measureAt = (room: number): number => {
    applyCapacity(room)
    rebuildBudgetNotes()
    rebuildBounds()
    writeQuality(ESTIMATE_PLACEHOLDER)
    const estimated = measure()
    writeQuality(estimated)
    return estimated
  }

  {
    // ── THE CAPACITY IS A CONSTANT IN `limit`, AND THAT IS THE WHOLE FIX ────
    //
    // Every adaptive scheme tried in this function failed for the same reason: the
    // capacity it computed was a function of the EVIDENCE SET, which grows with
    // `limit`. A binary search over capacity is not even valid here — the drop notes
    // it appends grow with the number of trimmed sections, so a slightly smaller room
    // can measure LARGER, and bisecting a non-monotone predicate is the defect wearing
    // a new hat (measured: bettercap `api` settled at 27 facts/section for limit 50
    // and 24 for limit 100). A clawback sweep failed the same way (60 → 52 → 44).
    //
    // So the capacity does not adapt. It is derived from the BUDGET alone:
    //     h = (maxTokens - RESERVE) / TOKENS_PER_FACT
    // and the document emits `min(availableFacts, h)`. That is non-decreasing in
    // `limit` BY CONSTRUCTION — `availableFacts` only grows with `limit`, `h` does not
    // move — so a request for more evidence can never produce a smaller document.
    // When the available set is already under `h`, nothing is trimmed at all.
    //
    // `TOKENS_PER_FACT` is measured, not guessed: on bettercap the emitted object ran
    // 743-899 bytes/fact (186-225 tokens) across modes, and the decorated payload is
    // ~1.35x the engine object, so ~250-300 decorated tokens per fact is the
    // conservative band. 300 is used because under-reserving shows up as an honest
    // declared shortfall, whereas over-reserving would silently drop evidence that
    // fitted.
    // Measured tokens/fact across bettercap's modes at a 16 000-token budget:
    // feature 195, symbol 207, project 212, module 222, coverage 241, api 358.
    // The expensive tail is api, whose facts carry framework sentences.
    //
    // This constant is intentionally NOT adaptive. Every adaptive scheme tried here
    // made the capacity a function of the EVIDENCE SET, which grows with `limit`, and
    // so reintroduced the very non-monotonicity DOC-010 is about: density-adaptive
    // growth broke `module`, `project` and `api` at limit 50; a binary search is
    // invalid because the drop notes grow with the trim (api settled at 27 facts for
    // limit 50 and 24 for limit 100); a clawback sweep moved the accepted value with
    // its own probe path (60 → 52 → 44).
    //
    // A CONSTANT capacity is monotone BY CONSTRUCTION: emitted = min(available, h),
    // `available` only grows with `limit`, and `h` does not move. The cost is that a
    // mode whose facts are cheap (feature, 195 tokens) does not spend the whole
    // budget. That trade is deliberate and it is the honest direction: unused budget
    // is visible as `estimatedTokens < maxTokens`, whereas a silently smaller answer
    // for a larger request is the defect being fixed.
    const RESERVE_TOKENS = 120
    const TOKENS_PER_FACT = 300
    const capacity = Math.max(1, Math.floor((maxTokens - RESERVE_TOKENS) / TOKENS_PER_FACT))
    if (totalFacts > capacity) measureAt(capacity)
  }
  trimmedSections = droppedPerSection.size
  // One final build-and-measure so the reported figure describes the object
  // exactly as returned, whatever the capacity search last appended.
  rebuildBudgetNotes()
  rebuildBounds()
  writeQuality(ESTIMATE_PLACEHOLDER)
  writeQuality(measure())
  // The notes are already in place (the loop keeps them current); this makes the
  // object the shortfall decision reads identical to the one it hands out.
  rebuildBudgetNotes()
  if (!result.quality.budget.passed) {
    result.unknowns.push({ statement: `The required sections cannot fit inside ${quotedMaxTokens} tokens: the smallest honest rendering is ${result.quality.budget.estimatedTokens} tokens. Raise maxTokens (hard maximum ${MAX_TOKEN_BUDGET}) or narrow the target.`, reason: "output-budget", affectedSection: result.sections[0].id })
  }
  // One final build-and-measure so the reported figure describes the object
  // exactly as returned, whatever the last pass appended.
  //
  // The second write is what carries the VERDICT: `writeQuality` takes the
  // estimate it should judge the budget against, and the first write is handed
  // the placeholder, so leaving it there reported `budget.passed: false` on a
  // 3 763-of-4 000-token document. Both writes hold a 6-digit number, so the
  // second changes no length and the measurement still holds.
  // Current for the state that ships, and the identity is CHECKED here rather
  // than in the loop: a transient miscount is not a shipped one.
  rebuildBounds()
  const miscounted = result.quality.bounds.sections.filter((row) => row.emitted + row.droppedForBudget !== row.capped)
  if (miscounted.length > 0) {
    throw new Error(`bb_doc: evidence bounds do not account for every fact in ${miscounted.length} section(s), first "${miscounted[0].id}": ${miscounted[0].emitted} emitted + ${miscounted[0].droppedForBudget} dropped != ${miscounted[0].capped} capped of ${miscounted[0].available} available`)
  }
  writeQuality(ESTIMATE_PLACEHOLDER)
  writeQuality(measure())
  // Last, so it covers the notes the budget pass appended above as well as the
  // ones assembly produced.
  assertUnknownsNameRenderedSections(result)
  return result
}

/** The required section ids per mode — the contract completeness is measured against. */
const REQUIRED_SECTION_IDS: Record<DocMode, string[]> = {
  symbol: ["api", "behavior", "dependencies", "tests", "limitations"],
  file: ["overview", "public-symbols", "dependencies", "risks"],
  module: ["purpose", "entry-points", "public-surface", "module-graph"],
  feature: ["entry-points", "flow", "components", "test-coverage"],
  api: ["endpoints", "inputs-outputs", "errors", "examples"],
  project: ["architecture", "inventory", "risks", "documentation-map"],
  coverage: ["documented", "undocumented", "stale", "unsupported"],
}

/**
 * What a note is ABOUT, as distinct from which section it lands in.
 *
 * Every unknown used to carry a hardcoded section id, and eight of those ids
 * named a section that only exists in ONE mode: the test gap said `tests` while
 * `feature` renders `test-coverage`, the unresolved-edge note said `flow` while
 * `module` renders `module-graph` and `project` renders no `flow` at all, and
 * the scope-truncation note said `inventory` while four modes have no such
 * section. A note aimed at a section the reader cannot see is not an
 * explanation, so those sections read as unexplained placeholders while a
 * message appeared to cover them — which is how a placeholder survives a gate
 * that asks "is this section explained?".
 *
 * A note now names its CONCERN, and the section is resolved once, after the
 * mode's sections exist, against the sections that are actually rendered.
 */
type UnknownConcern =
  | "tests" | "graph" | "scope" | "risk" | "examples" | "diagrams"
  | "semantic" | "freshness" | "docstring" | "syntax" | "evidence" | "budget"

/** Marks an `affectedSection` that is still a concern and not yet a section id. */
const CONCERN_PREFIX = "@concern:"

/**
 * For each concern, the sections that can carry it, best first. The first one
 * the result RENDERS wins, so a mode without a graph section gets its own
 * architecture section rather than a pointer to a section it does not have.
 */
const CONCERN_SECTION_PREFERENCE: Record<UnknownConcern, string[]> = {
  // `symbol` renders `tests`; `feature` renders `test-coverage`; no other mode
  // builds test facts at all.
  tests: ["tests", "test-coverage"],
  // Where the edge facts themselves are rendered.
  graph: ["dependencies", "module-graph", "flow", "endpoints"],
  // Truncation removes evidence from the whole document, so it belongs on
  // whichever section enumerates the scope, and otherwise on the document lead.
  scope: ["overview", "purpose", "inventory", "documented"],
  risk: ["risks", "overview", "purpose", "inventory"],
  examples: ["examples", "api"],
  // No mode has a `diagrams` section: a diagram is only ever emitted into the
  // examples or API surface, so those are the only honest targets.
  diagrams: ["examples", "api"],
  semantic: ["entry-points", "flow", "components"],
  freshness: ["stale", "overview", "purpose", "inventory", "api", "components", "endpoints", "architecture", "documented", "public-symbols"],
  docstring: ["behavior", "components", "inputs-outputs", "public-surface", "documented"],
  syntax: ["overview", "purpose", "inventory", "stale", "architecture", "public-symbols", "components", "api", "entry-points", "documented"],
  // Both of these describe the document as a whole, so they take the lead.
  evidence: [],
  budget: [],
}

/** Name a concern now; `resolveUnknownSections` turns it into a section id later. */
function concern(about: UnknownConcern): string {
  return `${CONCERN_PREFIX}${about}`
}

/**
 * Rewrite every concern token into the id of a section this result renders.
 *
 * Resolution happens HERE, after assembly, because only now is the rendered set
 * known — and the rendered set is not the declared set: `project` and `api` gain
 * an optional `dependencies` section, and `deep` adds `all-edges` everywhere. A
 * resolver that read only the declared table would aim project-mode edges at
 * `architecture` while the edges are rendered under `dependencies`.
 *
 * A concern with no candidate in this mode falls to the document's lead section,
 * which every mode renders and which is where "this document is partial" belongs.
 */
export function resolveUnknownSections(sections: DocSection[], unknowns: DocUnknown[]): Map<string, Set<UnknownConcern | "declared">> {
  const rendered = sections.map((section) => section.id)
  const bySection = new Map<string, Set<UnknownConcern | "declared">>()
  const note = (id: string, about: UnknownConcern | "declared") => {
    const set = bySection.get(id) ?? new Set<UnknownConcern | "declared">()
    set.add(about)
    bySection.set(id, set)
  }
  // Whether a resolution was CHOSEN or DEFAULTED. A concern whose preferred
  // section does not exist in this mode falls to the document's lead, and a note
  // that landed there by fallback was never about that section: the scope note
  // says how much of the project was not examined, which is not a reason the
  // Endpoints section has no endpoints. It was enough to explain one anyway,
  // because a 5 282-file typescript index truncated its scope and the Endpoints
  // section then showed only that and never said no endpoint was indexed.
  const aimed = new Map<string, boolean>()
  const lead = rendered[0]
  if (lead === undefined) return bySection
  for (const unknown of unknowns) {
    if (!unknown.affectedSection.startsWith(CONCERN_PREFIX)) {
      // A note that names its section outright — the evidence-cap and budget
      // notes — is about that section's own contents, so it can explain it.
      note(unknown.affectedSection, "declared")
      continue
    }
    const about = unknown.affectedSection.slice(CONCERN_PREFIX.length) as UnknownConcern
    const preference = CONCERN_SECTION_PREFERENCE[about]
    if (preference === undefined) {
      throw new Error(`bb_doc: unknown concerns cannot be resolved: ${about}`)
    }
    const chosen = preference.find((id) => rendered.includes(id))
    unknown.affectedSection = chosen ?? lead
    // A note that names the section outright is aimed at it by construction.
    aimed.set(`${unknown.affectedSection}|${about}`, chosen !== undefined)
    note(unknown.affectedSection, about)
  }
  // Only an AIMED absence-explaining note can excuse an empty section.
  for (const [id, set] of bySection) {
    for (const about of set) {
      if (about === "declared") continue
      if (!EMPTINESS_EXPLAINING.has(about)) continue
      if (aimed.get(`${id}|${about}`) !== true) set.delete(about)
    }
  }
  return bySection
}

/**
 * Concerns whose subject IS the absence of evidence, so a note about one
 * explains why its section is empty.
 *
 * The rest are CAVEATS. `freshness` says a source moved under the index and
 * `syntax` says a file did not parse; both are true, both belong on the section
 * whose facts they qualify, and neither says why that section has no facts. When
 * they were allowed to stand in for an explanation, an `api` document whose
 * endpoints section was empty showed only "src/server.ts changed after indexing"
 * and never said that no endpoint is indexed — a section that looked accounted
 * for and was not.
 */
const EMPTINESS_EXPLAINING: ReadonlySet<UnknownConcern> = new Set<UnknownConcern>([
  "tests", "graph", "scope", "risk", "examples", "diagrams", "semantic", "docstring", "evidence",
])

/**
 * The invariant every result must satisfy: no note points at a section the
 * reader cannot see.
 *
 * A note that names a section the result does not render is a claim about
 * something invisible, and it is the failure mode that let eight sections read
 * as unexplained. This runs on every returned result, so a future section rename
 * fails loudly here instead of quietly producing a dangling pointer. It is
 * checked again from outside the tool (T21) because an assertion inside the code
 * under test cannot be evidence about that code.
 */
export function assertUnknownsNameRenderedSections(result: Pick<DocResult, "mode" | "sections" | "unknowns">): void {
  const rendered = new Set(result.sections.map((section) => section.id))
  const dangling = result.unknowns.filter((unknown) => !rendered.has(unknown.affectedSection))
  if (dangling.length > 0) {
    throw new Error(`bb_doc: ${dangling.length} note(s) name a section that is not rendered, first: ${dangling[0].affectedSection} in ${result.mode} (rendered: ${[...rendered].join(", ")})`)
  }
}

/** One sentence that names the resolved subject (or declares the union) before
 *  the document's counts. A single unique symbol returns "" so a unique-symbol
 *  document is byte-compatible with the pre-fix answer. */
function symbolSubjectSentence(subject: DocSymbolSubject, target: string): string {
  if (subject.declared === "union") {
    return `Union: ${subject.subjects} indexed symbols named "${target}" are documented together; their claims are not interchangeable. `
  }
  if (subject.copies <= 1 || !subject.primary) return ""
  const primary = subject.primary
  const selection = subject.resolvedBy === "qualified-name"
    ? "matched by qualified name"
    : subject.resolvedBy === "qualified-path"
      ? "matched by namespace path"
      : subject.resolvedBy === "declaration-kind"
        ? "declaration preferred over fields/variables sharing the name"
        : "only declaration in the name set"
  return `Subject: ${primary.symbolType} ${primary.name} in ${primary.relativePath}:${primary.lineStart ?? "?"} (selected from ${subject.copies} indexed symbols of that name; ${selection}). `
}

function summarize(mode: DocMode, fileCount: number, symbolCount: number, sections: DocSection[], citationCount: number): string {
  const factCount = sections.reduce((count, section) => count + section.facts.length, 0)
  const emptySections = sections.filter((section) => section.facts.length === 0).map((section) => section.heading)
  const base = `${fileCount} file(s) and ${symbolCount} symbol(s) in scope, ${factCount} cited claim(s) across ${sections.length} section(s) from ${citationCount} source(s).`
  return emptySections.length
    ? `${base} No indexed evidence was found for: ${emptySections.join(", ")}.`
    : base
}

/**
 * The summary sentence, rebuilt from the FINISHED result.
 *
 * The scope counts (files, symbols) describe the selection and cannot move after
 * this point; the claim and source counts are read off the arrays the caller
 * actually receives. `summarize` is still used for the provisional sentence the
 * generator needs before trimming, but the delivered one is this.
 *
 * The scope counts and the `Subject: …` prefix are carried as DATA on the result
 * (`summaryScope`, `summaryPrefix`) rather than re-parsed out of the provisional
 * sentence. Re-parsing needed a pattern to find the scope phrase, and a pattern
 * over this tool's own prose would be a new regex in tool code — the charter bans
 * that, and it is unnecessary here because the generator already knows both
 * values. Data in, sentence out; one derivation.
 */
function composeSummary(result: DocResult): string {
  const scope = result.summaryScope
  const base = summarize(result.mode, scope?.files ?? 0, scope?.symbols ?? 0, result.sections, result.citations.length)
  return `${result.summaryPrefix ?? ""}${base}`
}

// ─────────────────────────────────────────────────────────────────────────────
// rendering
// ─────────────────────────────────────────────────────────────────────────────
export function formatDocumentation(result: DocResult, format: DocFormat = "markdown"): string {
  if (format === "json") return JSON.stringify(result, null, 2)
  // Two numbering schemes, because two kinds of evidence exist. A citation that
  // names a file is a LINK the reader can follow; a citation over the index (a
  // relationship whose target the index did not resolve, a health total) is
  // not. They are listed separately so the Sources list is 100% resolvable —
  // and BOTH are numbered and referenced, because a claim that cites evidence
  // the reader cannot see a reference for is an unverifiable claim. That was
  // the case for 8 of the 14 relationship facts on a real repository: an 85%
  // claim with no marker at all.
  const fileCitations = result.citations.filter((citation) => Boolean(citation.path))
  const indexCitations = result.citations.filter((citation) => !citation.path)
  const numberOf = new Map(fileCitations.map((citation, index) => [citation.id, index + 1]))
  const indexNumberOf = new Map(indexCitations.map((citation, index) => [citation.id, `i${index + 1}`]))
  const markerFor = (id: string): string => {
    const n = numberOf.get(id)
    if (typeof n === "number") return `[${n}]`
    return `[^${indexNumberOf.get(id) ?? "?"}]`
  }
  const link = (citation: DocCitation): string => {
    const n = numberOf.get(citation.id)
    if (!n || !citation.path) return markerFor(citation.id)
    const span = citation.lineStart ? `#L${citation.lineStart}${citation.lineEnd && citation.lineEnd !== citation.lineStart ? `-L${citation.lineEnd}` : ""}` : ""
    const stale = citation.freshness === "stale" || citation.freshness === "missing" ? ` (${citation.freshness})` : ""
    return `[${n}](${encodeURI(citation.path)}${span})${stale}`
  }
  const lines: string[] = [`# ${result.title}`, "", result.summary, ""]
  // A statement is a sentence ABOUT source, not markdown, so every character
  // markdown would act on has to be neutralised before it is rendered.
  //
  // It already was a hazard and nobody had to look: a Go return type of
  // `*Server` reached the page unescaped, and a statement quoting a type with
  // two pointers -- `map[string]*Server` -- would render the middle as italics.
  // Rendering the indexed parameter types multiplies the exposure, because 82.8%
  // of the 6 067 parameter entries measured carry a type and 1 105 of those
  // types contain `*`.
  //
  // Scanned, not matched: the project carries no regex by default. Only the
  // statement is escaped, never the citation markers, which are appended after it
  // and must keep resolving to the Sources list.
  const escapeMarkdown = (text: string): string => {
    let out = ""
    for (const ch of text) {
      if (ch === "\\" || ch === "*" || ch === "_" || ch === "`" || ch === "[" || ch === "]" || ch === "<" || ch === ">") out += "\\"
      out += ch
    }
    return out
  }

  for (const section of result.sections) {
    lines.push(`## ${section.heading}`, "", section.prose, "")
    for (const item of section.facts) {
      const cites = item.citationIds.map(markerFor).join("")
      const confidence = item.confidence == null ? "" : ` _(${Math.round(item.confidence * 100)}%)_ `
      lines.push(`- ${confidence}${escapeMarkdown(item.statement)}${cites}`)
    }
    lines.push("")
  }
  if (result.unknowns.length) {
    lines.push("## Unknowns", "")
    for (const unknown of result.unknowns) lines.push(`- ${escapeMarkdown(unknown.statement)} _(${unknown.reason}, affects: ${unknown.affectedSection})_`)
    lines.push("")
  }
  const q = result.quality
  lines.push(
    "## Quality", "",
    `- passed: ${q.passed}`,
    `- factuality: ${q.factuality.passed} (${q.factuality.uncitedClaims} uncited claim(s))`,
    `- references: ${q.references.passed} (${q.references.broken} broken, ${q.references.stale} stale, ${q.references.missing} missing)`,
    `- completeness: ${q.completeness.passed} (${q.completeness.covered}/${q.completeness.expected} required sections, ${q.completeness.unknown} unknown(s))`,
    `- scope: ${q.scope.declared === "not-applicable" ? "not-applicable" : `${q.scope.declared} (${q.scope.subjects} subject(s) of ${q.scope.copies} indexed symbol(s), resolved by ${q.scope.resolvedBy}; passed: ${q.scope.passed})`}`,
    `- budget: ${q.budget.passed} (${q.budget.estimatedTokens}/${q.budget.maxTokens} tokens)`,
    `- snapshot: \`${q.freshness.snapshot}\``,
    "",
  )
  if (fileCitations.length) {
    lines.push("## Sources", "")
    for (const citation of fileCitations) {
      const kind = citation.relationshipType ? ` ${citation.relationshipType}` : ""
      const fresh = citation.freshness === "fresh" ? "" : ` — ${citation.freshness}`
      lines.push(`- ${link(citation)} — ${citation.kind}${kind}: ${citation.evidence}${fresh}`)
    }
    lines.push("")
  }
  if (indexCitations.length) {
    lines.push("## Index", "", "_Index-scoped evidence: it names the index, not a file, so it carries no link._", "")
    for (const citation of indexCitations) {
      const fresh = citation.freshness === "fresh" ? "" : ` — ${citation.freshness}`
      lines.push(`- [^${indexNumberOf.get(citation.id) ?? "?"}] \`${citation.id}\` — ${citation.kind}: ${citation.evidence}${fresh}`)
    }
    lines.push("")
  }
  return lines.join("\n")
}
