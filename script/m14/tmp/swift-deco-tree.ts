import { getParser } from "../../../src/ast/engine"
import { readFileSync } from "node:fs"
import * as path from "node:path"
await getParser("swift")
const p: any = await getParser("swift")
const tree = p.parse(readFileSync(path.join(process.cwd(), ".swtmp/deco.swift"), "utf8"))
function dump(n: any, d: number) {
  const t = n.childCount === 0 ? ` "${n.text}"` : ""
  console.log(`${"  ".repeat(d)}${n.type}${t}`)
  for (let i = 0; i < n.namedChildCount; i++) { const c = n.namedChild(i); if (c) dump(c, d + 1) }
}
dump(tree.rootNode, 0)
