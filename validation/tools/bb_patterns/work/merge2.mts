// refusalCounters and usageChannels scan the SAME rows with the SAME predicate.
// Measure them apart vs merged into one grouped pass.
import Database from "better-sqlite3"
const db = new Database(process.argv[2], { readonly: true, fileMustExist: true })
const projectId = process.argv[3]
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const tp: Record<string,string> = {}
const tl = USAGE.map((t,i)=>{tp[`t${i}`]=t; return `@t${i}`}).join(",")
const BIND = { projectId, minConf: 0.7, ...tp }
const SL = `(r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id = r.target_symbol_id)`
const GATE = `(CASE WHEN ${SL} THEN 'selfLoop' WHEN r.evidence_class = 'inferred' THEN 'inferred' WHEN r.confidence < @minConf THEN 'lowConfidence' ELSE NULL END)`
const CLEAN = `(${GATE} IS NULL)`
const uf = `r.project_id = @projectId AND r.relationship_type IN (${tl})`
const IDX = "INDEXED BY brain_rel_pattern_cover_idx"
const rnd = (n: number) => n | 0

// --- apart (current shape) ---
let t = performance.now()
const refusal = db.prepare(
  `SELECT r.relationship_type AS rt, r.target_symbol_id AS id,
     SUM(CASE WHEN ${SL} THEN 1 ELSE 0 END) AS nSelfLoop,
     SUM(CASE WHEN NOT ${SL} AND r.evidence_class='inferred' THEN 1 ELSE 0 END) AS nInferred,
     SUM(CASE WHEN NOT ${SL} AND COALESCE(r.evidence_class='inferred',0)=0 AND r.confidence < @minConf THEN 1 ELSE 0 END) AS nLow
   FROM brain_relationship r ${IDX} WHERE ${uf} GROUP BY r.relationship_type, r.target_symbol_id`).all(BIND) as any[]
const tRefusal = performance.now() - t

t = performance.now()
const usage = db.prepare(
  `SELECT r.relationship_type AS rt, r.target_symbol_id AS id, r.target_external AS ext,
     MAX(CASE WHEN ${CLEAN} AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS used,
     MAX(CASE WHEN ${CLEAN} AND r.target_external IS NOT NULL THEN 1 ELSE 0 END) AS cleanExt,
     MAX(CASE WHEN r.source_symbol_id IS NOT NULL AND r.source_symbol_id <> r.target_symbol_id THEN 1 ELSE 0 END) AS incoming
   FROM brain_relationship r ${IDX} WHERE ${uf} GROUP BY r.relationship_type, r.target_symbol_id, r.target_external`).all(BIND) as any[]
const tUsage = performance.now() - t
console.log(`apart: refusalCounters ${rnd(tRefusal)}ms (${refusal.length} rows) + usageChannels ${rnd(tUsage)}ms (${usage.length} rows) = ${rnd(tRefusal+tUsage)}ms`)

// --- merged: one pass grouping (type, target, ext) carrying all six sums ---
t = performance.now()
const merged = db.prepare(
  `SELECT r.relationship_type AS rt, r.target_symbol_id AS id, r.target_external AS ext,
     SUM(CASE WHEN ${SL} THEN 1 ELSE 0 END) AS nSelfLoop,
     SUM(CASE WHEN NOT ${SL} AND r.evidence_class='inferred' THEN 1 ELSE 0 END) AS nInferred,
     SUM(CASE WHEN NOT ${SL} AND COALESCE(r.evidence_class='inferred',0)=0 AND r.confidence < @minConf THEN 1 ELSE 0 END) AS nLow,
     MAX(CASE WHEN ${CLEAN} AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS used,
     MAX(CASE WHEN ${CLEAN} AND r.target_external IS NOT NULL THEN 1 ELSE 0 END) AS cleanExt,
     MAX(CASE WHEN r.source_symbol_id IS NOT NULL AND r.source_symbol_id <> r.target_symbol_id THEN 1 ELSE 0 END) AS incoming
   FROM brain_relationship r ${IDX} WHERE ${uf} GROUP BY r.relationship_type, r.target_symbol_id, r.target_external`).all(BIND) as any[]
const tMerged = performance.now() - t
console.log(`merged: ONE pass ${rnd(tMerged)}ms (${merged.length} rows)`)

// equivalence: fold merged back into the two shapes
const refusal2 = new Map<string, any>()
for (const r of merged) {
  const k = `${r.rt}\u0000${r.id}`
  const e = refusal2.get(k) ?? { rt: r.rt, id: r.id, nSelfLoop: 0, nInferred: 0, nLow: 0 }
  e.nSelfLoop += r.nSelfLoop; e.nInferred += r.nInferred; e.nLow += r.nLow
  refusal2.set(k, e)
}
const refMap = new Map(refusal.map((r) => [`${r.rt}\u0000${r.id}`, r]))
let diff = 0
for (const [k, v] of refusal2) {
  const o = refMap.get(k)
  if (!o || o.nSelfLoop !== v.nSelfLoop || o.nInferred !== v.nInferred || o.nLow !== v.nLow) diff++
}
const usage2 = merged.map((r) => ({ rt: r.rt, id: r.id, ext: r.ext, used: r.used, cleanExt: r.cleanExt, incoming: r.incoming }))
const same = JSON.stringify(usage2) === JSON.stringify(usage)
console.log(`refusal fold diffs: ${diff}   usage identical: ${same}`)
console.log(`SAVED: ${rnd(tRefusal + tUsage - tMerged)}ms`)
