process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const P = "7baab08fedaf7aa67a927f3908243a282e890c15"
const db = new Database(process.env.HOME + "/.bb/projects/" + P + "/brain.db", { readonly: true })
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types = USAGE.map(()=>"?").join(",")
// C: aggregate the pair (source_file, resolved?) in SQL but WITHOUT joining the symbol
// table for the target — only the source side, and let SQL do the grouping.
const C = `SELECT s.file_id fid, r.target_symbol_id IS NOT NULL AS ok, COUNT(*) n
  FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx
  JOIN brain_symbol s ON s.id = r.source_symbol_id
  WHERE r.project_id=? AND r.relationship_type IN (${types})
  GROUP BY s.file_id, ok`
for (let i=0;i<3;i++){const t=Date.now();const rows=db.prepare(C).all(P,...USAGE) as any[];console.log(`C run${i}: ${Date.now()-t} ms  groups=${rows.length}`)}
// D: how many distinct source symbols are there?
const t=Date.now()
const d=db.prepare(`SELECT COUNT(DISTINCT source_symbol_id) n FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx WHERE r.project_id=? AND r.relationship_type IN (${types}) AND r.source_symbol_id IS NOT NULL`).get(P,...USAGE) as any
console.log(`distinct source symbols: ${d.n} in ${Date.now()-t} ms`)
