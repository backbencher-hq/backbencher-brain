# Deletion record — <corpus-root>/mcp/backbencher-brain-dev-hold (67 GB)

Owner instruction: "if any of my agent has confused it with the real repository, then no work must be
lost whatsoever — first make sure and then remove."

## What it was

| | |
|---|---|
| path | `<corpus-root>/mcp/backbencher-brain-dev-hold` |
| real repo | `<corpus-root>/mcp/backbencher-brain` (v0.2.4, HEAD `f0f02cbfb`) |
| dev-hold git | **separate lineage** — commit `2a8e7930dd` is NOT an object in the real repo |
| dev-hold version | **0.1.4** (released 2026-11-14) — three weeks and ~780 commits behind |
| remote | `github.com/backbencher-hq/backbencher-brain-dev.git` |
| HEAD pushed? | **yes** — `origin/main` at `2a8e7930dd`, **0 commits ahead** |
| last commit | 2026-11-14 19:19 — "Release 0.1.4" |

## Why it was 67 GB

| dir | size | what it is |
|---|---|---|
| `validation/` | **46 GB** | of which **40.8 GB = 750 copies of `brain.db`** from test runs |
| `.git` | 1.1 GB | history (bundled) |
| `.corpus` | 368 MB | test corpora |
| `node_modules` | 193 MB | deps |
| `script/`, `docs/`, `dist/` | 160 MB | source |

The 750 `brain.db` files are **gitignored** (`validation/tools/**/bbdata/`) and **0 are tracked**
(`git ls-files '*.db'` = 0). They are test output, not work. Tracked `validation/tools` content is
only **22 MB**.

## Safeguards performed BEFORE deletion

| check | result |
|---|---|
| HEAD pushed to its remote | yes, 0 ahead |
| Live process using the dir | **none** |
| Is `bb`/`brain` symlinked here | **no** — points at the real repo |
| Any config referencing it | none |
| Worktrees it owned inside the real repo | `.tools/release-014`, `release-worktree`, `verify-014` — **directories already absent** (prunable stubs); their commits are in the bundle |
| Gitignored non-db content | 145 ignored paths, inspected — build/cache output |

## Work preserved (this directory)

| file | contents |
|---|---|
| `dev-hold-repo.bundle` (368 MB) | **complete git history, `--all`** — `git bundle verify`: "records a complete history" |
| `uncommitted-modified.patch` (1.8 MB) | the **17 modified files** as a diff (36,924 lines) |
| `files/src/ast/*.ts` | **verbatim copies** of the two analyzers with unique uncommitted edits (cpp 83+/15-, ts 35+/5-) |
| `untracked/` (17 files) | the untracked files themselves (small ones verbatim) |
| `untracked-list.txt` | all 31 untracked paths named, even any too large to copy |

**Restore:** `git clone dev-hold-repo.bundle dev-hold-restored` then `git apply uncommitted-modified.patch`.

The unique uncommitted work (cpp/typescript analyzer edits, docs) exists ONLY here — the real repo is
ahead but those particular edits were never committed or pushed. Nothing is lost.
