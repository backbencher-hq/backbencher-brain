// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the index-health report engine: it measures an index's
// counts, schema, runtime, embeddings, freshness (sampled or complete), optional
// per-path state, optional completeness walk, optional integrity battery and
// optional analysis history, and renders the text report bb_health returns.
// WHICH TOOL IT SERVES — bb_health (mutability read, requiresIndex false,
//  behaviours: status, refresh).
// WHY IT IS SHAPED THIS WAY — the report is the answer to "may I trust this
// index", so every number must be measured rather than inferred, every optional
// cost must be opt-in, and sampled counts must declare that they are a lower
// bound. The expensive per-symbol aggregates (per-language symbol counts,
// searchable-by-language, embedded/unembedded kinds, embedding chain) feed
// verbose output only and therefore run only for verbose=true; a default call
// stays bounded by the file count, not the symbol count.
// WHERE ITS EVIDENCE LIVES — docs/tools/bb_health.md, docs/BB_HEALTH.md,
//  validation/tools/bb_health/**, gates: script/verify-health.ts,
//  script/m13/verify-health-*.ts, script/m15/verify-health-deep.ts,
//  script/m40/verify-a6-health-refresh.ts, script/m51/verify-a2-health-split.ts,
//  script/m64/verify-*.ts (bb_health battery).
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/mcp/tools/bb_health/{descriptor,
//  handler}.ts, script/tool-docs/curation/bb_health.ts, docs/tools/bb_health.md
//  (generated), docs/BB_HEALTH.md, and the gate scripts above.
// CONTRACTS IT MUST NOT BREAK — declared bounds, declared absence, freshness
//  reasons, the read/write boundary (`refresh`/`force` are the only mutations),
//  the sampled-vs-complete declaration, and the no-regex policy.
// ─────────────────────────────────────────────────────────────────────────────
import { relative as relativePath, resolve, isAbsolute, sep } from "node:path"
import { statSync } from "node:fs"
import { BrainDatabase } from "../../brain/database"
import { resolveRowsFreshnessDetailed, selectSampleFiles, type RowFreshnessReason } from "../../brain/freshness"
import { runIndexHealthCheck, deriveHealthStatus, type IndexHealthReport, type IndexHealthStatus } from "../../brain/brain-index-health"
import { indexProjectParallel, wipeProjectData } from "../../ast/parallel-indexer"
import { getAnalysisHistory } from "../analysis/run-history"
import { Config } from "../../config/config"
import { describeEmbeddingConfig } from "../../setup/setup-show"
import { buildEmbeddingDiagnosis, renderChainSummary, embeddingChainVerdict, type EmbeddingDiagnosis } from "../../brain/semantic/embedding-diagnosis"
import { planEmbeddingSpaces, type EmbeddingSpacePlan } from "../../brain/semantic/embedding-spaces"

export interface HealthWarning { code: string; message: string; severity: "warning" | "error" }
export interface UnifiedHealthOptions {
  refresh?: boolean
  force?: boolean
  wait?: boolean
  freshness?: "sampled" | "complete"
  sampleSize?: number
  integrity?: boolean
  includeAnalysisRuns?: boolean
  /**
   * .C: walk the project and report files the indexer would index but the
   * index does not contain. Opt-in because it costs one stat per eligible file —
   * the discovery phase of an index run — which a default health call must not
   * acquire silently.
   */
  checkUnindexed?: boolean
  // .D: report the state of specific files rather than the project. At most
  // 50, validated at the boundary. Absent means no scoped question was asked, and
  // the project-wide report is returned exactly as before.
  paths?: string[]
  /** Advertised in the registry: verbose=true adds a per-language breakdown and stale/missing file names. */
  verbose?: boolean
  logger?: { log: (...args: any[]) => void; write: (s: string) => void }
}
export interface UnifiedHealthReport {
  projectId: string
  projectPath: string
  timestamp: number
  /**
   * SYS-014: WHEN this measurement was taken, and how far the index it measured
   * had already drifted from the tree when it was taken.
   *
   * The measurement is a point in time; the corpus is not. SampleApp is a LIVE
   * project under active development by another session — 15 modified files and
   * three commits were observed inside 16 minutes mid-campaign, and its index
   * re-refreshes as files change (`brain_symbol` 262,907 → 262,997;
   * `brain_relationship` 980,883 → 980,903 within one round). A count printed
   * without the moment it was taken is not reproducible, and a before/after pair
   * spanning a reindex is invalid — which is exactly how a delta becomes a false
   * finding.
   *
   * So the moment is published as DATA, and so is the honest gap between the
   * index that was measured and the tree it describes. `indexAgeMs` cannot be
   * recovered later from the report, which is why it is computed here rather
   * than left to a reader to derive from two fields on different lines.
   */
  measurement: {
    /** Epoch ms when this report was computed (the `timestamp` above, named). */
    takenAt: number
    /** The index's own last full/incremental write, if recorded — never inferred. */
    indexWrittenAt: number | null
    /**
     * `takenAt - indexWrittenAt`: how old the measured index already was when it
     * was measured, in ms. `null` when the store records no index time, because
     * "unknown" is not "zero".
     */
    indexAgeMs: number | null
    /**
     * Why the age matters, in one sentence a JSON consumer can carry onward.
     * Present only when there IS an age to declare.
     */
    driftCaveat: string | null
  }
  counts: {
    files: number
    symbols: number
    relationships: number
    imports: number
    /**
     * W23: HARD syntax errors only — `brain_file.has_syntax_errors=1`.
     *
     * This field used to be the whole answer, and it read 113 on the live store
     * while `error_report IS NOT NULL` — the number of files the indexer
     * RECORDED a parse failure for — read 115. The 2-file difference is not
     * noise: both are `.sass` files carrying a real recorded parse warning that
     * `parallel-indexer.ts` deliberately does NOT flag, because a `.sass` file
     * run through the CSS grammar is an ANALYZER limitation, not a broken file.
     *
     * So one field was being read as the answer to two different questions
     * ("how many files broke the grammar?" and "how many parse failures were
     * recorded?") and the difference was invisible in every direction.
     * `declaredDialectMetrics` in the indexer was the counter built to name it,
     * and it was incremented and read by no one — and it is a module-level
     * accumulator with no per-run reset, so publishing IT would have printed a
     * process-lifetime total, not this project's census.
     *
     * The three counts below are computed from the durable store instead, so the
     * identity `syntaxErrors + declaredDialectParseWarnings + unexplainedParseFailures
     * === recordedParseFailures` holds on every read and each population is named.
     */
    syntaxErrors: number
    /** Every file the indexer RECORDED a parse failure for: `error_report IS NOT NULL`. The denominator the other two divide. */
    recordedParseFailures: number
    /** Of the recorded failures, the declared-dialect files (`.less`/`.sass` on the CSS grammar) whose warning is a grammar limitation — deliberately NOT counted as `syntaxErrors`. */
    declaredDialectParseWarnings: number
    /** Recorded failures suppressed from `syntaxErrors` for a reason OTHER than a declared dialect. Must be 0; non-zero is an indexer inconsistency and is reported as an ERROR warning, not silently folded in. */
    unexplainedParseFailures: number
    /**
     * HLTH-005: the full path list behind `syntaxErrors`, as data.
     *
     * The default text report names at most 8 of them (a 7,773-file store with
     * 121 syntax-error files produced a single 4,755-byte `warning:` line), so
     * the text line points HERE for the rest. Without this field that pointer
     * would name a place the list did not exist, which is worse than no pointer.
     *
     * Sorted by relative path. Always present (empty when there are none) so a
     * consumer never has to distinguish "no syntax errors" from "not measured".
     */
    syntaxErrorFiles: string[]
  }
  /**
   * `recordPresent` exists because every field below it can be null for
   * two different reasons — "recorded as null" and "never recorded". Only the
   * first is a measurement. `indexedFiles` is `number | null`, not `number`,
   * so a consumer cannot read a missing record as a count of zero.
   *
   * `isIncomplete` / `indexShortfall` / `totalFilesDiscovered` expose
   * the one signal that survives the process that wrote the index dying: the
   * walk found more files than the run wrote.
   */
  indexStatus: {
    lastFullIndex: number | null
    lastIncrementalIndex: number | null
    indexedFiles: number | null
    totalFilesDiscovered: number | null
    indexShortfall: number
    isIncomplete: boolean
    indexingVersion: string | null
    status: string | null
    /**
     * Status DERIVED from every completion cause, not the stored `status` field.
     * The stored field was decided only from `errorFiles`/`missingAfterRecovery`,
     * so a run that deliberately skipped a file still stored "complete" while the
     * counts said `indexedFiles < totalFiles` (bettercap: 1972/1973 +
     * status=complete). This is the value every surface must print.
     */
    derivedStatus: "complete" | "partial" | "incomplete" | "unrecorded"
    /** The stored status contradicts the counters (stored "complete", derived "incomplete"). */
    statusContradicted: boolean
    /**
     * W11: how many indexing errors the run recorded, and whether they are invisible
     * to `derivedStatus`.
     *
     * `derivedStatus` is a FILE-COUNT verdict — "did the walk's files get written?" —
     * so a run that wrote every file and failed to parse some of them still derives
     * `complete`. Measured on this project: the header printed
     * `indexedFiles=7218/7218 status=complete errors=64` and every reader (and every
     * test) sees the two halves of one line disagreeing with no statement of which
     * one is about what. 64 files were unparseable; the index is complete and also
     * 64 files are missing from it in substance.
     *
     * `completeWithErrors` is the machine-readable form: true exactly when the run
     * derived `complete` while also recording errors, which is a state a consumer
     * must not read as "nothing went wrong". `errorsIgnoreCompleteness` states the
     * rule rather than leaving it inferred.
     */
    errorsIgnoreCompleteness: {
      /** The run's derived verdict is `complete` AND it recorded errors. */
      completeWithErrors: boolean
      /** The recorded indexing-error count. */
      errorCount: number
      /** Why the two are not in conflict: completeness counts files, not parse success. */
      rule: string
    }

    /** Last-run counters that explain a shortfall: deliberate skips vs parse/write errors. */
    runSkippedFiles: number | null
    /** Files already indexed whose mtime+size did not change. NOT skipped, but also not
     *  parsed this run — they explain a shortfall exactly as a deliberate skip does. */
    runUnchangedFiles: number | null
    runErrorFiles: number | null
    /** Shortfall NOT explained by a deliberate skip — the population a rebuild can fix. */
    unexplainedShortfall: number
    /** Why the index is incomplete: no shortfall / deliberate skip / write failure / mixed / unrecorded. */
    shortfallCause: "none" | "deliberate-skip" | "write-failure" | "mixed" | "unrecorded"
    errors: unknown[]
    recordPresent: boolean
  }
  /** versioned performance stats from the durable index status. */
  performanceStats: { schemaVersion: number | null; runs: any[]; latestRun: any | null }
  /**
   * `mode` is what was actually checked, not what was requested —
   * `requestedMode` keeps the distinction. `isComplete` is the boolean a
   * consumer should branch on before reading `stale` as a project total.
   */
  freshness: {
    mode: "sampled" | "complete"
    requestedMode: "sampled" | "complete"
    checked: number
    total: number
    fresh: number
    stale: number
    missing: number
    staleFiles: string[]
    missingFiles: string[]
    /** Rows with no index record; counted as neither fresh nor stale. */
    unresolved: number
    isComplete: boolean
    /**
     * HLTH-004: the sampling error a sampled `stale` count carries, as data.
     *
     * `stale`/`missing` are counts over `checked` files, and the report used to
     * publish a single extrapolated project total beside them. A point estimate
     * from 200 files of 36,985 is not a measurement of the project, so the rate
     * and its interval are published explicitly. `null` when the check was
     * complete — a census has no sampling error, and an interval of exactly
     * [p, p] would be a fake one.
     *
     * Wilson score interval, 95%. Present whenever `isComplete` is false.
     */
    sampleInterval: {
      staleRate: number
      staleLow: number
      staleHigh: number
      /** z multiplier used (1.96 = 95%). */
      z: number
      /** plain-English bound for a reader who does not read intervals. */
      method: "wilson-95"
    } | null
    /**
     * .R: WHY each file was classified as it was, counted. The resolver
     * always computed this; the provider discarded it, so "215 stale" published
     * as one undifferentiated number for three conditions that need three
     * different fixes.
     *
     * Every key is always present (0 rather than absent) so a consumer never
     * has to tell "zero" from "not measured".
     *
     * The two fresh-verdict kinds are separated in the formatter because they
     * are DIFFERENT CLAIMS: `hash-match` compared the content, while
     * `metadata-fast-path` accepted an mtime+size match and never opened the
     * file. A file can be reported fresh by the second and still have been
     * edited, if the edit preserved both its size and its mtime.
     */
    reasons: {
      byKind: Record<RowFreshnessReason, number>
      /** Content was read and hashed to reach this verdict. */
      freshVerifiedByContent: number
      /** Accepted from mtime+size; the file was NOT read. */
      freshVerifiedByMetadata: number
      /** This tally covers the sample when `mode` is "sampled". */
      isSample: boolean
    }
  }
  embeddings: {
    total: number
    /**
     * SEM-2: rows present in `brain_semantic_embedding` that NO read path can use — the
     * retired `tfidf-v1` sparse entries stored with `embedding_blob IS NULL`. Counted and
     * reported beside `total` so the table size and the usable population can never be
     * mistaken for one another.
     */
    unreadableRows: number
    embeddedEntities: number
    symbolCoveragePercent: number
    /**
     * Library-wide coverage: distinct embedded entities / indexed symbols. This
     * is what the one-line `embeddings:` summary has always meant, and it is NOT
     * the configured model's coverage — on a mixed-model index the two differ by
     * an order of magnitude (bettercap: 42.9% library-wide, 0.0% configured).
     * Both are exposed so no reader has to conflate them.
     */
    library: { embedded: number; symbols: number; percent: number }
    /**
     * The configured model's space (effective embedding config), when a remote
     * provider is configured. `pendingBackfill` is the durable state: the index
     * holds fewer vectors of this model than the coverage floor requires, so a
     * backfill run is pending and the read path declares its fallback.
     */
    configured: { model: string; embedded: number; symbols: number; percent: number; pendingBackfill: boolean; fallbackSpace: string | null } | null
    /** Every stored space, most populated first; `[]` when the index has no vectors. */
    spaces: Array<{ model: string; dimension: number; entities: number }>
    models: Array<{ model: string; count: number; dimensions: number[] }>
    /** Entity kinds that have embeddings. Verbose output only; `[]` on a default call. */
    embeddedByEntityType: Array<{ entityType: string; count: number }>
    /** Symbol kinds with zero embeddings — unattempted, not partial. Verbose output only; `[]` on a default call. */
    unembeddedKinds: Array<{ kind: string; count: number }>
    /**
     * Per-language searchability — the join of the per-language census and the
     * embedding census, which answers "will bb_ask find anything about this
     * language?". A language at 0% is unreachable by semantic search however
     * healthy the project total looks. Verbose output only; `[]` on a default
     * call, because the join costs one EXISTS probe per indexed symbol.
     */
    byLanguage: Array<{ language: string; symbols: number; embedded: number; searchablePercent: number }>
    /**
     * The LAST index run's embedding-pass counters, read durably from
     * `brain_project_meta.last_embed_outcome`. `null` when the project has no
     * recorded run (a DB written before this key existed). The queue-cap
     * `dropped` count only existed in the CLI's memory before this.
     */
    lastRun: { queued: number; embedded: number; failed: number; skipped: number; dropped: number; invalid: number; rejected?: number; at: number | null } | null
  }
  schema: { version: number | null; migration: string | null; tables: number }
  runtime: { runtime: "bun" | "node"; version: string; database: string }
  /**
   * what THIS call cost, measured from function entry. The `perf:` line
   * in the output reports the last INDEX RUN's phases, which is a different
   * measurement of a different thing and was the only cost on the surface.
   *
   * The named phases are measured, not apportioned, and deliberately do NOT sum
   * to `totalMs`: the database open and the option handling sit between them and
   * belong to no bucket. `totalMs` is the number to act on; the phases are for
   * explaining it.
   */
  timing: { totalMs: number; aggregatesMs: number; freshnessMs: number; integrityMs: number; refreshMs: number; pathsMs: number; unindexedMs: number }
  integrity: IndexHealthReport | null
  /**
   * HLTH-001: the THREE-STATE health answer, always present.
   *
   * The report used to carry no health word at all; the TOOL RESULT carried a
   * `healthy` boolean, and it was `true` whenever the optional integrity battery
   * had not run — i.e. on every default call. One store therefore answered
   * `healthy:true` by default and `healthy:false` with `integrity:true`, and the
   * reassuring answer was the cheap one.
   *
   * The word lives on the REPORT so the text form and the tool result cannot
   * disagree, and so the JSON payload carries it even when nothing else does:
   *
   *   "healthy"      a verdict was computed and it is healthy/degraded.
   *   "unhealthy"    a verdict was computed and it is broken/empty — OR the
   *                  cheap path itself measured an error-severity finding.
   *   "undetermined" no verdict exists: the integrity battery did not run, so
   *                  nothing validated the store. NOT a pass. The report says
   *                  this out loud and names the cost of resolving it.
   *
   * Derived by `deriveHealthStatus` in brain-index-health.ts, the same ONE
   * predicate the handler projects onto its boolean channel.
   */
  healthStatus: IndexHealthStatus
  /**
   * HLTH-001: WHY `healthStatus` is `undetermined`, or null when it is not.
   * A caller that reads `undetermined` should not have to infer the remedy.
   */
  healthUndeterminedBecause: string | null
  // .D: present only when paths was asked for. It states IN THE PAYLOAD that
  // the rest of the report is project-wide, so a scoped answer can never be read
  // as though every number in the object were scoped.
  scope: { kind: "paths"; requested: string[]; refused: Array<{ requested: string; reason: string }>; note: string } | null
  // .D: one row per requested path, in FIVE states. `not-indexed` and
  // `absent` are the two a boolean would destroy, and both are things an agent
  // needs to know before acting.
  pathChecks: Array<{
    requested: string
    path: string
    status: "fresh" | "stale" | "gone" | "not-indexed" | "absent"
    reason: string | null
    language: string | null
    symbols: number
    verifiedBy: string | null
  }> | null
  /**
   * .C: the OTHER direction of the index/disk difference. `freshness.missing`
   * is in the index and gone from disk; this is on disk and absent from the
   * index. Null means NOT CHECKED, which is a different statement from an empty
   * result — a caller must not read null as "everything is indexed".
   */
  unindexed: {
    eligibleOnDisk: number
    indexed: number
    unindexedCount: number
    unindexedFiles: string[]
    walkMs: number
    /** Names the exact population, so the number cannot be over-read. */
    population: string
  } | null
  /** `runs` is a COUNT(*), not the length of a 100-row page. */
  analysisRuns: { runs: number; findings: number; byState: Record<string, number>; runTotalKnown: boolean } | null
  refresh: { requested: boolean; force: boolean; wait: boolean; completed: boolean; durationMs: number | null; processedFiles: number | null; derived: string | null }
  /**
   * Cross-language evidence availability. NULL only on a report built before the
   * field existed; `status` distinguishes "computed and this is what it found"
   * (ok) from "could not compute" (failed / skipped / unrecorded). A reader must
   * never treat `flaggedEdges: 0` as "none exist" unless `status === "ok"`.
   */
  crossLanguage: { status: "ok" | "failed" | "skipped" | "unrecorded"; flaggedEdges: number; reason: string | null; at: number | null } | null
  /** Verbose only: effective embedding config + per-field source, per the single documented precedence. */
  effectiveConfig: { baseURL: string; model: string; configured: boolean; sources: { baseURL: string; model: string; apiKey: string } } | null
  /**
   * Verbose only: the provider chain and its problems — the same object
   * `bb doctor` and `bb setup show` print, so all three surfaces answer "which
   * provider am I on and is it working" identically. Structured (not
   * pre-rendered) so a JSON consumer reads it without parsing prose; `null`
   * when unavailable or when verbose was not requested.
   */
  embeddingChain: EmbeddingDiagnosis | null
  /**
   * Per-language file+symbol counts. Collected only for verbose=true: the
   * file-side census is cheap but the symbol-side count is one row per indexed
   * symbol, and a default call is bounded by the file count, not the symbol
   * count. `[]` on a default call (not collected, never "no languages").
   */
  languages: Array<{ language: string; files: number; symbols: number }>
  /** Mirrors the request; the formatter prints the verbose sections only when true. */
  verbose: boolean
  warnings: HealthWarning[]
}

function parseArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value
  if (typeof value !== "string") return []
  try { const parsed = JSON.parse(value); return Array.isArray(parsed) ? parsed : [] } catch { return [] }
}

/**
 * symbol kinds present in the index that have NO embedding at all.
 *
 * The "N% symbol coverage" figure is `embeddedEntities / symbols`, which reads
 * as "this share of my code is semantically searchable". What it actually
 * measures is the share of the corpus made of the kinds the embedder supports.
 * The gap between those two readings is invisible unless the tool says which
 * kinds were skipped — a kind with zero embeddings is not a partially-covered
 * kind, it is an unattempted one, and `bb_ask` will never return it.
 *
 * Bounded: one grouped query over brain_symbol.symbol_type, so the result is as
 * long as the vocabulary of kinds (tens), never the corpus size.
 */
/*
 *  — the per-symbol EXISTS, and the comment that was wrong about it.
 *
 * These two queries (the embedded-kind census and the per-language
 * searchability join) both ask, per symbol, "does this entity have a vector?"
 * via `EXISTS (SELECT 1 FROM brain_semantic_embedding e WHERE e.project_id = ?
 * AND e.entity_id = s.id)`.
 *
 * The comment above this code used to assert: "The EXISTS probes
 * brain_embed_entity_idx, so this is one index lookup per symbol rather than a
 * scan." MEASURED ON A REAL INDEX, THAT IS FALSE.
 *
 * brain_semantic_embedding carries brain_embed_entity_idx on (entity_id) AND
 * brain_embed_health_idx on (project_id, embedding_model, entity_id,
 * vector_dimension). Adding `project_id = ?` to the EXISTS makes SQLite prefer
 * the covering health index and FILTER on entity_id, so the correlated subquery
 * walks every embedding of the project once per symbol. On this repo's real
 * index (6,507 files, 304,926 symbols, 60,388 embeddings):
 *
 *  plan: SEARCH e USING COVERING INDEX brain_embed_health_idx (project_id=?)
 *  cost: 10.2ms PER SYMBOL, measured over slices of 200/1,000/5,000
 *  -> ~2,770 SECONDS for one call at that size
 *
 * A single default bb_health call on that index therefore did not finish in 15
 * minutes. It never threw — the surrounding try/catch returns [] — so it did not
 * report a failure either. It simply hung, and no gate noticed,
 * because every fixture has a handful of symbols and a handful of embeddings,
 * where a 60,388-row scan is indistinguishable from an index lookup.
 *
 * THE FIX: drop the redundant `project_id = ?` from the EXISTS. Then SQLite
 * probes brain_embed_entity_idx (entity_id=?) and the same query over 3,000
 * symbols costs 53ms instead of 27,250ms — 513x — extrapolating to ~5 seconds
 * for the whole index.
 *
 * WHY DROPPING IT IS PROVABLY SAFE, not merely safe on the data seen: the
 * codebase mints ids as `${projectId}:${rest}` for BOTH brain_symbol.id and
 * brain_semantic_embedding.entity_id. Verified on the real index: 60,388 of
 * 60,388 entity_ids begin with the projectId, and 0 of 304,926 symbol ids do
 * not. An entity_id match can therefore only ever be an entity of the SAME
 * project — the predicate is redundant, not load-bearing.
 *
 * RESIDUAL RISK, and the remedy: this equivalence depends on that id
 * convention. If a future change mints ids without the projectId prefix, the
 * predicate must come back AND a composite (project_id, entity_id) index must be
 * added — the per-project index alone will not serve a per-entity probe. The
 * gate in script/m64/verify-embed-scan.ts fails if the predicate reappears.
 */
function kindsWithNoEmbeddings(raw: any, projectId: string): Array<{ kind: string; count: number }> {
  try {
    // HLTH-011: THIS FUNCTION ANSWERED A DIFFERENT QUESTION THAN ITS NAME, and
    // the difference was printed as a false claim.
    //
    // It used to be `WHERE NOT EXISTS (... e.entity_id = s.id) GROUP BY kind`,
    // which returns a kind whenever ANY ONE of its symbols lacks a vector. The
    // caller's contract — declared on the `unembeddedKinds` field and in the
    // rendered line — is "kinds with ZERO embeddings: unattempted, NOT partially
    // covered". So a kind that was 19 of 20 embedded was published as
    // "never attempted, not partially covered" — the exact inverse of the truth
    // for that kind. Measured on a fixture with `interface` at 19/20 and no kind
    // at 0/20:
    //
    //   report.unembeddedKinds = [{kind:"interface", count:1}]
    //   rendered: "unembedded kinds: interface=1 — these symbols are NOT
    //              semantically searchable (never attempted, not partially covered)"
    //   but coverage: interface 19/20 embedded, function 20/20, property 20/20
    //
    // A kind is now reported only when it has NO embedded symbol at all, which is
    // what the field says. Partial coverage is a DIFFERENT fact and is already
    // reported by the per-language searchability line and by the coverage
    // percentages; folding it into a line that promises "never attempted" is how
    // a reader concludes the embedder skipped a kind it actually handled.
    //
    // The kind is also grouped over its TOTAL so `count` is the number of
    // unembedded symbols in a kind that was never attempted — which equals the
    // kind's size by definition, and is what makes the count meaningful.
    const rows = raw.prepare(
      "SELECT s.symbol_type AS kind, COUNT(*) AS c FROM brain_symbol s " +
      // no `e.project_id` here — see the banner above. One parameter.
      "WHERE s.project_id = ? AND NOT EXISTS (SELECT 1 FROM brain_semantic_embedding e WHERE e.entity_id = s.id) " +
      // ...and no embedded symbol of this kind, so the kind is genuinely unattempted.
      "AND NOT EXISTS (SELECT 1 FROM brain_symbol s2 JOIN brain_semantic_embedding e2 ON e2.entity_id = s2.id " +
      "WHERE s2.project_id = s.project_id AND s2.symbol_type = s.symbol_type) " +
      "GROUP BY s.symbol_type ORDER BY c DESC",
    ).all(projectId) as any[]
    return rows.map((row) => ({ kind: String(row.kind), count: Number(row.c) }))
  } catch {
    return []
  }
}

/**
 * Derive index completeness from EVERY completion cause, not the stored `status`
 * field (P2-4). The stored field knows about parse errors and unrecovered files
 * only; the counters also know how many discovered files were deliberately
 * skipped (size tier / unchanged-file incremental skip). Pure, so the decision
 * can be tested with the measured bettercap numbers without a database.
 *
 * `status` must never be read as "complete" while `recordedIndexed < recordedTotal`:
 * that pairing is exactly the contradiction that shipped (`1972/1973` beside
 * `status=complete`). `shortfallCause` is what makes the printed remedy honest:
 * a deliberate skip cannot be fixed by `force`, an unexplained loss can.
 */
export interface IndexCompletenessInput {
  recordPresent: boolean
  storedStatus: string | null
  recordedTotal: number | null
  recordedIndexed: number | null
  runSkippedFiles: number | null
  /** Files already indexed whose mtime+size did not change: not skipped, but not parsed
   *  this run either, so they explain a shortfall exactly as a deliberate skip does. */
  runUnchangedFiles?: number | null
  runErrorFiles: number | null
}
export interface IndexCompleteness {
  derivedStatus: "complete" | "partial" | "incomplete" | "unrecorded"
  storedStatusContradicted: boolean
  shortfall: number
  /** Shortfall the last run's deliberate skips account for. */
  explainedBySkips: number
  /** Shortfall NOT explained by a deliberate skip — the population a rebuild can fix. */
  unexplainedShortfall: number
  shortfallCause: "none" | "deliberate-skip" | "write-failure" | "mixed" | "unrecorded"
}
export function deriveIndexCompleteness(input: IndexCompletenessInput): IndexCompleteness {
  if (!input.recordPresent) {
    return { derivedStatus: "unrecorded", storedStatusContradicted: false, shortfall: 0, explainedBySkips: 0, unexplainedShortfall: 0, shortfallCause: "unrecorded" }
  }
  const total = input.recordedTotal
  const indexed = input.recordedIndexed
  const shortfall = total !== null && indexed !== null && indexed < total ? total - indexed : 0
  // A shortfall is EXPLAINED by a file the run deliberately skipped AND by a file it left
  // alone because it was unchanged. 0.1.9 split `skippedFiles` from `unchangedFiles` so the
  // health message could tell them apart — and this capacity still counted only the skip
  // half, so every unchanged file became an "unexplained" shortfall and health derived
  // `incomplete` while the run had recorded `complete`: exactly the contradiction the owner
  // reported as "Index status still says incomplete vs recordedStatus=complete".
  const skipCapacity = Math.max(0, (input.runSkippedFiles ?? 0) + (input.runUnchangedFiles ?? 0))
  const explainedBySkips = shortfall > 0 ? Math.min(shortfall, skipCapacity) : 0
  const unexplainedShortfall = Math.max(0, shortfall - explainedBySkips)
  const shortfallCause: IndexCompleteness["shortfallCause"] =
    shortfall === 0
      ? "none"
      : unexplainedShortfall === 0
        ? "deliberate-skip"
        : explainedBySkips > 0
          ? "mixed"
          : "write-failure"
  // ONLY AN UNEXPLAINED SHORTFALL MAKES THE INDEX INCOMPLETE.
  //
  // This keyed on the RAW shortfall, so a run whose gap was fully explained still derived
  // `incomplete` — and because the run had recorded `complete` (nothing errored), health
  // printed the two side by side and read as the tool contradicting itself. That is the
  // owner's "Index status still says incomplete vs recordedStatus=complete": 1,972 parsed
  // of 1,973 discovered, the one file UNCHANGED. An unchanged file and a deliberately
  // skipped file are both files the index is correct NOT to contain this run, so neither
  // can make the index's completeness claim false.
  //
  // `shortfall` and `explainedBySkips` still report the raw numbers, so the fact is not
  // hidden — only the verdict changes.
  const derivedStatus: IndexCompleteness["derivedStatus"] =
    unexplainedShortfall > 0 ? "incomplete" : input.storedStatus === "partial" ? "partial" : "complete"
  const storedStatusContradicted =
    unexplainedShortfall > 0 && (input.storedStatus === "complete" || input.storedStatus === null)
  return { derivedStatus, storedStatusContradicted, shortfall, explainedBySkips, unexplainedShortfall, shortfallCause }
}

const refreshQueues = new Map<string, Promise<unknown>>()

/**
 * the outcome of a DETACHED refresh (`wait: false`), kept so the next
 * bb_health call can report it.
 *
 * Measured against a 20-file fixture:
 *
 *  bb_health({refresh:true, force:true, wait:false}) -> isError=false,
 *  "refresh: started (pending) force=true wait=false"
 *  ...the background job wipes the index, then the reindex throws...
 *  next call -> files=0 symbols=0, warnings: []
 *
 * `force` wipes before it indexes, so a detached force-refresh that fails does
 * not leave the index stale — it leaves it GONE. The old code attached
 * `.catch(() => undefined)` to the detached promise, so the error was collected
 * by nobody, and every later call read the empty index as a clean report. The
 * tool whose entire purpose is "is the index healthy?" answered "yes" about a
 * destroyed index.
 *
 * Why an in-process map and not the database: the job itself is in-process, so
 * an outcome this map cannot see is an outcome of a job that is not running.
 * The cross-process case (a process died between the wipe and the reindex) is
 * covered independently by the EMPTY_INDEX warning, which is a statement about
 * the data rather than about an event.
 *
 * A terminal record is surfaced once and then cleared: the event is reported,
 * and if the index is still broken the EMPTY_INDEX warning keeps saying so
 * without this map becoming a per-project nag that never clears.
 */
interface DetachedRefresh {
  startedAt: number
  force: boolean
  state: "running" | "completed" | "failed"
  error?: string
  durationMs?: number
  processedFiles?: number
  derived?: string
}
const detachedRefreshes = new Map<string, DetachedRefresh>()

function queueRefresh(
  projectId: string,
  projectPath: string,
  force: boolean,
  logger?: UnifiedHealthOptions["logger"],
): Promise<any> {
  const previous = refreshQueues.get(projectId) ?? Promise.resolve()
  const current = previous.catch(() => undefined).then(async () => {
    const database = await BrainDatabase.getRawInstance(projectId)
    if (force) wipeProjectData(database)
    // a non-force refresh must NOT be as expensive as a first index.
    // Incremental skips unchanged files (mtime/size). : the heavy
    // post-processing is NO LONGER force-only — incremental runs carry the
    // A2 bounded pass, so a user who asked to refresh never gets health
    // computed from never-rebuilt derived data. An unchanged repo stays a
    // near-no-op (derivedPass "skipped-unchanged"); a forced refresh still
    // wipes and does the full run.
    return indexProjectParallel(projectId as any, projectPath, {
      isIncremental: !force,
      ...(logger ? { logger } : {}),
    })
  })
  refreshQueues.set(projectId, current)
  void current.finally(() => {
    if (refreshQueues.get(projectId) === current) refreshQueues.delete(projectId)
  }).catch(() => undefined)
  return current
}



/**
 * The honest answer for a project with NO usable index.
 *
 * A read-only open refuses to invent an index, so "no index" arrives as an
 * error from the database layer. bb_health exists to REPORT that state (it is
 * `requiresIndex: false` precisely so an agent can ask before one exists), so
 * the report is built here without opening a database: every count is a
 * measured zero over an empty population, `recordPresent` is false, and the
 * EMPTY_INDEX warning is an error-severity finding — the same finding a healthy
 * open would produce for a zero-file index. Named paths are stat-ed and
 * reported as not-indexed/absent, because that question can be answered
 * without an index and pretending otherwise would be a worse answer.
 */
/**
 * HLTH-001: ONE place that answers "is this store healthy", for both the normal
 * report and the empty-index report.
 *
 * The two call sites must not be able to derive the word differently — that is
 * exactly how the tool result and the report start disagreeing, and how
 * `healthy:true` survived on a store whose own integrity verdict said `broken`.
 */
function deriveReportHealth(
  integrity: IndexHealthReport | null,
  warnings: HealthWarning[],
): Pick<UnifiedHealthReport, "healthStatus" | "healthUndeterminedBecause"> {
  const healthStatus = deriveHealthStatus({
    verdict: integrity?.verdict,
    severityError: warnings.some((w) => w.severity === "error"),
  })
  // The remedy, named on the same line as the absence. "undetermined" that a
  // reader has to decode is only marginally better than "true" that is wrong.
  const healthUndeterminedBecause = healthStatus === "undetermined"
    ? `the integrity battery did not run, so nothing validated this store's derived surfaces — this is an ABSENCE of a verdict, not a pass. integrity=true runs it (it content-hashes the corpus, which is why it is opt-in); every count above is still measured.`
    : null
  return { healthStatus, healthUndeterminedBecause }
}

function emptyIndexReport(
  projectId: string,
  projectPath: string,
  options: UnifiedHealthOptions,
  warnings: HealthWarning[],
  timing: UnifiedHealthReport["timing"],
  startedCall: number,
  refresh: UnifiedHealthReport["refresh"],
  error: unknown,
): UnifiedHealthReport {
  const reason = error instanceof Error ? error.message : String(error)
  warnings.push({
    code: "EMPTY_INDEX",
    message: `no usable index for ${projectPath}: ${reason}. This is an unindexed project, not a verified healthy one. Run bb_health with refresh=true, wait=true (or: bb index "${projectPath}") to build it.`,
    severity: "error",
  })
  let pathChecks: UnifiedHealthReport["pathChecks"] = null
  let scope: UnifiedHealthReport["scope"] = null
  if (options.paths && options.paths.length > 0) {
    const resolved: NonNullable<UnifiedHealthReport["pathChecks"]> = []
    const refused: Array<{ requested: string; reason: string }> = []
    for (const requested of options.paths) {
      const trimmed = String(requested).trim()
      const abs = resolve(projectPath, trimmed)
      const rel = relativePath(projectPath, abs)
      if (rel === "" || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
        refused.push({ requested: trimmed, reason: `path escapes project root: ${trimmed}` })
        continue
      }
      let onDisk = false
      try { onDisk = statSync(abs).isFile() } catch { onDisk = false }
      resolved.push({
        requested: trimmed,
        path: rel.split(sep).join("/"),
        status: onDisk ? "not-indexed" : "absent",
        reason: onDisk
          ? "on disk but the project has no index — run refresh=true (or bb index) to index it"
          : "not in the index and not on disk — this path does not exist",
        language: null,
        symbols: 0,
        verifiedBy: null,
      })
    }
    pathChecks = resolved
    scope = {
      kind: "paths",
      requested: options.paths.map((p) => String(p).trim()),
      refused,
      note: "no index exists, so no freshness can be verified. Every other line in this report is a zero over an empty index, not a project measurement.",
    }
    const notIndexed = resolved.filter((r) => r.status === "not-indexed").map((r) => r.path)
    if (notIndexed.length > 0) {
      warnings.push({ code: "PATHS_NOT_INDEXED", message: `${notIndexed.length} of the ${resolved.length} path(s) you named exist on disk but the project has no index: ${notIndexed.slice(0, 5).join(", ")}. Index the project (refresh=true) before asking for per-file freshness.`, severity: "warning" })
    }
    if (refused.length > 0) {
      warnings.push({ code: "PATHS_REFUSED", message: `${refused.length} path(s) were REFUSED and are NOT checked: ${refused.map((r) => `${r.requested} (${r.reason})`).join("; ")}. A refused path is not a clean one.`, severity: "error" })
    }
  }
  timing.totalMs = Date.now() - startedCall
  const zeroReasons = { "metadata-fast-path": 0, "hash-match": 0, "hash-differs": 0, "file-gone": 0, unreadable: 0, "no-row": 0 }
  const emptyTimestamp = Date.now()
  return {
    projectId, projectPath, timestamp: emptyTimestamp,    // SYS-014: an EMPTY index has no index write time to be older than, so the age
    // is UNKNOWN (null), not zero — there is no measurement here to date, and
    // `0` would claim the index was written at the instant of this call.
    measurement: { takenAt: emptyTimestamp, indexWrittenAt: null, indexAgeMs: null, driftCaveat: null },
    counts: { files: 0, symbols: 0, relationships: 0, imports: 0, syntaxErrors: 0, recordedParseFailures: 0, declaredDialectParseWarnings: 0, unexplainedParseFailures: 0, syntaxErrorFiles: [] },
    indexStatus: { lastFullIndex: null, lastIncrementalIndex: null, indexedFiles: null, totalFilesDiscovered: null, indexShortfall: 0, isIncomplete: false, indexingVersion: null, status: null, derivedStatus: "unrecorded", statusContradicted: false, runSkippedFiles: null, runUnchangedFiles: null, runErrorFiles: null, unexplainedShortfall: 0, shortfallCause: "unrecorded", errors: [], recordPresent: false, errorsIgnoreCompleteness: { completeWithErrors: false, errorCount: 0, rule: "derivedStatus counts FILES WRITTEN, not parse success — read the error count as the independent second signal." } },
    performanceStats: { schemaVersion: null, runs: [], latestRun: null },
    // No index at all: cross-language evidence cannot have been computed, and
    // saying "unrecorded" is the honest form — 0 flagged edges here is a fact
    // about an empty index, not about the project.
    crossLanguage: { status: "unrecorded", flaggedEdges: 0, reason: "no index exists for this project", at: null },
    freshness: {
      mode: "complete", requestedMode: options.freshness ?? "sampled",
      checked: 0, total: 0, fresh: 0, stale: 0, missing: 0, staleFiles: [], missingFiles: [], unresolved: 0, isComplete: true,
      // No index: nothing was checked and nothing was sampled. `null` is the
      // complete-check form — there is no rate to bracket, and inventing a
      // [0,0] interval would be a measurement claim about an empty population.
      sampleInterval: null,
      reasons: { byKind: zeroReasons, freshVerifiedByContent: 0, freshVerifiedByMetadata: 0, isSample: false },
    },
    embeddings: { total: 0, unreadableRows: 0, embeddedEntities: 0, symbolCoveragePercent: 0, library: { embedded: 0, symbols: 0, percent: 0 }, configured: null, spaces: [], models: [], embeddedByEntityType: [], unembeddedKinds: [], byLanguage: [], lastRun: null },
    schema: { version: null, migration: null, tables: 0 },
    runtime: { runtime: typeof Bun !== "undefined" ? "bun" : "node", version: process.version, database: "sqlite" },
    timing,
    integrity: null,
    // An unindexed project is measured (`EMPTY_INDEX` is an error-severity
    // finding read from the store, not an inference), so this is `unhealthy`
    // even with no battery — never `undetermined`, and never `true`.
    ...deriveReportHealth(null, warnings),
    scope,
    pathChecks,
    unindexed: null,
    analysisRuns: null,
    refresh,
    effectiveConfig: null,
    embeddingChain: null,
    languages: [],
    verbose: options.verbose === true,
    warnings,
  }
}

export async function getUnifiedHealth(projectId: string, projectPath: string, options: UnifiedHealthOptions = {}): Promise<UnifiedHealthReport> {
  // what THIS call cost. The report had a `perf:` line, but it reports
  // the last INDEX RUN's phases — a different measurement of a different thing,
  // sitting on a line labelled `perf` next to a runtime line. Nothing measured
  // the call the caller was waiting for, which is the only cost they can act
  // on (and the one the latency budget).
  //
  // MEASURED, never estimated, and the phases are the ones that can each be a
  // large fraction of the total: the freshness scan is O(files checked) disk
  // work, the aggregates are index scans, and the optional integrity battery
  // content-hashes the corpus when it is in `complete` mode. `totalMs` is from
  // function entry, so it includes the aggregates this object reports.
  const timing = { totalMs: 0, aggregatesMs: 0, freshnessMs: 0, integrityMs: 0, refreshMs: 0, pathsMs: 0, unindexedMs: 0 }
  const startedCall = Date.now()
  const now = () => Date.now()
  const warnings: HealthWarning[] = []
  const refresh = { requested: options.refresh === true || options.force === true, force: options.force === true, wait: options.wait !== false, completed: false, durationMs: null as number | null, processedFiles: null as number | null, derived: null as string | null }
  // A previous detached refresh's outcome is reported BEFORE this call's own
  // work, so the reading of the index below is never presented as a clean
  // snapshot while a wipe is still in flight or has just failed.
  const priorDetached = detachedRefreshes.get(projectId)
  if (priorDetached) {
    if (priorDetached.state === "running") {
      warnings.push({ code: "REFRESH_IN_PROGRESS", message: `a detached refresh started ${Math.round((Date.now() - priorDetached.startedAt) / 1000)}s ago is still running${priorDetached.force ? " AFTER A FORCE WIPE — the index is mid-rebuild and every count below is transient" : ""}`, severity: "warning" })
    } else if (priorDetached.state === "failed") {
      // severity "error": this is the case the probe found — a forced wipe that
      // did not put the index back. The caller asked for a destructive
      // operation, it did not finish, and the index may be empty because of it.
      warnings.push({ code: "REFRESH_FAILED_ASYNC", message: `the detached refresh started ${Math.round((Date.now() - priorDetached.startedAt) / 1000)}s ago FAILED${priorDetached.force ? " after a force wipe, so the index may be empty" : ""}: ${priorDetached.error ?? "unknown error"}. Re-run with refresh=true, wait=true.`, severity: "error" })
      detachedRefreshes.delete(projectId)
    } else {
      // A detached refresh that finished is REPORTED ONCE here: the caller asked
      // not to wait, and the declared contract says the next call reports whether
      // it completed — including the success case, which used to be dropped in
      // silence because a completed job needs no remediation.
      warnings.push({ code: "REFRESH_COMPLETED", message: `the detached refresh started ${Math.round((Date.now() - priorDetached.startedAt) / 1000)}s ago completed in ${priorDetached.durationMs ?? "?"}ms (${priorDetached.processedFiles ?? "?"} file(s) processed, derived=${priorDetached.derived ?? "unknown"}). This notice is one-shot.`, severity: "warning" })
      detachedRefreshes.delete(projectId)
    }
  }
  // A read opens the index READ-ONLY: the default open runs additive migrations
  // and healers, which makes "is my index healthy?" a write in the filesystem
  // sense. Only refresh/force legitimately write, so only they get the writable
  // handle. A missing/uninitialised index is a loud error from the readonly
  // open; it is answered as an EMPTY_INDEX report rather than by creating a
  // database to measure.
  const writeRequested = options.refresh === true || options.force === true
  let raw: Awaited<ReturnType<typeof BrainDatabase.getRawInstance>>
  try {
    raw = await BrainDatabase.getRawInstance(projectId, { readonly: !writeRequested })
  } catch (error) {
    if (writeRequested) {
      warnings.push({ code: "REFRESH_FAILED", message: `the refresh could not open the index: ${error instanceof Error ? error.message : String(error)}. Nothing was reindexed.`, severity: "error" })
    }
    return emptyIndexReport(projectId, projectPath, options, warnings, timing, startedCall, refresh, error)
  }
  if (options.refresh === true || options.force === true) {
    const started = Date.now()
    const refreshPromise = queueRefresh(projectId, projectPath, options.force === true, options.logger)
    if (options.wait === false) {
      refresh.wait = false
      const record: DetachedRefresh = { startedAt: started, force: options.force === true, state: "running" }
      detachedRefreshes.set(projectId, record)
      warnings.push({
        code: "REFRESH_STARTED",
        message: `refresh started in the background; returning the current snapshot${record.force ? ". force=true WIPES the index before rebuilding, so these counts are transient and the next call will report whether it finished" : ""}`,
        severity: "warning",
      })
      // this used to be `void refreshPromise.catch(() => undefined)` —
      // the failure of a destructive detached operation was collected by nobody.
      // Both terminal states are now recorded so the next call can report them.
      void refreshPromise.then(
        (stats: any) => {
          if (detachedRefreshes.get(projectId) !== record) return
          record.durationMs = Date.now() - started
          record.processedFiles = stats?.processedFiles ?? stats?.totalFiles ?? 0
          record.derived = typeof stats?.summary?.derivedPass === "string" ? stats.summary.derivedPass : "unknown"
          // a refresh that RESOLVES is not automatically a success. The
          // probe found the worse half of this defect: the background job did
          // not throw, it completed — having wiped 20 files and indexed 0
          // ("no files to index (all skipped or none found)"). So the failure
          // never became an exception and there was nothing to catch.
          //
          // The discrimination is force, not the file count: an INCREMENTAL
          // refresh over an unchanged tree legitimately processes 0 files
          // (derivedPass "skipped-unchanged"), and calling that a failure would
          // cry wolf on every idempotent refresh. A FORCED refresh that
          // processes 0 files has just deleted the index and put nothing back,
          // which is a failure whatever the promise said.
          if (record.force && record.processedFiles === 0) {
            record.state = "failed"
            record.error = "the forced rebuild completed but indexed 0 files — force=true wiped the index and the rebuild put nothing back, so the index is now empty"
          } else {
            record.state = "completed"
          }
        },
        (error: unknown) => {
          if (detachedRefreshes.get(projectId) !== record) return
          record.state = "failed"
          record.durationMs = Date.now() - started
          record.error = error instanceof Error ? error.message : String(error)
        },
      )
    } else {
      try {
        const stats: any = await refreshPromise
        refresh.completed = true
        refresh.durationMs = Date.now() - started
        // a refresh dominates any other phase by orders of magnitude, so
        // it is recorded in its own field rather than left implicit in the total.
        timing.refreshMs = refresh.durationMs
        refresh.processedFiles = stats.processedFiles ?? stats.totalFiles ?? 0
        // honest derived-data signal from the refresh run itself —
        // never imply derived data is current when the pass did not run.
        refresh.derived = typeof stats?.summary?.derivedPass === "string" ? stats.summary.derivedPass : "unknown"
        try {
          raw = await BrainDatabase.getRawInstance(projectId, { readonly: true })
        } catch {
          raw = await BrainDatabase.getRawInstance(projectId)
        }
      } catch (error) {
        warnings.push({ code: "REFRESH_FAILED", message: error instanceof Error ? error.message : String(error), severity: "error" })
        refresh.durationMs = Date.now() - started
      }
    }
  }

  const count = (table: string) => (raw.prepare(`SELECT COUNT(*) c FROM ${table} WHERE project_id=?`).get(projectId) as any)?.c ?? 0
  const files = count("brain_file"), symbols = count("brain_symbol"), relationships = count("brain_relationship"), imports = count("brain_import")
  // The count alone told a reader WHAT happened but not WHERE TO LOOK — on the
  // first real project measured with this provider the warning read "3 indexed
  // files have syntax errors" and named none of them, so the only way to find
  // them was to write SQL. The files are cheap to select (same table, same
  // predicate) and this product's rule is that a warning says what it found.
  //
  // W23: TWO populations that one field was being read as the answer to.
  //
  //   published `syntaxErrors`   = COUNT(COALESCE(has_syntax_errors,0)=1)   = 113
  //   recorded parse failures    = COUNT(error_report IS NOT NULL)          = 115
  //
  // The 2-file gap is real and named: both are `.less`/`.sass` files carrying a
  // recorded parse warning that `parallel-indexer.ts` deliberately does NOT flag,
  // because a declared dialect parsed by the CSS grammar is an ANALYZER
  // limitation, not a broken file. Publishing 115 as `syntaxErrors` would have
  // re-badged two correct files; publishing 113 alone hid the 2. So both are
  // published, each with its own name, and the difference is decomposed.
  //
  // ONE query selects the UNION of the two populations, so neither side can go
  // stale relative to the other and no file can be counted in one and missed by
  // the other. `flaggedWithoutRecordedReport` names the OTHER divergence
  // direction (`has_syntax_errors=1` with no stored error text — what a fixture
  // or a partially-written run produces): silently deriving the published count
  // from `error_report` instead would drop those files, which is the same defect
  // mirrored. Both directions are named so the arithmetic is falsifiable.
  const DECLARED_DIALECT_EXT_RE = /\.(?:less|sass)$/i
  const parseFailureRows = raw
    .prepare(
      "SELECT relative_path, language, COALESCE(has_syntax_errors,0) AS flagged, (error_report IS NOT NULL) AS recorded FROM brain_file WHERE project_id=? AND (COALESCE(has_syntax_errors,0)=1 OR error_report IS NOT NULL) ORDER BY relative_path",
    )
    .all(projectId) as Array<{ relative_path: string; language: string | null; flagged: number; recorded: number }>
  const syntaxErrorRows = parseFailureRows.filter((r) => Number(r.flagged) === 1)
  // HLTH-005: the path list the text report now caps and the JSON carries whole.
  // `parseFailureRows` is already ordered by relative_path, so this is stable.
  const syntaxErrorFiles = syntaxErrorRows.map((r) => r.relative_path)
  const recordedRows = parseFailureRows.filter((r) => Number(r.recorded) === 1)
  const syntaxErrors = syntaxErrorRows.length
  const recordedParseFailures = recordedRows.length
  // of the RECORDED failures, the ones the indexer suppressed for a declared dialect
  const declaredDialectParseWarnings = recordedRows.reduce(
    (n, r) => n + (Number(r.flagged) !== 1 && DECLARED_DIALECT_EXT_RE.test(r.relative_path) ? 1 : 0),
    0,
  )
  // recorded failures suppressed for a reason that is NOT a declared dialect:
  // an indexer inconsistency, reported at ERROR severity rather than folded in
  const unexplainedParseFailures = recordedRows.reduce(
    (n, r) => n + (Number(r.flagged) !== 1 && !DECLARED_DIALECT_EXT_RE.test(r.relative_path) ? 1 : 0),
    0,
  )
  // flagged as an error but with no stored error text — the opposite divergence
  const flaggedWithoutRecordedReport = syntaxErrorRows.reduce((n, r) => n + (Number(r.recorded) === 1 ? 0 : 1), 0)
  if (unexplainedParseFailures > 0) {
    warnings.push({
      code: "UNEXPLAINED_PARSE_FAILURES",
      message: `${unexplainedParseFailures} file(s) carry a recorded parse failure (error_report IS NOT NULL) but are neither flagged has_syntax_errors=1 nor a declared dialect (.less/.sass): ${recordedRows.filter((r) => Number(r.flagged) !== 1 && !DECLARED_DIALECT_EXT_RE.test(r.relative_path)).map((r) => r.relative_path).slice(0, 8).join(", ")}. The indexer's classification is inconsistent; these are counted in recordedParseFailures and in neither other population.`,
      severity: "error",
    })
  }
  if (flaggedWithoutRecordedReport > 0) {
    warnings.push({
      code: "FLAGGED_WITHOUT_REPORT",
      message: `${flaggedWithoutRecordedReport} file(s) are flagged has_syntax_errors=1 but carry no stored error_report: ${syntaxErrorRows.filter((r) => Number(r.recorded) !== 1).map((r) => r.relative_path).slice(0, 8).join(", ")}. They ARE counted in syntaxErrors, so the recorded-parse-failure total is smaller than the flagged count until the indexer stores their error text.`,
      severity: "warning",
    })
  }
  const status = raw.prepare("SELECT * FROM brain_index_status WHERE project_id=?").get(projectId) as any
  const freshnessMode = options.freshness ?? "sampled"
  const sampleSize = options.sampleSize ?? 200
  // the "sample" was `ORDER BY relative_path LIMIT ?` — the
  // alphabetically-FIRST N files, every call, forever. It is a prefix, not a
  // sample, and on a real repo that is a hole shaped like the file tree.
  // Measured on this repo (1,654 indexed files, 200 default):
  //
  //  whole index script=913 docs=225 reviews=191 src=166 grammars=78 ...
  //  default sample docs=189 .github=3 .vscode=1 + 7 top-level .md/json files
  //
  // Zero of 166 src/ files, and the first src/ file is at rank 1452 of 1654 —
  // so the DEFAULT freshness answer was an answer about Markdown, structurally
  // unable to see a single line of the project's own source. Ground truth was
  // 215 stale files; the default call reported 42, every one of them under
  // docs/. Six identical calls returned the identical sample, so this was
  // structural, not unlucky.
  //
  // The replacement is a deterministic pseudo-random sample over the whole
  // index (selectSampleFiles in src/brain/freshness.ts). A stride was tried
  // first and REJECTED by its own gate: a stride is a sample of positions, so
  // it aliases with any period in the file ordering. Against a corpus where
  // every 10th file was edited it reported a 20% drift rate for a true 10%,
  // because every 10th index is also every 5th sampled index. Hash ranking
  // cannot alias — it is independent of the sort order — and it is a pure
  // function of the id set, so identical state still gives an identical answer.
  const freshnessStarted = now()
  const allFileRows = raw.prepare("SELECT id, relative_path FROM brain_file WHERE project_id=?").all(projectId) as Array<{ id: string; relative_path: string }>
  const fileRows = freshnessMode === "complete" ? selectSampleFiles(allFileRows, Number.MAX_SAFE_INTEGER) : selectSampleFiles(allFileRows, sampleSize)
  // the old call was `checkResultsFreshness`, which runs one
  // `SELECT ... FROM brain_file WHERE id = ?` PER FILE — measured 1.02
  // .prepare() per checked file, 1,681 round-trips for 1,654 files, growing
  // linearly with the repo. `resolveRowsFreshness` already existed in
  // src/brain/freshness.ts for exactly this: one chunked IN query, one stat per
  // unique file, and it also returns the REASON per file, so "stale" can say
  // whether the hash differs or the file is gone.
  const resolved = resolveRowsFreshnessDetailed(raw, projectId, fileRows.map((row) => ({ fileId: row.id })), { freshnessMode })
  // the freshness scan is O(files checked) disk work — one stat each and
  // a content read on a fast-path miss — so it is the phase that decides whether
  // a call is fast, and it is worth naming separately from the index scans.
  timing.freshnessMs = now() - freshnessStarted
  const statuses = resolved.statuses
  let fresh = 0, stale = 0, missing = 0
  const staleFiles: string[] = [], missingFiles: string[] = []
  // .R: the resolver classifies every row as to WHY, and this function used
  // to read only `.statuses` and throw the reasons away. So a report could say
  // "215 stale" and nothing more — and "stale" is not one condition. Measured
  // on a 6-file fixture with one edit, one delete and one permission loss, the
  // discarded map was:
  //
  //  hash-differs src/f0.ts, src/f2.ts (edited — fix: reindex those two)
  //  file-gone src/f1.ts (deleted — fix: a pruning refresh)
  //  metadata-fast-path src/f3..f5.ts (unchanged, never content-read)
  //
  // Three conditions, three different commands, and the tool reported "2 stale,
  // 1 missing" and offered one remedy for all of them. Every category is
  // initialised to 0 below so a consumer never has to distinguish "zero" from
  // "absent", which is the same class of defect as `errors=0` meaning "no
  // record exists".
  const reasonCounts: Record<RowFreshnessReason, number> = {
    "metadata-fast-path": 0,
    "hash-match": 0,
    "hash-differs": 0,
    "file-gone": 0,
    unreadable: 0,
    "no-row": 0,
  }
  for (const row of fileRows) {
    const value = statuses.get(row.id)
    const why = resolved.reasons.get(row.id)
    if (why) reasonCounts[why]++
    if (value === "fresh") fresh++
    else if (value === "missing") { missing++; missingFiles.push(row.relative_path) }
    // an unresolvable row used to fall into the `else` and be counted
    // as STALE. "I could not determine this file's state" is not "this file
    // changed" — conflating them inflates the stale count with unknown rows and
    // sends the caller to reindex files that are fine.
    else if (value === "stale") { stale++; staleFiles.push(row.relative_path) }
  }
  // the resolver can report a row it had no DB record for. Those are
  // counted, named, and never silently folded into stale. Note that the
  // resolver maps `no-row` to status "missing", so those files are inside the
  // `missing` count above AND inside `reasonCounts["no-row"]` — the two are
  // nested, not additive, and the reconciliation assertion below is what keeps
  // that from becoming a double count.
  const unresolved = fileRows.length - (fresh + stale + missing)
  // The arithmetic that must hold, checked rather than assumed. Reasons nest
  // under statuses (fresh = fast-path + hash-match, stale = hash-differs,
  // missing = file-gone + unreadable + no-row), so they partition `checked`
  // exactly once. A published breakdown that does not sum to the headline is
  // the precise failure the whole point of this breakdown, so it is asserted in
  // the gate rather than left to inspection.
  const reasonTotal = Object.values(reasonCounts).reduce((a, b) => a + b, 0) + unresolved

  // the joined GROUP BY with two COUNT(DISTINCT) scanned the
  // whole file×symbol fan-out (measured 3.7s at this repo's size). The
  // symbol-side DISTINCT was redundant; the file-side one is load-bearing —
  // so instead of a rewrite, split into two bounded grouped queries and merge
  // in code. LEFT-JOIN semantics preserved: languages with zero symbols still
  // appear (from the file-side query) with symbols=0. V1 parity proves
  // byte-equality against the legacy query on the real index.
  const aggregatesStarted = now()
  // The file-side census is bounded by the file count and is cheap, so it is
  // collected for every call. The symbol-side count is one row per indexed
  // symbol and feeds verbose output only, so it is collected only when the
  // caller asked for verbose — a default call must not cost O(symbols).
  const fileLangRows = raw.prepare(
    "SELECT language, COUNT(DISTINCT id) AS files FROM brain_file WHERE project_id = ? GROUP BY language",
  ).all(projectId) as Array<{ language: string | null; files: number }>
  let languageRows: Array<{ language: string; files: number; symbols: number }> = []
  if (options.verbose === true) {
    const symLangRows = raw.prepare(
      "SELECT f.language AS language, COUNT(*) AS symbols FROM brain_symbol s " +
        "JOIN brain_file f ON f.id = s.file_id AND f.project_id = ? " +
        "WHERE s.project_id = ? GROUP BY f.language",
    ).all(projectId, projectId) as Array<{ language: string | null; symbols: number }>
    const langMap = new Map<string, { language: string | null; files: number; symbols: number }>()
    for (const fr of fileLangRows) langMap.set(String(fr.language), { language: fr.language, files: Number(fr.files), symbols: 0 })
    for (const sr of symLangRows) {
      const bucket = langMap.get(String(sr.language))
      if (bucket) bucket.symbols = Number(sr.symbols)
    }
    // `language TEXT` is nullable in the schema, so a null can reach this row.
    // Sort is a total order: files DESC, then language ASC with NULL first, so
    // output is deterministic rather than left to SQLite's sorter.
    languageRows = [...langMap.values()].sort((a, b) => {
      if (b.files !== a.files) return b.files - a.files
      if (a.language === b.language) return 0
      if (a.language == null) return -1
      if (b.language == null) return 1
      return String(a.language) < String(b.language) ? -1 : 1
    }) as Array<{ language: string; files: number; symbols: number }>
  }
  // SEM-2 (remaining sites). This reported `300% of symbols` on a store whose only rows
  // were 6 RETIRED `tfidf-v1` sparse entries with `embedding_blob IS NULL` — no read path can
  // use them. `bb index` and `bb stats` were both fixed to test readability; this file and
  // `semantic-search.ts` were not, which is the "the fix reached one of two sites" shape for
  // the FIFTH time in this campaign. `embedding_blob IS NOT NULL` is the exact test for "a
  // query can read this", and it is deliberately model-agnostic.
  const modelRows = raw.prepare("SELECT embedding_model AS model, COUNT(*) c, GROUP_CONCAT(DISTINCT vector_dimension) dims FROM brain_semantic_embedding WHERE project_id=? AND embedding_blob IS NOT NULL GROUP BY embedding_model ORDER BY c DESC").all(projectId) as any[]
  // Counted separately so the excluded population is NAMED, not silently dropped.
  const unreadableEmbeddingRows = Number(
    (raw.prepare("SELECT COUNT(*) c FROM brain_semantic_embedding WHERE project_id=? AND embedding_blob IS NULL").get(projectId) as any)?.c ?? 0,
  )
  // Which kinds the embedder actually touched; verbose output only, bounded by
  // the number of distinct entity_type values rather than the row count.
  const entityTypeRows = options.verbose === true
    ? (raw.prepare("SELECT entity_type, COUNT(*) c FROM brain_semantic_embedding WHERE project_id=? AND embedding_blob IS NOT NULL GROUP BY entity_type ORDER BY c DESC").all(projectId) as any[])
    : []
  const embeddingTotal = modelRows.reduce((sum, row) => sum + Number(row.c ?? 0), 0)
  const embeddedEntities = (raw.prepare("SELECT COUNT(DISTINCT entity_id) c FROM brain_semantic_embedding WHERE project_id=? AND embedding_blob IS NOT NULL").get(projectId) as any)?.c ?? 0
  // ── configured-space coverage + pending backfill (P2-3) ──────────────────
  // The one `symbolCoveragePercent` number conflated two different measurements:
  // library-wide coverage (every stored vector, whatever model) and the share of
  // symbols carrying a vector in the CONFIGURED model's space. After a provider
  // change the two diverge sharply — measured on bettercap: 42.9% library-wide
  // vs 0.0% in the configured space (1/55,785) — and only the second one decides
  // whether `bb_ask` can answer semantically. The planner is shared with the
  // query path so health and `bb_ask` cannot disagree about the space.
  const embeddingSpaces = modelRows.map((row) => ({
    model: String(row.model),
    dimension: Number(String(row.dims ?? "").split(",").filter(Boolean)[0] ?? 0),
    entities: Number(row.c ?? 0),
  }))
  let configuredEmbeddingModel: string | null = null
  let embeddingPlan: EmbeddingSpacePlan | null = null
  try {
    const { resolveEmbeddingConfig } = await import("../../config/config")
    const eff = resolveEmbeddingConfig(await Config.get())
    configuredEmbeddingModel = eff.configured ? eff.model : null
    const { SemanticEngine } = await import("../../brain/semantic/engine")
    embeddingPlan = planEmbeddingSpaces({
      configuredModel: configuredEmbeddingModel,
      // LEGACY, not a fallback. The local word-vector space is REMOVED (see
      // local-embed.ts's header: 367 of 214,235 symbols = 0.17% coverage, and it
      // answered as semantic whenever the provider timed out). The planner no
      // longer selects it as a comparison space — this argument names the OLD
      // label so leftover rows are identified as a legacy space awaiting the
      // configured-model backfill, never as an answer.
      localModel: SemanticEngine.LEGACY_LOCAL_MODEL_LABEL,
      symbolCount: symbols,
      spaces: embeddingSpaces,
    })
  } catch {
    embeddingPlan = null
  }
  const schema = raw.prepare("SELECT version, migration_name FROM brain_schema_version ORDER BY version DESC LIMIT 1").get() as any
  const tableCount = (raw.prepare("SELECT COUNT(*) c FROM sqlite_master WHERE type='table' AND name LIKE 'brain_%'").get() as any)?.c ?? 0

  // effective embedding config surfaced in verbose mode — with the
  // source of each field, per the single documented precedence (env > file >
  // default). API key value is never printed, only its source.
  let effectiveConfig: UnifiedHealthReport["effectiveConfig"] = null
  // The provider chain and the per-field config source are verbose output only:
  // both read configuration files and build a diagnosis whose human-facing lines
  // are printed only for verbose, so a default call does neither.
  let embeddingChain: EmbeddingDiagnosis | null = null
  if (options.verbose === true) {
    try {
      embeddingChain = buildEmbeddingDiagnosis({ state: describeEmbeddingConfig() })
    } catch { embeddingChain = null }
    try {
      const { resolveEmbeddingConfig } = await import("../../config/config")
      const fileCfg = await Config.get()
      const effFull = resolveEmbeddingConfig(fileCfg)
      effectiveConfig = { baseURL: effFull.baseURL, model: effFull.model, configured: effFull.configured, sources: effFull.sources }
    } catch { effectiveConfig = null }
  }
  // the actionable coverage question is PER LANGUAGE, and the report
  // had the two halves separately — per-language file/symbol counts, and a
  // per-KIND embedding census — and never joined them. So a reader could learn
  // that the project is 22% covered overall and that `function=4569`, and still
  // not be able to answer the question they actually have: "will bb_ask find
  // anything about the Rust in this repo?"
  //
  // Per language, the share of that language's symbols that carry a vector.
  // the "one index lookup per symbol" claim that used to sit here was
  // FALSE, and the real-index measurement is in the banner at the top of this
  // file. What remains true is the intent: this is the same entity shape the
  // semantic reader looks for, so "searchable here" means searchable by the thing
  // that will search.
  const embeddedByLanguage = (() => {
    // The join is one EXISTS probe per indexed symbol; verbose output only.
    if (options.verbose !== true) return []
    try {
      const rows = raw.prepare(
        "SELECT f.language AS language, COUNT(DISTINCT s.id) AS embedded " +
        "FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id AND f.project_id = ? " +
        // no `e.project_id` here — see the banner above. Two parameters.
        "WHERE s.project_id = ? AND EXISTS (SELECT 1 FROM brain_semantic_embedding e WHERE e.entity_id = s.id) " +
        "GROUP BY f.language",
      ).all(projectId, projectId) as any[]
      const have = new Map(rows.map((r) => [String(r.language), Number(r.embedded)]))
      return languageRows.map((l) => ({
        language: l.language,
        symbols: l.symbols,
        embedded: have.get(String(l.language)) ?? 0,
        searchablePercent: l.symbols > 0 ? Math.round(((have.get(String(l.language)) ?? 0) / l.symbols) * 1000) / 10 : 0,
      }))
    } catch {
      return []
    }
  })()

  timing.aggregatesMs = now() - aggregatesStarted

  // Files on disk that the index does not contain.
  //
  // The report has always covered ONE direction of the index/disk difference:
  // `missingFiles` is in the index and gone from disk. The other direction — on
  // disk, absent from the index — is the one a developer actually hits, and it
  // is the one the tool was structurally unable to see. Someone who just created
  // five files gets a report that is silent about all five.
  //
  // The tempting cheap version is `brain_index_status.total_files -
  // indexed_files`, and it is a FALSE CLEAN: those are the last run's numbers, so
  // a file created after that run is invisible to the subtraction and the answer
  // reads "0 unindexed". Reporting a stale zero as a current measurement is the
  // `errors=0` defect the report already had to fix.
  //
  // So this asks the INDEXER what it considers a file, under its own rules. The
  // result is exact for the population "files this project would index", and the
  // wording never claims more than that: a file the indexer excludes on purpose
  // (.gitignore, node_modules, >5MB, an unsupported extension) is correctly not
  // reported, and the population string names the rules so a reader can tell what
  // the number covers and what it does not.
  //
  // OPT-IN because it is a walk — a stat per eligible file, no parsing, the same
  // cost as one index run's discovery phase. Affordable, but not free, and a
  // default health call must not silently acquire it.
  let unindexed: UnifiedHealthReport["unindexed"] = null
  const unindexedStarted = now()
  if (options.checkUnindexed === true) {
    const walkStarted = now()
    try {
      // .C: the walk's per-directory `try/catch` swallows a missing or
      // unreadable directory, so pointing this at a project that is gone returned
      // an EMPTY eligible set — which then printed "unindexed: none — all 0
      // indexable file(s) on disk are in the index". A false clean, produced by
      // the very feature added to prevent false cleans, and found by that
      // feature's own gate. A root that is not a readable directory makes
      // completeness UNKNOWN rather than verified.
      const rootStat = statSync(projectPath)
      if (!rootStat.isDirectory()) throw new Error(`project path is not a directory: ${projectPath}`)
      const { discoverIndexableFiles } = await import("../../ast/parallel-indexer")
      const onDisk = await discoverIndexableFiles(projectPath)
      // The index keys rows by absolute path and the walk returns absolute paths,
      // so this is a like-for-like comparison and needs no normalisation.
      const indexed = new Set(
        (raw.prepare("SELECT path FROM brain_file WHERE project_id=?").all(projectId) as any[]).map((r) => String(r.path)),
      )
      const missingFromIndex = onDisk.filter((p) => !indexed.has(p)).map((p) => relativePath(projectPath, p)).sort()
      unindexed = {
        eligibleOnDisk: onDisk.length,
        indexed: indexed.size,
        unindexedCount: missingFromIndex.length,
        unindexedFiles: missingFromIndex,
        walkMs: now() - walkStarted,
        population: "files this project would index under the indexer's own rules (.gitignore, .bbignore, skip directories, the compiled-mode path filter, extension and shell-shebang gates, and the >5MB size skip). A file excluded by those rules is correctly absent from this count and is NOT a gap in the index.",
      }
      if (missingFromIndex.length > 0) {
        warnings.push({
          code: "UNINDEXED_FILES",
          message: `${missingFromIndex.length} file(s) on disk are not in the index: ${missingFromIndex.slice(0, 5).join(", ")}${missingFromIndex.length > 5 ? `, +${missingFromIndex.length - 5} more` : ""}. The indexer would index these, so it has not run since they appeared. Run refresh=true, or bb_index on the specific paths.`,
          severity: "warning",
        })
      }
    } catch (error) {
      // A failed walk must SAY SO. Reporting an empty gap here would read as
      // "everything on disk is indexed", which is the false clean this whole
      // block exists to avoid.
      warnings.push({ code: "UNINDEXED_SCAN_FAILED", message: `could not compare the index against disk: ${error instanceof Error ? error.message : String(error)}. Whether the index is COMPLETE is UNKNOWN — this is not a verified result.`, severity: "warning" })
      unindexed = null
    }
    timing.unindexedMs = now() - unindexedStarted
  }

  // .D: per-path state.
  //
  // `paths` answers the question an agent actually has after an edit — "are MY
  // files fresh?" — without the only current answer being a scan of the whole
  // project. The constraint that shaped everything here: it must not be possible
  // to mistake the result for a project report. So the scoped answer is a
  // SEPARATE, self-describing block (`scope` + `pathChecks`) and never an
  // alteration of the project-wide counts — a caller reading `counts.files` gets
  // the same number it always got.
  //
  // FIVE states, because the honest enumeration is five and collapsing any pair
  // fabricates an answer:
  //
  //  fresh indexed, on disk, unchanged
  //  stale indexed, on disk, content changed
  //  gone indexed, NOT on disk — it was deleted
  //  not-indexed on disk, NOT indexed — the indexer has not run since it appeared
  //  absent neither on disk nor indexed — the path does not exist
  //
  // The last three are the ones a boolean `fresh: true/false` would destroy, and
  // they are the ones that matter: reporting "fresh" for a file the index has
  // never seen is the fabrication this design exists to avoid. An agent would
  // edit, verify freshness, and proceed against an index that does not contain
  // its work.
  let pathChecks: UnifiedHealthReport["pathChecks"] = null
  let scope: UnifiedHealthReport["scope"] = null
  if (options.paths && options.paths.length > 0) {
    const scopeStarted = now()
    // The SAME primitive bb_edit uses: realpath-normalised, and it refuses a path
    // escaping the project root directly or through a symlink. A health answer
    // about a path outside the project is a different question, and answering it
    // silently would be worse than refusing.
    const { resolveSafeEditPath } = await import("../edit/edit-engine")
    const resolved: NonNullable<UnifiedHealthReport["pathChecks"]> = []
    const refused: Array<{ requested: string; reason: string }> = []
    const wanted: Array<{ requested: string; abs: string; realAbs: string; rel: string; fileId: string | null; row: any }> = []
    for (const requested of options.paths) {
      const trimmed = String(requested).trim()
      // Resolve against the project path AS GIVEN first, so an absolute path
      // inside the project becomes project-relative before it reaches the
      // containment check. Without this, `resolveSafeEditPath` computes
      // `path.resolve(realpathSync(root), "/abs/path")`, and an absolute argument
      // DISCARDS the root — so on a machine where the project path traverses a
      // symlink (macOS /var -> /private/var) a perfectly valid in-project
      // absolute path is refused as an escape. The gate caught it as a false
      // refusal on the fifth spelling of the same file.
      const key = resolve(projectPath, trimmed)
      const asRelative = relativePath(projectPath, key)
      if (asRelative === "" || asRelative === ".." || asRelative.startsWith(`..${sep}`) || isAbsolute(asRelative)) {
        refused.push({ requested: trimmed, reason: `path escapes project root: ${trimmed}` })
        continue
      }
      let abs: string
      try {
        // Still the realpath primitive, for the symlink check: a symlink inside
        // the project pointing out of it must not be followed.
        abs = resolveSafeEditPath(projectPath, asRelative)
      } catch (e) {
        refused.push({ requested: trimmed, reason: e instanceof Error ? e.message : String(e) })
        continue
      }
      // .D: the index keys rows by the path the INDEXER resolved, which is
      // the project path as given — NOT its realpath. `resolveSafeEditPath`
      // deliberately returns a realpath, and on any machine where the project
      // path traverses a symlink (macOS: /var -> /private/var) the two differ, so
      // a lookup keyed on the realpath misses EVERY row.
      //
      // The gate caught it on its first run: all five states came back
      // `not-indexed`, i.e. every indexed file was reported as a file the index
      // had never seen. A systematic false negative on the primary case, in the
      // feature built to stop exactly that.
      //
      // So the two are used for their two jobs: `resolveSafeEditPath` is the
      // CONTAINMENT check (it refuses escapes and symlink escapes, and that is
      // what it is for), and the database key is the plain resolved path.
      const row = raw.prepare("SELECT id, language FROM brain_file WHERE project_id=? AND path=?").get(projectId, key) as any
      wanted.push({ requested: trimmed, abs: key, realAbs: abs, rel: asRelative, fileId: row ? String(row.id) : null, row })
    }
    // One batched resolution for every indexed path asked about — the SAME
    // resolver the project scan uses, so the verdict and the reason are one
    // measurement and not a reimplementation of it.
    const ids = wanted.map((w) => w.fileId).filter((x): x is string => !!x)
    const scoped = ids.length ? resolveRowsFreshnessDetailed(raw, projectId, ids.map((id) => ({ fileId: id })), { freshnessMode: "complete" }) : null
    for (const w of wanted) {
      if (!w.fileId || !w.row) {
        // Not in the index. The next question is whether it is on disk at all,
        // because "the indexer has not run since this appeared" and "this path
        // does not exist" are different and an agent acts on them differently.
        let onDisk = false
        try { onDisk = statSync(w.abs).isFile() } catch { onDisk = false }
        resolved.push({
          requested: w.requested,
          path: w.rel,
          status: onDisk ? "not-indexed" : "absent",
          reason: onDisk
            ? "on disk but not in the index — the indexer would index this, so it has not run since the file appeared"
            : "not in the index and not on disk — this path does not exist",
          language: null,
          symbols: 0,
          verifiedBy: null,
        })
        continue
      }
      const status = scoped!.statuses.get(w.fileId)
      const reason = scoped!.reasons.get(w.fileId) ?? null
      const symbolCount = (raw.prepare("SELECT COUNT(*) c FROM brain_symbol WHERE project_id=? AND file_id=?").get(projectId, w.fileId) as any)?.c ?? 0
      resolved.push({
        requested: w.requested,
        path: w.rel,
        // The resolver's `missing` covers BOTH "deleted" and "unreadable"; for a
        // caller asking about ONE file those are different, so the reason is
        // carried rather than flattened into one word.
        status: status === "missing" ? (reason === "file-gone" ? "gone" : "gone") : (status as "fresh" | "stale") ?? "absent",
        reason,
        language: w.row.language ?? null,
        symbols: Number(symbolCount),
        verifiedBy: reason === "metadata-fast-path" ? "mtime+size only (file not read)" : reason === "hash-match" ? "content hash" : null,
      })
    }
    pathChecks = resolved
    scope = {
      kind: "paths",
      requested: options.paths.map((p) => String(p).trim()),
      refused,
      note: "This block answers the paths you named. Every other line in this report — counts, embeddings, freshness, index — is PROJECT-WIDE and is NOT scoped to these paths.",
    }
    const unindexedPaths = resolved.filter((r) => r.status === "not-indexed").map((r) => r.path)
    if (unindexedPaths.length > 0) {
      warnings.push({ code: "PATHS_NOT_INDEXED", message: `${unindexedPaths.length} of the ${resolved.length} path(s) you named exist on disk but are NOT in the index: ${unindexedPaths.slice(0, 5).join(", ")}. A freshness answer about a file the index has never seen would be meaningless; index them with bb_index on those paths.`, severity: "warning" })
    }
    const stalePaths = resolved.filter((r) => r.status === "stale").map((r) => r.path)
    if (stalePaths.length > 0) {
      warnings.push({ code: "PATHS_STALE", message: `${stalePaths.length} of the ${resolved.length} path(s) you named changed on disk since indexing: ${stalePaths.slice(0, 5).join(", ")}.`, severity: "warning" })
    }
    if (refused.length > 0) {
      warnings.push({ code: "PATHS_REFUSED", message: `${refused.length} path(s) were REFUSED and are NOT checked: ${refused.map((r) => `${r.requested} (${r.reason})`).join("; ")}. A refused path is not a clean one.`, severity: "error" })
    }
    timing.pathsMs = now() - scopeStarted
  }

  let integrity: IndexHealthReport | null = null
  if (options.integrity === true) {
    const integrityStarted = now()
    // `integrity: true` is the opt-in DEEP check, so it runs the two
    // disk-touching checks over EVERY indexed file instead of a sample. This is
    // what makes the two staleness numbers in one report agree: with both
    // complete, the integrity check and `freshness: "complete"` measure the same
    // population by the same method and cannot report different counts. The
    // indexer's own call keeps the default sampled mode, so its per-index cost
    // is unchanged.
    // pass the freshness scan's own per-file verdicts in. Round 1 made
    // the battery run `complete`, and `freshness: "complete"` already content-
    // hashes every file — so the two did the SAME work twice in one call, and
    // the gate caught it as `integrity=79ms vs freshness=106ms` with integrity
    // supposedly the dominant phase. On a 264k-file corpus that is two full
    // corpus hashes to produce one number.
    //
    // The battery's two disk checks (Hash Drift, Files Missing) are then pure
    // arithmetic over the reasons this function already computed. Only when the
    // freshness scan did NOT cover every file does the battery do its own I/O,
    // so the indexer's hot path — which calls the battery with no pre-resolved
    // map and a sampled mode — is completely unaffected.
    const coversEveryFile = fileRows.length >= files
    try {
      integrity = await runIndexHealthCheck(projectId as any, {
        diskScan: "complete",
        preResolved: coversEveryFile ? { total: files, reasons: reasonCounts } : null,
      })
    }
    catch (error) { warnings.push({ code: "INTEGRITY_FAILED", message: error instanceof Error ? error.message : String(error), severity: "error" }) }
    timing.integrityMs = now() - integrityStarted
  }
  // the integrity battery in `complete` mode content-hashes every
  // indexed file, so it is the one optional flag that can turn a millisecond
  // call into a seconds call. Reporting it is the difference between a caller
  // knowing why and guessing why. Measured around the call itself, NOT by
  // subtraction — the first version derived it as "everything after the
  // freshness phase", which silently absorbed every post-freshness aggregate
  // and reported integrityMs=4 on a call that never ran the battery.
  //
  // with the battery reusing the freshness verdicts it no longer does
  // its own corpus hash, so this is now 13 SQL aggregates rather than a second
  // pass over the disk.
  let analysisRuns: UnifiedHealthReport["analysisRuns"] = null
  if (options.includeAnalysisRuns === true) {
    // this asked getAnalysisHistory for 100 rows and then reported
    // `history.runs.length` as if it were the project's run count. Proven on a
    // fixture holding 1,374 runs: the tool printed `analysis: 100 runs /
    // 321 findings`. 100 is the SQL LIMIT, not a measurement — and it is a
    // number that looks exactly like a plausible small count, so nothing in the
    // output tells the reader it was truncated. The 321 beside it WAS a true
    // census (getAnalysisHistory does not page findings), so one line was mixing
    // a capped page with a real count and formatting them identically.
    // The census is now counted, not measured off a page.
    try {
      const history = await getAnalysisHistory(projectId, undefined, 100)
      const runTotal = (raw.prepare("SELECT COUNT(*) c FROM brain_analysis_run WHERE project_id=?").get(projectId) as any)?.c ?? null
      analysisRuns = { runs: runTotal ?? history.runs.length, findings: history.findings.length, byState: history.summary, runTotalKnown: runTotal !== null }
    } catch (error) { warnings.push({ code: "ANALYSIS_HISTORY_FAILED", message: error instanceof Error ? error.message : String(error), severity: "warning" }) }
  }
  if (syntaxErrors > 0 || declaredDialectParseWarnings > 0 || unexplainedParseFailures > 0) {
    // Attribution, not just a count: the same 24 files mean different things —
    // `.less` rides the CSS grammar (no @variables / .@{} interpolation) while
    // `.scss` has its OWN grammar and a separate gap. Grouping by lane is what
    // tells a reader which fix applies, measured from brain_file.language
    // (`css` for .less, `scss` for .scss) rather than guessed from the count.
    // Attribution is over the FLAGGED population only. A declared-dialect file
    // is a recorded parse warning, not a syntax error, so grouping it into a list
    // headed "N indexed files have syntax errors" would re-badge it — the
    // defect W23 is about. The declared population is stated separately below.
    const groups = new Map<string, number>()
    for (const row of parseFailureRows) {
      if (Number(row.flagged) !== 1) continue
      const language = String(row.language ?? "unknown")
      const label =
        language === "css" && /\.less$/i.test(row.relative_path)
          ? "less (CSS grammar)"
          : language === "scss"
            ? "scss (SCSS grammar)"
            : language
      groups.set(label, (groups.get(label) ?? 0) + 1)
    }
    const attribution = [...groups.entries()]
      .sort((a, b) => (b[1] !== a[1] ? b[1] - a[1] : a[0] < b[0] ? -1 : 1))
      .map(([label, count]) => `${label}: ${count}`)
      .join(", ")
    const named = syntaxErrorFiles
    if (syntaxErrors > 0) {
      // HLTH-005: this was the ONE unbounded line in the default report, and the
      // cap it did have was INVERTED. It read
      //
      //   named.length === syntaxErrors ? named.join(", ") : named.slice(0, 8)…
      //
      // so the complete list — the common case, since `named` is built from the
      // same filter that produces `syntaxErrors` — was joined in FULL, and only
      // the (impossible-in-practice) partial case was capped at 8. Measured on
      // this repo's 7,773-file store: 121 paths, a single 4,755-byte `warning:`
      // line, while stale and missing lists are capped at 20 by renderFileList.
      //
      // The cap now applies to the count, not to a condition about the count, and
      // it names the escape hatch that actually exists for THIS population: the
      // JSON carries the full list under `counts.syntaxErrorFiles`.
      const SYNTAX_SHOWN = 8
      const shown = named.length <= SYNTAX_SHOWN
        ? named.join(", ")
        : `${named.slice(0, SYNTAX_SHOWN).join(", ")} … +${named.length - SYNTAX_SHOWN} more (full list: counts.syntaxErrorFiles in the JSON, or run with verbose=true)`
      warnings.push({
        code: "SYNTAX_ERRORS",
        message: `${syntaxErrors} indexed files have syntax errors (${attribution})${shown ? `: ${shown}` : ""}`,
        severity: "warning",
      })
    }
    if (declaredDialectParseWarnings > 0) {
      // W23: the suppressed population gets a READER and its own denominator.
      // This is the number `declaredDialectMetrics.files++` was built to carry
      // and never published. It is counted from `brain_file` here rather than
      // read off that module accumulator, which has no per-run reset and would
      // report a process-lifetime total.
      warnings.push({
        code: "DECLARED_DIALECT_PARSE_WARNINGS",
        message: `${declaredDialectParseWarnings} indexed file(s) carry a recorded parse warning but are NOT counted as syntax errors — a declared dialect (.less/.sass parsed by the CSS grammar) whose warning is a grammar limitation, not a broken file. Recorded parse failures total ${recordedParseFailures} = ${syntaxErrors} hard syntax error(s) + ${declaredDialectParseWarnings} declared-dialect warning(s) + ${unexplainedParseFailures} unexplained.`,
        severity: "warning",
      })
    }
  }
  // a row the resolver had no DB record for used to fall into the
  // `else` and be counted as STALE. Named, counted, and never folded into stale.
  if (unresolved > 0) warnings.push({ code: "UNRESOLVED_FILES", message: `${unresolved} indexed files could not be classified and are counted as neither fresh nor stale`, severity: "warning" })
  if (stale + missing > 0) {
    // in sampled mode the counts describe the SAMPLE and the project
    // total is at least this large. The old text ("42 stale and 0 missing
    // files in sampled check") let a reader take 42 as the project's number.
    // .R: the mix is named here too, because this is the line a caller reads
    // to decide WHAT TO DO, and the remedy differs per kind: a content change
    // wants a targeted reindex, a deletion wants a pruning refresh, and an
    // unreadable file wants its permissions fixed. One undifferentiated number
    // plus one remedy is what this used to offer.
    const edited = reasonCounts["hash-differs"]
    const deleted = reasonCounts["file-gone"]
    const denied = reasonCounts["unreadable"] + reasonCounts["no-row"]
    const mix = [edited ? `${edited} changed on disk` : "", deleted ? `${deleted} deleted from disk` : "", denied ? `${denied} unreadable or unindexed` : ""].filter(Boolean).join(", ")
    const scope = fileRows.length >= files
      ? `of ${files} indexed files`
      : `in a ${fileRows.length}-file sample of ${files} — a LOWER BOUND on the project, not a total (freshness="complete" counts them all)`
    // HLTH-002: "how much of the source this index still points at" is a
    // question about a RATE, and it was answered by a warning that never moved
    // either channel. Measured on a 40-file fixture: with 25 of 40 files (62.5%)
    // and then 39 of 40 (97.5%) deleted from disk, the report still carried no
    // error-severity finding, so the CLI exited 0 and — on the cheap path — the
    // store read `undetermined` with nothing saying the corpus was gone. The
    // same predicate that makes a mostly-gone index an integrity ERROR
    // (Files Missing from Disk, >50% missing) has to reach the cheap path,
    // because the cheap path is the one an agent calls by default.
    //
    // A majority of the corpus being unreadable is not "a stale file": every
    // count in this report describes rows whose source no longer exists, so the
    // report cannot be trusted to answer questions about the project. That is an
    // error-severity finding, and it makes `healthy:false` and the CLI exit 1.
    // Below the majority threshold it stays a warning — a handful of deleted
    // files is normal churn and must not make `bb health` exit non-zero.
    // The DENOMINATOR is the population that was actually checked
    // (`fileRows`), never the project total: `missing` counts rows from the
    // sample, so dividing it by `files` would understate the rate by exactly
    // the sampling fraction and the 61%-of-corpus case could never fire.
    const checkedFiles = fileRows.length
    const missingRate = checkedFiles > 0 ? missing / checkedFiles : 0
    const corpusGone = checkedFiles > 0 && missingRate > 0.5
    warnings.push({
      code: "STALE_FILES",
      message: `${stale} stale and ${missing} missing ${scope}${mix ? ` (${mix})` : ""}${corpusGone ? ` — ${Math.round(missingRate * 100)}% of this index's files no longer exist on disk: the rows this report counts describe a corpus that is mostly GONE, so any answer derived from this index is describing files that are not there. Run refresh=true to prune them, then reindex.` : ""}`,
      severity: corpusGone ? "error" : "warning",
    })
  }
  // brain_index_status had no row for this project and the report
  // rendered that absence as `indexedFiles=0 status=unknown errors=0` — a zero,
  // printed directly under `files=1654`, with no warning. `errors=0` is the
  // most reassuring possible reading of "no record exists", and the two
  // adjacent lines contradict each other with nothing flagging it.
  const statusRecordPresent = status != null
  // an index with zero files is not a healthy index, and this tool
  // answers even when no index exists (requiresIndex: false), so "0 files,
  // 0 symbols" was reachable as a clean, warning-free report. That is the
  // resting state of a force-wipe whose rebuild failed, and of an index that
  // was never built. Either way the caller has to be told, because the numbers
  // look identical to a healthy project whose project directory is empty.
  if (files === 0) {
    warnings.push({
      code: "EMPTY_INDEX",
      message: "the index holds 0 files and 0 symbols — this is either an unindexed project or an index whose rebuild did not finish (a forced refresh wipes before it rebuilds). Run refresh=true, wait=true to (re)build it.",
      severity: "error",
    })
  }
  // the half-built index. EMPTY_INDEX and the detached-refresh record
  // both only see an index that reached ZERO files, or a failure that happened
  // in this process. Neither can see the state that actually happens when a
  // rebuild is interrupted partway: a process killed between the wipe and the
  // end of the walk leaves 800 of 1,654 files, no in-memory record to consult,
  // and every other check reads as a merely-stale index that a refresh will
  // fix. Nothing in the report could say "this index is INCOMPLETE".
  //
  // The signal is already stored: brain_index_status records both total_files
  // (what the walk found) and indexed_files (what it wrote). A run that ended
  // having written fewer files than it found is a run that did not finish —
  // independent of any in-process memory, which is what makes this the one
  // check that survives the process dying.
  //
  // `status` of "complete" alongside the shortfall is the specific contradiction
  // worth naming: the record claims the run finished and the counts say it did
  // not.
  const recordedTotal = typeof status?.total_files === "number" ? status.total_files : null
  const recordedIndexed = typeof status?.indexed_files === "number" ? status.indexed_files : null
  // The counters in brain_index_status describe the LAST RUN (files found and
  // written by it), not the index. Printing `indexedFiles=1/1` beside
  // `files=6452` is two different populations without a label, so a recorded
  // total that is smaller than the live file count is named as a contradiction
  // rather than skimmed as an index-wide number.
  const statusCountersDisagree = statusRecordPresent && recordedTotal !== null && files > 0 && recordedTotal < files
  const indexShortfall = recordedTotal !== null && recordedIndexed !== null && recordedIndexed < recordedTotal
    ? { missing: recordedTotal - recordedIndexed, total: recordedTotal, indexed: recordedIndexed }
    : null
  // ── derive completeness from ALL completion causes (P2-4) ────────────────
  // The stored `status` field is decided only from errorFiles/missingAfterRecovery
  // (parallel-indexer.ts:7989-8005), so a run that deliberately SKIPPED a file
  // (>5MB size tier, or unchanged during an incremental run) still stores
  // "complete" while the counters say `indexedFiles < totalFiles` — measured on
  // bettercap: `status=complete` beside `1972/1973`. Deriving the status here
  // means the contradiction cannot reach a reader, and splitting the shortfall by
  // cause means the printed remedy can be one that can actually work:
  //  · deliberate skips (skippedFiles explains the shortfall) -> NOT a lost
  //    write; `force=true` skips the same file again. Say so.
  //  · unexplained losses -> a rebuild can address them.
  const perfCounters = (() => {
    try {
      const parsed = typeof status?.performance_stats === "string" ? JSON.parse(status.performance_stats) : status?.performance_stats
      const runs = Array.isArray(parsed?.runs) ? parsed.runs : []
      const last = runs[runs.length - 1]
      return last?.counts ?? null
    } catch {
      return null
    }
  })()
  const runSkippedFiles = typeof perfCounters?.skippedFiles === "number" ? perfCounters.skippedFiles : null
  // Files that were already indexed and unchanged. They are NOT skipped — the
  // index covers them — but the counter once shared `skippedFiles` with the
  // >5MB rule skip, so a run of 1,972 unchanged files beside one oversize file
  // reported `skippedFiles=1973` next to "1 file was skipped". Two questions, one
  // number. Now read separately and reported separately.
  const runUnchangedFiles = typeof perfCounters?.unchangedFiles === "number" ? perfCounters.unchangedFiles : null
  const runErrorFiles = typeof perfCounters?.errorFiles === "number" ? perfCounters.errorFiles : null
  const completeness = deriveIndexCompleteness({
    recordPresent: statusRecordPresent,
    storedStatus: status?.status ?? null,
    recordedTotal,
    recordedIndexed,
    runSkippedFiles,
    runUnchangedFiles,
    runErrorFiles,
  })
  if (indexShortfall && completeness.shortfallCause === "deliberate-skip") {
    // The shortfall is fully explained by skips the run recorded. It is NOT a
    // lost write, and the old blanket remedy (`force=true to rebuild from
    // scratch`) provably cannot fix it: a forced rebuild re-walks the corpus and
    // skips the same file again. Report the cause and the real options.
    warnings.push({
      code: "SKIPPED_FILES",
      message: `the last index run found ${indexShortfall.total} files and wrote ${indexShortfall.indexed}: ${indexShortfall.missing} file(s) were deliberately SKIPPED by an indexing rule (skippedFiles=${runSkippedFiles}, errorFiles=${runErrorFiles}) — the size tier, for a file over 5 MB. This is not a lost write, and a force=true rebuild will SKIP IT AGAIN. If such a file must be indexed, raise the size tier or split the file. Separately, ${runUnchangedFiles ?? "an unknown number of"} file(s) were UNCHANGED and already in the index, which is why they are not in "wrote"; they are covered, not missing. The index correctly covers ${indexShortfall.indexed}/${indexShortfall.total} discovered files.`,
      severity: "warning",
    })
  } else if (indexShortfall) {
    const explained = completeness.shortfallCause === "mixed"
      ? ` (${completeness.explainedBySkips} of them are deliberate skips that a rebuild will skip again)`
      : ""
    warnings.push({
      code: "INCOMPLETE_INDEX",
      message: `the last index run recorded ${indexShortfall.indexed} of ${indexShortfall.total} files as indexed — ${completeness.unexplainedShortfall} file(s) were found by the walk but never written and are NOT explained by a deliberate skip${explained}. counts below describe a partial index and any answer derived from it covers only what was indexed. Run refresh=true, wait=true (or bb index) to rebuild the unexplained file(s)${completeness.storedStatusContradicted ? `; the stored status field says "complete", which the counts contradict` : ""}.`,
      severity: "error",
    })
  }
  // ══ IDX-013: THE COUNT LINE AND THE STATUS LINE DESCRIBED DIFFERENT STORES ══
  //
  // MEASURED (workspace fixture, validation/tools/bb_health/work/idx013-probe.mts):
  // with brain_index_status still recording `complete` / 120 discovered / 120
  // written over a store holding 76 of those file rows, the report printed
  //
  //     files=76 symbols=988 relationships=3384 …
  //     index: version=v1.0.0 indexedFiles=120/120 status=complete errors=0
  //
  // and carried NO warning of ANY severity. Every number above the status line is
  // a census of 76 files; the status line is a statement about a record claiming
  // 120 files were written. Neither line says they describe different populations,
  // so the reader reconciles them into one false belief — "the index holds 120
  // files and is complete" — from two true statements.
  //
  // The `status=partial` case is the same defect in the vocabulary the INDEXER
  // itself uses (parallel-indexer.ts writes `partial` while the derived half is
  // outstanding, and leaves it there if the run dies): `index … status=partial`
  // with the counts unqualified, and nothing at error/warning severity, so
  // `healthStatus` stayed `undetermined` on a store the writer had already called
  // partial. A partial index is a KNOWN-incomplete one; that must not be quieter
  // than an unknown one.
  //
  // WHY A NEW FINDING AND NOT A WIDER `INCOMPLETE_INDEX`: that one is about a
  // RECORDED SHORTFALL (walk found N, run wrote M < N) and it is an error because
  // a rebuild can fix it. Neither state here is that: the stored counters can
  // agree with each other perfectly while disagreeing with the store, and a
  // `partial` left by an interrupted derived pass is not a file-count shortfall at
  // all. Widening `INCOMPLETE_INDEX` would have made it fire on stores it cannot
  // diagnose — the defect class this lane keeps closing.
  //
  // The comparison is the honest minimum: the record's own `indexed_files` against
  // the number of file rows the report actually counted. When the record claims
  // MORE files than exist, some rows are gone and every count is describing a
  // store the record does not describe.
  //
  // Deliberately NOT an error-severity finding: a single lost file row is
  // recoverable churn and must not make `bb health` exit non-zero, which is the
  // same judgement HLTH-002 made at >50% (a rate, not an absolute). It IS reported
  // at warning severity with the two numbers named, on BOTH lines, so the count
  // line cannot be read as a census of the recorded population.
  //
  // An HONEST-by-design state must not trip it: an incremental `--changed` run
  // legitimately writes fewer files than the index holds, and the guard below
  // compares in the only direction that cannot be explained away — the record
  // claiming MORE than the store HAS.
  const storedClaimsMoreThanStore =
    statusRecordPresent &&
    recordedIndexed !== null &&
    files > 0 &&
    recordedIndexed > files
  if (storedClaimsMoreThanStore) {
    warnings.push({
      code: "INDEX_POPULATION_MISMATCH",
      message: `the index status record claims ${recordedIndexed} file(s) written, but the index HOLDS ${files} — ${recordedIndexed - files} file row(s) the record counts are not in the store. The counts on the count line describe the ${files} files that exist; the status line describes the ${recordedIndexed} the last run recorded. They are different populations, and a reader who reconciles them gets a census of a store that is not there. This is not a lost write this tool can attribute (the record's own counters agree with each other), so the remedy is a full re-walk: refresh=true, wait=true (or bb index --force).`,
      severity: "warning",
    })
  }
  // The indexer's own `partial` is a KNOWN-incomplete claim and must never be
  // quieter than an unknown one. It is surfaced on the count line as well as the
  // status line (see indexLine's qualifier below), so the two cannot be read as
  // describing a complete census.
  const storedStatusPartial = statusRecordPresent && status?.status === "partial"
  if (storedStatusPartial) {
    warnings.push({
      code: "INDEX_STATUS_PARTIAL",
      message: `the indexer recorded this run's status as "partial", which is its own claim that the index is INCOMPLETE — every count on the count line (${files} file(s), ${symbols} symbol(s)) describes only the part that was written, not the project. Resolve it before trusting any derived answer: refresh=true, wait=true (or bb index --post if a derived phase is what failed).`,
      severity: "error",
    })
  }

  if (embeddingPlan?.pendingBackfill && embeddingPlan.configuredModel) {
    const configured = embeddingPlan.configuredSpace
    const pct = Math.round((embeddingPlan.configuredCoverage * 1000) / 10)
    // THREE CASES, AND THE OLD TERNARY GOT ALL THREE WRONG (ledger R14).
    //
    // It read: compareModel && compareModel !== configuredModel ? "falls back to X"
    // : "no populated dense space is usable". So the HEALTHY case — the read path
    // comparing in the configured space itself, which is the one case where nothing is
    // wrong — fell into the else branch and announced that semantic search was
    // unavailable. Measured on this repository at 99.67% configured coverage
    // (220,882/221,610): `bb health` said "no populated dense space is usable —
    // semantic answers are declared unavailable", while `bb_ask` answered that same
    // index with similarity-scored matches in the configured 4096-dim space. A reader
    // who believed health would conclude the semantic half of the product was dead.
    //
    // The remaining gap is separately honest: `pendingBackfill` is
    // `configuredEntities < symbolCount` exactly, so a handful of permanently REFUSED
    // symbols (provider content-safety, not an outage — R13) keep it true forever. That
    // is a real statement about coverage and is reported as one; it is not a statement
    // that no dense space can be queried, and it must stop implying that.
    const uncovered = Math.max(0, embeddingPlan.symbolCount - (configured?.entities ?? 0))
    const fallback =
      embeddingPlan.compareModel === null
        ? `no populated dense space is usable — semantic answers are declared unavailable rather than presented as lexical matches`
        : embeddingPlan.compareModel === embeddingPlan.configuredModel
          ? `the configured space IS the comparison space, so semantic search is live; ${uncovered.toLocaleString()} symbol(s) simply hold no vector in it yet (content-safety refusals and not-yet-attempted rows are both counted here)`
          : `queries fall back to the populated space ${embeddingPlan.compareModel} (declared in bb_ask)`
    warnings.push({
      code: "EMBEDDINGS_BACKFILL_PENDING",
      message: `the configured embedding space ${embeddingPlan.configuredModel} covers ${configured?.entities ?? 0}/${embeddingPlan.symbolCount} symbols (${pct}%) — BACKFILL PENDING; ${fallback}. Library-wide coverage is ${symbols > 0 ? Math.round((embeddedEntities / symbols) * 1000) / 10 : 0}% (${embeddedEntities}/${symbols} across ${embeddingSpaces.length} space(s)). Run bb index to reconcile the configured model (the pass is best-effort and resumes on the next run).`,
      severity: "warning",
    })
  }
  if (statusCountersDisagree) {
    warnings.push({
      code: "INDEX_STATUS_COUNTERS",
      message: `the index status record's last-run counters (${recordedIndexed ?? "?"} indexed of ${recordedTotal ?? "?"} discovered) describe a smaller population than the ${files} files the index actually holds — these counters are the LAST RUN's numbers, not index-wide totals, and must not be read as either a complete count or a shortfall of this index`,
      severity: "warning",
    })
  }
  if (!statusRecordPresent) {
    warnings.push({
      code: "NO_INDEX_STATUS",
      message: "no brain_index_status row for this project — indexedFiles/status/errors/lastFullIndex are UNRECORDED, not zero. counts.files is measured from brain_file. Reindex (refresh=true) to restore the record.",
      severity: "warning",
    })
  }
  // ── CROSS-LANGUAGE EVIDENCE AVAILABILITY (ledger I7) ──────────────────────
  //
  // The most damaging kind of defect is the one where "none exist" and "could not
  // compute" are the same answer. `is_cross_language = 1` on 0 of 1,577,443 edges
  // was produced by a write that never executed — a relationships-phase failure
  // whose single `catch` logged and rethrew, 423 lines after the write — and every
  // read surface dutifully reported a clean zero under `status: complete`.
  //
  // So the phase records its own outcome, and health DECLARES it: an absent record
  // (a store built by an older build), a failed run, or a skipped run are all
  // reported as an explicit unavailable/unknown finding, never folded into a zero.
  let crossLanguageEvidence: UnifiedHealthReport["crossLanguage"] = null
  {
    const row = (() => {
      try {
        return raw
          .prepare("SELECT value, time_updated FROM brain_project_meta WHERE project_id = ? AND key = 'last_cross_language_phase'")
          .get(projectId) as { value: string | null; time_updated: number | null } | undefined
      } catch {
        return undefined
      }
    })()
    const flagged = (() => {
      try {
        return Number(
          (raw
            .prepare("SELECT COUNT(*) AS c FROM brain_relationship WHERE project_id = ? AND is_cross_language = 1")
            .get(projectId) as any)?.c ?? 0,
        )
      } catch {
        return 0
      }
    })()
    if (!row?.value) {
      crossLanguageEvidence = { status: "unrecorded", flaggedEdges: flagged, reason: "no recorded cross-language phase for this project", at: null }
      warnings.push({
        code: "CROSS_LANGUAGE_UNRECORDED",
        message:
          "cross-language evidence is UNRECORDED for this project: no run has recorded a cross-language phase outcome, so a count of flagged edges is not a measurement. A zero here means 'not computed', not 'none exist'. Reindex (refresh=true, wait=true) to record it.",
        severity: "warning",
      })
    } else {
      let parsed: { outcome?: string; reason?: string | null; at?: number; totalFlagged?: number } = {}
      try {
        parsed = JSON.parse(row.value) as typeof parsed
      } catch {
        parsed = {}
      }
      const outcome = parsed.outcome === "failed" ? "failed" : parsed.outcome === "skipped" ? "skipped" : "ok"
      crossLanguageEvidence = {
        status: outcome,
        flaggedEdges: flagged,
        reason: parsed.reason ?? null,
        at: typeof parsed.at === "number" ? parsed.at : (row.time_updated ?? null),
      }
      if (outcome === "failed") {
        warnings.push({
          code: "CROSS_LANGUAGE_UNAVAILABLE",
          message: `cross-language evidence is UNAVAILABLE for this project: ${parsed.reason ?? "the phase failed"} — the ${flagged} flagged edge(s) above are whatever an earlier run left, NOT a measurement of this project. Reindex to recompute.`,
          severity: "warning",
        })
      } else if (outcome === "skipped") {
        warnings.push({
          code: "CROSS_LANGUAGE_NOT_RUN",
          message: `cross-language evidence was SKIPPED in the last derived pass: ${parsed.reason ?? "no reason recorded"} — a count of flagged edges describes an earlier run.`,
          severity: "warning",
        })
      }
    }
  }

  const indexingErrors = parseArray(status?.indexing_errors)
  if (indexingErrors.length > 0) {
    // HLTH-006: this line named NOTHING. `N indexing errors recorded` is the same
    // sentence for a timeout, a permission failure and a corrupt file, and the
    // entries carry `phase`, `file`, `message` and `language` — all of which the
    // JSON published and the text threw away. A reader told "4 errors" and no
    // more has to go query the database to learn what happened.
    //
    // Measured on this repo's store: 4 entries, every one `phase:"parse"
    // message:"Timeout"` against `validation/tools/**`, `tmp/**` and `script/**`
    // paths — i.e. the useful fact is not "4 errors" but "4 PARSE TIMEOUTS on
    // these files", which is a different remedy from a parse failure.
    //
    // Bounded like every other list here (the HLTH-005 lesson: a cap whose arm
    // cannot fire is not a cap). Grouping by phase+message first, because the
    // common case is many entries sharing one cause.
    const asRecord = (v: unknown): Record<string, unknown> => (v !== null && typeof v === "object" ? (v as Record<string, unknown>) : {})
    const causes = new Map<string, number>()
    for (const entry of indexingErrors) {
      const e = asRecord(entry)
      const phase = typeof e.phase === "string" && e.phase ? e.phase : "unknown phase"
      const msg = typeof e.message === "string" && e.message ? e.message : "no message"
      const key = `${phase}: ${msg}`
      causes.set(key, (causes.get(key) ?? 0) + 1)
    }
    const causeText = [...causes.entries()]
      .sort((a, b) => (b[1] !== a[1] ? b[1] - a[1] : a[0] < b[0] ? -1 : 1))
      .map(([key, n]) => `${key} (${n})`)
      .join(", ")
    const namedFiles = indexingErrors
      .map((entry) => asRecord(entry).file)
      .filter((f): f is string => typeof f === "string" && f.length > 0)
    const INDEXING_ERRORS_SHOWN = 5
    const fileText = namedFiles.length === 0
      ? ""
      : namedFiles.length <= INDEXING_ERRORS_SHOWN
        ? `; files: ${namedFiles.join(", ")}`
        : `; files: ${namedFiles.slice(0, INDEXING_ERRORS_SHOWN).join(", ")} … +${namedFiles.length - INDEXING_ERRORS_SHOWN} more (full list: indexStatus.errors in the JSON)`
    warnings.push({
      code: "INDEXING_ERRORS",
      message: `${indexingErrors.length} indexing error(s) recorded${causeText ? ` — ${causeText}` : ""}${fileText}. These files are NOT in the index and any answer about them is missing rather than negative.`,
      severity: "warning",
    })
  }
  // parse the versioned performance stats and expose them alongside
  // errors so health output reflects the same recorded state as the DB.
  const perfRaw = status?.performance_stats
  const performanceStats = typeof perfRaw === "string" && perfRaw ? (() => { try { const p = JSON.parse(perfRaw); return Array.isArray(p?.runs) ? p : null } catch { return null } })() : null
  const perfRuns = performanceStats?.runs ?? []
  const latestPerfRun = perfRuns.length > 0 ? perfRuns[perfRuns.length - 1] : null
  // closed last, immediately before the object is built, so `totalMs`
  // covers everything the report describes.
  timing.totalMs = now() - startedCall

  // Durable last-run outcome (see the indexer's persistence block). Read here,
  // after the counts above, so the warning and the numbers come from one record.
  let lastEmbedOutcome: UnifiedHealthReport["embeddings"]["lastRun"] = null
  try {
    const lastEmbedRow = raw
      .prepare("SELECT value, time_updated FROM brain_project_meta WHERE project_id = ? AND key = 'last_embed_outcome'")
      .get(projectId) as { value: string | null; time_updated: number | null } | undefined
    if (lastEmbedRow?.value) {
      const parsed = JSON.parse(lastEmbedRow.value) as Record<string, unknown>
      lastEmbedOutcome = {
        queued: Number(parsed.queued ?? 0),
        embedded: Number(parsed.embedded ?? 0),
        failed: Number(parsed.failed ?? 0),
        skipped: Number(parsed.skipped ?? 0),
        dropped: Number(parsed.dropped ?? 0),
        invalid: Number(parsed.invalid ?? 0),
        rejected: Number(parsed.rejected ?? 0),
        at: lastEmbedRow.time_updated ?? null,
      }
    }
  } catch (error: any) {
    // A DB written before the meta table exists, or a malformed record, must
    // not fail health — but silence would hide it, so it is recorded.
    warnings.push({
      code: "EMBEDDING_RUN_HISTORY_UNREADABLE",
      message: `the durable embedding-run record could not be read (${error?.message ?? String(error)}); last-run queue/drop counters are unavailable`,
      severity: "warning",
    })
  }
  if (lastEmbedOutcome && lastEmbedOutcome.failed + lastEmbedOutcome.invalid + lastEmbedOutcome.dropped > 0) {
    const parts: string[] = []
    if (lastEmbedOutcome.failed > 0) parts.push(`${lastEmbedOutcome.failed} failed`)
    if (lastEmbedOutcome.invalid > 0) parts.push(`${lastEmbedOutcome.invalid} discarded as malformed`)
    if (lastEmbedOutcome.dropped > 0) parts.push(`${lastEmbedOutcome.dropped} dropped by the queue cap`)
    warnings.push({
      code: "EMBEDDING_RUN_INCOMPLETE",
      message: `the last index run's embedding pass was incomplete: ${parts.join(", ")} (${lastEmbedOutcome.queued} queued, ${lastEmbedOutcome.embedded} embedded). Semantic-search coverage may be below the indexed symbol count; re-run \`bb index\` or \`bb doctor\`.`,
      severity: "warning",
    })
  }

  // ONE clock for the whole report: `timestamp` and `measurement.takenAt` are the
  // same instant by construction, and `startedCall` (above) remains the call's
  // start for timing. Declared here so neither can be a second reading of a
  // different clock.
  let timestampNow: number
  return {
    projectId, projectPath, timestamp: (timestampNow = Date.now()),
    // SYS-014: the measurement's own moment, and how old the measured index
    // already was. Computed from the SAME `status`/`timestampNow` the rest of the
    // report uses, so a consumer cannot re-derive a different answer (§0.8b).
    measurement: (() => {
      const indexWrittenAt =
        typeof status?.last_full_index === "number" ? status.last_full_index
          : typeof status?.last_incremental_index === "number" ? status.last_incremental_index
            : null
      const indexAgeMs = indexWrittenAt !== null ? Math.max(0, timestampNow - indexWrittenAt) : null
      return {
        takenAt: timestampNow,
        indexWrittenAt,
        indexAgeMs,
        driftCaveat: indexAgeMs === null
          ? null
          : `this report was computed ${Math.round(indexAgeMs / 1000)}s after the index it describes was last written — the counts are a census of the INDEX at that moment, not of the tree now. A source file edited since then is invisible here (freshness is a separate, sampled check), and any before/after comparison must name this moment.`,
      }
    })(),
    counts: { files, symbols, relationships, imports, syntaxErrors, recordedParseFailures, declaredDialectParseWarnings, unexplainedParseFailures, syntaxErrorFiles },
    indexStatus: {
      lastFullIndex: status?.last_full_index ?? null,
      lastIncrementalIndex: status?.last_incremental_index ?? null,
      indexedFiles: status?.indexed_files ?? null,
      // the walk-vs-write shortfall, exposed as data. A consumer can
      // branch on this without parsing a warning message.
      totalFilesDiscovered: recordedTotal,
      indexShortfall: indexShortfall ? indexShortfall.missing : 0,
      runUnchangedFiles,
      // HLTH-003: `isIncomplete` was `indexShortfall !== null` — the RAW gap,
      // which ignores the deliberate-skip distinction derived 250 lines above.
      // So a run that skipped one oversize file by rule (and recorded that skip)
      // derived `derivedStatus: "complete"`, pushed only the warning-severity
      // SKIPPED_FILES finding whose own text says "this is not a lost write",
      // and then printed "INCOMPLETE" on the index: line beside it. Measured on
      // a 10-file fixture: derivedStatus=complete, isIncomplete=true,
      // shortfallCause=deliberate-skip, printsINCOMPLETE=true.
      //
      // The report already contains the answer — `completeness.derivedStatus` is
      // computed from the UNEXPLAINED remainder, which is the only thing that can
      // make the index's completeness claim false (see deriveIndexCompleteness's
      // banner). This is now the same predicate, not a second opinion about it.
      isIncomplete: completeness.derivedStatus === "incomplete",
      indexingVersion: status?.indexing_version ?? null,
      status: status?.status ?? null,
      derivedStatus: completeness.derivedStatus,
      statusContradicted: completeness.storedStatusContradicted,
      runSkippedFiles,
      runErrorFiles,
      unexplainedShortfall: completeness.unexplainedShortfall,
      shortfallCause: completeness.shortfallCause,
      errors: indexingErrors,
      recordPresent: statusRecordPresent,
      // W11: `derivedStatus` is a FILE-COUNT verdict. Saying `complete` beside
      // `errors=64` is not a contradiction, but it IS an unexplained juxtaposition
      // unless the two are labelled as measuring different things — which is what
      // this field does, and what the header line now also states in words.
      errorsIgnoreCompleteness: {
        completeWithErrors: completeness.derivedStatus === "complete" && indexingErrors.length > 0,
        errorCount: indexingErrors.length,
        rule: "derivedStatus counts FILES WRITTEN, not parse success: a file whose parse failed is still recorded as indexed, so `complete` + errors is a possible and meaningful state. The error count is the independent second signal — read both.",
      },
    },
    performanceStats: { schemaVersion: performanceStats?.schemaVersion ?? null, runs: perfRuns, latestRun: latestPerfRun },
    crossLanguage: crossLanguageEvidence,
    // `mode` reports what was ACTUALLY checked, not what was asked
    // for. A caller passing sampleSize >= the file count gets every file, and
    // saying "sampled" about a complete check is the mirror image of the bug
    // this replaced. `isComplete` lets a JSON consumer refuse to read an
    // estimate as a census.
    freshness: {
      mode: fileRows.length >= files ? "complete" : "sampled",
      requestedMode: freshnessMode,
      checked: fileRows.length,
      total: files,
      fresh, stale, missing,
      staleFiles, missingFiles,
      unresolved,
      isComplete: fileRows.length >= files,
      // HLTH-004: computed with the SAME Wilson function the text renderer
      // uses, so the number a JSON consumer reads and the number the text
      // prints cannot drift apart.
      sampleInterval: fileRows.length >= files
        ? null
        : (() => {
            const n = fileRows.length
            const p = n > 0 ? stale / n : 0
            const z = 1.96
            const z2 = z * z
            const denom = 1 + z2 / n
            const centre = p + z2 / (2 * n)
            const margin = z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))
            return {
              staleRate: p,
              staleLow: Math.max(0, (centre - margin) / denom),
              staleHigh: Math.min(1, (centre + margin) / denom),
              z,
              method: "wilson-95" as const,
            }
          })(),
      reasons: {
        byKind: reasonCounts,
        freshVerifiedByContent: reasonCounts["hash-match"],
        freshVerifiedByMetadata: reasonCounts["metadata-fast-path"],
        isSample: fileRows.length < files,
      },
    },
    embeddings: {
      total: embeddingTotal,
      // SEM-2: rows in the table that NO read path can use (retired `tfidf-v1` sparse
      // entries). Reported beside `total` rather than dropped, so a reader can see why the
      // table may be larger than the usable population instead of being left to guess.
      unreadableRows: unreadableEmbeddingRows,
      embeddedEntities,
      symbolCoveragePercent: symbols > 0 ? Math.round((embeddedEntities / symbols) * 1000) / 10 : 0,
      // Two measurements that were one number before: library-wide coverage
      // (every stored vector) and the configured model space's coverage. The
      // second decides whether bb_ask can answer semantically; the first is what
      // the summary line always meant.
      library: { embedded: embeddedEntities, symbols, percent: symbols > 0 ? Math.round((embeddedEntities / symbols) * 1000) / 10 : 0 },
      configured: embeddingPlan && embeddingPlan.configuredModel
        ? {
            model: embeddingPlan.configuredModel,
            embedded: embeddingPlan.configuredSpace?.entities ?? 0,
            symbols: embeddingPlan.symbolCount,
            percent: Math.round(embeddingPlan.configuredCoverage * 1000) / 10,
            pendingBackfill: embeddingPlan.pendingBackfill,
            fallbackSpace: embeddingPlan.fallbackDeclared ? embeddingPlan.compareModel : null,
          }
        : null,
      spaces: embeddingSpaces,
      lastRun: lastEmbedOutcome,
      models: modelRows.map((row) => ({ model: row.model, count: Number(row.c), dimensions: String(row.dims ?? "").split(",").filter(Boolean).map(Number) })),
      // the percentage above is a ratio of two counts, and what it
      // measures is narrower than the label admits. On this repo: 4,569
      // function + 2,836 class + 1,838 method + 652 interface = 9,895 embedded
      // entities against 45,018 symbols = "22%". All 9,895 are real
      // brain_symbol rows (0 orphans), so the arithmetic is sound — but 22% is
      // the share of the corpus made of the four kinds the embedder supports,
      // not the share of the corpus that is semantically searchable. The other
      // kinds are not partially covered; they are not attempted at all, and
      // that is a fact the reader could not see.
      embeddedByEntityType: entityTypeRows.map((row) => ({ entityType: String(row.entity_type), count: Number(row.c) })),
      // HLTH-011, part two: GATED ON VERBOSE, like the two aggregates either
      // side of it.
      //
      // The field is documented "Verbose output only". The first fix added a
      // SECOND correlated EXISTS to the query — "no embedded symbol of this
      // kind" — which is the same per-symbol probe the banner above measures at
      // ~10ms/symbol when the wrong index is chosen. Left ungated it ran on every
      // DEFAULT call, and on this repo's 262,907-symbol SampleApp index a default
      // `bb_health` stopped completing inside 240 s. The CLI, whose provider is
      // the same code, went from 5 s to timing out: I introduced a performance
      // regression while fixing a correctness defect, and only a timing check
      // against the big corpus caught it.
      //
      // Both neighbours are already gated (`entityTypeRows` above, the
      // `embeddedByLanguage` join below), so the field's contract and the code
      // now agree: a default call does not pay for it.
      unembeddedKinds: options.verbose === true ? kindsWithNoEmbeddings(raw, projectId) : [],
      // the join. `searchablePercent` is the share of that language's
      // symbols a semantic query can reach at all; a language at 0% is invisible
      // to bb_ask no matter how healthy the project looks overall.
      byLanguage: embeddedByLanguage,
    },
    schema: { version: schema?.version ?? null, migration: schema?.migration_name ?? null, tables: tableCount },
    // `parserStatus` was typed `"available" | "unknown"`, hardcoded to
    // "unknown", and read by no code path in any mode. A field that cannot
    // vary and is never printed is not a measurement; it is a claim in a type.
    runtime: { runtime: typeof Bun !== "undefined" ? "bun" : "node", version: process.version, database: (raw as any).driver ?? "sqlite" },
    timing,
    unindexed,
    scope,
    pathChecks,
    integrity, analysisRuns, refresh,
    // HLTH-001: the report's own honest word, derived from the SAME predicate
    // the tool result uses. On a default call `integrity` is null → the status
    // is `undetermined`, which is the whole point: the report says it does not
    // know, instead of the tool result saying `true`.
    ...deriveReportHealth(integrity, warnings),
    effectiveConfig,
    embeddingChain,
    languages: languageRows,
    verbose: options.verbose === true,
    warnings,
  }
}

/**
 * a bounded, counted rendering of a file list.
 *
 * The verbose contract printed every stale path on ONE line with no cap. Proven
 * on a 300-file fixture with all 300 stale: that single line was 3,911 chars of
 * comma-separated paths, with no count, no cap, and nothing saying more existed.
 * A line that grows with the repository is a line that eventually does not fit
 * the reader — and a silently truncated list is worse than an absent one,
 * because it looks complete.
 */
function renderFileList(label: string, files: string[], cap = 20): string {
  if (files.length === 0) return `${label}: none`
  if (files.length <= cap) return `${label}: ${files.join(", ")}`
  return `${label}: ${files.length} total, first ${cap}: ${files.slice(0, cap).join(", ")} — use freshness="complete" and read freshness.staleFiles in the JSON for the rest`
}

/**
 * this call's cost, with the phases that were non-zero.
 *
 * Zero-valued phases are omitted rather than printed as `integrity=0ms`, so a
 * warm default call reads as one short line and a slow one shows where the time
 * went. The phases are measurements, not a decomposition of the total: the
 * database open and option handling sit between them, so the parts can sum to
 * less than the whole and the `total=` prefix keeps that from reading as an
 * error.
 */
function renderTiming(t: UnifiedHealthReport["timing"]): string {
  const parts: string[] = []
  if (t.refreshMs) parts.push(`refresh=${t.refreshMs}ms`)
  if (t.integrityMs) parts.push(`integrity=${t.integrityMs}ms`)
  if (t.unindexedMs) parts.push(`unindexed-walk=${t.unindexedMs}ms`)
  if (t.freshnessMs) parts.push(`freshness=${t.freshnessMs}ms`)
  if (t.aggregatesMs) parts.push(`aggregates=${t.aggregatesMs}ms`)
  return `total=${t.totalMs}ms${parts.length ? ` (${parts.join(" ")})` : ""}`
}

/**
 * the first sentence of a check's own text.
 *
 * Integrity descriptions and remediations are written as prose for a human
 * reading a terminal, and several run to three sentences — the orphan-owner
 * remediation in particular explains at length why the obvious repair does not
 * work. Inlining them whole would put a paragraph on every failing check. The
 * first sentence carries the instruction ("Re-index the affected files"); the
 * rest is context, and it is still there in `integrity.checks[]`.
 *
 * Splits on a full stop followed by whitespace or end, so a decimal point or a
 * path like `bb index <dir>.` is not mistaken for a sentence end.
 *
 * EXPORTED because it is the unit under test. `verify-actionability` asserted
 * this behaviour by looking for a decimal on whichever check happened to fail on
 * a fixture, which made the gate depend on a measured ratio and flake (3 green /
 * 1 red across four identical runs). A renderer's contract is tested by calling
 * it, so the function is reachable; the gate now drives it directly.
 */
export function firstSentence(text: string): string {
  const trimmed = text.trim()
  let cut = trimmed.length
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i]
    if (ch !== "." && ch !== "!" && ch !== "?") continue
    const next = trimmed[i + 1]
    if (next === undefined || next === " " || next === "\t" || next === "\n" || next === "\r") { cut = i + 1; break }
  }
  let out = ""
  let inSpace = false
  for (let i = 0; i < cut; i++) {
    const ch = trimmed[i]
    const space = ch === " " || ch === "\t" || ch === "\n" || ch === "\r"
    if (space) { if (!inSpace) out += " "; inSpace = true } else { out += ch; inSpace = false }
  }
  return out.length > 400 ? `${out.slice(0, 397)}…` : out
}

/**
 * .R: the reason mix, with the limitation stated at the point of use.
 *
 * The limitation is not decoration. `metadata-fast-path` reaches "fresh"
 * without reading the file, so a same-size edit that preserves the mtime is
 * reported fresh — the same trade-off git's stat-cache makes, documented in
 * `fileUnchangedSince`. Publishing that number without publishing the caveat
 * would be publishing a count whose error bound is invisible, which is the
 * defect class this whole report exists to remove. The caveat is therefore part
 * of the LINE, not a comment in the source.
 */
/**
 * HLTH-001: the ONE rendering of the three-state health answer.
 *
 * The word is upper-cased because this line is a verdict, not a field dump —
 * a reader skimming the head of a report must not be able to miss
 * `UNDETERMINED` the way `healthy: true` could be missed (it could not, but the
 * point is that `true` was never justified in the first place). `unhealthy`
 * carries its measured reason inline, because an error-severity finding always
 * has one and a reader should not have to scan down to the `error:` lines to
 * find out what it is.
 */
function renderHealthStatus(report: UnifiedHealthReport): string {
  if (report.healthStatus === "undetermined") {
    return `UNDETERMINED — ${report.healthUndeterminedBecause ?? "no integrity verdict exists for this store"}`
  }
  if (report.healthStatus === "unhealthy") {
    const first = report.warnings.find((w) => w.severity === "error")
    return `UNHEALTHY${first ? ` — ${first.code}: ${firstSentence(first.message)}` : ""}`
  }
  return "healthy — every scored integrity check passed (no error-severity finding)"
}

function renderReasonMix(f: UnifiedHealthReport["freshness"]): string {
  const r = f.reasons.byKind
  const parts: string[] = []
  if (r["hash-match"]) parts.push(`${r["hash-match"]} fresh by content hash`)
  if (r["metadata-fast-path"]) parts.push(`${r["metadata-fast-path"]} fresh by mtime+size only (file not read — a same-size edit preserving the mtime reads as fresh)`)
  if (r["hash-differs"]) parts.push(`${r["hash-differs"]} stale: content changed (reindex these)`)
  if (r["file-gone"]) parts.push(`${r["file-gone"]} missing: deleted from disk (a refresh prunes them)`)
  if (r.unreadable) parts.push(`${r.unreadable} missing: unreadable (permissions or a non-file — these will fail every read)`)
  if (r["no-row"]) parts.push(`${r["no-row"]} missing: no index row for the id`)
  if (f.unresolved) parts.push(`${f.unresolved} unclassified`)
  if (!parts.length) return "nothing checked"
  return `${parts.join("; ")}${f.reasons.isSample ? ` — over the ${f.checked}-file SAMPLE, not the project` : ""}`
}

export function formatUnifiedHealth(report: UnifiedHealthReport): string {
  const c = report.counts, f = report.freshness, e = report.embeddings
  // brain_index_status counters describe the last index RUN. When they are
  // smaller than the file count the index holds, label them so the line cannot
  // be read as "the index has N files" (or as a shortfall of it).
  const lastRunCountersOnly = report.indexStatus.totalFilesDiscovered !== null && report.indexStatus.totalFilesDiscovered < report.counts.files
  // .D: when a scoped question was asked, the SCOPED answer comes FIRST and
  // everything after it is labelled project-wide. A caller reading top-down
  // cannot reach a 3-file verdict and then read `files=1654` as part of it.
  const pre: string[] = []
  if (report.scope && report.pathChecks) {
    pre.push(`SCOPED ANSWER for ${report.pathChecks.length} path(s) you named — everything below this block is PROJECT-WIDE:`)
    for (const p of report.pathChecks) {
      const bare = p.status === "gone" || p.status === "not-indexed" || p.status === "absent"
      const detail = [bare ? null : `${p.symbols} symbol(s)`, p.language, p.verifiedBy ? `verified by ${p.verifiedBy}` : null].filter(Boolean).join(", ")
      // "gone" is documented as "indexed but deleted from disk". An unreadable
      // file still exists, so the state word is qualified rather than printed as
      // a deletion — the two need different fixes (a refresh vs. permissions).
      const stateWord = p.status === "gone" && p.reason === "unreadable" ? "gone?" : p.status
      const goneNote = p.status === "gone" && p.reason === "unreadable" ? " (exists but could not be read — not deleted)" : ""
      pre.push(`  ${stateWord.padEnd(12)} ${p.path}${detail ? ` — ${detail}` : ""}${bare ? ` — ${p.reason}${goneNote}` : ""}`)
    }
    if (report.scope.refused.length) pre.push(`  REFUSED (not checked): ${report.scope.refused.map((r) => `${r.requested} — ${r.reason}`).join("; ")}`)
    pre.push("")
  }
  // ── HLTH-004: a sample's project total is an INTERVAL, not a point ────────
  //
  // The report printed `~117 of 7773 estimated` — a single number, from 3 stale
  // out of 200 checked — directly beside a census-shaped line and under a doc
  // sentence calling the same figure "a LOWER BOUND". Three descriptions of one
  // number, and the point estimate is the one that reads as a measurement. The
  // sampling is sound (hash-ranked, deterministic, order-independent); what was
  // missing is the ERROR that a 200-of-7773 sample necessarily carries.
  //
  // The interval is a Wilson score interval, not the textbook normal
  // approximation, because the normal form is wrong exactly where this matters:
  // small counts. At 3/200 it is close, but at 0/200 the normal form collapses to
  // a zero-width interval ([0, 0]) and claims a census-level certainty from a
  // 2.5%-of-corpus sample. Wilson stays honest at the boundary and is the
  // standard choice for a binomial proportion.
  //
  // 95% (z = 1.96) is stated in the output so the reader does not have to guess.
  const wilsonInterval = (successes: number, n: number, z = 1.96): { low: number; high: number } => {
    if (n <= 0) return { low: 0, high: 0 }
    const p = successes / n
    const z2 = z * z
    const denom = 1 + z2 / n
    const centre = p + z2 / (2 * n)
    const margin = z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))
    return {
      low: Math.max(0, (centre - margin) / denom),
      high: Math.min(1, (centre + margin) / denom),
    }
  }
  // the freshness line is the one number a caller acts on, so it now
  // names the coverage. A sample of 200 of 1,654 printed as
  // "158 fresh / 42 stale / 0 missing (200/1654, sampled)" could be read as
  // "the project is 158/42" — it is 158 of 200 CHECKED, and the project total
  // is at least that stale. `~N of M stale (extrapolated)` is stated as an
  // estimate; a complete check states an exact count and says so.
  const staleIsEstimate = !f.isComplete
  // The measured RATE is always printed; the project total is only printed as an
  // interval, and only when the sample is a small share of the corpus would the
  // interval be wide enough to be worth the reader's attention. Both bounds are
  // rounded OUTWARD, so the printed interval is a superset of the computed one
  // and can never understate the uncertainty.
  const staleRate = f.checked > 0 ? f.stale / f.checked : 0
  const staleCi = wilsonInterval(f.stale, f.checked)
  const ratePct = Math.round(staleRate * 1000) / 10
  const loPct = Math.floor(staleCi.low * 1000) / 10
  const hiPct = Math.ceil(staleCi.high * 1000) / 10
  const staleShown = staleIsEstimate
    ? `${f.stale} of ${f.checked} sampled stale (${ratePct}%; 95% CI ${loPct}–${hiPct}% ≈ ${Math.floor(staleCi.low * f.total)}–${Math.ceil(staleCi.high * f.total)} of ${f.total})`
    : `${f.stale} of ${f.total} stale`
  // ══ IDX-013: ONE derivation, read by BOTH the count line and the status line ══
  //
  // The count line and the status line are two statements about the same store,
  // and they were only ever reconciled by the reader. Here is the single
  // expression that says whether they describe the same population; both lines
  // consult it, so neither can be qualified in a way the other contradicts
  // (§0.8b: never let two consumers re-derive the same fact independently).
  //
  // It is `null` when the two agree — the common, correct case, which must print
  // exactly as it always did. It is a QUALIFIER only when they disagree.
  const populationQualifier = (() => {
    const recorded = report.indexStatus.indexedFiles
    if (!report.indexStatus.recordPresent || recorded === null) return null
    if (recorded > c.files && c.files > 0) {
      return `a census of the ${c.files} file(s) the index HOLDS — the stored record claims ${recorded} written, ${recorded - c.files} more than exist (see INDEX_POPULATION_MISMATCH)`
    }
    if (report.indexStatus.status === "partial") {
      return `a census of the ${c.files} file(s) written so far, NOT the project — the indexer recorded status="partial" (see INDEX_STATUS_PARTIAL)`
    }
    return null
  })()
  const lines = [
    `project: ${report.projectPath}`,
    `projectId: ${report.projectId}`,
    // HLTH-001: the head-line answer, on the DEFAULT output, in all three
    // states. It is placed here because it is what an agent calls this tool to
    // find out, and the previous shapes disagreed with each other: the tool
    // result said `healthy:true` while this text said nothing, and the same
    // store under `integrity:true` said `broken`. One store, one word.
    `health: ${renderHealthStatus(report)}`,
    `files=${c.files} symbols=${c.symbols} relationships=${c.relationships} imports=${c.imports} syntaxErrors=${c.syntaxErrors}${populationQualifier ? ` — ${populationQualifier}` : ""}`,
    `freshness: ${f.fresh} fresh / ${staleShown} / ${f.missing} missing (${f.checked}/${f.total} checked, ${f.mode}${f.mode === "sampled" ? " — SAMPLE, not a census" : ""})`,
    // .R: the breakdown is in the DEFAULT output, not verbose, because the
    // defect is that "215 stale" is not actionable. "stale" is three conditions
    // with three different fixes, and a caller who has to opt in to learn which
    // one they have will not learn it.
    //
    // The two fresh kinds are named apart because they are different claims:
    // `hash-match` read the bytes, `metadata-fast-path` accepted an mtime+size
    // match and never opened the file. Collapsing them into "fresh" hides the
    // error bound of the whole verdict.
    `freshness why: ${renderReasonMix(f)}`,
    // the percentage is a ratio of two counts, so the two counts and
    // what they divide are all named. "22% symbol coverage" alone reads as
    // "22% of my code is semantically searchable"; 9,895 of 45,018 says the
    // share of the corpus that consists of the four kinds the embedder writes.
    // Two spaces, named: library-wide coverage (what the summary always meant) and
    // the configured model's space (what decides whether bb_ask can answer
    // semantically). On a mixed-model index they diverge sharply, so printing one
    // percentage let a reader take 42.9% as "the configured model works" when its
    // space held 1/55,785 vectors. Pending backfill is declared here, not implied.
    `embeddings: ${e.total} rows / ${e.embeddedEntities} entities / ${e.symbolCoveragePercent}% of symbols (library-wide, ${e.library.embedded}/${e.library.symbols} across ${e.spaces.length} space(s))${e.configured ? ` · configured ${e.configured.model}: ${e.configured.percent}% (${e.configured.embedded}/${e.configured.symbols})${e.configured.pendingBackfill ? " — BACKFILL PENDING" : ""}` : ""}${e.lastRun ? ` · last run: ${e.lastRun.embedded} embedded${e.lastRun.failed ? `, ${e.lastRun.failed} failed` : ""}${e.lastRun.invalid ? `, ${e.lastRun.invalid} invalid` : ""}${e.lastRun.dropped ? `, ${e.lastRun.dropped} dropped (queue cap)` : ""}${e.lastRun.rejected ? `, ${e.lastRun.rejected} refused by content safety` : ""}${e.lastRun.at ? ` (at ${new Date(e.lastRun.at).toISOString().slice(0, 16).replace("T", " ")}Z; the LIVE coverage above is ${e.configured ? `${e.configured.embedded}/${e.configured.symbols}` : "n/a"})` : " (run timestamp not recorded — treat the count as the last persisted run, not a live one)"}` : ""}`,
    `models: ${e.models.map((model) => `${model.model}:${model.count}[${model.dimensions.join(",")}]`).join(" ") || "none"}`,
    // CROSS-LANGUAGE EVIDENCE, and why it prints even when it is zero.
    //
    // The zero that started all of this (`is_cross_language = 1` on 0 of
    // 1,577,443 edges) was produced by a write that never executed, and every
    // read surface reported it as a clean result under `status: complete`. So the
    // line names the PHASE's state next to the count, and an unavailable phase
    // prints as unavailable rather than as a zero:
    //
    //   ok           "N evidenced edge(s) [mechanism=count …]" — a measurement
    //   failed       "UNAVAILABLE: <reason>" — could not compute
    //   skipped      "NOT RUN: <reason>" — an earlier run's number
    //   unrecorded   "UNRECORDED" — no run has recorded an outcome
    report.crossLanguage
      ? `cross-language: ${
          report.crossLanguage.status === "ok"
            ? `${report.crossLanguage.flaggedEdges} evidenced edge(s) — a stored mechanism justifies each one`
            : report.crossLanguage.status === "failed"
              ? `UNAVAILABLE (${report.crossLanguage.reason ?? "phase failed"}) — a zero here would mean "could not compute", not "none exist"`
              : report.crossLanguage.status === "skipped"
                ? `NOT RUN in the last derived pass (${report.crossLanguage.reason ?? "no reason recorded"}) — the flagged count describes an earlier run`
                : `UNRECORDED — no run has recorded a cross-language phase outcome; the flagged count is not a measurement`
        } (${report.crossLanguage.flaggedEdges} flagged edge(s) in the store)`
      : "cross-language: UNRECORDED — no cross-language phase has ever run for this project",
    `schema: ${report.schema.version ?? "unknown"} (${report.schema.migration ?? "no migration record"}), ${report.schema.tables} tables`,
    // `indexedFiles=0 errors=0` for a project with no status record is
    // two zeros that are not measurements. Absence now prints as absence, so
    // the line cannot be read as a healthy zero next to files=1654.
    // a recorded shortfall prints as INCOMPLETE, so a half-built index
    // cannot be skimmed as a normal one.
    // The status printed here is DERIVED from every completion cause, never the
    // stored field alone: a shortfall can be a deliberate size-tier skip (which a
    // rebuild repeats) or a lost write (which a rebuild fixes), and the stored
    // `status` field cannot tell them apart — it says "complete" for both when no
    // parse error was recorded (measured: bettercap 1972/1973 + status=complete).
    // The stored value is still shown, but labelled as the record it is, so
    // `status=complete` can never print as this tool's verdict beside an
    // INCOMPLETE count.
    `index: version=${report.indexStatus.indexingVersion ?? "unrecorded"} indexedFiles=${report.indexStatus.indexedFiles ?? "unrecorded"}/${report.indexStatus.totalFilesDiscovered ?? "unrecorded"}${report.indexStatus.isIncomplete ? ` — INCOMPLETE, ${report.indexStatus.indexShortfall} file(s) found by the walk were never written (${report.indexStatus.shortfallCause === "deliberate-skip" ? "deliberate skip; force will not fix it" : report.indexStatus.shortfallCause === "mixed" ? `${report.indexStatus.unexplainedShortfall} unexplained + deliberate skips` : "write/parse loss; a rebuild can fix it"})` : ""}${lastRunCountersOnly ? " (last-run counters, not an index total)" : ""} status=${report.indexStatus.derivedStatus}${report.indexStatus.statusContradicted ? ` (recordedStatus=${report.indexStatus.status ?? "unrecorded"} contradicts the counts)` : ""} errors=${report.indexStatus.recordPresent ? report.indexStatus.errors.length : "unrecorded"}${report.indexStatus.recordPresent ? "" : " (no brain_index_status row for this project)"}${report.indexStatus.recordPresent && report.indexStatus.errors.length > 0 && report.indexStatus.derivedStatus === "complete" ? ` — NOT a contradiction: status counts FILES WRITTEN (all ${report.indexStatus.indexedFiles ?? "?"} were), errors counts files whose PARSE failed (${report.indexStatus.errors.length} were recorded and their content is missing from the index). Two different measurements; read both.` : ""}${populationQualifier ? ` — THE TWO POPULATIONS DIFFER: the counters above are the RECORD's (${report.indexStatus.indexedFiles ?? "?"} written); the counts on the files= line are what the store HOLDS (${c.files}).` : ""}`,
    // The last INDEX RUN, labelled as such: this is not the cost of the call you
    // just made, and the two were previously on adjacent lines under a bare
    // `perf:` with nothing to say which was which.
    `index run: schemaVersion=${report.performanceStats.schemaVersion ?? "none"} runs=${report.performanceStats.runs.length} latestWallMs=${report.performanceStats.latestRun?.phases?.totalWallMs ?? "n/a"} (the last INDEX RUN, not this call)`,
    // this call, measured. `total` is the number to act on; the phases
    // explain it, and are named only when non-zero so a warm call stays short.
    `this call: ${renderTiming(report.timing)}`,
    // SYS-014: WHEN this measurement was taken, and how far the index it measured
    // had already drifted from the tree. Without this line a count is a number
    // with no clock, and a before/after pair spanning a reindex silently becomes
    // a false finding — the exact way a live corpus invalidates measurements.
    //
    // It prints in BOTH cases: with an age it states the age and what it means;
    // with no recorded index time it says the age is unknown rather than printing
    // 0, because "unknown" and "just written" are different facts.
    `measured: ${new Date(report.measurement.takenAt).toISOString().replace("T", " ").slice(0, 19)}Z${report.measurement.indexWrittenAt !== null ? ` — the index it describes was last written ${Math.round((report.measurement.indexAgeMs ?? 0) / 1000)}s earlier${report.measurement.indexAgeMs !== null && report.measurement.indexAgeMs >= 60000 ? " (STALE-AGE: a source change since then is invisible to every count here; freshness is the separate check)" : ""}` : " — the store records no index write time, so how old the measured index already was is UNKNOWN (not zero)"}. Quote this moment with any figure taken from this report.`,
    `runtime: ${report.runtime.runtime} ${report.runtime.version} / ${report.runtime.database}`,
  ]
  if (report.refresh.requested) {
    const d = report.refresh.derived
    const dNote = d === "deferred" ? " — derived data DEFERRED; run: bb index --post" : d === "bounded" ? " (bounded pass)" : d === "full" ? " (full pass)" : d === "skipped-unchanged" ? " (unchanged — derived data still consistent)" : ""
    lines.push(`refresh: ${report.refresh.completed ? "completed" : report.refresh.wait ? "failed" : "started (pending)"} force=${report.refresh.force} wait=${report.refresh.wait} durationMs=${report.refresh.durationMs} derived=${d ?? "n/a (pending/failed)"}${dNote}`)
  }
  // `runs` is a COUNT(*) now, so the number is the project's total
  // rather than the length of a 100-row page. The suffix is kept for readers
  // that want to know which method produced it.
  // .C: named in the DEFAULT output when it was asked for, because "is my  // index complete?" is the question and this is its answer. The population is
  // stated on the same line so the number cannot be over-read as "files missing
  // from the project" — it is "files the indexer would index, and does not have".
  if (report.unindexed) {
    lines.push(report.unindexed.unindexedCount > 0
      ? `unindexed: ${report.unindexed.unindexedCount} file(s) on disk that the indexer would index are NOT in the index (${report.unindexed.eligibleOnDisk} eligible on disk, ${report.unindexed.indexed} indexed) — e.g. ${report.unindexed.unindexedFiles.slice(0, 3).join(", ")}${report.unindexed.unindexedCount > 3 ? `, +${report.unindexed.unindexedCount - 3} more` : ""}`
      : `unindexed: none — all ${report.unindexed.eligibleOnDisk} indexable file(s) on disk are in the index (excludes files the indexer skips by rule: gitignored, node_modules, unsupported extension, >5MB)`)
  } else if (report.warnings.some((w) => w.code === "UNINDEXED_SCAN_FAILED")) {
    // The one case that must never read as a clean bill: the scan did not run to
    // completion, so completeness is UNKNOWN rather than verified.
    lines.push("unindexed: UNKNOWN — the scan failed, so index completeness is NOT verified")
  }
  if (report.analysisRuns) lines.push(`analysis: ${report.analysisRuns.runs} runs / ${report.analysisRuns.findings} findings (both are full-table counts, not page lengths)`)
  if (report.integrity) {
    const s = report.integrity.summary
    lines.push(`integrity: ${report.integrity.overallHealth}% (${s.error} errors, ${s.warn} warnings, ${s.scored} scored + ${s.informational} informational checks)`)
    // the one-liner used to be "integrity: 92% (0 warnings, 1 errors)",
    // which is not actionable — an agent reading the TEXT form cannot tell
    // WHICH check failed, and the names were only in the JSON. The answer to
    // that was "run bb_health(integrity=true) for details", a loop that costs a
    // second 13-check battery to learn one fact.
    //
    // The check's own remediation string is carried too, because a name says
    // what is wrong and a remediation says what to do about it — and half of
    // them are not guessable from the name ("Orphan Owner References" does not
    // suggest that a --force rebuild is documented NOT to fix it).
    //
    // Bounded, and bounded in the direction that matters: the healthy case adds
    // nothing at all, and a pathological project caps at 3 named checks with a
    // count of the rest.
    const failing = report.integrity.checks.filter((c) => c.status !== "ok")
    for (const c of failing.slice(0, 3)) {
      const fix = c.remediation ? ` -> ${firstSentence(c.remediation)}` : ""
      lines.push(`  ${c.status.toUpperCase().padEnd(5)} ${c.name}: ${firstSentence(c.description)}${fix}`)
    }
    if (failing.length > 3) lines.push(`  … and ${failing.length - 3} more non-ok check(s); read integrity.checks[] in the JSON for the full set`)
  }
  // effective embedding config with per-field source (verbose only).
  // The line below is byte-compatible with what script/m40/verify-a8-config.ts
  // asserts on; the chain is ADDED after it rather than folded into it, so that
  // gate keeps pinning the precedence surface it was written for.
  if (report.verbose && report.effectiveConfig) {
    const ec = report.effectiveConfig
    lines.push(`embedding config: ${ec.configured ? "remote provider" : "not configured (local/tfidf fallback)"} — base-url=${ec.baseURL} (source: ${ec.sources.baseURL}), model=${ec.model} (source: ${ec.sources.model}), api-key source: ${ec.sources.apiKey}${ec.configured ? "" : ""}`)
    lines.push(`embedding precedence: env BB_EMBEDDING_* > config file (BB_CONFIG_FILE > bb.json > config.json) > default`)
    // The same chain `bb doctor` and `bb setup show` print, so a user who runs
    // `bb health --verbose` to check embeddings is not told a different story
    // than the one `bb doctor` just gave them.
    if (report.embeddingChain) {
      // THE SAME VERDICT EVERY OTHER SURFACE PRINTS.
      //
      // This line used to be `disabled ? "…" : remoteReady ? "remote ready" : "remote
      // NOT usable"` — a two-state ternary over a six-cause diagnosis. MEASURED
      // (validation/tools/bb_health/work/sweep2/chain-verdict-divergence.mts):
      // for six distinct not-ready causes — auth rejected 401/403, provider
      // timed out, rate limited 429, endpoint/model not found 404, no key at
      // all, configured-but-unreachable — bb_health printed ONE sentence,
      // "remote NOT usable", while `embeddingChainVerdict()` names FIVE, each
      // with the fix that applies. So the tool an operator reaches for first was
      // the only surface that sent all six to the same place.
      //
      // That collapse is exactly what embeddingChainVerdict() exists to prevent:
      // its own banner says reporting an auth failure as "not reachable" "would
      // send the user to check their network for a rejected key". `bb doctor`,
      // `bb setup show` and the CLI all call it; bb_health was the exception, so
      // a user comparing the two commands got two different stories about one
      // provider — the SYS-024 shape.
      //
      // `report.embeddingChain` is already a full EmbeddingDiagnosis, so this is
      // the shared derivation applied, not a second implementation of it (§0.8b).
      lines.push(`embedding chain: ${embeddingChainVerdict(report.embeddingChain)}`)
      for (const line of renderChainSummary(report.embeddingChain)) lines.push(line)
      for (const p of report.embeddingChain.problems.filter((x) => !x.message.startsWith("No embedding provider is configured"))) {
        lines.push(`embedding problem: ${p.envVar ? `${p.envVar}: ` : ""}${p.message}`)
      }
      for (const f of report.embeddingChain.observedFailures) {
        lines.push(`embedding failure: ${f.status} ${f.kind} from ${f.baseURL} — ${f.advice}`)
      }
      if (report.embeddingChain.tierOrderDisagreement) {
        lines.push(`embedding warning: ${report.embeddingChain.tierOrderDisagreement.detail}`)
      }
    }
  }
  // Verbose sections: per-language breakdown and stale/missing file names — the
  // advertised verbose contract. Omitted entirely unless verbose=true.
  if (report.verbose) {
    if (report.languages.length) lines.push(`languages: ${report.languages.map((l) => `${l.language}:${l.files}f/${l.symbols}s`).join(" ")}`)
    // the join of the two censuses, and the number a caller actually
    // needs before choosing what to ask a semantic question about. A language
    // at 0% is unreachable by bb_ask however healthy the project total reads.
    const byLang = report.embeddings.byLanguage.filter((l) => l.symbols > 0)
    if (byLang.length) {
      lines.push(`searchable by language: ${byLang.map((l) => `${l.language}:${l.embedded}/${l.symbols}(${l.searchablePercent}%)`).join(" ")}`)
      const dead = byLang.filter((l) => l.embedded === 0).map((l) => l.language)
      if (dead.length) lines.push(`unsearchable languages: ${dead.join(", ")} — no symbol in these has a vector, so bb_ask cannot return them`)
    }
    // which kinds were embedded and which were never attempted.
    if (report.embeddings.embeddedByEntityType.length) {
      lines.push(`embedded kinds: ${report.embeddings.embeddedByEntityType.map((k) => `${k.entityType}=${k.count}`).join(" ")}`)
    }
    if (report.embeddings.unembeddedKinds.length) {
      lines.push(`unembedded kinds: ${report.embeddings.unembeddedKinds.map((k) => `${k.kind}=${k.count}`).join(" ")} — these symbols are NOT semantically searchable (never attempted, not partially covered)`)
    }
    // counted and capped instead of one unbounded line.
    lines.push(renderFileList("stale files", report.freshness.staleFiles))
    lines.push(renderFileList("missing files", report.freshness.missingFiles))
    // HLTH-005: the SYNTAX_ERRORS warning names at most 8 paths and points here
    // for the rest — so this line has to exist, or the warning points at a place
    // the list is not. `renderFileList`'s own cap (20) applies; the JSON carries
    // `counts.syntaxErrorFiles` in full.
    if (report.counts.syntaxErrorFiles.length) {
      lines.push(renderFileList("syntax-error files", report.counts.syntaxErrorFiles))
    }
  }
  for (const warning of report.warnings) lines.push(`${warning.severity}: [${warning.code}] ${warning.message}`)
  return [...pre, ...lines].join("\n")
}
