import { readdirSync, readFileSync } from "node:fs"
const DIST = "<corpus-root>/mcp/backbencher-brain/dist"
function chunkDefining(name) {
  for (const f of readdirSync(DIST)) {
    if (!f.endsWith(".js")) continue
    if (readFileSync(DIST + "/" + f, "utf8").includes("function " + name + "(")) return DIST + "/" + f
  }
  throw new Error("no chunk defines " + name)
}
const started = Date.now()
const armed = []
const origST = globalThis.setTimeout
globalThis.setTimeout = function (fn, ms, ...rest) {
  const h = origST(fn, ms, ...rest)
  if (ms >= 500) armed.push({ ms, h, stack: new Error().stack.split("\n").slice(2, 4).join(" | ") })
  return h
}
const [{ createToolHandlers }, { getProjectId }, { BrainDatabase }] = await Promise.all([
  import(chunkDefining("createToolHandlers")),
  import(DIST + "/index.js"),
  import(chunkDefining("getRawInstance")),
])
const pid = getProjectId("<corpus-root>/SampleApp")
await BrainDatabase.getRawInstance(pid, { readonly: true })
await createToolHandlers()["bb_edit"]({"mode":"update","symbolName":"dispose","filePath":"_dev/m95_3000_visual_matrix.dart","lineStart":167,"newContent":"void dispose() {}",dryRun:true}, { projectPath: "<corpus-root>/SampleApp", projectId: pid })
const still = armed.filter(a => a.h && a.h._destroyed === false)
console.log("handler done t+" + (Date.now()-started))
console.log("long timers created:", armed.length, "STILL ARMED:", still.length)
for (const a of still) console.log("  ", a.ms + "ms", a.stack.slice(0, 180))
process.exit(0)
