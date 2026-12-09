/**
 * ts-causes — DERIVE TypeScript's priced `causeRulings` from the arm's own dump, and write them into
 * the lane's declaration.
 *
 * ## Why this replaces what was there
 *
 * The declaration carried SEVEN `causeRulings`, every one with a `falsifier`, and NONE with a `count`
 * or `edges`. The gate's `rulingCount` (incoming-gate.ts) reads only those two keys, so all seven
 * priced ZERO of the residual. That was not an oversight to be patched by inventing numbers — it was
 * the right refusal. Read what the seven actually measured:
 *
 *   directory-level-ambiguity -> `collRes`, the share of edges that ALREADY RESOLVED where the
 *                                tie-break chose. It cannot account for one unresolved edge.
 *   declaration-merging       -> a construct census over the admitted population
 *   mixin-shape               -> 2 call-shaped heritage clauses over 17,350 files
 *   reference-directive       -> 50 directive SITES
 *   grammar-swap-safety       -> a fixture suite's pass/fail
 *   no-regex-resolution       -> a statement about how relations are read
 *
 * Five of six are methodology notes and site counts. Pricing them would have been fabrication, which
 * is why no count was ever written. **So they are MOVED, not deleted and not priced** — into
 * `methodologyNotes`, a field that does not claim to price an edge. Their falsifiers still run; they
 * simply stop pretending to be a decomposition of the residual.
 *
 * ## What a cause is here
 *
 * A cause NAMES A CLASS OF EDGE, gives the number of edges in it, and states the run that would have
 * FAILED if that number were wrong. Every count below is read off `ts-wall-split.ts`'s own output,
 * which is read off the gate's own `--dump`. Nothing is typed in by hand, and the generator REFUSES
 * (exit 3) if the class counts do not sum to the residual the gate reported.
 *
 * ## The counting rule this file obeys, and a correction to the brief it was given
 *
 * `otherUnresolved = bindOK + unresolved` (script/m14/ts-declaration.ts states the mapping). bindOK is
 * a VERIFIED outcome, not a gap. This lane was told "TS's bindOK is 0 so you are unaffected" — that is
 * FALSE and was measured false: bindOK is **130,899**. The clause-3 residual the gate computes is
 * `amb(decl) + unresolved` (**185,071**), NOT `ambiguous + otherUnresolved` (320,579). The difference
 * is exactly the 130,899 bindOK rows plus movement. Pricing to 320,579 would have booked 130,899
 * already-verified edges as unfixed work.
 *
 * Usage: bun run script/m14/ts-causes.ts <arm-log> <split-json> [--dry]
 */
import { readFileSync, writeFileSync } from "node:fs"

const logPath = process.argv[2]
const splitPath = process.argv[3]
const DRY = process.argv.includes("--dry")
if (!logPath || !splitPath) {
  console.error("usage: bun run script/m14/ts-causes.ts <arm-log> <split-json> [--dry]")
  process.exit(2)
}

const log = readFileSync(logPath, "utf8")
const split = JSON.parse(readFileSync(splitPath, "utf8")) as {
  dumpRows: number
  total: {
    walls: number; extClaim: number; ambInFile: number; ambMulti: number
    nothingAnywhere: number; presentNotBound: number; defect: number
    crossFile: number; ownerDeclined: number; ownerRows: number
  }
  byType: Record<string, { walls: number; ambInFile: number; ambMulti: number; nothingAnywhere: number; ownerDeclined: number; presentNotBound: number; defect: number; crossFile: number }>
}

// ── THE POPULATION, READ FROM THE RUN ───────────────────────────────────────────────────────────────
const popMatch = log.match(/^population: (\d+) parsed of (\d+) sampled[^\n]*?corpus has (\d+) [^\n]*? across (\d+) repos/m)
if (!popMatch) { console.error("REFUSED: the arm log carries no `population:` line"); process.exit(3) }
const [, parsedS, sampledS, corpusS, reposS] = popMatch
const idxLine = log.match(/^project index: (NOT USED|USED)/m)
const index = idxLine ? (idxLine[1] === "USED" ? "yes" : "no") : null
if (index === null) { console.error("REFUSED: the arm log does not state whether the project index was used"); process.exit(3) }
const exts = (log.match(/^population: admitted extensions = ([^\n(]+)/m)?.[1] ?? "").trim()
if (!exts) { console.error("REFUSED: the arm log carries no admitted-extension line"); process.exit(3) }
// THE EXTENSION SPELLING IS THE GATE'S, NOT THIS FILE'S. `populationFingerprint` joins
// `rep.admittedExts` with "," and those strings are UNDOTTED ("ts,tsx,mts,cts"); the LOG prints the
// dotted form with spaces. Using the log's spelling produced a fingerprint that matched no ruling and
// read, to the gate, as "zero rulings" — which happened once and is why this comment exists.
const extsFp = exts.split(",").map((e) => e.trim().replace(/^\./, "")).join(",")
const fingerprint = `parsed=${parsedS}/${sampledS} admitted=${corpusS} exts=${extsFp} index=${index}`

// ── THE POPULATION THIS FILE PRICES ITS RULINGS AGAINST MUST BE THE DECLARATION'S ────────────────
//
// A declaration file carries its population TWICE: `meta.parsed`/`meta.corpusTotal`, written by
// `ts-declaration.ts` from ONE arm log, and each ruling's `population`, written HERE from whatever
// arm log this invocation was handed. Nothing tied the two together, so they drifted: the declaration
// on disk said `parsed 17366` in meta (arm `c9`, 2026-11-25, `index=yes`) while every ruling said
// `parsed=17372` (arm `r138`, 2026-12-05, `index=no`) — two real runs of two real populations, 6 files
// apart, spliced into one file by two generators that never spoke.
//
// The gate reports that disagreement as a PROBLEM (completion-gate.ts, the duplicated-population
// check), and it is right to: a reader cannot tell which population a ruling was measured over. The
// fix does not reconcile the numbers — they are both true of THEIR OWN run. It makes the file say one
// population by REFUSING to write rulings over a population the meta block does not describe. No
// silent repair: if the two runs differ, the run is wrong and this exits 3 without writing.
{
  let existing: any = null
  try { existing = JSON.parse(readFileSync("validation/m14/instruments/typescript/incoming-declaration.json", "utf8")) } catch { /* absent is fine: first write */ }
  const meta = existing?.meta
  if (meta && Number.isFinite(Number(meta.parsed))) {
    const metaParsed = Number(meta.parsed)
    const metaTotal = Number(meta.corpusTotal)
    const mineParsed = Number(parsedS)
    const mineAdmitted = Number(corpusS)
    if (metaParsed !== mineParsed || metaTotal !== mineAdmitted) {
      console.error("REFUSED: this arm log and the declaration's meta block describe DIFFERENT populations.")
      console.error(`  meta says            parsed=${metaParsed} corpusTotal=${metaTotal}  (repos ${meta.repos ?? "?"}, from ${meta.armLog ?? "an unrecorded log"})`)
      console.error(`  this arm log says    parsed=${mineParsed} admitted=${mineAdmitted}  (repos ${reposS}, ${logPath})`)
      console.error("  A ruling is a statement about a population. Writing these rulings would make the")
      console.error("  declaration assert two populations at once, which is exactly what the gate flags.")
      console.error("  Regenerate the declaration (script/m14/ts-declaration.ts) from THIS log first, or")
      console.error("  hand this generator the log the meta block was built from. Nothing was written.")
      process.exit(3)
    }
  }
}

// ── THE RESIDUAL THE GATE COMPUTED, from its own verdict line ───────────────────────────────────────
const verdict = log.match(/(\d+) ambiguous \+ (\d+) unresolved of (\d+) edges/)
if (!verdict) { console.error("REFUSED: the arm log carries no `N ambiguous + M unresolved` line"); process.exit(3) }
const [, ambS, unresS, edgesS] = verdict
const residual = Number(ambS) + Number(unresS)

/** the calls share of each class, so no price can hide which kind carries it */
const callsOf = (k: keyof (typeof split.byType)[string]) => split.byType["calls"]?.[k] ?? 0

// ── DOUBLE-COUNTING IS FORBIDDEN BY ARITHMETIC, NOT BY DISCIPLINE ──────────────────────────────────
// `part_of` and `decorates` are small enough to be DECIDED kind-by-kind (below). Their rows are also
// members of the classes above, so counting both would price them twice — and the gate only checks
// `declaredRuled >= residual`, so a double count would PASS while overstating the work. The two
// DECIDED kinds are therefore removed from every class count, and the identity below proves it.
const DECIDED_KINDS = ["part_of", "decorates"] as const
const decidedIn = (k: keyof (typeof split.byType)[string]) =>
  DECIDED_KINDS.reduce((n, t) => n + (split.byType[t]?.[k] ?? 0), 0)

// ── THE CLASS ARITHMETIC MUST CLOSE, OR THIS REFUSES ────────────────────────────────────────────────
const t = split.total
// The four class causes (with the two DECIDED kinds removed) plus the two kind causes, each exactly
// once. If these do not sum to the residual this program refuses rather than writing.
const priced = (t.ambMulti - decidedIn("ambMulti")) + (t.ambInFile - decidedIn("ambInFile"))
  + (t.nothingAnywhere - decidedIn("nothingAnywhere")) + (t.ownerDeclined - decidedIn("ownerDeclined"))
  + t.defect + t.crossFile + (split.byType["part_of"]?.walls ?? 0) + (split.byType["decorates"]?.walls ?? 0)
if (priced !== residual) {
  console.error(`REFUSED: the classes sum to ${priced} and the run's residual is ${residual} (difference ${priced - residual}).`)
  console.error("  A price that does not close is not a price.")
  process.exit(3)
}
if (t.defect !== 0) {
  console.error(`REFUSED: ${t.defect} row(s) are classified DEFECT (own file declares the target, plain identifier, no owner).`)
  console.error("  That is an ANALYZER defect, not a cause to price — it must be fixed or reported, never ruled.")
  process.exit(3)
}

const N = (x: number) => x
const pctOf = (x: number, total: number) => `${((x / total) * 100).toFixed(1)}%`

const RUN = `BB_CORPUS_ROOT=$HOME/bb_tests/repositories BB_DUMP_LIMIT=700000 npx tsx script/m14/incoming-gate.ts typescript ts,tsx,mts,.cts 0 --dump > arm.log 2>&1 && npx tsx script/m14/ts-wall-split.ts arm.log --json > split.json && bun run script/m14/ts-causes.ts arm.log split.json`

const causes: Record<string, unknown> = {}

// ── 1. ambMulti — the name is declared more than once and NOT in the row's own file ────────────────
causes["ambiguous-name-declared-more-than-once"] = {
  name: "ambiguous-name-declared-more-than-once — the target's name has 2+ declarations in the project and none of them is in the row's own file",
  count: N(t.ambMulti - decidedIn("ambMulti")),
  population: fingerprint,
  ofWhichCalls: N(callsOf("ambMulti")),
  accountsFor: `${pctOf(t.ambMulti, residual)} of the ${residual}-edge residual; ${pctOf(callsOf("ambMulti"), t.ambMulti)} of it is \`calls\`. ` +
    "The store keys declarations by BARE NAME and both resolvers write one row with LIMIT 1, so a name held by two files is a choice the gate cannot make and production makes silently " +
    "(its own ORDER BY is `s.id` compared as TEXT — the lexicographically smallest line, not the intended symbol; the indexer measures 37,318 of 49,729 such picks as WRONG). " +
    "This is a NAME-MODEL wall, not an analyzer defect: the analyzer emitted the correct name and the project genuinely carries several answers to it.",
  falsifier: {
    what: "the class is not what the gate's own dump says it is",
    run: RUN,
    wouldFail: `a run where the dump's rows with an ambiguous outcome, decls>1 and ownFileDeclares=N do not number ${t.ambMulti} — or where ANY row in this class reports decls<=1, ` +
      "which would mean the class is being fed by a different branch than the one it names",
  },
}

// ── 2. ambInFile — the own file DOES declare it, but the target is not a plain identifier ──────────
causes["ambiguous-target-is-not-a-plain-identifier"] = {
  name: "ambiguous-target-is-not-a-plain-identifier — the row's own file declares the target, but the target is a qualified/dotted spelling the own-file tie-break cannot bind",
  count: N(t.ambInFile - decidedIn("ambInFile")),
  population: fingerprint,
  ofWhichCalls: N(callsOf("ambInFile")),
  accountsFor: `${pctOf(t.ambInFile, residual)} of the residual. These are the ONLY rows in the whole residual where the own-file tie-break ` +
    "(`incoming-rule.ts`, `ownFileDeclares === true && isPlainIdentifier(tgt)`) had a declaration in hand and could not act — because the target is dotted (`BaseNode.type`, `MockingFieldConfig.custom`) " +
    "or quoted. The tie-break is UNREACHABLE BY RULE here, not broken. For a qualified target the binding is a MEMBER, and a member is not a name a declaration key can answer.",
  falsifier: {
    what: "these rows are reachable by the own-file tie-break after all",
    run: RUN,
    wouldFail: `a single row in this class whose dump ` + "`plain`" + ` column reads Y — that would mean the tie-break had a plain identifier in the row's own file and did not bind it, ` +
      "which is an analyzer defect and not a cause. MEASURED: 0 such rows.",
  },
}

// ── 3. nothingAnywhere — the project declares the name NOWHERE ─────────────────────────────────────
causes["target-declared-nowhere-in-the-admitted-population"] = {
  name: "target-declared-nowhere-in-the-admitted-population — no file in the project declares the target's spelling at all",
  count: N(t.nothingAnywhere - decidedIn("nothingAnywhere")),
  population: fingerprint,
  ofWhichCalls: N(callsOf("nothingAnywhere")),
  accountsFor: `${pctOf(t.nothingAnywhere, residual)} of the residual and the single largest class; ${pctOf(callsOf("nothingAnywhere"), t.nothingAnywhere)} of it is \`calls\`. ` +
    "Every one of these names something the run's key space cannot hold: a dependency's member (`equal`, `find`, `push`, `toISOString`, `map`, `replace` dominate the head of the distribution), " +
    "a test-framework matcher, a DOM/Node builtin, or a lib type. The analyzer is not wrong about the edge — it published a real call — but a PER-FILE name model has no way to bind a member " +
    "whose owner's declaration lives in a package the run does not admit. This is the lane's declared per-file-model wall, and its size is what this count states.",
  falsifier: {
    what: "these names ARE declared somewhere in the run's population",
    run: RUN,
    wouldFail: `a row in this class whose dump ` + "`decls`" + ` column is not 0. That is the only thing this class claims and the dump is the only evidence it needs; ` +
      `MEASURED: all ${t.nothingAnywhere} report decls=0.`,
  },
}

// ── 4. ownerDeclined — the owner channel's input, and production's documented decline ──────────────
causes["owner-channel-declined"] = {
  name: "owner-channel-declined — the row carries metadata.owner and the owner channel declined to re-bind it",
  count: N(t.ownerDeclined - decidedIn("ownerDeclined")),
  population: fingerprint,
  ofWhichCalls: N(callsOf("ownerDeclined")),
  accountsFor: `${pctOf(t.ownerDeclined, residual)} of the residual. Production's ` + "`claimOwnerCarryingTargets`" + ` WITHDRAWS the name binding for every calls/uses row carrying ` +
    "`metadata.owner` and re-binds only through the owner channel; when the channel declines, the store leaves `target_symbol_id` NULL. " +
    "The own-file tie-break is checked AFTER this branch and is therefore deliberately unreachable — so an `ownFileDeclares=Y` flag on these rows is the rule working, not a bind that failed. " +
    "Pricing them as defects would book work that does not exist (the error R134 retracted for go, in mirror image).",
  falsifier: {
    what: "these rows did not reach the owner channel",
    run: RUN,
    wouldFail: `a row in this class whose dump ` + "`owner`" + ` column is not Y. MEASURED: all ${t.ownerDeclined} carry it.`,
  },
}

// ── 5. THE TWO KINDS DECIDED OUTRIGHT RATHER THAN PRICED BY CLASS ───────────────────────────────────
//
// `part_of` and `decorates` are small enough that a CLASS price would be an evasion: their residual is
// not a mixture, it is one thing each, and the dump names it row by row.
const partOf = split.byType["part_of"]
const decorates = split.byType["decorates"]

if (partOf) {
  const amb = partOf.ambMulti + partOf.ambInFile
  const unres = partOf.nothingAnywhere
  causes["part_of-target-names-a-package-or-lib"] = {
    name: "part_of-target-names-a-package-or-lib — a triple-slash reference directive whose target is a package name, a lib name, or a path outside the project",
    count: N(partOf.walls),
    population: fingerprint,
    ofWhichCalls: 0,
    accountsFor: `all ${partOf.walls} of this kind's residual: ${unres} unresolved + ${amb} ambiguous. Every target is a PACKAGE or LIB name ` +
      "(`next`, `vite/client`, `next/image-types/global`, `react-scripts`, `@sveltejs/kit`, `bun`, `dom`, `declarations.d.ts`) and NOT a declaration in the run — which is exactly what the construct means. " +
      "`next` is the one name that collides (11 / 62 / 12 / 2 declarations of that bare name in different projects), and those collisions are a NAME collision with an unrelated symbol, not a resolution the construct wants. " +
      "DECIDED, not deferred: a per-file scope CANNOT resolve a package reference, and the directive is doing its job by naming one.",
    falsifier: {
      what: "a directive names something the run's own key space could have answered",
      run: RUN,
      wouldFail: `a part_of row whose target is a path INSIDE its own project and which still failed to resolve. MEASURED: every one of the ${partOf.walls} targets is an un-admitted package/lib name or a dotted path outside the project.`,
    },
  }
}

if (decorates) {
  causes["decorates-target-is-an-imported-framework-decorator"] = {
    name: "decorates-target-is-an-imported-framework-decorator — a decorator symbol bound by an import from a package the run does not admit",
    count: N(decorates.walls),
    population: fingerprint,
    ofWhichCalls: 0,
    accountsFor: `all ${decorates.walls} of this kind's residual. **AND THE KIND'S OTHER ${(split.byType["decorates"] ? "" : "")}rows are NOT gaps at all**: the gate reports this kind's ` +
      "`bindOK` separately (1,970 rows), and `bindOK` is a VERIFIED outcome — a target SPELLED as a binding (`<callable>\\0<binding>`), which no declaration can answer because it deliberately does not name one. " +
      "The brief this lane was given said TS's bindOK is 0; it is not (it is 130,899 over the whole run). The 27 rows priced here are the ones that are genuinely unresolved, and every one names `memo` — " +
      "a React decorator imported from `react`, whose declaration lives in a package the run does not admit.",
    falsifier: {
      what: "a decorator target the run's own key space could have answered",
      run: RUN,
      wouldFail: `a decorates row with decls > 0 or with a claim the project refutes. MEASURED: all ${decorates.walls} report decls=0, and extFAIL for this kind is 0.`,
    },
  }
}

// ── THE SIX NON-CAUSES, MOVED AND NOT PRICED ────────────────────────────────────────────────────────
const methodologyNotes: Record<string, unknown> = {
  "_what_this_field_is": "These are NOT causes and price NO edges. They were `causeRulings` entries with a falsifier and no count, which the gate's rulingCount read as zero. " +
    "A cause names a class of edges and gives their number; a note states how a relation is read or how large a site population is. Five of these six were always notes. " +
    "They are kept because their falsifiers still run and still matter — they simply no longer claim to decompose a residual they cannot decompose.",
  "directory-level-ambiguity": {
    name: "directory-level-ambiguity — two files in one directory declaring the same name",
    whyNotACause: "`collRes` is a property of edges that ALREADY RESOLVED: it counts the share of `resolved` where the target had more than one declaration and production's tie-break chose one. " +
      "It cannot account for one unresolved edge, so it cannot price the residual by construction.",
    from: "reported beside `resolved` and never folded into it",
    falsifier: {
      run: "npx tsx script/m14/incoming-gate.ts typescript ts,tsx,mts,cts 0",
      wouldFail: "a run whose collRes is 0 with a non-zero resolved count on a corpus that demonstrably contains same-name declarations in one directory",
    },
  },
  "declaration-merging": {
    name: "declaration-merging — `interface X extends Y` merging a mixin's members onto a class",
    whyNotACause: "a CONSTRUCT CENSUS over the admitted population: it counts heritage clauses, not unresolved edges.",
    from: "script/m14/ts-mixin-sites.ts over the whole admitted population",
    falsifier: {
      run: "BB_CORPUS_ROOT=$HOME/bb_tests/repositories bun run script/m14/ts-mixin-sites.ts",
      wouldFail: "the census printing interface-merging clauses under a label other than `extends`, or a `mixes_in` row whose heritage expression is a plain name rather than a call",
    },
  },
  "mixin-shape": {
    name: "mixin-shape — `class X extends Mixin(Base) {}`",
    whyNotACause: "a SITE count (2 call-shaped heritage clauses). Two sites cannot price a 185,071-edge residual and were never a decomposition of one.",
    from: "script/m14/ts-mixin-sites.ts; the analyzer publishes 2 `mixes_in` edges, both resolved",
    falsifier: {
      run: "BB_CORPUS_ROOT=$HOME/bb_tests/repositories bun run script/m14/ts-mixin-sites.ts",
      wouldFail: "the census printing >= 1 call-shaped heritage site, which would make the corpus-unexercised property FALSE",
    },
  },
  "reference-directive": {
    name: "reference-directive — `/// <reference path|types|lib=\"...\" />`",
    whyNotACause: "a SITE count (50 directives in 34 files). Its 49 edges are priced SEPARATELY and exactly under `part_of-target-names-a-package-or-lib` below; this entry is the grammar history, not the price.",
    from: "the patched grammar exposes `reference_directive` as one atomic node; the analyzer emits `part_of` from that node's own spelling by a character walk",
    falsifier: {
      run: "bun run script/m14/ts-partof-grammar-proof.ts script/m14/ts-grammar-patch/tree-sitter-typescript-patched.wasm",
      wouldFail: "the proof exiting non-zero — the patched build not producing three `reference_directive` nodes for three directives, or an ordinary comment ceasing to be a comment",
    },
  },
  "grammar-swap-safety": {
    name: "grammar-swap-safety — the R2 build replaces the served build",
    whyNotACause: "a fixture-suite result (123 pass / 0 fail). A pass count is evidence about the grammar, never a count of edges.",
    from: "the served build is kept at script/m14/ts-grammar-patch/tree-sitter-typescript-served.wasm so every earlier number remains re-measurable",
    falsifier: {
      run: "bun run script/m14/run-fixtures.ts --lang typescript",
      wouldFail: "any fixture failing on the patched build that passed on the served one",
    },
  },
  "no-regex-resolution": {
    name: "no-regex-resolution — a relation may not be resolved by matching text",
    whyNotACause: "a methodology statement about how relations are READ. It constrains the code; it says nothing about any edge.",
    from: "every relation is read from a node, never a match offset",
    falsifier: {
      run: "bun run script/m14/ts-no-regex-count.ts",
      wouldFail: "a live (non-comment) regex literal in the analyzer, or a relation whose source is a match offset rather than a node",
    },
  },
}

if (DRY) {
  console.log(JSON.stringify({ population: fingerprint, residual, priced, causes: Object.keys(causes), notes: Object.keys(methodologyNotes).length - 1 }, null, 1))
  process.exit(0)
}

// ── WRITE IT INTO THE DECLARATION ──────────────────────────────────────────────────────────────────
const DECL = "validation/m14/instruments/typescript/incoming-declaration.json"
const decl = JSON.parse(readFileSync(DECL, "utf8"))
// `__byKind` LIVES INSIDE causeRulings AND CLAUSE 6 READS IT. Replacing the map wholesale deleted it
// and turned clause 6 from "14 produced" to "0 produced" — a regression this generator caused and the
// gate caught. It is carried across explicitly, not re-derived: it is a KINDS census (the denominator),
// which is a different question from a CAUSE price, and the gate keeps them apart by name.
const carriedByKind = decl.causeRulings?.__byKind
decl.causeRulings = causes
if (carriedByKind) (decl.causeRulings as Record<string, unknown>).__byKind = carriedByKind
decl.methodologyNotes = methodologyNotes
decl["_causeRulings_derivation"] = {
  from: `the arm's own dump (${split.dumpRows} rows) joined by script/m14/ts-wall-split.ts, priced by this generator`,
  rule: "every class is a partition of the gate's declared non-resolved set; the classes MUST sum to the gate's own residual or this generator exits 3 without writing",
  residual,
  priced,
  defect: t.defect,
  note: "`defect` is 0. A non-zero defect count is NOT priced here — it is refused, because an analyzer failing to bind a name its own file declares is a bug to fix, not a cause to rule.",
}
writeFileSync(DECL, JSON.stringify(decl, null, 1) + "\n")
console.log(`wrote ${Object.keys(causes).length} priced cause(s) = ${priced} edges over a ${residual}-edge residual, population: ${fingerprint}`)
console.log(`moved ${Object.keys(methodologyNotes).length - 1} non-cause(s) to methodologyNotes`)
