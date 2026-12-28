import type { ProjectID } from "../project/schema"
import type { EvidenceProvenance } from "./evidence"

export interface SourceRange {
  startLine: number
  endLine: number
  startColumn: number
  endColumn: number
}

export interface ParameterInfo {
  name: string
  type?: string
  defaultValue?: string
  isOptional: boolean
}

export interface FunctionInfo {
  id: string
  name: string
  filePath: string
  relativePath: string
  language: string
  scope?: string
  visibility?: string
  isStatic: boolean
  isAsync: boolean
  isAbstract: boolean
  parameters?: ParameterInfo[]
  returnType?: string
  decorators?: string[]
  comments?: string[]
  range: SourceRange
  byteStart?: number | null
  byteEnd?: number | null
  complexity: number
  callers?: FunctionInfo[]
  callees?: FunctionInfo[]
  metadata: Record<string, unknown>
  snippet?: string
}

export interface SearchOptions {
  mode?: "symbols" | "content" | "regex"
  languages?: string[]
  symbolKind?: string
  includeContent?: boolean
  includeComments?: boolean
  exact?: boolean
  caseSensitive?: boolean
  regex?: boolean
  maxResults?: number
  offset?: number
}

export interface SearchResult {
  file: string
  fileId: string
  line: number
  column: number
  context: string
  symbolName?: string
  symbolType?: string
  language: string
  matchType: "symbol" | "content" | "comment"
  snippet: string
  complexity: number
  /** True when the file changed on disk after indexing OR no longer exists. */
  stale?: boolean
  /** True only when the indexed file no longer exists on disk — a different fact
   *  from `stale`, which the freshness resolver also sets on a changed file. */
  missing?: boolean
  _relevance: number
}

export type SearchResults = SearchResult[] & {
  staleCount?: number
  freshCount?: number
  searchMode?: string
  truncated?: boolean
  /**
   * Size of the ranked MATCH SET the page was cut from — not the size of the
   * returned page. `results.length` is the page; a caller that used it as the
   * total could not tell one match from fifteen, and a truncated page read as a
   * complete one. 0 when not computed.
   *
   * This is the size of the set the engine actually RANKED, so it is a lower
   * bound on the match set only in the sense that a cap may have stopped the
   * ranking — and when a cap did, `totalMatchesAtLeast` is present (see below)
   * so a borrower of this number cannot mistake a floor for an exact total.
   */
  totalMatches?: number
  /**
   * The match count is a FLOOR, not an exact set size, whenever this field is
   * present. A candidate cap means the scan stopped before the corpus was
   * exhausted, so `totalMatches` is "at least this many". Absent means
   * `totalMatches` is the match-set size.
   *
   * SRCH-002: `symbols` mode used to report a cap-limited candidate count as
   * `totalMatches` with no marker — and because the candidate budget scales with
   * `offset + limit`, the SAME query answered 29,667 at `limit:2000` and 80,937
   * at `offset:19000`, with `truncated:true` sitting beside it as if the number
   * were still exact. A number that moves with the page and is named "total" is
   * read as exact by every consumer that does not parse `truncationReason`.
   */
  totalMatchesAtLeast?: boolean
  /**
   * Whether `totalMatches` is the size of the whole match set.
   *
   * False means the scan or the scope filter stopped before the set was
   * exhausted, so `totalMatches` is "at least this many" (and
   * `totalMatchesAtLeast` is present). True means the number is exact. This is
   * stated positively as well as negatively because the two facts are used
   * differently: a pager needs to know "is there another page", a reporter needs
   * to know "may I quote this count".
   */
  totalMatchesComplete?: boolean
  /**
   * The match count is not knowable at all: a candidate cap stopped the scan
   * AND `truncated` is set, but (unlike the single-phase `symbols` case) there is
   * no single bounded candidate set whose size is the floor — the count is the
   * union of several separately capped phases, so it is neither exact nor a
   * trustworthy floor. Consumers must present it as unknown, never as a total.
   */
  totalMatchesUnknown?: boolean
  /**
   * How many of the matched rows were actually RANKED and can therefore be
   * paged through. Equal to `totalMatches` in the normal case; smaller when a
   * cap stopped the ranking. A caller paging to the end needs both numbers: the
   * first says how much matched, the second says how much of it is reachable.
   */
  rankedMatches?: number
  /**
   * How much of the searchable corpus has a symbol BODY to search.
   *
   * Content search matches name, qualified_name, docstring and body. The body
   * column arrived after databases were indexed, so a project indexed before it
   * has none — and a search over such a project silently misses every word
   * that appears only inside a function. This ratio is what lets a caller tell
   * "nothing matched" from "nothing could match", which are opposite facts.
   */
  bodyCoverage?: { withBody: number; symbols: number; ratio: number }
  /**
   * Which route produced this result set.
   *
   * `phrase` means the query appeared verbatim in the name, qualified name,
   * docstring or body. `terms` means nothing matched verbatim and the query's
   * individual content words were matched instead. These are different claims:
   * a phrase hit says the code contains this text, a terms hit says it
   * discusses these words. Reported so a caller can weaken its confidence
   * accordingly instead of presenting a keyword coincidence as a quotation.
   */
  matchMode?: "phrase" | "terms"
  /**
   * Which of the query's content words the BEST result actually matched, and
   * which it ignored.
   *
   * Present only on the terms route, because that is the only route where the
   * two differ in kind. A match on 1 of 3 query words is a different claim from
   * 3 of 3: the same symbol would match any query sharing that one word, so
   * presenting it as "closest matches" without saying so invites reading a
   * coincidence as a finding. The words are named rather than counted because a
   * count alone does not tell a reader WHICH word carried the match.
   *
   * Measured on rake: requiring full coverage to present a result would discard
   * 9 of 11 answerable questions to reject 2 of 7 inapplicable ones, so this is
   * disclosed to the answer rather than used as a filter.
   */
  termMatch?: { queryTerms: string[]; topMatched: string[] }
  /**
   * How many candidate rows the scan actually looked at. Present so a bounded
   * answer can say "stopped after N of M" rather than only "stopped", and
   * absent when the scan completed.
   */
  scannedRows?: number
  /**
   * Why the candidate set is smaller than the raw match set, when it is: a
   * per-phase candidate cap was reached, the noise filter removed rows after
   * the cap, or (regex mode) the row cap or the time budget stopped the scan.
   * Absent means the candidate set is believed complete.
   */
  truncationReason?: string
  /**
   * Freshness could not be resolved (the resolver threw). The answer is still
   * returned and the counts keep their conservative default, but this flag
   * exists so `staleCount: 0` is never read as "everything is fresh" when the
   * check did not run.
   */
  freshnessError?: boolean
}

export interface CallGraphEntry {
  function: FunctionInfo
  callSite: CallSiteAddress
  depth: number
  enrichment?: unknown
  _v?: string
}

export interface TraceOptions {
  direction?: "callers" | "callees" | "both"
  maxDepth?: number
  includeCrossLanguage?: boolean
  relationshipTypes?: string[]
}

export interface TraceResult {
  function: FunctionInfo
  callGraph: {
    callers: CallGraphEntry[]
    callees: CallGraphEntry[]
  }
  summary: {
    totalCallers: number
    totalCallees: number
    maxDepth: number
    crossLanguageCalls: number
  }
}

export interface ProjectStats {
  files: number
  /** Sums brain_file.line_count — NON-BLANK lines, not physical lines. */
  linesOfCode: number
  avgFileSize: number
  /** The unit `avgFileSize` is measured in. */
  avgFileSizeUnit: string
  symbols: number
  /** How many of `symbols` carry a complexity measurement. `avgComplexity` is
   *  a SQL AVG, which skips nulls, so its denominator is exactly this number. */
  symbolsWithComplexity: number
  avgComplexity: number
  /** Every stored relationship row, whatever its type. */
  relationships: number
  /** The subset of `relationships` that is an actual dependency edge. */
  callEdges: number
  /** Which relationship types `callEdges` counted — `exports` and `contains`
   *  are index bookkeeping and are excluded. */
  couplingRelationshipTypes: string[]
  /** brain_file.is_test_file=1. Depends on the indexer's classifier, so a
   *  project whose tests are not recognisable counts as having none. */
  testFiles: number
  /** Every file NOT flagged as a test — which is NOT the same as production code.
   *  Read `toolingFiles` beside it before treating this as "shipped source". */
  productionFiles: number
  /** W16: the part of `productionFiles` that is measurement/verification scaffolding
   *  (a `script/`, `validation/` or `test/` path segment) rather than shipped code.
   *  On this repository that is 4,649 + 863 of 5,880 TypeScript files, so a single
   *  "not a test" count made a 93.7%-scaffolding corpus look like product source and
   *  every ranking downstream (top call targets, orphans, complexity hotspots)
   *  inherited it. */
  toolingFiles: number
  /** `productionFiles - toolingFiles`: files that are neither tests nor scaffolding. */
  productionCodeFiles: number
  /** Per-language file/line/symbol counts, largest first. A file with no
   *  recorded language is reported as "unknown" rather than dropped. */
  languages: Array<{ language: string; files: number; linesOfCode: number; symbols: number }>
  projectId: string
  provenance: EvidenceProvenance
}

// Semantic search contracts

export interface SemanticSearchOptions {
  similarityThreshold?: number
  maxResults?: number
  filePath?: string
  languages?: string[]
  symbolKind?: string
}

export interface SemanticResult {
  entityId: string
  symbolName: string
  symbolType: string
  file: string
  line: number
  snippet: string
  /**
   * Cosine similarity, or null when none was computed. Null is meaningful and
   * is NOT the same as 0: the keyword-fallback path produces lexical matches
   * with no score at all, and reporting 0 made callers print and average a
   * number the engine had explicitly labelled meaningless.
   */
  similarity: number | null
  language: string
  /** True when the source file changed on disk since indexing — must never be presented as current. */
  stale?: boolean
  /** M44.W1.1: brain_file id for read-repair mapping (quickAnswer sources). */
  fileId?: string
}

export interface SemanticSearchResults {
  results: SemanticResult[]
  provenance: EvidenceProvenance
  metadata: {
    queryModel: string      // Model that produced the query vector
    indexModel: string       // Model of the retrieved embeddings
    method: "vector" | "keyword-fallback"
    dimension: number
    scannedRows: number
    filteredRows: number
    /**
     * Why the dense path was abandoned. `degenerate-query-vector` is distinct
     * from `no-vector-above-threshold` on purpose: the first means nothing was
     * compared at all because the query could not be embedded, the second means
     * vectors were compared and none cleared the threshold. Collapsing them
     * sends the reader to re-embed a corpus that was embedded correctly.
     */
    fallbackReason?: string
    /** Indexable symbols vs symbols that actually have a stored embedding. */
    indexSymbolCount: number
    embeddedSymbolCount: number
    /** 0..1, embeddedSymbolCount / indexSymbolCount. 1 when nothing is indexed. */
    embeddingCoverage: number
    /**
     * Whether the ranking can tell its top results from one another. False when
     * several stored vectors score within the engine's discrimination margin of
     * the best one, which in a 50-dimensional hashed bag-of-words happens often:
     * the score then orders by an accident of body length rather than by
     * anything about the query, and printing it as a similarity makes noise look
     * measured. Optional — a producer that does not compute it omits the field
     * rather than reporting a guess.
     */
    discriminative?: boolean
    /** How many other candidates scored within the margin of the best. */
    nonDiscriminativeCompetitors?: number
    /**
     * Which of the query's content words the best keyword-fallback result
     * matched, and which it ignored. Present only when the fallback used the
     * terms route.
     *
     * It exists because the answer text lists code blocks, and a reader cannot
     * otherwise tell a match on every word they used from a match on one common
     * one. On rake, "where is the request handled" returns five code blocks that
     * matched the single word `request` — in a GitHub Actions file, in a
     * repository with no request handling at all.
     */
    termMatch?: { queryTerms: string[]; topMatched: string[] }
  }
}

// Graph traversal contracts

/** M62.A1 (issue #875): where an edge's source-side position comes from, and
 *  what may be shown as a result. This replaces the old
 *  `callSite: { file: string; line: number }`, which made "unknown"
 *  unrepresentable and let `line: row.lineNumber || node.line` present the
 *  calling symbol's declaration as the call site (see
 *  `src/intelligence/graph/line-address.ts`, the single owner).
 *
 *  - `call-site`   the stored `brain_relationship.line_number` was REAL
 *                  (`> 0`, 1-based). This is the only kind that may be rendered
 *                  as a bare `file:line`.
 *  - `declaration` the stored line was unknown; the calling symbol's own
 *                  declaration is shown INSTEAD, always with `note`.
 *  - `unknown`     no position is known and none may be shown. `line` is null
 *                  — never 0, never clamped to 1. `note` says why.
 *
 *  `file` is the calling symbol's relative path, or "" when the store names
 *  none (declared, never invented). */
export type CallSiteAddress =
  | { kind: "call-site"; file: string; line: number }
  | { kind: "declaration"; file: string; line: number; note: string }
  | { kind: "unknown"; file: string; line: null; note: string }

export interface GraphNode {
  id: string                 // symbol id, or "ext:<name>" for unresolved externals
  name: string
  symbolType: string
  file: string               // relative path ("" for pure externals)
  filePath: string
  line: number
  lineEnd: number
  language: string
  complexity: number
  isExternal: boolean
}

export interface GraphEdge {
  from: string               // source node id
  to: string                 // target node id
  relationshipType: string
  confidence: number
  isCrossLanguage: boolean
  bridgeMechanism?: string
  /** OPT-IN BRIDGE PLANE (`includeBridges: true`). A bridge edge is NOT a
   *  resolved call: its `relationshipType` is `"bridge"` and it traces to a
   *  stored `brain_bridge_link` row (two paired `brain_bridge_fact` rows), not
   *  to `brain_relationship`. The link's OWN columns are published here so a
   *  reader never has to join back to decide what hand-off it describes. All
   *  four are absent on a call-graph edge. */
  bridgeLinkId?: string
  /** The link's mechanism (closed vocabulary: `http-contract`, `ffi`,
   *  `platform-channel`, `subprocess`, `generated-code`, …). */
  contractKey?: string | null
  /** The link's measured cardinality (`1:1` / `1:N` / `M:N`). */
  cardinality?: string
  /** Which side of the link the traced symbol matched, and what the link's
   *  two endpoint facts point at. */
  bridgeEndpoint?: {
    side: "define" | "request"
    matchedOn: "from_name" | "from_file"
    fromName: string
    fromFile: string | null
    toKind: string
    toName: string
    toFile: string | null
    /** The OTHER fact's from-side endpoint — the counterpart symbol of the
     *  hand-off. Present so a consumer (bb_impact) can name both ends without
     *  a second query or a second matching rule. */
    counterpartName: string | null
    counterpartFile: string | null
    counterpartFactId: string | null
  }
  /** The stored `brain_bridge_fact` row on the matched side that proves the
   *  hand-off (fact id, witness literal, site line). */
  bridgeFactId?: string
  bridgeWitness?: string | null
  bridgeFactLine?: number | null
  callSite: CallSiteAddress // source-side location of the edge (M62.A1)
  depth: number
  /** brain_relationship row id. Every edge traces to its stored row
   *  (M26.W2 evidence requirement); an edge without one must never be
   *  emitted, never rendered. A bridge edge carries its `brain_bridge_link`
   *  id here (and in `bridgeLinkId`). */
  rowId: string
  /** Callers: whether the stored row names the TRACED symbol ("exact") or one
   *  of its members, folded onto it by the owner cascade ("owner-cascade").
   *  Absent means the engine could not resolve the match, which is NOT the
   *  same as "exact" — consumers must read this rather than infer it. */
  targetMatch?: "exact" | "owner-cascade"
  /** The stored RESOLUTION BASIS of the target: `symbol` means the row names a stored declaration by
   *  identity; `external`/`unresolved` mean the target was a string. A consumer that presents an edge as
   *  an inbound claim about a declaration must read this field rather than assume identity. */
  targetBasis?: "symbol" | "external" | "unresolved" | null
  /** Callees: the same question from the other end — whether the stored row's
   *  SOURCE is the traced symbol or one of its members. */
  sourceMatch?: "exact" | "owner-cascade"
  /** Set only when the match was cascade-derived: the member the stored row
   *  actually named, so the owner-family superset can be reduced to the exact
   *  set without a second query. */
  matchedMember?: { name: string; file: string }
  /** Stored edge metadata (parsed from brain_relationship.metadata).
   *  Only declared fields pass through; the graph renderer derives the
   *  evidence tier from evidenceClass when present. Enrichment fields
   *  (M42.H3) ride under `enrichment` when the index enriched the row —
   *  present only with the `inferredAt` marker the pass writes, and always
   *  annotated as enrichment (never an evidence class). */
  metadata?: {
    /** Exact analyzer-reported call expression offset in the indexed source, when known. */
    callSiteStartIndex?: number
    evidenceClass?: string
    method?: "regex"
    /** P0-2: the STORED binding basis. `"name-only"` means the enrichment pass
     *  attached the target by a project-wide name match with no import/FFI/
     *  generated evidence — a name-coincidence CANDIDATE, not an edge — and
     *  `classifyTier` floors such a row to `inferred` whatever its kind or
     *  confidence says.
     *
     *  Parsed here, at the ONE place stored metadata becomes an edge, because a
     *  reader surface that had to re-parse it would be the second derivation of
     *  one fact (§0.8b) — and GRPH-006 was exactly that: the door derived a tier
     *  from kind/confidence/evidenceClass only, so a cross-language row carrying
     *  `bindingBasis: "name-only"` was presented with the same tier here as a
     *  structurally bound call, while `bb_cross_language` floored it. */
    bindingBasis?: string
    enrichment?: {
      role?: string
      pattern?: string
      layerFlow?: string
      criticality?: string
      frequency?: string
      isTestCode?: boolean
      isGeneratedCode?: boolean
      isFrameworkContract?: boolean
      isDependencyInjection?: boolean
      inferredAt: number
    }
  }
}

/**
 * One stored bridge link joined to the two `brain_bridge_fact` rows it pairs.
 * The shape `src/brain/bridge-links.ts` reads raw; this is the graph-facing
 * projection of a link row (facts resolved, so each side carries its
 * evidence). `null` fields are honest absences, never synthesized.
 */
export interface StoredBridgeLink {
  linkId: string
  mechanism: string
  contractKey: string | null
  cardinality: string
  defineFactId: string
  requestFactId: string
  defineLanguage: string | null
  requestLanguage: string | null
  define: {
    fromKind: string
    fromName: string
    fromFile: string | null
    toKind: string
    toName: string
    toFile: string | null
  } | null
  request: {
    fromKind: string
    fromName: string
    fromFile: string | null
    toKind: string
    toName: string
    toFile: string | null
  } | null
}

/**
 * A bridge link as an IMPACT dependency. Deliberately a SEPARATE list from the
 * call-graph dependents: a bridge is a contract hand-off, not a resolved call,
 * and a refactoring decision must be able to read the two without confusing
 * them. `direction` says which side of the link the impacted symbol sits on:
 * `define` = the symbol is the contract DEFINER and the request side calls it,
 * `request` = the symbol is the requester of the contract the define side
 * provides.
 */
export interface BridgeDependent {
  mechanism: string
  contractKey: string | null
  cardinality: string
  linkId: string
  /** Which side of the bridge the impacted symbol sits on. */
  direction: "define" | "request"
  /** The impacted symbol (the one the impact question is about). */
  symbol: { name: string | null; file: string | null }
  /** The OTHER endpoint of the link — the counterpart that depends on /
   *  provides the contract. */
  counterpart: { name: string | null; file: string | null }
  /** The fact's evidence: witness literal and site line. */
  witness: string | null
  line: number | null
}

export interface GraphTraversalOptions {
  rootFile?: string
  direction?: "callers" | "callees" | "both"
  maxDepth?: number
  relationshipTypes?: string[]
  includeCrossLanguage?: boolean
  /** OPT-IN BRIDGE PLANE (default FALSE). When true, each visited symbol is
   *  ALSO checked against the stored `brain_bridge_link` + `brain_bridge_fact`
   *  rows, and every link whose define/request fact names the symbol
   *  (`from_name`) or lives in its file (`from_file` / `source_file`) is
   *  emitted as a clearly-labelled `bridge` edge, counted under
   *  `edgesByType.bridge` and `summary.bridgeEdges`. The plain call graph is
   *  untouched by default. The declaration path exists in both directions:
   *  `bridgesIncluded` says whether the bridge plane was searched at all, and
   *  `bridgeEdgesExcluded` is the count of stored links NOT emitted (either
   *  because the plane was not searched or because the symbol had none), so
   *  "searched, none" and "not searched" are distinguishable. */
  includeBridges?: boolean
  callerBudget?: number
  calleeBudget?: number
  /** M59.A12 (#888): per-symbol site limit for one edge query (default 200, max
   *  5000). Reaching it is DECLARED as truncation, with the root's true site
   *  count reported when computable — it is never a silent cap. */
  edgeLimit?: number
  /** Bound on the SIZE OF THE ANSWER, not of one query (default 1000, max
   *  5000). Reaching it is declared as `total-edge-limit`. */
  maxEdges?: number
  /** Wall-clock budget for the whole walk, in milliseconds. The ENGINE applies
   *  no clock bound unless a caller asks for one (`0`/omitted = no bound); tool
   *  surfaces that need a ceiling declare it themselves and publish the value on
   *  the answer (bb_analyze passes 2,000 and reports it as `summary.timeBudgetMs`;
   *  bb_graph takes it from `timeBudgetMs`). A node is not a unit of work: the
   *  per-node caller query is priced by the reproducible ORDER BY, which SQLite
   *  applies BEFORE the LIMIT, so `edgeLimit` does not bound it. When this fires
   *  the walk stops and `summary.truncated` is true with reason
   *  "walk-time-budget-exhausted". */
  timeBudgetMs?: number
}

/**
 * HOW the requested name became the root this answer is about — and how many
 * other stored symbols would have been equally good roots.
 *
 * GRPH-007. The shape is `bb_impact`'s (`requested`/`via`/`nameMatches`), not a
 * second vocabulary: two tools answering "which symbol did this name mean?" must
 * answer in the same words, or the campaign has two contracts for one fact.
 *
 * What went wrong without it: `{symbol: "dispose"}` on the SampleApp index
 * resolved to one of **222** stored symbols named `dispose` and reported
 * `totalCallers: 242` with nothing in the payload saying the answer was about
 * ONE copy. The store held 397 `calls` rows targeting some `dispose`. A reader
 * has no way to tell a complete answer from a sixth of one, and the tool that
 * is most trusted for "who calls this" was the one saying nothing.
 *
 * `via` is the resolver's own step, renamed to the shared vocabulary:
 * `exact` = the name was a traversable symbol's name; `exact-any-kind` = the
 * name exists but its kind is outside the traversable set (a constant, a type
 * alias); `qualified` = the requested spelling named a STORED qualified name or
 * an owned member (`Widget.render`, `Widget#render`) — an identity hit, not a
 * near miss; `fuzzy-containment` = the shipped near-miss fallback (`root.name`
 * CONTAINS the request, or differs only in case). A containment match is not
 * the symbol that was asked for and this field is how a reader knows.
 */
/**
 * THE resolver step vocabulary — ONE declaration for the whole fleet.
 *
 * This exists because the same fact was spelled twice and the two spellings
 * drifted: `GraphTraversalResult.rootMatch` listed three steps while
 * `GraphRootMatch["via"]` listed the same three under a different spelling for
 * containment, so adding GRPH-004's `qualified` step widened one union and left
 * the other rejecting it. A reader could then be in vocabulary in one field and
 * out of it in a sibling field describing the SAME resolver decision.
 *
 * `GraphRootMatch["via"]` is the shared-vocabulary spelling (`fuzzy-containment`);
 * `GraphTraversalResult.rootMatch` keeps the engine's bare spelling
 * (`containment`) because existing consumers read it as a string. Both are
 * PROJECTIONS of this union, so a new step is added here once.
 */
export type RootResolutionStep = "exact" | "exact-any-kind" | "qualified" | "containment"

export interface GraphRootMatch {
  /** The name exactly as it was asked for. */
  requested: string
  /** The resolver step that produced the root. */
  via: Exclude<RootResolutionStep, "containment"> | "fuzzy-containment"
  /** How many stored symbols CARRY the requested name — one indexed equality,
   *  independent of the resolver step. More than one means the name was
   *  ambiguous even when the hit was exact. Deliberately the same measurement
   *  `bb_impact` publishes under this name. */
  nameMatches: number
  /** WHERE the root is, so an answer about one of N copies is auditable: the
   *  reader can see which copy was picked and re-ask with `file`. */
  picked: { id: string; name: string; file: string; line: number }
  /** `file` — the caller named the copy, so the ambiguity was resolved by the
   *  request rather than by the ranking. `gravity` — nothing named the copy, so
   *  the resolver's gravity ranking chose it. Null when the name was unique and
   *  there was nothing to disambiguate. */
  disambiguatedBy: "file" | "gravity" | null
}

export interface GraphTraversalResult {
  root: GraphNode
  /** How many stored symbols the WINNING RESOLVER STEP chose between — the
   *  containment step's predicate for a near miss. This is NOT the ambiguity
   *  measure: read `rootMatch.nameMatches` for "how many symbols carry this
   *  name" (`bb_impact` documents the same split). It is kept because a
   *  containment match's candidate count is a different and useful fact and
   *  removing a published field would break consumers. */
  rootCandidates: number
  /** How the root was found: `exact` (a structural symbol of that name),
   *  `exact-any-kind` (a symbol of that name the graph cannot traverse — a
   *  constant, a type alias — which still has callers), or `containment` (the
   *  documented near-miss fallback, or a case difference, because SQLite's LIKE
   *  is case-insensitive for ASCII).
   *
   *  `containment` means the answer is about a symbol whose name CONTAINS the
   *  one asked for. Measured on the atlas corpus: `target: "ub"` answered
   *  `found: true` rooted at `hub`, and `target: "_"` answered `found: true`
   *  rooted at `build_registry`, with nothing in the payload saying the name
   *  was not found at all. `found: true` alone means "a root was found", which
   *  is a weaker claim than the one a reader assumes.
   *
   *  Kept as the bare step name because existing consumers read it as a string;
   *  `rootResolution` below is the same fact WITH the ambiguity count, and a
   *  tool that publishes ambiguity should read that field.
   *
   *  DERIVED from the step union rather than re-spelled: this field and
   *  `GraphRootMatch["via"]` name ONE fact, and when GRPH-004 added the
   *  `qualified` step only one of the two literals was widened — so the same
   *  resolver step was in vocabulary here and out of it there. Deriving makes
   *  that drift impossible. (`GraphRootMatch["via"]`'s `fuzzy-containment` is the
   *  shared-vocabulary spelling; this field keeps the engine's `containment`.) */
  rootMatch: RootResolutionStep
  /** GRPH-007: HOW the name became this root, and how many other stored symbols
   *  would have been equally good roots. See `GraphRootMatch`. */
  rootResolution: GraphRootMatch
  callers: GraphEdge[]
  callees: GraphEdge[]
  nodes: Record<string, GraphNode>
  provenance: EvidenceProvenance
  summary: {
    /** Edges RETURNED for callers. When `truncated` is true this is a floor,
     *  not the total — read `callersIfUncapped` for the count when it is known
     *  (M59.A12 / #888: this used to be presented as the total). */
    totalCallers: number
    /** Edges RETURNED for callees; see `totalCallers`. */
    totalCallees: number
    maxDepthReached: number
    /** The depth cap in force for this traversal. Paired with
     *  `maxDepthReached` it is what a UI renders. */
    maxDepth: number
    /** GRPH-001. TRUE when the walk met a node it would have expanded but did
     *  not, because that node sits at `maxDepth` — one hop past the depth asked
     *  for. This is a property of the QUESTION, not a truncation: the walk
     *  withheld no evidence inside the requested scope, so it never sets
     *  `truncated`. Read it as "raise maxDepth for more", never as "this answer
     *  is short".
     *
     *  Before this field existed the same condition was published as
     *  `truncationReason: "caller-depth-cap-reached"`, which fired on every
     *  bounded answer whose last frontier still had children — measured:
     *  `_onSubmit` callers returned the SAME 25 edges at maxDepth 2 and 3 with
     *  `truncated: true` on both. */
    depthCapped: boolean
    /** The wall-clock budget this walk ran under, and whether it stopped on
     *  it. A node is not a unit of work: the per-node caller query is priced by
     *  the reproducible ORDER BY, which sorts before the LIMIT, so a symbol
     *  with thousands of call sites can cost seconds per node. The time bound
     *  is what bounds it, and `truncated` is true when it fires. */
    timeBudgetMs: number
    timeBudgetExhausted: boolean
    /** Stored rows the vendored/generated/fixture/noise policy removed before any
     *  bound applied. Non-zero means the edge sets are smaller than the store's BY
     *  POLICY, not because nothing was found — so an empty edge set with
     *  `truncated: false` does not mean "nothing references this". Reported here
     *  rather than as a truncation reason: a bound means the walk stopped early,
     *  a filter means it finished and removed rows, and `truncated` must not mean
     *  both. */
    noiseFiltered: { callers: number; callees: number }
    /** DEPTH 0 ONLY. Stored rows that NAME this symbol (or a member of its owner
     *  cascade) but carry no source symbol, per direction — invisible to both
     *  traversal arms because each joins the SOURCE side. They are invisible to
     *  the tool for a reason it cannot see, which is exactly why they are
     *  COUNTED here instead of left out: measured on this repository's index
     *  (2026-10-14), 11.0% of stored rows (69,171 of 631,139) carry no source
     *  symbol and 2,099 symbols answered `callers: []` while the store held
     *  incoming rows. `null` means the count could not be taken — never zero. */
    unattributed: { callers: number; callees: number } | null
    /** Rows the `includeCrossLanguage: false` scope option removed, per
     *  direction. A filter (like `noiseFiltered`), not a bound: it records what
     *  the caller's own request excluded, so `crossLanguageEdges: 0` is no
     *  longer the only trace of a 29-of-270-edge exclusion. */
    crossLanguageExcluded: { callers: number; callees: number }
    crossLanguageEdges: number
    /** A DECLARED BOUND bit — the walk stopped early. That is the whole claim:
     *  a filter that narrowed the question does NOT set this (see
     *  `filterNarrowed`), so `truncated: false` now reads as "no bound fired".
     *  Before bb_graph review D5 it also meant "the caller asked for a
     *  subset", which made the boolean unable to answer either question. */
    truncated: boolean
    /** Which bounds fired, `+`-joined. Bounds only — filters report through
     *  `filterNarrowed`/`noiseFiltered`/`crossLanguageExcluded`. */
    truncationReason?: string
    /** The same reasons as a LIST (bb_graph review D10). `truncationReason` is
     *  what existing consumers parse; this is the set it was joined from, so a
     *  future reason containing `+` cannot be read as two reasons. */
    truncationReasons: string[]
    /** The caller's `relationshipTypes` argument narrowed the question: a
     *  REQUEST, not a bound. TRUE means the edge sets are the whole of what was
     *  ASKED FOR, possibly not the whole of what the store holds — the opposite
     *  reading from `truncated`, and the reason the two are separate fields
     *  (measured: `relationshipTypes:["implements"]` on a symbol with no
     *  implements edges answered 0 edges with `truncated: true`, i.e. an empty
     *  subset presented as a clipped answer). */
    filterNarrowed: boolean
    /** The narrowing in words, e.g. `relationshipTypes:calls|uses`, or `null`
     *  when the default kind set ran. Names the filter so a reader does not have
     *  to diff `scope.relationshipTypes` against the default to find out. */
    filterReason: string | null
    /** M59.A12 (#888): the declared per-query site limit that was in force. */
    edgeLimit: number
    /** The bound on the WHOLE answer. `edgeLimit` and the fan-out budgets bound
     *  a query and a fan-out; their product was otherwise unbounded, and a hub
     *  symbol at the default depth returned 454 edges and half a megabyte
     *  (ripgrep's `unwrap`). Declared so the size of an answer is something a
     *  caller can predict, and raise if it is too large. */
    maxEdges: number
    totalEdgeLimitReached: boolean
    /** How many edge queries hit that limit (any depth). */
    /** How many edge queries hit the per-symbol SITE limit specifically. Not a
     *  count of all bounds: `truncationReason` can name the fan-out budget and
     *  the depth cap as well, and this figure says which of them bit how often. */
    /** How many edge queries hit the per-symbol SITE limit specifically — NOT a
     *  count of every bound. `truncationReason` can also name the fan-out budget
     *  and the depth cap, and those carry their own flags (`callerBudgetExhausted`,
     *  `calleeBudgetExhausted`) and their own reasons, so this figure says which
     *  bound bit how often. */
    cappedQueries: number
    /** The root's true site count, counted with the same query and the same
     *  noise filters. `null` = not counted (no cap reached, or not computable),
     *  never zero. A lower bound when `totalsAreLowerBounds` is true. */
    callersIfUncapped: number | null
    calleesIfUncapped: number | null
    totalsAreLowerBounds: boolean
    /** DEPTH 0 ONLY — these four describe the ROOT. `exactCallers` names the
     *  root itself; `cascadedCallers` names one of its members, folded on by
     *  the owner cascade. The cascade is a declared superset; these make it a
     *  REDUCIBLE one. An edge at depth >= 1 is about another symbol entirely
     *  and is counted as `deeperCallers`; folding those in here would make
     *  this number describe something other than the root. */
    exactCallers: number
    cascadedCallers: number
    exactCallees: number
    cascadedCallees: number
    /** Edges at depth >= 1, about symbols the traversal discovered.
     *  exactCallers + cascadedCallers + deeperCallers === totalCallers. */
    deeperCallers: number
    deeperCallees: number
    /** The fan-out bound in force (symbols expanded per direction) and whether
     *  it was exhausted. `truncationReason` names the bound when it fires; this
     *  says what the bound was, which it previously did not. */
    callerBudget: number
    calleeBudget: number
    callerBudgetExhausted: boolean
    calleeBudgetExhausted: boolean
    /** Rows present in both the caller and the callee list — one relationship
     *  seen from two ends. `totalCallers + totalCallees` double-counts these. */
    edgesInBothDirections: number
    /** Composition of the RETURNED edges by stored relationship kind, counted
     *  from the emitted edges. With every stored kind in the default filter
     *  this is how a reader learns how many of the edges are calls without
     *  walking all of them. */
    edgesByType: Record<string, number>
    /** The cap's kind ordering, in survival order. A cap that keeps `calls`
     *  and drops `contains` is a decision; this publishes it. */
    edgeKindPriority: string[]
    /** The relationship kinds this run actually searched, resolved. NOT a
     *  restatement of the default: a scope field that disagrees with the
     *  answer is worse than no scope field. */
    relationshipTypesUsed: string[]
    /** M59 (#895, #854): stored rows collapsed at the tool layer before
     *  becoming edges — cascadeRepeatsCollapsed: the same rowId re-fetched by
     *  a deeper cascade; spellingVariantsCollapsed: same call site + same
     *  resolved target stored under different spellings, emitted once (the
     *  collapse is line-guarded: a NULL line never proves one site). Both are
     *  DECLARED, never silent: an agent can see how many rows were merged to
     *  produce the returned edge set. */
    dedupedAtToolLayer: {
      cascadeRepeatsCollapsed: number
      spellingVariantsCollapsed: number
    }
    /** OPT-IN BRIDGE PLANE. TRUE when this run searched the stored
     *  `brain_bridge_link` plane (`includeBridges: true`); FALSE means the
     *  bridge plane was NOT searched, so `bridgeEdges: 0` is not evidence that
     *  none exist. */
    bridgesIncluded: boolean
    /** Bridge edges this answer carries, counted from the emitted edges. */
    bridgeEdges: number
    /** Stored bridge links that were NOT emitted, and why. `not-searched` is
     *  the default (the plane was never looked at); `no-matching-link` is
     *  "searched and this symbol has none". Kept SEPARATE from `bridgeEdges`
     *  so an empty count can never be read as "there are no bridges". */
    bridgeEdgesExcluded: {
      /** TRUE when the bridge plane was not searched at all. */
      notSearched: boolean
      /** TRUE when the plane was searched and the visited symbols touched no
       *  stored link. */
      noMatchingLink: boolean
      /** Stored `brain_bridge_link` rows in the project, counted regardless of
       *  the request. `null` when the table could not be read. */
      bridgesInStore: number | null
      /** Total stored links that were NOT emitted by this answer. A number,
       *  never a silent zero. */
      bridgesNotEmitted: number
      /** TRUE when the bridge tables were readable. FALSE means the store has
       *  no bridge plane (older schema) and `bridgesInStore` is null. */
      storeReadable: boolean
    }
    /** GRPH-007 (SYS-010): WHOSE edges this answer is about.
     *
     *  The root is ONE stored symbol, so the edge sets above describe ONE copy
     *  of the name even when the name is stored many times. That scope is a
     *  fact about the answer, and before `rootMatch`/`crossCopy` existed here
     *  nothing in the payload stated it: `{symbol:"dispose"}` answered
     *  `totalCallers: 242` for one of 222 copies with no caveat, while
     *  `bb_impact` and `bb_doc` both declared the ambiguity on the same index.
     *
     *  `aggregation` names the rule that produced the sets, so a reader never
     *  has to infer whether the number is one copy's or a union:
     *    `single-copy` — the sets are the picked root's, and `crossCopy` gives
     *      the totals for the other copies so the number is readable as a
     *      fraction of the name rather than as the whole of it.
     *    `union-across-copies` — reserved for an explicit union request; not
     *      produced by this engine today, declared so the vocabulary has the
     *      other value and consumers do not invent a third.
     *
     *  A SILENT UNION would be its own lie: 222 unrelated `dispose` methods
     *  are not one dependent set, and summing them would present
     *  "these things call this" about a symbol that does not exist. */
    scope: {
      aggregation: "single-copy" | "union-across-copies"
      /** TRUE when the requested name resolved to one of several stored copies.
       *  FALSE when it was unique. Read it with `rootMatch.nameMatches`. */
      ambiguousCrossCopies: boolean
    }
    /** GRPH-007: what the copies OTHER than the picked one hold, measured over
     *  the SAME relationship kinds this traversal searched, so the two numbers
     *  are comparable.
     *
     *  This is the denominator `totalCallers` was silently a fraction of. It is
     *  a COUNT, not a union: no edge from another copy is ever mixed into the
     *  answer's edge sets. Reading it as a union is the mistake it exists to
     *  prevent.
     *
     *  Both numbers are stored rows (depth-0, direct children of their target),
     *  not the returned edge count — the returned count is bounded by depth,
     *  the fan-out budget and the byte budget, so comparing it with a raw store
     *  count would compare an answer with a store. */
    crossCopy: {
      /** Symbols in the store whose name IS the requested name. 1 when unique. */
      nameMatches: number
      /** How many copies were actually measured. Bounded (see
       *  `copiesMeasuredCapped`), because counting 222 copies one query at a
       *  time on a multi-GB index is a cost the answer must not pay silently. */
      copiesMeasured: number
      /** TRUE when `nameMatches` exceeds the measured set: the two totals below
       *  are FLOORS, not totals, and the field says so rather than reporting a
       *  short number as complete. */
      copiesMeasuredCapped: boolean
      /** Depth-0 incoming rows (`calls` unless the caller filtered the kinds)
       *  across every measured copy of the name — including the picked one. */
      callersAcrossCopies: number
      /** The same measurement for the cadence of the PICKED copy, so the
       *  reader sees `242 of 397` rather than two numbers from two rules. */
      pickedCallers: number
      /** The picked copy's rank among its same-named siblings by that same
       *  incoming-row count, 1 = the most-depended-on copy. A reader who asked
       *  for the busiest `dispose` and got rank 14 can see it. `null` when the
       *  name is unique (there is no ranking to give). */
      pickedRank: number | null
    }
  }
  /** M28.A2 (D-6): the root symbol's agent/human annotations, author-labeled.
   *  Empty array when none — the webview then renders NO annotation badge. */
  annotations?: Array<{ author_class: string; tool_identity: string; body: string; time_updated: number }>
}

// Analyze (metrics / dependencies / complexity / impact) contracts

export type AnalyzeMode =
  | "callers"
  | "callees"
  | "trace"
  | "dependencies"
  | "statistics"
  | "complexity"
  | "impact"

export interface CouplingEntry {
  symbolId: string
  name: string
  file: string
  incoming: number   // edges where this symbol is the target (fan-in)
  outgoing: number   // edges where this symbol is the source (fan-out)
  score: number      // incoming + outgoing
}

export interface FileDependency {
  file: string           // relative path
  fileId: string
  /** The project-relative path of the target (`external: false` and resolved),
   *  or the specifier as written when it is external or unresolved. No
   *  `fileId`: one embeds the project id AND the relative path, so it repeated
   *  the path beside it. The path is the locator. */
  dependencies: Array<{
    path: string
    external: boolean
    /** How this target was reached: an exact path match, a segment-anchored
     *  suffix match, or nothing (the specifier the caller wrote, unresolved).
     *  This is the part a path cannot tell you. */
    resolution?: "resolved" | "suffix-match" | "unresolved"
  }>
  /** The project-relative path only. A file id embeds the project id AND the
   *  relative path, so carrying both repeated the path for every edge; the path
   *  is the locator. */
  dependents: Array<{ path: string }>
  /** The TRUE sizes of the two lists above. They are capped so one widely
   *  imported file cannot dominate a page; these are the real counts. */
  dependenciesTotal: number
  dependentsTotal: number
  dependenciesTruncated: boolean
  dependentsTruncated: boolean
  /** Test files filtered out of the two lists above (`includeTests: false`, the
   *  default). `session/session.go` returning its own `_test.go` dependents is
   *  correct coupling but not what a blast-radius question wants, and on a large
   *  package it dominated the page. Declared, never silently dropped: pass
   *  `includeTests: true` to see them. */
  testFilesExcluded?: number
  /** Internal specifiers this file wrote that resolve to no indexed file.
   *  Declared so an incomplete graph reads as incomplete rather than small. */
  unresolvedSpecifiers?: number
  score: number
  /** CONTRACT CHANGE: provenance moved to the report, not repeated per row. It
   *  was the same object on every row and roughly a third of the payload. A
   *  dependency page's evidence identity is on the page, not on each file. */
  provenance?: EvidenceProvenance
}

export interface ComplexityMetric {
  value: number | null   // null = not computable / unavailable (never fabricated)
  available: boolean
}

export interface ComplexityReport {
  target: string
  scope: "project" | "file" | "class" | "function"
  metrics: {
    cyclomaticAvg: ComplexityMetric
    cyclomaticTotal: ComplexityMetric
    linesOfCode: ComplexityMetric
    couplingEdges: ComplexityMetric
    maintainability: ComplexityMetric
    depthOfInheritance: ComplexityMetric // available:false until real hierarchy analysis
  }
  breakdown: Array<{ name: string; type: string; complexity: number; file: string; line: number }>
  symbolCount: number
  /** How many FILES the scope covered. A file scope can match many
   *  (`target: "src"`), and without this a one-file answer and an eighty-file
   *  answer are the same shape — measured 163 symbols with `linesOfCode: 2`. */
  /** Files HOLDING A SYMBOL the metrics above are computed over. */
  filesInScope: number
  /** Files the scope NAMES, whether or not any of them hold an indexed symbol.
   *  Equals `filesInScope` unless a file in scope has no symbols — measured on
   *  backbencher-brain/src, `target: "ast"` reported 83 of 84. Published so the
   *  difference is visible rather than an unexplained discrepancy. */
  filesMatchingScope: number
  /** For a file-shaped scope, WHICH of the two shapes it was:
   *  `exact-file` (one `brain_file.relative_path`) or `directory-prefix` (every
   *  file under a path prefix, on a segment boundary). Absent for a symbol or
   *  project scope, where the question does not arise.
   *
   *  `scope` reads `"file"` for both, which reads as ONE file: measured,
   *  `target: "src/wide"` reported `scope: "file"` with `filesInScope: 68`. */
  scopeMatch?: "exact-file" | "directory-prefix"
  /** How many breakdown rows THIS answer returned, and whether the list was cut.
   *  `breakdown` is capped at the 20 highest-complexity symbols and `symbolCount`
   *  states the population, so both fields are required for a short list not to
   *  read as the whole set (measured: symbolCount 206, breakdown 20). Optional so
   *  a hand-built DTO from an older consumer still type-checks. */
  breakdownReturned?: number
  breakdownTruncated?: boolean
  /** Which relationship types `metrics.couplingEdges` counted. `exports` and
   *  `contains` are index bookkeeping; counting them inflated the number by
   *  1.20x on bb's own src and 2.24x on a small corpus. */
  couplingRelationshipTypes: string[]
  provenance: EvidenceProvenance
}

export interface ImpactReport {
  target: string
  found: boolean
  scope: "direct" | "transitive" | "global"
  directSymbols: number
  affectedFiles: Array<{ file: string; via: string; depth: number; crossLanguage: boolean }>
  transitiveFiles: number
  crossLanguageFiles: number
  unresolvedEdges: number
  riskLevel: "low" | "medium" | "high" | "critical"
  truncated: boolean
  provenance: EvidenceProvenance
}

// Pattern findings (orphans / architecture) — one canonical finding schema.

export type PatternRule =
  | "orphaned_function"
  | "orphaned_class"
  | "orphaned_file"
  | "orphaned_import"

export type PatternSeverity = "info" | "warning" | "error"

export interface PatternEvidence {
  kind: "relationship" | "import" | "reference" | "heuristic"
  description: string
}

export interface PatternFinding {
  rule: PatternRule
  engine: string                 // which engine produced it (provenance)
  severity: PatternSeverity
  confidence: number             // 0..1
  location: { file: string; line: number; symbol?: string }
  linesOfCode: number            // exact indexed span (line_end - line_start), 0 if unknown
  description: string
  remediation: string            // evidence-aware, never "safe to remove"
  evidence: PatternEvidence[]
  limitations: string[]          // known false-positive classes for this finding
}

export interface PatternReport {
  findings: PatternFinding[]
  provenance: EvidenceProvenance
  summary: {
    total: number
    byRule: Record<string, number>
    scannedSymbols: number
    scannedFiles: number
    truncated: boolean
    // M57.T3 (#791): census over the FULL candidate set (not just the returned
    // page) so a caller can bound the page without losing the aggregate counts.
    candidatesTotal: number
    candidatesByRule: Record<string, number>
    candidatesAverageConfidence: number
    /**
     * Why the candidate set is the size it is. Every candidate the scan
     * discarded, by reason. A report that says "0 findings" is only honest if
     * the reader can see whether that is because nothing was dead or because
     * everything was suppressed; this makes the second case distinguishable
     * from the first. Optional: a producer that does not account for its own
     * suppressions omits it rather than reporting zeros it did not measure.
     */
    suppressedByReason?: Record<string, number>
    /**
     * PATT-013: how many class-like symbols the OWNER CASCADE cleared, and over how
     * many member→owner pairs it ran.
     *
     * A class can be consumed entirely through its members (`OrderColors.placed`
     * targets the property `placed`, not the class), so without this fold a class the
     * repository demonstrably uses reads as an orphan. The fold is the same one
     * `bb_graph`/`bb_visualize` publish as `considered.ownerCascade`. It is declared
     * here so a class ABSENT from the census is attributable to a member edge rather
     * than silently missing.
     *
     * `foldedClasses` counts only owners newly cleared by the fold. A member's usage
     * clears its owner ONLY when the consumer sits outside the owner family — the
     * class consuming its own fields proves nothing, and folding on that measured 61
     * over-clears before the rule was tightened.
     */
    /**
     * PATT-015: import-channel attribution, including how much of the file-clearing
     * came from the `brain_import` fallback rather than the `imports` relationship row.
     *
     * The relationship row's `source_symbol_id` can be NULL on every row of a project
     * (measured: 200 of 200 on a freshly indexed TypeScript fixture), which makes the
     * file channel inert while `brain_import.file_id` holds the importer on every row.
     * `filesClearedByBrainImportFallback` reports how much that mattered, so "both
     * channels agree" and "one channel is dead" are distinguishable in the answer.
     */
    importResolution?: {
      rowsSeen: number
      attributedToASourceFile: number
      unattributed: number
      resolvedToAFile: number
      filesClearedByImport: number
      filesClearedByBrainImportFallback: number
    }
    /**
     * PATT-016: per-language CALL RESOLUTION, weakest language first.
     *
     * Orphan detection is "no inbound edge", so its precision is bounded by how many
     * edges the analyzer resolved. On the reference SampleApp index that rate ranges
     * from 95.6% (sql) to 12.5% (tsx); a language at 12.5% cannot produce a trustworthy
     * census. `rate` is resolvedReferences / namedReferences for the language's own
     * outgoing usage rows. Sorted weakest-first because the language a reader most needs
     * to discount is at the top of the list, not the one with the most rows. A language
     * with no usage rows is absent rather than reported as 0%, because "no references at
     * all" and "no resolution" are different facts and only one of them is a warning.
     */
    callResolution?: {
      byLanguage: Array<{
        language: string
        namedReferences: number
        resolvedReferences: number
        rate: number
      }>
      weakestLanguage: string | null
      languageCount: number
    }
    ownerCascade?: {
      foldedClasses: number
      membersWithAClassOwner: number
      relationshipType: string
      rule: string
    }
  }
}

export interface OrphanOptions {
  rules?: PatternRule[]
  minConfidence?: number
  maxResults?: number
  includeTests?: boolean
}

// Security (taint-flow) contracts — brain_taint_flow is the primary evidence.

export type SecurityMode = "findings" | "flow" | "summary" | "hotspots"

export type FlowState = "confirmed" | "mitigated" | "unresolved" | "source_only"

export interface FlowNode {
  symbolId: string | null
  name: string | null
  file: string | null
  line: number | null
}

export interface SecurityEvidenceItem {
  kind: "taint_flow" | "source_scan"
  description: string
}

export interface SecurityFindingV2 {
  id: string
  vulnerabilityType: string        // normalized (e.g. sql_injection)
  label: string
  severity: "critical" | "high" | "medium" | "low" | "unknown"
  confidence: number               // 0..1, calibrated by flow state
  state: FlowState
  file: string | null
  line: number | null
  symbol: string | null
  language: string | null
  sourceType: string | null
  sinkType: string | null
  source: FlowNode
  sink: FlowNode
  path: FlowNode[]                 // fully resolved intermediate nodes (id+location)
  crossLanguage: boolean
  mitigated: boolean
  evidence: SecurityEvidenceItem[]
  limitations: string[]
}

export interface SecurityHotspot {
  /**
   * Identity of the hotspot. `kind: "file"` → a project-relative path.
   * `kind: "symbol"` → `<file>::<name>`, because a bare name is ambiguous:
   * measured on one real index, 213 of 1,433 finding symbol names spanned more
   * than one file and the top hotspot was `main` across 223 files. Use `name`
   * for the bare symbol.
   */
  key: string
  kind: "file" | "symbol"
  /** Bare symbol name; absent for file hotspots. */
  name?: string
  findings: number
  maxSeverity: "critical" | "high" | "medium" | "low" | "unknown"
}

export interface SecuritySummaryV2 {
  total: number
  bySeverity: Record<string, number>
  byType: Record<string, number>
  byState: Record<FlowState, number>
  crossLanguage: number
  scannedFlows: number
  deduplicatedFlows: number
  /**
   * Deduplicated findings omitted by the `maxResults` cap. `0` means the report
   * is complete. `deduplicatedFlows` is the pre-cap census and `total` is what
   * was returned, so a caller that reads only `total` cannot tell a capped scan
   * from a small one — this is the field that tells them.
   */
  truncatedFindings: number
}

export interface SecurityReport {
  findings: SecurityFindingV2[]
  summary: SecuritySummaryV2
  hotspots: SecurityHotspot[]
  provenance: EvidenceProvenance
}

export interface SecurityOptions {
  mode?: SecurityMode
  minConfidence?: number
  includeMitigated?: boolean
  includeUnresolved?: boolean
  maxResults?: number
}

// Test intelligence (static, evidence-based) contracts.
// Static evidence links test-file symbols to production symbols via the
// relationship graph. It does NOT prove runtime execution or line coverage.

export type TestEvidenceKind = "direct_call" | "reference" | "import"

export interface TestLink {
  testSymbolId: string
  testSymbolName: string
  testFile: string
  evidence: TestEvidenceKind
  relationshipType: string
  confidence: number   // direct_call > reference > import
}

export interface TestMappingEntry {
  symbolId: string
  name: string
  symbolType: string
  file: string
  line: number
  complexity: number
  gravity: number
  /** At most DEFAULT_MAX_LINKS rows. `strongestEvidence` and every summary
   *  count are computed from the COMPLETE set, so a trimmed entry still says
   *  how strongly this symbol is tested. Absent when nothing was trimmed. */
  links: TestLink[]
  linksTruncated?: boolean
  strongestEvidence: TestEvidenceKind | "none"
}

export interface TestMappingReport {
  entries: TestMappingEntry[]
  provenance: EvidenceProvenance
  summary: {
    productionSymbols: number
    /** Symbols the documented population filter removed — noise paths and noise
     *  symbol names. So `productionSymbols + excludedAsNoise` is the store's
     *  population under this mode's own filter, and a reader can check it
     *  instead of taking it on trust. */
    excludedAsNoise: number
    /** How many entries this answer returned, against the population above. */
    returned: number
    truncated: boolean
    testedSymbols: number
    untestedSymbols: number
    testFiles: number
    scannedTestSymbols: number
    evidenceLinks: number
    /** The path scope this report was computed over, normalized, or `null` for
     *  the whole project. ANLZ-003 fixed this for `test_quality`; the same gap
     *  existed on this mode, which echoed nothing — so a call scoped to a path
     *  that matches nothing answered an empty page indistinguishable from a
     *  project with no tests. */
    scope?: string | null
    /** True when a scope was applied and matched nothing. */
    scopeEmpty?: boolean
  }
}

export type TestGapCategory =
  | "no_evidence"
  | "weak_evidence"       // only reference/import, no direct call
  | "indirect_only"       // reached only via transitive graph, not directly

export interface TestGap {
  symbolId: string
  name: string
  symbolType: string
  file: string
  line: number
  category: TestGapCategory
  complexity: number
  gravity: number
  riskScore: number       // ranking: complexity + gravity weighting
  recommendation: string
}

export interface TestGapReport {
  gaps: TestGap[]
  provenance: EvidenceProvenance
  summary: {
    /** The production-symbol population this mode scanned — the SAME number
     *  `test_mapping` reports as `productionSymbols`, so the two modes can be
     *  compared. */
    productionSymbols: number
    /** How many GAP rows exist: `productionSymbols - directlyTested`. Named
     *  `total` for compatibility, but it is a count of gaps, NOT of production
     *  symbols. The two used to be indistinguishable: on the atlas corpus the
     *  modes answered 169 and 163 under names that read as one question, and
     *  nothing in either payload said how they relate. */
    total: number
    /** Production symbols excluded because a test calls them directly — the
     *  difference between the population and the gap count. */
    directlyTested: number
    /** Symbols the population filter dropped as noise. */
    excludedAsNoise: number
    /** How many gap rows this answer returned, against `total`. */
    returned: number
    truncated: boolean
    /** The path scope this report was computed over, normalized, or `null` for
     *  the whole project — see the note on `TestMappingReport.summary.scope`. */
    scope?: string | null
    /** True when a scope was applied and matched nothing. */
    scopeEmpty?: boolean
    byCategory: Record<string, number>
    highRisk: number
  }
}

export interface TestImpactReport {
  target: string
  found: boolean
  /** A test-file symbol that reaches the target, with HOW it reaches it.
   *
   *  `relationshipType` is the stored kind and `evidence` is its classified tier
   *  — the same pair `TestLink` carries, for the same reason. `depth` alone is
   *  not the fact a reader needs: depth 0 means the row names the target itself,
   *  and the walk that produced these entries used to see EVERY stored kind, so
   *  `testSuggestions` published depth 0 as `direct_call` at 0.85 confidence
   *  whether the row behind it was a `calls` row or a `contains` row — and
   *  `contains` runs parent → member, so a test class that CONTAINS the target
   *  was reported as a direct test dependency of it. The walk now sees only the
   *  kinds this engine can classify (`TEST_IMPACT_KINDS`), and each entry names
   *  the kind it was found through rather than leaving the reader to infer it. */
  directTests: Array<{ testSymbol: string; testFile: string; depth: number; relationshipType: string; evidence: TestEvidenceKind }>
  indirectTests: Array<{ testSymbol: string; testFile: string; depth: number; relationshipType: string; evidence: TestEvidenceKind }>
  affectedTestFiles: string[]
  truncated: boolean
  /** What the walk returned, against what it found, and WHICH bound fired.
   *  This mode refuses `limit`, so without this object `truncated: true` named no
   *  bound at all (measured on the reference index: truncated with 0 rows and no
   *  explanation). `timeBudgetMs`/`depthCap` are declared limits; `returned` is
   *  `directTests.length + indirectTests.length` and `total` is the set the walk
   *  produced before any cap. Optional for compatibility. */
  summary?: {
    returned: number
    total: number
    truncated: boolean
    truncationReason: string | null
    timeBudgetMs: number
    timeBudgetExhausted: boolean
    depthCap: number
    /** P1-3 completion: caller edges from test files that FAILED the test-link
     *  contract are counted per reason and excluded from test impact. */
    unvalidatedLinks?: number
    /** Stored test edges folded into an existing (target, test-symbol) link
     *  because they described the same evidence — a call and a reference to the
     *  same test, or one call recorded by two scan passes. Declared so the link
     *  count is readable: without it the 20-link cap looked exhausted by real
     *  tests when it was being spent on repeats. */
    consolidatedLinks?: number
    unvalidatedByReason?: Partial<Record<string, number>>
  }
  truncationReason?: string | null
  provenance: EvidenceProvenance
  // Runtime coverage is a SEPARATE field; only populated from a real artifact.
  runtimeCoverage: { available: false } | { available: true; percent: number; source: string }
}

export interface TestIntelOptions {
  maxResults?: number
  includeMethods?: boolean
  maxDepth?: number
  /** Scope the report to production symbols under this project-relative path prefix. */
  filePath?: string
}

// ============================================================================
// Test quality & suggestions (M9.11) — verify-driven, capability flags only.
// The static metric semantics live in docs/BB_TEST_QUALITY.md (methodology).
// ============================================================================

export type TestSuggestionAction =
  | "extend_existing_test"
  | "create_test"
  | "review_deleted_symbol_coverage"

export interface TestQualityIssue {
  category: string                              // e.g. no_assertion_signal
  description: string
}

export type TestQualityDimensionId =
  | "assertions"
  | "mocking"
  | "error_handling"
  | "parameterization"
  | "docs"
  | "fixtures"

/** A single independently-measured dimension. Never a multiplier of an overall score. */
export interface TestQualityDimension {
  id: TestQualityDimensionId
  supported: boolean
  /** Normalized 0..1, or null when node has no branches to measure (relevant-not-applicable). */
  relevance: number | null
  /** Observed modifier (accumulated bonus/penalty), or null when not measured. */
  evidenceStrength: number | null
  /** 0..1 penalty-signal share, or null when not measured. */
  penaltyPotential: number | null
  /** Strongest observed basis symbol, or null. */
  observedAnchor: string | null
  /** Confidence 0..1, or null when not measured/unknown. */
  confidence: number | null
}

export interface TestQualityFile {
  relativePath: string
  /** Weighted mean of measured dimensions only, or null when unknown. */
  overall: number | null
  dimensions: TestQualityDimension[]
  unsupported: string[]
  issues: TestQualityIssue[]
  strengths: string[]
}

export interface TestQualityReport {
  files: TestQualityFile[]
  aggregate: { mean: number | null; perDimension: Record<string, number | null> }
  provenance: EvidenceProvenance
  summary: {
    filesWithContent: number
    filesUnknown: number
    unsupportedDimensionCount: number
    /** Rows this answer returned, the population they were drawn from, and
     *  whether the list was cut. `limit` bounds the files analysed AND the files
     *  returned; before these fields existed the list was unfiltered (measured:
     *  `limit: 1` answered 3 rows) and a page was indistinguishable from the
     *  whole corpus. Optional for compatibility — the shipped engine always sets
     *  them. */
    returned?: number
    totalFiles?: number
    truncated?: boolean
    /**
     * The path scope this report was computed over, normalized (trailing
     * slashes stripped), or `null` for the whole project.
     *
     * ANLZ-003: a scoped call answered `totalFiles: 0` and echoed nothing,
     * which is byte-identical to "this project has no test files" — the report
     * could not be told apart from the empty one it shielded. `dependencies`
     * already publishes `summary.scope`; the test-intel modes did not, so the
     * same question got a different answer shape from two modes of one tool.
     * The scope is published whether the scope matched files or not, because
     * "no test files UNDER lib/bloc" and "no test files ANYWHERE" are
     * different facts and only the scope tells them apart.
     */
    scope?: string | null
    /**
     * True when a scope was applied and it matched nothing. Distinguished from
     * an unscoped project with zero test files so a caller can tell a wrong
     * path from a project with no tests — the two cases the pre-fix answer
     * conflated.
     */
    scopeEmpty?: boolean
  }
}

export interface TestSuggestionActionItem {
  action: TestSuggestionAction
  evidence: { evidenceKind: TestEvidenceKind; confidence: number; testFile?: string; testSymbol?: string }
  /** "existing_test_ref" | "expected_convention" | "dangling_impact_edge" | "naming_fallback" */
  targetBasis: string
  priority: "critical" | "high" | "medium" | "low"
  estimatedEffort: "small" | "medium" | "large"
  text: string                          // recommendation text only; NO generated test code
}

export interface TestSymbolChangeSuggestion {
  symbolId: string
  symbolName: string
  filePath: string                      // "" when deletion removed the file scope
  changeType: "added" | "modified" | "deleted"
  blastRadius: number                   // unique reachable caller count from graph engine
  actions: TestSuggestionActionItem[]
  namingFallback: boolean
}

export interface AffectedTestEntry {
  testSymbol: string
  testFile: string
  depth: number
  changedSymbol: string
  /** The kind the test reaches the changed symbol through, and its classified
   *  tier — carried through from `TestImpactReport` so an "affected test" row is
   *  auditable without a second call (see that type's comment for why depth
   *  alone was not enough to say how). */
  relationshipType: string
  evidence: TestEvidenceKind
}

export interface TestSuggestionsReport {
  changedSymbols: TestSymbolChangeSuggestion[]
  /** Existing tests affected by changed production symbols (recommended first). */
  affectedExistingTests: AffectedTestEntry[]
  unknowns: string[]
  summary: { actionCount: number; extendExisting: number; createNew: number }
}

// ============================================================================
// Analysis runs and finding history (M9.12).
// ============================================================================

export type AnalysisRunKind = "security" | "patterns" | "test" | "analyze" | "health"
export type AnalysisRunStatus = "running" | "completed" | "failed"
export type AnalysisFindingState = "open" | "resolved" | "suppressed" | "reopened" | "mitigated" | "stale"

export interface AnalysisRunRecord {
  id: string
  projectId: ProjectID
  kind: AnalysisRunKind
  status: AnalysisRunStatus
  engineVersion: string
  inputHash: string
  startedAt: number
  completedAt: number | null
  findingCount: number
  error: string | null
}

export interface AnalysisFindingRecord {
  id: string
  projectId: ProjectID
  kind: AnalysisRunKind
  fingerprint: string
  rule: string
  title: string
  severity: string
  state: AnalysisFindingState
  confidence: number | null
  evidence: unknown[]
  /** Stable location identifier (file:line or symbol), used in dedup key. */
  location: string | null
  /** Known false-positive classes for this finding; retained alongside evidence. */
  limitations: string[]
  /** Per-finding provenance identity (evidence class + engine + version). */
  evidenceClass: string | null
  engine: string | null
  engineVersion: string | null
  firstSeenAt: number
  lastSeenAt: number
  resolvedAt: number | null
  suppressedAt: number | null
  mitigatedAt: number | null
  occurrenceCount: number
}

export interface AnalysisFindingOccurrence {
  id: string
  findingId: string
  runId: string
  state: AnalysisFindingState
  location: string | null
  evidence: unknown[]
  limitations: string[]
  evidenceClass: string | null
  engine: string | null
  engineVersion: string | null
  observedAt: number
}

export interface AnalysisRunInput {
  projectId: ProjectID
  kind: AnalysisRunKind
  input?: unknown
  engineVersion?: string
  retentionDays?: number
}

export interface AnalysisFindingInput {
  fingerprint?: string
  rule: string
  title: string
  severity: string
  confidence?: number | null
  evidence?: unknown[]
  location?: string | null
  limitations?: string[]
  evidenceClass?: string
  engine?: string
  engineVersion?: string
  state?: AnalysisFindingState
}

export interface AnalysisRunReport {
  run: AnalysisRunRecord
  findings: AnalysisFindingRecord[]
  newFindings: number
  repeatedFindings: number
  resolvedFindings: number
  reopenedFindings: number
  staleFindings: number
  // All findings read back in deterministic order (state priority ASC, last_seen_at DESC, fingerprint ASC).
  orderedFindings: AnalysisFindingRecord[]
}

export interface AnalysisHistoryReport {
  runs: AnalysisRunRecord[]
  findings: AnalysisFindingRecord[]
  summary: Record<AnalysisFindingState, number>
}

// ── M35.E1 (#581): the one staleness wire shape for every read tool ──
// Carried by read-mode JSON envelopes as `freshness`, with per-item
// `stale?: boolean` where the row shape has a file identity. Registered per
// tool+mode in the executable registry via descriptor.freshnessModes, so a
// mode must carry this block exactly when it is registered to.
// remediation is machine-stable text naming the real reindex interface —
// its exact forms live in FRESHNESS_REMEDIATION (src/brain/freshness.ts).
export interface StalenessEnvelope {
  fresh: number
  stale: number
  missing: number
  /** (stale + missing) / (fresh + stale + missing); 0 when nothing checked. */
  staleRatio: number
  /** sampled = subset of files checked; complete = every row's file checked. */
  mode: "sampled" | "complete"
  /** Actionable, machine-stable remediation; "" when nothing is stale. */
  remediation: string
}
