import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
// Positive control for the trap: `modules` IS a real segment. It must exclude.
// And a segment that exists only as a substring elsewhere must NOT.
const probe = async (pat: string) => {
  const r = await h.bb_visualize({ scope: "project", excludePatterns: [pat], maxNodes: 2000, maxLinks: 5000, format: "json" }, ctx)
  const j = JSON.parse(String(r.content[0].text))
  const files = [...new Set((j.data.nodes ?? []).map((n: any) => n.filePath))]
  const seg = files.filter((f: any) => String(f).split("/").includes(pat))
  return { pat, excluded: j.data.excluded.symbols, byPattern: j.data.excluded.byPattern, returnedFiles: files.length, filesWithSegmentReturned: seg.length }
}
for (const p of ["modules", "session", "out", "route"]) {
  const x = await probe(p)
  console.log(`${p.padEnd(9)} excludedSymbols=${String(x.excluded).padStart(6)} byPattern=${JSON.stringify(x.byPattern)} returnedFiles=${String(x.returnedFiles).padStart(4)} filesWithThatSegmentStillReturned=${x.filesWithSegmentReturned}`)
}
