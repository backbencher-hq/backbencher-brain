import Database from "better-sqlite3"
import { applyTypeScriptLibExternalDeclaration } from "../../../../src/ast/typescript-lib-external-declaration"

const db = new Database(":memory:")
db.exec(`
CREATE TABLE brain_file (id TEXT PRIMARY KEY, project_id TEXT, relative_path TEXT, language TEXT);
CREATE TABLE brain_symbol (id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, owner_symbol_id TEXT);
CREATE TABLE brain_relationship (id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT, target_external TEXT, relationship_type TEXT, metadata TEXT);
`)
const pid = "p"
const insF = db.prepare("INSERT INTO brain_file VALUES (?,?,?,?)")
insF.run("f_c", pid, "src/client.ts", "typescript"); insF.run("f_l", pid, "src/lib.ts", "typescript")
db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?)").run("s_run", pid, "f_c", "run", null)
const ins = db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?)")
ins.run("r1", pid, "s_run", null, "BigInt", "uses", '{}')
ins.run("r2", pid, "s_run", null, "WeakRef", "uses", '{}')
ins.run("r3", pid, "s_run", null, "Proxy", "uses", '{}')
ins.run("r4", pid, "s_run", null, "SharedArrayBuffer", "uses", '{}')
ins.run("r5", pid, "s_run", null, "MyLocalThing", "uses", '{}')
const res = applyTypeScriptLibExternalDeclaration(db, pid)
console.log(JSON.stringify(res))
console.log(db.prepare("SELECT id, target_external, json_extract(metadata,'$.bindingPolicy') bp, json_extract(metadata,'$.externalProof') ep FROM brain_relationship").all())
