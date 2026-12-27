import { extractBridgeFacts } from "../../../../src/ast/bridge-extract"
import { pairBridgeFacts } from "../../../../src/ast/bridge-contract"
import { ASTEngine } from "../../../../src/ast/engine"

// duplicate facts: imported twice and two fetch sites at the same path
const src = `import { a } from './x'\nimport { a } from './x'\nexport const f = () => fetch('/api/x')\n`
const t: any = await ASTEngine.parseTree("a.ts", src)
const facts = extractBridgeFacts({ language: "typescript", filePath: "a.ts", content: "", tree: t.tree.rootNode })
const keys = facts.map((f: any) => `${f.mechanism}|${f.role}|${f.contractKey}|${f.from?.name}|${f.to?.name}`)
console.log("duplicate facts?", keys.length !== new Set(keys).size, JSON.stringify(keys))

// same-family: TS and JS fetch the same route — must not pair
const ts = extractBridgeFacts({ language: "typescript", filePath: "a.ts", content: "", tree: (await ASTEngine.parseTree("a.ts", `fetch('/api/y')`)).tree.rootNode })
const js = extractBridgeFacts({ language: "javascript", filePath: "b.js", content: "", tree: (await ASTEngine.parseTree("b.js", `fetch('/api/y')`)).tree.rootNode })
const pairs = pairBridgeFacts([
  ...ts.map((f: any, i: number) => ({ id: `t${i}`, language: "typescript", fact: f })),
  ...js.map((f: any, i: number) => ({ id: `j${i}`, language: "javascript", fact: f })),
])
console.log("same-family ts/js pairs:", JSON.stringify(pairs))
