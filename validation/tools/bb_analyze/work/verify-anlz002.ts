// verify-anlz002.ts — ANLZ-002: the callers depth must be DECLARED and TAKEABLE.
// Asserts the effect, not the acceptance: a depth the caller sets must change
// the answer, and the default must match bb_graph's on the same index.
import { callAnalyze } from "./harness"
import { getProjectId } from "../../../../src/cli/index"
import { graphTraversal } from "../../../../src/intelligence/graph/graph-engine"
const DIR = process.argv[2] ?? "<corpus-root>/SampleApp"
let fail = 0
const check = (label: string, ok: boolean, detail = "") => {
  console.log(`  ${ok ? "ok" : "FAIL"}: ${label}${ok ? "" : " — " + detail}`)
  if (!ok) fail++
}

const TARGET = "dispose"
const dflt = await callAnalyze(DIR, { mode: "callers", target: TARGET })
check("default callers answer declares depthCap", Number.isInteger(dflt.json?.summary?.maxDepth), JSON.stringify(dflt.json?.summary?.maxDepth))
check("default depthCap is 5 (bb_graph's default, so the doors agree)", dflt.json?.summary?.maxDepth === 5, String(dflt.json?.summary?.maxDepth))
check("default answer publishes maxDepthReached", Number.isInteger(dflt.json?.summary?.maxDepthReached), JSON.stringify(dflt.json?.summary?.maxDepthReached))
check("default answer publishes depthCapped", typeof dflt.json?.summary?.depthCapped === "boolean", JSON.stringify(dflt.json?.summary?.depthCapped))

// THE EFFECT: an explicit depth must change the answer's declared cap AND the
// edge set. Echoing the number is not enough — that would pass on a parameter
// the handler accepts and the engine ignores.
const d3 = await callAnalyze(DIR, { mode: "callers", target: TARGET, maxDepth: 3 })
check("maxDepth:3 is accepted", !d3.isError, d3.text.slice(0, 160))
check("maxDepth:3 changes the declared cap to 3", d3.json?.summary?.maxDepth === 3, JSON.stringify(d3.json?.summary?.maxDepth))
const d5 = await callAnalyze(DIR, { mode: "callers", target: TARGET, maxDepth: 5 })
check("maxDepth:5 changes the declared cap to 5", d5.json?.summary?.maxDepth === 5, JSON.stringify(d5.json?.summary?.maxDepth))
// The RETURNED page is a prefix (limit 25), so a deeper walk appends edges and
// the first 25 can be byte-identical — that is the page contract working, not
// the depth being ignored. The declared TOTAL is what a depth changes, and it is
// the number the answer uses to tell a caller the set is bigger than the page.
const t3 = d3.json?.summary?.totalCallers, t5 = d5.json?.summary?.totalCallers
check("maxDepth CHANGES the declared total (depth is not just echoed)",
  t3 !== t5, `totalCallers identical at both depths: ${t3}`)
console.log(`        measured: depth 3 -> totalCallers ${t3}, depth 5 -> totalCallers ${t5} (both pages are 25-edge prefixes)`)

// Convergence with bb_graph on the SAME index, at the SAME depth.
const pid = getProjectId(DIR)
const g = await graphTraversal(pid as any, TARGET, { direction: "callers", maxDepth: 5, timeBudgetMs: 2000 })
const analyzeTotal = d5.json?.summary?.totalCallers
const graphTotal = g.summary?.totalCallers
check("bb_analyze depth-5 totalCallers equals bb_graph depth-5 totalCallers",
  analyzeTotal === graphTotal, `analyze=${analyzeTotal} graph=${graphTotal}`)

// Out-of-range is REFUSED by name, not clamped.
const tooDeep = await callAnalyze(DIR, { mode: "callers", target: TARGET, maxDepth: 99 })
check("maxDepth above the engine ceiling is REFUSED by name", tooDeep.isError && tooDeep.text.includes("maxDepth must be an integer between"), tooDeep.text.slice(0, 140))
const zero = await callAnalyze(DIR, { mode: "callers", target: TARGET, maxDepth: 0 })
check("maxDepth:0 is REFUSED rather than silently defaulted", zero.isError, zero.text.slice(0, 140))
const frac = await callAnalyze(DIR, { mode: "callers", target: TARGET, maxDepth: 2.5 })
check("a fractional maxDepth is REFUSED (the engine floors it silently otherwise)", frac.isError, frac.text.slice(0, 140))
const wrongMode = await callAnalyze(DIR, { mode: "stats", maxDepth: 3 })
check("maxDepth is REFUSED by name on a mode that does not walk", wrongMode.isError && wrongMode.text.includes("maxDepth does not apply"), wrongMode.text.slice(0, 140))

// The not-found answer declares the SAME depth bound (key set + value).
const nf = await callAnalyze(DIR, { mode: "callers", target: "zzzNoSuchSymbolZzz", maxDepth: 4 })
check("not-found answer declares the depth that was asked for (4), not 0", nf.json?.summary?.maxDepth === 4, JSON.stringify(nf.json?.summary?.maxDepth))

console.log(fail === 0 ? "\nANLZ-002: PASS" : `\nANLZ-002: ${fail} FAILURE(S)`)
process.exit(fail === 0 ? 0 : 1)
