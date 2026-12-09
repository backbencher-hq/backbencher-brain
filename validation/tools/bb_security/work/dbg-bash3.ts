import { matchSymbol } from "../../../../src/intelligence/security/rebuild/matcher"
import { specForLanguage } from "../../../../src/intelligence/security/rebuild/specs/index"
const spec = specForLanguage("bash")!
const src = `probe_out() {\n  local attempt=1\n  sleep $((attempt * 2))\n  attempt=$((attempt + 1))\n}\n`
const m: any = matchSymbol(spec, src, {})
console.log("sinks:", m.sinks.map((s:any)=>`${s.ruleId} text=${JSON.stringify(s.text)}`))
console.log("sources:", m.sources.map((s:any)=>`${s.ruleId} text=${JSON.stringify(s.text)}`))
process.exit(0)
