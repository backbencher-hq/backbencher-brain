import Database from "better-sqlite3"
const db = new Database(process.argv[2], { readonly: true, fileMustExist: true })
const projectId = process.argv[3]
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const tp: Record<string,string> = {}
const tl = USAGE.map((t,i)=>{tp[`t${i}`]=t; return `@t${i}`}).join(",")
const BIND = { projectId, minConf: 0.7, ...tp }
const CLEAN = `(CASE WHEN r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id = r.target_symbol_id THEN 'selfLoop' WHEN r.evidence_class = 'inferred' THEN 'inferred' WHEN r.confidence < @minConf THEN 'lowConfidence' ELSE NULL END) IS NULL`
const uf = `r.project_id = @projectId AND r.relationship_type IN (${tl})`
const COV = "INDEXED BY brain_rel_pattern_cover_idx"
const q = (l:string,s:string)=>console.log(`=== ${l}\n    `+(db.prepare("EXPLAIN QUERY PLAN "+s).all(BIND) as any[]).map(r=>r.detail).join("\n    "))
q("usedRows(NEW)", `SELECT r.target_symbol_id AS id FROM brain_relationship r ${COV} WHERE ${uf} AND r.target_symbol_id IS NOT NULL AND ${CLEAN} AND r.source_symbol_id IS NOT NULL GROUP BY r.target_symbol_id`)
q("incomingRows(NEW)", `SELECT r.target_symbol_id AS id FROM brain_relationship r ${COV} WHERE ${uf} AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id <> r.target_symbol_id GROUP BY r.target_symbol_id`)
q("externalRows(NEW)", `SELECT r.target_external AS ext FROM brain_relationship r ${COV} WHERE ${uf} AND ${CLEAN} AND r.target_external IS NOT NULL GROUP BY r.target_external`)
// Timing with min-of-3 to defeat IO noise
const T: Array<[string,number]> = []
for (let i=0;i<3;i++){
  for (const [l,s] of [["used",`SELECT r.target_symbol_id AS id FROM brain_relationship r ${COV} WHERE ${uf} AND r.target_symbol_id IS NOT NULL AND ${CLEAN} AND r.source_symbol_id IS NOT NULL GROUP BY r.target_symbol_id`],
                       ["incoming",`SELECT r.target_symbol_id AS id FROM brain_relationship r ${COV} WHERE ${uf} AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id <> r.target_symbol_id GROUP BY r.target_symbol_id`],
                       ["external",`SELECT r.target_external AS ext FROM brain_relationship r ${COV} WHERE ${uf} AND ${CLEAN} AND r.target_external IS NOT NULL GROUP BY r.target_external`]] as const) {
    const t0=performance.now(); const n=(db.prepare(s).all(BIND) as any[]).length; const ms=performance.now()-t0
    if(i>0) T.push([`${l}#${i}(${n})`, Math.round(ms)])
  }
}
T.sort((a,b)=>a[1]-b[1]); console.log(T.map(([l,ms])=>`${String(ms).padStart(6)} ms ${l}`).join("\n"))
