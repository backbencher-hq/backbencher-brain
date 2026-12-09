// W23 GATE — the order must be EXECUTABLE: every step must name one component.
// C1: dependencyOrderPlan exists and covers every ordered name.
// C2: every plan under an ordered name appears exactly once, with its own id.
// C3: a name shared by N plans yields N entries each declaring nameMatches: N.
// C4: every entry's symbolId is a real plan id (not synthesised, not empty).
// C5: sequence AGREES with dependencyOrder (same names, same order).
import { generateMigrationPlans } from "../../../../src/intelligence/migration/migration-engine"

const bettercap = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const sampleapp = "7baab08fedaf7aa67a927f3908243a282e890c15"
const cases = [
  { corpus: bettercap, target: "rust", path: "session/module_param.go", label: "bettercap module_param (5/20 ambiguous)" },
  { corpus: sampleapp, target: "typescript", path: "lib/services/currency", label: "SampleApp currency (5/50 ambiguous)" },
  { corpus: bettercap, target: "rust", path: "session", label: "bettercap session" },
]
let failures = 0
const fail = (m: string) => { failures++; console.log(`FAIL ${m}`) }
const ok = (m: string) => console.log(`ok   ${m}`)

for (const c of cases) {
  const r: any = await generateMigrationPlans(c.corpus, { symbolNames: [], paths: [c.path], targetLanguage: c.target })
  const idp = r.dependencyOrderPlan
  // A GATE DEFECT IS BORN HERE IF THIS ONLY CHECKS PRESENCE: the negative control
  // then skips the assertions that matter. Presence is asserted FIRST, then the
  // entry COUNT is checked against the plans the order names, so a field that
  // exists but collapses collisions cannot pass.
  if (!Array.isArray(idp)) { fail(`${c.label}: C1 dependencyOrderPlan MISSING from the payload`); continue }
  const expectedEntryCount = r.dependencyOrder.reduce(
    (n: number, name: string) => n + r.plans.filter((p: any) => String(p.componentName) === name).length, 0)
  if (idp.length === expectedEntryCount) ok(`${c.label}: C1 dependencyOrderPlan present, ${idp.length} entries = one per ordered plan`)
  else fail(`${c.label}: C1 dependencyOrderPlan has ${idp.length} entries, expected ${expectedEntryCount} (one per ordered plan, not one per name)`)

  const planPlanByName = new Map<string, any[]>()
  for (const p of r.plans) planPlanByName.set(String(p.componentName), [...(planPlanByName.get(String(p.componentName)) ?? []), p])

  // C2 — every plan under an ordered name appears exactly once.
  const seen = new Map<string, number>()
  for (const e of idp) seen.set(e.symbolId, (seen.get(e.symbolId) ?? 0) + 1)
  const expectedIds = r.dependencyOrder.flatMap((n: string) => (planPlanByName.get(n) ?? []).map((p: any) => p.symbolId))
  const dups = [...seen.values()].filter((n) => n > 1).length
  const missing = expectedIds.filter((id: string) => !seen.has(id))
  if (dups === 0 && missing.length === 0) ok(`${c.label}: C2 ${idp.length} entries, every ordered plan exactly once`)
  else fail(`${c.label}: C2 ${dups} duplicated id(s), ${missing.length} missing`)

  // C3 — nameMatches declares the collision, and N plans => N entries.
  let wrong = 0, collisions = 0
  for (const e of idp) {
    const n = planPlanByName.get(e.name)?.length ?? 0
    if (n > 1) collisions++
    if (e.nameMatches !== n) wrong++
  }
  const collisionGroups = [...new Set(idp.filter((e: any) => e.nameMatches > 1).map((e: any) => e.name))]
  const badGroups = collisionGroups.filter((n: string) => idp.filter((e: any) => e.name === n).length !== (planPlanByName.get(n)?.length ?? 0))
  if (wrong === 0 && badGroups.length === 0) ok(`${c.label}: C3 ${collisions} collision entry(ies) declare nameMatches; ${collisionGroups.length} collided name(s) each expanded once per plan`)
  else fail(`${c.label}: C3 ${wrong} wrong nameMatches, ${badGroups.length} group(s) not expanded`)

  // C4 — real ids.
  const realIds = new Set(r.plans.map((p: any) => p.symbolId))
  const fake = idp.filter((e: any) => !e.symbolId || !realIds.has(e.symbolId))
  if (fake.length === 0) ok(`${c.label}: C4 every entry's symbolId is a real plan id`)
  else fail(`${c.label}: C4 ${fake.length} entr(ies) carry a non-plan id`)

  // C5 — sequence agrees with dependencyOrder.
  const seq = idp.map((e: any) => e.name)
  const flattened = r.dependencyOrder.flatMap((n: string) => idp.filter((e: any) => e.name === n).map(() => n))
  if (seq.join("|") === flattened.join("|")) ok(`${c.label}: C5 sequence order matches dependencyOrder`)
  else fail(`${c.label}: C5 sequence disagrees with dependencyOrder`)
}
console.log(failures === 0 ? "\nMIG ORDER IDENTITY: GREEN" : `\nMIG ORDER IDENTITY: RED (${failures} failures)`)
process.exit(failures === 0 ? 0 : 1)
