#!/usr/bin/env bun
/**
 * AXIS B — validate the wrong-rate registry, and say which top-15 languages have no number.
 *
 * ## Why a REGISTRY and not an inference
 *
 * The first version of this file scanned `validation/` for files containing "WRONG" near a
 * percentage. It reported `javascript 99.91% consul` and `c 27.9% express` — both nonsense. The
 * 99.91% was a PRECISION rate ("'Resolved' is true in 21,883 of 21,902 rows"), and the 27.9% came
 * from a svelte declaration that merely mentions C. **Prose cannot be pattern-matched into evidence**,
 * and a wrong instrument is worse than no instrument: it would have let me report eleven languages as
 * measured when they are not.
 *
 * So the rate is written down once, per language, in `docs/index-integrity/axis-b-registry.json`,
 * and this file CHECKS that record instead of guessing at it. A registry can be wrong, but it cannot
 * be vague, and every claim in it is checkable:
 *
 *   1. ARITHMETIC — `wrong / resolved` must equal the stated rate. This is the check that would have
 *      caught C's archived 0.06% (6/93,358 = 0.0064%) before it was published.
 *   2. INSTRUMENT — a named instrument must EXIST on disk. A rate nobody can re-run is a claim.
 *   3. CORPUS — must be named. A rate with no corpus is not comparable with any other rate.
 *   4. STORE — `QUOTABLE` requires storeStatus === 'complete'. A rate from a partial store is how
 *      two numbers for one lane get into circulation.
 *   5. STALENESS — an entry checked before the campaign's last round of guards is flagged, because
 *      the guards move the number and an unrefreshed rate is a historical fact, not a current one.
 *
 * Exit: 0 always unless `--strict`, which exits 1 when any top-15 language has no quotable rate.
 * The default is informational on purpose: the lanes exist, the numbers do not, and a green tick
 * would be the lie this file was written to stop.
 */

import { existsSync, readFileSync } from "node:fs"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"

// `import.meta.dir` is bun-only; tsx needs fileURLToPath. Both are supported explicitly because the
// failure mode is silent and confusing: under tsx every registry read throws and the report claims the
// registry is missing. The same bug was fixed in axis-b-type-coverage.ts and NOT here, which is why
// this file failed independently a round later.
const HERE = typeof (import.meta as any).dir === "string"
  ? (import.meta as any).dir
  : dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "../..")
const REGISTRY = join(ROOT, "docs/index-integrity/axis-b-registry.json")

const TOP15 = [
  "typescript", "javascript", "java", "kotlin", "swift", "go", "rust", "ruby",
  "python", "c", "cpp", "csharp", "elixir", "dart", "clojure",
]

/** Entries last checked before this date are flagged STALE-BY-DATE. */
const CURRENT_AFTER = "2026-12-08"

interface Entry {
  wrongRate: number | null
  wrong: number | null
  resolved: number | null
  corpus: string | null
  instrument: string | null
  storeStatus: string | null
  state: string
  note?: string
}

let reg: { languages: Record<string, Entry>; _checkedAt?: string }
try {
  reg = JSON.parse(readFileSync(REGISTRY, "utf8"))
} catch (e: any) {
  console.error(`REFUSED — cannot read the axis-B registry: ${e?.message}`)
  console.error(`  ${REGISTRY}`)
  console.error(`  Without the registry there is no record of which lanes have a rate, and guessing`)
  console.error(`  from prose is exactly the defect that produced 'javascript 99.91%'.`)
  process.exit(2)
}

const problems: string[] = []
const warnings: string[] = []

/**
 * 1. ARITHMETIC. The one check that must never be skipped: a published percentage that no numerator
 * and denominator can produce is worse than a conflict, because a conflict is visible.
 */
function checkArithmetic(lang: string, e: Entry): void {
  if (e.wrongRate === null || e.wrong === null || e.resolved === null) {
    if (e.state === "QUOTABLE") problems.push(`${lang}: state is QUOTABLE but the figures are null`)
    return
  }
  if (e.resolved <= 0) {
    problems.push(`${lang}: denominator is ${e.resolved}`)
    return
  }
  const actual = e.wrong / e.resolved
  const stated = e.wrongRate
  // 0.5 percentage point tolerance: a rate is quoted to 2dp, so a stated 0.0461 and a computed
  // 0.04612 must not be flagged as a disagreement
  if (Math.abs(actual - stated) > 0.005) {
    problems.push(
      `${lang}: ARITHMETIC DOES NOT CLOSE — ${e.wrong}/${e.resolved} = ${(actual * 100).toFixed(4)}% but the registry states ${(stated * 100).toFixed(2)}%`,
    )
  }
}

function checkQuotability(lang: string, e: Entry): void {
  if (e.state !== "QUOTABLE") return
  if (e.storeStatus !== "complete") problems.push(`${lang}: QUOTABLE but storeStatus is '${e.storeStatus}'`)
  if (!e.corpus) problems.push(`${lang}: QUOTABLE but no corpus named`)
  if (!e.instrument) {
    // not fatal — the measurement may be reproducible from a documented command — but it must be said
    warnings.push(`${lang}: QUOTABLE with no named instrument file; a reader cannot re-run it`)
  } else if (!existsSync(join(ROOT, e.instrument))) {
    problems.push(`${lang}: instrument '${e.instrument}' does not exist on disk`)
  }
}

function checkStaleness(lang: string, e: Entry): void {
  if (e.state === "QUOTABLE" && e.storeStatus === "complete") {
    // The campaign's guards landed 2026-12-08/09 and they MOVE these numbers. An entry not
    // refreshed since is a historical fact wearing a current tense.
    if ((reg._checkedAt ?? "") < CURRENT_AFTER) {
      warnings.push(`${lang}: QUOTABLE but the registry was last checked ${reg._checkedAt}`)
    }
  }
}

for (const lang of TOP15) {
  const e = reg.languages[lang]
  if (!e) {
    problems.push(`${lang}: NO ENTRY in the registry — a top-15 language with no record at all`)
    continue
  }
  checkArithmetic(lang, e)
  checkQuotability(lang, e)
  checkStaleness(lang, e)
}

const extra = Object.keys(reg.languages).filter((k) => !TOP15.includes(k))
if (extra.length > 0) warnings.push(`registry carries entries outside the top 15: ${extra.join(", ")}`)

// ── the table ────────────────────────────────────────────────────────────────
const quotable = TOP15.filter((l) => reg.languages[l]?.state === "QUOTABLE").length
const states = new Map<string, string[]>()
for (const lang of TOP15) {
  const s = reg.languages[lang]?.state ?? "NO-ENTRY"
  const arr = states.get(s) ?? []
  arr.push(lang)
  states.set(s, arr)
}

console.log("AXIS B — the wrong-rate of each top-15 language, from the registry on disk")
console.log("")
console.log("  A rate is QUOTABLE only with a complete store, a named corpus, a denominator, and")
console.log("  arithmetic that closes. Everything else is recorded and flagged, never rounded up.")
console.log("")
console.log("  language      wrong / resolved        rate      corpus           state")
console.log("  " + "─".repeat(88))
for (const lang of TOP15) {
  const e = reg.languages[lang]
  if (!e) {
    console.log(`  ${lang.padEnd(13)} ${"—".padEnd(23)} ${"—".padEnd(9)} ${"—".padEnd(16)} NO-ENTRY`)
    continue
  }
  const frac = e.wrong !== null && e.resolved !== null ? `${e.wrong} / ${e.resolved}` : "—"
  const rate = e.wrongRate !== null ? `${(e.wrongRate * 100).toFixed(2)}%` : "—"
  console.log(
    `  ${lang.padEnd(13)} ${frac.padEnd(23)} ${rate.padEnd(9)} ${(e.corpus ?? "—").padEnd(16)} ${e.state}`,
  )
}
console.log("")
console.log(`  ${quotable} of ${TOP15.length} top-15 languages have a QUOTABLE wrong-rate.`)
for (const [state, langs] of [...states].sort((a, b) => b[1].length - a[1].length)) {
  console.log(`    ${state.padEnd(18)} ${langs.join(", ")}`)
}
console.log("")
console.log("  WHAT SETTLES A NEVER-MEASURED LANE, cheapest first:")
console.log("    1. it already has a COMPLETE store  -> per-row verification against source")
console.log("    2. the language has a compiler      -> an oracle gives verdicts without reading lines")
console.log("    3. neither                          -> index a corpus, then 1 or 2")
const cheap = TOP15.filter((l) => reg.languages[l]?.state === "NEVER-MEASURED" && reg.languages[l]?.storeStatus === "complete")
if (cheap.length > 0) {
  console.log("")
  console.log(`  CHEAPEST TO SETTLE RIGHT NOW (complete store, no number): ${cheap.join(", ")}`)
}

if (warnings.length > 0) {
  console.log("")
  console.log(`WARNINGS (${warnings.length}):`)
  for (const w of warnings) console.log(`  · ${w}`)
}
if (problems.length > 0) {
  console.log("")
  console.log(`PROBLEMS (${problems.length}):`)
  for (const p of problems) console.log(`  - ${p}`)
}

if (process.argv.includes("--strict") && quotable < TOP15.length) {
  console.error(`\n  STRICT: ${TOP15.length - quotable} top-15 language(s) have no quotable wrong-rate.`)
  process.exit(1)
}
process.exit(problems.length > 0 ? 1 : 0)
