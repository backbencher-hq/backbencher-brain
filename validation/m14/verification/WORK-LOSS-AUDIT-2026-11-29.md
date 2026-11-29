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
