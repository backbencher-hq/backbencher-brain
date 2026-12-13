import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
// GRPH-013: raising edgeLimit must never return FEWER edges. Measure the returned
// count across the whole legal range on several symbols.
for (const sym of ["Run", "Exec", "Start", "Stop", "Session", "AnyProxy"]) {
  const out: string[] = []
  let prev = -1, nonMono = false
  for (const el of [50, 100, 200, 500, 1000, 2000, 5000]) {
    const r = await h.bb_graph({ symbol: sym, edgeLimit: el, maxEdges: 5000, timeBudgetMs: 0 }, ctx)
    const j = JSON.parse(String(r.content[0].text))
    const n = (j.data.callers ?? []).length + (j.data.callees ?? []).length
    out.push(`${el}:${n}`)
    if (prev >= 0 && n < prev) nonMono = true
    prev = n
  }
  console.log(`${sym.padEnd(10)} ${out.join(" ")}  NONMONO=${nonMono}`)
}
