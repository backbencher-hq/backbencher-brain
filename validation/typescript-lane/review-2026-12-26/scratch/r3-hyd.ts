import * as fs from "fs"
import { run } from "./probe"
const f = process.env.HOME + "/bb_tests/repositories/vue-core/packages/runtime-core/__tests__/hydration.spec.ts"
const src = fs.readFileSync(f, "utf8")
const { res } = await run(src, "packages/runtime-core/__tests__/hydration.spec.ts")
const rels = res.relationships as any[]
const pick = (s: string, t: string) => rels.filter(r => r.source === s && r.target === t)
console.log("setup->toggle:", JSON.stringify(pick("setup","toggle")))
console.log("Comp->msg:", JSON.stringify(pick("Comp","msg")))
console.log("count->HTMLElement:", JSON.stringify(pick("count","HTMLElement")))
console.log("symbols toggle/count/setup:", res.symbols.filter((s:any)=>["toggle","count","setup","Comp"].includes(s.name)).map((s:any)=>`${s.kind}:${s.name}@${s.ownerName} L${s.range.startLine}`).join(" ; "))
