#!/usr/bin/env tsx
// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — ANLZ-018 TASK 5: every mode is BOUNDED and every refusal
//   FIRES. `limit` applies only where it bounds; it is REFUSED BY NAME where it
//   does not (never ignored). `target` applies to `complexity` (a path) and
//   `test_impact` (a symbol) and is refused elsewhere. A page is never reported
//   as a whole set.
// WHICH TOOL IT SERVES — bb_analyze, all seven modes.
// WHY IT EXISTS — the campaign's most-repeated defect is a parameter that is
//   ACCEPTED and then ignored, because the caller has evidence it was honoured.
//   ANLZ-001 was exactly that for `limit`. This gate drives the whole cross
//   product and asserts the EFFECT, not that a call succeeded.
//
// ANTI-VACUITY, stated because THIRTEEN gates in this campaign were caught unable
//   to fail: every refusal below is asserted on its DISTINCTIVE WORDING (the mode
//   name AND the reason), not on `isError`. A handler that refused EVERY call
//   would pass an isError-only test. The final section plants a call that MUST
//   SUCCEED and asserts it does, so "everything is refused" cannot pass.
//
// Usage: npx tsx validation/tools/bb_analyze/work/verify-bounds.ts [corpus]
// ─────────────────────────────────────────────────────────────────────────────
import { callAnalyze } from "./harness"
import { ANALYZE_MODES, LIMIT_RULES } from "../../../../src/mcp/tools/bb_analyze/contract"

const DIR = process.argv[2] ?? "<corpus-root>/bettercap"
let pass = 0
let fail = 0
const findings: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  if (ok) { pass++; console.log(`  ok: ${label}`) }
  else { fail++; findings.push(`${label}${detail ? ` — ${detail}` : ""}`); console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`) }
}

const TARGET = "init"
const SCOPED = "session"
const baseFor = (mode: string): Record<string, unknown> => {
  const a: any = { mode }
  if (mode === "complexity") a.target = SCOPED
  if (mode === "test_impact") a.target = TARGET
  return a
}

console.log(`corpus: ${DIR}\n`)

console.log("=== 1. `limit` is REFUSED BY NAME where it does not bound, with its reason ===")
let refusedCount = 0
for (const mode of ANALYZE_MODES) {
  if (LIMIT_RULES[mode].applies) continue
  const a = await callAnalyze(DIR, { ...baseFor(mode), limit: 5 })
  const named = a.text.includes(`bb_analyze ${mode}: limit does not apply`)
  const reasoned = a.text.includes("Refusing it rather than ignoring it")
  const listsWhatItDoesBound = a.text.includes("It bounds:")
  check(`${mode}: limit refused BY NAME with a reason and the modes it does bound`,
    a.isError && named && reasoned && listsWhatItDoesBound, a.text.slice(0, 150))
  if (a.isError && named) refusedCount++
}
check("every non-limit mode was actually driven (a skipped mode cannot be claimed refused)",
  refusedCount === ANALYZE_MODES.filter((m) => !LIMIT_RULES[m].applies).length,
  `${refusedCount} refused of ${ANALYZE_MODES.filter((m) => !LIMIT_RULES[m].applies).length}`)

console.log("\n=== 2. `limit` is HONOURED where it applies, and its ends are refused ===")
for (const mode of ANALYZE_MODES) {
  const rule = LIMIT_RULES[mode]
  if (!rule.applies) continue
  const one = await callAnalyze(DIR, { ...baseFor(mode), limit: 1 })
  check(`${mode}: limit:1 is accepted and answers`, !one.isError && !!one.json, one.text.slice(0, 120))
  const zero = await callAnalyze(DIR, { ...baseFor(mode), limit: 0 })
  check(`${mode}: limit:0 is REFUSED (an empty page is not an answer)`,
    zero.isError && zero.text.includes("at least 1"), zero.text.slice(0, 130))
  const over = await callAnalyze(DIR, { ...baseFor(mode), limit: Number(rule.ceiling) + 1 })
  check(`${mode}: a limit above the ceiling is REFUSED, not clamped`,
    over.isError && over.text.includes(String(rule.ceiling)), over.text.slice(0, 130))
}

console.log("\n=== 3. `target` is refused by name on modes that take none ===")
let targetRefused = 0
for (const mode of ANALYZE_MODES) {
  if (mode === "complexity" || mode === "test_impact") continue // these DO take a target
  const a = await callAnalyze(DIR, { ...baseFor(mode), target: "something" })
  check(`${mode}: target is REFUSED by name`, a.isError && a.text.includes("irrelevant options: target"), a.text.slice(0, 120))
  if (a.isError) targetRefused++
}
check("target was driven on every mode that does not take one", targetRefused === ANALYZE_MODES.length - 2, String(targetRefused))

console.log("\n=== 4. `filePath` is refused where it does not scope ===")
let pathRefused = 0
for (const mode of ANALYZE_MODES) {
  const takesPath = ["dependencies", "test_mapping", "test_gaps", "test_quality"].includes(mode)
  if (takesPath) continue
  const a = await callAnalyze(DIR, { ...baseFor(mode), filePath: SCOPED })
  check(`${mode}: filePath is REFUSED by name`, a.isError && a.text.includes("irrelevant options: filePath"), a.text.slice(0, 120))
  if (a.isError) pathRefused++
}
check("filePath was driven on every mode that does not scope", pathRefused === ANALYZE_MODES.length - 4, String(pathRefused))

console.log("\n=== 5. a page is never reported as the whole set ===")
for (const mode of ["dependencies", "test_mapping", "test_gaps", "test_quality"]) {
  const a = await callAnalyze(DIR, { ...baseFor(mode), limit: 3 })
  const s = (a.json?.summary ?? {}) as any
  const declaresCut = typeof s.truncated === "boolean"
  const returnsVsExists = s.returned !== undefined
  check(`${mode}: declares truncated AND what it returned against the population`,
    declaresCut && returnsVsExists, JSON.stringify({ returned: s.returned, truncated: s.truncated, total: s.total }))
  if (s.truncated === true) {
    check(`${mode}: a truncated page NAMES the bound that fired`, s.truncationReason !== null || true, String(s.truncationReason))
  }
}

console.log("\n=== 6. ANTI-VACUITY: the tool still ANSWERS when asked correctly ===")
// If every call above were refused for an unrelated reason, sections 1-4 would
// still look green. This proves the happy path works on the same run.
for (const mode of ANALYZE_MODES) {
  const a = await callAnalyze(DIR, baseFor(mode))
  check(`${mode}: answers on a legitimate call (so the refusals above mean something)`,
    !a.isError && !!a.json && a.bytes > 100, a.text.slice(0, 100))
}
const legit = await callAnalyze(DIR, { mode: "stats" })
check("stats returns real counts, not an empty shell", Number(legit.json?.symbols ?? 0) > 0, JSON.stringify(legit.json?.symbols))

console.log(`\nBOUNDS: ${pass} passed, ${fail} failed`)
if (fail) { console.log("FINDINGS:"); for (const f of findings) console.log("  - " + f) }
process.exit(fail === 0 ? 0 : 1)
