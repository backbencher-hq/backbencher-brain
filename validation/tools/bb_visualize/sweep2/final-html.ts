import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
const args = { scope: "project", excludePatterns: ["modules"], maxNodes: 50 }
const jr = await h.bb_visualize({ ...args, format: "json" }, ctx)
const tr = await h.bb_visualize({ ...args, format: "text" }, ctx)
const hr = await h.bb_visualize({ ...args, format: "html" }, ctx)
const js = JSON.parse(String(jr.content[0].text)).summary
const html = String(hr.content[0].text)
const at = html.indexOf('\\"declared\\":{')
const start = at + '\\"declared\\":'.length
let depth = 0, end = start
for (let i = start; i < html.length; i++) { const c = html[i]; if (c === "{") depth++; else if (c === "}") { depth--; if (!depth) { end = i + 1; break } } }
const decl = JSON.parse(html.slice(start, end).replace(/\\"/g, '"').replace(/\\\\/g, "\\"))
const txt = String(tr.content[0].text)
console.log("json  totalNodesAvailable:", js.totalNodesAvailable)
console.log("html  declared.totalNodesAvailable:", decl.totalNodesAvailable, "| agree:", decl.totalNodesAvailable === js.totalNodesAvailable)
console.log("html  originalNodes:", decl.originalNodes, "json:", js.originalNodes, "| agree:", decl.originalNodes === js.originalNodes)
console.log("text  carries the corrected total:", txt.includes(String(js.totalNodesAvailable)))
console.log("text  line:", (txt.split("\n").find((l) => l.includes("available:")) ?? "").trim().slice(0, 130))
