// PROBE THE GRAMMAR before writing any reader. Scala's win came from doing this first: its
// type_parameters is a flat list with bounds as SIBLINGS, so a naive reader published `AnyRef`
// as a parameter. Swift must be measured, not assumed.
import { getParser } from "../../../src/ast/engine"
import { readFileSync } from "node:fs"
import * as path from "node:path"
await getParser("swift")
const p: any = await getParser("swift")
const src = readFileSync(path.join(process.cwd(), ".swtmp/gp.swift"), "utf8")
const tree = p.parse(src)
function dump(n: any, d: number) {
  const f = n.childForFieldName ? "" : ""
  console.log(`${"  ".repeat(d)}${n.type}${n.childCount === 0 ? ` text="${n.text}"` : ""}`)
  for (let i = 0; i < n.namedChildCount; i++) { const c = n.namedChild(i); if (c) dump(c, d + 1) }
}
dump(tree.rootNode, 0)
