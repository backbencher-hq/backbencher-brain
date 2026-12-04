#!/usr/bin/env node
/**
 * kind-block.mjs — DERIVE a lane's clause-6 per-kind block FROM A COMMITTED WHOLE-POPULATION LOG.
 *
 * WHY. Clause 6 asks each lane to state, per syntactic kind, either a real `count` or a
 * `notExpressible` ruling. Every lane so far has HAND-WRITTEN those counts, and hand-written counts
 * are where this programme's numbers have gone wrong: five magnitudes too high, two too LOW, and the
 * two too-low ones each CLEARED work that was not done. The gate already prints the per-kind edges in
 * TABLE 1; this reads them from the log instead of asking a human to copy them.
 *
 * WHAT IT DOES, and the one thing it deliberately does NOT:
 *   edges > 0   -> emits { count, source: <log>, population, falsifier }
 *   edges == 0  -> emits { count: 0, decision: "UNRESOLVED" } and STOPS, because the tool cannot know
 *                  whether a zero means "produced by the analyzer, never exercised by this corpus" or
 *                  "this language cannot say it". That distinction needs a REASON and a grammar fact,
 *                  and a script that guessed it would be manufacturing the very claim clause 6 tests.
 *
 * ⚠ THE POPULATION RULE. A count is only valid for the population it was measured over. This reads the
 * log's OWN `population:` line and REFUSES if it cannot find one, rather than emitting a count with no
 * population — an unlabelled count is exactly what clause 3 rejects.
 *
 * Usage: node script/m14/kind-block.mjs <gate-log> [--json]
 */
import { readFileSync } from "node:fs"

const KINDS = ["calls", "imports", "extends", "implements", "uses", "references", "contains",
               "instantiates", "overrides", "exports", "decorates", "renders", "mixes_in", "part_of"]
const JSON_MODE = process.argv.includes("--json")
const logPath = process.argv.slice(2).find((a) => !a.startsWith("--"))
if (!logPath) { console.error("usage: kind-block.mjs <gate-log> [--json]"); process.exit(2) }

const raw = readFileSync(logPath, "utf8").replace(/\0/g, "")
const lines = raw.split("\n")

// THE MEASURING CONDITION MUST TRAVEL WITH THE NUMBER. Without a population line the counts below
// belong to no population and clause 3 would (correctly) refuse them.
const popLine = lines.find((l) => l.trim().startsWith("population:"))
if (!popLine) {
  console.error(`REFUSED (1): ${logPath} carries no "population:" line — a count with no population is not a measurement`)
  process.exit(1)
}
const popStr = popLine.trim().replace(/^population:\s*/, "")

// THE MEASURING CONDITION'S OTHER HALF: a degraded run is not a measurement (the standing rule).
const degMatch = raw.match(/degraded \(regex fallback\): (\d+)/)
if (!degMatch) {
  console.error(`REFUSED (2): ${logPath} carries no "degraded (regex fallback):" line — UNKNOWN is not clean`)
  process.exit(2)
}
if (Number(degMatch[1]) > 0) {
  console.error(`REFUSED (3): this log reports degraded (regex fallback): ${degMatch[1]} — a degraded run cannot source a ruling`)
  process.exit(3)
}
const failedMatch = raw.match(/parse failures: (\d+)/)
if (failedMatch && Number(failedMatch[1]) > 0) {
  console.error(`REFUSED (4): this log reports ${failedMatch[1]} parse failure(s) — a failed run cannot source a ruling`)
  process.exit(4)
}

// ★ TABLE 1 ONLY, AND THAT IS A CORRECTION FOUND BY RUNNING IT ON THE REAL css LOG.
//
// My first version scanned every line for a `<kind> <n>` row and REFUSED when a kind appeared twice.
// On `validation/m14/measurements/css-arm-r100.txt` it refused with `kind "calls" appears twice` —
// and that refusal was CORRECT about the file and WRONG about the meaning: a gate log carries **TWO**
// per-kind tables,
//   TABLE 1 — PER PROJECT, the scope production resolves in       <- the verdict's own scope
//   TABLE 2 — PER CORPUS (one pooled key space; NOT the verdict…)  <- a DIAGNOSTIC, different meaning
// so the same kind legitimately appears twice and the second is not a duplicate at all. Counting
// TABLE 2's rows would have sourced clause 6 from a table the gate explicitly says is not the verdict.
//
// ⇒ Parse TABLE 1's section only: from its "TABLE 1" header to the next "TABLE" header or EOF. If the
// header is absent the log is REFUSED, because then there is no way to know which table was read.
const t1Start = lines.findIndex((l) => /^TABLE 1\b/.test(l.trim()))
if (t1Start < 0) {
  console.error(`REFUSED (5): ${logPath} carries no "TABLE 1" header — refusing to guess which per-kind table to read`)
  process.exit(5)
}
let t1End = lines.findIndex((l, i) => i > t1Start && /^TABLE \d/.test(l.trim()))
if (t1End < 0) t1End = lines.length
const t1Lines = lines.slice(t1Start, t1End)

const perKind = new Map()
for (const l of t1Lines) {
  const m = l.trim().match(/^([a-z_]+)\s+([\d,]+)\s+/)
  if (!m) continue
  if (!KINDS.includes(m[1])) continue
  if (perKind.has(m[1])) {
    console.error(`REFUSED (5): kind "${m[1]}" appears twice INSIDE TABLE 1 — that is a parsing defect, not a duplicate table`)
    process.exit(5)
  }
  perKind.set(m[1], Number(m[2].replace(/,/g, "")))
}
const missing = KINDS.filter((k) => !perKind.has(k))
if (missing.length > 0) {
  console.error(`REFUSED (6): TABLE 1 in this log has no row for: ${missing.join(", ")} — every kind must be present`)
  process.exit(6)
}

const block = {}
const unresolved = []
for (const k of KINDS) {
  const n = perKind.get(k)
  if (n > 0) {
    block[k] = {
      count: n,
      population: popStr,
      source: logPath,
      falsifier: {
        run: `npx tsx script/m14/incoming-gate.ts <lang> <ext> 0   # reads ${logPath}`,
        wouldFail: `TABLE 1's "${k}" row reports a different edge count for this population`,
      },
    }
  } else {
    // MEASURED ZERO IS A MEASUREMENT; WHICH ZERO IT IS, IS NOT THIS TOOL'S CALL.
    block[k] = { count: 0, population: popStr, source: logPath, decision: "UNRESOLVED",
                 why: "edges = 0. Decide: produced-but-unexercised (keep count 0) or notExpressible (replace with expressibility{verdict,reason,falsifier}). This tool will not guess." }
    unresolved.push(k)
  }
}

if (JSON_MODE) {
  console.log(JSON.stringify(block, null, 2))
} else {
  console.log(`population: ${popStr}`)
  console.log(`from      : ${logPath}   (degraded 0, failed 0)`)
  console.log("")
  for (const k of KINDS) {
    const n = perKind.get(k)
    console.log(`  ${k.padEnd(13)} ${String(n).padStart(10)}${n === 0 ? "   <- NEEDS A DECISION" : ""}`)
  }
  console.log(`\n${KINDS.length - unresolved.length} of ${KINDS.length} kinds carry a real count.`)
  console.log(`NEEDS A DECISION (measured zero): ${unresolved.join(", ") || "none"}`)
}
process.exit(0)
