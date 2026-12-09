// Reproduce the GATE's exact convergence scenario in isolation and diff rows by a
// NATURAL key (target_external+relationship_type), because row ids embed the LINE
// NUMBER — and an inserted declaration shifts lines, so an id-keyed diff reports a
// "change" that is really the same row renumbered.
import { readFileSync, writeFileSync, readdirSync, rmSync, mkdirSync, existsSync } from "node:fs"
import { execFileSync } from "node:child_process"
import path from "node:path"
import Database from "better-sqlite3"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const FIX = LANE + "/fixtures/conv"
const DATA = LANE + "/bbdata-conv"
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })
const dbPath = () => { const root = path.join(DATA, "projects"); return readdirSync(root, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => path.join(root, x.name, "brain.db"))[0] }
function dump() {
  const d = new Database(dbPath(), { readonly: true })
  const out: Record<string, Map<string, string>> = {}
  for (const t of ["brain_symbol", "brain_relationship", "brain_file", "brain_import", "brain_taint_flow", "brain_security_flow", "brain_annotation", "brain_semantic_embedding"]) {
    let cols: string[] = []
    try { cols = (d.prepare(`PRAGMA table_xinfo("${t}")`).all() as any[]).filter((c) => c.hidden !== 1).map((c) => c.name) } catch { continue }
    const skip = new Set(["last_modified","time_created","time_updated","performance_stats","last_updated","embedding_vector","embedding_blob","project_id"])
    cols = cols.filter((c) => !skip.has(c))
    let rows: any[] = []
    try { rows = d.prepare(`SELECT ${cols.map((c) => `"${c}"`).join(",")} FROM "${t}"`).all() as any[] } catch { continue }
    const m = new Map<string, string>()
    for (const r of rows) {
      // NATURAL key: drop the line-number tail from ids so a renumber is not a "change".
      const key = t === "brain_symbol" ? `${r.name}`
        : t === "brain_relationship" ? `${r.relationship_type}|${r.target_external ?? r.target_symbol_id}`.replace(/:\d+$/, "")
        : t === "brain_semantic_embedding" ? `${r.entity_id}`.replace(/:\d+:embed$/, "")
        : `${r.id ?? r.relative_path ?? JSON.stringify(r)}`
      m.set(key, cols.filter((c) => c !== "id" && c !== "line_start" && c !== "line_end" && c !== "byte_start" && c !== "byte_end" && c !== "line_number").map((c) => String(r[c] === null ? "\0null" : r[c])).join("|"))
    }
    out[t] = m
  }
  d.close(); return out
}
const call = (a: any) => execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify(a)], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26 })
if (existsSync(FIX)) rmSync(FIX, { recursive: true }); mkdirSync(FIX + "/src", { recursive: true })
if (existsSync(DATA)) rmSync(DATA, { recursive: true })
const ONE = "export function one(x: number): number {\n  return x + 1\n}\n\nexport function oneCaller(x: number): number {\n  return one(x) * 2\n}\n"
writeFileSync(FIX + "/src/one.ts", ONE)
writeFileSync(FIX + "/src/two.ts", "export function two(x: number): number {\n  return x - 1\n}\n")
execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--no-setup"], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore","pipe","pipe"] })
call({ path: "src", mode: "dir" })
const before = dump()
writeFileSync(FIX + "/src/one.ts", ONE.replace("export function oneCaller", "export function extra(): void {}\n\nexport function oneCaller"))
call({ path: "src/one.ts", mode: "file" })
writeFileSync(FIX + "/src/one.ts", ONE)
call({ path: "src/one.ts", mode: "file" })
const after = dump()
let any = false
for (const t of Object.keys(after)) {
  const a = before[t] ?? new Map(), b = after[t]
  const keys = new Set([...a.keys(), ...b.keys()])
  const d: string[] = []
  for (const k of keys) if (a.get(k) !== b.get(k)) d.push(k)
  if (d.length) { any = true; console.log(`\n${t}: ${d.length} differing of ${keys.size}`) }
  for (const k of d) {
    const av = a.get(k) ?? "(absent)", bv = b.get(k) ?? "(absent)"
    console.log(`  key=${k}`)
    if (av === bv) continue
    const ap = av.split("|"), bp = bv.split("|")
    const i = ap.findIndex((x, j) => x !== bp[j])
    if (i >= 0) console.log(`    BEFORE=${JSON.stringify(ap[i])}\n    AFTER =${JSON.stringify(bp[i])}`)
    else console.log(`    BEFORE=${JSON.stringify(av)}\n    AFTER =${JSON.stringify(bv)}`)
  }
}
if (!any) console.log("\nCONVERGED: no natural-key content difference after edit+revert.")
