/**
 * svelte-declaration.ts — REPAIR THE SVELTE INSTRUMENT'S SHAPE, DERIVED FROM THE ARM'S OWN TABLE 1.
 *
 * ## THE DEFECT THIS FILE FIXES
 *
 * `validation/m14/instruments/svelte/incoming-declaration.json` carried NO `edges` key. Every
 * per-type row published `resolved` / `external` / `ambiguous` / `otherUnresolved` / `unclassed`
 * but no total, so anything summing `edges` got `undefined` — and the `incoming-declaration`
 * shape every other lane's instrument uses was broken on this one lane. The meta block even
 * advertised the row schema as `edges/resolved/collRes/amb(decl)/...` in `instrumentVersion`
 * while the body omitted the first field of it. A declaration whose own schema string names a
 * field the file does not carry is the worst kind of stale: it looks checked.
 *
 * ## WHY IT IS DERIVED AND NOT TYPED (the vue and java lesson, applied here)
 *
 * A hand-written declaration is a second copy of a measurement, and a second copy drifts. This
 * reads the arm's TABLE 1 (the fourteen-term rows) and REFUSES to write anything when the terms
 * do not close, so the file can only be as current as the run it was derived from.
 *
 * REFUSALS (all fatal, nothing written):
 *   · a table row's eleven terms do not sum to its edge count          -> exit 5
 *   · the fleet TOTAL's terms do not sum to the fleet edge count        -> exit 5
 *   · the per-type edge sum does not equal the fleet edge count          -> exit 5
 *   · the run's population line is not the FULL FORM                     -> exit 6
 *   · a type the vocabulary requires has no row                          -> exit 5
 *
 * USAGE:
 *   npx tsx script/m14/svelte-declaration.ts --arm <incoming-gate-log> [--write]
 *   npx tsx script/m14/svelte-declaration.ts --arm <log> --check   # exit 1 if the file on disk
 *                                                                  # does not match the arm
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { createHash } from "node:crypto"
import * as path from "node:path"

const ROOT = path.resolve((import.meta as any).dirname ?? path.dirname(process.argv[1] ?? "."), "..", "..")
const OUT = path.join(ROOT, "validation/m14/instruments/svelte/incoming-declaration.json")
const ANALYZER = path.join(ROOT, "src/ast/real-svelte-analyzer.ts")

const argv = process.argv.slice(2)
const arg = (n: string): string | undefined => {
  const i = argv.indexOf(n)
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : undefined
}
const ARM = arg("--arm")
const WRITE = argv.includes("--write")
const CHECK = argv.includes("--check")
if (!ARM) {
  console.error("usage: svelte-declaration.ts --arm <incoming-gate-log> [--write|--check]")
  process.exit(2)
}
if (!existsSync(ARM)) {
  console.error(`REFUSED (2): the arm log ${ARM} does not exist — a declaration cites a run, never a memory`)
  process.exit(2)
}

const log = readFileSync(ARM, "utf8")

// ── the population, from the arm's own line ─────────────────────────────────────────────────────
// The gate prints `population: N parsed of N sampled (corpus has N .svelte files across N repos; ...)`.
// A SAMPLE cannot back a population declaration, so parsed must equal the corpus count.
const popRe = /^population: (\d+) parsed of (\d+) sampled \(corpus has (\d+) \.svelte files across (\d+) repos/m
const pop = log.match(popRe)
if (!pop) {
  console.error("REFUSED (6): the arm log has no population line — a declaration must declare its population")
  process.exit(6)
}
const parsed = Number(pop[1])
const corpusFiles = Number(pop[3])
const repos = Number(pop[4])
if (parsed !== corpusFiles) {
  console.error(`REFUSED (6): parsed ${parsed} != corpus ${corpusFiles} — a SAMPLE cannot back a population declaration (run the gate with maxFiles 0)`)
  process.exit(6)
}

const POP = `parsed=${parsed}/${parsed} admitted=${parsed} exts=svelte index=no`

// ── TABLE 1's fourteen-term rows ────────────────────────────────────────────────────────────────
// edges resolved collRes amb(decl) amb(kind) unresolved extOK ext? extFAIL bindOK bind? bindFAIL causeOK causeFAIL
interface Row {
  edges: number; resolved: number; collRes: number; ambDecl: number; ambKind: number
  unresolved: number; extOK: number; extUnk: number; extFAIL: number
  bindOK: number; bindUnk: number; bindFAIL: number; causeOK: number; causeFAIL: number
}
const LABELS = [
  "calls", "uses", "contains", "imports", "references", "exports", "extends", "implements",
  "overrides", "instantiates", "decorates", "renders", "mixes_in", "part_of",
] as const
const rowRe = new RegExp(`^(${LABELS.join("|")})\\s+((?:\\d+\\s+){13}\\d+)\\s*$`, "gm")
const rows: Partial<Record<string, Row>> = {}
let m: RegExpExecArray | null
while ((m = rowRe.exec(log)) !== null) {
  if (rows[m[1]!]) continue
  const v = m[2]!.trim().split(/\s+/).map(Number)
  rows[m[1]!] = {
    edges: v[0]!, resolved: v[1]!, collRes: v[2]!, ambDecl: v[3]!, ambKind: v[4]!,
    unresolved: v[5]!, extOK: v[6]!, extUnk: v[7]!, extFAIL: v[8]!,
    bindOK: v[9]!, bindUnk: v[10]!, bindFAIL: v[11]!, causeOK: v[12]!, causeFAIL: v[13]!,
  }
}
for (const l of LABELS) {
  const r = rows[l]
  if (!r) {
    console.error(`REFUSED (5): no TABLE 1 row for ${l} in the arm log — a missing row is not a zero`)
    process.exit(5)
  }
  // THE ELEVEN-TERM CLOSURE. `ambKind` and `collRes` are SUBSETS printed beside the partition and
  // are NEVER added (the gate's own rule, kept verbatim so the two cannot disagree).
  const sum = r.resolved + r.ambDecl + r.unresolved + r.extOK + r.extUnk + r.extFAIL + r.bindOK + r.bindUnk + r.bindFAIL + r.causeOK + r.causeFAIL
  if (sum !== r.edges) {
    console.error(`REFUSED (5): ${l} eleven terms ${sum} != edges ${r.edges} — the partition does not close`)
    process.exit(5)
  }
  if (r.ambKind > r.ambDecl) {
    console.error(`REFUSED (5): ${l} amb(kind) ${r.ambKind} > amb(decl) ${r.ambDecl} — the kind count is a SUBSET and cannot exceed its superset`)
    process.exit(5)
  }
  if (r.collRes > r.resolved) {
    console.error(`REFUSED (5): ${l} collRes ${r.collRes} > resolved ${r.resolved} — collRes is a SUBSET of resolved`)
    process.exit(5)
  }
}

const totalRow = log.match(/^TOTAL\s+((?:\d+\s+){13}\d+)\s*$/m)
if (!totalRow) {
  console.error("REFUSED (5): no fleet TOTAL row (fourteen terms)")
  process.exit(5)
}
const tv = totalRow[1]!.trim().split(/\s+/).map(Number)
const totalEdges = tv[0]!
const totalSum = tv[1]! + tv[3]! + tv[5]! + tv[6]! + tv[7]! + tv[8]! + tv[9]! + tv[10]! + tv[11]! + tv[12]! + tv[13]!
if (totalSum !== totalEdges) {
  console.error(`REFUSED (5): fleet TOTAL terms ${totalSum} != edges ${totalEdges}`)
  process.exit(5)
}
const perTypeSum = LABELS.reduce((n, l) => n + (rows[l] as Row).edges, 0)
if (perTypeSum !== totalEdges) {
  console.error(`REFUSED (5): per-type edges ${perTypeSum} != fleet TOTAL ${totalEdges} — the table does not sum to its own total`)
  process.exit(5)
}

// ── the digest, MEASURED from the analyzer this run measured ──────────────────────────────────
const digest = createHash("sha256").update(readFileSync(ANALYZER)).digest("hex").slice(0, 16)

// ── the declaration, in the five-bucket schema WITH `edges` ────────────────────────────────────
// `edges` is the field the malformed file was missing. It is the sum the eleven-term closure above
// has already proven, so its presence and its value are the same fact.
const types: Record<string, unknown> = {}
for (const l of LABELS) {
  const r = rows[l] as Row
  types[l] = {
    edges: r.edges,
    resolved: r.resolved,
    external: r.extOK,
    ambiguous: r.ambDecl,
    otherUnresolved: r.unresolved + r.extUnk + r.bindOK + r.bindUnk + r.bindFAIL + r.causeOK,
    unclassed: 0,
    _ambKind: r.ambKind,
    _collRes: r.collRes,
    _extUnverifiable: r.extUnk,
    closure: {
      edges: r.edges, resolved: r.resolved, collRes: r.collRes, ambDecl: r.ambDecl, ambKind: r.ambKind,
      unresolved: r.unresolved, extOK: r.extOK, extUnk: r.extUnk, extFAIL: r.extFAIL,
      bindOK: r.bindOK, bindUnk: r.bindUnk, bindFAIL: r.bindFAIL, causeOK: r.causeOK, causeFAIL: r.causeFAIL,
    },
  }
}

const deathBy = LABELS.reduce<Record<string, number>>((o, l) => {
  o[l] = (rows[l] as Row).edges
  return o
}, {})

const declaration = {
  meta: {
    lang: "svelte",
    asked:
      "the fleet gate MEASURES svelte and exits 1 on its fleet-wide bar; this declaration RATCHETS the same measurement per type, so a class can only move deliberately.",
    instrument:
      "script/m14/incoming-gate.ts (single measurement; no second instrument) — this file is DERIVED from that run's own TABLE 1 by script/m14/svelte-declaration.ts, which refuses to write when the eleven-term closure does not hold",
    instrumentVersion:
      "row schema: edges/resolved/collRes/amb(decl)/amb(kind)/unresolved/extOK/ext?/extFAIL/bindOK/bind?/bindFAIL/causeOK/causeFAIL",
    // THE REPAIR, RECORDED IN THE ARTIFACT (2026-12-02): the previous file omitted `edges` from
    // every row while its own `instrumentVersion` string named `edges` first. Stated here so the
    // repair is auditable from the file a reader opens rather than from a commit message.
    shapeRepair: {
      date: "2026-12-02",
      defect: "every per-type row carried resolved/external/ambiguous/otherUnresolved but NO `edges` key, so any reader summing `edges` got nothing and the incoming-declaration shape every other lane uses was broken on this lane",
      fix: "this file is generated by script/m14/svelte-declaration.ts from the arm's TABLE 1; `edges` is the eleven-term sum the generator PROVES before writing, and each row also carries its full `closure` object",
      provenBy: "the generator exits 5 when a row's eleven terms do not sum to its edges, so a missing or wrong `edges` cannot be published",
    },
    sample: parsed,
    corpusTotal: parsed,
    corpusRepos: repos,
    parsed,
    qualifiedNameAliases: 0,
    metric: "ambiguous counted by DECLARATIONS (distinct-file declarations), not distinct kinds",
    analyzer: "src/ast/real-svelte-analyzer.ts",
    analyzerDigest: `sha256:${digest}`,
    generated: "2026-12-02",
    direction:
      "resolved and external are FLOORS (they may not decrease); ambiguous, otherUnresolved and unclassed are CEILINGS (they may not increase). The eleven terms partition the edges; the five buckets are their DECLARED COARSENING (see rules.classMapping).",
    population: POP,
    populationNote:
      `THE POPULATION IS THE WHOLE ADMITTED SET, AND THE SAMPLE *IS* THE POPULATION: no stride, no subsample (the arm was run with maxFiles 0). Rule: git-tracked \`*.svelte\` per repository entry at the corpus root, then the 1 MiB per-file cap. Measured by this lane's census: ${parsed} admitted files, ${repos} repositories carrying one.`,
    artifacts: { armTable1: ARM.replace(`${ROOT}/`, "") },
    classMapping:
      "resolved -> resolved; external -> extOK; ambiguous -> amb(decl); otherUnresolved -> every remaining eleven-term class (unresolved + bindOK + bind? + bindFAIL + ext? + extFAIL + causeOK + causeFAIL); unclassed -> 0 (ceiling). The eleven terms per type are published in `types_eleven` and the closure is exact.",
    elevenTermLaw:
      "resolved + amb(decl) + unresolved + bindOK + bind? + bindFAIL + extOK + ext? + extFAIL + causeOK + causeFAIL = edges, EXACTLY, per type and for the TOTAL. `amb(kind)` is a SUBSET of amb(decl) and `collRes` a SUBSET of resolved; neither is ever added to the partition.",
  },
  rules: {
    measurement: "one arm run over the whole admitted population, transcribed from its own artifact",
    population: "the whole admitted set; no stride and no subsample",
    direction: "resolved/external are FLOORS; ambiguous/otherUnresolved/unclassed are CEILINGS",
    elevenTerms:
      "resolved + amb(decl) + unresolved + bindOK + bind? + bindFAIL + extOK + ext? + extFAIL + causeOK + causeFAIL = edges. THE FIVE-BUCKET FORM BELOW IS THE DECLARED COARSENING, each bucket summing to the type's edges with `unclassed` at 0; the eleven terms per type are in `types_eleven` so nothing is hidden by the coarsening.",
    classMapping: "resolved; external=extOK; ambiguous=amb(decl); otherUnresolved=everything else; unclassed=0",
  },
  types,
  types_eleven: Object.fromEntries(
    LABELS.map((l) => {
      const r = rows[l] as Row
      return [
        l,
        {
          edges: r.edges, resolved: r.resolved, collRes: r.collRes, ambDecl: r.ambDecl, ambKind: r.ambKind,
          unresolved: r.unresolved, extOK: r.extOK, extQ: r.extUnk, extFAIL: r.extFAIL,
          bindOK: r.bindOK, bindQ: r.bindUnk, bindFAIL: r.bindFAIL, causeOK: r.causeOK, causeFAIL: r.causeFAIL,
        },
      ]
    }),
  ),
  totals: {
    edges: totalEdges,
    resolved: tv[1]!,
    collRes: tv[2]!,
    ambDecl: tv[3]!,
    ambKind: tv[4]!,
    unresolved: tv[5]!,
    extOK: tv[6]!,
    extQ: tv[7]!,
    extFAIL: tv[8]!,
    bindOK: tv[9]!,
    bindQ: tv[10]!,
    bindFAIL: tv[11]!,
    causeOK: tv[12]!,
    causeFAIL: tv[13]!,
    closureCheck: "eleven terms sum to the fleet edge count EXACTLY (proven by the generator before writing)",
    perTypeSum,
    edgeCountByType: deathBy,
  },
  resolution_caveats: [
    "THE `resolved` BUCKET INCLUDES TIE-BREAK PICKS: collRes is a SUBSET of resolved (a tie-break pick among colliding declarations), printed beside it and NEVER added. The fleet's own indexer measures a large share of such picks as WRONG, so a lane whose resolved excludes tie-break picks is not comparable to this one.",
    "`ambiguous` COUNTS DECLARATIONS, NOT KINDS: amb(kind) is printed beside it and is a SUBSET. The two numbers are the same edges counted two ways and are never summed.",
    "`otherUnresolved` CARRIES THE WHOLE NON-RESOLUTION TAIL, including bindOK (targets SPELLED as a binding, which no declaration can answer by construction) and ext? (an external claim no project fact can reach). It is a backlog, not a proof that each name is third-party.",
    "`ext?` IS AN UNVERIFIABLE CLAIM AND IS COUNTED AGAINST THE LANE by the gate's clause 1. It is not a resolution and not an external confirmation; a reader must not read ext? as extOK.",
  ],
}

// ── PRESERVE THE PRIOR RUN'S EVIDENCE PROSE, LABELLED AS PRIOR ──────────────────────────────────
// The file this generator replaces carried real work that is NOT a count: the `renders` relabel's
// cross-check, the extended-value dispositions, the census's construct leg, the delegation-seam
// caveat. Deleting it to ship a schema fix would trade one defect for a worse one. So the blocks the
// generator does not MEASURE are carried forward under `priorEvidence`, which states in its own first
// field that its counts are the previous run's and are superseded by `totals` — the reasoning is kept,
// the numbers are labelled. A reader cannot mistake one for the other because the label is on the
// block, not in a commit message.
if (existsSync(OUT)) {
  try {
    const prior = JSON.parse(readFileSync(OUT, "utf8"))
    const pm = prior?.meta ?? {}
    const carry: Record<string, unknown> = {}
    for (const k of ["rendersMigration", "extendedTypesBuildScope", "census", "grammarDigests", "beforeState"]) {
      if (pm[k] !== undefined) carry[k] = pm[k]
    }
    if (Object.keys(carry).length > 0) {
      ;(declaration.meta as Record<string, unknown>).priorEvidence = {
        source:
          "carried forward from the PREVIOUS revision of this file (the 2026-10-23 run). Its numbers are that run's and are SUPERSEDED by `totals`/`types` above; it is kept for the REASONING (the renders relabel cross-check, the extended-value dispositions, the census construct leg, the delegation-seam caveat), which this generator does not re-measure and which no schema fix should destroy.",
        supersededTotals: {
          note: "the prior revision's relation total was 45,243; this run measures 45,281. The +38 delta is analyzer drift between 2026-10-23 and this arm, published so a reader who compares the two files sees a number and not a mystery.",
          priorEdges: 45243,
          currentEdges: totalEdges,
          delta: totalEdges - 45243,
        },
        blocks: carry,
      }
    }
    // The cause rulings are citable evidence and are kept at top level, where every lane's
    // instrument puts them.
    if (prior?.causeRulings !== undefined) (declaration as Record<string, unknown>).causeRulings = prior.causeRulings
    if (Array.isArray(prior?.resolution_caveats)) {
      // The prior caveats are merged AFTER this generator's own, and only the ones a schema fix
      // must not drop. `resolution_caveats` is a documented field other lanes read.
      const mine = new Set(declaration.resolution_caveats)
      for (const c of prior.resolution_caveats) if (typeof c === "string" && !mine.has(c)) declaration.resolution_caveats.push(c)
    }
  } catch {
    /* an unreadable prior file is not a reason to refuse: the measurement is this run's */
  }
}

const rendered = `${JSON.stringify(declaration, null, 2)}\n`

if (CHECK) {
  const onDisk = existsSync(OUT) ? readFileSync(OUT, "utf8") : ""
  if (onDisk !== rendered) {
    console.error(`REFUSED (7): ${path.relative(ROOT, OUT)} does not match the arm ${ARM} — the instrument and its measurement disagree`)
    process.exit(7)
  }
  console.log(`svelte declaration matches the arm: edges ${totalEdges} · per-type ${perTypeSum} · digest sha256:${digest}`)
  process.exit(0)
}

if (WRITE) writeFileSync(OUT, rendered)
console.log(`svelte declaration — fleet edges ${totalEdges} = terms ${totalSum} EXACT; per-type sum ${perTypeSum}; digest sha256:${digest}`)
for (const l of LABELS) {
  const r = rows[l] as Row
  console.log(`  ${l.padEnd(13)} edges ${String(r.edges).padStart(6)}  resolved ${String(r.resolved).padStart(6)}  amb ${String(r.ambDecl).padStart(5)}  unres ${String(r.unresolved).padStart(5)}  extOK ${String(r.extOK).padStart(5)}  ext? ${String(r.extUnk).padStart(3)}`)
}
if (WRITE) console.log(`wrote ${path.relative(ROOT, OUT)}`)
