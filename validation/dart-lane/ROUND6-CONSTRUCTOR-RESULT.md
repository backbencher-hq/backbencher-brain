# Round 6 — constructor fix landed, but the run died mid-post: what is and is not quotable

Store `.tmp-dart/flutter/projects/dd46081901e0fd907e44a30c9e5a8321dd2e9ff5/brain.db`
Run: `--force` under `dart-ctor`, 13:47:51 → died ~15:26 during post-processing.

## 0. VERDICT UP FRONT

**The constructor fix WORKS and is falsified at file level.** The whole-population census from this
run is **NOT QUOTABLE**, because the run died before the by-design passes wrote, and because the
command carried no `--exclude`. Both confounds are measured below.

## 1. THE FIX WORKS — 22 → 2,031 named constructors

| | before | after |
|---|---:|---:|
| constructors | 9,496 | 14,942 |
| named (`name <> 'constructor'`) | **22** (0.2%) | **2,031** (13.6%) |

The remaining `constructor`-named majority is expected: most constructors ARE unnamed in Dart.
Top named segments: `_` 416 (private constructors — legitimate, e.g. `Command._`), `fromJson` 73,
`deserialize` 36, `test` 36, `empty` 16.

## 2. FALSIFIER F1/F2/F3 — the three-fact file-level test

| fact | result | denominator |
|---|---|---:|
| F1 target symbol is a `constructor` | **100.0%** | 19,525 / 19,525 |
| F2 target owner == the dotted head | **97.2%** | 18,979 / 19,525 |
| F3 target lives in `ui/geometry.dart` | 5.1% | 999 / 19,525 |

**F3 at 5.1% is the right number and NOT a failure.** F3 is a geometry-specific check; only
geometry-declared constructors can live there. The global rate is meaningless — the meaningful F3
statement is the specific one below.

### The named case, file-verified

| target | qualified_name | owner | file | rows |
|---|---|---|---:|---:|
| `Radius.circular` | `Radius.circular` | `Radius` | `engine/src/flutter/lib/ui/geometry.dart` | **268** |
| `Radius.circular` | `Radius.circular` | `Radius` | `engine/src/flutter/lib/web_ui/lib/geometry.dart` | 2 |

**268 of 270 `Radius.circular` rows land on the constructor declared on class `Radius` in
`engine/src/flutter/lib/ui/geometry.dart`** — the exact symbol, the exact file, not "a symbol". This
is what the owner asked to be falsified and it passes.

## 3. THE 546 FALSE POSITIVES — real, and named

546 of 19,525 rebinds (2.8%) bind the dotted head to a constructor whose **owner is a different
class**. Composition:

| segment | rows | shape |
|---|---:|---|
| `parse` | 345 | `X.parse` bound to a `parse` constructor owned by a different class in the same import trunk |
| `from` | 85 | `X.from` |
| `filled` | 64 | `List.filled` bound to `BitField.filled` |
| `fromEnvironment` | 12 | |
| `fromJson` | 10 | `X.fromJson` bound to `Timeline.fromJson` |
| `test`, `resolveWith`, `rotationZ` | 9, 6, 2 | |

Example: `DartDevelopmentServiceException.fromJson` → `Timeline.fromJson` in
`packages/flutter_driver/lib/src/driver/timeline.dart`. The head names no declaration, and the name
resolver then picked a same-named constructor from anywhere. **These are pre-existing name-collision
bindings that the constructor fix made VISIBLE rather than caused** — before the fix no symbol was
named `fromJson`, so these rows simply stayed in the GAP. The fix converted a silent gap into a
small measurable false-positive class, which is strictly better but must be stated.

## 4. WHY THE CENSUS IS NOT QUOTABLE — two confounds, both measured

### Confound A — no `--exclude`, so 12,082 files instead of 5,465
The command I was given had no `--exclude` flag, so the whole checkout was indexed:

| tree | files |
|---|---:|
| engine | 4,873 |
| packages | 4,490 |
| dev | 2,139 |
| other | 290 |
| examples | 290 |
| **total** | **12,082** |

The comparable population from round 5 was 5,465 files. **884,002 edges in this store vs 755,304 in
round 5 are different populations and must never be compared.**

### Confound B — the run died mid-post, so by-design families are MISSING
Resolution clearly ran (bindingBasis: `r1-qualified-name` 296,090 · `i13-ranked` 167,228 ·
`r2-bare-name` 59,428 · `r2-bare-name-same-file` 51,511 · `owner-member` 48,843). But the by-design
passes never wrote:

| artefact | round 5 | this run |
|---|---:|---:|
| `terminal-local-binding` | 167,994 | **0** |
| `isExternalTarget = 1` | 21,778 | **6,038** |
| `status` | partial | partial |

So the raw census reads `611,627 + 0 + 52,169 + 220,206 = 884,002 PASS` — and the contract closes
perfectly while **220,206 GAP is almost entirely un-run by-design passes**, not real gap. A
contract that closes is not evidence of correctness when a phase did not run. That is the lesson of
this run and it is exactly the arithmetic-flatters-you trap this lane has caught before.

## 5. THE CONSTRUCTOR-CANDIDATE SET — the number the fix is held to

| | round 5 | this run |
|---|---:|---:|
| head class present, segment absent (candidate) | **2,525** | **610** |
| share of GAP | 11.0% | 0.3% |

The candidate set fell 2,525 → 610, so the fix closed ~1,915 of the reachable rows. **Do not read
610 as the residual to chase**: the denominator changed (Confound A) and the by-design passes did
not run (Confound B), so this figure is directional, not a quota.

## 6. TAXONOMY DRIFT DETECTOR

Must read ZERO and does: after registering `by-design-import-names-a-library-wildcard`
(`3bcd7f404`), `unregisteredPolicySql()` returns no rows in this store. Policies present here
(`withdrawn-owner-without-provable-member` 60,446, `withdrawn-unproven-receiver` 279,
`declared-external` 67, `refused-macro-not-in-included-header` 1) are all classified.

## 7. THE EMBEDDING WARN IS INTENTIONAL

`[WARN] background semantic embedding failed {"error":"embedding provider returned no vectors"}`
appears in the log because `BB_EMBEDDING_DISABLED=1` was set deliberately for this run. It does not
affect the census (no census bucket reads embeddings) and it is expected. It is stated here so a
later reader does not read an unexplained WARN beside a certified number.

## 8. STATE / SAFETY

- store `quick_check`: **ok**
- stale per-store `.index.lock` (pid 21, dead) removed after verifying the pid was gone
- fleet lock: never forced; read `s2-batch` then `s2-scala5` — other lanes, not mine, to clear
- backup `.tmp-dart-backup/dd460819-pre-ctor.db` (3,074,502,656 bytes) intact and never needed
- my job handle was lost to a session interruption; liveness was established from WAL `stat` only
  (writes stopped at 16:20, 12 minutes of silence, no store reads)

## 9. WHAT IS NEEDED NEXT

One clean run with (a) `--exclude` matching round 5 so the population is comparable, and (b) enough
time to complete the by-design passes. The constructor fix itself needs no further work: it is
falsified at file level and its candidate set collapsed by ~76%.
