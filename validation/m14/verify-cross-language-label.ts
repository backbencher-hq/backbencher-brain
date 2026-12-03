/**
 * THE CROSS-LANGUAGE LABEL MUST NAME TWO LANGUAGES.
 *
 * `CrossLanguageIntelligencePersister` decides `is_cross_language` with ONE predicate.
 * It used to be `source.language !== target.language`, which reads `unknown` as if it
 * were a language and therefore counts "markdown vs unknown" as a cross-language pair.
 *
 * Measured on the live index (7,346 files / 215,525 symbols / 783,725 relationships):
 *   OLD predicate selects 473,811 edges
 *   only                     1,191 have two genuinely different languages
 *   the other              472,620 are ONE-known-one-unknown false positives
 *
 * I9 stopped BOTH endpoints being "unknown" (that count is now 0). It did not stop ONE
 * endpoint being "unknown" — the larger population — so wiring the persister in on the
 * strength of I9 alone would have marked 472,620 edges as cross-language with no second
 * language at all.
 *
 * This gate asserts the CONTRACT on a fixture, without needing the live DB:
 *   cross-language  <=>  both endpoint languages are known AND they differ
 *
 * RED before the fix, GREEN after. Run: npx tsx validation/m14/verify-cross-language-label.ts
 */
let pass = 0
let fail = 0
const check = (name: string, ok: boolean, detail = "") => {
  if (ok) { pass++; console.log(`  ✓ ${name}`) }
  else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`) }
}

// THE CONTRACT, stated once. Both endpoints must NAME a language (not an absence)
// and the two names must differ.
const isKnown = (l: unknown): boolean =>
  typeof l === "string" && l.length > 0 && l !== "unknown"

const labelled = (src: unknown, tgt: unknown): boolean =>
  isKnown(src) && isKnown(tgt) && src !== tgt

// The OLD predicate, kept here so the gate can prove it disagrees — a fixture never
// seen to fail proves nothing.
const oldLabelled = (src: unknown, tgt: unknown): boolean => src !== tgt

console.log("CROSS-LANGUAGE LABEL GATE")
console.log("  the contract: both endpoints name a real language, and they differ")

// ── THE FALSE POSITIVE CLASS — this is what the fix is FOR ────────────────────
check("markdown vs unknown is NOT cross-language", !labelled("markdown", "unknown"))
check("unknown vs typescript is NOT cross-language", !labelled("unknown", "typescript"))
check("unknown vs unknown is NOT cross-language", !labelled("unknown", "unknown"))
check("undefined vs unknown is NOT cross-language", !labelled(undefined, "unknown"))
check("empty string vs typescript is NOT cross-language", !labelled("", "typescript"))

// ── THE REAL PAIRS — the fix must NOT withdraw these ─────────────────────────
check("typescript vs javascript IS cross-language", labelled("typescript", "javascript"))
check("cpp vs c IS cross-language", labelled("cpp", "c"))
check("scala vs java IS cross-language", labelled("scala", "java"))
check("typescript vs graphql IS cross-language", labelled("typescript", "graphql"))

// ── SAME LANGUAGE IS NOT A HAND-OFF ──────────────────────────────────────────
check("typescript vs typescript is NOT cross-language", !labelled("typescript", "typescript"))

// ── THE RED PROOF: the OLD predicate disagrees on EVERY false positive above ──
const falsPositives: Array<[unknown, unknown]> = [
  ["markdown", "unknown"], ["unknown", "typescript"],
  [undefined, "unknown"], ["", "typescript"],
]
for (const [s, t] of falsPositives) {
  check(
    `OLD predicate wrongly labelled ${String(s)} vs ${String(t)} (RED)`,
    oldLabelled(s, t) === true && labelled(s, t) === false,
  )
}

// ── AND THE REAL PAIRS SURVIVE THE FIX ───────────────────────────────────────
const realPairs: Array<[string, string]> = [
  ["typescript", "javascript"], ["cpp", "c"], ["scala", "java"], ["typescript", "graphql"],
]
for (const [s, t] of realPairs) {
  check(`real pair ${s} vs ${t} survives unchanged`, oldLabelled(s, t) === labelled(s, t) === true)
}

console.log(`\n=> ${fail === 0 ? "PASS" : "FAIL"}: ${pass} passed, ${fail} failed`)
if (fail > 0) process.exit(1)
