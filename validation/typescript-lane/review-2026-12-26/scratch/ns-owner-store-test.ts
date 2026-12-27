import Database from "better-sqlite3"
import { resolveTypeScriptNamespaceOwners } from "../../../../src/ast/typescript-namespace-owner-resolution"
const db = new Database(":memory:")
db.exec(`CREATE TABLE brain_file (id TEXT PRIMARY KEY, project_id TEXT, language TEXT)`)
db.exec(`CREATE TABLE brain_symbol (id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, symbol_type TEXT, owner_symbol_id TEXT)`)
db.exec(`CREATE TABLE brain_relationship (id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT, target_external TEXT, relationship_type TEXT, metadata TEXT)`)
const p = "p"
db.prepare("INSERT INTO brain_file VALUES (?,?,?)").run("f1", p, "typescript")
db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?,?)").run("ns", p, "f1", "N", "namespace", null)
db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?,?)").run("fn", p, "f1", "f", "function", "ns")
db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?,?)").run("src", p, "f1", "g", "function", null)
db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?)").run("r1", p, "src", null, "f", "calls", '{"owner":"N","ownerEvidence":"namespace"}')
db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?)").run("r2", p, "src", null, "zzz", "calls", '{"owner":"N","ownerEvidence":"namespace"}')
db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?)").run("r3", p, "src", null, "x", "calls", '{"owner":"N","ownerEvidence":"class-static"}')
const res = resolveTypeScriptNamespaceOwners(db, p)
console.log(JSON.stringify(res))
console.log(db.prepare("SELECT id, target_symbol_id, metadata FROM brain_relationship ORDER BY id").all())
