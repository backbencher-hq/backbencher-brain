import { matchSymbol } from "../../../../src/intelligence/security/rebuild/matcher"
import { specForLanguage } from "../../../../src/intelligence/security/rebuild/specs/index"
const src = `f() {\n  local x\necho "$(cat /tmp/x)"\n}\n`
const spec = specForLanguage("bash")!
const m: any = matchSymbol(spec, src, {})
console.log("masked:", JSON.stringify(m.masked))
console.log("sinks:", m.sinks.map((s:any)=>`${s.ruleId}@${s.charStart}:${s.charEnd} text=${JSON.stringify(s.text)}`))
console.log("sources:", m.sources.map((s:any)=>s.ruleId))
process.exit(0)
