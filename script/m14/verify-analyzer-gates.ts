#!/usr/bin/env tsx
// script/m14/verify-analyzer-gates.ts — run the per-analyzer gate suite and report it as ONE verdict.
//
// WHY THIS EXISTS. The 2026-11-30 review found six analyzer gates red at HEAD that were green at
// the previous release, and the reason they had survived is the same in every case: **not one of
// them was reachable from `verify:fast`, `npm test` or CI.** They were gates that could only be
// run by hand, and nobody had run them. A gate nobody runs is documentation, not a gate.
//
// The same review found the fixture runner had been switched to real paths for every language,
// turning 33 green fixtures red in five languages — again invisible, because `audit:fixtures` is
// not part of any release chain either (it is, since the same round, see `verify:analyzers`).
//
// WHAT THIS RUNS. Every `validation/m14/verify-*.mts` — 75 files at the time of writing — under
// `bun`, which is what these gates are written for: several of them spawn `process.execPath` on
// their own `.mts` source, so `tsx` cannot run them and a run under tsx reports false failures.
// Measured 2026-11-30: 16 of 32 typescript gates "failed" under `npx tsx` and every one passed
// under `bun`. That is a harness fact, not a code fact, and this runner encodes it.
//
// THE HONEST BASELINE, and why it is a file and not a list in this script. Eighteen gates are red
// at HEAD and were red at the previous release too: seventeen PHP gates and one search gate. They
// are recorded in `script/m14/analyzer-gate-baseline.json` WITH the count seen, so this runner can
// tell three states apart:
//
//   PASS              the gate is green.
//   KNOWN-RED         the gate is red AND is in the baseline, i.e. red before this change too.
//   REGRESSION        the gate is red and is NOT in the baseline — the only state that fails.
//
// A gate that starts passing is reported as FIXED and stays in the baseline until someone removes
// it deliberately, so the baseline can only shrink by an explicit edit. That is the ratchet: this
// runner cannot silently widen it.
//
// WHAT IT DOES NOT DO. It does not decide whether a gate's ASSERTIONS are correct, it does not fix
// anything, and it does not soften a verdict: the six gates reconciled on 2026-11-30 were made to
// pass by correcting assertions that encoded a superseded emission shape, not by relaxing them, and
// that work happened by hand. This runner only guarantees the next such change is SEEN.

import { spawnSync } from "node:child_process"
import { readFileSync, existsSync, readdirSync } from "node:fs"
import path from "node:path"

const ROOT = process.cwd()
const GATE_DIR = path.join(ROOT, "validation", "m14")
const BASELINE_PATH = path.join(ROOT, "script", "m14", "analyzer-gate-baseline.json")
const GATE_TIMEOUT_MS = 240_000

interface Baseline {
  /** Why the baseline exists at all, in one line: a reader must not have to guess. */
  why: string
  /** Gate file name (without extension) -> the reason it is allowed to be red. */
  knownRed: Record<string, string>
}

function loadBaseline(): Baseline {
  if (!existsSync(BASELINE_PATH)) {
    console.error(`analyzer-gates: baseline missing at ${path.relative(ROOT, BASELINE_PATH)}`)
    console.error("  A missing baseline is not an empty baseline: without it every red gate reads as a")
    console.error("  regression and the run becomes noise. Create it with the gates you have measured red.")
    process.exit(2)
  }
  const parsed = JSON.parse(readFileSync(BASELINE_PATH, "utf8")) as Baseline
  if (!parsed || typeof parsed !== "object" || typeof parsed.knownRed !== "object") {
    console.error("analyzer-gates: baseline has no `knownRed` map")
    process.exit(2)
  }
  return parsed
}

const baseline = loadBaseline()

const gates = readdirSync(GATE_DIR)
  .filter(f => /^verify-.*\.mts$/.test(f))
  .sort()

if (gates.length === 0) {
  console.error(`analyzer-gates: no verify-*.mts found under ${path.relative(ROOT, GATE_DIR)}`)
  process.exit(2)
}

const passed: string[] = []
const fixed: string[] = []
const knownRedStillRed: string[] = []
const regressions: Array<{ gate: string; headline: string }> = []

for (const gate of gates) {
  const name = gate.replace(/\.mts$/, "")
  const run = spawnSync("bun", [path.join("validation", "m14", gate)], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: GATE_TIMEOUT_MS,
  })
  // A timeout or a spawn failure is a RED gate, never a skip: an unrunnable gate is not a green
  // one, and reporting it as skipped is how "the suite is green" stops meaning anything.
  const ok = run.status === 0
  if (ok) {
    if (baseline.knownRed[name] !== undefined) fixed.push(name)
    else passed.push(name)
    continue
  }
  const headline = firstHeadline(run.stdout ?? "", run.stderr ?? "")
  if (baseline.knownRed[name] !== undefined) knownRedStillRed.push(name)
  else regressions.push({ gate: name, headline })
}

/** The first line that reads like a verdict, so a failure is identifiable without the full log. */
function firstHeadline(stdout: string, stderr: string): string {
  const lines = `${stdout}\n${stderr}`.split("\n")
  for (const line of lines) {
    const t = line.trim()
    if (!t) continue
    if (/^\[INFO\]/.test(t) || /^\[\d{2}:\d{2}:\d{2}\]/.test(t)) continue
    if (/AssertionError|expected|!=|error:/i.test(t)) return t.slice(0, 200)
  }
  for (const line of lines) {
    const t = line.trim()
    if (t && !/^\[INFO\]/.test(t)) return t.slice(0, 200)
  }
  return "(no output)"
}

console.log(`m14 analyzer gates — ${gates.length} gates\n`)
console.log(`  PASS       ${passed.length}`)
console.log(`  KNOWN-RED  ${knownRedStillRed.length}`)
console.log(`  FIXED      ${fixed.length}`)
console.log(`  REGRESSION ${regressions.length}`)

if (fixed.length > 0) {
  console.log("\nFIXED (green now, still listed in the baseline — remove them deliberately):")
  for (const name of fixed) console.log(`  ${name}`)
}

if (regressions.length > 0) {
  console.log("\nREGRESSIONS (red and NOT in the baseline):")
  for (const r of regressions) console.log(`  ${r.gate}\n      ${r.headline}`)
  console.log("\n  A regression here means a gate that was green at the recorded baseline is red now.")
  console.log("  Fix the analyzer, or — when the ANALYZER is right and the gate encodes a superseded")
  console.log("  shape — correct the assertion so it still names the property it was written for.")
  console.log("  Never add a green-at-baseline gate to the baseline to make this pass.")
  process.exit(1)
}

if (knownRedStillRed.length > 0) {
  console.log("\nKNOWN-RED (red at the recorded baseline, unchanged):")
  for (const name of knownRedStillRed) console.log(`  ${name}`)
  for (const name of knownRedStillRed) {
    const why = baseline.knownRed[name]
    if (why) console.log(`  · ${name}: ${why}`)
  }
}

console.log("\nanalyzer-gates: VERDICT PASS — no gate that was green at the baseline is red")
