import { Database } from "bun:sqlite"
import { deriveBridgeEdges } from "../../../../src/ast/cross-language-bridges"

const db = new Database(":memory:")
db.exec(`
  CREATE TABLE brain_file(id TEXT PRIMARY KEY, project_id TEXT, path TEXT, relative_path TEXT, language TEXT, is_test_file INTEGER DEFAULT 0);
  CREATE TABLE brain_symbol(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, symbol_type TEXT,
    source_text TEXT, line_start INTEGER, line_end INTEGER, qualified_name TEXT, owner_symbol_id TEXT,
      api_contract_path TEXT, annotations TEXT);
  CREATE TABLE brain_relationship(id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT,
    target_symbol_id TEXT, target_external TEXT, relationship_type TEXT, confidence REAL,
    line_number INTEGER, is_cross_file INTEGER, is_cross_language INTEGER, bridge_mechanism TEXT,
    metadata TEXT, time_created INTEGER, time_updated INTEGER);
  CREATE TABLE brain_import(id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, import_path TEXT, is_external INTEGER DEFAULT 0, imported_name TEXT, imported_as TEXT);
  CREATE TABLE brain_project_meta(project_id TEXT, key TEXT, value TEXT);
`)
const P = "p"
const f = (id: string, rel: string, lang: string) => db.prepare("INSERT INTO brain_file(id,project_id,path,relative_path,language) VALUES (?,?,?,?,?)").run(id, P, "/tmp/x/" + rel, rel, lang)
const s = (id: string, file: string, name: string, kind: string, q: string | null, owner: string | null, body: string) =>
  db.prepare("INSERT INTO brain_symbol(id,project_id,file_id,name,symbol_type,source_text,line_start,line_end,qualified_name,owner_symbol_id) VALUES (?,?,?,?,?,?,?,?,?,?)").run(id, P, file, name, kind, body, 1, 5, q, owner)

// Java side: class with native method (qualified_name omitted to exercise owner fallback)
f("fj", "src/main/java/com/acme/NativeBridge.java", "java")
s("cls", "fj", "NativeBridge", "class", "com.acme.NativeBridge", null, `package com.acme;\npublic class NativeBridge { static { System.loadLibrary("acme"); } public static native int compute(int x); }`)
s("jm", "fj", "compute", "method", "com.acme.NativeBridge.compute", "cls", `public static native int compute(int x);`)
// C side: real JNI export name
f("fc", "native/acme.c", "c")
s("cm", "fc", "Java_com_acme_NativeBridge_compute", "function", null, null, `JNIEXPORT jint JNICALL Java_com_acme_NativeBridge_compute(JNIEnv *env, jclass c, jint x) { return x; }`)

const r = deriveBridgeEdges(db as any, P, false)
console.log("counts:", JSON.stringify(r.counts), "examined:", JSON.stringify(r.examined))
const rows = db.prepare(`SELECT r.source_symbol_id AS src, r.target_symbol_id AS tgt, r.bridge_mechanism AS m,
  json_extract(r.metadata,'$.bridgeEvidence.foreignSymbol') AS fs, json_extract(r.metadata,'$.bridgeEvidence.targetSymbolId') AS ts
  FROM brain_relationship r WHERE r.is_cross_language = 1`).all() as any[]
for (const row of rows) console.log(" ", row.m, row.src, "->", row.tgt, "fs:", row.fs, "ts:", row.ts)
const names = (id: string) => (db.prepare("SELECT name FROM brain_symbol WHERE id = ?").get(id) as any)?.name
console.log("matches real JNI ABI:", rows.some((x) => x.m === "ffi" && x.ts === "cm") ? "yes" : "no")
console.log("edge:", rows.map((x) => `${names(x.src)} -> ${names(x.ts ?? x.tgt)}`).join(", "))
