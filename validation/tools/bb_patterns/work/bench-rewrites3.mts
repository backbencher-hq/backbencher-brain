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
const NL = `(r.target_symbol_id IS NOT NULL AND (r.source_symbol_id IS NULL OR r.source_symbol_id <> r.target_symbol_id))`
const COV = "INDEXED BY brain_rel_pattern_cover_idx"
const T: Array<[string,number,string]> = []
const t = (l: string, n: string, fn: ()=>any) => { const t0=performance.now(); const r=fn(); T.push([l, performance.now()-t0, n]); return r }
const plan = (sql: string, b: any = BIND) => (db.prepare("EXPLAIN QUERY PLAN "+sql).all(b) as any[]).map(r=>r.detail).join(" | ")

// candidate: single streaming GROUP BY on ONE column, MAX over the two predicates
const oneCol = `SELECT r.target_symbol_id AS id,
  MAX(CASE WHEN ${CLEAN} AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS used,
  MAX(CASE WHEN r.source_symbol_id IS NULL OR r.source_symbol_id <> r.target_symbol_id THEN 1 ELSE 0 END) AS incoming
  FROM brain_relationship r ${COV} WHERE ${uf} AND r.target_symbol_id IS NOT NULL GROUP BY r.target_symbol_id`
const a = t("R1-one-col-groupby", "replaces used+incoming", () => db.prepare(oneCol).all(BIND)) as any[]
console.log("R1 plan:", plan(oneCol), "rows:", a.length, "used:", a.filter(r=>r.used).length)

// candidate: externals as its own DISTINCT over cover (needed for names)
const extAll = `SELECT DISTINCT r.target_external AS ext FROM brain_relationship r ${COV} WHERE ${uf} AND ${CLEAN} AND r.target_external IS NOT NULL`
const b = t("R2-ext-distinct-cover", "replaces inline ext grouping", () => db.prepare(extAll).all(BIND)) as any[]
console.log("R2 plan:", plan(extAll), "rows:", b.length)

// candidate: symbols from brain_symbol alone + tiny file join, using type index
const symNoJoin = `SELECT s.id, s.name, s.symbol_type AS symbolType, s.visibility, COALESCE(s.line_start,0) AS line, COALESCE(s.line_end,0) AS lineEnd, s.file_id AS fileId, COALESCE(s.line_end,0)-COALESCE(s.line_start,0) AS loc FROM brain_symbol s WHERE s.project_id=? AND s.symbol_type IN ('function','method','class','interface','struct','enum')`
const c = t("R3-symbols-no-file-join", "file attrs joined in JS from 5.7k rows", () => db.prepare(symNoJoin).all(projectId)) as any[]
console.log("R3 plan:", plan(symNoJoin, [projectId]), "rows:", c.length)

// candidate: fileCoverage without COUNT(DISTINCT) temp btree
const fc = `SELECT t.file_id AS f, COUNT(*) AS edges FROM brain_relationship r ${COV} JOIN brain_symbol t ON t.id=r.target_symbol_id WHERE ${uf} AND ${NL} AND t.file_id IS NOT NULL GROUP BY t.file_id`
const d = t("R4-fileCoverage-simple", "drops COUNT(DISTINCT src)", () => db.prepare(fc).all(BIND)) as any[]
console.log("R4 plan:", plan(fc), "rows:", d.length)

// candidate: referencedFiles target-only
const rf = `SELECT DISTINCT t.file_id AS f FROM brain_relationship r ${COV} JOIN brain_symbol t ON t.id=r.target_symbol_id WHERE ${uf} AND ${CLEAN} AND r.source_symbol_id IS NOT NULL AND t.file_id IS NOT NULL`
const e = t("R5-refFiles-target-only", "", () => db.prepare(rf).all(BIND)) as any[]
console.log("R5 rows:", e.length)

// candidate: J1 restricted to files that are import targets OR declared-name need -> measure raw vs filtered
const j1 = `SELECT s.id, s.name, s.file_id AS fileId FROM brain_symbol s WHERE s.project_id=?`
const f = t("R6-allDecl-narrow-cols", "", () => db.prepare(j1).all(projectId)) as any[]
console.log("R6 rows:", f.length)
console.log("--- second warm pass ---")
for (const [label, sql] of [["R1",oneCol],["R2",extAll],["R4",fc],["R5",rf]] as const) t(label+"-warm", "", () => db.prepare(sql).all(BIND))
t("R3-warm", "", () => db.prepare(symNoJoin).all(projectId))
t("R6-warm", "", () => db.prepare(j1).all(projectId))
T.sort((x,y)=>y[1]-x[1])
for (const [l,ms,n] of T) console.log(`${ms.toFixed(0).padStart(8)} ms  ${l.padEnd(26)} ${n}`)
