// Does RAISING maxDepth actually add dependents? If it does not, flagging
// truncated:true is crying wolf — a different failure from under-reporting.
import { join } from "node:path"
const ROOT = process.cwd(); process.env.BB_NO_AUTO_REFRESH="1"; process.env.BB_DATA_DIR=ROOT+"/.bbdata-readonly"
const { graphTraversal } = await import(join(ROOT,"src/intelligence/graph/graph-engine"))
const P="4c7590f1cba319aac298a50453c0ec440f2dc857"
const REL=["calls","instantiates","extends","implements"]
for (const sym of ["String","get","NewBoolParameter","NewWiFi"]) {
  const sizes:number[]=[]; let capped:any[]=[]
  for (const md of [3,4,5,6,8,12]) {
    const r:any = await graphTraversal(P, sym, {direction:"callers",maxDepth:md,relationshipTypes:REL,timeBudgetMs:0})
    sizes.push(new Set((r.callers??[]).map((e:any)=>e.from)).size)
    capped.push(r.summary?.depthCapped)
  }
  const grows = sizes[sizes.length-1]! > sizes[2]!
  console.log(sym.padEnd(16),"distinct by maxDepth[3,4,5,6,8,12] =",JSON.stringify(sizes),"depthCapped=",JSON.stringify(capped),"GROWS PAST 5 =",grows)
}
