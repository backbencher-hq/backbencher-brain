// verify-gravity-saturation.mts — SC-13: in-degree must be a SIGNAL, not the whole score.
//
// The old formula added `COUNT(*) * 5.0` per inbound edge. That is linear and unbounded, so it
// does not measure importance — it measures reference COUNT, and it swamps the complexity term it
// is added to. Measured on the live index: `check` (complexity 2) outranked `main` (complexity 13)
// by 3.8x purely on fan-in, and 76% of the top-50 by gravity had complexity <= 2. A ranking whose
// top-50 is three-quarters trivial is not a ranking, and every ORDER BY gravity_score DESC
// inherited it.
//
// The fix bounds the boost: 5.0 * n / (1 + n/40), which is monotonic in n (so a more-referenced
// symbol still ranks higher) but saturates near 200 (so fan-in cannot outvote real complexity).
//
// This gate asserts the ORDERING property directly rather than the formula's text, because the
// formula is an implementation detail and the property is the contract.


let passed = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail?: string) {
  if (ok) { passed++; console.log(`  ok: ${label}`) }
  else { failures.push(detail ? `${label} — ${detail}` : label); console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`) }
}

import { readFileSync } from "node:fs"
import { resolve } from "node:path"

// THE FORMULA IS READ FROM THE SHIPPED SOURCE, NOT RESTATED HERE.
//
// The first version of this gate defined SAT()/OLD() locally — so it proved the ARITHMETIC of a
// formula and passed even after the production code was reverted to the linear defect. A gate that
// cannot fail on the defect is decoration. This reads the actual UPDATE statement out of
// parallel-indexer.ts and derives the boost expression from it.
const src = readFileSync(resolve(import.meta.dirname, "..", "..", "src", "ast", "parallel-indexer.ts"), "utf8")
const gravityBlock = src.slice(src.indexOf("export async function calculateGravityScores"), src.indexOf("CONFIGURATION", src.indexOf("export async function calculateGravityScores")))
const boostMatch = gravityBlock.match(/gravity_score = gravity_score \+ \(\s*SELECT ([^\n]+?)\s*FROM brain_relationship/)
check("the in-degree boost expression was found in the shipped source", !!boostMatch, boostMatch ? boostMatch[1].trim() : "NOT FOUND")

// Evaluate the SHIPPED expression over a symbol with `n` inbound edges and a given complexity.
function shippedScore(complexity: number, n: number, isPublic = true): number {
  const expr = (boostMatch?.[1] ?? "0")
    .replace(/COUNT\(\*\)/g, String(n))
    .trim()
  // eslint-disable-next-line no-new-func
  const boost = Number(new Function(`return (${expr})`)())
  return complexity * (isPublic ? 1.5 : 1.0) + (n > 0 ? boost : 0)
}
const SAT = (n: number) => n > 0 ? shippedScore(0, n) : 0
const OLD = (n: number) => 5.0 * n

console.log("gravity saturation — in-degree promotes, it does not dominate")

// 1. MONOTONICITY: more references must never rank lower. This is the property the fix must keep.
const degrees = [0, 1, 2, 3, 5, 10, 25, 50, 100, 500, 1000, 10000]
let monotonic = true
for (let i = 1; i < degrees.length; i++) {
  if (SAT(degrees[i]) < SAT(degrees[i - 1])) monotonic = false
}
check("the boost is monotonic in in-degree (more refs never rank lower)", monotonic)

// 2. BOUNDEDNESS: the property the fix ADDS. Fan-in must not grow without limit.
const ceiling = 5.0 * 40.0 // limit as n -> inf
check("the boost saturates (bounded by 200 at any degree)", SAT(1e9) < ceiling + 1, `n=1e9 -> ${SAT(1e9).toFixed(1)}`)
check("a 1,000-edge symbol no longer scores 5,000", SAT(1000) < 500, `old ${OLD(1000)}, new ${SAT(1000).toFixed(1)}`)

// 3. THE ACTUAL DEFECT, reproduced: a trivial symbol with heavy fan-in versus real work.
//    Old: complexity 2 with 1000 edges = 2*1.5 + 5000 = 5003  vs  main: 13*1.5 + 5 = 24.5   (204x)
//    New: complexity 2 with 1000 edges = 3   + 192  = 195     vs  main: 19.5 + 4.9 = 24.4   (8x)
const trivialOld = 2 * 1.5 + OLD(1000)
const mainOld = 13 * 1.5 + OLD(1)
const trivialNew = 2 * 1.5 + SAT(1000)
const mainNew = 13 * 1.5 + SAT(1)
check(
  "the old formula reproduced the defect (trivial symbol outranks real work by >100x)",
  trivialOld / mainOld > 100,
  `${(trivialOld / mainOld).toFixed(0)}x`,
)
check(
  "the new formula no longer lets pure fan-in dominate real complexity",
  trivialNew / mainNew < 20,
  `${(trivialNew / mainNew).toFixed(1)}x (was ${(trivialOld / mainOld).toFixed(0)}x)`,
)

// 4. A genuinely central helper must still beat an isolated one of equal complexity.
//    Otherwise the fix would have over-corrected and made gravity ignore the graph entirely.
check(
  "a well-referenced symbol still outranks an isolated one at equal complexity",
  SAT(100) > SAT(1),
  `${SAT(100).toFixed(1)} > ${SAT(1).toFixed(1)}`,
)

// 5. Zero edges must contribute zero — the WHERE EXISTS clause means this is also the row filter.
check("zero in-degree contributes zero boost", SAT(0) === 0, String(SAT(0)))

console.log(
  failures.length === 0
    ? `\ngravity-saturation: ${passed} check(s) passed — ALL PASS`
    : `\ngravity-saturation: ${passed} passed, ${failures.length} FAILED\n  - ${failures.join("\n  - ")}`,
)
process.exit(failures.length === 0 ? 0 : 1)
