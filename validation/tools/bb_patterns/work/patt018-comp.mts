// PATT-019: measure the first-page composition by directory, and WHY those rows rank.
process.env.BB_NO_AUTO_REFRESH = "1"
const projectId = process.argv[2] ?? "7baab08fedaf7aa67a927f3908243a282e890c15"
const limit = Number(process.argv[3] ?? 30)
const { handler } = await import("../../../../src/mcp/tools/bb_patterns/handler")
const res: any = await handler({ limit, timeBudgetMs: 0 } as any, { projectId } as any)
const text: string = (res?.content ?? []).map((c: any) => c.text ?? "").join("\n")
const rows = text.split("\n").filter((l: string) => /^\s+(\[[a-z]+\]|[a-z_]+) /.test(l) && !l.trim().startsWith("none"))
const byDir: Record<string, number> = {}
const byRule: Record<string, number> = {}
for (const r of rows) {
  const file = (r.match(/@ (\S+):|— (\S+):/) ?? []).slice(1).find(Boolean) ?? "?"
  const d = file.split("/")[0] || "(root)"
  byDir[d] = (byDir[d] ?? 0) + 1
  const rule = (r.match(/\[[a-z]+\] ([a-z-]+) @/) ?? r.match(/^\s+([a-z_]+) /) ?? [])[1] ?? "?"
  byRule[rule] = (byRule[rule] ?? 0) + 1
}
console.log(`page=${rows.length} of limit=${limit}`)
console.log("BY DIRECTORY:", Object.entries(byDir).sort((a, b) => b[1] - a[1]).map(([d, c]) => `${d}=${c}`).join(" "))
console.log("BY RULE     :", Object.entries(byRule).sort((a, b) => b[1] - a[1]).map(([d, c]) => `${d}=${c}`).join(" "))
console.log("--- page ---")
for (const r of rows) console.log(r.trim())
