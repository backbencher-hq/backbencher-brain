// Measure the CURRENT committed shapes vs merge candidates, exactly.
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
const ms = (t: number) => (performance.now() - t) | 0
let total = 0
const timed = (label: string, fn: () => any) => { const t = performance.now(); const r = fn(); const d = ms(t); total += d; console.log(`${String(d).padStart(6)}ms  ${label}`); return r }

// CURRENT shape
const cur: Record<string, any> = {}
cur.refusal = timed("CURRENT refusalCounters (segment 1)", () => db.prepare(
  `SELECT r.relationship_type AS rt, r.target_symbol_id AS id,
     SUM(CASE WHEN ${SL} THEN 1 ELSE 0 END) AS nSelfLoop,
     SUM(CASE WHEN NOT ${SL} AND r.evidence_class='inferred' THEN 1 ELSE 0 END) AS nInferred,
     SUM(CASE WHEN NOT ${SL} AND COALESCE(r.evidence_class='inferred',0)=0 AND r.confidence < @minConf THEN 1 ELSE 0 END) AS nLow
   FROM brain_relationship r ${IDX} WHERE ${uf} GROUP BY r.relationship_type, r.target_symbol_id`).all(BIND))
cur.used = timed("CURRENT used", () => db.prepare(
  `SELECT r.target_symbol_id AS id FROM brain_relationship r ${IDX} WHERE ${uf} AND r.target_symbol_id IS NOT NULL AND ${CLEAN} AND r.source_symbol_id IS NOT NULL GROUP BY r.target_symbol_id`).all(BIND))
cur.incoming = timed("CURRENT incoming", () => db.prepare(
  `SELECT r.target_symbol_id AS id FROM brain_relationship r ${IDX} WHERE ${uf} AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id IS NOT NULL AND r.source_symbol_id <> r.target_symbol_id GROUP BY r.target_symbol_id`).all(BIND))
cur.ext = timed("CURRENT externals", () => db.prepare(
  `SELECT r.target_external AS ext FROM brain_relationship r ${IDX} WHERE ${uf} AND ${CLEAN} AND r.target_external IS NOT NULL GROUP BY r.target_external`).all(BIND))
console.log(`CURRENT TOTAL: ${total}ms`)
const curTotal = total

// MERGE A: fold refusal into the `used` scan by grouping (rt, id)
total = 0
const mergedU = timed("MERGE-A refusal+used (group rt,id)", () => db.prepare(
  `SELECT r.relationship_type AS rt, r.target_symbol_id AS id,
     SUM(CASE WHEN ${SL} THEN 1 ELSE 0 END) AS nSelfLoop,
     SUM(CASE WHEN NOT ${SL} AND r.evidence_class='inferred' THEN 1 ELSE 0 END) AS nInferred,
     SUM(CASE WHEN NOT ${SL} AND COALESCE(r.evidence_class='inferred',0)=0 AND r.confidence < @minConf THEN 1 ELSE 0 END) AS nLow,
     MAX(CASE WHEN ${CLEAN} AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS used
   FROM brain_relationship r ${IDX} WHERE ${uf} AND r.target_symbol_id IS NOT NULL GROUP BY r.relationship_type, r.target_symbol_id`).all(BIND))
const mInc = timed("MERGE-A incoming", () => db.prepare(
  `SELECT r.target_symbol_id AS id FROM brain_relationship r ${IDX} WHERE ${uf} AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id IS NOT NULL AND r.source_symbol_id <> r.target_symbol_id GROUP BY r.target_symbol_id`).all(BIND))
const mExt = timed("MERGE-A externals", () => db.prepare(
  `SELECT r.target_external AS ext FROM brain_relationship r ${IDX} WHERE ${uf} AND ${CLEAN} AND r.target_external IS NOT NULL GROUP BY r.target_external`).all(BIND))
console.log(`MERGE-A TOTAL: ${total}ms  (saves ${curTotal - total}ms)`)
const mTotal = total

// equivalence for the used set
const curUsed = new Set(cur.used.map((r: any) => r.id))
const mUsed = new Set(mergedU.filter((r: any) => r.used).map((r: any) => r.id))
const onlyC = [...curUsed].filter((x) => !mUsed.has(x)), onlyM = [...mUsed].filter((x) => !curUsed.has(x))
console.log(`used equivalent: ${onlyC.length === 0 && onlyM.length === 0}  (cur ${curUsed.size}, merged ${mUsed.size}, onlyC ${onlyC.length}, onlyM ${onlyM.length})`)
console.log(`incoming equivalent: ${JSON.stringify(cur.incoming) === JSON.stringify(mInc)}`)
console.log(`ext equivalent: ${JSON.stringify(cur.ext) === JSON.stringify(mExt)}`)
// refusal equivalence
const curRef = new Map(cur.refusal.map((r: any) => [`${r.rt}\u0000${r.id}`, r]))
let diffs = 0
for (const r of mergedU) {
  const o = curRef.get(`${r.rt}\u0000${r.id}`)
  if (!o || o.nSelfLoop !== r.nSelfLoop || o.nInferred !== r.nInferred || o.nLow !== r.nLow) diffs++
}
console.log(`refusal diffs: ${diffs}`)
