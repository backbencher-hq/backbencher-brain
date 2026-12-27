/**
 * xl-evidence-probe.ts — does a JVM interop row (Java -> Kotlin calls via a Kotlin import of
 * the Java class) receive a bridge_mechanism, or is it cleared as evidence-less?
 *
 * The P02 gate (parallel-indexer.ts:5940) refuses EVERY cross-language row whose
 * `bridge_mechanism IS NULL`. So if the evidence pass does not mark a Java<->Kotlin
 * binding, a real interop edge is withdrawn.
 */
import { Database } from "bun:sqlite"
import { applyCrossLanguageEvidence } from "../../../../src/ast/cross-language-evidence"

const P = "p"
const db = new Database(":memory:")
db.exec(`
  CREATE TABLE brain_file(id TEXT PRIMARY KEY, project_id TEXT, path TEXT, relative_path TEXT, language TEXT, is_test_file INTEGER DEFAULT 0);
  CREATE TABLE brain_symbol(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, symbol_type TEXT, source_text TEXT, line_start INTEGER, line_end INTEGER, qualified_name TEXT, owner_symbol_id TEXT,
      api_contract_path TEXT, annotations TEXT);
  CREATE TABLE brain_relationship(id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT,
    source_external TEXT, target_external TEXT, relationship_type TEXT, confidence REAL, line_number INTEGER,
    is_cross_file INTEGER DEFAULT 0, is_cross_language INTEGER DEFAULT 0, bridge_mechanism TEXT,
    metadata TEXT, time_created INTEGER DEFAULT 0, time_updated INTEGER DEFAULT 0);
  CREATE TABLE brain_import(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, import_path TEXT, is_external INTEGER DEFAULT 0, imported_name TEXT, imported_as TEXT);
  CREATE TABLE brain_project_meta(project_id TEXT, key TEXT, value TEXT);
`)
const f = (id: string, rel: string, lang: string) =>
  db.prepare("INSERT INTO brain_file(id,project_id,path,relative_path,language) VALUES (?,?,?,?,?)").run(id, P, `/repo/${rel}`, rel, lang)
const s = (id: string, file: string, name: string, kind: string) =>
  db.prepare("INSERT INTO brain_symbol(id,project_id,file_id,name,symbol_type,line_start,line_end,qualified_name,owner_symbol_id) VALUES (?,?,?,?,?,?,?,?,?)")
    .run(id, P, file, name, kind, 1, 10, null, null)

// Java: com/acme/Service.java declares a method `run`
f("fj", "src/main/java/com/acme/Service.java", "java")
s("sj_cls", "fj", "Service", "class")
s("sj_run", "fj", "run", "method")

// Kotlin: com/acme/Main.kt imports com.acme.Service and calls run()
f("fk", "src/main/kotlin/com/acme/Main.kt", "kotlin")
s("sk_fn", "fk", "main", "function")

// Kotlin's import row (what the Kotlin analyzer stores)
db.prepare("INSERT INTO brain_import(id,project_id,file_id,import_path,imported_name,imported_as) VALUES (?,?,?,?,?,?)")
  .run("i1", P, "fk", "com.acme.Service", "Service", null)

// A bound cross-language call: Kotlin main -> Java Service.run (the JVM interop the resolver makes)
db.prepare(`INSERT INTO brain_relationship(id,project_id,source_symbol_id,target_symbol_id,relationship_type,confidence,line_number,is_cross_file,is_cross_language,bridge_mechanism,metadata)
  VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run("r1", P, "sk_fn", "sj_run", "calls", 0.9, 3, 1, 0, null, JSON.stringify({ javaCallExpression: "Service.run" }))

const out = applyCrossLanguageEvidence(db as any, P)
console.log("outcome:", JSON.stringify({ marked: out.marked, cleared: out.cleared, totalFlagged: out.totalFlagged, unavailable: out.unavailable, derived: out.derived, reasons: out.unavailableReasons }, null, 1))
const row = db.prepare("SELECT is_cross_language AS xl, bridge_mechanism AS bm FROM brain_relationship WHERE id = 'r1'").get() as any
console.log("row after evidence pass:", JSON.stringify(row))
console.log("NOTE: P02 gate (parallel-indexer.ts:5940) refuses cross-language rows with bridge_mechanism IS NULL; this row has none.")
