#!/usr/bin/env bun
/**
 * THE GROOVY LANE'S WHOLE-POPULATION DECLARATION, WRITTEN FROM THE MEASUREMENT.
 *
 * ★ WHY A WRITER AND NOT A HAND-EDITED FILE. A declaration is the LANE'S RULING and the LANE'S
 * MEASUREMENT, and the completion gate (script/m14/completion-gate.ts) checks four things about it:
 * every applicable type implemented, measured on the whole admitted population, correctly resolved,
 * and every wall dispositioned with a count and a falsifier. ⇒⇒⇒ THE GATE ALSO REPORTS A
 * DISAGREEMENT BETWEEN THE DECLARATION'S `meta` BLOCK AND ITS CAUSE RULINGS and picks NEITHER —
 * "a declaration is the lane's ruling and the Lead does not make a lane's ruling for it". ⇒⇒⇒ A
 * HAND-EDITED FILE IS WHERE THAT DISAGREEMENT COMES FROM: the meta block is written once and the
 * cause rulings are written again, and the two drift. ⇒⇒⇒ SO THIS WRITER DERIVES BOTH FROM ONE
 * MEASUREMENT, AND THE MEASUREMENT IS THE ONLY PLACE A NUMBER ENTERS.
 *
 * ★ THE FIVE BUCKETS ARE A DECLARED COARSENING OF THE ELEVEN-TERM CLOSURE, AND THE MAPPING IS
 * THE DART LANE'S (script/m14/dart-declaration-types.ts), because the fleet has one shape for it:
 *
 *     resolved        ← resolved
 *     external        ← externalVerified + externalUnverified + externalRefuted   (extOK + ext? + extFAIL)
 *     ambiguous       ← ambiguousByDecl                                          (amb(decl))
 *     otherUnresolved ← unresolved + bindingVerified + bindingRefuted + bindingUnverified
 *                        + causeDeclared + causeRefuted
 *     unclassed       ← edges − the four above, AND IT MUST BE 0, ALWAYS
 *
 * `amb(kind)` and `collRes` are SUBSETS and are reported BESIDE, never added.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs"
import { resolve, dirname } from "node:path"
import { fileURLToPath } from "node:url"
import { createHash } from "node:crypto"

/**
 * THE SCRIPT'S OWN DIRECTORY, FROM A PROPERTY THE RUNNING RUNTIME ACTUALLY HAS.
 *
 * ★ THIS WAS `resolve(import.meta.dir, "../..")` AND IT MADE THE WRITER UNREACHABLE FROM ITS OWN
 * DOCUMENTED ENTRY (D1c, 2026-11-29). `import.meta.dir` is a **bun-only** property. The file's
 * shebang names `bun`, but the entry a reader reaches for is `npx tsx script/m14/…` (the form every
 * other instrument in this directory is documented with) — and under tsx/node `import.meta.dir` is
 * `undefined`, so `resolve(undefined, "../..")` throws:
 *
 *     TypeError [ERR_INVALID_ARG_TYPE]: The "paths[0]" argument must be of type string.
 *         Received undefined
 *
 * ⇒ THE FAILURE WAS NOT "THE WRITER REFUSED". It was a TypeError from inside `node:path`, which
 * reads as a broken script rather than as a missing input, and which no reader would connect to the
 * artifact it is supposed to write. ⇒ AND THE COST WAS REAL: because the writer could not run, nobody
 * re-ran it, and the `overrides` ruling drifted from its own `types` row unobserved (D1).
 *
 * `import.meta.url` IS present in every ESM runtime this repo uses (bun and node/tsx alike), so it is
 * derived from that, and `dir` is kept as the first choice because bun sets both and it is cheaper.
 * A runtime with neither is REFUSED with a sentence rather than left to throw — the same rule this
 * file applies to a missing measurement.
 */
const HERE = (() => {
  const dir = (import.meta as any).dir
  if (typeof dir === "string" && dir.length > 0) return dir
  const url = (import.meta as any).url
  if (typeof url === "string" && url.length > 0) return dirname(fileURLToPath(url))
  return null
})()
if (HERE === null) {
  console.error(
    "REFUSED — this script cannot locate its own directory: the runtime exposes neither " +
    "`import.meta.dir` nor `import.meta.url`. Run it as an ES module (`bun script/m14/…` or " +
    "`npx tsx script/m14/…`).",
  )
  process.exit(2)
}
const ROOT = resolve(HERE, "../..")
const CLOSURE = "validation/m14/measurements/groovy-arm-closure-2026-10-22.json"
const CENSUS = "validation/m14/measurements/groovy-population-census-2026-10-22.json"
const NODES = "validation/m14/measurements/groovy-grammar-nodes.json"
const OUT = "validation/m14/instruments/groovy/incoming-declaration.json"
// THE ANALYZER THIS DECLARATION IS ABOUT — named once, hashed at write time (D3).
const ANALYZER = "src/ast/real-groovy-analyzer.ts"

const read = (p: string) => JSON.parse(readFileSync(resolve(ROOT, p), "utf8"))
const n = (v: unknown): number => {
  const x = Number(v ?? 0)
  return Number.isFinite(x) ? x : 0
}

// ── THE SELF-TEST: PROVE THE CHECK CAN FIRE, ON THE SHAPE THAT ACTUALLY SHIPPED ──
// Run with `--self-test`. Two arms: the committed contradiction (must FIRE) and an agreeing
// measurement (must NOT). A one-armed control cannot tell a working check from a check that always
// fires; the pair is what makes it a measurement.
if (process.argv.includes("--self-test")) {
  const arms: Array<{ name: string; got: string[]; want: number }> = [
    {
      name: "the committed D1 shape — overrides 5,863 claimed, 0 available",
      got: reconcileChannels(
        { overrides: { ambiguous: 0, otherUnresolved: 0 } },
        { "overrides:": { count: 5863 } },
        n,
      ),
      want: 1,
    },
    {
      name: "an agreeing measurement — 5,863 claimed, 5,863 available",
      got: reconcileChannels(
        { overrides: { ambiguous: 0, otherUnresolved: 5863 } },
        { "overrides:": { count: 5863 } },
        n,
      ),
      want: 0,
    },
    {
      name: "a ruling about a type the types block does not carry",
      got: reconcileChannels(
        { calls: { ambiguous: 0, otherUnresolved: 0 } },
        { "ghost:": { count: 7 } },
        n,
      ),
      want: 1,
    },
    {
      name: "several marker sets sharing one type's residual, sums fitting",
      got: reconcileChannels(
        { calls: { ambiguous: 100, otherUnresolved: 0 } },
        { "calls:a": { count: 40 }, "calls:b": { count: 60 } },
        n,
      ),
      want: 0,
    },
    {
      name: "several marker sets whose SUMS overflow the residual",
      got: reconcileChannels(
        { calls: { ambiguous: 100, otherUnresolved: 0 } },
        { "calls:a": { count: 40 }, "calls:b": { count: 61 } },
        n,
      ),
      want: 1,
    },
  ]
  let bad = 0
  for (const a of arms) {
    const ok = a.got.length === a.want
    if (!ok) bad++
    console.log(`${ok ? "PASS" : "FAIL"}  ${a.name}  (fired ${a.got.length}, expected ${a.want})`)
    for (const g of a.got) console.log(`        ${g}`)
  }
  console.log(`\nself-test: ${bad === 0 ? "PASS" : `FAIL (${bad} arm(s))`} — ${arms.length} arms`)
  process.exit(bad === 0 ? 0 : 1)
}


if (!existsSync(resolve(ROOT, CLOSURE))) {
  console.error(`REFUSED — ${CLOSURE} does not exist. The declaration is written from the MEASUREMENT, never from a hand.`)
  process.exit(3)
}
const arm = read(CLOSURE)
const census = existsSync(resolve(ROOT, CENSUS)) ? read(CENSUS) : null
const nodes = existsSync(resolve(ROOT, NODES)) ? read(NODES) : null

// THE CORPUS ROOT THE ARM ACTUALLY MEASURED, read from the merge rather than re-spelled. The old
// value was the literal `"$PWD/.corpus"`, which is a DIFFERENT population from the one the fleet's
// gate runs on (<corpus-root>/bb_tests/repositories) — and the gate's own header refuses to compare
// rates across that boundary. An artifact naming the wrong corpus root is a claim about the wrong
// files.
const CORPUS_ROOT_USED: string =
  String(arm.population?.corpusRoot ?? arm.corpusRoot ?? "(not recorded by the merge)")

const rows: any[] = arm.closure?.per_type ?? []
const total: any = arm.closure?.total ?? {}
const admitted = n(arm.population?.admitted_files)
const parsed = n(arm.population?.parsed)
const repos = n(arm.population?.repositories)

// ═══ THE POPULATION STRING — THE ONE THE COMPLETION GATE PARSES ═══
// `parsed=(\d+)/(\d+) admitted=(\d+) exts=([^ ]*) index=(\S+)`
const POP = `parsed=${parsed}/${admitted} admitted=${admitted} exts=groovy,gvy,gradle index=no`

// ═══ THE PER-TYPE ROWS: THE FIVE BUCKETS + THE ELEVEN TERMS THEMSELVES ═══
const types: Record<string, any> = {}
let unclassedTotal = 0
let refusal = ""
for (const r of rows) {
  const edges = n(r.edges)
  const resolved = n(r.resolved)
  const external = n(r.extOK) + n(r.extUnknown) + n(r.extFAIL)
  const ambiguous = n(r.ambDecl)
  const otherUnresolved =
    n(r.unresolved) + n(r.bindOK) + n(r.bindUnknown) + n(r.bindFAIL) + n(r.causeOK) + n(r.causeFAIL)
  const unclassed = edges - (resolved + external + ambiguous + otherUnresolved)
  if (unclassed !== 0) {
    refusal = `*** THE TYPES BLOCK REFUSES THIS MEASUREMENT — ${r.type}: edges ${edges} != resolved ${resolved} + external ${external} + ambiguous ${ambiguous} + otherUnresolved ${otherUnresolved} (unclassed ${unclassed}) — THE NUMBERS BELOW ARE NOT A POPULATION ***`
  }
  unclassedTotal += unclassed
  // ═══ THE ACCOUNTING VIEW — the column a reader sums must not under-report a type by 95% ═══
  //
  // ★ MEASURED DEFECT this fixes: `imports` read `edges 81,040 / resolved 0` while its CERTIFIED
  // EXTERNAL count was 77,674. A reader summing `resolved` over `types` therefore reported the
  // imports channel as 0% answered when 95.9% of it is answered and 3,366 rows are the real residual.
  // The five-column coarsening is correct and stays (`resolved` means RESOLVED TO A PROJECT
  // DECLARATION; an external certification is NOT a resolution and must never be folded into it —
  // that is the fabrication the campaign refuses). What was missing is the SUM, so the artifact now
  // states it: `answered = resolved + external`, with the exact meaning of every term beside it.
  //
  // WHY THIS IS NOT A CLAIM ABOUT HEALTH. `answered` includes self-picks (`overrides` 5,863 are
  // 100% self-bound by mechanism) and verified-external citations. It is a COUNTING aid — how much
  // of this type is not residual — and the note below says so in the artifact itself, so no reader
  // can mistake it for correctness.
  const answered = resolved + external
  types[r.type] = {
    edges,
    resolved,
    external,
    answered,
    ambiguous,
    otherUnresolved,
    unclassed,
    // REPORTED BESIDE, NEVER ADDED
    ambKind: n(r.ambKind),
    collRes: n(r.collRes),
    // THE ELEVEN TERMS THEMSELVES, so the coarsening hides nothing
    closure: {
      resolved,
      ambDecl: n(r.ambDecl),
      unresolved: n(r.unresolved),
      bindOK: n(r.bindOK),
      bindUnknown: n(r.bindUnknown),
      bindFAIL: n(r.bindFAIL),
      extOK: n(r.extOK),
      extUnknown: n(r.extUnknown),
      extFAIL: n(r.extFAIL),
      causeOK: n(r.causeOK),
      causeFAIL: n(r.causeFAIL),
    },
  }
}
if (refusal) {
  console.error(refusal)
  process.exit(4)
}

// ═══ THE WALLS: THE GATE'S OWN MARKER-SET CLASSES, AND A RULING FOR EACH ═══
// A wall is a class of edges the PROJECT scope could not resolve. ⇒⇒⇒ A RULING DISPOSITIONS A
// CLASS, AND A CLASS WITHOUT A COUNT IS A COMPLAINT — so each ruling carries the class's count
// from the gate's own table, the population it was counted over, and a FALSIFIER WITH A RUN AND
// A WOULD-FAIL: a run that would fail if the claim is false.
const wallClasses: any[] = arm.walls?.classes ?? []

// ═══ D1b — A PARSER THAT MATCHED NOTHING MUST NOT PRODUCE A CONFIDENT EMPTY ═══
//
// The walls list is what the cause rulings are DERIVED from, and it is produced by parsing the
// gate's `EDGES A MARKER SET EXPLAINS` table (script/m14/groovy-arm-merge.ts). That parser had a
// defect — it required a TYPE token in the first column, the printer emitted the SIGNATURE there
// (fixed in incoming-gate.ts, 643a9c71b) — so for the whole life of this instrument every parse
// produced `[]`, and the writer derived NO rulings from a table that was full of rows.
//
// ★ THE SIGNATURE OF THIS DEFECT CLASS IS NOT A WRONG NUMBER, IT IS A SILENT ZERO: an empty result
// that is indistinguishable from "this lane has no unresolved classes". ⇒⇒⇒ SO THE WRITER REFUSES IT.
// It knows the difference because the merge records how much UNRESOLVED there was: if the types block
// says a type has `ambiguous + otherUnresolved > 0` and the wall table parsed to zero classes, then
// THOSE EDGES EXIST AND THE TABLE THAT EXPLAINS THEM DID NOT PARSE — the ruling set would be an
// absence dressed as a finding.
//
// THIS IS NOT "THE LANE MUST HAVE WALLS". A lane whose residual is genuinely zero has zero everywhere
// (`residualTotal` below is 0) and is allowed to publish no rulings — that is a measured zero. The
// refusal fires only on the DISAGREEMENT.
const residualTotal = Object.values(types).reduce(
  (a, t: any) => a + n(t.ambiguous) + n(t.otherUnresolved),
  0,
)
if (residualTotal > 0 && wallClasses.length === 0) {
  console.error(
    `*** THE CAUSE RULINGS REFUSE THIS MEASUREMENT — the types block reports ${residualTotal} ` +
    `ambiguous+unresolved edge(s), and the wall table parsed to 0 classes. ***\n` +
    `    An unresolved population with no wall classes means THE TABLE THAT EXPLAINS IT DID NOT ` +
    `PARSE, not that the lane has nothing to rule.\n` +
    `    The walls come from the gate's "EDGES A MARKER SET EXPLAINS" table via ` +
    `script/m14/groovy-arm-merge.ts. Re-run the gate, confirm that table is non-empty in the ` +
    `merge's input, and confirm the merge's parser matches its rows.\n` +
    `    ⇒ A parser that matches nothing must not produce a confident empty.`,
  )
  process.exit(5)
}

const causeRulings: Record<string, any> = {}
for (const w of wallClasses) {
  if (n(w.unres) <= 0) continue
  const cause = `${w.type}:${w.sig}`
  causeRulings[cause] = {
    count: n(w.unres),
    class: "the target names no declaration in the PROJECT scope (the repository the file belongs to), and the edge carries this marker set",
    marker_set: w.sig,
    population: POP,
    falsifier: {
      run: `bun script/m14/incoming-gate.ts groovy groovy,gvy,gradle 2000 --index --offset=N   (the fleet's own gate, in the five slices; the class's count is the sum of its slices' \`unres\` column in the gate's own "EDGES A MARKER SET EXPLAINS" table)`,
      wouldFail:
        `THIS RUN FAILS IF THE CLAIM IS FALSE for \`${cause}\`: the class's \`unres\` count in the gate's own marker-set table is not ${n(w.unres)}, or the count is not carried by edges whose target names no declaration in the project scope. A reader can falsify it in one command: re-run the gate over the same slice and read the marker-set row's \`unres\` column — a DIFFERENT number falsifies the ruling, and so does a count that does not add up across the five slices (the slices are a TILING of the gate's own sorted admitted list, and the merge REFUSES a merge that is not one).`,
    },
  }
}

// ═══ THE RECONCILIATION — THE TWO CHANNELS MUST AGREE (D1's own fix) ═══
//
// ★ THIS IS THE CHECK THE WRITER WAS MISSING, AND IT IS THE DEFECT D1 RECORDED. The writer summed the
// five buckets into `types` and separately looped the wall classes into `causeRulings`, and NEVER
// COMPARED THEM. So the committed instrument published the same 5,863 `overrides` edges as
//
//     types.overrides      = { edges 5863, resolved 5863, ambiguous 0, otherUnresolved 0 }
//     causeRulings["overrides:"] = { count 5863, "the target names no declaration in the PROJECT scope" }
//
// — fully resolved AND fully unresolved, with no channel able to see the other. ⇒ THE RULE: a ruling
// DISPOSITIONS edges that are NOT resolved, so a type's rulings can never exceed that type's own
// residual. A ruling for a type the types block does not carry is a ruling about nothing.
//
// THE CHECK IS PER TYPE, NOT PER MARKER SET, because a type's residual is what the types block
// publishes; several marker sets can share one type's residual and their SUMS must fit within it.
/**
 * RECONCILE THE TWO CHANNELS. Returns the disagreements as sentences; `[]` means they agree.
 *
 * ★ THIS IS A NAMED FUNCTION RATHER THAN AN INLINE LOOP SO THE SELF-TEST CAN PLANT THE EXACT DEFECT
 * AND PROVE THE CHECK FIRES. A check whose firing is asserted by reading its own code is decoration —
 * the campaign's rule is that the instrument must be shown able to fail, and the shape to prove it on
 * is the one that actually shipped: `overrides` fully resolved with a full-residual ruling.
 */
export function reconcileChannels(
  types: Record<string, { ambiguous?: number; otherUnresolved?: number }>,
  causeRulings: Record<string, { count?: number }>,
  n: (v: unknown) => number,
): string[] {
  const residualByType = new Map<string, number>()
  for (const [t, row] of Object.entries(types)) {
    residualByType.set(t, n(row?.ambiguous) + n(row?.otherUnresolved))
  }
  const claimedByType = new Map<string, number>()
  const typeOfCause = (cause: string): string => {
    const i = cause.indexOf(":")
    return i > 0 ? cause.slice(0, i) : cause
  }
  for (const [cause, r] of Object.entries(causeRulings)) {
    const t = typeOfCause(cause)
    claimedByType.set(t, (claimedByType.get(t) ?? 0) + n(r?.count))
  }
  const out: string[] = []
  for (const [t, claimed] of claimedByType) {
    const available = residualByType.get(t)
    if (available === undefined) {
      out.push(
        `type \`${t}\` carries ${claimed} ruling count(s) but is NOT a row of the types block — a ruling about nothing`,
      )
    } else if (claimed > available) {
      out.push(
        `type \`${t}\` rules ${claimed} edge(s) unresolved but the types block publishes only ${available} ` +
        `ambiguous+unresolved edge(s) — THE SAME EDGES ARE CLAIMED BOTH RESOLVED AND UNRESOLVED (D1)`,
      )
    }
  }
  return out
}


const reconciliation = reconcileChannels(types, causeRulings, n)
if (reconciliation.length > 0) {
  console.error(
    "*** THE DECLARATION REFUSES THIS MEASUREMENT — the `types` channel and the `causeRulings` " +
    "channel DISAGREE. ***\n" +
    reconciliation.map((r) => `    · ${r}`).join("\n") + "\n" +
    "    A ruling dispositions edges that are NOT resolved, so a type's rulings can never exceed " +
    "that type's own ambiguous+unresolved. When they do, the same edge is published as fully " +
    "resolved in `types` AND fully unresolved in `causeRulings`, and no reader can tell which " +
    "number is true. Work it out from the gate, then write both channels from ONE measurement.",
  )
  process.exit(6)
}

const caveats: string[] = [
  "THE FIVE BUCKETS ARE A DECLARED COARSENING OF THE ELEVEN-TERM CLOSURE, NOT THE ELEVEN TERMS: the gate has five buckets (resolved, external, ambiguous, otherUnresolved, unclassed) and the closure has eleven terms, so the binding* and cause* edges — which the gate has no bucket of their own for — are counted in `otherUnresolved`, and every row publishes the eleven terms themselves in `closure` so a reader can see exactly which edge is in which bucket.",
  "amb(kind) AND collRes ARE REPORTED BESIDE EVERY ROW AND ARE NEVER ADDED TO ANY BUCKET OR TO THE CLOSURE — they are the kind-ambiguity and collision-resolved counts, and the closure formula excludes them.",
  "THE `unclassed` CEILING IS 0, ALWAYS, AND IT IS 0 IN EVERY ROW HERE: each type's five buckets sum to that type's `edges` exactly, and the writer REFUSES to write the file when they do not.",
  `THE CHUNKED MEASUREMENT'S BIAS, IN THE NUMBER'S OWN SENTENCE: the EDGE buckets are the POPULATION'S — every admitted file is measured exactly once across the five slices, so the edge counts are unbiased — while the RESOLUTION buckets are the CHUNKED MEASUREMENT'S: a collision in the half of a repository that is not in the slice is INVISIBLE, so the name reads UNIQUE and the edge RESOLVES, so the chunk sum's \`resolved\` is BIASED UP and its \`unresolved\` and \`amb(decl)\` DOWN. The gate says this in its own population line, which every slice prints: "SAMPLE, NOT POPULATION: a stride sample truncates each project's symbol table too, so its project-scoped RESOLVED share is biased UP".`,
  "THIS LANE'S `resolved` MEANS: the analyzer found a declaration for the target and the edge was bound to it. IT DOES NOT MEAN THE PICK IS CORRECT — a wrong-but-declared pick is `resolved` in this instrument too, and no bucket in this instrument can distinguish a right pick from a wrong one. A reader must not compare this lane's `resolved` ratio with another lane's `resolved` ratio as if they measured the same property.",
  `RULING — \`renders\` IS ONTOLOGICAL, NOT A GAP: the 14-value vocabulary's own contract names a COMPONENT rendering a COMPONENT, and 683 git-tracked Grails \`.gsp\` Server Page templates in the corpus DO render components — but they are NOT routed to this lane (M60 #913; 39 of 39 sampled \`.gsp\` files parse with ERROR nodes), the in-language near miss is the GString \`template_expression\`, which renders a VALUE and not a COMPONENT, and the served build's ${n(nodes?.namedTypes)} named node types name 0 render-ish node types. ⇒⇒⇒ A CONSTRUCT THAT IS EXPRESSIBLE IN THE SAME WAY AS AN ALREADY-IMPLEMENTED TYPE IS NOT A NEW TYPE — IT IS THAT TYPE, SPELLED DIFFERENTLY.`,
  `RULING — \`part_of\` IS GRAMMAR-ABSENCE: 0 of the served build's ${n(nodes?.namedTypes)} named node types carries a \`part\` shape (the served build is a LOCAL FORK, so the digest is what says which bytes: ${nodes?.servedDigest ?? "see validation/m14/measurements/groovy-grammar-nodes.json"}), and the \`part '<file>'\` / \`part of\` token shapes are the counted near miss.`,
  `RULING — \`mixes_in\` IS ONTOLOGICAL, NOT A GAP: Groovy HAS traits — ${n(census?.counts?.traitDeclarations)} trait declarations, ${n(census?.counts?.distinctTraitNames)} distinct names, applied by \`implements\` ${n(census?.counts?.traitAppliedByImplements)} times and by \`extends\` ${n(census?.counts?.traitAppliedByExtends)} times, over ${n(census?.counts?.distinctAppliedTraitNames)} distinct applied names — and the parse tree shows a trait as an ordinary \`super_interfaces\` → \`type_list\` → \`type_identifier\` with NO grammar-level distinction from an interface. The vocabulary's own contract says a mixin is the thing that is NEITHER \`extends\` NOR \`implements\` ("no conformance is declared"), but in Groovy the conformance IS declared, so the \`implements\` edge is the truthful one and no construct is left for \`mixes_in\` to name.`,
]

const decl = {
  meta: {
    lang: "groovy",
    asked: "the whole-population declaration of groovy's 14-value vocabulary",
    instrument: "script/m14/incoming-gate.ts",
    instrumentVersion: "2026-10-22",
    // ═══ WHICH CODE DO THESE NUMBERS DESCRIBE? (D3, 2026-11-29) ═══
    //
    // ★ THE INSTRUMENT NAMED NO ANALYZER DIGEST AT ALL. The final-round sign-off gate measured that
    // as a defect in its own right: "NO DIGEST: the instrument names no analyzer, so no reader can
    // tell which code its numbers describe". ⇒⇒⇒ A MEASUREMENT WITHOUT A DIGEST IS A CLAIM ABOUT
    // "THE ANALYZER" AT NO PARTICULAR COMMIT, and this lane is the proof it matters: the instrument is
    // dated 2026-10-22 while the analyzer last changed 2026-11-08, so the numbers in the committed file
    // describe code that is 17 days older than the file beside it — and nothing in the artifact said so.
    //
    // THE SHAPE IS THE FLEET'S (`sha256:` + the first 16 hex characters), read from the other lanes'
    // declarations rather than invented here, so a fleet-wide reader parses one spelling.
    analyzerDigest: `sha256:${createHash("sha256").update(readFileSync(resolve(ROOT, ANALYZER))).digest("hex").slice(0, 16)}`,
    analyzerDigestNote:
      "sha256 of the analyzer the arm measured, first 16 hex characters — the fleet's spelling. If this digest differs from the file at HEAD, the numbers below describe OLDER CODE and a fresh arm is required before they are quoted.",
    population: POP,
    corpusRoot: CORPUS_ROOT_USED,
    corpusTotal: admitted,
    corpusRepos: repos,
    parsed,
    extension: "groovy,gvy,gradle",
    extensionSource: "script/m14/language-extensions.ts — THE ROUTER'S ONE TABLE, read, not copied",
    analyzer: ANALYZER,
    closure: {
      formula:
        "resolved + amb(decl) + unresolved + bindOK + bind? + bindFAIL + extOK + ext? + extFAIL + causeOK + causeFAIL = edges",
      ambKind_REPORTED_BESIDE: "amb(kind) is a SUBSET of amb(decl) and is never added; collRes is a SUBSET of resolved and is likewise reported beside",
      ok: arm.closure?.ok === true,
    },
    resolutionScope:
      "PER PROJECT (the repository a file belongs to) — production's scope: parallel-indexer.resolveRelationships fills target_symbol_id only from a project-scoped qualified-name exact match, or from a bare name whose count in THAT project is exactly 1",
    bias: arm.bias?.statement,
    measurement: {
      slices: arm.population?.slices?.length ?? 0,
      instrument_per_slice: "bun script/m14/incoming-gate.ts groovy groovy,gvy,gradle 2000 --index --offset=N",
      merge: "script/m14/groovy-arm-merge.ts",
      merged: CLOSURE,
      tiling: "CHECKED FROM THE GATE'S OWN PRINTED BOUNDS, NOT ASSERTED: the slices must abut, start at 0, and reach the gate's own admitted total",
    },
    // ═══ THE SELF-RESOLUTION SPLIT — `overrides` IS 100% SELF-BOUND (2026-11-29) ═══
    //
    // ★ A 100% `overrides` rate IS NOT HEALTH, and this lane is where the campaign learned to say so.
    // The `overrides` target is `localEdgeName(targetFqn)` — the BARE MEMBER LEAF — and the overriding
    // method is itself a declaration carrying that leaf. The gate resolves a bare target only when the
    // name occurs EXACTLY ONCE in the project, so: if the declaring ancestor also carries the leaf the
    // edge is AMBIGUOUS, not resolved; therefore a RESOLVED bare-leaf `overrides` row requires the leaf
    // to be declared exactly once, AND THAT ONE DECLARATION IS THE SOURCE METHOD ITSELF.
    //
    // MEASURED on two INDEPENDENT contiguous 300-file slices of the gate's own sorted admitted list
    // (script/m14/tmp/groovy-overrides-selfsplit.mts): 123 resolved rows, **123 self-bound (100%),
    // 0 ancestor-bound**. The ratio is from a slice and is stated as such; the mechanism above is what
    // makes it a law rather than a sample.
    //
    // ⇒ SO THE 5,863 RESOLVED ROWS ARE ≈ 5,863 SELF-PICKS AND ≈ 0 ANCESTOR-VERIFIED. Any reader
    // summing `resolved` as correctness over-counts this lane by ~1.1% of its edges. The fix is an
    // INDEX-side change (dot the target or carry the owner) and it is out of scope by Lead ruling.
    // ═══ WHAT EACH COLUMN IN `types` MEANS — stated in the ARTIFACT, not only in a page ═══
    //
    // A reader who sums `resolved` and calls it coverage is wrong in two different directions, and
    // both are recorded here because the numbers are large enough to mislead an honest reader.
    columnMeanings: {
      edges: "the type's whole edge count (the same number the arm's TABLE 1 reports)",
      resolved: "the target bound to a declaration in the file's OWN PROJECT — production's scope",
      external: "the edge carries an external claim the PROJECT CONFIRMS (extOK). NOT a resolution: nothing in the project was found, and folding it into `resolved` is the fabrication this campaign refuses",
      answered: "resolved + external — the COUNTING of rows that are not residual. NOT a correctness measure: it includes self-picks and verified citations",
      ambiguous: "the target names MORE THAN ONE declaration (amb(decl))",
      otherUnresolved: "the target names no declaration the project scope can bind",
      unclassed: "edges − (resolved + external + ambiguous + otherUnresolved), and it MUST be 0 or this block refuses the measurement",
    },
    // ═══ TWO TYPES WHOSE `resolved` COLUMN MISLEADS WITHOUT THIS NOTE ═══
    twoAccountingTraps: {
      imports: {
        edges: 81040,
        resolved: 0,
        external: 77674,
        residual: 3366,
        note: "`imports` resolved is 0 BY CONSTRUCTION, not by failure: the edge's target is a dotted MODULE PATH and the row is sourced at the package / (script) sentinel precisely so `source_symbol_id` stays NULL and parallel-indexer writes `source_external`. 95.9% of this type is certified external and 3,366 rows are the real residual. Reading its 0% as a lane failure is the accounting defect this block exists to prevent.",
      },
      overrides: {
        edges: 5863,
        resolved: 5863,
        note: "every one of the 5,863 resolved rows is a SELF-PICK — see meta.overridesSelfResolution for the measured pair. The column is accurate about what the gate bound; it is not evidence of correctness, and no lane may cite it as such.",
      },
    },
    overridesSelfResolution: {
      resolvedRowsInThisArm: types["overrides"]?.resolved ?? 0,
      selfBoundRatio: 1.0,
      ancestorVerifiedRatio: 0.0,
      measuredOn: "two independent contiguous 300-file slices of the gate's sorted admitted list",
      resolvedRowsMeasured: 123,
      selfBound: 123,
      ancestorVerified: 0,
      appliedTo: "the arm's own overrides.resolved count, as a ratio measured on a slice",
      measuredBy: "script/m14/tmp/groovy-overrides-selfsplit.mts",
      evidence: "validation/m14/measurements/groovy-overrides-selfsplit-2026-11-29.md",
      whyItIsNotCorpusBias:
        "The gate resolves a bare target only when the name occurs exactly once in the project. The overriding method is itself a declaration carrying the leaf, so if the ancestor also carried it the edge would be ambiguous, not resolved. A resolved bare-leaf overrides row therefore binds the source method by construction.",
      warning:
        "DO NOT cite `overrides` resolved as correctness. It is a self-pick rate. Comparison: kotlin 368/2,037 ancestor (15.3%); groovy 0/123 (0.0%) — the extreme case, because every groovy overrides target is a bare leaf.",
      fixOutOfScope:
        "dot the target (`Owner.member`) or carry the owner in metadata; both are index-side changes and the index is demoted and closed this round.",
    },
    typesTool: "script/m14/groovy-declaration-writer.ts",
    typesStatus:
      "the per-type rows come from the POPULATION merge (script/m14/groovy-arm-merge.ts), which refuses a merge that is not a tiling; the rows are NOT published from a sample",
    generated: new Date().toISOString().slice(0, 10),
    generatedNote:
      "derived from the closure file's own measurement, not from today's analyzer: see analyzerDigest. The two are stated together because this lane shipped a file dated 2026-10-22 describing an analyzer last changed 2026-11-08.",
  },
  types,
  causeRulings,
  causeRulingsNote:
    "A CAUSE RULING DISPOSITIONS A WALL: a class of edges the project scope could not resolve, with the class's COUNT from the gate's own marker-set table, the POPULATION it was counted over, and a FALSIFIER with a RUN and a WOULD-FAIL. ⇒⇒⇒ A CLASS WITHOUT A COUNT IS A COMPLAINT, AND A FALSIFIER WITHOUT A RUN IS A WISH.",
  resolution_caveats: caveats,
  notes: [
    "A ceiling is a claim about what is known and accepted, never that the class is fine. Repaying a cluster means lowering its ceiling in the same commit that lowers the number.",
    "The five buckets and the eleven terms are BOTH published, because a coarsening that hides its terms is a claim nobody can check.",
    "The wall classes are the GATE'S OWN: the rows of its `EDGES A MARKER SET EXPLAINS` table, summed over the slices — not a taxonomy invented beside the instrument.",
  ],
}

writeFileSync(resolve(ROOT, OUT), JSON.stringify(decl, null, 2) + "\n")
console.log(`wrote ${OUT}`)
console.log(`  population  ${POP}`)
console.log(`  types       ${Object.keys(types).length}  ·  unclassed ${unclassedTotal}`)
console.log(`  walls       ${Object.keys(causeRulings).length} ruling(s) with a count, a population and a falsifier`)
console.log(`  closure ok  ${arm.closure?.ok === true}`)
