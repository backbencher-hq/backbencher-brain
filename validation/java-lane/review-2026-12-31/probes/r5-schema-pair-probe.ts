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
for (const f of [...openapi, ...java, ...ts]) console.log(`${f.sourceLanguage} ${f.mechanism}/${f.role} key=${JSON.stringify(f.contractKey)} from=${f.from?.kind}:${f.from?.name} to=${f.to?.kind}:${f.to?.name}`)
const all = [...openapi, ...java, ...ts].map((f: any, i: number) => ({ id: `i${i}`, fact: f, language: f.sourceLanguage ?? null }))
console.log("links:", JSON.stringify(pairBridgeFacts(all).map((l: any) => `${l.mechanism} ${l.contractKey} ${l.defineLanguage}->${l.requestLanguage}`)))
