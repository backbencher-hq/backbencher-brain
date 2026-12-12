// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the clock-budget prover for bb_graph: does a walk that
// stopped ON THE CLOCK still describe its counts truthfully? It asks the same
// question twice, once with no clock bound and once with a bound tight enough
// to fire, and compares what the two answers CLAIM about their own counts.
// WHICH TOOL IT SERVES — bb_graph.
// WHY IT IS SHAPED THIS WAY — `totalsAreLowerBounds` is the one field whose
// entire job is to say "a bound fired, so these counts are floors". A clock
// bound is a bound. The prover therefore compares the flag against the fact
// that a bound fired, rather than against another count, because two small
// numbers can agree while the reason for their smallness is undeclared.
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_graph/sweep/clock-budget.json
// EDIT TOGETHER WHEN THIS FILE CHANGES — docs/BB_GRAPH.md, §2.12.
// CONTRACTS IT MUST NOT BREAK — read-only.
// ─────────────────────────────────────────────────────────────────────────────

import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const CORPUS = "<corpus-root>/bettercap"
const PROJECT_ID = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const OUT = "validation/tools/bb_graph/sweep/clock-budget.json"

const load1 = (): number => Number(readFileSync("/proc/loadavg", "utf8").split(" ")[0])

// Imported from `src/`, never run through `bin/bb`: that binary executes the
// compiled `dist/`, so a prover built on it cannot tell a planted regression (or
// a candidate fix) in the working tree from a stale build.
type Handler = (a: any, c: any) => Promise<any>
let handlers: Record<string, Handler> | null = null

async function ask(args: Record<string, unknown>): Promise<{ summary: any; rows: number; load1: number }> {
  if (!handlers) {
    const mod = (await import(path.join(ROOT, "src/mcp/tool-handlers"))) as any
    handlers = mod.createToolHandlers() as Record<string, Handler>
  }
  const res = await handlers["bb_graph"]!({ ...args }, { projectId: PROJECT_ID, projectPath: CORPUS })
  const j = JSON.parse(String(res?.content?.[0]?.text ?? ""))
  return { summary: j.summary, rows: j.data?.callers?.length ?? 0, load1: load1() }
}

const subjects = ["Run", "Exec", "Start", "Stop", "Get"]
const rows: any[] = []
let contradicting = 0

for (const symbol of subjects) {
  const full = await ask({ symbol })
  const cut = await ask({ symbol, timeBudgetMs: 1 })
  const clockFired = cut.summary.timeBudgetExhausted === true
  const claimsExact = cut.summary.totalsAreLowerBounds === false
  // The contradiction: the walk is declared to have stopped on the clock, the
  // counts are smaller than the unbounded answer's, and the one field that
  // means "these are floors" says they are exact.
  const smaller = cut.summary.totalCallers < full.summary.totalCallers
  const contradiction = clockFired && claimsExact && smaller
  if (contradiction) contradicting++
  rows.push({
    symbol,
    unbounded: { totalCallers: full.summary.totalCallers, returnedCallers: full.summary.returnedCallers, totalsAreLowerBounds: full.summary.totalsAreLowerBounds },
    clockCut: {
      totalCallers: cut.summary.totalCallers,
      returnedCallers: cut.summary.returnedCallers,
      rows: cut.rows,
      timeBudgetExhausted: cut.summary.timeBudgetExhausted,
      truncationReasons: cut.summary.truncationReasons,
      totalsAreLowerBounds: cut.summary.totalsAreLowerBounds,
      callersIfUncapped: cut.summary.callersIfUncapped,
    },
    clockFired,
    claimsExact,
    smaller,
    contradiction,
    load1: cut.load1,
  })
  const s = cut.summary
  console.log(
    `${symbol.padEnd(8)} unbounded total=${String(full.summary.totalCallers).padStart(4)} lower=${full.summary.totalsAreLowerBounds}` +
      ` | tb=1 total=${String(s.totalCallers).padStart(4)} rows=${String(cut.rows).padStart(4)} exhausted=${s.timeBudgetExhausted} lower=${s.totalsAreLowerBounds}` +
      ` | ${contradiction ? "CONTRADICTION" : "consistent"}  L=${cut.load1}`,
  )
}

writeFileSync(
  OUT,
  JSON.stringify(
    {
      schemaVersion: 1,
      tool: "bb_graph",
      corpus: CORPUS,
      projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857",
      question:
        "When the walk stops on its clock, does the answer declare its counts as LOWER BOUNDS (totalsAreLowerBounds), or does it present a sample as an exact count?",
      generatedAt: new Date().toISOString(),
      rows,
      contradicting,
      verdict: contradicting === 0 ? "GREEN" : "RED",
    },
    null,
    2,
  ),
)
console.log(`\ncontradicting=${contradicting} verdict=${contradicting === 0 ? "GREEN" : "RED"}`)
// A prover that PRINTS red but exits 0 is a gate that cannot fail. Its exit code
// is the only thing a CI caller reads, so the verdict has to travel with it.
process.exit(contradicting === 0 ? 0 : 1)
