// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the isolated regex scan for bb_search's user-pattern
//   option: a worker body, the inline fallback that runs the SAME matching loop,
//   and a deadline that starts when the worker says it is READY to match.
// WHICH TOOL IT SERVES — bb_search (read; `regex:true`, the documented regex
//   exception — a caller-supplied pattern is data, matched against indexed
//   symbol names only).
// WHY IT IS SHAPED THIS WAY — a single `test()` call on one name can take longer
//   than any cooperative check would catch, so the match runs in a worker the
//   parent can terminate. The clock starts on the worker's own `ready` message,
//   NOT on the thread's `online` event: `online` fires before the worker's
//   module graph (the emitted chunk plus every chunk it imports) has finished
//   evaluating, so on a loaded machine module evaluation was charged to the
//   pattern and a trivial scan reported "time-budget" with an empty match set
//   (SRCH-001). Startup is engine cost, not pattern cost, so the budget starts
//   after the module that owns the matching loop has been evaluated. If
//   isolation is unavailable the answer runs inline and says so
//   (`inline: true`), and a worker that never becomes ready is treated as an
//   isolation failure, not a timeout.
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_search/work/regex-edge-tests.ts,
//   docs/BB_SEARCH.md; gates: script/verify-search-modes.ts.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/intelligence/search/regex-search.ts,
//   validation/tools/regex-allowlist.json, docs/BB_SEARCH.md.
// CONTRACTS IT MUST NOT BREAK — one matching implementation (worker body and
//   inline fallback are the same function), a hard kill on the matching budget,
//   and a truthful `timedOut` / `inline` outcome.
// ─────────────────────────────────────────────────────────────────────────────

// A regex scan that cannot be made to hang.
//
// `RegExp.prototype.test` has no timeout, and a nested-quantifier pattern on a
// short identifier is unbounded in practice. Measured on this machine, in a
// fresh process, one call on ONE name:
//
//   (a+)+b  vs  "a"*30                      > 15,000ms  (killed)
//   (a+)+b  vs  "pre_handleRequestInner"       2,076ms
//   (a+)+b  vs  "handleRequestExact"             235ms
//
// So a deadline checked between rows is NOT protection: a single row can exceed
// any budget, and the MCP server is one stdio thread that also owns the
// database handle. An agent calling `{ regex: true, query: "(a+)+b" }` freezes
// the process — not just the call, the whole server.
//
// The only correct fix is isolation with a hard kill. The MATCHING runs in a
// worker thread that the parent terminates on a deadline, and the DATABASE READ
// stays on the caller's connection because it is bounded and measured (~1s for
// 20k rows).
//
// The database read stays on the caller's connection deliberately: a separate
// connection is not required for WAL visibility (a readonly handle and a
// read-write one read the same rows), and keeping it on the caller's handle keeps
// the candidate read inside the same transaction discipline as the rest of the
// answer. Isolation is needed for the MATCHING, which is the only unbounded part.

import { Worker, parentPort, workerData } from "node:worker_threads"

/** What the parent needs to answer after a scan. */
export type ScanOutcome = {
  /** Indices into the names array the pattern matched, in scan order. */
  matchedIndexes: number[]
  /** Rows the scan actually looked at. */
  scanned: number
  /** True when the deadline fired and the worker was killed. */
  timedOut: boolean
  /** True when no worker could be started and the scan ran inline. */
  inline: boolean
}

export type ScanRequest = {
  pattern: string
  caseSensitive: boolean
  /** Candidate names, index-aligned with whatever the caller holds. */
  names: string[]
}

export type ScanResponse = { ok: true; matchedIndexes: number[]; scanned: number } | { ok: false; error: string }

/**
 * The worker's readiness signal.
 *
 * This module's top-level code — after its imports have been evaluated — posts
 * `ready` and only THEN starts matching. The parent arms the matching budget on
 * this message, so module evaluation (which the `online` event does NOT wait
 * for) can never be charged to the caller's pattern. See SRCH-001.
 */
export type ScanReady = { __regexScanReady: true }

/**
 * The matching loop, and nothing else.
 *
 * Split out so the same function is both the worker's body and the inline
 * fallback: there is ONE implementation of the unbounded operation, not two
 * that can diverge.
 */
export function matchNames(request: ScanRequest): number[] {
  const expression = new RegExp(request.pattern, request.caseSensitive ? "" : "i")
  const matched: number[] = []
  const names = request.names
  for (let i = 0; i < names.length; i++) {
    if (expression.test(names[i]!)) matched.push(i)
  }
  return matched
}

if (parentPort && workerData && (workerData as { __regexScanWorker?: boolean }).__regexScanWorker) {
  const request = (workerData as { request: ScanRequest }).request
  // Announce readiness BEFORE the first `test()` call. Every static import of
  // this module has been evaluated by now (ES module evaluation order), so this
  // is the first moment at which "the scan is running" is a true statement.
  parentPort.postMessage({ __regexScanReady: true } satisfies ScanReady)
  try {
    const matchedIndexes = matchNames(request)
    parentPort.postMessage({ ok: true, matchedIndexes, scanned: request.names.length } satisfies ScanResponse)
  } catch (error: any) {
    parentPort.postMessage({ ok: false, error: error?.message ?? String(error) } satisfies ScanResponse)
  }
}

/**
 * Match with a hard wall-clock limit.
 *
 * `timeoutMs` bounds the WHOLE match, including the pathological single call,
 * because the worker is terminated rather than asked politely. On a timeout the
 * outcome is empty and DECLARED-bounded — never a partial answer presented as
 * complete.
 */
export function scanWithDeadline(request: ScanRequest, timeoutMs: number): Promise<ScanOutcome> {
  return new Promise<ScanOutcome>((resolve) => {
    let settled = false
    let worker: Worker | null = null
    let budgetTimer: ReturnType<typeof setTimeout> | null = null
    const timers: Array<ReturnType<typeof setTimeout>> = []
    const finish = (outcome: ScanOutcome) => {
      if (settled) return
      settled = true
      for (const timer of timers) clearTimeout(timer)
      try {
        worker?.terminate()
      } catch {}
      resolve(outcome)
    }
    /**
     * The worker did not produce a scan result: run the ONE matching loop here.
     *
     * `matchNames` is the same function the worker body calls, so this is not a
     * second implementation. It runs only when the worker could not be created,
     * failed to start, or exited without a message — i.e. when isolation is
     * unavailable, which the outcome declares (`inline: true`).
     */
    const runInline = () => {
      if (settled) return
      try {
        const matchedIndexes = matchNames(request)
        finish({ matchedIndexes, scanned: request.names.length, timedOut: false, inline: true })
      } catch {
        finish({ matchedIndexes: [], scanned: 0, timedOut: false, inline: true })
      }
    }
    try {
      worker = new Worker(new URL(import.meta.url), {
        workerData: { __regexScanWorker: true, request },
        // A catastrophic regex can exhaust the stack, and an uncaught exception
        // in a worker must not take the server with it.
        stdout: true,
        stderr: true,
      })
    } catch {
      // No worker available (restricted environment). The inline path is the one
      // that can hang, so the caller is told the answer was NOT isolated.
      runInline()
      return
    }
    /**
     * Start the matching budget when the worker REPORTS READY, not when its
     * thread comes online.
     *
     * The timer used to be armed on `online`. `online` fires when the thread has
     * been created and can receive messages — it does NOT wait for the module
     * graph to finish evaluating, and this worker only begins matching after all
     * of its static imports have evaluated (the emitted chunk plus every chunk it
     * imports). On a loaded machine that evaluation cost was charged to the
     * PATTERN, so a trivial `^handle.*` scan over a handful of names reported
     * "scan was cut short (time-budget)" and answered "no results" on most runs
     * (SRCH-001). Startup is engine cost, not pattern cost, so the clock starts
     * at the worker's own `ready` message — posted by the module that owns the
     * matching loop, immediately before the first `test()` call.
     */
    const startBudget = () => {
      if (settled || budgetTimer !== null) return
      budgetTimer = setTimeout(
        () => finish({ matchedIndexes: [], scanned: 0, timedOut: true, inline: false }),
        timeoutMs,
      )
      timers.push(budgetTimer)
    }
    worker.on("message", (message: ScanResponse | ScanReady) => {
      if ((message as ScanReady)?.__regexScanReady === true) {
        // The readiness handshake. Arming here is what makes the budget a
        // statement about the pattern rather than about worker start-up.
        startBudget()
        return
      }
      const response = message as ScanResponse
      if (response?.ok) finish({ matchedIndexes: response.matchedIndexes, scanned: response.scanned, timedOut: false, inline: false })
      else runInline()
    })
    worker.on("error", () => runInline())
    worker.on("exit", () => {
      if (!settled) runInline()
    })
    // A worker that never reports ready cannot be running the pattern: it is not
    // a time-budget hit, it is an isolation failure. Bound start-up separately so
    // the answer says which one happened instead of blaming the pattern. The
    // grace is generous relative to the matching budget on purpose: a thread
    // whose first act is evaluating a large chunk on a loaded machine is exactly
    // the case this separation exists for, and a false "time-budget" is the
    // defect, not a slow answer.
    timers.push(
      setTimeout(() => {
        if (!settled && budgetTimer === null) runInline()
      }, Math.max(30_000, timeoutMs * 10)),
    )
  })
}
