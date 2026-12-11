const started = Date.now()
const orig = globalThis.setTimeout
globalThis.setTimeout = function (fn, ms, ...rest) {
  if (ms >= 1000) process.stderr.write(`TIMER ${ms}ms at t+${Date.now()-started}\n${new Error().stack.split("\n").slice(1,6).join("\n")}\n`)
  return orig(fn, ms, ...rest)
}
const [{ createToolHandlers }, { getProjectId }, { BrainDatabase }] = await Promise.all([
  import("<corpus-root>/mcp/backbencher-brain/dist/chunk-4LPMKKXU.js"),
  import("<corpus-root>/mcp/backbencher-brain/dist/index.js"),
  import("<corpus-root>/mcp/backbencher-brain/dist/chunk-AGZFKR7V.js"),
])
const pid = getProjectId("<corpus-root>/SampleApp")
await BrainDatabase.getRawInstance(pid, { readonly: true })
await createToolHandlers()["bb_edit"]({"mode":"update","symbolName":"dispose","filePath":"_dev/m95_3000_visual_matrix.dart","lineStart":167,"newContent":"void dispose() {}","dryRun":true}, { projectPath: "<corpus-root>/SampleApp", projectId: pid })
process.stderr.write("handler done at " + (Date.now()-started) + "\n")
process.exit(0)
