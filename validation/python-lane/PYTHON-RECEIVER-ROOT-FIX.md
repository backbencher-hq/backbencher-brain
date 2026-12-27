# Python receiver-root refusal — fixing the 89 wrong `r1-qualified-name` bindings

**Status: FIXED (guard + repair script + falsifier), and WIRED into the index pipeline.** Python-scoped
wrong **93 → 4 of 3,001 resolved (0.133%)** on a copy of the live store.

**Wiring update (2026-12-26, review pass B):** the guard is no longer standalone-only. Commit
`a40eafdf6` imports `applyPythonReceiverRootRefusal` in `src/ast/parallel-indexer.ts` and calls it
from `runPostProcessing` immediately after `applyR1ScopingRefusal` (where the `r1-qualified-name`
rows exist); the `--changed` refresh path calls it too (commit `9b0fa12c7`). A fresh `bb index`
therefore carries the refusal without the manual commands in §8, which remain the operator path for
a store that was built before the wiring. The standalone script is still the dry-run/census tool.
The live store is untouched until the Lead runs the commands in §8 (or reindexes).

## 1. The defect, stated precisely

`src/ast/parallel-indexer.ts` strategy 1 (the `_res_qname` UPDATE at lines ~8421–8431 and the
second site at ~9137–9147) writes `bindingBasis = 'r1-qualified-name'` by joining
`brain_relationship.target_external = _res_qname.qualified_name`. `_res_qname` is project-wide
(one row per distinct `qualified_name`, `MIN(id)` wins). For a **dotted member binding** the
analyzer put the full chain in `metadata.qualified` (`self.json.response`,
`ctx.request.blueprints`, `current_app.config`), but `target_external` is only the **leaf**, so
strategy 1 matches the leaf against every symbol in the project with that `qualified_name` and
picks the alphabetically-first same-named declaration — a decoy owner, almost never the class the
receiver's type reaches.

Measured on the flask store (`.tmp-py-lane/bb-head`, python-only source files):

| population | rows |
|---|---:|
| resolved `r1-qualified-name` rows | 374 |
| ... dotted `metadata.qualified` | 255 |
| ... root's import does not reach the target file (the candidate set) | 134 |
| ... verified **WRONG** (receiver-root audit) | **89** |
| ... verified **RIGHT** (type-compatible) | 45 |
| rows with no dot in `qualified` | 119 (untouched) |

The 89 wrong rows are the 88 receiver-root wrongs from
`PYTHON-CERTIFICATION-RECONCILIATION.md` §2.1 plus `rule.methods` (already one of the 5 automated
wrongs). The pre-existing `applyR1ScopingRefusal` scans 374 and withdraws **0** here: it tests
whether an import of the receiver ROOT reaches the target file, and import reachability does not
discriminate (wrong rows reach in 1/2/3 hops: 15/70/3; right rows: 35/9/1).

## 2. The fixed rule

`src/ast/python-receiver-root-refusal.ts` — `applyPythonReceiverRootRefusal(rawDb, projectId, options)`.

For every python row with a target and `bindingBasis = 'r1-qualified-name'` whose
`metadata.qualified` has a dot and whose final segment equals the target name:

1. Resolve the **receiver root's type** in the source file at the row's line:
   `self`/`cls` → enclosing class; `def` parameter annotation; `lambda` parameter typed from the
   enclosing call's `Callable` parameter (`record_once(lambda s: s.app…)` →
   `BlueprintSetupState`, through `DeferredSetupFunction = t.Callable[["BlueprintSetupState"], None]`);
   local assignment annotation/RHS (constructor calls, walrus, `with … as`, `for … in`); module-level
   annotation (`current_app: FlaskProxy = LocalProxy(…)`); imported class; imported module; class
   attribute annotation or `self.x = param` / `self.x = …` inference (`self.json: JSONProvider`,
   `self.app = app` where `app: Flask`).
2. Walk the intermediate segments through the receiver class's members and superclasses
   (`super_types` / `annotations.superTypes`, with a source class-header fallback when the column
   is empty), following property/method return types; `ContextVar[T].get(...)` → `T`,
   `te.Self`/`Self` → the receiver class.
3. Keep the binding when the final receiver class equals the target's owning class, or one is an
   ancestor of the other (subclass receiver inheriting a member; supertype receiver dispatching to
   a subclass override). Keep module-root rows whose imported module set contains the target file,
   and same-file targets.
4. Otherwise **withdraw**: `target_symbol_id = NULL`, `is_cross_file = 0`, remove `bindingBasis`,
   set `bindingPolicy = 'withdrawn-python-receiver-root'`, `withdrawalReasonCode` in
   `{receiver-type-mismatch, target-has-no-class-owner, receiver-type-unknown}`, and record
   `withdrawnTargetSymbolId`. The analyzer's original `reasonCode` is preserved. The update is
   `WHERE id = ? AND target_symbol_id IS NOT NULL`, and a withdrawn row no longer matches the
   `bindingBasis` predicate — the second run withdraws 0.

Producing pass location: `src/ast/parallel-indexer.ts` strategy 1 (`UPDATE brain_relationship …
SET … '$.bindingBasis', 'r1-qualified-name' … FROM _res_qname WHERE target_external =
_res_qname.qualified_name`). The guard is idempotent and is called in `runPostProcessing`
immediately after `applyR1ScopingRefusal` (wired by `a40eafdf6`; the bounded refresh path calls it
too, `9b0fa12c7`), so it can also be run by hand immediately after strategy 1. The bounded and full
calls both derive the corpus root from `brain_file` and fail closed (withdraw nothing) when the root
cannot be derived; that failure is now logged (`describeRootFailure`).

## 3. Counts (measured on a copy of the live store)

Store copy: `.tmp-py-lane/rr-fix/base.db` (byte copy of the flask store
`.tmp-py-lane/bb-head/projects/7102b4a8b774bc99c0fff012f8d16f25368e893e/brain.db`), corpus
`.corpus2/flask` (flask, 133 files). All writes below were on copies; the live store was opened
read-only only.

| measure | before | after |
|---|---:|---:|
| resolved rows (store, all languages) | 3,947 | 3,858 |
| python-scoped resolved rows (source path `.py`) | **3,090** | **3,001** |
| `r1-qualified-name` resolved rows (python) | 374 | 285 |
| dotted `r1-qualified-name` rows | 255 | 166 |
| receiver-root audit wrong rows still bound | 89 | **0** |
| receiver-root audit right rows still bound | 45 | 45 |
| `verify_resolved.py` python-scoped WRONG | 93 (5 automated + 88 receiver-root) | **4** (automated only) |
| python-scoped wrong rate | 3.010% | **0.133%** (4/3,001) |
| `verify_resolved.py` all-language WRONG / resolved (automated) | 6/3,947 (0.152%) | **5/3,858** (0.130%) |

`verify_resolved.py` after apply (copy): `TOTAL 3858 = 3481 OK + 5 WRONG + 372 UNVERIFIABLE + 0
NOSRC`; python-scoped re-derived from the per-row dump: 3,001 examined = 2,997 OK + 4 WRONG. The 4
remaining python wrongs are the pre-existing automated `decorates` rows
(`examples/celery/src/task_app/views.py:10/21/29/35`); the 1 automated `uses` row (`rule.methods`)
is withdrawn by this guard, and the 1 all-language `contains` WRONG is
`docs/_static/flask-name.svg` (not python source).

Before/after `bindingBasis` (resolved rows, store copy):

| basis | before | after |
|---|---:|---:|
| contains-eager | 840 | 840 |
| contains-structural | 1,280 | 1,280 |
| i13-ranked | 68 | 68 |
| import-rebound | 78 | 78 |
| js-same-file-declaration | 14 | 14 |
| owner-member | 501 | 501 |
| **r1-qualified-name** | **374** | **285** |
| r2-bare-name | 1 | 1 |
| r2-bare-name-same-file | 3 | 3 |
| structural-declared-both-ends | 788 | 788 |

Withdrawal reasons (89): `receiver-type-unknown` 68, `target-has-no-class-owner` 14 (7
`ctx.request.blueprints` → `blueprints` module, 4 `current_app.config` → `config` module, 1
`self.jinja_env.globals` → `globals` module, 1 `self.json.dumps` → `json` function, 1
`app.config.update` → `blog.update` function), `receiver-type-mismatch` 7 (`ctx.request.blueprint`
→ BlueprintSetupState, `req/request/rule.endpoint` → Scaffold, `ctx.app.name` / `self.app.name` →
CertParamType, `self.config.get` → `_AppCtxGlobals`).

Keep breakdown: 49 receiver type-match (45 receiver-root audit right rows + 4 dotted rows outside the 134-row audit whose receiver type resolved to the target owner; including `self.json.response` → JSONProvider vs
DefaultJSONProvider descendant, `current_app.*` → FlaskProxy → Flask/Scaffold/App, `s.app.*` →
BlueprintSetupState.app → App, `self.session_interface.*`, `si.*` → SessionInterface) + 117
module-root rows (untouched, target file contained in the imported module set).

## 4. Falsifier — before/after

`script/m14/python-receiver-root-refusal-falsify.ts` plants synthetic python rows in a throwaway
store copy and asserts every rule arm. **Before** the guard (a name-only rule, which is what
strategy 1 does) all 11 plants start bound; the old import-reachability test (`applyR1ScopingRefusal`)
withdraws 0 of the 4 negatives on the real store. **After** the guard:

```
BEFORE: 11 plants bound
RESULT: scanned 11 · kept 6 · withdrawn 4 (type-mismatch 1, no-class-owner 2, unknown-receiver 1)
        skipped-not-applicable 1 (qualified leaf ≠ target name)
POSITIVES kept (6): attr-inference, ancestor, descendant, lambda-param, module-root, same-file
NEGATIVES withdrawn (4): unknown-receiver, type-mismatch, no-class-owner, module-root-elsewhere
IDEMPOTENT: second run scanned 7 surviving r1 rows, kept 6, withdrawn 0, skipped 1
FALSIFIER PASS
```

Plant shapes: `self.model.method()` (inferred `model = Owner()`), `self.inherited` (Child extends
Base), `self.provider.render()` (Provider-typed receiver, DefaultProvider target), lambda
`s.app.method()` (DeferredSetupFunction), `json_mod.loads()` (module root), same-file
`self.local_method`; negatives: `ctx.target` (unknown receiver), `req.endpoint` (Request receiver vs
Scaffold target), `app.config` (module target), `json_mod.dumps` (module root whose target is in
another file); `app.something` is skipped as not applicable.

## 5. Copy verification

All on copies, never the live store:

- `.tmp-py-lane/rr-fix/base.db` — byte copy of the live flask store; dry run and before-receipt.
- `.tmp-py-lane/rr-fix/apply2.db` — fresh copy, `--apply`; verifier run and after-receipt.
- `.tmp-py-lane/rr-fix/falsify.db` — fresh copy for the falsifier (mutated by the plants).

Verifier receipts (tracked): `validation/python-lane/out/verify-rr-fix-base.json`,
`validation/python-lane/out/verify-rr-fix-after.json`; per-row dumps
`validation/python-lane/out/rr-fix-rows-before.jsonl`,
`validation/python-lane/out/rr-fix-rows-after.jsonl` (re-derived to python scope: 3,090 →
3,001 examined, OK 3,085→2,997, WRONG 5→4 automated plus receiver-root 88→0).

The withdrawn set was compared by `(metadata.qualified, file:line)` with
`validation/python-lane/out/r1-receiver-wrong.txt`: 89/89 equal, 0 extra, 0 missing; all 45 right
rows remain bound.

## 6. Files changed

- `src/ast/python-receiver-root-refusal.ts` — NEW guard (`applyPythonReceiverRootRefusal`,
  `PYTHON_RECEIVER_ROOT_POLICY`, `deriveRoot`).
- `script/m14/python-receiver-root-refusal.ts` — NEW operator script: dry-run default, `--apply`,
  `--db`, `--corpus`, before/after census and audit counts; refuses `--apply` on the live
  `.tmp-py-lane/bb-head/` store without `--allow-live`, and on an active `.index.lock`.
- `script/m14/python-receiver-root-refusal-falsify.ts` — NEW falsifier (synthetic plants in a
  throwaway copy; refuses to touch the live store).
- `validation/python-lane/PYTHON-RECEIVER-ROOT-FIX.md` — this file.
- `validation/python-lane/out/verify-rr-fix-{base,after}.json` and
  `validation/python-lane/out/rr-fix-rows-{before,after}.jsonl` — receipts.
- `src/ast/parallel-indexer.ts` — WIRED since commit `a40eafdf6`: imports the guard and calls it in
  `runPostProcessing` right after `applyR1ScopingRefusal`; the `--changed` path calls it as well
  (`9b0fa12c7`). The guard's own refusal policy and counters are unchanged.

## 7. Commit

Commit hash: see `git log -1 --format=%H -- validation/python-lane/PYTHON-RECEIVER-ROOT-FIX.md
src/ast/python-receiver-root-refusal.ts script/m14/python-receiver-root-refusal.ts
script/m14/python-receiver-root-refusal-falsify.ts`.

Commit message: `python: receiver-root refusal withdraws 89 wrong r1-qualified-name bindings —
scoped wrong 93->4/3,001 (0.133%)`.

## 8. Exact commands for the Lead (live store)

The live store is `.tmp-py-lane/bb-head/projects/7102b4a8b774bc99c0fff012f8d16f25368e893e/brain.db`.
Run the dry run first (read-only), then apply, then re-measure. Never run on the live store without
an explicit `--allow-live` (the script refuses without it).

```bash
cd <corpus-root>/mcp/backbencher-brain
DB=.tmp-py-lane/bb-head/projects/7102b4a8b774bc99c0fff012f8d16f25368e893e/brain.db

# 1) DRY RUN (read-only; prints before counts + what would be withdrawn)
npx tsx script/m14/python-receiver-root-refusal.ts --db "$DB" --corpus .corpus2/flask

# 2) APPLY to the live store (explicit --allow-live; backs up nothing — copy first if desired)
cp "$DB" .tmp-py-lane/rr-fix/live-before.db
npx tsx script/m14/python-receiver-root-refusal.ts --db "$DB" --corpus .corpus2/flask --apply --allow-live

# 3) RE-MEASURE (verifier; python-scoped rows = source path ends .py)
python3 validation/python-lane/verify_resolved.py "$DB" flask .corpus2/flask
# expect: resolved 3,858 = 3,481 OK + 5 WRONG + 372 UNVERIFIABLE; python-scoped
#         3,001 resolved = 2,997 OK + 4 WRONG (0.133%)

# 4) IDEMPOTENCE CHECK (second run must withdraw 0)
npx tsx script/m14/python-receiver-root-refusal.ts --db "$DB" --corpus .corpus2/flask --apply --allow-live
# expect: withdrawn 0, scanned 285, kept 166 (49 type-match + 117 module-root), skipped 119
```

Expected after `--apply`: `r1-qualified-name` 374 → 285; resolved 3,947 → 3,858 store-wide (python
3,090 → 3,001); receiver-root wrong rows bound 89 → 0; right rows bound 45 → 45; python-scoped
wrong 93 → 4 (0.133%).

## 9. Honest limits

- The guard reads source from the corpus root (`deriveProjectRoot` from `brain_file.path`, or
  `--corpus`). A store whose recorded `path` does not end in `relative_path` yields no root and the
  guard withdraws nothing (counted as `scanned 0` rather than guessing).
- The rule is written for the python lane's flask store; it keys on `metadata.qualified`, which
  only the python analyzer publishes on dotted member rows (255 of 374 r1 rows here).
- Type resolution is syntactic (annotations, assignments, constructor calls, class headers,
  `super_types`), not a full type checker. When it cannot establish a receiver type it withdraws
  (`receiver-type-unknown`, 68 rows) — the same refusal stance as `applyJavaUntypedReceiverRefusal`:
  a name on an untyped receiver is not evidence of a binding.
