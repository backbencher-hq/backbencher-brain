import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { deriveSpringRoutesInText, deriveJaxRsRoutesInText } = await import(join(ROOT, "src/ast/cross-language-bridges.ts"))
const cases: Array<[string, string]> = [
  ["produces only", `@RestController
public class C {
  @GetMapping(produces = "application/json")
  public String x() { return ""; }
}
`],
  ["array", `@RestController
public class C {
  @GetMapping({"/a", "/b"})
  public String ab() { return ""; }
}
`],
  ["array class prefix", `@RestController
@RequestMapping({"/api", "/v2"})
public class C {
  @GetMapping("/x")
  public String x() { return ""; }
}
`],
  ["FeignClient", `@FeignClient(name = "orders")
public interface OrderClient {
  @GetMapping("/orders/{id}")
  String getOrder();
}
`],
  ["HttpExchange", `@HttpExchange(url = "/api")
public interface Client {
  @GetExchange("/orders/{id}")
  String getOrder();
}
`],
]
for (const [label, src] of cases) {
  console.log(`\n== ${label}`)
  console.log("  spring:", JSON.stringify(deriveSpringRoutesInText(src)))
  console.log("  jaxrs :", JSON.stringify(deriveJaxRsRoutesInText(src)))
}
