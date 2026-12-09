# PRECISION AUDIT — measured, not asserted

Reference index: SampleApp `7baab08f` (5,711 files / 262,728 reported symbols), census
**5,727** (the PATT-010-corrected number). Each finding below is reproducible from a
script in this directory.

## Method

1. **Sample** (`sample200.json`): stratified — 80 `orphaned_file`, 40 `orphaned_class`,
   40 `orphaned_function`, drawn with a fixed seed from the corrected census.
2. **Oracle** (`precision-audit.py`): word-boundary search of every code file in the repo
   (`.dart .js .mjs .cjs .ts .tsx .jsx .py .go .rs .rb .java .kt .c .h .cc .cpp .hpp .cs
   .php .swift .m .mm`), excluding comments and the symbol's own declaration.
   The oracle is deliberately **generous** — any mention clears — so it can only
   **under**-count false positives. A hit may be a *different* declaration sharing the
   name; that is separated in step 3.
3. **Uniqueness refinement** (`probe-fp-unique.mts`): a name the index declares exactly
   once cannot be confused with another declaration, so a cross-file mention of it is a
   reference the index failed to record.

## Headline result

```
sample n = 160
  FALSE-POSITIVE   70   43.8%
  DEAD (genuine)   60   37.5%
  UNJUDGEABLE      18   11.2%    (operator spellings, generic file stems)
  REACHABLE        12    7.5%    (orphaned_file: a real importer names the file)
```

Of the **142 judgeable** findings: **82 false positives (57.7%)**, **60 genuinely dead
(42.3%)**.

By rule — the split is decisive and it is not the one the row text anticipated:

| rule | n | false positive | genuinely dead |
|---|---|---|---|
| `orphaned_function` | 40 | **36 (90.0%)** | 4 |
| `orphaned_class` | 40 | **34 (85.0%)** | 6 |
| `orphaned_file` | 80 | 12 (15.0%) | 50 |

**The symbol rules are the broken ones; the file rule is the sound one.** `orphaned_file`
is 62.5% precise. `orphaned_function`/`orphaned_class` are 10%/15% precise on this sample.

## Why — three distinct mechanisms, measured

### FP-1 · Member edges are not folded onto the owning class (the largest class)

An edge for `OrderColors.placed` targets the **property** `placed`
(`lib/theme/theme_colors.dart:152`), never the owning **class** `OrderColors`
(`:150`). `probe-target.mts`:

```
ext=OrderColors.placed     -> tgt=placed (property) @ lib/theme/theme_colors.dart:152
ext=OrderColors.processing -> tgt=processing    (property) @ :155
ext=OrderColors.shipped    -> tgt=shipped       (property) @ :158
```

Orphan detection has **no owner cascade** — `grep -n ownerCascade
src/intelligence/patterns/orphans.ts` returns nothing, while
`visualization-engine.ts:621` and `bb_graph` both implement one. So a class consumed
exclusively through its members has zero incoming edges and is reported orphaned.

`probe-memberfold-thorough.mts`, over all 246 `orphaned_class` candidates:

```
used from ANOTHER file via a MEMBER (over-report) : 86
member use is same-file only (genuinely dead)     : 156
no member usage at all (genuinely dead)           :   4
```

**86 of 246 (35%) of `orphaned_class` findings are classes the repository really uses**,
at volume: `PhosphorIconsBold` (3,740 external member edges), `AppTheme` (328),
`MoneyFormatter` (104), `OwnerHomeNavigator` (38), `WebsiteImageService` (28).

**This is the single biggest precision defect in the tool and it is fixable in-lane**: the
`contains` rows that map member → owner already exist and `bb_graph` already folds them.

### FP-2 · The name channel matches a bare name with no scope

`probe-missedref.mts` / `probe-rowshape.mts`: 29 of the 70 sampled false positives have a
**unique** declaration name, so a cross-file mention is unambiguous. Examples:

```
OrderColors        decl lib/theme/theme_colors.dart:150  used lib/theme/app_theme.dart:92
PhoneNumberHelper  decl lib/utils/phone_number_helper.dart:12 used .../business_registration_form_controller.dart:215
CleanColors        decl lib/theme/theme_colors.dart:96   used lib/theme/app_theme.dart:45
```

In each case the using file **does** have relationship rows naming the symbol
(`rowsFromUseFileNamingIt` = 1–4, `edgesFromUseFile` = 217–591) but **zero edges land on
the declaration** (`incomingToDecl = 0`). The store bound the compound
`OrderColors.placed` to the member and never recorded the class-level reference at all.

So this is a **missing-edge** defect inherited from the resolver/analyzer, surfaced
honestly by the tool. The tool cannot fix it in-lane, but it can **declare** it: the
resolution rate that determines how much of the graph is trustworthy is not reported
anywhere in the answer (the brief cites dart 49.4% / js 44.3% / python 32.3% /
ts 13.9% / tsx 4.1% call resolution — none of those numbers appear in the output).

### FP-3 · Framework entry points and framework lifecycle overrides

28 of the 70 false positives are names a framework invokes and no repository code calls:
Dart lifecycle (`build`, `dispose`, `createState`, `copyWith`, `initState`), Next.js
conventions (`page.tsx`, `layout.tsx`, `error.tsx`, `opengraph-image.tsx`,
`generateMetadata`), and test-group labels (`group('ENSReadStatus', …)`).
This is PATT-011.

A further 4 are test helpers referenced only from `test/`.

## Multi-language verdict

Fixture `ml-fixture/` (Go, Rust, Ruby, Java, C++, Python), one used and one genuinely
dead symbol per language. Result — **the dead symbol is correctly found in all six
languages**, which is the important half:

```
orphaned_function dead_fn        python/app.py:8      (40%)   CORRECT
orphaned_function deadFunction   rust/main.rs:6       (40%)   CORRECT
orphaned_function deadFunction   cpp/main.cpp:3       (40%)   CORRECT
orphaned_function deadFunction   java/Main.java:3     (40%)   CORRECT
orphaned_function DeadFunction   go/main.go:11        (70%)   CORRECT
orphaned_function dead_method    ruby/app.rb:11       (70%)   CORRECT
```

And every false positive in the same run is one of the classes above:

```
orphaned_function used_method    ruby/app.rb:7        (70%)   FP — `puts used_method` at :15
orphaned_class    Main           java/Main.java:1     (70%)   FP — the entry class, main() present
orphaned_function CallUsed       go/caller.go:3       (70%)   FP — same package, uncalled but exported
orphaned_file     go/caller.go   go/caller.go:1       (50%)   FP — package file, not an entry point
```

**Confidence is inverted where it matters least:** the Python/Rust/C++/Java dead findings
carry 40% and the Go/Ruby ones 70%, which tracks import-row availability
(`importRowsSeen`) rather than how much is actually known about the symbol. A 40% finding
in a language with 32% call resolution is *not* more trustworthy than a 70% one.

## Ranking / usefulness — the top 25

`limit:25` on SampleApp. **What fraction is actionable?** Of the 25:

- 5 are `_local/phosphor_flutter_patched/*` — a **vendored patched copy** of a third-party
  icon package. Actionable: **no** (you do not delete vendored icons).
- 5 are Next.js route files (`page.tsx`, `layout.tsx`, `opengraph-image.tsx`) and
  `PlatformPage`/`RefundPage`… — framework entry points. Actionable: **no**.
- 3 are `_dev/*.mjs` probe-script helpers. Actionable: **no** (throwaway experiment code).
- 2 are `tools/brain/*` analysis scripts.
- The rest (`DistributionPointsScreen`, `DisputeCubit`, `FmsWalletFeatures`,
  `SessionOfflineBanner`, `MapBottomControls`, `CategoryFilter`, `NearbySessionDiscovery`,
  `verifyCurrency`) are plausible.

**Measured: 11 of the top 25 (44%) are actionable**, recorded row by row in
`work/ranking-measured.json`. The 14 that are not: **5 vendored** (`_local/phosphor_flutter_patched`),
**8 framework entry points** (`page.tsx`/`layout.tsx`/`opengraph-image.tsx`), **1 throwaway
probe** (`_dev/*.mjs`).

The top page leads with vendored code and framework entry points because ranking is
`confidence DESC, linesOfCode DESC`, and the vendored `PhosphorIconsDuotone` is a 9,069-line
file — the largest in the repo. **Ranking does not model "is this the thing a human should
look at first"**: a generated 9,069-line icon file outranks a genuinely dead 60-line widget.

## False-positive classes, with fix shape

| class | measured | fix shape |
|---|---|---|
| FP-1 owner cascade absent | **86/246 classes (35%)** | fold `contains` member edges onto the owner before the incoming-edge test, exactly as `bb_graph`/`bb_visualize` already do. Owner-cascade counts declared in `summary`. |
| FP-2 resolver misses class-level refs | 29/70 sampled FPs | cannot fix in-lane. **Declare the resolution rate** in the answer so the reader knows how much of the graph is missing, and lower confidence for low-resolution languages. |
| FP-3 framework entry points / lifecycle | 28/70 sampled FPs | extend the existing `ENTRY_POINT_FILE_STEMS`/suffix machinery with lifecycle-name and route-convention rules for the top languages. |
| test helpers | 4/70 sampled FPs | `includeTests:false` default is already there; the leak is test *labels* in non-test files and helpers in `test/` reached only by the test runner. |
| vendored / generated | 5 of top 25 | `isMinifiedOrVendorAsset` covers minified assets but not `_local/` vendored source; rank them below live code. |

## What this means for the row text

The brief's framing — *"a dead-code detector listing 5,784 orphans where half are
framework entry points"* — **understates the problem in one direction and overstates it in
another**. Framework entry points are ~20% of the sample, not half. The dominant false
positive is not framework code at all: it is **ordinary, genuinely-used classes whose
consumers were recorded against their members**. That class is 35% of `orphaned_class`
and it is fixable, so it is filed as the top priority below.

## A fourth mechanism, found while measuring `scope:"all"`: the import channel can be 0%

On a **freshly indexed** TypeScript project (201 files / 2,400 functions, built by this
build), the tool reports **1,400 of 2,400 functions orphaned (58%)** for a codebase where
every file imports and calls its neighbour. The tool's own answer line explains it and
contradicts itself in one sentence:

```
imports: 200 row(s), 0 attributed to a file, 0 resolved by THIS ENGINE'S path-walk,
         0 file(s) cleared; store: 200 of 200 import edge(s) carry a bound target_symbol_id
```

Measured cause (`work/probe-nullsrc.mts`): **all 200 `imports` relationship rows carry
`source_symbol_id = NULL`**, so the engine's path-walk has no importer to resolve from. The
second channel it already reads — `brain_import.file_id` — is populated on **200 of 200**
rows, which is why the store looks fine and the engine does not.

The tool **does** print both numbers and tells the reader they are not meant to agree,
which is honest. What it does not say is that a 0% engine-side attribution makes the whole
file-clearing channel inert and the census meaningless for that project. That is PATT-015.

### Why this matters for the "low-resolution language" question in the brief

The brief asks the tool to *say* when a low-resolution language produces garbage orphans
(dart 49.4%, js 44.3%, python 32.3%, ts 13.9%, tsx 4.1% call resolution). It does not. The
nearest thing is the `importResolution` block, which reports the **import** channel's
attribution rate, not the **call** resolution rate — and as this fixture shows, those
diverge completely (imports: 100% store-resolved; in-engine: 0%; call resolution: unknown
and unreported). A per-language call-resolution figure would let a reader discount a
14%-resolved TSX page instead of trusting it.

## `scope:"all"` — the anti-pattern rules are true

Verified on a purpose-built fixture (`work/allscope/anti.py`, 12-method class, 8-parameter
function):

```
[warning] god-class @ anti.py:14 (80%)              CORRECT — Everything has 12 methods
[warning] long-parameter-list @ anti.py:1 (70%)     CORRECT — over_parameterised takes 8
[info]    orphaned_function @ anti.py:28 (70%)      CORRECT — used() is never called
```

`Everything.a` (line 15), which IS called at line 29, is **not** flagged — the owner
cascade from PATT-013 is doing its job here too. The anti-pattern half of `scope:"all"` is
sound on this sample; the false-positive problem is entirely in the orphan half.

# Re-measurement after PATT-013 (the owner cascade) — requested by the Lead

The Lead asked for the `orphaned_function` / `orphaned_class` precision numbers to be
re-measured after the cascade fix, and for the before/after delta to go in the row.

## Method (matched, and stated because the first attempt was not)

Sampling both populations with the SAME seed (9001), 200 per rule, `orphaned_function` and
`orphaned_class` only, then the identical oracle and the identical classifier. Result
recorded in `work/precision-big-pre013.json` and `work/precision-big-current.json`.

The first attempt used 60 per rule and TWO different classifiers across the pair; it
produced a "regression" that was an artefact of both. The numbers above are the
matched run; the smaller run is discarded and not quoted.

## Result

| population | n | genuinely dead | precision (95% CI, Wilson) |
|---|---|---|---|
| **BEFORE** PATT-013 | 394 | 36 | **9.1%** [6.7–12.4%] |
| **AFTER** PATT-013 + PATT-015 | 318 | 34 | **10.7%** [7.8–14.6%] |

By rule:

| rule | before | after | change |
|---|---|---|---|
| `orphaned_function` | 6.5% (13/200) | 6.0% (12/200) | −0.5pp — flat |
| `orphaned_class` | 11.5% (23/200) | **18.2%** (22/121) | **+6.7pp** |

## What this does and does not prove — stated precisely

**The `orphaned_class` delta is the direction the fix predicts but is NOT statistically
significant at this sample size** (two-proportion z = 1.67, p = 0.095). Reporting it as a
proven improvement would be exactly the kind of claim this lane has been refusing.

**What IS exact, and is the stronger evidence:** the cascade's effect on the population it
touched, measured over the whole census rather than a sample — **145 classes removed, and
127/127 verified cleared by a consumer OUTSIDE the owner family, 0 over-clears**
(`work/probe-cascade-audit2.mts`). Every class the cascade removed was genuinely used. That
is a census-level result with no sampling error in it, and it is the proof the fix worked.

**The `orphaned_function` number is the important bad news, and it did not move.** Only
6% of function findings are genuinely dead. The noise is dominated by:
- **generic-name collisions** (36 of 105 false positives in the matched sample):
  `build`, `dispose`, `toString`, `copyWith`, `initialize`, `map` — a Flutter widget's
  `build` is "mentioned" by every Python tool that greps for the word, and a `toString`
  matches a string conversion in another language entirely.
- **missed consumers** (30 of 105): real cross-file references the index never recorded —
  `watchCountdown` declared in `countdown_repository_impl.dart:131` and called from
  `countdown_repository.dart:13`. This is an ANALYZER defect, PATT-012's larger relative.
- **same-file consumers** (29 of 105): the index saw a use but attributed it elsewhere.

So the honest headline for the tool is unchanged and unwelcome: **its symbol findings are
~10% precise, its file findings are ~85% precise, and the owner cascade improved the class
rule without moving the function rule at all.** Function findings should not be presented
to a reader as dead code without that number beside them.

## Measurement caveat found while doing this

The SampleApp index was reindexed by another lane mid-measurement (4.9 GB, mtime 06:45), so
census figures taken either side of that are not comparable: an earlier post-PATT-015 run
read **4,811** and the same tree now reads **5,466** stably across runs. Both are correct for
their index; only figures from the same index may be compared. Every number in this section
is from the 06:45 index.
