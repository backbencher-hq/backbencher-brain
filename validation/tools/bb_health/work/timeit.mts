import { getProjectId } from "../../../../src/util/project-id"
import { getUnifiedHealth } from "../../../../src/intelligence/health/health-provider"
const root = "<corpus-root>/SampleApp"
const pid = getProjectId(root)
for (const opts of [{}, { freshness: "complete" }] as any[]) {
  const t = Date.now()
  const r: any = await getUnifiedHealth(pid, root, opts)
  console.log(`RESULT opts=${JSON.stringify(opts)} ms=${Date.now() - t} files=${r.counts.files} timing=${JSON.stringify(r.timing)}`)
}
process.exit(0)
