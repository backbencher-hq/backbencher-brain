// IMP-021, the decisive question: is `summary.totalCountIfKnown` itself a FLOOR,
// or is it measured by a walk that is not caller-budget-bounded?
//
// My first floor proof measured `graphTraversal`'s `totalCallers` (the ENGINE's
// total), which is a DIFFERENT population from `bb_impact`'s
// `totalCountIfKnown` (the COMPONENT's completeness walk). Comparing the first
// and concluding the second is a floor would be exactly the "measure the wrong
// population" error this campaign keeps recording. This probe compares the
// published total against an independent unbounded BFS over the same rows.
import { join } from "node:path"
import { execFileSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import { walk, idsForName } from "./ground-truth"

const ROOT = process.cwd()
const CORPUS = "<corpus-root>/bettercap"

function call(symbol: string): any {
  return JSON.parse(
    execFileSync("node", ["bin/bb", "tool", "bb_impact", "--dir", CORPUS, "--args", JSON.stringify({ symbol })], {
      cwd: ROOT,
      env: { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_DATA_DIR: ".bbdata-readonly" },
      maxBuffer: 64 * 1024 * 1024,
      encoding: "utf8",
    }),
  )
}

const rows: any[] = []
for (const symbol of ["Exec", "Session", "NewBoolParameter", "NewArpSpoofer", "createMockLAN"]) {
  const p = call(symbol)
  if (p?.isError) continue
  const s = p.summary
  const rootId = p.data.root.id
  // Independent unbounded BFS: no callerBudget, no clock, no node cap.
  const t = walk(rootId, { maxDepth: 5 })
  rows.push({
    symbol,
    rootId,
    totalCountIfKnown: s.totalCountIfKnown,
    independentTotal: t.dependents.length,
    independentDirect: t.direct,
    directCount: s.directCount,
    truncated: s.truncated,
    totalsAreLowerBounds: s.traversal?.totalsAreLowerBounds,
    reason: s.truncationReason,
    countVerification: s.countVerification,
    engineCallerRows: s.traversal?.engineCallerRows,
  })
  const verdict = s.totalCountIfKnown === t.dependents.length ? "EXACT (matches unbounded BFS)" : `FLOOR (unbounded BFS = ${t.dependents.length})`
  console.log(`${symbol.padEnd(16)} published=${String(s.totalCountIfKnown).padStart(4)} unbounded=${String(t.dependents.length).padStart(4)} -> ${verdict}  lower=${s.traversal?.totalsAreLowerBounds}`)
}
writeFileSync(join(ROOT, "validation/tools/bb_impact/evidence/IMP-021-total-vs-unbounded.json"), JSON.stringify({ corpus: CORPUS, rows }, null, 2))
console.log("\nwrote validation/tools/bb_impact/evidence/IMP-021-total-vs-unbounded.json")
