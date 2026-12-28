<!--
Author: Muhammad Ishaq Khan

WHAT THIS DOCUMENT IS — the hand-written guide to bb_cross_language: exactly which
  stored rows become facts, how member facts are attributed, what "declared
  absent" means, and the bounds a caller must read before trusting a quiet answer.
WHO IT IS FOR — anyone reading polyglot interop facts, and the gates that hold this
  page to the registry and the stored-row contract.
EDIT TOGETHER WHEN THIS CHANGES — src/mcp/tools/bb_cross_language/descriptor.ts,
  src/mcp/tools/bb_cross_language/handler.ts, src/lsp/cross_language_hover.ts,
  src/ast/cross-language-evidence.ts, and the tool's curation file.
-->

# Cross-language facts — stored rows, never inferences

`bb_cross_language` reports the cross-language relationship facts the indexer
stored for a name. Nothing here is inferred at read time: every emitted fact names
a `brain_relationship` row with `is_cross_language = 1`, filtered by the row's own
project id. The tool does not guess an edge, a bridge mechanism or a tier.

## Parameters

| Parameter | Type | Meaning |
| --- | --- | --- |
| `symbol` | string (required) | Symbol name to fetch facts for. `target`, `symbolName` and `query` are accepted spellings of the same option. |
| `limit` | number | Maximum facts returned (default 200, max 1000). Out-of-range, fractional or non-number values are refused, never clamped. `limit` governs FACTS; the per-name copy list has its own declared cap. |

## What an answer declares

- **`facts`** — the stored rows on the copies of the asked name. **`memberFacts`** —
  the rows on those copies' direct members. Every fact names both ends (`self` and
  `other`) with symbol, file, language and line, plus `rowId`, direction, bridge,
  evidence tier and confidence. The fact-shape invariant: `self` is the endpoint
  the STORED ROW names, so `pair` is always exactly `self.language → other.language`
  and a consumer can re-derive it. A member fact also carries `owner` (the copy it
  was attributed through) and `matchedMember`/`matchedMemberId`.
- **`copies`** — every indexed symbol carrying the name, with file, language, line
  and cross-row count, plus `ambiguous` and `ambiguityNote`. `copyCount` is always
  the TRUE total from its own query, never the length of a capped array, so
  ambiguity cannot be silenced by the copy cap.
- **Counts that name what they count**: `factCount` facts in this answer;
  `pairCount` distinct language pairs (`"java → kotlin"` is one pair however many
  rows carry it); `signatureCount` distinct (pair, direction, bridge, tier)
  signatures; `totalCountIfKnown` facts before the limit; `ownFactCount` /
  `memberFactCount` facts shown per section; `ownFactsTruncated` /
  `memberFactsTruncated` say which section the budget cut. `memberCount` is the
  distinct members that contributed a member fact BEFORE the limit, so it can
  exceed `memberFactCount`.
- **Declared absence** is a property of the STORE, not of the emitted facts, and
  it is published in MACHINE-READABLE form: whenever no fact was emitted the answer
  carries an `absence` object (never omitted, `null` only when facts were returned):

  | field | meaning |
  | --- | --- |
  | `declaredAbsent` | true only when the store was searched and holds no row for this name or any of its direct members |
  | `reason` | which empty this is: `no-stored-rows`, `excluded-by-row-filters`, or `phase-failed` |
  | `detail` | one sentence naming what was searched and what it found |
  | `caveat` | the phase-provenance warning, when the store's phase outcome is unrecorded or was skipped — kept SEPARATE so it cannot downgrade a measurement to "unknown" |
  | `storeSearched` | whether the store could be queried at all |
  | `rowsFound` | rows the store held for this name before any exclusion |

  `declaredAbsent` is true only when neither the copies nor their direct members
  hold a stored cross-language row, and `absenceNote` names the store it searched.
  A row that exists but cannot name a language pair is NOT absence: it is counted
  in `unpairableRowCount`, the empty fact set is explained in `pairlessRowNote`,
  and `storedRowCount` still reports it. **A MEASUREMENT outranks a statement about
  the instrument:** an unrecorded phase is a `caveat` beside a real
  `no-stored-rows`, because the search happened; only a FAILED phase makes the
  empty list genuinely uninterpretable.
- **Depth boundary**: `deeperDescendantRowCount` counts stored cross-language rows
  on descendants at depth 2 or deeper, in BOTH directions, and deliberately does
  not emit them as the owner's or the member's facts.
- **Truncation**: `truncated`, `truncationReason` and `totalCountIfKnown` when the
  limit bounded the facts; `collapsedRowCount` counts a row matched from both
  directions and emitted once.

## The member cascade, and where it stops

The member cascade is ONE LEVEL DEEP. A member's rows are reported as the
member's, with the owner named; a grandchild's rows are counted in
`deeperDescendantRowCount` and not cascaded. Ask about the descendant directly to
see them. `ownFactCount` and `memberFactCount` keep the two sections distinct, so
a member's edge is never absorbed into the symbol's count.

## What this tool deliberately does not do

- It does not infer a bridge. `bridge` is stored data; on indexed corpora almost
  every row carries the indexer's name-resolution placeholder, so a bridge value
  names how the row was minted, not a verified interop mechanism. A row with no
  stored mechanism renders a fixed "unnamed bridge" text rather than an invented
  one.
- It does not choose a copy for the caller. A name held by many symbols is
  answered as the UNION over all of them; every fact names the copy it came from,
  so an agent can narrow, but the tool never picks one on the agent's behalf.
- It does not compare languages: `pair` is derived from the two endpoint
  languages, and rows whose endpoints are equal or whose file has no detected
  language are counted as unpairable rather than emitted as facts.
- It does not turn absence into a project-wide claim: the absence note is scoped
  to one project, and the same name in another project may hold rows for it.

## Refusals

- Missing or blank symbol — refused, not defaulted.
- A symbol not found in the index — a declared error, not an empty set.
- `limit` outside 1..1000, fractional, or non-number — refused with the rule named.

## Measured cost

Warm p50/p95 on the declared tiers, measured with the compiled entry
(`node bin/bb`, startup subtracted — startup is **~1.2–1.7 s** on this machine and
is not this tool's cost):

| subject | work p50 | work p95 |
| --- | --- | --- |
| reference index (SampleApp, 981,122 relationships), `dispose` (223 copies) | **100 ms** | **304 ms** |
| same, in-process handler (statements only) | **69 ms** | 1,271 ms (one loaded outlier) |
| tiny fixture | 8.3 ms | 8.6 ms |
| synthetic 97-file single-language repo (absence path) | 38.9 ms | 59.7 ms |

The 2026-12-09 lane measured **11,476 ms** median for the same call; the raw runs
for both states are in `validation/tools/bb_cross_language/results/`
(`LATENCY-2026-12-10-after.json`). The three costs that made it slow were all
PROJECT-WIDE scans, not copy fan-out — the whole 223-copy scan costs 103 ms:

- the project-wide boundary join over the relationship table (~9.5 s),
- `COUNT(*) … COALESCE(is_cross_language, 0) = 1` (~8.1 s), and
- `MAX(time_updated) … COALESCE(…)` (~1.3 s).

The two COALESCE predicates were the worst because wrapping the column in a
function makes the predicate unindexable: SQLite ran `SCAN brain_relationship`
over 981,122 rows to answer a constant-time question. The index-backed spelling
`is_cross_language = 1` selects the identical rows (NULL and 0 both fail the test
in either form) and takes **32 ms** and **0.4 ms** respectively. The project-wide
denominator now comes from the phase record instead of a per-call scan, and
`projectBoundarySource` says so; when the record predates the field the answer
declares the denominator NOT ESTABLISHED (`null`) rather than paying 12–26 s to
guess it.

The fixture-tier numbers are the regression baseline. The by-name statements and
the depth count are index-driven on purpose; a naive form scanned the project's
820,040 relationship rows and took seconds per statement.

## Verifying this page

```bash
npx tsx script/verify-tool-docs.ts --only bb_cross_language
bun run script/m20/verify-cross-tool-parity.ts
bun run script/m65/verify-edge-kind-scoping.ts
```

## The second plane: stored bridge facts (`bridge`)

`facts` and `memberFacts` above are **resolved-edge rows** from `brain_relationship`
(`is_cross_language = 1`). A second, separate plane answers a different question —
which contract hand-offs connect this symbol across a language boundary:

- **`bridge.facts`** — rows from `brain_bridge_fact`: analyzer-emitted contract facts
  (route definition/request, channel invoke/handler, FFI declaration/definition,
  spawn, generated artifact, import) whose `from_name` is the symbol or whose
  `source_file` / `from_file` is one of the symbol's copies. Each carries
  `mechanism` (closed vocabulary: `import-path`, `include-chain`, `ffi`, `abi-link`,
  `subprocess`, `http-contract`, `generated-code`, `platform-channel`,
  `message-contract`, `schema-contract`), `role`, `evidenceKind` (ast / import-row /
  marker-comment / regex-fallback), `certainty` (declared / resolved / derived /
  candidate), the two endpoints (`fromKind`/`fromName`/`fromFile`/`fromLine`/
  `fromMethod` and the `to*` mirror), `contractKey`, `witness` and `line`.
- **`bridge.links`** — rows from `brain_bridge_link`, the cross-language pairings the
  shared pass derived from facts on the same contract key: `defineFactId`,
  `requestFactId`, `defineLanguage`/`requestLanguage` and `cardinality` (`1:1` or
  `M:N`). A link is a contract relationship, never a synthetic call edge. Only facts
  in different language families pair (`tsx` folds to `typescript`).
- **`bridge.factCount`**, **`bridge.linkCount`** and **`bridge.truncated`** — the
  fact total before the `limit` (the same limit as the facts budget), the link count
  among the shown facts, and whether the limit cut. **`bridge.declaredAbsent`** /
  **`bridge.absenceNote`** — whether any stored bridge fact names the symbol, kept
  separate from `declaredAbsent` (which is about the resolved-edge rows). A symbol
  with no bridge fact is absent on THIS plane even if the resolved-edge plane holds
  rows, and the reverse.
- **`bridge.clusterCoverage`** — the project's stack clusters (Flutter mobile,
  Flutter verification, Next.js full-stack, web backend, JVM interop, native
  bridge, IDL codegen, Node tooling): the cluster's present `languagesPresent`, its
  `mechanisms`, `coveredLanguages` and `missingLanguages`, plus project-wide
  `languagesWithoutFacts`, `factsByMechanism` and `linkCount`. A present language
  that emitted no bridge fact is NAMED, never left to look like "no bridges exist".
  `available` is false (not established, never zero) on a store written before the
  bridge tables existed.

`limit` bounds `bridge.facts` by the same value as the facts budget; `bridge.truncated`
says when it cut. The editor hover renders the same stored bridge facts in a separate
**bridge facts** section (both read through `src/lsp/bridge_facts.ts`).

For a whole project rather than one symbol, `bb bridges [dir] [--json]` prints the
bridge census: facts and links by mechanism, links by mechanism + cardinality,
activated clusters with covered and MISSING languages, and `languagesWithoutFacts`;
a store with no bridge tables reports `available: false` with `null` counts. The
mapping of what a bridge is and which languages emit facts is in
[`CROSS-LANGUAGE-BRIDGE-CONTRACT.md`](./CROSS-LANGUAGE-BRIDGE-CONTRACT.md). Bridge
hand-offs are also opt-in to the graph and impact tools: `bb_graph` and `bb_impact`
take `includeBridges: true` (default false — the call graph stays clean), which
emits labelled `bridge` edges / a separate `bridgeDependents` list and declares
whether the bridge plane was searched.

Gates: `validation/tools/bb_cross_language/verify-bridge-plane.ts` (seeded store,
10 checks), the shared contract gate `script/xl/verify-bridge-contract.mts` (33),
the lane gates (`verify-bridge-langs` 54, `verify-bridge-schema` 80,
`verify-bridge-broker` 36), `verify-graph-bridges` (17), `verify-cli-bridges` (19)
and the end-to-end fixture walk `verify-bridge-flow` (45).
