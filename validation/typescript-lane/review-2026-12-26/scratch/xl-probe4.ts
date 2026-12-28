import { pairBridgeFacts } from "../../../../src/ast/bridge-contract"
import { extractBridgeFacts } from "../../../../src/ast/bridge-extract"
import { ASTEngine } from "../../../../src/ast/engine"
const ts = extractBridgeFacts({ language: "typescript", filePath: "src/addon.ts", content: "", tree: (await ASTEngine.parseTree("src/addon.ts", `const addon = require('./addon.node')\n`)).tree.rootNode })
const facts = [
  ...ts.map((f: any, i: number) => ({ id: `ts${i}`, language: "typescript", fact: f })),
  { id: "c1", language: "c", fact: { mechanism: "ffi", role: "binds", evidenceKind: "ast", certainty: "declared", from: { kind: "symbol", name: "addon", file: "src/addon.c" }, to: { kind: "external", name: "addon", file: "src/addon.c" }, contractKey: "addon" } },
] as any
console.log("pairs:", JSON.stringify(pairBridgeFacts(facts)))
