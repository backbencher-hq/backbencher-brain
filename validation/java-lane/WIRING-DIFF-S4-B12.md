# THE WIRING DIFF — `parallel-indexer.ts` (lead-only file; I have not touched it)

Two built guards are sitting unwired. Both are proven and falsified. This is the exact edit.

| guard | file | state |
| --- | --- | --- |
| **S-4** override self-edge, portable | `src/ast/override-self-edge-refusal.ts` | built, 4 mutants RED, **not wired** |
| **B-12** `Foo.bar()` static receiver | `src/ast/java-static-receiver-rebind.ts` | built, 4 mutants RED, **not wired** |

S-4 is the one you asked for. **B-12 is also unwired and I should have said so** — I reported
`69.87% → 60.25%` as "shipped", and what shipped was the *module and its gate*, not the pipeline call.
That is a real overstatement on my part and it is corrected here.

---

## CONTRACT CONFIRMATIONS YOU ASKED FOR

**Call signature** (`src/ast/override-self-edge-refusal.ts:64`):

```ts
export function applyOverrideSelfEdgeRefusal(
  rawDb: any,
  projectId: string,
  languages: readonly string[],
): OverrideSelfEdgeResult
```

**Return shape:** `{ withdrawn, scanned, crossSymbol, alreadyRefused }`.

**Language list:** `["java", "kotlin", "scala"]`. Those three are the ones I measured on real stores.
Do NOT add `groovy` — I never measured a groovy store, and the list is required rather than defaulted
precisely so an unmeasured language cannot be swept in. An empty list is inert by construction.

**The marker constant — and this is the load-bearing part:**

```ts
export const OVERRIDE_SELF_EDGE_POLICY = "refused-override-self-edge"
```

`applyJavaOverrideDeclaringTypeRebind` selects its population by that literal string and nothing else
(`java-import-guard.ts:626`). I verified all three sites agree today:

```
java-import-guard.ts:195   writes  'refused-override-self-edge'
java-import-guard.ts:626   reads   = 'refused-override-self-edge'
override-self-edge-refusal.ts:45  OVERRIDE_SELF_EDGE_POLICY = "refused-override-self-edge"
override-self-edge-refusal.ts:95  writes  'refused-override-self-edge'
```

**So replacing the java-only call with the portable one cannot disarm the 45-row rebind.** The marker
is byte-identical. If a future change makes the portable guard write a different string, the rebind
silently finds nothing and reports `bound: 0` with no error anywhere — that is the failure mode, and I
did not add a runtime assertion for it because the constant is the assertion.

---

## THE EDIT

### 1. Add the imports (after line 7)

```diff
 import { applyJavaOverrideSelfEdgeRefusal, applyJavaStaticImportPrecedenceGuard } from "./java-import-guard"
 import { applyJavaCrossReactorRefusal, applyJavaOverrideDeclaringTypeRebind } from "./java-import-guard"
+import { applyOverrideSelfEdgeRefusal } from "./override-self-edge-refusal"
+import { applyJavaStaticReceiverRebind } from "./java-static-receiver-rebind"
```

`applyJavaOverrideSelfEdgeRefusal` stays imported — see the note at the end about keeping it callable.

### 2. Replace the java-only self-edge block (lines 12326-12335)

```diff
       try {
-        const javaOverride = applyJavaOverrideSelfEdgeRefusal(rawDb as any, projectId)
-        if (javaOverride.withdrawn > 0) {
-          _log.log(
-            `        java override self-edge: withdrew ${javaOverride.withdrawn} of ${javaOverride.scanned} (cross-symbol ${javaOverride.crossSymbol})`,
-          )
-        }
+        // PORTABLE: an `overrides` edge can never name its own declaration, in ANY language. The
+        // overridden member lives in an ANCESTOR and a declaration cannot be its own ancestor, so
+        // source == target is a statement the language cannot make. One column comparison.
+        //
+        // MEASURED read-only on three real stores: java 0 (already fixed by the guard this
+        // replaces), kotlin 2,685 of 2,685 resolved (its ENTIRE overrides column), scala 154 of 248.
+        // Java withdrawing 0 is the idempotence check, not a no-op.
+        //
+        // The language list is REQUIRED and names only languages measured on a real store. An
+        // empty list is inert, so a caller cannot sweep a language by omitting it.
+        const overrideSelf = applyOverrideSelfEdgeRefusal(rawDb as any, projectId, [
+          "java",
+          "kotlin",
+          "scala",
+        ])
+        if (overrideSelf.withdrawn > 0) {
+          _log.log(
+            `        override self-edge: withdrew ${overrideSelf.withdrawn} of ${overrideSelf.scanned} (cross-symbol kept ${overrideSelf.crossSymbol})`,
+          )
+        }
       } catch (jErr: any) {
-        log.warn("java override self-edge failed", { error: jErr?.message })
+        log.warn("override self-edge failed", { error: jErr?.message })
       }
```

### 3. Add the static-receiver block AFTER the java override rebind (after ~line 12350, inside a new try)

The rebind must run **after** the self-edge refusal and **after** resolution — it selects on
`target_symbol_id IS NOT NULL`. It is independent of the override rebind (it touches only `calls`).

```ts
      try {
        // `Foo.bar(...)` names a member of `Foo` (JLS 6.5.5). The analyzer already recorded the
        // receiver in metadata.javaCallExpression; the resolver bound by bare name and ignored it.
        //
        // MEASURED on guava: 3,975 bound (receiver type declares exactly one such member) and 5,845
        // REFUSED (the type declares N overloads, and a class name picks no overload). Resolved
        // 289,019 -> 283,174; oracle-wrong 4,460 -> 3,598; oracle-ok 1,923 -> 2,374.
        const jRecv = applyJavaStaticReceiverRebind(rawDb as any, projectId)
        if (jRecv.bound > 0 || jRecv.refusedOverloads > 0) {
          _log.log(
            `        java static receiver: bound ${jRecv.bound}, refused ${jRecv.refusedOverloads} of ${jRecv.scanned} dotted-callee calls`,
          )
        }
      } catch (jErr: any) {
        log.warn("java static receiver rebind failed", { error: jErr?.message })
      }
```

---

## ORDER — and why each position is where it is

```
1. applyJavaStaticImportPrecedenceGuard      (writes refusals; must run before the rebind)
2. applyOverrideSelfEdgeRefusal  ← NEW      (replaces the java-only guard 2)
3. applyJavaCrossReactorRefusal              (unchanged)
4. applyJavaOverrideDeclaringTypeRebind      (reads the marker guard 2 wrote — MUST follow it)
5. applyJavaStaticReceiverRebind ← NEW      (touches only `calls`; independent, but must be after resolution)
```

The one hard constraint is **2 before 4**: the override rebind selects on the policy string the
self-edge guard writes. Position 5 is free as long as it is inside `runPostProcessing`.

---

## WHAT YOU SHOULD SEE AFTER LANDING

On a **kotlin** store (its indexer is running now, so this is the next one to show it):

```
        override self-edge: withdrew 2685 of 2702 (cross-symbol kept 17)
store: resolved 275,956 -> 273,271
```

On a **scala** store:

```
        override self-edge: withdrew 154 of 248 (cross-symbol kept 94)
store: resolved 14,051 -> 13,897
```

On **java/guava** the line will not print at all, because `withdrawn === 0` — the condition is
`> 0`, so a correct no-op is silent. If you want the idempotence visible on java, change the guard to
`>= 0` and it will print `withdrew 0 of 20180`, which is noisier but confirms it ran.

**2,839 impossible kotlin+scala rows stop being published** = 2,685 + 154.

---

## KEEP THE OLD FUNCTION EXPORTED

Do not delete `applyJavaOverrideSelfEdgeRefusal` from `java-import-guard.ts`. It is the java lane's
shipped guard, its behaviour is pinned by `script/java-lane/guard-import-precedence.ts` ARM 2/ARM 3,
and the portable guard is a superset that delegates to the same rule. Leaving it exported costs
nothing and keeps the java gate runnable on its own.
