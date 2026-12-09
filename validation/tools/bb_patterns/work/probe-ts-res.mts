// Why does the engine's own path-walk resolve 0 of 200 import rows while the STORE
// resolved 200 of 200? The answer line says read both because they are not meant to
// agree — but a 0 on the engine side means its FALLBACK channel is dead, and every
// file then reads unreferenced.
process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const P = process.argv[2]!
const db = new Database(`${process.env.BB_DATA_DIR}/projects/${P}/brain.db`, { readonly: true })
const rows = db.prepare(`SELECT r.target_external ext, r.target_symbol_id tgt, s.file_id src, f.relative_path sf
  FROM brain_relationship r LEFT JOIN brain_symbol s ON s.id=r.source_symbol_id LEFT JOIN brain_file f ON f.id=s.file_id
  WHERE r.project_id=? AND r.relationship_type='imports' LIMIT 5`).all(P) as any[]
for (const r of rows) console.log(`imports ext=${JSON.stringify(r.ext)} tgt=${r.tgt?"SET":"NULL"} srcFile=${r.sf??"-"}`)
console.log()
const bi = db.prepare(`SELECT file_id, import_path, imported_name, target_symbol_id FROM brain_import WHERE project_id=? LIMIT 5`).all(P) as any[]
console.log("brain_import rows:", bi.length)
for (const r of bi) console.log(`  import_path=${JSON.stringify(r.import_path)} file=${r.file_id?"SET":"NULL"} tgt=${r.target_symbol_id?"SET":"NULL"}`)
console.log()
const f = db.prepare(`SELECT relative_path FROM brain_file WHERE project_id=? LIMIT 3`).all(P) as any[]
console.log("indexed file paths:", JSON.stringify(f.map((x:any)=>x.relative_path)))
