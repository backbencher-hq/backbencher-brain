// verify-bridge-langs.mts — the second-lane bridge extractor gate.
//
// Parses per-language snippets with the real tree-sitter grammar (ASTEngine.parseTree),
// runs `extractBridgeFactsForLangs`, and asserts the expected mechanism/role facts are
// produced. Then asserts the NEGATIVE: a comment / string-only snippet that spells the
// same calls produces NO fact (AST nodes only, never a source-text scan).
//
// Every emitted fact is also checked against the contract's own `bridgeFactRefusal`
// (closed vocabulary, endpoint shape, contractKey on pairing mechanisms).
//
// Run: npx tsx script/xl/verify-bridge-langs.mts

import { extractBridgeFacts } from "../../src/ast/bridge-extract"
import { join, resolve } from "node:path"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"

const ROOT = resolve(import.meta.dirname, "..", "..")

let checks = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  checks++
  if (ok) console.log(`  ok: ${label}`)
  else {
    failures.push(detail ? `${label} — ${detail}` : label)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

interface LangCase {
  language: string
  file: string
  positive: string
  /** expected facts: [mechanism, role, endpoint-name substring] */
  expects: Array<{ mechanism: string; role: string; name?: string; contractKey?: string }>
  /** comment/string-only snippet that must yield NO fact */
  negative: string
}

const CASES: LangCase[] = [
  {
    language: "go",
    file: "sample.go",
    positive: `package main

import (
	"net/http"
	"os/exec"
)

//export AddNumbers
func AddNumbers(a int, b int) int { return a + b }

func handle(w http.ResponseWriter, r *http.Request) {}

func main() {
	http.HandleFunc("/api/users", handle)
	http.Get("http://example.com/api/profile")
	exec.Command("python3", "scripts/report.py")
}
`,
    expects: [
      { mechanism: "http-contract", role: "defines", name: "/api/users" },
      { mechanism: "http-contract", role: "requests", name: "/api/profile" },
      { mechanism: "ffi", role: "binds", name: "AddNumbers", contractKey: "AddNumbers" },
      { mechanism: "subprocess", role: "spawns", name: "scripts/report.py" },
    ],
    negative: `package main
// http.HandleFunc("/api/users", handle)
// exec.Command("python3", "scripts/report.py")
// //export AddNumbers
const s = "http.HandleFunc(\\"/api/users\\", handle)"
`,
  },
  {
    language: "swift",
    file: "Sample.swift",
    positive: `@_cdecl("add_numbers")
func addNumbers(a: Int32, b: Int32) -> Int32 { return a + b }

func load() {
    let url = URL(string: "http://example.com/api/users")!
    let task = URLSession.shared.dataTask(with: url) { d, r, e in }
    task.resume()
}
`,
    expects: [
      { mechanism: "ffi", role: "binds", name: "add_numbers", contractKey: "add_numbers" },
      { mechanism: "http-contract", role: "requests", name: "/api/users" },
    ],
    negative: `// @_cdecl("add_numbers")
// URL(string: "http://example.com/api/users")
let s = "@_cdecl(\\"add_numbers\\")"
`,
  },
  {
    language: "objective-c",
    file: "Sample.m",
    positive: `int add_numbers(int a, int b) { return a + b; }

void load() {
    NSURL *u = [NSURL URLWithString:@"http://example.com/api/items"];
    [[NSURLSession sharedSession] dataTaskWithURL:u];
}
`,
    expects: [
      { mechanism: "ffi", role: "binds", name: "add_numbers", contractKey: "add_numbers" },
      { mechanism: "http-contract", role: "requests", name: "/api/items" },
    ],
    negative: `// int add_numbers(int a, int b) { return a + b; }
// NSURL *u = [NSURL URLWithString:@"http://example.com/api/items"];
NSString *s = @"int add_numbers(int a) {}";
`,
  },
  {
    language: "julia",
    file: "sample.jl",
    positive: `ccall((:add_numbers, "libfoo"), Cint, (Cint, Cint), 1, 2)
run(\`python3 scripts/report.py\`)
`,
    expects: [
      { mechanism: "ffi", role: "binds", name: "add_numbers", contractKey: "add_numbers" },
      { mechanism: "subprocess", role: "spawns", name: "scripts/report.py" },
    ],
    negative: `# ccall((:add_numbers, "libfoo"), Cint, (Cint, Cint), 1, 2)
# run(\`python3 scripts/report.py\`)
s = "ccall((:add_numbers, \\"libfoo\\"))"
`,
  },
  {
    language: "php",
    file: "sample.php",
    positive: `<?php
$ffi = FFI::cdef("int add_numbers(int a, int b);", "libfoo.so");
$data = file_get_contents("http://example.com/api/users");
$client->get("/api/items");
`,
    expects: [
      { mechanism: "ffi", role: "binds", name: "add_numbers", contractKey: "add_numbers" },
      { mechanism: "http-contract", role: "requests", name: "/api/users" },
      { mechanism: "http-contract", role: "requests", name: "/api/items" },
    ],
    negative: `<?php
// FFI::cdef("int add_numbers(int a, int b);", "libfoo.so");
// file_get_contents("http://example.com/api/users");
$s = 'FFI::cdef("int add_numbers(int a);")';
`,
  },
  {
    language: "ruby",
    file: "sample.rb",
    positive: `require "net/http"
Net::HTTP.get(URI("http://example.com/api/users"))
system("python3 scripts/report.py")
module Lib
  extend FFI::Library
  attach_function :add_numbers, [:int, :int], :int
end
`,
    expects: [
      { mechanism: "http-contract", role: "requests", name: "/api/users" },
      { mechanism: "subprocess", role: "spawns", name: "scripts/report.py" },
      { mechanism: "ffi", role: "binds", name: "add_numbers", contractKey: "add_numbers" },
    ],
    negative: `# Net::HTTP.get(URI("http://example.com/api/users"))
# system("python3 scripts/report.py")
s = 'attach_function :add_numbers, [:int], :int'
`,
  },
  {
    language: "lua",
    file: "sample.lua",
    positive: `os.execute("python3 scripts/report.py")
local ffi = require("ffi")
ffi.cdef[[int add_numbers(int a, int b);]]
local lib = ffi.load("libfoo.so")
`,
    expects: [
      { mechanism: "subprocess", role: "spawns", name: "scripts/report.py" },
      { mechanism: "ffi", role: "binds", name: "add_numbers", contractKey: "add_numbers" },
    ],
    negative: `-- os.execute("python3 scripts/report.py")
-- ffi.cdef[[int add_numbers(int a, int b);]]
local s = "os.execute(\\"python3 scripts/report.py\\")"
`,
  },
  {
    language: "zig",
    file: "sample.zig",
    positive: `export fn add_numbers(a: c_int, b: c_int) c_int { return a + b; }

const c = @cImport({ @cInclude("stdio.h"); });

pub fn main() void {
    const child = std.process.Child.init(.{ "python3", "scripts/report.py" }, alloc);
}
`,
    expects: [
      { mechanism: "ffi", role: "binds", name: "add_numbers", contractKey: "add_numbers" },
      { mechanism: "ffi", role: "binds", name: "stdio.h", contractKey: "stdio.h" },
      { mechanism: "subprocess", role: "spawns", name: "scripts/report.py" },
    ],
    negative: `// export fn add_numbers(a: c_int) c_int
// std.process.Child.init(.{ "python3", "scripts/report.py" }, alloc)
const s = "export fn add_numbers(a: c_int) c_int";
`,
  },
  {
    language: "nim",
    file: "sample.nim",
    positive: `proc addNumbers(a: cint, b: cint): cint {.cdecl, exportc.} = a + b
let out = execCmd("python3 scripts/report.py")
`,
    expects: [
      { mechanism: "ffi", role: "binds", name: "addNumbers", contractKey: "addNumbers" },
      { mechanism: "subprocess", role: "spawns", name: "scripts/report.py" },
    ],
    negative: `# proc addNumbers(a: cint): cint {.cdecl, exportc.} = a
# execCmd("python3 scripts/report.py")
let s = "proc addNumbers(): cint {.cdecl, exportc.}"
`,
  },
  {
    language: "groovy",
    file: "sample.groovy",
    positive: `class App {
  def run() {
    def r = "python3 scripts/report.py".execute()
  }
}
`,
    expects: [{ mechanism: "subprocess", role: "spawns", name: "scripts/report.py" }],
    negative: `// "python3 scripts/report.py".execute()
def s = '"python3 scripts/report.py".execute()'
`,
  },
  {
    language: "scala",
    file: "Sample.scala",
    positive: `object App {
  def run(): Unit = {
    val p = new ProcessBuilder("python3", "scripts/report.py").start()
  }
}
`,
    expects: [{ mechanism: "subprocess", role: "spawns", name: "scripts/report.py" }],
    negative: `// new ProcessBuilder("python3", "scripts/report.py").start()
object App { val s = "new ProcessBuilder(\\"python3\\", \\"scripts/report.py\\").start()" }
`,
  },
  {
    language: "cpp",
    file: "sample.cpp",
    positive: `#include <cstdlib>
extern "C" int add_numbers(int a, int b) { return a + b; }
int main() { std::system("python3 scripts/report.py"); }
`,
    expects: [
      { mechanism: "ffi", role: "binds", name: "add_numbers", contractKey: "add_numbers" },
      { mechanism: "subprocess", role: "spawns", name: "scripts/report.py" },
    ],
    negative: `// extern "C" int add_numbers(int a, int b) {}
// std::system("python3 scripts/report.py")
const char *s = "std::system(\\"python3 scripts/report.py\\")";
`,
  },
  {
    language: "csharp",
    file: "Sample.cs",
    positive: `using System.Diagnostics;
using System.Runtime.InteropServices;
public class A {
  void Run() { Process.Start("python3", "scripts/report.py"); }
  [DllImport("native", EntryPoint = "c_hash")]
  public static extern int Hash(int x);
  [DllImport("native")]
  public static extern int add_numbers(int a);
}
`,
    expects: [
      { mechanism: "subprocess", role: "spawns", name: "scripts/report.py" },
      // RUST-W5-X-01: the ABI key is the EntryPoint, not the managed method name.
      // (The fact's from/to names are the managed method and the library; the ABI name is the key.)
      { mechanism: "ffi", role: "binds", contractKey: "c_hash" },
      { mechanism: "ffi", role: "binds", contractKey: "add_numbers" },
    ],
    negative: `using System.Diagnostics;
// Process.Start("python3", "scripts/report.py");
public class A { string s = "Process.Start(\\"python3\\", \\"scripts/report.py\\")"; }
`,
  },
]

async function main(): Promise<void> {
  const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
  const { extractBridgeFactsForLangs } = await import(join(ROOT, "src/ast/bridge-extract-langs.ts"))
  const { bridgeFactRefusal } = await import(join(ROOT, "src/ast/bridge-contract.ts"))

  // Delete the TREE once its facts are read. The parser is cached per language and must stay
  // alive (deleting it invalidates the cache and the next parse traps); the trees are what
  // accumulate: across 13 grammars the WASM Zone OOMs near process exit when ~26 trees are
  // retained. Releasing each tree after its extraction keeps the gate at a flat footprint.
  const runInProcess = async (file: string, language: string, content: string): Promise<any[]> => {
    const t: any = await ASTEngine.parseTree(file, content)
    const root = t.tree.rootNode
    // Rust's extractor is in the shared module (`bridge-extract.ts`), not this second-lane
    // module: the readiness matrix lives in one place and the gate must exercise the same
    // entry the engine calls (wave-3: Rust route-method and client-receiver defects were ungated).
    // JAVA-W4: the same is true for Java — its extractor (`extractJavaFacts`) lives in the
    // shared module, so the gate must call `extractBridgeFacts` for java as well; routing
    // it through `extractBridgeFactsForLangs` (which has no Java arm) returned [].
    // C# also has shared-module extractors (extractCSharpDllImport + subprocess); the
    // second-lane module has no C# DllImport arm, so route it through the same entry the
    // engine calls (wave-5: the EntryPoint ABI-key gate case needs the shared extractor).
    const facts = language === "rust" || language === "java" || language === "csharp"
      ? extractBridgeFacts({ language, filePath: file, content, tree: root })
      : extractBridgeFactsForLangs({ language, filePath: file, content, root })
    try { t.tree?.delete?.() } catch {}
    return facts
  }

  // The SWIFT grammar's WASM module traps in its teardown on Node 24 (process exits 133 AFTER
  // the parse and extraction are complete — measured: `npx tsx` on a 3-line Swift snippet
  // exits 133 with a "Fatal process out of memory: Zone" at shutdown; the same snippet on Node
  // 22 exits 0). Parse+extract Swift in a CHILD so the parent keeps a clean exit code; the
  // child writes its facts to a receipt file and the receipt is what this gate asserts on.
  const swiftChildDir = mkdtempSync(join(tmpdir(), "bb-bridge-swift-"))
  const runSwift = (file: string, language: string, content: string): any[] => {
    const contentFile = join(swiftChildDir, "input.json")
    const outFile = join(swiftChildDir, "receipt.json")
    const childScript = join(swiftChildDir, "child.mts")
    writeFileSync(contentFile, JSON.stringify({ file, language, content }))
    writeFileSync(childScript, `import { readFileSync, writeFileSync } from "node:fs"
import { ASTEngine } from ${JSON.stringify(join(ROOT, "src/ast/engine.ts"))}
import { extractBridgeFactsForLangs } from ${JSON.stringify(join(ROOT, "src/ast/bridge-extract-langs.ts"))}
const { file, language, content } = JSON.parse(readFileSync(${JSON.stringify(contentFile)}, "utf8"))
const t: any = await ASTEngine.parseTree(file, content)
const root = t.tree.rootNode
const facts = extractBridgeFactsForLangs({ language, filePath: file, content, root })
writeFileSync(${JSON.stringify(outFile)}, JSON.stringify(facts))
process.exit(0)
`)
    const r = spawnSync("npx", ["tsx", childScript], { cwd: ROOT, encoding: "utf8", timeout: 120_000 })
    try {
      return JSON.parse(readFileSync(outFile, "utf8"))
    } catch {
      // The child could not produce a receipt: surface its output as the diagnostic.
      throw new Error(`swift child failed: status=${r.status} signal=${r.signal} stderr=${(r.stderr ?? "").slice(-400)}`)
    }
  }
  const run = async (file: string, language: string, content: string): Promise<any[]> => {
    if (language === "swift") return runSwift(file, language, content)
    return runInProcess(file, language, content)
  }

  CASES.push({
    language: "java",
    file: "src/main/java/com/acme/Sample.java",
    positive: `package com.acme;
import org.springframework.kafka.annotation.KafkaListener;
import com.sun.jna.Library;
import com.sun.jna.Native;
public class Sample {
  @RestController
  @RequestMapping("/api")
  public static class Controller {
    @GetMapping("/orders/{id}")
    public String getOrder(String id) { return id; }
    @GetMapping("health")
    public String health() { return "ok"; }
  }
  @FeignClient(name = "orders", path = "/v1")
  public interface OrderClient {
    @GetMapping("/orders/{id}")
    String fetchOrder(@PathVariable("id") String id);
  }
  public interface LibC extends Library {
    LibC INSTANCE = Native.load("c", LibC.class);
    int getpid();
  }
  public static class NativeMath {
    public static native int addNumbers(int a, int b);
  }
  @KafkaListener(groupId = "g", topics = {"orders"})
  public void onOrder(String msg) {}
  public void run() throws Exception {
    new ProcessBuilder("python3", "scripts/tool.py").start();
    new RestTemplate().getForObject("http://localhost:8080/api/orders/5", String.class);
  }
}
`,
    expects: [
      { mechanism: "http-contract", role: "defines", name: "/api/orders/{}", contractKey: "GET /api/orders/{}" },
      { mechanism: "http-contract", role: "requests", name: "/v1/orders/{}", contractKey: "GET /v1/orders/{}" },
      { mechanism: "http-contract", role: "requests", name: "/api/orders/5", contractKey: "GET /api/orders/5" },
      { mechanism: "ffi", role: "binds", name: "getpid", contractKey: "getpid" },
      { mechanism: "ffi", role: "binds", name: "Java_com_acme_Sample_NativeMath_addNumbers" },
      { mechanism: "message-contract", role: "defines", name: "orders", contractKey: "orders" },
      { mechanism: "subprocess", role: "spawns", name: "scripts/tool.py" },
    ],
    negative: `package com.acme;
// @GetMapping("/api/orders/{id}") class C { }
// new ProcessBuilder("python3", "scripts/tool.py").start();
// new RestTemplate().getForObject("http://localhost:8080/api/orders/5", String.class);
// @KafkaListener(topics = "orders")
// public interface LibC extends Library { int getpid(); }
class Empty { String s = "@GetMapping(\\"/api/orders/{id}\\")"; }
`,
  })

  // JAVA-W4-X-01/X-01b: generated Java stubs. The gRPC `*Grpc.java` file carries the wire
  // route as literal `SERVICE_NAME` + `"SayHello"`; the generated-code edge comes from the
  // `@javax.annotation.Generated(comments = "Source: …")` annotation (a `// source:` banner
  // is not the only generator marker) and the `.java` banner convention.
  CASES.push({
    language: "java",
    file: "gen/com/acme/GreeterGrpc.java",
    positive: `package com.acme;
@javax.annotation.Generated(
    value = "by gRPC proto compiler (version 1.57.2)",
    comments = "Source: hello.proto")
public final class GreeterGrpc {
  public static final String SERVICE_NAME = "hello.v1.Greeter";
  private static MethodDescriptor<Req, Resp> getSayHelloMethod() {
    return MethodDescriptor.<Req, Resp>newBuilder()
        .setFullMethodName(generateFullMethodName(SERVICE_NAME, "SayHello")).build();
  }
}
`,
    expects: [
      { mechanism: "http-contract", role: "defines", name: "/hello.v1.Greeter/SayHello", contractKey: "POST /hello.v1.Greeter/SayHello" },
      { mechanism: "generated-code", role: "generates", name: "hello.proto", contractKey: "gen:hello.proto" },
    ],
    negative: `// @javax.annotation.Generated(comments = "Source: hello.proto")
// public static final String SERVICE_NAME = "hello.v1.Greeter";
// generateFullMethodName(SERVICE_NAME, "SayHello")
class Plain { String s = "@javax.annotation.Generated(comments = \"Source: hello.proto\")"; }
`,
  })
  CASES.push({
    language: "java",
    file: "src/main/java/com/acme/Mapper.java",
    positive: `package com.acme;
import org.springframework.kafka.annotation.KafkaListener;
public class Mapper {
  @KafkaListener(groupId = "g", topics = {"orders", "payments"})
  public void on(String m) {}
  @RabbitListener(queues = "orders.q")
  public void onQ(String m) {}
  @RequestMapping(value = "/b", method = RequestMethod.POST)
  public String post() { return ""; }
}
`,
    expects: [
      { mechanism: "message-contract", role: "defines", name: "orders", contractKey: "orders" },
      { mechanism: "message-contract", role: "defines", name: "payments", contractKey: "payments" },
      { mechanism: "message-contract", role: "defines", name: "orders.q", contractKey: "orders.q" },
      { mechanism: "http-contract", role: "defines", name: "/b", contractKey: "POST /b" },
    ],
    negative: `// @KafkaListener(groupId = "g", topics = {"orders", "payments"})
// @RabbitListener(queues = "orders.q")
// @RequestMapping(value = "/b", method = RequestMethod.POST)
class Plain { String s = "@KafkaListener(topics = \"orders\")"; }
`,
  })

  // JAVA-W5-X-16/X-17/X-18: annotation argument shapes the wave-4 reader got wrong —
  // `@FeignClient(value="orders")` (value is the service NAME alias, not a path prefix),
  // `@GetMapping(produces="application/json")` (a named non-path argument must not become
  // the route `/application/json`), a class-level ARRAY prefix (`@RequestMapping({"/api",
  // "/v2"})` mounts every method under each), and `@HttpExchange(method=…)` verbs.
  CASES.push({
    language: "java",
    file: "src/main/java/com/acme/RouteShapes.java",
    positive: `package com.acme;
@RestController
@RequestMapping({"/api", "/v2"})
public class RouteShapes {
  @GetMapping({"/a", "/b"})
  public String ab() { return ""; }
  @GetMapping(produces = "application/json")
  public String produceOnly() { return ""; }
  @RequestMapping(value = "/verbs", method = {RequestMethod.GET, RequestMethod.POST})
  public String verbs() { return ""; }
  @FeignClient(value = "orders")
  public interface OrderClient {
    @GetMapping("/orders/{id}")
    String getOrder(@PathVariable("id") String id);
  }
  @HttpExchange(url = "/api")
  public interface ExClient {
    @GetExchange(url = "/orders/{id}")
    String getOrder(String id);
    @PostExchange("/orders")
    String post(String body);
  }
}
`,
    expects: [
      { mechanism: "http-contract", role: "defines", name: "/api/a", contractKey: "GET /api/a" },
      { mechanism: "http-contract", role: "defines", name: "/v2/b", contractKey: "GET /v2/b" },
      { mechanism: "http-contract", role: "defines", name: "/v2/verbs", contractKey: "POST /v2/verbs" },
      { mechanism: "http-contract", role: "requests", name: "/orders/{}", contractKey: "GET /orders/{}" },
      { mechanism: "http-contract", role: "requests", name: "/api/orders/{}", contractKey: "GET /api/orders/{}" },
      { mechanism: "http-contract", role: "requests", name: "/api/orders", contractKey: "POST /api/orders" },
    ],
    negative: `// @RestController @RequestMapping("/api") class C { @GetMapping("/a") String a() { return ""; } }
// @FeignClient(name = "orders") public interface C { @GetMapping("/x") String x(); }
// @GetMapping(produces = "application/json")
class Plain { String s = "@GetMapping(\"/api/a\")"; }
`,
  })

  CASES.push({
    language: "rust",
    file: "src/main.rs",
    positive: `use crate::flags::Flag;\nmod flags;\n#[route("/a", post)]\nfn a() {}\n#[route("/b", method = "DELETE")]\nfn b() {}\nfn f() { let c = reqwest::Client::new(); c.get("http://x/api/users"); c.request(reqwest::Method::POST, "http://x/api/c"); }\n#[no_mangle]\npub extern "C" fn add(a: i32) -> i32 { a }\nfn g() { std::process::Command::new("python3").arg("scripts/run.py"); }\n#[tonic::async_trait]\nimpl Greeter for GreeterService { async fn say_hello(&self, r: Request<Req>) -> Result<Response<Resp>, Status> { todo!() } }\nasync fn call(c: &mut HelloClient<Channel>) { c.say_hello(Request::new(Req{})).await; }\n`,
    expects: [
      { mechanism: "http-contract", role: "defines", name: "/a", contractKey: "POST /a" },
      { mechanism: "http-contract", role: "defines", name: "/b", contractKey: "DELETE /b" },
      { mechanism: "http-contract", role: "requests", name: "/api/users" },
      { mechanism: "http-contract", role: "requests", name: "/api/c", contractKey: "POST /api/c" },
      { mechanism: "ffi", role: "binds", name: "add" },
      { mechanism: "subprocess", role: "spawns", name: "scripts/run.py" },
      { mechanism: "http-contract", role: "defines", name: "/Greeter/SayHello", contractKey: "POST /Greeter/SayHello" },
      { mechanism: "http-contract", role: "requests", name: "/Hello/SayHello", contractKey: "POST /Hello/SayHello" },
      // RUST-W6-X-01 (wave 6): Rust mod/use file graph emits import-path facts.
      { mechanism: "import-path", role: "imports", name: "src/flags.rs" },
    ],
    negative: `// #[route("/a", post)]\n// reqwest::get("http://x/api/users")\n// Command::new("python3").arg("scripts/run.py")\nfn none() { let s = "#[no_mangle] fn add() {}"; }\n// tonic\nimpl Display for Foo { fn fmt(&self) {} }\nfn db(c: &mut DbClient<Pool>) { c.query(); }\n`,
  })
  for (const c of CASES) {
    const facts = await run(c.file, c.language, c.positive)
    for (const exp of c.expects) {
      const hit = facts.find((f: any) =>
        f.mechanism === exp.mechanism && f.role === exp.role &&
        (exp.name === undefined || String(f.to?.name ?? "").includes(exp.name) || String(f.from?.name ?? "").includes(exp.name)) &&
        (exp.contractKey === undefined || f.contractKey === exp.contractKey),
      )
      check(`${c.language}: ${exp.mechanism}/${exp.role}${exp.name ? ` ${exp.name}` : ""} produced`, !!hit, JSON.stringify(facts.map((f: any) => `${f.mechanism}/${f.role}:${f.from?.name}->${f.to?.name}`)))
    }
    // Every fact the lane emits must satisfy the shared contract validator.
    const refused = facts.map((f: any) => [f, bridgeFactRefusal(f)] as const).filter(([, r]) => r !== null)
    check(`${c.language}: every fact passes bridgeFactRefusal`, refused.length === 0, JSON.stringify(refused))
    // Negative: comment/string-only snippet yields NO fact.
    const neg = await run(c.file, c.language, c.negative)
    check(`${c.language}: comment/string-only snippet yields NO fact`, neg.length === 0, JSON.stringify(neg.map((f: any) => `${f.mechanism}/${f.role}:${f.from?.name}->${f.to?.name}`)))
  }

  report()
  try { rmSync(swiftChildDir, { recursive: true, force: true }) } catch {}
}

function report(): void {
  console.log(`\n${checks - failures.length}/${checks} passed`)
  if (failures.length > 0) {
    console.log(`FAILURES:\n  ${failures.join("\n  ")}`)
    process.exit(1)
  }
  // Exit explicitly once the checks are reported: the parser cache keeps WASM memory
  // alive for the process lifetime and teardown is unnecessary for a gate (the other
  // gates in this directory exit the same way).
  process.exit(0)
}

await main()
