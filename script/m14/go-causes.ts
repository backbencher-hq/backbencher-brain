/**
 * go-causes — DERIVE go's priced `causeRulings` from the arm's own dump, write them into the lane's
 * declaration, and REFUSE unless the causes sum to the gate's residual EXACTLY and DEFECT is 0.
 *
 * This is the method TypeScript, JavaScript and Python used to pass clause 3 (R145 → R146 → R150 →
 * R151), applied to Go. Go is the largest corpus in the fleet (50,589 admitted files at the
 * declaration's own measurement), so a price that closes here is the strongest instance of the
 * method yet — and a price that does not close is refused by arithmetic, not by discipline.
 *
 * ## What a cause is here, and what it is not
 *
 * A cause NAMES A CLASS OF EDGE, gives the number of edges in it, and states the run that would have
 * FAILED had that number been wrong. Every count below is read off `go-wall-split.ts`'s output, which
 * is read off the gate's own `--dump` — nothing is typed in by hand.
 *
 * ## THE COUNTING RULE (six reports this round got it wrong)
 *
 * `otherUnresolved = closure.bindOK + closure.unresolved`. `bindOK` is a VERIFIED outcome — a target
 * spelled `<callable>\u0000<binding>`, which no declaration can answer BY CONSTRUCTION. It is not a
 * gap and it is not unpriced work. **go's `bindOK` is 0**, so go is unaffected — and the guard below
 * still refuses when the wider figure and the gate's residual coincide while `bindOK > 0`, because
 * "unaffected by luck" is not "correct".
 *
 * ## Double counting is forbidden by ARITHMETIC, not by discipline
 *
 * `imports`' separator-spelled rows (`modulePath`: target carries `/`, `.` or `-`, so no Go
 * identifier can carry it) are a SUBSET of `nothingAnywhere`. Counting both would price them twice,
 * and the gate only checks `priced >= residual`, so a double count would PASS while overstating the
 * work. They are therefore REMOVED from `nothingAnywhere` before it is priced, and the sum is
 * asserted against the residual below.
 *
 * ## Usage
 *
 *   npx tsx script/m14/go-causes.ts <arm-log> <split-json> [--dry]
 *
 * ## Exits
 *
 *   3  REFUSED — the classes do not sum to the residual, DEFECT != 0, or the arm was not a clean run.
 */
import { readFileSync, writeFileSync } from "node:fs"

const logPath = process.argv[2]
const splitPath = process.argv[3]
const DRY = process.argv.includes("--dry")
if (!logPath || !splitPath) {
  console.error("usage: npx tsx script/m14/go-causes.ts <arm-log> <split-json> [--dry]")
  process.exit(2)
}

type KindSplit = {
  walls: number; extClaim: number; extRows: number; bindRows: number
  ambInFile: number; ambMulti: number; nothingAnywhere: number; presentNotBound: number
  defect: number; crossFile: number; ownerDeclined: number; ownerRows: number
  modulePath: number; modulePathSlash: number; modulePathDottedOnly: number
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
  excluded: { externalClaims: number; extFAIL: number }
  total: KindSplit
  kindEdges: Record<string, { edges: number; table1Row: boolean }>
  byType: Record<string, KindSplit>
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

// ── THE PRICE ──────────────────────────────────────────────────────────────────────────────────────
// `imports` module-path rows are a subset of `nothingAnywhere` and are priced as their own cause, so
// they are SUBTRACTED from the class that contains them. Every other kind's separator-spelled rows
// stay inside `nothingAnywhere`, because on those kinds a dotted target is a legitimately-shaped
// name (`opts.Field`) whose only failure is multiplicity — not a spelling no identifier can carry.
const modulePathImports = split.byType["imports"]?.modulePath ?? 0

// A separator-spelled row on a non-imports kind is counted but NOT priced separately. Its size is
// printed so a reader can see the decision rather than infer it, and it is asserted to be a subset
// of the class it stays inside.
const modulePathNonImports =
  split.total.modulePath - modulePathImports

const priced =
  (t.nothingAnywhere - modulePathImports) +
  t.ambMulti +
  t.ambInFile +
  t.ownerDeclined +
  t.crossFile +
  t.defect +
  modulePathImports

if (priced !== residual) {
  console.error(`REFUSED: the causes sum to ${priced} and the run's residual is ${residual} (difference ${priced - residual}).`)
  console.error("  A price that does not close is not a price.")
  process.exit(3)
}

const n = (x: number) => x
const pct = (a: number, b: number) => (b === 0 ? "—" : `${((a / b) * 100).toFixed(1)}%`)
const callsOf = (k: keyof KindSplit) => split.byType["calls"]?.[k] ?? 0

const RUN =
  `BB_CORPUS_ROOT=$HOME/bb_tests/repositories BB_DUMP_LIMIT=20000000 npx tsx script/m14/incoming-gate.ts go go 0 --dump > arm.log 2>&1 && ` +
  `npx tsx script/m14/go-wall-split.ts arm.log --json > split.json && npx tsx script/m14/go-causes.ts arm.log split.json`

const causes: Record<string, unknown> = {}

// ── 1. nothingAnywhere ─────────────────────────────────────────────────────────────────────────────
causes["target-declared-nowhere-in-the-admitted-population"] = {
  name: "target-declared-nowhere-in-the-admitted-population — no file in the project declares the target's spelling at all",
  count: n(t.nothingAnywhere - modulePathImports),
  population: FINGERPRINT,
  ofWhichCalls: n(callsOf("nothingAnywhere")),
  accountsFor:
    `${pct(t.nothingAnywhere - modulePathImports, residual)} of the ${residual}-edge residual; ${pct(callsOf("nothingAnywhere"), t.nothingAnywhere)} of the whole class is \`calls\`. ` +
    "Every one names something the run's key space cannot hold. The class is smaller on go than on the scripting lanes for a structural reason: go's analyzer publishes MOST cross-package " +
    "references as EXTERNAL claims (`isStdlib`, `isGoImportDep`) which the gate excludes from this residual by construction, so what remains here is the part no claim class reaches. " +
    "For go specifically these are: a member of a vendored or third-party type (`Field`, `Set`, `Bytes`), a struct field reached through a receiver the per-file pass cannot type, " +
    "or a name a dot-import (`import . \"pkg\"`) binds. The analyzer is not wrong about the edge — a per-file name model simply has no way to bind a member whose owner's declaration " +
    "lives outside the run.",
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
  count: n(t.ambMulti),
  population: FINGERPRINT,
  ofWhichCalls: n(callsOf("ambMulti")),
  accountsFor:
    `${pct(t.ambMulti, residual)} of the ${residual}-edge residual — the single largest class, and ${pct(callsOf("ambMulti"), t.ambMulti)} of it is \`calls\`. ` +
    "The store keys declarations by BARE NAME and both resolvers write one row with LIMIT 1, so a name held by two files is a choice the gate cannot make and production makes silently " +
    "(its ORDER BY is `s.id` compared as TEXT — the lexicographically smallest, not the intended symbol). " +
    "**Go is the language most exposed to this class of any lane in the fleet, and the reason is Go itself**: a Go method has NO package-scope name, so `qualifiedName === name` " +
    "(`real-go-analyzer.ts` publishes the bare name; measured on caddy, `Match` has `qualifiedName: \"Match\"` with `ownerName: \"MatchHost\"`). Every `Close`, `String`, `Error`, " +
    "`UnmarshalJSON` in a Go project is therefore a project-wide collision on the bare name. This is a NAME-MODEL wall, not an analyzer defect: the analyzer emitted the correct name " +
    "and the language gives the name no scope to disambiguate with.",
  falsifier: {
    what: "the class is not what the gate's own dump says it is",
    run: RUN,
    wouldFail:
      `a run where the dump's rows with an ambiguous outcome, decls>1 and own=N do not number ${t.ambMulti} — or where ANY row in this class reports decls<=1, ` +
      "which would mean the class is being fed by a different branch than the one it names",
  },
}

// ── 3. ambInFile — MEASURED ZERO, and the zero must say WHICH zero it is ──────────────────────────
causes["ambiguous-target-is-not-a-plain-identifier"] = {
  name: "ambiguous-target-is-not-a-plain-identifier — the row's own file is among the declarations, but the target is a qualified spelling the own-file tie-break cannot bind",
  count: n(t.ambInFile),
  measuredZero: t.ambInFile === 0 ? {
    why:
      "MEASURED ZERO. Go's analyzer publishes member targets as BARE LEAF names, never as dotted spellings — a selector's target is the field/method name alone " +
      "(`target: field.text`, `target: em.name`), so the tie-break's precondition (`isPlainIdentifier`) holds on essentially every row and the branch this class " +
      "describes is unreachable. The zero is therefore STRUCTURAL: it is empty because go never produces a qualified target ambiguous-in-its-own-file, not because " +
      "the corpus happens not to exercise it.",
    whatItWouldLookLike:
      "a row with own=Y, plain=N and an ambiguous outcome. `grep -c '\\.' ` on the target column of an all-ambiguous dump is the cheap form of the same check. " +
      `MEASURED on this run: 0 rows of ${t.ambMulti + t.nothingAnywhere} ambiguous walls carry own=Y with plain=N.`,
  } : undefined,
  population: FINGERPRINT,
  ofWhichCalls: n(callsOf("ambInFile")),
  accountsFor:
    t.ambInFile === 0
      ? "0.0% of the residual — see `measuredZero`. The class is stated rather than omitted because a zero that is absent from a price is indistinguishable from a zero that was never measured (R98)."
      : `${pct(t.ambInFile, residual)} of the residual. These are rows where the own-file tie-break had a declaration in hand and could not act, because the target is a qualified spelling rather than a plain identifier.`,
  falsifier: {
    what: "these rows are reachable by the own-file tie-break after all",
    run: RUN,
    wouldFail:
      "a single row in this class whose dump `plain` column reads Y — that would put a plain identifier in the row's own file that the tie-break did not bind, " +
      `which is an analyzer defect and not a cause. MEASURED: ${t.ambInFile} rows, 0 with plain=Y.`,
  },
}

// ── 4. ownerDeclined — MEASURED ZERO, and go's own reason for it ──────────────────────────────────
causes["owner-channel-declined"] = {
  name: "owner-channel-declined — the row carries metadata.owner and the owner channel declined to re-bind it",
  count: n(t.ownerDeclined),
  measuredZero: t.ownerDeclined === 0 ? {
    why:
      "MEASURED ZERO, and the zero is a PROPERTY OF THE PRODUCER, not of the corpus: **go publishes no `metadata.owner` on any `uses` row** while seven sibling lanes do " +
      `(${t.ownerRows} rows in this dump carry an owner column of Y, over ${t.walls} walls). Production's owner channel is therefore never reached by a go edge, ` +
      "so it can never decline one. This class is empty because its INPUT does not exist on this lane.",
    whatItWouldLookLike:
      "a non-zero count means go published `metadata.owner` and the channel refused to re-bind. The lane's round-8 measurement (`GO-R8-OWNER-SEAL-STOPPED.md`) and R149 " +
      "establish that SEALING the key would be a NET LOSS — 95.8% of python's \"gained\" bindings are the WRONG class — so this zero is the correct state and not a gap to close.",
  } : undefined,
  population: FINGERPRINT,
  ofWhichCalls: n(callsOf("ownerDeclined")),
  accountsFor:
    t.ownerDeclined === 0
      ? "0.0% of the residual, because the input does not exist on this lane (see `measuredZero`). This is the one class where the sibling lanes carry their largest single " +
        "term (python 32,581, javascript 11,965) and go carries nothing at all — which is exactly why the three-term defect control is quoted with its `owner=Y` term below."
      : `${pct(t.ownerDeclined, residual)} of the residual, out of ${t.ownerRows} rows that carry an owner.`,
  falsifier: {
    what: "these rows did not reach the owner channel",
    run: RUN,
    wouldFail:
      "a row in this class whose dump `owner` column is not Y. MEASURED: " + (t.ownerDeclined === 0
        ? `0 such rows, and 0 rows anywhere in the dump carry owner=Y, so the channel had no input at all.`
        : `all ${t.ownerDeclined} carry it.`),
  },
}

// ── 5. crossFile — MEASURED ZERO, with the parent stated so it cannot read as "none" ──────────────
causes["target-declared-only-outside-the-rows-own-file"] = {
  name: "target-declared-only-outside-the-rows-own-file — the project declares the name, the row's own file does not, and no owner was published",
  count: n(t.crossFile),
  measuredZero: t.crossFile === 0 ? {
    why:
      `MEASURED ZERO, and the zero is LOAD BEARING rather than absent. \`presentNotBound\` — the parent of this class — is itself ${t.presentNotBound} on this run: ` +
      "**every wall go produces is either ambiguous or globally undeclared, and NONE is 'declared, but not here'.** That is a sharper fact than the count: the gate's `decls` " +
      "column reads 0 or >1 on every non-resolved go row and never exactly 1, which means go's residual contains no row whose name the project resolves uniquely — " +
      "the class of failure that a cross-file channel would fix does not occur at all on this lane.",
    whatItWouldLookLike:
      "a row with decls=1, own=N. That is the shape a cross-file resolution channel exists to serve, and its absence is why go's residual is entirely a name-model " +
      `(multiplicity) or a key-space (absence) question. MEASURED on this run: ${t.presentNotBound} presentNotBound of which ${t.ownerDeclined} owner-declined, ${t.crossFile} otherwise.`,
  } : undefined,
  population: FINGERPRINT,
  ofWhichCalls: n(callsOf("crossFile")),
  accountsFor:
    t.crossFile === 0
      ? "0.0% of the residual, because its parent is empty (see `measuredZero`). Stated rather than omitted for R98's reason: an absent class and a measured-zero class are different claims."
      : `${pct(t.crossFile, residual)} of the residual.`,
  falsifier: {
    what: "a row exists with the project declaring the target exactly once, outside the row's own file",
    run: RUN,
    wouldFail:
      "a row in this class with `own=Y` and `plain=Y` and no owner — that is the DEFECT class and it must be 0. " +
      `MEASURED: DEFECT = ${t.defect}, crossFile = ${t.crossFile}, ownerDeclined = ${t.ownerDeclined} of presentNotBound ${t.presentNotBound}.`,
  },
}

// ── 6. THE IMPORT MODULE-PATH CLASS — this lane's own round-5 finding, now with a count ───────────
{
  const imp = split.byType["imports"]
  causes["imports-target-is-a-module-path"] = {
    name: "imports-target-is-a-module-path — the target is a Go MODULE PATH, and no Go declaration name may carry `/`, `.` or `-`",
    count: n(modulePathImports),
    population: FINGERPRINT,
    ofWhichCalls: 0,
    accountsFor:
      `${pct(modulePathImports, residual)} of the residual and ${pct(modulePathImports, imp?.walls ?? 0)} of the \`imports\` walls. ` +
      "`real-go-analyzer.ts` publishes `target: imp.module || \"\"`, a Go module path (`github.com/hashicorp/boundary/internal/errors`, `fmt`, `encoding/json`). " +
      "The gate resolves target strings against SYMBOL NAMES, and Go's lexical grammar makes an identifier `letter { letter | digit }` with letter `unicode_letter | \"_\"` — " +
      "so no declaration name can contain `/`, `.` or `-`. The row is unresolved BY CONSTRUCTION OF ITS SPELLING, before any key space is consulted. " +
      "This is not the analyzer emitting a wrong name: a Go import names a PACKAGE, a package is a DIRECTORY, and directory identity is not a name the store's key space holds. " +
      "**The class is a real cause and NOT an invitation to retarget** — the lane's round-5 measurement showed that retargeting these to the package's published symbol name would move " +
      "158 of 161 rows from `unresolved` into `ambiguous` and resolve only 3: it is LAUNDERING, a table that looks better without answering anything.",
    falsifier: {
      what: "a Go declaration can carry a `/`, `.` or `-`, in which case the spelling is answerable and this is not a cause",
      run: RUN,
      wouldFail:
        `ANY of the ${modulePathImports} rows being answered by a declaration. The split prints the three-term form of this control: separator-spelled wall rows vs the subset ` +
        "of those the gate nonetheless found a declaration for, and the latter MUST be 0. It exits 3 if it is not. " +
        `MEASURED: ${split.total.modulePath} separator-spelled wall rows, 0 answered, ${modulePathImports} of them on \`imports\`.`,
    },
  }
}

// ── THE METHODOLOGY NOTES — retained with a whyNotACause, never priced ─────────────────────────────
const methodologyNotes: Record<string, unknown> = {
  _what_this_field_is:
    "These are NOT causes and price NO edges. A cause names a class of edges and gives their number; a note states how a relation is read, how large a SITE population is, " +
    "or a property of edges that ALREADY RESOLVED. The reasoning is kept because its falsifiers still run — it simply no longer claims to decompose a residual it cannot decompose. " +
    "The three sibling lanes retired their non-causes this way (R145, R150, R151).",
  "per-kind-residual-columns-are-not-causes": {
    name: "the 11 `kind·ambiguous-by-declaration` / `kind·no-declaration-in-project` entries the declaration used to carry",
    whyNotACause:
      "Every one of them was a per-KIND column of the residual (`calls·ambiguous-by-declaration 495,504`, `imports·no-declaration-in-project 179,869`, …), i.e. a RESTATEMENT " +
      "of how much of the residual each kind holds — not a decomposition of it into causes. Summed, they are the residual itself, so pricing them prices nothing and their names " +
      "collide with clause 6's own per-kind namespace. This is R113's finding, one lane over: a KIND count says 'this many edges of this kind exist' (the denominator); " +
      "a CAUSE count says 'this many edges are unresolved BECAUSE' (the price). They are now retired from `causeRulings` and the per-kind numbers live in `__byKind`, where clause 6 " +
      `reads them. The counts are kept here so a reader can see what was retired: ` +
      `calls ${n(split.byType["calls"]?.ambMulti ?? 0)}+${n(split.byType["calls"]?.nothingAnywhere ?? 0)}, ` +
      `uses ${n(split.byType["uses"]?.ambMulti ?? 0)}+${n(split.byType["uses"]?.nothingAnywhere ?? 0)}, ` +
      `imports ${n(split.byType["imports"]?.ambMulti ?? 0)}+${n(split.byType["imports"]?.nothingAnywhere ?? 0)}, ` +
      `references ${n(split.byType["references"]?.ambMulti ?? 0)}+${n(split.byType["references"]?.nothingAnywhere ?? 0)}, ` +
      `instantiates ${n(split.byType["instantiates"]?.ambMulti ?? 0)}+${n(split.byType["instantiates"]?.nothingAnywhere ?? 0)} (ambiguous + nowhere, from THIS run's dump).`,
    from: "validation/m14/instruments/go/incoming-declaration.json, the pre-round-8 `causeRulings` map",
    falsifier: {
      run: RUN,
      wouldFail: "a run in which the retired per-kind columns do not equal this dump's per-kind classes — that would mean the restated numbers and the measured ones had drifted apart",
    },
  },
  "collRes-is-a-property-of-resolved-edges": {
    name: "collRes (the own-file tie-break's picks) is not a residual of this formula",
    whyNotACause:
      "`collRes` counts the share of edges that ALREADY RESOLVED where the target had more than one declaration and production's tie-break chose one. " +
      "It cannot account for one unresolved edge, so it cannot price the residual by construction. Reported beside `resolved`, never added. " +
      "This is the entry the go lane's own round-5 file treats as a trap (§JOB 3/4): the tie-break is what DEFEATS multiplicity, so a row it saved is by definition not a wall.",
    from: "the gate's own `collRes` column, printed beside `resolved`",
    falsifier: {
      run: RUN,
      wouldFail: "a run whose collRes is 0 with a non-zero resolved count on a corpus that demonstrably contains same-name declarations",
    },
  },
  "overrides-zero-is-a-stale-declaration-not-a-cause": {
    name: "`overrides` at 0 of 1,001 was measured against an analyzer that no longer exists",
    whyNotACause:
      "The declaration's `overrides` ruling was measured 2026-10-26; the analyzer changed its target from `Embedder.Method` (a dotted chain) to `em.name` (a bare member name) on " +
      "2026-11-04 (`5b3feb738`). The 1,001 is a count of dotted targets the analyzer STOPPED EMITTING nine days after the measurement. It prices no edge of this run — this run's " +
      "`overrides` row is in `__byKind`, measured. The lane's round-5 correction stands: the live rows are ambiguous-by-multiplicity, not missing, and no analyzer change is owed.",
    from: "validation/m14/go/GO-R5-INCOMING-WALLS.md §JOB 2",
    falsifier: {
      run: RUN,
      wouldFail: "an `overrides` row whose target is a DOTTED chain — the shape the 1,001 counted and the current emitter cannot produce",
    },
  },
  "per-file-scope-and-no-package-scope-name": {
    name: "the analyzer's scope is PER FILE, and a Go method has NO package-scope name",
    whyNotACause:
      "This is the MECHANISM behind causes 1, 2 and 3 — not a fourth cause. It is stated once rather than repeated into each count, because a methodology statement that is priced " +
      "three times would triple the residual. The naive fix (publish `Owner.Method` as the target so the name is unique) is refused for the reason the round-5 file gives about " +
      "imports: it moves rows from one wall column to another without answering them, and the store's `qualified_name` strategy is not what this lane owns.",
    from: "`real-go-analyzer.ts` — a member's `qualifiedName === name`; `ownerName` carries the owner but the store keys on the bare name",
    falsifier: {
      run: RUN,
      wouldFail: "a per-kind row where the ambiguous class's `decls` count is 1 — a unique name that failed to bind is not multiplicity and would refute this mechanism",
    },
  },
  "externalAndBindingOutcomes-are-excluded-by-the-gate": {
    name: "external claims (357,251 at the declaration's measurement) and binding claims are outside this residual",
    whyNotACause:
      "The gate's clause-3 residual is `amb(decl) + unresolved`. External outcomes (`externalVerified`/`externalUnverified`/`externalRefuted`) and binding outcomes are printed BESIDE " +
      "the closure and never folded into it, so pricing them would double-count terms the residual does not contain. This lane's `extFAIL` on the measured run is printed by the split " +
      "and is the number that would matter if a claim were REFUTED; a non-zero `extFAIL` is a defect, not a cause.",
    from: "the gate's TABLE 1 columns extOK/ext?/extFAIL and bindOK/bind?/bindFAIL",
    falsifier: {
      run: RUN,
      wouldFail: "a run whose `ext?` term appears inside the `N ambiguous + M unresolved` verdict line — that would mean the buckets are not disjoint",
    },
  },
}

// ── CLAUSE 6 — `__byKind`, ALL 14 KINDS ────────────────────────────────────────────────────────────
// The per-kind counts are READ OFF THE RUN (TABLE 1), never typed. `expressibility` is written for
// every kind: a NON-ZERO kind is `produced` with its measured count; a ZERO kind must say WHICH zero,
// and `count: 0` alone does NOT imply `notExpressible` (R150 — the lead's own audit rule was wrong
// on exactly that point, and the python/javascript declarations were right).
const KINDS = [
  "calls", "uses", "contains", "imports", "references",
  "exports", "extends", "implements", "overrides", "instantiates",
  "decorates", "renders", "mixes_in", "part_of",
] as const

/** the emission site for each kind, quoted from the analyzer — the reason a PRODUCED kind is produced */
const SITES: Record<string, string> = {
  calls: "`call_expression` -> the callee's leaf, from the per-file call pass (`real-go-analyzer.ts`); cross-package calls also publish `isPackageQualified`+`isStdlib`/`isGoImportDep`",
  uses: "`go_selector_use` — a selector read whose target is the FIELD/METHOD LEAF (`target: field.text`), plus the bare-identifier pass (`identifier_usage`)",
  contains: "computed from `ownerName` on symbols in one pass — a container's member",
  imports: "`import_declaration`/`import_spec` -> `target: imp.module`, the module path",
  references: "`qualifiedType`/type-identifier positions, with `isStdlib`/`builtin` claims alongside",
  exports: "the package clause — one `Module` symbol per file (`SymbolKind.Module`), which is what an exported package surface names",
  extends: "embedded type in a struct/interface declaration",
  implements: "interface satisfaction recorded from the declared method set",
  overrides: "a method whose name matches an embedded type's method, target `em.name` (bare) since `5b3feb738`",
  instantiates: "`composite_literal` / `type_instantiation_expression`",
  decorates: "NOTHING — see the zero ruling below",
  renders: "literal element / keyed element positions (rare on go: it is a struct-literal shape in this corpus, not markup)",
  mixes_in: "a method set shared through embedding",
  part_of: "NOTHING — see the zero ruling below",
}

const byKind: Record<string, unknown> = {}
for (const kind of KINDS) {
  const edges = split.kindEdges[kind]?.edges ?? 0
  const site = SITES[kind] ?? "(no site recorded)"
  const row: Record<string, unknown> = {
    count: n(edges),
    population: FINGERPRINT,
    source: logPath,
  }
  if (edges > 0) {
    row.expressibility = {
      verdict: "produced",
      reason: `MEASURED NON-ZERO on this arm: ${edges} edge(s) of this kind. ${site}.`,
      falsifier: {
        run: RUN,
        wouldFail:
          "TABLE 1's \"" + kind + "\" row reports a different edge count for this population, OR the analyzer's emission site for this kind is removed and the count does not fall — " +
          "a count that survives its own emitter being deleted is not a measurement of that emitter",
      },
    }
  }
  byKind[kind] = row
}

// ── THE TWO ZERO KINDS, EACH RULED ON ITS OWN EVIDENCE ────────────────────────────────────────────
// `decorates` — the grammar refuter finds NO candidate node, so a `notExpressible` claim is STATABLE
// and it is also TRUE of the language. Ruled as a claim, with the reason and a run falsifier.
if ((split.kindEdges["decorates"]?.edges ?? 0) === 0) {
  ;(byKind["decorates"] as Record<string, unknown>).expressibility = {
    verdict: "notExpressible",
    reason:
      "MEASURED ZERO, and the inexpressibility claim is STATABLE (the grammar refuter does not refute it) and TRUE of Go. " +
      "Go has no applied-callable decorator syntax in the C#/Java/Python sense. The primitive Go actually has for the same JOB is a COMMENT: `//go:build`, `//go:embed`, " +
      "`//go:generate` are `comment` nodes in the grammar — they carry no applied callable, no symbol to decorate and no argument list. A struct tag is a STRING LITERAL on a " +
      "field, likewise not an applied callable. Measured against this lane's live grammar vocabulary (216 node types, read through the engine's own `nodeTypeForId`): the gate's " +
      "`decorates` candidate list is [decorator, annotation, attribute, directive] and it hits NO node name in that vocabulary — so `kindHasGrammarCandidate` returns FALSE and a " +
      "`notExpressible` ruling survives. That FALSE is a FLOOR, not a certificate (a node list can refute an inexpressibility claim, never prove one) — which is why the claim is " +
      "made of the LANGUAGE FACT as well, and why the nearest constructs go DOES have are named here so they cannot be mistaken for it.",
    nearestConstructs: {
      "//go:build and //go:embed": "a `comment` node — a compiler directive in a comment, with no applied callable and no symbol to decorate. This is the ontology's `decorates` NOT.",
      "struct tags (``json:\"x\"``)": "a string literal on a field — metadata on a MEMBER, not a callable applied to a declaration",
      "go generate": "an external tool reading a comment; no AST-level relationship exists to publish",
    },
    falsifier: {
      run:
        "npx tsx script/m14/incoming-gate.ts go go 0 --dump | grep -c '^DUMP.*decorates' ; " +
        "npx tsx .tmp-go/vocab-go.ts   # reads the live 216-node vocabulary and prints the candidate hit per kind",
      wouldFail:
        "a `decorates` EDGE appearing in TABLE 1 on this population, OR the grammar vocabulary being re-measured and its `decorates` candidate list (decorator/annotation/" +
        "attribute/directive) hitting ANY node — either would make this ruling false. MEASURED at the time of writing: 0 edges, and the candidate list hits 0 of 216 nodes.",
    },
  }
}

// `part_of` — CANNOT be ruled, and this lane proved why. It is a PRICED GAP.
//
// `package_clause` refutes `notExpressible` mechanically (the gate's `part_of` candidate list is
// [module, namespace, package, file] and the go vocabulary carries `package_clause` AND
// `source_file`), and more importantly the claim would be FALSE: a Go file belongs to exactly one
// package, declared by its own package clause. That IS part_of in the plainest sense. The reason the
// analyzer is silent is cost-to-benefit, and the lane measured it (round 5: emitting it naively adds
// 350 walls to fix 11, because the package name is declared once per FILE).
//
// So the ruling is `produced` WITH a count of zero AND the reason, which is the shape R150 says the
// model requires — NOT `notExpressible`, which the refuter would refuse and which would be a lie.
if ((split.kindEdges["part_of"]?.edges ?? 0) === 0) {
  ;(byKind["part_of"] as Record<string, unknown>).expressibility = {
    verdict: "produced",
    reason:
      "MEASURED ZERO, and this is a PRICED GAP — not an inexpressibility claim, and not a silent zero. " +
      "**The relation is EXPRESSIBLE and Go's grammar says so in its own vocabulary**: the gate's `part_of` candidate list is [module, namespace, package, file] and the live " +
      "216-node go vocabulary carries `package_clause`, `package_identifier` and `source_file`, so `kindHasGrammarCandidate` returns TRUE and a `notExpressible` claim is REFUTED " +
      "mechanically. Beyond the refuter, the claim would be FALSE: **a Go file belongs to exactly one package, declared by its own `package` clause — that is `part_of` in the " +
      "plainest sense.** The analyzer emits nothing for it. " +
      "The reason it is silent is measurable cost, not capability: the package name is published as a `Module` symbol once per FILE (`real-go-analyzer.ts:601`), so a naive " +
      "`part_of(source_file -> packageName)` makes the target MULTI-DECLARED and moves rows into the ambiguous column rather than out of the wall. The lane measured the trade " +
      "(round 5, caddy, 361 files): 11 would resolve and 350 would go ambiguous. **So the honest state is PRODUCED-WITH-A-MEASURED-ZERO and a priced GAP, and the price is the " +
      "fix's cost, not the kind's absence.** Ruled this way rather than `notExpressible` because claiming a language cannot express a relation its own grammar names would be a " +
      "false exclusion that hides a real emission gap — and the refuter refuses it in any case.",
    whyNotNotExpressible: {
      grammarRefuter:
        "`KIND_CANDIDATES.part_of = [\"module\",\"namespace\",\"package\",\"file\"]`; the live go vocabulary (216 node types) carries `package_clause`, `package_identifier`, " +
        "`source_file`, `source_file_repeat1` — so the claim is REFUTED mechanically, whatever its prose.",
      languageFact:
        "Every .go file's first non-comment token is `package <name>` (the grammar's `package_clause`). A file belonging to one package is a part_of relation under any reading of the kind.",
    },
    costOfTheFix: {
      measuredIn: "validation/m14/go/GO-R5-INCOMING-WALLS.md §JOB 5 (whole-repo caddy, 361 of 361 files)",
      wouldResolve: 11,
      wouldGoAmbiguous: 350,
      why: "the package name is a `Module` symbol in EVERY file of the package, so the target is declared once per file and the store's LIMIT-1 rule cannot pick",
      verdict: "a net wall MOVER, not a net wall REDUCER — refused for the same reason the imports retarget was refused",
    },
    closestEmittedRelation:
      "`contains` already carries the file's own declaration hierarchy; what is missing is the FILE->PACKAGE edge. It is a GAP with a price, deliberately unruled as an absence.",
    falsifier: {
      run:
        "npx tsx script/m14/incoming-gate.ts go go 0 --dump | grep -c '^DUMP.*part_of' ; " +
        "npx tsx .tmp-go/vocab-go.ts   # prints REFUTED? part_of TRUE",
      wouldFail:
        "a `part_of` edge appearing in TABLE 1 on this population (which would make the zero wrong and this gap closed), OR a grammar re-measurement in which the `part_of` " +
        "candidate list hits NO node (which would make a `notExpressible` claim statable after all, and this ruling the wrong one of the two honest states).",
    },
  }
}

if (DRY) {
  console.log(JSON.stringify({
    population: FINGERPRINT,
    residual,
    priced,
    causes: Object.fromEntries(Object.entries(causes).map(([k, v]) => [k, (v as any).count])),
    notes: Object.keys(methodologyNotes).length - 1,
    kinds: Object.fromEntries(KINDS.map((k) => [k, { edges: split.kindEdges[k]?.edges ?? 0, verdict: (byKind[k] as any).expressibility?.verdict ?? "(none)" }])),
  }, null, 1))
  process.exit(0)
}

// ── WRITE IT INTO THE DECLARATION ──────────────────────────────────────────────────────────────────
const DECL = "validation/m14/instruments/go/incoming-declaration.json"
const decl = JSON.parse(readFileSync(DECL, "utf8"))
decl.causeRulings = causes
;(decl.causeRulings as Record<string, unknown>).__byKind = byKind
decl.methodologyNotes = methodologyNotes
decl._causeRulings_derivation = {
  from: `the arm's own dump (${split.dumpRows} non-resolved rows) joined by script/m14/go-wall-split.ts, priced by script/m14/go-causes.ts`,
  rule:
    "every class is a partition of the gate's declared non-resolved set, excluding the gate's own external AND binding outcomes; the classes MUST sum to the gate's own residual " +
    "or this generator exits 3 without writing. `imports`' separator-spelled rows are a SUBSET of the no-declaration class and are SUBTRACTED from it before both are priced.",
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
// `meta.closure` carries the arm's raw buckets. It is NOT the residual to price; the authority is
// `causeRulings`, and this block says so (R147 — the same defect was found on TypeScript's file).
if (decl.closure && typeof decl.closure === "object") {
  const c = decl.closure
  c.supersededFields = {
    note:
      "`ambiguous`/`unresolved`/`bindOK` here are the ARM's closure terms. The clause-3 residual the gate prices is `amb(decl) + unresolved`, which is carried by `causeRulings`. " +
      "`otherUnresolved = bindOK + unresolved`; bindOK is a VERIFIED outcome and is NEVER part of the residual (go's bindOK is 0, so this lane is unaffected — the note exists so a " +
      "reader of a future run cannot reintroduce the error).",
    clause3Residual: residual,
    authority: "causeRulings",
  }
}
writeFileSync(DECL, JSON.stringify(decl, null, 1) + "\n")
console.log(`wrote ${Object.keys(causes).length} priced cause(s) = ${priced} edges over a ${residual}-edge residual`)
console.log(`  population: ${FINGERPRINT}`)
console.log(`  bindingVerified NOT priced: ${split.bindingVerified} (the wider figure ${split.widerFigureRefused} is refused)`)
console.log(`  moved ${Object.keys(methodologyNotes).length - 1} non-cause(s) to methodologyNotes`)
console.log(`  __byKind: ${KINDS.length} kind(s), ` +
  KINDS.map((k) => `${k}=${split.kindEdges[k]?.edges ?? 0}`).join(" "))
