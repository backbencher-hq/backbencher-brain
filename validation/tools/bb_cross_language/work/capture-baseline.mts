// validation/tools/bb_cross_language/work/capture-baseline.mts
//
// PRE-FIX baseline capture (read-only) for the XLNG ledger rows. Run BEFORE a fix
// to record the red state each row's verification has to flip, and again after.
//
//   BB_DATA_DIR=<corpus-root>/.bb BB_NO_AUTO_REFRESH=1 \
//     bun run validation/tools/bb_cross_language/work/capture-baseline.mts <out.json>
import { writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..", "..")
const PROJECT = "7baab08fedaf7aa67a927f3908243a282e890c15"
const OUT = process.argv[2] ?? join(HERE, "..", "results", "baseline.json")
process.env.BB_NO_AUTO_REFRESH = "1"

const names = process.argv.slice(3).length > 0 ? process.argv.slice(3) : [
  "QueryRouter",        // XLNG-001/003/005/007: the import-path row hidden by the line defect
  "norm",               // subprocess row: factCount 0 for the same reason
  "DB_PATH",            // subprocess row
  "_val",               // subprocess row (the ledger's own 91.35 s probe name)
  "processPayment",     // XLNG-002: only _processPayment exists (containment)
  "Class.method",       // XLNG-002: qualified-name spelling
  "queryrouter",        // XLNG-002: wrong case (a real copy exists)
  "zzzNoSuchSymbolXyz", // XLNG-004: genuinely absent
  "_processPayment",
]

const { createToolHandlers } = await import(join(ROOT, "src", "mcp", "tool-handlers.ts"))
const handlers = createToolHandlers() as Record<string, (a: any, c: any) => Promise<any>>
const h = handlers["bb_cross_language"]!
const out: any[] = []
for (const name of names) {
  const t0 = performance.now()
  const res: any = await h({ symbol: name }, { projectId: PROJECT })
  const ms = Math.round(performance.now() - t0)
  const text: string = res?.content?.[0]?.text ?? ""
  let p: any = null
  try { p = JSON.parse(text) } catch { /* refusal text */ }
  out.push({
    name,
    ms,
    isError: res?.isError === true,
    refusal: p === null ? text : undefined,
    factCount: p?.factCount,
    storedRowCount: p?.storedRowCount,
    copyCount: p?.copyCount,
    nameOnlyCandidateCount: p?.nameOnlyCandidateCount,
    callSiteLines: p ? [...(p.facts ?? []), ...(p.memberFacts ?? [])].map((f: any) => f.callSiteLine) : undefined,
    availability: p?.availability,
    projectFlaggedEdges: p?.availability?.projectFlaggedEdges,
    projectBoundaryEdges: p?.projectBoundaryEdges,
    unmechanisedBoundaryEdges: p?.unmechanisedBoundaryEdges,
    boundaryGapNote: p?.boundaryGapNote,
    pairlessRowNote: p?.pairlessRowNote,
    resolution: p?.resolution,
    consistency: p?.consistency,
  })
}
writeFileSync(OUT, JSON.stringify({ project: PROJECT, at: new Date().toISOString(), calls: out }, null, 2))
console.log(JSON.stringify(out.map((c) => ({
  name: c.name, ms: c.ms, isError: c.isError, factCount: c.factCount, storedRowCount: c.storedRowCount,
  refusal: c.refusal, projectFlaggedEdges: c.projectFlaggedEdges, projectBoundaryEdges: c.projectBoundaryEdges,
})), null, 2))
