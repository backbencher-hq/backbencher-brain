/**
 * r5-x13-audit-probe.ts — audit the wave-5 X-13 schema-contract ↔ http-contract implementer join
 * (lead commit b18a7dbdd) plus the FeignClient annotation shapes (value vs name vs path).
 */
import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const { extractBridgeFacts } = await import(join(ROOT, "src/ast/bridge-extract.ts"))
const { pairBridgeFacts } = await import(join(ROOT, "src/ast/bridge-contract.ts"))
async function facts(path: string, content: string) {
  const parsed: any = await ASTEngine.parseTree(path, content)
  return extractBridgeFacts({ language: parsed.language, filePath: path, content, tree: parsed.tree.rootNode })
}
const openapi = await facts("api/openapi.yaml", `openapi: 3.0.0
paths:
  /api/orders/{id}:
    get:
      summary: get order
`)
const java = await facts("src/main/java/com/acme/OrderController.java", `package com.acme;
@RestController
@RequestMapping("/api")
public class OrderController {
  @GetMapping("/orders/{id}")
  public String getOrder() { return "x"; }
}
`)
const ts = await facts("web/api.ts", `export async function load() { return fetch('/api/orders/5') }\n`)
const all = [...openapi, ...java, ...ts].map((f: any, i: number) => ({ id: `i${i}`, fact: f, language: f.sourceLanguage ?? null }))
console.log("X-13 links:", JSON.stringify(pairBridgeFacts(all).map((l: any) => `${l.mechanism} ${l.contractKey} ${l.defineLanguage}->${l.requestLanguage}`)))
// over-link: protobuf rpc http-route define on the same path as an OpenAPI schema define
const proto = await facts("proto/order.proto", `syntax = "proto3";\npackage api;\nservice Order { rpc GetOrder (Req) returns (Resp); }\nmessage Req { string a = 1; }\n`)
// protobuf emits POST /api.Order/GetOrder, not GET /api/orders/{} -> no accidental match; craft a same-path case:
const proto2 = await facts("proto/api.proto", `syntax = "proto3";\npackage api;\nservice V1 { rpc GetOrders (Req) returns (Resp); }\nmessage Req { string a = 1; }\n`)
const all2 = [...openapi, ...proto2].map((f: any, i: number) => ({ id: `p${i}`, fact: f, language: f.sourceLanguage ?? null }))
console.log("X-13 schema<->protobuf-route:", JSON.stringify(pairBridgeFacts(all2).map((l: any) => `${l.mechanism} ${l.contractKey} ${l.defineLanguage}->${l.requestLanguage}`)))
console.log("protobuf facts:", JSON.stringify(proto2.map((f: any) => `${f.mechanism}/${f.role} ${f.contractKey}`)))

// FeignClient annotation spellings
const cases: Array<[string, string]> = [
  ["@FeignClient(\"orders\") positional", `@FeignClient("orders")\npublic interface C { @GetMapping("/orders/{id}") String g(); }\n`],
  ["@FeignClient(value = \"orders\")", `@FeignClient(value = "orders")\npublic interface C { @GetMapping("/orders/{id}") String g(); }\n`],
  ["@FeignClient(name = \"orders\")", `@FeignClient(name = "orders")\npublic interface C { @GetMapping("/orders/{id}") String g(); }\n`],
  ["@FeignClient(name = \"orders\", path = \"/api\")", `@FeignClient(name = "orders", path = "/api")\npublic interface C { @GetMapping("/orders/{id}") String g(); }\n`],
  ["@FeignClient(value = \"orders\", path = \"/api\")", `@FeignClient(value = "orders", path = "/api")\npublic interface C { @GetMapping("/orders/{id}") String g(); }\n`],
]
for (const [label, src] of cases) {
  const fs = await facts("src/main/java/com/acme/C.java", `package com.acme;\n${src}`)
  const routes = fs.filter((f: any) => f.mechanism === "http-contract")
  console.log(`\n== ${label}`)
  for (const f of routes) console.log(`   ${f.role} key=${JSON.stringify(f.contractKey)}`)
  if (routes.length === 0) console.log("   (NO ROUTE — lost)")
}
