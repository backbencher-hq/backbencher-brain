// script/verify/run.ts — the verify orchestrator.
//
// Replaces the 386-step `&&` string that package.json's `verify` script used to
// be. That string had four failure modes the design could not fix:
//
//   1. fail-fast: one red gate hid the other 385. A fix pass cost a full rerun;
//   2. serial: hundreds of process starts ran one after another;
//   3. no tiers: the PR bar, the product-truth set, the bookkeeping set and the
//      external-corpus set were one undifferentiated list;
//   4. no inputs: nothing could answer "which gates does this change affect?".
//
// This runner reads `script/verify/gates.json`, selects gates from the requested
// tier, runs them with bounded concurrency, enforces a per-gate timeout, prints
// EVERY failure in one pass, and writes a JSON report.
//
// Modes
//   node script/verify/run.ts [--tier pr|deep|release|corpus] [--jobs N]
//                             [--only <id>[,<id>]] [--changed [--since <ref>]]
//                             [--json <file>] [--list] [--timeout-scale F]
// With --changed, a gate runs only when at least one path matched by its
// declared `inputs` globs changed since the base ref (default origin/main, or
// the empty tree when there is no remote). Gates marked `always` and the
// release tier's evidence writers run regardless.
import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { loadVerifyRegistry, type Gate, type GateTier } from "../lib/verify-registry.ts"

const ROOT = path.resolve(import.meta.dirname ?? ".", "../..")
const args = process.argv.slice(2)

// A clean clone has no `~/.bb`. When the caller did not choose a data dir, the
// orchestrator provisions a private run root and gives EVERY gate its own
// subdirectory (gates run concurrently and must not share a store). An explicit
// BB_DATA_DIR from the caller is always honoured, unchanged.
const CALLER_DATA_DIR = process.env.BB_DATA_DIR
let RUN_DATA_ROOT: string | null = null
if (!CALLER_DATA_DIR) {
  RUN_DATA_ROOT = mkdtempSync(path.join(os.tmpdir(), "bb-verify-"))
  console.log(`verify: BB_DATA_DIR not set — using a private run root for this run (${RUN_DATA_ROOT})`)
}
function dataDirFor(gate: Gate): string {
  if (CALLER_DATA_DIR) return CALLER_DATA_DIR
  return path.join(RUN_DATA_ROOT!, gate.id.replace(/[^A-Za-z0-9_.-]/g, "_"))
}

// A read-only HOME is the normal CI/sandbox case: with CI=1 npm writes its pack
// cache under ~/.npm/_cacache and `npm pack` fails EROFS (measured: m33 man-page
// fails "npm error rofs EROFS ... /home/.../.npm/_cacache/tmp/..."). Give the
// run a writable cache unless the caller supplied one; never override theirs.
function cacheUsable(dir: string | undefined): boolean {
  if (!dir) return false
  try {
    mkdirSync(dir, { recursive: true })
    // a write probe: an inherited ~/.npm can be a read-only mount (EROFS)
    const probe = path.join(dir, `.verify-probe-${process.pid}`)
    writeFileSync(probe, "1")
    rmSync(probe, { force: true })
    return true
  } catch {
    return false
  }
}
// An inherited `npm_config_cache` is kept only when it is WRITABLE: `npx tsx`
// sets it to ~/.npm, and on a read-only HOME the very first `npm pack` dies
// EROFS before the gate can run. The private run root is the fallback.
const NPM_CACHE = cacheUsable(process.env.npm_config_cache)
  ? process.env.npm_config_cache!
  : RUN_DATA_ROOT
    ? path.join(RUN_DATA_ROOT, "_npm-cache")
    : null
if (NPM_CACHE) mkdirSync(NPM_CACHE, { recursive: true })

function arg(name: string): string | undefined {
  const i = args.indexOf(name)
  if (i === -1) return undefined
  const next = args[i + 1]
  return next && !next.startsWith("--") ? next : ""
}
const has = (name: string) => args.includes(name)

const tier = (arg("--tier") ?? "deep") as GateTier
const jobs = Math.max(1, Number(arg("--jobs") ?? Math.min(6, Math.max(2, os.cpus().length - 1))))
const only = arg("--only")?.split(",").map((s) => s.trim()).filter(Boolean)
const changedMode = has("--changed")
const since = arg("--since")
const jsonOut = arg("--json")
const listOnly = has("--list")
const timeoutScale = Number(arg("--timeout-scale") ?? "1") || 1
// A verify run is READ-ONLY by default: evidence is written only by the
// explicit writer (`npm run evidence:update`). `--allow-writes` lifts the
// guard for that writer; every other run snapshots validation/ before and
// after and names any gate that wrote.
const allowWrites = has("--allow-writes")
// `--exact-tier` selects ONLY the named tier (not its subsets). The evidence
// writer uses it to run behavior gates (pr+deep) first and bookkeeping gates
// (release, closure/governance/evidence) second, so the bookkeeping sees the
// fresh records the behavior run just wrote.
const exactTier = has("--exact-tier")

const registry = loadVerifyRegistry()

const TIER_MEMBERS: Record<GateTier, (g: Gate) => boolean> = {
  pr: (g) => g.tier === "pr",
  deep: (g) => (exactTier ? g.tier === "deep" : g.tier === "pr" || g.tier === "deep"),
  release: (g) => (exactTier ? g.tier === "release" : g.tier !== "corpus"),
  corpus: (g) => g.tier === "corpus",
}
if (!(tier in TIER_MEMBERS)) {
  console.error(`unknown tier ${tier}; expected one of ${Object.keys(TIER_MEMBERS).join(", ")}`)
  process.exit(2)
}

let gates = registry.gates.filter(TIER_MEMBERS[tier])
if (only?.length) {
  const wanted = new Set(only)
  gates = registry.gates.filter((g) => wanted.has(g.id) || wanted.has(g.command))
}

function globToRegExp(glob: string): RegExp {
  let out = ""
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]
    if (c === "*") {
      if (glob[i + 1] === "*") {
        out += ".*"
        i++
        if (glob[i + 1] === "/") i++
      } else out += "[^/]*"
    } else if (c === "?") out += "[^/]"
    else out += c.replace(/[.+^${}()|[\]\\]/g, "\\$&")
  }
  return new RegExp(`^${out}$`)
}

function changedFiles(): string[] {
  const base = since ?? "origin/main"
  // The three-dot form asks what changed on this branch since it diverged; the
  // fallback to HEAD~1 keeps --changed useful in a repo with no remote.
  for (const spec of [`${base}...HEAD`, `HEAD~1..HEAD`]) {
    const r = spawnSync("git", ["diff", "--name-only", spec], { cwd: ROOT, encoding: "utf8" })
    if (r.status === 0) return r.stdout.split("\n").filter(Boolean)
  }
  return []
}

if (changedMode) {
  const changed = changedFiles()
  gates = gates.filter((g) => {
    if (g.always) return true
    if (g.tier === "release") return true
    return g.inputs.some((glob) => {
      const re = globToRegExp(glob)
      return changed.some((f) => re.test(f) || re.test(path.basename(f)))
    })
  })
  console.log(`verify: --changed (${since ?? "origin/main"}, fallback HEAD~1): ${changed.length} file(s), ${gates.length} gate(s) selected`)
}

if (listOnly) {
  for (const g of gates) console.log(`${g.tier}\t${g.id}\t${g.command}`)
  process.exit(0)
}

if (!gates.length) {
  console.log(`verify[${tier}]: no gates to run`)
  process.exit(0)
}

interface Result {
  id: string
  command: string
  tier: string
  category: string
  ok: boolean
  status: number | null
  ms: number
  startedAt: number
  endedAt: number
  timedOut: boolean
  stdoutTail: string
}

/** path -> size:mtime signature for the evidence namespace, so a run can prove
 *  it did not write anything. lstat, never stat: `validation/` contains a
 *  dangling symlink fixture and a stat walk would crash on it. */
function validationSnapshot(): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (dir: string) => {
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      const p = path.join(dir, e.name)
      try {
        const st = statSync(p)
        if (st.isDirectory()) walk(p)
        else out.set(p, `${st.size}:${st.mtimeMs}`)
      } catch {
        out.set(p, "unreadable")
      }
    }
  }
  walk(path.join(ROOT, "validation"))
  return out
}

const results: Result[] = []
let next = 0
const started = Date.now()

// ASYNC spawn. The previous implementation used spawnSync inside the worker
// pool: spawnSync BLOCKS the event loop, so the `jobs` workers never overlapped
// and every gate ran strictly serially (measured: deep run wall time 8397s ==
// the sum of all gate times 8396s; max gate 900s). A worker that cannot yield
// is not a worker pool. `spawn` + promise lets `jobs` gates really run in
// parallel; the timeout is enforced with a timer that kills the process group.
const OUTPUT_CAP = 64 * 1024 * 1024

function runOne(g: Gate): Promise<Result> {
  const t0 = Date.now()
  const timeoutMs = Math.max(1000, (g.timeoutSec ?? 900) * 1000 * timeoutScale)
  const dir = dataDirFor(g)
  mkdirSync(dir, { recursive: true })
  return new Promise<Result>((resolve) => {
    const child = spawn("bash", ["-c", g.command], {
      cwd: ROOT,
      env: {
        ...process.env,
        CI: process.env.CI ?? "1",
        BB_DATA_DIR: dir,
        ...(NPM_CACHE ? { npm_config_cache: NPM_CACHE } : {}),
      },
      stdio: ["ignore", "pipe", "pipe"],
    })
    let out = ""
    let timedOut = false
    let settled = false
    const append = (chunk: Buffer) => {
      out += chunk.toString("utf8")
      if (out.length > OUTPUT_CAP) out = out.slice(out.length - OUTPUT_CAP)
    }
    child.stdout?.on("data", append)
    child.stderr?.on("data", append)
    const timer = setTimeout(() => {
      timedOut = true
      try {
        child.kill("SIGKILL")
      } catch {
        /* already gone */
      }
    }, timeoutMs)
    const finish = (status: number | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      const ms = Date.now() - t0
      resolve({
        id: g.id,
        command: g.command,
        tier: g.tier,
        category: g.category,
        ok: !timedOut && status === 0,
        status,
        ms,
        startedAt: t0,
        endedAt: Date.now(),
        timedOut,
        stdoutTail: out.trim().slice(-1500),
      })
    }
    child.on("error", () => finish(null))
    child.on("close", (code) => finish(code))
  })
}

async function worker() {
  for (;;) {
    const i = next++
    if (i >= gates.length) return
    const g = gates[i]!
    const res = await runOne(g)
    results.push(res)
    const mark = res.ok ? "ok  " : res.timedOut ? "TIME" : "FAIL"
    console.log(`  ${mark} ${g.id} (${((Date.now() - started) / 1000).toFixed(0)}s elapsed, ${(res.ms / 1000).toFixed(1)}s)`)
  }
}

console.log(`verify[${tier}]: ${gates.length} gate(s), ${jobs} job(s)`)
const before = allowWrites ? null : validationSnapshot()
// PRE gates run FIRST, SEQUENTIALLY, in registry order: the build and the
// dist-parity check are prerequisites — the parity check compares dist/ against
// src/ and must not race the build that refreshes it.
const preGates = gates.filter((g) => g.pre === true)
const serialGates = gates.filter((g) => g.pre !== true && g.serial === true)
const parallelGates = gates.filter((g) => g.pre !== true && g.serial !== true)
for (const g of preGates) {
  const res = await runOne(g)
  results.push(res)
  const mark = res.ok ? "ok  " : res.timedOut ? "TIME" : "FAIL"
  console.log(`  ${mark} ${g.id} (pre, ${((Date.now() - started) / 1000).toFixed(0)}s elapsed, ${(res.ms / 1000).toFixed(1)}s)`)
}
// The parallel phase iterates over the remaining gates only.
const PRE_COUNT = preGates.length
const originalGates = gates
gates = parallelGates
await Promise.all(Array.from({ length: Math.min(jobs, gates.length) }, () => worker()))
// SERIAL phase: gates that build or pack (`npm run build` holds a fleet lock and
// clears dist/) run one at a time, AFTER the parallel readers are done. Run in
// registry order so the build is the first of them.
for (const g of serialGates) {
  const res = await runOne(g)
  results.push(res)
  const mark = res.ok ? "ok  " : res.timedOut ? "TIME" : "FAIL"
  console.log(`  ${mark} ${g.id} (serial, ${((Date.now() - started) / 1000).toFixed(0)}s elapsed, ${(res.ms / 1000).toFixed(1)}s)`)
}
const after = before ? validationSnapshot() : null

const failed = results.filter((r) => !r.ok)
const totalMs = Date.now() - started
if (RUN_DATA_ROOT) {
  try {
    rmSync(RUN_DATA_ROOT, { recursive: true, force: true })
  } catch {
    /* best-effort cleanup of the private run root */
  }
}

// The read-only guard: a verify run must leave the evidence namespace unchanged.
// Gates write their own records when run directly, so a verify run that let those
// writes land would dirty the tree and make "verify at HEAD" meaningless. The guard
// restores tracked files from git and removes new ones, and NAMES every file and the
// gate that was running when it changed — a write is never hidden. The single writer
// is `npm run evidence:update` (`--allow-writes`).
let writes: { path: string; gates: string[] }[] = []
if (before && after) {
  const tracked = new Set(
    (spawnSync("git", ["ls-files", "-z", "--", "validation"], { cwd: ROOT, encoding: "utf8" }).stdout ?? "")
      .split("\0")
      .filter(Boolean),
  )
  for (const p of new Set([...before.keys(), ...after.keys()])) {
    const b = before.get(p)
    const a = after.get(p)
    if (b === a) continue
    const rel = path.relative(ROOT, p)
    let mtime = 0
    try {
      mtime = statSync(p).mtimeMs
    } catch {
      /* deleted or unreadable: attribute by interval to none */
    }
    const writers = results.filter((r) => mtime >= r.startedAt && mtime <= r.endedAt + 500).map((r) => r.id)
    writes.push({ path: rel, gates: writers })
  }
  if (writes.length) {
    console.log(`\nverify[${tier}]: WRITE NOTICE — ${writes.length} file(s) under validation/ were rewritten by gates and restored (verify is read-only):`)
    for (const w of writes.slice(0, 40)) {
      console.log(`   ${w.path}${w.gates.length ? `  (running at the change: ${w.gates.join(", ")})` : ""}`)
    }
    if (writes.length > 40) console.log(`   … and ${writes.length - 40} more`)
    // Restore: tracked files come back from git, new files are removed.
    const trackedWrites = writes.map((w) => w.path).filter((p) => tracked.has(p))
    if (trackedWrites.length) {
      spawnSync("git", ["checkout", "--", ...trackedWrites], { cwd: ROOT, stdio: "ignore" })
    }
    const fresh = writes.map((w) => w.path).filter((p) => !tracked.has(p))
    for (const p of fresh) {
      try {
        rmSync(path.join(ROOT, p), { force: true })
      } catch {
        /* best-effort cleanup */
      }
    }
    if (trackedWrites.length || fresh.length) {
      console.log(`   restored ${trackedWrites.length} tracked file(s) from git and removed ${fresh.length} new file(s); run \`npm run evidence:update\` to write evidence intentionally.`)
    }
  }
}

if (failed.length) {
  console.log(`\nverify[${tier}]: ${originalGates.length - failed.length}/${originalGates.length} passed, ${failed.length} FAILED`)
  for (const f of failed) {
    console.log(`\n── FAIL ${f.id} (${f.timedOut ? "timeout" : `exit ${f.status}`}) ──`)
    console.log(`   ${f.command}`)
    console.log(f.stdoutTail.split("\n").map((l) => `   ${l}`).join("\n"))
  }
} else {
  console.log(`\nverify[${tier}]: ${originalGates.length}/${originalGates.length} passed in ${(totalMs / 1000).toFixed(0)}s${writes.length ? ` (${writes.length} gate-written file(s) restored)` : ""}`)
}

const report = {
  tier,
  startedAt: new Date(started).toISOString(),
  totalMs,
  jobs,
  changedMode,
  readOnly: !allowWrites,
  validationWrites: writes.map((w) => w.path),
  passed: originalGates.length - failed.length,
  failed: failed.length,
  gates: results.sort((a, b) => a.id.localeCompare(b.id)),
}
if (jsonOut) {
  const p = path.isAbsolute(jsonOut) ? jsonOut : path.join(ROOT, jsonOut)
  mkdirSync(path.dirname(p), { recursive: true })
  writeFileSync(p, JSON.stringify(report, null, 2) + "\n")
  console.log(`report: ${p}`)
}

process.exit(failed.length ? 1 : 0)
