// Which lever recovers sessionError in the ENGINE? Test depth vs fan-out budget.
import { join } from "node:path"
const ROOT = process.cwd(); process.env.BB_NO_AUTO_REFRESH="1"; process.env.BB_DATA_DIR=ROOT+"/.bbdata-readonly"
const { graphTraversal } = await import(join(ROOT,"src/intelligence/graph/graph-engine"))
const P="4c7590f1cba319aac298a50453c0ec440f2dc857"
const SESS=`${P}:modules/ui/ui/main.js:sessionError:3065`
const REL=["calls","instantiates","extends","implements"]
for (const [md, cb] of [[5,50],[8,50],[8,200],[8,1000],[5,1000],[12,5000]] as Array<[number,number]>) {
  const r:any = await graphTraversal(P,"get",{direction:"callers",maxDepth:md,relationshipTypes:REL,timeBudgetMs:0,callerBudget:cb})
  const eng=new Set((r.callers??[]).map((e:any)=>e.from))
  console.log(`maxDepth=${String(md).padStart(2)} callerBudget=${String(cb).padStart(4)} distinct=${String(eng.size).padStart(3)} sessionError=${String(eng.has(SESS)).padEnd(5)} depthCapped=${String(r.summary?.depthCapped).padEnd(5)} budgetExhausted=${r.summary?.callerBudgetExhausted} reasons=${JSON.stringify(r.summary?.truncationReasons)}`)
}
