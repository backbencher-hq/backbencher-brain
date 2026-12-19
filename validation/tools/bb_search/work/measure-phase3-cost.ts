// Cost of the four-field needle phase the bounded path skips when a name matches.
import Database from "better-sqlite3"
const db = new Database("validation/tools/bb_search/work/oracle/brain.db", { readonly: true })
const P = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const like = (q: string) => "%" + q + "%"
for (const q of ["forwarding", "handle", "serialize cache entry"]) {
  const stmt = db.prepare(`SELECT id FROM brain_symbol WHERE project_id=? AND COALESCE(line_start,0)>0 AND name NOT LIKE '/%/%'
    AND (name LIKE ? COLLATE NOCASE OR qualified_name LIKE ? COLLATE NOCASE OR docstring LIKE ? COLLATE NOCASE OR source_text LIKE ? COLLATE NOCASE) LIMIT ?`)
  const times: number[] = []
  let n = 0
  for (let i = 0; i < 3; i++) { const t = performance.now(); n = stmt.all(P, like(q), like(q), like(q), like(q), 1000).length; times.push(Math.round(performance.now() - t)) }
  console.log(JSON.stringify({ query: q, rows: n, ms_each_run: times }))
}
