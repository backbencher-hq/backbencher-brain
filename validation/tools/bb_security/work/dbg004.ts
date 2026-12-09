import { matchSymbol } from "../../../../src/intelligence/security/rebuild/matcher"
import { specForLanguage } from "../../../../src/intelligence/security/rebuild/specs/index"
const src = `function h(req, pool) {\n  const sql = fs.readFileSync(\`./m/\${req.query.name}.sql\`, "utf8");\n  return pool.query(sql);\n}\n`
const spec = specForLanguage("javascript")!
const m = matchSymbol(spec, src, {})
console.log("sources:", m.sources.map((s:any)=>`${s.ruleId}@${s.charStart}:${s.charEnd} text=${JSON.stringify(s.text)}`))
const s0:any = m.sources[0]
console.log("masked match window:", JSON.stringify(m.masked.slice(s0.charStart, s0.charEnd+40)))
process.exit(0)
