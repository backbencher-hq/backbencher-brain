# bb_ask — answer quality: the grep hit-rate table

**Owner lane:** ASK (`bb_ask`). **Author:** ask3.
**Date:** 2026-12-09. **Status:** COMPLETE (v1). **Corpus:** SampleApp (read-only), 2,363 Dart + 393 TS + 1,611 JS files.

This is the report card. `bb_ask` is the flagship tool — *"ask a question about this
codebase"* — and the question this document settles is not whether it is honest (ASK-002…011
did that) but whether it is **useful**. A tool that correctly declares its own weakness and
then shows you the wrong file is honest and worthless.

The measurement: **20 real questions** about SampleApp, each with a hand-verified correct
file, asking *did the tool put that file in the top 3?* — beside the same question answered by
`rg` with the same words.

---

## 0. The number

| | top-1 | top-3 |
|---|---:|---:|
| **`bb_ask` as shipped** (default 2 s ceiling) | **5.3%** (1/19) | **26.3%** (5/19) |
| **`bb_ask` with the vector route armed** (60 s ceiling) | **0%** (0/19) | **5.3%** (1/19) |
| `rg` with the same words | 0% | 0% |

**`bb_ask` beats grep and is not yet good.** It puts the right file in the top three for
roughly one question in four. And arming the semantic route — the thing the tool exists for —
makes it **5× worse**, because the vectors that exist are overwhelmingly in documentation and
scratch files while the application source is 0.6% embedded. The full diagnosis is in
`COVERAGE-PLAN.md` §4.5; the defect rows are in §5 below.

---

## 1. Method

- **The questions are real questions**, phrased the way a maintainer asks: *"where is payment
  verified"*, *"how is the wallet balance recomputed"*, *"how does the auth interceptor work"*.
  They are not the tool's own examples and they were written before running the tool.
- **The expected answer is hand-verified** by reading SampleApp and confirming the file exists
  and owns the behaviour. The harness **fails loudly if an expected path has rotted**
  (`CORPUS ROT: expected file no longer exists`) — it fired once during development and was
  corrected, which is the proof the check is real.
- **A feature may legitimately live in more than one file.** Each question carries an
  `also[]` list of equally-correct files; a hit on any of them counts.
- **`rg` gets the same words**: the question's content words (stop-words removed) as a
  case-insensitive alternation over `lib/**/*.dart`, excluding generated `l10n` and `*.g.dart`.
  That is what a competent grep user types.
- **Both rank-1 and rank-3 are reported.** A right answer at rank 3 is usable by a reader
  skimming five results; a right answer at rank 11 is not. Reporting only one number would
  flatter or damn the tool.
- **Every file the tool returns counts, including `docs/*.md`.** This matters and I got it
  wrong first: the tool frequently ranks a markdown page above the source file, and an
  extractor that silently dropped docs would have reported a better number than the user
  experiences. The extractor was fixed to keep them.

**Run it:** `npx tsx validation/tools/bb_ask/work/quality-hitrate.mts`
**Evidence:** `QUALITY-default-ceiling.json`, `QUALITY-armed-60s.json`.

> **Measurement condition matters, and it is part of the finding.** The default embedding
> ceiling is 2 s (ASK-002), shorter than the measured provider latency (5.2–6.0 s), so at the
> default **every** question times out to the lexical route. The table is therefore measured
> twice: at the default ceiling (what a user gets today) and with the ceiling raised to 60 s
> (what the vector route can do when it is allowed to run).

---

## 2. Baseline — default ceiling (the tool as shipped today)

Route: **`keyword-fallback / embedding-timeout` for all 19 scorable questions.** The vector
route never ran, because it could not finish inside 2 s. So this section is **not measuring
semantic search at all** — it is measuring `bb_ask` as a keyword search engine with better
prose.

| Metric | `bb_ask` | `rg` |
|---|---:|---:|
| **top-1 hit rate** | **1 / 19 = 5.3%** | 0 / 19 = 0% |
| **top-3 hit rate** | **5 / 19 = 26.3%** | 0 / 19 = 0% |
| questions where grep won | **0** | — |

**`bb_ask` beats grep, and both are bad.** At 26.3% top-3, three out of four real questions
do not surface the right file in the first three results. That is the number that matters and
it is not acceptable for a flagship.

### 2.1 Per-question table

| # | question | expected file | bb_ask rank | rg rank | verdict |
|---:|---|---|---:|---:|---|
| 1 | where is payment verified | `lib/services/pms/stripe_service.dart` | — | 13 | neither |
| 2 | how is wallet balance recomputed | `lib/repositories/wallet/wallet_repository_impl.dart` | — | 116 | neither |
| 3 | where are review photos uploaded | `lib/services/upload/upload_service.dart` | — | 26 | neither |
| 4 | how does the auth interceptor work | `lib/services/api/api_client.dart` | — | 291 | neither |
| 5 | how is the business discovery map ranked | `lib/services/discovery/business_deduplicator.dart` | — | 171 | neither |
| 6 | how is the order number generated | `lib/services/oms/order_service.dart` | — | 136 | neither |
| 7 | where is the firebase token refreshed | `lib/services/auth/auth_repository.dart` | 4 | 26 | neither |
| 8 | how are push notifications handled in the foreground | `lib/services/notification/fcm_notification_service.dart` | — | 252 | neither |
| 9 | where is the subscription billing history loaded | `lib/features/settings/subscription/widgets/billing_history_list.dart` | **3** | 18 | **bb_ask wins** |
| 10 | how is the search radius configured | `lib/services/config/environment_config.dart` | **3** | 9 | **bb_ask wins** |
| 11 | where are location queries written | `lib/services/database/queries/location_queries.dart` | **2** | 97 | **bb_ask wins** |
| 12 | how does the translation service work | `lib/services/content/translation_service_impl.dart` | — | 106 | neither |
| 13 | where is the theme defined | `lib/theme/theme_colors.dart` | — | 139 | neither |
| 14 | how is analytics tracked | `lib/services/analytics/user_analytics_service.dart` | — | 48 | neither |
| 15 | where is the geofence calculated | `lib/services/location/geofence_calculation_service.dart` | **1** | 22 | **bb_ask wins** |
| 16 | how does the icebreaker chat repository work | `lib/repositories/connections/icebreaker/icebreaker_repository.dart` | — | 129 | neither |
| 17 | where is the refund repository implemented | `lib/repositories/wallet/refund_repository_impl.dart` | **2** | 257 | **bb_ask wins** |
| 18 | how is the business registration service structured | `lib/services/business/business_registration_service.dart` | — | 579 | neither |
| 19 | where is the deep link handler | `lib/core/deep_link_handler.dart` | — | 172 | neither |
| 20 | `!!!` | *(none — ASK-010)* | n/a | n/a | n/a |

**14 of 19 questions fail (73.7%).** The five wins are concentrated in questions whose
expected file's *name literally contains the query words* — `location_queries`,
`geofence_calculation_service`, `refund_repository_impl`, `environment_config`,
`billing_history_list`. That is the pattern, and it is the diagnosis: **the tool wins when the
file name is the answer, and loses when the behaviour is the answer.** "Where is payment
verified" fails because no file is named `verified`; the behaviour lives in
`stripe_service.dart`, whose name says nothing about verification.

### 2.2 Where the tool's answer actually goes

For question 1 (`where is payment verified`), the top results are:

```
docs/ACCOUNT_DELETION_E2E_REPORT.md      [type]
docs/MONEY_MODEL_REVIEW.md               [type]
functions/services/stripe_service.js     [method] createPaymentIntentWithCustomer
docs/ADMIN_CONSOLE_E2E_REPORT.md         [class]
docs/DATA_DELETION_POLICY.md             [class]
```

**Three of the five are markdown documentation**, ranked above the actual Dart service. The
right file (`lib/services/pms/stripe_service.dart`) does not appear. Note also
`functions/services/stripe_service.js` — the *backend* twin of the file we want — ranking
third: the tool found the right *name space* but the wrong *language*, and gave no signal that
both exist.

**This is a defect class, not a one-off.** See §5, row Q-1.

---

## 3. Vector-armed condition — **arming the semantic route makes quality WORSE**

Same 20 questions, same corpus, same harness, with the embedding ceiling raised to 60 s so the
vector route can actually finish.

| Metric | `bb_ask` @ default 2 s | `bb_ask` @ 60 s (vector armed) | `rg` |
|---|---:|---:|---:|
| **top-1 hit rate** | 1 / 19 = **5.3%** | 0 / 19 = **0%** | 0 / 19 = 0% |
| **top-3 hit rate** | 5 / 19 = **26.3%** | 1 / 19 = **5.3%** | 0 / 19 = 0% |

**Arming the vector route dropped top-3 from 26.3% to 5.3% — a 5× regression.** 13 of 19
questions took `route=vector`; the ones that stayed lexical are the only ones that hit.

This is the most important measurement in this lane. The flagship's *intended* path is worse
than its fallback, so **the 2 s ceiling is currently masking a defect rather than causing
one.** Raising it (the ASK-002 decision) would make `bb_ask` better only after the cause is
fixed.

### 3.1 Why — and it is not a ranking bug

I broke down every file the vector route returned across the 13 vector-route answers:

| slot provenance | count | share |
|---|---:|---:|
| `docs/` or `*.md` | 15 / 35 | **43%** |
| **`lib/` application source** | **0 / 35** | **0%** |
| everything else (`_dev/`, `.copilot-tools/`, `functions/`, SQL archives) | 20 / 35 | 57% |

**Not one of 35 result slots was a `lib/` source file.** The raw answer for *"where is payment
verified"* returns `.copilot-tools/m14_b4_receipt_evidence.md`, `_dev/m89_2967_payment_push.js`
and `.copilot-tools/m24_2893/2893_comment.md` — scratch notes and fixtures — while the tool
itself correctly declares *"this ranking does not distinguish its top results"*.

The cause is **not** in the ranking code. It is in the corpus, and `COVERAGE-PLAN.md` §4.5
measures it:

```
lib/              34,417 symbols    202 embedded    0.6%
.copilot-tools/   11,000 symbols 10,631 embedded   96.6%
docs/             14,104 symbols 12,075 embedded   85.6%
```

**The vector route ranks exactly the symbols it was given, and it was given documentation and
scratch files.** The correct file was not in the searchable set. No amount of ranking work can
fix a candidate set that does not contain the answer.

---

## 4. What the number means

Two independent conclusions, and the second reverses the plan's priority:

1. **As shipped, `bb_ask` is a mediocre keyword search with good prose.** 26.3% top-3 on real
   questions. It beats `rg` (0%) because it returns *ranked, typed, prose-annotated* results
   rather than raw file lists — but three out of four questions still do not surface the right
   file in the top three.
2. **The semantic route is worse than the fallback, for a reason that is fixable and is not
   the one we assumed.** It is not that the provider is slow (ASK-002) or that coverage is
   low in aggregate. It is that coverage is **inverted against the code that matters**: the
   application source is 0.6% embedded while agent scratch files are 96.6% embedded. The
   vector route is faithfully ranking the wrong corpus.

**Therefore the ASK-002 decision (raise the 2 s ceiling) must NOT be taken before the
directory-targeted backfill.** Raising the ceiling today would trade a 26.3% tool for a 5.3%
one. The correct order is: **backfill `lib/` and `functions/` (~78 min, ~391 calls), then
re-measure this table, then decide the ceiling.**

### 4.1 What this table will look like after the P0 backfill

Not measured yet — this is the prediction the backfill must be judged against:

- If vector-armed top-3 rises **above** 26.3%, the semantic route is doing its job and the
  ceiling should be raised.
- If it stays **at or below** 26.3% with `lib/` fully embedded, then the embedding model is
  not useful for this codebase and the honest recommendation is to keep the lexical fallback
  and stop spending on coverage.

**That is the experiment that decides whether the semantic route is worth anything.** It costs
~78 minutes and it has a clear pass/fail.

---

## 4.2 Ranking quality (lexical path) — ordered by nothing meaningful on long result sets

Separate from the hit-rate: on the lexical path the *top page* is not ordered by a relevance
score the reader can trust. For a query whose terms are common in the corpus, `bb_ask` returns
hundreds of matches and the page shows the first N in index order; the answer correctly says
so (`totalMatches` is the honest match set, ASK-004). But for questions like *"where is payment
verified"* the ordering within that set privileges **doc `type` entities over source
`method`/`function` symbols** — see Q-1 — which is an ordering by *kind*, not by relevance.
**Statement: the lexical top page is weakly ordered — by match presence and entity kind, not
by a relevance score.** Proposed fix in Q-1.

---

## 5. Defect rows

Each row is a question where the tool underperforms and the cause is identifiable.

### Q-1 — Documentation outranks source for conceptual questions `[medium]`

**Symptom:** for behavioural questions, `docs/*.md` occupies the top slots and the source file
that implements the behaviour is absent from the top 5.
**Cause:** the lexical engine indexes markdown `code_block` and prose as `type`/`class`
entities, and a doc that *mentions* the concept many times out-scores the one file that
*implements* it. Nothing in the ranking prefers a `.dart` file over a `.md` file.
**Why it matters:** this is the flagship's core use — "where is X done" — and the answer is a
report *about* X.
**Proposed fix:** a source-kind prior (a symbol in a code file outranks a doc entity at equal
lexical score), or exclude docs from `bb_ask` results unless the query names a doc. **Not
implemented — needs Lead/owner approval as it changes ranking.**

### Q-2 — The behaviour-named query fails when the identifier does not contain the words `[high]`

**Symptom:** 14 of 19 questions miss. In every miss the correct file's *name* does not
literally contain the query's words (`stripe_service.dart` vs "payment verified";
`api_client.dart` vs "auth interceptor"; `deep_link_handler.dart` vs "deep link handler" —
which fails despite sharing two words, because lexical scoring is dominated by common terms).
**Cause:** with the vector route timing out (2 s ceiling), there is no semantic channel at all,
so an identifier that does not contain the query's words cannot be found.
**Why it matters:** this is *the* reason to have `bb_ask` rather than grep.
**Proposed fix:** the coverage plan (`COVERAGE-PLAN.md`) plus the ASK-002 ceiling decision.
**This is not fixable in ranking — it needs the vector route to actually run.**

### Q-3 — Backend/source twins are not disambiguated `[low]`

**Symptom:** `functions/services/stripe_service.js` and `lib/services/pms/stripe_service.dart`
are two copies of one concept; the answer surfaces the JS one with no indication that a Dart
counterpart exists.
**Cause:** no cross-language grouping in the answer.
**Proposed fix:** group results by symbol name across languages and label the pair.

### Q-4 — Duplicate `file:line` entries pad the top page `[medium]`

**Symptom:** *"how is analytics tracked"* returns `docs/CONTENT_MANAGEMENT_SYSTEM.md:937`
**three times** in six slots, under three different symbol names (`Description`, `Metric`, and
one unnamed), with only the *first* carrying a code block — the others are empty-bodied
duplicates of the same location.
**Cause:** markdown tables/front-matter are parsed into many sibling entities that share one
line; each becomes a separate lexical hit, so one document can occupy most of the page.
**Why it matters:** the top page is the entire product for a reader; three slots spent on one
doc line is two wasted results, and it masks the `lib/` result at rank 2.
**Proposed fix:** de-duplicate results by `(file, line)` before pagination, keeping the
richest entity. **Not implemented — changes the result set; needs approval.**
