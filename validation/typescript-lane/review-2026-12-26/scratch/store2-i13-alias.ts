import Database from "better-sqlite3"
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { applyI13ScopingRefusal } from "../../../../src/ast/typescript-i13-scoping-refusal"

const root = mkdtempSync(join(tmpdir(), "i13-alias-"))
mkdirSync(join(root, "src", "lib"), { recursive: true })
writeFileSync(join(root, "src", "lib", "f.ts"), "export function helper(){ return 1 }\n")
writeFileSync(join(root, "src", "client.ts"), "import { helper } from '@/lib/f'\nexport function run(){ return helper() }\n")
const db = new Database(":memory:")
db.exec(`
CREATE TABLE brain_file (id TEXT PRIMARY KEY, project_id TEXT, path TEXT, relative_path TEXT, language TEXT);
CREATE TABLE brain_symbol (id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, owner_symbol_id TEXT);
CREATE TABLE brain_relationship (id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT, relationship_type TEXT, line_number INTEGER, target_external TEXT, is_cross_file INTEGER, metadata TEXT);
CREATE TABLE brain_import (project_id TEXT, file_id TEXT, import_path TEXT, imported_as TEXT, imported_name TEXT);
`)
const pid = "p"
const insF = db.prepare("INSERT INTO brain_file VALUES (?,?,?,?,?)")
insF.run("f_client", pid, join(root, "src/client.ts"), "src/client.ts", "typescript")
insF.run("f_lib", pid, join(root, "src/lib/f.ts"), "src/lib/f.ts", "typescript")
db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?)").run("s_run", pid, "f_client", "run", null)
db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?)").run("s_helper", pid, "f_lib", "helper", null)
db.prepare("INSERT INTO brain_import VALUES (?,?,?,?,?)").run(pid, "f_client", "@/lib/f", "helper", "helper")
// row: call helper in client, bound to helper in lib via i13-ranked
db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?,?,?)").run("r1", pid, "s_run", "s_helper", "calls", 2, "helper", 1, '{"bindingBasis":"i13-ranked"}')
const res = applyI13ScopingRefusal(db, pid)
console.log("i13:", JSON.stringify({scanned: res.scanned, withdrawn: res.withdrawn, reasons: res.rows.map((r:any)=>r.why)}))
console.log(db.prepare("SELECT id, target_symbol_id, metadata FROM brain_relationship").get())
