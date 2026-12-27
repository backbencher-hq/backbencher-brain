import { extractBridgeFacts } from "../../../../src/ast/bridge-extract"
import { ASTEngine } from "../../../../src/ast/engine"
const ts = await ASTEngine.parseTree("src/addon.ts", `const addon = require('./addon.node')\nexport function add(a: number){ return addon.add(a) }\n`)
const tf = extractBridgeFacts({ language: "typescript", filePath: "src/addon.ts", content: "", tree: ts.tree.rootNode })
console.log("TS facts:", tf.map((f:any)=>`${f.mechanism}/${f.role}/${f.contractKey}/${f.from?.kind}:${f.from?.name}->${f.to?.kind}:${f.to?.name}`))
const c = await ASTEngine.parseTree("src/addon.c", `int add(int a){ return a }\n`)
const cf = extractBridgeFacts({ language: "c", filePath: "src/addon.c", content: "", tree: c.tree.rootNode })
console.log("C facts:", cf.map((f:any)=>`${f.mechanism}/${f.role}/${f.contractKey}/${f.from?.kind}:${f.from?.name}->${f.to?.kind}:${f.to?.name}`))
const { pairBridgeFacts } = await import("../../../../src/ast/bridge-contract")
const facts = [...tf.map((f:any,i:number)=>({id:"t"+i, fact:f, language:"typescript"})), ...cf.map((f:any,i:number)=>({id:"c"+i, fact:f, language:"c"}))]
const pairs = pairBridgeFacts(facts as any)
console.log("pairs:", pairs.map((p:any)=>`${p.mechanism} ${p.defineFactId}-${p.requestFactId}`))
