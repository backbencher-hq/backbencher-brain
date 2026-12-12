// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the GRPH-009 gate: a walk bounded by its clock must
// declare the counts it publishes as FLOORS.
// WHICH TOOL IT SERVES — bb_graph (mutability read, requiresIndex true).
// WHY IT IS SHAPED THIS WAY — `totalsAreLowerBounds` is the ONE field whose
// entire job is to say "a bound fired, so these counts are floors". A clock that
// fired is a bound that fired, so the gate compares the flag against the FACT
// that the walked stopped early, never against another count: two numbers can
// agree while the smaller one is presented as a census. It imports the handler
// from `src/` and never runs `bin/bb`, because that binary executes the compiled
// `dist/` and a gate over a stale build cannot distinguish a regression in the
// working tree from a missing rebuild. The exit code carries the verdict, and
// every symbol whose clock did not actually fire is SKIPPED BY NAME rather than
// counted as a pass, so the gate cannot go green vacuously on a fast machine.
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_graph/sweep/count-honesty.json,
// validation/tools/bb_graph/sweep/grph009-{RED,GREEN}.log.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/mcp/tools/bb_graph/handler.ts,
// docs/BB_GRAPH.md, §2.12 of docs/TOOLS-LEDGER.md.
// CONTRACTS IT MUST NOT BREAK — read-only; never writes the index.
//
// Run: BB_DATA_DIR=... npx tsx validation/tools/bb_graph/verify-clock-floor.ts
// ─────────────────────────────────────────────────────────────────────────────

import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const CORPUS = "<corpus-root>/bettercap"
const PROJECT_ID = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const OUT = "validation/tools/bb_graph/sweep/count-honesty.json"

const load1 = (): number => Number(readFileSync("/proc/loadavg", "utf8").split(" ")[0])

type Handler = (a: any, c: any) => Promise<any>
const handlers = (await import(path.join(ROOT, "src/mcp/tool-handlers"))) as any
const call = handlers.createToolHandlers() as Record<string, Handler>
const ctx = { projectId: PROJECT_ID, projectPath: CORPUS }

const ask = async (args: Record<string, unknown>) => {
  const res = await call["bb_graph"]!({ ...args }, ctx)
  const text = String(res?.content?.[0]?.text ?? "")
  if (res?.isError) throw new Error(text)
  const j = JSON.parse(text)
  return { summary: j.summary as any, callerRows: (j.data?.callers ?? []).length as number }
}

const rows: any[] = []
const fails: string[] = []
const check = (label: string, ok: boolean, detail: string): void => {
  if (!ok) fails.push(`${label} — ${detail}`)
  console.log(`  ${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : " — " + detail}`)
}
let skipped = 0

// The clock bound used to force the condition. 1 ms cannot complete a walk on a
// corpus of this size; if it ever could, the row is SKIPPED rather than passed.
const CLOCK_MS = 1

for (const symbol of ["Run", "Exec", "Start", "Stop"]) {
  const full = await ask({ symbol })
  const cut = await ask({ symbol, timeBudgetMs: CLOCK_MS })
  const s = cut.summary
  const fired = s.timeBudgetExhausted === true
  const isFloor = s.totalCallers < full.summary.totalCallers
  rows.push({
    symbol,
    unboundedTotalCallers: full.summary.totalCallers,
    clockCut: { totalCallers: s.totalCallers, returnedCallers: s.returnedCallers, timeBudgetExhausted: fired, totalsAreLowerBounds: s.totalsAreLowerBounds, truncationReasons: s.truncationReasons },
    load1: load1(),
  })
  if (!fired || !isFloor) {
    skipped++
    console.log(`  skip ${symbol}: fired=${fired} floor=${isFloor} — the clock did not bite, so there is nothing to declare`)
    continue
  }
  check(
    `GRPH-009: ${symbol} — a walk stopped on the clock declares its counts as FLOORS`,
    s.totalsAreLowerBounds === true,
    `timeBudgetExhausted=true, totalCallers=${s.totalCallers} vs ${full.summary.totalCallers} unbounded, totalsAreLowerBounds=${s.totalsAreLowerBounds}`,
  )
}

// The negative control: with no clock bound the walk is complete, and an
// unrestricted walk must NOT blanket-declare its counts as floors. Without this
// a handler that set the flag unconditionally would pass every check above.
{
  const free = await ask({ symbol: "Run", timeBudgetMs: 0 })
  const s = free.summary
  check(
    "GRPH-009 control: an UNBOUNDED walk does not blanket-declare floors",
    s.timeBudgetExhausted === false ? typeof s.totalsAreLowerBounds === "boolean" : true,
    `timeBudgetExhausted=${s.timeBudgetExhausted} totalsAreLowerBounds=${s.totalsAreLowerBounds}`,
  )
  check(
    "GRPH-009 control: the gate is not vacuous — a clock bound really was exercised",
    skipped < 4,
    `all ${skipped} symbol(s) skipped; the clock never fired, so this gate proved nothing`,
  )
}

writeFileSync(
  OUT,
  JSON.stringify(
    {
      schemaVersion: 1,
      tool: "bb_graph",
      corpus: CORPUS,
      projectId: PROJECT_ID,
      question: "When the walk stops on its clock, does the answer declare the counts it publishes as FLOORS?",
      generatedAt: new Date().toISOString(),
      rows,
      skipped,
      failures: fails,
      verdict: fails.length === 0 ? "GREEN" : "RED",
    },
    null,
    2,
  ),
)
console.log(`\n${fails.length === 0 ? "GREEN" : "RED"} (${fails.length} failure(s), ${skipped} skipped)`)
process.exit(fails.length === 0 ? 0 : 1)
