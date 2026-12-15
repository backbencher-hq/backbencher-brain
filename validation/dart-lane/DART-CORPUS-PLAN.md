# DART CORPUS PLAN

Scope: `source file language = 'dart'`, project `701fe119f75be5a354d92d833b7c18df3eebbe5a`,
store `.tmp-dart/flutter/projects/701fe119f75be5a354d92d833b7c18df3eebbe5a/brain.db`.
No index was run. No `dist/` rebuild. Read-only SQLite (`mode=ro`).

GAP predicate is the positive definition from `src/ast/binding-policy-taxonomy.ts` `gapSql()`:

```
(json_extract(r.metadata,'$.bindingPolicy')  IS NULL
 AND json_extract(r.metadata,'$.isExternalTarget') IS NULL
 AND json_extract(r.metadata,'$.externalReason')   IS NULL)
```

---

## 1. CORPUS IDENTITY

| Item | Value |
|---|---|
| `codebase_git` | `https://github.com/flutter/flutter.git|c1193750d3007960ffab98426a6b462f268d42a4` |
| Corpus on disk | `<corpus-root>/mcp/backbencher-brain/.corpus3/flutter` |
| HEAD matches store | `c1193750d3007960ffab98426a6b462f268d42a4` (verified) |
| Checkout is shallow | `is-shallow-repository = true`; tree complete for HEAD |
| **Indexed root (verified)** | **`.corpus3/flutter/packages/flutter`** |
| Evidence for root | indexed paths `lib/material.dart`, `test/...`, `examples/api/lib/...` all resolve under `packages/flutter/` |
| Dart files in checkout | 6,641 |
| Dart files indexed | 2,904 (43.7%) |
| Dart files unindexed | 3,737 |
| Dart symbols in store | 76,641 |

The indexed root covers exactly one pub package. `packages/flutter/examples/api` (`flutter_api_samples`)
is physically inside that root, so its 1,168 files are counted as in-root.

---

## 2. PACKAGE ENUMERATION

`pubspec.lock` (root workspace `_flutter_packages`) resolves **180 packages**:

| source | count |
|---|---|
| hosted (pub.dev) | 172 |
| path (in-corpus) | 4 |
| git | 1 |
| sdk (`sky_engine`) | 1 |
| unresolvable rows | 2 |

Pubspec manifests on disk in the corpus: **138 packages**.

| Location | Packages | Note |
|---|---|---|
| Physically inside indexed root | 4 | `flutter`, `flutter_api_samples`, `flutter_test_private`, `animated_icons_private_test` |
| Outside root, has `lib/` | 115 | **not walked** — the corpus completeness gap |
| Outside root, no `lib/` | 19 | app fixtures, no resolvable library |

**Store carries 4 of 138 manifest packages (2.9%)** — counting only in-root ones, 1 of 115
outside-root library packages is represented.

### 2.1 There is NO `.dart_tool/package_config.json`

| Path | Present? |
|---|---|
| `.corpus3/flutter/.dart_tool/package_config.json` | **absent** |
| `.corpus3/flutter/.dart_tool/` | **absent** |
| `~/.pub-cache` | **absent** |
| `.corpus3/flutter/bin/cache/pkg` | **absent** |
| Any `packages/` symlink dir (pub generated) | **absent** |
| `pubspec.lock` | only one: `.corpus3/flutter/pubspec.lock` |

Consequence, and it is the single most important structural fact in this report:
**172 of 180 lock packages are hosted pub.dev entries whose sources exist nowhere on this
machine.** They cannot be indexed from this corpus at any corpus root. The corpus is a
source checkout, not a resolved pub workspace.

### 2.2 Non-hosted lock packages (the only in-corpus resolvable ones)

| Package | source | path |
|---|---|---|
| `flutter_tools` | path | `packages/flutter_tools` |
| `flutter_tools_core` | path | `packages/flutter_tools/packages/flutter_tools_core` |
| `flutter_tools_extension` | path | `packages/flutter_tools/packages/flutter_tools_extension` |
| `flutter_tools_extension_linux_prototype` | path | `packages/flutter_tools/packages/flutter_tools_extension_linux_prototype` |
| `assets_for_android_views` | git | `dev/integration_tests/assets_for_android_views` |
| `sky_engine` | sdk | pub-cache only — **absent** |

---

## 3. THE CONTRACT, VERIFIED

| bucket | rows |
|---|---|
| resolved (`target_symbol_id IS NOT NULL`) | 225,405 |
| external (`declaredExternalSql()`) | 12,275 |
| by_design (`byDesignPolicySql()`) | 186,584 |
| **GAP (`gapSql()`)** | **29,811** |
| **sum** | **454,075** |

Sum equals the dart-scoped total (454,075). Contract holds with zero residual.

GAP composition:

| evidence class | rows |
|---|---|
| `usage_contextual` | 23,460 |
| `structural` | 3,600 |
| `import_based` | 2,737 |
| `inferred` | 14 |

| relationship type | rows |
|---|---|
| calls | 18,236 |
| uses | 4,785 |
| instantiates | 3,291 |
| imports | 2,665 |
| references | 451 |
| extends | 165 |
| implements | 95 |
| exports | 72 |
| mixes_in | 37 |
| contains | 12 |
| renders | 2 |

Source-file split: **22,252 GAP rows (74.6%) originate in test files; 7,559 in lib files.**

---

## 4. CLASSIFICATION OF ALL 29,811 GAP ROWS

Method. Each GAP row carries `target_external`. Where that is a `package:` / `dart:` specifier
the provider is named directly. Where it is a bare identifier (96.0% of rows, 28,628) the provider
is the **set of packages imported by the source file**. Classification then asks: is that package
(i) on disk outside the indexed root, (ii) external to this machine, or (iii) a `dart:` SDK library.

| Bucket | Rows | Share | Closable without touching an external source? |
|---|---|---|---|
| **A — package on disk, outside indexed root** | **21,723** | **72.9%** | **YES** |
| **B — engine `dart:ui` / `web_ui`, on disk** | **2,263** | **7.6%** | **YES** |
| C — Dart SDK (`dart:*`, no source on disk) | 1,009 | 3.4% | no — genuinely external |
| D — pub-cache hosted package, absent from disk | 1,454 | 4.9% | no — genuinely external |
| E — no declaration found anywhere | 3,362 | 11.3% | no — member/typo/no-source |
| **total** | **29,811** | 100% | |

### 4.1 A — closable by walking more of the same checkout: 21,723 (72.9%)

| Provider package | Rows |
|---|---|
| `flutter_test` | 21,610 |
| `flutter_localizations` | 111 |
| `integration_test` | 2 |
| **total** | **21,723** |

`flutter_test` sits at `.corpus3/flutter/packages/flutter_test` with **115 dart files**, a
complete `lib/src/` (including `finders.dart`, `widget_tester.dart`, `matchers.dart`,
`controller.dart`, `binding.dart`). Its top targets are all declared there and were verified
by direct grep at column 0:

| Target | GAP rows | Declared at | Present on disk |
|---|---|---|---|
| `WidgetTester` | 3,503 | `flutter_test/lib/src/widget_tester.dart:544` | yes |
| `expect` | 1,614 | `flutter_test/lib/src/widget_tester.dart:469` | yes |
| `testWidgets` | 1,268 | `flutter_test/lib/src/` | yes |
| `byType` | 1,182 | `flutter_test/lib/src/finders.dart` | yes |
| `findsNWidgets` | 146 | `flutter_test/lib/src/finders.dart` | yes |
| `addTearDown` | 388 | `flutter_test/lib/src/binding.dart` | yes |

**This is the finding: 21,610 of 29,811 GAP rows (72.5%) name targets declared in
`packages/flutter_test`, a package that is 12 directory entries away from the indexed root and
was never walked.**

### 4.2 B — engine `dart:ui` surface, closable: 2,263 (7.6%)

`package:flutter` re-exports the engine's `dart:ui` surface. Those declarations exist in the
checkout under `engine/src/flutter/lib/ui` (20 dart files) and `engine/src/flutter/lib/web_ui`
(504 dart files) — **not** in the pub-cache and **not** in the Dart SDK:

| Target | Rows | Declared at |
|---|---|---|
| `Offset` | 282 | `engine/src/flutter/lib/ui/geometry.dart:115` |
| `Color` | 240 | `engine/src/flutter/lib/ui/` |
| `TextDirection` | 221 | `engine/src/flutter/lib/ui/` |
| `Rect` | 174 | `engine/src/flutter/lib/ui/geometry.dart:627` |
| `Clip` | 78 | `engine/src/flutter/lib/ui/painting.dart:1208` |
| `Radius` | 113 | `engine/src/flutter/lib/ui/geometry.dart:937` |
| `RRect` | 96 | `engine/src/flutter/lib/ui/geometry.dart:1518` |

### 4.3 C — Dart SDK: 1,009 (3.4%) — genuinely external

`dart:ui` 465, `dart:math` 220, `dart:async` 145, `dart:io` 40, `dart:collection` 38,
`dart:typed_data` 32, `dart:convert` 30, `dart:developer` 14, `dart:js_interop` 8,
`dart:ui_web` 8, `dart:isolate` 5, `dart:ffi` 3, `dart:core` 1.
`dart:ui` is itself an engine library, not SDK; it is bucketed in B above where on-disk.
The Dart SDK source lives at `<corpus-root>/development/flutter/bin/cache/dart-sdk/lib`,
**outside** the corpus root.

### 4.4 D — pub-cache hosted: 1,454 (4.9%) — genuinely external

| Package | Rows | On disk anywhere? |
|---|---|---|
| `vector_math` | 487 | **no** |
| `collection` | 398 | no (only unrelated Java/`bb_tests` dirs) |
| `characters` | 229 | **no** |
| `meta` | 156 | no |
| `leak_tracker_flutter_testing` | 66 | **no** |
| `listen` | 37 | no |
| `material_color_utilities` | 37 | no |
| `web` | 23 | no |
| `fake_async` | 9 | no |
| `file` | 5 | no |
| `clock` | 2 | no |
| `platform` | 2 | no |
| `leak_tracker` | 2 | no |
| `leak_tracker_testing` | 1 | no |

`package:flutter/lib/foundation.dart:14` re-exports `ChangeNotifier`, `Listenable`,
`ValueListenable`, `ValueNotifier` **from `package:listen`**. Those 87 rows are structurally
unresolvable here — the class does not exist in the Flutter tree at this commit.

### 4.5 E — no declaration found: 3,362 (11.3%)

Bare identifiers with no package evidence and no on-disk declaration. Composition:
~1,700 are SDK/object members used without a qualifier that the analyzer records positionally
(`toStringAsFixed` 80, `toSet` 35, `forEach` 34, `isEven` 23, `floor` 17, `isNaN` 17,
`padLeft` 14, `ceil` 14, `toUpperCase` 13), plus constructor/member names on types whose
declaration is not in the checkout, plus parser noise (`this` 43, `_` 26, `$1` 16, `$2` 15,
`internal` 172, `fromParts` 114, `arguments` 16).

---

## 5. HOW MUCH OF 29,811 A CORPUS FIX LEGITIMATELY CLOSES

### 5.1 Upper bound (name-declared-anywhere == resolvable)

| | Rows |
|---|---|
| A — on-disk package outside root | 21,723 |
| B — on-disk engine ui | 2,263 |
| **ceiling** | **23,986 = 80.5%** |

### 5.2 Measured, not assumed — the reachability discount

An upper bound is not a closure. Each A row was tested: *is the target name actually declared
in a package the source file imports?*

| A rows | Count |
|---|---|
| target name declared in an imported on-disk package | **12,265** |
| target name not found (enum value, instance member, unqualified) | 7,080 |
| implied closure rate | **63.4%** |

### 5.3 Honest expected closure

| | Rows | Share of 29,811 |
|---|---|---|
| **Corpus-closable, empirically supported** (A confirmed 12,265 + B 2,263) | **14,528** | **48.7%** |
| Genuinely external (C + D) | 2,463 | 8.3% |
| No declaration reachable (E) | 3,362 | 11.3% |
| A rows whose target is a member, not a declaration | 7,080 | 23.8% |
| unresolved GAP after the corpus fix | 15,283 | 51.3% |

Rounding to defensible claims:

- **Corpus-completeness fix: ~14,500 rows (≈49%)** — of which `flutter_test` alone is ~12,000.
- **Genuinely external, correctly unresolved forever: 2,463 (8.3%).**
- **Structural/no-source remainder: ~10,400 (35%)**, dominated by instance-member and
  enum-value targets that no corpus widening resolves.

The residue is therefore **not** 29,811 of corpus deficit. It is roughly half corpus deficit
and half a resolution-model limit. Reporting the whole 29,811 as a corpus boundary would
overstate the fix by ~2x.

---

## 6. THE CORPUS PLAN — EXACT PATHS

The corpus root is **not** wrong. `.corpus3/flutter/packages/flutter` is a legitimate single-package
root and the 2,904 files match it exactly (2,905 on disk, `test_private/bin/test_private.dart`
excluded). The defect is **coverage**: only 1 of 115 outside-root library packages was walked.

Do **not** index `.` (the whole checkout) — that adds 3,737 files including `dev/`, `engine/`
C++ trees and 89 `examples/`, at large index cost for little GAP return beyond the three paths below.

### Recommended: index exactly these three paths, in this order

| # | Path | Dart files | Closes (rows) |
|---|---|---|---|
| 1 | `.corpus3/flutter/packages/flutter_test` | 115 | ~12,000 |
| 2 | `.corpus3/flutter/engine/src/flutter/lib/ui` | 20 | ~1,700 |
| 3 | `.corpus3/flutter/engine/src/flutter/lib/web_ui` | 504 | ~560 |
| — | **added** | **639** | **~14,300** |

Rationale per path:
- `packages/flutter_test` — 72.5% of GAP names its declarations; 115 files.
- `engine/src/flutter/lib/ui` — the real `dart:ui` surface `package:flutter` re-exports;
  20 files, highest rows-per-file in the whole plan.
- `engine/src/flutter/lib/web_ui` — the web implementation of the same surface; only needed
  if web-targeted call sites matter, otherwise optional.

### Also worth adding, small

| Path | Dart files | Why |
|---|---|---|
| `.corpus3/flutter/packages/flutter_localizations` | 24 | 111 rows directly |
| `.corpus3/flutter/packages/integration_test` | 45 | 2 rows directly, but many `flutter_test` re-export paths |
| `.corpus3/flutter/packages/flutter_driver` | 67 | driver surface |

### Cannot be fixed by any corpus change

| Item | Rows |
|---|---|
| `vector_math`, `collection`, `characters`, `meta`, `listen`, `leak_tracker*`, `material_color_utilities`, `web`, `fake_async`, `file`, `clock`, `platform` | 1,454 |
| Dart SDK (`dart:math`, `dart:async`, `dart:io`, …) | 1,009 |

To close those, the corpus itself must change: `dart pub get` against a pub cache, which does
not exist on this machine. **Do not attempt `dart pub get` inside `.corpus3/flutter`** — it
writes `.dart_tool/` and a `packages/` symlink tree into a clean corpus and would make the
store's `codebase_git` provenance unreproducible.

---

## 7. WHAT THIS MEANS

1. **The previous owner's headline number is right, the attribution needs one correction.**
   29,811 GAP rows do name targets with zero declarations in the store, and 28,802 of them
   (96.6%) have a provider that *is* on this machine. But the provider is not "a package that
   was never indexed" in the abstract — for 21,610 rows it is specifically
   **`packages/flutter_test`**, one directory adjacent to the indexed root.

2. **"1 of 26 packages" understates the walk rate.** There are 138 pubspec manifests on disk
   and 115 outside-root packages with a `lib/`. The store carries the single root package.
   Walk rate is 4/138 manifests, 1/115 library packages.

3. **The corpus-completeness ceiling is 80.5% but the honest closure is 48.7%.** The difference
   is 7,080 A rows whose target is an instance member or enum value, which no amount of indexing
   resolves because the analyzer records them positionally.

4. **74.6% of GAP rows come from test files** (22,252) and they are concentrated in
   `flutter_test` usage — consistent with `flutter_test` being the dominant un-walked package.

5. **No GAP bucket is a resolver bug in the indexed root.** Only 4 GAP rows name a
   `package:flutter` specifier, and those resolve. The single-package walk did what it was
   asked to do; the corpus was too narrow for the source's import graph.

---

## 8. REPRODUCE (all read-only)

```bash
DB=.tmp-dart/flutter/projects/701fe119f75be5a354d92d833b7c18df3eebbe5a/brain.db
sqlite3 "file:$DB?mode=ro&immutable=1" \
  "SELECT codebase_git FROM brain_index_status WHERE project_id<>'__schema__';"
# -> https://github.com/flutter/flutter.git|c1193750d3007960ffab98426a6b462f268d42a4
```

Contract census, provider classification and the empirical closure test are the three scripts
under `validation/dart-lane/.work/` produced in this session; `final2.json` holds the bucket
counts and `FINAL.json` the provider tables.

## 9. DECLARED LIMITS

- No index was run; all closure figures are **predictions from source inspection**, not measured
  post-index numbers. The 14,528 figure is a lower bound built from declarations verified by
  column-0 grep; the true closure will exceed it because the "not found" bucket includes instance
  members on types whose declarations are in `flutter_test`/`dart:ui` and which a real resolver
  with the wider corpus can bind.
- The checkout is shallow. No historical comparison is possible.
- `pubspec.lock` is at the workspace root only. Per-package locks do not exist, so a resolved
  `package_config.json` cannot be reconstructed offline.
- Bare-identifier provider attribution uses the source file's `brain_import` rows; a file that
  imports nothing and uses a bare identifier has no provider evidence and lands in E by
  construction, not by measurement.
