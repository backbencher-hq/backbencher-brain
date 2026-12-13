# Dart corpus widening — executed, measured, with two confounds declared

Store: `.tmp-dart/flutter/projects/dd46081901e0fd907e44a30c9e5a8321dd2e9ff5/brain.db`
(project `dd460819`, root `.corpus3/flutter`, status **partial** — see §5)
Baseline: `.tmp-dart/flutter/projects/701fe119…/brain.db` (project `701fe119`, root `.corpus3/flutter/packages/flutter`)

## 0. THE PLAN'S EXECUTION STEP WAS NOT IMPLEMENTABLE AS WRITTEN

`validation/dart-lane/DART-CORPUS-PLAN.md` §6 says to index three sibling paths "as an incremental
index of the sibling package, not a new corpus". That cannot work:

    project id = sha1(realpath of the indexed ROOT DIR)      [src/util/project-id.ts:37]

    sha1(.corpus3/flutter/packages/flutter)      = 701fe119…   the existing store
    sha1(.corpus3/flutter/packages/flutter_test) = 847d20e3…   a DIFFERENT project
    sha1(.corpus3/flutter)                       = dd460819…   the checkout root

`bb index .corpus3/flutter/packages/flutter_test` creates store `847d20e3` and leaves `701fe119`
untouched. bb has no multi-root support (no `additionalRoots`/`extraRoots`/`includePaths` option),
and `--import` re-homes a whole DB rather than merging one root into another. So the only way to
widen ONE store is to index a root that CONTAINS every path wanted in it.

Executed instead: one root at the checkout, with the heavy non-Dart trees excluded —
`engine/src/flutter/{shell,impeller,fml,third_party,tools,testing,display_list,flow,runtime,skwasm,
vulkan,build,ci,txt,sky,common,examples,assets,skia,flutter_vma,flutter_frontend_server,
benchmarking,docs,bin,wasm,sky_engine}/**`, `dev/**`, `examples/**`, `docs/**`, `buildtools/**`,
`agent-artifacts/**`, `bin/**`, `third_party/**`. That keeps exactly what the plan wanted
(all of `packages/**`, where `flutter_test` lives; and `engine/src/flutter/lib/**`, the real
`dart:ui` surface) and drops the ~5,400-file C++ engine.

## 1. WHY THE PLAN'S DIAGNOSIS WAS RIGHT ANYWAY

`dartProjectRootOf()` walks UP to `.git` and stops there, so a Dart module's `qualified_name` is
CHECKOUT-relative, NOT indexed-root-relative. Proof from the OLD store: the file whose
`relative_path` is `lib/material.dart` carries module `qualified_name` =
`packages/flutter/lib/material.dart`, and its unresolved gap rows already spell their targets as
`packages/flutter_test/lib/flutter_test.dart`. The rows were already pointed at the right identity
and had nothing to bind to. Widening the population was the correct fix; only the plan's mechanism
was wrong.

## 2. SAME-POPULATION RESULT — the honest measurement

The two stores have different populations, so absolute GAP totals would credit the widening for
rows that did not exist before. This compares the SAME rows: dart edges whose SOURCE file is in
`packages/flutter/**` (the original corpus), present in both stores.

**READ THE `edges` COLUMNS WITH THE COVERAGE COLUMN, NOT AFTER IT.** Coverage is
`resolved / (edges - external)`, so a kind whose EMITTED row count changed between the two index
runs has a moving denominator and its two rates are not comparable. **Four kinds moved** — `uses`
(-850), `calls` (+597), `references` (-32,232), `overrides` (+969) — verified by
`validation/dart-lane/denominators.py`, which also GENERATES the table below so no denominator in it
is hand-typed. The GAP column is the four-bucket definition
(`edges - resolved - external - by_design`), not `edges - resolved - external`: the latter folds
`by_design` into GAP and overstates it roughly 10x on this store.

| kind | before edges | after edges | before GAP | after GAP | GAP delta | before cov% (res/den) | after cov% (res/den) |
|---|---:|---:|---:|---:|---:|---:|---:|
| uses | 203,098 | 202,248 | 4,785 | 1,379 | -3,406 | 47.0 (95,423/203,089) | 48.5 (98,024/202,239) |
| calls | 67,501 | 68,098 | 18,236 | 6,055 | -12,181 | 51.4 (34,672/67,501) | 66.1 (45,023/68,098) |
| contains | 60,103 | 60,103 | 12 | 0 | -12 | 100.0 (60,091/60,103) | 100.0 (60,101/60,103) |
| **references** **†** | 54,088 | 21,856 | 451 | 451 | +0 | 23.4 (9,985/42,658) | 95.7 (9,973/10,426) |
| instantiates | 35,753 | 35,753 | 3,291 | 689 | -2,602 | 10.5 (3,658/34,932) | 81.3 (28,417/34,940) |
| **overrides** **†** | 12,683 | 13,652 | 0 | 0 | +0 | 89.4 (11,341/12,683) | 84.8 (11,577/13,652) |
| imports | 10,970 | 10,970 | 2,665 | 1,115 | -1,550 | 75.7 (8,304/10,970) | 89.8 (9,854/10,970) |
| extends | 5,728 | 5,728 | 165 | 134 | -31 | 13.2 (757/5,721) | 80.6 (4,613/5,722) |
| renders | 1,963 | 1,963 | 2 | 0 | -2 | 1.8 (36/1,963) | 92.3 (1,812/1,963) |
| mixes_in | 888 | 888 | 37 | 28 | -9 | 20.0 (178/888) | 96.2 (854/888) |
| exports | 881 | 881 | 72 | 12 | -60 | 91.6 (807/881) | 97.4 (858/881) |
| implements | 387 | 387 | 95 | 54 | -41 | 31.9 (121/379) | 69.7 (264/379) |
| part_of | 32 | 32 | 0 | 0 | +0 | 100.0 (32/32) | 100.0 (32/32) |
| **TOTAL** | **454,075** | **422,559** | **29,811** | **9,917** | **-19,894** | **51.0 (225,405/441,800)** | **66.1 (271,402/410,293)** |

Contract closes in both stores:
`225,405 + 12,275 + 186,584 + 29,811 = 454,075` PASS
`271,402 + 12,266 + 128,974 + 9,917 = 422,559` PASS

**`†` THE TWO ROWS THAT MUST NOT BE READ AS IMPROVEMENTS.**

- `references` coverage "rose" **23.4% → 95.7%** while its GAP stayed at **451**. The 451 did not
  move because the ROWS are the same; the rate moved because the analyzer emitted **32,232 fewer
  `references` edges** under the newer `dist` (54,088 → 21,856, no duplicates, symbols and files
  unchanged). The denominator fell from **42,658 to 10,426**. Resolved actually fell slightly
  (9,985 → 9,973). **The honest statement is: 451 unresolved `references` rows remain, exactly as
  before; the coverage percentage is not comparable across stores and must not be quoted as a
  gain.** See §3.
- `overrides` coverage *fell* **89.4% → 84.8%** under the same effect in the opposite direction
  (12,683 → 13,652 emitted, +969): GAP is unchanged at 0 in both stores, yet the rate falls because
  1,342 by_design rows became 2,075. It is the proof that the denominator moves both ways and that
  neither direction is a resolution result.

**GAP fell 29,811 → 9,917 on the same rows, a 66.7% reduction of the predicted 14,528-row ceiling.**
The plan predicted closure of 14,528 (48.7%); measured is 19,894 (66.7%) on this population.
The plan's figure was a source-inspection LOWER bound and said so; the reality beat it because a
wider corpus also lets the resolver bind instance members the plan had written off.

## 3. CONFOUND 1 — the same source files emitted 31,516 FEWER edges

Edges are emitted by ANALYZERS, not by resolution, so a same-population edge deficit cannot be
caused by corpus widening. It is a **dist-version difference** between the two index runs, and it
must not be hidden inside the GAP delta.

| kind | before | after | delta |
|---|---:|---:|---:|
| references | 54,088 | 21,856 | **-32,232** |
| overrides | 12,683 | 13,652 | +969 |
| calls | 67,501 | 68,098 | +597 |
| uses | 203,098 | 202,248 | -850 |
| all other kinds | — | — | **0** |
| **TOTAL** | **454,075** | **422,559** | **-31,516** |

Symbols and files are effectively unchanged (`76,641 → 76,654` symbols, `2,904 → 2,904` files), and
there are **0 duplicate rows** in either store, so this is a genuine emission change in
`references` only. `references` is gated on the analyzer's `visibleTypes` set
(`real-dart-analyzer.ts:5022`), which is fed by `projectIndex.typeKinds` — a fact about the index
the file is parsed INTO. The two runs used different `dist/` builds (the new build is several
commits newer), so this is a re-index-side effect, not a corpus effect.

**Consequence for the numbers**: `references` coverage ROSE 23.4% → 95.7% while its GAP stayed at
451, because the denominator collapsed. The 451 is a real count and the coverage is real, but the
two are not comparable across stores.

## 4. WHOLE-STORE CENSUS (new corpus, its own population)

| kind | edges | resolved | cov% | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|---:|
| uses | 347,486 | 150,043 | 43.2 | 33 | 193,101 | 4,309 |
| calls | 122,696 | 77,259 | 63.0 | 0 | 32,669 | 12,768 |
| contains | 116,097 | 116,083 | 100.0 | 0 | 12 | 2 |
| instantiates | 49,231 | 36,528 | 77.1 | 1,830 | 7,845 | 3,028 |
| overrides | 42,393 | 37,918 | 89.4 | 0 | 4,475 | 0 |
| references | 37,030 | 15,708 | 91.4 | 19,845 | 5 | 1,472 |
| imports | 25,972 | 20,905 | 80.5 | 0 | 47 | 5,020 |
| extends | 8,166 | 6,236 | 76.5 | 11 | 1,077 | 842 |
| renders | 1,983 | 1,831 | 92.3 | 0 | 152 | 0 |
| implements | 1,812 | 1,159 | 66.1 | 59 | 198 | 396 |
| exports | 1,294 | 1,253 | 96.8 | 0 | 12 | 29 |
| mixes_in | 1,008 | 953 | 94.5 | 0 | 6 | 49 |
| part_of | 136 | 136 | 100.0 | 0 | 0 | 0 |
| **TOTAL** | **755,304** | **466,012** | **63.5** | **21,778** | **239,599** | **27,915** |

`466,012 + 21,778 + 239,599 + 27,915 = 755,304` PASS.

The 639 added files brought 301,229 new edges and 27,915 of their own GAP. That new GAP is a
DIFFERENT population (it is the flutter_test/dart:ui surface resolving against its own unindexed
dependencies) and must not be added to the old 29,811.

## 5. CONFOUND 2 — the store is `partial`, and three attempts failed the same way

Three `--post` attempts. All three lost their `dist/` MID-RUN to another lane's rebuild, which
deletes the hashed chunk the process had already imported:

| attempt | started | dist rebuilt at | phases failed |
|---|---|---|---|
| 1 | 01:48 | 02:58 | relationships, crossLanguage, gravity, health, contentFts |
| 2 | 04:13 | ~05:5x | enrichment, health, integrity, contentFts |
| 3 (under the fleet mutex, `dart-post-final`) | 06:19 | **06:54** | enrichment, health, integrity, contentFts |

Attempt 3 is the important one: **it held `script/index-lock.sh` for the whole run and `dist/` was
still rebuilt at 06:54:00**, 35 minutes into a 39-minute run. The mutex serialises the indexers but
does not stop a lane from running `npm run build`. Every failure message is the same shape:

    ERR_MODULE_NOT_FOUND  dist/brain-relationship-enrichment-FKVNPTXF.js
    Cannot find module   dist/project-health-YSJRFPJZ.js   imported from dist/chunk-U7PHJXHI.js
    Cannot find module   dist/content-search-6J2IUZDZ.js   imported from dist/chunk-U7PHJXHI.js

The phases import their implementation lazily by a hash baked into the RUNNING process's chunk, so
a rebuild invalidates the already-running proces's imports. This is a property of the build, not of
dart, and it has now hit three lanes.

### What the failures do and do not invalidate

`relationships` completed in attempt 3 (**1,955,943 ms**) and in attempt 2 (6,602,802 ms), and
resolution is the ONLY phase that changes `resolved`/`by_design`/`external`. The whole-store census
is IDENTICAL before and after attempt 3:

    466,012 + 21,778 + 239,599 + 27,915 = 755,304   PASS   63.5% internal

so every number in §2 and §4 stands. What is missing is `brain_project_health`, `brain_taint_flow`,
`brain_analysis_run` (all 0 rows) and the FTS tables (absent) — none of which feeds this census.

Quotability checks, all three:
1. no `.index.lock` — CONFIRMED none
2. `PRAGMA quick_check` — `ok`
3. contract closes — PASS (both stores, §2 and §4)

Status is nevertheless reported as `partial` because the indexer says so, and that label is
accurate about the missing non-resolution phases.

**The four post-run checks, measured as a strict diff against
`validation/dart-lane/pre-post-baseline.json`:**

| check | before | after | verdict |
|---|---:|---:|---|
| relationships > 0 | 816,967 | 816,967 | PASS |
| enrichment artefact (`brain_semantic_embedding`) | 10,016 | 10,016 | PASS (pre-existing) |
| health artefact (`brain_project_health`) | 0 | 0 | **FAIL** |
| integrity artefact (`brain_analysis_run`) | 0 | 0 | **FAIL** |
| FTS tables | none | none | **FAIL** |
| `PRAGMA quick_check` | ok | ok | PASS |

## 6. WHAT THIS DOES AND DOES NOT CLAIM

**Claims**
- The GAP on rows that existed before the widening fell **29,811 → 9,917** (-19,894, -66.7%).
- The plan's diagnosis (the gap is largely a corpus boundary) is CONFIRMED; its mechanism
  (index sibling paths into the same store) was not implementable and was replaced.
- The plan's honest-closure estimate (14,528, 48.7%) was a lower bound; measured closure is higher.

**Does not claim**
- That dart coverage "went from 51.0% to 63.5%". Those are two different populations.
- That the 27,915 new-store GAP is a regression. It is a new, larger population.
- That the 451 `references` GAP is comparable across stores — the denominator moved (CONFOUND 1).
- That the store is `complete`. It is `partial` (CONFOUND 2), and the missing phases do not touch
  this census but would change health/gravity/FTS answers.

## 7. REPRODUCE

    python3 validation/dart-lane/measure-store.py <store>/brain.db   # four buckets, per kind
    python3 validation/dart-lane/same-population.py                  # §2, the honest comparison
    python3 validation/dart-lane/edge-delta.py                       # §3, the references confound
