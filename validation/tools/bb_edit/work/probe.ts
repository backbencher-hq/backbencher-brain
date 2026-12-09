// Shared probe harness for the bb_edit lane.
// Every probe in this lane runs a real bb_edit call through the production path
// against a fixture under validation/tools/bb_edit/fixtures/, with BB_DATA_DIR
// pointed into the workspace. Nothing here may ever name this checkout, SampleApp
// or bettercap: a write tool tested against a shared tree destroys other agents'
// uncommitted work.
//
// It shells out to `npx tsx src/cli/index.ts tool bb_edit` because that is the
// same door a caller uses (the handler + engine + descriptor validation), and it
// separates stdout from stderr so a stray [INFO] log line can never be parsed as
// the answer.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const REPO = path.resolve(HERE, "../../../..")
export const LANE = path.join(REPO, "validation/tools/bb_edit")
export const FX = path.join(LANE, "fixtures")
export const DATA = path.join(LANE, "bbdata")

export type EditAnswer = {
  /** parsed JSON answer, or null when stdout held no JSON at all */
  json: any
  /** raw stdout, for the "no JSON" failure shape */
  stdout: string
  stderr: string
  /** process exit code; the CLI exits 1 on a refusal answer */
  code: number
  /** how many attempts the call took (1 = first try); recorded, never hidden */
  attempts: number
}

export function env(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  return { ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1", ...extra }
}

/**
 * A transpile/parse crash in a file OUTSIDE this lane is another agent writing in
 * the shared checkout at that moment, not a result about bb_edit — retrying is the
 * correct response and is recorded in `attempts`. A crash inside this lane's files
 * is never retried: that is our own bug and must surface.
 */
function isForeignTranspileCrash(stderr: string): boolean {
  if (!/TransformError|SyntaxError|ERR_MODULE_NOT_FOUND|ENOENT: no such file/.test(stderr)) return false
  const ours = /validation\/tools\/bb_edit|src\/intelligence\/edit|src\/mcp\/tools\/bb_edit/.test(stderr)
  return !ours
}

function runOnce(fixture: string, args: unknown): EditAnswer {
  const cwd = path.join(FX, fixture)
  let stdout = ""
  let stderr = ""
  let code = 0
  try {
    stdout = execFileSync(
      "npx",
      ["tsx", path.join(REPO, "src/cli/index.ts"), "tool", "bb_edit", "--dir", cwd, "--args", JSON.stringify(args)],
      { cwd: REPO, env: env(), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 240_000, maxBuffer: 64 * 1024 * 1024 },
    )
  } catch (e: any) {
    stdout = String(e?.stdout ?? "")
    stderr = String(e?.stderr ?? "")
    code = typeof e?.status === "number" ? e.status : -1
  }
  // The CLI prints `[brain] …` progress lines to stdout BEFORE the tool result, so
  // the answer is the JSON object at the first line that is exactly `{`. Anything
  // before it is progress, not the answer.
  let json: any = null
  const lines = stdout.split("\n")
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() !== "{") continue
    try {
      json = JSON.parse(lines.slice(i).join("\n"))
      break
    } catch {
      /* not the answer object; keep looking */
    }
  }
  return { json, stdout, stderr, code, attempts: 1 }
}

/** Run one bb_edit call. `fixture` is a directory name under fixtures/. */
export function edit(fixture: string, args: unknown, maxAttempts = 4): EditAnswer {
  let last = runOnce(fixture, args)
  for (let i = 2; i <= maxAttempts; i++) {
    if (last.json !== null) break
    if (!isForeignTranspileCrash(last.stderr)) break
    execFileSync("sleep", ["8"])
    last = runOnce(fixture, args)
    last.attempts = i
  }
  return last
}

/** Index a fixture into the lane-local data dir. */
export function indexFixture(fixture: string): { ok: boolean; out: string } {
  const cwd = path.join(FX, fixture)
  try {
    const out = execFileSync("npx", ["tsx", path.join(REPO, "src/cli/index.ts"), "index", cwd, "--no-setup"], {
      cwd: REPO,
      env: env(),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 600_000,
      maxBuffer: 64 * 1024 * 1024,
    })
    return { ok: true, out }
  } catch (e: any) {
    return { ok: false, out: String(e?.stdout ?? "") + String(e?.stderr ?? "") }
  }
}

export function sha256(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex")
}

/** sha256 of every file under a fixture, keyed by project-relative path. */
export function treeHashes(fixture: string): Record<string, string> {
  const root = path.join(FX, fixture)
  const out: Record<string, string> = {}
  const walk = (dir: string): void => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name)
      if (ent.isDirectory()) {
        if (ent.name === "node_modules" || ent.name === ".git") continue
        walk(full)
      } else if (ent.isFile()) {
        out[path.relative(root, full)] = sha256(full)
      }
    }
  }
  if (existsSync(root)) walk(root)
  return out
}

export function diffHashes(a: Record<string, string>, b: Record<string, string>): { added: string[]; removed: string[]; changed: string[] } {
  const added = Object.keys(b).filter((k) => !(k in a))
  const removed = Object.keys(a).filter((k) => !(k in b))
  const changed = Object.keys(a).filter((k) => k in b && a[k] !== b[k])
  return { added, removed, changed }
}

// ── tiny assertion surface so every probe prints a verdict ──────────────────
/**
 * bb_edit has TWO refusal shapes and a caller sees whichever the layer produced:
 *   1. ENGINE refusal  — JSON on stdout, `{ok:false, error, rolledBack, envelope}`,
 *      `refusedBeforeWriting` on a plan-stage refusal.
 *   2. BOUNDARY refusal — the per-mode option table rejects the call BEFORE the
 *      engine exists: `error: bb_edit batch entry 1: update mode does not accept:
 *      newName …` on STDERR, empty stdout, exit 1.
 * Both name what was refused; only shape 1 can carry an envelope. Every probe must
 * therefore look at stderr too, or it will read a correct refusal as "no answer".
 */
export function refusalText(a: EditAnswer): string {
  if (a.json && typeof a.json.error === "string") return a.json.error
  return a.stderr.trim()
}

export function isRefused(a: EditAnswer): boolean {
  return a.code !== 0 || a.json?.ok === false
}

export type Check = { name: string; ok: boolean; detail: string }
export class Probe {
  readonly checks: Check[] = []
  constructor(readonly title: string) {}
  check(name: string, ok: boolean, detail = ""): void {
    this.checks.push({ name, ok, detail })
    if (!ok) console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`)
  }
  eq(name: string, got: unknown, want: unknown): void {
    const ok = JSON.stringify(got) === JSON.stringify(want)
    this.check(name, ok, ok ? "" : `got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
  }
  verdict(): number {
    const failed = this.checks.filter((c) => !c.ok)
    console.log(
      JSON.stringify(
        { title: this.title, verdict: failed.length === 0 ? "GREEN" : "RED", passed: this.checks.length - failed.length, checks: this.checks.length, failures: failed },
        null,
        2,
      ),
    )
    return failed.length === 0 ? 0 : 1
  }
}
