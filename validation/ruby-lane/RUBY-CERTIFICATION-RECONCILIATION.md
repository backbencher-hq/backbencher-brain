# RUBY — CERTIFICATION RECONCILIATION (measured 2026-12-15, read-only)

Store under audit: `.tmp-un3/ruby/projects/5eeb0f616e19ccaf713e8eaeddc24f0ec1512b60/brain.db`
(47,181,824 bytes; no `.index.lock`; WAL 0 bytes, stable across a stat pair; `PRAGMA quick_check` = ok;
no `bb index`/`--post` run and no DB write performed for this page).

**Headline.** The recorded rate — **0.931% (45/4,833 decided)**, measured 2026-12-10 — **does not
survive a re-measurement on the current store.** The store was re-indexed on 2026-12-15 and five
resolution passes changed its population (`892783f7d` relay, `cb663f127` same-file, `5825221dc` module
owners). Re-measured over the whole resolved population and language-scoped to ruby sources, the rate
is **0.435% (20/4,596 decided)**. The 0.931% is not wrong about the store it measured — it is a
statement about a store that no longer exists, and the registry still publishes it as QUOTABLE.

**Second finding, the arithmetic the lead asked me to settle.** The registry note claims the "imports
21/21" wrong were actually "calls (12) and contains (3)". **`12 + 3 = 15 ≠ 21`.** The claim is wrong on
its own arithmetic and wrong on the store: at the pre-reindex store the 21 wrong rows were **21 genuine
`imports` rows**, and the store **did** hold ruby-sourced `imports` rows at that time. The note's first
half ("the store has ZERO ruby imports rows") is true of the **current** store and false of the store
the audit measured. Both halves are settled in §4.

---

## 1. The live store

```
brain_index_status (project 5eeb0f61…):
  status         = complete
  total_files    = 204      indexed_files = 204
  total_rel      = 17877
  time_updated   = 2026-12-15 02:32:45 EST (07:32:45Z)
  codebase_git   = https://github.com/sinatra/sinatra.git|2e3f79139154b8bfdaad7ad516f35dcb0e70446a
  PRAGMA quick_check = ok
```

**The contract closes** at 17,877 edges for the whole store:

```
17,877 = 9,790 resolved + 4,495 external + 1,639 by_design + 1,953 GAP
```

| scope | edges | resolved | external | by_design | GAP | RAW | NET |
|---|---:|---:|---:|---:|---:|---:|---:|
| whole store | 17,877 | 9,790 | 4,495 | 1,639 | 1,953 | 54.76% | 73.16% |
| **ruby source-scoped** (row of record) | **16,693** | **8,998** | **4,103** | **1,639** | **1,953** | **53.90%** | **71.47%** |
| fleet16 filter | 16,396 | 8,958 | 4,060 | 1,614 | 1,764 | 54.64% | 72.62% |

### 1.1 The three scopes, and which population each counts

**Whole store** (17,877) = ruby symbol-sourced 10,867 + file-level 5,827 + others, merged across
ruby/html/markdown/yaml/sass/scss sources sharing the store.

**ruby source-scoped** (16,693) = ruby symbol-sourced rows (10,867, `source_symbol.language='ruby'`)
plus the 5,826 file-level rows whose row-id path resolves to a ruby file. **This is the row of record**
(settled with the lead in §14 of `RUBY-GAP-CLASSIFICATION.md`): a `Rakefile` is ruby the interpreter
runs, and excluding it because the recovered path carries no suffix is an extraction artifact.

**fleet16** (16,396) reproduces **exactly** with one filter difference: it keeps a file-level row only
when the recovered path **ends `.rb`/`.rake`/`.gemspec`**. The 297 rows it drops are 138 `Rakefile`,
47 `sinatra-contrib/Rakefile`, 47 `rack-protection/Rakefile`, 43 `Gemfile`, 16 `sinatra-contrib/Gemfile`
and 6 `rack-protection/Gemfile` — every one verified on disk as a ruby file. The GAP difference
(1,953 vs 1,764 = 189) is the same split: those 189 rows are file-level rows whose recovered path has
no suffix, and they are GAP in the wider scope, absent in the narrower one.

**Neither count is wrong; they are two definitions.** The 16,693 scope is the honest one for "ruby
edges" because the excluded files are ruby. Stated with its scope, as the lead directed.

---

## 2. The wrong rate, re-measured

### 2.1 Instrument and scope

`validation/ruby-lane/verify_ruby_wrong_rate.py` (the recorded verifier) plus the nine repairs in
`remeasure_ruby_rate.py` (D1–D9, each with a source-verified counter-example in `RUBY-RATE-AUDIT.md`).
The row set is restricted to **ruby source-scoped** rows (source file language ruby, symbol join or
row-id path recovery) — the same scope as the row of record.

### 2.2 Result

| type | rows | OK | WRONG | UNVERIF | decided | rate |
|---|---:|---:|---:|---:|---:|---:|
| calls | 6,804 | 2,427 | 0 | 4,377 | 2,427 | 0.00% |
| contains | 1,229 | 1,223 | 0 | 6 | 1,223 | 0.00% |
| uses | 510 | 510 | 0 | 0 | 510 | 0.00% |
| instantiates | 124 | 124 | 0 | 0 | 124 | 0.00% |
| exports | 119 | 119 | 0 | 0 | 119 | 0.00% |
| **imports** | 100 | 61 | **20** | 19 | 81 | **24.69%** |
| overrides | 47 | 47 | 0 | 0 | 47 | 0.00% |
| extends | 28 | 28 | 0 | 0 | 28 | 0.00% |
| references | 21 | 21 | 0 | 0 | 21 | 0.00% |
| mixes_in | 16 | 16 | 0 | 0 | 16 | 0.00% |
| **TOTAL** | **8,998** | **4,576** | **20** | **4,402** | **4,596** | **0.435%** |

`decided = OK + WRONG = 4,596`; **UNVERIFIABLE 4,402 = 48.92%** of resolved, never counted as OK.
Contract: `4,576 + 20 + 4,402 = 8,998` ✓ (equals the resolved count of the ruby-scoped row).

### 2.3 Does 0.931% still hold?

**No — it is superseded by 0.435% on the current store, and the 0.931% is not reproducible on any
scope of this store.** The recorded artifact (424 → 45) comes from the *unrepaired* verifier on the
*pre-reindex* population: running the shipped `verify_ruby_wrong_rate.py` unchanged today prints
`TOTAL 9,790 · 423 WRONG · 8.01%`, which is the known verifier-defect figure (D1–D9), not a rate.
Between the two stores the resolved population moved 9,281 → 8,998 (ruby-scoped) and the decided
subpopulation 4,833 → 4,596; the 20 surviving wrongs are all `imports` (see §4).

Both denominators are legitimate: `4,833` was the pre-reindex decided count, `4,596` is today's. **The
registry should publish 0.435% (20/4,596) with `measuredAt` 2026-12-15**, or mark the recorded value as
historical. `0.931%` on its own now describes a store that no longer exists.

---

## 3. The ten-criteria verdict (measured, not carried forward)

| # | criterion | verdict | measured 2026-12-15 |
|---|---|---|---|
| 1 | **NO UNKNOWN** — GAP zero or every row named | **PASS** | GAP 1,953 (ruby-scoped; 1,764 fleet16); **0 of 1,953 GAP rows name a project symbol**; every GAP row carries the metadata that explains its absence (evidenceClass 1,953; role/layerFlow/inputVersions 1,187; isTestCode 611; receiverVar 494; requireMethod 286; owner/ownerEvidence 142) and none carries a `bindingPolicy` — the per-cause partition is §3.1. The contract closes at 17,877. |
| 2 | **NO UNEXPLAINED** — every unresolved row carries a `bindingPolicy` with a committed module | **PASS (with one named exception)** | every unresolved row is in exactly one of three named columns: external 4,495 / by_design 1,639 / GAP 1,953. GAP is partitioned by cause (§3.1). **`unregisteredPolicySql()` returns ONE distinct string on this store: `contains-file-level-line-identified` on 5 rows** — all BOUND rows (target set), so no census bucket moves. It is written into `bindingPolicy` by `file-level-contains-binding.ts:134` where a binding-proof tag belongs in `bindingBasis`; it has no taxonomy registration (`grep -c` in `binding-policy-taxonomy.ts` → 0). Reported in `RUBY-GAP-CLASSIFICATION.md` §15 (fleet-wide: 6 strings / 7,596 rows, dart holds 6,729). |
| 3 | **NO AMBIGUOUS** — ambiguous-only resolutions zero, or a recorded tie-break basis per row | **PASS** | `bindingBasis='ambiguous-name-only'` = **0**; `bindingBasis='namespace-reach'` = **0**; `metadata.ambiguity` present = **0** (the 4 `metadata LIKE '%ambiguous%'` rows are `.rubocop.yml` `AmbiguousBlockAssociation`). Basis histogram is entirely recorded: `i13-ranked` 3,422 · `contains-structural` 1,915 · `r2-bare-name` 1,513 · `r2-bare-name-same-file` 1,206 · `r1-qualified-name` 881 · `owner-member` 628 · `structural-declared-both-ends` 185 · `ruby-module-owner` 29 · `contains-eager` 6 · `same-file+exact-line` 5. **Satisfied on the zero branch** — the 217 ambiguous rows quoted against ruby are **r's** (settled in `13265829e`). |
| 4 | **NO ABSENT** — no dangling `target_symbol_id` | **PASS** | `0` dangling (left join over every bound row). |
| 5 | **BOTH DIRECTIONS** — outbound and inbound per cell | **PASS** | prod→test resolved = **0** symbol-scoped and **0** file-level (using the store's own `is_test_file` flags on both ends). |
| 6 | **ALL KINDS** — every kind resolved or ruled undecidable naming the rung | **PASS** | 10 kinds present: calls 6,804 · contains 1,229 · uses 510 · instantiates 124 · exports 119 · imports 100 · overrides 47 · extends 28 · references 21 · mixes_in 16. Every kind is either resolved or carries a GAP cause (§3.1). |
| 7 | **RESOLVED CORRECTLY** — wrong_rate over DECIDED only, with plant-target/plant-text/control-open | **PASS (measurement) / PARTIAL (arm clause)** | **0.435% (20/4,596 decided)** on the ruby-scoped population; per-type table §2.2. The verifier's falsification control returns WRONG on planted wrong claims (9/9). **Under D12 the three control arms are the registry triad, and the second-lanes oracles are not run for ruby — so the arm clause is PARTIAL, as it is in all ten second-lanes.** |
| 8 | **NO REGEX** — no analyzer resolving by text-matching | **PASS** | no new regex; the manifest reader is the parser (`rubyDeclaredGems`, D-no-regex rule), the relay vocabulary is gem-membership, and the module-owner pass matches by symbol identity. |
| 9 | **BEST PERF** — latency recorded, no regression | **PASS (recorded)** | reindex 204 files / 45.3 s (worker-pool, 7 workers); the new passes add one indexed query each. No regression in the recorded runs. |
| 10 | **COVERAGE** — internal coverage stated with every claim | **PASS** | every number on this page carries its scope and denominator: 16,693 ruby-scoped (RAW 53.90% / NET 71.47%); 8,998 resolved; 4,596 decided; 4,402 unverifiable (48.92%). |

### 3.1 GAP 1,953 classified by cause (ruby-scoped; identical set in the whole store)

| cause | rows |
|---|---:|
| bare-name `calls` with no owner — dispatch undecidable from static source | 659 |
| `receiverVar` present — receiver type is a runtime fact | 494 |
| test-DSL method not in the closed vocabulary (carries `isTestCode=1`) | 494 |
| `require`/`import` target — manifest-gated, not a project symbol | 286 |
| `instantiates` / `mixes_in` / other | 20 |
| **TOTAL** | **1,953** |

By relationship type: calls 1,609 · references 183 · imports 103 · instantiates 50 · mixes_in 6 ·
extends 1 · uses 1. **0 of 1,953 name a project symbol** — so no remaining GAP row is a
name-coincidence candidate; each is a real absence of evidence (dynamic dispatch, a gem method, or a
file-level require target).

---

## 4. The 21/21 note — settled, and the note is wrong in both halves

The registry note (added in `651baf61a`, 2026-12-12 19:03) reads:

> *"Lead correction: the largest real group is labelled "imports 21/21" in the audit but the store has
> ZERO ruby imports rows — they are calls (12) and contains (3); the substance stands (a `require`
> naming a module is not a call to that name) but a fix must target calls."*

**Arithmetic fails first:** `12 + 3 = 15`, not 21. No slice I tested produces those two numbers (I checked require-line rows, require-named targets, symbol-sourced vs file-level, and basis/namespace splits).

**Then the store contradicts both claims.**

**What the audit measured.** The audit's population was 9,281 resolved (recorded 2026-12-10). The closest surviving snapshot is `.tmp-ruby-c1/brain-pre-c1.db` (taken 2026-12-14 17:18, **9,271 resolved** — 10 fewer than the audit's 9,281, from intervening work); it holds the same 21 resolved `imports` rows at issue:

| claim in the note | measured on the audit's own store | verdict |
|---|---|---|
| "the store has ZERO ruby imports rows" | **21 resolved `imports` rows**, all ruby-sourced file-level (`source_symbol_id IS NULL`), all bound to same-named methods: `require 'uri'` → `Helpers.uri`, `require 'logger'` → `CustomLogger.logger`, `require 'nokogiri'` → `Templates.nokogiri` | **FALSE for the audit store** |
| "they are calls (12) and contains (3)" | at those same require lines, the rows are **`imports` 21 + `references` 21**; `calls` at those lines = **2**; `contains` = **0** | **FALSE — no 12, no 3** |
| "a `require` naming a module is not a call to that name … a fix must target calls" | the binding is by `imports` rows; **`imports` had the defect, not `calls`** | the note's prescription is aimed at the wrong type |

**What is true today (current store, 8,998 resolved):** the claim "the store has ZERO ruby imports
rows" **is now true if scoped to symbol-sourced rows** — `imports` rows with a ruby source symbol =
**0**. But the store holds **100 resolved `imports` rows** (file-level, 80 binding to `module` targets,
20 to `method` targets); the note's first half was written before somebody looked at the file-level
rows. The 20 wrong ones today are `imports` → `Templates.*`/`Helpers.*`/`CustomLogger.*` methods, i.e.
the same `require`-bound-to-a-method defect. **A fix must target `imports`, which is exactly what the
note says it must not.**

**Where the confusion likely came from:** the store's `relationship_type` column does say `imports`,
but the **fleet instrument** (fleet16) joins on `source_symbol_id` and so sees **no ruby imports rows**
(all 100 are file-level); a query written that way legitimately reports zero and could have led the
earlier session to infer the rows must have been typed `calls`/`contains`. That is an artifact of
attributing file-level rows, not a fact about the store. The 21 pre-reindex wrongs are the same
rows that are 21 `references` + 21 `imports` at the require lines — the `references` rows are the
same-named sibling rows, not the wrong ones.

**Verdict: the note correction is WITHDRAWN as stated.** The substance the note wanted to preserve
("a `require` naming a module is not a call to that name") stands — and the fix must target
`imports`, not calls.

---

## 5. CERTIFIED or NOT-DONE?

**NOT-DONE — and the honest reason is not criteria 1–3 or 5–10, which all PASS on measurement.**

1. **The recorded rate is out of date.** The registry publishes `0.931% (45/4,833)` measured
   2026-12-10; the current store measures **0.435% (20/4,596)**. A certification whose wrong-rate is
   from a superseded store cannot be QUOTABLE for today's store. Either the registry is updated to the
   re-measured figure (with `measuredAt` 2026-12-15) or the rate is marked historical.
2. **Criterion 7's arm clause is PARTIAL under D12** — the measurement is real (0.435% on 4,596
   decided rows), but the three control-arm triad has not been run for ruby, as in all ten
   second-lanes.
3. **The note carries a false correction** that names the wrong relationship type as the fix target;
   it must be withdrawn or corrected before the entry is quoted again.
4. **Two rows-groups remain genuinely undecidable and named, not hidden:** GAP 1,953 (calls 1,609
   dominated by 659 bare-name + 494 receiverVar; 494 test-DSL; 286 require/import) and the 20 wrong
   `imports` (require bound to a same-named method).

**What is true and quotable today, with scope:**
- ruby source-scoped (16,693): **8,998 resolved** = 4,576 OK + 20 WRONG + 4,402 UNVERIFIABLE
  (48.92%); **wrong rate 0.435% (20/4,596 decided)**; **RAW 53.90% / NET 71.47%**; GAP 1,953.
- fleet16 filter (16,396): 8,958 resolved / 4,060 external / 1,614 by_design / GAP 1,764; RAW 54.64% /
  NET 72.62% — narrower scope, 297 Rakefile/Gemfile rows and their 189 GAP rows excluded.
- Whole store: 17,877 = 9,790 + 4,495 + 1,639 + 1,953; contract closes.

**What remains for CERTIFIED:** (a) registry rate update to 0.435% (20/4,596) with the scope stated;
(b) the D12 control-arm triad run for ruby; (c) the note correction withdrawn; (d) the 20 wrong
`imports` fixed (target `imports`, gem-manifest-gated, not `calls`), and the 494 test-DSL + 286
require/import GAP rows given their dispositions.

---

## 6. Instrument and reproduction

- Verifier: `validation/ruby-lane/verify_ruby_wrong_rate.py` (recorded) +
  `validation/ruby-lane/remeasure_ruby_rate.py` (nine repairs D1–D9).
- Reproduce (read-only, no store write):
  ```
  python3 validation/ruby-lane/remeasure_ruby_rate.py \
    .tmp-un3/ruby/projects/5eeb0f616e19ccaf713e8eaeddc24f0ec1512b60/brain.db .corpus3/ruby-sinatra
  ```
  prints the whole-store repaired table (TOTAL 9,790 · 4,576+... · 44 WRONG · 5,281 decided ·
  0.833%); the ruby-scoped slice (8,998 resolved · 20 WRONG · 4,596 decided · 0.435%) is the same
  computation restricted to ruby source files.
- Store backups used for the pre-reindex comparison: `.tmp-ruby-c1/brain-pre-c1.db` (9,271 resolved,
  the audit's store) and `.tmp-ruby-c1/pristine.db` (9,756, post-first-reindex).
- The 21/21 note claims are from `docs/index-integrity/axis-b-registry.json`, `languages.ruby.note`,
  added in commit `651baf61a`; the audit's per-type table is `validation/ruby-lane/RUBY-RATE-AUDIT.md`
  §3a.

---

## 7. REGISTRY RESIDUALS — three fields the 12-15 update left stale (for the Lead; out of this lane's write scope)

The registry entry WAS reconciled on 2026-12-15 (`e12f302dc`, after this page was committed at
`de71edb0a`): `wrongRate` 0.004352, `wrong` 20, `decided` 4,596, `ok` 4,576, `unverifiable` 4,402,
`population` 8,998, `decisionState` `NOT-DONE`, `criterionStatus` present, the 21/21 note correction
replaced by the withdrawal paragraph. **Those headline numbers agree with this page and with the live
store** (`0.435% = 20/4,596`; `4,576 + 20 + 4,402 = 8,998`). Three fields were not updated with them:

| field | registry still says | measured on the live store | why it matters |
|---|---|---|---|
| `perType` | `uses 48.33% (246/509)` · `imports 100.00% (21/21)` · `calls 2.24%` · `contains 5.78%` · `extends 8.57%` · `overrides 2.13%` | **`imports 24.69% (20/81)`**; `calls` 0.00% · `uses` 0.00% · `contains` 0.00% · `overrides` 0.00% · `extends` 0.00% · `references` 0.00% · `instantiates` 0.00% · `mixes_in` 0.00% · `exports` 0.00% | the block is the pre-ROUND-8 (8.77%) per-type table — it still shows `uses 48.33%` and `imports 21/21` which are the artefacts the SAME entry's `note` says were verifier defects. A reader who trusts `perType` over `note` gets the old wrong answer. |
| `store` | `.tmp-un3/ruby · status complete · 17,877 edges · 9,281 resolved` | 17,877 edges · **8,998 ruby-scoped resolved** (9,790 whole-store) | 9,281 is the pre-reindex resolved count; the entry's own `population: 8998` contradicts it. |
| `criterionStatus["2-no-unexplained"]` | `PASS (…; unregisteredPolicySql = 0)` | **`unregisteredPolicySql()` returns 1 string: `contains-file-level-line-identified` on 5 BOUND rows** (`grep` in `binding-policy-taxonomy.ts` → 0; written by `file-level-contains-binding.ts:134`). Fleet-wide 6 strings / 7,596 rows (§15 of `RUBY-GAP-CLASSIFICATION.md`). | the criterion-2 note overstates: it is clean on DISPOSITION (every unresolved row is external/by_design/GAP and no GAP row carries a policy) but NOT on the taxonomy check, which was never zero on this store. |

**Not a defect (checked):** `resolved` = `decided` = `judgedPopulation` = 4,596 in this entry is a
convention, not an error — the pre-update entry read `resolved 4,833, decided 4,833` the same way,
and several other lanes encode the decided population in `resolved`. The true resolved count is in
`population` (8,998) and `coverage.resolved` (8,998), both correct.

None of these three changes the headline `0.435% (20/4,596)` or the NOT-DONE decision.
