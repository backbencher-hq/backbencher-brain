// GRPH-001 RED prover — run BEFORE and AFTER the fix; the same command must
// change verdict. Decisive pair: two depths that return the SAME edge set must
// report the SAME `truncated`, because nothing was cut between them.
//
// Also asserts the MIRROR case, so the fix cannot be "make truncated false
// everywhere": a real cut (maxEdges:1) must still say truncated:true.
import { writeFileSync, mkdirSync } from "node:fs"
import { graphTraversal } from "../../../src/intelligence/graph/graph-engine"
import { getProjectId } from "../../../src/cli/index"

const DIR = process.argv[2]
const OUT = process.argv[3] || null
const projectId = await getProjectId(DIR)
const edgeId = (e: any) => `${e.rowId}|${e.from}|${e.to}`
const set = (edges: any[]) => [...new Set(edges.map(edgeId))].sort()

const fact: any = { project: DIR, projectId, pairs: [], contradicting: 0, realCutStillTruncated: null, depthCappedField: null }

// The decisive pairs measured on the reference index: (2,3) for _onSubmit and
// _processPayment callers return identical edge sets.
for (const sym of ["_onSubmit", "_processPayment"]) {
  const a: any = await graphTraversal(projectId, sym, { direction: "callers", maxDepth: 2, timeBudgetMs: 0 })
  const b: any = await graphTraversal(projectId, sym, { direction: "callers", maxDepth: 3, timeBudgetMs: 0 })
  const sameSet = JSON.stringify(set(a.callers)) === JSON.stringify(set(b.callers))
  const sameFlag = a.summary.truncated === b.summary.truncated
  // THE DEFECT, stated as the contradiction it is: two depths that return the
  // IDENTICAL edge set cannot both have withheld evidence inside the shallower
  // scope, so neither may declare truncation. (Requiring the flags to DIFFER
  // would miss the shipped bug, where both runs said `true` — the same wrong
  // answer twice is still wrong once.)
  const row = {
    symbol: sym,
    maxDepth2: { edges: set(a.callers).length, truncated: a.summary.truncated, reasons: a.summary.truncationReasons },
    maxDepth3: { edges: set(b.callers).length, truncated: b.summary.truncated, reasons: b.summary.truncationReasons },
    sameEdgeSet: sameSet,
    sameTruncatedFlag: sameFlag,
    defect: sameSet && (a.summary.truncated === true || b.summary.truncated === true),
    depthCappedPublished: "depthCapped" in a.summary,
  }
  if (row.defect) fact.contradicting++
  fact.pairs.push(row)
}

// Mirror case: a bound that DOES withhold evidence must still declare it.
const cut: any = await graphTraversal(projectId, "_processPayment", { direction: "callers", maxDepth: 5, maxEdges: 1, timeBudgetMs: 0 })
fact.realCutStillTruncated = {
  edges: cut.callers.length + cut.callees.length,
  truncated: cut.summary.truncated,
  reasons: cut.summary.truncationReasons,
  ok: cut.summary.truncated === true,
}

// The cap must still be VISIBLE as its own fact after the fix (do not delete the
// signal, move it): `depthCapped` true when a child exists beyond the depth asked.
const deep: any = await graphTraversal(projectId, "_processPayment", { direction: "callers", maxDepth: 2, timeBudgetMs: 0 })
fact.depthCappedField = {
  present: "depthCapped" in deep.summary,
  value: (deep.summary as any).depthCapped ?? null,
}

fact.verdict = fact.contradicting === 0 && fact.realCutStillTruncated.ok && fact.depthCappedField.present && fact.depthCappedField.value === true
  ? "GREEN"
  : "RED"
console.log(JSON.stringify(fact, null, 2))
if (OUT) { mkdirSync(OUT.replace(/\/[^/]+$/, ""), { recursive: true }); writeFileSync(OUT, JSON.stringify(fact, null, 2)) }
process.exit(fact.verdict === "GREEN" ? 0 : 1)
