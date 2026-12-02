/**
 * SCSS — the four traps the brief names, probed by EXECUTION on synthetic source.
 *
 *   npx tsx script/m14/fixtures/scss/scss-lane-probe.mts
 *
 * ## Why a probe and not an eyeball
 *
 * Every lane in this round found its defects by EXECUTION and not by reading. Reading the
 * analyzer and reasoning about which branch fires has produced a false accusation in each lane,
 * so this file calls the production `ASTEngine.parseFile` on a source it controls and PRINTS the
 * symbols and edges. Each forced `else` shape — "no edge" — is stated as a counted arm, not as a
 * silence: a probe that only prints what it finds cannot distinguish "nothing there" from "the
 * instrument never looked".
 *
 * ## THE FOUR ARMS OFE THE FIRST CUT WERE WRONG, AND THE CORRECTIONS ARE THE POINT
 *
 * The first version of this file reported SIX disagreements against the analyzer. ALL SIX were
 * this probe's own assumptions, and each one is recorded beside the arm it corrected, because
 * that is the defect class this round exists to find: a SPELLING deciding what a LOOKUP should
 * have decided. Three of the six were one mistake wearing three hats —
 *
 *   THE RESPELL. `publishScssFileScopedIdentities` (`src/ast/real-scss-analyzer.ts:767`) rewrites
 *   a same-file target to `<scope>::<name>`. The first cut compared the repelled target against
 *   the BARE name and called every match a miss.
 *
 *   UNRESOLVED IS NOT ABSENT. This lane publishes an edge whose target it could not bind
 *   (`mixes_in` of a mixin declared elsewhere, `extends` of a selector declared elsewhere) as an
 *   UNRESOLVED row, not a dropped one — the spec says so (`SCSS-L7`, `include-foreign-mixin-
 *   mixes-in.expectation.json`). The first cut asserted those must emit nothing.
 *
 *   `@use` IS NOT AN `imports` EDGE. It publishes an `ImportInfo` payload plus a `namespace`
 *   symbol, and the spec records 0 `imports` edges for it with the measurement (`SCSS-L1`'s
 *   `use_statement` entry). The first cut demanded an edge.
 *
 * ## The control
 *
 * Every construct is probed in BOTH directions: a case that must produce an edge AND a case that
 * must not. A check that cannot fail is not evidence, so each arm prints `want` and `got` and the
 * exit code is nonzero on any disagreement. The T1b/T2d/T5c arms are the CONTROLS: they assert
 * that a name nothing declares does not bind, which is what makes the positive arms mean anything.
 *
 * READ-ONLY. Writes nothing.
 */
import { ASTEngine } from "../../../../src/ast/engine"

type Row = { symbol: string; kind: string }
type Edge = { type: string; target: string }

let failures = 0
function check(id: string, what: string, want: boolean, got: boolean, detail: string): void {
  const ok = want === got
  if (!ok) failures++
  console.log(`${ok ? "PASS" : "FAIL"}  ${id.padEnd(5)} ${what.padEnd(56)} want=${String(want).padEnd(5)} got=${String(got).padEnd(5)}  ${detail}`)
}

/** A selector a `@extend`/`@include` names, in the spelling a consumer compares against. */
const leafOf = (n: string): string => (n.includes("::") ? n.slice(n.lastIndexOf("::") + 2) : n)

async function run(label: string, src: string): Promise<{ symbols: Row[]; edges: Edge[] }> {
  const r: any = await ASTEngine.parseFile(`/tmp/scss-lane-probe/${label}.scss`, src)
  return {
    symbols: (r.symbols ?? []).map((s: any) => ({ symbol: String(s.name), kind: String(s.kind) })),
    edges: (r.relationships ?? []).map((e: any) => ({ type: String(e.type), target: String(e.target) })),
  }
}

function show(label: string, r: { symbols: Row[]; edges: Edge[] }): void {
  console.log(`\n── ${label}`)
  console.log(`   symbols: ${r.symbols.map((s) => `${s.symbol}(${s.kind})`).join(" ") || "<none>"}`)
  console.log(`   edges  : ${r.edges.map((e) => `${e.type}->${e.target}`).join(" ") || "<none>"}`)
}

const hasEdge = (r: { edges: Edge[] }, type: string, target: string, byLeaf = false): boolean =>
  r.edges.some((e) => e.type === type && (byLeaf ? leafOf(e.target) === target : e.target === target))
/** DOES THE EDGE BIND? The lane respells a same-file target to `<scope>::<name>`; a bare target
 *  is one the run could not bind, which is the "unresolved rather than absent" shape. */
const bound = (r: { edges: Edge[] }, type: string, target: string): boolean =>
  r.edges.some((e) => e.type === type && e.target.includes("::") && leafOf(e.target) === target)
const hasSymbol = (r: { symbols: Row[] }, name: string): boolean => r.symbols.some((s) => s.symbol === name)

// ── T1: `@extend .foo` is a real edge to the rule that DECLARES `.foo` ─────────────────────────
{
  const r = await run("t1-declared", `.foo { color: red; }\n.bar { @extend .foo; }\n`)
  show("T1 declared   `.foo{}` + `.bar{@extend .foo}`", r)
  check("T1a", "CONTROL: @extend .foo reaches the rule declaring .foo", true, hasEdge(r, "extends", ".foo", true), "extends->.foo")

  const u = await run("t1-undeclared", `.bar { @extend .nope; }\n`)
  show("T1 undeclared `.bar{@extend .nope}` (no .nope rule)", u)
  check("T1b", "CONTROL: @extend .nope publishes an edge that does NOT bind", false, bound(u, "extends", ".nope"), "extends->.nope unbound")
  check("T1c", "CONTROL: …and it is `extends`, not silently a `uses`", false, hasEdge(u, "uses", ".nope", true), "no uses->.nope")
}

// ── T2: `%placeholder` is a DECLARATION, and `@extend %ph` must reach it ──────────────────────
{
  const r = await run("t2", `%ph { color: red; }\n.a { @extend %ph; }\n`)
  show("T2 `%ph{}` + `.a{@extend %ph}`", r)
  check("T2a", "%ph is PUBLISHED as a symbol (a query can find it)", true, hasSymbol(r, "%ph"), "symbol %ph")
  check("T2b", "CONTROL: @extend %ph reaches the placeholder declaration", true, hasEdge(r, "extends", "%ph", true), "extends->%ph")
  check("T2c", "CONTROL: @extend %ph is `extends`, not a `uses` fallback", false, hasEdge(r, "uses", "%ph", true), "no uses->%ph")
}
{
  // an INTERPOLATED placeholder names a PREFIX, which no selector publishes: must not bind.
  const r = await run("t2-interp", `%base-#{$bp} { color: red; }\n.a { @extend %base-; }\n`)
  show("T2 CONTROL `%base-#{$bp}` then `@extend %base-` (a prefix)", r)
  check("T2d", "CONTROL: @extend of a PREFIX binds to no declaration", false, bound(r, "extends", "%base-"), "no bound extends->%base-")
}

// ── T3: `@mixin` has ARITY; `@include` is a CALL to it ────────────────────────────────────────
{
  const r = await run("t3", `@mixin pad($a, $b) { padding: $a $b; }\n.x { @include pad(1px, 2px); }\n`)
  show("T3 `@mixin pad($a,$b)` + `.x{@include pad(1px,2px)}`", r)
  const mixin = r.symbols.find((s) => s.symbol.includes("pad"))
  check("T3a", "@mixin pad publishes a symbol naming the mixin", true, mixin !== undefined, mixin ? `${mixin.symbol}(${mixin.kind})` : "no pad symbol")
  const edges = r.edges.filter((e) => e.type === "mixes_in" && leafOf(e.target) === "@mixin pad")
  check("T3b", "CONTROL: @include pad(1,2) is a `mixes_in` to the declared mixin", true, edges.length > 0, edges.map((e) => e.target).join(",") || "none")
  check("T3b2", "CONTROL: …and it BINDS (the mixin is declared in this file)", true, bound(r, "mixes_in", "@mixin pad"), "target carries ::")
}
{
  // an include of a mixin THIS FILE never declares is published UNRESOLVED, never a bare `uses`.
  const r = await run("t3-foreign", `.x { @include nope(1px); }\n`)
  show("T3 CONTROL `.x{@include nope(1px)}` (nope never declared here)", r)
  check("T3c", "CONTROL: @include of an undeclared mixin does NOT bind", false, bound(r, "mixes_in", "@mixin nope"), "mixes_in->@mixin nope unbound")
  check("T3d", "CONTROL: …and emits no edge to the bare name `nope`", false, r.edges.some((e) => e.target === "nope"), "no bare nope")
}

// ── T4: `@use`/`@forward` namespace is a FACT about this file's declarations ─────────────────
{
  const r = await run("t4", `@use './tokens' as t;\n@forward './mixins' as m-*;\n.a { color: t.$brand; }\n`)
  show("T4 `@use './tokens' as t` + `@forward './mixins' as m-*`", r)
  check("T4a", "@use … as t publishes the NAMESPACE symbol `t`", true, hasSymbol(r, "t"), "symbol t")
  check("T4b", "CONTROL: @forward … as m-* publishes the PREFIX symbol `m-`", true, hasSymbol(r, "m-"), "symbol m-")
  check("T4c", "CONTROL: @use is an ImportInfo payload, NOT an `imports` edge", false, r.edges.some((e) => e.type === "imports"), "no imports edge (SCSS-L1)")
}

// ── T5: `$var` is a declaration in one place and a reference in another ──────────────────────
{
  const r = await run("t5", `$brand: red;\n.a { color: $brand; }\n`)
  show("T5 `$brand: red` + `.a{color:$brand}`", r)
  check("T5a", "$brand assignment publishes a `variable` symbol", true, hasSymbol(r, "$brand"), "symbol $brand")
  check("T5b", "CONTROL: the $brand READ is a `references` that BINDS", true, bound(r, "references", "$brand"), "references->…::$brand")

  const u = await run("t5-control", `.a { color: $nope; }\n`)
  show("T5 CONTROL `.a{color:$nope}` (never assigned)", u)
  check("T5c", "CONTROL: a read of an unassigned $var does NOT bind", false, bound(u, "references", "$nope"), "no bound references->$nope")
}

console.log(`\n${failures === 0 ? "ALL PROBE ARMS AGREE" : `${failures} PROBE ARM(S) DISAGREE`}`)
process.exit(failures === 0 ? 0 : 1)
