# UNIT 3 — THE PORTABLE OVERRIDE SELF-EDGE RULE, PROVEN ON THREE STORES

## The rule, and why it is a refusal

An `overrides` edge asserts "this member overrides that member". The overridden member lives in an
**ancestor** of the declaring type. A declaration cannot be its own ancestor. So
`source_symbol_id = target_symbol_id` is not a weak binding or an ambiguity to resolve later — it is a
statement the language **cannot make**. There is no evidence that repairs it and no overload that
rescues it, which is what separates this from the implausible-binding guards that have burned this
campaign: it refuses on **impossibility**.

The same is true in every language the campaign indexes, which is why the rule needs no language
knowledge at all — it is one column comparison.

## MEASURED: all three stores, read-only, on copies

The real exported function was replayed against a **copy** of each store; no store was modified.

| store | resolved `overrides` before | after | **withdrawn** | kept (control) | store-wide resolved |
| --- | --: | --: | --: | --: | --: |
| **java** | 871 | 871 | **0** | 20,180 | 311,632 → 311,632 |
| **kotlin** | 2,685 | **0** | **2,685** | 17 | 275,956 → **273,271** |
| **scala** | 248 | **94** | **154** | 94 | 14,051 → **13,897** |

**Java withdraws 0 because it is already fixed** — my four shipped guards removed those 19,354 rows
earlier, and the portable rule correctly finds nothing left to do. That is the idempotence check
against a store the rule has already been applied to.

**Kotlin goes from 2,685 resolved `overrides` to 0.** Its entire overrides column was impossible rows.

## Scope: `overrides` ONLY. `implements` and `extends` were checked and are excluded.

| type | java self-edges | kotlin | scala | verdict |
| --- | --: | --: | --: | --- |
| `overrides` | 19,354 (pre-fix) | 2,685 | 154 | **REFUSED** |
| `implements` | 0 | 0 | 0 | **no population anywhere** |
| `extends` | 0 | 0 | **4** | **NOT this defect** |

The four Scala `extends` self-edges are **self-type annotations**, not inheritance:

```
ScalatraParamsImplicits.scala:10   trait ScalatraParamsImplicits {
                                     self: DefaultImplicitConversions =>      <- self-type
Inflector.scala:109                trait InflectorImports {
```

That is a different construct with different semantics; refusing it would be refusing something that
is not impossible. `implements` never produced a self-edge in any store, so there is no population to
justify the rule and nothing that could falsify it. **Both are left out rather than guessed at**, and
ARM 5/ARM 6 below pin that decision so a later reader cannot quietly widen it.

## FALSIFIER — both directions, on the shipped function

`script/java-lane/guard-override-self-edge.ts` runs the real module against an in-memory store.

| arm | fixture | expected | mutant A (disabled) | mutant B (over-broad) |
| --- | --- | --- | --- | --- |
| 1 | java self-edge + declaringType | withdraw, write marker | **RED** | ok |
| 2 | java cross-symbol override | keep | **RED** | ok |
| 3 | kotlin self-edge | withdraw | **RED** | ok |
| 4 | scala self-edge | withdraw | **RED** | ok |
| 5 | `implements` self-edge | keep | ok | **RED** |
| 6 | `extends` self-edge (self-type) | keep | ok | **RED** |
| 7 | python self-edge (not in list) | keep | ok | **RED** |
| 8 | idempotence — second run | 0 withdrawn | ok | ok |
| 9 | empty language list | inert | ok | ok |
| 10 | marker is `refused-override-self-edge` | present | **RED** | ok |

- **Mutant A** (`if (rawDb) return out`) → **RED**, 7 arm failures, exit 1. **The reverted guard
  brings the self-edges back** — that is the falsifier you asked for.
- **Mutant B** (`OR 1=1` on both the type and the language filter) → **RED**, catching it swallowing
  `implements`, `extends` and python rows.
- Restored → **GREEN**, sha256 identical to the backup.

## THE ONE NON-OBVIOUS REQUIREMENT: the marker string is load-bearing

`applyJavaOverrideDeclaringTypeRebind` selects its population by exactly one thing:

```ts
AND json_extract(r.metadata, '$.bindingPolicy') = 'refused-override-self-edge'
```

**A portable guard that invented its own marker would silently disarm the java rebind**, turning the
45-row fix into a no-op with no error anywhere — the rebind would simply find nothing and report
`bound: 0`. So the shared marker is exported as a named constant
(`OVERRIDE_SELF_EDGE_POLICY`) and ARM 10 asserts it.

## WIRING DIFF for `parallel-indexer.ts` (yours to land)

Add the import beside the existing java guards (after line 12):

```ts
import { applyOverrideSelfEdgeRefusal } from "./override-self-edge-refusal"
```

Then replace the java-only block at ~12244-12253 with the portable one. **It must stay in the same
position** — before the java rebind and before the cross-reactor guard:

```diff
       try {
-        const javaOverride = applyJavaOverrideSelfEdgeRefusal(rawDb as any, projectId)
-        if (javaOverride.withdrawn > 0) {
-          _log.log(
-            `        java override self-edge: withdrew ${javaOverride.withdrawn} of ${javaOverride.scanned} (cross-symbol ${javaOverride.crossSymbol})`,
-          )
-        }
+        // PORTABLE: an `overrides` edge can never name its own declaration, in any language. One
+        // column comparison; no language knowledge. Java was fixed by the java-only guard; kotlin
+        // and scala were still carrying 2,685 and 154 impossible rows.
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

**Ordering constraint, and it is not cosmetic.** The portable guard must run AFTER the java
static-import guard and BEFORE the java rebind. In java, running the self-edge refusal first consumed
the 826 cross-symbol rows the import guard needed to see; and the rebind reads the refusal's own
marker, so it must follow it. The block above is already in that order — keep it there.

**Languages list:** only pass languages whose stores were measured. Kotlin and scala are in because I
measured them above. `implements`/`extends` are deliberately absent, and python is deliberately
absent — ARM 7 pins that.

## The evidence the kotlin and scala lanes inherit

Copy this table into their records; it is the same measurement:

| | kotlin | scala |
| --- | --: | --: |
| resolved `overrides` before | 2,685 | 248 |
| resolved `overrides` after | **0** | **94** |
| withdrawn | **2,685** | **154** |
| cross-symbol kept (control) | 17 | 94 |
| store-wide resolved delta | −2,685 | −154 |

Their analyzers need **no change** — the rule is on the store, not on the parse.
