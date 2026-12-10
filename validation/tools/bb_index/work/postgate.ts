// Reproduce the GATE's exact IDX-006 sequence and name the row that stays unresolved.
import { readdirSync, rmSync, mkdirSync, existsSync, writeFileSync } from "node:fs"
import { execFileSync } from "node:child_process"
import path from "node:path"
import Database from "better-sqlite3"
const REPO = "<corpus-root>/mcp/backbencher-brain"
const LANE = REPO + "/validation/tools/bb_index"
const DATA = LANE + "/bbdata-gate"
const FIX = LANE + "/fixtures/gate"
process.env.BB_DATA_DIR = DATA; process.env.BB_NO_AUTO_REFRESH = "1"
const dbPath = () => { const root = path.join(DATA, "projects"); return readdirSync(root,{withFileTypes:true}).filter((x)=>x.isDirectory()).map((x)=>path.join(root,x.name,"brain.db"))[0] }
const q = (s:string)=> { const d=new Database(dbPath(),{readonly:true}); try { return d.prepare(s).all() as any[] } finally { d.close() } }
const show = () => q(`SELECT relationship_type t, source_external se, target_external te, target_symbol_id ts, is_cross_file cf FROM brain_relationship WHERE target_symbol_id IS NULL AND target_external IS NOT NULL`)
console.log("before post:", JSON.stringify(show()))
execFileSync("npx",["tsx",REPO+"/src/cli/index.ts","tool","bb_index","--dir",FIX,"--args",JSON.stringify({path:".",mode:"post"})],{cwd:REPO,env:process.env as any,encoding:"utf8",maxBuffer:1<<26})
console.log("after  post:", JSON.stringify(show()))
console.log("\nall rows:")
for (const r of q(`SELECT relationship_type t, source_external se, target_external te, target_symbol_id ts, is_cross_file cf FROM brain_relationship ORDER BY t`)) {
  console.log(`  ${String(r.t).padEnd(11)} se=${String(r.se).padEnd(14)} te=${String(r.te).padEnd(12)} bound=${r.ts?"Y":"N"} cf=${r.cf}`)
}
console.log("\nsymbols:", JSON.stringify(q("SELECT name, file_id FROM brain_symbol").map((r:any)=>r.name+"@"+String(r.file_id).split(":").pop())))
