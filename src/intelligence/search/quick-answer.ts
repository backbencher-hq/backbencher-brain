// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the answer engine behind bb_ask: it decides whether a question
//   is an exact aggregate, an exact symbol name, a vector-similarity retrieval or a
//   lexical fallback, and returns one shaped answer that names its route, its
//   confidence kind, its bounds and the freshness of what it cited.
// WHICH TOOL IT SERVES — bb_ask (mutability read, requiresIndex true, modes: answer).
// WHY IT IS SHAPED THIS WAY —
//   • routes are declared before retrieval because a count is not a match set, and
//     an exact name is not a similarity claim;
//   • the engine is read-only end to end (a question must not write the index);
//   • every answer carries `bounds` so a prefix is never read as a complete match
//     set, and `confidenceKind` so a declared-low floor is never read as a
//     measurement;
//   • a non-discriminative ranking cannot keep a mean-of-similarities confidence:
//     the number is capped and labelled, because the answer itself says the scores
//     do not separate candidates.
// WHERE ITS EVIDENCE LIVES — docs/tools/bb_ask.md, docs/BB_ASK.md,
//   validation/tools/bb_ask/**, gates: npx tsx script/m13/verify-ask-honesty.ts,
//   npx tsx script/m13/verify-ask-provenance.ts, npx tsx script/m13/verify-ask-integration.ts,
//   npx tsx script/m15/verify-ask-deep.ts, npx tsx script/m16/verify-ask-stats.ts.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/intelligence/search/semantic-search.ts,
//   src/mcp/tools/bb_ask/{handler,descriptor}.ts, docs/BB_ASK.md, those gates.
// CONTRACTS IT MUST NOT BREAK — read-only access; declared absence (a missing index
//   is never "0 symbols"); declared bounds; declared coverage per compared model;
//   stale vs missing freshness; exact aggregates are not semantic answers.
// ─────────────────────────────────────────────────────────────────────────────

import { existsSync } from "node:fs"
import { BrainDatabase } from "../../brain/database"
import type { ProjectID } from "../../project/schema"
import { semanticVectorSearch } from "./semantic-search"
import { MIN_CONFIGURED_SPACE_COVERAGE } from "../../brain/semantic/embedding-spaces"
import { searchSymbols } from "./symbol-search"
import { fileUnchangedSince } from "../../brain/freshness"
import { makeProvenance, type EvidenceProvenance } from "../evidence"

/** The order-of-magnitude facts an answer is allowed to publish about itself. */
export type ConfidenceKind =
  | "exact-aggregate"
  | "exact-symbol"
  | "similarity-mean"
  | "non-discriminative"
  | "declared-floor"
  | "heuristic"
  | "none"

/** How many matches exist versus how many this answer shows. `totalMatches` is null
 *  when the route cannot know it — a declared unknown, never a fabricated total. */
export interface AnswerBounds {
  returned: number
  totalMatches: number | null
  truncated: boolean
  truncationReason?: string
}

/** Which index snapshot an exact aggregate describes: a count is exact about the
 *  indexed state and says nothing about the working tree. */
export interface IndexSnapshot {
  updatedAt: number | null
  ageMs: number | null
  lastFullIndex: number | null
  lastIncrementalIndex: number | null
}

export interface QuickAnswerResult {
  answer: string
  confidence: number
  confidenceKind: ConfidenceKind
  sources: Array<{ file: string; line: number; context: string }>
  suggestions?: string[]
  provenance: EvidenceProvenance
  /**
   * Which route produced the answer. The door needs this to stop contradicting
   * itself: an `aggregate` answer is exact and has an empty source list BY DESIGN,
   * so a door that renders "no matches" whenever the list is empty denies a
   * correct answer.
   */
  route: "aggregate" | "retrieval" | "symbol-name" | "no-index" | "none"
  /** Which noun was counted, when `route === "aggregate"`. */
  aggregate?: { noun: string; aggregate: string; value: number }
  /** How many matches exist versus how many are shown. Every answer carries one. */
  bounds: AnswerBounds
  /** Present on exact-aggregate answers: the index state the count describes. */
  indexSnapshot?: IndexSnapshot
  /**
   * Retrieval facts that must reach the caller. Without these the caller cannot
   * tell a production embedding's cosine from the offline 50-dimension
   * word-vector one, cannot tell which model the coverage number describes, and
   * cannot see a capped scan or a timed-out provider.
   */
  retrieval?: {
    method: "vector" | "keyword-fallback" | "exact-name"
    queryModel: string
    indexModel: string
    dimension: number
    fallbackReason?: string
    /**
     * DID A VECTOR COMPARISON ACTUALLY RUN? (ASK-003)
     *
     * `false` on every path that abandoned the vector route before resolving a
     * query model — a provider timeout, an embedding error, an empty or degenerate
     * query vector, a sparse model, an unreadable index. On those paths
     * `embeddingCoverage` is ABSENT rather than `{0, N, 0}`: a ratio of 0 over a
     * 262,865-symbol corpus is read (by a machine, and by every reader) as "the
     * corpus is 0% embedded", which is a measurement nobody took. `libraryCoverage`
     * survives, because it IS a real count over the whole store.
     */
    measured?: boolean
    /** Coverage for the model and width that were ACTUALLY compared. Absent when
     *  `measured` is not true — an absent field is not a 0% measurement. */
    embeddingCoverage?: { embedded: number; symbols: number; ratio: number }
    /** Every stored embedding, regardless of model — a different number, labelled. */
    libraryCoverage?: { embedded: number; symbols: number; ratio: number }
    discriminative?: boolean
    nonDiscriminativeCompetitors?: number
    degenerateQueryVector?: boolean
    /** Scan bounds; present on the vector path. */
    scannedRows?: number
    filteredRows?: number
    rankedCandidates?: number
    scanCap?: number
    scanCapped?: boolean
    /** ASK-017: how the window was chosen, so the cap sentence can be TRUE. */
    scanOrder?: "entity" | "hash"
    scanPool?: "code" | "all"
    scanPoolRows?: number
    /**
     * The CODE pool produced nothing above the similarity floor, so the scan was
     * re-run over the full corpus. Declared because the two rankings have
     * different reach: one is over code, the other over every vector including
     * JSON string tables and markdown prose. A reader judging whether a `.md`
     * result is a corpus artefact or the best available match needs this fact.
     */
    scanFallbackFromCodePool?: boolean
    /** Ask-time embedding bound that fired, if any. */
    embeddingWaitCeilingMs?: number
    embeddingTimedOut?: boolean
    embeddingFellBackTo?: string | null
    /**
     * The keyword route's measured match-set size, when a keyword fallback
     * answered. This is the number `[bounds:]` must publish on that route: the
     * vector `rankedCandidates` is 0 there by construction (nothing was
     * compared), so using it as the bound claimed the corpus held NO matches
     * while the lexical engine had measured thousands (ASK-004).
     */
    lexicalMatchSet?: {
      totalMatches: number
      capped: boolean
      matchMode?: "phrase" | "terms"
      bodyCoverage?: { withBody: number; symbols: number; ratio: number }
    }
  }
}

const ENGINE = "quick-answer@intelligence"
const ENGINE_VERSION = "m10.04"

/** The advertised page size and the accepted range (the tool door refuses outside it). */
export const ASK_LIMIT_MIN = 1
export const ASK_LIMIT_MAX = 100
export const ASK_LIMIT_DEFAULT = 5

/** The door's refusal text, emitted here as well so a direct library caller meets
 *  the same rule and the same words as an MCP/CLI caller. */
export const ASK_LIMIT_REFUSAL =
  "bb_ask: limit must be a whole number between 1 and 100 — 0 would return no matches (it is refused, not silently answered), and above 100 the answer stops being a bounded page; refused rather than clamped."

/**
 * ASK-017 — the cap sentence is DERIVED from the scan, never asserted about it.
 *
 * This used to read, unconditionally:
 *   "scan cap N reached; candidates are a deterministic prefix of the embedding
 *    table (ordered by entity_id)"
 * That was true only while the window was always `ORDER BY entity_id`. Once the
 * order became selectable, the sentence became a claim nobody had measured — and
 * it is precisely the sentence a reader uses to judge whether an answer is
 * biased. Two lies were possible: calling a hash SAMPLE a "prefix", and omitting
 * what fraction of the corpus the cap actually covered. Both are stated now.
 */
function scanCapSentence(r: {
  scanCap?: number
  scanOrder?: "entity" | "hash"
  scanPool?: "code" | "all"
  scanPoolRows?: number
  scanFallbackFromCodePool?: boolean
  scanKindFilterRemoved?: number
}): string {
  const cap = r.scanCap
  const poolText = r.scanPool === "code" ? "code vectors" : "vectors"
  const how =
    r.scanOrder === "hash"
      ? "a deterministic PSEUDO-RANDOM SAMPLE of the embedding table (hash order, not path order)"
      : "a deterministic prefix of the embedding table (ordered by entity_id)"
  const covered =
    typeof r.scanPoolRows === "number" && r.scanPoolRows > 0 && typeof cap === "number"
      ? ` — ${cap.toLocaleString("en-US")} of ${r.scanPoolRows.toLocaleString("en-US")} ${poolText} (${((cap / r.scanPoolRows) * 100).toFixed(1)}% of the pool)`
      : ""
  // The non-code fallback is a DECISION the answer made, so it is stated where the
  // reader is already reading about the window. Without this sentence a full-pool
  // ranking would be indistinguishable from a code ranking, and the two have
  // different reach — `.sql`, `.yaml`, `.json` and markdown can only appear in one.
  const fellBack =
    r.scanFallbackFromCodePool === true
      ? "; the CODE pool produced nothing above the similarity floor, so this scan fell back to the FULL pool (non-code vectors included)"
      : ""
  // ASK-014: the KIND filter's effect is declared where the reader already is.
  // Without it a filtered ranking and an unfiltered one look identical, and they
  // have different recall — a `.constant`/`.property` answer is structurally
  // unreachable in the filtered pool. Stated as "removed N", not implied by a
  // smaller pool number, so the two facts cannot be confused.
  const kindFiltered =
    typeof r.scanKindFilterRemoved === "number" && r.scanKindFilterRemoved > 0
      ? ` (the pool is code symbols whose kind carries behaviour — property/variable/constant/enum_member excluded, removing ${r.scanKindFilterRemoved.toLocaleString("en-US")} vector(s))`
      : ""
  return `scan cap ${cap} reached; candidates are ${how}${covered}${fellBack}${kindFiltered}. Results are bounded by this sample, not by the whole corpus`
}

function semanticProvenance(projectId: ProjectID, inner: EvidenceProvenance): EvidenceProvenance {
  return makeProvenance({
    evidenceClass: "semantic_candidate",
    engine: ENGINE,
    engineVersion: ENGINE_VERSION,
    projectId,
    source: "semantic-search@intelligence",
    limitations: inner.limitations,
    truncated: inner.truncated,
    unknowns: inner.unknowns.length ? inner.unknowns : ["The natural-language query is matched by similarity, not parsed for intent."],
  })
}

function fallbackProvenance(projectId: ProjectID, reason: string): EvidenceProvenance {
  return makeProvenance({
    evidenceClass: "unknown",
    engine: ENGINE,
    engineVersion: ENGINE_VERSION,
    projectId,
    source: "symbol-search@intelligence",
    limitations: ["No semantic or statistical answer derived; only named-symbol matches returned."],
    unknowns: [reason],
  })
}

function emptyProvenance(projectId: ProjectID): EvidenceProvenance {
  return makeProvenance({
    evidenceClass: "unknown",
    engine: ENGINE,
    engineVersion: ENGINE_VERSION,
    projectId,
    source: "no-result",
    limitations: ["No indexed evidence matched the query."],
    unknowns: ["Query may refer to behavior not captured by the AST index."],
  })
}

/**
 * Index state, as three distinct facts. A boolean swallowed every error into
 * `false`, so a corrupt database, a locked database, a permission error and a
 * genuinely unindexed project all produced the same confident sentence.
 *
 * The open is byte-read-only: asking a question must not create a database, run a
 * migration or move the WAL. A missing file is `empty` (nothing was ever indexed),
 * an uninitialised file is `unreadable`, and a readable index with no rows is
 * `empty` too — but the two empty reasons are stated differently below.
 */
type IndexState = "indexed" | "empty" | "unreadable"

async function indexState(projectId: ProjectID): Promise<{ state: IndexState; error?: string; dbPath: string }> {
  const dbPath = BrainDatabase.getDbPath(projectId)
  if (!existsSync(dbPath)) return { state: "empty", dbPath }
  try {
    const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true })
    const row = raw.prepare("SELECT COUNT(*) c FROM brain_file WHERE project_id = ?").get(projectId) as { c: number } | undefined
    return { state: (row?.c ?? 0) > 0 ? "indexed" : "empty", dbPath }
  } catch (error: any) {
    return { state: "unreadable", error: error?.message ?? String(error), dbPath }
  }
}

/** The index's own last-written timestamp, so an exact count can say which snapshot
 *  it is exact about. Absent row/table is a declared unknown, never "now". */
async function readIndexSnapshot(projectId: ProjectID): Promise<IndexSnapshot | null> {
  try {
    const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true })
    const row = raw
      .prepare(
        "SELECT time_updated AS updatedAt, last_full_index AS lastFullIndex, last_incremental_index AS lastIncrementalIndex " +
          "FROM brain_index_status WHERE project_id = ?",
      )
      .get(projectId) as { updatedAt: number | null; lastFullIndex: number | null; lastIncrementalIndex: number | null } | undefined
    if (!row || row.updatedAt == null) return null
    const updatedAt = Number(row.updatedAt)
    return {
      updatedAt,
      ageMs: Number.isFinite(updatedAt) ? Math.max(0, Date.now() - updatedAt) : null,
      lastFullIndex: row.lastFullIndex == null ? null : Number(row.lastFullIndex),
      lastIncrementalIndex: row.lastIncrementalIndex == null ? null : Number(row.lastIncrementalIndex),
    }
  } catch {
    return null
  }
}

/** Languages the file-count branch can answer for, and the spellings accepted. */
const LANGUAGE_ALIASES: Record<string, string> = {
  "c++": "cpp", "cpp": "cpp", "c#": "csharp", "csharp": "csharp",
  "objective c": "objective-c", "objective-c": "objective-c", "objc": "objective-c",
  "js": "javascript", "node": "javascript", "javascript": "javascript",
  "ts": "typescript", "typescript": "typescript",
  "py": "python", "python": "python", "rb": "ruby", "ruby": "ruby",
  "golang": "go", "go": "go", "kt": "kotlin", "kotlin": "kotlin",
  "rs": "rust", "rust": "rust", "sh": "bash", "shell": "bash", "bash": "bash",
  "yml": "yaml", "yaml": "yaml", "md": "markdown", "markdown": "markdown",
  "cs": "csharp", "vb": "visualbasic", "visualbasic": "visualbasic", "fs": "fsharp", "fsharp": "fsharp",
  "swift": "swift", "dart": "dart", "php": "php", "perl": "perl", "lua": "lua", "r": "r",
  "scala": "scala", "groovy": "groovy", "clojure": "clojure", "elixir": "elixir",
  "erlang": "erlang", "haskell": "haskell", "zig": "zig", "nim": "nim", "hcl": "hcl", "sql": "sql",
}

/**
 * The stat nouns this tool can answer EXACTLY, declared as data so the countable
 * vocabulary is inspectable and every entry is cross-language honest by
 * construction (a method-first language and a function-first language agree).
 */
const COUNTABLE: Array<{ nouns: string[]; label: string; types?: string[] | null; table?: string }> = [
  { nouns: ["symbol", "symbols"], label: "symbols", types: null },
  { nouns: ["function", "functions", "method", "methods", "routine", "routines", "procedure", "procedures", "func", "funcs"], label: "functions", types: ["function", "method"] },
  { nouns: ["class", "classes"], label: "classes", types: ["class"] },
  { nouns: ["interface", "interfaces"], label: "interfaces", types: ["interface"] },
  { nouns: ["struct", "structs", "record", "records"], label: "structs", types: ["struct", "class"] },
  { nouns: ["enum", "enums"], label: "enums", types: ["enum"] },
  { nouns: ["trait", "traits"], label: "traits", types: ["interface", "class"] },
  { nouns: ["type", "types", "typedef", "typedefs"], label: "types", types: ["type", "interface"] },
  { nouns: ["constant", "constants", "consts"], label: "constants", types: ["constant", "variable"] },
  { nouns: ["relationship", "relationships", "relation", "relations", "edge", "edges"], label: "relationships", table: "brain_relationship" },
  { nouns: ["import", "imports", "dependency", "dependencies"], label: "imports", table: "brain_import" },
]

/** Count nouns a developer asks for that this tool has no aggregate for. Listed so
 *  the tool can refuse BY NAME rather than answering a different question. */
const NOT_COUNTABLE = [
  "endpoint", "endpoints", "route", "routes", "line", "lines", "todo", "todos",
  "comment", "comments", "test", "tests", "bug", "bugs", "issue", "issues",
  "component", "components", "module", "modules", "package", "packages",
  "variable", "variables", "field", "fields", "parameter", "parameters", "argument", "arguments",
]

/** English function words carry no counting intent. */
const STOPWORDS = new Set([
  "how", "many", "much", "there", "are", "is", "in", "of", "the", "this", "that",
  "project", "code", "does", "do", "did", "have", "has", "a", "an", "it", "we",
  "i", "to", "for", "and", "total", "currently", "get", "me", "give", "show",
  "tell", "list", "count", "please", "want", "need", "know", "number",
])

function words(lower: string): string[] {
  return lower.split(" ").filter((w) => w.length > 0)
}

/**
 * ASK-010: does this query carry ANY letter or digit?
 *
 * A query made only of punctuation or emoji (`!!!`, `...`, `???`, `🔥🔥`)
 * contributes no content term, so it cannot have a content match. It could still
 * return rows, because the lexical engines' phrase phase treats the query as a
 * literal SUBSTRING needle — `!!!` matches inside docstrings and source bodies,
 * and one measured run returned 2,558 symbols for `...`. The product then
 * presented those as "Closest matches … for your query", which is a ranked-looking
 * answer to a question no one asked.
 *
 * WHY NOT REUSE `tokenizeForEmbedding(query).length === 0`. Measured:
 *
 *     "!!!" -> []      "..." -> []      "ab"  -> ["ab"]
 *     "a"   -> []      "ok"  -> ["ok"]
 *
 * The shared tokenizer also drops a single-letter term, because it requires two
 * characters. A one-letter NAME is a legitimate query (`a` can be a real symbol),
 * so keying the absence on the tokenizer would declare "no content" for a query
 * that does contain content. The honest test is the presence of a letter or digit,
 * which is what this walks for. Walked character by character rather than with a
 * pattern: the rule is one comparison wide, and §0.7 asks for no new regex.
 */
function hasLetterOrDigit(query: string): boolean {
  const lower = query.toLowerCase()
  const upper = query.toUpperCase()
  for (let i = 0; i < lower.length; i++) {
    // A cased character differs between the two cases — letters. Unchanged
    // characters are either digits or non-alphanumerics, and the digit test
    // covers the first. (`toLowerCase`/`toUpperCase` are Unicode-aware, so this
    // holds for non-ASCII letters too.)
    if (lower[i] !== upper[i]) return true
    if (lower[i] >= "0" && lower[i] <= "9") return true
  }
  return false
}

function has(lower: string, phrase: string): boolean {
  return lower.includes(phrase)
}

/** Strip trailing sentence punctuation from a name-shaped query without a regex:
 *  the set is small and fixed, and a regex here was both slower to read and the
 *  last remaining text pattern in the tool's read path. */
function stripTrailingPunctuation(name: string): string {
  const PUNCTUATION = ".,;:!?"
  let end = name.length
  while (end > 0 && PUNCTUATION.includes(name[end - 1])) end--
  return name.slice(0, end)
}

/** True when a string contains any whitespace character, without a regex: a
 *  character whose trim() is empty is whitespace. */
function containsWhitespace(value: string): boolean {
  for (const character of value) {
    if (character.trim().length === 0) return true
  }
  return false
}

/**
 * Resolve a query that IS a symbol name, exactly.
 *
 * Case-insensitive on the name, because code is written in a dozen casings.
 * Surrounding whitespace and trailing punctuation are stripped, so `"FileTask."`
 * and `" FileTask "` both resolve. A query containing whitespace is not a name,
 * and the caller falls through to retrieval. Deterministic when the same name
 * exists more than once (overloads, partial classes): the lowest symbol id wins.
 */
async function exactSymbolMatch(
  projectId: ProjectID,
  query: string,
): Promise<{ name: string; symbolType: string; file: string; line: number; entityId: string; stale: boolean; missing: boolean } | null> {
  const name = stripTrailingPunctuation(query.trim()).trim()
  // A symbol name is a single token.
  if (name.length < 2 || name.length > 120 || containsWhitespace(name)) return null
  try {
    const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true })
    const row = raw.prepare(
      "SELECT s.name, s.symbol_type AS symbolType, COALESCE(s.line_start, 0) AS line, s.id AS entityId, " +
        "f.relative_path AS file, f.file_hash AS fileHash, f.path AS filePath, f.size_bytes AS sizeBytes, f.last_modified AS lastModified " +
        "FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id " +
        "WHERE s.project_id = ? AND s.name = ? COLLATE NOCASE AND COALESCE(s.line_start, 0) > 0 " +
        "ORDER BY s.id ASC LIMIT 1",
    ).get(projectId, name) as any
    if (!row) return null
    // The one freshness resolver every read path uses, so an exact match is marked
    // on exactly the same terms as a similarity result.
    const missing = !existsSync(row.filePath)
    const stale = !missing && !fileUnchangedSince(row.filePath, row.fileHash, row.sizeBytes, row.lastModified)
    return { name: row.name, symbolType: row.symbolType ?? "symbol", file: row.file, line: row.line, entityId: row.entityId, stale, missing }
  } catch {
    return null
  }
}

/** The freshness marker for a cited source. A deleted file is not "changed". */
function freshnessMarker(source: { stale?: boolean; missing?: boolean }): string {
  if (source.missing) return " [MISSING — file no longer on disk]"
  if (source.stale) return " [STALE — file changed since index]"
  return ""
}

function boundsWith(returned: number, totalMatches: number | null, truncated: boolean, truncationReason?: string): AnswerBounds {
  return truncationReason ? { returned, totalMatches, truncated, truncationReason } : { returned, totalMatches, truncated }
}

function indexSnapshotLimitation(snapshot: IndexSnapshot | null): string[] {
  if (!snapshot || snapshot.updatedAt == null) {
    return ["The index's own last-write timestamp is unavailable, so the age of this count is unknown."]
  }
  return [`The answer is exact about the indexed snapshot written at ${new Date(snapshot.updatedAt).toISOString()} (${snapshot.ageMs == null ? "age unknown" : `${Math.round(snapshot.ageMs / 1000)} s ago`}); files changed on disk after that write are not reflected.`]
}

export async function quickAnswer(
  projectId: ProjectID,
  query: string,
  options: { limit?: number } = {},
): Promise<QuickAnswerResult> {
  // limit is a page size AND a work budget. The tool door refuses outside 1..100
  // with the same words; this guard exists for direct library callers, and it must
  // not be reached by a valid call.
  const requestedLimit = options.limit ?? ASK_LIMIT_DEFAULT
  if (!Number.isFinite(requestedLimit) || !Number.isInteger(requestedLimit) || requestedLimit < ASK_LIMIT_MIN || requestedLimit > ASK_LIMIT_MAX) {
    return {
      answer: ASK_LIMIT_REFUSAL,
      confidence: 0,
      confidenceKind: "none",
      sources: [],
      route: "none",
      bounds: boundsWith(0, null, false),
      provenance: makeProvenance({
        evidenceClass: "unknown",
        engine: ENGINE,
        engineVersion: ENGINE_VERSION,
        projectId,
        source: "limit-refused",
        limitations: ["No retrieval ran: the requested page size is outside the advertised range."],
        unknowns: [`limit must be a whole number between ${ASK_LIMIT_MIN} and ${ASK_LIMIT_MAX}; got ${String(requestedLimit)}.`],
      }),
    }
  }
  const limit = requestedLimit

  // Honesty guard: a missing index must never produce a confident stat answer
  // ("There are 0 symbols") — the project may have thousands of symbols that were
  // simply never indexed. An index that cannot be READ is a different fact.
  const index = await indexState(projectId)
  if (index.state === "unreadable") {
    return {
      answer:
        `I can't answer this: the index for this project exists but could not be read (${index.error ?? "unknown error"}). ` +
        "Re-indexing will not help until the database is readable — check the error above, then run `bb index <dir> --force`.",
      confidence: 0,
      confidenceKind: "none",
      sources: [],
      route: "no-index",
      bounds: boundsWith(0, null, false),
      provenance: makeProvenance({
        evidenceClass: "unknown",
        engine: ENGINE,
        engineVersion: ENGINE_VERSION,
        projectId,
        source: "index-unreadable",
        limitations: ["The index could not be opened, so nothing could be answered from it."],
        unknowns: [`Index read failed: ${index.error ?? "unknown error"}`],
      }),
    }
  }
  if (index.state === "empty") {
    return {
      answer: "I can't answer this: no index exists for this project. Index it first (bb_health refresh or full reindex), then ask again.",
      confidence: 0.1,
      confidenceKind: "declared-floor",
      sources: [],
      route: "no-index",
      bounds: boundsWith(0, null, false),
      provenance: makeProvenance({
        evidenceClass: "unknown",
        engine: ENGINE,
        engineVersion: ENGINE_VERSION,
        projectId,
        source: "no-index",
        limitations: ["No index means no evidence exists to answer from."],
        unknowns: ["No index exists for this project; run indexing first."],
      }),
    }
  }
  // ── ASK-010: a query with no words has no answer, and must SAY so ─────────
  // Checked before every route (aggregate, semantic, lexical) because the failure
  // was not in one route: the punctuation reached the phrase needle as a literal
  // substring, and the answer framed the rows it hit as "Closest matches for your
  // query". Declared absence is the only honest answer to a query that names
  // nothing. `hasLetterOrDigit` (above) is the test, not the embedding tokenizer,
  // so a legitimate one-letter symbol query still searches.
  if (!hasLetterOrDigit(query)) {
    return {
      answer:
        `I can't answer this: the query ${JSON.stringify(query)} contains no words — no letters or digits — so there is nothing to match ` +
        "against any symbol name, docstring or source body. A search for punctuation would only find those characters inside pieces of " +
        "unrelated text, which is not an answer to a question.",
      confidence: 0,
      confidenceKind: "none",
      sources: [],
      route: "none",
      bounds: boundsWith(0, 0, false),
      provenance: makeProvenance({
        evidenceClass: "unknown",
        engine: ENGINE,
        engineVersion: ENGINE_VERSION,
        projectId,
        source: "wordless-query",
        limitations: ["No retrieval ran: the query carries no content term to retrieve with."],
        unknowns: [
          `The query has no letters or digits, so it contributes no term and cannot have a content match. Ask a question in words, or use bb_search for a literal character sequence.`,
        ],
      }),
    }
  }

  const lowerQuery = query.toLowerCase()
  const tokens = words(lowerQuery).filter((w) => !STOPWORDS.has(w))

  // ── largest file ──────────────────────────────────────────────────────────
  if (has(lowerQuery, "largest") || (has(lowerQuery, "biggest") && has(lowerQuery, "file"))) {
    const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true })
    const row = raw.prepare("SELECT relative_path AS path, size_bytes AS size FROM brain_file WHERE project_id = ? ORDER BY size_bytes DESC LIMIT 1").get(projectId) as { path: string; size: number } | undefined
    if (row?.size) {
      const snapshot = await readIndexSnapshot(projectId)
      return {
        answer: `The largest file is "${row.path}" at ${(row.size / 1024).toFixed(1)} KB`,
        confidence: 0.9,
        confidenceKind: "exact-aggregate",
        sources: [{ file: row.path, line: 0, context: `${(row.size / 1024).toFixed(1)} KB` }],
        route: "aggregate",
        bounds: boundsWith(1, 1, false),
        indexSnapshot: snapshot ?? undefined,
        provenance: makeProvenance({
          evidenceClass: "indexed",
          engine: ENGINE,
          engineVersion: ENGINE_VERSION,
          projectId,
          source: "max(brain_file.size_bytes)",
          limitations: indexSnapshotLimitation(snapshot),
        }),
      }
    }
  }

  // ── most complex function ────────────────────────────────────────────────
  if (has(lowerQuery, "most complex") || has(lowerQuery, "highest complexity") || has(lowerQuery, "complexest")) {
    const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true })
    const row = raw.prepare(
      "SELECT s.name AS name, s.complexity AS complexity, COALESCE(s.line_start, 0) AS line, f.relative_path AS file " +
        "FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id " +
        "WHERE s.project_id = ? AND s.symbol_type IN ('function','method') AND s.complexity IS NOT NULL " +
        "ORDER BY s.complexity DESC, s.gravity_score DESC, s.id ASC LIMIT 1",
    ).get(projectId) as { name: string; complexity: number; line: number; file: string } | undefined
    if (row) {
      const snapshot = await readIndexSnapshot(projectId)
      return {
        answer: `The most complex function is "${row.name}" with complexity ${row.complexity}`,
        confidence: 0.9,
        confidenceKind: "exact-aggregate",
        sources: [{ file: row.file, line: row.line || 0, context: `Function: ${row.name}` }],
        route: "aggregate",
        bounds: boundsWith(1, 1, false),
        indexSnapshot: snapshot ?? undefined,
        provenance: makeProvenance({
          evidenceClass: "indexed",
          engine: ENGINE,
          engineVersion: ENGINE_VERSION,
          projectId,
          source: "max(brain_symbol.complexity) over symbol_type in (function, method)",
          limitations: indexSnapshotLimitation(snapshot),
        }),
      }
    }
  }

  // ── "how many …" ──────────────────────────────────────────────────────────
  if (has(lowerQuery, "how many") || has(lowerQuery, "count the") || has(lowerQuery, "number of") || has(lowerQuery, "total")) {
    const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true })
    const snapshot = await readIndexSnapshot(projectId)

    // "total symbols" with no explicit noun still means symbols.
    const wantsTotalOnly = has(lowerQuery, "total") && !COUNTABLE.some((entry) => entry.nouns.some((n) => tokens.includes(n)))

    if (!wantsTotalOnly) {
      // Nouns match WHOLE WORDS, never substrings: "how many typescript files"
      // must not route to the `type` counter because "typescript" contains "type".
      const tokenSet = new Set(tokens)
      for (const entry of COUNTABLE) {
        if (!entry.nouns.some((noun) => tokenSet.has(noun))) continue
        let value: number
        let aggregate: string
        const types = entry.types
        if (entry.table) {
          const row = raw.prepare(`SELECT count(*) AS c FROM ${entry.table} WHERE project_id = ?`).get(projectId) as { c: number }
          value = row?.c ?? 0
          aggregate = `count(${entry.table})`
        } else if (!types) {
          const row = raw.prepare("SELECT count(*) AS c FROM brain_symbol WHERE project_id = ?").get(projectId) as { c: number }
          value = row?.c ?? 0
          aggregate = "count(brain_symbol)"
        } else {
          const placeholders = types.map(() => "?").join(",")
          const row = raw.prepare(
            `SELECT count(*) AS c FROM brain_symbol WHERE project_id = ? AND symbol_type IN (${placeholders})`,
          ).get(projectId, ...types) as { c: number }
          value = row?.c ?? 0
          aggregate = `count(brain_symbol where symbol_type in (${types.join(", ")}))`
        }
        return {
          answer: `There are ${value.toLocaleString()} ${entry.label} in this project`,
          confidence: 0.95,
          confidenceKind: "exact-aggregate",
          sources: [],
          route: "aggregate",
          aggregate: { noun: entry.label, aggregate, value },
          bounds: boundsWith(0, null, false),
          indexSnapshot: snapshot ?? undefined,
          provenance: makeProvenance({
            evidenceClass: "indexed",
            engine: ENGINE,
            engineVersion: ENGINE_VERSION,
            projectId,
            source: aggregate,
            limitations: indexSnapshotLimitation(snapshot),
          }),
        }
      }

      // A count question about something with no aggregate: say so, by name.
      const uncountable = NOT_COUNTABLE.filter((noun) => tokens.includes(noun))
      if (uncountable.length > 0) {
        const noun = uncountable[0]
        return {
          answer:
            `I can't count ${noun} — the index has no aggregate for it, so I won't invent one. ` +
            `What I can count exactly: ${COUNTABLE.map((e) => e.label).join(", ")}, and files (optionally by language). ` +
            `For a related question try: bb_search(query='${noun}') or bb_analyze(mode='dependencies').`,
          confidence: 0.3,
          confidenceKind: "declared-floor",
          sources: [],
          route: "none",
          bounds: boundsWith(0, null, false),
          provenance: makeProvenance({
            evidenceClass: "unknown",
            engine: ENGINE,
            engineVersion: ENGINE_VERSION,
            projectId,
            source: "no-aggregate-for-noun",
            limitations: ["No aggregate exists for this noun; no count is reported."],
            unknowns: [`The index cannot count "${noun}".`],
          }),
        }
      }
    }

    // File counts, optionally scoped to a language.
    const mentionsFile = has(lowerQuery, "file") || tokens.some((t) => LANGUAGE_ALIASES[t] !== undefined)
    if (mentionsFile) {
      let lang = ""
      for (const token of tokens) {
        const mapped = LANGUAGE_ALIASES[token]
        if (mapped) { lang = mapped; break }
      }
      if (lang) {
        const row = raw.prepare("SELECT count(*) AS c FROM brain_file WHERE project_id = ? AND language = ?").get(projectId, lang) as { c: number }
        const value = row?.c ?? 0
        return {
          answer: `There are ${value.toLocaleString()} ${lang} files in this project`,
          confidence: 0.95,
          confidenceKind: "exact-aggregate",
          sources: [],
          route: "aggregate",
          aggregate: { noun: `${lang} files`, aggregate: `count(brain_file where language=${lang})`, value },
          bounds: boundsWith(0, null, false),
          indexSnapshot: snapshot ?? undefined,
          provenance: makeProvenance({
            evidenceClass: "indexed",
            engine: ENGINE,
            engineVersion: ENGINE_VERSION,
            projectId,
            source: `count(brain_file where language=${lang})`,
            limitations: indexSnapshotLimitation(snapshot),
          }),
        }
      }
      const row = raw.prepare("SELECT count(*) AS c FROM brain_file WHERE project_id = ?").get(projectId) as { c: number }
      const value = row?.c ?? 0
      return {
        answer: `There are ${value.toLocaleString()} files in this project`,
        confidence: 0.95,
        confidenceKind: "exact-aggregate",
        sources: [],
        route: "aggregate",
        aggregate: { noun: "files", aggregate: "count(brain_file)", value },
        bounds: boundsWith(0, 0, false),
        indexSnapshot: snapshot ?? undefined,
        provenance: makeProvenance({
          evidenceClass: "indexed",
          engine: ENGINE,
          engineVersion: ENGINE_VERSION,
          projectId,
          source: "count(brain_file)",
          limitations: indexSnapshotLimitation(snapshot),
        }),
      }
    }
  }

  // ── exact symbol name ────────────────────────────────────────────────────
  // A query that IS a symbol name must return that symbol, and this runs BEFORE
  // similarity ranking because similarity cannot be trusted to do it: the local
  // model is a bag of words with no IDF weighting, so a two-word query vector is
  // compared against whole symbol BODIES and the winner can be an unrelated
  // snippet that quotes the name in passing. This is a NAME lookup, not a
  // similarity claim, and the answer says so.
  //
  // When the caller asked for exactly one result, the dense neighbour scan is not
  // run at all: it exists for the neighbour list, and paying a full scan to
  // discard it is work with no answer behind it.
  const exact = await exactSymbolMatch(projectId, query)
  if (exact && limit === 1) {
    return exactNameResult(projectId, exact, [], limit, true)
  }

  // The similarity results are computed either way: below an exact match they are
  // the symbol's neighbours, and on their own they are the answer.
  const semantic = await semanticVectorSearch(projectId, query, { maxResults: limit })
  const retrieval = retrievalFacts(semantic)

  if (exact) {
    const rest = semantic.results
      .filter((r) => !(r.symbolName === exact.name && r.file === exact.file && r.line === exact.line))
      .slice(0, Math.max(0, limit - 1))
    return exactNameResult(projectId, exact, rest, limit, false, retrieval)
  }

  if (semantic.results.length > 0) {
    return retrievalResult(projectId, query, semantic, limit, retrieval)
  }

  try {
    const symbolResults = await searchSymbols(projectId, query, { maxResults: limit, includeContent: true })
    if (symbolResults.length > 0) {
      let fallbackAnswer = `I found these symbols matching "${query}" (use bb_search with mode="symbol" to read their code):\n\n`
      for (const r of symbolResults) {
        const staleMark = freshnessMarker(r as any)
        fallbackAnswer += `- ${r.symbolName || r.context} [${r.symbolType || "symbol"}] in ${r.file}:${r.line}${staleMark}\n`
      }
      // Use the relevance the search engine already computed per row (3 = exact,
      // 2 = prefix, 1 = substring) instead of re-scoring names against the entire
      // lowercased query, which made confidence a constant for natural language.
      const scored = symbolResults.map((r) => (Number((r as any)._relevance) || 0) / 3)
      const quality = scored.reduce((a, b) => a + b, 0) / scored.length
      return {
        answer: fallbackAnswer,
        confidence: Math.round(Math.max(0.2, Math.min(0.8, quality)) * 100) / 100,
        confidenceKind: "heuristic",
        sources: symbolResults.map((r) => ({ file: r.file, line: r.line, context: r.symbolName || r.context })),
        route: "symbol-name",
        bounds: boundsWith(symbolResults.length, null, false),
        retrieval,
        provenance: fallbackProvenance(projectId, "semantic search returned no results; symbol-name match used as fallback"),
      }
    }
  } catch (error: any) {
    // A broken install and an empty project must be distinguishable.
    return {
      answer: `I could not search the index for "${query}": ${error?.message ?? String(error)}. This is a tool failure, not a statement about your code.`,
      confidence: 0,
      confidenceKind: "none",
      sources: [],
      route: "none",
      bounds: boundsWith(0, null, false),
      provenance: makeProvenance({
        evidenceClass: "unknown",
        engine: ENGINE,
        engineVersion: ENGINE_VERSION,
        projectId,
        source: "symbol-search-error",
        limitations: ["Symbol search threw; nothing was searched."],
        unknowns: [`Symbol search failed: ${error?.message ?? String(error)}`],
      }),
    }
  }

  return {
    answer:
      "I couldn't find a specific answer or matching code to your query in the brain database. " +
      "Nothing in the index matched — that is a statement about the index, not proof that the behaviour you asked about does not exist.",
    confidence: 0.1,
    confidenceKind: "declared-floor",
    sources: [],
    suggestions: [
      "How many functions are in this project?",
      "What is the most complex function?",
      "How many classes are there?",
      "How many methods are there?",
      "How many files are in this project?",
      "Use bb_search for precise symbol lookup",
    ],
    route: "none",
    bounds: boundsWith(0, 0, false),
    retrieval,
    provenance: emptyProvenance(projectId),
  }
}

/** Map the engine's comparison/scan/bound facts onto the answer's retrieval block. */
function retrievalFacts(semantic: Awaited<ReturnType<typeof semanticVectorSearch>>) {
  const scan = semantic.scan
  // The query of "was there a comparison" is answered ONCE, here, from the engine's
  // own `measured` fact — not re-derived by each consumer from `dimension > 0` or
  // `method === "vector"` (ASK-003). An unmeasured comparison publishes NO
  // `embeddingCoverage`: `{0, 262865, 0}` is indistinguishable from a measured
  // "0% of this corpus is embedded", and that is the false cause the row is about.
  const measured = semantic.comparison.measured === true
  return {
    method: semantic.metadata.method,
    queryModel: semantic.metadata.queryModel,
    indexModel: semantic.metadata.indexModel,
    dimension: semantic.metadata.dimension,
    fallbackReason: semantic.metadata.fallbackReason,
    measured,
    ...(measured
      ? {
          embeddingCoverage: {
            embedded: semantic.comparison.comparableEmbeddings,
            symbols: semantic.comparison.comparableSymbols,
            ratio: semantic.comparison.comparableCoverage,
          },
        }
      : {}),
    libraryCoverage: {
      embedded: semantic.comparison.libraryEmbeddings,
      symbols: semantic.comparison.librarySymbols,
      ratio: semantic.comparison.libraryCoverage,
    },
    discriminative: semantic.metadata.discriminative,
    nonDiscriminativeCompetitors: semantic.metadata.nonDiscriminativeCompetitors,
    degenerateQueryVector: semantic.metadata.fallbackReason === "degenerate-query-vector",
    scannedRows: scan.scannedRows,
    filteredRows: scan.filteredRows,
    rankedCandidates: scan.rankedCandidates,
    scanCap: scan.cap,
    scanCapped: scan.capped,
    ...(scan.order ? { scanOrder: scan.order } : {}),
    ...(scan.pool ? { scanPool: scan.pool } : {}),
    ...(typeof scan.poolRows === "number" ? { scanPoolRows: scan.poolRows } : {}),
    ...(scan.fallbackFromCodePool ? { scanFallbackFromCodePool: true } : {}),
    ...(typeof scan.kindFilterRemoved === "number" ? { scanKindFilterRemoved: scan.kindFilterRemoved } : {}),
    embeddingWaitCeilingMs: semantic.embeddingBound?.waitCeilingMs,
    embeddingTimedOut: semantic.embeddingBound?.timedOut,
    embeddingFellBackTo: semantic.embeddingBound?.fellBackTo ?? null,
    // The lexical route's own measured match set. Carried so the bounds line can
    // report the LEXICAL match-set size on a keyword answer instead of the vector
    // candidate count — which is 0 on every fallback, because nothing was compared.
    lexicalMatchSet: semantic.lexicalMatchSet,
  }
}

type ExactMatch = NonNullable<Awaited<ReturnType<typeof exactSymbolMatch>>>

function exactNameResult(
  projectId: ProjectID,
  exact: ExactMatch,
  neighbours: Array<{ file: string; line: number; symbolName: string; symbolType: string; stale?: boolean; missing?: boolean }>,
  limit: number,
  scanSkipped: boolean,
  retrieval?: ReturnType<typeof retrievalFacts>,
): QuickAnswerResult {
  const sources: Array<{ file: string; line: number; context: string }> = [
    { file: exact.file, line: exact.line, context: exact.name + (exact.stale ? " (STALE)" : "") + (exact.missing ? " (MISSING)" : "") },
    ...neighbours.map((r) => ({ file: r.file, line: r.line, context: r.symbolName + (r.stale ? " (STALE)" : "") + (r.missing ? " (MISSING)" : "") })),
  ]
  const body = scanSkipped
    ? `\`${exact.name}\` is a symbol in this project (${exact.symbolType}). Matched by NAME, not by similarity — this is an exact lookup, and you asked for one result, so no neighbour scan ran.\n\n`
    : `\`${exact.name}\` is a symbol in this project (${exact.symbolType}). Matched by NAME, not by similarity — this is an exact lookup, so what follows is its neighbours, not better matches.\n\n`
  const neighbourLines = neighbours.length
    ? neighbours.map((r) => `--- ${r.file}:${r.line}${freshnessMarker(r)} — ${r.symbolType} ${r.symbolName}\n`).join("")
    : ""
  const freshnessNote = exact.missing
    ? "\nNote: the file behind this symbol is no longer on disk.\n"
    : exact.stale
      ? "\nNote: the file behind this symbol changed on disk since the last index run.\n"
      : ""
  const limits = ["Identity of the symbol is exact; its behaviour is not described and no similarity ranking decided this result."]
  // ── ASK-019: THE SIBLING DOOR, on the exact-name arm ONLY ──────────────────
  // The uniqueness law (owner's rule: "if some mods are copy of others we need to cut, but
  // unique no") forbids two doors for ONE question. It does not forbid a fast path that says
  // where the proper door is. On an exact name this arm does `bb_search`'s job — it answers
  // from the symbol index by NAME, with `scanned=0` and no vector compared — so a caller who
  // wanted lookup should know the dedicated lookup door exists (measured: `bb_search` returns
  // the same symbol from the same file).
  //
  // WHY IT IS SCOPED TO THIS ARM, and this is the whole constraint. On a genuine semantic
  // question `bb_search` LOSES — it matches names, not behaviour — so pointing at it there
  // would be the "forced" failure the same law names, the mirror of SRCH-010's error. The
  // clause is therefore built inside `exactNameResult`, which is reachable from the
  // `method=exact-name` route alone, and no other route can emit it by construction.
  //
  // It states what `bb_search` is FOR, never that this answer is wrong: the exact match is a
  // perfectly good answer (refusing it would be the forced failure in the other direction),
  // and the sentence names the difference in capability rather than disparaging the result.
  //
  // Stated as a CAPABILITY, not a diagnosis — same discipline as SRCH-010's miss pointer,
  // which says a text search "will find it" as a possibility rather than guessing the cause.
  const lookupDoor =
    "If you meant to look a NAME up rather than ask about behaviour, `bb_search` is the dedicated door for that: it queries the symbol index directly (exact, prefix and substring name matching) and returns the symbol's own source. This answer came from that same index by exact name, so the two agree here — the difference is that `bb_search` is built for lookup and this tool is built for questions."
  const unknowns: string[] = []
  if (exact.missing) unknowns.push("The file behind this symbol is no longer on disk.")
  else if (exact.stale) unknowns.push("The file behind this symbol changed on disk since the last index run.")
  if (scanSkipped) limits.push("No neighbour scan ran: the caller asked for exactly one result.")
  return {
    // The header must describe the route that actually answered (ASK-011). The
    // generic "Closest matches … search results, not a verified answer" is the
    // LEXICAL/search framing; on an exact-name lookup it contradicts the very next
    // sentence ("matched by NAME, not by similarity — this is an exact lookup") and
    // the `confidence: 0.9 (exact name lookup, not a similarity claim)` line below
    // it. Two sentences in one answer should not describe two different routes.
    answer: `Exact name match in the AST index (\`${exact.name}\`, a ${exact.symbolType}):\n\n${body}${freshnessNote}${neighbourLines}\n${lookupDoor}\n`,
    // A certainty about the INDEX identity, not about behaviour.
    confidence: exact.missing ? 0.7 : exact.stale ? 0.8 : 0.9,
    confidenceKind: "exact-symbol",
    sources,
    route: "retrieval",
    bounds: boundsWith(sources.length, sources.length, false),
    retrieval: {
      method: "exact-name",
      queryModel: "name-lookup",
      indexModel: "name-lookup",
      dimension: 0,
      ...(retrieval
        ? {
            fallbackReason: retrieval.fallbackReason,
            embeddingCoverage: retrieval.embeddingCoverage,
            libraryCoverage: retrieval.libraryCoverage,
            discriminative: retrieval.discriminative,
            nonDiscriminativeCompetitors: retrieval.nonDiscriminativeCompetitors,
            scannedRows: retrieval.scannedRows,
            filteredRows: retrieval.filteredRows,
            rankedCandidates: retrieval.rankedCandidates,
            scanCap: retrieval.scanCap,
            scanCapped: retrieval.scanCapped,
            scanOrder: retrieval.scanOrder,
            scanPool: retrieval.scanPool,
            scanPoolRows: retrieval.scanPoolRows,
            scanFallbackFromCodePool: retrieval.scanFallbackFromCodePool,
            scanKindFilterRemoved: retrieval.scanKindFilterRemoved,
            embeddingWaitCeilingMs: retrieval.embeddingWaitCeilingMs,
            embeddingTimedOut: retrieval.embeddingTimedOut,
            embeddingFellBackTo: retrieval.embeddingFellBackTo,
          }
        : {}),
    },
    provenance: makeProvenance({
      evidenceClass: "indexed",
      engine: ENGINE,
      engineVersion: ENGINE_VERSION,
      projectId,
      source: "exact-symbol-name (brain_symbol.name)",
      limitations: limits,
      unknowns,
    }),
  }
}

/**
 * The ONE cause a keyword fallback is attributed to.
 *
 * WHY THIS IS A TABLE AND NOT AN `if`. The answer used to print a single
 * blanket sentence — "semantic embeddings are unavailable or insufficient for
 * this query (coverage too low)" — for every fallback reason, and then print a
 * SECOND note when the provider had timed out. On a timed-out query that is two
 * contradictory causes for one outcome, and the second one is false: the timeout
 * arm measures coverage with `model = null, dimension = 0`
 * (`semantic-search.ts`), so `embeddingCoverage` is 0/0 and says nothing about
 * the index at all. The reader was told the CORPUS was under-covered when in
 * fact NOTHING had been compared — sending them to re-embed a corpus that was
 * embedded correctly, and to fix a coverage problem that was never measured
 * (ASK-003).
 *
 * Every reason below names what actually happened and whether a vector
 * comparison occurred. `compared: false` is the load-bearing field: a reason
 * that never compared a vector may NOT mention coverage.
 */
function fallbackCause(reason: string | undefined, retrieval: ReturnType<typeof retrievalFacts>): { sentence: string; compared: boolean } {
  switch (reason) {
    // ── nothing was compared: the cause is upstream of the corpus ────────────
    case "embedding-timeout":
      return {
        compared: false,
        sentence:
          `Note: the embedding provider did not answer within ${retrieval.embeddingWaitCeilingMs ?? 0} ms, and there is no local fallback model, so this question could not be embedded` +
          (retrieval.embeddingFellBackTo ? ` (the request was abandoned, not answered: ${retrieval.embeddingFellBackTo})` : "") +
          `. NOTHING was compared against the index — this is a provider-latency problem, not a coverage problem — so the matches below come from lexical search and no similarity score exists. Raise BB_EMBEDDING_TIMEOUT_MS if the provider is merely slow.`,
      }
    case "embedding-error":
      return {
        compared: false,
        sentence:
          "Note: the embedding step failed, so NOTHING was compared against the index — this is an embedding-provider fault, not a coverage problem. The matches below come from lexical search and carry no similarity score.",
      }
    case "no-query-vector":
      return {
        compared: false,
        sentence:
          "Note: the embedding step returned nothing at all, so NOTHING was compared against the index — this is a provider problem, not a coverage problem. The matches below come from lexical search and carry no similarity score.",
      }
    case "degenerate-query-vector":
      return {
        compared: false,
        sentence:
          "Note: the embedding model returned an all-zero vector for this query — usually an identifier or terms outside its vocabulary — so NOTHING was compared against the index. The cause is in the QUERY, not in the index's coverage. The matches below come from lexical search, and no similarity score is shown because none was computed.",
      }
    case "non-dense-query-model":
      return {
        compared: false,
        sentence:
          "Note: the configured query model is a sparse (tfidf) model and cannot enter the dense cosine path, so NOTHING was compared against dense vectors. This is a model-SHAPE limitation, not a coverage problem. The matches below come from lexical search and carry no similarity score.",
      }
    case "index-not-readable":
      return {
        compared: false,
        sentence:
          "Note: the index could not be opened read-only, so NOTHING was compared and no coverage was measured. The matches below, if any, come from lexical search. This is an index-access failure, not a statement about your code.",
      }
    // ── a vector comparison DID happen ───────────────────────────────────────
    case "no-matching-model-embeddings":
      return {
        compared: true,
        sentence:
          `Note: no stored embedding was found in the space this query was compared in (${retrieval.queryModel}, ${retrieval.dimension} dimensions), so the vector route had nothing to compare even though the index was readable. The matches below come from lexical search and carry no similarity score.`,
      }
    case "no-vector-above-threshold":
      return {
        compared: true,
        sentence:
          `Note: vectors WERE compared in this query's model space and none cleared the similarity floor, so the matches below are lexical rather than semantic — this query has no close match in the embedded part of the index. No similarity score is shown because none was above the floor.`,
      }
    case "no-resolvable-entities":
      return {
        compared: true,
        sentence:
          "Note: vectors were compared and the best scorers no longer resolve to indexed symbols (a stale embedding row), so the matches below are lexical rather than semantic. This is an index-consistency problem, not a coverage problem.",
      }
    // ── the floor refused the space: nothing was compared ON PURPOSE ─────────
    // This reason is the one a MEASURED decision produces, so it is the only
    // fallback reason that states the coverage as the cause. `no-vector-above-
    // threshold` used to carry this case, and it carries the opposite meaning:
    // it says the vectors were compared and the QUERY found no close match. On
    // an under-covered space that verdict is about the 0.06% that happened to
    // be embedded, not about the question (ASK-009).
    case "configured-space-under-covered": {
      const covered = retrieval.embeddingCoverage
      const share = covered
        ? `${covered.embedded.toLocaleString()} of ${covered.symbols.toLocaleString()} indexed symbols (${(covered.ratio * 100).toFixed(3)}%)`
        : "a share below the coverage floor"
      return {
        compared: false,
        sentence:
          `Note: the configured embedding space covers only ${share}, which is under the ` +
          `${(MIN_CONFIGURED_SPACE_COVERAGE * 100).toFixed(0)}% floor at which a similarity ranking is presented as "the configured space". ` +
          `The vector route was therefore NOT run: a scan over that share would rank the symbols that happen to be embedded rather than your codebase. ` +
          `The matches below are LEXICAL over the whole corpus. The cause is an unfinished embedding backfill, not your question or your query — ` +
          `re-run \`bb index\` to fill the space, and the vector route re-arms automatically once the floor is cleared.`,
      }
    }
    // ── no provider configured: nothing could be embedded ───────────────────
    // Distinct from `configured-space-under-covered` because the CAUSE and the
    // ADVICE differ: there is no provider, so no index run can fix it and no
    // coverage was ever measured (splitting them fixed M50 P4, which printed
    // 100% coverage beside the under-covered reason).
    case "no-embedding-provider":
      return {
        compared: false,
        sentence:
          "Note: no embedding provider is configured, so the question could not be embedded and NOTHING was compared against stored vectors. " +
          "This is a configuration gap, not a coverage problem — the index was not measured and a backfill would not change the answer. " +
          "The matches below come from lexical search over the whole corpus and carry no similarity score. " +
          "Configure a provider (`bb setup`, or BB_EMBEDDING_BASE_URL / BB_EMBEDDING_MODEL / BB_EMBEDDING_API_KEY) to enable the vector route.",
      }
    default:
      // An unlisted reason is DECLARED as unlisted. Inventing a cause here is the
      // defect this function exists to end, so the answer says what it knows.
      return {
        compared: false,
        sentence:
          `Note: the vector route was abandoned for reason "${reason ?? "unknown"}", so the matches below come from lexical search rather than from similarity. This answer does not claim which cause applies — the reason code above is the measured fact.`,
      }
  }
}

function retrievalResult(
  projectId: ProjectID,
  query: string,
  semantic: Awaited<ReturnType<typeof semanticVectorSearch>>,
  limit: number,
  retrieval: ReturnType<typeof retrievalFacts>,
): QuickAnswerResult {
  const isFallback = semantic.metadata.method === "keyword-fallback"
  // Present only when a comparison ran (ASK-003). Reading it with `!` and then
  // comparing `.ratio < 0.9` is what let an unmeasured 0 render as a measured
  // "0% embedded"; the field is now ABSENT on that path, so the branch that talks
  // about coverage is unreachable without a measurement.
  const comparable = retrieval.embeddingCoverage
  const notes: string[] = []
  // A comparison over less than half the corpus has to declare its reach (ASK-002).
  // Declared BEFORE the notes that consult it, not beside them.
  const REACH_DISCLOSURE_RATIO = 0.5

  if (isFallback) {
    // ONE cause, and it is the measured one. The blanket "(coverage too low)"
    // sentence that used to sit here is gone: it claimed an index deficiency on
    // reasons where no vector was ever compared (ASK-003).
    notes.push(fallbackCause(semantic.metadata.fallbackReason, retrieval).sentence)
  } else if (semantic.metadata.discriminative === false) {
    const competitors = semantic.metadata.nonDiscriminativeCompetitors ?? 0
    notes.push(
      `Note: this ranking does not distinguish its top results — ${competitors} other symbol(s) scored within the same margin of the best. ` +
        "The similarity numbers below separate candidates by an accident of length, not by relevance to the question, so treat the ORDER as unreliable and the scores as a weak signal at best. " +
        "The confidence figure is capped for the same reason.",
    )
  } else if (comparable && comparable.ratio < 0.9 && comparable.ratio >= REACH_DISCLOSURE_RATIO) {
    // Above the reach threshold the share is worth naming but not alarming; a
    // smaller share is handled by the disclosure below, which says the same thing
    // with the remedy and must not be printed twice.
    notes.push(
      `Note: only ${comparable.embedded.toLocaleString()} of ${comparable.symbols.toLocaleString()} indexed symbols ` +
        `(${Math.round(comparable.ratio * 100)}%) have embeddings in the space this query was compared in, so a symbol matching your question may be absent from this list entirely.`,
    )
  }

  // ── the comparison's reach, declared whenever it is small (ASK-002) ───────
  // The note above is an `else if`: it only fires on a VECTOR answer. So on
  // `no-vector-above-threshold` — the reason that means "vectors WERE compared
  // and none cleared the floor" — the answer said, and says, "this query has no
  // close match in the embedded part of the index", while on the reference store
  // that comparison could only ever consider 146 of 262,865 symbols (0.06%).
  // "No close match in the embedded part of the index" is then not a statement
  // about this query's relevance: 99.94% of the corpus was never a candidate.
  // That is the ASK-001/ASK-002 declaration gap — the route and the reason were
  // stated, the REACH was not — so the reach is now stated on the same answer,
  // as its own sentence, whenever a comparison ran over a small share of the
  // corpus. It never duplicates the cause: the cause names WHY we are lexical,
  // this names HOW MUCH of the corpus the vector route could even see.
  if (retrieval.measured === true && comparable && comparable.ratio < REACH_DISCLOSURE_RATIO) {
    // Round DOWN to three decimals rather than to one: an earlier version printed
    // 0.0555% as "0.10%", overstating the reach it was disclosing by 2x. A sentence
    // whose job is to say how little was compared must not round it up.
    const pctOf = (ratio: number): string => {
      const pct = ratio * 100
      if (pct < 0.001) return "under 0.001"
      // Trim trailing zeros with plain string ops, NOT a regex: this file is under
      // the no-regex policy (§0.7) and a `replace(/0+$/)` here failed the gate that
      // enforces it (`verify-ask-deep` A2).
      let fixed = pct.toFixed(3)
      while (fixed.endsWith("0")) fixed = fixed.slice(0, -1)
      if (fixed.endsWith(".")) fixed = fixed.slice(0, -1)
      return fixed
    }
    notes.push(
      `Note: the vector route could only compare ${comparable.embedded.toLocaleString()} of ${comparable.symbols.toLocaleString()} indexed symbols ` +
        `(${pctOf(comparable.ratio)}%) — the configured model has no stored embedding for the rest. A "no close match" finding above is therefore about that small share of the index, ` +
        `not about the whole corpus; the lexical matches below cover the whole corpus. Run the embedding backfill to widen what the vector route can compare.`,
    )
  }

  // What the words route actually matched, stated in the answer. Without this, the
  // terms route turns an honest refusal into a confident-looking non-answer.
  const tm = semantic.metadata.termMatch
  if (tm && tm.queryTerms.length > 0) {
    const matched = tm.topMatched
    const ignored = tm.queryTerms.filter((t) => !matched.includes(t))
    const basis =
      matched.length === tm.queryTerms.length
        ? `every word you used (${matched.join(", ")})`
        : matched.length === 1
          ? `ONE word (${matched[0]})`
          : `${matched.length} of ${tm.queryTerms.length} words (${matched.join(", ")})`
    notes.push(
      `Note: these came from a KEYWORD match on ${basis} of your query, not from understanding it. ` +
        (ignored.length
          ? `The result does not mention ${ignored.join(", ")} at all, so the code you asked about may simply not be here — this codebase may not do that. `
          : "") +
        `Treat the list below as places that happen to contain those words, not as an answer.`,
    )
  }

  const header = "Closest matches from the AST index for your query (search results, not a verified answer):\n\n"
  let combinedAnswer = notes.length ? notes.join("\n") + "\n\n" + header : header
  const sources: Array<{ file: string; line: number; context: string }> = []
  for (const res of semantic.results) {
    const staleMark = freshnessMarker(res)
    combinedAnswer += `--- File: ${res.file} (Line ${res.line})${staleMark} ---\n`
    // Only print a similarity when one was actually computed.
    const score = typeof res.similarity === "number" ? ` — similarity ${res.similarity.toFixed(3)}` : ""
    combinedAnswer += `[${res.symbolType}] ${res.symbolName}${score}${staleMark}\n`
    const truncated = (res.snippet || "").split("\n").slice(0, 30).join("\n")
    if (truncated) combinedAnswer += `\`\`\`\n${truncated}\n\`\`\`\n\n`
    sources.push({ file: res.file, line: res.line, context: res.symbolName + (res.stale ? " (STALE)" : "") + (res.missing ? " (MISSING)" : "") })
  }
  // ── UNIQ-001: DO NOT ECHO THE SENTENCE INTO A NAME-INDEX QUERY ─────────────
  // The old clause was `bb_search(query='<the caller's whole sentence>')`. `bb_search`
  // matches symbol NAMES, and a natural-language sentence is not a name, so that command
  // returns NOTHING: MEASURED on bettercap, `bb_search` with 3 of 3 NL probes answered
  // `totalMatches=0`. A pointer that costs the reader a round trip and teaches them the
  // wrong door is worse than no pointer — it is the same "forced" failure ASK-019 was
  // scoped to avoid, on the arm ASK-019 deliberately did not touch.
  //
  // The fix keeps the DOOR and drops the FALSE ARGUMENT. `bb_search` is still the right
  // place to look, and its honest use here is a SHORT NAME the reader can take from the
  // answer itself — the matched terms are already printed in the note above ("every word
  // you used (http, proxy)"), so the reader is not stranded for a query string.
  //
  // `mode="file"` is a SEPARATE and legitimate capability (read an indexed file by path)
  // and is untouched: UNIQ-001 is about handing a sentence where a name belongs, not about
  // the file reader.
  const searchableTerms = (semantic.metadata.termMatch?.topMatched ?? []).filter((t) => t.length > 1).slice(0, 2)
  combinedAnswer += searchableTerms.length > 0
    ? `\n— To look a NAME up rather than ask a question, \`bb_search\` is the dedicated door (exact, prefix and substring symbol-name matching). A short term from this answer works as a query — e.g. ${searchableTerms.map((t) => `\`bb_search(query='${t}')\``).join(" or ")}.\n`
    : `\n— To look a NAME up rather than ask a question, \`bb_search\` is the dedicated door (exact, prefix and substring symbol-name matching). Pass a SHORT NAME, not this sentence: \`bb_search\` matches symbol names, so a natural-language question returns nothing.\n`
  combinedAnswer += `— Use bb_search with mode="file" to read any indexed file.`

  const measured = semantic.results.map((r) => (typeof r.similarity === "number" ? r.similarity : null)).filter((s): s is number => s !== null)
  const nonDiscriminative = semantic.metadata.discriminative === false
  // Confidence is derived ONLY from a real similarity, and only on the vector path.
  // On the keyword path no score exists, so confidence is a declared low constant
  // rather than an average of zeros that reads as measured. When the ranking says
  // it cannot separate candidates, the mean is capped and labelled: a number the
  // answer calls unreliable cannot be published as 0.74.
  const rawConfidence = measured.length === 0
    ? 0.2
    : Math.round(Math.max(0.2, Math.min(0.85, measured.reduce((a, b) => a + b, 0) / measured.length)) * 100) / 100
  const confidence = nonDiscriminative ? Math.min(0.4, rawConfidence) : rawConfidence
  const confidenceKind: ConfidenceKind = nonDiscriminative
    ? "non-discriminative"
    : measured.length === 0
      ? "declared-floor"
      : "similarity-mean"

  // ── bounds: WHICH route's match set does this answer describe? ──────────────
  // The vector candidate count is the right bound ON THE VECTOR PATH, where it is
  // the number of stored vectors that cleared the floor. On the KEYWORD path it is
  // 0 by construction — nothing was compared — so using it published
  // `totalMatches=0` beside a corpus the lexical engine had measured thousands of
  // matches in. The two routes have two different match sets and each now reports
  // its own (ASK-004).
  const lexical = isFallback ? retrieval.lexicalMatchSet : undefined
  let truncationReason: string | undefined
  let truncated: boolean
  let totalMatches: number | null
  if (lexical) {
    // Undefined count is a declared UNKNOWN, never 0 — a lexical search that
    // failed to run measured nothing, and "0 matches" would be invention.
    totalMatches = lexical.totalMatches
    // Two different cuts, both real: the lexical engine's own candidate cap, and
    // this answer's page. Naming them separately matters because the remedies
    // differ (re-query narrower vs ask for a bigger page).
    truncated = lexical.capped || lexical.totalMatches > sources.length
    truncationReason = lexical.capped
      ? `the keyword match set was capped by the lexical engine's own bound; ${lexical.totalMatches} match(es) were ranked, and this page shows ${sources.length}`
      : lexical.totalMatches > sources.length
        ? `limit ${limit} of ${lexical.totalMatches} keyword matches`
        : undefined
  } else {
    totalMatches = retrieval.rankedCandidates ?? null
    truncationReason = retrieval.scanCapped
      ? scanCapSentence(retrieval)
      : retrieval.rankedCandidates != null && retrieval.rankedCandidates > sources.length
        ? `limit ${limit} of ${retrieval.rankedCandidates} candidates above the similarity floor`
        : undefined
    truncated = retrieval.scanCapped === true || (retrieval.rankedCandidates ?? 0) > sources.length
  }

  return {
    answer: combinedAnswer,
    confidence,
    confidenceKind,
    sources,
    route: "retrieval",
    bounds: boundsWith(sources.length, totalMatches, truncated, truncationReason),
    retrieval,
    provenance: semanticProvenance(projectId, semantic.provenance),
  }
}
