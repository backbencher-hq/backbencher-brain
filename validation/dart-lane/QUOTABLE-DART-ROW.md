# THE QUOTABLE DART ROW — scope, population, denominators, and what is unavailable

Verified 2026-12-13 against store
`.tmp-dart/flutter/projects/dd46081901e0fd907e44a30c9e5a8321dd2e9ff5/brain.db` (project `dd460819`,
root `.corpus3/flutter`, status `partial`).

## 1. Store state — the `partial` label is the ONLY defect

| check | result |
|---|---|
| `.index.lock` | **none** (confirmed) |
| `PRAGMA quick_check` | **ok** |
| contract | **466,012 + 21,778 + 239,599 + 27,915 = 755,304** PASS |
| `status` | `partial` |

The three failed phases are `enrichment`, `integrity`, `contentFts` (plus `health`, which writes
`brain_project_health`). None of them writes `resolved`, `by_design` or `external`, so none can move
this census. `relationships` COMPLETED (1,955,943 ms).

## 2. THE QUOTABLE ROW

> **Dart, store `dd460819` (flutter checkout, 5,465 files indexed of 5,467 discovered):
> 466,012 of 733,526 internal edges resolved = 63.5% coverage, over 755,304 dart edges.
> 21,778 external (excluded from the denominator), 239,599 by-design, 27,915 GAP.
> Schema-complete. The store is `partial`: health, integrity and FTS are absent — see §4.**

## 3. SCOPE — stated exactly, and measured rather than assumed

The census counts **dart relationship rows whose SOURCE is a stored SYMBOL in a dart file**:

```sql
FROM brain_relationship r
JOIN brain_symbol ss ON ss.id = r.source_symbol_id     -- inner join: symbol-level rows only
JOIN brain_file   f  ON f.id  = ss.file_id
WHERE r.project_id = ? AND lower(COALESCE(f.language,'')) = 'dart'
```

An inner join on `source_symbol_id` would silently drop file-level rows (those whose id is
`<proj>:rel:file:<path>:<target>:<type>:<line>` and which carry no source symbol). **Measured:
the store holds 816,967 rows, of which 3,525 have a NULL `source_symbol_id` — and ZERO of those are
Dart.** They are entirely other languages: cpp 2,822, javascript 210, objective-c 132, groovy 92,
java 83, kotlin 80, ruby 30, python 27, swift 24, markdown 16, c 9.

**So the scope is COMPLETE for dart, not a subset.** No scope qualifier is needed and none is being
used as an excuse. Verify with `validation/dart-lane/scope-check.py`.

**Population**: the 755,304 covers the wide corpus (all of `packages/**` plus
`engine/src/flutter/lib/**`, with the C++ engine, `dev/`, `examples/`, `docs/` excluded). It is NOT
comparable to the earlier 454,075-edge store rooted at `packages/flutter` alone.

## 4. WHAT IS UNAVAILABLE HERE — and it is NOT gravity

| artefact | rows | verdict |
|---|---:|---|
| `brain_semantic_embedding` | 10,016 | **AVAILABLE** — an embedding pass did complete |
| `brain_symbol.gravity_score` | 175,192 / 175,192 | **AVAILABLE** — the gravity phase ran (24,647 ms) |
| `brain_project_health` | **0** | **UNAVAILABLE** |
| `brain_taint_flow` | **0** | **UNAVAILABLE** |
| `brain_analysis_run` | **0** | **UNAVAILABLE** (integrity phase) |
| FTS tables | **none exist** | **UNAVAILABLE** (contentFts phase; content search falls back to SQL) |

**Health, taint, integrity and FTS answers from this store are UNAVAILABLE, not wrong.** Gravity and
embeddings are present and usable. This corrects two earlier over-broad claims in this lane:
"enrichment failed" (the embedding artefact has 10,016 rows) and the suggestion that gravity was
missing (it completed).

## 5. THE TWO CORRECTIONS THAT MUST TRAVEL WITH THIS NUMBER

Both are verified against the two stores by `validation/dart-lane/denominators.py`, which GENERATES
the table so no denominator is hand-typed.

**`references` — coverage "rose" 23.4% → 95.7% on a SHRUNKEN denominator, with GAP unchanged.**

| | edges | GAP | coverage = resolved/denominator |
|---|---:|---:|---|
| before | 54,088 | 451 | 23.4% = **9,985 / 42,658** |
| after | 21,856 | **451** | 95.7% = **9,973 / 10,426** |

The analyzer emitted 32,232 FEWER `references` edges under the newer `dist` build (symbols and files
unchanged, zero duplicate rows, so this is an emission change and not a corpus effect). Resolved
actually FELL slightly, 9,985 → 9,973. **451 unresolved `references` rows remain, exactly as before.
The percentage is not comparable across stores and must never be quoted as a gain.**

**`overrides` — the counter-example, coverage FELL 89.4% → 84.8% with GAP unchanged at 0.**

| | edges | GAP | coverage = resolved/denominator |
|---|---:|---:|---|
| before | 12,683 | 0 | 89.4% = **11,341 / 12,683** |
| after | 13,652 | **0** | 84.8% = **11,577 / 13,652** |

Emitted rows rose by 969 and by-design rows rose 1,342 → 2,075, so the denominator grew.

**Together these two make the point better than either alone: the denominator moves BOTH directions,
and in neither direction is the coverage change a resolution result.** Four kinds actually moved
(`uses` −850, `calls` +597, `references` −32,232, `overrides` +969); every other kind has an
identical emitted count and therefore a comparable rate.

## 6. THE SAME-POPULATION RESULT THAT IS SAFE TO QUOTE

Restricted to dart edges whose source file is in `packages/flutter/**` (present in BOTH stores, so
the wider corpus is not credited for rows that did not exist):

| | before | after | delta |
|---|---:|---:|---:|
| GAP | 29,811 | **9,917** | **−19,894 (−66.7%)** |
| resolved | 225,405 | 271,402 | +45,997 |
| internal coverage | 51.0% = 225,405/441,800 | 66.1% = 271,402/410,293 | +15.1 pts |

The corpus plan predicted 14,528 of closure (48.7%); measured is 19,894 (66.7%). The plan called its
own figure a declared LOWER bound from source inspection, and it was beaten because a wider corpus
also binds instance members the plan had written off.

## 7. REPRODUCE

    python3 validation/dart-lane/measure-store.py <store>/brain.db   # §2 four buckets
    python3 validation/dart-lane/scope-check.py                      # §3 the scope claim
    python3 validation/dart-lane/denominators.py                     # §5 both corrections + table
    python3 validation/dart-lane/same-population.py                  # §6 the honest delta
