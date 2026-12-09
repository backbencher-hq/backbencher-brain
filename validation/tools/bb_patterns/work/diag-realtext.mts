process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = process.argv[2] ?? "7baab08fedaf7aa67a927f3908243a282e890c15"
const TB = Number(process.argv[3] ?? 20000)
const limit = Number(process.argv[4] ?? 2)
const { handler } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
const t0 = performance.now()
const res: any = await handler({ scope: "orphaned", limit, timeBudgetMs: TB } as any, { projectId } as any)
const ms = Math.round(performance.now()-t0)
const raw = typeof res === "string" ? res : res?.content?.[0]?.text ?? JSON.stringify(res)
const lines = String(raw).split("\n")
const pick = (re: RegExp) => lines.find((l) => re.test(l)) ?? "(absent)"
console.log(JSON.stringify({ TB, limit, wallMs: ms, scan: pick(/^\[scan:/), budget: pick(/^\[scan-budget:/).slice(0,180), prov: pick(/^\[provenance:/), first: lines[0] }))
