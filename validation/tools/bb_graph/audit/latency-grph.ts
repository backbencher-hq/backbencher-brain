// Author: Muhammad Ishaq Khan
// LATENCY at scale, measured against the declared budget. Reports median/p95
// over repeated identical questions on a REAL index, and the answer size, so a
// latency number is never divorced from what it bought.
import { getProjectId } from "../../../../src/cli/index"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
const DIR = process.argv[2]
const SYMS = process.argv.slice(3)
async function main() {
  const pid = getProjectId(DIR)
  console.log(`project=${DIR}\n`)
  for (const sym of SYMS) {
    const times: number[] = []
    let edges = 0, payload = 0, reason: string[] = []
    for (let i = 0; i < 7; i++) {
      const t0 = performance.now()
      const r: any = await graphTraversal(pid, sym, { maxDepth: 2 })
      times.push(performance.now() - t0)
      edges = r.callers.length + r.callees.length
      payload = JSON.stringify(r).length
      reason = r.summary?.truncationReasons ?? []
    }
    times.sort((a, b) => a - b)
    const med = times[Math.floor(times.length / 2)]
    const p95 = times[Math.min(times.length - 1, Math.floor(times.length * 0.95))]
    console.log(`${sym.padEnd(24)} median=${med.toFixed(1).padStart(7)}ms p95=${p95.toFixed(1).padStart(7)}ms edges=${String(edges).padStart(4)} payload=${(payload/1024).toFixed(0).padStart(5)}KiB reasons=${JSON.stringify(reason)}`)
  }
  process.exit(0)
}
main()
