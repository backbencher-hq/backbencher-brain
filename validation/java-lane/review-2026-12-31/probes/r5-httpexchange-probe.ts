import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const { extractBridgeFacts } = await import(join(ROOT, "src/ast/bridge-extract.ts"))
async function facts(path: string, content: string) {
  const parsed: any = await ASTEngine.parseTree(path, content)
  return extractBridgeFacts({ language: parsed.language, filePath: path, content, tree: parsed.tree.rootNode })
}
const cases: Array<[string, string]> = [
  ["method-level @HttpExchange(url, method enum)", `package com.acme;
public interface C {
  @HttpExchange(url = "/x", method = HttpMethod.POST)
  String post(String body);
}
`],
  ["method-level @HttpExchange(method string, value)", `package com.acme;
public interface C {
  @HttpExchange(method = "POST", value = "/x")
  String post(String body);
}
`],
  ["method-level @GetExchange alone (no class ann)", `package com.acme;
public interface C {
  @GetExchange("/x")
  String get();
  @PostExchange("/y")
  String post(String b);
}
`],
  ["class @HttpExchange(url=/api) + method @HttpExchange(url=/orders, method=POST)", `package com.acme;
@HttpExchange(url = "/api")
public interface C {
  @HttpExchange(url = "/orders", method = HttpMethod.POST)
  String post(String b);
}
`],
  ["class @HttpExchange(value=/api) + @GetExchange(/orders/{id})", `package com.acme;
@HttpExchange(value = "/api")
public interface C {
  @GetExchange("/orders/{id}")
  String get(String id);
}
`],
  ["@GetMapping array values", `package com.acme;
@RestController
public class C {
  @GetMapping({"/a", "/b"})
  public String ab() { return ""; }
}
`],
  ["@RequestMapping array + POST", `package com.acme;
@RestController
public class C {
  @RequestMapping(value = {"/a", "/b"}, method = RequestMethod.POST)
  public String ab() { return ""; }
}
`],
  ["Kotlin @GetMapping array", null as any],
]
for (const [label, src] of cases.slice(0, 7)) {
  const fs = await facts("src/main/java/com/acme/C.java", src)
  console.log(`\n== ${label}`)
  for (const f of fs) console.log(`   ${f.mechanism}/${f.role} key=${JSON.stringify(f.contractKey)} ${f.from?.kind}:${f.from?.name} -> ${f.to?.kind}:${f.to?.name}`)
  if (fs.length === 0) console.log("   (none)")
}
// Kotlin array
const kt = `package com.acme
@RestController
@RequestMapping("/api")
class C {
  @GetMapping({"/a", "/b"})
  fun ab(): String = ""
}
`
const parsed: any = await ASTEngine.parseTree("src/main/kotlin/com/acme/C.kt", kt)
const kf = extractBridgeFacts({ language: "kotlin", filePath: "src/main/kotlin/com/acme/C.kt", content: kt, tree: parsed.tree.rootNode })
console.log("\n== Kotlin @GetMapping array")
for (const f of kf) console.log(`   ${f.mechanism}/${f.role} key=${JSON.stringify(f.contractKey)} ${f.from?.name} -> ${f.to?.name}`)
if (kf.length === 0) console.log("   (none)")
