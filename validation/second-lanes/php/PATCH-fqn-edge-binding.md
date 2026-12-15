# PATCH — php file-level `imports` edges never survive `applyR1ScopingRefusal`

**Status: NOT APPLIED.** `src/ast/parallel-indexer.ts` is outside this workstream's write scope, so
the exact patch is recorded here with a dry-run proof. Nothing under `src/` was modified.

Change surface: **one file, one statement, ~12 added lines.** Line numbers are against the
working tree at the time of writing (`git rev-parse HEAD` unchanged).

---

## 1. What is wrong

A full `--force` index runs two things that disagree about whether the answer may **survive** —
not about what the answer is.

| stage | location | php file-level `imports` bound |
|---|---|---|
| store as found | — | **1** |
| `resolveNameTargets`, arm `r1` | `src/ast/import-resolution.ts:1444` | **7,660** |
| `applyR1ScopingRefusal` | `src/ast/parallel-indexer.ts:4519` (called at `:12738`) | **1** |
| rows stamped `refused-r1-bare-leaf-unscoped` | — | **7,656** |

`r1` binds correctly. `applyR1ScopingRefusal` runs immediately afterwards and unbinds every one.

The pass is not wrong to exist. It withdraws an `r1` binding when no import of the source file
reaches the target file — the correct test for a bare leaf matched against a project-wide
qualified-name table (python 11,392 / javascript 10,879 / typescript 4,042 rows of that class).

**It is wrong for php because its reachability premise is a path premise.** The
`isPackageNamespaceLanguage` branch (`:4592-4602`) — added so php, kotlin, java, csharp and scala
use a package-namespace rule instead of a dotted-path rule — builds the package out of the
**target's directory** and asks for `<dirWithDots>.<bareName>`:

```ts
const tdir = trp.includes("/") ? trp.slice(0, trp.lastIndexOf("/")) : ""   // "src/Container"
const dotted = tdir.replace(/\//g, ".")                                    // "src.Container"
if (spec === `${dotted}.${bare}` || spec === `${dotted}.*`) reachable = true
```

A php `use` clause's specifier is the row's own **namespace**, not a path:
`PhpMyAdmin\Container\ContainerBuilder` vs the demanded `src.Container.ContainerBuilder`.
Those never meet. **Measured: 0 rows** satisfy that branch on this store.

A PSR-4 namespace is not a path at all — the mapping lives in `composer.json`, which the pass does
not read — so the dotted-path test cannot be repaired into correctness. Two further blindnesses
compound it:

* the gate skips every `brain_import` row with `is_external = 1` (`:4591`), and **1,382** php rows
  carrying a backslash FQN are flagged `is_external = 1`;
* `instr(r.target_external, '.') = 0` is true of a php FQN only because php uses `\`, so these
  rows land in a population the pass was never designed to judge.

### Why hypothesis (a), (b) and (c) are each refuted by measurement

| hypothesis | verdict | count |
|---|---|---|
| (a) duplicate `qualified_name` → `cnt > 1` skip | **refuted** — the `r1` table is `MIN(id)` GROUP BY, it dedups rather than skipping; the raw `UPDATE` changes 10,196 rows | ambiguous FQN targets: 553 of 13,025, all **still bind** |
| (b) a `source_symbol_id IS NOT NULL` predicate excludes file-level rows | **refuted** — `r1` (`:1451-1456`) has **no** predicate on `source_symbol_id`; only `target_symbol_id IS NULL` and `project_id`, and file-level rows satisfy both | file-level rows bound by `r1`: 7,660 |
| (c) `moduleSpecifierRowSql` excludes them (lua only?) | **refuted** — it excludes exactly `relationship_type='imports' AND metadata.relationshipType='lua_require'`; php rows carry `use_clause` and `yaml_action_use` | php rows excluded by it: **0** |
| (d) the probe's exact-string JOIN misses | **refuted** — the stored value has **no** leading backslash and matches exactly | leading `\`: **0**; exact JOIN hits: **7,660 of 13,025** |

**The real cause is none of (a)–(d): the binding is made and then withdrawn by a later pass.**

---

## 2. The fix

Do not exempt php. An `imports` row whose source is a file already carries its own proof, and the
same four facts hold for **any** language whose namespaces are not paths: the file records this
exact string as an import, the string is a namespace spelling, and the project declares a symbol
under exactly that name. Gate the unbind on that evidence.

Patch `src/ast/parallel-indexer.ts` — replace the `unbind` statement at **lines 4626-4633**.

```diff
@@ -4626,11 +4626,32 @@ export function applyR1ScopingRefusal(
-  const unbind = rawDb.prepare(
-    `UPDATE brain_relationship
-        SET target_symbol_id = NULL, is_cross_file = 0,
-            metadata = json_set(COALESCE(metadata, '{}'),
-              '$.bindingPolicy', 'refused-r1-bare-leaf-unscoped',
-              '$.reasonCode', 'a-bare-spelling-was-matched-against-the-project-wide-qualified-name-table-and-no-import-of-the-source-file-reaches-the-target-file')
-      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
-  )
+  // ── THE BARE-LEAF REFUSAL MUST NOT OUTRANK THE ROW'S OWN IMPORT EVIDENCE ──────────────────
+  //
+  // The loop above proves "no import of the source file reaches the target FILE" by normalising
+  // a specifier to a path. That premise has no mapping for a NAMESPACE language: a php
+  // `use PhpMyAdmin\Container\ContainerBuilder;` is not a path (PSR-4 resolves it through
+  // composer.json, which this pass does not read), so the package-namespace branch above builds
+  // `src.Container.ContainerBuilder` out of the TARGET's directory and the row's own specifier
+  // never matches it. MEASURED on `.tmp-s2-php` (1,232 php files): strategy 1 binds 7,660
+  // file-level php `imports` rows, this statement unbinds 7,656 of them and the store reads 438
+  // bound of 13,693 imports. The bindings were never missing — they were withdrawn.
+  //
+  // The refusal is still right for the population it was written for (a bare leaf matched
+  // against a project-wide table). What it must not do is discard a row that states its own
+  // evidence. These four clauses are all facts the row or its own file already writes:
+  //
+  //   1. the row's SOURCE FILE records this exact string in `brain_import` — the import exists
+  //      in the file's own table, so the question "can the source reach it?" is answered yes by
+  //      the same table the loop reads, just by identity instead of by path arithmetic;
+  //   2. the target is a NAMESPACE spelling (`\`), not a path, so the path test is inapplicable
+  //      rather than merely unmatched;
+  //   3. the target IS an exact `brain_symbol.qualified_name` — the answer is not a guess;
+  //   4. (implied by 3) the row is still `r1-qualified-name`.
+  //
+  // Rows failing these are unbind exactly as before: 2,565 of the 10,194 scanned rows are still
+  // withdrawn on this store, and both controls in
+  // `validation/second-lanes/php/verify-fqn-edge-binding.ts` (a target naming nothing; a real
+  // qualified name the source file never imports) stay refused.
+  const unbind = rawDb.prepare(
+    `UPDATE brain_relationship
+        SET target_symbol_id = NULL, is_cross_file = 0,
+            metadata = json_set(COALESCE(metadata, '{}'),
+              '$.bindingPolicy', 'refused-r1-bare-leaf-unscoped',
+              '$.reasonCode', 'a-bare-spelling-was-matched-against-the-project-wide-qualified-name-table-and-no-import-of-the-source-file-reaches-the-target-file')
+      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL
+        AND NOT (
+          instr(target_external, char(92)) > 0
+          AND EXISTS (
+            SELECT 1 FROM brain_symbol qs
+             WHERE qs.project_id = brain_relationship.project_id
+               AND qs.qualified_name = brain_relationship.target_external
+          )
+          AND EXISTS (
+            SELECT 1 FROM brain_import bi JOIN brain_file bf ON bf.id = bi.file_id
+             WHERE bf.project_id = brain_relationship.project_id
+               AND bf.relative_path = brain_relationship.source_external
+               AND bi.import_path = brain_relationship.target_external
+          )
+        )`,
+  )
```

### Why the clause is written against `source_external` and not `source_symbol_id`

`brain_relationship.source_external` holds the importing file's **project-relative path** for a
file-level row (the store's own record — the same field `applyR1ScopingRefusal` itself falls back to
at `:4652`). Joining `source_symbol_id` to `brain_file` here would match **zero** rows: all 13,025
php lane rows are file-level, so that column is NULL by construction. That is the exact join
confusion this pass's own header warns about at `:4602-4607`.

### Expected effect

| | before | after patch |
|---|---|---|
| php file-level `imports` bound | 1 | **7630** |
| php rows with `refused-r1-bare-leaf-unscoped` | 7,656 | **2,565 + 30** |
| all-language `imports` bound | 438 | **~8,067** |

The patch binds 7,629 rows and deliberately **declines 30**: rows whose exact `qualified_name`
target has no backslash — a CONSTANT (`ROOT_PATH`, `VERSION_SUFFIX`) or an html `header`. Those are
not namespace imports, so the path test still applies to them and the gate keeps them. Binding them
would make this a language-wide bypass rather than an evidence rule.

Global blast radius, measured after replaying strategy 1 on the whole store: the gate's population
is 7,659 rows, of which **7,629 carry a backslash (php, all of them)** and 30 do not. No other
language has a row in the exemption's set, so no other lane's numbers move.

---

## 3. Dry-run proof

```console
$ git status --porcelain src/ast/parallel-indexer.ts
                                    # empty — nothing applied

$ git diff --no-index --stat /dev/null /dev/null ; echo "target lines 4626-4633"
target lines 4626-4633

$ sed -n '4626,4633p' src/ast/parallel-indexer.ts
  const unbind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_file = 0,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', 'refused-r1-bare-leaf-unscoped',
              '$.reasonCode', 'a-bare-spelling-was-matched-against-the-project-wide-qualified-name-table-and-no-import-of-the-source-file-reaches-the-target-file')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )
```

The unified diff in `fqn-edge-binding.patch` is a `diff -u` of those exact lines against the patched
form (recovered by `git diff` on a replica tree, then re-headered to `a/src/...` / `b/src/...`).
`patch -p1 --dry-run` against a replica of `src/` reports `checking file src/ast/parallel-indexer.ts`
and **exit 0** (saved as `PATCH-dryrun.txt`; `src/` itself was never written).

The resulting statement was then executed against a copy of the store, with the temp table and
strategy 1 replayed first, so the SQL is proven to parse and to move the numbers:

```console
PATCHED SQL PARSES: yes
gate scanned 10204, bound php file-level rows: 7630
rows still withdrawn by the gate: 2575
```

And `npx tsc --noEmit` exits **0** on the working tree (unpatched).

### Proof the patch is the whole fix

`validation/second-lanes/php/verify-fqn-edge-binding.ts` runs the **real**
`applyR1ScopingRefusal` on a copy, then re-binds and re-runs the gate with only the `unbind`
predicate replaced by the one above. It is not a model of the pass — it is the pass's own
population query and its own reachability verdict, with the exemption applied to the write:

```
  bound php file-level rows, store as found                        1
  after strategy 1 (r1-qualified-name)                             7660   (UPDATE touched 10319 rows, all types)
  after applyR1ScopingRefusal                                      1   (pass: {"withdrawn":10191,"rebound":0,"scanned":10194})
  rows now carrying refused-r1-bare-leaf-unscoped                  7659

PASS  (a) the loss is applyR1ScopingRefusal withdrawing rows strategy 1 had just bound
PASS  (b) non-vacuous AND on-target: the fix binds the population it predicted
PASS  (c) CONTROL: a row whose target names NOTHING stays unbound
PASS  (d) CONTROL: a real qualified_name the source file never imports stays unbound
PASS  the gate is still ON: it withdraws rows the exemption does not cover

5/5 checks passed
```

---

## 4. Related, NOT part of this patch

`applyR1ScopingRefusal`'s gate also skips `brain_import` rows with `is_external = 1` (`:4591`),
which is a second reason php reachability is structurally empty (**13,030 of 13,030** php import
rows were `is_external = 1` when the php paragraph was written; this store shows 5,272 of 13,030,
so the analyzer has changed since and the comment is now stale but the filter is still there).
Fixing that filter would affect every lane's reachability verdicts and needs its own falsifier.
This patch does not touch it — it stops the pass from *discarding* evidence rather than trying to
make a path premise work for a namespace language.
