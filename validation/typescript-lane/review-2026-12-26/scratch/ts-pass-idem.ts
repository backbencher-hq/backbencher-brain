import Database from "better-sqlite3"
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { applyTypeScriptAliasRebind } from "../../../../src/ast/typescript-alias-rebind"
import { applyTypeScriptFieldAccessRestore } from "../../../../src/ast/typescript-field-access-restore"

const root = mkdtempSync(join(tmpdir(), "ts-idem-"))
mkdirSync(join(root, "src"), { recursive: true })
writeFileSync(join(root, "src", "caller.ts"), `import { basename as pathBasename } from './path.js'\nexport function f(p: string) { return pathBasename(p) }\n`)
writeFileSync(join(root, "src", "path.ts"), `export function basename(p: string): string { return p }\n`)
writeFileSync(join(root, "src", "fields.ts"), `export class C {\n  private x = 1\n  m() { return this.x }\n}\n`)

const db = new Database(":memory:")
db.exec(`CREATE TABLE brain_file (id TEXT PRIMARY KEY, project_id TEXT, path TEXT, relative_path TEXT, language TEXT)`)
db.exec(`CREATE TABLE brain_symbol (id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, owner_symbol_id TEXT, line_start INTEGER, is_declaration INTEGER)`)
db.exec(`CREATE TABLE brain_relationship (id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT, target_external TEXT, relationship_type TEXT, metadata TEXT, is_cross_file INTEGER)`)
const pid = "p1"
const ins = (id: string, rel: string, lang: string) => db.prepare("INSERT INTO brain_file VALUES (?,?,?,?,?)").run(id, pid, join(root, rel), rel, lang)
ins("f1", "src/caller.ts", "typescript"); ins("f2", "src/path.ts", "typescript"); ins("f3", "src/fields.ts", "typescript")
const sym = (id: string, file: string, name: string, owner: string | null, line: number, decl: number | null) =>
  db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?,?,?)").run(id, pid, file, name, owner, line, decl)
sym("s_f", "f1", "f", null, 2, 0); sym("s_base", "f2", "basename", null, 1, 0); sym("s_x", "f3", "x", "s_C", 2, 0); sym("s_C", "f3", "C", null, 1, 0); sym("s_m", "f3", "m", "s_C", 3, 0)
const rel = (id: string, src: string, tgt: string | null, leaf: string, kind: string, md: string) =>
  db.prepare("INSERT INTO brain_relationship (id, project_id, source_symbol_id, target_symbol_id, target_external, relationship_type, metadata, is_cross_file) VALUES (?,?,?,?,?,?,?,0)").run(id, pid, src, tgt, leaf, kind, md)
// alias row: call pathBasename(p), unclassified
rel("r_alias", "s_f", null, "pathBasename", "calls", '{"calleeExpression":"pathBasename","sourceStartIndex":1}')
// field-access refused row in same file
rel("r_field", "s_m", null, "x", "uses", '{"isFieldAccess":true,"bindingPolicy":"refused-field-access"}')

const a1 = applyTypeScriptAliasRebind(db, pid, root)
const a2 = applyTypeScriptAliasRebind(db, pid, root)
console.log("alias run1", JSON.stringify(a1), "run2 rebound:", a2.rebound, "scanned:", a2.scanned)
const f1 = applyTypeScriptFieldAccessRestore(db, pid)
const f2 = applyTypeScriptFieldAccessRestore(db, pid)
console.log("field run1", JSON.stringify(f1), "run2 restored:", f2.restored, "scanned:", f2.scanned)
console.log(JSON.stringify(db.prepare("SELECT id, target_symbol_id, metadata FROM brain_relationship ORDER BY id").all(), null, 1))
