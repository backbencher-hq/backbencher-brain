/**
 * r5-legacy-java-probe.ts — legacy relationship-plane Java routes after wave-4/5:
 *  - FeignClient interface methods: are they wrongly emitted as route DEFINITIONS?
 *  - annotation arrays: every literal or only the first?
 *  - @HttpExchange / @GetExchange: any legacy definition?
 */
import { Database } from "bun:sqlite"
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { deriveBridgeEdges } from "../../../../src/ast/cross-language-bridges"

const P = "p"
const work = mkdtempSync(join(tmpdir(), "bb-r5-legacy-"))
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
  const file = (rel: string, lang: string, content: string) => { const abs = join(work, rel); mkdirSync(dirname(abs), { recursive: true }); writeFileSync(abs, content); const id = `f${++fseq}`; db.prepare("INSERT INTO brain_file(id,project_id,path,relative_path,language) VALUES (?,?,?,?,?)").run(id, P, abs, rel, lang); return id }
  const sym = (fileId: string, name: string, kind: string, body: string, line: number) => { const id = `s${++sseq}`; db.prepare("INSERT INTO brain_symbol(id,project_id,file_id,name,symbol_type,source_text,line_start,line_end,qualified_name,owner_symbol_id) VALUES (?,?,?,?,?,?,?,?,?,?)").run(id, P, fileId, name, kind, body, line, line + 2, null, null); return id }
  for (const f of files) { const fid = file(f.rel, f.lang, f.content); for (const s of f.symbols) sym(fid, s.name, s.kind, s.body, s.line) }
  const res = deriveBridgeEdges(db as any, P, false, { retireSynthetic: false })
  const rows = db.prepare(`SELECT bridge_mechanism AS m, source_symbol_id AS s, target_symbol_id AS t, json_extract(metadata,'$.bridgeEvidence.routePath') AS rp, json_extract(metadata,'$.bridgeEvidence.handler') AS h, json_extract(metadata,'$.bridgeEvidence.requestPath') AS req FROM brain_relationship WHERE is_cross_language=1`).all() as any[]
  console.log(`\n== ${label}: counts=${JSON.stringify(res.counts)}`)
  for (const r of rows) console.log(`   ${r.m} src=${r.s} tgt=${r.t} route=${r.rp} req=${r.req} handler=${r.h}`)
  if (rows.length === 0) console.log("   (no rows)")
}

// 1. FeignClient interface + TS fetch on the same path (client↔client wrong-direction check)
run("FeignClient @GetMapping + TS fetch /orders/5", [
  { rel: "src/main/java/com/acme/OrderClient.java", lang: "java", content: `@FeignClient(name = "orders")
public interface OrderClient {
  @GetMapping("/orders/{id}")
  String getOrder();
}
`, symbols: [{ name: "OrderClient", kind: "interface", body: `@FeignClient(name = "orders") public interface OrderClient { @GetMapping("/orders/{id}") String getOrder(); }`, line: 1 }, { name: "getOrder", kind: "method", body: `@GetMapping("/orders/{id}") String getOrder();`, line: 3 }] },
  { rel: "web/api.ts", lang: "typescript", content: `export async function load() { return fetch('/orders/5') }\n`, symbols: [{ name: "load", kind: "function", body: `export async function load() { return fetch('/orders/5') }`, line: 1 }] },
])

// 2. annotation arrays: every route or first only?
run("@GetMapping({/api/a,/api/b}) + TS fetch /api/b", [
  { rel: "src/main/java/com/acme/C.java", lang: "java", content: `@RestController
public class C {
  @GetMapping({"/api/a", "/api/b"})
  public String both() { return "x"; }
}
`, symbols: [{ name: "C", kind: "class", body: `@RestController public class C { @GetMapping({"/api/a", "/api/b"}) public String both() { return "x"; } }`, line: 2 }, { name: "both", kind: "method", body: `@GetMapping({"/api/a", "/api/b"}) public String both() { return "x"; }`, line: 3 }] },
  { rel: "web/api.ts", lang: "typescript", content: `export async function load() { return fetch('/api/b') }\n`, symbols: [{ name: "load", kind: "function", body: `export async function load() { return fetch('/api/b') }`, line: 1 }] },
])

// 3. @HttpExchange interface + TS fetch
run("@HttpExchange(url=/api) + @GetExchange(/orders/{id}) + TS fetch /api/orders/5", [
  { rel: "src/main/java/com/acme/Client.java", lang: "java", content: `@HttpExchange(url = "/api")
public interface Client {
  @GetExchange("/orders/{id}")
  String getOrder();
}
`, symbols: [{ name: "Client", kind: "interface", body: `@HttpExchange(url = "/api") public interface Client { @GetExchange("/orders/{id}") String getOrder(); }`, line: 1 }, { name: "getOrder", kind: "method", body: `@GetExchange("/orders/{id}") String getOrder();`, line: 3 }] },
  { rel: "web/api.ts", lang: "typescript", content: `export async function load() { return fetch('/api/orders/5') }\n`, symbols: [{ name: "load", kind: "function", body: `export async function load() { return fetch('/api/orders/5') }`, line: 1 }] },
])
rmSync(work, { recursive: true, force: true })
