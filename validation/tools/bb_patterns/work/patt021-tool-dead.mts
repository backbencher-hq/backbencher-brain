// PATT-021 (Step 4): the same question grep was asked, answered by the tool.
process.env.BB_NO_AUTO_REFRESH = "1"
import { writeFileSync } from "node:fs"
const { handler } = await import("../../../../src/mcp/tools/bb_patterns/handler")
const t0 = performance.now()
const r: any = await handler({ scope: "orphaned", limit: 500, confidenceThreshold: 0, timeBudgetMs: 0 } as any, {
  projectId: "7baab08fedaf7aa67a927f3908243a282e890c15",
} as any)
const ms = performance.now() - t0
const t: string = (r?.content ?? []).map((c: any) => c.text ?? "").join("\n")
const rows = t.split("\n").filter((l: string) => /^\s+orphaned_/.test(l) && l.includes(" lib/"))
const names = rows.map((l: string) => (l.match(/orphaned_\w+\s+(\S+)/) ?? [])[1]).filter(Boolean)
writeFileSync("/tmp/tool_dead.txt", names.join("\n") + "\n")
console.log("tool wall ms:", ms.toFixed(0))
console.log("tool lib/ orphan rows (page):", names.length)
console.log("census line:", (t.split("\n").find((l) => l.startsWith("[scan:")) ?? "").slice(0, 200))
console.log("first 8:", names.slice(0, 8).join(", "))
