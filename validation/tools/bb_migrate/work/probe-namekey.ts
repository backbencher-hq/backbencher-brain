// ANSWER QUALITY: is `dependencyOrder` EXECUTABLE when a name has several plans?
// The order is built from plan NAMES, not symbol ids. If 7 distinct `session`
// symbols exist, the order's bare "session" entry names none of them.
import { generateMigrationPlans } from "../../../../src/intelligence/migration/migration-engine"
const [projectId, tl, value] = [process.argv[2], process.argv[3] ?? "rust", process.argv[4] ?? "session"]
const r = await generateMigrationPlans(projectId, { symbolNames: [], paths: [value], targetLanguage: tl })
const plansByName = new Map<string, any[]>()
for (const p of r.plans) plansByName.set(String(p.componentName), [...(plansByName.get(String(p.componentName)) ?? []), p])
const order = r.dependencyOrder
const ambiguous = order.filter((n: string) => (plansByName.get(n)?.length ?? 0) > 1)
// Does the payload offer an id-keyed order? cohort.wavePlan is id-keyed but by WAVE.
const anyIdKeyedOrder = Object.keys(r).some((k) => k.toLowerCase().includes("order") && k !== "dependencyOrder")
console.log(JSON.stringify({
  plans: r.plans.length,
  distinctNames: plansByName.size,
  orderLength: order.length,
  orderEntriesNamingMoreThanOnePlan: ambiguous.length,
  ambiguousOrderEntries: ambiguous.slice(0, 10),
  exampleCollision: ambiguous.length ? plansByName.get(ambiguous[0])!.map((p: any) => ({ id: p.symbolId, file: p.sourceFile, line: p.sourceLine })) : [],
  idKeyedOrderFieldExists: anyIdKeyedOrder,
  wavePlanIsIdKeyed: r.cohort.wavePlan.every((w: any) => w.symbols.every((s: any) => typeof s.symbolId === "string")),
}, null, 2))
