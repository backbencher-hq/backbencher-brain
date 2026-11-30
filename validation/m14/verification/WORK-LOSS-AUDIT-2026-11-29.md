# WORK-LOSS AUDIT — the four JVM/Swift lanes, before the final pass

**Run by the Lead on 2026-11-29 at the owner's request**, before the last round on scala, kotlin, swift
and groovy. The question was: *where are the lanes' commits, and is anything lost?*

## Verdict: NOTHING OF THESE FOUR LANES IS LOST. Everything is in `main`.

## 1. Where the work lives

All four lanes commit to **`main` in the shared checkout** — no side branch, no worktree, no stash:

| lane | analyzer last touched by | state |
| --- | --- | --- |
| scala | `dd9b5f7a7` | in `main` |
| kotlin | `bd8c72c6a` *(see §4)* | in `main` |
| swift | `48df06994` | in `main` |
| groovy | `230c94fc7` | in `main` |

**57 commits** on `main` in the last 400 touch one of the four lanes.

## 2. Uncommitted work in the four lanes: **ZERO**

```
git status --porcelain | grep -E "real-(scala|kotlin|swift|groovy)|docs/analyzers/(…)|fixtures/(…)|instruments/(…)"
=> empty
```

Every one of these is tracked in HEAD:

- `src/ast/real-{scala,kotlin,swift,groovy}-analyzer.ts`
- `docs/analyzers/{scala,kotlin,swift,groovy}.md`
- `validation/m14/instruments/{scala,kotlin,swift,groovy}/incoming-declaration.json`
- `validation/m14/verification/{SCALA,KOTLIN,SWIFT}-REVIEW-2026-11-29.md`
- `validation/m14/verification/FINAL-ROUND-JVM-SWIFT-2026-11-29.md`
- fixtures: scala **175** files · kotlin **145** · swift **61** · groovy **178**

## 3. No other branch holds lane work that `main` lacks

Checked every local branch and every worktree for commits touching our four analyzers:

| ref | commits not in `main` | touching our analyzers |
| --- | --- | --- |
| `analyzer/BASH-final` | 10 (bash's own) | **none** |
| `analyzer/RUST` | 0 | none |
| `elixir-deep-pass-2026-11-29` | 0 | none |
| `analyzer/{ERLANG,FSHARP,POWERSHELL}-final` | worktrees, their own lanes | none |

The diffs those branches show against `main` for our analyzers are **deletions** (e.g.
`real-groovy-analyzer.ts | 490 +----`) — they are simply *older* copies from before this round. `main` is
a strict superset. **`fix-campaign-wave2` is ref-ambiguous** (both a branch and a tag exist) and resolves
to `bd9009e71`; resolve it by full refname when needed.

## 4. One attribution defect, already recorded, content verified

Kotlin's type-parameter work sits inside commit `bd8c72c6a`, whose message is about **elixir**. Cause: a
concurrent lane committed the shared index while our `git add` was staged (documented in
`FINAL-ROUND-JVM-SWIFT-2026-11-29.md` §22.6).

**Verified by content, not by message:** `emitKotlinTypeParameterSymbols` has **6 call sites** in
`real-kotlin-analyzer.ts`, the fixture pair is in HEAD, and kotlin's suite reads **72/72 PASS** from HEAD.
Nothing is missing; only the attribution is wrong.

⇒ **On a checkout this busy, commit-to-lane attribution is advisory; file contents are the only
authority.** That is why every lane's work in this round is verified by running it from HEAD rather than
by reading `git log`.

## 5. Things deliberately NOT touched

- **`stash@{0}`** — "WIP on main: f251e4da1", holding **c / dart / rust** work (302-line `dart.md`,
  `differential.ts`, `real-c-analyzer.ts`, rust mutant + completeness specs). **NOT ours. Not popped,
  not dropped, not inspected further.** Other lanes' in-flight work is their property.
- **`.agents/worktrees/*` and `.tools/wt-*`** — other lanes' isolated trees. `bash` has 1 uncommitted
  file and `powershell` 3; those belong to their owners and are left exactly as found.
- **Corrupt refs** (`release-0.1.5` reports a missing object `f9df9263…` in some commands;
  `refs/agents/…/checkpoints/turn/0` reports a missing object `14957888…`). Both are **pre-existing and
  unrelated to our lanes** — `release-0.1.5` still resolves, and none of the four analyzers depends on
  either. **Not repaired here:** rewriting refs on a checkout with 10+ live agents risks exactly the loss
  this audit exists to prevent. Flagged for a quiet moment.
- The shared checkout is **291 commits ahead of `origin/main`** and unpushed. That is the owner's call,
  not an agent's.

## 6. Functional proof from HEAD (not from reports)

```
fixtures   scala 87/87 · kotlin 72/72 · swift 25/25 · groovy 85/85      all green
signoff    scala · kotlin · swift · groovy   11/11 each
           0 dead citations · 0 duplicate headings · 0 stale/absent digests
```

## 7. The rule this audit establishes for the final pass

Because other lanes are writing to the same index continuously:

1. **Commit with explicit paths**, one unit at a time, the moment a unit is green.
2. **Never** `git add -A`, `git add .`, `git stash`, `git checkout`, `git reset`, `git clean`.
3. A lane's work is **proven by running it from HEAD**, never by finding its commit message.
4. If a commit is swept into another lane's message, **record the race and verify by grep** — do not try
   to rewrite shared history.

---

# POST-CLOSE AUDIT — everything of the four lanes is committed, verified after all four BOOM declarations

Run at the owner's request: *"make sure everything is committed in the working tree, and nothing is lost."*
The first audit (§1–§7 above) was run BEFORE the round; this one is run AFTER it closed.

## Verdict: NOTHING OF THE FOUR LANES IS UNCOMMITTED. **95 commits** on `main`.

## 1. The 49 files that WERE uncommitted — and why they mattered

When the round closed, all four lanes' **code** was committed but **49 files were untracked**. They were not
noise:

- **41 probe scripts** under `script/m14/tmp/` — the instruments behind every census (`groovy-defgeneric*`
  for the `def <T>` misparse, `kotlin-delegation-*` for KDJ-22, `swift-owner-lost-probe` for the 1,583-row
  negative, `swift-renders-*` that settled `renders` as a corpus shortage).
- **8 measurement/evidence files** — the kotlin component and delegation censuses, the swift calls dump, and
  `swift-determinism.json` (the check that proves a number is reproducible rather than merely recorded).

**The repo's own convention keeps these:** 2,537 probe scripts under `script/m14/tmp/` are already tracked,
so an untracked probe was an inconsistency, not cleanliness. Committed as `c30fb3c10`.

**Why it mattered:** the round's closing ledger tells a reopened lane to read the censuses "under
`validation/m14/measurements/`" — and **half of those censuses were untracked**, so the instruction pointed at
files a checkout would not contain. *Evidence that exists only in one working tree is not evidence; it is a
dependency on a machine.*

## 2. Two things that were genuinely LOST unless rescued

### 2.1 A source comment cited an untracked file
`real-kotlin-analyzer.ts:1438` pointed at `.lead-probe/ann-shape.ts` as the proof that kotlin's annotation
grammar was probed rather than copied. **That path was a scratch directory** — a citation to a file not in the
repository is worse than no citation, because it reads as proven. Probes moved to
`script/m14/tmp/lead-probe/`, comment repointed, kotlin digest updated (`f6d4c2d2c`). A kotlin *fixture* also
cited the scratch path and was repointed with a **one-line** edit (`6759de723`) — the first attempt was a
`json.dump` that reformatted 170 lines to change one string, reverted and redone properly.

### 2.2 swifts `calls` cause table existed under two filenames that were SHELL MISTAKES
`--repo=alamofire` and `--repo=duckdb` were written by a redirect where the flag leaked into the filename.
Both are real measurements — the calls cause table with the undeclared target's SHAPE census
(`lowercase bare 734`, `lowerCamel member-style 632`, `UpperCamel type-like 6`) and the top-target list naming
**`expectation` 390 / `waitForExpectations` 333 / `wait` 53** — the three targets the XCTest claim is built
on. Renamed into `validation/m14/measurements/swift-calls-cause-{alamofire,duckdb}-2026-11-29.json`; the junk
filenames (`T`, `Dataloader.active_run`, and the two flag-named files) deleted.

### 2.3 The A/B logs behind three published numbers
`.lead-probe/` held the BEFORE/AFTER gate logs, and no checkout would have contained them. Now at
`validation/m14/measurements/ab-evidence-2026-11-29/` **with a README**, and **verified before committing
rather than merely moved** — the pairs were diffed and the movement is the published one:

```
kotlin type parameters
  BEFORE  uses  edges 8,322  resolved 5,494     references  edges 24,749  resolved 7,678
  AFTER   uses  edges 8,322  resolved 5,596     references  edges 24,749  resolved 9,507
              ^^^ INVARIANT                                ^^^^^^ INVARIANT
```
**Edges invariant, resolved up** — the additive signature that the feature displaced nothing, shown as
evidence rather than asserted as a conclusion (`680943632`).

## 3. A gate blind spot found while doing this

Chasing "is anything uncited" exposed a defect in **the arbiter I wrote**:
`verify-final-round-signoff.ts:157` reads **only** `docs/analyzers/<lane>.md`. The four lanes' evidence lives
in `validation/m14/verification/{LANE}-REVIEW-2026-11-29.md`, and **the gate never opens those files** — so its
`dead citations 0` was true of the doc and silent about the 1,000-line page where every census is cited. A
sweep of the pages found ~30 untracked paths in three classes: a **repair log** (citations already fixed,
correctly naming their dead paths), **corpus-relative** paths inside the analysed repos, and **class 3 — real
dead citations** the rule exists to catch. Recorded, not silently fixed: extending the sweep would light up
classes 1 and 2 and separating them needs section awareness. **§28 of the round ledger has the full analysis.**

## 4. Final state, verified from HEAD

```
fixtures      scala 88/88 · kotlin 75/75 · swift 27/27 · groovy 86/86     all PASS
sign-off      scala · kotlin · swift · groovy   11/11 each, 0 dead cites in the docs, 0 dup headings
digests       scala 82d08f92… · kotlin bcd8e0cd… · swift 976e6e84… · groovy 8e0a15ed…  ALL MATCH DISK
BOOM          scala 7a6764262 · kotlin 01274501d · swift 29ff6174f · groovy d39f17349
uncommitted   0 lane files · 0 lane evidence files · 0 lane probes
```

**The only untracked item left that I created is `.lead-probe/` — disposable scratch whose every cited or
preserved artefact is byte-identical in a tracked location** (verified with `cmp` on all five preserved
probes).

## 5. What was deliberately NOT touched

The other lanes' property, left exactly as found: **43 uncommitted items** belonging to `clean`, `clojure`,
`javascript` and the `benchmarks` task files — including `script/m14/mutate-analyzer.ts` (a clean-lane mutant),
`docs/analyzers/clean.md`, and the clean measurement set. Also untouched: `stash@{0}` (c/dart/rust work),
`.agents/worktrees/*`, `.tools/wt-*`, and the two pre-existing corrupt refs.

**On a checkout with 10+ live agents, the correct behaviour when auditing one's own work is to scope the audit
to one's own work and leave every other lane's tree exactly as it was found.**
