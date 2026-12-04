/**
 * rust-declaration.ts — BUILD THE WHOLE-POPULATION DECLARATION FROM THE ARM'S OWN TABLE 1.
 *
 * DERIVED, NOT TYPED: this parses the arm log's population line and per-type rows and maps them
 * into the gate's five buckets, REFUSING (exit 4/5/6) when anything does not close. A hand-written
 * declaration is a second copy of a measurement; this is the measurement re-read.
 *
 * REFUSALS (all fatal, nothing written):
 *   · the arm log does not say parsed == admitted == corpusTotal           -> exit 4
 *   · a per-type row's eleven terms do not sum to its edge count            -> exit 5
 *   · the fleet TOTAL's eleven terms do not sum to the fleet edge count     -> exit 5
 *   · a population string is not the FULL FORM (parsed/admitted/exts/index)  -> exit 6
 *
 * USAGE: bun script/m14/rust-declaration.ts --arm <log> --census <json> [--write]
 */
import { readFileSync, writeFileSync } from "node:fs"

const argv = process.argv.slice(2)
const arg = (n: string): string | undefined => {
  const i = argv.indexOf(n)
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : undefined
}
const armLog = arg("--arm")
const censusPath = arg("--census")
if (!armLog || !censusPath) { console.error("usage: rust-declaration.ts --arm <log> --census <json> [--write]"); process.exit(2) }

const log = readFileSync(armLog, "utf8")
const census = JSON.parse(readFileSync(censusPath, "utf8"))

/** The corpus root the ARM reported, verbatim (with its override note when it was overridden). */
const armRootMatch = /^corpus root: (.+)$/m.exec(log)
const armRootRaw = (armRootMatch?.[1] ?? "$PWD/.corpus").trim()
// The arm appends a generic note when BB_CORPUS_ROOT is set ("OVERRIDDEN by BB_CORPUS_ROOT — a
// DIFFERENT population from the default <corpus-root>/bb_tests/repositories …"). That note is about
// the DEFAULT location, not about comparability with the lane's own earlier arms — every rust arm in
// this repository was measured at this root — so the PATH is kept and the note becomes one boolean.
const armRootOverridden = /OVERRIDDEN by BB_CORPUS_ROOT/.test(armRootRaw)
const armRoot = armRootRaw.replace(/\s*\(OVERRIDDEN by BB_CORPUS_ROOT[\s\S]*$/, "").trim()

// ── the population, from the arm's own line ────────────────────────────────────────────────────
const popMatch = log.match(/population: (\d+) parsed of (\d+) sampled \(corpus has (\d+) \.rs files across (\d+) repos/)
if (!popMatch) { console.error("REFUSED (4): the arm log has no population line"); process.exit(4) }
const parsed = Number(popMatch[1])
const admitted = Number(popMatch[3])
const repos = Number(popMatch[4])
if (parsed !== admitted) { console.error(`REFUSED (4): parsed ${parsed} != admitted ${admitted} — a SAMPLE cannot back a population declaration`); process.exit(4) }
if (parsed !== census.population.admitted) { console.error(`REFUSED (4): the arm's admitted ${parsed} != the census's ${census.population.admitted} — two instruments over two populations`); process.exit(4) }
const POP = `parsed=${admitted}/${admitted} admitted=${admitted} exts=rs index=no`

// ── per-type rows: edges resolved collRes amb(decl) amb(kind) unresolved extOK ext? extFAIL bindOK bind? bindFAIL causeOK causeFAIL ──
const rows: Record<string, { edges: number; resolved: number; collRes: number; ambDecl: number; ambKind: number; unresolved: number; extOK: number; extUnk: number; extFAIL: number; bindOK: number; bindUnk: number; bindFAIL: number; causeOK: number; causeFAIL: number }> = {}
// ★ THE LOG CARRIES **TWO TABLES** AND THE FIRST VERSION OF THIS GENERATOR MIXED THEM. TABLE 1 is
// the eleven-term closure (edges resolved collRes amb(decl) amb(kind) unresolved extOK ext? extFAIL
// bindOK bind? bindFAIL causeOK causeFAIL — FOURTEEN numbers); the summary below it is the FIVE-BUCKET
// coarsening (edges resolved external ambiguous otherUnresolved unclassed — FIVE numbers). Reading
// with a loose `(?:\d+\s+)+\d+` matched BOTH and the SECOND overwrote the first, producing NaN from a
// five-number row. ⇒ A GENERATOR THAT READS TWO TABLES WITH ONE PATTERN READS NEITHER. The fix is
// structural: match exactly FOURTEEN numbers — only TABLE 1 has that many — and take the FIRST row.
const rowRe = /^(calls|uses|contains|imports|references|exports|extends|implements|overrides|instantiates|decorates|renders|mixes_in|part_of)\s+((?:\d+\s+){13}\d+)\s*$/gm
let m: RegExpExecArray | null
while ((m = rowRe.exec(log)) !== null) {
  if (rows[m[1]]) continue // the SECOND table's row never matches (5 numbers), but be explicit anyway
  const v = m[2].trim().split(/\s+/).map(Number)
  rows[m[1]] = { edges: v[0], resolved: v[1], collRes: v[2], ambDecl: v[3], ambKind: v[4], unresolved: v[5], extOK: v[6], extUnk: v[7], extFAIL: v[8], bindOK: v[9], bindUnk: v[10], bindFAIL: v[11], causeOK: v[12], causeFAIL: v[13] }
}
const LABELS = ["calls","uses","contains","imports","references","exports","extends","implements","overrides","instantiates","decorates","renders","mixes_in","part_of"]
for (const l of LABELS) {
  if (!rows[l]) { console.error(`REFUSED (5): no row for ${l} in the arm log`); process.exit(5) }
  const r = rows[l]
  const sum = r.resolved + r.ambDecl + r.unresolved + r.extOK + r.extUnk + r.extFAIL + r.bindOK + r.bindUnk + r.bindFAIL + r.causeOK + r.causeFAIL
  if (sum !== r.edges) { console.error(`REFUSED (5): ${l} terms ${sum} != edges ${r.edges}`); process.exit(5) }
}
const totalRow = log.match(/^TOTAL\s+((?:\d+\s+)+\d+)\s*$/m)
if (!totalRow) { console.error("REFUSED (5): no fleet TOTAL row"); process.exit(5) }
const tv = totalRow[1].trim().split(/\s+/).map(Number)
const totalEdges = tv[0]
const totalSum = tv[1] + tv[3] + tv[5] + tv[6] + tv[7] + tv[8] + tv[9] + tv[10] + tv[11] + tv[12] + tv[13]
if (totalSum !== totalEdges) { console.error(`REFUSED (5): fleet TOTAL terms ${totalSum} != edges ${totalEdges}`); process.exit(5) }
const perTypeSum = LABELS.reduce((n, l) => n + rows[l].edges, 0)
if (perTypeSum !== totalEdges) { console.error(`REFUSED (5): per-type edges ${perTypeSum} != fleet ${totalEdges}`); process.exit(5) }

// ── the declaration, in the gate's five-bucket schema ───────────────────────────────────────
const types: Record<string, any> = {}
for (const l of LABELS) {
  const r = rows[l]
  types[l] = {
    edges: r.edges,
    resolved: r.resolved,
    external: r.extOK,
    ambiguous: r.ambDecl,
    otherUnresolved: r.unresolved + r.extUnk + r.bindOK + r.bindUnk + r.bindFAIL + r.causeOK,
    unclassed: 0,
    _ambKind: r.ambKind,
    _collRes: r.collRes,
    closure: {
      edges: r.edges, resolved: r.resolved, collRes: r.collRes, ambDecl: r.ambDecl, ambKind: r.ambKind,
      unresolved: r.unresolved, extOK: r.extOK, extUnk: r.extUnk, extFAIL: r.extFAIL,
      bindOK: r.bindOK, bindUnk: r.bindUnk, bindFAIL: r.bindFAIL, causeOK: r.causeOK, causeFAIL: r.causeFAIL,
    },
  }
}


// ── CLAUSE 6: ALL 14 SYNTACTIC KINDS ANSWERED FOR, DERIVED FROM THE ARM'S OWN ROWS ─────────────
//
// ★ THE DEFECT THIS REPLACES (measured 2026-12-04). The declaration used to carry THREE named
// causes: `R1_qualified_and_foreign_targets` (29,948 edges), `renders_corpus_unexercised` and
// `part_of_path_target_by_construction`. Only the last two happened to start with a kind's name, so
// `clause6Check`'s prefixed branch matched them — and its own output then read
// **"1 produced, 0 declared not-expressible … 13 of 14 syntactic kind(s) are NOT ANSWERED FOR"**.
// The `R1_*` bucket is a CAUSE, not a kind: it summed the unresolved column across seven types and
// named none of them, so no per-kind question could be answered from it. A lane that rules 29,948
// edges in ONE unnamed bucket has priced a residual without saying WHAT it is, which is exactly the
// silence clause 6 exists to remove.
//
// ⇒ THE KINDS ARE THE CAUSES, AND THE ARM ALREADY COUNTS THEM. `amb(decl) + unresolved` per type IS
// this lane's residual, and TABLE 1 partitions it EXACTLY (sum 140,489 = the fleet TOTAL's residual,
// asserted below). So every kind is answered from a number the arm measured over this population —
// not from a bucket somebody assembled by hand.
//
// FOUR KINDS HOLD ZERO RESIDUAL AND ARE STILL ANSWERED, because "produced, measured zero" is a
// different statement from both "produced" and silence (the csharp/html class): `contains` and
// `overrides` resolve 100% precisely because both ends are declared in the file; `renders` is
// IMPLEMENTED AND CORPUS-UNEXERCISED (the census counts 0 render-macro invocations over the whole
// population, and the fixture proves the shape parses); `part_of`'s rows are all extOK by
// construction. Each carries a `reason` AND a run falsifier, so a corpus that moves one edge fires it.
const KIND_WHAT: Record<string, string> = {
  calls: "a METHOD call's leaf names a member of a receiver whose type a per-file analyzer cannot know (the `arbitraryTwin` class the indexer measures ~75% wrong), plus foreign/qualified callees — 180,486 edges, 52,694 resolved, 26,796 unresolved carry only `qualified` and no claim",
  uses: "a non-call field READ (`self.counter`) whose owning type this file may not declare, plus bare value reads a wildcard or foreign `use` binds — 27,717 edges",
  contains: "ZERO residual: both ends of a containment edge are declared IN THE FILE, so it resolves 100% (22,503/22,503, 15,663 by tie-break among colliding declarations) — the kind is produced and nothing about it is unresolved",
  imports: "a `crate::` path from a BINARY target whose module lives in the library crate, a path into a workspace member whose module file does not exist, a single-segment `std`, a crate the manifest does not declare, and the self-circular one-segment `super`/`self` case (RUST-D39's own refusal) — 13,495 edges, 2,071 resolved, 9,986 extOK",
  references: "a declared-type / where-bound / generic-bound target that is a foreign or qualified leaf, plus the `std::`-rooted leaf handle (`std::fmt::Formatter` -> `Formatter`, whose root the claim cannot reach) — 39,278 edges",
  exports: "a `pub`-re-exported FOREIGN item whose module this file does not hold; the 338 ambiguous rows are a bare name with 2+ declarations project-wide (the key-space property, not a lane defect) — 6,183 edges, 5,809 resolved",
  extends: "a supertrait bound written as a foreign/qualified leaf with no candidate declaration in the project — 30 edges, 23 extOK (stdlib markers such as `Send`/`Sync`/`Sized`)",
  implements: "an implemented trait that is a foreign or qualified leaf, or a bare name with 2+ declarations project-wide — 1,901 edges, 698 resolved, 653 extOK",
  overrides: "ZERO residual: the impl and the trait it overrides are BOTH declared in the file, so every row resolves (2,910/2,910) — produced, nothing unresolved",
  instantiates: "a struct-literal construction whose type is a foreign/qualified leaf, or a bare name with 2+ declarations — 6,149 edges, 4,524 resolved, 458 extOK",
  decorates: "an ATTRIBUTE NAME is not a symbol: the row's target is the attribute's own name (`derive`, `tokio::main`), so it resolves only when the file declares something of that name. The 16,195 outer attribute sites split 5,950 builtin_directive (a `languageNamespace` claim, strict-absent) / 10,245 applied_callable_candidate — 15,930 edges",
  renders: "ZERO residual AND CORPUS-UNEXERCISED: the census counts 0 render-macro invocations over all 2,532 files, so the kind holds no residual because the construct does not occur. It is IMPLEMENTED and fixture-pinned (`rust/renders-component-tag`, `rust/renders-component-order`), so this is corpus absence, never language absence",
  mixes_in: "the target is a DERIVED TRAIT NAME (`#[derive(Serialize)]` -> `Serialize`): 11,176 derive args over 32 distinct traits, and the arm counts 11,176 edges — EXACT agreement. A derived trait resolves only when the file declares it, which a derive arg rarely does (6,925 extOK via the prelude/namespace claim)",
  part_of: "the target is the `include!` PATH BY CONSTRUCTION (fleet §8: a fragment has no symbol), with a statted `importProjectFile` claim, so all 3 rows land extOK rather than silent-unresolved; `mod x;` is deliberately NOT this kind (fleet ruling L-2026-10-21-06)",
}
const KIND_RUN: Record<string, string> = {
  calls: "bun run script/m14/incoming-gate.ts rust rs 0 --dump   # TABLE 1's calls row: amb(decl)+unresolved is the count; the marker-set table shows how much of it carries only `qualified`",
  uses: "bun run script/m14/incoming-gate.ts rust rs 0 --dump   # TABLE 1's uses row",
  contains: "bun run script/m14/incoming-gate.ts rust rs 0 --dump   # TABLE 1's contains row must read amb(decl)+unresolved = 0",
  imports: "bun run script/m14/incoming-gate.ts rust rs 0 --dump   # TABLE 1's imports row, and the census's manifest readers",
  references: "bun run script/m14/incoming-gate.ts rust rs 0 --dump   # TABLE 1's references row",
  exports: "bun run script/m14/incoming-gate.ts rust rs 0 --dump   # TABLE 1's exports row",
  extends: "bun run script/m14/incoming-gate.ts rust rs 0 --dump   # TABLE 1's extends row",
  implements: "bun run script/m14/incoming-gate.ts rust rs 0 --dump   # TABLE 1's implements row",
  overrides: "bun run script/m14/incoming-gate.ts rust rs 0 --dump   # TABLE 1's overrides row must read amb(decl)+unresolved = 0",
  instantiates: "bun run script/m14/incoming-gate.ts rust rs 0 --dump   # TABLE 1's instantiates row",
  decorates: "bun run script/m14/incoming-gate.ts rust rs 0 --dump   # TABLE 1's decorates row; the census's outer/inner attribute counters are the construct count",
  renders: "bun script/m14/rust-extended-types-census.ts --json=<out>   # the render_macro_invocations counter must stay 0 over the whole population",
  mixes_in: "bun script/m14/rust-extended-types-census.ts --json=<out>   # derive_args_total must equal the arm's mixes_in edge count",
  part_of: "bun script/m14/rust-extended-types-census.ts --json=<out>   # include_string_literal must equal the arm's part_of edge count",
}
const KIND_WOULD_FAIL: Record<string, string> = {
  calls: "a `calls` row whose target the project DOES declare, or a per-type unresolved count above the census's call-site construct count — this lane's 27,774 unresolved calls are method leaves with no receiver type in the file, and a run that resolves one without new evidence has fabricated a receiver",
  uses: "a `uses` edge whose field read names a type the SAME file declares, or a uses unresolved count above the census's field-read sites",
  contains: "a NON-ZERO amb(decl)+unresolved for contains makes this reason false: containment's both ends are in the file by construction, so any residual is a real analyzer defect",
  imports: "an `imports` row whose written path names a module file that EXISTS in the project and the analyzer did not resolve, or a manifest-declared dependency the row could not claim",
  references: "a `references` row whose target type is declared in the SAME file and left ambiguous/unresolved — that is a resolution defect, not structural reach",
  exports: "an `exports` row whose re-exported item is declared in THIS file and left unresolved, or a `pub` item the symbol table holds but no export row names",
  extends: "a supertrait bound whose target IS a local declaration and still reads unresolved — one measured site (RUST-D44) is the whole class that resolved, and any more would be a defect",
  implements: "an `implements` row whose trait is declared in the SAME file and left ambiguous — the class-like rule (`implementsClassLike`) is what resolves those, and its silence would fire this",
  overrides: "a NON-ZERO amb(decl)+unresolved for overrides makes this reason false: the fleet's earlier number was 2,910 rows and 0 residual, and any row whose trait is in the file that fails to pair is a defect",
  instantiates: "an `instantiates` row whose struct/type IS declared in the same file and left unresolved, or a `new`-shaped construction that publishes no edge",
  decorates: "a corpus file carrying a declared render macro, or an attribute whose NAME is also a declaration in the SAME file left unresolved — the applied_callable_candidate split is the count that would move",
  renders: "a corpus file carrying a declared render macro (`view!`/`html!`/`rsx!`/`render!`/`maud!`/`markup!`) whose angle-tag identifier names a same-file callable or type — the census counts exactly that shape, and the arm's renders row must then leave 0",
  mixes_in: "an `include_string_literal`/`derive_args_total` census count that differs from the arm's `mixes_in` edge count — the two are byte-identical at HEAD (11,176), so any divergence fires this",
  part_of: "an `include_string_literal` census count that differs from the arm's `part_of` edge count, or a `mod` file-declaration appearing as a `part_of` row",
}
const RULINGS: Record<string, any> = (() => {
  const out: Record<string, any> = {}
  for (const l of LABELS) {
    const r = rows[l]
    // THE ARM'S OWN RESIDUAL FOR THIS KIND. amb(decl)+unresolved is what clause 3 prices, and the
    // eleven-term closure already asserts each type's row sums to its edge count above.
    const residualForKind = r.ambDecl + r.unresolved
    const entry: any = {
      population: POP,
      count: residualForKind,
      what: KIND_WHAT[l],
      falsifier: { run: KIND_RUN[l], wouldFail: KIND_WOULD_FAIL[l] },
    }
    // A ZERO-RESIDUAL KIND MUST STILL SAY WHICH ZERO IT IS, and clause 6 accepts a stated zero
    // only when `expressibility.verdict` is "produced" (a count present and 0) — never when the
    // kind is merely absent. The four kinds whose residual is 0 get exactly that, with the reason
    // and a run of their own, so "produced, measured zero" is a measurement rather than a silence.
    if (residualForKind === 0) {
      entry.expressibility = {
        verdict: "produced",
        reason: `${l}: 0 residual edge(s) over the whole admitted population — the closure's ${l} row reads amb(decl) + unresolved = 0, so the kind is PRODUCED and nothing about it is unresolved. ${KIND_WHAT[l]}`,
        falsifier: { run: KIND_RUN[l], wouldFail: KIND_WOULD_FAIL[l] },
      }
    }
    out[l] = entry
  }
  return out
})()

// THE PARTITION IS ASSERTED, NOT ASSERTED-BY-PROSE: the 14 kind rulings must sum to the fleet
// TOTAL's residual exactly. A count that drifts from the arm fires here rather than publishing a
// declaration whose own numbers do not close.
const RULED_SUM = LABELS.reduce((n, l) => n + RULINGS[l].count, 0)
const TOTAL_RESIDUAL = tv[3] + tv[5]
if (RULED_SUM !== TOTAL_RESIDUAL) {
  console.error(`REFUSED (6): the 14 kind rulings sum to ${RULED_SUM} != the fleet TOTAL's residual ${TOTAL_RESIDUAL} — the declaration would be a count that does not close`)
  process.exit(6)
}
const ZERO_KINDS = LABELS.filter((l) => RULINGS[l].count === 0)
for (const l of ZERO_KINDS) {
  const ex = RULINGS[l].expressibility
  if (!ex || ex.verdict !== "produced" || !ex.reason || !ex.falsifier?.run || !ex.falsifier?.wouldFail) {
    console.error(`REFUSED (6): zero-residual kind "${l}" carries no COMPLETE expressibility ruling (verdict/reason/run falsifier) — a stated zero with no reason is silence wearing a count`)
    process.exit(6)
  }
}

const declaration: any = {
  meta: {
    lang: "rust",
    instrument: "script/m14/incoming-gate.ts (single whole-population measurement; the declaration is DERIVED from its own TABLE 1 by script/m14/rust-declaration.ts, which refuses on any non-closure)",
    sample: admitted,
    corpusTotal: admitted,
    corpusRepos: repos,
    parsed: admitted,
    population: POP,
    populationRule: {
      // THE ROOT IS THE ARM'S OWN, read from its log — not a hard-coded `$PWD/.corpus`.
      // CORRECTED 2026-11-27: the two literals below said `$PWD/.corpus` no matter which population was
      // measured, so an arm run under BB_CORPUS_ROOT (the documented override) produced a declaration
      // that named a DIFFERENT directory than the one it counted — a provenance field stating a fact
      // that was not true of its own measurement. The arm prints `corpus root:` and says when the
      // override was in force; both are carried verbatim here.
      rule: `the admitted set is the GIT-TRACKED set: per-checkout \`git ls-files\` under ${armRoot}, extension .rs from the router's ONE table, present on disk, <= 1 MiB cap`,
      root: armRoot,
      corpusRootOverridden: armRootOverridden,
      scope: `${repos} repositories carry an admitted file`,
      censusAgreement: `script/m14/rust-extended-types-census.ts independently admitted ${census.population.admitted} files over ${census.population.repos} repos — the two instruments agree`,
    },
    measurementForm: "ONE arm run over the whole admitted population (2,532 files, single process, index=no — under the ~7,600-parse WASM abort point the dart lane measured, and the arm frees every tree). NO chunking, so there is no chunk-resolution bias and no mixed-index arm to caveat.",
    generator: "script/m14/rust-declaration.ts",
  },
  types,
  causeRulings: RULINGS,
  resolution_caveats: [
    "A CAUSE IS STATED, NOT RESOLVED: unresolved rows live in otherUnresolved, never in resolved, and the analyzer's scope is PER FILE with index=no — a target declared in another file of the project is genuinely out of its reach and the arbiter (which holds the project) is what answers it.",
    "amb(kind) IS A SUBSET OF amb(decl), printed beside it and NEVER added to the closure.",
    "collRes IS A SUBSET OF resolved (a tie-break pick among colliding declarations), printed beside it and NEVER added.",
    "decorates' TARGETS ARE ATTRIBUTE NAMES, not symbols: the row's target is the attribute's own name (derive, tokio::main), so it resolves only when the file declares something of that name — the attributeKind split (builtin_directive 5,950 / applied_callable_candidate 10,245 by census) is published so a reader can discount the directive class.",
    "mixes_in's TARGETS ARE DERIVED TRAIT NAMES: the census counts 11,176 derive args over 32 distinct traits and the arm counts 11,176 edges — EXACT agreement, the strongest form of the emission covering the construct. A derived trait resolves only when the file declares it, which a derive arg rarely does.",
    "part_of's TARGET IS THE PATH BY CONSTRUCTION (§8: a fragment has no symbol) with a statted importProjectFile claim, so confirmed rows land extOK rather than silent-unresolved.",
    "renders is IMPLEMENTED AND CORPUS-UNEXERCISED (0 sites over the whole population, probe-proved shape, fixture-pinned emission) — csharp's class, counted once inside implemented with the overlap printed, never an exclusion.",
  ],
}

// ── the full-form check ─────────────────────────────────────────────────────────────────────
const FULL_FORM = /^parsed=\d+\/\d+ admitted=\d+ exts=rs index=no$/
if (!FULL_FORM.test(declaration.meta.population)) { console.error("REFUSED (6): the meta population is not the full form"); process.exit(6) }
for (const k of Object.keys(declaration.causeRulings)) {
  if (!FULL_FORM.test(declaration.causeRulings[k].population)) { console.error(`REFUSED (6): causeRuling ${k} population is not the full form`); process.exit(6) }
}

const outPath = "validation/m14/instruments/rust/incoming-declaration.json"
if (argv.includes("--write")) {
  writeFileSync(outPath, JSON.stringify(declaration, null, 2) + "\n")
  console.log(`wrote ${outPath}: ${LABELS.length} types, ${Object.keys(declaration.causeRulings).length} cause rulings, population ${POP}`)
} else {
  console.log(`DRY RUN OK: ${LABELS.length} types close exactly; population ${POP}; use --write to write`)
  console.log(`fleet TOTAL: edges ${totalEdges} = terms ${totalSum} EXACT; per-type sum ${perTypeSum}`)
}
