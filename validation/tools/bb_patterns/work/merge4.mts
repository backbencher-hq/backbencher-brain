// Fair measurement: alternate CURRENT and MERGE-A, several rounds, report medians.
// The page cache makes the FIRST shape measured look slow, so ordering must be
// alternated or the comparison is an artifact.
import Database from "better-sqlite3"
const db = new Database(process.argv[2], { readonly: true, fileMustExist: true })
const projectId = process.argv[3]
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const tp: Record<string,string> = {}
const tl = USAGE.map((t,i)=>{tp[`t${i}`]=t; return `@t${i}`}).join(",")
const BIND = { projectId, minConf: 0.7, ...tp }
const SL = `(r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id = r.target_symbol_id)`
const GATE = `(CASE WHEN ${SL} THEN 'selfLoop' WHEN r.evidence_class = 'inferred' THEN 'inferred' WHEN r.confidence < @minConf THEN 'lowConfidence' ELSE NULL END)`
const CLEAN = `(${GATE} IS NULL)`
const uf = `r.project_id = @projectId AND r.relationship_type IN (${tl})`
const IDX = "INDEXED BY brain_rel_pattern_cover_idx"

const qRefusal = db.prepare(`SELECT r.relationship_type AS rt, r.target_symbol_id AS id,
     SUM(CASE WHEN ${SL} THEN 1 ELSE 0 END) AS nSelfLoop,
     SUM(CASE WHEN NOT ${SL} AND r.evidence_class='inferred' THEN 1 ELSE 0 END) AS nInferred,
     SUM(CASE WHEN NOT ${SL} AND COALESCE(r.evidence_class='inferred',0)=0 AND r.confidence < @minConf THEN 1 ELSE 0 END) AS nLow
   FROM brain_relationship r ${IDX} WHERE ${uf} GROUP BY r.relationship_type, r.target_symbol_id`)
const qUsed = db.prepare(`SELECT r.target_symbol_id AS id FROM brain_relationship r ${IDX} WHERE ${uf} AND r.target_symbol_id IS NOT NULL AND ${CLEAN} AND r.source_symbol_id IS NOT NULL GROUP BY r.target_symbol_id`)
const qInc = db.prepare(`SELECT r.target_symbol_id AS id FROM brain_relationship r ${IDX} WHERE ${uf} AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id IS NOT NULL AND r.source_symbol_id <> r.target_symbol_id GROUP BY r.target_symbol_id`)
const qExt = db.prepare(`SELECT r.target_external AS ext FROM brain_relationship r ${IDX} WHERE ${uf} AND ${CLEAN} AND r.target_external IS NOT NULL GROUP BY r.target_external`)
const qMerged = db.prepare(`SELECT r.relationship_type AS rt, r.target_symbol_id AS id,
     SUM(CASE WHEN ${SL} THEN 1 ELSE 0 END) AS nSelfLoop,
     SUM(CASE WHEN NOT ${SL} AND r.evidence_class='inferred' THEN 1 ELSE 0 END) AS nInferred,
     SUM(CASE WHEN NOT ${SL} AND COALESCE(r.evidence_class='inferred',0)=0 AND r.confidence < @minConf THEN 1 ELSE 0 END) AS nLow,
     MAX(CASE WHEN ${CLEAN} AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) AS used
   FROM brain_relationship r ${IDX} WHERE ${uf} AND r.target_symbol_id IS NOT NULL GROUP BY r.relationship_type, r.target_symbol_id`)

const current = () => { qRefusal.all(BIND); qUsed.all(BIND); qInc.all(BIND); qExt.all(BIND) }
const merged = () => { qMerged.all(BIND); qInc.all(BIND); qExt.all(BIND) }

const curT: number[] = [], mT: number[] = []
for (let round = 0; round < 4; round++) {
  // alternate which runs first, and discard round 0 as warmup
  for (const [name, fn, arr] of (round % 2 === 0
    ? [["current", current, curT], ["merged", merged, mT]]
    : [["merged", merged, mT], ["current", current, curT]]) as Array<[string, () => void, number[]]>) {
    const t = performance.now(); fn(); const d = performance.now() - t
    if (round > 0) arr.push(d)
  }
}
const med = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] | 0 }
console.log(`current: ${curT.map((x) => x | 0).join(", ")} ms  median ${med(curT)}`)
console.log(`merged : ${mT.map((x) => x | 0).join(", ")} ms  median ${med(mT)}`)
console.log(`saves  : ${med(curT) - med(mT)} ms per call (median)`)
