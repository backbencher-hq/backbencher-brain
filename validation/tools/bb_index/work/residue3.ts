// Is the file-level `exports` row restored by a FULL reindex, or is it gone for good?
// And is this specific to the JS/TS file-level lane, or does an ordinary symbol-level
// row survive the same edit+revert cycle?
import { readFileSync, writeFileSync, readdirSync } from "node:fs"
import { execFileSync } from "node:child_process"
import path from "node:path"
import Database from "better-sqlite3"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const FIX = REPO + "/validation/tools/bb_index/fixtures/gate"
const DATA = REPO + "/validation/tools/bb_index/bbdata-gate"
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })
const dbPath = () => { const root = path.join(DATA, "projects"); return readdirSync(root, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => path.join(root, x.name, "brain.db"))[0] }
function rows() {
  const d = new Database(dbPath(), { readonly: true })
  try {
    const exports = d.prepare(`SELECT id, relationship_type, line_number, source_external, target_external, metadata FROM brain_relationship WHERE relationship_type = 'exports'`).all() as any[]
    const all = d.prepare(`SELECT relationship_type t, COUNT(*) c FROM brain_relationship GROUP BY t`).all() as any[]
    return { exports, byType: Object.fromEntries(all.map((r) => [r.t, r.c])) }
  } finally { d.close() }
}
const call = (a: any) => execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify(a)], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26 })
const full = () => execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--force", "--no-setup"], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore","pipe","pipe"] })

full()
console.log("after FULL index:", JSON.stringify(rows().byType), "exports:", rows().exports.map((r) => r.target_external))
const ONE = readFileSync(FIX + "/src/one.ts", "utf8")
writeFileSync(FIX + "/src/one.ts", ONE.replace("export function oneCaller", "export function extra(): void {}\n\nexport function oneCaller"))
call({ path: "src/one.ts", mode: "file" })
console.log("after incremental edit  :", JSON.stringify(rows().byType), "exports:", rows().exports.map((r) => r.target_external))
writeFileSync(FIX + "/src/one.ts", ONE)
call({ path: "src/one.ts", mode: "file" })
console.log("after revert (incremental):", JSON.stringify(rows().byType), "exports:", rows().exports.map((r) => r.target_external))
call({ path: ".", mode: "post" })
console.log("after mode:post         :", JSON.stringify(rows().byType), "exports:", rows().exports.map((r) => r.target_external))
full()
console.log("after FULL reindex      :", JSON.stringify(rows().byType), "exports:", rows().exports.map((r) => r.target_external))
