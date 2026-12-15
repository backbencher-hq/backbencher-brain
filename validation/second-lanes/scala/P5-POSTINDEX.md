# Scalability check: does defect 5 work as a lane-owned POST-INDEX pass?

Measured 2026-12-15 by `scala-c2-close`. **No `bb index` was run. `src/` was not touched. The real
store was opened READ-ONLY and never written.** Every number below comes from
`.tmp-scala-p5/store/brain.db`, a `cp -a` copy (db + wal + shm) of the scala store.

**Answer: yes.** `p5-refute-bound-externals.ts` is a working, idempotent, invariant-checked
post-index pass. It closes ARM 4 (888 → 0) with the bound-row count and a SHA-256 over every bound
row byte-identical. **It does not close criterion 4** — see §5.

## 1. The pass

`validation/second-lanes/scala/p5-refute-bound-externals.ts`, modelled on the solidity lane's
`p4-apply-external.ts`: a standalone script that runs AFTER `bb index`, opens the finished store, and
mutates it through the statement `DEFECT5-EFFECT.md` proved. It does not import `src/`, because the
production call site (`parallel-indexer.ts`) is a shared file this lane may not edit — the same
constraint the solidity lane worked under.

```
npx tsx validation/second-lanes/scala/p5-refute-bound-externals.ts <brain.db> [--apply] [--project <id>]
    [--source-language <lang>|--store-wide] [--log <file>]
```

| property | how it is enforced |
|---|---|
| **dry-run by default** | `--apply` is the only write path; the DB is opened `readonly: !APPLY` |
| **bindings cannot move** | bound-row count + SHA-256 over `id│target_symbol_id│target_external│source_symbol_id│relationship_type` of all 870,544 bound rows, before and after; a move is exit 1 |
| **unbound rows untouched** | unbound-with-claim counted before/after, asserted equal |
| **idempotent** | the WHERE clause excludes a row once its claim is gone |
| **recoverable** | every retracted row is written to a JSONL retraction log BEFORE the UPDATE |
| **scoped, not store-wide** | `--source-language scala` (default) restricts to rows whose source file ends `.scala`, the same predicate the oracle uses |

## 2. The scoping defect this pass had to fix in its own first draft

A first version scoped the language with `EXISTS (SELECT 1 FROM brain_symbol s JOIN brain_file f …)`.
**It selected 196 rows, of which 0 were ARM 4.** MEASURED: **all 888 ARM 4 rows are file-level —
`source_symbol_id IS NULL`** — so no symbol join can see them. The oracle recovers the file from the
row id (`<proj>:rel:file:<path>:<target>:<type>:<line>`), and the pass now does the same via `substr`.
This is the oracle's own C1 defect in a new costume, and it is why the pass is scoped by FILE PATH,
not by language column. Verified: with the id-derived path the scope selects **1,855 rows, 888 of
them `imports`** — every ARM 4 row and nothing else in that arm.

## 3. Before / after on the copy

Applied: **1,855 claims retracted, 0 bindings changed.**

| measure | before | after |
|---|---|---|
| total relationships | 950,850 | 950,850 |
| **BOUND rows** | **870,544** | **870,544** |
| unbound rows | 80,306 | 80,306 |
| bound rows carrying `isExternalTarget=1` | 5,806 | 3,951 |
| unbound rows carrying `isExternalTarget=1` | 19,567 | **19,567 (untouched — correct scope)** |
| rows changed | — | 1,855 |
| **bound binding SHA-256 (first 16)** | `fb124bb78387f2d6…` | `fb124bb78387f2d6…` |

Per-reason after: `scala-stdlib` 1,856 → **1**, `builtin-lib-type` 477 → 477, `project-scope-bare-name`
2,664 → 2,664, others unchanged. Per-type: `imports` 1,026 → 138, `references` 3,255 → 2,374.

Note the scope differs from `DEFECT5-EFFECT.md`'s 5,806 by design: that measurement was store-wide;
this pass retracts only the rows the scala lane owns. The 477 `builtin-lib-type` rows left behind are
sourced outside the scala tree and are another lane's claims.

## 4. Oracle, same corpus, same binary, two stores

| | before (real store, read-only) | after (copy, p5 applied) |
|---|---|---|
| ARM 1 decided · not bound · wrong file | 2,018 · 1,379 · 1 | 2,018 · 1,379 · 1 |
| ARM 2 decided · missed | 12,197 · **24** | 12,197 · **24** |
| ARM 3 decided · wrongly bound | 2,152 · **182** | 2,152 · **182** |
| **ARM 4 self-contradiction** | 888 decided · **888 contradicted** | **0 decided · 0 contradicted** |
| undecidable (excluded) | 28,478 | 28,478 |
| disclosed, not scored | 4,458 | 4,458 |
| **DECIDED** | **17,255** | **16,367** |
| **WRONG** | **2,474** | **1,586** |
| **wrong-rate** | **14.338 %** | **9.690 %** |

ARMs 1–3 are bit-identical, which is the second independent confirmation that no binding moved.

Idempotency, measured: a second `--apply` reports `targeted rows: 0`, `rows changed: 0`, same hash,
exit 0.

`npx tsc --noEmit` → **exit 0** (and the script also typechecks standalone under `--strict`).

## 5. Does this make criterion 4 closable? — **No, and it must not be recorded as such.**

The pass is real and it fully closes the ARM 4 class. That is **one** instrument, not the criterion.
What survives it, unchanged and unimproved:

| arm | rows | why p5 cannot reach it |
|---|---:|---|
| ARM 1 not bound | 1,379 | resolution never happened — a metadata write cannot create a binding |
| ARM 1 wrong file | 1 | a wrong bind is a wrong bind |
| ARM 2 missed | 24 | same resolver gap |
| **ARM 3 wrongly bound** | **182** | these are WRONG BINDS, and the brief's figure of 185 is now 182 on this oracle version — p5 changes none of them |

**9.690 % is not 0 %.** Criterion 4's gate is a wrong-rate, and 182 wrong binds + 1,379 not-bound +
24 missed keep it at ~9.7 %. Closing ARM 4 lowers the number and removes a store-contradicts-itself
class; it does not resolve the two real defects behind the residue — defect 2 (the resolver never
running, which SQL cannot simulate) and the 182 still-uncharacterised wrong binds.

**Honest verdict for the lead: p5 converts defect 5 from a PROPOSAL into a working, measured,
lane-owned post-index pass (real candidate, executable today). Criterion 4 stays NOT MET behind 182
wrong binds + 1,379 not-bound + 24 missed. Do not quote 9.690 % as a pass.**

## 6. Reproduce

```bash
mkdir -p .tmp-scala-p5/store
S=.tmp-small-langs/bb-data-scala/projects/c70a6c4b91636ace564d9a990764f85bf4aa5bc7
cp -a $S/brain.db $S/brain.db-wal $S/brain.db-shm .tmp-scala-p5/store/
npx tsx validation/second-lanes/scala/p5-refute-bound-externals.ts .tmp-scala-p5/store/brain.db            # dry run
npx tsx validation/second-lanes/scala/p5-refute-bound-externals.ts .tmp-scala-p5/store/brain.db --apply
npx tsx validation/second-lanes/scala/oracle-scala.ts .tmp-scala-p5/store/brain.db <corpus-root>/bb_tests/repositories/scala3
```

Scratch (`.tmp-scala-p5/`, ~4.4 GB) is disposable. The real store is unmodified — verified: the
before/after oracle in §4 reads the real store read-only and the mutation happened only in the copy.
