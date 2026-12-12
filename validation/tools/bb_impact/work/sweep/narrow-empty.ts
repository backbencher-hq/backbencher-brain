// When a caller narrows to a kind that matches nothing, what does the answer say?
// "no `extends` rows" and "the index could not bind these edges" are DIFFERENT
// facts, and an empty set that reports the wrong one sends the reader to reindex
// a store that is fine.
import { join } from "node:path"
const ROOT = process.cwd()
process.env.BB_NO_AUTO_REFRESH = "1"
process.env.BB_DATA_DIR = ROOT + "/.bbdata-readonly"
const { createToolHandlers } = await import(join(ROOT, "src/mcp/tool-handlers"))
const { getProjectId } = await import(join(ROOT, "src/cli/index"))
const h: any = createToolHandlers()
const ctx = { projectId: getProjectId("<corpus-root>/bettercap"), projectPath: "<corpus-root>/bettercap" }
const cases: Array<[string, string[]]> = [
  ["NewBoolParameter", ["extends"]],
  ["NewBoolParameter", ["implements"]],
  ["NewArpSpoofer", ["decorates"]],
  ["NewBoolParameter", ["calls"]],
]
for (const [symbol, kinds] of cases) {
  const r = await h["bb_impact"]({ symbol, relationshipTypes: kinds }, ctx)
  if (r?.isError) { console.log(`${symbol} ${JSON.stringify(kinds)} REFUSED: ${String(r.content[0].text).slice(0, 120)}`); continue }
  const p = JSON.parse(String(r.content[0].text))
  console.log(`${symbol} ${JSON.stringify(kinds)} -> shown=${p.summary.shownCount} total=${p.summary.totalCountIfKnown} truncated=${p.summary.truncated}`)
  console.log(`   absence = ${JSON.stringify(p.summary.absenceDeclaration)}`)
  console.log(`   echoed kinds = ${JSON.stringify(p.data.rule.relationshipTypes)}`)
}
