// PATT-020: `GROUP BY 1,2` (ordinal) vs `GROUP BY r.relationship_type, r.target_symbol_id`
// on the identical SELECT. Ordinal grouping defeats the covering-index order and
// builds a temp b-tree; named grouping streams the index.
import { DatabaseSync } from "node:sqlite"
const projectId = "7baab08fedaf7aa67a927f3908243a282e890c15"
const db = new DatabaseSync(`<corpus-root>/.bb/projects/${projectId}/brain.db`, { readOnly: true })
const types = ["calls","uses","references","imports"]; const tl = types.map(()=>"?").join(",")
const bind = [projectId, ...types]
const body = `r.relationship_type rt, r.target_symbol_id id,
  SUM(CASE WHEN r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id = r.target_symbol_id THEN 1 ELSE 0 END) nSelf,
  SUM(CASE WHEN r.evidence_class = 'inferred' THEN 1 ELSE 0 END) nInf,
  SUM(CASE WHEN r.confidence < 0.5 THEN 1 ELSE 0 END) nLow,
  MAX(CASE WHEN (CASE WHEN r.source_symbol_id = r.target_symbol_id THEN 'x' WHEN r.evidence_class='inferred' THEN 'x' WHEN r.confidence<0.5 THEN 'x' ELSE NULL END) IS NULL AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) used`
const where = `WHERE r.project_id = ? AND r.relationship_type IN (${tl})`
const t = (label: string, fn: () => any[]) => { const s = performance.now(); const r = fn(); console.log(label.padEnd(50), (performance.now()-s).toFixed(0).padStart(6)+" ms rows="+r.length); return r }
for (let round = 0; round < 2; round++) {
  console.log(`--- round ${round} ---`)
  t("GROUP BY 1,2 (ordinal)", () => db.prepare(`SELECT ${body} FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx ${where} GROUP BY 1,2`).all(...bind) as any[])
  t("GROUP BY r.relationship_type, r.target_symbol_id", () => db.prepare(`SELECT ${body} FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx ${where} GROUP BY r.relationship_type, r.target_symbol_id`).all(...bind) as any[])
}
console.log("\n=== PLAN ordinal ===")
for (const r of db.prepare(`EXPLAIN QUERY PLAN SELECT ${body} FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx ${where} GROUP BY 1,2`).all(...bind) as any[]) console.log("  ", r.detail)
console.log("=== PLAN named ===")
for (const r of db.prepare(`EXPLAIN QUERY PLAN SELECT ${body} FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx ${where} GROUP BY r.relationship_type, r.target_symbol_id`).all(...bind) as any[]) console.log("  ", r.detail)
