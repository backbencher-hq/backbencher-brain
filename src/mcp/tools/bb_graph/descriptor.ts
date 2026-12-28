// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the executable descriptor for bb_graph: name, description,
// input schema, modes, defaults and examples. It is the contract authority the
// generated page and docs/data/public-tools.json are rendered from.
// WHICH TOOL IT SERVES — bb_graph (mutability read, requiresIndex true,
// modes: graph).
// WHY IT IS SHAPED THIS WAY — every default and every refusal the handler
// performs is stated here, and nothing is stated that the handler does not do:
// the depth default is the engine's own, the filter answer is named as the
// fields the payload publishes it in, and the kind list is the engine's whole
// default set. A descriptor that promises a mode, default or bound the code does
// not honour is a lie the generated documentation repeats.
// WHERE ITS EVIDENCE LIVES — docs/data/public-tools.json, docs/tools/bb_graph.md,
// validation/tools/bb_graph/** (AUDIT.md, LATENCY.json).
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/mcp/tools/bb_graph/handler.ts,
// script/tool-docs/curation/bb_graph.ts, docs/tools/bb_graph.md (generated),
// docs/GRAPH_ENGINE.md.
// CONTRACTS IT MUST NOT BREAK — declared bounds, declared absence, the read/write
// boundary, and the no-regex policy.
// ─────────────────────────────────────────────────────────────────────────────

import type { ToolDescriptor } from "../types"

export const descriptor: ToolDescriptor = {
  name: "bb_graph",
  description:
    "Per-symbol dependency graph over the canonical graph engine: callers, callees, per-edge evidence tier (structural/import_based/usage_contextual/reference_qualified/inferred), the stored evidence class and resolution basis behind each tier, confidence, and cross-language edge count. SCOPE IS DECLARED: a bare name is not a unique identifier, so the answer states WHICH copy it is about and how many others carry the name — `summary.rootMatch { requested, via, nameMatches, picked, disambiguatedBy }` (the same shape `bb_impact` publishes), `summary.scope { aggregation: \"single-copy\", ambiguousCrossCopies }`, and `summary.crossCopy { nameMatches, copiesMeasured, copiesMeasuredCapped, callersAcrossCopies, pickedCallers, pickedRank }`. The edge sets are ONE copy's and are NEVER unioned across same-named symbols, because separately-declared symbols in different files are not one dependent set; the copies are counted so a total reads as a fraction of the name rather than as the whole of it, and `file` names a specific copy. Same engine and tier rules the editor graph panel uses; truncated traversals are declared with a reason, never silent. Traversal semantics: a relationship stored against any member of a class (a method call, an inherited behavior) is attributed to the owner class, so caller/callee sets include the owner-family level — every edge still traces to a stored relationship row and states whether it matched the symbol itself or one of its members. Each edge's `rowId` is the stored relationship key with its leading '<projectHash>:rel:' removed, and each endpoint's `id` is the stored symbol key with its leading '<projectHash>:' removed — both prefixes are constant within one answer, and `root.id` carries the FULL stored form, so '<projectHash>' is the segment before its first ':' and prepending it (plus ':rel:' for a rowId) reconstructs the store key exactly. An `ext:` id has no such prefix and is returned whole. The graph is READ from a read-only index handle: asking a question cannot mutate the index. Measured on this repository's reference index (11,440 files, 310,423 symbols, 820,040 stored relationships), a default call answers in 22-355 ms p95 depending on the symbol's degree, where the same call took 131 s before the engine's cascade and arm queries were rewritten to seek their indexes.",
  inputSchema: {
    type: "object",
    properties: {
      symbol: { type: "string", description: "symbol name to root the graph at (`target`/`symbolName`/`query` are accepted as aliases). Required; a blank name is refused as missing. An unknown name is refused after the resolver's declared containment fallback runs: that fallback is a substring scan, and on the 11,440-file reference index it costs about 5 s before answering not-found. It is a documented step of the resolver, not a silent budget breach; an exact-name miss does not run it. A name is not a unique identifier: the answer is about the one copy the resolver picked and DECLARES the others in `rootMatch`/`scope`/`crossCopy` (see below), never unioning same-named symbols from different files." },
      file: { type: "string", description: "Exact indexed project-relative or absolute file path for disambiguating the root symbol. With this option, the symbol must match by name within that file. When a name is stored many times this is the ONLY way to ask about a specific copy: the answer then reports `rootMatch.disambiguatedBy: \"file\"`." },
      maxDepth: {
        type: "number",
        description: "traversal depth bound (default 5, max 10). Must be a whole number: a fractional depth is refused rather than floored.",
      },
      direction: {
        type: "string",
        enum: ["callers", "callees", "both"],
        description:
          "which side to traverse (default both). 'callers' answers \"who depends on this\" and skips the callee walk entirely — on a real index that is the difference between 1 edge and 37 in the same payload.",
      },
      relationshipTypes: {
        type: "array",
        items: { type: "string" },
        description:
          "stored relationship kinds to include. Default: EVERY kind the index stores (calls, extends, implements, uses, instantiates, overrides, contains, references, imports, exports, decorates, renders, mixes_in, part_of) — deliberately not narrowed, because a narrower default silently drops a fifth of the graph and cannot descend a class hierarchy: 'contains' is the parent-to-member edge, so excluding it means a traversal rooted at a class cannot reach that class's own methods. The cost is size — the type-level 'uses'/'references'/'contains' rows are roughly half of what a typical index stores, so a hub symbol's default answer is 2.5-4.8x larger than a filtered one (measured: lodash 487 KiB against 101 KiB, ripgrep 795 against 321). Pass relationshipTypes: ['calls'] for the pure call graph, or ['implements'] to see only interface satisfaction. A kind you do not list is never reported; a filter you supply is a REQUEST, not a bound — it is reported in `summary.filterNarrowed` and `summary.filterReason` (never in `truncationReason`, which is reserved for bounds), and the kinds actually searched come back in `summary.scope.relationshipTypes`.",
      },
      includeCrossLanguage: {
        type: "boolean",
        description:
          "include edges the indexer marked cross-language (default true). Set false for a single-language view; the rows removed BY REQUEST are counted in `summary.crossLanguageExcluded` per direction, so an empty set beside a non-zero count is a request, not an empty store.",
      },
      includeBridges: {
        type: "boolean",
        description:
          "OPT-IN bridge plane (default false). When true, every symbol the walk visits is also checked against stored `brain_bridge_link` + `brain_bridge_fact` rows, and each link touching it is emitted as a labelled `bridge` edge (`relationshipType: \"bridge\"`, with `bridgeMechanism`, `contractKey`, `cardinality`, `bridgeEndpoint`, `bridgeWitness` and `bridgeFactLine`) in the callers/callees lists, counted under `summary.edgesByType.bridge` and `summary.bridgeEdges`. The default call graph is untouched: `summary.bridgesIncluded: false` and `summary.bridgeEdgesExcluded.notSearched: true` say the plane was NOT searched, so `bridgeEdges: 0` is never read as 'no bridges exist'. A bridge is a contract hand-off, not a resolved call, and `rowId` on a bridge edge is the stored `brain_bridge_link` id, not a `brain_relationship` row.",
      },
      timeBudgetMs: {
        type: "number",
        description:
          "wall-clock ceiling for the whole walk in milliseconds. DEFAULT 0 = NO clock bound: every other bound on this answer is a function of the DATA (edgeLimit, the 50-symbol per-direction fan-out, maxEdges, maxDepth), so the default answer is complete over them and byte-identical on a re-run. Pass a value only to cap latency, and know what you are buying: the ceiling is checked BETWEEN statements and never inside one — a SQLite statement cannot be interrupted — so a run that hits it returns a SAMPLE of the set. The sample is declared, never silent: `summary.timeBudgetExhausted` is true and `walk-time-budget-exhausted` is among `summary.truncationReasons`. There is no value that makes a clock-bounded answer reproducible; if you need the whole set, leave this unset",
      },
      maxEdges: {
        type: "number",
        description:
          "hard cap on the number of edges in the WHOLE answer, across both directions and all depths (default 1000, max 5000; whole numbers only). `edgeLimit` bounds one query and this bounds the answer; their product is what a caller receives. Reaching it is declared as `total-edge-limit` with the value in `summary.maxEdges`. Raise it for a hub symbol, lower it for a quick shape check — a value below `edgeLimit` IS honored (the answer stops at it and says so), so `maxEdges` is the knob for \"just show me the shape\"",
      },
      edgeLimit: {
        type: "number",
        description:
          "Per-symbol call-site limit for one edge query (default 200, max 5000; whole numbers only). Reaching it is declared in `summary.truncated` with `summary.truncationReason` and the root's true count in `summary.callersIfUncapped`/`summary.calleesIfUncapped` — the limit is never a silent cap. RAISING IT CAN REDUCE THE DELIVERED PAGE, and that is not a contradiction: a larger site allowance lets the walk produce MORE edges (`totalCallers`/`totalCallees` rise), and the TRANSPORT budget then has more to drop, so the page may shrink. `summary.truncated` is what says which bound bound you — read `truncationReasons` for `payload-byte-budget-exhausted` (the transport cut) before concluding that the site cap is what limited the answer.",
      },
    },
    required: ["symbol"],
  },
  mutability: "read",
  requiresIndex: true,
  modes: ["graph"],
  aliases: [],
  deprecated: false,
  documentation: {
    category: "graph",
    summary: "Per-symbol graph with per-edge evidence tiers — the agent view of the editor's graph panel.",
    defaults: { maxDepth: 5, direction: "both" },
    examples: [
      { symbol: "handleRequest" },
      { symbol: "handleRequest", maxDepth: 8 },
      { symbol: "handleRequest", direction: "callers" },
      { symbol: "Handler", relationshipTypes: ["calls"] },
    ],
  },
}
