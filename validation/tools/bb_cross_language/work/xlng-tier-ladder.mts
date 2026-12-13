// The tier ladder, asserted directly against the ONE table (no corpus needed).
// Pass 1 could only OBSERVE that bettercap is all-`inferred`; this proves the higher tiers are
// reachable and correctly mapped, so "every fact here is inferred" is a property of the CORPUS
// and not of a table that cannot produce them.
import { mechanismTier, classifyTier, isCandidateRow } from "../../../../src/lsp/evidence_tier"

const cases: Array<[string | null, string | null]> = [
  ["import-path", "import_based"],
  ["include-chain", "import_based"],
  ["ffi", "structural"],
  ["subprocess", "structural"],
  ["generated-code", "structural"],
  ["http-contract", "structural"],
  ["name-resolution", null],   // the candidate case, deliberately absent from the table
  [null, null],
  ["", null],
  ["some-free-text", null],
]
let bad = 0
for (const [mech, want] of cases) {
  const got = mechanismTier(mech as any)
  const ok = got === want
  if (!ok) bad++
  console.log(`  ${ok ? "ok " : "FAIL"} mechanismTier(${JSON.stringify(mech)}) = ${JSON.stringify(got)} (want ${JSON.stringify(want)})`)
}
// And the tier the fact actually carries must come from classifyTier for a store-like row.
const structural = classifyTier({ relationshipType: "calls", confidence: 0.9, evidenceClass: null, bindingBasis: "name-only", bridgeMechanism: "ffi" })
console.log(`  classifyTier(ffi, structural binding) = ${structural}`)
if (structural !== "structural") bad++
// name-resolution must be a CANDIDATE, never a bridge
const cand = isCandidateRow({ bindingBasis: "name-only", bridgeMechanism: "name-resolution" })
console.log(`  isCandidateRow(name-only, name-resolution) = ${cand}`)
if (cand !== true) bad++
console.log(bad === 0 ? "TIER LADDER: PASS — every mechanism maps to its declared tier; name-resolution is a candidate, never a bridge" : `TIER LADDER: FAIL (${bad})`)
process.exit(bad === 0 ? 0 : 1)
