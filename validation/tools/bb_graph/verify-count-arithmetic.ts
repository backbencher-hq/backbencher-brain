// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the pass-2 gate for bb_graph's PUBLISHED ARITHMETIC, which
// pass 1 never checked: the summary's own numbers must add up under every bound a
// caller can fire.
// WHY IT IS SHAPED THIS WAY — pass 1 fixed the HONESTY FLAG (which bound fired).
// A flag can be honest while sitting beside numbers that do not sum, and then the
// answer is still wrong. So this gate asserts four identities that must hold on
// every bound: exact+cascaded+deeper === total (per direction), returned <= total
// (per direction), the delivered rows equal the declared returned counts, and the
// sum identity is checked on a walk where a bound DID fire, not only on a clean
// one — a sum that only holds when nothing is cut proves nothing.
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_graph/sweep/pass2-arithmetic.json
// CONTRACTS IT MUST NOT BREAK — read-only; never writes the index.
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const PROJECT_ID = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const CORPUS = "<corpus-root>/bettercap"
const OUT = "validation/tools/bb_graph/sweep/pass2-arithmetic.json"

const h = ((await import(path.join(ROOT, "src/mcp/tool-handlers"))) as any).createToolHandlers()
const ctx = { projectId: PROJECT_ID, projectPath: CORPUS }
const ask = async (a: any) => {
  const r = await h.bb_graph(a, ctx)
  const j = JSON.parse(String(r.content[0].text))
  return { s: j.summary, cRows: (j.data.callers ?? []).length, kRows: (j.data.callees ?? []).length }
}

const cases: Array<[string, any]> = [
  ["default", { symbol: "Run" }],
  ["site clip", { symbol: "Run", edgeLimit: 5, maxEdges: 5000 }],
  ["clock", { symbol: "Run", timeBudgetMs: 1, edgeLimit: 5000, maxEdges: 5000 }],
  ["fan-out", { symbol: "Run", edgeLimit: 5000, maxEdges: 5000 }],
  ["whole-answer", { symbol: "Run", edgeLimit: 5000, maxEdges: 20 }],
  ["clean walk", { symbol: "Update", edgeLimit: 5000, maxEdges: 5000 }],
  ["callees only", { symbol: "Run", direction: "callees", edgeLimit: 5000, maxEdges: 5000 }],
  ["callers only", { symbol: "Run", direction: "callers", edgeLimit: 5000, maxEdges: 5000 }],
  ["many copies", { symbol: "String", edgeLimit: 5000, maxEdges: 5000 }],
]

const rows: any[] = []
const fails: string[] = []
const check = (label: string, ok: boolean, detail: string) => {
  if (!ok) fails.push(`${label} — ${detail}`)
  console.log(`  ${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : " — " + detail}`)
}

for (const [label, args] of cases) {
  const { s, cRows, kRows } = await ask(args)
  const sumC = s.exactCallers + s.cascadedCallers + s.deeperCallers
  const sumK = s.exactCallees + s.cascadedCallees + s.deeperCallees
  rows.push({
    case: label,
    args,
    exactCallers: s.exactCallers, cascadedCallers: s.cascadedCallers, deeperCallers: s.deeperCallers, totalCallers: s.totalCallers,
    exactCallees: s.exactCallees, cascadedCallees: s.cascadedCallees, deeperCallees: s.deeperCallees, totalCallees: s.totalCallees,
    returnedCallers: s.returnedCallers, returnedCallees: s.returnedCallees, returnedEdges: s.returnedEdges, deliveredCallers: cRows, deliveredCallees: kRows,
    totalsAreLowerBounds: s.totalsAreLowerBounds, truncationReasons: s.truncationReasons,
  })
  check(`arith: ${label} — exact+cascaded+deeper === totalCallers`, sumC === s.totalCallers, `${sumC} vs ${s.totalCallers}`)
  check(`arith: ${label} — exact+cascaded+deeper === totalCallees`, sumK === s.totalCallees, `${sumK} vs ${s.totalCallees}`)
  check(`arith: ${label} — returnedCallers <= totalCallers`, s.returnedCallers <= s.totalCallers, `${s.returnedCallers} > ${s.totalCallers}`)
  check(`arith: ${label} — returnedCallees <= totalCallees`, s.returnedCallees <= s.totalCallees, `${s.returnedCallees} > ${s.totalCallees}`)
  check(`arith: ${label} — declared returnedCallers equals delivered rows`, s.returnedCallers === cRows, `${s.returnedCallers} vs ${cRows}`)
  // `returnedEdges` is a SEPARATE declaration from the two returned counts, and
  // pass 1 never checked it. A total that sums correctly beside a row count that
  // does not is still a wrong answer, so it is asserted against the rows sent.
  check(`arith: ${label} — declared returnedEdges equals delivered rows`, s.returnedEdges === cRows + kRows, `${s.returnedEdges} vs ${cRows + kRows}`)
  check(`arith: ${label} — returnedEdges === returnedCallers + returnedCallees`, s.returnedEdges === s.returnedCallers + s.returnedCallees, `${s.returnedEdges} vs ${s.returnedCallers}+${s.returnedCallees}`)
}

// The gate must not be satisfiable only on clean walks.
const cut = rows.filter((r) => (r.truncationReasons ?? []).some((x: string) => x !== "payload-byte-budget-exhausted"))
check("arith: the battery exercised a walk where a REAL bound fired (not only clean walks)", cut.length > 0, `bound-firing cases=${cut.length}`)

writeFileSync(OUT, JSON.stringify({ schemaVersion: 1, tool: "bb_graph", corpus: CORPUS, projectId: PROJECT_ID, generatedAt: new Date().toISOString(), rows, failures: fails, verdict: fails.length === 0 ? "GREEN" : "RED" }, null, 2))
console.log(`\n${fails.length === 0 ? "GREEN" : "RED"} (${fails.length} failure(s))`)
process.exit(fails.length === 0 ? 0 : 1)
