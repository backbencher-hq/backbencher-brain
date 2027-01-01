/**
 * PERL-MR15 — the cross-file override companion, POPULATED.
 *
 * `src/ast/override-context.ts` has exported `buildOverrideCompanion` since it was
 * written. `engine.ts` accepts the result on `AnalyzeContext.overrideCompanion`.
 * `pool-worker.parseFile` forwards it to the analyzer. The Perl resolver reads it
 * correctly (PERL-MR14) and behaves exactly as specified with it: a guess becomes
 * a 0.95 `base-declares-method` edge when the base declares the method, and the
 * edge DISAPPEARS when the base is present and does not.
 *
 * **For a long time no caller built one for Python.** Perl's resolver had one
 * (`context.overrideCompanion`) but Python's read `(ctx as any)._overrideCompanion`
 * — an underscore-prefixed key nothing populates — and Python's `analyze()`
 * stopped at three parameters, so the engine's fourth (`AnalyzeContext`, which
 * is where the companion lives) never reached it at all. The rule was written,
 * wired to a channel, shipped, and had never run. `parallel-indexer` meanwhile
 * WAS calling this pass, with `language: "perl"` hardcoded, so the batch path was
 * not absent — it was half-present, which is harder to see than either state.
 * Fixed 2026-10-31: the batch indexer runs the pass for both lanes, and Python
 * takes the `AnalyzeContext` the engine already passes.
 *
 * Measured over the seven corpora (5,774 files) with a companion built from one
 * pass over the same corpus:
 *
 *     guesses         8,085
 *     confirmed 0.95  1,627  (20.1%)
 *     withdrawn       6,111  (75.6%)   <- base is IN the project and does not
 *                                         declare the method. The edge is false.
 *     still a guess     347  ( 4.3%)   <- base outside the project; unresolvable
 *
 * 75.6% of the lane's `overrides` relationships do not exist. The differential
 * never saw it: MISSING=0/unexplained=0 asks whether every emitted edge is
 * EXPLAINABLE from the tree, not whether it is TRUE, and a first-parent guess is
 * perfectly explainable — the subclass declares a method and `use parent` names a
 * base. A fabricated-but-explainable edge is the one falsehood a coverage gate
 * cannot see.
 *
 * ## Why a second pass is cheap here
 *
 * The obvious implementation parses every file twice. This one does not: a parse
 * run already holds each file's `symbols` in memory (`FileResult.symbols`), so
 * the project's method-name space is available for free once the run finishes.
 * Only files that actually published an `overrides` edge are re-analyzed, which is
 * a small subset, and the re-analysis reuses the existing `parseFile` context
 * channel rather than a new code path.
 *
 * ## Why this is perl-scoped
 *
 * Making the pass language-agnostic would move java/kotlin/python/php/swift/dart
 * output at the same time, and every one of those lanes has pinned baselines that
 * were measured WITHOUT a companion. Perl is the lane that carries the defect
 * (39% of its `overrides` edges are guesses) and the lane whose measurements are
 * in this repository, so Perl is the lane that gets it first. The other lanes
 * reading a permanently-empty channel is the pre-existing state, unchanged.
 */
import { buildOverrideCompanion, type OverrideCompanion } from "./override-context"
import type { FileResult } from "./parallel-indexer"

/** Re-analyze one file. Supplied by the caller so this module never imports the
 *  engine, the worker pool, or the database. */
export type ReparseFile = (
  filePath: string,
  projectPath: string,
  context: { overrideCompanion: OverrideCompanion },
) => Promise<any | undefined>

export interface OverrideCompanionPassOptions {
  projectPath: string
  /** `FileResult`s from the run that just finished. Mutated in place. */
  results: FileResult[]
  /** Defaults to the module's own re-analysis. */
  reparse?: ReparseFile
  /** Restrict to one language. Perl only, deliberately — see the module note. */
  language?: string
  /**
   * THE ID-CARRYING JOIN (r-lane, 2026-10-12). The store's primary key is
   * `${projectId}:rel:${sourceId}:${targetName}:${relType}:${relLine ?? "?"}`, and `sourceId` is the
   * SOURCE SYMBOL's id, found by scanning the file's storeable spans for the innermost holder of the
   * edge's line. So the pass needs exactly three things it does not have, and THEY ARE PASSED IN rather
   * than imported: this module must not import `parallel-indexer`, which imports this one.
   *
   * A KEY CAN ONLY BE UNIQUE IF IT IS `brain_relationship.id`. The tuple key that preceded this one
   * multi-matched 292 of 1,301 times on the corpus — because it omitted `sourceId`, the component that
   * distinguishes one source's override from another's at the same target and line. A row keyed by id
   * cannot collide, so clause 4 (no unconfirmed row is ever touched) becomes a STRUCTURAL PROPERTY
   * rather than a test.
   *
   * ALL THREE ARE OPTIONAL, AND THAT IS DELIBERATE: with them absent the pass behaves exactly as it does
   * today and `confirmedIds` stays empty, so the write-back is skipped. The change is inert until the call
   * site supplies them.
   */
  projectId?: string
  /** The store's file id for a path — `${projectId}:${relativePath}` in `storeResults`. */
  fileIdOf?: (filePath: string) => string
  /**
   * The store's span index for one file's symbols. INCLUDES ITS SORT — a caller-supplied one must too.
   * IT TAKES THE NAME PREDICATE as its third argument rather than reading one from a module, because the
   * predicate is PER-CALL MUTABLE STATE (it depends on the file's fallback path and language) and a
   * module-level one would leak across files. The pass obtains it from `makeStoreableName` below.
   */
  buildSpans?: (
    symbols: any[],
    fileId: string,
    isStoreable: (nm: string | undefined, startLine: number) => boolean,
  ) => Array<{ id: string; name: string; start: number; end: number; kind: string }>
  /** The store's `makeStoreableName` — ONE implementation, called here per file. */
  makeStoreableName?: (
    isFallbackResult: boolean,
    fileLang: string | undefined,
  ) => { denylist: Set<string>; isStoreable: (nm: string | undefined, startLine: number) => boolean }
  /** The store's innermost-enclosing-span scan. */
  enclosingSpanId?: (
    spans: Array<{ id: string; name: string; start: number; end: number; kind: string }>,
    line: number | null,
  ) => string | null
}

export interface OverrideCompanionPassStats {
  /** Owner names in the companion, i.e. classes/roles that declare something. */
  owners: number
  /** Files that published an `overrides` edge and were re-analyzed. */
  refiles: number
  /** Re-analyzed files that came back with a companion attached. */
  reapplied: number
  /** `overrides` edges at or above the confirmed threshold after the pass. */
  confirmed: number
  /**
   * THE IDENTITIES BEHIND `confirmed` (r-lane, 2026-10-12). Counts are not enough to persist the pass's
   * work: the write-back must UPDATE the exact stored rows it confirmed, and re-deriving the match at the
   * write-back site would be A SECOND COMPUTATION OF THE SAME PREDICATE, free to disagree with this one.
   * One computation, one answer — so the identity list is built BESIDE the count, not instead of it.
   *
   * `target` and `line` are the pair the store can be joined on: the analyzer's `target` is what the row
   * carries as `target_external`, and `line_number` is stored as-is. `confidence` is carried rather than
   * assumed so the write-back stores the value the analyzer actually produced.
   */
  confirmedKeys: Array<{ target: string; line: number | null; confidence: number }>
  /**
   * THE STORE PRIMARY KEYS BEHIND `confirmed`. Empty when the id-carrying inputs were not supplied, which
   * is what makes this change inert until the call site provides them. `confirmedIdsMissed` is the count
   * of confirmations the id path could NOT serve — a confirmed edge whose enclosing symbol could not be
   * found, or whose `line_number` is absent — and it is reported rather than silently dropped, because a
   * confirmation with no id is a row the write-back cannot reach.
   */
  confirmedIds: Array<{
    id: string
    confidence: number
    /** The CONFIRMED row's own classification from the re-parse (`mro-base-declares-method`), carried so
     *  the write-back can replace the first parse's `first-parent-guess` metadata in the same UPDATE
     *  (PY-R7-01). Without it a written-back row sits at 0.95 still labelled `first-parent-guess` /
     *  `inferred` — measured 660 such rows on sqlalchemy. */
    reasonCode?: string
    evidenceClass?: string
  }>
  /**
   * THE OVERRIDES ROWS THE RE-PARSE WITHDREW (PY-R7-01). Every store primary key the FIRST parse emitted
   * as an `overrides` edge and the companion-assisted re-parse did NOT reproduce. Those rows are in the
   * store (stored from the first parse) and were left there forever: measured on sqlalchemy, the store
   * held 4,654 overrides while the pass confirmed 1,346 + left 1,445 guesses = 2,791 — 1,863 withdrawn
   * rows survived every re-index as false first-parent guesses. The write-back must withdraw exactly
   * these keys (and NEVER an unconfirmed-but-still-present row, which `stillGuessIds` guards).
   */
  withdrawnIds: Array<{ id: string; target: string; line: number | null }>
  /** Withdrawn keys that could not be given a store id (counted, never silently dropped). */
  withdrawnIdsMissed: number
  /** Confirmations for which no store id could be computed: no spans, or no enclosing symbol at the line. */
  confirmedIdsMissed: number
  /**
   * CONFIRMED ROWS THAT PRODUCED AN ID ANOTHER CONFIRMED ROW HAD ALREADY PRODUCED (r-lane).
   * The id is `${projectId}:rel:${sourceId}:${targetName}:${relType}:${relLine ?? "?"}`, so two rows from
   * one source with the same target and type and NO LINE collapse to one key — and `INSERT OR IGNORE` at
   * the insert site would itself have dropped the second at write time. This counter is how that is SEEN
   * rather than inferred: if the write-back reports N ids matching nothing, this says whether N rows
   * collapsed onto ids other rows already claimed.
   */
  confirmedIdsDuplicates: number
  /**
   * CONFIRMED EDGES THE FIRST PARSE DID NOT EMIT — present only in the companion-assisted re-parse.
   * A confirmed edge that is new in the re-parse has NO STORE ROW, because the store was written from the
   * FIRST parse. This is the counter that tests the hypothesis behind the seven unmatched ids.
   */
  confirmedNewInReparse: number
  /**
   * THE IDENTITIES OF THE UNCONFIRMED (r-lane). Clause 4's second form asks whether these rows are STILL
   * PRESENT AND STILL AT 0.5 after the write-back — the clause that catches a write-back which tidies a
   * confirmed count by quietly moving the rest. Symmetric to `confirmedKeys`, and exposed for the same
   * reason: the acceptance needs the identities, not the count.
   */
  stillGuessKeys: Array<{ target: string; line: number | null }>
  /**
   * THE STILL-GUESS ROWS' STORE IDS, BESIDE THEIR COUNT (r-lane). Clause 4's second form asks whether the
   * UNCONFIRMED rows are still present and still at 0.5 — and the census merges every 0.5 row, so it can
   * only answer that in aggregate. THE PRIMARY KEY CAN ANSWER IT PER ROW, which is the reason the tuple was
   * replaced with an id in the first place. `stillGuessIdsMissed` is the same count for the rows whose id
   * could not be computed.
   */
  stillGuessIds: Array<{ id: string; line: number | null }>
  stillGuessIdsMissed: number
  /** `overrides` edges still below it: the base is outside the project. */
  stillGuess: number
  /** Errors from a re-analysis; the pass keeps the first-run result for these. */
  failed: number
}

const OVERRIDES = "overrides"
const CONFIDENCE_FLOOR = 0.7

/**
 * Build the companion from a completed run and re-analyze the files that depend
 * on it. Returns what it did, so a caller can record it rather than assert it.
 */
export async function populateOverrideCompanion(
  opts: OverrideCompanionPassOptions,
): Promise<OverrideCompanionPassStats> {
  const stats: OverrideCompanionPassStats = {
    owners: 0,
    refiles: 0,
    reapplied: 0,
    confirmed: 0,
    confirmedKeys: [],
    confirmedIds: [],
    confirmedIdsMissed: 0,
    confirmedIdsDuplicates: 0,
    withdrawnIds: [],
    withdrawnIdsMissed: 0,
    confirmedNewInReparse: 0,
    stillGuessKeys: [],
    stillGuessIds: [],
    stillGuessIdsMissed: 0,
    stillGuess: 0,
    failed: 0,
  }

  const language = opts.language ?? "perl"
  /** The FIRST parse's `overrides` keys per affected file, captured before the companion re-parse replaced them. */
  const firstParseKeys = new WeakMap<object, Set<string>>()
  /** The FIRST parse's `overrides` rows per affected file, for the withdrawn set (PY-R7-01). */
  const firstOverrides = new WeakMap<object, any[]>()
  /** The FIRST parse's symbols per affected file, so withdrawn ids use the store's own span source. */
  const firstSymbols = new WeakMap<object, any[]>()
  const results = opts.results
  const reparse = opts.reparse
  if (!reparse) return stats

  // Pass A's symbols are already in hand. Scoped to the language so a
  // non-perl file can never contribute a name to a perl base's entry.
  const symbols = results.flatMap((r) => (r.success && r.language === language ? (r.symbols ?? []) : []))
  const companion = buildOverrideCompanion(symbols)
  stats.owners = companion.size
  if (companion.size === 0) return stats

  // Only files that published the edge can have it settled. Everything else is
  // untouched, which is what keeps this a small subset rather than a second
  // parse of the project.
  const affected = results.filter(
    (r) => r.success && r.language === language && (r.relationships ?? []).some((x: any) => x.type === OVERRIDES),
  )
  stats.refiles = affected.length

  for (const result of affected) {
    let again: any
    try {
      again = await reparse(result.filePath, opts.projectPath, { overrideCompanion: companion })
    } catch {
      stats.failed++
      continue
    }
    if (!again || !again.success || !Array.isArray(again.relationships)) {
      stats.failed++
      continue
    }
    // A re-analysis that produced NO overrides edges is a real outcome, not a
    // failure: that is exactly the withdrawn case, where the base is in the
    // project and does not declare the method. Keeping the first run's guess
    // here would discard the whole point of the pass, so the replacement is
    // unconditional on success.
    // ── WHAT THE FIRST PARSE EMITTED, CAPTURED BEFORE THE REPLACEMENT (r-lane) ────────────────────
    // The check "was its file among the 516 reapplied" is VACUOUS: the confirmed ids are computed over
    // `affected`, which IS the 516 re-analyzed files, so it is true by construction. The question the
    // hypothesis actually asks is WHETHER THE FIRST PARSE EMITTED THE EDGE — and before the line below,
    // `result.relationships` holds the first parse. Within one file the pair `(target, line)` identifies
    // the edge, which is all this question needs.
    if (Array.isArray(result.relationships)) {
      const first = new Set<string>()
      for (const r of result.relationships as any[]) {
        if (r?.type !== OVERRIDES) continue
        first.add(`${String(r?.target ?? "")}\u0000${r?.line_number ?? "?"}`)
      }
      firstParseKeys.set(result as unknown as object, first)
      // THE FIRST PARSE'S OWN OVERRIDES ROWS (PY-R7-01): kept so the withdrawn set can be computed by
      // ID against the re-parse. Only the ids are needed; the store row for each is found by primary key.
      firstOverrides.set(result as unknown as object, (result.relationships as any[]).filter((r) => r?.type === OVERRIDES))
      // THE SYMBOLS THE STORE'S ROWS WERE BUILT FROM. `relIdOf` derives the enclosing span from
      // `result.symbols`; the withdrawn rows were stored from the FIRST parse, so their span index is
      // the first parse's, not the re-parse's (symbols rarely differ, but the identity must come from
      // the parse the store holds — the same one-implementation rule `relIdOf` states).
      firstSymbols.set(result as unknown as object, result.symbols ?? [])
    }
    result.symbols = again.symbols ?? result.symbols
    result.relationships = again.relationships
    result.imports = again.imports ?? result.imports
    // `FileResult` carries a single `error` string, not the parse's error list --
    // the batch's structured errors are assembled elsewhere from the results, so
    // the honest thing here is to leave the first run's outcome alone rather than
    // invent a field the type does not have.
    stats.reapplied++
  }

  // ── THE STORE PRIMARY KEY, COMPUTED FROM THE PASS'S OWN RE-PARSE ─────────────────────────────────
  // The store's id is `${projectId}:rel:${sourceId}:${targetName}:${relType}:${relLine ?? "?"}`, and
  // `sourceId` is the SOURCE SYMBOL's id found by scanning the file's storeable spans. The spans are
  // built ONCE PER FILE and cached: building them per relationship would repeat the same work for every
  // edge in a file, and the store's own construction includes a sort.
  //
  // RETURNS null WHEN IT CANNOT KNOW — no inputs supplied, no symbols, no enclosing symbol at the line.
  // null is COUNTED (`confirmedIdsMissed`) rather than dropped: a confirmation with no id is a row the
  // write-back cannot reach, and the acceptance needs that number.
  //
  // AND IT DOES NOT COMPUTE THE SPAN INDEX ITSELF. `buildSpans` and `enclosingSpanId` are the STORE'S
  // functions, passed in — one implementation, two callers. Computing them here from copied rules would
  // be the second computation the design forbids, and two copies are free to drift apart silently.
  const spansByResult = new WeakMap<object, Array<{ id: string; name: string; start: number; end: number; kind: string }>>()
  const relIdOf = (result: FileResult, rel: any, symbolsOverride?: any[]): string | null => {
    if (!opts.projectId || !opts.buildSpans || !opts.enclosingSpanId || !opts.fileIdOf) return null
    try {
      let spans = spansByResult.get(result as unknown as object)
      // An explicit symbols override (the FIRST parse's) computes its own uncached span index; the
      // cached one belongs to `result.symbols` (the re-parse's) and must not be reused for it.
      if (symbolsOverride === undefined) {
      if (!spans) {
        if (!result.filePath) return null
        // THE PREDICATE IS BUILT FOR **THIS** FILE, from that file's own fallback state and language,
        // and handed to the builder. The store does the same thing with the same factory — one
        // implementation, two callers — which is also why the denylist cannot leak between files.
        const isStoreable = opts.makeStoreableName
          ? opts.makeStoreableName(!!(result as any).fallback, (result as any).language).isStoreable
          : () => true
        spans = opts.buildSpans(result.symbols ?? [], opts.fileIdOf(result.filePath), isStoreable)
        spansByResult.set(result as unknown as object, spans)
      }
      } else {
        if (!result.filePath) return null
        const isStoreable = opts.makeStoreableName
          ? opts.makeStoreableName(!!(result as any).fallback, (result as any).language).isStoreable
          : () => true
        spans = opts.buildSpans(symbolsOverride, opts.fileIdOf(result.filePath), isStoreable)
      }
      const line = (rel as any).line_number ?? null
      const sourceId = opts.enclosingSpanId(spans, line)
      if (!sourceId) return null
      // EXACTLY THE STORE'S FORMULA, including `?? "?"` — a line-less edge keeps the previous identity.
      return `${opts.projectId}:rel:${sourceId}:${String((rel as any).target ?? "")}:${String((rel as any).type ?? "")}:${line ?? "?"}`
    } catch {
      return null
    }
  }

  for (const result of affected) {
    for (const rel of result.relationships ?? []) {
      if ((rel as any).type !== OVERRIDES) continue
      if (Number((rel as any).confidence ?? 0) >= CONFIDENCE_FLOOR) {
        stats.confirmed++
        // THE IDENTITY, BESIDE THE COUNT. The write-back persists these exact rows; recomputing the match
        // there would be a second computation of this predicate and free to disagree with it.
        stats.confirmedKeys.push({
          target: String((rel as any).target ?? ""),
          line: (rel as any).line_number ?? null,
          confidence: Number((rel as any).confidence ?? 0),
        })
        // THE KEY, BESIDE THE COUNT AND BESIDE THE TUPLE. Only this one can be unique.
        const md = ((rel as any).metadata ?? {}) as Record<string, unknown>
        const key = relIdOf(result, rel)
        if (key) stats.confirmedIds.push({
          id: key,
          confidence: Number((rel as any).confidence ?? 0),
          ...(typeof md.reasonCode === "string" ? { reasonCode: md.reasonCode } : {}),
          ...(typeof md.evidenceClass === "string" ? { evidenceClass: md.evidenceClass } : {}),
        })
        else stats.confirmedIdsMissed++
        // WAS THIS EDGE IN THE FIRST PARSE? If not, the store cannot have it.
        const fp = firstParseKeys.get(result as unknown as object)
        if (fp && !fp.has(`${String((rel as any).target ?? "")}\u0000${(rel as any).line_number ?? "?"}`)) {
          stats.confirmedNewInReparse++
        }
      } else {
        stats.stillGuess++
        stats.stillGuessKeys.push({
          target: String((rel as any).target ?? ""),
          line: (rel as any).line_number ?? null,
        })
        // THE ID, BESIDE THE COUNT, by the same relIdOf the confirmed rows use.
        const skey = relIdOf(result, rel)
        if (skey) stats.stillGuessIds.push({ id: skey, line: (rel as any).line_number ?? null })
        else stats.stillGuessIdsMissed++
      }
    }
  }
  // ── THE WITHDRAWN SET (PY-R7-01) ───────────────────────────────────────────────────────────────
  // A first-parse `overrides` row the companion-assisted re-parse did NOT reproduce is a guess the
  // companion REFUTED (its base is in the project and does not declare the method, or the name is an
  // `object` member). The re-parse replaced `result.relationships`; the STORE row was never touched.
  // Measured on sqlalchemy: store 4,654 overrides vs 1,346 confirmed + 1,445 still-guess = 2,791, so
  // 1,863 refuted guesses survived as 0.5 rows. Their ids are computed by the SAME `relIdOf` on the
  // FIRST parse's rows (the parse whose output the store holds), minus the id set the re-parse still
  // produces (confirmed OR still-guess). The write-back withdraws exactly these ids and nothing else.
  for (const result of affected) {
    const first = firstOverrides.get(result as unknown as object)
    if (!first || first.length === 0) continue
    const kept = new Set<string>()
    for (const rel of result.relationships ?? []) {
      if ((rel as any).type !== OVERRIDES) continue
      const k = relIdOf(result, rel)
      if (k) kept.add(k)
    }
    for (const rel of first) {
      const k = relIdOf(result, rel, firstSymbols.get(result as unknown as object) ?? [])
      if (!k) { stats.withdrawnIdsMissed++; continue }
      if (kept.has(k)) continue
      stats.withdrawnIds.push({
        id: k,
        target: String((rel as any).target ?? ""),
        line: (rel as any).line_number ?? null,
      })
    }
  }
  // HOW MANY CONFIRMED ROWS COLLAPSED ONTO AN ID ANOTHER HAD ALREADY CLAIMED. Computed here rather than
  // inferred from the store, because the collapse happens in THIS function's id construction.
  stats.confirmedIdsDuplicates = stats.confirmedIds.length - new Set(stats.confirmedIds.map((x) => x.id)).size

  return stats
}
