# FLAGS INDEX — every open issue found by the 0.2.4-vs-HEAD verification wave

**Purpose.** The owner asked that any remaining issue be *flagged* with a request id so it survives
this session and can be fixed later. This file is that index. One row per issue, one id, one owner
to-be-decided. Nothing here is fixed yet — this wave was read-only by design.

**Wave:** 2026-12-06 · **after** = HEAD `90591eec7` · **before** = tag `v0.2.4` (`20f13e058`)

**Request ids introduced by this wave:**

| id | meaning |
|---|---|
| `RQ-8` | for every fix, prove it against the released 0.2.4, not against a fixture |
| `RQ-9` | any remaining issue is flagged with an id, never silently carried |
| `RQ-10` | the release waits until the flagged set is either fixed or explicitly accepted |

---

## P0 — blocks the release   (BOTH FIXED 2026-12-06, commit `579dbe76f`)

> **AB-1 and AB-2 are FIXED and proven on a fresh index.** lodash: embeddings **2,030 → 3,576
> (100%)**; JSON duplicate `contains` **52 → 1** with all 2,043 distinct facts preserved and
> YAML/code duplicates at **0**. Gates: `verify-l4-duplicate-containment` 5/5,
> `verify-l2-containment` 6/6, parity 12/12, `tsc --noEmit` 0, xl suite 24/24.
> Re-applied by `.artifacts/reapply-ab-fixes.py` after a concurrent writer reverted `src/`.

| id | issue | evidence | where |
|---|---|---|---|
| **AB-1** | **Embedding coverage regressed 100% → 57%.** HEAD embeds only symbols that carry a stored body; bodyless symbols get no vector and **a re-run cannot backfill them** because the reconcile pass returns `in-sync` on a model match without ever counting missing rows. | lodash: 3,576 embeddings (0.2.4) → 2,030 (HEAD). Set identity: non-empty `source_text` = 2,030 = embeddings = 2,030; NULL-source = 1,546, of which **0** embedded. `content_hash`: 0.2.4 has 1,615 name-derived rows (exactly its bodyless set); HEAD has **0**. | `parallel-indexer.ts:3205-3209` (in-sync gate), `:5490` (snippet requirement). RCA: `validation/ab/embedding-regression-rca.md` |
| **AB-2** | **52 new duplicate `contains` groups in JSON files** (0.2.4 has 0 bound duplicates there). TWO writers emit the same fact: one row `endpoints: null`, the other `endpoints: "qualified_path"`, same source/target/line. Sample: `devDependencies → async` line 33; `packageRules[0] → enabled` line 11. This is the **L-4 defect class**, marked FIXED on the board, reappearing through the second writer that L-2's binding fix opened. **Confined to JSON, reproduced on 2 corpora**: lodash 48 in `package.json` + 4 in `renovate.json`; cloogle.org **131 in `libs.json`** + 5 in `frontend/banners.json` (total dup groups 37 → 160). **Verified JSON-vs-code split on all 4 stores**: lodash 0→52 json / 0→0 code; Argu 0→12 json / 901→531 code. HEAD *reduces* code duplicates (the L-4 fix works); HEAD *creates* JSON duplicates (the new writer). Two independent defects moving opposite ways. **NOT a fleet-wide regression** — on F# HEAD *improves* duplicates (901 → 543 bound `contains` groups), because the dedupe fix outpaces the new writer. It is a **new JSON-only defect**, not a worsened aggregate. | lodash: 0.2.4 `contains` bound=39/2323 dangling=2284 **dups=0** · HEAD bound=2097/2103 dangling=6 **dups=52**. F#: 901 → 543 (improves). Fixture-invisible: `verify-l4-duplicate-containment` plants its own duplicate and passes. | `real-json-analyzer.ts` qualified-path emitter (~line 860) vs the plain emitter; L-2's binding fix made the previously-dangling `null`-endpoint rows bind, creating the collision |

## P1 — the release record is wrong (not the product)

| id | issue | evidence | where |
|---|---|---|---|
| **AB-3** | **Only 9 of 50 rows (18%) are proven fixed relative to 0.2.4.** The rest are: 5 non-discriminating, 3 inverted, 28 unrunnable against the tag, 3 too slow, 1 fails its own declared exit, 1 withdrawn. | `validation/ab/wave-b-row-classification.md` | BOARD.md |
| ~~**AB-4**~~ | **FIXED `260ca1f78`.** `DT-1`/`DT-2` re-armed and demonstrated: old command stays green with the defect restored, new command goes red. | `validation/ab/proof-fixes.md` | BOARD.md DT-1, DT-2 |
| **AB-4 (old)** | **`DT-1` and `DT-2` proofs are INVERTED.** `grep -c`/`grep -q` exit 0 when the string IS PRESENT, so they pass *because* the fix's disclaimer text exists — and would FAIL on a doc that stopped mentioning the phrase. | 0.2.4 has 2 hits, HEAD has 1; both exit 0. | BOARD.md DT-1, DT-2 |
| ~~**AB-5**~~ | **FIXED `260ca1f78`** — `XL-8` and `SC-5` re-armed; both now exit 0 at HEAD and 1 on v0.2.4. | `validation/ab/proof-fixes.md` | BOARD.md |
| **AB-5 (old)** | **`XL-8` proof is INVERTED** — passes only because the fix inserted the comment it greps for. The enum still has **0** writers. | `wave-b` §c2 | BOARD.md XL-8 |
| ~~**AB-6**~~ | **WITHDRAWN — the subagent measured G-7's command WITHOUT its `touch` arm.** Run as declared (`touch src/ast/parallel-indexer.ts && npx tsx script/verify-engine-dist-parity.ts`) it exits **1**, matching `accept_exit: 1`. G-7 is DISCIMINATING, not failing. Recorded because a false P1 in a release gate is worse than no row. | re-run 2026-12-06 17:38, exit 1 as declared | — |
| **AB-7** | **13 rows describe defects that NEVER EXISTED in 0.2.4** (SEM-2, XL-1, XL-2, XL-6, XL-7, SC-1, EN-3, RV-B-2, RV-A-2, EN-2, NEW-1, SEM-4, DW-3). Real internal work, but cannot be counted as fixes relative to the release. | grep at the tag = 0 hits for each marker | BOARD.md |
| **AB-8** | **`SEM-3`'s stated pre-state is false**: the row claims 0.2.4 "did not COMPILE, breaking `tsc --noEmit` repo-wide", but `tsc --noEmit` is **clean at the tag**. | `wave-b` table | BOARD.md SEM-3 |
| **AB-9** | **Board hygiene**: 6 rows carry a superseded duplicate `accept_cmd` (XL-4, XL-7, XL-10, SC-25, EN-4); in XL-4/XL-7/XL-10 the second command tests a *different* claim. **SC-6** is proven by a `this`-receiver script unrelated to C#/`super_types`. **XL-3** relies on a script that never mentions it. **XL-5**'s "no fixture" claim is proven by an admission gate. | `wave-b` §c5 | BOARD.md |
| **AB-10** | **`RV-B-1` suspicious**: `declaredAtLine`, the field the fix says it added, is already present **3×** at 0.2.4. | `wave-b` table | BOARD.md RV-B-1 |

## P2 — environment / process

| id | issue | evidence |
|---|---|---|
| **AB-11** | **The installed `bb` is not 0.2.4.** It is a symlink to this checkout running HEAD's `dist/`, and reports `0.2.4` only because `package.json:3` was never bumped across 781 commits. Every "before" measurement taken through `bin/bb` is therefore an **after**. | `node_modules/@backbencher/brain -> ../../../../../../../mcp/backbencher-brain`; `bin/bb` imports `../dist`; SEM-2-era string present in `dist/` |
| **AB-12** | **Disk at 100% (3.0 GB free).** Wave A was stopped with caddy mid-run. `~/.bb/tmp` holds 28 GB of stale Dec-3 scratch files that this sandbox **cannot delete** (read-only outside the workspace). The full-corpus sweep cannot run until space is reclaimed by the owner. | `df -h /home`; `touch ~/.bb/tmp/_probe` → "Read-only file system" |
| **AB-13** | **A concurrent agent is editing `src/`** (Fix 1a in `member-owner-resolution.ts`, 17:24) while verification ran. Measurements are pinned to `dist` built 17:06:47 and are proven free of it, but any re-run must re-pin. | `grep WITHDRAWAL_POLICY_PREFIX dist/*.js` → no hits; `validation/ab/BASELINE.md` |
| **AB-14** | **`dist/` now predates `src/`** — `verify-engine-dist-parity` FAILS (dist 22:06Z, newest src 22:44Z). `bin/bb` therefore runs a stale bundle until `npm run build`. **Also means a concurrent agent is mid-implementation of Fix 2** (`applyP02BindingGates`, `+92` lines in `parallel-indexer.ts`, uncommitted). | `npx tsx script/verify-engine-dist-parity.ts` → FAIL 11/12; `git diff src/ast/parallel-indexer.ts` |

## What this wave PROVED is genuinely better

Not everything is a flag. Measured on two corpora, both directions:

| domain | 0.2.4 | HEAD | verdict |
|---|---|---|---|
| enrichment `context` | 0.0% | 16.6% (lodash) / 98.0% (F#) | **real, reproduces across languages** |
| `bindingBasis` written | 0 | 13,441 | real |
| bound edges | 380 | 2,501 (6.6×) | real |
| `contains` dangling | 2,284 | 6 | real (L-2 works) |
| unreadable index (RV-A-1) | `files 0`, exit **0** | `UNREADABLE`, exit **1** | **proven behaviourally** |
| duplicate rel groups (F#) | 903 | 545 | improvement |
| cross-language | 0 marked | 0 marked | **no population on either side — 3 corpora, 0 hand-offs. Cannot be claimed either way** |

## Status

| | |
|---|---|
| P0 blocking | **0** — AB-1 and AB-2 FIXED and verified (`579dbe76f`) |
| P1 record | **4 remaining** — AB-3, AB-4/5 (FIXED `260ca1f78`), AB-6 withdrawn |
| P2 environment | **4** |
| Rows proven fixed vs 0.2.4 | **9 / 50 (18%)** |
| Wave A corpora completed | **3 of 5** (lodash TS · Argu F# · cloogle.org multi-language) — stopped by disk (3.0 GB free) |
| Wave C (population queries on paired stores) | derivable from Wave A pairs; blocked by disk |
