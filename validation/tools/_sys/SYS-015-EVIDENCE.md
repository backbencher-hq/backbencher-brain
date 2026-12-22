# SYS-015 — the full docs regeneration can no longer destroy another lane's page

**Row:** SYS-015, `high (cross-lane hazard)` · owner `sys-lead` · 2026-12-11

## The defect

`npx tsx script/verify-tool-docs.ts --write` with no `--only` regenerated **every** tool
page from the tree as it stood. A lane refreshing its OWN page therefore also overwrote
every other tool's page, discarding descriptor/curation work another lane had made in
the working tree but not yet reflected in a page — and the page itself documented this
destructive form (`Run npm run docs:generate to update it`).

Reproduced live twice before the fix: 2026-12-09 (by `viz1`) and 2026-12-11 (by the Lead),
both times rolling `docs/tools/bb_health.md` back from the three-state `healthStatus`
contract to the older "A `healthy` boolean" paragraph.

## Why the hazard is real and not theoretical

Measured this turn, with the PRE-FIX generator (`git show HEAD:script/verify-tool-docs.ts`,
sha256 `2d2bb401…`), planting another lane's uncommitted edit on `docs/tools/bb_graph.md`:

```
planted; marker count before full run: 1
FULL_WRITE_EXIT=0
marker count after full run: 0
SYS-015: RED CONFIRMED — the full --write DESTROYED another lane's page edit.
```

`validation/tools/_sys/work/SYS-015-RED-prefix.log` — exit 0 while destroying the file,
which is the dangerous shape: silent success.

## The design question, answered with measurements

Three candidates were specified. Two were **rejected on evidence**, not preference:

- **(a) refuse when a page would change but its descriptor did not**, and
  **(b) write only pages whose input changed since the last generation** — both require
  knowing *which inputs produced the page on disk*. No such record exists: a page carries
  no input stamp, and `docs/data/public-tools.json` is written from the *same* inputs, so
  when the two disagree it cannot say which side is stale. Measured on the reproduced
  incident: the aggregate entry carried the tri-state bullet while the curation module did
  not. An input-vs-baseline comparison therefore classified bb_health as
  "input changed → rewrite the page" and **would have re-destroyed the newer page text**.
  A guard keyed on an unverifiable baseline reports "safe" while destroying the file —
  ledger §0.3.

- **(c) — CHOSEN: the full run is a DRY RUN unless `--all` is passed.** Safety here needs
  no provenance at all: a command that does not write cannot overwrite anything, and that
  holds however the tree got into its state. The documented habitual command
  (`npm run docs:generate`) is now non-destructive, which is the requirement — the old one
  was both destructive and documented.

What still works: `--only <tool> --write` for a lane refreshing its own page (already the
rule every lane follows; cannot touch another page), and `--write --all` for a deliberate
whole-tree regeneration, which **names every artifact it rewrites** so the blast radius is
visible in the output instead of discovered in `git status`.

## The gate

`validation/tools/_sys/verify-sys015-full-regen-guard.ts`

Plants another lane's uncommitted edit, runs the FULL generator, and requires the edit to
**survive** or the run to **refuse and name the file**. The victim is deliberately not
`bb_health` — the harm is indifferent to which tool you are working on, so the proof is too.

```
npx tsx validation/tools/_sys/verify-sys015-full-regen-guard.ts
  → SYS-015: GREEN (15 checks), exit 0
```

## RED, then GREEN — the same gate, only the generator changed

| generator | command | exit | verdict |
|---|---|---|---|
| pre-fix (`HEAD`, sha256 `2d2bb401…`) | `npx tsx validation/tools/_sys/verify-sys015-full-regen-guard.ts` | **1** | `SYS-015: RED (4 of 11 checks failed)` — *"the full --write destroyed docs/tools/bb_graph.md (exit 0)"* |
| fixed (sha256 `c682a375…`) | same | **0** | `SYS-015: GREEN (15 checks)` |

The pre-fix arm ran the *same checker unchanged*; only the generator file differed, so the
armed/disarmed pair is the code under test and the check, not two different checks.

## THE NEGATIVE CONTROL REQUIRES A PLANTED DRIFT — read this before concluding the guard is vacuous

**In a CLEAN tree a bare `--write` exits 0**, printing
`nothing to regenerate — all 17 artifacts already match the generator`. It refuses only
when something actually differs. So the refusal can never be observed in a settled tree —
**you must dirty a page first**, otherwise "it exited 0" reads as "the guard does nothing".

The demonstrated planted-drift form (run by the Lead independently, exit code read):

```bash
printf '\n<!-- drift -->\n' >> docs/tools/bb_edit.md
npx tsx script/verify-tool-docs.ts --write
# tool docs: REFUSING a full --write (SYS-015). 1 of 17 artifacts would change:
#   would rewrite: docs/tools/bb_edit.md
# REFUSAL EXIT=1
```

The gate automates exactly this (it plants its own marker and restores the tree in a
`finally`), so the check is not vacuous — but a human re-running it by hand must plant the
drift first. Recorded here because SYS-021 records a gate that stopped being read.

## The regression the fix itself could have caused, checked

Changing the footer text restamps all 16 pages. That is legitimate only if every page's
change is the footer line and nothing else, and only if it does not roll back `bb_health`,
the exact page SYS-015 keeps destroying.

- `git diff --stat -- docs/tools docs/data` → 16 files, `16 insertions(+), 16 deletions(-)`
- every added/removed line is the generator footer sentence (verified by filtering the
  diff for any non-footer change → **none**)
- `docs/tools/bb_health.md` vs `HEAD`: **2 diff lines = exactly the one footer line
  replaced**; the three-state bullet at line 94 is intact, `healthStatus` occurrences are
  **5 in HEAD and 5 in the worktree** (`grep -c`, which counts LINES, gives **3 in both** —
  the figure to compare is worktree-vs-HEAD, never a remembered absolute)
- `docs/data/public-tools.json` did **not** move: the footer is not part of the aggregate

## Gates, exit codes read

| gate | command | exit |
|---|---|---|
| SYS-015 guard | `npx tsx validation/tools/_sys/verify-sys015-full-regen-guard.ts` | **0** (GREEN, 15 checks) |
| campaign doc gate | `npx tsx script/verify-tool-docs.ts` | **0** (`TOOL DOCS: PASS (16 public tools, 17 artifacts)`) |
| typecheck | `npx tsc --noEmit` | **0** |
| regex policy | `npx tsx script/tools/verify-regex-policy.ts` | **0** (`PASS — 26 allowlisted, 878 frozen debt, 0 new`) |

## Pages restored during this work

Three, all restored by copying a snapshot back — never by a destructive git command:

- `docs/tools/bb_health.md` — damaged by my own `--only bb_health --write` while
  investigating the cause (the workspace curation lagged the page; since repaired by the
  health lane at `c923e9e23`). Restored, sha matches `HEAD`.
- `docs/tools/bb_graph.md` — the gate's planted victim, restored from a pre-run snapshot.
- `docs/tools/bb_*.md` (16) — restored between the RED and GREEN arms of the guard so the
  tree was never left dirty; then legitimately restamped by `--write --all`.
