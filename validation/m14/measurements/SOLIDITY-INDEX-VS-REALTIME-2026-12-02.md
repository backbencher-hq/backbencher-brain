# solidity: the INDEX-ASSISTED arm and the index-less arm disagree, and the indexed one is production

Found by the solidity lane, preserved by the Lead when its session died. **This is the most consequential
measurement of wave 4 so far**, and it is not a defect in the analyzer — it is the difference between the
population the gate measured before and the one production actually runs.

## The two runs, same 420 files

| type | index-less | **indexed** | delta |
| --- | --- | --- | --- |
| `calls` | 6,700 · **4,561 resolved** · 941 amb(decl) · 203 amb(kind) | 6,587 · **5,075 resolved** · 314 amb(decl) · 58 amb(kind) | **−113 edges, +514 resolved** |
| `extends` | 588 · 550 · 38 unres | 488 · 450 · 38 unres | **−100 edges** |
| `decorates` | 31 · **31 resolved** | 144 · **144 resolved** | **+113 edges** |
| `uses` | 17,809 · 8,032 · 783 amb · 634 amb(kind) · 103 unres | *identical* | 0 |
| `imports` | 931 · 0 · 931 extOK | *identical* | 0 |
| `references` | 1,448 · 1,377 · 33 · 7 · 38 | *identical* | 0 |

## ★ Why the indexed arm is the one that matters

The gate says so itself:

> *"project index: **USED** — 1 repo index(es) (1 built, 0 from cache, 0 damaged) over 420 file(s) …
> Passed as `{ projectIndex }` exactly as `pool-worker.ts` parse_batch does. **INDEX-ASSISTED POPULATION**,
> and the distinction is not academic: with the index IN, cross-file base resolution and the widened
> type-visibility gate are measured. **THE GATE'S PROJECT-INDEX POPULATION** is clojure, cpp, dart, fsharp,
> java, javascript, protobuf, python, ruby, scss, **solidity**, typescript … **for those, this population IS
> production's**; for every other language the analyzer is parsed with NO context and behaves as this run's
> `--index-less` arm does."*

⇒ **solidity is one of eleven languages where production builds a real project index.** So:
- the **indexed** numbers are what the product actually does;
- the **index-less** numbers are what the gate measured before;
- and every solidity figure quoted before today is an **index-less** figure describing a code path
  production does not take for this language.

**This is the first time in the campaign that a lane's baseline was wrong in the DIRECTION OF BEING WORSE
THAN PRODUCTION.** Four waves of lanes have had their numbers corrected downward; solidity's real `calls`
resolution is **5,075, not 4,561** — 11.3% better than the figure the lane was briefed with.

## The 113 is not a deletion — and the lane said so before it died

Its closing reasoning, preserved because it is correct and it is the thing to finish:

> *"Rewrites happen after emission, so no post-hoc deletion. The 113 must come from parse differences — the
> indexed run builds indexes and may skip/dedupe differently. Let me measure which rows vanished."*

That instinct is right: the indexed run produces **fewer `calls` edges (6,700 → 6,587) but far more resolved
ones (4,561 → 5,075)**, and `decorates` rises by exactly the number `calls` falls (31 → 144 = +113). **A
coincidence of that exactness is a reclassification, not a loss** — the same source constructs are being
labelled `decorates` instead of `calls` once the index supplies the owner context. **That is the hypothesis
to confirm row-by-row, and it is the highest-value open item in the lane.**

## What must happen next in the solidity lane

1. **Confirm the reclassification row-by-row** — take the indexed dump and the index-less dump, diff them by
   `(type, source, target, line)` and prove the 113 moved from `calls` to `decorates` (and identify the 100
   `extends` rows).
2. **Re-baseline every solidity claim on the indexed arm.** The lane's review page, its instrument and its
   doc must quote the production population or say which arm each number came from.
3. **The gate's default for a project-indexed language should be the indexed arm** — the instrument
   currently does not say which arm it used. `meta.population` should carry `index: yes/no`, because a
   reader cannot tell a production-shaped number from an index-less one, and for these eleven languages the
   two differ by 11% on the most important type.

**Status: evidence preserved, diagnosis open.** The lane's probe scripts
(`script/m14/solidity-ambiguous-census.ts`) and both gate logs are committed with this file.
