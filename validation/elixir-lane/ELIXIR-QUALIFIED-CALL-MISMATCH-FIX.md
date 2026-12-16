# ELIXIR — QUALIFIED-CALL REBIND: MODULE-OWNER MISMATCH FIX (2026-12-15)

**Status: FINAL** — pass fixed, 10 mis-bound rows un-bound on the live store after a backup.
Wrong rate re-measured: **4 WRONG / 4,307 decided = 0.09% whole-store** (the verifier's population);
**elixir-scoped 4 / 3,950 = 0.101%** (3,949 symbol-sourced + 1 file-level).

Store: `.tmp-en4b/elixir/projects/4c0cdc63a51841eb8cf46a245690a52ff12c2d78/brain.db` (plug, complete,
84 files, 0 errors; backup taken before the repair at `.tmp-en4b/pre-elixir-owner-backup.db`).

## 1. The defect

`applyElixirQualifiedCallRebind` (`src/ast/elixir-qualified-call-rebind.ts`, wired in
`script/apply-guards.ts:212`) resolved `Module.fun/arity` by: module name → unique file, then leaf
declaration by `(file_id, name)` + unique arity match. It never checked that the leaf's **owner
module** is the module the row names. One Elixir file can declare a top-level module and nested
modules (`defmodule Plug.StaticTest` containing `defmodule FilterPlug`); the row names the INNER
module, but the outer `call/2` was the only `call` declaration in the file, so the pass bound the
outer function.

Measured on the store: 255 bound rows carry
`bindingBasis='r2-module-qualified-call-resolved-through-its-own-module'`; 245 have target owner
== named module; **10 MISMATCH**:

| row | counted | bound to |
|---|---:|---|
| `Plug.StaticTest.FilterPlug.call/2` (`test/plug/static_test.exs` 948/951/954/957/960) | 5 | `Plug.StaticTest.call/2` @ line 13 |
| `Plug.StaticTest.RaiseOnMissingOnlyPlug.call/2` (`static_test.exs` 982/985/988) | 3 | `Plug.StaticTest.call/2` |
| `Plug.DebuggerTest.StyledRouter.call/2` (`debugger_test.exs` 380/390) | 2 | `Plug.DebuggerTest.Router.call/2` @ line 32 |

The inner modules declare their `call/2` via `use Plug.Builder`; the store has no `call` symbol under
them (`Plug.StaticTest.FilterPlug` / `.RaiseOnMissingOnlyPlug` / `.StyledRouter`). So the right
outcome is a **refusal**, not a guess at the outer `call`.

## 2. The fix (`src/ast/elixir-qualified-call-rebind.ts`)

- `leafStmt` now selects the leaf's owner (`owner_symbol_id`, owner `name` and `symbol_type`).
- A candidate is admitted only when its owner module is **EXACTLY** the module the row names
  (`ownerName === mod`; no owner recorded keeps the pre-existing rule). An ancestry test would
  re-accept 6 of the 10 (`Plug.StaticTest.FilterPlug` has owner `Plug.StaticTest`), so equality is
  load-bearing.
- A row whose candidates are all owner-mismatched is refused and counted in the new
  `keptOwnerMismatch` result field (same counted-not-dispositioned pattern as `keptAmbiguousLeaf` /
  `keptNoModule`), and left in the GAP.

## 3. The repair (`script/m14/elixir-qualified-call-mismatch-repair.ts`)

Un-binds the 10 already-mis-bound rows: `target_symbol_id=NULL`, `is_cross_file=0`,
`bindingPolicy='withdrawn-elixir-qualified-call-owner-mismatch'`, reasonCode
`the-module-qualified-row-names-a-nested-module-whose-declaration-was-bound-to-a-leaf-owned-by-an-outer-module-wrong-module`,
`withdrawnFromBasis`, `withdrawnTarget`, `withdrawnAt`. Dry-run default (read-only), `--apply`
transactional + idempotent.

Live run:
```
npx tsx script/m14/elixir-qualified-call-mismatch-repair.ts <db>            # dry-run: basis 255, mismatched 10
npx tsx script/m14/elixir-qualified-call-mismatch-repair.ts <db> --apply
  APPLIED: 10 rows un-bound ... after: mismatched=0 (expected 0) · rows carrying policy=10 · IDEMPOTENT · RESULT: PASS
```

## 4. Falsifier (`validation/elixir-lane/falsify_elixir_qualified_owner.ts`) — before/after

Synthetic fixture (top-level `Plug.StaticTest`, nested `FilterPlug` with owner `Plug.StaticTest`,
the only `call/2` owned by the outer module, one unbound row naming `Plug.StaticTest.FilterPlug.call/2`):

- OLD pass (snapshot `validation/elixir-lane/elixir-qualified-call-rebind.old.ts`): **binds** the
  inner-module row to the outer `call/2` (the defect) — rebound 3.
- FIXED pass: **refuses** it (`keptOwnerMismatch=1`), binds the inner module's own `passthrough/2`
  and the outer `Plug.StaticTest.call/2` (rebound 2), idempotent.
- REPAIR after old pass: classifies 1 mismatch, un-binds 1, writes the policy, leaves the two correct
  bindings alone, idempotent; the fixed pass afterwards re-binds nothing.
- **RESULT: PASS** (16 assertions).

Copy end-to-end (`.tmp-en4b/probe/fixpos.db`, deleted): repair applied 10, then the fixed pass on
the repaired copy rebound 0 (`scanned 79, rebound 0, keptNoModule 42, keptOwnerMismatch 2`), basis
bound 255 → 245.

## 5. Wrong rate re-measured on the live store after the repair

`python3 validation/elixir-lane/verify_elixir_population.py <db> .corpus3/elixir-plug`:

| | before (12-15 reconciliation) | after owner fix |
|---|---:|---:|
| whole-store resolved / decided | 4,317 / 4,317 (from the 12-15 run: 4,317 examined, 4,303 OK + 14 WRONG) | **4,307 / 4,307** (4,303 OK + 4 WRONG) |
| elixir-scoped decided | 3,960 (3,959 symbol + 1 file-level) | **3,950** (3,949 symbol + 1 file-level) |
| elixir-scoped WRONG | 14 (0.354%) | **4 (0.101%)** |
| whole-store WRONG | 14 (0.324%) | **4 (0.09%)** |
| per type | calls 1,624-ish with 14 wrong | calls 1,624 with **4** wrong |

The 10 module-mismatch wrongs are gone. The 4 remaining are the calls→`@type` rows
(`lib/plug/test.ex:272 req_cookies`, `test/plug/builder_test.exs:101/95 assigns`,
`test/plug_test.exs:87 halted`) — a separate resolver fault (a call bound to a non-callable `type`
symbol), not this pass. Output: `validation/elixir-lane/results-after-owner-fix-2026-12-15.txt`.

(Scope note: the verifier judges the WHOLE store's resolved population — 4,307 after the repair
(4,317 before, exactly −10 for the un-bound rows), which is all languages. The elixir-scoped
population is 3,950: 3,949 symbol-sourced (`lower(sf.language)='elixir'`) + 1 file-level row
(`lib/plug/conn.ex:Plug.Conn.Unfetched:references:1`). Quote the scoped 4/3,950 = 0.101% for the
language and the whole-store 4/4,307 = 0.09% when citing the verifier's own denominator.)
