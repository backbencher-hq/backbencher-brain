import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
const run = async (args: any) => {
  const r = await h.bb_visualize({ scope: "project", maxNodes: 50, maxLinks: 5000, format: "json", ...args }, ctx)
  const j = JSON.parse(String(r.content[0].text))
  return { s: j.summary, ex: j.data.excluded }
}
// Item 5: `excluded` must be COUNTED and the patterns NAMED, including when empty.
console.log("A) default patterns, project scope:")
const a = await run({})
console.log("   excluded:", JSON.stringify(a.ex))
console.log("   totalRender:", a.s.totalNodesAvailable)

console.log("\nB) a pattern that MATCHES nothing (must be counted as 0, not omitted):")
const b = await run({ excludePatterns: ["zzz_no_such_segment_zzz"] })
console.log("   excluded:", JSON.stringify(b.ex))

console.log("\nC) exclusion is PRESENT and counted when a real pattern bites:")
const c = await run({ excludePatterns: ["modules"] })
console.log("   excluded:", JSON.stringify(c.ex))
console.log("   totalNodesAvailable with-exclusion:", c.s.totalNodesAvailable, "without:", a.s.totalNodesAvailable)
