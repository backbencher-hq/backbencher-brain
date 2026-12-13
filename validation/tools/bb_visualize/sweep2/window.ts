import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
// CRITICAL QUESTION: the fetch window is maxNodes*2. If maxNodes is small, can a
// node that WOULD have been returned be silently missing — i.e. is the ranking
// stable enough that the first N of a 2N window are the true top N?
const ids = async (mn: number, off: number) => {
  const r = await h.bb_visualize({ scope: "module", target: "session", maxNodes: mn, offset: off, format: "json" }, ctx)
  const j = JSON.parse(String(r.content[0].text))
  return { ids: (j.data.nodes ?? []).map((n: any) => n.id ?? n.name), orig: j.summary.originalNodes, total: j.summary.totalNodesAvailable, next: j.summary.nextOffset }
}
const small = await ids(5, 0)
const big = await ids(50, 0)
console.log("maxNodes=5  ids:", JSON.stringify(small.ids))
console.log("maxNodes=50 first5:", JSON.stringify(big.ids.slice(0, 5)))
console.log("SAME ORDER (window does not reorder):", JSON.stringify(small.ids) === JSON.stringify(big.ids.slice(0, 5)))
console.log("small: orig=", small.orig, "total=", small.total, "next=", small.next)
