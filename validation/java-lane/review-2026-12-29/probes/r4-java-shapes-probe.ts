/**
 * r4-java-shapes-probe.ts — inventory of what the two-plane extractor emits for Java
 * constructs that cross languages. Each label prints maybe-fact-list; empty = gap.
 */
import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const { extractBridgeFacts } = await import(join(ROOT, "src/ast/bridge-extract.ts"))

async function facts(path: string, content: string) {
  const parsed: any = await ASTEngine.parseTree(path, content)
  return extractBridgeFacts({ language: parsed.language, filePath: path, content, tree: parsed.tree.rootNode })
}
const show = async (label: string, path: string, content: string) => {
  const fs = await facts(path, content)
  console.log(`\n== ${label} (${fs.length})`)
  for (const f of fs) console.log(`   ${f.mechanism}/${f.role} key=${JSON.stringify(f.contractKey)} from=${f.from?.kind}:${f.from?.name} to=${f.to?.kind}:${f.to?.name} witness=${String(f.witness ?? "").slice(0, 70)}`)
}

// A. Spring controller
await show("Spring controller", "src/main/java/com/acme/Ctrl.java", `package com.acme;
@RestController
@RequestMapping("/api")
public class Ctrl {
  @GetMapping("/orders/{id}")
  public String get(@PathVariable String id) { return id; }
}
`)
// B. JAX-RS resource
await show("JAX-RS resource", "src/main/java/com/acme/Res.java", `package com.acme;
@Path("/root")
public class Res {
  @GET
  @Path("/items/{id}")
  public String item(@PathParam("id") String id) { return id; }
}
`)
// C. JNA interface
await show("JNA interface (com.sun.jna)", "src/main/java/com/acme/LibC.java", `package com.acme;
import com.sun.jna.Library;
import com.sun.jna.Native;
public interface LibC extends Library {
  LibC INSTANCE = Native.load("c", LibC.class);
  int getpid();
  int add(int a, int b);
}
`)
// D. JNI native method
await show("JNI native", "src/main/java/com/acme/NativeMath.java", `package com.acme;
public class NativeMath {
  static { System.loadLibrary("orders"); }
  public static native int addNumbers(int a, int b);
}
`)
// E. ProcessBuilder / Runtime.exec
await show("ProcessBuilder subprocess", "src/main/java/com/acme/Tool.java", `package com.acme;
public class Tool {
  void run() throws Exception {
    new ProcessBuilder("python3", "scripts/tool.py").start();
  }
}
`)
// F. Runtime.exec
await show("Runtime.exec subprocess", "src/main/java/com/acme/Tool2.java", `package com.acme;
public class Tool2 {
  void run() throws Exception {
    Runtime.getRuntime().exec("python3 scripts/tool.py");
  }
}
`)
// G. Kafka producer
await show("Kafka producer (KafkaTemplate.send)", "src/main/java/com/acme/OrderProducer.java", `package com.acme;
public class OrderProducer {
  public void send(String payload) { kafkaTemplate.send("orders", payload); }
}
`)
// H. Kafka consumer
await show("Kafka consumer @KafkaListener", "src/main/java/com/acme/OrderConsumer.java", `package com.acme;
public class OrderConsumer {
  @KafkaListener(topics = "orders")
  public void onOrder(String msg) {}
}
`)
// I. Rabbit producer
await show("RabbitMQ convertAndSend", "src/main/java/com/acme/RabbitProd.java", `package com.acme;
public class RabbitProd {
  public void send(String m) { rabbitTemplate.convertAndSend("orders.exchange", "orders.routing", m); }
}
`)
// J. JMS producer
await show("JMS template send", "src/main/java/com/acme/JmsProd.java", `package com.acme;
public class JmsProd {
  public void send(String m) { jmsTemplate.send("orders.queue", session -> session.createTextMessage(m)); }
}
`)
// K. Java HTTP clients
await show("RestTemplate client", "src/main/java/com/acme/Client.java", `package com.acme;
import org.springframework.web.client.RestTemplate;
public class Client {
  void load() { new RestTemplate().getForObject("http://localhost:8080/api/orders/5", String.class); }
}
`)
await show("WebClient client", "src/main/java/com/acme/Client2.java", `package com.acme;
public class Client2 {
  void load() { webClient.get().uri("/api/orders/5").retrieve().bodyToMono(String.class); }
}
`)
await show("OkHttp client", "src/main/java/com/acme/Client3.java", `package com.acme;
public class Client3 {
  void load() throws Exception {
    Request req = new Request.Builder().url("http://localhost:8080/api/orders/5").build();
    client.newCall(req).execute();
  }
}
`)
await show("java.net.http.HttpClient", "src/main/java/com/acme/Client4.java", `package com.acme;
public class Client4 {
  void load() throws Exception {
    HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("http://localhost:8080/api/orders/5")).build(), BodyHandlers.ofString());
  }
}
`)
// L. Flutter platform channel
await show("Flutter MethodChannel handler", "src/main/java/com/acme/Channel.java", `package com.acme;
public class Channel {
  void setup() {
    MethodChannel channel = new MethodChannel(messenger, "com.example/app");
    channel.setMethodCallHandler((call, result) -> {
      if (call.method.equals("getUser")) { result.success("x"); }
    });
  }
}
`)
// M. Import facts (JVM dotted)
await show("Java dotted import", "src/main/java/com/acme/Service.java", `package com.acme;
import com.other.Helper;
public class Service { Helper h; }
`)
// N. Generated code banner
await show("protoc-generated Java banner", "proto-out/GreeterOuter.java", `// Generated by the protocol buffer compiler.  DO NOT EDIT!
// source: proto/greeter.proto
package acme;
public final class GreeterOuter { }
`)
// O. gRPC stub call / impl
await show("gRPC stub call", "src/main/java/com/acme/App.java", `package com.acme;
public class App {
  public static void main(String[] a) throws Exception {
    ManagedChannel ch = ManagedChannelBuilder.forAddress("localhost", 50051).usePlaintext().build();
    GreeterGrpc.newBlockingStub(ch).sayHello(req);
  }
}
`)
await show("gRPC service impl", "src/main/java/com/acme/GreeterImpl.java", `package com.acme;
public class GreeterImpl extends GreeterGrpc.GreeterImplBase {
  @Override
  public void sayHello(HelloRequest req, StreamObserver<HelloReply> resp) { resp.onNext(reply); }
}
`)
// P. Android / JVM resource config contracts: e.g. @Value("${...}")? skip
