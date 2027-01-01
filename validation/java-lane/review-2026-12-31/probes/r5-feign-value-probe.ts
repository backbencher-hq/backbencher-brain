import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const { extractBridgeFacts } = await import(join(ROOT, "src/ast/bridge-extract.ts"))
async function facts(path: string, content: string) {
  const parsed: any = await ASTEngine.parseTree(path, content)
  return extractBridgeFacts({ language: parsed.language, filePath: path, content, tree: parsed.tree.rootNode })
}
const cases: Array<[string, string]> = [
  ["@FeignClient(value = \"orders\")", `package com.acme;
@FeignClient(value = "orders")
public interface OrderClient {
  @GetMapping("/orders/{id}")
  String getOrder(@PathVariable("id") String id);
}
`],
  ["@FeignClient(name = \"orders\")", `package com.acme;
@FeignClient(name = "orders")
public interface OrderClient {
  @GetMapping("/orders/{id}")
  String getOrder(@PathVariable("id") String id);
}
`],
  ["@FeignClient(name = \"orders\", path = \"/api\")", `package com.acme;
@FeignClient(name = "orders", path = "/api")
public interface OrderClient {
  @GetMapping("/orders/{id}")
  String getOrder(@PathVariable("id") String id);
}
`],
  ["@FeignClient(name = \"orders\", url = \"http://orders:8080/api\")", `package com.acme;
@FeignClient(name = "orders", url = "http://orders:8080/api")
public interface OrderClient {
  @GetMapping("/orders/{id}")
  String getOrder(@PathVariable("id") String id);
}
`],
  ["@HttpExchange(url = \"http://orders:8080/api\")", `package com.acme;
@HttpExchange(url = "http://orders:8080/api")
public interface OrderClient {
  @GetExchange("/orders/{id}")
  String getOrder(String id);
}
`],
]
for (const [label, src] of cases) {
  const fs = await facts("src/main/java/com/acme/OrderClient.java", src)
  console.log(`\n== ${label}`)
  for (const f of fs) console.log(`   ${f.mechanism}/${f.role} key=${JSON.stringify(f.contractKey)} ${f.from?.name} -> ${f.to?.name}`)
  if (fs.length === 0) console.log("   (none — ROUTE LOST)")
}
