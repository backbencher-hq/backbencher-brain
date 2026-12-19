import { ASTEngine } from "../../../src/ast/engine"
import * as fs from "node:fs"
const files = process.argv.slice(2)
for (const f of files) {
  const content = fs.readFileSync(f, "utf8")
  let out:any
  try { out = await ASTEngine.parseFile(f, content) } catch(e:any) { console.log(f, "PARSE THROW", e?.message?.slice(0,200)); continue }
  const syms=(out?.symbols??[])
  console.log("=== "+f, "symbols", syms.length, "rels", (out?.relationships??[]).length)
  const names = syms.map((s:any)=>s.name)
  for (const target of process.env.TARGETS?.split(",")??[]) {
    if (names.includes(target)) console.log("  HAS SYMBOL", target, syms.filter((s:any)=>s.name===target).map((s:any)=>s.lineStart??s.line??"?"))
  }
}
