import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
const r = await h.bb_visualize({ scope: "file", target: "session/session.go", format: "json" }, ctx)
const j = JSON.parse(String(r.content[0].text))
const flat: Record<string, any> = {}
;(function walk(o: any, p: string) {
  for (const k of Object.keys(o ?? {})) {
    const v = o[k], q = p ? p + "." + k : k
    if (v && typeof v === "object" && !Array.isArray(v)) walk(v, q)
    else flat[q] = Array.isArray(v) ? `array[${v.length}]` : v
  }
})(j.summary, "")
for (const k of Object.keys(flat).sort()) console.log(k, "=", JSON.stringify(flat[k]))
