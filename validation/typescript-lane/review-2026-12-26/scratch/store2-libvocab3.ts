// Confirm the derived vocabulary does not claim a project/local name and is idempotent.
import Database from "better-sqlite3"
import { applyTypeScriptLibExternalDeclaration } from "../../../../src/ast/typescript-lib-external-declaration"
const db = new Database(":memory:")
db.exec(`
CREATE TABLE brain_file (id TEXT PRIMARY KEY, project_id TEXT, relative_path TEXT, language TEXT);
CREATE TABLE brain_symbol (id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, owner_symbol_id TEXT);
CREATE TABLE brain_relationship (id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT, target_external TEXT, relationship_type TEXT, metadata TEXT);
`)
const pid = "p"
db.prepare("INSERT INTO brain_file VALUES (?,?,?,?)").run("f_c", pid, "src/client.ts", "typescript")
db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?)").run("s_run", pid, "f_c", "run", null)
db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?)").run("r1", pid, "s_run", null, "Date", "uses", '{}')
const r1 = applyTypeScriptLibExternalDeclaration(db, pid)
const r2 = applyTypeScriptLibExternalDeclaration(db, pid)
console.log("run1", r1.declared, r1.vocabularySize, "run2", r2.declared, r2.scanned)
