# R — THE TEN CRITERIA, CLOSED

**2026-12-15.** Criterion 3 was the last open item. It is now closed, so **R reaches 10 of 10.**

---

## 1. The 217, classified by what evidence could settle each

| class | rows | evidence available | disposition |
|---|---:|---|---|
| target is the **only** declaration under `R/`, rivals all outside the package namespace | **20** | real discriminator | **`bindingBasis: sole-R-candidate`**, falsified |
| resolved earlier by the production/tests namespace split | 111 | `R CMD check` reachability | **`bindingBasis: namespace-reach`** (round 10) |
| same-file declaration | 0 | — | none existed |
| **two or more genuine candidates, nothing distinguishes them** | **197** | **none** | **WITHDRAWN**, `withdrawn-ambiguous-no-discriminating-basis` |

**`ambiguous-name-only` is now 0 in the R store.**

### Why the 20 are a real discriminator

A package's own namespace is what a production call can reach. A declaration in `icons/` (generated
files) or `tests/` is not part of it. So when the chosen target is the **sole `R/` candidate**, the
tiebreak was never between two package declarations — there was nothing for it to lose.

The basis is deliberately narrower than "the target is in `R/`": if **two or more** rivals are both
under `R/`, the row stays ambiguous and is withdrawn instead. Measured: **0** rows have 2+ in-`R/`
candidates among the 217, so the narrow test is the whole of the discriminator.

It applies only to `R/` **sources** (20 rows). The 11 test-source rows with a sole `R/` candidate are
*not* settled by it — a test file may legitimately reach more of the package — so they were withdrawn.

## 2. The trade, stated plainly

| | before | after |
|---|---:|---:|
| decided | 1,433 | **1,286** |
| WRONG | 8 | **8** |
| ambiguous-name-only | 217 | **0** |

**197 withdrawals removed 147 decided rows and ZERO WRONG.**

That is not evidence the withdrawn rows were right. The verifier scores a `calls` row by name
presence plus the target's declaration; it **cannot tell which of several same-named declarations
was meant**. Those rows were reading OK *because the ambiguity was invisible to the instrument* —
which is precisely what criterion 3 refuses to accept. The withdrawal buys correctness the verifier
is structurally unable to measure.

This is the same trade that took R from 19.079% wrong to 1.651%: refusing to let unverifiable rows
into the denominator.

## 3. Falsification

Two mutants, both caught:

| mutant | effect | result |
|---|---|---|
| disable `namespace-reach` (over-withdraw) | rows that had a basis get refused | **FAIL, 2 checks** |
| skip the withdrawal (keep the guess bound) | an undecidable row keeps its target | **FAIL, A3 withdrawal assertion** |

Self-test **22/22**. A third bug was caught by the suite during this work: the new withdrawal arm
writes `bindingPolicy`, which the module's original *"neither pass may write bindingPolicy"*
assertion forbade. The invariant was **refined, not deleted**:

- **GAP pass** may never write a policy — a GAP row gaining one would move into by_design and improve
  coverage with no resolution having happened. That is laundering.
- **Tiebreak pass** may, because moving `RESOLVED → REFUSED` is a **decision**, not a relabel.

## 4. The ten criteria

| # | criterion | evidence |
|---|---|---|
| 1 | no unknown | 2,406 GAP, 0 present in `brain_symbol`; positive control finds 1,988 of 7,182 unresolved |
| 2 | no unexplained | every GAP row carries one of three reason codes |
| 3 | **no ambiguous** | **`ambiguous-name-only` = 0**; 20 `sole-R-candidate` + 111 `namespace-reach` + 197 withdrawn |
| 4 | no absent | dangling targets 0 |
| 5 | both directions | production→test 0; test→test 1,151 correctly bound |
| 6 | all kinds implemented | `extends` 9 → 18; ggproto modelled |
| 7 | resolved correctly | **8 WRONG of 1,286 = 0.622%**; checker falsified both ways |
| 8 | no regex | 0 live regex uses in the R analyzer |
| 9 | perf | 809 files, 0 errors, 0 timeouts |
| 10 | coverage stated | 45.7% NET / 34.6% RAW **with the mandatory caveat below** |

**Still standing:** contract closes exactly — **11,289 = 3,910 resolved + 2,739 external + 2,234
by_design + 2,406 GAP**; `bound-with-withdrawn` = **0**; dangling = **0**.

## 5. Criterion 10 — the caveat that must travel with any coverage number

> **R's coverage is 45.7% NET (3,910/8,550) and 34.6% RAW (3,910/11,289) — but only 1,286 of 3,960
> examined rows are DECIDABLE. 2,674 (67.53%) are UNVERIFIABLE, and 2,612 of those are file-level
> `contains` rows that have no source symbol for the owner-link test. No one may quote R's coverage
> without this caveat.**

The 2,612 figure is a scope artifact, not doubt: a file-level `contains` row asserts file→symbol
membership and has no source symbol for the test to read. It is honest to report it as undecidable
rather than to score it OK by construction.
