/**
 * r4-jvm-import-evidence-probe.ts — does the EVIDENCE pass (relationship plane) still mark a
 * Kotlin->Java dotted-import call as import-path, and does the NEW plane emit the fact?
 */
import { Database } from "bun:sqlite"
import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { applyCrossLanguageEvidence } = await import(join(ROOT, "src/ast/cross-language-evidence.ts"))
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const { extractBridgeFacts } = await import(join(ROOT, "src/ast/bridge-extract.ts"))
const db = new Database(":memory:")
db.exec(`CREATE TABLE brain_file(id TEXT PRIMARY KEY, project_id TEXT, path TEXT, relative_path TEXT, language TEXT, is_test_file INTEGER DEFAULT 0);
CREATE TABLE brain_symbol(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, symbol_type TEXT, source_text TEXT, line_start INTEGER, line_end INTEGER, qualified_name TEXT, owner_symbol_id TEXT);
CREATE TABLE brain_relationship(id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT, source_external TEXT, target_external TEXT, relationship_type TEXT, confidence REAL, line_number INTEGER, is_cross_file INTEGER DEFAULT 0, is_cross_language INTEGER DEFAULT 0, bridge_mechanism TEXT, metadata TEXT, time_created INTEGER DEFAULT 0, time_updated INTEGER DEFAULT 0);
CREATE TABLE brain_import(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, import_path TEXT, is_external INTEGER DEFAULT 0, imported_name TEXT, imported_as TEXT);
CREATE TABLE brain_project_meta(project_id TEXT, key TEXT, value TEXT);`)
const P = "p"
const f = (id: string, rel: string, lang: string) => db.prepare("INSERT INTO brain_file(id,project_id,path,relative_path,language) VALUES (?,?,?,?,?)").run(id, P, "/repo/" + rel, rel, lang)
const s = (id: string, file: string, name: string, kind: string) => db.prepare("INSERT INTO brain_symbol(id,project_id,file_id,name,symbol_type,line_start,line_end,qualified_name,owner_symbol_id) VALUES (?,?,?,?,?,?,?,?,?)").run(id, P, file, name, kind, 1, 10, null, null)
f("fj", "src/main/java/com/acme/Service.java", "java"); s("sj", "fj", "Service", "class"); s("sj_m", "fj", "run", "method")
f("fk", "src/main/kotlin/com/acme/Main.kt", "kotlin"); s("sk", "fk", "main", "function")
db.prepare("INSERT INTO brain_import(id,project_id,file_id,import_path,imported_name,imported_as) VALUES (?,?,?,?,?,?)").run("i1", P, "fk", "com.acme.Service", "Service", null)
db.prepare(`INSERT INTO brain_relationship(id,project_id,source_symbol_id,target_symbol_id,relationship_type,confidence,line_number,is_cross_file,is_cross_language,bridge_mechanism,metadata) VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run("r1", P, "sk", "sj_m", "calls", 0.9, 3, 1, 0, null, "{}")
const out = applyCrossLanguageEvidence(db as any, P)
const row = db.prepare("SELECT target_symbol_id AS t, is_cross_language AS xl, bridge_mechanism AS bm FROM brain_relationship WHERE id='r1'").get() as any
console.log("evidence outcome marked:", JSON.stringify(out.marked), "row:", JSON.stringify(row))
// New plane: what facts do the two files emit?
async function facts(rel: string, content: string) {
  const parsed: any = await ASTEngine.parseTree(rel, content)
  return extractBridgeFacts({ language: parsed.language, filePath: rel, content, tree: parsed.tree.rootNode })
}
const ktF = await facts("src/main/kotlin/com/acme/Main.kt", `package com.acme\nimport com.acme.Service\nfun main() { Service().run() }\n`)
const jvF = await facts("src/main/java/com/acme/Service.java", `package com.acme;\npublic class Service { public void run() {} }\n`)
console.log("new-plane kotlin facts:", JSON.stringify(ktF.map((x: any) => `${x.mechanism}/${x.role}`)))
console.log("new-plane java facts:", JSON.stringify(jvF.map((x: any) => `${x.mechanism}/${x.role}`)))
