// DOC-016 diagnosis: how far does the stated summary drift from the payload sent?
import { handler } from "../../../../../src/mcp/tools/bb_doc/handler"
import { getProjectId } from "../../../../../src/util/project-id"
const CORPUS = "<corpus-root>/bettercap"
const ctx: any = { projectId: getProjectId(CORPUS), projectPath: CORPUS }
const cases = [
  { mode: "symbol", target: "ArpUpdate" }, { mode: "file", target: "main.go" },
  { mode: "module", target: "modules" }, { mode: "project" }, { mode: "api", target: "http" },
  { mode: "coverage" }, { mode: "feature", target: "session" },
]
function num(t: string, m: string): number | null {
  const at = t.indexOf(m); if (at < 0) return null
  const w = t.slice(0, at).trimEnd().split(/[\s(]/).pop() ?? ""
  return [...w].every((c) => c >= "0" && c <= "9") && w ? Number(w) : null
}
for (const spec of cases) {
  const r: any = await handler({ ...spec, format: "json", limit: 20 }, ctx)
  const d = JSON.parse((r?.content ?? []).map((c: any) => c?.text ?? "").join(""))
  const facts = d.sections.reduce((n: number, s: any) => n + s.facts.length, 0)
  const cits = d.citations.length
  // The engine also publishes the bounds it says it used.
  const secBounds = (d.quality?.bounds?.sections ?? []).map((s: any) => `${s.id}:${s.emitted}/${s.capped}`).join(" ")
  console.log(`${spec.mode}${spec.target ? ":" + spec.target : ""}`)
  console.log(`   summary claims=${num(d.summary, "cited claim(s)")} facts=${facts}   summary sources=${num(d.summary, "source(s)")} citations=${cits}`)
  console.log(`   bounds: perSection=${d.quality?.bounds?.perSection} ${secBounds}`)
}
process.exit(0)
