const started = Date.now()
const stage = process.argv[2]
process.on("exit", () => process.stderr.write(`[${stage}] EXIT at ${Date.now()-started} ms\n`))
if (stage === "imports") {
  await Promise.all([
    import("<corpus-root>/mcp/backbencher-brain/dist/chunk-4LPMKKXU.js"),
    import("<corpus-root>/mcp/backbencher-brain/dist/index.js"),
    import("<corpus-root>/mcp/backbencher-brain/dist/chunk-AGZFKR7V.js"),
  ])
} else if (stage === "imports+db") {
  const [{ getProjectId }, { BrainDatabase }] = await Promise.all([
    import("<corpus-root>/mcp/backbencher-brain/dist/index.js"),
    import("<corpus-root>/mcp/backbencher-brain/dist/chunk-AGZFKR7V.js"),
  ])
  await BrainDatabase.getRawInstance(getProjectId("<corpus-root>/SampleApp"), { readonly: true })
} else if (stage === "handlers-only") {
  const { createToolHandlers } = await import("<corpus-root>/mcp/backbencher-brain/dist/chunk-4LPMKKXU.js")
  createToolHandlers()
  process.stderr.write("handlers created\n")
} else if (stage === "full") {
  const [{ createToolHandlers }, { getProjectId }, { BrainDatabase }] = await Promise.all([
    import("<corpus-root>/mcp/backbencher-brain/dist/chunk-4LPMKKXU.js"),
    import("<corpus-root>/mcp/backbencher-brain/dist/index.js"),
    import("<corpus-root>/mcp/backbencher-brain/dist/chunk-AGZFKR7V.js"),
  ])
  const pid = getProjectId("<corpus-root>/SampleApp")
  await BrainDatabase.getRawInstance(pid, { readonly: true })
  await createToolHandlers()["bb_edit"]({"mode":"update","symbolName":"dispose","filePath":"_dev/m95_3000_visual_matrix.dart","lineStart":167,"newContent":"void dispose() {}","dryRun":true}, { projectPath: "<corpus-root>/SampleApp", projectId: pid })
  process.stderr.write("handler done at " + (Date.now()-started) + " ms\n")
}
