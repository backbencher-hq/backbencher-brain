import Database from "better-sqlite3"
import { refuteUnprovableExternalClaims } from "../../../../src/ast/parallel-indexer"

const db = new Database(":memory:")
db.exec(`CREATE TABLE brain_file (id TEXT PRIMARY KEY, project_id TEXT, relative_path TEXT, language TEXT, size_bytes INTEGER);
CREATE TABLE brain_symbol (id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, owner_symbol_id TEXT, symbol_type TEXT);
CREATE TABLE brain_relationship (id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT, target_external TEXT, relationship_type TEXT, metadata TEXT, is_cross_file INTEGER);`)
const pid = "p"
db.prepare("INSERT INTO brain_file VALUES (?,?,?,?,?)").run("f1", pid, "src/a.ts", "typescript", 100)
db.prepare("INSERT INTO brain_file VALUES (?,?,?,?,?)").run("f2", pid, "src/b.js", "javascript", 77)
db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?,?)").run("s_f", pid, "f1", "f", null, "function")
db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?,?)").run("s_join", pid, "f2", "join", null, "function")
// analyzer output for `import { join } from 'path'`: import row isExternalTarget+isStdlib, no externalSpecifier
db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?,?)").run("r1", pid, null, null, "path:join", "imports",
  JSON.stringify({ module: "path", isStdlib: true, isExternalTarget: true, declaredKind: "named", declaredName: "join", isTypeOnly: false, fileLevel: true, importedBindings: ["join"] }), 0)
const res = refuteUnprovableExternalClaims(db, pid)
console.log("refute:", JSON.stringify(res))
console.log(db.prepare("SELECT id, metadata FROM brain_relationship").get())
