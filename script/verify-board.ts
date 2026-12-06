// verify-board.ts — the gate that keeps BOARD.md honest.
//
// WHY THIS EXISTS. The 30-file record this replaces failed in one specific way: nobody re-measured
// it. It claimed a campaign closed at "0 open" while 41 defects were live, and it cited a `context`
// fix that was a template, a cross-language number that was a label boundary, and a vector coverage
// figure that was 85 percentage points wrong. Every one of those was written down ONCE and then
// trusted forever.
//
// A board cannot fix that by being better prose. It needs a machine check that fails when the
// board stops agreeing with itself — so this file asserts the four things that make the board
// trustworthy:
//
//   1. Every id is PREFIXED (`XL-1`, not bare `A1`). The old record reused `A1` for three
//      unrelated defects, which cannot be resolved without reading every file.
//   2. Every id is UNIQUE. A duplicate id means two rows describe one thing, or one row was
//      copy-pasted — both make "how many are open" unanswerable.
//   3. A FIXED row carries `fix_commit`, `accept_cmd`, `accept_exit`. A fix with no reproducible
//      acceptance command is a claim, not a fix — the standing rule of this campaign.
//   4. An OPEN row carries an owner. Work with no owner is not on a board, it is in a wish list.
//
// It also counts states and prints the totals, so the headline number in the board is derived from
// the rows rather than typed by hand. A hand-typed total is the other way this drifts.
//
// Usage:  npx tsx script/verify-board.ts
// Exit:   0 = board is internally consistent; 1 = at least one rule violated.
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"

const ROOT = resolve(import.meta.dirname, "..")
const BOARD = resolve(ROOT, "docs/index-integrity/BOARD.md")

// `BLOCKED` is a first-class state, not an escape hatch: a defect that cannot be fixed
// without fixing another one first is a real, reportable condition (XL-10 cannot be narrowed
// until XL-4 lets the gate see the evidence). Keeping it distinct from OPEN stops the board
// implying work is merely unstarted when it is actually waiting on a prerequisite.
// PARTIAL is a real state, not a hedge. It exists because "a fix that only applies to NEW
// state is not a fix" is the recurring defect of this campaign: a column can be gone from a
// fresh DDL while every existing store still carries it. Calling that FIXED overstates it,
// and calling it OPEN loses the fact that something WAS done. PARTIAL requires the same
// `fix_commit`/`accept_cmd`/`accept_exit` fields as FIXED, plus a stated limitation, so it
// can never become a place to park work.
const STATES = ["OPEN", "FIXED", "BLOCKED", "WITHDRAWN", "MERGED", "DEFERRED", "PARTIAL"] as const
type State = (typeof STATES)[number]

// An id is one or more `[A-Z]` segments each followed by `-`, then a number: `XL-4`,
// `SC-27`, and ALSO `RV-A-1`. The original pattern matched only a SINGLE segment, so a
// two-segment id like `RV-A-1` was read as `A-1` in prose and reported dangling even
// though the row existed — a false positive in the very gate that exists to catch
// dangling references. The multi-segment form is matched here.
const ID_RE = /\b([A-Z]{1,4}(?:-[A-Z]{1,4})*-\d+)\b/g

interface Row {
  id: string
  state: string
  cells: string[]
  line: number
}

const failures: string[] = []
const check = (ok: boolean, label: string, detail?: string) => {
  if (ok) return
  failures.push(detail ? `${label} — ${detail}` : label)
}

let md: string
try {
  md = readFileSync(BOARD, "utf8")
} catch {
  console.error(`FAIL: cannot read ${BOARD}`)
  process.exit(1)
}

const lines = md.split("\n")

// --- collect rows: a table row whose FIRST cell is a backticked id -----------------------------
const rows: Row[] = []
for (let i = 0; i < lines.length; i++) {
  const line = lines[i]!
  if (!line.startsWith("|")) continue
  const cells = line.split("|").slice(1, -1).map((c) => c.trim())
  const m = /^`([A-Z]{1,4}(?:-[A-Z]{1,4})*-\d+)`$/.exec(cells[0] ?? "")
  if (!m) continue
  rows.push({ id: m[1]!, state: cells[2] ?? "", cells, line: i + 1 })
}

check(rows.length > 0, "the board contains at least one defect row")

// --- rule 1: every row id is prefixed ---------------------------------------------------------
const unprefixed = rows.filter((r) => !/^[A-Z]{1,4}(?:-[A-Z]{1,4})*-\d+$/.test(r.id))
check(unprefixed.length === 0, "every id is prefixed (never a bare `A1`/`C1`)",
  unprefixed.map((r) => `${r.id}@L${r.line}`).join(", "))

// --- rule 2: ids are unique -------------------------------------------------------------------
const seen = new Map<string, number[]>()
for (const r of rows) seen.set(r.id, [...(seen.get(r.id) ?? []), r.line])
const dupes = [...seen.entries()].filter(([, ls]) => ls.length > 1)
check(dupes.length === 0, "every id appears exactly once",
  dupes.map(([id, ls]) => `${id} at L${ls.join(",L")}`).join("; "))

// --- rule 3 & 4: the per-state field requirements ---------------------------------------------
const tally: Record<string, number> = {}
for (const r of rows) {
  const blob = r.cells.join(" | ")
  const stateWord = STATES.find((s) => new RegExp(`\\b${s}\\b`).test(r.state)) ?? null
  tally[stateWord ?? "UNKNOWN"] = (tally[stateWord ?? "UNKNOWN"] ?? 0) + 1

  if (!stateWord) {
    check(false, `row ${r.id} declares a state`, `state cell = ${JSON.stringify(r.state)}`)
    continue
  }
  if (stateWord === "FIXED" || stateWord === "PARTIAL") {
    // The three acceptance fields may live in the evidence cell as `name: value`.
    // PARTIAL is held to the SAME bar as FIXED — a partial fix still has to prove the
    // part it did, or the label becomes a place to hide work.
    for (const field of ["fix_commit", "accept_cmd", "accept_exit"]) {
      check(new RegExp(`\`?${field}\`?\\s*:`).test(blob), `${stateWord} row ${r.id} carries ${field}`)
    }
    // A `fix_commit` MUST BE A COMMIT. 27 of 48 rows carried the literal placeholder
    // `next` while this gate passed them, because it only checked that a backticked value
    // was present. A row that cannot name the commit that fixed it has not shown the fix
    // happened — which is the difference between a record and a claim.
    const sha = /fix_commit:\s*`([^`]+)`/.exec(blob)?.[1]
    if (sha !== undefined) {
      const PLACEHOLDERS = ["next", "pending", "tbd", "todo", "n/a", ""]
      check(
        !PLACEHOLDERS.includes(sha.trim().toLowerCase()),
        `${stateWord} row ${r.id} names a real commit, not a placeholder`,
        `fix_commit = ${JSON.stringify(sha)} — replace it with the SHA that made the fix`,
      )
      if (!PLACEHOLDERS.includes(sha.trim().toLowerCase())) {
        // Resolve it. A SHA that does not exist is the same defect one step later.
        let resolves = false
        try {
          execFileSync("git", ["cat-file", "-e", `${sha}^{commit}`], { cwd: process.cwd(), stdio: "ignore" })
          resolves = true
        } catch { /* asserted below */ }
        if (!resolves) failures.push(`${stateWord} row ${r.id} names a commit that EXISTS — fix_commit ${sha} does not resolve`)
      }
    }
    if (stateWord === "PARTIAL") {
      // ...AND it must say what it did NOT do, which is the whole point of the state.
      check(
        // The alternative `FRESH stores are clean` was DROPPED from this pattern: it
        // states what was done, not what remains, so a row could satisfy it while hiding
        // its limitation. A PARTIAL row must name the population it did NOT fix.
        // Accept any EXPLICIT statement of what remains. The first version matched only
        // legacy-store phrasings, so an honest "LIMITATION: this is a bounded slice" was
        // rejected — a gate that demands one word for the concept rather than the concept.
        /LIMITATION|LEGACY|existing store|existing-store|fresh only|NOT removed|bounded slice is not/i.test(blob),
        `PARTIAL row ${r.id} states its limitation`,
        "a PARTIAL row that does not name what remains is a FIXED row hiding",
      )
    }
  }
  if (stateWord === "OPEN") {
    check(/owner\s*:/.test(blob), `OPEN row ${r.id} names an owner`,
      "no `owner:` in the row — work with no owner is not on a board")
  }
  if (stateWord === "BLOCKED") {
    check(/owner\s*:/.test(blob), `BLOCKED row ${r.id} names an owner`)
    // A block must name WHICH id blocks it, or it is indistinguishable from an excuse.
    check(/XL-\d+|SEM-\d+|EN-\d+|SC-\d+|DT-\d+|G-\d+|L-\d+|NEW-\d+/.test(
      blob.replace(new RegExp(`\\b${r.id}\\b`), "")),
      `BLOCKED row ${r.id} names the id that blocks it`)
  }
  if (stateWord === "WITHDRAWN" || stateWord === "MERGED") {
    check(r.cells.length >= 4 && String(r.cells[r.cells.length - 1]).length > 10,
      `${stateWord} row ${r.id} states WHY`, "a withdrawal without a reason will be re-opened")
  }
}

// --- the headline count is DERIVED, never typed -----------------------------------------------
const derivedOpen = tally.OPEN ?? 0
const derivedFixed = tally.FIXED ?? 0
const m = /Open:\s*(\d+)/.exec(md)
check(!!m, "the board states an `Open:` total")
if (m) {
  check(Number(m[1]) === derivedOpen, "the stated open total equals the counted rows",
    `stated ${m[1]}, counted ${derivedOpen}`)
}
const mf = /Fixed this wave:\s*(\d+)/.exec(md)
if (mf) {
  check(Number(mf[1]) === derivedFixed, "the stated fixed total equals the counted rows",
    `stated ${mf[1]}, counted ${derivedFixed}`)
}

// --- every id mentioned anywhere in the board must be a row or a known alias -------------------
// (catches a typo'd id in prose, which is how a dangling reference survives a review)
const proseIds = new Set<string>()
for (const line of lines) {
  const stripped = line.replace(/^`[A-Z]{1,4}(?:-[A-Z]{1,4})*-\d+`/, "") // the row's own first cell
  for (const hit of stripped.matchAll(ID_RE)) proseIds.add(hit[1]!)
}
// A MERGED row's id is still legitimately cited in prose — that is how a reader follows the
// trail from a duplicate to the row that absorbed it. The alias list makes that explicit
// instead of forcing prose to stop naming a defect it is describing. Declared here rather
// than inferred, so an id cannot quietly disappear by being "probably merged".
const MERGED_ALIASES = new Map<string, string>([
  // id that no longer has its own row -> the row that absorbed it
  ["DW-4", "G-5"], // same commit, same command, same defect: unreachable test suites
])
const dangling = [...proseIds].filter((id) => !seen.has(id) && !MERGED_ALIASES.has(id))
check(dangling.length === 0, "no prose cites an id the board does not carry", dangling.join(", "))
// An alias must point at a row that EXISTS, or it hides a dangling reference one level down.
for (const [from, to] of MERGED_ALIASES) {
  check(seen.has(to), `merged alias ${from} points at a row that exists (${to})`, `no row ${to}`)
}

// --- report -----------------------------------------------------------------------------------
console.log(`BOARD: ${rows.length} row(s) — ${STATES.map((s) => `${s} ${tally[s] ?? 0}`).join(" · ")}`)
for (const f of failures) console.log(`  FAIL: ${f}`)
console.log("")
console.log(failures.length === 0 ? "BOARD: PASS" : `BOARD: ${failures.length} FAILURE(S)`)
process.exit(failures.length === 0 ? 0 : 1)
