import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const { extractBridgeFacts } = await import(join(ROOT, "src/ast/bridge-extract.ts"))
async function facts(path: string, content: string) {
  const parsed: any = await ASTEngine.parseTree(path, content)
  return extractBridgeFacts({ language: parsed.language, filePath: path, content, tree: parsed.tree.rootNode })
}
const cases: Array<[string, string]> = [
  ["@HttpExchange(value=/x, method=POST string)", `package com.acme;
@HttpExchange
public interface C {
  @HttpExchange(value = "/x", method = "POST")
  String post(String body);
}
`],
  ["@HttpExchange(url=/x, method=HttpMethod.POST enum)", `package com.acme;
public interface C {
  @HttpExchange(url = "/x", method = HttpMethod.POST)
  String post(String body);
}
`],
  ["@HttpExchange(method=POST, value=/x)", `package com.acme;
public interface C {
  @HttpExchange(method = "POST", value = "/x")
  String post(String body);
}
`],
  ["@RequestMapping array method {GET,POST}", `package com.acme;
@RestController
public class C {
  @RequestMapping(value = "/x", method = {RequestMethod.GET, RequestMethod.POST})
  public String x() { return ""; }
}
`],
]
for (const [label, src] of cases) {
  const fs = await facts("src/main/java/com/acme/C.java", src)
  console.log(`\n== ${label}`)
  for (const f of fs) console.log(`   ${f.mechanism}/${f.role} key=${JSON.stringify(f.contractKey)}`)
  if (fs.length === 0) console.log("   (none)")
}
