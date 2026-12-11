// Cheapest correct shape for PATT-016.
process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const P = "7baab08fedaf7aa67a927f3908243a282e890c15"
const db = new Database(process.env.HOME + "/.bb/projects/" + P + "/brain.db", { readonly: true })
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types = USAGE.map(()=>"?").join(",")

// E: group by SOURCE SYMBOL only (no brain_file join), then map id->lang in JS.
const E = `SELECT r.source_symbol_id sid, COUNT(*) named,
  SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) res
  FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx
  WHERE r.project_id=? AND r.relationship_type IN (${types}) AND r.source_symbol_id IS NOT NULL
  GROUP BY r.source_symbol_id`
for (let i=0;i<3;i++){ const t=Date.now(); const rows=db.prepare(E).all(P,...USAGE) as any[]; console.log(`E run${i}: ${Date.now()-t} ms  groups=${rows.length}`) }

// F: only the file_id of source symbols that actually appear (SAMPLE: distinct ids)
const t2=Date.now()
const ids = db.prepare(`SELECT DISTINCT r.source_symbol_id sid FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx WHERE r.project_id=? AND r.relationship_type IN (${types}) AND r.source_symbol_id IS NOT NULL`).all(P,...USAGE) as any[]
console.log(`distinct source ids: ${ids.length} in ${Date.now()-t2} ms`)
