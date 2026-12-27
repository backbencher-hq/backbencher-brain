// Synthetic store matrix: which TS import shapes resolve through buildBindingIndex +
// resolveImportBoundTargets + applyTypeScriptAliasRebind today?
import Database from "better-sqlite3"
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { buildBindingIndex } from "../../../../src/ast/build-binding-index"
import { resolveImportBoundTargets } from "../../../../src/ast/binding-resolution"
import { applyTypeScriptAliasRebind } from "../../../../src/ast/typescript-alias-rebind"

type Case = {
  name: string
  files: Record<string, string>
  imports: Array<{ file: string; leaf: string; module: string; declaredName: string; declaredKind: string; alias?: string; localBinding?: boolean; isTypeOnly?: boolean }>
  exports: Array<{ file: string; name: string; symbol: string; isDefault?: boolean }>
  reexports?: Array<{ file: string; module: string; declared: string; exportedAs: string }>
  row: { id: string; leaf: string; kind: string; callee?: string }
  want: string | null // expected target symbol id
}

const CASES: Case[] = [
  {
    name: "barrel alias",
    files: { "src/barrel.ts": "export { helper } from './lib'\n", "src/lib.ts": "export function helper(){}\n", "src/c.ts": "import { helper as h } from './barrel'\nh()\n" },
    imports: [{ file: "src/c.ts", leaf: "h", module: "./barrel", declaredName: "helper", declaredKind: "named", alias: "h" }],
    exports: [{ file: "src/barrel.ts", name: "helper", symbol: null as any }, { file: "src/lib.ts", name: "helper", symbol: "s_helper" }],
    reexports: [{ file: "src/barrel.ts", module: "./lib", declared: "helper", exportedAs: "helper" }],
    row: { id: "r1", leaf: "h", kind: "calls", callee: "h" },
    want: "s_helper",
  },
  {
    name: "default import via barrel",
    files: { "src/barrel.ts": "export { default } from './lib'\n", "src/lib.ts": "export default function helper(){}\n", "src/c.ts": "import h from './barrel'\nh()\n" },
    imports: [{ file: "src/c.ts", leaf: "h", module: "./barrel", declaredName: "h", declaredKind: "default" }],
    exports: [{ file: "src/lib.ts", name: "helper", symbol: "s_helper", isDefault: true }],
    reexports: [{ file: "src/barrel.ts", module: "./lib", declared: "default", exportedAs: "default" }],
    row: { id: "r1", leaf: "h", kind: "calls", callee: "h" },
    want: "s_helper",
  },
  {
    name: "require equals namespace call",
    files: { "src/lib.ts": "export function helper(){}\n", "src/c.ts": "import m = require('./lib')\nm.helper()\n" },
    imports: [{ file: "src/c.ts", leaf: "c\u0000./lib:*", module: "./lib", declaredName: "*", declaredKind: "namespace", alias: "m", localBinding: true }],
    exports: [{ file: "src/lib.ts", name: "helper", symbol: "s_helper" }],
    row: { id: "r1", leaf: "helper", kind: "calls", callee: "m.helper" },
    want: "s_helper",
  },
  {
    name: "type-only alias reference",
    files: { "src/lib.ts": "export interface Foo { x: number }\n", "src/c.ts": "import { type Foo as Bar } from './lib'\nlet y: Bar\n" },
    imports: [{ file: "src/c.ts", leaf: "Bar", module: "./lib", declaredName: "Foo", declaredKind: "named", alias: "Bar" }],
    exports: [{ file: "src/lib.ts", name: "Foo", symbol: "s_foo" }],
    row: { id: "r1", leaf: "Bar", kind: "references" },
    want: "s_foo",
  },
  {
    name: "destructured require",
    files: { "src/lib.ts": "export function helper(){}\n", "src/c.ts": "const { helper } = require('./lib')\nhelper()\n" },
    imports: [{ file: "src/c.ts", leaf: "c\u0000./lib:*", module: "./lib", declaredName: "*", declaredKind: "namespace", alias: "helper", localBinding: true }],
    exports: [{ file: "src/lib.ts", name: "helper", symbol: "s_helper" }],
    row: { id: "r1", leaf: "helper", kind: "calls", callee: "helper" },
    want: "s_helper",
  },
]

for (const c of CASES) {
  const root = mkdtempSync(join(tmpdir(), "shape-"))
  for (const [rel, body] of Object.entries(c.files)) {
    const abs = join(root, rel)
    mkdirSync(join(abs, ".."), { recursive: true })
    writeFileSync(abs, body)
  }
  const db = new Database(":memory:")
  db.exec(`CREATE TABLE brain_file (id TEXT PRIMARY KEY, project_id TEXT, path TEXT, relative_path TEXT, language TEXT);
CREATE TABLE brain_symbol (id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, owner_symbol_id TEXT, symbol_type TEXT, parameters TEXT, line_start INTEGER, is_declaration INTEGER);
CREATE TABLE brain_import (project_id TEXT, file_id TEXT, import_path TEXT, imported_name TEXT, imported_as TEXT, import_type TEXT);
CREATE TABLE brain_relationship (id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT, target_external TEXT, source_external TEXT, relationship_type TEXT, metadata TEXT, is_cross_file INTEGER);`)
  const pid = "p"
  let n = 0
  const fids: Record<string, string> = {}
  for (const rel of Object.keys(c.files)) {
    n++
    const fid = `f${n}`
    fids[rel] = fid
    db.prepare("INSERT INTO brain_file VALUES (?,?,?,?,?)").run(fid, pid, join(root, rel), rel, "typescript")
  }
  db.prepare("INSERT INTO brain_symbol (id,project_id,file_id,name,owner_symbol_id,symbol_type,parameters) VALUES (?,?,?,?,?,?,?)").run("s_run", pid, fids[Object.keys(c.files).at(-1)!], "run", null, "function", null)
  db.prepare("INSERT INTO brain_symbol (id,project_id,file_id,name,owner_symbol_id,symbol_type,parameters) VALUES (?,?,?,?,?,?,?)").run("s_helper", pid, fids["src/lib.ts"]!, "helper", null, "function", null)
  db.prepare("INSERT INTO brain_symbol (id,project_id,file_id,name,owner_symbol_id,symbol_type,parameters) VALUES (?,?,?,?,?,?,?)").run("s_foo", pid, fids["src/lib.ts"]!, "Foo", null, "interface", null)
  for (const im of c.imports) {
    db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?,?,?)").run(`${pid}:rel:file:${im.file}:${im.leaf}:imports:1`, pid, null, null, im.leaf, im.file, "imports", JSON.stringify({ module: im.module, declaredKind: im.declaredKind, declaredName: im.declaredName, ...(im.alias ? { alias: im.alias } : {}), ...(im.localBinding ? { localBinding: true } : {}), importedBindings: [im.alias ?? im.declaredName] }), 0)
  }
  for (const rx of c.reexports ?? []) {
    db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?,?,?)").run(`${pid}:rel:file:${rx.file}:${rx.declared}:imports:1`, pid, null, null, rx.declared, rx.file, "imports", JSON.stringify({ module: rx.module, isReExport: true, declaredName: rx.declared, exportedAs: rx.exportedAs, importedBindings: [rx.declared] }), 0)
  }
  for (const ex of c.exports) {
    db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?,?,?)").run(`${pid}:rel:file:${ex.file}:${ex.name}:exports:1`, pid, null, ex.symbol, ex.name, ex.file, "exports", JSON.stringify({ isDefault: !!ex.isDefault }), 0)
  }
  db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?,?,?)").run(`${pid}:rel:s_run:${c.row.leaf}:${c.row.kind}:1`, pid, "s_run", null, c.row.leaf, null, c.row.kind, JSON.stringify({ calleeExpression: c.row.callee ?? c.row.leaf }), 0)
  const { index } = buildBindingIndex(db, pid)
  const out = resolveImportBoundTargets(db, pid, { index })
  let got = (db.prepare("SELECT target_symbol_id ts FROM brain_relationship WHERE id = ?").get(`${pid}:rel:s_run:${c.row.leaf}:${c.row.kind}:1`) as any)?.ts ?? null
  let via = "binding"
  if (!got) {
    const a = applyTypeScriptAliasRebind(db, pid, root)
    got = (db.prepare("SELECT target_symbol_id ts FROM brain_relationship WHERE id = ?").get(`${pid}:rel:s_run:${c.row.leaf}:${c.row.kind}:1`) as any)?.ts ?? null
    via = `alias(rebound=${a.rebound},external=${a.keptExternalSpecifier},notdecl=${a.keptNotDeclaredInModule},wrong=${a.keptWrongShape})`
  }
  console.log(`${c.name.padEnd(32)} got=${JSON.stringify(got)} want=${c.want} ${got === c.want ? "OK" : "MISS"} (${via})`)
}
