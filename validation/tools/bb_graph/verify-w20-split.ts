// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the W20 SPLIT prover for bb_graph's byte-budget path. It
// forces the 4 KB transport budget the payload gate uses and asserts the one
// property that split exists to protect: the TOTAL the engine counted is not
// overwritten by the RETURNED page, and the returned counts equal the rows
// actually delivered.
// WHICH TOOL IT SERVES — bb_graph.
// WHY IT IS SHAPED THIS WAY — it imports the handler from `src/`, not
// `bin/bb` (which runs the compiled `dist/`). A prover that executes a stale
// build cannot tell a planted regression from a rebuild, and the whole point of
// this file is to be run against a mutated working tree. It reads the two
// numbers from ONE payload, so "the total equals the page" is detectable as
// equality rather than being hidden behind a `>=` that equality satisfies.
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_graph/sweep/w20-split.json,
// validation/tools/bb_graph/sweep/w20-{RED,GREEN}.log
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/mcp/tools/bb_graph/handler.ts,
// script/m73/verify-payload-envelope.ts, docs/BB_GRAPH.md.
// CONTRACTS IT MUST NOT BREAK — read-only; never writes the index.
// ─────────────────────────────────────────────────────────────────────────────

import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const OUT = "validation/tools/bb_graph/verify-w20-split.json"
const PROJECT_ID = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const PROJECT_PATH = "<corpus-root>/bettercap"

const load1 = (): number => Number(readFileSync("/proc/loadavg", "utf8").split(" ")[0])

async function main(): Promise<void> {
  const { createToolHandlers } = (await import(path.join(ROOT, "src/mcp/tool-handlers"))) as any
  const handlers = createToolHandlers() as Record<string, (a: any, c: any) => Promise<any>>
  const ctx = { projectId: PROJECT_ID, projectPath: PROJECT_PATH }

  const call = async (budget: string | null) => {
    if (budget === null) delete process.env.BB_PAYLOAD_BUDGET_BYTES
    else process.env.BB_PAYLOAD_BUDGET_BYTES = budget
    const res = await handlers["bb_graph"]!({ symbol: "Run" }, ctx)
    const j = JSON.parse(String(res?.content?.[0]?.text ?? ""))
    return { summary: j.summary, rows: j.data?.callers?.length ?? 0, calleeRows: j.data?.callees?.length ?? 0 }
  }

  const full = await call(null)
  const tight = await call("4096")
  delete process.env.BB_PAYLOAD_BUDGET_BYTES

  const checks: Array<{ label: string; ok: boolean; detail: string }> = []
  const add = (label: string, ok: boolean, detail: string) => checks.push({ label, ok, detail })

  add(
    "the 4 KB budget actually cut this answer (the assertion is not vacuous)",
    tight.summary.byteBudgetExhausted === true && tight.summary.returnedCallers < full.summary.returnedCallers,
    `byteBudgetExhausted=${tight.summary.byteBudgetExhausted} returned ${tight.summary.returnedCallers} vs ${full.summary.returnedCallers}`,
  )
  add(
    "the ENGINE total is NOT overwritten by the returned page (W20 split)",
    tight.summary.totalCallers === full.summary.totalCallers,
    `default totalCallers=${full.summary.totalCallers}, forced-4KB totalCallers=${tight.summary.totalCallers}`,
  )
  add(
    "the total is genuinely larger than the page it bounds (not an identity)",
    tight.summary.totalCallers > tight.summary.returnedCallers,
    `totalCallers=${tight.summary.totalCallers} returnedCallers=${tight.summary.returnedCallers}`,
  )
  add(
    "the declared RETURNED counts equal the rows delivered",
    tight.summary.returnedCallers === tight.rows && tight.summary.returnedCallees === tight.calleeRows,
    `returnedCallers=${tight.summary.returnedCallers} rows=${tight.rows}; returnedCallees=${tight.summary.returnedCallees} calleeRows=${tight.calleeRows}`,
  )

  for (const c of checks) console.log(`  ${c.ok ? "ok  " : "FAIL"} ${c.label}${c.ok ? "" : " — " + c.detail}`)
  const failed = checks.filter((c) => !c.ok)
  writeFileSync(
    OUT,
    JSON.stringify(
      {
        schemaVersion: 1,
        tool: "bb_graph",
        corpus: PROJECT_PATH,
        projectId: PROJECT_ID,
        question: "Under a forced 4 KB transport budget, is the engine TOTAL preserved and the RETURNED page separately declared?",
        full: { totalCallers: full.summary.totalCallers, returnedCallers: full.summary.returnedCallers },
        tight: {
          totalCallers: tight.summary.totalCallers,
          returnedCallers: tight.summary.returnedCallers,
          rows: tight.rows,
          returnedCallees: tight.summary.returnedCallees,
          calleeRows: tight.calleeRows,
          byteBudgetExhausted: tight.summary.byteBudgetExhausted,
        },
        checks,
        load1: load1(),
        verdict: failed.length === 0 ? "GREEN" : "RED",
      },
      null,
      2,
    ),
  )
  console.log(`\n${failed.length === 0 ? "GREEN" : "RED"} (${failed.length} failure(s))`)
  process.exit(failed.length === 0 ? 0 : 1)
}

main().catch((e) => {
  console.error(e)
  process.exit(2)
})
