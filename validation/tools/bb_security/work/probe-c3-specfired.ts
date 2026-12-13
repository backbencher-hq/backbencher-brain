// Q(c): does a spec fire on source text inside a symbol the pipeline could NOT
// reach? If yes, the only reason there is no lead is unreachability — and the
// answer must say "excluded", never "scanned and clean".
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { analyzeSymbol } from "../../../../src/intelligence/security/rebuild/engine"

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixture-specfired/app.js")
const text = readFileSync(FILE, "utf8")
const leads = analyzeSymbol(
  { language: "javascript", source: text, file: "app.js", symbolId: "", symbolLine: 1 },
  {},
) as any[]
const cjs = leads.filter((l) => l.vulnerability === "command_injection")
console.log(`file bytes: ${text.length}`)
console.log(`the engine, given this body directly, produces ${cjs.length} command_injection lead(s)`)
for (const l of cjs) console.log(`  ${l.ruleId} @ line ${l.evidence?.sink?.line}: ${l.evidence?.argumentText}`)
console.log(cjs.length > 0 ? "SPEC FIRES ON THIS TEXT — the missing lead is UNREACHABILITY, not absence of a pattern" : "spec does not fire")
process.exit(cjs.length > 0 ? 0 : 1)
