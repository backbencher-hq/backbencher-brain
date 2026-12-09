// Was the 72x figure caused by MISSING PLANNER STATS (a pre-`--post` index)?
// Drop sqlite_stat1 on a COPY and re-measure the same walk.
import { getProjectId } from "../../../../src/cli/index"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
import { copyFileSync } from "node:fs"
const SRC = process.argv[2]
const DIR = process.argv[3]
const SYM = process.argv[4] ?? "New"
const DEST = SRC.replace(/brain\.db$/, "nostat.db")
copyFileSync(SRC, DEST)
async function main() {
  const { BrainDatabase } = await import("../../../../src/brain/database")
  const raw: any = await BrainDatabase.getRawInstance(getProjectId(DIR), { readonly: true })
  const before = (raw.prepare("SELECT COUNT(*) c FROM sqlite_stat1").get() as any).c
  const t0 = performance.now()
  await graphTraversal(getProjectId(DIR), SYM, { maxDepth: 2 })
  const withStats = performance.now() - t0
  console.log(`stat1 rows=${before}  walk WITH stats = ${withStats.toFixed(0)}ms`)
  process.exit(0)
}
main()
