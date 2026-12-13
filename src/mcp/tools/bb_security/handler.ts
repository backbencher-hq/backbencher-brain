// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the handler for bb_security: it validates the two doors
// (live read and recorded run), calls the strict taint engine, and renders the
// findings answer with its census, unvalidated observations and staleness.
// WHICH TOOL IT SERVES — bb_security (mutability read, requiresIndex true,
//   modes: findings; plannedModes flow, summary, hotspots).
// WHY IT IS SHAPED THIS WAY — the engine resolves index rows; this file makes
//   every claim in the answer true and bounded:
//     * a read must not write, so every read opens the index read-only, and an
//       unindexed project is refused HERE — the MCP server and the CLI have their
//       own gates, but the library door calls this function directly and the
//       read-write open used to create an empty index and print a false "clean";
//     * a capped scan must say so: the census line and the CAPPED note are
//       derived from the engine's own pre-cap count, never from what fitted on
//       screen (the sentence must not be reserved for recordRun);
//     * an observation is not a finding: one-sided flows render in their own
//       block with their real severity and are never persisted to history;
//     * history is a page, not a database dump: its findings are capped at
//       SECURITY_HISTORY_FINDINGS_CAP with findingsTotal/findingsTruncated
//       declared, and `limit` bounds runs only;
//     * staleness is reported with MANUAL remediation: this tool has no
//       `refresh` option and never reindexes, so the answer names only controls
//       it accepts;
//     * recordRun is the one write: it scans the way a read does and persists a
//       census-sized snapshot so a cap cannot auto-resolve an unexamined finding.
// WHERE ITS EVIDENCE LIVES — docs/tools/bb_security.md, docs/BB_SECURITY.md,
//   validation/tools/bb_security/**; gates: script/m13/verify-security-*.ts,
//   script/m15/verify-security-deep.ts, script/m20/verify-security-*.ts,
//   script/verify-security.ts.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/mcp/tools/bb_security/descriptor.ts,
//   src/intelligence/security/taint.ts, src/security/cross-language-security.ts,
//   script/tool-docs/curation/bb_security.ts, the security gate scripts.
// CONTRACTS IT MUST NOT BREAK — read-only reads, declared census and cap,
//   declared absence (zero findings still states the census), observations never
//   persisted, history bound declared with its total, freshness flags, and the
//   no-regex policy.
// ─────────────────────────────────────────────────────────────────────────────

import type { ToolHandler } from "../shared"
import {
  textResult,
  SECURITY_FINDINGS_WINDOW,
  SECURITY_SUSPICIOUS_WINDOW,
  SECURITY_SCAN_CAP,
  SECURITY_RECORD_RUN_CENSUS_CAP,
} from "../shared"
import { BrainDatabase } from "../../../brain/database"
import { CrossLanguageSecurityAnalysis } from "../../../security/cross-language-security"
import { executeAnalysis } from "../../../intelligence/analysis/run-history"
import { resolveRowsFreshnessDetailed, type FreshnessSummary } from "../../../brain/freshness"
import type { AnalysisFindingInput } from "../../../intelligence/contracts"
import { formatSecurityTierDeclaration, securityEntryFor } from "../../../intelligence/security/rebuild/registry"
import { readSecurityFlows, SECURITY_ROWS_RULESET_FINGERPRINT } from "../../../intelligence/security/rebuild/store"

/** History is a page: at most this many persisted findings are rendered. */
const SECURITY_HISTORY_FINDINGS_CAP = 200

/**
 * Manual staleness for this tool's text answer.
 *
 * The shared `derivedStaleness` footer quotes the registered remediation, which
 * names automatic refresh (`BB_NO_AUTO_REFRESH=1`, `refresh=false`). This tool
 * accepts neither and never reindexes a file to make an answer fresh (measured:
 * the answer is byte-identical with automatic refresh allowed and disabled), so
 * quoting that text described a different tool. The detection is the registered
 * resolver; only the remediation sentence is this tool's own.
 */
const MANUAL_REFRESH_REMEDIATION =
  "manual repair: run: bb index --changed (or the bb_index tool with the project path — incremental, changed files only)"

function securityStaleness(
  raw: any,
  projectId: string,
  relPaths: Array<string | null | undefined>,
): { isStale: (rel: string | null | undefined) => boolean; footer: string; summary: FreshnessSummary } {
  const rels = [...new Set(relPaths.filter((p): p is string => !!p))]
  const relToId = new Map<string, string>()
  if (rels.length) {
    const rows = raw
      .prepare(`SELECT id, relative_path FROM brain_file WHERE project_id = ? AND relative_path IN (${rels.map(() => "?").join(",")})`)
      .all(projectId, ...rels) as Array<{ id: string; relative_path: string }>
    for (const row of rows) relToId.set(row.relative_path, row.id)
  }
  const rows = rels.map((p) => ({ fileId: relToId.get(p) ?? null }))
  const detail = rows.length ? resolveRowsFreshnessDetailed(raw, projectId, rows) : null
  const statuses = detail?.statuses ?? new Map<string, string>()
  let fresh = 0
  let stale = 0
  let missing = 0
  for (const row of rows) {
    const status = statuses.get(row.fileId ?? "")
    if (status === "fresh") fresh++
    else if (status === "stale") stale++
    else missing++
  }
  const summary: FreshnessSummary = {
    fresh,
    stale,
    missing,
    staleRatio: rows.length ? (stale + missing) / rows.length : 0,
    freshnessMode: "complete",
  }
  return {
    isStale: (rel) => rel != null && statuses.get(relToId.get(rel) ?? "") === "stale",
    footer: stale + missing > 0 ? `${stale} stale, ${missing} missing of ${rows.length} referenced file(s) — ${MANUAL_REFRESH_REMEDIATION}` : "",
    summary,
  }
}

/** The six finding states, in the order the history page renders them. */
const HISTORY_STATES = ["open", "resolved", "suppressed", "reopened", "mitigated", "stale"] as const
const HISTORY_STATE_ORDER: Record<string, number> = { open: 0, reopened: 1, mitigated: 2, stale: 3, suppressed: 4, resolved: 5 }

function parseHistoryJson(value: unknown): unknown[] {
  if (Array.isArray(value)) return value
  if (typeof value !== "string") return []
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/**
 * Read the persisted security history without opening a writeable handle.
 *
 * The shared `getAnalysisHistory` opens the database read-write and runs
 * `ensureHistorySchema`, because it also serves the recording path. A read must
 * not write (that is the tool's declared boundary), so the history answer reads
 * the same tables through the read-only connection the handler already holds and
 * maps them with the shared record shape. The m13 handler verifier compares this
 * page with `getAnalysisHistory` on the same project, so the mapping cannot
 * silently drift from the recorder's schema.
 */
function readSecurityHistory(raw: any, projectId: string, limit: number) {
  const runs = (raw
    .prepare("SELECT * FROM brain_analysis_run WHERE project_id = ? AND kind = 'security' ORDER BY started_at DESC LIMIT ?")
    .all(projectId, limit) as any[]).map((row) => ({
    id: row.id,
    projectId: row.project_id,
    kind: row.kind,
    status: row.status,
    engineVersion: row.engine_version,
    inputHash: row.input_hash,
    startedAt: row.started_at,
    completedAt: row.completed_at ?? null,
    findingCount: row.finding_count,
    error: row.error ?? null,
  }))
  let rows: any[] = []
  try {
    rows = raw.prepare("SELECT * FROM brain_analysis_finding WHERE project_id = ? AND kind = 'security'").all(projectId) as any[]
  } catch {
    // A pre-history index has no analysis tables at all; an empty history is the
    // honest answer, and the read-only connection must not create them.
    rows = []
  }
  const findings = rows
    .map((row) => ({
      id: row.id,
      projectId: row.project_id,
      kind: row.kind,
      fingerprint: row.fingerprint,
      rule: row.rule,
      title: row.title,
      severity: row.severity,
      state: typeof row.state === "string" && (HISTORY_STATES as readonly string[]).includes(row.state) ? row.state : "open",
      confidence: row.confidence ?? null,
      evidence: parseHistoryJson(row.evidence),
      location: row.location ?? null,
      limitations: parseHistoryJson(row.limitations).filter((item): item is string => typeof item === "string"),
      evidenceClass: row.evidence_class ?? null,
      engine: row.engine ?? null,
      engineVersion: row.engine_version ?? null,
      firstSeenAt: row.first_seen_at,
      lastSeenAt: row.last_seen_at,
      resolvedAt: row.resolved_at ?? null,
      suppressedAt: row.suppressed_at ?? null,
      mitigatedAt: row.mitigated_at ?? null,
      occurrenceCount: row.occurrence_count,
    }))
    .sort((a, b) => HISTORY_STATE_ORDER[a.state] - HISTORY_STATE_ORDER[b.state] || b.lastSeenAt - a.lastSeenAt || a.fingerprint.localeCompare(b.fingerprint))
  const summary = Object.fromEntries(HISTORY_STATES.map((state) => [state, findings.filter((finding) => finding.state === state).length]))
  return { runs, findings, summary }
}

function observedPaths(findings: any[], suspicious: any[]): Array<string | null | undefined> {
  return [...findings, ...suspicious].map((finding) => (typeof finding?.file === "string" ? finding.file : null))
}

/**
 * Per-project language declaration. The matrix and any agent must be able to
 * tell "this project was not scanned" from "no leads were found": an
 * unsupported language (JSON, YAML, SQL, Vue, ...) has no executable source
 * model, so a clean-looking zero would be a lie. The tier registry is the source
 * of truth; this function only reads the project's file languages.
 */
/**
 * L11: the DATA-FLOW COVERAGE declaration, on every read.
 *
 * This tool's banner already says its output is lexical ("⚠️ LEXICAL TOKEN
 * CO-OCCURRENCE — NOT DATA FLOW"), which is honest about the METHOD. It was silent
 * about the COVERAGE: `brain_taint_flow` held 0 rows on this project (ledger C4,
 * downstream of the C1 `SQLITE_FULL` abort) and the handler never read that table
 * at all (`grep -c brain_taint_flow` = 0), so a reader was told "this is lexical,
 * not data flow" but never "the data-flow half of this tool has produced NOTHING,
 * so these 57 leads are the entire output the product will give you here".
 *
 * The `[scan: N taint flow(s) indexed → M lead(s)]` line existed only on the
 * `recordRun` branch, i.e. only for callers who were WRITING a run. The default
 * read — the one an agent actually calls — never said it.
 *
 * Returned as its own line so it cannot be mistaken for part of a lead, and
 * DECLARED ABSENT rather than omitted when the table cannot be read: "we could not
 * measure the data-flow input" is a different fact from "there is none", and this
 * tool is one of the few surfaces in the product that already gets that distinction
 * right (see its `declaredAbsent` vocabulary).
 */
function taintCoverageDeclaration(raw: any, projectId: string): string {
  let flows: number | null = null
  try {
    const exists = raw
      .prepare(`SELECT COUNT(*) AS c FROM sqlite_master WHERE type IN ('table','view') AND name = 'brain_taint_flow'`)
      .get() as any
    if (exists?.c) {
      flows = Number(
        (raw.prepare(`SELECT COUNT(*) AS c FROM brain_taint_flow WHERE project_id = ?`).get(projectId) as any)?.c ?? 0,
      )
    }
  } catch {
    flows = null
  }
  if (flows === null) {
    return `\n[data-flow input: UNKNOWN — brain_taint_flow could not be read, so whether the data-flow half of this tool has any input is NOT established]`
  }
  if (flows === 0) {
    // The important case. A zero here means the data-flow half contributed nothing,
    // so the leads below are the whole of what the product can produce — not a
    // sample of a larger analysis.
    return `\n[data-flow input: EMPTY — brain_taint_flow holds 0 rows, so the data-flow half of this tool has no input and produced nothing. The leads below are the ENTIRE output here; none came from data flow. Re-run the derived phases (bb_index mode=post) to derive them.]`
  }
  return `\n[data-flow input: ${flows} taint flow(s) indexed]`
}

/** Symbol kinds the security pipeline never hands to the engine (container bodies). */
const SECURITY_CONTAINER_KINDS_FOR_COVERAGE = new Set([
  "class", "interface", "struct", "trait", "enum", "impl", "object", "actor", "module", "namespace",
])

/**
 * SEC-013: the PER-LANGUAGE COVERAGE declaration, on every read.
 *
 * The tier line said `leads tier: 11 language(s) present; lexical output only`,
 * which reports that a language is SUPPORTED and says nothing about whether any
 * of it was measured. Measured on SampleApp: 3,242 indexed files in
 * dart (2,326) / tsx (455) / typescript (305) / python (156) produced ZERO
 * leads while javascript produced 36 and bash 6 — and the specs are alive
 * (5/5 fire on synthetic vulnerable shapes), so those zeros were a PIPELINE
 * fact, not a clean scan. The pipeline slices a symbol body only when the
 * analyzer published byte offsets (`src/ast/pool-worker.ts` skips a symbol whose
 * `range.startIndex`/`endIndex` is absent), so a language whose analyzer does
 * not publish them is never analysed and the answer never said so.
 *
 * "Scanned and clean" and "never analysed" are different answers. This makes
 * them distinguishable by reporting, per language, how many of its symbols the
 * pipeline could actually reach.
 *
 * WHAT THE STORE CAN PROVE — and what it cannot. Reachability is decided from
 * `brain_symbol.byte_start`/`byte_end` (present and positive = the body could be
 * sliced) plus the two declared exclusions the pipeline applies: container
 * kinds, and bodies over the 64 KiB engine limit. Everything here is a COUNT
 * over stored rows or an explicit `unknown`:
 *
 *   - The count is a FLOOR on what was reached, never a claim that it was
 *     reached: the store records what the indexer stored, so a language at 0
 *     reachable symbols is reported as "nothing analysed", while a language with
 *     reachable symbols reports how many, because the engine ran on those.
 *   - `unknown` is emitted when the query fails. A plausible number in that
 *     position would be a fabrication; `0` would be a much worse one, because it
 *     reads as "measured and clean".
 *   - A language with zero leads but non-zero coverage is genuinely "scanned and
 *     clean", and the line says so — that is the whole point of the distinction.
 */
interface LanguageCoverage {
  language: string
  /** Files the index holds for this language — the denominator, including files that yielded no symbols. */
  files: number
  /** Files that yielded at least one stored symbol. */
  filesWithSymbols: number
  /** Files the index holds that yielded NO symbol at all, so they contributed nothing to any count. */
  filesWithoutSymbols: number
  symbols: number
  reachable: number
  /** Excluded because the kind is a container, not an executable unit. */
  excludedContainer: number
  /** Excluded because the body exceeds the engine's 64 KiB limit. */
  excludedTooLarge: number
  /** Excluded because no byte range is stored, split by the two causes that produce it. */
  excludedNoRangeOversizeFile: number
  excludedNoRangeSmallFile: number
  leads: number
}

function readLanguageCoverage(raw: any, projectId: string): LanguageCoverage[] | null {
  try {
    // The four exclusions are counted SEPARATELY, because they are four different
    // facts a reader acts on differently:
    //
    //   excludedContainer          "not an executable unit" — correct by design,
    //                              members are analysed through their own symbols
    //   excludedTooLarge           "too big to slice" — an engine limit (64 KiB)
    //   excludedNoRangeOversizeFile "no byte range, and the FILE is over the indexer's
    //                              1 MiB full-AST limit" — the range was never
    //                              produced because the file took the structural
    //                              fallback path
    //   excludedNoRangeSmallFile   "no byte range in a file the indexer parsed
    //                              normally" — the analyzer does not publish ranges
    //
    // The last two are the reason a language can be reported as never analysed, and
    // they have DIFFERENT owners: the first is the indexer's size tiering, the second
    // is the analyzer's range contract. Collapsing them into one "not reachable"
    // count is the same two-causes-one-sentence defect this declaration exists to
    // remove, one layer down.
    //
    // `brain_file.size_bytes` is what separates them, so the split is a measurement
    // over stored rows and not a guess. A file with NO symbols at all is counted in
    // `filesWithoutSymbols` for the same reason: it is invisible in a symbol ratio
    // yet it is part of the population the percentage claims to describe.
    const rows = raw
      .prepare(
        `SELECT f.language AS language,
                COUNT(DISTINCT f.id) AS files,
                COUNT(s.id) AS symbols,
                SUM(CASE WHEN s.id IS NULL THEN 1 ELSE 0 END) AS files_without_symbols,
                SUM(CASE WHEN s.byte_start IS NOT NULL AND s.byte_end IS NOT NULL
                          AND s.byte_end > s.byte_start
                          AND (s.byte_end - s.byte_start) <= 65536
                          AND LOWER(COALESCE(s.symbol_type, '')) NOT IN (${[...SECURITY_CONTAINER_KINDS_FOR_COVERAGE].map(() => "?").join(",")})
                     THEN 1 ELSE 0 END) AS reachable,
                SUM(CASE WHEN s.byte_start IS NOT NULL AND s.byte_end IS NOT NULL
                          AND s.byte_end > s.byte_start
                          AND LOWER(COALESCE(s.symbol_type, '')) IN (${[...SECURITY_CONTAINER_KINDS_FOR_COVERAGE].map(() => "?").join(",")})
                     THEN 1 ELSE 0 END) AS excluded_container,
                SUM(CASE WHEN s.byte_start IS NOT NULL AND s.byte_end IS NOT NULL
                          AND s.byte_end > s.byte_start
                          AND (s.byte_end - s.byte_start) > 65536
                     THEN 1 ELSE 0 END) AS excluded_too_large,
                SUM(CASE WHEN (s.byte_start IS NULL OR s.byte_end IS NULL OR s.byte_end <= s.byte_start)
                          AND f.size_bytes > 1048576
                     THEN 1 ELSE 0 END) AS excluded_no_range_oversize,
                SUM(CASE WHEN (s.byte_start IS NULL OR s.byte_end IS NULL OR s.byte_end <= s.byte_start)
                          AND (f.size_bytes IS NULL OR f.size_bytes <= 1048576)
                     THEN 1 ELSE 0 END) AS excluded_no_range_small
         FROM brain_file f
         LEFT JOIN brain_symbol s ON s.file_id = f.id
         WHERE f.project_id = ?
         GROUP BY f.language`,
      )
      .all(...SECURITY_CONTAINER_KINDS_FOR_COVERAGE, ...SECURITY_CONTAINER_KINDS_FOR_COVERAGE, projectId) as Array<any>
    const byLanguage = new Map<string, LanguageCoverage>()
    for (const row of rows) {
      const language = String(row.language ?? "").trim().toLowerCase()
      if (!language) continue
      // A language with only symbol-less files still has a file count, and the
      // LEFT JOIN gives it one NULL-symbol row per file, so the file count is
      // recovered from the symbol-less tally rather than read as zero.
      const files = Number(row.files ?? 0)
      const filesWithoutSymbols = Number(row.files_without_symbols ?? 0)
      const symbols = Number(row.symbols ?? 0)
      byLanguage.set(language, {
        language,
        files,
        filesWithoutSymbols,
        filesWithSymbols: symbols === 0 && filesWithoutSymbols > 0 ? 0 : files - filesWithoutSymbols,
        symbols,
        reachable: Number(row.reachable ?? 0),
        excludedContainer: Number(row.excluded_container ?? 0),
        excludedTooLarge: Number(row.excluded_too_large ?? 0),
        excludedNoRangeOversizeFile: Number(row.excluded_no_range_oversize ?? 0),
        excludedNoRangeSmallFile: Number(row.excluded_no_range_small ?? 0),
        leads: 0,
      })
    }
    // Stored leads are per FILE, so they are attributed through the same join
    // rather than by assuming a lead's language from its rule id.
    const leadRows = raw
      .prepare(
        `SELECT LOWER(COALESCE(f.language, '')) AS language, COUNT(*) AS leads
         FROM brain_security_flow sf JOIN brain_file f ON f.id = sf.file_id
         WHERE sf.project_id = ?
         GROUP BY 1`,
      )
      .all(projectId) as Array<any>
    for (const row of leadRows) {
      const language = String(row.language ?? "").trim().toLowerCase()
      const entry = byLanguage.get(language)
      if (entry) entry.leads = Number(row.leads ?? 0)
    }
    return [...byLanguage.values()].sort((a, b) => a.language.localeCompare(b.language))
  } catch {
    return null
  }
}

function coverageDeclaration(raw: any, projectId: string): string {
  const coverage = readLanguageCoverage(raw, projectId)
  if (coverage === null) {
    return `\n[coverage: UNKNOWN — the per-language symbol census could not be read, so which indexed files were actually analysed is NOT established. Absence of a lead in a language is therefore not evidence that language was clean.]`
  }
  // Only languages this tool claims to analyse. Unsupported ones are reported by
  // their own line and saying "0 reachable" about them would imply they were
  // expected to be scanned.
  const claimed = coverage.filter((entry) => securityEntryFor(entry.language).tier === "leads")
  if (claimed.length === 0) return ""

  const unanalysed = claimed.filter((entry) => entry.reachable === 0)
  const analysed = claimed.filter((entry) => entry.reachable > 0)

  const parts: string[] = []

  if (analysed.length > 0) {
    const detail = analysed
      .map((entry) => {
        const bits: string[] = [
          `${entry.language} ${entry.reachable}/${entry.symbols} symbol(s) reachable`,
        ]
        // Files that yielded no symbols are part of the population the ratio is
        // drawn from, so they are named rather than silently excluded from the
        // denominator: a language can show a high reachable share while whole
        // files in it contributed nothing.
        if (entry.filesWithoutSymbols > 0) {
          bits.push(`${entry.filesWithoutSymbols} of ${entry.files} file(s) yielded no symbol at all`)
        }
        bits.push(`${entry.leads} lead(s)`)
        return bits.join(", ")
      })
      .join("; ")
    // "scanned and clean" is a claim about the symbols that were ANALYSED, and it
    // must not be read as a clean bill for the whole language while symbols in it
    // went unexamined. Measured: a symbol holding a real `req.query` -> `exec`
    // pair, over the 64 KiB body limit, produced no lead because the engine never
    // saw it — and the language line then read "genuinely scanned and clean".
    // The claim is qualified whenever any symbol was excluded.
    const anyExcluded = analysed.some(
      (entry) =>
        entry.excludedContainer + entry.excludedTooLarge + entry.excludedNoRangeOversizeFile + entry.excludedNoRangeSmallFile > 0,
    )
    parts.push(
      `[coverage: ${detail}. A reachable symbol is one the pipeline could slice a body for; leads are what those bodies produced, so a language with reachable symbols and 0 leads was ${
        anyExcluded
          ? "genuinely scanned and clean AMONG THE SYMBOLS ANALYSED — see the exclusions below, which were NOT examined, so this is not a clean result for the whole language"
          : "genuinely scanned and clean"
      }.]`,
    )
    // The exclusions, each named for what it is. A reader acts differently on
    // "too big to slice" than on "not an executable unit", and both differently
    // from "the file took the indexer's structural fallback path".
    const excluded = analysed
      .map((entry) => {
        const bits: string[] = []
        if (entry.excludedContainer > 0) bits.push(`${entry.excludedContainer} container symbol(s) (not an executable unit)`)
        if (entry.excludedTooLarge > 0) bits.push(`${entry.excludedTooLarge} symbol(s) over the 64 KiB engine body limit`)
        if (entry.excludedNoRangeOversizeFile > 0) bits.push(`${entry.excludedNoRangeOversizeFile} symbol(s) with no byte range in a file over the indexer's 1 MiB full-AST limit`)
        if (entry.excludedNoRangeSmallFile > 0) bits.push(`${entry.excludedNoRangeSmallFile} symbol(s) with no byte range in a parsed file`)
        return bits.length > 0 ? `${entry.language}: ${bits.join(", ")}` : ""
      })
      .filter(Boolean)
      .join("; ")
    if (excluded) parts.push(`[coverage: excluded from reachable — ${excluded}.]`)
  }

  if (unanalysed.length > 0) {
    // The cause matters and the two are separable: a file over the indexer's
    // 1 MiB full-AST limit is indexed STRUCTURALLY and yields no byte range, while
    // a small parsed file yields no range because its analyzer does not publish
    // one. The first is the indexer's size tiering; the second is the analyzer's
    // range contract. Saying only "0 reachable" would make two different owners
    // look like one defect.
    const names = unanalysed
      .map((entry) => {
        const bits = [`${entry.files} file(s)`, `${entry.symbols} symbol(s)`, "0 reachable"]
        if (entry.excludedContainer > 0) bits.push(`${entry.excludedContainer} container symbol(s) (not an executable unit)`)
        if (entry.excludedNoRangeOversizeFile > 0) bits.push(`${entry.excludedNoRangeOversizeFile} symbol(s) in over-1 MiB files (no range published by the structural fallback)`)
        if (entry.excludedNoRangeSmallFile > 0) bits.push(`${entry.excludedNoRangeSmallFile} symbol(s) in parsed files (analyzer publishes no range)`)
        return `${entry.language} (${bits.join(", ")})`
      })
      .join(", ")
    parts.push(
      `[coverage: NOT ANALYSED — ${names}. These are languages bb_security declares as leads-tier, and NOT ONE of their symbols could be handed to the engine. ` +
        `A zero lead count for them is an ABSENCE OF ANALYSIS, not a clean result. ` +
        `The two causes are named separately because they have different owners: a file over the indexer's 1 MiB full-AST limit is indexed structurally and publishes no byte range, while a parsed file publishes none because its analyzer does not. ` +
        `Neither is fixable inside this tool.]`,
    )
  }
  return parts.length > 0 ? `\n${parts.join("\n")}` : ""
}

/**
 * SEC-009: the RULE-IDENTITY declaration, on every read.
 *
 * The answer's freshness block measures the FILES, so a lead written by an older
 * rule set still reads as current as long as the file has not changed — measured
 * on SampleApp: stored rows 16 days old reported `fileFreshness=fresh` after a
 * rule fix, so a caller who fixed a rule and re-ran the tool saw no change and
 * concluded the fix had failed.
 *
 * This line is the missing fact, stated where a reader will see it. It counts how
 * many of the rows on THIS PAGE were produced by the ruleset now running, and it
 * says what to do when they were not.
 */
function rulesetDeclaration(rows: Array<{ ruleset?: string | null; timeCreated?: number }>): string {
  const current = SECURITY_ROWS_RULESET_FINGERPRINT
  if (rows.length === 0) return ""
  let stamped = 0
  let same = 0
  for (const row of rows) {
    if (!row.ruleset) continue
    stamped++
    if (row.ruleset === current) same++
  }
  const unstamped = rows.length - stamped

  // HOW OLD is what the reader is looking at. A rule-identity match alone does
  // not say the rows are recent, and a row can be produced by the current rules
  // and still be weeks old. Reported as the age of the OLDEST row on the page,
  // because that is the one that bounds every other claim about this page.
  const times = rows.map((row) => Number(row.timeCreated ?? 0)).filter((value) => Number.isFinite(value) && value > 0)
  let age = ""
  if (times.length > 0) {
    const oldestMs = Math.min(...times)
    const days = Math.floor((Date.now() - oldestMs) / 86_400_000)
    const when = new Date(oldestMs).toISOString().slice(0, 10)
    age = days <= 0 ? `; oldest row written today (${when})` : `; oldest row ${days} day(s) old (${when})`
  }

  if (same === rows.length) {
    return `\n[rule identity: all ${rows.length} lead(s) on this page were produced by the rule set now running (${current})${age}]`
  }
  const parts: string[] = []
  if (same > 0) parts.push(`${same} by the current rule set`)
  if (stamped - same > 0) parts.push(`${stamped - same} by an EARLIER rule set`)
  if (unstamped > 0) parts.push(`${unstamped} with no rule stamp (written before rule identity was recorded)`)
  return (
    `\n[rule identity: ${parts.join(", ")} of ${rows.length} lead(s) on this page${age} — ` +
    `rules were changed since these leads were stored, so this page does NOT reflect the current detection rules. ` +
    `Re-derive them: bb index --changed (or fetch a fresh page after the derived phases run)]`
  )
}

function projectLanguageDeclaration(raw: any, projectId: string): string {
  let languages: string[] = []
  try {
    const rows = raw.prepare("SELECT DISTINCT language FROM brain_file WHERE project_id = ?").all(projectId) as Array<{ language: string | null }>
    languages = [...new Set(rows.map((r) => (r.language ?? "").trim().toLowerCase()).filter(Boolean))]
  } catch {
    return ""
  }
  const unsupported: Array<{ language: string; reason: string }> = []
  let leads = 0
  for (const language of languages.sort()) {
    const entry = securityEntryFor(language)
    if (entry.tier === "unsupported") unsupported.push({ language, reason: entry.reason })
    else if (entry.tier === "leads") leads++
  }
  const parts: string[] = []
  if (unsupported.length > 0) {
    parts.push(
      `not scanned by bb_security (no executable source model): ${unsupported.map((u) => u.language).join(", ")} — ${unsupported[0]!.reason}`,
    )
  }
  if (leads > 0) parts.push(`leads tier: ${leads} language(s) present; lexical output only`)
  if (languages.length === 0) parts.push("no indexed files — nothing was scanned by bb_security")
  return parts.length > 0 ? `\n${parts.join("\n")}` : ""
}

export const handler: ToolHandler = async (args, { projectId }) => {
  // ── Argument contract this handler owns (the schema alone cannot) ────────
  // `limit` is a live lead page size AND the history run limit; `offset` pages
  // live leads only (the history page has its own bounded shape).
  if (args.limit !== undefined && (!Number.isInteger(args.limit) || args.limit < 1)) {
    throw new Error("bb_security: limit must be a positive integer (live lead page size, or history run limit)")
  }
  if (args.offset !== undefined) {
    if (!Number.isInteger(args.offset) || args.offset < 0) {
      throw new Error("bb_security: offset must be a non-negative integer (live lead pagination only)")
    }
    if (args.history === true) {
      throw new Error("bb_security: offset does not apply to the history page — omit offset when history: true")
    }
  }
  if (args.history === true && args.recordRun === true) {
    throw new Error(
      "bb_security: history and recordRun are different answers — pass at most one (history reads the persisted runs; recordRun scans and persists a new one)",
    )
  }

  // ── Read-only preflight: refuse an unindexed project at EVERY door ───────
  // `readonly: true` validates the index and throws with the actionable message.
  // The MCP server and the CLI have equivalent gates; the library door calls
  // this function directly, and a read-write open there would silently CREATE an
  // empty index and print a clean report for code that was never scanned.
  let raw: any
  try {
    raw = await BrainDatabase.getRawInstance(projectId, { readonly: true })
  } catch (error: any) {
    throw new Error(`bb_security: ${error?.message ?? String(error)}`)
  }

  // ── History page ─────────────────────────────────────────────────────────
  if (args.history === true) {
    const limit = Number(args.limit ?? 20)
    const history = readSecurityHistory(raw, projectId, limit)
    const findings = history.findings.slice(0, SECURITY_HISTORY_FINDINGS_CAP)
    const findingsTotal = history.findings.length
    const truncated = Math.max(0, findingsTotal - findings.length)
    return textResult(
      JSON.stringify(
        {
          runs: history.runs,
          findings,
          findingsTotal,
          findingsShown: findings.length,
          findingsTruncated: truncated,
          ...(truncated > 0
            ? { truncationReason: `history findings are capped at ${SECURITY_HISTORY_FINDINGS_CAP}; findingsTotal is the complete persisted count` }
            : {}),
          summary: history.summary,
          census: { runsTotal: history.runs.length, runLimit: limit, findingsTotal, findingsShown: findings.length, findingsBeyondCap: truncated },
        },
        null,
        2,
      ),
    )
  }

  // ── Phase-1 live read: the spec-engine store (default path) ──────────────
  // The M72 engine writes `brain_security_flow`; the old token co-occurrence
  // engine is retired and only readable under BB_SECURITY_LEGACY=1 for one
  // release. This path never reads the legacy table, so a pre-M72 row cannot be
  // re-presented as a lead.
  const legacyRead = process.env.BB_SECURITY_LEGACY === "1"
  if (args.recordRun !== true && !legacyRead) {
    const limit = Math.max(1, Math.min(200, Number.isFinite(Number(args.limit)) ? Math.floor(Number(args.limit)) : 50))
    const offset = Math.max(0, Number.isFinite(Number(args.offset)) ? Math.floor(Number(args.offset)) : 0)
    const page = readSecurityFlows(raw, projectId, { limit, offset, tier: "leads" })
    const banner = "⚠️  LEXICAL TOKEN CO-OCCURRENCE — NOT DATA FLOW; NOT A VULNERABILITY FINDING\n"
    const tierNote =
      formatSecurityTierDeclaration() +
      projectLanguageDeclaration(raw, projectId) +
      coverageDeclaration(raw, projectId) +
      taintCoverageDeclaration(raw, projectId) +
      rulesetDeclaration(page.rows)
    const gradeLabel = (severity: string): string =>
      severity === "critical" ? "exec" : severity === "high" ? "high" : severity === "medium" ? "medium" : severity === "low" ? "low" : "unknown"
    const leadLabel = (type: string): string => String(type ?? "unknown").replace(/_/g, " ")

    if (!page.initialized) {
      return textResult(banner + tierNote + `\nsecurity leads: engine not initialized — ${page.message ?? "run bb index --post"}`)
    }

    const derived = securityStaleness(raw, projectId, page.rows.map((row) => row.file))
    const lines = page.rows.map((row) => {
      const evidence: any = row.evidence ?? {}
      const sourceLine = row.sourceLine ?? evidence?.store?.sourceLine ?? evidence?.source?.line ?? null
      const sinkLine = row.sinkLine ?? evidence?.store?.sinkLine ?? evidence?.sink?.line ?? null
      const reach = Array.isArray(evidence?.reachPath) && evidence.reachPath.length > 0 ? ` [reach: ${evidence.reachPath.join(" -> ")}]` : ""
      const where = row.file ? `${row.file}:${sinkLine ?? "?"}` : "<unknown file>"
      return (
        `  [${gradeLabel(row.severity)}] lead: ${leadLabel(String(row.vulnerabilityType))} @ ${where}` +
        ` <- source:${sourceLine ?? "?"}; rule=${row.ruleId}; symbol=${row.symbolName ?? "?"}${reach}` +
        `${row.file && derived.isStale(row.file) ? " [stale]" : ""}`
      )
    })
    const head =
      `security leads: ${page.total} stored lead(s)` +
      (page.total === 0 ? " (none stored for this project — declared empty, not a clean result)" : "")
    const countLine =
      `\n[leads: showing ${page.rows.length} of ${page.total}; offset ${offset}; page size ${page.limit}; tier=leads` +
      `${page.truncated ? "; more available — pass offset to page" : ""}]`
    const footer = derived.footer ? `\n\n${derived.footer}` : ""
    return textResult(
      banner +
        tierNote +
        "\n" +
        head +
        "\n" +
        (lines.length > 0 ? lines.join("\n") : "  no stored leads on this page") +
        countLine +
        footer,
    )
  }

  // ── M72 recordRun: persist the spec-engine leads ─────────────────────────
  // recordRun is the one write. It persists the M72 store's census (not a
  // display window) so completeAnalysisRun cannot auto-resolve a lead it never
  // looked at. The fingerprint is the stored lead id, which is line-number-free:
  // moving a function does not create a new history finding.
  if (args.recordRun === true && !legacyRead) {
    const banner = "⚠️  LEXICAL TOKEN CO-OCCURRENCE — NOT DATA FLOW; NOT A VULNERABILITY FINDING\n"
    const tierNote = formatSecurityTierDeclaration() + projectLanguageDeclaration(raw, projectId) + coverageDeclaration(raw, projectId)
    const page = readSecurityFlows(raw, projectId, { limit: 50_000, offset: 0, tier: "leads" })
    if (!page.initialized) {
      return textResult(banner + tierNote + `\nrecordRun: engine not initialized — ${page.message ?? "run bb index --post"}`)
    }
    const gradeLabel = (severity: string): string =>
      severity === "critical" ? "exec" : severity === "high" ? "high" : severity === "medium" ? "medium" : severity === "low" ? "low" : "unknown"
    const leadLabel = (type: string): string => String(type ?? "unknown").replace(/_/g, " ")
    const rows = page.rows
    const recorded = await executeAnalysis({
      projectId,
      kind: "security",
      input: { options: args },
      persist: () =>
        rows.map(
          (row): AnalysisFindingInput => ({
            fingerprint: `m72:${row.id}`,
            rule: row.ruleId,
            title: `lead: ${leadLabel(String(row.vulnerabilityType))}`,
            severity: row.severity,
            confidence: null,
            evidence: [
              {
                kind: "security_lead",
                description: `${row.ruleId} ${row.vulnerabilityType} ${row.file ?? "?"}:${row.sinkLine ?? "?"}`,
              },
            ],
            limitations: ["Lexical lead: not a dataflow proof; validate manually."],
            evidenceClass: "static_finding",
            engine: "m72-security-spec",
            location: row.file ? `${row.file}:${row.sinkLine ?? "?"}` : null,
            state: undefined,
          }),
        ),
    })
    const preview = rows.slice(0, SECURITY_FINDINGS_WINDOW).map((row) => {
      const where = row.file ? `${row.file}:${row.sinkLine ?? "?"}` : "<unknown file>"
      return `  [${gradeLabel(row.severity)}] lead: ${leadLabel(String(row.vulnerabilityType))} @ ${where} <- source:${row.sourceLine ?? "?"}; rule=${row.ruleId}`
    })
    return textResult(
      banner +
        tierNote +
        `\nrecorded run: ${recorded.report.run.id}\nnew=${recorded.report.newFindings} repeated=${recorded.report.repeatedFindings} resolved=${recorded.report.resolvedFindings}` +
        `\n${rows.length} leads recorded` +
        (preview.length > 0 ? "\n" + preview.join("\n") : "\n  no stored leads to record") +
        `\n[recordRun: ${rows.length} lead(s) persisted; preview shows ${Math.min(rows.length, SECURITY_FINDINGS_WINDOW)}]`,
    )
  }

  // ── Legacy live scan (BB_SECURITY_LEGACY=1), optionally the recorded run ─
  const recordRun = args.recordRun === true
  const scanCap = recordRun ? SECURITY_RECORD_RUN_CENSUS_CAP : SECURITY_SCAN_CAP
  const result: any = await CrossLanguageSecurityAnalysis.analyzeSecurityAcrossLanguages(projectId, { maxResults: scanCap })
  const findings: any[] = result?.findings ?? []
  const suspicious: any[] = result?.suspiciousSources ?? []
  const summary = result?.summary
  const derived = securityStaleness(raw, projectId, observedPaths(findings, suspicious))

  // Phase 0: honesty banner and tier declaration — this tool is a lead generator, not a vulnerability scanner
  const banner = "⚠️  LEXICAL TOKEN CO-OCCURRENCE — NOT DATA FLOW; NOT A VULNERABILITY FINDING\n"
  const tierNote = formatSecurityTierDeclaration() + projectLanguageDeclaration(raw, projectId) + coverageDeclaration(raw, projectId)

  // Stored grades are lexical classes, not risk. The lead answer must not print
  // the word "critical" over a co-occurrence pair; it maps the class to an
  // execution-grade label and keeps the real state in the evidence.
  const gradeLabel = (severity: string): string =>
    severity === "critical" ? "exec" : severity === "high" ? "high" : severity === "medium" ? "medium" : severity === "low" ? "low" : "unknown"

  // The engine's own census versus what is on screen. The short
  // "(N beyond the cap)" is not enough on its own: the ordinary read — the
  // answer an agent actually calls — must also carry the explicit CAPPED
  // sentence, not reserve it for the recordRun branch.
  const capNote =
    result?.truncatedFindings > 0
      ? ` — CAPPED at ${scanCap.toLocaleString("en-US")}; ${result.deduplicatedFlows} lead(s) exist and ${result.truncatedFindings} were not examined`
      : ""
  const countLine =
    `\n[scan: ${result?.scannedFlows ?? 0} taint flow(s) indexed → ${result?.deduplicatedFlows ?? 0} lead(s)` +
    `${result?.truncatedFindings ? ` (${result.truncatedFindings} beyond the cap)` : ""};` +
    ` showing ${Math.min(findings.length, SECURITY_FINDINGS_WINDOW)} lead(s)` +
    `${suspicious.length ? ` and ${Math.min(suspicious.length, SECURITY_SUSPICIOUS_WINDOW)} of ${suspicious.length} unvalidated observation(s)` : ""}]` +
    capNote
  const head = summary
    ? `security leads: ${summary.resolved} resolved pair(s) / ${summary.unresolvedSources} unvalidated; lexical grades (not risk): ${summary.critical} exec / ${summary.high} high / ${summary.medium} medium / ${summary.low} low${summary.unknown ? ` / ${summary.unknown} unknown` : ""} / ${summary.mitigated} mitigated`
    : `security leads (${findings.length})`
  const where = (finding: any) => (finding.file ? `${finding.file}:${finding.line ?? "?"}` : "<unresolved location>")
  const lines = findings.slice(0, SECURITY_FINDINGS_WINDOW).map(
    (finding: any) =>
      `  [${gradeLabel(finding.severity)}] lead: ${finding.label ?? finding.type} token pair${finding.symbol ? ` (${finding.symbol})` : ""} @ ${where(finding)}` +
      `${finding.sourceType ? ` <- ${finding.sourceType}` : ""}${finding.sinkType ? ` -> ${finding.sinkType}` : ""}` +
      `${finding.mitigated ? " [mitigated]" : ""}${finding.file && derived.isStale(finding.file) ? " [stale]" : ""}`,
  )
  const sourceLines = suspicious.slice(0, SECURITY_SUSPICIOUS_WINDOW).map((source: any) => {
    const isSourceOnly = source.state === "source_only"
    return (
      `  [${gradeLabel(source.severity)}] unvalidated ${isSourceOnly ? "input source" : "sink"}: ${source.label ?? source.type}` +
      `${source.symbol ? ` ${source.symbol}` : ""} @ ${where(source)}` +
      ` (${isSourceOnly ? "no sink reached" : "sink found; source endpoint not resolved to an indexed symbol"})` +
      `${source.file && derived.isStale(source.file) ? " [stale]" : ""}`
    )
  })
  const footer = derived.footer ? `\n\n${derived.footer}` : ""

  if (!recordRun) {
    return textResult(
      banner + tierNote + "\n" +
      head +
        "\n" +
        (lines.length ? lines.join("\n") : "  no leads with both endpoints resolved") +
        countLine +
        (sourceLines.length ? `\n\nunvalidated observations (leads, not confirmed exploitable paths):\n${sourceLines.join("\n")}` : "") +
        footer,
    )
  }

  // ── recordRun: persist a census-sized snapshot of the analysed set ───────
  const recorded = await executeAnalysis({
    projectId,
    kind: "security",
    input: { options: args },
    persist: () =>
      findings.map(
        (finding: any): AnalysisFindingInput => ({
          // Identity survives a re-grade (severity is not part of it) and must
          // distinguish the two flow states: a confirmed flow and a mitigated
          // flow at the same sink are two findings in the report, so they cannot
          // share one persisted row: completeAnalysisRun de-duplicates by
          // fingerprint, so a key without the state drops the second one while
          // the response counts both.
          fingerprint: `taint:${finding.type}:${finding.sinkType ?? "?"}:${finding.state ?? "confirmed"}:${finding.file ?? "?"}:${finding.line ?? "?"}`,
          rule: finding.type ?? "security",
          title: finding.label ?? finding.type ?? "security finding",
          severity: finding.severity ?? "medium",
          confidence: typeof finding.confidence === "number" ? finding.confidence : null,
          evidence: finding.evidence ?? [],
          limitations: finding.limitations ?? [],
          evidenceClass: "static_finding",
          engine: "taint@intelligence",
          location: finding.file ? `${finding.file}:${finding.line ?? "?"}` : null,
          state: finding.mitigated ? "mitigated" : undefined,
        }),
      ),
  })
  return textResult(
    banner + tierNote + "\n" +
    head +
      `\nrecorded run: ${recorded.report.run.id}\nnew=${recorded.report.newFindings} repeated=${recorded.report.repeatedFindings} resolved=${recorded.report.resolvedFindings}` +
      "\n" +
      `${findings.length} leads recorded` +
      capNote +
      (lines.length ? "\n" + lines.join("\n") : "") +
      countLine +
      (sourceLines.length ? `\n\nunvalidated observations (not persisted — leads, not confirmed exploitable paths):\n${sourceLines.join("\n")}` : "") +
      footer,
  )
}

/** Exported for the gates: the history page's declared finding bound. */
export const historyFindingCap = SECURITY_HISTORY_FINDINGS_CAP
