# THE PLAN — from here to certifiable

Written 2026-12-12 17:30, after measuring state at HEAD `278296860` + `5981cd646`.

## The one fact that defines this phase

**Every store predates the guard build.** `dist/` was built at 02:34 and carries all ten guards
(verified by name in the bundle). The stores were written between 12-09 and 12-12 01:08. So:

```
guard                in dist?   in stores?                          rows it would act on
refused-cross-file-contains  YES   kotlin only (1,370)               273 (java 271, c 2)
refused-reflexive-edge       YES   NONE AT ALL                       505
refused-super-self-binding   YES   kotlin only (181)                 0 (already applied where seen)
```

The matrix, measured per store:

| store | cross-file | reflexive | override-self | declared-ext |
|---|---:|---:|---:|---:|
| typescript | 0 | 0 | 0 | 0 |
| java | 0 | 0 | 19,309 | 19,702 |
| go | 0 | 0 | 1,653 | 32,110 |
| kotlin | 1,370 | **0** | 2,702 | 25,862 |
| swift | 0 | **0** | 29 | 3,948 |
| dart | 0 | **0** | 1,337 | 12,307 |
| csharp | 0 | **0** | 767 | 1,946 |
| c | 0 | **0** | 185 | 5,079 |

**778 rows are currently counted as `resolved` that the shipped guards refuse** (505 reflexive +
273 cross-file). TypeScript's row has literally no guard applied — 65 reflexive + 62 implements
self-edges sit in it as resolved.

## Phase 1 — Re-post every store (the whole point)

`bb index --post` re-runs the **relationships phase only, no re-parse** — and that is the phase every
one of these guards lives in. It is the cheap remediation, not a rebuild.

```bash
# one at a time, NEVER concurrently, with no dist/ build running anywhere
BB_DATA_DIR=<lane>/<data-dir> ./bin/bb index <corpus> --post
```

Order, worst-first by rows the guards would act on:
1. **typescript** — 0 guards applied, biggest store (1,108,789 edges)
2. **java** — 273 fixable
3. **kotlin** — 405 reflexive
4. **dart** — 6 reflexive, but 29,811 corpus-boundary GAP
5. **swift**, **c**, **go**, **csharp** — small counts, but needed for the matrix to be uniform
6. **R** — currently mid-rebuild with 0 relationships and a stale lock from 00:32

**Pre-flight for each:** `dist/` mtime must be OLDER than run start, and no other index may be
running. That exclusion is the thing that has broken two reindexes (§22) and it is still a
convention, not a lock.

**Acceptance for this phase:** the guard matrix shows non-zero `reflexive` and `cross-file` in the
stores where the population exists, and the fleet contract still PASSES after each re-post.

## Phase 2 — Certify languages against the ten criteria

Once stores carry the guards, each language gets the strict reading the R lane pioneered. Kotlin is
first in line (7 of 10 before, with 1/5/7 failing exactly on the population Phase 1 removes).

**No language is certifiable until Phase 1 lands.** Every "DONE" claim before that would rest on
rows the code already refuses.

## Phase 3 — The remaining structural work, in value order

| # | item | why it matters | owner |
|---|---|---|---|
| 1 | **Dart corpus boundary** — 28,345 of 29,811 GAP rows name packages never indexed (1 of 26 on disk) | largest single GAP in the fleet, and it is a corpus job not a resolver job | dart lane |
| 2 | **Go in-module imports** — 5,119 rows name a package = every `.go` file in a directory | needs a package symbol; MUST NOT be fabricated | go lane |
| 3 | **R ggproto re-measure** — 121 extends edges implemented, never measured in a store | converts a projection to a measurement, and R is the lowest coverage at 16.3% | r lane |
| 4 | **C# 30.2%** — lowest in the set, and its row only became visible this round | 10,877 GAP, never worked | csharp lane |
| 5 | **JavaScript reindex** — degraded to 2,994 resolved by a mid-run `dist/` rebuild | the GAP 7,425 → 2,988 claim is still a projection | js lane |

## Phase 4 — Make the hazards structural, not conventional

Three things have each cost real work:
1. **`dist/` rebuild vs concurrent index** — broke two reindexes. Needs a lock file or a
   single-writer rule enforced by `bin/bb` itself.
2. **Stale `dist/` silently reproduces old numbers** — a source fix is invisible until
   `npm run build`, with no warning. `bin/bb` should refuse to run an index when `src/` is newer
   than `dist/`.
3. **`git add <file>` stages other agents' paths** — put a phantom module in HEAD once, so HEAD
   did not build. Every commit verifies `git diff --cached --name-only` and re-checks that HEAD
   resolves.

## Phase 5 — Push

HEAD is **453+ commits ahead of `origin/main` and nothing has been pushed.** This risk has already
survived two machine-level incidents (a full disk, and a 14-hour gap). Pushing is not optional cleanup
— it is the only thing that makes 13 rounds of work survive a third.

## What I would NOT do

- **Not re-parse for this.** `--post` is sufficient and a full rebuild costs hours per store on a box
  that has been oversubscribed all campaign.
- **Not chase coverage numbers.** GAP fell 174,986 → 115,398 by *declaring externals that were
  already provable*, not by resolving anything. That was correct work, but the next gains cost more
  and the ten criteria are what matter.
- **Not fabricate a Go package symbol** to close 5,119 rows. A pick among 117 equal candidates
  presented as a resolution is exactly the class of defect this campaign exists to remove.

---

# ARE WE DOING BETTER THAN THE PREVIOUS AGENT? — answered with numbers

Two questions were asked: are we covering the WHOLE rather than a part, and do we cover the entire
denominator. Both are answerable from the registry, not from opinion.

## The denominator, side by side

The previous campaign's defect was not laziness. It was that it published a wrong-rate over a
*sample* of a language and never said so: **"javascript 4.61% wrong" was 108 wrong of 2,341 resolved
rows, out of 54,587 edges, with 1,527 of those 2,341 UNVERIFIABLE.** Judged fraction: **1.49%**.

| | previous campaign | this campaign |
|---|---:|---:|
| rows actually JUDGED (ok+wrong) | **2,341** (one language) | **1,252,325** (14 languages) |
| multiple | 1x | **535x** |
| UNVERIFIABLE counted as healthy | **yes**, 1,527 of 2,341 | **no**, excluded from the denominator |
| rate published without its population | **yes** | **refused by contract** |
| languages with a whole-population verdict | 1 | **14** |
| edges in scope | 54,587 | 3,218,896 |

## The per-language judged populations (registry, not memory)

```
typescript  665,633 decided      1 wrong    0.000%
java        204,958              1          0.001%
kotlin       99,968              0          0.000%
c            93,871             62          0.066%
go           93,131            756          1.005%
csharp       30,135              1          0.003%
solidity     26,962             34          0.128%
rust         16,932              3          0.020%
ruby          9,281            424          8.770%   <- worst honest rate in the fleet
scala         6,928              1          0.015%
swift         3,804             75          2.010%
r               722              7          0.970%
```

**Fleet: 1,252,325 decided, 1,365 wrong, 0.109%.** Every one of those is a whole-population figure
with its denominator stated, and every one passes the contract `edges = resolved + external +
by_design + GAP`.

## But the honest answer has two halves, and the second one matters

**Better on the denominator: decisively.** 535x more rows judged, UNVERIFIABLE no longer counted as
healthy, and the arithmetic now refuses to close if a bucket is missing.

**NOT yet better on completeness of the work.** Three gaps I measured today rather than assumed:

1. **Every store predates the guard build.** 778 rows are still counted `resolved` that the shipped
   guards refuse (505 reflexive + 273 cross-file). TypeScript's row had **zero** guards applied when
   this was measured — 65 reflexive + 62 `implements` self-edges sat in it as resolved.
2. **TypeScript indexed 7,866 of 8,575 corpus files (91.7%).** The 709 missing are parse timeouts,
   not a fragment — but they are a real 8.3% hole in the denominator and must be stated on the row.
3. **Duplicate stores exist** (484 `brain.db` on disk). Kotlin has a 485,361-edge copy at
   `.tmp-kverify/` against the 152,869-edge store in use — verified to be the SAME corpus
   (144,288 vs 144,291 Kotlin edges), so the row is not understated, but the duplication is a trap
   for anyone picking a store by size.

## The distinction that decides whether we repeat the old failure

The old campaign had a correct measurement of a slice and presented it as a language. Our risk is the
same shape from the other direction: a correct *contract* over a population that is missing rows the
code already knows are wrong.

**So: no language gets certified until a store carries the guards.** That is Phase 1, and it is why
the plan re-posts before it certifies.
