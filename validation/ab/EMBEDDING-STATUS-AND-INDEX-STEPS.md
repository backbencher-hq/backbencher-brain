# STATUS · COST ESTIMATES · WHAT `bb index` ACTUALLY DOES

**2026-12-08.** Written for the owner's questions: total time spent, what a user's repo will cost,
what the waves still owe, and the exact step list of `bb index` / `--force` / `--post`.

---

## 1. Total time this campaign took

Embedding cost work spanned **2026-12-07 12:46 → 2026-12-08 00:28 (≈11.7 h wall clock)**. Most of
that was measurement, not compute — four benchmark suites, two falsification rounds, and two
backfill runs interrupted for reasons outside the work:

| activity | wall clock |
|---|---:|
| benchmarking local ollama / NVIDIA / Jina / HF Space | ~2.5 h |
| writing + falsifying the two gates | ~1.5 h |
| **backfill run 1** (stopped at 36.4% — Jina free balance exhausted) | **57 min** |
| dead time between runs (waiting for the new key) | ~1 h |
| **backfill run 2** (resumed, completed 100%) | **31 min** |
| research + report writing | ~2 h |
| **total actual backfill compute** | **88 min** |

The 88 minutes is the honest answer to "how long did embedding take": **3.39M tokens, 5,119
provider requests, 177,527 inputs.**

## 2. What a user's repo will cost — measured rate

Measured on 6,506 files / 420,675 symbols: **8.07 tokens per vector** (was 56.4).

| repo size | files | ~symbols | distinct texts | tokens | **wall clock** |
|---|---:|---:|---:|---:|---:|
| small lib | 500 | 32,000 | ~6,000 | 260K | **~3 min** |
| this repo | 6,506 | 420,675 | 76,719 | 3.39M | **~88 min** (measured) |
| linux kernel | 80,000 | 5.2M | ~940K | 42M | **~18 h** |
| IntelliJ | 250,000 | 16M | ~2.9M | 130M | **~54 h** |
| chromium | 400,000 | 26M | ~4.7M | 210M | **~88 h** |

Assumes the measured 8.07 tok/vector, 64.5 symbols/file, and Jina's 100K tokens/min free tier.
**Paid tiers scale linearly** — a 1M tok/min tier turns chromium into ~9 h.

**Incremental is what users feel, and it was never slow:**

| change | symbols | embedding time |
|---|---:|---:|
| 1 file | ~65 | **1.6 s** |
| 10-file commit | ~647 | **16.5 s** |
| 50-file commit | ~3,233 | **82 s** |

## 3. What the waves still owe

Board: **58 rows — OPEN 0 · FIXED 44 · PARTIAL 5 · WITHDRAWN 7 · MERGED 1 · DEFERRED 1**
(`verify-board.ts` PASS). Open work is *not* zero — five PARTIALs and one DEFERRED remain, each
carrying a stated limitation rather than a silent drop:

| id | state | what is still owed |
|---|---|---|
| **SC-13** | DEFERRED | `gravity_score` is an unbounded inbound-edge COUNT, not centrality — a complexity-1 symbol outranks a 1,060-complexity one. Real, deliberately deferred. |
| **EN-2** | PARTIAL | `context` narrated external targets as "unresolved": 37,664 stored rows still say the wrong thing. Code is right for NEW rows; **no backfill exists**. `bb index` rewrites them. |
| **EN-4** | PARTIAL | `confidence` is a per-analyzer literal (0.9 on 60.1% of edges). Reader-side tiebreak added; **zero analyzers changed** — a mitigation, not a cure. |
| **SC-11** | PARTIAL | `indexed_at` / `is_dynamic` removed from DDL; **legacy stores keep the dead columns**. A destructive migration was declined deliberately. |
| **DW-1** | PARTIAL | 43,669 dead lines in `src/` (2,048 unreferenced exports). Inventory now declared and gate-enforced; **nothing deleted** — deleting needs a resolved graph, not a grep. |
| **DW-2** | PARTIAL | 617,708 lines in 4,056 unreachable `script/` files. Same reasoning. |

**And one live gap found today:** the reference store has **0 relationship rows** because the
derived pass never ran after the embedding backfill. `bb index --post` is the remediation.

## 4. `bb index` — the steps, in order

### Parse + store (the pass every run does)
1. **Preflight** — resolve project id (path-derived), open/recover the index, take the index lock.
2. **Discovery** — walk the tree, apply gitignore + `--exclude` glons; measured **0.8–10.7 s**.
3. **Purge** — files now ignored/deleted have their rows removed (W19).
4. **Parse** — tree-sitter per file, parallel workers (default `max(2, min(cpus-1, 12))`).
5. **Store** — symbols, files, imports into SQLite in one transaction batch.
6. **Symbol-loss check** — refuses a run that silently drops symbols.

### Derived-data phases (`--post` runs exactly these 10, no re-parse)
| # | phase | what it produces |
|---|---|---|
| 1 | resolving cross-file relationships | `brain_relationship` — measured **10.5 s** |
| 2 | enriching relationships | role, pattern, layer, criticality |
| 3 | computing gravity scores | `gravity_score` rank |
| 4 | analyzing taint flows & security | `brain_taint_flow` |
| 5 | computing project health | health record |
| 6 | integrity & freshness | freshness marks |
| 7 | vector blobs | packs float32 `embedding_blob` from JSON |
| 8 | resolving the import lane | package/specifier resolution |
| 9 | content-search index | FTS5 trigram |
| 10 | planner stats | `ANALYZE` |

**Then embedding** — the reconcile/backfill pass, which is what dominated this campaign.

### The three modes
| command | parse | derived | embeddings |
|---|---|---|---|
| `bb index` | changed files only | bounded pass for touched files | missing only |
| `bb index --force` | **all files** (wipe first, one lock scope) | all 10 | **all — model space reset** |
| `bb index --post` | **none** | all 10 | not touched |

`--force` is the only mode that can appear to "take forever": it discards the index and re-embeds
every symbol. Everything else is incremental.

**UI/CLI surface:** a banner before any side effect, a per-phase progress line `[n/10]`, an
embedding progress line (`processed N/M symbols`), a closing `time discovery · parse · embeddings
+ checks · total` breakdown, then index health. `bb health` reports the same state afterwards.

## 5. Honest caveats

- `.artifacts/` timing above is **wall clock in this sandbox**, which reaps detached processes;
  a user's `bb index` is not subject to that.
- The per-repo estimates extrapolate **measured** symbols/file and tokens/vector. They do not model
  a repo with an unusual language mix — a JSON-heavy repo lands cheaper, a code-only repo dearer.
- **`--post` on the reference store did not complete in this session** (the sandbox killed the
  detached process twice). The 10.5 s figure is phase 1 only; phases 2–10 are unmeasured here.
