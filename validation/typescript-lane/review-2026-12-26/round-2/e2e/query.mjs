import Database from "better-sqlite3"
const db=new Database(process.argv[2],{readonly:true})
const rows=db.prepare(`SELECT r.relationship_type t, r.target_external te, ts.name tn, ts.line_start tl, json_extract(r.metadata,'$.bindingBasis') basis, json_extract(r.metadata,'$.calleeExpression') callee, json_extract(r.metadata,'$.bindingPolicy') pol FROM brain_relationship r LEFT JOIN brain_symbol ts ON ts.id=r.target_symbol_id WHERE r.target_external IN ('pathBasename','dispose')`).all()
for(const r of rows) console.log(JSON.stringify(r))
