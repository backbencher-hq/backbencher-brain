// Independent SQL census of the same store bb_health reads. No bb code on this
// path at all: raw better-sqlite3 against the project's brain.db, so a shared
// helper cannot make the tool and the check agree by construction.
import Database from "better-sqlite3"
const db = new Database(process.argv[2], { readonly: true })
const pid = process.argv[3]
const q = (s) => Number(db.prepare(s).get(pid)?.c ?? 0)
console.log(JSON.stringify({
  files: q("SELECT COUNT(*) c FROM brain_file WHERE project_id = ?"),
  symbols: q("SELECT COUNT(*) c FROM brain_symbol WHERE project_id = ?"),
  relationships: q("SELECT COUNT(*) c FROM brain_relationship WHERE project_id = ?"),
  imports: q("SELECT COUNT(*) c FROM brain_import WHERE project_id = ?"),
  syntaxErrors: q("SELECT COUNT(*) c FROM brain_file WHERE project_id = ? AND has_syntax_errors = 1"),
}))
db.close()
