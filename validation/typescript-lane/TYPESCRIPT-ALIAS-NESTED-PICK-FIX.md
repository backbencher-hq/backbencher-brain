# TypeScript — the alias pass picked a NESTED member over the module-level export (32 rows)

Date: 2026-12-15. Lane: typescript (`ts-alias-fix`). Store examined (never written):
`.tmp-ts-lane/bb-data/projects/14458e3b109b975bf3601a82a4f378cedebb6aef/brain.db`
(vscode, status `partial`, 7,866 files, 825,690 decided). Corpus: `.corpus2/vscode-complete`.

Supersedes nothing; it closes the located fix in
`validation/typescript-lane/TYPESCRIPT-CERTIFICATION-RECONCILIATION.md` §4.4/§4.7 item 1.
**The live store was NOT written by this lane.** The Lead applies the repair (commands at the end).

**Measured/verified in this session** unless marked PROJECTED.

---

## 1. The defect

`applyTypeScriptAliasRebind` (`src/ast/typescript-alias-rebind.ts`) re-derives a named-import alias
from the calling file's own source text:

```
import { basename as pathBasename } from '../common/path.js'
   -> original `basename`, specifier `../common/path.js`
   -> module `base/common/path.ts`
   -> the declaration named `basename` in that module
```

Its candidate lookup (`symbolIn`, old lines 214–218) was:

```sql
SELECT s.id AS id FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
 WHERE s.project_id = ? AND f.relative_path = ? AND s.name = ?
 ORDER BY s.line_start IS NULL, s.line_start LIMIT 1
```

It never looked at `owner_symbol_id`, so it took the **earliest-line** same-name symbol in the module.
When the module declared the name both as a nested member (an interface/class method near the top of
the file) and as a module-level export (near the bottom), the nested member won.

Measured on the store:

| quantity | value |
|---|---:|
| alias-basis rows (`bindingBasis = 'r3-import-alias-name-resolved-through-declaring-module'`) | **415** |
| of those, target has `owner_symbol_id` set (nested member) | **32** |
| of those 32, a module-level declaration of the same name also existed in the module | **32** |
| rows where the target name/file ≠ `aliasRebind.{original,module}` | 0 |
| rows with a missing target symbol | 0 |
| rows where ANY declaration (module or nested) was absent | 0 |
| distinct `(module, original)` groups among the 32 | **12** |

So every one of the 32 is indefensible: `import { dirname as uriDirname } from '../common/resources.js'`
names the module export `export const dirname` (line 366), never `IExtUri.dirname` (line 85).

Examples verified at source:

- `base/common/path.ts :: basename` — picked line 196 `IPath.basename` (method) over line 1583 `export const basename`.
- `base/common/resources.ts :: dirname` — picked line 85 `IExtUri.dirname` over line 366 `export const dirname`.
- `server/node/remoteExtensionHostAgentCli.ts :: run` — picked line 69 `CliMain.run` over line 187 `export async function run`.

The fix's cause is the same in all 32: the nested pick is earlier in the file.

### All 12 `(module, original)` groups (the 32 rows)

| declaring module :: original | rows | picked (line, owner) | module-level declaration |
|---|---:|---|---|
| `base/common/resources.ts :: dirname` | 10 | 85 `IExtUri` method | 366 `export const dirname` |
| `base/common/resources.ts :: basename` | 4 | 72 `IExtUri` method | 364 `export const basename` |
| `base/common/path.ts :: basename` | 3 | 196 `IPath` method | 1583 `export const basename` |
| `base/common/path.ts :: dirname` | 3 | 195 `IPath` method | 1582 `export const dirname` |
| `base/common/resources.ts :: isEqual` | 3 | 40 `IExtUri` method | 360 `export const isEqual` |
| `base/common/path.ts :: parse` | 2 | 199 `IPath` method | 1586 `export const parse` |
| `base/common/resources.ts :: extname` | 2 | 78 `IExtUri` method | 365 `export const extname` |
| `base/common/path.ts :: extname` | 1 | 197 `IPath` method | 1584 `export const extname` |
| `base/common/path.ts :: isAbsolute` | 1 | 191 `IPath` method | 1578 `export const isAbsolute` |
| `base/common/path.ts :: normalize` | 1 | 190 `IPath` method | 1577 `export const normalize` |
| `base/common/resources.ts :: joinPath` | 1 | 93 `IExtUri` method | 367 `export const joinPath` |
| `server/node/remoteExtensionHostAgentCli.ts :: run` | 1 | 69 `CliMain.run` method | 187 `export async function run` |

The complete per-row list (row id, source file:line, alias, original, specifier, module, picked
target id and owner, module-level target id and line, and every same-name candidate in the module)
is in `validation/typescript-lane/typescript-alias-nested-picks-32.json` (32 entries, extracted from
the store read-only this session).

Every row is a `calls` row whose target was the bare alias (`pathBasename(...)`, `uriDirname(...)`),
so guard 5 had admitted it; the pick was wrong only in *which* same-named declaration in the module
it landed on.

### Why the checker did not see it

`verify_ts_whole_population.py` tests whether the original name occurs on the row's line — but the
row's line contains the ALIAS (`uriDirname`, `resourceExtname`), not the original. It marks these
rows WRONG (or, when the original is a substring of the alias, e.g. `resourceExtname` contains
`extname`, OK by accident). That checker blind spot is §4.5's "336 checker artifacts"; the 32 are
the real mis-targets inside it. This lane does not change the checker (out of scope).

---

## 2. The fixed rule (`src/ast/typescript-alias-rebind.ts`)

An import clause binds a **module-level** binding. The pass now selects only a declaration with
`owner_symbol_id IS NULL`, with a deterministic order:

1. module-level only (`s.owner_symbol_id IS NULL`);
2. a definition before a bare declaration (`COALESCE(s.is_declaration, 0) ASC` — the same
   definition-over-declaration order the indexer's own resolution uses);
3. earliest line (`s.line_start IS NULL, s.line_start`);
4. symbol id (`s.id`) as the final tie-break.

```sql
SELECT s.id AS id, s.owner_symbol_id AS ownerSymbolId, s.line_start AS lineStart,
       s.is_declaration AS isDeclaration
  FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
 WHERE s.project_id = ? AND f.relative_path = ? AND s.name = ?
   AND s.owner_symbol_id IS NULL
 ORDER BY (s.owner_symbol_id IS NOT NULL), COALESCE(s.is_declaration, 0),
          s.line_start IS NULL, s.line_start, s.id
 LIMIT 1
```

Behavioural change for a name that exists ONLY as a nested member in the module: the old pass bound
it (wrongly); the fixed pass declines it and counts it in the new result field **`keptNestedOnly`**
(a separate `anyIn` probe distinguishes "only nested" from "not declared in the module at all").
A name with a module-level declaration plus nested members now binds the module-level one; the new
result field **`nestedPickAvoided`** counts rows where the old earliest-line pick would have been a
nested member while a module-level declaration existed.

Exports added so the repair and the falsifier use the SAME order instead of a re-typed copy:
`aliasTargetRank(a, b)` and `ALIAS_TARGET_ORDER_SQL`.

Re-audit of all 415 alias-basis rows against the new order (read-only on the store): **383 rows
already picked the new order's target; 32 differ; the 32 are exactly the nested picks above; 0 rows
have no candidate; 0 target-file/target-name mismatches.** No other row changes.

### What the fixed pass does on a rebuild (PROJECTED)

A fresh `apply-guards.ts` run on an unbound store would bind the same 415 rows to the same 383
module-level targets plus the 32 module-level targets, and decline any nested-only cases (measured
0 across the 415 current alias groups; the wider unbound population is not asserted here). The
copy falsifier (below) re-runs the fixed pass from a reset state and reproduces the repaired
targets exactly.

---

## 3. The repair for the 32 already-bound rows

`validation/typescript-lane/repair_ts_alias_nested_picks.ts` (run with `npx tsx`).

For each row with `bindingBasis = 'r3-import-alias-name-resolved-through-declaring-module'` whose
current target has `owner_symbol_id` set, re-derive from `metadata.aliasRebind.{module,original}` in
the CURRENT store:

- exactly ONE module-level declaration in that module → **re-bind** to it (metadata gains
  `aliasNestedPickRepair = {previousTarget, previousOwner, module, original, at}`);
- ZERO or SEVERAL module-level declarations → **un-bind** and name the decision:
  `target_symbol_id = NULL`, `is_cross_file = 0`, `bindingBasis` removed,
  `bindingPolicy = 'withdrawn-ts-alias-nested-pick-ambiguous'`,
  `reasonCode = 'no-unique-module-level-declaration'`,
  `withdrawnFromBasis = <alias basis>`, `withdrawnTarget = <old target>`.

It never guesses among peers. Dry-run is the default and opens the store **read-only**; `--apply`
refuses when `.index.lock` exists beside the store and runs every update in **one transaction**.
Idempotent: after a rebind the target is module-level and is not selected; after an un-bind the
target is NULL and is not selected; a second plan selects 0 rows. It also refuses to act on a row
whose `aliasRebind` evidence does not match the target's file/name (reports it as
`aliasRebind-evidence-does-not-match-target` and un-binds rather than rebinds) and on a row without
`aliasRebind`.

Dry-run on the live store (read-only, nothing written):

```
alias-basis rows 415 · already module-level 383 · nested-target rows 32 → rebind 32, unbind 0
     10  rebind  base/common/resources.ts::dirname
      4  rebind  base/common/resources.ts::basename
      3  rebind  base/common/path.ts::basename
      3  rebind  base/common/path.ts::dirname
      3  rebind  base/common/resources.ts::isEqual
      2  rebind  base/common/path.ts::parse
      2  rebind  base/common/resources.ts::extname
      1  rebind  base/common/path.ts::extname
      1  rebind  base/common/path.ts::isAbsolute
      1  rebind  base/common/path.ts::normalize
      1  rebind  base/common/resources.ts::joinPath
      1  rebind  server/node/remoteExtensionHostAgentCli.ts::run
```

All 12 groups resolve to exactly one module-level declaration, so all 32 are **rebind**, 0 unbind.

---

## 4. Falsifier — before/after on a COPY and on a synthetic fixture

Script: `validation/typescript-lane/falsify_ts_alias_nested_pick.ts`.

### A. Synthetic fixture (schema extracted from the real store's DDL, not hand-typed)

Fixture: `src/mod.ts` declares `IPath.parse`/`IPath.run` (methods, earlier lines) AND module-level
`export const parse`/`export async function run`; `src/nestedOnly.ts` declares `onlyNested` ONLY as
`IOnly.onlyNested`; `src/twice.ts` declares nested `ITwice.twice`/`ITwice2.twice2` plus TWO
module-level declarations of each (`const` + `function`); `src/caller.ts` imports them under `as`
aliases and calls the bare aliases. The OLD pass is the pinned pre-fix blob `079f9423…` loaded from
git; the FIXED pass is the working tree.

Result (MEASURED, all PASS):

| control | old pass | fixed pass |
|---|---|---|
| `parse` alias target | `mod:IPath.parse` (NESTED) | `mod:parse` (module-level) |
| `run` alias target | `mod:IPath.run` (NESTED) | `mod:run` (module-level) |
| nested-only `onlyNested` alias | bound to `nested:IOnly.onlyNested` (NESTED) | declined, `keptNestedOnly = 1`, target NULL |
| nested + two module-level `twice` | nested `twice:ITwice.twice` | `twice:A.twice` (first module-level by the order) |
| nested + two module-level `twice2` | nested | `twice:A.twice2` |
| `rebound` / `nestedPickAvoided` / `keptNestedOnly` | 5 / – / – | 4 / 4 / 1 |
| second run of fixed pass | – | `rebound = 0` (idempotent) |

### B. Repair, both directions (old-damaged fixture → repair → fixed pass)

| step | result |
|---|---|
| old pass damages fixture | 5 nested targets; `pathParse -> mod:IPath.parse` |
| repair plan | 5 nested-target rows → rebind 2 (`pathParse -> mod:parse`, `runCli -> mod:run`), unbind 3 (`twice`, `twice2`: 2 module-level = ambiguous; `onlyNested`: 0 module-level) |
| apply | 5 applied, `remainingNested = 0` |
| re-bound rows | `rel:pathParse -> mod:parse`, `rel:runCli -> mod:run` |
| un-bound rows | `twiceAlias`, `twiceAlias2`, `onlyNestedAlias` all target NULL; carry `withdrawn-ts-alias-nested-pick-ambiguous` + `reasonCode` + `withdrawnFromBasis`, `bindingBasis` removed |
| second repair run | plan 0, applied 0 (idempotent) |
| fixed pass after repair | `rebound = 0` (nothing re-damaged) |

### C. Real store COPY — the 32 rows on a copy of the actual partial store

The 5.8 GB partial store was copied with SQLite's own `.backup` to
`.tmp-ts-alias/store-copy.db` (read-only source; 25 s, disk was tight: 21 GB free at start, 13 GB
free during the copy; deleted after this lane). On the copy:

1. dry-run of the repair → 415 / 383 / 32 → rebind 32, unbind 0 (identical to the live dry-run);
2. `--apply` → **applied 32, remaining nested-target rows 0, rerun plan 0 (idempotent)**;
3. re-measured: 415 alias-basis rows, **0** with a nested target, all 415 targets match
   `aliasRebind.{module,original}` and are module-level; 32 rows carry `aliasNestedPickRepair`;
4. **pass-regeneration control**: all 415 alias-basis rows on the copy were reset to un-bound
   (`target_symbol_id NULL`, alias metadata keys removed), then the FIXED pass was re-run with
   `(db, projectId, corpus)`. Result: **rebound 415, nestedPickAvoided 32, keptNestedOnly 0, and
   every one of the 415 regenerated targets equals the repaired target** (415 same / 0 diff /
   0 missing; 0 nested targets after). This proves the fixed pass's selection rule IS the repair's
   rule and that the fixed pass alone regenerates the repaired state from a clean state.

Exact falsifier output is in §6 below.

---

## 5. Exact live commands for the Lead

Set once:

```bash
P=14458e3b109b975bf3601a82a4f378cedebb6aef
DB=.tmp-ts-lane/bb-data/projects/$P/brain.db
CORPUS=.corpus2/vscode-complete
```

1. **Dry run** (read-only; prints 415 / 383 / 32 → rebind 32, unbind 0):

```bash
npx tsx validation/typescript-lane/repair_ts_alias_nested_picks.ts "$DB" \
  --json .tmp-ts-lane/exp/ts_alias_repair_plan.json
```

2. **Apply** (one transaction; refuses if `.index.lock` exists beside the store; prints
   `applied 32 · remaining nested-target rows 0 · rerun plan 0 (idempotent: yes)`):

```bash
npx tsx validation/typescript-lane/repair_ts_alias_nested_picks.ts "$DB" --apply
```

3. **Re-measure** (read-only; per-row whole-population checker, flags per its usage):

```bash
python3 validation/typescript-lane/verify_ts_whole_population.py \
  --db "$DB" --corpus "$CORPUS" --emit-verdicts --json .tmp-ts-lane/exp/ts_wrong_after_alias_fix.json
```

   (Before repair this printed `totals: resolved 825,853 ok 825,353 wrong 337 unverifiable 163
   decided 825,690 rate 0.041%` — reconciliation §7. The checker is alias-blind at the line-name
   test, so the 336 alias artifacts remain WRONG until the checker is made alias-aware; the 32
   fixed rows should move from "bound to nested" to "bound to module-level" without changing the
   checker's verdict unless a substring coincidence changes. The authoritative post-repair
   re-measure is the store query in step 4.)

4. **Store check** (read-only):

```bash
sqlite3 "file:$PWD/$DB?mode=ro" "
  SELECT COUNT(*) AS alias_rows,
         SUM(t.owner_symbol_id IS NOT NULL) AS nested_targets
    FROM brain_relationship r JOIN brain_symbol t ON t.id = r.target_symbol_id
   WHERE r.project_id = '$P'
     AND json_extract(r.metadata,'\$.bindingBasis') = 'r3-import-alias-name-resolved-through-declaring-module';"
# expected: 415|0
```

After the repair, the next `script/apply-guards.ts` run (the pass's only live entry point) must
report the alias pass as a no-op on the 415 bound rows: it skips bound rows, and its run on a
fresh/cleared store now picks module-level. (Gate to watch: `script/apply-guards.ts` idempotence —
the fixed pass does not change the eligibility predicate, so a rerun still rebounds 0.)

---

## 6. Falsifier output (exact, this session)

Synthetic controls (A + B), standalone:

```
A. PASS — old snapshot vs fixed pass on a synthetic fixture
    old pass: scanned 5, rebound 5; pathParse->mod:IPath.parse, runCli->mod:IPath.run, twiceAlias->twice:ITwice.twice
  PASS  old picks NESTED for parse: target=mod:IPath.parse
  PASS  old picks NESTED for run: target=mod:IPath.run
  PASS  old picks NESTED for nested-only name: target=nested:IOnly.onlyNested
    fixed pass: scanned 5, rebound 4, nestedPickAvoided 4, keptNestedOnly 1
  PASS  fixed picks MODULE-LEVEL for parse: target=mod:parse
  PASS  fixed picks MODULE-LEVEL for run: target=mod:run
  PASS  nestedPickAvoided = 4 (parse, run, twice, twice2): count=4
  PASS  nested-only alias is DECLINED: target=null
  PASS  nested-only row is keptNestedOnly=1: count=1
  PASS  nested + two module-level picks first module-level (twice): target=twice:A.twice
  PASS  nested + two module-level picks first module-level (twice2): target=twice:A.twice2
  PASS  fixed pass is idempotent (rerun rebounds 0): rebound on rerun=0
B. REPAIR — old-damaged fixture repaired to module-level; ambiguous + no-module-level un-bound; idempotent
    old pass damaged: rebound 5
  PASS  damaged state has nested target for pathParse: target=mod:IPath.parse
    repair plan: aliasBasisRows 5, nestedTargetRows 5, rebind 2, unbind 3
  PASS  plan rebinds pathParse -> mod:parse: {"a":"rebind","t":"mod:parse"}
  PASS  plan rebinds runCli -> mod:run: {"a":"rebind","t":"mod:run"}
  PASS  plan UN-BINDS ambiguous twiceAlias (2 module-level): {"a":"unbind","r":"2 module-level declarations — ambiguous, un-bind rather than guess"}
  PASS  plan UN-BINDS ambiguous twiceAlias2 (2 module-level): {"a":"unbind","r":"2 module-level declarations — ambiguous, un-bind rather than guess"}
  PASS  plan UN-BINDS nested-only onlyNestedAlias (0 module-level): {"a":"unbind","r":"no module-level declaration in the declaring module — the nested pick is not provable"}
    applied 5, settled 5, remainingNested 0
  PASS  repair re-binds pathParse to mod:parse: target=mod:parse
  PASS  repair re-binds runCli to mod:run: target=mod:run
  PASS  repair un-binds ambiguous twiceAlias: target=null
  PASS  repair un-binds nested-only onlyNestedAlias: target=null
  PASS  un-bound row carries withdrawal policy + reason, basis removed: policy=withdrawn-ts-alias-nested-pick-ambiguous reason=no-unique-module-level-declaration basis=undefined
  PASS  remainingNested is 0: remaining=0
  PASS  repair is idempotent (second run plans 0): plan=0 applied=0
  PASS  fixed pass after repair rebounds 0: rebound=0
C. REAL STORE COPY — skipped (pass --copy <db> --corpus <root>)
FALSIFIER: ALL CONTROLS PASS
```

Copy controls (A + B + C on `.tmp-ts-alias/store-copy.db`), exact output:

```
C. REAL STORE COPY — reset alias rows, re-run FIXED pass, compare with repaired targets
    alias-basis bound rows on copy: 415
  PASS  copy carries the 415 alias-basis rows: rows=415
  PASS  cleared all 415 alias-basis rows: cleared=415
    fixed pass over reset copy: scanned 687, rebound 415, nestedPickAvoided 32, keptNestedOnly 0
  PASS  fixed pass re-binds exactly the 415 rows: rebound=415
  PASS  fixed pass avoided the nested pick on the 32 rows: nestedPickAvoided=32
  PASS  regenerated targets equal repaired targets (all 415): same=415 diff=0 missing=0
  PASS  no nested target after fixed pass: nested=0

FALSIFIER: ALL CONTROLS PASS
```

### 6.1 Copy-run numbers (MEASURED on `.tmp-ts-alias/store-copy.db`)

- repair dry-run on copy: `alias-basis rows 415 · already module-level 383 · nested-target rows 32 → rebind 32, unbind 0`
- repair `--apply`: `alias-basis rows 415 · nested-target rows 32 · planned 32 rebind + 0 unbind · applied 32 · remaining nested-target rows 0`;
  `rerun plan: 0 nested-target rows / 0 actions (idempotent: yes)`
- post-repair store query: `415|0` (alias rows | nested targets); 32 rows carry `aliasNestedPickRepair`
- pass-regeneration control: 415 rows reset to un-bound, fixed pass re-run:
  `scanned 687 · rebound 415 · nestedPickAvoided 32 · keptNestedOnly 0`;
  targets equal repaired targets `same=415 diff=0 missing=0`; `nested=0`.

Copy was deleted after the run; the live store was never written by this lane.

---

## 7. Commit / files

- `src/ast/typescript-alias-rebind.ts` — fixed rule (guard 6, module-level only), `aliasTargetRank`,
  `ALIAS_TARGET_ORDER_SQL`, `nestedPickAvoided`, `keptNestedOnly`.
- `validation/typescript-lane/repair_ts_alias_nested_picks.ts` — repair (dry-run default, `--apply`
  transactional, idempotent).
- `validation/typescript-lane/falsify_ts_alias_nested_pick.ts` — falsifier (A synthetic fixture,
  B repair both directions, C real-store-copy regeneration).
- `validation/typescript-lane/typescript-alias-nested-picks-32.json` — the 32 rows, per-row.
- `validation/typescript-lane/TYPESCRIPT-ALIAS-NESTED-PICK-FIX.md` — this page.

Commit hash: see `git log -1 --format=%H -- validation/typescript-lane/TYPESCRIPT-ALIAS-NESTED-PICK-FIX.md src/ast/typescript-alias-rebind.ts`.
