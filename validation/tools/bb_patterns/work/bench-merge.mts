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
const A = `SELECT r.target_symbol_id AS id FROM brain_relationship r ${COV} WHERE ${uf} AND r.target_symbol_id IS NOT NULL AND ${CLEAN} AND r.source_symbol_id IS NOT NULL GROUP BY r.target_symbol_id`
const B = `SELECT r.target_symbol_id AS id FROM brain_relationship r ${COV} WHERE ${uf} AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id IS NOT NULL AND r.source_symbol_id <> r.target_symbol_id GROUP BY r.target_symbol_id`
// MERGED: group on target only; both predicates as MAX
const M = `SELECT r.target_symbol_id AS id,
  MAX(CASE WHEN ${CLEAN} AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS used,
  MAX(CASE WHEN r.source_symbol_id IS NOT NULL AND r.source_symbol_id <> r.target_symbol_id THEN 1 ELSE 0 END) AS incoming
  FROM brain_relationship r ${COV} WHERE ${uf} AND r.target_symbol_id IS NOT NULL GROUP BY r.target_symbol_id`
const plan = (s:string)=>(db.prepare("EXPLAIN QUERY PLAN "+s).all(BIND) as any[]).map(r=>r.detail).join(" | ")
console.log("plan M:", plan(M))
const times: Record<string, number[]> = { A: [], B: [], M: [] }
for (let i=0;i<4;i++){
  for (const [k,s] of [["A",A],["B",B],["M",M]] as const) { const t0=performance.now(); db.prepare(s).all(BIND); if(i>0) times[k].push(performance.now()-t0) }
}
for (const k of ["A","B","M"]) { const v=times[k].sort((a,b)=>a-b); console.log(k, "min", v[0].toFixed(0), "med", v[Math.floor(v.length/2)].toFixed(0)) }
const m: any[] = db.prepare(M).all(BIND)
const a = new Set((db.prepare(A).all(BIND) as any[]).map(r=>r.id))
const b = new Set((db.prepare(B).all(BIND) as any[]).map(r=>r.id))
const mU = new Set(m.filter(r=>r.used).map(r=>r.id)), mI = new Set(m.filter(r=>r.incoming).map(r=>r.id))
const eq = (x:Set<any>,y:Set<any>)=>x.size===y.size&&[...x].every(v=>y.has(v))
console.log(JSON.stringify({ mergedVsaUsed: eq(mU,a), mergedVsbIncoming: eq(mI,b), sizes:{a:a.size,b:b.size,mU:mU.size,mI:mI.size}, mergedRows:m.length, sumSeparate: a.size+b.size }))
console.log("SEPARATE(A+B) min sum:", (times.A.sort((x,y)=>x-y)[0]+times.B.sort((x,y)=>x-y)[0]).toFixed(0), "MERGED min:", times.M.sort((x,y)=>x-y)[0].toFixed(0))
