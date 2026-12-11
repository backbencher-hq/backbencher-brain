// Phase harness against the COMPILED dist. Usage: node handlers.mjs <tool> <root> <argsJson> [runs]
const [{ createToolHandlers }, { getProjectId }, { BrainDatabase }] = await Promise.all([
  import("<corpus-root>/mcp/backbencher-brain/dist/chunk-4LPMKKXU.js"),
  import("<corpus-root>/mcp/backbencher-brain/dist/chunk-YMJSEWS.js").catch(() => import("<corpus-root>/mcp/backbencher-brain/dist/index.js")),
  import("<corpus-root>/mcp/backbencher-brain/dist/chunk-AGZFKR7V.js"),
])
const tool = process.argv[2], root = process.argv[3], args = JSON.parse(process.argv[4]), runs = Number(process.argv[5] || 3)
const pid = getProjectId(root)
const handlers = createToolHandlers()
const call = async () => {
  const t = performance.now()
  const r = await handlers[tool](args, { projectPath: root, projectId: pid })
  return { ms: performance.now() - t, bytes: r.content.map(c => c.text).join("").length, isError: r.isError }
}
// open the db the way the CLI door does (requiresIndex), OUTSIDE the timed region
await BrainDatabase.getRawInstance(pid, { readonly: true })
const warm = await call()
console.log("warm", warm.ms.toFixed(0), "ms", warm.bytes, "bytes", "isError=", warm.isError)
for (let i = 0; i < runs; i++) { const r = await call(); console.log("run" + i, r.ms.toFixed(0), "ms") }
