/**
 * r5-x11-suppress-probe.ts — X-11 dual-plane agreement: after JVM import-path facts,
 *  (1) does the legacy evidence pass still certify the cross-family call row?
 *  (2) does deriveBridgeEdges/retireSynthetic suppress a legacy row for the same pair?
 *  (3) is there a duplicate (both a brain_bridge_link and a legacy derived row) for one pair?
 */
import { Database } from "bun:sqlite"
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { applyCrossLanguageEvidence } from "../../../../src/ast/cross-language-evidence"
import { deriveBridgeEdges } from "../../../../src/ast/cross-language-bridges"
import { pairBridgeFacts } from "../../../../src/ast/bridge-contract"
import { ASTEngine } from "../../../../src/ast/engine"
import { extractBridgeFacts } from "../../../../src/ast/bridge-extract"

const P = "p"
const work = mkdtempSync(join(tmpdir(), "bb-r5-x11-"))
const db = new Database(":memory:")
db.exec(`
  CREATE TABLE brain_file(id TEXT PRIMARY KEY, project_id TEXT, path TEXT, relative_path TEXT, language TEXT, is_test_file INTEGER DEFAULT 0);
  CREATE TABLE brain_symbol(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, symbol_type TEXT, source_text TEXT, line_start INTEGER, line_end INTEGER, qualified_name TEXT, owner_symbol_id TEXT, annotations TEXT, api_contract_path TEXT);
  CREATE TABLE brain_relationship(id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT, source_external TEXT, target_external TEXT, relationship_type TEXT, confidence REAL, line_number INTEGER, is_cross_file INTEGER DEFAULT 0, is_cross_language INTEGER DEFAULT 0, bridge_mechanism TEXT, metadata TEXT, time_created INTEGER DEFAULT 0, time_updated INTEGER DEFAULT 0);
  CREATE TABLE brain_import(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, import_path TEXT, is_external INTEGER DEFAULT 0, imported_name TEXT, imported_as TEXT);
  CREATE TABLE brain_project_meta(project_id TEXT, key TEXT, value TEXT);
  CREATE TABLE brain_bridge_fact(id TEXT PRIMARY KEY, project_id TEXT, mechanism TEXT, role TEXT, evidence_kind TEXT, certainty TEXT, contract_key TEXT, from_kind TEXT, from_name TEXT, from_file TEXT, from_line INTEGER, from_method TEXT, to_kind TEXT, to_name TEXT, to_file TEXT, to_line INTEGER, to_method TEXT, witness TEXT, line INTEGER, source_file TEXT, source_language TEXT, target_language TEXT);
  CREATE TABLE brain_bridge_link(id TEXT PRIMARY KEY, project_id TEXT, mechanism TEXT, contract_key TEXT, define_fact_id TEXT, request_fact_id TEXT, define_language TEXT, request_language TEXT, cardinality TEXT, time_created INTEGER, time_updated INTEGER);
  CREATE TEMP TABLE IF NOT EXISTS _xl_scope(file_id TEXT PRIMARY KEY);
`)
const file = (rel: string, lang: string, content: string) => {
  const abs = join(work, rel); mkdirSync(dirname(abs), { recursive: true }); writeFileSync(abs, content)
  const id = `f:${rel}`; db.prepare("INSERT INTO brain_file(id,project_id,path,relative_path,language) VALUES (?,?,?,?,?)").run(id, P, abs, rel, lang); return id
}
const sym = (fileId: string, name: string, kind: string) => {
  const id = `s:${fileId}:${name}`
  db.prepare("INSERT INTO brain_symbol(id,project_id,file_id,name,symbol_type,line_start,line_end,qualified_name,owner_symbol_id) VALUES (?,?,?,?,?,?,?,?,?)").run(id, P, fileId, name, kind, 1, 10, null, null)
  return id
}
const jf = file("src/main/java/com/acme/Service.java", "java", `package com.acme;\npublic class Service { public void run() {} }\n`)
sym(jf, "Service", "class"); const runSym = sym(jf, "run", "method")
const kf = file("src/main/kotlin/com/acme/Main.kt", "kotlin", `package com.acme\nimport com.acme.Service\nfun main() { Service().run() }\n`)
const mainSym = sym(kf, "main", "function")
db.prepare("INSERT INTO brain_import(id,project_id,file_id,import_path,imported_name,imported_as) VALUES (?,?,?,?,?,?)").run("i1", P, kf, "com.acme.Service", "Service", null)
db.prepare(`INSERT INTO brain_relationship(id,project_id,source_symbol_id,target_symbol_id,relationship_type,confidence,line_number,is_cross_file,is_cross_language,bridge_mechanism,metadata) VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run("r1", P, mainSym, runSym, "calls", 0.9, 3, 1, 0, null, "{}")

// 1. legacy evidence pass
const ev = applyCrossLanguageEvidence(db as any, P)
const row = db.prepare("SELECT is_cross_language AS xl, bridge_mechanism AS bm FROM brain_relationship WHERE id='r1'").get() as any
console.log("1. evidence pass marked:", JSON.stringify(ev.marked), "row:", JSON.stringify(row))

// 2. new-plane facts from the two real files
async function facts(rel: string, lang: string, content: string) {
  const parsed: any = await ASTEngine.parseTree(rel, content)
  return extractBridgeFacts({ language: lang, filePath: rel, content, tree: parsed.tree.rootNode })
}
const ktF = await facts("src/main/kotlin/com/acme/Main.kt", "kotlin", `package com.acme\nimport com.acme.Service\nfun main() { Service().run() }\n`)
const jvF = await facts("src/main/java/com/acme/Service.java", "java", `package com.acme;\npublic class Service { public void run() {} }\n`)
const factRows = [...ktF, ...jvF].filter((f: any) => f.mechanism === "import-path")
for (const f of factRows) {
  db.prepare(`INSERT INTO brain_bridge_fact(id,project_id,mechanism,role,evidence_kind,certainty,contract_key,from_kind,from_name,from_file,from_line,to_kind,to_name,to_file,to_line,witness,line,source_file,source_language,target_language) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(`fact:${f.to?.name}`, P, f.mechanism, f.role, f.evidenceKind, f.certainty, f.contractKey ?? null, f.from?.kind, f.from?.name, f.from?.file, f.from?.line ?? null, f.to?.kind, f.to?.name, f.to?.file, f.to?.line ?? null, f.witness ?? null, f.line ?? null, f.from?.file ?? null, f.sourceLanguage ?? null, f.targetLanguage ?? null)
}
const pairings = pairBridgeFacts(factRows.map((f: any, i: number) => ({ id: `fact:${f.to?.name}`, fact: f, language: f.sourceLanguage ?? null })), { knownFiles: new Set(["src/main/java/com/acme/Service.java", "src/main/kotlin/com/acme/Main.kt"]) })
console.log("2. new-plane import facts:", factRows.map((f: any) => `${f.from?.name} -> ${f.to?.name}`), "links:", pairings.map((p: any) => `${p.mechanism} ${p.defineLanguage}->${p.requestLanguage}`))
for (const p of pairings) db.prepare(`INSERT INTO brain_bridge_link(id,project_id,mechanism,contract_key,define_fact_id,request_fact_id,define_language,request_language,cardinality,time_created,time_updated) VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(`l:${p.defineFactId}`, P, p.mechanism, p.contractKey, p.defineFactId, p.requestFactId, p.defineLanguage, p.requestLanguage, p.cardinality, 0, 0)

// 3. legacy deriveBridgeEdges retireSynthetic ON/OFF
const off = deriveBridgeEdges(db as any, P, false, { retireSynthetic: false })
const rowsOff = (db.prepare("SELECT COUNT(*) AS n FROM brain_relationship WHERE is_cross_language=1").get() as any).n
const on = deriveBridgeEdges(db as any, P, false, { retireSynthetic: true })
const rowsOn = (db.prepare("SELECT COUNT(*) AS n FROM brain_relationship WHERE is_cross_language=1").get() as any).n
console.log("3. deriveBridgeEdges legacy rows off:", rowsOff, "on:", rowsOn, "counts:", JSON.stringify(on.counts), "retired:", JSON.stringify(on.retiredDuplicates))
console.log("4. rows:", JSON.stringify(db.prepare("SELECT bridge_mechanism AS m, is_cross_language AS xl FROM brain_relationship").all()))
rmSync(work, { recursive: true, force: true })
