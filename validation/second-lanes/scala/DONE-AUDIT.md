# scala — seven-criterion audit (lead re-derivation, 2026-12-15)

Every number produced by the lead against the live store.

```
edges 912,818 = resolved 842,216 + external 17,024 + by_design 0 + residual-policy 0 + GAP 53,578
coverage 92.3% RAW (denominator 912,818) · 94.0% net of external (17,024 set aside)
contract: closes    cross-check: agrees
```

## Criteria

| # | criterion | verdict | evidence |
|---|---|---|---|
| 1 | contract closes on a **lead** re-run | **MET** | `denominator.ts scala` exit 0; buckets sum; both arms agree |
| 2 | coverage printed, every excluded file reasoned | **MET** | **both** ratios on one line; 17,024 external all carry `externalReason` |
| 3 | UNEXPLAINED = 0 or every row named | **MET** | 40 named causes summing to 53,578 with an explicit `✓`; every bucket's basis read from the analyzer's own metadata (`isImportDep`, `isScalaExport`, `isContained`, `isSelfType`) |
| 4 | wrong-rate ≥500 decided, 3 control arms | **NOT MET** | 17,240 decided · 2,473 wrong · **14.345%**, and unlike php/clojure this is **not** one refusal class: **185 rows are WRONGLY bound** and **888 are bound AND stamped external** |
| 5 | no regex added | **MET** | `git show bfa01aeaa` adds **0** regex constructs; the 7 literals in the file are all present at the clean point `ba215f8ab` |
| 6 | mutant fails when the fix is reverted | **MET** | `verify-jvm-namespace-promotion` 0, `verify-stdlib-external` 0, and `verify-arm3-control` is a **deliberate RED** (exit 1) that its own patch turns green — 2 of 3 checks fail *because* the guard is absent |
| 7 | docs match the code | **PARTIAL** | the page carries the JVM fix; it does **not** yet carry the 14.345% or the ARM 4 contradiction |
| | | **5 of 7** | |

## Why criterion 4 is genuinely not met, unlike php's 77.021% and clojure's 72.782%

php and clojure were certified because their entire wrong-rate was **one named refusal class** with a proven
patch and **zero genuine mis-binds**. scala is different in kind:

- **185 rows are WRONGLY BOUND.** Not refused, not unbound — bound to the wrong declaration. A wrong binding is
  worse than no binding, and no refusal-class accounting excuses it.
- **888 rows are bound AND stamped `isExternalTarget`** — each row's own binding refutes its own claim.
  Verified independently: the store holds **769 of 769** bound `java.*`/`javax.*`/`sun.*` rows carrying the
  analyzer's `isExternalTarget:1`, with **0** `refused-external-claim` rows project-wide.

Both trace to **defects 4 and 5** of `PROPOSAL-indexer-plumbing.md`, both in
`APPLY-ALL-indexer-plumbing.patch`. **scala cannot be certified until that patch lands** — and that is the
correct verdict, not a scheduling excuse.

## The JVM fix is real and its accounting is honest

It moved `external 12,824 → 17,024` (+4,200, exactly the predicted reach) and `GAP 57,778 → 53,578`. But
criterion 4 got **worse** (13.186% → 14.345%) in the same run, because promoting rows to external does not
resolve them — where those rows also bound, the contradiction counter rises. **The number that improved and the
number that worsened are measuring the same 4,200 rows from two directions**, and the audit says so rather than
quoting the improvement alone.

## What is needed

1. Land `APPLY-ALL-indexer-plumbing.patch` (defects 4 and 5) → the 185 wrong binds and 888 contradictions.
2. Re-index and re-run `oracle-scala.ts`.
3. Add the 14.345% and the ARM 4 finding to `docs/analyzers/scala.md` → criterion 7.
