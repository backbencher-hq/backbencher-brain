// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the handler for bb_patterns: it parses the arguments,
// enforces the page and confidence bounds, calls the two canonical pattern engines,
// renders the bounded answer with its census and staleness truth, and (only when
// asked) persists the run.
// WHICH TOOL IT SERVES — bb_patterns (read, requiresIndex true, modes: orphaned, all).
// WHY IT IS SHAPED THIS WAY — every number in the answer must be named: the census is
//   separate from the displayed page, a suppressed candidate is counted, a refused
//   usage row is counted, and a stale finding is flagged without claiming the read
//   repaired it. The tool opens the index byte-read-only; an unindexed project is a
//   named refusal, never a clean zero. `limit` is a bounded page (maximum 500), and a
//   requested class keeps one slot on that page even when a higher-ranked class fills
//   it, because a caller that asked for framework findings must not receive none.
// WHERE ITS EVIDENCE LIVES — docs/tools/bb_patterns.md, docs/BB_PATTERNS.md,
//   validation/tools/bb_patterns/**; gates: `bun run script/m13/verify-patterns-handler-contract.ts`,
//   `bun run script/m13/verify-patterns-contract.ts`,
//   `bun run script/m20/verify-patterns-pagination-history.ts`.
// EDIT TOGETHER WHEN THIS FILE CHANGES — descriptor.ts (schema/defaults/bounds),
//   script/tool-docs/curation/bb_patterns.ts, the generated page, and the gates above.
// CONTRACTS IT MUST NOT BREAK — byte-read-only reads (only an explicit recordRun
//   writes, and only analysis-history records), bounded page with a named maximum,
//   declared census, per-finding [stale] markers with manual-only remediation, and
//   no fabricated evidence: the answer reports what the index says.
// ─────────────────────────────────────────────────────────────────────────────

import type { ToolHandler } from "../shared"
import { derivedStaleness, textResult } from "../shared"
import { BrainDatabase } from "../../../brain/database"
import { PatternBrainTools } from "../../../ast/tools"
import { detectOrphans } from "../../../intelligence/patterns/orphans"
import { getAnalysisHistory, executeAnalysis } from "../../../intelligence/analysis/run-history"
import { FRESHNESS_REMEDIATION_MANUAL_ONLY, type FreshnessSummary } from "../../../brain/freshness"
import type { AnalysisFindingInput } from "../../../intelligence/contracts"

/** The documented default page size. */
const DEFAULT_LIMIT = 20
/**
 * The largest page the tool answers. Above this the answer is refused by name: the
 * census in the answer already names the whole population and its per-rule split, so
 * a caller never needs an unbounded page to learn what exists.
 */
const MAX_LIMIT = 500
/** Findings returned in a `history` answer; the total is always declared. */
const HISTORY_FINDINGS_WINDOW = 200
/**
 * Ceiling on the census an explicit `recordRun` persists. A run records the whole
 * analysed set (never the displayed page), so the next run cannot auto-resolve a live
 * finding that was merely off-page; when the census is larger than this, the answer
 * says how many findings were not recorded rather than truncating silently.
 */
const RECORD_RUN_CENSUS_CAP = 50_000
/**
 * The default wall-clock ceiling for a scan, in milliseconds.
 *
 * `limit` bounds the PAGE; it never bounded the SCAN, and a page of two rows cost
 * 126 s wall / 45 s process CPU on a 5,711-file, 980,916-relationship index — past
 * the 90 s MCP client timeout. A caller that asks for two rows has asked for two
 * rows' worth of reading, not for the whole relationship table to be aggregated
 * first.
 *
 * 60 s is a SAFETY NET, not a performance target. It exists so a pathological index
 * yields a declared `PARTIAL` answer instead of the client's silent 90 s timeout,
 * and it is deliberately well above the honest cost of a real scan, because a
 * ceiling that fires on a normal call is worse than no ceiling: it turns a complete
 * census into a stated sample for no reason. Measured on a 5,711-file / 980,916-
 * relationship index at load average 17.9, the complete scan costs 12.8-18.2 s cold
 * and warm, so a 20 s ceiling already fired on real calls and answered `0 candidate(s)
 * AT LEAST` for a project that holds 5,784. That is the failure this value prevents.
 *
 * `timeBudgetMs: 0` still asks for no bound at all, and a caller that knows its index
 * is large can lower the ceiling on purpose.
 */
const DEFAULT_SCAN_TIME_BUDGET_MS = 60_000
/** The largest ceiling a caller may request; 0 is the documented "no clock bound". */
const MAX_SCAN_TIME_BUDGET_MS = 600_000

type Opened = { rawDb: any } | { error: string }

/** Open the index byte-read-only, turning a missing index into a named refusal. */
async function openReadOnly(projectId: string): Promise<Opened> {
  try {
    return { rawDb: await BrainDatabase.getRawInstance(projectId as any, { readonly: true }) }
  } catch (error: any) {
    return { error: String(error?.message ?? error) }
  }
}

/** Resolve and bound `limit`; a refusal is returned as text rather than thrown. */
function resolveLimit(value: unknown): { limit: number } | { error: string } {
  if (value === undefined || value === null) return { limit: DEFAULT_LIMIT }
  const limit = Number(value)
  if (!Number.isFinite(limit) || !Number.isInteger(limit) || limit < 0) {
    return { error: `bb_patterns: limit must be a whole number >= 0 (got ${String(value)})` }
  }
  if (limit > MAX_LIMIT) {
    return {
      error:
        `bb_patterns: limit ${limit} exceeds the maximum page size ${MAX_LIMIT} — this tool answers one bounded page. ` +
        `The answer's [scan: …] line names the full census and the per-rule breakdown, so a smaller page still tells you what exists.`,
    }
  }
  return { limit }
}

/**
 * Resolve `timeBudgetMs`. 0 is meaningful here — it is the documented "no clock
 * bound, give me the complete census" — so the bound is enforced on the non-zero
 * side only, by name, rather than silently clamped.
 */
function resolveTimeBudget(value: unknown): { budget: number } | { error: string } {
  if (value === undefined || value === null) return { budget: DEFAULT_SCAN_TIME_BUDGET_MS }
  const budget = Number(value)
  if (!Number.isFinite(budget) || !Number.isInteger(budget) || budget < 0) {
    return { error: `bb_patterns: timeBudgetMs must be a whole number >= 0 (got ${String(value)}) — 0 means no clock bound` }
  }
  if (budget > MAX_SCAN_TIME_BUDGET_MS) {
    return {
      error:
        `bb_patterns: timeBudgetMs ${budget} exceeds the maximum ${MAX_SCAN_TIME_BUDGET_MS} (10 minutes). ` +
        `A longer wall-clock ceiling is not a page bound and this tool will not accept one.`,
    }
  }
  return { budget }
}

/** Resolve `confidenceThreshold`; the argument boundary also enforces 0..1. */
function resolveThreshold(value: unknown): { threshold: number } | { error: string } {
  if (value === undefined || value === null) return { threshold: 0 }
  const threshold = Number(value)
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
    return { error: `bb_patterns: confidenceThreshold must be between 0 and 1 (got ${String(value)})` }
  }
  return { threshold }
}

/**
 * Staleness footer for a read that does not refresh. The tool only REPORTS that a
 * finding's file changed after indexing; it never reindexes, so the remediation must
 * be the manual one and must not name an option this schema does not publish.
 */
function stalenessFooter(summary: FreshnessSummary): string {
  const staleish = summary.stale + summary.missing
  if (staleish === 0) return ""
  const total = summary.fresh + summary.stale + summary.missing
  return `\n${summary.stale} stale, ${summary.missing} missing of ${total} findings' files — ${FRESHNESS_REMEDIATION_MANUAL_ONLY.dir}`
}

type PersistablePattern = {
  type?: string
  description?: string
  severity?: string
  confidence?: number
  evidence?: unknown[]
  location?: { file?: string; line?: number; symbol?: string }
  fingerprint?: string
}

/** Map engine findings onto the analysis-history record shape (the whole census). */
function toFindingInputs(patternFindings: PersistablePattern[]): AnalysisFindingInput[] {
  return patternFindings.map((item) => ({
    fingerprint: item.fingerprint ?? `${item.type ?? "pattern"}:${item.location?.file ?? "?"}:${item.location?.line ?? "?"}`,
    rule: item.type ?? "pattern",
    title: item.description ?? item.type ?? "pattern finding",
    severity: (item.severity ?? "info") as AnalysisFindingInput["severity"],
    confidence: item.confidence ?? null,
    evidence: (item.evidence ?? []) as AnalysisFindingInput["evidence"],
    location: item.location?.file ? `${item.location.file}:${item.location.line ?? "?"}` : null,
  }))
}

/**
 * L8: THE PARSE-COMPLETENESS DECLARATION — the input assumption this tool
 * silently relies on.
 *
 * An orphan finding means "no inbound edge names this symbol". That inference is
 * only sound if the index actually PARSED the code that would have produced the
 * edge. Ledger L8 measured the opposite: `script/m14/differential.ts` was stored
 * with `line_count` 4,578 against 31,662 lines on disk, i.e. 85.5% of the file
 * never reached the index, `error_report` was NULL, and five of the five
 * top-ranked orphan candidates were `export function`s that file calls directly.
 * `bb_patterns` reported all five at 70% confidence with nothing in the answer
 * saying its input was truncated.
 *
 * The tool cannot repair the parse from here — reindexing is the fix, and that is
 * a write the read path must not perform. What it CAN do is stop presenting the
 * census as if the input were complete: measure how much of the indexed corpus
 * shows a parse shortfall, and say so on every answer that reports candidates.
 *
 * TWO independent shortfall signals, each something the indexer already recorded:
 *
 *   1. `brain_file.has_syntax_errors = 1` — the parser said so.
 *   2. `MAX(brain_symbol.line_end) > brain_file.line_count` — the file is stored
 *      with a line_count SHORTER than its own symbols' extents, which is
 *      arithmetically impossible in a whole-file parse. This is the signal that
 *      catches the L8 shape, where `error_report` was NULL and the syntax flag was
 *      0, so signal 1 alone would have missed it entirely.
 *
 * Returns `null` when the probe cannot run — "not measured", never zero.
 */
/**
 * The ONE partial-parse probe, answering both questions the answer needs.
 *
 * WHY THIS IS ONE FUNCTION AND ONE QUERY. Two callers used to run this predicate
 * separately on every orphaned call: `parseCompleteness` reduced it to four counts
 * (total, syntax-errored, extents-only, union) for the footer, and
 * `partialParseFiles` ran the SAME `EXISTS` over `brain_symbol` again to get the
 * paths the ranking needs. The predicate is identical and the path list is a
 * superset of everything the counts describe, so the second pass was pure waste —
 * measured 1,266 ms on a 5,710-file / 262,865-symbol index, on a tool whose whole
 * problem is that it costs too much.
 *
 * So the single statement reads the files the union selects, with the two signals
 * as COLUMNS, and every number is then a reduction over at most a few hundred rows
 * in JS. The counts and the predicate are derived from the same rows, which also
 * removes the class of defect where a footer says "251 files are partial" while the
 * ranking consults a different set.
 *
 * `totalFiles` is a separate, indexed count because it describes the WHOLE file
 * universe rather than the partial subset.
 *
 * Returns `null` when the probe cannot run. The caller must then say the ranking is
 * unqualified rather than silently rank as if every file were complete.
 */
function partialParseFacts(rawDb: any, projectId: string): {
  totalFiles: number
  incompleteFiles: number
  syntaxErrorFiles: number
  extentsBeyondLineCount: number
  isPartialFile: ((relativeFile: string) => boolean) | null
  note: string | null
} | null {
  try {
    const rows = rawDb
      .prepare(
        `SELECT f.relative_path AS rel,
                f.has_syntax_errors AS syntaxErrors,
                (COALESCE(f.line_count, 0) > 0
                 AND EXISTS (SELECT 1 FROM brain_symbol s
                              WHERE s.file_id = f.id AND COALESCE(s.line_end, 0) > f.line_count)) AS extentsOver
           FROM brain_file f
          WHERE f.project_id = ?
            AND (f.has_syntax_errors = 1
                 OR (COALESCE(f.line_count, 0) > 0
                     AND EXISTS (SELECT 1 FROM brain_symbol s
                                  WHERE s.file_id = f.id AND COALESCE(s.line_end, 0) > f.line_count)))`,
      )
      .all(projectId) as Array<{ rel: string | null; syntaxErrors: number | null; extentsOver: number | null }>
    const totalRow = rawDb
      .prepare(`SELECT COUNT(*) AS c FROM brain_file WHERE project_id = ?`)
      .get(projectId) as { c?: number } | undefined

    let syntaxErrorFiles = 0
    let extentsBeyondLineCount = 0
    const partial = new Set<string>()
    for (const row of rows) {
      const rel = String(row.rel ?? "")
      if (rel.length > 0) partial.add(rel)
      const syntax = Number(row.syntaxErrors ?? 0) === 1
      // `extentsBeyondLineCount` keeps its historical meaning: the files the extents
      // signal finds on its own, i.e. that the syntax flag did NOT already account
      // for. The union is what the note quotes.
      const extents = Number(row.extentsOver ?? 0) === 1
      if (syntax) syntaxErrorFiles++
      else if (extents) extentsBeyondLineCount++
    }
    const incompleteFiles = rows.length
    const totalFiles = Number(totalRow?.c ?? 0)
    if (incompleteFiles === 0) {
      return {
        totalFiles,
        incompleteFiles: 0,
        syntaxErrorFiles,
        extentsBeyondLineCount,
        isPartialFile: () => false,
        note: null,
      }
    }
    return {
      totalFiles,
      incompleteFiles,
      syntaxErrorFiles,
      extentsBeyondLineCount,
      isPartialFile: (relativeFile: string) => partial.has(relativeFile),
      note:
        `ORPHAN DETECTION INPUT IS PARTIAL: ${incompleteFiles} of ${totalFiles} indexed file(s) did not parse completely ` +
        `(${syntaxErrorFiles} recorded a syntax error; ${extentsBeyondLineCount} store symbols whose line extents run past their own ` +
        `recorded line_count, which a whole-file parse cannot produce). An orphan is "no inbound edge", and a region that never ` +
        `reached the index cannot have emitted one — so a candidate in one of those files may be a CALLED function whose call site ` +
        `was never parsed. Treat those candidates as UNVERIFIED, not as dead code. Reindex the affected files to settle it.`,
    }
  } catch {
    return null
  }
}

/**
 * L8 — WHY THE RANKING CONSULTS THE PARTIAL SET AT ALL.
 *
 * `partialParseFacts` above states the input limitation in a footer, which was the
 * honesty half of L8. It was not the whole defect. The reviewer's finding was that
 * `bb_patterns`' TOP-RANKED orphans were provably-called functions living in a file
 * the index silently truncated — and a footer does not change which candidates a
 * caller sees first, so the highest-confidence answer on the page was the one the
 * tool had already measured as untrustworthy.
 *
 * An orphan is an inference from an ABSENCE ("no inbound edge"), and that absence is
 * only a measurement over a file that parsed completely. In a known-partial file the
 * absence is an artefact of the truncation, so the candidate must not outrank a
 * candidate from a file that parsed to its recorded extents.
 *
 * The predicate itself now comes from `partialParseFacts`, which computes the counts
 * and the set from ONE read of the same file rows. It is `null` when that probe could
 * not run — then NOTHING is demoted and the caller must say so, rather than silently
 * ranking as if every file were complete.
 */

/**
 * Order orphan candidates so a candidate from a KNOWN-PARTIAL file sorts BELOW every
 * candidate whose file parsed completely, preserving the engine's own order within
 * each band. Stable and total: the demoted ones are still shown (they are not hidden,
 * because some really are dead code) — they are ranked where their evidence puts them.
 */
function demotePartials<T extends { location?: { file?: string | null } | null }>(
  findings: T[],
  isPartial: ((relativeFile: string) => boolean) | null,
): { ordered: T[]; demoted: number } {
  if (!isPartial) return { ordered: findings, demoted: 0 }
  const complete: T[] = []
  const partial: T[] = []
  for (const f of findings) {
    const file = String(f.location?.file ?? "")
    if (file && isPartial(file)) partial.push(f)
    else complete.push(f)
  }
  return { ordered: [...complete, ...partial], demoted: partial.length }
}

/** Persist a scan as an analysis run. Only reached when the caller asked (recordRun). */async function recordPatternRun(projectId: string, args: Record<string, unknown>, patternFindings: PersistablePattern[], found: number) {
  const recorded = await executeAnalysis({
    projectId: projectId as any,
    kind: "patterns",
    input: { options: args },
    // The FULL analysed set, never the display slice: a recorded run that stored only
    // the page would mark every off-page live finding as resolved on the next run.
    persist: () => toFindingInputs(patternFindings),
  })
  const capped = found > patternFindings.length
  const capNote = capped
    ? ` — CAPPED at ${RECORD_RUN_CENSUS_CAP}; ${found} findings exist and ${found - patternFindings.length} were not recorded, so they will be auto-resolved on the next run`
    : ""
  return { recorded, capNote }
}

export const handler: ToolHandler = async (args, { projectId }) => {
  // ---- bounds and refusals -------------------------------------------------
  const limitResult = resolveLimit(args.limit)
  if ("error" in limitResult) return textResult(limitResult.error, true)
  const limit = limitResult.limit
  const thresholdResult = resolveThreshold(args.confidenceThreshold)
  if ("error" in thresholdResult) return textResult(thresholdResult.error, true)
  const budgetResult = resolveTimeBudget(args.timeBudgetMs)
  if ("error" in budgetResult) return textResult(budgetResult.error, true)
  // `all` is the only silent default; a typo must not become a bigger scan.
  const scopeArg = String(args.scope ?? "all")
  if (scopeArg !== "all" && scopeArg !== "orphaned") {
    return textResult(`bb_patterns: unknown scope: ${scopeArg} (expected all|orphaned)`, true)
  }
  const scope = scopeArg as "all" | "orphaned"

  const opened = await openReadOnly(projectId)
  if ("error" in opened) return textResult(`bb_patterns: ${opened.error}`, true)
  const rawDb = opened.rawDb

  // PATT-001/PATT-020: THE COST EXPOSURE. This tool's scan cost is driven by the
  // CORPUS SIZE — the aggregates run over `brain_relationship`, and the one corpus
  // that ever breached the 5,000 ms target (~981k relationship rows) is not
  // reachable in this environment, so the target has not been re-tested there.
  // The guard is `timeBudgetMs`, which fires correctly and names the phases it
  // skipped. What a caller still cannot tell from the answer alone is how much
  // work "completed" actually did — "2 s because the corpus is small" and "2 s on
  // a huge corpus because the budget was generous" read identically.
  //
  // So measure it — and measure the RIGHT span. The first version started one clock
  // before the corpus probes and read it at RENDER time, so the published "scan work"
  // was really scan + post-scan handler work (`partialParseFacts`, `derivedStaleness`,
  // page ranking, rendering) + the corpus probes. Measured on bettercap: the engine
  // alone was 3,809 ms while the line reported 6,405 ms — 68% of the figure was work
  // the word "scan" did not describe. A cost declaration that measures the wrong span
  // is worse than none, because it looks like evidence.
  //
  // The span below is now taken immediately around the engine call, per branch.
  let scanSpanMs = 0
  const measureScan = async <T>(work: () => Promise<T>): Promise<T> => {
    const startedAt = performance.now()
    try {
      return await work()
    } finally {
      scanSpanMs = performance.now() - startedAt
    }
  }

  // ---- history: a bounded read of persisted runs ---------------------------
  if (args.history === true) {
    try {
      const history = await getAnalysisHistory(projectId, "patterns", limit)
      const findingsTotal = history.findings.length
      const findings = history.findings.slice(0, HISTORY_FINDINGS_WINDOW)
      return textResult(JSON.stringify({
        runs: history.runs,
        summary: history.summary,
        findings,
        findingsTotal,
        findingsReturned: findings.length,
        findingsWindow: HISTORY_FINDINGS_WINDOW,
        findingsTruncated: findingsTotal > findings.length,
      }, null, 2))
    } catch (error: any) {
      return textResult(`bb_patterns: ${String(error?.message ?? error)}`, true)
    }
  }

  // The corpus this scan has to read. Measured here, before the scan, because the
  // cost claim is about the INPUT — and the input is exactly what a caller cannot
  // see. `null` means the count itself failed; it is never rendered as 0, because
  // "0 rows" and "could not measure" are different statements.
  const corpus = ((): { relationships: number | null; symbols: number | null; files: number | null } => {
    const count = (table: string): number | null => {
      try {
        const row = rawDb.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c?: number } | undefined
        return typeof row?.c === "number" ? row.c : null
      } catch {
        return null
      }
    }
    return { relationships: count("brain_relationship"), symbols: count("brain_symbol"), files: count("brain_file") }
  })()

  /**
   * PATT-001 / PATT-020 — the cost exposure, declared rather than left to be inferred.
   *
   * The measured scaling law (2026-12-11, interleaved A/B in one process) is that the
   * scan is NOT row-proportional over the measurable range: 63,796 relationship rows
   * cost 1,459 ms and 112,221 rows cost 1,399 ms — 1.76x the rows for 0.96x the work.
   * That does NOT license a promise for much larger corpora: the cost carries a
   * substantial fixed term plus per-phase constants, and the corpus that breached the
   * 5,000 ms target (~981k rows) was on a store unavailable here, so the breach has
   * never been re-tested.
   *
   * What the caller gets instead of a promise: the corpus size that was scanned, the
   * wall time it took, and a statement of which regime the answer is in.
   */
  const costExposure = (timeBudgetMs: number, exhausted: boolean, phasesSkipped: number): string => {
    // The MEASURED engine span, not the time since some earlier point in the handler.
    const elapsed = Math.round(scanSpanMs)
    const rel = corpus.relationships
    const corpusText = rel === null
      ? "corpus size COULD NOT BE MEASURED"
      : `${rel.toLocaleString("en-US")} relationship row(s), ${(corpus.symbols ?? 0).toLocaleString("en-US")} symbol(s), ${(corpus.files ?? 0).toLocaleString("en-US")} file(s)`
    // The budget regime is the only thing bounding cost on an arbitrarily large corpus.
    const guard = timeBudgetMs === 0
      ? "NO CLOCK BOUND was requested, so a very large corpus would run to completion however long that takes"
      : exhausted
        ? `the ${timeBudgetMs} ms ceiling FIRED and ${phasesSkipped} phase(s) did not run, so this answer is bounded by the ceiling rather than by the corpus`
        : `the ${timeBudgetMs} ms ceiling did not fire, so the scan completed on this corpus`
    return `\n[scan-cost: ${elapsed} ms of scan work on ${corpusText}. Guard: ${guard}. ` +
      `COST GROWS WITH CORPUS SIZE — the scan is a set of aggregates over the relationship table, and the recorded cost floor was ` +
      `measured on a corpus ~8.8x larger than the largest one reachable here (981k vs 112k rows, where a 15 s floor was recorded). ` +
      `That larger corpus is NOT available in this environment, so an unbounded-time outcome at that scale has never been re-tested; ` +
      `set \`timeBudgetMs\` whenever the corpus is large or unknown and treat a fired ceiling as a sample, not a census]`
  }

  // A recording call asks the engines for the census (bounded by the cap) and
  // displays a slice of it; a plain call asks only for the page it will show.
  const enginePage = args.recordRun === true ? RECORD_RUN_CENSUS_CAP : limit

  try {
    // ---- orphaned scope ----------------------------------------------------
    if (scope === "orphaned") {
      const report = await measureScan(() => detectOrphans(projectId as any, {
        minConfidence: thresholdResult.threshold,
        maxResults: enginePage,
        timeBudgetMs: budgetResult.budget,
      }))
      // L8: rank a candidate from a KNOWN-PARTIAL file below every candidate whose file
      // parsed completely, BEFORE the page is cut. Cutting first and annotating after
      // would leave the top of the page exactly as misleading as the reviewer measured:
      // the highest-ranked entries were the ones the tool had already judged
      // untrustworthy. The engine's own order is preserved inside each band.
      // ONE probe answers both the ranking predicate and the footer counts. These
      // used to be two functions running the same `EXISTS` over `brain_symbol`.
      const parseFacts = partialParseFacts(rawDb, projectId as string)
      const isPartialFile = parseFacts?.isPartialFile ?? null
      const ranked = demotePartials(report.findings as any[], isPartialFile)
      const items = ranked.ordered.slice(0, limit)
      const derived = derivedStaleness(rawDb, projectId as any, items.map((finding) => finding.location.file))
      const lines = items.map((finding) => {
        const where = finding.location.symbol || finding.location.file
        const stale = derived.isStale(finding.location.file) ? " [stale]" : ""
        return `  ${finding.rule} ${where} — ${finding.location.file}:${finding.location.line} (${Math.round(finding.confidence * 100)}%)${stale}`
      })
      const census = Number(report.summary?.candidatesTotal ?? items.length)
      const byRule = Object.entries(report.summary?.candidatesByRule ?? {} as Record<string, number>)
        .sort((a: any, b: any) => b[1] - a[1]).map(([rule, count]) => `${rule}=${count}`).join(" ")
      const suppressed = (report.summary as any)?.suppressedByReason as Record<string, number> | undefined
      const suppressedLine = suppressed
        ? `\n[suppressed: ${Object.entries(suppressed).filter(([, count]) => count > 0).map(([key, count]) => `${key}=${count}`).join(" ") || "nothing"}]`
        : ""
      // PATT-023: a DECLARED framework convention may be the only caller of a file.
      // When one suppressed a finding, say so, name the convention and its reason,
      // and list the table that would apply — never hide a finding behind a path rule.
      const fw = (report.summary as any)?.frameworkEntryPoints as
        | { suppressed: number; byConvention: Record<string, number>; conventionsDeclared: Array<{ id: string; framework: string; reason: string }>; note: string }
        | undefined
      // PATT-024: the name channel clears on an EXECUTABLE reference, not on an
      // occurrence. Say so, because a reader must be able to tell which channel
      // cleared a finding and on what evidence.
      const nc = (report.summary as any)?.nameChannelPosition as
        | { rule: string; excluded: string[]; measuredOnBettercap: { distinctNamesBefore: number; distinctNamesAfter: number; namesNoLongerClearing: number; fraction: number }; whitelistRejected: { why: string }; note: string }
        | undefined
      const nameChannelLine = nc === undefined
        ? `\n[name-channel: NOT DECLARED — this engine build did not publish the name-channel rule, so what an attributable name mention had to be is UNESTABLISHED]`
        : `\n[name-channel: a name clears a candidate unless every row naming it is one the analyzer itself marks non-declaring (excluded: ${nc.excluded.join(", ")}). ` +
          `Measured on bettercap: ${nc.measuredOnBettercap.namesNoLongerClearing} of ${nc.measuredOnBettercap.distinctNamesBefore} names ` +
          `(${(nc.measuredOnBettercap.fraction * 100).toFixed(1)}%) no longer clear on such a row alone. ` +
          `A position WHITELIST was rejected after measurement — it dropped 55.7% of names including real identifier_usage and go_exported_identifier references. ` +
          `DECLARED RESIDUAL: a comment or i18n string the analyzer never turned into a row was never in this channel; the rest needs analyzer-side position recording.]`
      const frameworkLine = fw === undefined
        ? `\n[framework-entry-points: NOT DECLARED — this engine build did not publish the framework convention table, so whether a path convention hid a finding is UNESTABLISHED]`
        : fw.suppressed > 0
          ? `\n[framework-entry-points: ${fw.suppressed} declaration(s) were NOT reported as orphans because a DECLARED framework convention invokes them — ` +
            `${Object.entries(fw.byConvention).map(([id, n]) => `${id}=${n}`).join(" ") || "none"}. ` +
            `Evidence beats convention: a file with a real inbound reference is never suppressed this way. ` +
            `Conventions in force: ${fw.conventionsDeclared.map((c) => `${c.id} (${c.framework})`).join(", ")} — each carries the reason the framework invokes that path, and the table is declared in src/intelligence/patterns/framework-entry-points.ts]`
          : `\n[framework-entry-points: none fired on this scan — no finding was suppressed by a framework path convention. Declared and in force: ${fw.conventionsDeclared.map((c) => c.id).join(", ")}]`
      // PATT-025: a hardcoded table's failure mode is the framework it does not list.
      // Say which frameworks this corpus actually has and which the table covers, so
      // the gap is visible instead of reading as "nothing needed suppressing".
      const cov = (fw as any)?.coverage as
        | { present: Array<{ framework: string; files: number }>; covered: string[]; uncovered: Array<{ framework: string; files: number }> }
        | undefined
      const frameworkCoverageLine = cov === undefined
        ? `\n[framework-coverage: NOT DECLARED — this engine build did not publish the framework census, so whether an undeclared framework's entry points are in this census is UNESTABLISHED]`
        : cov.present.length === 0
          ? `\n[framework-coverage: the index records NO framework type for this project, so no framework convention could apply and none is claimed]`
          : cov.uncovered.length === 0
            ? `\n[framework-coverage: every framework the index records (${cov.present.map((p) => `${p.framework}=${p.files}`).join(", ")}) is covered by a declared convention]`
            : `\n[framework-coverage: the index records ${cov.present.length} framework type(s); ${cov.covered.length} covered, ` +
              `${cov.uncovered.length} NOT covered — ${cov.uncovered.map((u) => `${u.framework} (${u.files} file(s))`).join(", ")}. ` +
              `Entry points in an UNCOVERED framework are NOT filtered from this census: a framework-invoked file there can still be reported as an orphan. ` +
              `Covered by the declared table: ${cov.covered.join(", ") || "none"}.]`
      const usageEvidence = (report.summary as any)?.unverifiedUsageEdges
      const importResolution = (report.summary as any)?.importResolution
      // The evidence channels are part of the answer, not decoration: refused usage
      // rows are why a candidate can be reported, and import resolution states how far
      // the file-clearance channel could be carried.
      //
      // W10: the imports half used to print `${resolvedToAFile} resolved` beside a bare
      // "imports:" label, which read as "how many imports the index resolved". It is not
      // that. `resolvedToAFile` is the ORPHAN ENGINE'S OWN path-walk — it re-resolves each
      // raw specifier against the indexed path set (`resolveAgainst`) and counts the ones
      // it could name a FILE for; it never reads `brain_relationship.target_symbol_id`.
      // Measured on this project: it printed `0 resolved` for 33,890 rows while the store
      // held **24,676 bound** imports. The two numbers answer different questions, and
      // putting the engine's zero next to the word "imports" made it a false claim about
      // the store. Label it for what it measures, and state the store's own number beside
      // it so a reader can see the two are not the same measurement.
      let storeBoundImports: number | null = null
      try {
        const row = rawDb
          .prepare(
            `SELECT COUNT(*) AS bound FROM brain_relationship
              WHERE project_id = ? AND relationship_type = 'imports' AND target_symbol_id IS NOT NULL`,
          )
          .get(projectId) as { bound?: number } | undefined
        storeBoundImports = Number(row?.bound ?? 0)
      } catch {
        storeBoundImports = null
      }
      const storeClause = storeBoundImports === null
        ? `store: the bound-target count could not be read, so whether the index resolved these imports is UNKNOWN`
        : `store: ${storeBoundImports} of ${importResolution?.rowsSeen ?? 0} import edge(s) carry a bound target_symbol_id (the INDEX's own resolution, a different measurement from the engine's path-walk above — read both, they are not meant to agree)`
      const evidenceLine = usageEvidence && importResolution
        ? `\n[usage-evidence: refused ${usageEvidence.total} row(s) (selfLoop=${usageEvidence.byReason?.selfLoop ?? 0}, inferred=${usageEvidence.byReason?.inferred ?? 0}, lowConfidence=${usageEvidence.byReason?.lowConfidence ?? 0}); ` +
          `imports: ${importResolution.rowsSeen} row(s), ${importResolution.attributedToASourceFile} attributed to a file, ${importResolution.resolvedToAFile} resolved by THIS ENGINE'S path-walk, ${importResolution.filesClearedByImport} file(s) cleared; ${storeClause}]`
        : ""
      // PATT-016: the per-language CALL RESOLUTION rate, weakest first.
      //
      // This is the number that decides whether the census above is worth reading. An
      // orphan is "no inbound edge", so in a language whose references mostly fail to
      // resolve, a finding and a missed reference are the SAME observation. Printed
      // unconditionally when present (not only when low), because a reader who is told
      // "12.5% tsx" can discount the page and a reader who is told nothing cannot.
      const callResolution = (report.summary as any)?.callResolution as
        | { byLanguage: Array<{ language: string; namedReferences: number; resolvedReferences: number; rate: number }>; weakestLanguage: string | null; languageCount: number }
        | undefined
      const resolutionLine = callResolution === undefined
        ? ""
        : (() => {
            const shown = callResolution.byLanguage.filter((r) => r.namedReferences >= 100).slice(0, 6)
            if (shown.length === 0) {
              return `\n[call-resolution: NONE MEASURED — no language produced 100+ named usage edges, so how much of this graph the census rests on is UNESTABLISHED]`
            }
            const items = shown.map((r) => `${r.language} ${(r.rate * 100).toFixed(1)}% (${r.resolvedReferences}/${r.namedReferences})`)
            const weak = shown.filter((r) => r.rate < 0.5).map((r) => r.language)
            const verdict = weak.length
              ? ` — WEAK in ${weak.join(", ")}: a candidate there may be a reference the analyzer could not resolve rather than dead code`
              : ` — every language shown resolves most of its references`
            return `\n[call-resolution: ${items.join(", ")}${verdict}. Resolved/named usage edges BY THE SOURCE LANGUAGE - this BOUNDS one error source (edges the analyzer wrote but could not resolve) and is NOT a precision estimate: a reference that produced no row at all is invisible to it, so a high rate does not certify the census]`
          })()
      const dispatchBlock = (report.summary as any)?.dispatchBlindSpot as
        | {
            uniqueName: number
            ambiguousName: number
            why: string
            measuredElsewhere?: {
              corpus?: string
              findings?: number
              uniqueNameFalseOrphanRate?: number
              uniqueNameSample?: number
              ambiguousNameFalseOrphanRate?: number
              ambiguousNameSample?: number
            }
          }
        | undefined
      // PATT-021: the class of finding this tool CANNOT settle, and what it measured
      // when someone settled it by hand.
      //
      // An orphan here is "no inbound edge". For an ambiguous name the mention that
      // would have cleared the candidate was DISCARDED as unattributable, so the
      // finding and a missed reference are the same observation. The answer used to
      // print both classes at one confidence with no hint that one is far weaker; this
      // line is printed whenever the block exists, because a reader told the split can
      // discount the page and a reader told nothing cannot — the rule the
      // [call-resolution] line already follows.
      const dispatchLine = dispatchBlock === undefined
        ? `\n[dispatch-blindspot: NOT DECLARED — this engine build did not report the ambiguity split, so how much of the census is unattributable is UNESTABLISHED]`
        : (() => {
            const total = dispatchBlock.uniqueName + dispatchBlock.ambiguousName
            if (total === 0) {
              return `\n[dispatch-blindspot: no symbol candidate was classified, because none was published]`
            }
            const ambPct = (dispatchBlock.ambiguousName / total) * 100
            const m = dispatchBlock.measuredElsewhere
            const measured = m && m.ambiguousNameSample
              ? ` Measured against source on ${m.corpus ?? "a reference corpus"} (${m.findings ?? "?"} findings): unique-name candidates were ${((m.uniqueNameFalseOrphanRate ?? 0) * 100).toFixed(0)}% false orphans (${m.uniqueNameSample ?? 0} sampled), ambiguous-name candidates ${((m.ambiguousNameFalseOrphanRate ?? 0) * 100).toFixed(0)}% (${m.ambiguousNameSample ?? 0} sampled)`
              : ""
            return `\n[dispatch-blindspot: of ${total} symbol candidate(s), ${dispatchBlock.uniqueName} have a name declared ONCE (a mention would have been decisive, so the absence is real evidence) and ${dispatchBlock.ambiguousName} (${ambPct.toFixed(0)}%) have a name declared 2+ times — for those, a mention WAS seen and DISCARDED as unattributable, so the finding and a missed reference are the same observation.${measured}. Treat the ambiguous-name rows as LEADS requiring a source check, not as dead code; a use reached by interface dispatch, same-file call, reflection or build-tag variant produces no resolvable edge here]`
          })()
      const provenance = `\n[provenance: ${report.provenance.evidenceClass} via ${report.provenance.engine}; scanned ${report.summary?.scannedSymbols ?? 0} symbol(s) in ${report.summary?.scannedFiles ?? 0} file(s); limitations: ${report.provenance.limitations.length}]${resolutionLine}${dispatchLine}`
      // The CENSUS IS A SAMPLE when the clock cut the scan short, and the line must
      // say so before it says how many. A number that reads "5,784 candidates
      // exist" when the scan stopped early is the same class of defect as a paged
      // answer that calls itself complete: the reader cannot tell the two apart
      // from the number alone, so the number is labelled instead.
      const scanBudget = (report.summary as any)?.budget as
        | { timeBudgetMs: number; exhausted: boolean; phasesCompleted: string[]; phasesSkipped: string[] }
        | undefined
      // Named once so the headline and the budget line cannot disagree about whether
      // this answer is a computed one. `scanBudget === undefined` (an older engine
      // build) is NOT treated as partial: absence of the block is reported by its own
      // line, and inventing partiality from it would be a second guess.
      const scanBudgetExists = scanBudget !== undefined
      const scanBudgetExhausted = scanBudget?.exhausted === true
      const scanBudgetMs = scanBudget?.timeBudgetMs ?? 0
      const orphanCostLine = costExposure(scanBudgetMs, !!scanBudget?.exhausted, scanBudget?.phasesSkipped?.length ?? 0)
      const budgetLine = scanBudget === undefined
        ? `\n[scan-budget: NOT DECLARED — this engine build did not report a budget block, so whether the scan ran to completion is UNESTABLISHED]`
        : scanBudget.exhausted
          ? `\n[scan-budget: PARTIAL — the ${scanBudget.timeBudgetMs} ms ceiling fired, so the census is a SAMPLE of the candidate set, not its size. ` +
            `Ran: ${scanBudget.phasesCompleted.join(", ") || "none"}. Did NOT run: ${scanBudget.phasesSkipped.join(", ")}. ` +
            `Raise \`timeBudgetMs\` (0 = no clock bound) for the complete census]`
          : `\n[scan-budget: complete — the scan finished inside its ${scanBudget.timeBudgetMs} ms ceiling (${scanBudget.timeBudgetMs === 0 ? "no clock bound was requested" : "the ceiling did not fire"}), so the census is the whole candidate set]`
      const countLine = `\n[scan: ${census} orphan candidate(s)${scanBudget?.exhausted ? " AT LEAST (partial scan)" : ""} ${byRule ? `(${byRule})` : ""}; showing ${items.length}${census > items.length ? ` — raise \`limit\` to see more (maximum ${MAX_LIMIT})` : ""}]`
      // L8: the DEMOTION is declared. A reordering nobody can see is indistinguishable
      // from the old ranking, and the reader needs to know that the tail of this page is
      // candidates whose file is a known-partial parse — that is the population where
      // "no inbound edge" is an artefact rather than a measurement. When the probe could
      // not run, say THAT instead: nothing was demoted and the ranking is unqualified.
      const demotionLine = isPartialFile === null
        ? `\n[orphan-ranking: NOT QUALIFIED — the partial-parse probe could not run, so candidates are ranked exactly as the engine emitted them; a known-partial file is NOT demoted and its candidates may outrank complete ones]`
        : ranked.demoted > 0
          ? `\n[orphan-ranking: ${ranked.demoted} of ${ranked.ordered.length} candidate(s) were DEMOTED because their file is a known-partial parse (syntax error, or stored symbol extents past the file's line_count) — every candidate above them comes from a file that parsed completely. The demoted ones are still listed, at the bottom of this page]`
          : `\n[orphan-ranking: no candidate sits in a known-partial file, so this page's order carries no truncation artefact]`
      // L8: an orphan is an inference from an ABSENCE of edges, so the answer owes the
      // reader the state of the input that absence was measured over.
      const parseTruth = parseFacts
      const parseLine = parseTruth === null
        ? `\n[orphan-input: NOT MEASURED — the parse-completeness probe could not run, so whether a "no inbound edge" reading rests on a truncated parse is UNESTABLISHED]`
        : parseTruth.note
          ? `\n[orphan-input: ${parseTruth.note}]`
          : `\n[orphan-input: complete — every one of ${parseTruth.totalFiles} indexed file(s) parsed to its recorded extents, so "no inbound edge" is a measurement over the whole source, not over a truncated one]`
      const footer = stalenessFooter(derived.summary)
      if (args.recordRun === true) {
        const { recorded, capNote } = await recordPatternRun(projectId, args, report.findings as PersistablePattern[], census)
        return textResult(
          `orphaned code (${census} found, ${recorded.report.run.findingCount} recorded) recorded run ${recorded.report.run.id}: ` +
          `new=${recorded.report.newFindings} repeated=${recorded.report.repeatedFindings} resolved=${recorded.report.resolvedFindings}${capNote}\n` +
          `${lines.join("\n") || "  none"}${countLine}${budgetLine}${suppressedLine}${frameworkLine}${frameworkCoverageLine}${nameChannelLine}${orphanCostLine}${evidenceLine}${provenance}${demotionLine}${parseLine}${footer}`,
        )
      }
      // A PARTIAL SCAN MUST NOT READ AS A CLEAN PROJECT.
      //
      // When the clock cut the scan before the clearing channels finished, the engine
      // deliberately does not build a candidate page (a page built from half the
      // clearing channels would rank candidates the missing channel could have cleared
      // — the dangerous direction). The consequence is `candidatesTotal === 0` and an
      // empty page, which is EXACTLY the shape a clean project has. Measured before
      // this guard: `timeBudgetMs:20000` answered
      //
      //   orphaned code (0 found):
      //     none
      //
      // beside a `[scan-budget: PARTIAL …]` line and `scanned 58723 symbol(s) in 0
      // file(s)`. A reader scanning the first two lines — and every downstream
      // consumer that parses the count — reads "this project has no dead code". That
      // is the single most expensive thing this tool can get wrong, because the
      // finding it suppresses is "delete this".
      //
      // So the headline states the ABSENCE OF AN ANSWER, not an absence of orphans,
      // and the page says why it is empty rather than rendering `none`.
      const headline = scanBudgetExists && scanBudgetExhausted
        ? `orphaned code: UNSCANNED — the ${scanBudgetMs} ms budget stopped the scan before the clearing channels finished, so NO candidate set was produced. This is not a clean project and not a count of zero; it is an answer that was not computed.`
        : `orphaned code (${census} found):`
      const emptyPageLine = scanBudgetExists && scanBudgetExhausted
        ? `  (no page: the candidate set was not attempted — see [scan-budget] below. Re-run with a larger \`timeBudgetMs\`, or 0 for no clock bound)`
        : "  none"
      return textResult(`${headline}\n${lines.join("\n") || emptyPageLine}${countLine}${budgetLine}${demotionLine}${suppressedLine}${frameworkLine}${frameworkCoverageLine}${nameChannelLine}${orphanCostLine}${evidenceLine}${provenance}${parseLine}${footer}`)
    }

    // ---- all scope ---------------------------------------------------------
    const result: any = await measureScan(() => PatternBrainTools.detectPatterns(projectId as any, {
      includeOrphaned: args.includeOrphaned !== false,
      includeFramework: args.includeFramework !== false,
      includeAntiPatterns: args.includeAntiPatterns !== false,
      confidenceThreshold: thresholdResult.threshold,
      // The DISPLAYED page is bounded by the caller's limit, not by a larger internal
      // page: the engine keeps one slot per requested class on the page it is asked
      // for, and slicing a bigger page afterwards would discard exactly that promotion.
      maxResults: enginePage,
      // THE BUDGET, forwarded. It was not, and the omission was invisible: this scope
      // accepted `timeBudgetMs`, validated it, published it as a descriptor default
      // of 60000 — and the two engines that do the work never received it. Measured
      // before the fix, `timeBudgetMs:1` on the SampleApp index ran **56.41 / 24.58 /
      // 30.10 s** and the answer carried no `[scan-budget: …]` line at all, while
      // `scope=orphaned` with the same 1 ms returned in 4.49 s and declared PARTIAL.
      // A forwarded budget nobody can print is still silent, so the renderer below
      // is part of this fix rather than a follow-up.
      timeBudgetMs: budgetResult.budget,
    }))
    const allPatterns: any[] = result?.patterns ?? []
    const items = allPatterns.slice(0, limit)
    const derived = derivedStaleness(rawDb, projectId as any, items.map((item: any) => item.location?.file))
    const lines = items.map((item: any) => {
      const stale = derived.isStale(item.location?.file) ? " [stale]" : ""
      return `  [${item.severity}] ${item.type} @ ${item.location?.file}:${item.location?.line} (${Math.round(item.confidence * 100)}%)${stale}`
    })
    const census = Number(result?.scan?.findingsBeforeDisplayLimit ?? result?.statistics?.totalFound ?? allPatterns.length)
    const typeCounts = Object.entries(result?.statistics?.byType ?? {} as Record<string, number>)
      .sort((a: any, b: any) => b[1] - a[1])
      .map(([type, count]) => `${type}=${count}`)
    // THE SAME `[scan-budget: …]` VOCABULARY scope=orphaned uses, deliberately not a
    // second dialect: a reader who has learned that `PARTIAL` means "the census is a
    // SAMPLE, not its size" must not have to relearn it because they changed scope.
    //
    // `budget === undefined` (an older engine build, or a branch that ran no engine)
    // is NOT treated as partial — absence of the block is reported by its own line
    // rather than guessed into a claim, exactly as the orphaned path does.
    const allBudget = result?.budget as
      | {
          timeBudgetMs: number
          exhausted: boolean
          phasesCompleted: string[]
          phasesSkipped: string[]
          byEngine?: { orphans: { completed: string[]; skipped: string[] }; rules: { completed: string[]; skipped: string[] } }
        }
      | undefined
    const allBudgetExhausted = allBudget?.exhausted === true
    // PATT-001/PATT-020: the same cost exposure the orphaned branch prints. One
    // helper, both branches, so the two cannot describe the same scan differently.
    const allCostLine = costExposure(
      allBudget?.timeBudgetMs ?? budgetResult.budget,
      allBudgetExhausted,
      (allBudget?.phasesSkipped?.length ?? 0) +
        ((allBudget as any)?.byEngine?.orphans?.skipped?.length ?? 0) +
        ((allBudget as any)?.byEngine?.rules?.skipped?.length ?? 0),
    )
    // Which BRANCH was cut is the actionable half: `rules:godClass` skipped means the
    // anti-pattern census is short, while `orphans:usageChannels` skipped means there
    // is no orphan candidate set at all. Prefixes are in the names already.
    const allBudgetLine = allBudget === undefined
      ? `\n[scan-budget: NOT DECLARED — this engine build did not report a budget block, so whether the scan ran to completion is UNESTABLISHED]`
      : allBudget.exhausted
        ? `\n[scan-budget: PARTIAL — the ${allBudget.timeBudgetMs} ms ceiling fired, so this census is a SAMPLE of the finding set, not its size. ` +
          `Ran: ${allBudget.phasesCompleted.join(", ") || "none"}. Did NOT run: ${allBudget.phasesSkipped.join(", ") || "none"}. ` +
          `Raise \`timeBudgetMs\` (0 = no clock bound) for the complete census]`
        : `\n[scan-budget: complete — the scan finished inside its ${allBudget.timeBudgetMs} ms ceiling (${allBudget.timeBudgetMs === 0 ? "no clock bound was requested" : "the ceiling did not fire"}), so the census is the whole finding set]`
    // PATT-019: the page ORDER is a decision this tool makes, so the answer states it.
    // A reordering nobody can see is indistinguishable from the old alphabetical page,
    // and a reader who is told "the page leads with the project's own language" can
    // check it; one who is told nothing cannot.
    const ranking = (result?.ranking as { describe: () => string } | undefined)
    const rankingLine = ranking === undefined
      ? `\n[page-order: NOT DECLARED — this engine build did not report how the page was ranked, so the order may be alphabetical rather than product-code-first]`
      : `\n[page-order: ${ranking.describe()}]`
    const countLine = `\n[scan: ${census} finding(s)${allBudgetExhausted ? " AT LEAST (partial scan)" : ""} across ${typeCounts.join(" ") || "no rules"}; showing ${items.length}${census > items.length ? ` — raise \`limit\` to see more (maximum ${MAX_LIMIT})` : ""}]`
    // L8: the same input assumption applies to this scope whenever orphaned findings
    // are included (the default), because those are absence-of-edge inferences too.
    const includeOrphaned = args.includeOrphaned !== false
    const parseTruth = includeOrphaned ? partialParseFacts(rawDb, projectId as string) : null
    const parseLine = !includeOrphaned
      ? ""
      : parseTruth === null
        ? `\n[orphan-input: NOT MEASURED — the parse-completeness probe could not run, so whether a "no inbound edge" reading rests on a truncated parse is UNESTABLISHED]`
        : parseTruth.note
          ? `\n[orphan-input: ${parseTruth.note}]`
          : `\n[orphan-input: complete — every one of ${parseTruth.totalFiles} indexed file(s) parsed to its recorded extents, so "no inbound edge" is a measurement over the whole source, not over a truncated one]`
    const footer = stalenessFooter(derived.summary)
    if (args.recordRun === true) {
      const { recorded, capNote } = await recordPatternRun(projectId, args, allPatterns as PersistablePattern[], census)
      return textResult(
        `patterns (${census} found, ${recorded.report.run.findingCount} recorded) recorded run ${recorded.report.run.id}: ` +
        `new=${recorded.report.newFindings} repeated=${recorded.report.repeatedFindings} resolved=${recorded.report.resolvedFindings}${capNote}\n` +
        `${lines.join("\n") || "  none"}${countLine}${allBudgetLine}${allCostLine}${rankingLine}${parseLine}${footer}`,
      )
    }
    // A PARTIAL SCAN MUST NOT READ AS A CLEAN PROJECT (the same rule the orphaned
    // path enforces). When the clock stopped the scan before the candidate loops,
    // `patterns` is empty for a reason that has nothing to do with the code: the
    // answer would otherwise open with "patterns (0 found):" and a reader — or a
    // consumer parsing the count — would read "this project has no findings".
    const allHeadline = allBudgetExhausted && items.length === 0
      ? `patterns: UNSCANNED — the ${allBudget?.timeBudgetMs ?? 0} ms budget stopped the scan before a candidate set was produced, so this is NOT a count of zero findings. This is an answer that was not computed.`
      : `patterns (${census} found):`
    const allEmptyPageLine = allBudgetExhausted
      ? `  (no page: the finding set was not attempted — see [scan-budget] below. Re-run with a larger \`timeBudgetMs\`, or 0 for no clock bound)`
      : "  none"
    return textResult(`${allHeadline}\n${lines.join("\n") || allEmptyPageLine}${countLine}${allBudgetLine}${allCostLine}${rankingLine}${parseLine}${footer}`)
  } catch (error: any) {
    return textResult(`bb_patterns: ${String(error?.message ?? error)}`, true)
  }
}
