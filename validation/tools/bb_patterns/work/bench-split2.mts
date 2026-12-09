import Database from "better-sqlite3"
const db = new Database(process.argv[2], { readonly: true, fileMustExist: true })
const projectId = process.argv[3]
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const tp: Record<string,string> = {}
const tl = USAGE.map((t,i)=>{tp[`t${i}`]=t; return `@t${i}`}).join(",")
const BIND = { projectId, minConf: 0.7, ...tp }
const G = `(CASE WHEN r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id = r.target_symbol_id THEN 'selfLoop' WHEN r.evidence_class = 'inferred' THEN 'inferred' WHEN r.confidence < @minConf THEN 'lowConfidence' ELSE NULL END)`
const CLEAN = `${G} IS NULL`
const uf = `r.project_id = @projectId AND r.relationship_type IN (${tl})`
const COV = "INDEXED BY brain_rel_pattern_cover_idx"

const CUR = `SELECT r.relationship_type AS rt, r.target_symbol_id AS id, r.target_external AS ext,
  MAX(CASE WHEN ${CLEAN} AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS used,
  MAX(CASE WHEN ${CLEAN} AND r.target_external IS NOT NULL THEN 1 ELSE 0 END) AS cleanExt,
  MAX(CASE WHEN r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id <> r.target_symbol_id THEN 1 ELSE 0 END) AS incoming
  FROM brain_relationship r ${COV} WHERE ${uf} GROUP BY r.relationship_type, r.target_symbol_id, r.target_external`
const A = `SELECT r.target_symbol_id AS id FROM brain_relationship r ${COV}
  WHERE ${uf} AND r.target_symbol_id IS NOT NULL AND ${CLEAN} AND r.source_symbol_id IS NOT NULL GROUP BY r.target_symbol_id`
const B = `SELECT r.target_symbol_id AS id FROM brain_relationship r ${COV}
  WHERE ${uf} AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id <> r.target_symbol_id GROUP BY r.target_symbol_id`

const cur: any[] = db.prepare(CUR).all(BIND)
// engine semantics exactly: id !== null guards
const curUsed = new Set(cur.filter(r=>r.id!==null && r.used).map(r=>r.id))
const curInc = new Set(cur.filter(r=>r.id!==null && r.incoming).map(r=>r.id))
const aUsed = new Set((db.prepare(A).all(BIND) as any[]).map(r=>r.id))
const bInc = new Set((db.prepare(B).all(BIND) as any[]).map(r=>r.id))
console.log("cur rows with NULL id:", cur.filter(r=>r.id===null).length)
console.log(JSON.stringify({ used:{cur:curUsed.size, split:aUsed.size, equal:curUsed.size===aUsed.size && [...curUsed].every(v=>aUsed.has(v))}, incoming:{cur:curInc.size, split:bInc.size, equal:curInc.size===bInc.size && [...curInc].every(v=>bInc.has(v))} }))
// B uses the engine's ORIGINAL incoming predicate (source IS NOT NULL AND <> target), matching semantics
