// Does relationshipTypes actually narrow, and does the answer declare what the
// narrowing excluded? Measured through the CLI (the same handler the MCP door calls).
import { execFileSync } from "node:child_process"

const ROOT = process.cwd()
function call(args: Record<string, unknown>) {
  const raw = execFileSync("node", ["bin/bb", "tool", "bb_impact", "--dir", "<corpus-root>/bettercap", "--args", JSON.stringify(args)],
    { cwd: ROOT, env: { ...process.env, BB_NO_AUTO_REFRESH: "1", BB_DATA_DIR: ".bbdata-readonly" }, maxBuffer: 64 * 1024 * 1024, encoding: "utf8" })
  return JSON.parse(raw)
}
const cases: Array<{ label: string; args: Record<string, unknown> }> = [
  { label: "default (calls,instantiates,extends,implements)", args: { symbol: "Info" } },
  { label: "narrowed to [uses] only", args: { symbol: "Info", relationshipTypes: ["uses"] } },
  { label: "narrowed to [calls] only", args: { symbol: "Info", relationshipTypes: ["calls"] } },
  { label: "narrowed to [references] on Redirection", args: { symbol: "Redirection", relationshipTypes: ["references"] } },
  { label: "default on Redirection", args: { symbol: "Redirection" } },
  { label: "empty list", args: { symbol: "Info", relationshipTypes: [] } },
  { label: "unknown kind", args: { symbol: "Info", relationshipTypes: ["knex"] } },
  { label: "absent symbol", args: { symbol: "ZZNoSuchSymbolZZ" } },
]
for (const c of cases) {
  let d: any
  try { d = call(c.args) } catch (e: any) {
    console.log(`\n## ${c.label}\n  THREW: ${String(e.stderr ?? e.message).slice(0, 300)}`)
    continue
  }
  if (d.isError) { console.log(`\n## ${c.label}\n  isError:true  text=${JSON.stringify(d.content?.[0]?.text ?? d).slice(0, 260)}`); continue }
  const s = d.summary
  const types: Record<string, number> = {}
  for (const r of d.data.impact) types[r.relationshipType] = (types[r.relationshipType] ?? 0) + 1
  console.log(`\n## ${c.label}`)
  console.log(`  rule.relationshipTypes = ${JSON.stringify(d.data.rule.relationshipTypes)}`)
  console.log(`  counts shown=${s.shownCount} direct=${s.directCount} total=${s.totalCountIfKnown} truncated=${s.truncated} reason=${JSON.stringify(s.truncationReason)}`)
  console.log(`  returned row types     = ${JSON.stringify(types)}`)
  console.log(`  absenceDeclaration     = ${JSON.stringify(s.absenceDeclaration)}`)
  const ruleKeys = Object.keys(s).filter((k) => /filter|exclud|scope|rule/i.test(k))
  console.log(`  summary keys naming a filter/scope = ${JSON.stringify(ruleKeys)}`)
}
