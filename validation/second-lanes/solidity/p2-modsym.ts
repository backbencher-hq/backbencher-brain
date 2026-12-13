import Database from "better-sqlite3"
const db = new Database(process.argv[2]!, { readonly: true })
console.log("module symbols sample:")
for (const r of db.prepare(
  `SELECT s.name, s.symbol_type ty, s.is_declaration decl, f.relative_path p
   FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
   WHERE s.symbol_type='module' LIMIT 5`).all() as any[])
  console.log("  ", JSON.stringify(r))

// how many module symbols per file, for the files the imports claim?
const rows = db.prepare(
  `SELECT json_extract(r.metadata, '$.importProjectFile') pf, r.id
   FROM brain_relationship r
   WHERE r.relationship_type='imports'
     AND json_extract(r.metadata, '$.importProjectFile') IS NOT NULL LIMIT 3`).all() as any[]
for (const r of rows) {
  const mods = db.prepare(
    `SELECT s.name FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
     WHERE f.relative_path=? AND s.symbol_type='module'`).all(r.pf) as any[]
  console.log(`  claimed ${r.pf} -> module symbols: ${JSON.stringify(mods)}`)
}
