// Latency at scale on the reference corpus, against the DECLARED budget, with the
// corpus counts printed beside every number (SYS-014: SampleApp is live).
import { execSync } from "node:child_process"
import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const proj = "<corpus-root>/SampleApp"
const pid = getProjectId(proj)
const h = (createToolHandlers() as any).bb_impact
const corpus = execSync(`sqlite3 "file:$HOME/.bb/projects/${pid}/brain.db?mode=ro" "SELECT (SELECT COUNT(*) FROM brain_symbol)||'/'||(SELECT COUNT(*) FROM brain_file)||'/'||(SELECT COUNT(*) FROM brain_relationship)"`, { encoding: "utf8" }).trim()
console.log(`corpus ${proj}: symbols/files/rels = ${corpus}`)
const cases = ["formatAmount", "initialize", "copyWith", "fromJson", "contains", "map", "WalletResult", "markRead", "joinSession"]
const rows: any[] = []
for (const sym of cases) {
  const times: number[] = []
  let last: any = null
  for (let i = 0; i < 5; i++) {
    const t0 = process.hrtime.bigint()
    const r = await h({ symbol: sym }, { projectPath: proj, projectId: pid })
    const ms = Number(process.hrtime.bigint() - t0) / 1e6
    if (r.isError) { last = { error: r.content[0].text.slice(0, 60) }; continue }
    times.push(ms)
    last = JSON.parse(r.content.map((x: any) => x.text).join("\n"))
  }
  if (!times.length) { rows.push({ sym, ...last }); continue }
  const sorted = [...times].sort((a, b) => a - b)
  const s = last.summary
  rows.push({
    sym, p50: +sorted[Math.floor(sorted.length / 2)].toFixed(1), p95: +sorted[sorted.length - 1].toFixed(1),
    min: +sorted[0].toFixed(1), max: +sorted[sorted.length - 1].toFixed(1),
    shown: s.shownCount, total: s.totalCountIfKnown, truncated: s.truncated,
    bytes: s.payloadBytes, declaredCallDeadlineMs: s.budget.callDeadlineMs,
    INSIDE_BUDGET: sorted[sorted.length - 1] <= s.budget.callDeadlineMs,
    reproducible: s.reproducible,
  })
}
console.log(JSON.stringify(rows, null, 1))
const bad = rows.filter((r) => r.INSIDE_BUDGET === false)
console.log(bad.length === 0 ? "\nLATENCY: all inside the declared call deadline" : `\nLATENCY: ${bad.length} OUTSIDE the declared deadline`)
process.exitCode = bad.length === 0 ? 0 : 1
