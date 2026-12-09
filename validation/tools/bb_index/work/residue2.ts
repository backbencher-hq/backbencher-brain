import { readFileSync, writeFileSync, readdirSync } from "node:fs"
import { execFileSync } from "node:child_process"
import path from "node:path"
import Database from "better-sqlite3"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const FIX = REPO + "/validation/tools/bb_index/fixtures/gate"
const DATA = REPO + "/validation/tools/bb_index/bbdata-gate"
process.env.BB_DATA_DIR = DATA; process.env.BB_NO_AUTO_REFRESH = "1"
const dbPath = () => { const root = path.join(DATA, "projects"); return readdirSync(root, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => path.join(root, x.name, "brain.db"))[0] }
const TL = "06d8498be7f29be462be5940abfc7ba891fe1f68:rel:file:src/one.ts:oneCaller:exports:5"
function row() {
  const d = new Database(dbPath(), { readonly: true })
  const cols = (d.prepare(`PRAGMA table_xinfo("brain_relationship")`).all() as any[]).filter((c) => c.hidden !== 1).map((c) => c.name)
  const r = d.prepare(`SELECT ${cols.map((c) => `"${c}"`).join(",")} FROM brain_relationship WHERE id LIKE ?`).get("%oneCaller:exports:5") as any
  d.close()
  return r ? { cols, r } : null
}
const call = (a: any) => execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify(a)], { cwd: REPO, env: process.env as any, encoding: "utf8", maxBuffer: 1 << 26 })
call({ path: "src", mode: "dir" })
const ONE = readFileSync(FIX + "/src/one.ts", "utf8")
console.log("=== BASELINE row ===")
const a = row()!
for (const c of a.cols) console.log(`  ${c} = ${JSON.stringify(a.r[c])}`)
writeFileSync(FIX + "/src/one.ts", ONE.replace("export function oneCaller", "export function extra(): void {}\n\nexport function oneCaller"))
call({ path: "src/one.ts", mode: "file" })
console.log("\n=== after ADDING a symbol ===")
const b = row()!
if (!b) { console.log("  row GONE"); process.exit(0) }
for (const c of a.cols) if (JSON.stringify(a.r[c]) !== JSON.stringify(b.r[c])) console.log(`  CHANGED ${c}: ${JSON.stringify(a.r[c])} -> ${JSON.stringify(b.r[c])}`)
writeFileSync(FIX + "/src/one.ts", ONE)
call({ path: "src/one.ts", mode: "file" })
console.log("\n=== after REVERTING ===")
const c2 = row()!
if (!c2) { console.log("  row GONE"); process.exit(0) }
for (const col of a.cols) if (JSON.stringify(a.r[col]) !== JSON.stringify(c2.r[col])) console.log(`  STILL DIFFERS ${col}: baseline=${JSON.stringify(a.r[col])} now=${JSON.stringify(c2.r[col])}`)
