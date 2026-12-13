import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
const ask = async (a: any) => {
  const r = await h.bb_graph({ edgeLimit: 5000, maxEdges: 5000, timeBudgetMs: 0, ...a }, ctx)
  return JSON.parse(String(r.content[0].text)).summary
}
// The question: can a reader mistake a DEPTH-LIMITED answer for a complete census?
// Two tests: (a) does raising maxDepth change the answer, and (b) does the answer
// SAY so in a field a reader checks.
console.log("d  total  reached  depthCapped  truncated  lower  reasons")
for (const d of [1, 2, 3, 5, 8, 10]) {
  const s = await ask({ symbol: "Run", direction: "callees", maxDepth: d })
  const key = JSON.stringify({ t: s.totalCallees, c: s.depthCapped, tr: s.truncated, lo: s.totalsAreLowerBounds })
  console.log(String(d).padEnd(3), String(s.totalCallees).padStart(5), String(s.maxDepthReached).padStart(7), String(s.depthCapped).padEnd(12), String(s.truncated).padEnd(9), String(s.totalsAreLowerBounds).padEnd(5), JSON.stringify(s.truncationReasons))
}
