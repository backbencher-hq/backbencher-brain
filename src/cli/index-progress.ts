/**
 * Live progress rendering for `bb index`.
 *
 * Why this exists
 * ---------------
 * The previous implementation wrote one `\r`-prefixed line per update. That is
 * correct ONLY on a real TTY. When stdout/stderr is a pipe, a file, or a CI log,
 * `\r` does not erase anything, so every throttled update appended to the same
 * physical line and the log filled with a single unreadable smear of repeated
 * `[progress]` fragments — the "endless lines" users reported.
 *
 * This module renders to the terminal when there is one, and degrades to sparse,
 * newline-delimited, timestamped progress lines when there is not. Non-TTY output
 * is additionally rate-limited by *percentage milestones* rather than by a fixed
 * interval, so a long run cannot produce unbounded log volume.
 *
 * It also owns the human-facing framing the product promises:
 *   - an elapsed clock that starts the moment indexing starts
 *   - live counts of what has been collected so far
 *   - a size-appropriate expectation ("a moment", "a few minutes", "grab a coffee")
 *   - a completion summary, and a support escalation hint when a run is slow
 *
 * ── THE ETA COVERS PARSE, AND SAYS SO; DERIVED WORK IS A NAMED PHASE ─────────
 *
 * The progress bar used to be a PARSE-ONLY bar wearing the name of the whole run,
 * and it printed `eta=0s` / `eta=finishing` at the moment parsing finished. Measured
 * on a 123-file fixture: the bar read `100% ... eta=finishing` at 10.7 s while the
 * command ran until 28.3 s — the ten derived phases plus the embedding drain were
 * 62% of the wall time and were rendered as nothing at all. On the owner's real run
 * (22m19s total) the file loop finished early and the remaining majority of the
 * command was a silent `finishing`.
 *
 * Two things were wrong and only one of them is a number:
 *   1. The derived phases were not shown. They are now: `[k/10] <name>` for each of
 *      the ten steps the indexer runs, driven by the phase lines it already prints.
 *   2. An ETA was printed for work it could not see. It is NOT replaced with an
 *      estimated derived-phase ETA, because that number would be fabricated: the
 *      cost of resolution/enrichment/gravity/taint/health depends on graph shape and
 *      on provider latency, not on the file count the only available signal comes
 *      from. A wrong estimate was the defect; a guessed derived ETA would be the
 *      same defect with different arithmetic. So the parse ETA is LABELLED as the
 *      parse ETA while parsing, and once parsing ends the display switches to an
 *      INDETERMINATE `[k/10] <name> (elapsed Ns)` — an honest spinner, which is
 *      strictly better than a number that will be wrong.
 *
 * A run that finds no files prints "nothing to index" and no bar at all: a bar at
 * 0/0 is motion that says work is happening when none is.
 */

import { bold, colorEnabled, cyan, dim, green, red, yellow } from "./terminal-style"

// A file count below this is effectively instant; we say so rather than showing
// a spinner the user never needed to see.
const SMALL_PROJECT_FILES = 150
// Below this, even "a few minutes" is a lie: a 7-file project finishes in seconds.
const TINY_PROJECT_FILES = 50
// Encouragement bands below this file count are noise, not progress.
const ENCOURAGEMENT_MIN_FILES = 50
// How far back the throughput window looks when estimating the remaining time.
const RATE_WINDOW_MS = 45_000
// Per-file allowance used to scale "longer than we expect" to the project's size.
const EXPECTED_MS_PER_FILE = 250
// Above this, indexing is long enough that the user needs to be told it is normal
// and that they are expected to wait rather than assume the process is hung.
const BIG_PROJECT_FILES = 4000
// A run slower than this (and not already reported as a failure) is the point
// where a user is most likely to suspect a hang. Nudge them to report it.
const SLOW_RUN_MS = 3 * 60 * 1000

export const SUPPORT_EMAIL = "support@backbencher.cc"

// ── THE TEN POST-PROCESSING PHASES ────────────────────────────────────────────────────────────────
//
// The indexer runs these AFTER the file loop, in this order, and prints `[k/10] <label>…` for each
// (src/ast/parallel-indexer.ts runPostProcessing). This list is the DISPLAY's copy — the ten step
// numbers a user sees. It is declared as data in one place because the phase display and the
// closing summary must not each keep their own idea of how many steps there are.
//
// It is NOT the same shape as `stats.phases`: the indexer RECORDS eleven timings (cross-language is
// its own recorded phase, printed on the `[1/10]` line group rather than given a number). The
// summary therefore reports what `stats.phases` actually holds — the recorded timings — and never
// derives its table from this list. Keeping the two apart is what lets the display say "step 6 of
// 10" while the summary prints eleven measured rows without either number being a lie.
export const POST_PHASES: ReadonlyArray<{ step: number; label: string; records: readonly string[] }> = [
  // Step 1 records TWO timings: `relationships`, and `crossLanguage` as its own measured phase —
  // the indexer narrates them on one `[1/10]` line group rather than giving cross-language its own
  // step number. That is the one place the step count and the recorded count disagree (10 vs 11),
  // and it is DECLARED here so neither the display nor the summary has to guess.
  { step: 1, label: "resolving cross-file relationships", records: ["relationships", "crossLanguage"] },
  { step: 2, label: "enriching relationships (the why: role, pattern, layer, criticality)", records: ["enrichment"] },
  { step: 3, label: "computing gravity scores", records: ["gravity"] },
  { step: 4, label: "analyzing taint flows & security", records: ["taint"] },
  { step: 5, label: "computing project health", records: ["health"] },
  { step: 6, label: "integrity & freshness", records: ["integrity"] },
  { step: 7, label: "vector blobs", records: ["vectorBlobs"] },
  { step: 8, label: "resolving the import lane", records: ["importLane"] },
  { step: 9, label: "content-search index (FTS5 trigram)", records: ["contentFts"] },
  { step: 10, label: "planner stats (ANALYZE)", records: ["analyze"] },
] as const

/** How many derived steps a full run performs — the denominator of the `[k/N]` display. */
export const POST_PHASE_STEPS = POST_PHASES.length

/**
 * The display label for every RECORDED phase key (`PostProcessingPhaseTiming["name"]`), built from
 * POST_PHASES so the summary's phase table cannot name a phase differently from the spinner that
 * ran it. The `crossLanguage` entry exists only through the step-1 `records` pair above; a key
 * POST_PHASES does not mention would have no label and would print under its internal spelling.
 */
export const PHASE_NAMES: Readonly<Record<string, string>> = Object.fromEntries(
  POST_PHASES.flatMap((p) =>
    p.records.map((key) => [
      key,
      // Step 1's two recordings share one line of narration; the second is named as the
      // sub-phase it is so the summary does not print the same label twice.
      key === "crossLanguage" ? "cross-language evidence" : p.label,
    ]),
  ),
)

/** A recorded phase key, as `PostProcessingPhaseTiming["name"]` declares it. */
export type PostPhaseKey = string

/**
 * One recorded phase timing, as the indexer names it in `PostProcessingPhaseTiming`.
 * Structural rather than imported so this leaf module stays free of the indexer's graph; the
 * `name`/`ms`/`outcome` triple is the contract, and `finish()` joins on `name`.
 */
export interface PhaseTiming {
  name: string
  ms: number
  outcome: "ok" | "failed" | "skipped"
}

/**
 * The step a line announces, or null when the line is not a phase announcement.
 *
 * The indexer prints `  [7/10] vector blobs…`; this reads that back so the CLI can turn the
 * indexer's OWN narration into the display instead of re-deriving the phase order. Returns the
 * parsed step and label rather than a bare number so the caller can show the name the indexer
 * chose, which is the thing that cannot drift from the work.
 */
export function phaseFromLine(line: string): { step: number; total: number; label: string } | null {
  const s = line.trim()
  if (!s.startsWith("[")) return null
  const close = s.indexOf("]")
  if (close < 0) return null
  const head = s.slice(1, close) // e.g. "7/10"
  const slash = head.indexOf("/")
  if (slash <= 0) return null
  const step = Number(head.slice(0, slash))
  const total = Number(head.slice(slash + 1))
  if (!Number.isInteger(step) || !Number.isInteger(total) || step < 1 || total < 1) return null
  const label = s.slice(close + 1).trim().replace(/[…\.]+$/, "").trim()
  if (label.length === 0) return null
  return { step, total, label }
}

/**
 * Is this line the start of the derived half (i.e. the parse bar must stop claiming completion)?
 *
 * Only the NUMBERED `[k/10]` announcements count. `bounded: …` lines are deliberately NOT matched:
 * the bounded incremental pass prints them as RESULT summaries ("bounded: N symbols touched"), so
 * treating that prefix as a phase start would switch the display at the moment the work ended.
 * A bounded run therefore keeps the parse display until it finishes — which is honest, because a
 * bounded pass is a short tail, not the ten-phase cascade the numbered display exists for.
 */
export function isDerivedPhaseLine(line: string): boolean {
  return phaseFromLine(line) !== null
}

/**
 * Encouragement that tracks how close the run is to finishing.
 *
 * The single up-front expectation ("grab a coffee") is right when it is printed
 * and wrong for the following hour: it tells a user watching 4,000 of 8,000
 * files that this takes a while, which is precisely when they most need to be
 * told it is nearly done. Announced once per band, so it reads as progress
 * rather than nagging — and so it never overwrites the live bar's own line.
 *
 * Bands are keyed on completion percentage, not file counts, so the wording
 * tracks the run the user is actually watching.
 */
export function encouragementFor(pct: number, isBigProject: boolean, totalFiles = Number.MAX_SAFE_INTEGER): string | null {
  // Encouragement is for runs long enough to need it. On a 7-file project the first
  // update is "1/7 files" = 14%, and announcing "a quarter of the way in" there is
  // noise dressed as progress — measured on a real 7-file run, which finished in 2s.
  if (totalFiles < ENCOURAGEMENT_MIN_FILES) return null
  if (pct >= 100) return null
  if (pct >= 95) return "almost there — finishing up"
  if (pct >= 80) return "in the final stretch"
  if (pct >= 50) return "past the halfway mark"
  if (pct >= 25) return "a quarter of the way in"
  // Below 25% there is nothing to encourage. (The old code had a branch here that
  // returned null for big projects and then returned null anyway — dead code whose
  // comment claimed a "go away" line this function never had. That line is printed
  // once, up front, by expectationFor.)
  return null
}

/** How many files a file count represents, for choosing the big-project tone. */
export function isBigProject(totalFiles: number): boolean {
  return totalFiles >= BIG_PROJECT_FILES
}

export interface IndexProgressStats {
  processedFiles: number
  totalFiles: number
  skippedFiles?: number
  errorFiles?: number
  currentFile?: string
  filesPerSecond?: number
  elapsedSeconds?: number
  // Live tallies, when the indexer can supply them mid-run.
  symbols?: number
  relationships?: number
  embeddings?: number
}

export interface IndexProgressOptions {
  stream: NodeJS.WriteStream
  isTTY: boolean
  startedAt: number
  totalFiles: number
  /** Non-TTY logs get a milestone line at most this often. */
  nonTtyIntervalMs?: number
}

/** Human-readable duration. `null`/negative input yields "…". */
export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return "…"
  const total = Math.floor(ms / 1000)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return `${h}h ${m}m ${s}s`
  if (m > 0) return `${m}m ${s}s`
  return `${s}s`
}

/**
 * A phase duration that does NOT floor to `0s` for sub-second work.
 *
 * `formatDuration` is for the clock (elapsed/ETA), where whole seconds are the right granularity.
 * It is WRONG for the per-phase table: the ten derived phases on a small project finish in 4-70ms
 * each, and every one of them printed `0s` — a table of zeros reads as "nothing happened" for ten
 * phases that each did real work. Sub-second values keep their milliseconds; a phase measured at
 * `0ms` prints `0ms`, which is an honest zero and distinguishable from an absent row.
 */
export function formatPhaseMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) return "…"
  if (ms < 1000) return `${Math.round(ms)}ms`
  return formatDuration(ms)
}

/**
 * What the user should expect up front, based on project size. Used as a single
 * reassuring line rather than repeated nagging.
 *
 * The tiny band exists because "a few minutes at most" was printed for a 7-file
 * project that finished in two seconds — measured — which teaches the user that the
 * tool's estimates are not worth reading. The module docstring always promised a
 * "a moment" band; this is it.
 */
export function expectationFor(totalFiles: number): string {
  if (totalFiles <= 0) return "nothing to index — the index is already up to date"
  if (totalFiles < TINY_PROJECT_FILES) return "a moment — this is a tiny project"
  if (totalFiles < SMALL_PROJECT_FILES) return "this is a small project — a few minutes at most"
  if (totalFiles < BIG_PROJECT_FILES) return "this will take a few minutes"
  return "large project — this takes a while. Grab a coffee; bb keeps working in the background"
}

function countWithCommas(n: number | undefined): string {
  if (n === undefined || n === null || !Number.isFinite(n)) return "?"
  return n.toLocaleString()
}

/** One (timestamp, files-done) observation, for the windowed rate. */
export interface RateSample {
  at: number
  files: number
}

/**
 * Files per second over the RECENT window, not since the run began.
 *
 * Why not the cumulative average: the file mix changes as a run proceeds, and an
 * average over the whole run answers a question nobody asked — measured on a real
 * index, the ETA slid 33m -> 25m -> 19m -> 8m -> 25m -> 14m -> 20m as faster and
 * slower files arrived, because every one of those numbers was the mean of
 * everything that had happened so far. Two samples inside the window are enough to
 * describe the last stretch; with fewer, the caller falls back to the average.
 */
export function windowedFilesPerSecond(samples: RateSample[], windowMs = RATE_WINDOW_MS): number | null {
  if (samples.length < 2) return null
  const newest = samples[samples.length - 1]
  const inWindow = samples.filter((s) => newest.at - s.at <= windowMs)
  const oldest = inWindow.length >= 2 ? inWindow[0] : samples[samples.length - 2]
  const dt = (newest.at - oldest.at) / 1000
  const df = newest.files - oldest.files
  if (dt <= 0.5 || df <= 0) return null
  return df / dt
}

/**
 * Remaining-time estimate. "…" (null) until it is knowable, and it never claims a
 * run is finished while work remains.
 *
 * `phaseNote` — when the file loop is done but derived phases still run, the honest
 * answer is not a duration but "finishing": measured on a 15.1-minute command whose
 * files were all processed at 5m33s, the old estimator printed `eta=0s` for the
 * remaining two-thirds of the run.
 */
export function estimateRemainingMs(
  stats: IndexProgressStats,
  startedAt: number,
  samples: RateSample[] = [],
  now: number = Date.now(),
): number | null {
  const { processedFiles, totalFiles } = stats
  if (!totalFiles || processedFiles <= 0) return null
  const elapsed = now - startedAt
  if (elapsed < 1000) return null // too little signal to be honest about
  const remaining = totalFiles - processedFiles
  if (remaining <= 0) return 0
  const windowed = windowedFilesPerSecond(samples)
  if (windowed !== null && windowed > 0) {
    // A burst (a page of unchanged files, say) must not claim the rest is instant:
    // the windowed rate is clamped to twice the run's own average before it is used.
    const cumulative = processedFiles / (elapsed / 1000)
    const rate = Math.min(windowed, cumulative * 2)
    if (rate > 0) return (remaining / rate) * 1000
  }
  return (elapsed / processedFiles) * remaining
}

/**
 * One derived-phase line: `[k/N] <label> (elapsed Ns)`.
 *
 * NO ETA. The reason is the whole module docstring and it is not a shortcut: the file count that
 * the only available signal (files done) turns into a rate does not determine the cost of
 * resolution/enrichment/gravity/taint/health, so any number here would be a guess printed in the
 * same place a measurement used to be. A spinner says "running, not stuck" without claiming
 * "N seconds left". `step === 0` is the hand-off instant (the derived half announced, no step yet).
 */
export function formatPhaseLine(
  phase: { step: number; total: number; label: string },
  elapsedMs: number,
  colorEnabled: boolean,
): string {
  const elapsed = formatDuration(elapsedMs)
  if (phase.step <= 0) return `  ${bold("derived:", colorEnabled)} starting the post-processing phases — ${dim(`elapsed ${elapsed}`, colorEnabled)}`
  const head = `  ${bold(`[${phase.step}/${phase.total}]`, colorEnabled)} ${phase.label}…`
  return `${head}  ${dim(`elapsed ${elapsed}`, colorEnabled)}`
}

/** The ETA text: never "0s" while the run still has phases to finish. */
export function formatEta(remainingMs: number | null, filesDone: boolean): string {
  if (remainingMs === null) return "…"
  if (remainingMs <= 0) return filesDone ? "finishing" : "…"
  return formatDuration(remainingMs)
}

/**
 * How long a project of this size may take before a run counts as slower than
 * expected. Scales with the file count, because a fixed threshold cannot be right for
 * both a 200-file library and a 10,000-file monorepo.
 */
export function expectedDurationMs(totalFiles: number): number {
  return Math.max(SLOW_RUN_MS, totalFiles * EXPECTED_MS_PER_FILE)
}

export class IndexProgressRenderer {
  private readonly stream: NodeJS.WriteStream
  private readonly isTTY: boolean
  private readonly startedAt: number
  private totalFiles: number
  private readonly nonTtyIntervalMs: number
  private lastRenderAt = 0
  private lastNonTtyBucket = -1
  private lastLineLength = 0
  private announcedExpectation = false
  private lastEncouragementBand = -1
  /** Recent (timestamp, files-done) observations, for the windowed rate. Bounded. */
  private samples: RateSample[] = []
  /**
   * The derived step this run is on, or null while the file loop is still running.
   *
   * Set by `enterDerived()` / `phase()`. While null the display is a parse bar with a parse ETA;
   * once set, the parse bar is DONE and the display is `[k/N] <name> (elapsed Ns)` with no ETA at
   * all — see the module docstring for why an ETA is not invented here.
   */
  private derived: { step: number; total: number; label: string } | null = null
  /** Set once the derived half is announced done, so the closing summary is printed exactly once. */
  private completed = false
  /** ANSI allowed for this renderer's stream (TTY, minus NO_COLOR; FORCE_COLOR can opt in). */
  private readonly color: boolean

  /** Keep only what the window needs, so a long run cannot grow this without bound. */
  private recordSample(files: number): void {
    const at = Date.now()
    const last = this.samples[this.samples.length - 1]
    if (last && last.files === files) return
    this.samples.push({ at, files })
    while (this.samples.length > 2 && at - this.samples[0].at > RATE_WINDOW_MS * 2) this.samples.shift()
  }

  constructor(opts: IndexProgressOptions) {
    this.stream = opts.stream
    this.isTTY = opts.isTTY
    this.startedAt = opts.startedAt
    this.totalFiles = opts.totalFiles
    this.nonTtyIntervalMs = opts.nonTtyIntervalMs ?? 10_000
    this.color = colorEnabled({ isTTY: opts.isTTY })
  }

  get elapsedMs(): number {
    return Date.now() - this.startedAt
  }

  /** One-time framing line once the file count is known. */
  begin(): void {
    if (this.announcedExpectation) return
    const expected = expectationFor(this.totalFiles)
    this.announcedExpectation = true
    // The expectation/ETA framing is the first thing a user needs; it is emphasised (bold headline,
    // cyan expectation) so it does not read like one more log line.
    this.stream.write(
      `\n${bold(`Indexing ${countWithCommas(this.totalFiles)} files`, this.color)} — ${cyan(expected, this.color)}\n\n`,
    )
  }

  /**
   * Render a progress update. Safe to call very frequently; throttling is
   * internal and differs between TTY and non-TTY.
   */
  update(stats: IndexProgressStats): void {
    // The project size is not known before the scan starts, so the expectation
    // line is emitted on the first real sample rather than up front. Announcing
    // it once (rather than per-update) keeps it a reassurance instead of noise.
    if (!this.announcedExpectation && stats.totalFiles > 0) {
      this.totalFiles = stats.totalFiles
      this.begin()
    }
    // AN EMPTY PROJECT GETS NO BAR. `Indexing 0 files — nothing to index` then a bar at 0/0 reading
    // `100% ... eta=finishing` is motion with no work behind it: measured on an empty directory, the
    // run printed a full bar for a project holding no files. The summary path names "nothing to index"
    // once; the renderer's job is to stay out of its way.
    if (Number(stats.totalFiles ?? 0) === 0 && this.totalFiles === 0) return
    this.maybeEncourage(stats)
    this.recordSample(stats.processedFiles)
    if (this.isTTY) {
      const now = Date.now()
      if (now - this.lastRenderAt < 80) return // smooth, cheap, ~12fps
      this.lastRenderAt = now
      this.renderTtyLine(stats)
      return
    }
    this.renderNonTtyLine(stats)
  }

  /**
   * Print a progress milestone at most once per band. Written ABOVE the live bar
   * so it does not fight the redraw for the same line.
   */
  private maybeEncourage(stats: IndexProgressStats): void {
    const total = stats.totalFiles > 0 ? stats.totalFiles : this.totalFiles
    if (total <= 0) return
    const done = stats.processedFiles + (stats.skippedFiles ?? 0)
    const pct = Math.min(100, Math.floor((done / total) * 100))
    const line = encouragementFor(pct, isBigProject(total), total)
    if (!line) return
    // One announcement per band, identified by which band the run is in.
    const band = pct >= 95 ? 95 : pct >= 80 ? 80 : pct >= 50 ? 50 : pct >= 25 ? 25 : 0
    if (band === this.lastEncouragementBand) return
    this.lastEncouragementBand = band
    if (this.isTTY) {
      // Clear the bar, print the note, and let the next update redraw it.
      this.stream.write(`\r\x1b[2K  ${cyan(line, this.color)}\n`)
      this.lastLineLength = 0
    } else {
      this.stream.write(`${dim("[index]", this.color)} ${cyan(line, this.color)}\n`)
    }
  }

  /**
   * Switch the display from the parse bar to the derived-phase spinner.
   *
   * Called when the indexer announces the first derived phase. The parse bar's 100% and its
   * `eta=finishing` are NOT carried forward: the run is no longer parsing, so what the user needs
   * is which derived step is running and how long the command has been going — an honest
   * INDETERMINATE line rather than a completion claim the derived work contradicts.
   */
  enterDerived(): void {
    if (this.derived) return
    this.clear()
    this.derived = { step: 0, total: POST_PHASE_STEPS, label: "" }
  }

  /** Announce a derived step and render it. Idempotent for the same step. */
  phase(step: number, total: number, label: string): void {
    if (this.completed) return
    const wasInDerived = this.derived !== null
    if (!wasInDerived) this.enterDerived()
    if (this.derived && this.derived.step === step && this.derived.label === label) return
    this.derived = { step, total: total > 0 ? total : POST_PHASE_STEPS, label }
    const line = formatPhaseLine(this.derived, this.elapsedMs, this.color)
    if (this.isTTY) {
      this.lastRenderAt = Date.now()
      this.writeTty(line)
    } else {
      // One newline per phase (ten lines at most) — a phase announcement is exactly the milestone
      // a log wants, so the percentage/interval throttle that governs parse updates does not apply.
      this.lastRenderAt = Date.now()
      this.stream.write(`${line}\n`)
    }
  }

  private renderTtyLine(stats: IndexProgressStats): void {
    // Once the derived half has started, the live line belongs to it: a parse bar here would say
    // 100% / eta=finishing for work the parse bar cannot see. A parse update arriving late (the
    // drainer's progress is announced on the same stream) must not overwrite the phase display.
    if (this.derived) {
      const now = Date.now()
      if (now - this.lastRenderAt < 80) return
      this.lastRenderAt = now
      this.writeTty(formatPhaseLine(this.derived, this.elapsedMs, this.color))
      return
    }
    const total = stats.totalFiles > 0 ? stats.totalFiles : this.totalFiles
    const done = stats.processedFiles + (stats.skippedFiles ?? 0)
    const pct = total > 0 ? Math.min(100, Math.floor((done / total) * 100)) : 0
    const rate = typeof stats.filesPerSecond === "number" ? `${stats.filesPerSecond.toFixed(1)}/s` : "?"
    const remaining = estimateRemainingMs(stats, this.startedAt, this.samples)
    const filesDone = stats.processedFiles >= total
    const eta = formatEta(remaining, filesDone)
    const elapsed = formatDuration(this.elapsedMs)

    // Fixed-width bar so the line does not jitter as digits change width.
    const BAR = 24
    const filled = total > 0 ? Math.round((pct / 100) * BAR) : 0
    const bar = "█".repeat(filled) + "░".repeat(BAR - filled)

    const parts = [
      `  ${bar} ${bold(String(pct).padStart(3) + "%", this.color)}`,
      `${countWithCommas(done)}/${countWithCommas(total)} files`,
      rate,
      `elapsed ${elapsed}`,
      // LABELLED AS THE PARSE ETA. This bar counts files, so its remaining-time estimate is an
      // estimate for the file loop and nothing else; the derived phases after it are not in this
      // number. Saying `ETA` bare is what let a run print `eta=0s` with two-thirds of its wall time
      // still ahead. `parse ETA` scopes the claim to the work the bar is measuring.
      bold(cyan(`parse ETA ${eta}`, this.color), this.color),
    ]
    if (stats.symbols !== undefined) parts.push(`${countWithCommas(stats.symbols)} symbols`)
    if (stats.relationships !== undefined) parts.push(`${countWithCommas(stats.relationships)} rels`)
    if (stats.embeddings !== undefined) parts.push(`${countWithCommas(stats.embeddings)} embeddings`)

    let line = parts.join("  ")
    if (stats.errorFiles) line += `  ${yellow(`⚠ ${stats.errorFiles} errors`, this.color)}`
    if (stats.currentFile) {
      // Keep the tail short; long absolute paths would wrap and break the erase.
      const f = stats.currentFile.length > 48 ? "…" + stats.currentFile.slice(-47) : stats.currentFile
      line += `  ${f}`
    }
    this.writeTty(line)
  }

  private writeTty(line: string): void {
    // Erase the previous line completely, then write. Padding guards against a
    // shorter line leaving the tail of a longer previous line visible.
    const pad = this.lastLineLength > line.length ? " ".repeat(this.lastLineLength - line.length) : ""
    this.stream.write(`\r\x1b[2K${line}${pad}`)
    this.lastLineLength = line.length + pad.length
  }

  /**
   * Non-TTY: emit a milestone line, not a redraw. Bucket by completion percentage
   * AND by wall-clock, so neither a very long run nor a stalled run floods the log.
   */
  private renderNonTtyLine(stats: IndexProgressStats): void {
    // Derived-phase progress is announced by `phase()` at the phase boundary, which is a real
    // milestone; a percentage line from a parse-shaped counter here would interleave with it.
    if (this.derived) return
    const total = stats.totalFiles > 0 ? stats.totalFiles : this.totalFiles
    if (total <= 0) return
    const done = stats.processedFiles + (stats.skippedFiles ?? 0)
    const pct = Math.min(100, Math.floor((done / total) * 100))
    const bucket = Math.floor(pct / 5) // one line per 5% of completion
    const now = Date.now()
    const dueByBucket = bucket > this.lastNonTtyBucket
    const dueByTime = now - this.lastRenderAt >= this.nonTtyIntervalMs
    // Only the very last milestone is always worth logging.
    const isFinal = pct >= 100
    if (!isFinal && !dueByBucket && !dueByTime) return
    if (bucket === this.lastNonTtyBucket) return

    this.lastNonTtyBucket = bucket
    this.lastRenderAt = now
    const remaining = estimateRemainingMs(stats, this.startedAt, this.samples)
    const eta = formatEta(remaining, stats.processedFiles >= total)
    this.stream.write(
      `${dim("[index]", this.color)} ${bold(`${pct}%`, this.color)} ${countWithCommas(done)}/${countWithCommas(total)} files` +
        ` elapsed=${formatDuration(this.elapsedMs)} ${cyan(`eta=${eta}`, this.color)}` +
        (stats.errorFiles ? ` ${yellow(`errors=${stats.errorFiles}`, this.color)}` : "") +
        `\n`,
    )
  }

  /** Clear the live line before the summary prints. */
  clear(): void {
    if (this.isTTY) {
      this.stream.write("\r\x1b[2K")
      this.lastLineLength = 0
    }
  }

  /**
   * Post-run messaging. `ok: false` means the run failed — we do not congratulate
   * the user or suggest a support ticket for a run that did not finish.
   */
  finish(result: { ok: boolean; totalFiles: number; errorCount?: number; cancelled?: boolean }): void {
    this.clear()
    const elapsed = this.elapsedMs
    if (!result.ok) return

    // "Longer than we expect" has to depend on the project, or it fires on healthy
    // runs: a flat 5-minute threshold printed it for a 7-minute index of 5,086 files,
    // which IS the expected time — measured — and a message that says something is
    // wrong when it is not is worse than saying nothing. The allowance scales with the
    // discovered file count, with the old 3-minute floor for small projects.
    const expectedMs = expectedDurationMs(result.totalFiles)
    if (elapsed >= expectedMs) {
      this.stream.write(
        yellow(
          `\nThat took ${formatDuration(elapsed)} — longer than we expect for ${countWithCommas(result.totalFiles)} files.\n` +
            `If it felt like it hung, that is worth reporting: ${SUPPORT_EMAIL}\n`,
          this.color,
        ),
      )
    } else if (elapsed >= SLOW_RUN_MS) {
      this.stream.write(
        yellow(
          `\nTook ${formatDuration(elapsed)}.\n` +
            `If this is slower than usual for your project, tell us: ${SUPPORT_EMAIL}\n`,
          this.color,
        ),
      )
    }
  }

  /** Exposed for the CLI's "nothing to do" fast path. */
  get didAnnounce(): boolean {
    return this.announcedExpectation
  }
}
/**
 * The one live line under an index run while vectors drain. Kept pure and
 * exported so the rate-limit wording is testable without a real provider: a 429
 * must read as a provider rate limit with its retry count and growing backoff,
 * never as a slow indexer.
 */
export function formatEmbeddingDrainLine(progress: {
  queued: number
  completed: number
  active: boolean
  rateLimited: boolean
  retryInMs: number
  retryAttempt: number
  retryDelayMs: number
}): string {
  const total = progress.queued
  const pct = total > 0 ? Math.min(100, Math.floor((progress.completed / total) * 100)) : null
  const parts: string[] = []
  if (total > 0) {
    parts.push(`${progress.completed.toLocaleString()}/${total.toLocaleString()} vectors${pct === null ? "" : ` (${pct}%)`}`)
  } else {
    parts.push("finishing vectors")
  }
  if (progress.rateLimited) {
    const retryIn = Math.max(1, Math.ceil(progress.retryInMs / 1000))
    const backoff = Math.max(1, Math.round(progress.retryDelayMs / 1000))
    parts.push(`provider rate-limited — retry ${Math.max(1, progress.retryAttempt)} in ${retryIn}s (backoff ${backoff}s)`)
  } else if (progress.active) {
    parts.push("in flight")
  }
  return `  ${parts.join(" · ")}`
}

// ── THE CLOSING SUMMARY ───────────────────────────────────────────────────────────────────────────
//
// What the end of a run used to be: a wall of bracketed log lines — `[INFO] worker pool complete`,
// `[WARN] dangling source edges cannot be enumerated`, `✅ Enriched 29 relationships` — with the
// numbers a user asked for scattered through it in whatever order the phases happened to print.
// The owner's complaint was not that the output was wrong; it was that it was unreadable as a
// REPORT. You could not look at the end of `bb index` and answer "what did it build, and where did
// the time go" without reconstructing it from eight lines in three different formats.
//
// This block is that answer, as one measured table. Every number comes from the run's own
// accounting (the DB it just wrote, and `stats.phases`), and anything not measured is OMITTED
// rather than zero-filled: `imports n/a` and `imports 0` are different claims, and a phase that
// did not run has no row rather than a `0ms` row.
//
// THE EMBEDDING LINE IS THE ONE THAT CHANGED MEANING. The 50-dimension local vector space
// (`local-word-vectors-v3`, 367 of 214,235 symbols = 0.17%) was REMOVED product-wide, so a
// "coverage %" here would describe a space that cannot be filled and imply dense semantic search
// where there is none. What replaces it is the three honest states the search path actually runs
// in, and the distinction is load-bearing: keyword-only with NO KEY is a fully supported mode, not
// a defect, and it must not read like one. A percentage is never printed on this line.

/** One stored embedding space, as `brain_semantic_embedding` groups it. */
export interface EmbeddingModels {
  model: string
  dimension: number
  count: number
}

export interface IndexSummaryInput {
  /** Total wall-clock of the whole command, including the embedding tail and the health re-check. */
  totalMs: number
  files: number
  symbols: number
  relationships: number
  /**
   * Import rows in the index, or undefined when the count could not be read. Undefined is NOT 0:
   * an unread count and an empty table must not render the same.
   */
  imports?: number
  /**
   * Per-language accounting from the index/run. The VALUE is the indexer's own object
   * (`{files, success, error, timeout, fallback}`), not a bare count — typing it as `number`
   * made the renderer read `.toLocaleString()` off an object, which is why the language row
   * printed `javascript n/a` for every language on a run that had just indexed them.
   */
  byLanguage?: Record<string, { files: number; success?: number; error?: number; timeout?: number; fallback?: number }>
  /** Recorded post-processing phases, in the order they ran. */
  phases?: PhaseTiming[]
  /** Parse-phase timings, same shape as the run reported. */
  parsePhases?: { discoveryMs?: number; parseMs?: number; deriveMs?: number }
  /**
   * How much of `totalMs` was spent AFTER the parse/derive half — the embedding drain and the
   * post-drain health re-check. This is the tail that used to be silent; it is reported as its own
   * number rather than folded into `derive`.
   */
  tailMs?: number
  /** Stored embedding spaces, most populated first. Empty = the table holds nothing. */
  embedModels?: EmbeddingModels[]
  /**
   * The provider-chain verdict, from `embeddingChainVerdict()` — e.g.
   * "keyword-only (no key) — fully supported; run bb setup to add one".
   * Passed in rather than computed here so this module stays a pure formatter.
   */
  embedVerdict?: string
  /** Configured model label, when a provider is configured. */
  configuredEmbedModel?: string | null
  /** True when the index holds vectors from more than one model. */
  embedMixed?: boolean
  /** The run's own bucket accounting, for the one-line breakdown. */
  breakdown?: { newlyParsed: number; unchanged: number; skipped: number; symbolLoss: number; errors: number; timeouts: number; cancelled?: number }
  /** True when at least one derived phase failed. */
  derivedFailed?: boolean
  /**
   * WHICH derived pass this run performed: `full`, `bounded`, `deferred`,
   * `skipped-unchanged` or `partial`.
   *
   * This row existed before the summary block was introduced and was DROPPED when the
   * derived/consistency reporting moved here — the comment left behind in `index.ts`
   * claims "`derived: <pass>` is still printed by the renderer's honesty lines", and it
   * was not. Measured: `bb index --changed` printed no `derived:` line at all, while
   * FOUR gates assert it (verify-a5-flag-semantics.ts:187, m40/lifecycle-corpus.ts:139,
   * and verify-docs-indexing.ts:727/750/768). A documented contract with no producer is
   * the same defect class as a gate that cannot fail.
   *
   * It matters beyond the gates: "did anything actually get re-derived?" is the question
   * a user has after an incremental run, and the difference between `bounded` and
   * `deferred` is whether their graph is current or needs `bb index --post`.
   */
  derivedPass?: string
  /**
   * The run's own accounting, for the `run:` line: worker count, language count, the
   * per-phase timings and the wall time.
   *
   * RV-A/B finding: this line was DROPPED in the same refactor that dropped
   * `derived: <pass>` (commit da05d4050), and `script/verify-package-install.ts`
   * asserts it reaches the summary (`output.includes("run:") && ...("workers")`).
   * Every value comes from the run's own accounting; a missing field is OMITTED,
   * never zero-filled.
   */
  runLine?: string
  /** Broken internal relationships, or undefined when not measured. */
  unresolvedRelationships?: number
}

/** `count` with thousands separators, or the honest word when it was not measured. */
function num(n: number | undefined, unmeasured = "n/a"): string {
  if (n === undefined || n === null || !Number.isFinite(n)) return unmeasured
  return n.toLocaleString()
}

/** One aligned `key  value` row of the summary block. */
function summaryRow(key: string, value: string, color: boolean): string {
  return `  ${dim(key.padEnd(13), color)} ${value}`
}

/**
 * The end-of-run detail block: what was built, what the search path will actually do, and where
 * the time went — including the derived phases the progress bar used to hide.
 *
 * Returns "" for a cancelled run: a cancelled index is not a finished one, so it must not receive
 * completion messaging (the caller prints its own "cancelled ... resume" line).
 *
 * Every row is OPTIONAL and omitted rather than zero-filled when its input is absent — see
 * `IndexSummaryInput`. Callers print their own headline (`✓ indexed …` / `✓ nothing to index …`)
 * above this block so the machine-readable one-liner survives byte-for-byte.
 */
export function renderIndexSummary(input: IndexSummaryInput, color = colorEnabled()): string {
  const lines: string[] = []
  // Continuation indent: the width of the `  <key>` column plus its separator, so a wrapped row
  // lines up under the values it continues rather than under the key.
  const cont = " ".repeat(2 + 13 + 1)
  const row = (key: string, value: string): string => `  ${dim(key.padEnd(13), color)} ${value}`

  // ── WHAT WAS BUILT ──
  const built: string[] = []
  built.push(`${num(input.files)} files`)
  built.push(`${num(input.symbols)} symbols`)
  built.push(`${num(input.relationships)} relationships`)
  built.push(`${num(input.imports)} imports`)
  lines.push(row("built", built.join(" · ")))

  // Language census: the COUNT is the headline. The spread follows only when it is short enough
  // to read in one line — a 50-language monorepo's full list is noise, not a report, so it is
  // capped and the remainder is declared rather than dropped silently.
  if (input.byLanguage) {
    const entries = Object.entries(input.byLanguage)
    if (entries.length > 0) {
      // Sort by FILE count (the accumulator's own `files`), not by the object — `b[1]` on an
      // object is `undefined`, so `b[1] - a[1]` is NaN and the order was the insertion order.
      const sorted = [...entries].sort((a, b) => (b[1].files ?? 0) - (a[1].files ?? 0))
      const shown = sorted.slice(0, 6).map(([lang, acc]) => `${lang} ${num(acc.files)}`).join(", ")
      const more = sorted.length > 6 ? `, +${sorted.length - 6} more` : ""
      lines.push(row("languages", `${sorted.length} — ${shown}${more}`))
    }
  }

  // ── WHAT SEARCH WILL ACTUALLY DO ──
  //
  // NO PERCENTAGE. See the block comment above: the 50-dim local space was removed, so a share of
  // "symbols with vectors" would grade a space the product cannot fill and imply dense semantic
  // search where there is none. The verdict names the mode — and for the no-key case says plainly
  // that it is supported. The vectors row reports what the table HOLDS, which is the fact a reader
  // needs to know whether a rerun can change anything.
  if (input.embedVerdict) {
    const keywordOnly = /^keyword-only/.test(input.embedVerdict)
    lines.push(row("semantic", keywordOnly ? yellow(input.embedVerdict, color) : green(input.embedVerdict, color)))
  }
  const models = input.embedModels ?? []
  if (models.length > 1 || (models.length >= 1 && input.embedMixed)) {
    // A MIXED-MODEL index is never presented as one working space: bb_ask compares the query in
    // ONE space, so the other models' vectors are stored but unreachable by search. Named with
    // their counts so the reader sees which one is actually searched.
    const parts = models.map((m) => `${m.model} (${m.dimension}d): ${num(m.count)}`).join(" · ")
    lines.push(row("vectors", `${yellow("MIXED —", color)} ${parts}`))
    lines.push(`${cont}${dim("bb_ask searches one space only; rerun `bb index` to convert the rest", color)}`)
  } else if (models.length === 1) {
    const m = models[0]
    lines.push(row("vectors", `${num(m.count)} · ${m.model} (${m.dimension}d)`))
  } else {
    // The table exists but holds nothing. STATED, not implied by an absent row: "no vectors" is a
    // different fact from "we did not look", and the two must not render the same.
    lines.push(row("vectors", dim("none stored — search answers lexically", color)))
  }

  // ── WHERE THE TIME WENT ──
  //
  // The point of this block, and the defect it closes. `parse` is the file loop; the post-processing
  // phases are listed one per row BELOW; and the tail (embedding drain + post-drain health) is its
  // own number — it is the part that used to print nothing at all while the bar already said
  // `eta=0s`.
  const pt = input.parsePhases ?? {}
  const timeBits: string[] = []
  if (pt.discoveryMs != null) timeBits.push(`discovery ${formatPhaseMs(pt.discoveryMs)}`)
  if (pt.parseMs != null) timeBits.push(`parse ${formatPhaseMs(pt.parseMs)}`)
  if (pt.deriveMs != null) timeBits.push(`derive ${formatPhaseMs(pt.deriveMs)}`)
  if (input.tailMs != null && input.tailMs > 0) timeBits.push(`embeddings + checks ${formatPhaseMs(input.tailMs)}`)
  timeBits.push(`total ${formatDuration(input.totalMs)}`)
  lines.push(row("time", timeBits.join(" · ")))

  // Per-phase rows, in the order the indexer ran them. A failed phase is painted red and named —
  // the condition this report exists to make visible is a derived phase that failed while every
  // count above still read clean.
  const phases = input.phases ?? []
  if (phases.length > 0) {
    // THE RECORDED KEY IS NOT THE LABEL. `stats.phases[].name` is the indexer's internal spelling
    // (`crossLanguage`, `contentFts`, `vectorBlobs`); PHASE_NAMES maps it to the same label the
    // spinner announced. This module exports PHASE_NAMES for exactly this table, and the table used
    // to print `p.name` raw — so the closing report named phases in a vocabulary the run never
    // showed the user, and `crossLanguage` read as an internal token rather than
    // "cross-language evidence". A key POST_PHASES does not mention has no label; it falls back to
    // the recorded spelling rather than being dropped, so an unlabelled phase stays VISIBLE.
    const labelOf = (key: string): string => PHASE_NAMES[key] ?? key
    const width = phases.reduce((max, p) => Math.max(max, labelOf(p.name).length), 0)
    for (const [i, p] of phases.entries()) {
      const mark = p.outcome === "ok" ? green("✓", color) : p.outcome === "failed" ? red("✗", color) : dim("-", color)
      const name = labelOf(p.name).padEnd(width)
      const ms = p.outcome === "skipped" ? dim("skipped", color) : formatPhaseMs(p.ms)
      const pair = `${mark} ${p.outcome === "failed" ? red(name, color) : name}  ${ms}`
      lines.push(i === 0 ? row("phases", pair) : `${cont}${pair}`)
    }
  }

  // ── THE RUN'S OWN ACCOUNTING ──
  // The breakdown is the line every gate in this repo matches on
  // (`breakdown: N newly parsed | N unchanged | ...`), so it is printed with its exact wording.
  // It is rendered HERE — after the phases — because it is a statement about the run, not a
  // progress update; it used to print after the summary with nothing marking it as the same report.
  if (input.breakdown) {
    const b = input.breakdown
    lines.push("")
    lines.push(
      `  ${dim("breakdown:", color)} ${b.newlyParsed} newly parsed | ${b.unchanged} unchanged | ${b.skipped} skipped | ${b.symbolLoss} symbol-loss (parsed 0 symbols) | ${b.errors} errors | ${b.timeouts} timeouts${b.cancelled ? ` | ${b.cancelled} cancelled` : ""}`,
    )
  }

  // ── THE HONESTY LINES ──
  // A run whose derived half failed, or whose relationships did not all attach, is never called
  // clean by the summary. The exit code is the caller's job; the report must not contradict it.
  if (input.derivedFailed) {
    lines.push("")
    lines.push(`  ${red("⚠ at least one derived phase FAILED — the derived data is incomplete. Run: bb index --post", color)}`)
  }
  // ── ONE RUN LINE: workers · languages · phase timings · wall time ──
  if (input.runLine) lines.push(`  ${dim("run:", color)} ${input.runLine}`)

  // ── WHICH DERIVED PASS RAN ──
  // Placed with the other honesty lines, and always emitted when the pass is known: a run
  // that did no derived pass (`skipped-unchanged`, `deferred`) must SAY so rather than stay
  // silent, because silence reads as "current".
  if (input.derivedPass) {
    const note: Record<string, string> = {
      full: "derived data fully re-processed",
      bounded: "derived data re-processed for touched files (bounded pass)",
      deferred: "derived data deferred — run: bb index --post",
      "skipped-unchanged": "no files parsed, so no derived pass ran",
      partial: "at least one derived phase FAILED, so the derived data is incomplete",
    }
    const pass = input.derivedPass
    // NOT `row()`: this is a CONTRACT LINE, not a summary-table row.
    //
    // `row()` pads the key to 13 columns, so `"derived:"` (8 chars) came out with
    // FIVE trailing spaces — `derived:      bounded`. Every documented spelling and
    // every gate that pins this line expects ONE space, because the pre-refactor code
    // was a bare `console.log(`  derived: ${derived} (...)`)`. Padding is cosmetic for
    // the table rows and load-bearing here, so the row is emitted verbatim.
    //
    // Measured: with `row()` the line was
    //   "  derived:      bounded (derived data re-processed for touched files (bounded pass))"
    // and ALL FOUR gates stayed red (`/derived: bounded/` false,
    // `/derived: bounded \(/` false, and docs' quoted `derived: deferred (...)` unreachable).
    lines.push(`  derived: ${pass} (${note[pass] ?? pass})`)
  }
  if (input.unresolvedRelationships !== undefined && input.unresolvedRelationships > 0) {
    lines.push(
      `  ${yellow(`⚠ ${num(input.unresolvedRelationships)} internal relationship(s) are attached to neither a symbol nor an external reference — they are counted but read as edges by no traversal. Run: bb index --post`, color)}`,
    )
  }

  return lines.join("\n")
}

/**
 * The empty-project report: ONE line, no bar, no breakdown of nothing.
 *
 * An empty directory used to fall through the ordinary completion path and print
 * "✓ nothing to index — already up to date (0 unchanged, 0 skipped)". "Already up to date" is a
 * claim about a previous index; an empty directory has no previous index and no files, so the
 * honest statement is that there was nothing to index and why. No progress bar is drawn at 0/0:
 * that is motion asserting work when there is none.
 */
export function renderNothingToIndex(dir: string, elapsedMs: number, color = colorEnabled()): string {
  return (
    `\n  ${bold("nothing to index", color)} — no indexable files found in ${cyan(dir, color)}\n` +
    `  ${dim(`checked in ${formatDuration(elapsedMs)}; nothing was written, so any existing index is unchanged`, color)}\n`
  )
}
