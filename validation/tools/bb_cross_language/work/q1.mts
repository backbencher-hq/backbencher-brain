import { Database } from "bun:sqlite"
const DB = "<corpus-root>/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db"
const db = new Database(DB, { readonly: true })
const P = "7baab08fedaf7aa67a927f3908243a282e890c15"
const r: any = {}
r.withDotInQualified = (db.prepare(`SELECT COUNT(*) c FROM brain_symbol WHERE project_id=? AND qualified_name LIKE '%.%'`).get(P) as any).c
r.samples = db.prepare(`SELECT name, qualified_name, symbol_type FROM brain_symbol WHERE project_id=? AND qualified_name LIKE '%.%' ORDER BY length(qualified_name) DESC LIMIT 5`).all(P)
r.classMember = db.prepare(`SELECT s.name, s.qualified_name, s.symbol_type FROM brain_symbol s WHERE s.project_id=? AND s.symbol_type='method' LIMIT 5`).all(P)
r.ownerSample = db.prepare(`SELECT o.name owner, m.name member, m.qualified_name FROM brain_symbol o CROSS JOIN brain_symbol m ON m.owner_symbol_id=o.id WHERE o.project_id=? LIMIT 5`).all(P)
console.log(JSON.stringify(r, null, 2))
db.close()
