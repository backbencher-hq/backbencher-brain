import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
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
  ["wide open", { symbol: "Update", edgeLimit: 5000, maxEdges: 5000 }],
  ["callees only", { symbol: "Run", direction: "callees", edgeLimit: 5000, maxEdges: 5000 }],
  ["callers only", { symbol: "Run", direction: "callers", edgeLimit: 5000, maxEdges: 5000 }],
]
let bad = 0
console.log("case".padEnd(15), "sumC", "totC", "sumK", "totK", "ret<=tot", "ok")
for (const [label, args] of cases) {
  const { s, cRows, kRows } = await ask(args)
  const sumC = s.exactCallers + s.cascadedCallers + s.deeperCallers
  const sumK = s.exactCallees + s.cascadedCallees + s.deeperCallees
  const invC = sumC === s.totalCallers
  const invK = sumK === s.totalCallees
  const retOk = s.returnedCallers <= s.totalCallers && s.returnedCallees <= s.totalCallees
  const rowsOk = cRows === s.returnedCallers && kRows === s.returnedCallees
  const ok = invC && invK && retOk && rowsOk
  if (!ok) bad++
  console.log(label.padEnd(15), String(sumC).padStart(4), String(s.totalCallers).padStart(4), String(sumK).padStart(4), String(s.totalCallees).padStart(4), String(retOk).padEnd(8), ok, ok ? "" : `rowsC=${cRows}/${s.returnedCallers} rowsK=${kRows}/${s.returnedCallees}`)
}
console.log(`\nbad=${bad} verdict=${bad === 0 ? "GREEN" : "RED"}`)
process.exit(bad === 0 ? 0 : 1)
