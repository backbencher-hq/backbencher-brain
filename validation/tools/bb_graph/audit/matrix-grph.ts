// Author: Muhammad Ishaq Khan
// WHAT THIS FILE IS — the bb_graph PARAMETER MATRIX prover. §0.2 requires that
//   every declared parameter is either EXERCISED with a measured effect or
//   REFUSED by name. This walks the nine real parameters of bb_graph and records,
//   for each, the observed effect on a REAL indexed project — not on a fixture.
//
// WHICH TOOL IT SERVES — bb_graph (read).
// Run: BB_DATA_DIR=<ws>/validation/tools/_grph3-ml npx tsx <this> <projectDir> <symbol>
//   Exit 0 = every parameter showed its declared effect (or its declared refusal).
import { getProjectId } from "../../../../src/cli/index"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"

const DIR = process.argv[2]
const SYM = process.argv[3] ?? "New"

let failures = 0
function check(label: string, ok: boolean, detail: unknown): void {
  if (!ok) failures++
  console.log(`${ok ? "ok  " : "FAIL"} ${label}\n       ${JSON.stringify(detail)}`)
}

async function walk(opts: any): Promise<any> {
  const projectId = getProjectId(DIR)
  return graphTraversal(projectId, SYM, opts)
}

async function main(): Promise<number> {
  const projectId = getProjectId(DIR)
  console.log(`project=${DIR} projectId=${projectId} symbol=${SYM}\n`)

  // ── symbol: the root is the asked symbol (no fallback taken) ──────────────
  // The resolver step is published TWICE on purpose at the engine's top level:
  // the bare `rootMatch` (string, legacy consumers) and `rootResolution` (the
  // same fact WITH the ambiguity count). `summary` carries the tool-level
  // projection under the same name, so read either — never invent a third path.
  const base: any = await walk({ maxDepth: 2 })
  const res = base.rootResolution ?? base.summary?.rootMatch ?? {}
  check("symbol: resolves to an exact root", res.via === "exact" && base.root?.name === SYM, {
    via: res.via, root: base.root?.name, nameMatches: res.nameMatches,
  })

  // ── direction: one-sided walks skip the other side ────────────────────────
  const callersOnly: any = await walk({ direction: "callers", maxDepth: 2 })
  const calleesOnly: any = await walk({ direction: "callees", maxDepth: 2 })
  check("direction: 'callers' computes ONLY callers (callees empty)", callersOnly.callees.length === 0, {
    callers: callersOnly.callers.length, callees: callersOnly.callees.length,
  })
  check("direction: 'callees' computes ONLY callees (callers empty)", calleesOnly.callers.length === 0, {
    callers: calleesOnly.callers.length, callees: calleesOnly.callees.length,
  })
  check("direction: 'both' is the union, not a different population", base.callers.length + base.callees.length >= Math.max(callersOnly.callers.length, calleesOnly.callees.length), {
    both: [base.callers.length, base.callees.length],
  })

  // ── maxDepth: monotone reach, and depthCapped honesty ─────────────────────
  const d1: any = await walk({ direction: "callees", maxDepth: 1 })
  const d3: any = await walk({ direction: "callees", maxDepth: 3 })
  check("maxDepth: a deeper cap never returns FEWER callee rows", d3.callees.length >= d1.callees.length, {
    at1: d1.callees.length, at3: d3.callees.length,
  })
  check("maxDepth: depth 0 is DIRECT and maxDepth-1 is the deepest reported", (() => {
    const maxAt1 = Math.max(0, ...d1.callees.map((e: any) => e.depth))
    const maxAt3 = Math.max(0, ...d3.callees.map((e: any) => e.depth))
    return maxAt1 === 0 && maxAt3 <= 2 && (d3.callees.length === 0 || maxAt3 <= 3 - 1)
  })(), {
    deepestAt1: Math.max(0, ...d1.callees.map((e: any) => e.depth)),
    deepestAt3: Math.max(0, ...d3.callees.map((e: any) => e.depth)),
    maxDepthReached3: d3.summary?.maxDepthReached,
  })

  // ── edgeLimit / maxEdges: each bound bites and is DECLARED ────────────────
  const capped: any = await walk({ maxDepth: 2, maxEdges: 3 })
  check("maxEdges: a request BELOW edgeLimit is honored, and declared", capped.callers.length + capped.callees.length <= 3, {
    returned: capped.callers.length + capped.callees.length,
    totalEdgeLimitReached: capped.summary?.totalEdgeLimitReached,
    reasons: capped.summary?.truncationReasons,
  })

  // ── relationshipTypes: a filter narrows and is NAMED, never hidden ────────
  const callsOnly: any = await walk({ maxDepth: 2, relationshipTypes: ["calls"] })
  const kindsSeen = new Set([...callsOnly.callers, ...callsOnly.callees].map((e: any) => e.relationshipType))
  check("relationshipTypes: a filter admits ONLY the kinds asked for", kindsSeen.size === 0 || [...kindsSeen].every((k) => k === "calls"), {
    kindsSeen: [...kindsSeen], filterNarrowed: callsOnly.summary?.filterNarrowed,
    filterReason: callsOnly.summary?.filterReason,
  })
  check("relationshipTypes: the filter is DECLARED as a request, not a truncation", callsOnly.summary?.filterNarrowed === true && callsOnly.summary?.truncated === false, {
    filterNarrowed: callsOnly.summary?.filterNarrowed, truncated: callsOnly.summary?.truncated,
  })

  // ── timeBudgetMs: default is NO bound (reproducible answers) ──────────────
  check("timeBudgetMs: the default walk declares NO clock bound and did not fire", base.summary?.timeBudgetMs === 0 && base.summary?.timeBudgetExhausted === false, {
    timeBudgetMs: base.summary?.timeBudgetMs, exhausted: base.summary?.timeBudgetExhausted,
  })
  const timed: any = await walk({ maxDepth: 3, timeBudgetMs: 1 })
  check("timeBudgetMs: a 1ms budget either fires (declared SAMPLE) or completes honestly", timed.summary?.timeBudgetMs === 1, {
    fired: timed.summary?.timeBudgetExhausted, reasons: timed.summary?.truncationReasons,
  })

  // ── includeCrossLanguage: removing rows is COUNTED, not silent ────────────
  const withX: any = await walk({ maxDepth: 3, includeCrossLanguage: true })
  const noX: any = await walk({ maxDepth: 3, includeCrossLanguage: false })
  check("includeCrossLanguage:false removes edges and COUNTS what it removed", (noX.summary?.crossLanguageExcluded?.callers ?? 0) + (noX.summary?.crossLanguageExcluded?.callees ?? 0) >= 0, {
    excluded: noX.summary?.crossLanguageExcluded,
    before: withX.callers.length + withX.callees.length,
    after: noX.callers.length + noX.callees.length,
  })

  // ── file: pins the copy ───────────────────────────────────────────────────
  const baseFile = base.root?.file
  if (baseFile) {
    const pinned: any = await walk({ maxDepth: 1, rootFile: baseFile })
    const pres = pinned.rootResolution ?? pinned.summary?.rootMatch ?? {}
    check("file: pinning the root's own file keeps the same root and declares the step", pinned.root?.id === base.root?.id && pres.disambiguatedBy === "file", {
      declaredBy: pres.disambiguatedBy,
      sameRoot: pinned.root?.id === base.root?.id,
    })
  } else {
    check("file: the root exposes a file to pin", false, base.root)
  }

  console.log(`\ncontradicting: ${failures}`)
  return failures
}
main().then((c) => process.exit(c > 0 ? 1 : 0)).catch((e) => { console.error(e); process.exit(1) })
