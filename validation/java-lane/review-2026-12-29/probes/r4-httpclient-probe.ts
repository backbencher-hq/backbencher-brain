/**
 * r4-httpclient-probe.ts — Java HTTP-client shapes in the NEW plane and the LEGACY plane.
 */
import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const { extractBridgeFacts } = await import(join(ROOT, "src/ast/bridge-extract.ts"))
async function facts(path: string, content: string) {
  const parsed: any = await ASTEngine.parseTree(path, content)
  return extractBridgeFacts({ language: parsed.language, filePath: path, content, tree: parsed.tree.rootNode })
}
const cases: Array<[string, string]> = [
  ["RestTemplate relative path", `package com.acme;
import org.springframework.web.client.RestTemplate;
public class Client { void load() { new RestTemplate().getForObject("/api/orders/5", String.class); } }
`],
  ["RestTemplate absolute URL", `package com.acme;
import org.springframework.web.client.RestTemplate;
public class Client { void load() { restTemplate.getForObject("http://localhost:8080/api/orders/5", String.class); } }
`],
  ["RestTemplate field receiver", `package com.acme;
public class Client {
  private final RestTemplate restTemplate;
  void load() { restTemplate.getForObject("/api/orders/5", String.class); }
}
`],
  ["WebClient absolute URL", `package com.acme;
public class Client { void load() { webClient.get().uri("http://localhost:8080/api/orders/5").retrieve().bodyToMono(String.class); } }
`],
  ["WebClient relative uri", `package com.acme;
public class Client { void load() { webClient.get().uri("/api/orders/5").retrieve().bodyToMono(String.class); } }
`],
  ["WebClient bodyToMono chain w/ URI variable", `package com.acme;
public class Client { void load() { webClient.get().uri("/api/orders/{id}", 5).retrieve().bodyToMono(String.class); } }
`],
  ["OkHttp url builder", `package com.acme;
public class Client { void load() { Request req = new Request.Builder().url("http://localhost:8080/api/orders/5").build(); client.newCall(req).execute(); } }
`],
  ["OkHttp HttpUrl.parse", `package com.acme;
public class Client { void load() { HttpUrl u = HttpUrl.parse("http://localhost:8080/api/orders/5"); } }
`],
  ["java.net.http URI.create + send", `package com.acme;
public class Client { void load() { client.send(HttpRequest.newBuilder(URI.create("http://localhost:8080/api/orders/5")).build(), BodyHandlers.ofString()); } }
`],
  ["JAX-RS Client target", `package com.acme;
public class Client { void load() { client.target("http://localhost:8080/api/orders/5").request().get(String.class); } }
`],
]
for (const [label, src] of cases) {
  const fs = await facts("src/main/java/com/acme/Client.java", src)
  console.log(`\n== ${label}`)
  for (const f of fs) console.log(`   ${f.mechanism}/${f.role} key=${JSON.stringify(f.contractKey)} from=${f.from?.name} to=${f.to?.name} w=${String(f.witness ?? "").slice(0, 60)}`)
  if (fs.length === 0) console.log("   (none)")
}
