import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
// The suspicious case: totalNodesAvailable=0 yet 50 nodes returned.
const r = await h.bb_visualize({ scope: "project", excludePatterns: ["modules"], maxNodes: 50, maxLinks: 5000, format: "json" }, ctx)
const j = JSON.parse(String(r.content[0].text))
const s = j.summary, d = j.data
console.log("totalNodesAvailable:", s.totalNodesAvailable)
console.log("originalNodes:", s.originalNodes, "returnedNodes:", s.returnedNodes, "delivered:", (d.nodes ?? []).length)
console.log("truncated:", s.truncated, "declaredAbsent:", s.declaredAbsent)
console.log("page.total:", s.page?.total, "numberBasis:", String(s.page?.numberBasis).slice(0,80))
console.log("recon:", JSON.stringify(s.page?.totalReconciliation))
console.log("excluded.symbols:", d.excluded?.symbols, "byPattern:", JSON.stringify(d.excluded?.byPattern))
const files = [...new Set((d.nodes ?? []).map((n: any) => n.filePath))]
console.log("returned files sample:", JSON.stringify(files.slice(0, 5)))
