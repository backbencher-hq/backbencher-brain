/**
 * The relabel invariant must fire BOTH ways, or it is decoration.
 *
 * Background: `applyP02BindingGates` relabels; `applyProductionToTestRebind` (a sibling pass) bound
 * 19 name-coincidence rows on the ruby sinatra store. Both counts were plausible and GAP fell
 * correctly, so the only observable difference was `resolved` moving. These cases pin that.
 *
 *   npx tsx validation/ruby-lane/relabel-invariant.test.ts
 */
import { describeRelabelViolation, relabelInvariant } from "../../src/ast/relabel-invariant"

let failed = 0
const check = (label: string, got: boolean, want: boolean) => {
  const pass = got === want
  if (!pass) failed++
  console.log(`  ${pass ? "PASS" : "FAIL"}  ${label}`)
}

console.log("RELABEL INVARIANT")
// 1. the correct relabel: resolved identical
const clean = relabelInvariant(9271, 9271)
check("unchanged resolved (9271 -> 9271) is OK", clean.ok, true)
check("  and reports delta 0", clean.delta === 0, true)

// 2. THE HAZARD: +19, which is exactly what the bad pass produced
const grew = relabelInvariant(9271, 9290)
check("resolved +19 (the measured hazard) is VIOLATION", grew.ok, false)
check("  and reports delta +19", grew.delta === 19, true)
check("  failure text names a rebind", /BOUND/.test(describeRelabelViolation(grew, 9271, 9290)), true)

// 3. the other direction: a destroyed binding must also fail
const shrank = relabelInvariant(9271, 9270)
check("resolved -1 (destroyed binding) is VIOLATION", shrank.ok, false)
check("  failure text names a destructive relabel", /LOST/.test(describeRelabelViolation(shrank, 9271, 9270)), true)

// 4. string/nullish inputs from SQL SUM() must not produce NaN-passes
const nullish = relabelInvariant(null, null)
check("both NULL (empty store) is OK, not NaN", nullish.ok, true)

console.log(`\n${failed === 0 ? "ALL PASS" : `${failed} FAILED`}`)
if (failed > 0) process.exitCode = 1
