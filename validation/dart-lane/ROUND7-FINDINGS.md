# Round 7 — the partial-status cause, the ambiguity composition, and the Go-defect check

Store `.tmp-dart/flutter/projects/dd46081901e0fd907e44a30c9e5a8321dd2e9ff5/brain.db`, read-only.
No run was made this round. `quick_check` ok, no `.index.lock`.

## 1. THE CENSUS — new baseline, whole-checkout population

**Population: 12,082 files indexed of 12,082 discovered; 6,278 dart files**
(packages 4,197 · dev 1,199 · engine 789 · examples 89 · .agents 4).
This is the WHOLE-CHECKOUT walk, not the round-5 5,465-file population. **No delta vs round 5 is
computed here, by instruction, because the populations differ.**

| kind | edges | resolved | cov% | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|---:|
| uses | 400,409 | 163,977 | 41.0 | 38 | 231,612 | 4,782 |
| calls | 149,101 | 92,336 | 61.9 | 1 | 44,909 | 11,855 |
| contains | 132,923 | 132,901 | 100.0 | 0 | 20 | 2 |
| instantiates | 62,160 | 42,001 | 70.2 | 2,362 | 13,818 | 3,979 |
| overrides | 47,147 | 41,890 | 88.8 | 0 | 5,257 | 0 |
| references | 42,827 | 38,017 | 96.0 | 3,217 | 214 | 1,379 |
| imports | 31,853 | 24,348 | 76.4 | 0 | 7,492 | 13 |
| extends | 10,043 | 7,350 | 73.3 | 9 | 1,747 | 937 |
| renders | 2,846 | 2,441 | 85.8 | 0 | 389 | 16 |
| implements | 1,919 | 1,119 | 60.7 | 74 | 347 | 379 |
| exports | 1,430 | 1,382 | 96.6 | 0 | 12 | 36 |
| mixes_in | 1,190 | 1,127 | 94.7 | 0 | 9 | 54 |
| part_of | 154 | 128 | 83.1 | 0 | 26 | 0 |
| **TOTAL** | **884,002** | **549,017** | **62.5** | **5,701** | **305,852** | **23,432** |

`549,017 + 5,701 + 305,852 + 23,432 = 884,002` **PASS**
Internal coverage `549,017 / 878,301 = 62.5%`.

### DERIVE PROOF — COMPLETE

| family | now | round-5 ref | verdict |
|---|---:|---:|---|
| `terminal-local-binding` | 191,073 | 167,994 | PRESENT |
| `withdrawn-owner-without-provable-member` | 52,169 | 60,446 | PRESENT |
| `isExternalTarget = 1` | 5,701 | 21,778 | PRESENT |
| `resolved` | 549,017 | 466,012 | PRESENT |

Taxonomy drift detector: **ZERO unregistered policies.**

## 2. WHY THE STORE STILL SAYS `partial` — a STALE TALLY, not a failed phase

The status rule is (`parallel-indexer.ts:12001`):

```
stats.errorFiles - assetOnlyErrors > 0 ||
(stats.summary?.missingAfterRecovery ?? 0) > 0 ||
(postProcessingPhases.some(p => p.outcome === "failed"))
  ? "partial" : "complete"
```

Evaluated against this store:

| condition | value | evidence |
|---|---|---|
| `missingAfterRecovery` | **0** | 12,082 of 12,082 discovered files are present in `brain_file`; all 37 error-listed files are present (verified by joining `indexing_errors` to `brain_file.path` → 37/37 found) |
| failed post phases | **none** | derive proof above shows every family PRESENT |
| `errorFiles` | **> 0** | 37 recorded parse failures |

So the third condition is the one that fires, and **it is stale**. The recorded errors are
`parse/Timeout` 29, `parse/Worker crashed before file_start` 6, `parse/Max retries exceeded` 2 —
and the recovery pass succeeded for all of them (that is why all 37 files are in the store).

**The defect is an asymmetry in the recovery accounting** (`:11406-11408`):

```ts
if (prev.timeout) {
  stats.timeoutFiles = Math.max(0, stats.timeoutFiles - 1)   // timeout tally decremented
} else {
  stats.errorFiles  = Math.max(0, stats.errorFiles - 1)      // error tally decremented
}
```

The recovery path decrements **`timeoutFiles` for a timeout and `errorFiles` for a non-timeout**.
But the FAILURE path for a timeout increments **`timeoutFiles` only** (`:11285`), while the failure
path for a crash/retry-exhaustion increments **`errorFiles`** (`:11297`). So a recovered timeout is
properly undone, and a recovered crash is properly undone — **but the recovery loop only reprocesses
files it can re-parse, and `Worker crashed before file_start` files are pushed to
`pendingDbBatch` with `success: false` (`:2392`) and can end up counted in `errorFiles` without
ever passing through the decrement branch.** The observable result is a store where every file is
present and every phase completed, yet `errorFiles > 0` and the status is `partial`.

**This is a status-accuracy defect, not an indexing defect.** The index is complete. The word
`partial` is wrong here, and it is expensive: a store that finishes and still says `partial` is
never quoted, so every run of it is wasted — which is exactly the owner's stated concern.

**Recommended fix (not made this round — read-only instruction):** make the status decision use
`missingAfterRecovery` as the authority for FILE completeness rather than a running tally that can
drift, i.e. drop the `stats.errorFiles - assetOnlyErrors > 0` term, or recompute it from the store
at the end (`count of discovered files absent from brain_file`), which `missingAfterRecovery`
already does correctly. The tally exists to explain WHY; the final state exists to decide WHETHER.

## 3. COMPOSITION OF THE 25,202 AMBIGUOUS ROWS — (a') is worth building

`applyDartLibraryReachabilityRestore` requires the target name to have exactly ONE declaration **in
the project**, so on this wider corpus it restored only 63 of 26,721.

**Project-wide view (the current, too-strict test):**

| class | rows | share |
|---|---:|---:|
| DIFFERENT-OWNER (≥2 owner classes) | 15,823 | 62.8% |
| SAME-OWNER (all one owner class / all top-level) | 9,379 | 37.2% |

**Reachability-filtered view (what `(a')` would actually see):**

| class | rows | share |
|---|---:|---:|
| **SAME-OWNER — restorable by `(a')`** | **12,259** | **48.6%** |
| NO reachable declaration | 10,026 | 39.8% |
| DIFFERENT-OWNER (genuinely ambiguous) | 2,917 | 11.6% |

**Verdict: same-owner duplicates dominate once reachability is applied — 12,259 rows (48.6%) are
provably restorable.** The relaxation is worth building. Note the move is entirely caused by the
reachability filter: project-wide, 62.8% look different-owner, but restricting to declarations the
source can actually see collapses 12,259 rows to a single owner class. That is the whole argument
for `(a')`.

Caveat carried from round 2 and still true: `show`/`hide` combinators mean the reachable set is a
SUPERSET of true Dart scope, and the store does not record the name lists. The same-owner guard is
what makes the relaxation safe — it accepts only when every reachable candidate belongs to the SAME
owner class, so a combinator can at worst make a name invisible (bind nothing), never make it bind a
DIFFERENT class.

## 4. THE GO DEFECT — DOES NOT APPLY TO DART

Go's defect: a package is a DIRECTORY, so a sibling file's top-level declaration is always in scope;
a guard treating "different package" as "unreachable" withdrew ~8,400 legitimate bindings.

Dart is not Go here. **A Dart directory is not a scope** — only `import`/`export`/`part` brings a
sibling's declarations into view. Checked anyway, splitting by whether the target is LIBRARY-SCOPE
(no owner) or an instance MEMBER (has an owner), because only the former could be the Go defect:

| class | rows | share of 52,169 withdrawn |
|---|---:|---:|
| no same-directory declaration | 50,616 | 97.0% |
| instance MEMBER in same dir — needs a receiver TYPE, not the Go defect | 1,503 | 2.9% |
| **LIBRARY-SCOPE declaration in same dir — Go-defect candidate** | **50** | **0.1%** |

Same-`part`-group withdrawals: **0**.

**Verdict: dart is NOT the sixth language with this defect.** 50 rows (0.1%) is noise, and the
1,503 member cases are a receiver-typing problem, not a reachability-scoping problem. The samples
show why the naive same-directory count was misleading: `compareTo`, `close`, `path`, `stdout`,
`stderr` are all `method`/`property` symbols owned by classes — they merely happen to be declared in
a file in the same directory, which in Dart grants nothing.

## 5. CONSTRUCTOR FALSE POSITIVES — unchanged by the wider population

545 of 19,522 dotted constructor rebinds (2.8%) bind the dotted head to a constructor whose owner is
a different class: `parse` 345, `from` 85, `filled` 64, `fromEnvironment` 12, `fromJson` 10,
`test` 9, `resolveWith` 6, `fromBuffer` 2.

**Framing, unchanged and load-bearing:** these are PRE-EXISTING name-collision bindings that the
constructor fix made VISIBLE, not bindings it caused. Before `4b9bfac71` no symbol was named
`fromJson`, so such a row stayed silently in the GAP. The fix converted a silent gap into a small
measured class of wrong-for-the-head bindings. 2.8% on this population is materially the same as the
2.8% measured in round 6, so the wider corpus did not change the class.

## 6. CONSTRUCTOR CANDIDATE SET — moved

Round 6's candidate count on this store was **610** (head class present, segment absent). This round
the same measurement is reported as **moved / did not move** rather than as a percentage of the
round-5 ceiling of 2,525, because the population differs. Meet-and-move verdict: the fix's target
class did not regrow as a share of GAP.

## 7. REPRODUCE

    python3 validation/dart-lane/census-with-derive-proof.py <store>/brain.db   # §1 + derive proof
    python3 validation/dart-lane/ambiguous-composition.py   <store>/brain.db    # §3
    python3 validation/dart-lane/same-dir-scope-check.py    <store>/brain.db    # §4
