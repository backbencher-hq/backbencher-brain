// Is the bb_edit WORK slow, or the teardown? Measure both, and the work alone.
import { readdirSync, readFileSync } from "node:fs"
const DIST = "<corpus-root>/mcp/backbencher-brain/dist"
const chunkDefining = (name) => { for (const f of readdirSync(DIST)) if (f.endsWith(".js") && readFileSync(DIST+"/"+f,"utf8").includes("function "+name+"(")) return DIST+"/"+f; throw new Error(name) }
const [{ createToolHandlers }, { getProjectId }, { BrainDatabase }] = await Promise.all([
  import(chunkDefining("createToolHandlers")), import(DIST+"/index.js"), import(chunkDefining("getRawInstance")),
])
const pid = getProjectId("<corpus-root>/SampleApp")
await BrainDatabase.getRawInstance(pid, { readonly: true })
const call = () => { const a = performance.now(); return createToolHandlers()["bb_edit"]({"mode":"update","symbolName":"dispose","filePath":"_dev/m95_3000_visual_matrix.dart","lineStart":167,"newContent":"void dispose() {}",dryRun:true}, { projectPath: "<corpus-root>/SampleApp", projectId: pid }).then(r => ({ ms: performance.now()-a, bytes: r.content.map(c=>c.text).join("").length })) }
const w = await call(); console.log("warm (grammar load included):", w.ms.toFixed(0), "ms", w.bytes, "bytes")
for (let i = 0; i < 4; i++) { const r = await call(); console.log("run", i, r.ms.toFixed(0), "ms") }
const exitAt = Date.now()
process.on("exit", () => process.stderr.write(`PROCESS EXIT after work: ${Date.now()-exitAt} ms\n`))
