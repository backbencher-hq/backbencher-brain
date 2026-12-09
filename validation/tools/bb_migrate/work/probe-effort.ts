// MIG-001: reproduce the effort arithmetic BY HAND from the stated method and
// check every plan agrees. method: 4h base + 2h per CHARGED edge + 6h per unmapped library.
import { generateMigrationPlans } from "../../../../src/intelligence/migration/migration-engine"

const [projectId, targetLanguage, value] = [process.argv[2], process.argv[3] ?? "typescript", process.argv[4] ?? "lib/services/currency"]
const r = await generateMigrationPlans(projectId, { symbolNames: [], paths: [value], targetLanguage })
const rates = r.methodology.rates
let mismatch = 0
const rows: any[] = []
for (const p of r.plans) {
  const b = p.evidenceBreakdown || {}
  const charged = (b.production ?? 0) + (b.test ?? 0)
  const unmapped = (p.dependencyProvenance?.imports?.unmapped ?? 0)
  const expected = rates.baseHoursPerComponent + charged * rates.relationshipHoursPerEdge + unmapped * rates.hoursPerUnmappedLibrary
  const actual = p.effortEstimateHours
  if (expected !== actual) { mismatch++; if (rows.length < 8) rows.push({ name: p.componentName, charged, unmapped, expected, actual }) }
}
// methodology total by hand from stated rates
const chargedAll = r.methodology.relationshipCount
const expectedTotal = r.plans.length * rates.baseHoursPerComponent + chargedAll * rates.relationshipHoursPerEdge + r.methodology.missingMappingCount * rates.hoursPerUnmappedLibrary
const actualTotal = r.methodology.baseHours + r.methodology.relationshipHours + r.methodology.missingMappingHours
const totalByKind = r.methodology.relationshipByKind.reduce((n, k) => n + k.edges, 0)
const hoursByKind = r.methodology.relationshipByKind.reduce((n, k) => n + k.hours, 0)
console.log(JSON.stringify({
  plans: r.plans.length,
  perPlanFormulaMismatches: mismatch,
  mismatchSamples: rows,
  methodology: { chargedAll, missingMappingCount: r.methodology.missingMappingCount, expectedTotal, actualTotal, totalMatches: expectedTotal === actualTotal },
  relationshipCountEqualsKindSum: totalByKind === chargedAll,
  relationshipHoursEqualsKindHours: hoursByKind === r.methodology.relationshipHours,
  kindSharesSumToOne: r.methodology.relationshipByKind.reduce((n, k) => n + k.shareOfRelationshipHours, 0),
  effortReconciliation: r.effort,
}, null, 2))
