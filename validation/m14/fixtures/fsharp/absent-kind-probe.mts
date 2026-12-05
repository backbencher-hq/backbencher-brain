/**
 * F# ABSENT-KIND PROBE — do `decorates`, `renders` and `mixes_in` have an EMISSION SITE at all?
 *
 * ## THE QUESTION THIS ANSWERS, AND WHY A CORPUS ZERO CANNOT ANSWER IT
 *
 * The whole-population gate can report `decorates 0`, `renders 0`, `mixes_in 0`. That number is
 * compatible with two completely different worlds:
 *
 *   (a) the analyzer CAN say it and this corpus never contained the construct  -> keep count 0
 *   (b) the analyzer CANNOT say it                                            -> notExpressible
 *
 * and clause 6 refuses to accept one for the other. A corpus walk cannot separate them, because a
 * corpus that lacks the construct and an analyzer that lacks the emission produce the identical
 * zero. So this probe feeds the analyzer THE CONSTRUCT ITSELF, in the smallest possible file,
 * and reads whether the edge comes back.
 *
 * ## THE SHAPES ARE REAL F#, NOT INVENTED SYNTAX
 *
 *   decorates    `[<Attr>]` / `[<Attr()>]`   — F# attributes are canonical and pervasive; the
 *                 existing `measure-attribute.fs` fixture already carries four of them.
 *   mixes_in     `type Foo with`             — an INTRINSIC TYPE EXTENSION, F#'s own way of
 *                 adding members to a type declared elsewhere; and an OBJECT EXPRESSION
 *                 `{ new IFoo with member _.M() = 1 }`, which implements an interface in place.
 *   renders      the candidate nearest neighbours in this grammar (`list_elements`,
 *                 `type_extension_elements`) are Node TYPES about CONTAINMENT OF CHILDREN, not
 *                 about producing output — see the refuter note below.
 *
 * ## THE NEGATIVE CONTROL, AND IT IS THE WHOLE POINT
 *
 * A probe that only ever prints "no edge" proves nothing: a probe whose `has()` was misspelled
 * would print the same thing. So each shape carries a POSITIVE CONTROL — a relationship kind that
 * the SAME bytes MUST produce — and the probe FAILS unless the positive control fires. If the
 * positive control does not fire, the bytes were never parsed and every "absent" reading below is
 * the probe's defect, not the analyzer's.
 *
 * A SECOND control asserts the analyzer's declared `language` is `fsharp`, so a wrong-parser load
 * cannot silently measure some other grammar.
 *
 * ## WHAT IT CANNOT DO
 *
 * "No emission site in `src/ast/real-fsharp-analyzer.ts`" (0 occurrences of `RelationshipType.Decorates`
 * / `.Renders` / `.MixesIn`, measured) plus "the construct produces no such edge" is evidence of
 * ABSENCE, never proof. Every verdict this probe supports is UNREFUTED, never "proven".
 *
 * Usage: npx tsx validation/m14/fixtures/fsharp/absent-kind-probe.mts [--json]
 */
import { getParser } from "../../../../src/ast/engine.js"
import { RealFsharpAnalyzer } from "../../../../src/ast/real-fsharp-analyzer.js"

const JSON_MODE = process.argv.includes("--json")

/** Each shape: real F# bytes + the kind under test + a POSITIVE CONTROL that the same bytes must
 *  produce. The control is what makes an "absent" reading evidence instead of a typo. */
interface Shape {
  kind: string
  label: string
  path: string
  bytes: string
  /** a relationship type THIS byte set must produce, or the bytes never parsed */
  positiveControl: { type: string; why: string }
}

const SHAPES: Shape[] = [
  {
    kind: "decorates",
    label: "attribute-on-a-type",
    path: "decorates-probe.fs",
    bytes: ["[<SomeAttribute>]", "type Decorated =", "    member this.X = 1", ""].join("\n"),
    positiveControl: { type: "contains", why: "a type with a member is contained by its module" },
  },
  {
    kind: "decorates",
    label: "attribute-with-args-on-a-function",
    path: "decorates-args-probe.fs",
    bytes: ["module M", "", "[<Fact>]", "let testOne () = Assert.True(true)", ""].join("\n"),
    positiveControl: { type: "contains", why: "a module contains its function" },
  },
  {
    kind: "mixes_in",
    label: "type-extension-with",
    path: "mixes-probe.fs",
    bytes: [
      "namespace N",
      "",
      "type Base() =",
      "    member this.A = 1",
      "",
      "type Base with",
      "    member this.B = 2",
      "",
    ].join("\n"),
    positiveControl: { type: "contains", why: "the extension's member is owned by an existing type" },
  },
  {
    kind: "mixes_in",
    label: "object-expression",
    path: "mixes-objexpr-probe.fs",
    bytes: [
      "namespace N2",
      "",
      "type IFoo =",
      "    abstract M : int",
      "",
      "let made =",
      "    { new IFoo with",
      "        member _.M = 1 }",
      "",
    ].join("\n"),
    positiveControl: { type: "contains", why: "IFoo owns its abstract member" },
  },
  {
    kind: "renders",
    label: "list-and-constructor-elements",
    path: "renders-probe.fs",
    bytes: [
      "namespace N3",
      "",
      "type Shape =",
      "    | Point of int",
      "    | Pair of int * int",
      "",
      "let shapes = [ Point 1; Pair (2, 3) ]",
      "",
    ].join("\n"),
    positiveControl: { type: "contains", why: "Shape owns its union cases" },
  },
]

const analyzer = new RealFsharpAnalyzer()
const parser = await getParser("fsharp" as any)

// CONTROL 1: measuring the wrong grammar would make every reading below meaningless.
//
// MEASURED, and this is why the obvious check is the wrong one: `parser.language` is NOT a string
// and NOT a `{name}` record — it is a tree-sitter `Language` object whose only readable identity is
// its node-type table. Reading `parser.language.name` yields `undefined`, so a check written that
// way would have printed "WRONG GRAMMAR" on a perfectly correct load (a guard that refuses too
// much, the same failure inverted). The identity asserted here is the one the lane already has on
// disk: `validation/m14/measurements/fsharp-grammar-nodes.json` records 544 node types for this
// grammar, so the probe requires the LOADED parser to carry a vocabulary of that size AND to carry
// node types that only this grammar has. A wrong-parser load fails one or both.
const nodeTypes: string[] = ((parser as any).language?.types ?? []).map((t: any) => String(t ?? "").toLowerCase())
const FSHARP_ONLY_NODES = ["type_defn", "long_identifier", "attribute", "override"]
const missingNodes = FSHARP_ONLY_NODES.filter((n) => !nodeTypes.some((t) => t.includes(n)))
const langOk = nodeTypes.length === 544 && missingNodes.length === 0
const servedLanguage = `fsharp grammar, ${nodeTypes.length} node types (declaration records 544)`
  + (missingNodes.length ? `; MISSING ${missingNodes.join(",")}` : "")

const results = []
for (const s of SHAPES) {
  const tree = parser.parse(s.bytes)
  const res = analyzer.analyze(tree.rootNode as any, s.bytes, s.path, {
    projectRoot: process.cwd(),
    language: "fsharp",
  } as any)
  const types = new Set((res.relationships ?? []).map((r: any) => r.type))
  const controlFired = types.has(s.positiveControl.type)
  const kindEdges = (res.relationships ?? []).filter((r: any) => r.type === s.kind)
  results.push({
    kind: s.kind,
    label: s.label,
    path: s.path,
    symbols: (res.symbols ?? []).length,
    relationshipTypes: [...types].sort(),
    control: { type: s.positiveControl.type, fired: controlFired },
    kindEdges: kindEdges.length,
    kindEdgeSamples: kindEdges.slice(0, 3).map((r: any) => `${r.source} -> ${r.target} (${r.type})`),
  })
}

// CONTROL 2: the positive control must fire on EVERY shape, or that shape's bytes never parsed
// and its "absent" reading is the probe's own defect.
const controlFailures = results.filter((r) => !r.control.fired)

// ★★★ CONTROL 3 — THE ONE THAT DECIDES WHETHER THE ZEROS BELOW MEAN ANYTHING.
//
// Every reading this probe publishes is a ZERO. A counting path that is broken (a misspelled
// relationship field, a filter on `r.type` where the analyzer wrote `r.kind`, a comparator that
// never matches) returns ZERO FOR EVERYTHING and is INDISTINGUISHABLE from three genuinely absent
// kinds. That is precisely the "a check that cannot fail is not evidence" failure.
//
// So the SAME counting code path is run against kinds the analyzer provably DOES emit on bytes
// already in this probe — `implements` on the object expression, `contains` everywhere — and it
// MUST come back NON-ZERO. If it does not, the zeros are the instrument's, and this probe refuses.
const SELF_TEST: Array<{ kind: string; bytes: string; path: string; expectNonZero: string }> = [
  {
    kind: "implements",
    path: "selftest-objexpr.fs",
    expectNonZero: "implements",
    bytes: ["namespace ST", "", "type IBar =", "    abstract M : int", "", "let z = { new IBar with", "    member _.M = 1 }", ""].join("\n"),
  },
  {
    kind: "calls",
    path: "selftest-calls.fs",
    expectNonZero: "calls",
    bytes: ["module SM", "", "let f x = x + 1", "let g () = f 2", ""].join("\n"),
  },
]
const selfTest = []
for (const st of SELF_TEST) {
  const t = parser.parse(st.bytes)
  const r = analyzer.analyze(t.rootNode as any, st.bytes, st.path, { projectRoot: process.cwd(), language: "fsharp" } as any)
  // THE SAME counting expression the per-kind block uses, deliberately duplicated so this control
  // measures the real one rather than a reimplementation that could drift from it.
  const n = (r.relationships ?? []).filter((x: any) => x.type === st.expectNonZero).length
  selfTest.push({ kind: st.expectNonZero, edges: n, ok: n > 0 })
}
const selfTestOk = selfTest.every((s) => s.ok)

if (JSON_MODE) {
  console.log(JSON.stringify({ servedLanguage, langOk, results, controlFailures, selfTest, ok: langOk && controlFailures.length === 0 && selfTestOk }, null, 2))
} else {
  console.log(`probe: validation/m14/fixtures/fsharp/absent-kind-probe.mts`)
  console.log(`parser language: ${servedLanguage}   (${langOk ? "OK" : "WRONG GRAMMAR — every reading below is void"})`)
  console.log("")
  for (const r of results) {
    console.log(`  ${r.kind.padEnd(10)} ${r.label.padEnd(34)} symbols=${String(r.symbols).padStart(3)}  ${r.kindEdges} ${r.kind} edge(s)`)
    console.log(`             control ${r.control.type}: ${r.control.fired ? "FIRED" : "*** DID NOT FIRE ***"}`)
    console.log(`             emitted: ${r.relationshipTypes.join(", ") || "(none)"}`)
  }
  console.log("")
  if (controlFailures.length > 0) {
    console.log(`*** ${controlFailures.length} SHAPE(S) FAILED THEIR POSITIVE CONTROL — no absence reading is valid ***`)
    console.log(`    ${controlFailures.map((r) => r.label).join(", ")}`)
  } else {
    console.log(`positive controls: ${results.length}/${results.length} FIRED — every shape parsed and emitted edges`)
  }
  const byKind = new Map<string, number>()
  for (const r of results) byKind.set(r.kind, (byKind.get(r.kind) ?? 0) + r.kindEdges)
  for (const [k, n] of byKind) {
    console.log(`  ${k.padEnd(10)} total ${n} edge(s) over ${results.filter((r) => r.kind === k).length} shape(s) => ${n > 0 ? "EMISSION SITE EXISTS" : "NO EDGE FROM THE CONSTRUCT (UNREFUTED, not proven)"}`)
  }
}

  console.log("")
  // CONTROL 3's own report, printed on BOTH branches so "the counter works" and "the counter is
  // broken" can never look the same.
  console.log(`counting-path self-test (must be NON-ZERO to trust any zero below):`)
  for (const s of selfTest) {
    console.log(`  ${s.kind.padEnd(10)} ${String(s.edges).padStart(4)} edge(s)  ${s.ok ? "OK — the counting path can return nonzero" : "*** ZERO — the counter is broken, not the analyzer ***"}`)
  }

process.exit(langOk && controlFailures.length === 0 && selfTestOk ? 0 : 1)
