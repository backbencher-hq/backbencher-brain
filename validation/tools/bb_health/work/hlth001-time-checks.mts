// Which checks may a DEFAULT call afford? Measured per check on a real store.
import { writeFileSync } from "node:fs"
import path from "node:path"
import { getProjectId } from "../../../../src/util/project-id"
const REPO = path.resolve(import.meta.dirname ?? ".", "../../../..")
const projectPath = "<corpus-root>/SampleApp"
const projectId = getProjectId(projectPath)
const m: any = await import("../../../../src/brain/brain-index-health")
const { BrainDatabase } = await import("../../../../src/brain/database")
const db = await BrainDatabase.getRawInstance(projectId, { readonly: true })
const names = ["checkEmbeddingCoverage","checkContentSearchIndex","checkTaintFlows","checkCrossLanguageDerivation","checkRelationshipPhaseOutcome","checkImportResolution","checkGravityDiscrimination"]
const rows: any[] = []
for (const n of names) {
  const t0 = Date.now()
  const r = await m[n](db, projectId)
  rows.push({ name: n, ms: Date.now() - t0, status: r.status })
  console.log(`${String(Date.now()-t0).padStart(6)}ms ${r.status.padEnd(5)} ${n}`)
}
writeFileSync(path.join(REPO,"validation/tools/bb_health/evidence/hlth001-expensive-checks.json"), JSON.stringify({projectPath, rows}, null, 2))
process.exit(0)
