// PATT-020: the honest end-to-end handler cost, in-process, warm.
process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = process.argv[2] ?? "7baab08fedaf7aa67a927f3908243a282e890c15"
const args = JSON.parse(process.argv[3] ?? '{"limit":20}')
const runs = Number(process.argv[4] ?? 3)
const { handler } = await import("../../../../src/mcp/tools/bb_patterns/handler")
const times: number[] = []
for (let i = 0; i < runs; i++) {
  const t = performance.now()
  const r: any = await handler(args as any, { projectId } as any)
  const ms = performance.now() - t
  times.push(ms)
  const text = (r?.content ?? []).map((c: any) => c.text ?? "").join("\n")
  if (i === 0) {
    for (const l of text.split("\n")) {
      if (l.startsWith("[scan:") || l.startsWith("[scan-budget") || l.startsWith("[page-order")) console.log(l.slice(0, 180))
    }
  }
}
const sorted = [...times].sort((a, b) => a - b)
console.log(`runs(ms): ${times.map((t) => t.toFixed(0)).join(", ")}`)
console.log(`min=${sorted[0].toFixed(0)}ms p50=${sorted[Math.floor(sorted.length / 2)].toFixed(0)}ms max=${sorted[sorted.length - 1].toFixed(0)}ms`)
