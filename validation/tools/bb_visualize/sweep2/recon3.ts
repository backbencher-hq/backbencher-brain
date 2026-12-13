import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
// THE QUESTION: originalNodes is documented as "what reached the projection" and is
// supposed to be INDEPENDENT of maxNodes (the output bound). Watch it move.
console.log("maxNodes  totalNodesAvailable  originalNodes  returnedNodes  truncated")
for (const mn of [1, 5, 10, 20, 50, 63, 200]) {
  const r = await h.bb_visualize({ scope: "file", target: "session/session.go", maxNodes: mn, format: "json" }, ctx)
  const s = JSON.parse(String(r.content[0].text)).summary
  console.log(String(mn).padStart(8), String(s.totalNodesAvailable).padStart(19), String(s.originalNodes).padStart(14), String(s.returnedNodes).padStart(14), String(s.truncated).padStart(10))
}
