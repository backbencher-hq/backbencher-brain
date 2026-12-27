// Synthetic store: which alias / barrel shapes resolve today via buildBindingIndex + resolveImportBoundTargets
// + applyTypeScriptAliasRebind?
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
  imports: Array<{ file: string; leaf: string; module: string; declaredKind: string; declaredName?: string; alias?: string; localBinding?: boolean }>
  reexports: Array<{ file: string; module: string; declared: string; exportedAs: string }>
  exports: Array<{ file: string; name: string; symbol: string | null; isDefault?: boolean }>
  row: { leaf: string; kind: string; callee?: string }
  want: string | null
}

const CASES: Case[] = [
  {
    name: "alias in type position",
    files: { "src/m.ts": "export interface Foo { x: number }\n", "src/c.ts": "import { Foo as Bar } from './m'\nlet y: Bar\n" },
    imports: [{ file: "src/c.ts", leaf: "Bar", module: "./m", declaredKind: "named", declaredName: "Foo", alias: "Bar" }],
    reexports: [], exports: [{ file: "src/m.ts", name: "Foo", symbol: "s_foo" }],
    row: { leaf: "Bar", kind: "references" }, want: "s_foo",
  },
  {
    name: "barrel alias chain (named)",
    files: { "src/barrel.ts": "export { helper } from './lib'\n", "src/lib.ts": "export function helper(){}\n", "src/c.ts": "import { helper as h } from './barrel'\nh()\n" },
    imports: [{ file: "src/c.ts", leaf: "h", module: "./barrel", declaredKind: "named", declaredName: "helper", alias: "h" }],
    reexports: [{ file: "src/barrel.ts", module: "./lib", declared: "helper", exportedAs: "helper" }],
    exports: [{ file: "src/barrel.ts", name: "helper", symbol: null }, { file: "src/lib.ts", name: "helper", symbol: "s_helper" }],
    row: { leaf: "h", kind: "calls", callee: "h" }, want: "s_helper",
  },
  {
    name: "barrel alias chain (type position)",
    files: { "src/barrel.ts": "export { Foo } from './lib'\n", "src/lib.ts": "export interface Foo { x: number }\n", "src/c.ts": "import { Foo as Bar } from './barrel'\nlet y: Bar\n" },
    imports: [{ file: "src/c.ts", leaf: "Bar", module: "./barrel", declaredKind: "named", declaredName: "Foo", alias: "Bar" }],
    reexports: [{ file: "src/barrel.ts", module: "./lib", declared: "Foo", exportedAs: "Foo" }],
    exports: [{ file: "src/barrel.ts", name: "Foo", symbol: null }, { file: "src/lib.ts", name: "Foo", symbol: "s_foo" }],
    row: { leaf: "Bar", kind: "references" }, want: "s_foo",
  },
  {
    name: "alias chain two hops",
    files: { "src/a.ts": "export { Foo } from './b'\n", "src/b.ts": "export { Foo } from './c'\n", "src/c.ts": "export interface Foo { x: number }\n", "src/cl.ts": "import { Foo as Bar } from './a'\nlet y: Bar\n" },
    imports: [{ file: "src/cl.ts", leaf: "Bar", module: "./a", declaredKind: "named", declaredName: "Foo", alias: "Bar" }],
    reexports: [{ file: "src/a.ts", module: "./b", declared: "Foo", exportedAs: "Foo" }, { file: "src/b.ts", module: "./c", declared: "Foo", exportedAs: "Foo" }],
    exports: [{ file: "src/a.ts", name: "Foo", symbol: null }, { file: "src/b.ts", name: "Foo", symbol: null }, { file: "src/c.ts", name: "Foo", symbol: "s_foo" }],
    row: { leaf: "Bar", kind: "references" }, want: "s_foo",
  },
]

for (const c of CASES) {
  const root = mkdtempSync(join(tmpdir(), "s3-"))
  for (const [rel, body] of Object.entries(c.files)) { const abs = join(root, rel); mkdirSync(join(abs, ".."), { recursive: true }); writeFileSync(abs, body) }
  const db = new Database(":memory:")
  db.exec(`CREATE TABLE brain_file (id TEXT PRIMARY KEY, project_id TEXT, path TEXT, relative_path TEXT, language TEXT);
CREATE TABLE brain_symbol (id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, owner_symbol_id TEXT, symbol_type TEXT, parameters TEXT, line_start INTEGER, is_declaration INTEGER);
CREATE TABLE brain_import (project_id TEXT, file_id TEXT, import_path TEXT, imported_name TEXT, imported_as TEXT, import_type TEXT);
CREATE TABLE brain_relationship (id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT, target_external TEXT, source_external TEXT, relationship_type TEXT, metadata TEXT, is_cross_file INTEGER);`)
  const pid = "p"
  let n = 0
  const fids: Record<string, string> = {}
  for (const rel of Object.keys(c.files)) { n++; const fid = `f${n}`; fids[rel] = fid; db.prepare("INSERT INTO brain_file VALUES (?,?,?,?,?)").run(fid, pid, join(root, rel), rel, "typescript") }
  const clientFile = Object.keys(c.files).find((f) => c.files[f]!.includes("import "))!
  db.prepare("INSERT INTO brain_symbol (id,project_id,file_id,name,owner_symbol_id,symbol_type,parameters) VALUES (?,?,?,?,?,?,?)").run("s_run", pid, fids[clientFile]!, "run", null, "function", null)
  const fooFile = Object.keys(c.files).find((f) => c.files[f]!.includes("interface Foo"))!
  const libFid = fids["src/lib.ts"] ?? fids[fooFile] ?? fids["src/c.ts"]!
  db.prepare("INSERT INTO brain_symbol (id,project_id,file_id,name,owner_symbol_id,symbol_type,parameters) VALUES (?,?,?,?,?,?,?)").run("s_helper", pid, libFid, "helper", null, "function", null)
  const fooFid = fids[fooFile]!
  db.prepare("INSERT INTO brain_symbol (id,project_id,file_id,name,owner_symbol_id,symbol_type,parameters) VALUES (?,?,?,?,?,?,?)").run("s_foo", pid, fooFid, "Foo", null, "interface", null)
  for (const im of c.imports) {
    db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?,?,?)").run(`${pid}:rel:file:${im.file}:${im.leaf}:imports:1`, pid, null, null, im.leaf, im.file, "imports", JSON.stringify({ module: im.module, declaredKind: im.declaredKind, declaredName: im.declaredName ?? im.leaf, ...(im.alias ? { alias: im.alias } : {}), importedBindings: [im.alias ?? im.declaredName ?? im.leaf] }), 0)
  }
  for (const rx of c.reexports) {
    db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?,?,?)").run(`${pid}:rel:file:${rx.file}:${rx.declared}:imports:2`, pid, null, null, rx.declared, rx.file, "imports", JSON.stringify({ module: rx.module, isReExport: true, declaredName: rx.declared, exportedAs: rx.exportedAs, importedBindings: [rx.declared] }), 0)
  }
  for (const ex of c.exports) {
    db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?,?,?)").run(`${pid}:rel:file:${ex.file}:${ex.name}:exports:3`, pid, null, ex.symbol, ex.name, ex.file, "exports", JSON.stringify({ isDefault: !!ex.isDefault }), 0)
  }
  const srcFile = fids[clientFile]!
  db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?,?,?)").run(`${pid}:rel:s_run:${c.row.leaf}:${c.row.kind}:1`, pid, "s_run", null, c.row.leaf, null, c.row.kind, JSON.stringify({ calleeExpression: c.row.callee ?? c.row.leaf }), 0)
  const { index, stats } = buildBindingIndex(db, pid)
  resolveImportBoundTargets(db, pid, { index, languages: ["typescript", "tsx"] })
  const rowId = `${pid}:rel:s_run:${c.row.leaf}:${c.row.kind}:1`
  let got = (db.prepare("SELECT target_symbol_id ts FROM brain_relationship WHERE id = ?").get(rowId) as any)?.ts ?? null
  let via = "binding"
  if (!got) {
    const a = applyTypeScriptAliasRebind(db, pid, root)
    got = (db.prepare("SELECT target_symbol_id ts FROM brain_relationship WHERE id = ?").get(rowId) as any)?.ts ?? null
    via = `alias(${JSON.stringify(a)})`
  }
  console.log(`${c.name.padEnd(36)} got=${JSON.stringify(got)} want=${c.want} ${got === c.want ? "OK" : "MISS"} (${via})`)
}
