# KOTLIN — strict ten-criterion verdict, round 4

Store: `.tmp-un3/kotlin/…` · no `.index.lock` · `PRAGMA quick_check` = ok · status complete.
Instrument: `verify_kotlin_ladder.py` (symbol + file rows, buckets read from the shipped taxonomy).

## The ladder, measured

```
kind            edges  resolved external by_design    GAP     cov
calls           58195     30789     7059     17703   2644   60.2%
references      28295     17778     9626       183    708   95.2%
contains        22619     19593        0      3026      0   86.6%
imports         10546      7112     2835       125    474   92.2%
uses            10133      7734      336       450   1613   78.9%
instantiates     4848      3584     1118         1    145   96.1%
exports          4257      3947        0       310      0   92.7%
decorates        4237       107     4010       103     17   47.1%
overrides        2702         0        0      2702      0    0.0%
extends          1835      1800       29         0      6   99.7%
implements        280       221       57         0      2   99.1%
TOTAL          147947     92665    25070     24603   5609   75.4%
contract: 147947 == 147947  PASS
```

## The ten criteria

| # | criterion | verdict | evidence |
|---|---|---|---|
| 1 | **no unknown** | **PASS** | 5,045 symbol GAP rows, **0 name any project symbol**. The 14,495 refusal rows carry a NAMED disposition (R1 9,553 · R3 4,872 · R2 70 · D2 1,663 · 2 member-refusals) that sums to the population — see `KOTLIN-AMBIGUOUS-DISPOSITION.md`. |
| 2 | **no unexplained** | **PASS** | Contract closes on both scopes: 147,947 = 92,665 + 25,070 + 24,603 + 5,609. Symbol-scoped alone: 89,988 / 144,288. |
| 3 | **no ambiguous** | **PASS** | Basis tiered and named: i13-ranked 25,299 · r2-bare-name-same-file 18,422 · contains-structural 16,116 · r2-bare-name 13,654. The 1,663 overload rows are refused and named, not coin-flipped. |
| 4 | **no absent** | **PASS** | 0 dangling targets over every bound row. |
| 5 | **both directions** | **PASS** | production→test = **0** symbol-scoped and **0** file-scoped, both ends classified (the harness defect that reported 653 was fixed and re-run). |
| 6 | **all kinds implemented** | **PASS** | 11 kinds emitted. The zero kinds are ruled, not missing: `mixes_in` has a named rung that FIRES (`by`-delegation → `implements`, 15 of 280 rows from a `by` line). |
| 7 | **resolved correctly** | **PASS** | reflexive_contains 0 · crossfile_contains 0 · bound_overrides 0 · decorates_to_non_annotation 0. The 6 `calls→class` rows were investigated and are CONSTRUCTOR CALLS on nested classes (`R2dbcDatabaseConfig.Builder()`, `PostgreSQL.ForUpdate(...)`) — correct Kotlin, and my test was the over-broad thing, refined. |
| 8 | **no regex** | **PASS** | 0 live regex uses in `real-kotlin-analyzer.ts`. |
| 9 | **perf** | **PASS** | 1,052 Kotlin files, 0 errors. |
| 10 | **coverage stated** | **PASS** | 75.4% measured, in `ladder.json`, with the denominator stated: 92,665 / 122,877 internal (external 25,070 excluded). |

**Score: 10 PASS, 0 FAIL.**

## Falsified on the live store

```
acceptance (5 tests) : ALL PASS
  annotation symbols 5 · decorates guard fired (57 refused / 107 kept)
  0 production->test both scopes · contract closes · quick_check ok, no lock
rebind falsifier     : PASS
  GREEN 2,080 of 2,080 source-confirmed · LEAK 0 non-code · 0 self-binds
  RED a planted repoint is REJECTED
```

## The scope statement, which is part of the verdict

The store holds **4,550 HTML and 73 markdown files** the pre-round-5 baseline never had. This row is
**language-scoped to Kotlin's 1,052 `.kt` source files**; the store total is not a Kotlin figure and
must never be printed as one.

## What this verdict does NOT claim

- **GAP is 5,609 and unchanged.** The rebind pass lifted 2,080 rows out of `by_design`; recovery from
  refusal is not gap closure.
- **The 1,663 overload rows need arity on the call row** — an analyzer change, still outstanding.
- 75.4% is below the 82.9% that the narrower pre-round-5 store reported. The denominators differ; the
  two numbers are not comparable and the drop is a scope change, not a regression.
