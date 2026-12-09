// DOC-010 probe: the limit -> facts table, through the REAL handler.
// Usage: BB_DATA_DIR=$HOME/.bb BB_NO_AUTO_REFRESH=1 npx tsx .../probe-doc010.ts [mode] [target]
import path from "node:path"
import { getProjectId } from "../../../../src/util/project-id"
import { handler } from "../../../../src/mcp/tools/bb_doc/handler"

const corpus = "<corpus-root>/bettercap"
const mode = process.argv[2] ?? "module"
const target = process.argv[3] ?? "modules"
const projectPath = path.resolve(corpus)
const projectId = getProjectId(projectPath)
const ctx: any = { projectId, projectPath }

console.log(`DOC-010 TABLE — bettercap mode=${mode} target=${target}`)
console.log("limit  facts  monotone?")
let prev = -1
let firstBreak = -1
const rows: Array<[number, number]> = []
for (const limit of [5, 15, 20, 50, 84, 100]) {
  const r: any = await handler({ mode, target, limit, format: "json", maxTokens: 16000 }, ctx)
  const text = (r?.content ?? []).map((c: any) => c?.text ?? "").join("")
  let facts = -1
  try { facts = JSON.parse(text).sections.reduce((n: number, s: any) => n + s.facts.length, 0) } catch { /* refused */ }
  rows.push([limit, facts])
  const ok = prev < 0 || facts >= prev
  if (!ok && firstBreak < 0) firstBreak = limit
  console.log(`${String(limit).padStart(5)} ${String(facts).padStart(6)}  ${ok ? "ok" : `BREAK (< ${prev})`}`)
  prev = facts
}
console.log(firstBreak < 0 ? "\nVERDICT: MONOTONE" : `\nVERDICT: NOT MONOTONE — first break at limit=${firstBreak}`)
process.exit(firstBreak < 0 ? 0 : 1)
