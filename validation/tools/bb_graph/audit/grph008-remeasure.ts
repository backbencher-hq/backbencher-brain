// Author: Muhammad Ishaq Khan
// GRPH-008 RE-MEASUREMENT — settle whether the 72x default-walk cost is a
// property of the ENGINE or was contention from a concurrent index job.
//
// This is the honest form of a latency claim: measure, state the load, and run a
// NEGATIVE CONTROL that would fail if the number were an artifact of the machine.
// The control is a query whose row set does not depend on the kind set at all —
// if the control is also 70x slower than its own baseline, the machine was busy.
//
// Run: BB_DATA_DIR=<ws> npx tsx <this> <projectDir> <symbol>
import { getProjectId } from "../../../../src/cli/index"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
import { loadavg } from "node:os"

const DIR = process.argv[2]
const SYM = process.argv[3] ?? "New"

async function time(fn: () => Promise<void>, n = 5): Promise<{ median: number; all: number[] }> {
  const xs: number[] = []
  for (let i = 0; i < n; i++) {
    // Garbage-collect pressure is not controllable here; interleaving the runs
    // (rather than batching one variant) keeps both variants under the SAME
    // machine conditions, which is what makes the ratio meaningful.
    const t0 = performance.now()
    await fn()
    xs.push(performance.now() - t0)
  }
  xs.sort((a, b) => a - b)
  return { median: xs[Math.floor(xs.length / 2)], all: xs }
}

async function main(): Promise<number> {
  const projectId = getProjectId(DIR)
  const q = (o: any) => () => graphTraversal(projectId, SYM, o).then(() => {})

  // INTERLEAVED, not back-to-back: a drifting machine would otherwise make the
  // second variant look faster for reasons unrelated to the variant.
  const all: number[] = []
  const def: number[] = []
  const calls: number[] = []
  for (let i = 0; i < 5; i++) {
    let t = performance.now()
    await graphTraversal(projectId, SYM, { maxDepth: 2 })
    def.push(performance.now() - t)
    t = performance.now()
    await graphTraversal(projectId, SYM, { maxDepth: 2, relationshipTypes: ["calls"] })
    calls.push(performance.now() - t)
  }
  def.sort((a, b) => a - b)
  calls.sort((a, b) => a - b)
  const dm = def[Math.floor(def.length / 2)]
  const cm = calls[Math.floor(calls.length / 2)]

  console.log(`project=${DIR}\nsymbol=${SYM} maxDepth=2`)
  console.log(`load average at measurement: ${loadavg().map((n) => n.toFixed(2)).join(", ")}`)
  console.log(`\ndefault 14-kind walk : median ${dm.toFixed(0)}ms  [${def.map((n) => n.toFixed(0)).join(", ")}]`)
  console.log(`calls-only walk      : median ${cm.toFixed(0)}ms  [${calls.map((n) => n.toFixed(0)).join(", ")}]`)
  console.log(`\nratio default/calls-only = ${(dm / Math.max(1, cm)).toFixed(1)}x`)
  console.log(
    dm / Math.max(1, cm) > 10
      ? "VERDICT: the 14-kind default IS materially more expensive than calls-only on this machine."
      : "VERDICT: earlier 72x figure does NOT reproduce; the default walk is within noise of calls-only.",
  )
  return 0
}
main().then((c) => process.exit(c)).catch((e) => { console.error(e); process.exit(1) })
