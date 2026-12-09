// Is the row pre-bound at PARSE time (the eager insert) or by a deferred arm?
import { readdirSync, rmSync, existsSync, utimesSync } from "node:fs"
import { execFileSync } from "node:child_process"
import path from "node:path"
import Database from "better-sqlite3"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const FIX = LANE + "/fixtures/conv"
const D1 = LANE + "/bbdata-eager1"
if (existsSync(D1)) rmSync(D1, { recursive: true })
const env = (d: string) => ({ ...process.env, BB_DATA_DIR: d, BB_NO_AUTO_REFRESH: "1" })
const dbOf = (d: string) => { const root = path.join(d, "projects"); return readdirSync(root, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => path.join(root, x.name, "brain.db"))[0] }
const show = (d: string, label: string) => {
  const db = new Database(dbOf(d), { readonly: true })
  try {
    const rows = db.prepare(`SELECT relationship_type t, target_external te, target_symbol_id ts, json_extract(metadata,'$.bindingBasis') b FROM brain_relationship ORDER BY t, te`).all() as any[]
    console.log(label)
    for (const r of rows) console.log(`   ${String(r.t).padEnd(11)} ${String(r.te).padEnd(12)} bound=${r.ts?"Y":"N"} basis=${r.b ?? "MISSING"}`)
  } finally { db.close() }
}
// Parse + store ONLY, no derived phases. If rows are already bound here, the eager
// insert did it and the deferred arms never see them.
execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--skip-post-processing", "--no-setup"], { cwd: REPO, env: env(D1) as any, encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore","pipe","pipe"] })
show(D1, "A. parse+store ONLY (--skip-post-processing):")
