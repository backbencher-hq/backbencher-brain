import { getProjectId } from "../../../src/util/project-id"
import { BrainDatabase } from "../../../src/brain/database"
import { hover } from "../../../src/lsp/hover"

async function main() {
  const pid = getProjectId("validation/tools/bb_annotate/fixtures/multi")
  const raw = await BrainDatabase.getRawInstance(pid as any)
  const file = raw.prepare("SELECT id, path, relative_path FROM brain_file WHERE relative_path='src/app.ts'").get() as any
  const syms = raw.prepare("SELECT id, name, qualified_name, line_start, line_end FROM brain_symbol WHERE project_id=? AND file_id=?").all(pid, file.id) as any[]
  console.log("symbols in src/app.ts:")
  for (const s of syms) console.log("  ", JSON.stringify(s.name), "qn=", JSON.stringify(s.qualified_name), "line", s.line_start)
  const target = syms.find((s) => s.name === "handleRequest")
  console.log("\ntarget:", JSON.stringify(target))
  for (const ch of [2, 4, 8]) {
    const h: any = await hover(raw, { filePath: file.path, position: { line: target.line_start - 1, character: ch } } as any)
    const sec = String(h?.data?.annotationSection ?? "")
    console.log(`char=${ch} sectionLen=${sec.length} hasNote=${sec.includes("note on qualified name")} section=${sec.slice(0,160).replace(/\n/g," | ")}`)
  }
  // All stored notes
  console.log("\nstored notes:", JSON.stringify(raw.prepare("SELECT symbol_name, symbol_path FROM brain_annotation").all()))
}
main()
