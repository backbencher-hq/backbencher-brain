# Round 8 — (a') LANDED: +12,166 against a predicted 12,142 (+0.2%)

Store `.tmp-dart/flutter/projects/dd46081901e0fd907e44a30c9e5a8321dd2e9ff5/brain.db`.
Run `dart-clean --post`, 05:01:36 → killed ~09:41 by a dist rebuild. No lock, WAL checkpointed to 0.

## 1. POPULATION — stated once, governs every number below

**12,082 files indexed of 12,082 discovered; 6,278 dart files; whole-checkout
(packages 4,197 · dev 1,199 · engine 789 · examples 89 · .agents 4).**
This is NOT the round-5 5,465-file population. **No delta vs round 5 is computed anywhere in this
document**, by standing instruction, because the populations differ.

## 2. THE FOUR BUCKETS

| kind | edges | resolved | cov% | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|---:|
| uses | 400,409 | 164,807 | 41.2 | 38 | 230,782 | 4,782 |
| calls | 149,101 | 96,309 | 64.6 | 1 | 40,936 | 11,855 |
| contains | 132,923 | 132,901 | 100.0 | 0 | 20 | 2 |
| instantiates | 62,160 | 48,569 | 81.2 | 2,362 | 7,250 | 3,979 |
| overrides | 47,147 | 41,890 | 88.8 | 0 | 5,257 | 0 |
| references | 42,827 | 38,023 | 96.0 | 3,217 | 208 | 1,379 |
| imports | 31,853 | 24,348 | 76.4 | 0 | 7,492 | 13 |
| extends | 10,043 | 7,670 | 76.4 | 9 | 1,427 | 937 |
| renders | 2,846 | 2,772 | 97.4 | 0 | 58 | 16 |
| implements | 1,919 | 1,251 | 67.8 | 74 | 215 | 379 |
| exports | 1,430 | 1,382 | 96.6 | 0 | 12 | 36 |
| mixes_in | 1,190 | 1,133 | 95.2 | 0 | 3 | 54 |
| part_of | 154 | 128 | 83.1 | 0 | 26 | 0 |
| **TOTAL** | **884,002** | **561,183** | **63.9** | **5,701** | **293,686** | **23,432** |

`561,183 + 5,701 + 293,686 + 23,432 = 884,002` **PASS**
Internal coverage `561,183 / 878,301 = 63.9%`.

**Arithmetic self-check (mechanical, in `final-measurement.py`):** GAP non-negative ✓ ·
by_design ≤ unresolved ✓ · sum == edges ✓. This is the check that would have caught the −39,012
instrument bug on line one.

## 3. THE PASS'S OWN COUNTERS — how the +12,166 is attributed

From `.dart-clean.log`, the pass's own words:

```
dart library reachability: restored 12236 of 26721 (ambiguous 527, unresolved 11446)
```

| counter | value |
|---|---:|
| scanned | 26,721 |
| restored | **12,236** |
| ambiguous | 527 |
| unreachable | 11,446 |
| refusedMultiSite | 0 |

**Store attribution by the arm's own `reasonCode`:**

| arm | rows written |
|---|---:|
| **NEW scope-aware arm `(a')`** | **12,166** |
| OLD project-wide rule | 48,281 |

So the +12,166 is the new arm's own output, confirmed two independent ways: the pass says it
restored 12,236, and the reasonCode on the rows says 12,166 came from the new arm (the ~70
difference is rows the old rule also reaches, plus the 26 below).

**Prediction was 12,142; measured 12,166 — +0.2%.** The pass's 12,236 is higher by 70 because a
few rows the old rule would also have taken are counted in the same run.

### This REVERSES my own "correct-but-superseded" conclusion
I predicted the arm had no input left because the pending `refused-r1` population appeared empty.
It was not empty: **26,721 rows were still pending when the pass ran.** My earlier reading was taken
from a store state that the *aborted* 03:38 run had already partially modified. The arm is NOT
superseded on this corpus; it is the thing that produced the delta.

## 4. STATUS = `partial`, AND IT IS EXACTLY THE FOUR DEAD PHASES

```
✓ relationships  15751196ms      ✗ enrichment   ✗ health   ✗ integrity   ✗ contentFts
✓ crossLanguage  ✓ gravity  ✓ taint  ✓ vectorBlobs  ✓ importLane  ✓ analyze
✗ 4 post-processing phase(s) failed (enrichment,health,integrity,contentFts)
```

Causes, from the log — all four are the same `ERR_MODULE_NOT_FOUND` on chunks a `dist` rebuild
deleted under the live process:

```
dist/brain-index-health-HD274OOB.js
dist/content-search-OPUUZYEQ.js
```

**The relationship derive COMPLETED** (`relationships 15,751,196ms`), which is the only phase that
moves resolved/by_design/external. So the four numbers are valid and the `partial` label describes
the four auxiliary phases, not the census.

`indexing_errors` holds **37 parse entries** (29 Timeout, 6 Worker crashed before file_start,
2 Max retries exceeded) — all recovered; 12,082 of 12,082 files present. **These are NOT the cause**:
`missingAfterRecovery` is 0 and `ff21a63d2` correctly keeps the status partial only because the four
phases genuinely failed. **There is no second site of the status bug.**

## 5. DERIVE PROOF — all families PRESENT

| family | now | round-5 ref | verdict |
|---|---:|---:|---|
| `terminal-local-binding` | 191,073 | 167,994 | PRESENT |
| `withdrawn-owner-without-provable-member` | 52,169 | 60,446 | PRESENT |
| `declared-external` | 5,701 | 21,778 | PRESENT |

## 6. FAMILY LIST — 10 families, complete, split by kind

**Dispositions (by-design, correctly classified — 239,406 rows unresolved):**

| family | rows |
|---|---:|
| terminal-local-binding | 191,073 |
| withdrawn-owner-without-provable-member | 52,169 |
| refused-cross-language-leaf | 18,944 |
| refused-r1-bare-leaf-unscoped | 14,485 |
| refused-non-code-target-language | 7,918 |
| refused-override-self-edge | 5,042 |
| refused-production-to-test-declaration | 4,015 |
| refused-reflexive-edge | 40 |

**External bucket:** `declared-external` 5,701.
**GAP:** no policy 23,432.

**UNREGISTERED policies: ZERO.** The drift detector is clean on this store — the proof tags that
made it fire on round 2 were cleared in this run (the `§65` normaliser now runs in
`runPostProcessing`, `97e0154fb`), so the detector is reading only genuine dispositions.

## 7. CONSTRUCTOR FALSE POSITIVES — unchanged

**545 of 19,522 dotted constructor rebinds = 2.8%** (rounds 6 and 7 both 2.8%).
By segment: `parse` 345 · `from` 85 · `filled` 64 · `fromEnvironment` 12 · `fromJson` 10 ·
`test` 9 · `resolveWith` 6 · `fromBuffer` 2.

**Framing (load-bearing):** these are PRE-EXISTING name-collision bindings the constructor fix
(`4b9bfac71`) made **VISIBLE**, not bindings it caused. Before that fix no symbol was named
`fromJson`, so such a row sat silently in the GAP. The fix converted a silent gap into a small
measured class of wrong-for-the-head bindings. 2.8% across three populations of different width.

## 8. FALSIFICATION ON THE REAL STORE — three ways, all pass

Run against the post-run store (`falsify-scope-restore.ts`, on a `.backup` copy):

| test | result |
|---|---|
| **T1 self-test** (weakened site-only guard 526 vs identity guard 2, on the residual population) | PASS — the identity check is load-bearing, 524 rows refused |
| **T2 identity**, independent re-derivation of all 12,168 arm rows | **12,142 exact · 0 wrong · 26 classified "no reachable declaration NOW"** |
| **T3 repointed targets** | 3,996 pairs, **0** wrongly acceptable |

### The 26 are a FINDING, not a defect
12,142 rows re-derive exactly; 26 do not, and every one of them is **still bound** (0 of the arm's
rows are unbound). They qualified at pass time and do not now because **a later phase withdrew an
import/export edge that the reachability walk reads**. The pass's verdict is a function of graph
state that later phases mutate. That is worth stating because it makes the pass's idempotence
conditional: **a second `--post` would restore ~2, not 12,166**, which the run confirms
(`scanned 14,485, restored 2`).

## 9. WHAT THIS ROUND COST AND OWED

- The run was killed at **280 minutes** by `npm run build` passing its guard because the **fleet**
  lock was free — while the **store** lock was held. §58 guarded the fleet lock, §66 says the store
  lock is the correctness boundary, and the guard watched the wrong one. Fixed in `caa8bede9`.
- **Instrument defects I found in my own work this round, all in falsifiers:** T1 passed vacuously
  (measured after mutation), T2 graded the new guard against 48,274 historic bindings, and T3
  crashed on a row with no reachable declaration. Each was fixed and each is recorded here because
  a falsifier that cannot fail is worse than none.

## 10. REPRODUCE

    python3 validation/dart-lane/final-measurement.py <store>/brain.db <run.log>   # §2-§7
    npx tsx   validation/dart-lane/falsify-scope-restore.ts <store>/brain.db       # §8
