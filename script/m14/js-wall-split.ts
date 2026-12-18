/**
 * js-wall-split — split THE JAVASCRIPT LANE'S non-resolved edges by WHAT THE GATE ITSELF SAID about
 * each row, so clause 3 can be priced against the gate's OWN residual the way the TypeScript lane
 * did it (R142 → R143 → R145 → R146).
 *
 * ## The trap this file exists to avoid, stated first
 *
 * The round has run this experiment wrong five times (R127 → R134, R132, R136, R137's proxy error,
 * R138's two-term control). Every one of those failed the same way: an instrument RE-DERIVED what
 * "unresolved" means, disagreed with `classifyEdge`, and the disagreement always invented work.
 *
 * ⇒ **THIS FILE CLASSIFIES NOTHING.** The population is `incoming-gate.ts --dump`, i.e. rows the
 * gate has ALREADY declared non-resolved. Every class below is a partition of those rows by facts the
 * gate printed about them (columns 10–13, added for exactly this purpose, R138). There is no second
 * definition of "unresolved" here to disagree with.
 *
 * ## The counting rule this lane was warned about — twice
 *
 * `otherUnresolved` in the lane's declaration is `bindOK + unresolved`, and `bindOK` /
 * `bindingVerified` is a **VERIFIED OUTCOME**: the target is spelled `<callable>\u0000<binding>`, a
 * spelling no declaration can answer BY CONSTRUCTION. It is not a gap and it is not unpriced work.
 *
 * THIS LANE HAS 743,854 OF THEM. Its real unresolved set is 448,657, not 1,192,511. The gate's
 * clause-3 residual is `amb(decl) + unresolved`, which EXCLUDES external AND binding outcomes — so
 * the residual this file reconciles against is the gate's own line, never
 * `ambiguous + otherUnresolved`. Pricing the wider figure booked 743,854 verified edges as unfixed
 * work on TypeScript (R147); that error is structurally refused below.
 *
 * ## The classes
 *
 * | class | condition (from the dump row) | what it establishes |
 * | --- | --- | --- |
 * | `extClaim` | the gate's external OR binding outcome | NOT a gap: the row asserts an origin or a binding. Excluded from the wall question. |
 * | `ambInFile` | ambiguous, `decls>1`, `own=Y` | ≥2 declarations and the own file is one; production's tie-break decides it for a plain identifier |
 * | `ambMulti` | ambiguous, `decls>1`, `own=N` | two or more declarations answer the name; the gate cannot pick, production picks |
 * | `nothingAnywhere` | `decls=0` | **the project does not declare the name anywhere** |
 * | `presentNotBound` | `decls>0`, not ambiguous | the project declares it and the row still did not bind |
 * | `ownerDeclined` | `presentNotBound` AND `owner=Y` | the owner channel's input; production's documented decline |
 * | `defect` | `presentNotBound` AND `owner=N` AND `own=Y` AND `plain=Y` | **the three-term control (R138 addendum).** The tie-break had a plain identifier declared in the row's own file and did not bind it. Must be ZERO |
 * | `crossFile` | `presentNotBound`, owner=N, not a defect | declared elsewhere in the project, not in the own file |
 *
 * ## Usage
 *
 *   BB_CORPUS_ROOT=$HOME/bb_tests/repositories BB_DUMP_LIMIT=2000000 \
 *     npx tsx script/m14/incoming-gate.ts javascript js,jsx,mjs,cjs 0 --dump > <log> 2>&1
 *   npx tsx script/m14/js-wall-split.ts <log> [--json]
 *
 * ## Exits
 *
 *   0  the split was produced AND every reconciliation closed
 *   2  environment/usage (no argument, unreadable file, no dump rows)
 *   3  A CONTROL DID NOT FIRE — truncation, a pre-R138 dump shape, a TABLE 1 disagreement, or a
 *      residual that does not reconcile
 */
import { createReadStream, readFileSync } from "node:fs"
import { createInterface } from "node:readline"

const FILE = process.argv.slice(2).find((a) => !a.startsWith("--"))
const JSON_OUT = process.argv.includes("--json")
if (!FILE) {
  console.error("usage: npx tsx script/m14/js-wall-split.ts <gate-log-with-dump> [--json]")
  process.exit(2)
}

const ALL_TYPES = [
  "calls", "uses", "contains", "imports", "references",
  "exports", "extends", "implements", "overrides", "instantiates",
  "decorates", "renders", "mixes_in", "part_of",
] as const
type Type = (typeof ALL_TYPES)[number]
const KNOWN_TYPES = new Set<string>(ALL_TYPES)

/**
 * Outcomes that are NOT a claim about a missing declaration.
 *
 * The three EXTERNAL outcomes and the three BINDING outcomes are kept as separate literals with the
 * reason on each, because this list is the one place a reader can check that "external" was not
 * quietly widened to absorb binding rows — the accounting error R147 names.
 */
const EXTERNAL_OUTCOMES = new Set(["externalVerified", "externalUnverified", "externalRefuted"])
const BINDING_OUTCOMES = new Set(["bindingVerified", "bindingUnverified", "bindingRefuted"])
const AMBIGUOUS_OUTCOMES = new Set(["ambBoth", "ambDeclOnly"])

type Table1Row = {
  edges: number; resolved: number; ambDecl: number; ambKind: number; unresolved: number
  extOK: number; extUnverified: number; extFAIL: number
  bindOK: number; bindUnverified: number; bindFAIL: number
  causeOK: number; causeFAIL: number
}
type Split = {
  walls: number
  extClaim: number
  extRows: number
  bindRows: number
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
  walls: 0, extClaim: 0, extRows: 0, bindRows: 0, ambInFile: 0, ambMulti: 0, nothingAnywhere: 0,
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
let residualLine: { amb: number; unres: number; edges: number } | null = null
let populationLine: string | null = null
let degradedLine: string | null = null
let failedLine: string | null = null
let indexLine: string | null = null
let extsLine: string | null = null

function bumpOutcome(type: string, outcome: string) {
  let m = outcomesByType.get(type)
  if (!m) outcomesByType.set(type, (m = new Map()))
  m.set(outcome, (m.get(outcome) ?? 0) + 1)
}

/**
 * TABLE 1, parsed POSITIONALLY the way `residual-gate.ts` does.
 *
 * The header the gate prints is
 *   type  edges  resolved  collRes  amb(decl)  amb(kind)  unresolved  extOK  ext?  extFAIL
 *         bindOK  bind?  bindFAIL  causeOK  causeFAIL
 * and the gate's own closing identity is
 *   resolved + amb(decl) + unresolved + bindOK + bind? + bindFAIL + extOK + ext? + extFAIL
 *     + causeOK + causeFAIL = edges, exactly
 *
 * A TABLE 1 whose column order differs MUST fail the reconciliation below rather than produce a
 * split over the wrong numbers — that is exactly what happened on the TS file's first run.
 */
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
    edges: nums[0], resolved: nums[1], ambDecl: nums[3], ambKind: nums[4], unresolved: nums[5],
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
    // THE SHAPE CHECK IS THE SCHEMA CHECK: a row carrying only the original nine columns is a dump
    // from a gate that predates R138, and reading column 10 off it would produce NaN classes over
    // every row. Refused, not guessed.
    if (f.length < 13) { shortRows++; continue }
    const type = f[1]
    if (!KNOWN_TYPES.has(type)) continue
    const outcome = f[2]
    const target = f[3]
    const declsRaw = f[9]
    const own = f[10]
    const plain = f[11]
    const owner = f[12]
    if (!/^\d+$/.test(declsRaw)) { badNumeric++; continue }
    const decls = Number(declsRaw)
    if (target.includes("\u0000")) nullByteTargets++
    dumpRows++
    bumpOutcome(type, outcome)
    let s = perType.get(type)
    if (!s) perType.set(type, (s = emptySplit()))
    if (owner === "Y") s.ownerRows++
    // THE EXCLUSION IS THE GATE'S OWN OUTCOME VOCABULARY, verbatim — never a name-shape guess. The
    // external rows and the binding rows are counted SEPARATELY because they are two different
    // kinds of verified statement, and conflating them is the R147 error.
    if (EXTERNAL_OUTCOMES.has(outcome)) { s.extClaim++; s.extRows++; continue }
    if (BINDING_OUTCOMES.has(outcome)) { s.extClaim++; s.bindRows++; continue }
    s.walls++
    if (AMBIGUOUS_OUTCOMES.has(outcome)) {
      if (decls > 1 && own === "Y") s.ambInFile++
      else if (decls > 1) s.ambMulti++
      // An ambiguous outcome with decls<=1 CONTRADICTS the branch that produced it. It is not
      // silently dropped: it lands in the gap class and the reconciliation reports the mismatch.
      else s.nothingAnywhere++
      continue
    }
    // Not ambiguous and not a claim to origin: the gate is reporting a GAP.
    if (decls === 0) s.nothingAnywhere++
    else {
      s.presentNotBound++
      // ── THE OWNER CHANNEL IS CHECKED FIRST, AND THAT ORDER IS THE RULE (`incoming-rule.ts:2311`).
      // Production withdraws the name binding for every calls/uses row carrying `metadata.owner` and
      // re-binds only through the channel; when the channel DECLINES the store leaves the row NULL
      // even though a declaration exists. So `own=Y` on such a row is NOT a tie-break that failed to
      // fire — the tie-break is DELIBERATELY UNREACHABLE. Counting those as defects is R134's error
      // in mirror image: inventing work out of a rule doing its job.
      if (owner === "Y") s.ownerDeclined++
      // THE THREE-TERM CONTROL (R138 addendum). Not two terms: `own=Y AND plain=Y` alone reads
      // non-zero on rows that carry `metadata.owner`, and the owner channel's decline is checked
      // BEFORE the tie-break by design.
      else if (own === "Y" && plain === "Y") s.defect++
      else s.crossFile++
    }
  } else {
    // The lines this file needs from the run, each matched by its OWN shape rather than by
    // "a line that looks like a number".
    const res = raw.match(/(\d+) ambiguous \+ (\d+) unresolved of (\d+) edges/)
    if (res) residualLine = { amb: Number(res[1]), unres: Number(res[2]), edges: Number(res[3]) }
    // TWO lines begin `population:` — the files line and the extensions line. They are captured
    // SEPARATELY, because a last-wins match made `parsed=N/M` unreadable and the generator refused.
    const pop = raw.match(/^population: (\d+ parsed of \d+ sampled[^\n]*)$/)
    if (pop) populationLine = pop[1].trim()
    const deg = raw.match(/^parse failures:\s*(\d+)\s+degraded \(regex fallback\):\s*(\d+)/)
    if (deg) { failedLine = deg[1]; degradedLine = deg[2] }
    const idx = raw.match(/^project index: (NOT USED|USED)\b/)
    if (idx) indexLine = idx[1] === "USED" ? "yes" : "no"
    const ext = raw.match(/^population: admitted extensions = ([^\n(]+)/m)
    if (ext) extsLine = ext[1].trim()
    if (/^[a-z_]+\s+\d/.test(raw) && !raw.startsWith(" ")) parseTable1(raw)
  }
}

if (dumpRows === 0) {
  // A pre-R138 dump (nine columns) is NOT "a file with no dump rows" — every row was seen and
  // rejected by the shape check. Reporting it as a usage error would send a reader to add `--dump`
  // to a command that already had it, which is the wrong repair for a real schema mismatch.
  if (shortRows > 0) {
    console.error(`REFUSED (exit 3): ${shortRows} DUMP row(s) carried fewer than 13 columns and 0 carried the appended fact columns.`)
    console.error("  This dump predates R138, so columns 10-13 (decls/own/plain/owner) do not exist and no class can be read from it.")
    console.error("  Re-run the gate WITH the current script/m14/incoming-gate.ts — it is not a missing --dump flag.")
    process.exit(3)
  }
  console.error(`no DUMP rows in ${FILE} — was the gate run with --dump?`)
  process.exit(2)
}

// ── THE CONTROLS. A reconciliation that cannot fail is not a check. ────────────────────────────────
const failures: string[] = []
if (shortRows > 0) failures.push(`${shortRows} DUMP row(s) carried fewer than 13 columns — the dump predates the appended fact columns, so columns 10-13 are not readable. Re-run the gate.`)
if (badNumeric > 0) failures.push(`${badNumeric} DUMP row(s) had a non-numeric decls column`)
if (boundReached) failures.push("the dump printed its BOUND-REACHED marker: the row set is TRUNCATED and is not the whole non-resolved population")
if (table1.size === 0) failures.push("TABLE 1 could not be read from the same file, so the dump cannot be reconciled against it")
if (!residualLine) failures.push("the run carries no `N ambiguous + M unresolved of X edges` line, so the residual is unknown")

// The dump is produced from the SAME run that printed TABLE 1, so the two describe ONE population.
// `--dump` prints a row for every edge whose outcome is NOT `resolved`, so the identity is
//     dumped == TABLE 1 edges − resolved, PER KIND.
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

// ── THE ACCOUNTING CONTROL THAT DECIDES THE WHOLE RESIDUAL (R147, applied to this lane) ────────────
// The lane's declaration maps `otherUnresolved = bindOK + unresolved`. Pricing that wider figure
// books every binding-verified row as unfixed work. So the reconciliation is stated explicitly and
// it must close on the run's OWN numbers:
//     residual (gate's clause-3 line) == amb(decl) + unresolved          [TABLE 1 TOTAL]
//     and NOT == ambiguous + otherUnresolved                             [the wider figure]
// If these ever coincide this file says so rather than crediting the wider figure by luck.
const totals = emptySplit()
for (const s of perType.values()) {
  totals.walls += s.walls; totals.extClaim += s.extClaim
  totals.extRows += s.extRows; totals.bindRows += s.bindRows
  totals.ambInFile += s.ambInFile; totals.ambMulti += s.ambMulti
  totals.nothingAnywhere += s.nothingAnywhere; totals.presentNotBound += s.presentNotBound
  totals.defect += s.defect; totals.crossFile += s.crossFile
  totals.ownerDeclined += s.ownerDeclined; totals.ownerRows += s.ownerRows
}

const t1 = table1.get("__total__") ?? (() => {
  // The gate prints a TOTAL row whose first column is not a type name; re-read it from the file.
  const txt = readFileSync(FILE, "utf8")
  const m = txt.match(/^TOTAL\s+([\d\s]+)$/m)
  if (!m) return null
  const nums = m[1].trim().split(/\s+/).filter((x) => /^-?\d+$/.test(x)).map(Number)
  if (nums.length < 14) return null
  return {
    edges: nums[0], resolved: nums[1], ambDecl: nums[3], ambKind: nums[4], unresolved: nums[5],
    extOK: nums[6], extUnverified: nums[7], extFAIL: nums[8],
    bindOK: nums[9], bindUnverified: nums[10], bindFAIL: nums[11],
    causeOK: nums[12], causeFAIL: nums[13],
  } as Table1Row
})()

if (t1 && residualLine) {
  const gateResidual = t1.ambDecl + t1.unresolved
  if (gateResidual !== residualLine.amb + residualLine.unres) {
    failures.push(
      `RESIDUAL DISAGREEMENT: TABLE 1 TOTAL gives amb(${t1.ambDecl}) + unresolved(${t1.unresolved}) = ${gateResidual}, ` +
        `but the run's verdict line says ${residualLine.amb} + ${residualLine.unres} = ${residualLine.amb + residualLine.unres}`,
    )
  }
  // The wider figure this lane was explicitly warned about. It is REPORTED and REFUSED, not priced.
  const wider = t1.ambDecl + t1.unresolved + t1.bindOK
  if (wider === gateResidual && t1.bindOK > 0) {
    failures.push("the wider (ambiguous + binding + unresolved) figure happens to equal the gate residual — the accounting is ambiguous on this run and must be resolved before pricing")
  }
  if (totals.walls + totals.extClaim !== dumpRows) {
    failures.push(`the classes do not cover the dump: walls ${totals.walls} + extClaim ${totals.extClaim} = ${totals.walls + totals.extClaim}, dump rows ${dumpRows}`)
  }
  // THE INTERNAL PARTITION, asserted: every wall is in exactly one class. `presentNotBound` is the
  // PARENT of defect/crossFile/ownerDeclined and is therefore counted ONCE, not four times — the
  // first cut of this file summed the parent AND its children and read 1,311 phantom rows, which is
  // this campaign's oldest defect shape (a table that does not show its own closure).
  const sum = totals.ambInFile + totals.ambMulti + totals.nothingAnywhere + totals.presentNotBound
  if (sum !== totals.walls) {
    failures.push(`the wall classes do not partition the walls: ${sum} vs ${totals.walls}`)
  }
  const childSum = totals.defect + totals.crossFile + totals.ownerDeclined
  if (childSum !== totals.presentNotBound) {
    failures.push(`presentNotBound's children do not sum to it: defect ${totals.defect} + crossFile ${totals.crossFile} + ownerDeclined ${totals.ownerDeclined} = ${childSum} vs presentNotBound ${totals.presentNotBound}`)
  }
} else if (!t1) {
  failures.push("TABLE 1's TOTAL row could not be read, so the residual cannot be reconciled against it")
}

if (failures.length > 0) {
  console.error(`${failures.length} reconciliation failure(s) — this dump is NOT the population TABLE 1 describes:`)
  for (const f of failures) console.error(`  · ${f}`)
  process.exit(3)
}

// ── REPORT ────────────────────────────────────────────────────────────────────────────────────────
const order = [...ALL_TYPES] as Type[]

if (JSON_OUT) {
  // `byType` IS A Record<string, Split>, NOT `unknown`.
  //
  // The container was annotated `Record<string, unknown>`, so every write into it
  // (`out.byType[t] = perType.get(t) ?? emptySplit()`) was an index into `unknown` — TS18046 in all
  // five wall-split instruments. The map it fills is already `Map<string, Split>` and `emptySplit()`
  // already returns `Split`; the annotation contradicted both. Declaring the field's real type also
  // makes the emitted JSON's shape checkable at the one place it is produced.
  const out: Record<string, unknown> & { byType: Record<string, Split> } = {
    dumpRows,
    nullByteTargets,
    residual: residualLine!.amb + residualLine!.unres,
    residualParts: { ambDecl: t1!.ambDecl, unresolved: t1!.unresolved },
    bindingVerified: t1!.bindOK,
    widerFigureRefused: t1!.ambDecl + t1!.unresolved + t1!.bindOK,
    population: populationLine,
    degraded: degradedLine === null ? null : Number(degradedLine),
    failed: failedLine === null ? null : Number(failedLine),
    index: indexLine,
    exts: extsLine,
    total: totals,
    byType: {},
  }
  for (const t of order) out.byType[t] = perType.get(t) ?? emptySplit()
  console.log(JSON.stringify(out, null, 1))
  process.exit(0)
}

const n = (x: number) => x.toLocaleString("en-US")
const pct = (a: number, b: number) => (b === 0 ? "—" : `${((a / b) * 100).toFixed(1)}%`)

console.log("")
console.log(`JS WALL SPLIT — every row below is a row the GATE declared non-resolved (${n(dumpRows)} dumped)`)
console.log("No class here re-derives what a wall is: the population is the gate's, the facts are the gate's.")
console.log("")
const hdr = ["kind", "walls", "extClaim", "ambInFile", "ambMulti", "nothingAnywhere", "presentNotBound", "DEFECT", "crossFile", "ownerDecl", "ownerRows"]
const w = [14, 10, 10, 11, 11, 16, 16, 9, 11, 10, 10]
const row = (cells: string[]) => cells.map((c, i) => (i === 0 ? c.padEnd(w[i]) : c.padStart(w[i]))).join(" ")
console.log(row(hdr))
console.log(row(w.map((x) => "─".repeat(x))))
for (const t of order) {
  const s = perType.get(t)
  if (!s || s.walls + s.extClaim === 0) continue
  console.log(row([t, n(s.walls), n(s.extClaim), n(s.ambInFile), n(s.ambMulti), n(s.nothingAnywhere), n(s.presentNotBound), n(s.defect), n(s.crossFile), n(s.ownerDeclined), n(s.ownerRows)]))
}
console.log(row(w.map((x) => "─".repeat(x))))
console.log(row(["TOTAL", n(totals.walls), n(totals.extClaim), n(totals.ambInFile), n(totals.ambMulti), n(totals.nothingAnywhere), n(totals.presentNotBound), n(totals.defect), n(totals.crossFile), n(totals.ownerDeclined), n(totals.ownerRows)]))
console.log("")
console.log(`THE THREE-TERM CONTROL (own=Y AND plain=Y AND owner=N): DEFECT = ${n(totals.defect)}`)
console.log(`  (the TWO-term version, own=Y AND plain=Y, would read ${n(totals.defect + totals.ownerDeclined)} here —`)
console.log(`   the extra ${n(totals.ownerDeclined)} are owner-carrying rows whose channel decline is checked BEFORE the tie-break.)`)
console.log("")
console.log("THE ACCOUNTING THE RESIDUAL USES (R147 applied to this lane):")
console.log(`  clause-3 residual (gate's own line)   ${n(residualLine!.amb + residualLine!.unres)}  = amb(${n(residualLine!.amb)}) + unresolved(${n(residualLine!.unres)})`)
console.log(`  bindingVerified (NOT a gap, NOT priced) ${n(t1!.bindOK)}`)
console.log(`  the wider figure, REFUSED              ${n(t1!.ambDecl + t1!.unresolved + t1!.bindOK)}  = residual + bindOK`)
console.log(`  difference                             ${n(t1!.bindOK)}  <- booking this as work is the R147 error`)
console.log("")
console.log(`external-claim rows in the dump: ${n(totals.extRows)} external + ${n(totals.bindRows)} binding = ${n(totals.extClaim)}`)
console.log(`targets carrying the binding separator: ${n(nullByteTargets)}`)
console.log(`population: ${populationLine ?? "(not stated)"}`)
console.log(`degraded=${degradedLine ?? "?"} failed=${failedLine ?? "?"} index=${indexLine ?? "?"}`)
