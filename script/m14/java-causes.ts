/**
 * java-causes — DERIVE java's priced `causeRulings` from the arm's own dump, and REFUSE to write
 * unless the causes sum to the gate's residual EXACTLY.
 *
 * ## What a cause is here, and what it is not
 *
 * A cause NAMES A CLASS OF EDGE, gives the number of edges in it, and states the run that would have
 * FAILED had the number been wrong. Every count below is read off `java-wall-split.ts`'s output, which
 * is read off the gate's own `--dump`. Nothing is typed in by hand, and nothing is carried forward from
 * an earlier arm.
 *
 * ## The accounting rule this file obeys (the one six reports got wrong this round)
 *
 * `otherUnresolved = closure.bindOK + closure.unresolved`. `bindOK` is a VERIFIED outcome — a target
 * spelled `<callable>\u0000<binding>`, which no declaration can answer BY CONSTRUCTION. It is not a
 * gap and it is not unpriced work. java's bindOK is 2,840. The residual clause 3 prices is what the
 * gate's own verdict line computes: `amb(decl) + unresolved`.
 *
 * ## Why the two old `R*` rulings are MOVED, not deleted
 *
 * `R1_qualified_and_foreign_targets` is the TABLE 1 `unresolved` column and
 * `R2_ambiguous_declarations` is the TABLE 1 `amb(decl)` column — both are SUMS OF THE RESIDUAL, so
 * pricing them prices the same edges twice and they can never decompose it. That is python's W1/W2
 * shape, and the same ruling applies: they move to `methodologyNotes` with a `whyNotACause`, keeping
 * the reasoning and ending its misuse as a price. `R3_extended_types_grammar_absence` is a claim about
 * clause 6's vocabulary, not a price of any edge, and it moves with them.
 *
 * ## Usage
 *
 *   npx tsx script/m14/java-causes.ts <arm-log> <split-json> [--dry]
 *
 * ## Exits
 *
 *   3  REFUSED — the classes do not sum to the residual, or a DEFECT row was found (a defect is a bug
 *      to fix, never a cause to rule).
 */
import { readFileSync, writeFileSync } from "node:fs"

const logPath = process.argv[2]
const splitPath = process.argv[3]
const DRY = process.argv.includes("--dry")
if (!logPath || !splitPath) {
  console.error("usage: npx tsx script/m14/java-causes.ts <arm-log> <split-json> [--dry]")
  process.exit(2)
}

type Split = {
  dumpRows: number
  nullByteTargets: number
  total: {
    walls: number; extClaim: number; ambInFile: number; ambMulti: number
    nothingAnywhere: number; presentNotBound: number; defect: number
    crossFile: number; ownerDeclined: number; ownerRows: number
  }
  byType: Record<string, {
    walls: number; extClaim: number; ambInFile: number; ambMulti: number; nothingAnywhere: number
    ownerDeclined: number; presentNotBound: number; defect: number; crossFile: number; ownerRows: number
  }>
  ownerReasons: Record<string, number>
  family: Record<string, Record<string, number>>
  kind: Record<string, Record<string, number>>
  topTargets?: Record<string, Array<[string, number]>>
}

const log = readFileSync(logPath, "utf8")
const split = JSON.parse(readFileSync(splitPath, "utf8")) as Split

// ── THE POPULATION, READ FROM THE RUN ───────────────────────────────────────────────────────────────
const popMatch = log.match(/^population: (\d+) parsed of (\d+) sampled[^\n]*?corpus has (\d+) [^\n]*? across (\d+) repos/m)
if (!popMatch) { console.error("REFUSED: the arm log carries no `population:` line"); process.exit(3) }
const [, parsedS, sampledS, corpusS, reposS] = popMatch as unknown as [string, string, string, string, string]
if (parsedS !== sampledS || parsedS !== corpusS) {
  console.error(`REFUSED: parsed ${parsedS} / sampled ${sampledS} / corpus ${corpusS} — a SAMPLE cannot back a population declaration`)
  process.exit(3)
}
const idxLine = log.match(/^project index: (NOT USED|USED)/m)
const index = idxLine ? (idxLine[1] === "USED" ? "yes" : "no") : null
if (index === null) { console.error("REFUSED: the arm log does not state whether the project index was used"); process.exit(3) }
const exts = (log.match(/^population: admitted extensions = ([^\n(]+)/m)?.[1] ?? "").trim()
if (!exts) { console.error("REFUSED: the arm log carries no admitted-extension line"); process.exit(3) }
const extsFp = exts.split(",").map((e) => e.trim().replace(/^\./, "")).join(",")
const fingerprint = `parsed=${parsedS}/${sampledS} admitted=${corpusS} exts=${extsFp} index=${index}`

// ── THE RUN'S OWN DEGRADE / FAILURE COUNTS, so a degraded arm cannot be priced ──────────────────────
const deg = log.match(/^parse failures: (\d+)\s+degraded \(regex fallback\): (\d+)/m)
if (!deg) { console.error("REFUSED: the arm log carries no `parse failures / degraded` line"); process.exit(3) }
const degraded = Number(deg[2])
if (degraded !== 0) { console.error(`REFUSED: the arm DEGRADED (${degraded} file(s) on the regex fallback) — a regex-shaped edge is a row the analyzer never published`); process.exit(3) }

// ── THE RESIDUAL THE GATE COMPUTED, from its own verdict line ───────────────────────────────────────
const verdict = log.match(/(\d+) ambiguous \+ (\d+) unresolved of (\d+) edges/)
if (!verdict) { console.error("REFUSED: the arm log carries no `N ambiguous + M unresolved` line"); process.exit(3) }
const residual = Number(verdict[1]) + Number(verdict[2])
const fleetEdges = Number(verdict[3])

const t = split.total
const fam = (cls: string, f: string) => split.family[cls]?.[f] ?? 0
const kindOf = (cls: string, k: string) => split.kind[cls]?.[k] ?? 0

// ── THE KEYWORD CARVE-OUT, AND WHY IT IS A SEPARATE CAUSE ───────────────────────────────────────────
// `super()`/`this()` constructor delegation publishes the KEYWORD as its target (the analyzer's
// documented, fixture-pinned behaviour — docs/analyzers/java.md "super()/this() constructor-delegation
// targets are the keywords"). No declaration can answer `super`, so those rows are unresolved BY
// CONSTRUCTION and their mechanism is a named, recorded limitation rather than the general
// "the run's key space does not hold this name". Carving them out is a PARTITION of a class by a dump
// fact (the target spelling), not a re-classification of a wall: the row was already `nothingAnywhere`
// before this split, and it stays inside the same gate-declared class.
const keywordRows = split.kind["keywordSpelled"]
  ? Object.values(split.kind["keywordSpelled"]).reduce((n, v) => n + v, 0)
  : fam("nothingAnywhere", "keyword-spelled")
const nothingAnywhere = t.nothingAnywhere - keywordRows
if (nothingAnywhere < 0) {
  console.error(`REFUSED: the keyword sub-class (${keywordRows}) exceeds its parent class nothingAnywhere (${t.nothingAnywhere}) — a sub-class must be a subset`)
  process.exit(3)
}

// ── DOUBLE-COUNTING IS FORBIDDEN BY ARITHMETIC ─────────────────────────────────────────────────────
const priced = t.ambMulti + t.ambInFile + nothingAnywhere + keywordRows + t.ownerDeclined + t.crossFile + t.defect
if (priced !== residual) {
  console.error(`REFUSED: the classes sum to ${priced} and the run's residual is ${residual} (difference ${priced - residual}).`)
  console.error(`  split: ambMulti ${t.ambMulti} · ambInFile ${t.ambInFile} · nothingAnywhere ${nothingAnywhere} (of which keyword ${keywordRows}) · ownerDeclined ${t.ownerDeclined} · crossFile ${t.crossFile} · defect ${t.defect}`)
  console.error("  A price that does not close is not a price.")
  process.exit(3)
}
if (t.defect !== 0) {
  console.error(`REFUSED: ${t.defect} row(s) are classified DEFECT (own file declares the target, plain identifier, no owner).`)
  console.error("  That is an ANALYZER defect, not a cause to price — it must be fixed or reported, never ruled.")
  process.exit(3)
}

const pctOf = (x: number, total: number) => `${((x / total) * 100).toFixed(1)}%`
const RUN = `BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories BB_DUMP_LIMIT=3000000 npx tsx script/m14/incoming-gate.ts java java 0 --index --dump > arm.log 2>&1 && npx tsx script/m14/java-wall-split.ts arm.log --json > split.json && npx tsx script/m14/java-causes.ts arm.log split.json`
const SOM = split.ownerReasons ?? {}
const somTotal = Object.values(SOM).reduce((n, v) => n + v, 0)
const somLine = Object.entries(SOM).sort((a, b) => b[1] - a[1]).map(([r, c]) => `${r} ${c}`).join(" · ")
const topNames = (split.topTargets?.["nothingAnywhere"] ?? []).slice(0, 8).map(([n, c]) => `${n}(${c})`).join(", ")
const famLine = (cls: string) => Object.entries(split.family[cls] ?? {}).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([f, v]) => `${f} ${v}`).join(" · ")
const kindLine = (cls: string) => Object.entries(split.kind[cls] ?? {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(" · ")

const causes: Record<string, unknown> = {}

// ── 1. ambMulti ─────────────────────────────────────────────────────────────────────────────────────
causes["ambiguous-name-declared-more-than-once"] = {
  name: "ambiguous-name-declared-more-than-once — the target's name has 2+ declarations in the project, none of them in the row's own file",
  count: t.ambMulti,
  population: fingerprint,
  ofWhichCalls: kindOf("ambMulti", "calls"),
  byKind: split.kind["ambMulti"] ?? {},
  bySpellingFamily: split.family["ambMulti"] ?? {},
  accountsFor: `${pctOf(t.ambMulti, residual)} of the ${residual}-edge residual. Target spellings in this class: ${famLine("ambMulti")}. ` +
    "The store keys declarations by BARE NAME and both resolvers write one row with LIMIT 1, so a name held by two files is a choice the gate cannot make and " +
    "production makes silently. java's member-leaf policy puts the bulk of this class on one shape: a `calls` target is the member LEAF (`paint`, `equals`, `create`), " +
    "and a project with forty classes that each declare `equals` declares the name forty times. This is a NAME-MODEL wall, not an analyzer defect: the analyzer " +
    "emitted the correct name and the project genuinely carries several answers.",
  falsifier: {
    what: "the class is not what the gate's own dump says it is",
    run: RUN,
    wouldFail: `a run where the dump's rows with an AMBIGUOUS outcome, decls>1 and ownFileDeclares=N do not number ${t.ambMulti} — or where ANY row in this class reports decls<=1, ` +
      "which would mean the class is being fed by a different branch than the one it names",
  },
}

// ── 2. ambInFile ────────────────────────────────────────────────────────────────────────────────────
causes["ambiguous-target-is-not-a-plain-identifier"] = {
  name: "ambiguous-target-is-not-a-plain-identifier — the row's own file is among the declarations, and the target is a spelling the own-file tie-break cannot bind",
  count: t.ambInFile,
  population: fingerprint,
  ofWhichCalls: kindOf("ambInFile", "calls"),
  byKind: split.kind["ambInFile"] ?? {},
  bySpellingFamily: split.family["ambInFile"] ?? {},
  accountsFor: `${pctOf(t.ambInFile, residual)} of the residual. Spellings: ${famLine("ambInFile")}. These are the only rows where the own-file tie-break had a declaration in hand and could not act, ` +
    "because the target is not a PLAIN identifier. The tie-break is UNREACHABLE BY RULE here, not broken — and the class is small on java for the same reason it is on python: " +
    "member targets are reduced to their leaf before publication, so a qualified spelling is the exception.",
  falsifier: {
    what: "these rows are reachable by the own-file tie-break after all",
    run: RUN,
    wouldFail: "a single row in this class whose dump `plain` column reads Y — that would mean the tie-break had a plain identifier in the row's own file and did not bind it, " +
      "which is an analyzer defect and not a cause",
  },
}

// ── 3. nothingAnywhere (the general class) ──────────────────────────────────────────────────────────
causes["target-declared-nowhere-in-the-admitted-population"] = {
  name: "target-declared-nowhere-in-the-admitted-population — no file in the project declares the target's spelling at all",
  count: nothingAnywhere,
  population: fingerprint,
  ofWhichCalls: kindOf("nothingAnywhere", "calls") - 0,
  byKind: split.kind["nothingAnywhere"] ?? {},
  bySpellingFamily: Object.fromEntries(Object.entries(split.family["nothingAnywhere"] ?? {}).filter(([f]) => f !== "keyword-spelled")),
  accountsFor: `${pctOf(nothingAnywhere, residual)} of the residual; the class splits by kind as ${kindLine("nothingAnywhere")}, and by spelling as ${famLine("nothingAnywhere")}. ` +
    "Three mechanisms share this class and none of them is an analyzer error: (a) a TYPE-SHAPED or DOTTED-TYPE target is a dependency's type, a `java.lang` type the analyzer does not " +
    "mark external, or a package-qualified path — the project does not declare it because it does not own it; (b) a MEMBER-LEAF target is a member whose owner type is written in the file " +
    "but whose declaration lives in a base outside the run (the `ownerAbsent` shape, priced separately below); (c) a CONSTANT-SHAPED target is a field of a type the project does not declare. " +
    `The most frequent targets in this class on this run: ${topNames}.`.replace("undefined", "(none)"),
  falsifier: {
    what: "these names ARE declared somewhere in the run's population",
    run: RUN,
    wouldFail: "a row in this class whose dump `decls` column is not 0. That is the only thing this class claims and the dump is the only evidence it needs",
  },
}

// ── 4. the keyword carve-out ───────────────────────────────────────────────────────────────────────
causes["target-is-a-keyword-the-declaration-does-not-name"] = {
  name: "target-is-a-keyword-the-declaration-does-not-name — a `super()`/`this()` constructor-delegation row whose target IS the keyword",
  count: keywordRows,
  population: fingerprint,
  ofWhichCalls: kindOf("keywordSpelled", "calls"),
  byKind: split.kind["keywordSpelled"] ?? {},
  bySpellingFamily: split.family["keywordSpelled"] ?? {},
  accountsFor: `${pctOf(keywordRows, residual)} of the residual, and every one of them is unresolved BY CONSTRUCTION. The analyzer publishes ` +
    "`super(...)`/`this(...)` as a `calls` edge whose target is the KEYWORD (JLS 8.8.7.1), which no declaration in any project can ever answer. " +
    "This is a RECORDED LIMITATION with a fixture behind it, not a defect and not an opportunity: closure needs either a keyword-target claim kind (a fleet contract " +
    "decision) or an emission change, and docs/analyzers/java.md names both. The class is carved out of `nothingAnywhere` by the dump's own target spelling, so the two " +
    "classes remain a partition — a row is in exactly one of them.",
  falsifier: {
    what: "these rows are not the keyword delegation shape",
    run: RUN,
    wouldFail: "a row in this class whose target is NOT one of `super`/`this`, or a `super`/`this`-targeted row appearing in a DIFFERENT class (the classes must stay disjoint)",
  },
}

// ── 5. ownerDeclined ────────────────────────────────────────────────────────────────────────────────
causes["owner-channel-declined"] = {
  name: "owner-channel-declined — the row carries metadata.owner and the owner channel declined to re-bind it",
  count: t.ownerDeclined,
  population: fingerprint,
  ofWhichCalls: kindOf("ownerDeclined", "calls"),
  byKind: split.kind["ownerDeclined"] ?? {},
  bySpellingFamily: split.family["ownerDeclined"] ?? {},
  channelReasons: SOM,
  accountsFor: `${pctOf(t.ownerDeclined, residual)} of the residual. Production's \`claimOwnerCarryingTargets\` WITHDRAWS the name binding for every calls/uses row carrying ` +
    `\`metadata.owner\` and re-binds only through the owner channel; when the channel declines, the store leaves \`target_symbol_id\` NULL. The own-file tie-break is checked ` +
    `AFTER this branch and is therefore deliberately unreachable — so \`ownFileDeclares=Y\` on these rows is the rule WORKING, not a bind that failed. The channel's own reasons ` +
    `over all ${somTotal} owner-carrying rows on this run: ${somLine}. And R149 says java must NOT "fix" this: of its declined-but-name-resolvable rows, 80.5% would bind to a ` +
    `declaration of a DIFFERENT class, so the decline is protecting the index from a wrong owner.`,
  falsifier: {
    what: "these rows did not reach the owner channel",
    run: RUN,
    wouldFail: `a row in this class whose dump \`owner\` column is not Y. MEASURED: all ${t.ownerDeclined} carry it.`,
  },
}

// ── 6. crossFile ────────────────────────────────────────────────────────────────────────────────────
causes["present-not-bound-outside-the-own-file"] = {
  name: "present-not-bound-outside-the-own-file — the project declares the name, the row carries no owner, and the declaration is not in the row's own file",
  count: t.crossFile,
  population: fingerprint,
  ofWhichCalls: kindOf("crossFile", "calls"),
  byKind: split.kind["crossFile"] ?? {},
  bySpellingFamily: split.family["crossFile"] ?? {},
  accountsFor: `${pctOf(t.crossFile, residual)} of the residual. Spellings: ${famLine("crossFile")}. These are the rows where none of the gate's answers applies: the name model has a ` +
    "declaration count above zero and the row is not ambiguous, so the count must be exactly one elsewhere in the project — and the row still did not bind. They are separated " +
    "from `defect` by the own-file test alone, which is why the class exists: a row whose own file declares the name is a bug, and a row whose declaration sits in another file " +
    "is a scope question the per-file model cannot answer.",
  falsifier: {
    what: "this class is mis-populated",
    run: RUN,
    wouldFail: `a row in this class reporting \`decls\`=0 (that would be nothingAnywhere) or \`own\`=Y (that would be defect). MEASURED: ${t.crossFile} row(s).`,
  },
}

// ── THE NON-CAUSES, MOVED AND NOT PRICED ────────────────────────────────────────────────────────────
const methodologyNotes: Record<string, unknown> = {
  "_what_this_field_is": "These are NOT causes and price NO edges. R1 and R2 were the lane's earlier `causeRulings`: one restated the TABLE 1 `unresolved` column " +
    "and the other the `amb(decl)` column, so together they summed to the residual they claimed to decompose. They are kept because their reasoning and their falsifiers " +
    "are real work; they are moved because a sum of the residual cannot price it. R3 priced no edge at all — it is a clause-6 vocabulary claim.",
  "R1_qualified_and_foreign_targets": {
    name: "R1 — qualified and foreign targets",
    whyNotACause: "It was TABLE 1's `unresolved` column (154,064 on the 11,155-file arm) restated as a cause. A column is a DENOMINATOR: pricing it as a cause prices every row it " +
      "already counts a second time, and the six causes here would then sum to 475,563 against a 321,499 residual. What survives of its reasoning is the SPELLING decomposition, " +
      "which is now published per cause in `bySpellingFamily` — a breakdown of the same rows, never an addition to them.",
    from: "validation/m14/instruments/java/incoming-declaration.json (pre-2026-12-05)",
    falsifier: {
      run: "BB_CORPUS_ROOT=$HOME/bb_tests/repositories BB_DUMP_LIMIT=3000000 npx tsx script/m14/incoming-gate.ts java java 0 --index --dump",
      wouldFail: "a run whose TABLE 1 `unresolved` column is not the sum of its own per-type rows — that would mean the column is not the quantity this note says it is",
    },
  },
  "R2_ambiguous_declarations": {
    name: "R2 — ambiguous declarations",
    whyNotACause: "It was TABLE 1's `amb(decl)` column (167,435) restated as a cause, with `collRes` 108,449 printed beside it. `collRes` is a subset of RESOLVED (the tie-break picked " +
      "among colliding declarations), so it can never account for one unresolved edge; and the column itself is now decomposed into `ambiguous-name-declared-more-than-once` and " +
      "`ambiguous-target-is-not-a-plain-identifier`, which ARE disjoint classes read off the dump.",
    from: "validation/m14/instruments/java/incoming-declaration.json (pre-2026-12-05)",
    falsifier: {
      run: "BB_CORPUS_ROOT=$HOME/bb_tests/repositories BB_DUMP_LIMIT=3000000 npx tsx script/m14/incoming-gate.ts java java 0 --index --dump",
      wouldFail: "an ambiguous outcome in the dump whose `decls` column disagrees with the branch that produced it, or an `amb(decl)` column that is not the dumped ambiguous row count",
    },
  },
  "R3_extended_types_grammar_absence": {
    name: "R3 — the four extended vocabulary values",
    whyNotACause: "It carried `count: 0` and priced no edge: it is a clause-6 statement about the four extended kinds' expressibility, and clause 6 now answers all fourteen of them " +
      "in `__byKind` with a verdict each. Keeping it in `causeRulings` let a zero ride in a price field, which is how a clause can look answered without being measured.",
    from: "validation/m14/instruments/java/incoming-declaration.json (pre-2026-12-05)",
    falsifier: {
      run: "npx tsx script/m14/java-grammar-vocab.ts",
      wouldFail: "a served java grammar node name containing mixin/trait/include (which would refute the mixes_in ruling), or a decorates/renders/part_of row appearing in TABLE 1",
    },
  },
}

if (DRY) {
  console.log(JSON.stringify({ population: fingerprint, residual, priced, causes: Object.keys(causes), notes: Object.keys(methodologyNotes).length - 1 }, null, 1))
  process.exit(0)
}

// ── WRITE IT INTO THE DECLARATION ──────────────────────────────────────────────────────────────────
const DECL = "validation/m14/instruments/java/incoming-declaration.json"
const decl = JSON.parse(readFileSync(DECL, "utf8"))
// `__byKind` LIVES INSIDE causeRulings AND CLAUSE 6 READS IT. Replacing the map wholesale deletes it
// and turns clause 6 from "14 produced" to "0 produced" — a regression the TS generator caused once and
// the gate caught. It is carried across explicitly: a KINDS census is a different question from a
// CAUSE price, and the gate keeps them apart by name. Its per-kind COUNTS are refreshed from this
// run's own TABLE 1 so a kind count is never a number from an earlier arm.
const carriedByKind = (decl.causeRulings?.__byKind ?? {}) as Record<string, any>
const table1 = new Map<string, { edges: number; resolved: number }>()
for (const line of log.split("\n")) {
  const m = line.trim().match(/^([a-z_]+)\s+(\d+)\s+(\d+)\s+/)
  if (m && split.byType[m[1]!]) table1.set(m[1]!, { edges: Number(m[2]), resolved: Number(m[3]) })
}
for (const [kind, row] of table1) {
  const prev = carriedByKind[kind]
  if (!prev) continue
  carriedByKind[kind] = {
    ...prev,
    count: row.edges,
    population: fingerprint,
    source: "the arm log this generator was run against (TABLE 1), whole population, index arm",
  }
}
decl.causeRulings = causes
decl.causeRulings.__byKind = carriedByKind
decl.methodologyNotes = methodologyNotes
decl["_causeRulings_derivation"] = {
  from: `the arm's own dump (${split.dumpRows} rows) joined by script/m14/java-wall-split.ts, priced by this generator`,
  rule: "every class is a partition of the gate's declared non-resolved set; the classes MUST sum to the gate's own residual or this generator exits 3 without writing",
  residual,
  priced,
  defect: t.defect,
  fleetEdgesOnThisArm: fleetEdges,
  note: "`defect` is 0. A non-zero defect count is NOT priced here — it is refused, because an analyzer failing to bind a name its own file declares is a bug to fix, not a cause to rule.",
  bindOK_accounting: "`closure.otherUnresolved` = `bindOK` + `unresolved`. bindOK is a VERIFIED outcome and is NOT part of the residual. The residual priced here is the gate's own `amb(decl) + unresolved`.",
  threeTermControl: "own=Y AND plain=Y AND owner=N — the control that must read zero; the two-term version reports the owner-declined rows as defects, which is R134 in mirror image.",
  populations: "this declaration carries ONE population's answers. `types` is regenerated from this arm by script/m14/java-declaration.ts; `causeRulings` is regenerated by this file from the SAME arm. No field here is a leftover of an earlier population.",
}
writeFileSync(DECL, JSON.stringify(decl, null, 2) + "\n")
console.log(`wrote ${Object.keys(causes).length} priced cause(s) = ${priced} edges over a ${residual}-edge residual, population: ${fingerprint}`)
console.log(`moved ${Object.keys(methodologyNotes).length - 1} non-cause(s) to methodologyNotes`)
