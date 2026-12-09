// IDEM-4b: reach a partial index state by SIGKILL (nothing synthetic), then ask the
// honesty question of REAL answers: does bb_health declare it incomplete, and does
// bb_search keep answering from it?
import { spawn, execFileSync } from "node:child_process"
import { findDb } from "./state"
import Database from "better-sqlite3"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const FIX = LANE + "/fixtures/big"
const DATA = LANE + "/bbdata-kill"
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })
const TOTAL = 120
function killIndexAfter(ms: number, force: boolean) {
  return new Promise<{ killed: boolean }>((res) => {
    const args = ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--no-setup"]
    if (force) args.push("--force")
    const c = spawn("npx", args, { cwd: REPO, env: env(), stdio: ["ignore", "pipe", "pipe"], detached: true })
    let killed = false
    const t = setTimeout(() => { killed = true; try { process.kill(-c.pid!, "SIGKILL") } catch { try { c.kill("SIGKILL") } catch {} } }, ms)
    c.stdout!.on("data", () => {}); c.stderr!.on("data", () => {})
    c.on("exit", () => { clearTimeout(t); res({ killed }) }); c.on("error", () => { clearTimeout(t); res({ killed }) })
  })
}
function counts() {
  const db = findDb(DATA); if (!db) return null
  const d = new Database(db, { readonly: true })
  try {
    const n = (t: string) => Number((d.prepare(`SELECT COUNT(*) c FROM ${t}`).get() as any).c)
    let row: any = null
    try { row = d.prepare(`SELECT status, total_files, indexed_files, total_symbols FROM brain_index_status WHERE project_id != '__schema__' LIMIT 1`).get() } catch {}
    return { files: n("brain_file"), symbols: n("brain_symbol"), status: row?.status ?? null, indexedFiles: row?.indexed_files ?? null, totalFiles: row?.total_files ?? null }
  } finally { d.close() }
}
function tool(name: string, args: any) {
  let raw = ""
  try { raw = execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", name, "--dir", FIX, "--args", JSON.stringify(args)], { cwd: REPO, env: env(), encoding: "utf8", timeout: 240000, maxBuffer: 1 << 26 }) }
  catch (e: any) { raw = String(e.stdout ?? "") + String(e.stderr ?? "") }
  return raw
}
const main = async () => {
  // A clean reference build so we know the full-corpus numbers.
  await new Promise<void>((r) => { const c = spawn("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--force", "--no-setup"], { cwd: REPO, env: env(), stdio: ["ignore","pipe","pipe"] }); c.stdout!.on("data",()=>{}); c.stderr!.on("data",()=>{}); c.on("exit",()=>r()) })
  console.log("reference:", JSON.stringify(counts()))
  // Sweep kill points finely to land inside the write window.
  let partial: any = null
  for (const ms of [1000,1500,2000,2500,3000,3500,4000,4500,5000,5500,6000,6500]) {
    await killIndexAfter(ms, true)
    const c = counts()
    const isPartial = c && c.files > 0 && c.files < TOTAL
    console.log(`  kill@${ms}ms -> files=${c?.files}/${TOTAL} symbols=${c?.symbols} status=${c?.status} indexedFiles=${c?.indexedFiles}/${c?.totalFiles}`)
    if (isPartial && !partial) { partial = { ms, c }; break }
  }
  if (!partial) { console.log("\nNO real partial state reproduced in this sweep — reporting honestly."); return }
  console.log(`\n=== REAL partial state from kill@${partial.ms}ms: ${JSON.stringify(partial.c)} ===`)
  const h = tool("bb_health", {})
  console.log("\n--- bb_health ---")
  console.log(h.split("\n").slice(0, 22).map((l) => "  " + l).join("\n"))
  const s = tool("bb_search", { mode: "symbols", query: "f_5_", limit: 3 })
  console.log("\n--- bb_search ---")
  console.log("  " + s.split("\n").slice(0, 6).join("\n  "))
  // put the store back into a good state for later probes
  await new Promise<void>((r) => { const c = spawn("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--force", "--no-setup"], { cwd: REPO, env: env(), stdio: ["ignore","pipe","pipe"] }); c.stdout!.on("data",()=>{}); c.stderr!.on("data",()=>{}); c.on("exit",()=>r()) })
  console.log("\nreference restored:", JSON.stringify(counts()))
}
main()
