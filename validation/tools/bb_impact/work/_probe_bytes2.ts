import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const proj = "<corpus-root>/SampleApp"
const h = (createToolHandlers() as any).bb_impact
for (const s of ["initialize","formatAmount","copyWith"]) {
  const r = await h({ symbol: s }, { projectPath: proj, projectId: getProjectId(proj) })
  const txt = r.content.map((i: any) => i.text).join("\n")
  const j = JSON.parse(txt)
  console.log(JSON.stringify({ sym: s, inProcess: true, declared: j.summary.payloadBytes,
    deliveredChars: txt.length, delta: txt.length - j.summary.payloadBytes,
    brackets: j.summary.payloadBytes >= txt.length }))
}
