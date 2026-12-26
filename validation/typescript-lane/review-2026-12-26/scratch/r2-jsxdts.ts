import * as fs from "fs"
import { run } from "./probe"
const src = fs.readFileSync(process.env.HOME + "/bb_tests/repositories/vue-core/packages/vue/jsx.d.ts", "utf8")
const { res } = await run(src, "packages/vue/jsx.d.ts")
console.log("EXPORTS:", res.relationships.filter((r:any)=>r.type==="exports").map((r:any)=>`${r.source}->${r.target}`))
console.log("SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}${s.ownerName?"@"+s.ownerName:""}`).join(", "))
