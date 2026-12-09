# `bb_graph` — per-language trustworthiness and the deep matrix

<!--
Author: Muhammad Ishaq Khan

WHAT THIS DOCUMENT IS — the measured answer to "is a `bb_graph` caller/callee
answer trustworthy in language X", plus the full parameter matrix and latency at
scale. Every number here was produced by a prover in
`validation/tools/bb_graph/audit/` against a REAL index built read-only from the
named project, and every command's exit code was read.
WHO IT IS FOR — the owner of `bb_graph`, the campaign Lead, and any agent about to
quote a caller count.
EDIT TOGETHER WHEN CHANGES — docs/BB_GRAPH.md (the caveat this justifies),
src/intelligence/graph/graph-engine.ts, validation/tools/bb_graph/audit/*.
-->

## 0 · Method, and the one measurement error worth declaring

Three real projects were indexed **read-only** into a workspace `BB_DATA_DIR`
(`validation/tools/_grph3-ml`), plus four small fixtures:

| Corpus | Language(s) | Files | Symbols | Index status |
|---|---|---|---|---|
| `<corpus-root>/bettercap` | Go (+ some JS/ObjC/Python) | 1,989 | 81,634 | complete |
| `<corpus-root>/bb_tests/repositories/gql-gqlgen/graphql` | Go | 161 | 1,807 | complete |
| `<corpus-root>/SampleApp/lib` | Dart | 1,242 | — | complete |
| `validation/tools/_grph3-ml/fixtures` | Rust, Ruby, Java, C | 4 | 16 | complete |

**The error I made first, and why it matters.** My first graph-vs-grep comparison
used `summary.totalCallers`, which is the count for the ONE copy the resolver
picked. On an ambiguous name (`createMockSession`, **15 copies**) that reads as
"2 of 195", which looks like a catastrophic graph failure. It is not: the payload
already publishes `crossCopy.callersAcrossCopies: 161`. Comparing a single copy's
count against a whole-project grep is measuring the wrong population. Every table
below compares against the **declared across-copies denominator**.

## 1 · THE HEADLINE: what fraction of stored call rows can ever become an edge

This is the number that decides trustworthiness, and it is an **upper bound**. A
`calls` row with no resolved target cannot appear in a caller OR callee answer —
the caller query joins the target side and the callee query joins the source side.

Measured with `audit/resolution-audit.ts`:

| Index | `calls` rows | with a resolved target | rate |
|---|---|---|---|
| gqlgen (Go, **complete**) | 3,777 | 555 | **0.147** |
| bettercap (Go, **complete**) | 27,917 | 1,171 | **0.042** |

**Read that carefully — and then read the correction, because the first reading of
this number is wrong.** On a clean Go index, **85% (gqlgen) to 96% (bettercap) of
stored call rows name an external target rather than a stored symbol.** That is NOT
"the graph drops them": the engine has a dedicated **unresolved arm** joined on
`target_external`, which surfaces them as `ext:<name>` nodes carrying
`targetBasis: "external"`.

Proved on a fresh 1-file Go fixture (`audit/extarm.ts`), `alpha` calls
`beta()` and `fmt.Sprint(...)`:

```
alpha callees: [{"to":"Sprint","ext":true,"basis":"external","depth":0},
                {"to":"beta",  "ext":false,"basis":"symbol","depth":0},
                {"to":"gamma", "ext":false,"basis":"symbol","depth":1}]
```

So the honest statement is: **a graph answer covers two different populations —
resolved symbol edges (`basis: "symbol"`) and named-external edges
(`basis: "external"`) — and a reader must not add them into one "callers" number
without knowing which is which.** `beta`/`gamma` are the same project's functions;
`Sprint` is the standard library, correctly labelled as external rather than
fabricated into a symbol.

### 1.1 Graph vs grep, per language (the ratio that answers "can I trust this?")

`rg --count-matches` over the language's files, against `crossCopy.callersAcrossCopies`.

| Corpus | Language | Hubs measured | graph / rg | Verdict |
|---|---|---|---|---|
| bettercap | **Go** | 7 | **0.277** | WEAK — see §1.2 |
| SampleApp/lib | **Dart** | 8 | **0.539** | usable; corroborates the 49.4% baseline |
| fixtures | Rust / Ruby / Java / C | 8 cases | edges present in all 4 | structurally sound |

Per-hub detail for Dart (the best measured language):

```
symbol              kind      copies  rgSites  across  ratio
error               method        73     1775    1189   0.67
copyWith            property     218     3227    1147   0.36
debug               method         3     1145     920   0.80
light               enum_member    4      984     688   0.70
circular            enum_member    1     1405     600   0.43
info                method        11      742     554   0.75
map                 method        14      691     360   0.52
fromJson            method         5      735     310   0.42
```

### 1.2 WHY Go measures 0.277, and why that is NOT a graph defect

Two separate causes, both measured, and neither is the graph under-reporting:

1. **Grep counts SITES; the graph counts CALLER SYMBOLS.** In
   `modules/net_recon/net_recon.go`, `rg` finds **6** `NewModuleHandler(` sites and
   the store holds **1** row — because all 6 are inside the single function
   `NewDiscovery`. One caller symbol, six call sites, and the answer's `totalCallers: 38`
   counts symbols. Verified by mapping every site to its enclosing `func`
   (`audit/sites-probe.ts`).
2. **The Go analyzer dedupes per source→target PAIR by design**
   (`qualified_calls` is a deduped string list — `src/ast/real-go-analyzer.ts:496`,
   `:4719`). So a file that calls one function 6 times contributes one edge. This
   is an indexer contract, not a traversal loss.

**So the honest statement is: `totalCallers` is a count of caller SYMBOLS, and it
can legitimately be far below a grep call-site count. Comparing them is a category
error unless you know this.** That is now stated plainly in `docs/BB_GRAPH.md`.

## 2 · THE PARAMETER MATRIX — every parameter, effect or named refusal

`audit/matrix-grph.ts` on the real gqlgen Go index (`symbol=New`), **13/13 green,
`contradicting: 0`**:

| Parameter | Effect proved |
|---|---|
| `symbol` | resolves to an `exact` root; the root is the asked symbol |
| `direction` | `callers` → callees **0**; `callees` → callers **0**; `both` = union (81 + 64) |
| `maxDepth` | deeper never returns fewer rows (35 → 130); direct = depth 0; deepest = `maxDepth-1` |
| `maxEdges` | `maxEdges:3` returns exactly 3, `totalEdgeLimitReached:true`, reason `total-edge-limit` |
| `edgeLimit` | per-query cap, declared via `cappedQueries`/`*IfUncapped` |
| `relationshipTypes` | filter admits only the asked kind; `filterNarrowed:true`, `truncated:false` (a REQUEST, not a bound) |
| `timeBudgetMs` | default `0` = no clock bound, not fired; a `1`ms budget fires `walk-time-budget-exhausted` and declares a SAMPLE |
| `includeCrossLanguage` | removing rows is COUNTED per direction (`crossLanguageExcluded`), never silent |
| `file` | pinning the root's own file keeps the same root and sets `disambiguatedBy:"file"` |

Refusals (already verified in the lane's earlier work, kept here for completeness):
blank `symbol`, fractional `maxDepth`, fractional `maxEdges`, unknown
`relationshipTypes`, and the `bb_visualize`-only keys (`layout`, `scope`,
`excludePatterns`, `includeTests`) which the schema names in its refusal.

## 3 · Ambiguity across languages — `crossCopy` earns its keep on Dart

`nameMatches` / `copiesMeasuredCapped` on **Dart** (heavy name reuse) and **Go**
(sparse), from `audit/sampleapp-probe.ts` and `audit/capped-probe.ts`:

| Corpus | name | stored copies | `nameMatches` | capped | measured | across |
|---|---|---|---|---|---|---|
| Dart | `constructor` | 3,753 | **3,753** | **true** | 500 | 495 |
| Dart | `build` | 1,366 | **1,366** | **true** | 500 | 500 |
| Dart | `props` | 756 | **756** | true | 500 | 771 |
| Dart | `createState` | 245 | 245 | false | 245 | 245 |
| Go | `createMockSession` | 15 | 15 | false | 15 | **161** |
| Go | `String` | 14 | 14 | false | 14 | 0 |

`nameMatches` is EXACT at every size (3,753 of 3,753 — not a capped estimate), and
`copiesMeasuredCapped:true` correctly declares that the two *totals* past 500 are
FLOORS. **The contract holds on both a sparse-namespace language and a heavy-reuse
one.** Go's sparsest real collision was 15 copies; Dart's worst is 3,753, i.e. 250x
more reuse.

Cross-language ambiguity also resolves correctly: a fixture with `boot` in **both**
Rust and Ruby gives `nameMatches:2, disambiguatedBy:"gravity"` bare, and
`disambiguatedBy:"file"` + the Rust chain (`start`, `Engine`, `spin`, `rpm`) when
scoped to `rust/main.rs`.

## 4 · Multi-language structure — four more languages answer

Same questions, same answer shape, `audit/ml-matrix.ts`:

| Language | root → callees | callees → callers |
|---|---|---|
| Rust | `boot` → `start`, `Engine`, `spin`, `rpm` | `spin` ← `start` |
| Ruby | `boot` → `render`, `Widget`, `paint` | `paint` ← `render` |
| Java | `alphaFix` → `betaFix`, `gammaFix` | `gammaFix` ← `betaFix` |
| C | `alphaC` → `betaC`, `gammaC` | `gammaC` ← `betaC` |

All four resolve by the `exact` step and carry the same per-edge facts
(`metadata.evidenceClass`, `bindingBasis`) that the door's shared ladder classifies.
Rust exposes an `impl` block and a `property` node; Java carries
`bindingBasis: "owner-member"`; C rows arrive as `inferred`
(`r2-bare-name-same-file`) because C has no namespace to bind through.

## 5 · Latency at scale — and the one place it is bad

Measured on bettercap (1,989 files, 81,634 symbols) under **load average 17.6 on 8
cores** (shared checkout), so absolute numbers are inflated by contention; the
RATIOS are what matter.

```
maxDepth=1  11,596ms   nodes=30   edges=30
maxDepth=2   8,181ms   nodes=235  edges=254
maxDepth=3  23,132ms   nodes=188  edges=260
maxDepth=2 calls-only 113ms edges=140     <-- the SAME root, 72x faster
```

### 5.1 The measured cause: `contains` dominates the default walk

Per-kind cost at `maxDepth:2` on the same root (`audit/kind-cost.ts`):

```
kind           ms     nodes  edges
calls          97       141    140
uses           88         1      0
references    517        24     23
contains     3151         1      0     <-- 3.1s to return ZERO edges
imports        12         1      0
...all others  <15ms each
ALL-14       5013       235    254
```

**`contains` alone costs 3,151ms and contributes no edge on this root.** The
individual SQL is a clean index seek (verified: `SEARCH r USING INDEX
brain_rel_proj_type_target_idx`, and a direct `contains` query for the same target
is **9ms**), so the cost is not one bad query — it is the **per-node fan-out**: the
walk is a recursive `traceCallers`/`traceCallees` that prepares and runs one
bounded SQL query per visited symbol. With `contains` in the default kind set the
frontier keeps expanding (membership edges reach every member of a class), so the
node count — and therefore the query count — balloons.

**Status: a real performance defect, filed as GRPH-008.** The answer is CORRECT in
every case measured; it is slow. `relationshipTypes:["calls"]` is 72x faster and is
the right call for a call census.

## 6 · What the documentation must now say

1. `totalCallers`/`totalCallees` count **caller SYMBOLS**, not call sites. A grep
   site count is a different population and will usually be larger (Go: 6 sites →
   1 symbol).
2. Only **4.2% (bettercap) to 14.7% (gqlgen)** of stored `calls` rows carry a
   resolved symbol target; the rest name an external. A `bb_graph` caller count is
   a census of what the INDEXER COULD BIND.
3. On a high-reuse language, read `crossCopy` before believing `totalCallers`:
   `dispose`-class names have thousands of copies and the answer covers one.
4. For a caller census prefer `relationshipTypes:["calls"]` — 72x cheaper and the
   population you actually meant.
