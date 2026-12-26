import * as fs from "fs"
import { run } from "./probe"
const src = fs.readFileSync("validation/m14/fixtures/typescript/function-overload-group-dedupe.ts", "utf8")
const { res } = await run(src, "function-overload-group-dedupe.ts")
console.log("SYMS:", res.symbols.map((s:any)=>`${s.kind}:${s.name}`).join(", "))
console.log("EXPORTS:", JSON.stringify(res.exports.map((e:any)=>e.name)))
for (const r of res.relationships) console.log(r.type, r.source, "->", r.target)
