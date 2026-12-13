import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
const run = async (args: any) => {
  const r = await h.bb_visualize(args, ctx)
  const j = JSON.parse(String(r.content[0].text))
  return { s: j.summary, d: j.data }
}
// Item 1: the three declared numbers, where a FILTER and a BOUND both bite.
console.log("case".padEnd(34), "totalAvail", "origNodes", "returned", "trunc", "reconcile")
for (const [label, args] of [
  ["file, no filter", { scope: "file", target: "session/session.go", format: "json" }],
  ["file, kinds=[function] (SQL=5)", { scope: "file", target: "session/session.go", symbolKinds: ["function"], format: "json" }],
  ["file, maxNodes=10", { scope: "file", target: "session/session.go", maxNodes: 10, format: "json" }],
  ["file, kinds+maxNodes", { scope: "file", target: "session/session.go", symbolKinds: ["function"], maxNodes: 2, format: "json" }],
  ["module session, maxNodes=5", { scope: "module", target: "session", maxNodes: 5, format: "json" }],
] as any) {
  const { s, d } = await run(args)
  const rec = s.page?.totalReconciliation
  console.log(label.padEnd(34), String(s.totalNodesAvailable).padStart(9), String(s.originalNodes).padStart(9), String(s.returnedNodes).padStart(8), String(s.truncated).padStart(5), JSON.stringify({ scope: rec?.scopeMatches, noise: rec?.noiseRemoved }))
}
