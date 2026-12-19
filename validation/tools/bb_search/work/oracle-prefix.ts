import Database from "better-sqlite3"
const db = new Database("validation/tools/bb_search/work/oracle/brain.db", { readonly: true })
const P = "4c7590f1cba319aac298a50453c0ec440f2dc857"
for (const q of ["handle","wallet"]) {
  const exact = (db.prepare(`SELECT COUNT(*) n FROM brain_symbol WHERE project_id=? AND COALESCE(line_start,0)>0 AND name NOT LIKE '/%/%' AND name = ? COLLATE NOCASE`).get(P,q) as any).n
  const prefix = (db.prepare(`SELECT COUNT(*) n FROM brain_symbol WHERE project_id=? AND COALESCE(line_start,0)>0 AND name NOT LIKE '/%/%' AND name LIKE ? COLLATE NOCASE`).get(P,q+"%") as any).n
  const anyField = (db.prepare(`SELECT COUNT(*) n FROM brain_symbol WHERE project_id=? AND COALESCE(line_start,0)>0 AND name NOT LIKE '/%/%' AND (name LIKE ? COLLATE NOCASE OR qualified_name LIKE ? COLLATE NOCASE OR docstring LIKE ? COLLATE NOCASE OR source_text LIKE ? COLLATE NOCASE)`).get(P,"%"+q+"%","%"+q+"%","%"+q+"%","%"+q+"%") as any).n
  console.log(JSON.stringify({q, exact, prefix, anyField}))
}
