import path from "node:path"
const mod: any = await import(path.join(process.cwd(), "src/mcp/tool-handlers"))
const h = mod.createToolHandlers()
const ctx = { projectId: "4c7590f1cba319aac298a50453c0ec440f2dc857", projectPath: "<corpus-root>/bettercap" }
const ask = async (a: any) => {
  const r = await h.bb_graph(a, ctx)
  const s = JSON.parse(String(r.content[0].text)).summary
  return { total: s.totalCallers, lower: s.totalsAreLowerBounds, reasons: s.truncationReasons as string[] }
}
const TRANSPORT = "payload-byte-budget-exhausted"
console.log("Every engine bound should floor the count EXCEPT the transport cut:\n")
const tests = [
  ["site clip",      { symbol: "Run", edgeLimit: 5, maxEdges: 5000 },                       { symbol: "Run", edgeLimit: 5000, maxEdges: 5000 }],
  ["whole-answer cap", { symbol: "Run", edgeLimit: 5000, maxEdges: 20 },                    { symbol: "Run", edgeLimit: 5000, maxEdges: 5000 }],
  ["clock",          { symbol: "Run", timeBudgetMs: 1, edgeLimit: 5000, maxEdges: 5000 },  { symbol: "Run", edgeLimit: 5000, maxEdges: 5000 }],
]
for (const [label, lo, hi] of tests as any) {
  const a = await ask(lo), b = await ask(hi)
  const walkReasons = a.reasons.filter((r: string) => r !== TRANSPORT)
  console.log(`${String(label).padEnd(18)} total ${String(a.total).padStart(4)} -> ${String(b.total).padStart(4)} raised=${String(b.total > a.total).padEnd(5)} lower=${String(a.lower).padEnd(5)} walkReasons=${walkReasons.length}`)
}
console.log("\nTransport cut ALONE must NOT raise the engine count:")
const full = await ask({ symbol: "Run", edgeLimit: 5000, maxEdges: 5000 })
const tight = await ask({ symbol: "Run", edgeLimit: 5000, maxEdges: 5000 })
console.log("  full total:", full.total, "reasons:", JSON.stringify(full.reasons))
