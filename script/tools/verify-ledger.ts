// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the ONE canonical parser and validator for
//   docs/TOOLS-LEDGER.md. Every lane needs to know whether a ledger row is
//   well-formed; before this file existed, four lanes each hand-rolled a
//   `split("|")` and three of them reported CORRUPTION THAT DID NOT EXIST.
// WHICH TOOL IT SERVES — all 16 (the ledger is the campaign's source of truth).
// WHERE ITS EVIDENCE LIVES — printed to stdout; exit 0 = every row parses.
//
// WHY IT EXISTS — the table is markdown, and markdown table parsing has exactly
//   TWO traps, both of which produced false corruption reports this campaign:
//
//   1 · ESCAPED PIPES. A cell may legally contain `\|` (an inline code span such
//       as `src/empty.ts|typescript|0` inside a table). A naive `split("|")`
//       treats the escaped pipe as a column boundary and reports the row as
//       having too many cells. `IDX-010` carries EIGHT of these.
//
//   2 · NO SPACE AFTER THE PIPE. `split(" | ")` requires a space on BOTH sides.
//       A cell that ends a pipe with no following space — `...floor figure)| Pre-fix`
//       — merges two cells and the row "fails" with too FEW. `PATT-001` has two.
//
//   The two traps are OPPOSITE: one over-counts, the other under-counts. A
//   parser written to handle one still breaks on the other, which is why four
//   different lanes each "verified" corruption and disagreed with each other.
//
//   THE RULE, stated once: strip the outer pipe pair, then split on every pipe
//   that is NOT preceded by a backslash. A well-formed row yields exactly SIX
//   cells (id, severity, issue, evidence, fixed, verdict).
//
// Usage:
//   npx tsx script/tools/verify-ledger.ts            # validate, exit 0/1
//   npx tsx script/tools/verify-ledger.ts --cells    # print per-row cell counts
//   npx tsx script/tools/verify-ledger.ts --row ID   # print one parsed row

import { readFileSync } from "node:fs"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname, "../..")
const LEDGER = path.join(ROOT, "docs/TOOLS-LEDGER.md")

/** The declared table width. `| id | severity | issue | evidence | fixed | verdict |` */
const CELLS = 6

/** Rows are identified by a stable request id at the start of cell 0. */
const ROW_ID = /^[A-Z]{3,5}-\d{3}[A-Z]?$/

/**
 * Split one markdown table row into cells, respecting backslash escapes.
 *
 * This is the whole point of the file: both traps above are handled by the one
 * pass below, and no caller has to know they exist.
 */
export function splitRow(line: string): string[] {
  let body = line.trim()
  if (body.startsWith("|")) body = body.slice(1)
  if (body.endsWith("|") && !body.endsWith("\\|")) body = body.slice(0, -1)

  const cells: string[] = []
  let current: string[] = []
  let i = 0
  while (i < body.length) {
    // An escaped pipe is CONTENT, not a boundary — emit it literally.
    if (body[i] === "\\" && body[i + 1] === "|") {
      current.push("|")
      i += 2
      continue
    }
    if (body[i] === "|") {
      cells.push(current.join("").trim())
      current = []
      i += 1
      continue
    }
    current.push(body[i])
    i += 1
  }
  cells.push(current.join("").trim())
  return cells
}

export interface LedgerRow {
  line: number
  id: string
  cells: string[]
}

/** Every row of the ledger table, in file order. */
export function readRows(file = LEDGER): LedgerRow[] {
  const lines = readFileSync(file, "utf8").split("\n")
  const rows: LedgerRow[] = []
  for (let i = 0; i < lines.length; i++) {
    const cells = splitRow(lines[i])
    if (cells.length === 0) continue
    if (!ROW_ID.test(cells[0] ?? "")) continue
    rows.push({ line: i + 1, id: cells[0], cells })
  }
  return rows
}

const argv = process.argv.slice(2)
const rows = readRows()

if (argv.includes("--cells")) {
  for (const row of rows) console.log(`${String(row.line).padStart(5)}  ${row.id.padEnd(12)} ${row.cells.length}`)
  process.exit(0)
}

const rowFlag = argv.indexOf("--row")
if (rowFlag !== -1) {
  const want = argv[rowFlag + 1]
  const found = rows.find((row) => row.id === want)
  if (!found) {
    console.error(`no ledger row with id ${want}`)
    process.exit(1)
  }
  for (const [index, cell] of found.cells.entries()) {
    console.log(`[${index}]${index === 0 ? "" : " "}${cell}`)
    console.log("")
  }
  process.exit(0)
}

// ── VALIDATION ──────────────────────────────────────────────────────────────
let failures = 0

const wrong = rows.filter((row) => row.cells.length !== CELLS)
if (wrong.length > 0) {
  failures++
  console.error(`FAIL — ${wrong.length} row(s) do not have exactly ${CELLS} cells:`)
  for (const row of wrong) {
    console.error(`  line ${row.line}  ${row.id}  has ${row.cells.length}`)
    // Name the likely cause, because "wrong count" alone is what made three
    // lanes disagree about whether the file was corrupt.
    const raw = readFileSync(LEDGER, "utf8").split("\n")[row.line - 1] ?? ""
    const escaped = (raw.match(/\\\|/g) ?? []).length
    const tight = (raw.match(/\|(?=\S)/g) ?? []).length
    if (escaped) console.error(`      ${escaped} escaped pipe(s) — a naive split over-counts this row`)
    if (tight) console.error(`      ${tight} pipe(s) with no space after — split(" | ") under-counts this row`)
  }
}

const seen = new Map<string, number>()
const duplicates: string[] = []
for (const row of rows) {
  const prior = seen.get(row.id)
  if (prior !== undefined) duplicates.push(`${row.id} (lines ${prior} and ${row.line})`)
  else seen.set(row.id, row.line)
}
if (duplicates.length > 0) {
  failures++
  // §0.10 — ids are permanent and unique; a duplicated id means one defect is
  // tracked twice and neither row can be addressed unambiguously.
  console.error(`FAIL — ${duplicates.length} duplicated row id(s) (§0.10):`)
  for (const dup of duplicates) console.error(`  ${dup}`)
}

const emptyVerdict = rows.filter((row) => (row.cells[CELLS - 1] ?? "").length === 0)
if (emptyVerdict.length > 0) {
  failures++
  console.error(`FAIL — ${emptyVerdict.length} row(s) carry no verdict:`)
  for (const row of emptyVerdict) console.error(`  line ${row.line}  ${row.id}`)
}

if (failures === 0) {
  console.log(`LEDGER: PASS — ${rows.length} rows, every one exactly ${CELLS} cells, ids unique, every row has a verdict.`)
}
process.exit(failures === 0 ? 0 : 1)
