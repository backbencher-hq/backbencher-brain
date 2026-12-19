// Is the regex scan's LIMIT slice unbiased? Find symbols past the 20,000-row slice.
import Database from "better-sqlite3"
const db = new Database("validation/tools/bb_search/work/oracle/brain.db", { readonly: true })
const P = "4c7590f1cba319aac298a50453c0ec440f2dc857"
// Same predicate as the engine's regex candidate read (unbounded).
const all = db.prepare(`SELECT s.name, s.rowid AS rid, f.relative_path AS rp FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
  WHERE s.project_id=? AND COALESCE(s.line_start,0)>0 AND s.name NOT LIKE '/%/%'`).all(P) as any[]
console.log("unbounded_scope_rows", all.length)
const slice = all.slice(0, 20000)
const sliceNames = new Set(slice.map(r => r.name))
const beyond = all.slice(20000)
// A name that occurs ONLY beyond the slice and is long/distinctive enough to be regex-anchored uniquely.
const counts = new Map<string, number>()
for (const r of all) counts.set(r.name, (counts.get(r.name) ?? 0) + 1)
const candidates = beyond
  .filter(r => (counts.get(r.name) ?? 0) === 1 && r.name.length >= 14 && /^[A-Za-z_][A-Za-z0-9_]*$/.test(r.name))
  .slice(0, 8)
  .map(r => ({ name: r.name, path: r.rp }))
console.log(JSON.stringify({ beyond_slice_rows: beyond.length, sample_beyond: candidates }, null, 2))
