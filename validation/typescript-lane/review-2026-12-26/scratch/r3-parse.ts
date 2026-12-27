import * as fs from "fs"
import { run } from "./probe"
const f = process.env.HOME + "/bb_tests/repositories/vue-core/packages/compiler-core/__tests__/parse.spec.ts"
const src = fs.readFileSync(f, "utf8")
const { res } = await run(src, "packages/compiler-core/__tests__/parse.spec.ts")
console.log("text syms:", res.symbols.filter((s:any)=>s.name==="text").map((s:any)=>`${s.kind}:${s.name} L${s.range.startLine}`).join(", "))
console.log("rels:", res.relationships.filter((r:any)=>r.source==="text").map((r:any)=>`${r.type}:${r.source}->${r.target} L${r.line_number}`).join(" | "))
