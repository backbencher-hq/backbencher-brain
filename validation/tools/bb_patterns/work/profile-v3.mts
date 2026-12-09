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
const IDX = "INDEXED BY brain_rel_pattern_cover_idx"
const T: Array<[string, number]> = []
const timed = (label: string, fn: () => any) => { const t0=performance.now(); const r=fn(); T.push([label, performance.now()-t0]); return r }

// Q1a: streaming group-by on index order, no computed key, no COUNT(DISTINCT)
const q1a = timed("Q1a-used/incoming-streaming", () => db.prepare(
  `SELECT r.relationship_type AS rt, r.target_symbol_id AS tid,
     MAX(CASE WHEN ${CLEAN} AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS used,
     MAX(CASE WHEN r.source_symbol_id IS NOT NULL AND r.source_symbol_id <> r.target_symbol_id THEN 1 ELSE 0 END) AS incoming
   FROM brain_relationship r ${IDX} WHERE ${uf} AND r.target_symbol_id IS NOT NULL
   GROUP BY r.relationship_type, r.target_symbol_id`).all(BIND) as any[])
console.log("Q1a rows:", q1a.length, "used:", q1a.filter(r=>r.used).length, "incoming:", q1a.filter(r=>r.incoming).length)
console.log("plan Q1a:", db.prepare(`EXPLAIN QUERY PLAN SELECT r.relationship_type AS rt, r.target_symbol_id AS tid, MAX(CASE WHEN ${CLEAN} AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS used FROM brain_relationship r ${IDX} WHERE ${uf} AND r.target_symbol_id IS NOT NULL GROUP BY r.relationship_type, r.target_symbol_id`).all(BIND).map((r:any)=>r.detail).join(" | "))

// Q1b: global refusal counters by (type, reason)
const q1b = timed("Q1b-global-refusal-counters", () => db.prepare(
  `SELECT r.relationship_type AS rt, ${GATE} AS reason, COUNT(*) AS n
   FROM brain_relationship r ${IDX} WHERE ${uf} AND ${GATE} IS NOT NULL
   GROUP BY r.relationship_type, reason`).all(BIND) as any[])
console.log("Q1b rows:", q1b.length)

// Q1c: rejectedFor per target, restricted to non-self-loop reasons (needed only for candidates)
const q1c = timed("Q1c-rejectedFor-full", () => db.prepare(
  `SELECT ${GATE} AS reason, r.target_symbol_id AS tid, COUNT(*) AS n
   FROM brain_relationship r ${IDX} WHERE ${uf} AND ${GATE} IS NOT NULL AND r.target_symbol_id IS NOT NULL
   GROUP BY reason, r.target_symbol_id`).all(BIND) as any[])
console.log("Q1c rows:", q1c.length)

// probe cost: per-symbol indexed probes
const symbols = db.prepare("SELECT s.id AS id, s.name AS name FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id WHERE s.project_id=? AND s.symbol_type IN ('function','method','class','interface','struct','enum')").all(projectId) as any[]
console.log("symbols:", symbols.length)
const probe = db.prepare(
  `SELECT MAX(CASE WHEN ${CLEAN} AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS used,
          MAX(CASE WHEN r.source_symbol_id IS NOT NULL AND r.source_symbol_id <> r.target_symbol_id THEN 1 ELSE 0 END) AS incoming
   FROM brain_relationship r ${IDX} WHERE ${uf} AND r.target_symbol_id = @tid`)
timed("P-probe-58723", () => { let u=0, i=0; for (const s of symbols) { const r:any = probe.get({...BIND, tid: s.id}); if (r?.used) u++; if (r?.incoming) i++ } return [u,i] })
console.log("probe:", (T[T.length-1][1]).toFixed(0), "ms for", symbols.length)
timed("P2-probe-20000", () => { let u=0; for (let k=0;k<20000;k++) { const r:any = probe.get({...BIND, tid: symbols[k].id}); if (r?.used) u++ } return u })
console.log("probe20k:", (T[T.length-1][1]).toFixed(0), "ms")

// Q3 alternatives for referencedFiles
timed("Q3a-refFiles-cover", () => db.prepare(
  `SELECT DISTINCT s.file_id AS f FROM brain_relationship r ${IDX}
   JOIN brain_symbol s ON s.id = r.source_symbol_id
   JOIN brain_symbol t ON t.id = r.target_symbol_id
   WHERE ${uf} AND ${CLEAN} AND s.file_id IS NOT NULL AND t.file_id IS NOT NULL AND s.file_id <> t.file_id`).all(BIND))
// only need TARGET files (the set consulted is referencedFiles.has(fileId) for symbol's file & file rows)
timed("Q3b-refFiles-target-only", () => db.prepare(
  `SELECT DISTINCT t.file_id AS f FROM brain_relationship r ${IDX}
   JOIN brain_symbol s ON s.id = r.source_symbol_id
   JOIN brain_symbol t ON t.id = r.target_symbol_id
   WHERE ${uf} AND ${CLEAN} AND s.file_id IS NOT NULL AND t.file_id IS NOT NULL AND s.file_id <> t.file_id`).all(BIND))
// Q3c: no join to t at all: group by target file via correlated file lookup is unavoidable; test is_cross_file flag reuse
timed("Q3c-refFiles-crossfile-flag", () => db.prepare(
  `SELECT DISTINCT t.file_id AS f FROM brain_relationship r
   JOIN brain_symbol t ON t.id = r.target_symbol_id
   WHERE ${uf} AND ${CLEAN} AND r.is_cross_file = 1 AND t.file_id IS NOT NULL`).all(BIND))

T.sort((x,y)=>y[1]-x[1]); let tot=0
for (const [l,ms] of T) { tot+=ms; console.log(ms.toFixed(0).padStart(7),"ms ",l) }
console.log("TOTAL:", tot.toFixed(0))
