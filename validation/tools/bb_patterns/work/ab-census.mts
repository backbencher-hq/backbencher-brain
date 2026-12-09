// A/B the two engine revisions on ONE frozen index.
process.env.BB_NO_AUTO_REFRESH = "1"
import { writeFileSync } from "node:fs"
const mod = process.argv[2]!
const out = process.argv[3]!
const { detectOrphans } = await import(mod)
const { BrainDatabase } = await import("../../../../src/brain/database")
const rep = await detectOrphans("7baab08fedaf7aa67a927f3908243a282e890c15" as any, { minConfidence: 0, maxResults: 100000 })
writeFileSync(out, JSON.stringify({ findings: rep.findings.map((f:any)=>({rule:f.rule,file:f.location.file,line:f.location.line,symbol:f.location.symbol??null,confidence:f.confidence,loc:f.linesOfCode??0})), summary: rep.summary, suppressed: rep.summary.suppressedByReason }, null, 1))
console.log("census", rep.summary.total)
BrainDatabase.closeAll()
