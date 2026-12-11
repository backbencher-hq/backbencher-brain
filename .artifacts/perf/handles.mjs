const started = Date.now()
const [{ createToolHandlers }, { getProjectId }, { BrainDatabase }] = await Promise.all([
  import("<corpus-root>/mcp/backbencher-brain/dist/chunk-4LPMKKXU.js"),
  import("<corpus-root>/mcp/backbencher-brain/dist/index.js"),
  import("<corpus-root>/mcp/backbencher-brain/dist/chunk-AGZFKR7V.js"),
])
const tool = process.argv[2], root = process.argv[3], args = JSON.parse(process.argv[4])
const pid = getProjectId(root)
await BrainDatabase.getRawInstance(pid, { readonly: true })
await createToolHandlers()[tool](args, { projectPath: root, projectId: pid })
const h = process._getActiveHandles().map(x => x.constructor?.name)
const reqs = process._getActiveRequests().map(x => x.constructor?.name)
console.log("active handles:", JSON.stringify(h))
console.log("active requests:", JSON.stringify(reqs))
console.log("exit at", Date.now() - started, "ms")
