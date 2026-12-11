// PATT-020: interleaved medians, round 0 discarded as warmup — the method the
// previous lane used (see PATT-001-FLOOR.md) and the only honest way to compare
// two shapes whose first run pays the page cache.
import { DatabaseSync } from "node:sqlite"
const projectId = "7baab08fedaf7aa67a927f3908243a282e890c15"
const db = new DatabaseSync(`<corpus-root>/.bb/projects/${projectId}/brain.db`, { readOnly: true })
const types = ["calls","uses","references","imports"]; const tl = types.map(()=>"?").join(",")
const bind = [projectId, ...types]
const body = `r.relationship_type rt, r.target_symbol_id id,
  SUM(CASE WHEN r.source_symbol_id = r.target_symbol_id AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) nSelf,
  SUM(CASE WHEN r.evidence_class = 'inferred' THEN 1 ELSE 0 END) nInf,
  SUM(CASE WHEN r.confidence < 0.5 THEN 1 ELSE 0 END) nLow,
  MAX(CASE WHEN (CASE WHEN r.source_symbol_id = r.target_symbol_id THEN 'x' WHEN r.evidence_class='inferred' THEN 'x' WHEN r.confidence<0.5 THEN 'x' ELSE NULL END) IS NULL AND r.source_symbol_id IS NOT NULL THEN 1 ELSE 0 END) used`
const where = `WHERE r.project_id = ? AND r.relationship_type IN (${tl})`
const shapes = {
  ordinal: `SELECT ${body} FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx ${where} GROUP BY 1,2`,
  named:   `SELECT ${body} FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx ${where} GROUP BY r.relationship_type, r.target_symbol_id`,
  namedNoIndexHint: `SELECT ${body} FROM brain_relationship r ${where} GROUP BY r.relationship_type, r.target_symbol_id`,
}
const samples: Record<string, number[]> = {}
for (const k of Object.keys(shapes)) samples[k] = []
for (let round = 0; round < 5; round++) {
  for (const [k, sql] of Object.entries(shapes)) {
    const s = performance.now(); const r = db.prepare(sql).all(...bind) as any[]
    samples[k].push(performance.now() - s)
    if (round === 4) console.log(`  ${k}: last-run rows=${r.length}`)
  }
}
console.log("\n=== per-round (ms) ===")
for (const [k, v] of Object.entries(samples)) console.log("  " + k.padEnd(20), v.map((x)=>x.toFixed(0)).join(", "))
const median = (a: number[]) => { const s=[...a].sort((x,y)=>x-y); return s[Math.floor(s.length/2)] }
console.log("\n=== MEDIAN excluding round 0 (warmup) ===")
for (const [k, v] of Object.entries(samples)) console.log("  " + k.padEnd(20), median(v.slice(1)).toFixed(0) + " ms")
