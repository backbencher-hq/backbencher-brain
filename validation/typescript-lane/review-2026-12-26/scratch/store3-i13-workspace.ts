import Database from "better-sqlite3"
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { applyI13ScopingRefusal } from "../../../../src/ast/typescript-i13-scoping-refusal"

const root = mkdtempSync(join(tmpdir(), "i13-ws-"))
mkdirSync(join(root, "packages/ui/src"), { recursive: true })
mkdirSync(join(root, "apps/web/src"), { recursive: true })
writeFileSync(join(root, "packages/ui/src/index.ts"), "export function Button(){}\n")
writeFileSync(join(root, "apps/web/src/page.ts"), "import { Button } from '@mono/ui'\nexport function render(){ return Button() }\n")
const db = new Database(":memory:")
db.exec(`CREATE TABLE brain_file (id TEXT PRIMARY KEY, project_id TEXT, path TEXT, relative_path TEXT, language TEXT);
CREATE TABLE brain_symbol (id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, owner_symbol_id TEXT);
CREATE TABLE brain_relationship (id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT, relationship_type TEXT, line_number INTEGER, target_external TEXT, is_cross_file INTEGER, metadata TEXT);
CREATE TABLE brain_import (project_id TEXT, file_id TEXT, import_path TEXT, imported_as TEXT, imported_name TEXT);
CREATE TABLE brain_project_meta (project_id TEXT, key TEXT, value TEXT);`)
const pid = "p"
db.prepare("INSERT INTO brain_file VALUES (?,?,?,?,?)").run("f_w", pid, join(root, "apps/web/src/page.ts"), "apps/web/src/page.ts", "typescript")
db.prepare("INSERT INTO brain_file VALUES (?,?,?,?,?)").run("f_u", pid, join(root, "packages/ui/src/index.ts"), "packages/ui/src/index.ts", "typescript")
db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?)").run("s_render", pid, "f_w", "render", null)
db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?)").run("s_btn", pid, "f_u", "Button", null)
db.prepare("INSERT INTO brain_import VALUES (?,?,?,?,?)").run(pid, "f_w", "@mono/ui", "Button", "Button")
db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?,?,?)").run("r1", pid, "s_render", "s_btn", "calls", 2, "Button", 1, '{"bindingBasis":"i13-ranked","calleeExpression":"Button"}')
const res = applyI13ScopingRefusal(db, pid)
console.log("i13:", JSON.stringify({ scanned: res.scanned, withdrawn: res.withdrawn, why: res.rows.map((r:any)=>r.why) }))
