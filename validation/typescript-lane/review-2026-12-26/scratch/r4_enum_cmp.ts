import { run } from "./probe"
import * as fs from "fs"
const src = fs.readFileSync("validation/m14/fixtures/typescript/enum-receiver-owner.ts", "utf8")
const { res } = await run(src, "t.ts")
console.log("analyzer uses:", (res.relationships as any[]).filter(r=>r.type==="uses").map(r=>`${r.source}->${r.target}`).join(", "))
console.log("analyzer refs:", (res.relationships as any[]).filter(r=>r.type==="references").map(r=>`${r.source}->${r.target}`).join(", "))
