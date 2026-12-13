import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
const FIELDS = ["totalNodesAvailable","originalNodes","originalLinks","maxNodes","maxLinks","truncated","offset","nextOffset","returnedNodes","returnedLinks","scope","target","layout"]
for (const args of [
  { scope: "file", target: "session/session.go", maxNodes: 10 },
  { scope: "file", target: "session/session.go", maxNodes: 200 },
  { scope: "module", target: "session", maxNodes: 5 },
]) {
  const jr = await h.bb_visualize({ ...args, format: "json" }, ctx)
  const ts = await h.bb_visualize({ ...args, format: "text" }, ctx)
  const hr = await h.bb_visualize({ ...args, format: "html" }, ctx)
  const js = JSON.parse(String(jr.content[0].text)).summary
  const html = String(hr.content[0].text)
  const at = html.indexOf('\\"declared\\":{')
  const start = at + '\\"declared\\":'.length
  // the payload is JSON-escaped inside a script tag; unescape and brace-match
  let depth = 0, end = start
  for (let i = start; i < html.length; i++) {
    const ch = html[i]
    if (ch === "{") depth++
    else if (ch === "}") { depth--; if (depth === 0) { end = i + 1; break } }
  }
  const raw = html.slice(start, end).replace(/\\"/g, '"').replace(/\\\\/g, "\\")
  const decl = JSON.parse(raw)
  const diffs: string[] = []
  for (const f of FIELDS) {
    if (JSON.stringify(decl[f]) !== JSON.stringify(js[f])) diffs.push(`${f}: html=${JSON.stringify(decl[f])} json=${JSON.stringify(js[f])}`)
  }
  const textHas = (v: any) => String(ts.content[0].text).includes(String(v))
  console.log(`\n${args.scope}:${args.target} maxNodes=${args.maxNodes}`)
  console.log(`  html-vs-json diffs: ${diffs.length === 0 ? "NONE (all 13 fields agree)" : diffs.join(" | ")}`)
  console.log(`  text mentions total=${textHas(js.totalNodesAvailable)} returned=${textHas(js.returnedNodes)}`)
}
