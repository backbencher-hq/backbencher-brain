// ide/vscode/src/status-model.ts — M25.E3 core (pure, headless-testable).
// Author: Muhammad Ishaq Khan
//
// The single owner of what the status surface may say (issue #501). Every
// rendered fact is derived from declared inputs; the render laws below ARE
// the honesty contract (§4.3) made mechanical:
//
//   law-stale:      staleness.stale === true  =>  staleBadge !== null
//                   (suppressing the badge is a verifier mutation, not an
//                   implementation choice)
//   law-unknown:    staleness.status === "unknown" is rendered as "unknown",
//                   never as "fresh" (silence is guilt — freshness.ts)
//   law-undeclared: a language with no declared claim level renders
//                   "undeclared", never an invented level
//   law-failure:    every failure state carries at least one action; a
//                   failure with no remediation path is a silent lie
//   law-identity:   the claim table is shipped with the extension and
//                   drift-gated against the generated tool doc
//                   (docs/m24/TOOL-DOC.md) by the E3 verifier — the UI can
//                   never claim more than the evidence chain recorded
//
// Rendering happens as data (StatusView). The extension layer maps it onto
// the status bar; E5 captures the in-editor renders as screenshots.

/** The launch set — single owner is src/lsp/launch_languages.ts (M29.R2:
 *  wave-1 adds javascript and python; this copy was a drift hazard). */
import { LAUNCH_LANGUAGES, type LaunchLanguage } from "../../../src/lsp/launch_languages"
export { LAUNCH_LANGUAGES }
export type { LaunchLanguage }

/**
 * Declared per-language claim levels, shipped with the extension.
 *
 * The language SET derives from the single launch-set owner
 * (src/lsp/launch_languages.ts, LAUNCH_LANGUAGES) — it is imported, never
 * re-typed, so every launched language has an entry here. The claim LEVEL per
 * language stays evidence-derived: the languages carried over from M24/M29
 * keep their recorded levels (I1, protocol-passed). The M29 wave-3 languages
 * (tsx, html, css, …, terraform — owner-approved 2026-11-08) have no
 * recorded claim in the extension's claim table yet, so they receive I0
 * (UNVERIFIED), the lowest claim. A launched-but-not-yet-measured language
 * renders honestly as unverified; it is never inflated to a level the
 * evidence chain has not recorded.
 *
 * DRIFT-GATED: script/m25/verify-status-surface.ts parses the generated
 * docs/m24/TOOL-DOC.md and fails this suite on any divergence. The value is
 * the WEAKEST feature level for the language (features are only as strong
 * as the weakest claim — contract §2).
 */
import { CLAIM_LEVELS as GENERATED_CLAIM_LEVELS } from "./claim-levels.generated"

/** The extension's per-language claim table. DERIVED, not hand-set: it is the
 *  generated module produced by the same evidence that writes the M24 tool
 *  documentation (script/m24/generate-tool-doc.ts), so the status bar and the
 *  docs cannot disagree. A language whose wave leg is not verified carries I0
 *  (unverified); its reason lives in the sealed disposition or the failed leg. */
export const CLAIM_LEVELS: Record<LaunchLanguage, string> = GENERATED_CLAIM_LEVELS as Record<LaunchLanguage, string>

/** Human-readable expansion of a claim level — CONTRACT §2 ladder (single source).
 *
 *  docs/IDE-HONESTY-CONTRACT.md §2 governs this ladder:
 *    I0 UNVERIFIED, I1 PROTOCOL-PASSED, I2 INDEX-CONFORMANT,
 *    I3 EDITOR-VERIFIED, I4 FORK-VERIFIED, I5 SCOPED-VERIFIED.
 *  No second ladder may be defined here; any other copy of this ladder in the
 *  repo is a defect to be removed, not a source to be mirrored.
 */
export function describeLevel(level: string): string {
  const known: Record<string, string> = {
    I0: "I0 — UNVERIFIED",
    I1: "I1 — PROTOCOL-PASSED",
    I2: "I2 — INDEX-CONFORMANT",
    I3: "I3 — EDITOR-VERIFIED",
    I4: "I4 — FORK-VERIFIED",
    I5: "I5 — SCOPED-VERIFIED",
  }
  return known[level] ?? level
}

/** The P2 stale marker shape (src/lsp/freshness.ts) — the wire contract. */
export interface StaleMarkerInput {
  stale: boolean
  status: "fresh" | "stale" | "missing" | "unknown"
  pendingReindex: boolean
  lastReindexAt?: string
}

export interface StatusInput {
  server: {
    up: boolean
    /** version from initialize result; null when not yet known */
    version: string | null
    versionOk: boolean
  }
  /** §7.3 activation budget facts; null when activation has not completed.
   * Law-budget (contract §6): a budget miss is SURFACED on the status
   * surface and degrades the badge — never hidden behind a clean check. */
  budget?: { activationMs: number; declaredBudgetMs: number; withinBudget: boolean } | null
  index: {
    phase: "idle" | "ready" | "awaiting-consent" | "estimating" | "indexing" | "cancelled" | "failed" | "no-index"
    filesDone?: number
    filesTotal?: number
    /** E8: the failure reason, so the tooltip can state it instead of pointing at
     *  a surface that does not exist. */
    error?: string
  }
  /** staleness of the active file; null when no active editor */
  staleness: StaleMarkerInput | null
  /** active editor language id (null when no active editor) */
  language: string | null
}

export interface StatusAction {
  /** command title as shown to the user */
  title: string
  /** extension command id */
  command: string
}

export interface StatusView {
  /** status bar text (short) */
  badge: string
  /** the full honest surface, one line per fact */
  tooltipLines: string[]
  /** remediation actions for failure states (law-failure) */
  actions: StatusAction[]
  /** the stale marker text; law-stale: non-null whenever input staleness.stale */
  staleBadge: string | null
  /** per-language declared levels (law-undeclared: unknown languages absent) */
  perLanguage: Array<{ language: string; level: string; description: string }>
}

const STALE_BADGE = "⚠ stale"
const STALE_TEXT: Record<StaleMarkerInput["status"], string> = {
  fresh: "fresh (reindexed)",
  stale: "STALE — index behind your edits; results may be wrong until reindex",
  missing: "MISSING — file is not in the index; results are unavailable until reindex",
  unknown: "UNKNOWN — freshness could not be determined; treated as stale (silence is guilt)",
}

export function renderStatus(input: StatusInput): StatusView {
  const tooltipLines: string[] = []
  const actions: StatusAction[] = []

  // --- Server state ---------------------------------------------------------
  if (!input.server.up) {
    tooltipLines.push("server: DOWN — no LSP features")
    actions.push({ title: "Restart bb_lsp", command: "bbLsp.restartServer" })
  } else if (!input.server.versionOk) {
    tooltipLines.push(`server: running at ${input.server.version ?? "(version not reported)"} — INCOMPATIBLE with the declared minimum; features off`)
    actions.push({ title: "Restart bb_lsp", command: "bbLsp.restartServer" })
  } else {
    tooltipLines.push(`server: running (${input.server.version ?? "version not reported"})`)
  }

  // --- Index state ----------------------------------------------------------
  switch (input.index.phase) {
    case "idle":
      tooltipLines.push("index: not started — no detection has run yet")
      actions.push({ title: "Index now", command: "bbLsp.indexNow" })
      break
    case "ready":
      tooltipLines.push("index: ready")
      break
    case "indexing": {
      const done = input.index.filesTotal ? `${input.index.filesDone ?? 0}/${input.index.filesTotal}` : ""
      tooltipLines.push(`index: indexing ${done} — editor stays usable; features arrive when it lands`)
      actions.push({ title: "Index now", command: "bbLsp.indexNow" })
      break
    }
    case "estimating":
      tooltipLines.push("index: estimating workspace scale…")
      break
    case "awaiting-consent":
      tooltipLines.push("index: no index yet — consent pending")
      actions.push({ title: "Index now", command: "bbLsp.indexNow" })
      break
    case "no-index":
      tooltipLines.push("index: NO INDEX — features are off until an index exists")
      actions.push({ title: "Index now", command: "bbLsp.indexNow" })
      break
    case "cancelled":
      tooltipLines.push("index: cancelled — partial index on disk; reopen resumes without re-asking")
      actions.push({ title: "Index now", command: "bbLsp.indexNow" })
      break
    case "failed":
      // E8, MEASURED DEFECT: this said "see output channel for the honest error",
      // and NO OUTPUT CHANNEL EXISTS in the extension (no createOutputChannel
      // anywhere in ide/vscode/src). It pointed the reader at a surface that has
      // never been built, which is the same class of lie as a fabricated number:
      // the user is told their answer is one click away when it is nowhere.
      //
      // The honest statement names a surface that DOES exist and carries the
      // reason: the status item is clickable (`bbLsp.showStatusPanel`) and the
      // failure was already surfaced as an error notification when it happened.
      // `index.error` is included when the caller supplies it, so the tooltip can
      // carry the actual cause instead of redirecting.
      tooltipLines.push(
        input.index.error !== undefined && input.index.error.length > 0
          ? `index: FAILED — ${input.index.error}`
          : "index: FAILED — click for details, or run “Index now” to retry",
      )
      actions.push({ title: "Index now", command: "bbLsp.indexNow" })
      break
  }

  // --- Staleness of the active file (law-stale, law-unknown) ----------------
  let staleBadge: string | null = null
  if (input.staleness !== null) {
    tooltipLines.push(`active file: ${STALE_TEXT[input.staleness.status]}`)
    if (input.staleness.stale) staleBadge = STALE_BADGE
  }

  // --- Activation budget (law-budget: a miss is surfaced, never hidden) -----
  const overBudget = input.budget !== null && input.budget !== undefined && input.budget.withinBudget === false
  if (input.budget !== null && input.budget !== undefined) {
    tooltipLines.push(
      overBudget
        ? `activation: ${input.budget.activationMs}ms — OVER the declared ${input.budget.declaredBudgetMs}ms budget (contract §7.3); startup was degraded, this is not a silent miss`
        : `activation: ${input.budget.activationMs}ms (declared budget ${input.budget.declaredBudgetMs}ms)`,
    )
  }

  // --- Per-language declared levels (law-undeclared) ------------------------
  const perLanguage = LAUNCH_LANGUAGES.filter((l) => CLAIM_LEVELS[l] !== undefined).map((l) => ({
    language: l,
    level: CLAIM_LEVELS[l],
    description: describeLevel(CLAIM_LEVELS[l]),
  }))
  if (input.language !== null) {
    const declared = (LAUNCH_LANGUAGES as readonly string[]).includes(input.language)
    tooltipLines.push(
      declared
        ? `this file (${input.language}): ${describeLevel(CLAIM_LEVELS[input.language as LaunchLanguage])}`
        : `this file (${input.language}): no declared claim level — features not offered`,
    )
  }

  // --- Badge ----------------------------------------------------------------
  let badge: string
  if (!input.server.up) badge = "$(error) bb: server down"
  else if (!input.server.versionOk) badge = "$(error) bb: version"
  else if (staleBadge !== null) badge = `$(warning) bb ${STALE_BADGE}`
  else if (overBudget) badge = "$(warning) bb: slow start"
  else if (input.index.phase === "indexing") badge = "$(sync~spin) bb: indexing"
  else if (input.index.phase === "no-index" || input.index.phase === "awaiting-consent" || input.index.phase === "estimating") badge = "$(circle-slash) bb: no index"
  else if (input.index.phase === "failed") badge = "$(error) bb: index failed"
  else if (input.index.phase === "cancelled") badge = "$(circle-slash) bb: paused"
  else badge = "$(check) bb"

  return { badge, tooltipLines, actions, staleBadge, perLanguage }
}
