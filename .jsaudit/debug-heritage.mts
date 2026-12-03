import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
import { buildOwnerProjectPools, ownerChannelVerdict } from "../script/m14/owner-channel"

const src = `class Base { queueTask() { return 1 } }
class Derived extends Base { run() { return this.queueTask() } }`
const parser = await getParser("javascript"); const a = new RealJavaScriptAnalyzer()
const res:any = a.analyze(parser.parse(src).rootNode, src, "src/x.js", undefined)
const rels = res.relationships as any[]

// mimic the census EXACTLY
const h = new Map<string,string[]>()
for (const r of rels) if (r.type === "extends" && r.source) {
  const list = h.get(String(r.source)) ?? (h.set(String(r.source),[]), h.get(String(r.source))!)
  list.push(String(r.target))
}
console.log("heritage map:", JSON.stringify([...h]))
const recs = (res.symbols as any[]).map(s=>({file:"src/x.js",name:s.name,kind:s.kind,line:s.range.startLine,endLine:s.range.endLine,ownerName:s.ownerName??s.scope??null,superTypes:[] as string[]}))
const planted = recs.map(r=>({...r, superTypes: h.get(r.name) ?? []}))
console.log("planted superTypes:", JSON.stringify(planted.map(p=>[p.name,p.superTypes])))
const ps = buildOwnerProjectPools(recs), pp = buildOwnerProjectPools(planted)
console.log("superTypesByKey shipped:", ps.superTypesByKey.size, " planted:", pp.superTypesByKey.size)
const arg = {type:"calls", target:"queueTask", owner:"Derived", srcFile:"src/x.js", line:2}
console.log("shipped:", JSON.stringify(ownerChannelVerdict(ps,arg)))
console.log("planted:", JSON.stringify(ownerChannelVerdict(pp,arg)))
