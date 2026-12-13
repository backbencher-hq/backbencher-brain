// Prove the hidden dependent sits exactly at the depth cap, and that raising
// maxDepth recovers it — the causal test, not a correlation.
import { join } from "node:path"
const ROOT = process.cwd()
process.env.BB_NO_AUTO_REFRESH = "1"
process.env.BB_DATA_DIR = ROOT + "/.bbdata-readonly"
const { BrainDatabase } = await import(join(ROOT, "src/brain/database"))
const { graphTraversal } = await import(join(ROOT, "src/intelligence/graph/graph-engine"))
const P = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const raw: any = await BrainDatabase.getRawInstance(P as any, { readonly: true })
const REL = ["calls", "instantiates", "extends", "implements"]
for (const maxDepth of [5, 6, 10]) {
  const r: any = await graphTraversal(P, "get", { direction: "callers", maxDepth, relationshipTypes: REL, timeBudgetMs: 0 })
  const depths: Record<number, number> = {}
  for (const e of r.callers ?? []) depths[e.depth] = (depths[e.depth] ?? 0) + 1
  console.log(`maxDepth=${maxDepth} callers=${(r.callers??[]).length} depthCapped=${r.summary?.depthCapped} distinct-from=${new Set((r.callers??[]).map((e:any)=>e.from)).size} hist=${JSON.stringify(depths)}`)
}
