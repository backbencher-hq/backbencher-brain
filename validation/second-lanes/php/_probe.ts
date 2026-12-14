import Database from "better-sqlite3"
const db=new Database(".tmp-s2-php/projects/a25d2224b779d56e58218e780a937bdbb8373957/brain.db",{readonly:true})
// For the 6 bound imports, what does the source say?
for (const f of ["src/Dbal/MysqliResult.php","tests/unit/Gis/GisVisualizationTest.php"]) {
  console.log("==",f)
  console.log(db.prepare(`SELECT target_external te, target_symbol_id tsid FROM brain_relationship WHERE relationship_type='imports' AND source_external=? AND target_symbol_id IS NOT NULL`).all(f))
}
// Are there php imports whose target_external FQN is declared but tsid null AND not refused?
const r=db.prepare(`SELECT count(*) n FROM brain_relationship WHERE relationship_type='imports' AND source_external LIKE '%.php' AND target_symbol_id IS NULL AND (json_extract(metadata,'$.bindingPolicy') IS NULL OR json_extract(metadata,'$.bindingPolicy') NOT LIKE 'refused-%')`).get()
console.log("php imports null-target without refused policy:",r)
