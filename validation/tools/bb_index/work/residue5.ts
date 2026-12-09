// Is the binding_quality drift a SECOND-run artifact or a permanent state? And does a
// full index reset it? This decides whether it is residue or a legitimate
// re-derivation — the distinction that makes the difference between a defect row and
// a withdrawn filing.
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
function bq() {
  const d = new Database(dbPath(), { readonly: true })
  try { return (d.prepare(`SELECT relationship_type t, target_external te, binding_quality bq, evidence_class ec FROM brain_relationship ORDER BY t, te`).all() as any[]).map((r) => `${r.t}/${r.te}=${r.bq}(${r.ec})`) } finally { d.close() }
}
const call = (a: any) => execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify(a)], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26 })
const full = () => execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--force", "--no-setup"], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore","pipe","pipe"] })
console.log("A cold full index      :", JSON.stringify(bq()))
const ONE = readFileSync(FIX + "/src/one.ts", "utf8")
writeFileSync(FIX + "/src/one.ts", ONE.replace("export function oneCaller", "export function extra(): void {}\n\nexport function oneCaller"))
call({ path: "src/one.ts", mode: "file" })
console.log("after adding a symbol  :", JSON.stringify(bq()))
writeFileSync(FIX + "/src/one.ts", ONE)
call({ path: "src/one.ts", mode: "file" })
console.log("after revert           :", JSON.stringify(bq()))
call({ path: "src/one.ts", mode: "file" })
console.log("after a further no-op  :", JSON.stringify(bq()))
call({ path: ".", mode: "post" })
console.log("after mode:post        :", JSON.stringify(bq()))
full()
console.log("after a FULL reindex   :", JSON.stringify(bq()))
// And: does simply REPARSING an unchanged-content file (touch) also move it?
const { utimesSync } = await import("node:fs")
utimesSync(FIX + "/src/one.ts", new Date(Date.now() - 5000), new Date(Date.now() - 5000))
call({ path: "src/one.ts", mode: "file" })
console.log("after a mtime-touch reindex (same bytes):", JSON.stringify(bq()))
full()
console.log("restored by full index :", JSON.stringify(bq()))
