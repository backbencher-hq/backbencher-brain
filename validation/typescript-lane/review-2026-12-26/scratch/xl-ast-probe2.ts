import { ASTEngine } from "../../../../src/ast/engine"
const src = `export { formatUser } from './util'\nexport * from './util2'\nexport { a as b } from './util3'\nimport def from './m'\n`
const t: any = await ASTEngine.parseTree("a.ts", src)
function walk(n: any, d = 0) {
  if (["export_statement","string","import_statement"].includes(n.type)) console.log("  ".repeat(d) + n.type, JSON.stringify(String(n.text ?? "").slice(0, 70)))
  for (let i = 0; i < n.namedChildCount; i++) { const c = n.namedChild(i); if (c) walk(c, d + 1) }
}
walk(t.tree.rootNode)
