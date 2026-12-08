# `bb index` — every step, from start to end

**2026-12-08.** Answers the standing question: what does `bb index` actually do, in order, and how
do `--force` and `--post` differ. Read from `src/cli/index.ts` and `src/ast/parallel-indexer.ts`,
not recalled.

---

## The three modes, and what each one does

| command | parses | runs the 10 derived phases | embeds |
|---|---|---|---|
| `bb index` | only files the mtime+size check calls changed | **bounded** pass for the touched files only | missing symbols only |
| `bb index --force` | **every file** (wipe first, single lock scope) | **all 10, full** | **all — the model space is reset** |
| `bb index --post` | **nothing** | **all 10, full** | untouched |
| `bb index --changed` | changed files | bounded for those files | missing only |
| `bb index --resume` | files missing from an interrupted checkpoint | bounded | missing only |
| `bb index --file <p>` | that one file | bounded for that file | that file |

`--force` is the only mode that can be slow in the way people complain about, because it discards
the index and re-embeds every symbol. Everything else is incremental.

---

## PHASE 1 — Parse + store (this is the part every run does)

**Step 1. Preflight and lock.** The project id is derived from the path. The index opens, any stale
lock is examined, and for `--force` the wipe and the rebuild are taken as **one lock scope** so a
second process cannot interleave between them.

**Step 2. Discovery** (`discoverAndFilterFiles`, parallel-indexer.ts:997). Walks the tree applying,
in this order: `.gitignore` (nested `.git` boundaries respected), `.bbignore`, the skip-directory
set, the compiled-mode path filter, the depth cap, the extension and shebang gates, and the size
tiers. Also applies `--exclude` globs. **Measured 0.8–10.7 s** on the 7,700-file workspace.

**Step 3. Scoped-override resolution.** A `--file` / MCP / edit-path argument is resolved against
the PROJECT directory once, and an unresolvable one **refuses the run** rather than being dropped
(silently dropping it is how "reindex this file" once became "nothing to index").

**Step 4. Purge.** Files that became ignored, or were deleted from disk, have their rows removed —
so an un-ignored file does not leave a ghost. (W19.)

**Step 5. Parse.** tree-sitter per file, in parallel workers (default `max(2, min(cpus-1, 12))`,
overridable with `--concurrency`). Each worker has a watchdog; a stalled worker is killed and the
parent is told it was the WORKER that stalled, not itself.

**Step 6. Store.** Symbols, files and imports are written to SQLite in batched transactions.

**Step 7. Symbol-loss check.** A run that silently dropped symbols is refused rather than reported
as success.

---

## PHASE 2 — The 10 derived phases (this is exactly what `--post` runs)

| # | phase | produces |
|---|---|---|
| 1 | resolving cross-file relationships | `brain_relationship` |
| 2 | enriching relationships | role, pattern, layer, criticality, **and the `context` sentence** |
| 3 | computing gravity scores | `gravity_score` ranking |
| 4 | analyzing taint flows & security | `brain_taint_flow`, security leads |
| 5 | computing project health | health record |
| 6 | integrity & freshness | freshness marks |
| 7 | vector blobs | packs float32 `embedding_blob` from JSON |
| 8 | resolving the import lane | package/specifier resolution |
| 9 | content-search index | FTS5 trigram |
| 10 | planner stats | `ANALYZE` |

A phase that fails marks the index **partial** and names itself. Nine of ten succeeding is not
success, and the report says which one did not.

---

## PHASE 3 — Embedding (the reconcile / backfill pass)

Only reached after parse+store. Selects symbols with no vector for the configured model and embeds
them. Two properties matter and both are now measured:

- **Dedupe** — identical text is sent to the provider once and the vector copied. On the reference
  store, 177,527 provider inputs produced 420,675 vectors: **58% of symbols cost zero API calls.**
- **Totality** — every symbol gets a vector. Body-less symbols (properties, constants, getters) are
  no longer skipped.

---

## What the user sees while it runs

A banner before any side effect. Then a per-file progress line
(`[index] 74% 5,765/7,773 files elapsed=21s eta=6s`), a `[n/10]` line per derived phase, and an
embedding progress line (`processed N/M symbols (P%)`). At the end, a single breakdown:

```
time  discovery 1s · parse 0ms · embeddings + checks 39m 0s · total 39m 6s
breakdown: 0 newly parsed | 6506 unchanged | 0 skipped | 0 symbol-loss | 0 errors | 0 timeouts
```

`bb status` shows the same state afterwards; `bb health` reports completeness, freshness and
searchability.

---

## Measured timings on this workspace (7,773 files, ~322k symbols)

| stage | wall clock |
|---|---:|
| discovery | 0.8–10.7 s |
| full parse, `--concurrency 2` | **36 min** |
| derived phases, full (`--post`) | ~22 min (9 of 10) |
| embedding backfill, cold, Jina | ~90 min for 420k symbols |
| incremental, 10-file commit | **~16 s** |
| incremental, 1 file | ~1.6 s |

The 36-minute parse is the single most expensive step and it is why `--force` is not something to
run casually. The derived pass is the second, and `--post` exists precisely so it can be re-run
without paying for the parse again.
