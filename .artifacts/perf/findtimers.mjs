const started = Date.now()
const created = []
const origST = globalThis.setTimeout, origSI = globalThis.setInterval
globalThis.setTimeout = function (fn, ms, ...rest) {
  const h = origST(fn, ms, ...rest)
  if (ms >= 1000) created.push({ kind: "timeout", ms, h, stack: new Error().stack.split("\n").slice(2, 5).join(" | ") })
  return h
}
const [{ createToolHandlers }, { getProjectId }, { BrainDatabase }] = await Promise.all([
  import("<corpus-root>/mcp/backbencher-brain/dist/chunk-4LPMKKXU.js"),
  import("<corpus-root>/mcp/backbencher-brain/dist/index.js"),
  import("<corpus-root>/mcp/backbencher-brain/dist/chunk-AGZFKR7V.js"),
])
const pid = getProjectId("<corpus-root>/SampleApp")
await BrainDatabase.getRawInstance(pid, { readonly: true })
await createToolHandlers()["bb_edit"]({"mode":"update","symbolName":"dispose","filePath":"_dev/m95_3000_visual_matrix.dart","lineStart":167,"newContent":"void dispose() {}",dryRun:true}, { projectPath: "<corpus-root>/SampleApp", projectId: pid })
// Which of the >1s timers are still armed?
const armed = created.filter(c => c.h && c.h._destroyed === false)
console.log("created long timers:", created.length, "still armed:", armed.length)
for (const a of armed) console.log(a.kind, a.ms + "ms", "→", a.stack.slice(0, 220))
process.exit(0)
