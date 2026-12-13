import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
// Does `considered` appear in ANY format/scope? The descriptor claims it is a
// top-level declaration of what the answer read.
for (const args of [
  { scope: "file", target: "session/session.go", format: "json" },
  { scope: "project", format: "json" },
  { scope: "module", target: "session", format: "json" },
]) {
  try {
    const r = await h.bb_visualize(args, ctx)
    const j = JSON.parse(String(r.content[0].text))
    const s = j.summary ?? {}
    console.log(`${args.scope.padEnd(8)} considered=${typeof s.considered} page=${typeof s.page} originalNodes=${JSON.stringify(s.originalNodes)}`)
  } catch (e: any) { console.log(args.scope, "ERR", e.message.slice(0,90)) }
}
// and text format
const t = await h.bb_visualize({ scope: "file", target: "session/session.go", format: "text" }, ctx)
const txt = String(t.content[0].text)
console.log("text format mentions 'considered':", txt.includes("considered"))
