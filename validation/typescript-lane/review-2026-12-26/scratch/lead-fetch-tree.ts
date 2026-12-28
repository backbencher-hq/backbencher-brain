import { ASTEngine } from "../../../../src/ast/engine"
const src = `fetch('/api/p', { method: 'POST' })\nfetch('/api/q', { method: "PUT" })\naxios.post('/api/r')\n`
const t: any = await ASTEngine.parseTree("x.ts", src)
const walk = (n: any, d=0) => {
  if (["call_expression","arguments","object","pair","string","property_identifier","identifier"].includes(n.type)) {
    console.log("  ".repeat(d)+n.type, JSON.stringify(String(n.text).slice(0,40)))
  }
  for (let i=0;i<n.namedChildCount;i++) walk(n.namedChild(i), d+1)
}
walk(t.tree.rootNode)
