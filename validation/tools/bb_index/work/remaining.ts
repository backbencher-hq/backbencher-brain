import Database from "better-sqlite3"
import { readdirSync } from "node:fs"
const root = "<corpus-root>/mcp/backbencher-brain/.idx1-apollo/projects"
const db = readdirSync(root,{withFileTypes:true}).filter((x:any)=>x.isDirectory()).map((x:any)=>root+"/"+x.name+"/brain.db")[0]
const d = new Database(db,{readonly:true})
const rows = d.prepare(`
  WITH j AS (
    SELECT r.id, r.relationship_type t, r.is_cross_file stored, r.source_symbol_id, r.source_external,
      COALESCE((SELECT ss.file_id FROM brain_symbol ss WHERE ss.id=r.source_symbol_id),
               (SELECT sbf.id FROM brain_file sbf WHERE sbf.project_id=r.project_id AND sbf.relative_path=r.source_external)) srcFile,
      (SELECT ts.file_id FROM brain_symbol ts WHERE ts.id=r.target_symbol_id) tgtFile,
      r.metadata
    FROM brain_relationship r
    WHERE r.target_symbol_id IS NOT NULL AND r.relationship_type <> 'contains' AND r.is_cross_file IS NOT NULL)
  SELECT t, metadata, COUNT(*) c FROM j
  WHERE srcFile IS NOT NULL AND tgtFile IS NOT NULL AND stored = 0 AND srcFile <> tgtFile
  GROUP BY t, metadata ORDER BY c DESC`).all() as any[]
console.log("groups:", rows.length)
for (const r of rows.slice(0,5)) console.log(`${String(r.c).padStart(4)} ${r.t}: ${String(r.metadata).slice(0,300)}`)
d.close()
