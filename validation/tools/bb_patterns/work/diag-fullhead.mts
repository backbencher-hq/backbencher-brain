process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = "7baab08fedaf7aa67a927f3908243a282e890c15"
const { handler } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
const t0=performance.now()
const res: any = await handler({ scope: "orphaned", limit: 2, timeBudgetMs: 0 } as any, { projectId } as any)
const ms=Math.round(performance.now()-t0)
const txt = typeof res === "string" ? res : (res?.content?.[0]?.text ?? "")
console.log("WALL:", ms)
for (const l of String(txt).split("\n")) if (/^\[|found\)/.test(l.trim()) || l.startsWith("orphaned")) console.log(l.slice(0,240))
