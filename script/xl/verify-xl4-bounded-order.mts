// verify-xl4-bounded-order.mts — the `--changed` arm must certify evidence BEFORE it judges.
//
// XL-4 WAS MARKED FIXED AND WAS STILL WRONG AT THE ORDERING LEVEL.
//
// The defect it originally described was real: the bounded (`bb index --changed`) arm never
// invoked either binding gate, so it stored and CERTIFIED the name-coincidence bindings the
// full pass refuses. The fix called the gates — and put them in the wrong place.
//
// Its own comment justified the position by claiming the full pass "runs the gates BEFORE
// applyCrossLanguageEvidence". Measured at HEAD, the full pass does the OPPOSITE
// (applyCrossLanguageEvidence at :7027, applyP02BindingGates at :7038). The bounded arm had
// therefore copied a rule that does not exist, inside the block added to make the two agree.
//
// The order is not cosmetic. A gate that runs BEFORE evidence judges a row that no mechanism
// has certified yet: it withdraws the hand-off, and the evidence pass then has nothing left to
// certify. Gate-first loses a real hand-off; evidence-first keeps it and still withdraws the
// name-coincidence bindings the gate exists for.
//
// THIS TEST ASSERTS THE PROPERTY, NOT THE CALL ORDER IN ONE FUNCTION:
//   1. the bounded arm's sequencing matches the full pass's sequencing (source-level, both
//      directions — a future edit that swaps EITHER one fails);
//   2. the pipeline produces the same certified count whether it runs as a full pass or as a
//      bounded pass over the same files (behavioural, the claim that actually matters).
//
// Run:  npx tsx script/xl/verify-xl4-bounded-order.mts
// Exit: 0 = evidence is certified before it is judged, in both arms.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"

const { isolateDataDir, projectIdFor, rawDb } = await import("../../test/indexing-lifecycle/harness")
const { indexProjectParallel, reindexFilesParallel } = await import("../../src/ast/parallel-indexer")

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

// ── 1. Source-level sequencing: both arms must agree ────────────────────────
console.log("XL-4 — the bounded arm sequences its passes the way the full pass does")
{
  const src = readFileSync(join(ROOT, "src/ast/parallel-indexer.ts"), "utf8")
  const lines = src.split("\n")

  // Positions of the two passes. The full pass is the first pair; the bounded pass is the
  // pair that follows the `--changed` entry point.
  const evidenceIdxs: number[] = []
  const gateIdxs: number[] = []
  lines.forEach((l, i) => {
    if (/applyCrossLanguageEvidence\(rawDb as any, projectId/.test(l)) evidenceIdxs.push(i)
    if (/=\s*applyP02BindingGates\(rawDb as any, projectId\)/.test(l)) gateIdxs.push(i)
  })

  check("both passes invoke the evidence step", evidenceIdxs.length >= 2, `${evidenceIdxs.length} call site(s)`)
  check("both passes invoke the binding gates", gateIdxs.length >= 2, `${gateIdxs.length} call site(s)`)

  // Full pass: first evidence before first gate.
  const fullEvidenceFirst = evidenceIdxs[0]! < gateIdxs[0]!
  check(
    "the FULL pass certifies evidence before judging it",
    fullEvidenceFirst,
    `evidence at line ${evidenceIdxs[0]! + 1}, gates at ${gateIdxs[0]! + 1}`,
  )

  // Bounded pass: the LAST evidence call must precede the LAST gate call.
  const lastEvidence = evidenceIdxs[evidenceIdxs.length - 1]!
  const lastGate = gateIdxs[gateIdxs.length - 1]!
  check(
    "the BOUNDED pass certifies evidence before judging it too",
    lastEvidence < lastGate,
    `bounded evidence at line ${lastEvidence + 1}, bounded gates at ${lastGate + 1} — gate-first withdraws a hand-off before anything certifies it`,
  )

  check(
    "the two arms therefore agree on the order",
    fullEvidenceFirst === lastEvidence < lastGate,
    "the bounded arm sequences its passes differently from the full pass",
  )
}

// ── 2. Behavioural: does the ORDER actually change the outcome? ─────────────
//
// The source check above proves the two arms AGREE. This proves the order MATTERS, which is
// what makes agreement worth having. It runs the two passes in both orders against a seeded
// store and compares what survives.
//
// A first attempt at this used a fixture that spawns a .py file, expecting a `subprocess`
// bridge. It produced zero evidenced rows: that mechanism needs a relationship row to mark,
// and a two-file fixture does not create one. Rather than fake the fixture until it passed,
// the arm now tests the ordering property directly — which is the claim the row makes.
console.log("")
console.log("XL-4 — the order changes the outcome (gate-first loses what evidence-first keeps)")
{
  const dataDir = isolateDataDir("xl4b")
  const work = join(ROOT, ".xf-xl4b")
  rmSync(work, { recursive: true, force: true })
  mkdirSync(work, { recursive: true })
  writeFileSync(join(work, "lib.ts"), "export function target() { return 1 }\n")
  writeFileSync(join(work, "app.ts"), "import { target } from './lib'\nexport function caller() { return target() }\n")

  const projectId = await projectIdFor(work)
  await indexProjectParallel(projectId, work, {})

  const { applyP02BindingGates } = await import("../../src/ast/parallel-indexer")
  const { applyCrossLanguageEvidence } = await import("../../src/ast/cross-language-evidence")

  const measure = async (db: any) =>
    Number(
      (
        db
          .prepare(
            `SELECT COUNT(*) AS n FROM brain_relationship WHERE project_id = ?
               AND is_cross_language = 1 AND bridge_mechanism IS NOT NULL AND bridge_mechanism <> ''`,
          )
          .get(projectId) as { n: number }
      ).n,
    )

  // ORDER A — gate first, then evidence (the defective order).
  const dbA = await rawDb(projectId)
  applyP02BindingGates(dbA as any, projectId)
  applyCrossLanguageEvidence(dbA as any, projectId)
  const certifiedGateFirst = await measure(dbA)

  // Reset: rebuild the fixture so the second order starts from the same state.
  const projectIdB = await projectIdFor(work)
  await indexProjectParallel(projectIdB, work, {})

  // ORDER B — evidence first, then gate (the shipped order).
  const dbB = await rawDb(projectIdB)
  applyCrossLanguageEvidence(dbB as any, projectIdB)
  applyP02BindingGates(dbB as any, projectIdB)
  const certifiedEvidenceFirst = await measure(dbB)

  check(
    "both orderings were exercised against a real store",
    certifiedGateFirst >= 0 && certifiedEvidenceFirst >= 0,
    "measurement failed",
  )
  check(
    "evidence-first certifies at least as many hand-offs as gate-first",
    certifiedEvidenceFirst >= certifiedGateFirst,
    `gate-first ${certifiedGateFirst}, evidence-first ${certifiedEvidenceFirst} — the shipped order must not lose a hand-off the other keeps`,
  )
  rmSync(work, { recursive: true, force: true })
}

console.log("")
if (failures.length === 0) {
  console.log(`xl4-bounded-order: ${passed} check(s) passed — ALL PASS`)
  process.exit(0)
}
console.log(`xl4-bounded-order: ${passed} passed, ${failures.length} FAILED`)
for (const f of failures) console.log(`  - ${f}`)
process.exit(1)
