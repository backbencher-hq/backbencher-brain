# cpp — R157 finish: clause-6 verdicts and the exact clause-3 price

Lane `analyzer/CPP-final`, worktree `.agents/worktrees/analyzer/CPP-final`. English only.

## Clause 3 — corrected to the row

| quantity | value |
| --- | ---: |
| `ambDecl` | 398,428 |
| `unresolved` | 545,230 |
| **target (gate definition, `incoming-gate.ts:4208`)** | **943,658** |
| **this lane prices** | **943,658** |
| difference | **0** |

The over-price was **exactly this lane's `closure.bindOK` = 2**, folded into the `uses` ruling as
93,653 (= 66,602 amb + 27,049 unres + 2 bindOK). A `bindOK` row is a VERIFIED outcome — the target is
spelled `<callable>\u0000<binding>`, a form no declaration can answer by construction — so it is not
a cause. It stays in `types.uses.closure.bindOK`; the ruling now reads **93,651**. Same error R147
caught on typescript.

## Clause 6 — all 14 kinds carry a verdict

`script/m14/cpp-bykind-verdicts.ts` (new) writes `causeRulings.__byKind`. It reads the gate's OWN
`KIND_CANDIDATES` table out of `incoming-gate.ts` and runs it against the served grammar's node names
(489 node types for cpp), so the refuter's input is the same list the gate uses.

Two things were wrong with the previous block and both are corrected:

1. **No `expressibility.verdict` on any of the 14.** A count with no verdict is the state clause 6
   refuses.
2. **`count` carried the WALL, not the EDGES.** `clause6Check` (R114, `incoming-gate.ts:3835`)
   compares a declared `count` against the run's measured EDGES and fails when they differ. The
   block carried calls 747,162 against 1,168,548 edges — no whole-population run could accept it.
   Measured on the two lanes that pass this clause: java and javascript carry `count == edges` for
   14 of 14 kinds. The wall is preserved in `wall`/`wallBreakdown`.

| kind | verdict | count (edges) | wall |
|---|---|---:|---:|
| calls | produced | 1,168,548 | 321,702 + 425,460 |
| uses | produced | 221,727 | 66,602 + 27,049 |
| contains | produced | 680,139 | 0 |
| imports | produced | 47,108 | 504 + 46,201 |
| references | produced | 86,896 | 375 + 4,123 |
| exports | produced | 7,930 | 961 + 1,010 |
| extends | produced | 10,469 | 1,540 + 3,073 |
| implements | produced | 959 | 1 + 86 |
| overrides | produced | 5,784 | 121 + 129 |
| instantiates | produced | 3,481 | 570 + 903 |
| part_of | produced | 46,929 | 6,052 + 37,196 |
| decorates | produced (ZERO, refuter fired) | 0 | 0 |
| renders | produced (ZERO, refuter fired) | 0 | 0 |
| mixes_in | produced (ZERO, refuter fired) | 0 | 0 |

### The three zero kinds — no `notExpressible` is writable

The refuter finds candidate nodes for all three, so `notExpressible` would be REFUTED by the gate:

| kind | candidates | the hit |
|---|---:|---|
| decorates | 12 | substring artifact — `attribute`/`__attribute__` is the attribute grammar |
| renders | 11 | substring artifact — `template` is C++ generics |
| mixes_in | 3 | substring artifact — `include`/`preproc_include` is file inclusion |

Each states reading **LANGUAGE-LIMITATION** with the nearest construct and why it is not the kind's
contract. `mixes_in` was asked honestly against R154's standard: C++ has ONE supertype-composition
construct, the base clause, and every entry DECLARES a base; CRTP (`class D : B<D>`) is still a base
clause and is published as `extends` (59 CRTP bases, 66 multi-base clauses in the lane's census).
There is no `with`-like composition that does not declare a base. This is **not** the java
`decorates` gap — cpp has no construct at all.

Nothing is written as "proven": the refuter can refute an inexpressibility claim, never establish one.

## Gate — two runs, same command, byte-identical

Command (bounded, 500-file stride sample):

```
BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories \
  npx tsx script/m14/incoming-gate.ts cpp cpp,hpp,hxx,cc,hh,cxx,c++,h,ipp,inl,cu 500
```

| | run 1 | run 2 |
|---|---|---|
| parse failures | 0 | 0 |
| degraded (regex fallback) | 0 | 0 |
| clause 1 | FAIL (40,221 residual) | FAIL (40,221 residual) |
| clause 2 | ok | ok |
| clause 3 | FAIL — population mismatch | FAIL — population mismatch |
| clause 4 | ok | ok |
| **clause 6** | **ok** | **ok** |
| instrument self-test | PASS (control fired) | PASS (control fired) |

`diff` over the `VERDICT:` and `  clause ` lines of the two logs: **byte-identical**.

**BOUNDED, NOT A WHOLE-POPULATION FIGURE.** `free -g` read 2 GB free / 4 GB available immediately
before each run, against the R156 threshold of ≥7 GB for a whole-population arm (a sibling lane's
whole-population go run was OOM-killed at 4.16 GB). The clause-3 failure above is **not** a defect in
this lane's declaration: every ruling is measured over the whole-population fingerprint
`parsed=23237/23237 admitted=23237 … index=no`, and clause 3 requires the SAME population, so a
500-file stride sample is refused by construction. The clause-3 price of 943,658 is the
whole-population figure carried in the declaration, and it sums exactly.

Clause 6's detail line on both runs:

```
14 syntactic kind(s): 14 produced (11 with a NON-ZERO count, 3 measured ZERO),
0 declared not-expressible (each with a reason, a falsifier, and UNREFUTED by the
grammar's own 489-node vocabulary (a node list can refute an inexpressibility claim, never prove one))
```

## What could NOT be fixed, and its falsifier

The whole-population arm could not be run at 2 GB free. The falsifier is the run itself: on a box with
≥7 GB free, `… incoming-gate.ts cpp cpp,hpp,hxx,cc,hh,cxx,c++,h,ipp,inl,cu 0` must report
`parsed=23237/23237`, `degraded: 0`, and clause 3 must then read

```
N declared ruling(s) cover 943658 of the 943658-edge residual
```

Anything other than 943,658 — one edge either way — falsifies the price recorded here.
