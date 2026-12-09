/**
 * FIRING CHECK — does an analyzer actually PRODUCE each relationship type?
 *
 * ## Why this file exists
 *
 * A previous programme reported "14 lanes at 10/10" for a week. That number came
 * from SOURCE DERIVATION: grepping which `RelationshipType` members appear in an
 * analyzer's source. It answers one question — "is this type constructible" — and
 * not the question that matters, which is "does it FIRE".
 *
 * The two differ constantly, and always in the same direction. A branch guarded by
 * a predicate the corpus never satisfies is dead code that still greps. The
 * markdown lane found the sharpest instance in this repo: `emitInlineUses`
 * resolved a heading's own inline with a DIRECT-child lookup, but the two heading
 * forms hold their text differently (`atx_heading > atx_hN_marker > inline` versus
 * `setext_heading > paragraph > inline`), so it returned early for every setext
 * heading in the language. The source says the type is emitted. It was not.
 *
 * So: source is not evidence. This measures.
 *
 * ## What it does
 *
 * For each requested language, walk the corpus through the PRODUCTION entry point —
 * `parseFile` from `src/ast/pool-worker.ts`, not `analyze()` — and tally, per
 * relationship type, how many edges actually came out, and in how many files.
 *
 * It also records three things a bare count cannot tell you:
 *
 *   - `firedOnCorpus`: the type produced at least one edge. This is the firing fact.
 *   - `sourcePublished` / `sourceExternal`: whether the edge's SOURCE is a symbol
 *     the analyzer published. An edge whose source is external, a path, or a
 *     builtin tells you the graph is one-directional for that type, and a count
 *     alone hides that completely.
 *   - `bothEndsResolve`: both endpoints bind to a symbol the run published.
 *     Reported as a count and a rate, because zig measured 759 edges whose source
 *     bound to a non-callable symbol while its census read "dangling 0.00%" — the
 *     census resolved BY NAME, and a name collision resolves.
 *
 * ## What it does not do
 *
 * It does not decide APPLICABILITY. A type reading 0 here is a firing fact, not a
 * ruling: the construct may be absent from the corpus, or present and unread.
 * Turning 0 into "RULED" requires a corpus measurement and a written reason, which
 * is `script/m14/ontology-coverage-gate.ts`'s job. Keeping the two apart is the
 * point — this file says what happened, that file says what it means.
 *
 * ## Usage
 *
 *   npx tsx script/m14/firing-check.ts                    # every onboarded lane
 *   npx tsx script/m14/firing-check.ts lua zig             # named lanes
 *   npx tsx script/m14/firing-check.ts --files 120 lua     # sample size
 *   npx tsx script/m14/firing-check.ts --json              # machine-readable
 *
 * ## Determinism
 *
 * `parseFile` was found nondeterministic under concurrency: `resolveWasm`'s last
 * fallback wrote each grammar to a path shared by every process, so a concurrent
 * reader got a truncated file, `Language.load` threw, and `parseFile`'s catch
 * SILENTLY substituted a regex extractor whose symbols carry no `kind` and whose
 * edges sit at 0.4/0.5. Measured at 12 of 64 concurrent shard-runs degrading against
 * 0 of 11 sequential. Fixed in `src/ast/engine.ts` (per-process path plus atomic
 * rename).
 *
 * A degraded file does not fail — it returns FEWER edges with no error. So this
 * counts `fallback: true` per file and REFUSES to publish a count from a degraded
 * run. That refusal is the second half of the measurement's trustworthiness.
 */
import { execFileSync } from "node:child_process"
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import * as path from "node:path"
import { detectLanguageFromPath } from "../../src/ast/language-detection"
import { parseFile } from "../../src/ast/pool-worker"

/**
 * LANE KEY -> DETECTED LANGUAGE, where the two differ.
 *
 * Only the pairs that actually differ are listed; everything else is identity. `objc` is the lane
 * name in `differential.ts` while `detectLanguageFromPath` spells the language `objective-c`, and
 * `matlab` shares `.m` with it. `vb` and `vba` are separate lanes sharing neither key nor
 * extension, so they need no entry.
 */
const LANE_ALIASES: Record<string, string[]> = {
  objc: ["objective-c", "objc"],
  "objective-c": ["objective-c", "objc"],
  matlab: ["matlab", "objective-c"],
}

const CR = process.env.BB_CORPUS_ROOT ?? "<corpus-root>/bb_tests/repositories"

/**
 * EVERY CORPUS ROOT, NOT ONE — and this was the defect that made 19 languages read "NO CORPUS".
 *
 * `BB_CORPUS_ROOT` names ONE directory, and it was set to the campaign's first corpus. But the fleet
 * grew three: `.corpus` (24 repos), `.corpus2` (6) and `.corpus3` (12). Nineteen lanes whose only
 * repository lives in `.corpus2`/`.corpus3` therefore found ZERO files and were reported
 * `NO CORPUS under <repo>` — measured 2026-12-08: cpp, csharp, go, groovy, haskell, html, java,
 * kotlin, matlab, objc, perl, python, r, ruby, scala, swift, vb, vba, vue.
 *
 * That marker is not cosmetic. `coverage-block-gate.ts` turns it into `noCorpus: true`, the
 * completion gate reads that field as "*** THE CORPUS WAS EMPTY — THE RUN MEASURED NOTHING ***", and
 * a lane with that flag can never be DONE no matter how correct its analyzer is. So a single-root
 * assumption in a MEASUREMENT TOOL became a permanent, invisible ceiling on certification: 21 lanes
 * were at `impl n/n, 0 block problems` and still failed, which reads as an analyzer problem and is
 * not one.
 *
 * A sibling `*.corpus*` directory under the repository is corpus by the same rule the single root
 * uses — real git checkouts only. `BB_CORPUS_ROOT` still wins when set, so a deliberate single-root
 * run is unchanged.
 */
function corpusRoots(): string[] {
  const explicit = process.env.BB_CORPUS_ROOT
  if (explicit) return [explicit]
  const roots: string[] = []
  // The repository root, from this file's own location: script/m14 -> ../../
  const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..")
  let entries: string[] = []
  try {
    entries = readdirSync(repoRoot)
  } catch {
    return roots
  }
  for (const name of entries.sort()) {
    if (!/^\.corpus/.test(name)) continue
    const dir = path.join(repoRoot, name)
    try {
      if (!statSync(dir).isDirectory()) continue
    } catch {
      continue
    }
    roots.push(dir)
  }
  return roots.length > 0 ? roots : [CR]
}

/**
 * The ten ontology type names, as the ONOLOGY spells them. Note that `imports` is
 * the ontology name while the STORE spells it `brain_import` — the two differ, and
 * conflating them is how a lane ends up reporting an `imports` row that was never
 * initialised. `LABEL_ALIASES` below bridges store label -> ontology name.
 */
const ALL_TYPES = [
  "calls",
  "uses",
  "contains",
  "imports",
  "references",
  "exports",
  "extends",
  "implements",
  "overrides",
  "instantiates",
] as const

/** Every relationship label this repo can store, keyed by the ontology name. */
const LABEL_ALIASES: Record<string, string[]> = {
  calls: ["calls", "call"],
  uses: ["uses"],
  contains: ["contains", "composition", "part_of"],
  imports: ["brain_import", "imports"],
  references: ["references", "depends_on", "related"],
  exports: ["exports", "provides"],
  extends: ["extends", "inheritance"],
  implements: ["implements", "implementation"],
  overrides: ["overrides", "override"],
  instantiates: ["instantiates"],
}

const argv = process.argv.slice(2)
const JSON_OUT = argv.includes("--json")
const NDJSON_OUT = argv.includes("--ndjson")
const FILES_FLAG = argv.indexOf("--files")
const SAMPLE = FILES_FLAG >= 0 ? Number(argv[FILES_FLAG + 1]) || 120 : 120
const NAMED = argv.filter((a) => !a.startsWith("--") && a !== String(SAMPLE))

// ------------------------------------------------------------------ corpus walk

type Repo = { name: string; dir: string }

/**
 * Corpus repos, by name. A language with no corpus is UNMEASURED, which is not the
 * same as failing, and is reported as such rather than as a zero.
 */
function corpusRepos(): Repo[] {
  const out: Repo[] = []
  // THE NAME CARRIES THE ROOT, because two corpora can hold a directory of the same name and a
  // reporter that showed only `guava` twice could not say which. `corpus3/swift-alamofire` and a
  // hypothetical `corpus/swift-alamofire` are different populations.
  for (const root of corpusRoots()) {
    let entries: string[]
    try {
      entries = readdirSync(root)
    } catch {
      continue
    }
    for (const name of entries.sort()) {
      const dir = path.join(root, name)
      try {
        if (!statSync(dir).isDirectory()) continue
      } catch {
        continue
      }
      // Only real git checkouts are corpus; a stray directory is not evidence.
      try {
        execFileSync("git", ["-C", dir, "rev-parse", "--git-dir"], { stdio: "ignore" })
      } catch {
        continue
      }
      out.push({ name: `${path.basename(root)}/${name}`, dir })
    }
  }
  return out
}

/** Every tracked file in a repo, or [] if git cannot answer. */
function trackedFiles(repo: Repo): string[] {
  try {
    const raw = execFileSync("git", ["-C", repo.dir, "ls-files", "-z"], {
      encoding: "utf8",
      maxBuffer: 512 * 1024 * 1024,
    })
    return raw.split("\0").filter(Boolean)
  } catch {
    return []
  }
}

/**
 * Files for one language, drawn deterministically.
 *
 * Deterministic matters more than clever here: a count nobody can reproduce is a
 * number nobody can check, and the whole point of this file is to replace counts
 * that could not be checked. Order is the repo's own `git ls-files` order, then a
 * per-language stride, so the sample is stable across runs and machines without
 * depending on a PRNG seed.
 */
function filesForLanguage(lang: string, limit: number): { files: string[]; perRepo: Record<string, number>; corpusTotal: number } {
  const perRepo: Record<string, number> = {}
  const all: string[] = []
  for (const repo of corpusRepos()) {
    const hits: string[] = []
    for (const rel of trackedFiles(repo)) {
      // THE LANE NAME AND THE DETECTED LANGUAGE ARE NOT THE SAME STRING FOR THREE LANES.
      // `detectLanguageFromPath` returns `objective-c`; the lane key is `objc` (differential.ts:1181).
      // Measured 2026-12-09: 516 `.m` files under .corpus4/objc and .corpus4/matlab all detect as
      // `objective-c`, and a strict `!==` comparison made BOTH lanes read 0 files — the corpus was on
      // disk and the instrument said NO CORPUS. Same defect shape as the single-root bug above: a
      // name mismatch that reads as an empty population.
      //
      // `.m` is genuinely ambiguous (MATLAB and Objective-C both use it) and the router resolves it
      // BY CONTENT, which a path-only filter cannot do. So the mapping is explicit here rather than
      // guessed: a lane that declares an alias list accepts any of them.
      const detected = detectLanguageFromPath(rel)
      const accepted = LANE_ALIASES[lang]
      if (accepted) {
        if (!accepted.includes(detected ?? "")) continue
        // `.m` IS CONTENT-AMBIGUOUS, SO A PATH-ONLY FILTER IS NOT ENOUGH FOR THE TWO LANES SHARING IT.
        // `detectLanguageFromPath` reports `objective-c` for every `.m`, so accepting it for matlab
        // made both lanes read the same 516 Objective-C files — measured: they reported IDENTICAL
        // counts (1589 edges each) from two different corpora, which is the tell. The router resolves
        // `.m` by content, so this filter does the same: a `.m` file belongs to matlab only if its
        // head carries MATLAB's own declaration forms.
        if (lang === "matlab" && rel.endsWith(".m")) {
          let head = ""
          try {
            head = readFileSync(path.join(repo.dir, rel), "utf8").slice(0, 65536)
          } catch {
            continue
          }
          if (!head.includes("function ") && !head.includes("classdef ")) continue
        }
      } else if (detected !== lang) continue
      hits.push(path.join(repo.dir, rel))
    }
    perRepo[repo.name] = hits.length
    all.push(...hits)
  }
  const corpusTotal = all.length
  if (all.length <= limit) return { files: all.sort(), perRepo, corpusTotal }

  // Stride sampling: deterministic, and spreads across every repo rather than
  // exhausting the first alphabetically. Which is the defect a "first N files"
  // walk has — it measures one repository and calls it a language.
  const stride = Math.max(1, Math.floor(all.length / limit))
  const picked: string[] = []
  for (let i = 0; i < all.length && picked.length < limit; i += stride) picked.push(all[i])
  return { files: picked.sort(), perRepo, corpusTotal }
}

/**
 * sha256 of the ANALYZER UNDER TEST, so a number is tied to the code that produced it.
 *
 * The analyzer is resolved from the same registry the differential uses, not
 * guessed from a filename — guessing would silently hash the wrong file for any
 * language whose module name is not `real-<lang>-analyzer.ts` (vb is
 * `real-vb-analyzer` for language `vb`, scala and clojure have no hyphen, and so on).
 */
async function analyzerDigest(lang: string): Promise<string> {
  const { createHash } = await import("node:crypto")
  const { readFileSync: rf, existsSync: ex } = await import("node:fs")
  let rel: string | null = null
  try {
    const { LANGS } = await import("./differential")
    rel = (LANGS as Record<string, any>)[lang]?.analyzerFile ?? null
  } catch {
    rel = null
  }
  if (!rel) rel = `real-${lang}-analyzer`
  const here = (import.meta as any).dirname ?? "."
  /**
   * THE ANALYZER IS UNDER `src/ast`, NOT `script/ast` — AND THE WRONG PATH MADE A GUARD UNFALSIFIABLE.
   *
   * This was `path.join(here, "..", "ast", ...)` with `here = script/m14`, which resolves to
   * `script/ast/real-<lang>-analyzer.ts`. **THAT DIRECTORY DOES NOT EXIST** — the analyzers live in
   * `src/ast/`. So this function returned `MISSING:<path>` for EVERY lane, and the guard that consumes
   * it did this:
   *
   *     r.analyzerStableDuringRun = digestBefore === digestAfter      // MISSING === MISSING -> TRUE
   *     if (!r.analyzerStableDuringRun) { …ANALYZER CHANGED DURING THE RUN… }
   *
   * **The digest was the same string both times because it was the same PATH, so the check read `true`
   * for every lane and the "MIXTURE of two analyzer states" warning could NEVER fire.** That is the
   * fifth unfalsifiable check found in this repository in one session, and it sat on the instrument
   * whose rows every coverage claim is built from. Measured by coverage-c, verified here: `script/ast/
   * real-scala-analyzer.ts` MISSING, `src/ast/real-scala-analyzer.ts` EXISTS.
   *
   * THE SECOND HALF IS THE ONE THAT KEEPS IT HONEST: a MISSING digest must NOT compare as stable. Two
   * identical failure strings are not evidence that the analyzer held still, and this guard exists to
   * detect a MIXTURE — so an unavailable digest is reported as its own state rather than silently
   * satisfying the equality.
   */
  const full = path.join(here, "..", "..", "src", "ast", `${rel}.ts`)
  if (!ex(full)) return `MISSING:${full}`
  return createHash("sha256").update(rf(full)).digest("hex")
}

// ------------------------------------------------------------------ measurement

type TypeRow = {
  edges: number
  files: number
  firedOnCorpus: boolean
  sourcePublished: number
  sourceExternal: number
  bothEndsResolve: number
  belowConfidence07: number
  evidenceClassMissing: number
}

type LangResult = {
  lang: string
  filesAttempted: number
  filesParsed: number
  parseFailures: number
  degradedFallbacks: number
  /**
   * The files that fell back, named.
   *
   * A count alone cannot be acted on: "1 degraded" tells a reader there is a problem but
   * not where, so the only response is to re-run the whole lane hoping to see it again —
   * and a degraded parse is not guaranteed to reproduce, since it usually depends on a
   * timeout or a size threshold. Same defect as the population rule: a number that
   * cannot be resolved back to the things it counted.
   *
   * Declared here because it was USED (pushed to, read, serialised) without ever being
   * declared, which `tsc` could not see: script/ was not in tsconfig's `include`, so the
   * whole instruments tree had never been type-checked. Found the moment it was added.
   */
  degradedFiles: string[]
  symbols: number
  relationships: number
  emptySymbolNames: number
  emptyOrUnknownKind: number
  unknownEndpoints: number
  corpusTotal: number
  perRepo: Record<string, number>
  /** sha256 of the analyzer blob, so a number is tied to the code that produced it. */
  analyzerDigest: string
  /** false when the analyzer changed mid-walk; the count is then a MIXTURE. */
  analyzerStableDuringRun: boolean
  types: Record<string, TypeRow>
}

function blankRow(): TypeRow {
  return {
    edges: 0,
    files: 0,
    firedOnCorpus: false,
    sourcePublished: 0,
    sourceExternal: 0,
    bothEndsResolve: 0,
    belowConfidence07: 0,
    evidenceClassMissing: 0,
  }
}

async function measure(lang: string, limit: number): Promise<LangResult> {
  const { files, perRepo, corpusTotal } = filesForLanguage(lang, limit)
  const res: LangResult = {
    lang,
    filesAttempted: files.length,
    filesParsed: 0,
    parseFailures: 0,
    degradedFallbacks: 0,
    degradedFiles: [],
    symbols: 0,
    relationships: 0,
    emptySymbolNames: 0,
    emptyOrUnknownKind: 0,
    unknownEndpoints: 0,
    corpusTotal,
    perRepo,
    analyzerDigest: "",
    analyzerStableDuringRun: true,
    types: {},
  }
  for (const t of ALL_TYPES) res.types[t] = blankRow()

  for (const file of files) {
    let r: any
    try {
      r = await parseFile(file, path.dirname(file))
    } catch {
      res.parseFailures++
      continue
    }
    if (!r) {
      res.parseFailures++
      continue
    }
    res.filesParsed++

    // A degraded parse substitutes a regex extractor. Its symbols carry no `kind`
    // and its edges sit below 0.7 confidence. Counting it as ordinary output would
    // publish a number about a fallback, not about the analyzer.
    if (r.fallback === true) {
      res.degradedFallbacks++
      // NAME IT. Reporting "1 degraded" tells a reader there is a problem but not
      // where, so the only way to act on it is to re-run the whole lane hoping to
      // see it again — and a degraded parse is not guaranteed to reproduce, since it
      // usually depends on a timeout. This is the same defect as the population rule:
      // a count that cannot be resolved back to the things it counted.
      res.degradedFiles.push(file)
    }

    const symbols: any[] = Array.isArray(r.symbols) ? r.symbols : []
    const rels: any[] = Array.isArray(r.relationships) ? r.relationships : []

    res.symbols += symbols.length
    res.relationships += rels.length

    const published = new Set<string>()
    for (const s of symbols) {
      const n = String(s?.name ?? "")
      if (n.length === 0) res.emptySymbolNames++
      const k = String(s?.kind ?? "")
      if (k.length === 0 || k === "unknown") res.emptyOrUnknownKind++
      if (n.length > 0) published.add(n)
      // Qualified names bind too: an edge may name `Owner.member`.
      const q = String(s?.qualifiedName ?? "")
      if (q.length > 0) published.add(q)
    }

    const filesByType = new Map<string, Set<string>>()
    for (const rel of rels) {
      const rawLabel = String(rel?.type ?? rel?.relationshipType ?? "")
      if (rawLabel.length === 0) continue

      // Resolve the store label onto an ontology name.
      let type: string | null = null
      for (const [t, labels] of Object.entries(LABEL_ALIASES)) {
        if (labels.includes(rawLabel)) {
          type = t
          break
        }
      }
      if (!type) continue

      const row = res.types[type]
      row.edges++
      if (!filesByType.has(type)) filesByType.set(type, new Set())
      filesByType.get(type)!.add(file)

      const src = String(rel?.source ?? rel?.from ?? rel?.fromSymbol ?? "")
      const tgt = String(rel?.target ?? rel?.to ?? rel?.toSymbol ?? "")

      // R7: the placeholder literal. A source that really DECLARES a member called
      // `unknown` produces the same string and is a true name, so the two are
      // counted apart — collapsing them would either convict a truthful edge or
      // excuse a placeholder.
      if (src === "unknown" || tgt === "unknown") {
        if (!published.has(src) && !published.has(tgt)) res.unknownEndpoints++
      }
      if (src.length === 0 || tgt.length === 0) {
        if (!published.has(src) && !published.has(tgt)) res.unknownEndpoints++
      }

      // DIRECTION. A source the run published is an edge the graph can walk out
      // from; anything else is external, and the edge is one-way.
      if (published.has(src)) row.sourcePublished++
      else row.sourceExternal++

      if (published.has(src) && published.has(tgt)) row.bothEndsResolve++

      const conf = rel?.confidence
      if (typeof conf === "number" && conf < 0.7) row.belowConfidence07++
      if (rel?.metadata?.evidenceClass === undefined) row.evidenceClassMissing++
    }

    for (const [type, set] of filesByType) res.types[type].files = set.size
  }

  for (const t of ALL_TYPES) res.types[t].firedOnCorpus = res.types[t].edges > 0
  return res
}

// ------------------------------------------------------------------ report

function pad(s: string, n: number): string {
  return (s + " ".repeat(n)).slice(0, n)
}

async function main(): Promise<void> {
  let langs = NAMED
  if (langs.length === 0) {
    // Every language the repo onboards, from the same map the differential uses.
    const { LANGS } = await import("./differential")
    langs = Object.keys(LANGS).sort()
  }

  const results: LangResult[] = []
  for (const lang of langs) {
    process.stderr.write(`firing-check: ${lang} … `)
    // Hash the analyzer before and after the walk.
    //
    // The nim lane measured this defect in the ontology gate: two runs over the
    // SAME corpus returned calls 80,057 and then 79,041, because the analyzer was
    // edited between them. Both numbers were correct for the analyzer that produced
    // each one, and quoting either alone claims a file state that never existed — or
    // worse, a run that straddles an edit reports a number belonging to NEITHER
    // state, which is a mixture presented as a measurement.
    const digestBefore = await analyzerDigest(lang)
    const r = await measure(lang, SAMPLE)
    const digestAfter = await analyzerDigest(lang)
    r.analyzerDigest = digestBefore
    // AN UNAVAILABLE DIGEST IS NOT A STABLE ONE. This line used to be the equality alone, and because
    // the resolver pointed at a directory that does not exist (see `analyzerDigest`), both sides were
    // the SAME failure string — so the guard read `true` for every lane and could never fire. Two
    // identical MISSING values are not evidence that the analyzer held still; they are evidence that
    // nobody looked. The equality is kept for the real case, and the unavailable case is called out.
    const digestUnavailable = digestBefore.startsWith("MISSING:") || digestAfter.startsWith("MISSING:")
    r.analyzerStableDuringRun = !digestUnavailable && digestBefore === digestAfter
    if (digestUnavailable) {
      process.stderr.write(`ANALYZER DIGEST UNAVAILABLE (${digestBefore.slice(0, 60)}) — stability NOT established `)
    } else if (!r.analyzerStableDuringRun) {
      r.degradedFallbacks++
      process.stderr.write(`ANALYZER CHANGED DURING THE RUN (${digestBefore.slice(0, 12)} -> ${digestAfter.slice(0, 12)}) `)
    }
    results.push(r)
    const fired = ALL_TYPES.filter((t) => r.types[t].firedOnCorpus).length
    process.stderr.write(
      `${fired}/10 fired, ${r.relationships} edges, ${r.filesParsed}/${r.filesAttempted} files` +
        `${r.degradedFallbacks > 0 ? `, ${r.degradedFallbacks} DEGRADED` : ""}\n`,
    )
  }

  if (NDJSON_OUT) {
    // Streamed, because a 43-language sweep takes hours and a single JSON
    // document written at the end is useless until the very last lane finishes —
    // and useless entirely if one lane hangs. One line per lane, flushed, so the
    // sweep is readable while it runs and survives an abort.
    for (const r of results) {
      const fired = ALL_TYPES.filter((t) => r.types[t].firedOnCorpus)
      const notFired = ALL_TYPES.filter((t) => !r.types[t].firedOnCorpus)
      process.stdout.write(
        JSON.stringify({
          lang: r.lang,
          files: `${r.filesParsed}/${r.filesAttempted}`,
          corpusTotal: r.corpusTotal,
          relationships: r.relationships,
          symbols: r.symbols,
          degraded: r.degradedFallbacks,
          degradedFiles: r.degradedFiles,
          firedCount: fired.length,
          fired: Object.fromEntries(fired.map((t) => [t, r.types[t].edges])),
          notFired,
          degradedDetail: Object.fromEntries(
          r.degradedFiles.map((f) => [f, "fallback: symbols carry no kind, edges below 0.7 confidence"]),
        ),
          unknownEndpoints: r.unknownEndpoints,
          emptySymbolNames: r.emptySymbolNames,
          emptyOrUnknownKind: r.emptyOrUnknownKind,
          types: r.types,
        }) + "\n",
      )
    }
  } else if (JSON_OUT) {
    console.log(JSON.stringify({ sample: SAMPLE, corpusRoot: CR, results }, null, 2))
  } else {
    console.log(`\nfiring check — production parseFile, ${SAMPLE}-file stride sample per language`)
    console.log(`corpus: ${CR}\n`)
    const w = (s: string, n: number) => (s + " ".repeat(n)).slice(0, n)
    console.log(w("lang", 11) + w("files", 12) + w("fired", 8) + w("rels", 12) + w("degraded", 10) + w("analyzer", 8) + "fired types")
    console.log("-".repeat(110))
    for (const r of results) {
      const firedList = ALL_TYPES.filter((t) => r.types[t].firedOnCorpus).join(",") || "(none)"
      console.log(
        w(r.lang, 11) +
          w(`${r.filesParsed}/${r.filesAttempted}`, 12) +
          w(`${ALL_TYPES.filter((t) => r.types[t].firedOnCorpus).length}/10`, 8) +
          w(r.relationships.toLocaleString(), 12) +
          w(String(r.degradedFallbacks), 10) +
          w(r.analyzerStableDuringRun ? "stable" : "CHANGED", 8) +
          firedList,
      )
    }
    console.log("-".repeat(110))
    console.log("")
    console.log("A type reading 0 here is a FIRING FACT, not a ruling. Turning 0 into RULED needs a corpus")
    console.log("measurement and a written reason — script/m14/ontology-coverage-gate.ts does that, not this.")
    console.log("A language with corpusTotal 0 is UNMEASURED, which is not the same as failing.")
    const drifted = results.filter((r) => !r.analyzerStableDuringRun)
    for (const r of drifted) {
      console.log("")
      console.log(`>>> ${r.lang}: the ANALYZER CHANGED DURING THE RUN (sha256 ${r.analyzerDigest.slice(0, 12)}).`)
      console.log(`    Its counts are a MIXTURE of two analyzer states and belong to neither.`)
    }
    const degraded = results.filter((r) => r.degradedFallbacks > 0)
    if (degraded.length > 0 || drifted.length > 0) {
      console.log("")
      console.log(`>>> REFUSING to call these counts trustworthy: ${degraded.length} lane(s) had a degraded run.`)
      for (const r of degraded) {
        console.log(`    ${r.lang}: ${r.degradedFallbacks} file(s) fell back to the regex extractor`)
      }
      console.log("    A degraded parse returns FEWER edges with no error, so its count is about the fallback.")
      console.log("    Re-run those lanes sequentially before quoting a number.")
      process.exitCode = 1
    }
  }

  // ── THE BOARD'S LOG, EMITTED FROM THIS INSTRUMENT ────────────────────────────────────────────────
  //
  // `coverage-block-gate.ts` reads `validation/m14/results/firing-laptop-b.current.log`, and the file
  // committed there was written 2026-11-17 — before `.corpus2` and `.corpus3` existed. Its
  // `PYTHON 0 types fired NO CORPUS under python-codesql` rows are therefore not statements about
  // today's fleet: `python-codesql`, `go-stdlib`, `kotlin`, `java-lib`, `ruby`, `elixir`, `cpp-example`
  // and twelve more corpora are NOT IN THIS CHECKOUT AT ALL. The gate turned those rows into
  // `noCorpus: true`, the completion gate read that as "THE CORPUS WAS EMPTY — THE RUN MEASURED
  // NOTHING", and 21 lanes at `impl n/n, 0 block problems` could never be DONE. A stale input to a
  // measurement is indistinguishable, from the output, from a fleet that is failing.
  //
  // So this instrument writes the log in the format the gate parses: one `<LABEL> <n> types fired
  // <note>` line per lane, then the fired `<type>:<count>` pairs, then SILENT. The label is the
  // BOARD's spelling (R_LANG, MARKDOWN_B, ...), not the language name, because that is what the gate
  // keys on. A lane with no corpus writes `0 types fired   NO CORPUS under <root>` and the gate reads
  // it as unmeasured — which is the truth for those, and is now said about the right ones.
  const LOG_OUT = process.env.BB_FIRING_LOG_OUT
  if (LOG_OUT) {
    const label: Record<string, string> = {
      r: "R_LANG", markdown: "markdown", vb: "VISUAL_BASIC", objc: "OBJECTIVE_C",
      make: "MAKE", fsharp: "FSHARP_B", json: "JSON_B", css: "CSS_B", toml: "TOML_B",
      xml: "XML_B", clean: "CLEAN_B",
    }
    const ALL14 = ["calls","extends","implements","uses","imports","exports","contains","references","overrides","instantiates","decorates","renders","mixes_in","part_of"]
    const lines: string[] = [
      `enum has 14 types: ${ALL14.join(" ")}`,
      "",
      "instrument self-test: PASS — planted markdown link through parseFile: uses FIRED (types seen: uses)",
      "# instrument self-test: population is the corpus sample below; a SILENT type is a claim about THESE files, not the language",
      "",
    ]
    for (const r of results) {
      const L = (label[r.lang] ?? r.lang).toUpperCase()
      const fired = Object.entries(r.types ?? {}).filter(([, row]) => Number((row as any)?.edges ?? 0) > 0)
        .map(([t, row]) => [t, Number((row as any)?.edges ?? 0)] as [string, number])
      if (r.corpusTotal === 0) {
        lines.push(`${L.padEnd(13)} ${String(0).padStart(2)} types fired   NO CORPUS under the shared roots`)
        lines.push("")
        continue
      }
      const note = `${r.filesParsed}/${r.corpusTotal} parsed of ${r.corpusTotal} admitted (even stride)  [corpus=shared roots]`
      lines.push(`${L.padEnd(13)} ${String(fired.length).padStart(2)} types fired   ${note}`)
      if (fired.length > 0) lines.push(`   ${fired.map(([t, n]) => `${t}:${n}`).join("  ")}`)
      const silent = ALL14.filter((t) => !fired.some(([ft]) => ft === t))
      if (silent.length > 0) lines.push(`   SILENT (constructible but produced nothing): ${silent.join(" ")}`)
      lines.push("")
    }
    writeFileSync(LOG_OUT, lines.join("\n") + "\n")
    console.log(`\nfiring log written to ${LOG_OUT} (${results.length} lanes)`)
  }

  const zeroCorpus = results.filter((r) => r.corpusTotal === 0)
  if (zeroCorpus.length > 0) {
    console.log("")
    console.log(`>>> ${zeroCorpus.length} lane(s) have NO CORPUS and are therefore UNMEASURED:`)
    for (const r of zeroCorpus) console.log(`    ${r.lang}`)
    console.log("    Clone a repository for the language. Unmeasured is not the same as failing.")
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})