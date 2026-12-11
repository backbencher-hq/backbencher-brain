import { writeFileSync } from "node:fs"
import path from "node:path"
import { getUnifiedHealth } from "../../../../src/intelligence/health/health-provider"
import { getProjectId } from "../../../../src/util/project-id"
const REPO = path.resolve(import.meta.dirname ?? ".", "../../../..")
const projectPath = "<corpus-root>/SampleApp"
const projectId = getProjectId(projectPath)
const rep = await getUnifiedHealth(projectId, projectPath, { integrity: true, freshness: "sampled" })
const dump = {
  verdict: rep.integrity?.verdict,
  summary: rep.integrity?.summary,
  checks: rep.integrity?.checks.map((c:any)=>({name:c.name, status:c.status, kind:c.kind, detail:(c.description??"").slice(0,200)})),
  structuralVoids: rep.integrity?.structuralVoids,
  warnings: rep.warnings.map((w:any)=>({code:w.code, severity:w.severity})),
  timing: rep.timing,
}
writeFileSync(path.join(REPO,"validation/tools/bb_health/evidence/hlth001-integrity-dump.json"), JSON.stringify(dump,null,2))
console.log(JSON.stringify({verdict:dump.verdict, summary:dump.summary, errors:dump.checks?.filter((c:any)=>c.status==="error").map((c:any)=>c.name), warns:dump.checks?.filter((c:any)=>c.status==="warn").map((c:any)=>c.name), voids:dump.structuralVoids?.length, timing:dump.timing}, null, 2))
process.exit(0)
