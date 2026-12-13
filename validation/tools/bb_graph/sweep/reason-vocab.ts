import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/intelligence/graph/graph-engine"))
const g = mod.graphTraversal
const PID = "4c7590f1cba319aac298a50453c0ec440f2dc857"
// Every reason the walk can publish, harvested by forcing each bound in turn.
const seen = new Set<string>()
const runs = [
  { direction: "callers", timeBudgetMs: 0, edgeLimit: 5 },
  { direction: "callees", timeBudgetMs: 0, edgeLimit: 5 },
  { direction: "both", timeBudgetMs: 0, edgeLimit: 5, maxEdges: 1 },
  { direction: "both", timeBudgetMs: 1, edgeLimit: 5000 },
  { direction: "callers", timeBudgetMs: 0, edgeLimit: 5000, maxEdges: 5000 },
  { direction: "callers", timeBudgetMs: 0, edgeLimit: 5000, maxEdges: 3 },
]
for (const args of runs) {
  const r: any = await g(PID, "Run", args)
  for (const x of r.summary.truncationReasons ?? []) seen.add(String(x))
}
console.log("REASON VOCABULARY OBSERVED:", JSON.stringify([...seen].sort(), null, 1))
