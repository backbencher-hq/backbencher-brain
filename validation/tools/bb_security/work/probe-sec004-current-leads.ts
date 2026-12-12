// Does the shipped SEC-004 source guard actually clear the leads this store
// still reports, once the pipeline hands it the WHOLE FILE?
//
// The engine gained `AnalyzeSymbolOptions.fileScope` for exactly this class: a
// module-level `const MIGRATION = path.join(REPO_ROOT, ...)` is outside every
// symbol body, so without the file text the guard cannot see that the path is a
// repo-anchored literal and the read is treated as untrusted input.
//
// This probe drives the REAL current leads — the files and symbol names below
// are the ones the store reports — and measures both arms, so the remaining
// false positives are attributable either to the guard or to the wiring.
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { analyzeSymbol } from "../../../../src/intelligence/security/rebuild/engine"

const FIXTURE = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixture-real")

interface Case {
  file: string
  symbol: string
  expectCleared: boolean
}

const CASES: Case[] = [
  { file: "_dev/m95_3005_postgres_proof.js", symbol: "run", expectCleared: true },
  { file: "_dev/m95_3007_postgres_proof.js", symbol: "main", expectCleared: true },
  { file: "_dev/m95_3011_postgres_proof.js", symbol: "proofKeyBehaviour", expectCleared: true },
  { file: "_dev/m95_3025_postgres_proof.js", symbol: "withAdmin", expectCleared: true },
]

/**
 * Extract a function body by name from JS text: from the line where the function
 * is declared to the matching close at column 0 (`^}`), which every fixture file
 * uses for its top-level functions.
 */
function functionBody(text: string, name: string): { body: string; startLine: number } | null {
  const lines = text.split("\n")
  const patterns = [
    new RegExp(`^(?:async\\s+)?function\\s+${name}\\s*\\(`),
    new RegExp(`^(?:async\\s+)?function\\s+${name}\\s*$`),
    new RegExp(`^const\\s+${name}\\s*=\\s*(?:async\\s*)?\\(`),
  ]
  for (let i = 0; i < lines.length; i++) {
    if (!patterns.some((p) => p.test(lines[i]!))) continue
    let end = i + 1
    while (end < lines.length && !/^\}/.test(lines[end]!)) end++
    return { body: lines.slice(i, end + 1).join("\n"), startLine: i + 1 }
  }
  return null
}

let pass = 0
let fail = 0

for (const c of CASES) {
  const file = path.join(FIXTURE, c.file)
  const text = readFileSync(file, "utf8")
  const fn = functionBody(text, c.symbol)
  if (!fn) {
    console.log(`SKIP  ${c.file} :: ${c.symbol} — function body not found`)
    continue
  }
  const arms: Array<[string, any]> = [
    ["WITHOUT fileScope", {}],
    ["WITH fileScope", { fileScope: text }],
  ]
  const counts: number[] = []
  for (const [label, opts] of arms) {
    const leads = analyzeSymbol(
      { language: "javascript", source: fn.body, file: c.file, symbolId: "", symbolLine: fn.startLine },
      opts,
    ) as any[]
    const sql = leads.filter((l) => l.vulnerability === "sql_injection")
    counts.push(sql.length)
    console.log(`  ${c.file.padEnd(38)} ${label.padEnd(18)} sql_injection=${sql.length}`)
  }
  const without = counts[0]!
  const withFs = counts[1]!
  const cleared = without > 0 && withFs === 0
  if (c.expectCleared) {
    if (cleared) {
      pass++
      console.log(`    PASS — fileScope clears ${without} -> 0 on the real symbol`)
    } else {
      fail++
      console.log(`    FAIL — expected clear, got ${without} -> ${withFs}`)
    }
  }
  console.log("")
}

console.log(`SEC-004 fileScope on the store's current leads: ${pass} passed, ${fail} failed`)
process.exit(fail === 0 ? 0 : 1)
