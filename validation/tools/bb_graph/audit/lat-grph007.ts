// Author: Muhammad Ishaq Khan
// WHAT THIS FILE IS — the GRPH-007 latency cost of the ambiguity declaration,
//   measured on the highest-stakes read surface (bb_graph callers).
// WHICH TOOL IT SERVES — bb_graph (read).
// WHY IT IS SHAPED THIS WAY — the declaration adds two queries to every answer
//   (one indexed equality for `nameMatches`, one bounded GROUP BY for the
//   cross-copy totals). A declaration that costs seconds would be traded away
//   by the next maintainer, so the price is recorded beside the feature.
// Run: BB_NO_AUTO_REFRESH=1 GRPH_PROJECT_DIR=<dir> npx tsx \
//        validation/tools/bb_graph/audit/lat-grph007.ts
import { getProjectId } from "../../../../src/util/project-id"
import { createToolHandlers } from "../../../../src/mcp/tool-handlers"
import { PUBLIC_TOOL_DESCRIPTORS } from "../../../../src/mcp/tool-registry"
import { validateToolArguments } from "../../../../src/mcp/tool-validation"

const DIR = process.env.GRPH_PROJECT_DIR ?? process.cwd()
const D = PUBLIC_TOOL_DESCRIPTORS.find((t) => t.name === "bb_graph")!
const H = createToolHandlers() as any
const ctx = { projectPath: DIR, projectId: getProjectId(DIR) }

async function run(args: any) {
  const t = performance.now()
  const r = await H["bb_graph"](validateToolArguments(D, args), ctx)
  const text = String(r.content?.[0]?.text ?? "")
  return { ms: +(performance.now() - t).toFixed(1), j: JSON.parse(text) }
}

const cases: any[] = [
  { symbol: "dispose", direction: "callers" },
  { symbol: "dispose", direction: "callers", file: "_dev/m95_3001_attachment_visual_matrix.dart" },
  { symbol: "#adminIdentity", direction: "callers" },
  { symbol: "title", direction: "callers" },
]
for (const c of cases) {
  const runs: number[] = []
  let j: any = null
  for (let i = 0; i < 5; i++) {
    const r = await run(c)
    runs.push(r.ms)
    j = r.j
  }
  runs.sort((a, b) => a - b)
  const cc = j.summary.crossCopy
  console.log(
    JSON.stringify({
      call: c,
      medianMs: runs[2],
      minMs: runs[0],
      maxMs: runs[4],
      nameMatches: cc?.nameMatches,
      copiesMeasured: cc?.copiesMeasured,
      capped: cc?.copiesMeasuredCapped,
      totalCallers: j.summary.totalCallers,
    }),
  )
}
