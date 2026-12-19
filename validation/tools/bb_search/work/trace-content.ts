// Instrumented trace of searchContent for one query: where do candidate ids come from?
import Database from "better-sqlite3"
const db = new Database("validation/tools/bb_search/work/oracle/brain.db", { readonly: true })
const P = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const like = (q: string) => "%" + q + "%"
const q = "ArpSpoofer"
const rows = db.prepare(`SELECT id, name, qualified_name qn, docstring doc, substr(source_text,1,60) body, file_id
  FROM brain_symbol WHERE project_id=? AND COALESCE(line_start,0)>0 AND name NOT LIKE '/%/%'
  AND (name LIKE ? COLLATE NOCASE ESCAPE '\\' OR qualified_name LIKE ? COLLATE NOCASE ESCAPE '\\' OR docstring LIKE ? COLLATE NOCASE ESCAPE '\\' OR source_text LIKE ? COLLATE NOCASE ESCAPE '\\')`).all(P, like(q), like(q), like(q), like(q)) as any[]
const byField = { name: 0, qualified: 0, doc: 0, bodyOnly: 0 }
for (const r of rows) {
  const n = r.name.toLowerCase().includes(q.toLowerCase())
  const qq = (r.qn ?? "").toLowerCase().includes(q.toLowerCase())
  const d = (r.doc ?? "").toLowerCase().includes(q.toLowerCase())
  const b = (r.body ?? "").toLowerCase().includes(q.toLowerCase())
  if (n) byField.name++
  else if (qq) byField.qualified++
  else if (d) byField.doc++
  else if (b) byField.bodyOnly++
}
console.log(JSON.stringify({ query: q, total_rows: rows.length, byField, sample: rows.slice(0,5).map(r=>({name:r.name, qn:r.qn, body:r.body})) }, null, 2))
