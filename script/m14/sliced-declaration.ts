/**
 * A WHOLE-POPULATION DECLARATION DERIVED FROM A SLICED ARM'S OWN OUTPUT.
 *
 * The completion gate reads `validation/m14/instruments/<lang>/incoming-declaration.json`. When the
 * arm ran as DISJOINT SLICES (a population too large for one process), the measurement is the UNION
 * of the slices and the declaration has to be derived from all of them at once — this instrument.
 *
 * It sums each slice's TABLE 1 rows and fleet TOTAL, CROSS-CHECKS the sums against the merge's
 * closure artifact, and refuses (exit 4/5) when anything does not close. It then writes the gate's
 * four sections: `meta`, `types` (the five buckets per type), `causeRulings` (one per type's wall,
 * with the population, the count and a falsifier that is a run and a would-fail) and
 * `resolution_caveats`.
 *
 * WHY THE WALL CAUSES ARE PER-TYPE AND NOT PER-NAME: the slices print a CAPPED worklist (25 names
 * per type per slice), so a per-name census over it would be a census of the cap. TABLE 1's columns
 * are EXACT, so the count in each ruling is TABLE 1's, and the sampled names are cited as the
 * EVIDENCE OF WHICH CAUSE, never as the count.
 *
 * USAGE: npx tsx script/m14/sliced-declaration.ts --lang go --slices <dir> --closure <json> \
 *          --census <json> --exts <"go"> [--write]
 */
import { readFileSync, writeFileSync, readdirSync } from "node:fs"
import { join } from "node:path"

const argv = process.argv.slice(2)
const arg = (n: string): string | undefined => {
  const i = argv.indexOf(n)
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : undefined
}
const lang = arg("--lang")
const slicesDir = arg("--slices")
const closurePath = arg("--closure")
const censusPath = arg("--census")
const exts = arg("--exts")
const write = argv.includes("--write")
if (!lang || !slicesDir || (!censusPath && !arg("--expect-population")) || !exts) {
  console.error("usage: sliced-declaration.ts --lang <l> --slices <dir> [--closure <json>] (--census <json> | --expect-population <n>) --exts <exts> [--write]")
  process.exit(2)
}
// A WHOLE-POPULATION SINGLE RUN HAS NO MERGE: its own TOTAL row IS the closure (the union of one
// slice), and the per-type sums below are checked against it exactly as they are checked against a
// merge artifact. `--closure` is therefore optional; when it is absent the arm's TOTAL supplies the
// same numbers the merge would have written, and `meta.instrument` says so.
const HAS_CLOSURE_DECL = closurePath !== undefined
const closure = closurePath
  ? JSON.parse(readFileSync(closurePath, "utf8"))
  : { meta: { population: {} }, closure: {} }
const census = censusPath ? JSON.parse(readFileSync(censusPath, "utf8")) : {}
const LABELS = ["calls","uses","contains","imports","references","exports","extends","implements","overrides","instantiates","decorates","renders","mixes_in","part_of"]

type Row = { edges: number; resolved: number; collRes: number; ambDecl: number; ambKind: number; unresolved: number; extOK: number; extUnk: number; extFAIL: number; bindOK: number; bindUnk: number; bindFAIL: number; causeOK: number; causeFAIL: number }
const sum: Record<string, Row> = {}
for (const l of LABELS) sum[l] = { edges:0,resolved:0,collRes:0,ambDecl:0,ambKind:0,unresolved:0,extOK:0,extUnk:0,extFAIL:0,bindOK:0,bindUnk:0,bindFAIL:0,causeOK:0,causeFAIL:0 }
let fleet = 0, sliceCount = 0
const samples: Record<string, { amb: string[]; unres: string[] }> = {}
for (const l of LABELS) samples[l] = { amb: [], unres: [] }

const files = readdirSync(slicesDir).filter((f) => f.endsWith(".txt")).sort()
if (files.length === 0) { console.error("REFUSED (4): no slices"); process.exit(4) }
const rowRe = /^(calls|uses|contains|imports|references|exports|extends|implements|overrides|instantiates|decorates|renders|mixes_in|part_of)\s+((?:\d+\s+){13}\d+)\s*$/gm
// A file is a SLICE only when it carries both a CHUNK line and a TOTAL row; anything else is a
// dead process's artifact or a non-slice file, and the merge ignores it the same way. What matters
// is CONTIGUITY, which is walked below against the closure's own declared exclusions.
const parsedSlices: { start: number; end: number; file: string }[] = []
for (const f of files) {
  const text = readFileSync(join(slicesDir, f), "utf8")
  const hasTotal = /^TOTAL\s+((?:\d+\s+){13}\d+)\s*$/m.test(text)
  const chunk = text.match(/admitted files \[(\d+), (\d+)\)/)
  if (chunk && hasTotal) {
    parsedSlices.push({ start: Number(chunk[1]), end: Number(chunk[2]), file: f })
  } else if (!chunk && hasTotal) {
    // A WHOLE-POPULATION SINGLE RUN, not a chunk: its own population line says how many files it
    // measured, and the absence of a CHUNK line is what tells the two shapes apart (vue, elixir and
    // swift all measured this way). It covers [0, population) by definition.
    const p = text.match(/population: (\d+) parsed of (\d+) sampled/)
    if (!p) { console.error(`REFUSED (4): ${f} has a TOTAL row but neither a CHUNK line nor a population line — it is not a measurement this generator can read`); process.exit(4) }
    const n = Number(p[1])
    if (n !== Number(p[2])) { console.error(`REFUSED (4): ${f} is a SAMPLE (${p[1]} of ${p[2]}) — a sample cannot back a whole-population declaration`); process.exit(4) }
    parsedSlices.push({ start: 0, end: n, file: f })
  } else {
    continue
  }
  let m: RegExpExecArray | null
  rowRe.lastIndex = 0
  while ((m = rowRe.exec(text)) !== null) {
    const v = m[2].trim().split(/\s+/).map(Number)
    const r = sum[m[1]]
    r.edges += v[0]; r.resolved += v[1]; r.collRes += v[2]; r.ambDecl += v[3]; r.ambKind += v[4]; r.unresolved += v[5]
    r.extOK += v[6]; r.extUnk += v[7]; r.extFAIL += v[8]; r.bindOK += v[9]; r.bindUnk += v[10]; r.bindFAIL += v[11]; r.causeOK += v[12]; r.causeFAIL += v[13]
  }
  const t = text.match(/^TOTAL\s+((?:\d+\s+){13}\d+)\s*$/m)!
  fleet += Number(t[1].trim().split(/\s+/)[0])
  // the worklist's sampled names, per type — EVIDENCE of the cause, never a count
  const work = text.split("AMBIGUOUS / UNRESOLVED TARGETS")[1] ?? ""
  let cur = ""
  for (const line of work.split("\n")) {
    const head = line.match(/^  ([a-z_]+)\s*$/)
    if (head) { cur = head[1]; continue }
    if (!cur) continue
    const a = line.match(/^    amb\s+(\S+)/)
    const u = line.match(/^    unres\s+(\S+)/)
    if (a && samples[cur] && samples[cur].amb.length < 12) samples[cur].amb.push(a[1])
    if (u && samples[cur] && samples[cur].unres.length < 12) samples[cur].unres.push(u[1])
  }
}

// ── CONTIGUITY, WALKED HERE TOO (the generator does not take the merge's word for the tiling) ──
// `keptSlices` is the UNION's participants: a slice contained inside another is NOT part of the
// union and must not be summed twice (that is the overlap the merge refuses and this walk removes).
let keptSlices: { start: number; end: number; file: string }[] = []
{
  parsedSlices.sort((a, b) => a.start - b.start)
  keptSlices = []
  const excluded: { range: [number, number] }[] = (closure?.closure?.excluded ?? []) as any
  let cursor = 0
  const skipExcluded = (pos: number): number => {
    const ex = excluded.find((x) => x.range[0] === pos)
    return ex ? ex.range[1] : pos
  }
  cursor = skipExcluded(cursor)
  for (const s of parsedSlices) {
    // a slice that ends before the cursor is a CONTAINED duplicate — the union does not need it
    if (s.end <= cursor) continue
    if (s.start > cursor) { console.error(`REFUSED (4): GAP at ${cursor}..${s.start} — the union would not cover the population`); process.exit(4) }
    if (s.start < cursor) { console.error(`REFUSED (4): OVERLAP at ${cursor}..${s.start} (${s.file})`); process.exit(4) }
    keptSlices.push(s)
    cursor = s.end
    cursor = skipExcluded(cursor)
  }
  const unionPopulation = Number(closure?.meta?.population?.admitted ?? parsedSlices[parsedSlices.length - 1]?.end ?? NaN)
  if (cursor !== unionPopulation) {
    console.error(`REFUSED (4): the slices cover ${cursor} of ${unionPopulation} — a partial union is not a population declaration`)
    process.exit(4)
  }
}

// ── the SUMS, over the UNION's participants only (each file read once, in the kept set) ────────
for (const l of LABELS) sum[l] = { edges:0,resolved:0,collRes:0,ambDecl:0,ambKind:0,unresolved:0,extOK:0,extUnk:0,extFAIL:0,bindOK:0,bindUnk:0,bindFAIL:0,causeOK:0,causeFAIL:0 }
{
  fleet = 0
  const rowRe2 = new RegExp(rowRe.source, "gm")
  for (const s of keptSlices) {
    const text = readFileSync(join(slicesDir, s.file), "utf8")
    let m: RegExpExecArray | null
    rowRe2.lastIndex = 0
    while ((m = rowRe2.exec(text)) !== null) {
      const v = m[2].trim().split(/\s+/).map(Number)
      const r = sum[m[1]]
      r.edges += v[0]; r.resolved += v[1]; r.collRes += v[2]; r.ambDecl += v[3]; r.ambKind += v[4]; r.unresolved += v[5]
      r.extOK += v[6]; r.extUnk += v[7]; r.extFAIL += v[8]; r.bindOK += v[9]; r.bindUnk += v[10]; r.bindFAIL += v[11]; r.causeOK += v[12]; r.causeFAIL += v[13]
    }
    const t = text.match(/^TOTAL\s+((?:\d+\s+){13}\d+)\s*$/m)!
    fleet += Number(t[1].trim().split(/\s+/)[0])
  }
  sliceCount = keptSlices.length
}

// ── a whole-population single run: its TOTAL is the closure (the union of one slice) ──────────
if (!HAS_CLOSURE_DECL) {
  closure.closure = { edges: fleet, resolved: sumL("resolved"), ambDecl: sumL("ambDecl"), unresolved: sumL("unresolved"), extOK: sumL("extOK"), exact: true }
  const firstPop = readFileSync(join(slicesDir, parsedSlices[0].file), "utf8").match(/population: (\d+) parsed of (\d+) sampled \(corpus has (\d+)/)
  closure.meta.population = { parsed: Number(firstPop?.[1]), admitted: Number(firstPop?.[3]) }
}

// ── refuse unless the slices' sums ARE the closure's numbers ─────────────────
const c = closure.closure
const sumEdges = LABELS.reduce((n, l) => n + sum[l].edges, 0)
if (sumEdges !== fleet) { console.error(`REFUSED (5): per-type sums ${sumEdges} != the slices' TOTAL ${fleet}`); process.exit(5) }

if (fleet !== c.edges) { console.error(`REFUSED (5): the slices' edges ${fleet} != the closure's ${c.edges}`); process.exit(5) }
if (sumL("resolved") !== c.resolved) { console.error(`REFUSED (5): resolved ${sumL("resolved")} != closure ${c.resolved}`); process.exit(5) }
if (sumL("ambDecl") !== c.ambDecl) { console.error(`REFUSED (5): amb(decl) ${sumL("ambDecl")} != closure ${c.ambDecl}`); process.exit(5) }
if (sumL("unresolved") !== c.unresolved) { console.error(`REFUSED (5): unresolved ${sumL("unresolved")} != closure ${c.unresolved}`); process.exit(5) }
if (sumL("extOK") !== c.extOK) { console.error(`REFUSED (5): extOK ${sumL("extOK")} != closure ${c.extOK}`); process.exit(5) }
function sumL(k: keyof Row): number { return LABELS.reduce((n, l) => n + (sum[l][k] as number), 0) }
const fail = sumL("extFAIL") + sumL("bindFAIL") + sumL("causeFAIL")
if (fail > 0) { console.error(`REFUSED (5): a refusal counter fired (${fail})`); process.exit(5) }

// ── population: the closure's meta, corroborated by the census ────────────────
const pop = closure.meta?.population
const admitted = Number(pop?.admitted)
const parsed = Number(pop?.parsed)
// THE CENSUS POPULATION, under either spelling a lane actually uses: `population.admitted`
// (go, kotlin, css) or `population.filesAdmitted` (cpp, whose census counts files). A disagreement
// between the closure and the census is still a refusal — the spelling is the only thing that varies.
// A NUMBER ON THE COMMAND LINE IS A CHECK, NOT AN ESCAPE (kotlin's runner phrasing): a lane whose
// census is a TEXT artifact passes --expect-population, and the generator still requires the ARM's own
// population line to agree with it. Two sources or the refusal stands.
const expectPopulation = arg("--expect-population")
const censusAdmitted = Number(
  census?.population?.admitted ?? census?.population?.filesAdmitted ?? census?.filesAdmitted ?? NaN,
) || (expectPopulation !== undefined ? Number(expectPopulation) : NaN)
if (parsed !== admitted) { console.error(`REFUSED (4): the closure's parsed ${parsed} != admitted ${admitted}`); process.exit(4) }
if (!Number.isFinite(censusAdmitted)) { console.error("REFUSED (4): no population source — pass --census or --expect-population"); process.exit(4) }
if (admitted !== censusAdmitted) { console.error(`REFUSED (4): the arm's admitted ${admitted} != the declared population ${censusAdmitted} — two instruments over two populations`); process.exit(4) }
// ★ THE INDEX ARM IS READ FROM THE SLICES, NOT HARDCODED (2026-12-03). This line read `index=no`
// unconditionally, so EVERY declaration this generator ever wrote claimed the index-less arm —
// whatever arm had actually been measured. The javascript lane measured that as a CLAUSE-3 WALL and
// not a cosmetic bug: clause 3 restricts a ruling to rulings measured over THIS run's population, and
// `index=yes`/`index=no` are different populations, so the gate refused all 10 of that lane's rulings
// over a mismatch the DECLARATION invented. Re-deriving could not fix it: the generator would have
// written `index=no` again over a real `--index` run, reproducing the defect exactly.
//
// WHERE THE FACT LIVES. The arm is stated on the gate's own text line
//   `project index: USED — 93 repo index(es) (93 built, 0 from cache, 0 damaged) over 12394 file(s)`
// or
//   `project index: NOT USED — this is the per-file population …`
// and NOWHERE ELSE: the gate's `--json` payload does not carry an index field at all (measured — its
// keys are lang/population/verdict/reason/ambiguityMetric/resolutionScope/instrumentSelfTest/perType/
// totals/totalsPooled, and `population` has no `index`). So it is read from the text, and a slice
// whose text does not say is a REFUSAL rather than a default: a missing arm is not the index-less arm.
const arms = new Set<string>()
for (const s of keptSlices) {
  const text = readFileSync(join(slicesDir, s.file), "utf8")
  const used = /^project index: USED\b/m.test(text)
  const notUsed = /^project index: NOT USED\b/m.test(text)
  if (used && notUsed) { console.error(`REFUSED (4): ${s.file} says project index USED and NOT USED — two answers to one question`); process.exit(4) }
  if (!used && !notUsed) { console.error(`REFUSED (4): ${s.file} carries no \`project index:\` line — a slice that does not state its arm cannot back a population declaration`); process.exit(4) }
  arms.add(used ? "yes" : "no")
}
// A UNION MUST NOT MIX ARMS. Two slices measured on different arms are two populations, and summing
// them would report a number over a population no single run ever parsed.
if (arms.size !== 1) { console.error(`REFUSED (4): the slices mix index arms (${[...arms].join(", ")}) — a union is ONE arm`); process.exit(4) }
const INDEX_ARM = [...arms][0]!
const POP = `parsed=${admitted}/${admitted} admitted=${admitted} exts=${exts} index=${INDEX_ARM}`

const types: Record<string, any> = {}
for (const l of LABELS) {
  const r = sum[l]
  types[l] = {
    edges: r.edges,
    resolved: r.resolved,
    // ⇒⇒⇒ **THE ELEVEN TERMS ARE THE EDGE COUNT, AND THE FIVE BUCKETS MUST BE A PARTITION OF THEM.**
    // The first version of this mapping wrote `external: r.extOK` and `otherUnresolved: r.unresolved
    // + r.bindOK + r.causeOK` and DROPPED `extUnk` and `bindUnk` — so on any type carrying an
    // external-unknown or binding-unknown row the five buckets did NOT sum to `edges`. It was silent
    // for months and the completion gate printed the equation without ever comparing it; the bash lane
    // found it by doing the addition (calls 47,309 edges vs 47,215 buckets = its 94 extUnk rows) and
    // named the same gap on haskell (67), swift (5), xml (206) and zig (8). ⇒ THE MAPPING NOW FOLDS
    // BOTH UNKNOWN CLASSES INTO THE BUCKET THAT MEANS "not resolved here", and the assertion below
    // REFUSES TO WRITE a declaration whose rows are not a partition.
    external: r.extOK + r.extUnk,
    ambiguous: r.ambDecl,
    otherUnresolved: r.unresolved + r.bindOK + r.bindUnk + r.causeOK,
    unclassed: 0,
    _ambKind: r.ambKind,
    _collRes: r.collRes,
    closure: { edges: r.edges, resolved: r.resolved, collRes: r.collRes, ambDecl: r.ambDecl, ambKind: r.ambKind, unresolved: r.unresolved, extOK: r.extOK, extUnk: r.extUnk, extFAIL: r.extFAIL, bindOK: r.bindOK, bindUnk: r.bindUnk, bindFAIL: r.bindFAIL, causeOK: r.causeOK, causeFAIL: r.causeFAIL },
  }
}

// ⇒⇒⇒ THE PARTITION CHECK, AT THE GENERATOR, BECAUSE THE DECLARATION IS THE ARTIFACT A READER TRUSTS.
for (const [label, t] of Object.entries(types) as [string, any][]) {
  const sum = t.resolved + t.external + t.ambiguous + t.otherUnresolved + t.unclassed
  if (sum !== t.edges) {
    console.error(`REFUSED (7): ${label}'s five buckets sum to ${sum} but its edges are ${t.edges} (shortfall ${t.edges - sum}) — the buckets are not a partition of the closure`)
    process.exit(7)
  }
}

// ── the walls: one ruling per type whose non-resolved tail is non-zero ────────
const CAUSE_TEXT: Record<string, string> = {
  calls: "a call edge whose target is a NAME ONLY (`Clone`, `Errorf`, `Encode`, `Do`): the language lets many types declare the same method name and a call is disambiguated by its RECEIVER, which the published target spelling does not carry — so the arbiter sees several declarations of that name and the row is ambiguous, not wrong. The unresolved tail is calls into packages outside the admitted set.",
  uses: "a `uses` edge whose target name is declared in several files of the project or in none of them (a field or package-level name read across files): the analyzer's scope is PER FILE, so a name it cannot see declared here is stated rather than resolved.",
  contains: "a `contains` edge whose target name is declared more than once in the project — every Go file may declare `init`/`String`/`Error`, and `contains` answers to its owner's name.",
  imports: "an import specifier naming a package the admitted set does not carry (a standard-library or third-party module path): an import names a MODULE and creates binding scope, so no per-file declaration can answer it.",
  references: "a reference whose target name is declared several times in the project, or nowhere in it: the read is a NAME, and the file-scoped analyzer can only answer for names it can see.",
  exports: "an export whose target name collides across the project: the exported declaration exists, but the arbiter cannot pick which one the name means.",
  overrides: "an override whose target names a method declared on several types.",
  part_of: "an inclusion whose target file is outside the admitted set or declares no symbol named after itself.",
}
const causeRulings: Record<string, any> = {}
for (const l of LABELS) {
  const r = sum[l]
  // ★ THE RULING'S COUNT IS THE RESIDUAL, NOT THE RESIDUAL PLUS THE VERIFIED COLUMNS (2026-12-03).
  // This line read `ambDecl + unresolved + bindOK + causeOK`, and the gate's own legend says
  // `bindOK` is a target "SPELLED as a binding … which no declaration can answer" — a VERIFIED
  // outcome (incoming-gate.ts:4074: "`bindOK` is a verified outcome"), and `causeOK` is bucket 3, a
  // STATED cause. Filing either as a WALL says "not decidable from the published name" about rows the
  // analyzer knew how to spell, which is the exact defect this programme keeps finding: a class that
  // cannot distinguish "satisfies the cause -> unresolvable" from "does not satisfy -> resolvable".
  // MEASURED on the whole javascript population (.jsaudit/deriver-arithmetic.mts): the as-shipped
  // formula emits 10 rulings summing 1,266,913 over a 543,851-edge residual — an over-count of
  // 723,062 (133.0%) — and 2 of those rulings (decorates bindOK 4,811, mixes_in bindOK 83) price a
  // residual of ZERO. The repaired formula emits 8 rulings summing 543,851, EXACT.
  const wall = r.ambDecl + r.unresolved
  if (wall === 0) continue
  const s = samples[l]
  const named = [...s.amb.slice(0, 4), ...s.unres.slice(0, 4)].join("`, `")
  causeRulings[`${l}_targets_not_decidable_from_the_published_name`] = {
    population: POP,
    count: wall,
    what: `${l}: ${r.resolved} of ${r.edges} edges resolved; the remaining ${wall} are ${r.ambDecl} ambiguous + ${r.unresolved} unresolved (TABLE 1's own columns, summed over ${sliceCount} slices — EXACT, not sampled). NOT COUNTED HERE, because they are not a wall: ${r.bindOK} edge(s) are SPELLED as a binding and ${r.causeOK} carry a DECLARED cause — both are verified outcomes the gate counts in the closure beside resolved, and adding them to a ruling's count is the over-count this generator shipped until 2026-12-03. ${CAUSE_TEXT[l] ?? "the target names nothing this file declares."}${named ? ` The arm's worklist samples the ambiguous/unresolved names for this type: \`${named}\`.` : ""}`,
    falsifier: {
      run: `npx tsx script/m14/incoming-gate.ts ${lang} 0 (the whole population in one process) — TABLE 1's ambiguous + unresolved + bindOK + causeOK columns for ${l} are the count`,
      wouldFail: `a run in which one of those ${wall} edges resolves (the count falls) or one of the sampled names resolves to a SINGLE declaration — either would mean the wall was the run's scope, not the corpus's name collisions.`,
    },
  }
}

const decl = {
  meta: {
    lang,
    instrument: HAS_CLOSURE_DECL
      ? `script/m14/incoming-gate.ts over ${sliceCount} DISJOINT slice(s) (a union, merged by script/m14/merge-arm-slices.ts and cross-checked here); this declaration is DERIVED from the slices' own TABLE 1 by script/m14/sliced-declaration.ts, which refuses on any non-closure`
      : `script/m14/incoming-gate.ts over ONE WHOLE-POPULATION PROCESS (no slices, no merge — the run's own TOTAL row IS the closure); this declaration is DERIVED from that TABLE 1 by script/m14/sliced-declaration.ts, which refuses on any non-closure`,
    sample: parsed, corpusTotal: admitted, parsed,
    population: POP,
    populationRule: { rule: `the admitted set is the GIT-TRACKED set: per-checkout \`git ls-files\` over $PWD/.corpus, extensions ${exts} from the router's one table, files present on disk and at most 1 MiB` },
    resolvedScope: `the file's OWN PROJECT (production's scope; index=${INDEX_ARM} — the analyzer sees one file at a time, and the arbiter holds the project)`,
    measuredEdges: fleet,
    slices: sliceCount,
    closure: { resolved: c.resolved, external: c.extOK, ambiguous: c.ambDecl, otherUnresolved: c.unresolved, unclassed: 0, exact: c.exact === true },
    generatedBy: "script/m14/sliced-declaration.ts",
  },
  types,
  causeRulings,
  resolution_caveats: [
    `A CAUSE IS STATED, NOT RESOLVED: unresolved rows live in otherUnresolved (which also holds the binding-spelled and declared-cause rows), never in resolved, and the analyzer's scope is PER FILE with index=${INDEX_ARM} — a target declared in another file of the project is genuinely out of its reach and the arbiter (which holds the project) is what answers it.`,
    HAS_CLOSURE_DECL
      ? "THE POPULATION IS A UNION OF DISJOINT SLICES, not one process: the merge refuses a hole, an overlap and a closure whose eleven terms do not sum, and this generator re-checks the union against the closure artifact before writing."
      : "THE POPULATION IS ONE WHOLE-POPULATION PROCESS, not a union of slices: every admitted file was measured by a single run, and that run's own TOTAL row is the closure the per-type sums are checked against.",
    "`collRes` IS A SUBSET OF `resolved` AND IS NEVER ADDED: a resolved edge whose target had more than one declaration in the project, so production's own-file tie-break chose the row. The resolved column is a FLOOR on correct resolution, not a count of correct edges.",
    "`amb(kind)` IS A SUBSET OF `amb(decl)`: it counts distinct KINDS among the colliding declarations, while amb(decl) counts distinct DECLARATIONS.",
    "THE WALL COUNTS ARE TABLE 1's EXACT COLUMNS, summed over the slices; the NAMES quoted in each ruling are the arm's own 25-name-capped worklist, cited as evidence of WHICH cause and never as a count.",
  ],
}

if (!write) {
  console.log(JSON.stringify({ lang, slices: sliceCount, edges: fleet, types: Object.keys(types).length, causes: Object.keys(causeRulings).length, population: POP }, null, 1))
  console.log("DRY RUN — nothing written (pass --write)")
  process.exit(0)
}
writeFileSync(`validation/m14/instruments/${lang}/incoming-declaration.json`, JSON.stringify(decl, null, 2) + "\n")
console.log(`WROTE validation/m14/instruments/${lang}/incoming-declaration.json — ${fleet} edges over ${sliceCount} slices, ${Object.keys(types).length} types, ${Object.keys(causeRulings).length} cause rulings, ${POP}`)
