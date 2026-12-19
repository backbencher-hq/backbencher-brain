// Find tokens that appear ONLY in symbol bodies (never in any name/qualified_name).
import Database from "better-sqlite3"
const db = new Database("validation/tools/bb_search/work/oracle/brain.db", { readonly: true })
const P = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const only = (q: string) => {
  const nameHits = (db.prepare(`SELECT COUNT(*) n FROM brain_symbol WHERE project_id=? AND COALESCE(line_start,0)>0 AND name NOT LIKE '/%/%' AND (name LIKE ? COLLATE NOCASE OR qualified_name LIKE ? COLLATE NOCASE)`).get(P,"%"+q+"%","%"+q+"%") as any).n
  const bodyHits = (db.prepare(`SELECT COUNT(*) n FROM brain_symbol WHERE project_id=? AND COALESCE(line_start,0)>0 AND name NOT LIKE '/%/%' AND source_text LIKE ? COLLATE NOCASE`).get(P,"%"+q+"%") as any).n
  return { q, nameHits, bodyHits }
}
// a token in the code but not in identifiers
for (const t of ["forwarding","channel","readonly","timeout"]) console.log(JSON.stringify(only(t)))
