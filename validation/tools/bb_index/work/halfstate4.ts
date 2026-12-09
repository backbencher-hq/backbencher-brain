// IDEM-4d: the REACHABLE partial state, on the path bb_index actually uses.
//
// `--force` wipes first, so a kill there leaves either the old state or an empty
// store with status=null — both honest. The incremental path (what bb_index calls)
// re-parses a set of files and re-derives inside ONE lock scope. A kill there can
// leave the store holding a SUBSET with the PREVIOUS run's `status:"complete"` row
// still in place — which is the genuinely dangerous shape, because a reader would
// see "complete" over a store that is missing files.
//
// This probe: build a clean reference, touch half the files, run the incremental
// reindex, SIGKILL it mid-flight, then ask (a) the stored status row, (b) bb_health,
// and (c) whether the file count came back to the reference.
import { spawn, execFileSync } from "node:child_process"
import { readdirSync, utimesSync, statSync } from "node:fs"
import path from "node:path"
import { findDb } from "./state"
import Database from "better-sqlite3"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const FIX = LANE + "/fixtures/big"
const DATA = LANE + "/bbdata-kill"
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })
const TOTAL = 120
const run = (args: string[]) => new Promise<number | null>((r) => { const c = spawn("npx", ["tsx", REPO + "/src/cli/index.ts", ...args], { cwd: REPO, env: env(), stdio: ["ignore","pipe","pipe"] }); c.stdout!.on("data",()=>{}); c.stderr!.on("data",()=>{}); c.on("exit",(code)=>r(code)) })
const kill = (args: string[], ms: number) => new Promise<boolean>((res) => {
  const c = spawn("npx", ["tsx", REPO + "/src/cli/index.ts", ...args], { cwd: REPO, env: env(), stdio: ["ignore","pipe","pipe"], detached: true })
  let killed = false
  const t = setTimeout(() => { killed = true; try { process.kill(-c.pid!, "SIGKILL") } catch { try { c.kill("SIGKILL") } catch {} } }, ms)
  c.stdout!.on("data",()=>{}); c.stderr!.on("data",()=>{})
  c.on("exit", () => { clearTimeout(t); res(killed) }); c.on("error", () => { clearTimeout(t); res(killed) })
})
function counts() {
  const db = findDb(DATA); if (!db) return null
  const d = new Database(db, { readonly: true })
  try {
    const n = (t: string) => Number((d.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as any).c)
    let row: any = null
    try { row = d.prepare(`SELECT status, total_files, indexed_files, total_symbols FROM brain_index_status WHERE project_id != '__schema__' LIMIT 1`).get() } catch {}
    let quick = "?"; try { quick = (d.prepare("PRAGMA quick_check").all() as any[]).map((r:any)=>r.quick_check).join(";") } catch { quick = "THREW" }
    return { files: n("brain_file"), symbols: n("brain_symbol"), rels: n("brain_relationship"), status: row?.status ?? null, indexedFiles: row?.indexed_files ?? null, totalFiles: row?.total_files ?? null, quick }
  } finally { d.close() }
}
function tool(name: string, args: any) {
  try { return execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", name, "--dir", FIX, "--args", JSON.stringify(args)], { cwd: REPO, env: env(), encoding: "utf8", timeout: 240000, maxBuffer: 1 << 26 }) }
  catch (e: any) { return String(e.stdout ?? "") + String(e.stderr ?? "") }
}
const main = async () => {
  await run(["index", FIX, "--force", "--no-setup"])
  const ref = counts()
  console.log("reference:", JSON.stringify(ref))
  // Touch every file so the incremental run has real work.
  const srcDir = path.join(FIX, "src")
  for (const f of readdirSync(srcDir)) { const p = path.join(srcDir, f); const t = new Date(Date.now() - 1000); utimesSync(p, t, t) }
  console.log("touched", readdirSync(srcDir).length, "files; starting incremental kill sweep")
  let partial: any = null
  for (const ms of [1200,1600,2000,2400,2800,3200,3600,4000,4500,5000]) {
    for (const f of readdirSync(srcDir)) { const p = path.join(srcDir, f); const t = new Date(Date.now() - 1000); utimesSync(p, t, t) }
    await kill(["index", FIX, "--changed", "--no-setup"], ms)
    const c = counts()
    const bad = c && c.status === "complete" && c.files < TOTAL
    console.log(`  kill@${ms}ms -> files=${c?.files}/${TOTAL} symbols=${c?.symbols} rels=${c?.rels} status=${c?.status} stored=${c?.indexedFiles}/${c?.totalFiles} quick=${c?.quick}${bad ? "   <-- COMPLETE OVER A PARTIAL STORE" : ""}`)
    if (bad && !partial) { partial = { ms, c }; break }
  }
  if (!partial) {
    console.log("\nNo 'complete over a partial store' state was reachable in this sweep — recorded as an absence, not a pass.")
    await run(["index", FIX, "--force", "--no-setup"])
    console.log("reference restored:", JSON.stringify(counts()))
    return
  }
  console.log(`\n=== PARTIAL-WITH-COMPLETE from kill@${partial.ms}ms ===`, JSON.stringify(partial.c))
  const h = tool("bb_health", {})
  console.log("\n--- bb_health (first 16 lines) ---")
  console.log(h.split("\n").slice(0, 16).map((l: string) => "  " + l).join("\n"))
  await run(["index", FIX, "--force", "--no-setup"])
  console.log("\nrecovered:", JSON.stringify(counts()))
}
main()
