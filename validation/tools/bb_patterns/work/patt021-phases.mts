process.env.BB_NO_AUTO_REFRESH = "1"
const { detectOrphans } = await import("../../../../src/intelligence/patterns/orphans")
const r: any = await detectOrphans("4c7590f1cba319aac298a50453c0ec440f2dc857" as any, {
  rules: ["orphaned_function", "orphaned_class", "orphaned_file"], maxResults: 5, timeBudgetMs: 0,
})
const pm = r.summary.budget.phaseMs
for (const [k, v] of Object.entries(pm).sort((a: any, b: any) => b[1] - a[1])) console.log(String(k).padEnd(22), v, "ms")
console.log("TOTAL", Object.values(pm).reduce((a: any, b: any) => a + b, 0), "ms")
console.log("blindspot:", JSON.stringify(r.summary.dispatchBlindSpot && { u: r.summary.dispatchBlindSpot.uniqueName, a: r.summary.dispatchBlindSpot.ambiguousName }))
