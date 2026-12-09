import { matchSymbol } from "../../../../src/intelligence/security/rebuild/matcher"
import { specForLanguage } from "../../../../src/intelligence/security/rebuild/specs/index"
const spec = specForLanguage("bash")!
const src = `HTTP=$(curl -s --noproxy '*' -o "$OUT" -w '%{http_code}' "http://h/b")\necho $HTTP\n`
const m: any = matchSymbol(spec, src, {})
console.log("masked:", JSON.stringify(m.masked))
console.log("sources:", m.sources.map((s:any)=>`${s.ruleId} [${s.charStart},${s.charEnd}) ${JSON.stringify(s.text)}`))
console.log("sinks:", m.sinks.map((s:any)=>`${s.ruleId} [${s.charStart},${s.charEnd}) callEnd=${s.callEnd} args=${s.arguments.length} text=${JSON.stringify(s.text)}`))
process.exit(0)
