// OWNER SWEEP: the mode x meaningful-option matrix, looking for wrong answers rather
// than for missing features. Every option combination gets its answer inspected.
process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = process.argv[2]
const { handler } = await import("<corpus-root>/mcp/backbencher-brain/src/mcp/tools/bb_patterns/handler")
const run = async (args: Record<string, unknown>) => {
  const res: any = await handler(args as any, { projectId } as any)
  return { isError: res?.isError === true, text: (res?.content ?? []).map((c: any) => c.text ?? "").join("\n") }
}
const cases: Array<[string, Record<string, unknown>]> = [
  ["default (all)", {}],
  ["scope=all explicit", { scope: "all" }],
  ["all, limit:0", { scope: "all", limit: 0 }],
  ["all, includeOrphaned:false", { scope: "all", includeOrphaned: false }],
  ["all, includeFramework:false", { scope: "all", includeFramework: false }],
  ["all, includeAntiPatterns:false", { scope: "all", includeAntiPatterns: false }],
  ["all, all three false", { scope: "all", includeOrphaned: false, includeFramework: false, includeAntiPatterns: false }],
  ["all, threshold 0.9", { scope: "all", confidenceThreshold: 0.9 }],
  ["all, threshold 0", { scope: "all", confidenceThreshold: 0 }],
  ["orphaned, threshold 0.9", { scope: "orphaned", confidenceThreshold: 0.9 }],
  ["orphaned, threshold 0.71", { scope: "orphaned", confidenceThreshold: 0.71 }],
  ["orphaned, limit:0", { scope: "orphaned", limit: 0 }],
  ["history", { history: true }],
  ["history + limit 2", { history: true, limit: 2 }],
]
for (const [label, args] of cases) {
  const r = await run(args)
  const first = r.text.split("\n").slice(0, 2).join(" | ").slice(0, 130)
  console.log(`\n=== ${label}  isError=${r.isError}`)
  console.log(`   ${first}`)
  const scan = r.text.split("\n").find((l: string) => l.startsWith("[scan"))
  if (scan) console.log(`   ${scan.trim().slice(0, 150)}`)
}
