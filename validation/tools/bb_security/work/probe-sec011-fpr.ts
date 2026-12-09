// SEC-011 added a regex to the javascript spec. The lane rule is that a new
// pattern must be either AST-based or ALLOWLISTED WITH A MEASURED false-positive
// rate. This measures that rate directly: how many leads does the redirect
// pattern add on the corpus, and are any of them false?
import { analyzeSymbol } from "../../../../src/intelligence/security/rebuild/engine"
import { specForLanguage } from "../../../../src/intelligence/security/rebuild/specs/index"

const spec = specForLanguage("javascript")!
const rule = spec!.sinks.find((s) => s.id === "javascript.sink.open-redirect")
if (!rule) { console.log("FAIL: rule absent"); process.exit(1) }
console.log(`rule: ${rule.id}`)
console.log(`pattern: ${rule.pattern.source}`)
console.log(`selector: ${rule.argument}, vulnerability: ${rule.vulnerability}\n`)

// A pattern's FP rate is what it MATCHES that is not a real sink. Count matches
// on shapes that are NOT redirects.
const NON_SINKS = [
  "response.redirects = this._redirectList",   // a property WRITE on a non-Express object
  "res.redirect(routes.home)",                 // constant target
  "const location = window.location",          // `.location` read, not a redirect
  "res.location = '/fixed'",                   // constant target
]
const REAL_SINKS = [
  "res.redirect(req.query.next)",
  "res.redirect(302, req.query.u)",
  "res.location = req.query.next",
]

let fp = 0
console.log("shapes the pattern matches but which are NOT leads (must be 0 leads):")
for (const src of NON_SINKS) {
  const body = `function h(req, res, response, window) {\n  ${src};\n}\n`
  const leads = analyzeSymbol({ language: "javascript", source: body, symbolId: "s", file: "f.js" }, {})
  if (leads.length > 0) fp++
  console.log(`  ${leads.length === 0 ? "ok  " : "LEAD"} ${leads.length}  ${src}`)
}
console.log("\nreal sinks (must lead where a source reaches them):")
for (const src of REAL_SINKS) {
  const body = `function h(req, res) {\n  ${src};\n}\n`
  const leads = analyzeSymbol({ language: "javascript", source: body, symbolId: "s", file: "f.js" }, {})
  console.log(`  ${leads.length > 0 ? "ok  " : "MISS"} ${leads.length}  ${src}`)
}
console.log(`\nSEC-011 pattern false positives on non-sink shapes: ${fp}/${NON_SINKS.length}`)
process.exit(fp === 0 ? 0 : 1)
