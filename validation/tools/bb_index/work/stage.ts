// WHERE does the basis disappear? Isolate the parse+store stage from the derived stage
// using `--skip-post-processing`, which parses and stores but runs no derived phase.
import { readdirSync, utimesSync, rmSync, existsSync } from "node:fs"
import { execFileSync } from "node:child_process"
import path from "node:path"
import Database from "better-sqlite3"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const FIX = LANE + "/fixtures/conv"
const DATA = LANE + "/bbdata-stage"
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })
const dbPath = () => { const root = path.join(DATA, "projects"); return readdirSync(root, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => path.join(root, x.name, "brain.db"))[0] }
const show = (label: string) => {
  const d = new Database(dbPath(), { readonly: true })
  try {
    const rows = d.prepare(`SELECT relationship_type t, target_external te, target_symbol_id tsid, json_extract(metadata,'$.bindingBasis') b, binding_quality bq FROM brain_relationship ORDER BY t, te`).all() as any[]
    console.log(`${label}`)
    for (const r of rows) console.log(`   ${String(r.t).padEnd(11)} ${String(r.te).padEnd(12)} bound=${r.tsid ? "Y" : "N"} bq=${String(r.bq).padEnd(4)} basis=${r.b ?? "MISSING"}`)
  } finally { d.close() }
}
if (existsSync(DATA)) rmSync(DATA, { recursive: true })
execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--no-setup"], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore","pipe","pipe"] })
show("A. full index (all phases)")
// Now: touch one file, reindex it with the tool, and look at the state.
utimesSync(FIX + "/src/one.ts", new Date(Date.now() - 5000), new Date(Date.now() - 5000))
execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify({ path: "src/one.ts", mode: "file" })], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26 })
show("\nB. after incremental reindex of one TOUCHED file")
// Does a second incremental run change anything further?
execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify({ path: "src/one.ts", mode: "file" })], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26 })
show("\nC. after a SECOND incremental (no-op) — does it recover?")
