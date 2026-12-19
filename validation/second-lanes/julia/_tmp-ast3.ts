import { ASTEngine } from "../../../src/ast/engine"
import * as fs from "node:fs"
const f = process.argv[2]!
const content = fs.readFileSync(f, "utf8")
const out:any = await ASTEngine.parseFile(f, content)
console.log("symbols", out?.symbols?.length, "rels", out?.relationships?.length)
const names = new Set((out?.symbols??[]).map((s:any)=>s.name))
for (const n of process.argv.slice(3)) console.log(n, names.has(n))
if (process.argv[3]==="-list") for (const s of out.symbols) console.log(s.name, JSON.stringify(s.range))
