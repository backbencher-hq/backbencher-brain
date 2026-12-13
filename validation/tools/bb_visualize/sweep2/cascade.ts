import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
// Item 3: a class-like symbol (struct/class) whose METHOD does the calling.
const r = await h.bb_visualize({ scope: "symbol", target: "CookieTracker", maxNodes: 200, maxLinks: 5000, format: "json" }, ctx)
const j = JSON.parse(String(r.content[0].text))
const d = j.data, s = j.summary
console.log("returned nodes:", d.nodes.length, "links:", d.links.length)
console.log("ownerCascade:", JSON.stringify(d.considered?.ownerCascade))
const folded = (d.links ?? []).filter((l: any) => l.ownerCascade)
console.log("edges marked ownerCascade:", folded.length)
for (const e of folded.slice(0, 3)) console.log("  folded:", JSON.stringify({ from: e.from, to: e.to, type: e.type, matchedMembers: e.ownerCascade?.matchedMembers }))
