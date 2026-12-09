import Database from "better-sqlite3"
const db = new Database(process.argv[2], { readonly: true, fileMustExist: true })
const projectId = process.argv[3]
const USAGE_TYPES = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const tp: Record<string,string> = {}
const tl = USAGE_TYPES.map((t,i)=>{tp[`t${i}`]=t; return `@t${i}`}).join(",")
const MIN=0.7
const BIND = { projectId, minConf: MIN, ...tp }
const GATE = `(CASE WHEN r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id = r.target_symbol_id THEN 'selfLoop' WHEN r.evidence_class = 'inferred' THEN 'inferred' WHEN r.confidence < @minConf THEN 'lowConfidence' ELSE NULL END)`
const CLEAN = `${GATE} IS NULL`
const uf = `r.project_id = @projectId AND r.relationship_type IN (${tl})`
const IDX = "INDEXED BY brain_rel_pattern_cover_idx"
const T: Array<[string, number]> = []
const timed = (label: string, fn: () => unknown) => { const t0=performance.now(); const r=fn(); T.push([label, performance.now()-t0]); return r }

// (A) ONE pass: per-type arity and source arity, plus per-target flags.
const big = timed("A-usage-pass", () => db.prepare(
  `SELECT r.relationship_type AS rt, r.target_symbol_id AS tid,
     COUNT(*) AS rows_n, COUNT(DISTINCT COALESCE(r.source_symbol_id,'?')) AS src_n,
     COUNT(DISTINCT CASE WHEN ${CLEAN} AND r.source_symbol_id IS NOT NULL THEN r.source_symbol_id END) AS clean_src_n,
     MAX(CASE WHEN ${CLEAN} AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS used,
     MAX(CASE WHEN r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id <> r.target_symbol_id THEN 1 ELSE 0 END) AS incoming,
     MAX(CASE WHEN ${CLEAN} AND r.target_external IS NOT NULL THEN 1 ELSE 0 END) AS has_ext,
     ${GATE} AS reason_first
   FROM brain_relationship r ${IDX}
   WHERE ${uf} AND r.target_symbol_id IS NOT NULL
   GROUP BY r.relationship_type, r.target_symbol_id`).all(BIND) as any[])
console.log("A rows:", big.length)

const big2 = timed("A2-usage-pass-with-external", () => db.prepare(
  `SELECT r.relationship_type AS rt, r.target_symbol_id AS tid, r.target_external AS ext,
     MAX(CASE WHEN ${CLEAN} AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS used,
     MAX(CASE WHEN r.source_symbol_id IS NOT NULL AND r.source_symbol_id <> r.target_symbol_id THEN 1 ELSE 0 END) AS incoming,
     MIN(CASE WHEN ${CLEAN} THEN r.source_symbol_id END) AS any_src,
     COUNT(*) AS n
   FROM brain_relationship r ${IDX}
   WHERE ${uf} AND r.target_symbol_id IS NOT NULL
   GROUP BY r.relationship_type, r.target_symbol_id, r.target_external`).all(BIND) as any[])
console.log("A2 rows:", big2.length)

const one = timed("A3-single-scan-no-group", () => db.prepare(
  `SELECT r.relationship_type AS rt, r.target_symbol_id AS tid, r.target_external AS ext, r.source_symbol_id AS sid, r.confidence AS conf, r.evidence_class AS ec
   FROM brain_relationship r ${IDX} WHERE ${uf}`).all(BIND) as any[])
console.log("A3 rows:", one.length)

// (B) referenced files, forced covering index, explicit joins
const b = timed("B-referencedFiles", () => db.prepare(
  `SELECT DISTINCT t.file_id AS f
   FROM brain_relationship r ${IDX}
   JOIN brain_symbol s ON s.id = r.source_symbol_id
   JOIN brain_symbol t ON t.id = r.target_symbol_id
   WHERE ${uf} AND ${CLEAN} AND s.file_id IS NOT NULL AND t.file_id IS NOT NULL AND s.file_id <> t.file_id`).all(BIND) as any[])
console.log("B rows:", b.length)

// (C) externals
const c = timed("C-externals", () => db.prepare(
  `SELECT DISTINCT r.target_external AS ext FROM brain_relationship r ${IDX}
   WHERE ${uf} AND ${CLEAN} AND r.target_external IS NOT NULL`).all(BIND) as any[])
console.log("C rows:", c.length)

// (D) names via unanchored clean rows (join typed symbols only)
const d = timed("D-names", () => db.prepare(
  `SELECT DISTINCT t.name AS name FROM brain_relationship r ${IDX}
   JOIN brain_symbol t ON t.id = r.target_symbol_id
   WHERE ${uf} AND ${CLEAN} AND r.source_symbol_id IS NULL`).all(BIND) as any[])
console.log("D rows:", d.length)

// (E) fileIncomingUsage forced
const e = timed("E-fileIncomingUsage", () => db.prepare(
  `SELECT t.file_id AS f, COUNT(*) AS edges FROM brain_relationship r ${IDX}
   JOIN brain_symbol t ON t.id = r.target_symbol_id
   WHERE ${uf} AND r.target_symbol_id IS NOT NULL AND (r.source_symbol_id IS NULL OR r.source_symbol_id <> r.target_symbol_id) AND t.file_id IS NOT NULL
   GROUP BY t.file_id`).all(BIND) as any[])
console.log("E rows:", e.length)

// (F) allDeclRows restricted to files reachable by any import (both dirs)
const F = timed("F-allDeclRows-scoped", () => db.prepare(
  `SELECT s.id AS id, s.name AS name, s.file_id AS fileId FROM brain_symbol s
   WHERE s.project_id = @projectId AND s.file_id IN (
     SELECT r.source_symbol_id FROM brain_relationship r WHERE r.project_id=@projectId AND r.relationship_type='imports' AND r.source_symbol_id IS NOT NULL
   )`).all(BIND) as any[])
console.log("F rows:", F.length)

// (G) qualified calls window-function: naive cost of window over symbols
const G = timed("G-qualifiedCalls-scan", () => db.prepare(
  `SELECT file_id AS fileId, qualified_calls AS calls FROM brain_symbol INDEXED BY brain_sym_proj_type_idx
   WHERE project_id = @projectId AND qualified_calls IS NOT NULL`).all(BIND) as any[])
console.log("G rows:", G.length)

T.sort((x,y)=>y[1]-x[1])
let total=0; for (const [l,ms] of T) { total+=ms; console.log(ms.toFixed(0).padStart(7),"ms ",l) }
console.log("TOTAL:", total.toFixed(0),"ms")
