import Database from "better-sqlite3"
const db=new Database(process.argv[2],{readonly:true})
for (const r of db.prepare(`SELECT relationship_type t, bridge_mechanism bm, is_cross_language xl, source_external se, target_external te, target_symbol_id ts FROM brain_relationship WHERE bridge_mechanism IS NOT NULL OR relationship_type='uses'`).all()) console.log(JSON.stringify(r))
for (const r of db.prepare(`SELECT id, name, symbol_type, substr(source_text,1,80) b FROM brain_symbol WHERE name='add' OR name='addon'`).all()) console.log("SYM", JSON.stringify(r))
