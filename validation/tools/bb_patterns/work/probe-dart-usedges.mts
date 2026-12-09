// Is the Dart analyzer emitting class-receiver reference edges at all?
// `OrderColors.placed` (a static member read on a class name) should produce SOME edge
// to the class. If `uses`/`references` edges to Dart CLASSES are ~absent, then every
// Dart class with only static usage reads as an orphan and the tool's census is
// dominated by an INDEX gap, not by dead code.
process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const db = new Database(process.env.HOME! + "/.bb/projects/7baab08fedaf7aa67a927f3908243a282e890c15/brain.db", { readonly: true })
const PROJ = "7baab08fedaf7aa67a927f3908243a282e890c15"
const rows = db.prepare(`
  SELECT f.language lang, r.relationship_type rt, COUNT(*) n
  FROM brain_relationship r
  JOIN brain_symbol s ON s.id=r.target_symbol_id
  JOIN brain_file f ON f.id=s.file_id
  WHERE r.project_id=? AND s.symbol_type='class'
  GROUP BY f.language, r.relationship_type ORDER BY f.language, n DESC`).all(PROJ) as any[]
const by: Record<string, Record<string,number>> = {}
for (const r of rows) { (by[r.lang] ||= {})[r.rt] = r.n }
console.log("incoming edges to CLASS symbols, by language x relationship type:")
for (const [lang, m] of Object.entries(by)) console.log(" ", lang.padEnd(12), JSON.stringify(m))
console.log()
// How many dart classes have ZERO incoming edges?
const zero = db.prepare(`
  SELECT COUNT(*) n FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
  WHERE s.project_id=? AND s.symbol_type='class' AND f.language='dart'
    AND NOT EXISTS (SELECT 1 FROM brain_relationship r WHERE r.target_symbol_id=s.id)`).get(PROJ) as any
const total = db.prepare(`
  SELECT COUNT(*) n FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
  WHERE s.project_id=? AND s.symbol_type='class' AND f.language='dart'`).get(PROJ) as any
console.log(`dart CLASS symbols: ${total.n}, with NO incoming edge at all: ${zero.n} (${(zero.n/total.n*100).toFixed(1)}%)`)
