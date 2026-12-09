// A cold call is the one that matters: the MCP client pays it once and times out at
// 90 s. Measure the true cold and warm floor for limit:2 with NO budget, so the
// default ceiling can be chosen from evidence rather than guessed.
process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = process.argv[2]
const { handler } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
const t0 = performance.now()
const res: any = await handler({ scope: "orphaned", limit: 2, timeBudgetMs: 0 } as any, { projectId } as any)
const cold = performance.now() - t0
const text = (res?.content ?? []).map((c: any) => c.text ?? "").join("\n")
console.log(`COLD  wall=${(cold/1000).toFixed(2)}s`)
for (const l of text.split("\n").filter((l: string) => l.startsWith("[scan"))) console.log("  " + l.trim().slice(0, 150))
const warm: number[] = []
for (let i = 0; i < 3; i++) {
  const t = performance.now()
  await handler({ scope: "orphaned", limit: 2, timeBudgetMs: 0 } as any, { projectId } as any)
  warm.push(performance.now() - t)
}
console.log(`WARM  ${warm.map((x) => (x / 1000).toFixed(2)).join(", ")} s`)
