/**
 * julia zero-kind probe — WHICH ZERO IS EACH OF THE THREE?
 *
 * `kind-block.mjs` correctly refuses to guess, so this lane must say for `implements`, `renders` and
 * `mixes_in` whether the analyzer PRODUCES the kind but this corpus never exercises it, or the
 * language genuinely cannot say it. The distinction is not decided by prose: it is decided by
 * handing the analyzer a file that contains the NEAREST construct for each kind and looking at what
 * came out.
 *
 * WHAT MAKES THIS A MEASUREMENT AND NOT AN ASSERTION — the fixtures below are the near-miss sites
 * named in the lane's own completeness spec, spelled in one file:
 *   implements  `abstract type A end` + `struct S <: A end` + a bonus-method convention
 *               `Base.show(io::IO, s::S)`                              (the conformance shape Julia uses)
 *   renders     `render(x)` / `render!` — ordinary CALLS, and `@html` — an ordinary MACRO
 *   mixes_in    `include("part.jl")` (published as `part_of`), a macro that generates a struct, and
 *               a `<:` chain (published as `extends`)
 * Each of those must come back as the kind it is really published under, and the ruled kind must be
 * absent from the SAME result set.
 *
 * THE CONTROL THAT MAKES THE ZERO MEAN SOMETHING. A probe that only counts zeros cannot tell "the
 * analyzer declined" from "the analyzer never ran". So each case asserts a NON-ZERO control kind in
 * the SAME parse: a `calls` row for `render`, an `extends` row for `S <: A`, a `part_of` row for the
 * include, a `decorates` row for the macro. If the control does not appear the probe exits 3 —
 * because then the zero beside it is a broken probe, not a declined emission.
 *
 * Usage: npx tsx validation/m14/fixtures/julia/zero-kind-probe.ts
 */
import { getParser } from "../../../../src/ast/engine"
import { RealJuliaAnalyzer } from "../../../../src/ast/real-julia-analyzer"

const CASES: Array<{
  kind: string
  nearest: string
  source: string
  controlKind: string
  controlMustMention: string
}> = [
  {
    kind: "implements",
    nearest: "abstract type + `struct S <: A` subtyping + the `Base.f(::IO, ::S)` bonus-method convention",
    source: [
      "module Conformance",
      "abstract type Shape end",
      "struct Square <: Shape",
      "    side::Float64",
      "end",
      "Base.show(io::IO, s::Square) = print(io, \"Square\")",
      "area(s::Shape) = 0.0",
      "end",
    ].join("\n"),
    controlKind: "extends",
    controlMustMention: "Shape",
  },
  {
    kind: "renders",
    nearest: "calls to a function named render / render! and a macro named @html",
    source: [
      "module Viewing",
      "render(x) = x",
      "render!(io, x) = x",
      "page() = begin",
      "    render(42)",
      "    @html \"<b>hi</b>\"",
      "end",
      "end",
    ].join("\n"),
    controlKind: "calls",
    controlMustMention: "render",
  },
  {
    kind: "mixes_in",
    nearest: "include(\"part.jl\") (published part_of), a macro that generators a struct, a `<:` chain",
    source: [
      "module Composing",
      "include(\"part.jl\")",
      "macro defmix(name)",
      "    :(struct $(esc(name)) end)",
      "end",
      "@defmix Generated",
      "struct Base1 end",
      "struct Derived <: Base1 end",
      "end",
    ].join("\n"),
    controlKind: "part_of",
    controlMustMention: "part.jl",
  },
]

// THE EMITTING UNIT, deliberately. This probe asks "does the analyzer DECLINE to publish this kind?",
// which is `RealJuliaAnalyzer.analyze`'s question and not the pipeline's; the corpus counts beside it
// come off `parseFile` through the gate. The limit is stated rather than implied: a kind suppressed by
// a LATER pipeline stage would not be seen here — and no stage suppresses relationship types.
const analyzer: any = new RealJuliaAnalyzer()
// `analyze` takes a TREE-SITTER ROOT, not source text (types.ts:425 — analyze(rootNode, content,
// filePath, context)). The first version of this probe passed text and got 0 symbols, 0
// relationships for every case; the controls caught it, which is the only reason it did not read as
// three declined emissions.
const parser: any = await getParser("julia" as any)

const failures: string[] = []
console.log("kind          ruled-kind rows   control kind (rows)         control target")
console.log("-".repeat(96))

for (const c of CASES) {
  const tree = parser.parse(c.source, "probe.jl")
  const res: any = analyzer.analyze(tree.rootNode, c.source, "probe.jl")
  const rels: any[] = res?.relationships ?? []
  const ruled = rels.filter((r) => r.type === c.kind)
  const ctl = rels.filter((r) => r.type === c.controlKind)
  const ctlHit = ctl.filter((r) => String(r.target ?? "").includes(c.controlMustMention))
  console.log(
    `${c.kind.padEnd(13)} ${String(ruled.length).padEnd(17)} ${(c.controlKind + " (" + ctl.length + ")").padEnd(27)} ${ctlHit.length > 0 ? "yes: " + c.controlMustMention : "MISSING"}`,
  )
  if (ruled.length > 0) {
    failures.push(
      `${c.kind}: the analyzer PUBLISHED ${ruled.length} row(s) on a fixture containing the nearest construct — the kind is EXPRESSIBLE and emitted, so its corpus zero is a corpus fact and NOT a notExpressible ruling: ` +
        ruled.slice(0, 3).map((r) => `${r.type} -> ${r.target}`).join(", "),
    )
  }
  if (ctlHit.length === 0) {
    // The zero beside a control that never appeared is a BROKEN PROBE, not a declined emission.
    failures.push(
      `CONTROL DID NOT FIRE for ${c.kind}: the same parse produced no ${c.controlKind} row naming "${c.controlMustMention}", so the ${c.kind} zero cannot be distinguished from a parse that produced nothing`,
    )
  }
  if (rels.length === 0) failures.push(`CONTROL DID NOT FIRE for ${c.kind}: the parse produced NO relationships at all`)
}

console.log("")
if (failures.length > 0) {
  console.error("PROBE REFUSED — a zero below would not be evidence:")
  for (const f of failures) console.error("  " + f)
  process.exit(3)
}
console.log("Result: all three nearest constructs are published as their REAL kinds (extends / calls / part_of),")
console.log("and none of implements / renders / mixes_in produced a row while its control fired in the same parse.")
console.log("That makes each zero a DECLINED EMISSION on a real construct, not an unexercised branch.")
