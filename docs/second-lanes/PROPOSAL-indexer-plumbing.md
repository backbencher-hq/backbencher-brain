# PROPOSAL — three plumbing defects in `parallel-indexer.ts` that make correct fixes unobservable

**Status:** proposed, not applied. `src/ast/parallel-indexer.ts` is a shared file this workstream may not edit.
**Found by:** lua lane (`§1.55`, `§1.63`, `§1.64`) and clojure lane (`§1.65`), all measured 2026-12-14.
**What it costs today:** at least **4,773 rows** in two lanes that are resolved correctly by code the index
never reaches, and a store that reads as "the fix did not work".

---

## The pattern

Three separate times this week, a fix passed its own falsifier and changed nothing in a real store. Each time
the cause was the same: **the pass was correct and the index did not run it, or ran something after it that
undid it.** None of these is a resolver bug. All three are plumbing.

This matters beyond any one language: a falsifier that invokes a pass directly proves the pass works. It does
**not** prove the index calls it. `R6` says "prove every fix FROM THE STORE" — these three are what that rule
looks like when it is violated by the machinery rather than by the author.

---

## Defect 1 — eight passes ignore `metadata.importProjectFile`

**Measured:** lua store, after a full re-index: **52 of 121 claimed `imports` rows are bound to a file other
than the one their own metadata names.** By basis: `i13-ranked` 39 · `structural-declared-both-ends` 7 ·
`r2-bare-name` 6.

`applyImportFileClaims` (in `import-resolution.ts`) detaches those rows correctly and idempotently. Then the
indexer's name-binding ladder re-binds them, because **none of its statements reads the claim**.

**The guard, proven at eight sites** (`:8946 r0own`, `:9015 r0ownName`, `:9051 r1`, `:9066 r2`,
`:9144 r3own`, `:9158 r3`, `:9188 leafUpdate`, `:9395 r3c/i13-ranked`):

```sql
AND NOT (json_extract(COALESCE(brain_relationship.metadata, '{}'), '$.importProjectFile') IS NOT NULL
         AND json_extract(COALESCE(brain_relationship.metadata, '{}'), '$.importProjectFile') <> (
               SELECT gf.relative_path
                 FROM brain_symbol gs JOIN brain_file gf ON gf.id = gs.file_id
                WHERE gs.id = /* the pass's candidate symbol id */))
```

Two exceptions found while writing it:

- `r0ownName` (`:9015`) binds only `c.file_id = src.fid`, and its candidate lives in a `SET` subquery alias
  invisible to `WHERE` — the same restriction the file documents at `:9007`. The rule specialises there to
  "the source's own file".
- `structural-declared-both-ends` **is not a pass**. The 7 rows are the EN-4 backfill (`:12820`) mislabelling
  rows produced by the `leafUpdate` loop (`:9188`), which is the one name pass that stamps no
  `bindingBasis`. Guarding `:9188` removes them. **Separate one-line fix:** have `leafUpdate` stamp its own
  basis, so the backfill stops attributing its rows to a pass that never touched them.

**Proof (no shared file touched):** `validation/second-lanes/lua/verify-i13-claim-guard.ts` slices the ladder
out of the real `parallel-indexer.ts`, injects the guard by string replacement into a temp module, and runs it
against a store copy.

```
unguarded ladder → 65 mis-binds      guarded ladder → 0
honest cost: 65 changed, all claimed and previously mis-bound; 0 correct, 0 unclaimed, 0 re-pointed
non-vacuity: 65 ≥ 20 · 327 binds still made · two consecutive runs identical
```

---

## Defect 2 — `resolveDottedTargets` is never invoked by a full index

**Measured:** clojure store after a full `--force` re-index: qualified `calls` bound **108 of 8,396**, and
`cljs.env/with-compiler-env` bound **0**, unchanged from before a fix that the falsifier proves works.

```
$ grep -n resolveDottedTargets src/ast/parallel-indexer.ts
149:    resolveDottedTargets,            ← the import
14660:  const dotted = resolveDottedTargets(...)   ← the ONLY call, on the BOUNDED INCREMENTAL path
```

The full sequence at `8400-8900` calls `resolveImportTargets` (`8425`, `8832`), the owner-channel claim and
the ranked passes, and **never calls `resolveDottedTargets` at all**. So `applyClojureQualifiedExactBindings`
— and every other arm inside that resolver — is correct code a full index cannot reach.

**The fix is one call:** invoke `resolveDottedTargets` after the name strategies in the full sequence, as
`:14660` already does for the bounded path. **4,721 qualified clojure rows** are waiting on it.

---

## Defect 3 — `strict-absent` claims destroy their own repair

**Measured:** clojure, 170 `calls` to `cljs.env/with-compiler-env`, a symbol the store publishes at
`src/main/clojure/cljs/env.cljc:65`, **0 bound**.

Composed of three facts:

1. The analyzer stamps `isExternalTarget: 1` + `languageNamespacePolicy: 'strict-absent'` on any `ns/name`
   whose root is in `clojure·cljs·js·goog·java·javax`. That policy's precondition — *"the project declares
   nothing with this name"* — is a **project** fact a one-file analyzer cannot check, and for these rows it
   is **false**.
2. `applyP02BindingGates` refuses every `isExternalTarget=1` row. Correct for a genuine external; wrong here,
   because the claim is false.
3. `applyStrictAbsentContradictionRestore` (`src/ast/strict-absent-contradiction-restore.ts:129`) is the guard
   written for exactly this contradiction, and it **compares the wrong column**: `s.name` where the target
   spelling is `ns/name`, so it must compare `s.qualified_name` (or the slash-split pair). It therefore
   reports "the project is silent" about a name the project declares.

**Two possible fixes, and I recommend the third:**

- (a) correct the column in `applyStrictAbsentContradictionRestore` so the existing guard fires — one line,
  upstream, benefits every lane that emits a `strict-absent` claim;
- (b) keep the lane-local arm `src/ast/clojure-qualified-binding.ts` (already written, falsifier 3/3 with a
  1,161-row control-open arm and an ambiguity control) — correct, but it repairs downstream of the bug;
- **(c) both** — (a) is the fix, (b) is a belt for stores already written.

---

## What the owner has to decide

1. **Apply defect 2 first.** It is one call, it is the cheapest, and it unlocks a lane that is otherwise
   finished (`§1.62`: the resolver binds all 170 correctly when invoked). Without it, four lanes' fixes stay
   unobservable.
2. **Apply defect 1's guard at all eight sites**, plus the `leafUpdate` basis stamp.
3. **Fix defect 3(a)** — one column comparison — and keep (b) as written.

All three are proven without editing the shared file: `verify-i13-claim-guard.ts` runs the real ladder with the
guard injected; `verify-qualified-binding.ts` runs the real resolver and the real gate and shows 170/170
passing both; the `strict-absent` column bug is read directly off the source.

Nothing has been applied. The measured cost of not applying them is **4,773 rows** in lua and clojure, and an
unknown number in php and scala, whose fixes take the same paths.
