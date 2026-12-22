# DART / FLUTTER — the first wrong-rate this project has ever published for dart

Axis B (correctness), measured per row against source. This is not the completion gate; the gate
has no condition that checks whether a single row is correctly bound.

## The store — `complete`, and what made it complete

| | |
|---|---|
| corpus | `.corpus3/flutter/packages/flutter` — the Flutter framework itself, 2,974 files |
| store | `.tmp-dart/flutter/projects/701fe119f75be5a354d92d833b7c18df3eebbe5a/brain.db` |
| **status** | **`complete`** (verified: `brain_index_status.status`) |
| indexer alive at read time | **no** (`ps` shows zero `bin/bb index`) |
| edges | 463,767 |
| **resolved** | **234,739** |
| files indexed | 2,974 |
| build commit | `41981020f` |
| derive timing | parse 488.9s · post-processing 1,852.8s · total 2,356.5s |
| timeouts / errors | **0 / 0** |

The derive phase completed only with SQLite tuning set explicitly:

```
BB_SQLITE_TEMP_STORE=MEMORY BB_SQLITE_CACHE_MB=1024
```

Without it the store never finished: `temp_store` defaults to SQLite's FILE mode and the page
cache to ~2 MB, so the resolver's two whole-population sorts (`parallel-indexer.ts:8518` GROUP BY
qualified_name, `:8525` COUNT(*) OVER (PARTITION BY name)) spilled to `/tmp/etilqs_*`. Three
earlier attempts died that way — twice with `relationships` FAILED, once with all eleven phases
passing but the status record never rewritten. With the tuning, `/tmp/etilqs_*` stayed empty and
all eleven phases passed.

I used 1024 MB, not the 512 MB later suggested, and there was no memory error: the record contains
zero OOM events and the host recovered to 4 GB available. Reported because it differs from the
instruction.

## The instrument

`.tmp-dart/verify_dart.py`, built from `validation/js-lane/verify_resolved.py`. For every resolved
row it reads the source file at the row's own line and asks whether that line can refer to the
target.

- **Route: `row-id` for 234,739 of 234,739 rows.** No row was routed through `source_symbol_id`;
  the receipt records the route per row, so the ~25x deflation bug cannot hide here.
- Receipt asserts `examined == resolved` (234,739) and `OK + WRONG + UNVERIFIABLE == resolved`.
- **UNVERIFIABLE is never counted as OK.**
- Source-language census printed as the second guard: the resolved population's source files are
  `dart` 225,405 · `yaml` 9,113 · `cpp` 113 · `json` 86 · `markdown` 12 · `html` 4 · `swift` 4 ·
  `ruby` 2. The corpus root contains non-Dart trees (the examples/ and runner/ directories), and
  they are counted and named rather than silently folded in.

**Eight checker bugs I found and fixed while building it** (each was the checker accusing the
store, and each is recorded in the script):

1. Qualified name at a declaration — the leaf is what a line carries.
2. Elixir `__MODULE__`, Ruby bare `new`, Swift `self.init` — languages construct the enclosing type
   without spelling it.
3. Swift stores initialisers as `constructor`, spelled `init`.
4. Swift/Ruby declarations carry modifiers (`open class`, `final class`); a keyword test must strip
   them, and `class` is both a modifier and a keyword.
5. `contains` — a name may be declared more than once, so the row's line need not equal the
   symbol's `line_start`.
6. Implicit-member expressions (`= .array([])`) name their type by context, not spelling.
7. **Barrel depth.** `test/animation/animations_test.dart` imports `package:flutter/widgets.dart`,
   which reaches `src/animation/animation.dart` in **4** hops. My first limit was 3, which turned
   10,823 correct `uses` rows WRONG. Raised to 6 with a measured cost of ~11 ms per lookup.
8. **Dart `part of <library>;`** names a library declared in another file; there is no import path
   by design. 18 `part_of` rows were WRONG for that reason and are now adjudicated on the directive.

## The result

| type | resolved | OK | **WRONG** | UNVERIFIABLE |
|---|---:|---:|---:|---:|
| uses | 95,442 | 89,191 | **6,251** | 0 |
| contains | 69,352 | 62,706 | **28** | 6,618 |
| calls | 34,702 | 31,978 | **2,623** | 101 |
| overrides | 11,341 | 11,334 | **7** | 0 |
| references | 9,995 | 9,986 | **9** | 0 |
| imports | 8,315 | 8,315 | **0** | 0 |
| instantiates | 3,659 | 3,555 | **104** | 0 |
| exports | 807 | 806 | **1** | 0 |
| extends | 757 | 757 | **0** | 0 |
| mixes_in | 178 | 178 | **0** | 0 |
| implements | 121 | 121 | **0** | 0 |
| renders | 36 | 36 | **0** | 0 |
| part_of | 34 | 34 | **0** | 0 |
| **TOTAL** | **234,739** | **218,997** | **9,023** | **6,719** |

### **WRONG RATE = 9,023 / 234,739 = 3.84%**

UNVERIFIABLE = 6,719 (2.86%), dominated by `contains` rows whose names are synthesized or
positional, so no textual test on the line can decide them.

## The dominant defect, verified at source

A **member name bound to a project declaration in a file the source never imports.** The analyzer
publishes the bare member name, and the name model resolves it to whatever project symbol carries
that name. Three witnesses read directly from source:

| row | bound to | why it is wrong |
|---|---|---|
| `test/impeller_test_helpers.dart:19` `io.Platform.environment.containsKey(...)` | `image_cache.dart:457` `bool containsKey(Object key)` | a `Map` call; the file never mentions image_cache |
| `test/animation/animations_test.dart:173` `animation.addStatusListener(statusLog.add)` | `examples/api/.../listenable_builder.3.dart` `add` | a `List.add`; the test imports no examples path |
| `test/animation/animation_style_test.dart:25` `curve: Curves.linear` | `bottom_navigation_bar.dart` | `Curves.linear` is declared in `curves.dart`, which IS reachable — a correct answer existed and a different one was chosen |

This is the same disease as the `abi.encode` -> `Base64Dirty.encode` finding on Solidity and the
`msg.sender` -> `IERC4337.sender` finding on my earlier lane: **a member access is resolved as if it
were a bare lexical name.**

## Declared limit — the vocabulary wall (not a guard target)

**THE 84.9% FIGURE I ORIGINALLY WROTE HERE WAS NEVER MEASURED — IT WAS INHERITED FROM MY BRIEF AND
REPEATED.** The lead caught it. Measured on this store, 2026-12-09:

| unresolved dart-source rows | 228,670 |
|---|---:|
| cite a name the project declares **somewhere** (a **FIXABLE** miss) | 94,880 (**41.49%**) |
| cite a name with **zero** declarations (SDK/engine vocabulary wall) | 133,790 (**58.51%**) |

So the wall is **58.51%, not 84.9%**, and the correction matters because the 26.4-point difference is
not a terminology fix — it is **94,880 rows that a declaration-driven fall-through could resolve**.
The "SDK/engine boundary" reading was wrong and it was hiding a resolver defect. Those rows are
outside the 234,739 denominator above, so the 3.84% rate is unaffected; what changes is that the
unresolved remainder is now correctly split into a limit (58.51%) and **a fixable population
(41.49%)** rather than being written off wholesale.

## Reproduce

```bash
BB_DATA_DIR=$PWD/.tmp-dart/flutter BB_EMBEDDING_DISABLED=1 \
BB_SQLITE_TEMP_STORE=MEMORY BB_SQLITE_CACHE_MB=1024 \
  ./bin/bb index .corpus3/flutter/packages/flutter --force --no-setup
BB_DATA_DIR=$PWD/.tmp-dart/flutter BB_EMBEDDING_DISABLED=1 \
  ./bin/bb index .corpus3/flutter/packages/flutter --post

python3 .tmp-dart/verify_dart.py \
  "$PWD/.tmp-dart/flutter/projects/701fe119f75be5a354d92d833b7c18df3eebbe5a/brain.db" \
  flutter dart "$PWD/.corpus3/flutter/packages/flutter"
```
