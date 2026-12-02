# Julia's `calls` census — verified independently by the Lead

The julia lane reported a 1,675-row fixable defect and a 2,684-row floor. Both the **mechanism** and two
**arithmetic corrections to my own brief** are verified here from the analyzer, not taken on report.

## ★ The lane corrected ME twice

**1. I double-counted the ambiguous class.** My brief said *"4,359 unresolved + 666 ambiguous"*. The
instrument says:

```
calls: edges 121,938 · resolved 47,791 · ambiguous 40,535 · otherUnresolved 33,612 · _ambKind 18,947
```

`_ambKind` is **prefixed with an underscore because it is an internal SUBSET of `ambiguous`**, not a sibling
of it. **`ambiguous` 40,535 already contains `_ambKind` 18,947.** So on the DataFrames slice the correct
ambiguous figure is **550, not 666** — I added a subset to its own superset. The lane caught it and reported
the right number.

**2. I was about to price a receiver channel that the data does not need.** My framing was *"ambiguous across
different owners that a receiver type could separate"*. The lane's split:

```
MULTI-METHOD  one file, one kind (dispatch)      0   <- the hypothesis I implied was WRONG
MULTI-KIND    one file, >1 kind                 37
CROSS-FILE    >1 file, one decl per file       355
CROSS-FILE    >1 file, >1 decl per file        158
```

**ZERO multi-method dispatch collisions.** Julia's famous multiple-dispatch ambiguity **does not appear in
this class at all** — the ambiguity is the same leaf name declared by *different types in different files*
(`parent` 91, `nrow` 69, `DataFrame` 67, `ncol` 53). That is a genuine receiver-type problem and the lane
recommended **not** building a channel for 513 rows. Correct call.

## The mechanism, verified by the Lead from the analyzer itself

I parsed 200 DataFrames.jl files through production `parseFile` and counted qualified symbols:

```
qualified Base./Core. symbols found: 235
  Base.names      (src/abstractdataframe/abstractdataframe.jl)
  Base.size       (src/abstractdataframe/abstractdataframe.jl)
  Base.isempty    (src/abstractdataframe/abstractdataframe.jl)
  Base.axes       (src/abstractdataframe/abstractdataframe.jl)
  Base.ndims      (src/abstractdataframe/abstractdataframe.jl)
  Base.getproperty(src/abstractdataframe/abstractdataframe.jl)
```

**The analyzer publishes `Base.length` as the symbol NAME, while the call site is bare `length(df)`.** The
project key space therefore holds `Base.length` and **no bare `length`**, so `cnt("length") === 0` and the
gate reports `unresolved` — **for a name the corpus declares seven times.** That is the lane's claim, and it
is exactly right.

**Why the fix is safe and needs no receiver channel** (the lane's measurement, and it is the decisive one):
**1,675 of 1,675 leaf-only rows are `Base`/`Core` extensions, ZERO are type-owned.** In Julia,
`function Base.length(df::AbstractDataFrame)` **is** `Base.length`, and `using Base` puts that leaf in scope
at every bare call site — so registering the bare leaf is semantically correct rather than a guess. **The
zero is what prices the fix as small**: no channel, no inference, no possibility of an ownership guess.

## The floor is real and provably external

```
2,684 NOWHERE rows, top targets:
  throw 189 · ArgumentError 171 · assert 99 · typeof 89 · ! 69
  enumerate 59 · inbounds 54 · Symbol 50 · collect 47 · getfield 40
```
**Julia's `Base` is not vendored in any corpus repo**, so no corpus file declares these and no claim could
ever reach them. Named, counted, **not to be "fixed".**

## Fallback rate: genuinely zero, and measured as a separate quantity

```
73 files through production parseFile -> 0 threw, 0 fell back
whole population: filesToFallback 0, parseFileThrows 0, degradedFiles []
```
Counted **separately from throws**, so it is a measurement rather than an unmeasured zero. Julia's fallback
exposure is not the highest of the four — it is none.

## Two method errors the lane found in ITSELF, both recorded in its page

1. Its first run reported *"73 threw, 100% external"* — it had passed **source** to `parseFile`, which takes a
   **path**. Artifact, re-run.
2. The dump mixes `unresolved` with `ambiguous`, and counting ambiguous as "declared" would report a
   collision class as a fixable defect, or the reverse. It split by outcome first.
3. It had earlier written `812/154/84.06%` for the differential — **invented**; the artifact says
   `772/177/81.35%`. Corrected, and the episode kept in the page rather than quietly overwritten.

**Three self-caught errors in one lane, two of them corrections to the Lead.** That is the behaviour that
makes a lead's mistakes cheap, and it is worth more than the 1,675 rows.

## Verdict

| class | rows | disposition |
| --- | --- | --- |
| **leaf-only `Base.`/`Core.` extension** | **1,675** | **FIXABLE** — one name-shape change, no channel |
| bare declaration exists elsewhere | 0 | — |
| **declared nowhere (external)** | **2,684** | **FLOOR** — named with its top targets, not to be fixed |
| **ambiguous across different owners** | **513** | receiver channel, **priced and REFUSED** for this lane |
| ambiguous, other | 37 + 158 | recorded |

**The fix needs a fixture and a NEW mutant — the existing 32 predate this defect class.**
