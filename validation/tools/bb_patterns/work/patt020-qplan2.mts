// PATT-020: cost of the SHIPPED usageChannels statements, with the real gate
// expressions (evidence_class + confidence), which are NOT in the covering index.
import { DatabaseSync } from "node:sqlite"
const projectId = "7baab08fedaf7aa67a927f3908243a282e890c15"
const db = new DatabaseSync(`<corpus-root>/.bb/projects/${projectId}/brain.db`, { readOnly: true })
const types = ["calls", "uses", "references", "imports"]
const tl = types.map(() => "?").join(",")
const usage = `r.project_id = ? AND r.relationship_type IN (${tl})`
const GATE = `(CASE WHEN r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id = r.target_symbol_id THEN 'selfLoop'
  WHEN r.evidence_class = 'inferred' THEN 'inferred'
  WHEN r.confidence < 0.5 THEN 'low' ELSE NULL END)`
const CLEAN = `(${GATE} IS NULL)`
const bind = [projectId, ...types]
const t = (label: string, fn: () => any) => {
  const s = performance.now(); const r = fn()
  console.log(label.padEnd(56), (performance.now() - s).toFixed(0).padStart(6) + " ms  rows=" + r.length)
  return r
}
console.log("=== shipped used+refusal (gate columns in SELECT) ===")
t("  used + refusal counters", () => db.prepare(
  `SELECT r.relationship_type rt, r.target_symbol_id id,
     SUM(CASE WHEN r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id = r.target_symbol_id THEN 1 ELSE 0 END) nSelf,
     SUM(CASE WHEN r.evidence_class = 'inferred' THEN 1 ELSE 0 END) nInf,
     SUM(CASE WHEN r.confidence < 0.5 THEN 1 ELSE 0 END) nLow,
     MAX(CASE WHEN ${CLEAN} AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) used
   FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx
   WHERE ${usage} GROUP BY r.relationship_type, r.target_symbol_id`).all(...bind))

console.log("\n=== same, WITHOUT the confidence column (isolate it) ===")
t("  drop confidence from the SUMs", () => db.prepare(
  `SELECT r.relationship_type rt, r.target_symbol_id id,
     SUM(CASE WHEN r.evidence_class = 'inferred' THEN 1 ELSE 0 END) nInf,
     MAX(CASE WHEN ${CLEAN} AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) used
   FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx
   WHERE ${usage} GROUP BY r.relationship_type, r.target_symbol_id`).all(...bind))

console.log("\n=== incoming ===")
t("  incoming (GROUP BY id)", () => db.prepare(
  `SELECT r.target_symbol_id id FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx
   WHERE ${usage} AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id IS NOT NULL
     AND r.source_symbol_id <> r.target_symbol_id GROUP BY r.target_symbol_id`).all(...bind))

console.log("\n=== PLAN (shipped used+refusal) ===")
for (const r of db.prepare(
  `EXPLAIN QUERY PLAN SELECT r.relationship_type rt, r.target_symbol_id id, MAX(CASE WHEN ${CLEAN} THEN 1 ELSE 0 END) used
   FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx
   WHERE ${usage} GROUP BY r.relationship_type, r.target_symbol_id`).all(...bind) as any[]) console.log("  ", r.detail)
