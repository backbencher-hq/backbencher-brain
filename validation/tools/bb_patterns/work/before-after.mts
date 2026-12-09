// The decisive PATT-001 measurement: the REAL handler path, cold and warm, limit:2,
// with the default budget vs a complete (unbudgeted) scan. Prints wall + process CPU.
process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = process.argv[2]
const cases: Array<[string, string]> = [
  ["limit:2 (default budget)", '{"scope":"orphaned","limit":2}'],
  ["limit:2 (no clock bound)", '{"scope":"orphaned","limit":2,"timeBudgetMs":0}'],
  ["limit:20 (default budget)", '{"scope":"orphaned","limit":20}'],
]
const { handler } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
for (const [label, json] of cases) {
  const cpu0 = process.cpuUsage()
  const t = performance.now()
  const res: any = await handler(JSON.parse(json), { projectId } as any)
  const wall = performance.now() - t
  const cpu = process.cpuUsage(cpu0)
  const text = (res?.content ?? []).map((c: any) => c.text ?? "").join("\n")
  const scan = text.split("\n").find((l: string) => l.startsWith("[scan:")) ?? ""
  const budget = text.split("\n").find((l: string) => l.startsWith("[scan-budget:")) ?? ""
  console.log(`\n=== ${label}`)
  console.log(`wall=${(wall/1000).toFixed(2)}s cpu=${((cpu.user+cpu.system)/1e6).toFixed(2)}s`)
  console.log(scan.trim())
  console.log(budget.trim())
}
