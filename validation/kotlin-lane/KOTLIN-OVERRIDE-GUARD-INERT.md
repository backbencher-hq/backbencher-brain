# The same-line disjunct is CORRECT IN PRINCIPLE but INERT AS WIRED — 0 of 15 withdrawn

Tested the lead's fix (`override-self-edge-refusal.ts`, commit d52b4c1d4) against the live store on a
copy. The disjunct is added to the **WHERE clause** but the row is then filtered out by a
**CASE expression that still tests only the ID**, so nothing is withdrawn.

## Measured — the loop skips what the WHERE selected

`npx tsx` on a copy of the live store, calling the shipped function:

```
bound before: 17   bound after: 17
result: {"withdrawn":0,"scanned":15,"crossSymbol":15,"alreadyRefused":0}
```

15 rows were **selected** (the new disjunct works), all 15 were then counted `crossSymbol` and
**skipped**, and 0 withdrew. The store is unchanged.

## The two lines that disagree

```ts
// selection: WHERE accepts ID self-edge OR the same-line case
AND (r.source_symbol_id = r.target_symbol_id${sameLineClause})

// but the flag the loop gates on tests ONLY the ID:
CASE WHEN r.source_symbol_id = r.target_symbol_id THEN 1 ELSE 0 END AS selfEdge
...
for (const r of rows) {
  if (!r.selfEdge) { out.crossSymbol++; continue }    // <-- every same-line row lands here
```

A row the WHERE clause admitted for the same-line reason has `selfEdge = 0`, so the one guard that
decides whether to unbind rejects it. The disjunct needs to move into the `selfEdge` CASE:

```ts
CASE WHEN r.source_symbol_id = r.target_symbol_id
       OR (r.line_number IS NOT NULL AND ts.line_start = r.line_number)
     THEN 1 ELSE 0 END AS selfEdge
```

## Proof the corrected predicate does the job

Applied to a copy, with the same-line condition folded into the flag:

```
selected 15, withdrawn 15, still-bound 2
```

## The 2 survivors are a SECOND defect, and the owner test catches both

The 2 rows whose target is not on their own line still bind a **member of their own class**:

| source | target | target kind | target owner |
|---|---|---|---|
| `InsertStatement` (ctor) | `arguments:109` | property | `InsertStatement` — the row's own class |
| `MergeSelectStatement` (ctor) | `arguments:95` | property | `MergeStatement.Clause` — the row's own class |

Source proof (`InsertStatement.kt`):

```
109:    open var arguments: List<List<Pair<Column<*>, Any?>>>? = null
115:    override fun arguments(): List<Iterable<Pair<IColumnType<*>, Any?>>> {
```

An `override fun` bound to a `property` is also the wrong SYMBOL KIND, so these two are wrong twice.

**A third disjunct stated at class level covers both and subsumes the line test:**

```
owner(source) = owner(target)
```

because a member can no more override a sibling of its own owner than it can override itself.
Measured on the 17 rows:

| disjunct | rows matched |
|---|---:|
| `source_symbol_id = target_symbol_id` (current) | 0 |
| `line_number = ts.line_start` (the lead's fix) | 15 |
| **`owner(source) = owner(target)`** | **15** |
| union of the three | **16** |
| survivors under the union | **1** |

The one survivor is `MergeSelectStatement.arguments` → `MergeStatement.Clause.arguments`: its source
is a constructor whose `qualified_name` nests one level deeper than the target's owner, so a pure
string-prefix owner comparison misses it. It is a genuine override of `Statement.arguments` and
should end up bound to `statements/Statement.kt:25`, not to a `Clause` property.

## Recommendation

1. Move the same-line disjunct from the WHERE clause into the `selfEdge` CASE. Without that, the fix
   is inert and the store still holds 15 self-binds.
2. Add the owner disjunct, which catches the 2 the line test cannot.
3. Re-run and then measure: expected `overrides` = 1 bound (or 0), GAP 16 (or 17) — and then decide
   whether the remaining row should bind to the ancestor or be refused.

**Do not certify `overrides` until the store is re-measured after a fix that actually withdraws.**
The counts in the previous report (GAP 0, resolved 17) describe a store in which 15 edges assert
self-override.
