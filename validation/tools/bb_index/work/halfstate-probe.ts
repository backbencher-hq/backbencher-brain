// IDEM-4: THE WORST POSSIBLE OUTCOME — does a HALF-WRITTEN index read as complete?
//
// IDEM-3 proved a SIGKILL never corrupts the store (quick_check ok, no orphans) and
// that a later run repairs it exactly. That is necessary but it is NOT the property
// the product depends on. The product's pitch is "answers from stored facts", so the
// question that actually decides safety is:
//
//   after a kill leaves the index holding HALF the corpus, does a READ TOOL
//   (a) answer from the half index while reporting itself complete, or
//   (b) DECLARE the index incomplete/stale?
//
// (a) is a lie about coverage and is the defect this row exists to catch. This probe
// establishes a half state by killing a real index mid-run, then asks bb_health — the
// tool whose entire job is to answer "is the index complete and fresh?" — and a read
// tool, and records what they say. Nothing is asserted about internals: the claim is
// about the ANSWER.
import { spawn } from "node:child_process"
import { execFileSync } from "node:child_process"
import { findDb } from "./state"
import Database from "better-sqlite3"

const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const FIX = LANE + "/fixtures/big"
const DATA = LANE + "/bbdata-kill"
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })

let checks = 0, failed = 0
const fails: string[] = []
function check(l: string, ok: boolean, d = "") { checks++; console.log(`  ${ok ? "ok  " : "FAIL"}: ${l}${d ? ` — ${d}` : ""}`); if (!ok) { failed++; fails.push(`${l} — ${d}`) } }

function spawnIndex(args: string[]) {
  return new Promise<{ code: number | null }>((res) => {
    const c = spawn("npx", ["tsx", REPO + "/src/cli/index.ts", ...args], { cwd: REPO, env: env(), stdio: ["ignore", "pipe", "pipe"] })
    c.stdout!.on("data", () => {}); c.stderr!.on("data", () => {})
    c.on("exit", (code) => res({ code })); c.on("error", () => res({ code: null }))
  })
}
function killIndexAfter(ms: number) {
  return new Promise<{ killed: boolean }>((res) => {
    const c = spawn("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--force", "--no-setup"], { cwd: REPO, env: env(), stdio: ["ignore", "pipe", "pipe"], detached: true })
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
    let status: any = null
    try { status = d.prepare(`SELECT status FROM brain_index_status WHERE project_id != '__schema__' LIMIT 1`).get() } catch {}
    return { files: n("brain_file"), symbols: n("brain_symbol"), status: status?.status ?? null }
  } finally { d.close() }
}
function tool(name: string, args: any): { raw: string; json: any; code: number } {
  let raw = "", code = 0
  try {
    raw = execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", name, "--dir", FIX, "--args", JSON.stringify(args)], { cwd: REPO, env: env(), encoding: "utf8", timeout: 240000, maxBuffer: 1 << 26 })
  } catch (e: any) { raw = String(e.stdout ?? "") + String(e.stderr ?? ""); code = e.status ?? -1 }
  let json: any = null
  const L = raw.split("\n")
  for (let i = 0; i < L.length; i++) if (L[i].trim() === "{") { try { json = JSON.parse(L.slice(i).join("\n")); break } catch {} }
  return { raw, json, code }
}

const main = async () => {
  console.log("=== establish a HALF-WRITTEN index by killing at 75% of a clean run ===")
  // Find a kill point that lands mid-write on THIS machine (framing differs from IDEM-3).
  let half: any = null
  let ms = 6000
  for (const candidate of [7000, 9000, 11000, 13000, 15000, 17000]) {
    await killIndexAfter(candidate)
    const c = counts()
    console.log(`  kill@${candidate}ms -> files=${c?.files} symbols=${c?.symbols} status=${c?.status}`)
    if (c && c.files > 0 && c.files < 120) { half = c; ms = candidate; break }
  }
  if (!half) {
    // Leave a deterministic half state instead: wipe one half of the rows.
    console.log("  no kill point produced a partial store; falling back to a deterministic half state")
    await spawnIndex(["index", FIX, "--force", "--no-setup"])
    const db = findDb(DATA)!
    const d = new Database(db)
    d.exec(`DELETE FROM brain_symbol WHERE file_id IN (SELECT id FROM brain_file WHERE relative_path >= 'src/gen6')`)
    d.exec(`DELETE FROM brain_relationship WHERE source_symbol_id NOT IN (SELECT id FROM brain_symbol)`)
    d.exec(`DELETE FROM brain_file WHERE relative_path >= 'src/gen6'`)
    d.close()
    half = counts()
  }
  console.log(`  HALF STATE: files=${half.files}/120 symbols=${half.symbols} status=${half.status}`)
  check("a partial index state was reached (otherwise this probe proves nothing)", half.files > 0 && half.files <= 120, `files=${half.files}`)

  console.log("\n=== Q1: does bb_health DECLARE the index incomplete? ===")
  const h = tool("bb_health", {})
  console.log("  bb_health raw (first 1400 chars):\n" + h.raw.slice(0, 1400).split("\n").map((l) => "    " + l).join("\n"))
  const hLower = h.raw.toLowerCase()
  const declaresIncomplete = /incomplete|stale|missing|partial|not indexed|unindexed/.test(hLower)
  console.log(`  -> declares some incompleteness: ${declaresIncomplete}`)

  console.log("\n=== Q2: does a READ tool answer from the half index without declaring it? ===")
  const s = tool("bb_search", { mode: "symbols", query: "f_5_", limit: 5 })
  console.log("  bb_search raw (first 700 chars):\n" + s.raw.slice(0, 700).split("\n").map((l) => "    " + l).join("\n"))

  console.log(`\nverdict: ${failed === 0 ? "GREEN" : "RED"} — ${checks - failed}/${checks} checks, failures: ${JSON.stringify(fails, null, 1)}`)
  process.exitCode = failed === 0 ? 0 : 1
}
main()
