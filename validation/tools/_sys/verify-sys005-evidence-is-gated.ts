// SYS-005 — an evidence artifact that says FAIL must be ASSERTED, not merely committed.
//
// THE DEFECT. `validation/tools/bb_patterns/LATENCY.json` `tiers.T2` records a
// measured FAILURE (33.7 s process CPU against a 5,000 ms budget). Nothing
// asserted it, so `docs/tools/bb_patterns.md` went on telling callers the T2
// figure was "inside the 5,000 ms budget" — quoting an older baseline the
// artifact contradicts. A measurement nobody gates is a measurement that rots
// into a marketing claim, and the published page was actively wrong about the
// tool's own performance.
//
// WHAT THIS ASSERTS: for the tiers the artifact marks as failing, the generated
// doc page must NOT claim those tiers are inside budget, and must state the
// measured cost. It reads the artifact for ground truth rather than hardcoding
// the verdict, so it tracks a re-measurement automatically.
import { readFileSync, existsSync } from "node:fs"
import path from "node:path"

let pass = 0
const failures: string[] = []
const check = (n: string, c: boolean, d = "") => {
  if (c) { pass++; console.log(`  ok: ${n}`) } else { failures.push(`${n} — ${d}`); console.log(`  FAIL: ${n} — ${d}`) }
}

const artifactPath = "validation/tools/bb_patterns/LATENCY.json"
const docPath = "docs/tools/bb_patterns.md"
if (!existsSync(artifactPath) || !existsSync(docPath)) {
  console.log(`SYS-005: SKIPPED — missing ${!existsSync(artifactPath) ? artifactPath : docPath}`)
  process.exit(0)
}

const artifact = JSON.parse(readFileSync(artifactPath, "utf8"))
const doc = readFileSync(docPath, "utf8")
const tiers: Record<string, any> = artifact.tiers ?? {}
const failing = Object.entries(tiers).filter(([, v]) => /FAIL/i.test(String(v?.verdict ?? v?.status ?? "")))

check("the artifact has at least one FAILING tier to assert about", failing.length > 0, Object.keys(tiers).join(","))

for (const [tier, info] of failing) {
  const verdict = String(info.verdict ?? info.status)
  // Robust form: the doc must not quote the SUPERSEDED baseline figure at all.
  // A sentence-scanning regex was tried first and was fragile — it passed only
  // because the decimal point in "33.7 s" happened to break the match, so it
  // would have gone green on a genuinely stale sentence whose numbers had no
  // period. Assert the concrete stale figure instead of a phrasing.
  check(`doc does not quote the superseded baseline for failing tier ${tier}`, !/p50 3,504/.test(doc), "stale baseline figure present")
  // It must carry the measured failure instead.
  const measured = verdict.match(/([\d.]+)\s*s/)
  const hasNumber = measured ? doc.includes(measured[1]) : false
  check(`doc states the measured cost for failing tier ${tier}`, hasNumber, measured ? `expected ${measured[1]}` : "no number in verdict")
  check(`doc names tier ${tier} as over budget`, new RegExp(`${tier}[^.]*(OVER|over the)[^.]*budget`, "i").test(doc), `no over-budget statement for ${tier}`)
}

// The stale baseline figures the page used to quote must not reappear.
check("the superseded baseline figure is not quoted as current", !/p50 3,504/.test(doc), "stale 3,504 baseline is back")

console.log(`\nSYS-005: ${failures.length === 0 ? "VERIFIED" : "RED"} (${pass}/${pass + failures.length} passed)`)
if (failures.length) process.exit(1)
