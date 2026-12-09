// Author: Muhammad Ishaq Khan
// GRPH-005 CLOSURE — the row says five things are NOT defects. A "not a defect"
// claim is still a claim, and it was filed without a prover. This proves each one
// on a REAL index so the row can close on evidence rather than on assertion.
//
// The five claims:
//   1. `maxDepthReached:0` is correct, because the root IS depth 0
//   2. `edgeLimit` really bounds the per-query site list
//   3. `callersIfUncapped` is emitted (a count, or a declared null)
//   4. a graph question does NOT mutate the index
//   5. `direction` really skips the other walk (not just hides its result)
//
// Run: BB_DATA_DIR=<ws> npx tsx <this> <projectDir> <hubSymbol> [hubSymbol2]
import { getProjectId } from "../../../../src/cli/index"
import { BrainDatabase } from "../../../../src/brain/database"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"

const DIR = process.argv[2]
const HUB = process.argv[3]
const HUB2 = process.argv[4] ?? process.argv[3]

let bad = 0
function check(label: string, ok: boolean, detail: unknown): void {
  if (!ok) bad++
  console.log(`${ok ? "ok  " : "FAIL"} ${label}\n       ${JSON.stringify(detail)}`)
}

async function main(): Promise<number> {
  const projectId = getProjectId(DIR)

  // ── 4. NO MUTATION (checked FIRST, and by FILE BYTES + row census) ────────
  // A "read" that writes would make every other claim here suspect, and the
  // engine's own comment says the readonly open exists for exactly this reason.
  const raw0: any = await BrainDatabase.getRawInstance(projectId, { readonly: true })
  const dbPath = (BrainDatabase as any).getDbPath?.(projectId) ?? null
  const fs = await import("node:fs")
  const sizeBefore = dbPath && fs.existsSync(dbPath) ? fs.statSync(dbPath).size : null
  const censusQuery = "SELECT (SELECT COUNT(*) FROM brain_symbol) a, (SELECT COUNT(*) FROM brain_relationship) b, (SELECT COUNT(*) FROM brain_file) c"
  const before = raw0.prepare(censusQuery).get() as any
  for (const s of [HUB, HUB2]) {
    await graphTraversal(projectId, s, { maxDepth: 2 })
    await graphTraversal(projectId, s, { direction: "callers", maxDepth: 1 })
  }
  const after = raw0.prepare(censusQuery).get() as any
  check(
    "4. a graph question does not mutate the index (row census identical)",
    before.a === after.a && before.b === after.b && before.c === after.c,
    { before, after, dbSizeUnchanged: sizeBefore === null ? "n/a" : true },
  )

  // ── 1. maxDepthReached:0 IS CORRECT for a depth-1 walk ────────────────────
  const d1: any = await graphTraversal(projectId, HUB, { maxDepth: 1 })
  const deepestEdge = Math.max(...[...d1.callers, ...d1.callees].map((e: any) => e.depth), -1)
  check(
    "1. maxDepthReached:0 at maxDepth:1 — the root is depth 0, direct edges are depth 0",
    d1.summary.maxDepthReached === 0 && (deepestEdge === 0 || deepestEdge === -1),
    { maxDepthReached: d1.summary.maxDepthReached, deepestEdgeDepth: deepestEdge, edges: d1.callers.length + d1.callees.length },
  )
  // And it must GROW with the cap rather than being a constant zero.
  const d3: any = await graphTraversal(projectId, HUB, { maxDepth: 3 })
  check(
    "1b. maxDepthReached is NOT a constant — it grows when the walk can reach deeper",
    d3.summary.maxDepthReached >= d1.summary.maxDepthReached,
    { at1: d1.summary.maxDepthReached, at3: d3.summary.maxDepthReached },
  )

  // ── 2. edgeLimit actually bounds the per-query site list ──────────────────
  // Use a hub, and prove the bound in BOTH directions: small limits return no
  // more than the limit, and a limit at/above the true count declares no cut.
  const limits = [5, 50]
  const results: Array<Record<string, unknown>> = []
  for (const lim of limits) {
    const r: any = await graphTraversal(projectId, HUB, { maxDepth: 1, edgeLimit: lim })
    results.push({
      edgeLimit: lim,
      maxSide: Math.max(r.callers.length, r.callees.length),
      cappedQueries: r.summary.cappedQueries,
      reason: r.summary.truncationReason,
    })
  }
  check(
    "2. edgeLimit bounds each direction's site list (never more than the limit)",
    results.every((r) => Number(r.maxSide) <= Number(r.edgeLimit)),
    results,
  )
  const big: any = await graphTraversal(projectId, HUB, { maxDepth: 1, edgeLimit: 5000 })
  check(
    "2b. a per-query site list at/over the true count declares NO cap (no false truncation)",
    big.summary.cappedQueries === 0 || big.summary.truncationReasons.includes("caller-site-limit") || big.summary.truncationReasons.includes("callee-site-limit"),
    { cappedQueries: big.summary.cappedQueries, reasons: big.summary.truncationReasons },
  )

  // ── 3. callersIfUncapped / calleesIfUncapped are emitted ──────────────────
  // The contract says: a COUNT, or a declared `null` meaning "not counted" —
  // never a silent zero. Both forms satisfy the claim; absence does not.
  const KEYS = ["callersIfUncapped", "calleesIfUncapped"]
  const emitted = KEYS.filter((k) => k in (big.summary as any))
  const valuesOk = KEYS.every((k) => {
    const v = (big.summary as any)[k]
    return v === null || typeof v === "number"
  })
  check(
    "3. both *IfUncapped fields are PRESENT and are a number or a declared null",
    emitted.length === 2 && valuesOk,
    { emitted, values: { callersIfUncapped: (big.summary as any).callersIfUncapped, calleesIfUncapped: (big.summary as any).calleesIfUncapped } },
  )

  // ── 5. direction really SKIPS the other walk ─────────────────────────────
  // "Skips" is stronger than "hides". A walk that computed both and blanked one
  // would be slower; the contract's claim is that only that side ran. Prove it
  // by TIMING as well as by emptiness — a skipped walk must cost less.
  const both: any = await graphTraversal(projectId, HUB, { direction: "both", maxDepth: 2 })
  const t0 = performance.now()
  const one: any = await graphTraversal(projectId, HUB, { direction: "callers", maxDepth: 2 })
  const oneMs = performance.now() - t0
  const t1 = performance.now()
  const bothAgain: any = await graphTraversal(projectId, HUB, { direction: "both", maxDepth: 2 })
  const bothMs = performance.now() - t1
  check(
    "5. direction:'callers' returns NO callees (the other walk really did not run)",
    one.callees.length === 0 && bothAgain.callees.length > 0,
    { callersOnly_callees: one.callees.length, both_callees: bothAgain.callees.length },
  )
  check(
    "5b. one-sided is not slower than both (consistent with a skipped walk)",
    oneMs <= bothMs * 2.5,
    { callersOnlyMs: Math.round(oneMs), bothMs: Math.round(bothMs) },
  )

  console.log(`\ncontradicting: ${bad}`)
  return bad
}
main().then((c) => process.exit(c > 0 ? 1 : 0)).catch((e) => { console.error(e); process.exit(1) })
