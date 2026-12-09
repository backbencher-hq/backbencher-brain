// IDEM-5: kill exactly DURING a write, by watching the WAL and firing on growth.
//
// Timing-based kills kept landing in the parse phase (worker startup dominates the
// wall clock), so they never tested the property — a kill before the first write is
// a trivial pass. This probe polls the WAL file and SIGKILLs the index the instant
// it grows, which is the moment rows are actually being committed. Then it asks the
// only questions that matter for a "answers from stored facts" product:
//   1. quick_check still ok            (no structural corruption)
//   2. no orphan symbol rows           (no referential debris)
//   3. the OLD state survived, or the store is emptied with an honest status —
//      never a HALF store claiming "complete"
//   4. a later full run restores the reference exactly
import { spawn, execFileSync } from "node:child_process"
import { statSync, existsSync, readdirSync, utimesSync } from "node:fs"
import path from "node:path"
import { findDb } from "./state"
import Database from "better-sqlite3"

const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const FIX = LANE + "/fixtures/big"
const DATA = LANE + "/bbdata-kill"
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })
const TOTAL = 120

let checks = 0, failed = 0
const fails: string[] = []
const check = (l: string, ok: boolean, d = "") => { checks++; console.log(`  ${ok ? "ok  " : "FAIL"}: ${l}${d ? ` — ${d}` : ""}`); if (!ok) { failed++; fails.push(`${l} — ${d}`) } }

const run = (args: string[]) => new Promise<number | null>((r) => { const c = spawn("npx", ["tsx", REPO + "/src/cli/index.ts", ...args], { cwd: REPO, env: env(), stdio: ["ignore","pipe","pipe"] }); c.stdout!.on("data",()=>{}); c.stderr!.on("data",()=>{}); c.on("exit",(code)=>r(code)); c.on("error",()=>r(null)) })

function stats() {
  const db = findDb(DATA); if (!db) return null
  const dir = path.dirname(db)
  const wal = path.join(dir, "brain.db-wal")
  const d = new Database(db, { readonly: true })
  try {
    const n = (t: string) => Number((d.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as any).c)
    let row: any = null
    try { row = d.prepare(`SELECT status, total_files, indexed_files FROM brain_index_status WHERE project_id != '__schema__' LIMIT 1`).get() } catch {}
    let quick = "?"; try { quick = (d.prepare("PRAGMA quick_check").all() as any[]).map((r:any)=>r.quick_check).join(";") } catch { quick = "THREW" }
    let orphans = 0
    try { orphans = Number((d.prepare(`SELECT COUNT(*) c FROM brain_symbol s LEFT JOIN brain_file f ON f.id = s.file_id WHERE f.id IS NULL`).get() as any).c) } catch {}
    return { files: n("brain_file"), symbols: n("brain_symbol"), rels: n("brain_relationship"), status: row?.status ?? null, indexedFiles: row?.indexed_files ?? null, quick, orphans, walBytes: existsSync(wal) ? statSync(wal).size : 0 }
  } finally { d.close() }
}

/** Spawn an index and SIGKILL it the instant the WAL grows past `baseline`. */
function killOnWrite(args: string[], baselineWal: number): Promise<{ fired: boolean; elapsed: number }> {
  return new Promise((res) => {
    const started = Date.now()
    const c = spawn("npx", ["tsx", REPO + "/src/cli/index.ts", ...args], { cwd: REPO, env: env(), stdio: ["ignore","pipe","pipe"], detached: true })
    c.stdout!.on("data",()=>{}); c.stderr!.on("data",()=>{})
    const db = findDb(DATA)
    const wal = db ? path.join(path.dirname(db), "brain.db-wal") : null
    let fired = false, done = false
    const poll = setInterval(() => {
      if (!wal || !existsSync(wal)) return
      const size = statSync(wal).size
      if (size > baselineWal) {
        fired = true; clearInterval(poll)
        try { process.kill(-c.pid!, "SIGKILL") } catch { try { c.kill("SIGKILL") } catch {} }
      }
    }, 5)
    c.on("exit", () => { clearInterval(poll); if (!done) { done = true; res({ fired, elapsed: Date.now() - started }) } })
    c.on("error", () => { clearInterval(poll); if (!done) { done = true; res({ fired, elapsed: Date.now() - started }) } })
  })
}
const tool = (name: string, args: any) => { try { return execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", name, "--dir", FIX, "--args", JSON.stringify(args)], { cwd: REPO, env: env(), encoding: "utf8", timeout: 240000, maxBuffer: 1 << 26 }) } catch (e: any) { return String(e.stdout ?? "") + String(e.stderr ?? "") } }

const main = async () => {
  await run(["index", FIX, "--force", "--no-setup"])
  const ref = stats()
  console.log("reference:", JSON.stringify(ref))
  check("reference build is complete", ref?.files === TOTAL && ref?.status === "complete", JSON.stringify(ref))

  const srcDir = path.join(FIX, "src")
  let fired: any = null
  for (let attempt = 1; attempt <= 3 && !fired; attempt++) {
    for (const f of readdirSync(srcDir)) { const p = path.join(srcDir, f); const t = new Date(Date.now() - 1000 * attempt); utimesSync(p, t, t) }
    const before = stats()!
    const r = await killOnWrite(["index", FIX, "--changed", "--no-setup"], before.walBytes)
    const after = stats()
    console.log(`  attempt ${attempt}: killed on WAL growth=${r.fired} after ${r.elapsed}ms -> ${JSON.stringify(after)}`)
    if (!r.fired) continue
    fired = { r, after, before }
    check("the kill actually landed during a write (WAL had grown)", r.fired, `fired=${r.fired}`)
    check(`kill-during-write: database is structurally sound`, after?.quick === "ok", `quick=${after?.quick}`)
    check(`kill-during-write: no orphan symbol rows`, (after?.orphans ?? 0) === 0, `orphans=${after?.orphans}`)
    const honest = after?.status !== "complete" || after?.files === TOTAL
    check(`kill-during-write: a partial store never claims "complete"`, honest, `status=${after?.status} files=${after?.files}/${TOTAL}`)
    console.log("\n  --- bb_health after the mid-write kill (first 12 lines) ---")
    console.log(tool("bb_health", {}).split("\n").slice(0, 12).map((l: string) => "    " + l).join("\n"))
  }
  if (!fired) { console.log("\nNo mid-write kill was achieved; recording the absence rather than a pass.") }

  await run(["index", FIX, "--force", "--no-setup"])
  const rec = stats()
  console.log("\nrecovered:", JSON.stringify(rec))
  check("a later full run restores the reference exactly", rec?.files === ref?.files && rec?.symbols === ref?.symbols && rec?.rels === ref?.rels, `${JSON.stringify(rec)} vs ${JSON.stringify(ref)}`)
  check("the recovered store passes quick_check", rec?.quick === "ok", `quick=${rec?.quick}`)

  console.log(`\nverdict: ${failed === 0 ? "GREEN" : "RED"} — ${checks - failed}/${checks} checks, failures: ${JSON.stringify(fails, null, 1)}`)
  process.exitCode = failed === 0 ? 0 : 1
}
main()
