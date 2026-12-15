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

## Defect 4 — `applyR1ScopingRefusal` discards what `r1` just bound (php)

Found after the first three, at the same file, and it is the one that undoes php's import binding outright.

```
store as found                                        1
after resolveNameTargets arm r1                       7,660
after applyR1ScopingRefusal (parallel-indexer:4519)   1        withdrawn 10,191 · rebound 0 · scanned 10,194
rows stamped refused-r1-bare-leaf-unscoped            7,659
```

The pass is not wrong to exist — withdrawing an `r1` binding when no import of the source file reaches the
target file is the correct test for a bare leaf matched against a project-wide qualified-name table (python
11,392 / javascript 10,879 / typescript 4,042 rows of that class). **It is wrong for php because its
reachability premise is a path premise.** The `isPackageNamespaceLanguage` branch (`:4592-4602`) builds the
package from the TARGET'S DIRECTORY and asks for `<dirWithDots>.<bareName>`; a php `use` clause's specifier is
the row's own **namespace**, not a path, so the one test that could prove reachability never can.

Patch: one statement, ~12 lines, applies cleanly. Proof 5/5 with two controls (a row whose target names
nothing stays unbound; a real `qualified_name` the source never imports stays unbound) and the gate
demonstrably still ON for rows the exemption does not cover. Full text:
`validation/second-lanes/php/PATCH-fqn-edge-binding.md`.

**Separately, same gate:** it also skips `brain_import` rows with `is_external = 1` (`:4591`), a second reason
php's reachability set is structurally empty. Fixing that filter changes every lane's reachability verdicts and
needs its own falsifier — it is not part of the patch above.

---

## Defect 4b — the same refusal pass, caught in a SECOND language (erlang, 5,475 rows)

Defect 4 was found from php. erlang then produced an independent instance of the identical predicate, which is
what turns a per-language exemption into a rule:

```
erlang store: 7,480 rows carry refused-r1-bare-leaf-unscoped
              6,126 of them are colon-spelled remote calls (module:function)
  5,475 are corpus-exported functions the pipeline had already bound:
        rebar_compiler_dag:prune/5 · rebar_completion:prelude/1 · rebar_app_info:name/1 · rebar_utils:to_list/1
```

**The guard is asymmetric between sibling passes, and that is the whole bug.** `applyR1ScopingRefusal`'s query
(`parallel-indexer.ts:4619`) tests

```sql
AND instr(r.target_external, '.') = 0          -- "is this a bare leaf?"
```

while the passes next door already test BOTH separators (`:5282`, `:9237`):

```sql
AND (instr(target_external, '.') > 0 OR instr(target_external, ':') > 0)
```

An erlang remote call `module:function` is not a bare leaf, and a php namespace `A\B\C` is not one either.
The refusal pass applies a "__ contains no dot, therefore it is a bare name" premise to languages whose
qualified spelling uses a different separator.

**Measured effect of the one-line fix: +5,475 bound, coverage 49.1% → ~64.1%, GAP 10,916 → ~5,441.**

So defect 4 should be written as a RULE, not a php exemption: **a refusal pass may not withdraw a row whose
target spelling is qualified in this language's own separator.** Two lanes, two separators, one predicate.

## Defect 5 — the external-claim gate UNBINDS the row instead of the claim (scala ARM 4)

Found by scala's criterion-4 oracle, which has a fourth arm the others do not: **a row that is bound to a
project symbol AND stamped `isExternalTarget` is a contradiction** — its own binding refutes its own claim.

```
scala store: 5,806 rows BOUND and stamped isExternalTarget=1   (1,856 of them externalReason="scala-stdlib")
ARM 4 counts 888  (the subset whose bound symbol matches the imported leaf, i.e. provably the same entity)
```

**The mechanism is `parallel-indexer.ts:5191`.** The external-claim gate does:

```sql
UPDATE brain_relationship SET target_symbol_id = NULL, ...
 WHERE project_id = '...' AND target_symbol_id IS NOT NULL
   AND (json_extract(metadata,'$.isStdlib') = 1 OR json_extract(metadata,'$.isExternalTarget') = 1 OR ...)
```

It **unbinds the row and leaves the claim standing**. So the store keeps a row that says "this is external" and
says nothing about where it points. For a row the analyzer correctly certified external, that is right: refusing
to bind it is the L-1 protection. For a row the analyzer MIS-certified — a `scala.*` target the corpus actually
declares — it destroys a correct binding and keeps a false claim.

**Why scala escapes the gate entirely:** `certifyScalaStdlibExternals` runs **inside the analyzer**, at parse
time, while the gate runs in the resolution phase. Any binding pass that runs AFTER the gate can bind a row the
analyzer had already stamped external, and nothing re-checks the contradiction. That is why 5,806 rows survive
both.

**The analyzer cannot fix this**, and it is important to say why: guard 4 asks whether a symbol of the target's
spelling is declared **in this file**, which is the most a one-file analyzer can know. Whether the CORPUS declares
`scala.util.Try` is a corpus fact — the same limitation that forced protobuf's feature-import claim out of its
analyzer and into a resolver pass. So the fix is a post-binding refutation:

```sql
-- a bound row's own binding refutes its external claim; retire the claim, keep the binding
UPDATE brain_relationship
   SET metadata = json_remove(metadata, '$.isExternalTarget', '$.externalReason')
 WHERE project_id = '?' AND target_symbol_id IS NOT NULL
   AND json_extract(metadata,'$.isExternalTarget') = 1
```

**That is one statement, it is language-agnostic, and it cannot lose a binding** — it only removes a claim the
row itself contradicts. It would drive scala's ARM 4 (888) and the store's 5,806 contradictions to the number of
rows that are genuinely mis-certified, which is the measurement worth having.

**Not applied.** Recorded here with the same evidence standard as the other four.

---

## THE COUNT: FIVE defects, one file, one week

| # | defect | rows recoverable | proof |
|---|---|---:|---|
| 1 | 8 passes ignore `metadata.importProjectFile` | lua: 65 mis-binds → 0 | ladder replay, 4 arms |
| 2 | `resolveDottedTargets` never called on a full index | clojure: 108 → 4,829 | A/B on two store copies |
| 3 | `applyStrictAbsentContradictionRestore` compares `s.name` not `s.qualified_name` | clojure: 170 calls | resolver + gate replay |
| 4 | `applyR1ScopingRefusal` discards `r1` bindings for php | php: 1 → 7,660 | 5/5 with 2 controls |
| 5 | the external-claim gate unbinds the ROW, not the CLAIM | scala: 5,806 contradictions | store count + ARM 4 |

**Every one was found by a lane whose fix passed its own falsifier and then changed nothing in a store.** That
is the meta-finding, and it is the reason this proposal exists as one document rather than four: the failure is
not four independent bugs, it is that **`parallel-indexer.ts` has no invariant that a stage may not discard
another stage's evidence**, and four different authors each rediscovered it from a different lane.

A cheap version of that invariant would have caught all four before any oracle existed: after the resolution
phase, assert that the count of bound rows is non-decreasing across the refusal passes, and fail loudly with
the pass name when it is not.

### The invariant, built and measured — and my first version of it was wrong

`validation/second-lanes/instrument/stage-invariant.ts` reads a COMPLETED store and reports every refusal
class the pipeline withdrew, with its size. It needs no corpus, no oracle and no model of any language.

**My first threshold was the withdrawal RATE, and it was useless.** php measured **11.67%** withdrawn against
78,603 bound rows — a comfortable PASS — while the largest single class in that store,
`refused-r1-bare-leaf-unscoped` at **7,891 rows**, is precisely the defect the php patch exists to fix. **A
ratio is diluted by every other row in the store; the ratio hid the thing it was written to find.**

**The check that works is per-class and absolute:** any single refusal class holding more than 5% of the
store's bound rows is named loudly, with the note that *named is not the same as justified*. On php it prints:

```
WARN  a single refusal class holds more than 5% of this store's bound rows:
          7891  refused-r1-bare-leaf-unscoped  (10.04% of bound)
```

That is the correct shape of the instrument: it does not decide whether the withdrawal is a bug — it makes the
largest unexplained decision in the store impossible to miss, which is what none of the four lanes had.

Measured across the lanes: php 11.67% withdrawn, largest class 10.04% of bound (the known defect) · lua
12.49% withdrawn, largest class 41 rows (correctly small). **Both behaviours are right**, and the instrument
distinguishes them without knowing a single thing about either language.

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
