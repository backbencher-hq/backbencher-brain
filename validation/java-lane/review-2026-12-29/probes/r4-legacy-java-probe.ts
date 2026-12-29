/**
 * r4-legacy-java-probe.ts — what the LEGACY relationship plane derives for Java shapes.
 * A TS/Kotlin client calls each route shape; the legacy composer should pick up the Java
 * side (Spring composed, JAX-RS, FeignClient with path=, relative path, RequestMapping method).
 */
import { Database } from "bun:sqlite"
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { deriveBridgeEdges } from "../../../../src/ast/cross-language-bridges"

const P = "p"
const work = mkdtempSync(join(tmpdir(), "bb-r4-legacy-"))
function mkdb() {
  const db = new Database(":memory:")
  db.exec(`
    CREATE TABLE brain_file(id TEXT PRIMARY KEY, project_id TEXT, path TEXT, relative_path TEXT, language TEXT, is_test_file INTEGER DEFAULT 0);
    CREATE TABLE brain_symbol(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, symbol_type TEXT,
      source_text TEXT, line_start INTEGER, line_end INTEGER, qualified_name TEXT, owner_symbol_id TEXT, annotations TEXT, api_contract_path TEXT);
    CREATE TABLE brain_relationship(id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT,
      target_symbol_id TEXT, target_external TEXT, relationship_type TEXT, confidence REAL,
      line_number INTEGER, is_cross_file INTEGER, is_cross_language INTEGER, bridge_mechanism TEXT,
      metadata TEXT, time_created INTEGER, time_updated INTEGER);
    CREATE TABLE brain_import(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, import_path TEXT, is_external INTEGER DEFAULT 0, imported_name TEXT, imported_as TEXT);
    CREATE TABLE brain_project_meta(project_id TEXT, key TEXT, value TEXT);
  `)
  return db
}
let fseq = 0, sseq = 0
function run(label: string, files: Array<{ rel: string; lang: string; content: string; symbols: Array<{ name: string; kind: string; body: string; line: number }> }>) {
  const db = mkdb()
  const file = (rel: string, lang: string, content: string) => {
    const abs = join(work, rel); mkdirSync(dirname(abs), { recursive: true }); writeFileSync(abs, content)
    const id = `f${++fseq}`; db.prepare("INSERT INTO brain_file(id,project_id,path,relative_path,language) VALUES (?,?,?,?,?)").run(id, P, abs, rel, lang); return id
  }
  const sym = (fileId: string, name: string, kind: string, body: string, line: number) => {
    const id = `s${++sseq}`; db.prepare("INSERT INTO brain_symbol(id,project_id,file_id,name,symbol_type,source_text,line_start,line_end,qualified_name,owner_symbol_id) VALUES (?,?,?,?,?,?,?,?,?,?)").run(id, P, fileId, name, kind, body, line, line + 2, null, null); return id
  }
  for (const f of files) {
    const fid = file(f.rel, f.lang, f.content)
    for (const s of f.symbols) sym(fid, s.name, s.kind, s.body, s.line)
  }
  const res = deriveBridgeEdges(db as any, P, false, { retireSynthetic: false })
  const rows = db.prepare(`SELECT bridge_mechanism AS m, source_symbol_id AS s, target_symbol_id AS t, json_extract(metadata,'$.bridgeEvidence.routePath') AS rp, json_extract(metadata,'$.bridgeEvidence.handler') AS h FROM brain_relationship WHERE is_cross_language=1`).all() as any[]
  console.log(`\n== ${label}: counts=${JSON.stringify(res.counts)}`)
  for (const r of rows) console.log(`   ${r.m} src=${r.s} tgt=${r.t} route=${r.rp} handler=${r.h}`)
  if (rows.length === 0) console.log("   (no rows)")
}

const tsClient = (route: string) => ({ rel: "web/api.ts", lang: "typescript", content: `export async function load() { return fetch('${route}') }\n`, symbols: [{ name: "load", kind: "function", body: `export async function load() { return fetch('${route}') }`, line: 1 }] })

run("Spring composed + TS fetch /api/users/5", [
  { rel: "src/main/java/com/acme/UserController.java", lang: "java", content: `package com.acme;
@RestController
@RequestMapping("/api")
public class UserController {
  @GetMapping("/users/{id}")
  public String getUser() { return "x"; }
}
`, symbols: [{ name: "UserController", kind: "class", body: `@RestController @RequestMapping("/api") public class UserController { @GetMapping("/users/{id}") public String getUser() { return "x"; } }`, line: 3 }, { name: "getUser", kind: "method", body: `@GetMapping("/users/{id}")\n  public String getUser() { return "x"; }`, line: 5 }] },
  tsClient("/api/users/5"),
])

run("Spring relative path @GetMapping(\"health\") + TS fetch /api/health", [
  { rel: "src/main/java/com/acme/H.java", lang: "java", content: `@RestController\n@RequestMapping("/api")\npublic class H {\n  @GetMapping("health")\n  public String health() { return "ok"; }\n}\n`, symbols: [{ name: "H", kind: "class", body: `@RestController @RequestMapping("/api") public class H { @GetMapping("health") public String health() { return "ok"; } }`, line: 1 }, { name: "health", kind: "method", body: `@GetMapping("health") public String health() { return "ok"; }`, line: 4 }] },
  tsClient("/api/health"),
])

run("FeignClient path=/api + method /orders/{id}", [
  { rel: "src/main/java/com/acme/OrderClient.java", lang: "java", content: `@FeignClient(name = "orders", path = "/api")\npublic interface OrderClient {\n  @GetMapping("/orders/{id}")\n  String getOrder();\n}\n`, symbols: [{ name: "OrderClient", kind: "interface", body: `@FeignClient(name = "orders", path = "/api") public interface OrderClient { @GetMapping("/orders/{id}") String getOrder(); }`, line: 1 }, { name: "getOrder", kind: "method", body: `@GetMapping("/orders/{id}") String getOrder();`, line: 3 }] },
  { rel: "src/main/java/com/acme/Server.java", lang: "java", content: `@RestController\npublic class Server {\n  @GetMapping("/api/orders/{id}")\n  public String getOrder() { return "x"; }\n}\n`, symbols: [{ name: "Server", kind: "class", body: `@RestController public class Server { @GetMapping("/api/orders/{id}") public String getOrder() { return "x"; } }`, line: 2 }, { name: "getOrder", kind: "method", body: `@GetMapping("/api/orders/{id}") public String getOrder() { return "x"; }`, line: 3 }] },
])

run("RequestMapping(value=/b, method=RequestMethod.POST) + TS fetch POST /b", [
  { rel: "src/main/java/com/acme/C.java", lang: "java", content: `@RestController\npublic class C {\n  @RequestMapping(value = "/b", method = RequestMethod.POST)\n  public String b() { return ""; }\n}\n`, symbols: [{ name: "C", kind: "class", body: `@RestController public class C { @RequestMapping(value = "/b", method = RequestMethod.POST) public String b() { return ""; } }`, line: 2 }, { name: "b", kind: "method", body: `@RequestMapping(value = "/b", method = RequestMethod.POST)\n  public String b() { return ""; }`, line: 3 }] },
  { rel: "web/api.ts", lang: "typescript", content: `export async function load() { return fetch('/b', { method: 'POST' }) }\n`, symbols: [{ name: "load", kind: "function", body: `export async function load() { return fetch('/b', { method: 'POST' }) }`, line: 1 }] },
])

run("Java RestTemplate absolute URL + Kotlin controller", [
  { rel: "src/main/kotlin/com/acme/UserController.kt", lang: "kotlin", content: `@RestController\n@RequestMapping("/api")\nclass UserController {\n  @GetMapping("/users/{id}")\n  fun getUser(): String = "x"\n}\n`, symbols: [{ name: "UserController", kind: "class", body: `@RestController @RequestMapping("/api") class UserController { @GetMapping("/users/{id}") fun getUser(): String = "x" }`, line: 1 }, { name: "getUser", kind: "method", body: `@GetMapping("/users/{id}") fun getUser(): String = "x"`, line: 4 }] },
  { rel: "src/main/java/com/acme/Client.java", lang: "java", content: `public class Client {\n  void load() { new RestTemplate().getForObject("http://localhost:8080/api/users/5", String.class); }\n}\n`, symbols: [{ name: "Client", kind: "class", body: `public class Client { void load() { new RestTemplate().getForObject("http://localhost:8080/api/users/5", String.class); } }`, line: 2 }, { name: "load", kind: "method", body: `void load() { new RestTemplate().getForObject("http://localhost:8080/api/users/5", String.class); }`, line: 3 }] },
])

run("Java ProcessBuilder spawns scripts/tool.py", [
  { rel: "src/main/java/com/acme/Tool.java", lang: "java", content: `public class Tool {\n  void run() throws Exception { new ProcessBuilder("python3", "scripts/tool.py").start(); }\n}\n`, symbols: [{ name: "Tool", kind: "class", body: `public class Tool { void run() throws Exception { new ProcessBuilder("python3", "scripts/tool.py").start(); } }`, line: 2 }, { name: "run", kind: "method", body: `void run() throws Exception { new ProcessBuilder("python3", "scripts/tool.py").start(); }`, line: 3 }] },
  { rel: "scripts/tool.py", lang: "python", content: `print("x")\n`, symbols: [{ name: "tool", kind: "module", body: `print("x")`, line: 1 }] },
])

run("Java Runtime.exec spawns scripts/tool.py", [
  { rel: "src/main/java/com/acme/Tool2.java", lang: "java", content: `public class Tool2 {\n  void run() throws Exception { Runtime.getRuntime().exec("python3 scripts/tool.py"); }\n}\n`, symbols: [{ name: "Tool2", kind: "class", body: `public class Tool2 { void run() throws Exception { Runtime.getRuntime().exec("python3 scripts/tool.py"); } }`, line: 2 }, { name: "run", kind: "method", body: `void run() throws Exception { Runtime.getRuntime().exec("python3 scripts/tool.py"); }`, line: 3 }] },
  { rel: "scripts/tool.py", lang: "python", content: `print("x")\n`, symbols: [{ name: "tool", kind: "module", body: `print("x")`, line: 1 }] },
])

rmSync(work, { recursive: true, force: true })
