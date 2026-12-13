const engine: any = await import("<corpus-root>/mcp/backbencher-brain/src/intelligence/graph/graph-engine")
const PID = "4c7590f1cba319aac298a50453c0ec440f2dc857"
// DECISIVE TEST FOR OPTION (b). Deriving the fan-out budget from edgeLimit raises
// the budget whenever edgeLimit rises. If that produces MORE engine edges, the
// payload grows and the byte fitter must drop MORE rows — making GRPH-013 worse.
// Hold edgeLimit FIXED and move ONLY the budget: that isolates (b)'s effect.
console.log("edgeLimit held fixed; only the fan-out budget moves:")
for (const el of [200, 500]) {
  for (const budget of [50, el]) {
    const g: any = await engine.graphTraversal(PID, "Run", {
      direction: "both", edgeLimit: el, maxEdges: 5000, timeBudgetMs: 0,
      callerBudget: budget, calleeBudget: budget,
    })
    const s = g.summary
    console.log(`  edgeLimit=${String(el).padEnd(4)} budget=${String(budget).padEnd(4)} engineEdges=${String(g.callers.length + g.callees.length).padStart(5)} (${budget === 50 ? "CURRENT" : "OPTION-B"})`)
  }
}
