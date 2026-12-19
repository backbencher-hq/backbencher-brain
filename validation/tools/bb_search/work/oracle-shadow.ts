// Oracle for the SRCH-011 giant-path leg: a token that appears as a NAME in some
// rows and ONLY IN THE BODY in others, with a small unambiguous set.
import Database from "better-sqlite3"
const db = new Database("validation/tools/bb_search/work/oracle/brain.db", { readonly: true })
const P = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const like = (q: string) => "%" + q + "%"
for (const q of ["grabber", "forwarding", "sniffer"]) {
  const nameRows = db.prepare(`SELECT COUNT(*) n FROM brain_symbol WHERE project_id=? AND COALESCE(line_start,0)>0 AND name NOT LIKE '/%/%' AND (name LIKE ? COLLATE NOCASE OR qualified_name LIKE ? COLLATE NOCASE)`).get(P, like(q), like(q)) as any
  const anyRows = db.prepare(`SELECT COUNT(*) n FROM brain_symbol WHERE project_id=? AND COALESCE(line_start,0)>0 AND name NOT LIKE '/%/%' AND (name LIKE ? COLLATE NOCASE OR qualified_name LIKE ? COLLATE NOCASE OR docstring LIKE ? COLLATE NOCASE OR source_text LIKE ? COLLATE NOCASE)`).get(P, like(q), like(q), like(q), like(q)) as any
  console.log(JSON.stringify({ q, name_only: nameRows.n, four_field: anyRows.n }))
}
