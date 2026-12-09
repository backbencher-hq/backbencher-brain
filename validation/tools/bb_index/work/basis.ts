// binding_quality is a GENERATED VIRTUAL column over metadata.bindingBasis, so the
// real question is not "did the number change" but "did the BASIS go missing".
// BINDING_QUALITY_UNKNOWN is 200 and sorts LAST — so a lost basis silently demotes
// every affected edge in rich_hover's and navigation's ORDER BY.
import { readFileSync, writeFileSync, readdirSync } from "node:fs"
import { execFileSync } from "node:child_process"
import path from "node:path"
import Database from "better-sqlite3"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const FIX = LANE + "/fixtures/conv"
const DATA = LANE + "/bbdata-conv"
const env = () => ({ ...process.env, BB_DATA_DIR: DATA, BB_NO_AUTO_REFRESH: "1" })
const dbPath = () => { const root = path.join(DATA, "projects"); return readdirSync(root, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => path.join(root, x.name, "brain.db"))[0] }
function report(label: string) {
  const d = new Database(dbPath(), { readonly: true })
  try {
    const rows = d.prepare(`SELECT relationship_type t, target_external te, binding_quality bq, json_extract(metadata,'$.bindingBasis') basis FROM brain_relationship ORDER BY t, te`).all() as any[]
    console.log(`\n${label}`)
    for (const r of rows) console.log(`   ${String(r.t).padEnd(11)} ${String(r.te).padEnd(12)} bq=${String(r.bq).padEnd(4)} basis=${r.basis === null ? "MISSING" : r.basis}`)
    const missing = rows.filter((r) => r.basis === null).length
    console.log(`   -> ${missing}/${rows.length} rows have NO bindingBasis`)
    return missing
  } finally { d.close() }
}
const call = (a: any) => execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "tool", "bb_index", "--dir", FIX, "--args", JSON.stringify(a)], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26 })
const full = () => execFileSync("npx", ["tsx", REPO + "/src/cli/index.ts", "index", FIX, "--force", "--no-setup"], { cwd: REPO, env: env() as any, encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore","pipe","pipe"] })
full()
const m0 = report("A. after a FULL index")
const ONE = readFileSync(FIX + "/src/one.ts", "utf8")
// touch ONLY the mtime: identical bytes, so nothing about the file changed
const { utimesSync } = await import("node:fs")
utimesSync(FIX + "/src/one.ts", new Date(Date.now() - 5000), new Date(Date.now() - 5000))
call({ path: "src/one.ts", mode: "file" })
const m1 = report("B. after an incremental reindex of IDENTICAL bytes (mtime touch only)")
call({ path: ".", mode: "post" })
const m2 = report("C. after mode:post")
full()
const m3 = report("D. after a FULL reindex again")
console.log(`\nSUMMARY missing bindingBasis: full=${m0} incremental=${m1} post=${m2} full-again=${m3}`)
