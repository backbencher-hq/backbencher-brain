import { readFileSync } from "node:fs"
import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
const F = "/home/ishaq2321/bb_tests/repositories/bootstrap/js/dist/modal.js"
const src = readFileSync(F, "utf8")
const parser = await getParser("javascript"); const a = new RealJavaScriptAnalyzer()
const res:any = a.analyze(parser.parse(src).rootNode, src, F, undefined)
const cls = (res.symbols as any[]).filter(s=>s.kind==="class")
console.log("classes:", cls.map(c=>c.name).join(", "))
console.log("ANY class carrying superTypes:", cls.filter(c=>(c.superTypes??c.metadata?.superTypes??[]).length>0).length, "of", cls.length)
console.log("extends edges:", (res.relationships as any[]).filter(r=>r.type==="extends").map(r=>r.source+"->"+r.target).join(", "))
const q = (res.relationships as any[]).filter(r=>r.target==="_queueCallback")
console.log("_queueCallback caller rows:", q.map(r=>JSON.stringify({owner:r.metadata?.owner, bindReason:r.metadata?.bindReason, line:r.metadata?.line})).join("\n  "))
