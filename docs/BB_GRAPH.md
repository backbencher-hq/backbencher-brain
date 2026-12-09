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

| Parameter | Default | Effect | Refusal |
|---|---|---|---|
| `symbol` | — (required) | The symbol to root at. Bare name, or a qualified spelling (`Widget.render`, `Owner#member`). | blank is refused (`requires symbol`), not echoed back as a not-found scan |
| `file` | unset | Pins WHICH copy: an exact indexed project-relative or absolute path. `disambiguatedBy` becomes `"file"`. | — |
| `direction` | `"both"` | `callers` (skip the callee walk entirely — measurably cheaper), `callees`, or `both`. | an unknown direction is refused |
| `maxDepth` | `5` (max `10`) | Expansion depth. See the table above. | fractional values are **refused, never floored**; `< 1` refused |
| `edgeLimit` | `200` (max `5000`) | Per-query call-site limit. Reaching it sets `truncated` and reports the root's uncapped count. | whole numbers only |
| `maxEdges` | `1000` (max `5000`) | Hard bound on the whole answer across directions and depths. A value BELOW `edgeLimit` is honored, not raised. | fractional values refused, never floored |
| `timeBudgetMs` | `0` — **no clock bound** | Wall-clock ceiling. Checked between statements, never inside one, so a run that hits it returns a **declared SAMPLE** (`timeBudgetExhausted`). Leaving it unset keeps the answer reproducible and byte-identical on a re-run. | — |
| `includeCrossLanguage` | `true` | `false` removes edges the indexer marked cross-language; the count removed is reported per direction. | — |
| `relationshipTypes` | every stored kind | The kinds to follow. An **alias spelling** (`call`, `use`, `import`, `inherits`, `usage`, `reference`) is canonicalized to the kind it names, and the answer echoes the kind that was actually searched. | a name that is **not** a relationship kind is refused, naming the vocabulary — never answered as 0 edges |
| `includeTests` | — | **Not a `bb_graph` parameter.** Test sources are ordinary source here; to exclude them, use a path-scoped question or `bb_visualize`, which owns this filter. | — |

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

## Performance — ask for `["calls"]` unless you need the composition

The default kind set includes `contains`, which is the parent→member edge and
therefore expands the walk frontier fastest. Measured on a 1,989-file Go index at
`maxDepth: 2` for ONE root: **the default 14-kind walk took 5,013ms, while
`relationshipTypes: ["calls"]` took 113ms for a larger edge set** — a 72× difference
on the same question. In the per-kind breakdown `contains` alone cost 3,151ms and
contributed **zero** edges for that root (the walk is one bounded query per visited
symbol, and membership edges balloon the visited set).

That is correct-but-slow, and it is filed as **GRPH-008**. Until it is fixed: pass
`relationshipTypes` for a census, and keep `maxDepth` small.

## Limits — where this answer is weaker than grep

The graph's call resolution rate is language-dependent, and this tool will
**under-report callers** on the languages at the low end. Measured baselines:

| Language | Call resolution |
|---|---|
| Dart | 49.4% |
| JS | 44.3% |
| Python | 32.3% |
| TS | 13.9% |
| TSX | 4.1% |

A TSX graph answer is near-useless as a caller census: most call sites were never
resolved into edges, so an empty `callers` set on TSX means "the indexer could not
resolve this", not "nothing calls it". For those languages, use the graph for
STRUCTURE (`contains`, `extends`, `implements` — parser-deterministic) and use
`rg` for the call census.

Where the graph beats grep: inherited and overridden methods (the caller names the
subclass, not the base), a member reached through its owner class, the same name
across five languages, and any question whose answer must be bounded and declared.

## See also

- `docs/GRAPH_ENGINE.md` — the engine's own reference (options, SQL, the plan).
- `docs/BB_IMPACT.md` — the reverse-dependency question, with its own budget.
- `docs/BB_CROSS_LANGUAGE.md` — the stored cross-language facts.
- `script/verify-graph.ts` — the gate; every assertion in it is a claim this doc
  makes.
