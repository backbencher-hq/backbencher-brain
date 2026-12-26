import Database from "better-sqlite3"
import { buildBindingIndex } from "../../../../src/ast/build-binding-index"
import { resolveImportBoundTargets } from "../../../../src/ast/binding-resolution"
import { resolveTypeScriptNamespaceOwners } from "../../../../src/ast/typescript-namespace-owner-resolution"

const db = new Database(":memory:")
db.exec(`CREATE TABLE brain_file (id TEXT PRIMARY KEY, project_id TEXT, relative_path TEXT, language TEXT);
CREATE TABLE brain_symbol (id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, owner_symbol_id TEXT, symbol_type TEXT, parameters TEXT);
CREATE TABLE brain_import (project_id TEXT, file_id TEXT, import_path TEXT, imported_name TEXT, imported_as TEXT, import_type TEXT);
CREATE TABLE brain_relationship (id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT, target_external TEXT, source_external TEXT, relationship_type TEXT, metadata TEXT, is_cross_file INTEGER);`)
const pid = "p"
db.prepare("INSERT INTO brain_file VALUES (?,?,?,?)").run("f_c", pid, "src/c.ts", "typescript")
db.prepare("INSERT INTO brain_file VALUES (?,?,?,?)").run("f_ns", pid, "src/ns.ts", "typescript")
db.prepare("INSERT INTO brain_symbol (id,project_id,file_id,name,owner_symbol_id,symbol_type,parameters) VALUES (?,?,?,?,?,?,?)").run("s_run", pid, "f_c", "run", null, "function", null)
db.prepare("INSERT INTO brain_symbol (id,project_id,file_id,name,owner_symbol_id,symbol_type,parameters) VALUES (?,?,?,?,?,?,?)").run("s_N", pid, "f_ns", "N", null, "namespace", null)
db.prepare("INSERT INTO brain_symbol (id,project_id,file_id,name,owner_symbol_id,symbol_type,parameters) VALUES (?,?,?,?,?,?,?)").run("s_f", pid, "f_ns", "f", "s_N", "function", null)
const insR = db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?,?,?)")
// c: import { N } from './ns'
insR.run(`${pid}:rel:file:src/c.ts:N:imports:1`, pid, null, null, "N", "src/c.ts", "imports", JSON.stringify({module:"./ns", declaredKind:"named", declaredName:"N", isTypeOnly:false, fileLevel:true, importedBindings:["N"]}), 0)
// ns: export namespace N
insR.run(`${pid}:rel:file:src/ns.ts:N:exports:1`, pid, null, "s_N", "N", "src/ns.ts", "exports", JSON.stringify({isDefault:false, fileLevel:true}), 0)
// call N.f() in c
insR.run(`${pid}:rel:s_run:f:calls:2`, pid, "s_run", null, "f", null, "calls", JSON.stringify({calleeExpression:"N.f", typescriptUnresolvedReceiver:true}), 0)
const { index } = buildBindingIndex(db, pid)
console.log("imports:", JSON.stringify([...(index.importsByFile ?? [])]), "exports:", JSON.stringify([...(index.exportsByFile ?? [])].map(([k,v]:any)=>[k,[...v]])))
const out = resolveImportBoundTargets(db as any, pid, { index })
console.log("binding out:", JSON.stringify(out))
console.log("row:", db.prepare("SELECT target_symbol_id ts FROM brain_relationship WHERE id LIKE '%:f:calls:2'").get())
const ns = resolveTypeScriptNamespaceOwners(db, pid)
console.log("ns pass:", JSON.stringify(ns))
