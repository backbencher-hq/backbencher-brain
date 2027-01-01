import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const { extractBridgeFacts } = await import(join(ROOT, "src/ast/bridge-extract.ts"))
async function facts(path: string, content: string) {
  const parsed: any = await ASTEngine.parseTree(path, content)
  return extractBridgeFacts({ language: parsed.language, filePath: path, content, tree: parsed.tree.rootNode })
}
const cases: Array<[string, string, string]> = [
  ["@GetMapping array {a,b}", "src/main/java/com/acme/C.java", `package com.acme;
@RestController
public class C {
  @GetMapping({"/a", "/b"})
  public String ab() { return ""; }
}
`],
  ["@RequestMapping array value {a,b}", "src/main/java/com/acme/C.java", `package com.acme;
@RestController
public class C {
  @RequestMapping(value = {"/a", "/b"}, method = RequestMethod.GET)
  public String ab() { return ""; }
}
`],
  ["@GetMapping array under class prefix", "src/main/java/com/acme/C.java", `package com.acme;
@RestController
@RequestMapping("/api")
public class C {
  @PostMapping({"/a", "/b"})
  public String ab() { return ""; }
}
`],
  ["@GetExchange with @HttpExchange class url", "src/main/java/com/acme/Client.java", `package com.acme;
@HttpExchange(url = "/api", accept = "application/json")
public interface Client {
  @GetExchange("/orders/{id}")
  String get(String id);
  @PostExchange("/orders")
  String post(String body);
  @PutExchange("/orders/{id}")
  String put(String id, String body);
  @DeleteExchange("/orders/{id}")
  String del(String id);
  @PatchExchange("/orders/{id}")
  String patch(String id, String body);
  @HttpExchange(value = "/orders/{id}", method = "GET")
  String explicit(String id);
}
`],
  ["@HttpExchange class without class prefix", "src/main/java/com/acme/Client2.java", `package com.acme;
@HttpExchange
public interface Client2 {
  @GetExchange("/orders/{id}")
  String get(String id);
}
`],
]
for (const [label, path, src] of cases) {
  const fs = await facts(path, src)
  console.log(`\n== ${label}`)
  for (const f of fs) console.log(`   ${f.mechanism}/${f.role} key=${JSON.stringify(f.contractKey)} ${f.from?.kind}:${f.from?.name} -> ${f.to?.kind}:${f.to?.name}`)
  if (fs.length === 0) console.log("   (none)")
}
