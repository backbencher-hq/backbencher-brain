/**
 * r2-jvm-interop-probe.ts — is a cross-family JVM interop call (Kotlin -> Java in the
 * same package, no import needed in JVM) ever certified? P02 refuses any cross-language
 * row whose bridge_mechanism IS NULL, so an unimported Kotlin call into Java is lost.
 * Also: a Kotlin file importing a Java class whose file exists uniquely (positive control).
 */
import { Database } from "bun:sqlite"
import { applyCrossLanguageEvidence } from "../../../../src/ast/cross-language-evidence"
import { applyP02BindingGates } from "../../../../src/ast/parallel-indexer"

const P = "p"
function mkdb() {
  const db = new Database(":memory:")
  db.exec(`
    CREATE TABLE brain_file(id TEXT PRIMARY KEY, project_id TEXT, path TEXT, relative_path TEXT, language TEXT, is_test_file INTEGER DEFAULT 0);
    CREATE TABLE brain_symbol(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, symbol_type TEXT, source_text TEXT, line_start INTEGER, line_end INTEGER, qualified_name TEXT, owner_symbol_id TEXT, api_contract_path TEXT);
    CREATE TABLE brain_relationship(id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT,
      source_external TEXT, target_external TEXT, relationship_type TEXT, confidence REAL, line_number INTEGER,
      is_cross_file INTEGER DEFAULT 0, is_cross_language INTEGER DEFAULT 0, bridge_mechanism TEXT,
      metadata TEXT, time_created INTEGER DEFAULT 0, time_updated INTEGER DEFAULT 0);
    CREATE TABLE brain_import(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, import_path TEXT, is_external INTEGER DEFAULT 0, imported_name TEXT, imported_as TEXT);
    CREATE TABLE brain_project_meta(project_id TEXT, key TEXT, value TEXT);
  `)
  return db
}
const f = (db: any, id: string, rel: string, lang: string) => db.prepare("INSERT INTO brain_file(id,project_id,path,relative_path,language) VALUES (?,?,?,?,?)").run(id, P, `/repo/${rel}`, rel, lang)
const s = (db: any, id: string, file: string, name: string, kind: string) => db.prepare("INSERT INTO brain_symbol(id,project_id,file_id,name,symbol_type,line_start,line_end,qualified_name,owner_symbol_id) VALUES (?,?,?,?,?,?,?,?,?)").run(id, P, file, name, kind, 1, 10, null, null)

// Case A: same-package Kotlin -> Java, no import row.
{
  const db = mkdb()
  f(db, "fj", "src/main/java/com/acme/Inventory.java", "java"); s(db, "sj", "fj", "Inventory", "class"); s(db, "sj_m", "fj", "getStock", "method")
  f(db, "fk", "src/main/kotlin/com/acme/Warehouse.kt", "kotlin"); s(db, "sk", "fk", "currentStock", "function")
  db.prepare(`INSERT INTO brain_relationship(id,project_id,source_symbol_id,target_symbol_id,relationship_type,confidence,line_number,is_cross_file,is_cross_language,bridge_mechanism,metadata) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run("r1", P, "sk", "sj_m", "calls", 0.9, 3, 1, 0, null, "{}")
  const out = applyCrossLanguageEvidence(db as any, P)
  const g = applyP02BindingGates(db as any, P)
  const row = db.prepare(`SELECT target_symbol_id AS t, is_cross_language AS xl, bridge_mechanism AS bm, json_extract(metadata,'$.bindingPolicy') AS bp FROM brain_relationship WHERE id='r1'`).get() as any
  console.log("A. no-import same-package Kotlin->Java:", JSON.stringify(row), "p02:", JSON.stringify(g))
}
// Case B: Kotlin imports the Java class by dotted FQN.
{
  const db = mkdb()
  f(db, "fj", "src/main/java/com/acme/Inventory.java", "java"); s(db, "sj", "fj", "Inventory", "class"); s(db, "sj_m", "fj", "getStock", "method")
  f(db, "fk", "src/main/kotlin/com/acme/Warehouse.kt", "kotlin"); s(db, "sk", "fk", "currentStock", "function")
  db.prepare("INSERT INTO brain_import(id,project_id,file_id,import_path,imported_name,imported_as) VALUES (?,?,?,?,?,?)").run("i1", P, "fk", "com.acme.Inventory", "Inventory", null)
  db.prepare(`INSERT INTO brain_relationship(id,project_id,source_symbol_id,target_symbol_id,relationship_type,confidence,line_number,is_cross_file,is_cross_language,bridge_mechanism,metadata) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run("r1", P, "sk", "sj_m", "calls", 0.9, 3, 1, 0, null, "{}")
  applyCrossLanguageEvidence(db as any, P)
  const g = applyP02BindingGates(db as any, P)
  const row = db.prepare(`SELECT target_symbol_id AS t, is_cross_language AS xl, bridge_mechanism AS bm FROM brain_relationship WHERE id='r1'`).get() as any
  console.log("B. dotted-import Kotlin->Java:", JSON.stringify(row), "p02:", JSON.stringify(g))
}
// Case C: Kotlin wildcard import `com.acme.*`.
{
  const db = mkdb()
  f(db, "fj", "src/main/java/com/acme/Inventory.java", "java"); s(db, "sj", "fj", "Inventory", "class"); s(db, "sj_m", "fj", "getStock", "method")
  f(db, "fk", "src/main/kotlin/com/acme/Warehouse.kt", "kotlin"); s(db, "sk", "fk", "currentStock", "function")
  db.prepare("INSERT INTO brain_import(id,project_id,file_id,import_path,imported_name,imported_as) VALUES (?,?,?,?,?,?)").run("i1", P, "fk", "com.acme.*", "*", null)
  db.prepare(`INSERT INTO brain_relationship(id,project_id,source_symbol_id,target_symbol_id,relationship_type,confidence,line_number,is_cross_file,is_cross_language,bridge_mechanism,metadata) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run("r1", P, "sk", "sj_m", "calls", 0.9, 3, 1, 0, null, "{}")
  applyCrossLanguageEvidence(db as any, P)
  const g = applyP02BindingGates(db as any, P)
  const row = db.prepare(`SELECT target_symbol_id AS t, is_cross_language AS xl, bridge_mechanism AS bm FROM brain_relationship WHERE id='r1'`).get() as any
  console.log("C. wildcard-import Kotlin->Java:", JSON.stringify(row), "p02:", JSON.stringify(g))
}
// Case D: cross-family JAX-RS (java) route; does the derived route resolve the handler,
// and does the analyzer's own API route for a path without a leading slash compose?
{
  const { deriveJaxRsRoutesInText, deriveSpringRoutesInText, normalizeRoutePath } = await import("../../../../src/ast/cross-language-bridges")
  const jax = `@Path("/root")\npublic class R {\n  @GET\n  @Path("users/{id}")\n  public String getUser(@PathParam("id") String id) { return id; }\n}\n`
  console.log("D. jax routes:", JSON.stringify(deriveJaxRsRoutesInText(jax)))
  console.log("   jax normalized:", JSON.stringify(deriveJaxRsRoutesInText(jax).map((r) => normalizeRoutePath(r.path, "java"))))
  console.log("   spring relative path:", JSON.stringify(deriveSpringRoutesInText(`@RestController\n@RequestMapping("/api")\nclass C {\n  @GetMapping("health")\n  public String health() { return "ok"; }\n}\n`)))
}
