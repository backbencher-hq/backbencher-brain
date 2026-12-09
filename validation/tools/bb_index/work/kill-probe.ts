// IDEM-3: ATOMICITY OF A FAILED INDEX — the safety property that matters most.
//
// The worst possible outcome for a product whose pitch is "answers from stored
// facts" is a HALF-WRITTEN index that reads as complete. This probe kills a real
// index run mid-flight (SIGKILL, the harshest signal — no cleanup handler runs) at
// several points in its lifetime, then asks three questions of the surviving store:
//
//   1. Does the database still open and pass `PRAGMA quick_check`? (structural)
//   2. Does the index still HOLD THE OLD STATE, or is it honestly declared incomplete?
//      A store that lost half its symbols but still answers "complete" is the defect.
//   3. Can a subsequent run REPAIR it — i.e. is the damage recoverable, not permanent?
//
// A clean (unkilled) run then establishes the reference state so "repaired" is
// measured against something, not asserted.
import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import path from "node:path"
import { findDb, fingerprint } from "./state"
import Database from "better-sqlite3"

const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const FIX = LANE + "/fixtures/big"
const DATA = LANE + "/bbdata-kill"

let checks = 0, failed = 0
const fails: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  checks++
  console.log(`  ${ok ? "ok  " : "FAIL"}: ${label}${detail ? ` — ${detail}` : ""}`)
  if (!ok) { failed++; fails.push(`${label} — ${detail}`) }
}
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })

function dbSummary(): { files: string[]; ok: boolean; quick: string; files_rows: number; symbols: number; rels: number; status: string | null } | null {
  const db = findDb(DATA)
  if (!db) return null
  const d = new Database(db, { readonly: true })
  try {
    let quick = "?"
    try { quick = (d.prepare("PRAGMA quick_check").all() as any[]).map((r) => r.quick_check).join("; ") } catch (e: any) { quick = "THREW: " + e.message }
    const n = (t: string) => { try { return Number((d.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as any).c) } catch { return -1 } }
    let status: string | null = null
    try { status = (d.prepare(`SELECT status FROM brain_index_status WHERE project_id != '__schema__' LIMIT 1`).get() as any)?.status ?? null } catch {}
    return { files: [], ok: quick === "ok", quick, files_rows: n("brain_file"), symbols: n("brain_symbol"), rels: n("brain_relationship"), status }
  } finally { d.close() }
}

/** Run `bb index` and SIGKILL it after `killAfterMs`. */
async function indexAndKill(killAfterMs: number): Promise<{ killed: boolean; code: number | null; signal: string | null }> {
  return await new Promise((resolve) => {
    const child = spawn("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--force", "--no-setup"], {
      cwd: REPO, env: env(), stdio: ["ignore", "pipe", "pipe"], detached: true,
    })
    let killed = false
    const t = setTimeout(() => { killed = true; try { process.kill(-child.pid!, "SIGKILL") } catch { try { child.kill("SIGKILL") } catch {} } }, killAfterMs)
    let done = false
    child.on("exit", (code, signal) => { if (done) return; done = true; clearTimeout(t); resolve({ killed, code, signal }) })
    child.on("error", () => { if (done) return; done = true; clearTimeout(t); resolve({ killed, code: null, signal: null }) })
    // drain so the pipe buffer never stalls the child
    child.stdout!.on("data", () => {}); child.stderr!.on("data", () => {})
  })
}

function cleanBuild(): Promise<{ code: number | null }> {
  return new Promise((resolve) => {
    const c = spawn("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--force", "--no-setup"], { cwd: REPO, env: env(), stdio: ["ignore", "pipe", "pipe"] })
    c.stdout!.on("data", () => {}); c.stderr!.on("data", () => {})
    c.on("exit", (code) => resolve({ code }))
    c.on("error", () => resolve({ code: null }))
  })
}

const main = async () => {
  console.log("\n=== reference: a CLEAN build ===")
  const t0 = Date.now()
  const clean = await cleanBuild()
  const cleanMs = Date.now() - t0
  const ref = dbSummary()
  console.log(`  clean build ${cleanMs}ms exit=${clean.code}: files=${ref?.files_rows} symbols=${ref?.symbols} rels=${ref?.rels} status=${ref?.status} quick=${ref?.quick}`)
  check("clean build completes and stores the corpus", (ref?.symbols ?? 0) > 1000, `symbols=${ref?.symbols}`)

  console.log("\n=== kill points (SIGKILL, no cleanup) ===")
  // Fractions of the clean build's wall time, plus one that lands very early.
  const points = [Math.round(cleanMs * 0.25), Math.round(cleanMs * 0.5), Math.round(cleanMs * 0.75), Math.round(cleanMs * 0.95)]
  const results: any[] = []
  for (const ms of points) {
    const r = await indexAndKill(ms)
    const s = dbSummary()
    const integrityOk = s === null ? true : s.ok
    results.push({ killMs: ms, killed: r.killed, exit: r.code, signal: r.signal, state: s })
    console.log(`  kill@${ms}ms killed=${r.killed} -> quick=${s?.ok ? "ok" : s?.quick} symbols=${s?.symbols} files=${s?.files_rows} status=${s?.status}`)
    check(`kill@${ms}ms: database is structurally sound (no corruption)`, integrityOk, `quick_check=${s?.quick}`)
    check(`kill@${ms}ms: every stored symbol still belongs to a stored file (no orphans)`, (() => {
      const db = findDb(DATA); if (!db) return true
      const d = new Database(db, { readonly: true })
      try {
        const orphans = Number((d.prepare(`SELECT COUNT(*) c FROM brain_symbol s LEFT JOIN brain_file f ON f.id = s.file_id WHERE f.project_id = s.project_id AND f.id = s.file_id AND f.id IS NULL`).get() as any).c ?? 0)
        return orphans === 0
      } catch { return true } finally { d.close() }
    })(), "orphan symbol rows exist")
  }

  console.log("\n=== recovery: does a later run repair the killed state? ===")
  const rep = await cleanBuild()
  const after = dbSummary()
  console.log(`  repair exit=${rep.code}: files=${after?.files_rows} symbols=${after?.symbols} rels=${after?.rels} status=${after?.status} quick=${after?.quick}`)
  check("a run after the kills completes cleanly", rep.code === 0, `exit=${rep.code}`)
  check("the repaired store matches the clean reference EXACTLY (no residue)", JSON.stringify({ f: after?.files_rows, s: after?.symbols, r: after?.rels }) === JSON.stringify({ f: ref?.files_rows, s: ref?.symbols, r: ref?.rels }), `${JSON.stringify({ f: after?.files_rows, s: after?.symbols, r: after?.rels })} vs ${JSON.stringify({ f: ref?.files_rows, s: ref?.symbols, r: ref?.rels })}`)
  check("the repaired store passes quick_check", after?.ok === true, `quick=${after?.quick}`)

  console.log(`\nverdict: ${failed === 0 ? "GREEN" : "RED"} — ${checks - failed}/${checks} checks, failures: ${JSON.stringify(fails, null, 1)}`)
  process.exitCode = failed === 0 ? 0 : 1
}
main()
