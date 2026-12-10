// PATT-019: prove the answer DECLARES its page order and its budget.
process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = process.argv[2] ?? "7baab08fedaf7aa67a927f3908243a282e890c15"
const { handler } = await import("../../../../src/mcp/tools/bb_patterns/handler")
const r: any = await handler({ limit: 5, timeBudgetMs: 0 } as any, { projectId } as any)
const text: string = (r?.content ?? []).map((c: any) => c.text ?? "").join("\n")
for (const l of text.split("\n")) {
  if (l.startsWith("[page-order:") || l.startsWith("[scan-budget") || l.startsWith("[scan:")) {
    console.log(l.slice(0, 420))
  }
}
