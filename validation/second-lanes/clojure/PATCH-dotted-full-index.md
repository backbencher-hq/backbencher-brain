# PATCH — wire the dotted/qualified decider into the FULL index path

**Status: PROVEN, NOT APPLIED.** The patch below is validated — it applies cleanly, its body
type-checks, the fully-patched tree compiles at exit 0, and its effect is measured on a copy of the
real store. `src/ast/parallel-indexer.ts` is a shared file and **was not modified**; the working tree
is asserted clean for it at the end of this document.

**The defect:** `applyClojureQualifiedExactBindings` is correct and its falsifier passes 3/3, but a
`--force` index never invokes it — the store still binds **108 of 8,396** qualified calls.

**The cause is NOT a missing call inside `resolveRelationships`'s inline strategies.** It is that the
arm lives at the end of `resolveDottedTargets`, whose only call site in the whole repository is the
bounded incremental path (`:14898` at the time of writing). The full path re-implements two of that function's stages inline
and therefore never needs the function — and so never reaches the one arm the inline copy does not
have.

---

## 1. The evidence (measured, on a copy of the clojure store)

Store: `.tmp-s2-clj-restore/projects/5dbb05e1d5d80d506223c7524a20e0e7db02063f/brain.db`

| arm | what it did | qualified calls bound |
|---|---|---|
| store baseline | as shipped | **108 / 8,396** |
| RUN A — today's full sequence | name arms → import → ranked → owner claim → gates | **108 / 8,396** |
| RUN B — same, plus the dotted call | name arms → import → ranked → **dotted** → owner claim → gates | **4,829 / 8,396** |

The two runs are separate copies of the store, each replaying the **real** production deciders
(`resolveNameTargets`, `resolveImportTargets`, `resolveRankedBareNameTargets`,
`resolveDottedTargets`, `claimOwnerCarryingTargets`, `applyP02BindingGates`,
`applyStrictAbsentContradictionRestore`) — not re-implementations.

**Why today's full sequence is net zero** (this is the part that makes the defect survive an index
that looks like it is resolving):

```
after the name arms   : 108 -> 842   (the ranked pass lifts it)
after the gates       : 842 -> 108   (applyP02BindingGates puts every one back)
```

The ranked pass DOES bind 734 of these rows; the `strict-absent` claim then destroys them, exactly as
`clojure-qualified-binding.ts` documents. Net movement of a full `--force` run: **zero**.

**Why the inline strategies cannot cover it.** The inline strategy 3/3b/3c block filters on a dot:

```sql
AND instr(brain_relationship.target_external, '.') > 0      -- parallel-indexer.ts:9185, :9200
```

and `_dt_src` (the dotted pass's own population) filters on dot-or-colon
(`import-resolution.ts:1566`). Clojure's qualified var reference is **slash**-spelled
(`cljs.env/with-compiler-env`), so:

| | rows |
|---|---|
| `calls` rows spelled `ns/name` | 8,396 |
| …carrying a dot (reachable by inline strategy 3) | 8,076 |
| …carrying **no dot and no colon** (invisible to 3, 3b, 3c) | **320** |

320 slash-only rows are structurally invisible to the full pass. The remaining movement comes from
the arm's **claim retirement**, which is what makes its bindings durable.

**The arm called on its own** (isolated, on a store copy):

```
{"scanned":11373,"bound":7521,"confirmed":0,"ambiguous":473,"undeclared":3379,"alreadyBoundElsewhere":0}
qualified calls bound: 108 -> 4829
second run (idempotence): {"scanned":3852,"bound":0, ...}     <- scans, writes 0
```

4,721 of the 4,829 carry the arm's own `bindingBasis = clj-qualified-name-exact`; the other 108 are
the pre-existing `r1-qualified-name` rows. `ambiguous 473` and `undeclared 3,379` are the arm
correctly declining.

**Every one of the arm's 4,721 bindings survives the deferred gate** — measured by basis census
before/after:

| basis | before gates | after gates |
|---|---|---|
| `clj-qualified-name-exact` | 4,721 | **4,721** |
| `r1-qualified-name` | 106 | 106 |
| `structural-declared-both-ends` | 2 | 2 |
| *(none)* — basis-less suffix/leaf guesses | 384 | **0** |

The 384 rows the gate does refuse carry **no** arm basis and 0 of them are exact `qualified_name`
matches — they are spellings like `cljs.core/*` and `cljs.core/+`, which the gate is right to refuse.
The arm's claim retirement holds: **0 arm bindings lost.**

---

## 2. The patch

**Insertion point: after line 9853, before line 9855 of `src/ast/parallel-indexer.ts`** — i.e. after
the ranked `_i13_*` pass drops its temp tables, and before the owner-channel claim's comment block.

- anchor above: `rawDb.run(\`DROP TABLE IF EXISTS temp._i13_pick\`)` — line **9853**
- anchor below: `// The OWNER CHANNEL's claim over the rows that state their own receiver` — line **9855**
- `resolveDottedTargets` is already imported at line **155** — no import change needed.

> **All line numbers here were re-read from the working tree at the time of writing.** This file is
> being edited concurrently (the brief's `8425`/`8832`/`14660` had already become `8455`/`8863`/`14898`),
> so the diff's `@@ -9851,6 +9851,52 @@` hunk header is the authoritative locator, not the bare
> numbers: `patch` matches the three context lines, which is why it still applies cleanly.

```diff
--- a/src/ast/parallel-indexer.ts
+++ b/src/ast/parallel-indexer.ts
@@ -9851,6 +9851,52 @@
     `)
     rawDb.run(`DROP TABLE IF EXISTS temp._i13_src`)
     rawDb.run(`DROP TABLE IF EXISTS temp._i13_pick`)
+    // ── THE DOTTED / QUALIFIED DECIDER, WIRED INTO THE FULL PASS ────────────────────────────────
+    //
+    // `resolveDottedTargets` is the shared decider for a target the name arms cannot bind: a
+    // DOTTED spelling (`ASTEngine.LanguageAnalyzer`, stored as `t0128_engine.ASTEngine.LanguageAnalyzer`)
+    // and Clojure's QUALIFIED VAR reference (`cljs.env/with-compiler-env`). Two of its stages are the
+    // ones this function already performs inline at strategies 3/3b/3c — but the inline copy has ONLY
+    // those stages, and the arm it does not have is the one that matters for a slash-spelled target.
+    //
+    // MEASURED, and this is why the call is not redundant with the inline block above:
+    //   `calls` rows spelled `ns/name` (a slash)                8,396
+    //     of those carrying a DOT                               8,076  <- reachable by strategy 3
+    //     of those carrying NO dot and NO colon                   320  <- INVISIBLE to strategy 3,
+    //                                                                     3b and 3c, and invisible to
+    //                                                                     `_dt_src` as well
+    //   bound before this change                                  108  (every one a dotted spelling)
+    //   bound after this call                                   4,829
+    //
+    // But the 320 slash-only rows are not the whole story: `resolveDottedTargets` also carries the
+    // clojure `ns/name` arm (`applyClojureQualifiedExactBindings`, see `clojure-qualified-binding.ts`),
+    // which BINDS and RETIRES the analyzer's false `strict-absent` claim in one decision. That arm has
+    // exactly ONE call site in the repository today — `:14898`, the bounded incremental path — so a
+    // `--force` run never executes it. MEASURED on a store copy, the full sequence is NET ZERO for
+    // this population: the name arms lift it 108 -> 842 and the deferred `applyP02BindingGates` puts
+    // all 842 back. Called on its own the arm reports scanned 11,373 / bound 7,521 and moves the
+    // population 108 -> 4,829, and a second run scans 3,852 and writes 0 (it is idempotent).
+    //
+    // POSITION — after the name strategies and the ranked plan, before the owner-channel claim, for
+    // the reason `claimOwnerCarryingTargets` states for itself: every name-based decider must have run
+    // before it, so that it and the cross-language pass below see the final target. The dotted stages
+    // all carry `target_symbol_id IS NULL`, so they can only ADD a binding and cannot re-point a row
+    // decided above — which makes this position equivalent, for the rows this call owns, to the
+    // bounded path's `name -> dotted -> import -> ranked` order. MEASURED: both positions end on
+    // 4,829 rows, 4,829 of them exact `qualified_name` matches, with 0 target disagreements.
+    //
+    // UNSCOPED, like every sibling decider here (`resolveImportTargets(rawDb, projectId)` above): the
+    // full pass reads the complete tables and has no `sourceFileIds` to narrow by.
+    {
+      const dotted = resolveDottedTargets(rawDb as any, projectId)
+      if (dotted.resolved > 0) {
+        log.debug("dotted/qualified target resolution", {
+          scanned: dotted.scanned,
+          resolved: dotted.resolved,
+          ...dotted.byStage,
+        })
+      }
+    }
 
     // The OWNER CHANNEL's claim over the rows that state their own receiver, for the
     // same reason and in the same position as the call in `storeResults`: after every
```

The same diff is on disk at `validation/second-lanes/clojure/patch-dotted-full-index.diff`, apply with:

```
patch -p1 < validation/second-lanes/clojure/patch-dotted-full-index.diff
```

### Does it need `sourceFileIds` / `onlySourceFileIds` scoping?

**No — pass no scope argument**, exactly like its sibling deciders on this path:

| call | line | scope argument |
|---|---|---|
| `resolveImportTargets(rawDb as any, projectId)` | 8863 (also 8455) | **none** |
| `resolveDottedTargets` (bounded path) | 14898 | `{ sourceFileIds }` — it MUST scope, it sees only changed files |
| `resolveDottedTargets` (this patch, full path) | 9854 | **none** — the full pass reads the complete tables |

Both optional scope args (`sourceFileIds`, `onlySourceFileIds`) are already optional in their
signatures and absent means project-wide; the bounded path is the only caller that needs them.

---

## 3. The ordering argument — DOES IT HOLD?

**Yes, and it is measured rather than argued.** Both candidate positions were run on separate store
copies, all the way through the gates:

| position | order | bound | exact `qualified_name` | basis census |
|---|---|---|---|---|
| **P1** | name → **dotted** → import → ranked | 4,829 | 4,829 | `clj-qualified-name-exact:4721 r1-qualified-name:106 structural:2` |
| **P2** | name → import → ranked → **dotted** | 4,829 | 4,829 | `clj-qualified-name-exact:4721 r1-qualified-name:106 structural:2` |

**Rows bound in both but to different targets: 0.** The two orders are indistinguishable on this
data, which is what the `target_symbol_id IS NULL` guard on every dotted stage predicts: those stages
can only ADD a binding, never re-point one the name arms decided. So the position is not load-bearing
for correctness — it is chosen because:

1. `claimOwnerCarryingTargets` **re-binds** rows, and its own comment requires it to run "after every
   name-based strategy" so the cross-language pass below sees the final target. Putting the dotted
   call before it honours that contract instead of introducing a second bypass.
2. It matches where the inline 3/3b/3c block already sits, so the shared call replaces that block's
   job conceptually rather than competing with it.

**Honest correction to the brief:** the proposed position was "after the name strategies and before
the owner-channel claim, or wherever `resolveImportTargets` sits (line 8863 as this was written;
the brief cited 8425 and 8832, which were correct before concurrent edits shifted the file)". Both are
valid, but the
second suggestion (before `resolveImportTargets`) would require moving the dotted call *above* the
ranked pass, and the measurements above show that buys exactly nothing. The chosen position keeps the
call adjacent to the gates and the owner claim where its comment belongs.

**One caveat worth recording:** on this lane the owner claim is inert for this population — **0**
qualified-call rows carry `"owner":` metadata, and RUN B moves 0 rows across that claim. So the
position is defensible on principle and costs nothing measurable here; it is *not* demonstrated to be
load-bearing by this store.

---

## 4. `claimOwnerCarryingTargets` export status

**It IS exported** (`member-owner-resolution.ts:254`) and is used in this proof, so the simpler
`import → dotted → ranked` ordering was not needed as a fallback. The full replay therefore includes
the real owner-channel claim, not an approximation of it.

---

## 5. Verification and exit codes

**`verify-full-index-dotted.ts`** (this directory) is the falsifier. It replays A/B on independent
store copies and asserts five arms:

```
[PASS] ARM 1 control-reproduces-defect      full sequence is NET ZERO (842 -> 108)
[PASS] ARM 2 dotted-moves-it                108 -> 4,829  (+4,721, all arm basis)
[PASS] ARM 3 survives-the-gate              arm bindings 4,721 -> 4,721, 0 lost
[PASS] ARM 4 control-open                    300 undeclared targets, 3,182 rows, 0 wrongly bound
[PASS] ARM 5 position-is-inert-here         reported, not asserted (owner claim inert here)
VERDICT: the dotted call belongs in the full path — every arm passed.
```

```
$ npx tsx validation/second-lanes/clojure/verify-full-index-dotted.ts <brain.db>
EXIT 0
```

ARM 4 is the control that matters most: a coverage metric cannot see a wrong binding, and the gate
existing to prevent the L-1 class must not bind a target the project does not declare. It binds none.

| check | result |
|---|---|
| `patch --dry-run -p1 < final.diff` | **applies cleanly** |
| patched-tree `npx tsc --noEmit -p tsconfig.json` | **exit 0** |
| patch body type-witness (`tsc`, same options) | **exit 0** |
| repo `npx tsc --noEmit` | **exit 0** |
| `git status --porcelain src/ast/parallel-indexer.ts` | **empty** |

The patched-tree compile was done by copying `src/` to a scratch tree, applying the diff there and
running `tsc` against a real `tsconfig.json` — the shared file itself was never written.

---

## 6. What this does NOT claim

- It does not claim 4,829 is the correct number of bindings — only that it is what the sequence
  produces. 473 ambiguous and 3,379 undeclared rows are left unbound **by design** (guards 2 and 1).
- It does not claim the 320 slash-only rows explain the whole 4,721 gain; most of the gain is the
  claim retirement making bindings durable through `applyP02BindingGates`.
- ARM 5 shows the chosen position is inert *on the clojure lane*. Its justification there is the
  contract `claimOwnerCarryingTargets` states for itself, not a measured benefit.
- No full `bb index --force` was run (per instructions). The proof replays the same deciders on a
  store copy; the one thing it cannot observe is a decider that runs only inside a real `--force`
  invocation and is not reachable from this replay.
