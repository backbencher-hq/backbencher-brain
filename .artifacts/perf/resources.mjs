const started = Date.now()
const [{ createToolHandlers }, { getProjectId }, { BrainDatabase }] = await Promise.all([
  import("<corpus-root>/mcp/backbencher-brain/dist/chunk-4LPMKKXU.js"),
  import("<corpus-root>/mcp/backbencher-brain/dist/index.js"),
  import("<corpus-root>/mcp/backbencher-brain/dist/chunk-AGZFKR7V.js"),
])
const pid = getProjectId("<corpus-root>/SampleApp")
await BrainDatabase.getRawInstance(pid, { readonly: true })
await createToolHandlers()["bb_edit"]({"mode":"update","symbolName":"dispose","filePath":"_dev/m95_3000_visual_matrix.dart","lineStart":167,"newContent":"void dispose() {}","dryRun":true}, { projectPath: "<corpus-root>/SampleApp", projectId: pid })
process.stderr.write("handler done at " + (Date.now()-started) + "ms\n")
let n = 0
const iv = setInterval(() => {
  process.stderr.write("t+" + (Date.now()-started) + " resources=" + JSON.stringify(process.getActiveResourcesInfo()) + "\n")
  if (++n > 8) { clearInterval(iv); process.exit(0) }
}, 1200)
process.stderr.write("after-interval resources=" + JSON.stringify(process.getActiveResourcesInfo()) + "\n")
