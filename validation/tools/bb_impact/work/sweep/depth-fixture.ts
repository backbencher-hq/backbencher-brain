// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the deep-chain fixture for bb_impact's depth semantics.
//   A -> B -> C -> ... chain longer than maxDepth, so a depth-capped answer can
//   be compared against an exhaustive enumeration of the same rows.
// WHICH TOOL IT SERVES — bb_impact (maxDepth default 5).
// WHY IT IS SHAPED THIS WAY — every other bound in this tool declares itself
//   when it fires; the DEPTH cap is the one that can silently shorten a blast
//   radius, and a short blast radius is invisible to the reader. A fixture whose
//   chain is only 2 or 3 long cannot distinguish "exhaustive" from "capped", so
//   the chain is deliberately 12 deep with a single dependents tail.
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_impact/evidence/IMP-022-*.json
// EDIT TOGETHER WHEN THIS FILE CHANGES — verify-sweep-gate.ts (its G8 section),
//   src/lsp/impact.ts (IMPACT_BUDGET.maxDepth, boundaryReached).
// CONTRACTS IT MUST NOT BREAK — writes only inside its own data dir.
// ─────────────────────────────────────────────────────────────────────────────
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs"
import { join } from "node:path"

const ROOT = join(import.meta.dirname, "../../../../..")
const WORK = join(ROOT, "validation/tools/bb_impact/work/sweep")

export type DepthMeasurement = {
  chainLength: number
  maxDepth: number
  shownCount: number
  directCount: number
  totalCountIfKnown: number | null
  truncated: boolean | null
  truncationReason: string | null
  depthReached: number | null
  hasDepthCappedField: boolean
  countVerification: any
  exhaustiveCount: number
  /** Every symbol on the chain that a change to the root would really break. */
  missingFromAnswer: number
}

/** Build a chain root <- n1 <- n2 <- ... <- n{CHAIN} and measure the answer. */
export async function measureDepthCap(fixtureDbDir: string, chainLength = 12): Promise<DepthMeasurement> {
  const proj = mkdtempSync(join(WORK, "depth-fixture-"))
  try {
    mkdirSync(join(proj, "src"), { recursive: true })
    // fn0 is the root. fn{i+1} calls fn{i}. The chain is the ONLY dependency
    // shape in the project, so an exhaustive answer is exactly `chainLength`.
    for (let i = 0; i <= chainLength; i++) {
      const prev = i === 0 ? "" : `import { fn${i - 1} } from "./f${i - 1}"\n`
      const body = i === 0 ? "export function fn0(): number { return 1 }\n" : `${prev}export function fn${i}(): number { return fn${i - 1}() }\n`
      writeFileSync(join(proj, "src", `f${i}.ts`), body)
    }
    const prevData = process.env.BB_DATA_DIR
    process.env.BB_DATA_DIR = fixtureDbDir
    process.env.BB_NO_AUTO_REFRESH = "1"
    const { getProjectId } = await import(join(ROOT, "src/cli/index"))
    const { indexProjectParallel } = await import(join(ROOT, "src/ast/parallel-indexer"))
    const { createToolHandlers } = await import(join(ROOT, "src/mcp/tool-handlers"))
    const pid = getProjectId(proj)
    await indexProjectParallel(pid, proj, {})
    const handlers: any = createToolHandlers()
    const r = await handlers["bb_impact"]({ symbol: "fn0" }, { projectId: pid, projectPath: proj })
    if (r?.isError) throw new Error(`refused on the depth fixture: ${String(r.content?.[0]?.text).slice(0, 200)}`)
    const p = JSON.parse(String(r.content[0].text))
    if (prevData === undefined) delete process.env.BB_DATA_DIR
    else process.env.BB_DATA_DIR = prevData
    const shown = (p.data?.impact ?? []).map((d: any) => d.name)
    // Exhaustive = every fn1..fn{chainLength}, all of which really call the
    // previous symbol and are therefore broken by a change to fn0.
    const exhaustive: string[] = []
    for (let i = 1; i <= chainLength; i++) exhaustive.push(`fn${i}`)
    const missing = exhaustive.filter((n) => !shown.includes(n))
    return {
      chainLength,
      maxDepth: p.summary.budget?.maxDepth ?? -1,
      shownCount: p.summary.shownCount,
      directCount: p.summary.directCount,
      totalCountIfKnown: p.summary.totalCountIfKnown,
      truncated: p.summary.truncated,
      truncationReason: p.summary.truncationReason ?? null,
      depthReached: p.summary.traversal?.depthReached ?? null,
      hasDepthCappedField: p.summary.traversal ? "depthCapped" in p.summary.traversal : false,
      countVerification: p.summary.countVerification,
      exhaustiveCount: exhaustive.length,
      missingFromAnswer: missing.length,
    }
  } finally {
    rmSync(proj, { recursive: true, force: true })
  }
}
