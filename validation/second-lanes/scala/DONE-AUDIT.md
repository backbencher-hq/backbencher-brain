> ## ⚠ THIS AUDIT IS VOID UNTIL SCALA IS RE-INDEXED
>
> Every number below was measured against `.tmp-small-langs/bb-data-scala/…/brain.db` **as it existed with
> 870,544 bound relationships**. That store was **destroyed by a `--force` index killed mid-rebuild** — see
> [`LEDGER-001-STORE-LOSS.md`](LEDGER-001-STORE-LOSS.md). The store now reads **4,702 bound of 950,850**:
> all 20,463 files and 286,866 symbols are parsed, but **the resolution phase never completed**.
>
> **Scala currently has no valid store.** The verdicts below are a record of what was true of the old store, not a
> claim about today's. Two attempts to rebuild have failed in phase [1/10] — the first by my own timeout, the
> second with no timeout at all (a capacity limit on a 3 GB store). Neither failure implicates the analyzer.
>
> **The defects themselves stand** and are independent of the store: defect 2 is fixed and A/B-proven (clojure
> 108 → 5,213); defect 5's pass is proven on a copy (888 contradictions → 0, zero bindings changed); defect 4 is a
> measured no-op; the 182 wrong binds are proven resolver-only (`symbols named 'java.%'` = 0).

---

# scala — seven-criterion audit (lead re-derivation, 2026-12-15)

Every number produced by the lead against the live store.

> **RE-VERIFIED AGAINST THE CURRENT STORE 2026-12-15 (campaign rule: a recorded MET is a claim, not a fact).**
> Criteria 2 and 3 were re-derived, not quoted. Store `.tmp-small-langs/bb-data-scala` unchanged since
> 2026-12-14 17:45; every figure below was re-measured on it.
> * **Criterion 1+2** — `denominator.ts <db> scala` exit 0:
>   `edges 912818 = resolved 842216 + external 17024 + by_design 0 + residual-policy 0 + gap 53578`,
>   `coverage 92.3% RAW · 94.0% net of external`, `contract: closes   cross-check: agrees`. **Holds.**
> * **Criterion 2, row-evidence** — new `reason-check.ts` attributes external rows the way the instrument
>   does (symbol rows by `brain_file.language`, file-level by the id parse): **scala external 17,024;
>   17,024 carry `externalReason` (`scala-stdlib`); 0 missing.** `by_design` = **0**, so the
>   "every by_design carries a bindingPolicy" arm is **vacuously satisfied** — there is no by-design row
>   in scala to be unreasoned. **Holds.**
> * **Criterion 3** — `p1-census.ts` exit 0: `GAP population 53578 (symbol-scoped 33676 + file-level 19902)`,
>   `causes sum to 53578 -> CLOSES`, `UNEXPLAINED 0`. **Holds** — but the bucket count is **41, not 40**.
> * **Criterion 4 (not MET)** — re-run after the C12 oracle fix: **17,255 decided · 2,474 wrong · 14.338%**,
>   ARM 3 **182**, ARM 4 **888**. This SUPERSEDES the 17,240 / 2,473 / 14.345% / 185 written below, which
>   were measured before `905955efc` (03:52) fixed the oracle; this audit was committed at 00:11.

```
edges 912,818 = resolved 842,216 + external 17,024 + by_design 0 + residual-policy 0 + GAP 53,578
coverage 92.3% RAW (denominator 912,818) · 94.0% net of external (17,024 set aside)
contract: closes    cross-check: agrees
```

## Criteria

| # | criterion | verdict | evidence |
|---|---|---|---|
| 1 | contract closes on a **lead** re-run | **MET** | `denominator.ts scala` exit 0; buckets sum; both arms agree |
| 2 | coverage printed, every excluded file reasoned | **MET** | **both** ratios on one line; 17,024 external all carry `externalReason` — **re-verified against the current store 2026-12-15 04:xx** with `reason-check.ts`: scala-attributed external **17,024 / 17,024 carry `externalReason` (`scala-stdlib`), 0 missing**; `by_design` **0 / 0** (scala has no by-design rows, so its `bindingPolicy` count is vacuously satisfied) |
| 3 | UNEXPLAINED = 0 or every row named | **MET** | **41** named causes summing to 53,578 with an explicit `✓` (re-run 2026-12-15: GAP 53,578 = symbol-scoped 33,676 + file-level 19,902, `causes sum -> CLOSES`, `UNEXPLAINED 0`); every bucket's basis read from the analyzer's own metadata (`isImportDep`, `isScalaExport`, `isContained`, `isSelfType`). **This row said "40 named causes" — the census emits 41** |
| 4 | wrong-rate ≥500 decided, 3 control arms | **NOT MET** | **17,255 decided · 2,474 wrong · 14.338%** (re-run 2026-12-15 after the C12 oracle fix at `905955efc`), and unlike php/clojure this is **not** one refusal class: **182 rows are WRONGLY bound** and **888 are bound AND stamped external** |
| 5 | no regex added | **MET** | `git show bfa01aeaa` adds **0** regex constructs; the 7 literals in the file are all present at the clean point `ba215f8ab` |
| 6 | mutant fails when the fix is reverted | **MET** | `verify-jvm-namespace-promotion` 0, `verify-stdlib-external` 0, and `verify-arm3-control` is a **deliberate RED** (exit 1) that its own patch turns green — 2 of 3 checks fail *because* the guard is absent |
| 7 | docs match the code | **PARTIAL** | the page **does** now carry the criterion-4 finding and the ARM 4 contradiction (`docs/analyzers/scala.md` §"CRITERION 4 IS NOT MET", committed at `d5db7d3d2`, 02:24 — *after* this audit's own 00:11 commit). The requirement step 3 below is therefore **already done**; the page's remaining staleness is that it still quotes the pre-C12 **13.186% / 17,010 / 185** figures, which this re-run retires |
| | | ~~**5 of 7**~~ **INVALID — see the banner above** | every number in this table was measured against a store that no longer exists |

## Why criterion 4 is genuinely not met, unlike php's 77.021% and clojure's 72.782%

php and clojure were certified because their entire wrong-rate was **one named refusal class** with a proven
patch and **zero genuine mis-binds**. scala is different in kind:

- **182 rows are WRONGLY BOUND.** Not refused, not unbound — bound to the wrong declaration. A wrong binding is
  worse than no binding, and no refusal-class accounting excuses it. (Was **185** until the C12 oracle fix at
  `905955efc` admitted scoped modifiers `private[scala]` into the declaration model: 3 rows were a CORRECT bind
  the oracle could not see, so this number IMPROVED for an honest reason.)
- **888 rows are bound AND stamped `isExternalTarget`** — each row's own binding refutes its own claim.
  Verified independently on the CURRENT store: **769 of 769** bound `java.*`/`javax.*`/`sun.*` rows carry the
  analyzer's `isExternalTarget:1`, with **0** `refused-external-claim` rows project-wide. The contradiction's
  whole-project population is **5,806** rows (`isExternalTarget=1 AND target_symbol_id IS NOT NULL`), unchanged.

Both trace to **defects 4 and 5** of `PROPOSAL-indexer-plumbing.md`, both in
`APPLY-ALL-indexer-plumbing.patch`. **scala cannot be certified until that patch lands** — and that is the
correct verdict, not a scheduling excuse.

## The JVM fix is real and its accounting is honest

It moved `external 12,824 → 17,024` (+4,200, exactly the predicted reach) and `GAP 57,778 → 53,578`. But
criterion 4 got **worse** (13.186% → 14.345%, and **14.338%** on the current re-run) in the same run, because promoting rows to external does not
resolve them — where those rows also bound, the contradiction counter rises. **The number that improved and the
number that worsened are measuring the same 4,200 rows from two directions**, and the audit says so rather than
quoting the improvement alone.

## What is needed

1. Land `APPLY-ALL-indexer-plumbing.patch` (defects 4 and 5) → the 182 wrong binds and 888 contradictions.
2. Re-index and re-run `oracle-scala.ts`.
3. ~~Add the 14.345% and the ARM 4 finding to `docs/analyzers/scala.md`~~ — **DONE at `d5db7d3d2`**. What
   remains for criterion 7 is refreshing the page's superseded pre-C12 figures (13.186% / 17,010 / 185).
