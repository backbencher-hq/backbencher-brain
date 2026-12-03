import { getParser } from "../src/ast/engine"
import { RealJavaScriptAnalyzer } from "../src/ast/real-javascript-analyzer"
import { buildOwnerProjectPools, ownerChannelVerdict } from "../script/m14/owner-channel"

const src = `class Base { queueTask() { return 1 } }
class Derived extends Base { run() { return this.queueTask() } }`
const parser = await getParser("javascript"); const a = new RealJavaScriptAnalyzer()
const res:any = a.analyze(parser.parse(src).rootNode, src, "src/x.js", undefined)

const mk = (withHeritage: boolean) => {
  const recs = (res.symbols as any[]).map(s => ({
    file: "src/x.js", name: s.name, kind: s.kind, line: s.range.startLine, endLine: s.range.endLine,
    ownerName: s.ownerName ?? s.scope ?? null,
    superTypes: withHeritage && s.name === "Derived" ? ["Base"] : [],
  }))
  const pools = buildOwnerProjectPools(recs)
  return ownerChannelVerdict(pools, { type:"calls", target:"queueTask", owner:"Derived", srcFile:"src/x.js", line:2 })
}
const asShipped = mk(false)
const planted   = mk(true)
console.log("AS SHIPPED (analyzer emits no superTypes):", JSON.stringify(asShipped))
console.log("PLANTED     (Derived.superTypes=['Base']):", JSON.stringify(planted))
console.log()
console.log(planted.outcome === "resolved" && asShipped.outcome !== "resolved"
  ? "CONTROL FIRES: the missing superTypes is the ONLY thing between this row and a resolution."
  : "CONTROL DID NOT FIRE — the hypothesis is wrong.")
