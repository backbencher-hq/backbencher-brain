# C++ lane — final state, store inventory, and corrections to the record

Owner: the C++ lane, now sole scope. Everything below is what a successor inherits.

## THE BANKED RESULT — two corpora, and what they actually are

| corpus | store | status | resolved cpp rows | WRONG | rate |
|---|---|---|---|---:|---:|---:|
| `cpp-fmt` (`.corpus3/cpp-fmt`) | `.tmp-c-family/bb-cpp-fmt` | **`complete`** | 26,850 | 86 | **0.32%** |
| `nlohmann-scoped` (`.corpus5/nlohmann-scoped`) | `.tmp-c-family/bb-cpp-nlohmann-scoped` | **`complete`** | 70,744 | 102 | **0.14%** |

Divergence **0.18 points**, inside the 0.53-point band Go's two corpora set. Both numbers stand
separately; they are not averaged. Evidence:
[CPP-FIRST-WRONG-RATE.md](CPP-FIRST-WRONG-RATE.md), [CPP-SECOND-CORPUS.md](CPP-SECOND-CORPUS.md).

### CORRECTION 1 — the second corpus is nlohmann-scoped, NOT abseil

The campaign record and at least one lead message describe the second corpus as "abseil 0.14%".
**That is wrong and it matters**, because the two corpora were built differently:

- `.corpus5/nlohmann-scoped` is a `cp -r` of `.corpus3/cpp-nlohmann/{include,tests}`. 270 C++
  sources, 284 files parsed, store `complete`. **This produced 0.14%.**
- `.corpus5/abseil-cpp` (495 `.cc`, cloned `fec251d6`) was indexed and **never reached
  `complete`**. It was deleted and **no abseil number exists.** Anyone citing "abseil 0.14%" is
  citing a corpus that has no rate.

The 0.14% result is real; only its corpus attribution in the record is wrong.

### CORRECTION 2 — "the 1.9 MB header defeats the derive" is NOT established

I previously attributed the full-corpus `partial` to `single_include/nlohmann/json.hpp`. That
conclusion does not hold, for a reason internal to my own data: **the successful scoped store never
contained that header** (verified: 0 files matching `%single_include%`). So the scoped run is not a
controlled comparison against the full run and cannot support the claim. Two hypotheses remain
indistinguishable from where I stood:

1. the 1.9 MB header genuinely defeats the derive pass, or
2. the derive hit the documented temp-store defect (`src/storage/db.bun.ts:73-78` sets
   `temp_store=FILE`, `cache_size≈2 MB` unless `BB_SQLITE_TEMP_STORE`/`BB_SQLITE_CACHE_MB` are
   present), so a large sort spilled and stalled.

The `partial`-rescue retry with
`BB_SQLITE_TEMP_STORE=MEMORY BB_SQLITE_CACHE_MB=512` is **still owed** and must run alone, on a
quiet box. Until it does, the header-defeats-derive explanation should be treated as *unproven*,
not as a fact about the corpus.

## STORE INVENTORY — every store this lane created

| store | final state | cause |
|---|---|---|
| `bb-cpp-fmt` | **`complete`** | SURVIVES. 113/113 files. Keep. |
| `bb-cpp-nlohmann-scoped` | **`complete`** | SURVIVES. 284/284 files. Keep. |
| `bb-cpp-nlohmann` (full, `.corpus3/cpp-nlohmann`) | `partial` ×3 attempts | Never completed. Deleted. Cause **NOT established** — see Correction 2. |
| `bb-cpp-nlohmann-full` | `partial`/killed | Contended store; **two `--force` runs on it at once** (my error). Deleted. |
| `bb-cpp-abseil` | `partial` | Derive phase failed (`database is locked` while a `--post` overlapped its own `--force`). Then repeated post passes stalled in `relationship-enrichment`. Deleted. **No rate published.** |
| `bb-redis-fixed` (C) | `complete` at time of use | Deleted during scratch cleanup after the C work was committed. |
| `bb-ns` (C#) | `complete` at time of use | Deleted during scratch cleanup after the C# work was committed. |

### CORRECTION 3 — how the C/C# stores actually died

They did **not** die of a timeout or the temp-store defect. They reached `complete`, their numbers
were taken and committed, and I then deleted them as regenerable scratch. A successor must
re-index them; the corpora are intact (`.corpus2/redis` 504 `.c`; `.corpus2/newtonsoft` 951 `.cs`).

## MISTAKES I MADE IN THIS LANE — for the successor to avoid

1. **Two `--force` runs against one store.** I started a second before the first had exited and
   they fought over the DB (`database is locked`, 147,379 rows un-enriched). `quick_check` was
   `ok` by luck. **Wait for the PROCESS to exit**, not for a job to look idle.
2. **`--post` started while `--force` was still alive.** Same failure, and it is what marked the
   scoped store `partial` once before the `--force` completed `derived: full` on its own.
3. **Trusted `ps` as proof no other lane was running.** This session is in a **PID namespace** —
   `ps` showed 5 processes while `/proc/loadavg` read **14.78 on 8 cores**. The indexer's own log
   said it plainly: `watchdog deferred — the host is oversubscribed by other indexers`. Use
   `/proc/loadavg`, never `ps`, to decide whether the box is busy.
4. **Ran a large index while a top-15 lane was under a freeze.** Cost: a `SIGKILL` (exit 137) on
   one run and a starved TypeScript lane. Large C++ runs belong on a quiet box.

## METHODS A SUCCESSOR SHOULD REUSE (all committed)

| artifact | what it does |
|---|---|
| `script/xl/verify/lib-verify.mts` | the four verdicts, the receipt discipline, the row loader |
| `script/xl/verify/run-cpp.mts` | the C++ verifier: R1 internal linkage, R2 private access, R3 call position |
| `script/xl/verify/falsify-cpp.mts` | seeded-wrong + control; **the check that the checker can fail** |
| `script/m14/cpp-include-split.mjs` | the include-target oracle, with its own negative controls |

Both harnesses must be run under **`npx tsx`**, not bun — `better-sqlite3` will not load under bun.

### Facts about the C++ rules that were expensive to learn

- **`static` is three different concepts across the c family.** C: internal linkage. C#: a static
  member, callable anywhere. C++: internal linkage at namespace scope, but a `static` **member** is
  callable via its class. R1 is therefore restricted to targets with **no owner**. Applying C's
  rule indiscriminately to C++ would withdraw legitimate member calls — the same error that cost
  16,275 bindings when the C predicate was briefly applied to C#.
- **R1 is corpus-dependent, not dead.** 0 rows on `fmt` (header-centric: 44 of 48 `.cc` are tests),
  **67 of 102 wrong rows on nlohmann** (implementation-heavy). Measuring only `fmt` would have
  wrongly retired the rule.
- **R2's owner test needs the file's own declared type names**, because a `partial` type carries
  one symbol but several fragments. `real-csharp-analyzer.ts` publishes `declaredTypeNames`; the
  C++ verifier reads `brain_symbol` type declarations, which sufficed here.
- **The system-header wall is a declared limit, not a defect.** 75.1% of unresolved `#include`
  targets on `fmt` are toolchain headers (`limits.h`, `sys/stat.h`, `windows.h`). Not to be fixed.

## WHAT IS NOT CLAIMED

`OK` is **0** in both tables. The rules are refutation-only, so an unrefuted row is
`UNVERIFIABLE`, never `OK`. `contains` (5,130 rows in fmt, 5,238 in nlohmann-scoped) is out of
scope: it points at a declaration inside the source span, which a line test cannot decide.

C++ has **two** corpora and both are `complete`. That is one point above the "sample" threshold, not
a survey: a third corpus would sharpen the rate, and the open question is which corpus shape governs
the internal-linkage class.
