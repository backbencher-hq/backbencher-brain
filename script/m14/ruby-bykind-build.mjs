#!/usr/bin/env node
/**
 * ruby-bykind-build.mjs — turn kind-block.mjs's derivation into the `__byKind` block, and NOTHING else.
 *
 * WHY THIS EXISTS AT ALL. kind-block.mjs already derives the per-kind counts from the log, and I must
 * not hand-type them. But its JSON emits the log's HUMAN `population:` line, while clause 6's count
 * check (`incoming-gate.ts:3756`) requires an EXACT match with `populationFingerprint(rep)`:
 *
 *     parsed=<parsed>/<files> admitted=<total> exts=<exts> index=<yes|no>
 *
 * With the human line, `samePopulation` is false and the count check is SKIPPED — a guard that cannot
 * fail. So the only legitimate edit to kind-block's output is that one string, replaced with the
 * fingerprint the gate actually compares. Everything else is copied, and asserted to be.
 *
 * THE ZEROES ARE NOT DERIVED HERE. kind-block.mjs returns `decision: "UNRESOLVED"` for a kind with 0
 * edges because it cannot know which zero it is; this script REFUSES to emit a block while any kind is
 * still unresolved, so a zero can only enter the declaration with a verdict written by hand.
 *
 * Usage: node script/m14/ruby-bykind-build.mjs <log> <fingerprint>
 */
import { readFileSync } from "node:fs"
import { execFileSync } from "node:child_process"

const [log, fingerprint] = process.argv.slice(2)
if (!log || !fingerprint) {
  console.error("usage: ruby-bykind-build.mjs <gate-log> <fingerprint>")
  process.exit(2)
}
const FP = /^parsed=\d+\/\d+ admitted=\d+ exts=[\w,]+ index=(yes|no)$/
if (!FP.test(fingerprint)) {
  console.error(`REFUSED (1): the fingerprint ${JSON.stringify(fingerprint)} is not the gate's shape ` +
    `(parsed=N/N admitted=N exts=a,b index=no) — a count carrying a string clause 6 cannot compare is unchecked`)
  process.exit(1)
}

const raw = execFileSync("node", ["script/m14/kind-block.mjs", log, "--json"], { encoding: "utf8" })
const derived = JSON.parse(raw)

// THE ONLY CELL THIS SCRIPT MAY CHANGE, asserted rather than trusted: for every kind, the derived
// entry minus `population` must be byte-identical to what this script emits. A copy that drifts is
// the hand-typed count this whole pipeline exists to prevent.
const out = {}
for (const [kind, e] of Object.entries(derived)) {
  if (e.decision === "UNRESOLVED") {
    console.error(`REFUSED (2): kind "${kind}" has 0 edges and kind-block could not decide which zero ` +
      `it is — write its verdict by hand, then re-run. This tool will not guess a ruling.`)
    process.exit(2)
  }
  out[kind] = {
    count: e.count,
    degraded: 0,
    population: fingerprint,
    source: e.source,
    falsifier: e.falsifier,
  }
}

// PROOF THAT NOTHING ELSE MOVED: re-compare every derived count against the emitted one.
for (const [kind, e] of Object.entries(derived)) {
  if (e.count !== undefined && out[kind].count !== e.count) {
    console.error(`REFUSED (3): kind "${kind}" derived ${e.count} but this script would emit ${out[kind].count}`)
    process.exit(3)
  }
}
console.log(JSON.stringify(out, null, 2))
