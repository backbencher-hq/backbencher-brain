// READ-ONLY PROBE — XLNG-001, the tier half.
// A row whose own stored evidence names a bridge must outrank a stale enrichment
// `bindingBasis: "name-only"` stamp. Prints PASS/FAIL and exits non-zero on FAIL.
import { classifyTier, mechanismTier } from "../../../src/lsp/evidence_tier"

type Case = {
  label: string
  row: Parameters<typeof classifyTier>[0]
  // what the row's OWN evidence proves; must not be dragged down by bindingBasis
  expectTier: string
}

const cases: Case[] = [
  {
    label: "import-path row stamped name-only by a stale enrichment pass",
    row: { relationshipType: "calls", confidence: 0.5, evidenceClass: "inferred", bindingBasis: "name-only", bridgeMechanism: "import-path" },
    expectTier: "import_based",
  },
  {
    label: "subprocess row stamped name-only",
    row: { relationshipType: "uses", confidence: 0.5, evidenceClass: "inferred", bindingBasis: "name-only", bridgeMechanism: "subprocess" },
    expectTier: "structural",
  },
  {
    label: "bare name-resolution row (a real collision) stays inferred",
    row: { relationshipType: "calls", confidence: 0.9, evidenceClass: "structural", bindingBasis: null, bridgeMechanism: "name-resolution" },
    expectTier: "inferred",
  },
  {
    label: "name-only with NO mechanism stays inferred",
    row: { relationshipType: "calls", confidence: 0.9, evidenceClass: "structural", bindingBasis: "name-only", bridgeMechanism: null },
    expectTier: "inferred",
  },
]

let failed = 0
console.log(`mechanismTier("import-path") = ${JSON.stringify(mechanismTier("import-path"))}`)
console.log(`mechanismTier("name-resolution") = ${JSON.stringify(mechanismTier("name-resolution"))}`)
for (const c of cases) {
  const got = classifyTier(c.row)
  const ok = got === c.expectTier
  if (!ok) failed++
  console.log(`  ${ok ? "PASS" : "FAIL"}: ${c.label} — got ${got}, expected ${c.expectTier}`)
}
console.log(failed === 0 ? "\nXLNG-001 TIER PROBE: PASS" : `\nXLNG-001 TIER PROBE: ${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
