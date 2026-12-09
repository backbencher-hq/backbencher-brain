process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const P = process.argv[2]!
const db = new Database(`${process.env.BB_DATA_DIR}/projects/${P}/brain.db`, { readonly: true })
const imp = db.prepare("SELECT COUNT(*) n, SUM(CASE WHEN source_symbol_id IS NULL THEN 1 ELSE 0 END) ns FROM brain_relationship WHERE project_id=? AND relationship_type='imports'").get(P) as any
console.log("imports rows:", imp.n, " NULL source_symbol_id:", imp.ns)
const all = db.prepare("SELECT COUNT(*) n, SUM(CASE WHEN source_symbol_id IS NULL THEN 1 ELSE 0 END) ns FROM brain_relationship WHERE project_id=?").get(P) as any
console.log("ALL rows:", all.n, " NULL source_symbol_id:", all.ns)
const bi = db.prepare("SELECT COUNT(*) n FROM brain_import WHERE project_id=? AND file_id IS NOT NULL").get(P) as any
console.log("brain_import rows with file_id:", bi.n)
