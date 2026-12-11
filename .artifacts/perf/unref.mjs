const started = Date.now()
const mode = process.argv[2] || "plain"
if (mode === "unref") {
  const orig = globalThis.setTimeout
  globalThis.setTimeout = function (fn, ms, ...rest) {
    const h = orig(fn, ms, ...rest)
    if (ms >= 1000) h.unref?.()
    return h
  }
}
const [{ createToolHandlers }, { getProjectId }, { BrainDatabase }] = await Promise.all([
  import("<corpus-root>/mcp/backbencher-brain/dist/chunk-4LPMKKXU.js"),
  import("<corpus-root>/mcp/backbencher-brain/dist/index.js"),
  import("<corpus-root>/mcp/backbencher-brain/dist/chunk-AGZFKR7V.js"),
])
const pid = getProjectId("<corpus-root>/SampleApp")
await BrainDatabase.getRawInstance(pid, { readonly: true })
await createToolHandlers()["bb_edit"]({"mode":"update","symbolName":"dispose","filePath":"_dev/m95_3000_visual_matrix.dart","lineStart":167,"newContent":"void dispose() {}","dryRun":true}, { projectPath: "<corpus-root>/SampleApp", projectId: pid })
process.stderr.write(`[${mode}] handler done t+${Date.now()-started}\n`)
process.on("exit", () => process.stderr.write(`[${mode}] EXIT t+${Date.now()-started}\n`))
