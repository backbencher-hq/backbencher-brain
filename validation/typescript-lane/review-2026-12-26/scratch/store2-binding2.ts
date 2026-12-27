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
insF.run("f_client", pid, "src/client.ts", "typescript"); insF.run("f_mod", pid, "src/mod.ts", "typescript"); insF.run("f_def", pid, "src/def.ts", "typescript")
const insS = db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?,?,?)")
insS.run("s_fn", pid, "f_client", "run", null, "function", null)
insS.run("s_helper", pid, "f_mod", "helper", null, "function", null)
insS.run("s_default_fn", pid, "f_def", "helperDefault", null, "function", null)
const insR = db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?,?,?)")
// analyzer-accurate default import shape (probe1): target_external = local def; declaredName = def; declaredKind default
insR.run(`${pid}:rel:file:src/client.ts:def:imports:1`, pid, null, null, "def", "src/client.ts", "imports", JSON.stringify({module:"./def", declaredKind:"default", declaredName:"def", isTypeOnly:false, fileLevel:true, importedBindings:["def"]}), 0)
// exports default edge from def.ts
insR.run(`${pid}:rel:file:src/def.ts:helperDefault:exports:1`, pid, null, "s_default_fn", "helperDefault", "src/def.ts", "exports", JSON.stringify({isDefault:true, kind:"function", fileLevel:true}), 0)
// call row from client: def()
insR.run(`${pid}:rel:s_fn:def:calls:2`, pid, "s_fn", null, "def", null, "calls", JSON.stringify({calleeExpression:"def", sourceStartIndex:0, callSiteStartIndex:20}), 0)
const { index, stats } = buildBindingIndex(db, pid)
console.log("stats:", JSON.stringify(stats))
console.log("defaults:", JSON.stringify([...(index.defaultExportSymbols ?? [])]), "imports:", JSON.stringify([...(index.importsByFile ?? [])]), "exports:", JSON.stringify([...(index.exportsByFile ?? [])].map(([k,v]:any)=>[k,[...v]])))
const out = resolveImportBoundTargets(db as any, pid, { index })
console.log("out:", JSON.stringify(out))
console.log(db.prepare("SELECT id, target_symbol_id, metadata FROM brain_relationship WHERE id LIKE '%:def:calls:2'").get())
