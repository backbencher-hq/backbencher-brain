# scala ARM 3 — the 182 wrong bindings, DEFINITIVELY split

**Verdict: RESOLVER-ONLY. 182 of 182. ANALYZER-FIXABLE rows: 0. MIXED: no.**

The analyzer emits the **full FQN** as `target_external` and the **external disposition** on the
same rows, and it has no mechanism to bind. The binding is chosen downstream by a leaf fallback,
and the analyzer's spelling is *already maximal*: there is no alternative spelling it could emit
that would make the FQN hit, because **no symbol in the store names any of these 24 FQNs** — not by
`name`, not by `qualified_name`, not by suffix (except one, see §4).

Reproduced today, unmodified oracle, read-only store `c70a6c4b…` (3 GB, never copied):

```
ARM 3 control-open : 2152 decided · 182 WRONGLY bound to a project symbol
DECIDED 17255 · WRONG 2474 · wrong-rate 14.338%
```

Instrument: `validation/second-lanes/scala/arm3-final.ts` (the oracle with only ARM 3's
`arm3Off.length < 25` print cap raised — no scoring change; dumps all 182 rows with binding basis,
`metadata.packageName`, the bound symbol's `qualified_name` and file).

---

## 1. The 182, grouped so the counts sum to 182

| group | rows | what it is |
|---|---:|---|
| **A** `java.*` leaf collision | **173** | platform FQN absent from corpus, bound to a project symbol sharing only the leaf |
| **B** `javax.*` leaf collision | **4** | same class (`javax.management.Notification{,Listener}` → the `J.java` test fixture) |
| **C** `scala.*` leaf collision | **5** | same class (`scala.tools.nsc.CompilerCommand` ×3, `scala.tools.asm.tree.analysis.Frame` ×2 — both absent from the corpus) |
| | **182** | |

The prior lane's 177 java/javax + 5 scala split is **confirmed**, and the 3 `PStatics.VM_MaxArraySize`
oracle false positives (group C in `PATCH-arm3-wrong-binds.md`) are **gone**: 185 → **182**, exactly
as the C12 scoped-modifier fix predicted. No new rows appeared.

By target: 24 distinct FQNs over 182 rows — `java.util.concurrent.TimeUnit` 29, `java.io.InputStream`
24, `java.io.PrintStream` 20, `java.io.ObjectOutputStream` 20, `java.io.OutputStream` 16,
`java.util.Comparator` 13, `java.lang.Runnable` 11, `java.lang.Integer` 7, then 16 more ≤5.

## 2. What decides the binding, measured on all 182

| fact | measured |
|---|---|
| `metadata.packageName` equals `target_external` **exactly** | **182 / 182** |
| `isExternalTarget = 1` (`externalReason = "scala-stdlib"`) | **182 / 182** |
| `bindingBasis` | `(null)` **175** · `r3-suffix-global` **7** · `r1-qualified-name` 0 |
| `boundName === imported leaf` | **182 / 182** (100% leaf collision) |
| `is_cross_file` | **0** on all 182 (bound into a same-nest file) |
| bound inside the **importing file itself** | **1 / 182** |
| leaf-name candidate count in store | 1 **175** rows · 8 **7** rows |

175 rows carry no `bindingBasis` — that is the signature of `parallel-indexer.ts:8024-8025`'s
**insert-time** `resolveTargetStmt.get(projectId, targetName, …) ?? …get(projectId, targetLeaf, …)`.
The full-name probe misses (no symbol is *named* an FQN) and the leaf probe hits. The other 7 took
the deferred `r3-suffix-global` arm, which also matches on a **name**, not on the analyzer's claim.

Both arms select on `WHERE s.name = ?` / suffix-of-`qualified_name` and **neither reads
`isExternalTarget`**. The gate that would have refused them exists
(`applyP02BindingGates` gate 1, `parallel-indexer.ts:5213-5225`) and runs *after* both.

## 3. THE QUESTION THE PRIOR LANE LEFT OPEN — could a different analyzer spelling hit?

**No. The proof is three probe queries, not an argument.**

The insert-time probe is `WHERE s.name = ?` on the value `extractLeaf(targetName)`'s parent — the
**full FQN first**. So the analyzer's job is done if any symbol in the store *names* that FQN.

1. **Symbols whose `name` equals any of the 24 imported FQNs: `[]` — empty.**
   (`SELECT name FROM brain_symbol WHERE project_id=? AND name IN (<24 FQNs>)` → 0 rows.)
   The store *does* carry 5,924 dotted names, so the mechanism exists and simply has nothing to
   match here. No analyzer spelling can create a symbol that the corpus does not declare.
2. **Symbols whose `qualified_name` equals any of the 24 FQNs: 0.** So the deferred
   `r1-qualified-name` arm (`target_external = qualified_name`) also cannot hit.
3. **Symbols whose `qualified_name` ends in `.`+FQN: 1 target only** — `java.lang.Integer` matches
   `p.java.lang.Integer` (a test fixture in `tests/pos/t11788b/java.java` with `package p`). That is
   exactly the 7 `r3-suffix-global` rows, and it is a **wrong** match, not a would-be-correct one:
   it binds a JVM platform type to a fixture's `p.java.lang.Integer`.

The three sampled rows, with the analyzer's own emit compared against the corpus:

| row | `target_external` | `metadata.packageName` | equal? | bound symbol's `qualified_name` |
|---|---|---|:--:|---|
| `java.nio.ByteBuffer` ← `project/StripScala2Annotations.scala:6` | `java.nio.ByteBuffer` | `java.nio.ByteBuffer` | **yes** | `ByteBuffer` (`tests/neg/i8005.scala`) |
| `java.io.InputStream` ← `tests/pos-with-compiler/Fileish.scala:6` | `java.io.InputStream` | `java.io.InputStream` | **yes** | `InputStream` (`library/src/scala/sys/process/package.scala`) |
| `java.util.concurrent.TimeUnit` ← `library/src/scala/concurrent/duration/package.scala` | `java.util.concurrent.TimeUnit` | `java.util.concurrent.TimeUnit` | **yes** | `TimeUnit` (`…/duration/package.scala`) |

**The analyzer emitted the full FQN and the resolver fell back anyway → 100% resolver.**
The only spelling the analyzer could emit that *would* bind is a leaf (`ByteBuffer`) or a
prefix-shortened form — i.e. a **fabricated** target asserting that `java.nio.ByteBuffer` is a
project declaration. That is the ARM 1 failure mode the campaign has already refused:
`ARM1-DECOMPOSITION.md` §6. Shortening the target cannot help either — the store's own
`qualified_name` for the bound symbol is the bare `ByteBuffer`, so no dotted form of the truth hits.

## 4. Genuinely ambiguous — a target that is BOTH a valid FQN and a valid leaf

**0 of 182.**

This is structural, not luck: ARM 3's predicate requires `!declFiles.has(te)` **and**
`!hasDeclaredPrefix(te)` before it is even counted, so by construction every row in the arm names an
FQN the corpus does not declare. The "valid FQN" half is therefore false for all 182 — there is no
row where the analyzer's target had a correct full-name binding available and a colliding leaf
equally available. Ambiguity is the property of a *different* population (the 4,458 disclosed
C4 rows and the 325 C9 lowercase package rows, neither scored here).

## 5. The split, stated plainly

| owner | rows | file that must change |
|---|---:|---|
| **ANALYZER-FIXABLE** (`real-scala-analyzer.ts`, in scope) | **0** | — |
| **RESOLVER-ONLY** (`parallel-indexer.ts` / `import-resolution.ts`, out of scope) | **182** | leaf fallback must be a precondition-gated non-fallback for a certified-external claim |

The analyzer already publishes both halves of the truth (FQN + `isExternalTarget: 1`) and no
`targetSymbolId` (`verify-arm3-wrong-binds.ts` F1: 0 occurrences). A row that carries the correct
claim *and* a binding is a downstream contradiction — precisely the class
`PATCH-arm3-wrong-binds.md` §4 describes and cannot land from this lane's write scope.

**Nothing was changed in `src/ast/`.** Editing the analyzer to make these rows bind would have to
emit a shorter target, which fabricates a declaration claim the corpus does not support.

## 6. Reproduce / verify

```bash
npx tsx validation/second-lanes/scala/arm3-final.ts \
  .tmp-small-langs/bb-data-scala/projects/c70a6c4b91636ace564d9a990764f85bf4aa5bc7/brain.db \
  <corpus-root>/bb_tests/repositories/scala3
#  ARM 3: 2152 decided · 182 WRONGLY bound
#  ARM3-FINAL rows dumped: 182
#  by binding basis: null=175 r3-suffix-global=7
#  by target root  : java=173 scala=5 javax=4
```

`npx tsc --noEmit` → exit **0**. No re-index, no `bb index`, `parallel-indexer.ts` untouched, no commit.
