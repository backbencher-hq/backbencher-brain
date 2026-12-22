# KOTLIN `overrides` after the `arguments` repair — GAP 17 → 0, but NOT correct

The lead's store-level repair (3a4ef3c32) works: `arguments` is now written, and the 17 residual
`overrides` rows bind. **But 15 of the 17 bind to the override's OWN declaration, not to the
ancestor — so `overrides` reaching GAP 0 is a WORSE state than GAP 17, not a better one.**

## What the re-index produced

```
kind        edges  resolved  external  by_design  GAP
overrides   2,702        17         0      2,685    0
```

The 17 moved from GAP to `resolved`. Verified against source, they are wrong targets:

| source | row line | target line | same file | bound to ancestor? |
|---|---:|---:|---|---|
| AbstractQuery | 80 | 80 | yes | **no** |
| ExplainQuery | 19 | 19 | yes | **no** |
| BatchInsertStatement | 138 | 138 | yes | **no** |
| ... 12 more, all `row line == target line` | | | yes | **no** |
| InsertStatement | 115 | **109** | yes | **no** (bound to a `property arguments`) |
| MergeSelectStatement | 151 | **95** | yes | **no** (bound to a `property arguments`) |

None of the 17 names `statements/Statement.kt:arguments:25`, which is the ancestor they override:

```
bound to the ancestor Statement.arguments :  0
target on the row's own line              : 15 of 17
target in the source's own file           : 17 of 17
```

Source proof — `exposed-core/.../AbstractQuery.kt:80` is the override itself:

```
80:    override fun arguments() = QueryBuilder(true).let {
```

and the declaration it overrides is `exposed-core/.../statements/Statement.kt:25`:

```
25:    abstract fun arguments(): Iterable<Iterable<Pair<IColumnType<*>, Any?>>>
```

## The mechanism — the existing guard cannot see this shape

`applyOverrideSelfEdgeRefusal` (`src/ast/override-self-edge-refusal.ts:80-101`) tests
`source_symbol_id = target_symbol_id`. For these rows that test is **false**:

```
src_owner = AbstractQuery (constructor, line 13)
target    = arguments (method, line 80)
r.line_number = 80
source_symbol_id = target_symbol_id -> 0        <-- the guard's whole predicate
```

The row's SOURCE is the enclosing constructor; its TARGET is the member declared on the same line.
So a row that "names its own declaration" is invisible to an ID comparison, because the two ends are
different symbols even though they are the same declaration site.

That is why the refusal withdrew 2,685 and left these 17: before the repair their target was NULL,
so they could not be self-edges at all — they were simply unbound. The repair gave them a target, and
the target the resolver picked is the one on the row's own line.

## Why this matters

`overrides` was reported as a criterion met at GAP 0. It is not met: the column now contains 17
edges that assert "this member overrides itself", which is exactly the impossibility the guard exists
to prevent. Counting them as `resolved` inflates internal coverage and puts false edges into every
consumer of the overrides relation (inheritance views, impact analysis).

The correct end state is the 17 bound to `Statement.arguments:25`, or refused by a guard that can see
a same-line self-edge. Neither is what the store holds now.

## The fix (not taken — `parallel-indexer.ts` and the guard are outside my scope this round)

A same-line test is the missing predicate. In `applyOverrideSelfEdgeRefusal`'s selection, a row is a
self-edge when EITHER

```sql
r.source_symbol_id = r.target_symbol_id                    -- the existing, ID-based case
OR ( r.line_number IS NOT NULL AND ts.line_start = r.line_number )   -- same declaration site
```

The second disjunct is what catches these 17. Before shipping it, the same measurement the guard
already carries should be repeated: on this store it selects exactly 17 rows, all of which are
`override fun arguments()` lines, so it has no false positives here — but that is one corpus.

## Also measured this round — the ladder shifted for a second, unrelated reason

The re-index also ran my two earlier passes through the LIVE pipeline for the first time (they had
previously only been applied directly to the store), which is why `calls` now carries
8,718 `withdrawn-kotlin-calls-to-non-invocable-property` rows:

```
calls resolved   47,336 -> 38,845     (the 8,718 property-call withdrawals now applied in-process)
calls by_design   1,121 ->  9,628
```

That is the intended behaviour of the guard already shipped, not a regression: those 8,718 rows
assert a call to a property declared with a non-function type.

Full scoped table after the re-index:

```
kind            edges  resolved  external  by_design   GAP
calls           58195    38845      7074       9628    2648
references      27665    17471      9626        124     444
contains        22619    21368         0       1251       0
uses            10133     8011       336         88    1698
imports          9916     6818      2835         55     208
instantiates     4839     3575      1118          1     145
decorates        4237      164      4010         46      17
overrides        2702       17         0       2685       0
exports          1870     1870         0          0       0
extends          1835     1800        29          0       6
implements        280      221        57          0       2
TOTAL          144291   100160     25085      13878    5168
contract: 144291 == 144291  PASS
internal coverage: 84.0%
```

Note the total is 144,291, not 144,288: the repair added 3 symbol-backed edges (`arguments` produced
new `contains`/`calls` rows that previously had no target at all).
