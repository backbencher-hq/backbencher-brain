import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
const r = await h.bb_visualize({ scope: "file", target: "session/session.go", format: "json" }, ctx)
const j = JSON.parse(String(r.content[0].text))
console.log("data keys:", Object.keys(j.data ?? {}).join(", "))
console.log("data.truncation:", JSON.stringify(j.data?.truncation))
console.log("data.considered.page:", JSON.stringify(j.data?.considered?.page))
console.log("data.considered.ownerCascade:", JSON.stringify(j.data?.considered?.ownerCascade))
