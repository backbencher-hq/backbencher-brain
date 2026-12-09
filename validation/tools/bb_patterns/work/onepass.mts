// Can the five channels be served by ONE pass? They all read the same clean usage
// rows. The blocker is brain_symbol.file_id, which is not a relationship column.
// Test: load a symbol->file map ONLY for symbols that appear in usage rows, and see
// whether that is cheap enough to replace the two joins.
import Database from "better-sqlite3"
const db = new Database(process.argv[2], { readonly: true, fileMustExist: true })
const projectId = process.argv[3]
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const tp: Record<string,string> = {}
const tl = USAGE.map((t,i)=>{tp[`t${i}`]=t; return `@t${i}`}).join(",")
const BIND = { projectId, minConf: 0.7, ...tp }
const GATE = `(CASE WHEN r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id = r.target_symbol_id THEN 'selfLoop' WHEN r.evidence_class = 'inferred' THEN 'inferred' WHEN r.confidence < @minConf THEN 'lowConfidence' ELSE NULL END)`
const CLEAN = `${GATE} IS NULL`
const uf = `r.project_id = @projectId AND r.relationship_type IN (${tl})`
const IDX = "INDEXED BY brain_rel_pattern_cover_idx"

let t = performance.now()
const involved = db.prepare(
  `SELECT DISTINCT r.target_symbol_id AS id FROM brain_relationship r ${IDX} WHERE ${uf} AND r.target_symbol_id IS NOT NULL
   UNION SELECT DISTINCT r.source_symbol_id AS id FROM brain_relationship r ${IDX} WHERE ${uf} AND r.source_symbol_id IS NOT NULL`
).all(BIND) as any[]
const tInvolved = performance.now() - t

t = performance.now()
const map = new Map<string, string>()
const stmt = db.prepare("SELECT file_id FROM brain_symbol WHERE id = ?")
for (const row of involved) { const r: any = stmt.get(row.id); if (r) map.set(row.id, r.file_id) }
const tMap = performance.now() - t
console.log(`involved symbols: ${involved.length}  union-scan ${tInvolved.toFixed(0)}ms  per-id lookups ${tMap.toFixed(0)}ms`)

// Now: single pass over clean usage rows, resolving files from the map.
t = performance.now()
const rows = db.prepare(
  `SELECT r.target_symbol_id AS tid, r.source_symbol_id AS sid, r.target_external AS ext,
     MAX(CASE WHEN ${CLEAN} AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS used,
     MAX(CASE WHEN ${CLEAN} AND r.target_external IS NOT NULL THEN 1 ELSE 0 END) AS cleanExt,
     MAX(CASE WHEN r.source_symbol_id IS NOT NULL AND r.source_symbol_id <> r.target_symbol_id THEN 1 ELSE 0 END) AS incoming,
     MAX(CASE WHEN ${CLEAN} AND r.source_symbol_id IS NOT NULL THEN r.source_symbol_id END) AS oneSrc
   FROM brain_relationship r ${IDX} WHERE ${uf}
   GROUP BY r.target_symbol_id`
).all(BIND) as any[]
const tPass = performance.now() - t
console.log(`single grouped pass: ${rows.length} rows, ${tPass.toFixed(0)}ms`)
// referencedFiles from the same pass would need EVERY source, not just one, so this
// shape cannot serve it. Measure what it would cost to also emit (target,source) pairs.
t = performance.now()
const pairs = db.prepare(
  `SELECT DISTINCT r.target_symbol_id AS tid, r.source_symbol_id AS sid FROM brain_relationship r ${IDX}
   WHERE ${uf} AND ${CLEAN} AND r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL
     AND r.source_symbol_id <> r.target_symbol_id`
).all(BIND) as any[]
const tPairs = performance.now() - t
console.log(`distinct (target,source) pairs: ${pairs.length}, ${tPairs.toFixed(0)}ms`)
let refFiles = new Set<string>()
t = performance.now()
for (const p of pairs) {
  const tf = map.get(p.tid), sf = map.get(p.sid)
  if (tf && sf && tf !== sf) refFiles.add(tf)
}
console.log(`pairs resolved in JS: ${refFiles.size} referenced files, ${(performance.now()-t).toFixed(0)}ms`)
