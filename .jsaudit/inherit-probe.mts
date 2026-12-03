import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
import { buildOwnerProjectPools, ownerChannelVerdict } from "../script/m14/owner-channel"

const src = `class Base { queueTask() { return 1 } }
class Derived extends Base { run() { return this.queueTask() } }`
const parser = await getParser("javascript"); const a = new RealJavaScriptAnalyzer()
const res:any = a.analyze(parser.parse(src).rootNode, src, "src/x.js", undefined)

console.log("superTypes on any symbol?")
for (const s of res.symbols) console.log("  ", s.kind, s.name, "superTypes=", JSON.stringify((s as any).superTypes ?? (s as any).metadata?.superTypes ?? null))

const recs = (res.symbols as any[]).map(s => ({
  file: "src/x.js", name: s.name, kind: s.kind, line: s.range.startLine, endLine: s.range.endLine,
  ownerName: s.ownerName ?? s.scope ?? null,
  superTypes: (s.superTypes ?? s.metadata?.superTypes ?? []) as string[],
}))
const pools = buildOwnerProjectPools(recs)
console.log("superTypesByKey size =", pools.superTypesByKey.size)
const v = ownerChannelVerdict(pools, { type:"calls", target:"queueTask", owner:"Derived", srcFile:"src/x.js", line:2 })
console.log("CONTROL-PLANT verdict:", JSON.stringify(v), "(must be resolved/\"inherited\" IF the class carries super_types)")
