// ITEM 3 of the gate-5 sweep — THE EMBEDDING-CHAIN VERDICT (the SYS-024 shape).
//
// THE CLAIM UNDER TEST. Every other surface that tells a user "can semantic
// search work?" uses `embeddingChainVerdict()`, which names THREE not-ready
// causes with three different fixes (timeout/outage -> retry; auth -> run bb
// setup; not_found -> check base URL/model) and keeps them apart ON PURPOSE —
// its own comment says collapsing them "would send a user with a valid-but-slow
// provider to re-enter a key that already works".
//
// `bb_health --verbose` printed its own two-state ternary instead:
//
//     report.embeddingChain.remoteReady ? "remote ready" : "remote NOT usable"
//
// which is the exact collapse that helper exists to prevent. This probe builds
// synthetic diagnoses for each failure cause and prints BOTH sentences side by
// side, so the divergence is measured rather than read.
import { embeddingChainVerdict, type EmbeddingDiagnosis } from "../../../../../src/brain/semantic/embedding-diagnosis"

/** What bb_health's own ternary says for the same diagnosis. */
const healthTernary = (d: any): string =>
  d.disabled ? "disabled (BB_EMBEDDING_DISABLED) — local only" : d.remoteReady ? "remote ready" : "remote NOT usable"

const base = {
  disabled: false,
  remoteReady: false,
  configured: true,
  fallbackConfigured: false,
  chain: [{ keyState: "present" }],
  problems: [],
} as any

const cases: Array<[string, EmbeddingDiagnosis]> = [
  ["auth rejected (401/403)", { ...base, observedFailures: [{ kind: "auth", status: 401, baseURL: "https://x", advice: "re-enter the key" }] } as any],
  ["provider timed out", { ...base, observedFailures: [{ kind: "timeout", status: 0, baseURL: "https://x", advice: "retry" }] } as any],
  ["rate limited (429)", { ...base, observedFailures: [{ kind: "rate_limit", status: 429, baseURL: "https://x", advice: "retry later" }] } as any],
  ["model/URL not found (404)", { ...base, observedFailures: [{ kind: "not_found", status: 404, baseURL: "https://x", advice: "check BB_EMBEDDING_MODEL" }] } as any],
  ["no key at all", { ...base, configured: false, chain: [{ keyState: "absent" }], observedFailures: [] } as any],
  ["configured, no observed failure", { ...base, observedFailures: [] } as any],
  ["disabled by env", { ...base, disabled: true, observedFailures: [] } as any],
  ["ready", { ...base, remoteReady: true, observedFailures: [] } as any],
]

console.log("cause".padEnd(30), "| bb_health --verbose says".padEnd(28), "| doctor/setup/CLI say")
console.log("-".repeat(30) + "+" + "-".repeat(28) + "+" + "-".repeat(60))
let collapsed = 0
for (const [label, d] of cases) {
  const a = healthTernary(d)
  const b = embeddingChainVerdict(d)
  // A collapse is when two DIFFERENT causes get the SAME bb_health sentence.
  console.log(label.padEnd(30) + "| " + a.padEnd(27) + "| " + b)
}
// Count distinct causes bb_health distinguishes vs the helper.
const notReady = cases.filter(([, d]) => !d.remoteReady && !d.disabled)
const healthDistinct = new Set(notReady.map(([, d]) => healthTernary(d)))
const helperDistinct = new Set(notReady.map(([, d]) => embeddingChainVerdict(d)))
collapsed = notReady.length - healthDistinct.size
console.log(`\nnot-ready causes: ${notReady.length}`)
console.log(`  distinct sentences from bb_health's ternary: ${healthDistinct.size}  -> ${collapsed} cause(s) COLLAPSED into another`)
console.log(`  distinct sentences from embeddingChainVerdict: ${helperDistinct.size}`)
console.log(`\nVERDICT: ${healthDistinct.size < helperDistinct.size ? "DIVERGENT — bb_health is the ONLY surface that collapses them" : "agree"}`)
process.exit(healthDistinct.size < helperDistinct.size ? 1 : 0)
