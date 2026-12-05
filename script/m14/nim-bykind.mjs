#!/usr/bin/env node
/**
 * nim-bykind.mjs — WRITE the nim lane's clause-6 `__byKind` block from a MEASURED gate log.
 *
 * WHY THIS IS A SCRIPT AND NOT AN EDIT.
 * `kind-block.mjs` derives counts from a gate log, but a human still has to carry them into the
 * declaration, and a carried count is exactly how this programme published five magnitudes too high
 * and two too low. The two too-low ones each CLEARED work that was not done. So this file does the
 * carrying: it reads the derived block and MERGES it into the declaration, refusing on every way the
 * merge could quietly go wrong.
 *
 * WHAT IT REFUSES, and each refusal is one of this lane's own defects found by execution:
 *   (1) no `population:` line                  -> a count with no population is not a measurement
 *   (2) `degraded > 0` or `failed > 0`         -> a degraded run cannot source a ruling
 *   (3) a zero with no decision                -> `count: 0` alone reads as an ABSENT count
 *   (4) a zero whose verdict is still UNRESOLVED -> the tool will not guess produced vs not
 *   (5) a count that disagrees with TABLE 1    -> re-derived, never trusted from the file
 *
 * ⚠ THE ZEROS ARE THE WHOLE DIFFICULTY, so they are NOT defaulted here. A zero must arrive with an
 * explicit `--zero <kind>=<verdict>` decision that the CALLER made by measuring the grammar, and the
 * reason text is required beside it. This script writes the shape; it never invents the argument.
 *
 * Usage:
 *   node script/m14/nim-bykind.mjs <gate-log> \
 *     --zero renders=produced --zero-reason renders="..." \
 *     [--dry-run]
 */
import { readFileSync, writeFileSync } from "node:fs"
import { execFileSync } from "node:child_process"

const DECL = "validation/m14/instruments/nim/incoming-declaration.json"
const KINDS = ["calls", "imports", "extends", "implements", "uses", "references", "contains",
               "instantiates", "overrides", "exports", "decorates", "renders", "mixes_in", "part_of"]

const args = process.argv.slice(2)
const logPath = args.find((a) => !a.startsWith("--") && !a.includes("="))
const DRY = args.includes("--dry-run")
if (!logPath) { console.error("usage: nim-bykind.mjs <gate-log> [--dry-run]"); process.exit(2) }

// ── (1)(2) the measuring condition must travel with the number ────────────────────────────────
const raw = readFileSync(logPath, "utf8").replace(/\0/g, "")
const popLine = raw.split("\n").find((l) => l.trim().startsWith("population:"))
if (!popLine) {
  console.error(`REFUSED (1): ${logPath} carries no "population:" line`)
  process.exit(1)
}
const popStr = popLine.trim().replace(/^population:\s*/, "")
const deg = raw.match(/degraded \(regex fallback\): (\d+)/)
const fail = raw.match(/parse failures: (\d+)/)
if (!deg) { console.error("REFUSED (2): no degraded line — UNKNOWN is not clean"); process.exit(2) }
if (Number(deg[1]) > 0) { console.error(`REFUSED (2): degraded ${deg[1]} — a degraded run cannot source a ruling`); process.exit(2) }
if (!fail) { console.error("REFUSED (2): no parse-failures line"); process.exit(2) }
if (Number(fail[1]) > 0) { console.error(`REFUSED (2): ${fail[1]} parse failure(s)`); process.exit(2) }

// ── (5) counts are DERIVED by the fleet's own tool, never read from this script's opinion ─────
let block
try {
  block = JSON.parse(execFileSync("node", ["script/m14/kind-block.mjs", logPath, "--json"], { encoding: "utf8" }))
} catch (e) {
  console.error(`REFUSED (5): kind-block.mjs refused this log: ${String(e.stderr ?? e).trim()}`)
  process.exit(5)
}

// ── (3)(4) every zero needs a CALLER DECISION with a reason ───────────────────────────────────
const zeroVerdict = new Map()
const zeroReason = new Map()
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--zero") {
    const [k, v] = String(args[i + 1]).split("=")
    zeroVerdict.set(k, v)
  }
  if (args[i] === "--zero-reason") {
    const eq = String(args[i + 1]).indexOf("=")
    zeroReason.set(String(args[i + 1]).slice(0, eq), String(args[i + 1]).slice(eq + 1))
  }
}
const zeros = KINDS.filter((k) => block[k] && block[k].count === 0)
for (const k of zeros) {
  const v = zeroVerdict.get(k)
  // (3) A ZERO WITH NO DECISION IS THE DEFECT THIS REFUSES. `kind-block` emits decision:"UNRESOLVED"
  // and a script that resolved it would be manufacturing the very claim clause 6 tests.
  if (!v) {
    console.error(`REFUSED (3): "${k}" measured 0 and no --zero ${k}=<produced|notExpressible> was given — count 0 ALONE reads as an ABSENT count`)
    process.exit(3)
  }
  if (v !== "produced" && v !== "notExpressible") {
    console.error(`REFUSED (3): --zero ${k}=${v} is not a verdict — clause 6 accepts "produced" or "notExpressible"`)
    process.exit(3)
  }
  // (4) A REASON IS NOT OPTIONAL. A `notExpressible` with no reason is prose, and the gate refuses it.
  const r = zeroReason.get(k)
  if (!r || !r.trim()) {
    console.error(`REFUSED (4): "${k}" needs --zero-reason ${k}="..." — a verdict with no reason is prose`)
    process.exit(4)
  }
}

// ── the block, with the population and a falsifier whose RUN would actually fail ─────────────
const FALSIFIER_RUN = "BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories npx tsx script/m14/incoming-gate.ts nim nim,nims,nimble 0"
const out = {}
for (const k of KINDS) {
  const n = block[k].count
  if (n > 0) {
    out[k] = {
      count: n,
      degraded: 0,
      population: popStr,
      source: logPath,
      falsifier: { run: FALSIFIER_RUN, wouldFail: `TABLE 1's "${k}" row reports a different edge count for this population` },
    }
  } else {
    const verdict = zeroVerdict.get(k)
    out[k] = {
      count: 0,
      degraded: 0,
      population: popStr,
      source: logPath,
      expressibility: {
        verdict,
        reason: zeroReason.get(k),
        falsifier: {
          run: FALSIFIER_RUN,
          // THE FALSIFIER FOR A ZERO MUST BE ABLE TO FAIL IN THE DIRECTION THAT MATTERS: if the
          // analyzer CAN emit the kind, a corpus exercising it would show edges here.
          wouldFail: verdict === "produced"
            ? `TABLE 1's "${k}" row shows a NON-ZERO edge count for this population — i.e. this corpus DOES exercise the construct, so "measured zero" is false for it`
            : `the grammar or the analyzer carries a construct that composes ${k} — the inexpressibility claim is then false, not merely unproven`,
        },
      },
    }
  }
}

// ── merge into the declaration, preserving everything already there ──────────────────────────
const decl = JSON.parse(readFileSync(DECL, "utf8"))
decl.causeRulings = decl.causeRulings ?? {}
decl.causeRulings.__byKind = out

if (DRY) {
  console.log(`[dry-run] would write ${KINDS.length} kinds into ${DECL}`)
  for (const k of KINDS) console.log(`  ${k.padEnd(13)} ${String(block[k].count).padStart(9)}${block[k].count === 0 ? "  (zero: " + zeroVerdict.get(k) + ")" : ""}`)
  process.exit(0)
}
writeFileSync(DECL, JSON.stringify(decl, null, 2) + "\n")
console.log(`wrote ${KINDS.length} kinds into ${DECL}`)
console.log(`population: ${popStr}`)
for (const k of KINDS) console.log(`  ${k.padEnd(13)} ${String(block[k].count).padStart(9)}${block[k].count === 0 ? "  (zero: " + zeroVerdict.get(k) + ")" : ""}`)
