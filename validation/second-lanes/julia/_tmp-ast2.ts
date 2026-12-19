import { ASTEngine } from "../../../src/ast/engine"
import * as fs from "node:fs"
const f = process.argv[2]
const content = fs.readFileSync(f, "utf8")
const out:any = await ASTEngine.parseFile(f, content)
console.log(JSON.stringify((out?.symbols??[]).map((s:any)=>({n:s.name,k:s.kind,l:s.lineStart??s.line})), null, 0).slice(0,3000))
