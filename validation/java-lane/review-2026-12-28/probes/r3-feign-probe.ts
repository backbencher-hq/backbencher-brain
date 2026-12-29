/**
 * r3-feign-probe.ts — JAVA-W3-X-005: a Spring `@FeignClient` interface is a CLIENT
 * (issues requests), not a server route definition. Does the new plane emit it as
 * `defines` (wrong direction) and can it pair with a TS fetch (client↔client)?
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
const feign = `package com.acme;
@FeignClient(name = "orders")
public interface OrderClient {
  @GetMapping("/api/orders/{id}")
  Order getOrder(@PathVariable("id") String id);
}
`
const ts = `export async function loadOrder() { return fetch('/api/orders/5') }\n`
const jf = await facts("src/main/java/com/acme/OrderClient.java", feign)
const tf = await facts("web/api.ts", ts)
console.log("java facts:", JSON.stringify(jf.map((f: any) => ({ m: f.mechanism, r: f.role, k: f.contractKey, from: f.from?.name, to: f.to?.name }))))
console.log("ts facts:", JSON.stringify(tf.map((f: any) => ({ m: f.mechanism, r: f.role, k: f.contractKey, from: f.from?.name }))))
const links = pairBridgeFacts([
  ...jf.map((f: any, i: number) => ({ id: `j${i}`, fact: f, language: "java" })),
  ...tf.map((f: any, i: number) => ({ id: `t${i}`, fact: f, language: "typescript" })),
])
console.log("links:", JSON.stringify(links.map((l: any) => ({ m: l.mechanism, k: l.contractKey, a: l.defineLanguage, b: l.requestLanguage }))))
