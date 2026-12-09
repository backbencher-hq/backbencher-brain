// Find WHICH content differs after an edit+revert cycle. No guessing.
import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync, readdirSync } from "node:fs"
import path from "node:path"
import Database from "better-sqlite3"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const FIX = REPO + "/validation/tools/bb_index/fixtures/gate"
const DATA = REPO + "/validation/tools/bb_index/bbdata-gate"
process.env.BB_DATA_DIR = DATA; process.env.BB_NO_AUTO_REFRESH = "1"
function dbPath() { const root = path.join(DATA, "projects"); const d = readdirSync(root, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => path.join(root, x.name, "brain.db")); return d[0] }
const VOL = new Set(["last_modified","time_created","time_updated","last_full_index","last_incremental_index","performance_stats","last_indexed_at","indexed_at","updated_at","created_at","computed_at","generatedAt","embedding_updated_at","last_updated","embedding_vector","embedding_blob"])
const BK = new Set(["brain_index_status","brain_project_meta","brain_project_health","brain_schema_version","brain_analysis_run","brain_analysis_finding","brain_analysis_occurrence"])
const TK = new Set(["inferredAt","inputVersions","generatedAt","at","timestamp","computedAt","updatedAt"])
function norm(v: any): string { if (v === null || v === undefined) return "\0null"; const r = String(v); if (!r.startsWith("{") && !r.startsWith("[")) return r; try { const w = (x: any): any => { if (Array.isArray(x)) return x.map(w); if (x && typeof x === "object") { const o: any = {}; for (const k of Object.keys(x).sort()) o[k] = TK.has(k) ? "<t>" : w(x[k]); return o } return x }; return JSON.stringify(w(JSON.parse(r))) } catch { return r } }
function dump() {
  const d = new Database(dbPath(), { readonly: true })
  const out: Record<string, Map<string, string>> = {}
  for (const t of (d.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all() as any[]).map((r) => r.name)) {
    if (BK.has(t)) continue
    const cols = (d.prepare(`PRAGMA table_xinfo("${t}")`).all() as any[]).filter((c) => c.hidden !== 1).map((c) => c.name).filter((c) => !VOL.has(c))
    const rows = cols.length ? d.prepare(`SELECT ${cols.map((c) => `"${c}"`).join(",")} FROM "${t}"`).all() as any[] : []
    const m = new Map<string, string>()
    for (const r of rows) m.set(String(r.id ?? JSON.stringify(r).slice(0, 40)), cols.map((c) => norm(r[c])).join("|"))
    out[t] = m
  }
  d.close(); return out
}
const call = (a: any) => execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify(a)], { cwd: REPO, env: process.env as any, encoding: "utf8", maxBuffer: 1 << 26 })
call({ path: "src", mode: "dir" })
const before = dump()
const ONE = readFileSync(FIX + "/src/one.ts", "utf8")
writeFileSync(FIX + "/src/one.ts", ONE.replace("export function oneCaller", "export function extra(): void {}\n\nexport function oneCaller"))
call({ path: "src/one.ts", mode: "file" })
writeFileSync(FIX + "/src/one.ts", ONE)
call({ path: "src/one.ts", mode: "file" })
const after = dump()
for (const t of Object.keys(after)) {
  const a = before[t], b = after[t]
  const keys = new Set([...a.keys(), ...b.keys()])
  const diffs: string[] = []
  for (const k of keys) { if (a.get(k) !== b.get(k)) diffs.push(k) }
  if (diffs.length) {
    console.log(`\n${t}: ${diffs.length} differing of ${keys.size}`)
    for (const k of diffs.slice(0, 4)) {
      const av = a.get(k) ?? "(absent)", bv = b.get(k) ?? "(absent)"
      if (av === bv) continue
      const ap = av.split("|"), bp = bv.split("|")
      const idx = ap.findIndex((x, i) => x !== bp[i])
      console.log(`  ${k}`)
      console.log(`    A=${JSON.stringify(ap[idx])?.slice(0,220)}`)
      console.log(`    B=${JSON.stringify(bp[idx])?.slice(0,220)}`)
    }
  }
}
