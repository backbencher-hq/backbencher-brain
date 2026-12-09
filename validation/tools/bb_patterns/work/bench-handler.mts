// Measure the REAL handler path from src (what a gate can assert), warm, N runs.
process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = process.argv[2]
const argsJson = process.argv[3] ?? '{"scope":"orphaned","limit":2}'
const runs = Number(process.argv[4] ?? 3)
const { handler } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
const args = JSON.parse(argsJson)
const times: number[] = []
for (let i = 0; i < runs; i++) {
  const t = performance.now()
  const res: any = await handler(args as any, { projectId } as any)
  const ms = performance.now() - t
  times.push(ms)
  const text = (res?.content ?? []).map((c: any) => c.text ?? "").join("\n")
  if (i === 0) {
    console.log("--- answer tail ---")
    for (const line of text.split("\n").filter((l: string) => l.startsWith("[scan") || l.startsWith("[orphan-ranking"))) console.log(line)
  }
}
times.sort((a, b) => a - b)
console.log(`runs(ms): ${times.map((t) => t.toFixed(0)).join(", ")}`)
console.log(`p50=${times[Math.floor(times.length / 2)].toFixed(0)}ms max=${times[times.length - 1].toFixed(0)}ms`)
