# Independent re-verification — lead agent, 2026-12-05

The owner asked for every accepted row to be verified as TRULY fixed before any new work.
This is the lead's own pass, separate from `verify-a`/`verify-xl`/`verify-en`. Where a reviewer
and I disagree, both measurements are printed.

## Method

1. **Every `accept_cmd` run as a shell command**, exit compared to the declared `accept_exit`.
2. **Every `fix_commit` resolved.** 27 of 48 carried the literal placeholder `next`/`pending`.
3. **Each substantive claim re-measured** against the current tree and store, not against the
   row's narrative.
4. **Load-bearing check** wherever the fix could be reverted: remove it, confirm the proof fails.

## Result

| check | result |
|---|---|
| `accept_cmd` exits as declared | **48/48** |
| `fix_commit` is a real, resolvable commit | **48/48** (was 21/48) |
| rows reopened as a result | **8** |
| rows withdrawn | **1** (`G-4`) |
| rows merged as duplicates | **1** (`DW-4` → `G-5`) |
| defects found INSIDE the "verified" set | **11** |

## The 11 defects found after the campaign declared these rows fixed

| id | what the row claimed | what was actually true |
|---|---|---|
| `SC-16` | visibility no longer fabricated | fabricator lived in `pool-worker.ts`; **11/11** non-code symbols still stamped `public` |
| `SEM-2` | one embedding count corrected | **six** sites; a store with 0 readable vectors reported **300% of symbols** |
| `XL-4` | bounded arm runs the binding gates | **third** call site missed AND the gates ran BEFORE evidence, inverting the full pass |
| `XL-7` | label-boundary count no longer quoted as hand-offs | identical frozen figure in a **second** file |
| `G-3` | six tautologies fixed | **two more** live in the chain; `verify-doc.ts:60` was a *triple* fail-open |
| `G-4` | two gates fail open | **the defect never existed** — pre-fix exits 1. Row **WITHDRAWN** |
| `G-5` | lifecycle suites reachable | true — but counted **twice** as `DW-4` |
| 27 rows | `fix_commit: <sha>` | placeholder `next`/`pending`; gate accepted a backtick as proof |
| `SEM-1`, `SEM-4`, `NEW-1` | fixed | **CONFIRMED** by an independent verifier including a falsification attempt on A8 |
| `G-1`, `G-2`, `G-7`, `SC-6`, `L-1`, `L-2`, `SC-1`, `XL-5`, `SC-10` | fixed | **CONFIRMED** — each proven load-bearing by reverting or by a fixture |

## The one pattern

**Eight of eleven** were `a fix that landed at one of N sites, with a proof that exercised only
the fixed site.` The proof was never lying — it was measuring the place the fix went. A gate
that greps for its own fix cannot see the sites the fix missed.

Two consequences now enforced in code:
- `verify-board.ts` refuses a placeholder or unresolvable `fix_commit`, because "a row that
  cannot name the commit that fixed it has not shown the fix happened".
- `verify-sem2-all-sites.ts` scans **every** matching statement in the tree rather than the one
  the fix touched. That scanner is the only reason the third `doctor` site was ever going to be
  found.

## Not yet verified

`EN-2`, `EN-3`, `EN-4`, `SC-25`, `SC-11`, `DT-1`, `DT-2`, `DW-1`, `DW-2`, `RV-A-1..3`,
`SEM-2`'s store-side claims, and the three OPEN `RV-B-*` rows.
