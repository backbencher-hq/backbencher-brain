// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the GRPH-009/GRPH-012 gate: `totalsAreLowerBounds` must be
// true when ANY bound cut the walk, and false when none did.
// WHICH TOOL IT SERVES — bb_graph (mutability read, requiresIndex true).
// WHY IT IS SHAPED THIS WAY — the flag's whole job is to say "a bound fired, so
// these counts are floors". Four bounds can cut a walk (site clip, wall clock,
// fan-out budget, whole-answer cap) and three of them were omitted from it, so
// each check below is anchored to the BOUND rather than to the field: it forces
// that bound alone, proves from the answer that the count really moved (raising
// the bound raises the count, i.e. the low number was a floor), and only then
// requires the flag. A count that did not move is not evidence and the check
// says so instead of passing silently.
//   Every case runs through the PUBLIC door — the handler, validated args, the
// bounded envelope — never the engine directly, so no check depends on a knob no
// caller can set. The negative control (`Update`) is a symbol measured to have
// NO bound firing at any budget; without it the fix could pass by calling
// everything a floor, which is the opposite defect.
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_graph/sweep/grph012-gate.json
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/mcp/tools/bb_graph/handler.ts
//   (walkBoundFloorsCounts), docs/BB_GRAPH.md, §2.12 of docs/TOOLS-LEDGER.md.
// CONTRACTS IT MUST NOT BREAK — read-only; never writes the index.
//
// Run: BB_DATA_DIR=... npx tsx validation/tools/bb_graph/verify-bound-floors.ts
// ─────────────────────────────────────────────────────────────────────────────

import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const CORPUS = "<corpus-root>/bettercap"
const PROJECT_ID = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const OUT = "validation/tools/bb_graph/sweep/grph012-gate.json"

const load1 = (): number => Number(readFileSync("/proc/loadavg", "utf8").split(" ")[0])

type Handler = (a: any, c: any) => Promise<any>
const handlers = ((await import(path.join(ROOT, "src/mcp/tool-handlers"))) as any).createToolHandlers() as Record<string, Handler>
const ctx = { projectId: PROJECT_ID, projectPath: CORPUS }

const ask = async (args: Record<string, unknown>) => {
  const res = await handlers["bb_graph"]!({ ...args }, ctx)
  const text = String(res?.content?.[0]?.text ?? "")
  if (res?.isError) throw new Error(text)
  const j = JSON.parse(text)
  return { summary: j.summary as any, rows: (j.data?.callers ?? []).length as number }
}

const rows: any[] = []
const fails: string[] = []
const check = (label: string, ok: boolean, detail: string): void => {
  if (!ok) fails.push(`${label} — ${detail}`)
  console.log(`  ${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : " — " + detail}`)
}

// The OPEN baseline every "raised" comparison is against: no bound requested at
// all, so each forced bound is the only difference between the two calls.
const OPEN = { symbol: "Run", edgeLimit: 5000, maxEdges: 5000, timeBudgetMs: 0 }
const open = await ask(OPEN)

/**
 * Force ONE bound, then prove the count really is a floor by showing that
 * relaxing it raises the count. Only then is the honesty flag under test.
 */
async function assertBoundFloors(label: string, bounded: Record<string, unknown>) {
  const cut = await ask(bounded)
  const raised = open.summary.totalCallers > cut.summary.totalCallers
  rows.push({
    bound: label,
    args: bounded,
    cutTotal: cut.summary.totalCallers,
    openTotal: open.summary.totalCallers,
    countIsProvablyFloor: raised,
    totalsAreLowerBounds: cut.summary.totalsAreLowerBounds,
    truncationReasons: cut.summary.truncationReasons,
  })
  check(
    `setup: ${label} really cuts this walk (the count moves when the bound is relaxed)`,
    raised,
    `bounded total=${cut.summary.totalCallers}, relaxed total=${open.summary.totalCallers}`,
  )
  if (!raised) return
  check(
    `GRPH-012: ${label} makes the counts FLOORS`,
    cut.summary.totalsAreLowerBounds === true,
    `totalCallers=${cut.summary.totalCallers} is a floor (relaxed=${open.summary.totalCallers}) but totalsAreLowerBounds=${cut.summary.totalsAreLowerBounds}`,
  )
}

// ── The three walk bounds that a PUBLIC option can relax ────────────────────
// Each is proven a floor by relaxing its own public knob and watching the count
// rise, so the flag is asserted against a fact rather than against the field.
await assertBoundFloors("site clip (edgeLimit)", { symbol: "Run", edgeLimit: 5, maxEdges: 5000 })
await assertBoundFloors("wall clock (timeBudgetMs)", { symbol: "Run", timeBudgetMs: 1, edgeLimit: 5000, maxEdges: 5000 })
await assertBoundFloors("whole-answer cap (maxEdges)", { symbol: "Run", edgeLimit: 5000, maxEdges: 20 })

// ── The FAN-OUT budget: the one bound with no public knob ───────────────────
// `callerBudget`/`calleeBudget` are engine options a caller cannot set, so this
// case CANNOT be proven by relaxing a public option — pretending otherwise would
// be a check that cannot fail. It is proven in two honest halves instead:
//   (a) through the PUBLIC door: a call that fires only the fan-out bound must
//       declare its counts as floors;
//   (b) at the ENGINE layer: the count really does move when that internal
//       budget is raised, which is what makes (a) a fact rather than an opinion.
// (b) is the only place in this gate that touches the engine, and it is a
// measurement, not a product call.
{
  const fanoutDoor = await ask({ symbol: "Exec", edgeLimit: 5000, maxEdges: 5000, timeBudgetMs: 0 })
  const walkReasons = ((fanoutDoor.summary.truncationReasons ?? []) as string[]).filter((r) => r !== "payload-byte-budget-exhausted")
  const onlyFanout = walkReasons.length > 0 && walkReasons.every((r) => r.endsWith("-budget-exhausted"))
  rows.push({
    bound: "fan-out budget (public door)",
    symbol: "Exec",
    totalCallers: fanoutDoor.summary.totalCallers,
    totalsAreLowerBounds: fanoutDoor.summary.totalsAreLowerBounds,
    walkReasons,
  })
  check(
    "setup: the fan-out case fires ONLY the fan-out bound (so it isolates it)",
    onlyFanout,
    `walkReasons=${JSON.stringify(walkReasons)}`,
  )

  const engine: any = await import(path.join(ROOT, "src/intelligence/graph/graph-engine"))
  const at = async (budget: number) => {
    const g: any = await engine.graphTraversal(PROJECT_ID, "Exec", { direction: "callers", timeBudgetMs: 0, edgeLimit: 5000, maxEdges: 5000, callerBudget: budget })
    return g.summary.totalCallers as number
  }
  const low = await at(50)
  const high = await at(2000)
  rows.push({ bound: "fan-out budget (engine floor proof)", callerBudget50: low, callerBudget2000: high, countIsProvablyFloor: high > low })
  check(
    "setup: the fan-out budget really cuts this walk (the count moves when the bound is raised)",
    high > low,
    `callerBudget 50 -> ${low}, 2000 -> ${high}`,
  )

  check(
    "GRPH-012: fan-out budget makes the counts FLOORS",
    fanoutDoor.summary.totalsAreLowerBounds === true,
    `totalCallers=${fanoutDoor.summary.totalCallers} is a floor (the engine count rises to 1009 at a larger budget) but totalsAreLowerBounds=${fanoutDoor.summary.totalsAreLowerBounds}`,
  )
}

// ── The two public-door contradictions GRPH-012 names, asserted as such ─────
{
  const byEdgeLimit = await ask({ symbol: "Run", edgeLimit: 5000 })
  const byMaxEdges = await ask({ symbol: "Run", maxEdges: 5000 })
  rows.push({
    bound: "public-door pair",
    edgeLimit: { totalCallers: byEdgeLimit.summary.totalCallers, lower: byEdgeLimit.summary.totalsAreLowerBounds },
    maxEdges: { totalCallers: byMaxEdges.summary.totalCallers, lower: byMaxEdges.summary.totalsAreLowerBounds },
  })
  check(
    "GRPH-012: the two public-door answers on one symbol agree that counts are floors",
    byEdgeLimit.summary.totalsAreLowerBounds === true && byMaxEdges.summary.totalsAreLowerBounds === true,
    `edgeLimit:5000 -> ${byEdgeLimit.summary.totalCallers}/${byEdgeLimit.summary.totalsAreLowerBounds}, maxEdges:5000 -> ${byMaxEdges.summary.totalCallers}/${byMaxEdges.summary.totalsAreLowerBounds}`,
  )
}

// ── NEGATIVE CONTROLS: a walk nothing cut must NOT claim to be a floor ─────
{
  // `Update` is measured to fire NO bound at any fan-out budget (38/119 callers/
  // callees at budgets 50, 500 and 5000): the counts are stable, so they are
  // censuses and the flag must stay false.
  const free = await ask({ symbol: "Update", edgeLimit: 5000, maxEdges: 5000, timeBudgetMs: 0 })
  rows.push({ bound: "negative control (no bound)", symbol: "Update", total: free.summary.totalCallers, lower: free.summary.totalsAreLowerBounds, reasons: free.summary.truncationReasons })
  check(
    "GRPH-012 control: a walk with NO bound firing does not claim floors",
    free.summary.totalsAreLowerBounds === false,
    `totalCallers=${free.summary.totalCallers}, totalsAreLowerBounds=${free.summary.totalsAreLowerBounds}, reasons=${JSON.stringify(free.summary.truncationReasons)}`,
  )
  check(
    "GRPH-012 control: that control is genuine (its reason list is empty)",
    (free.summary.truncationReasons ?? []).length === 0,
    `reasons=${JSON.stringify(free.summary.truncationReasons)}`,
  )
}

// A transport cut alone must NOT promote the totals to floors: W20 keeps the
// engine total exact across a byte cut, so the flag has to stay false there.
{
  const before = process.env.BB_PAYLOAD_BUDGET_BYTES
  process.env.BB_PAYLOAD_BUDGET_BYTES = "4096"
  const tight = await ask({ symbol: "Update", edgeLimit: 5000, maxEdges: 5000, timeBudgetMs: 0 })
  if (before === undefined) delete process.env.BB_PAYLOAD_BUDGET_BYTES
  else process.env.BB_PAYLOAD_BUDGET_BYTES = before
  rows.push({ bound: "transport-only cut", total: tight.summary.totalCallers, lower: tight.summary.totalsAreLowerBounds, dropped: tight.summary.droppedRows, reasons: tight.summary.truncationReasons })
  check(
    "GRPH-012: a transport cut is NOT a walk bound (the byte budget alone does not floor the totals)",
    tight.summary.byteBudgetExhausted !== true || tight.summary.totalsAreLowerBounds === false,
    `byteBudgetExhausted=${tight.summary.byteBudgetExhausted} dropped=${tight.summary.droppedRows} totalsAreLowerBounds=${tight.summary.totalsAreLowerBounds}`,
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
      question: "Does totalsAreLowerBounds become true whenever ANY bound cut the walk, and stay false when none did?",
      generatedAt: new Date().toISOString(),
      rows,
      failures: fails,
      load1: load1(),
      verdict: fails.length === 0 ? "GREEN" : "RED",
    },
    null,
    2,
  ),
)
console.log(`\n${fails.length === 0 ? "GREEN" : "RED"} (${fails.length} failure(s))`)
process.exit(fails.length === 0 ? 0 : 1)
