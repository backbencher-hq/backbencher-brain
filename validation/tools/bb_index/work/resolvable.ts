// Is `source_external` ALWAYS a project-relative path? My invariant assumed it was; if it
// is not, file-level rows whose spelling names no indexed file are UNDECIDABLE and must be
// excluded from the invariant rather than counted as violations.
import Database from "better-sqlite3"
import { readdirSync } from "node:fs"
const root = "<corpus-root>/mcp/backbencher-brain/.idx1-apollo/projects"
const db = readdirSync(root,{withFileTypes:true}).filter((x:any)=>x.isDirectory()).map((x:any)=>root+"/"+x.name+"/brain.db")[0]
const d = new Database(db,{readonly:true})
const rows = d.prepare(`
  SELECT r.source_external se, COUNT(*) c,
    SUM(CASE WHEN EXISTS (SELECT 1 FROM brain_file f WHERE f.project_id=r.project_id AND f.relative_path=r.source_external) THEN 1 ELSE 0 END) resolvable
  FROM brain_relationship r
  WHERE r.source_symbol_id IS NULL AND r.target_symbol_id IS NOT NULL AND r.source_external IS NOT NULL
  GROUP BY r.source_external ORDER BY c DESC`).all() as any[]
let total=0, ok=0
for (const r of rows) { total += r.c; ok += r.resolvable }
console.log(`file-level rows: ${total}, source_external resolves to a brain_file: ${ok}, UNRESOLVABLE: ${total-ok}`)
console.log("sample unresolvable spellings:")
for (const r of rows.filter(x=>x.resolvable < x.c).slice(0,6)) console.log(`   ${String(r.c).padStart(4)}x "${String(r.se).slice(0,70)}"`)
d.close()
