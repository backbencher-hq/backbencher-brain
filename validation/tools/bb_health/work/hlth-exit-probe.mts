import { getUnifiedHealth } from "../../../../src/intelligence/health/health-provider"
import { getProjectId } from "../../../../src/util/project-id"
const root = "<corpus-root>/mcp/backbencher-brain"
const pid = getProjectId(root)
for (const integrity of [false, true]) {
  const r = await getUnifiedHealth(pid, root, { integrity, freshness: "sampled" } as any)
  const errWarnings = r.warnings.filter((w: any) => w.severity === "error")
  const errChecks = (r.integrity?.checks ?? []).filter((c: any) => c.status === "error")
  console.log(JSON.stringify({
    integrity,
    verdict: r.integrity?.verdict ?? null,
    healthStatus: r.healthStatus,
    cliWouldExit1: errWarnings.length > 0,
    errorSeverityWarnings: errWarnings.map((w: any) => w.code),
    errorSeverityChecks: errChecks.map((c: any) => c.name),
  }, null, 2))
}
process.exit(0)
