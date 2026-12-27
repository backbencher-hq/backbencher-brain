import { extractBridgeFacts } from "../../../../src/ast/bridge-extract"
import { ASTEngine } from "../../../../src/ast/engine"
const cs = `using System.Runtime.InteropServices;\npublic static class Interop {\n [DllImport("native", CallingConvention = CallingConvention.Cdecl)]\n public static extern int add_numbers(int a, int b);\n}\n`
const t: any = await ASTEngine.parseTree("native/Interop.cs", cs)
console.log("csharp:", JSON.stringify(extractBridgeFacts({ language: "csharp", filePath: "native/Interop.cs", content: cs, tree: t.tree.rootNode }).map((f:any)=>({m:f.mechanism,r:f.role,k:f.contractKey,from:f.from?.name,to:f.to?.name}))))
const c = `int add_numbers(int a, int b) { return a + b; }\n`
const t2: any = await ASTEngine.parseTree("native/native.c", c)
console.log("c:", JSON.stringify(extractBridgeFacts({ language: "c", filePath: "native/native.c", content: c, tree: t2.tree.rootNode }).map((f:any)=>({m:f.mechanism,r:f.role,k:f.contractKey,from:f.from?.name,to:f.to?.name}))))
