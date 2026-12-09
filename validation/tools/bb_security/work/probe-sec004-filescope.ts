// SEC-004 end-to-end at the ENGINE door: the same symbol, with and without
// `fileScope`. This isolates the capability from the pipeline wiring, which is
// outside this lane's write scope (src/ast/pool-worker.ts).
import { readFileSync } from "node:fs"
import { analyzeSymbol } from "../../../../src/intelligence/security/rebuild/engine"

const file = "validation/tools/bb_security/work/fixture-real/_dev/m95_3004_postgres_proof.js"
const text = readFileSync(file, "utf8")
const lines = text.split("\n")

// Build the exact symbol body the pipeline would hand the engine: the enclosing
// function around the sink line (775).
const sinkIdx = 774
let start = sinkIdx
while (start > 0 && !/^\s*(async\s+)?function\s/.test(lines[start]!)) start--
let end = start
while (end < lines.length && !/^\}/.test(lines[end]!)) end++
const body = lines.slice(start, end + 1).join("\n")
console.log(`symbol body lines ${start + 1}-${end + 1} (${body.split("\n").length} lines)`)

for (const [label, opts] of [
  ["WITHOUT fileScope (today's pipeline)", {}],
  ["WITH fileScope (engine capability)", { fileScope: text }],
] as const) {
  const leads = analyzeSymbol(
    { language: "javascript", source: body, file, symbolId: "s" },
    opts as any,
  )
  const sql = leads.filter((l) => l.vulnerability === "sql_injection")
  console.log(`  ${label.padEnd(36)} sql_injection leads: ${sql.length}`)
}
process.exit(0)
