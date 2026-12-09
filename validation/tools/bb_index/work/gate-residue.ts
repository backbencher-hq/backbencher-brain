// Replay the GATE's exact sequence, then diff every content column row-by-row to name
// what still fails to converge.
import { readFileSync, writeFileSync, readdirSync, rmSync, mkdirSync, existsSync } from "node:fs"
import { execFileSync } from "node:child_process"
import path from "node:path"
import Database from "better-sqlite3"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
process.env.BB_DATA_DIR = process.env.BB_INDEX_GATE_DATA ?? path.join(LANE, "bbdata-gate")
process.env.BB_NO_AUTO_REFRESH = "1"
const DATA = process.env.BB_DATA_DIR!
const FIX = path.join(LANE, "fixtures/gate")
const dbPath = () => { const root = path.join(DATA, "projects"); return readdirSync(root, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => path.join(root, x.name, "brain.db"))[0] }
const VOL = new Set(["last_modified","time_created","time_updated","performance_stats","last_updated","embedding_vector","embedding_blob","last_full_index","last_incremental_index","updated_at","created_at","computed_at","generatedAt","embedding_updated_at","last_indexed_at","indexed_at"])
const BK = new Set(["brain_index_status","brain_project_meta","brain_project_health","brain_schema_version","brain_analysis_run","brain_analysis_finding","brain_analysis_occurrence"])
function snapshot() {
  const d = new Database(dbPath(), { readonly: true })
  const out: Record<string, any[]> = {}
  try {
    for (const t of (d.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all() as any[]).map((r) => r.name)) {
      if (BK.has(t)) continue
      const cols = (d.prepare(`PRAGMA table_xinfo("${t}")`).all() as any[]).filter((c) => c.hidden !== 1).map((c) => c.name).filter((c: string) => !VOL.has(c))
      if (cols.length === 0) continue
      out[t] = d.prepare(`SELECT ${cols.map((c) => `"${c}"`).join(",")} FROM "${t}"`).all() as any[]
      ;(out as any)[t + "__cols"] = cols
    }
  } finally { d.close() }
  return out
}
function diff(a: any, b: any) {
  for (const t of Object.keys(a)) {
    if (t.endsWith("__cols")) continue
    const cols: string[] = a[t + "__cols"]
    const key = (r: any) => cols.includes("id") ? r.id : JSON.stringify(cols.map((c) => r[c]))
    const am = new Map(a[t].map((r: any) => [key(r), r]))
    const bm = new Map(b[t].map((r: any) => [key(r), r]))
    const onlyA = [...am.keys()].filter((k) => !bm.has(k))
    const onlyB = [...bm.keys()].filter((k) => !am.has(k))
    let changed = 0
    for (const k of am.keys()) {
      const x = am.get(k), y = bm.get(k)
      if (!y) continue
      const d2 = cols.filter((c) => String(x[c]) !== String(y[c]))
      if (d2.length) { changed++; if (changed <= 3) console.log(`\n  ${t} row ${String(k).slice(-60)}\n${d2.map((c) => `     ${c}: ${JSON.stringify(x[c])} -> ${JSON.stringify(y[c])}`).join("\n")}`) }
    }
    if (onlyA.length || onlyB.length || changed) console.log(`  ${t}: onlyBefore=${onlyA.length} onlyAfter=${onlyB.length} changed=${changed}`)
  }
}
const call = (a: any) => execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify(a)], { cwd: REPO, env: process.env as any, encoding: "utf8", maxBuffer: 1 << 26 })
// Replay the gate: index, settle, snapshot, edit, reindex, revert, reindex
execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--no-setup"], { cwd: REPO, env: process.env as any, encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore","pipe","pipe"] })
call({ path: "src", mode: "dir" })
call({ path: "src/one.ts", mode: "file" })
const before = snapshot()
const ONE = readFileSync(FIX + "/src/one.ts", "utf8")
writeFileSync(FIX + "/src/one.ts", ONE.replace("export function oneCaller", "export function extra(): void {}\n\nexport function oneCaller"))
call({ path: "src/one.ts", mode: "file" })
writeFileSync(FIX + "/src/one.ts", ONE)
call({ path: "src/one.ts", mode: "file" })
const after = snapshot()
console.log("=== content differences after edit+revert ===")
diff(before, after)
