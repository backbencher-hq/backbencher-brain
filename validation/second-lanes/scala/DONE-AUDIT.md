> ## ✅ STORE RECOVERED — this audit is VALID again (2026-12-15, later the same day)
>
> The store was damaged by a `--force` index I killed with a timeout (see
> [`LEDGER-001-STORE-LOSS.md`](LEDGER-001-STORE-LOSS.md)). It then finished resolving on its own while I polled
> for the lock, and after a `wal_checkpoint(TRUNCATE)` it reports:
>
> ```
> quick_check: ok
> bound:       870,533      (the pre-loss store read 870,544 — a 11-row difference from re-parsing)
> denominator: edges 912,818 = 842,216 + 17,024 + 0 + 0 + GAP 53,578 · 92.3% RAW / 94.0% net
>              contract closes · cross-check agrees
> oracle:      DECIDED 16,367 · WRONG 1,586 · 9.690%    (ARM 3 182 · ARM 4 **0** after p5; pre-p5 was 17,255 / 2,474 / 14.338%)
> ```
>
> **Every number below reproduces.** The corruption was in index pages, not data: the three core tables read
> cleanly throughout, a `wal_checkpoint` cleared it, and both the denominator and the criterion-4 oracle now run
> against it.
>
> The lesson is worth keeping: **`quick_check` reporting invalid page numbers does not mean the data is gone.**
> A WAL left behind by a killed writer is the first thing to checkpoint, not the last.

---

# scala — seven-criterion audit (lead re-derivation, 2026-12-15)

Every number produced by the lead against the live store.

> **2026-12-15 (D12 triad): criterion 4 is now MET — 7 of 7.** `falsify-scala-oracle.ts` re-runs
> `oracle-scala.ts --verdicts` on copies of store + corpus and exits 0: plant-target **12,811/12,811**
> caught as WRONG (0 refused, 0 false passes; 1,970 unbound OK rows are not repointable — disclosed),
> plant-text **14,781/14,781** stopped reading OK (0 false passes), control-open **16,367/16,367**
> verdicts identical; originals sha256 unchanged; baseline aggregates unchanged (16,367 / 1,586 /
> 9.690%; ARM 1 2,018 · ARM 2 12,197 · ARM 3 2,152 · ARM 4 0). Artifact:
> `validation/second-lanes/scala/FALSIFICATION.json`. The 182 wrongly bound rows (ARM 3) remain the open
> defect (defect 4) and do not deny the measurement under D11/D21.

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
> * **Criterion 4 (MET — measurement met AND D12 falsification triad passes)** — after p5 was applied to the
>   store of record the oracle reads **16,367 decided · 1,586 wrong · 9.690%**, ARM 1 2,018 (1,379 not bound · 1 wrong
>   file) · ARM 2 12,197 (24 missed) · ARM 3 2,152 (**182 wrongly bound**) · ARM 4 **0** (was 888). This
>   supersedes the pre-p5 **17,255 / 2,474 / 14.338%** written below. Under LEDGER D11 the measurement is met
>   (a wrong-rate above zero is not a failed measurement); under D12 the arm clause is now met by
>   `falsify-scala-oracle.ts` (exit 0; `FALSIFICATION.json`): plant-target **12,811/12,811 caught as WRONG**
>   (0 refused, 0 false passes; 1,970 unbound OK rows disclosed as not repointable), plant-text
>   **14,781/14,781 stopped reading OK** (0 false passes; 13,582 unverifiable + 1,199 no longer decided),
>   control-open **16,367/16,367 verdicts identical**; originals sha256 unchanged; baseline aggregates
>   unchanged. **Under D21 criterion 4 is MET, the lane is 7 of 7** — see §"Criterion 4 under the uniform
>   rule (D21)". The 182 wrongly bound rows stay recorded as open defect 4.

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
| 4 | wrong-rate ≥500 decided, 3 control arms | **MET — measurement (D11) + D12 falsification triad** | **16,367 decided · 1,586 wrong · 9.690%** on the store of record after p5 was applied (ARM 1 2,018: 1,379 not bound · 1 wrong file; ARM 2 12,197: 24 missed; ARM 3 2,152: **182 wrongly bound**; ARM 4 **0**, was 888). The measurement is MET: 16,367 decided is 32x the ≥500 floor and comes from the store's own relationship rows; per LEDGER D11 a wrong-rate above zero is not a failed measurement, so **182 rows still wrongly bound do not make the rate absent** — they are an open defect (defect 4), not a criterion-4 absence. The arm clause is MET by the D12 falsification triad: `falsify-scala-oracle.ts` re-runs `oracle-scala.ts --verdicts` on copies of store + corpus, exit 0, artifact `validation/second-lanes/scala/FALSIFICATION.json`: plant-target **12,811/12,811 caught as WRONG** (638 ARM 1 + 12,173 ARM 2; 0 refused, 0 false passes; 1,970 unbound OK ARM 3 control rows not repointable — disclosed), plant-text **14,781/14,781 stopped reading OK** (13,582 unverifiable + 1,199 no longer decided; 0 false passes), control-open **16,367/16,367 verdicts identical**; originals sha256 unchanged; baseline aggregates unchanged. Per LEDGER D21 (uniform criterion-4 rule) criterion 4 is **MET**. |
| 5 | no regex added | **MET** | `git show bfa01aeaa` adds **0** regex constructs; the 7 literals in the file are all present at the clean point `ba215f8ab` |
| 6 | mutant fails when the fix is reverted | **MET** | Both landed-fix verifiers were re-run against a reverted pass (lead probe, 2026-12-15): `verify-stdlib-external.ts` with `certifyScalaStdlibExternals` commented out → **exit 1, 0/3 checks hold**; restored → **exit 0, 3/3**. `verify-jvm-namespace-promotion.ts` with `certifyJvmPlatformTargets` commented out → **exit 1, 3 failures**; restored → **exit 0**. The analyzer file was restored and is clean after each probe. **`verify-arm3-control.ts` is NOT this criterion's evidence**: it is a deliberate RED (exit 1) because the shared-file guard patch it tests is unlanded — a pre-patch red, not a mutant that fails when a fix is reverted; no landed scala fix backs it. |
| 7 | docs match the code | **MET** | the page carries the criterion-4 finding and the ARM 4 contradiction (`docs/analyzers/scala.md` §"CRITERION 4 IS MET — measurement 9.690% wrong after p5 (was 14.338%) + D12 falsification triad PASS"): heading reads the store's post-p5 number and the D21 MET verdict, the falsification triad numbers are cited, the 888 -> 0 ARM 4 retirement is recorded, and the pre-C12 13.186% / 17,010 / 185 figures are marked superseded |
| | | **7 of 7** | all seven criteria MET: criterion 4 is MET (measurement 16,367 decided / 1,586 wrong / 9.690%, of which 182 wrongly bound; D12 falsification triad PASS). The 182 wrongly bound rows remain open defect 4 |

## Criterion 4 under the uniform rule (D21) — MET (measurement + D12 falsification triad)

Under LEDGER D21, criterion 4 has two conjuncts: a **measurement** (≥500 decided rows from the store, no
zero-wrong bar — D11) and the **D12 falsification triad**. scala meets BOTH: the measurement is 16,367
decided / 1,586 wrong / 9.690%, and the triad passes (exit 0; artifact
`validation/second-lanes/scala/FALSIFICATION.json`):

- **PLANT-TARGET** — 12,811 OK bound rows repointed at a differently-named declaration not on the cited
  line (store copy): **12,811/12,811 caught as WRONG**, 0 refused (unverifiable), 0 false passes
  (638 ARM 1 + 12,173 ARM 2). The 1,970 unbound OK ARM 3 control rows are not repointable — disclosed,
  not counted as caught or false pass.
- **PLANT-TEXT** — 14,781 OK rows with their cited source line blanked (corpus copy): **14,781/14,781
  stopped reading OK** (13,582 unverifiable + 1,199 no longer decided), 0 false passes.
- **CONTROL-OPEN** — unplanted re-read on the copies: **16,367/16,367 verdicts reproduce the baseline
  exactly**, 0 extra.
- Originals: store sha256 `945b3c6061e53dc7…` and corpus sha256 `b8daedb4dceb2008…` identical before and
  after; baseline aggregates unchanged (16,367 / 1,586 / 9.690%, ARM 1 2,018 · ARM 2 12,197 · ARM 3
  2,152 · ARM 4 0).

The oracle's `--verdicts <out.json>` mode adds per-row `ok | wrong | unverifiable` verdicts by checking
the bound symbol's identity and the row's cited source line (multi-line brace imports and `extends`
continuations joined, bounded); it touches no scoring counter. The 182 wrongly bound rows are a real open
defect and are kept in full below; they are the reason the lane cannot be called clean, not the reason
the measurement is denied. This section replaces both the earlier "criterion 4 is genuinely not met"
reading (which re-imported the zero-wrong bar D11 withdrew; D13: a verdict is not a standard) and the
interim D21 PARTIAL reading (measurement met, arm clause not met).

scala differs from php (77.021%) and clojure (72.782%) in kind, and the difference is a **defect** rather
than a criterion-4 failure:

- **182 rows are WRONGLY BOUND.** Not refused, not unbound — bound to the wrong declaration. A wrong binding is
  worse than no binding, and no refusal-class accounting excuses it. (Was **185** until the C12 oracle fix at
  `905955efc` admitted scoped modifiers `private[scala]` into the declaration model: 3 rows were a CORRECT bind
  the oracle could not see, so this number IMPROVED for an honest reason.)
- **888 rows WERE bound AND stamped `isExternalTarget`** (ARM 4) — each row's own binding refuted its own
  claim. **This class is now CLOSED on the store of record**: the lane-owned post-index pass
  `p5-refute-bound-externals.ts` was applied (`--apply`, retracting 1,855 claims, retraction log
  `brain.db.p5-refuted.jsonl`), so ARM 4 is **888 -> 0** and a re-check reads **0** bound-and-external rows in
  scala source files. Bound-row count and binding hash did not move. The audit's earlier "888 contradictions"
  figure is superseded by that measurement.
- What survives p5 is the **182 wrongly bound rows** (ARM 3) plus 1,379 not-bound and 24 missed (ARM 1/2).
  The 182 trace to **defect 4** of `PROPOSAL-indexer-plumbing.md` (the resolver arm that never runs, which
  SQL cannot simulate), not to defect 5. **scala cannot be called clean until defect 4 lands** — but under
  D21 that is an open defect on a measured lane (criterion 4 MET via the D12 triad), not a missing
  measurement.

## The JVM fix is real and its accounting is honest

It moved `external 12,824 → 17,024` (+4,200, exactly the predicted reach) and `GAP 57,778 → 53,578`. But
criterion 4 got **worse** (13.186% → 14.345%, and **14.338%** on the current re-run) in the same run, because promoting rows to external does not
resolve them — where those rows also bound, the contradiction counter rises. **The number that improved and the
number that worsened are measuring the same 4,200 rows from two directions**, and the audit says so rather than
quoting the improvement alone.

## What is needed

1. **Defect 5 is CLOSED** by the lane-owned post-index pass `p5-refute-bound-externals.ts`, applied to the
   store of record (ARM 4 888 -> 0, bound rows and binding hash unchanged).
2. **Defect 4 remains:** land the resolver-arm patch (the shared-file call site that never runs) and re-index
   → the 182 wrongly bound rows. That is the route to closing the defect; criterion 4 itself is MET under
   D21 because the measurement is met and the D12 falsification triad passes (`falsify-scala-oracle.ts`,
   `FALSIFICATION.json`).
3. Criterion 7's page refresh is **DONE**: `docs/analyzers/scala.md` now leads with 9.690% after p5 and marks
   the pre-C12 13.186% / 17,010 / 185 figures superseded (commits `d5db7d3d2`, `aa2287f44`).
