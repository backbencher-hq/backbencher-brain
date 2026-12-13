// Item 3: includeExamples / includeDiagrams must record an honest not-observed
// unknown rather than INVENT an example or a diagram.
import { handler } from "../../../../../src/mcp/tools/bb_doc/handler"
import { getProjectId } from "../../../../../src/util/project-id"
const C = "<corpus-root>/bettercap"
const ctx: any = { projectId: getProjectId(C), projectPath: C }
for (const spec of [{ mode: "symbol", target: "ArpUpdate" }, { mode: "project" }, { mode: "file", target: "network/arp.go" }] as any[]) {
  for (const opts of [{ includeExamples: true }, { includeDiagrams: true }]) {
    const r: any = await handler({ ...spec, ...opts, format: "json" }, ctx)
    const d = JSON.parse((r?.content ?? []).map((c: any) => c?.text ?? "").join(""))
    const opt = Object.keys(opts)[0]
    const examples = d.sections.filter((s: any) => s.id === "examples" || /example/i.test(s.heading))
    const exampleFacts = examples.flatMap((s: any) => s.facts ?? [])
    const diagrams = (d.reference?.diagrams ?? [])
    const related = (d.unknowns ?? []).filter((u: any) => /example|diagram/i.test(String(u.statement)))
    console.log(`\n${spec.mode}${spec.target ? ":" + spec.target : ""} ${opt}=true`)
    console.log(`   examples section(s): ${examples.length}, example facts: ${exampleFacts.length}`)
    console.log(`   reference.diagrams: ${JSON.stringify(diagrams)}`)
    console.log(`   example/diagram unknowns: ${related.length}`)
    for (const u of related.slice(0, 2)) console.log(`     [${u.reason}] ${String(u.statement).slice(0, 150)}`)
    // Every example fact must cite real source; a fabricated one has no citation.
    const uncited = exampleFacts.filter((f: any) => !(f.citationIds ?? []).length)
    console.log(`   example facts WITHOUT a citation: ${uncited.length}`)
  }
}
process.exit(0)
