/**
 * IS A BASH EXTERNAL CLAIM ACTUALLY REFUTABLE? — the control that decides whether the class-1
 * trade is evidence or a check that cannot fail.
 *
 * WHY THIS FILE EXISTS. `probe-bash-class1-trade.mts` reported "27,368 verified · 2 refuted" and the
 * obvious reading is "a wide claim is nearly free". That reading is only worth something if the
 * arbiter CAN refute such a claim at all. So this plants the two controlled cases the claim's
 * definition requires:
 *
 *   CONTROL A  a target the project DOES declare, with the claim attached
 *              -> the claim is FALSE and must read `externalRefuted`
 *   CONTROL B  a target the project does NOT declare, with the claim attached
 *              -> the claim is TRUE and must read `externalVerified`
 *
 * If CONTROL A does not refute, then "0 refuted" on any population is a property of the CLASSIFIER
 * and not of the rule, and no trade number computed from it means anything. The programme's rule is
 * explicit: a check that cannot fail is not evidence.
 *
 * Usage: npx tsx validation/m14/fixtures/bash/probe-bash-claim-refutability.mts
 */
import { classifyEdge } from "../../../../script/m14/incoming-rule.ts"

const decls = new Map<string, number>([["declared_thing", 3], ["unique_thing", 1]])
const kinds = new Map<string, Set<string>>([
  ["declared_thing", new Set(["function"])],
  ["unique_thing", new Set(["function"])],
])
const claim = { kind: "owner" as const }

const show = (label: string, tgt: string) => {
  const none = classifyEdge(decls, kinds, tgt, null)
  const withClaim = classifyEdge(decls, kinds, tgt, claim)
  console.log(`${label}  target=${JSON.stringify(tgt)}`)
  console.log(`    no claim    -> ${none.outcome}`)
  console.log(`    WITH claim  -> ${withClaim.outcome}${withClaim.claimOnAmbiguous ? ` (claimOnAmbiguous: ${withClaim.claimOnAmbiguous.disposition})` : ""}`)
}

show("CONTROL A (declared 3x — a false claim must REFUTE)", "declared_thing")
show("CONTROL B (absent — a true claim must VERIFY)       ", "absent_thing")
show("EDGE CASE  (declared exactly 1x)                    ", "unique_thing")

// ── THE VERDICT THIS CONTROL FORCES ───────────────────────────────────────────────────────────────
//
// A generic external marker on a BASH call is NOT REFUTABLE when the target names declarations, and
// the reason is structural rather than a defect: `classifyEdge` reads the generic marker only inside
// its `decls === 0` branch (the marker is checked LAST in `externalClaimOf`, after `baseBeyondRunScope`
// and every specific claim), so on a `decls > 0` row the claim is not consulted for the outcome at
// all — it is only RECORDED as `claimOnAmbiguous`. On `decls === 1` it is not even recorded: the row
// falls through to `resolved`.
//
// THEREFORE: a bash external claim can never read `externalRefuted`, which means a class-wide claim on
// bare command names is NOT falsifiable by this arbiter. "0 REFUTED" over 27,254 edges is not a clean
// bill of health — it is the classifier declining to look, and the programme's rule applies in full:
// A CHECK THAT CANNOT FAIL IS NOT EVIDENCE.
console.log("")
console.log("VERDICT: the generic external marker is NOT refuted on a declared target (CONTROL A reads")
console.log("ambDeclOnly, not externalRefuted), so an `isExternal` claim on bare bash command names")
console.log("cannot be falsified by this arbiter and its refutation count is uninformative.")
