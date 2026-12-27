import { ASTEngine } from "../../../../src/ast/engine"
const src = `export async function load() {
  const m = await import('./tool.py')
  const n = await import('some-pkg')
  return m
}
const addon = require('./addon.node')
addon.add(1,2)
`
const t: any = await ASTEngine.parseTree("dyn.ts", src)
function walk(n: any, d = 0) {
  if (["call_expression","import","arguments","member_expression","identifier","string","import_statement"].includes(n.type)) {
    console.log("  ".repeat(d) + n.type, JSON.stringify(String(n.text ?? "").slice(0, 60)))
  }
  for (let i = 0; i < n.namedChildCount; i++) { const c = n.namedChild(i); if (c) walk(c, d + 1) }
}
walk(t.tree.rootNode)
