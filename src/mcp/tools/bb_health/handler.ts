// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the handler for bb_health: it refuses options the chosen
// call cannot honour, calls the health provider once, and shapes the result
// (text report, or `{ health, history }` JSON when history=true) plus the
// machine-readable `healthy` channel.
// WHICH TOOL IT SERVES — bb_health (mutability read, requiresIndex false,
//   behaviours: status, refresh).
// WHY IT IS SHAPED THIS WAY — the answer to "is the index healthy?" is a
// REPORT, not a failure: an error-severity finding sets `healthy:false` but
// never `isError`, because the tool did its job. Wrong INPUT is different and
// is refused loudly (`isError:true`). The refusals here are the
// option/behaviour mismatches validation cannot see: a page size with no page
// request, a wait with no refresh, a sample size with a complete census — each
// names the accepted form so the next call is correct.
// WHERE ITS EVIDENCE LIVES — docs/tools/bb_health.md, docs/BB_HEALTH.md,
//   validation/tools/bb_health/**, gates: script/verify-health.ts,
//   script/m13/verify-health-*.ts, script/m15/verify-health-deep.ts,
//   script/m40/verify-a6-health-refresh.ts, script/m64/verify-*.ts.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/mcp/tools/bb_health/descriptor.ts,
//   src/intelligence/health/health-provider.ts, script/tool-docs/curation/
//   bb_health.ts, docs/tools/bb_health.md (generated), docs/BB_HEALTH.md.
// CONTRACTS IT MUST NOT BREAK — read/write boundary (`refresh`/`force` are the
//   only mutations), declared defaults, declared bounds, the `healthy` channel,
//   and the no-regex policy (validation/tools/regex-allowlist.json).
// ─────────────────────────────────────────────────────────────────────────────

import type { ToolHandler } from "../shared"
import { textResult } from "../shared"
import { getUnifiedHealth, formatUnifiedHealth } from "../../../intelligence/health/health-provider"
import { healthyBooleanFor, type IndexHealthStatus } from "../../../brain/brain-index-health"
import { getAnalysisHistory } from "../../../intelligence/analysis/run-history"

/**
 * Refuse an option the selected behaviour cannot honour.
 *
 * These are not schema errors — `limit` is a legitimate number, `wait` a
 * legitimate boolean — but accepting them would let the caller believe a page
 * was bounded or a refresh was awaited when neither happened. The message names
 * what the option belongs to, so the next call is correct.
 */
function irrelevantOptionRefusal(args: Record<string, unknown>): string | null {
  const history = args.history === true
  const refreshRequested = args.refresh === true || args.force === true
  const completeCensus = args.freshness === "complete"
  if (args.limit !== undefined && !history) {
    return "bb_health: limit is the analysis-history page size and is only read with history=true — pass history=true, or omit limit"
  }
  if (args.wait !== undefined && !refreshRequested) {
    return "bb_health: wait only applies to a refresh — pass refresh=true (or force=true), or omit wait"
  }
  if (args.sampleSize !== undefined && completeCensus) {
    return 'bb_health: sampleSize sizes the SAMPLED freshness check, while freshness="complete" checks every indexed file — omit sampleSize, or use freshness="sampled"'
  }
  // HLTH-007: the BOUNDS were enforced at the MCP door only.
  //
  // tool-validation.ts refuses `sampleSize < 1` and non-integers, so a client
  // going through the registry could not send 0. But the handler is also called
  // directly — by the CLI's `tool` path, by gates, and by any in-process caller —
  // and it forwarded the value unexamined. Measured: `createToolHandlers()
  // .bb_health({sampleSize: 0})` answered `0 of 0` checked, i.e. a report built
  // from an empty sample, presented like every other report. That is the defect
  // class this whole lane exists to close: "we checked nothing" rendered as a
  // clean result.
  //
  // A rule that only one of the two doors enforces is not a rule. The check is
  // duplicated here rather than imported from the validator because the validator
  // is registry-shaped (it takes the whole arg object and the tool name) and the
  // handler must not depend on the assembly layer. Same wording, same reason.
  if (args.sampleSize !== undefined && args.sampleSize !== null) {
    const n = Number(args.sampleSize)
    if (!Number.isInteger(n) || n < 1) {
      return 'bb_health: sampleSize must be a whole number >= 1 — 0 would mean checking no files, which this tool reports as a clean result; use freshness="complete" to check every indexed file'
    }
  }
  // HLTH-010: the `paths` CONTRACT was enforced at the MCP validator only.
  //
  // tool-validation.ts refuses an empty list, a duplicate, a blank entry, a bare
  // string and more than 50 entries — and the descriptor documents all five. The
  // handler forwarded `args.paths` with a bare Array.isArray() check, so a
  // DIRECT caller (gates, the CLI `tool` path, in-process callers) skipped every
  // one of those rules. Measured through createToolHandlers():
  //
  //   paths: ["a.ts","a.ts"]  -> ACCEPTED, and the answer says
  //                              "SCOPED ANSWER for 2 path(s) you named" while
  //                              checking one file — a count that overstates the
  //                              work done, which is the exact defect class this
  //                              lane exists to close
  //   paths: ["   "]          -> ACCEPTED as "SCOPED ANSWER for 0 path(s)"
  //   paths: []               -> ACCEPTED and silently ignored: the report is a
  //                              plain project report with no hint the scope was
  //                              dropped
  //   paths: "src/a.ts"       -> ACCEPTED and silently ignored (not an array)
  //   paths: [51 entries]     -> ACCEPTED, above the documented 50 ceiling
  //
  // The wording matches the validator's, and is duplicated here for the same
  // reason as sampleSize: the handler must not depend on the assembly layer.
  if (args.paths !== undefined && args.paths !== null) {
    if (!Array.isArray(args.paths)) {
      return "bb_health: paths must be an array of project-relative file paths"
    }
    if (args.paths.length === 0) {
      return "bb_health paths must name at least one file — an empty list would check nothing while looking like a scoped answer"
    }
    if (args.paths.length > 50) {
      return `bb_health paths accepts at most 50 files (got ${args.paths.length}) — for a whole-project census use freshness="complete"`
    }
    for (const entry of args.paths) {
      if (typeof entry !== "string" || entry.trim().length === 0) {
        return "bb_health paths entries must be non-empty strings"
      }
    }
    const trimmed = args.paths.map((p: unknown) => (p as string).trim())
    if (new Set(trimmed).size !== trimmed.length) {
      const dupes = trimmed.filter((p: string, i: number) => trimmed.indexOf(p) !== i)
      return `bb_health paths contains duplicate entries: ${[...new Set(dupes)].join(", ")} — each file is checked once, and a duplicate would report it twice`
    }
  }
  if (history && Number(args.limit) === 0) {
    return "bb_health: limit must be at least 1 when history=true — 0 returns an empty history page that is indistinguishable from a project with no runs; omit limit for the default 20"
  }
  return null
}

export const handler: ToolHandler = async (args, { projectId, projectPath }) => {
  const refusal = irrelevantOptionRefusal(args)
  if (refusal) return textResult(refusal, true)

  const refreshRequested = args.refresh === true || args.force === true
  const report = await getUnifiedHealth(projectId, projectPath, {
    refresh: refreshRequested,
    force: args.force === true,
    wait: args.wait !== false,
    freshness: args.freshness === "complete" ? "complete" : "sampled",
    sampleSize: args.sampleSize != null ? Number(args.sampleSize) : undefined,
    integrity: args.integrity === true,
    includeAnalysisRuns: args.includeAnalysisRuns === true,
    checkUnindexed: args.checkUnindexed === true,
    paths: Array.isArray(args.paths) ? args.paths.map((p: unknown) => String(p)) : undefined,
    verbose: args.verbose === true,
    logger: { log: (..._a: any[]) => {}, write: (_s: string) => {} },
  })
  // L2: `healthy` is NOT "no error-severity warning" any more.
  //
  // That was the whole machine-readable channel, and it could not express a structural
  // void: the 13 checks that existed never opened the derived tables, so a store with an
  // empty FTS index, an empty taint table and 0 cross-language edges produced no
  // error-severity warning and `healthy` answered `true` (measured; ledger L1/L2/L3 —
  // a healthy fixture gutted in exactly those four places returned the same `healthy:
  // true` and the same 100% as the untouched control).
  //
  // A void is now its own fact on the report (`structuralVoids`), and a PROVEN one — the
  // producer ran and produced nothing usable — fails `healthy` alongside severity errors.
  // Unproven voids (phase never recorded, surface not built in this schema) stay warnings
  // and do not flip `healthy`, because "we could not determine it" is not "it is broken",
  // and a channel that cries wolf on an unbuilt optional surface is a channel callers
  // learn to ignore.
  //
  // L3: AND `healthy` MUST NOT READ A SECOND LIST.
  //
  // The version above read `report.integrity.structuralVoids.some(v => v.producerFailed)`,
  // and structuralVoids is built from a FIVE-NAME ROSTER (brain-index-health.ts:323-327:
  // Content Search Index / Taint Flow Population / Cross-Language Derivation / Relationship
  // Phase Outcome / Import Resolution). `verdict`, one field away, counted `error > 0` over
  // EVERY scored check. So a check error on any of the 14 scored checks outside the roster
  // reached `verdict` and reached `healthy` by NEITHER route — the roster was a narrower
  // window onto the same faults, not an independent signal.
  //
  // Measured on the live store (twice, identical): summary={ok:14,warn:2,error:3}, verdict=
  // broken, the three error checks being WAL Size, Relationship Phase Outcome and Index
  // Completeness. Only Relationship Phase Outcome is on the roster, so WAL Size and Index
  // Completeness fed neither channel. That store still read healthy=false — one error
  // happened to land inside the roster — so the masking was INVISIBLE, not absent: a store
  // whose ONLY error is WAL Size or Index Completeness reads healthy=true while its verdict
  // says broken.
  //
  // Widening the roster to all 20 names would fix today and rot tomorrow, because the two
  // lists would still be able to drift. `healthy` is now DERIVED from the verdict — the one
  // predicate, computed over every scored check — so the two channels cannot disagree by
  // construction. See deriveVerdict/deriveHealthy in brain-index-health.ts.
  // HLTH-001: `healthy` NO LONGER FALLS BACK TO `true`, AND `healthStatus` IS ALWAYS PRESENT.
  //
  // The shape below is the whole fix. Two facts, one predicate:
  //
  //   healthStatus  "healthy" | "unhealthy" | "undetermined" — always present.
  //                 `undetermined` means the integrity battery did not run, so
  //                 no verdict exists. It is an ABSENCE, not a pass.
  //   healthy       boolean | null — the projection of the above, where `null`
  //                 is the third state. A caller that branches on a boolean
  //                 cannot read "we did not look" as either answer.
  //
  // WHY NOT KEEP A BOOLEAN. Measured on the live SampleApp store: a default call
  // returned `healthy=true` while `integrity:true` on the SAME store returned
  // `healthy=false, verdict=broken`. The reassuring answer was the default one,
  // for a channel whose entire job is "may I trust this index?". A boolean has
  // no third value, so the only honest boolean it could return on an unvalidated
  // store is `false` — which would be a lie in the other direction (it claims a
  // fault nobody measured). The type had to widen.
  //
  // `report.healthStatus` is computed by deriveHealthStatus over the SAME inputs
  // the verdict uses, so the text form, the JSON payload and this result cannot
  // disagree — the reason deriveVerdict exists at all.
  const healthStatus: IndexHealthStatus = report.healthStatus
  const healthy = healthyBooleanFor(healthStatus)

  if (args.history === true) {
    const history = await getAnalysisHistory(projectId, undefined, Number(args.limit ?? 20))
    // The JSON branch carries the SAME three-state pair INSIDE the payload as well
    // as on the result. A consumer that parses the text gets a first-class channel
    // for "the report contains an error — or does not know"; the tool result keeps
    // it for clients that read the result object. Both read one variable, so they
    // cannot diverge.
    return {
      ...textResult(JSON.stringify({ health: report, history, healthy, healthStatus }, null, 2)),
      healthy,
      healthStatus,
    }
  }

  // A broken index is the ANSWER, not a tool failure, so an error-severity
  // finding does not set isError: `isError` means "the tool could not do its
  // job", and reporting that the index is broken IS its job. `healthy:false` is
  // the machine-readable form of that answer; every error-severity warning is
  // also rendered in the text.
  //
  // `healthy: null` is the third case and it is NOT a failure either: nothing
  // validated the store, so there is no answer to give. The text says so on its
  // own head line (`health: UNDETERMINED — …`) with the remedy.
  return { ...textResult(formatUnifiedHealth(report)), healthy, healthStatus }
}
