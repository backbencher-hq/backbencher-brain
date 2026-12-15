# C# R14 — the post did not run (lock live), and what `receiverType` would actually cost

**THE POST DID NOT RUN.** The lead cleared the fleet lock at 00:52; **a live lane took it
immediately** — `index-lock.sh status` = `HELD by 'go-post' since 2026-12-15 00:52:12` for the whole
round. This is not a stale lock: `.tmp-go-whole/.../brain.db` mtime advanced continuously while I
watched (01:03:16 → 01:03:59 → 01:17:57), i.e. it was writing during every check. Breaking it would
have corrupted a real re-index. `with-index-lock.sh` correctly refused.

So the **677 acceptance is still PROJECTED** — it is probe-measured, not store-measured, and must not
enter the fleet table yet.

---

## 1. WHAT THE ANALYZER RECORDS AT EMISSION — the answer is "not one line"

The lead asked whether a `receiverType` on the call row is a one-line change at emission, the way go's
`typeExpression` fix worked. **It is not.** Measured in `src/ast/real-csharp-analyzer.ts`:

`buildCSharpCallExpression` (line 4746) **already isolates the receiver NODE**:

```ts
if (func.type === "member_access_expression") {
  const nameNode = func.childForFieldName("name")
  const exprNode = func.childForFieldName("expression")   // <- the receiver EXPRESSION
  if (exprNode) return `${this.cleanTypeName(exprNode.text)}.${leaf}`
}
```

So the analyzer has `buffer` in `buffer.ToArray` — the **expression text**, not the type. What it needs
to emit `receiverType` is a map from identifier → declared type.

**That map exists, but only for CLASS MEMBERS.** `collectMemberTypes` (line 3202) walks
`field_declaration` and `property_declaration` **only**:

```ts
if (t === "field_declaration" || t === "property_declaration") { ... }
```

**`local_declaration_statement` is not in that branch.** So for `var x = …; x.Trim()` the analyzer has
no type for `x` — which is exactly the 1,096-row class. Adding locals is not one line: it is a new
declaration kind, a scope-correctness question (a local in one block must not leak to a sibling), and
a `var`-inference path (`x = new Foo()` gives null for a naive declared-type read, which is why the
existing `resolveImplicitNewType` exists for members).

---

## 2. THE 1,096 CLASS, SPLIT BY WHAT WOULD ACTUALLY FIX IT

| class | rows | what it needs |
|---|---:|---|
| qualifier is lowercase-led — a genuine local/field (`generator`, `reader`, `manager`, `doc`) | **737** | `local_declaration` tracking + scope + `var` inference |
| qualifier is a **BCL static type** (`BitConverter`, `Nullable`, `char`, `Math`, `Convert`, …) | **84** | **no typing at all** — the name is a reserved framework type |
| remainder (mixed/`this`, other) | 275 | case-by-case |

### The 84 are provable TODAY, by a different argument

`Nullable.GetUnderlyingType` (23), `BitConverter.DoubleToInt64Bits` (8), `char.IsDigit` (8),
`Math.Abs` (7), `BitConverter.Int16BitsToHalf` (5), `char.IsUpper` (5), `Math.Truncate` (3) …

These name **framework static types that no project may declare** (a project cannot add members to
`System.Math`). The proof is the closed-vocabulary argument: a call whose qualifier is a BCL type name
in **static position**, in a project that declares no type by that name, has an external target.

Measured support for that claim: the store declares **no** project type named `BitConverter`,
`Nullable`, `Math`, `char`, `Convert`, or `Guid` (that is how they landed in this bucket — the bucket
is *defined* by "declared nowhere in the project").

**This is a 84-row PROJECTION, not a measurement.** No pass is written.

### A trap I found while splitting it — and it falsifies the naive rule

The neighbouring bucket (856 rows whose qualifier **does** match a project type name) contains the
qualifiers `value` (60 rows) and `type` (47 rows), plus `time`/`item`-style names.
**`value` is C#'s implicit setter parameter — it is ALWAYS a local**, and it collides with any project
property or type named `value`. So "the qualifier matches a project type name" is **not** proof the
qualifier IS a type. Any pass on that bucket would need a scope check, not a name lookup. Recorded
rather than shipped.

---

## 3. STATE OF THE ACCEPTANCE CRITERION

| | |
|---|---|
| **677 arity rebind — MEASURED ON PROBE** | resolved 677, Δresolved == 677 exactly |
| **677 arity rebind — STORE MEASURED** | **NOT RUN — lock live, would corrupt a real index** |
| store row now | 108,258 / 43,489 / 12,120 / 49,886 / GAP 2,763 (unchanged, mtime Dec 14 17:41) |

The exact command to run the moment the lock frees:

```
script/with-index-lock.sh csharp-arity env NODE_OPTIONS="--max-old-space-size=4096" \
  BB_DATA_DIR=$PWD/.tmp-csharp-lane/bb-head BB_EMBEDDING_DISABLED=1 \
  ./bin/bb index <corpus-root>/mcp/backbencher-brain/.corpus2/newtonsoft --post
```
Expect: `csharp overload arity rebind: resolved 677 of 2358` and
`Δresolved == 677`. If it differs, the difference is the finding.

PROJECTED row after the post (unchanged from R13, still unmeasured):
`108,258 / 44,166 / 12,555 / 48,774 / GAP 2,763`.
