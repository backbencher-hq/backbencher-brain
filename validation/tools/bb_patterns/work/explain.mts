import Database from "better-sqlite3"
const db = new Database(process.argv[2], { readonly: true, fileMustExist: true })
const projectId = process.argv[3]
const USAGE_TYPES = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const MIN=0.7
const tp: Record<string,string> = {}
const tl = USAGE_TYPES.map((t,i)=>{tp[`t${i}`]=t; return `@t${i}`}).join(",")
const uf = `r.project_id = @projectId AND r.relationship_type IN (${tl})`
const GATE = `(CASE WHEN r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id = r.target_symbol_id THEN 'selfLoop' WHEN r.evidence_class = 'inferred' THEN 'inferred' WHEN r.confidence < @minConf THEN 'lowConfidence' ELSE NULL END)`
const CLEAN = `${GATE} IS NULL`
const BIND = { projectId, minConf: MIN, ...tp }
const q = (label: string, sql: string) => {
  console.log("\n=== " + label)
  const rows = db.prepare("EXPLAIN QUERY PLAN " + sql).all(BIND) as any[]
  for (const r of rows) console.log("   ", r.detail)
}
q("1 refusal counters", `SELECT r.relationship_type AS rt, ${GATE} AS reason, r.target_symbol_id AS id, COUNT(*) AS n FROM brain_relationship r WHERE ${uf} AND ${GATE} IS NOT NULL GROUP BY r.relationship_type, reason, r.target_symbol_id`)
q("2 used/incoming", `SELECT r.target_symbol_id AS id, MAX(CASE WHEN ${CLEAN} AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS used FROM brain_relationship r WHERE ${uf} AND r.target_symbol_id IS NOT NULL GROUP BY r.target_symbol_id`)
q("6 externals", `SELECT DISTINCT r.target_external AS ext FROM brain_relationship r WHERE ${uf} AND ${CLEAN} AND r.target_external IS NOT NULL`)
q("7 names", `SELECT DISTINCT t.name AS name FROM brain_relationship r JOIN brain_symbol t ON t.id = r.target_symbol_id WHERE ${uf} AND ${CLEAN} AND r.source_symbol_id IS NULL`)
q("8 fileIncomingUsage", `SELECT t.file_id AS f, COUNT(*) AS edges FROM brain_relationship r JOIN brain_symbol t ON t.id = r.target_symbol_id WHERE ${uf} AND t.file_id IS NOT NULL GROUP BY t.file_id`)
q("9 referencedFiles", `SELECT DISTINCT t.file_id AS f FROM brain_relationship r JOIN brain_symbol s ON s.id = r.source_symbol_id JOIN brain_symbol t ON t.id = r.target_symbol_id WHERE ${uf} AND ${CLEAN} AND s.file_id IS NOT NULL AND t.file_id IS NOT NULL AND s.file_id <> t.file_id`)
q("10 importTargets", `SELECT r.target_external AS ext, r.source_symbol_id AS src, s.file_id AS srcFile FROM brain_relationship r LEFT JOIN brain_symbol s ON s.id = r.source_symbol_id WHERE r.project_id = @projectId AND r.relationship_type = 'imports'`)
q("11 allDeclRows", `SELECT id, name, file_id AS fileId FROM brain_symbol WHERE project_id = @projectId`)
q("12 qualifiedCalls", `SELECT file_id AS fileId, qualified_calls AS calls FROM brain_symbol WHERE project_id = @projectId AND qualified_calls IS NOT NULL`)
q("13 brainImport", `SELECT file_id AS fileId, import_path AS importPath FROM brain_import WHERE project_id = @projectId`)
q("14 symbols", `SELECT s.id FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE s.project_id = @projectId AND s.symbol_type IN ('function','method','class','interface','struct','enum')`)
