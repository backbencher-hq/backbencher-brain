import Database from "better-sqlite3"
const db = new Database(process.env.DB, { readonly: true })
const PROJECT = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const plans = JSON.parse(process.env.PLANS)
const graph = JSON.parse(process.env.GRAPH)
const idToName = new Map(plans.map(p => [p.symbolId, p.componentName]))
const ids = [...idToName.keys()]
let rows = []
const CH = 400
for (let i = 0; i < ids.length; i += CH) {
  const s = ids.slice(i, i + CH)
  rows.push(...db.prepare(`SELECT source_symbol_id src, target_symbol_id tgt, relationship_type k FROM brain_relationship WHERE project_id=? AND source_symbol_id IN (${s.map(()=>"?").join(",")}) AND target_symbol_id IN (${s.map(()=>"?").join(",")})`).all(PROJECT, ...s, ...s))
}
const emitted = new Set(graph.edges.map(e => `${e.dependent}|${e.dependency}|${e.relationshipType}`))
const missing = new Map()
let total = 0
for (const r of rows) {
  if (!r.src || !r.tgt || r.src === r.tgt) continue
  total++
  const dn = idToName.get(r.src), dnT = idToName.get(r.tgt)
  const key = `${dn}|${dnT}|${r.k}`
  if (!emitted.has(key)) {
    const k = `${dn}|${dnT}|${r.k}`
    missing.set(k, (missing.get(k)||0)+1)
  }
}
const missingSameName = [...missing.keys()].filter(k => k.split("|")[0] === k.split("|")[1])
console.log(JSON.stringify({
  identityEdgesAmongPlanned: total,
  emittedNameEdges: graph.edges.length,
  identityEdgesNotRepresentedByNameKey: missing.size,
  ofWhichSelfNamed: missingSameName.length,
  sample: [...missing.keys()].slice(0, 10)
}, null, 1))
db.close()
