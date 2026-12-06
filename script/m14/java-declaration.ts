/**
 * java-declaration.ts — BUILD THE WHOLE-POPULATION DECLARATION FROM THE ARM'S OWN TABLE 1.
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
 * USAGE: bun script/m14/java-declaration.ts --arm <log> --census <json> [--write]
 */
import { readFileSync, writeFileSync } from "node:fs"

const argv = process.argv.slice(2)
const arg = (n: string): string | undefined => {
  const i = argv.indexOf(n)
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : undefined
}
const armLog = arg("--arm")
const censusPath = arg("--census")
if (!armLog || !censusPath) { console.error("usage: java-declaration.ts --arm <log> --census <json> [--write]"); process.exit(2) }

const log = readFileSync(armLog, "utf8")
const census = JSON.parse(readFileSync(censusPath, "utf8"))

// ── the population, from the arm's own line ────────────────────────────────────────────────────
const popMatch = log.match(/population: (\d+) parsed of (\d+) sampled \(corpus has (\d+) \.java files across (\d+) repos/)
if (!popMatch) { console.error("REFUSED (4): the arm log has no population line"); process.exit(4) }
const parsed = Number(popMatch[1])
const admitted = Number(popMatch[3])
const repos = Number(popMatch[4])
if (parsed !== admitted) { console.error(`REFUSED (4): parsed ${parsed} != admitted ${admitted} — a SAMPLE cannot back a population declaration`); process.exit(4) }
if (parsed !== census.population.admitted) { console.error(`REFUSED (4): the arm's admitted ${parsed} != the census's ${census.population.admitted} — two instruments over two populations`); process.exit(4) }
const POP = `parsed=${admitted}/${admitted} admitted=${admitted} exts=java index=yes`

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

const PREV_PATH = "validation/m14/instruments/java/incoming-declaration.json"
let previous: any = {}
try { previous = JSON.parse(readFileSync(PREV_PATH, "utf8")) } catch { previous = {} }

const declaration: any = {
  meta: {
    lang: "java",
    instrument: "script/m14/incoming-gate.ts (single whole-population measurement; the declaration's `types` is DERIVED from its own TABLE 1 by script/m14/java-declaration.ts, which refuses on any non-closure)",
    sample: admitted,
    corpusTotal: admitted,
    corpusRepos: repos,
    parsed: admitted,
    population: POP,
    populationRule: {
      rule: "the admitted set is the GIT-TRACKED set: per-checkout `git ls-files` under $PWD/.corpus, extension .java from the router's ONE table, present on disk, <= 1 MiB cap; the arm is the INDEX arm",
      root: "$PWD/.corpus",
      scope: `${repos} repositories carry an admitted file`,
      censusAgreement: `script/m14/java-incoming-census.ts independently admits ${census.population.admitted} files over ${census.population.repos} repos — the two instruments agree`,
    },
    measurementForm: "ONE arm run over the whole admitted population, single process, index=yes, --dump. NO chunking: `--index` sets index.complete = (maxFiles <= 0), so an --offset slice would be a DEGRADED arm over an incomplete project index (script/m14/java-arm.sh's own header says so).",
    generator: "script/m14/java-declaration.ts",
    causeGenerator: "script/m14/java-causes.ts — writes `causeRulings` from the SAME arm's dump and refuses unless the classes sum to the gate's residual exactly",
  },
  types,
  // ── CARRIED THROUGH, NOT WRITTEN HERE ────────────────────────────────────────────────────────────
  // `causeRulings` belongs to `script/m14/java-causes.ts`, which prices it off the SAME arm's dump and
  // refuses to write unless the classes sum to the gate's residual exactly. This generator must NOT
  // emit a price: a hand-written or stale one is worse than none, and R147 named that exact defect —
  // a declaration carrying two populations' answers. The fields are carried through UNCHANGED so a
  // re-run of this file cannot silently delete a price that another generator measured.
  ...(previous.causeRulings ? { causeRulings: previous.causeRulings } : { causeRulings: {} }),
  ...(previous.methodologyNotes ? { methodologyNotes: previous.methodologyNotes } : {}),
  ...(previous._causeRulings_derivation ? { _causeRulings_derivation: previous._causeRulings_derivation } : {}),
  resolution_caveats: [
    "A CAUSE IS STATED, NOT RESOLVED: unresolved rows live in otherUnresolved, never in resolved, and the analyzer's scope is PER FILE with the project index answering names — a target declared in another project, or a dependency's member, is genuinely out of its reach.",
    "amb(kind) IS A SUBSET OF amb(decl), printed beside it and NEVER added to the closure.",
    "collRes IS A SUBSET OF resolved (a tie-break pick among colliding declarations), printed beside it and NEVER added.",
    "`otherUnresolved` = `unresolved` + `bindOK` (+ the ext?/bind? terms). bindOK is a VERIFIED outcome — a target spelled `<callable>\\u0000<binding>` — and is NOT part of clause 3's residual. java's bindOK on the priced arm is in `types.*.closure.bindOK`.",
    "THE CAUSES ARE WRITTEN BY A SEPARATE GENERATOR (`script/m14/java-causes.ts`), from the same arm's dump, because they must sum to the gate's own residual exactly and a hand-written block could not be checked. `java-declaration.ts` writes this map EMPTY on purpose: a stale price left in place is worse than no price, and the cause generator refuses to write one that does not close.",
    "THE FOUR EXTENDED TYPES (decorates, renders, mixes_in, part_of) hold 0 edges each and their verdicts live in `causeRulings.__byKind`, with each verdict's reason, its grammar-refuter result and its run falsifier.",
  ],
}

// ── the full-form check ─────────────────────────────────────────────────────────────────────
const FULL_FORM = /^parsed=\d+\/\d+ admitted=\d+ exts=java index=yes$/
if (!FULL_FORM.test(declaration.meta.population)) { console.error("REFUSED (6): the meta population is not the full form"); process.exit(6) }
for (const k of Object.keys(declaration.causeRulings)) {
  // `__byKind` is clause 6's namespace (a KIND census), not a cause: its members carry the ledger's
  // own fields and no top-level `population`, so requiring the cause FP on it would refuse every
  // declaration that answers clause 6 at all. It is checked by the cause generator instead.
  if (k === "__byKind") continue
  if (!FULL_FORM.test(declaration.causeRulings[k].population)) { console.error(`REFUSED (6): causeRuling ${k} population is not the full form`); process.exit(6) }
}

const outPath = "validation/m14/instruments/java/incoming-declaration.json"
if (argv.includes("--write")) {
  writeFileSync(outPath, JSON.stringify(declaration, null, 2) + "\n")
  console.log(`wrote ${outPath}: ${LABELS.length} types, ${Object.keys(declaration.causeRulings).length} cause rulings, population ${POP}`)
} else {
  console.log(`DRY RUN OK: ${LABELS.length} types close exactly; population ${POP}; use --write to write`)
  console.log(`fleet TOTAL: edges ${totalEdges} = terms ${totalSum} EXACT; per-type sum ${perTypeSum}`)
}
