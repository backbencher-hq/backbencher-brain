<!--
Author: Muhammad Ishaq Khan

WHAT THIS DOCUMENT IS — the Lead's READ-ONLY review of the sixteen public bb tools before any
repair work begins: what the project is, what was measured, the confirmed defects, why the
existing gates stay green, and the proposed 4-slot work order.
WHO IT IS FOR — the repository owner (sign-off) and the permanent per-tool owners (their brief).
EDIT TOGETHER WHEN THIS CHANGES — docs/tools-campaign/CHARTER.md, docs/tools-campaign/LEAD-FINDINGS.md.
STATUS — review only. No tool source was modified. Every defect below names the command that
produced it or the file:line that holds it.

> **The living version of this review is [`docs/TOOLS-LEDGER.md`](./TOOLS-LEDGER.md).** That
> ledger is the durable, permanent record: one section per tool, one row per defect, a stable
> request id, and the fixed/verified state. This document is the narrative evidence pass that
> seeded it; work from the ledger.
-->

# Tools review — 2026-12-08

## 1 · What this project is

`@backbencher/brain` v0.2.4 (`bb`) is a local-first code-intelligence engine. It parses a
repository with Tree-sitter (50 analyzers) into one SQLite database per project, then answers
from stored facts — symbols, relationship edges with call sites, evidence tiers, taint leads,
embeddings, cross-language bridges — instead of from text matching.

Two surfaces ship: an MCP server (`bb mcp`, stdio) exposing **16 tools**, and an LSP 3.18 server
(`dist/lsp/server.js`) for editors. The 16 tools are declared once in
`src/mcp/tool-registry.ts` and each lives in `src/mcp/tools/<tool>/{descriptor,handler}.ts`
(≈5,000 lines total) over engines in `src/intelligence/**`.

The product's stated rule, repeated across docs, is that **an answer declares its own limits**:
freshness (`fresh`/`stale`/`missing`), bounds (`totalCountIfKnown`, `truncated`), and declared
absence with a reason instead of an empty set. That contract is what most defects below break.

## 2 · Environment facts that shape everything

| Fact | Evidence |
|---|---|
| The global `bb` binary is a **symlink into this checkout** (`bin/bb` → this tree), so the MCP server under test runs this working tree's `dist/`. | `readlink -f $(which bb)` |
| `npx tsc --noEmit` is **clean**; the last recorded gate sweep (Nov 5) was **155/155 green**. | `npx tsc --noEmit`; `validation/release/VERIFY-TOOLS.json` |
| **`dist/` was rebuilt at 20:45 today and is internally consistent**, but a *long-lived* MCP server started before that rebuild still holds the old module graph. | see §3 |
| The read tools under test were pointed at `<corpus-root>/SampleApp` (5,710 files · 262,865 symbols · 980,916 relationships), **not** this repo — the DSH profile pins `bb mcp --dir <corpus-root>/SampleApp`. | `~/.dsh/profiles/web/cordis.patch.yml:160-168` |

**The tree is being edited concurrently.** During this review `src/ast/engine.ts`,
`src/ast/real-ruby-analyzer.ts` and a new `src/ast/lexical-name-normalisation.ts` changed
(21:57–22:14), and `src/` also carries ~190 untracked entries from other lanes. None of it is
this review's — this document is the only file the review wrote. It matters for scheduling: a
`dist/` rebuild must happen on a settled tree, or campaign work will be compiled together with a
half-finished analyzer.

**Why the owner sees "all the tools are broken".** In this session, calls through the MCP door
failed with:

```
Cannot find module '.../dist/symbol-search-ZGS2HCI5.js' imported from .../dist/chunk-XKWZRCGQ.js
```

while the same tool invoked through the CLI succeeded. `dist/` contains
`symbol-search-PKSAUWIU.js` (the current hash), not `-ZGS2HCI5` (the pre-rebuild hash). This is a
stale-process failure, not a code failure: **after any `npm run build`, every open MCP session
must be restarted or every tool fails.** That is finding #1 because it is the one that makes the
whole surface look dead at once, and it will recur on every rebuild during this campaign.

## 3 · Verdict per tool

Deep review (own written report + Lead re-verification): **8 tools**.
Smoke/contract test only: **8 tools**.

| # | Tool | Verdict | Headline |
|---|---|---|---|
| 1 | `bb_search` | **defective** | regex mode returns false "no results" (3–4/10 runs); `symbols.totalMatches` is a lower bound that moves with the page; `offset` silently ignored when `limit` omitted |
| 2 | `bb_ask` | **defective** | semantic path cannot run (coverage floor + 2 s ceiling vs ~6 s provider); on fallback it reports `totalMatches=0` for 5,553 real matches, and states a cause it did not measure |
| 3 | `bb_health` | **defective** | `healthy:true` unless `integrity:true` was passed, so the documented void rule is conditional; `isIncomplete` contradicts the report's own `derivedStatus`; `~0 of 36985 estimated` printed beside a census of 97 |
| 4 | `bb_patterns` | **defective** | `limit` does not bound the scan — 2 rows costs 53–89 s; no time budget anywhere; doc quotes 3.5 s while its own `LATENCY.json` T2 says `FAIL … 33.7 s` |
| 5 | `bb_security` | **works** | correctly declares itself lexical-only, not a vulnerability scanner |
| 6 | `bb_visualize` | **defective** | `originalNodes`/`originalLinks` are a function of `maxNodes` (6→784); page order changes with page size; `nextOffset` stops early and loses rows |
| 7 | `bb_migrate` | **works** | unknown target language is refused honestly (`unsupported-target`, `NO PLANS WERE PRODUCED`) |
| 8 | `bb_analyze` | **defective** | the shipped example `{"mode":"impact","limit":50}` is refused by its own tool; `callers` silently caps at depth 3 where `bb_graph` defaults to 5 |
| 9 | `bb_doc` | **works** | all 7 modes return cited, bounded documents; honest "no evidence for Tests" |
| 10 | `bb_edit` | **works** | dry-run writes nothing; refusals correct; real update + auto-reindex verified |
| 11 | `bb_index` | **works** | refuses missing path, out-of-project path, and `mode:post` on a file, each with a named reason |
| 12 | `bb_graph` | **defective** | **false truncation**: declares `caller-depth-cap-reached` when nothing was cut; unknown `relationshipTypes` reported as searched |
| 13 | `bb_impact` | **works** | declares absence honestly — `excluded-by-relationship-filter`, counts the 3 rows it did not count |
| 14 | `bb_cross_language` | **defective** | exact-name-only resolver (cannot resolve `Class.method`, wrong case, or `processPayment` where `_processPayment` exists); **91–120 s per call**; one evidenced `import-path` row demoted to "spelling collision" |
| 15 | `bb_annotate` | **works** | stores with correct `author_class: agent` provenance |
| 16 | `bb_annotations` | **works** | round-trip verified; name-level vs path-level filtering behaves |

## 4 · Confirmed defects, by severity

Each item below was reproduced by the Lead (command run or file:line read), not taken from a
teammate report alone.

**Critical**
1. **Stale MCP process after rebuild** → every tool fails with module-not-found (§2).
2. **`bb_cross_language` is unusable at scale** — 91–120 s per call on a 5,710-file project
   (`run_probe` 120.12 s, `_val` 91.35 s, measured by the Lead), because a project-wide scan of
   980,916 relationship rows runs on every call
   (`src/mcp/tools/bb_cross_language/handler.ts:103-116`).
3. **`bb_cross_language` hides an evidenced row** — a stored `import-path` row with
   `bridge_mechanism='import-path'` is dropped as a "spelling collision" and reported
   `factCount: 0`, because the call-site line is read from `metadata.line`, which **this indexer
   never writes**: `SELECT count(*) … WHERE is_cross_language=1` → 4 rows,
   `… AND json_extract(metadata,'$.line') IS NOT NULL` → **0**.
   `src/lsp/cross_language_hover.ts:587-592` + `src/lsp/evidence_tier.ts:254-264`.

**High**

4. **`bb_patterns` hangs the agent loop** — `limit:2` costs 40–89 s; the census forces seven
   aggregate scans plus four full-table JS loads before `candidates.sort()`/`slice()` at
   `src/intelligence/patterns/orphans.ts:1203-1206`. `grep -cE 'budget|deadline|AbortSignal|performance.now'`
   over `orphans.ts` → **0**.
5. **`bb_graph` declares a truncation that did not happen** — `src/intelligence/graph/graph-engine.ts:1256-1262`
   fires `caller-depth-cap-reached` whenever any unvisited child exists at the boundary, which is
   implied by the cap being in force. `_processPayment` has **3** stored incoming rows and answers
   `truncated:true`; `_onSubmit` returns 25 callers at both `maxDepth:2` and `maxDepth:3` with
   `truncated:true` both times.
6. **`bb_ask` reports a false match set** — `[bounds: returned=2, totalMatches=0, truncated=false]`
   for a query whose corpus holds **5,553** matches (`bb_search` content mode: `total: 5553`).
   `src/intelligence/search/quick-answer.ts:934` passes the *vector candidate* count (0 on
   fallback) as the bound.
7. **`bb_health`'s `healthy` is conditional** — `src/mcp/tools/bb_health/handler.ts:123-124`
   derives it from `report.integrity?.verdict`, which exists only when `integrity:true` was
   requested; otherwise `healthy = true`. The descriptor promises the rule unconditionally.
8. **`bb_visualize` truncation counts are self-referential** —
   `src/intelligence/visualization/visualization-engine.ts:540` sets `fetchLimit = offset + maxNodes*2`,
   `:752` sets `originalNodes = graph.nodes.length`, `:754` slices the page out of that window.
   Measured: `originalNodes` = 6 / 18 / 94 / 392 / 784 for `maxNodes` 3 / 10 / 50 / 200 / 400.
9. **`bb_visualize` paging loses rows** — `moreRowsExist` is gated on the *fetch* being full
   (`:850`), so at `offset:15` the answer declares `nextOffset: null` ("last page") while
   `offset:20` still returns 2 more nodes.
10. **`bb_analyze`'s published example cannot run** — `descriptor.ts:37` and
    `docs/tools/bb_analyze.md` advertise `{"mode":"impact","target":"handleRequest","limit":50}`;
    the tool refuses it: *"limit does not apply to this mode"*.

**Medium**

11. **`bb_search` regex mode is nondeterministic** — a matching regex returns "no results"
    3–4 runs in 10, because the 2 s budget is armed at worker `online` before the worker's static
    imports evaluate (`src/intelligence/search/regex-scan-worker.ts:168-174`).
12. **`bb_search` `symbols.totalMatches` is a floor, not a total** — same query:
    `limit:2000` → `21392`, `offset:19000` → `21500`, `content` mode → `21500`.
13. **`bb_search` `offset` silently ignored** in `symbols` mode when `limit` is omitted
    (`src/mcp/tools/bb_search/handler.ts:294-295`).
14. **`bb_analyze` depth is undeclared and diverges from `bb_graph`** — `handler.ts:230`
    hardcodes `maxDepth: 3` with no `maxDepth` in the schema, while `bb_graph` defaults to 5:
    `dispose` callers = **195** (analyze) vs **238** (graph). Same engine, same index.
15. **`bb_analyze` `test_quality` scoped answer is indistinguishable from "no evidence"** —
    `filePath:"lib/bloc"` → `totalFiles:0`, scope never echoed.
16. **`bb_health` `isIncomplete` contradicts its own verdict** —
    `src/intelligence/health/health-provider.ts:1747` is `indexShortfall !== null`, ignoring the
    `derivedStatus`/`shortfallCause` computed ~250 lines earlier, so a deliberate skip prints
    "INCOMPLETE" beside "this is not a lost write".
17. **`bb_health` extrapolates a point estimate** — `~0 of 36985 estimated` from a 200-file sample
    while the census on the same store reads `97 of 36985`, and `docs/BB_HEALTH.md:102` calls the
    same figure "a lower bound".
18. **`bb_visualize` `totalNodesAvailable` ignores its own filters** — 262,865 in every project
    call, unchanged by `excludePatterns` that cut `originalNodes` to 7.

**Low**

19. `bb_health` prints one unbounded `SYNTAX_ERRORS` line (523 paths in this repo) while stale
    lists are capped; `indexingErrors` names nothing in text mode; `sampleSize` bounds are enforced
    at the validator but not the handler (`sampleSize:0` is accepted by `createToolHandlers()`).
20. `bb_cross_language` collapses "no such symbol" and "name form not accepted" into one message.
21. `bb_analyze` has a dead `getAnalysisHistory` import and an unreachable `args.includeTests` read.
22. `bb_search`'s `handler.ts:303` adds a regex (`.replace(/^\/+/, "")`) not in
    `validation/tools/regex-baseline.json`, against the charter's no-new-regex rule.

## 5 · Why the gates are green

This is the systemic finding, and it explains the 155/155 sweep alongside all of the above.

- **Gates assert presence, not values.** `verify-tool-registry.ts:103` checks
  `Array.isArray(examples)` — never that an example runs. That is how #10 ships.
- **Gates run on fixtures too small to contain the defect.** Every patterns gate builds a
  5–13-symbol project, where seven aggregates finish instantly, so an O(rows×7) scan can never
  show. No gate ever asks `maxDepth:1` and asserts `truncated:false` (#5), or sweeps `maxNodes`
  and asserts `originalNodes` is constant (#8), or walks `nextOffset` to exhaustion (#9).
- **The channel being wrong is the channel nobody asserts.** No gate asserts the `healthy`
  *value* (3 hits in all health gates, all fixture names) or `isIncomplete` — so #7 and #16 are
  invisible.
- **The evidence file that did catch it is not a gate.** `validation/tools/bb_patterns/LATENCY.json`
  T2 says `FAIL … 33.7 s process CPU against a 5,000 ms budget`; nothing asserts it, and
  `docs/BB_PATTERNS.md:200-206` restates a neighbouring pass number as this tool's verdict.
- **Flaky defects pass most of the time.** A 3–4/10 regex flake passes ~70% of runs, and
  `verify-search-modes.ts` asserts `truncated === false` exactly once.

The rule from the charter (§3.7) is the one being violated: *if a claim cannot be proved by a
command whose exit code is read, the claim is unknown, not "probably fine".*

## 6 · Proposed work order (4 slots, refilled on completion)

One permanent owner per tool; one tool per slot; a freed slot takes the next tool. Ordered by
blast radius (how many agents/users hit it and how wrong the answer is).

| Wave | Slots | Tools | Why first |
|---|---|---|---|
| 0 | Lead | stale-process recovery + a gate that executes every documented example | unblocks the whole surface; one gate catches a whole class |
| 1 | 4 | `bb_cross_language`, `bb_patterns`, `bb_search`, `bb_ask` | 2 are unusable at scale, 2 actively return wrong answers |
| 2 | 4 | `bb_graph`, `bb_health`, `bb_visualize`, `bb_analyze` | wrong truncation/health/paging counts — trust defects |
| 3 | 4 | `bb_impact`, `bb_doc`, `bb_security`, `bb_migrate` | verified working; deep pass for contract truth only |
| 4 | 4 | `bb_edit`, `bb_index`, `bb_annotate`, `bb_annotations` | write path; re-review after wave 1 changes shared helpers |

Each owner's definition of done is charter §4 unchanged: contract truth, a mode×option
correctness matrix, a real MCP stdio door case, and every gate shown **red on a planted mutant**
before green.

## 7 · Open questions for the owner

1. **`bb_ask` latency vs honest semantic search.** The provider takes ~5.2–6.0 s; the read path
   allows 2 s. Raise the default ceiling to ~6–8 s, or keep 2 s and make the answer state that the
   default is too short? The codebase budgets speed (charter §5), so this is a product call.
2. **Embedding coverage is a decision, not a bug.** 6,584 stored vectors carry the `:free` model
   tag; 146 carry the configured tag; the comparison is model-tag-exact at the same 4096 width.
   Backfill to the configured tag (index cost) or declare a 1:1 same-model comparison?
3. **`bb_analyze` callers depth.** Should it follow `bb_graph`'s default of 5, or keep an explicit
   documented 3? Either way the number must appear in the schema.
4. **`bb_patterns` census.** The full census is a declared output field; that is what forces the
   unbounded scan. Is a *declared partial* census acceptable when a deadline fires?
5. **Scope of this campaign.** Wave 3 tools pass their smoke tests; is a deep pass on them wanted
   now, or do we spend all 16 slots on the 8 defective ones?
