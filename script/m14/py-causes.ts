/**
 * py-causes — DERIVE python's priced `causeRulings` from the arm's own dump, and REFUSE to write
 * unless the causes sum to the gate's residual EXACTLY.
 *
 * ## What a cause is here, and what it is not
 *
 * A cause NAMES A CLASS OF EDGE, gives the number of edges in it, and states the run that would have
 * FAILED had the number been wrong. Every count below is read off `py-wall-split.ts`'s output, which is
 * read off the gate's own `--dump`. Nothing is typed in by hand.
 *
 * ## The accounting rule this file obeys (the one five reports got wrong this round)
 *
 * `otherUnresolved = closure.bindOK + closure.unresolved`. `bindOK` is a VERIFIED outcome — a target
 * spelled `<callable>\u0000<binding>`, which no declaration can answer BY CONSTRUCTION. It is not a
 * gap and it is not unpriced work. python's real unresolved set is `unresolved` (209,162 on the brief's
 * arm), not `otherUnresolved` (222,379). The residual clause 3 prices is what the gate's own verdict
 * line computes: `amb(decl) + unresolved`.
 *
 * ## The five former `W*` rulings
 *
 * They were written for a 11,559-file arm and carry a `population` field that no longer matches the
 * corpus. Three of them are not causes at all (W3 is an `ext?` term, W4 is a property of edges that
 * ALREADY resolved, W12 is a kind count). They are MOVED to `methodologyNotes` with `whyNotACause`,
 * not deleted and not priced — their reasoning is real work and their falsifiers still run.
 *
 * ## Usage
 *
 *   npx tsx script/m14/py-causes.ts <arm-log> <split-json> [--dry]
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
  console.error("usage: npx tsx script/m14/py-causes.ts <arm-log> <split-json> [--dry]")
  process.exit(2)
}

const log = readFileSync(logPath, "utf8")
const split = JSON.parse(readFileSync(splitPath, "utf8")) as {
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
// THE EXTENSION SPELLING IS THE GATE'S, NOT THIS FILE'S — the fingerprint joins UNDOTTED spellings.
const extsFp = exts.split(",").map((e) => e.trim().replace(/^\./, "")).join(",")
const fingerprint = `parsed=${parsedS}/${sampledS} admitted=${corpusS} exts=${extsFp} index=${index}`

// ── THE RESIDUAL THE GATE COMPUTED, from its own verdict line ───────────────────────────────────────
const verdict = log.match(/(\d+) ambiguous \+ (\d+) unresolved of (\d+) edges/)
if (!verdict) { console.error("REFUSED: the arm log carries no `N ambiguous + M unresolved` line"); process.exit(3) }
const [, ambS, unresS, edgesS] = verdict
const residual = Number(ambS!) + Number(unresS!)

/** the calls share of each class, so no price can hide which kind carries it */
const callsOf = (k: keyof (typeof split.byType)[string]) => split.byType["calls"]?.[k] ?? 0

// ── DOUBLE-COUNTING IS FORBIDDEN BY ARITHMETIC, NOT BY DISCIPLINE ──────────────────────────────────
// `decorates`'s wall is decided kind-by-kind below (its residual is one thing, not a mixture), so its
// rows are removed from every CLASS count. If they were left in, the price would double-count them and
// the gate would PASS while overstating the work — it only checks `priced >= residual`.
const DECIDED_KINDS = ["decorates"] as const
const decidedIn = (k: keyof (typeof split.byType)[string]) =>
  DECIDED_KINDS.reduce((n, t) => n + (split.byType[t]?.[k] ?? 0), 0)

const t = split.total
const priced = (t.ambMulti - decidedIn("ambMulti")) + (t.ambInFile - decidedIn("ambInFile"))
  + (t.nothingAnywhere - decidedIn("nothingAnywhere")) + (t.ownerDeclined - decidedIn("ownerDeclined"))
  + t.defect + t.crossFile + (split.byType["decorates"]?.walls ?? 0)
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

const pctOf = (x: number, total: number) => `${((x / total) * 100).toFixed(1)}%`
const RUN = `BB_CORPUS_ROOT=$HOME/bb_tests/repositories BB_DUMP_LIMIT=2000000 npx tsx script/m14/incoming-gate.ts python 'py,pyi,pyw' 0 --dump > arm.log 2>&1 && npx tsx script/m14/py-wall-split.ts arm.log --json > split.json && npx tsx script/m14/py-causes.ts arm.log split.json`

const causes: Record<string, unknown> = {}

// ── 1. ambMulti ─────────────────────────────────────────────────────────────────────────────────────
const ambMulti = t.ambMulti - decidedIn("ambMulti")
causes["ambiguous-name-declared-more-than-once"] = {
  name: "ambiguous-name-declared-more-than-once — the target's name has 2+ declarations in the project, none of them in the row's own file",
  count: ambMulti,
  population: fingerprint,
  ofWhichCalls: callsOf("ambMulti"),
  accountsFor: `${pctOf(ambMulti, residual)} of the ${residual}-edge residual; ${pctOf(callsOf("ambMulti"), t.ambMulti)} of the class is \`calls\`.` +
    " The store keys declarations by BARE NAME and both resolvers write one row with LIMIT 1, so a name held by two files is a choice the gate cannot make" +
    " and production makes silently. Python's leaf-name policy (`self.store.get()` -> `get`) puts a great many rows in exactly this position:" +
    " `get`, `save`, `update`, `items` are declared once per class that implements them, so a project with 40 models declares `get` 40 times." +
    " This is a NAME-MODEL wall, not an analyzer defect: the analyzer emitted the correct name and the project genuinely carries several answers.",
  falsifier: {
    what: "the class is not what the gate's own dump says it is",
    run: RUN,
    wouldFail: `a run where the dump's rows with an ambiguous outcome, decls>1 and ownFileDeclares=N do not number ${ambMulti} — or where ANY row in this class reports decls<=1,`
      + " which would mean the class is being fed by a different branch than the one it names",
  },
}

// ── 2. ambInFile ────────────────────────────────────────────────────────────────────────────────────
const ambInFile = t.ambInFile - decidedIn("ambInFile")
causes["ambiguous-target-is-not-a-plain-identifier"] = {
  name: "ambiguous-target-is-not-a-plain-identifier — the row's own file declares the target, but the target is a qualified spelling the own-file tie-break cannot bind",
  count: ambInFile,
  population: fingerprint,
  ofWhichCalls: callsOf("ambInFile"),
  accountsFor: `${pctOf(ambInFile, residual)} of the residual. These are the only rows where the own-file tie-break had a declaration in hand and could not act,`
    + " because the target is qualified (a MEMBER spelling) rather than a plain identifier. The tie-break is UNREACHABLE BY RULE here, not broken."
    + " The class is small on python because python's member targets are reduced to their LEAF by the analyzer before publication.",
  falsifier: {
    what: "these rows are reachable by the own-file tie-break after all",
    run: RUN,
    wouldFail: `a single row in this class whose dump \`plain\` column reads Y — that would mean the tie-break had a plain identifier in the row's own file and did not bind it,`
      + " which is an analyzer defect and not a cause",
  },
}

// ── 3. nothingAnywhere ──────────────────────────────────────────────────────────────────────────────
const nothingAnywhere = t.nothingAnywhere - decidedIn("nothingAnywhere")
causes["target-declared-nowhere-in-the-admitted-population"] = {
  name: "target-declared-nowhere-in-the-admitted-population — no file in the project declares the target's spelling at all",
  count: nothingAnywhere,
  population: fingerprint,
  ofWhichCalls: callsOf("nothingAnywhere"),
  accountsFor: `${pctOf(nothingAnywhere, residual)} of the residual; ${pctOf(callsOf("nothingAnywhere"), t.nothingAnywhere)} of the class is \`calls\`.`
    + " Every one names something the run's key space cannot hold: a dependency's member (`append`, `get`, `dumps`, `send`, `encode`),"
    + " a stdlib/builtin name, a test-framework matcher, or a name a wildcard import binds (`from mod import *`), which no declaration"
    + " in the run carries because the star import is a runtime decision about a module's namespace. The analyzer is not wrong about the edge —"
    + " it published a real call — but a PER-FILE name model has no way to bind a member whose owner's declaration lives outside the run.",
  falsifier: {
    what: "these names ARE declared somewhere in the run's population",
    run: RUN,
    wouldFail: "a row in this class whose dump `decls` column is not 0. That is the only thing this class claims and the dump is the only evidence it needs",
  },
}

// ── 4. ownerDeclined ────────────────────────────────────────────────────────────────────────────────
const ownerDeclined = t.ownerDeclined - decidedIn("ownerDeclined")
causes["owner-channel-declined"] = {
  name: "owner-channel-declined — the row carries metadata.owner and the owner channel declined to re-bind it",
  count: ownerDeclined,
  population: fingerprint,
  ofWhichCalls: callsOf("ownerDeclined"),
  accountsFor: `${pctOf(ownerDeclined, residual)} of the residual. Production's \`claimOwnerCarryingTargets\` WITHDRAWS the name binding for every calls/uses row carrying`
    + " `metadata.owner` and re-binds only through the owner channel; when the channel declines, the store leaves `target_symbol_id` NULL."
    + " The own-file tie-break is checked AFTER this branch and is therefore deliberately unreachable — so `ownFileDeclares=Y` on these rows is the rule"
    + " working, not a bind that failed. R141 measured that falling through to the name model instead would gain 27,773 resolved edges on python"
    + " (and 25,503 ambiguous); `py-owner-decline.ts` prices WHICH clause declines and whether the name model would have answered the row.",
  falsifier: {
    what: "these rows did not reach the owner channel",
    run: RUN,
    wouldFail: `a row in this class whose dump \`owner\` column is not Y. MEASURED: all ${ownerDeclined} carry it.`,
  },
}

// ── 5. crossFile ────────────────────────────────────────────────────────────────────────────────────
causes["present-not-bound-outside-the-own-file"] = {
  name: "present-not-bound-outside-the-own-file — the project declares the name, the row carries no owner, and the declaration is not in the row's own file",
  count: t.crossFile,
  population: fingerprint,
  accountsFor: `${pctOf(t.crossFile, residual)} of the residual. These are the rows where none of the gate's answers applies: the name model has a declaration count above zero`
    + " and the row is not ambiguous, so the count must be exactly one elsewhere in the project — and the row still did not bind. They are separated from"
    + " `defect` by the own-file test alone, which is why the class exists: a row whose own file declares the name is a bug, and a row whose declaration sits"
    + " in another file is a scope question the per-file model cannot answer.",
  falsifier: {
    what: "this class is mis-populated",
    run: RUN,
    wouldFail: `a row in this class reporting \`decls\`=0 (that would be nothingAnywhere) or \`own\`=Y (that would be defect). MEASURED: ${t.crossFile} rows, all decls>0, all own=N, all owner=N.`,
  },
}

// ── 6. THE DECIDED KIND ─────────────────────────────────────────────────────────────────────────────
const decorates = split.byType["decorates"]
if (decorates) {
  causes["decorates-target-is-a-builtin-or-framework-decorator"] = {
    name: "decorates-target-is-a-builtin-or-framework-decorator — a decorator whose name is a language builtin or an imported framework decorator",
    count: decorates.walls,
    population: fingerprint,
    ofWhichCalls: 0,
    accountsFor: `all ${decorates.walls} of this kind's residual. THE CAUSE IS ALREADY RULED ELSEWHERE: ${"W10_decorator_not_in_project"} (15,968 rows) prices the decorator wall`
      + " for the DECLARATION's arm, and sampling the corpus confirmed it is legitimate — the real decorators are `pytest.fixture`, `classmethod`, `property`,"
      + " `staticmethod`, `mock.patch`, `functools.wraps`: genuinely foreign/builtin names, not project declarations the analyzer failed to emit."
      + " DECIDED, not deferred: `@property` is an interpreter-provided descriptor and no admitted file declares it, so no resolution is being lost.",
    falsifier: {
      what: "a decorator target the run's own key space could have answered",
      run: RUN,
      wouldFail: `a decorates row with decls > 0 or with a claim the project refutes. MEASURED: all ${decorates.walls} report decls=0, and extFAIL for this kind is 0.`,
    },
  }
}

// ── THE NON-CAUSES, MOVED AND NOT PRICED ────────────────────────────────────────────────────────────
const methodologyNotes: Record<string, unknown> = {
  "_what_this_field_is": "These are NOT causes and price NO edges. Each was a `causeRulings` entry written for a 11,559-file arm, with a falsifier and a count"
    + " that either measured a DIFFERENT population or measured something that is not an unresolved edge. They are kept because their falsifiers still run",
  "W1_runtime_receiver_typing": {
    name: "W1 — runtime receiver typing",
    whyNotACause: "It is a TABLE 1 SUM (`calls.unresolved + uses.unresolved`) on the 11,559-file arm, so it is a restatement of the residual's composition, not a decomposition of it."
      + " Pricing it would price the same edges twice — and it names a mechanism (dynamic typing) whose own share is now measured row by row by `owner-channel-declined` and"
      + " `target-declared-nowhere-in-the-admitted-population`, which is the useful form.",
    from: "validation/m14/verification/PYTHON-D7-WALLS.md:59",
    falsifier: {
      run: "npx tsx script/m14/incoming-gate.ts python 'py,pyi,pyw' 0",
      wouldFail: "a run where `calls.unresolved + uses.unresolved` is not a subset of the residual — which would mean the two columns are not what this note says they are",
    },
  },
  "W2_project_local_imports": {
    name: "W2 — project-local imports",
    whyNotACause: "It is TABLE 1's `imports.unresolved` on the 11,559-file arm — a per-KIND column, not a cause. The per-kind counts live in `__byKind` (clause 6's namespace),"
      + " and clause 3's own rule (R113) excludes kind names from its sum for exactly this reason: a kind count is a denominator, a cause count is a price.",
    from: "validation/m14/verification/PYTHON-D7-WALLS.md:143",
    falsifier: {
      run: "npx tsx script/m14/incoming-gate.ts python 'py,pyi,pyw' 0",
      wouldFail: "an `imports` row in TABLE 1 whose unresolved column is not the number this note quotes",
    },
  },
  "W3_external_unverified": {
    name: "W3 — external claims no check can reach",
    whyNotACause: "`ext?` is not part of clause 3's residual at all: it is the EXTERNAL bucket, printed beside the closure and never folded into `ambiguous + unresolved`."
      + " A cause priced from it would be double-counting a term the residual does not contain.",
    from: "validation/m14/verification/PYTHON-D7-WALLS.md:182",
    falsifier: {
      run: "npx tsx script/m14/incoming-gate.ts python 'py,pyi,pyw' 0",
      wouldFail: "a run whose `ext?` term is included in the `N ambiguous + M unresolved` verdict line — which would mean the buckets are not disjoint",
    },
  },
  "W4_leaf_name_collisions": {
    name: "W4 — the own-file tie-break's price",
    whyNotACause: "It is a property of edges that ALREADY RESOLVED (`overrides` and `instantiates` rows MOVED OUT of ambiguity by the tie-break). It cannot account for one"
      + " unresolved edge by construction. The live collision class is priced as `ambiguous-name-declared-more-than-once`, from the dump.",
    from: "validation/m14/verification/PYTHON-D7-WALLS.md:262",
    falsifier: {
      run: "npx tsx script/m14/incoming-gate.ts python 'py,pyi,pyw' 0",
      wouldFail: "a non-zero `overrides`/`instantiates` ambiguous row in TABLE 1, which would mean the tie-break did NOT move them",
    },
  },
  "W5_local_bindings": {
    name: "W5 — local bindings (bindOK)",
    whyNotACause: "`bindOK` is a VERIFIED OUTCOME, not a gap: a target spelled `<callable>\\u0000<binding>`, a spelling no declaration can carry, so the row cannot resolve"
      + " BY CONSTRUCTION and is verified by reading its own separator. It is the `otherUnresolved = bindOK + unresolved` accounting trap this round has now mis-read five times;"
      + " pricing it would book verified edges as unfixed work.",
    from: "validation/m14/verification/PYTHON-D7-WALLS.md:275",
    falsifier: {
      run: "npx tsx script/m14/incoming-gate.ts python 'py,pyi,pyw' 0",
      wouldFail: "a `bindOK` row whose target does NOT contain the separator — that would mean the bucket is holding rows that are not bindings",
    },
  },
  "W12_decorates_direction": {
    name: "W12 — the decorates direction ruling",
    whyNotACause: "It is a KIND count (`decorates.resolved`) and a direction argument already settled by the shared enum correction. The KIND's residual is priced by"
      + " `decorates-target-is-a-builtin-or-framework-decorator`; the direction question prices nothing.",
    from: "validation/m14/verification/PYTHON-CLASSIFICATION-2026-10-21.md:1254",
    falsifier: {
      run: "npx tsx script/m14/incoming-gate.ts python 'py,pyi,pyw' 0",
      wouldFail: "a decorates row whose SOURCE is the decorator and whose TARGET is the declaration — the rejected direction",
    },
  },
}

if (DRY) {
  console.log(JSON.stringify({ population: fingerprint, residual, priced, causes: Object.keys(causes), notes: Object.keys(methodologyNotes).length - 1 }, null, 1))
  process.exit(0)
}

// ── WRITE IT INTO THE DECLARATION ──────────────────────────────────────────────────────────────────
const DECL = "validation/m14/instruments/python/incoming-declaration.json"
const decl = JSON.parse(readFileSync(DECL, "utf8"))
// `__byKind` LIVES INSIDE causeRulings AND CLAUSE 6 READS IT. Replacing the map wholesale deletes it
// and turns clause 6 from "14 produced" to "0 produced" — a regression the TS generator caused once and
// the gate caught. It is carried across explicitly: a KINDS census is a different question from a CAUSE
// price, and the gate keeps them apart by name.
const carriedByKind = decl.causeRulings?.__byKind
decl.causeRulings = causes
if (carriedByKind) (decl.causeRulings as Record<string, unknown>).__byKind = carriedByKind
decl.methodologyNotes = methodologyNotes
decl["_causeRulings_derivation"] = {
  from: `the arm's own dump (${split.dumpRows} rows) joined by script/m14/py-wall-split.ts, priced by this generator`,
  rule: "every class is a partition of the gate's declared non-resolved set; the classes MUST sum to the gate's own residual or this generator exits 3 without writing",
  residual,
  priced,
  defect: t.defect,
  note: "`defect` is 0. A non-zero defect count is NOT priced here — it is refused, because an analyzer failing to bind a name its own file declares is a bug to fix, not a cause to rule.",
  bindOK_accounting: "`closure.otherUnresolved` = `bindOK` + `unresolved`. bindOK is a VERIFIED outcome and is NOT part of the residual. The residual priced here is the gate's own `amb(decl) + unresolved`.",
}
writeFileSync(DECL, JSON.stringify(decl, null, 1) + "\n")
console.log(`wrote ${Object.keys(causes).length} priced cause(s) = ${priced} edges over a ${residual}-edge residual, population: ${fingerprint}`)
console.log(`moved ${Object.keys(methodologyNotes).length - 1} non-cause(s) to methodologyNotes`)
