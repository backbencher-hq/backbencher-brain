# PROPOSAL — the claim guard for the name-binding ladder

**Status:** proven in a falsifier, NOT applied. `src/ast/parallel-indexer.ts` was never edited.
**Lane:** lua (second-lanes), 122-file store at `.tmp-s2-lua`.
**Falsifier:** `validation/second-lanes/lua/verify-i13-claim-guard.ts` — `npx tsx` it, exit 0.

---

## 1. The defect

`applyImportFileClaims` (`src/ast/import-resolution.ts`) enforces a file claim correctly: a row
whose `metadata.importProjectFile` names one file but whose `target_symbol_id` points into another
is **detached**. Measured on a fresh copy of the store, that pass is exact and idempotent:

```
claims pass #1: bound 0, honoured 60, detached 55   ->  159 claimed rows, 0 mis-bound
claims pass #2: bound 0, honoured 60, detached 0    ->  159 claimed rows, 0 mis-bound
byReason: { "file-claim-already-honoured": 60, "file-claim-no-identity-in-claimed-file": 47 }
```

**It is also the only thing that runs the claim rule.** Every later pass that binds
`target_symbol_id` by a LEAF/NAME match joins on `target_external` or on a symbol id and never
reads `metadata.importProjectFile`, so the detachment it just performed is immediately undone.
Because the ladder's order is fixed, the undo is deterministic and survives re-index.

Measured on the shipped store — `159` claimed `imports` rows, `47` unbound, `60` correct,
**`52` bound to a file other than the file the row itself names**:

| `bindingBasis` | mis-binds | who binds it |
|---|---:|---|
| `i13-ranked` | 39 | `r3c` — the leaf-ranked plan over `_res_best` (`parallel-indexer.ts:9395`) |
| `structural-declared-both-ends` | 7 | the EN-4 backfill (`:12820`), which labels any resolved row left with **no basis** — see §5 |
| `r2-bare-name` | 6 | `r2` — unambiguous bare name over `_res_name` (`:9066`), and its leaf loop (`:9188`) |

All 159 claims name a file the store holds (`claim_indexed = 159/159`), so "the claim is not
checkable here" explains none of the 52. Examples:

```
claim=lua/luassert/assert.lua     target=luassert.assert      bound->lua/luassert/array.lua
claim=lua/luassert/namespaces.lua target=luassert.namespaces  bound->scripts/generate_luassert_types.lua
claim=lua/say.lua                 target=say                  bound->lua/luassert/array.lua
```

A wrong binding is worse than no binding: the store holds, on the row itself, the evidence that
refutes its own answer.

---

## 2. The rule, and why it belongs in each pass rather than after them

> A row that names a claiming file must not be bound to a symbol that lives anywhere else.

This is **not** a preference the ladder is entitled to outvote. `r1`'s own project-wide arm already
refuses a name match when the row states stronger evidence
(`parallel-indexer.ts:5507` excludes bases `import-path`, `include-graph`, `i13-ranked`); the claim
is the same kind of evidence, and the ladder is the only place it can be honoured for the rows the
claims pass cannot reach, because the claim pass only fills/detaches rows carrying
`relationship_type = 'imports'` and the ladder binds every kind.

Placing the guard **in each pass's `WHERE`** — rather than sweeping the store afterwards — matters
for two reasons:

1. A post-pass sweep would have to run after the *last* binder in an ~1,000-line function that four
   other lanes are actively editing. A `WHERE` clause travels with the statement it belongs to.
2. Refusing the bind leaves the row `NULL`, which is the state the claims pass deliberately chose.
   A sweep that instead re-detached would produce the same end state but would *silently overrule*
   whatever a later, stronger pass had decided — the exact inversion K8 already had to fix.

---

## 3. The exact clauses

The rule, spelled once (this is the whole proposal):

```sql
AND NOT (json_extract(COALESCE(brain_relationship.metadata, '{}'), '$.importProjectFile') IS NOT NULL
         AND json_extract(COALESCE(brain_relationship.metadata, '{}'), '$.importProjectFile') <> (
               SELECT gf.relative_path FROM brain_symbol gs
                 JOIN brain_file gf ON gf.id = gs.file_id
                WHERE gs.id = <the pass's candidate symbol>))
```

`<the pass's candidate symbol>` is each statement's own `SET` expression. Eight statements in the
ladder bind by name, and **eight need it** — the own-file passes are not exempt, because a row whose
own file is not its claimed file is precisely a cross-file mis-bind:

| site | statement | candidate expression |
|---|---|---|
| `:8946` | `r0own` — own-file qualified name | `_res_qname_own.symbol_id` |
| `:9015` | `r0ownName` — own-file bare name | **the source symbol's file** (see note) |
| `:9051` | `r1-qualified-name` | `_res_qname.symbol_id` |
| `:9066` | `r2-bare-name` | `_res_name.symbol_id` |
| `:9144` | `r3-suffix-own` | `_res_qsuffix_own.symbol_id` |
| `:9158` | `r3-suffix-global` | `_res_qsuffix.symbol_id` |
| `:9188` | `r2-bare-name` leaf loop (`leafUpdate`) | `_res_name.symbol_id` |
| `:9395` | **`r3c` / `i13-ranked`** | `b.symbol_id` |

**Note on `r0ownName`.** Its candidate lives in a `SET` subquery aliased `c`, and SQLite does not
expose that alias to the statement's `WHERE` (the file's own comment at `:9007` documents the same
restriction: "no such column"). The pass binds only candidates with `c.file_id = src.fid`, i.e. the
**source's own file**, so the guard spells the candidate's file as the source's file — the rule
specializes, it does not weaken:

```sql
AND NOT (json_extract(COALESCE(brain_relationship.metadata, '{}'), '$.importProjectFile') IS NOT NULL
         AND json_extract(COALESCE(brain_relationship.metadata, '{}'), '$.importProjectFile') <> (
               SELECT sf.relative_path FROM brain_symbol ss
                 JOIN brain_file sf ON sf.id = ss.file_id
                WHERE ss.id = brain_relationship.source_symbol_id))
```

The `r3c` site — the one the brief named — is:

```sql
      UPDATE brain_relationship
      SET target_symbol_id = b.symbol_id,
          metadata = json_set(COALESCE(metadata,'{}'), '$.bindingBasis', 'i13-ranked'),
          is_cross_file = CASE
            WHEN <sourceFileIdSql()> IS NULL OR b.symbol_file IS NULL THEN brain_relationship.is_cross_file
            WHEN <sourceFileIdSql()> <> b.symbol_file THEN 1 ELSE 0 END
      FROM _res_best b
      WHERE b.full = brain_relationship.target_external
        AND b.src_id IS brain_relationship.source_symbol_id
        AND brain_relationship.target_symbol_id IS NULL
        AND brain_relationship.target_external IS NOT NULL
        AND brain_relationship.project_id = '${projectId}'
+       AND NOT (json_extract(COALESCE(brain_relationship.metadata, '{}'), '$.importProjectFile') IS NOT NULL
+                AND json_extract(COALESCE(brain_relationship.metadata, '{}'), '$.importProjectFile') <> (
+                      SELECT gf.relative_path FROM brain_symbol gs
+                        JOIN brain_file gf ON gf.id = gs.file_id
+                       WHERE gs.id = b.symbol_id))
```

Cost: one indexed subquery per candidate row, on `brain_symbol`'s primary key — the same shape
`sourceFileIdSql()` already runs in every one of these statements' `SET` clause.

---

## 4. The proof

`validation/second-lanes/lua/verify-i13-claim-guard.ts` runs the **real** ladder: it reads
`src/ast/parallel-indexer.ts`, slices out the ladder block plus the module-local
`bindGoReceiverCalls`, adds a `sourceFileIdSql` import and a positional-`run` shim, and **injects
the guard by string replacement into a temp module** — the file on disk is never opened for
writing, and the harness asserts `git status --porcelain` is empty for
`src/ast/parallel-indexer.ts` and `src/ast/import-resolution.ts` before exiting. The claims pass is
the real `applyImportFileClaims`, imported and called.

```
AS SHIPPED: 159 claimed · 60 correct · 47 unbound · 52 MIS-BOUND  (i13-ranked 39 · structural 7 · r2-bare-name 6)

ARM 1 REPRODUCE   real claims pass -> 0 mis-bound; UNGUARDED ladder from source -> 65 mis-bound
                  (i13-ranked 40 · r2-bare-name 18 · import-project-file 7)
                  non-vacuity: 65 >= 20 required
ARM 2 FIX         identical start state, GUARDED ladder -> 0 mis-bound          65 -> 0
ARM 3 NON-VACUOUS claimed rows bound into their claim: 60 before, 60 after      PASS
                  327 name bindings still made by the guarded ladder
ARM 4 HONEST COST rows the guard changed: 65 — all 65 claimed AND previously
                  mis-bound; 0 already-correct rows moved; 0 unclaimed rows moved;
                  0 re-pointed (the guard only refuses)                          PASS
```

`src/ast/parallel-indexer.ts` and `src/ast/import-resolution.ts`: **never edited**. `tsc --noEmit` on
`tsconfig.json` is clean, and clean again with the file checked explicitly.

The 65-versus-52 gap is the harness being honest rather than tuned: the shipped store passed through
the parts of the pipeline that live *outside* this slice (the package-scoped and P0-2 binding gates,
the cross-language pass), which withdraw some of the ladder's answers before the store is written.
The defect is the same one; the slice reproduces it on its own.

---

## 5. What this does NOT fix, and why `structural-declared-both-ends` is in the table

The 7 `structural` rows are **not** produced by a structural pass. The EN-4 backfill at `:12820`
labels *any* resolved row left with `bindingBasis IS NULL` as `structural-declared-both-ends`,
because its contract is "a row that resolved but carries no basis through any path was resolved
structurally". The `leafUpdate` loop at `:9188` is the one name pass that stamps **no** basis — so
its rows reach that backfill and are mislabelled. That is why guarding `:9188` is what removes them
(after the guard, the residual 7 fell away and 11 vanished with the other seven sites).

So this proposal closes the mis-binds, and §5 is a separate, smaller defect it exposes: the
`leafUpdate` loop should stamp its own basis. That is a one-line `metadata = json_set(...)` on a
statement this proposal already touches, so both can land together — but they are distinct claims
and the verifier only proves the first.

---

## 6. Applying it

Three edits, no new files, no schema change, no id changes:

1. Add the guard clause to the eight statements in §3.
2. Add `metadata = json_set(COALESCE(metadata,'{}'), '$.bindingBasis', 'r2-bare-name-leaf')` to the
   `leafUpdate` statement (`:9188`) so the EN-4 backfill stops mislabelling its rows.
3. Re-run `npx tsx validation/second-lanes/lua/verify-i13-claim-guard.ts` — it is written to fail
   if the guard is not in every statement, and after the source edit the injected guards would
   double-apply, so the verifier's final form should be re-derived at that point (replace the
   injection with a direct assertion that each statement already contains the clause).

**Acceptance on the real store after a re-index:** `52 -> 0` mis-binds, `60` honoured rows unchanged,
`47` unbound unchanged.
