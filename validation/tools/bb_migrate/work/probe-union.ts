// MIG-001 second half: do paths / symbolIds / symbolNames UNION or replace?
import { generateMigrationPlans } from "../../../../src/intelligence/migration/migration-engine"

const projectId = process.argv[2]
const target = "typescript"
const onlyPath = await generateMigrationPlans(projectId, { symbolNames: [], paths: ["lib/services/currency"], targetLanguage: target })
const onlyId = await generateMigrationPlans(projectId, { symbolNames: [], symbolIds: ["7baab08fedaf7aa67a927f3908243a282e890c15:lib/services/api/api_client.dart:IdTokenRefresher:52"], targetLanguage: target })
const both = await generateMigrationPlans(projectId, { symbolNames: [], paths: ["lib/services/currency"], symbolIds: ["7baab08fedaf7aa67a927f3908243a282e890c15:lib/services/api/api_client.dart:IdTokenRefresher:52"], targetLanguage: target })
const id0 = onlyId.plans[0]
console.log(JSON.stringify({
  pathOnlyPlans: onlyPath.plans.length,
  idOnlyPlans: onlyId.plans.length,
  bothPlans: both.plans.length,
  idResolved: id0 ? { name: id0.componentName, file: id0.sourceFile } : null,
  unionHolds: both.plans.length === onlyPath.plans.length + onlyId.plans.length,
  pathSymbolsFlag: { onlyPath: onlyPath.truncation.pathSymbols, both: both.truncation.pathSymbols },
  refusalsInIdOnly: onlyId.unsupported,
}, null, 2))
