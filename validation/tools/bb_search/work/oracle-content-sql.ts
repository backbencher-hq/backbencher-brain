// Oracle using the ENGINE's own predicate over the same index.
import Database from "better-sqlite3"
const db = new Database("validation/tools/bb_search/work/oracle/brain.db", { readonly: true })
const P = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const like = (q: string) => "%" + q.replace(/[\\%_]/g, m => "\\" + m) + "%"
const n = (field: string, q: string) => (db.prepare(
  `SELECT COUNT(*) n FROM brain_symbol WHERE project_id=? AND COALESCE(line_start,0)>0 AND name NOT LIKE '/%/%' AND ${field} LIKE ? COLLATE NOCASE ESCAPE '\\'`,
).get(P, like(q)) as any).n
const anyField = (q: string) => (db.prepare(
  `SELECT COUNT(*) n FROM brain_symbol WHERE project_id=? AND COALESCE(line_start,0)>0 AND name NOT LIKE '/%/%'
   AND (name LIKE ? COLLATE NOCASE ESCAPE '\\' OR qualified_name LIKE ? COLLATE NOCASE ESCAPE '\\'
    OR docstring LIKE ? COLLATE NOCASE ESCAPE '\\' OR source_text LIKE ? COLLATE NOCASE ESCAPE '\\')`,
).get(P, like(q), like(q), like(q), like(q)) as any).n
const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE '%fts%'").all() as any[]
for (const q of ["handle", "wallet", "class", "ArpSpoofer"]) {
  console.log(JSON.stringify({ query: q, name: n("name", q), qname: n("qualified_name", q), doc: n("docstring", q), body: n("source_text", q), any_field: anyField(q) }))
}
console.log("fts_tables", tables.map(t => t.name))
