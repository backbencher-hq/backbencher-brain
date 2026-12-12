// Find REAL edges among planned components whose endpoints share a NAME but are
// DIFFERENT components. computeDependencyOrder filters `dependent !== dependency`
// by NAME, so such an edge is dropped as a self-edge -> the order may omit a real
// dependency. This measures whether that population exists in the corpus.
import Database from "better-sqlite3"
const db = new Database(process.env.DB, { readonly: true })
const PROJECT = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const plans = JSON.parse(process.env.PLANS)
const idToName = new Map(plans.map(p => [p.symbolId, p.componentName]))
const ids = [...idToName.keys()]
const CH = 300
let rows = []
for (let i = 0; i < ids.length; i += CH) {
  const s = ids.slice(i, i + CH)
  rows.push(...db.prepare(`SELECT source_symbol_id src, target_symbol_id tgt, relationship_type k FROM brain_relationship WHERE project_id=? AND source_symbol_id IN (${s.map(()=>"?").join(",")}) AND target_symbol_id IN (${s.map(()=>"?").join(",")})`).all(PROJECT, ...s, ...s))
}
const coll = rows.filter(r => r.src && r.tgt && r.src !== r.tgt && idToName.get(r.src) === idToName.get(r.tgt))
const byName = new Map()
for (const r of coll) { const n = idToName.get(r.src); byName.set(n, (byName.get(n)||0)+1) }
console.log(JSON.stringify({
  plannedComponents: plans.length,
  distinctNames: new Set(plans.map(p=>p.componentName)).size,
  realEdgesBetweenSAME_NAMED_DIFFERENT_components: coll.length,
  namesAffected: [...byName.keys()],
  sample: coll.slice(0,10).map(r=>({name:idToName.get(r.src), from:r.src.split(":").slice(-2).join(":"), to:r.tgt.split(":").slice(-2).join(":"), kind:r.k}))
}, null, 1))
db.close()
