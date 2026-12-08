# TWO WRONG-BINDING FIXES — JAVA LANE, 2026-12-07

Both are **refusals, not rebinds**. Evidence names a CLASS, never an overload; re-binding on it would
be binding by name at one remove, which is the defect class this campaign retracted. So each guard
only removes a binding it can prove wrong, and leaves finding the right declaration to the resolver.
Zero false bindings is the requirement; an unresolved row is acceptable, a wrongly bound one is not.

Measured on `.tmp-java-lane/bb-data-guava/projects/4b7814a7…/brain.db` (3,254 java files, 807,197
rows, 413,304 resolved). Store read-only throughout.

---

## FIX 1 — static-import precedence (4,729 rows are NEW, 801 overlap with the tree defect)

**The invariant.** If a source file carries `import static C.name;`, then a bare use of `name` in
that file means **C's member** (JLS 7.5.3). The import binds the name and shadows same-named members
of the file's own type. So a resolved row whose target is declared in a different class cannot be
what the line means — and the import is a **stronger fact than the name coincidence** that produced
the binding.

**Where the evidence already was.** `real-java-analyzer.ts` has been writing
`metadata.importedFrom = "<container>.<member>"` on exactly these bare member edges. The row therefore
already contradicted itself; nothing compared the two halves. `Verify.java:125` carries
`importedFrom = com.google.common.base.Strings.lenientFormat` while bound to `base/Platform.java`.

**Measured population**

| | rows |
| --- | --: |
| resolved java rows carrying `importedFrom` | 36,879 |
| **contradict their own binding → WITHDRAWN** | **5,530** |
| agree → kept (the control) | 31,349 |
| undecidable (no package root) | 0 |

Withdrawn by type: `calls` 5,465 · `references` 63 · `instantiates` 2.

Of the 5,530, **801 are also cross-build-tree** (instrument 1's defect) and **4,729 are new** — a
disjoint partition, so the two repairs are never double-counted.

**Hand verification (zero false bindings).** A random 40 of the 5,530 were re-read from source: in
**40 of 40** the file really contains the `import static <importedFrom>;` line (regex over the raw
file), and the bound class is a different class. Three named cases:

- `MapsTest.java:904` `toMap` — imports `...collect.Maps.toMap`, bound to `FluentIterable.java`.
  `FluentIterable` **does not declare `toMap` at all**; `Maps` declares it twice (1265, 1283).
- `AbstractNavigableMap.java:120` `keyOrNull` — imports `...collect.Maps.keyOrNull` (line 20), bound
  to `HashBiMap.java`.
- `Verify.java:125` `lenientFormat` — imports `...base.Strings.lenientFormat` (line 17), bound to
  `Platform.java`. **Compiler-adjudicated**: `javap` on the real bytecode resolves
  `com/google/common/base/Strings.lenientFormat`, and `Platform.lenientFormat` (line 81) merely
  delegates to `Strings.lenientFormat`.

**Reach.** The pass needs only the relationship row, its metadata and the target file. It does **not**
join `source_symbol_id` — the trap named in the brief, which is NULL for 42,872 of 807,197 rows. It is
verified java-scoped: all 36,879 rows it examines are java-sourced.

## FIX 2 — the `overrides` verdict (19,354 of 20,180 rows unbound)

`overrides` was the one type with **no verdict at all**. It has one now, and it needs no compiler
because it is a question about what the edge *means*.

**An override edge must name the overridden member, which is declared in an ancestor.** A row whose
target IS its own source asserts a method overrides itself — true of nothing.

| | rows |
| --- | --: |
| `overrides` rows | 20,180 |
| **self-edge (`source_symbol_id = target_symbol_id`) → WITHDRAWN** | **19,354** |
| names a different symbol → kept (the control) | 826 |
| same-file | 20,180 (100%) |

The cause is in the analyzer: when no ancestor **in the file** declares the method it falls back to
`first-parent-guess` (confidence 0.5) and emits the bare member name, which the resolver matches
against the nearest declaration — the method's own. The row's metadata already carries the ancestor
(`Absent.isPresent` → `declaringType: "Optional"`), so the correct target is *reachable*: `Optional`
does declare `isPresent` (line 179). The binding simply ignored it.

Split of the withdrawn rows, measured: the ancestor declares a same-named member for **9,258** (so a
later overload-aware pass can recover them) and does **not** for **10,096** (the `first-parent-guess`
tier fabricated an ancestor relationship the evidence does not support).

This is also why `overrides` is **not** a coverage limit any more — and why its previous "0 wrong"
reading was meaningless rather than reassuring: 96% of the edges were self-loops no verifier had
looked at.

## FALSIFICATION (both directions, on the shipped functions)

`script/java-lane/guard-import-precedence.ts` imports **the real module** and runs it against an
in-memory store with a hand-known ground truth:

| arm | fixture | expected | result |
| --- | --- | --- | --- |
| 1 | `importedFrom` contradicts the binding | withdrew 1 | **PASS** |
| 2 | `importedFrom` agrees | kept | **PASS** (control) |
| 2b | nested-owner agreement | kept | **PASS** (control) |
| 3 | `overrides` self-edge | withdrew 1 | **PASS** |
| 4 | `overrides` naming another symbol | kept | **PASS** (control) |
| 5 | re-run both guards | 0 changes | **PASS** (idempotent) |

Then the **mutant**: both guards replaced with `if (rawDb) return out` (fix reverted) →
**RED, exit 1**, naming ARM 1/2/3 failures. Restored → **GREEN, exit 0**, sha256 identical to the
backup. So the gate is not vacuous: it fails when the fix is absent.

## COST

| | rows |
| --- | --: |
| withdrawn by fix 1 | 5,530 |
| withdrawn by fix 2 | 19,354 |
| **total distinct unbinds** | **24,884** |
| proven against source (sample re-read) | 40 of 40 |
| false positives found | **0** |
| rows newly *bound* by these fixes | **0** |

Nothing is rebound — the two guards only ever set `target_symbol_id = NULL` and record
`bindingPolicy` / `reasonCode` / `refusedTarget` so a refused row keeps its evidence. `resolved` drops
by 24,884 (413,304 → 388,420 if both run to completion on this store), and every one of those rows was
counted as correct before.

## WHAT IS STILL NOT FIXED

- **The 36,404 cross-build-tree rows** (instrument 1's own class). Different corpus-specific shape;
  it needs a resolver-side preference for the source file's own build tree, which is
  `parallel-indexer.ts` (yours). Say the word and I will hand you the exact predicate.
- **The 9,258 recoverable overrides** — unbinding is correct but loses information. An
  overload-aware re-bind is a resolver change.
- **The 10,096 overrides whose ancestor declares nothing** — the `first-parent-guess` tier should
  probably not emit at all. That is an analyzer confidence change, not a guard.

## FILES

- `src/ast/java-import-guard.ts` — both guards (new file, my write scope).
- `script/java-lane/guard-import-precedence.ts` — the falsifiable gate.
- `validation/java-lane/WRONG-BINDING-FIXES.md` — this report.

**Not wired yet.** The module is standalone and compiles; the call site is
`applyR1ScopingRefusal(rawDb, projectId)` at `src/ast/parallel-indexer.ts:8005` (yours). The two
exports take the same `(rawDb, projectId)` shape, so wiring is:

```ts
const importGuard = applyJavaStaticImportPrecedenceGuard(rawDb as any, projectId)
const overrideGuard = applyJavaOverrideSelfEdgeRefusal(rawDb as any, projectId)
```
