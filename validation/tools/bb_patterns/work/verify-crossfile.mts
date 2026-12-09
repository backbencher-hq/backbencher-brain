// Is `r.is_cross_file = 1` exactly equivalent to the `s.file_id <> t.file_id` join
// for the clean usage rows referencedFiles collects? If it is, the brain_symbol s
// join (and its heap lookups) can go. Measured, not assumed.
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
const A = db.prepare(
  `SELECT DISTINCT t.file_id AS f FROM brain_relationship r ${IDX}
   JOIN brain_symbol s ON s.id = r.source_symbol_id
   JOIN brain_symbol t ON t.id = r.target_symbol_id
   WHERE ${uf} AND ${CLEAN} AND s.file_id IS NOT NULL AND t.file_id IS NOT NULL AND s.file_id <> t.file_id`
).all(BIND) as any[]
const tA = performance.now() - t

t = performance.now()
const B = db.prepare(
  `SELECT DISTINCT t.file_id AS f FROM brain_relationship r ${IDX}
   JOIN brain_symbol t ON t.id = r.target_symbol_id
   WHERE ${uf} AND ${CLEAN} AND r.is_cross_file = 1 AND t.file_id IS NOT NULL`
).all(BIND) as any[]
const tB = performance.now() - t

const sa = new Set(A.map((x) => x.f)), sb = new Set(B.map((x) => x.f))
const onlyA = [...sa].filter((x) => !sb.has(x))
const onlyB = [...sb].filter((x) => !sa.has(x))
console.log(`A (s-join)          : ${A.length} rows, ${sa.size} files, ${tA.toFixed(0)}ms`)
console.log(`B (is_cross_file=1) : ${B.length} rows, ${sb.size} files, ${tB.toFixed(0)}ms`)
console.log(`only in A: ${onlyA.length}   only in B: ${onlyB.length}`)
console.log(`EQUIVALENT: ${onlyA.length === 0 && onlyB.length === 0}`)
if (onlyA.length || onlyB.length) {
  console.log("  sample onlyA:", onlyA.slice(0, 3))
  console.log("  sample onlyB:", onlyB.slice(0, 3))
  // how do they differ as ROWS (not files)?
  const ra = db.prepare(
    `SELECT COUNT(*) c FROM brain_relationship r ${IDX}
     JOIN brain_symbol s ON s.id = r.source_symbol_id
     JOIN brain_symbol t ON t.id = r.target_symbol_id
     WHERE ${uf} AND ${CLEAN} AND s.file_id IS NOT NULL AND t.file_id IS NOT NULL AND s.file_id <> t.file_id AND r.is_cross_file <> 1`
  ).get(BIND) as any
  const rb = db.prepare(
    `SELECT COUNT(*) c FROM brain_relationship r ${IDX}
     JOIN brain_symbol s ON s.id = r.source_symbol_id
     JOIN brain_symbol t ON t.id = r.target_symbol_id
     WHERE ${uf} AND ${CLEAN} AND s.file_id IS NOT NULL AND t.file_id IS NOT NULL AND s.file_id = t.file_id AND r.is_cross_file = 1`
  ).get(BIND) as any
  console.log(`  cross-file-by-join but is_cross_file<>1: ${ra.c}`)
  console.log(`  same-file-by-join but is_cross_file=1  : ${rb.c}`)
}
