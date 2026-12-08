/**
 * watchdog-policy.ts — when is an expired per-file watchdog a WORKER failure, and
 * when is it the PARENT's fault?
 *
 * MEASURED on this repository (2026-10-08, full index, `--force`): 99 workers
 * were killed in a single run, and they died in bursts of exactly SEVEN — the
 * whole pool — at the same timestamp, every 3-5 minutes:
 *
 *     7 killed at 21:13:29      7 at 21:24:47      7 at 21:37:30
 *     7 killed at 21:17:53      7 at 21:32:10      (99 total)
 *
 * The workers never touch SQLite: they parse and `process.send` their results,
 * and the PARENT stores them synchronously through better-sqlite3. Parsing those
 * same files in-process took 82-520 ms, and the machine was idle all along
 * (load average 4.1 on 8 cores), so no worker was slow. What happened is that a
 * `flushDbBatch` blocked the parent's event loop for longer than
 * `fileTimeoutMs`: the per-file timers of every in-flight batch expired DURING
 * that block, and the moment the loop came back, all seven expired callbacks ran
 * and killed seven healthy workers.
 *
 * The cost is not the 45 s wait — it is the work. Each killed worker's batch is
 * retried, and its replacement re-pays Node + WASM grammar startup. A full index
 * that should take ~30 minutes at the measured healthy rate (0.165 s/file,
 * profile-stages n200) took 151.
 *
 * So an expired timer is only evidence about a worker if the PARENT was able to
 * observe it. This module is that rule, kept pure so it can be exercised without
 * a pool, a child process or a database: `script/perf/verify-watchdog-policy.ts`.
 */

/** How often the parent samples its own event-loop lateness. */
export const WATCHDOG_TICK_MS = 250

/** A lateness below this is scheduling noise, not a block. */
export const WATCHDOG_MIN_STALL_MS = 1000

/**
 * How many times one batch may be deferred before the worker is killed anyway.
 * A genuinely hung worker still has to die: without a cap, a stall that repeats
 * forever would mask it.
 */
export const WATCHDOG_MAX_DEFERRALS = 3

/**
 * The share of the timeout window the parent must have spent blocked before a
 * worker is excused. Half is deliberately conservative: below it, the worker had
 * at least half its budget with a responsive parent and did not use it.
 */
export const WATCHDOG_STALL_FRACTION = 0.5

/**
 * HOST OVERSUBSCRIPTION — the second reason an expired timer is not evidence about a worker.
 *
 * The fraction rule above excuses a worker when the PARENT was blocked. It cannot excuse a worker
 * that was starved by OTHER PROCESSES: the parent is perfectly responsive, so `lastStallMs` is ~0,
 * and the worker is killed for being slow while every core is running someone else's work.
 *
 * MEASURED on this 8-core box with two `bb index` runs in flight: each defaults to
 * `min(cpus-1, 12) = 7` worker processes, so 14 workers competed for 8 cores and load average
 * reached 19.5. The casualties are visible in the run logs — react-clean 18 kills, u-kotlin 15,
 * u-swift 12 — and each kill costs a FILE, because a killed worker's batch is not retried:
 * u-kotlin and u-swift both ended `missingAfterRecovery: 1` and were recorded `partial`.
 *
 * The store lock does not prevent this: it is PER PROJECT (`<projectId>/.index.lock`), so two
 * different corpora take two different locks and proceed concurrently by design.
 *
 * An expired timer under load is therefore NOT evidence that this worker is hung. The same cap
 * applies (`WATCHDOG_MAX_DEFERRALS`) so a genuinely hung worker still dies.
 */
export const WATCHDOG_LOADED_HOST_FACTOR = 1.5

export interface WatchdogClock {
  /** Epoch ms at which the watchdog fired. */
  now: number
  /** Duration of the most recent observed block of the parent's event loop. */
  lastStallMs: number
  /** Epoch ms at which that block ended. */
  lastStallEndedAt: number
  /** The configured per-file timeout. */
  timeoutMs: number
  /** Deferrals already granted to THIS batch. */
  deferrals: number
  /**
   * 1-minute load average, or `null` where the platform has none.
   *
   * Optional so every existing caller keeps compiling and the pure unit tests stay pure; a missing
   * value means "assume no load information", which preserves the pre-existing behaviour exactly.
   */
  loadAverage1m?: number | null
  /** Logical CPU count, used together with `loadAverage1m` to detect oversubscription. */
  cpuCount?: number
}

export type WatchdogDecision =
  | { action: "kill"; reason: "deferral-cap" | "stall-too-short" | "no-recent-stall" }
  | { action: "defer"; reason: "parent-event-loop-blocked" | "host-oversubscribed" }

/**
 * Decide what an expired watchdog means. Pure: no clock, no timers, no state.
 */
export function decideWatchdog(clock: WatchdogClock): WatchdogDecision {
  if (clock.deferrals >= WATCHDOG_MAX_DEFERRALS) {
    return { action: "kill", reason: "deferral-cap" }
  }

  // A LOADED HOST EXCUSES THE WORKER THE SAME WAY A BLOCKED PARENT DOES, and it must be tested
  // BEFORE `stall-too-short` because that arm's evidence (`lastStallMs`) is precisely what a
  // starved-by-others worker does NOT produce.
  if (
    typeof clock.loadAverage1m === "number" &&
    clock.loadAverage1m > 0 &&
    (clock.cpuCount ?? 0) > 0 &&
    clock.loadAverage1m >= (clock.cpuCount as number) * WATCHDOG_LOADED_HOST_FACTOR
  ) {
    return { action: "defer", reason: "host-oversubscribed" }
  }

  const requiredMs = Math.max(WATCHDOG_MIN_STALL_MS, clock.timeoutMs * WATCHDOG_STALL_FRACTION)
  if (clock.lastStallMs < requiredMs) {
    return { action: "kill", reason: "stall-too-short" }
  }

  // A block that ended longer ago than a whole timeout window cannot explain
  // THIS expiry: the worker has had a full responsive window since and did not
  // report. That is a worker problem.
  if (clock.now - clock.lastStallEndedAt > clock.timeoutMs) {
    return { action: "kill", reason: "no-recent-stall" }
  }

  return { action: "defer", reason: "parent-event-loop-blocked" }
}
