// Exercise i13 Arm 2 (qualifier contradiction) for a TS type-family reference (should be kept?)
import Database from "better-sqlite3"
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { applyI13ScopingRefusal } from "../../../../src/ast/typescript-i13-scoping-refusal"
const root = mkdtempSync(join(tmpdir(), "i13-t-"))
mkdirSync(join(root, "src"), { recursive: true })
writeFileSync(join(root, "src/lib.ts"), "export namespace NS { export function f(){} }\nexport function other(){}\n")
writeFileSync(join(root, "src/c.ts"), "import { other } from './lib'\nexport function g(){ return NS.f() }\n")
const db = new Database(":memory:")
db.exec(`CREATE TABLE brain_file (id TEXT PRIMARY KEY, project_id TEXT, path TEXT, relative_path TEXT, language TEXT);
CREATE TABLE brain_symbol (id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, owner_symbol_id TEXT);
CREATE TABLE brain_relationship (id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT, relationship_type TEXT, line_number INTEGER, target_external TEXT, is_cross_file INTEGER, metadata TEXT);
CREATE TABLE brain_import (project_id TEXT, file_id TEXT, import_path TEXT, imported_as TEXT, imported_name TEXT);
CREATE TABLE brain_project_meta (project_id TEXT, key TEXT, value TEXT);`)
const pid = "p"
db.prepare("INSERT INTO brain_file VALUES (?,?,?,?,?)").run("f_c", pid, join(root, "src/c.ts"), "src/c.ts", "typescript")
db.prepare("INSERT INTO brain_file VALUES (?,?,?,?,?)").run("f_l", pid, join(root, "src/lib.ts"), "src/lib.ts", "typescript")
db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?)").run("s_g", pid, "f_c", "g", null)
db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?)").run("s_ns", pid, "f_l", "NS", null)
db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?)").run("s_f", pid, "f_l", "f", "s_ns")
db.prepare("INSERT INTO brain_import VALUES (?,?,?,?,?)").run(pid, "f_c", "./lib", "other", "other")
db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?,?,?)").run("r1", pid, "s_g", "s_f", "calls", 2, "NS.f", 1, '{"bindingBasis":"i13-ranked","calleeExpression":"NS.f"}')
const res = applyI13ScopingRefusal(db, pid)
console.log("i13:", JSON.stringify({ scanned: res.scanned, withdrawn: res.withdrawn, why: res.rows.map((r:any)=>`arm${r.arm}:${r.why}`) }))
