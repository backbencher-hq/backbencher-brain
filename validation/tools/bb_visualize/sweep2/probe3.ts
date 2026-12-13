import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
const r = await h.bb_visualize({ scope: "file", target: "session/session.go", format: "json" }, ctx)
const j = JSON.parse(String(r.content[0].text))
const s = j.summary
// What the DESCRIPTOR promises vs what the payload carries.
console.log("descriptor says summary.truncation.originalNodes :", JSON.stringify(s.truncation?.originalNodes), "(truncation is", typeof s.truncation, ")")
console.log("payload actually has summary.originalNodes      :", JSON.stringify(s.originalNodes))
console.log("descriptor says summary.considered.page.*       :", JSON.stringify(s.considered?.page), "(considered is", typeof s.considered, ")")
console.log("payload actually has summary.page.*             :", JSON.stringify({number:s.page?.number, total:s.page?.total}))
console.log("descriptor says summary.nodes                   :", JSON.stringify(s.nodes))
console.log("payload actually has summary.returnedNodes      :", JSON.stringify(s.returnedNodes))
console.log("excluded present?                               :", JSON.stringify(s.excluded))
