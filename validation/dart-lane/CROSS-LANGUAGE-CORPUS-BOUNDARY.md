# CROSS-LANGUAGE CORPUS BOUNDARY — ONE TABLE, FIFTEEN STORES

**Run 2026-12-15. Fully read-only.** No lock taken, nothing indexed, no store written.
`mode=ro` + `PRAGMA query_only=1` on every connection. Instrument:
`validation/dart-lane/corpus-boundary-cross-language.py`. Raw: `.work/cross-lang-census.json`,
`.work/final-table.json`, `.work/gap-split.json`.

Store paths are the fifteen in `script/m14/axis-b-type-coverage.ts` `STORES`, verbatim.

---

## 1. THE TABLE

`leaf-present` = GAP rows whose target leaf IS declared in the store's own `brain_symbol` table.
`control` = the identical join over ALL unresolved rows of the same language.

| language | GAP | symbol-scoped | file-level | ctrl-present | ctrl-n | ctrl % | verdict |
|---|---:|---:|---:|---:|---:|---:|---|
| typescript | 3,205 | 2,678 | 527 | 253,536 | 287,932 | 88.1% | corpus boundary |
| javascript | 17,354 | 3,153 | 14,201 | 167,451 | 246,375 | 68.0% | corpus boundary |
| java | 16 | 7 | 9 | 225,897 | 480,461 | 47.0% | corpus boundary |
| kotlin | 5,609 | 5,045 | 564 | 23,388 | 55,282 | 42.3% | corpus boundary |
| swift | 0 | 0 | 0 | 4,861 | 8,269 | 58.8% | no GAP (already clean) |
| go | 7,628 | 7,533 | 95 | 143,338 | 185,416 | 77.3% | corpus boundary |
| rust | 3,245 | 3,150 | 95 | 31 | 7,001 | **0.4%** | **UNPROVEN — control inert** |
| ruby | 1,764 | 1,187 | 577 | 1,493 | 7,438 | 20.1% | corpus boundary |
| python | 1,064 | 1,064 | 0 | 2,943 | 6,137 | 48.0% | **receiver-typing** (see §A) |
| c | 7,662 | 6,351 | 1,311 | 4,109 | 16,552 | 24.8% | corpus boundary |
| cpp | 3,812 | 2,954 | 858 | 2,783 | 6,851 | 40.6% | corpus boundary |
| csharp | 2,328 | 2,299 | 29 | 49,211 | 64,092 | 76.8% | corpus boundary |
| elixir | 81 | 79 | 2 | 12 | 1,177 | **1.0%** | **UNPROVEN — control inert** |
| dart | 23,445 | 23,432 | 13 | 176,599 | 272,529 | 64.8% | corpus boundary |
| r | 2,398 | 2,344 | 54 | 2,238 | 7,423 | 30.1% | corpus boundary |
| **FLEET** | **79,611** | **61,276** | **18,335** | **1,057,890** | **1,652,935** | **64.0%** | **13 boundary · 1 clean · 2 unproven** |

**Zero of the 61,276 symbol-scoped GAP rows — in any of the fifteen stores — names a declaration
that store holds.** The 339 apparent hits that remain sit entirely in the file-level population
and are directive/literal name collisions, not symbol references (§3.1).

This is the campaign's whole-population answer, and it is unanimous where it can be measured:
**the remaining GAP is a corpus boundary, not a resolver gap.**

### 1.1 The control is not inert — except where it is

The fleet control finds a declared symbol for **1,057,890 of 1,652,935** unresolved rows (64.0%).
The join demonstrably says yes across eleven of fifteen languages, so a zero is a fact about the
rows rather than a broken query.

**Two languages do not clear the control, and must not be read as clean:**

| language | control hits | control n | rate | why |
|---|---:|---:|---:|---|
| rust | 31 | 7,001 | **0.4%** | store holds 2,736 symbols for a 156-file corpus; unresolved leaves are std/dep items and method names (`collect`, `iter`, `trim_end`, `PathBuf`), almost never declared here |
| elixir | 12 | 1,177 | **1.0%** | store holds 822 symbols, many non-declaration (`Generate Certificate Authority Certificates`, `v1.13.4 (2022-03-10)`); leaves are `Plug` namespaces and `module`/`line` |

Their zero is **consistent with** a corpus boundary but is **not proven** by this test. Rust and
elixir need a different instrument — the join is too coarse because the symbol tables are too
sparse for a bare-name test to bite.

---

## 2. WHAT THE FIFTEEN-WAY VIEW SHOWS THAT FIFTEEN LANES DID NOT

### 2.1 The guard defects and the GAP residual are disjoint populations

| population | rows | shape |
|---|---:|---|
| the seven guard defects (double-bind scope errors) | ~277,427 | a declaration **exists** and the guard bound it wrongly |
| **the GAP residual, this table** | **79,611** | a declaration **does not exist** in the store |

**They cannot overlap, and the dart store proves it rather than assumes it.** The guard that
produced dart's 68,561 operates on rows carrying
`bindingPolicy = 'refused-r1-bare-leaf-unscoped'` — a *by_design* row, i.e. one the resolver
examined and declined. In the wide dart store that population is **40,765 rows, and 0 of them
still have `target_symbol_id IS NULL`** — every one has been bound. A GAP row is by definition
`target_symbol_id IS NULL` **and** every policy key NULL, so a row in the guard's population is
categorically not a GAP row.

The guards were never going to close this GAP, and widening the corpus is never going to fix the
guards. They are two different diseases that were both being called "resolution quality".

### 2.2 The dart finding was not a dart finding

Last night's dart result — `applyDartLibraryReachabilityRestore` restores only when the target has
exactly ONE declaration project-wide, so its hit rate falls as the corpus widens (89.9% at 5,465
files, 25,202 of 26,721 failing at 12,082) — reads as a dart defect. In this table dart's
symbol-scoped GAP-present is **0 of 23,432**, the same as everyone else.

The correct generalisation: **a uniqueness test is a proxy for "I cannot see the other
declarations".** It performs well exactly while the corpus is too narrow to hold the rival
declarations, and degrades as the corpus becomes honest. It is not a dart bug; it is the
signature of a resolver that was tuned against an incomplete corpus. Every language's guard
carries the same latent instability.

### 2.3 The GAP total is now dominated by two languages

dart 23,445 (29.4%) + javascript 17,354 (21.8%) = **51.2% of all fifteen-language GAP in two
stores.** Both are huge corpora. Both are 100% corpus boundary. Any further resolver work aimed at
"the GAP" is aimed at two corpora, not at fifteen resolvers.

### 2.4 Two languages have already arrived

- **swift: GAP 0.** With 4,861 control hits proving the join works, swift is finished, not silent.
- **java: GAP 16** out of 765,352 edges, 0 present. Java's number is small enough to read by hand.

---

## 3. THE METHOD, AND WHY IT IS COMPARABLE

| decision | value | reason |
|---|---|---|
| scope | source symbol's `brain_file.language` = lang | same predicate as `axis-b-type-coverage.ts` |
| GAP | `target_symbol_id IS NULL` and every policy key `IS NULL` | positive definition, ledger §23 |
| control | same join over all `target_symbol_id IS NULL` | mandatory; proves the join bites |
| leaf | `target_external` NUL-split, then path-basename / dotted-final / `::`-final / `@ref` / `#fragment` | five spellings tested so a qualified leaf cannot read as absent |
| file-level rows | included in `edges` AND in both joins, attributed by the path in the row id | axis-b merges them into the same language line; a join over a narrower population than its GAP is not a measurement of that GAP |

**A defect this measurement caught in itself, and fixed:** the first pass joined only symbol-scoped
rows while quoting `gap` that included file-level rows. Populations did not match for javascript
(17,354 GAP vs 3,153 joined). Both joins now run over the complete population; `gapN == gap` for
all fifteen.

### 3.1 The file-level "present" rows are an artifact, and are not counted

Splitting the join by population (`.work/gap-split.json`; every row sums to that language's GAP):

| | symbol-scoped | file-level | total |
|---|---:|---:|---:|
| GAP rows | 61,276 | 18,335 | **79,611** |
| leaf-present | **0** | **339** | 339 |

All 339 file-level "present" rows are name collisions, not symbol references. Samples:

| language | leaf | what it actually is |
|---|---|---|
| cpp | `string`, `ranges`, `iterator`, `cstring` | `#include <string>` directive tokens |
| cpp | `FMT_HAS_INCLUDE`, `FMT_EXPORT`, `WIN32_LEAN_AND_MEAN` | `#define` macro names |
| ruby | `it`, `RouteAddedTest` | bare identifiers in test files |
| rust | `macros`, `util`, `feature` | module path segments in `tests/tests.rs` |

**The verdict is taken on the symbol-scoped population**, and it is 0 of 61,276 there. Counting
these 339 as "resolver gap" would manufacture phantom resolver defects — the same class of error
as the go "second external-qualifier win" that turned out to be the project's own module, and the
same shape as the TS lane's 152,152 field-access guard.

Note the direction of the bias: the file-level population is the *only* place a false positive can
appear (its leaves are directives and literals), and it appears in 339 of 18,335 rows = 1.8%.
The symbol-scoped population — where real symbol references live — is clean in all fifteen.

---

## 4. HONEST LIMITS

1. **Read-only, single pass.** No store was reindexed, so these are the stores as they stand.
   **Seven are `partial`** (csharp, dart, javascript, kotlin, r, rust, typescript); a partial store
   has fewer symbols than its corpus, which **biases the join toward present=0**. The zero is
   therefore a lower bound on resolver-gap and an upper bound on corpus-boundary. That bias makes
   the *unanimity* stronger, not weaker, but it is a bias and is named. The **eight `complete`
   stores (c, cpp, elixir, go, java, python, ruby, swift)** carry no such bias — and eight of the
   fifteen verdicts, including the two largest corpora after dart (go, and java), rest on them.
2. **Two controls are inert** (rust 0.4%, elixir 1.0%) and their verdicts are marked UNPROVEN, not
   corpus boundary.
3. **`dart` was read from the wide-corpus store** `dd460819…` (12,082 files, 113,953 symbols,
   status `partial`), not the narrow `701fe119…` store measured last night. Its `.index.lock`
   is **stale** — `pid 20`, not in `/proc`, minted 2026-12-15 05:01, i.e. an orphan under the
   documented K13 rule. The store was read read-only; a stale lock cannot be corrupted by a reader.
4. **A bare-name join cannot distinguish "declared under another name" from "declared nowhere".**
   That is exactly why the five leaf spellings are tested and why the file-level artifact is
   excluded. Where the symbol table is sparse (rust, elixir) the test has no purchase at all.
5. `swift` GAP 0 is a genuine zero, evidenced by a live control (4,861 hits). It is not a silent
   absence.

---

## 5. WHAT THIS BECOMES

The question "how much of the GAP is a corpus boundary" now has one answer for the fleet rather
than fifteen:

- **79,611 GAP rows across the fifteen. 0 of the 61,276 symbol-scoped ones name a declaration the
  store holds** (the other 18,335 are file-level rows, of which 339 collide on a directive token).
- **13 languages: corpus boundary, control-proven.**
- **1 language: already clean (swift).**
- **2 languages: unproven (rust, elixir) — the join cannot bite there.**

The next unit of work is therefore not a resolver change in any of the fifteen. It is, per
language, the same question this lane answered for dart: *what is the exact corpus root, and how
many GAP rows would a correctly-widened corpus legitimately close?* Dart's answer was 48.7% of its
29,811 — roughly half, because half the residue was instance members and enum values that no
corpus widening resolves. Expect the same shape elsewhere; do not quote the ceiling as the closure.

---

## §A. CORRECTION — TWO VERDICTS IN THIS TABLE ARE MISLEADING, AND THE JOIN CANNOT TELL

This table classifies by ONE test: does a GAP row's target leaf appear as a symbol name, against a
control join over that language's unresolved rows. That test answers **"is this resolvable from names?"**
It does **not** answer **"why not?"** — and two rows in the table have since been measured to have a
different mechanism than the verdict implies.

### python — measured 2026-12-15, verdict corrected from "corpus boundary" to "receiver-typing"

The join is clean and its control is live (0 of 1,064 GAP present; 2,917 of 6,137 unresolved present,
47.5%). But the target shapes say the mechanism is not the corpus:

```
bare member name (append, status_code, headers, keys)   1,018   95.7%
pkg:name style                                             21
flask:* style                                              16
dotted                                                      2
```

`append` 101 · `status_code` 89 · `filters` 43 · `headers` 39 · `keys` 37 — **none is a package, module
or symbol; every one is a MEMBER.** Verified at source: `app.py:1401 rv.status_code = status`,
`app.py:1405 rv.headers.update(headers)`. And 0 of these names is declared in the store.

**So python's GAP needs a receiver type, exactly like go's 3,195 undeclared receivers.** The join returns
zero because a member name is not a declaration name — which is the SAME zero it would return for a
genuine corpus boundary.

### cpp — already documented, same failure mode the other way

cpp's verdict of "corpus boundary" is likewise incomplete: 881 of its rows are **fmt's own template
parameters** (`Char`, `OutputIt`, `FormatContext`), which are declared at a template head the store does
not model at all. They are disposed as template parameters, not declared external.

### The generalisation this table now needs

**"Corpus boundary" from this join means: not resolvable from names, with a live control. It does NOT
mean the fix is corpus indexing.** The three distinct mechanisms that all produce a zero:

1. **true corpus boundary** — the declaration exists outside the tree (c's vendored `deps/`, elixir's
   `R`/`MIME`, javascript's unparsed `@flow` files)
2. **receiver typing** — the target is a MEMBER on an unmodelled variable (python 1,018, go 3,195)
3. **unmodelled declaration form** — the target is declared in a form the store has no kind for
   (cpp's template parameters, 881)

**A language's mechanism must be established from its TARGET SHAPES, not from the join.** The join is
necessary and not sufficient, and this table should be read as a map of *where rows sit*, never as a map
of *what would fix them*.
