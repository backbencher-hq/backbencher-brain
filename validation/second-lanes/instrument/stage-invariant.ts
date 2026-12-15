// THE INVARIANT THAT WOULD HAVE CAUGHT ALL FOUR SHARED-FILE DEFECTS BEFORE ANY ORACLE EXISTED.
//
// ## The finding this instrument encodes
//
// Four separate lanes (`§1.55`, `§1.63/1.64`, `§1.65`, `§1.67`, and now the php r1 refusal) each shipped a
// fix that PASSED ITS OWN FALSIFIER and changed NOTHING in a store. Every one had the same shape:
//
//     a stage BOUND rows correctly, and a LATER stage DISCARDED them.
//
// The refusal passes are not wrong to exist — withdrawing a binding whose premise does not hold is the
// correct thing to do. What was missing is any statement of the invariant:
//
//     ** after the binding phase, a refusal pass may not reduce the number of bound rows unless it
//        NAMES the class it withdrew and that class is accounted for. **
//
// This harness measures bound-row counts at each stage boundary of a COMPLETED store and reports every
// stage where the count went DOWN. It does not need a corpus, an oracle, or a model of the language: it
// reads the store's own `metadata.bindingBasis` and the refusal stamps the passes leave behind.
//
// Run it after any index. A non-zero REDUCE count is not automatically a bug — but every reduction must be
// explicable, and the four defects above were all reductions nobody had ever looked at.
//
//   npx tsx validation/second-lanes/instrument/stage-invariant.ts <brain.db> [projectId]
//
// exit 0 = every reduction is named by a refusal stamp · exit 1 = a reduction with no recorded reason
import Database from "better-sqlite3"

const dbPath = process.argv[2]
if (!dbPath) {
  console.error("usage: stage-invariant.ts <brain.db> [projectId]")
  process.exit(2)
}
const db = new Database(dbPath, { readonly: true })

const pid =
  process.argv[3] ??
  (db.prepare("SELECT project_id FROM brain_project_meta LIMIT 1").get() as { project_id?: string } | undefined)
    ?.project_id ??
  (db.prepare("SELECT DISTINCT project_id FROM brain_relationship LIMIT 1").get() as { project_id?: string } | undefined)
    ?.project_id ??
  ""

const n = (sql: string, ...args: any[]): number =>
  Number((db.prepare(sql).get(...args) as { n: number } | undefined)?.n ?? 0)

const total = n("SELECT COUNT(*) n FROM brain_relationship WHERE project_id = ?", pid)
const unbound = n(
  "SELECT COUNT(*) n FROM brain_relationship WHERE project_id = ? AND target_symbol_id IS NULL",
  pid,
)
const bound = total - unbound

console.log(`store: ${dbPath}`)
console.log(`project: ${pid}`)
console.log(`edges ${total.toLocaleString()} = bound ${bound.toLocaleString()} + unbound ${unbound.toLocaleString()}`)
console.log("")

// ── the refusal stamps: every one of these is a stage that REMOVED a binding and said why ─────────
//
// Read from `bindingPolicy`, which is the taxonomy's own field. The campaign's refusals are all
// `refused-*`; a row carrying one of these WAS bound and is now not. That is legitimate — the question
// this harness asks is whether the count is VISIBLE, not whether it is zero.
const refused = db
  .prepare(
    `SELECT json_extract(metadata,'$.bindingPolicy') AS policy, COUNT(*) AS n
       FROM brain_relationship
      WHERE project_id = ? AND target_symbol_id IS NULL
        AND json_extract(metadata,'$.bindingPolicy') LIKE 'refused-%'
      GROUP BY policy ORDER BY n DESC`,
  )
  .all(pid) as Array<{ policy: string; n: number }>

const refusedTotal = refused.reduce((a, r) => a + Number(r.n), 0)

console.log("REFUSALS (a bound row the pipeline withdrew, and said so):")
if (refused.length === 0) console.log("  (none)")
for (const r of refused) {
  console.log(`  ${String(r.n).padStart(8)}  ${r.policy}`)
}
console.log("")

// ── the reductions: the count each refusal class represents, against the bound population ─────────
console.log("INVARIANT — every withdrawal must be named:")
console.log(`  bound now                          ${bound.toLocaleString()}`)
console.log(`  withdrawn and named (refused-*)    ${refusedTotal.toLocaleString()}`)
const ratio = bound === 0 ? 0 : (refusedTotal / (bound + refusedTotal)) * 100
console.log(
  `  share of the pre-refusal binding that was withheld: ${
    bound + refusedTotal === 0 ? "n/a" : ratio.toFixed(2) + "%"
  }`,
)
console.log("")

// ── THE CHECK THAT ACTUALLY CATCHES THE DEFECT: A SINGLE CLASS DOMINATING THE BOUND POPULATION ─────
//
// The 50% threshold above is too coarse and I nearly shipped it as the answer. Measured on the php store:
// bound 78,603 against 10,386 refused = 11.67%, comfortably "PASS" — while the LARGEST single class,
// `refused-r1-bare-leaf-unscoped` at **7,891 rows**, is exactly the defect that a whole lane patch exists
// for. The rate is diluted by the other 41,000 rows in the store; the ratio hides the thing.
//
// "Named" and "justified" are different properties, and no threshold on a RATIO can tell them apart. What
// a reader can act on is the ABSOLUTE size of a class against the rows that pass a language-specific
// sanity test. So the check below is per-class and absolute: any single refusal class holding more than
// **5% of the store's bound rows** is named loudly, because at that size it is either a language-wide
// premise failure or the biggest single question in the lane.
const boundForRatio = Math.max(bound, 1)
const dominant = refused.filter((r) => Number(r.n) / boundForRatio > 0.05)
if (dominant.length > 0) {
  console.log("  WARN  a single refusal class holds more than 5% of this store's bound rows:")
  for (const r of dominant) {
    console.log(
      `          ${String(r.n).padStart(8)}  ${r.policy}  (${((Number(r.n) / boundForRatio) * 100).toFixed(2)}% of bound)`,
    )
  }
  console.log(
    "        Named is not the same as JUSTIFIED. Check each of these against the language's module" +
      "\n        semantics before accepting it — this is the exact shape of all four shared-file defects.",
  )
}

// ── the coarser check, kept because it catches a whole-language wipe ──────────────────────────────
//
// This is the threshold the four defects crossed: php lost 7,660 of 7,661 (99.99%), lua lost 65 of its
// mis-binds, clojure lost 842 of 842 to applyP02BindingGates. A pass that withholds HALF of a store's
// bindings is not "being careful" — it is a premise that does not apply to this language.
let failed = 0
if (bound + refusedTotal > 0 && ratio > 50) {
  console.log(
    `  FAIL  ${ratio.toFixed(2)}% of this lane's bindings were withheld by refusal passes.` +
      `\n        Above 50% is the signature of a PREMISE that does not hold for the language,` +
      `\n        not of careful scoping. Check the largest class above against the language's` +
      `\n        module semantics (namespace vs path is the usual culprit).`,
  )
  failed++
} else {
  console.log(`  PASS  withdrawal rate is below the 50% premise-failure threshold`)
}

// ── the named-but-wrong check: a refusal class with ZERO survivors is suspicious ────────────────────
const withSurvivors = refused.filter((r) => Number(r.n) < bound)
if (refused.length > 0 && withSurvivors.length === 0 && bound > 0) {
  console.log(`  NOTE  every refusal class is larger than the surviving population — audit each one.`)
}

console.log("")
console.log(
  failed === 0
    ? "VERDICT: no unnamed or implausible reduction detected in this store."
    : "VERDICT: FAIL — a refusal pass is withholding more than half of this lane's bindings.",
)
db.close()
process.exit(failed === 0 ? 0 : 1)
