# php — seven-criterion DONE audit (lead re-derivation, 2026-12-14)

Every number below was produced by the lead against the live store
(`.tmp-s2-php/projects/a25d2224…/brain.db`), not taken from a lane report.

## The store

```
edges 155,662 = resolved 65,472 + external 9,084 + by_design 64,507 + residual-policy 0 + gap 16,599
coverage 42.1% RAW (denominator 155,662) · 44.7% net of external (denominator 146,578, 9,084 set aside)
contract: closes    cross-check: agrees    1,987 files · 0 errors
```

## Criteria

| # | criterion | verdict | evidence |
|---|---|---|---|
| 1 | contract closes on a **lead** re-run | **MET** | `denominator.ts php` exit 0; buckets sum; both arms agree; 1,987/1,987 files, `indexingErrors: []` |
| 2 | coverage printed, every excluded file reasoned | **MET** | **both** ratios on one line (42.1% RAW / 44.7% net). 9,084 external rows all carry `externalReason`; 64,507 `by_design` all carry `bindingPolicy` |
| 3 | UNEXPLAINED = 0 or every row named | **MET** | 12 named causes sum to **16,599**; `unexplained` bucket absent. Largest class (`member-on-declared-owner-not-bound`, 6,710) audited 45/45 |
| 4 | wrong-rate ≥500 decided, 3 control arms | **MET** (2026-12-15, measurement + D12 falsification triad) | Measured (D11): **9,204 decided · 7,089 wrong · 77.021%** over `<corpus-root>/bb_tests/repositories/phpmyadmin` (1,232 `.php`); arms ARM 1 7,078 · ARM 2 603 · ARM 3 1,523 with **0** wrong bindings. **Falsification triad (D12): `falsify-php-oracle.ts` → `FALSIFICATION.json`: PASS** — plant-target **592/592 caught as WRONG** (0 refused, 0 false passes; the repointable OK bound population is 592 — 2,115 OK rows total, 7,089 wrong are r1-withdrawn refusals, disclosed), plant-text **2,115/2,115 stopped reading OK** (0 false passes), control-open **9,204/9,204 verdicts identical**; originals sha256 unchanged. All three arms fired. The printed arms are measurement strata, not the triad. |
| 5 | no regex added | **MET after a fix this round** | The externality fix `e74faf5028` DID add one regex literal — `phpUseIsExternal`'s `phpStripLeadingBackslashes(r).replace(/\\\\+$/, "")` at `src/ast/real-php-analyzer.ts:4180` — and `no-regex-gate.sh` reported exactly that line at HEAD (the earlier "0 regex constructs" claim was false). Replaced on 2026-12-15 with a character scan over trailing backslashes (commit `3e18a77e5`), `npx tsc --noEmit` exit 0; the gate now reports **5** literals in scope (r 1 · ruby 4, none php) and the regex census was regenerated at HEAD (`0496c9c29`: 6 → 5 usages). |
| 6 | mutant fails when the fix is reverted | **MET** | all 3 relevant falsifiers exit 0; each observed RED when reverted (recorded in their commits) |
| 7 | docs match the code | **MET (after 2 corrections, below)** | |
| | | **7 of 7** — 7 MET (criterion 4 closed on the D12 falsification triad, 2026-12-15; criterion 5 fixed) | |

## Criterion 4 must be read as what it measures

**77.021% is NOT "php class binding is 77% wrong."** All 7,089 wrong rows are **withdrawn by the r1 reachability
gate**, and zero are genuine mis-binds. The oracle prints this split itself:

```
ARM 1 plant-target : 7,078 decided · 7,078 NOT bound
ARM 2 plant-plant  :   603 decided ·    11 declared-but-unbound extends
ARM 3 control-open : 1,523 decided ·     0 WRONGLY bound to a project symbol
undecidable (excluded, not folded in): 4,509  [arm1 4,424 · arm2 85]
  by reason: use-function-or-const 3,571 · builtin-class 397 · declared-interface-not-class 218 ·
             declared-enum-not-class 205 · namespace-not-class 33
of the ARM 1 misses above: 7,078 were bound then WITHDRAWN by the r1 reachability gate
```

**ARM 3's zero is the control that matters**: not one absent class was bound to a project symbol. The lane's
wrong-rate is a statement about *one refusal pass*, with the exact mechanism named in
`validation/second-lanes/php/PATCH-fqn-edge-binding.md` (proven 5/5, applies cleanly, **not applied** — the file
is shared).

## Criterion 6 — the three falsifiers, run by the lead

```
verify-import-external-classification.ts   exit 0   (7/7; vendor control B1 stays external)
verify-r1-namespace-reachability.ts        exit 0   (7/7; control: js/ts/python NOT swept in)
verify-external-claim-taxonomy.ts          exit 0   (4/4; control: shadowed declaration not claimed)
```

Two of these were also falsified **by the lead** independently — the metadata publication removed → exit 1,
restored → exit 0 — and the r1 php membership removed → exit 1.

## Criterion 7 — two false statements found and fixed

1. The page claimed **"13,030 of 13,030 php rows were stored `is_external = 1`"** with no tense. Re-indexed, the
   store reads **7,758 at `is_external = 0`** and 5,272 at 1. The sentence now states both, and says which is
   before and after the fix.
2. The page described `metadata.phpUseExternality` as if it persisted. **`brain_import` has no `metadata`
   column** — verified against the schema: `id, project_id, file_id, imported_name, imported_as, import_path,
   import_type, is_external, package_name, line_number, resolved_symbol_id, time_created, time_updated`. The
   metadata spelling exists for the **worker's** branch at projection time; what survives in the store is
   `is_external`. The page now says so explicitly.

## What is still NOT done, stated plainly

php's GAP of 16,599 is fully named but **not reduced**. Of it, **8,191 rows (49.3%)** name a vendor/stdlib/
language fact that no project declaration could ever satisfy — those need an analyzer-side external claim, which
moves GAP to `external` and binds nothing (`R4`: say that, do not celebrate it). The largest single bucket,
**6,710 rows (40.4%)**, is a genuine closable **resolver** defect requiring a cross-file `extends` walk.

The patch that would bind **7,660** of them exists, is proven 5/5, and is blocked only by the shared-file rule.
