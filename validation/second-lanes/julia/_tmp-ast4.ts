import { ASTEngine } from "../../../src/ast/engine"
import * as fs from "node:fs"
const f = process.argv[2]!
const content = fs.readFileSync(f, "utf8")
const out:any = await ASTEngine.parseFile(f, content)
console.log("symbols", out?.symbols?.length, "rels", out?.relationships?.length)
const lines = content.split("\n")
// print tree-sitter error nodes? just list symbol names with lines
for (const s of out.symbols) if ((s.name||"").includes(process.argv[3]??"")) console.log(s.name, s.kind, JSON.stringify(s.range))
