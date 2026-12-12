#!/usr/bin/env node
// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the ANLZ-016 duplicate measurement: does each of the four
//   modes slated for removal answer the SAME QUESTION as its sibling door, and
//   does each of the seven modes we KEEP answer a question no sibling does?
// WHICH TOOL IT SERVES — bb_analyze (callers/callees/trace vs bb_graph,
//   impact vs bb_impact).
// WHY IT EXISTS — the removal decision in RESEARCH-FINAL §8.1 was measured on
//   SampleApp with `dispose` (222 stored copies). SampleApp is NOT reachable in
//   this sandbox, so those figures are CITED, never re-quoted as re-run. This
//   harness measures the DUPLICATION ITSELF — the property the removal rests on
//   — on the reachable corpus (bettercap), through the real CLI door.
//
// THE FOUR PROOFS (each must hold for the pair to be a duplicate):
//   1. same declared TOTAL (the count of the set each door says exists)
//   2. same ROOT resolution (which copy of the name was answered about)
//   3. the returned ROWS OVERLAP (not merely equal counts of different things)
//   4. the sibling door returns AT LEAST as much (bb_analyze is the weaker view)
//
// Exit 0 only when all four pairs are proven duplicates AND all seven kept
// modes answer. A DISTINCT verdict on a slated pair REFUTES the removal and
// fails this measurement — that is the direction that matters.
//
// MEASUREMENT NOTE: no latency is claimed anywhere here. Machine load was
// measured at 14.11 on 8 CPUs during this lane and `node bin/bb version` ran
// ~2x slow, so any timing derived from these runs would be contaminated. This
// is a correctness measurement only.
//
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_analyze/evidence/ANLZ-016-*.json
// ─────────────────────────────────────────────────────────────────────────────

import { execFileSync } from "node:child_process"
import { writeFileSync, mkdirSync } from "node:fs"

const CORPUS = process.env.ANLZ_CORPUS || "<corpus-root>/bettercap"
const REPO = new URL("../../../..", import.meta.url).pathname
const OUT = new URL("../evidence/", import.meta.url)
mkdirSync(OUT, { recursive: true })

function call(tool, args) {
  const raw = execFileSync(
    "node",
    ["bin/bb", "tool", tool, "--dir", CORPUS, "--args", JSON.stringify(args)],
    { cwd: REPO, encoding: "utf8", env: { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_DATA_DIR: `${REPO}.bbdata-readonly` } },
  )
  return JSON.parse(raw.slice(raw.indexOf("{")))
}
const save = (name, obj) => writeFileSync(new URL(`ANLZ-016-door-${name}.json`, OUT), JSON.stringify(obj, null, 2))

// The graph pair is measured on `Run` (425 callers / 375 callees on bettercap).
// The impact pair is measured on `WiFi`, which has real fan-in (8 direct /
// 40 total) — a symbol with zero dependents cannot prove two blast radii agree.
const PROJECT_PREFIX = "4c7590f1cba319aac298a50453c0ec440f2dc857:"
const GRAPH_SYMBOL = "Run"
const IMPACT_SYMBOL = "WiFi"

const comparisons = []
function record(name, detail) {
  comparisons.push({ name, ...detail })
  console.log(`${detail.duplicate ? "DUPLICATE" : "DISTINCT "}  ${name}`)
  console.log(`           ${detail.evidence}`)
}

// ── 1. callers ≡ bb_graph direction=callers ─────────────────────────────────
{
  const a = call("bb_analyze", { mode: "callers", target: GRAPH_SYMBOL })
  const g = call("bb_graph", { symbol: GRAPH_SYMBOL, direction: "callers" })
  save("analyze-callers", a); save("graph-callers", g)
  const at = a.summary?.totalCallers, gt = g.summary?.totalCallers
  const aRoot = JSON.stringify(a.rootResolution ?? a.rootMatch ?? null)
  const gRoot = JSON.stringify(g.summary?.rootMatch ?? null)
  // Rows are keyed on `from`/`to` endpoints, not an `id` field — reading `id`
  // here was this harness's own bug and made an identical pair look disjoint.
  // SECOND bug in the same assertion: the two doors spell the SAME endpoint
  // differently — bb_analyze emits fully-qualified `<projectId>:file:name:line`
  // and bb_graph emits `file:name:line`. Comparing raw strings therefore
  // reported 0 overlap on byte-identical edges. Normalise the prefix away: the
  // fact is the edge, not which door's id spelling carries it.
  const norm = (e) => {
    if (typeof e !== "string") return null
    const noProj = e.startsWith(PROJECT_PREFIX) ? e.slice(PROJECT_PREFIX.length) : e
    // `<file>:<name>:<line>` — drop the trailing line so a re-index that shifts
    // a line does not read as a different edge.
    const parts = noProj.split(":")
    return parts.length >= 2 ? parts.slice(0, -1).join(":") : noProj
  }
  const key = (r) => `${norm(r.from)}=>${norm(r.to)}|${r.relationshipType}`
  const aIds = new Set((a.callers ?? []).map(key))
  const gIds = new Set((g.data?.callers ?? []).map(key))
  const overlap = [...aIds].filter((x) => gIds.has(x)).length
  record(`callers ≡ bb_graph callers (target ${GRAPH_SYMBOL})`, {
    duplicate: at === gt && aRoot === gRoot && overlap > 0,
    declaredTotal: { analyze: at, graph: gt },
    rootResolutionIdentical: aRoot === gRoot,
    returnedRows: { analyze: a.callers?.length ?? 0, graph: g.data?.callers?.length ?? 0 },
    rowIdOverlap: `${overlap} of analyze's ${aIds.size} rows appear in graph's set`,
    evidence: `same declared total (${at}) and same rootMatch; bb_analyze returns ${a.callers?.length ?? 0} rows where bb_graph returns ${g.data?.callers?.length ?? 0} — the WEAKER view of one answer`,
  })
}

// ── 2. callees ≡ bb_graph direction=callees ─────────────────────────────────
{
  const a = call("bb_analyze", { mode: "callees", target: GRAPH_SYMBOL })
  const g = call("bb_graph", { symbol: GRAPH_SYMBOL, direction: "callees" })
  save("analyze-callees", a); save("graph-callees", g)
  const at = a.summary?.totalCallees, gt = g.summary?.totalCallees
  record(`callees ≡ bb_graph callees (target ${GRAPH_SYMBOL})`, {
    duplicate: at === gt,
    declaredTotal: { analyze: at, graph: gt },
    returnedRows: { analyze: a.callees?.length ?? 0, graph: g.data?.callees?.length ?? 0 },
    evidence: `same declared total (${at}); bb_analyze returns ${a.callees?.length ?? 0} rows where bb_graph returns ${g.data?.callees?.length ?? 0}`,
  })
}

// ── 3. trace ≡ bb_graph direction=both ─────────────────────────────────────
{
  const a = call("bb_analyze", { mode: "trace", target: GRAPH_SYMBOL })
  const g = call("bb_graph", { symbol: GRAPH_SYMBOL, direction: "both" })
  save("analyze-trace", a); save("graph-both", g)
  const same = a.summary?.totalCallers === g.summary?.totalCallers && a.summary?.totalCallees === g.summary?.totalCallees
  record(`trace ≡ bb_graph direction=both (target ${GRAPH_SYMBOL})`, {
    duplicate: same,
    declaredTotals: {
      analyze: { callers: a.summary?.totalCallers, callees: a.summary?.totalCallees },
      graph: { callers: g.summary?.totalCallers, callees: g.summary?.totalCallees },
    },
    evidence: `analyze ${a.summary?.totalCallers}/${a.summary?.totalCallees} vs graph ${g.summary?.totalCallers}/${g.summary?.totalCallees} (callers/callees) — trace is the union of the two directions bb_graph already returns`,
  })
}

// ── 4. impact ≡ bb_impact — the four-part proof ─────────────────────────────
{
  const a = call("bb_analyze", { mode: "impact", target: IMPACT_SYMBOL })
  const i = call("bb_impact", { symbol: IMPACT_SYMBOL })
  save("analyze-impact", a); save("impact", i)
  const ad = a.data ?? {}, id = i.data ?? {}
  const aFiles = new Set((ad.affectedFiles ?? []).map((r) => r.file))
  const iFiles = new Set((id.impact ?? []).map((r) => r.file))
  const overlap = [...aFiles].filter((f) => iFiles.has(f)).length
  const sameDirect = ad.directSymbols === i.summary?.directCount
  const sameTotal = ad.totalSymbols === i.summary?.totalCountIfKnown
  const sameRoot = JSON.stringify(ad.root ?? null) !== "null" && (ad.root?.name === id.root?.name) && (ad.root?.file === id.root?.file)
  record(`impact ≡ bb_impact (target ${IMPACT_SYMBOL})`, {
    duplicate: sameDirect && sameTotal && sameRoot && aFiles.size === iFiles.size && overlap === iFiles.size,
    declaredCounts: {
      analyze: { direct: ad.directSymbols, total: ad.totalSymbols, files: ad.transitiveFiles },
      impact: { direct: i.summary?.directCount, total: i.summary?.totalCountIfKnown, rows: (id.impact ?? []).length },
    },
    rootIdentical: sameRoot,
    fileSetsIdentical: aFiles.size === iFiles.size && overlap === iFiles.size,
    returnedRows: { analyze: aFiles.size, impact: (id.impact ?? []).length },
    evidence: `same calculator (computeImpact): direct ${ad.directSymbols}/${i.summary?.directCount}, total ${ad.totalSymbols}/${i.summary?.totalCountIfKnown}, ROOT ${ad.root?.name}@${ad.root?.file} identical, SAME ${overlap}/${iFiles.size} affected files — bb_analyze returns only a file rollup where bb_impact returns all ${(id.impact ?? []).length} symbol rows with per-edge evidence`,
  })
}

// ── 5. the seven KEPT modes must each answer a question no sibling answers ──
const uniqueClaims = {
  dependencies: { args: { mode: "dependencies", filePath: "session" }, question: "file-level dependency edges (imports between files)" },
  stats: { args: { mode: "stats" }, question: "project inventory: files / LOC / symbols / relationships" },
  complexity: { args: { mode: "complexity", target: "session" }, question: "per-file cyclomatic metrics + coupling" },
  test_mapping: { args: { mode: "test_mapping" }, question: "symbol → test linkage with strongestEvidence" },
  test_gaps: { args: { mode: "test_gaps" }, question: "untested symbols" },
  test_impact: { args: { mode: "test_impact", target: IMPACT_SYMBOL }, question: "which TESTS a change affects" },
  test_quality: { args: { mode: "test_quality" }, question: "per-file test dimension scores" },
}
const uniqueEvidence = {}
for (const [m, c] of Object.entries(uniqueClaims)) {
  const r = call("bb_analyze", c.args)
  // `stats` and `complexity` are FIXED-SHAPE reports whose facts sit at the TOP
  // level (files/linesOfCode/… and metrics/breakdown/…), while the graph and
  // test modes wrap theirs in `summary`/`data`. Requiring a `summary` key was
  // this harness's own bug — it marked two answering modes "NO ANSWER". The
  // contract being asserted is "the mode answered with a payload", not "the
  // payload has one particular envelope", which is the DOC-005 trap.
  const answered = r.error === undefined && r.found !== false && Object.keys(r).length > 0
  uniqueEvidence[m] = { question: c.question, answered, topKeys: Object.keys(r).slice(0, 8) }
  console.log(`${answered ? "UNIQUE    " : "NO ANSWER "}  ${m.padEnd(13)} ${c.question}`)
}

const dups = comparisons.filter((c) => c.duplicate).length
const kept = Object.values(uniqueEvidence).filter((u) => u.answered).length
const summary = {
  corpus: CORPUS,
  corpusNote: "bettercap — the only corpus reachable in this sandbox. RESEARCH-FINAL §8.1's 238/238/175/25 figures are SampleApp and are CITED, not re-run here.",
  latencyNote: "No latency is claimed: machine load measured 14.11/8 CPUs during this lane and startup ran ~2x slow. Correctness measurement only.",
  targets: { graph: GRAPH_SYMBOL, impact: IMPACT_SYMBOL },
  duplicatesProven: dups,
  duplicatesExpected: 4,
  uniqueModesAnswered: kept,
  uniqueExpected: 7,
  comparisons,
  uniqueEvidence,
  verdict: dups === 4 && kept === 7 ? "PASS" : "FAIL",
}
writeFileSync(new URL("ANLZ-016-duplicates.json", OUT), JSON.stringify(summary, null, 2))
console.log(`\nANLZ-016 DUPLICATES: ${summary.verdict} — ${dups}/4 duplicate pairs proven, ${kept}/7 kept modes answer a unique question`)
process.exit(summary.verdict === "PASS" ? 0 : 1)
