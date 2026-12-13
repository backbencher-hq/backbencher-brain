#!/usr/bin/env tsx
// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — THE TEST-LINKAGE CONTRACT PROVER (ANLZ-018). It does not
//   read the engine and conclude; it takes every link the tool PUBLISHES and
//   checks it against the test file's actual bytes.
// WHICH TOOL IT SERVES — bb_analyze: `test_mapping`, `test_gaps`, `test_impact`.
// WHY IT EXISTS — the descriptor's central promise is that "a stored call is not
//   test evidence until the test can reach the target", and that rows failing
//   that prove are COUNTED in `unvalidatedLinks`/`unvalidatedByReason` and
//   declared in `provenance.unknowns` rather than published. That promise is the
//   product. A reader cannot check it by hand at scale, so a name-resolved link
//   that never proves an import would simply be trusted. This gate checks the
//   promise in both directions:
//     (A) every link the tool PUBLISHED is real — the target is genuinely
//         mentioned inside the cited TEST FUNCTION's own span, or the test file
//         imports the target file (for the import-mediated cases);
//     (B) the links it says it REJECTED are declared to the caller, with the
//         reason counted, and the arithmetic closes.
//
// WHAT "REAL" MEANS HERE, stated so this cannot overclaim: a link is confirmed
//   when the target's NAME appears in the source text of the cited test
//   function, or when the test file imports the target's file. It is NOT a
//   semantic call-graph proof — it is the independent, text-level corroboration
//   that a claim of reachability cannot survive without. A link that fails this
//   is either a misattributed span or an import-mediated edge; the gate reports
//   which, and fails only on links that are neither.
//
// Usage: npx tsx validation/tools/bb_analyze/work/verify-test-linkage.ts [corpus]
// ─────────────────────────────────────────────────────────────────────────────
import { readFileSync, existsSync } from "node:fs"
import path from "node:path"
import { callAnalyze } from "./harness"

const DIR = process.argv[2] ?? "<corpus-root>/bettercap"
let pass = 0
let fail = 0
const findings: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  if (ok) { pass++; console.log(`  ok: ${label}`) }
  else { fail++; findings.push(`${label}${detail ? ` — ${detail}` : ""}`); console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`) }
}

/** The body of a function starting at `line`, by brace balance from its signature. */
function functionBody(file: string, line: number): string | null {
  const full = path.join(DIR, file)
  if (!existsSync(full)) return null
  const lines = readFileSync(full, "utf8").split("\n")
  if (line < 1 || line > lines.length) return null
  // walk forward from the declaration until braces balance
  let depth = 0
  let started = false
  const out: string[] = []
  for (let i = line - 1; i < lines.length; i++) {
    out.push(lines[i])
    for (const ch of lines[i]) {
      if (ch === "{") { depth++; started = true }
      else if (ch === "}") depth--
    }
    if (started && depth <= 0) break
    if (out.length > 400) break // a runaway span is its own symptom
  }
  return out.join("\n")
}

function importsFile(testFile: string, targetFile: string): boolean {
  const full = path.join(DIR, testFile)
  if (!existsSync(full)) return false
  const text = readFileSync(full, "utf8")
  // Import-mediated reachability: does the test file name the target's package
  // path or its base name in an import/use line? Crude on purpose — this is the
  // WEAKER of the two proofs and is only used to explain a link the span check
  // did not confirm.
  const base = path.basename(targetFile, path.extname(targetFile))
  const dir = path.dirname(targetFile)
  for (const line of text.split("\n")) {
    const t = line.trim()
    const isImport = t.startsWith("import ") || t.startsWith("from ") || t.startsWith("use ") || t.startsWith('"') || t.includes("require(")
    if (!isImport) continue
    if (t.includes(dir) || t.includes(`/${base}"`) || t.includes(`/${base}'`) || t.includes(base + ".go") || t.includes(base + ".ts")) return true
  }
  return false
}

console.log(`corpus: ${DIR}`)
console.log("=== A. every PUBLISHED test link is corroborated by the cited test's own source ===")
const mapping = await callAnalyze(DIR, { mode: "test_mapping", limit: 200 })
check("test_mapping answers without isError", !mapping.isError && !!mapping.json, mapping.text.slice(0, 140))

const entries = (mapping.json?.entries ?? []) as any[]
let linksChecked = 0
let spansConfirmed = 0
let importOnly = 0
let staleSkipped = 0
const uncorroborated: string[] = []
for (const entry of entries) {
  // A row flagged `stale` cites the index as it stood BEFORE the file changed,
  // so its line numbers are expected to disagree with today's bytes. Skipping it
  // is not leniency — the tool DECLARED the staleness on the row, which is the
  // contract being checked. Comparing a declared-stale row's span against the
  // current file would be this gate inventing a defect (§0.3: a prover whose
  // finding is its own error). These are COUNTED and reported, never silent.
  const fin = (entry.links ?? []).length
  if (entry.stale === true) { linksChecked += fin; staleSkipped += fin; continue }
  for (const link of entry.links ?? []) {
    linksChecked++
    const name: string = entry.name
    const testFile: string = link.testFile
    const testLine = Number(String(link.testSymbolId).split(":").pop())
    const body = functionBody(testFile, testLine)
    const inSpan = body !== null && body.includes(name)
    if (inSpan) { spansConfirmed++; continue }
    if (importsFile(testFile, entry.file)) { importOnly++; continue }
    uncorroborated.push(`${name} <- ${link.testSymbolName} (${testFile}:${testLine})`)
  }
}
console.log(`  checked ${linksChecked} published link(s): ${spansConfirmed} confirmed inside the cited test function's span, ${importOnly} corroborated by an import only, ${staleSkipped} on DECLARED-STALE rows (index predates the file), ${uncorroborated.length} uncorroborated`)
check("every non-stale published link is corroborated by its test's source", uncorroborated.length === 0,
  uncorroborated.slice(0, 6).join("; ") + (uncorroborated.length > 6 ? ` … +${uncorroborated.length - 6}` : ""))
// THE OTHER HALF OF ANTI-VACUITY, and the "drop" mutant proved it was missing:
// a validator forced to reject EVERYTHING also satisfies "no uncorroborated link
// was published" — vacuously, because it published nothing. That is the mode's
// worst failure in the opposite direction: it would tell a developer their change
// touches no tests. So the gate must also floor the PUBLISHED side.
// Measured floors, not a fixture pin. Under the shipped validator this corpus
// yields ~715 published links; under the "drop" mutant (reachability forced false)
// it collapses to 84 — an 88% loss. The floor is set well below the healthy figure
// and well ABOVE the collapsed one, so it distinguishes "the validator rejects
// some unprovable rows" from "the validator rejects everything", and it does not
// have to be retuned when the corpus grows.
const MIN_PUBLISHED = 200
check("the tool PUBLISHES test links in volume (a validator that rejects everything proves nothing)",
  spansConfirmed >= MIN_PUBLISHED,
  `only ${spansConfirmed} confirmed link(s) — the collapsed value under the ANLZ-018 \"drop\" mutant was ~34; a healthy corpus yields hundreds`)
check("stale rows are FEWER than the corroborated whole (a sweep that skips everything proves nothing)",
  staleSkipped < linksChecked && spansConfirmed > 0, `${staleSkipped} stale of ${linksChecked}`)

console.log("\n=== B. the arithmetic of the validation closes, and rejects are DECLARED ===")
const summary = (mapping.json?.summary ?? {}) as any
const rejected = Number(summary.unvalidatedLinks ?? 0)
const byReason = (summary.unvalidatedByReason ?? {}) as Record<string, number>
const reasonSum = Object.values(byReason).reduce((a, b) => a + Number(b), 0)
const unknowns: string[] = ((mapping.json?.provenance ?? {}).unknowns ?? []) as string[]
console.log(`  unvalidatedLinks=${rejected}, unvalidatedByReason sum=${reasonSum}, reasons=${JSON.stringify(byReason)}`)
check("unvalidatedLinks is a number (absent would be a silent zero)", typeof summary.unvalidatedLinks === "number", JSON.stringify(summary.unvalidatedLinks))
check("the reason breakdown sums to the total it claims", reasonSum === rejected, `${reasonSum} vs ${rejected}`)
// THE ANTI-VACUITY ASSERTION, and it was added because THIS GATE PASSED A
// PLANTED MUTANT WITHOUT IT. With `validateTestLink` forced to accept every row,
// `unvalidatedLinks` fell 149 -> 0 while every published link still looked
// corroborated — because a stored test->symbol row usually DOES mention the name
// (that is why the row exists); the import reachability check is what catches the
// rows where the name appears but the test cannot reach the target. A gate that
// only inspects the PUBLISHED set therefore cannot see "accept everything".
//
// The detectable signal is the REJECTION POPULATION falling to zero. On this
// corpus the validator must reject SOME rows: bettercap has stored test-file
// relationships across package boundaries that cannot prove reachability, and the
// engine's own history records 10,436 same-file rejections on SampleApp. So "zero
// rejected" is not a clean tool — it is a validator that stopped validating.
//
// The floor is deliberately a MINIMUM, not an exact count: the corpus moves, and a
// gate pinned to 149 would be a fixture assertion rather than a contract one. What
// must hold is that the validator both ACCEPTS (proven above) and REJECTS.
check("the validator REJECTS rows at all (a validator that accepts everything is not validating)",
  rejected > 0, `unvalidatedLinks=${rejected} — if this is 0 either the corpus lost its unprovable rows or the validator was weakened (ANLZ-018 mutant \"accept\")`)
if (rejected > 0) {
  check("rejected links are DECLARED in provenance.unknowns, not silently dropped",
    unknowns.some((u) => u.includes("unvalidated-test-links")), unknowns.join(" | ").slice(0, 200))
  check("the declaration names the reason it rejected them",
    unknowns.some((u) => u.includes("cross-package-unreachable")), unknowns.join(" | ").slice(0, 200))
}

console.log("\n=== C. a page is never reported as the whole set ===")
check("test_mapping declares truncated", typeof summary.truncated === "boolean", JSON.stringify(summary.truncated))
check("test_mapping reports what it returned against a population",
  typeof summary.returned === "number" && summary.productionSymbols !== undefined,
  `returned=${summary.returned} productionSymbols=${summary.productionSymbols} total=${summary.total}`)
check("a truncated page states a truncation reason", summary.truncated === false || summary.truncationReason !== null || unknowns.some((u) => u.startsWith("entry-page")),
  JSON.stringify(summary.truncationReason))

console.log(`\nTEST LINKAGE: ${pass} passed, ${fail} failed`)
if (fail) { console.log("FINDINGS:"); for (const f of findings) console.log("  - " + f) }
process.exit(fail === 0 ? 0 : 1)
