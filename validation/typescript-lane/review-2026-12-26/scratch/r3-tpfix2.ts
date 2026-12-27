import * as fs from "fs"
import { run } from "./probe"
const src = fs.readFileSync("validation/m14/fixtures/typescript/type-param-constraint-receiver.ts", "utf8")
const { res } = await run(src, "type-param-constraint-receiver.ts")
for (const r of res.relationships.filter((x:any)=>x.type==="uses"||x.type==="calls")) console.log(r.type, r.source, "->", r.target, "L"+r.line_number, JSON.stringify(r.metadata))
