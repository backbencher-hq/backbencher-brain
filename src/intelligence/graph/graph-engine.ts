// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the one bounded traversal engine behind every relationship
// answer: resolve a name to a stored symbol, walk callers and callees with
// independent fan-out budgets, attribute member relationships to their owner
// class, filter policy/scope rows, and publish a declaration for every bound and
// every filter that touched the answer.
// WHICH TOOL IT SERVES — bb_graph (agent door), bb/graph (editor door),
// bb_analyze's callers/callees/trace modes, bb_impact's and the test tools'
// graph reads, and the architecture-flow adapters.
// WHERE ITS EVIDENCE LIVES — docs/GRAPH_ENGINE.md (options, answer shape, plan
// before/after), validation/tools/bb_graph/**; gates script/verify-graph.ts,
// script/m65/verify-graph-plan.ts, script/m65/verify-graph-blindspots.ts,
// script/m65/verify-edge-kind-scoping.ts, script/m28/verify-union.ts,
// script/m28/verify-surface-parity.ts.
// EDIT TOGETHER WHEN THIS CHANGES — docs/GRAPH_ENGINE.md,
// src/intelligence/contracts.ts (GraphEdge/GraphTraversalResult/options),
// src/mcp/tools/bb_graph/{handler,descriptor}.ts, the gates above.
// CONTRACTS IT MUST NOT BREAK — one stored row emits at most one edge per
// direction with `rowId` set; filters are reported as filters and bounds as
// bounds; a traversal opens the index read-only; every hint is guarded; the row
// sets in this file are pinned by a plan-shape gate and a before/after
// equivalence measurement.
// ─────────────────────────────────────────────────────────────────────────────
import { BrainDatabase } from "../../brain/database"
import { AnalysisExclusions } from "../../ast/analysis-exclusions"
// The bridge plane is a SECOND plane: `brain_bridge_link` + `brain_bridge_fact`,
// never `brain_relationship`. This module only READS it (through the project's
// raw handle) when a caller opts in with `includeBridges: true`.
import { getBridgeLinkCounts } from "../../brain/bridge-links"
import type { ProjectID } from "../../project/schema"
import type { GraphEdge, GraphNode, GraphRootMatch, GraphTraversalOptions, GraphTraversalResult, RootResolutionStep, StoredBridgeLink } from "../contracts"
import { makeProvenance } from "../evidence"
import { deriveCallSiteAddress } from "./line-address"
// GRPH-002: the relationship-kind vocabulary with its stored alias spellings.
// The graph must not keep a second copy of it — bb_cross_language renders
// relationship kinds from this same table, and two tables is how `references`
// stayed invisible for a whole wave (see rich_hover.ts).
import { CANONICAL_RELATIONSHIP_KINDS, canonicalKind } from "../../lsp/rich_hover"
// GRPH-004: the qualified-spelling splitter is the LADDER's own (`Owner.member`
// / `Owner#member` / `Owner::member`), imported rather than re-written — two
// splitters is how two tools come to disagree about what `A.B` means.
import { splitQualifiedSpelling } from "../../lsp/cross_language_hover"

type EdgeMetadata = NonNullable<GraphEdge["metadata"]>

/**
 * Every value of `ASTEngine.RelationshipType`. This list is the DEFAULT filter,
 * and it used to be four of them.
 *
 * The old default was `["calls","instantiates","extends","implements"]`, and it
 * was UNDECLARED — the traversal's `reasons` set reported caps and budgets but
 * not this, so a caller could not tell a filtered answer from a complete one.
 * That is the same failure the note above already forbids in a different
 * guise ("a bound is fine; an undeclared bound is not"), and the number is not
 * small. Measured on 1,200 real Ruby files, 101,017 emitted relationships:
 *
 *     calls        73.6%
 *     contains     10.7%   <- the parent -> member edge
 *     overrides     5.4%
 *     uses          5.0%
 *     references    1.2%
 *     … 22.2% of every emitted relationship was excluded before the query ran.
 *
 * `contains` is the one that does structural damage rather than just thinning:
 * it is the parent -> member edge, so under the old default a traversal from a
 * class could not reach that class's own methods.
 *
 * It also disagreed with the repository's TWO other graph paths, which both
 * return everything when no filter is given — `src/ast/graph.ts`
 * (`relationshipTypes: Object.values(RelationshipType)`) and
 * `visualization-engine.ts` (`!request.relationshipTypes?.length || …`). Three
 * paths, three default policies, and two of them disagreed with each other, so
 * the same question about the same project had two different answers depending
 * on which tool asked. Aligning on "no filter unless asked" makes all three
 * agree, and a caller who wants a subset still passes one.
 *
 * Kept as a literal rather than imported from `ast/engine` to keep this module
 * free of an import cycle, and it must be kept in step with the enum — which is
 * why the value list is spelled out in full instead of a partial subset.
 */
const DEFAULT_REL_TYPES = [
  "calls", "extends", "implements", "uses", "instantiates", "overrides",
  "contains", "references", "imports", "exports",
  // EXTENDED 2026-10-18, and they MUST be appended here in the same change that makes analyzers emit
  // them: this array is the default filter, so an unlisted kind is dropped BEFORE the query runs.
  // The measured size of that mistake is in the block above (22.2% of every emitted relationship on
  // a 1,200-file ruby sample) and it would be exactly 100% for the four new kinds, because they have
  // no other route into a default traversal.
  "decorates", "renders", "mixes_in", "part_of",
]
/**
 * NAMES an ACTIVE caller-supplied type filter, so a filtered traversal is never
 * mistaken for a complete one. The default is NOT named: with the default now
 * covering every type, there is nothing to disclose.
 *
 * This used to feed the reason set through `noteReason`, which set
 * `truncated = true` — so asking for a SUBSET marked the answer truncated, and a
 * consumer that wanted to know whether the answer was complete FOR THE SCOPE IT
 * ASKED FOR could not tell a filter from a bound (measured
 * `relationshipTypes:["calls"]` → 7 edges with `truncated: true, reason="relationshipTypes:calls"`,
 * and `["implements"]` → 0 edges with `truncated: true`, an empty subset
 * announced as a clipped answer). A filter is a REQUEST; a bound is a LIMIT.
 * They now travel in separate fields: this string names the request, and
 * `truncated`/`truncationReasons` keep describing bounds only.
 */
function relationshipFilterReason(relTypes: string[]): string {
  return `relationshipTypes:${[...relTypes].sort().join("|")}`
}

const DEFAULT_MAX_DEPTH = 5
const DEFAULT_BUDGET = 50

/**
 * Wall-clock budget for one walk, in milliseconds. **DISABLED by default (0).**
 *
 * WHY A CLOCK BOUND EXISTED AT ALL. The other bounds on a traversal are in
 * NODES, and a node is not a unit of work. Measured on backbencher-brain/src
 * (7,196 symbols, 40,557 relationships): the caller query for `push` matches
 * 2,436 stored rows, and the `ORDER BY f.relative_path, r.line_number, r.id`
 * that makes the answer reproducible costs 85.8 ms of the 87.8 ms —
 * a 43x multiplier over the same query without it. SQLite sorts BEFORE
 * applying the LIMIT, so the per-query `edgeLimit` of 200 does not bound it.
 * At a 50-node budget that is ~4.4 s for one symbol, and the recursion
 * multiplies it: measured `bb_analyze mode=callers target=push` at 417 ms on a
 * warm cache and over 25 s cold, and `mode=trace target=push` at 613 SECONDS.
 * A 2,000 ms default was added for that, and it stopped those walks.
 *
 * WHY IT IS OFF BY DEFAULT. Measured on this repository's
 * own index (5,651 files, 257,991 symbols, 631,139 stored relationships), five
 * identical default calls of `{symbol: "push", direction: "both", maxDepth: 3}`
 * interleaved with the same call at `timeBudgetMs: 0`, so the two arms shared
 * one cache state:
 *
 *     budget 2000  ->  200 / 200 / 200 / 200 / 509 edges, 2,489-16,635 ms,
 *                      `timeBudgetExhausted: true` on 4 of the 5 runs
 *     budget 0     ->  509 / 509 / 509 edges, byte-identical edge shapes,
 *                      2,854-4,755 ms
 *
 * The bound bought no latency and cost most of the answer. A statement already
 * in flight cannot be interrupted (SQLite would have to be), so the runs that
 * hit the deadline spent MORE wall time than the complete walk did while
 * returning 39% of its edges — and which of the two answers a caller received
 * was decided by the clock, not by the data. The 4-of-5 sample is not a tail
 * case either: `walk-time-budget-exhausted` is what the DEFAULT asked for on
 * the busiest symbol of a real index.
 *
 * Every remaining bound here is a function of the DATA — the per-query site
 * limit, the fan-out budget, the whole-answer cap, the depth — so its answer is
 * reproducible: two identical questions on an unchanged index agree exactly.
 * That is the default contract now. A caller who wants a wall-clock ceiling
 * passes `timeBudgetMs` and accepts a SAMPLE of the set: the walk then stops
 * between statements, `timeBudgetExhausted: true` and
 * `truncationReason: "walk-time-budget-exhausted"` say so, and every surface
 * that sets one (bb_analyze's call-graph modes; bb_impact's own counting-walk
 * ceiling) names it in its own published docs rather than inheriting it from
 * here.
 */
const DEFAULT_WALK_TIME_BUDGET_MS = 0

/**
 * Which relationship kinds survive a cap first, and why.
 *
 * The cap's ORDER BY used to be `fileRel, lineNumber, rowId` — stable, but
 * indifferent to KIND. When DEFAULT_REL_TYPES was four kinds that did not
 * matter; now that it is all ten it does, because every kind competes for the
 * same slots and the survivor set becomes a function of the target's file
 * rather than of the graph. Measured on lodash's `baseConvert`:
 *
 *     relationshipTypes: ["calls"]  ->  99 edges, all calls
 *     default (all ten kinds)       -> 230 edges, of which 71 are calls
 *
 * Asking for more returned fewer calls. That is the wrong direction for a tool
 * whose question is "what depends on this", and it was invisible: the payload
 * said nothing about which kinds had lost.
 *
 * The order below is a statement about what an edge MEANS, not about
 * importance. `calls`, `instantiates`, `extends`, `implements` and `overrides`
 * are dependencies between two symbols. `contains` is membership, `uses` and
 * `references` are lexical, `imports` and `exports` are module-level. When a
 * bound forces a choice, it should fall on the dependency side.
 *
 * KINDS NOT LISTED sort last but are still returned — this is a cap ordering,
 * not a filter. `relTypes` is what filters; nothing here hides anything.
 *
 * The prefix keeps the order a strict TOTAL order (kind, then file, then line,
 * then rowId), so two identical questions still produce identical answers.
 */
const EDGE_KIND_PRIORITY: Record<string, number> = {
  // RENUMBERED 2026-10-18 to make room for the four extended kinds. The RELATIVE order of the ten is
  // unchanged (calls < instantiates < extends < implements < overrides < uses < references < imports
  // < exports < contains) — only the gaps are new, so no existing answer's ordering moves except
  // where an extended kind is now in front of an old one (which is the point). The new kinds carry a
  // dependency meaning and sit with the dependencies: `mixes_in` and `renders` compose a supertype /
  // component (dependency), `decorates` applies a decorator to a declaration (dependency on the
  // decorator), `part_of` is a compilation-unit inclusion (module-level, weakest for a traversal).
  calls: 0,
  instantiates: 2,
  extends: 4,
  implements: 6,
  mixes_in: 7,
  renders: 8,
  overrides: 10,
  decorates: 11,
  uses: 12,
  references: 14,
  imports: 16,
  exports: 18,
  contains: 20,
  part_of: 22,
}
const UNRANKED_KIND_ORDER = 100

/**
 * The rank expression, PROJECTED under the alias `kindRank`.
 *
 * It has to be projected rather than written inline in the ORDER BY. The
 * callee query is a compound select (`... UNION ALL ...`), and for those SQLite
 * restricts ORDER BY to output column names, integer literals and parameters —
 * an arbitrary expression is refused outright, with
 * "1st ORDER BY term does not match any column in the result set". The caller
 * query is a simple select and would have taken it inline, but both project it
 * so there is one ordering expression in the module rather than two.
 */
const KIND_RANK_SQL =
  // `r.relationship_type`, not `relType`: the CASE is evaluated against the
  // FROM tables, and an output alias is not in scope there. Inside a compound
  // select that is a hard error — "no such column: relType" — which the corpus
  // suite found before any reasoning about it would have.
  "CASE r.relationship_type " +
  Object.entries(EDGE_KIND_PRIORITY)
    .map(([kind, rank]) => `WHEN '${kind}' THEN ${rank}`)
    .join(" ") +
  ` ELSE ${UNRANKED_KIND_ORDER} END AS kindRank `

/**
 * The per-symbol site limit for one edge query.
 *
 * This bound always existed (a bare `LIMIT 200`), but it was INVISIBLE: a symbol
 * with 3,437 call sites answered 200 rows with `truncated: false`, so a caller
 * could not tell a complete answer from a 6% sample. A bound is fine; an
 * undeclared bound is not. When this limit is reached the traversal now declares
 * truncation, names the limit, and reports the true total whenever it is
 * computable (the root symbol's own site count) — never a floor presented as a
 * total. Overridable up to MAX_EDGE_QUERY_LIMIT so a caller can ask for more
 * instead of guessing.
 */
const DEFAULT_EDGE_QUERY_LIMIT = 200
const MAX_EDGE_QUERY_LIMIT = 5000

/**
 * GRPH-007 — how many same-named copies the cross-copy count will measure.
 *
 * The count is the denominator that makes a single copy's total readable
 * ("242 of 397"), so it must be taken for EVERY copy or declared a floor. One
 * copy per query at ~0.02–5.6 ms means 222 copies (`dispose` on the SampleApp
 * index) cost well under a second, but names exist with thousands of copies and
 * the highest-stakes read surface must not become unbounded because a name is
 * common. Measured on that index: `title` names 7,839 symbols. 500 keeps the
 * count under a second on the reference hardware while covering every copy of
 * a name that is plausibly one concept; past it the answer says the total is a
 * floor (`copiesMeasuredCapped`) rather than reporting a short number as
 * complete.
 */
const MAX_CROSS_COPY_MEASUREMENTS = 500

/**
 * The bound on the SIZE OF THE ANSWER, as distinct from the bound on one query.
 *
 * `edgeLimit` bounds a single edge query and the fan-out budgets bound how many
 * symbols are expanded, but nothing bounded their PRODUCT — so the nominal
 * ceiling was 50 x 200 x 2 = 20,000 edges, and a caller asking "who calls
 * unwrap" at the default depth could be handed half a megabyte with nothing in
 * the payload to predict it. Measured: ripgrep's `unwrap` returns 206 edges at
 * depth 1, 454 at depth 3 and 702 at depth 5 — 228 KiB, 504 KiB and 770 KiB
 * rendered.
 *
 * Both existing bounds are declared, so this was never a silent lie; but a
 * declared pair whose product is unbounded is not a bound, and the reader has to
 * do the multiplication themselves to find that out.
 *
 * The default sits comfortably above what an ordinary question produces (about
 * 450 edges for a hub symbol at the default depth) and stops the explosion. A
 * caller who wants more asks for more.
 */
const DEFAULT_MAX_TOTAL_EDGES = 1000
const MAX_TOTAL_EDGES = 5000
/** Ceiling for the declared-total counting scan: past this the total is a
 *  declared lower bound rather than a silent one. Only reached when a cap was
 *  hit, so the normal path pays nothing. */
const MAX_TOTAL_COUNT_SCAN = 50_000

type SymbolRow = {
  id: string
  name: string
  symbolType: string
  line: number
  lineEnd: number
  relativePath: string
  filePath: string
  language: string
  complexity: number
}

type EdgeRow = {
  rowId: string
  lineNumber: number | null
  relType: string
  confidence: number
  isCrossLang: number | null
  bridge: string | null
  meta: string | null
  symId: string | null
  symName: string | null
  line: number | null
  lineEnd: number | null
  complexity: number | null
  symType: string | null
  fileRel: string | null
  filePath: string | null
  fileLang: string | null
  srcFileRel: string | null
  extName: string | null
  /** WHY the target may claim this identity — the stored resolution basis ("symbol" | "external" |
   *  "unresolved"). See schema-ddl.ensureRelationshipTargetBasisColumn. */
  targetBasis: string | null
  /** The endpoint the OWNER CASCADE matched, not the symbol being traced.
   *  Equal to the traced symbol ⇒ the stored row names it exactly; different
   *  ⇒ the row names one of its members and the edge is attributed to the
   *  owner. This is the only way a reader can undo the cascade, and it was
   *  unrecoverable before: the `IN (cascade)` filter discarded it in SQL. */
  matchedId: string | null
  matchedName: string | null
  matchedFile: string | null
}

/** The owner-cascade: a relationship whose stored target is any member of a
 *  class/struct/etc. (e.g. a call to a method) is attributed to the whole
 *  owner family — the edge is emitted toward the OWNER symbol, not just the
 *  exact member. Evidence: `cleanup --calls--> file_already_gone?` (a real
 *  brain_relationship row) is reported as `cleanup → Cleaner`.
 *
 *  This is deliberate class-granularity attribution: every emitted edge still
 *  traces to a real stored row (rowId), and the member-level target is visible
 *  in the edge's callSite/metadata — but it means callers/callees sets at any
 *  depth are a superset of naive exact-target SQL. Tools and docs MUST
 *  disclose this (M48 post-closure accuracy fix; see docs/tools/bb_graph.md). */
/**
 * Compiled-statement cache, keyed on the connection and then on the SQL text.
 *
 * A traversal's SQL depends only on (relationshipTypes, edgeLimit) — the traced
 * symbol, the project, the cascade bounds and the cap are all BOUND, never
 * interpolated — so every symbol in a walk re-compiles a byte-identical
 * statement. Measured on the pinned tree: 84–132 compilations per call across
 * only 11–12 distinct statements, the busiest text compiled 52 times per call
 * (the fixture corpus (`bb_graph/suites/27-statement-cost.ts`)).
 *
 * Keyed on the connection so that a closed database and its statements are
 * collected together, and so a pooled replacement never inherits a dead
 * statement. Safe to share because every call site is `prepare(...).all(...)` in
 * one synchronous expression with no `await` in between, so a statement cannot
 * be re-entered on a single event loop.
 */
const STATEMENT_CACHE = new WeakMap<object, Map<string, unknown>>()

function prepared(db: unknown, sql: string): { all: (...params: unknown[]) => unknown[] } {
  let cache = STATEMENT_CACHE.get(db as object)
  if (!cache) {
    cache = new Map()
    STATEMENT_CACHE.set(db as object, cache)
  }
  let statement = cache.get(sql)
  if (!statement) {
    statement = (db as { prepare: (s: string) => unknown }).prepare(sql)
    cache.set(sql, statement)
  }
  return statement as { all: (...params: unknown[]) => unknown[] }
}




/**
 * Whether the connection's schema carries the index the UNRESOLVED arm is pinned
 * to, and the clause to use.
 *
 * WHY THE PIN EXISTS (measured 2026-10-08, owner's real 201-file index).
 * The callee query is a UNION ALL of a resolved arm and an UNRESOLVED/external
 * arm. The external arm's predicate ends `AND r.target_symbol_id IS NULL AND
 * r.target_external IS NOT NULL`, and `target_symbol_id IS NULL` CANNOT use an
 * index seek — a seek on `target_symbol_id = ?` never matches NULL. So SQLite
 * fell back to using `brain_rel_proj_type_target_idx` on its
 * (project_id, relationship_type) prefix and RANGE-SCANNING `target_symbol_id`
 * once per relationship type. Measured on one visited symbol: 17,193 external
 * rows out of 58,324, and 10 types, re-scanned for every node the walk visits.
 *
 * The arm joins the cascade on `casc.id = r.source_symbol_id`, so it wants a
 * SOURCE-side seek. Given one, it runs in 2.5 ms instead of 197 ms (79.7x), and
 * the full two-arm statement in 5.2 ms instead of 161 ms (30.7x) — with a
 * byte-identical row set. Pinned, the plan is
 * `SCAN casc` then `SEARCH r USING brain_rel_proj_source_idx
 * (project_id=? AND source_symbol_id=?)`.
 *
 * WHY IT IS GUARDED. `INDEXED BY` naming an index that does not exist is a
 * PREPARE-TIME error, not a slow query: one older index file, or a connection to
 * a database mid-migration, would take the whole call-hierarchy and graph surface
 * down instead of degrading. So the hint is applied only when the index is
 * actually present on this connection, and the query is unchanged when it is not.
 * The absence is measured once per connection, not per query.
 */
const EXTERNAL_ARM_SOURCE_INDEX = "brain_rel_proj_source_idx"
/** The composite first: the owner range query always carries `project_id`, and
 *  an index whose leading column is the project lets the range be seeked inside
 *  one project instead of filtered after the fact. The owner-only index is the
 *  fallback for an index built before the composite existed; a database with
 *  neither gets the unhinted (correct, slower) range JOIN. */
const OWNER_RANGE_INDEXES = ["brain_symbol_project_owner_idx", "brain_symbol_owner_idx"] as const
const SYMBOL_NAME_INDEX = "brain_sym_proj_name_idx"

/**
 * One index hint, gated on the index actually existing on this connection.
 *
 * A hint is a structural promise to the planner: it must SEEK the index, so a
 * predicate the index cannot answer turns into a full index scan. That is why
 * each hint below is attached to the one predicate it was measured for and no
 * other. `INDEXED BY` naming a missing index is a PREPARE-TIME error — one
 * older index file, or a connection to a database mid-migration, would take
 * the whole call-hierarchy and graph surface down instead of degrading — so
 * presence is probed once per connection and the query is unchanged when the
 * index is absent.
 */
const indexPresence = new WeakMap<object, Map<string, boolean>>()

function indexedBy(raw: unknown, indexName: string): string {
  if (raw === null || typeof raw !== "object") return ""
  const db = raw as { prepare?: (s: string) => { all: (...a: unknown[]) => unknown[] } }
  if (typeof db.prepare !== "function") return ""
  let presence = indexPresence.get(db as object)
  if (presence === undefined) {
    presence = new Map()
    indexPresence.set(db as object, presence)
  }
  let present = presence.get(indexName)
  if (present === undefined) {
    present = false
    try {
      const rows = db
        .prepare("SELECT 1 AS present FROM sqlite_master WHERE type = 'index' AND name = ?")
        .all(indexName)
      present = rows.length > 0
    } catch {
      present = false // a schema we cannot interrogate gets the unhinted query
    }
    presence.set(indexName, present)
  }
  return present ? ` INDEXED BY ${indexName}` : ""
}

/** The unresolved arm joins the cascade on the SOURCE side and its predicate
 *  ends `target_symbol_id IS NULL`, which no target seek can answer; the source
 *  index is the only seek available to it. See the block comment above. */
function externalArmIndexClause(raw: unknown): string {
  return indexedBy(raw, EXTERNAL_ARM_SOURCE_INDEX)
}

function cascadeBounds(symbolId: string): { prefix: string; upper: string } {
  const prefix = symbolId.includes(":") ? symbolId.slice(0, symbolId.lastIndexOf(":") + 1) : ""
  return { prefix, upper: prefix + ";" }
}

/**
 * Rows that NAME this symbol (or one of its owner-cascade members) but cannot be
 * traversed in either direction, per direction — the JOIN's blind spot, counted.
 *
 * Zero is a measurement; `null` is the absence of one. A count that could not be
 * taken must not publish a zero, because zero is exactly the value a reader
 * interprets as "there are none of these" — the misreading this whole field
 * exists to end.
 */
/**
 * The owner cascade as IDS, computed once per traced symbol.
 *
 * A stored relationship that names a member of a class is attributed to the
 * class: the member's `owner_symbol_id` starts with the traced symbol's own
 * `…:<Name>:` prefix, so the member set is the range query below. Measured on
 * the reference index: for a class with six members the range returns exactly
 * those six rows, equal to the count of rows whose owner is that class id.
 *
 * WHY THE IDS ARE FETCHED SEPARATELY. Writing that range INTO each edge query
 * as `JOIN (SELECT ? UNION ALL SELECT m.id …) casc` makes SQLite materialise a
 * co-routine per statement, and on a 310,423-symbol project the planner scans
 * the whole project for it (`SEARCH m USING INDEX brain_symbol_gravity_idx
 * (project_id=?)` — the owner range is not seeked). Measured per statement on
 * the reference index: that materialisation alone costs ~1 s, and one node pays
 * it four to five times (caller arm, callee arm, two unattributed counts).
 * Fetching the ids once — through the owner index when the connection has it —
 * and reusing them as a bounded `IN` list removes the repeated scans while
 * keeping the ROW SET identical: `casc.id` still names the id that matched, so
 * `targetMatch`/`sourceMatch` and `matchedMember` are computed from the same
 * value as before.
 *
 * The list is bounded. Past CASCADE_INLINE_MAX the JOIN form is kept, because
 * an `IN` list that long is a worse plan than the join it would replace, and
 * the SIZE OF A CLASS must never change the answer.
 */
const CASCADE_INLINE_MAX = 400

function ownerRangeSeek(db: unknown): string {
  for (const index of OWNER_RANGE_INDEXES) {
    const hint = indexedBy(db, index)
    if (hint) return hint
  }
  return ""
}

function cascadeIds(db: unknown, projectId: string, symbolId: string): string[] | null {
  try {
    const { prefix, upper } = cascadeBounds(symbolId)
    const ownerSeek = ownerRangeSeek(db)
    const rows = prepared(
      db,
      `SELECT ? AS id UNION ALL SELECT m.id FROM brain_symbol m${ownerSeek} WHERE m.owner_symbol_id >= ? AND m.owner_symbol_id < ? AND m.project_id = ? LIMIT ?`,
    ).all(symbolId, prefix, upper, projectId, CASCADE_INLINE_MAX + 1) as Array<{ id: string }>
    if (rows.length > CASCADE_INLINE_MAX) return null
    return rows.map((row) => row.id)
  } catch {
    return null
  }
}

/** One JOIN clause over an explicit id list, plus its parameters. `casc.id` is
 *  the id that matched, exactly as the range form's `casc.id` was. */
function cascadeInlineJoin(ids: string[], column: "target_symbol_id" | "source_symbol_id"): { sql: string; params: string[] } {
  const arms = ids.map(() => "SELECT ? AS id").join(" UNION ALL ")
  return { sql: `JOIN (${arms}) casc ON casc.id = r.${column}`, params: ids }
}

/** The cascade JOIN for one traced symbol, from the per-traversal cache, with
 *  the range form as the bounded fallback. */
function cascadeJoinFor(
  db: unknown,
  projectId: string,
  symbolId: string,
  column: "target_symbol_id" | "source_symbol_id",
  cache: Map<string, string[] | null>,
): { sql: string; params: unknown[] } {
  if (!cache.has(symbolId)) cache.set(symbolId, cascadeIds(db, projectId, symbolId))
  const ids = cache.get(symbolId)
  if (ids !== null && ids !== undefined) return cascadeInlineJoin(ids, column)
  const { prefix, upper } = cascadeBounds(symbolId)
  return {
    sql: `JOIN (SELECT ? AS id UNION ALL SELECT m.id FROM brain_symbol m WHERE m.owner_symbol_id >= ? AND m.owner_symbol_id < ? AND m.project_id = ?) casc ON casc.id = r.${column}`,
    params: [symbolId, prefix, upper, projectId],
  }
}

/**
 * GRPH-007 — what the OTHER copies of the requested name hold.
 *
 * The answer's edge sets describe ONE stored symbol. When the name is stored N
 * times, those sets are that copy's dependents and NOT the name's dependents;
 * measured on the SampleApp index, `dispose` is 222 stored symbols and the
 * picked copy accounted for 242 of the 397 `calls` rows that target some
 * `dispose`. Without this measurement the answer's total is a number of unknown
 * scope, and scope is exactly what a reader is assumed to know.
 *
 * WHAT THIS IS NOT: a union. Copies are separate declarations in separate
 * files; `dispose` in a Flutter widget and `dispose` in a service have nothing
 * to do with each other, and summing them into one edge set would present a
 * symbol that does not exist. This is a COUNT so the answer's own number can be
 * read against the name's population — "242 of 397", never "these 397 things
 * depend on dispose".
 *
 * Every number here is counted over the SAME `relTypes` this traversal searched
 * and over DEPTH-0 rows only (direct children of each copy), which is what makes
 * it comparable to the same traversal's `totalCallers` for the picked copy.
 * Comparing a bounded edge set with a raw store count would compare an answer
 * with a store, so `pickedCallers` re-measures the picked copy with THIS
 * function's own rule and the caller publishes both, letting a reader see the
 * two bases instead of one number wearing two meanings.
 *
 * Cost is one query per measured copy (index seek on the pattern covering index,
 * measured 5.6 ms for the aggregate over 222 copies on a 3.4 GB index). The
 * copy list is bounded by MAX_CROSS_COPY_MEASUREMENTS and a cap is DECLARED
 * (`copiesMeasuredCapped`), because a short count read as a total is the same
 * class of lie this row exists to remove.
 */
function countCrossCopyRows(
  db: unknown,
  projectId: string,
  name: string,
  rootId: string,
  relTypes: string[],
  nameMatches: number,
): {
  nameMatches: number
  copiesMeasured: number
  copiesMeasuredCapped: boolean
  callersAcrossCopies: number
  pickedCallers: number
  pickedRank: number | null
} {
  const uncappedShape = {
    nameMatches,
    copiesMeasured: 0,
    copiesMeasuredCapped: false,
    callersAcrossCopies: 0,
    pickedCallers: 0,
    pickedRank: null,
  }
  try {
    const relPlaceholders = relTypes.map(() => "?").join(",")
    const copyRows = prepared(
      db,
      `SELECT s.id AS id FROM brain_symbol s
        WHERE s.project_id = ? AND s.name = ?
        ORDER BY s.id ASC LIMIT ?`,
    ).all(projectId, name, MAX_CROSS_COPY_MEASUREMENTS + 1) as Array<{ id: string }>
    const capped = copyRows.length > MAX_CROSS_COPY_MEASUREMENTS
    const copies = capped ? copyRows.slice(0, MAX_CROSS_COPY_MEASUREMENTS) : copyRows
    // One statement with a parameter per copy, so the count is a single scan of
    // the relationship index rather than N round trips. `IN (…)` over an id list
    // already in hand: the kings of this table are (project_id,
    // relationship_type, target_symbol_id), so this is a covering-index seek.
    const countStmt = prepared(
      db,
      `SELECT r.target_symbol_id AS id, COUNT(*) AS c FROM brain_relationship r
        WHERE r.project_id = ? AND r.relationship_type IN (${relPlaceholders})
          AND r.target_symbol_id IN (${copies.map(() => "?").join(",")})
        GROUP BY r.target_symbol_id`,
    )
    const counted = countStmt.all(projectId, ...relTypes, ...copies.map((c) => c.id)) as Array<{
      id: string
      c: number
    }>
    const byId = new Map<string, number>()
    for (const row of counted) byId.set(row.id, Number(row.c ?? 0))
    let across = 0
    for (const copy of copies) across += byId.get(copy.id) ?? 0
    const picked = byId.get(rootId) ?? 0
    // Rank the picked copy among the measured copies by that same count; a
    // reader who asked for the busiest `dispose` and got rank 14 can see it.
    let rank: number | null = null
    if (copies.length > 1) {
      rank = 1
      for (const copy of copies) {
        if (copy.id === rootId) continue
        if ((byId.get(copy.id) ?? 0) > picked) rank++
      }
    }
    return {
      nameMatches,
      copiesMeasured: copies.length,
      copiesMeasuredCapped: capped,
      callersAcrossCopies: across,
      pickedCallers: picked,
      pickedRank: rank,
    }
  } catch {
    // A declaration that could not be taken is DECLARED as zero measured copies
    // rather than reported with invented numbers; the caller's provenance adds
    // the caveat so an empty cross-copy block is never read as "no other copies".
    return uncappedShape
  }
}

function countUnattributedRows(
  db: unknown,
  projectId: string,
  rootId: string,
  relTypes: string[],
  cascadeCache: Map<string, string[] | null>,
): { callers: number; callees: number; maxConfidence: number | null; note: string | null } | null {
  try {
    const relPlaceholders = relTypes.map(() => "?").join(",")
    // Caller side: the row TARGETS the symbol (or a cascade member) and its
    // SOURCE did not resolve — the `JOIN brain_symbol ON s.id = r.source_symbol_id`
    // in the caller query has nothing to attach it to.
    const callersJoin = cascadeJoinFor(db, projectId, rootId, "target_symbol_id", cascadeCache)
    const callersRow = prepared(
      db,
      `SELECT COUNT(*) AS c FROM brain_relationship r
        ${callersJoin.sql}
       WHERE r.project_id = ? AND r.relationship_type IN (${relPlaceholders})
         AND r.source_symbol_id IS NULL`,
    ).all(...(callersJoin.params as any[]), projectId, ...relTypes)[0] as any
    // Callee side: the row is SOURCED from the symbol (or a cascade member) and
    // its target is NULL with no name either — a named unresolved target is
    // already visible as an `ext:<name>` node, this is the unnamed remainder.
    const calleesJoin = cascadeJoinFor(db, projectId, rootId, "source_symbol_id", cascadeCache)
    const calleesRow = prepared(
      db,
      `SELECT COUNT(*) AS c FROM brain_relationship r
        ${calleesJoin.sql}
       WHERE r.project_id = ? AND r.relationship_type IN (${relPlaceholders})
         AND r.source_symbol_id IS NOT NULL AND r.target_symbol_id IS NULL AND r.target_external IS NULL`,
    ).all(...(calleesJoin.params as any[]), projectId, ...relTypes)[0] as any
    // ── K11: AN UNATTACHED ROW'S CONFIDENCE IS STILL PUBLISHED SOMEWHERE ────────
    //
    // The two counts above say how many rows could not be attached, but nothing said what
    // those rows CLAIM. That omission is the K11 defect at scale: measured on this index,
    // **505,448 of 536,417 unresolved-target edges (94.2%) carry confidence >= 0.9**, because
    // `confidence` is set by the ANALYZER when it reads a call site — it describes the
    // syntactic evidence for the edge, not whether the edge was later bound. A `--changed`
    // run that nulls a target leaves the old 0.9 in place, so a caller reading confidence
    // sees "90% sure" on a row that points at nothing.
    //
    // The count alone cannot convey that, so the MAXIMUM confidence among the unattributed
    // rows is reported beside it. A reader who sees `unattributed.callers: 400,
    // maxConfidence: 1.0` knows the number is not "400 weak guesses" — it is 400 rows whose
    // confidence is about a binding that no longer exists.
    const unattributedMax = prepared(
      db,
      `SELECT MAX(r.confidence) AS m FROM brain_relationship r
        ${callersJoin.sql}
       WHERE r.project_id = ? AND r.relationship_type IN (${relPlaceholders})
         AND r.source_symbol_id IS NULL`,
    ).all(...(callersJoin.params as any[]), projectId, ...relTypes)[0] as any
    const maxConfidence =
      unattributedMax?.m === null || unattributedMax?.m === undefined ? null : Number(unattributedMax.m)
    return {
      callers: Number(callersRow?.c ?? 0),
      callees: Number(calleesRow?.c ?? 0),
      maxConfidence,
      note:
        maxConfidence !== null && maxConfidence >= 0.9
          ? `these rows carry confidence up to ${maxConfidence}, but confidence describes the SYNTACTIC evidence for the edge (the analyzer read a call site), NOT whether its endpoints resolved — so a high value here is not a claim that the edge is usable`
          : null,
    }
  } catch {
    return null
  }
}

/** Parse the stored metadata JSON into the declared pass-through shape.
 *  Malformed or foreign metadata degrades to undefined — never throws, never
 *  invents fields (a row with unreadable metadata still renders, tierless). */
function edgeMetadata(meta: string | null): EdgeMetadata | undefined {
  if (!meta) return undefined
  try {
    const parsed = JSON.parse(meta) as Record<string, unknown>
    const out: EdgeMetadata = {}
    if (typeof parsed.callSiteStartIndex === "number" && Number.isSafeInteger(parsed.callSiteStartIndex) && parsed.callSiteStartIndex >= 0) {
      out.callSiteStartIndex = parsed.callSiteStartIndex
    }
    if (parsed.method === "regex") {
      out.method = "regex"
      out.evidenceClass = "inferred"
    } else if (typeof parsed.evidenceClass === "string") out.evidenceClass = parsed.evidenceClass
    // GRPH-006: the STORED binding basis rides with the edge, so the tier
    // derivation the door runs can be the ONE owner's (`classifyTier` reads
    // `bindingBasis` — a "name-only" row is a candidate and floors to
    // `inferred`). Without it here the door cannot pass the input the rule
    // needs and has to derive a DIFFERENT tier from a subset of the same stored
    // row, which is precisely the two-derivations bug (§0.8b). Parsed with the
    // same discipline as every other field: untrusted, never throws.
    if (typeof parsed.bindingBasis === "string") out.bindingBasis = parsed.bindingBasis
    // Pass through the index-computed enrichment fields (the
    // enrichment pass writes them into metadata; the LSP surface only reads
    // what the index stored — no inference here, §12.3). Presence is gated on
    // the `inferredAt` marker the pass always writes.
    if (typeof parsed["inferredAt"] === "number") {
      out.enrichment = { inferredAt: parsed["inferredAt"] as number }
      for (const key of ["role", "pattern", "layerFlow", "criticality", "frequency"] as const) {
        if (typeof parsed[key] === "string") (out.enrichment as Record<string, unknown>)[key] = parsed[key]
      }
      for (const key of ["isTestCode", "isGeneratedCode", "isFrameworkContract", "isDependencyInjection"] as const) {
        if (typeof parsed[key] === "boolean") (out.enrichment as Record<string, unknown>)[key] = parsed[key]
      }
    }
    return Object.keys(out).length > 0 ? out : undefined
  } catch {
    return undefined
  }
}

/**
 * How a stored row came to be an edge of the SYMBOL BEING TRACED.
 *
 *   "exact"          the row names the traced symbol itself
 *   "owner-cascade"  the row names one of its members (a method, a nested
 *                    symbol) and the edge is attributed to the owner
 *
 * The cascade is deliberate and documented, but until this field existed the
 * distinction was DESTROYED inside the SQL (`target_symbol_id IN (cascade)`
 * keeps the row or drops it and says nothing about which), so a reader could
 * not subtract cascade edges to recover the exact set. Measured consequence on
 * cobra: `Command` answers with 184 of 1,078 caller sites, only 24 of which
 * target `Command` itself — and all 184 were indistinguishable.
 */
type CascadeMatch = "exact" | "owner-cascade"

function cascadeMatch(row: EdgeRow, tracedId: string): CascadeMatch {
  return row.matchedId == null || row.matchedId === tracedId ? "exact" : "owner-cascade"
}

/** The member the row actually named, when the cascade (not the trace) matched. */
function matchedMember(row: EdgeRow, tracedId: string): { name: string; file: string } | undefined {
  if (row.matchedId == null || row.matchedId === tracedId) return undefined
  if (!row.matchedName) return undefined
  return { name: row.matchedName, file: row.matchedFile || "" }
}

function nodeFromEdge(row: EdgeRow): GraphNode {
  const external = !row.symId
  return {
    id: row.symId || `ext:${row.extName || "unknown"}`,
    name: row.symName || row.extName || "unknown",
    symbolType: row.symType || (external ? "external" : "symbol"),
    file: row.fileRel || "",
    filePath: row.filePath || "",
    line: row.line || 0,
    lineEnd: row.lineEnd || 0,
    language: row.fileLang || "unknown",
    complexity: row.complexity || 0,
    isExternal: external,
  }
}

/**
 * The bridge plane, read for ONE symbol.
 *
 * A stored `brain_bridge_link` row pairs a define-side fact and a request-side
 * fact. A link TOUCHES a symbol when either fact's `from_name` is the symbol's
 * name, or either fact's `from_file` / `source_file` is the symbol's file —
 * the same union-over-copies rule `bb_cross_language` uses. Nothing is inferred
 * from a shared name: only the stored link rows are returned.
 *
 * `storeReadable: false` means the store carries no bridge tables (older
 * schema) or the statement failed — never a silent empty. The caller declares
 * that as `bridgesIncluded: true` + `bridgeEdgesExcluded.notSearched: false`
 * + `storeReadable: false`, so "searched, none" and "could not read" stay
 * distinct.
 */
type BridgeFactRow = {
  factId: string | null
  fromKind: string | null
  fromName: string | null
  fromFile: string | null
  sourceFile: string | null
  toKind: string | null
  toName: string | null
  toFile: string | null
  witness: string | null
  line: number | null
  certainty: string | null
}
// The graph-facing projection (a `StoredBridgeLink` from the shared contract)
// carrying the two resolved fact rows this module matches symbols against —
// the local rows are a superset of the contract's `{fromKind, …}` endpoint shape.
type BridgeLinkRow = Omit<StoredBridgeLink, "define" | "request"> & {
  define: BridgeFactRow
  request: BridgeFactRow
}
type BridgeSideMatch = { side: "define" | "request"; matchedOn: "from_name" | "from_file" }

function readBridgeLinksForSymbol(
  db: unknown,
  projectId: string,
  symbolName: string,
  symbolFile: string,
): { links: BridgeLinkRow[]; storeReadable: boolean } {
  try {
    const rows = prepared(
      db,
      `SELECT l.id AS linkId, l.mechanism AS mechanism, l.contract_key AS contractKey,
              l.cardinality AS cardinality, l.define_language AS defineLanguage, l.request_language AS requestLanguage,
              df.id AS dfId, df.from_kind AS dfFromKind, df.from_name AS dfFromName, df.from_file AS dfFromFile,
              df.source_file AS dfSourceFile, df.to_kind AS dfToKind, df.to_name AS dfToName, df.to_file AS dfToFile,
              df.witness AS dfWitness, df.line AS dfLine, df.certainty AS dfCertainty,
              rf.id AS rfId, rf.from_kind AS rfFromKind, rf.from_name AS rfFromName, rf.from_file AS rfFromFile,
              rf.source_file AS rfSourceFile, rf.to_kind AS rfToKind, rf.to_name AS rfToName, rf.to_file AS rfToFile,
              rf.witness AS rfWitness, rf.line AS rfLine, rf.certainty AS rfCertainty
         FROM brain_bridge_link l
         LEFT JOIN brain_bridge_fact df ON df.id = l.define_fact_id AND df.project_id = l.project_id
         LEFT JOIN brain_bridge_fact rf ON rf.id = l.request_fact_id AND rf.project_id = l.project_id
        WHERE l.project_id = ?
          AND (
            df.from_name = ? OR rf.from_name = ?
            OR (df.from_file IS NOT NULL AND df.from_file = ?)
            OR (rf.from_file IS NOT NULL AND rf.from_file = ?)
            OR df.source_file = ? OR rf.source_file = ?
          )
        ORDER BY l.mechanism, l.contract_key, l.id`,
    ).all(projectId, symbolName, symbolName, symbolFile, symbolFile, symbolFile, symbolFile) as any[]
    const links: BridgeLinkRow[] = rows.map((r) => ({
      linkId: String(r.linkId),
      mechanism: String(r.mechanism),
      contractKey: r.contractKey ?? null,
      cardinality: String(r.cardinality ?? ""),
      defineLanguage: r.defineLanguage ?? null,
      requestLanguage: r.requestLanguage ?? null,
      defineFactId: String(r.dfId ?? ""),
      requestFactId: String(r.rfId ?? ""),
      define: {
        factId: r.dfId ?? null,
        fromKind: r.dfFromKind ?? null,
        fromName: r.dfFromName ?? null,
        fromFile: r.dfFromFile ?? null,
        sourceFile: r.dfSourceFile ?? null,
        toKind: r.dfToKind ?? null,
        toName: r.dfToName ?? null,
        toFile: r.dfToFile ?? null,
        witness: r.dfWitness ?? null,
        line: r.dfLine ?? null,
        certainty: r.dfCertainty ?? null,
      },
      request: {
        factId: r.rfId ?? null,
        fromKind: r.rfFromKind ?? null,
        fromName: r.rfFromName ?? null,
        fromFile: r.rfFromFile ?? null,
        sourceFile: r.rfSourceFile ?? null,
        toKind: r.rfToKind ?? null,
        toName: r.rfToName ?? null,
        toFile: r.rfToFile ?? null,
        witness: r.rfWitness ?? null,
        line: r.rfLine ?? null,
        certainty: r.rfCertainty ?? null,
      },
    }))
    return { links, storeReadable: true }
  } catch {
    // No bridge tables (older store) or an unreadable statement: report it as
    // not readable, which the summary declares — never as zero links.
    return { links: [], storeReadable: false }
  }
}

/**
 * Resolve a fact endpoint to a stored symbol, or synthesize an EXTERNAL node
 * for a bridge endpoint the store cannot identify (a route path, a native
 * module, a generated file). Never invents a symbol id for one that is absent.
 */
function resolveBridgeEndpointNode(
  db: unknown,
  projectId: string,
  fact: BridgeFactRow | null,
  side: "define" | "request",
  fallbackName: string,
  fallbackFile: string | null,
  /** When the link is a SELF-PAIR (`defineFactId === requestFactId`) the other side
   *  of the hand-off is the fact's TARGET (`to_kind`/`to_name`/`to_file`), not a
   *  second fact. `toFile` names the imported/spawned/generated file the edge
   *  should reach (TS-C5-003). */
  target?: { kind: string | null; name: string | null; file: string | null } | null,
): GraphNode {
  // A self-pair: resolve the TARGET endpoint. Prefer a stored symbol in the target
  // file; otherwise synthesize a file-level node named by the target path. Never
  // resolve the matched fact's own `from_name` (the importer) as its own counterpart.
  if (target && (target.file || target.name)) {
    const tfile = target.file ?? ""
    try {
      if (tfile) {
        const row = (prepared(
          db,
          "SELECT s.id AS id, s.name AS name, s.symbol_type AS symbolType, s.line_start AS line, " +
            "s.line_end AS lineEnd, s.complexity AS complexity, f.relative_path AS file, f.path AS filePath, " +
            "COALESCE(f.language,'unknown') AS language FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id " +
            "WHERE s.project_id = ? AND (f.relative_path = ? OR f.path = ?) " +
            "ORDER BY s.gravity_score DESC, s.id ASC LIMIT 1",
        ).all(projectId, tfile, tfile))[0] as any
        if (row?.id) {
          return {
            id: String(row.id),
            name: String(row.name ?? target.name ?? ""),
            symbolType: String(row.symbolType ?? "symbol"),
            file: String(row.file ?? tfile),
            filePath: String(row.filePath ?? ""),
            line: Number(row.line ?? 0),
            lineEnd: Number(row.lineEnd ?? 0),
            language: String(row.language ?? "unknown"),
            complexity: Number(row.complexity ?? 0),
            isExternal: false,
          }
        }
      }
    } catch {
      // fall through to the external target node
    }
    return {
      id: `bridge:${side}:file:${target.file ?? target.name ?? "unknown"}`,
      name: target.file ?? target.name ?? "unknown",
      symbolType: target.kind ?? "external",
      file: target.file ?? "",
      filePath: target.file ?? "",
      line: fact?.line ?? 0,
      lineEnd: fact?.line ?? 0,
      language: "unknown",
      complexity: 0,
      isExternal: true,
    }
  }
  const name = fact?.fromName ?? fallbackName
  const file = fact?.fromFile ?? fact?.sourceFile ?? fallbackFile ?? ""
  try {
    if (name) {
      const row = (file
        ? prepared(
            db,
            "SELECT s.id AS id, s.name AS name, s.symbol_type AS symbolType, s.line_start AS line, " +
              "s.line_end AS lineEnd, s.complexity AS complexity, f.relative_path AS file, f.path AS filePath, " +
              "COALESCE(f.language,'unknown') AS language FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id " +
              "WHERE s.project_id = ? AND s.name = ? AND (f.relative_path = ? OR f.path = ?) " +
              "ORDER BY s.gravity_score DESC, s.id ASC LIMIT 1",
          ).all(projectId, name, file, file)
        : prepared(
            db,
            "SELECT s.id AS id, s.name AS name, s.symbol_type AS symbolType, s.line_start AS line, " +
              "s.line_end AS lineEnd, s.complexity AS complexity, f.relative_path AS file, f.path AS filePath, " +
              "COALESCE(f.language,'unknown') AS language FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id " +
              "WHERE s.project_id = ? AND s.name = ? ORDER BY s.gravity_score DESC, s.id ASC LIMIT 1",
          ).all(projectId, name))[0] as any
      if (row?.id) {
        return {
          id: String(row.id),
          name: String(row.name ?? name),
          symbolType: String(row.symbolType ?? "symbol"),
          file: String(row.file ?? ""),
          filePath: String(row.filePath ?? ""),
          line: Number(row.line ?? 0),
          lineEnd: Number(row.lineEnd ?? 0),
          language: String(row.language ?? "unknown"),
          complexity: Number(row.complexity ?? 0),
          isExternal: false,
        }
      }
    }
  } catch {
    // fall through to the external node — never throw for a display endpoint
  }
  return {
    id: `bridge:${side}:${fact?.factId ?? name ?? "unknown"}`,
    name: name || "unknown",
    symbolType: "external",
    file,
    filePath: file,
    line: fact?.line ?? 0,
    lineEnd: fact?.line ?? 0,
    language: "unknown",
    complexity: 0,
    isExternal: true,
  }
}

/** Which side(s) of a link a symbol matches, using the stored fact columns only. */
function bridgeSideMatch(link: BridgeLinkRow, symbolName: string, symbolFile: string): BridgeSideMatch | null {
  const matchesFact = (fact: BridgeFactRow | null): "from_name" | "from_file" | null => {
    if (!fact) return null
    if (fact.fromName === symbolName) return "from_name"
    if (symbolFile && (fact.fromFile === symbolFile || fact.sourceFile === symbolFile)) return "from_file"
    return null
  }
  const dm = matchesFact(link.define)
  if (dm) return { side: "define", matchedOn: dm }
  const rm = matchesFact(link.request)
  if (rm) return { side: "request", matchedOn: rm }
  return null
}

// Single bounded, ID-keyed graph traversal engine. Callers and callees each get
// an independent fan-out budget so one direction cannot starve the other.
export async function traverseGraph(
  projectId: ProjectID,
  root: SymbolRow,
  options: GraphTraversalOptions = {},
): Promise<{
  callers: GraphEdge[]
  callees: GraphEdge[]
  nodes: Record<string, GraphNode>
  truncated: boolean
  truncationReason?: string
  /** The same reasons as DATA. `truncationReason` is a
   *  `+`-joined string: parseable, but a reason that itself contains `+` reads
   *  as two, and every consumer that needs the set has to split a string. This
   *  is the list the string was joined from, in insertion order. */
  truncationReasons: string[]
  /** The caller's `relationshipTypes` filter narrowed the QUESTION — a request,
   *  not a bound. Kept OUT of `truncated`, so that boolean
   *  keeps meaning "a declared bound bit" and a consumer can ask the two
   *  questions separately: "is this the whole store?" and "is this the whole of
   *  what I asked for?". `filterReason` names the narrowing; both are absent /
   *  false when the default kind set ran. */
  filterNarrowed: boolean
  filterReason: string | null
  maxDepthReached: number
  /** The depth cap this run enforced. Paired with `maxDepthReached` it is the
   *  only way a reader can tell "the walk finished" from "the walk stopped". */
  maxDepth: number
  /** GRPH-001. The walk met a node it would have expanded but did not, because
   *  that node sits at `maxDepth` — one hop past the depth asked for.
   *
   *  This is a property of the QUESTION, not of the answer: the walk withheld
   *  NO evidence inside the requested scope, so it is not a truncation and does
   *  not set `truncated`. Before this field existed the same condition was
   *  published as `truncationReason: "caller-depth-cap-reached"` — a bound
   *  named while nothing in scope had been cut. Measured: `_onSubmit` callers
   *  returned the SAME 25 edges at maxDepth:2 and maxDepth:3 with
   *  `truncated:true` on both, and `_processPayment` callers answered 2 edges
   *  at maxDepth:1 declaring truncation.
   *
   *  Read it as "raise maxDepth for more", never as "this answer is short". */
  depthCapped: boolean
  /** The wall-clock budget this walk ran under, and whether it stopped on it.
   *  A node is not a unit of work — see DEFAULT_WALK_TIME_BUDGET_MS — so the
   *  time bound is the one that actually bounds a pathological target, and it
   *  is declared on both sides: what it was, and whether it fired. */
  timeBudgetMs: number
  timeBudgetExhausted: boolean
  /** Stored rows the noise policy removed, per direction. See the public
   *  `GraphTraversalResult.noiseFiltered` for why this is not a bound. */
  noiseFiltered: { callers: number; callees: number }
  /** DEPTH 0 ONLY. Stored rows that NAME this symbol — or a member of its owner
   *  cascade — but cannot appear in either direction because the JOIN on the
   *  SOURCE side has nothing to join to (`source_symbol_id IS NULL`): the caller
   *  query's `JOIN brain_symbol s ON s.id = r.source_symbol_id` drops them, and
   *  the callee query's `JOIN (cascade) casc ON casc.id = r.source_symbol_id`
   *  drops them too, so they are invisible BOTH WAYS. Counted here because
   *  nothing else counted them: not truncation, not the noise filter, not
   *  provenance.
   *
   *  Measured on this repository's index (2026-10-14): 69,171 of 631,139 rows
   *  (11.0%) carry no source symbol, 62,698 of them target a stored symbol, and
   *  2,099 symbols answered `callers: []` while the store held incoming rows.
   *  Worked example: `script/m13/harness.ts:rejects:93` had 40 stored `calls`
   *  rows and the tool answered `callers: 3` with
   *  `truncationReason: "caller-depth-cap-reached"` — a reason that points at a
   *  bound while 95% of the stored evidence was dropped by a JOIN. */
  /**
   * Rows that could not be attached to a symbol on the queried side.
   *
   * `maxConfidence` and `note` exist because the counts alone are misleading (K11): the
   * confidence on such a row describes the ANALYZER's evidence for the edge — it read a call
   * site — and says nothing about whether the endpoints resolved. Measured on this index,
   * 94.2% of unresolved-target edges carry confidence >= 0.9, so a bare count of 400 reads as
   * "400 weak guesses" when it is 400 rows whose confidence is about a binding that does not
   * exist.
   */
  unattributed: { callers: number; callees: number; maxConfidence: number | null; note: string | null } | null
  /** Rows the `includeCrossLanguage: false` scope option removed, per direction.
   *  A filter, like `noiseFiltered`, and counted for the same reason: without it
   *  the answer reads as the whole set when it is a subset BY REQUEST. */
  crossLanguageExcluded: { callers: number; callees: number }
  /** The declared per-query site limit in force for this run. */
  edgeLimit: number
  /** The total-edge bound in force for this run, and whether it was reached.
   *  Distinct from `edgeLimit`, which bounds ONE query: this bounds the answer. */
  maxEdges: number
  totalEdgeLimitReached: boolean
  /** How many edge queries hit that limit (a query can hit it at any depth). */
  cappedQueries: number
  /** True site count of the ROOT symbol, counted with the same query and the
   *  same noise filters. Present only when a cap was reached and the count was
   *  computable; `null` means "not counted", never zero. */
  totalCallersIfKnown: number | null
  totalCalleesIfKnown: number | null
  /** The published counts are LOWER BOUNDS. Two bounds produce this, and both
   *  set it: the counting scan hitting `MAX_TOTAL_COUNT_SCAN`, and the per-query
   *  SITE limit (`edgeLimit`) clipping the query the counters are taken from.
   *  The second was missing (W22): `exactCallers` pinned to exactly `edgeLimit`
   *  — measured on `UniversalSymbol` @ `src/ast/engine.ts`, 200 at the default
   *  and 513 at `edgeLimit: 5000`, with `totalCallers` 753 -> 1867 — while this
   *  flag, the one field whose job is to say "a bound fired, these are floors",
   *  stayed false. A site clip at ANY depth makes the counts floors, because
   *  `deeperCallers`/`deeperCallees` are counted from the same clipped rows. */
  totalsAreLowerBounds: boolean
  /** DEPTH 0 ONLY. Caller edges that name the traced symbol exactly, vs. those
   *  the owner cascade attributed to it through one of its members. The cascade
   *  is a declared superset; these make it a REDUCIBLE one.
   *
   *  The depth-0 restriction is load-bearing, not pedantry: an edge found at
   *  depth 2 is exact w.r.t. the symbol traced at depth 2, not w.r.t. the root,
   *  and folding those in here produced a field that was simply wrong — measured
   *  on rake, `exactCallers: 37` against 2 stored rows targeting the root. */
  exactCallers: number
  cascadedCallers: number
  exactCallees: number
  cascadedCallees: number
  /** Edges at depth >= 1: about symbols DISCOVERED by the traversal, not
   *  about the root. exactCallers + cascadedCallers + deeperCallers is
   *  totalCallers. */
  deeperCallers: number
  deeperCallees: number
  /** The invariant above, made true BY CONSTRUCTION rather than promised here
   *  and computed elsewhere. These are the sums of the three counters each,
   *  taken in the loop that emits the edges, so a consumer can rely on the
   *  identity. Before they existed the tool layer filled `totalCallers` from a
   *  post-dedup, post-prune list and the two disagreed in one payload
   *  (`bb_graph` on UniversalSymbol: totalCallers 117 beside exactCallers 200
   *  and deeperCallers 800). */
  totalCallers: number
  totalCallees: number
  /** The fan-out bounds in force (symbols expanded per direction) and whether
   *  each was exhausted. A bound that fires with no declared value is a bound
   *  a reader cannot reason about. */
  callerBudget: number
  calleeBudget: number
  callerBudgetExhausted: boolean
  calleeBudgetExhausted: boolean
  /** Stored rows that appear in the caller list AND the callee list. Each is
   *  one relationship seen from two ends, so the sum of the two totals
   *  overstates the distinct relationship count by exactly this much. */
  edgesInBothDirections: number
  /** Composition of the RETURNED edges by stored relationship kind. Counted
   *  from the emitted edges, so it describes what the caller received after
   *  cascade attribution, overlap and the cap — not what was queried. */
  edgesByType: Record<string, number>
  /** The cap's kind ordering, declared: which kinds survive a bound first.
   *  Only observable when `truncated` is true, but published always so the rule
   *  is not something a reader has to find in the engine's SQL. */
  edgeKindPriority: string[]
  /** The relationship kinds this run ACTUALLY searched — the resolved list,
   *  not a restatement of the default. Measured: the handler's scope echo used
   *  to name four kinds while the answer contained 120 `uses` and 11
   *  `contains` edges, because it carried its own hardcoded copy of a default
   *  that lives in this module and had been widened. A scope field is only
   *  useful if it is true. */
  relationshipTypesUsed: string[]
  /** Stored rows collapsed at the tool layer before becoming
   *  edges — cascadeRepeatsCollapsed: the same rowId re-fetched by a deeper
   *  cascade; spellingVariantsCollapsed: reserved for the site-level
   *  collapse (0 until its identity key is pinned from stored data). */
  dedupedAtToolLayer: {
    cascadeRepeatsCollapsed: number
    spellingVariantsCollapsed: number
  }
  /** OPT-IN BRIDGE PLANE declarations — see `GraphTraversalResult.summary`. */
  bridgesIncluded: boolean
  bridgeEdges: number
  bridgeEdgesExcluded: {
    notSearched: boolean
    noMatchingLink: boolean
    bridgesInStore: number | null
    bridgesNotEmitted: number
    storeReadable: boolean
  }
}> {
  // READ-ONLY OPEN: a graph question must not mutate the index by being asked.
  // The default open runs the additive migrations/healers, which moves the WAL
  // and made every "read" a filesystem write (measured on the reference index:
  // 18.7 s of open time and a moved WAL before the first edge was read).
  const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true })
  // Clamped at BOTH ends, and the lower clamp is the one that matters.
  // `Math.min(options.maxDepth || DEFAULT, 10)` leaves a negative depth intact,
  // and `depth >= maxDepth` is then true at depth 0 — so a caller passing
  // `maxDepth: -1` got zero edges, `truncated: false` and `maxDepthReached: 0`:
  // an empty answer presented as a complete one. bb_graph's own handler rejects
  // `maxDepth < 1` so the tool cannot reach it, but `graphTraversal` is the
  // shared engine behind bb_impact, the test-intelligence suggestions and the
  // LSP graph panel, and a trap that is unreachable from one door is still a
  // trap for the other three.
  const maxDepth = Math.max(1, Math.min(Math.floor(options.maxDepth || DEFAULT_MAX_DEPTH), 10))
  let relTypes: string[] = options.relationshipTypes?.length ? [...options.relationshipTypes] : [...DEFAULT_REL_TYPES]
  // DECLARE the filter, whether it is the caller's or the default. Every other
  // bound this function applies reports itself through `reasons`, and a caller
  // reading a traversal result has no other way to know that a type was excluded
  // before the answer was computed.
  // `callerFiltered` distinguishes "the default kind set ran" from "the caller
  // narrowed the question", and the two must not be confused in the payload.
  const callerFiltered = !!options.relationshipTypes?.length
  // GRPH-002 — a KIND THAT DOES NOT EXIST IS NOT AN EMPTY SET.
  //
  // A caller-supplied kind was passed straight into `WHERE relationship_type IN
  // (?)`, so a name the store never uses matched no row and the answer came back
  // as `totalCallers: 0, totalCallees: 0` with `filterReason:
  // "relationshipTypes:knex"` — i.e. "we searched `knex` and found nothing",
  // when the truth is that `knex` is not a relationship kind at all. The empty
  // answer read as evidence about the graph rather than as a mistake in the
  // question.
  //
  // The check is against the CANONICAL VOCABULARY (`canonicalKind` in
  // rich_hover.ts, which also accepts the stored alias spellings `call`,
  // `inherits`, `import`, `use`, `usage`, `reference`) — NOT against this
  // project's own stored rows. Those are two different questions: "is this a
  // relationship kind?" is a property of the tool, while "does this fixture
  // store one?" is a property of one index, and validating against the latter
  // would refuse a legitimate question on any project that happens not to use
  // that kind yet. Measured: the gate's fixture stores five kinds and does not
  // use `implements`, which is a perfectly valid kind — a store-scoped check
  // refused it.
  //
  // AND THE VALIDATION MUST REACH THE QUERY (GRPH-002 residual). Validating a
  // spelling and then BINDING that spelling are two different acts, and only the
  // first was happening. `canonicalKind` deliberately ACCEPTS the stored alias
  // spellings (`call`, `inherits`, `import`, `use`, `usage`, `reference`) — so
  // `relationshipTypes: ["call"]` passed validation — but the placeholders below
  // bound the RAW string into `WHERE relationship_type IN (?)`, and no analyzer
  // ever stores `call`. The answer was therefore `totalCallers: 0` with
  // `relationshipTypesUsed: ["call"]`: the tool declaring it SEARCHED a kind for
  // which the store has no spelling, so "found nothing" was a property of the
  // request, not of the graph. Measured on a fixture where `["calls"]` answers 1
  // caller: `["call"]` answered 0, `["use"]` answered 0.
  //
  // Canonicalizing here closes it at the boundary the validator already owns:
  // what is validated, what is searched, and what is ECHOED as searched are now
  // one list. Duplicates collapse (`["calls","call"]` is one kind, not two, so a
  // caller cannot inflate the placeholder count) and the ORDER follows the
  // canonical vocabulary so two identical questions produce identical SQL.
  if (callerFiltered) {
    const unknown = relTypes.filter((k) => canonicalKind(k) === null)
    if (unknown.length > 0) {
      throw new Error(
        `relationshipTypes names ${unknown.length === 1 ? "a kind" : "kinds"} that is not a relationship kind: ${unknown.join(", ")}. ` +
          `The kinds are: ${CANONICAL_RELATIONSHIP_KINDS.join(", ")}. ` +
          `This is a refusal rather than an empty answer, because a name that is not a kind would otherwise come back as ` +
          `"searched, nothing found" — a claim about the graph that this call did not establish.`,
      )
    }
    // Alias -> canonical, deduped, in canonical-vocabulary order. A NEW list, so
    // the caller's `options.relationshipTypes` array is never mutated by asking
    // a question (the result carries its own resolved list).
    const canonical = new Set(relTypes.map((k) => canonicalKind(k)))
    const resolvedTypes: string[] = []
    for (const k of CANONICAL_RELATIONSHIP_KINDS) if (canonical.has(k)) resolvedTypes.push(k)
    relTypes = resolvedTypes
  }
  const relPlaceholders = relTypes.map(() => "?").join(",")
  const edgeLimit = Math.max(1, Math.min(Math.floor(options.edgeLimit ?? DEFAULT_EDGE_QUERY_LIMIT), MAX_EDGE_QUERY_LIMIT))
  // HONORED, not raised to `edgeLimit`. This used to be
  // `Math.max(edgeLimit, min(requested, MAX_TOTAL_EDGES))`, so any request below
  // the per-query cap was a silent no-op — while the registry description tells
  // callers to "lower it for a quick shape check". Measured at HEAD:
  // `{symbol:"push", maxEdges:5}` returned 200 edges with `maxEdges: 200` in the
  // summary (the request was answered with a different number, declared, but the
  // caller's own bound was ignored). Now the answer stops at the requested edge
  // budget and says it did: `totalEdgeLimitReached: true`,
  // `truncationReason: "total-edge-limit"`. Cost is unchanged — one bounded
  // `edgeLimit` query per symbol, the same as before — because the bound is
  // enforced by the emit loop, not by the SQL.
  const maxEdges = Math.max(1, Math.min(Math.floor(options.maxEdges ?? DEFAULT_MAX_TOTAL_EDGES), MAX_TOTAL_EDGES))
  // Set once the answer is full, and consulted before every further emit, so the
  // traversal stops rather than continuing to expand symbols whose edges can no
  // longer be returned.
  let totalLimitReached = false

  // The cap orderings, over the projected `kindRank`. The trailing keys make
  // each a strict TOTAL order, which is what makes two identical questions
  // produce identical answers: a cap that returned a different 200 rows per run
  // would make every count in the summary a sample of something arbitrary.
  const CALLER_ORDER = "kindRank, fileRel, lineNumber, rowId"
  const CALLEE_ORDER = "kindRank, fileRel, lineNumber, rowId"

  const nodes: Record<string, GraphNode> = {}
  let truncated = false
  // Every bound that fires contributes its own name — a cap AND a budget
  // are both true at once, so joining them beats letting the last one win.
  const reasons = new Set<string>()
  const noteReason = (reason: string) => {
    reasons.add(reason)
    truncated = true
  }
  // Armed once, at the top of the walk, and read before every descent. The
  // root query itself is not interruptible (SQLite would have to be), so the
  // floor on a single call is one query — measured at 88 ms on the corpus that
  // produced the 613 s figure, and 2 ms on a small one.
  //
  // 0 means NO clock bound, which is the default (D7): the walk then stops only
  // at the data bounds, so its answer is reproducible. `outOfTime()` is false
  // for the whole walk in that case, which is also why the declared-total
  // counting scan below is reachable on a default call.
  const timeBudgetMs = Math.max(0, Math.floor(options.timeBudgetMs ?? DEFAULT_WALK_TIME_BUDGET_MS))
  const deadline = Date.now() + timeBudgetMs
  let timeBudgetExhausted = false
  const outOfTime = (): boolean => timeBudgetMs > 0 && Date.now() >= deadline
  // An ACTIVE filter is a declared subset — but a subset BY REQUEST, which is
  // not a bound, so it gets its OWN field rather than a truncation reason
  // The two ways this could go wrong are both avoided:
  // funnelling it through `noteReason` made `truncated: true` mean "a subset was
  // requested" (so a reader could not ask whether the walk finished), and
  // putting the string in `truncationReason` alone would leave
  // `truncated: false` beside a non-empty reason — two channels disagreeing.
  // `filterNarrowed` + `filterReason` say it once, in the channel that means it.
  const filterReason = callerFiltered ? relationshipFilterReason(relTypes) : null
  let maxDepthReached = 0
  // GRPH-001. TRUE when the walk met a node it WOULD have expanded and did not,
  // because that node sits at `maxDepth` — one hop past the depth that was
  // asked for. It is a property of the QUESTION ("the store is deeper than you
  // asked"), not of the answer's completeness, so it is deliberately NOT a
  // truncation reason: the walk withheld no evidence inside the requested
  // scope. Published beside `maxDepth`/`maxDepthReached` for the same reason
  // `filterNarrowed` sits outside `truncated` — one field to mean one thing.
  let depthCapped = false
  let cappedQueries = 0
  let totalCallersIfKnown: number | null = null
  let totalCalleesIfKnown: number | null = null
  let totalsAreLowerBounds = false

  /** The same noise filters the edge loops apply, so a declared total counts
   *  exactly what a caller WOULD receive if no limit existed. */
  // Rows the noise policy removed, counted per direction.
  //
  // The walk has always dropped vendored/generated/fixture paths and noise
  // symbol names inline with `continue`, and said nothing. The answer then read
  // as complete: measured, `callers` for a symbol in `vendor/` answered
  // `found: true` with 0 caller and 0 callee edges and `truncated: false` —
  // "nobody uses this, and that is the whole set", for a set that was emptied
  // by a policy rather than measured to be empty. `bb_search` already declares
  // this ("scan was cut short (noise-filter) over some candidate rows"); the
  // graph did not.
  //
  // This is deliberately NOT a truncation reason. A bound means the walk stopped
  // early; a filter means it finished and removed rows by policy. Reporting the
  // second as the first would make `truncated` mean two different things, which
  // is the defect this whole review exists to remove.
  let noiseFilteredCallers = 0
  let noiseFilteredCallees = 0
  // Rows the cross-language scope option removed. Same doctrine as the noise
  // counters above: a filter that leaves no number behind lets an answer read as
  // complete when it is not — `includeCrossLanguage: false` on `parseFile`
  // dropped 29 of 270 edges with nothing in the payload saying so (bb_graph
  // The second is counted here instead.
  let crossLangExcludedCallers = 0
  let crossLangExcludedCallees = 0

  const survivesFilters = (row: EdgeRow, name: string | null, includeCrossLanguage: boolean): boolean => {
    if (!name || AnalysisExclusions.isNoiseSymbolName(name)) return false
    if (row.fileRel && AnalysisExclusions.isHardNoisePath(row.fileRel)) return false
    if (includeCrossLanguage === false && row.isCrossLang) return false
    return true
  }
  const includeCrossLanguage = options.includeCrossLanguage !== false

  /** Count what the uncapped query would return, bounded by a scan ceiling. */
  const countSurviving = (sqlWithoutLimit: string, params: unknown[], nameOf: (row: EdgeRow) => string | null): number => {
    let total = 0
    const scanned = prepared(raw, sqlWithoutLimit + " LIMIT ?").all(...params, MAX_TOTAL_COUNT_SCAN) as EdgeRow[]
    for (const row of scanned) {
      if (survivesFilters(row, nameOf(row), includeCrossLanguage)) total++
    }
    if (total >= MAX_TOTAL_COUNT_SCAN) totalsAreLowerBounds = true
    return total
  }

  // The cascade member's name and file, resolved for the rows that SURVIVED the
  // cap rather than joined for every row the cap discarded.
  //
  // Measured: the two joins these replace cost 14,267 ms of a 19,753 ms capped
  // caller query on scala3 — 72% of the statement — and `matchedMember` returns
  // `undefined` for every exact match, so nearly all of that was discarded work.
  // The ids are memoised for the traversal because a member recurs across edges.
  const matchedIdentities = new Map<string, { name: string; file: string }>()
  /**
   * The owner cascade, resolved once per traced symbol for the whole walk.
   *
   * Both arms and both unattributed counts ask the same question about the same
   * symbol ("which ids are this symbol's owner family?"). Answering it inside
   * each statement makes SQLite materialise a co-routine per statement — the
   * plan scans the project's symbols for it — and a node pays that four to five
   * times. One lookup per symbol, reused, is the same row set with one scan.
   * `null` is a MEASURED "too large to inline", not "not computed"; the range
   * JOIN is used for those symbols and the answer is identical either way.
   */
  const cascadeCache = new Map<string, string[] | null>()

  const attachMatchedIdentities = (rows: EdgeRow[], tracedId: string): void => {
    const wanted: string[] = []
    for (const row of rows) {
      const id = row.matchedId
      if (id == null || id === tracedId || matchedIdentities.has(id)) continue
      if (!wanted.includes(id)) wanted.push(id)
    }
    if (wanted.length === 0) return
    // Chunked so a long edge list cannot exceed SQLite's bound-variable limit.
    for (let i = 0; i < wanted.length; i += 400) {
      const chunk = wanted.slice(i, i + 400)
      const got = prepared(
        raw,
        "SELECT s.id AS id, s.name AS name, f.relative_path AS file FROM brain_symbol s LEFT JOIN brain_file f ON f.id = s.file_id WHERE s.id IN (" +
          chunk.map(() => "?").join(",") +
          ")",
      ).all(...chunk) as Array<{ id: string; name: string; file: string | null }>
      for (const g of got) matchedIdentities.set(g.id, { name: g.name, file: g.file || "" })
    }
    for (const row of rows) {
      const id = row.matchedId
      if (id == null) continue
      const hit = matchedIdentities.get(id)
      // An id that is not a symbol leaves the field unset, exactly as the
      // `LEFT JOIN brain_symbol mt` it replaces would have.
      if (hit) {
        row.matchedName = hit.name
        row.matchedFile = hit.file
      }
    }
  }

  const registerNode = (node: GraphNode) => {
    if (!nodes[node.id]) nodes[node.id] = node
  }
  registerNode({
    id: root.id,
    name: root.name,
    symbolType: root.symbolType,
    file: root.relativePath,
    filePath: root.filePath,
    line: root.line,
    lineEnd: root.lineEnd,
    language: root.language,
    complexity: root.complexity,
    isExternal: false,
  })

  // ---- edge dedupe -------------------------------------------------------
  // The owner-cascade re-queries the same stored row once per traced symbol
  // whose cascade contains its target (measured: one rowId emitted at depths
  // [0,2,3] — 72 callers built from 31 rows). One stored row must emit at
  // most ONE edge per direction: the FIRST traversal depth to reach it emits;
  // the edge's `depth` stays truthful to that traversal. The set is shared
  // across all depths of the direction; caps/budgets/limits are unaffected.
  // Same-site spelling rows (`Async` vs `cekernel.Async`) are DISTINCT
  // rowIds, so row-level dedupe cannot see them. They are collapsed by SITE:
  // same relationship type, same source symbol, same resolved target, same
  // file + line + exact offset when the analyzer supplies it. Measured guard (cats-effect, probe-rel-identity): the site
  // key is applied ONLY to rows carrying a real call-site line — the NULL-line
  // groups the store shows (YAML `contains`, 15 distinct keypaths in one
  // group) are genuinely different sites that a NULL line cannot distinguish,
  // so they pass through untouched. Collapses are DECLARED:
  // `summary.dedupedAtToolLayer` reports both counts.
  const emittedCallerRows = new Set<string>()
  const emittedCallerSites = new Set<string>()
  const emittedCalleeRows = new Set<string>()
  const emittedCalleeSites = new Set<string>()
  let collapsedCascadeRepeats = 0
  let collapsedSpellingVariants = 0
  // The owner cascade is a deliberate SUPERSET: a call to `Command.Execute` is
  // reported as an edge of `Command`. Counting the two populations separately
  // is what lets a reader use that superset instead of being drowned by it.
  // Measured on cobra: `Command` returns 184 caller edges of which 24 name the
  // symbol itself — a ratio no per-edge field alone makes obvious.
  //
  // DEPTH 0 ONLY, and that restriction is the whole point. An edge found at
  // depth 2 is exact w.r.t. the symbol traced at depth 2, not w.r.t. the root;
  // rolling those into a root-named total produced a field that was simply
  // wrong (measured: rake's `Application` reported `exactCallers: 37` against 2
  // stored rows targeting `Application`). Edges one hop or more out are about
  // OTHER symbols and are counted as such.
  let exactCallers = 0
  let cascadedCallers = 0
  let exactCallees = 0
  let cascadedCallees = 0
  let deeperCallers = 0
  let deeperCallees = 0
  // Budget exhaustion is a bound like any other, and it used to fire with no
  // number anywhere in the payload. Declared, so a reader who sees
  // `caller-budget-exhausted` can learn what the bound was.
  let callerBudgetExhausted = false
  let calleeBudgetExhausted = false
  // Rows that legitimately appear in BOTH directions. The engine already knew
  // this — it holds one rowId set per direction and re-encounters a row when a
  // deeper cascade reaches it — but never reported it, so `totalCallers +
  // totalCallees` overstated the number of distinct relationships in the
  // answer by exactly this much.
  let edgesInBothDirections = 0

  // ---- callers ----
  const callers: GraphEdge[] = []
  const visitedCallers = new Set<string>()
  let callerBudget = options.callerBudget ?? DEFAULT_BUDGET

  const traceCallers = (symbolId: string, depth: number): void => {
    if (depth >= maxDepth || visitedCallers.has(symbolId)) return
    if (outOfTime()) {
      timeBudgetExhausted = true
      noteReason("walk-time-budget-exhausted")
      return
    }
    visitedCallers.add(symbolId)
    const callerCascade = cascadeJoinFor(raw, projectId, symbolId, "target_symbol_id", cascadeCache)
    const callerSql =
      "SELECT r.id AS rowId, r.line_number AS lineNumber, r.relationship_type AS relType, r.confidence AS confidence, " +
      "r.is_cross_language AS isCrossLang, r.bridge_mechanism AS bridge, r.metadata AS meta, " +
      "s.id AS symId, s.name AS symName, s.line_start AS line, s.line_end AS lineEnd, " +
      "s.complexity AS complexity, s.symbol_type AS symType, " +
      "f.relative_path AS fileRel, f.path AS filePath, f.language AS fileLang, " +
      "f.relative_path AS srcFileRel, NULL AS extName, " +
      "r.target_basis AS targetBasis, " +
      "casc.id AS matchedId, " +
      KIND_RANK_SQL +
      "FROM brain_relationship r " +
      "JOIN brain_symbol s ON s.id = r.source_symbol_id AND s.project_id = r.project_id " +
      "JOIN brain_file f ON f.id = s.file_id " +
      // A JOIN, not `target_symbol_id IN (cascade)`. The IN form filters
      // correctly but discards WHICH id matched, and that is the only thing
      // separating "someone calls Command" from "someone calls
      // Command.Execute, attributed to its owner". The join is over the
      // cascade's own ID LIST (see cascadeJoinFor), so `casc.id` is still the
      // id that matched while the statement no longer re-materialises the
      // owner range.
      callerCascade.sql + " " +
      "WHERE r.project_id = ? AND r.relationship_type IN (" + relPlaceholders + ")"
    const callerParams = [...(callerCascade.params as any[]), projectId, ...relTypes]
    // Deterministic order: a bare LIMIT on an
    // unordered query returned a DIFFERENT 200 rows per run, so two identical
    // questions could disagree. Stable order makes the bound reproducible.
    //
    // The cap is decided by asking for ONE ROW MORE than the limit, not by
    // comparing `rows.length >= edgeLimit` against a `LIMIT edgeLimit` query.
    // Those two are indistinguishable when the true count is exactly the limit:
    // the measured consequence on cobra (IsAdditionalHelpTopicCommand, 12
    // stored caller rows) was `edgeLimit: 12` returning all 12 rows WITH
    // `truncated: true, truncationReason: "caller-site-limit"` — a traversal
    // that dropped nothing declaring that it had dropped something, which is
    // the same class of lie the deterministic-order work existed to remove, one row later.
    // The extra row is never emitted: the first `edgeLimit` rows of a
    // deterministically ordered query are exactly the rows the old query
    // returned, so the visible answer is unchanged for every non-capped call.
    const fetched = prepared(raw, callerSql + " ORDER BY " + CALLER_ORDER + " LIMIT ?").all(
      ...callerParams,
      edgeLimit + 1,
    ) as EdgeRow[]
    const capped = fetched.length > edgeLimit
    const rows = capped ? fetched.slice(0, edgeLimit) : fetched
    attachMatchedIdentities(rows, symbolId)
    if (capped) {
      cappedQueries++
      // W22: a SITE clip makes the published counts FLOORS, and this is the one
      // place that knows it. The flag used to be set only by the counting scan's
      // own ceiling (`countSurviving`), so a query clipped here left
      // `totalsAreLowerBounds: false` beside `exactCallers: edgeLimit`. Set at
      // ANY depth: `deeperCallers` is counted from these same clipped rows.
      totalsAreLowerBounds = true
      noteReason(depth === 0 ? "caller-site-limit" : "caller-site-limit-at-depth")
      // The root's true total is the number an agent actually asks for, and it
      // is countable in one bounded scan. Deeper symbols report the cap itself
      // (cappedQueries) rather than a total nobody could cheaply compute.
      // The declared-total scan is the most expensive
      // remaining work when a cap fires, and it used to start even after the
      // walk was already out of time — spending budget the walk had just
      // declared exhausted. It is now skipped past the deadline and the total is
      // reported as `null`, which the contract already defines as "not counted",
      // never zero. Measured on this repository's index, `push` at depth
      // 3 with a 2,000 ms budget (the default at the time): one cold call spent 22,518 ms and
      // answered 200 edges while four identical calls answered 509 in
      // 1,425-1,725 ms — the un-interruptible work is the query, and this stops
      // the walk from adding a second un-interruptible statement on top of it.
      if (depth === 0 && totalCallersIfKnown === null && !outOfTime()) {
        // Same ordering as the capped query, so the declared total and the
        // returned rows are computed over one list rather than two.
        totalCallersIfKnown = countSurviving(callerSql + " ORDER BY " + CALLER_ORDER, callerParams, (r) => r.symName)
      }
    }

    const children: string[] = []
    for (const row of rows) {
      if (!row.symName || AnalysisExclusions.isNoiseSymbolName(row.symName)) { noiseFilteredCallers++; continue }
      if (row.fileRel && AnalysisExclusions.isHardNoisePath(row.fileRel)) { noiseFilteredCallers++; continue }
      if (options.includeCrossLanguage === false && row.isCrossLang) { crossLangExcludedCallers++; continue }
      // The bound on the WHOLE answer, as distinct from the per-query site
      // limit. Checked BEFORE any bookkeeping for this row, so `emittedCallerRows`
      // means "emitted" and does not claim a row the bound then discarded — the
      // two orderings happen to behave the same today because the loop breaks
      // either way, and "happens to" is not a property worth depending on.
      if (callers.length + callees.length >= maxEdges) {
        totalLimitReached = true
        noteReason("total-edge-limit")
        break
      }
      // One stored row must emit at most one edge per direction —
      // the cascade re-queries it once per traced ancestor (measured depths
      // [0,2,3]). Row-level dedupe is exact: same rowId = same everything.
      if (emittedCallerRows.has(row.rowId)) {
        collapsedCascadeRepeats++
        continue
      }
      emittedCallerRows.add(row.rowId)
      // Same call site + same resolved target,
      // different spelling → one edge, first spelling wins. Line-guarded:
      // a NULL line cannot prove two rows name one site.
      if (row.lineNumber != null && row.lineNumber > 0) {
        // The TARGET identity is the id the stored row matched, not the traced
        // symbol: with the owner cascade, one source line can call two members
        // of the traced class, and keying on the traced symbol made those two
        // rows look like one spelling variant. Measured on a fixture: a caller
        // line calling `m.a()` and `m.b()` answered ONE edge naming `a` with
        // `spellingVariantsCollapsed: 1`.
        const siteKey = `${row.relType}|${row.symId ?? ""}|${row.matchedId ?? symbolId}|${row.srcFileRel ?? ""}|${row.lineNumber}|${edgeMetadata(row.meta)?.callSiteStartIndex ?? ""}`
        if (emittedCallerSites.has(siteKey)) {
          collapsedSpellingVariants++
          continue
        }
        emittedCallerSites.add(siteKey)
      }
      if (depth > 0) deeperCallers++
      else if (cascadeMatch(row, symbolId) === "exact") exactCallers++
      else cascadedCallers++
      const node = nodeFromEdge(row)
      registerNode(node)
      callers.push({
        from: node.id,
        to: symbolId,
        relationshipType: row.relType,
        confidence: row.confidence ?? 0,
        isCrossLanguage: !!row.isCrossLang,
        bridgeMechanism: row.bridge || undefined,
        // The address owner decides what this position
        // IS. A stored line of 0 (the indexer's legacy literal) or NULL is
        // NOT a position — the calling symbol's declaration is only ever a
        // LABELED substitute, never silently presented as the call site.
        callSite: deriveCallSiteAddress({
          storedLine: row.lineNumber,
          file: row.srcFileRel || node.file,
          callerDeclaration: { line: node.line },
        }),
        depth,
        rowId: row.rowId,
        // Whether the stored row names the traced symbol or one of its
        // members. Without it, a class with 180 methods answers every caller
        // question as if all 180 methods were the class.
        targetMatch: cascadeMatch(row, symbolId),
        targetBasis: (row.targetBasis === "symbol" || row.targetBasis === "external" || row.targetBasis === "unresolved") ? row.targetBasis : null,
        matchedMember: matchedMember(row, symbolId),
        metadata: edgeMetadata(row.meta),
      })
      maxDepthReached = Math.max(maxDepthReached, depth)
      if (row.symId) children.push(row.symId)
    }

    for (const childId of children) {
      // Order matters. The VISITED test comes first, because a child that has
      // already been expanded needs no budget; the previous order ended the loop
      // on the first already-visited child it met once the budget ran out.
      if (visitedCallers.has(childId)) continue
      if (callerBudget <= 0) {
        // A bound that fires with nothing left to do is not a truncation. The
        // depth cap below already asks whether work remains; the budget did not,
        // so it declared exhaustion on answers that skipped nothing — the two
        // bounds disagreed about what "exhausted" means, and `truncated: true`
        // was set for a traversal that lost no edges.
        if (children.some((c) => !visitedCallers.has(c))) {
          noteReason("caller-budget-exhausted")
          callerBudgetExhausted = true
        }
        break
      }
      if (depth >= maxDepth - 1) {
        // GRPH-001 — the depth cap is an EXPANSION cap, not a truncation.
        //
        // This branch is reached at `depth = maxDepth - 1`, so every child here
        // sits at depth `maxDepth` — OUTSIDE the depth the caller asked for. The
        // walk therefore withholds nothing that belongs in the answer, and the
        // edge set is the whole set WITHIN the requested depth. Declaring
        // `truncated` from here said the opposite: because `children` is
        // non-empty whenever the cap is in force at all, the reason fired on
        // every bounded answer whose last frontier still had nodes, including
        // answers where the next depth returned the IDENTICAL edge set.
        //
        // Measured on the reference index before this fix: `_onSubmit` callers
        // returned 25 edges at BOTH maxDepth:2 and maxDepth:3 with
        // `truncated:true` both times; `_processPayment` callers returned 2
        // edges at maxDepth:1 with `truncated:true` and `truncationReason`
        // "caller-depth-cap-reached" (sanctioned by the ledger as a false
        // truncation). A bound that cuts only what is out of scope is not a cut.
        //
        // The FACT this branch does establish — "the store continues past the
        // depth you asked for" — is real and must not be deleted with the
        // sentence (§0.8b). It is published in its own channel (`depthCapped`,
        // beside `maxDepth`/`maxDepthReached`), which is the same treatment
        // `filterNarrowed` gets: a property of the QUESTION, not of the answer's
        // completeness. `depthCapped` and `truncated` can never be conflated,
        // because only `truncated` means "evidence inside the requested scope
        // was withheld".
        if (children.some((c) => !visitedCallers.has(c))) depthCapped = true
        break
      }
      callerBudget--
      traceCallers(childId, depth + 1)
    }
  }

  // ---- callees ----
  const callees: GraphEdge[] = []
  const visitedCallees = new Set<string>()
  let calleeBudget = options.calleeBudget ?? DEFAULT_BUDGET

  const traceCallees = (symbolId: string, srcFileRel: string, srcLine: number, depth: number): void => {
    if (depth >= maxDepth || visitedCallees.has(symbolId)) return
    if (outOfTime()) {
      timeBudgetExhausted = true
      noteReason("walk-time-budget-exhausted")
      return
    }
    visitedCallees.add(symbolId)
    const isExternal = symbolId.startsWith("ext:")
    const calleeCascade = isExternal ? null : cascadeJoinFor(raw, projectId, symbolId, "source_symbol_id", cascadeCache)

    const selectCols =
      "SELECT r.id AS rowId, r.line_number AS lineNumber, r.relationship_type AS relType, r.confidence AS confidence, " +
      "r.is_cross_language AS isCrossLang, r.bridge_mechanism AS bridge, r.metadata AS meta, " +
      "s.id AS symId, s.name AS symName, s.line_start AS line, s.line_end AS lineEnd, " +
      "s.complexity AS complexity, s.symbol_type AS symType, " +
      "f.relative_path AS fileRel, f.path AS filePath, f.language AS fileLang, " +
      "src.relative_path AS srcFileRel, r.target_external AS extName, r.target_basis AS targetBasis, " +
      "casc.id AS matchedId, " +
      KIND_RANK_SQL

    // The same shape with the TARGET-symbol columns as literal NULLs.
    //
    // These nine columns describe the resolved target, and in the unresolved arm
    // there is no target — so they are constants. They used to be produced by
    // `LEFT JOIN brain_symbol s ON 0` / `LEFT JOIN brain_file f ON 0`, which
    // keeps the column count right and costs a nested-loop join per row. SQLite
    // cannot flatten a compound whose arm contains a join it cannot eliminate,
    // so the arm lost the `brain_rel_proj_type_target_idx` it was eligible for
    // and read ALL 52,597 relationship rows of the project.
    //
    // Measured on backbencher-brain/src: ONE statement took 24-29 seconds —
    // `bb_analyze mode=callees target=push` did not answer in 30 s, for a
    // symbol with 23 callees, and `mode:callees` on a symbol with 6 callees did
    // not answer either. A wall-clock budget cannot interrupt a single SQL
    // statement, so this was the floor under the whole walk.
    const selectColsUnresolved =
      "SELECT r.id AS rowId, r.line_number AS lineNumber, r.relationship_type AS relType, r.confidence AS confidence, " +
      "r.is_cross_language AS isCrossLang, r.bridge_mechanism AS bridge, r.metadata AS meta, " +
      "NULL AS symId, NULL AS symName, NULL AS line, NULL AS lineEnd, " +
      "NULL AS complexity, NULL AS symType, " +
      "NULL AS fileRel, NULL AS filePath, NULL AS fileLang, " +
      "src.relative_path AS srcFileRel, r.target_external AS extName, r.target_basis AS targetBasis, " +
      "casc.id AS matchedId, " +
      KIND_RANK_SQL

    let rows: EdgeRow[]
    if (isExternal) {
      rows = []
    } else {
      const calleeSql =
        selectCols +
          "FROM brain_relationship r " +
          "JOIN brain_symbol s ON s.id = r.target_symbol_id AND s.project_id = r.project_id " +
          "JOIN brain_file f ON f.id = s.file_id " +
          "LEFT JOIN brain_symbol srcsym ON srcsym.id = r.source_symbol_id " +
          "LEFT JOIN brain_file src ON src.id = srcsym.file_id " +
          calleeCascade!.sql + " " +
          "WHERE r.project_id = ? AND r.relationship_type IN (" + relPlaceholders + ") " +
          "AND r.target_symbol_id IS NOT NULL " +
          "UNION ALL " +
          // The UNRESOLVED arm. `target_symbol_id IS NULL` is the store saying
          // it could not resolve this target, and `target_external` is the NAME
          // it saw — not an identity.
          //
          // This arm used to JOIN brain_symbol back on that name, which turned
          // the admission into a claim. Measured on real corpora, the name it
          // joined on is not even close to unique: vscode fans a single stored
          // row out to 37,876 internal symbols for the name `match`, svelte to
          // 437,570 for `end`. The tool then emitted those as edges — asked
          // about typescript's `pseudoTypeEquivalentToType` it reported 27
          // internal callees, the first of them `isErrorType` in a different
          // file, when the stored row names `getTypeOfSymbol`. No such
          // relationship exists.
          //
          // Three harms, one JOIN: fabricated edges; the 200-row cap consumed
          // entirely by fan-out so real callees never appear (and
          // `calleesIfUncapped` reporting the inflated number); and
          // `children.push` recursing into the arbitrary match, contaminating
          // everything downstream.
          //
          // An unresolved target is therefore reported as the `ext:<name>` node
          // this contract already documents for it. The name is kept — it is
          // the node's name — so nothing is lost; it is simply labelled for
          // what it is.
          selectColsUnresolved +
          "FROM brain_relationship r" + externalArmIndexClause(raw) + " " +
          // No target-symbol join at all: there is no target symbol, so the
          // target columns come from `selectColsUnresolved` as literal NULLs.
          // They used to be `LEFT JOIN … ON 0` against the resolved select
          // list — same columns, one nested-loop join per row, and SQLite could
          // not flatten the arm, so the arm read every relationship row in the
          // project instead of using `brain_rel_proj_type_target_idx`.
          "LEFT JOIN brain_symbol srcsym ON srcsym.id = r.source_symbol_id " +
          "LEFT JOIN brain_file src ON src.id = srcsym.file_id " +
          calleeCascade!.sql + " " +
          "WHERE r.project_id = ? AND r.relationship_type IN (" + relPlaceholders + ") " +
          "AND r.target_symbol_id IS NULL AND r.target_external IS NOT NULL"
      const calleeParams = [
        ...(calleeCascade!.params as any[]), projectId, ...relTypes,
        ...(calleeCascade!.params as any[]), projectId, ...relTypes,
      ]
      const calleeOrder = " ORDER BY " + CALLEE_ORDER
      // Same one-row-over rule as the callers side: `LIMIT edgeLimit` cannot
      // tell "exactly at the limit" from "over it", and a compound query needs
      // the probe row just as much as a simple one.
      const fetched = prepared(raw, calleeSql + calleeOrder + " LIMIT ?").all(...calleeParams, edgeLimit + 1) as EdgeRow[]
      const capped = fetched.length > edgeLimit
      rows = capped ? fetched.slice(0, edgeLimit) : fetched
      attachMatchedIdentities(rows, symbolId)
      if (capped) {
        cappedQueries++
        // W22, the callee side of the same rule: a site clip here makes
        // `exactCallees`/`deeperCallees`/`totalCallees` floors, and the flag
        // must say so. Measured on `main` @
        // `validation/tools/bb_edit/work/probe-matrix.ts`: `exactCallees` 200 at
        // `edgeLimit: 200` against 659 at 5000, with `calleesIfUncapped: 659`
        // beside `totalsAreLowerBounds: false`. Fixing only the caller direction
        // would leave this exact defect one direction over.
        totalsAreLowerBounds = true
        noteReason(depth === 0 ? "callee-site-limit" : "callee-site-limit-at-depth")
        // Same D7 rule as the caller side: past the deadline the walk does not
        // start another un-interruptible counting statement; the total is
        // reported as "not counted" (`null`) rather than paid for after the
        // budget it belongs to has already been spent.
        if (depth === 0 && totalCalleesIfKnown === null && !outOfTime()) {
          totalCalleesIfKnown = countSurviving(calleeSql + calleeOrder, calleeParams, (r) => r.symName || r.extName)
        }
      }
    }

    const children: Array<{ id: string; file: string; line: number }> = []
    for (const row of rows) {
      const targetName = row.symName || row.extName || ""
      if (!targetName || AnalysisExclusions.isNoiseSymbolName(targetName)) { noiseFilteredCallees++; continue }
      if (row.fileRel && AnalysisExclusions.isHardNoisePath(row.fileRel)) { noiseFilteredCallees++; continue }
      if (options.includeCrossLanguage === false && row.isCrossLang) { crossLangExcludedCallees++; continue }
      // Before the dedupe bookkeeping, for the same reason as the callers side:
      // the emitted-row set must describe what was emitted.
      if (callers.length + callees.length >= maxEdges) {
        totalLimitReached = true
        noteReason("total-edge-limit")
        break
      }
      // The same stored row must not emit once per cascade depth.
      if (emittedCalleeRows.has(row.rowId)) {
        collapsedCascadeRepeats++
        continue
      }
      emittedCalleeRows.add(row.rowId)
      // The same-site spelling collapse, as in callers.
      if (row.lineNumber != null && row.lineNumber > 0) {
        // Same rule from the other end: the SOURCE identity is the id the row
        // matched (a member, under the cascade), not the traced owner.
        const calleeKey = `${row.relType}|${row.matchedId ?? symbolId}|${row.symId ?? `ext:${row.extName ?? ""}`}|${row.srcFileRel ?? ""}|${row.lineNumber}|${edgeMetadata(row.meta)?.callSiteStartIndex ?? ""}`
        if (emittedCalleeSites.has(calleeKey)) {
          collapsedSpellingVariants++
          continue
        }
        emittedCalleeSites.add(calleeKey)
      }
      if (depth > 0) deeperCallees++
      else if (cascadeMatch(row, symbolId) === "exact") exactCallees++
      else cascadedCallees++
      const node = nodeFromEdge(row)
      registerNode(node)
      callees.push({
        from: symbolId,
        to: node.id,
        relationshipType: row.relType,
        confidence: row.confidence ?? 0,
        isCrossLanguage: !!row.isCrossLang,
        bridgeMechanism: row.bridge || undefined,
        // Same rule as the callers side — the calling
        // symbol's declaration (srcLine) is a labeled substitute only.
        callSite: deriveCallSiteAddress({
          storedLine: row.lineNumber,
          file: row.srcFileRel || srcFileRel,
          callerDeclaration: { line: srcLine },
        }),
        depth,
        rowId: row.rowId,
        sourceMatch: cascadeMatch(row, symbolId),
        targetBasis: (row.targetBasis === "symbol" || row.targetBasis === "external" || row.targetBasis === "unresolved") ? row.targetBasis : null,
        matchedMember: matchedMember(row, symbolId),
        metadata: edgeMetadata(row.meta),
      })
      maxDepthReached = Math.max(maxDepthReached, depth)
      // Only a real symbol is worth walking into. An `ext:` node has no stored
      // relationships of its own, and `traceCallees` already refuses it; the
      // push existed only so the visited-set could absorb it, and with the
      // name-join gone nothing resolves an external to anything walkable.
      if (row.symId) children.push({ id: row.symId, file: node.file, line: node.line })
    }

    for (const child of children) {
      // Same rule as the callers side: an already-visited child needs no budget,
      // and a bound only counts as a truncation when work is actually left. The
      // depth cap below already asked that question; the budget did not, so the
      // two bounds disagreed about what "exhausted" means.
      if (visitedCallees.has(child.id)) continue
      if (calleeBudget <= 0) {
        if (children.some((c) => !visitedCallees.has(c.id))) {
          noteReason("callee-budget-exhausted")
          calleeBudgetExhausted = true
        }
        break
      }
      if (depth >= maxDepth - 1) {
        // GRPH-001, callee arm — identical reasoning to the caller arm above: a
        // child here is at depth `maxDepth`, outside the scope that was asked
        // for, so the cap removed nothing from the answer. The fact that the
        // store continues past the cap is carried by `depthCapped`.
        if (children.some((c) => !visitedCallees.has(c.id))) depthCapped = true
        break
      }
      calleeBudget--
      traceCallees(child.id, child.file, child.line, depth + 1)
    }
  }

  if (options.direction !== "callees") traceCallers(root.id, 0)
  if (options.direction !== "callers") traceCallees(root.id, root.relativePath, root.line, 0)

  // ── OPT-IN BRIDGE PLANE ────────────────────────────────────────────────────
  //
  // `brain_bridge_link` is a SECOND PLANE, and it is traversed only when the
  // caller asks (`includeBridges: true`). The default call graph stays clean:
  // a bridge is a contract hand-off, never a resolved call, and mixing it into
  // `calls` is exactly the defect the two-plane model exists to prevent.
  //
  // WHEN ON, every symbol the walk visited (the root and every discovered node)
  // is checked for stored links that TOUCH it (either fact's `from_name` is the
  // symbol's name, or its `from_file`/`source_file` is the symbol's file).
  // Each matching link becomes ONE labelled `bridge` edge, counted under
  // `edgesByType.bridge` and `summary.bridgeEdges`; the callers/callees arrays
  // receive it ONLY under the opt-in. The declaration path (`bridgesIncluded`,
  // `bridgeEdgesExcluded`) lets a reader tell "searched, none" from
  // "not searched": `notSearched: true` on the default call.
  let bridgesIncluded = false
  let bridgeStoreReadable = false
  let bridgesInStore: number | null = null
  const emittedBridgeRows = new Set<string>()
  const bridgeEdges: GraphEdge[] = []
  if (options.includeBridges === true) {
    bridgesIncluded = true
    try {
      const counts = getBridgeLinkCounts(raw as any, projectId)
      bridgeStoreReadable = counts.storeReadable
      bridgesInStore = counts.storeReadable ? counts.total : null
    } catch {
      bridgeStoreReadable = false
      bridgesInStore = null
    }
    // Visited symbols, from the one node registry the walk already fills — the
    // root plus everything the traversal discovered (external nodes cannot have
    // stored links, so they are skipped below by their `bridge:`/`ext:` id).
    for (const node of Object.values(nodes)) {
      if (node.isExternal) continue
      if (!node.name || !node.file) continue
      const { links, storeReadable } = readBridgeLinksForSymbol(raw, projectId, node.name, node.file)
      if (storeReadable) bridgeStoreReadable = true
      for (const link of links) {
        const match = bridgeSideMatch(link, node.name, node.file)
        if (!match) continue
        // One link row emits at most ONE bridge edge for the walk.
        if (emittedBridgeRows.has(link.linkId)) continue
        emittedBridgeRows.add(link.linkId)
        const matchedFact = match.side === "define" ? link.define : link.request
        const otherFact = match.side === "define" ? link.request : link.define
        const otherSide = match.side === "define" ? "request" : "define"
        // TS-C5-003: a SELF-PAIR link (import-path / subprocess / generated-code /
        // include-chain) has ONE fact for both sides (`defineFactId === requestFactId`).
        // The other endpoint is that fact's TARGET file (`to_file`), not `from_name`
        // again — resolving the matched fact's own from_name put the IMPORTER on both
        // ends of the edge and named the counterpart with the importer's absolute path.
        const isSelfPair = link.define.factId !== null && link.define.factId === link.request.factId
        const otherNode = isSelfPair
          ? resolveBridgeEndpointNode(raw, projectId, matchedFact, otherSide, matchedFact?.toName ?? "", matchedFact?.toFile ?? null, {
              kind: matchedFact?.toKind ?? null,
              name: matchedFact?.toName ?? null,
              file: matchedFact?.toFile ?? null,
            })
          : resolveBridgeEndpointNode(
              raw,
              projectId,
              otherFact,
              otherSide,
              otherFact?.fromName ?? "",
              otherFact?.fromFile ?? otherFact?.sourceFile ?? null,
            )
        registerNode(otherNode)
        // The matched side's fact is the PROOF of the hand-off (witness + line).
        const proof = matchedFact
        const proofLine = proof?.line ?? null
        bridgeEdges.push({
          from: node.id,
          to: otherNode.id,
          relationshipType: "bridge",
          confidence: 1,
          isCrossLanguage: true,
          // The mechanism IS the label: a `bridge` edge names how the
          // hand-off was made, from the link's own row.
          bridgeMechanism: link.mechanism,
          bridgeLinkId: link.linkId,
          contractKey: link.contractKey,
          cardinality: link.cardinality,
          bridgeEndpoint: {
            side: match.side,
            matchedOn: match.matchedOn,
            fromName: proof?.fromName ?? node.name,
            fromFile: proof?.fromFile ?? proof?.sourceFile ?? node.file,
            toKind: proof?.toKind ?? "",
            toName: proof?.toName ?? "",
            toFile: proof?.toFile ?? null,
            counterpartName: isSelfPair ? (matchedFact?.toFile ?? matchedFact?.toName ?? null) : (otherFact?.fromName ?? null),
            counterpartFile: isSelfPair ? (matchedFact?.toFile ?? matchedFact?.toName ?? null) : (otherFact?.fromFile ?? otherFact?.sourceFile ?? null),
            counterpartFactId: otherFact?.factId ?? null,
          },
          bridgeFactId: proof?.factId ?? undefined,
          bridgeWitness: proof?.witness ?? null,
          bridgeFactLine: proofLine,
          // The site is the fact's own stored line, passed through the ONE
          // address owner — never a raw number.
          callSite: deriveCallSiteAddress({
            storedLine: proofLine,
            file: proof?.fromFile ?? proof?.sourceFile ?? node.file,
            callerDeclaration: { line: node.line },
          }),
          depth: 0,
          rowId: link.linkId,
        })
      }
    }
    // Include the bridge edges in the direction lists ONLY under the opt-in.
    // The link is a hand-off between two endpoints; the `callers` list reads
    // "what hands off TO this symbol's side" (counterpart -> matched) and the
    // `callees` list reads "what this symbol hands off to" (matched ->
    // counterpart). One link row therefore lands in each list as an ORIENTED
    // edge with the same link id and mechanism, so a reader can subtract the
    // opt-in edges by `relationshipType === "bridge"` from either list. The
    // `direction` filter still applies: a callers-only walk publishes no
    // callee list.
    const bridgeFrom = (edge: GraphEdge): GraphEdge => ({
      ...edge,
      sourceMatch: undefined,
      targetMatch: undefined,
    })
    if (options.direction !== "callees") {
      for (const edge of bridgeEdges) callers.push({ ...bridgeFrom(edge), from: edge.to, to: edge.from } as GraphEdge)
    }
    if (options.direction !== "callers") {
      for (const edge of bridgeEdges) callees.push(bridgeFrom(edge))
    }
  }

  // A stored row is one fact; being an incoming AND an outgoing edge of the
  // same family does not make it two. Counted from the emitted edges rather
  // than from the rowId sets, because the sets also absorb cross-depth repeats
  // that never became a second edge.
  for (const edge of callers) {
    if (emittedCalleeRows.has(edge.rowId)) edgesInBothDirections++
  }

  // What the answer is made of, counted from the EMITTED edges rather than from
  // the query. With ten kinds in the default filter, a reader otherwise has to
  // walk every edge to learn how many are calls — and the walk is per-call
  // work an agent will not always do.
  const edgesByType: Record<string, number> = {}
  // A bridge link appears in BOTH direction lists (oriented each way), so the
  // composition counts LINKS, not list rows: `edgesByType.bridge` must equal
  // `summary.bridgeEdges` or a reader adding the composition gets a number
  // that disagrees with the bridge declaration beside it.
  const seenBridgeTypes = new Set<string>()
  for (const edge of [...callers, ...callees]) {
    if (edge.relationshipType === "bridge") {
      if (seenBridgeTypes.has(edge.rowId)) continue
      seenBridgeTypes.add(edge.rowId)
    }
    edgesByType[edge.relationshipType] = (edgesByType[edge.relationshipType] ?? 0) + 1
  }
  // The opt-in bridge declarations. `bridgeEdges` counts LINKS emitted (each
  // link may appear once per direction list, so this is the link count, not
  // the sum of both lists). `bridgeEdgesExcluded` distinguishes:
  //   notSearched    the plane was never looked at (the default)
  //   noMatchingLink the plane WAS searched and the visited symbols touched
  //                  no stored link
  //   bridgesNotEmitted  stored links not emitted by this answer
  const bridgeEdgesEmitted = bridgeEdges.length
  // The page and the descriptor name `summary.edgesByType.bridge` as the bucket
  // the plane is counted under. Publish the key whenever the plane was SEARCHED
  // (even at 0), so a reader following the documentation never has to tell a
  // missing key from an empty bucket — `summary.bridgeEdges` is its value by
  // construction (both count links, one per link).
  if (bridgesIncluded) edgesByType.bridge = bridgeEdgesEmitted
  const bridgeEdgesExcluded = {
    notSearched: !bridgesIncluded,
    noMatchingLink: bridgesIncluded && bridgeEdgesEmitted === 0,
    bridgesInStore,
    bridgesNotEmitted: bridgesInStore === null ? 0 : Math.max(0, bridgesInStore - bridgeEdgesEmitted),
    storeReadable: bridgeStoreReadable,
  }

  // ── ONE DERIVATION FOR "THE COUNTS BELOW ARE FLOORS" ─────────────────────
  //
  // `totalsAreLowerBounds` answers exactly one question: did a bound cut this
  // walk, so are the counts in this summary samples rather than censuses? It is
  // derived here, from `reasons` — the ONE list every bound appends through
  // `noteReason` — because this is the only scope that sees all of them.
  //
  // It used to be set by only three of the bounds (the count-scan ceiling and
  // the two site clips), so the two FAN-OUT budgets (`caller-budget-exhausted`,
  // `callee-budget-exhausted`) and the clock left it false while cutting the
  // walk. Measured on the public door: a fan-out cut root answered
  // `truncated: true` beside `totalsAreLowerBounds: false`, and raising
  // `callerBudget` from 50 to 200 lifted its engine total from 69 to 108 — a
  // figure that moved was published as a census. Both other consumers then
  // inherited the lie: `bb_graph` had a handler-side re-derivation bolted on
  // (GRPH-012) and `bb_impact` read this field straight through (IMP-021), so
  // the same fact had two derivations and disagreed between doors.
  //
  // `payload-byte-budget-exhausted` is deliberately NOT a reason this engine
  // records — it is added at the tool layer AFTER the walk, because a transport
  // cut leaves these totals intact on purpose so a reader can see "1,000 edges,
  // 63 delivered". A reason that ever needs to mean "the transport cut it" must
  // not be appended to `reasons`, or it would make every byte-capped answer
  // claim its counts are floors.
  totalsAreLowerBounds = totalsAreLowerBounds || reasons.size > 0

  return {
    callers,
    callees,
    nodes,
    truncated,
    truncationReason: reasons.size > 0 ? [...reasons].join("+") : undefined,
    truncationReasons: [...reasons],
    filterNarrowed: filterReason !== null,
    filterReason,
    maxDepthReached,
    maxDepth,
    // GRPH-001: a QUESTION property, deliberately outside `truncated`.
    depthCapped,
    timeBudgetMs,
    timeBudgetExhausted,
    noiseFiltered: { callers: noiseFilteredCallers, callees: noiseFilteredCallees },
    unattributed: countUnattributedRows(raw, projectId, root.id, relTypes, cascadeCache),
    crossLanguageExcluded: { callers: crossLangExcludedCallers, callees: crossLangExcludedCallees },
    edgeLimit,
    maxEdges,
    totalEdgeLimitReached: totalLimitReached,
    cappedQueries,
    totalCallersIfKnown,
    totalCalleesIfKnown,
    totalsAreLowerBounds,
    exactCallers,
    cascadedCallers,
    exactCallees,
    cascadedCallees,
    deeperCallers,
    deeperCallees,
    // ── W20: the counts the contract below ALREADY PROMISED ──────────────────
    //
    // `contracts.ts` states the invariant `exactCallers + cascadedCallers +
    // deeperCallers === totalCallers`. The engine never published a
    // `totalCallers`, so the tool layer filled it from `callerEdges.length` — a
    // DIFFERENT list, post-dedup and post-pruning. The two then disagreed in the
    // same payload: bb_graph on UniversalSymbol returned totalCallers 117 beside
    // exactCallers 200 and deeperCallers 800, i.e. a summary whose own parts sum
    // to 8.5x its own total, so "how many call sites does this have" read 117 for
    // a symbol the same answer says has 1,000 edges.
    //
    // These counters are incremented in the ONE loop that emits caller edges, so
    // their sum IS the number of caller edges this traversal produced. Publishing
    // it here makes the invariant true by construction at the layer that counts,
    // instead of leaving it to be re-derived somewhere that counts something else.
    totalCallers: exactCallers + cascadedCallers + deeperCallers,
    totalCallees: exactCallees + cascadedCallees + deeperCallees,
    callerBudget: options.callerBudget ?? DEFAULT_BUDGET,
    calleeBudget: options.calleeBudget ?? DEFAULT_BUDGET,
    callerBudgetExhausted,
    calleeBudgetExhausted,
    edgesInBothDirections,
    edgesByType,
    edgeKindPriority: [...Object.keys(EDGE_KIND_PRIORITY)],
    relationshipTypesUsed: relTypes,
    dedupedAtToolLayer: {
      cascadeRepeatsCollapsed: collapsedCascadeRepeats,
      spellingVariantsCollapsed: collapsedSpellingVariants,
    },
    bridgesIncluded,
    bridgeEdges: bridgeEdgesEmitted,
    bridgeEdgesExcluded,
  }
}

/**
 * How the root symbol was found, from most to least specific.
 *
 * `found: true` used to mean only "a root was found", which is not the same
 * claim. The third step is a documented near-miss fallback — fuzzy CONTAINMENT
 * among structural kinds — and its result was indistinguishable from a hit in
 * the payload. Measured on the atlas corpus: `target: "ub"` answered
 * `found: true` with root `hub`, and `target: "_"` answered `found: true` with
 * root `build_registry` (no symbol is named `_`). An agent asking "who calls
 * `ub`?" got a confident answer about a different symbol and nothing saying so.
 *
 * `containment` is also how a CASE difference is resolved, which is not a near
 * miss at all and must not read like one: the exact step is `name = ?`
 * (case-sensitive) while the fallback is `LIKE '%…%'`, and SQLite's LIKE is
 * case-insensitive for ASCII. So `target: "HUB"` finds `hub` by containment.
 * Declaring the step makes both facts visible in one field.
 */
// GRPH-004 — `qualified` is a step of its own, and it sits ABOVE the fuzzy
// fallback for the same reason `exact-any-kind` does: `Widget.render` names a
// symbol the store can find BY KEY, while containment is a guess about a
// substring. Before this step the graph had no qualified resolution at all, so
// `Class.method` — the spelling every other tool in the fleet accepts, and the
// one `resolveCrossLanguageName` has five steps for — answered "Symbol not
// found" while the symbol was indexed and its `qualified_name` was populated.
//
// The union is the CONTRACT's, not a second copy: `RootResolutionStep` in
// `intelligence/contracts.ts` is where a new step is added, and this alias keeps
// the engine's own short name for it.
export type RootMatch = RootResolutionStep

/**
 * GRPH-007 — WHAT THE NAME MEANT: how many stored symbols carry it, and where
 * the one the resolver picked sits among them.
 *
 * The resolver picks ONE symbol by a total order (gravity, then id). That is a
 * defensible tie-break, but it is an ORDINARY one: it says "the heaviest symbol
 * of this name", never "the symbol you meant". Measured on the SampleApp index,
 * `dispose` names 222 stored symbols and the resolver picked the one in
 * `_dev/m95_3000_visual_matrix.dart`; the answer read `totalCallers: 242` with
 * nothing saying it was one copy of a 397-row population.
 *
 * `nameMatches` is counted with an indexed equality on (project_id, name) —
 * 0.1 ms on that index — so the declaration is cheap enough to be unconditional.
 * `candidates` (the winning STEP's population) is a different number and stays
 * on the result: for a containment match it counts every symbol whose name
 * contains the request.
 */
export type RootDeclarations = {
  /** Stored symbols whose name IS the requested name. 1 = unambiguous. */
  nameMatches: number
  /** Whether the caller named the copy with `file`, so the ambiguity was
   *  resolved by the request rather than by the ranking. */
  disambiguatedBy: "file" | "gravity" | null
}

/**
 * Count the stored symbols that carry `name`, and say which symbol the
 * resolver returned relative to them. One indexed equality; never a scan.
 *
 * `file` is passed because an answer resolved BY the caller naming the copy is
 * a different claim from an answer resolved by a gravity tie-break, and a
 * reader who asked for `dispose` and got `lib/main.dart`'s must be able to see
 * that the request — not the ranking — made the choice.
 *
 * A failure is declared as `nameMatches: 1` with `disambiguatedBy: null` rather
 * than thrown: this is a DECLARATION about the answer, and an answer whose
 * ambiguity could not be counted must still be returned (the field then says
 * the same thing a unique name says, which is the honest default for "we could
 * not establish otherwise" only if it is not read as proof of uniqueness — so
 * the provenance carries the caveat instead, see graphTraversal).
 */
function countRootDeclarations(
  db: unknown,
  projectId: string,
  name: string,
  filePath: string | undefined,
  root: SymbolRow,
): RootDeclarations {
  try {
    const row = prepared(
      db,
      "SELECT COUNT(*) AS c FROM brain_symbol WHERE project_id = ? AND name = ?",
    ).all(projectId, name)[0] as any
    return {
      nameMatches: Math.max(1, Number(row?.c ?? 1)),
      disambiguatedBy: filePath === undefined ? "gravity" : "file",
    }
  } catch {
    return { nameMatches: 1, disambiguatedBy: null }
  }
}

// Resolve a symbol name to its highest-gravity match (exact, then fuzzy).
//
// The winning step is returned, not just its row. `candidates` says how many
// the step chose between; `match` says what the step WAS. A caller that reports
// `found: true` without reporting this reports half the answer.
export async function resolveGraphRootDetailed(
  projectId: ProjectID,
  name: string,
  file?: string,
):
  // A discriminated union, so a caller that has a root also has a `match`
  // without an assertion. The two are set together and are not independent:
  // `match: null` means "no root", and a root without a step never happens.
  | Promise<
      | { root: null; candidates: 0; match: null }
      | {
          root: SymbolRow
          candidates: number
          match: RootMatch
          /** GRPH-007: how many stored symbols CARRY this exact name, and where
           *  the picked one sits. Measured here because here is where the
           *  ambiguity is created — a resolver that picks one of N and does not
           *  say so hands every caller the same lie. */
          declarations: RootDeclarations
        }
    > {
  const raw = await BrainDatabase.getRawInstance(projectId, { readonly: true })
  const STRUCTURAL = "('function','method','class','interface','trait','struct','enum','macro')"
  const baseFor = (symbolHint: string) =>
    "SELECT s.id, s.name, s.symbol_type AS symbolType, COALESCE(s.line_start,0) AS line, " +
    "COALESCE(s.line_end,0) AS lineEnd, f.relative_path AS relativePath, f.path AS filePath, " +
    "COALESCE(f.language,'unknown') AS language, COALESCE(s.complexity,0) AS complexity " +
    "FROM brain_symbol s" + symbolHint + " JOIN brain_file f ON f.id = s.file_id AND f.project_id = s.project_id " +
    "WHERE s.project_id = ? "
  const filePath = file?.split("\\").join("/")
  const fileScope = filePath === undefined ? "" : "AND (f.relative_path = ? OR f.path = ?) "
  const params = filePath === undefined ? [projectId] : [projectId, filePath, filePath]
  const base = baseFor("") + fileScope
  /**
   * The EXACT steps get the name index; the containment step does not.
   *
   * Both exact predicates are `s.name = ?`, which the composite
   * (project_id, name) index answers with a seek. Without the hint the planner
   * scans the project's symbols in gravity order to satisfy `ORDER BY
   * gravity_score DESC` first and filters names afterwards — measured at 945 ms
   * for one row on a 310,423-symbol index. A leading-wildcard LIKE cannot use
   * the index at all, so the containment step is left unhinted: forcing the
   * index there would turn one scan into a full index scan.
   */
  const exactBase = baseFor(indexedBy(raw, SYMBOL_NAME_INDEX)) + fileScope
  // Every ranking is a TOTAL order. `ORDER BY gravity_score DESC LIMIT 1` alone
  // leaves the winner undefined when two same-named symbols tie on gravity, and
  // SQLite is free to return either one — the answer would then depend on the
  // page layout, not on the question. `s.id` is the primary key, so appending it
  // makes the pick a function of the data alone. (Measured ambiguity in real
  // corpora is not hypothetical: cobra indexes 50 structural symbols all named
  // `code_block.go`.)
  const RANK = " ORDER BY s.gravity_score DESC, s.id ASC LIMIT 1"
  // The three steps, as data. Which one produced the winning row is carried
  // with it rather than inferred afterwards, because recounting the wrong
  // population would describe a step that never ran.
  const exactStructural = exactBase + `AND s.symbol_type IN ${STRUCTURAL} AND s.name = ?`
  const exactAnyKind = exactBase + "AND s.name = ?"
  // GRPH-004: the stored QUALIFIED name (`Owner.member`, `module.Symbol`) is a key
  // the store already indexes (`brain_symbol_qualified_idx`), so this is a seek,
  // not a scan — and it is a stronger claim about identity than containment.
  const qualified = base + "AND s.qualified_name = ?"
  const fuzzyStructural = base + `AND s.symbol_type IN ${STRUCTURAL} AND s.name LIKE ? ESCAPE '\\'`
  // Set alongside `predicate`, so what is REPORTED cannot drift from what RAN.
  let match: RootMatch = "exact"
  /** Bound when the winning step is not the single-parameter shape. */
  let countParams: unknown[] | null = null

  // 1) exact name among the structural kinds the graph can traverse
  let predicate = exactStructural
  let param = name
  let rows = raw.prepare(exactStructural + RANK).all(...params, name) as SymbolRow[]
  if (rows.length === 0) {
    // Measured corpus catch: the fallback used to go STRAIGHT to a
    // fuzzy substring match, so a real exact-name symbol of a non-structural
    // kind (e.g. #define LANGUAGE_NAME in C) lost to an unrelated symbol
    // merely CONTAINING the string (a Makefile target lib$(LANGUAGE_NAME).a) —
    // bb_graph and bb_analyze then answered the same query with different
    // roots. Exact-name of ANY kind must win over fuzzy containment.
    rows = raw.prepare(exactAnyKind + RANK).all(...params, name) as SymbolRow[]
    predicate = exactAnyKind
    param = name
    match = "exact-any-kind"
  }
  if (rows.length === 0 && filePath === undefined) {
    // GRPH-004) QUALIFIED NAME — `Widget.render`, `module.Symbol`.
    //
    // Placed BEFORE containment and AFTER the exact steps: it is a hit on a stored
    // key, so it must beat a substring guess, but a bare exact name (`render`) is
    // still the more direct answer to the more direct question. Skipped when the
    // caller pinned `file`, because there the name is already unambiguous within
    // that file and a qualified spelling would only re-ask the same thing.
    //
    // The reported `match` is `qualified`, so the payload names the step the way
    // the other steps are named; the resolved symbol's own `name` (not the asked
    // spelling) is what downstream queries key on.
    rows = raw.prepare(qualified + RANK).all(...params, name) as SymbolRow[]
    predicate = qualified
    param = name
    match = "qualified"
  }
  if (rows.length === 0 && filePath === undefined) {
    // GRPH-004b) MEMBER OF THE NAMED OWNER — `Widget#render`, `Widget::render`,
    // and `Widget.render` where the store's qualified spelling differs from the
    // asked one. Same step the ladder's `member-of-owned` performs, using the
    // SAME splitter so the two surfaces cannot disagree about where a spelling
    // splits. Two queries in one transaction-free read: the owner by exact name
    // (falling back to a case fold, which is a spelling difference and not a
    // guess), then that owner's members by name.
    const split = splitQualifiedSpelling(name)
    if (split) {
      const ownedPredicate = baseFor(indexedBy(raw, SYMBOL_NAME_INDEX)) + fileScope +
        "AND s.owner_symbol_id IN (SELECT o.id FROM brain_symbol o WHERE o.project_id = ? AND o.name = ? COLLATE NOCASE)"
      // Placeholders, in order: the outer project[, file, file], then the
      // SEARCHED owner subquery's own project + name, then the member name.
      const ownedArgs = [...params, projectId, split.owner, split.member]
      rows = raw.prepare(ownedPredicate + `AND s.name = ?` + RANK).all(...ownedArgs) as SymbolRow[]
      if (rows.length > 0) {
        predicate = ownedPredicate + `AND s.name = ?`
        countParams = ownedArgs
        match = "qualified"
      }
    }
  }
  if (rows.length === 0 && filePath === undefined) {
    // 5) documented near-miss fallback: fuzzy containment among structural kinds.
    //
    // The caller's string becomes a LIKE PATTERN, so `%`, `_` and the escape
    // character itself are metacharacters that silently widen the search.
    // Unescaped, `bb_graph({symbol: "%"})` matched every symbol in the project
    // and returned a confident graph rooted at an unrelated symbol (measured on
    // cobra: asked for "%", rooted at `Command`) — the tool answered a question
    // nobody asked, with nothing in the payload saying so. `likeContains`
    // neutralises the metacharacters by value (not by deleting them from the
    // name) and pins the escape character so SQLite cannot re-interpret it.
    const pattern = likeContains(name)
    rows = raw.prepare(fuzzyStructural + RANK).all(projectId, pattern) as SymbolRow[]
    predicate = fuzzyStructural
    param = pattern
    match = "containment"
  }
  const root = rows[0] ?? null
  if (!root) return { root: null, candidates: 0, match: null }
  // How many stored symbols the winning step had to choose between, counted
  // with that step's own predicate and parameter. The member-of-owned step binds
  // TWO parameters (owner, member) rather than one, so the count call carries its
  // own argument list rather than assuming every step is single-valued.
  const countArgs = countParams ?? [...params, param]
  const countRow = raw.prepare("SELECT COUNT(*) c FROM (" + predicate + ")").get(...countArgs) as any
  return {
    root,
    candidates: Math.max(1, Number(countRow?.c ?? 1)),
    match,
    // GRPH-007: the root is ONE of these. Counted with the name's own equality
    // so it measures AMBIGUITY (how many symbols carry the name), not the
    // winning step's population (which for a containment match is a superset).
    declarations: countRootDeclarations(raw, projectId, name, filePath, root),
  }
}

/**
 * Build a `LIKE '%needle%'` pattern in which the needle matches itself and
 * nothing else. `%` and `_` are LIKE wildcards; `\` is SQLite's LIKE escape
 * character, so a literal backslash in a name must become two. This is
 * character-wise escaping — there is no pattern here to get wrong.
 */
export function likeContains(needle: string): string {
  let escaped = ""
  for (const ch of needle) {
    if (ch === "\\" || ch === "%" || ch === "_") escaped += "\\" + ch
    else escaped += ch
  }
  return `%${escaped}%`
}

/** The single-symbol form, unchanged for existing callers. */
export async function resolveGraphRoot(projectId: ProjectID, name: string): Promise<SymbolRow | null> {
  return (await resolveGraphRootDetailed(projectId, name)).root
}

export async function graphTraversal(
  projectId: ProjectID,
  name: string,
  options: GraphTraversalOptions = {},
): Promise<GraphTraversalResult> {
  const resolved = await resolveGraphRootDetailed(projectId, name, options.rootFile)
  const { root, candidates, match } = resolved
  if (!root) throw new Error(`Symbol '${name}' not found`)
  // GRPH-007: how many symbols carry the name. Present on the same discriminated
  // union as the root, so an answer that has a root always has this.
  const declarations = resolved.declarations
  const {
    callers,
    callees,
    nodes,
    truncated,
    truncationReason,
    truncationReasons,
    filterNarrowed,
    filterReason,
    maxDepthReached,
    maxDepth,
    // GRPH-001: a QUESTION property, deliberately outside `truncated`.
    depthCapped,
    timeBudgetMs,
    timeBudgetExhausted,
    noiseFiltered,
    unattributed,
    crossLanguageExcluded,
    edgeLimit,
    maxEdges,
    totalEdgeLimitReached: totalLimitReached,
    cappedQueries,
    totalCallersIfKnown,
    totalCalleesIfKnown,
    totalsAreLowerBounds,
    exactCallers,
    cascadedCallers,
    exactCallees,
    cascadedCallees,
    deeperCallers,
    deeperCallees,
    callerBudget,
    calleeBudget,
    callerBudgetExhausted,
    calleeBudgetExhausted,
    edgesInBothDirections,
    edgesByType,
    edgeKindPriority,
    relationshipTypesUsed,
    dedupedAtToolLayer,
    bridgesIncluded,
    bridgeEdges,
    bridgeEdgesExcluded,
  } = await traverseGraph(projectId, root, options)
  const rootNode = nodes[root.id]!
  const crossLanguageEdges = [...callers, ...callees].filter((e) => e.isCrossLanguage).length
  // ── GRPH-007: WHOSE edges this answer is about, stated on the answer ───────
  //
  // Measured AFTER the walk because the cross-copy count is taken over the SAME
  // kind set the walk resolved (`relationshipTypesUsed`), not over a default
  // kept here — two kind sets would make `pickedCallers` and the traversal's own
  // total incomparable while looking like the same measurement.
  const crossCopy = countCrossCopyRows(
    await BrainDatabase.getRawInstance(projectId, { readonly: true }),
    projectId,
    name,
    root.id,
    relationshipTypesUsed,
    declarations.nameMatches,
  )
  const ambiguousCrossCopies = crossCopy.nameMatches > 1
  const rootMatch: GraphRootMatch = {
    requested: name,
    // The engine's step names, translated ONCE into the shared vocabulary
    // `bb_impact` publishes under the same field name. `containment` is spelled
    // `fuzzy-containment` there, and two tools must not name one fact twice.
    via: match === "containment" ? "fuzzy-containment" : match,
    nameMatches: crossCopy.nameMatches,
    // WHERE the root is: an answer about one of N copies that does not say which
    // copy cannot be checked, and cannot be re-asked with `file`.
    picked: { id: root.id, name: root.name, file: root.relativePath, line: root.line },
    // A unique name has nothing to disambiguate, so the field is null rather
    // than `gravity` — claiming a tie-break chose among one candidate would be a
    // construction the data does not support.
    disambiguatedBy: ambiguousCrossCopies ? declarations.disambiguatedBy : null,
  }
  return {
    root: rootNode,
    rootCandidates: candidates,
    // WHICH step found the root, beside the root itself. Without this a
    // containment match is indistinguishable from the symbol that was asked
    // for, and the whole answer is confidently about the wrong symbol.
    rootMatch: match,
    // GRPH-007: the same fact WITH the ambiguity count and the picked copy.
    rootResolution: rootMatch,
    callers,
    callees,
    nodes,
    provenance: makeProvenance({
      evidenceClass: "inferred",
      engine: "graph@intelligence",
      engineVersion: "m10.02",
      projectId,
      source: "brain_relationship",
      limitations: [
        "Traversal is bounded and unresolved external nodes cannot be recursively traversed.",
        // WHY the whole answer is `inferred` while single edges can be
        // `structural` — stated, not left to convention.
        // The provenance class describes the ANSWER, and the answer is a
        // construction over stored rows: the root is picked by a gravity
        // tie-break (or a containment fallback), the owner cascade attributes
        // member rows to an owner, a noise policy removes rows, and any cap
        // makes the edge set a prefix. The class of a construction is the
        // weakest part of it, so `inferred` is correct here and the per-row
        // evidence class lives on each edge's own `tier`/`confidence`.
        "provenance.evidenceClass is `inferred` for the ANSWER, not for every edge: root resolution, the owner cascade, the noise policy and any cap are constructions over stored rows, so the whole object cannot claim `structural` even when each returned edge carries a stored row. Per-row evidence is on `edge.tier` (a stored `calls` row is `structural`).",
      ],
      truncated,
      unknowns: [
        ...(noiseFiltered.callers + noiseFiltered.callees > 0
          ? [`noise-policy: ${noiseFiltered.callers} caller and ${noiseFiltered.callees} callee stored rows were removed because they live in a vendored, generated, fixture, snapshot, dist or build path, or carry a generated name. They are excluded by POLICY, not absent: an empty edge set here does not mean nothing references this symbol. Applies to bb_search, bb_impact and the test-intelligence modes too, and NOT to mode "complexity", which applies no noise filter — so the same symbol can be unmeasurable there and unmentioned here.`]
          : []),
        ...(unattributed == null
          ? [`unattributed-source: the count of stored rows naming this symbol with no resolvable SOURCE could not be taken, so this answer cannot say whether such rows exist. It is NOT zero — the field is null for that reason.`]
          : unattributed.callers + unattributed.callees > 0
            ? [`unattributed-source: ${unattributed.callers} caller and ${unattributed.callees} callee stored rows name this symbol (or a member of its owner cascade) but carry no source symbol, so no traversal can show them in either direction. They are counted, not listed — the rows exist and name this symbol; treating the edge sets above as the whole set would understate it. Depth-0 only: deeper symbols report their own edges, not their own unattributed rows. Remediation, if the count matters: a full re-index (the bb index command) is what re-attributes sources; a changed-only run does not re-parse the files those rows came from.`]
            : []),
        ...(crossLanguageExcluded.callers + crossLanguageExcluded.callees > 0
          ? [`cross-language-scope: ${crossLanguageExcluded.callers} caller and ${crossLanguageExcluded.callees} callee stored rows were removed because this call passed includeCrossLanguage: false. The rows are stored and resolvable; they are excluded BY REQUEST, so this answer is a subset rather than the whole set. Re-run with includeCrossLanguage: true (the default) for the complete edge sets.`]
          : []),
        // ── GRPH-007: the ambiguity is an UNKNOWN in the provenance too ─────
        //
        // `summary.scope`/`summary.crossCopy` carry the numbers; an agent that
        // reads only `provenance.unknowns` must still learn that the answer is
        // about one copy, and that the copies are not interchangeable. Two
        // channels because the product publishes both and they must agree.
        // ── OPT-IN BRIDGE PLANE: a declaration, not a silent zero ──────────
        ...(bridgesIncluded
          ? bridgeEdgesExcluded.storeReadable === false
            ? [`bridge-plane: the caller asked for stored bridge links (includeBridges: true) but the store could not be read for them (older schema, or a failed statement), so this answer carries NO bridge edges — that is NOT evidence the project has none.`]
            : bridgeEdges === 0 && bridgeEdgesExcluded.bridgesInStore !== null && bridgeEdgesExcluded.bridgesInStore > 0
              ? [`bridge-plane: includeBridges was true and the store holds ${bridgeEdgesExcluded.bridgesInStore} bridge link(s), but none touches the symbols this walk visited, so this answer carries none — "searched, none" rather than "not searched".`]
              : []
          : [`bridge-plane: stored bridge links were NOT searched (includeBridges defaults to false). The edge sets above describe brain_relationship only; a cross-language contract hand-off would not appear here. Re-run with includeBridges: true to include stored brain_bridge_link rows as labelled "bridge" edges.`]),
        ...(ambiguousCrossCopies
          ? [`root-scope: ${crossCopy.nameMatches} stored symbols carry the name "${name}" and this answer is about ONE of them (${root.relativePath}:${root.line}). Its edge sets are that copy's dependents, not the name's: across ${crossCopy.copiesMeasured}${crossCopy.copiesMeasuredCapped ? "+ (capped)" : ""} measured copies there are ${crossCopy.callersAcrossCopies} incoming rows of the searched kinds, of which this copy accounts for ${crossCopy.pickedCallers}. The copies are separate declarations and their callers are NOT interchangeable, so do not read these totals as the name's. Re-ask with \`file\` to name another copy.`]
          : []),
      ],
    }),
    summary: {
      // ── W20 on THIS path too ─────────────────────────────────────────────
      //
      // This is the visualize-facing summary, and it had the same contradiction
      // as the tool summary: `totalCallers: callers.length` (the RETURNED,
      // deduped list) sitting beside `exactCallers`/`deeperCallers` counted in the
      // engine's emission loop. The comment 30 lines below already quoted
      // `totalCallers: 184, exactCallers: 24` as the pair a reader needs to see
      // that an answer is mostly about a symbol's MEMBERS — a pair that could not
      // be read correctly, because the left side counted a different list.
      totalCallers: exactCallers + cascadedCallers + deeperCallers,
      totalCallees: exactCallees + cascadedCallees + deeperCallees,
      maxDepthReached,
      maxDepth,
      // GRPH-001: the store continues past the requested depth. A question
      // property, so it never sets `truncated`.
      depthCapped,
      timeBudgetMs,
      timeBudgetExhausted,
      // How many stored rows the vendored/generated/fixture/noise policy removed
      // before any bound applied. Non-zero means the edge sets above are
      // smaller than the store's, BY POLICY — not because nothing was found.
      noiseFiltered,
      // The JOIN's blind spot, counted: rows naming this symbol with no source to
      // attach them to. `null` = not counted, never zero. See the field's own
      // comment on `GraphTraversalSummary`.
      unattributed,
      // Rows the includeCrossLanguage scope option removed. A REQUEST, not a
      // policy or a bound, and now a number rather than an inference from
      // `crossLanguageEdges: 0`.
      crossLanguageExcluded,
      crossLanguageEdges,
      truncated,
      truncationReason,
      // D10: the reasons as data, beside the `+`-joined string. Both are
      // published: the string is what existing consumers parse, and the list is
      // what a reason containing `+` cannot corrupt.
      truncationReasons,
      // D5: the filter, in its own channel. `truncated` above now means ONLY
      // "a declared bound bit", so `truncated: false` beside
      // `filterNarrowed: true` reads correctly: the walk finished, and the
      // question it answered was a subset the caller asked for.
      filterNarrowed,
      filterReason,
      // `totalCallers`/`totalCallees` above are the RETURNED
      // counts. These fields say so explicitly and add the true root count when
      // a cap was hit and it was computable — a floor can no longer be read as a
      // total by a caller that only looks at the summary.
      edgeLimit,
      // The bound on the WHOLE answer, as distinct from the per-query site
      // limit. Declared because the product of the per-query bound and the
      // fan-out budget is otherwise unbounded, and unstated.
      maxEdges,
      totalEdgeLimitReached: totalLimitReached,
      cappedQueries,
      callersIfUncapped: totalCallersIfKnown,
      calleesIfUncapped: totalCalleesIfKnown,
      totalsAreLowerBounds,
      // The owner cascade is a superset by design. These four numbers are how
      // much of it is about the symbol that was actually asked for. An agent
      // that sees `totalCallers: 184, exactCallers: 24` knows at once that the
      // answer is mostly about the symbol's members — which no count above this
      // line would ever have told it.
      exactCallers,
      cascadedCallers,
      exactCallees,
      cascadedCallees,
      deeperCallers,
      deeperCallees,
      // The fan-out bound, and whether it bit. `truncationReason` can name
      // `caller-budget-exhausted`; before this it did so without saying what
      // the budget was, so the bound was announced and never quantified.
      callerBudget,
      calleeBudget,
      callerBudgetExhausted,
      calleeBudgetExhausted,
      // What the answer is made of. With ten kinds in the default filter, a
      // caller that wanted calls had no way to find out how many of the
      // returned edges were calls without walking all of them.
      edgesByType,
      // The kinds this run actually searched, resolved — not a restatement of
      // the default. The handler's scope echo carried its own hardcoded copy
      // and went stale the moment the default was widened, so it named four
      // kinds while the answer held `uses` and `contains` edges.
      relationshipTypesUsed,
      // Which kinds survive a bound first. Only observable under truncation,
      // but published always: the cap's ORDER BY used to be indifferent to
      // kind, so asking for MORE kinds returned FEWER call edges (measured on
      // lodash: 99 calls alone, 71 inside the 230-edge default answer). The
      // rule that decides that is now declared here.
      edgeKindPriority,
      // Rows present in BOTH callers and callees. `totalCallers + totalCallees`
      // counts each of these twice, and the number above is the correction.
      edgesInBothDirections,
      // What the tool layer collapsed before handing edges
      // to the agent. cascadeRepeatsCollapsed: the same stored row re-fetched
      // by a deeper cascade. spellingVariantsCollapsed: same call site + same
      // resolved target stored under different spellings, emitted once.
      dedupedAtToolLayer,
      // ── OPT-IN BRIDGE PLANE, DECLARED ────────────────────────────────────
      //
      // `bridgesIncluded: false` is the default and means the plane was NOT
      // searched, so `bridgeEdges: 0` is not "there are none". `bridgeEdges`
      // counts emitted LINK rows (a link appears in both direction lists, so
      // this is smaller than `edgesByType.bridge`). `bridgeEdgesExcluded`
      // carries the reason a zero is a zero.
      bridgesIncluded,
      bridgeEdges,
      bridgeEdgesExcluded,
      // ── GRPH-007: THE SCOPE OF THIS ANSWER, DECLARED ─────────────────────
      //
      // These edge sets describe ONE stored symbol. When the name is stored N
      // times that is a fraction of the name's dependents, and until this
      // existed nothing in the payload said so: `{symbol:"dispose"}` answered
      // `totalCallers: 242` for one of 222 copies on the SampleApp index, and
      // the same index's `bb_impact` declared the ambiguity while `bb_graph`
      // did not. A reader deciding a refactor cannot act on a fraction they
      // were told was the whole.
      //
      // `crossCopy` is a COUNT of what the other copies hold, over the same
      // relationship kinds and the same depth-0 rule as the traversal — it is
      // never unioned into the edge sets above, because 222 unrelated
      // declarations are not one dependent set.
      scope: {
        aggregation: "single-copy",
        ambiguousCrossCopies,
      },
      crossCopy,
    },
  }
}
