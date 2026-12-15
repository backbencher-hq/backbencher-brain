<!--
Author: Muhammad Ishaq Khan

WHAT THIS DOCUMENT IS — the user-facing reference for `bb_graph`: what question it
answers, what every parameter does and what it refuses, how to read the answer
(especially its declarations), and the depth/semantics facts that used to be
stated only in a sibling tool's doc.
WHO IT IS FOR — an agent or human asking "who calls this / what does this call",
and the maintainer who changes the tool's answer shape.
EDIT TOGETHER WHEN THIS CHANGES — src/mcp/tools/bb_graph/{descriptor,handler}.ts,
src/intelligence/graph/graph-engine.ts, src/intelligence/contracts.ts
(GraphTraversalResult / GraphRootMatch / RootResolutionStep), docs/GRAPH_ENGINE.md
(the engine's own reference), script/verify-graph.ts.
WHERE ITS EVIDENCE LIVES — validation/tools/bb_graph/ (audit provers, results/).
-->

# `bb_graph` — who calls this symbol, and what does it call

`bb_graph` answers one question about one symbol: **what reaches it, and what it
reaches**. It reads the indexed AST (`brain_symbol` + `brain_relationship`), not
the source text, so it can answer questions grep cannot — an inherited method's
callers, a member reached through its owner class, a name that exists in five
languages — and it can miss things grep would find (see *Limits*).

It is **read-only**. A graph question never mutates the index; the engine opens
the store with `{ readonly: true }`.

## The question it answers, precisely

A `callers` set is **"who has a stored edge INTO this symbol"** — not only who
calls it. The default kind set is every kind the index stores (`calls`,
`extends`, `implements`, `uses`, `instantiates`, `overrides`, `contains`,
`references`, `imports`, `exports`, `decorates`, `renders`, `mixes_in`,
`part_of`), so a default answer is a COMPOSITION and says so in
`summary.scope.relationshipTypes`. If your claim is about one kind, **pass a
filter**: `["calls"]` for the pure call graph, or
`["calls","instantiates","extends","implements"]` for "what breaks".

Leaving the default un-narrowed is deliberate: an earlier build defaulted to four
kinds and silently dropped 22.2% of every emitted relationship, including
`contains`, which meant a traversal rooted at a class could not reach that class's
own methods.

## Depth numbering — the fact stated here and nowhere else in the tool docs

Depth is an **EXPANSION cap**, and the numbering is:

| Depth | What lives there |
|---|---|
| `0` | **direct** callers / callees — one stored edge from the root |
| `maxDepth - 1` | the **deepest** dependents the walk can report |
| root | is the root, and is not an edge of either set |

So `maxDepth: 1` returns only direct edges (`depth: 0`); `maxDepth: 5` reports
down to `depth: 4`. Proven on a five-link chain
(`validation/tools/bb_graph/audit/depth-probe.ts`):

```
maxDepth=1  maxDepthReached=0  depthCapped=true   d1@0:calls, d1@0:references
maxDepth=2  maxDepthReached=1  depthCapped=true   d1@0, d2@1
maxDepth=3  maxDepthReached=2  depthCapped=true   d1@0, d2@1, d3@2
maxDepth=5  maxDepthReached=3  depthCapped=false  d1@0, d2@1, d3@2, d4@3
```

(Two edges per hop above — `calls` **and** `references` — because the analyser
stores both facts for one call site and they are distinct stored rows, not a
duplicate. `relationshipTypes: ["calls"]` is the pure call graph.)
```

Reaching `maxDepth` with children still expandable is **not a truncation**: it
withholds nothing inside the depth you asked for, so `truncated` stays `false`
and the condition is published as `summary.depthCapped` instead. Read
`depthCapped: true` as **"raise `maxDepth` for more"**, never as "this answer is
short".

## Parameters

Every parameter below is either exercised by a gate or refused by name. "Refused"
means the call fails with a message naming the accepted values — it never comes
back as an empty answer that reads as evidence about the graph.

| Parameter | Type | Meaning |
|---|---|---|
| `symbol` | string (required) | The symbol to root at. A bare name, or a qualified spelling (`Widget.render`, `Owner#member`). Default: none — a blank value is refused. |
| `file` | string | Pins WHICH copy of an ambiguous name: an exact indexed project-relative or absolute path. When it disambiguates, `rootMatch.disambiguatedBy` is `"file"`. Default: unset. |
| `direction` | `"callers"` \| `"callees"` \| `"both"` | Which side to walk. `callers` skips the callee walk entirely and is measurably cheaper. Default: `"both"`. An unknown value is refused. |
| `maxDepth` | number | Expansion depth, at most 10. The root is depth 0, so `maxDepth: 1` returns direct neighbours only. Default: `5`. Fractional values are refused rather than floored, and a value below 1 is refused. |
| `edgeLimit` | number | Per-query call-site limit, at most 5000. Reaching it sets `truncated` and reports the root's uncapped count. A larger value lets the walk produce MORE edges, which can make a byte-bounded page smaller — read `truncationReasons` before concluding the site cap is what limited the answer. Default: `200`. Whole numbers only. |
| `maxEdges` | number | Hard bound on the whole answer across both directions and all depths, at most 5000. A value below `edgeLimit` is honoured, not raised. Default: `1000`. Fractional values are refused rather than floored. |
| `timeBudgetMs` | number | Wall-clock ceiling for the walk. Checked between statements and never inside one, so an answer that reaches it returns a declared SAMPLE with `summary.timeBudgetExhausted: true`. Leaving it unset keeps the answer reproducible and byte-identical across re-runs; there is no value that makes a clock-bounded answer reproducible. Default: `0` (no clock bound). |
| `includeCrossLanguage` | boolean | `false` removes the edges the indexer marked cross-language, and the number removed is reported per direction. Default: `true`. |
| `relationshipTypes` | array of string | The relationship kinds to follow. An alias spelling (`call`, `use`, `import`, `inherits`, `usage`, `reference`) is canonicalized to the kind it names, and the answer echoes the kind actually searched. Omitted means every kind the index stores, which is deliberately not narrowed: `contains` is the parent-to-member edge, so excluding it means a traversal rooted at a class cannot reach that class's own methods. A name that is not a relationship kind is refused with the stored vocabulary named, never answered as an empty set. |

`bb_graph` takes exactly these nine parameters. Filters that belong to a
DIFFERENT surface are named here so a reader does not look for them: `layout`,
`scope`/`target`, `excludePatterns` and `includeTests` are `bb_visualize`'s, and
asking `bb_graph` for them is not a silent no-op — the schema REFUSES the call and
names the accepted options (measured: `validation/tools/bb_graph/audit/key-probe.ts`
→ `bb_graph: unknown or irrelevant options: layout — accepted options: symbol, file, maxDepth, …`).

## Reading the answer

The response is ONE bounded envelope: `summary` FIRST, then `data`. `summary`
first matters — a host that truncates a large answer still receives the
declarations that say it was truncated.

The declarations worth reading, in the order a careful reader checks them:

1. **`summary.truncated` / `truncationReason` / `truncationReasons`** — a declared
   bound bit and evidence inside the requested scope was withheld. A depth cap is
   **not** one of these (see `depthCapped`).
   **`summary.totalsAreLowerBounds`** is the companion flag: when it is `true` the
   counts (`totalCallers`/`totalCallees`) are FLOORS, not censuses. EVERY bound that
   can cut the walk sets it — a per-query site clip (`edgeLimit`), the whole-answer
   cap (`maxEdges`), the counting-scan ceiling, and the WALL CLOCK
   (`timeBudgetExhausted`). A clock that fired means the walk returned a sample of
   the set, so the counts it publishes are floors in exactly the same sense. Read
   the two together: `truncated` says *a bound bit*, `totalsAreLowerBounds` says
   *these totals are the floor that bound left behind*.
   `totalCallers` is the engine's count of the edges the traversal PRODUCED;
   `returnedCallers` is how many rows this answer carries. They are deliberately
   different numbers, and under a tight transport budget the gap is the honest
   report of a cut — a forced 4 KB budget on `Run` answers
   `totalCallers: 425, returnedCallers: 0, droppedRows: 800`.
2. **`summary.rootMatch`** — `{requested, via, nameMatches, picked, disambiguatedBy}`.
   `via` names the resolver step: `exact`, `exact-any-kind`, `qualified` (a hit on
   a stored key — a real identity match), or `fuzzy-containment` (a **near miss**,
   or a case difference). A `containment` answer is about a symbol whose name
   CONTAINS what you asked for; if you see it, you did not get the symbol you
   named.
3. **`summary.crossCopy`** — `{nameMatches, copiesMeasured, callersAcrossCopies,
   pickedCallers, pickedRank}`. When `nameMatches > 1` the answer is about ONE of
   N same-named copies, and this says which fraction of the population that copy
   accounts for. It is a **count, never a union**: same-named declarations in
   different files are not one dependent set. `copiesMeasuredCapped: true` means
   the name exceeded the measurement bound (500) and the totals are FLOORS.
4. **`summary.scope`** — the aggregation rule (`single-copy`) and the kind set
   actually searched.
5. **`edge.tier`** — the per-edge evidence tier, DERIVED through the one shared
   ladder (`src/lsp/evidence_tier.ts`), never copied from a column blindly.
   `edge.storedTierClaim` is published beside it and names which step decided: a
   stored vocabulary member, or `null` when the row's own kind/confidence/
   mechanism decided.
6. **`summary.unattributed`** — stored rows that name this symbol but carry no
   source symbol, so the caller/callee queries cannot show them in either
   direction. Counted, never fabricated into edges. `null` means "not counted",
   never zero.

## Two behaviours worth knowing before you trust an empty answer

- **An empty answer is about the store, not the world.** `bb_graph` reads the
  index. An unindexed or stale file has no edges here. Check `bb_health`.
- **A near miss is declared, not hidden.** If `via` is `fuzzy-containment`, the
  root is not the symbol you named. This is how `target: "ub"` no longer answers a
  confident graph about `hub` with nothing saying so.

## Worked examples

```jsonc
// The pure call graph of one symbol
{ "symbol": "processPayment", "direction": "callers", "relationshipTypes": ["calls"] }

// Re-ask about a specific copy of an ambiguous name
{ "symbol": "dispose", "file": "_dev/m95_3000_visual_matrix.dart", "direction": "callers" }

// A qualified spelling where the bare name is ambiguous
{ "symbol": "Widget.render", "direction": "callees" }

// Just the shape of a hub — the answer stops at 5 edges and says it did
{ "symbol": "push", "maxDepth": 1, "maxEdges": 5 }
```

## What `totalCallers` actually counts (read this before quoting a number)

`totalCallers` counts **caller SYMBOLS that the indexer could BIND**, not call
sites in the source text. Three measured facts follow, and each one will mislead a
reader who does not know it:

1. **Sites ≠ symbols.** In `bettercap`, `rg` finds **6** `NewModuleHandler(` sites
   in `modules/net_recon/net_recon.go` and the store holds **1** edge — all six are
   inside the single function `NewDiscovery`. The graph's `1` is right for "how many
   things call this" and wrong for "how many call sites exist".
2. **Most call rows name an external, not a symbol.** On clean Go indexes, **85%
   (gqlgen) to 96% (bettercap)** of stored `calls` rows carry no resolved symbol
   target. They are NOT dropped: the engine has an unresolved arm that emits them as
   `ext:<name>` nodes with `targetBasis: "external"`. So a `callees` set is two
   populations — `basis: "symbol"` (a symbol in this project) and
   `basis: "external"` (a name, e.g. a standard-library function) — and they must not
   be summed into one "calls" count without saying which is which.
3. **Ambiguity can dwarf the answer.** On Dart, `constructor` names **3,753** stored
   symbols; a bare-name answer covers ONE of them. Always read `crossCopy`.

The measured graph-to-grep ratio per language (against
`crossCopy.callersAcrossCopies`): **Dart 0.539** over 8 hubs, **Go 0.277** over 7.
Go's low number is explained by facts 1 and 2 above rather than by a lost edge, but
the practical advice is the same in both: quote the graph's number with the
declaration beside it, or use `rg` for a site census.
Full tables: `validation/tools/bb_graph/DEEP-MATRIX.md`.

**A count taken under a bound is a floor, and the answer says so.** When any bound
cut the walk, `totalsAreLowerBounds` is `true` and the totals above are floors. The
wall clock is one of those bounds, and it is the easiest to misread because the
answer looks complete: on the 1,981-file bettercap index,
`{"symbol":"Run","timeBudgetMs":1}` answers `totalCallers: 1` against an unbounded
**425** — a sample, and it is declared as one (`timeBudgetExhausted: true`,
`totalsAreLowerBounds: true`, `truncationReasons: ["walk-time-budget-exhausted"]`).
Gate: `npx tsx validation/tools/bb_graph/verify-clock-floor.ts`.

**Raising `edgeLimit` can return FEWER rows — and the answer already tells you why.**
(GRPH-013.) A larger site allowance lets the walk produce MORE edges, so
`totalCallers`/`totalCallees` rise; on a byte-bound corpus the transport budget then
has more to drop, and since it keeps a *slice* of each array, the delivered page can
shrink. Measured on bettercap:

| `edgeLimit` | `Run` returned rows | `Run` engine total | `Session` returned rows | `Session` engine total |
|---:|---:|---:|---:|---:|
| 50 | 161 | 387 | 177 | 240 |
| 200 | 118 | 800 | 125 | 736 |
| 500 | 111 | 961 | 122 | 898 |

**The engine is monotonic; only the transport cut inverts it.** With the payload
ceiling raised (`BB_PAYLOAD_BUDGET_BYTES=8388608`) the same probe is strictly
increasing — `Run` 263 → 325 → 425 → 554 at `edgeLimit` 50/100/200/500 — so a
smaller page here is a fact about the payload budget, never about the graph being
smaller. Read `truncationReasons`: `payload-byte-budget-exhausted` present means the
TRANSPORT bound is what limited you, and `droppedRows`/`droppedByArray` say how much
it took. Do not conclude that the site cap is what limited the answer without
checking which reason fired.

## Performance

A default walk is cheap enough to use directly. Measured on a 1,989-file / 81,634-
symbol Go index, `maxDepth:2`, **interleaved** runs, median of 5: **47 ms for the
default 14-kind walk vs 31 ms for `relationshipTypes:["calls"]` — about 1.5×.**
Repeated on a Dart corpus (1.9×) and a second Go corpus (1.7×). The kind set is not
a performance trap.

(A 72× figure was once reported here. It was measured while an index job was
rewriting the same database and does not reproduce; the ledger records the
withdrawal, and the corrected method prints the machine's load average beside every
number.)

Absolute numbers vary with machine load, so treat them as "milliseconds, not
seconds" rather than as a benchmark. `edgeLimit` (default 200) and `maxEdges`
(default 1000) bound a hub answer; when either bites, the answer says so.

## Limits — where this answer is weaker than grep

A caller census is only as good as the indexer's call resolution, and that rate is
language-dependent. Measured on the clean indexes available at the time of writing:

| Language | What a graph answer is worth |
|---|---|
| Dart | usable — graph/grep ratio **0.539** over 8 hubs |
| Go | **0.277** over 7 hubs, but see below — this is mostly a *category* difference |
| Rust / Ruby / Java / C | structurally sound: callers and callees both answer on small fixtures |
| **TSX** | **NOT broken — see the dedicated note below** |
| TS | 0.152 of `calls` rows resolve a target (measured on a Next.js `src/`) |

### Go: sites are not symbols

`totalCallers` counts caller **symbols**. In `bettercap`, `rg` finds **6**
`NewModuleHandler(` sites in one file and the store holds **1** edge — all six are
inside the single function `NewDiscovery`. The Go analyzer also dedupes per
source→target pair by design. So `totalCallers: 38` is right for "how many things
call this" and low for "how many call sites exist". Neither is wrong; they are
different questions.

### TSX: do not use a calls-only census on a component

Only **2.9%** of `calls` rows sourced from `.tsx` files resolve to a target — which
looks catastrophic and is not. The unresolved targets are **React hooks and
framework functions** (`map` 454, `useState` 363, `getTranslations` 258, `cn` 187,
`useCallback` 169 …) that genuinely live outside the project; the engine emits them
as `ext:<name>` nodes with `targetBasis: "external"`.

A React component is **rendered** (`<Foo />`), not called (`foo()`). Measured on
**36 real components** under the DEFAULT kind set, against textual JSX+call uses:

- **36/36 components have at least one caller**, median ratio **1.32**
- structural kinds resolve at **94–100%** (`contains` 1.00, `instantiates` 0.938)
- a second, independently-selected sample of 18 components: median **3.00**, 18/18 covered

So the correct advice is **not** "TSX is unusable" — it is: **pass the default kind
set (or `renders`/`instantiates` explicitly) on TSX; a `relationshipTypes:["calls"]`
census will miss every JSX component use.** One real outlier exists and is
DECLARED: `Skeleton` answers 7 callers against 205 JSX uses because 200 of its
`renders` rows target an *imported* component (null target); the payload says so in
`unattributed.callers` rather than under-reporting silently.

Evidence: `validation/tools/bb_graph/results/tsx-measurement.log`.

## See also

- `docs/GRAPH_ENGINE.md` — the engine's own reference (options, SQL, the plan).
- `docs/BB_IMPACT.md` — the reverse-dependency question, with its own budget.
- `docs/BB_CROSS_LANGUAGE.md` — the stored cross-language facts.
- `script/verify-graph.ts` — the gate; every assertion in it is a claim this doc
  makes.
