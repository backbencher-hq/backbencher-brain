const mod: any = await import("<corpus-root>/mcp/backbencher-brain/src/intelligence/graph/graph-engine")
const PID = "4c7590f1cba319aac298a50453c0ec440f2dc857"
// The docs claim: depthCapped:true means "raise maxDepth for more", and a walk
// that exhausted the STORE must NOT say that. Verify both directions, because a
// flag that is always true would be as useless as one that is always false.
for (const [sym, symD] of [["Run", 0], ["Exec", 0], ["Run", 8]] as any) {}
const cases: Array<[string, string, number]> = [
  ["Run (deep)", "Run", 1],
  ["Run (deep)", "Run", 3],
  ["Run (deep)", "Run", 8],
  ["Exec (shallow)", "Exec", 1],
  ["Exec (shallow)", "Exec", 10],
]
for (const [label, sym, d] of cases) {
  const r: any = await mod.graphTraversal(PID, sym, { direction: "callees", maxDepth: d, timeBudgetMs: 0, edgeLimit: 5000, maxEdges: 5000, callerBudget: 5000, calleeBudget: 5000 })
  const s = r.summary
  // "raise maxDepth for more" is only honest if raising it REALLY returns more.
  const higher: any = await mod.graphTraversal(PID, sym, { direction: "callees", maxDepth: Math.min(10, d + 1), timeBudgetMs: 0, edgeLimit: 5000, maxEdges: 5000, callerBudget: 5000, calleeBudget: 5000 })
  const gains = higher.summary.totalCallees > s.totalCallees
  const honest = s.depthCapped === gains
  console.log(`${label.padEnd(16)} d=${String(d).padEnd(2)} capped=${String(s.depthCapped).padEnd(5)} raisingGains=${String(gains).padEnd(5)} flagHonest=${honest}`)
}
