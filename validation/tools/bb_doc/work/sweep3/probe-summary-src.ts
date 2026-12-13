import { generateDocumentation, formatDocumentation } from "../../../../../src/intelligence/documentation/doc-engine"
import { getProjectId } from "../../../../../src/util/project-id"
const C = "<corpus-root>/bettercap"
for (const spec of [{ mode: "symbol", target: "ArpUpdate" }, { mode: "project" }] as any[]) {
  const r = await generateDocumentation(getProjectId(C), C, { ...spec, maxTokens: 8000 } as any)
  const body = r.sections.reduce((n, s) => n + s.facts.length, 0)
  console.log(`${spec.mode}: summary="${r.summary.slice(0, 120)}"`)
  console.log(`   facts=${body} citations=${r.citations.length}`)
}
process.exit(0)
