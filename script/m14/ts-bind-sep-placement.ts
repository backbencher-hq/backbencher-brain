/**
 * ts-bind-sep-placement — WHERE do the rows carrying `BINDING_SEP` sit, and is any of them in the
 * clause-3 residual?
 *
 * ## Why this is a script and not an inference
 *
 * `ts-wall-split.ts` reports `nullByteTargets = 29,636`. The cause totals matched the split exactly,
 * which strongly SUGGESTS those rows are inside `extClaim` rather than inside the walls — but a
 * suggestion is not a measurement, and the error it would hide is not small: if 29,636 of a 185,071
 * residual were rows that can never resolve by construction, then ~16% of the price would be
 * counting verified-by-construction edges as unfixed work. That is R143's 320,579 mistake in a
 * different costume, so the question gets three lines of code and a count, not an argument.
 *
 * ## What a `BINDING_SEP` row IS, and why it cannot resolve
 *
 * A target spelled `<callable>\0<binding>` is the family's LOCAL-BINDING spelling
 * (`real-typescript-analyzer.ts applyLocalBindingSpellings`). The family publishes no locals, so no
 * declaration in any key space carries that spelling — `verifyBindingClaim` reads the separator out of
 * the target itself and returns `bindingVerified` WITHOUT consulting the project. **The row is
 * verified by construction; no project could ever answer it.** So its bucket decides everything:
 * in `extClaim` it is correctly excluded from the residual and the price stands; in the walls it is a
 * gap that is not a gap and needs its own cause.
 *
 * Usage: npx tsx script/m14/ts-bind-sep-placement.ts <arm-log> [--json]
 * Exit: 0 measured · 2 usage · 3 control failed (no dump rows)
 */
import { createReadStream } from "node:fs"
import { createInterface } from "node:readline"

const FILE = process.argv.slice(2).find((a) => !a.startsWith("--"))
const JSON_OUT = process.argv.includes("--json")
if (!FILE) {
  console.error("usage: npx tsx script/m14/ts-bind-sep-placement.ts <gate-log-with-dump> [--json]")
  process.exit(2)
}

// THE SAME TWO VOCABULARIES `ts-wall-split.ts` uses, kept as literals with the gate's own
// definitions so a reader can check that "external" was not widened to make a number pretty.
const EXTERNAL_OUTCOMES = new Set(["externalVerified", "externalUnverified", "externalRefuted"])
const BINDING_OUTCOMES = new Set(["bindingVerified", "bindingUnverified", "bindingRefuted"])
const AMBIGUOUS_OUTCOMES = new Set(["ambBoth", "ambDeclOnly"])

type Bucket = "extClaim" | "bindClaim" | "ambiguous" | "WALL"
const byBucket = new Map<Bucket, number>()
const byOutcome = new Map<string, number>()
const wallSamples: string[] = []
let total = 0
let wallRows = 0
let dumpRows = 0

const rl = createInterface({ input: createReadStream(FILE, "utf8"), crlfDelay: Infinity })
for await (const raw of rl) {
  if (!raw.startsWith("DUMP\t")) continue
  const f = raw.split("\t")
  if (f[1] === "BOUND") continue
  if (f.length < 13) continue
  dumpRows++
  const target = f[3]
  if (target.includes("\u0000")) {
    total++
    const outcome = f[2]
    byOutcome.set(outcome, (byOutcome.get(outcome) ?? 0) + 1)
    let b: Bucket
    if (EXTERNAL_OUTCOMES.has(outcome)) b = "extClaim"
    else if (BINDING_OUTCOMES.has(outcome)) b = "bindClaim"
    else if (AMBIGUOUS_OUTCOMES.has(outcome)) b = "ambiguous"
    else { b = "WALL"; if (wallSamples.length < 10) wallSamples.push(`${f[1]} ${outcome} ${JSON.stringify(target)}`) }
    byBucket.set(b, (byBucket.get(b) ?? 0) + 1)
  }
  // the residual population, counted the same way the split counts it
  if (!EXTERNAL_OUTCOMES.has(f[2]) && !BINDING_OUTCOMES.has(f[2])) wallRows++
}

if (dumpRows === 0) { console.error("no DUMP rows found"); process.exit(3) }
if (total === 0) {
  console.error("CONTROL FAILED: not one target in this dump carries BINDING_SEP.")
  console.error("  A zero here would mean the analyzer stopped spelling local bindings, which is a")
  console.error("  different defect than 'they are all in the excluded bucket' — so it is REFUSED.")
  process.exit(3)
}

if (JSON_OUT) {
  console.log(JSON.stringify({
    dumpRows, wallRows, totals: { bindSepTargets: total, inWalls: byBucket.get("WALL") ?? 0 },
    byBucket: Object.fromEntries(byBucket), byOutcome: Object.fromEntries(byOutcome), wallSamples,
  }, null, 1))
  process.exit(0)
}

const n = (x: number) => x.toLocaleString("en-US")
console.log("")
console.log(`BINDING-SEP TARGET PLACEMENT — ${n(total)} row(s) carrying the local-binding separator`)
console.log(`  (dump population ${n(dumpRows)} rows; ${n(wallRows)} of them are in the clause-3 residual)`)
console.log("")
for (const b of ["extClaim", "bindClaim", "ambiguous", "WALL"] as Bucket[]) {
  const c = byBucket.get(b) ?? 0
  const label = b === "WALL" ? "WALL  <- the clause-3 residual" : b
  console.log(`  ${label.padEnd(34)}${n(c).padStart(9)}`)
}
console.log("")
console.log("  by outcome:")
for (const [o, c] of [...byOutcome].sort((a, b) => b[1] - a[1])) console.log(`    ${o.padEnd(20)}${n(c).padStart(9)}`)
console.log("")
const inWalls = byBucket.get("WALL") ?? 0
if (inWalls === 0) {
  console.log("VERDICT: every binding-spelled row is INSIDE the excluded buckets. Not one sits in the")
  console.log("  residual, so the price over the residual stands exactly as written and no cause is owed")
  console.log("  to this class. A row verified BY CONSTRUCTION (no project can answer its spelling) is")
  console.log("  correctly outside a gap measurement, and it is outside it here.")
} else {
  console.log(`VERDICT: ${n(inWalls)} binding-spelled row(s) ARE inside the clause-3 residual.`)
  console.log("  That is a class that can never resolve by construction sitting inside a gap count, and")
  console.log("  it needs its own cause with its own count — it may not be absorbed into nothingAnywhere.")
  for (const s of wallSamples) console.log(`    sample: ${s}`)
}
