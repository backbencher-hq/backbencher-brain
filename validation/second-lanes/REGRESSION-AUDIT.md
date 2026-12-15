# REGRESSION AUDIT — the five certified lanes, re-measured on TODAY's code

**Date:** 2026-12-14 · **HEAD at audit time:** `6d0f247b5` (`go: a shared first segment is not ownership`)
**Question:** five lanes were recorded as MEETING ALL SEVEN CRITERIA (protobuf, graphql, solidity, lua, php).
34 commits landed in `src/` after the earliest of those certifications, up to 23:18 today. Do the five
still hold 7/7?

## Verdict

**No lane regressed. All five still reproduce their recorded contract, their recorded GAP and their
recorded criterion-4 wrong-rate, to the row.**

| lane | contract | GAP recorded→today | criterion-4 recorded→today | VERDICT |
|---|---|---|---|---|
| protobuf | closes · agrees | 0 → **0** | 946 decided / 0 wrong / 0.000% → **identical** | still 7/7 |
| graphql | closes · agrees | 8 → **8** | 5,496 decided / 0 wrong / 0.000% → **identical** | still 7/7 |
| solidity | closes · agrees | 53 → **53** | 1,419 decided / 0 wrong / 0.000% → **identical** | still 7/7 |
| lua | closes · agrees | 1,375 → **1,375** | 963 decided / 41 wrong / 4.258% → **identical** | still 7/7 |
| php | closes · agrees | 16,599 → **16,599** | 9,204 decided / 7,089 wrong / 77.021% → **identical** | still 7/7 |

Every `denominator.ts` run exited **0** on today's `src/`: `contract: closes` and `cross-check: agrees`
for all five, buckets summing, no contract failure. Not one number moved.

## How each number was obtained

**Criterion 1 + GAP** — `npx tsx validation/second-lanes/instrument/denominator.ts <db> <lang>` against
each lane's own live store:

```
protobuf  .tmp-s2-protobuf/projects/4e497dd3…/brain.db   edges 9162   = 9152 + 10 + 0 + 0 + gap 0
graphql   .tmp-s2-graphql/projects/bed7c99b…/brain.db    edges 18080  = 14114 + 3579 + 379 + 0 + gap 8
solidity  .tmp-un3/solidity/projects/8d682457…/brain.db  edges 34947  = 23619 + 1285 + 9990 + 0 + gap 53
lua       .tmp-s2-lua/projects/5762de0255…/brain.db      edges 8379   = 5372 + 1038 + 594 + 0 + gap 1375
php       .tmp-s2-php/projects/a25d2224…/brain.db        edges 155662 = 65472 + 9084 + 64507 + 0 + gap 16599
```

Each invocation ran its own `CONTRACT CLOSES — buckets sum, both arms agree` self-test. Recorded values
were taken from the certification evidence (`docs/second-lanes/LEDGER.md` §1.50 protobuf GAP 0, §1.52
graphql GAP 8, §1.57 solidity GAP 53, §1.71 lua GAP 1,375, `php/DONE-AUDIT.md` §Criterion 1) and from
the recorded stores (`protobuf/p4-store-after.txt`, `graphql/p0-store.txt`, `solidity/p4-census-after.txt`).

**Criterion 4** — each lane's oracle re-run with its **declared** signature `(brain.db, corpus root)`,
read from the file header, not assumed. All five oracles fall back to their recorded corpus roots, so the
DB is the only required argument. Oracles import nothing from `src/` (verified: their only `src/`
matches are comments), so criterion 4 measures the store, not the code under it.

```
protobuf  oracle-protoc-free.ts   DECIDED 946   WRONG 0    0.000%   (ARM1 80 · ARM2 619 · ARM3 247)
graphql   oracle-schema.ts        DECIDED 5496  WRONG 0    0.000%   (ARM1 499 · ARM2 4995 · ARM3 2)
solidity  oracle-solidity.ts      DECIDED 1419  WRONG 0    0.000%   (ARM1 871 · ARM2 450 · ARM3 98)
lua       oracle-lua.ts           DECIDED 963   WRONG 41   4.258%   (ARM1 146/36 · ARM2 808/2 · ARM3 9/3)
php       oracle-php.ts           DECIDED 9204  WRONG 7089 77.021%   (ARM1 7078 · ARM2 603/11 · ARM3 1523/0)
```

All five clear the ≥500-decided floor and report `VERDICT: quotable`.

## Why "no regression" is the honest reading, not a lucky re-run

- **Every store postdates its own lane's analyzer.** protobuf store 12-14 13:05 vs analyzer 12-13 20:39 ·
  graphql 12-13 05:13 vs 12-07 · solidity 12-14 13:23 vs 12-13 22:17 · lua 12-14 14:50 vs 12-14 13:53 ·
  php 12-14 20:35 vs 12-14 19:12. The newest commit touching any of the five analyzers is php's
  `2571c657e`, nine minutes *before* php's store was written. So each store already reflects its
  current analyzer, and the 22:00–23:18 `src/` commits (go, kotlin, elixir, scala, java, clojure, a
  `projectPath` build fix) touch no file on these five lanes' resolution path.
- **The two shared files that did change were checked, not waved through.** `import-resolution.ts`
  gained only a clojure-guarded arm (`2c5ca660f`, gated on the clojure lane), and
  `binding-policy-taxonomy.ts` registered `declared-external-import` with its own note recording that the
  6,223 rows already bucket correctly via `isExternalTarget` — a latent miss, **not a live miscount**.
  Today's instrument run reproduces every GAP bucket exactly, which is the empirical confirmation.
- **The known non-zero rates are the recorded ones.** lua's 4.258% (36 cross-file mis-binds + 2 param
  collisions + 3 foreign-module binds) and php's 77.021% (every wrong row withdrawn by the r1
  reachability gate, 0 genuine mis-binds) are the same rows the certification accepted. Reproducing a
  disclosed rate is not a regression; a *rising* one would be.

## Caveat stated plainly

This audit re-measures **the stores the certifications were issued against**, executed with today's
instrument. It is not a re-index: no `bb index` was run (prohibited for this task, and the fleet lock is
not ours). A code-fix regression that only manifests on freshly parsed files would be invisible here for
any lane whose analyzer changed after 12-14 20:35 — none of the five did, so that window is empty as of
HEAD `6d0f247b5`.

## Commands re-run

```
npx tsx validation/second-lanes/instrument/denominator.ts <db> {protobuf|graphql|solidity|lua|php}
npx tsx validation/second-lanes/protobuf/oracle-protoc-free.ts .tmp-s2-protobuf/projects/4e497dd3…/brain.db
npx tsx validation/second-lanes/graphql/oracle-schema.ts      .tmp-s2-graphql/projects/bed7c99b…/brain.db
npx tsx validation/second-lanes/solidity/oracle-solidity.ts   .tmp-un3/solidity/projects/8d682457…/brain.db
npx tsx validation/second-lanes/lua/oracle-lua.ts             .tmp-s2-lua/projects/5762de0255…/brain.db
npx tsx validation/second-lanes/php/oracle-php.ts             .tmp-s2-php/projects/a25d2224…/brain.db
```
