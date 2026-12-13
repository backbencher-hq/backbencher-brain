import { join } from "node:path"
const ROOT = process.cwd(); process.env.BB_NO_AUTO_REFRESH="1"; process.env.BB_DATA_DIR=ROOT+"/.bbdata-readonly"
const { graphTraversal } = await import(join(ROOT,"src/intelligence/graph/graph-engine"))
const P="4c7590f1cba319aac298a50453c0ec440f2dc857"
for (const sym of ["String","NewWiFi","parse"]) {
  const r:any = await graphTraversal(P, sym, {direction:"callers",maxDepth:5,relationshipTypes:["calls","instantiates","extends","implements"],timeBudgetMs:0})
  const d:Record<number,number>={}; for(const e of r.callers??[]) d[e.depth]=(d[e.depth]??0)+1
  console.log(sym.padEnd(12),"depthCapped=",String(r.summary?.depthCapped).padEnd(5),"maxDepthReached=",r.summary?.maxDepthReached,"hist=",JSON.stringify(d))
}
