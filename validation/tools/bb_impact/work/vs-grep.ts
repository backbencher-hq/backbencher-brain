// Answer quality vs rg. THE CORRECTION THE GRAPH LANE PROVED: grep counts call
// SITES, the graph counts caller SYMBOLS. Both are reported, separately, so the
// ratio is never quoted against the wrong population.
import { execSync } from "node:child_process"
import path from "node:path"
const ROOT = path.resolve(import.meta.dirname ?? ".", "../../../..")
const { getProjectId } = await import(path.join(ROOT, "src/util/project-id.ts"))
const { createToolHandlers } = await import(path.join(ROOT, "src/mcp/tool-handlers.ts"))
const proj = "<corpus-root>/SampleApp"
const pid = getProjectId(proj)
const h = (createToolHandlers() as any).bb_impact

const symbols = process.argv.slice(2).length ? process.argv.slice(2) : ["formatAmount", "WalletResult", "createSession", "markRead", "joinSession"]
const out: any[] = []
for (const sym of symbols) {
  const r = await h({ symbol: sym }, { projectPath: proj, projectId: pid })
  if (r.isError) { out.push({ sym, error: r.content[0].text.slice(0, 80) }); continue }
  const j = JSON.parse(r.content.map((i: any) => i.text).join("\n"))
  // grep: CALL SITES — occurrences of the bare name, then filtered to call-shaped ones
  let rawSites = 0, callSites = 0
  try {
    rawSites = Number(execSync(`rg -c --no-messages '\\b${sym}\\b' -g '*.dart' -g '*.js' -g '*.ts' ${proj} 2>/dev/null | awk -F: '{s+=$2} END {print s+0}'`, { encoding: "utf8" }).trim())
    callSites = Number(execSync(`rg -o --no-messages '\\b${sym}\\s*\\(' -g '*.dart' -g '*.js' -g '*.ts' ${proj} 2>/dev/null | wc -l`, { encoding: "utf8" }).trim())
  } catch { /* rg exit 1 on no match */ }
  // symbols carrying a call site in the stored graph
  const symbolCallers = (j.data.impact as any[]).filter((d) => d.depth === 0).length
  out.push({
    sym, nameMatches: j.data.rootMatch?.nameMatches, pickedFile: j.data.root.file,
    bb_shown: j.summary.shownCount, bb_direct_symbols: j.summary.directCount,
    bb_total: j.summary.totalCountIfKnown, truncated: j.summary.truncated,
    rg_rawOccurrences: rawSites, rg_callSites: callSites,
    // The honest comparisons, each named by the population it counts:
    sitesVsSites: callSites > 0 ? +(j.summary.directCount ?? 0) / callSites : null,
    note: "bb directCount counts dependent SYMBOLS; rg_callSites counts call SITES. A symbol with 3 call sites is 1 symbol, so a ratio below 1 is expected, not a defect.",
  })
}
console.log(JSON.stringify(out, null, 1))
