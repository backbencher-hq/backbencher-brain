// DOC-015 diagnosis: which cited files are reported `unknown`, and are they known to the index?
import { handler } from "../../../../../src/mcp/tools/bb_doc/handler"
import { getProjectId } from "../../../../../src/util/project-id"
const ctx: any = { projectId: getProjectId("<corpus-root>/bettercap"), projectPath: "<corpus-root>/bettercap" }
let totalUnknown = 0, totalEmitted = 0
for (const spec of [
  { mode: "file", target: "main.go" },
  { mode: "project" },
  { mode: "module", target: "network" },
  { mode: "api", target: "http" },
]) {
  const r: any = await handler({ ...spec, format: "json", limit: 20 }, ctx)
  const d = JSON.parse((r?.content ?? []).map((c: any) => c?.text ?? "").join(""))
  const unknown = d.citations.filter((c: any) => c.freshness === "unknown")
  totalUnknown += unknown.length; totalEmitted += d.citations.length
  console.log(`\n${spec.mode}${spec.target ? ":" + spec.target : ""} — emitted ${d.citations.length}, unknown ${unknown.length}, block=${JSON.stringify({fresh:d.freshness.fresh,stale:d.freshness.stale,missing:d.freshness.missing})}`)
  const byKind: Record<string, number> = {}
  for (const c of unknown) byKind[c.kind] = (byKind[c.kind] ?? 0) + 1
  console.log(`   unknown by kind: ${JSON.stringify(byKind)}`)
  console.log(`   quality.references: broken=${d.quality.references.broken} stale=${d.quality.references.stale} missing=${d.quality.references.missing} passed=${d.quality.references.passed}`)
  console.log(`   quality.freshness.passed=${d.quality.freshness.passed} staleClaims=${d.quality.freshness.staleClaims}`)
  console.log(`   quality.passed=${d.quality.passed}`)
  for (const c of unknown.slice(0, 3)) console.log(`     unknown: ${c.kind} ${c.path ?? "(no path)"} ${c.lineStart ?? ""}`)
}
console.log(`\nTOTAL: emitted ${totalEmitted}, unknown ${totalUnknown}`)
process.exit(0)
