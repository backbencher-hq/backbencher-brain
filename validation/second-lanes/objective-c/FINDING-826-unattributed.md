# FINDING — the "826 unattributed rows" were an instrument bug, not a scope problem

**Lane:** objective-c · **Store:** `.tmp-objc/projects/51ea7a33867badeee4cc700e5215fec9c08a4bfa/brain.db`
**Corpus:** `<corpus-root>/bb_tests/repositories/afnetworking` (120 files, 2,113 symbols, 9,211 relationships)
**Probe:** `validation/second-lanes/objective-c/probe-826.ts` (read-only; replays both attribution arms side by side)
**Instrument:** `validation/second-lanes/instrument/denominator.ts`

## Verdict in one line

**Instrument problem, not a scope problem.** All 826 rows are real file-level edges whose source files the
store holds, and **826 of 826 are claimed by a language** — 807 of them Objective-C. Not one is outside the
objective-c population. Nothing was excluded; the denominator was counting the wrong thing on two axes at once.

## Why the two arms disagreed — the crux

`detectLanguageFromPath` is **filename-only**. For `.h` — the one extension shared by C, C++ and Objective-C —
the indexer calls it **with the file's content** and sniffs `@interface`/`@protocol`/`@implementation`
(`language-detection.ts`: `if (ext === "h" && content)`). Called with a path and no content it falls through to
`EXTENSION_LANGUAGE` and answers **`c`**.

The instrument mixed the two. ARM 1 attributed *symbol* rows through the router and *file-level* rows through the
router too, while ARM 2 scoped symbol rows by `f.language` — the **stored, content-aware** verdict. So on a store
whose headers are Objective-C the arms measured **different populations of the same rows**, and the delta was
exactly the header rows:

| language | arm 1 (router, no content) | arm 2 (`f.language`) | delta |
|---|---|---|---|
| objective-c | 7,560 | 7,853 | **+293** — symbol rows on `.h` files the store stores as objective-c |
| c | 546 | 253 | **−293** — 293 C rows arm 1 invented out of Objective-C headers |

The store holds 26 `.h` files as `objective-c` and only 5 as `c` (293 symbol rows + 252 file-level rows on `.h`).

A second, independent defect supplied the "and **no language claims them**" half of the claim:
`unattributedRowsSql` is `NOT EXISTS (SELECT 1 FROM brain_symbol _us WHERE _us.id = r.source_symbol_id)`, and for a
NULL `source_symbol_id` that subquery matches nothing, so the predicate is TRUE. Conjoined with
`source_symbol_id IS NULL` the whole expression **reduces to `source_symbol_id IS NULL`** — it counts every
file-level row and asserts nothing about language. 826 was a raw file-level count mislabelled as an unclaimed one.

## The 826 rows, grouped

Split by `source_symbol_id`: **826 NULL / 0 dangling** (no stale `source_symbol_id` anywhere). No single
relationship type — 7 kinds, and 620 of 826 are the file-level quartet:

| group | kind | stored language of the source file |
|---|---|---|
| 221 | `references` | 826 total → **objective-c 807**, swift 11, ruby 4, c 2, markdown 2 |
| 219 | `imports` | (by extension: `.m` 557, `.h` 252, `.swift` 11, no-ext 4, `.md` 2) |
| 208 | `part_of` | |
| 171 | `exports` | |
| 4 / 2 / 1 | `calls` / `uses` / `instantiates` | |

All 826 are **file-level** (by construction — that is the population). None is a stale row: every id parses
(0 unparsed of 826) and every source path is held by the store. The json (25 files) and markdown (6 files)
hypothesis is **wrong** — only 2 of the 826 rows come from a `.md` file; json contributes **zero** file-level rows.

## What was fixed (both in `validation/`, no store or analyzer change needed)

1. **`languageOf` — one routing axis for both arms.** The store's `brain_file.language` is the FIRST authority
   (it is the indexer's verdict, content included); `detectLanguageFromPath` is the FALLBACK for paths the store
   no longer holds (a stale row whose path still routes). ARM 1's two loops and ARM 2's file-level filter all call
   it, so the arms stay independent where independence matters — the classification predicates the cross-check
   exists to test — and can no longer drift on routing.
2. **`unattributed` now means what it says.** It enumerates the file-level rows that `languageOf` genuinely does
   not route (unparsable id, or a path neither stored nor routable), grouped by language, instead of counting all
   826. The doc comment names the NULL trap in the taxonomy predicate it was built on.

## After the fix — objective-c

```
edges 8,103 = resolved 2,366 + external 0 + by_design 2,916 + residual-policy 0 + gap 2,821
coverage 29.2% RAW · 29.2% net of external
contract: closes   cross-check: agrees
verdict: POPULATION-NOT-QUOTABLE  (2,821 rows carry no bindingPolicy, no isExternalTarget and no externalReason)
unattributed: 0
```

The verdict moved from **INVALID** to **POPULATION-NOT-QUOTABLE**: the arms now agree and the contract closes, so
the population is measurable — but the **2,821 GAP rows are a real, separate analyzer finding**, not this bug. They
were GAP before the fix too (2,586 of 7,560); attribution added 337 header rows to the population and 235 to GAP.
Quoting coverage for this lane is still blocked, now for the honest reason.

No regression: `.tmp-c-family/falsify/brain.db` and `.tmp-ruby-gate/brain.db` both keep `cross-check: agrees`,
`contractFailed: false`, `unclaimed: 0` across every language. `npx tsc --noEmit` → **0**.

## Note for any lane that re-reads this number

The lesson is not ".h". It is that **a store's `language` column and a filename router are two different claims**,
and the denominator was silently using both. Any lane whose corpus has an ambiguous extension will see this same
`DISAGREES`; the arms now share `languageOf`, so the router is never again consulted as a second opinion on a file
the store already classified.
