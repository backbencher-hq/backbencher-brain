import Database from "better-sqlite3"
const db = new Database(process.argv[2], { readonly: true, fileMustExist: true })
const projectId = process.argv[3]
const st = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'sqlite_stat%'").all()
console.log("analyze tables:", st.map((r:any)=>r.name).join(",") || "(none)")
const si = db.prepare("SELECT tbl,idx,stat FROM sqlite_stat1 WHERE tbl IN ('brain_relationship','brain_symbol') ").all() as any[]
for (const r of si) console.log("stat1", r.tbl, r.idx, r.stat)
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const tp: Record<string,string> = {}
const tl = USAGE.map((t,i)=>{tp[`t${i}`]=t; return `@t${i}`}).join(",")
const BIND = { projectId, minConf: 0.7, ...tp }
const GATE = `(CASE WHEN r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id = r.target_symbol_id THEN 'selfLoop' WHEN r.evidence_class = 'inferred' THEN 'inferred' WHEN r.confidence < @minConf THEN 'lowConfidence' ELSE NULL END)`
const CLEAN = `${GATE} IS NULL`
const ANCHOR_CLEAN = `(r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id <> r.target_symbol_id AND (r.evidence_class IS NULL OR r.evidence_class <> 'inferred') AND r.confidence >= @minConf)`
const uf = `r.project_id = @projectId AND r.relationship_type IN (${tl})`
const COV = "INDEXED BY brain_rel_pattern_cover_idx"
const T: Array<[string,number,string]> = []
const time = (l: string, extra: string, fn: ()=>any) => { const t0=performance.now(); const r=fn(); T.push([l, performance.now()-t0, extra]); return r }

// ---- Q2 alternatives
const q2cur = time("Q2-current(temp-btree+lookup)", "", () => db.prepare(`SELECT r.target_symbol_id AS id, MAX(CASE WHEN ${CLEAN} AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS used, MAX(CASE WHEN r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id <> r.target_symbol_id THEN 1 ELSE 0 END) AS incoming FROM brain_relationship r WHERE ${uf} AND r.target_symbol_id IS NOT NULL GROUP BY r.target_symbol_id`).all(BIND))
const q2stream = time("Q2b-cover-groupby(type,target)", "", () => db.prepare(`SELECT r.relationship_type AS rt, r.target_symbol_id AS id, MAX(CASE WHEN ${ANCHOR_CLEAN} THEN 1 ELSE 0 END) AS used, 1 AS incoming FROM brain_relationship r ${COV} WHERE ${uf} AND r.target_symbol_id IS NOT NULL GROUP BY r.relationship_type, r.target_symbol_id`).all(BIND))
const q2distinct = time("Q2c-cover-DISTINCT-target", "", () => db.prepare(`SELECT DISTINCT r.target_symbol_id AS id FROM brain_relationship r ${COV} WHERE ${uf} AND ${ANCHOR_CLEAN}`).all(BIND))
const q2incoming = time("Q2d-cover-DISTINCT-any-non-loop", "", () => db.prepare(`SELECT DISTINCT r.target_symbol_id AS id FROM brain_relationship r ${COV} WHERE ${uf} AND r.target_symbol_id IS NOT NULL AND (r.source_symbol_id IS NULL OR r.source_symbol_id <> r.target_symbol_id)`).all(BIND))
console.log("Q2 rows:", (q2cur as any[]).length, "used:", (q2cur as any[]).filter((r:any)=>r.used).length, "| stream", (q2stream as any[]).length, "| distinct", (q2distinct as any[]).length, "| incoming", (q2incoming as any[]).length)

// ---- Q3 alternatives
const q3cur = time("Q3-current(target_ext idx)", "", () => db.prepare(`SELECT DISTINCT r.target_external AS ext FROM brain_relationship r WHERE ${uf} AND ${CLEAN} AND r.target_external IS NOT NULL`).all(BIND))
const q3cov = time("Q3b-cover-DISTINCT-ext", "", () => db.prepare(`SELECT DISTINCT r.target_external AS ext FROM brain_relationship r ${COV} WHERE ${uf} AND ${CLEAN.replace(/r\.source_symbol_id/g,'r.source_symbol_id')} AND r.target_external IS NOT NULL`).all(BIND))
const q3cov2 = time("Q3c-cover-anchor-clean-ext", "", () => db.prepare(`SELECT DISTINCT r.target_external AS ext FROM brain_relationship r ${COV} WHERE ${uf} AND ${ANCHOR_CLEAN} AND r.target_external IS NOT NULL`).all(BIND))
console.log("Q3 rows:", (q3cur as any[]).length, (q3cov as any[]).length, (q3cov2 as any[]).length)

// ---- Q1 alternatives
const q1cur = time("Q1-current", "", () => db.prepare(`SELECT r.relationship_type AS rt, ${GATE} AS reason, r.target_symbol_id AS id, COUNT(*) AS n FROM brain_relationship r WHERE ${uf} AND ${GATE} IS NOT NULL GROUP BY r.relationship_type, reason, r.target_symbol_id`).all(BIND))
const q1cov = time("Q1b-cover", "", () => db.prepare(`SELECT r.relationship_type AS rt, ${GATE} AS reason, r.target_symbol_id AS id, COUNT(*) AS n FROM brain_relationship r ${COV} WHERE ${uf} AND ${GATE} IS NOT NULL GROUP BY r.relationship_type, reason, r.target_symbol_id`).all(BIND))
console.log("Q1 rows:", (q1cur as any[]).length, (q1cov as any[]).length)

// ---- Q6/Q5
const q6cur = time("Q6-current", "", () => db.prepare(`SELECT DISTINCT t.file_id AS f FROM brain_relationship r JOIN brain_symbol s ON s.id = r.source_symbol_id JOIN brain_symbol t ON t.id = r.target_symbol_id WHERE ${uf} AND ${CLEAN} AND s.file_id IS NOT NULL AND t.file_id IS NOT NULL AND s.file_id <> t.file_id`).all(BIND))
const q6alt = time("Q6b-cover-clean-join-target", "", () => db.prepare(`SELECT DISTINCT t.file_id AS f FROM brain_relationship r ${COV} JOIN brain_symbol t ON t.id = r.target_symbol_id WHERE ${uf} AND ${CLEAN} AND r.source_symbol_id IS NOT NULL AND t.file_id IS NOT NULL`).all(BIND))
const q5cur = time("Q5-current", "", () => db.prepare(`SELECT t.file_id AS f, COUNT(*) AS edges, COUNT(DISTINCT COALESCE(r.source_symbol_id,'?')) AS sources FROM brain_relationship r JOIN brain_symbol t ON t.id = r.target_symbol_id WHERE ${uf} AND (r.target_symbol_id IS NOT NULL AND (r.source_symbol_id IS NULL OR r.source_symbol_id <> r.target_symbol_id)) AND t.file_id IS NOT NULL GROUP BY t.file_id`).all(BIND))
const q5alt = time("Q5b-cover-simple-count", "", () => db.prepare(`SELECT t.file_id AS f, COUNT(*) AS edges FROM brain_relationship r ${COV} JOIN brain_symbol t ON t.id = r.target_symbol_id WHERE ${uf} AND r.target_symbol_id IS NOT NULL AND (r.source_symbol_id IS NULL OR r.source_symbol_id <> r.target_symbol_id) AND t.file_id IS NOT NULL GROUP BY t.file_id`).all(BIND))
console.log("Q6 rows:", (q6cur as any[]).length, (q6alt as any[]).length, "| Q5 rows", (q5cur as any[]).length, (q5alt as any[]).length)

for (const [l,ms,e] of T) console.log(`${ms.toFixed(0).padStart(8)} ms  ${l.padEnd(34)} ${e}`)
