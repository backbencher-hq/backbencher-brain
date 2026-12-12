// SWEEP probe: does computeDependencyOrder drop REAL cross-component edges because
// it keys on NAME? Compares the emitted order graph against an IDENTITY-keyed edge
// set built from the same stored relationships the tool loaded.
import Database from "better-sqlite3"
const DB = process.env.DB
const PROJECT = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const db = new Database(DB, { readonly: true })
const plans = JSON.parse(process.env.PLANS)
const idToName = new Map()
for (const p of plans) idToName.set(p.symbolId, p.componentName)
const ids = new Set(idToName.keys())
let rows = []
if (ids.size) {
  const arr = [...ids]
  const CH = 400
  for (let i = 0; i < arr.length; i += CH) {
    const slice = arr.slice(i, i + CH)
    rows.push(...db.prepare(`SELECT source_symbol_id s, target_symbol_id t, relationship_type k FROM brain_relationship WHERE project_id = ? AND source_symbol_id IN (${slice.map(()=>"?").join(",")}) AND target_symbol_id IN (${slice.map(()=>"?").join(",")})`).all(PROJECT, ...slice, ...slice))
  }
}
// identity edges among planned components
const idEdges = rows.filter(r => r.s && r.t && r.s !== r.t)
const nameSelf = idEdges.filter(r => idToName.get(r.s) === idToName.get(r.t))
const nameDiff = idEdges.filter(r => idToName.get(r.s) !== idToName.get(r.t))
console.log(JSON.stringify({
  plans: plans.length,
  identityEdgesAmongPlanned: idEdges.length,
  edgesWhereSameNameDifferentComponent: nameSelf.length,
  edgesWhereDifferentName: nameDiff.length,
  sampleSameName: nameSelf.slice(0, 8).map(r => ({ s: idToName.get(r.s) + "@" + r.s.split(":").slice(-2).join(":"), t: idToName.get(r.t) + "@" + r.t.split(":").slice(-2).join(":"), k: r.k })),
}, null, 1))
db.close()
