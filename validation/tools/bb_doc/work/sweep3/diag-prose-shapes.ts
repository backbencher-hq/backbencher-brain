// What wordings does section prose actually use for its source count?
import { handler } from "../../../../../src/mcp/tools/bb_doc/handler"
import { getProjectId } from "../../../../../src/util/project-id"
const C = "<corpus-root>/bettercap"
const ctx: any = { projectId: getProjectId(C), projectPath: C }
const seen = new Set<string>()
for (const spec of [{ mode: "symbol", target: "ArpUpdate" }, { mode: "file", target: "main.go" }, { mode: "project" }, { mode: "coverage" }] as any[]) {
  const r: any = await handler({ ...spec, format: "json" }, ctx)
  const d = JSON.parse((r?.content ?? []).map((c: any) => c?.text ?? "").join(""))
  for (const s of d.sections) {
    const p = String(s.prose ?? "")
    if (p.includes("resting on")) seen.add(p.split("resting on")[1].split("(")[0].trim())
  }
}
console.log("distinct 'resting on N <noun>' shapes:")
for (const s of seen) console.log("   ", JSON.stringify(s))
