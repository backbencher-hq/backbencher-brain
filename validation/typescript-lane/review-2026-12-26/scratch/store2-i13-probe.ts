import Database from "better-sqlite3"
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { applyI13ScopingRefusal } from "../../../../src/ast/typescript-i13-scoping-refusal"

function setup(files: Record<string,string>, imports: Array<{file:string;path:string;as?:string;name?:string}>, row: {kind:string; leaf:string; callee?:string; targetFile:string}) {
  const root = mkdtempSync(join(tmpdir(), "i13-p-"))
  for (const [rel, body] of Object.entries(files)) { const abs = join(root, rel); mkdirSync(join(abs,".."),{recursive:true}); writeFileSync(abs, body) }
  const db = new Database(":memory:")
  db.exec(`CREATE TABLE brain_file (id TEXT PRIMARY KEY, project_id TEXT, path TEXT, relative_path TEXT, language TEXT);
CREATE TABLE brain_symbol (id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, owner_symbol_id TEXT);
CREATE TABLE brain_relationship (id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT, relationship_type TEXT, line_number INTEGER, target_external TEXT, is_cross_file INTEGER, metadata TEXT);
CREATE TABLE brain_import (project_id TEXT, file_id TEXT, import_path TEXT, imported_as TEXT, imported_name TEXT);
CREATE TABLE brain_project_meta (project_id TEXT, key TEXT, value TEXT);`)
  const pid = "p"
  db.prepare("INSERT INTO brain_project_meta VALUES (?,?,?)").run(pid, 'path_aliases', JSON.stringify([{pattern:'@/*', targets:['src/*']}]))
  for (const [rel] of Object.entries(files)) {
    const fid = "f:" + rel
    db.prepare("INSERT INTO brain_file VALUES (?,?,?,?,?)").run(fid, pid, join(root, rel), rel, "typescript")
    db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?)").run("s:" + rel, pid, fid, rel.split("/").pop()!.replace(/\.ts$/,""), null)
  }
  for (const im of imports) db.prepare("INSERT INTO brain_import VALUES (?,?,?,?,?)").run(pid, "f:"+im.file, im.path, im.as ?? null, im.name ?? null)
  db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?)").run("s:run", pid, "f:"+Object.keys(files)[0]!, "run", null)
  db.prepare("INSERT INTO brain_symbol VALUES (?,?,?,?,?)").run("s:tgt", pid, "f:"+row.targetFile, "target", null)
  db.prepare("INSERT INTO brain_relationship VALUES (?,?,?,?,?,?,?,?,?)").run("r1", pid, "s:run", "s:tgt", row.kind, 2, row.leaf, 1, JSON.stringify({bindingBasis:"i13-ranked", ...(row.callee ? {calleeExpression: row.callee} : {})}))
  return { db, root, pid }
}

// case 1: alias import @/lib/f, name helper
let s = setup({ "src/c.ts": "", "src/lib/f.ts": "" }, [{ file: "src/c.ts", path: "@/lib/f", as: "helper", name: "helper" }], { kind: "calls", leaf: "helper", callee: "helper", targetFile: "src/lib/f.ts" })
console.log("alias:", JSON.stringify(applyI13ScopingRefusal(s.db, s.pid)))
// case 2: import * as ns from './lib'; ns.f() -> target f in lib
s = setup({ "src/c.ts": "", "src/lib/f.ts": "" }, [{ file: "src/c.ts", path: "./lib", as: "ns", name: "lib" }], { kind: "calls", leaf: "ns.f", callee: "ns.f", targetFile: "src/lib/f.ts" })
console.log("ns:", JSON.stringify(applyI13ScopingRefusal(s.db, s.pid)))
// case 3: barrel re-export: c imports ./barrel; barrel exports from ./lib
s = setup({ "src/c.ts": "", "src/barrel.ts": "", "src/lib/f.ts": "" }, [{ file: "src/c.ts", path: "./barrel", as: "f", name: "f" }, { file: "src/barrel.ts", path: "./lib/f", as: "f", name: "f" }], { kind: "calls", leaf: "f", callee: "f", targetFile: "src/lib/f.ts" })
console.log("barrel:", JSON.stringify(applyI13ScopingRefusal(s.db, s.pid)))
// case 4 (negative): import a DIFFERENT module; target lives elsewhere -> must still withdraw
s = setup({ "src/c.ts": "", "src/other.ts": "", "src/lib/f.ts": "" }, [{ file: "src/c.ts", path: "./other", as: "x", name: "x" }], { kind: "calls", leaf: "helper", callee: "helper", targetFile: "src/lib/f.ts" })
console.log("negative:", JSON.stringify(applyI13ScopingRefusal(s.db, s.pid).withdrawn))
