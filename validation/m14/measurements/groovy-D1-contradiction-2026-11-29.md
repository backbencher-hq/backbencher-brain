# D1 — THE CONTRADICTION, TRACED TO ITS CAUSE

Date: 2026-11-29 · Lane: groovy · Status: **resolved — the `types` channel is TRUE, the `causeRulings` channel is FALSE.**

## The contradiction, restated

`validation/m14/instruments/groovy/incoming-declaration.json` publishes, over the SAME 5,863 edges:

| channel | claim |
|---|---|
| `types.overrides` | edges 5863 **resolved 5863**, ambiguous 0, otherUnresolved 0, unclassed 0 |
| `causeRulings["overrides:"]` | count **5863**, class = "the target names no declaration in the PROJECT scope" |

Both cannot be true. The writer (`script/m14/groovy-declaration-writer.ts:73`) checks only the five
buckets, so the ruling channel is never reconciled against the table.

## The verdict: `types.overrides` is TRUE

Command (the gate, whole-population entry, 300-file stride probe first):

```
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
  bun script/m14/incoming-gate.ts groovy groovy,gvy,gradle 300
```

Output, `validation/m14/measurements/groovy-probe-300.txt:36`:

```
overrides     197      197      0         0          0          0           0       0       0   ... resolved share 100%
```

`overrides` resolves **197 of 197** on a live run. It is the ONLY type at 100%, and it stays at 100%
across file counts. The `types` block's 5,863/5,863 is therefore the shape the gate actually produces;
the ruling is the false channel.

### Why `overrides` resolves 100%, and why that is not a success story

`resolveOverrides` emits `target: localEdgeName(targetFqn)` — the **bare member leaf**
(`src/ast/real-groovy-analyzer.ts` around the `relationships.push` in `resolveOverrides`, spy on
`localEdgeName`). The overriding method's OWN symbol carries that same leaf. So every `overrides`
target resolves to *a declaration named `speak` in the project* — and, in the corpus, almost always to
the **overriding method itself** rather than to the declaring parent the edge claims.

⇒ **This is not resolution of the edge's meaning; it is resolution of a name that is guaranteed to
exist because the edge's own source symbol carries it.** The gate says exactly this in its own header
("It does NOT mean the analyzer is correct. Edges can resolve to the WRONG declaration"), and the
`overrides` 100% is the purest instance of it in this lane: a self-referential pick.

⇒ **Consequence for the contract:** `overrides` must not be reported as evidence that the lane is
doing well. It is 1/14 types at 100% for a structural reason, and the `causeRulings` entry that
contradicted it was the *closer* of the two to naming a real problem (the parent is not named), while
the `types` row is correct about what the gate measured.

## The cause of the false channel, and it is a defect in the INSTRUMENT

`causeRulings` is built by `script/m14/groovy-declaration-writer.ts:96-` from
`arm.walls.classes` of `validation/m14/measurements/groovy-arm-closure-2026-10-22.json`, which is
built by `script/m14/groovy-arm-merge.ts` from the gate's `EDGES A MARKER SET EXPLAINS` table.

**The chain is broken in three places:**

### D1a — the merge's parser can never match a row

`groovy-arm-merge.ts:94` requires the marker row to begin with a **type token**:

```ts
const m = /^(\S+)\s+(.+?)\s{2,}(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*$/.exec(t)
const type = m[1]
if (!TYPES.includes(type)) continue
```

The gate's printer (`incoming-gate.ts:3917-3929`, `show()`) emits
`w(m.sig, …) + resolved + amb + unres + extClaim + binding + cause` — **the signature FIRST and the
type nowhere**. The header at `:3912` still declares a `type` column; the body does not carry one.

Measured: of **164 non-resolved marker rows in a 300-file run, 0 match the merge's regex.** The 10
"matches" a naive scan finds are TABLE 1's own rows, leaked past a table boundary.

⇒ **`walls.classes` is ALWAYS `[]`.** Every regenerated closure has no walls, so a regenerated
instrument has **no causeRulings at all** — which is a *different* lie, not a fixed one.

### D1b — the closure file the writer reads was NEVER COMMITTED

```
git ls-tree -r HEAD --name-only | grep 'measurements/groovy'
```
⇒ `validation/m14/measurements/groovy-grammar-nodes.json` **only**.

`groovy-declaration-writer.ts` refuses to run without
`validation/m14/measurements/groovy-arm-closure-2026-10-22.json`, which is not in HEAD, not in history,
and not on disk:

```
$ bun script/m14/groovy-declaration-writer.ts
REFUSED — validation/m14/measurements/groovy-arm-closure-2026-10-22.json does not exist.
```

⇒ **The committed instrument is unregenerable from the repository.** It is an artifact with no
producer that can run. That is the root cause: nobody could regenerate it, so nobody noticed the
ruling channel had drifted.

### D1c — the writer cannot run at all

`groovy-declaration-writer.ts:30`:

```ts
const ROOT = resolve(import.meta.dir, "../..")
```

`import.meta.dir` is a **bun-only** property. Under the `npx tsx` / `node` entry the file's own
shebang does not select, it is `undefined`, and `resolve(undefined, "../..")` throws:

```
TypeError [ERR_INVALID_ARG_TYPE]: The "paths[0]" argument must be of type string. Received undefined
```

⇒ even with the measurement present, the writer is unreachable from the entry point a reader would use.
This is a one-line fix but it is *why* the drift went unseen.

## What the 5,863 number actually is

The `overrides` edges at the instrument's population (8,102 files) were 5,863. At 300 files they are
197. The 5,863/5,863 pair is the *same* number in both channels because both were written from the
same merged measurement on the same day — and then the ruling text was applied to it by a loop that
keyed on `w.unres > 0` over a wall list whose every entry carried `unres` from a *different* type's
marker set (because the parser's `m[1]` was, where it matched at all, a signature key and not a type).
The `overrides` count of 5,863 is therefore **the type's edge count, reused as an unresolved count.**

## The fix (Phase 1, one commit)

1. `incoming-gate.ts` printer: print the `type` column the header declares. **LEAD'S FILE** — requested.
2. `groovy-arm-merge.ts`: parse the type from the table's own group, and refuse (`exit 4`) if the walls
   table is non-empty in the gate's output but parses to zero classes — a parser that matches nothing
   must not produce a confident empty.
3. `groovy-declaration-writer.ts`: reconcile the two channels — every `causeRulings` count must be a
   **subset of that type's `ambiguous + otherUnresolved`**, and every ruling's type must appear in
   `types`. Refuse to write otherwise. Also fix `import.meta.dir` fallback.
4. Re-measure the whole population and write BOTH channels from ONE measurement, so they cannot drift.

## Falsifier

Re-run, then: for every `k` in `causeRulings`, `count(k) ≤ types[type(k)].ambiguous +
types[type(k)].otherUnresolved` AND `type(k)` exists in `types`. The instrument as committed violates
the first clause by exactly 5,863 on `overrides` (0 residual available, 5,863 claimed).
