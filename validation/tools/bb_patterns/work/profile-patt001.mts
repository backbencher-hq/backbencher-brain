// PATT-001 measurement: where does the bb_patterns scan time go on a real index?
// Read-only. Usage: npx tsx profile-patt001.mts <dbPath> <projectId> [repeats]
import Database from "better-sqlite3"

const dbPath = process.argv[2]
const projectId = process.argv[3]
const repeats = Number(process.argv[4] ?? 1)
const db = new Database(dbPath, { readonly: true, fileMustExist: true })
db.pragma("query_only = true")

const now = () => performance.now()
const rowsOut: string[] = []
const T: Array<[string, number, string]> = []
const timed = <T2>(label: string, note: string, fn: () => T2): T2 => {
  const t0 = now()
  const r = fn()
  T.push([label, now() - t0, note])
  return r
}

const USAGE = ["calls", "instantiates", "extends", "implements", "uses", "references", "imports", "overrides", "renders", "decorates", "mixes_in"]
const tp: Record<string, string> = {}
const tl = USAGE.map((t, i) => {
  tp[`t${i}`] = t
  return `@t${i}`
}).join(",")
const BIND = { projectId, minConf: 0.7, ...tp }
const GATE = `(CASE WHEN r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id = r.target_symbol_id THEN 'selfLoop' WHEN r.evidence_class = 'inferred' THEN 'inferred' WHEN r.confidence < @minConf THEN 'lowConfidence' ELSE NULL END)`
const CLEAN = `${GATE} IS NULL`
const uf = `r.project_id = @projectId AND r.relationship_type IN (${tl})`
const NSL = `(r.target_symbol_id IS NOT NULL AND (r.source_symbol_id IS NULL OR r.source_symbol_id <> r.target_symbol_id))`
const REPORTED = "('function','method','class','interface','struct','enum')"

const facts = db.prepare(`SELECT
  (SELECT COUNT(*) FROM brain_file WHERE project_id=@p) AS files,
  (SELECT COUNT(*) FROM brain_symbol WHERE project_id=@p) AS symbols,
  (SELECT COUNT(*) FROM brain_relationship WHERE project_id=@p) AS rels,
  (SELECT COUNT(*) FROM brain_import WHERE project_id=@p) AS imports`).get({ p: projectId }) as any

console.log(`DB ${dbPath}`)
console.log(`project ${projectId}`)
console.log(`facts files=${facts.files} symbols=${facts.symbols} rels=${facts.rels} imports=${facts.imports}`)

for (let run = 0; run < repeats; run++) {
  T.length = 0
  // ---- statements copied verbatim (in shape) from src/intelligence/patterns/orphans.ts
  timed("A-files", "SELECT brain_file", () =>
    db.prepare("SELECT id, relative_path AS relativePath, language, line_count AS lineCount FROM brain_file WHERE project_id = ?").all(projectId),
  )
  timed("B-symbols", "reported 6 types JOIN brain_file", () =>
    db.prepare(`SELECT s.id, s.name, s.symbol_type AS symbolType, s.visibility, COALESCE(s.line_start,0) AS line,
      COALESCE(s.line_end,0) AS lineEnd, f.relative_path AS file, f.id AS fileId, f.language AS language, f.line_count AS fileLineCount
      FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id WHERE s.project_id = ? AND s.symbol_type IN ${REPORTED}`).all(projectId),
  )
  timed("Q1-refusal-counters", "GROUP BY type,gate,target", () =>
    db.prepare(`SELECT r.relationship_type AS rt, ${GATE} AS reason, r.target_symbol_id AS id, COUNT(*) AS n
      FROM brain_relationship r WHERE ${uf} AND ${GATE} IS NOT NULL
      GROUP BY r.relationship_type, reason, r.target_symbol_id`).all(BIND),
  )
  timed("Q2-used+incoming", "GROUP BY target_symbol_id", () =>
    db.prepare(`SELECT r.target_symbol_id AS id,
      MAX(CASE WHEN ${CLEAN} AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS used,
      MAX(CASE WHEN r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id <> r.target_symbol_id THEN 1 ELSE 0 END) AS incoming
      FROM brain_relationship r WHERE ${uf} AND r.target_symbol_id IS NOT NULL GROUP BY r.target_symbol_id`).all(BIND),
  )
  timed("Q3-externals-DISTINCT", "DISTINCT target_external, no index on it", () =>
    db.prepare(`SELECT DISTINCT r.target_external AS ext FROM brain_relationship r WHERE ${uf} AND ${CLEAN} AND r.target_external IS NOT NULL`).all(BIND),
  )
  timed("Q4-names-DISTINCT", "JOIN brain_symbol t, source NULL", () =>
    db.prepare(`SELECT DISTINCT t.name AS name FROM brain_relationship r JOIN brain_symbol t ON t.id = r.target_symbol_id
      WHERE ${uf} AND ${CLEAN} AND r.source_symbol_id IS NULL`).all(BIND),
  )
  timed("Q5-fileIncomingUsage", "JOIN t GROUP BY t.file_id COUNT DISTINCT src", () =>
    db.prepare(`SELECT t.file_id AS f, COUNT(*) AS edges, COUNT(DISTINCT COALESCE(r.source_symbol_id,'?')) AS sources
      FROM brain_relationship r JOIN brain_symbol t ON t.id = r.target_symbol_id
      WHERE ${uf} AND ${NSL} AND t.file_id IS NOT NULL GROUP BY t.file_id`).all(BIND),
  )
  timed("Q6-referencedFiles", "3-way join DISTINCT t.file_id", () =>
    db.prepare(`SELECT DISTINCT t.file_id AS f FROM brain_relationship r
      JOIN brain_symbol s ON s.id = r.source_symbol_id JOIN brain_symbol t ON t.id = r.target_symbol_id
      WHERE ${uf} AND ${CLEAN} AND s.file_id IS NOT NULL AND t.file_id IS NOT NULL AND s.file_id <> t.file_id`).all(BIND),
  )
  timed("Q7-importTargets", "LEFT JOIN brain_symbol src", () =>
    db.prepare(`SELECT r.target_external AS ext, r.source_symbol_id AS src, s.file_id AS srcFile
      FROM brain_relationship r LEFT JOIN brain_symbol s ON s.id = r.source_symbol_id
      WHERE r.project_id = @projectId AND r.relationship_type = 'imports'`).all(BIND),
  )
  timed("J1-allDeclRows-PROJECT", "ALL symbol rows to JS", () =>
    db.prepare("SELECT id, name, file_id AS fileId FROM brain_symbol WHERE project_id = ?").all(projectId),
  )
  timed("J1b-allDeclRows-REPORTED", "reported-6 type rows only", () =>
    db.prepare(`SELECT s.id, s.name, s.file_id AS fileId FROM brain_symbol s WHERE s.project_id = ? AND s.symbol_type IN ${REPORTED}`).all(projectId),
  )
  timed("J2-qualifiedCalls-PROJECT", "ALL qualified_calls to JS", () =>
    db.prepare("SELECT file_id AS fileId, qualified_calls AS calls FROM brain_symbol WHERE project_id = ? AND qualified_calls IS NOT NULL").all(projectId),
  )
  timed("J3-brainImport", "all imports", () =>
    db.prepare("SELECT file_id AS fileId, import_path AS importPath FROM brain_import WHERE project_id = ?").all(projectId),
  )
  timed("H-partialParseFiles", "EXISTS over brain_symbol per file", () =>
    db.prepare(`SELECT f.relative_path AS rel FROM brain_file f WHERE f.project_id = ?
      AND (f.has_syntax_errors = 1 OR (COALESCE(f.line_count,0) > 0 AND EXISTS (SELECT 1 FROM brain_symbol s
      WHERE s.file_id = f.id AND COALESCE(s.line_end,0) > f.line_count)))`).all(projectId),
  )
  timed("H2-parseCompleteness-union", "COUNT union EXISTS", () =>
    db.prepare(`SELECT COUNT(*) AS c FROM brain_file f WHERE f.project_id = ?
      AND (f.has_syntax_errors = 1 OR (COALESCE(f.line_count,0) > 0 AND EXISTS (SELECT 1 FROM brain_symbol s
      WHERE s.file_id = f.id AND COALESCE(s.line_end,0) > f.line_count)))`).get(projectId),
  )
  timed("H3-storeBoundImports", "imports with bound target", () =>
    db.prepare(`SELECT COUNT(*) AS bound FROM brain_relationship WHERE project_id = ? AND relationship_type='imports' AND target_symbol_id IS NOT NULL`).get(projectId),
  )
  // warm the filesystem page cache for the big table so a rerun measures CPU, not IO
}

const total = T.reduce((s, [, ms]) => s + ms, 0)
const snapshot = T.map(([label, ms, note]) => ({ statement: label, ms: Math.round(ms), note }))
console.log(JSON.stringify({ db: dbPath, projectId, facts, statements: snapshot, totalMs: Math.round(total) }, null, 1))
