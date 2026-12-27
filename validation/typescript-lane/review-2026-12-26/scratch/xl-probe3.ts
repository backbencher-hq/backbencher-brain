import { extractBridgeFacts } from "../../../../src/ast/bridge-extract"
import { ASTEngine } from "../../../../src/ast/engine"
async function facts(name: string, src: string, filePath = "src/a.ts") {
  const t: any = await ASTEngine.parseTree(filePath, src)
  const f = extractBridgeFacts({ language: "typescript", filePath, content: src, tree: t.tree.rootNode })
  console.log("==", name, JSON.stringify(f.map((x: any) => ({ m: x.mechanism, r: x.role, k: x.contractKey, from: x.from?.name, to: x.to?.name, cert: x.certainty }))))
}
await facts("napi .node require", `const addon = require('./addon.node')\nexport function add(a:number){ return addon.add(a) }`, "src/addon.ts")
await facts("napi .node import", `import addon from './native/addon.node'\nexport const x = addon`, "src/addon.ts")
await facts("comment only", `// require('./addon.node')\nexport const x = 1`, "src/addon.ts")
