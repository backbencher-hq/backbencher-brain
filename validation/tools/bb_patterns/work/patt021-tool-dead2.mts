process.env.BB_NO_AUTO_REFRESH = "1"
import { writeFileSync } from "node:fs"
const OUT = "<corpus-root>/mcp/backbencher-brain/validation/tools/bb_patterns/work/patt021"
const { handler } = await import("../../../../src/mcp/tools/bb_patterns/handler")
const t0 = performance.now()
const r: any = await handler({ scope: "orphaned", limit: 500, confidenceThreshold: 0, timeBudgetMs: 0 } as any, {
  projectId: "7baab08fedaf7aa67a927f3908243a282e890c15",
} as any)
const ms = performance.now() - t0
const t: string = (r?.content ?? []).map((c: any) => c.text ?? "").join("\n")
const rows = t.split("\n").filter((l: string) => /^\s+orphaned_/.test(l) && l.includes(" lib/"))
const names = rows.map((l: string) => (l.match(/orphaned_\w+\s+(\S+)/) ?? [])[1]).filter(Boolean) as string[]
writeFileSync(`${OUT}/tool-dead.txt`, names.join("\n") + "\n")
writeFileSync(`${OUT}/tool-meta.json`, JSON.stringify({ ms: Math.round(ms), page: names.length,
  census: (t.split("\n").find((l) => l.startsWith("[scan:")) ?? "") }, null, 2))
console.log("tool wall ms:", ms.toFixed(0), "lib/ rows:", names.length)
