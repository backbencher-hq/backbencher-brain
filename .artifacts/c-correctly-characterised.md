# Is C's wall correctly characterised? NO — 16.7% of the population is not C

**Question set by the lead:** C has ~239,500 non-resolved edges and 0 same-file defects in a
6,001-wall sample. Are those edges correctly characterised, or are some claims C should be making?

**Answer: the characterisation is wrong, but not in the way the question expected. C is not
failing to state claims. C is being asked about files that are not C.**

---

## 1. The population is 83.3% C

Content-routed (`detectLanguageFromPath(path, content)`), the whole admitted set:

| routed language | files | share |
| --- | --- | --- |
| c | 16,789 | **83.3%** |
| cpp | 3,095 | **15.4%** |
| objective-c | 259 | 1.3% |
| **total admitted** | **20,143** | |

Run twice, byte-identical. Population: every git-tracked `.c`/`.h` under the corpus root, ≤1 MiB —
the gate's own admission rule.

## 2. 36.1% of the walls are in files that are not C

Same 2,000-file stride as the wall split, walls routed by content:

| kind | walls in C | walls in C++ | walls in ObjC |
| --- | --- | --- | --- |
| calls | 2,051 | 598 | 0 |
| references | 709 | 1,135 | 25 |
| uses | 778 | 31 | 0 |
| part_of | 207 | 155 | 19 |
| imports | 89 | 110 | 25 |
| extends | 0 | 35 | 28 |
| overrides | 0 | 3 | 1 |
| implements | 0 | 0 | 1 |
| **total** | **3,834 (63.9%)** | **2,067 (34.4%)** | **99 (1.6%)** |

`references` is the extreme case: **1,135 of its 1,869 walls (60.7%) are in C++ files.**

## 3. The cause is a supplied-but-unused parameter (lead's R133)

    src/ast/pool-worker.ts:1597
      const language = detectLanguageFromPath(filePath) ?? "unknown"

`detectLanguageFromPath(filePath, content?)` uses CONTENT to disambiguate `.h`
(`language-detection.ts:376`). `parseFile` does not pass it, so the sniffer is dead in the parse
path and **every `.h` routes to C**. Measured consequence on three headers:

    $ bun run .artifacts/probe-lang.mts
    cpp           assembler_x64.h
    c             cholmod.h
    cpp           snappy.h

`parseFile` answers `cpp` for the first and third *when a caller passes content* — which is what
this lane's instruments do — but the gate's own parse path passes none.

## 4. What this does and does not say

**It does NOT say the C analyzer is broken.** The defect split measured 0 same-file defects in
6,001 walls: where C is asked about C, it resolves or states what it should hit, and the residual
is the per-file model.

**It DOES say the published rate is measured over the wrong population.** "70.8% of 20,824" is a
rate whose denominator is 16.7% not-C. That is the R123 shape — a number true of its population
and quoted as a fact about the language.

**And it explains two earlier anomalies rather than leaving them as curiosities:**

- The first defect-split run reported 42 `calls` and 58 `references` defects. All were in
  `assembler_x64.h`, a C++ file: the C grammar read the constructor `Address(...)` as a function
  named `ASSERT`. Not a C defect — a C++ file in C's population.
- `part_of -> snappy_version` reads `extFAIL` because `snappy.h` is C++ and carries cpp's
  `importProjectFile` claim for a `.hpp` this run does not admit.

## 5. What the C lane should actually claim

The claim-availability audit (6,001 walls) found the residual is already well stated:

| | rows |
| --- | --- |
| ISO C wall rows that ALREADY carry a `languageNamespace` claim | 356 |
| ISO C wall rows left unclaimed | **7** |
| those 7, by file | `duckdb/third_party/fast_float/fast_float/fast_float.h` — **a C++ file** |

So **0 ISO C names are left unclaimed inside actual C code.** The lane's external/citation
machinery is not missing work; it is complete for the population it is responsible for.

## 6. Reproduction

    export BB_CORPUS_ROOT=<corpus-root>/bb_tests/repositories
    bun run tmp/c-lane3/pop-split.mts          # section 1, twice-identical
    bun run tmp/c-lane3/route-split.mts        # section 2
    bun run script/m14/c-claim-availability.ts .artifacts/c-gate-2000-WALLS.txt   # section 5
