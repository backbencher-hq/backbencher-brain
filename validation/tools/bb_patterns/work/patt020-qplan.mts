// PATT-020: where does usageChannels' 3.4 s actually go? Time each statement and
// print the query plan. Read-only; no writes to the index.
import { DatabaseSync } from "node:sqlite"
process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = "7baab08fedaf7aa67a927f3908243a282e890c15"
const db = new DatabaseSync(`<corpus-root>/.bb/projects/${projectId}/brain.db`, { readOnly: true })
const q = (s: string, ...p: any[]) => db.prepare(s).all(...p) as any[]
const t = (label: string, fn: () => any) => { const s = performance.now(); const r = fn(); console.log(label.padEnd(42), (performance.now() - s).toFixed(0) + " ms", "rows=" + (Array.isArray(r) ? r.length : "?")); return r }

console.log("=== table/index shape ===")
for (const r of q("SELECT name, sql FROM sqlite_master WHERE type='index' AND tbl_name='brain_relationship'")) console.log(" ", r.name)
console.log("relationship count:", t("  COUNT(*)", () => q("SELECT COUNT(*) c FROM brain_relationship WHERE project_id=?", projectId)))

console.log("\n=== the three readers ===")
t("  used+refusal (GROUP BY rt,id)", () => q(
  `SELECT r.relationship_type rt, r.target_symbol_id id, SUM(CASE WHEN r.source_symbol_id=r.target_symbol_id THEN 1 ELSE 0 END) n
   FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx
   WHERE r.project_id=? AND r.relationship_type IN ('calls','uses','references','imports')
   GROUP BY r.relationship_type, r.target_symbol_id`, projectId))
t("  incoming (GROUP BY id)", () => q(
  `SELECT r.target_symbol_id id FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx
   WHERE r.project_id=? AND r.relationship_type IN ('calls','uses','references','imports')
     AND r.target_symbol_id IS NOT NULL AND r.source_symbol_id IS NOT NULL
     AND r.source_symbol_id <> r.target_symbol_id
   GROUP BY r.target_symbol_id`, projectId))

console.log("\n=== PLAN for used+refusal ===")
for (const r of q(
  `EXPLAIN QUERY PLAN SELECT r.relationship_type rt, r.target_symbol_id id
   FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx
   WHERE r.project_id=? AND r.relationship_type IN ('calls','uses','references','imports')
   GROUP BY r.relationship_type, r.target_symbol_id`, projectId)) console.log("  ", r.detail)
