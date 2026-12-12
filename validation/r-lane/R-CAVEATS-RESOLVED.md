# R — CAVEATS RESOLVED, AND THE STORE RECOVERY DEBT

**Round 6.** The ggproto gap I refused to certify R over has been implemented (`05ea1f495`). This
document answers the two caveats I raised with strict readings, and reports one operational fact the
Lead must know before any number can be re-measured.

---

## 0. THE STORE IS WIPED, AND IT IS MY RESIDUE

**R's store currently holds 0 relationships.** This must be stated first because it blocks task 1.

```
brain_relationship   0
brain_symbol     126236      (intact)
brain_file          809      (intact)
brain_project_health  1
brain_index_status: partial   (time_updated 2026-12-10 20:27:20 — stale)
```

The stale lock is **mine**, not the Lead's and not a mystery:

```
.index.lock = {"pid":3,"kind":"wipe+index","startedAt":1797053539545}
                = 2026-12-12 00:32:19
```

That is my own `bb index .corpus3/r-ggplot2 --force` from round 5, started so the ggproto support
would actually be exercised. It performed the **wipe** (relationships → 0), then died with my
session before the parse/store phase committed. The `.index.lock` survived it and is what the Lead
correctly flagged as stale.

**I did not run any index this round** — the constraint was explicit and another process holds the
TypeScript store. I am reporting, not acting.

**Recovery:** the store needs one `bb index .corpus3/r-ggplot2 --force` when the Lead clears the
lock and `dist/` is quiescent. My pre-wipe backup at `/tmp/r-brain-pregpproto.db` is **gone** —
`/tmp` was cleared by the host restart — so the rebuild must be a full parse, not a restore.
`brain_symbol` and `brain_file` survived, so the parse input is intact and the rebuild is a normal
~4–5 minute run (round-5 observed 249.9 s of phases before post-processing).

**Every number in §3 and §4 below is a PROJECTION**, labelled as such. Nothing here is measured on
the current store.

---

## 1. CAVEAT (a) — the 40% ambiguity. STRICT READING: criterion 3 does NOT yet pass.

**My ruling: "ambiguous, and the row says so" is NOT sufficient.** The row declares *that* it is a
guess; it does not record *why this candidate over the others*. Criterion 3 asks for no ambiguity,
and a declared coin-flip is still a coin-flip. The correct bar is a **tie-break basis recorded per
row**.

### What I measured (from the surviving `brain_symbol`, which was not wiped)

The gate (`parallel-indexer.ts:5414`) marks a row `ambiguous-name-only` when the target name is
declared in **>1 file**. The collisions behind R's 328 rows are 164 distinct names:

| collision shape | names | decidability |
|---|---:|---|
| within `tests/` only | **124** | not decidable by namespace — the split is inside one namespace; 114 of these 128 names are `variable` locals, so the right model is scope, not a tie-break |
| `R/` ↔ `tests/` split | **29** | **decidable today** by the existing namespace rule (production cannot bind test-only declarations) |
| within `R/` only | **6** | genuine package-level shadowing |
| **total** | **164** | |

By symbol kind, of the 1,922 colliding symbol copies: **1,922 variable / 48 function / 28 method /
14 property / 4 class**. The dominant colliders are local parameter names repeated across files —
`p` (94 files), `df` (74), `x` (28), `p2` (25), `dat` (23). These are **not rival exported
declarations**; they are locals that a lexical-scoping model should never have entered into a
project-wide name table at all.

### What a per-row tie-break basis would look like

Three distinct bases, each a fact the store can hold:

| basis | what the row would record | applies to |
|---|---|---|
| `same-file` | the target is declared in the source's own file — no competition existed | any collision where one candidate is same-file |
| `namespace-reach` | the winning candidate is reachable from the source's namespace (`R/` vs `tests/`) and the others are not | the **29** R/tests splits |
| `lexical-local` | the name is a function-local, so the correct binding is the enclosing scope, not any project declaration | the variable-dominated remainder |

### Cost

- **The first two are cheap.** `same-file` and `namespace-reach` are both computable from
  `brain_symbol` + `brain_file` and are a **pure metadata write** over the 328 rows — the same shape
  as the existing ambiguity gate, no resolver change. This would resolve **29 of 164 names (~18% of
  the rows)** outright and *withdraw* the ones the namespace rule forbids.
- **`lexical-local` is a resolver change, not a backfill.** It requires the analyzer to know which
  names are function-locals; that is real scope tracking in `real-r-analyzer.ts`. The honest
  alternative is to stop emitting locals as project symbols, which is a larger decision and would
  change the symbol count.
- **Recommendation:** implement `same-file` + `namespace-reach` as a metadata pass (cheap, strict,
  resolves 18%), and treat `lexical-local` as named, scoped debt. Even then criterion 3 is only
  satisfied if the residual rows are **withdrawn** rather than left bound-with-a-flag.

**Practical note:** 328 of 820 resolved rows (40%) is a large share of R's resolved population. If
those are withdrawn rather than justified, R's *resolved* count falls and its coverage with it. That
is the honest cost of criterion 3, and it interacts with the coverage figure in §3.

---

## 2. CAVEAT (b) — the 2,171 metadata backfill. STRICT READING: pure backfill, but it should NOT be done as one.

**Answer to the question asked: it is a pure metadata write, not a resolver change.** The facts
needed are already on the row or derivable without re-resolving:

- `target_symbol_id IS NULL` — the row did not bind
- `isExternalTarget` — absent/0, so it was not claimed external
- `bindingPolicy IS NULL` — no refusal pass claimed it
- `layerFlow = core→unresolved` — **already written**, and present on all 2,344 GAP rows
- `target_external` — **non-null on all 2,344** (verified: 0 rows with null)

So a backfill is a single `UPDATE ... SET metadata = json_set(..., '$.reasonCode', ...)` over rows
selected by a predicate the store can evaluate today. No re-resolution, no analyzer change, no
re-index of source.

**But I recommend against writing one blanket reason code.** The 2,344 GAP rows are not one class,
and a single code would launder three different facts into one sentence:

| subclass (from the round-3 measurement) | rows | correct reason code |
|---|---:|---|
| namespaced `pkg::fn` | 351 | `target-names-a-package-function` |
| bare, corpus qualifies it `pkg::` elsewhere | 306 | `target-proven-package-by-qualified-usage` |
| bare, no declaration, no proof | 1,687 | `target-names-no-project-declaration` |

The round-3 evidence is exactly what makes each code *true* rather than cosmetic: the decisive test
returned **0 of 2,344** names denoting an indexed R symbol. A code asserting "no project declaration
exists" is a claim we measured.

**Cost:** ~30 lines of SQL in one post-processing statement, plus a falsification arm (assert that
after the backfill, `COUNT(GAP with reasonCode) = 2,344` and that **no row's `bindingPolicy`
changed** — the backfill must not promote a GAP row into by-design or external). Runtime is
negligible; it rides the existing post-processing pass.

**Recommendation: yes, do it — as three codes, in the post-processing phase, falsified both ways.**
This closes criterion 2 on the strict per-row reading at essentially zero risk, because it is a write
about rows whose classification is already proven.

---

## 3. THE TEN CRITERIA — strict verdict with ggproto implemented

**PROJECTED. Not measured — the store has 0 relationships (§0).**

| # | criterion | verdict | change from round 5 |
|---|---|---|---|
| 1 | no unknown | **PASS (projected)** | **MOVED.** The clean `extends = 9` that was a zero never measured is replaced by ~130 real edges. The parent names are indexed symbols, so they are bindable, and the Lead falsified 121/121 both ways. |
| 2 | no unexplained | **FAIL on the strict per-row reading** | The Lead has taken the strict reading; 2,171 rows lack a `reasonCode`. §2 says this is cheap and should be done. |
| 3 | no ambiguous | **FAIL on the strict reading** | §1: a declared coin-flip is still a coin-flip. Needs a per-row tie-break basis. |
| 4 | no absent | **PASS** | 0 dangling resolved targets (420/420 verified in round 4; structural, unchanged by ggproto). |
| 5 | both directions | **PASS** | production→test = 0; test→production = 50. Unchanged. |
| 6 | all kinds implemented | **PASS (projected)** | **MOVED.** `ggproto` is now modelled, read positionally, `NULL` roots rejected. This was the finding I refused to certify over. |
| 7 | resolved correctly | **PROJECTED PASS, contingent** | Must stay ≤ 0.970%. `r3-suffix-global` is 3-of-3 WRONG, so 130 new `extends` edges are an unproven basis until measured. |
| 8 | no regex | **PASS** | `real-r-analyzer.ts` has 0 live regex uses. Unchanged. |
| 9 | perf | **PASS** | 809 files, 0 errors, ~6.1 files/s. Unchanged. |
| 10 | coverage stated | **PASS** | Now a machine-readable registry field. |

### Verdict: R is **STILL NOT DONE**, and now for exactly two named reasons.

Criterion 6 — **the reason I refused in round 5 — is closed** by `05ea1f495`. That was the right call
to refuse and the right call to fix.

What remains is **not** a language-modelling gap; it is **bookkeeping the campaign already demands**:

1. **Criterion 3** needs a per-row tie-break basis on 328 rows (§1). Partly cheap (`same-file`,
   `namespace-reach`), partly a real analyzer change (`lexical-local`).
2. **Criterion 2** needs three reason codes written across 2,171 rows (§2). Cheap, pure backfill,
   falsifiable.

Neither is a discovery about R. Both are the difference between "we understand this" and "the store
says we understand this".

---

## 4. WHAT A DONE DECLARATION WOULD REQUIRE — in order

1. **Rebuild the store** (Lead clears the stale lock; `dist/` quiescent):
   `BB_DATA_DIR=.tmp-r-lane ./bin/bb index .corpus3/r-ggplot2 --force`.
2. **Measure, do not assume** — confirm `extends` 9 → ~130, `super_types` 0 → ~130, and the
   wrong-rate **does not rise above 0.970% of its decided population**. If it rises, that is the
   finding and it gets reported as such.
3. **Backfill the three reason codes** (§2) and falsify that no `bindingPolicy` moved.
4. **Add `same-file` + `namespace-reach`** to the ambiguity gate (§1); decide whether the
   `lexical-local` residue is withdrawn or scoped as debt.
5. **Re-run the ten-criterion test.** If 3 and 2 are closed and 7 holds, R is legitimately the first
   DONE language.

---

## Appendix — reproduce

```bash
DB=.tmp-r-lane/projects/c2f62d5408a8cc747accd26132610e6a10ab6a64/brain.db

# §0  the wipe and the lock's provenance
sqlite3 "$DB" "select count(*) from brain_relationship;"        # 0
cat .tmp-r-lane/projects/c2f62d5408a8cc747accd26132610e6a10ab6a64/.index.lock
#   {"pid":3,"kind":"wipe+index","startedAt":1797053539545} = 2026-12-12 00:32:19

# §1  the 164 colliding names, by shape
sqlite3 "$DB" "with per as (select bs.name, bf.relative_path rp from brain_symbol bs
  join brain_file bf on bf.id=bs.file_id where bf.language='r' group by 1,2),
  agg as (select name, sum(case when rp like 'R/%' then 1 else 0 end) inR,
    sum(case when rp like 'tests/%' then 1 else 0 end) inT, count(*) n from per group by 1 having n>1)
  select sum(case when inR>0 and inT>0 then 1 else 0 end),
         sum(case when inR>1 and inT=0 then 1 else 0 end),
         sum(case when inT>1 and inR=0 then 1 else 0 end) from agg;"

# §2  the GAP population's already-present facts
#   target_external non-null on 2,344/2,344; layerFlow present on 2,344/2,344

# §3  after rebuild
python3 validation/r-lane/verify_r_whole_population.py --db "$DB" --corpus .corpus3/r-ggplot2
```
