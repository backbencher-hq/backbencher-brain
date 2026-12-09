// Pin the mechanism: on the degraded rows, is target_symbol_id already BOUND?
// If yes, the r2 resolver (which only touches `target_symbol_id IS NULL`) can never
// re-stamp the basis — that explains the loss without any new rule being needed.
import { readFileSync, writeFileSync, readdirSync, utimesSync } from "node:fs"
import { execFileSync } from "node:child_process"
import path from "node:path"
import Database from "better-sqlite3"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const FIX = LANE + "/fixtures/conv"
const DATA = LANE + "/bbdata-conv"
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })
const dbPath = () => { const root = path.join(DATA, "projects"); return readdirSync(root, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => path.join(root, x.name, "brain.db"))[0] }
function show(label: string) {
  const d = new Database(dbPath(), { readonly: true })
  try {
    const rows = d.prepare(`SELECT relationship_type t, target_external te, target_symbol_id tsid, target_external tex, binding_quality bq, json_extract(metadata,'$.bindingBasis') basis FROM brain_relationship ORDER BY t, te`).all() as any[]
    console.log(`\n${label}`)
    for (const r of rows) console.log(`   ${String(r.t).padEnd(11)} ${String(r.te).padEnd(12)} bound=${r.tsid ? "YES" : "NO "} bq=${String(r.bq).padEnd(4)} basis=${r.basis ?? "MISSING"}`)
  } finally { d.close() }
}
const call = (a: any) => execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify(a)], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26 })
const full = () => execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--force", "--no-setup"], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore","pipe","pipe"] })
full(); show("A full")
utimesSync(FIX + "/src/one.ts", new Date(Date.now() - 5000), new Date(Date.now() - 5000))
call({ path: "src/one.ts", mode: "file" })
show("B after mtime-touch incremental (identical bytes)")
