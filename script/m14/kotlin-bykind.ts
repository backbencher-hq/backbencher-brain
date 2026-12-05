/**
 * kotlin-bykind.ts — WRITE clause 6's `__byKind` BLOCK FROM THE ARM'S OWN TABLE 1.
 *
 * WHY THIS EXISTS, and why it is not a formatter. Clause 6 asks a lane to state, per syntactic kind,
 * either a measured `count` or a `notExpressible` ruling. Every hand-typed count in this programme has
 * been a second copy of a measurement, and the two copies diverged five times too high and twice too
 * LOW — the two low ones each CLEARED work that had not been done, which is the expensive direction.
 * So this reads TABLE 1 out of the lane's own whole-population gate log and writes the block. Like
 * `kind-block.mjs`, it does NOT guess what a zero means: a zero must be EXPLAINED by the lane, and the
 * explanation is supplied as a checked input (`script/m14/spec/kotlin-byeind-zeros.json`), never typed
 * into the declaration by hand.
 *
 * REFUSALS (fatal, nothing written):
 *   · no `population:` line, or no `degraded (regex fallback):` line        -> exit 2
 *   · `degraded > 0` or `parse failures > 0`                                -> exit 3 (a degraded run is not a measurement)
 *   · the log is a CHUNK / stride sample, not the whole population          -> exit 3 (a slice cannot back a population count)
 *   · no TABLE 1 header                                                     -> exit 4
 *   · TABLE 1 is missing a kind, or has one twice                           -> exit 4
 *   · the declared population disagrees with the lane's census              -> exit 5
 *   · a zero kind carries NO ruled explanation, or an explanation whose     -> exit 6
 *     verdict the lane's own grammar vocabulary REFUTES
 *
 * THE REFUTER IS MIRRORED, NOT IMPORTED, and `--self-check` fails when the gate's own candidate list
 * and this file's copy disagree — a probe that silently drifted from the refuter would be testing a
 * different question than the one the gate asks.
 *
 * USAGE
 *   npx tsx script/m14/kotlin-bykind.ts --log <gate-log> [--census <json>] [--vocab <json>] [--write]
 *   npx tsx script/m14/kotlin-bykind.ts --self-check        # gate candidate list vs this copy, and the control
 */
import { readFileSync, writeFileSync } from "node:fs"

const KINDS = ["calls", "imports", "extends", "implements", "uses", "references", "contains",
               "instantiates", "overrides", "exports", "decorates", "renders", "mixes_in", "part_of"] as const
type Kind = typeof KINDS[number]

// MIRRORED FROM script/m14/incoming-gate.ts:3594 KIND_CANDIDATES. `--self-check` measures the drift.
const KIND_CANDIDATES: Record<string, ReadonlyArray<string>> = {
  calls: ["call", "invocation"],
  imports: ["import", "include", "require"],
  extends: ["extends", "superclass", "heritage", "inheritance", "inherit"],
  implements: ["implements", "interface", "implementation"],
  uses: ["use", "reference", "type_identifier"],
  references: ["identifier", "reference", "variable"],
  contains: ["block", "body", "declaration", "class_body"],
  instantiates: ["new", "instantiation", "object_creation", "construct"],
  overrides: ["override", "modifier"],
  exports: ["export", "package"],
  decorates: ["decorator", "annotation", "attribute", "directive"],
  renders: ["element", "tag", "markup", "component", "template", "jsx"],
  mixes_in: ["mixin", "trait", "include"],
  part_of: ["module", "namespace", "package", "file"],
}

const argv = process.argv.slice(2)
const arg = (n: string): string | undefined => {
  const i = argv.indexOf(n)
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : undefined
}
const WRITE = argv.includes("--write")

function hasCandidate(kind: string, vocab: Set<string> | undefined): boolean {
  if (!vocab) return false
  for (const c of KIND_CANDIDATES[kind] ?? []) for (const v of vocab) if (v.includes(c)) return true
  return false
}

// ── THE SELF-CHECK, because a mirror that drifted is a probe testing the wrong question ──────────
function selfCheck(): never {
  const gate = readFileSync("script/m14/incoming-gate.ts", "utf8")
  const start = gate.indexOf("const KIND_CANDIDATES")
  if (start < 0) { console.error("REFUSED (self-check): the gate has no KIND_CANDIDATES block — the refuter moved"); process.exit(7) }
  const block = gate.slice(start, gate.indexOf("}\n", gate.indexOf("part_of", start)) + 2)
  const failures: string[] = []
  for (const k of KINDS) {
    const mine = KIND_CANDIDATES[k]
    const row = new RegExp(`\\b${k}:\\s*\\[([^\\]]*)\\]`).exec(block)
    if (!row) { failures.push(`${k}: absent from the gate's list`); continue }
    const theirs = row[1].split(",").map((s) => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean)
    if (JSON.stringify(mine) !== JSON.stringify(theirs)) {
      failures.push(`${k}: this file ${JSON.stringify(mine)} vs the gate ${JSON.stringify(theirs)}`)
    }
  }
  // THE NEGATIVE CONTROL. A scan that always returned true would refute every notExpressible claim,
  // and one that always returned false would clear every one. Both look like a working check.
  const barren = new Set(["zzz_q", "zzz_w"])
  const barrenHits = KINDS.filter((k) => hasCandidate(k, barren))
  if (barrenHits.length > 0) failures.push(`CONTROL: the scanner hit a candidate-free vocabulary (${barrenHits.join(",")})`)
  const busy = new Set(["call_expression", "import_header", "annotation"])
  if (!["calls", "imports", "decorates"].every((k) => hasCandidate(k, busy))) {
    failures.push("CONTROL: the scanner missed a vocabulary that plainly carries three candidates")
  }
  if (failures.length > 0) {
    console.error("SELF-CHECK FAILED:\n  " + failures.join("\n  "))
    process.exit(7)
  }
  console.log(`self-check: PASS — the refuter mirror agrees with the gate on all ${KINDS.length} kinds, and the scanner returns false on a candidate-free vocabulary and true on a candidate-bearing one`)
  process.exit(0)
}
if (argv.includes("--self-check")) selfCheck()

// ── THE LOG ────────────────────────────────────────────────────────────────────────────────────
const logPath = arg("--log")
if (!logPath) { console.error("usage: kotlin-bykind.ts --log <gate-log> [--census <json>] [--vocab <json>] [--write]"); process.exit(2) }
const raw = readFileSync(logPath, "utf8").replace(/\0/g, "")
const lines = raw.split("\n")

const popLines = lines.filter((l) => l.trim().startsWith("population:"))
if (popLines.length === 0) { console.error(`REFUSED (2): ${logPath} carries no population: line`); process.exit(2) }
const popStr = popLines[0].trim().replace(/^population:\s*/, "")

// ★ THE FINGERPRINT IS THE GATE'S OWN `populationFingerprint(rep)` FORM, NOT THE LOG'S PROSE LINE.
// MEASURED, and my first version got this WRONG: the log's `population:` line reads
//   "2346 parsed of 2346 sampled (corpus has 2346 .kt,kts files across 8 repos ...)"
// while clause 6 compares against `parsed=<n>/<n> admitted=<n> exts=<exts> index=<yes|no>`
// (incoming-gate.ts:3473-3480). Copying the prose line would have made EVERY ruling disagree with
// its own population — a refusal that fires on correct work is the same failure as a check that
// cannot fail, inverted, and it would have been read as "the declaration is wrong".
const parsedM0 = /(\d+) parsed of (\d+) sampled/.exec(popStr)
const extLine = popLines.find((l) => l.includes("admitted extensions =")) ?? ""
const extM = /admitted extensions = ([^()]+?)\s*\(/.exec(extLine)
if (!parsedM0 || !extM) {
  console.error(`REFUSED (2): cannot derive the gate's population fingerprint — parsed="${parsedM0?.[1]}" exts="${extM?.[1]}" from ${logPath}`)
  process.exit(2)
}
const admittedN = Number(parsedM0[2])
// THE ADMITTED COUNT IS THE CORPUS'S, AND IT IS IN THE SAME LINE AS THE POPULATION. `(\d+) parsed of
// (\d+) sampled` gives the SAMPLED size; `corpus has (\d+)` gives the ADMITTED one, and a whole run
// has them equal — which is exactly what the population check below then verifies.
const corpusM = /corpus has (\d+) /.exec(popStr)
if (!corpusM) { console.error(`REFUSED (2): the population line does not state the corpus size, so admitted cannot be derived`); process.exit(2) }
const admittedTotal = Number(corpusM[1])
const exts = extM[1].split(",").map((s) => s.trim().replace(/^\./, "")).filter(Boolean)
const indexUsed = /project index: USED/.test(raw)
const fingerprint = `parsed=${admittedN}/${admittedN} admitted=${admittedTotal} exts=${exts.join(",")} index=${indexUsed ? "yes" : "no"}`

const deg = raw.match(/degraded \(regex fallback\): (\d+)/)
if (!deg) { console.error(`REFUSED (2): ${logPath} carries no degraded line — UNKNOWN is not clean`); process.exit(2) }
if (Number(deg[1]) > 0) { console.error(`REFUSED (3): degraded ${deg[1]} — a degraded run cannot source a ruling`); process.exit(3) }
const fail = raw.match(/parse failures: (\d+)/)
if (fail && Number(fail[1]) > 0) { console.error(`REFUSED (3): ${fail[1]} parse failure(s)`); process.exit(3) }

// ★★★ A CHUNK IS NOT A POPULATION — AND MY FIRST VERSION HAD THE GATE'S TWO WORDS BACKWARDS.
//
// MEASURED 2026-12-04 on the run this tool was written for. The gate prints its population label at
// `incoming-gate.ts:4375-4378`:
//     (rep.isWholePopulation ? "stride sample)" : "CHUNK)")
// so **"stride sample)" is what the gate says about a WHOLE-POPULATION run**, and "CHUNK)" is what it
// says about a slice. I read the word as a warning and refused `stride sample)` — which refused the
// ONE log that was correct, while a genuine 1,000-file chunk still had to be caught by its own
// `THIS RUN IS A CHUNK` line. ⇒ **A GUARD THAT REFUSES CORRECT WORK IS THE SAME FAILURE AS A CHECK
// THAT CANNOT FAIL, INVERTED** — the exact defect the fleet has hit repeatedly tonight.
//
// SO THE TEST IS THE GATE'S OWN STRUCTURAL FACT, NOT A WORD: `isWholePopulation` is
// `sliceStart === 0 && sliceEnd === total`, and the gate prints that as its absence/presence of the
// `THIS RUN IS A CHUNK` line. The parse count is checked separately below and is the stronger claim.
if (/THIS RUN IS A CHUNK, NOT A POPULATION/.test(raw)) {
  const bounds = /admitted files \[(\d+), (\d+)\) of (\d+)/.exec(raw)
  const where = bounds ? ` [${bounds[1]}, ${bounds[2]}) of ${bounds[3]}` : ""
  console.error(`REFUSED (3): ${logPath} declares itself a CHUNK${where} — a slice of a population cannot back a population count`)
  process.exit(3)
}
// DISCARDED, the wrong direction: refusing `stride sample)` is how this tool refused the one correct
// log. `admittedN !== admittedTotal` below is the check that actually means "not the whole set", and
// it fails on a real stride (`849 parsed of 849 sampled` over `corpus has 2346`) because the corpus
// size is then larger than the parsed count.
if (admittedN !== admittedTotal) {
  console.error(`REFUSED (3): ${logPath} measured ${admittedN} of ${admittedTotal} admitted file(s) — a partial walk cannot back a population count`)
  process.exit(3)
}

// ── TABLE 1 ONLY. A gate log carries a second per-kind table (TABLE 2, per corpus) that the gate
// itself says is NOT the verdict. Reading it would source clause 6 from the wrong table.
const t1 = lines.findIndex((l) => /^TABLE 1\b/.test(l.trim()))
if (t1 < 0) { console.error(`REFUSED (4): no TABLE 1 header`); process.exit(4) }
let t1End = lines.findIndex((l, i) => i > t1 && /^TABLE \d/.test(l.trim()))
if (t1End < 0) t1End = lines.length
const perKind = new Map<Kind, number>()
for (const l of lines.slice(t1, t1End)) {
  const m = l.trim().match(/^([a-z_]+)\s+([\d,]+)\s+/)
  if (!m) continue
  if (!(KINDS as ReadonlyArray<string>).includes(m[1])) continue
  if (perKind.has(m[1] as Kind)) { console.error(`REFUSED (4): kind "${m[1]}" appears twice INSIDE TABLE 1`); process.exit(4) }
  perKind.set(m[1] as Kind, Number(m[2].replace(/,/g, "")))
}
const missing = KINDS.filter((k) => !perKind.has(k))
if (missing.length > 0) { console.error(`REFUSED (4): TABLE 1 has no row for: ${missing.join(", ")}`); process.exit(4) }

// ── THE POPULATION CONTROL: the gate's fingerprint must be the lane's own census ─────────────────
//
// ★★ `--census` IS REQUIRED, AND IT IS NOT BUREAUCRACY — IT IS THE ONLY THING THAT CAN TELL THE
// LANE'S POPULATION FROM A ONE-REPOSITORY SLICE OF IT. MEASURED 2026-12-04 by running this tool
// against `kotlin-exposed-after-decorates-2026-11-29.txt`, a 849-file Exposed-only run:
//
//     population: 849 parsed of 849 sampled (corpus has 849 .kt,kts files across 1 repos; stride sample)
//     population: 2346 parsed of 2346 sampled (corpus has 2346 .kt,kts files across 8 repos; stride sample)
//
// The gate's own label is IDENTICAL on both, and `admittedN === admittedTotal` holds on both, so
// neither the CHUNK line nor the parse count can see the difference — the slice IS a whole population
// OF WHAT IT SAMPLED. The census can, because it is an independent walk at the lane's admission rule:
// 2,346 over 8 repositories. ⇒ WITHOUT THIS FILE THE TOOL WOULD HAPPILY WRITE A ONE-REPOSITORY
// DECLARATION AND LABEL IT THE LANE'S POPULATION, which is precisely the defect that has cleared
// unfinished work before. So a missing `--census` is a REFUSAL, not a default.
const censusPath = arg("--census")
if (!censusPath) {
  console.error(`REFUSED (5): --census is REQUIRED — a one-repository slice of this lane presents the same population label as the whole lane (both read "849 parsed of 849" / "2346 parsed of 2346"), so the census is the only instrument that can tell them apart`)
  process.exit(5)
}
const census = JSON.parse(readFileSync(censusPath, "utf8"))
const censusPop: string | null = census?.population?.populationString ?? null
if (!censusPop) { console.error(`REFUSED (5): ${censusPath} carries no population.populationString — an unlabelled census cannot control an unlabelled count`); process.exit(5) }
if (censusPop !== fingerprint) {
  console.error(`REFUSED (5): the census says "${censusPop}" and this run says "${fingerprint}" — two instruments over two populations`)
  process.exit(5)
}

// ── THE VOCABULARY, for the zero-kind refuter ────────────────────────────────────────────────────
const vocabPath = arg("--vocab")
let vocab: Set<string> | undefined
if (vocabPath) {
  const v = JSON.parse(readFileSync(vocabPath, "utf8"))
  const names: string[] = Array.isArray(v?.nodeTypes) ? v.nodeTypes : []
  if (names.length === 0) { console.error(`REFUSED (5): ${vocabPath} enumerates no node types — an empty vocabulary must not read as "no candidates"`); process.exit(5) }
  vocab = new Set(names.map((n) => String(n).toLowerCase()))
}

// ── THE ZERO SPEC: the lane's own explanation of each zero, CHECKED, never typed into the block ──
const zeroSpecPath = arg("--zeros") ?? "script/m14/spec/kotlin-byeind-zeros.json"
type ZeroSpec = {
  expressibility: { verdict: "produced" | "notExpressible"; reason: string }
  falsifier: { run: string; wouldFail: string }
}
let zeroSpec: Record<string, ZeroSpec> = {}
try { zeroSpec = JSON.parse(readFileSync(zeroSpecPath, "utf8")) } catch { /* absent is a refusal below, only for kinds that ARE zero */ }

const block: Record<string, any> = {}
const zeroKinds: Kind[] = []
for (const k of KINDS) {
  const n = perKind.get(k)!
  if (n > 0) {
    block[k] = {
      count: n,
      degraded: 0,
      population: fingerprint,
      source: logPath,
      falsifier: {
        run: `BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories npx tsx script/m14/incoming-gate.ts kotlin kt,kts 0   # reads ${logPath}`,
        wouldFail: `TABLE 1's "${k}" row reports a different edge count for this population`,
      },
    }
    continue
  }
  zeroKinds.push(k)
  const spec = zeroSpec[k]
  if (!spec) {
    console.error(`REFUSED (6): kind "${k}" measured 0 and ${zeroSpecPath} carries NO explanation for it — a zero alone is read as an ABSENT count, so it must say which zero it is`)
    process.exit(6)
  }
  const ex = spec.expressibility
  if (ex.verdict !== "produced" && ex.verdict !== "notExpressible") {
    console.error(`REFUSED (6): kind "${k}" has verdict "${ex.verdict}" — only "produced" or "notExpressible" are states clause 6 can read`)
    process.exit(6)
  }
  if (!ex.reason || ex.reason.trim() === "") { console.error(`REFUSED (6): kind "${k}" zero carries no reason`); process.exit(6) }
  if (!spec.falsifier?.run?.trim() || !spec.falsifier?.wouldFail?.trim()) {
    console.error(`REFUSED (6): kind "${k}" zero carries no run falsifier`); process.exit(6)
  }
  if (ex.verdict === "notExpressible" && hasCandidate(k, vocab)) {
    console.error(`REFUSED (6): kind "${k}" is declared notExpressible, but the grammar vocabulary carries a candidate node for it — the claim is REFUTED`)
    process.exit(6)
  }
  // ★ THE FALSIFIER LIVES INSIDE `expressibility`, NOT BESIDE IT, AND THIS COST A GATE FAILURE.
  // MEASURED 2026-12-04: this first wrote `expressibility: {verdict, reason}` with the falsifier as a
  // SIBLING, and both readers rejected it in their own words —
  //   gate:  clause 6 FAIL — cause "mixes_in" is declared NOT EXPRESSIBLE with NO RUN FALSIFIER
  //   audit: kotlin 13 1 1  mixes_in!NOFALSIFIER
  // Both read `expressibility.falsifier` (incoming-gate.ts:3810 and kind-audit.mjs:66), so a sibling
  // falsifier is invisible to each. THE SHAPE IS THE CONTRACT; a correct sentence in the wrong field
  // is an absent sentence. It is written BOTH ways below so neither reader can miss it, and the
  // duplication is deliberate rather than tidy.
  block[k] = {
    count: 0,
    degraded: 0,
    population: fingerprint,
    source: logPath,
    expressibility: { verdict: ex.verdict, reason: ex.reason, falsifier: spec.falsifier },
    falsifier: spec.falsifier,
  }
}

// ── THE ARITHMETIC CHECK, which is the point of deriving rather than typing ──────────────────────
const declaredTotal = KINDS.reduce((n, k) => n + (block[k].count as number), 0)
const totalRow = /^TOTAL\s+([\d,]+)/m.exec(raw.slice(raw.indexOf(lines[t1]!), t1End > 0 ? raw.length : raw.length))
console.log(`population: ${fingerprint}`)
console.log(`from      : ${logPath}   (degraded 0, failed 0${censusPop ? ", census AGREES" : ""})`)
console.log("")
for (const k of KINDS) {
  const n = perKind.get(k)!
  const tag = n > 0 ? "" : `   <- ${block[k].expressibility.verdict}`
  console.log(`  ${k.padEnd(13)} ${String(n).padStart(10)}${tag}`)
}
console.log(`\nsum of the 14 kind rows: ${declaredTotal}`)
if (totalRow) {
  const fleetTotal = Number(totalRow[1].replace(/,/g, ""))
  console.log(`TABLE 1's own TOTAL   : ${fleetTotal}   ${declaredTotal === fleetTotal ? "AGREES" : "*** DISAGREES ***"}`)
  if (declaredTotal !== fleetTotal) { console.error("REFUSED (8): the 14 kind rows do not sum to TABLE 1's TOTAL — the block would be a partition with a hole"); process.exit(8) }
}
console.log(`zeros explained by ${zeroSpecPath}: ${zeroKinds.map((k) => `${k}=${block[k].expressibility.verdict}`).join(", ") || "none"}`)

if (WRITE) {
  const declPath = "validation/m14/instruments/kotlin/incoming-declaration.json"
  const decl = JSON.parse(readFileSync(declPath, "utf8"))
  decl.causeRulings = decl.causeRulings ?? {}
  decl.causeRulings.__byKind = block
  writeFileSync(declPath, JSON.stringify(decl, null, 2) + "\n")
  console.log(`\nWROTE ${declPath} — causeRulings.__byKind (14 kinds)`)
}
process.exit(0)
