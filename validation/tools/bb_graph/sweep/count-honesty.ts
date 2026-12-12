// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the sweep prover for the two count-honesty invariants
// bb_graph's summary must satisfy:
//   A. THE CLOCK IS A BOUND. When the walk stops on its `timeBudgetMs`, the
//      counts it publishes are floors and must be declared as floors.
//   B. THE TRANSPORT BUDGET IS NOT A COUNT. `totalCallers`/`totalCallees` are
//      the engine's count of the edges the traversal produced. Forcing a tiny
//      payload budget changes the RETURNED page and must not change the TOTAL.
// WHICH TOOL IT SERVES — bb_graph.
// WHY IT IS SHAPED THIS WAY — invariant B is the one the pre-W20 defect broke,
// and it is decidable without knowing the corpus: ask the same question twice,
// once with no transport cut and once with a forced 4 KB cut, and require the
// total to be byte-identical. Asserting only `total >= returned` cannot catch
// that defect, because a total overwritten with the page satisfies `>=` against
// itself. Invariant A is compared against the fact that a bound fired, not
// against another number.
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_graph/sweep/count-honesty.json
// EDIT TOGETHER WHEN THIS FILE CHANGES — docs/BB_GRAPH.md, §2.12.
// CONTRACTS IT MUST NOT BREAK — read-only; never writes the index.
// ─────────────────────────────────────────────────────────────────────────────

import { execFileSync } from "node:child_process"
import { readFileSync, writeFileSync } from "node:fs"

const ROOT = process.cwd()
const CORPUS = "<corpus-root>/bettercap"
const OUT = "validation/tools/bb_graph/sweep/count-honesty.json"
const baseEnv = { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_DATA_DIR: `${ROOT}/.bbdata-readonly` }

const load1 = (): number => Number(readFileSync("/proc/loadavg", "utf8").split(" ")[0])

function ask(args: Record<string, unknown>, extraEnv: Record<string, string> = {}): any {
  const out = execFileSync("node", ["bin/bb", "tool", "bb_graph", "--dir", CORPUS, "--args", JSON.stringify(args)], {
    cwd: ROOT,
    env: { ...baseEnv, ...extraEnv },
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  })
  const j = JSON.parse(out)
  return { summary: j.summary, callerRows: j.data?.callers?.length ?? 0, calleeRows: j.data?.callees?.length ?? 0 }
}

const rows: any[] = []
const fails: string[] = []
const check = (label: string, ok: boolean, detail: string): void => {
  if (!ok) fails.push(`${label} — ${detail}`)
  console.log(`  ${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : " — " + detail}`)
}

const SUBJECTS = ["Run", "Exec", "Start", "Stop"]

// ── A. THE CLOCK IS A BOUND ────────────────────────────────────────────────
for (const symbol of SUBJECTS) {
  const full = ask({ symbol })
  const cut = ask({ symbol, timeBudgetMs: 1 })
  const s = cut.summary
  const fired = s.timeBudgetExhausted === true
  const floored = s.totalCallers < full.summary.totalCallers
  const declaredFloor = s.totalsAreLowerBounds === true
  rows.push({
    invariant: "A-clock-is-a-bound",
    symbol,
    unboundedTotalCallers: full.summary.totalCallers,
    cutTotalCallers: s.totalCallers,
    cutReturnedCallers: s.returnedCallers,
    timeBudgetExhausted: fired,
    totalsAreLowerBounds: s.totalsAreLowerBounds,
    truncationReasons: s.truncationReasons,
    load1: load1(),
  })
  // Only assert when the clock actually fired AND the count really is smaller;
  // a call whose 1 ms was enough to finish has nothing to declare.
  if (!fired || !floored) {
    console.log(`  skip ${symbol}: fired=${fired} floored=${floored} (nothing to declare)`)
    continue
  }
  check(
    `A: ${symbol} — a walk stopped on the clock declares its counts as FLOORS`,
    declaredFloor,
    `timeBudgetExhausted=true, totalCallers ${s.totalCallers} vs ${full.summary.totalCallers} unbounded, totalsAreLowerBounds=${s.totalsAreLowerBounds}`,
  )
}

// ── B. THE TRANSPORT BUDGET IS NOT A COUNT ─────────────────────────────────
// One symbol is enough: the property is structural. The forced budget is the
// same 4096 the payload gate uses, so the two agree on which scenario is meant.
{
  const symbol = "Run"
  const full = ask({ symbol })
  const tight = ask({ symbol }, { BB_PAYLOAD_BUDGET_BYTES: "4096" })
  const t = tight.summary
  const f = full.summary
  rows.push({
    invariant: "B-transport-budget-is-not-a-count",
    symbol,
    full: { totalCallers: f.totalCallers, returnedCallers: f.returnedCallers, rows: tight.callerRows },
    tight: { totalCallers: t.totalCallers, returnedCallers: t.returnedCallers, rows: tight.callerRows, byteBudgetExhausted: t.byteBudgetExhausted },
    load1: load1(),
  })
  console.log(`  B setup: full total=${f.totalCallers} returned=${f.returnedCallers} | 4KB total=${t.totalCallers} returned=${t.returnedCallers} rows=${tight.callerRows}`)
  check(
    "B: the byte budget really cut this answer (the assertion is not vacuous)",
    t.byteBudgetExhausted === true && t.returnedCallers < f.returnedCallers,
    `byteBudgetExhausted=${t.byteBudgetExhausted} returned ${t.returnedCallers} vs ${f.returnedCallers}`,
  )
  check(
    "B: the ENGINE total is unchanged by a transport cut (total is not the page)",
    t.totalCallers === f.totalCallers,
    `default totalCallers=${f.totalCallers}, forced-4KB totalCallers=${t.totalCallers}`,
  )
  check(
    "B: the declared returned counts equal the rows delivered after the cut",
    t.returnedCallers === tight.callerRows,
    `returnedCallers=${t.returnedCallers} rows=${tight.callerRows}`,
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
      generatedAt: new Date().toISOString(),
      rows,
      failures: fails,
      verdict: fails.length === 0 ? "GREEN" : "RED",
    },
    null,
    2,
  ),
)
console.log(`\n${fails.length === 0 ? "GREEN" : "RED"} (${fails.length} failure(s))`)
process.exit(fails.length === 0 ? 0 : 1)
