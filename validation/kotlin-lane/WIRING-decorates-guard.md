# The one wiring edit `parallel-indexer.ts` needs (lead's file — not edited by me)

The module `src/ast/kotlin-decorates-annotation-guard.ts` is complete, typechecked and falsified
against a projected store. It has **no live call site yet**, and a module without one is the defect
this campaign keeps finding, so it must not ship unwired.

## 1. Import (next to the other kotlin guards, ~line 14)

```ts
import { applyKotlinDecoratesAnnotationGuard } from "./kotlin-decorates-annotation-guard"
```

## 2. Call site — immediately AFTER the kotlin external-declaration block,
i.e. directly after the line `log.warn("kotlin external declaration failed", { error: kxdErr?.message })`
and its closing brace (~line 13124)

```ts
      // ── KOTLIN: A `decorates` EDGE MUST NAME AN ANNOTATION, AND AN ANNOTATION IS A KIND ────────
      //
      // `decorates` asserts that a declaration CARRIES an annotation, so the target of a well-formed
      // edge is always an `annotation class`. Measured: of 164 resolved `decorates` rows, 122
      // targeted a `class`, 38 a `constructor` and 4 a `type` — ZERO an annotation, because the
      // analyzer published `annotation class` as `class` and every use bound by NAME:
      //     @Tag   -> entity `Tag`'s constructor  (the file imports org.junit.jupiter.api.Tag)
      //     @Order -> project class `Order`       (the file imports org.junit.jupiter.api.*)
      //     @Role  -> a class `Role` in a TEST file
      //
      // THE ORDER IS THE POINT: the analyzer now maps `annotation class` to SymbolKind.Annotation;
      // BEFORE that mapping this guard refuses all 164, the 107 correct ones included. The module
      // carries an INTERLOCK that returns without acting while the project holds no `annotation`
      // symbols, so a store that has not been re-indexed cannot lose its correct edges — and the
      // skip is LOGGED, not silent.
      try {
        const kda = applyKotlinDecoratesAnnotationGuard(rawDb as any, projectId)
        if (kda.skippedNoAnnotationKind) {
          _log.log(
            `        kotlin decorates guard: SKIPPED — this store holds no 'annotation' symbols yet ` +
              `(the kind mapping needs a re-index; refusing here would withdraw every correct edge)`,
          )
        } else if (kda.scanned > 0) {
          _log.log(
            `        kotlin decorates guard: refused ${kda.refused} of ${kda.scanned} resolved decorates rows ` +
              `(kept ${kda.keptAnnotation} rows whose target IS an annotation)`,
          )
        }
      } catch (kdaErr: any) {
        log.warn("kotlin decorates annotation guard failed", { error: kdaErr?.message })
      }
```

That is the whole change. Nothing else in the file is touched by this work.

## Measured result once wired AND the store re-indexed

`npx tsx` on a copy of the live store with the kind mapping simulated:

```
BEFORE kind fix: {"scanned":0,"refused":0,"keptAnnotation":0,"skippedNoAnnotationKind":true}
kind mapping applied to 5 symbols -> symbol_type='annotation'
AFTER  kind fix: {"scanned":164,"refused":57,"keptAnnotation":107}
bound decorates remaining: 107
second run (idempotent?): {"scanned":107,"refused":0,"keptAnnotation":107}
```

Falsifier `validation/kotlin-lane/falsify_decorates_annotation.py --db <projected store>`:
**PASS** — 107 kept, 107/107 source-confirmed (each file really writes that `@Name`), 57 refused.
