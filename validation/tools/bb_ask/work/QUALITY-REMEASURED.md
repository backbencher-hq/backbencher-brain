# bb_ask — the 19-question card, RE-MEASURED at ~100% embedding coverage

**Owner lane:** ASK (`bb_ask`) · **Owner:** ask4 · **Date:** 2026-12-09 18:35
**Status:** COMPLETE — this is the campaign's headline number for the flagship.
**Question answered:** does `bb_ask` put the right file in the top three *now*?

---

## 0. The number

| condition | top-1 | top-3 | denominator |
|---|---:|---:|---:|
| **`bb_ask` today, `limit:3`, real handler** | **1 / 19 = 5.3%** | **2 / 19 = 10.5%** | **19** |
| prior card, default 2 s ceiling (26.3% top-3) | 1 / 19 = 5.3% | 5 / 19 = 26.3% | 19 |
| prior card, vector armed @ 60 s (5.3% top-3) | 0 / 19 = 0% | 1 / 19 = 5.3% | 19 |
| `rg` with the same words | — | 0 / 19 = 0% | 19 |

**The flagship's top-3 hit rate is 10.5% (2 of 19) at ~100% embedding coverage.** The prior paste at
2.6% coverage was 26.3%. The number fell by more than half while the corpus got 38× more embedded.

That is the whole finding in one line: **coverage went up, quality went down.** It is the same
direction as the Lead's 8-question sample (0/8), now measured on the full card, and it is *below*
the point where the tool is a product.

**Do not quote 10.5% without the denominator (19) and the corpus block in §1.** SampleApp is a live
project (SYS-014); a rate without its corpus is not a measurement.

---

## 1. Corpus the number was measured on (SYS-014)

Measured immediately **before** and **after** the run — identical, so no reindex happened under the
measurement and cross-question comparison is valid.

| fact | value |
|---|---:|
| symbols | 263,102 |
| files | 5,727 |
| embeddings (one model: `nvidia/nemotron-3.5-embed-8b`, 4096-dim) | 262,817 |
| **code vectors** (`.dart`/`.ts`/`.tsx`/`.js`/`.py`) | **71,876** |
| **non-code vectors** | **190,941 — 72.7%** |

Embedding vectors by file extension — this is *what a query is compared against*:

| ext | vectors | share |
|---|---:|---:|
| `.json` | 120,468 | 45.8% |
| `.dart` | 50,832 | 19.3% |
| `.svg` | 35,213 | 13.4% |
| `.md` | 18,915 | 7.2% |
| `.sql` | 9,955 | 3.8% |
| `.js` | 9,609 | 3.7% |
| other | 5,298 | 2.0% |
| `.ts` | 4,837 | 1.8% |
| `.tsx` | 3,727 | 1.4% |
| `.py` | 2,871 | 1.1% |
| `.yaml` | 1,092 | 0.4% |

By symbol kind: `property` **166,745 (63.4%)**, `class` 34,884, `constant` 16,791, `method` 12,554,
`function` 10,422. A JSON translation table produces exactly `property`.

**The corpus is the candidate set.** A query cannot return `stripe_service.dart` if the 20,000-row
scan window is dominated by JSON keys, SVG nodes and markdown headings — and §3 shows that is
precisely what it returns.

---

## 2. Per-question table (the deliverable)

`rank` = where the expected file landed among the rows the tool actually printed (accept-set =
`expect` + the question's `also[]`, identical to the prior card). `—` = not in the top 3.
Measured through the real CLI handler, `BB_NO_AUTO_REFRESH=1`, `limit:3`.

| # | question | expected file | rank | route | what the tool returned instead (top 3) |
|---:|---|---|---:|---|---|
| 1 | where is payment verified | `lib/services/pms/stripe_service.dart` | — | vector | `README.md`, `.copilot-tools/m14_b4_receipt_evidence.md`, `.copilot-tools/m95_issues/m95_3009_evidence.md` |
| 2 | how is wallet balance recomputed | `lib/repositories/wallet/wallet_repository_impl.dart` | — | keyword | `functions/test/security/balance_manipulation.test.js`, `.copilot-tools/m10_issues/09.md`, `database/archive/…/…wallet_tables.sql` |
| 3 | where are review photos uploaded | `lib/services/upload/upload_service.dart` | — | vector | `.copilot-tools/m14_e1_evidence.md`, `.copilot-tools/m17b_issues/32_…_dark_mode_evidence.md` |
| 4 | how does the auth interceptor work | `lib/services/api/api_client.dart` | — | vector | `_dev/m17b_2933_locality_live.mjs`, `.copilot-tools/m95_issues/m95_3026_live_catalog.json` |
| 5 | how is the business discovery map ranked | `lib/services/discovery/business_deduplicator.dart` | — | keyword | `database/migrations/…create_discovery_tables.sql`, `…add_m8_index_scope_correction.sql`, `docs/ARCHITECTURE.md` |
| 6 | how is the order number generated | `lib/services/oms/order_service.dart` | — | vector | `_dev/m17b_2873_find_edittext.py`, `.copilot-tools/m17b_issues/13_theme_touch_target_sweep.md`, `_dev/m14_2916_console_money_e2e.js` |
| 7 | where is the firebase token refreshed | `lib/services/auth/auth_repository.dart` | — | vector | `.github/workflows/README.md`, `_dev/m21_admin_console_e2e.js`, `.github/workflows/strict-quality.yml` |
| 8 | how are push notifications handled in the foreground | `lib/services/notification/fcm_notification_service.dart` | — | vector | `.github/workflows/admin-console-guard.yml`, `…money-guardrail.yml`, `…strict-quality.yml` |
| 9 | where is the subscription billing history loaded | `lib/features/settings/subscription/widgets/billing_history_list.dart` | — | vector | `_dev/m16_2819_device_evidence.json` |
| 10 | how is the search radius configured | `lib/services/config/environment_config.dart` | **3** | keyword | `docs/audit/UMS_DISC_MASTER_REVIEW.md`, `lib/repositories/discovery/discovery_repository.dart`, **`lib/services/config/environment_config.dart`** |
| 11 | where are location queries written | `lib/services/database/queries/location_queries.dart` | — | vector | `CMS_REDESIGN_PLAN.md` |
| 12 | how does the translation service work | `lib/services/content/translation_service_impl.dart` | — | vector | `README.md`, `FLUTTER_ANALYSIS_REPORT.md` |
| 13 | where is the theme defined | `lib/theme/theme_colors.dart` | — | vector | `.copilot-tools/m17b_issues/18_…_primitive_bypass.md`, `…23_…four_themes.md`, `…24_…_evidence.md` |
| 14 | how is analytics tracked | `lib/services/analytics/user_analytics_service.dart` | — | keyword | `docs/CONTENT_MANAGEMENT_SYSTEM.md`, `lib/services/analytics/analytics_mixins.dart` |
| 15 | where is the geofence calculated | `lib/services/location/geofence_calculation_service.dart` | **1** | keyword | **`lib/services/location/geofence_calculation_service.dart`**, `functions/services/notification_queue_service.js` |
| 16 | how does the icebreaker chat repository work | `lib/repositories/connections/icebreaker/icebreaker_repository.dart` | — | keyword | `docs/CONNECTION_MANAGEMENT_SYSTEM.md`, `docs/audit/REVIEWER_A_FINDINGS.md` |
| 17 | where is the refund repository implemented | `lib/repositories/wallet/refund_repository_impl.dart` | — | vector | `.copilot-tools/m14_b4_settlement_refund_evidence.md` |
| 18 | how is the business registration service structured | `lib/services/business/business_registration_service.dart` | — | keyword | `functions/services/admin_ai_review.js`, `lib/services/local_database_service.dart` |
| 19 | where is the deep link handler | `lib/core/deep_link_handler.dart` | — | vector | `.copilot-tools/m17b_issues/41_2873_menu_item_actions_evidence.md` |

**Score: 1/19 rank-1 (5.3%) · 2/19 rank-3 (10.5%) · 17 of 19 questions miss.**

### 2.1 The split that matters — the vector route scores ZERO

| route | questions | top-3 hits | rate |
|---|---:|---:|---:|
| **`vector`** (the tool's reason to exist) | **12** | **0** | **0.0%** |
| `keyword-fallback` (the degraded path) | 7 | 2 | 28.6% |

**Every single one of the 12 vector-route answers missed.** Both hits came from the lexical
fallback — the route `bb_ask` uses when semantic search *fails*. This is the prior card's finding
(§3: "arming the semantic route makes quality worse") reproduced at full coverage, and now it is
not a coverage artifact: the space is 100% populated and the vector route still returns documents,
CI workflows and issue dumps above the source file.

---

## 3. Where the answer actually goes

Across all 19 questions the tool delivered **42 result slots**:

| composition | slots | share |
|---|---:|---:|
| **non-code** (`.md` 21, `.yml` 4, `.sql` 3, `.json` 2, `.mjs` 1) | **30** | **71.4%** |
| code (`.js` 5, `.dart` 5, `.py` 1) | 12 | 28.6% |
| **from `lib/`** (the application source) | **5** | **11.9%** |

By top-level directory: `.copilot-tools/` **12**, `_dev/` 5, `docs/` 5, `.github/` 5, `lib/` 5,
`(repo root)` 4, `functions/` 3, `database/` 3.

**71.4% non-code matches the Lead's independent 20-of-22 sample exactly.** Two separate
measurements, same composition: the ranked page is overwhelmingly documentation, agent scratch
notes, CI configuration and SQL archives. `lib/` — where every expected answer lives — occupies
5 of 42 slots.

Question 1 is the canonical case: *"where is payment verified"* returns a `README.md` heading
(*"Payment Processing"*) and two `m95_*_evidence.md` files (*"What was verified"*), at similarity
0.408 / 0.392 / 0.392. The tool correctly declares the ranking non-discriminative — it is honest
about being unhelpful — and the file that implements Stripe verification is not in the top three.

---

## 4. Latency (recorded now, decided later — §0.3 wants both numbers together)

| stat | value |
|---|---:|
| median handler call | **35.8 s** |
| min / max | 9.7 s / 73.2 s |
| `vector` route calls | 9.7 – 60.1 s |
| `keyword-fallback` calls | 6.8 – 73.2 s |

**35.8 s median is not a shippable interactive tool**, and it is far past the 2 s default ceiling
the owner rejected raising. Note the calls include provider round-trip for the query embedding; the
prior card's 2 s default timed out *because* the provider takes 5–6 s. These two facts are the same
fact. A timeout change is still **not** recommended: §2.1 shows the vector route this latency buys
scores **0/12**. Raising the ceiling today pays 36 s for the worse route.

---

## 5. What this means (and what it does NOT mean)

1. **The quality collapse is not a coverage story any more.** Coverage is 262,817/263,102 = 99.89%
   in a single model space. The candidate set is full — of the wrong material (§1).
2. **It is not a ranking-math story either.** The engine ranks what it is given, faithfully. It
   returns JSON keys, SVG nodes and markdown headings because those *are* 72.7% of the vectors.
3. **It is a candidate-set story**, which is why ASK-013's root cause — one unfiltered SELECT at
   `src/ast/parallel-indexer.ts:3579-3586` — predicts this table exactly. The fix is a filter, not
   a scorer. ASK-014 (query-side filter) remains the reversible first move and is **not implemented
   pending owner approval**; this document is the "before".
4. **The prior 26.3% is now explained rather than contradicted.** At 2.6% coverage the vector route
   effectively never ran, so the card was measuring the *lexical* engine, which gets 28.6% on the
   same questions today (§2.1). The 26.3% was never a semantic number; it was a keyword number with
   prose attached. Filling coverage switched the tool onto the route that scores 0%.
5. **`bb_ask` still beats `rg` (0/19)** — but only because `rg` has no ranking at all. Beating zero
   is not the bar for a flagship.

---

## 6. Reproduction

```bash
cd <corpus-root>/mcp/backbencher-brain
source validation/tools/bb_ask/work/ask-env.sh      # BB_NO_AUTO_REFRESH=1, BB_DATA_DIR, provider
npx tsx validation/tools/bb_ask/work/quality-remeasure.mts
```

**Evidence:** `validation/tools/bb_ask/work/REMEASURE-remeasured.json`
(per-question rank, route, latency, exact returned files, corpus counts before AND after).

**Measurement integrity:**
- Real handler (`npx tsx src/cli/index.ts tool bb_ask`), not a reimplementation — the campaign's
  most repeated error is a probe that disagrees with the product.
- Answer parsed from the tool's own ranked `--- File: <path> (Line N) ---` headers, so rank is the
  printed order, not a set membership.
- `limit:3` because the metric *is* "top three"; a 4th row cannot change the verdict.
- Accept-set and question wording identical to the prior card, so 26.3% and 10.5% are comparable.
- `CORPUS ROT` guard: the harness exits 3 if any expected file has moved, so a rotted corpus can
  never be silently scored.
