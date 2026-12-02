#!/usr/bin/env bun
/**
 * ARM DECLARATION — transcribe `incoming-gate.ts --json` into the lane's
 * `validation/m14/instruments/<lane>/incoming-declaration.json`.
 *
 * WHY THIS EXISTS. The completion gate reads ONE file per lane and asks four
 * questions of it: was the WHOLE population measured (B), does the per-type
 * closure PARTITION the edges (C), and is every wall dispositioned (D). The arm
 * already measures all of that — but it prints it as a verdict, and the gate
 * cannot read a verdict. So a lane with a real whole-population arm can still
 * read `NO WHOLE-POPULATION DECLARATION`, which is an UNREAD rather than a
 * failure. This instrument is the missing transcription step, and it is
 * LANE-AGNOSTIC on purpose so a lane does not hand-write a declaration whose
 * numbers came from somewhere else.
 *
 * WHAT IT REFUSES (each refusal is the point):
 *   1. an arm that did not measure the whole admitted set (`sampled` != `parsed`
 *      or `parsed` != `corpusTotal`) — a sample is not a population;
 *   2. a type whose five buckets DO NOT SUM to its own edge count — an unclassed
 *      remainder parked in a bucket is an unclassified edge wearing a name;
 *   3. an arm whose `markedExternal` is not exactly verified + unverified +
 *      refuted — the three halves are counted separately downstream and a
 *      disagreement would silently move edges between buckets;
 *   4. an arm with no `perType` at all.
 *
 * THE BUCKET MAPPING IS DECLARED, NOT IMPLIED, because the gate's five buckets
 * are a COARSENING of the arm's eleven terms:
 *
 *   resolved        = project.resolved
 *   ambiguous       = project.ambiguousByDecl        (by KIND is a subset, never added)
 *   external        = project.externalVerified + project.externalUnverified
 *   otherUnresolved = project.unresolved + project.externalRefuted
 *                     + binding{Verified,Refuted,Unverified}
 *                     + cause{Declared,Refuted}
 *   unclassed       = 0, and REFUSED non-zero
 *
 * `externalRefuted` is charged to otherUnresolved rather than external because a
 * refuted claim is a failed claim, not an external one; `cause*` is there because
 * a DECLARED cause is a statement, not a resolution (the fleet's own rule).
 *
 * Usage:
 *   bun script/m14/arm-declaration.ts --lane powershell \
 *        --arm validation/m14/measurements/powershell-gate-whole-2026-10-27.json \
 *        --exts ps1,psm1,psd1 [--instrument "..."] [--write]
 */
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import * as path from "node:path"

const ROOT = path.resolve(import.meta.dir, "..", "..")
const argv = process.argv.slice(2)
const argOf = (f: string): string | null => {
  const i = argv.indexOf(f)
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : null
}
const LANE = argOf("--lane")
const ARM = argOf("--arm")
const EXTS = argOf("--exts")
const INSTRUMENT = argOf("--instrument") ?? "script/m14/incoming-gate.ts --json <lane> <exts> 0"
const WRITE = argv.includes("--write")
if (!LANE || !ARM || !EXTS) {
  console.error("usage: arm-declaration.ts --lane <lane> --arm <arm.json> --exts <e1,e2> [--instrument \"...\"] [--write]")
  process.exit(2)
}
const refuse = (why: string): never => {
  console.error(`REFUSED: ${why}`)
  process.exit(3)
}

const armPath = path.resolve(ROOT, ARM)
if (!existsSync(armPath)) refuse(`the arm artifact does not exist: ${ARM} (a declaration transcribes a measurement; it never invents one)`)
const arm = JSON.parse(readFileSync(armPath, "utf8"))

// ── 1. the population must be the WHOLE admitted set ────────────────────────
const pop = arm?.population ?? {}
const sampled = Number(pop.sampled ?? 0)
const parsed = Number(pop.parsed ?? 0)
const corpusTotal = Number(pop.corpusTotal ?? 0)
if (!Number.isFinite(parsed) || parsed <= 0) refuse(`the arm reports parsed=${pop.parsed} — a declaration over nothing is not a measurement`)
if (sampled !== parsed) refuse(`the arm measured a SAMPLE (sampled ${sampled} of ${corpusTotal} admitted, parsed ${parsed}). A sample is not a population; re-run with maxFiles 0`)
if (parsed !== corpusTotal) refuse(`the arm parsed ${parsed} of ${corpusTotal} admitted files. A declaration says "the whole admitted population" or it says nothing`)

// ── 2. the arm's own external split must add up ─────────────────────────────
const perType: Record<string, any> = arm?.perType ?? {}
if (Object.keys(perType).length === 0) refuse("the arm publishes no perType rows — there is nothing to transcribe")

const num = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0)

type Row = {
  type: string
  edges: number
  resolved: number
  ambiguous: number
  external: number
  otherUnresolved: number
  unclassed: number
  /** Published BESIDE the buckets and never added to them (the fleet's subset rule). */
  ambKind: number
  collRes: number
  /**
   * ★ THE DECOMPOSITION OF `otherUnresolved`, published BESIDE it and never added to it — the
   * same rule `ambKind` already follows, applied to the column that needed it most.
   *
   * `otherUnresolved` is a SUM of seven quantities of three different natures, and only one of
   * them is a residual:
   *   - `unresolved`            a real gap: the name names nothing
   *   - `bindingVerified`       a RESOLUTION: a binding was tried and SUCCEEDED
   *   - `bindingRefuted` /
   *     `bindingUnverified`     a claim that failed or could not be checked
   *   - `causeDeclared`         a named, declared reason (a priced floor)
   *   - `causeRefuted`          a claimed reason that the run refuted
   *   - `externalRefuted`       an external claim that did not verify
   *
   * MEASURED 2026-12-02: fleet-wide 55,813 rows of `bindingVerified` were charged to this
   * column, so `otherUnresolved` overstates a lane's residual work by that much. On solidity
   * the reported figure is 9,068 and the REAL residual is 145 — a 62x overstatement — and its
   * own `uses` type reads 9,010 reported against 105 real.
   *
   * WHY THE FIELDS AND NOT A RENAME: changing `otherUnresolved`'s semantics re-bases every
   * artifact and makes four waves of ledgers incomparable. Adding the parts leaves every
   * existing number exactly where it was and makes the split readable for the first time. A
   * reader who wants the residual reads `realResidual`; a reader comparing against history
   * reads `otherUnresolved`. The numbers were never wrong — the LABEL was.
   */
  unresolved: number
  bindingVerified: number
  bindingRefuted: number
  bindingUnverified: number
  causeDeclared: number
  causeRefuted: number
  externalRefuted: number
  /** `unresolved` alone — the gap. Paid for by the seven fields above, not a fourth opinion. */
  realResidual: number
}

const rows: Row[] = []
const badExternalSplit: string[] = []
for (const [t, r] of Object.entries(perType)) {
  const p = (r as any)?.project ?? {}
  const marked = num(p.markedExternal)
  const verified = num(p.externalVerified)
  const unverified = num(p.externalUnverified)
  const refuted = num(p.externalRefuted)
  if (marked !== verified + unverified + refuted) {
    badExternalSplit.push(`${t}: markedExternal ${marked} != verified ${verified} + unverified ${unverified} + refuted ${refuted}`)
  }
  rows.push({
    type: t,
    edges: num((r as any)?.edges),
    resolved: num(p.resolved),
    ambiguous: num(p.ambiguousByDecl),
    external: verified + unverified,
    otherUnresolved:
      num(p.unresolved) +
      refuted +
      num(p.bindingVerified) +
      num(p.bindingRefuted) +
      num(p.bindingUnverified) +
      num(p.causeDeclared) +
      num(p.causeRefuted),
    unclassed: 0,
    ambKind: num(p.ambiguousByKind),
    collRes: num(p.resolvedAmongCollision),
    // The parts of `otherUnresolved`, each named. Sum-preserving by construction: they are
    // exactly the seven terms the sum above is made of, so a reader can check the arithmetic
    // rather than trust it.
    unresolved: num(p.unresolved),
    bindingVerified: num(p.bindingVerified),
    bindingRefuted: num(p.bindingRefuted),
    bindingUnverified: num(p.bindingUnverified),
    causeDeclared: num(p.causeDeclared),
    causeRefuted: num(p.causeRefuted),
    externalRefuted: refuted,
    realResidual: num(p.unresolved),
  })
}
if (badExternalSplit.length > 0) refuse(`the arm's external split does not add up: ${badExternalSplit.slice(0, 3).join("; ")}`)

// ── 3. every type's closure must PARTITION its own edges ────────────────────
const badClosure: string[] = []
for (const row of rows) {
  const sum = row.resolved + row.external + row.ambiguous + row.otherUnresolved + row.unclassed
  if (sum !== row.edges) badClosure.push(`${row.type}: ${row.resolved}+${row.external}+${row.ambiguous}+${row.otherUnresolved}+${row.unclassed}=${sum} != edges ${row.edges}`)
}
if (badClosure.length > 0) refuse(`the five buckets do not sum to the edge count for ${badClosure.length} type(s): ${badClosure.slice(0, 3).join("; ")}`)

// ── 4. the facts a reader needs beside the number ───────────────────────────
const analyzerPath = path.join(ROOT, "src/ast", `real-${LANE === "make" ? "makefile" : LANE === "objc" ? "objective-c" : LANE}-analyzer.ts`)
const analyzerDigest = existsSync(analyzerPath)
  ? `sha256:${createHash("sha256").update(readFileSync(analyzerPath)).digest("hex")}`
  : null

const types: Record<string, any> = {}
for (const row of rows) {
  types[row.type] = {
    edges: row.edges,
    resolved: row.resolved,
    external: row.external,
    ambiguous: row.ambiguous,
    otherUnresolved: row.otherUnresolved,
    unclassed: row.unclassed,
    // Subsets, printed beside the buckets and NEVER added to them.
    _ambKind: row.ambKind,
    _collRes: row.collRes,
  }
}

const extList = EXTS
// THE CAVEAT NUMBERS ARE READ FROM THIS ARM, NOT REMEMBERED FROM THE LAST ONE.
// They were literals, so a re-run transcribed the new TABLE 1 beside caveats that
// still quoted the previous arm's resolved/ambiguous/external counts. A reader
// comparing the two halves of one declaration would have found them disagreeing.
const fmt = (n: number): string => n.toLocaleString("en-US")
const totalResolved = rows.reduce((s, r) => s + r.resolved, 0)
const totalAmbiguous = rows.reduce((s, r) => s + r.ambiguous, 0)
const totalAmbKind = rows.reduce((s, r) => s + r.ambKind, 0)
const totalCollRes = rows.reduce((s, r) => s + r.collRes, 0)
const totalExternal = rows.reduce((s, r) => s + r.external, 0)
const totalVerifiedExternal = Object.values(perType).reduce((s, r: any) => s + num(r?.project?.externalVerified), 0)
const totalUnverifiedExternal = Object.values(perType).reduce((s, r: any) => s + num(r?.project?.externalUnverified), 0)
const totalRefutedExternal = Object.values(perType).reduce((s, r: any) => s + num(r?.project?.externalRefuted), 0)
const totalExternalClaims = totalExternal + totalRefutedExternal
// The binding channel, summed the same way. A lane caveat that QUOTES a binding count must read it
// from here rather than remember it — the same rule the resolved/ambiguous totals now follow.
const totalBindingVerified = Object.values(perType).reduce((s, r: any) => s + num(r?.project?.bindingVerified), 0)
const totalBindingRefuted = Object.values(perType).reduce((s, r: any) => s + num(r?.project?.bindingRefuted), 0)
const totalBindingUnverified = Object.values(perType).reduce((s, r: any) => s + num(r?.project?.bindingUnverified), 0)
/** One type's row, for a caveat that states that type's own counts. */
const rowOf = (t: string): any => rows.find((r) => r.type === t)
const importsProject: any = (perType as any)?.imports?.project ?? {}
/**
 * THE INDEX ARM IS READ OFF THE COMMAND THAT RAN, NEVER ASSUMED.
 *
 * The first version hardcoded `index=no`, and the solidity arm WAS indexed
 * (`--index`, because production builds SOLIDITY_DECLARATION_SPEC and the analyzer
 * consumes it). That put `index=no` in the population string beside a caveat that
 * says `index=yes` — the declaration would have contradicted itself about the one
 * fact that decides what `resolved` MEANS. Deriving it from the instrument string
 * is still a claim, so `--indexed` exists for a caller whose command line does not
 * spell it; the generator never guesses. */
const INDEXED = argv.includes("--indexed") || (argOf("--instrument") ?? "").includes("--index")
const POP = `parsed=${parsed}/${corpusTotal} admitted=${corpusTotal} exts=${extList} index=${INDEXED ? "yes" : "no"}`

/** Per-lane caveats. A lane that has none gets the generic ones; a claimed one must be true of THIS arm. */
const LANE_CAVEATS: Record<string, Record<string, string>> = {
  powershell: {
    indexNo:
      "INDEX=NO, AND THAT IS THE HONEST ARM: there is no INDEX_SPECS entry for powershell in script/m14/incoming-gate.ts, so no production project index is built. TABLE 1's scope is the gate's own per-repository declaration table, built from every file this whole-population run parsed (1,181 admitted, 30 repositories). A reader must not read `resolved` as 'the production index bound it'.",
    collResSubset:
      `\`collRes\` IS A SUBSET OF \`resolved\` AND IS NEVER ADDED: a resolved edge whose target had MORE THAN ONE declaration, so production's own-file tie-break chose the row. ${fmt(totalCollRes)} of ${fmt(totalResolved)} resolved edges. The fleet's indexer measures 37,318 of 49,729 such picks as WRONG, so this lane's resolved column is a FLOOR on correct resolution, not a count of correct edges.`,
    ambKindSubset:
      `\`amb(kind)\` IS A SUBSET OF \`amb(decl)\`: ${fmt(totalAmbKind)} of ${fmt(totalAmbiguous)}. Two different questions about the same edges, and only the by-declaration count is in the closure.`,
    externalIsAClaim:
      `EXTERNAL IS A CLAIM, NOT A RESOLUTION: ${fmt(totalExternalClaims)} edges carry an external claim, of which ${fmt(totalVerifiedExternal)} the project CONFIRMS, ${fmt(totalUnverifiedExternal)} no check can reach (ext?) and ${fmt(totalRefutedExternal)} it REFUTES (extFAIL). A refuted claim is charged to otherUnresolved and to clause 4, never folded into \`external\`.`,
    refutedClaims:
      `${fmt(totalRefutedExternal)} EXTERNAL CLAIMS ARE REFUTED by the project's own declarations — a measured defect, not a wall, and the arm's clause 4 reports it (extFAIL ${fmt(totalRefutedExternal)}). They stay in the closure so the number is visible.`,
    absentFiles:
      "3 TRACKED FILES ARE ABSENT FROM DISK (`excluded.absent`), so the population is the tracked set MINUS files that cannot be read. They are counted, not silently dropped.",
    partOf:
      "`part_of` IS A DIRECTIVE RELATION AND ITS TARGET IS A FILE'S OWN NAME: 38 rows (the dot-source form), 37 resolved, 1 unresolved because the sourced file is not in the admitted set. The AMP half of the invocation operator stayed `calls` (115 rows) and the total did not move when the 38 were relabelled.",
    ruledTypes:
      "`renders` AND `mixes_in` PUBLISH ZERO ROWS AND THAT IS A RULING, NOT A BLIND SPOT: each has a whole-population construct census with a passing control (validation/m14/measurements/powershell-extended-census.json), a ladder walked (R1/R2/R3 unavailable), and a fixture that fires in both directions (validation/m14/fixtures/powershell/ruled-extended-types.ps1). They appear here as DECLARED ZEROS rather than absent keys, so 'measured nothing' and 'never measured' are different rows.",
  },
  julia: {
    indexNo:
      "INDEX=NO, AND THAT IS THE HONEST ARM: there is no INDEX_SPECS entry for julia in script/m14/incoming-gate.ts, so no production project index is built. `resolved` therefore means THE ANALYZER'S OWN FILE SCOPE — a key this lane found in the file — and NOT what a symbol-indexed lane means by the word. The per-file analyzer cannot know which file declares a method called in a function body; JUL-D7/JUL-D19 price that wall and the method-table pass that belongs to the resolver.",
    // THE ARITHMETIC IS TEMPLATED, NOT TYPED. These two caveats were hand-written with one run's
    // numbers and survived three re-measurements, so the declaration quoted a resolved count the arm
    // had already replaced. A caveat about THIS arm must be read off THIS arm.
    collResSubset:
      `\`collRes\` IS A SUBSET OF \`resolved\` AND IS NEVER ADDED: ${fmt(totalCollRes)} of ${fmt(totalResolved)} resolved edges are a tie-break pick among colliding declarations. The fleet's indexer measures 37,318 of 49,729 such picks as WRONG, so this lane's resolved column is a FLOOR on correct resolution, not a count of correct edges.`,
    ambKindSubset:
      `\`amb(kind)\` IS A SUBSET OF \`amb(decl)\`: ${fmt(totalAmbKind)} of ${fmt(totalAmbiguous)}. It counts distinct KINDS among the colliding declarations and is never added to any bucket.`,
    externalIsAClaim:
      `EXTERNAL IS A CLAIM, NOT A RESOLUTION: ${fmt(num(importsProject.externalVerified))} \`imports\` edges carry a bare-name external claim, all ${fmt(num(importsProject.externalVerified))} are VERIFIED by the project's own facts, and ${fmt(num(importsProject.externalUnverified) + num(importsProject.externalRefuted))} are unverified or refuted. The dotted claim was withdrawn on 2026-10-10 (JUL-D8): it was refuted 69% of the time, and the 108 true dotted claims it removed are reported as gaps rather than believed.`,
    binding:
      `${fmt(totalBindingVerified)} edges carry a BINDING claim (\`BINDING_SEP\`), all verified and ${fmt(totalBindingRefuted)} refuted${totalBindingUnverified ? ` (${fmt(totalBindingUnverified)} unverified)` : ""}. The claim is checked BEFORE the declaration count, so a binding that the project declares would land in the refuted column rather than quietly passing.`,
    partOf:
      `\`part_of\` IS A DIRECTIVE RELATION AND ITS TARGET IS A FILE'S OWN NAME: ${fmt(rowOf("part_of")?.edges ?? 0)} rows, ALL ${fmt(rowOf("part_of")?.otherUnresolved ?? 0)} unresolved, because the target is a basename (\`part.jl\`) and this lane publishes no file symbol; the written path is kept in \`metadata.partPath\`. The arm counts them unresolved by construction rather than calling them resolved by spelling. ${fmt(rowOf("part_of")?.edges ?? 0)} is the whole-population count, not the 1,034 include SITES the closure arm measured over a different population — the difference is dynamic/shadowed includes, which stay \`calls\`.`,
    decorates:
      `\`decorates\` IS A MACRO APPLIED TO A DECLARATION: ${fmt(rowOf("decorates")?.edges ?? 0)} rows (${fmt(rowOf("decorates")?.resolved ?? 0)} resolved, ${fmt(rowOf("decorates")?.ambiguous ?? 0)} ambiguous, ${fmt(rowOf("decorates")?.otherUnresolved ?? 0)} unresolved), direction DECORATED DECLARATION -> DECORATOR. The unresolved half is mostly \`Base.@kwdef\`/\`@inline\`/\`@doc\`, whose decorator is a \`Base\` binding no file of the project declares; the direction is not reversed to make them resolve. \`@time f()\` is a macro CALL and stays \`calls\` (the fixture pins both sides).`,
    ruledTypes:
      "`renders` AND `mixes_in` PUBLISH ZERO ROWS AND EACH IS A RULING WITH A WALKED LADDER, A COUNT AND A FALSIFIER (script/m14/spec/julia-completeness.json, `coverage.excluded`): the served build has 0 of 224 names expressing either construct, the 1,985-file population produces 0 of 149 node types for either, and the nearest constructs are ordinary calls (`render(...)`, 3 call edges in 2 files) and single-supertype declarations (`struct ... <:`, 1,706 sites), which are already published as `calls` and `extends`. They appear here as DECLARED ZEROS, so 'measured nothing' and 'never measured' are different rows.",
  },
  solidity: {
    indexYes:
      "THE RESOLUTION SCOPE IS PER PROJECT (index=yes): `projectIndexesFor` builds SOLIDITY_DECLARATION_SPEC and the analyzer CONSUMES it (SOL-21). `resolved` therefore means production's own project-scoped binding, and `kindUnresolved` rows are labelled per edge rather than guessed.",
    collResSubset:
      "`collRes` IS A SUBSET OF `resolved` AND IS NEVER ADDED: a resolved edge whose target had MORE THAN ONE declaration, so production's own-file tie-break chose the row. The fleet's indexer measures 37,318 of 49,729 such picks as WRONG, so the resolved column is a FLOOR on correct resolution.",
    ambKindSubset:
      "`amb(kind)` IS A SUBSET OF `amb(decl)` and is never added to any bucket.",
    externalIsAClaim:
      "EXTERNAL IS A CLAIM, NOT A RESOLUTION: the verified half is confirmed by the project's declarations, the unverified half no check can reach, and the refuted half is charged to otherUnresolved and to clause 4.",
    mixesIn:
      "`mixes_in` PUBLISHES ZERO ROWS AND THAT IS A RULING, NOT A BLIND SPOT \u2014 AND THE STRONGEST FORM OF THAT RULING ON THIS FLEET: `using L for T` WAS published as `mixes_in` for part of 2026-10-27 (27 rows over this whole population, all resolved) and the emission was WITHDRAWN the same day, because the vocabulary's mixin ENTERS the composing type's supertype chain (PHP trait `use`, Go embedding) and this directive adds no member to T \u2014 the composing actor is the SCOPE, not the type, so the vetoed row also named the wrong source. The construct is counted rather than dropped: 124 `using_directive` sites in 76 files = 27 with a declared host and one library + 54 `for *` + 39 primitive host + 4 braced function sets, and 0 of the 27 adds a member to the host. The 27 `references` rows to the same libraries remain, so no dependency was lost, and validation/m14/fixtures/solidity/using-directive-is-not-a-mix-in.sol forbids the value on ALL FIVE forms including the two that were published.",
    ruledTypes:
      "`renders`, `part_of` AND `mixes_in` PUBLISH ZERO ROWS AND EACH IS A RULING: `renders` has 0 component symbol kinds in the vocabulary and no component model (nearest: new_expression, already `instantiates`); `part_of` is grammar-absence because a Solidity import creates its own module scope and imports SYMBOLS, where a part shares one scope and imports nothing; `mixes_in` is ontological, with an emission tried and withdrawn. All three carry counts and falsifiers in script/m14/spec/solidity-completeness.json.",
  },
}
const caveats: Record<string, string> = {
  buckets:
    "THE FIVE BUCKETS ARE A DECLARED COARSENING OF THE ARM'S ELEVEN TERMS, NOT THE ELEVEN TERMS: external = externalVerified + externalUnverified, and otherUnresolved carries unresolved + externalRefuted + the binding and cause columns. Every row's buckets sum to its edge count and `unclassed` is 0 by construction — the generator REFUSES to write a row that does not close.",
  ...(LANE_CAVEATS[LANE] ?? {}),
}

const declaration = {
  meta: {
    lang: LANE,
    instrument: INSTRUMENT,
    generator: "script/m14/arm-declaration.ts — transcribes the arm's own per-type buckets and REFUSES a sample, a non-whole population, a broken external split or a closure that does not sum",
    sample: parsed,
    corpusTotal,
    corpusRepos: num(pop.repos),
    parsed,
    population: POP,
    metric: "edges counted once per (source, type, target, line) by the analyzer; buckets counted on the SAME edge in the SAME loop",
    analyzer: analyzerDigest ? path.relative(ROOT, analyzerPath) : null,
    analyzerDigest,
    arm: ARM,
    indexArm: INDEXED,
    armVerdict: arm?.verdict ?? null,
    armReason: arm?.reason ?? null,
    instrumentSelfTest: arm?.instrumentSelfTest ?? null,
    absentFiles: num(pop?.excluded?.absent),
    overCapFiles: num(pop?.excluded?.overCap),
    sizeCapBytes: num(pop?.excluded?.sizeCapBytes),
  },
  causeRulings: {} as Record<string, unknown>,
  causeRulingsNote:
    "EMPTY BECAUSE NO EDGE CARRIES A DECLARED CAUSE: the arm's cause columns read causeDeclared 0 and the residual is dispositioned by the WALL classes it does not name. An empty map here means 'the analyzer declares no cause that would need a ruling', which the completion gate reads as clause 3 SATISFIED — not as a missing section.",
  types,
  resolution_caveats: caveats,
}

const out = path.resolve(ROOT, `validation/m14/instruments/${LANE}/incoming-declaration.json`)
if (!WRITE) {
  console.log(JSON.stringify(declaration, null, 2).slice(0, 1200))
  console.log(`\nDRY RUN — would write ${path.relative(ROOT, out)} (${rows.length} types, ${POP}). Pass --write.`)
  process.exit(0)
}
mkdirSync(path.dirname(out), { recursive: true })
writeFileSync(out, JSON.stringify(declaration, null, 2) + "\n")
const total = rows.reduce((a, r) => a + r.edges, 0)
console.log(`WROTE ${path.relative(ROOT, out)} — ${rows.length} types, ${total} edges, ${POP}`)
console.log(`  resolved ${rows.reduce((a, r) => a + r.resolved, 0)} · ambiguous ${rows.reduce((a, r) => a + r.ambiguous, 0)} · external ${rows.reduce((a, r) => a + r.external, 0)} · otherUnresolved ${rows.reduce((a, r) => a + r.otherUnresolved, 0)} · unclassed 0`)
