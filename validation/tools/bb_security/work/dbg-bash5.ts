import { matchSymbol } from "../../../../src/intelligence/security/rebuild/matcher"
import { specForLanguage } from "../../../../src/intelligence/security/rebuild/specs/index"
const spec = specForLanguage("bash")!
const src = `f() {\n  local o\n  local t=$1\n  o=$(cat $t)\n  echo $o\n}\n`
const m: any = matchSymbol(spec, src, {})
console.log("sources:", m.sources.map((s:any)=>`${s.ruleId} [${s.charStart},${s.charEnd}) ${JSON.stringify(s.text)}`))
console.log("sinks:", m.sinks.map((s:any)=>`${s.ruleId} [${s.charStart},${s.charEnd}) callEnd=${s.callEnd}`))
process.exit(0)
