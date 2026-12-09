// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the handler for bb_cross_language: validates the call,
//   reads the stored cross-language rows through the owning engine module
//   (src/lsp/cross_language_hover.ts), applies the one fact budget and shapes the
//   answer.
// WHICH TOOL IT SERVES — bb_cross_language (mutability read, requiresIndex true,
//   modes: cross-language).
// WHY IT IS SHAPED THIS WAY — a name is many symbols (the index holds one symbol
//   per file/name/line), so the answer is the union over every copy, the copies are
//   named, and absence can only be declared when no copy and no direct member holds
//   a stored row. Rows on members are reported as the MEMBER's, never absorbed into
//   the owner. One budget covers own facts first, so a member's edges can never
//   crowd out the symbol's own; truncation, the pre-truncation totals and the copy
//   cap are all named fields, because a caller must be able to tell a bounded answer
//   from a complete one.
// WHERE ITS EVIDENCE LIVES — docs/tools/bb_cross_language.md;
//   validation/tools/bb_cross_language/verify-cross-language.ts (seeded-state
//   battery + 8-mutant suite, run with BB_NO_AUTO_REFRESH=1); LATENCY.json in the
//   same tree; script/m63/verify-cl1-cross-language.ts (corpus lane); and the
//   editor's hover gate script/m26/verify-cross-language-hover.ts, which shares the
//   owning module.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/lsp/cross_language_hover.ts,
//   src/mcp/tools/bb_cross_language/descriptor.ts, the curated tool page, and the
//   gate scripts above.
// CONTRACTS IT MUST NOT BREAK — declared absence, declared bounds and truncation,
//   stored rows only (never an inferred fact), one budget with own facts first, and
//   the no-regex policy.
// ─────────────────────────────────────────────────────────────────────────────

import type { ToolHandler } from "../shared"
import { textResult } from "../shared"
import { BrainDatabase } from "../../../brain/database"
import { storedCrossLanguageFactsByName, resolveCrossLanguageName, CROSS_LANGUAGE_DEFAULT_LIMIT, CROSS_LANGUAGE_MAX_LIMIT } from "../../../lsp/cross_language_hover"
import { readCrossLanguagePhaseOutcome } from "../../../ast/cross-language-evidence"

/** The refusal for an argument the declared schema does not allow. Kept in one
 *  place so the handler and the MCP argument validator cannot describe the same
 *  rule differently. */
function refusal(message: string) {
  return textResult(`bb_cross_language: ${message}`, true)
}

/**
 * L7: THE LANGUAGE-BOUNDARY GAP — the population this tool is asked about but
 * cannot answer from.
 *
 * The tool reads `is_cross_language`, which only the EVIDENCE-BACKED writer
 * (`cross-language-evidence.ts`) sets, and only where a stored record names the
 * bridge (import-path / ffi / subprocess / http-contract / generated-code). An
 * edge can cross a language boundary in the FILE LABELS and still have no such
 * record, and those edges are invisible to every query this tool serves.
 *
 * The two populations are different and only one of them used to be stated:
 *
 *   - `flagged` — rows where the writer recorded a mechanism. These are what the
 *     answer is built from.
 *   - `unmechanised` — edges whose endpoint FILES carry different language
 *     labels, but where no bridge mechanism was recorded (the inverse of the
 *     restricted writer's own decision — see the module comment on why
 *     `name-resolution` is deliberately NOT in the vocabulary). Measured on this
 *     project at ledger L7 the population was dominated by stdlib name
 *     collisions (TS `Number` binding to a markdown file's `Number`), so most of
 *     it is NOT evidence of a bridge and must not be reported as a fact. It is
 *     still the honest denominator: "0 facts for this project" and "N boundary
 *     edges exist whose bridge is not evidenced" are different answers, and the
 *     tool used to give only the first.
 *
 * Reported as a count, never as facts: a boundary edge with no mechanism is a
 * CANDIDATE, and this surface's contract is stored facts only.
 *
 * Returns `null` when the question cannot be measured (the symbol's copies hold
 * no edges, or the probe fails) — `null` is "not established", never zero.
 */
function boundaryGapDeclaration(raw: any, projectId: string, symbol: string): {
  unmechanisedBoundaryEdges: number | null
  projectBoundaryEdges: number | null
  note: string | null
} | null {
  try {
    // Count, in both directions, the stored edges touching any copy of this name
    // whose endpoint files carry DIFFERENT language labels while the row itself
    // is not flagged. This is the population the facts above cannot contain.
    //
    // XLNG-003 — SYMBOL-SCOPED, not a table scan. The first version joined the
    // WHOLE relationship table and filtered on `ss.name = ? OR ts.name = ?`,
    // which SQLite can only satisfy with `SCAN r` over all 980,916 rows
    // (`EXPLAIN QUERY PLAN` on the reference store: `SCAN r` first, every join
    // after it). Measured cost of that one statement: 43.4 s for the
    // highest-degree symbol and 49.5 s for a symbol with no rows at all — the
    // tool spent 91-120 s per call to answer a question about ONE name.
    //
    // The rewrite resolves the name to its copy ids FIRST (served by
    // `brain_sym_proj_name_idx`, one seek per copy) and then walks the two
    // index-backed directions, `brain_rel_proj_source_idx` and
    // `brain_rel_proj_target_idx`, so only rows that actually touch a copy are
    // ever read. UNION (not UNION ALL) counts a row once when a symbol is its
    // own opposite end, which is what the old single-scan join did. Measured:
    // 0.042 s on the same symbol that took 10.5 s, and 2.08 s on the
    // 82,203-row `main` that took 43.4 s. Row-set equality is asserted by the
    // gate on a symbol with a non-zero count, not by the timing alone.
    const row = raw
      .prepare(
        `WITH copies(id) AS (
           SELECT id FROM brain_symbol WHERE project_id = ? AND name = ?
         )
         SELECT COUNT(*) AS c FROM (
           SELECT r.id
             FROM brain_relationship r
             JOIN copies c   ON c.id  = r.source_symbol_id
             JOIN brain_symbol ss ON ss.id = r.source_symbol_id
             JOIN brain_symbol ts ON ts.id = r.target_symbol_id
             JOIN brain_file sf   ON sf.id = ss.file_id
             JOIN brain_file tf   ON tf.id = ts.file_id
            WHERE COALESCE(r.is_cross_language, 0) = 0
              AND sf.language IS NOT NULL AND tf.language IS NOT NULL
              AND sf.language <> tf.language
           UNION
           SELECT r.id
             FROM brain_relationship r
             JOIN copies c   ON c.id  = r.target_symbol_id
             JOIN brain_symbol ss ON ss.id = r.source_symbol_id
             JOIN brain_symbol ts ON ts.id = r.target_symbol_id
             JOIN brain_file sf   ON sf.id = ss.file_id
             JOIN brain_file tf   ON tf.id = ts.file_id
            WHERE COALESCE(r.is_cross_language, 0) = 0
              AND sf.language IS NOT NULL AND tf.language IS NOT NULL
              AND sf.language <> tf.language
         )`,
      )
      .get(projectId, symbol) as { c?: number } | undefined
    const unmechanised = Number(row?.c ?? 0)
    // The project-wide total, so a symbol that happens to sit on none of these
    // edges still learns that the gap exists rather than reading a clean zero.
    const projRow = raw
      .prepare(
        `SELECT COUNT(*) AS c
           FROM brain_relationship r
           JOIN brain_symbol ss ON ss.id = r.source_symbol_id
           JOIN brain_file sf   ON sf.id = ss.file_id
           JOIN brain_symbol ts ON ts.id = r.target_symbol_id
           JOIN brain_file tf   ON tf.id = ts.file_id
          WHERE r.project_id = ?
            AND COALESCE(r.is_cross_language, 0) = 0
            AND sf.language IS NOT NULL AND tf.language IS NOT NULL
            AND sf.language <> tf.language`,
      )
      .get(projectId) as { c?: number } | undefined
    const projectBoundary = Number(projRow?.c ?? 0)
    if (unmechanised === 0) {
      return {
        unmechanisedBoundaryEdges: 0,
        projectBoundaryEdges: projectBoundary,
        note:
          projectBoundary > 0
            ? `none of the ${projectBoundary} unflagged file-language boundary edge(s) in this project touch '${symbol}' — so the empty result here is about this symbol, not about a phase that never ran.`
            : null,
      }
    }
    return {
      unmechanisedBoundaryEdges: unmechanised,
      projectBoundaryEdges: projectBoundary,
      note:
        `${unmechanised} stored edge(s) touching '${symbol}' cross a FILE-LANGUAGE boundary but carry no recorded bridge mechanism, ` +
        `so they are NOT in this answer and are not facts (${projectBoundary} such edge(s) project-wide). The cross-language column only ` +
        `records a mechanism that a stored record names (import-path / ffi / subprocess / http-contract / generated-code); a bare-name ` +
        `binding across languages is a spelling collision, not a bridge, and is deliberately not marked. Treat this count as the size of ` +
        `the UNEXPLAINED boundary population, not as missing evidence you can rely on.`,
    }
  } catch {
    return null
  }
}

export const handler: ToolHandler = async (args, { projectId }) => {
  const symbolArgument = args.symbol
  if (typeof symbolArgument !== "string" || symbolArgument.trim() === "") {
    return refusal("requires a non-empty symbol name")
  }
  const symbol = symbolArgument.trim()

  // The declared contract is a whole number in 1..1000. The MCP door enforces it
  // before the handler runs; a library caller reaches the handler directly, so the
  // same rule is enforced here rather than silently coercing ("5" → 5) or flooring
  // (2.5 → 2), which would be a second, looser contract behind the documented one.
  const limitArgument = args.limit
  const limit = limitArgument === undefined || limitArgument === null
    ? CROSS_LANGUAGE_DEFAULT_LIMIT
    : limitArgument
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > CROSS_LANGUAGE_MAX_LIMIT) {
    return refusal(`limit must be a whole number between 1 and ${CROSS_LANGUAGE_MAX_LIMIT}`)
  }

  const raw = await BrainDatabase.getRawInstance(projectId as any)
  // XLNG-002 — RESOLVE, don't require the caller to guess the stored spelling.
  // This used to be an exact-only existence check of its own, so `Class.method`,
  // a wrong-case spelling and a containment form were byte-identical to
  // `zzzNoSuchSymbolXyz`: "not found — declared error". The engine already owned
  // the ladder (`resolveCrossLanguageName`: exact → case-folded → qualified →
  // member-of-owned → containment, each step published as `match`); the handler
  // simply never called it, which is the "three tools, three resolvers" defect.
  // The ladder decides what the answer is ABOUT; `symbol` below is the RESOLVED
  // stored spelling, so every downstream query keys on a spelling the index holds.
  const resolution = resolveCrossLanguageName(raw, projectId as string, symbol)
  if (resolution === null) {
    return textResult(
      `bb_cross_language: symbol '${symbol}' not found — declared error, not an empty set. ` +
        `Accepted name forms, each tried in this order: the stored bare name (exact), the same spelling in any case, ` +
        `a stored qualified name ('Owner.member' or 'module.Symbol'), 'Owner.member' resolved through a stored ` +
        `ownership edge, and finally a containment match on the stored name. A name that misses all five is absent.`,
      true,
    )
  }
  const symbolName = resolution.resolved
  // The rung that fired is published, so a near-miss can never read as an exact
  // hit — a containment answer is about a symbol nobody asked for by name.
  const resolutionFields = {
    resolvedName: symbolName,
    resolution: {
      match: resolution.match,
      approximate: resolution.approximate,
      candidates: resolution.candidates,
      ...(resolution.otherNames.length > 0 ? { otherNames: resolution.otherNames } : {}),
    },
  }

  // Every free-text note below describes the ANSWER. When the ladder fired on a
  // near-miss, that answer is about `symbolName`, not about the spelling the
  // caller typed — so the notes say so explicitly rather than quietly naming a
  // symbol the fact list is not about.
  const answerName = symbolName === symbol ? `'${symbol}'` : `'${symbolName}' (asked as '${symbol}')`
  const result = storedCrossLanguageFactsByName(raw, projectId as string, symbolName)

  // ONE budget over the union, own rows first: the facts that name the symbol itself
  // must never be crowded out by its members' edges, and a caller holding one limit
  // must be able to reason about the size of the answer.
  const totalFacts = result.facts.length + result.memberFacts.length
  const ownShown = result.facts.slice(0, limit)
  const remaining = Math.max(0, limit - ownShown.length)
  const memberShown = result.memberFacts.slice(0, remaining)
  const shownCount = ownShown.length + memberShown.length

  // Counts, each named for what it counts:
  //   factCount          facts in this answer (own + member)
  //   pairCount          DISTINCT language pairs in this answer
  //   signatureCount     distinct (pair, direction, bridge, tier) signatures in this answer
  //   ownFactCount       own facts shown
  //   memberFactCount    member facts shown
  //   memberCount        distinct members that contributed a member fact, BEFORE the limit
  //   totalCountIfKnown  facts that exist, BEFORE the limit
  const shownFacts = [...ownShown, ...memberShown]
  const pairCount = new Set(shownFacts.map((f) => f.pair)).size
  const signatureCount = new Set(shownFacts.map((f) => `${f.pair}|${f.direction}|${f.bridge}|${f.tier}`)).size

  // `language` is only meaningful when the copies agree. On an ambiguous name it is
  // null and `languages` carries the truth, rather than one copy's language chosen by
  // whichever row the database returned first.
  const language = result.languages.length === 1 ? result.languages[0]! : null

  // Absence is a property of the STORE, not of the emitted facts: it is declared only
  // when neither the copies nor their direct members hold a stored cross-language row.
  // A row that exists but cannot name a language pair is therefore NOT absence — it is
  // counted in unpairableRowCount and named in the note below. The previous rule keyed
  // absence off the number of emitted facts, so a store holding exactly one unnameable
  // row answered "no stored cross-language rows anywhere in this project" while
  // storedRowCount said 1 in the same answer.
  const declaredAbsent = result.storedRowCount === 0

  // ── AVAILABILITY (ledger I7): "none exist" vs "could not compute" ────────────
  //
  // This is the distinction that made the original defect so damaging. Every
  // surface answered a clean zero for a project whose cross-language phase had
  // THROWN — the flag was never written on any completed run of a 1,577,443-edge
  // index — and the zero was indistinguishable from a genuine empty result.
  //
  // `declaredAbsent` alone cannot carry it: absence is a fact about the STORE,
  // and a store built by a failed phase is absent for a reason that is not about
  // the code. So the phase records its own outcome and this answer reports it
  // next to the facts, and the absence note changes wording when the phase state
  // makes the emptiness uninterpretable.
  //
  // A store written by a build that predates the outcome record has NO entry —
  // that is `unrecorded`, not `ok`, because nothing measured it.
  const phase = readCrossLanguagePhaseOutcome(raw as any, projectId as string)
  // XLNG-005 — RECONCILE the phase's claim with the store, never publish the
  // claim alone. The phase record is the WRITER's memory of what it flagged, and
  // a later pass (or a phase run against a different store state) can leave that
  // memory disagreeing with the rows actually present. The tool used to report
  // `projectFlaggedEdges: 4` straight from the record beside `storedRowCount: 1`
  // — two numbers in ONE payload asserting different things about the same fact,
  // with nothing saying which to believe. The store is the authority for "how
  // many flagged rows exist"; the record is kept beside it as the phase's claim,
  // and the disagreement is named rather than silently resolved.
  const storeFlagged = Number(
    (raw
      .prepare("SELECT COUNT(*) AS n FROM brain_relationship WHERE project_id = ? AND COALESCE(is_cross_language, 0) = 1")
      .get(projectId) as { n?: number } | undefined)?.n ?? 0,
  )
  // XLNG-006 — DECLARE the consistency of this read. The counts below are taken
  // by separate statements, so without a word about it a reader cannot tell
  // whether they describe one moment. `observedStoreWriteAt` is the store's own
  // last write to a flagged row, so the caller can see how old the picture is;
  // `readTransaction` states that the statements were issued on one connection
  // with no interleaved write of our own.
  const storeWriteRow = raw
    .prepare("SELECT MAX(time_updated) AS t FROM brain_relationship WHERE project_id = ? AND COALESCE(is_cross_language, 0) = 1")
    .get(projectId) as { t?: number | null } | undefined
  const observedStoreWriteAt = typeof storeWriteRow?.t === "number" ? storeWriteRow.t : null
  const availability = phase === null
    ? {
        status: "unrecorded" as const,
        reason: "no cross-language phase outcome has been recorded for this project",
        at: null,
        flaggedEdges: storeFlagged,
        phaseRecordFlaggedEdges: null,
      }
    : {
        status: phase.outcome,
        reason: phase.reason,
        at: phase.at,
        flaggedEdges: storeFlagged,
        phaseRecordFlaggedEdges: phase.totalFlagged,
      }
  const phaseDisagrees = availability.phaseRecordFlaggedEdges !== null && availability.phaseRecordFlaggedEdges !== storeFlagged
  const absenceIsUninterpretable = availability.status === "failed" || availability.status === "skipped" || availability.status === "unrecorded"

  // L7: the population this surface is asked about but cannot answer from. See
  // `boundaryGapDeclaration` — a boundary edge with no recorded mechanism is a
  // CANDIDATE and never becomes a fact here, but its size must be stated or
  // "no facts for this project" reads as "this project has no cross-language
  // structure", which is a different and false claim.
  // Measured on the RESOLVED spelling: the note says "none of the N edges touch
  // '<name>'", so it must name the symbol the count was actually taken over.
  const boundaryGap = boundaryGapDeclaration(raw, projectId as string, symbolName)

  return textResult(JSON.stringify({
    symbol,
    // XLNG-002: the spelling the fact list is about, and the ladder rung that
    // produced it. `symbol` above is what was asked; these say what was answered.
    ...resolutionFields,
    language,
    languages: result.languages,
    copies: result.copies,
    copyCount: result.copyCount,
    copiesTruncated: result.copiesTruncated,
    copiesCap: result.copiesCap,
    copiesNote: result.copiesTruncated
      ? `copies is the first ${result.copies.length} of ${result.copyCount} indexed symbols named ${answerName} (cap ${result.copiesCap}); the EDGES are unaffected, because every copy holding a cross-language row is reported in facts regardless of where it sits in that list`
      : null,
    ambiguous: result.ambiguous,
    ambiguityNote: result.ambiguous
      ? `${result.copyCount} indexed symbols are named ${answerName} across ${new Set(result.copies.map((c) => c.file)).size} file(s); the facts below are the union over all of them, and every fact names the copy it came from`
      : null,
    // Rows on the copies themselves.
    facts: ownShown,
    ownFactCount: ownShown.length,
    ownFactsTruncated: result.facts.length > ownShown.length,
    // Rows on the MEMBERS of the copies. A member fact's `self` is the member the
    // stored row names, `owner` is the copy of the asked name it was attributed
    // through, and `pair` is exactly `self.language → other.language`. These are the
    // MEMBER's edges, never the owner's, which is why they are a separate section.
    memberFacts: memberShown,
    memberFactCount: memberShown.length,
    memberFactsTruncated: result.memberFacts.length > memberShown.length,
    memberCount: result.memberCount,
    memberNote: result.memberCount > 0
      ? `${result.memberCount} member symbol(s) of ${answerName} hold cross-language rows of their own. They are reported under memberFacts, marked match "owner-cascade" with matchedMember naming the member and owner naming the copy it was attributed through — they are the MEMBER's edges, not ${answerName}s. bb_graph's cascaded count for the same symbol is larger, because its cascade is a lexical id-prefix range rather than the store's owner_symbol_id; both are declared rather than reconciled.`
      : null,
    factCount: shownCount,
    pairCount,
    signatureCount,
    storedRowCount: result.storedRowCount,
    unpairableRowCount: result.unpairableRowCount,
    // The two exclusions the engine applies. They were COMPUTED but never surfaced,
    // so a symbol with 722 stored rows answered factCount 0 with no field explaining
    // why — the caller had no way to tell "this symbol is unconnected" from "the
    // surface dropped the rows". Declared, so the emptiness is accountable.
    nameOnlyCandidateCount: result.nameOnlyCandidateCount,
    excludedAssetRowCount: result.excludedAssetRowCount,
    collapsedRowCount: result.collapsedRowCount,
    limit,
    truncated: totalFacts > shownCount,
    truncationReason: totalFacts > shownCount
      ? `declared limit of ${limit} facts; ${totalFacts} facts exist for this name (${result.facts.length} on the symbol itself, ${result.memberFacts.length} on its members)`
      : null,
    totalCountIfKnown: totalFacts,
    declaredAbsent,
    // I7: what the WRITER of these columns says about its own last run. A
    // `flaggedEdges: 0` beside `status: "ok"` means "computed, none exist"; the
    // same zero beside `status: "failed"` means "could not compute".
    availability: {
      status: availability.status,
      reason: availability.reason,
      at: availability.at,
      /** Cross-language rows the STORE holds for this project — the reconciled
       *  count, not the phase record's memory of it (XLNG-005). */
      projectFlaggedEdges: availability.flaggedEdges,
      /** What the phase RECORD claims it flagged, kept beside the store's count so
       *  a disagreement is visible instead of being silently resolved in favour of
       *  one of them. Null when no phase outcome is recorded. */
      phaseRecordFlaggedEdges: availability.phaseRecordFlaggedEdges,
      /** True when the phase record and the store disagree. */
      phaseRecordDisagrees: phaseDisagrees,
      reconciliation: phaseDisagrees
        ? `the phase record claims ${availability.phaseRecordFlaggedEdges} flagged edge(s) but the store holds ${availability.flaggedEdges}; projectFlaggedEdges reports the STORE, because that is what the facts above are drawn from. The phase record describes an earlier or different run.`
        : `projectFlaggedEdges is the store's own count (${availability.flaggedEdges}), which agrees with the phase record.`,
      /** True when `declaredAbsent` cannot be read as "none exist". */
      absenceUninterpretable: absenceIsUninterpretable,
    },
    // XLNG-006: the consistency of THIS read, declared rather than assumed.
    consistency: {
      readTransaction: "single connection, no write of this tool's own between the counts",
      observedStoreWriteAt,
      note:
        observedStoreWriteAt === null
          ? "no flagged rows are stored, so there is no write moment to report"
          : `the counts describe the store as of its last write to a flagged row (${new Date(observedStoreWriteAt).toISOString()}); a concurrent indexer may have changed it since, and re-asking is how to see the newer state.`,
    },
    // L7: the language-boundary population this answer CANNOT contain. Null only
    // when the probe could not run, which is "not established" rather than zero.
    unmechanisedBoundaryEdges: boundaryGap ? boundaryGap.unmechanisedBoundaryEdges : null,
    projectBoundaryEdges: boundaryGap ? boundaryGap.projectBoundaryEdges : null,
    boundaryGapNote: boundaryGap ? boundaryGap.note : `the unmechanised boundary population could not be measured for this call, so "no facts" is NOT established as "no boundary edges"`,
    deeperDescendantRowCount: result.deeperDescendantRowCount,
    deeperDescendantNote: result.deeperDescendantRowCount > 0
      ? `${result.deeperDescendantRowCount} stored cross-language row(s) sit on descendants of ${answerName} at depth 2 or deeper (either direction). They are NOT cascaded into the facts above — they are the descendants' edges, not ${answerName}s — and bb_graph reports none of them either, so both doors are silent about them. Ask about the member directly to see them.`
      : null,
    // No stored row on the copies or their direct members: absence for this project.
    //
    // The wording depends on whether the phase that WRITES such rows could run.
    // "No stored cross-language rows" is a fact about an index; "the phase that
    // writes them did not run" is a fact about the instrument. Reporting the
    // first when the second is true is the defect, so the note says which one it
    // is and the availability block carries the machine-readable form.
    absenceNote: declaredAbsent
      ? availability.status === "failed"
        ? `NO CROSS-LANGUAGE EVIDENCE FOR THIS PROJECT IS AVAILABLE: ${availability.reason ?? "the cross-language phase failed"}. The empty result is NOT a claim that none exist — the phase that derives cross-language facts did not complete, so absence is UNKNOWN, not declared. Reindex (or bb index --post) to recompute.`
        : availability.status === "unrecorded"
          ? `NO CROSS-LANGUAGE PHASE OUTCOME IS RECORDED for this project, so the empty result is UNVERIFIED: it may mean no stored cross-language rows exist, or that no run has ever derived them. Reindex to record the phase outcome.${result.deeperDescendantRowCount > 0 ? ` (${result.deeperDescendantRowCount} row(s) do sit on descendants at depth 2 or deeper.)` : ""}`
          : availability.status === "skipped"
            ? `the last derived pass SKIPPED cross-language evidence (${availability.reason ?? "no reason recorded"}), so this empty result describes an earlier run and is UNVERIFIED.`
            : result.deeperDescendantRowCount > 0
              ? `no stored cross-language rows anywhere in THIS PROJECT's index for ${answerName} or for any of its DIRECT members — but ${result.deeperDescendantRowCount} row(s) sit on descendants at depth 2 or deeper (deeperDescendantRowCount), which are the descendants' edges and are deliberately not cascaded. Absence at this level declared, never guessed; this is not the same as the symbol being unconnected.`
              : `no stored cross-language rows anywhere in THIS PROJECT's index for ${answerName}, for any of its members, or on any deeper descendant — absence declared, never guessed (the cross-language phase ran and recorded its outcome).`
      : null,
    // A stored row exists but none of them were emitted. The previous note claimed
    // the rows "cannot name a language pair" while reporting unpairableRowCount 0 in
    // the same payload — it named the wrong cause and contradicted its own counts.
    // The three exclusions are now reported separately, and the note describes
    // whichever actually fired.
    pairlessRowNote: !declaredAbsent && shownCount === 0
      ? (() => {
          const reasons: string[] = []
          if (result.unpairableRowCount > 0) {
            reasons.push(`${result.unpairableRowCount} cannot name a language pair (an endpoint file with no detected language, or two endpoint languages that are equal) — see unpairableRowCount`)
          }
          if (result.nameOnlyCandidateCount > 0) {
            reasons.push(`${result.nameOnlyCandidateCount} are name-only bindings with no stored call site — a spelling collision, not a resolved edge (nameOnlyCandidateCount)`)
          }
          if (result.excludedAssetRowCount > 0) {
            reasons.push(`${result.excludedAssetRowCount} point into a minified or vendor asset (excludedAssetRowCount)`)
          }
          return reasons.length > 0
            ? `${result.storedRowCount} stored cross-language row(s) matched this name, and none could be reported as a fact: ${reasons.join('; ')}. The rows exist; each exclusion is counted in its own field.`
            : `${result.storedRowCount} stored cross-language row(s) matched this name but none were emitted as facts. The rows exist; see the counts alongside this note.`
        })()
      : null,
    // The symbol is silent and its members are not. A caller reading only
    // declaredAbsent would otherwise assume the symbol itself is the connected one.
    silentItselfButNotItsMembers: ownShown.length === 0 && memberShown.length > 0,
  }, null, 2))
}
