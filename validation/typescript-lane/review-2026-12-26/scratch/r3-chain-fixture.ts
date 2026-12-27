import * as fs from "fs"
import { run } from "./probe"
const src = fs.readFileSync("validation/m14/fixtures/typescript/chain-method-return-type.ts", "utf8")
const { res } = await run(src, "chain-method-return-type.ts")
for (const r of res.relationships) console.log(r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), "L"+r.line_number, JSON.stringify(r.metadata))
