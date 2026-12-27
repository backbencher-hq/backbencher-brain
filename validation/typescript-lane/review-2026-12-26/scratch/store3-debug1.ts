import Database from "better-sqlite3"
import { buildBindingIndex } from "../../../../src/ast/build-binding-index"
import { resolveImportBoundTargets, resolveThroughReexports } from "../../../../src/ast/binding-resolution"
const db = new Database(":memory:")
db.exec(`CREATE TABLE brain_file (id TEXT PRIMARY KEY, project_id TEXT, path TEXT, relative_path TEXT, language TEXT);
CREATE TABLE brain_symbol (id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, owner_symbol_id TEXT, symbol_type TEXT, parameters TEXT, line_start INTEGER, is_declaration INTEGER);
CREATE TABLE brain_import (project_id TEXT, file_id TEXT, import_path TEXT, imported_name TEXT, imported_as TEXT, import_type TEXT);
CREATE TABLE brain_relationship (id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT, target_external TEXT, source_external TEXT, relationship_type TEXT, metadata TEXT, is_cross_file INTEGER);`)
const pid="p"
const fs=[["f1","src/cl.ts"],["f2","src/a.ts"],["f3","src/b.ts"],["f4","src/c.ts"]]
for(const [id,rel] of fs) db.prepare("INSERT INTO brain_file VALUES (?,?,?,?,?)").run(id,pid,"/x/"+rel,rel,"typescript")
db.prepare("INSERT INTO brain_symbol (id,project_id,file_id,name,owner_symbol_id,symbol_type,parameters) VALUES (?,?,?,?,?,?,?)").run("s_run",pid,"f1","run",null,"function",null)
db.prepare("INSERT INTO brain_symbol (id,project_id,file_id,name,owner_symbol_id,symbol_type,parameters) VALUES (?,?,?,?,?,?,?)").run("s_foo",pid,"f4","Foo",null,"interface",null)
const R=db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?,?,?)")
R.run(`${pid}:rel:file:src/cl.ts:Bar:imports:1`,pid,null,null,"Bar","src/cl.ts","imports",JSON.stringify({module:"./a",declaredKind:"named",declaredName:"Foo",alias:"Bar",importedBindings:["Bar"]}),0)
R.run(`${pid}:rel:file:src/a.ts:Foo:imports:2`,pid,null,null,"Foo","src/a.ts","imports",JSON.stringify({module:"./b",isReExport:true,declaredName:"Foo",exportedAs:"Foo",importedBindings:["Foo"]}),0)
R.run(`${pid}:rel:file:src/b.ts:Foo:imports:3`,pid,null,null,"Foo","src/b.ts","imports",JSON.stringify({module:"./c",isReExport:true,declaredName:"Foo",exportedAs:"Foo",importedBindings:["Foo"]}),0)
R.run(`${pid}:rel:file:src/a.ts:Foo:exports:1`,pid,null,null,"Foo","src/a.ts","exports",JSON.stringify({isDefault:false}),0)
R.run(`${pid}:rel:file:src/b.ts:Foo:exports:1`,pid,null,null,"Foo","src/b.ts","exports",JSON.stringify({isDefault:false}),0)
R.run(`${pid}:rel:file:src/c.ts:Foo:exports:1`,pid,null,"s_foo","Foo","src/c.ts","exports",JSON.stringify({isDefault:false}),0)
R.run(`${pid}:rel:s_run:Bar:references:1`,pid,"s_run",null,"Bar",null,"references",JSON.stringify({}),0)
const {index,stats}=buildBindingIndex(db,pid)
console.log("stats",JSON.stringify(stats))
console.log("reexportsByFile",JSON.stringify([...(index.reexportsByFile)].map(([k,v]:any)=>[k,[...v]])))
console.log("chain from f2:",JSON.stringify(resolveThroughReexports(index,"f2","Foo")))
console.log("resolve:",JSON.stringify(resolveImportBoundTargets(db,pid,{index})))
