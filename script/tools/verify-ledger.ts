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

// ── THE VERDICT COLUMN IS ONE OF TWO, AND BOTH ARE LEGAL ────────────────────
//
// The table has no single convention for where a verdict lives. Measured across
// all 221 rows:
//
//   Fixed=prose    Verified=verdict   140 rows   ← the header's intent
//   Fixed=verdict  Verified=evidence   44 rows   ← the verdict precedes its proof
//   Fixed=verdict  Verified=verdict     5 rows
//   Fixed=prose    Verified=evidence   19 rows   ← in flight
//
// An earlier version of this file assumed every verdict sat in the LAST column
// and reported 17 rows as "no verdict". That was WRONG: all 17 carried their
// verdict in `Fixed`, which is a real convention here and not a defect. Repairing
// them by moving the token would have DESTROYED the fix text of 16 rows.
//
// So the rule is: a row must carry a verdict TOKEN in the Fixed or the Verified-by
// cell. Which one is a presentation choice, not a correctness property. What IS a
// defect is a row with a verdict in NEITHER — that is a row nobody can act on.
// A TERMINAL verdict is what makes a row closeable. `FIXED` is transient — it says
// the change landed, not that it was proven. The campaign's own lifecycle is
// OPEN -> IN PROGRESS -> FIXED -> VERIFIED, so a row that stops at FIXED is a row
// whose proof is missing, and a row with no status word at all is one nobody can
// act on. Both are reported; they are different severities.
const TERMINAL = /\b(VERIFIED|WONTFIX|WITHDRAWN|BLOCKED)\b/i
const ANY_STATUS = /\b(VERIFIED|WONTFIX|WITHDRAWN|OPEN|BLOCKED|FIXED|RESOLVED|CLOSED|n\/a)\b/i

const sameRow = (row: LedgerRow) => `${row.cells[CELLS - 2] ?? ""} ${row.cells[CELLS - 1] ?? ""}`

const withoutVerdict = rows.filter((row) => !ANY_STATUS.test(sameRow(row)))
const fixedNotVerified = rows.filter((row) => ANY_STATUS.test(sameRow(row)) && !TERMINAL.test(sameRow(row)))
if (withoutVerdict.length > 0) {
  failures++
  console.error(`FAIL — ${withoutVerdict.length} row(s) carry NO status word in either the Fixed or Verified-by cell, so no reader can tell where they stand:`)
  for (const row of withoutVerdict) {
    console.error(`  line ${row.line}  ${row.id}  fixed="${(row.cells[CELLS - 2] ?? "").slice(0, 40)}" verified="${(row.cells[CELLS - 1] ?? "").slice(0, 40)}"`)
  }
}

// WARNED, not failed: a row stopped at FIXED. The change is recorded and the proof
// is not, which is legitimate mid-flight but must never be mistaken for closed.
if (fixedNotVerified.length > 0) {
  console.log(`\nWARN — ${fixedNotVerified.length} row(s) record a fix but no TERMINAL verdict (stopped at FIXED/RESOLVED/CLOSED):`)
  for (const row of fixedNotVerified) console.log(`  line ${row.line}  ${row.id}`)
}

if (failures === 0) {
  console.log(`LEDGER: PASS — ${rows.length} rows, every one exactly ${CELLS} cells, ids unique, every row carries a status.`)
}
process.exit(failures === 0 ? 0 : 1)
