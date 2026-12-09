// Probe: does javascript.sanitizer.sql-parameter-array fire when the bound-params
// array is on the NEXT line (a formatting choice), vs the same line?
import { spec } from "../../../../src/intelligence/security/rebuild/specs/javascript"

const rule = spec.sanitizers!.find((s) => s.id === "javascript.sanitizer.sql-parameter-array")!
const placeholder = spec.sanitizers!.find((s) => s.id === "javascript.sanitizer.sql-question-placeholder")!

const cases: Array<[string, string]> = [
  ["same-line params array", "pool.query(query, [businessId, limit])"],
  ["next-line params array", "pool.query(query, params)"],
  ["opening bracket same line", "pool.query(query, ["],
  ["dollar placeholders in call text", "pool.query(`SELECT * FROM t WHERE id = $1`)"],
]

console.log("rule:", rule.id)
console.log("pattern:", rule.pattern.source)
for (const [label, text] of cases) {
  rule.pattern.lastIndex = 0
  placeholder.pattern.lastIndex = 0
  console.log(
    `  ${label.padEnd(32)} paramArray=${rule.pattern.test(text)}  questionPlaceholder=${placeholder.pattern.test(text)}`,
  )
}

// The exact sink call text the flow engine feeds the sanitizer for lead #38:
// sink.callStart..callEnd is the call `pool.query(...)` only.
const sinkCall = "pool.query(query, values)"
rule.pattern.lastIndex = 0
console.log(`\nreal sink call text ${JSON.stringify(sinkCall)} -> parameter-array sanitizer fires: ${rule.pattern.test(sinkCall)}`)
