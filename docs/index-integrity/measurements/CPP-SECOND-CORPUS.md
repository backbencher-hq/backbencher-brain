# C++ wrong-rate on a SECOND corpus — 0.14%, and it does NOT agree with fmt

One corpus is a sample, not a rate. This is the second C++ corpus, and the comparison to the first
is the finding.

| corpus | resolved cpp rows | WRONG | rate |
|---|---|---|---|
| `cpp-fmt` (header-centric, 48 `.cc`) | 26,850 | 86 | **0.32%** |
| `nlohmann-scoped` (impl-heavy, 168 `.cpp`) | 70,744 | 102 | **0.14%** |

**Divergence: 0.18 points.** That is within Go's 0.53-point band, so the two corpora corroborate
rather than contradict — but the composition differs sharply and that difference is the real result
(below).

## Provenance

| | |
|---|---|
| corpus | `.corpus5/nlohmann-scoped` — `cp -r` of `.corpus3/cpp-nlohmann/{include,tests}` |
| what was EXCLUDED and why | `single_include/` (2.4 MB, incl. a 1.9 MB `json.hpp`). That single header is what made the full corpus end `derived: partial` on three attempts: the derive phase could not complete. Excluding it is what allows a `complete` store, which is the precondition for publishing anything. |
| files | 284 parsed / 284 (270 C++ sources) |
| store | `.tmp-c-family/bb-cpp-nlohmann-scoped` |
| `brain_index_status.status` | **`complete`** |
| `derived` | `full` |
| commit at build | `1ea9844ab` |
| command | `BB_EMBEDDING_DISABLED=1 bin/bb index .corpus5/nlohmann-scoped --force` |
| indexer alive when sampled | **no** — `ps` shows none; serial, one store at a time |
| `dist` rebuilt during index | **no** |

**A note for anyone repeating this:** the store first read `partial` because a `--post` was started
while the `--force` was still finishing, and they fought over the DB (`database is locked`,
147,379 rows left un-enriched). The `--force` then completed `derived: full` on its own and the
status settled at `complete`. **Never run `--post` against a store whose `--force` is still alive** —
wait for the process to exit, not for the job to look idle.

## RECEIPT

```
brain_relationship table rows          : 101,798
resolved rows (all languages)          :  82,208
cpp rows with a source symbol          :  83,282
...of which RESOLVED                   :  70,744
NOT attributable (NULL source_symbol_id):  12,538
```

## THE TABLE

| type | resolved | OK | WRONG | UNVER | NOSRC | wrong% |
|---|---|---|---|---|---|---|
| calls | 56,434 | 0 | **90** | 56,344 | 0 | 0.16% |
| references | 5,998 | 0 | 0 | 5,998 | 0 | 0.00% |
| contains | 5,238 | 0 | 0 | 5,238 | 0 | 0.00% |
| uses | 2,887 | 0 | **12** | 2,875 | 0 | 0.42% |
| extends | 161 | 0 | 0 | 161 | 0 | 0.00% |
| instantiates | 14 | 0 | 0 | 14 | 0 | 0.00% |
| implements | 8 | 0 | 0 | 8 | 0 | 0.00% |
| overrides | 4 | 0 | 0 | 4 | 0 | 0.00% |
| **TOTAL** | **70,744** | **0** | **102** | **70,642** | **0** | **0.14%** |

Rule hits: **R1 (static internal linkage) 67 · R2 (private outside owner) 35 · R3 (name absent) 0.**

## THE DIVERGENCE FROM fmt IS IN THE RULE MIX, not the total

| | fmt | nlohmann |
|---|---|---|
| R1 static internal linkage | **0** | **67** |
| R2 private outside owner | **86** | **35** |

**R1 fires here and not on fmt**, and that is a property of the corpora, not of the rule:

- `fmt` is **header-centric** — 44 of its 48 `.cc` are tests and almost nothing is implemented in a
  `.cc` that another TU calls. A namespace-scope `static` in a `.cc` is therefore nearly absent.
- `nlohmann` is **implementation-heavy** — it has real `src/`-style translation units and vendored
  test infrastructure with file-local helpers. 67 cross-file rows bound a `.cpp`'s namespace-scope
  `static` from another file, which C++ internal linkage forbids.

A lane that had measured only `fmt` would have concluded R1 was dead. It is not: it is 66% of this
corpus's wrong rows.

All 67 R1 rows were source-proven: in **all 67** the target's own file declares the name
`static` at namespace scope.

## R2 on this corpus, and the 3 deviations I had to rule out

35 rows. I re-derived the rule independently in Python over all 76,282 candidate rows and
**reproduced 102 exactly (67 R1 + 35 R2)** — the shipped predicate and an independently written one
agree.

My independent reproduction initially flagged **3 extra rows** in
`tests/abi/include/nlohmann/json_v3_10_5.hpp` binding `lexer`'s private members. Those are **not**
false positives in the shipped tool: that file *does* declare `class lexer` (`:6513`, inheriting
`lexer_base` at `:6436`), and the tool's symbol-table arm correctly sees the declaration where my
crude source-text arm needed the extra check. The delta was in my reproduction, not in the result.

## Every WRONG row is nlohmann-NATIVE

The scoped corpus still contains a vendored copy of an older nlohmann release under `tests/abi/`
(5,442 cpp rows). **Zero of the 102 WRONG rows are in it** — all 102 are in nlohmann's own code.
That is the opposite of `fmt`, where 67 of 86 were in the vendored GoogleTest amalgamation.

## FALSIFICATION on this second corpus

| | baseline | seeded |
|---|---|---|
| WRONG | 102 | 104 |
| R2 census | 35 | 36 |
| R3 census | 0 | 1 |

4/4 assertions PASS, including **SEED 3 (CONTROL)**: a legitimate cross-file call to a public
function (`tests/src/unit-custom-base-class.cpp:410`) is **not** called WRONG.

Note the control still holds on a corpus where R1 fires — the rules are not withdrawing
indiscriminately.

## Does fmt's 0.32% hold?

**Yes, as a rate for its own corpus, and it is corroborated in magnitude.** 0.32% and 0.14% differ
by 0.18 points, inside the 0.53-point band Go's two corpora established. No averaging is reported,
per the lane rule: the two numbers stand separately with their denominators.

The honest summary for the campaign is that **C++ wrong-rate is 0.14–0.32% depending on corpus
shape**, and that the shape matters more than the average: a header-only library hides the internal-
linkage defect class that an implementation-heavy library shows.

## What this does NOT claim

`OK` is 0. These are refutation rules, so an unrefuted row is `UNVERIFIABLE`, never `OK`.

`contains` (5,238 rows) is out of scope — it points at a declaration inside the source span.

The system-header wall is **not** re-measured here and remains a declared vocabulary limit.
