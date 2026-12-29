import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const { extractBridgeFacts } = await import(join(ROOT, "src/ast/bridge-extract.ts"))
async function facts(path: string, content: string) {
  const parsed: any = await ASTEngine.parseTree(path, content)
  return extractBridgeFacts({ language: parsed.language, filePath: path, content, tree: parsed.tree.rootNode })
}
const cases: Array<[string, string, string]> = [
  ["FeignClient with path=", "src/main/java/com/acme/OrderClient.java", `package com.acme;
@FeignClient(name = "orders", path = "/api")
public interface OrderClient {
  @GetMapping("/orders/{id}")
  String getOrder(@PathVariable("id") String id);
}
`],
  ["RequestMapping with method=POST", "src/main/java/com/acme/C.java", `package com.acme;
@RestController
public class C {
  @RequestMapping(value = "/b", method = RequestMethod.POST)
  public String b() { return ""; }
}
`],
  ["KafkaListener groupId first + topics array", "src/main/java/com/acme/K.java", `package com.acme;
public class K {
  @KafkaListener(groupId = "g", topics = {"orders", "payments"})
  public void on(String m) {}
}
`],
  ["RabbitListener queues", "src/main/java/com/acme/R.java", `package com.acme;
public class R {
  @RabbitListener(queues = "orders.q")
  public void on(String m) {}
}
`],
  ["JmsListener destination", "src/main/java/com/acme/J.java", `package com.acme;
public class J {
  @JmsListener(destination = "orders.queue")
  public void on(String m) {}
}
`],
  ["java.net.http client.send(HttpRequest...)", "src/main/java/com/acme/A.java", `package com.acme;
public class A {
  void go() throws Exception {
    HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("http://localhost:8080/api/orders/5")).build(), BodyHandlers.ofString());
  }
}
`],
  ["RestTemplate absolute URL", "src/main/java/com/acme/B.java", `package com.acme;
public class B {
  void go() { restTemplate.getForObject("http://localhost:8080/api/orders/5", String.class); }
}
`],
]
for (const [label, path, src] of cases) {
  const fs = await facts(path, src)
  console.log(`\n== ${label}`)
  for (const f of fs) console.log(`   ${f.mechanism}/${f.role} key=${JSON.stringify(f.contractKey)} from=${f.from?.name} to=${f.to?.name}`)
  if (fs.length === 0) console.log("   (none)")
}
