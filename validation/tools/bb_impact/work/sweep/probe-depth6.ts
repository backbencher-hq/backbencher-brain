// Is sessionError a LEGITIMATE dependent of `get`, and at what depth/path?
import { join } from "node:path"
const ROOT = process.cwd()
const { db, walk } = await import("./ground-truth")
const P = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const GET = `${P}:modules/ui/ui/assets/openlayers/ol.js:get:200`
const SESS = `${P}:modules/ui/ui/main.js:sessionError:3065`
const LOGOUT = `${P}:modules/ui/ui/main.js:logout:1765`
const w = walk(GET, { maxDepth: 64 })
console.log('logout in my walk?  ', w.dependents.includes(LOGOUT))
console.log('sessionError in walk?', w.dependents.includes(SESS))
// depth of each (my walk stores depths internally but returns only the array;
// recompute by shrinking maxDepth until it disappears = its shortest depth+1)
for (const d of [1,2,3,4,5,6]) {
  const wd = walk(GET, { maxDepth: d })
  console.log(`  maxDepth=${d}: logout=${wd.dependents.includes(LOGOUT)} sessionError=${wd.dependents.includes(SESS)} total=${wd.dependents.length}`)
}
// Direct query: what makes logout a dependent of get?
const rows = db.prepare("SELECT relationship_type, target_symbol_id, source_symbol_id FROM brain_relationship WHERE project_id=? AND source_symbol_id=?").all(P, LOGOUT) as any[]
console.log('logout outgoing rows:'); for (const r of rows) console.log('   ', r.relationship_type, '->', String(r.target_symbol_id).split(':').slice(1).join(':')||'(null)')
