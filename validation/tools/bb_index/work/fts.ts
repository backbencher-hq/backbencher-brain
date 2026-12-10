import Database from "better-sqlite3"
import { readdirSync } from "node:fs"
const root = "<corpus-root>/mcp/backbencher-brain/validation/tools/bb_index/bbdata-diff/projects"
const db = readdirSync(root,{withFileTypes:true}).filter((x:any)=>x.isDirectory()).map((x:any)=>root+"/"+x.name+"/brain.db")[0]
const d = new Database(db,{readonly:true})
const n = (s: string) => Number((d.prepare(s).get() as any).c)
console.log("brain_symbol rows:", n("SELECT COUNT(*) c FROM brain_symbol"))
console.log("brain_file rows  :", n("SELECT COUNT(*) c FROM brain_file"))
console.log("FTS rows         :", n("SELECT COUNT(*) c FROM brain_symbol_content_fts"))
console.log("symbols w/ name  :", d.prepare("SELECT name FROM brain_symbol ORDER BY name").all().map((r:any)=>r.name).join(", "))
const cols = (d.prepare(`PRAGMA table_xinfo("brain_symbol_content_fts")`).all() as any[]).map((c:any)=>c.name)
console.log("FTS cols:", cols.join(","))
try {
  for (const nm of ["one","oneCaller","two","extra"]) {
    const hit = d.prepare(`SELECT COUNT(*) c FROM brain_symbol_content_fts WHERE brain_symbol_content_fts MATCH ?`).get(nm) as any
    console.log(`  MATCH ${nm}: ${hit.c}`)
  }
} catch (e:any) { console.log("MATCH failed:", e.message) }
d.close()
