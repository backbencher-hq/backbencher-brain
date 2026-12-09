import { matchSymbol } from "../../../../src/intelligence/security/rebuild/matcher"
import { specForLanguage } from "../../../../src/intelligence/security/rebuild/specs/index"
const src = `function h(req,res){\n  const target = req.query.u;\n  const redirectUrl = new URL(target);\n  return res.redirect(302, redirectUrl.toString());\n}\n`
const spec = specForLanguage("javascript")!
const m: any = matchSymbol(spec, src, {})
console.log("sources:", m.sources.map((s:any)=>s.ruleId))
console.log("sinks:", m.sinks.map((s:any)=>`${s.ruleId} args=${s.arguments.map((a:any)=>JSON.stringify(a.text)).join("|")}`))
process.exit(0)
