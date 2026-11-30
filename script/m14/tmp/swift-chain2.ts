import { getParser } from "../../../src/ast/engine"
import { readFileSync } from "node:fs"
import * as path from "node:path"
const p: any = await getParser("swift")
const tree = p.parse(readFileSync(path.join(process.cwd(), ".swtmp/chain2.swift"), "utf8"))
function find(n: any, out: any[]) { if (n.type === "computed_property") out.push(n); for (let i=0;i<n.namedChildCount;i++){const c=n.namedChild(i); if(c) find(c,out)} return out }
function findChildByType(n: any, t: string): any {
  // mirrors the analyzer's helper: depth-first over named children
  for (let i=0;i<n.namedChildCount;i++){const c=n.namedChild(i); if(!c)continue; if(c.type===t) return c; const r=findChildByType(c,t); if(r) return r}
  return null
}
for (const cp of find(tree.rootNode, [])) {
  const st = cp.namedChildren?.find((c:any)=>c.type==="statements")
  const expr = st?.namedChild(0)
  console.log(`top=${expr?.type}`)
  console.log(`  outer first named child = ${expr?.namedChild(0)?.type}`)
  const si = findChildByType(expr, "simple_identifier")
  console.log(`  findChildByType(simple_identifier) -> "${si?.text}"  (capitalized? ${/^[A-Z]/.test(si?.text??"")})`)
}
