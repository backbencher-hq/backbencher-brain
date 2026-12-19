// Is content mode's count a floor over an UNSCANNED remainder with no label?
import Database from "better-sqlite3"
const db = new Database("validation/tools/bb_search/work/oracle/brain.db", { readonly: true })
const P = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const SLICE = 25000
const all = db.prepare(`SELECT s.name AS name, s.qualified_name AS qn, s.docstring AS doc, s.source_text AS body,
    s.id AS id, f.relative_path AS rp, f.language AS lang
  FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
  WHERE s.project_id=? AND COALESCE(s.line_start,0)>0 AND s.name NOT LIKE '/%/%'`).all(P) as any[]
const matches = (rows: any[], q: string) => rows.filter(r => r.name.toLowerCase().includes(q) || (r.qn??"").toLowerCase().includes(q) || (r.doc??"").toLowerCase().includes(q) || (r.body??"").toLowerCase().includes(q))
const slice = all.slice(0, SLICE)
for (const q of ["handle", "wallet", "class"]) {
  const inSlice = matches(slice, q)
  const inAll = matches(all, q)
  const missed = inAll.filter(r => !inSlice.some(x => x.id === r.id))
  console.log(JSON.stringify({ query: q, slice_total: inSlice.length, full_total: inAll.length, missed_by_slice: missed.length, examples: missed.slice(0,3).map(r=>({name:r.name,path:r.rp})) }))
}
