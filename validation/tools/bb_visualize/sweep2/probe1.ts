import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
const r = await h.bb_visualize({ scope: "file", target: "session/session.go", format: "json" }, ctx)
const j = JSON.parse(String(r.content[0].text))
console.log("top keys:", Object.keys(j))
const s = j.summary ?? {}
for (const k of ["totalNodesAvailable","nodes","maxNodes","maxLinks","offset","nextOffset","truncated","truncationReason","payloadBytes"]) console.log(" ", k, "=", JSON.stringify(s[k]))
console.log(" truncation:", JSON.stringify(s.truncation))
console.log(" considered keys:", Object.keys(s.considered ?? {}))
console.log(" data nodes:", (j.data?.nodes ?? []).length, "links:", (j.data?.links ?? []).length)
