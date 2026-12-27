// Does the alias rebind respect a same-file declaration that SHADOWS the alias?
import Database from "better-sqlite3"
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { applyTypeScriptAliasRebind } from "../../../../src/ast/typescript-alias-rebind"

function run(name: string, caller: string) {
  const root = mkdtempSync(join(tmpdir(), "s3-sh-"))
  mkdirSync(join(root, "src"), { recursive: true })
  writeFileSync(join(root, "src/caller.ts"), caller)
  writeFileSync(join(root, "src/path.ts"), "export function basename(p: string){ return p }\n")
  const db = new Database(":memory:")
  db.exec(`CREATE TABLE brain_file (id TEXT PRIMARY KEY, project_id TEXT, path TEXT, relative_path TEXT, language TEXT);
CREATE TABLE brain_symbol (id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, owner_symbol_id TEXT, symbol_type TEXT, line_start INTEGER, is_declaration INTEGER, parameters TEXT);
CREATE TABLE brain_relationship (id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT, target_external TEXT, relationship_type TEXT, metadata TEXT, is_cross_file INTEGER);`)
  const pid = "p"
  db.prepare("INSERT INTO brain_file VALUES (?,?,?,?,?)").run("f_c", pid, join(root, "src/caller.ts"), "src/caller.ts", "typescript")
  db.prepare("INSERT INTO brain_file VALUES (?,?,?,?,?)").run("f_p", pid, join(root, "src/path.ts"), "src/path.ts", "typescript")
  db.prepare("INSERT INTO brain_symbol (id,project_id,file_id,name,owner_symbol_id,symbol_type,line_start,is_declaration,parameters) VALUES (?,?,?,?,?,?,?,?,?)").run("s_f", pid, "f_c", "f", null, "function", 2, 0, name === 'shadowed by param' ? JSON.stringify(['pb']) : JSON.stringify(['p']))
  db.prepare("INSERT INTO brain_symbol (id,project_id,file_id,name,owner_symbol_id,symbol_type,line_start,is_declaration) VALUES (?,?,?,?,?,?,?,?)").run("s_pb", pid, "f_c", "pb", "s_f", "parameter", 2, 1)
  db.prepare("INSERT INTO brain_symbol (id,project_id,file_id,name,owner_symbol_id,symbol_type,line_start,is_declaration) VALUES (?,?,?,?,?,?,?,?)").run("s_base", pid, "f_p", "basename", null, "function", 1, 0)
  db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?,?)").run("r1", pid, "s_f", null, "pb", "calls", JSON.stringify({ calleeExpression: "pb", sourceStartIndex: 60 }), 0)
  const res = applyTypeScriptAliasRebind(db, pid, root)
  const row = db.prepare("SELECT target_symbol_id ts FROM brain_relationship WHERE id='r1'").get() as any
  console.log(`${name}: rebound=${res.rebound} target=${row?.ts ?? "NULL"}`)
}
run("shadowed by param", `import { basename as pb } from './path'\nexport function f(pb: any) { return pb() }\n`)
run("plain alias call", `import { basename as pb } from './path'\nexport function f(p: string) { return pb(p) }\n`)
