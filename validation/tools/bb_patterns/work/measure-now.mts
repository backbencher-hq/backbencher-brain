// PATT-001 in-process measurement on whatever index is readable right now.
process.env.BB_NO_AUTO_REFRESH = "1"
const dir = process.argv[2]!
const { getProjectId } = await import("../../../../src/cli/index")
const { indexProjectParallel } = await import("../../../../src/ast/parallel-indexer")
const { detectOrphans } = await import("../../../../src/intelligence/patterns/orphans")
const { BrainDatabase } = await import("../../../../src/brain/database")
const projectId = getProjectId(dir)
// index if absent
try { await detectOrphans(projectId as any, { minConfidence: 0, maxResults: 2, timeBudgetMs: 1 }) }
catch { await indexProjectParallel(projectId, dir, {}); }
for (let i = 0; i < 3; i++) {
  const t0 = Date.now()
  const rep = await detectOrphans(projectId as any, { minConfidence: 0, maxResults: 2, timeBudgetMs: 0 })
  const wall = Date.now() - t0
  const b: any = (rep.summary as any).budget
  const sum = Object.values(b?.phaseMs ?? {}).reduce((a: any, x: any) => a + x, 0) as number
  console.log(`run ${i}: WALL=${wall}ms census=${rep.summary.total} gatedPhases=${sum}ms ungated=${wall-sum}ms`)
  console.log(`        phaseMs=${JSON.stringify(b?.phaseMs)}`)
}
BrainDatabase.closeAll()
