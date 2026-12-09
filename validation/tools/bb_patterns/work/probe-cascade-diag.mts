// Why did the owner cascade fold zero classes?
process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
// Are there ANY contains rows with class-like source?
const cls = db.prepare(`SELECT COUNT(*) n FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
  WHERE r.project_id=? AND r.relationship_type='contains' AND s.symbol_type IN ('class','interface','struct','enum')`).get(PROJ) as any
const anyContains = db.prepare(`SELECT COUNT(*) n FROM brain_relationship r WHERE r.project_id=? AND r.relationship_type='contains'`).get(PROJ) as any
const srcTypes = db.prepare(`SELECT s.symbol_type t, COUNT(*) n FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
  WHERE r.project_id=? AND r.relationship_type='contains' GROUP BY s.symbol_type ORDER BY n DESC`).all(PROJ) as any[]
console.log("contains rows total:", anyContains.n)
console.log("contains rows whose SOURCE is class-like:", cls.n)
console.log("contains by source symbol type:", JSON.stringify(srcTypes))
console.log()
// For OrderColors: is there a contains row from the class to `placed`?
const oc = db.prepare(`SELECT s.id FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND s.name='OrderColors'`).get(PROJ) as any
const kids = db.prepare(`SELECT r.target_symbol_id t, t2.name nm, t2.symbol_type ty FROM brain_relationship r JOIN brain_symbol t2 ON t2.id=r.target_symbol_id
  WHERE r.project_id=? AND r.relationship_type='contains' AND r.source_symbol_id=?`).all(PROJ, oc.id) as any[]
console.log("OrderColors contains-children:", kids.length, JSON.stringify(kids.slice(0,5)))
// Who contains `placed` (the property)?
const placed = db.prepare(`SELECT s.id, s.symbol_type ty, f.relative_path FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND s.name='placed'`).all(PROJ) as any[]
console.log("symbols named 'placed':", JSON.stringify(placed))
for (const p of placed) {
  const owners = db.prepare(`SELECT r.source_symbol_id o, s.name onm, s.symbol_type ot FROM brain_relationship r JOIN brain_symbol s ON s.id=r.source_symbol_id
    WHERE r.project_id=? AND r.relationship_type='contains' AND r.target_symbol_id=?`).all(PROJ, p.id) as any[]
  console.log(`  placed@${p.relative_path} (${p.ty}) owners:`, JSON.stringify(owners))
}
