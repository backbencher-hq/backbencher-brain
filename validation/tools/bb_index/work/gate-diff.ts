// Reproduce the GATE's exact sequence and report which TABLE'S DIGEST differs, using
// the GATE'S OWN normalisation (volatile columns + nested JSON time keys).
import { readFileSync, writeFileSync, readdirSync, rmSync, mkdirSync, existsSync, createHash } from "node:fs"
import { execFileSync } from "node:child_process"
import path from "node:path"
import Database from "better-sqlite3"
import { createHash as ch } from "node:crypto"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const DATA = LANE + "/bbdata-diff"
const FIX = LANE + "/fixtures/diff"
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })
const dbPath = () => { const root = path.join(DATA, "projects"); return readdirSync(root, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => path.join(root, x.name, "brain.db"))[0] }
const VOL = new Set(["last_modified","time_created","time_updated","last_full_index","last_incremental_index","performance_stats","last_indexed_at","indexed_at","updated_at","created_at","computed_at","generatedAt","embedding_updated_at","last_updated","embedding_vector","embedding_blob"])
const BK = new Set(["brain_index_status","brain_project_meta","brain_project_health","brain_schema_version","brain_analysis_run","brain_analysis_finding","brain_analysis_occurrence"])
const TK = new Set(["inferredAt","inputVersions","generatedAt","at","timestamp","computedAt","updatedAt"])
function norm(v: any): string {
  if (v === null || v === undefined) return "\0null"
  const raw = String(v)
  if (!raw.startsWith("{") && !raw.startsWith("[")) return raw
  try { const w=(x:any):any=> Array.isArray(x)?x.map(w): x&&typeof x==="object"?Object.fromEntries(Object.keys(x).sort().map(k=>[k,TK.has(k)?"<t>":w(x[k])])):x; return JSON.stringify(w(JSON.parse(raw))) } catch { return raw }
}
function digests(): Record<string, string> {
  const d = new Database(dbPath(), { readonly: true })
  try {
    const out: Record<string, string> = {}
    for (const t of (d.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all() as any[]).map(r=>r.name)) {
      if (BK.has(t)) continue
      const cols = (d.prepare(`PRAGMA table_xinfo("${t}")`).all() as any[]).filter(c=>c.hidden!==1).map(c=>c.name).filter((c:string)=>!VOL.has(c)&&c!=="project_id")
      const rows = cols.length ? d.prepare(`SELECT ${cols.map(c=>`"${c}"`).join(",")} FROM "${t}"`).all() as any[] : []
      out[t] = `${rows.length}:` + ch("sha256").update(rows.map(r=>cols.map(c=>norm(r[c])).join("\u0001")).sort().join("\u0002")).digest("hex")
    }
    return out
  } finally { d.close() }
}
const call = (a: any) => execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify(a)], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26 })
if (existsSync(FIX)) rmSync(FIX, { recursive: true }); mkdirSync(FIX + "/src", { recursive: true })
if (existsSync(DATA)) rmSync(DATA, { recursive: true })
writeFileSync(FIX + "/src/one.ts", "export function one(x: number): number {\n  return x + 1\n}\n\nexport function oneCaller(x: number): number {\n  return one(x) * 2\n}\n")
writeFileSync(FIX + "/src/two.ts", "export function two(x: number): number {\n  return x - 1\n}\n")
execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--no-setup"], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore","pipe","pipe"] })
call({ path: "src", mode: "dir" })
call({ path: "src/one.ts", mode: "file" })
const before = digests()
const ONE = readFileSync(FIX + "/src/one.ts", "utf8")
writeFileSync(FIX + "/src/one.ts", ONE.replace("export function oneCaller", "export function extra(): void {}\n\nexport function oneCaller"))
call({ path: "src/one.ts", mode: "file" })
writeFileSync(FIX + "/src/one.ts", ONE)
call({ path: "src/one.ts", mode: "file" })
const after = digests()
console.log("digest differences after edit+revert:")
let n = 0
for (const t of Object.keys(before)) if (before[t] !== after[t]) { n++; console.log(`  ${t}: ${before[t].slice(0,20)} -> ${after[t].slice(0,20)}`) }
console.log(n === 0 ? "  (none)" : `  ${n} tables differ`)
