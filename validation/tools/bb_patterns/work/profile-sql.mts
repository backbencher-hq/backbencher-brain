// Profile each statement orphans.ts runs, against a real index, byte read-only.
import Database from "better-sqlite3"
const db = new Database(process.argv[2], { readonly: true, fileMustExist: true })
const projectId = process.argv[3]
const times: Array<[string, number]> = []
function timed<T>(label: string, fn: () => T): T {
  const t0 = performance.now()
  const r = fn()
  times.push([label, performance.now() - t0])
  return r
}
const USAGE_TYPES = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const MIN_EDGE_CONFIDENCE = 0.7
const typeParams: Record<string,string> = {}
const typeList = USAGE_TYPES.map((t,i)=>{typeParams[`t${i}`]=t; return `@t${i}`}).join(",")
const usageFilter = `r.project_id = @projectId AND r.relationship_type IN (${typeList})`
const GATE_SQL = `(CASE WHEN r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id = r.target_symbol_id THEN 'selfLoop' WHEN r.evidence_class = 'inferred' THEN 'inferred' WHEN r.confidence < @minConf THEN 'lowConfidence' ELSE NULL END)`
const CLEAN_SQL = `${GATE_SQL} IS NULL`
const BIND = { projectId, minConf: MIN_EDGE_CONFIDENCE, ...typeParams }
const NOT_SELF_LOOP_SQL = `(r.target_symbol_id IS NOT NULL AND (r.source_symbol_id IS NULL OR r.source_symbol_id <> r.target_symbol_id))`

const files = timed("1-files", () => db.prepare("SELECT id, relative_path AS relativePath, language, line_count AS lineCount FROM brain_file WHERE project_id = ?").all(projectId) as any[])
console.log("files:", files.length)
const reported = ["function","method","class","interface","struct","enum"]
const symbols = timed("2-symbols", () => db.prepare(
  "SELECT s.id, s.name, s.symbol_type AS symbolType, s.visibility, COALESCE(s.line_start,0) AS line, COALESCE(s.line_end,0) AS lineEnd, f.relative_path AS file, f.id AS fileId, f.language AS language, f.line_count AS fileLineCount " +
  "FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE s.project_id = ? AND s.symbol_type IN (" + reported.map(()=>"?").join(",") + ")",
).all(projectId, ...reported) as any[])
console.log("symbols:", symbols.length)
{
  const rows = timed("3-refusal-counters", () => db.prepare(
    `SELECT r.relationship_type AS rt, ${GATE_SQL} AS reason, r.target_symbol_id AS id, COUNT(*) AS n FROM brain_relationship r WHERE ${usageFilter} AND ${GATE_SQL} IS NOT NULL GROUP BY r.relationship_type, reason, r.target_symbol_id`).all(BIND) as any[])
  console.log("3 rows:", rows.length)
}
{
  const rows = timed("4-used-incoming", () => db.prepare(
    `SELECT r.target_symbol_id AS id, MAX(CASE WHEN ${CLEAN_SQL} AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS used, MAX(CASE WHEN r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id <> r.target_symbol_id THEN 1 ELSE 0 END) AS incoming FROM brain_relationship r WHERE ${usageFilter} AND r.target_symbol_id IS NOT NULL GROUP BY r.target_symbol_id`).all(BIND) as any[])
  console.log("4 rows:", rows.length)
}
{
  const rows = timed("5-externals", () => db.prepare(`SELECT DISTINCT r.target_external AS ext FROM brain_relationship r WHERE ${usageFilter} AND ${CLEAN_SQL} AND r.target_external IS NOT NULL`).all(BIND) as any[])
  console.log("5 rows:", rows.length)
}
{
  const rows = timed("6-names", () => db.prepare(`SELECT DISTINCT t.name AS name FROM brain_relationship r JOIN brain_symbol t ON t.id = r.target_symbol_id WHERE ${usageFilter} AND ${CLEAN_SQL} AND r.source_symbol_id IS NULL`).all(BIND) as any[])
  console.log("6 rows:", rows.length)
}
{
  const rows = timed("7-fileIncomingUsage", () => db.prepare(`SELECT t.file_id AS f, COUNT(*) AS edges, COUNT(DISTINCT COALESCE(r.source_symbol_id, '?')) AS sources FROM brain_relationship r JOIN brain_symbol t ON t.id = r.target_symbol_id WHERE ${usageFilter} AND ${NOT_SELF_LOOP_SQL} AND t.file_id IS NOT NULL GROUP BY t.file_id`).all(BIND) as any[])
  console.log("7 rows:", rows.length)
}
{
  const rows = timed("8-referencedFiles", () => db.prepare(`SELECT DISTINCT t.file_id AS f FROM brain_relationship r JOIN brain_symbol s ON s.id = r.source_symbol_id JOIN brain_symbol t ON t.id = r.target_symbol_id WHERE ${usageFilter} AND ${CLEAN_SQL} AND s.file_id IS NOT NULL AND t.file_id IS NOT NULL AND s.file_id <> t.file_id`).all(BIND) as any[])
  console.log("8 rows:", rows.length)
}
{
  const rows = timed("9-importTargets", () => db.prepare("SELECT r.target_external AS ext, r.source_symbol_id AS src, s.file_id AS srcFile FROM brain_relationship r LEFT JOIN brain_symbol s ON s.id = r.source_symbol_id WHERE r.project_id = ? AND r.relationship_type = 'imports'").all(projectId) as any[])
  console.log("9 rows:", rows.length)
}
{
  const rows = timed("10-allDeclRows", () => db.prepare("SELECT id, name, file_id AS fileId FROM brain_symbol WHERE project_id = ?").all(projectId) as any[])
  console.log("10 rows:", rows.length)
}
{
  const rows = timed("11-qualifiedCalls", () => db.prepare("SELECT file_id AS fileId, qualified_calls AS calls FROM brain_symbol WHERE project_id = ? AND qualified_calls IS NOT NULL").all(projectId) as any[])
  console.log("11 rows:", rows.length)
}
{
  const rows = timed("12-brainImport", () => db.prepare("SELECT file_id AS fileId, import_path AS importPath FROM brain_import WHERE project_id = ?").all(projectId) as any[])
  console.log("12 rows:", rows.length)
}
times.sort((a,b)=>b[1]-a[1])
let total = 0
for (const [l,ms] of times) { total += ms; console.log(ms.toFixed(0).padStart(7), "ms ", l) }
console.log("TOTAL(ms):", total.toFixed(0))
