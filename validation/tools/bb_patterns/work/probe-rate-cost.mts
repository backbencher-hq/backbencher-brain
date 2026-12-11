process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const P = "7baab08fedaf7aa67a927f3908243a282e890c15"
const db = new Database(process.env.HOME + "/.bb/projects/" + P + "/brain.db", { readonly: true })
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types = USAGE.map(()=>"?").join(",")
const q = `SELECT f.language lang, COUNT(*) total,
  SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) resolved
  FROM brain_relationship r
  LEFT JOIN brain_symbol s ON s.id = r.source_symbol_id
  LEFT JOIN brain_file f ON f.id = s.file_id
  WHERE r.project_id=? AND r.relationship_type IN (${types})
  GROUP BY f.language`
for (let i=0;i<3;i++){ const t=Date.now(); db.prepare(q).all(P,...USAGE); console.log(`run${i}: ${Date.now()-t} ms`) }
// alternative: attribute by SOURCE already loaded? no. Try joining source file only.
const q2 = `SELECT f.language lang, COUNT(*) total,
  SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) resolved
  FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx
  LEFT JOIN brain_symbol s ON s.id = r.source_symbol_id
  LEFT JOIN brain_file f ON f.id = s.file_id
  WHERE r.project_id=? AND r.relationship_type IN (${types})
  GROUP BY f.language`
for (let i=0;i<2;i++){ const t=Date.now(); db.prepare(q2).all(P,...USAGE); console.log(`indexed run${i}: ${Date.now()-t} ms`) }
