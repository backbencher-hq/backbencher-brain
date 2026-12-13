// Make POST-SCAN work dominate by truncating the scan with a tiny budget, then vary
// the page size. Under a correct span the published cost stays flat (it measures the
// cheap engine span). Under a render-time clock it grows with the page, because
// ranking + derivedStaleness over the page are inside the figure.
process.env.BB_NO_AUTO_REFRESH = "1"
process.env.BB_DATA_DIR = "<corpus-root>/mcp/backbencher-brain/.bbdata-readonly"
const projectId = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const { handler } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
const run = async (limit: number): Promise<number> => {
  const r: any = await handler({ scope: "orphaned", limit, timeBudgetMs: 1 } as any, { projectId } as any)
  const t = (r?.content ?? []).map((c: any) => c.text ?? "").join("\n")
  return Number((t.match(/\[scan-cost: (\d+) ms/) ?? [])[1])
}
await run(2)
const s = [await run(2), await run(2), await run(2)]
const b = [await run(500), await run(500), await run(500)]
const med = (a: number[]) => { const x=[...a].sort((p,q)=>p-q); return x[Math.floor(x.length/2)] }
console.log("budget=1 limit=2  :", s.join(", "), "median", med(s))
console.log("budget=1 limit=500:", b.join(", "), "median", med(b))
console.log(`ratio = ${(med(b)/med(s)).toFixed(2)}x`)
