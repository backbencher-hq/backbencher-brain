/**
 * r4-perf-probe.ts — 300-file sample: full deriveBridgeEdges vs bounded (touched) with the
 * safe read set, to report the I/O saved on the bounded path (JAVA-W4-X-10).
 * Builds an in-memory store over the sample files; every file has one symbol and one
 * Java route annotation in its text (so the Java file-text route scan and the banner head
 * read both have work to do). Touches 1 file per bounded pass.
 */
import { Database } from "bun:sqlite"
import { readdirSync, readFileSync, statSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { deriveBridgeEdges } from "../../../../src/ast/cross-language-bridges"

const SAMPLE = "/home/ishaq2321/mcp/backbencher-brain/.agents/worktrees/java-wave4-2026-12-29/.tmp-java-w4/perf300"
function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name)
    let st: any; try { st = statSync(abs) } catch { continue }
    if (st.isDirectory()) { walk(abs, out); continue }
    if (name.endsWith(".java")) out.push(abs)
  }
}
const files: string[] = []
walk(SAMPLE, files)

const work = mkdtempSync(join(tmpdir(), "bb-r4-perf-store-"))
const db = new Database(":memory:")
db.exec(`
  CREATE TABLE brain_file(id TEXT PRIMARY KEY, project_id TEXT, path TEXT, relative_path TEXT, language TEXT, is_test_file INTEGER DEFAULT 0);
  CREATE TABLE brain_symbol(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, symbol_type TEXT, source_text TEXT, line_start INTEGER, line_end INTEGER, qualified_name TEXT, owner_symbol_id TEXT, annotations TEXT, api_contract_path TEXT);
  CREATE TABLE brain_relationship(id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT, target_external TEXT, relationship_type TEXT, confidence REAL, line_number INTEGER, is_cross_file INTEGER, is_cross_language INTEGER, bridge_mechanism TEXT, metadata TEXT, time_created INTEGER, time_updated INTEGER);
  CREATE TABLE brain_import(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, import_path TEXT, is_external INTEGER DEFAULT 0, imported_name TEXT, imported_as TEXT);
  CREATE TABLE brain_project_meta(project_id TEXT, key TEXT, value TEXT);
  CREATE TEMP TABLE IF NOT EXISTS _xl_scope (file_id TEXT PRIMARY KEY);
`)
const P = "p"
let n = 0
for (const abs of files) {
  const rel = abs.slice(SAMPLE.length).replace(/^\//, "")
  const id = `f${++n}`
  db.prepare("INSERT INTO brain_file(id,project_id,path,relative_path,language) VALUES (?,?,?,?,?)").run(id, P, abs, rel, "java")
  db.prepare("INSERT INTO brain_symbol(id,project_id,file_id,name,symbol_type,source_text,line_start,line_end,qualified_name,owner_symbol_id) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .run(`s${n}`, P, id, `C${n}`, "class", readFileSync(abs, "utf8").slice(0, 2000), 1, 20, null, null)
}

// Full pass
let t0 = performance.now()
const full = deriveBridgeEdges(db as any, P, false)
const fullMs = performance.now() - t0

// Bounded pass touching 1 file (the safe read set includes its partners)
db.prepare("DELETE FROM _xl_scope").run()
db.prepare("INSERT INTO _xl_scope (file_id) VALUES (?)").run("f1")
t0 = performance.now()
const bounded = deriveBridgeEdges(db as any, P, true, { touchedFileIds: ["f1"] })
const boundedMs = performance.now() - t0

// Count file READS (the unit this change reduces): wrap readFileSync is not possible for the
// already-imported module, so read /proc/self/io syscr (read syscalls) around each pass.
const syscr = (): number => {
  try { return Number((readFileSync("/proc/self/io", "utf8").match(/syscr:\s*(\d+)/)?.[1] ?? "0")) } catch { return 0 }
}
const readFull = syscr()
// re-run a bounded pass for the count (the previous full pass already ran)
const fullAgain = deriveBridgeEdges(db as any, P, false)
const readAfterFull = syscr()
db.prepare("DELETE FROM _xl_scope").run()
db.prepare("INSERT INTO _xl_scope (file_id) VALUES (?)").run("f1")
// Merged API (main): the read set is touchedFileIds ∪ withdrawn partners; there is no readStats
// counter (that field existed only on the pre-merge lane branch).
const boundedAgain = deriveBridgeEdges(db as any, P, true, { touchedFileIds: ["f1"] })
const readAfterBounded = syscr()
console.log(`files=${files.length} full=${fullMs.toFixed(0)}ms (${(fullMs / files.length).toFixed(2)} ms/file) bounded(1 touched)=${boundedMs.toFixed(0)}ms`)
console.log(`syscr (read syscalls) full=${readAfterFull - readFull} bounded=${readAfterBounded - readAfterFull} (lower bounded = fewer file reads on the bounded path)`)
console.log(`rowsFull=${JSON.stringify(fullAgain.counts)} rowsBounded=${JSON.stringify(boundedAgain.counts)}`)
rmSync(work, { recursive: true, force: true })
