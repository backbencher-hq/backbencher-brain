process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = process.argv[2]
const { handler } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
for (const budget of [1, 5000, 12000]) {
  const t = performance.now()
  const res: any = await handler({ scope: "orphaned", limit: 2, timeBudgetMs: budget } as any, { projectId } as any)
  const wall = ((performance.now() - t) / 1000).toFixed(2)
  const text = (res?.content ?? []).map((c: any) => c.text ?? "").join("\n")
  console.log(`\n=== timeBudgetMs=${budget}  wall=${wall}s  isError=${res?.isError ?? false}`)
  for (const l of text.split("\n").filter((l: string) => l.startsWith("[scan") || l.includes("PARTIAL"))) console.log("   " + l.slice(0, 240))
}
// refusal cases
for (const bad of [{ timeBudgetMs: -5 }, { timeBudgetMs: 1.5 }, { timeBudgetMs: 999999 }]) {
  const res: any = await handler({ scope: "orphaned", limit: 2, ...bad } as any, { projectId } as any)
  const text = (res?.content ?? []).map((c: any) => c.text ?? "").join("\n")
  console.log(`\n=== refusal ${JSON.stringify(bad)} isError=${res?.isError}`)
  console.log("   " + text.slice(0, 200))
}
