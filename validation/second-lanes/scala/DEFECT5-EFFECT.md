# Defect 5 on scala — what the external-claim refutation actually recovers

Measured 2026-12-15 by `scala-d5-proof`. **No `bb index` was run. `src/` was not touched.** The
patch was exercised as a bare SQL statement against a **copy** of the scala store; it was not applied
to source, because a `+`-prefixed line in a `.patch` file cannot be executed and the brief scoped the
work to measurement.

| | |
|---|---|
| Store (read) | `.tmp-small-langs/bb-data-scala/projects/c70a6c4b…/brain.db` (2.97 GiB, + 1.1 GiB WAL) |
| Store (written) | `.tmp-d5/brain.db` — `cp -a` of db+wal+shm, opened read-write |
| Corpus | `<corpus-root>/bb_tests/repositories/scala3` (18,446 `.scala`) |
| Oracle | `validation/second-lanes/scala/oracle-scala.ts <db> <corpus>` |
| Free space at start | 38 GB on `/`; `/tmp` is a 7.8 GB tmpfs and **cannot hold a 4.4 GB store**, so the copy went to the workspace scratch path, not `/tmp` |

Store identity: 950,850 relationships · 870,544 bound · 1 distinct `project_id` (the sha1 of the
corpus realpath) — the same store the brief describes.

## 1. The statement, applied verbatim

```sql
UPDATE brain_relationship
   SET metadata = json_remove(COALESCE(metadata, '{}'), '$.isExternalTarget', '$.externalReason')
 WHERE target_symbol_id IS NOT NULL
   AND json_extract(COALESCE(metadata, '{}'), '$.isExternalTarget') = 1;
```

`changes = 5806`. Runtime 14 s.

## 2. Before / after

| measure | before | after |
|---|---|---|
| bound rows carrying `isExternalTarget=1` | **5,806** | **0** |
| — of those, `externalReason='scala-stdlib'` | 1,856 | 0 |
| — of those, `externalReason='builtin-lib-type'` | 477 | 0 |
| — of those, `externalReason='project-scope-bare-name'` | 2,664 | 0 |
| — of those, other/no reason | 809 | 0 |
| UNBOUND rows carrying `isExternalTarget=1` | 19,567 | 19,567 (unchanged) |
| bound rows carrying `isStdlib=1` | 0 | 0 |
| total relationships | 950,850 | 950,850 |
| **bound rows (`target_symbol_id IS NOT NULL`)** | **870,544** | **870,544** |
| rows whose metadata text changed | — | **5,806** (exactly the targeted set) |

## 3. The critical check — the claim changed, no binding did

The statement only strips metadata, and that is what the store shows:

- **bound-row count: 870,544 → 870,544 — identical.**
- A metadata-independent hash over every bound row, keyed on
  `id | target_symbol_id | target_external | source_symbol_id | relationship_type` and ordered by id:
  **`111e89fb…e8f8` before and after — byte-identical.** The same hash over all 950,850 rows
  (`id | target_symbol_id | target_external`) is also identical (`d534af3d…cbc`).
- Every one of the 5,806 changed metadata blobs was parsed and diffed: deleting only
  `isExternalTarget` and `externalReason` reproduces the after-blob exactly in **all 5,806** cases. No
  other key was disturbed.
- The 19,567 *unbound* rows that carry the same claim are untouched, which is the correct scope: a
  row with no binding has nothing to refute it.

**Conclusion: defect 5 recovery costs zero bindings.** The patch is not wrong on this axis.

## 4. Oracle, before vs after (same corpus, same store copy)

| arm | before | after |
|---|---|---|
| ARM 1 plant-target | 2,010 decided · 1,375 not bound · **1** wrong file | identical |
| ARM 2 plant-plant | 12,185 decided · **24** missed | identical |
| ARM 3 control-open | 2,157 decided · **185** wrongly bound | identical |
| **ARM 4 self-contradiction** | **888 decided · 888 contradicted** | **0 decided · 0 contradicted** |
| ARM 4 leaf-name collisions excluded | 0 | 0 |
| undecidable (excluded) | 28,616 | 28,616 |
| disclosed, not scored | 4,335 | 4,335 |
| **DECIDED** | **17,240** | **16,352** |
| **WRONG** | **2,473** | **1,585** |
| **wrong-rate** | **14.345 %** | **9.693 %** |

ARMs 1–3 are bit-identical in every count, which is the expected result of a metadata-only write and
a second independent confirmation the mutation did not move a single binding.

## 5. What the 888 actually are

All 888 fall inside the 2,093 rows whose claim text is falsified by the row's own binding
(`scala-stdlib` 1,856 + `builtin-lib-type` 477 before the leaf-match filter):

| root of the imported specifier | claim | bound rows |
|---|---|---|
| `scala.*` | `scala-stdlib` | 1,324 |
| `java.*` | `scala-stdlib` | 520 |
| other | `builtin-lib-type` | 240 |
| `java.*` | `builtin-lib-type` | 237 |
| other | `scala-stdlib` | 12 |

These are rows where scala3's own shipped library declares the FQN (`library/src/scala/util/Try.scala`
declares `scala.util.Try`) and the store correctly bound the symbol — LEDGER §1.61's adjudicated
`scala.*` class, which the oracle already excludes from ARM 1 but which ARM 4 still sees as a row
that is "both resolved and absent". That is the defect: the claim survives the binding that refutes
it.

## 6. Verdict for criterion 4

Defect 5 recovers **888/888 of the self-contradiction population and 0 other rows**, removes **exactly
the attacker's own evidence** (the same rows were counted in both `DECIDED` and `WRONG`, so DECIDED
drops by 888 and WRONG drops by 888), and moves scala from **14.345 % to 9.693 % wrong-rate** with
**no binding changed and no arm regressed**.

Caveat for the lead, stated so it is not read as a clean pass: this is a *self-consistency* fix, not a
resolution fix. It removes a store-contradicts-itself class; it does not repair the 1,375 ARM 1
not-bound rows, the 24 ARM 2 misses, or the 185 ARM 3 wrong binds. scala is at 5/7 and this is
**one** of the two defects gating criterion 4 — defect 4 (php/erlang r1 statement) is untouched by
this measurement, and this was measured with a hand-issued statement, not through a re-index, so a
run through the real post-phase remains unproven.

## 7. Reproduce

```bash
cp -a <store>/brain.db <store>/brain.db-wal <store>/brain.db-shm .tmp-d5/
node .tmp-d5/apply.cjs .tmp-d5/brain.db                  # the statement, project-scoped
npx tsx validation/second-lanes/scala/oracle-scala.ts .tmp-d5/brain.db \
  <corpus-root>/bb_tests/repositories/scala3
```

Scratch artefacts (`.tmp-d5/`, 4.4 GB) are disposable; the original store is unmodified.

---

## 7. Defect 4 does NOT apply to scala — measured, not assumed (lead, 2026-12-15)

The patch bundle pairs defect 4 (the `applyR1ScopingRefusal` separator asymmetry) with defect 5. Their scala
effect is not comparable, and the difference matters for what remains outstanding:

```
scala rows tagged refused-r1-bare-leaf-unscoped   0
scala withdrawal classes (stage-invariant.ts)      (none) — 870,544 bound, 0.00% withheld
```

**The scala store contains no refusals at all.** So defect 4 — a fix to a withdrawal pass — is a strict **no-op**
for this lane. It recovers 7,629 rows on php and 5,475 on erlang because those stores are full of withdrawn rows;
scala has none to recover.

That re-attributes scala's remaining criterion-4 gap precisely:

| arm | rows | cause |
|---|---:|---|
| ARM 1 not bound | 1,375 | **defect 2 only** — `resolveDottedTargets` never runs on a full index (all 1,375 confirmed resolver-side, 0 analyzer-side) |
| ARM 2 misses | 24 | same |
| ARM 3 wrongly bound | 185 | defect 4 is NOT the cause; these need separate analysis |
| ARM 4 contradictions | 888 | **defect 5** — now measured, 888 → 0, zero bindings changed |

**So the patch's scala story is one defect, not two.** Defect 5 takes the wrong-rate 14.345% → 9.693%; defect 2
(running a resolver, which cannot be simulated in SQL) is what the remaining 1,375 + 24 rows need; and the 185
wrong bindings are a third, still-uncharacterised issue. Defect 4 is irrelevant here and should not be quoted as
a scala benefit.
