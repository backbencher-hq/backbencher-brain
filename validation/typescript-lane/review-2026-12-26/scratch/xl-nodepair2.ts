import { extractBridgeFacts } from "../../../../src/ast/bridge-extract"
import { ASTEngine } from "../../../../src/ast/engine"
const ts = await ASTEngine.parseTree("native/addon.ts", `const addon = require('./addon.node')\nexport function callAddon(x: number): number { return addon.addon(x) }\n`)
const tf = extractBridgeFacts({ language: "typescript", filePath: "native/addon.ts", content: "", tree: ts.tree.rootNode })
const c = await ASTEngine.parseTree("native/addon.c", `int addon(int x) { return x; }\n`)
const cf = extractBridgeFacts({ language: "c", filePath: "native/addon.c", content: "", tree: c.tree.rootNode })
const { pairBridgeFacts } = await import("../../../../src/ast/bridge-contract")
const facts = [...tf.map((f:any,i:number)=>({id:"t"+i, fact:f, language:"typescript"})), ...cf.map((f:any,i:number)=>({id:"c"+i, fact:f, language:"c"}))]
console.log("TS:", tf.map((f:any)=>`${f.mechanism}/${f.role}/${f.contractKey}`))
console.log("C:", cf.map((f:any)=>`${f.mechanism}/${f.role}/${f.contractKey}`))
console.log("pairs:", pairBridgeFacts(facts as any).map((p:any)=>`${p.mechanism} ${p.defineFactId}-${p.requestFactId}`))
