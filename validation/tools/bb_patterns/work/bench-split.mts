// Split the one big aggregate into the smallest set of single-purpose scans.
// A streaming GROUP BY on ONE indexed column avoids SQLite's temp b-tree AND
// its per-row heap lookup; multiple such scans each cost ~1 index pass.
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
const T: Array<[string,number,number]> = []
const t = (l:string,fn:()=>any)=>{const t0=performance.now();const r=fn();T.push([l,performance.now()-t0,(r as any)?.length ?? 0]);return r}
const plan = (s:string)=>(db.prepare("EXPLAIN QUERY PLAN "+s).all(BIND) as any[]).map(r=>r.detail).join(" | ")

// current: one 3-column GROUP BY with two CASE MAXes (temp b-tree over 619k rows)
const CUR = `SELECT r.relationship_type AS rt, r.target_symbol_id AS id, r.target_external AS ext,
  MAX(CASE WHEN ${CLEAN} AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS used,
  MAX(CASE WHEN ${CLEAN} AND r.target_external IS NOT NULL THEN 1 ELSE 0 END) AS cleanExt,
  MAX(CASE WHEN r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id <> r.target_symbol_id THEN 1 ELSE 0 END) AS incoming
  FROM brain_relationship r ${COV} WHERE ${uf} GROUP BY r.relationship_type, r.target_symbol_id, r.target_external`

// A: used ids only — streaming GROUP BY on target_symbol_id, filtered in WHERE
const A = `SELECT r.target_symbol_id AS id FROM brain_relationship r ${COV}
  WHERE ${uf} AND r.target_symbol_id IS NOT NULL AND ${CLEAN} AND r.source_symbol_id IS NOT NULL
  GROUP BY r.target_symbol_id`
// B: incoming ids only — any anchored non-self-loop row
const B = `SELECT r.target_symbol_id AS id FROM brain_relationship r ${COV}
  WHERE ${uf} AND r.target_symbol_id IS NOT NULL AND (r.source_symbol_id IS NULL OR r.source_symbol_id <> r.target_symbol_id)
  GROUP BY r.target_symbol_id`
// C: externals only — clean rows carrying an external name
const C = `SELECT r.target_external AS ext FROM brain_relationship r ${COV}
  WHERE ${uf} AND ${CLEAN} AND r.target_external IS NOT NULL GROUP BY r.target_external`

t("CUR-one-3col-groupby", ()=>db.prepare(CUR).all(BIND))
t("A-used-streaming", ()=>db.prepare(A).all(BIND))
t("B-incoming-streaming", ()=>db.prepare(B).all(BIND))
t("C-ext-streaming", ()=>db.prepare(C).all(BIND))
console.log("plan CUR:", plan(CUR))
console.log("plan A  :", plan(A))
console.log("plan C  :", plan(C))
console.log("--- warm ---")
t("CUR2", ()=>db.prepare(CUR).all(BIND))
t("A2", ()=>db.prepare(A).all(BIND))
t("B2", ()=>db.prepare(B).all(BIND))
t("C2", ()=>db.prepare(C).all(BIND))
T.sort((x,y)=>y[1]-x[1]); for (const [l,ms,n] of T) console.log(`${ms.toFixed(0).padStart(7)} ms  ${l.padEnd(24)} rows=${n}`)

// Agreement check: A/B/C union vs CUR
const cur: any[] = db.prepare(CUR).all(BIND)
const a: any[] = db.prepare(A).all(BIND), b: any[] = db.prepare(B).all(BIND), c: any[] = db.prepare(C).all(BIND)
const curUsed = new Set(cur.filter(r=>r.used).map(r=>r.id))
const aUsed = new Set(a.map(r=>r.id))
const curInc = new Set(cur.filter(r=>r.incoming).map(r=>r.id))
const bInc = new Set(b.map(r=>r.id))
const curExt = new Set(cur.filter(r=>r.cleanExt && r.ext!==null).map(r=>r.ext))
const cExt = new Set(c.map(r=>r.ext))
const eq = (x: Set<any>, y: Set<any>) => x.size===y.size && [...x].every(v=>y.has(v))
console.log(JSON.stringify({ used: {cur:curUsed.size, split:aUsed.size, equal:eq(curUsed,aUsed)}, incoming:{cur:curInc.size, split:bInc.size, equal:eq(curInc,bInc)}, ext:{cur:curExt.size, split:cExt.size, equal:eq(curExt,cExt)} }))
