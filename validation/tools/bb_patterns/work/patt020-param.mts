// PATT-020: the shipped statement binds @minConf; my fast variants used a literal.
// A bound parameter inside a CASE forces SQLite to re-evaluate per row instead of
// constant-folding — measure that directly.
import { DatabaseSync } from "node:sqlite"
const projectId = "7baab08fedaf7aa67a927f3908243a282e890c15"
const db = new DatabaseSync(`<corpus-root>/.bb/projects/${projectId}/brain.db`, { readOnly: true })
const types = ["calls","uses","references","imports"]; const tl = types.map(()=>"?").join(",")
const t = (label: string, fn: () => any) => { const s = performance.now(); const r = fn(); console.log(label.padEnd(58), (performance.now()-s).toFixed(0).padStart(6)+" ms rows="+r.length) }
const base = `SELECT r.relationship_type rt, r.target_symbol_id id,
  SUM(CASE WHEN r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id = r.target_symbol_id THEN 1 ELSE 0 END) nSelf,
  SUM(CASE WHEN r.evidence_class = 'inferred' THEN 1 ELSE 0 END) nInf,
  SUM(CASE WHEN r.confidence < %CONF% THEN 1 ELSE 0 END) nLow,
  MAX(CASE WHEN (CASE WHEN r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id = r.target_symbol_id THEN 'x'
    WHEN r.evidence_class = 'inferred' THEN 'x' WHEN r.confidence < %CONF% THEN 'x' ELSE NULL END) IS NULL AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) used
  FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx
  WHERE r.project_id = ? AND r.relationship_type IN (${tl}) GROUP BY 1,2`

const lit = base.replace(/%CONF%/g, "0.5")
const par = base.replace(/%CONF%/g, "@minConf")
for (let round = 0; round < 2; round++) {
  console.log(`--- round ${round} ---`)
  t("LITERAL 0.5", () => db.prepare(lit).all(projectId, ...types))
  t("BOUND @minConf", () => db.prepare(par).all({ projectId, ...Object.fromEntries(types.map((x,i)=>[`t${i}`,x])), minConf: 0.5 }) as any)
}
