// src/ast/auto-refresh.ts — M43.A1/A2 (#657/#658)
// Shared inline auto-refresh for read paths.
//
// WHY: before this module, a read tool that detected stale/missing indexed
// files (M35) could only SAY so — the FRESHNESS_REMEDIATION footer named the
// manual repair command but nothing ever DID it. A user who edits with their
// own editor (not bb_edit) got stale answers until someone ran
// `bb index --changed` by hand.
//
// This module closes that last mile INLINE and BOUNDED: when a read path finds
// stale files within budget, it repairs exactly those files with
// reindexFilesParallel (the M40.A3-proven mechanism: deletion writes +
// re-parse + bounded derived pass) BEFORE the handler answers, and the answer
// declares "auto-refreshed N files in Xms". When the repair is not within
// budget — too many files, too many bytes, disabled, or another indexer
// active under the P1 lock — it declines HONESTLY with the reason, and the
// read answers from existing data with the staleness envelope (never silently
// stale, never blocking on another indexer).
//
// Budget: counts only files the read actually touched (the rows it resolved),
// so cost scales with the answer, never the project. Env-tunable:
//   BB_NO_AUTO_REFRESH=1          opt out entirely (also per-call opt-out)
//   BB_AUTO_REFRESH_MAX_FILES=N   default 25 stale+missing files
//   BB_AUTO_REFRESH_MAX_BYTES=N   default 2 MiB of modified-file bytes
import { statSync } from "node:fs"
import type { CoreDatabase } from "../brain/database"
import { reindexFilesParallel } from "./parallel-indexer"
import { liveIndexLockHolder, IndexLockHeldError } from "./index-lock"

export interface AutoRefreshFile {
  /** Absolute path as stored in brain_file.path. */
  absolutePath: string
  /** stale (hash differs) => modified; missing (file gone) => deleted. */
  type: "modified" | "deleted"
}

export type AutoRefreshDecision =
  | { action: "refreshed"; files: number; deleted: number; errors: number; tookMs: number; derivedPass?: string }
  | { action: "clean" }
  | {
      action: "declined"
      reason: "disabled" | "no-index" | "budget-files" | "budget-bytes" | "budget-time" | "indexer-active" | "error"
      detail: string
    }

/** Documented defaults — the honest small bounds for an inline repair. */
export const AUTO_REFRESH_DEFAULTS = { maxFiles: 25, maxBytes: 2 * 1024 * 1024, maxMs: 15_000 }

/**
 * M43.A3 (#659) whitelist: every environment variable this module reads.
 * The A3 gate parses the module's actual process.env reads and asserts they
 * equal this allowlist — a new env knob cannot land without being declared
 * (and documented) here.
 */
export const AUTO_REFRESH_ENV_ALLOWLIST = ["BB_NO_AUTO_REFRESH", "BB_AUTO_REFRESH_MAX_FILES", "BB_AUTO_REFRESH_MAX_BYTES", "BB_AUTO_REFRESH_MAX_MS"] as const

export function autoRefreshEnabled(perCallOptOut: boolean | undefined): boolean {
  if (perCallOptOut === true) return false
  if (process.env.BB_NO_AUTO_REFRESH === "1") return false
  return true
}

export function autoRefreshBudget(): { maxFiles: number; maxBytes: number; maxMs: number } {
  const n = Number(process.env.BB_AUTO_REFRESH_MAX_FILES)
  const b = Number(process.env.BB_AUTO_REFRESH_MAX_BYTES)
  const t = Number(process.env.BB_AUTO_REFRESH_MAX_MS)
  return {
    maxFiles: Number.isInteger(n) && n >= 1 ? n : AUTO_REFRESH_DEFAULTS.maxFiles,
    maxBytes: Number.isFinite(b) && b >= 1 ? b : AUTO_REFRESH_DEFAULTS.maxBytes,
    maxMs: Number.isFinite(t) && t >= 1 ? t : AUTO_REFRESH_DEFAULTS.maxMs,
  }
}

/**
 * Build the auto-refresh file set from the rows a read path just resolved.
 * `rows` and `statuses` are the same pair passed to/returned from
 * resolveRowsFreshnessDetailed. Only confidently-mappable files are included:
 *  - fileId keys -> resolved to brain_file.path (one chunked query).
 *  - filePath keys are used AS-IS when absolute (the resolver keyed them by
 *    brain_file.path, which is absolute). A relative/unknown key that the
 *    resolver could not map contributes to the staleness envelope but is not
 *    auto-refreshable — it stays honestly flagged in the answer.
 * Cost is O(unique stale rows), never O(project).
 */
export function collectStaleFiles(
  raw: CoreDatabase,
  rows: Array<{ fileId?: string | null; filePath?: string | null }>,
  statuses: Map<string, string>,
): AutoRefreshFile[] {
  const staleIds = [...new Set(rows.filter((r) => r.fileId && statuses.get(r.fileId) !== "fresh").map((r) => r.fileId as string))]
  const pathById = new Map<string, string>()
  for (let i = 0; i < staleIds.length; i += 500) {
    const slice = staleIds.slice(i, i + 500)
    for (const r of raw
      .prepare(`SELECT id, path FROM brain_file WHERE id IN (${slice.map(() => "?").join(",")})`)
      .all(...slice) as Array<{ id: string; path: string }>) {
      pathById.set(r.id, r.path)
    }
  }
  const out: AutoRefreshFile[] = []
  const seen = new Set<string>()
  for (const r of rows) {
    const key = r.fileId ?? r.filePath ?? ""
    const status = statuses.get(key)
    if (!key || !status || status === "fresh") continue
    let abs: string | undefined
    if (r.fileId) abs = pathById.get(r.fileId)
    else if (r.filePath && r.filePath.startsWith("/")) abs = r.filePath
    if (!abs || seen.has(abs)) continue
    seen.add(abs)
    out.push({ absolutePath: abs, type: status === "missing" ? "deleted" : "modified" })
  }
  return out
}

/**
 * Decide and, when within budget, perform the inline repair.
 * NEVER blocks: if another indexer holds the P1 lock (live lockfile holder),
 * declines "indexer-active" immediately; reindexFilesParallel's own acquire
 * refuses instantly (waitMs 0), so a lock that appears between probe and
 * acquire also declines instead of waiting.
 */
export async function maybeAutoRefresh(
  projectId: string,
  projectPath: string,
  files: AutoRefreshFile[],
  opts: { perCallOptOut?: boolean } = {},
): Promise<AutoRefreshDecision> {
  const modified = files.filter((f) => f.type === "modified")
  const deleted = files.filter((f) => f.type === "deleted")
  if (modified.length + deleted.length === 0) return { action: "clean" }
  if (!autoRefreshEnabled(opts.perCallOptOut)) {
    return { action: "declined", reason: "disabled", detail: "auto-refresh disabled (BB_NO_AUTO_REFRESH or refresh=false)" }
  }
  const { maxFiles, maxBytes, maxMs } = autoRefreshBudget()
  const total = modified.length + deleted.length
  if (total > maxFiles) {
    return {
      action: "declined",
      reason: "budget-files",
      detail: `auto-refresh declined: ${total} stale/missing files exceeds the ${maxFiles}-file budget (BB_AUTO_REFRESH_MAX_FILES)`,
    }
  }
  // Byte budget over the files that still exist on disk (deleted files count
  // toward the file budget; their bytes are gone). Never more stats than the
  // file budget allows.
  let bytes = 0
  for (const f of modified) {
    try {
      bytes += statSync(f.absolutePath).size
    } catch {
      /* vanished between resolution and decision — the reindex treats a gone
         file as a delete; its bytes are zero, not a budget charge */
    }
  }
  if (bytes > maxBytes) {
    return {
      action: "declined",
      reason: "budget-bytes",
      detail: `auto-refresh declined: ${bytes} bytes of modified files exceeds the ${maxBytes}-byte budget (BB_AUTO_REFRESH_MAX_BYTES)`,
    }
  }
  // P1 non-blocking: another LIVE indexer -> honest decline, answer stays
  // declared-stale. (A same-process indexer holds the lockfile too.)
  const holder = liveIndexLockHolder(projectId)
  if (holder) {
    return {
      action: "declined",
      reason: "indexer-active",
      detail: `auto-refresh declined: another index run is active (pid ${holder.pid}, kind=${holder.kind}); answering from existing data with the staleness envelope`,
    }
  }
  const t0 = performance.now()
  //
  // ── W13: THE WALL-CLOCK BUDGET ──────────────────────────────────────────────
  //
  // This function bounded the repair by FILE COUNT and BYTES and by nothing else.
  // Measured: `bb tool bb_search --args '{"mode":"symbols","query":"resolveRelationships","limit":2}'`
  // took **336,031 ms (5.6 minutes)** — its own footer read `auto-refreshed 1 file
  // in 336031ms (derived pass: bounded)` — because ONE stale file
  // (`src/ast/parallel-indexer.ts`, being edited by another agent) was inside both
  // budgets while the bounded derived replay it triggered was not bounded in time at
  // all. During that window `bb_impact` and `bb_analyze` answered in ~1.8 s from the
  // same store: a lexical symbol lookup blocked for five minutes on a repair it did
  // not need.
  //
  // A count budget cannot express this. A repair of one enormous file is 1 file and
  // a few hundred KiB and arbitrarily slow, so the only bound that matches the
  // failure is elapsed time. The repair is now RACED against the clock: when the
  // deadline passes the read answers immediately from the existing index, and the
  // decision DECLARES that the answer may be stale and that the repair continues in
  // the background. That is the same envelope the other declines use — the reader
  // learns the staleness instead of waiting for it.
  //
  // Deliberately NOT an abort: the reindex writes rows, so killing it mid-write is
  // how a store ends up half-repaired. Letting it finish costs background CPU once;
  // aborting costs index integrity. The read path's obligation is to not block, and
  // that is what the race buys.
  const repair = reindexFilesParallel(projectId as any, projectPath, files.map((f) => ({ path: f.absolutePath, type: f.type })))
  const deadline = new Promise<"timeout">((resolve) => {
    const t = setTimeout(() => resolve("timeout"), maxMs)
    // Do not hold the process open for a timer whose only job is to stop waiting.
    ;(t as any).unref?.()
  })
  try {
    const settled = await Promise.race([repair.then((r) => ({ kind: "done" as const, r })), deadline])
    if (settled === "timeout") {
      // The repair keeps running; attach a handler so a later rejection is not an
      // unhandled rejection that crashes the host process.
      repair.catch(() => {})
      return {
        action: "declined",
        reason: "budget-time",
        detail:
          `auto-refresh declined: the repair exceeded the ${maxMs}ms time budget (BB_AUTO_REFRESH_MAX_MS) and is ` +
          `still running in the background; answering from existing data with the staleness envelope, so a ` +
          `file the index reports stale may already be current, and a file it reports fresh may already be stale`,
      }
    }
    const r = settled.r
    return {
      action: "refreshed",
      files: r.indexed,
      deleted: r.deleted,
      errors: r.errors,
      tookMs: Math.round(performance.now() - t0),
      derivedPass: r.derived?.pass,
    }
  } catch (e: any) {
    if (e instanceof IndexLockHeldError) {
      return {
        action: "declined",
        reason: "indexer-active",
        detail: `auto-refresh declined: another index run is active (pid ${e.holder.pid}); answering from existing data with the staleness envelope`,
      }
    }
    // Any other failure: decline honestly rather than mask it as refreshed.
    return {
      action: "declined",
      reason: "error",
      detail: `auto-refresh failed: ${String(e?.message ?? e).slice(0, 200)}; answering from existing data with the staleness envelope`,
    }
  }
}

/** Render the decision for an answer envelope / text footer. */
export function autoRefreshLine(decision: AutoRefreshDecision): string {
  if (decision.action === "refreshed") {
    return `auto-refreshed ${decision.files} file${decision.files === 1 ? "" : "s"}${decision.deleted ? `, removed ${decision.deleted} deleted` : ""} in ${decision.tookMs}ms${decision.derivedPass ? ` (derived pass: ${decision.derivedPass})` : ""}`
  }
  if (decision.action === "declined") return decision.detail
  return ""
}
