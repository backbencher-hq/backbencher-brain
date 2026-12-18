/**
 * py-wall-split — partition python's non-resolved edges by WHAT THE GATE ITSELF SAID about each row.
 *
 * ## The question
 *
 * python's clause-3 residual is the `amb(decl) + unresolved` the gate reports on a run. Before pricing
 * it the lane has to answer one question honestly: **is the residual ours?** A lane that prices a wall
 * it did not cause books work that does not exist; a lane that assumes a wall is foreign hides work it
 * does. Neither can be settled by reading the analyzer.
 *
 * ## THE TRAP THIS FILE EXISTS TO NOT FALL INTO
 *
 * R127 published a same-file "defect" split for go; R134 retracted it because the instrument defined a
 * wall as `projectDecl(target) !== 1` — it RE-DERIVED the classification — and the gate's own-file
 * tie-break meant every one of its 1,200 "defects" was a row the gate already resolved. **The
 * disagreement with the gate is always in the direction of inventing work.**
 *
 * ⇒ **This file does not classify anything.** It reads `incoming-gate.ts --dump`, whose rows are the
 * gate's own declared non-resolved set, and it partitions those rows by facts the gate printed about
 * them (columns 10–13, R138). There is no second definition of "unresolved" here to disagree with.
 *
 * ## The classes
 *
 * | class | condition (all from the dump row) | what it establishes |
 * | --- | --- | --- |
 * | `extClaim` | outcome is an external/binding outcome | the gate is not saying the edge is a gap — it is saying the row asserts an origin. Excluded from the residual question. |
 * | `ambInFile` | ambiguous, `decls>1`, `own=Y` | the project holds ≥2 declarations and the own file is one. |
 * | `ambMulti` | ambiguous, `decls>1`, not above | two or more declarations answer the name. |
 * | `nothingAnywhere` | `decls=0`, not extClaim | **the project does not declare the name anywhere.** |
 * | `presentNotBound` | `decls>0`, not ambiguous, not extClaim | the project declares the name and the row still did not bind. |
 *
 * `defect` = `presentNotBound` with `own=Y AND plain=Y AND owner=N` — the THREE-TERM control R138's
 * addendum established. The two-term version is WRONG: an owner-carrying row is checked BEFORE the
 * tie-break by design (`incoming-rule.ts:2311/2309`), so the tie-break is deliberately unreachable
 * there and counting it as a defect invents work out of a rule doing its job (R134, mirror image).
 *
 * ## Usage
 *
 *   BB_CORPUS_ROOT=$HOME/bb_tests/repositories BB_DUMP_LIMIT=2000000 \
 *     npx tsx script/m14/incoming-gate.ts python 'py,pyi,pyw' 0 --dump > <log> 2>&1
 *   npx tsx script/m14/py-wall-split.ts <log> [--json]
 *
 * ## Exits
 *
 *   0  the split was produced AND every reconciliation below closed
 *   2  environment/usage (no argument, unreadable file, no dump rows)
 *   3  CONTROL DID NOT FIRE — the dump disagrees with TABLE 1 (truncated, or a schema change)
 */
import { createReadStream } from "node:fs"
import { createInterface } from "node:readline"

const FILE = process.argv.slice(2).find((a) => !a.startsWith("--"))
const JSON_OUT = process.argv.includes("--json")
if (!FILE) {
  console.error("usage: npx tsx script/m14/py-wall-split.ts <gate-log-with-dump> [--json]")
  process.exit(2)
}

const ALL_TYPES = [
  "calls", "uses", "contains", "imports", "references",
  "exports", "extends", "implements", "overrides", "instantiates",
  "decorates", "renders", "mixes_in", "part_of",
] as const
const KNOWN_TYPES = new Set<string>(ALL_TYPES)

/** Outcomes that are NOT a claim about a missing declaration. Literals with the reason, because this
 *  list is the one place a reader can check that "external" was not quietly widened. */
const EXTERNAL_OUTCOMES = new Set(["externalVerified", "externalUnverified", "externalRefuted"])
const BINDING_OUTCOMES = new Set(["bindingVerified", "bindingUnverified", "bindingRefuted"])
const AMBIGUOUS_OUTCOMES = new Set(["ambBoth", "ambDeclOnly"])

type Table1Row = {
  edges: number; resolved: number; ambDecl: number; unresolved: number
  extOK: number; extUnverified: number; extFAIL: number
  bindOK: number; bindUnverified: number; bindFAIL: number
  causeOK: number; causeFAIL: number
}
type Split = {
  walls: number
  extClaim: number
  ambInFile: number
  ambMulti: number
  nothingAnywhere: number
  presentNotBound: number
  defect: number
  crossFile: number
  ownerDeclined: number
  ownerRows: number
}
const emptySplit = (): Split => ({
  walls: 0, extClaim: 0, ambInFile: 0, ambMulti: 0, nothingAnywhere: 0,
  presentNotBound: 0, defect: 0, crossFile: 0, ownerDeclined: 0, ownerRows: 0,
})

const table1 = new Map<string, Table1Row>()
const perType = new Map<string, Split>()
const outcomesByType = new Map<string, Map<string, number>>()
let dumpRows = 0
let boundReached = false
let nullByteTargets = 0
let shortRows = 0
let badNumeric = 0

const bumpOutcome = (type: string, outcome: string) => {
  let m = outcomesByType.get(type)
  if (!m) outcomesByType.set(type, (m = new Map()))
  m.set(outcome, (m.get(outcome) ?? 0) + 1)
}

function parseTable1(line: string): boolean {
  const parts = line.trim().split(/\s+/)
  if (parts.length < 15) return false
  const type = parts[0].toLowerCase()
  if (!KNOWN_TYPES.has(type)) return false
  const nums: number[] = []
  for (const p of parts.slice(1, 15)) {
    if (!/^-?\d+$/.test(p)) return false
    nums.push(Number(p))
  }
  if (nums.length < 14) return false
  table1.set(type, {
    edges: nums[0], resolved: nums[1], ambDecl: nums[3], unresolved: nums[5],
    extOK: nums[6], extUnverified: nums[7], extFAIL: nums[8],
    bindOK: nums[9], bindUnverified: nums[10], bindFAIL: nums[11],
    causeOK: nums[12], causeFAIL: nums[13],
  })
  return true
}

const rl = createInterface({ input: createReadStream(FILE, "utf8"), crlfDelay: Infinity })
for await (const raw of rl) {
  if (raw.startsWith("DUMP\t")) {
    const f = raw.split("\t")
    if (f[1] === "BOUND") {
      if (f[2] === "REACHED") boundReached = true
      continue
    }
    // THE SHAPE CHECK IS THE SCHEMA CHECK: a dump from a gate predating columns 10–13 would read
    // `NaN` classes off every row, so it is refused rather than guessed.
    if (f.length < 13) { shortRows++; continue }
    const type = f[1]!
    if (!KNOWN_TYPES.has(type)) continue
    const outcome = f[2]!
    const target = f[3]!
    const declsRaw = f[9]!
    const own = f[10]!
    const plain = f[11]!
    const owner = f[12]!
    if (!/^\d+$/.test(declsRaw)) { badNumeric++; continue }
    const decls = Number(declsRaw)
    if (target.includes("\u0000")) nullByteTargets++
    dumpRows++
    bumpOutcome(type, outcome)
    let s = perType.get(type)
    if (!s) perType.set(type, (s = emptySplit()))
    if (owner === "Y") s.ownerRows++
    if (EXTERNAL_OUTCOMES.has(outcome) || BINDING_OUTCOMES.has(outcome)) { s.extClaim++; continue }
    s.walls++
    if (AMBIGUOUS_OUTCOMES.has(outcome)) {
      if (decls > 1 && own === "Y") s.ambInFile++
      else if (decls > 1) s.ambMulti++
      else s.nothingAnywhere++ // an ambiguous outcome with decls<=1 contradicts the branch that
                               // produced it; not silently dropped — it lands here and is reported.
      continue
    }
    if (decls === 0) s.nothingAnywhere++
    else {
      s.presentNotBound++
      // THE OWNER CHANNEL IS CHECKED FIRST, AND THAT ORDER IS THE RULE. `owner=Y && own=Y && plain=Y`
      // is the tie-break being deliberately unreachable, NOT a bind that failed.
      if (owner === "Y") s.ownerDeclined++
      else if (own === "Y" && plain === "Y") s.defect++
      else s.crossFile++
    }
  } else if (/^[a-z_]+\s+\d/.test(raw) && !raw.startsWith(" ")) {
    parseTable1(raw)
  }
}

if (dumpRows === 0) {
  console.error(`no DUMP rows in ${FILE} — was the gate run with --dump?`)
  process.exit(2)
}

// ── THE CONTROLS. A reconciliation that cannot fail is not a check. ───────────────────────────────
const failures: string[] = []
if (shortRows > 0) failures.push(`${shortRows} DUMP row(s) carried fewer than 13 columns — the dump predates the appended fact columns. Re-run the gate.`)
if (badNumeric > 0) failures.push(`${badNumeric} DUMP row(s) had a non-numeric decls column`)
if (boundReached) failures.push("the dump printed its BOUND-REACHED marker: the row set is TRUNCATED and is not the whole non-resolved population")
if (table1.size === 0) failures.push("TABLE 1 could not be read from the same file, so the dump cannot be reconciled against it")

for (const [type, s] of perType) {
  const t = table1.get(type)
  if (!t) { failures.push(`${type}: has ${s.walls + s.extClaim} dumped row(s) but no TABLE 1 row`); continue }
  const dumped = s.walls + s.extClaim
  const expected = t.edges - t.resolved
  if (dumped !== expected) {
    failures.push(`${type}: dumped ${dumped} non-resolved row(s), TABLE 1 implies ${expected} (edges ${t.edges} − resolved ${t.resolved})`)
  }
  const ambDumped = (outcomesByType.get(type)?.get("ambBoth") ?? 0) + (outcomesByType.get(type)?.get("ambDeclOnly") ?? 0)
  if (ambDumped !== t.ambDecl) {
    failures.push(`${type}: ${ambDumped} dumped ambiguous row(s), TABLE 1 reports ambDecl ${t.ambDecl}`)
  }
}

if (failures.length > 0) {
  console.error(`${failures.length} reconciliation failure(s) — this dump is NOT the population TABLE 1 describes:`)
  for (const f of failures) console.error(`  · ${f}`)
  process.exit(3)
}

// ── REPORT ────────────────────────────────────────────────────────────────────────────────────────
const totals = emptySplit()
for (const s of perType.values()) {
  totals.walls += s.walls; totals.extClaim += s.extClaim
  totals.ambInFile += s.ambInFile; totals.ambMulti += s.ambMulti
  totals.nothingAnywhere += s.nothingAnywhere; totals.presentNotBound += s.presentNotBound
  totals.defect += s.defect; totals.crossFile += s.crossFile
  totals.ownerDeclined += s.ownerDeclined; totals.ownerRows += s.ownerRows
}

if (JSON_OUT) {
  // `byType` IS A Record<string, Split>, NOT `unknown`.
  //
  // The container was annotated `Record<string, unknown>`, so every write into it
  // (`out.byType[t] = perType.get(t) ?? emptySplit()`) was an index into `unknown` — TS18046 in all
  // five wall-split instruments. The map it fills is already `Map<string, Split>` and `emptySplit()`
  // already returns `Split`; the annotation contradicted both. Declaring the field's real type also
  // makes the emitted JSON's shape checkable at the one place it is produced.
  const out: Record<string, unknown> & { byType: Record<string, Split> } = { dumpRows, nullByteTargets, total: totals, byType: {} }
  for (const t of ALL_TYPES) out.byType[t] = perType.get(t) ?? emptySplit()
  console.log(JSON.stringify(out, null, 1))
  process.exit(0)
}

const n = (x: number) => x.toLocaleString("en-US")
const pct = (a: number, b: number) => (b === 0 ? "—" : `${((a / b) * 100).toFixed(1)}%`)

console.log("")
console.log(`PY WALL SPLIT — every row below is a row the GATE declared non-resolved (${n(dumpRows)} dumped)`)
console.log("No class here re-derives what a wall is: the population is the gate's, the facts are the gate's.")
console.log("")
const hdr = ["kind", "walls", "extClaim", "ambInFile", "ambMulti", "nothingAnywhere", "presentNotBound", "DEFECT", "crossFile", "ownerDecl", "ownerRows"]
const w = [14, 10, 10, 11, 11, 16, 16, 9, 11, 10, 10]
const row = (cells: string[]) => cells.map((c, i) => (i === 0 ? c.padEnd(w[i]!) : c.padStart(w[i]!))).join(" ")
console.log(row(hdr))
console.log(row(w.map((x) => "─".repeat(x))))
for (const t of ALL_TYPES) {
  const s = perType.get(t)
  if (!s || s.walls + s.extClaim === 0) continue
  console.log(row([t, n(s.walls), n(s.extClaim), n(s.ambInFile), n(s.ambMulti), n(s.nothingAnywhere), n(s.presentNotBound), n(s.defect), n(s.crossFile), n(s.ownerDeclined), n(s.ownerRows)]))
}
console.log(row(w.map((x) => "─".repeat(x))))
console.log(row(["TOTAL", n(totals.walls), n(totals.extClaim), n(totals.ambInFile), n(totals.ambMulti), n(totals.nothingAnywhere), n(totals.presentNotBound), n(totals.defect), n(totals.crossFile), n(totals.ownerDeclined), n(totals.ownerRows)]))
console.log("")

console.log("THE THREE-TERM CONTROL (R138 addendum) — this MUST read 0 defect:")
console.log(`  own=Y AND plain=Y AND owner=N over ambiguous outcomes : ${n(totals.ambInFile)}  (ambInFile — a QUALIFIED target the tie-break cannot reach)`)
console.log(`  own=Y AND plain=Y AND owner=N over unresolved         : ${n(totals.defect)}  (DEFECT)`)
console.log(`  two-term version (own=Y AND plain=Y) would report      : ${n(totals.defect + totals.ownerDeclined)}  <- WRONG: ${n(totals.ownerDeclined)} of them carry metadata.owner`)
console.log("")
console.log("FALSIFIER (each of these must FAIL this run, and does):")
console.log("  · truncation  — BB_DUMP_LIMIT below the wall count prints BOUND-REACHED, and this exits 3.")
console.log("  · shape       — a dump from a gate without columns 10-13 exits 3 (shortRows > 0).")
console.log("  · population  — dumped rows per kind must equal TABLE 1's edges − resolved, per kind.")
console.log(`  · this run    — ${n(dumpRows)} rows, ${n(nullByteTargets)} target(s) carrying the binding separator, all reconciliations closed.`)
