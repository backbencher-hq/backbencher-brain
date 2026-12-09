import { matchSymbol } from "../../../../src/intelligence/security/rebuild/matcher"
import { specForLanguage } from "../../../../src/intelligence/security/rebuild/specs/index"
const spec = specForLanguage("bash")!
const cases: Array<[string,string]> = [
  ["unquoted substitution", `f() {\n  local x\n  x=$(cat /tmp/y)\n  echo $x\n}\n`],
  ["double-quoted substitution", `f() {\n  local x\n  echo "$(cat /tmp/y)"\n}\n`],
  ["unquoted + curl source", `f() {\n  local o\n  o=$(curl -s http://h/p)\n  echo $o\n}\n`],
]
for (const [label, src] of cases) {
  const m: any = matchSymbol(spec, src, {})
  console.log(`${label.padEnd(28)} sinks=${m.sinks.length} sources=${m.sources.length} maskedHasSubst=${m.masked.includes("$(")}`)
}
process.exit(0)
