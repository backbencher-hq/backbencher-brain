import { getProjectId } from "../../../src/util/project-id"
import { BrainDatabase } from "../../../src/brain/database"
import { hover } from "../../../src/lsp/hover"
import { handleGraphRequest, GRAPH_SCHEMA_VERSION } from "../../../src/lsp/graph_request"
import { visualizeProject } from "../../../src/intelligence/visualization/visualization-engine"

async function main() {
  const pid = getProjectId("validation/tools/bb_annotate/fixtures/multi")
  const raw = await BrainDatabase.getRawInstance(pid as any)
  raw.prepare("DELETE FROM brain_annotation").run()
  const file = raw.prepare("SELECT id, path, relative_path FROM brain_file WHERE relative_path='src/app.ts'").get() as any

  const { handler } = await import("../../../src/mcp/tools/bb_annotate/handler")
  const write = async (a: any) => {
    const r: any = await handler(a, { projectId: pid })
    return { isError: r.isError === true, json: (() => { try { return JSON.parse(r.content[0].text) } catch { return null } })() }
  }

  // Case: qualified name, name-level.
  const w = await write({ symbol: "AccountService.handleRequest", body: "qualnote" })
  console.log("handler surfacing:", JSON.stringify(w.json?.surfacing))

  const sym = raw.prepare("SELECT id, name, qualified_name, line_start FROM brain_symbol WHERE project_id=? AND name='handleRequest' AND file_id=?").get(pid, file.id) as any
  const h: any = await hover(raw, { filePath: file.path, position: { line: sym.line_start - 1, character: 4 } } as any)
  const sec = String(h?.data?.annotationSection ?? "")
  console.log("HOVER shows it:", sec.includes("qualnote"))

  const g: any = await handleGraphRequest(raw, pid, { schemaVersion: GRAPH_SCHEMA_VERSION, symbol: "handleRequest", file: file.path, mode: "graph" } as any)
  console.log("GRAPH BADGE shows it:", JSON.stringify(g?.annotations ?? []).includes("qualnote"))

  const v: any = await visualizeProject(pid, { scope: "project", format: "json", maxNodes: 400, maxLinks: 4000 } as any)
  const ov = v?.considered?.overlays?.annotations
  console.log("VISUALIZE overlay:", JSON.stringify({ notes: ov?.notes, other: ov?.notesOnOtherPaths, items: (ov?.items ?? []).map((i: any) => i.name) }))
}
main()
