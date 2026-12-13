import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
// Why does a 63-symbol file reach the projection with only 20 nodes when
// maxNodes=10? Is the projection lossy, or is a DEFAULT noise pattern biting?
for (const args of [
  { scope: "file", target: "session/session.go", maxNodes: 10, format: "json" },
  { scope: "file", target: "session/session.go", maxNodes: 10, excludePatterns: [], format: "json" },
  { scope: "file", target: "session/session.go", maxNodes: 200, format: "json" },
]) {
  const r = await h.bb_visualize(args, ctx)
  const j = JSON.parse(String(r.content[0].text))
  const s = j.summary, d = j.data
  console.log(`maxNodes=${String(args.maxNodes).padEnd(4)} excl=${JSON.stringify(args.excludePatterns)} total=${s.totalNodesAvailable} orig=${s.originalNodes} returned=${s.returnedNodes} excluded=${JSON.stringify(d.excluded)}`)
}
