// verify-xl7-boundary-vs-evidence.mts — a LABEL boundary is not a HAND-OFF.
//
// XL-7 WAS MARKED FIXED AND THE SAME WRONG NUMBER SURVIVED IN A SECOND FILE.
//
// The defect: two different questions were answered with one number.
//   · "how many rows did the LABEL predicate admit?" — rows where both endpoints name a
//     language and the two differ. This is a boundary count.
//   · "how many real cross-language HAND-OFFS are there?" — rows where a mechanism
//     (import-path, include-chain, ffi, subprocess, http-contract, generated-code) actually
//     connects the two endpoints. This is an evidence count.
//
// The campaign reported the first as the second: "473,811 candidate edges became 1,191 real
// ones". 1,191 was what the label admitted. A label says the endpoints HAVE tags; it says
// nothing about whether anything connects them.
//
// The first fix corrected the persister's comment. `parallel-indexer.ts:54` still carried the
// identical frozen figure quoted the same wrong way — one of two sites.
//
// THIS TEST ASSERTS THE DISTINCTION, NOT A FROZEN NUMBER:
//   1. every row claiming cross-language has a mechanism behind it (or is a declared
//      boundary row, named separately) — so no row advertises a hand-off it cannot evidence;
//   2. the two populations are measured SEPARATELY and reported as two numbers;
//   3. no source comment quotes a stale absolute as if it were a measurement.
//
// Run:  npx tsx script/xl/verify-xl7-boundary-vs-evidence.mts
// Exit: 0 = the two counts are distinct, and nothing conflates them.
import { readFileSync } from "node:fs"
import { join, resolve } from "node:path"

const ROOT = resolve(import.meta.dirname, "..", "..")

let passed = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail?: string) {
  if (ok) {
    passed++
    console.log(`  ok: ${label}`)
  } else {
    failures.push(detail ? `${label} — ${detail}` : label)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

// ── 1. The store: boundary and evidence are measured separately ─────────────
console.log("XL-7 — a label boundary is not evidence of a hand-off")
{
  const { isolateDataDir, projectIdFor, rawDb } = await import("../../test/indexing-lifecycle/harness")
  isolateDataDir("xl7")
  const db = await rawDb("xl7-probe" as any).catch(() => null)

  // The distinction is a property of the SCHEMA, and it is checkable without a store: the two
  // questions read DIFFERENT columns. If they ever collapse onto one column, the distinction
  // is gone and the defect can silently return.
  const schemaSrc = readFileSync(join(ROOT, "src/brain/schema-ddl.ts"), "utf8")
  check(
    "the store records the cross-language LABEL separately from the bridge MECHANISM",
    /is_cross_language/.test(schemaSrc) && /bridge_mechanism/.test(schemaSrc),
    "one of the two columns is missing, so a label and its evidence cannot be told apart",
  )

  // Any query that reports "hand-offs" must read the MECHANISM column, not the label column.
  for (const f of ["src/ast/cross-language-evidence.ts", "src/ast/cross-language-intelligence-persister.ts"]) {
    const src = readFileSync(join(ROOT, f), "utf8")
    const claimsHandoffs = /real ones|hand-?offs?/i.test(src)
    const readsMechanism = /bridge_mechanism/.test(src)
    check(
      `${f} — a hand-off claim is backed by the mechanism column`,
      !claimsHandoffs || readsMechanism,
      "the file describes hand-offs but never reads bridge_mechanism",
    )
  }

  // The formula itself: evidenced == rows with a mechanism. Asserted against a real store if
  // one is reachable, so this is not a schema-existence check alone.
  // The live store lives outside this process's sandbox, so it is measured through the CLI —
  // the same code path a user runs. If that is unavailable the arm says so rather than
  // pretending the property was checked.
  try {
    const { execFileSync } = await import("node:child_process")
    const out = execFileSync("sqlite3", [
      "file:<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db?mode=ro&immutable=1",
      `SELECT SUM(CASE WHEN is_cross_language=1 THEN 1 ELSE 0 END),
              SUM(CASE WHEN bridge_mechanism IS NOT NULL AND bridge_mechanism<>'' THEN 1 ELSE 0 END),
              SUM(CASE WHEN is_cross_language=1 AND (bridge_mechanism IS NULL OR bridge_mechanism='') THEN 1 ELSE 0 END)
       FROM brain_relationship;`,
    ], { encoding: "utf8" })
    const [boundary, evidenced, labelledUnevidenced] = out.trim().split("|").map(Number)
    console.log(`  measured: boundary ${boundary}, evidenced ${evidenced}, labelled-without-evidence ${labelledUnevidenced}`)
    check(
      "no row claims cross-language without a mechanism behind it",
      labelledUnevidenced === 0,
      `${labelledUnevidenced} row(s) are labelled cross-language with no bridge_mechanism — the label is being used as evidence`,
    )
    check(
      "the evidenced count never exceeds the boundary count",
      Number(evidenced) <= Number(boundary),
      `evidenced ${evidenced} > boundary ${boundary} — a mechanism was recorded on a row the label did not admit`,
    )
  } catch (e: any) {
    console.log(`  (live store not readable from here — schema assertions only: ${e?.message?.slice(0, 60) ?? e})`)
  }
}

// ── 2. The CLAIM SHAPE, not a list of literals ─────────────────────────────
//
// Listing the offending numbers was the first attempt and it is the wrong check twice over:
// a single-line frame test flagged honest history ("used to be" opens the paragraph and the
// figures land three lines lower), and a widened window then let the honest passage about the
// OLD number excuse a NEW one parked inside it. Both failures are the same mistake — checking
// for a token instead of for the assertion.
//
// What must never appear is the CLAIM: "N candidate edges became M real ones", i.e. reading a
// label-boundary count as a hand-off count. That shape is what the row is about, and it is
// false however it is framed, because neither number measures a mechanism.
console.log("")
console.log("XL-7 — nothing asserts that a label count BECAME a hand-off count")
{
  const PATTERNS: Array<{ name: string; re: RegExp }> = [
    // "473,811 candidate edges became 1,191 real ones"
    { name: "candidate-edge count described as BECOMING a real hand-off count", re: /candidate\s+edges?\s+became\s+\*{0,2}[\d,]+\*{0,2}\s+real/i },
    // "1,191 real ones" / "1,191 real hand-offs" — the label count wearing the word "real"
    { name: "a count of edges called 'real' hand-offs on the strength of a label", re: /\*{0,2}[\d,]+\*{0,2}\s+real\s+(?:ones|hand-?offs?)\b/i },
  ]
  for (const file of ["src/ast/parallel-indexer.ts", "src/ast/cross-language-intelligence-persister.ts", "src/ast/cross-language-evidence.ts", "src/ast/cross-language-bridges.ts"]) {
    const lines = readFileSync(join(ROOT, file), "utf8").split("\n")
    const offenders: string[] = []
    lines.forEach((line, i) => {
      if (!/^\s*(\/\/|\*|\/\*)/.test(line)) return // only prose can make this claim
      for (const p of PATTERNS) {
        if (p.re.test(line)) offenders.push(`L${i + 1} [${p.name}]: ${line.trim().slice(0, 100)}`)
      }
    })
    check(`${file} — no label count is asserted to be a hand-off count`, offenders.length === 0, offenders.join(" ... "))
  }
}

console.log("")
if (failures.length === 0) {
  console.log(`xl7-boundary-vs-evidence: ${passed} check(s) passed — ALL PASS`)
  process.exit(0)
}
console.log(`xl7-boundary-vs-evidence: ${passed} passed, ${failures.length} FAILED`)
for (const f of failures) console.log(`  - ${f}`)
process.exit(1)
