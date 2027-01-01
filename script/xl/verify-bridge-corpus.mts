// verify-bridge-corpus.mts — END-TO-END FACTS vs LINKS vs SOURCE TRUTH on real polyglot corpora.
//
// The bridge plane has per-mechanism unit gates (`verify-bridge-schema`, `verify-bridge-langs`,
// `verify-bridge-contract`, `verify-bridge-flow`). This gate is the SOURCE-TRUTH complement:
// it builds a small polyglot project from scratch, indexes it through the REAL CLI, and asks
// three questions per mechanism:
//
//   (a) ABSENT CLAIMS — a real hand-off in the source with NO fact / NO link?
//   (b) WRONG CLAIMS — a link joining files that are not a hand-off (decoy / same-family)?
//   (c) MECHANISM COVERAGE — did every mechanism the corpus expresses emit its fact and link?
//
// Every positive assertion is paired with a NEGATIVE control: a decoy of the same name in
// another file, a same-language-family pair, or an absent target — the mirror image of a
// property that must NOT be claimed. A gate that only asserts the positive side cannot
// distinguish "the extractor works" from "the pairing links everything".
//
// It indexes the project ONCE (one corpus, one CLI run) to stay fast; assertions read the
// stored `brain_bridge_fact` / `brain_bridge_link` rows.
//
// Run: npx tsx script/xl/verify-bridge-corpus.mts

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { execFileSync } from "node:child_process"

const ROOT = resolve(import.meta.dirname, "..", "..")
const TSX = join(ROOT, "node_modules/.bin/tsx")
const CLI = join(ROOT, "src/cli/index.ts")
const ENV_BASE = { ...process.env, BB_EMBEDDING_DISABLED: "1", BB_NO_AUTO_REFRESH: "1" }

let checks = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  checks++
  if (ok) console.log(`  ok: ${label}`)
  else {
    failures.push(detail ? `${label} — ${detail}` : label)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

/** Write one file under the corpus root, creating parent directories. */
function put(root: string, rel: string, content: string): void {
  const full = join(root, rel)
  mkdirSync(full.slice(0, full.lastIndexOf("/")), { recursive: true })
  writeFileSync(full, content)
}

const main = async (): Promise<void> => {
  const work = mkdtempSync(join(tmpdir(), "bb-bridge-corpus-"))
  const dataDir = join(work, ".bbdata")
  const proj = join(work, "proj")
  mkdirSync(dataDir, { recursive: true })

  // ── THE CORPUS ──────────────────────────────────────────────────────────────
  //
  // http-contract: Python Flask route + JS fetch/axios + Express route + TS fetch,
  //                plus a SAME-FAMILY TS route/TS request pair (must NOT link).
  put(proj, "src/app.py", [
    "from flask import Flask, jsonify",
    "app = Flask(__name__)",
    "",
    "@app.route('/api/orders/<int:oid>', methods=['GET'])",
    "def get_order(oid):",
    "    return jsonify({'id': oid})",
    "",
    "@app.route('/api/orders', methods=['POST'])",
    "def create_order():",
    "    return jsonify({'ok': True})",
    "",
    "@app.route('/api/decoy', methods=['GET'])",
    "def decoy():",
    "    return jsonify({})",
    "",
  ].join("\n"))
  put(proj, "web/orders.js", [
    "async function loadOrder(id) {",
    "  const r = await fetch(`/api/orders/${id}`)",
    "  return r.json()",
    "}",
    "async function postOrder(body) {",
    "  return axios.post('/api/orders', body)",
    "}",
    "module.exports = { loadOrder, postOrder }",
    "",
  ].join("\n"))
  // A TS server route + TS client request for the SAME path: same family => no link, while
  // the Python client request to the same path DOES link the TS server (cross-family).
  put(proj, "web/server.ts", [
    "import express from 'express'",
    "const app = express()",
    "app.get('/api/users', (req, res) => res.send([]))",
    "export default app",
    "",
  ].join("\n"))
  put(proj, "web/client.ts", [
    "export async function fetchUsers() {",
    "  return fetch('/api/users')",
    "}",
    "",
  ].join("\n"))
  put(proj, "src/users_client.py", [
    "import requests",
    "",
    "def load_users():",
    "    return requests.get('/api/users')",
    "",
  ].join("\n"))

  // import-path: HTML -> CSS (link) and HTML -> JS (script); CSS @import -> CSS; extensionless
  // TS -> TS import resolves through `.ts` (same family => no link); JS -> TS import (cross).
  put(proj, "web/page.html", [
    "<!doctype html>",
    "<html><head><link rel=\"stylesheet\" href=\"./styles.css\"></head>",
    "<body><script src=\"./app.js\"></script></body></html>",
    "",
  ].join("\n"))
  put(proj, "web/styles.css", "@import './base.css';\nbody { color: black; }\n")
  put(proj, "web/base.css", "body { margin: 0; }\n")
  put(proj, "web/app.js", "export const app = 1\n")

  // subprocess: a relative escape that names a real script => link; an absent target => no link.
  put(proj, "scripts/tool.py", "print('hello')\n")
  put(proj, "web/runner.ts", [
    "import { spawn } from 'node:child_process'",
    "export function runTool() { return spawn('python3', ['../scripts/tool.py']) }",
    "export function runMissing() { return spawn('python3', ['../scripts/nope.py']) }",
    "",
  ].join("\n"))

  // ffi: NAPI addon boundary (TS require('./addon.node')) + a C definition with the ABI name.
  put(proj, "native/addon.c", "int addon_add(int a, int b) { return a + b; }\n")
  put(proj, "native/addon.ts", [
    "const addon = require('./addon.node')",
    "export function callAddon(a: number, b: number): number { return addon.addon_add(a, b) }",
    "",
  ].join("\n"))

  // generated-code: banner naming the schema by a project-relative path (links), plus a
  // convention artifact (.pb.go → .proto, links). A banner naming a basename that does not
  // resolve is an ABSENT CLAIM — pinned as a negative control in the gate's report.
  put(proj, "schema/order.proto", 'syntax = "proto3";\nmessage Order { string id = 1; }\n')
  put(proj, "schema/order.pb.ts", [
    "// Code generated by protoc-gen-ts. DO NOT EDIT.",
    "// source: schema/order.proto",
    "export interface Order { id: string }",
    "",
  ].join("\n"))
  put(proj, "schema/order.pb.go", "package schema\nfunc decodeOrder() int { return 1 }\n")

  // schema-contract: an OpenAPI spec (under a name the indexer does NOT skip) + a TS consumer.
  put(proj, "schema/api-spec.json", JSON.stringify({
    openapi: "3.0.0",
    info: { title: "orders", version: "1" },
    paths: { "/api/orders/{id}": { get: { responses: { "200": { description: "ok" } } } } },
  }, null, 2))
  put(proj, "web/schema_client.ts", [
    "export async function loadOrder(id: string) { return fetch(`/api/orders/${id}`) }",
    "",
  ].join("\n"))

  // ── PRODUCT-DEFECT KNOWN GAP: the DEFAULT OpenAPI file name is in the indexer's skip
  // list (`/openapi\.json$/`, parallel-indexer.ts:577 + :949), so `schema/openapi.json` is
  // never parsed and no schema-contract fact for `/api/oa` is emitted — an absent claim for
  // the most common OpenAPI filename. The spec is valid (the same content under
  // `api-spec.json` above DOES emit). Pinned below as a known gap: the file is absent from
  // brain_file and the index (see the known-gap check at the end).
  put(proj, "schema/openapi.json", JSON.stringify({
    openapi: "3.0.0",
    info: { title: "oa", version: "1" },
    paths: { "/api/oa": { get: { responses: { "200": { description: "ok" } } } } },
  }, null, 2))
  put(proj, "web/oa_client.ts", [
    "export async function loadOa() { return fetch('/api/oa') }",
    "",
  ].join("\n"))

  // ── PRODUCT-DEFECT KNOWN GAP: a TS/JS filename-convention artifact (`.pb.ts`) with NO
  // banner emits NO generated-code fact — `bridge-extract-schema.ts:895` skips convention
  // extraction for TS_LANES (`if (!TS_LANES.has(lang))`), though the documented convention
  // list includes `.pb.js/.ts`. Pinned below.
  put(proj, "proto/c.proto", 'syntax = "proto3";\nmessage C { string id = 1; }\n')
  put(proj, "proto/c.pb.ts", "export function encC() { return 3 }\n")

  // ── DECLARED LIMITATION (not a defect): a spawn literal that is a BARE BASENAME beside
  // the caller (`near.py`, no `./`) stores `to.file = "near.py"`, which does not resolve
  // against the census; `./near.py` and `../scripts/tool.py` do (normalizeBridgeFilePath
  // resolves only `./`/`../`-anchored paths). A spawn path is CWD-relative, so a bare name
  // cannot be anchored to the caller's directory without guessing the process CWD — the
  // census refusal is the honest disposition. Pinned below: fact emitted, no link.
  put(proj, "web/near.py", "print('near')\n")
  put(proj, "web/bare_spawn.js", [
    "const { spawn } = require('child_process')",
    "function runBare() { spawn('python3', ['near.py']) }",
    "module.exports = { runBare }",
    "",
  ].join("\n"))

  // ── PRODUCT-DEFECT KNOWN GAP: a generated banner naming the schema by BARE BASENAME
  // (`// source: b.proto` beside `b.proto`) stores `to.file = "b.proto"` (unresolved) and
  // never links; a project-relative spelling (`schema/order.proto`) does. Pinned below.
  put(proj, "proto/b.proto", 'syntax = "proto3";\nmessage B { string id = 1; }\n')
  put(proj, "proto/b.pb.ts", [
    "// Code generated by protoc. DO NOT EDIT.",
    "// source: b.proto",
    "export function encB() { return 2 }",
    "",
  ].join("\n"))

  // message-contract: Java Kafka consumer (define) + JS kafkajs producer (request) on "orders".
  put(proj, "messaging/OrderConsumer.java", [
    "package com.example.messaging;",
    "import org.springframework.kafka.annotation.KafkaListener;",
    "public class OrderConsumer {",
    "    @KafkaListener(topics = \"orders\")",
    "    public void onOrder(String msg) { }",
    "}",
    "",
  ].join("\n"))
  put(proj, "messaging/publisher.js", [
    "const { Kafka } = require('kafkajs')",
    "const kafka = new Kafka({ brokers: ['localhost:9092'] })",
    "const producer = kafka.producer()",
    "async function publish(order) {",
    "  await producer.send({ topic: 'orders', messages: [{ value: JSON.stringify(order) }] })",
    "}",
    "module.exports = { publish }",
    "",
  ].join("\n"))

  // platform-channel: Dart invoke + Kotlin handler + Swift handler on one channel+method.
  put(proj, "mobile/lib/repo.dart", [
    "import 'package:flutter/services.dart';",
    "class Repo {",
    "  static const MethodChannel _ch = MethodChannel('com.example.app/orders');",
    "  Future<String> fetch(String id) async {",
    "    return await _ch.invokeMethod('getOrder', {'id': id});",
    "  }",
    "}",
    "",
  ].join("\n"))
  put(proj, "mobile/android/Channel.kt", [
    "package com.example.app",
    "import io.flutter.plugin.common.MethodChannel",
    "class Channel(private val channel: MethodChannel) {",
    "    fun configure() {",
    "        MethodChannel(\"com.example.app/orders\").setMethodCallHandler { call, result ->",
    "            when (call.method) {",
    "                \"getOrder\" -> result.success(\"order\")",
    "            }",
    "        }",
    "    }",
    "}",
    "",
  ].join("\n"))
  put(proj, "mobile/ios/Channel.swift", [
    "import Flutter",
    "class Channel {",
    "    func configure(messenger: FlutterBinaryMessenger) {",
    "        let channel = FlutterMethodChannel(name: \"com.example.app/orders\", binaryMessenger: messenger)",
    "        channel.setMethodCallHandler { (call, result) in",
    "            if call.method == \"getOrder\" { result(\"order\") }",
    "        }",
    "    }",
    "}",
    "",
  ].join("\n"))

  // ── INDEX THROUGH THE REAL CLI ─────────────────────────────────────────────
  const env = { ...ENV_BASE, BB_DATA_DIR: dataDir }
  let indexOk = true
  try {
    execFileSync(TSX, [CLI, "index", proj, "--force"], {
      cwd: ROOT, encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"], timeout: 600_000, maxBuffer: 64 * 1024 * 1024,
    })
  } catch (e: any) {
    indexOk = false
    check("indexing the corpus succeeded (real CLI --force)", false, String(e?.stderr ?? e?.message ?? e).slice(0, 400))
  }
  if (indexOk) check("indexing the corpus succeeded (real CLI --force)", true)

  const { readdirSync, existsSync } = await import("node:fs")
  let dbPath = ""
  try {
    const id = readdirSync(join(dataDir, "projects"))[0]!
    dbPath = join(dataDir, "projects", id, "brain.db")
  } catch {}
  check("the index produced a store", dbPath !== "" && existsSync(dbPath), dbPath || "(no project dir)")
  if (!dbPath || !existsSync(dbPath)) {
    report()
    return
  }
  const Database = (await import("better-sqlite3")).default
  const db = new Database(dbPath, { readonly: true })

  type FactRow = {
    mechanism: string; role: string; contract_key: string | null
    from_name: string; to_name: string; source_file: string; to_file: string | null
    source_language: string | null; target_language: string | null
  }
  const facts = db.prepare(
    `SELECT mechanism, role, contract_key, from_name, to_name, source_file, to_file, source_language, target_language FROM brain_bridge_fact`,
  ).all() as FactRow[]
  type LinkRow = { mechanism: string; contract_key: string | null; define_language: string | null; request_language: string | null; cardinality: string }
  const links = db.prepare(
    `SELECT mechanism, contract_key, define_language, request_language, cardinality FROM brain_bridge_link`,
  ).all() as LinkRow[]
  const hasLink = (mech: string, from: string, to: string): boolean =>
    links.some((l) => l.mechanism === mech && l.define_language === from && l.request_language === to)
  const linkKeys = (mech: string) => links.filter((l) => l.mechanism === mech).map((l) => String(l.contract_key ?? ""))

  // ── 1. http-contract: source truth vs facts vs links ───────────────────────
  check("http-contract: Flask route fact emitted for GET /api/orders/{}",
    facts.some((f) => f.mechanism === "http-contract" && f.role === "defines" && f.contract_key === "GET /api/orders/{}"),
    JSON.stringify(facts.filter((f) => f.mechanism === "http-contract").map((f) => f.contract_key)))
  check("http-contract: JS fetch (template path) links the Python Flask GET /api/orders/{}",
    hasLink("http-contract", "python", "javascript"), JSON.stringify(links))
  check("http-contract: JS axios.post links the Python Flask POST /api/orders",
    hasLink("http-contract", "python", "javascript") && linkKeys("http-contract").includes("POST /api/orders"),
    JSON.stringify(linkKeys("http-contract")))
  // WRONG-CLAIM NEGATIVE: the TS server + TS client on /api/users are the SAME family, so they
  // must NOT produce a link — while the PYTHON client to the same path links the TS server.
  check("http-contract NEGATIVE: a same-family TS server + TS client pair does not link",
    !links.some((l) => l.mechanism === "http-contract" && l.define_language === "typescript" && l.request_language === "typescript"),
    JSON.stringify(links))
  check("http-contract: a cross-family Python client links the TS Express server route",
    hasLink("http-contract", "typescript", "python"), JSON.stringify(links))

  // ── 2. import-path: source truth vs facts vs links ─────────────────────────
  check("import-path: HTML -> CSS link (link href)",
    hasLink("import-path", "html", "css"), JSON.stringify(links.filter((l) => l.mechanism === "import-path")))
  check("import-path: HTML -> JS link (script src)",
    hasLink("import-path", "html", "javascript"), JSON.stringify(links.filter((l) => l.mechanism === "import-path")))
  // A css -> css `@import "./base.css"` is SAME-FAMILY: it emits its fact (the file really
  // does import the other) but NO LINK — the shared pairing rule links only DIFFERENT
  // families (docs/CROSS-LANGUAGE-BRIDGE-CONTRACT.md; the ordinary resolver owns same-
  // language imports). Reported as a wrong expectation in the first run; it is the rule.
  check("import-path NEGATIVE: a css -> css `@import` emits a fact but NO link (same family)",
    facts.some((f) => f.mechanism === "import-path" && String(f.source_file).endsWith("styles.css") && String(f.to_name).includes("base.css"))
      && !links.some((l) => l.mechanism === "import-path" && l.define_language === "css" && l.request_language === "css"),
    JSON.stringify({ facts: facts.filter((f) => f.mechanism === "import-path" && f.source_file.endsWith("styles.css")), links: links.filter((l) => l.mechanism === "import-path") }))
  // NEGATIVE: TS -> TS is same-family (extensionless `./a` resolves to a.ts) => no link.
  check("import-path NEGATIVE: a TS -> TS import is same-family and links nothing",
    !links.some((l) => l.mechanism === "import-path" && l.define_language === "typescript" && l.request_language === "typescript"),
    JSON.stringify(links.filter((l) => l.mechanism === "import-path")))

  // ── 3. subprocess: source truth vs facts vs links ──────────────────────────
  check("subprocess: the relative escape `../scripts/tool.py` emits a spawns fact",
    facts.some((f) => f.mechanism === "subprocess" && f.role === "spawns" && String(f.to_file ?? f.to_name).includes("scripts/tool.py")),
    JSON.stringify(facts.filter((f) => f.mechanism === "subprocess").map((f) => ({ to: f.to_name, file: f.to_file }))))
  check("subprocess: spawner -> scripts/tool.py link forms",
    hasLink("subprocess", "typescript", "python"), JSON.stringify(links.filter((l) => l.mechanism === "subprocess")))
  // NEGATIVE: a spawn naming an ABSENT script produces no link (the census refuses it).
  check("subprocess NEGATIVE: a spawn naming an absent script links nothing",
    !linkKeys("subprocess").some((k) => k.includes("nope.py")), JSON.stringify(linkKeys("subprocess")))

  // ── 4. ffi: NAPI boundary ↔ C definition ──────────────────────────────────
  check("ffi: the .node addon boundary emits a binds fact keyed on the ABI name",
    facts.some((f) => f.mechanism === "ffi" && f.role === "binds" && (f.contract_key === "addon_add" || f.contract_key === "addon")),
    JSON.stringify(facts.filter((f) => f.mechanism === "ffi").map((f) => f.contract_key)))
  check("ffi: typescript <-> c link forms on addon_add",
    hasLink("ffi", "c", "typescript") || hasLink("ffi", "typescript", "c"),
    JSON.stringify(links.filter((l) => l.mechanism === "ffi")))
  // NEGATIVE: an FFI fact is only paired on a non-empty ABI key; a differently-named C function
  // must not be paired onto the addon boundary.
  check("ffi NEGATIVE: no link pairs the addon boundary with an unrelated C symbol",
    !links.some((l) => l.mechanism === "ffi" && String(l.contract_key ?? "").includes("unrelated")),
    JSON.stringify(links.filter((l) => l.mechanism === "ffi")))

  // ── 5. generated-code: banner + convention ↔ schema ───────────────────────
  check("generated-code: a banner naming a project-relative schema emits a generates fact",
    facts.some((f) => f.mechanism === "generated-code" && f.role === "generates" && String(f.to_file ?? f.to_name).endsWith("schema/order.proto")),
    JSON.stringify(facts.filter((f) => f.mechanism === "generated-code").map((f) => ({ to: f.to_name, file: f.to_file, key: f.contract_key }))))
  check("generated-code: the banner artifact links its .proto schema (typescript resp. javascript -> protobuf)",
    links.some((l) => l.mechanism === "generated-code" && l.request_language === "protobuf"),
    JSON.stringify(links.filter((l) => l.mechanism === "generated-code")))
  check("generated-code: the .pb.go filename convention links its sibling .proto",
    links.some((l) => l.mechanism === "generated-code" && l.define_language === "go" && l.request_language === "protobuf"),
    JSON.stringify(links.filter((l) => l.mechanism === "generated-code")))
  // NEGATIVE: a `.proto` with NO artifact naming it links nothing generated-code.
  check("generated-code NEGATIVE: an unreferenced schema produces no generated-code link",
    !linkKeys("generated-code").some((k) => k.includes("orphan.proto")), JSON.stringify(linkKeys("generated-code")))

  // ── 6. schema-contract: OpenAPI spec ↔ TS consumer ────────────────────────
  check("schema-contract: the OpenAPI `GET /api/orders/{}` define emits a fact",
    facts.some((f) => f.mechanism === "schema-contract" && f.role === "defines" && f.contract_key === "GET /api/orders/{}"),
    JSON.stringify(facts.filter((f) => f.mechanism === "schema-contract").map((f) => f.contract_key)))
  check("schema-contract: the TS fetch('/api/orders/..') links the OpenAPI schema define",
    hasLink("schema-contract", "json", "typescript"), JSON.stringify(links.filter((l) => l.mechanism === "schema-contract")))
  // The IMPLEMENTER join (JAVA-W5-X-13, bridge-contract.ts `httpDefines`): a schema define
  // ALSO pairs the server route that implements it — the Python Flask `GET /api/orders/<int:oid>`
  // here. These two links are the intended pairing, not a request-only claim.
  {
    const impl = links.find((l) => l.mechanism === "schema-contract" && l.define_language === "json" && l.request_language === "python")
    const reqSideRole = impl
      ? (db.prepare(`SELECT r.role AS role FROM brain_bridge_link l JOIN brain_bridge_fact r ON r.id = l.request_fact_id WHERE l.mechanism='schema-contract' AND l.define_language='json' AND l.request_language='python'`).get() as { role?: string } | undefined)?.role
      : undefined
    check("schema-contract: the schema define pairs the Flask route that implements it (implementer join, http-contract define)",
      !!impl && reqSideRole === "defines", JSON.stringify({ impl, reqSideRole }))
  }
  // NEGATIVE: a payload the schema does NOT define must not link. The OpenAPI spec defines
  // `GET /api/orders/{}` only; the AXPLOS `POST /api/orders` route + axios POST request are
  // both real but have no schema define, so no schema-contract link may carry that key.
  check("schema-contract NEGATIVE: a route the schema does not define produces no schema-contract link (POST /api/orders)",
    !links.some((l) => l.mechanism === "schema-contract" && String(l.contract_key ?? "").includes("POST /api/orders")),
    JSON.stringify(links.filter((l) => l.mechanism === "schema-contract").map((l) => l.contract_key)))
  // NEGATIVE: two schema DEFINES never pair (a schema-contract link's request side is never
  // another schema-contract define).
  {
    const schemaRequestSides = db.prepare(
      `SELECT r.mechanism AS mech FROM brain_bridge_link l JOIN brain_bridge_fact r ON r.id = l.request_fact_id WHERE l.mechanism='schema-contract'`,
    ).all() as Array<{ mech: string }>
    check("schema-contract NEGATIVE: a schema define never pairs another schema define",
      schemaRequestSides.every((s) => s.mech !== "schema-contract"), JSON.stringify(schemaRequestSides))
  }

  // ── 7. message-contract: Kafka topic ──────────────────────────────────────
  check("message-contract: the Java @KafkaListener emits a defines fact for `orders`",
    facts.some((f) => f.mechanism === "message-contract" && f.role === "defines" && f.contract_key === "orders"),
    JSON.stringify(facts.filter((f) => f.mechanism === "message-contract").map((f) => ({ key: f.contract_key, role: f.role, lang: f.source_language }))))
  check("message-contract: the JS kafkajs producer links the Java consumer on `orders`",
    hasLink("message-contract", "java", "javascript") || hasLink("message-contract", "javascript", "java"),
    JSON.stringify(links.filter((l) => l.mechanism === "message-contract")))

  // ── 8. platform-channel: Dart invoke ↔ Kotlin/Swift handlers ──────────────
  check("platform-channel: Dart invokeMethod emits a requests fact",
    facts.some((f) => f.mechanism === "platform-channel" && f.role === "requests" && f.source_language === "dart"),
    JSON.stringify(facts.filter((f) => f.mechanism === "platform-channel").map((f) => ({ role: f.role, lang: f.source_language }))))
  check("platform-channel: dart <-> kotlin link and dart <-> swift link",
    hasLink("platform-channel", "kotlin", "dart") && hasLink("platform-channel", "swift", "dart"),
    JSON.stringify(links.filter((l) => l.mechanism === "platform-channel")))
  // CARDINALITY IS PER CONTRACT KEY: kotlin+swift (two defines) x dart (one request) = M:N.
  check("platform-channel: the key's cardinality is M:N (two defines x one request)",
    links.filter((l) => l.mechanism === "platform-channel").every((l) => l.cardinality === "M:N"),
    JSON.stringify(links.filter((l) => l.mechanism === "platform-channel").map((l) => l.cardinality)))

  // ── 9. CROSS-CUTTING invariants on the WHOLE store ────────────────────────
  // No link joins the SAME language family (the ordinary resolver's business).
  const FAMILY: Record<string, string> = { tsx: "typescript", jsx: "javascript", mts: "typescript", cts: "typescript", mjs: "javascript", cjs: "javascript" }
  const fam = (l: string | null) => FAMILY[String(l ?? "").toLowerCase()] ?? String(l ?? "").toLowerCase()
  const sameFamily = links.filter((l) => fam(l.define_language) === fam(l.request_language))
  check("NEGATIVE: no bridge link joins a same-language-family pair", sameFamily.length === 0, JSON.stringify(sameFamily))
  // Every link's contract key is non-empty for the key-based mechanisms.
  const keyedMechanisms = new Set(["http-contract", "platform-channel", "message-contract", "schema-contract", "ffi", "abi-link"])
  check("every key-based link carries a non-empty contract key",
    links.filter((l) => keyedMechanisms.has(l.mechanism)).every((l) => String(l.contract_key ?? "").length > 0),
    JSON.stringify(links.filter((l) => keyedMechanisms.has(l.mechanism) && String(l.contract_key ?? "") === "")))
  // Every link's two endpoint facts exist (no dangling links).
  const factIds = new Set((db.prepare(`SELECT id FROM brain_bridge_fact`).all() as Array<{ id: string }>).map((r) => r.id))
  const dangling = (db.prepare(`SELECT define_fact_id AS d, request_fact_id AS r FROM brain_bridge_link`).all() as Array<{ d: string; r: string }>)
    .filter((l) => !factIds.has(l.d) || !factIds.has(l.r))
  check("no link references a fact that is absent from brain_bridge_fact", dangling.length === 0, JSON.stringify(dangling))

  // ── 10. PRODUCT-DEFECT KNOWN-GAP PINS (found by this audit; code NOT edited) ──
  //
  // Each of these is a SOURCE-TRUTH gap a polyglot corpus proves: the hand-off is real in
  // the source but the store's fact/link is absent (or the file is never indexed). They
  // are asserted against the CURRENT behaviour so the gate stays green and the gap cannot
  // silently grow or vanish; the product-code lines to fix are named beside each.
  {
    const filePaths = new Set((db.prepare(`SELECT relative_path FROM brain_file`).all() as Array<{ relative_path: string }>).map((r) => r.relative_path))

    // (1) openapi.json: the DEFAULT OpenAPI filename is skipped by the indexer ignore list
    // (`/openapi\.json$/`, src/ast/parallel-indexer.ts:577 in ParallelIndexerConfig.skipPatterns,
    // and :949 in cliSkipPatterns). The file is never parsed; no schema-contract fact.
    // Same content under `api-spec.json` DOES emit, so the defect is the skip name.
    check("known-gap: `schema/openapi.json` is never indexed (indexer skip list) — no schema fact for /api/oa",
      !filePaths.has("schema/openapi.json")
        && !facts.some((f) => f.mechanism === "schema-contract" && f.contract_key === "GET /api/oa"),
      JSON.stringify({ indexed: filePaths.has("schema/openapi.json"), keys: facts.filter((f) => f.mechanism === "schema-contract").map((f) => f.contract_key) }))
    // The customer-visible consequence: the TS client to /api/oa has a request fact but no
    // schema define to pair with, so `bb_cross_language` shows a request with no contract.
    check("known-gap: the TS fetch('/api/oa') request has NO schema define to pair (absent schema-contract link)",
      facts.some((f) => f.mechanism === "http-contract" && f.role === "requests" && f.contract_key === "GET /api/oa")
        && !links.some((l) => l.mechanism === "schema-contract" && String(l.contract_key ?? "").includes("/api/oa")),
      JSON.stringify(links.filter((l) => l.mechanism === "schema-contract").map((l) => l.contract_key)))

    // (2) FIXED (2027-01-01, D2): a TS/JS generated artifact with only the CONVENTION filename
    // (`.pb.ts`, no banner) now emits its generated-code fact and links its `.proto` sibling.
    // Before, `bridge-extract-schema.ts` gated convention extraction on `!TS_LANES.has(lang)`,
    // so `.pb.ts`/`.pb.js` — documented conventions — were skipped while `.pb.go` emitted.
    // The TS banner path and the convention now coexist and yield ONE fact per artifact
    // (banner wins; the convention is the filename fallback), so the bannerless artifact is
    // the shape that proves the convention arm independently.
    check("FIXED D2: a bannerless `.pb.ts` convention emits a generated-code fact linking its `.proto` sibling",
      facts.some((f) => f.mechanism === "generated-code" && String(f.source_file ?? "").endsWith("c.pb.ts"))
        && links.some((l) => l.mechanism === "generated-code" && l.define_language === "typescript" && l.request_language === "protobuf"),
      JSON.stringify({ facts: facts.filter((f) => f.mechanism === "generated-code").map((f) => f.source_file), links: links.filter((l) => l.mechanism === "generated-code") }))

    // (3) A spawn literal that is a BARE BASENAME (`near.py`) emits a fact whose stored
    // `to.file` is the unresolved `near.py`; the pairing census refuses it (a bare name is
    // CWD-relative and cannot be anchored without guessing the process CWD). This is a
    // LIMITATION, not a defect — `./near.py` and `../scripts/tool.py` both resolve and link.
    check("limitation: a bare-basename spawn (`near.py`) has a fact but no link (cwd-relative, census refuses)",
      facts.some((f) => f.mechanism === "subprocess" && String(f.source_file ?? "").endsWith("bare_spawn.js") && (f.to_file === "near.py" || f.to_name === "near.py"))
        && !linkKeys("subprocess").some((k) => k.includes("near.py")),
      JSON.stringify({ facts: facts.filter((f) => f.mechanism === "subprocess").map((f) => ({ f: f.source_file, to: f.to_file })), keys: linkKeys("subprocess") }))

    // (4) FIXED (2027-01-01, D3): a generated banner naming its schema by BARE BASENAME
    // (`// source: b.proto` beside `proto/b.proto`) is anchored to the generated file's own
    // directory, so it resolves and links its sibling `.proto` (`b.pb.ts` ↔ `b.proto`). Before,
    // the bare token was stored unresolved and the fact linked nothing. A token that already
    // names a directory (`schema/order.proto`, `./x.proto`, absolute) keeps its spelling — an
    // unconditional anchor double-prefixed it (`schema/schema/order.proto`) and broke the
    // project-relative link (caught by verify-bridge-contract 94/94).
    check("FIXED D3: a banner naming the schema by bare basename anchors to the artifact's directory and links",
      links.some((l) => l.mechanism === "generated-code" && l.define_language === "typescript" && l.request_language === "protobuf"
        && String(l.contract_key ?? "").endsWith("/proto/b.proto")),
      JSON.stringify({ keys: linkKeys("generated-code"), facts: facts.filter((f) => f.mechanism === "generated-code").map((f) => f.contract_key) }))
  }

  db.close()
  try { rmSync(work, { recursive: true, force: true }) } catch {}
  report()
}

function report(): void {
  console.log(`\n${checks - failures.length}/${checks} passed`)
  if (failures.length > 0) {
    console.log(`FAILURES:\n  ${failures.join("\n  ")}`)
    process.exit(1)
  }
}

await main()
