import { ASTEngine } from "../../../src/ast/engine"
import * as fs from "node:fs"
const f = process.argv[2]!
const content = fs.readFileSync(f, "utf8")
const out:any = await ASTEngine.parseFile(f, content)
const errs:any[] = []
const walk=(n:any)=>{ if(!n) return; if(n.type==="ERROR"||n.isError||n.type==="MISSING"||n.isMissing) errs.push({t:n.type, s:n.startPosition, e:n.endPosition, txt:String(n.text??"").slice(0,40)}); const kids=n.children??n.namedChildren??[]; for(const c of kids) walk(c) }
walk(out?.tree?.rootNode)
console.log("symbols",out.symbols?.length,"errs",errs.length, JSON.stringify(errs.slice(0,8)))
