import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
const r = await h.bb_visualize({ scope: "file", target: "session/session.go", format: "json" }, ctx)
const j = JSON.parse(String(r.content[0].text))
// Where does `considered` live, if anywhere?
const find = (o: any, want: string, p = ""): string[] => {
  const out: string[] = []
  if (o && typeof o === "object") {
    for (const k of Object.keys(o)) {
      const q = p ? p + "." + k : k
      if (k === want) out.push(q)
      out.push(...find(o[k], want, q))
    }
  }
  return out
}
console.log("paths to 'considered' anywhere in the answer:", JSON.stringify(find(j, "considered")))
console.log("data keys:", Object.keys(j.data ?? {}))
console.log("summary keys:", Object.keys(j.summary ?? {}).join(", "))
