import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const { extractBridgeFacts } = await import(join(ROOT, "src/ast/bridge-extract.ts"))
const { pairBridgeFacts } = await import(join(ROOT, "src/ast/bridge-contract.ts"))
async function facts(path: string, content: string) {
  const parsed: any = await ASTEngine.parseTree(path, content)
  return extractBridgeFacts({ language: parsed.language, filePath: path, content, tree: parsed.tree.rootNode })
}
const proto = await facts("proto/hello.proto", `syntax = "proto3";
package hello.v1;
service Greeter { rpc SayHello (Req) returns (Resp); }
message Req { string a = 1; }
`)
const go = await facts("client.go", `package main
func main() { conn.Invoke(ctx, "/hello.v1.Greeter/SayHello", req, rep) }
`)
const rust = await facts("src/main.rs", `#[tonic::async_trait]
impl Greeter for GreeterService {
  async fn say_hello(&self, req: Request<Req>) -> Result<Response<Resp>, Status> { Ok(Response::new(Resp{})) }
}
`)
const rustClient = await facts("src/client.rs", `async fn go() { let mut c = GreeterClient::connect("http://x").await?; c.say_hello(req).await?; }
`)
const javaGen = await facts("proto-out/GreeterGrpc.java", `package com.acme;
public final class GreeterGrpc {
  private static final String SERVICE_NAME = "hello.v1.Greeter";
  private static final MethodDescriptor<Req, Resp> METHOD_SAY_HELLO = MethodDescriptor.newBuilder()
      .setFullMethodName(generateFullMethodName(SERVICE_NAME, "SayHello")).build();
}
`)
const all = [...proto, ...go, ...rust, ...rustClient, ...javaGen].map((f: any, i: number) => ({ id: `i${i}`, fact: f, language: f.sourceLanguage ?? null }))
console.log("facts:")
for (const f of [...proto, ...go, ...rust, ...rustClient, ...javaGen]) console.log(`  ${f.sourceLanguage} ${f.mechanism}/${f.role} ${f.contractKey} from=${f.from?.name} to=${f.to?.name}`)
console.log("links:", JSON.stringify(pairBridgeFacts(all).map((l: any) => `${l.mechanism} ${l.contractKey} ${l.defineLanguage}->${l.requestLanguage}`)))
