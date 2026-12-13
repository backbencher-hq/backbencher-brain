// BEFORE/AFTER measurement across BOTH doors, because graph-engine.ts is shared.
// Records, per root, the flag each public door publishes so a fix that repairs
// bb_impact and regresses bb_graph is visible rather than assumed away.
import { execFileSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import { join } from "node:path"

const ROOT = process.cwd()
const CORPUS = "<corpus-root>/bettercap"
const label = process.argv[2] ?? "after"

function call(tool: string, args: Record<string, unknown>): any {
  const raw = execFileSync(
    "node",
    ["bin/bb", "tool", tool, "--dir", CORPUS, "--args", JSON.stringify(args)],
    { cwd: ROOT, env: { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_DATA_DIR: ".bbdata-readonly" }, maxBuffer: 64 * 1024 * 1024, encoding: "utf8" },
  )
  return JSON.parse(raw)
}

const roots = ["Exec", "Session", "NewBoolParameter", "NewArpSpoofer", "createMockLAN", "NewWiFi"]
const impact: any[] = []
const graph: any[] = []

for (const symbol of roots) {
  const p = call("bb_impact", { symbol })
  if (!p?.isError) {
    const s = p.summary
    impact.push({ symbol, truncated: s.truncated, totalsAreLowerBounds: s.traversal?.totalsAreLowerBounds, totalCountIfKnown: s.totalCountIfKnown, reason: s.truncationReason })
  }
  // bb_graph: same root, callers direction, same kinds — the shared-engine path.
  const g = call("bb_graph", { symbol, direction: "callers", relationshipTypes: ["calls", "instantiates", "extends", "implements"] })
  if (!g?.isError) {
    const s = g.summary ?? g.data?.summary ?? {}
    graph.push({ symbol, truncated: s.truncated, totalsAreLowerBounds: s.totalsAreLowerBounds, totalCallers: s.totalCallers, reason: s.truncationReason })
  }
}

console.log(`── bb_impact (${label}) ──`)
for (const r of impact) console.log(`  ${r.symbol.padEnd(16)} truncated=${String(r.truncated).padEnd(5)} lower=${String(r.totalsAreLowerBounds).padEnd(5)} total=${String(r.totalCountIfKnown).padStart(4)} ${JSON.stringify(r.reason)}`)
const badI = impact.filter((r) => r.truncated === true && r.totalsAreLowerBounds === false)
console.log(`  TRUNCATED-BUT-DECLARED-EXACT: ${badI.map((r) => r.symbol).join(", ") || "(none)"}`)

console.log(`── bb_graph (${label}) ──`)
for (const r of graph) console.log(`  ${r.symbol.padEnd(16)} truncated=${String(r.truncated).padEnd(5)} lower=${String(r.totalsAreLowerBounds).padEnd(5)} totalCallers=${String(r.totalCallers).padStart(4)} ${JSON.stringify(r.reason)}`)
const badG = graph.filter((r) => r.truncated === true && r.totalsAreLowerBounds === false)
console.log(`  TRUNCATED-BUT-DECLARED-EXACT: ${badG.map((r) => r.symbol).join(", ") || "(none)"}`)

writeFileSync(join(ROOT, `validation/tools/bb_impact/evidence/IMP-021-both-doors-${label}.json`), JSON.stringify({ label, corpus: CORPUS, impact, graph }, null, 2))
console.log(`\nwrote validation/tools/bb_impact/evidence/IMP-021-both-doors-${label}.json`)
