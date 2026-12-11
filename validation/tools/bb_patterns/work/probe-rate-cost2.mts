// Can the rate come from the SAME rows the usageChannels pass already reads?
// That pass groups by (relationship_type, target_symbol_id) — no source file. Try
// grouping by source file id only (cheaper: source file is a symbol id lookup), or
// better: reuse brain_file.id directly when the analyzer set source_symbol_id.
process.env.BB_NO_AUTO_REFRESH = "1"
import Database from "better-sqlite3"
const P = "7baab08fedaf7aa67a927f3908243a282e890c15"
const db = new Database(process.env.HOME + "/.bb/projects/" + P + "/brain.db", { readonly: true })
const USAGE = ["calls","instantiates","extends","implements","uses","references","imports","overrides","renders","decorates","mixes_in"]
const types = USAGE.map(()=>"?").join(",")
// A: group by source symbol's file via a covering index and NO target join
const A = `SELECT s.file_id fid, COUNT(*) total, SUM(CASE WHEN r.target_symbol_id IS NOT NULL THEN 1 ELSE 0 END) res
  FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx
  JOIN brain_symbol s ON s.id = r.source_symbol_id
  WHERE r.project_id=? AND r.relationship_type IN (${types})
  GROUP BY s.file_id`
for (let i=0;i<2;i++){const t=Date.now();db.prepare(A).all(P,...USAGE);console.log(`A(symbol join) run${i}: ${Date.now()-t} ms`)}
// B: only counts per (lang) using a preloaded file map in JS
const B = `SELECT s.file_id fid, r.target_symbol_id tgt
  FROM brain_relationship r INDEXED BY brain_rel_pattern_cover_idx
  JOIN brain_symbol s ON s.id = r.source_symbol_id
  WHERE r.project_id=? AND r.relationship_type IN (${types})`
for (let i=0;i<2;i++){const t=Date.now();const rows=db.prepare(B).all(P,...USAGE) as any[];console.log(`B(raw rows ${rows.length}) run${i}: ${Date.now()-t} ms`)}
