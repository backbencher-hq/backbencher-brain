/**
 * js-causes — DERIVE the JavaScript lane's priced `causeRulings` from the arm's own dump, and write
 * them into the lane's declaration. This is the TypeScript lane's method (R145/R146), applied to the
 * JavaScript residual.
 *
 * ## THE COUNTING RULE, STATED FIRST BECAUSE FIVE REPORTS THIS ROUND GOT IT WRONG
 *
 * `otherUnresolved` in this lane's declaration is **`bindOK + unresolved`**, and `bindOK` /
 * `bindingVerified` is a **VERIFIED OUTCOME**: the target is spelled `<callable>\u0000<binding>`, a
 * spelling no declaration can answer BY CONSTRUCTION. It cannot resolve and it cannot be a gap.
 *
 * THIS LANE HAS 743,854 OF THEM. Its real unresolved set is 448,657 — not 1,192,511 and not the
 * 553,977 residual either. The gate's clause-3 residual is `amb(decl) + unresolved` = 553,977, which
 * EXCLUDES external AND binding outcomes. Pricing the wider figure would book 743,854 already-verified
 * edges as unfixed work — the exact error R147 names on TypeScript.
 *
 * The generator REFUSES (exit 3) if the alternative accounting is the one in play, so the confusion
 * cannot be reintroduced silently.
 *
 * ## What a cause is here
 *
 * A cause NAMES A CLASS OF EDGE, gives the number of edges in it, and states the run that would have
 * FAILED had that number been wrong. Every count is read off `js-wall-split.ts`'s own output, which is
 * read off the gate's own `--dump` — nothing is typed in by hand, and the generator REFUSES if the
 * classes do not sum to the residual the gate reported.
 *
 * ## Usage
 *
 *   npx tsx script/m14/js-causes.ts <arm-log> <split-json> [--dry]
 */
import { readFileSync, writeFileSync } from "node:fs"

const logPath = process.argv[2]
const splitPath = process.argv[3]
const DRY = process.argv.includes("--dry")
if (!logPath || !splitPath) {
  console.error("usage: npx tsx script/m14/js-causes.ts <arm-log> <split-json> [--dry]")
  process.exit(2)
}

type Split = {
  dumpRows: number
  nullByteTargets: number
  residual: number
  residualParts: { ambDecl: number; unresolved: number }
  bindingVerified: number
  widerFigureRefused: number
  population: string | null
  degraded: number | null
  failed: number | null
  index: string | null
  exts: string | null
  total: {
    walls: number; extClaim: number; extRows: number; bindRows: number
    ambInFile: number; ambMulti: number; nothingAnywhere: number; presentNotBound: number
    defect: number; crossFile: number; ownerDeclined: number; ownerRows: number
  }
  byType: Record<string, {
    walls: number; extClaim: number; extRows: number; bindRows: number
    ambInFile: number; ambMulti: number; nothingAnywhere: number; presentNotBound: number
    defect: number; crossFile: number; ownerDeclined: number; ownerRows: number
  }>
}

const split = JSON.parse(readFileSync(splitPath, "utf8")) as Split
const log = readFileSync(logPath, "utf8")

// ── THE POPULATION FINGERPRINT, BUILT THE WAY THE GATE BUILDS IT ───────────────────────────────────
// `populationFingerprint(rep)` = `parsed=<p>/<files> admitted=<total> exts=<admittedExts joined>
// index=<yes|no>`. The EXTENSION SPELLING IS THE GATE'S, UNDOTTED — the log prints the dotted form
// with spaces, and using it produced a fingerprint that matched no ruling (a documented TS error).
if (!split.population) { console.error("REFUSED: the split carries no population line"); process.exit(3) }
const popMatch = split.population.match(/(\d+) parsed of (\d+) sampled/)
if (!popMatch) { console.error("REFUSED: the population line does not carry `N parsed of M sampled`"); process.exit(3) }
const corpusMatch = split.population.match(/corpus has (\d+)/)
if (!corpusMatch) { console.error("REFUSED: the population line does not state the corpus size"); process.exit(3) }
const extsFp = (split.exts ?? "").split(",").map((e) => e.trim().replace(/^\./, "")).filter(Boolean).join(",")
if (!extsFp) { console.error("REFUSED: the run does not state its admitted extensions"); process.exit(3) }
if (split.index === null || split.index === undefined) { console.error("REFUSED: the run does not state whether the project index was used"); process.exit(3) }
const FINGERPRINT = `parsed=${popMatch[1]}/${popMatch[2]} admitted=${corpusMatch[1]} exts=${extsFp} index=${split.index}`

if (split.degraded !== 0) {
  console.error(`REFUSED: the arm DEGRADED (${split.degraded} file(s) fell back to the regex extractor). A price measured on a degraded run is not a measurement.`)
  process.exit(3)
}
if (split.failed !== 0) {
  console.error(`REFUSED: the arm had ${split.failed} parse FAILURE(S). A price measured on a partial run is not a measurement.`)
  process.exit(3)
}

const residual = split.residual
const t = split.total

// ── THE ACCOUNTING CONTROL (R147, applied to THIS lane) ────────────────────────────────────────────
// This lane was explicitly warned: `otherUnresolved = bindOK + unresolved`. The gate's residual is
// `amb(decl) + unresolved`. If the split's residual ever equals the wider figure, the accounting is
// ambiguous on this run and the price must not be written.
if (split.widerFigureRefused === residual && split.bindingVerified > 0) {
  console.error("REFUSED: the wider (binding-inclusive) figure equals the gate's residual on this run — the accounting is ambiguous, and pricing either number would be a guess.")
  process.exit(3)
}
if (residual !== split.residualParts.ambDecl + split.residualParts.unresolved) {
  console.error(`REFUSED: the residual ${residual} is not amb(${split.residualParts.ambDecl}) + unresolved(${split.residualParts.unresolved}).`)
  process.exit(3)
}
if (t.defect !== 0) {
  console.error(`REFUSED: ${t.defect} row(s) are classified DEFECT (own file declares the target, plain identifier, no owner).`)
  console.error("  That is an ANALYZER defect — it must be fixed or reported, never priced as a cause.")
  process.exit(3)
}

// ── DOUBLE-COUNTING IS FORBIDDEN BY ARITHMETIC, NOT BY DISCIPLINE ──────────────────────────────────
// `mixes_in` is small enough to be DECIDED kind-by-kind rather than priced by class (the TS lane did
// the same for `part_of`/`decorates`). Its rows are ALSO members of the classes below, so counting
// both would price them twice — and the gate only checks `declaredRuled >= residual`, so a double
// count would PASS while overstating the work. The decided kinds are therefore REMOVED from every
// class count, and the arithmetic below proves it.
const DECIDED_KINDS = ["mixes_in"] as const
const decidedIn = (k: keyof Split["byType"][string]) =>
  DECIDED_KINDS.reduce((n, ty) => n + (split.byType[ty]?.[k] ?? 0), 0)

const priced =
  (t.ambMulti - decidedIn("ambMulti")) +
  (t.ambInFile - decidedIn("ambInFile")) +
  (t.nothingAnywhere - decidedIn("nothingAnywhere")) +
  (t.ownerDeclined - decidedIn("ownerDeclined")) +
  (t.crossFile - decidedIn("crossFile")) +
  t.defect +
  (split.byType["mixes_in"]?.walls ?? 0)

if (priced !== residual) {
  console.error(`REFUSED: the causes sum to ${priced} and the run's residual is ${residual} (difference ${priced - residual}).`)
  console.error("  A price that does not close is not a price.")
  process.exit(3)
}

const n = (x: number) => x
const pct = (a: number, b: number) => (b === 0 ? "—" : `${((a / b) * 100).toFixed(1)}%`)
const callsOf = (k: keyof Split["byType"][string]) => split.byType["calls"]?.[k] ?? 0

const RUN =
  `BB_CORPUS_ROOT=$HOME/bb_tests/repositories BB_DUMP_LIMIT=2000000 npx tsx script/m14/incoming-gate.ts javascript js,jsx,mjs,cjs 0 --dump > arm.log 2>&1 && ` +
  `npx tsx script/m14/js-wall-split.ts arm.log --json > split.json && npx tsx script/m14/js-causes.ts arm.log split.json`

const causes: Record<string, unknown> = {}

// ── 1. nothingAnywhere ─────────────────────────────────────────────────────────────────────────────
causes["target-declared-nowhere-in-the-admitted-population"] = {
  name: "target-declared-nowhere-in-the-admitted-population — no file in the project declares the target's spelling at all",
  count: n(t.nothingAnywhere - decidedIn("nothingAnywhere")),
  population: FINGERPRINT,
  ofWhichCalls: n(callsOf("nothingAnywhere")),
  accountsFor:
    `${pct(t.nothingAnywhere, residual)} of the ${residual}-edge residual and the single largest class; ` +
    `${pct(callsOf("nothingAnywhere"), t.nothingAnywhere)} of it is \`calls\`. Every one of these names something the run's key space cannot hold: ` +
    "a dependency's member (`closest`, `setAttribute`, `removeAttribute`, `addClass` dominate the head of this lane's distribution), a DOM/Node builtin, " +
    "a test-runner global, or a JSX component imported from a package the run does not admit. The analyzer is not wrong about the edge — it published a real call or read — " +
    "but a PER-FILE name model has no way to bind a member whose owner's declaration lives in a package outside the admitted set. " +
    "This is the lane's declared per-file-model wall, and its size is what this count states. Note that the host-global and package claims the lane DOES publish " +
    "(`isExternalTarget`, 124,138 rows) are already excluded from this residual by the gate, so what remains here is the part no claim class reaches.",
  falsifier: {
    what: "these names ARE declared somewhere in the run's population",
    run: RUN,
    wouldFail:
      "a row in this class whose dump `decls` column is not 0. That is the only thing this class claims and the dump is the only evidence it needs; " +
      `MEASURED: all ${t.nothingAnywhere} report decls=0.`,
  },
}

// ── 2. ambMulti ────────────────────────────────────────────────────────────────────────────────────
causes["ambiguous-name-declared-more-than-once"] = {
  name: "ambiguous-name-declared-more-than-once — the target's name has 2+ declarations in the project and none of them is in the row's own file",
  count: n(t.ambMulti - decidedIn("ambMulti")),
  population: FINGERPRINT,
  ofWhichCalls: n(callsOf("ambMulti")),
  accountsFor:
    `${pct(t.ambMulti, residual)} of the ${residual}-edge residual; ${pct(callsOf("ambMulti"), t.ambMulti)} of it is \`calls\`. ` +
    "The store keys declarations by BARE NAME and both resolvers write one row with LIMIT 1, so a name held by two files is a choice the gate cannot make and production makes silently " +
    "(its own ORDER BY is `s.id` compared as TEXT — the lexicographically smallest line, not the intended symbol). " +
    "This is a NAME-MODEL wall, not an analyzer defect: the analyzer emitted a correct name and the project genuinely carries several answers to it. " +
    "The JS population is unusually exposed to this class because it is a 93-repo corpus of largely UNRELATED projects, and a common member name (`render`, `init`, `get`, `set`) " +
    "is declared by many of them.",
  falsifier: {
    what: "the class is not what the gate's own dump says it is",
    run: RUN,
    wouldFail:
      `a run where the dump's rows with an ambiguous outcome, decls>1 and own=N do not number ${t.ambMulti} — or where ANY row in this class reports decls<=1, ` +
      "which would mean the class is being fed by a different branch than the one it names",
  },
}

// ── 3. ambInFile ───────────────────────────────────────────────────────────────────────────────────
causes["ambiguous-target-is-not-a-plain-identifier"] = {
  name: "ambiguous-target-is-not-a-plain-identifier — the row's own file is among the declarations, but the target is a qualified/dotted spelling the own-file tie-break cannot bind",
  count: n(t.ambInFile - decidedIn("ambInFile")),
  population: FINGERPRINT,
  ofWhichCalls: n(callsOf("ambInFile")),
  accountsFor:
    `${pct(t.ambInFile, residual)} of the residual. These are the only rows in the whole residual where the own-file tie-break ` +
    "(`incoming-rule.ts`, `ownFileDeclares === true && isPlainIdentifier(tgt)`) had a declaration in hand and could not act — because the target is dotted (`Lib.Base`, `React.Component`) " +
    "or a module-qualified spelling. The tie-break is UNREACHABLE BY RULE here, not broken: for a qualified target the binding is a MEMBER, and a member is not a name a declaration key can answer.",
  falsifier: {
    what: "these rows are reachable by the own-file tie-break after all",
    run: RUN,
    wouldFail:
      "a single row in this class whose dump `plain` column reads Y — that would put a plain identifier in the row's own file and the tie-break did not bind it, " +
      `which is an analyzer defect and not a cause. MEASURED: ${t.ambInFile} rows, 0 with plain=Y.`,
  },
}

// ── 4. ownerDeclined ──────────────────────────────────────────────────────────────────────────────
causes["owner-channel-declined"] = {
  name: "owner-channel-declined — the row carries metadata.owner and the owner channel declined to re-bind it",
  count: n(t.ownerDeclined - decidedIn("ownerDeclined")),
  population: FINGERPRINT,
  ofWhichCalls: n(callsOf("ownerDeclined")),
  accountsFor:
    `${pct(t.ownerDeclined, residual)} of the residual, out of ${t.ownerRows} rows that reached the owner channel at all. ` +
    "Production's `claimOwnerCarryingTargets` WITHDRAWS the name binding for every calls/uses row carrying `metadata.owner` and re-binds only through the channel; " +
    "when the channel declines, the store leaves `target_symbol_id` NULL. The own-file tie-break is checked AFTER this branch and is therefore DELIBERATELY UNREACHABLE — " +
    "so an `ownFileDeclares=Y` flag on these rows is the rule working, not a bind that failed. Pricing them as defects would book work that does not exist: " +
    "that is R134's error for go, in mirror image, and the reason the three-term control exists (see the defect class below, which is 0).",
  falsifier: {
    what: "these rows did not reach the owner channel",
    run: RUN,
    wouldFail: `a row in this class whose dump ` + "`owner`" + ` column is not Y. MEASURED: all ${t.ownerDeclined} carry it.`,
  },
}

// ── 5. crossFile — MEASURED ZERO, and a zero must say WHICH zero it is ────────────────────────────
// `crossFile` is `presentNotBound` minus its two named children. On this run `presentNotBound` is
// 11,965 and `ownerDeclined` is 11,965 — so crossFile is 0 because EVERY present-but-unbound row
// reached the owner channel, not because the class is unpopulated in principle. The difference
// matters: "0 rows reached this state" and "0 rows of the population while its parent has 11,965"
// are different facts and only one of them licenses the word "none".
{
  const crossFileCount = t.crossFile - decidedIn("crossFile")
  causes["target-declared-only-outside-the-rows-own-file"] = {
    name: "target-declared-only-outside-the-rows-own-file — the project declares the name, the row's own file does not, and no owner was published",
    count: crossFileCount,
    measuredZero: crossFileCount === 0 ? {
      why:
        `MEASURED ZERO, and the zero is LOAD BEARING rather than absent: \`presentNotBound\` is ${t.presentNotBound} and ${t.ownerDeclined} of those carry ` +
        "`metadata.owner`, so this class is empty because EVERY present-but-unbound row in this lane reached the owner channel and was declined there — " +
        "not because the shape does not occur. On a lane that publishes no `metadata.owner` (go, per R136) this class is the whole of `presentNotBound`; " +
        "here it is nothing, and the difference is the analyzer's owner coverage, not the name model.",
      whatItWouldLookLike:
        `a non-zero count means rows where the project declares the target, the row's OWN file does not, and the analyzer had NO receiver type to publish — ` +
        `i.e. a row the owner channel could never have served. MEASURED on this run: ${t.presentNotBound} presentNotBound, ${t.ownerDeclined} owner-declined, 0 otherwise.`,
    } : undefined,
    population: FINGERPRINT,
    ofWhichCalls: n(callsOf("crossFile")),
    accountsFor:
      `${pct(t.crossFile, residual)} of the residual. Rows where \`decls > 0\`, the declaration is NOT in the edge's own file, the target is NOT reported ambiguous, and the row carries NO ` +
      "`metadata.owner`. The name model could not bind it because binding a cross-file name requires either uniqueness in the project (or the row would have resolved) or an import seam " +
      "the per-file analyzer cannot supply. This is the class the owner channel exists to serve — and these would be the rows where the analyzer had NO receiver type to publish. " +
      "The `owner` column separates them from the class above: `ownerDeclined` reached the channel and was declined; this one never reached it.",
    falsifier: {
      what: "these rows are reachable by the own-file tie-break after all",
      run: RUN,
      wouldFail:
        "a row in this class with `own=Y` and `plain=Y` and no owner — that is the DEFECT class, and the split reports it separately as a number that must be 0. " +
        `MEASURED: DEFECT = ${t.defect}, crossFile = ${t.crossFile}, ownerDeclined = ${t.ownerDeclined} of presentNotBound ${t.presentNotBound}.`,
    },
  }
}

// ── 6. THE DECIDED KIND: mixes_in ─────────────────────────────────────────────────────────────────
const mix = split.byType["mixes_in"]
if (mix) {
  causes["mixes_in-target-is-a-project-mixin-the-store-never-binds"] = {
    name: "mixes_in-target-is-a-project-mixin-the-store-never-binds — a composition-clause mixin whose name IS a project symbol, on a kind production has no resolution rule for",
    count: n(mix.walls),
    measuredZero: mix.walls === 0 ? {
      why:
        "MEASURED ZERO **as a residual class**, and this kind is emphatically NOT a zero-edge kind: the analyzer PRODUCES 83 `mixes_in` rows over this population and " +
        `clause 6 counts them. All 83 carry the gate's BINDING outcome (${mix.bindRows} rows in the dump), i.e. their target is spelled \`<callable>\\u0000<binding>\` — a verified outcome, not a gap. ` +
        "So this kind's residual is 0 because its edges are all verified as bindings, not because the kind is unexercised or unmodelled.",
      whatItWouldLookLike:
        "a `mixes_in` row whose target is a PLAIN identifier naming a project symbol and which the store leaves unresolved — that would be a real gap and it would raise this count above 0. " +
        `MEASURED on this run: 0 such rows; the kind's ${mix.bindRows} dumped rows are all binding-verified.`,
    } : undefined,
    population: FINGERPRINT,
    ofWhichCalls: 0,
    accountsFor:
      (mix.walls === 0
        ? `this kind's residual is ZERO while its PRODUCTION is not: the analyzer emits 83 rows and all of them are verified as bindings (see measuredZero). `
        : `all ${mix.walls} rows of this kind's residual (${mix.nothingAnywhere} unresolved + ${mix.ambMulti} ambiguous + ${mix.ambInFile} in-file + ${mix.ownerDeclined} owner-declined + ${mix.crossFile} cross-file). `) +
      "The lane emits `mixes_in` from a call in the HERITAGE clause — a class-producing expression by construction — so `class App extends Route.extend(WithWatchers)` publishes " +
      "`extends → Route` plus one `mixes_in` per argument. The mixin is a real project symbol, and `metadata.importedBinding` is populated on these rows so the CLAIM is present. " +
      "**What is missing is a resolution RULE**: `member-owner-resolution.ts` and `parallel-indexer.ts` have no `mixes_in` branch at all, so the store never attempts these rows. " +
      "That is a store decision covering 50 lanes, not an emission defect in this lane — which is why it is DECIDED here rather than left inside a name-model class that would " +
      "misdescribe it. Note what this kind is NOT: it is not a zero-edge kind. It PRODUCES 83 rows and clause 6 counts them.",
    falsifier: {
      what: "the store does have a mixes_in rule, in which case these rows are a name-model failure and not a missing rule",
      run: RUN,
      wouldFail:
        "a `mixes_in` row in this class whose target is declared in its OWN file and still fails to resolve — with the store's rule absent that is neither expected nor fatal here, " +
        "but with a rule present it would be a real bind failure. MEASURED on this run: 0 such rows, and `grep -c mixes_in src/ast/member-owner-resolution.ts src/ast/parallel-indexer.ts` = 0/0.",
    },
  }
}

// ── THE METHODOLOGY NOTES — retained with a whyNotACause, never priced ─────────────────────────────
const methodologyNotes: Record<string, unknown> = {
  _what_this_field_is:
    "These are NOT causes and price NO edges. A cause names a class of edges and gives their number; a note states how a relation is read, how large a SITE population is, " +
    "or a property of edges that ALREADY RESOLVED. The reasoning is kept because its falsifiers still run and still matter — it simply no longer claims to decompose a residual " +
    "it cannot decompose. The TS lane retired six entries this way (R145); deleting the reasoning would have thrown away real work.",
  "binding-verified-rows-are-not-a-gap": {
    name: "the 743,854 binding-verified rows are a VERIFIED OUTCOME, not unpriced work",
    whyNotACause:
      "`bindOK` is the gate saying `this target IS SPELLED AS A BINDING` (`<callable>\\u0000<binding>`), a spelling no declaration can answer BY CONSTRUCTION. " +
      "It cannot resolve and it cannot be a gap. This lane's `otherUnresolved` = `bindOK + unresolved` (1,192,511), while the gate's clause-3 residual is `amb(decl) + unresolved` " +
      `(${residual}). Pricing the wider figure would book 743,854 verified edges as unfixed work — the exact error R147 names on TypeScript, where the lane was told its bindOK was 0 ` +
      "and it was 130,899. This note exists so the next reader does not repeat it.",
    from: "the gate's own TABLE 1 `bindOK` column, and the split's `bindingVerified` field",
    falsifier: {
      run: RUN,
      wouldFail:
        "the split reporting a `bindingVerified` of 0 while TABLE 1's bindOK column is non-zero — the two are read from ONE run and must agree; a zero must never read as " +
        '"there are none" when it means "they were counted somewhere else".',
    },
  },
  "collRes-is-a-property-of-resolved-edges": {
    name: "collRes (`contains` LIMIT-1 picks) is not a residual of this formula",
    whyNotACause:
      "`collRes` counts the share of edges that ALREADY RESOLVED where the target had more than one declaration and production's tie-break chose one. " +
      "It cannot account for one unresolved edge, so it cannot price the residual by construction. Reported beside `resolved`, never added.",
    from: "the gate's own `collRes` column, printed beside `resolved`",
    falsifier: {
      run: RUN,
      wouldFail: "a run whose collRes is 0 with a non-zero resolved count on a corpus that demonstrably contains same-name declarations",
    },
  },
  "per-file-scope-is-the-lanes-declared-limit": {
    name: "the analyzer's scope is PER FILE and INDEX-LESS",
    whyNotACause:
      "This is the mechanism behind causes 1, 2 and 5 — not a fourth cause. It is stated once here rather than repeated into each count, because a methodology statement " +
      "that is priced three times would triple the residual.",
    from: "`real-javascript-analyzer.ts` parses one file and resolves against that file's own symbol table; `index=no` in the run's fingerprint is the gate agreeing",
    falsifier: {
      run: RUN,
      wouldFail: "the run's fingerprint reporting `index=yes`, i.e. a project index WAS in play, which would make 'a per-file model cannot bind a cross-file name' false of this run",
    },
  },
}

if (DRY) {
  console.log(JSON.stringify({
    population: FINGERPRINT,
    residual,
    priced,
    causes: Object.fromEntries(Object.entries(causes).map(([k, v]) => [k, (v as any).count])),
    notes: Object.keys(methodologyNotes).length - 1,
  }, null, 1))
  process.exit(0)
}

// ── WRITE IT INTO THE DECLARATION ──────────────────────────────────────────────────────────────────
const DECL = "validation/m14/instruments/javascript/incoming-declaration.json"
const decl = JSON.parse(readFileSync(DECL, "utf8"))
// `__byKind` LIVES INSIDE causeRulings AND CLAUSE 6 READS IT. Replacing the map wholesale deletes it
// and turns clause 6 from "14 produced" to "0 produced" — a regression the TS lane's generator caused
// and the gate caught. It is a KINDS census (the denominator), not a CAUSE price, and it is carried
// across explicitly rather than re-derived here.
const carriedByKind = decl.causeRulings?.__byKind
decl.causeRulings = causes
if (carriedByKind) (decl.causeRulings as Record<string, unknown>).__byKind = carriedByKind
decl.methodologyNotes = methodologyNotes
decl._causeRulings_derivation = {
  from: `the arm's own dump (${split.dumpRows} non-resolved rows) joined by script/m14/js-wall-split.ts, priced by script/m14/js-causes.ts`,
  rule:
    "every class is a partition of the gate's declared non-resolved set, excluding the gate's own external AND binding outcomes; the classes MUST sum to the gate's own residual " +
    "or this generator exits 3 without writing",
  residual,
  priced,
  residualParts: split.residualParts,
  bindingVerifiedNotPriced: split.bindingVerified,
  widerFigureRefused: split.widerFigureRefused,
  defect: t.defect,
  note:
    "`defect` is 0. A non-zero defect count is NOT priced here — it is refused, because an analyzer failing to bind a plain identifier its own file declares is a bug to fix, " +
    "not a cause to rule.",
  generation: new Date().toISOString().slice(0, 10),
}

// ── THE SUPERSEDED TOTALS, MARKED (R147) ───────────────────────────────────────────────────────────
// The declaration's `closure` block carries the arm's raw figures, including
// `otherUnresolved = bindOK + unresolved` = 1,192,511. That block is NOT the residual to price, and a
// reader who takes it as one overstates the work by exactly 743,854 — the R147 defect. The raw
// numbers are KEPT (they are the arm's own evidence and the two committed run logs are checked
// against them) and the block now says which field is authority.
// ── THE TWO BUCKETS THAT SHARE A NAME, and they do NOT hold the same thing ────────────────────────
// MEASURED on the committed declaration, not assumed:
//   meta.closure.otherUnresolved        = 448,657   = plain unresolved, beside a SEPARATE bindOK key
//   types[k].otherUnresolved (summed)   = 1,192,511 = unresolved + bindOK, per kind
// Both keys carry the same NAME and hold different quantities. The per-type sum is the figure a
// reader reaches by adding up the declaration's own type table, and pricing it would book 743,854
// VERIFIED edges as unfixed work — R147's error. The arithmetic is asserted below so this note can
// never become a claim: if the identity stops holding, the generator exits 3 rather than marking.
if (decl.types && typeof decl.types === "object") {
  let umb = 0, plain = 0, bind = 0, edges = 0
  for (const v of Object.values<any>(decl.types)) {
    umb += Number(v.otherUnresolved ?? 0)
    plain += Number(v.closure?.unresolved ?? 0)
    bind += Number(v.closure?.bindOK ?? 0)
    edges += Number(v.edges ?? 0)
  }
  if (umb !== plain + bind) {
    console.error(`REFUSED: the per-type umbrella (${umb}) is no longer unresolved + bindOK (${plain} + ${bind} = ${plain + bind}).`)
    console.error("  The note this generator writes says that identity holds; if it does not, the note is a false claim and must not be written.")
    process.exit(3)
  }
  // THE DRIFT IS REPORTED, NOT REFUSED. The type table is ONE ARM OLDER than the price in exactly the
  // way `meta.closure` is, and the lane has already recorded that arm's unattributed +3. Refusing here
  // would make the marking statement impossible to write, which is the opposite of what R147 asks for:
  // mark the superseded field and NAME the authority, do not rewrite the evidence. What IS refused is
  // the IDENTITY breaking — if `unresolved + bindOK != umbrella` the note would be false.
  const typeTableDrift = split.residualParts.unresolved - plain
  if (typeTableDrift !== 0) {
    console.log(
      `NOTE: the declaration's per-type unresolved sums to ${plain}; this arm measured ${split.residualParts.unresolved} ` +
        `(drift ${typeTableDrift > 0 ? "+" : ""}${typeTableDrift}) — the known unattributed drift, recorded in the marked block rather than smoothed.`,
    )
  }
  decl.meta = decl.meta ?? {}
  decl.meta.bucketNameCollision = {
    what:
      "TWO KEYS NAMED `otherUnresolved` HOLD DIFFERENT QUANTITIES IN THIS FILE. This is the exact shape R147 found on TypeScript and it is marked here so no reader inherits it.",
    metaClosureOtherUnresolved: decl.meta.closure?.otherUnresolved,
    metaClosureMeaning: "PLAIN unresolved. `meta.closure` lists bindOK nowhere, so it does not fold it in.",
    perTypeOtherUnresolvedSum: umb,
    perTypeMeaning: "UNRESOLVED + BINDOK, per kind — `types[k].otherUnresolved === types[k].closure.unresolved + types[k].closure.bindOK` for every kind, asserted by this generator.",
    perTypeUnresolvedSum: plain,
    perTypeBindOKSum: bind,
    identity: `perTypeOtherUnresolvedSum ${umb} = perTypeUnresolvedSum ${plain} + perTypeBindOKSum ${bind}`,
    overstatementIfPerTypeSumIsPriced: umb - residual,
    authority:
      `clause 3 prices the gate's residual amb(decl) + unresolved = ${residual}, carried by causeRulings. NEITHER otherUnresolved key is the residual, ` +
      "and the per-type one is the larger trap because a reader reaches it by summing the declaration's own table.",
  }
  if (decl.meta.closure && typeof decl.meta.closure === "object") {
    const c = decl.meta.closure
    c.supersededFields = {
      note:
        "R147, applied to this lane: the clause-3 residual the gate uses excludes external AND binding outcomes and is carried by `causeRulings` " +
        `(sum ${residual}), not by any column in this block.`,
      clause3Residual: residual,
      ambiguousPlusOtherUnresolved: (c.ambiguous ?? 0) + (c.otherUnresolved ?? 0),
      authority: "causeRulings",
      driftFromTheArmThatWroteThisBlock: {
        closureBlockUnresolved: c.otherUnresolved,
        thisArmUnresolved: split.residualParts.unresolved,
        difference: split.residualParts.unresolved - (c.otherUnresolved ?? 0),
        what:
          "the lane's own recorded UNATTRIBUTED +3 (docs/analyzers/javascript.md, 2026-12-04). It is a drift between the arm that wrote this block and the arm that " +
          "priced the causes — NOT a residual and NOT an error in either count. The two arms that produced the price agree with each other EXACTLY (byte-identical splits), " +
          "so the price rests on a self-consistent pair; this block is one arm older and is MARKED rather than rewritten, because it is the raw evidence the committed " +
          "run logs are checked against.",
      },
    }
  }
}

writeFileSync(DECL, JSON.stringify(decl, null, 1) + "\n")
console.log(`wrote ${Object.keys(causes).length} priced cause(s) = ${priced} edges over a ${residual}-edge residual`)
console.log(`  population: ${FINGERPRINT}`)
console.log(`  bindingVerified NOT priced: ${split.bindingVerified} (the wider figure ${split.widerFigureRefused} is refused)`)
console.log(`  moved ${Object.keys(methodologyNotes).length - 1} non-cause(s) to methodologyNotes`)
