# PATCH — scala ARM 3 control-open: 185 WRONGLY bound (leaf-name collision)

**Verdict: RESOLVER-SIDE.** The scala ANALYZER is correct on every one of these rows. Nothing in
`src/ast/real-scala-analyzer.ts` needs to change, and no change in this file's write scope can fix
the arm. The binding is decided after the analyzer's output, by the shared resolver, and the
analyzer's own "this target is external" marker is what the resolver fails to honour.

Oracle: `validation/second-lanes/scala/oracle-scala.ts` → `ARM 3 control-open : 2157 decided · 185
WRONGLY bound to a project symbol` (reproduced 2026-12-14, exit 0, verdict quotable).

## 1. What the 185 are

An import of a **declared-by-nobody platform FQN** (`java.*`/`javax.*`/`sun.*` the corpus does not
declare) bound to a project symbol that merely shares its **leaf**. Measured on the store:

| fact | measurement |
|---|---|
| bound platform-rooted rows, `target_symbol_id NOT NULL` | 811 |
| …whose bound symbol name == the imported FQN's leaf | **769 / 769 (100%)** |
| …carrying the analyzer's `isExternalTarget: 1` | **811 / 811 (100%)** |
| …carrying any `bindingPolicy` refusal marker | **0** |
| `bindingPolicy = 'refused-external-claim'` rows in the whole project | **0** |

Top offenders (oracle output, first 25): `java.lang.Runnable` ×11 → `Runnable @ tests/run/enums.scala`,
`java.lang.Integer` → `Integer @ tests/pos/t11788b/java.java`, `java.io.InputStream` →
`InputStream @ library/src/scala/sys/process/package.scala`, `java.nio.ByteBuffer` → `ByteBuffer @
tests/neg/i8005.scala`, `java.util.Comparator` → `Comparator @ tests/pos/chan.scala`,
`java.util.concurrent.TimeUnit` → `TimeUnit @ library/src/scala/concurrent/duration/package.scala`,
`java.io.ObjectOutputStream`, `java.io.PrintStream`, `java.awt.Window`, `java.io.OutputStream`.

## 2. Analyzer or resolver? — ANALYZER IS CORRECT (evidence, not assertion)

The raw store row for `tests/pos-with-compiler/Fileish.scala:6` (`java.io.InputStream`):

```
target_external : java.io.InputStream
target_symbol_id: ...:library/src/scala/sys/process/package.scala:InputStream:235
metadata        : {"isImport":true,"isScalaImport":true,"languageNamespace":["java","javax","sun"],
                   "isExternalTarget":true,"externalReason":"scala-stdlib","externalProof":...}
```

The analyzer published **both halves of the truth**: it emitted `target` = the FQN string (it does
NOT emit a `targetSymbolId` — the identifier is decided downstream) and it stamped
`isExternalTarget: true` + `externalReason: "scala-stdlib"` via `certifyScalaStdlibExternals`
(`src/ast/real-scala-analyzer.ts:3266-3295`). So the analyzer **asserts the correct disposition**;
the resolver **overrode it**. That is the "analyzer-emitted target that the resolver mis-binds" case,
and the mis-binding is by leaf name.

## 3. Root cause — the resolver's arms do not read the disposition the analyzer wrote

`applyP02BindingGates` (`src/ast/parallel-indexer.ts:5054`) DOES refuse these rows — gate 1 at
**:5182-5201** sets `target_symbol_id = NULL` and tags `refused-external-claim` for
`json_extract(metadata,'$.isExternalTarget') = 1`. Measured: **5,806 rows in this project match that
predicate right now and 0 carry the tag**, i.e. the refusal does not survive.

The reason is that **no resolution arm tests the claim**, so any row the gate nulls is re-bound on
the next pass. The arms select on `target_symbol_id IS NULL` and nothing else:

- `r1-qualified-name`  — `src/ast/parallel-indexer.ts:9081-9090`
- `r3-suffix-global`   — `src/ast/parallel-indexer.ts:9192-9200`
- `_dt_*` stages, `resolveNameTargets` — `src/ast/import-resolution.ts:1379, 1419, 1446, 1460`
- `resolveDottedTargets` stage 3b (unique leaf) — `src/ast/import-resolution.ts:1628-1681`

Bound-row provenance agrees: 159 of the 811 carry `bindingBasis: 'r3-suffix-global'`, 181
`'r1-qualified-name'`, the rest were bound by the insert path's leaf ranking
(`resolveTargetStmt`, `src/ast/parallel-indexer.ts:6128`).

The same defect, in the same file, has already been fixed once for clojure — `import-resolution.ts:
1810-1826` records that "the row carries the analyzer's `strict-absent` claim (`isExternalTarget: 1`)
and the DEFERRED `applyP02BindingGates` pass refuses it afterwards… the repair has to do two things
at once — make the binding, AND retire the false claim". The scala rows are the mirror image: the
claim is TRUE and the resolver binds anyway.

## 4. The patch (apply to `src/ast/import-resolution.ts` + nothing else)

Two statements. Both are the clojure lesson generalised: a TRUE external claim must be a
**precondition of binding**, not a post-hoc marker.

### 4a. `src/ast/import-resolution.ts` — add beside `moduleSpecifierRowSql` (:600)

```ts
/** A row the analyzer PROVED external is not bindable by a name coincidence — the leaf of a
 *  `java.io.InputStream` import is not a declaration identity. See PATCH-arm3-leaf-collision.md. */
function externalClaimGuardSql(alias: string): string {
  return `json_extract(COALESCE(${alias}.metadata, '{}'), '$.isExternalTarget') IS NOT 1
          AND json_extract(COALESCE(${alias}.metadata, '{}'), '$.isStdlib') IS NOT 1`
}
```

### 4b. apply it as an extra conjunct in every `WHERE` that sets `target_symbol_id`

Insert `AND ${externalClaimGuardSql("brain_relationship")}` immediately after each
`AND brain_relationship.target_symbol_id IS NULL` at:

| file | lines |
|---|---|
| `src/ast/import-resolution.ts` | 1390, 1420, 1448, 1462, 1571, 1606, 1625, 1645, 1676, 1689 |
| `src/ast/parallel-indexer.ts` | 9086, 9193 (r1/r3 arms) |

(Both files are outside this task's write scope — hence a patch document rather than an edit.)

### 4c. the ordering half — refuse once more, after the arms

`applyP02BindingGates` is already called after the arms on the bounded path
(`parallel-indexer.ts:15088`) and after them in the deferred arm (`:9911`). The scala store
nevertheless holds 0 refusal tags, so **verify this by dry run, not by reading** (step 5). If the
dry run shows re-binding still occurring, add one final call at the end of `runPostProcessing`,
immediately after `applyFileClaimResolution(rawDb, projectId, _log)` (`:14974`):

```ts
const finalGate = applyP02BindingGates(rawDb as any, projectId)
```

This is safe to double-run: gate 1 is a pure `target_symbol_id IS NOT NULL` → `NULL` withdrawal and
the `tag()` expression is idempotent.

## 5. Dry run (read-only; what to expect)

```bash
# 1. the population the patch is about (expect 811 rows, 769 leaf-equal, 811 claimed, 0 tagged)
node -e '
const D=require("better-sqlite3");const db=new D(process.argv[1],{readonly:true});
console.log(db.prepare(`SELECT COUNT(*) n FROM brain_relationship WHERE target_symbol_id IS NOT NULL
  AND json_extract(COALESCE(metadata,"{}"),"$.isExternalTarget")=1
  AND (target_external LIKE "java.%" OR target_external LIKE "javax.%" OR target_external LIKE "sun.%")`).get());
' .tmp-small-langs/bb-data-scala/projects/c70a6c4b91636ace564d9a990764f85bf4aa5bc7/brain.db

# 2. re-run the oracle BEFORE the patch  -> ARM 3 ... 185 WRONGLY bound
npx tsx validation/second-lanes/scala/oracle-scala.ts <brain.db> <corpus-root>/bb_tests/repositories/scala3

# 3. re-index a SMALL slice (e.g. portal/tests/rewrites) — or a fresh bounded index — then re-run the
#    oracle. Expect ARM 3 wrong-bindings 0-5 (a few rows may bind through a corpus declaration the
#    oracle's C5 fixture rule allows), and ARM 1 (declared names still bind) UNCHANGED. If ARM 1
#    drops, the guard is too wide: it must not touch a row whose claim is absent.
```

**Do not** run `bb index` on the 3 GB store from this task; the dry run above is read-only and the
verifier in §6 is static.

## 6. Falsifier

`validation/second-lanes/scala/verify-arm3-control.ts` — 3 checks, exits 1 (RED) when the guard is
absent from either file (i.e. when the patch is reverted), and exits 0 only when the guard exists at
both named sites AND the analyzer still publishes the claim it depends on.
