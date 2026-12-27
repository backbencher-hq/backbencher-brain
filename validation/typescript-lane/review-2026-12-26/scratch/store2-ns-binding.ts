import Database from "better-sqlite3"
import { buildBindingIndex } from "../../../../src/ast/build-binding-index"
import { resolveImportBoundTargets } from "../../../../src/ast/binding-resolution"

const db = new Database(":memory:")
db.exec(`
CREATE TABLE brain_file (id TEXT PRIMARY KEY, project_id TEXT, relative_path TEXT, language TEXT);
CREATE TABLE brain_symbol (id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, owner_symbol_id TEXT, symbol_type TEXT, parameters TEXT);
CREATE TABLE brain_import (project_id TEXT, file_id TEXT, import_path TEXT, imported_name TEXT, imported_as TEXT, import_type TEXT);
CREATE TABLE brain_relationship (id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT, target_external TEXT, source_external TEXT, relationship_type TEXT, metadata TEXT, is_cross_file INTEGER);
`)
const pid = "p"
const insF = db.prepare("INSERT INTO brain_file VALUES (?,?,?,?)")
insF.run("f_client", pid, "src/client.ts", "typescript"); insF.run("f_ns", pid, "src/ns.ts", "typescript")
const insS = db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?,?,?)")
insS.run("s_run", pid, "f_client", "run", null, "function", null)
insS.run("s_N", pid, "f_ns", "N", null, "namespace", null)
insS.run("s_f", pid, "f_ns", "f", "s_N", "function", null)
const insR = db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?,?,?)")
// client `import { N } from './ns'` : imports edge target N
insR.run(`${pid}:rel:file:src/client.ts:N:imports:1`, pid, null, null, "N", "src/client.ts", "imports", JSON.stringify({module:"./ns", declaredKind:"named", declaredName:"N", isTypeOnly:false, fileLevel:true, importedBindings:["N"]}), 0)
// ns exports N
insR.run(`${pid}:rel:file:src/ns.ts:N:exports:5`, pid, null, "s_N", "N", "src/ns.ts", "exports", JSON.stringify({isDefault:false, fileLevel:true}), 0)
// call N.f()
insR.run(`${pid}:rel:s_run:f:calls:2`, pid, "s_run", null, "f", null, "calls", JSON.stringify({calleeExpression:"N.f", typescriptUnresolvedReceiver:true}), 0)
const { index } = buildBindingIndex(db, pid)
console.log("imports:", JSON.stringify([...(index.importsByFile ?? [])]), "exports:", JSON.stringify([...(index.exportsByFile ?? [])].map(([k,v]:any)=>[k,[...v]])))
const out = resolveImportBoundTargets(db as any, pid, { index })
console.log("out:", JSON.stringify(out))
console.log(db.prepare("SELECT id, target_symbol_id, metadata FROM brain_relationship WHERE id LIKE '%:f:calls:2'").get())
