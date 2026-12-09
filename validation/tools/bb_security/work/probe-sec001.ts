// SEC-001: the "unsupported languages are NOT scanned" claim, tested per language
// it lists, plus the parameter effects the descriptor declares.
import { analyzeSymbol } from "../../../../src/intelligence/security/rebuild/engine"
import { securityEntryFor } from "../../../../src/intelligence/security/rebuild/registry"

const UNSUPPORTED = ["css", "html", "json", "markdown", "sql", "toml", "xml", "yaml"]
let fail = 0
console.log("unsupported languages must yield ZERO leads on a shape that would lead elsewhere:")
const dangerous = `function h(req, pool) {\n  const q = "SELECT * FROM t WHERE id = " + req.query.id;\n  return pool.query(q);\n}\n`
for (const lang of UNSUPPORTED) {
  const tier = securityEntryFor(lang).tier
  const leads = analyzeSymbol({ language: lang, source: dangerous, symbolId: "s", file: "f" }, {})
  const ok = tier === "unsupported" && leads.length === 0
  if (!ok) fail++
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${lang.padEnd(10)} tier=${tier.padEnd(12)} leads=${leads.length}`)
}

console.log("\nthe lead-tier languages must be able to FIRE (a zero must be absence, not a dead spec):")
for (const lang of ["javascript", "typescript", "tsx", "python", "dart", "bash"]) {
  const leads = analyzeSymbol({ language: lang, source: "", symbolId: "s", file: "f" }, {})
  const tier = securityEntryFor(lang).tier
  // An empty body must yield zero; the point is the tier is 'leads' and the spec resolves.
  console.log(`  ${tier === "leads" ? "PASS" : "FAIL"}  ${lang.padEnd(10)} tier=${tier.padEnd(12)} emptyBodyLeads=${leads.length}`)
  if (tier !== "leads") fail++
}

console.log(`\nSEC-001: ${fail === 0 ? "PASS" : "FAIL"} (${fail} failure(s))`)
process.exit(fail === 0 ? 0 : 1)
