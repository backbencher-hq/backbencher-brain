# PATT-019 — the page led with code that does not ship

Reference index: SampleApp `7baab08f` (5,744 files / 263,272 symbols), opened
byte read-only, `BB_NO_AUTO_REFRESH=1`. SampleApp was never reindexed.
Host load average during measurement: 16.9–20.9 on 8 cores.

## The three measured states

Each row is the first 30 findings of a default `scope=all` call, grouped by
top-level directory. Every number below is from a live run, not a projection.

| state | what changed | first-30 composition | `lib/` |
|---|---|---|---|
| **pass 0 — the reported defect** | nothing; the tree as inherited | `_dev=26  _local=3  ?=1` | **0** |
| **pass 1 — path-shape demotion** | leading `_`/`.` directories sort last | `database=28  functions=1  ?=1` | **0** |
| **pass 2 — census ranking (shipped)** | rank by the index's own language census | `lib=29  integration_test=1` | **29** |

The `?=1` row in passes 0 and 1 is the `framework-detected` finding, which carries
an empty file path by construction.

**Pass 1 is the important row.** Demoting `_dev/` by path SHAPE moved the noise one
directory over — `database/` is a product-looking name holding 318 archived SQL
migrations (59 under `database/archive/`), and no path rule can know that. The
lesson is in the shipped design: "does this file ship" is a measurement of the
project, not a shape of the string.

## The shipped page (pass 2, first 12 rows verbatim)

```
[warning] god-class @ lib/bloc/ads/ad_discovery_state.dart:35 (90%)
[warning] god-class @ lib/bloc/ads/ad_purchase_cubit.dart:79 (90%)
[warning] god-class @ lib/bloc/ads/ad_purchase_state.dart:121 (90%)
[warning] god-class @ lib/bloc/auth/authentication_bloc.dart:354 (90%)
[warning] god-class @ lib/bloc/business_settings/business_settings_cubit.dart:42 (90%)
[warning] god-class @ lib/bloc/business_settings/business_settings_state.dart:93 (90%)
[warning] god-class @ lib/bloc/business/owner_home/owner_home_cubit.dart:36 (90%)
[warning] god-class @ lib/bloc/business/registration/business_registration_bloc.dart:37 (90%)
[warning] god-class @ lib/bloc/connections/challenge/challenge_control_cubit.dart:10 (90%)
[warning] god-class @ lib/bloc/connections/challenge/challenge_cubit.dart:12 (90%)
[info] orphaned_class @ lib/features/brand/screens/distribution_points_screen.dart:85 (70%)
[info] framework-detected @ integration_test/ems/payouts_e2e_test.dart:0 (60%)
```

## The census that decides it

SampleApp's indexed files by language (from `brain_file`, the same read the
ranking performs):

| language | files | share of code |
|---|---|---|
| dart | 2,336 | 40.7% → **dominant** |
| javascript | 940 | 16.4% |
| markdown | 561 | (non-code) |
| sql | 457 | 8.0% → declarative |
| tsx | 455 | 7.9% |
| typescript | 305 | 5.3% |
| xml | 294 | (non-code) |

The dominant tier is the largest code language plus any language within half its
share (`SAME_TIER_RATIO = 0.5`). Dart at 40.7% is alone in that tier here;
javascript at 16.4% is 0.40 of dart's share, so the Firebase backend's
`functions/*.js` ranks in the next band rather than tying with the app.

**Why the tier exists rather than a flat 10% "primary" band:** the first
implementation used `PRIMARY_SHARE = 0.10`, which made dart AND javascript both
primary. They then tied at 0.90 confidence and the page led with 29 `functions/`
routes and 0 `lib/` — measured, and fixed by the tier.

## The non-Dart direction

The shared `.bb` data directory is read-only for this lane, so a second end-to-end
index could not be built on this host. The cross-language half is therefore
asserted at UNIT level against the REAL census of the `go-tools` corpus
(`<corpus-root>/bb_tests/repositories/go-tools`), counted from disk:

| extension | files |
|---|---|
| go | 1,931 |
| txtar | 91 |
| md | 58 |
| mod | 5 |
| yaml | 3 |
| sum | 2 |
| json | 2 |
| html | 1 |

Gate checks R3/R3b assert that on this census the ranking names `go` primary and
ranks `go/x.go` above `blog/post.md`. **This is unit-level and the limit is
declared**: it proves the ranking function generalises off Dart, and it does NOT
claim an end-to-end Go page was measured. R1 is the end-to-end half and it runs
only when the SampleApp index is present.

## The ranking, in one place

`src/intelligence/patterns/product-rank.ts` — three bands, compared lexicographically:

1. **ancillary** — the first path segment starts with `_` or `.` (`_dev`, `_local`,
   `.copilot-tools`). The project's own declaration that the directory is not the
   product. Language-independent, so it survives `_dev/` being majority JavaScript.
2. **language** — 0 = the dominant tier (measured from the census); 1 = other
   product code; 2 = other code; 3 = declarative/schema languages (`sql`).
3. **legacy** — any segment in `archive`, `legacy`, `deprecated`, `old`, `backup`,
   `vendor`, `vendored`, `third_party`, `external`.

Confidence orders WITHIN a band. Nothing is hidden: every finding is still in the
census and reachable by raising `limit`.

**The deliberate trade:** a 0.9 finding in an archived SQL migration now ranks below
a 0.7 finding in the shipping app. A page whose top is not the project's code has no
value however well-sorted it is, so confidence is no longer the global key.

## Verification

Gate: `validation/tools/bb_patterns/gates/verify-patterns-product-rank.mts` (P7)

```
P7: VERIFIED (11/11 passed, 5 negatives, 0 skipped)   exit 0
```

**Shown RED on a planted mutant** (the product-rank band removed from the merged
sort in `ast/tools.ts`, restoring the pre-PATT-019 ordering), exit **1**:

```
FAIL: R1 the first page is dominated by the project's dominant language (dart, 49.3% of code)
        — 8/29 = 28% — page: _dev/m95_3000_visual_matrix.dart, …
FAIL: R2 no ancillary-directory finding (_dev/_local/.copilot-tools) is on the first page
        — 29 ancillary row(s) of 29
P7: KNOWN-GAP (9/11 passed, 5 negatives, 0 skipped)
```

**The first draft of R4c asserted the wrong direction and was rewritten, not
deleted:** it read `compare(_dev, functions) < 0` while the correct behaviour is
`> 0`. It failed on correct code, which is how the inversion was found.

## Files

| file | change |
|---|---|
| `src/intelligence/patterns/product-rank.ts` | NEW — the census ranking, one measurement shared by every caller |
| `src/intelligence/patterns/rules.ts` | both rule queries select `language` and rank rows by the census before the per-type budget |
| `src/intelligence/patterns/orphans.ts` | orphan candidates ranked product-first between size and path |
| `src/ast/tools.ts` | the merged-census sort and the promotion re-sort both use the same ranking |
| `src/mcp/tools/bb_patterns/handler.ts` | prints `[page-order: …]` so the ordering is declared, not hidden |
