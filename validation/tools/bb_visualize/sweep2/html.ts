import { writeFileSync } from "node:fs"
import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
const args = { scope: "file", target: "session/session.go", format: "html" }
const r = await h.bb_visualize(args, ctx)
const html = String(r.content[0].text)
writeFileSync("validation/tools/bb_visualize/sweep2/artifact.html", html)
console.log("html bytes:", html.length)
// find the machine-readable payload
const idx = html.indexOf('"declared"')
console.log("has 'declared' marker:", idx >= 0)
if (idx >= 0) console.log("context:", html.slice(Math.max(0, idx - 120), idx + 700).replace(/\s+/g, " "))
