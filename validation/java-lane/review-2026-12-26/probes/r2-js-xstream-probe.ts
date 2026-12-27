import { Database } from "bun:sqlite"
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { deriveBridgeEdges } from "../../../../src/ast/cross-language-bridges"

const work = mkdtempSync(join(tmpdir(), "bb-r2-xstream-"))
const db = new Database(":memory:")
db.exec(`
  CREATE TABLE brain_file(id TEXT PRIMARY KEY, project_id TEXT, path TEXT, relative_path TEXT, language TEXT, is_test_file INTEGER DEFAULT 0);
  CREATE TABLE brain_symbol(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, symbol_type TEXT, source_text TEXT, line_start INTEGER, line_end INTEGER, qualified_name TEXT, owner_symbol_id TEXT, api_contract_path TEXT);
  CREATE TABLE brain_relationship(id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT, target_external TEXT, relationship_type TEXT, confidence REAL, line_number INTEGER, is_cross_file INTEGER, is_cross_language INTEGER, bridge_mechanism TEXT, metadata TEXT, time_created INTEGER, time_updated INTEGER);
`)
let n = 0
const file = (rel: string, lang: string, content: string) => {
  const abs = join(work, rel); mkdirSync(dirname(abs), { recursive: true }); writeFileSync(abs, content)
  const id = `f${++n}`; db.prepare("INSERT INTO brain_file(id,project_id,path,relative_path,language) VALUES (?,?,?,?,?)").run(id, "p", abs, rel, lang); return id
}
const sym = (fileId: string, name: string, kind: string, body: string) => {
  const id = `s${++n}`; db.prepare("INSERT INTO brain_symbol(id,project_id,file_id,name,symbol_type,source_text,line_start,line_end,qualified_name,owner_symbol_id) VALUES (?,?,?,?,?,?,?,?,?,?)").run(id, "p", fileId, name, kind, body, 1, 5, null, null); return id
}
// Java class using JNA (a real Java foreign boundary)
const j = file("src/main/java/com/acme/Native.java", "java", `public class Native {\n  // JNA: an interface of native method mappings\n  public interface LibC { int getpid(); }\n  public native int compute(int x);\n}\n`)
sym(j, "Native", "class", `public class Native {\n  public native int compute(int x);\n}`)
sym(j, "compute", "method", `public native int compute(int x);`, 1)
const c = file("native/acme.c", "c", `int compute(int x) { return x; }\n`)
sym(c, "compute", "function", `int compute(int x) { return x; }`)
const r = deriveBridgeEdges(db as any, "p", false)
const rows = db.prepare(`SELECT json_extract(metadata,'$.bridgeEvidence.foreignSymbol') AS fs FROM brain_relationship WHERE bridge_mechanism='ffi'`).all() as any[]
console.log("xstream-like probe counts:", JSON.stringify(r.counts), "rows:", JSON.stringify(rows))
const jna = file("src/main/java/com/acme/JnaNative.java", "java", `import com.sun.jna.Library;\npublic interface JnaNative extends Library {\n  int getpid();\n}\n`)
sym(jna, "JnaNative", "variable", `public interface JnaNative extends Library { int getpid(); }`)
sym(jna, "getpid", "method", `int getpid();`)
const c2 = file("native/libc.c", "c", `int getpid(void) { return 1; }\n`)
sym(c2, "getpid", "function", `int getpid(void) { return 1; }`)
const r2 = deriveBridgeEdges(db as any, "p2", false)
console.log("jna probe counts:", JSON.stringify(r2.counts))
const jnaRows = db.prepare(`SELECT json_extract(metadata,'$.bridgeEvidence.foreignSymbol') AS fs FROM brain_relationship WHERE bridge_mechanism='ffi'`).all() as any[]
console.log("jna rows:", JSON.stringify(jnaRows))
rmSync(work, { recursive: true, force: true })
