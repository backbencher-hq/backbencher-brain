import { Database } from "bun:sqlite"
const DB = "<corpus-root>/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db"
const db = new Database(DB, { readonly: true })
const P = "7baab08fedaf7aa67a927f3908243a282e890c15"
const out: any = {}
out.payment = db.prepare(`SELECT name, symbol_type, qualified_name FROM brain_symbol WHERE project_id=? AND name LIKE '%processPayment%' LIMIT 6`).all(P)
out.dotted = db.prepare(`SELECT name, qualified_name, symbol_type FROM brain_symbol WHERE project_id=? AND qualified_name LIKE '%.%' AND symbol_type='method' LIMIT 6`).all(P)
out.nocaseCheck = db.prepare(`SELECT COUNT(*) c FROM brain_symbol WHERE project_id=? AND name=? COLLATE NOCASE AND name<>?`).get(P, "queryrouter", "queryrouter")
out.dataVersion = db.prepare(`PRAGMA data_version`).get()
out.dataVersion2 = db.prepare(`PRAGMA data_version`).get()
console.log(JSON.stringify(out, null, 2))
db.close()
