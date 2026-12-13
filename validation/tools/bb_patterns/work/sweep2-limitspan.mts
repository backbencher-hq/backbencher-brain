// A SHARPER property than a ratio bound: the SCAN does the same work whatever `limit`
// is (limit bounds the page, not the census), so the published scan cost must NOT grow
// with limit. Post-scan handler work (ranking, derivedStaleness over the page) DOES
// grow with limit. So a span error shows up as cost scaling with limit.
process.env.BB_NO_AUTO_REFRESH = "1"
process.env.BB_DATA_DIR = "<corpus-root>/mcp/backbencher-brain/.bbdata-readonly"
const projectId = "4c7590f1cba319aac298a50453c0ec440f2dc857"
const { handler } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
const pub = async (limit: number): Promise<number> => {
  const r: any = await handler({ scope: "orphaned", limit } as any, { projectId } as any)
  const t = (r?.content ?? []).map((c: any) => c.text ?? "").join("\n")
  return Number((t.match(/\[scan-cost: (\d+) ms/) ?? [])[1])
}
await pub(2)  // warm
const small = [await pub(2), await pub(2), await pub(2)]
const big = [await pub(500), await pub(500), await pub(500)]
const med = (a: number[]) => { const x=[...a].sort((p,q)=>p-q); return x[Math.floor(x.length/2)] }
console.log("limit=2   :", small.join(", "), " median", med(small))
console.log("limit=500 :", big.join(", "), " median", med(big))
console.log(`ratio limit500/limit2 = ${(med(big)/med(small)).toFixed(2)}x`)
console.log(med(big)/med(small) < 1.35 ? "PASS: scan cost does not grow with page size" : "FAIL: cost grows with page size -> the span includes post-scan work")
