// IMP-021 floor proof: the published total is a SAMPLE, not a census.
// Walks the same root through the SAME public component (computeImpact) with the
// engine's fan-out budget raised, and shows the engine total rising. Nothing here
// monkey-patches the tool: it drives `graphTraversal` with a bigger budget and
// compares what it measures to what the public door published.
import { writeFileSync } from "node:fs"
import { join } from "node:path"

const ROOT = process.cwd()
process.env.BB_NO_AUTO_REFRESH = "1"
process.env.BB_DATA_DIR = ROOT + "/.bbdata-readonly"
const CORPUS = "<corpus-root>/bettercap"
const P = "4c7590f1cba319aac298a50453c0ec440f2dc857"

const { BrainDatabase } = await import(join(ROOT, "src/brain/database"))
const { graphTraversal } = await import(join(ROOT, "src/intelligence/graph/graph-engine"))
const raw: any = await BrainDatabase.getRawInstance(P as any, { readonly: true })

const REL = ["calls", "instantiates", "extends", "implements"]
const out: any[] = []
for (const symbol of ["Exec", "Session", "NewBoolParameter"]) {
  const perBudget: any[] = []
  for (const budget of [50, 200, 1000, 5000]) {
    const r: any = await graphTraversal(P, symbol, {
      direction: "callers",
      maxDepth: 5,
      relationshipTypes: REL,
      timeBudgetMs: 0, // no clock bound: isolate the fan-out budget
      callerBudget: budget,
    })
    const s = r.summary ?? {}
    perBudget.push({
      callerBudget: budget,
      totalCallers: s.totalCallers ?? null,
      callerBudgetExhausted: s.callerBudgetExhausted ?? null,
      totalsAreLowerBounds: s.totalsAreLowerBounds ?? null,
      truncationReasons: s.truncationReasons ?? s.truncationReason ?? null,
      distinctDependents: (r.callers ?? []).length,
    })
  }
  out.push({ symbol, perBudget })
  const first = perBudget[0]!
  const last = perBudget[perBudget.length - 1]!
  console.log(
    `${symbol.padEnd(16)} budget ${first.callerBudget}->${last.callerBudget}: total ${first.totalCallers} -> ${last.totalCallers} ` +
      `(${first.totalCallers !== last.totalCallers ? "ROSE — a floor" : "unchanged"})`,
  )
  for (const b of perBudget) console.log(`   budget=${String(b.callerBudget).padStart(5)} total=${String(b.totalCallers).padStart(5)} exhausted=${String(b.callerBudgetExhausted).padEnd(5)} lower=${String(b.totalsAreLowerBounds).padEnd(5)}`)
}
writeFileSync(join(ROOT, "validation/tools/bb_impact/evidence/IMP-021-floor-proof.json"), JSON.stringify({ corpus: CORPUS, project: P, out }, null, 2))
console.log("\nwrote validation/tools/bb_impact/evidence/IMP-021-floor-proof.json")
