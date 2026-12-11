// What would a DEFAULT-call integrity subset cost? Measure the battery warm,
// sampled, and with the caller's pre-resolved freshness map (the shape the
// handler supplies when freshness covers every file).
import { writeFileSync } from "node:fs"
import path from "node:path"
import { getProjectId } from "../../../../src/util/project-id"
const REPO = path.resolve(import.meta.dirname ?? ".", "../../../..")
const projectPath = "<corpus-root>/SampleApp"
const projectId = getProjectId(projectPath)
const m: any = await import("../../../../src/brain/brain-index-health")
const rows: any[] = []
async function run(label: string, opts: any) {
  const t0 = Date.now()
  const r = await m.runIndexHealthCheck(projectId, opts)
  const ms = Date.now() - t0
  rows.push({ label, ms, verdict: r.verdict, summary: r.summary, errors: r.checks.filter((c:any)=>c.status==="error").map((c:any)=>c.name) })
  console.log(`${String(ms).padStart(7)}ms ${label}: verdict=${r.verdict} errors=${r.checks.filter((c:any)=>c.status==="error").map((c:any)=>c.name).join(",")}`)
}
await run("warmup sample", { diskScan: "sample" })
await run("sample #1", { diskScan: "sample" })
await run("sample #2", { diskScan: "sample" })
await run("complete #1", { diskScan: "complete" })
writeFileSync(path.join(REPO,"validation/tools/bb_health/evidence/hlth001-cost.json"), JSON.stringify({projectPath, rows}, null, 2))
process.exit(0)
