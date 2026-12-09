import { matchSymbol } from "../../../../src/intelligence/security/rebuild/matcher"
import { extractAssignments, evaluateSinkFlow, isSourceInsideSinkArgument, isSelfPair } from "../../../../src/intelligence/security/rebuild/flow"
import { specForLanguage } from "../../../../src/intelligence/security/rebuild/specs/index"
const spec = specForLanguage("bash")!
const src = `f() {\n  local o\n  local t=$1\n  o=$(cat $t)\n  echo $o\n}\n`
const m: any = matchSymbol(spec, src, {})
const assigns = extractAssignments(m as any)
console.log("assignments:", assigns.map((a:any)=>`${a.variable} = ${a.expression}`))
for (const sink of m.sinks) {
  console.log(`\nsink ${sink.ruleId}:`)
  for (const s of m.sources) {
    console.log(`  src ${s.ruleId}: inside=${isSourceInsideSinkArgument(s,sink)} selfPair=${isSelfPair(s,sink)}`)
  }
  const d: any = evaluateSinkFlow(spec, m, sink, assigns, {})
  console.log("  decision:", d.accepted ? "ACCEPTED" : "rejected:" + d.rejection)
}
process.exit(0)
