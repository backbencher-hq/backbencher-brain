// How much of the published figure is POST-SCAN handler work?
process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const { detectOrphans } = await import("<corpus-root>/mcp/backbencher-brain/src/intelligence/patterns/orphans")
const b = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
const { BrainDatabase } = await import("<corpus-root>/mcp/backbencher-brain/src/brain/database")
// Reproduce the handler's post-scan steps to size them.
const t0 = performance.now()
const report: any = await detectOrphans(projectId as any, { maxResults: 5, timeBudgetMs: 60000 })
const scanMs = performance.now() - t0
const items = report.findings.slice(0, 5)
const t1 = performance.now()
const db = new BrainDatabase()
const t2 = performance.now()
console.log(`engine scan            : ${scanMs.toFixed(0)} ms`)
console.log(`BrainDatabase open     : ${(t2-t1).toFixed(0)} ms`)
