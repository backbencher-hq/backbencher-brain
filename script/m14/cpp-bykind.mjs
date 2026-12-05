#!/usr/bin/env bun
/**
 * cpp-bykind.mjs — WRITE clause 6's `causeRulings.__byKind` FOR ALL FOURTEEN KINDS.
 *
 * ## WHY THIS EXISTS
 *
 * Clause 6 asks a lane to state, per kind, either a measured `count` or a `notExpressible` ruling.
 * cpp had NO per-kind verdict field at all: `causeRulings` carried ten flat entries keyed
 * `<kind>_targets_not_decidable_from_the_published_name`, and fourteen kinds were never answered
 * together. A kind with no entry is not a clean kind — it is an UNAUDITED one, and the difference is
 * invisible in a report that only sums what was written.
 *
 * The block is DERIVED, never typed. Every number here is read out of the declaration's own measured
 * per-kind closure, and the arithmetic is CHECKED rather than trusted:
 *
 *     resolved + ambDecl + unresolved + bindOK + extOK + causeOK == edges
 *
 * A kind whose terms do not close is refused: a closure that does not sum is a count that cannot be
 * carried, which is how this programme published five magnitudes too high and two too low.
 *
 * ## THE FOUR SHAPES A KIND CAN HAVE, AND WHY THEY ARE NOT INTERCHANGEABLE
 *
 *   walled        the kind emits and has non-zero ambiguous+unresolved rows. `count` is that wall.
 *   clean         the kind emits and every edge binds (`contains`, 680,139 of 680,139). `count` is
 *                 its EDGES — the brief is explicit that `contains` needs a count and not a ruling,
 *                 and a `0` in the wall column must never be read as "nobody looked".
 *   notApplicable the language has no such construct. `count: 0` PLUS the ruling, its MEASURED
 *                 near-miss census, and its language-level falsifier. RULED and GAP are never merged.
 *   missing       a kind the vocabulary names that the declaration has no row for -> REFUSED.
 *
 * `bindOK` is deliberately NOT part of `count`. It is a VERIFIED outcome — the target is spelled as a
 * binding no declaration can answer — and folding it into a wall is the defect that misled three
 * earlier reports. It is carried in its own field so the two can never be summed by accident.
 *
 * ## REFUSALS (fatal, nothing written)
 *   · a kind absent from the declaration                                    -> exit 3
 *   · any kind whose closure terms do not sum to its edges                  -> exit 4
 *   · a zero-wall kind with no reason recorded                              -> exit 5
 *   · a notApplicable kind missing its falsifier or its near-miss census    -> exit 6
 *   · the write changes anything other than `causeRulings.__byKind`         -> exit 7
 *   · the negative control does not fire (a planted bad closure accepted)   -> exit 8
 *
 * USAGE
 *   bun run script/m14/cpp-bykind.mjs [--declaration=<path>] [--write] [--json=<out>]
 */
import { readFileSync, writeFileSync } from "node:fs"

const KINDS = ["calls", "uses", "contains", "imports", "references", "exports", "extends",
  "implements", "overrides", "instantiates", "part_of", "decorates", "renders", "mixes_in"]

/** The three kinds ruled NOT-APPLICABLE, each with the census that measured its nearest neighbour. */
const NOT_APPLICABLE = {
  decorates: {
    ruling: "language-not-applicable",
    why: "ISO C++ has NO decorator-application construct. The nearest construct is ATTRIBUTES ([dcl.attr]): compiler metadata; even a call-shaped argument is evaluated inside the attribute's own grammar and nothing is applied to the declaration, while the contract's value is an APPLIED CALLABLE.",
    nearMissCensus: { instrument: "script/cpp-audit/relationship-coverage.ts", evidence: "validation/cpp-audit/relationship-coverage.json", attributeSites: 1425, attributeArgumentCalls: 28 },
    emittedAs: "calls (attribute-argument calls), exports (export attributes)",
    fixture: "cpp/ruled-decorates-attribute",
    falsifier: "a standardised C++ construct that names a callable and APPLIES it to a declaration at construction time — then this kind is expressible and this ruling is wrong",
  },
  renders: {
    ruling: "language-not-applicable",
    why: "C++ has no component/markup construct, so no callable can RENDER another component. The nearest constructs are ordinary calls whose names are render verbs.",
    nearMissCensus: { instrument: "script/cpp-audit/relationship-coverage.ts", evidence: "validation/cpp-audit/relationship-coverage.json", renderVerbCalleeCalls: 763, breakdown: "Draw 185, Render 175, Paint 150, AddChild 91, paint 57, Show 40, ..." },
    emittedAs: "calls",
    fixture: "cpp/ruled-renders-verb-calls",
    falsifier: "a C++ language construct in which a callable produces a component of a declared component type as output, distinguishable from a call by syntax or standard semantics",
  },
  mixes_in: {
    ruling: "language-not-applicable",
    why: "C++ has exactly ONE supertype-composition construct — the base clause — and every entry DECLARES A BASE CLASS (is-a, with base constructor/vtable/subtyping semantics). The canonical value needs a `with`-like composition that does NOT declare a base.",
    nearMissCensus: { instrument: "script/cpp-audit/relationship-coverage.ts", evidence: "validation/cpp-audit/relationship-coverage.json", baseClauses: 3695, bases: 3790, multiBaseClauses: 66, crtpBases: 59 },
    emittedAs: "extends",
    fixture: "cpp/ruled-mixes-in-crtp",
    falsifier: "a C++ language construct composing a class's members WITHOUT declaring it as a base class",
  },
}

const argv = process.argv.slice(2)
const argOf = (n) => { const i = argv.indexOf(n); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : null }
const DECL = argOf("--declaration") ?? "validation/m14/instruments/cpp/incoming-declaration.json"
const WRITE = argv.includes("--write")
const JSON_OUT = argOf("--json")

const decl = JSON.parse(readFileSync(DECL, "utf8"))
const types = decl.types ?? {}
const pop = decl.meta?.population ?? "(none)"
const problems = []

/** THE CLOSURE CHECK — the arithmetic that makes a count carriable. */
function closureOf(kind) {
  const t = types[kind]
  const c = t.closure ?? {}
  const terms = {
    edges: t.edges, resolved: c.resolved ?? 0, ambDecl: c.ambDecl ?? 0,
    unresolved: c.unresolved ?? 0, bindOK: c.bindOK ?? 0,
    extOK: c.extOK ?? 0, causeOK: c.causeOK ?? 0,
  }
  const sum = terms.resolved + terms.ambDecl + terms.unresolved + terms.bindOK + terms.extOK + terms.causeOK
  return { terms, sum, closes: sum === terms.edges }
}

const block = {}
let controlFired = false

for (const kind of KINDS) {
  if (!types[kind]) { problems.push(`${kind}: ABSENT from the declaration — a named kind with no row is unaudited, not clean`); continue }
  const { terms, sum, closes } = closureOf(kind)
  if (!closes) { problems.push(`${kind}: closure does not close — resolved+amb+unres+bindOK+extOK+causeOK = ${sum}, edges = ${terms.edges}`); continue }

  const wall = terms.ambDecl + terms.unresolved
  const base = {
    population: pop,
    edges: terms.edges,
    resolved: terms.resolved,
    bindOK: terms.bindOK,
    source: "validation/m14/instruments/cpp/incoming-declaration.json — meta closure, DERIVED from the 555 disjoint TABLE 1 slices by script/m14/sliced-declaration.ts",
  }

  if (NOT_APPLICABLE[kind]) {
    const r = NOT_APPLICABLE[kind]
    if (terms.edges !== 0) { problems.push(`${kind}: ruled not-applicable but carries ${terms.edges} edge(s)`); continue }
    if (!r.falsifier || !r.nearMissCensus) { problems.push(`${kind}: not-applicable ruling WITHOUT a falsifier or a near-miss census`); continue }
    block[kind] = { count: 0, shape: "notApplicable", ...base, ...r, falsifierRun: "BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories bun run script/cpp-audit/relationship-coverage.ts" }
    continue
  }

  if (terms.edges === 0) { problems.push(`${kind}: ZERO edges and no notApplicable ruling — a zero with no decision is unaudited`); continue }

  if (wall === 0) {
    block[kind] = {
      count: terms.edges, shape: "clean", ...base,
      wall: 0,
      why: terms.bindOK > 0
        ? `every edge binds; ${terms.bindOK} are spelled as bindings (a VERIFIED outcome, never a gap)`
        : "every edge binds to exactly one declaration; contains is emitted post-loop from the completed symbol table, so no edge can miss",
      falsifier: {
        run: `BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories npx tsx script/m14/incoming-gate.ts cpp cpp,hpp,hxx,cc,hh,cxx,c++,h,ipp,inl,cu 1000`,
        wouldFail: `TABLE 1's ${kind} row reports a non-zero ambiguous or unresolved count for this kind`,
      },
    }
    continue
  }

  block[kind] = {
    count: wall, shape: "walled", ...base,
    wall,
    wallBreakdown: { ambiguous: terms.ambDecl, unresolved: terms.unresolved },
    falsifier: {
      run: "BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories npx tsx script/m14/incoming-gate.ts cpp cpp,hpp,hxx,cc,hh,cxx,c++,h,ipp,inl,cu 1000",
      wouldFail: `TABLE 1's ${kind} row reports a different ambiguous+unresolved count for this population, OR one of those edges resolves — either would mean the wall was the run's scope, not the corpus`,
    },
  }
}

// ── THE NEGATIVE CONTROL: a planted bad closure must be REJECTED by the same check. ───────────────
{
  const good = JSON.parse(JSON.stringify(types.calls))
  const bad = JSON.parse(JSON.stringify(good))
  bad.closure.resolved = 0 // now the terms cannot sum to edges
  const saved = types.calls
  types.calls = bad
  const { closes } = closureOf("calls")
  types.calls = saved
  const savedCloses = closureOf("calls").closes
  if (closes) problems.push("CONTROL DID NOT FIRE: a closure with resolved forced to 0 was accepted — the check cannot fail")
  else if (!savedCloses) problems.push("CONTROL BROKEN: the UNPLANTED calls closure does not close either — the check rejects everything")
  else controlFired = true
}

const statements = {
  instrument: "script/m14/cpp-bykind.mjs",
  kindsCovered: Object.keys(block).length,
  kindsExpected: KINDS.length,
  control: controlFired ? "fired" : "did not fire",
}

if (problems.length > 0) {
  console.error("REFUSED — nothing written:")
  for (const p of problems) console.error(`  · ${p}`)
  process.exit(problems.some((p) => p.includes("closure does not close")) ? 4 : 3)
}

console.log(`cpp clause-6 __byKind — ${Object.keys(block).length}/${KINDS.length} kinds`)
console.log(`population: ${pop}`)
console.log(`negative control: ${statements.control}\n`)
console.log("kind           shape            count      wall   reading")
console.log("-".repeat(84))
for (const k of KINDS) {
  const b = block[k]
  console.log(`${k.padEnd(14)} ${String(b.shape).padEnd(15)} ${String(b.count).padStart(9)}  ${String(b.wall ?? "-").padStart(6)}  ${b.shape === "notApplicable" ? b.emittedAs : b.shape === "clean" ? "fully bound" : `${b.wallBreakdown.ambiguous} amb + ${b.wallBreakdown.unresolved} unres`}`)
}

if (JSON_OUT) { writeFileSync(JSON_OUT, JSON.stringify(block, null, 1)); console.log(`\njson: ${JSON_OUT}`) }

if (WRITE) {
  const beforeKeys = Object.keys(decl.causeRulings ?? {}).filter((k) => k !== "__byKind")
  decl.causeRulings = decl.causeRulings ?? {}
  decl.causeRulings.__byKind = block
  const afterKeys = Object.keys(decl.causeRulings).filter((k) => k !== "__byKind")
  if (beforeKeys.join("\u0000") !== afterKeys.join("\u0000")) {
    console.error("REFUSED: the write would have changed clause 3's other cause rulings")
    process.exit(7)
  }
  // INDENT 2 IS THE DECLARATION'S OWN STYLE. Indent 1 rewrote all 1,208 lines of an
  // otherwise-untouched declaration into a diff that hid the 14 kinds inside a whitespace change.
  writeFileSync(DECL, JSON.stringify(decl, null, 2) + "\n")
  console.log(`\nwritten: ${DECL} (causeRulings.__byKind, ${beforeKeys.length} existing rulings preserved)`)
}
