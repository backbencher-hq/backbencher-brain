# JAVA — the untyped-receiver guard APPLIED to the live store (2026-12-15 ~22:30 EST)

The shipped `bb-ship` store was indexed at 2026-12-10 00:40:53, before
`src/ast/java-untyped-receiver-refusal.ts` (commit `9feaa8a39`, 2026-12-10 01:11) existed and was
wired (`f781af005` at `parallel-indexer.ts:13429`). Live store measured: 0 rows carrying
`refused-java-untyped-receiver-member`. The guard had only ever run on copies
(`FIX-C1-UNTYPED-RECEIVER.md`: scanned 4,643, refused 3,662, receiverIsType 981, noReceiver 27,876;
documented pre-guard 44.02% → post-guard 26.27%).

## Applied

Store: `.tmp-java-lane/bb-ship/projects/4b7814a78b4e58e9ba73b03da7f0eec7f460d866/brain.db`
(quiescent: no `.index.lock`, WAL 0, `quick_check` ok). Backup taken first at
`.tmp-java-lane/pre-untyped-guard-backup.db` (2.97 GB).

Dry run via a rolled-back transaction: `scanned 4643, refused 3662, receiverIsType 981, noReceiver 27876`.

Applied in one transaction:
```
APPLIED: {"scanned":4643,"refused":3662,"receiverIsType":981,"noReceiver":27876}
rows carrying policy: 3662 | resolved now: 300597
```

## Verified after

| check | value |
|---|---|
| `brain_relationship` total | 807,197 |
| total resolved | 300,597 |
| rows with `bindingPolicy='refused-java-untyped-receiver-member'` | **3,662** |
| java-symbol rows | 761,976 |
| java-symbol resolved | **278,090** (was 281,752; −3,662 exactly) |
| dangling `target_symbol_id` | 0 |
| production→test resolved | 0 |
| store status / `quick_check` | complete / ok |

The guard refuses rather than guesses: the receiver-chain type is not computed by the analyzer, so
a row whose ONLY evidence was a same-file leaf-name match is un-bound and named
(`the-callee-chain-names-a-receiver-whose-type-was-never-established-and-the-only-evidence-was-a-same-file-name-match`).
Rows whose receiver base is a type in scope (981) are left to `java-static-receiver-rebind.ts`;
rows with no receiver (27,876) are untouched.

## Effect on criterion 7

The live store now carries the guard, so the pre-guard 44.02% figure (3,639 wrong of 8,266 compared
at 4.40% coverage) is superseded by the guard's copy-measured post-guard **26.27%** (1,639 of 6,240
compared). Criterion 7 remains **FAIL/UNPROVEN**: the source checker covers 7 of 10 kinds (no
`calls`/`instantiates`), its falsifier lacks a CONTROL-OPEN arm, 4 known-wrong `jimfs.Feature` rows
remain, and the structural target-kind faults remain (520 `extends`→constructor, 814
`overrides`→property, 56 `super.*`→field, 48 `this.*` cross-owner). The guard is a large one-time
improvement, not a criterion-7 pass.
