import Database from "better-sqlite3"
import { refuteUnprovableExternalClaims } from "../../../../src/ast/parallel-indexer"
const db = new Database(":memory:")
db.exec(`CREATE TABLE brain_file (id TEXT PRIMARY KEY, project_id TEXT, relative_path TEXT, language TEXT)`)
db.exec(`CREATE TABLE brain_symbol (id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, symbol_type TEXT)`)
db.exec(`CREATE TABLE brain_relationship (id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT, target_external TEXT, relationship_type TEXT, metadata TEXT)`)
const p = "p"
db.prepare("INSERT INTO brain_file VALUES (?,?,?,?)").run("fa", p, "src/a.ts", "typescript")
db.prepare("INSERT INTO brain_file VALUES (?,?,?,?)").run("fb", p, "src/b.js", "javascript")
db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?)").run("sa", p, "fa", "f", "function")
db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?)").run("sb", p, "fb", "join", "function")
// stdlib import with target field but no specifier (the analyzer's shape)
db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?)").run("r1", p, "sa", null, "path:join", "imports", JSON.stringify({ isStdlib: true, isExternalTarget: true, module: "path" }))
// a non-stdlib claim with no spec is still refutable when exactly one project declaration exists
db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?)").run("r2", p, "sa", null, "join", "imports", JSON.stringify({ isExternalTarget: true }))
const res = refuteUnprovableExternalClaims(db as any, p)
console.log(JSON.stringify(res))
console.log(db.prepare("SELECT id, json_extract(metadata,'$.isExternalTarget') ext, json_extract(metadata,'$.externalClaimRefuted') refuted FROM brain_relationship ORDER BY id").all())
