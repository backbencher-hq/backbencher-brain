// PATT-001: time each statement of the CURRENT engine (post covering-index work).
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
const NSL = `(r.target_symbol_id IS NOT NULL AND (r.source_symbol_id IS NULL OR r.source_symbol_id <> r.target_symbol_id))`
const COV = "INDEXED BY brain_rel_pattern_cover_idx"
const T: Array<[string,number]> = []
const t = (l: string, fn: ()=>any) => { const t0=performance.now(); const r=fn(); T.push([l, performance.now()-t0]); return r }
const count = (l:string, sql:string, b:any=BIND) => { const r = t(l, () => db.prepare(sql).get(b)) as any; return Object.values(r)[0] as number }
console.log("usage rows:", count("c-usage", `SELECT COUNT(*) c FROM brain_relationship r ${COV} WHERE ${uf}`))
t("A-files", ()=>db.prepare("SELECT id, relative_path AS relativePath, language, line_count AS lineCount FROM brain_file WHERE project_id = ?").all(projectId))
t("B-symbols", ()=>db.prepare(`SELECT s.id,s.name,s.symbol_type AS symbolType,s.visibility,COALESCE(s.line_start,0) AS line,COALESCE(s.line_end,0) AS lineEnd,f.relative_path AS file,f.id AS fileId,f.language AS language,f.line_count AS fileLineCount FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND s.symbol_type IN ('function','method','class','interface','struct','enum')`).all(projectId))
t("P1-refusalCounters", ()=>db.prepare(`SELECT r.relationship_type AS rt, ${GATE} AS reason, r.target_symbol_id AS id, COUNT(*) AS n FROM brain_relationship r ${COV} WHERE ${uf} AND ${GATE} IS NOT NULL GROUP BY r.relationship_type, reason, r.target_symbol_id`).all(BIND))
t("P2-usageChannels", ()=>db.prepare(`SELECT r.relationship_type AS rt, r.target_symbol_id AS id, r.target_external AS ext, MAX(CASE WHEN ${CLEAN} AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS used, MAX(CASE WHEN ${CLEAN} AND r.target_external IS NOT NULL THEN 1 ELSE 0 END) AS cleanExt, MAX(CASE WHEN r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id <> r.target_symbol_id THEN 1 ELSE 0 END) AS incoming FROM brain_relationship r ${COV} WHERE ${uf} GROUP BY r.relationship_type, r.target_symbol_id, r.target_external`).all(BIND))
t("P3-nameChannel", ()=>db.prepare(`SELECT DISTINCT t.name AS name FROM brain_relationship r ${COV} JOIN brain_symbol t ON t.id = r.target_symbol_id WHERE ${uf} AND ${CLEAN} AND r.source_symbol_id IS NULL`).all(BIND))
t("P4-fileCoverage", ()=>db.prepare(`SELECT t.file_id AS f, COUNT(*) AS edges, COUNT(DISTINCT COALESCE(r.source_symbol_id,'?')) AS sources FROM brain_relationship r ${COV} JOIN brain_symbol t ON t.id=r.target_symbol_id WHERE ${uf} AND ${NSL} AND t.file_id IS NOT NULL GROUP BY t.file_id`).all(BIND))
t("P5-referencedFiles", ()=>db.prepare(`SELECT DISTINCT t.file_id AS f FROM brain_relationship r ${COV} JOIN brain_symbol s ON s.id=r.source_symbol_id JOIN brain_symbol t ON t.id=r.target_symbol_id WHERE ${uf} AND ${CLEAN} AND s.file_id IS NOT NULL AND t.file_id IS NOT NULL AND s.file_id <> t.file_id`).all(BIND))
t("J1-allDeclRows", ()=>db.prepare("SELECT id, name, file_id AS fileId FROM brain_symbol WHERE project_id = ?").all(projectId))
t("J2-qualifiedCalls", ()=>db.prepare("SELECT file_id AS fileId, qualified_calls AS calls FROM brain_symbol WHERE project_id = ? AND qualified_calls IS NOT NULL").all(projectId))
t("J3-brainImport", ()=>db.prepare("SELECT file_id AS fileId, import_path AS importPath FROM brain_import WHERE project_id = ?").all(projectId))
t("H-partialParseFiles", ()=>db.prepare(`SELECT f.relative_path AS rel FROM brain_file f WHERE f.project_id=? AND (f.has_syntax_errors=1 OR (COALESCE(f.line_count,0)>0 AND EXISTS (SELECT 1 FROM brain_symbol s WHERE s.file_id=f.id AND COALESCE(s.line_end,0)>f.line_count)))`).all(projectId))
t("H2-parseCompleteness", ()=>db.prepare(`SELECT COUNT(*) AS c FROM brain_file f WHERE f.project_id=? AND (f.has_syntax_errors=1 OR (COALESCE(f.line_count,0)>0 AND EXISTS (SELECT 1 FROM brain_symbol s WHERE s.file_id=f.id AND COALESCE(s.line_end,0)>f.line_count)))`).get(projectId))
t("H3-storeBound", ()=>db.prepare(`SELECT COUNT(*) AS bound FROM brain_relationship WHERE project_id=? AND relationship_type='imports' AND target_symbol_id IS NOT NULL`).get(projectId))
T.sort((a,b)=>b[1]-a[1])
for (const [l,ms] of T) console.log(`${ms.toFixed(0).padStart(8)} ms  ${l}`)
console.log(`${T.reduce((s,[,m])=>s+m,0).toFixed(0).padStart(8)} ms  TOTAL`)
