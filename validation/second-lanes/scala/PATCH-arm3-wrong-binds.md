# PATCH — scala ARM 3: 182 wrong bindings are **RESOLVER-SIDE**, plus a 3-row oracle blind spot

**Verdict: RESOLVER-SIDE.** The scala analyzer is correct on all 185 rows. It emits the imported FQN
and the external disposition, and emits **no symbol identity at all** — so it cannot bind. The
wrong binding is chosen downstream. Nothing in `src/ast/real-scala-analyzer.ts` needs to change, and
no change inside this lane's write scope can fix the arm.

**The 185 split 182 + 3, and only 182 are a defect.**

| group | count | what it is | verdict |
|---|---|---|---|
| **A** leaf collision — import of an absent `java.*`/`javax.*` type bound to a project symbol sharing only the leaf | **177** | real wrong binding, resolver-decided | **DEFECT (resolver)** |
| **B** `scala.*` third-party-ish FQN bound to a same-leaf project symbol | **5** | same class as A (`scala.tools.*` is absent from the corpus) | **DEFECT (resolver)** |
| **C** `scala.runtime.PStatics.VM_MaxArraySize` → `VM_MaxArraySize @ library/src/scala/runtime/PStatics.scala` | **3** | **CORRECT bind.** The oracle could not see the declaration | **ORACLE BLIND SPOT — now fixed** |
| | **185** | | |

Reproduced on `c70a6c4b…` (3 GB store, opened read-only, never copied): ARM 3 **2152 decided · 182
WRONGLY bound**. The oracle's own count moved 185 → 182 because of the C12 fix below; the 182 that
remain are unchanged and are the defect.

## 1. Group A+B — 182 rows, 5 examples

| imported FQN (absent from corpus) | source file:line | bound to |
|---|---|---|
| `java.util.concurrent.TimeUnit` ×29 | `library/src/scala/concurrent/duration/package.scala` | `TimeUnit` @ `…/duration/package.scala` |
| `java.io.InputStream` ×24 | `tests/pos-with-compiler/Fileish.scala:6` | `InputStream` @ `library/src/scala/sys/process/package.scala` |
| `java.io.PrintStream` ×20 | `tests/old-tasty-interpreter-prototype/Test.scala:1` | `PrintStream` @ `tests/run/runtime.scala` |
| `java.io.ObjectOutputStream` ×20 | `tests/warn/unused-privates.scala:262` | `ObjectOutputStream` @ `tests/neg/i2033.scala` |
| `java.lang.Runnable` ×11 | `tests/rewrites/unused.scala:5` | `Runnable` @ `tests/run/enums.scala` |
| `scala.tools.nsc.CompilerCommand` ×3 (B) | `compiler/…` | `CompilerCommand` @ `compiler/src/dotty/tools/dotc/config/CompilerCommand.scala` |

**177/177 of group A have `boundName === importedLeaf` — a 100% leaf-name collision.** The bound files
are 20 distinct files that each happen to declare a same-named type
(`library/src/scala/sys/process/package.scala` 41 rows, `…/concurrent/duration/package.scala` 31,
`tests/run/runtime.scala` 20, `tests/neg/i2033.scala` 20, `tests/pos/chan.scala` 13, …).

## 2. Analyzer or resolver — measured, not asserted

Falsifier: `validation/second-lanes/scala/verify-arm3-wrong-binds.ts` (read-only, exits non-zero on
failure). All six checks PASS:

```
PASS F1 analyzer emits no targetSymbolId — 0 occurrence(s) in src/ast/real-scala-analyzer.ts
PASS F2a analyzer target == oracle target — 185/185 rows metadata.packageName == target_external
PASS F2b analyzer asserted the external disposition — 182/185 rows carry isExternalTarget:1
PASS F3a the gate predicate matches these rows — 1026 imports rows bound AND stamped isExternalTarget:1
PASS F3b the refusal marker does not survive — 0 rows carry bindingPolicy=refused-external-claim
PASS F4  the 3 un-stamped rows are a CORRECT bind, not a defect
```

- **F1** is decisive: `targetSymbolId` appears **zero** times in the analyzer. It writes
  `target` (the FQN string) and never a symbol id, so it has no mechanism to create these bindings.
- **F2** shows the analyzer published both halves of the truth — the exact FQN in
  `metadata.packageName` and `isExternalTarget: true` + `externalReason: "scala-stdlib"` from
  `certifyScalaStdlibExternals` (`src/ast/real-scala-analyzer.ts:3228`). It asserted the correct
  disposition; it did not assert a wrong target.
- **F3** is the smoking gun: the refusal gate's predicate matches **1026** rows and **0** carry its
  marker. So the gate's predicate is right and its effect is absent — it does not run after the
  binding that creates these rows.

## 3. Where the binding is actually decided (exact sites)

The `imports` binding is decided in **three** places, and only the last one is gated.

**(a) Insert-time, unaugmented.** `resolveTargetStmt.get(projectId, targetName, fileId, fileLang) ??
resolveTargetStmt.get(projectId, targetLeaf, fileId, fileLang)` — `src/ast/parallel-indexer.ts:8024-8025`.
The SQL is `src/ast/parallel-indexer.ts:6182-6187`:
`WHERE s.project_id = ? AND s.name = ?` with `ORDER BY COALESCE(s.is_declaration,0) ASC, (s.file_id = ?) DESC, (f.language = ?) DESC, s.id LIMIT 1`.
**The leaf fallback is the collision**: for `java.util.concurrent.TimeUnit` the full name matches
nothing and the fallback asks `s.name = 'TimeUnit'`, which matches the project's declaration. No
predicate here consults `isExternalTarget`. Rows bound here carry **no `bindingBasis`** — measured
**178 of the 185**.

**(b) `resolveRelationships` arms, all of which select on `target_symbol_id IS NULL` only.**
`r1-qualified-name` `:8419`, `r3-suffix-global` `:9247`, `r2-bare-name` `:9126`, `r3-suffix-own`
`:9232`. None tests the analyzer's claim. Measured: **7** of the 185 carry `r3-suffix-global`.

**(c) The gate that should refuse them — and does not survive.**
`applyP02BindingGates` gate 1, `src/ast/parallel-indexer.ts:5213-5225`, sets
`target_symbol_id = NULL` and tags `refused-external-claim` for
`json_extract(metadata,'$.isExternalTarget') = 1`. It is called at `:8614` (insert-time, from
`storeResults`) and `:9964` (deferred, from `resolveRelationships`) — both **after** the arms in (a)
and (b).

The gate is *correct in isolation and useless in practice*, and it is unusable from this lane's scope
either way: `parallel-indexer.ts` is **not in the write scope** of this task (it is explicitly
forbidden). The patch therefore belongs in the same file the clojure fix landed in —
`src/ast/import-resolution.ts` — also outside this lane's scope. That is why this document is a
**dry-run patch**, not a code change.

## 4. The patch (dry run — two files, neither in this lane's write scope)

The generalisation of the clojure lesson already recorded at `src/ast/import-resolution.ts:1810-1826`
(“a TRUE external claim must be a **precondition of binding**, not a post-hoc marker”).

### 4a. `src/ast/import-resolution.ts` — a reusable predicate, beside `moduleSpecifierRowSql` (~:600)

```sql
-- THE ANALYZER'S EXTERNAL CLAIM IS A PRECONDITION OF BINDING, NOT A POST-HOC MARKER.
-- Measured: 1026 scala imports rows are bound while carrying isExternalTarget:1, and 0 carry
-- refused-external-claim. The claim is TRUE (the FQN is a platform type the corpus does not
-- declare) and the resolver bound it anyway, by LEAF: 177/177 name a project symbol whose leaf
-- equals the imported FQN's leaf. A wrong binding is worse than no binding.
NOT (COALESCE(json_extract(r.metadata, '$.isExternalTarget'), 0) = 1
     AND COALESCE(json_extract(r.metadata, '$.externalReason'), '') IN ('scala-stdlib', 'builtin-lib-type', 'jvm-platform'))
```

### 4b. `src/ast/import-resolution.ts` — the leaf fallback, ~:1628 (stage 3b, unique-leaf) and ~:1446

Add the clause above to the `WHERE` of each name/suffix binder, and drop the leaf fallback for a
claimed-external row (the leaf is exactly what collides).

### 4c. `src/ast/parallel-indexer.ts:8024` — the insert-time leaf fallback

```ts
// BEFORE
: ((resolveTargetStmt.get(projectId, targetName, fileId, fileLang) ??
    resolveTargetStmt.get(projectId, targetLeaf, fileId, fileLang)) as any)
// AFTER — a row the analyzer has already certified external must not be given a leaf match.
: (isCertifiedExternal(rowMetadata)
    ? null
    : ((resolveTargetStmt.get(projectId, targetName, fileId, fileLang) ??
        resolveTargetStmt.get(projectId, targetLeaf, fileId, fileLang)) as any))
```

### Dry run (read-only, on the live store)

`verify-arm3-wrong-binds.ts` reproduces the population the patch would refuse:

```
imports rows bound AND isExternalTarget=1 ................ 1026   (of which ARM 3 scores 182)
basis: (null) 980 · r3-suffix-global 33 · r1-qualified-name 13
rows that would be REFUSED by 4c alone .................. 980
rows that would be REFUSED by 4b alone .................. 46
rows already correctly refused .......................... 0
```

A dry run of the *classifier* (not the writer) confirms **0 rows in the 1026 are a genuine
project declaration** for group A/B: for every one, the bound symbol's leaf equals the imported
FQN's leaf and lives in a file that does not declare the imported FQN.

## 5. Group C — the 3-row oracle blind spot, FIXED in this lane

`scala.runtime.PStatics.VM_MaxArraySize` → `VM_MaxArraySize @ library/src/scala/runtime/PStatics.scala`
is a **correct** binding: `library/src/scala/runtime/PStatics.scala:13` says `package scala.runtime`
and `:19` says `private[scala] object PStatics`, `:22` declares `final val VM_MaxArraySize`.

The oracle missed it because its declaration scanner's modifier list accepted bare `private `
/ `protected ` but **not their scoped spellings** `private[scala] ` / `protected[this] `:

```
old: /^(?:final\s+|sealed\s+|…|private\s+|protected\s+|…)*(class|trait|object|enum|type)\s+…/
     "private[scala] object PStatics {" -> NO MATCH
```

**283 corpus declarations use a scoped modifier**, so this was never a one-file rounding error: it
silently shrank ARM 1's uniqueness set, ARM 3's absence test and C8's prefix test.

**Fix applied to `validation/second-lanes/scala/oracle-scala.ts` (C12)** — admit an optional `[...]`
after any access modifier. It is a **strict superset** of the old pattern (every line the old one
matched, the new one matches), so it can only move rows from *undeclared* to *declared*:

```
new: /^(?:(?:final|sealed|abstract|private|protected|open|case|implicit|inline|transparent|erased|lazy)(?:\s*\[[^\]]*\])?\s+)*(class|trait|object|enum|type)\s+([A-Za-z_$][A-Za-z0-9_$]*)/
```

Measured effect of C12 on the oracle, same store, same corpus:

| instrument | before | after |
|---|---|---|
| corpus .scala files | 18,446 | 18,446 |
| top-level declarations | 38,173 | **38,403** (+230) |
| distinct FQNs | 14,058 | **14,242** (+184) |
| ARM 1 decided / not bound | 2,018 / 1,379 | **2,018 / 1,379** (unchanged) |
| ARM 2 decided / miss | 12,197 / 24 | **12,197 / 24** (unchanged) |
| **ARM 3 decided / WRONG** | 2,157 / **185** | **2,152 / 182** |
| ARM 4 contradicted | 888 | 888 |
| DECIDED · WRONG · rate | 17,240 · 2,473 · **14.345%** | 17,255 · 2,474 · **14.338%** |

The 3 false positives are gone and **no other arm moved** — which is the falsification that C12 is a
declaration-model fix and not a discount. ARM 3's 182 are unchanged and remain the defect.

## 6. What was NOT done, and why

- **No code fix landed.** Both files that would carry the patch (`parallel-indexer.ts`,
  `import-resolution.ts`) are outside this task's write scope, and one is explicitly forbidden.
  `PATCH-arm3-leaf-collision.md` in this directory is the superseded version of this document; it
  named the same sites but did not separate group C and asserted 185 were all wrong.
- **No re-index.** Forbidden by the brief, and unnecessary: the store was read-only throughout.

## 7. Reproduce

```bash
python3 - <<'EOF'  # regenerate the census (writes .tmp-small-langs/arm3-rows.json)
EOF
npx tsx validation/second-lanes/scala/arm3-census.ts \
  .tmp-small-langs/bb-data-scala/projects/c70a6c4b91636ace564d9a990764f85bf4aa5bc7/brain.db \
  <corpus-root>/bb_tests/repositories/scala3          # ARM 3: 2152 decided · 182 WRONG
npx tsx validation/second-lanes/scala/oracle-scala.ts  <same args>   # same verdict, <=500 floor met
npx tsx validation/second-lanes/scala/verify-arm3-wrong-binds.ts <db> c70a6c4b… .tmp-small-langs/arm3-rows.json
```
