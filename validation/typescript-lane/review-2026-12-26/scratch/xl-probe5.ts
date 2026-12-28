import { extractBridgeFacts } from "../../../../src/ast/bridge-extract"
import { ASTEngine } from "../../../../src/ast/engine"
const t: any = await ASTEngine.parseTree("native/addon.ts", `const addon = require('./addon.node')\nexport function callAddon(x: number){ return addon.addon(x) }\n`)
console.log(JSON.stringify(extractBridgeFacts({ language: "typescript", filePath: "native/addon.ts", content: "", tree: t.tree.rootNode }).map((f:any)=>({m:f.mechanism,r:f.role,k:f.contractKey,l:f.line}))))
