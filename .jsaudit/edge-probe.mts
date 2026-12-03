import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
import { buildOwnerProjectPools, ownerChannelVerdict } from "../script/m14/owner-channel"

// Reproduce bootstrap's ACTUAL shape: Modal extends BaseComponent, base in another file,
// and the extends target as the analyzer really spells it in bundled output.
const parser = await getParser("javascript"); const a = new RealJavaScriptAnalyzer()
const baseSrc = `export class BaseComponent { _queueCallback(cb) { return cb } }`
const derSrc  = `  class Modal extends BaseComponent { hide() { this._queueCallback(() => {}, 1) } }`
const rb:any = a.analyze(parser.parse(baseSrc).rootNode, baseSrc, "dist/base.js", undefined)
const rd:any = a.analyze(parser.parse(derSrc).rootNode,  derSrc,  "dist/modal.js", undefined)

const extendsRows = (rd.relationships??[]).filter((r:any)=>r.type==="extends")
console.log("extends target as emitted:", JSON.stringify(extendsRows.map((r:any)=>r.target)))

const recs:any[] = [
  ...(rb.symbols??[]).map((s:any)=>({file:"dist/base.js",name:s.name,kind:s.kind,line:s.range.startLine,endLine:s.range.endLine,ownerName:s.ownerName??s.scope??null,superTypes:[]})),
  ...(rd.symbols??[]).map((s:any)=>({file:"dist/modal.js",name:s.name,kind:s.kind,line:s.range.startLine,endLine:s.range.endLine,ownerName:s.ownerName??s.scope??null,superTypes:[]})),
]
const call = (rd.relationships??[]).find((r:any)=>r.type==="calls"&&r.target==="_queueCallback")
const line = call?.metadata?.line ?? null
const arg = {type:"calls",target:"_queueCallback",owner:String(call?.metadata?.owner),srcFile:"dist/modal.js",line}

for (const [label, supers] of [
  ["A shipped (no superTypes)", []],
  ["B planted from REAL extends target", extendsRows.map((r:any)=>String(r.target))],
  ["C planted with binding separator stripped", extendsRows.map((r:any)=>String(r.target).split("\u0000").pop())],
] as const) {
  const p = buildOwnerProjectPools(recs.map(r=>r.name==="Modal"?{...r,superTypes:[...supers] as string[]}:r))
  console.log(label.padEnd(45), JSON.stringify(ownerChannelVerdict(p,arg)))
}
console.log("\n\u2192 C is what the analyzer WOULD supply if it published heritage the way java/python do.")
