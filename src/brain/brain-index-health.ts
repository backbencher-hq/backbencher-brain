/**
 * Brain Index Health — Integrity Validation System
 *
 * Runs a fixed battery of validation queries against the brain database to
 * detect:
  * - Null byte/line bounds that break canonical bb_edit mutations
 * - Orphan relationships (dangling source or target symbol IDs)
 * - Stale files (hash mismatch or missing from disk)
 * - Embedding coverage gaps
 * - Syntax error files that tools shouldn't operate on
 * - WAL size monitoring
 * - File/symbol/relationship count consistency
 *
 * M64.I2: the count is DERIVED, not asserted. The tool description and the
 * generated docs both said "the 12-point index health check" while the array
 * held 13 entries (checkOrphanOwners returns two). A number kept in prose that
 * the code can drift away from is a number that will be wrong again, so the
 * count now comes from `checks.length` and nothing asserts it.
 *
 * M64.I3: `overallHealth` scores SCORED checks only. "Synthetic Container
 * References" is informational by construction — it reports a by-design
 * synthetic-id population whose status is hardcoded "ok" — and counting it
 * added a constant +7.7 points to every project, so a project with a real
 * integrity failure still could not report below 93%.
 *
 * All queries are SELECT-only — no schema changes needed.
 */

import type { ProjectID } from "../project/schema"
import { BrainDatabase } from "./database"
import { selectSampleFiles } from "./freshness"
// M40.A4: static imports instead of bare require() — the latter throws
// "require is not defined" under Node ESM (tsx), breaking the integrity
// phase on every index. Dual-runtime rule: M21.D2.
import * as fs from "node:fs"
import * as crypto from "node:crypto"

// ─── Health Report Types ───────────────────────────────────────────────────

export type HealthStatus = "ok" | "warn" | "error"

export interface HealthCheck {
  name: string
  status: HealthStatus
  value: number
  total?: number
  percentage?: number
  threshold: { warn: number; error: number }
  description: string
  remediation?: string
  sample?: string[] // First few affected items for diagnosis
  /**
   * M64.I3: "informational" checks report a population for context and are
   * excluded from `overallHealth`. A check that can only ever be "ok" (its
   * status is not a function of the data) would otherwise contribute a
   * constant number of points to every project and raise the floor of the
   * score. Defaults to "scored" so an existing caller is unaffected.
   */
  kind?: "scored" | "informational"
}

/**
 * A64.V1: a per-file freshness CLASSIFICATION for the same population the disk
 * checks walked, at no extra I/O — the walk that already reads each file for
 * the hash comparison can say what it found.
 *
 * This is the fresh/stale/missing vocabulary AGENTS.md promises of the read
 * tools. It is reported here as counts WITH the sample size and whether the
 * sample covered the whole project, because a stale-rate with no denominator
 * attached is the exact failure mode the M64.I1 comment above records (an
 * unordered `LIMIT 100` extrapolated to a project total). When the caller
 * pre-resolved freshness (bb_health), these are that scan's own numbers and
 * they cover every indexed file.
 */
export interface IndexStaleness {
  fresh: number
  stale: number
  missing: number
  /** Files the resolver could not classify at all (no stored row). */
  unclassified: number
  /** How many indexed files were examined. */
  sampleSize: number
  /** Indexed files in total, so `sampleSize < total` is visible. */
  total: number
  /** True when every indexed file was examined — the counts are the project's. */
  complete: boolean
  /**
   * Where the numbers came from. "exact" = the caller's own per-file freshness
   * verdicts over the whole corpus; "sample" = this battery's deterministic
   * sample, which carries sampling error.
   */
  basis: "exact" | "sample"
  /** Files verified by reading content; the rest by mtime+size alone. */
  verifiedByContent: number
}

export interface IndexHealthReport {
  projectId: ProjectID
  timestamp: number
  /** M64.I3: ok / scoredChecks, 0-100. Informational checks do not count. */
  overallHealth: number
  /**
   * True when the caller asked for Embedding Coverage to be deferred because the embedding drain is
   * still writing vectors. The check is then ABSENT from `checks` — not passing, not failing — and the
   * caller is expected to re-run the battery after the drain. Added 2026-11-01 after a measured lie:
   * a fresh index printed `❌ Embedding Coverage: … holds no vectors, so semantic search is
   * keyword-only` while the drain was about to write 12 (and, on a real repo, 1,117) vectors.
   */
  deferredEmbeddingCoverage?: boolean
  /**
   * A64.V1: the honest summary word, derived rather than asserted. `overallHealth`
   * alone is a RATIO of checks, so a project with nothing indexed scores 92%
   * (measured: 11 of 12 checks "ok" on an empty DB — every "is this data
   * malformed?" check passes vacuously when there is no data) and a project
   * explicitly marked PARTIAL by the indexer scores the same 92%. A number like
   * that reads as a health verdict on a terminal, and it is not one.
   *
   *   "empty"    nothing is indexed. Every check is vacuously satisfied; this
   *              is the case a percentage cannot express.
   *   "broken"   at least one scored check is `error` — a real integrity fault.
   *   "degraded" warnings but no errors.
   *   "healthy"  no scored check below `ok`.
   *
   * "partial" — an index that exists but does not cover its corpus — is
   * reported as `broken` when the shortfall or the `partial` status is known,
   * because the index is not fit to answer questions about the project. The
   * distinction is carried by the "Index Completeness" check's own text.
   */
  verdict: "healthy" | "degraded" | "broken" | "empty"
  /**
   * L2: the STRUCTURAL voids — named derived surfaces that are empty (or whose producer
   * failed) while their inputs exist. These are the facts `overallHealth` and
   * `warnings[].severity` could not express before: a store whose derived phases produced
   * nothing satisfies every "is this data malformed?" check vacuously, so it scored 100%
   * and `healthy` stayed `true` (measured; docs/index-integrity/DEFECT-LEDGER.md L1-L3).
   *
   * Emitted separately from `checks` because a void is not a severity — it is a statement
   * about COVERAGE ("this surface is empty, so answers that depend on it are missing
   * data") and a caller must be able to branch on it without pattern-matching check names.
   */
  structuralVoids: Array<{
    /** The named surface, e.g. "Content Search Index", "Taint Flow Population". */
    surface: string
    /** What is missing, with the measured numbers. */
    detail: string
    /** True when the producer demonstrably ran and failed; false when it never ran. */
    producerFailed: boolean
  }>
  /** The index's own recorded status (`brain_index_status.status`), if any. */
  indexStatus: { status: string | null; totalFiles: number | null; indexedFiles: number | null; shortfall: number | null; recorded: boolean }
  staleness: IndexStaleness
  checks: HealthCheck[]
  summary: {
    ok: number
    warn: number
    error: number
    /** M64.I2/I3: derived, so no prose has to assert it. */
    total: number
    scored: number
    informational: number
  }
}

/**
 * THE ONE PREDICATE THE VERDICT USES — and the one `healthy` must read too.
 *
 * WHY THIS IS A FUNCTION AND NOT TWO LISTS. The report published a `verdict` and the
 * tool handler published a boolean `healthy`, and they were computed from DIFFERENT
 * populations:
 *
 *   verdict : `error > 0 || voidBroken`, where `error` counts EVERY scored check whose
 *             status is "error" (all 19 of them).
 *   healthy : `report.warnings.some(w => w.severity === "error") || provenVoid`, where
 *             `provenVoid` only looks at a FIVE-NAME ROSTER (the structuralVoids
 *             allowlist above).
 *
 * So an error in any of the 14 scored checks outside that roster reached `verdict` and
 * reached `healthy` by NEITHER route. Measured on the live store (2026-12-04, twice,
 * identical): `summary={"ok":14,"warn":2,"error":3,...}`, verdict=broken, and the three
 * error checks were `WAL Size`, `Relationship Phase Outcome`, `Index Completeness` — of
 * which only `Relationship Phase Outcome` is on the roster, so `WAL Size` and
 * `Index Completeness` fed neither channel. `healthy` still read `false` on that store
 * only because one error happened to land inside the roster: the masking was invisible,
 * not absent.
 *
 * Widening the roster to all 20 names would fix today and rot tomorrow — the two lists
 * would still be able to drift, which is exactly how this shipped. The fix is that
 * `healthy` is DERIVED from the same expression the verdict is, so they cannot disagree
 * by construction.
 *
 * `healthy` is defined as `verdict === "healthy"`. The two are the same question and the
 * same population; any caller that wants "is this index fit to answer questions" reads
 * one field.
 */
export function deriveVerdict(report: {
  checks: HealthCheck[]
  /** The population the report measured over: false when nothing is indexed. */
  populated: boolean
}): IndexHealthReport["verdict"] {
  if (!report.populated) return "empty"
  const scored = report.checks.filter((c) => c.kind !== "informational")
  const error = scored.filter((c) => c.status === "error").length
  const warn = scored.filter((c) => c.status === "warn").length
  // L3 is SUBSUMED here rather than re-derived: every structuralVoid with
  // producerFailed=true is by construction a scored check whose status is "error"
  // (see the roster loop above — `producerFailed: c.status === "error"`), so it is
  // already inside `error > 0`. Keeping the separate `voidBroken` term implied a
  // second, independent signal where there is only one, which is what let a reader
  // believe the roster was load-bearing for the verdict when it is not.
  return error > 0 ? "broken" : warn > 0 ? "degraded" : "healthy"
}

/**
 * `healthy` IS the verdict, not a second opinion about it.
 *
 * `healthy` means "not proven broken", which is `degraded` as well as `healthy`. A
 * warning is not a fault: a stale file or an unparseable one is a fact about a FILE,
 * and `bb health` exiting non-zero for it would make the command useless. `empty` is
 * NOT healthy — an index with nothing in it cannot answer any question, and reading
 * "no data" as "no problems" is the whole defect class this lane exists to close.
 */
export function deriveHealthy(verdict: IndexHealthReport["verdict"]): boolean {
  return verdict === "healthy" || verdict === "degraded"
}

/**
 * HLTH-001: THE ANSWER `healthy` GIVES WHEN NOTHING VALIDATED THE STORE.
 *
 * `deriveHealthy` needs a verdict, and a verdict only exists when `integrity:true`
 * ran the battery. The handler used to fall back to `true` in that case, so:
 *
 *   default call      → healthy=true   (verdict never computed)
 *   same store,
 *   integrity:true    → healthy=false  (verdict=broken)
 *
 * one store, two answers, and the reassuring one is the default. That is the
 * worst possible direction for a channel whose whole job is "may I trust this
 * index": an agent that calls the cheap form is told yes by not being told
 * anything. The fallback is not a measurement of health, it is the absence of
 * one, and the descriptor has always promised the rule unconditionally.
 *
 * So there are three states, not two, and they are named:
 *
 *   healthy       a verdict was computed and it is `healthy`/`degraded`
 *                 (a warning is a fact about a FILE, not a fault in the index —
 *                 see deriveHealthy's banner).
 *   unhealthy     a verdict was computed and it is `broken`/`empty`.
 *   undetermined  NO verdict exists. This is not "we looked and found nothing
 *                 wrong"; it is "we did not look". It is reported as `null` on
 *                 the boolean channel (a third value, so a caller that branches
 *                 on a boolean cannot silently read it as either answer) and as
 *                 the word `undetermined` on the text channel, with the cost of
 *                 resolving it.
 *
 * `deriveHealthStatus` is the ONE expression all three readers use (the tool
 * result's `healthy`, its `healthStatus`, and the report's own header line), so
 * they cannot disagree — the same reason deriveVerdict exists one screen up.
 */
export type IndexHealthStatus = "healthy" | "unhealthy" | "undetermined"

export function deriveHealthStatus(input: {
  /** The verdict, when the battery ran. `undefined`/`null` = it did not. */
  verdict: IndexHealthReport["verdict"] | undefined | null
  /** Error-severity findings the CHEAP path could still see (always measured). */
  severityError: boolean
}): IndexHealthStatus {
  // A cheap-path error needs no battery: it is a measured finding either way.
  // (EMPTY_INDEX, INCOMPLETE_INDEX, PATHS_REFUSED, REFRESH_FAILED,
  // UNEXPLAINED_PARSE_FAILURES — all read from stored rows, not inferred.)
  if (input.severityError) return "unhealthy"
  if (input.verdict === undefined || input.verdict === null) return "undetermined"
  return deriveHealthy(input.verdict) ? "healthy" : "unhealthy"
}

/** The boolean projection of the status: `null` is the third state, never `true`. */
export function healthyBooleanFor(status: IndexHealthStatus): boolean | null {
  return status === "undetermined" ? null : status === "healthy"
}

// ─── Core Validation ───────────────────────────────────────────────────────

export interface IndexHealthOptions {
  /**
   * Defer the Embedding Coverage check while the background embedding drain is still running. The
   * indexer calls it this way on the hot path (it checks health BEFORE waiting for the drain), and the
   * CLI re-runs the battery after the drain and prints the authoritative verdict. Without this, a
   * healthy run printed an error-level "no vectors, keyword-only" claim about vectors that landed
   * seconds later. See deferredEmbeddingCoverage on the report.
   */
  deferEmbeddingCoverage?: boolean
  /**
   * M64.N1: how the two disk-touching checks (Hash Drift, Files Missing) choose
   * which files to look at.
   *
   *   "sample"   a deterministic, order-independent, unbiased sample of ~200 /
   *              ~100 files. Cheap; the resulting rate carries sampling error.
   *   "complete" every indexed file. Exact.
   *
   * The split exists because the two callers want different things. The INDEXER
   * calls this on the hot path of every index run, where a full content hash of
   * the corpus is not affordable, and it only logs a summary line. bb_health's
   * `integrity: true` is the opt-in DEEP check, and a deep check that reports a
   * sampled rate cannot answer the question it exists to answer: a verdict that
   * depends on a threshold with a margin is a verdict that can disagree with
   * itself. Measured: on a corpus with a true 10.0% drift rate, the sampled
   * check reported 11.0% and graded "error" where a complete scan graded the
   * same index "warn".
   *
   * So the default is "sample" (the indexer's cost profile is unchanged) and
   * the deep check opts into "complete", which makes it agree EXACTLY with
   * bb_health's own `freshness: "complete"` — same population, same method,
   * no estimate between them.
   */
  diskScan?: "sample" | "complete"
  /**
   * M64.A4: freshness verdicts the caller already computed over EVERY indexed
   * file, so the two disk-touching checks do not read the corpus a second time.
   *
   * Round 1 made this battery run `complete` to make it agree exactly with
   * `freshness: "complete"`, and did not notice that both were then
   * content-hashing the whole corpus inside one `bb_health` call — two full
   * passes to produce one number, and on a 264k-file index two full passes
   * where there should be one. The gate caught it as an integrity phase that
   * was not the dominant phase despite hashing everything.
   *
   * `{ total, reasons }` is the counted form `bb_health` already holds, so
   * passing it costs nothing. When it is absent — the indexer's own hot-path
   * call, which uses a sampled mode — the battery reads the disk itself and its
   * cost is exactly what it was before. `total` is checked against the live row
   * count rather than trusted, so a stale map is ignored rather than believed.
   */
  preResolved?: { total: number; reasons: Record<string, number> } | null
}

export async function runIndexHealthCheck(projectId: ProjectID, options: IndexHealthOptions = {}): Promise<IndexHealthReport> {
  // The integrity battery READS the index: a health check must not run the
  // open-path migrations or move the WAL just by asking. Read-only handle;
  // write tools (refresh/force) keep their own writable open.
  const rawDb = await BrainDatabase.getRawInstance(projectId, { readonly: true })
  const diskScan = options.diskScan ?? "sample"
  const checks: HealthCheck[] = []

  // 1. Byte bounds coverage
  checks.push(await checkByteBounds(rawDb, projectId))

  // 2. Line bounds coverage
  checks.push(await checkLineBounds(rawDb, projectId))

  // 3. Orphan relationships (target symbol deleted)
  checks.push(await checkOrphanTargets(rawDb, projectId))

  // 4. Dangling source relationships (source symbol deleted)
  checks.push(await checkDanglingSources(rawDb, projectId))

  // 5. Orphan owner_symbol_id — M51.A2 (#717) splits genuine danglers from
  // the by-design synthetic container ids (separate informational check).
  checks.push(...(await checkOrphanOwners(rawDb, projectId)))

  // 6. Stale file hashes (file_hash vs actual file content)
  // M64.A4: when the caller already resolved every file's verdict, these two
  // checks are arithmetic over that map instead of a second corpus read. The
  // `total` is re-checked against the live row count so a stale map is
  // discarded rather than trusted.
  const preResolved = options.preResolved && options.preResolved.total === totalFiles(rawDb, projectId) ? options.preResolved : null
  const drift = await checkHashDrift(rawDb, projectId, diskScan, preResolved)
  checks.push(drift.check)

  // 7. Files missing from disk
  checks.push(await checkMissingFiles(rawDb, projectId, diskScan, preResolved))

  // 8. Embedding coverage — deferred while the embedding drain still has work (see option docs)
  const deferredEmbeddingCoverage = options.deferEmbeddingCoverage === true
  if (!deferredEmbeddingCoverage) checks.push(await checkEmbeddingCoverage(rawDb, projectId))

  // 9. Syntax error files
  checks.push(await checkSyntaxErrorFiles(rawDb, projectId))

  // 10. WAL size
  checks.push(await checkWalSize(rawDb, projectId))

  // 11. File/symbol consistency (files with 0 symbols)
  checks.push(await checkEmptyFiles(rawDb, projectId))

  // 12. Relationship count vs symbol count ratio (sanity)
  checks.push(await checkRelationshipRatio(rawDb, projectId))

  // 14-18. THE DERIVED-SURFACE CHECKS (ledger L1-L4).
  //
  // Everything above asks "is the data that exists malformed?" — so a store whose
  // derived phases produced NOTHING passed all of it. These five ask the opposite
  // question ("did the producer run, and did it write anything?"), which is the only
  // shape that can SEE a void. Kept adjacent and appended in one block so the roster
  // count and the reason for it stay together; `checks.length` is still the one source
  // of the reported count (M64.I2), so nothing in prose needs updating.
  checks.push(checkContentSearchIndex(rawDb, projectId))
  checks.push(checkTaintFlows(rawDb, projectId))
  checks.push(checkCrossLanguageDerivation(rawDb, projectId))
  checks.push(checkRelationshipPhaseOutcome(rawDb, projectId))
  checks.push(checkImportResolution(rawDb, projectId))
  checks.push(checkGravityDiscrimination(rawDb, projectId))

  // 13. Is this index actually a COMPLETE index of the project?
  // A64.V1: added because this battery had no notion of completeness at all.
  // Measured on the pre-change code: a brain_index_status row saying
  // status="partial", total_files=5000, indexed_files=3 produced the same
  // 92% / 11-ok report as a healthy index. The indexer records that condition
  // deliberately (parallel-indexer sets "partial" on error files and on a
  // failed derived phase) and the health report threw the record away, so the
  // one signal that says "this index does not cover the project" was the one
  // signal health could not see.
  const completeness = checkIndexCompleteness(rawDb, projectId)
  checks.push(completeness.check)

  // A64.V1: the per-file classification, taken from whichever pass already had
  // the files open — the drift scan's own tally, or the caller's freshness
  // reasons. No extra reads either way.
  const staleness = drift.classification

  // M64.I3: the score is over scored checks only. See HealthCheck.kind.
  const scored = checks.filter((c) => c.kind !== "informational")
  const informational = checks.filter((c) => c.kind === "informational")
  const ok = scored.filter((c) => c.status === "ok").length
  const warn = scored.filter((c) => c.status === "warn").length
  const error = scored.filter((c) => c.status === "error").length
  const overallHealth = Math.round((ok / Math.max(scored.length, 1)) * 100)

  // L2: THE STRUCTURAL-VOID CHANNEL.
  //
  // The checks above now SEE the voids, but seeing them as `warn`/`error` is not
  // sufficient on its own: `healthy` is a separate machine-readable channel, and a
  // caller that branches on it must learn about a void even in the case where the
  // percentage alone would round to something reassuring. So the voids are ALSO
  // collected here, in a first-class field, with the producer-failed flag kept
  // separate from "never ran" — the two need different remedies.
  const structuralVoids: IndexHealthReport["structuralVoids"] = []
  for (const c of scored) {
    if (c.status === "ok") continue
    if (
      c.name === "Content Search Index" ||
      c.name === "Taint Flow Population" ||
      c.name === "Cross-Language Derivation" ||
      c.name === "Relationship Phase Outcome" ||
      c.name === "Import Resolution"
    ) {
      structuralVoids.push({
        surface: c.name,
        detail: c.description,
        // An `error` on one of these means the producer demonstrably ran and produced
        // nothing usable (the checks only escalate to `error` on that evidence);
        // `warn` is "we cannot tell" or "it never ran".
        producerFailed: c.status === "error",
      })
    }
  }

  // A64.V1: `empty` is decided by POPULATION, not by the check statuses, because
  // an empty index satisfies every "is this data malformed?" question by having
  // no data. Reported as its own verdict so no reader has to infer it from a
  // percentage; `overallHealth` is still returned unchanged for callers that
  // only have that field.
  const populated = staleness.total > 0 || completeness.totalSymbols > 0
  // L3: the verdict is DERIVED by the shared predicate, not spelled out here. See
  // deriveVerdict's banner: the previous inline `error > 0 || voidBroken` was correct,
  // but the HANDLER derived `healthy` from a different expression over a 5-name roster,
  // and the two could disagree. One predicate, two readers.
  const verdict: IndexHealthReport["verdict"] = deriveVerdict({ checks, populated })

  return {
    projectId,
    timestamp: Date.now(),
    overallHealth,
    deferredEmbeddingCoverage,
    verdict,
    structuralVoids,
    indexStatus: completeness.indexStatus,
    staleness,
    checks,
    summary: { ok, warn, error, total: checks.length, scored: scored.length, informational: informational.length },
  }
}

// ─── Completeness: "indexed" vs "indexed and PARTIAL" ───────────────────────

interface CompletenessResult {
  check: HealthCheck
  indexStatus: IndexHealthReport["indexStatus"]
  totalSymbols: number
}

function checkIndexCompleteness(rawDb: any, projectId: ProjectID): CompletenessResult {
  const stored = rawDb.prepare(`
    SELECT status, total_files, indexed_files
    FROM brain_index_status WHERE project_id = ?
  `).get(projectId) as any

  const totalSymbols = (rawDb.prepare(`SELECT COUNT(*) as count FROM brain_symbol WHERE project_id = ?`).get(projectId) as any)?.count ?? 0

  const status = typeof stored?.status === "string" ? stored.status : null
  const totalFilesRecorded = typeof stored?.total_files === "number" ? stored.total_files : null
  const indexedFilesRecorded = typeof stored?.indexed_files === "number" ? stored.indexed_files : null
  const shortfall =
    totalFilesRecorded !== null && indexedFilesRecorded !== null && indexedFilesRecorded < totalFilesRecorded
      ? totalFilesRecorded - indexedFilesRecorded
      : null

  const indexStatus: IndexHealthReport["indexStatus"] = {
    status,
    totalFiles: totalFilesRecorded,
    indexedFiles: indexedFilesRecorded,
    shortfall,
    recorded: !!stored,
  }

  const parts: string[] = []
  let status_: HealthStatus = "ok"
  const errNote = indexedErrorsNote(rawDb, projectId)

  if (!stored) {
    status_ = "warn"
    parts.push(
      "No brain_index_status row exists for this project, so how complete the index is was never recorded. UNRECORDED is not the same as complete — it cannot be checked, and a reader who treats it as a pass is reading an absence as a measurement.",
    )
  } else {
    if (status === "partial") {
      status_ = "error"
      parts.push(
        `The indexer recorded this run's status as "partial"${errNote}. An index marked partial is INCOMPLETE, and every count this report makes describes only the part that was written.`,
      )
    } else if (status && status !== "complete") {
      status_ = "warn"
      parts.push(`The indexer recorded this run's status as "${status}", not "complete".`)
    }
    if (shortfall !== null && shortfall > 0) {
      status_ = "error"
      parts.push(
        `${shortfall} of ${totalFilesRecorded} discovered files were never written (${indexedFilesRecorded} of ${totalFilesRecorded} indexed), so the index does not cover the project` +
        // The status field and the counts can disagree, and when they do the
        // user needs to know which one to believe. health-provider.ts already
        // detects this ("INCOMPLETE even though the status field says
        // complete"); saying it here too keeps the two reports consistent.
        (status === "complete" ? ` — note the status field says "complete" while the counts say otherwise; the counts are the measurement.` : "."),
      )
    }
  }

  if (parts.length === 0) {
    parts.push(
      `The indexer recorded this run as "${status ?? "complete"}" with ${indexedFilesRecorded ?? "?"} of ${totalFilesRecorded ?? "?"} discovered files written.`,
    )
  }

  return {
    check: {
      name: "Index Completeness",
      status: status_,
      value: shortfall ?? 0,
      total: totalFilesRecorded ?? 0,
      threshold: { warn: 0, error: 1 },
      description: parts.join(" "),
      remediation:
        status_ === "ok"
          ? undefined
          // `projectId` is a sha of the project path, not a path a user can
          // hand to `bb index`. Naming it would send the reader to a directory
          // that does not exist — the same defect class as the "bb2 brain
          // --post" remediation M64.I4 already fixed once. `bb index --force`
          // takes the current directory, which is where a user asking about a
          // project's health is standing.
          : `Re-index from the project root: bb index --force (full rebuild), then bb index --post if a derived phase is what failed. ` +
            `If the shortfall persists on a clean rebuild, this is an indexer bug — report it with the numbers above.`,
    },
    indexStatus,
    totalSymbols,
  }
}

/** How many files the last run recorded as errored, for the partial message. */
function indexedErrorsNote(rawDb: any, projectId: ProjectID): string {
  try {
    const raw = rawDb.prepare(`SELECT indexing_errors FROM brain_index_status WHERE project_id = ?`).get(projectId) as any
    const parsed = raw?.indexing_errors ? JSON.parse(String(raw.indexing_errors)) : null
    if (!Array.isArray(parsed) || parsed.length === 0) return ""
    // SC-25 (the READER half). The writers now record WHICH phase failed, and this function
    // used to report only `parsed.length` — so a `partial` status still arrived at the user as
    // "N file(s) errored", or as nothing at all when the entries were PHASE failures rather
    // than file failures. The live store showed the symptom plainly:
    //     status=partial, indexing_errors=[]
    // A status that says the index is incomplete and cannot say which part is only half an
    // answer, so the phase names are named here.
    const phaseFailures = parsed
      .map((e: any) => (typeof e?.phase === "string" && e.phase.length > 0 ? e.phase : null))
      .filter((p: string | null): p is string => p !== null)
    const fileErrors = parsed.length - phaseFailures.length
    const parts: string[] = []
    if (phaseFailures.length > 0) {
      parts.push(`post-processing phase(s) failed: ${[...new Set(phaseFailures)].join(", ")}`)
    }
    if (fileErrors > 0) parts.push(`${fileErrors} file(s) errored during the run`)
    return parts.length > 0 ? ` — ${parts.join("; ")}` : ""
  } catch { /* the message is best-effort; the status itself is the claim */ }
  return ""
}

// ─── Staleness: the fresh/stale/missing classification ─────────────────────

/**
 * Build the classification from the caller's already-resolved per-file reasons
 * — arithmetic only, no I/O. `metadata-fast-path` and `hash-match` are both
 * FRESH but are not the same claim (the first never read the file), so
 * `verifiedByContent` reports only the latter.
 */
function stalenessFromReasons(total: number, reasons: Record<string, number>): IndexStaleness {
  const fresh = (reasons["metadata-fast-path"] ?? 0) + (reasons["hash-match"] ?? 0)
  return {
    fresh,
    stale: reasons["hash-differs"] ?? 0,
    missing: (reasons["file-gone"] ?? 0) + (reasons["unreadable"] ?? 0),
    unclassified: reasons["no-row"] ?? 0,
    sampleSize: fresh + (reasons["hash-differs"] ?? 0) + (reasons["file-gone"] ?? 0) + (reasons["unreadable"] ?? 0) + (reasons["no-row"] ?? 0),
    total,
    complete: true,
    basis: "exact",
    verifiedByContent: reasons["hash-match"] ?? 0,
  }
}

// ─── Individual Checks ─────────────────────────────────────────────────────

async function checkByteBounds(rawDb: any, projectId: ProjectID): Promise<HealthCheck> {
  const row = rawDb.prepare(`
    SELECT
      COUNT(*) as total,
      SUM(CASE WHEN byte_start IS NULL OR byte_end IS NULL THEN 1 ELSE 0 END) as null_count
    FROM brain_symbol WHERE project_id = ?
  `).get(projectId) as any

  const total = row?.total ?? 0
  const nullCount = row?.null_count ?? 0
  const pct = total > 0 ? (nullCount / total) * 100 : 0

  let sample: string[] = []
  if (nullCount > 0) {
    const rows = rawDb.prepare(`
      SELECT name, file_id FROM brain_symbol
      WHERE project_id = ? AND (byte_start IS NULL OR byte_end IS NULL)
      LIMIT 5
    `).all(projectId) as any[]
    sample = rows.map((r: any) => `${r.name} (${r.file_id})`)
  }

  return {
    name: "Byte Bounds Coverage",
    status: pct > 5 ? "error" : pct > 1 ? "warn" : "ok",
    value: nullCount,
    total,
    percentage: Math.round((100 - pct) * 10) / 10,
    threshold: { warn: 1, error: 5 },
    description: `${nullCount} of ${total} symbols have NULL byte bounds. Without byte bounds, bb_edit cannot safely mutate these symbols.`,
    remediation: nullCount > 0 ? "Run bb_health with refresh=true and force=true to reindex affected files." : undefined,
    sample: sample.length > 0 ? sample : undefined,
  }
}

async function checkLineBounds(rawDb: any, projectId: ProjectID): Promise<HealthCheck> {
  const row = rawDb.prepare(`
    SELECT
      COUNT(*) as total,
      SUM(CASE WHEN line_start IS NULL THEN 1 ELSE 0 END) as null_count
    FROM brain_symbol WHERE project_id = ?
  `).get(projectId) as any

  const total = row?.total ?? 0
  const nullCount = row?.null_count ?? 0
  const pct = total > 0 ? (nullCount / total) * 100 : 0

  return {
    name: "Line Bounds Coverage",
    status: pct > 10 ? "error" : pct > 2 ? "warn" : "ok",
    value: nullCount,
    total,
    percentage: Math.round((100 - pct) * 10) / 10,
    threshold: { warn: 2, error: 10 },
    description: `${nullCount} symbols have NULL line_start. Tools fall back to file-level operations for these.`,
    remediation: nullCount > 0 ? "These are typically top-level or auto-generated symbols. Generally safe." : undefined,
  }
}

async function checkOrphanTargets(rawDb: any, projectId: ProjectID): Promise<HealthCheck> {
  const row = rawDb.prepare(`
    SELECT COUNT(*) as count FROM brain_relationship r
    WHERE r.project_id = ?
      AND r.target_symbol_id IS NOT NULL
      AND r.target_symbol_id != ''
      AND NOT EXISTS (SELECT 1 FROM brain_symbol s WHERE s.id = r.target_symbol_id AND s.project_id = r.project_id)
  `).get(projectId) as any

  const orphanCount = row?.count ?? 0

  let sample: string[] = []
  if (orphanCount > 0) {
    const rows = rawDb.prepare(`
      SELECT r.id, r.target_symbol_id, r.source_symbol_id FROM brain_relationship r
      WHERE r.project_id = ?
        AND r.target_symbol_id IS NOT NULL
        AND r.target_symbol_id != ''
        AND NOT EXISTS (SELECT 1 FROM brain_symbol s WHERE s.id = r.target_symbol_id AND s.project_id = r.project_id)
      LIMIT 5
    `).all(projectId) as any[]
    sample = rows.map((r: any) => `rel ${r.id}: target ${r.target_symbol_id} (from ${r.source_symbol_id})`)
  }

  return {
    name: "Orphan Target Relationships",
    status: orphanCount > 100 ? "error" : orphanCount > 10 ? "warn" : "ok",
    value: orphanCount,
    threshold: { warn: 10, error: 100 },
    description: `${orphanCount} relationships point to symbols that no longer exist. These inflate bb_analyze graph results but lead nowhere.`,
    remediation: orphanCount > 0 ? "Run bb_health with refresh=true and force=true to rebuild the index." : undefined,
    sample: sample.length > 0 ? sample : undefined,
  }
}

async function checkDanglingSources(rawDb: any, projectId: ProjectID): Promise<HealthCheck> {
  // M51.A2 (#717): source_symbol_id IS NULL is the legitimate representation
  // for external-source edges (source_external carries the name) — counting
  // NULL as dangling misreported 4,122 of 4,154 edges on this repo's index.
  const row = rawDb.prepare(`
    SELECT COUNT(*) as count FROM brain_relationship r
    WHERE r.project_id = ?
      AND r.source_symbol_id IS NOT NULL AND r.source_symbol_id != ''
      AND NOT EXISTS (SELECT 1 FROM brain_symbol s WHERE s.id = r.source_symbol_id AND s.project_id = r.project_id)
  `).get(projectId) as any

  const danglingCount = row?.count ?? 0

  // ── D5/I10: THE NULL-SOURCE POPULATION IS DECLARED, NOT MERELY EXEMPTED ──────
  //
  // The exclusion above is correct — an external-source edge legitimately carries a NULL
  // source_symbol_id. But "not counted as dangling" left its SIZE unpublished, so a reader
  // (or a reviewer) seeing 243,144 NULL-source rows out of 776,056 had no way to tell a
  // legitimate convention from a resolution failure. That ambiguity is the defect: the
  // exemption was right, and stating it silently was not.
  //
  // Measured on this index: 243,144 NULL-source edges, of which **195,299 (80.3%) name a
  // real file** in `source_external` — these are FILE-LEVEL edges (a file's exports, an
  // import owned by the module rather than a symbol), which is a shape the call graph does
  // not have and which no symbol id could express. The remainder is `global` (861) plus
  // bare names the analyzer emitted for an enclosing scope it did not model.
  let nullSource = 0
  let nullSourceFileShaped = 0
  try {
    nullSource = Number(
      (rawDb.prepare(`SELECT COUNT(*) AS c FROM brain_relationship WHERE project_id = ? AND source_symbol_id IS NULL`).get(projectId) as any)?.c ?? 0,
    )
    const filePaths = (rawDb.prepare(`SELECT relative_path AS p FROM brain_file WHERE project_id = ?`).all(projectId) as Array<{ p: string }>).map((r) => r.p)
    if (filePaths.length > 0) {
      const wanted = new Set(filePaths)
      const rows = rawDb
        .prepare(`SELECT source_external AS s FROM brain_relationship WHERE project_id = ? AND source_symbol_id IS NULL AND source_external IS NOT NULL`)
        .all(projectId) as Array<{ s: string }>
      for (const r of rows) if (wanted.has(r.s)) nullSourceFileShaped++
    }
  } catch {
    /* an unreadable measurement leaves the counts at 0 rather than inventing one */
  }
  const nullSourceNote =
    nullSource > 0
      ? ` Separately, ${nullSource} edge(s) carry a NULL source_symbol_id; ${nullSourceFileShaped} of them (${nullSource > 0 ? Math.round((nullSourceFileShaped / nullSource) * 100) : 0}%) name a FILE rather than a symbol, which is the legitimate file-level edge shape and not a resolution failure.`
      : ""

  return {
    name: "Dangling Source Relationships",
    status: danglingCount > 100 ? "error" : danglingCount > 10 ? "warn" : "ok",
    value: danglingCount,
    threshold: { warn: 10, error: 100 },
    description: `${danglingCount} relationships have a non-empty source_symbol_id that matches no stored symbol. These are dead edges in the call graph. (External-source edges with a NULL source_symbol_id are legitimate and not counted.)${nullSourceNote}`,
    remediation: danglingCount > 0
      ? "Re-index the affected files (`bb index <dir>`) so edges are written against stored symbols. A --force rebuild only helps if the danglers came from an older indexer version; if they persist on a fresh index, this is an indexer bug — report it with the sample ids."
      : undefined,
  }
}

async function checkOrphanOwners(rawDb: any, projectId: ProjectID): Promise<HealthCheck[]> {
  // M51.A2 (#717): the old single check conflated two populations. Row-level
  // evidence on this repo: 134,045 orphans were synthetic container ids
  // (`<file>:<name>:0`) the pre-M51 indexer wrote as an owner fallback — by
  // design they never resolve (no stored row can have line 0) and every
  // consumer JOINs on owner_symbol_id, so they were already invisible; only
  // 28 were genuine danglers. Reporting 134k "errors" trained users to ignore
  // health (cry-wolf), and the old remediation ("rebuild with --force") was
  // proven false — a clean rebuild reproduced the identical warning.
  const genuine = rawDb.prepare(`
    SELECT COUNT(*) as count FROM brain_symbol s
    WHERE s.project_id = ?
      AND s.owner_symbol_id IS NOT NULL
      AND s.owner_symbol_id != ''
      AND s.owner_symbol_id NOT LIKE '%:0'
      AND NOT EXISTS (SELECT 1 FROM brain_symbol p WHERE p.id = s.owner_symbol_id AND p.project_id = s.project_id)
  `).get(projectId) as any

  const synthetic = rawDb.prepare(`
    SELECT COUNT(*) as count FROM brain_symbol s
    WHERE s.project_id = ?
      AND s.owner_symbol_id IS NOT NULL
      AND s.owner_symbol_id != ''
      AND s.owner_symbol_id LIKE '%:0'
      AND NOT EXISTS (SELECT 1 FROM brain_symbol p WHERE p.id = s.owner_symbol_id AND p.project_id = s.project_id)
  `).get(projectId) as any

  const samples = rawDb.prepare(`
    SELECT s.owner_symbol_id as oid, COUNT(*) as c FROM brain_symbol s
    WHERE s.project_id = ?
      AND s.owner_symbol_id IS NOT NULL AND s.owner_symbol_id != ''
      AND NOT EXISTS (SELECT 1 FROM brain_symbol p WHERE p.id = s.owner_symbol_id AND p.project_id = s.project_id)
    GROUP BY s.owner_symbol_id ORDER BY c DESC LIMIT 5
  `).all(projectId) as any[]

  const genuineCount = genuine?.count ?? 0
  const syntheticCount = synthetic?.count ?? 0
  const sample = samples.map((r) => `${r.c}x ${String(r.oid).slice(-60)}`)

  return [
    {
      name: "Orphan Owner References",
      status: genuineCount > 100 ? "error" : genuineCount > 10 ? "warn" : "ok",
      value: genuineCount,
      threshold: { warn: 10, error: 100 },
      description: `${genuineCount} symbols reference an owner_symbol_id that is not a synthetic container and matches no stored symbol. This breaks containment chains in bb_trace and the LSP document tree.`,
      remediation: genuineCount > 0
        ? "Re-index the affected files (`bb index <dir>`); if the count does not drop to zero on a fresh index, this is an indexer bug — report it with the sample ids. A --force rebuild is NOT guaranteed to fix this."
        : undefined,
      sample: sample.length > 0 ? sample : undefined,
    },
    {
      name: "Synthetic Container References",
      status: "ok",
      // M64.I3: informational. This population is by-design and its status does
      // not depend on the data, so scoring it added a constant +7.7 points to
      // every project's overallHealth and put a floor under the score that no
      // number of real failures could cross.
      kind: "informational",
      value: syntheticCount,
      threshold: { warn: 10000000, error: 10000000 },
      description: `${syntheticCount} symbols carry owner ids of the form <file>:<name>:0 — module/synthetic containers the pre-M51 indexer wrote as an owner fallback. By design they never resolve (no stored row has line 0) and every consumer JOINs on owner_symbol_id, so they are invisible to reads. Informational, not a defect, and excluded from overallHealth.`,
      remediation: syntheticCount > 0
        ? "Optional: re-run `bb index` — rows written by pre-M51 indexers are rewritten with a resolvable owner (or NULL) and this count drops to 0."
        : undefined,
      sample: sample.length > 0 ? sample : undefined,
    },
  ]
}

function totalFiles(rawDb: any, projectId: ProjectID): number {
  return (rawDb.prepare(`SELECT COUNT(*) as count FROM brain_file WHERE project_id = ?`).get(projectId) as any)?.count ?? 0
}

async function checkHashDrift(rawDb: any, projectId: ProjectID, diskScan: "sample" | "complete", preResolved: { total: number; reasons: Record<string, number> } | null): Promise<{ check: HealthCheck; classification: IndexStaleness }> {
  // M64.N1: this sampled with `ORDER BY RANDOM()`, which made the check's own
  // verdict non-reproducible. Proven on a 400-file fixture with exactly 40
  // files (10.0%) staled on disk, five consecutive integrity runs on the SAME
  // unchanging index reported drift counts of 21, 17, 22, 19 and 16 out of 200
  // — five different answers, extrapolated to 42/34/44/38/32 "total" against a
  // truth of 40. The status thresholds are pct>10 => error and pct>3 => warn,
  // so at a true 10% drift rate the reported rate swung across the warn/error
  // boundary and the same index was graded differently from one second to the
  // next. A health check that cannot decide which state it is in is not a
  // health check.
  //
  // The replacement shares `selectSampleFiles` with the main freshness check —
  // the same deterministic, order-independent, unbiased selection over the same
  // population (all indexed files; the old SQL also excluded
  // language='unknown', so the two numbers could not be compared at all). One
  // selection, one method: these two checks now measure the same thing and
  // cannot disagree by construction. See M64 in src/brain/freshness.ts for why
  // a stride was tried and rejected.
  const total = totalFiles(rawDb, projectId)

  // M64.A4: the caller already resolved every file against disk and counted the
  // reasons. Re-deriving the same verdict here would be a second content hash of
  // the whole corpus inside one `bb_health` call, so the map is used as-is. The
  // `hash-differs` count IS this check's answer — the resolver applies the
  // identical mtime+size fast path and the identical SHA-256-16 comparison, so
  // this is the same measurement, not an approximation of it.
  if (preResolved) {
    const drift = preResolved.reasons["hash-differs"] ?? 0
    const byContent = preResolved.reasons["hash-match"] ?? 0
    const pctAll = total > 0 ? (drift / total) * 100 : 0
    // The caller's freshness scan already produced the whole classification, so
    // this check hands it straight up rather than reading anything itself.
    return {
      check: {
        name: "Hash Drift (Stale Files)",
        status: pctAll > 10 ? "error" : pctAll > 3 ? "warn" : "ok",
        value: drift,
        total,
        percentage: Math.round((100 - pctAll) * 10) / 10,
        threshold: { warn: 3, error: 10 },
        description: `${drift} of ${total} indexed files have changed on disk since indexing. EXACT: every indexed file was resolved against disk, and these verdicts are the SAME ones bb_health's own freshness scan just produced — this check reads no files of its own, so the two can never disagree and the corpus is not hashed twice. ${byContent} file(s) were verified by content hash; the rest by mtime+size.`,
        remediation: drift > 0 ? "Run bb_health with refresh=true to reindex changed files." : undefined,
      },
      classification: stalenessFromReasons(total, preResolved.reasons),
    }
  }

  const allFiles = rawDb.prepare(`
    SELECT id, path, relative_path, file_hash FROM brain_file WHERE project_id = ?
  `).all(projectId) as any[]
  const files = (diskScan === "complete" ? selectSampleFiles(allFiles, Number.MAX_SAFE_INTEGER) : selectSampleFiles(allFiles, 200)) as any[]

  // A64.V1: this loop classifies while it hashes, so the report's
  // fresh/stale/missing breakdown costs NOTHING — it is the same pass that
  // already reads every sampled file for the drift comparison. The first draft
  // of this added a THIRD walk of `brain_file` that re-read the same files, and
  // that is precisely the defect M64.A4 documents one screen above: two passes
  // over the corpus to produce one set of numbers, on the hot path of every
  // index run.
  let driftCount = 0
  let freshCount = 0
  let goneCount = 0
  let unreadableCount = 0
  const driftSamples: string[] = []
  for (const f of files) {
    let buf: Buffer
    try {
      buf = fs.readFileSync(f.path)
    } catch (e: any) {
      // A DELETED file and an UNREADABLE one are different problems with
      // different remedies — a reindex purges the first, a chmod fixes the
      // second — so they are tallied apart rather than folded into one "missing".
      if (e?.code === "ENOENT") goneCount++
      else unreadableCount++
      continue
    }
    const hash = crypto.createHash("sha256").update(buf).digest("hex").slice(0, 16)
    if (hash === f.file_hash) { freshCount++; continue }
    driftCount++
    if (driftSamples.length < 5) driftSamples.push(f.relative_path)
  }

  const sampleSize = files.length
  const pct = sampleSize > 0 ? (driftCount / sampleSize) * 100 : 0
  const isCompleteScan = sampleSize >= total
  const estimatedTotal = isCompleteScan ? driftCount : total > 0 ? Math.round((driftCount / Math.max(sampleSize, 1)) * total) : 0

  return {
    check: {
      name: "Hash Drift (Stale Files)",
      status: pct > 10 ? "error" : pct > 3 ? "warn" : "ok",
      value: driftCount,
      total: sampleSize,
      percentage: Math.round((100 - pct) * 10) / 10,
      threshold: { warn: 3, error: 10 },
      description: isCompleteScan
        ? `${driftCount} of ${sampleSize} indexed files have changed on disk since indexing. EXACT: every indexed file was content-hashed, so this is the project's drift count and this status is a measurement, not an estimate.`
        : `${driftCount} of ${sampleSize} sampled files have changed on disk since indexing (estimated ${estimatedTotal} total). ESTIMATE: a deterministic unbiased sample of every indexed file — reproducible and independent of file ordering, but the rate and therefore this status carry sampling error. bb_health integrity=true runs this as a complete scan.`,
      remediation: driftCount > 0 ? "Run bb_health with refresh=true to reindex changed files." : undefined,
      sample: driftSamples.length > 0 ? driftSamples : undefined,
    },
    classification: {
      fresh: freshCount,
      stale: driftCount,
      missing: goneCount + unreadableCount,
      unclassified: 0,
      sampleSize,
      total,
      complete: isCompleteScan,
      basis: isCompleteScan ? "exact" : "sample",
      verifiedByContent: freshCount + driftCount,
    },
  }
}

async function checkMissingFiles(rawDb: any, projectId: ProjectID, diskScan: "sample" | "complete", preResolved: { total: number; reasons: Record<string, number> } | null): Promise<HealthCheck> {
  // M64.I1: the comment here said "test 100 random files" and the SQL was an
  // unordered `LIMIT 100` — a prefix, not a random draw — and the verdict was
  // then extrapolated over the whole project (x16.5 on this repo's index). Same
  // defect the main freshness path had, inside the integrity report, with a
  // comment that misdescribed the method. Now the same deterministic,
  // order-independent selection as every other sampled check here, and the
  // description names the method so a reader can tell an estimate from a count.
  const total = totalFiles(rawDb, projectId)

  // M64.A4: same reuse as Hash Drift. `file-gone` and `unreadable` are exactly
  // the two conditions this check looks for, already counted by the caller's
  // freshness scan over the same population.
  if (preResolved) {
    const gone = preResolved.reasons["file-gone"] ?? 0
    const denied = preResolved.reasons["unreadable"] ?? 0
    const missing = gone + denied
    // HLTH-002: an ABSOLUTE threshold cannot see a corpus that is mostly gone.
    // `missing > 10` is 11 files: on a 36,985-file index with 22,565 deleted
    // (61%) it is satisfied, yes — but on a 5,000-file index the same 61% is
    // 3,050 files and the count alone tells a reader nothing about whether the
    // index still describes the project. The question this check answers is
    // "do these rows still point at a corpus?", which is a RATE. Both arms are
    // kept: a small index losing 11 files is still an error, and a large one
    // losing a third of itself is an error at any count.
    const missingRate = total > 0 ? missing / total : 0
    const missingStatus: HealthCheck["status"] =
      missingRate > 0.5 ? "error" : missing > 10 ? "error" : missingRate > 0.05 || missing > 2 ? "warn" : "ok"
    return {
      name: "Files Missing from Disk",
      status: missingStatus,
      value: missing,
      total,
      percentage: total > 0 ? Math.round((1 - missing / total) * 1000) / 10 : 100,
      threshold: { warn: 2, error: 10 },
      description: `${missing} of ${total} indexed files no longer exist on disk. EXACT: ${gone} deleted, ${denied} unreadable, both from the freshness scan this report already ran. Tools will fail when trying to read these.`,
      remediation: missing > 0 ? "Run bb_health with refresh=true to remove deleted files from the index." : undefined,
    }
  }

  const allFiles = rawDb.prepare(`
    SELECT id, path, relative_path FROM brain_file WHERE project_id = ?
  `).all(projectId) as any[]
  const files = (diskScan === "complete" ? selectSampleFiles(allFiles, Number.MAX_SAFE_INTEGER) : selectSampleFiles(allFiles, 100)) as any[]

  let missing = 0
  const missingSamples: string[] = []
  for (const f of files) {
    if (!fs.existsSync(f.path)) {
      missing++
      if (missingSamples.length < 5) missingSamples.push(f.path)
    }
  }

  const isCompleteScan = files.length >= total
  const estimatedMissing = isCompleteScan ? missing : total > 0 ? Math.round((missing / Math.min(files.length, total)) * total) : 0
  // HLTH-002, same rule on the sampled arm: the estimated RATE decides, because
  // "11 files are gone" and "a third of the corpus is gone" are different facts
  // and the count cannot tell them apart.
  const missingRate = files.length > 0 ? missing / files.length : 0
  const missingStatus: HealthCheck["status"] =
    missingRate > 0.5 ? "error" : missing > 10 ? "error" : missingRate > 0.05 || missing > 2 ? "warn" : "ok"

  return {
    name: "Files Missing from Disk",
    status: missingStatus,
    value: missing,
    total: files.length,
    percentage: files.length > 0 ? Math.round((1 - missing / files.length) * 1000) / 10 : 100,
    threshold: { warn: 2, error: 10 },
    description: isCompleteScan
      ? `${missing} of ${files.length} indexed files no longer exist on disk. EXACT: every indexed file was checked. Tools will fail when trying to read these.`
      : `${missing} of ${files.length} sampled files no longer exist on disk. Estimated ${estimatedMissing} total missing. ESTIMATE: a deterministic unbiased sample of every indexed file (reproducible; independent of file ordering). bb_health integrity=true runs this as a complete scan.`,
      remediation: missing > 0 ? "Run bb_health with refresh=true to remove deleted files from the index." : undefined,
    sample: missingSamples.length > 0 ? missingSamples : undefined,
  }
}

export async function checkEmbeddingCoverage(rawDb: any, projectId: ProjectID): Promise<HealthCheck> {
  // Check if embedding table exists
  const hasTable = rawDb.prepare(`
    SELECT COUNT(*) as count FROM sqlite_master WHERE type='table' AND name='brain_semantic_embedding'
  `).get() as any

  if (!hasTable?.count) {
    return {
      name: "Embedding Coverage",
      status: "warn",
      value: 0,
      total: 0,
      percentage: 0,
      threshold: { warn: 50, error: 20 },
      description: "Semantic embedding table does not exist. Semantic search is keyword-only.",
      // M64.I4: this said `bb2 brain --post`. There is no `bb2` binary and no
      // `brain` subcommand — the CLI registers tool/index/setup/show/doctor/
      // stats/status/projects/search/health/onboard/mcp/version, so the advice
      // sent a user to a command that cannot be typed.
      //
      // IDX-024: the advice was then pointed at the bb_index tool's POST mode, and that is
      // still wrong for THIS finding — measured, not reasoned. Post runs eleven derived
      // phases and NONE of them embeds: `vectorBlobs` only fills `embedding_blob` on rows
      // that already exist (`backfillEmbeddingBlobs` selects `WHERE embedding_blob IS NULL`
      // FROM brain_semantic_embedding — it cannot create a missing vector). So against a
      // store emptied of vectors: `bb_index {mode:"post"}` left coverage at 0, and so did
      // mode:file and mode:dir; only a plain `bb index` run (whose CLI `cmdIndex` calls
      // `reconcileEmbeddingModel` after the drain) moved it 0 -> 4. The remedy has to name
      // the mechanism that works, and it is the ordinary index run, not a derived pass.
      remediation: "Generate embeddings with a plain index run: `bb index \"<project path>\"` — its embedding reconcile pass backfills the configured model (best-effort, resumes on the next run). mode=post re-derives relationships/health and does NOT embed, so it cannot close this gap.",
    }
  }

  const totalRow = rawDb.prepare(`
    SELECT COUNT(*) as count FROM brain_symbol WHERE project_id = ?
  `).get(projectId) as any
  const totalSymbols = totalRow?.count ?? 0

  // M64.I4: the numerator was `COUNT(*)` — a count of embedding ROWS, reported
  // as "N of M SYMBOLS". Two ways that is wrong, and both are live:
  //
  //   1. A symbol embedded by two models contributes two rows, so the count is
  //      inflated by exactly the number of extra models. The main report's
  //      `embeddedEntities` has always used COUNT(DISTINCT entity_id); this
  //      check counted rows. Two tools, one index, two different numbers for
  //      "how much is embedded".
  //   2. The table's population is not "symbols". It holds whatever the
  //      embedder was handed, keyed by entity_type. The indexer embeds every
  //      symbol that carries a snippet (parallel-indexer.ts) — there is NO kind
  //      allowlist — so the ceiling is set by which analyzers emit snippets,
  //      not by the corpus. On this repo that is 9,895 of 45,018 symbols = 22%,
  //      which lands under the `pct < 50 => warn` line: a FULLY embedded index
  //      reports `warn` forever, and "22% of my symbols" invites the reader to
  //      go fix something that is not broken.
  //
  // So the check is measured against the population it can actually act on:
  // the symbol kinds that DO appear in the embedding table are the kinds the
  // embedder targets for this project, and coverage is measured over those.
  // A user told "48 of 60 functions are embedded" can act; a user told "22% of
  // 45,018 symbols" cannot, because the 78% is mostly kinds nobody attempts.
  //
  // The all-symbols share is still printed, so nothing is hidden — it is just
  // no longer the number the verdict is derived from.
  // RV-A-3: COUNT ONLY VECTORS A QUERY CAN READ.
  //
  // This counted every row in the table, including the retired `tfidf-v1` sparse rows
  // (`embedding_blob IS NULL`, no dense vector, unreadable by any path). Worse, the
  // DENOMOMINATOR below was derived from those same rows, so the two errors moved
  // together: adding 12 UNREADABLE rows moved the verdict from `error` at 79% to `pass`
  // at 84%. A score that RISES when the store gets less able to answer is a check that
  // cannot fail in the direction it exists for.
  //
  // Measured on the live store: it reported `ok` at 56.1% when the honest figure against
  // its own denominator was 19.1% — below its own `error: 20` threshold. The verdict was
  // inverted, not merely optimistic.
  //
  // `embedding_blob IS NOT NULL` is the exact test for "a query can read this", and it is
  // deliberately model-agnostic: a future provider that stores dense vectors counts
  // automatically without this line changing.
  const embedRow = rawDb.prepare(`
    SELECT COUNT(DISTINCT entity_id) as count FROM brain_semantic_embedding
    WHERE project_id = ? AND embedding_blob IS NOT NULL
  `).get(projectId) as any
  const embedded = embedRow?.count ?? 0

  // Which kinds the embedder actually targets here, and how many symbols exist
  // of each. Bounded by the vocabulary of kinds (a handful), so this stays cheap
  // enough for the indexer's hot path.
  //
  // RV-A-3: the denominator must be built from READABLE vectors only. Deriving the
  // target kinds from unreadable rows let the denominator absorb the same fiction as
  // the numerator, which is what made the score go UP when 12 unreadable rows were added.
  const targetKinds = rawDb.prepare(`
    SELECT entity_type AS kind, COUNT(DISTINCT entity_id) AS c FROM brain_semantic_embedding
    WHERE project_id = ? AND embedding_blob IS NOT NULL GROUP BY entity_type ORDER BY c DESC
  `).all(projectId) as any[]

  let targetSymbols = 0
  if (targetKinds.length > 0) {
    const placeholders = targetKinds.map(() => "?").join(",")
    const targetRow = rawDb.prepare(
      `SELECT COUNT(*) as count FROM brain_symbol WHERE project_id = ? AND symbol_type IN (${placeholders})`,
    ).get(projectId, ...targetKinds.map((k) => String(k.kind))) as any
    targetSymbols = targetRow?.count ?? 0
  }

  const pct = targetSymbols > 0 ? (embedded / targetSymbols) * 100 : 0
  const overallShare = totalSymbols > 0 ? (embedded / totalSymbols) * 100 : 0
  const kindDesc = targetKinds.map((k) => `${k.kind}=${k.c}`).join(" ")

  if (embedded === 0) {
    return {
      name: "Embedding Coverage",
      status: "error",
      value: 0,
      total: targetSymbols,
      percentage: 0,
      threshold: { warn: 50, error: 20 },
      description: `The embedding table exists for this project but holds no vectors, so semantic search is keyword-only. ${totalSymbols} symbols are indexed.`,
      // IDX-024: same correction as the arm above — post does not embed; a plain index run does.
      remediation: "Generate embeddings with a plain index run: `bb index \"<project path>\"` — its embedding reconcile pass backfills the configured model. mode=post re-derives relationships/health and does NOT embed.",
    }
  }

  // Get model breakdown.
  //
  // SEM-2 (remaining site): this census goes straight into the user-facing `Models:` clause
  // of the check description, so including unreadable rows listed a retired `tfidf-v1` space
  // as if it were a model answering queries. Filtered by the same readability test as the
  // coverage count above — the numbers in this check must describe one population.
  const models = rawDb.prepare(`
    SELECT embedding_model, COUNT(*) as count FROM brain_semantic_embedding
    WHERE project_id = ? AND embedding_blob IS NOT NULL
    GROUP BY embedding_model
  `).all(projectId) as any[]
  const modelDesc = models.map((m: any) => `${m.embedding_model}: ${m.count}`).join(", ")

  return {
    name: "Embedding Coverage",
    status: pct < 20 ? "error" : pct < 50 ? "warn" : "ok",
    // M64.I4: `value`/`total` are now the TARGETED population (distinct
    // embedded entities over the symbols of the kinds the embedder reaches),
    // so the check's own numbers are the actionable ones. The all-symbols share
    // is carried in the description rather than folded into the verdict.
    value: embedded,
    total: targetSymbols,
    percentage: Math.round(pct * 10) / 10,
    threshold: { warn: 50, error: 20 },
    description: `${embedded} of ${targetSymbols} embeddable symbols have vectors (${Math.round(overallShare * 10) / 10}% of all ${totalSymbols} symbols; ${kindDesc || "no kinds embedded"}). Counts DISTINCT entities, not rows, so a symbol embedded by several models counts once. Kinds absent from the embedding table are never attempted — that share of the gap is not a coverage failure. Models: ${modelDesc || "none"}.`,
    remediation: pct < 50
      ? `Generate embeddings with a plain index run: \`bb index "<project path>"\` — its embedding reconcile pass backfills the configured model over the kinds already targeted; kinds that never appear in the embedding table need an analyzer that emits a snippet for them, not a reindex. mode=post does NOT embed, so it cannot close this gap.`
      : undefined,
  }
}

async function checkSyntaxErrorFiles(rawDb: any, projectId: ProjectID): Promise<HealthCheck> {
  const totalRow = rawDb.prepare(`
    SELECT COUNT(*) as count FROM brain_file WHERE project_id = ?
  `).get(projectId) as any
  const total = totalRow?.count ?? 0

  const errorRow = rawDb.prepare(`
    SELECT COUNT(*) as count FROM brain_file WHERE project_id = ? AND has_syntax_errors = 1
  `).get(projectId) as any
  const errorCount = errorRow?.count ?? 0

  let sample: string[] = []
  if (errorCount > 0) {
    const rows = rawDb.prepare(`
      SELECT relative_path, language FROM brain_file
      WHERE project_id = ? AND has_syntax_errors = 1
      LIMIT 5
    `).all(projectId) as any[]
    sample = rows.map((r: any) => `${r.relative_path} (${r.language})`)
  }

  return {
    name: "Syntax Error Files",
    status: errorCount > total * 0.1 ? "error" : errorCount > total * 0.02 ? "warn" : "ok",
    value: errorCount,
    total,
    percentage: total > 0 ? Math.round((1 - errorCount / total) * 1000) / 10 : 100,
    threshold: { warn: 2, error: 10 },
    description: `${errorCount} files have recorded syntax errors. Tools operating on these files may produce incorrect byte bounds and garbled ASTs.`,
    remediation: errorCount > 0 ? "These files were parsed with errors. If they are hand-written code (not generated), fix the syntax errors. Otherwise, tools should check has_syntax_errors before operating." : undefined,
    sample: sample.length > 0 ? sample : undefined,
  }
}

async function checkWalSize(rawDb: any, projectId: ProjectID): Promise<HealthCheck> {
  try {
    // Read WAL size from filesystem — do NOT run PRAGMA wal_checkpoint
    // (it blocks for 10-30s on large databases, was removed from getStats for this reason)
    const pageCount = (rawDb.prepare("PRAGMA page_count").get() as any)?.page_count ?? 0
    const pageSize = (rawDb.prepare("PRAGMA page_size").get() as any)?.page_size ?? 4096
    const dbSizeBytes = pageCount * pageSize

    const { BrainDatabase: BDB } = await import("./database")
    const rawPath = BDB.getPath(projectId)
    const walPath = rawPath + "-wal"
    let walSizeBytes = 0
    try {
      walSizeBytes = fs.statSync(walPath).size
    } catch {
      walSizeBytes = 0
    }

    const walMB = Math.round(walSizeBytes / (1024 * 1024) * 10) / 10

    return {
      name: "WAL Size",
      status: walMB > 500 ? "error" : walMB > 100 ? "warn" : "ok",
      value: walSizeBytes,
      total: dbSizeBytes,
      percentage: dbSizeBytes > 0 ? Math.round((1 - walSizeBytes / (dbSizeBytes + walSizeBytes)) * 1000) / 10 : 100,
      threshold: { warn: 100, error: 500 },
      description: `WAL file is ${walMB} MB (DB is ${Math.round(dbSizeBytes / (1024 * 1024) * 10) / 10} MB). Large WAL files slow down read queries.`,
      remediation: walMB > 200 ? "WAL will auto-checkpoint. If this persists, restart the brain service." : undefined,
    }
  } catch (e: any) {
    // A64.V1: this returned `status: "ok"` when the check could not run at all.
    // That is the worst possible answer from an integrity check: it both
    // displayed a ✅ and contributed a PASSING point to `overallHealth`, so a
    // WAL that could not be measured made the index look measurably healthier.
    // "Not measured" is a `warn`, and it is stated as not measured — the
    // remediation cannot be derived from an absent measurement, so none is
    // offered.
    return {
      name: "WAL Size",
      status: "warn",
      value: 0,
      threshold: { warn: 100, error: 500 },
      description: `WAL size was NOT MEASURED (${e instanceof Error ? e.message : String(e)}). This check neither passed nor failed; it did not run.`,
    }
  }
}

async function checkEmptyFiles(rawDb: any, projectId: ProjectID): Promise<HealthCheck> {
  const row = rawDb.prepare(`
    SELECT COUNT(*) as count FROM brain_file f
    WHERE f.project_id = ?
      AND NOT EXISTS (SELECT 1 FROM brain_symbol s WHERE s.file_id = f.id AND s.project_id = f.project_id)
      AND f.language IS NOT NULL
      AND f.language != 'unknown'
  `).get(projectId) as any

  const emptyCount = row?.count ?? 0

  let sample: string[] = []
  if (emptyCount > 0) {
    const rows = rawDb.prepare(`
      SELECT f.relative_path, f.language FROM brain_file f
      WHERE f.project_id = ?
        AND NOT EXISTS (SELECT 1 FROM brain_symbol s WHERE s.file_id = f.id AND s.project_id = f.project_id)
        AND f.language IS NOT NULL AND f.language != 'unknown'
      LIMIT 5
    `).all(projectId) as any[]
    sample = rows.map((r: any) => `${r.relative_path} (${r.language})`)
  }

  return {
    name: "Files with Zero Symbols",
    status: emptyCount > 1000 ? "error" : emptyCount > 100 ? "warn" : "ok",
    value: emptyCount,
    threshold: { warn: 100, error: 1000 },
    description: `${emptyCount} indexed files have zero extracted symbols. These may be empty files, config files, or files the parser couldn't understand.`,
    remediation: emptyCount > 500 ? "These are likely config, documentation, or generated files — generally expected. Investigate if code files are affected." : undefined,
    sample: sample.length > 0 ? sample : undefined,
  }
}

async function checkRelationshipRatio(rawDb: any, projectId: ProjectID): Promise<HealthCheck> {
  const symbolRow = rawDb.prepare(`
    SELECT COUNT(*) as count FROM brain_symbol WHERE project_id = ?
  `).get(projectId) as any
  const totalSymbols = symbolRow?.count ?? 0

  const relRow = rawDb.prepare(`
    SELECT COUNT(*) as count FROM brain_relationship WHERE project_id = ?
  `).get(projectId) as any
  const totalRels = relRow?.count ?? 0

  const ratio = totalSymbols > 0 ? totalRels / totalSymbols : 0

  const status: HealthStatus =
    totalSymbols === 0 ? "ok" :
    ratio < 0.1 ? "error" :
    ratio < 0.5 ? "warn" : "ok"

  return {
    name: "Relationship Density",
    status,
    value: totalRels,
    total: totalSymbols,
    percentage: Math.round(ratio * 100) / 100,
    threshold: { warn: 0.5, error: 0.1 },
    description: `${ratio.toFixed(2)} relationships per symbol. Below 0.5 may indicate relationship extraction issues (some language analyzers may not produce relationships). Below 0.1 indicates a likely indexing failure.`,
    remediation: ratio < 0.3 ? "Check if the project's primary language has relationship extraction support. Some languages (CSS, JSON, YAML) naturally have low relationship density." : undefined,
  }
}

// ─── Derived-surface checks (ledger L1-L4) ─────────────────────────────────
//
// WHY THIS SECTION EXISTS — the defect it closes.
//
// The 13 checks above all ask "is the data that EXISTS malformed?". Not one of them
// opens `brain_symbol_content_fts`, `brain_taint_flow`, `brain_import`, or reads
// `is_cross_language` / `resolved_symbol_id`, so a store whose derived phases produced
// NOTHING satisfies every one of them vacuously. MEASURED (docs/index-integrity/
// DEFECT-LEDGER.md L1-L4) on a 566k-symbol index: FTS 0 rows, taint 0 rows,
// is_cross_language 0 of 1,577,443 edges, analysis_finding 0 — and the battery reported
// `92% (0 errors, 1 warnings)` while the machine-readable `healthy` channel said `true`.
//
// A counterfactual made it undeniable: a healthy 4-symbol fixture was gutted in exactly
// those four places and the report was BYTE-IDENTICAL to the untouched control — 100%,
// 14 ok checks, no warnings. A score that cannot move when the index is gutted is not a
// health measurement.
//
// So these checks invert the question. Each asks not "is this row valid?" but "did the
// phase that was supposed to WRITE these rows actually run, and did it write anything?".
// The distinction that makes them honest is DECLARED UNAVAILABILITY: a store built before
// the phase outcome was recorded, or by a build that skipped it, reports `warn` with an
// explicit "not computed" reason — never `ok` for a zero, because a zero and a
// never-computed are different facts and only one of them is a defect.
//
// The phase outcome is read from `brain_project_meta.last_cross_language_phase` (written
// by `writeCrossLanguagePhaseOutcome`) — the same record `bb_cross_language` and
// `bb_health`'s own cross-language line already trust. Where no such record exists, the
// checks fall back to the population argument: if the producer had run it would have
// written rows, so an empty derived table beside a populated parent is a void, not a zero.

/**
 * Result of probing a table that may not exist in this schema version.
 *
 * Returns `null` ONLY when the table is genuinely absent. The parameters are passed
 * through rather than closed over, because the first version of this helper accepted a
 * `where` clause containing `?` and then called `.get()` with no arguments — SQLite
 * raised "too few parameter values", the catch swallowed it, and a PRESENT table was
 * reported as missing. That false positive fired on every fresh fixture (measured:
 * `brain_taint_flow` exists with 0 rows, reported `warn "table does not exist"`), which
 * is exactly the noise that teaches callers to ignore the battery.
 */
function tableCount(rawDb: any, table: string, where = "", ...params: unknown[]): number | null {
  try {
    const exists = rawDb
      .prepare(`SELECT COUNT(*) AS c FROM sqlite_master WHERE type IN ('table','view') AND name = ?`)
      .get(table) as any
    if (!exists?.c) return null
    const row = rawDb.prepare(`SELECT COUNT(*) AS c FROM ${table}${where ? ` WHERE ${where}` : ""}`).get(...params) as any
    return Number(row?.c ?? 0)
  } catch {
    return null
  }
}

/**
 * L4(a): the content-search FTS table, against the symbols that COULD be in it.
 *
 * The producer is `rebuildContentSearchIndex()`. Its absence is queryable three ways and
 * this check names all of them, because "0 rows" has three different meanings: the table
 * was never created (a build with no FTS), the table exists but was never populated (the
 * producer has no production caller — ledger B2), or it holds fewer rows than the symbol
 * population (a partial rebuild).
 */
export function checkContentSearchIndex(rawDb: any, projectId: ProjectID): HealthCheck {
  const symbols = Number((rawDb.prepare(`SELECT COUNT(*) AS c FROM brain_symbol WHERE project_id = ?`).get(projectId) as any)?.c ?? 0)
  const ftsRows = tableCount(rawDb, "brain_symbol_content_fts")
  const base = {
    name: "Content Search Index",
    threshold: { warn: 0.5, error: 0.01 },
    remediation:
      "Rebuild the content index with the bb_index tool: { path: \"<project path>\", mode: \"post\" }. Until it is populated, content search (bb_search mode=content) answers from a lookup that cannot reach a word that appears only inside a function body.",
  }
  if (ftsRows === null) {
    return {
      ...base,
      status: "warn",
      value: 0,
      total: symbols,
      percentage: 0,
      description: `the content-search FTS table does not exist, so content search cannot reach symbol bodies at all (${symbols} symbols in this project). This is "never built", NOT "nothing matched".`,
    }
  }
  if (symbols === 0) {
    return { ...base, status: "ok", value: 0, total: 0, percentage: 0, description: "no symbols to index; content search is vacuous on an empty index." }
  }
  const ratio = ftsRows / symbols
  const status: HealthStatus = ftsRows === 0 ? "error" : ratio < 0.5 ? "warn" : "ok"
  return {
    ...base,
    status,
    value: ftsRows,
    total: symbols,
    percentage: Math.round(ratio * 100),
    description:
      status === "ok"
        ? `${ftsRows} of ${symbols} symbols are in the content-search index (${Math.round(ratio * 100)}%).`
        : `only ${ftsRows} of ${symbols} symbols are in the content-search index (${Math.round(ratio * 100)}%) — content search is answering from a partial/no index, so a zero result may mean "not searchable" rather than "not present".`,
  }
}

/**
 * L4(c): the taint table, which is downstream of the relationships phase.
 *
 * `brain_taint_flow` is populated only by the cross-symbol taint pass, which runs inside
 * the same derived pipeline as relationship resolution — so `C1` (the `_res_best`
 * SQLITE_FULL abort) emptied it, and no surface said so (ledger C4/L11).
 *
 * SEVERITY IS COUPLED TO THE PRODUCER, deliberately. An empty taint table is a legitimate
 * state (a 4-symbol TypeScript fixture genuinely has nothing to derive), so treating zero
 * flows as an unconditional error would be a false positive on most real projects and
 * would make a healthy fixture non-100% — the very noise this fix exists to remove.
 * A void is PROVEN, not assumed: empty taint beside a populated relationship table whose
 * own resolution failed is a downstream void (the pass had inputs and produced nothing);
 * empty taint beside a clean graph is reported but does not fail the check.
 */
export function checkTaintFlows(rawDb: any, projectId: ProjectID): HealthCheck {
  const flows = tableCount(rawDb, "brain_taint_flow", "project_id = ?", projectId)
  const relationships = Number((rawDb.prepare(`SELECT COUNT(*) AS c FROM brain_relationship WHERE project_id = ?`).get(projectId) as any)?.c ?? 0)
  const unresolved = Number(
    (rawDb
      .prepare(
        `SELECT COUNT(*) AS c FROM brain_relationship
          WHERE project_id = ? AND target_symbol_id IS NULL AND target_external IS NOT NULL`,
      )
      .get(projectId) as any)?.c ?? 0,
  )
  const base = {
    name: "Taint Flow Population",
    threshold: { warn: 1, error: 0 },
    remediation:
      "The taint pass runs with the derived phases: re-run them with the bb_index tool: { path: \"<project path>\", mode: \"post\" }. If the relationships phase failed, taint cannot be derived — check 'Relationship Phase Outcome' in this same report.",
  }
  if (flows === null) {
    return { ...base, status: "warn", value: 0, total: relationships, percentage: 0, description: "the taint table does not exist in this schema, so no taint analysis is possible on this store." }
  }
  if (relationships === 0) {
    return { ...base, status: "ok", value: flows, total: 0, percentage: 0, description: "no relationships to derive taint from; the check is vacuous on an empty index." }
  }
  // ── C4: THE ARCHIVE IS NOT THE DEFAULT PIPELINE'S OUTPUT ─────────────────
  //
  // This check read `brain_taint_flow` and nothing else. That table is written ONLY
  // when `securityLegacyEnabled()` is set — the default pipeline writes
  // `brain_security_flow` from the spec engine, and the taint writer is kept for one
  // release so an operator can diff the two. So on every default run this check
  // measured an ARCHIVE and reported its emptiness as the state of the taint pass.
  //
  // Measured on this project: `brain_taint_flow` 0 rows, `brain_security_flow` 57
  // rows — and the report said "the taint pass found nothing to derive here" while a
  // populated security-flow table sat beside it. That is the L1/L2 hollow-index
  // reading in the opposite direction: not certifying a void, but declaring one that
  // is not there.
  //
  // Both are now read, and the DEFAULT table is the one that answers the question.
  // The archive count is kept as a named second measurement so an operator running
  // with the legacy gate on can still see it.
  let usable = flows
  let liveFlows = 0
  let liveMeasured = false
  try {
    const row = rawDb
      .prepare(
        `SELECT COUNT(*) AS c FROM brain_security_flow WHERE project_id = ?
           AND (source_symbol_id IS NOT NULL OR sink_symbol_id IS NOT NULL)`,
      )
      .get(projectId) as any
    liveFlows = Number(row?.c ?? 0)
    liveMeasured = true
  } catch {
    liveMeasured = false
  }
  try {
    usable = Number(
      (rawDb
        .prepare(
          `SELECT COUNT(*) AS c FROM brain_taint_flow WHERE project_id = ?
             AND (source_symbol_id IS NOT NULL OR sink_symbol_id IS NOT NULL)`,
        )
        .get(projectId) as any)?.c ?? 0,
    )
  } catch {}

  // The population this check is ABOUT: the default pipeline's security flows, which
  // is what a reader means by "taint". The archive is a fallback only where the live
  // table could not be read at all.
  const effectiveFlows = liveMeasured ? liveFlows : flows
  const archiveNote =
    liveMeasured && liveFlows !== flows
      ? ` NAMED SEPARATELY (ledger C4): the archived brain_taint_flow holds ${flows} row(s) — it is written only with securityLegacyEnabled(), while the default pipeline writes brain_security_flow, which holds ${liveFlows}. Reading the archive as "the taint pass" reports a void that is not there.`
      : ""
  // The producer-failed signal: the same incomplete-resolution band the phase check uses.
  const unresolvedRatio = unresolved / relationships
  const producerFailed = unresolvedRatio > 0.6
  // The verdict is about the POPULATION, not the archive — `effectiveFlows`.
  const status: HealthStatus = effectiveFlows === 0 && producerFailed ? "error" : "ok"
  const tableName = liveMeasured ? "brain_security_flow" : "brain_taint_flow"
  return {
    ...base,
    status,
    value: liveMeasured ? liveFlows : usable,
    total: relationships,
    percentage: relationships > 0 ? Math.round(((liveMeasured ? liveFlows : usable) / relationships) * 100) : 0,
    description:
      (status === "error"
        ? `${tableName} is EMPTY (0 rows) while ${relationships} relationships exist and ${Math.round(unresolvedRatio * 100)}% of them are unresolved — the taint pass produced nothing because the graph it derives from is incompletely bound. This is a downstream VOID, not "no flows found".`
        : effectiveFlows === 0
          ? `0 taint flows in ${tableName}; the graph it derives from is bound (${Math.round(unresolvedRatio * 100)}% unresolved), so this reads as "the taint pass found nothing to derive here" rather than a producer failure.`
          : `${effectiveFlows} taint flow(s) in ${tableName} (${liveMeasured ? liveFlows : usable} naming at least one resolved endpoint) derived from ${relationships} relationships.`) +
      archiveNote,
  }
}

/**
 * L4(b): cross-language edges — "computed and zero" vs "never computed".
 *
 * The distinction is the whole point (ledger I7/L10): 0 flagged edges is a legitimate
 * answer for a single-language project and a SILENT LIE for a polyglot one whose phase
 * threw. The phase records its own outcome (`last_cross_language_phase`), so this check
 * reads that record and refuses to interpret a zero without it.
 */
export function checkCrossLanguageDerivation(rawDb: any, projectId: ProjectID): HealthCheck {
  const flagged = Number(
    (rawDb.prepare(`SELECT COUNT(*) AS c FROM brain_relationship WHERE project_id = ? AND is_cross_language = 1`).get(projectId) as any)?.c ?? 0,
  )
  const rels = Number((rawDb.prepare(`SELECT COUNT(*) AS c FROM brain_relationship WHERE project_id = ?`).get(projectId) as any)?.c ?? 0)
  let record: { outcome?: string; reason?: string | null } | null = null
  try {
    const row = rawDb
      .prepare(`SELECT value FROM brain_project_meta WHERE project_id = ? AND key = 'last_cross_language_phase'`)
      .get(projectId) as { value: string | null } | undefined
    if (row?.value) record = JSON.parse(row.value)
  } catch {}
  const languages = (() => {
    try {
      return Number(
        (rawDb.prepare(`SELECT COUNT(DISTINCT language) AS c FROM brain_file WHERE project_id = ? AND language IS NOT NULL`).get(projectId) as any)?.c ?? 0,
      )
    } catch {
      return 0
    }
  })()
  const base = {
    name: "Cross-Language Derivation",
    threshold: { warn: 1, error: 0 },
    remediation:
      "Re-run the derived phases with the bb_index tool: { path: \"<project path>\", mode: \"post\" }. An unrecorded outcome means no run has ever recorded whether this phase ran, so the flagged count cannot be interpreted.",
  }
  if (!record) {
    return {
      ...base,
      status: "warn",
      value: flagged,
      total: rels,
      percentage: 0,
      description: `no cross-language phase outcome is recorded for this project, so ${flagged} flagged edge(s) of ${rels} is NOT a measurement — it may mean "none exist" or "never computed". ${languages} language(s) detected. Reindex to record the outcome.`,
    }
  }
  if (record.outcome === "failed") {
    return {
      ...base,
      status: "error",
      value: flagged,
      total: rels,
      percentage: 0,
      description: `the cross-language phase FAILED${record.reason ? ` (${record.reason})` : ""}: ${flagged} flagged edge(s) are whatever an earlier run left, not a measurement of this project.`,
    }
  }
  if (record.outcome === "skipped") {
    return {
      ...base,
      status: "warn",
      value: flagged,
      total: rels,
      percentage: 0,
      description: `the cross-language phase was SKIPPED${record.reason ? ` (${record.reason})` : ""}: a count of ${flagged} flagged edge(s) describes an earlier run.`,
    }
  }
  // Phase ran. A polyglot project with ZERO cross-language edges is now a real finding
  // rather than an unexamined zero.
  const status: HealthStatus = flagged === 0 && languages > 1 ? "warn" : "ok"
  return {
    ...base,
    status,
    value: flagged,
    total: rels,
    percentage: rels > 0 ? Math.round((flagged / rels) * 100) : 0,
    description:
      status === "ok"
        ? `the phase ran and flagged ${flagged} of ${rels} edge(s) as cross-language across ${languages} language(s).`
        : `the cross-language phase ran and produced 0 flagged edges across ${languages} languages — the phase ran but found nothing, which on a polyglot project is a finding worth checking, not a clean zero.`,
  }
}

/**
 * L4(d): the relationship PHASE OUTCOME as a first-class finding.
 *
 * `resolveRelationships` throws on SQLITE_FULL and the catch rethrows, so the whole phase
 * dies — but the surviving evidence was a log line. Health now reads the same record
 * `bb_health`'s status/narrative already uses, so "the phase failed" is a named check.
 */
export function checkRelationshipPhaseOutcome(rawDb: any, projectId: ProjectID): HealthCheck {
  const unresolved = Number(
    (rawDb
      .prepare(
        `SELECT COUNT(*) AS c FROM brain_relationship
          WHERE project_id = ? AND target_symbol_id IS NULL AND target_external IS NOT NULL`,
      )
      .get(projectId) as any)?.c ?? 0,
  )
  const rels = Number((rawDb.prepare(`SELECT COUNT(*) AS c FROM brain_relationship WHERE project_id = ?`).get(projectId) as any)?.c ?? 0)
  const base = {
    name: "Relationship Phase Outcome",
    threshold: { warn: 1, error: 0 },
    remediation:
      "Re-run the derived phases with the bb_index tool: { path: \"<project path>\", mode: \"post\" }. A failed relationship phase leaves most edges unbound, and every downstream pass (taint, cross-language, enrichment) derives from the bound graph.",
  }
  if (rels === 0) {
    return { ...base, status: "ok", value: 0, total: 0, percentage: 0, description: "no relationships stored, so no resolution was owed." }
  }
  const ratio = unresolved / rels
  // The stored status is the authoritative record of whether the phase threw.
  let recorded: string | null = null
  try {
    const row = rawDb.prepare(`SELECT status FROM brain_index_status WHERE project_id = ?`).get(projectId) as any
    recorded = typeof row?.status === "string" ? row.status : null
  } catch {}
  const status: HealthStatus = recorded === "partial" && ratio > 0.5 ? "error" : ratio > 0.9 ? "error" : ratio > 0.6 ? "warn" : "ok"
  return {
    ...base,
    status,
    value: unresolved,
    total: rels,
    percentage: Math.round(ratio * 100),
    description:
      status === "ok"
        ? `${Math.round(ratio * 100)}% of edges (${unresolved} of ${rels}) are unresolved external references — within the expected band for name-based resolution.`
        : `${Math.round(ratio * 100)}% of edges (${unresolved} of ${rels}) have no bound target${recorded ? ` and the index status is "${recorded}"` : ""} — the resolution pass did not bind what it should have. The graph is missing these edges.`,
  }
}

/**
 * L4(e): import resolution coverage — `brain_import.resolved_symbol_id`.
 *
 * Measured at 82.3% unresolved (ledger D2) while every other surface reported clean. This
 * is the check that makes that number visible to the one tool a user runs to ask "is my
 * index OK?".
 */
export function checkImportResolution(rawDb: any, projectId: ProjectID): HealthCheck {
  const hasTable = tableCount(rawDb, "brain_import")
  const base = {
    name: "Import Resolution",
    threshold: { warn: 50, error: 20 },
    remediation:
      "Unresolved imports usually mean the import target could not be bound by name — see 'Relationship Phase Outcome'. The bb_index tool's post mode (mode: \"post\") re-runs the import lane.",
  }
  if (hasTable === null) {
    return { ...base, status: "warn", value: 0, total: 0, percentage: 0, description: "the import table does not exist in this schema; import resolution cannot be measured." }
  }
  // ── ONLY THE IMPORTS THAT COULD RESOLVE ARE COUNTED (R13) ─────────────────
  //
  // This measured EVERY row in brain_import, so a package import (`react`, `next/link`)
  // counted as a FAILURE to resolve. It cannot resolve, ever: node_modules is never
  // indexed, so no symbol named by a bare specifier exists in brain_file. Measured on a
  // 53-file Next.js portfolio: 204 of 204 imports "unresolved" = a red 0% error on a
  // run where every internal import had been resolved correctly. The same reading is
  // produced for every JavaScript/TypeScript project, i.e. for most users on first run,
  // and it says the index is broken when it is not.
  //
  // The split is `is_external`: 1 means the analyzer DECLARED the specifier external
  // (a package), so it is excluded from the denominator. `COALESCE(is_external, 0) = 0`
  // keeps NULLs counted as internal — NULL means "no declaration was made", and quietly
  // excusing every undeclared row is how the denominator would become unmeasurable.
  // Package imports are still REPORTED, as their own count, because "183 packages named
  // of 204 rows" is a real and useful fact.
  let total = 0
  let resolved = 0
  let packageImports = 0
  let allImports = 0
  try {
    const row = rawDb
      .prepare(
        `SELECT
                SUM(CASE WHEN COALESCE(is_external, 0) = 0 THEN 1 ELSE 0 END) AS total,
                SUM(CASE WHEN COALESCE(is_external, 0) = 0 AND resolved_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS resolved,
                SUM(CASE WHEN COALESCE(is_external, 0) = 1 THEN 1 ELSE 0 END) AS pkg,
                COUNT(*) AS all_rows
           FROM brain_import WHERE project_id = ?`,
      )
      .get(projectId) as any
    total = Number(row?.total ?? 0)
    resolved = Number(row?.resolved ?? 0)
    packageImports = Number(row?.pkg ?? 0)
    allImports = Number(row?.all_rows ?? 0)
  } catch {}
  // ── R7: the SECOND import measurement, which this check used to omit ───────
  //
  // `brain_import.resolved_symbol_id` is written by `resolveImportTargets`; the
  // graph's own import coverage is `brain_relationship` rows of type 'imports'
  // with a bound `target_symbol_id`, written by the relationship phase. They are
  // produced by DIFFERENT passes over DIFFERENT rows, so they legitimately differ —
  // and this report used to print only the first and let a reader carry it as the
  // answer for the import graph.
  //
  // Measured on this project: brain_import 26.8% resolved while the graph held
  // 24,676 of 33,890 import edges bound (72.8%) — a 46-point gap between two numbers
  // a reader would naturally assume were the same measurement. Neither is wrong
  // alone; publishing one as "the" import-resolution figure is.
  //
  // Both are now read and both are named, with the gap stated when they disagree
  // by more than the threshold that makes it a reading hazard.
  let edgeTotal = 0
  let edgeBound = 0
  let edgeMeasured = false
  try {
    const row = rawDb
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS bound
           FROM brain_relationship
          WHERE project_id = ? AND relationship_type = 'imports'`,
      )
      .get(projectId) as any
    edgeTotal = Number(row?.total ?? 0)
    edgeBound = Number(row?.bound ?? 0)
    edgeMeasured = true
  } catch {}
  if (total === 0) {
    // No INTERNAL imports is not a failure, and not a 100% either: it means this project
    // imports only from packages, so cross-file resolution has nothing to bind.
    const why =
      packageImports > 0
        ? `${packageImports} import(s) are all package imports (bare specifiers such as a framework or npm module), which cannot resolve to an indexed symbol because dependency folders are never indexed. There are no INTERNAL imports to measure, so this figure does not apply to this project.`
        : "no import rows stored, so there is no import resolution to measure."
    return { ...base, status: "ok", value: 0, total: 0, percentage: 100, description: why }
  }
  const pct = Math.round((resolved / total) * 100)
  const status: HealthStatus = pct < 20 ? "error" : pct < 50 ? "warn" : "ok"
  const edgePct = edgeMeasured && edgeTotal > 0 ? Math.round((edgeBound / edgeTotal) * 100) : null
  const graphClause =
    edgePct === null
      ? ` The graph's own import coverage could not be measured, so treat ${pct}% as ONE pass's figure, not the import graph's.`
      : ` NAMED SEPARATELY (ledger R7): the import EDGES in brain_relationship are bound at ${edgePct}% (${edgeBound} of ${edgeTotal}), produced by a different pass over different rows. ${Math.abs(pct - edgePct) > 10 ? `A ${Math.abs(pct - edgePct)}-point disagreement between two numbers that both describe "import resolution" — read whichever table you actually need, and do NOT substitute one for the other.` : "The two agree within the expected band."}`
  return {
    ...base,
    status,
    value: resolved,
    total,
    percentage: pct,
    description:
      (status === "ok"
        ? `${resolved} of ${total} INTERNAL imports in brain_import resolve to a stored symbol (${pct}%).`
        : `${total - resolved} of ${total} INTERNAL imports in brain_import do NOT resolve to a stored symbol (${pct}% resolved) — this import lane is mostly unbuilt, so cross-file answers miss these dependencies.`) +
      (packageImports > 0
        ? ` ${packageImports} of ${allImports} import(s) are package imports and are excluded from this percentage: they name a dependency, not an indexed symbol.`
        : "") +
      graphClause,
  }
}

/**
 * R9 — `gravity_score` is a raw inbound-edge count, so the tool's "most important
 * symbol" is whichever NAME the analyzer mentions most often, not whichever symbol
 * matters most.
 *
 * Measured on this project before the number was characterised: `String` has
 * complexity **1** and gravity **40,363** (exactly 10x its in-degree of 4,036),
 * while `analyze` has complexity **1,060** and gravity **3,290** — a symbol of
 * complexity 1 outranks a symbol of complexity 1,060 by 12x. The ordering is
 * monotone in in-degree alone.
 *
 * WHY A CHECK AND NOT JUST A FIX: gravity's definition is a product decision, and
 * silently changing the formula would invalidate every stored ranking and every
 * comparison against an older index without saying so. What this check can do is
 * refuse to let the report imply the number means "importance" when it means
 * "mention count". It fails loudly when the top-gravity population is dominated by
 * low-complexity symbols, which is the measurable signature of the defect.
 */
export function checkGravityDiscrimination(rawDb: any, projectId: ProjectID): HealthCheck {
  const base = {
    name: "Gravity Discrimination",
    threshold: { warn: 60, error: 85 },
    remediation:
      "gravity_score is a raw inbound-edge count (in_degree x 10). A high share of top-gravity symbols at trivial complexity means the ranking is measuring name frequency, not importance. Re-weight gravity by complexity, or read it as a mention count and not as importance.",
  }
  let rows: Array<{ complexity: number | null; gravity: number | null; name: string }> = []
  try {
    rows = rawDb
      .prepare(
        `SELECT name, gravity_score AS gravity, complexity
           FROM brain_symbol
          WHERE project_id = ? AND gravity_score IS NOT NULL AND gravity_score > 0
          ORDER BY gravity_score DESC
          LIMIT 50`,
      )
      .all(projectId) as any
  } catch {
    return { ...base, status: "warn", value: 0, total: 0, percentage: 0, description: "gravity_score could not be read from this schema, so its meaning cannot be characterised." }
  }
  if (rows.length === 0) {
    return { ...base, status: "ok", value: 0, total: 0, percentage: 100, description: "no symbols carry a gravity score, so there is no ranking to misread." }
  }
  // FALSE-POSITIVE GUARD (found while wiring ledger D1; the gate that exercises this
  // check planted a 400-file fixture of one-line `fn{n}` functions and the check went
  // ERROR at 100%).
  //
  // The check's inference is "the top-gravity population is dominated by trivial
  // symbols, therefore the ranking measures mentions, not importance". That inference
  // needs a corpus where complexity COULD have discriminated — i.e. at least some
  // symbols with real branching. On a corpus whose entire complexity distribution is
  // <= 2, complexity carries no signal anywhere, so "100% of the top-50 are trivial"
  // is a true statement about the CODE and says nothing about the RANKING. Reporting
  // it as an error is the check inventing a defect out of its own input.
  let corpusMaxComplexity = 0
  try {
    const row = rawDb
      .prepare(`SELECT MAX(complexity) AS m FROM brain_symbol WHERE project_id = ?`)
      .get(projectId) as any
    corpusMaxComplexity = Number(row?.m ?? 0)
  } catch {
    corpusMaxComplexity = 0
  }
  if (corpusMaxComplexity <= 2) {
    return {
      ...base,
      status: "ok",
      value: 0,
      total: rows.length,
      percentage: 100,
      description:
        `NOT MEASURABLE on this corpus: the highest complexity of ANY symbol is ${corpusMaxComplexity}, so a trivial top-50 is a fact about the code and not evidence about the ranking. ` +
        `This check needs symbols that could have discriminated; it reports no verdict rather than a false one.`,
    }
  }

  // A symbol at complexity <= 2 is structurally trivial; if it is in the TOP 50 by
  // gravity, the ranking is being driven by mention frequency rather than importance.
  const trivial = rows.filter((r) => (r.complexity ?? 0) <= 2).length
  const pct = Math.round((trivial / rows.length) * 100)
  const worst = rows[0]
  // The highest-complexity symbol among the top-gravity population, for the contrast
  // that makes the defect legible in one line.
  const maxCx = rows
    .filter((r) => (r.complexity ?? 0) > 0)
    .sort((a, b) => (b.complexity ?? 0) - (a.complexity ?? 0))[0]
  const status: HealthStatus = pct >= 85 ? "error" : pct >= 60 ? "warn" : "ok"
  return {
    ...base,
    status,
    value: trivial,
    total: rows.length,
    percentage: pct,
    description:
      `${trivial} of the top ${rows.length} symbols by gravity_score have complexity <= 2 (${pct}%). ` +
      `The top symbol is "${worst.name}" (gravity ${worst.gravity}, complexity ${worst.complexity ?? 0})` +
      (maxCx && (maxCx.complexity ?? 0) > 10
        ? `, while "${maxCx.name}" reaches complexity ${maxCx.complexity} at gravity ${maxCx.gravity}.`
        : `.`) +
      (status === "ok"
        ? " The ranking discriminates."
        : " gravity_score is a raw in-degree count: the highest-gravity symbols are the names the analyzer mentions most often. Read it as a mention count, NOT as importance."),
  }
}

// ─── Fast Pre-Flight Check (for tool pre-flight) ───────────────────────────
/**
 * Lightweight pre-flight check for individual tool usage.
 * Only runs the 3 fastest checks (byte bounds for target file, syntax errors, orphan targets).
 * Returns a simple go/no-go with specific warnings.
 */
export async function preFlightCheck(
  projectId: ProjectID,
  context: { fileId?: string; symbolName?: string },
): Promise<{
  ok: boolean
  warnings: string[]
  fixes: string[]
}> {
  const rawDb = await BrainDatabase.getRawInstance(projectId, { readonly: true })
  const warnings: string[] = []
  const fixes: string[] = []

  // Check 1: Does the target file have syntax errors?
  if (context.fileId) {
    const syntaxRow = rawDb.prepare(`
      SELECT has_syntax_errors FROM brain_file WHERE id = ? AND project_id = ?
    `).get(context.fileId, projectId) as any
    if (syntaxRow?.has_syntax_errors) {
      warnings.push("Target file has recorded syntax errors. Byte bounds may be incorrect.")
      fixes.push("Use bb_search mode=symbol to manually review the file. Avoid bb_edit on this file.")
    }
  }

  // Check 2: Does the target symbol have byte bounds?
  if (context.symbolName && context.fileId) {
    const boundsRow = rawDb.prepare(`
      SELECT byte_start, byte_end FROM brain_symbol
      WHERE file_id = ? AND name = ? AND project_id = ?
      LIMIT 1
    `).get(context.fileId, context.symbolName, projectId) as any
    if (boundsRow && (boundsRow.byte_start === null || boundsRow.byte_end === null)) {
      warnings.push(`Symbol "${context.symbolName}" has NULL byte bounds. Edits may be imprecise.`)
      fixes.push("Run bb_health with refresh=true and wait=true to reindex this file, or use line-based editing.")
    }
  }

  // Check 3: Global index emptiness
  const symbolCount = (rawDb.prepare(`
    SELECT COUNT(*) as count FROM brain_symbol WHERE project_id = ?
  `).get(projectId) as any)?.count ?? 0

  if (symbolCount < 100) {
    warnings.push("Brain index is nearly empty. Most tools will return no results.")
    fixes.push("Run bb_health with refresh=true to index the project first.")
  }

  return {
    ok: warnings.length === 0,
    warnings,
    fixes,
  }
}

// ─── Formatting ─────────────────────────────────────────────────────────────

export function formatHealthReport(report: IndexHealthReport): string {
  const barLen = 20
  const filled = Math.round((report.overallHealth / 100) * barLen)
  const bar = "█".repeat(filled) + "░".repeat(barLen - filled)

  // A64.V1: the verdict leads, and the percentage is qualified by it. `92%` on
  // its own reads as a health judgement; on an EMPTY index it is 11 of 12
  // checks passing vacuously, and the verdict is what makes that visible.
  const verdictWord: Record<IndexHealthReport["verdict"], string> = {
    healthy: "HEALTHY",
    degraded: "DEGRADED",
    broken: "BROKEN",
    empty: "EMPTY — nothing is indexed",
  }
  let output = `INDEX HEALTH: ${report.overallHealth}%  [${bar}]  ${verdictWord[report.verdict]}\n`
  if (report.verdict === "empty") {
    output += `  ↑ the score above counts checks that pass because there is NO DATA to be malformed.\n`
    output += `    It is not a measure of an index's quality. Run: bb index "<project path>"\n`
  }
  output += `Project: ${report.projectId}\n`
  output += `Time: ${new Date(report.timestamp).toISOString()}\n`
  output += `Status: ${report.summary.ok} OK / ${report.summary.warn} WARN / ${report.summary.error} ERROR (${report.summary.scored} scored + ${report.summary.informational} informational)\n`

  const s = report.staleness
  const stalenessScope = s.complete
    ? `all ${s.total} indexed files`
    : `a ${s.sampleSize}-file sample of ${s.total} — a LOWER BOUND, not a total`
  output += `Staleness (${s.basis}): ${s.fresh} fresh | ${s.stale} stale | ${s.missing} missing | ${s.unclassified} unclassified — ${stalenessScope}${s.verifiedByContent > 0 ? `, ${s.verifiedByContent} verified by content` : ""}\n`

  if (!report.indexStatus.recorded) {
    output += `Index status: UNRECORDED — this project has no brain_index_status row, so completeness is not knowable from the index.\n`
  } else {
    const i = report.indexStatus
    output += `Index status: recorded=${i.status ?? "null"} indexed=${i.indexedFiles ?? "?"}/${i.totalFiles ?? "?"}${i.shortfall ? ` — INCOMPLETE, ${i.shortfall} file(s) never written` : ""}\n`
  }
  output += "\n"

  const icon = (s2: HealthStatus) => s2 === "ok" ? "✅" : s2 === "warn" ? "⚠️" : "❌"

  for (const check of report.checks) {
    const pctStr = check.percentage !== undefined ? ` (${check.percentage}%)` : ""
    // A64.V1: an informational check is not a verdict, so it does not get the
    // same icon a scored pass gets. It previously rendered with a bare ✅,
    // indistinguishable on the terminal from a check that was actually run and
    // actually passed.
    const mark = check.kind === "informational" ? "ℹ️ " : icon(check.status)
    const scope = check.kind === "informational" ? " [informational — not scored]" : ""
    output += `${mark} ${check.name}: ${check.value.toLocaleString()}${check.total ? ` / ${check.total.toLocaleString()}` : ""}${pctStr}${scope}\n`
    output += `   ${check.description}\n`
    if (check.remediation) {
      output += `   🔧 ${check.remediation}\n`
    }
    if (check.sample && check.sample.length > 0) {
      output += `   Sample: ${check.sample.slice(0, 3).join(", ")}\n`
    }
    output += "\n"
  }

  return output
}
