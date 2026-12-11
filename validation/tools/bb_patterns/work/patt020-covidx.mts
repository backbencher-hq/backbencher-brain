// PATT-020: is `confidence` really the heap-lookup cost, and what does the covering
// index actually contain? Read-only.
import { DatabaseSync } from "node:sqlite"
const projectId = "7baab08fedaf7aa67a927f3908243a282e890c15"
const db = new DatabaseSync(`<corpus-root>/.bb/projects/${projectId}/brain.db`, { readOnly: true })
const q = (s: string, ...p: any[]) => db.prepare(s).all(...p) as any[]
console.log("=== brain_rel_pattern_cover_idx ===")
for (const r of q("SELECT sql FROM sqlite_master WHERE type='index' AND name='brain_rel_pattern_cover_idx'")) console.log(r.sql)
const t = (label: string, fn: () => any) => { const s = performance.now(); const r = fn(); console.log(label.padEnd(58), (performance.now()-s).toFixed(0).padStart(6)+" ms rows="+r.length); return r }
const types = ["calls","uses","references","imports"]; const tl = types.map(()=>"?").join(",")
const bind = [projectId, ...types]
const W = `r.project_id = ? AND r.relationship_type IN (${tl}`.replace("${tl}", tl) + `)`
console.log("\n=== isolating each gate column (all read the SAME rows) ===")
t("baseline: ids only", () => q(`SELECT r.relationship_type rt, r.target_symbol_id id FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx WHERE r.project_id=? AND r.relationship_type IN (${tl}) GROUP BY 1,2`, ...bind))
t("+ evidence_class", () => q(`SELECT r.relationship_type rt, r.target_symbol_id id, MAX(CASE WHEN r.evidence_class='inferred' THEN 1 ELSE 0 END) x FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx WHERE r.project_id=? AND r.relationship_type IN (${tl}) GROUP BY 1,2`, ...bind))
t("+ confidence", () => q(`SELECT r.relationship_type rt, r.target_symbol_id id, MAX(CASE WHEN r.confidence<0.5 THEN 1 ELSE 0 END) x FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx WHERE r.project_id=? AND r.relationship_type IN (${tl}) GROUP BY 1,2`, ...bind))
t("+ source_symbol_id", () => q(`SELECT r.relationship_type rt, r.target_symbol_id id, MAX(CASE WHEN r.source_symbol_id=r.target_symbol_id THEN 1 ELSE 0 END) x FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx WHERE r.project_id=? AND r.relationship_type IN (${tl}) GROUP BY 1,2`, ...bind))
console.log("\n=== index column order ===")
for (const r of q("PRAGMA index_info(brain_rel_pattern_cover_idx)")) console.log("  ", r.seqno, r.name)
