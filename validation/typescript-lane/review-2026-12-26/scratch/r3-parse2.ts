import * as fs from "fs"
import { run } from "./probe"
const f = process.env.HOME + "/bb_tests/repositories/vue-core/packages/compiler-core/__tests__/parse.spec.ts"
const src = fs.readFileSync(f, "utf8")
const { res } = await run(src, "packages/compiler-core/__tests__/parse.spec.ts")
const rels = res.relationships as any[]
console.log("text->TextNode:", JSON.stringify(rels.filter(r => r.source === "text" && r.target === "TextNode")))
console.log("text syms:", res.symbols.filter((s:any)=>s.name==="text").length, "text2:", res.symbols.filter((s:any)=>s.name==="text2").length)
