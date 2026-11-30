import { getParser } from "../../../src/ast/engine"
import { readFileSync } from "node:fs"
import * as path from "node:path"
const p: any = await getParser("swift")
const tree = p.parse(readFileSync(path.join(process.cwd(), ".swtmp/chain.swift"), "utf8"))
function find(n: any, out: any[]) { if (n.type === "computed_property") out.push(n); for (let i=0;i<n.namedChildCount;i++){const c=n.namedChild(i); if(c) find(c,out)} return out }
for (const cp of find(tree.rootNode, [])) {
  const st = cp.namedChildren?.find((c:any)=>c.type==="statements")
  const first = st?.namedChild(0)
  console.log(`computed body: top-level node type = ${first?.type}  text="${(first?.text??"").split("\n")[0].slice(0,44)}"`)
}
