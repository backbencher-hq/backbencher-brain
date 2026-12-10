# ASK-016 — the four-config measurement: what the query-side fix actually buys

**Owner:** ask4 · **Date:** 2026-12-09 19:35 · **Status:** MEASURED, NOT SHIPPED (awaiting owner approval)
**Question answered:** ASK-015 proved the vector route's window is an alphabetical slice of the
filesystem. ASK-016 proposes two query-side changes. **What does each one contribute, measured on the
same 19 questions?**

---

## 0. The number

All four configurations on **one identical corpus** (recorded per config; see §4), same 19
questions, same denominator, through the real handler.

| config | scan order | code pool | top-1 | **top-3** | **vector route** | slots from `lib/` | non-code slots | median latency |
|---|---|---|---:|---:|---:|---:|---:|---:|
| **A** baseline (shipped) | `entity_id` | no | 1/19 | **2/19 = 10.5%** | **0/12** | 5/42 | 30/42 (71.4%) | 9.6 s |
| **B** filter only | `entity_id` | yes | 0/19 | **0/19 = 0%** | 0/15 | 2/43 | 7/43 (16.3%) | 6.0 s |
| **C** ordering only | hash | no | 1/19 | **1/19 = 5.3%** | **1/18** | 18/53 | 34/53 (64.2%) | 23.9 s |
| **D** **filter + ordering** | hash | yes | 3/19 | **6/19 = 31.6%** | **6/19** | **42/48 (87.5%)** | **0/48** | 16.9 s |

**D is 3.2× the shipped baseline (6/19 vs 2/19) and it is the only config whose vector route works at
all in a useful way.** It also beats the prior report card's 26.3% — a figure which, per
`QUALITY-REMEASURED.md`, was never a semantic number.

### 0.1 The single most important cell

**The vector route goes 0/12 → 6/19 under D.** The route that exists to answer behavioural questions
currently answers **none** of them; with the fix it answers **a third**. That is the change ASK-014
was proposed to make, and until now nobody had a number for it.

### 0.2 Neither half works alone — and one half alone is a REGRESSION

This is why measuring B and C separately was the point of the harness:

- **B (filter only) = 0/19, worse than baseline.** Filtering removes the prose but the window is
  still the front of the alphabet — and now the *code* it keeps is `_dev/`, `_local/`,
  `functions/` and `integration_test/`, because those still sort before `lib/`. B's 43 slots
  contain just **2** from `lib/`. This confirms ASK-015's arithmetic exactly: the first `lib/` code
  vector is at code-rank **20,053**, past the 20,000 cap, so a filter alone moves the answer from
  wrong-docs to wrong-code.
- **C (ordering only) = 5.3%, barely better than baseline**, but `lib/` slots jump 5 → 18 (of 53)
  and non-code drops 71.4% → 64.2%. Ordering does the structural work; the code pool is still diluted by
  190,941 non-code vectors in the same 20,000-row sample, so relevant code rarely reaches the top 3.

**Only the pairing is a product.** A filter without an unbiased window returns code from the wrong
directories; an unbiased window without a filter still spends 72.7% of its sample on JSON, SVG and
markdown.

---

## 1. Why the fix works (mechanism, not correlation)

`entity_id` is `<projectId>:<filePath>:<name>:<line>`. `ORDER BY entity_id LIMIT 20000` therefore
returns the first 20,000 symbols **in lexicographic file-path order** — `.copilot-tools/`, `_dev/`,
`.github/`, `_local/`, `database/`, `functions/` — and never reaches `lib/` (first row at rank
64,984). The hash order replaces that slice with a deterministic sample of the whole table
(`(rowid * 2654435761) mod 2^32`, same sample every run so answers stay comparable); the code pool
removes the 190,941 non-code vectors. Together they make `lib/` reachable for the first time.

Declared honestly: **the hash order samples, it does not cover.** At cap 20,000 over 71,490 code
vectors the sample is **28.0% of code** — the ceiling the Lead recorded in ASK-016. D's 6/19 is a
28%-sample result, not a full-corpus result. The answer must say so (§3).

---

## 2. What a legitimate non-code question loses — measured, and it is a real trade

The control question was *"where is the Stripe dependency version declared"*, expecting
`pubspec.yaml`:

| config | rank | what it returned |
|---|---:|---|
| A baseline | **—** | `.copilot-tools/m14_e1_evidence.md`, `_dev/…_dispute_trigger_probe.js`, `_dev/…_console_money_e2e.js` |
| B filter only | **—** | `functions/services/stripe_service.js`, `_dev/…_retry_probe.js`, `functions/…_dispute_reserve.js` |
| C ordering only | **—** | `functions/e2e_…js`, `functions/e2e_…js`, `_dev/…_proration_mechanism.js` |
| D filter + ordering | **—** | `functions/services/stripe_service.js`, `tools/setup_stripe_fms_products.js`, `functions/…_dispute_reserve.js` |

**`pubspec.yaml` was never returned by any configuration, including today's shipped baseline.** So
this is **not a measured regression** — the tool could not answer the question before the change and
cannot after it.

**But the structural loss is real and must be stated:** config D's candidate pool contains **zero**
non-code vectors, so it **cannot ever return** a `.sql`, `.yaml`, `.json` or markdown answer. Spot
checks confirm the shape of that loss:

| question | A (baseline) | D (filter + ordering) |
|---|---|---|
| where is the database schema defined | `.copilot-tools/*.md` ×2, `.copilot-tools/…live_catalog.json` | **code only** — `tools/brain/multimodal_indexer.py`, `_dev/…generate_helpers.mjs`, `database/verify_no_auth_uid_policies.js` |
| where are the english translation strings | `_dev/fix_discovery_l10n.py`, `.copilot-tools/*.md` ×2 | **code only** — `lib/models/inventory_item.dart`, `…content_translation.g.dart`, `tools/propagate_deletion_i18n.py` |
| where is the stripe dependency version declared | `_dev/*.js`, `.copilot-tools/*.md` | **code only** — `functions/services/stripe_service.js`, … |

Neither column is *correct* — A returned docs, D returns code from the wrong directories — but the
**classes of file D can return are narrower**. A reader who asks "where is the schema" and gets
`tools/brain/multimodal_indexer.py` instead of `database/schema.sql` has been failed in a different
way than before, not obviously a better one.

**Recommendation carried into the row:** the code pool should be the *default*, with a declared,
documented fallback to the full pool when the code pool yields nothing above the similarity floor —
so a non-code question degrades to today's behaviour instead of returning confidently wrong code.
That is a follow-up decision for the owner, not something this measurement may assume.

---

## 3. The declaration the answer must carry

A vector route that compares 28.0% of the code vectors must say so. Per the Lead's ruling this is a
**declaration, not a parameter**, so it needs no separate approval: the answer should publish, beside
the existing `scanned=` field,

> `scanned=20000/71490 code vectors (28.0% sample, hash-ordered) — this is a sample of the corpus,
> not the whole of it`

the same way `[bounds:]` already declares a capped page. **Not yet implemented** — it ships with the
fix, not before it.

---

## 4. Measurement integrity

- **Real handler only**: `npx tsx src/cli/index.ts tool bb_ask … --args '{"query":…,"limit":3}'`,
  `BB_NO_AUTO_REFRESH=1`. No probe reimplements search.
- **Same corpus in all four configs** — this matters because SampleApp is live (SYS-014) and the
  corpus moved *during* this work: the 19-question re-measurement ran against **262,817 embeddings /
  71,876 code**, these four configs against **262,314 / 71,490**. Reported corpus per config:

  | config | symbols | files | embeddings | code vectors |
  |---|---:|---:|---:|---:|
  | A | 263,148 | 5,733 | 262,314 | 71,490 |
  | B | 263,148 | 5,733 | 262,314 | 71,490 |
  | C | 263,148 | 5,733 | 262,314 | 71,490 |
  | D | 263,148 | 5,733 | 262,314 | 71,490 |

  A/C came from run 1, B/D from a re-run; both runs recorded the same corpus, so the four are
  cross-comparable. **`QUALITY-REMEASURED.md` (262,817) and this table (262,314) are NOT
  cross-comparable** — different index states, and the baseline A config re-measured here is
  **2/19, identical to the re-measurement**, so the drift did not move the baseline.
- **Two runs were discarded, not reported**, because a config score cannot rest on unexplained
  no-answer rows. A row with no `method=` produced NO ANSWER (provider/read flake) — which is a
  different fact from "the tool answered and ranked it wrong".
  - The first B run: **8 empty answers**. Re-run: **0**.
  - The first C run: **7 empty answers** — so its original 5.3% was not trustworthy even though the
    rate happened to come out identical. Re-run: **0**.
  The harness now retries a no-answer row twice and, if it still fails, records
  `method="FAILED"` plus the raw tail and marks the config `reliable:false`. **All four reported
  configs have `failedRows: 0`.**
- **Authoritative evidence** is `FOUR-CONFIG-FINAL.json`, which assembles A (from `FOUR-CONFIG.json`),
  B and D (from `FOUR-CONFIG-BD.json`), C (from `FOUR-CONFIG-C.json`) — the three files whose
  configs each ran with zero failed rows. The superseded B/C entries in `FOUR-CONFIG.json` are kept
  on disk for audit but are **not** the reported numbers.
- **Binary of the change is env-gated and OFF by default**, so `src/` behaviour for real callers is
  unchanged: `BB_ASK_SCAN_ORDER` (default `entity`) and `BB_ASK_SCAN_CODE_ONLY` (default off).

## 5. Reproduction

```bash
cd <corpus-root>/mcp/backbencher-brain
source validation/tools/bb_ask/work/ask-env.sh
npx tsx validation/tools/bb_ask/work/quality-4config.mts              # all four
FOUR_CONFIG_ONLY=B,D npx tsx validation/tools/bb_ask/work/quality-4config.mts
```

**Evidence:** `FOUR-CONFIG.json` (A, C) · `FOUR-CONFIG-BD.json` (B, D) — per-question rank, route,
latency, exact returned files, corpus per config, and the non-code control.
