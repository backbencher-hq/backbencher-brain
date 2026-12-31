import * as fs from "fs"
import { run } from "./probe"
const src = fs.readFileSync("validation/m14/fixtures/typescript/type-usage-graph.ts", "utf8")
const { res } = await run(src, "t.ts")
console.log("symbols:", res.symbols.map((s:any)=>`${s.kind}:${s.name}`).join(","))
console.log("local in symbols:", res.symbols.some((s:any)=>s.name==="local"))
for (const r of res.relationships as any[]) if (r.type==="references" && /String|Baz/.test(r.target)) console.log("  ", r.type, JSON.stringify(r.source), "->", r.target, JSON.stringify(r.metadata))
