import { join, resolve } from "node:path"
const ROOT = resolve(import.meta.dirname, "..", "..", "..", "..")
const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
const src = `package com.acme;
public final class GreeterGrpc {
  private GreeterGrpc() {}
  public static final String SERVICE_NAME = "hello.v1.Greeter";
  private static MethodDescriptor<Req, Resp> getSayHelloMethod() {
    return MethodDescriptor.<Req, Resp>newBuilder()
        .setFullMethodName(generateFullMethodName(SERVICE_NAME, "SayHello")).build();
  }
}
`
const p: any = await ASTEngine.parseTree("GreeterGrpc.java", src)
const walk = (n: any, d: number, max: { c: number }) => {
  if (max.c++ > 90) return
  console.log("  ".repeat(d) + n.type + " :: " + String(n.text ?? "").replace(/\n/g, "\\n").slice(0, 80))
  for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i), d + 1, max)
}
walk(p.tree.rootNode, 0, { c: 0 })
