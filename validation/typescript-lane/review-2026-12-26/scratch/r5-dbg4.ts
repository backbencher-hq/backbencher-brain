import * as fs from "fs"
import { run } from "./probe"
const src = fs.readFileSync("validation/m14/fixtures/typescript/type-usage-graph.ts", "utf8")
const { res } = await run(src, "t.ts")
for (const r of res.relationships as any[]) if (r.type==="references"||r.type==="uses") console.log(r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), JSON.stringify(r.metadata))
