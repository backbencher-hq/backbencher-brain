# C++ — the first wrong-rate this campaign has had

C++ was recorded as **UNMEASURED — no corpus** in the campaign state. That entry is now false. Two
real, modern, template-heavy C++ corpora were cloned to `.corpus3/`, and this is the first
verification pass over C++.

**Headline: C++ `cpp-fmt` — 86 WRONG of 26,850 resolved rows = 0.32%.**

Instrument: `script/xl/verify/run-cpp.mts`, falsified by `script/xl/verify/falsify-cpp.mts`.
Rows: every row the store calls resolved whose SOURCE file is `cpp`; denominator stated in the
receipt below. Both harnesses are modelled on `script/xl/verify/lib-verify.mts`.

## Build provenance (required by the lane's own rules)

| | |
|---|---|
| commit at build time | `f5b4baf18` |
| store | `.tmp-c-family/bb-cpp-fmt` |
| command | `BB_EMBEDDING_DISABLED=1 bin/bb index .corpus3/cpp-fmt --force` |
| derivation | `derived: full` (fully re-processed, NOT partial) |
| `brain_index_status.status` | **`complete`** |
| indexer alive when sampled | **no** — confirmed by `ps` before the read, and the store is a different `BB_DATA_DIR` from the one the other indexer used |

Serial indexing, one store at a time. `dist` was not rebuilt during any live index.

## RECEIPT

```
brain_relationship table rows          : 37,630
resolved rows (all languages)          : 29,950
cpp rows with a source symbol          : 32,674
...of which RESOLVED                   : 26,850
NOT attributable (NULL source_symbol_id):  5,824
```

The 5,824 unattributable cpp rows are stated rather than joined away.

## THE TABLE

| type | resolved | OK | WRONG | UNVER | NOSRC | wrong% |
|---|---|---|---|---|---|---|
| calls | 15,734 | 0 | **8** | 15,726 | 0 | 0.05% |
| contains | 5,130 | 0 | 0 | 5,130 | 0 | 0.00% |
| references | 3,924 | 0 | **49** | 3,875 | 0 | 1.25% |
| uses | 1,638 | 0 | **27** | 1,609 | 2 | 1.65% |
| extends | 160 | 0 | **1** | 159 | 0 | 0.63% |
| instantiates | 128 | 0 | **1** | 127 | 0 | 0.78% |
| exports | 114 | 0 | 0 | 114 | 0 | 0.00% |
| implements | 22 | 0 | 0 | 22 | 0 | 0.00% |
| **TOTAL** | **26,850** | **0** | **86** | **26,762** | **2** | **0.32%** |

Rule hits: **R1 (static internal linkage) 0 · R2 (private outside owner) 86 · R3 (name absent) 0.**

## THE RULE THAT FIRES — `private` member access

R2: a `private` member of a class is reachable only from inside that class. A cross-file row bound
to one is WRONG unless the source file declares that owner type. All 86 verified against source
(two independent proofs per row: the source file does not declare the owner, AND the target's own
file does declare it as a class/struct/union).

| owner | target kind | rows |
|---|---|---|
| `ParameterizedTestSuiteInfo` | class | 39 |
| `tm_writer` | method | 21 |
| `ReturnAction` | class | 7 |
| `ElementsAreMatcherImpl` | method | 4 |
| `formatbuf` | type | 3 |
| `basic_memory_buffer` / `bigint` / `system_message` / `year_month_day` | property | 2 each |

Worked examples:

- `test/chrono-test.cc:244` writes `EXPECT_EQ(actual.tm_sec, expected.tm_sec)` — a **field read on a
  `std::tm`** — and the row bound it to `tm_writer::tm_sec`, a **private** method of a class in
  `include/fmt/chrono.h` (`chrono.h:1126 private:`). 21 such rows.
- `test/mock-allocator.h:42` writes `template <typename Allocator, …> class allocator_ref` — the
  `Allocator` there is a TEMPLATE PARAMETER — and the row bound it to the private
  `basic_memory_buffer::Allocator` in `include/fmt/format.h`.

## R1 is 0 on fmt, and that is a corpus fact, not a dead rule

`fmt` is a header-centric library: there is no namespace-scope `static` in a `.cc` that another
file calls. R1 remains the right rule for C++ (a namespace-scope `static` in a `.cc` has internal
linkage exactly as in C) and it is falsified — see below — so it is not a rule that cannot fire.

**R1 carries the C-family lesson:** in C++ a `static` MEMBER function is callable through its class
anywhere. So R1 is restricted to targets with **no owner**. Applying C's rule indiscriminately to
C++ would withdraw legitimate member calls — the same mistake that cost 16,275 bindings when P1 was
briefly applied to C#.

## Vendored vs native — the rate has two denominators

67 of the 86 WRONG rows live in `test/gtest/gmock-gtest-all.cc`, a **vendored GoogleTest
amalgamation** (upstream third-party code), not in fmt itself.

| population | resolved cpp rows | WRONG | rate |
|---|---|---|---|
| whole store | 26,850 | 86 | **0.32%** |
| vendored gtest | 11,518 | 67 | 0.58% |
| **fmt-native** | **15,332** | **19** | **0.12%** |

Both are reported because choosing one would hide the other.

## FALSIFICATION

`falsify-cpp.mts` copies the store, re-points known-good rows at targets whose incorrectness is true
by construction, and re-runs the same verifier:

| | baseline | seeded |
|---|---|---|
| WRONG | 86 | 89 |
| R2 census | 86 | 88 |
| R3 census | 0 | 1 |

3/3 assertions PASS, including **SEED 3 (CONTROL)**: a legitimate cross-file call to a public
function (`src/os.cc:144 -> vformat`) is **not** called WRONG. R1 is currently unfired on this
corpus, so it is not separately falsified here; it is the same predicate falsified on C at 291 rows.

Two falsifier bugs were found and fixed while doing this, both of which had made the check look
greener than it was: SEED 3 initially picked the same source row SEED 2 had re-pointed (a
collision that silently made the control meaningless), and the assertions originally diffed the
verifier's `WRONG population (first 20)` output — a **page**, not the set — so the diff was
ordering churn. They now read exact rule censuses.

## The include-split oracle (vocabulary wall, not a defect)

`BB_CORPUS_ROOT=.corpus3/cpp-fmt bun script/m14/cpp-include-split.mjs`, negative controls fired
(`stemPublishedFires: true`, `foreignFires: true`):

| class | count | share |
|---|---|---|
| A_STEM_PUBLISHED (fixable) | 195 | 24.9% |
| B_FILE_EXISTS | 0 | 0.0% |
| **C_FOREIGN** (system/toolchain) | **587** | **75.1%** |

By written form: angle 615 total (A=36, C=579); quoted 167 total (A=159, C=8).

**75.1% of unresolved `#include` targets are system or toolchain headers** (`limits.h`, `sys/stat.h`,
`unistd.h`, `windows.h`, `climits`). That is the **vocabulary wall**, the same shape Dart hit at
84.9% — **not a bind defect**. Per the lane's instruction it is reported as a declared limit and no
guard was written for it. The 195 A-class rows are genuinely fixable (`fmt/core.h` -> a published
stem) but that is an analyzer change, and this pass is measurement.

## nlohmann/json — NO RATE PUBLISHED, and why

`.corpus3/cpp-nlohmann` (1,237 files, 167 test `.cpp`, 355 documentation `.cpp`, and a 1.9 MB
single-header `json.hpp`) was indexed three times. Every run ended:

```
derived: partial (at least one derived phase FAILED, so the derived data is incomplete)
```

with `brain_index_status.status = 'partial'` and only 155 resolved cpp rows out of 636 cpp files —
the derive phase dies before the relationship resolution completes. The documented `--post`
remediation was attempted.

**Per the lane's rule — "if the store ends `partial`, say so and do not publish a rate from it" —
no nlohmann number is reported.** A rate from a store whose resolution never finished would be
measuring the failure, not the corpus.

## What this pass does NOT claim

`OK` is **0**. These are refutation rules, so a row that cannot be refuted is `UNVERIFIABLE`, never
`OK`. An affirm column needs a receiver-type proof the stored C++ metadata does not carry.

`contains` (5,130 rows) is out of scope: it points at a declaration inside the source span, which a
line test cannot decide.
