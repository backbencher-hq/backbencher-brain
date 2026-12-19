import { ASTEngine } from "../../../src/ast/engine"
import * as fs from "node:fs"
const f = process.argv[2]!
const out:any = await ASTEngine.parseFile(f, fs.readFileSync(f,"utf8"))
console.log(JSON.stringify(out.symbols[0], null, 1).slice(0,1200))
