import { handler } from "../../../../../src/mcp/tools/bb_doc/handler"
import { getProjectId } from "../../../../../src/util/project-id"
const ctx: any = { projectId: getProjectId("<corpus-root>/bettercap"), projectPath: "<corpus-root>/bettercap" }
for (const target of [undefined, "http", "network", "zzz_nope", "modules"]) {
  for (const format of ["json"]) {
    const r: any = await handler({ mode: "api", target, format, limit: 5 }, ctx)
    const text = (r?.content ?? []).map((c: any) => c?.text ?? "").join("")
    const d = JSON.parse(text)
    const facts = d.sections.reduce((a: number, x: any) => a + x.facts.length, 0)
    const sig = JSON.stringify(d.sections.map((s: any) => s.id + ":" + s.facts.length))
    console.log(`target=${String(target)} facts=${facts} cits=${d.citations.length} passed=${d.quality.passed} sections=${sig}`)
  }
}
process.exit(0)
