// IDEM-4c: the REAL reachable partial state, and what the tool then CLAIMS.
// IDEM-3 observed a kill at ~15.9s of a ~21s --force run leaving 60/120 files and
// status=null. This probe reproduces that window and records, for the state left
// behind: (a) the stored brain_index_status row, (b) bb_health's verdict, and
// (c) whether bb_search answers out of the partial store. Then it proves recovery.
import { spawn, execFileSync } from "node:child_process"
import { findDb } from "./state"
import Database from "better-sqlite3"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const FIX = LANE + "/fixtures/big"
const DATA = LANE + "/bbdata-kill"
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })
const TOTAL = 120
const runIndex = () => new Promise<void>((r) => { const c = spawn("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--force", "--no-setup"], { cwd: REPO, env: env(), stdio: ["ignore","pipe","pipe"] }); c.stdout!.on("data",()=>{}); c.stderr!.on("data",()=>{}); c.on("exit",()=>r()) })
const killAfter = (ms: number) => new Promise<boolean>((res) => {
  const c = spawn("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--force", "--no-setup"], { cwd: REPO, env: env(), stdio: ["ignore","pipe","pipe"], detached: true })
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
    let quick = "?"; try { quick = (d.prepare("PRAGMA quick_check").all() as any[]).map((r:any)=>r.quick_check).join(";") } catch (e:any) { quick = "THREW" }
    return { files: n("brain_file"), symbols: n("brain_symbol"), status: row?.status ?? null, indexedFiles: row?.indexed_files ?? null, totalFiles: row?.total_files ?? null, quick }
  } finally { d.close() }
}
function tool(name: string, args: any) {
  try { return execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", name, "--dir", FIX, "--args", JSON.stringify(args)], { cwd: REPO, env: env(), encoding: "utf8", timeout: 240000, maxBuffer: 1 << 26 }) }
  catch (e: any) { return String(e.stdout ?? "") + String(e.stderr ?? "") }
}
const main = async () => {
  await runIndex()
  console.log("reference:", JSON.stringify(counts()))
  let partial: any = null
  for (const ms of [12000, 14000, 15000, 16000, 17000, 18000, 19000]) {
    await killAfter(ms)
    const c = counts()
    console.log(`  kill@${ms}ms -> files=${c?.files}/${TOTAL} symbols=${c?.symbols} status=${c?.status} stored=${c?.indexedFiles}/${c?.totalFiles} quick=${c?.quick}`)
    if (c && c.files > 0 && c.files < TOTAL) { partial = { ms, c }; break }
    if (c && c.files === 0) { console.log("    (wipe window: old state fully gone, status=" + c.status + ")"); }
  }
  if (!partial) { console.log("\nNo partial state reproduced; nothing to assert. Reporting absence, not a pass."); await runIndex(); return }
  console.log(`\n=== PARTIAL STATE from kill@${partial.ms}ms ===`)
  console.log("  stored:", JSON.stringify(partial.c))
  const h = tool("bb_health", {})
  console.log("\n--- bb_health (first 18 lines) ---")
  console.log(h.split("\n").slice(0, 18).map((l: string) => "  " + l).join("\n"))
  const s = tool("bb_search", { mode: "symbols", query: "gen9", limit: 3 })
  console.log("\n--- bb_search for a file that should exist ---")
  console.log("  " + s.split("\n").slice(0, 5).join("\n  "))
  console.log("\n--- recovery ---")
  await runIndex()
  console.log("  after a full run:", JSON.stringify(counts()))
}
main()
