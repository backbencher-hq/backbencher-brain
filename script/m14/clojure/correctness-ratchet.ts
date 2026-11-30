/**
 * correctness-ratchet — THE LANE'S CORRECTNESS COUNTS, AS A GATE RATHER THAN A TABLE.
 *
 * WHY THIS EXISTS. The incoming gate answers "was a declaration found"; it says so itself: a PASS is
 * "resolution only. It does NOT say the edges point at the RIGHT declaration." The two instruments
 * below answer that question, and until this file existed their output was a TABLE a human had to
 * read: a later change could double the wrong-bound rows and every existing gate would stay green.
 *
 * A RATCHET, NOT A TARGET. The numbers are allowed to go DOWN and are refused when they go UP: a fix
 * lowers the counts and the new lower counts are written back by `--update`; a regression fails with
 * the class that moved. This is the only shape that works for a measure nobody has driven to zero.
 *
 * Run:
 *   BB_CORPUS_ROOT=… bun run script/m14/clojure/correctness-ratchet.ts            # check
 *   BB_CORPUS_ROOT=… bun run script/m14/clojure/correctness-ratchet.ts --update   # re-baseline
 */
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, "..", "..", "..")
const THRESHOLDS = join(ROOT, "validation/m14/measurements/clojure-correctness-thresholds.json")
const WRONG = join(ROOT, "validation/m14/measurements/clojure-false-resolution-census.json")
const AUDIT = join(ROOT, "validation/m14/measurements/clojure-edge-truth-audit.json")

const update = process.argv.includes("--update")

const run = (script: string) => {
  try {
    execFileSync("bun", ["run", script], {
      cwd: ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
      env: { ...process.env, BB_CORPUS_ROOT: process.env.BB_CORPUS_ROOT ?? "" },
    })
  } catch (e: any) {
    // a nonzero exit is the script's own verdict, not this gate's: the JSON is written either way
    const out = String(e?.stdout ?? "") + String(e?.stderr ?? "")
    if (!out.includes("JSON:")) {
      console.error(`THE INSTRUMENT DID NOT RUN: ${script}\n${out.slice(-2000)}`)
      process.exit(2)
    }
  }
}

if (!existsSync(WRONG) || update) run("script/m14/clojure/false-resolution-census.ts")
if (!existsSync(AUDIT) || update) run("script/m14/clojure/edge-truth-audit.ts")

const wrong = JSON.parse(readFileSync(WRONG, "utf8"))
const audit = JSON.parse(readFileSync(AUDIT, "utf8"))

const measured = {
  generatedFrom: {
    analyzerSha256: wrong.generatedFrom?.analyzerSha256 ?? audit.generatedFrom?.analyzerSha256,
    corpusRoot: wrong.generatedFrom?.corpusRoot,
  },
  population: wrong.population,
  wrongBound: {
    total: wrong.wrongTotal,
    byType: Object.fromEntries(Object.entries<any>(wrong.perType).filter(([, v]) => v.WRONG > 0).map(([t, v]) => [t, v.WRONG])),
  },
  auditedViolations: {
    total: audit.totalViolations,
    byCheck: audit.violations,
    undecidablePerFile: audit.notViolations,
  },
}

if (!existsSync(THRESHOLDS) || update) {
  writeFileSync(THRESHOLDS, JSON.stringify({ ...measured, ratchet: "a later run may go DOWN; going UP fails" }, null, 2) + "\n")
  console.log(`BASELINE WRITTEN — ${THRESHOLDS}`)
  console.log(`  wrong-bound ${measured.wrongBound.total} · audited violations ${measured.auditedViolations.total} (+${measured.auditedViolations.undecidablePerFile} undecidable)`)
  process.exit(0)
}

const base = JSON.parse(readFileSync(THRESHOLDS, "utf8"))
const failures: string[] = []
const fmt = (n: number, b: number) => `${n} (baseline ${b}, ${n === b ? "same" : n < b ? `DOWN ${b - n}` : `UP ${n - b}`})`

if (measured.wrongBound.total > base.wrongBound.total) {
  failures.push(`wrong-bound rows ${fmt(measured.wrongBound.total, base.wrongBound.total)}`)
}
if (measured.auditedViolations.total > base.auditedViolations.total) {
  failures.push(`audited violations ${fmt(measured.auditedViolations.total, base.auditedViolations.total)}`)
}
for (const [t, n] of Object.entries<number>(measured.wrongBound.byType)) {
  const b = base.wrongBound.byType?.[t] ?? 0
  if (n > b) failures.push(`wrong-bound ${t} ${fmt(n, b)}`)
}
for (const [k, n] of Object.entries<number>(measured.auditedViolations.byCheck)) {
  if (k.endsWith("-candidate") || k.endsWith("-foreign") || k.endsWith("-nil-type")) continue
  const b = base.auditedViolations.byCheck?.[k] ?? 0
  if (n > b) failures.push(`audited ${k} ${fmt(n, b)}`)
}

console.log("CLOJURE CORRECTNESS RATCHET — does a resolved row point at the RIGHT declaration?")
console.log("")
console.log(`  wrong-bound rows      ${fmt(measured.wrongBound.total, base.wrongBound.total)}   ${JSON.stringify(measured.wrongBound.byType)}`)
console.log(`  audited violations    ${fmt(measured.auditedViolations.total, base.auditedViolations.total)}   (+${measured.auditedViolations.undecidablePerFile} undecidable per file, not charged)`)
console.log("")
if (failures.length > 0) {
  console.error("FAIL — a correctness class moved UP since the baseline:")
  for (const f of failures) console.error(`  ${f}`)
  console.error("\nA regression here is a WRONG EDGE, which the incoming gate cannot see. Fix it, or re-baseline ONLY with a reason.")
  process.exit(1)
}
console.log("PASS — no correctness class moved up. (Equal is a pass; down is a pass; these are ratchets.)")
