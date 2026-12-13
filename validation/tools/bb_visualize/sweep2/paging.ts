import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
const page = async (off: number, lim: number) => {
  const r = await h.bb_visualize({ scope: "module", target: "session", maxNodes: lim, offset: off, maxLinks: 5000, format: "json" }, ctx)
  const j = JSON.parse(String(r.content[0].text))
  return { ids: (j.data.nodes ?? []).map((n: any) => n.id), s: j.summary, p: j.summary.page }
}
// Item 4: walk the whole ranking by offset, no symbol repeated, none lost.
const LIM = 7
const seen: string[] = []
let off: number | null = 0, pages = 0
while (off !== null && pages < 100) {
  const pg = await page(off, LIM)
  seen.push(...pg.ids)
  console.log(`  offset=${String(off).padEnd(4)} returned=${String(pg.ids.length).padEnd(3)} numberBasis=${String(pg.p?.numberBasis).slice(0, 42).padEnd(44)} next=${pg.s.nextOffset}`)
  off = pg.s.nextOffset
  pages++
}
const uniq = new Set(seen)
console.log(`\npages=${pages} rowsWalked=${seen.length} unique=${uniq.size} duplicates=${seen.length - uniq.size}`)
const first = await page(0, LIM)
console.log(`totalNodesAvailable=${first.s.totalNodesAvailable} walked=${uniq.size} LOST=${first.s.totalNodesAvailable - uniq.size}`)
