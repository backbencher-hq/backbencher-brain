/**
 * rust-clause-verify.ts — THE GATE'S OWN CLAUSE FUNCTIONS, RUN AGAINST THE SHIPPED DECLARATION.
 *
 * WHY THIS EXISTS. The gate prints "clause 3 ok / clause 6 ok" as part of a whole-population arm
 * (~10 minutes over this lane). That line is the gate's opinion, and this lane's job was to make it
 * TRUE — so the declaration needs a check that reads it with the gate's own readers, no arm between.
 *
 * ⚠ IT DOES NOT RE-IMPLEMENT THE GATE (R134). `clause3Check` and `clause6Check` are LIFTED FROM THE
 * GATE'S OWN TRANSPILED SOURCE and called on the declaration. There is exactly one authored copy of
 * each predicate in the repository.
 *
 * ⚠ WHY TRANSPILE-THEN-MATCH RATHER THAN SCRAPE-THE-TYPESCRIPT. Three earlier versions of this file
 * lifted the functions straight out of the `.ts` source with regexes and brace counting. Each failed
 * on a different piece of TypeScript syntax — a return-type annotation, then `export `, then a typed
 * parameter list — and every failure was in MY extractor, never in the gate. The fix is to let the
 * compiler handle TypeScript: `Bun.Transpiler` turns the whole gate into plain JS in one step, and
 * the brace matching then runs over type-free text. (The gate cannot simply be imported: it is a CLI
 * whose top level runs an arm or exits 2 on argv, so an import would either cost ten minutes or kill
 * this process.)
 *
 * USAGE: bun script/m14/rust-clause-verify.ts [--json=<out>]
 */
import { readFileSync, writeFileSync } from "node:fs"

const GATE = "script/m14/incoming-gate.ts"
const DECL = "validation/m14/instruments/rust/incoming-declaration.json"

const JS = new Bun.Transpiler({ loader: "ts" }).transformSync(readFileSync(GATE, "utf8"))

/** Brace-match a top-level `function NAME(...) { ... }` in TRANSPILED (type-free) source. */
function liftFn(name: string): string {
  const re = new RegExp(`function\\s+${name}\\s*\\(`)
  const m = re.exec(JS)
  if (!m) { console.error(`REFUSED: the transpiled gate carries no "function ${name}("`); process.exit(6) }
  const open = JS.indexOf("{", m.index)
  let depth = 0
  for (let i = open; i < JS.length; i++) {
    if (JS[i] === "{") depth++
    else if (JS[i] === "}") { depth--; if (depth === 0) return JS.slice(m.index, i + 1) }
  }
  console.error(`REFUSED: ${name} is unterminated in the transpiled gate`); process.exit(6)
}

/** Lift `const NAME = <object literal>` from transpiled source — pure data, no code executed. */
function liftObjectConst(name: string): string {
  const at = JS.indexOf(`const ${name} = `)
  if (at < 0) { console.error(`REFUSED: the transpiled gate carries no "const ${name} = "`); process.exit(6) }
  const open = JS.indexOf("{", at)
  let depth = 0
  for (let i = open; i < JS.length; i++) {
    if (JS[i] === "{") depth++
    else if (JS[i] === "}") { depth--; if (depth === 0) return JS.slice(at, i + 1) }
  }
  console.error(`REFUSED: ${name} is unterminated in the transpiled gate`); process.exit(6)
}

/**
 * THE 14 SYNTACTIC KINDS ARE **DERIVED**, NOT A LITERAL — `RelationshipType` minus the DERIVED set
 * (`incoming-gate.ts:3644`). Derived the same way the gate derives them.
 *
 * ⚠ `RelationshipType` is a TS NUMERIC enum, so `Object.values` yields the names AND the reverse
 * mapped numbers — 22 values for 14 kinds. The gate dedupes with `new Set(...)`; the first version
 * here did not and read 22, which the length guard correctly refused.
 */
async function syntacticKinds(): Promise<string[]> {
  const { RelationshipType } = await import("../../src/ast/types")
  const { GraphIntelligence } = await import("../../src/ast/graph")
  const names = [...new Set(
    Object.values(RelationshipType).filter((v) => !GraphIntelligence.DERIVED_RELATIONSHIP_TYPES.has(v as any)),
  )] as string[]
  if (names.length !== 14) {
    console.error(`REFUSED: RelationshipType minus DERIVED carries ${names.length} names, not 14`)
    process.exit(6)
  }
  return names
}

const KINDS = await syntacticKinds()

// ── build the gate's two readers, from the gate's own code ──────────────────────────────────────
const FACTORY = `
const SYNTACTIC_RELATIONSHIP_KINDS = ${JSON.stringify(KINDS)};
${liftObjectConst("KIND_CANDIDATES")}
${liftFn("rulingCount")}
${liftFn("kindHasGrammarCandidate")}
${liftFn("clause6Check")}
${liftFn("clause3Check")}
return { clause3Check, clause6Check, rulingCount };
`
const G: any = new Function(FACTORY)()

type CauseRuling = { population?: string; count?: number; edges?: number; expressibility?: any; falsifier?: any }

const decl = JSON.parse(readFileSync(DECL, "utf8"))
const rulings: Record<string, CauseRuling> = decl.causeRulings
const fp: string = decl.meta.population

// ── the residual, from the declaration's OWN closure blocks ─────────────────────────────────────
let ambDecl = 0
let unresolved = 0
let bindOK = 0
for (const k of KINDS) {
  const c = decl.types[k]?.closure
  if (!c) { console.error(`REFUSED: the declaration carries no closure for "${k}"`); process.exit(6) }
  ambDecl += c.ambDecl
  unresolved += c.unresolved
  bindOK += c.bindOK
}
const residual = ambDecl + unresolved

// clause 3's own exclusion logic (`:4195-4205`), replicated so the number handed to the gate is the
// one the gate would have computed — NOT a friendlier one.
const kindNames = new Set(KINDS)
const entries = Object.entries(rulings).filter(([, r]) => !!r && typeof r === "object" && (r as CauseRuling).population === fp)
const withoutKinds = entries.filter(([k]) => !kindNames.has(k))
const sumExcludingKinds = withoutKinds.reduce((n, [, r]) => n + G.rulingCount(r), 0)
const sumIncludingKinds = entries.reduce((n, [, r]) => n + G.rulingCount(r), 0)
const kindsAreCauses = sumIncludingKinds <= residual
const declaredRuled = kindsAreCauses ? sumIncludingKinds : sumExcludingKinds

const c3 = G.clause3Check(new Map(), fp, rulings, DECL, residual, declaredRuled)

// clause 6: the measured per-kind edge counts come from the declaration's own `types` — that IS the
// arm's TABLE 1 column 0 — and the vocabulary is rebuilt exactly as the gate rebuilds it (`:2437`).
const measuredKinds = new Map<string, number>(KINDS.map((k) => [k, Number(decl.types[k]?.edges) || 0]))

async function main(): Promise<void> {
  const { getParser } = await import("../../src/ast/engine")
  const parser: any = await getParser("rust" as any)
  const L: any = parser?.language ?? parser?.getLanguage?.()
  let vocab: Set<string> | undefined
  if (typeof L?.nodeTypeCount === "number" && L.nodeTypeCount > 0) {
    const names: string[] = []
    for (let i = 0; i < L.nodeTypeCount; i++) { const t = L.nodeTypeForId?.(i); if (t) names.push(String(t).toLowerCase()) }
    if (names.length) vocab = new Set(names)
  }
  const c6 = G.clause6Check("rust", rulings, vocab, DECL, measuredKinds, fp)

  const out = {
    instrument: "script/m14/rust-clause-verify.ts",
    declaration: DECL,
    population: fp,
    clause3: {
      target_ambDecl_plus_unresolved: residual,
      ambDecl, unresolved, bindOK,
      declaredRuled, sumIncludingKinds, sumExcludingKinds, kindsAreCauses,
      overPrice: declaredRuled - residual,
      ok: c3.ok, vacuous: c3.vacuous, detail: c3.detail, failures: c3.failures,
    },
    clause6: {
      ok: c6.ok, produced: c6.produced, refuted: c6.refuted,
      declaredInexpressible: c6.declaredInexpressible, unruled: c6.unruled,
      detail: c6.detail, failures: c6.failures,
    },
    bindOKNotFolded: {
      note: "bindOK is a VERIFIED OUTCOME inside the closure, never a cause. If it were folded into a cause, the over-price would equal it.",
      bindOK, overPriceEqualsBindOK: (declaredRuled - residual) === bindOK,
    },
  }
  const arg = process.argv.find((a) => a.startsWith("--json="))
  const dest = arg ? arg.slice(7) : "validation/m14/measurements/rust-r8/clause-verify.json"
  writeFileSync(dest, JSON.stringify(out, null, 2) + "\n")
  console.log(`rust-clause-verify -> ${dest}`)
  console.log(`  clause 3: ${c3.ok ? "ok" : "FAIL"}  target ${residual} (ambDecl ${ambDecl} + unresolved ${unresolved})  declaredRuled ${declaredRuled}  over-price ${declaredRuled - residual}`)
  console.log(`  clause 6: ${c6.ok ? "ok" : "FAIL"}  ${c6.produced} produced · ${c6.declaredInexpressible} not-expressible · ${c6.refuted} refuted · unruled ${c6.unruled.length}`)
  if (!c3.ok) for (const f of c3.failures) console.log(`    c3: ${f}`)
  if (!c6.ok) for (const f of c6.failures) console.log(`    c6: ${f}`)
  process.exit(c3.ok && c6.ok ? 0 : 1)
}

main().catch((e) => { console.error(e); process.exit(1) })
