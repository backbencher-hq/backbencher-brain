// Universal bb CLI on brain-core. Works under Bun and Node.
//   bb index <dir> [--force]
//   bb search <query> [--dir DIR] [--limit N] [--language LANG]
//   bb health [--dir DIR]
//   bb mcp [--dir DIR]
//   bb version
import { Command } from "commander"
import { createHash } from "crypto"
import { fileURLToPath } from "url"
import { existsSync, mkdirSync, realpathSync, renameSync, statSync } from "fs"
import path from "path"
import type { EmbeddingDrainProgress } from "../ast/parallel-indexer"
import { exitWhenDone } from "./exit-guard"
import { formatEmbeddingDrainLine, phaseFromLine, renderIndexSummary, renderNothingToIndex } from "./index-progress"
import { BrainDatabase } from "../brain/database"
import { indexProjectParallel, ParallelIndexerConfig } from "../ast/parallel-indexer"
import { IndexProgressRenderer, SUPPORT_EMAIL } from "./index-progress"
import { bold, colorEnabled, cyan, dim, green, red, yellow } from "./terminal-style"
import { acquireIndexLock, IndexLockHeldError, type IndexLockHandle } from "../ast/index-lock"
import { BrainTools } from "../ast/tools"
import { BACKBENCHER_BRAIN_VERSION } from "../version"
import { getUnifiedHealth, formatUnifiedHealth } from "../intelligence/health/health-provider"
import { bbProjectsDir } from "../util/bb-data-dir"
import { LogLevel, setLogLevel } from "../util/log"
import { computeCheckoutFingerprint, readStoredFingerprint } from "../ast/fingerprint"
import { FRESHNESS_REMEDIATION } from "../brain/freshness"
import { describeScopedPathRefusal, resolveScopedProjectFile } from "../ast/scoped-path"
import { collectStaleFiles, maybeAutoRefresh, autoRefreshLine } from "../ast/auto-refresh"
import { resolveRowsFreshnessDetailed } from "../brain/freshness"

// Re-exported from a leaf module: `src/mcp/server.ts` needs this, and importing
// it from here created a cycle that broke `bb mcp` on the source entry only.
// See src/util/project-id.ts.
export { getProjectId } from "../util/project-id"
import { getProjectId } from "../util/project-id"
import { cmdBridges } from "./bridges"

/** Commander collector: `--exclude a,b --exclude c` → ["a","b","c"]. Plain string ops, no regex. */
function collectList(value: string, previous: string[] | undefined): string[] {
  const out = previous ? [...previous] : []
  for (const part of value.split(",")) {
    const trimmed = part.trim()
    if (trimmed.length > 0) out.push(trimmed)
  }
  return out
}

function requireDir(p: string): string {
  const abs = path.resolve(p)
  if (!existsSync(abs) || !statSync(abs).isDirectory()) {
    console.error(`✗ not a directory: ${abs}`)
    process.exit(1)
  }
  return abs
}

// Remaining-time estimation moved to index-progress.ts (`estimateRemainingMs` +
// `formatDuration`). The old local `formatETA` is gone: it took a stats shape the
// progress callback no longer supplies, and keeping two ETA formatters invited
// the two to disagree on screen.

async function cmdIndex(
  dir: string | undefined,
  opts: {
    force?: boolean
    skipPostProcessing?: boolean
    post?: boolean
    file?: string
    changed?: boolean
    resume?: boolean
    import?: string
    noSetup?: boolean
    exclude?: string[]
    concurrency?: string
  },
) {
  // M22.C1: default `<dir>` to the current directory like every other command
  // (search/health/mcp all fall back to process.cwd()); `cd proj && bb index`
  // must index the project you are standing in.
  const abs = dir ? requireDir(dir) : process.cwd()
  // Colour/emphasis is applied only when stdout is a terminal that wants it (NO_COLOR/FORCE_COLOR
  // handled in terminal-style.ts); every highlighted line below is plain text in pipes and CI logs.
  const S = colorEnabled({ isTTY: process.stdout.isTTY })
  // M30.S2: first-run embedding setup. Interactive ONLY on a TTY with no
  // config anywhere; non-TTY never hangs. --no-setup skips entirely.
  // The v2 wizard is key-first: it detects the provider from the key, lists the
  // embedding models that key can use, and validates the selection before saving.
  const { maybeRunEmbeddingSetup } = await import("../setup/embedding-setup")
  await maybeRunEmbeddingSetup({ noSetup: opts.noSetup === true })
  const pid = getProjectId(abs)
  // M40.A5: executable semantics matrix (docs/m40/PLAN.md "bb index flag
  // semantics matrix"). The legal-combination whitelist is the source of
  // truth: every listed combo maps to defined behavior, ANY combination not
  // on the list is rejected pre-run — a future flag can never silently
  // create an undefined combo. Rejection messages are actionable.
  {
    type Flags = { force: boolean; changed: boolean; resume: boolean; post: boolean; skipPost: boolean; file: boolean; imp: boolean }
    const f: Flags = {
      force: opts.force === true,
      changed: opts.changed === true,
      resume: opts.resume === true,
      post: opts.post === true,
      skipPost: opts.skipPostProcessing === true,
      file: opts.file != null,
      imp: opts.import != null,
    }
    const LEGAL: Array<{ when: (x: Flags) => boolean; behavior: string }> = [
      { when: (x) => !x.force && !x.changed && !x.resume && !x.post && !x.skipPost && !x.file && !x.imp, behavior: "full index + all post-processing" },
      { when: (x) => x.changed && !x.force && !x.resume && !x.post && !x.skipPost && !x.file && !x.imp, behavior: "incremental parse + bounded post-pass" },
      { when: (x) => x.resume && !x.force && !x.changed && !x.post && !x.skipPost && !x.file && !x.imp, behavior: "incremental from checkpoint + bounded post-pass" },
      { when: (x) => x.post && !x.force && !x.changed && !x.resume && !x.skipPost && !x.file && !x.imp, behavior: "no parse; re-run 5 derived phases only" },
      { when: (x) => x.skipPost && !x.force && !x.changed && !x.resume && !x.post && !x.file && !x.imp, behavior: "parse+store only; derived data deferred (bb index --post to finish)" },
      { when: (x) => x.file && !x.force && !x.changed && !x.resume && !x.post && !x.skipPost && !x.imp, behavior: "single-file reindex + scoped post-pass" },
      { when: (x) => x.imp && !x.force && !x.changed && !x.resume && !x.post && !x.skipPost && !x.file, behavior: "adopt DB, then incremental top-up" },
      { when: (x) => x.force && !x.changed && !x.resume && !x.post && !x.skipPost && !x.file && !x.imp, behavior: "wipe + full index + full post-processing" },
    ]
    if (!LEGAL.some((l) => l.when(f))) {
      const active = Object.entries(f).filter(([, v]) => v).map(([k]) => `--${k === "skipPost" ? "skip-post-processing" : k === "imp" ? "import" : k}`).join(" ")
      console.error(`✗ conflicting bb index options: ${active || "(none)"}\n  This combination has no defined behavior. See the semantics matrix: bb index --help, docs/m40/PLAN.md\n  Remediations: --force alone rebuilds everything; --post alone re-runs derived-data phases; --changed/--resume alone run the bounded pass.`)
      process.exitCode = 1
      return
    }
  }
  // Worker-count override (bb index --concurrency): validated before any side effect; the indexer reads
  // ParallelIndexerConfig.concurrency when it forks the pool. Same bound as BB_INDEX_CONCURRENCY.
  if (opts.concurrency !== undefined) {
    const n = Number(opts.concurrency)
    if (!Number.isInteger(n) || n < 1 || n > 64) {
      console.error(`✗ --concurrency expects an integer 1-64 (got ${JSON.stringify(opts.concurrency)})`)
      process.exitCode = 1
      return
    }
    ParallelIndexerConfig.concurrency = n
  }
  const excludeGlobs = Array.isArray(opts.exclude) ? opts.exclude : []

  // Resolve a scoped `--file` BEFORE any side effect (no adoption, no lock, no "indexing" banner, no
  // DB write). A refusal must be the first and only thing the user sees.
  let resolvedScopedFile: string | null = null
  if (opts.file) {
    const resolved = resolveScopedProjectFile(abs, opts.file)
    if (!resolved.ok) {
      console.error(`✗ ${describeScopedPathRefusal(resolved)}`)
      process.exitCode = 1
      return
    }
    resolvedScopedFile = resolved.absolute
  }
  // M40.A1: standalone post-processing — re-runs the five heavy phases +
  // integrity check WITHOUT re-parsing. The remediation for stale derived
  // data after --changed/--resume/agent edits (those paths defer it by design).
  if (opts.post) {
    const { runPostProcessing } = await import("../ast/parallel-indexer")
    try {
      const post = await runPostProcessing(pid)
      console.log(`✓ post-processing complete in ${(post.totalMs / 1000).toFixed(1)}s`)
      for (const p of post.phases) {
        console.log(`  ${p.outcome === "ok" ? "✓" : p.outcome === "failed" ? "✗" : "-"} ${p.name.padEnd(14)} ${p.ms}ms`)
      }
      const failedPhases = post.phases.filter((p) => p.outcome === "failed")
      if (failedPhases.length > 0) {
        console.error(`✗ ${failedPhases.length} post-processing phase(s) failed (${failedPhases.map((p) => p.name).join(",")}) — index marked partial`)
        process.exitCode = 1
      }
    } catch (e: any) {
      console.error(`✗ post-processing failed: ${e?.message}`)
      process.exitCode = 1
    }
    return
  }
  // M23.P3: `bb index --import <db>` re-homes an existing brain.db (from a
  // moved project or another machine) onto this checkout's project id.
  if (opts.import != null) {
    const { importDbFile } = await import("../ast/project-registry")
    const result = importDbFile(opts.import, pid, abs)
    if (result.adopted) {
      console.log(`imported ${opts.import} as project ${pid.slice(0, 8)} (index rebound to this checkout)`)
      return
    }
    console.error(`✗ import failed: ${result.reason}`)
    process.exitCode = 1
    return
  }
  // M23.P3: adoption — if this checkout has no DB but a previously indexed
  // project matches its codebase fingerprint, re-home that DB to this id so
  // the index (symbols, relationships, embeddings) survives the move.
  let adopted = false
  if (!opts.force) {
    const dbPath = BrainDatabase.getDbPath(pid)
    if (!existsSync(dbPath)) {
      const { findAdoptableDb, adoptProject } = await import("../ast/project-registry")
      const { computeCheckoutFingerprint } = await import("../ast/fingerprint")
      const cf = await computeCheckoutFingerprint(abs)
      if (cf.fingerprint) {
        const candidate = findAdoptableDb(cf.fingerprint)
        if (candidate) {
          const result = adoptProject(candidate.id, pid, abs)
          if (result.adopted) {
            adopted = true
            console.log(`adopted existing index from project ${candidate.id.slice(0, 8)} (moved/rebound to ${pid.slice(0, 8)})`)
          } else {
            console.warn(`adoption failed: ${result.reason}`)
          }
        }
      }
    }
  }
  // The banner belongs before every side effect of this run (a --force wipe prints its own reclaim
  // lines): the first thing on screen should say WHAT is being indexed, not what was reclaimed.
  console.log(bold(`indexing ${abs} (project ${pid.slice(0, 8)}…)`, S))
  if (process.stdout.isTTY) console.log(dim("  scanning project files…", S))
  // M43.P1: a --force wipe+index is ONE lock scope — acquire before the wipe
  // so a concurrent indexer can never slip between the wipe and the run.
  // Non-force paths acquire inside indexProjectParallel/runPostProcessing.
  let heldLock: IndexLockHandle | null = null
  if (opts.force) {
    try {
      heldLock = await acquireIndexLock(pid, { kind: "wipe+index" })
    } catch (e: any) {
      if (e instanceof IndexLockHeldError) {
        console.error(`✗ ${e.message}`)
      } else {
        console.error(`✗ could not acquire the index lock: ${e?.message}`)
      }
      process.exitCode = 1
      return
    }
    // In-place wipe (never delete the DB file): deleting + recreating the file
    // orphans any running MCP server's open handle into a stale view. An
    // in-place wipe keeps the same file, so live connections see the fresh
    // index immediately.
    try {
      const { wipeProjectData } = await import("../ast/parallel-indexer")
      const raw = await BrainDatabase.getRawInstance(pid)
      const wiped = wipeProjectData(raw)
      console.log(`wiped ${pid.slice(0, 8)} index in place (file kept)`)
      // A wipe deletes ROWS, not pages: the file keeps every byte it had, so a
      // rebuild then writes into an 8 GB file that is almost entirely holes
      // (measured 2026-10-08: 8.08 GB db + 766 MB WAL after one full index). This
      // is the safe place to give them back — the writes have stopped, and the
      // file is about to be rewritten. Deleting the file is NOT the alternative:
      // keeping it is what keeps a live MCP server's handle valid.
      //
      // The decision does not consult `freelist_count`: it lags the deletes until
      // a checkpoint, and a checkpoint can be refused while a live MCP reader holds
      // a snapshot — measured on the real 3.33 GB database, where the counter still
      // read 0 after every row was gone and only later showed 1,358 MB free. What
      // this path knows without asking is that it just deleted `wiped.rowsDeleted`
      // rows from a file of this size.
      const { reclaimSpace, formatSpace, shouldVacuumAfterWipe } = await import("../ast/index-space")
      const dbBytes = statSync(BrainDatabase.getDbPath(pid)).size
      const space = reclaimSpace(raw, BrainDatabase.getDbPath(pid), {
        vacuum: shouldVacuumAfterWipe({ rowsDeleted: wiped.rowsDeleted, dbBytes }),
        vacuumAboveRatio: 0,
        vacuumAboveBytes: 0,
        log: (message, meta) => console.log(`  ${message}${meta ? ` ${JSON.stringify(meta)}` : ""}`),
      })
      console.log(`  index space: ${formatSpace(space)}`)
    } catch (e: any) {
      console.error(`✗ wipe failed: ${e?.message}`)
    }
  }
    const t = Date.now()
  // ── THE DERIVED HALF GETS ITS OWN DISPLAY ───────────────────────────────────────────────────────
  //
  // The indexer narrates the ten post-processing phases through its logger (`[k/10] <label>…`). The
  // CLI used to hand it the default logger and let those lines go straight to stdout, which is why
  // the end of a run was a wall of bracketed log lines and why the progress bar had already said
  // `eta=finishing` minutes before the command ended (measured on a 123-file fixture: bar 100% at
  // 10.7 s, exit at 28.3 s; on the owner's run 22m19s total with the parse loop done early).
  //
  // So the logger is now ours: every line the indexer prints passes through here, a numbered
  // `[k/10]` line switches the progress display from the parse bar to the derived spinner and is
  // then passed through unchanged, and everything else is passed through unchanged. The bytes of
  // non-phase lines are preserved exactly — this is a staging change, not a repaint.
  // BOTH METHODS MUST BE INSPECTED, NOT JUST `write`.
  //
  // This hook used to live only on `write`, but the indexer narrates the ten post-processing phases
  // through `_log.log(...)` (parallel-indexer.ts runPostProcessing: `_log.log("  [1/10] …")`). So the
  // phase lines never reached it: measured on a 49-file fixture, a run printed all ten `[k/10]` lines
  // while the display hook fired ZERO times (enterDerived=0, phase=0 across two runs). The parse bar
  // still read `100% … eta=finishing` and the derived half printed underneath it as plain text —
  // exactly the silent half this staging change exists to end.
  //
  // `phaseFromLine`/`isDerivedPhaseLine` live in index-progress.ts so the display's idea of a phase
  // is not a second copy kept here.
  //
  // A PHASE LINE IS CONSUMED, NOT FORWARDED. The commit that added this staging scoped its promise
  // to this exact case: "The bytes of NON-PHASE lines are preserved exactly — this is a staging
  // change, not a repaint." `progress.phase()` already renders the same label plus the elapsed
  // clock, so also forwarding the raw line printed every phase TWICE (measured: `[1/10] resolving
  // cross-file relationships…  elapsed 15s` immediately followed by the bare
  // `[1/10] resolving cross-file relationships…`). Returning true here is what makes the display
  // replace the narration instead of doubling it.
  //
  // The old `else if (isDerivedPhaseLine(out))` branch is gone because it could never run:
  // `isDerivedPhaseLine` is defined as `phaseFromLine(line) !== null`, so it is true exactly when
  // `phase` is non-null. `progress.phase()` calls `enterDerived()` itself on the first phase.
  const observeLine = (out: string): boolean => {
    const phase = phaseFromLine(out)
    if (!phase) return false
    progress.phase(phase.step, phase.total, phase.label)
    return true
  }
  const indexLogger = {
    log: (...args: any[]) => {
      // A logged line is a full line (the indexer ends each with `…` and the console adds the
      // newline), so inspect the joined text before printing it.
      let consumed = false
      try {
        consumed = observeLine(args.map((a) => (typeof a === "string" ? a : "")).join(" "))
      } catch {}
      if (!consumed) console.log(...args)
    },
    write: (out: string) => {
      // A logger `write` may carry a `\r`-prefixed redraw or a full line; inspect it, then forward
      // the bytes unchanged unless the display consumed it as a phase announcement.
      let consumed = false
      try {
        consumed = observeLine(out)
      } catch {}
      if (!consumed) process.stdout.write(out)
    },
  }
  const indexOpts: Parameters<typeof indexProjectParallel>[2] = { onProgress: (s) => {}, logger: indexLogger }
  if (excludeGlobs.length > 0) indexOpts.excludePatterns = excludeGlobs
  if (opts.skipPostProcessing) indexOpts.skipPostProcessing = true
  if (opts.file) {
    // Resolved and validated before the run started (see resolvedScopedFile above), so this block
    // only consumes the ABSOLUTE path the store requires.
    indexOpts.files = [resolvedScopedFile!]
    // M40.A5 (matrix row: "--file <p> → single-file reindex + scoped post-pass"):
    // incremental mode scopes the derived pass to this file. Unchanged files
    // still skip (the mtime/size check applies to overrides too) → honest
    // "skipped-unchanged".
    indexOpts.isIncremental = true
  }
  if (opts.changed) indexOpts.isIncremental = true
  // M23.P3: right after adoption the checkout is unchanged relative to the
  // adopted index (the move preserves mtimes), so top up incrementally instead
  // of re-parsing everything and duplicating symbol rows.
  if (adopted) indexOpts.isIncremental = true
  // M22.R1: resume from an interrupted run's checkpoint. The live status file
  // is the checkpoint: phase "indexing" (left behind if the process died) vs
  // "complete"/"failed". Resume always runs incremental (mtime/size skip the
  // already-indexed files, so strictly fewer files are processed than a fresh
  // run), and reports whether a checkpoint was actually found.
  if (opts.resume) {
    const { readLiveStatus } = await import("../ast/index-status")
    const ck = readLiveStatus(pid)
    const inProgress =
      !!ck &&
      (ck.phase === "indexing" || ck.phase === "cancelled") &&
      Date.now() - ck.updatedAt < 3_600_000
    if (inProgress) {
      console.log(`resuming interrupted index (checkpoint: ${ck.processedFiles}/${ck.totalFiles} files done)`)
    } else {
      console.log("no in-progress checkpoint; running incremental (only missing/changed files)")
    }
    indexOpts.isIncremental = true
  }
  // M22.V1: render a live single-line progress update on stderr (never stdout,
  // so stdout stays clean for any consuming process). Clears the line on the
  // terminal without disturbing the final summary on stdout.
  // Live progress. Rendering lives in index-progress.ts so the terminal and
  // log-file cases can be handled properly: a bare `\r` redraw is correct only
  // on a real TTY, and produced an unreadable smear in pipes and CI logs.
  const progress = new IndexProgressRenderer({
    stream: process.stderr,
    isTTY: Boolean(process.stderr.isTTY),
    startedAt: t,
    totalFiles: 0,
  })
  indexOpts.onProgress = (s: any) => {
    progress.update({
      processedFiles: Number(s.processedFiles ?? 0),
      totalFiles: Number(s.totalFiles ?? 0),
      skippedFiles: Number(s.skippedFiles ?? 0),
      errorFiles: Number(s.errorFiles ?? 0),
      currentFile: s.currentFile ?? "",
      filesPerSecond: typeof s.filesPerSecond === "number" ? s.filesPerSecond : undefined,
      symbols: typeof s.symbols === "number" ? s.symbols : undefined,
      relationships: typeof s.relationships === "number" ? s.relationships : undefined,
      embeddings: typeof s.embeddings === "number" ? s.embeddings : undefined,
    })
  }
  // M21.R3: cooperative cancellation — Ctrl+C stops the run gracefully instead
  // of killing the process mid-write. The abort signal makes the indexer stop
  // dispatching new batches and drain in-flight work; the live status file gets
  // phase "cancelled", so `bb index --resume` recognizes the checkpoint.
  const abort = new AbortController()
  const onSignal = (sig: string) => {
    if (abort.signal.aborted) return
    abort.abort()
    console.log(`\n${sig} received — cancelling index (draining in-flight files; resume with: bb index --resume)...`)
  }
  if (heldLock) indexOpts.lock = heldLock
  let stats
  try {
    process.once("SIGINT", () => onSignal("SIGINT"))
    process.once("SIGTERM", () => onSignal("SIGTERM"))
    indexOpts.signal = abort.signal
    stats = await indexProjectParallel(pid, abs, indexOpts)
  } catch (e: any) {
    process.removeAllListeners("SIGINT")
    process.removeAllListeners("SIGTERM")
    if (heldLock) await heldLock.release().catch(() => {})
    if (e instanceof IndexLockHeldError) {
      // M43.P1: another live process holds this project's index lock — refuse
      // loudly with the holder named, never interleave writes.
      console.error(`✗ ${e.message}`)
    } else if (abort.signal.aborted) {
      // M21.R3 covers cancellation after parsing starts. Cancellation during
      // discovery or worker startup used to fall through this handler: the
      // signal had fired, Ctrl+C looked dead, and the run either waited for the
      // 30s worker probe or crashed with a stack. It is a clean stop.
      progress.clear()
      console.log("⏸ index cancelled before parsing started — no files were written. Re-run when ready: bb index")
      process.exitCode = 130
      return
    } else {
      throw e
    }
    process.exitCode = 1
    return
  }
  process.removeAllListeners("SIGINT")
  process.removeAllListeners("SIGTERM")
  progress.clear()
  const secs = ((Date.now() - t) / 1000).toFixed(1)
  const db = await BrainDatabase.getRawInstance(pid)
  // ── EMBEDDINGS ARE WRITES THE REPORT MUST INCLUDE ──────────────────────────────────────────────────
  // The index (files/symbols/relationships) is complete when indexProjectParallel returns; its VECTORS
  // may still be draining in the background. This block used to run AFTER the counts were read, so a
  // fresh run reported `0 embeddings` while the drain wrote 12 (measured demo) and 1,117 (measured
  // apollo-server) rows; the in-run health block then graded the table as "no vectors, keyword-only".
  // Drain first, then read every number the report prints, then let health grade the drained table.
  //
  // The drain can outlive the index by minutes (measured 2026-10-08: 427 s index, ~10 minutes of silence
  // after it), which is indistinguishable from a hang unless it is announced, bounded and reported.
  // The index is complete; its VECTORS may not be. The background embedding
  // drainer holds the event loop until its queue empties, so the command can sit
  // silent for minutes AFTER the summary — measured 2026-10-08: a 427 s index
  // followed by ~10 minutes of no output at all, which is indistinguishable from a
  // hang (bb's own closing line invites reporting exactly that). Announce the wait,
  // bound it, and report how it ended.
  const { pendingEmbeddingCount, embeddingDrainPending, flushBackgroundEmbeddings, reconcileEmbeddingModel } = await import("../ast/parallel-indexer")
  const pendingAtEnd = pendingEmbeddingCount()
  // WAIT FOR THE WHOLE QUEUE, NOT JUST ITS ITEM COUNTER. An active drain job is no longer "queued", so
  // the item count can read 0 while provider calls and their writes are in flight — measured 2026-11-01:
  // a run printed "0 embeddings" and an error-level "no vectors" health verdict, then wrote 14 vectors.
  if (embeddingDrainPending()) {
    const waitMs = Number(process.env.BB_EMBEDDING_DRAIN_WAIT_MS || 300000)
    const waitSecs = Math.round(waitMs / 1000)
    console.log(
      pendingAtEnd > 0
        ? `  finishing ${pendingAtEnd.toLocaleString()} embedding(s) — the index and its relationships are already complete; these are vectors (waiting up to ${waitSecs}s)`
        : `  finishing embedding work — the index and its relationships are already complete; vectors are still being written (waiting up to ${waitSecs}s)`,
    )
    // A minutes-long wait must be visible and honest. On a TTY this is one rewritten
    // line; off a TTY it becomes a milestone line every 5s so a log is readable.
    // A provider 429 is named as a rate limit with its retry countdown and the
    // growing backoff, never left to look like a weak indexer.
    const isTTY = Boolean(process.stdout.isTTY)
    let lastProgress: EmbeddingDrainProgress | null = null
    // Read through a function: the value is assigned from a polling callback, which
    // control-flow analysis cannot see, and a direct read would be narrowed to null.
    const lastDrainProgress = (): EmbeddingDrainProgress | null => lastProgress
    let lastNonTtyLog = 0
    const renderDrain = (progress: EmbeddingDrainProgress): void => {
      lastProgress = progress
      const line = formatEmbeddingDrainLine(progress)
      if (isTTY) process.stdout.write(`\r\x1b[K${line}`)
      else if (Date.now() - lastNonTtyLog >= 5000) {
        lastNonTtyLog = Date.now()
        console.log(line)
      }
    }
    const drain = await flushBackgroundEmbeddings({ timeoutMs: waitMs, pollMs: 500, onProgress: renderDrain })
    if (isTTY) process.stdout.write("\r\x1b[K")
    if (drain.resolved === "drained") {
      console.log("  ✓ embedding queue drained")
    } else {
      const finalProgress = lastDrainProgress()
      const rateNote = finalProgress?.rateLimited
        ? `; provider still rate-limited (retry in ${Math.max(1, Math.ceil(finalProgress.retryInMs / 1000))}s)`
        : ""
      console.log(
        `  ⚠ ${drain.pendingItems.toLocaleString()} embedding(s) still queued after ${waitSecs}s${rateNote} — semantic search is partial for those symbols; run \`bb index --changed\` to finish them`,
      )
    }
  }

  // VECTORS ARE DERIVED DATA THAT A MODEL CHANGE INVALIDATES. The incremental path
  // only queues symbols from files it parsed; an unchanged index parsed nothing, so
  // changing the provider left every old vector in place (measured on bettercap:
  // new model saved, `bb index` said "nothing to index", DB still held the old
  // model's vectors). This runs AFTER the ordinary drain, so a run that parsed files
  // has already embedded them; the pass then compares the stored models against the
  // configured one and re-embeds the whole symbol set only when they disagree.
  if (!stats.cancelled) {
    let reconcileTTY = Boolean(process.stdout.isTTY)
    let reconcilePct = -1
    const clearReconcileLine = (): void => {
      if (reconcileTTY) process.stdout.write("\r\x1b[K")
    }
    try {
      const reconciled = await reconcileEmbeddingModel(pid, abs, {
        onStart: (info) => {
          const previous = info.storedModels.length > 0
            ? info.storedModels.map((row) => `${row.model} (${row.dimension}d)`).join(", ")
            : "no vectors yet"
          // Two different reasons reach this pass (AB-1): every stored vector is on another model
          // (a migration), or some symbols simply have no vector under the configured one (lost
          // coverage). Reporting the first for both told a user whose model never changed that it
          // had changed. The stored models name the fact, so the sentence is chosen from it.
          const modelChanged = info.storedModels.some((row) => row.model !== info.configuredModel)
          if (modelChanged) {
            console.log(
              `  embeddings: configured model changed — ${previous} → ${info.configuredModel}; re-embedding ${info.symbols.toLocaleString()} of ${info.totalSymbols.toLocaleString()} symbol(s) still on another model…`,
            )
          } else {
            console.log(
              `  embeddings: ${info.symbols.toLocaleString()} of ${info.totalSymbols.toLocaleString()} symbol(s) have no vector yet under ${info.configuredModel}; backfilling (existing vectors kept)…`,
            )
          }
        },
        onProgress: ({ done, total }) => {
          const pct = total > 0 ? Math.floor((done / total) * 100) : 100
          if (reconcileTTY) {
            process.stdout.write(`\r\x1b[K  embeddings: processed ${done.toLocaleString()}/${total.toLocaleString()} symbols (${pct}%)`)
          } else if (pct >= reconcilePct + 20 || done === total) {
            reconcilePct = pct
            console.log(`  embeddings: processed ${done.toLocaleString()}/${total.toLocaleString()} symbols (${pct}%)`)
          }
        },
      })
      clearReconcileLine()
      if (reconciled.status === "reconciled") {
        const errorNote = reconciled.remaining > 0 && reconciled.lastError
          ? ` [last provider error: ${String(reconciled.lastError).slice(0, 200)}]`
          : ""
        const remainingNote = reconciled.remaining > 0
          ? reconciled.stoppedEarly
            ? `; BACKFILL PENDING — stopped early because the provider was unavailable: ${reconciled.remaining.toLocaleString()} symbol(s) still missing the configured model, existing vectors kept; rerun bb index when the provider is available (bb health reports the pending state)${errorNote}`
            : `; BACKFILL PENDING — ${reconciled.remaining.toLocaleString()} symbol(s) still missing the configured model${
                reconciled.rejected && reconciled.rejected > 0
                  ? ` (${reconciled.rejected.toLocaleString()} REFUSED by provider content-safety screening — a permanent per-item verdict, not an outage; the rest were not converted this run)`
                  : " (provider failed/rate-limited — existing vectors kept)"
              }; rerun bb index to continue; bb health reports the pending state${errorNote}`
          : ""
        console.log(
          `  ✓ embeddings: re-embedded ${reconciled.embedded.toLocaleString()}/${reconciled.symbols.toLocaleString()} pending symbols with ${reconciled.configuredModel}${remainingNote}`,
        )
      }
    } catch (reconcileErr: any) {
      clearReconcileLine()
      console.log(`  ⚠ embedding reconcile failed: ${reconcileErr?.message ?? reconcileErr} — old vectors are unchanged; run \`bb index\` again`)
    }
  }

  // READ THE NUMBERS AFTER THE DRAIN. These are the values every line below prints and the values the
  // user will check against `bb stats`; a snapshot taken before the drain is a false report.
  const files = (db.prepare("SELECT COUNT(*) c FROM brain_file").get() as any).c
  const symbols = (db.prepare("SELECT COUNT(*) c FROM brain_symbol").get() as any).c
  const rels = (db.prepare("SELECT COUNT(*) c FROM brain_relationship").get() as any).c
  // EMBEDDING COUNT — count what a QUERY CAN ACTUALLY READ (ledger SEM-2).
  //
  // This was `SELECT COUNT(*) FROM brain_semantic_embedding`, which reported every row in the
  // table. That includes the retired `tfidf-v1` rows: sparse token lists written by the removed
  // local space, stored with `embedding_blob IS NULL` because there is no dense vector to store.
  // No read path can use them, so the headline claimed 30,508 embeddings on a store where the
  // usable population was 10,373 — a 2.94x overstatement, and on a keyless run it reported 100%
  // coverage of a space that cannot answer a single query.
  //
  // The honest figure is the rows that carry a real dense vector. `embedding_blob IS NOT NULL`
  // is the exact test for "a query can read this", and it is deliberately model-agnostic: if a
  // future provider stores dense vectors, it counts automatically without this line changing.
  const emb = (db.prepare(
    "SELECT COUNT(*) c FROM brain_semantic_embedding WHERE embedding_blob IS NOT NULL",
  ).get() as any).c
  // Kept separate so the report can be honest about what it is NOT counting.
  const embTotal = (db.prepare("SELECT COUNT(*) c FROM brain_semantic_embedding").get() as any).c
  const embUnreadable = embTotal - emb
  // Derived-graph facts for the completion report. Read after the drain, like the
  // counts above; a query failure must never break the report, so each is guarded.
  type CountRow = { c: number }
  const safeCount = (sql: string): number => {
    try {
      return Number((db.prepare(sql).get() as CountRow | undefined)?.c ?? 0)
    } catch {
      return 0
    }
  }
  const crossLanguage = safeCount("SELECT COUNT(*) AS c FROM brain_relationship WHERE is_cross_language = 1")
  const taintFlows = safeCount("SELECT COUNT(*) AS c FROM brain_taint_flow")
  const enriched = safeCount(
    "SELECT COUNT(*) AS c FROM brain_relationship WHERE metadata IS NOT NULL AND json_valid(metadata) AND json_extract(metadata, '$.inferredAt') IS NOT NULL",
  )
  let patternRows: Array<{ pattern: string; count: number }> = []
  try {
    patternRows = db
      .prepare(
        `SELECT json_extract(metadata, '$.pattern') AS pattern, COUNT(*) AS count
           FROM brain_relationship
          WHERE metadata IS NOT NULL AND json_valid(metadata)
            AND json_extract(metadata, '$.pattern') IS NOT NULL
          GROUP BY pattern ORDER BY count DESC LIMIT 5`,
      )
      .all() as Array<{ pattern: string; count: number }>
  } catch {}
  // Reclaim the run's WAL. Nothing in bb truncates it, so it is the sum of everything written since the
  // file was created — the previous full index left 766 MB beside a 6.9 GB database, and bb_health
  // reported it (correctly) as a cost on every later read. The writes have stopped here (the embedding
  // drain included), which is what makes a TRUNCATE checkpoint cheap and final. A run states its own
  // footprint.
  const { reclaimSpace: reclaimEndSpace, formatSpace: formatEndSpace } = await import("../ast/index-space")
  const endSpace = reclaimEndSpace(db, BrainDatabase.getDbPath(pid), { vacuum: false })
  console.log(dim(`  index space: ${formatEndSpace(endSpace)}`, S))
  // The path is part of the report: a user who wants to free the disk needs to know
  // which directory holds this project's database, not just that one exists.
  const indexDbPath = BrainDatabase.getDbPath(pid)
  console.log(dim(`  index: ${indexDbPath} · remove with: rm -rf ${path.dirname(indexDbPath)}`, S))
  // THE AUTHORITATIVE HEALTH LINE, after the drain — the in-run battery deferred Embedding Coverage
  // while vectors were still being written (see runIndexHealthCheck's deferEmbeddingCoverage), so this
  // is the one verdict that grades a complete index. `bb health` runs the same battery later; the two
  // must agree on the same DB.
  if (!stats.cancelled) {
    try {
      const { runIndexHealthCheck } = await import("../brain/brain-index-health")
      const finalHealth = await runIndexHealthCheck(pid)
      const problemChecks = finalHealth.checks.filter((c) => c.status === "error" || c.status === "warn")
      if (problemChecks.length === 0) {
        console.log(green(`  ✅ index health (after embeddings): ${finalHealth.overallHealth}% — all checks passed`, S))
      } else {
        console.log(
          yellow(`  ⚠️  index health (after embeddings): ${finalHealth.overallHealth}% — ${problemChecks.length} warning(s) (run bb health for details)`, S),
        )
        for (const c of finalHealth.checks) {
          if (c.status === "error") console.log(red(`    ❌ ${c.name}: ${c.description}`, S))
        }
      }
    } catch (healthErr: any) {
      console.log(`  ⚠ index health could not be re-checked after the embedding drain: ${healthErr?.message ?? healthErr}`)
    }
  }
  // A run that indexed nothing new is a success, but "✓ indexed 0 files" reads
  // like a failure to anyone who ran `bb index` expecting work to happen. Say
  // what actually happened instead: the project is already current.
  const parsedNothing = Number(stats.summary?.newlyParsed ?? 0) === 0 && !stats.cancelled
  // An INCOMPLETE index must not be reported as a finished one.
  //
  // A store batch can roll back (constraint violation, full disk) and be skipped. The
  // indexer recovers what it can, and whatever it could not save is counted in
  // `missingAfterRecovery`. Before this, such a run printed the same "✓ indexed N files"
  // as a clean one, with a persisted status of "complete" — the user's only clue that
  // files were missing was that search did not find them. Measured by injecting a single
  // batch failure (script/perf/verify-store-failure-honesty.ts).
  const missing = Number(stats.summary?.missingAfterRecovery ?? 0)
  const storeFailures = Number(stats.summary?.storeFailures ?? 0)
  if (missing > 0) {
    console.log(
      yellow(
        `⚠ indexed ${files} files — but ${missing} of the ${stats.totalFiles} discovered file(s) could NOT be stored ` +
          `(${storeFailures} store batch(es) rolled back). The index is INCOMPLETE.`,
        S,
      ),
    )
    console.log(
      dim(`  This is a write failure, not a parse failure: check free disk space and that the database is writable, then re-run.`, S),
    )
    process.exitCode = 1
  } else if (parsedNothing) {
    const unchanged = Number(stats.summary?.unchanged ?? 0)
    const skipped = Number(stats.summary?.skipped ?? 0)
    // AN EMPTY DIRECTORY IS NOT "ALREADY UP TO DATE". "Already up to date" is a claim about a
    // PREVIOUS index — a directory with no indexable files has no previous index and nothing to
    // be current against, so the two facts must not render the same. The no-op-with-files case
    // keeps its wording (it IS current); the zero-file case says what actually happened: nothing
    // was found, nothing was written, and an existing index is untouched.
    const discoveredNothing = Number(stats.totalFiles ?? 0) === 0
    if (discoveredNothing) {
      console.log(renderNothingToIndex(abs, Date.now() - t, S))
    } else {
      console.log(
        green(`✓ nothing to index — already up to date (${unchanged} unchanged, ${skipped} skipped, ${secs}s)`, S),
      )
    }
  } else {
    // The count is USABLE embeddings (see the `emb` query above). When the table also holds rows
    // no query can read — retired sparse `tfidf-v1` entries — say so on its own line rather than
    // letting them pad the headline. Silence here would repeat the defect the count just fixed.
    const embSuffix = embUnreadable > 0
      ? ` (${embUnreadable} legacy sparse vectors not counted — they carry no readable vector)`
      : ""
    console.log(green(bold(`✓ indexed ${files} files, ${symbols} symbols, ${rels} relationships, ${emb} embeddings in ${secs}s`, S), S))
    if (embSuffix) console.log(dim(embSuffix, S))
    // The product's thesis, at the moment a user has just produced evidence. TTY-only:
    // piping `bb index` into a parser must keep the exact bytes it had before.
    if (process.stdout.isTTY) console.log(dim("  Evidence is the answer — every number above was recorded by this run.", S))
  }
  if (missing === 0 && storeFailures > 0) {
    // The rollbacks happened but recovery saved every file: the index is complete and
    // the run is a success, yet the user should still know it was not uneventful.
    console.log(dim(`  note: ${storeFailures} store batch(es) rolled back and were recovered — the index is complete`, S))
  }
  console.log(dim(`  stats: ${JSON.stringify({ totalFiles: stats.totalFiles, processed: stats.processedFiles, errors: stats.errorFiles })}`, S))
  if (!stats.cancelled) {
    const derived: string[] = []
    if (crossLanguage > 0) derived.push(`${crossLanguage.toLocaleString()} cross-language edges`)
    if (taintFlows > 0) derived.push(`${taintFlows.toLocaleString()} taint flows`)
    if (enriched > 0) derived.push(`${enriched.toLocaleString()} relationships explained`)
    if (derived.length > 0) console.log(dim(`  graph: ${derived.join(" · ")}`, S))
    if (patternRows.length > 0) {
      console.log(dim(`  patterns: ${patternRows.map((row) => `${row.pattern} ${Number(row.count).toLocaleString()}`).join(" · ")}`, S))
    }
  }
  // Embedding outcomes and the models present in the index.
  //
  // Embeddings are produced after parsing, in the background, so a provider
  // outage can zero them out while every number above still reads clean. These
  // counters were accumulated and printed nowhere, so "search returns nothing
  // useful" had no visible cause. Likewise a MIXED-model index: when the
  // provider dies partway, earlier chunks keep the API model and later ones get
  // the local fallback, and `bb_ask` reads the index under a single label — so
  // part of the index silently stops being searched.
  const embOutcome = stats.summary?.embedOutcome
  if (embOutcome && (embOutcome.failed > 0 || embOutcome.invalid > 0 || embOutcome.dropped > 0)) {
    const parts: string[] = []
    if (embOutcome.embedded > 0) parts.push(`${embOutcome.embedded} embedded`)
    if (embOutcome.failed > 0) parts.push(`${embOutcome.failed} failed`)
    if (embOutcome.invalid > 0)
      parts.push(`${embOutcome.invalid} discarded as malformed (non-finite or empty)`)
    if (embOutcome.dropped > 0) parts.push(`${embOutcome.dropped} dropped (queue cap)`)
    console.log(`  embeddings incomplete: ${parts.join(", ")}`)
    console.log(`    semantic search is degraded — run \`bb doctor\` to check the embedding provider`)
  }
  // Models present in the DB — read AFTER the drain, for the same reason as the counts above.
  const embModels: Array<{ model: string; dimension: number; count: number }> = db
    .prepare(
      `SELECT embedding_model AS model, vector_dimension AS dimension, COUNT(*) AS count
         FROM brain_semantic_embedding
        GROUP BY embedding_model, vector_dimension
        ORDER BY count DESC`,
    )
    .all() as Array<{ model: string; dimension: number; count: number }>
  if (embModels.length > 1) {
    console.log(
      `  ⚠ index holds ${embModels.length} embedding models — bb_ask searches only one, so the rest are ignored:`,
    )
    for (const m of embModels) {
      console.log(`      ${m.model} (${m.dimension}d): ${m.count.toLocaleString()} vectors`)
    }
    console.log(`    fix: rerun \`bb index\` to continue converting the remaining symbols (no re-parse); or use one provider and rebuild with \`bb index --force\``)
  } else if (embModels.length === 1) {
    console.log(`  embeddings: ${embModels[0].model} (${embModels[0].dimension}d)`)
  }
  // Vector-integrity census. `vector_dimension` is written as `vec.length`, so a
  // corrupt vector records a dimension that agrees with itself — these counts
  // are the only place a bad row can show up. Reported only when non-zero: a
  // healthy index should print nothing here.
  const integ = stats.summary?.embeddingIntegrity
  if (integ) {
    if (integ.unusableEmbeddings > 0) {
      console.log(
        `  ⚠ ${integ.unusableEmbeddings} of ${integ.total.toLocaleString()} vectors are unusable ` +
          `(${integ.dimensionMismatches} length mismatch, ${integ.malformedVectors} malformed)`,
      )
      console.log(
        `    these are counted as coverage but unreachable by search — fix: \`bb index --force\``,
      )
    }
    if (integ.truncated) {
      console.log(
        `    (integrity census scanned ${(integ.scanned ?? 0).toLocaleString()} of ${integ.total.toLocaleString()} vectors)`,
      )
    }
  }
  // ── THE CLOSING SUMMARY ──────────────────────────────────────────────────────────────────────
  //
  // The report used to end with a `stats:` JSON line, a `graph:` line, a `patterns:` line and an
  // inline `run:` line that measured `total` BEFORE the embedding drain — so the tail that took
  // most of the wall time was absent from the only line claiming to summarise it. Measured on a
  // 123-file fixture: the parse bar read 100% at 10.7 s, the embedding drain finished at 27.8 s,
  // and the run line still said `total 9.5s`.
  //
  // The block below replaces those scattered lines with one measured table: what was built, the
  // language census, the THREE honest embedding states, every recorded phase with its own ms, and
  // the tail as its own number. It is called HERE, after the drain and after the counts were read,
  // because a summary assembled from pre-drain numbers is the defect it exists to fix.
  //
  // `imports` is read from the store for the same reason the other counts are: it is what the
  // index HOLDS, and `bb stats` reads it from the same table, so the two surfaces cannot disagree.
  let importsCount: number | undefined
  try {
    importsCount = Number((db.prepare("SELECT COUNT(*) c FROM brain_import WHERE project_id = ?").get(pid) as any)?.c ?? 0)
  } catch {
    importsCount = undefined // unmeasured is not zero — the renderer omits the row
  }
  // The provider chain's verdict, from the ONE module `bb doctor`/`bb setup show`/`bb health` read,
  // so the three surfaces cannot disagree about what search will do. Never a coverage percentage:
  // the 50-dim local space was removed, and a share of "symbols with vectors" would grade a space
  // the product cannot fill. See index-progress.ts's block comment.
  let embedVerdictLine: string | undefined
  try {
    const { buildEmbeddingDiagnosis, embeddingChainVerdict } = await import("../brain/semantic/embedding-diagnosis")
    const { describeEmbeddingConfig } = await import("../setup/setup-show")
    embedVerdictLine = embeddingChainVerdict(buildEmbeddingDiagnosis({ state: describeEmbeddingConfig(abs) }))
  } catch {
    embedVerdictLine = undefined
  }
  if (!stats.cancelled) {
    // `tailMs` is everything AFTER indexProjectParallel returned — the embedding drain plus the
    // post-drain health re-check whose verdict is printed just above this block. It is the part a
    // file-count ETA structurally cannot see, and the reason `eta=finishing` outlived the bar.
    const totalRunMs = Date.now() - t
    const tailMs = Math.max(0, totalRunMs - Number(stats.phases?.totalWallMs ?? totalRunMs))
    console.log(
      renderIndexSummary(
        {
          totalMs: totalRunMs,
          files: Number(files),
          symbols: Number(symbols),
          relationships: Number(rels),
          imports: importsCount,
          byLanguage: stats.phases?.byLanguage,
          phases: stats.phases?.postProcessingPhases,
          parsePhases: {
            discoveryMs: stats.phases?.discoveryMs,
            parseMs: stats.phases?.parseMs,
            deriveMs: stats.phases?.postProcessingMs,
          },
          tailMs,
          embedVerdict: embedVerdictLine,
          embedModels: embModels,
          embedMixed: embModels.length > 1,
          breakdown: stats.summary
            ? {
                newlyParsed: Number(stats.summary.newlyParsed ?? 0),
                unchanged: Number(stats.summary.unchanged ?? 0),
                skipped: Number(stats.summary.skipped ?? 0),
                symbolLoss: Number(stats.summary.symbolLoss ?? 0),
                errors: Number(stats.summary.errors ?? 0),
                timeouts: Number(stats.summary.timeouts ?? 0),
                cancelled: Number(stats.summary.cancelled ?? 0),
              }
            : undefined,
          derivedFailed: (stats.phases?.postProcessingPhases?.filter((p) => p.outcome === "failed").length ?? 0) > 0,
          // G-6/impl-lifecycle finding: the renderer owns the derived row, so it has to
          // RECEIVE the pass. Passing only `derivedFailed` left the documented
          // `derived: <pass> (<note>)` line with no producer.
          derivedPass: String(stats.summary?.derivedPass ?? ""),
          // The run line was dropped alongside the derived row; the package smoke gate
          // asserts it reaches the summary. Missing fields are omitted, not zero-filled.
          runLine: (() => {
            const ph = stats.phases
            const fmtMs = (ms: number | undefined): string | null =>
              ms == null ? null : ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`
            const bits: string[] = []
            if (ph?.workerCount) bits.push(`${ph.workerCount} workers`)
            const langCount = ph?.byLanguage ? Object.keys(ph.byLanguage).length : 0
            if (langCount > 0) bits.push(`${langCount} language${langCount === 1 ? "" : "s"}`)
            const discovery = fmtMs(ph?.discoveryMs)
            const parse = fmtMs(ph?.parseMs)
            const derive = fmtMs(ph?.postProcessingMs)
            if (discovery) bits.push(`discovery ${discovery}`)
            if (parse) bits.push(`parse ${parse}`)
            if (derive) bits.push(`derive ${derive}`)
            bits.push(`total ${secs}s`)
            return bits.join(" \u00b7 ")
          })(),
          unresolvedRelationships:
            stats.summary && Number(stats.summary.unresolvedRelationships ?? -1) >= 0
              ? Number(stats.summary.unresolvedRelationships)
              : undefined,
        },
        S,
      ),
    )
  }
  // Close the loop the way the product promises: say how long it took, and when
  // that is long enough that the user should suspect a hang, tell them who to
  // tell. Skipped entirely for a cancelled run — a cancelled index did not
  // "finish", so it must not receive completion messaging.
  progress.finish({
    ok: !stats.cancelled,
    totalFiles: Number(stats.totalFiles ?? 0),
    errorCount: Number(stats.errorFiles ?? 0),
    cancelled: Boolean(stats.cancelled),
  })
  if (stats.cancelled) {
    console.log(`⏸ index cancelled after ${secs}s — progress saved. Resume with: bb index --resume`)
  }
  // THE EXIT CODE IS THE CALLER'S CONTRACT; THE REPORT IS THE USER'S. The derived/consistency
  // state used to be printed here as four separate bracketed lines, after the progress block, so
  // one run produced two reports that could not see each other. `renderIndexSummary` above now
  // owns the derived/consistency rows (and the `breakdown:` line verbatim, which is the line
  // script/verify-docs-indexing.ts and script/verify-index-file-scope.ts match on), so what
  // remains here is ONLY the exit code — a partial index is a failure of this command even when
  // every number on screen reads clean.
  //
  // `derived: <pass>` is still printed by the renderer's honesty lines; the code below must not
  // depend on the string form, because a run whose `derivedPass` was never written has no line and
  // still must not exit 0 on a failed phase.
  const fallbackFiles = Object.values(stats.phases?.byLanguage ?? {}).reduce((total, language) => total + language.fallback, 0)
  if (fallbackFiles > 0) {
    console.log(yellow(`  AST analysis degraded for ${fallbackFiles} file(s). Regex-derived graph edges are marked inferred.`, S))
  }
  if (stats.summary) {
    const s = stats.summary
    const derived = s.derivedPass ?? "deferred"
    const unresolved = Number(s.unresolvedRelationships ?? -1)
    if (derived === "partial") {
      // `--post` already refuses to call such an index complete, and exits
      // non-zero. The main path said nothing and exited 0, so one condition was
      // reported as success on one path and as failure on the other.
      process.exitCode = 1
    }
  if (stats.m40Bounded) {
      const b = stats.m40Bounded
      const parts = [`${b.touchedSymbols} symbols touched`]
      if (b.repairedInEdges > 0) parts.push(`${b.repairedInEdges} cross-file edges restored`)
      if (b.purgedDeletedFiles > 0) parts.push(`${b.purgedDeletedFiles} deleted files purged`)
      console.log(`  bounded: ${parts.join(" | ")}`)
    }
  }
  if (heldLock) await heldLock.release().catch(() => {})
  // The work is complete and the report is printed. Exit deterministically: a handle
  // left on the loop used to keep this command alive with no output at all, which the
  // owner reported as "when the index completes, it is stuck there ... i had to press
  // ctrl c after at least 2 minutes". The guard is unref'd, so a healthy run is
  // unaffected and only a real hang is cut short — and it names what held it.
  exitWhenDone("bb index")
}

async function cmdSearch(query: string, opts: { dir?: string; limit?: number; language?: string; mode?: string; filePath?: string; symbolName?: string; noAutoRefresh?: boolean }) {
  const dir = opts.dir ? requireDir(opts.dir) : process.cwd()
  const pid = getProjectId(dir)
  const dbPath = BrainDatabase.getDbPath(pid)
  if (!existsSync(dbPath)) {
    console.error(`✗ no index for ${dir}. Run: bb index "${dir}"`)
    process.exit(1)
  }
  // M40.A7: --mode routes through the REAL bb_search MCP handler (same code
  // path, same freshness envelope) — CLI/MCP parity by construction. Default
  // mode keeps the original symbols text rendering.
  // M40.A9/A7 negative-case fix: an UNKNOWN --mode value must be rejected —
  // silently falling back to the default listing hid the user's intent and
  // broke CLI/MCP surface parity.
  // M48.C1 (#699) surface-truth fix: `symbols` was rejected here while the
  // CLI's own --help and the MCP registry/docs advertise it as a mode (the
  // registry example literally calls mode:"symbols"). The advertised enum
  // value must work on BOTH doors: --mode symbols == the default listing.
  const KNOWN_MODES = new Set(["symbols", "content", "symbol", "file"])
  if (opts.mode !== undefined && !KNOWN_MODES.has(opts.mode)) {
    console.error(`✗ unknown search mode "${opts.mode}" (known: symbols, content, symbol, file)`)
    process.exit(1)
  }

  // An unknown --language used to return "no results" with exit 0, which reads
  // as "this code has none of that language" when the truth is "that is not a
  // language bb knows". A typo silently narrowing a search is worse than an
  // error. Same shape as the --mode rejection above, and validated against the
  // languages the engine actually registers rather than a hand-kept list — a
  // second list would drift from SUPPORTED_LANGUAGES the way verify-rate-limit's
  // label did.
  if (opts.language !== undefined) {
    const { ASTEngine } = await import("../ast/engine")
    if (!ASTEngine.isSupportedLanguage(opts.language)) {
      console.error(
        `✗ unknown language "${opts.language}". Run \`bb index --help\` for supported languages, ` +
          `or \`bb projects\` to see which are in this index.`,
      )
      process.exit(1)
    }
  }
  const mode = opts.mode ?? "symbols"
  if (mode !== "symbols") {
    const { createToolHandlers } = await import("../mcp/tool-handlers")
    const handler = createToolHandlers()["bb_search"]
    // M43.A2 (#658): content/symbol modes route through the bb_search MCP
    // handler (M40.A7 parity), which since A1 auto-refreshes stale files
    // within budget — --no-auto-refresh maps to the handler's refresh=false.
    const args: any = mode === "file"
      ? { mode: "file", filePath: opts.filePath ?? query }
      : mode === "symbol"
        ? { mode: "symbol", symbolName: opts.symbolName ?? query, filePath: undefined, ...(opts.noAutoRefresh ? { refresh: false } : {}) }
        : { mode: "content", query, limit: opts.limit ?? 15, language: opts.language, ...(opts.noAutoRefresh ? { refresh: false } : {}) }
    const res = await handler(args, { projectId: pid, projectPath: dir })
    if (res.isError) {
      console.error(res.content.map((c: any) => c.text).join("\n"))
      process.exitCode = 1
      return
    }
    const parsed = JSON.parse(res.content[0].text)
    if (mode === "content") {
      for (const r of parsed.results ?? []) {
        const stale = r.stale ? " ⚠stale" : ""
        console.log(`  ${path.posix.basename(String(r.fileId ?? r.file ?? ""))}:${r.line ?? "?"} — ${String(r.snippet ?? r.text ?? "").split("\n")[0].slice(0, 120)}${stale}`)
      }
      const env = parsed.freshness ?? {}
      console.log(`\n${parsed.total} results${parsed.staleCount ? ` (${parsed.staleCount} stale)` : ""}${env.stale != null ? ` | freshness: ${env.fresh} fresh / ${env.stale} stale / ${env.missing} missing` : ""}${parsed.staleCount ? ` — ${FRESHNESS_REMEDIATION.dir}` : ""}`)
    } else if (mode === "symbol") {
      for (const m of parsed.matches ?? []) {
        const stale = m.stale ? " ⚠stale" : ""
        // Field names come from the bb_search `symbol` mode payload, which is
        // `symbolType`/`lineStart` — NOT `type`/`line`. The renderer read the
        // wrong names, so every symbol-mode result printed
        //   alpha0 [undefined] (, /abs/path/m.ts:?)
        // i.e. it silently discarded the type, the language and the line number
        // that the handler had already computed. Read the real names, and keep
        // the old ones as a fallback so a different payload shape still renders.
        const symType = m.symbolType ?? m.type
        const line = m.lineStart ?? m.line
        // `fileId` is an absolute path here (unlike the default mode, where it is
        // a repo-relative one) — print the basename so the two modes agree.
        const file = m.fileId ?? m.file ?? ""
        // The symbol payload carries no language; the file row does. Prefer a
        // language on the match, and do not print an empty pair when absent.
        const lang = m.language ?? ""
        const loc = lang ? `${lang}, ${path.posix.basename(String(file))}:${line ?? "?"}` : `${path.posix.basename(String(file))}:${line ?? "?"}`
        console.log(`  ${m.name}${symType ? ` [${symType}]` : ""} (${loc})${stale}`)
      }
      const env = parsed.freshness ?? {}
      if (env.stale != null) console.log(`\nfreshness: ${env.fresh} fresh / ${env.stale} stale / ${env.missing} missing — ${env.remediation ?? ""}`)
      if ((parsed.matches ?? []).length === 0) console.log(`no results for "${opts.symbolName ?? query}"`)
    } else {
      console.log(`${parsed.file} (${parsed.language})${parsed.truncated ? " [truncated]" : ""}${parsed.stale ? " ⚠stale" : ""}\n\n${parsed.content}`)
      const env = parsed.freshness ?? {}
      if (env.stale != null) console.log(`\nfreshness: ${env.fresh} fresh / ${env.stale} stale / ${env.missing} missing — ${env.remediation ?? ""}`)
    }
    // M43.A1/A2: the handler declares its inline repair decision on the
    // answer — surface it ("auto-refreshed N files in Xms" or the honest
    // decline with its reason).
    if (typeof parsed.autoRefresh === "string" && parsed.autoRefresh.length) console.log(parsed.autoRefresh)
    return
  }
  // M43.A2 (#658): rerunnable pass sharing the A1 core — when the first pass
  // finds stale files within budget the CLI repairs exactly those files and
  // runs the search AGAIN so the answer reflects the repair, declaring it.
  // Fresh pass ⇒ one pass, zero added cost, byte-identical output.
  const runPass = async () => {
    const results: any = await BrainTools.searchCode(pid, query, {
      maxResults: opts.limit ?? 15,
      languages: opts.language ? [opts.language] : undefined,
    })
    const lines: string[] = []
    for (const r of results) {
      const stale = r.stale ? " ⚠stale" : ""
      lines.push(`  ${r.symbolName} [${r.symbolType}] (${r.language}, ${r.file}:${r.line})${stale}`)
    }
    return { results, lines }
  }
  const pass1 = await runPass()
  if (pass1.results.length === 0) {
    console.log(`no results for "${query}"`)
    return
  }
  let footer = `\n${pass1.results.length} results${pass1.results.staleCount ? ` (${pass1.results.staleCount} stale — ${FRESHNESS_REMEDIATION.dir})` : ""}`
  let decision: string | null = null
  // searchSymbols already resolved staleness internally — only when it found
  // staleness do we resolve the row map ourselves (no extra stat cost on the
  // fresh path) to build the repair set.
  if ((pass1.results.staleCount ?? 0) > 0 && !opts.noAutoRefresh) {
    const raw = await BrainDatabase.getRawInstance(pid)
    const rows = pass1.results.map((r: any) => ({ fileId: r.fileId }))
    const detail = resolveRowsFreshnessDetailed(raw, pid, rows)
    const staleFiles = collectStaleFiles(raw, rows, detail.statuses)
    if (staleFiles.length > 0) {
      const d = await maybeAutoRefresh(pid, dir, staleFiles, { perCallOptOut: false })
      if (d.action === "refreshed") {
        const pass2 = await runPass()
        decision = autoRefreshLine(d)
        for (const line of pass2.lines) console.log(line)
        if (pass2.results.length === 0) console.log(`no results for "${query}"`)
        else console.log(`\n${pass2.results.length} results`)
        console.log(decision)
        return
      }
      if (d.action === "declined") decision = autoRefreshLine(d)
    }
  }
  for (const line of pass1.lines) console.log(line)
  console.log(footer)
  // M43.A2: the honest decline (budget / disabled / indexer-active) is
  // printed with the stale answer — never silently stale.
  if (decision && !footer.includes(decision)) console.log(decision)
}

async function cmdStats(dir: string | undefined, opts: { json?: boolean } = {}) {
  // M22.V4: query committed index counts anytime, independent of any run state.
  const abs = dir ? requireDir(dir) : process.cwd()
  const pid = getProjectId(abs)
  const { composeStatus } = await import("../ast/index-status")
  const s = await composeStatus(pid)
  if (!s.hasIndex) {
    // Exit non-zero: "there is no index here" is a failure to answer the question asked, and
    // `bb stats "$d" || fail` must not read this as success.
    if (opts.json) console.log(JSON.stringify({ dir: abs, projectId: pid, hasIndex: false }, null, 2))
    else console.error(`no index for ${abs}. Run: bb index "${abs}"`)
    process.exitCode = 1
    return
  }
  // RV-A-2: COUNT WHAT A QUERY CAN READ, NOT WHAT THE TABLE HOLDS.
  //
  // `bb index` was fixed to count only rows carrying a real dense vector (SEM-2), but this
  // command kept the unfiltered `SELECT COUNT(*)`, so the SAME store reported two different
  // numbers: `bb index` 10,373 usable, `bb stats` 30,508. The 20,135 difference is the
  // retired `tfidf-v1` rows — sparse token lists stored with `embedding_blob IS NULL`
  // because there is no dense vector to store. No read path can use them.
  //
  // This is the "the fix reached one of two sites" shape for the third time this wave
  // (SEM-2, XL-4, and now here). The unreadable remainder is reported rather than dropped,
  // so the difference between the two populations stays visible instead of disappearing.
  let embeddings = 0
  let embeddingsUnreadable = 0
  try {
    const r = await BrainDatabase.getRawInstance(pid)
    embeddings =
      (r.prepare("SELECT COUNT(*) c FROM brain_semantic_embedding WHERE embedding_blob IS NOT NULL").get() as any)?.c ?? 0
    const total = (r.prepare("SELECT COUNT(*) c FROM brain_semantic_embedding").get() as any)?.c ?? 0
    embeddingsUnreadable = Math.max(0, Number(total) - Number(embeddings))
  } catch {}
  const dbPath = BrainDatabase.getDbPath(pid)
  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          dir: abs,
          projectId: pid,
          hasIndex: true,
          // RV-A-1: `null` means UNKNOWN, never zero. A caller that prints these as
          // numbers when the store could not be read is reporting a measurement it
          // does not have.
          files: s.dbUnreadable ? null : s.dbStats.files,
          symbols: s.dbUnreadable ? null : s.dbStats.symbols,
          relationships: s.dbUnreadable ? null : s.dbStats.relationships,
          embeddings: s.dbUnreadable ? null : embeddings,
          // Rows in the table that NO query can read (retired tfidf-v1 sparse rows).
          // Reported so `bb stats` cannot look smaller than the store without saying why.
          embeddingsUnreadable: s.dbUnreadable ? null : embeddingsUnreadable,
          ...(s.dbUnreadable ? { unreadable: s.dbUnreadable } : {}),
          dbPath,
        },
        null,
        2,
      ),
    )
    return
  }
  console.log(`index stats for ${abs}:`)
  if (s.dbUnreadable) {
    // RV-A-1: an index that exists but cannot be opened is UNREADABLE, not empty.
    // Printing `0 files 0 symbols` here was a fabricated measurement, and the
    // `bb projects` command already reports the same file correctly — so the product
    // contradicted itself and told the user to rebuild an index that was present.
    console.log(`  UNREADABLE — the index file exists but could not be read: ${s.dbUnreadable}`)
    console.log(`  db: ${dbPath}`)
    console.log(`  its file/symbol counts are UNKNOWN, not zero. Re-index with: bb index "${abs}"`)
    process.exitCode = 1
    return
  }
  const embLine = embeddingsUnreadable > 0
    ? `${embeddings} usable (${embeddingsUnreadable.toLocaleString()} unreadable rows excluded)`
    : String(embeddings)
  console.log(`  files ${s.dbStats.files} | symbols ${s.dbStats.symbols} | relationships ${s.dbStats.relationships} | embeddings ${embLine}`)
  // M23.P1: always show where this index lives so users can find/reclaim it.
  console.log(`  db: ${dbPath}`)
}

async function cmdProjects(opts: { sort?: string; remove?: string; force?: boolean; json?: boolean }) {
  // M23.P1/P2: registry of every indexed project with DB path + size, and
  // safe removal. Ground truth: without this, users can't see what's indexed,
  // where the DB lives, or reclaim disk (e.g. 1,178 dirs / 16 GB on this box).
  const { listProjects, removeProject, totalProjectsBytes } = await import("../ast/project-registry")
  if (opts.remove) {
    const r = removeProject(opts.remove, opts.force === true)
    if (opts.json) console.log(JSON.stringify({ removed: r.removed, projectId: opts.remove, reason: r.removed ? null : r.reason }, null, 2))
    else if (r.removed) console.log(`removed project ${opts.remove.slice(0, 8)} (index reclaimed)`)
    else console.error(`✗ ${r.reason}`)
    process.exitCode = r.removed ? 0 : 1
    return
  }
  const projects = listProjects()
  if (projects.length === 0) {
    if (opts.json) console.log(JSON.stringify({ dataDir: bbProjectsDir(), count: 0, totalBytes: 0, projects: [] }, null, 2))
    else console.log("no indexed projects")
    return
  }
  const sort = opts.sort ?? "name"
  projects.sort((a, b) => (sort === "size" ? b.dbSizeBytes - a.dbSizeBytes : sort === "time" ? (b.lastIndexed ?? 0) - (a.lastIndexed ?? 0) : a.id.localeCompare(b.id)))
  const mb = (b: number) => `${(b / 1024 / 1024).toFixed(1)}MB`
  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          dataDir: bbProjectsDir(),
          count: projects.length,
          totalBytes: totalProjectsBytes(projects),
          projects,
        },
        null,
        2,
      ),
    )
    return
  }
  const when = (t: number | null) => (t ? new Date(t).toISOString().slice(0, 10) : "n/a")
  for (const p of projects) {
    const where = p.humanPath ?? "(no path recorded)"
    // An unreadable database is reported as UNREADABLE, never as `0 files 0
    // syms` — a measured zero and an unmeasured one must not look alike.
    const counts = p.unreadable ? `UNREADABLE (${p.unreadable})` : `${p.files} files ${p.symbols} syms`
    console.log(`${p.id.slice(0, 8)} | ${counts} | ${mb(p.dbSizeBytes)} | idx ${when(p.lastIndexed)} | ${p.status ?? ""} | ${where} | db: ${p.dbPath}`)
  }
  const unreadableCount = projects.filter((p) => p.unreadable !== null).length
  console.log(`\n${projects.length} projects, ${mb(totalProjectsBytes(projects))} total index size (${bbProjectsDir()})`)
  if (unreadableCount > 0) {
    // Stated rather than implied by the rows: a reader who greps for one project
    // must not have to notice the token to learn that N of them cannot be read.
    console.log(
      `${unreadableCount} of ${projects.length} could not be read; re-index them (bb index <path>) — their file/symbol counts are unknown, not zero`,
    )
  }
}

async function cmdStatus(dir: string | undefined, opts: { json?: boolean } = {}) {
  // M22.V2: `bb status [<dir>]` — in-flight + last-run index state from any shell.
  const abs = dir ? requireDir(dir) : process.cwd()
  const pid = getProjectId(abs)
  const { composeStatus } = await import("../ast/index-status")
  const s = await composeStatus(pid)
  if (!s.hasIndex) {
    // Exit non-zero: "there is no index here" is a failure to answer the question asked.
    if (opts.json) console.log(JSON.stringify({ dir: abs, projectId: pid, hasIndex: false }, null, 2))
    else console.error(`no index for ${abs}. Run: bb index "${abs}"`)
    process.exitCode = 1
    return
  }
  const dbPath = BrainDatabase.getDbPath(pid)
  if (opts.json) {
    // ComposedIndexStatus is already plain JSON-able data; add the identity a script needs.
    console.log(JSON.stringify({ dir: abs, projectId: pid, dbPath, ...s }, null, 2))
    return
  }
  const ms = (v?: number) => (typeof v === "number" ? `${v}ms` : "n/a")
  if (s.isRunning && s.live) {
    const l = s.live
    const total = l.totalFiles > 0 ? l.totalFiles : l.processedFiles
    const pct = l.totalFiles > 0 ? Math.floor((l.processedFiles / l.totalFiles) * 100) : 0
    const elapsed = ((Date.now() - l.startedAt) / 1000).toFixed(0)
    console.log(`▶ indexing ${abs}: ${l.processedFiles}/${total} files (${pct}%) in ${elapsed}s${typeof l.filesPerSecond === "number" ? ` @ ${l.filesPerSecond.toFixed(1)} files/s` : ""}${l.currentFile ? ` — ${l.currentFile}` : ""}`)
    console.log(`  phase: ${l.phase}`)
  } else if (s.lastRun) {
    const r = s.lastRun
    console.log(`✓ last index of ${abs}: ${s.dbStats.files} files, ${s.dbStats.symbols} symbols, ${s.dbStats.relationships} relationships`)
    const t = r.phaseTimings ?? {}
    console.log(`  total ${ms(t.totalWallMs)} | parse ${ms(t.parseMs)} | dbFlush ${ms(t.dbFlushMs)} | discovery ${ms(t.discoveryMs)} | startup ${ms(t.workerStartupMs)}`)
    if (Array.isArray(r.postProcessing) && r.postProcessing.length) {
      console.log(`  post-processing: ${r.postProcessing.map((p: any) => `${p.phase ? p.phase : "?"}=${ms(p.ms)}`).join(", ")}`)
    }
    console.log(`  mode ${r.mode ?? "n/a"} | workers ${r.workerCount ?? "n/a"} | noop ${r.noop ? "yes" : "no"}`)
  } else {
    console.log(`index meta: ${s.dbStats.files} files, ${s.dbStats.symbols} symbols, ${s.dbStats.relationships} relationships (no recent run)`)
  }
  // M23.P1: always show where this index lives so users can find/reclaim it.
  console.log(`  db: ${BrainDatabase.getDbPath(pid)}`)
}

async function cmdHealth(dir: string | undefined, opts: { refresh?: boolean; force?: boolean; wait?: boolean; complete?: boolean; integrity?: boolean; sampleSize?: number; verboseConfig?: boolean }) {
  const abs = dir ? requireDir(dir) : process.cwd()
  const pid = getProjectId(abs)
  const dbPath = BrainDatabase.getDbPath(pid)
  if (!existsSync(dbPath)) {
    console.error(`✗ no index for ${abs}. Run: bb index "${abs}"`)
    process.exit(1)
  }
  const report = await getUnifiedHealth(pid, abs, {
    refresh: opts.refresh === true || opts.force === true,
    force: opts.force === true,
    wait: opts.wait !== false,
    freshness: opts.complete === true ? "complete" : "sampled",
    sampleSize: opts.sampleSize,
    integrity: opts.integrity === true,
    verbose: opts.verboseConfig === true,
  })
  console.log(formatUnifiedHealth(report))
  // HLTH-009: THE EXIT CODE READ A NARROWER POPULATION THAN THE ANSWER IT PRINTED.
  //
  // This was `warnings.some(w => w.severity === "error")`. That is the cheap
  // path's finding list — a real signal, and the only one available when no
  // battery ran. But `--integrity` runs the battery, and the battery's findings
  // are CHECKS, not warnings. Measured on this repo's 7,773-file store:
  //
  //   bb health <dir> --integrity  -> prints "health: UNHEALTHY"
  //                                   verdict=broken, 5 error-severity CHECKS
  //                                   (Files Missing from Disk, Embedding
  //                                   Coverage, Relationship Phase Outcome,
  //                                   Import Resolution, Index Completeness)
  //                                   zero error-severity WARNINGS
  //                                -> EXITS 0
  //
  // So a script gating on the exit code of the tool whose whole job is "may I
  // trust this index?" is told yes by a call that just printed UNHEALTHY. Same
  // defect class as HLTH-001 — two channels never wired to one predicate — one
  // layer up, in the CLI.
  //
  // The report already derives the answer, in all three states, so the exit code
  // reads THAT instead of re-deriving a second opinion from a narrower list:
  //
  //   "unhealthy"    -> exit 1  (a verdict exists and it is bad, or a cheap-path
  //                              error finding was measured — either way: not fit
  //                              to answer questions)
  //   "undetermined" -> exit 0  (nothing validated the store; the NUMBERS are
  //                              still measured, so this is not a failure. The
  //                              text says the verdict is absent and names the
  //                              cost of resolving it. Exiting 1 here would make
  //                              the default `bb health` fail on every machine
  //                              that never passes --integrity.)
  //   "healthy"      -> exit 0
  //
  // A warning-only store stays exit 0, which is what makes the signal useful: a
  // stale file or an unparseable one is a fact about a FILE, not a fault in the
  // index, and flipping the exit code for it would make the command noisy rather
  // than honest.
  if (report.healthStatus === "unhealthy") process.exitCode = 1
}

async function cmdTool(name: string, opts: { dir?: string; args?: string }): Promise<void> {
  const projectPath = opts.dir ? requireDir(opts.dir) : process.cwd()
  const { PUBLIC_TOOL_DESCRIPTORS } = await import("../mcp/tool-registry")
  const { validateToolArguments } = await import("../mcp/tool-validation")
  const { createToolHandlers } = await import("../mcp/tool-handlers")
  const descriptor = PUBLIC_TOOL_DESCRIPTORS.find((tool) => tool.name === name)
  if (!descriptor) throw new Error(`unknown public tool ${name}; expected: ${PUBLIC_TOOL_DESCRIPTORS.map((tool) => tool.name).join(", ")}`)
  let args: Record<string, unknown> = {}
  try { args = opts.args ? JSON.parse(opts.args) : {} } catch { throw new Error("--args must be a JSON object") }
  if (!args || Array.isArray(args) || typeof args !== "object") throw new Error("--args must be a JSON object")
  const validated = validateToolArguments(descriptor, args)
  // The MCP door refuses to answer from a missing or uninitialised index; the CLI
  // door must be the same door. Without this a tool can print a clean zero for an
  // unindexed project (the MCP door already refuses). Index-free modes are exempt,
  // read from the descriptor's own declaration.
  if (descriptor.requiresIndex) {
    const validatedArgs = validated as Record<string, unknown>
    const mode = typeof validatedArgs.mode === "string" ? validatedArgs.mode : undefined
    const indexFree = mode !== undefined && (descriptor.indexFreeModes ?? []).includes(mode)
    if (!indexFree) {
      const { BrainDatabase } = await import("../brain/database")
      try {
        await BrainDatabase.getRawInstance(getProjectId(projectPath), { readonly: true })
      } catch (error: any) {
        // P2-6: preserve the declared old-index refusal (DB path, detected
        // schema, missing columns, `bb index --post` remedy). The generic
        // "No index found" wording below is for a genuinely missing index.
        if (error?.code === "BB_SCHEMA_INCOMPATIBLE") throw error
        throw new Error(`No index found for ${projectPath}. Run: bb index "${projectPath}" (or restart bb mcp after indexing).`)
      }
    }
  }
  const handler = createToolHandlers()[name]
  const result = await handler(validated, { projectPath, projectId: getProjectId(projectPath) })
  console.log(result.content.map((item) => item.text).join("\n"))
  if (result.isError) process.exitCode = 1
  // HLTH-009 — THE TOOL DOOR MUST AGREE WITH `bb health` ABOUT THE EXIT CODE.
  //
  // `bb health` derives its exit code from the report's own `healthStatus`
  // (cmdHealth, ~line 1325). This door only looked at `isError`, and `bb_health`
  // deliberately never sets that for a bad VERDICT — `isError` means "the tool
  // could not do its job", and reporting that an index is broken IS its job
  // (handler.ts). So `bb tool bb_health` printed "health: UNHEALTHY" and exited
  // 0, while `bb health` on the same store exited 1. A script gating on the exit
  // code was told the index was fine by a call that had just called it broken.
  //
  // The fix reads the SAME field cmdHealth reads, from the handler's own result,
  // rather than re-deriving a second opinion: one predicate, two doors. Scoped
  // to bb_health because it is the only tool whose payload carries a verdict
  // about the answer's trustworthiness; `undetermined` still exits 0, matching
  // cmdHealth's documented rule.
  if (name === "bb_health" && (result as { healthStatus?: string }).healthStatus === "unhealthy") {
    process.exitCode = 1
  }
}



export async function runCli(argv: string[]): Promise<void> {
  const program = new Command()
  program
    .name("bb")
    .description("Backbencher Brain — evidence is the answer · code intelligence for 50 languages")
    // M33.S1: parity across all three version forms (-V was the only form before).
    .version(BACKBENCHER_BRAIN_VERSION, "-v, --version", "output the version number")
    // M22.W1: one logging story. Workers inherit BB_LOG_LEVEL from the parent
    // (pool-worker.ts only defaults to "error" when the parent sets nothing).
    .option("--verbose", "show diagnostics (debug logs, per-file worker/WASM lines)")
    .option("--quiet", "suppress informational output (warnings/errors only)")
    .hook("preAction", (thisCommand) => {
      // M22.W1: one logging story. Apply the level to this process's logger
      // immediately and publish it through the environment so forked pool
      // workers (which inherit the parent env) honor the same level instead
      // of their hardcoded "error" default.
      const opts = thisCommand.opts()
      if (opts.verbose) {
        process.env.BB_LOG_LEVEL = "debug"
        setLogLevel(LogLevel.DEBUG)
      } else if (opts.quiet) {
        process.env.BB_LOG_LEVEL = "warn"
        setLogLevel(LogLevel.WARN)
      }
    })

  // M33.S2: unknown commands and options get did-you-mean suggestions (commander
  // default) plus an explicit pointer to the help surface instead of a dead end.
  program.showSuggestionAfterError(true)
  program.showHelpAfterError("(run 'bb --help' for a list of commands)")

  // `bb help <unknown>` used to print the TOP-LEVEL usage and exit 0 — the same
  // output as `bb --help`, with nothing saying the command was not found. A user
  // who mistypes a command is told nothing, and a script checking the exit code
  // sees success. Commander's built-in `help` accepts any string, so register our
  // own: commander resolves a user-defined command ahead of the implicit one, and
  // `program.commands` is read-only in this version so it cannot be swapped out.
  program
    .command("help")
    .description("display help for a command, or list all commands")
    // VARIADIC, so `bb help setup show` reaches the subcommand. With a single
    // `[command]` argument commander stopped at "setup" and treated "show" as a
    // stray extra, so the descent below never ran.
    .argument("[command...]", "command to describe; include a subcommand for `bb help <cmd> <sub>` (omit for the command list)")
    .action((commandArg: string[] | undefined) => {
      const parts = (Array.isArray(commandArg) ? commandArg : [commandArg]).filter(Boolean)
      const commandName = parts[0]
      if (!commandName) {
        program.outputHelp()
        return
      }
      const target = program.commands.find((c) => c.name() === commandName)
      if (!target) {
        const known = program.commands.map((c) => c.name()).sort()
        const near = known.filter((n) => n.startsWith(commandName.slice(0, 2)))
        console.error(`bb help: unknown command "${commandName}" — no such command.`)
        if (near.length) console.error(`did you mean: ${near.join(", ")}?`)
        console.error(`known commands: ${known.join(", ")}`)
        process.exitCode = 1
        return
      }
      // `bb help setup show` — the man page documents this form, and `setup show`
      // IS a real subcommand. Without descending, help printed the PARENT's usage
      // ("Usage: bb setup [options] [command]"), which looks like the subcommand
      // does not exist. Follow the space-separated path.
      let cmd: Command = target
      for (const part of parts.slice(1)) {
        const next: Command | undefined = cmd.commands.find((c) => c.name() === part)
        if (!next) {
          const subs = cmd.commands.map((c) => c.name()).sort()
          console.error(`bb help: unknown subcommand "${part}" of "${cmd.name()}" — no such subcommand.`)
          if (subs.length) console.error(`its subcommands: ${subs.join(", ")}`)
          process.exitCode = 1
          return
        }
        cmd = next
      }
      cmd.outputHelp()
    })

  program
    .command("tool")
    .description("run one of the public tools with JSON arguments")
    .argument("<name>", "public tool name, e.g. bb_search or bb_doc")
    .argument("[unexpected...]", "rejected: tool arguments are passed with --args '<json>' so a stray positional is an error, not a silent no-op")
    .option("--dir <dir>", "project directory (default: cwd)")
    .option("--args <json>", "tool arguments as a JSON object", "{}")
    .action(async (name: string, unexpected: string[], opts: any) => {
      if (Array.isArray(unexpected) && unexpected.length > 0) {
        console.error(`✗ unexpected argument(s): ${unexpected.map((a) => JSON.stringify(a)).join(" ")}`)
        console.error(`  Tool arguments are a JSON object: bb tool ${name} --args '{"query":"..."}'`)
        process.exitCode = 1
        return
      }
      await cmdTool(name, opts)
    })

  program
    .command("index")
    .description("index a project (default: current directory)")
    .argument("[dir]", "project directory (default: current directory)")
    .option("--force", "wipe the existing index and rebuild")
    .option("--no-setup", "skip the first-run embedding setup prompt")
    .option("--skip-post-processing", "parse + store only; SKIP relationship resolution/enrichment/gravity/taint/health (derived data goes stale until: bb index --post)")
    .option("--post", "re-run relationship/enrichment/gravity/taint/health phases only — no re-parse (remediation for stale derived data after --changed/--resume/agent edits)")
    .option(
      "--file <path>",
      "reindex a single file's symbols + relationships, relative to <dir> or absolute and must be inside the project (runs a scoped derived-data pass for that file; refuses a missing/outside path)",
    )
    .option("--changed", "reindex only files changed since the last index (runs the bounded derived-data pass for touched files — relationships stay current)")
    .option("--resume", "continue from an interrupted run's checkpoint (incremental: only missing/changed files; runs the bounded derived-data pass)")
    .option("--import <db>", "adopt an existing brain.db file (re-home a moved project's index)")
    .option(
      "--exclude <globs>",
      "skip files matching comma-separated globs during discovery (repeatable); NON-DESTRUCTIVE: files already indexed by an earlier run keep their rows",
      collectList,
      [],
    )
    .option("--concurrency <n>", "worker count for this run (1-64; default max(2, min(cpus-1, 12)))")
    // R10-EXTRA: `--verbose` is declared on the ROOT program (:1245), not on this
    // command, so `bb index --help` never listed the one switch that prints the
    // per-strategy resolution split. The global option still supplies the value —
    // this declaration only makes it discoverable from the command that owns it,
    // and Commander resolves the global flag before the subcommand action.
    .option("--verbose", "show diagnostics, including the per-strategy relationship resolution split")
    .addHelpText("after", `
Examples:
  $ bb index                 # index the current directory
  $ bb index ../my-project   # index another directory
  $ bb index --changed       # reindex only changed files
  $ bb index --resume        # continue an interrupted run from its checkpoint
  $ bb index --file src/a.ts # reindex a single file
  $ bb index --post          # re-run derived phases only (no re-parse)
  $ bb index --force         # wipe and rebuild in place
  $ bb index import --db <path>  # adopt an existing DB for a moved project

Interrupted a run? Re-run with --resume; it re-parses only what is missing or
changed. Nothing to do? --changed costs seconds where a full run costs minutes.
Indexing far slower than expected? Run \`bb status\` for per-phase timings and
\`bb doctor\` to check the worker pool.

Full reference: man bb, or docs/indexing/ in the repository.
`)
    .action(async (dir: string | undefined, opts: any) => {
      // Commander negation: `--no-setup` sets opts.setup = false (default true);
      // translate it to the option cmdIndex reads — the same shape bb search
      // already uses for --no-auto-refresh. The camelCase of the flag name is
      // NOT the key Commander produces: `opts.noSetup` is never set by any parse
      // of `--no-setup`, so reading it left the flag silently inert (measured:
      // the notice printed with AND without the flag, and `opts` was
      // `{setup:false}`). The m30 hook gate passed throughout because it injects
      // HOOK_NO_SETUP directly — it covered the hook, not the CLI wiring. That
      // wiring now has an end-to-end check in script/m30/verify-first-run-hook.ts.
      await cmdIndex(dir, { ...opts, noSetup: opts.setup === false })
    })

  const setupCmd = program
    .command("setup")
    .description("embedding provider setup (API key, model)")
  setupCmd
    .action(async () => {
      const { runEmbeddingWizard } = await import("../setup/embedding-setup")
      if (!process.stdin.isTTY) {
        console.error("✗ bb setup requires an interactive terminal.")
        process.exit(1)
      }
      await runEmbeddingWizard({ input: process.stdin, output: process.stdout })
    })
  setupCmd
    .command("reset")
    .description("remove the saved embedding provider, key and model (keeps the index)")
    .action(async () => {
      const { resetEmbeddingConfig } = await import("../setup/embedding-setup")
      const result = resetEmbeddingConfig()
      if (!result.existed) {
        console.log("no embedding config saved — nothing to reset")
        return
      }
      if (result.removed.length === 0) {
        console.log(`no embedding keys found in ${result.path} — nothing to reset`)
        return
      }
      console.log(`✓ removed ${result.removed.join(", ")} from ${result.path}`)
      console.log("  Run `bb setup` to configure embeddings again, or `bb index --force` to rebuild without them.")
    })
  setupCmd
    .command("show")
    .description("show the embedding configuration (key as fingerprint only)")
    .action(async () => {
      const { describeEmbeddingConfig, renderSetupShow } = await import("../setup/setup-show")
      const state = describeEmbeddingConfig()
      console.log(renderSetupShow(state))
      if (!state.configured) process.exitCode = 1
    })

  program
    .command("doctor")
    .description("diagnose embedding setup and index consistency (read-only)")
    .option("--dir <dir>", "project directory (default: cwd)")
    .option("--fix", "repair permission problems (0600 only; this IS the explicit apply — without it doctor is read-only)")
    .action(async (opts: any) => {
      const { runDoctorChecks, renderDoctorReport, applyDoctorFixes, renderFixPlan } = await import("../setup/doctor")
      const cwd = opts.dir ? requireDir(opts.dir) : process.cwd()
      if (opts.fix) {
        const { plan, applied } = applyDoctorFixes({ cwd, apply: true })
        console.log(renderFixPlan(plan, applied))
        if (plan.refusals.length > 0) process.exitCode = 1
        return
      }
      const report = runDoctorChecks({ cwd, projectId: getProjectId(cwd) })
      console.log(renderDoctorReport(report))
      if (!report.healthy) process.exitCode = 1
    })

  /**
 * Report the upgrade path. bb installs via `npm install -g @backbencher/brain`,
 * so npm owns the files and this command deliberately does NOT replace them —
 * a self-updater would fight the package manager and break on read-only or
 * root-owned global prefixes.
 *
 * It answers the question a user actually has ("is my bb stale, and how do I
 * update it?") and is honest when it cannot: no network is a distinct, named
 * outcome, not a silent "you are up to date".
 */
async function cmdUpgrade(opts: { check?: boolean; to?: string }) {
  const { BACKBENCHER_BRAIN_VERSION: current, PKG_NAME } = await import("../version")
  const range = opts.to ?? "latest"
  const spec = `${PKG_NAME}@${range}`
  console.log(`bb ${current}`)

  // 20s bound: an upgrade check that hangs is worse than one that gives up.
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 20_000)
  let latest: string | null = null
  let registryError: string | null = null
  try {
    // The URL must carry the RANGE, not a hardcoded `/latest`. It did, which made
    // `--to <range>` silently meaningless: `bb upgrade --to 4.17.21` still asked
    // the registry for `@backbencher/brain@latest` and reported 404. A flag that
    // is accepted and ignored is worse than one that is rejected.
    //
    // Endpoint form matters, and was measured rather than assumed:
    //   /<name>/latest        -> 200, the `latest` dist-tag   (a dist-tag ONLY)
    //   /<name>/<version>      -> 404 — npm does NOT serve versions at this path
    //   /<name>                -> 200, full packument with a `versions` map
    //
    // So a concrete version must come from the PACKUMENT, and only a dist-tag can
    // use the short form. `/<name>/<version>` returning 404 was verified against
    // two real packages before choosing this.
    const encoded = encodeURIComponent(range)
    const isDistTag = /^[a-z][a-z0-9._-]*$/i.test(range) && !/^\d/.test(range)
    const encodedName = encodeURIComponent(PKG_NAME)
    const url = isDistTag
      ? `https://registry.npmjs.org/${encodedName}/${encoded}`
      : `https://registry.npmjs.org/${encodedName}`
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { accept: "application/json" },
    })
    if (!res.ok) {
      registryError = `registry returned HTTP ${res.status}`
    } else {
      const body = (await res.json()) as {
        version?: string
        versions?: Record<string, unknown>
        "dist-tags"?: Record<string, string>
      }
      if (isDistTag) {
        // The short form returns the resolved version directly.
        latest = typeof body.version === "string" ? body.version : null
      } else {
        // The packument: resolve a concrete version, or the highest satisfying a
        // range. Deliberately simple — `bb upgrade --to` is for "compare against
        // this release line", not a full semver solver. If the range is not a
        // plain version, fall back to the `latest` dist-tag rather than
        // pretending to have solved a range it did not.
        const exact = body.versions?.[range]
        if (exact) {
          latest = range
        } else {
          const tag = body["dist-tags"]?.latest
          latest = typeof tag === "string" ? tag : null
        }
      }
      if (!latest) registryError = "registry response had no version field"
    }
  } catch (e: any) {
    registryError = e?.name === "AbortError" ? "registry request timed out after 20s" : (e?.message ?? String(e))
  } finally {
    clearTimeout(timer)
  }

  if (!latest) {
    // Say the check did NOT succeed. Reporting "up to date" here would be a
    // claim we cannot support — the whole point of this command is honesty
    // about state, and an unreachable registry means the state is unknown.
    console.log(`could not check for updates: ${registryError}`)
    console.log(`compare manually:  npm view ${spec} version`)
    console.log(`update with:      npm install -g ${spec}`)
    process.exitCode = 1
    return
  }

  if (latest === current) {
    console.log(`✓ up to date (latest published is ${latest})`)
    return
  }

  console.log(`update available: ${current} -> ${latest}`)
  console.log(`update with:      npm install -g ${spec}`)
  if (!opts.check) {
    console.log(`\nthen re-index so the new version's analysis applies:`)
    console.log(`  bb index --changed`)
  }
}

program
    .command("upgrade")
    .description("check for a newer bb and report exactly how to install it")
    .option("--check", "only report whether a newer version exists; change nothing")
    // Deliberately NOT `--version`: commander gives the program-level
    // `-v, --version` precedence, so `bb upgrade --version 1.2.3` printed the
    // installed version and silently ignored the argument. Measured. `--to` reads
    // as "compare up to this" and cannot collide.
    .option("--to <dist-tag-or-range>", "npm dist-tag or version range to compare against (default: latest)")
    .addHelpText(
      "after",
      `
bb is installed with \`npm install -g @backbencher/brain\`, so npm owns the
install and bb does not replace its own files. This command reports the installed
version, the newest published version, and the command to run — it never mutates
an install behind npm's back.

  $ bb upgrade --check    # is there a newer version? (no network writes)
  $ bb upgrade            # same report, plus the exact command to run

After upgrading, re-index:  $ bb index --changed
`,
    )
    .action(async (opts: any) => {
      await cmdUpgrade(opts)
    })

  /**
   * SC-11 — prune dead columns that a LEGACY store still carries.
   *
   * Deliberately a separate command from `bb index`: the columns are removed from the DDL, but
   * `ensureSchema` runs CREATE TABLE IF NOT EXISTS, so a store built before the removal keeps them
   * forever. `ALTER TABLE ... DROP COLUMN` is destructive and was previously declined for three
   * real reasons (SQLite version, blocking index/trigger/view, and never running implicitly). Those
   * are now answered explicitly here, which is why this is opt-in and dry by default.
   */
  program
    .command("prune")
    .description("remove dead columns that a legacy index still carries (dry by default)")
    .option("--apply", "actually drop the columns (without this, nothing is modified)")
    .action(async (opts: any) => {
      const { BrainDatabase } = await import("../brain/database")
      const { pruneDeadColumns } = await import("../brain/schema-prune")
      const pid = getProjectId(process.cwd())
      const raw = await BrainDatabase.getRawInstance(pid)
      const r = pruneDeadColumns(raw, { apply: !!opts.apply })
      console.log(`bb prune — SQLite ${r.sqliteVersion}${r.supported ? "" : " (predates DROP COLUMN)"}`)
      if (r.findings.length === 0) {
        console.log("  nothing to prune: the store carries no dead column")
      }
      for (const f of r.findings) {
        if (!f.present) {
          console.log(`  ✓ ${f.table}.${f.column} — already absent`)
          continue
        }
        if (f.refusal) {
          console.log(`  ✗ ${f.table}.${f.column} — refused: ${f.refusal}`)
          continue
        }
        const state = f.removed ? "pruned" : "would prune"
        console.log(`  ${f.removed ? "✓" : "·"} ${f.table}.${f.column} — ${state} (${f.nonNullRows} non-NULL row(s))`)
      }
      if (!opts.apply) {
        const prunable = r.findings.filter((f) => f.present && !f.refusal).length
        if (prunable > 0) console.log(`\n  nothing was modified. Re-run with --apply to prune ${prunable} column(s).`)
      } else {
        console.log(`\n  pruned ${r.applied} column(s).`)
      }
      if (r.findings.some((f) => f.refusal)) process.exitCode = 1
    })

  program
    .command("stats")
    .description("query index counts anytime: files/symbols/relationships/embeddings (default: cwd)")
    .argument("[dir]", "project directory (default: current directory)")
    .option("--json", "machine-readable JSON output (stable keys for scripts)")
    .action(async (dir: string | undefined, opts: any) => {
      await cmdStats(dir, opts)
    })

  program
    .command("bridges")
    .description("cross-language bridge report: facts/links by mechanism + cluster coverage (default: cwd)")
    .argument("[dir]", "project directory (default: current directory)")
    .option("--json", "machine-readable JSON output (stable keys for scripts)")
    .addHelpText("after", `
Examples:
  $ bb bridges                # bridge census + cluster coverage for the current project
  $ bb bridges --json         # same report as a JSON object
`)
    .action(async (dir: string | undefined, opts: any) => {
      await cmdBridges(dir, opts)
    })

  program
    .command("status")
    .description("show in-flight/last-run index state and per-phase timings (default: cwd)")
    .argument("[dir]", "project directory (default: current directory)")
    .option("--json", "machine-readable JSON output (stable keys for scripts)")
    .action(async (dir: string | undefined, opts: any) => {
      await cmdStatus(dir, opts)
    })

  program
    .command("projects")
    .description("list every indexed project: DB path, size, counts, last index (default: all projects)")
    .option("--sort <field>", "sort by name|size|time", "name")
    .option("--remove <id>", "remove one indexed project by id (reclaims its DB + embeddings)")
    .option("--force", "remove even if that project is currently being indexed")
    .option("--json", "machine-readable JSON output for the project list (stable keys for scripts)")
    .addHelpText("after", `
Examples:
  $ bb projects                # list all indexed projects with DB path + size
  $ bb projects --sort size    # biggest indexes first
  $ bb projects --remove 1a2b3c4d   # reclaim that project's index space
`)
    .action(async (opts: any) => {
      await cmdProjects(opts)
    })

  program
    .command("search")
    .description("search the index (modes: symbols [default], content, symbol, file — parity with the MCP bb_search tool)")
    // OPTIONAL, not required: `--symbol-name` and `--file-path` are documented as
    // OVERRIDING "the positional query", and the help's own example
    // (`bb search --mode symbol --symbol-name handleRequest`) passes no
    // positional at all. With a required argument that example exited 1 with
    // "missing required argument 'query'". The argument is therefore optional
    // and the action below rejects a search that supplies neither.
    .argument("[query]", "query text; in file mode, the file path to print (omit when --symbol-name or --file-path is given)")
    .option("--mode <mode>", "retrieval mode: symbols (default), content, symbol, or file")
    .option("--file-path <path>", "file target for --mode file (overrides the positional query)")
    .option("--symbol-name <name>", "exact symbol name for --mode symbol (overrides the positional query)")
    .option("--dir <dir>", "project directory (default: cwd)")
    .option("--limit <n>", "max results", "15")
    .option("--language <lang>", "filter by language")
    // M43.A2 (#658): the CLI read path auto-refreshes stale files within
    // budget before answering (same decision as the MCP bb_search tool);
    // --no-auto-refresh answers from existing data with the staleness footer.
    .option("--no-auto-refresh", "answer from the existing index with the staleness footer instead of auto-refreshing stale files within budget")
    .addHelpText("after", `\nExamples:\n  $ bb search handleRequest                 # symbol listing (default)\n  $ bb search --mode content "findUser("    # content matches with snippets\n  $ bb search --mode symbol --symbol-name handleRequest\n  $ bb search --mode file src/app.ts        # print an indexed file's content\n  $ bb search --no-auto-refresh query      # never auto-refresh on read\n`)
    .action(async (query: string | undefined, opts: any) => {
      // Commander negation: `--no-auto-refresh` sets opts.autoRefresh = false
      // (default true); translate to the option cmdSearch reads.
      // A search with neither a query nor an override has nothing to look for.
      // Say that rather than issuing a query for `undefined` and reporting "no
      // results" — which reads as "the symbol is absent" when in fact nothing
      // was asked.
      if (!query && !opts.symbolName && !opts.filePath) {
        console.error(
          "bb search: nothing to search for. Pass a query, or --symbol-name <name>, or --file-path <path>.",
        )
        process.exitCode = 1
        return
      }
      await cmdSearch(query as string, { ...opts, noAutoRefresh: opts.autoRefresh === false, limit: parseInt(opts.limit, 10) })
    })

  program
    .command("health")
    .description("index health and freshness")
    .argument("[dir]", "project directory (default: cwd)")
    .option("--refresh", "reindex the project before reporting")
    .option("--force", "force a full in-place reindex (implies --refresh)")
    .option("--no-wait", "do not wait for the refresh to finish")
    .option("--complete", "check freshness for all files (not just a sample)")
    // NO COUNT IN THIS TEXT. It said "12-point" while the battery had grown to 20 checks
    // (measured: 19 scored + 1 informational, `bb health --integrity`), so the help named a
    // number that did not measure what it described — the same defect class as the ETA that
    // excluded the derived half. A hardcoded 20 would drift again on the next check added, so
    // the wording names the battery and lets `bb health --integrity` report the live count.
    .option("--integrity", "run the index integrity check battery (bb health --integrity reports the live check count)")
    .option("--sample-size <n>", "freshness sample size (default: 200)", "200")
    .option("--verbose-config", "show effective embedding config + per-field source (M40.A8)")
    .action(async (dir: string | undefined, opts: any) => {
      await cmdHealth(dir, { ...opts, sampleSize: parseInt(opts.sampleSize, 10) })
    })

  // M50.A3 (#765): guidance an agent host can read on every turn. Generated
  // from the tool registry, so it can never name a tool that does not exist.
  program
    .command("onboard")
    .description("write the bb tools guidance section into <dir>/AGENTS.md (generated from the tool registry)")
    .argument("[dir]", "project directory (default: current directory)")
    .option("--check", "report drift/ghost tool names without writing (exit 1 when not current)")
    .option("--print", "print the generated section to stdout without writing")
    .option("--file <path>", "guide file to write (default: <dir>/AGENTS.md)")
    .addHelpText("after", `
Examples:
  $ bb onboard                # write/refresh AGENTS.md in the current project
  $ bb onboard ../my-project  # same for another directory
  $ bb onboard --check        # CI: fail when the guidance drifted or names a ghost tool
  $ bb onboard --print        # show the generated section
`)
    .action(async (dir: string | undefined, opts: any) => {
      const { onboard, renderOnboardResult } = await import("./onboard")
      const abs = dir ? requireDir(dir) : process.cwd()
      const result = onboard(abs, { check: opts.check === true, print: opts.print === true, file: opts.file })
      console.log(renderOnboardResult(result))
      if (opts.check === true && result.changed) process.exitCode = 1
    })

  program
    .command("mcp")
    .description("start the MCP server over stdio (for Claude Code, Cursor, VS Code…)")
    .option("--dir <dir>", "default project directory (default: cwd)")
    .action(async (opts: any) => {
      const { startMcpServer } = await import("../mcp/server")
      await startMcpServer(opts.dir ? requireDir(opts.dir) : process.cwd())
    })

  // M33.S1: `bb version` subcommand — the documented form (see header comment)
  // that did not exist until now.
  program
    .command("version")
    .description("print the bb version")
    .action(() => {
      console.log(BACKBENCHER_BRAIN_VERSION)
    })

  await program.parseAsync(argv, { from: "user" })
}

// M23.P3: allow running the CLI module directly (bun src/cli/index.ts <args>).
// Without this entry the module only defines runCli, so direct invocation is a
// silent no-op — a real trap for scripts and verifiers.
//
// `import.meta.main` alone is NOT sufficient. It is true under `node file.mjs` and
// under bun, but UNDEFINED under `node --import tsx src/cli/index.ts` (measured:
// tsx loads the entry as a child, so Node does not mark it as main). That made
// `node --import tsx src/cli/index.ts mcp` produce no output at all and exit 13,
// while `node bin/bb mcp` worked — the two entries silently diverged, and only
// agent 6's cli-surface suite compared them.
//
// So: use `import.meta.main` when it is defined, and otherwise fall back to
// comparing the resolved entry path against this module's own path. The second
// test is what covers loaders that do not set `main`.
const isDirectRun = (() => {
  const m = import.meta as unknown as { main?: boolean; url?: string }
  if (typeof m.main === "boolean") return m.main
  try {
    const entry = process.argv[1] ? path.resolve(process.argv[1]) : null
    if (!entry) return false
    const self = fileURLToPath(m.url ?? import.meta.url)
    // BOTH sides go through realpath. On macOS the entry arrives as `/tmp/...`
    // while `import.meta.url` resolves to `/private/tmp/...`, so a plain string
    // compare says "not the entry" and the CLI silently does nothing. Measured,
    // not assumed — the first version of this check failed for exactly that
    // reason and reproduced the bug it was meant to fix.
    const real = (p: string) => {
      try {
        return realpathSync.native(p)
      } catch {
        return p
      }
    }
    return real(entry) === real(self)
  } catch {
    return false
  }
})()

if (isDirectRun) {
  try {
    await runCli(process.argv.slice(2))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`error: ${message}`)
    process.exitCode = 1
  }
}
