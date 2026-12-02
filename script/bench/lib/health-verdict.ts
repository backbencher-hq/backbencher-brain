// script/bench/lib/health-verdict.ts — ONE declaration of "is this index usable?".
//
// WHY THIS MODULE EXISTS. The gate that quarantines a degenerate arm lived inline in
// `run-arm.ts`, and `selftest.sh` tested a COPY of it that it re-typed into a scratch
// file. That arrangement is why the benchmark shipped a 0%-coverage index as "green":
// the real predicate only looked for a literal `MODEL_MISMATCH` string, while the copy
// in the selftest looked for the same thing, so the selftest agreed with the bug. A
// gate and its test must share one implementation, or the test proves only that the
// author wrote the same mistake twice.
//
// THE RULE. `DESIGN.md` §4.4 and §5.4: a run whose `bb_health` is not green is
// QUARANTINED, never scored, because such a run measures bb's degraded fallback path
// rather than the product. On the checkout where the one published agent-utility result
// was taken, `bb health` printed
//
//   configured nvidia/nemotron-3.5-embed-8b:free: 0% (0/1967081) — BACKFILL PENDING
//
// with no mismatch string and `bb doctor` reporting the stored vectors unusable. The
// configured space having ZERO coverage is the strongest possible form of "this arm is
// not measuring what it claims", so it is a refusal in its own right.

/** The verdict for one `bb health` reading. */
export interface HealthVerdict {
  /** True only when nothing disqualifies the run. */
  green: boolean
  /** The configured embedding space's coverage percentage, when the line is parseable. */
  coveragePercent: number | null
  /** True when the reading carries a model-mismatch line (vectors not comparable). */
  modelMismatch: boolean
  /** True when the reading carries no `freshness:` section at all. */
  freshmissing: boolean
  /** True when the configured space reports 0% — an arm in this state measures fallback. */
  configuredEmpty: boolean
  /** Human-readable reasons, empty when green. */
  reasons: string[]
}

/**
 * Parse `configured <model>: <pct>% (<have>/<total>)` out of a `bb health` reading.
 *
 * The model id itself can contain `:` (`nvidia/...:free`), so the pattern anchors on the
 * literal `configured` keyword and lets the percentage be the last colon-delimited token
 * on the line. Returns null when the line is absent or shaped differently — a reading we
 * cannot parse is not evidence that coverage is fine, so callers still apply the other
 * tests.
 */
export function parseConfiguredCoverage(healthText: string): number | null {
  const m = /configured\s+[^\n]*?:\s*(\d+(?:\.\d+)?)%\s*\(\s*(\d+)\s*\/\s*(\d+)\s*\)/i.exec(healthText)
  if (!m) return null
  const pct = Number(m[1])
  return Number.isFinite(pct) ? pct : null
}

/**
 * The single health gate. Every caller — the runner and its selftest — must use THIS.
 *
 * Deliberately conservative: an unparseable reading that also lacks `freshness:` is not
 * green. The cost of a false refusal is one re-run; the cost of a false pass is a
 * published number about a product that was not running.
 */
export function judgeHealth(healthText: string): HealthVerdict {
  const text = healthText ?? ""
  const coveragePercent = parseConfiguredCoverage(text)
  const modelMismatch = /MODEL_MISMATCH|Model mismatch/i.test(text)
  const freshmissing = !/freshness:/.test(text)
  const configuredEmpty = coveragePercent !== null && coveragePercent <= 0

  const reasons: string[] = []
  if (modelMismatch) reasons.push("model mismatch: stored vectors are not comparable")
  if (configuredEmpty) reasons.push(`configured embedding space has ${coveragePercent}% coverage`)
  if (freshmissing) reasons.push("no freshness section in the health reading")

  return {
    green: reasons.length === 0,
    coveragePercent,
    modelMismatch,
    freshmissing,
    configuredEmpty,
    reasons,
  }
}
