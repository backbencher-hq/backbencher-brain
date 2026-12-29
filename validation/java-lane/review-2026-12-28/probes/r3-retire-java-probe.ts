/**
 * r3-retire-java-probe.ts — JAVA-W3-X-002.
 * With `retireSynthetic` default ON, a legacy Java bridge row is suppressed only when the
 * new two-plane model (brain_bridge_fact / brain_bridge_link) links the same mechanism +
 * file pair. Probe every Java legacy shape and report, per shape:
 *   - legacy rows the old derivation produces (retireSynthetic:false)
 *   - rows surviving with default ON
 *   - whether the new plane has a fact/link for the pair (so suppression is safe)
 */
import { Database } from "bun:sqlite"
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { deriveBridgeEdges } from "../../../../src/ast/cross-language-bridges"
import { extractBridgeFacts } from "../../../../src/ast/bridge-extract"
import { pairBridgeFacts } from "../../../../src/ast/bridge-contract"
import { ASTEngine } from "../../../../src/ast/engine"

const P = "p"
const work = mkdtempSync(join(tmpdir(), "bb-r3-retire-"))

function mkdb() {
  const db = new Database(":memory:")
  db.exec(`
    CREATE TABLE brain_file(id TEXT PRIMARY KEY, project_id TEXT, path TEXT, relative_path TEXT, language TEXT, is_test_file INTEGER DEFAULT 0);
    CREATE TABLE brain_symbol(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, symbol_type TEXT,
      source_text TEXT, line_start INTEGER, line_end INTEGER, qualified_name TEXT, owner_symbol_id TEXT,
      annotations TEXT, api_contract_path TEXT);
    CREATE TABLE brain_relationship(id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT,
      target_symbol_id TEXT, target_external TEXT, relationship_type TEXT, confidence REAL,
      line_number INTEGER, is_cross_file INTEGER, is_cross_language INTEGER, bridge_mechanism TEXT,
      metadata TEXT, time_created INTEGER, time_updated INTEGER);
    CREATE TABLE brain_import(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, import_path TEXT, is_external INTEGER DEFAULT 0, imported_name TEXT, imported_as TEXT);
    CREATE TABLE brain_project_meta(project_id TEXT, key TEXT, value TEXT);
    CREATE TABLE brain_bridge_fact(id TEXT PRIMARY KEY, project_id TEXT, mechanism TEXT, role TEXT, evidence_kind TEXT,
      certainty TEXT, contract_key TEXT, from_kind TEXT, from_name TEXT, from_file TEXT, from_line INTEGER, from_method TEXT,
      to_kind TEXT, to_name TEXT, to_file TEXT, to_line INTEGER, to_method TEXT, witness TEXT, line INTEGER,
      source_file TEXT, source_language TEXT, target_language TEXT);
    CREATE TABLE brain_bridge_link(id TEXT PRIMARY KEY, project_id TEXT, mechanism TEXT, contract_key TEXT,
      define_fact_id TEXT, request_fact_id TEXT, define_language TEXT, request_language TEXT, cardinality TEXT,
      time_created INTEGER, time_updated INTEGER);
  `)
  return db
}

let fseq = 0, sseq = 0
function Fixture(db: any) {
  const file = (rel: string, language: string, content: string) => {
    const abs = join(work, rel)
    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, content)
    const id = `f${++fseq}`
    db.prepare("INSERT INTO brain_file(id,project_id,path,relative_path,language) VALUES (?,?,?,?,?)").run(id, P, abs, rel, language)
    return id
  }
  const sym = (fileId: string, name: string, kind: string, body: string, lineStart = 1, lineEnd = 20, qualifiedName: string | null = null) => {
    const id = `s${++sseq}`
    db.prepare("INSERT INTO brain_symbol(id,project_id,file_id,name,symbol_type,source_text,line_start,line_end,qualified_name,owner_symbol_id) VALUES (?,?,?,?,?,?,?,?,?,?)")
      .run(id, P, fileId, name, kind, body, lineStart, lineEnd, qualifiedName, null)
    return id
  }
  return { file, sym }
}

async function collectFacts(db: any, rel: string, language: string, content: string) {
  const parsed: any = await ASTEngine.parseTree(rel, content)
  const facts = extractBridgeFacts({ language: parsed.language ?? language, filePath: rel, content, tree: parsed.tree.rootNode })
  return facts
}

async function run(label: string, files: Array<{ rel: string; lang: string; content: string; symbols: Array<{ name: string; kind: string; body: string; line: number; qn?: string }> }>) {
  const db = mkdb()
  const { file, sym } = Fixture(db)
  const factRows: any[] = []
  for (const f of files) {
    const fid = file(f.rel, f.lang, f.content)
    for (const s of f.symbols) sym(fid, s.name, s.kind, s.body, s.line, s.line + 2, s.qn ?? null)
    const facts = await collectFacts(db, f.rel, f.lang, f.content)
    for (const fact of facts) {
      factRows.push({ id: `fact:${f.rel}:${factRows.length}`, fact: { ...fact, sourceLanguage: fact.sourceLanguage ?? f.lang }, language: f.lang })
    }
  }
  // store facts + pair
  for (const row of factRows) {
    db.prepare(`INSERT INTO brain_bridge_fact(id,project_id,mechanism,role,evidence_kind,certainty,contract_key,from_kind,from_name,from_file,from_line,from_method,to_kind,to_name,to_file,to_line,to_method,witness,line,source_file,source_language,target_language)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
      row.id, P, row.fact.mechanism, row.fact.role, row.fact.evidenceKind, row.fact.certainty, row.fact.contractKey ?? null,
      row.fact.from?.kind ?? null, row.fact.from?.name ?? null, row.fact.from?.file ?? null, row.fact.from?.line ?? null, row.fact.from?.method ?? null,
      row.fact.to?.kind ?? null, row.fact.to?.name ?? null, row.fact.to?.file ?? null, row.fact.to?.line ?? null, row.fact.to?.method ?? null,
      row.fact.witness ?? null, row.fact.line ?? null, row.fact.from?.file ?? null, row.fact.sourceLanguage ?? row.lang, row.fact.targetLanguage ?? null,
    )
  }
  const pairings = pairBridgeFacts(factRows)
  for (const p of pairings) {
    db.prepare(`INSERT INTO brain_bridge_link(id,project_id,mechanism,contract_key,define_fact_id,request_fact_id,define_language,request_language,cardinality,time_created,time_updated) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .run(`l:${p.defineFactId}:${p.requestFactId}`, P, p.mechanism, p.contractKey, p.defineFactId, p.requestFactId, p.defineLanguage, p.requestLanguage, p.cardinality, 0, 0)
  }
  const legacyOff = deriveBridgeEdges(db as any, P, false, { retireSynthetic: false })
  const legacyOn = deriveBridgeEdges(db as any, P, false, { retireSynthetic: true })
  console.log(`\n== ${label}`)
  console.log("   new-plane facts:", JSON.stringify(factRows.map((r) => `${r.fact.mechanism}/${r.fact.role}/${r.fact.contractKey}`)))
  console.log("   new-plane links:", JSON.stringify(pairings.map((p) => `${p.mechanism}:${p.contractKey}:${p.defineLanguage}->${p.requestLanguage}`)))
  console.log("   legacy retired OFF:", JSON.stringify(legacyOff.counts), "unavail:", legacyOff.unavailable ?? "-", "reasons:", JSON.stringify(legacyOff.unavailableReasons), "examined:", JSON.stringify(legacyOff.examined ?? {}))
  console.log("   facts stored:", JSON.stringify((db.prepare(`SELECT mechanism AS m, role, contract_key AS k, source_file AS sf, source_language AS sl FROM brain_bridge_fact`).all() as any[])))
  console.log("   legacy retired ON :", JSON.stringify(legacyOn.counts), "retired:", JSON.stringify(legacyOn.retiredDuplicates))
  const rows = db.prepare(`SELECT bridge_mechanism AS m, COUNT(*) AS n FROM brain_relationship WHERE is_cross_language = 1 GROUP BY bridge_mechanism`).all()
  const dup = pairings.length > 0 && Number(((db.prepare(`SELECT COUNT(*) AS n FROM brain_relationship WHERE is_cross_language = 1`).get() as any).n)) > 0
  console.log("   legacy row survives ALONGSIDE a new-plane link (duplicate):", dup)
  console.log("   surviving rows:", JSON.stringify(rows))
  return { pairings, legacyOff, legacyOn }
}

// 1. Spring composed route + TS fetch (new plane should cover)
await run("spring route + TS fetch", [
  { rel: "src/main/java/com/acme/UserController.java", lang: "java", content: `package com.acme;
@RestController
@RequestMapping("/api")
public class UserController {
  @GetMapping("/users/{id}")
  public String getUser(String id) { return id; }
}
`, symbols: [{ name: "UserController", kind: "class", body: "@RestController @RequestMapping(\"/api\") class UserController { @GetMapping(\"/users/{id}\") String getUser() {} }", line: 3 }, { name: "getUser", kind: "method", body: `@GetMapping("/users/{id}")\n  public String getUser(String id) { return id; }`, line: 5 }] },
  { rel: "web/src/api.ts", lang: "typescript", content: `export async function loadUser() { return fetch('/api/users/5') }\n`, symbols: [{ name: "loadUser", kind: "function", body: `export async function loadUser() { return fetch('/api/users/5') }`, line: 1 }] },
])

// 2. Java native + JNI export (new plane should cover)
await run("JNI native + export", [
  { rel: "src/main/java/com/acme/NativeMath.java", lang: "java", content: `package com.acme;
public class NativeMath {
  public static native int addNumbers(int a, int b);
}
`, symbols: [{ name: "NativeMath", kind: "class", body: `public class NativeMath { public static native int addNumbers(int a, int b); }`, line: 2, qn: "com.acme.NativeMath" }, { name: "addNumbers", kind: "method", body: `public static native int addNumbers(int a, int b);`, line: 3, qn: "com.acme.NativeMath.addNumbers" }] },
  { rel: "native/orders.c", lang: "c", content: `#include <jni.h>
JNIEXPORT jint JNICALL Java_com_acme_NativeMath_addNumbers(JNIEnv *env, jclass c, jint a, jint b) { return a + b; }
`, symbols: [{ name: "Java_com_acme_NativeMath_addNumbers", kind: "function", body: `JNIEXPORT jint JNICALL Java_com_acme_NativeMath_addNumbers(JNIEnv *e, jclass c, jint a, jint b) { return a + b; }`, line: 2 }] },
])

// 3. JVM dotted import (new plane has import factors? and legacy evidence pass is separate)
await run("JVM dotted import Kotlin -> Java", [
  { rel: "src/main/java/com/acme/Service.java", lang: "java", content: `package com.acme;\npublic class Service { public int run() { return 1; } }\n`, symbols: [{ name: "Service", kind: "class", body: `public class Service { public int run() { return 1; } }`, line: 2 }, { name: "run", kind: "method", body: `public int run() { return 1; }`, line: 2 }] },
  { rel: "src/main/kotlin/com/acme/Main.kt", lang: "kotlin", content: `import com.acme.Service\nfun main() { Service().run() }\n`, symbols: [{ name: "main", kind: "function", body: `fun main() { Service().run() }`, line: 2 }] },
])

// 4. Java HTTP client -> Kotlin controller
await run("Java RestTemplate client -> Kotlin controller", [
  { rel: "src/main/kotlin/com/acme/UserController.kt", lang: "kotlin", content: `@RestController
@RequestMapping("/api")
class UserController {
  @GetMapping("/users/{id}")
  fun getUser(@PathVariable id: String): String = id
}
`, symbols: [{ name: "UserController", kind: "class", body: `@RestController @RequestMapping("/api") class UserController { @GetMapping("/users/{id}") fun getUser() {} }`, line: 1 }, { name: "getUser", kind: "method", body: `@GetMapping("/users/{id}") fun getUser(@PathVariable id: String): String = id`, line: 4 }] },
  { rel: "src/main/java/com/acme/Client.java", lang: "java", content: `package com.acme;
public class Client {
  void load() { new RestTemplate().getForObject("/api/users/5", String.class); }
}
`, symbols: [{ name: "Client", kind: "class", body: `public class Client { void load() { new RestTemplate().getForObject("/api/users/5", String.class); } }`, line: 2 }, { name: "load", kind: "method", body: `void load() { new RestTemplate().getForObject("/api/users/5", String.class); }`, line: 3 }] },
])

// 5. Java Kafka consumer + Kotlin producer
await run("Kafka Java consumer + Kotlin producer", [
  { rel: "src/main/java/com/acme/OrderConsumer.java", lang: "java", content: `package com.acme;
public class OrderConsumer {
  @KafkaListener(topics = "orders")
  public void onOrder(String msg) {}
}
`, symbols: [{ name: "OrderConsumer", kind: "class", body: `public class OrderConsumer { @KafkaListener(topics = "orders") public void onOrder(String msg) {} }`, line: 2 }, { name: "onOrder", kind: "method", body: `@KafkaListener(topics = "orders")\n  public void onOrder(String msg) {}`, line: 3 }] },
  { rel: "src/main/kotlin/com/acme/OrderProducer.kt", lang: "kotlin", content: `fun send() { kafkaTemplate.send("orders", payload) }\n`, symbols: [{ name: "send", kind: "function", body: `fun send() { kafkaTemplate.send("orders", payload) }`, line: 1 }] },
])

rmSync(work, { recursive: true, force: true })
