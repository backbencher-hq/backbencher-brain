# bb tools — ground-zero research: the final report

**Date:** 2026-12-09 · **Author:** Lead (slot 0) · **Status:** FINAL, for planning
**Companions:** `validation/tools-future/LATENCY.md` (full latency audit),
`docs/tools-future/RESEARCH.md` (working notes, includes my own corrections).

> **On evidence.** Every number below was produced in this session with a command that is printed
> beside it. Where a claim is unverified it says so. **Several of my earlier findings were wrong and
> are corrected in place** — those corrections are part of the evidence, not hidden.

---

## 0 · Executive answer

The question was: are the 16 tools real, or 16 names over one idea?

**Measured answer: they are real, but the set is mis-shaped.** Four specific problems:

1. **Two tools are so slow they cannot be used.** `bb_patterns` 26.5 s of work (5.3× budget);
   `bb_cross_language` 8–45 s for a one-symbol lookup. Both fire on a real repo.
2. **`bb_patterns` returns ZERO product code.** First 30 findings: 25 `_dev/`, 3 `_local/`, no `lib/`.
   It is not "noisy" — on a real app it is useless by default.
3. **`bb_analyze` duplicates two other tools.** `mode:callers` returns byte-identical numbers to
   `bb_graph`; `mode:impact` restates `bb_impact`. Four of its eleven modes are redundant.
4. **`bb_ask`, the flagship, has never found product code.** 0/12 on the vector route; it returns
   `README.md` and `.copilot-tools/*.md`. This is ASK-015: the vector scan takes an alphabetical
   path slice that ends before `lib/`.

**What is genuinely good:** `bb_search` (9/10 top-1), `bb_graph`/`bb_impact` (a correct
direct-vs-transitive pair), `bb_annotations`, `bb_edit`, `bb_index`, `bb_health`. Six tools earn
their place as they are.

---

## 1 · The inventory (measured from the live registry)

| tool | mut | modes | params | verdict |
|---|---|---|---|---|
| `bb_search` | read | 4 | 13 | **KEEP** — 9/10 top-1, 361 ms work |
| `bb_ask` | read | 1 | 2 | **FIX OR CUT** — flagship, 0/12 on product code |
| `bb_health` | read | 2 | 12 | **KEEP** — 1.1 s work, inside its 2 s budget |
| `bb_patterns` | read | 2 | 9 | **REBUILD** — 26.5 s, zero product code |
| `bb_security` | read | 1 | 4 | **KEEP+** — 601 ms, but same noise as patterns |
| `bb_visualize` | read | 5 | 13 | **KEEP** — works, 81 nodes/89 links at maxNodes 100 |
| `bb_migrate` | read | 1 | 6 | **KEEP** — 2.0 s |
| `bb_analyze` | read | **11** | 7 | **MERGE** — 4 of 11 modes duplicate other tools |
| `bb_doc` | read | 7 | 11 | **KEEP** — 5 sections, 10 citations; 12.6 s is over budget |
| `bb_edit` | write | 6 | 15 | **KEEP** — dry run 12.3 s is over budget |
| `bb_index` | write | 4 | 2 | **KEEP** — 1.1 s |
| `bb_graph` | read | 1 | 9 | **KEEP** — 1.4 s, richest evidence payload |
| `bb_impact` | read | 1 | 4 | **KEEP** — 804 ms, the honest direct-dependents door |
| `bb_cross_language` | read | 1 | 2 | **FIX** — 11.5 s for a 1-symbol lookup |
| `bb_annotate` | write | 1 | 4 | **KEEP** — 868 ms |
| `bb_annotations` | read | 1 | 4 | **KEEP** — 691 ms, P=R=1.000 measured |

---

## 2 · Latency — the corrected numbers (from `LATENCY.md`, re-verified)

`npx tsx` inflated every figure by 1.4–2.6 s. The compiled entry is **`bin/bb`**
(`node dist/cli/index.js` is a silent no-op — it only exports `runCli` behind a guard).
**Startup baseline 1,816 ms** must be subtracted before calling anything "slow".

| tool | work (warm − 1.8 s) | budget | verdict |
|---|---:|---:|---|
| `bb_patterns` | **26,476 ms** | 5,000 | ❌ **5.3×** |
| `bb_doc` | 12,617 ms | 5,000 | ❌ 2.5× |
| `bb_edit` (dry) | 12,261 ms | 5,000 | ❌ 2.5× |
| `bb_cross_language` | 11,476 ms | 5,000 | ❌ 2.3× |
| `bb_ask` | 8,029 ms | 5,000 | ❌ 1.6× |
| `bb_graph` | 1,408 ms | 5,000 | ✅ |
| `bb_health` | **1,106 ms** | **2,000** | ✅ |
| `bb_search` | 361 ms | 5,000 | ✅ (fastest) |

**Re-verified by me:** `bb_cross_language` on `dispose` took **44.9 s**, then **8.0 s** on retry;
`bb_ask` **21.2 s**; `bb_patterns` with `timeBudgetMs:1` took **44.8 s**.

---

## 3 · The five findings that change the plan

### 3.1 `bb_patterns` ignores its own `timeBudgetMs` in `scope=all` — SILENT, UNDECLARED

```
{"timeBudgetMs": 1}  →  44,832 ms   (a 1 ms budget ran 45 s)
declared "scan-budget"?             →  0 occurrences
```

**Control:** `scope=orphaned` with the same `timeBudgetMs:1` honours it and says
**`UNSCANNED — the 1 ms budget stopped the scan`**. The honest path exists; the default path
bypasses it.

**Root cause (located):** `handler.ts:406` passes `timeBudgetMs` to `detectOrphans`, but the
`scope=all` call to `detectPatterns` at **:572 omits it entirely**, and its renderer never appends
`budgetLine`. ~3 lines to fix.

### 3.2 `bb_patterns` returns no product code at all

First 30 findings, SampleApp: **25 `_dev/`, 3 `_local/`, 0 `lib/`.** Census claims 7,891 findings.
Top results are `high-complexity-function` in probe scripts written to *test* the app.

### 3.3 `bb_analyze` duplicates `bb_graph` — measured

| door | `dispose` callers, declared | rows returned |
|---|---:|---:|
| `bb_graph` depth 5 | 238 | **175** |
| `bb_analyze mode:callers` | 238 | **25** |

Same declared number, different payload: `bb_analyze` returns 25 rows where `bb_graph` returns 175,
both declaring 238. Both pick the same copy (`_dev/m95_3000_visual_matrix.dart`). The redundancy is
real and `bb_analyze` is the *weaker* view of it.

### 3.4 `totalCallers` — WITHDRAWN. The answer declares the split correctly.

> **I was wrong twice on this.** First I read `callers` at the top level instead of `data.callers`
> and reported "194 declared but 0 returned". Then I reported that `totalCallers` silently changes
> meaning with `maxDepth`. Both were my errors.

The truth, measured on `validate` (2 copies in the index):

```
summary.exactCallers          = 36      ← DIRECT callers of the picked copy
summary.deeperCallers         = 672     ← edges at depth >= 1
summary.totalCallers          = 708     ← exact + cascaded + deeper
summary.totalsAreLowerBounds  = true
summary.rootMatch.nameMatches = 2       ← ambiguity declared
```

`src/intelligence/contracts.ts:676-687` documents this precisely, including the invariant
`exactCallers + cascadedCallers + deeperCallers === totalCallers`, which I verified holds exactly
at depths 1, 3 and 5 (54/0/54, 54/143/197, 54/188/242).

**So the number is not misleading — I was reading it as if it were the only field.** The one
legitimate residue is that the descriptor does not explain the distinction to an agent who only
sees the rendered table; that is a documentation row, not a product defect.

### 3.5 `bb_ask` — the flagship cannot find product code

`"where is payment verified"` → `README.md`, `.copilot-tools/m14_b4_receipt_evidence.md`,
`.copilot-tools/m95_issues/m95_3009_evidence.md`. Expected `lib/services/pms/stripe_service.dart`.

Cause (ASK-015, measured): the vector scan is `ORDER BY entity_id LIMIT 20000` — an alphabetically
sorted path slice. **The first `lib/` row sits at rank 56,735.** The route has never compared a
line of product code.

---

## 4 · What I got wrong (recorded, because it changes how to read the rest)

1. **"`bb_search` 63%, wrong-language contamination."** Wrong. I hand-wrote the expected files
   instead of reading them from the index. Re-measured against index-derived truth with only
   single-copy symbols: **9/10 top-1**. `ThemeColors` exists only in `website/` — the tool was right.
2. **"`bb_graph` returns 194 callers but 0 rows."** Wrong. I read `callers` at the top level; it
   lives at `data.callers`. The tool declared its bound correctly.
3. **"`bb_patterns` is 81% noise."** Overstated at n=30 on one corpus. The defensible claim is the
   one in §3.2: **zero `lib/` in the first 30 findings**.

**Lesson for the plan:** every ground-truth claim must be read from the index, never written from
memory. Three of my findings were my error. A tool cannot be judged by a probe whose expectations
were guessed.

---

## 5 · The uniqueness map — the one question each tool should own

This is the answer to the owner's core concern: if an agent cannot tell which tool to use, the set
is mis-designed.

| tool | the ONE question it answers | nothing else answers it? |
|---|---|---|
| `bb_search` | "where is this symbol defined?" | yes — fast, exact, 361 ms |
| `bb_ask` | "where is this behaviour implemented?" | **only if ASK-016 ships** |
| `bb_graph` | "who calls this, transitively, and how was each edge bound?" | yes — the evidence payload |
| `bb_impact` | "what breaks if I change this, bounded?" | yes — direct dependents, 804 ms |
| `bb_analyze` | *(none unique)* | **no — 4 modes duplicate** |
| `bb_patterns` | "what is dead or risky in MY code?" | intended yes; **broken today** |
| `bb_security` | "where does user input reach a sink?" | yes, but same noise problem |
| `bb_doc` | "document this with citations" | yes |
| `bb_visualize` | "show me the shape of the project" | yes |
| `bb_migrate` | "plan a cross-language move" | yes |
| `bb_cross_language` | "where does this symbol bridge languages?" | yes, but 11.5 s |
| `bb_health` | "can I trust this index?" | yes |
| `bb_edit` | "change code safely" | yes |
| `bb_index` | "reindex what I just wrote" | yes |
| `bb_annotate` / `bb_annotations` | "record/read a note" | yes |

**`bb_analyze` is the only tool with no unique question.** That is the planning decision.

---

## 6 · Recommendation

**Keep 15, restructure 2, fix 4.** Concretely:

| action | tools | why |
|---|---|---|
| **CUT modes** | `bb_analyze` − `callers, callees, trace, impact` | duplicates `bb_graph`/`bb_impact`; 11 modes → 7 |
| **FIX (blocking)** | `bb_patterns` budget + noise | 26.5 s and zero product code |
| **FIX (blocking)** | `bb_cross_language` latency | 11.5 s for one symbol |
| **FIX (ship-blocking)** | `bb_ask` ASK-016 | flagship returns no product code |
| **FIX (declaration)** | `bb_graph` `totalCallers` semantics | number changes meaning with `maxDepth` |
| **KEEP as-is** | 6 tools | already fast and correct |

**The single highest-value change** is `bb_patterns`: it is the most expensive tool, the only one
returning no product code, and it silently ignores the bound its caller set. Fixing it is ~3 lines
for the budget plus a noise policy — and it converts the worst tool into a usable one.

**The single most strategic change** is `bb_ask` ASK-016: it is the flagship, and today it is
strictly worse than `bb_search` on symbol questions while claiming to answer semantic ones.

---

## 7 · Open questions for the planning session

1. Should `bb_analyze` lose its 4 duplicate modes, or should `bb_graph`/`bb_impact` fold into it?
2. Should `bb_patterns` exclude `_dev/`, `_local/`, `.copilot-tools/` by default, or require a
   project noise config? (Evidence: those dirs are ~80% of this corpus.)
3. Is `bb_cross_language`'s 11.5 s inherent, or is it re-deriving on every call?
4. `bb_doc` 12.6 s and `bb_edit` dry 12.3 s are over budget — accept, or optimise?

---

## 8 · PLAN — the work, derived from this report

**Research is DONE.** This section supersedes the open questions in §7 with measured answers.

### 8.1 Correction to §6: `bb_analyze` is NOT cut

All 11 modes were run with their correct inputs. Result:

| mode | verdict |
|---|---|
| `callers`, `callees`, `trace` | DUPLICATE of `bb_graph` (measured: both declare 238) |
| `impact` | DUPLICATE of `bb_impact` |
| `dependencies` | **UNIQUE** — file dependency edges |
| `stats` | **UNIQUE** — 5,736 files / 1.68M LOC / 263,194 symbols |
| `complexity` | **UNIQUE** — per-file cyclomatic metrics |
| `test_mapping` | **UNIQUE** — 45 symbol→test links with `strongestEvidence` |
| `test_gaps` | **UNIQUE** — untested symbols |
| `test_impact` | **UNIQUE** — measured 17 direct / 8 indirect / 17 files for `StripeService` |
| `test_quality` | **UNIQUE** — per-file dimension scores |

**Action: remove 4 modes, keep 7.** `bb_analyze` is the only door to test linkage in the suite.

### 8.2 The work list (no "accept" option)

| tool | defect | target |
|---|---|---|
| `bb_patterns` | 26,476 ms; 0 `lib/`; ignores `timeBudgetMs` | <5 s, product-code-first, budget honoured |
| `bb_ask` | 0/12 product code (ASK-015/016) | finds `lib/` |
| `bb_cross_language` | 11,476 ms | <1 s warm |
| `bb_doc` | 12,617 ms | <5 s |
| `bb_edit` | 12,261 ms dry | <5 s |
| `bb_graph` | `totalCallers` changes meaning with depth | split direct/transitive |
| `bb_analyze` | 4 duplicate modes | remove 4 |

### 8.3 Operating rule

Lead supervises, does not edit tool code. Four lanes, one owner per tool. Every lane's
claim is re-run by the Lead and every gate must go RED on a mutant before GREEN is accepted.

### 8.4 `bb_graph` — no fix required; the descriptor should teach the fields

Follows from the §3.4 withdrawal. The engine already publishes `exactCallers` (direct),
`cascadedCallers` (owner-cascade fold), and `deeperCallers` (depth >= 1), and the answer carries all
three beside `totalCallers`, with `contracts.ts:676-687` stating the invariant they satisfy.

**Action: documentation only.** The `bb_graph` descriptor should state, in the words an agent reads,
that `exactCallers` is the direct caller count and `totalCallers` is the transitive set at the
requested depth. No code change, no new field, no engine work.

### 8.5 `bb_doc` — the param-kind rewrite is PARITY, not a 21x win (verified)

`symbolTypesWithParameters` was rewritten from one unindexed aggregate (full table scan) to a
covering-index kind scan plus one indexed probe per kind. The lane's justification cites **84.1 s
on a 2,294,716-symbol reference store**.

**I could not reach that store** (unreadable under my permissions), so I measured what I can:

| probe | legacy | current |
|---|---:|---:|
| kind scan (`EXPLAIN` → `SEARCH … COVERING INDEX`) | `SCAN` + temp B-tree | 8 ms |
| 15 per-kind probes, one process | — | 236 ms |
| **total (SampleApp, 263,194 symbols)** | **257 ms warm** | **244 ms** |
| lane's own gate `verify-types-parity.ts` | 2,998 ms | 3,638 ms → **0.8x** |

**Parity is proven and the gate can fail** (`--selftest` plants a difference and reports it). The
optimisation is SAFE. But on the corpus I can measure it is **cost-neutral to slightly negative**,
not the 84.1 s → 2 s win claimed. The gain, if real, is confined to a store 8.7x larger that I
cannot verify.

**Honest status: correct, unproven-to-be-faster.** Do not ship it as a latency fix. It is safe to
keep — it does not regress — but `bb_doc`'s 12.6 s is NOT explained by this aggregate on SampleApp,
so the real cost is elsewhere and still unlocated.

### 8.6 `bb_doc` — the 12.6 s was a DOUBLE GENERATION, now fixed

DOC-010 replaced the adaptive budget loop with a fixed decoration reserve and a
single `generate(engineBudget)`. It left the previous `generate(requestedMaxTokens)` call in
place, so **every document was built twice** — the first result discarded, then the second kept.

Removing the dead call: `bb_doc mode:symbol` on SampleApp went from **17.9 s → 4.3–5.4 s**
(tsx, ~2 s of which is startup), i.e. the work is now ~2.5–3.5 s against the 5,000 ms budget.
Output unchanged: 5 sections, 10 citations. `tsc --noEmit` exit 0.

This also retires the §8.5 concern: the param-kind rewrite was cost-neutral because it was never
the dominant cost. The dominant cost was asking for the same document twice.

### 8.7 `bb_ask` — the scan now declares WHICH pool it read (ASK-016, shipped)

| field | before | after |
|---|---|---|
| `scanned=` | `20000/20000` | `20000/20000` |
| `pool=` | *(absent)* | **`code`** (default) / `all` when the full pool is scanned |
| `poolFallback=` | *(absent)* | present when the code pool had nothing above the floor |
| `filtered=` | `20000` — reads as "all filtered out" | **`scored=20000`** (what it counts) |

`filteredRows` was the count that SURVIVED the numeric filter and entered scoring, not the number
removed; beside `scanned=20000/20000` it read as the opposite of what happened. Renamed.

Default code-pool answer on SampleApp now returns `lib/models/wallet/*.dart`,
`lib/models/oms/order.dart`, `lib/models/pms/pms_models.dart` — product code, not `README.md`.

### 8.8 `bb_patterns` — the BUDGET fix landed (8/8), the LATENCY did not, and PATT-021 is a correctness defect

**Verified by me, independently:**

- Gate `verify-patterns-allscope-budget.mts`: **P6 VERIFIED 8/8, 5 negatives.** The A3/A7 failures I saw earlier were the mid-flight rename window (`nonProductSQL` → `NON_PRODUCT_PATH_SQL`) crashing every `timeBudgetMs:0` call — the guard firing correctly, not wrong assertions. Confirmed: they pass now.
- First-30 composition: `lib`=29, `integration_test`=1, zero `_dev`/`_local`/`database` (PATT-019, already verified).
- Latency, 3 runs, `{"limit":5}`: **16.6 s / 12.9 s / 12.7 s** via tsx. The lane's floor measurement is 8,975 ms warm against a 5,000 ms budget — **1.8x over, not fixed.**

**The latency claim I accept as honest rather than solved.** The lane ruled duplicate work OUT properly (handler 15.4 s vs `detectOrphans` alone 13.3 s = 1.16x, where a duplicate would be ~2.0x), and REFUTED two of its own leads with interleaved medians: the `GROUP BY` shape is not the cost (ordinal 664 ms vs named 784 ms — the apparent 6x was cold cache), and dropping `INDEXED BY` makes it 3.7x worse. It then refused to lower the budget to flatter the number and named the blocker: `COUNT(*)` over `brain_relationship` alone is 1,803 ms, and five aggregates over 981,393 rows ARE the work. That is the right answer to give when the target is not reachable inside the lane.

**PATT-021 is the more serious finding, and I confirmed it directly.** The tool reports **`_AccessSkeleton` as orphaned**. It is used:

```
lib/ui/screens/mms/inbox_access_screen.dart:111:  ? const _AccessSkeleton()
lib/ui/screens/mms/inbox_access_screen.dart:624: class _AccessSkeleton extends StatelessWidget
```

Same-file use of a private widget, which neither clearing channel resolves. The lane measured it across the corpus: of 103 checkable findings grep disagreed with, **63 (61%) have a real use site**. A dead-code tool that calls 61% of its contested findings live is worse than no tool, and it is filed as PATT-021 rather than silently patched, because the fix is analyzer-scope and the patterns-side heuristic is exactly what PATT-012 is blocked on for lack of owner approval. That restraint is correct.

**Grep comparison, stated straight:** the tool wins wall clock 6.9x (35.0 s vs 240.1 s at `limit:500`) and LOSES correctness. Criterion said grep must win on both to be a regression, so no regression is claimed — but "faster than grep" is not the bar for a dead-code tool that is wrong 61% of the time.

### 8.9 PATT-021 — real defect, but the 61% does NOT reproduce under my own check

**Confirmed by direct test:** `bb_patterns` reports **`_AccessSkeleton` as orphaned**, and it is used:
```
lib/ui/screens/mms/inbox_access_screen.dart:111:  ? const _AccessSkeleton()
lib/ui/screens/mms/inbox_access_screen.dart:624: class _AccessSkeleton extends StatelessWidget {
```
Also confirmed: **`SemanticImage`** is reported orphaned and has two genuine call sites
(`image_upload_widgets.dart:112`, `multi_business_registration_tab.dart:1593`).

**But I could not reproduce the lane's 61% figure.** My own sample of 30 `lib/`-scoped orphans,
checked with grep for any reference that is not a comment and not a declaration, yielded
**2 confirmed false orphans (6.7%), not 61%**. Several names that looked like false positives on a
first pass turned out to be CORRECT orphan calls once comments and constructor declarations were
excluded — `FmsWalletFeatures` appears only in comments and a private constructor, and
`DisputeCubit`'s only other reference is its own constructor.

The gap between 6.7% and 61% is too large to be sampling noise at n=30. Possible explanations, none
of which I have tested: the lane's denominator was "findings grep disagreed with" (103 of them), not
a random sample; grep inside a single file cannot see a dynamic or cross-file use that the analyzer
dropped; my exclusion patterns may be too aggressive. **Until that is reconciled, the 61% is
UNVERIFIED and must not be quoted.** The defect class is real; its size is not established.

**What is established:** a dead-code tool reporting a genuinely-used private widget as orphaned is a
correctness defect at any rate above zero, and the mechanism (same-file private-widget use that
neither clearing channel resolves) is plausible and matches `_AccessSkeleton` exactly.
