// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the synthetic >200-dependent fixture for bb_impact's
//   node-budget honesty gate. bettercap's widest measured root has 164
//   dependents, so the declared 200-node budget NEVER FIRES on the reachable
//   corpus and a budget assertion there is green by luck, not by test.
// WHICH TOOL IT SERVES — bb_impact.
// WHY IT IS SHAPED THIS WAY — a budget gate that only ever sees an untruncated
//   answer cannot go red on a mutant that removes the truncation declaration.
//   This fixture has 250 distinct direct callers, so `shownCount` must hit 200
//   exactly, `truncated` must be true, and the declared total must exceed it.
//   It is indexed into a workspace data dir, never the shared store.
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_impact/evidence/IMP-017-budget.json
// EDIT TOGETHER WHEN THIS FILE CHANGES — verify-sweep-gate.ts (its G2 section),
//   src/lsp/impact.ts (IMPACT_BUDGET.maxNodes).
// CONTRACTS IT MUST NOT BREAK — no write outside its own data dir and evidence.
// ─────────────────────────────────────────────────────────────────────────────
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { join } from "node:path"

const ROOT = join(import.meta.dirname, "../../../../..")
const WORK = join(ROOT, "validation/tools/bb_impact/work/sweep")

export type BudgetMeasurement = {
  root: string
  callerFunctions: number
  shownCount: number
  directCount: number
  totalCountIfKnown: number | null
  truncated: boolean | null
  truncationReason: string | null
  maxNodes: number | null
  rowsDelivered: number
}

/** Build, index and query a fixture with more dependents than the node budget.
 *  Returns the measurement; the caller asserts on it. */
export async function measureNodeBudget(fixtureDbDir: string): Promise<BudgetMeasurement> {
  const CALLERS = 250
  const proj = mkdtempSync(join(WORK, "budget-fixture-"))
  try {
    mkdirSync(join(proj, "src"), { recursive: true })
    writeFileSync(join(proj, "src", "hub.ts"), "export function hubRoot(): number { return 1 }\n")
    const lines = ['import { hubRoot } from "./hub"']
    for (let i = 0; i < CALLERS; i++) lines.push(`export function caller${i}(): number { return hubRoot() }`)
    writeFileSync(join(proj, "src", "callers.ts"), lines.join("\n") + "\n")

    const dataBefore = process.env.BB_DATA_DIR
    process.env.BB_DATA_DIR = fixtureDbDir
    process.env.BB_NO_AUTO_REFRESH = "1"
    const { getProjectId } = await import(join(ROOT, "src/cli/index"))
    const { indexProjectParallel } = await import(join(ROOT, "src/ast/parallel-indexer"))
    const { createToolHandlers } = await import(join(ROOT, "src/mcp/tool-handlers"))
    const pid = getProjectId(proj)
    await indexProjectParallel(pid, proj, {})
    const handlers: any = createToolHandlers()
    const ctx = { projectId: pid, projectPath: proj }
    const r = await handlers["bb_impact"]({ symbol: "hubRoot" }, ctx)
    if (r?.isError) throw new Error(`bb_impact refused on the budget fixture: ${String(r.content?.[0]?.text).slice(0, 200)}`)
    const payload = JSON.parse(String(r.content[0].text))
    if (dataBefore === undefined) delete process.env.BB_DATA_DIR
    else process.env.BB_DATA_DIR = dataBefore
    return {
      root: "hubRoot",
      callerFunctions: CALLERS,
      shownCount: payload.summary.shownCount,
      directCount: payload.summary.directCount,
      totalCountIfKnown: payload.summary.totalCountIfKnown,
      truncated: payload.summary.truncated,
      truncationReason: payload.summary.truncationReason,
      maxNodes: payload.summary.budget?.maxNodes ?? null,
      rowsDelivered: (payload.data?.impact ?? []).length,
    }
  } finally {
    rmSync(proj, { recursive: true, force: true })
  }
}
