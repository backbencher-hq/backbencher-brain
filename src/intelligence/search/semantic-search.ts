// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — vector retrieval for bb_ask: it embeds a question, compares
//   only stored vectors from the same model and width, and returns ranked candidates
//   with the provenance, freshness and comparison facts the answer needs.
// WHICH TOOL IT SERVES — bb_ask (mutability read, requiresIndex true, modes: answer).
// WHY IT IS SHAPED THIS WAY — three constraints force the design:
//   1. a READ must not write. Every open is byte-read-only, the legacy-blob
//      promotion that used to be scheduled for read rows is gone (that belongs to
//      indexing), and the fallback engines are the only remaining shared readers.
//   2. a similarity is only meaningful in ONE vector space, so the query model and
//      width are authoritative and rows from any other space are excluded.
//   3. a number's meaning must be declared with it: the comparison coverage is
//      measured for the model that was ACTUALLY compared (after the query vector
//      exists), the scan cap is published, and a provider that does not answer in
//      time is reported instead of hiding as slow retrieval.
// WHERE ITS EVIDENCE LIVES — docs/tools/bb_ask.md, docs/BB_ASK.md,
//   validation/tools/bb_ask/**, gates: npx tsx script/m13/verify-ask-honesty.ts,
//   npx tsx script/verify-semantic.ts, npx tsx script/m13/verify-ask-integration.ts.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/intelligence/search/quick-answer.ts,
//   src/mcp/tools/bb_ask/{handler,descriptor}.ts, docs/BB_ASK.md, those gates.
// CONTRACTS IT MUST NOT BREAK — read-only access to the index; model/width
//   consistency; similarity null (never 0) on the lexical path; declared absence
//   via fallbackReason; declared coverage, scan bounds and embedding-timeout facts.
// ─────────────────────────────────────────────────────────────────────────────

import { BrainDatabase } from "../../brain/database"
import { checkResultsFreshness } from "../../brain/freshness"
import { SemanticEngine } from "../../brain/semantic/engine"
import { cosineFloat32, readRowVector } from "../../brain/semantic/vector-binary"
import { AnalysisExclusions } from "../../ast/analysis-exclusions"
// ASK-014: the behaviour-kind filter is DERIVED from the indexer's own enum rather
// than transcribed, so a kind the indexer adds later cannot be silently dropped
// from the vector pool. See the DATA_KINDS block for why this is a denylist.
import { ASTEngine } from "../../ast/engine"
import type { ProjectID } from "../../project/schema"
import type { SemanticResult, SemanticSearchOptions, SemanticSearchResults } from "../contracts"
import { readSymbolSnippet } from "../source-utils"
import { makeProvenance } from "../evidence"
import { MIN_CONFIGURED_SPACE_COVERAGE, planEmbeddingSpaces, readEmbeddingSpaces, resolveConfiguredEmbeddingModel, type EmbeddingSpacePlan } from "../../brain/semantic/embedding-spaces"

declare module "../contracts" {
  interface SemanticResult {
    /**
     * True when the indexed file no longer exists on disk. Distinct from
     * `stale` (the file changed): a deleted file is not "changed", and a reader
     * deciding whether to trust a citation needs to know which one it is.
     */
    missing?: boolean
  }
}

/** Hard cap on candidate vectors loaded for the dense scan. Bounds memory and CPU;
 *  when it is reached the scan is a deterministic prefix of the embedding table
 *  (ordered by entity_id) and that fact is published in `scan.capped`. */
/**
 * E-T2: the scan cap is PARSED, not merely read.
 *
 * `Number(process.env.BB_VECTOR_SCAN_CAP || 20000)` accepted anything. Two values in
 * that range are silently destructive rather than merely wrong, because the cap is
 * bound as a SQL `LIMIT ?`:
 *
 *   · `abc` parses to NaN, which reaches SQLite as a non-numeric bind and raises
 *     `datatype mismatch` out of `bb_ask` — an error whose text names neither the
 *     variable nor the file, so the user cannot tell what to fix;
 *   · a negative value becomes `LIMIT -5`, which SQLite reads as "no limit", so the
 *     scan silently becomes unbounded over the whole embedding table (214,192 rows
 *     here) instead of stopping at 20,000.
 *
 * The sibling `resolveEmbeddingWaitMs` below already clamps its own variable against
 * a hard maximum; this one did not, which is what identifies the omission rather than
 * a convention. A declared value is honoured up to the hard cap, anything unusable
 * falls back to the default instead of propagating.
 */
export const VECTOR_SCAN_CAP_DEFAULT = 20_000
/** Upper bound on the dense-scan window: bounds memory and CPU per query. */
export const VECTOR_SCAN_HARD_MAX = 200_000
export function resolveVectorScanCap(env: Record<string, string | undefined>): number {
  const declared = Number(env.BB_VECTOR_SCAN_CAP)
  if (!Number.isFinite(declared) || declared < 1) return VECTOR_SCAN_CAP_DEFAULT
  return Math.min(Math.floor(declared), VECTOR_SCAN_HARD_MAX)
}
export const VECTOR_SCAN_CAP = resolveVectorScanCap(process.env)

/**
 * Whether a fallback reason means a vector comparison actually HAPPENED.
 *
 * This is the TAXONOMY of reasons — "the query could not be embedded / the index
 * could not be read" (nothing was compared, so corpus coverage says nothing)
 * versus "the query WAS compared and no vector qualified" (a real
 * coverage/quality fact). Collapsing them let `bb_ask` print "coverage too low"
 * for a timed-out provider whose coverage had been measured as 0/0 — a false
 * cause, for a comparison that never ran (ASK-003).
 *
 * WHERE THE FACT ACTUALLY COMES FROM NOW. The reason is an INDICATOR, not the
 * answer: the engine measures whether a model was resolved and publishes
 * `SemanticComparison.measured`, and the answer layer keys on that. This
 * function is retained as the reason→class taxonomy the gates and the docs use,
 * so a reader comparing a reason code with the class it implies still has one
 * table to read. A reason that says "compared" but arrives with
 * `measured:false` is a routing bug, and `measured` wins.
 *
 * Exported so the answer engine and the gate read ONE table instead of each
 * keeping its own copy of the same taxonomy.
 */
export function fallbackComparedVectors(reason: string | undefined): boolean {
  switch (reason) {
    case "no-vector-above-threshold":
    case "no-resolvable-entities":
      return true
    case "no-matching-model-embeddings":
      // A model-exact scan was attempted and returned zero rows: the space was
      // probed (so the model/width were resolved), but no vector was compared.
      // Declared as "not compared" — `bb_ask` says the vector route had nothing
      // to compare rather than blaming a score.
      return false
    default:
      return false
  }
}

/** How much a query embedding may block the tool before the local fallback runs,
 *  when the caller has NOT declared a wait of its own. The provider bound is 30 s
 *  by default; a read tool that answers in ~2 s cannot wait for it. The answer
 *  declares the bound that fired.
 *
 *  This is a DEFAULT, not a cap on the caller. An explicit
 *  BB_EMBEDDING_TIMEOUT_MS is the caller stating how long it will wait, and it
 *  wins — bounded by EMBEDDING_WAIT_HARD_MAX_MS so a typo cannot hang a tool call
 *  for an hour. Before this was separated, `Math.min(providerBound, 2000)` made the
 *  setting unraisable: BB_EMBEDDING_TIMEOUT_MS=15000 still waited 2000 ms and then
 *  silently answered from the local 50-dimension space. */
export const EMBEDDING_WAIT_CEILING_MS = 2000

/** Hard ceiling an explicit BB_EMBEDDING_TIMEOUT_MS cannot exceed. Bounds a tool
 *  call's worst case; high enough to let a slow-but-working provider answer. */
export const EMBEDDING_WAIT_HARD_MAX_MS = 60_000

/**
 * The wall-clock bound one query embedding may use, in ms.
 *
 * Unset `BB_EMBEDDING_TIMEOUT_MS` → the read-tool default (2 s), because a tool
 * that answers in ~2 s must not block for the provider's 30 s.
 * EXPLICIT `BB_EMBEDDING_TIMEOUT_MS` → that value, capped at
 * EMBEDDING_WAIT_HARD_MAX_MS (60 s). The caller has stated how long it will wait,
 * so the read-tool default must not override it — the defect this replaces was
 * `Math.min(providerBound, 2000)`, where 15000 silently became 2000 and the answer
 * fell back to the 50-dimension local space without the caller being able to ask
 * for more time.
 *
 * Exported so a gate can assert the arithmetic with a supplied env instead of
 * depending on the ambient one.
 */
export function resolveEmbeddingWaitMs(env: Record<string, string | undefined>): number {
  const fromEnv = Number(env.BB_EMBEDDING_TIMEOUT_MS)
  const declared = Number.isFinite(fromEnv) && fromEnv > 0
  if (declared) return Math.min(fromEnv, EMBEDDING_WAIT_HARD_MAX_MS)
  return Math.min(30_000, EMBEDDING_WAIT_CEILING_MS)
}

/**
 * How close two scores must be for the ranking to be treated as unable to tell
 * them apart. 0.05 on a cosine is roughly the resolution of a 50-dimensional
 * hashed space: one extra vocabulary word in a typical body moves the score by
 * about this much, so results within it differ by vocabulary rather than by
 * anything about the question.
 */
const NON_DISCRIMINATIVE_MARGIN = 0.05

/**
 * Minimum cosine for a LEGACY local word-vector row to be returned at all.
 *
 * The local space is REMOVED (see `localQueryVector`'s tombstone below and
 * local-embed.ts's header). This constant survives because the floor is part of
 * the stored contract: `brain_semantic_embedding.similarity_threshold` was
 * written as 0.7 for provider rows and 0.15 for tfidf rows, and old local rows
 * carry their own width. Nothing compares in the local space any more, so this
 * number is no longer SELECTED — it is retained as the named historical floor so
 * a reader who finds 0.5 in an old index or an old report can identify where it
 * came from. It is deliberately not deleted-with-the-space because deleting it
 * would make an old row's threshold unattributable.
 *
 * The old comment (the floor was raised from 0.15 to 0.5 because 0.15 sat below
 * the false-positive median) is kept in the measurement record, not here.
 */
export const LOCAL_VECTOR_FLOOR = 0.5

/** Minimum cosine for an API embedding model match — the only floor now applied. */
export const DENSE_MODEL_FLOOR = 0.35

// Sparse/incompatible model labels that must never be fed to dense cosine.
//
// `tfidf-v1` is a SEPARATE sparse-token space and is NOT touched by the local
// removal. VERIFIED, and it must stay: `script/m19/verify-fallback-scale.ts:143`
// asserts that tfidf-labelled rows are excluded from dense cosine
// (`fallbackReason === "no-matching-model-embeddings"`), and
// `src/ast/parallel-indexer.ts:3616-3633` writes tfidf rows as the index-side
// fallback when the provider refuses a batch. Any reader of these rows keys on
// the LABEL, never on width, so the set stays.
const NON_DENSE_MODELS = new Set(["tfidf-v1"])

/** Facts about the vector space that was compared. `comparable*` counts are for the
 *  query model and width; `library*` counts describe every stored embedding, which
 *  is a different number and is labelled as such.
 *
 *  `measured` — DID A VECTOR COMPARISON HAPPEN AT ALL? (ASK-003)
 *  The `comparable*` triple is a measurement of "how much of the corpus is in the
 *  space this query was compared in". When no comparison ran, there is no space:
 *  a timed-out provider, a failed embedding or an unreadable index never resolved
 *  a query model, so `measureCounts(raw, projectId, null, 0)` has no model to scope
 *  the count to and legitimately returns `comparableEmbeddings = 0`. The pair
 *  (`0`, `librarySymbols`) then serialises as `embeddingCoverage: 0` over a
 *  262,865-symbol corpus — a MEASURED-LOOKING 0% that states, in the
 *  machine-readable facts, the same false cause the answer text used to print.
 *  `measured:false` says the triple is absent because nothing was compared; the
 *  coverage fields are then NOT published, because an absent field reads as
 *  "not measured" and a 0 reads as "measured, and the corpus is empty". */
export interface SemanticComparison {
  queryModel: string
  dimension: number
  /** True only when a query vector existed and was compared against stored vectors. */
  measured: boolean
  comparableSymbols: number
  comparableEmbeddings: number
  comparableCoverage: number
  librarySymbols: number
  libraryEmbeddings: number
  libraryCoverage: number
}

/** Bounds on the scan that produced the results, so a prefix is never read as a
 *  complete match set. */
export interface SemanticScan {
  cap: number
  scannedRows: number
  filteredRows: number
  rankedCandidates: number
  capped: boolean
  /**
   * HOW the window was chosen. ASK-017: the answer used to hardcode
   * "a deterministic prefix of the embedding table (ordered by entity_id)"
   * regardless of what actually ran, so once the scan order became selectable
   * that sentence reported a fact nobody had measured. It is carried here so
   * the prose is derived from the scan rather than asserted about it.
   */
  order?: "entity" | "hash"
  /** The pool the cap was applied to (code-only filter shrinks it). */
  pool?: "code" | "all"
  /** Rows in the pool BEFORE the cap, so a reader can size the sample. */
  poolRows?: number
  /**
   * True when the CODE pool produced nothing above the similarity floor and the
   * scan was re-run over the full corpus. The non-code fallback exists because a
   * code-only pool structurally cannot return a `.sql`/`.yaml`/`.json`/markdown
   * answer — the class of question whose right answer is a DDL file. It is
   * declared rather than silent: a reader must be able to tell a code ranking
   * from a whole-corpus ranking, and the two have different reach.
   */
  fallbackFromCodePool?: boolean
  /**
   * ASK-014: rows the behaviour-KIND filter removed from the code pool, so the
   * answer can state its own composition. `poolRows` is what survived BOTH
   * filters; without this number a reader cannot tell a ranking narrowed to
   * behaviour symbols from one that was not, and the two have different recall
   * (a `.constant`/`.property` answer is structurally unreachable in the filtered
   * pool). This is the filter's effect made visible rather than implied.
   *
   * ABSENT, never 0, when the full pool was scanned by request
   * (`BB_ASK_SCAN_CODE_ONLY=0`): no kind filter ran, so there is no removed count
   * to report and publishing a 0 would be a measured-looking claim about a filter
   * that never executed (ASK-003's defect shape).
   */
  kindFilterRemoved?: number
}

/** What the ask-time embedding did: whether the provider answered inside the tool's
 *  ceiling, and which vector space answered when it did not. */
export interface SemanticEmbeddingBound {
  waitCeilingMs: number
  timedOut: boolean
  fellBackTo: string | null
}

export type SemanticSearchFacts = {
  comparison: SemanticComparison
  scan: SemanticScan
  embeddingBound?: SemanticEmbeddingBound
  /**
   * Extra DECLARED facts to carry into a keyword fallback's provenance — e.g.
   * the configured embedding space's pending backfill, which is why no vector
   * answer was possible. Never a guess: only measured facts a caller supplied.
   */
  extraUnknowns?: string[]
  /**
   * The keyword fallback's OWN match-set size, measured by `content-search` and
   * therefore a count over the lexical corpus — never the vector candidate
   * count, which on a fallback is 0 because nothing was compared.
   *
   * It lives here rather than being re-derived by the answer engine because the
   * engine threw this number away: `keywordFallback` mapped `searchContent`'s
   * rows to `SemanticResult[]` and dropped the `totalMatches` property attached
   * to the array, so `bb_ask` published `totalMatches=0` beside a corpus that
   * held thousands of matches (ASK-004). A number the caller cannot see is the
   * defect; carrying it is the fix.
   */
  lexicalMatchSet?: {
    totalMatches: number
    /** The match set was itself capped by the lexical engine's own bound. */
    capped: boolean
    matchMode?: "phrase" | "terms"
    /** How much of the corpus has a searchable body — see SearchResults. */
    bodyCoverage?: { withBody: number; symbols: number; ratio: number }
  }
}

export type SemanticSearchResultsWithFacts = SemanticSearchResults & SemanticSearchFacts

/** Stored embedding rows and indexable symbols, read through a byte-read-only
 *  handle. Two queries rather than one subquery pair so the model filter applies
 *  to the embedding count: a project can hold several models at once. */
async function measureCounts(
  raw: any,
  projectId: ProjectID,
  model: string | null,
  dimension: number,
): Promise<SemanticComparison> {
  let librarySymbols = 0
  let libraryEmbeddings = 0
  let comparableEmbeddings = 0
  try {
    librarySymbols = ((raw.prepare("SELECT COUNT(*) AS c FROM brain_symbol WHERE project_id = ?").get(projectId) as any)?.c ?? 0)
    // SEM-2 fixed, then OVER-CORRECTED, then corrected again (SYS-007 follow-on, 2026-12-10).
    //
    // The original defect was real: retired `tfidf-v1` sparse rows have a NULL blob and
    // no read path can use them, so counting them inflated `libraryCoverage`. The repair
    // used `embedding_blob IS NOT NULL` as the readability test — but that is the
    // ACCELERATOR column, not the data. A row that simply has not been promoted yet is
    // perfectly readable from `embedding_vector` and genuinely comparable; it was being
    // counted as unusable. The result was a coverage count that disagreed with what the
    // scan actually compared (`comparable=3 scanned=4`), which is the one thing this
    // triple exists to measure.
    //
    // (This comment used to say a `vector-promote.ts` filled the blob "LAZILY" on a
    // read. That module and its caller are gone — commit 2315bd0ed made the answer path
    // read-only, and the module was later deleted because nothing could reach it. The
    // blob is now filled only by an index run's `vectorBlobs` post-phase, which is why
    // this arm must treat JSON-only rows as first-class data rather than as a gap.)
    //
    // The 2026-12-10 repair used `(embedding_blob IS NOT NULL OR embedding_vector IS NOT NULL)`.
    // `embedding_vector` is NOT NULL by schema (`schema-ddl.ts`), so that OR was a tautology:
    // it counted EVERY row again, including the `tfidf-v1` sparse rows it claims to exclude
    // "by their model label" (measured: 262 tfidf rows counted as readable coverage across the
    // local stores). The readable test is a DENSE row carrying a vector in EITHER
    // representation: a blob, or a non-empty JSON vector for a model that is not sparse.
    // `DENSE_READABLE_SQL` is the SAME predicate `scanWhere` uses, so the count and the scan
    // cannot drift apart (and it degrades to `DENSE_READABLE_JSON_ONLY_SQL` when the lazy blob
    // column is absent, as it is on an index not yet opened read-write).
    const DENSE_READABLE = hasBlobColumn(raw) ? DENSE_READABLE_SQL : DENSE_READABLE_JSON_ONLY_SQL
    libraryEmbeddings = ((raw.prepare(`SELECT COUNT(DISTINCT entity_id) AS c FROM brain_semantic_embedding WHERE project_id = ? AND ${DENSE_READABLE}`).get(projectId) as any)?.c ?? 0)
    if (model !== null) {
      // Same predicate as the scan and as `libraryEmbeddings`, so this count is the
      // population the query was compared against rather than a parallel definition of it.
      comparableEmbeddings = ((raw
        .prepare(`SELECT COUNT(DISTINCT entity_id) AS c FROM brain_semantic_embedding WHERE project_id = ? AND embedding_model = ? AND vector_dimension = ? AND ${DENSE_READABLE}`)
        .get(projectId, model, dimension) as any)?.c ?? 0)
    }
  } catch {
    // A count that cannot be read is reported as zero coverage with the call's
    // limitations, never as a full index.
  }
  return {
    queryModel: model ?? "none",
    dimension,
    // A model is only named when one was resolved, and a count is only scoped when a
    // model exists. `model === null` is exactly the "nothing was compared" case: the
    // zero below is then ABSENCE, not a measurement (ASK-003).
    measured: model !== null,
    comparableSymbols: librarySymbols,
    comparableEmbeddings,
    comparableCoverage: librarySymbols > 0 ? comparableEmbeddings / librarySymbols : 0,
    librarySymbols,
    libraryEmbeddings,
    libraryCoverage: librarySymbols > 0 ? libraryEmbeddings / librarySymbols : 0,
  }
}

type EmbeddingRow = {
  rowid?: number
  entityId: string
  vector: string
  /** Little-endian float32 accelerator; null on legacy rows. */
  blob?: Uint8Array | null
  model: string
}

// The accelerator column is added at open (ensureSchemaIfNew). A byte-read-only
// open deliberately skips migrations, so the column may be absent on an index
// that has not been opened read-write since the column landed — detected once per
// handle and answered from JSON only, never by failing.
const blobColumnByHandle = new WeakMap<object, boolean>()
function hasBlobColumn(raw: any): boolean {
  const cached = blobColumnByHandle.get(raw)
  if (cached !== undefined) return cached
  let has = false
  try {
    has = (raw.prepare("PRAGMA table_info(brain_semantic_embedding)").all() as Array<{ name: string }>).some((c) => c.name === "embedding_blob")
  } catch {
    has = false
  }
  blobColumnByHandle.set(raw, has)
  return has
}

/**
 * SQL predicate for "this row holds a usable DENSE vector".
 *
 * The SEM-2 coverage counts and the vector SCAN must describe ONE population. Written
 * separately they drifted twice: the count first required `embedding_blob IS NOT NULL`
 * (the lazy accelerator), then over-corrected to `embedding_vector IS NOT NULL`, which is
 * a tautology because that column is NOT NULL by schema — it counted retired `tfidf-v1`
 * sparse rows as readable coverage again.
 *
 * `embedding_model <> 'tfidf-v1'` is the sparse exclusion (the model LABEL, never the
 * width). A dense row is readable when it has a blob OR a NON-EMPTY, PARSEABLE JSON vector
 * — the two representations `readRowVector` accepts. `DENSE_READABLE_JSON_ONLY_SQL` covers
 * the blob column being absent (an index not yet opened read-write, or the M50 M2 mutation)
 * so the predicate reduces to the JSON arm instead of throwing on an unknown column.
 *
 * `json_valid(...)` IS PART OF READABILITY, AND ITS ABSENCE WAS A MEASURED DEFECT. Testing
 * only `embedding_vector <> ''` accepts a row whose text is not JSON at all — measured on
 * the M13 A3 adversarial store, where a row carrying `{not valid json` at the query's own
 * model and width was counted (`comparable=4`) but could never be compared, because
 * `readRowVector` parses the text and rejects it (`scanned=3`). A count that reports a row
 * the scan cannot read is the exact drift this predicate exists to prevent; the fix is to
 * make the predicate ask what the reader asks. This does NOT narrow the population the
 * SCAN walks — `readRowVector` already rejected that row — it stops the COUNT from claiming
 * it. Dimension is deliberately not tested here: it is a bind parameter at the count sites,
 * and a row with a valid vector of the wrong width is excluded by the model/width predicates
 * those sites already carry.
 * The constants are top-level so `script/xl/verify-sem2-all-sites.ts` can resolve the
 * named predicate at every count site — a named predicate is the fix, and the gate must
 * still be able to see the readability test through it.
 */
export const DENSE_READABLE_SQL = "(embedding_model <> 'tfidf-v1' AND (embedding_blob IS NOT NULL OR (embedding_vector <> '' AND json_valid(embedding_vector))))"
export const DENSE_READABLE_JSON_ONLY_SQL = "(embedding_model <> 'tfidf-v1' AND embedding_vector <> '' AND json_valid(embedding_vector))"

type SymbolRow = {
  id: string
  name: string
  symbolType: string
  line: number
  lineEnd: number
  fileId: string
  relativePath: string
  filePath: string
  language: string
}

/** Resolve a promise, or report that the wait ceiling fired. The underlying
 *  promise keeps its own rejection handler, so a late provider answer cannot
 *  become an unhandled rejection after the tool has moved on. */
async function boundedWait<T>(
  promise: Promise<T>,
  waitMs: number,
): Promise<{ timedOut: false; value: T } | { timedOut: true }> {
  let timer: ReturnType<typeof setTimeout> | null = null
  const timeout = new Promise<{ timedOut: true }>((resolve) => {
    timer = setTimeout(() => resolve({ timedOut: true }), waitMs)
    if (typeof (timer as any).unref === "function") (timer as any).unref()
  })
  const settled = promise.then(
    (value) => ({ timedOut: false as const, value }),
    () => ({ timedOut: true as const }),
  )
  const winner = await Promise.race([settled, timeout])
  if (timer) clearTimeout(timer)
  return winner
}

/** Removed: `localQueryVector()`.
 *
 *  WHAT IT DID. On a provider timeout it built a 50-dimensional hashed
 *  word-vector for the QUESTION from the project's vocabulary and returned it as
 *  the query vector, so the scan compared the question in the
 *  `local-word-vectors-v3` space.
 *
 *  WHY IT IS GONE (owner decision, wave 2). That space held 367 of 214,235
 *  symbols = 0.17% coverage (measured against the project DB:
 *  `SELECT embedding_model, COUNT(*) FROM brain_semantic_embedding GROUP BY 1`
 *  → local-word-vectors-v3:50:367, nvidia/nemotron-3.5-embed-8b:4096:212827).
 *  The provider exceeded this file's 2 s ceiling on roughly half of queries
 *  (measured latency: 425 / 4,304 / 700 ms), and when it did, this function let
 *  the read path return a CONFIDENTLY RANKED LIST over that 0.17%. The scores
 *  were real cosines in a real space; they were just computed over almost
 *  nothing, and the answer presented them as semantic.
 *
 *  A local vector can no longer be produced, so no code path may compare in that
 *  space. The timeout site below declares the degradation and routes to
 *  `keywordFallback()`, which searches the FTS index covering 214,122 symbols
 *  (99.9%). That is a REPLACEMENT of a bad fallback with a better one that
 *  already existed, not the loss of a fallback.
 */

// Vector-backed semantic retrieval with strict model consistency.
//
// Rules enforced here:
// - The query vector's producing model (SemanticEngine.getLastEmbeddingModel, or the
//   local label when a provider timeout forced the local fallback) is authoritative.
//   Only stored embeddings from that same model AND dimension are compared.
// - tfidf-v1 and any non-finite/non-numeric vectors are excluded from the dense path.
// - Every response carries metadata: query model, index model, method, dimension,
//   scan counts, fallback reason, and the comparison/scan/embedding facts.
// - Access is read-only: no schema creation, no healing, no blob promotion.
export async function semanticVectorSearch(
  projectId: ProjectID,
  query: string,
  options: SemanticSearchOptions = {},
): Promise<SemanticSearchResultsWithFacts> {
  // Page size is a work budget. The tool refuses <1 and >100 at its door; the
  // engine clamps so a direct caller cannot turn it into an unbounded job.
  const maxResults = Math.max(1, Math.min(100, Math.floor(options.maxResults ?? 50)))

  let raw: any
  try {
    raw = await BrainDatabase.getRawInstance(projectId, { readonly: true })
  } catch (error: any) {
    return unreadableResult(projectId, error?.message ?? String(error))
  }

  const waitCeilingMs = resolveEmbeddingWaitMs(process.env)

  let queryVector: number[] = []
  let queryModel = "unknown"
  let embeddingBound: SemanticEmbeddingBound | undefined
  try {
    const raced = await boundedWait(SemanticEngine.embed(query, projectId as any), waitCeilingMs)
    if (raced.timedOut) {
      // The provider did not answer inside the tool's ceiling. This used to
      // compute a local 50-dimension query vector here and rank over the 0.17%
      // local space — which is the harm this removal exists to end: the answer
      // looked like a semantic ranking and was computed over almost nothing.
      //
      // There is no local vector to produce any more (local-embed.ts). So the
      // timeout is DECLARED and the question is answered lexically over the FTS
      // index. `fellBackTo` is the lexical route's own name, never a model label:
      // naming `local-word-vectors-v3` here would claim a space the product cannot fill.
      //
      // NEW-1: THE COVERAGE FIGURE IS MEASURED, NOT QUOTED. This sentence used to say
      // "214,122 of 214,235 symbols (99.9%)" — numbers frozen at the moment they were
      // written. The store now holds 217,723 symbols, so the message told the user a
      // denominator that no longer existed while presenting it as a measurement.
      //
      // The sentence names the denominator explicitly ("of N"), so it must not carry a
      // stale numerator or a stale percentage either. It now reports the symbol count it
      // actually read, and states the FTS reach as what it is — every indexed symbol —
      // rather than a ratio it did not re-derive.
      embeddingBound = { waitCeilingMs, timedOut: true, fellBackTo: "keyword-fallback" }
      const timeoutComparison = await measureCounts(raw, projectId, null, 0)
      return await keywordFallback(projectId, query, options, maxResults, "embedding-timeout", {
        comparison: timeoutComparison,
        scan: emptyScan(),
        ...(embeddingBound ? { embeddingBound } : {}),
        extraUnknowns: [
          `The embedding provider did not answer within ${waitCeilingMs} ms. The local word-vector fallback space was REMOVED, so this answer is a KEYWORD match over the FTS index (which covers every one of the ${timeoutComparison.librarySymbols.toLocaleString()} indexed symbols) and not a semantic ranking. Raise BB_EMBEDDING_TIMEOUT_MS if the provider is merely slow.`,
        ],
      })
    } else {
      queryVector = raced.value
      queryModel = SemanticEngine.getLastEmbeddingModel()
    }
  } catch {
    return await keywordFallback(projectId, query, options, maxResults, "embedding-error", {
      comparison: await measureCounts(raw, projectId, null, 0),
      scan: emptyScan(),
      ...(embeddingBound ? { embeddingBound } : {}),
    })
  }

  if (!queryVector || queryVector.length === 0) {
    return await keywordFallback(projectId, query, options, maxResults, "no-query-vector", {
      comparison: await measureCounts(raw, projectId, null, 0),
      scan: emptyScan(),
      ...(embeddingBound ? { embeddingBound } : {}),
    })
  }
  let dimension = queryVector.length
  // A vector of the right SHAPE but no magnitude is a different failure from an
  // empty one: a provider can return a zero vector for a query whose terms it cannot
  // represent (the removed local model did so on every out-of-vocabulary token, and a
  // remote model can still return zeros), and cosine against it is 0 for every row, so
  // NOTHING was compared. The guard is kept for the provider case. Reported as such,
  // with the cause in the query rather than in the index.
  if (queryVector.every((component) => component === 0)) {
    return await keywordFallback(projectId, query, options, maxResults, "degenerate-query-vector", {
      comparison: await measureCounts(raw, projectId, queryModel, dimension),
      scan: emptyScan(),
      ...(embeddingBound ? { embeddingBound } : {}),
    })
  }
  if (NON_DENSE_MODELS.has(queryModel)) {
    return await keywordFallback(projectId, query, options, maxResults, "non-dense-query-model", {
      comparison: await measureCounts(raw, projectId, null, 0),
      scan: emptyScan(),
      ...(embeddingBound ? { embeddingBound } : {}),
    })
  }

  // ── declared space fallback (P2-3), LOCAL ARM REMOVED ─────────────────────
  // The configured provider can be newer than the index. After a provider change
  // a project can hold thousands of vectors from the previous space and almost
  // none from the configured model — measured on bettercap:
  // `nvidia/nemotron-3.5-embed-8b` held 1/55,785 vectors while
  // `local-word-vectors-v3` held 23,924. The scan below stays model-exact
  // (comparing across spaces is prohibited).
  //
  // WHAT CHANGED. This block used to fall back to the populated LOCAL space,
  // embedding the question into it so the similarity stayed meaningful. That arm
  // is deleted with the space: no code path may construct a local query vector,
  // so there is nothing to fall back TO. The remaining decision is narrower and
  // fully honest:
  //   · configured space at/above the coverage floor -> compare there;
  //   · configured space under-covered -> NO vector answer (compareModel is null,
  //     because the only other dense space the process could embed into is gone).
  //     The pending-backfill fact is still declared so the reader knows why.
  //   · leftover `local-word-vectors-v3` rows are named as a LEGACY space to be
  //     replaced, never as a comparison space.
  // A READ still never writes: repairing the space is an index run, so its
  // pending state is reported here, not fixed here.
  let spacePlan: EmbeddingSpacePlan | null = null
  let pendingBackfillNote: string | null = null
  try {
    const librarySymbols = (await measureCounts(raw, projectId, null, 0)).librarySymbols
    spacePlan = planEmbeddingSpaces({
      configuredModel: await resolveConfiguredEmbeddingModel(),
      localModel: SemanticEngine.LEGACY_LOCAL_MODEL_LABEL,
      symbolCount: librarySymbols,
      spaces: readEmbeddingSpaces(raw, projectId),
    })
    if (spacePlan.pendingBackfill) pendingBackfillNote = spacePlan.pendingDetail
  } catch {
    // A plan that cannot be computed must not fail the read: the strict
    // model-consistency scan below remains the contract and its metadata still
    // declares the model/coverage it compared.
  }
  const fallbackExtras = pendingBackfillNote ? { extraUnknowns: [pendingBackfillNote] } : {}

  // ── ASK-009: THE FLOOR IS ENFORCED HERE, OR IT IS NOT A GUARD AT ALL ─────
  //
  // `planEmbeddingSpaces` computed `compareModel = null` for an under-covered
  // space and NOTHING read it: the scan below is gated by `queryModel` and
  // `dimension`, which come from the embedding call, not from the plan. So the
  // documented rule — "a project with <5% configured-space coverage can never
  // return an undeclared keyword answer" — was a comment. Measured on a
  // read-only SampleApp store: `compareModel=null` (coverage 0.056%) beside
  // `scanned=146, dimension=4096, measured=true`.
  //
  // Two harms, and the second is the one that matters:
  //   1. A scan over 146 of 262,907 rows cannot produce a semantic answer. Its
  //      top score is a similarity between the QUESTION and whatever 146 symbols
  //      happened to be embedded first — alphabetically, by `entity_id`. If that
  //      page clears DENSE_MODEL_FLOOR the answer is returned as a VECTOR answer
  //      with a published similarity mean, which reads as "these are the best
  //      matches in your codebase". They are the best of 0.06%.
  //   2. When it does NOT clear the floor the fallback reason is
  //      `no-vector-above-threshold` — a reason whose documented meaning is
  //      "vectors WERE compared and none cleared the floor". That is a verdict
  //      about the QUERY, printed for a corpus that was 99.94% unexamined.
  //
  // So the plan's verdict decides, before the scan runs. `compareModel === null`
  // while a query vector exists means the configured space is unusable, and the
  // honest route is the lexical one with a reason that names the coverage, not
  // the query. The floor therefore never "disables the only vector answers this
  // store produces" (the reason it was left unread): a store under the floor has
  // no vector answer to lose, only a 146-row scan that was never going to be
  // representative. `configured-space-under-covered` is the reason that says so.
  //
  // ── TWO CAUSES, TWO REASONS (measured 2026-12-17, M50 P4) ────────────────
  // `compareModel === null` is produced by TWO unrelated situations, and this
  // branch used to answer both with `configured-space-under-covered`:
  //
  //   1. no provider is configured at all -> nothing could be embedded, so
  //      NOTHING was compared and no coverage was measured;
  //   2. a provider IS configured but its space is under the 5% floor -> the
  //      space was measured and found too thin to rank.
  //
  // The reason vocabulary in `quick-answer.ts` is strict about this: only a
  // reason that MEASURED coverage may name coverage as the cause, because
  // `configured-space-under-covered` prints "`bb index --force` fills the space".
  // In case 1 that advice is false — no index run can create a provider — and
  // the reader is sent to repair an index that was never the problem.
  //
  // Measured on the M50 fixture: `embeddingCoverage: 1` (8 of 8 symbols, 100%)
  // printed beside `fallbackReason: "configured-space-under-covered"`. Coverage
  // was perfect; the fixture simply had no provider configured. The gate caught
  // the contradiction, which is what it is for.
  if (spacePlan && spacePlan.compareModel === null && spacePlan.configuredModel === null) {
    return await keywordFallback(projectId, query, options, maxResults, "no-embedding-provider", {
      comparison: await measureCounts(raw, projectId, null, 0),
      scan: emptyScan(),
      ...(embeddingBound ? { embeddingBound } : {}),
      extraUnknowns: [
        `No embedding provider is configured, so this question could not be embedded and NOTHING was compared against stored vectors. ` +
          `This is a configuration gap, not a coverage problem: the index was not measured and no backfill would change the answer. ` +
          `Set an embedding provider (\`bb setup\`, or BB_EMBEDDING_BASE_URL/BB_EMBEDDING_MODEL/BB_EMBEDDING_API_KEY) and the vector route becomes available; until then answers are LEXICAL over the whole corpus.`,
      ],
    })
  }
  if (spacePlan && spacePlan.compareModel === null) {
    const underCovered = await measureCounts(raw, projectId, queryModel, dimension)
    const covered = (underCovered.comparableSymbols > 0 || underCovered.librarySymbols > 0)
      ? underCovered.comparableCoverage
      : 0
    return await keywordFallback(projectId, query, options, maxResults, "configured-space-under-covered", {
      comparison: underCovered,
      scan: emptyScan(),
      ...(embeddingBound ? { embeddingBound } : {}),
      extraUnknowns: [
        `The configured embedding space ${queryModel} covers ${underCovered.comparableEmbeddings} of ${underCovered.librarySymbols} indexed symbols ` +
          `(${(covered * 100).toFixed(3)}%), below the ${(MIN_CONFIGURED_SPACE_COVERAGE * 100).toFixed(0)}% floor at which a vector answer is presented as "the configured space". ` +
          `A scan over that share cannot rank the codebase — it would rank the ${underCovered.comparableEmbeddings} symbols that happen to be embedded — so it was not run and this answer is LEXICAL over the whole corpus. ` +
          `The cause is an unfinished backfill, not your question: \`bb index\` (or \`bb index --force\`) fills the space.`,
        ...(pendingBackfillNote ? [pendingBackfillNote] : []),
      ],
    })
  }

  // Coverage is measured AFTER the query vector exists, for the model and width
  // that will actually be compared — not for the whole library. The two numbers
  // differ on a mixed-model index (measured: 32,837 stored embeddings library-wide,
  // 1,931 comparable in the local 50-dimension space).
  const comparison = await measureCounts(raw, projectId, queryModel, dimension)

  // Retrieve only same-model, same-dimension embeddings. Deterministic order so
  // truncation at the cap is stable, not arbitrary. The blob column is selected
  // when present so dense rows skip JSON parsing entirely.
  // `rowid` is qualified by table name: when the code-only pool joins brain_symbol
  // and brain_file, an unqualified `rowid` is an ambiguous-column error.
  const columnsBase = "SELECT brain_semantic_embedding.rowid AS rowid, brain_semantic_embedding.entity_id AS entityId, brain_semantic_embedding.embedding_vector AS vector, "
  const columnsBlob = columnsBase + "brain_semantic_embedding.embedding_blob AS blob, brain_semantic_embedding.embedding_model AS model "
  const columnsJson = columnsBase + "brain_semantic_embedding.embedding_model AS model "
  // ── THE SCAN WINDOW (ASK-016, shipped as the default) ──────────────────────
  // `ORDER BY entity_id LIMIT cap` is an ALPHABETICAL SLICE of the filesystem:
  // entity_id is `<projectId>:<filePath>:<name>:<line>`, so the window was the
  // front of the path alphabet and `lib/` (first row at rank 56,735) could never
  // be in it. Measured on SampleApp: the 20,000-row window held `.copilot-tools`
  // 11,000 · `_dev` 7,723 · `.github` 859 · other 418 — ZERO product code, which
  // is why the flagship never returned a payment file for "where is payment
  // verified" (ASK-013/ASK-015).
  //
  // Two changes ship TOGETHER because either alone is worse (ASK-016's B/C arms):
  //   · HASH ORDER — `(rowid * 2654435761) % 2^32` samples the whole table
  //     instead of slicing the path alphabet. Deterministic, so two answers stay
  //     comparable, but uncorrelated with path order.
  //   · CODE POOL — restrict candidates to code languages, so the sample is not
  //     spent on JSON string tables, SVG nodes and markdown headings (72.7% of
  //     the vectors). Ordered BY the hash, so `lib/` becomes reachable.
  // Measured together: top-3 6/19 and the VECTOR route 6/19, against 2/19 and
  // 0/12 for the shipped baseline. Filtering WITHOUT reordering is a regression
  // (0/19) — the two halves are only a product together.
  //
  // WHAT THE SAMPLE IS: cap 20,000 of the code pool (74,975 on SampleApp at the
  // time of measurement) = 26.7% of code. That is SAMPLED, not covered, and the
  // answer states the fraction (ASK-017).
  //
  // BOTH remain overridable for measurement, and the override is honest in both
  // directions: `BB_ASK_SCAN_ORDER=entity` restores the old prefix window and
  // `BB_ASK_SCAN_CODE_ONLY=0` restores the full pool. A caller who disables the
  // sample gets the old (measured-worse) behaviour, declared as the prefix it is.
  const scanOrder = process.env.BB_ASK_SCAN_ORDER === "entity" ? "entity" : "hash"
  const codeOnlyRequested = process.env.BB_ASK_SCAN_CODE_ONLY === "0" ? false : true
  // The embedding table carries no path and no language, so a code pool needs the
  // symbol and file tables. `INDEXED BY` is deliberately NOT used: SQLite picks
  // the (project_id, embedding_model, entity_id, vector_dimension) index for the
  // scan and the join is a primary-key probe per row.
  //
  // The predicate keys on `brain_file.language` — the indexer's OWN language
  // classification — rather than a hand-kept extension list. A `LIKE '%.ts'` list
  // silently excludes `.mts`/`.cts`/`.jsx` and every language the indexer learned
  // after the list was written; the language column is the classifier that
  // produced the symbol in the first place. The set is closed on purpose: it names
  // languages whose symbols carry behaviour. `.dart` is the language SampleApp's
  // answers live in; `css`, `markdown`, `json`, `yaml`, `sql`, `xml`, `html` and
  // `bash` are absent, and that absence is the fix.
  const CODE_LANGUAGES = [
    "dart", "typescript", "tsx", "javascript", "jsx", "python", "go", "java",
    "kotlin", "rust", "ruby", "swift", "c", "cpp", "cs", "csharp", "php",
    "scala", "elixir", "clojure", "haskell", "lua", "r", "julia", "zig",
  ]
  const codeLanguagesSql = CODE_LANGUAGES.map((l) => `'${l}'`).join(",")
  const codeFilterJoin =
    "JOIN brain_symbol s ON s.id = brain_semantic_embedding.entity_id JOIN brain_file f ON f.id = s.file_id "
  // The scan pool is the same DENSE-READABLE population `measureCounts` reports, so
  // `comparableEmbeddings` and the rows the scan walks are one predicate, not two.
  // (The model/width predicates already exclude `tfidf-v1` rows — the sparse rows have
  // their own width — but the readable arm keeps a corrupt/empty dense row out of the
  // pool too, and keeps the SQL text identical to what the coverage count counts.)
  //
  // The WHERE is a FUNCTION of the blob column's presence, not a constant: the column is
  // detected once per handle, and a handle opened before the column was dropped (the M50
  // M2 mutation, or a byte-read-only open racing a migration) holds a stale "true". When
  // the blob query throws on the missing column, the retry must rebuild the WHERE with
  // the JSON-only arm too — otherwise the retry would fail on the very column it is
  // avoiding.
  // NAMED CONSTANTS, NOT A TEMPLATE EXPRESSION, so `script/xl/verify-sem2-all-sites.ts`
  // resolves the readability arm through the name: the gate reads `${IDENT}` and follows the
  // binding to the predicate literal, and a CALL interpolation (`${scanWhereFor(x)}`) is not a
  // name it can follow — the SQL text would look like a count with no readability test.
  const SCAN_WHERE_BLOB = `WHERE brain_semantic_embedding.project_id = ? AND brain_semantic_embedding.embedding_model = ? AND brain_semantic_embedding.vector_dimension = ? AND ${DENSE_READABLE_SQL} `
  const SCAN_WHERE_JSON = `WHERE brain_semantic_embedding.project_id = ? AND brain_semantic_embedding.embedding_model = ? AND brain_semantic_embedding.vector_dimension = ? AND ${DENSE_READABLE_JSON_ONLY_SQL} `
  const scanWhereFor = (blobColumn: boolean): string => (blobColumn ? SCAN_WHERE_BLOB : SCAN_WHERE_JSON)
  // OR binds looser than the ANDs above, so the parenthesised disjunction is what
  // keeps the model/width predicates in force. Getting that wrong would scan every
  // space in the table.
  //
  // ── ASK-014: THE BEHAVIOUR-KIND FILTER (query-side; no re-index) ──────────
  // DERIVED, NOT TRANSCRIBED. This is the indexer's OWN vocabulary
  // (`ASTEngine.SymbolKind`) minus the kinds that carry DATA rather than
  // behaviour. It is deliberately a DENYLIST over the canonical enum: a
  // hand-written allowlist is ANLZ-001's defect shape (the same rule transcribed
  // three times with nothing forcing agreement), and it silently DROPS any kind
  // the indexer learns later — measured: an explicit allowlist cut `extension` 50
  // and `mixin` 18 on SampleApp, and both are Dart behaviour carriers. Keying on
  // the enum means a new behaviour kind is retained by default, which is the
  // failure direction that degrades gracefully instead of emptying the pool.
  //
  // THE DATA KINDS, and why each is excluded:
  //   property · variable · constant — a value, not an implementation. These are
  //     what a JSON translation table, a config dump or a CSS/SCSS block produces,
  //     and they are ~43,248 of SampleApp's 76,453 code vectors.
  //   enum_member — a member of a constant table (same shape as `constant`).
  // `enum`/`type`/`interface`/`struct`/`trait`/`record`/`macro`/`class`/`module`
  // are RETAINED because they carry behaviour in at least one language: `struct`
  // is the behaviour carrier in Go/Rust/C (bettercap: 131 struct rows, e.g.
  // `httpPackage`, `AnyProxy`, `RestAPI` — dropping them degraded a Go corpus,
  // which is exactly the ASK-013 failure class), `extension`/`mixin` in Dart.
  //
  // The four data kinds are read OFF `ASTEngine.SymbolKind` so a rename in the
  // indexer breaks the build here instead of silently changing what the vector
  // pool contains.
  const DATA_KINDS = [
    ASTEngine.SymbolKind.Property,
    ASTEngine.SymbolKind.Variable,
    ASTEngine.SymbolKind.Constant,
    ASTEngine.SymbolKind.EnumMember,
  ]
  const dataKindsSql = DATA_KINDS.map((k) => `'${k}'`).join(",")
  // ── LOAD-BEARING PAIR — DO NOT SEPARATE THESE TWO PREDICATES ──────────────
  // The LANGUAGE filter above and the KIND filter below are load-bearing
  // TOGETHER, and neither is sufficient alone:
  //   · the kind filter alone cannot exclude a style-sheet "class": in the
  //     embedding space `class` is 6,671 rows of bettercap, of which yaml 2,705 ·
  //     scss 2,006 · css 1,016 · xml 483 · json 461 — a CSS or YAML class is
  //     indexed as a `class`, i.e. a kind this filter deliberately KEEPS;
  //   · the language filter alone cannot exclude a code-language `property`,
  //     which is 26,294 rows on SampleApp.
  // So `class` is safe here ONLY because the language filter has already removed
  // those non-code files. An edit that drops or widens the language filter MUST
  // revisit this kind list, or it resurrects thousands of style-sheet and YAML
  // symbols as "behaviour". Measured justification for the pair (bettercap code
  // pool 1,662): language-only keeps 1,662; +kind keeps 1,239 (drops property 321
  // · variable 60 · constant 42).
  const codePoolWhere =
    `AND f.language IN (${codeLanguagesSql}) AND s.symbol_type NOT IN (${dataKindsSql}) `

  /**
   * Run one pool scan: how many rows the pool HOLDS, and the capped page of them.
   *
   * `poolRows` is counted BEFORE the cap so the answer can say what fraction of
   * the corpus it saw — the difference between "sampled 26.7%" and "sampled
   * everything". It is a separate COUNT over the same predicate because SQLite
   * cannot return a window and its partition size in one statement without a
   * window function the plan would then have to materialise.
   */
  const runScan = (codeOnly: boolean): { rows: EmbeddingRow[]; poolRows: number; langOnlyRows: number } => {
    // Build the full FROM/WHERE for a given blob-column state. Rebuilt on the retry
    // below so the JSON-only predicate and the JSON-only column list travel together.
    const fromPrefixFor = (blobColumn: boolean): string =>
      "FROM brain_semantic_embedding " +
      (codeOnly ? codeFilterJoin : "") +
      scanWhereFor(blobColumn) +
      (codeOnly ? codePoolWhere : "")
    const orderFor = (): string =>
      scanOrder === "hash"
        ? "ORDER BY (brain_semantic_embedding.rowid * 2654435761) % 4294967296 LIMIT ?"
        : "ORDER BY brain_semantic_embedding.entity_id LIMIT ?"
    const fromFor = (blobColumn: boolean): string => fromPrefixFor(blobColumn) + orderFor()
    const countPool = (blobColumn: boolean): number => {
      try {
        // COUNT uses the same FROM/WHERE prefix without the ORDER BY/LIMIT suffix,
        // built from the shared prefix rather than stripping it back with a regex.
        return Number((raw.prepare(`SELECT COUNT(*) AS c ${fromPrefixFor(blobColumn)}`).get(projectId, queryModel, dimension) as any)?.c ?? 0)
      } catch {
        return 0
      }
    }
    // ASK-014: count the pool with the LANGUAGE filter only, so the number the
    // KIND filter removed is measurable rather than asserted. Without this the
    // answer could state a pool size but never the filter's effect on it. Only
    // meaningful for the code pool; 0 (absent) otherwise.
    const countLangOnly = (blobColumn: boolean): number => {
      if (!codeOnly) return 0
      // A NAMED local keeps the readability arm resolvable to the sem2 gate (a call
      // interpolation is not a name it follows — see SCAN_WHERE_BLOB).
      const scanWhere = blobColumn ? SCAN_WHERE_BLOB : SCAN_WHERE_JSON
      try {
        return Number(
          (raw
            .prepare(`SELECT COUNT(*) AS c FROM brain_semantic_embedding ${codeFilterJoin} ${scanWhere} AND f.language IN (${codeLanguagesSql}) `)
            .get(projectId, queryModel, dimension) as any)?.c ?? 0,
        )
      } catch {
        return 0
      }
    }
    const bind = [projectId, queryModel, dimension, VECTOR_SCAN_CAP] as const
    let blobColumn = hasBlobColumn(raw)
    let rows: EmbeddingRow[]
    if (blobColumn) {
      try {
        rows = raw.prepare(columnsBlob + fromFor(true)).all(...bind) as EmbeddingRow[]
      } catch {
        // The column vanished under a cached handle: degrade to the JSON column AND
        // the JSON-only predicate instead of failing the query, and remember the
        // answer for this handle.
        blobColumnByHandle.set(raw, false)
        blobColumn = false
        rows = raw.prepare(columnsJson + fromFor(false)).all(...bind) as EmbeddingRow[]
      }
    } else {
      rows = raw.prepare(columnsJson + fromFor(false)).all(...bind) as EmbeddingRow[]
    }
    return { rows, poolRows: countPool(blobColumn), langOnlyRows: countLangOnly(blobColumn) }
  }

  // Same scoring math as before, on float32 buffers: the blob path becomes a
  // zero-copy view, and the legacy path fills a reused scratch buffer.
  const queryF32 = new Float32Array(dimension)
  for (let i = 0; i < dimension; i++) queryF32[i] = queryVector[i]
  const scratch = new Float32Array(dimension)
  const scoreRows = (rows: EmbeddingRow[]): Array<{ entityId: string; similarity: number }> => {
    const scored: Array<{ entityId: string; similarity: number }> = []
    for (const row of rows) {
      const vec = readRowVector(row.blob ?? null, row.vector, dimension, scratch)
      if (!vec) continue // tfidf/sparse/malformed or dimension mismatch
      const similarity = cosineFloat32(queryF32, vec, dimension)
      if (Number.isFinite(similarity)) scored.push({ entityId: row.entityId, similarity })
    }
    return scored
  }

  // NO WIDTH-BASED SPACE INFERENCE. This used to read
  // `const isLocalVectors = dimension < 200` and pick `LOCAL_VECTOR_FLOOR` for
  // anything narrower — inferring WHICH SPACE a vector belongs to from its
  // WIDTH. Width does not identify a space (a 50-dim API model would be
  // misclassified as local, and a local vector stored at another width would be
  // scored at the dense floor), and once the local space is removed there is no
  // narrow space left to special-case. Every comparison is now a configured- or
  // legacy-provider space identified by its LABEL, scored at DENSE_MODEL_FLOOR.
  const threshold = options.similarityThreshold ?? DENSE_MODEL_FLOOR

  // ── THE CODE POOL, THEN THE FULL POOL (the non-code fallback) ──────────────
  // The code pool is the default because the corpus is 72.7% NOT CODE and a
  // sample of that corpus ranks JSON keys and markdown headings above the file
  // that implements the behaviour. But the code pool STRUCTURALLY cannot return
  // a `.sql`/`.yaml`/`.json`/markdown answer, so it is not a complete answer to
  // "where is the database schema defined" — the question whose right answer is a
  // DDL file.
  //
  // So the code pool is tried FIRST, and only when it produces nothing above the
  // similarity floor does the scan retry over the FULL pool. The fallback is
  // DECLARED on the answer (`scan.pool = "all"`, `scan.fallbackFromCodePool`), not
  // silent: a reader must be able to tell "this ranking is over code" from "this
  // ranking is over the whole corpus because the code pool had nothing".
  //
  // When the caller pinned the full pool (`BB_ASK_SCAN_CODE_ONLY=0`) there is no
  // fallback to perform and none is declared — that override already IS the full
  // pool, and claiming a fallback would invent a decision that was never made.
  const codePool = runScan(codeOnlyRequested)
  let activePoolRows = codePool.poolRows
  let scannedRows = codePool.rows.length
  let scored = scoreRows(codePool.rows)
  let pool: "code" | "all" = codeOnlyRequested ? "code" : "all"
  let fellBackFromCodePool = false
  // ASK-014: what the KIND filter removed, measured (language-only pool minus the
  // pool that survived both filters). Undefined — absent — when no kind filter ran,
  // so a reader is never handed a 0 that reads as "the filter did nothing".
  let kindFilterRemoved: number | undefined =
    codeOnlyRequested && codePool.langOnlyRows >= codePool.poolRows
      ? codePool.langOnlyRows - codePool.poolRows
      : undefined

  if (codeOnlyRequested && !scored.some((s) => s.similarity >= threshold)) {
    // The code pool produced no candidate that clears the floor. Retry over the
    // full pool — the pre-ASK-016 candidate set — and declare that this happened.
    const fullPool = runScan(false)
    if (fullPool.rows.length > 0) {
      pool = "all"
      fellBackFromCodePool = true
      activePoolRows = fullPool.poolRows
      scannedRows = fullPool.rows.length
      scored = scoreRows(fullPool.rows)
      // The ranking is now over the FULL pool, so the kind filter does not
      // describe it. Declaring a removal count here would attribute a filter
      // effect to an answer the filter did not produce.
      kindFilterRemoved = undefined
    }
  }

  if (scannedRows === 0) {
    return await keywordFallback(projectId, query, options, maxResults, "no-matching-model-embeddings", {
      comparison,
      scan: emptyScan(),
      ...(embeddingBound ? { embeddingBound } : {}),
      ...fallbackExtras,
    })
  }

  const aboveThreshold = scored.filter((s) => s.similarity >= threshold)
  const ranked = aboveThreshold.sort((a, b) => b.similarity - a.similarity).slice(0, Math.min(maxResults * 10, 500))
  const scan: SemanticScan = {
    cap: VECTOR_SCAN_CAP,
    scannedRows,
    filteredRows: scored.length,
    rankedCandidates: aboveThreshold.length,
    capped: scannedRows >= VECTOR_SCAN_CAP,
    // ASK-017: the prose that explains a cap must be derived from what RAN.
    order: scanOrder,
    pool,
    poolRows: activePoolRows,
    ...(fellBackFromCodePool ? { fallbackFromCodePool: true } : {}),
    ...(typeof kindFilterRemoved === "number" ? { kindFilterRemoved } : {}),
  }

  if (ranked.length === 0) {
    return await keywordFallback(projectId, query, options, maxResults, "no-vector-above-threshold", {
      comparison,
      scan,
      ...(embeddingBound ? { embeddingBound } : {}),
      ...fallbackExtras,
    })
  }

  const results = await resolveEntities(projectId, ranked, options, maxResults)
  if (results.length === 0) {
    return await keywordFallback(projectId, query, options, maxResults, "no-resolvable-entities", {
      comparison,
      scan,
      ...(embeddingBound ? { embeddingBound } : {}),
      ...fallbackExtras,
    })
  }

  // ── is this ranking discriminative, or noise with a decimal point? ───────
  const rankedScores = ranked.map((r) => r.similarity)
  const topScore = rankedScores[0]
  const competitors = rankedScores.filter((s) => s >= topScore - NON_DISCRIMINATIVE_MARGIN).length - 1
  // Is coverage stuck because the PROVIDER is rate-limited? The owner's key is, and the
  // difference matters to the reader: "run the backfill" is useless advice against a daily
  // quota, and a non-discriminative ranking caused by coverage is not a scoring defect.
  const lastEmbeddingError = SemanticEngine.lastEmbeddingError()
  const providerLimited = typeof lastEmbeddingError === "string" && /rate.?limit|429|quota/i.test(lastEmbeddingError)

  return {
    results,
    provenance: makeProvenance({
      evidenceClass: "semantic_candidate",
      engine: "semantic-search@intelligence",
      engineVersion: "m10.03",
      projectId,
      source: "brain_semantic_embedding",
      limitations: ["Semantic similarity is candidate discovery and does not prove behavior, ownership, or architecture."],
      truncated: scan.capped,
      unknowns: [
        ...(competitors > 0
          ? [
              `The ranking is not discriminative: ${competitors} other candidate(s) scored within ${NON_DISCRIMINATIVE_MARGIN} of the best (top score ${topScore.toFixed(4)}), so the scores separate these results by vocabulary rather than by anything about the question. This is reported instead of a confidence number because a number there would be false precision. Coverage is ${(comparison.comparableCoverage * 100).toFixed(1)}% in this comparison space — discrimination improves as coverage does, and the configured-model backfill is what raises it.${providerLimited ? " The backfill is currently PROVIDER-LIMITED: the last embedding attempt was rate-limited, so coverage cannot rise until the provider has quota again. This is a supply problem, not a ranking problem — no change to the scoring would make these vectors more separable." : ""}`,
            ]
          : []),
        // A TIMED-OUT QUERY NEVER REACHES THIS LINE. The timeout arm above returns
        // `keywordFallback()` directly, because there is no local space left to rank
        // in; this branch used to say "the question was embedded with the local
        // word-vector model (local-word-vectors-v3)", which named a space the product
        // can no longer fill. `embeddingBound` is therefore undefined on every vector
        // answer, and a non-timed-out bound is nothing to declare.
        ...([] as string[]),
        ...(embeddingBound?.timedOut
          ? [`IMPOSSIBLE: a timed-out embedding cannot reach a vector answer — the local word-vector fallback space was removed, so a timeout routes to the keyword fallback. Reaching this line means the routing above was bypassed.`]
          : []),
        ...(pendingBackfillNote ? [pendingBackfillNote] : []),
      ],
    }),
    metadata: {
      queryModel,
      indexModel: queryModel,
      method: "vector",
      dimension,
      scannedRows: scan.scannedRows,
      filteredRows: scan.filteredRows,
      discriminative: competitors === 0,
      nonDiscriminativeCompetitors: competitors,
      indexSymbolCount: comparison.librarySymbols,
      embeddedSymbolCount: comparison.comparableEmbeddings,
      embeddingCoverage: comparison.comparableCoverage,
    },
    comparison,
    scan,
    ...(embeddingBound ? { embeddingBound } : {}),
  }
}

function emptyScan(): SemanticScan {
  return { cap: VECTOR_SCAN_CAP, scannedRows: 0, filteredRows: 0, rankedCandidates: 0, capped: false }
}

/** The index cannot be read at all. A read must not create a database to answer a
 *  question about one, so this is answered from nothing and says so. */
function unreadableResult(projectId: ProjectID, error: string): SemanticSearchResultsWithFacts {
  const comparison: SemanticComparison = {
    queryModel: "none",
    dimension: 0,
    // The index could not be opened: no space, no model, no comparison.
    measured: false,
    comparableSymbols: 0,
    comparableEmbeddings: 0,
    comparableCoverage: 0,
    librarySymbols: 0,
    libraryEmbeddings: 0,
    libraryCoverage: 0,
  }
  return {
    results: [],
    provenance: makeProvenance({
      evidenceClass: "unknown",
      engine: "semantic-search@intelligence",
      engineVersion: "m10.03",
      projectId,
      source: "index-not-readable",
      limitations: ["The index could not be opened read-only, so nothing could be compared."],
      unknowns: [`Index read failed: ${error}`],
    }),
    metadata: {
      queryModel: "none",
      indexModel: "none",
      method: "keyword-fallback",
      dimension: 0,
      scannedRows: 0,
      filteredRows: 0,
      fallbackReason: "index-not-readable",
      indexSymbolCount: 0,
      embeddedSymbolCount: 0,
      embeddingCoverage: 0,
    },
    comparison,
    scan: emptyScan(),
  }
}

async function resolveEntities(
  projectId: ProjectID,
  ranked: Array<{ entityId: string; similarity: number }>,
  options: SemanticSearchOptions,
  maxResults: number,
): Promise<SemanticResult[]> {
  const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true })
  const ids = ranked.map((r) => r.entityId)
  if (ids.length === 0) return []

  const placeholders = ids.map(() => "?").join(",")
  const symbols = raw.prepare(
    "SELECT s.id, s.name, s.symbol_type AS symbolType, " +
      "COALESCE(s.line_start, 0) AS line, COALESCE(s.line_end, 0) AS lineEnd, " +
      "f.id AS fileId, f.relative_path AS relativePath, f.path AS filePath, COALESCE(f.language, 'unknown') AS language " +
      "FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id " +
      "WHERE s.project_id = ? AND s.id IN (" + placeholders + ")",
  ).all(projectId, ...ids) as SymbolRow[]

  const symbolMap = new Map(symbols.map((s) => [s.id, s]))
  // Freshness truthfulness: a source whose file changed on disk since indexing is
  // flagged stale; a source whose file is gone is flagged missing. They are two
  // different facts and the answer renders them differently.
  const freshness = checkResultsFreshness(raw, symbols.map((s) => ({ fileId: s.fileId })))
  const results: SemanticResult[] = []

  for (const entry of ranked) {
    if (results.length >= maxResults) break
    const symbol = symbolMap.get(entry.entityId)
    if (!symbol) continue
    if (AnalysisExclusions.isAnalysisExcluded(symbol.relativePath)) continue
    if (options.filePath && !symbol.relativePath.includes(options.filePath) && !symbol.filePath.includes(options.filePath)) continue
    if (options.languages?.length && !options.languages.includes(symbol.language)) continue
    if (options.symbolKind && symbol.symbolType !== options.symbolKind) continue

    const snippet = (await readSymbolSnippet(symbol.filePath, symbol.line, symbol.lineEnd, 30)) || symbol.name
    const status = freshness.get(symbol.fileId)
    results.push({
      entityId: entry.entityId,
      symbolName: symbol.name,
      symbolType: symbol.symbolType,
      file: symbol.relativePath,
      line: symbol.line,
      snippet,
      similarity: entry.similarity,
      language: symbol.language,
      stale: status === "stale" || status === "missing" || undefined,
      missing: status === "missing" || undefined,
      fileId: symbol.fileId,
    })
  }
  return results
}

/** Lexical fallback: content search, with `similarity: null` (not 0 — a zero is a
 *  number and every consumer treated it as one). Carries the comparison/scan facts
 *  that were measured before the fallback, so a reader can see what was compared
 *  even when the lexical path answered. */
async function keywordFallback(
  projectId: ProjectID,
  query: string,
  options: SemanticSearchOptions,
  maxResults: number,
  reason: string,
  facts: SemanticSearchFacts,
): Promise<SemanticSearchResultsWithFacts> {
  const { searchContent } = await import("./content-search")
  let content: any[] = []
  // The match-set size the lexical engine MEASURED. It rides on the returned
  // array as a property (`SearchResults.totalMatches`), which is exactly why a
  // `.map()` over the rows silently dropped it — the array a caller maps is the
  // page, and the total never reaches the answer. Captured before the map, below.
  let lexicalTotal: number | undefined
  let lexicalCapped = false
  let lexicalMatchMode: "phrase" | "terms" | undefined
  let lexicalBodyCoverage: { withBody: number; symbols: number; ratio: number } | undefined
  try {
    content = await searchContent(projectId, query, {
      maxResults,
      languages: options.languages,
      symbolKind: options.symbolKind,
    })
    const meta = content as any
    if (typeof meta.totalMatches === "number" && Number.isFinite(meta.totalMatches)) lexicalTotal = meta.totalMatches
    lexicalCapped = meta.truncated === true
    if (meta.matchMode === "phrase" || meta.matchMode === "terms") lexicalMatchMode = meta.matchMode
    if (meta.bodyCoverage && typeof meta.bodyCoverage === "object") lexicalBodyCoverage = meta.bodyCoverage
  } catch {
    content = []
    // A throw is NOT "0 matches": the count is left absent so the answer declares
    // unknown instead of publishing an absence the engine never measured.
    lexicalTotal = undefined
  }
  const results: SemanticResult[] = content.map((row: any) => ({
    entityId: row.fileId,
    symbolName: row.symbolName || row.context,
    symbolType: row.symbolType || "symbol",
    file: row.file,
    line: row.line,
    snippet: row.snippet,
    similarity: null,
    language: row.language,
    stale: row.stale === true || undefined,
    ...(row.missing === true ? { missing: true } : {}),
    fileId: row.fileId,
  }))
  return {
    results,
    provenance: makeProvenance({
      evidenceClass: "semantic_candidate",
      engine: "semantic-search@intelligence",
      engineVersion: "m10.03",
      projectId,
      source: "content-search-fallback",
      limitations: ["Keyword fallback is not vector-ranked and similarity is not meaningful; results are candidate discovery, not behavioral proof."],
      truncated: facts.scan.capped,
      unknowns: [reason, ...(facts.extraUnknowns ?? [])],
    }),
    metadata: {
      // A keyword answer still carries the vector space that was COMPARED before
      // the lexical route answered (the coverage number beside it describes that
      // space). Hardcoding "none" here hid the model from every keyword-fallback
      // line — measured on bettercap: `queryModel=none` on a line whose
      // `embeddingCoverage=0% (1/55785 … in this model space)` named no model.
      queryModel: facts.comparison.queryModel,
      indexModel: facts.comparison.queryModel,
      method: "keyword-fallback",
      dimension: facts.comparison.dimension,
      scannedRows: facts.scan.scannedRows,
      filteredRows: facts.scan.filteredRows,
      fallbackReason: reason,
      // The terms route reports which query words produced these rows; a match on
      // ONE common word is a coincidence with any query sharing that word, and an
      // answer that lists code blocks without saying so reads as a finding.
      ...((content as any).termMatch ? { termMatch: (content as any).termMatch } : {}),
      indexSymbolCount: facts.comparison.librarySymbols,
      embeddedSymbolCount: facts.comparison.libraryEmbeddings,
      embeddingCoverage: facts.comparison.libraryCoverage,
    },
    comparison: facts.comparison,
    scan: facts.scan,
    ...(facts.embeddingBound ? { embeddingBound: facts.embeddingBound } : {}),
    // Absent (not zero) when the lexical engine did not report a count: a
    // fallback that threw has an UNKNOWN match set, and `0` would be a claim.
    ...(lexicalTotal === undefined
      ? {}
      : {
          lexicalMatchSet: {
            totalMatches: lexicalTotal,
            capped: lexicalCapped,
            ...(lexicalMatchMode ? { matchMode: lexicalMatchMode } : {}),
            ...(lexicalBodyCoverage ? { bodyCoverage: lexicalBodyCoverage } : {}),
          },
        }),
  }
}
