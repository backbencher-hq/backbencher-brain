import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
const r = await h.bb_visualize({ scope: "symbol", target: "CookieTracker", maxNodes: 200, maxLinks: 5000, format: "json" }, ctx)
const j = JSON.parse(String(r.content[0].text))
const d = j.data
console.log("LINK KEYS:", JSON.stringify(Object.keys(d.links[0] ?? {})))
console.log("NODE KEYS:", JSON.stringify(Object.keys(d.nodes[0] ?? {})))
console.log("sample link:", JSON.stringify(d.links[0]))
console.log("sample node:", JSON.stringify(d.nodes[0]))
