/**
 * xl-probe.ts — lane-B Java cross-language review probe.
 *
 * Builds an in-memory store around real temp files so the derived bridge detectors can
 * read them, then checks where Java participates in:
 *   - HTTP route linking (Spring controller -> TS fetch)
 *   - generated-code (/protobuf: .proto -> X.java)
 *   - FFI (JNI: System.loadLibrary / native method)
 *   - import-path (java import used cross-file when a java row crosses family)
 *
 * Usage: bun run validation/java-lane/review-2026-12-26/probes/xl-probe.ts
 */
import { Database } from "bun:sqlite"
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { deriveBridgeEdges } from "../../../../src/ast/cross-language-bridges"

const P = "p"
const work = mkdtempSync(join(tmpdir(), "bb-xl-java-probe-"))
function file(rel: string, content: string): { rel: string; abs: string } {
  const abs = join(work, rel)
  mkdirSync(dirname(abs), { recursive: true })
  writeFileSync(abs, content)
  return { rel, abs }
}

function mkdb() {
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
  `)
  return db
}
const db = mkdb()
let fseq = 0, sseq = 0
const f = (rel: string, language: string) => {
  const id = `f${++fseq}`
  db.prepare("INSERT INTO brain_file(id,project_id,path,relative_path,language) VALUES (?,?,?,?,?)").run(id, P, join(work, rel), rel, language)
  return id
}
const s = (fileId: string, name: string, kind: string, body: string, lineStart = 1, lineEnd = 20) => {
  const id = `s${++sseq}`
  db.prepare("INSERT INTO brain_symbol(id,project_id,file_id,name,symbol_type,source_text,line_start,line_end,qualified_name,owner_symbol_id) VALUES (?,?,?,?,?,?,?,?,?,?)")
    .run(id, P, fileId, name, kind, body, lineStart, lineEnd, null, null)
  return id
}

// ── fixture 1: Spring controller composed route (class-level @RequestMapping + @GetMapping)
const ctrl = file("src/main/java/com/acme/UserController.java", `package com.acme;
import org.springframework.web.bind.annotation.*;
@RestController
@RequestMapping("/api")
public class UserController {
    @GetMapping("/users/{id}")
    public User getUser(@PathVariable String id) { return null; }
}
`)
const ctrlF = f(ctrl.rel, "java")
const ctrlCls = s(ctrlF, "UserController", "class", "@RestController\n@RequestMapping(\"/api\")\npublic class UserController {\n    @GetMapping(\"/users/{id}\")\n    public User getUser(@PathVariable String id) { return null; }\n}", 4, 9)
s(ctrlF, "getUser", "method", "@GetMapping(\"/users/{id}\")\n    public User getUser(@PathVariable String id) { return null; }", 6, 8)

// ── fixture 2: TS client calling the composed route
const client = file("web/src/api.ts", `export async function loadUser() { return fetch('/api/users/5') }\n`)
const clientF = f(client.rel, "typescript")
s(clientF, "loadUser", "function", `export async function loadUser() { return fetch('/api/users/5') }`, 1, 1)

// ── fixture 3: direct method-level route `@GetMapping("/health")` for a control arm
const ctrl2 = file("src/main/java/com/acme/HealthController.java", `package com.acme;
@RestController
public class HealthController {
    @GetMapping("/health")
    public String health() { return "ok"; }
}
`)
const ctrl2F = f(ctrl2.rel, "java")
s(ctrl2F, "HealthController", "class", "@RestController\npublic class HealthController {\n    @GetMapping(\"/health\")\n    public String health() { return \"ok\"; }\n}", 2, 6)
s(ctrl2F, "health", "method", "@GetMapping(\"/health\")\n    public String health() { return \"ok\"; }", 4, 5)
const client2 = file("web/src/health.ts", `export async function loadHealth() { return fetch('/health') }\n`)
const client2F = f(client2.rel, "typescript")
s(client2F, "loadHealth", "function", `export async function loadHealth() { return fetch('/health') }`, 1, 1)

// ── fixture 4: protobuf .proto + protoc-generated java (X.java)
const proto = file("proto/user.proto", `syntax = "proto3";\npackage acme;\nmessage User { string id = 1; }\n`)
const protoF = f(proto.rel, "protobuf")
// The protobuf analyzer publishes a symbol per message; without one the generated-code
// edge has no target to attach to (a file with zero symbols has no representative).
s(protoF, "User", "class", `message User { string id = 1; }`, 3, 3)
const genJava = file("proto-out/User.java", `// Generated by the protocol buffer compiler.  DO NOT EDIT!\n// source: proto/user.proto\npackage acme;\npublic final class User {\n  public static User parseFrom(byte[] data) { return new User(); }\n}\n`)
const genJavaF = f(genJava.rel, "java")
s(genJavaF, "User", "class", `// Generated by the protocol buffer compiler.  DO NOT EDIT!\npublic final class User {}`, 1, 5)

// ── fixture 5: JNI — Java declares native method and loads a library; C defines the symbol
const jniJava = file("src/main/java/com/acme/NativeBridge.java", `package com.acme;
public class NativeBridge {
    static { System.loadLibrary("acme"); }
    public static native int compute(int x);
}
`)
const jniJavaF = f(jniJava.rel, "java")
s(jniJavaF, "NativeBridge", "class", `public class NativeBridge {\n    static { System.loadLibrary("acme"); }\n    public static native int compute(int x);\n}`, 1, 5)
s(jniJavaF, "compute", "method", `public static native int compute(int x);`, 4, 4)
const jniC = file("native/acme.c", `#include <jni.h>\nJNIEXPORT jint JNICALL Java_com_acme_NativeBridge_compute(JNIEnv *env, jclass c, jint x) { return x; }\n`)
const jniCF = f(jniC.rel, "c")
// The FFI pairing needs a same-named definition on the far side; a file with no
// symbol has nothing to pair with. The JNI naming convention is the ABI contract.
s(jniCF, "compute", "function", `JNIEXPORT jint JNICALL Java_com_acme_NativeBridge_compute(JNIEnv *env, jclass c, jint x) { return x; }`, 2, 2)

const res = deriveBridgeEdges(db as any, P, false)
console.log("deriveBridgeEdges:", JSON.stringify(res.counts), JSON.stringify(res.examined))
console.log("unavailableReasons:", JSON.stringify(res.unavailableReasons))
const rows = db.prepare("SELECT id, source_symbol_id AS src, target_symbol_id AS tgt, target_external AS te, bridge_mechanism AS mech, json_extract(metadata,'$.bridgeEvidence') AS ev FROM brain_relationship WHERE is_cross_language = 1 ORDER BY mech").all() as any[]
console.log("bridge rows:", rows.length)
for (const r of rows) {
  const name = (id: string | null) => id ? (db.prepare("SELECT name FROM brain_symbol WHERE id = ?").get(id) as any)?.name : null
  console.log(" ", r.mech, "|", name(r.src), "->", name(r.tgt) ?? r.te, "|", r.ev)
}

// ── Control check: direct single-annotation route. If neither composed nor direct links,
//    that is also a finding but of a different cause; print which ones linked.
const linked = (clientName: string, handler: string): boolean => {
  const r = db.prepare(`SELECT 1 AS x FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    JOIN brain_symbol ts ON ts.id = r.target_symbol_id
   WHERE ss.name = ? AND ts.name = ? AND r.bridge_mechanism = 'http-contract'`).get(clientName, handler)
  return !!r
}
console.log("composed class+method Spring route linked to getUser:", linked("loadUser", "getUser"))
console.log("direct method-level Spring route linked to health:", linked("loadHealth", "health"))

rmSync(work, { recursive: true, force: true })
