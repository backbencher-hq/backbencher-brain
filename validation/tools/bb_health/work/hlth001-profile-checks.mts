// Per-check cost + status of the integrity battery on a real store, so a
// "cheap subset" default is a measurement, not a guess.
import { writeFileSync } from "node:fs"
import path from "node:path"
import { BrainDatabase } from "../../../../src/brain/database"
import { getProjectId } from "../../../../src/util/project-id"

const REPO = path.resolve(import.meta.dirname ?? ".", "../../../..")
const projectPath = "<corpus-root>/SampleApp"
const projectId = getProjectId(projectPath)

// The battery is exported as one function; time the whole thing at each diskScan
// and rely on the report's own per-check list for statuses.
const mod: any = await import("../../../../src/brain/brain-index-health")
const runIndexHealthCheck = mod.runIndexHealthCheck

async function once(diskScan: "sample" | "complete") {
  const t0 = Date.now()
  const r = await runIndexHealthCheck(projectId, { diskScan })
  return { diskScan, ms: Date.now() - t0, verdict: r.verdict, summary: r.summary,
    rows: r.checks.map((c: any) => ({ name: c.name, status: c.status, kind: c.kind })), voids: r.structuralVoids.length }
}

const sample = await once("sample")
const complete = await once("complete")
const out = { projectPath, projectId, runs: [sample, complete] }
writeFileSync(path.join(REPO, "validation/tools/bb_health/evidence/hlth001-check-profile.json"), JSON.stringify(out, null, 2))
for (const r of [sample, complete]) {
  console.log(`\n== diskScan=${r.diskScan} ${r.ms}ms verdict=${r.verdict} ${JSON.stringify(r.summary)}`)
  for (const c of r.rows) console.log(`  ${c.status.padEnd(5)} ${c.kind === "informational" ? "(info) " : "       "}${c.name}`)
}
process.exit(0)
