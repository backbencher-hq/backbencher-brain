import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const { extractBridgeFacts } = await import(join(ROOT, "src/ast/bridge-extract.ts"))
async function facts(path: string, content: string) {
  const parsed: any = await ASTEngine.parseTree(path, content)
  return extractBridgeFacts({ language: parsed.language, filePath: path, content, tree: parsed.tree.rootNode })
}
const cases: Array<[string, string]> = [
  ["class array prefix @RequestMapping({/api,/v2}) + @GetMapping(/x)", `package com.acme;
@RestController
@RequestMapping({"/api", "/v2"})
public class C {
  @GetMapping("/x")
  public String x() { return ""; }
}
`],
  ["@GetMapping(produces = application/json) with class prefix /api", `package com.acme;
@RestController
@RequestMapping("/api")
public class C {
  @GetMapping(produces = "application/json")
  public String x() { return ""; }
}
`],
  ["@GetMapping(produces = application/json) no prefix", `package com.acme;
@RestController
public class C {
  @GetMapping(produces = "application/json")
  public String x() { return ""; }
}
`],
  ["@GetExchange(url = /x, produces = application/json)", `package com.acme;
@HttpExchange(url = "/api")
public interface C {
  @GetExchange(url = "/x", produces = "application/json")
  String x();
}
`],
  ["@GetMapping(path = /x, produces = application/json)", `package com.acme;
@RestController
public class C {
  @GetMapping(path = "/x", produces = "application/json")
  public String x() { return ""; }
}
`],
  ["@HttpExchange(method = POST) with class url only, no method path", `package com.acme;
@HttpExchange(url = "/api")
public interface C {
  @HttpExchange(method = HttpMethod.POST)
  String x();
}
`],
]
for (const [label, src] of cases) {
  const fs = await facts("src/main/java/com/acme/C.java", src)
  console.log(`\n== ${label}`)
  for (const f of fs.filter((x: any) => x.mechanism === "http-contract")) console.log(`   ${f.role} key=${JSON.stringify(f.contractKey)}`)
}
