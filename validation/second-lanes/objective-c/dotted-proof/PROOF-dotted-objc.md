# PROOF — the dotted pass on the full index, measured on objective-c (the cheapest certified lane)

Round of 2026-12-15. Task: prove `bd22a83ad` (full index now calls `resolveDottedTargets`) is SAFE,
by re-indexing the one certified lane it can afford to re-index.

## Verdict

**The new path is SAFE — and it did NOT reduce GAP.** It bound 294 rows that were previously in the
`by_design` bucket, leaving GAP flat at 2,613. No regression; no GAP improvement either.

## Lock

`go-post4` held the fleet lock from 08:14:57. Polled every 30s from 08:30:27; went free at ~08:47.
Acquired immediately (`objc-dotted`, token `5ae3…6793`), released on completion. Lock never stolen.

## Preconditions

- `dist/cli/index.js` (1797340495) NEWER than `src/ast/import-resolution.ts` (1797333483) → no rebuild needed.
- `BB_DATA_DIR=$PWD/.tmp-objc` verified writable before the run.
- Forced index run as a **managed background job**, never under `timeout` (precondition 3).

## Build

`./bin/bb index …/afnetworking --no-setup --force` → exit 0, **120 files / 2,113 symbols / 9,211
relationships**, 0 errors, `PRAGMA quick_check` = ok. Same file and relationship counts as the
certified store, so this run changed *bindings*, not population.

## Before → after (instrument: `instrument/denominator.ts`)

| | before | after | |
|---|---|---|---|
| edges | 8,103 | 8,103 | flat |
| resolved | 2,366 | **2,660** | **+294** |
| external | 186 | 186 | flat |
| by_design | 2,938 | **2,644** | **−294** |
| residual-policy | 0 | 0 | flat |
| **GAP** | **2,613** | **2,613** | **NO DROP** |

Contract closes and both arms agree in both runs. The +294/−294 is an exact offset: the dotted pass
moved rows from `by_design` into `resolved`. Bound rows with a dotted `target_external` now number
1,407 (calls 215 · overrides 299 · contains 893).

## Why GAP could not drop

The GAP population is 73.8% `calls` (1,928) and is dominated by **refusals by design**, not misses:
`message-send-dynamic-dispatch` 1,247 and `c-callee-not-in-unit` 667 are 73.2% of GAP. A dotted-FQN
suffix pass cannot bind a selector whose implementing class is decided at runtime, nor a C function
defined outside the translation unit. The 2,613 is the same population before and after.

## Criterion 4 — preserved

`script/second-lanes/objc-oracle.sh <corpusDir> <limit>`, no store argument, re-run after the index:

- afnetworking, limit 400 → **214 decided / 0 unresolved**
- sdwebimage, limit 250 → **653 decided / 0 unresolved** (668 claims = 517 + 136 + 0 + 15 unverifiable)
- **214 + 653 = 867 decided / 0 unresolved — MATCHES the certified 867.**

## OC-SYS-1 — preserved

`objc-system-framework` external rows = **186 exactly** (store arm before and after). Corpus check
`verify-system-framework.ts` → walked 80 files, 124/124 system-framework rows claimed external,
non-vacuity floor PASS, both controls OK, **RESULT: GREEN**.

## Raw

- `denominator-before.txt` / `denominator-after.txt` — the instrument's own output for both runs.
- `p1-after.txt` — post-index census: GAP 2,613, causes sum to 2,613, CLOSES.
- **`p1-before.txt` is NOT here**: the pre-index census was run before the force wiped the store, but
  `/tmp` is a per-command tmpfs so it was not persisted, and the baseline store no longer exists to
  re-derive it. Its head was identical to `p1-after.txt` (GAP 2,613 · causes sum 2,613 · same type
  split: calls 1,928 / uses 187 / imports 146 / references 146 / instantiates 57 / part_of 51 /
  overrides 38 / extends 36 / implements 24). The before-numbers that matter are in
  `denominator-before.txt`, which WAS captured before the wipe.
