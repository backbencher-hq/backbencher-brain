import * as fs from "fs"
import { run } from "./probe"
const src = fs.readFileSync("validation/m14/fixtures/typescript/require-destructured-bindings.ts", "utf8")
const { res } = await run(src, "require-destructured-bindings.ts")
for (const r of res.relationships) console.log(r.type, JSON.stringify(r.source), "->", JSON.stringify(r.target), JSON.stringify(r.metadata))
