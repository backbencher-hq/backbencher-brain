# C# — RECEIVER-TYPING DESIGN NOTE (scoped, NOT implemented)

**Status: DESIGN NOTE ONLY.** Nothing here is implemented. No schema change, no pass, no migration.
This document gives the numbers for a decision that the lead owns.

Store: `.tmp-csharp-lane/bb-head/projects/7353af29…/brain.db` (MEASURED, re-posted with arm 3)
Corpus: `.corpus2/newtonsoft`, commit `52fa3aef`, 951 `.cs` files
Backup taken before this round's work: `.tmp-csharp-lane/backup/pre-arm3.db`
Fleet index lock was HELD (`dart-post`) for this entire round — every number is read-only.

---

## 0. The measured row this note serves

| | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| **MEASURED** | 108,258 | 41,029 | 12,120 | 52,346 | **2,763** |

Of `by_design` 52,346, the single largest block is **`refused-r1-bare-leaf-unscoped` = 50,436**,
and **26,756 of those are `calls`** — the member-position population this note is about.

---

## 1. THE POPULATION — 26,756 rows, and what the row actually records

The C# analyzer stores `metadata.csharpCallExpression` on every one of them (**26,756 of 26,756 =
100.0%**), and it stores the receiver EXPRESSION but never its TYPE:

```
{"csharpCallExpression":"buffer.ToArray", ...}     receiver = `buffer`   type = UNKNOWN
{"csharpCallExpression":"Volatile.Read",  ...}     receiver = `Volatile` type = external type
```

Measured decomposition by receiver FORM:

| receiver form | rows | % of 26,756 |
|---|---:|---:|
| **static qualifier** — `Qualifier.Member` where `Qualifier` IS a project class | **5,582** | 20.9% |
| **variable / local receiver** — nothing in the store says its type | **20,567** | 76.9% |
| no qualifier at all (bare) | 607 | 2.3% |

---

## 2. THE SURPRISE — 2,545 rows need NO schema change at all

The static-qualifier class is decidable **today**. When the qualifier is a project class and that
class declares exactly one member of that name, the target is not a guess:

| test on the 5,582 static-qualifier rows | rows |
|---|---:|
| a member of that name EXISTS in the owning class | 5,405 |
| — but the class declares **>1** member of that name (overload ambiguity) | 2,860 |
| **strictly sound: EXACTLY ONE member in the owning class** | **2,545** |

**2,545 rows (9.5% of the member-position population, 2.35% of all 108,258 edges) are resolvable by
a rule the store can already evaluate** — `csharpCallExpression` prefix → project class → unique
member. No new column, no migration, no receiver typing.

This is a **PROJECTION**: the rule was evaluated against the live store, but no resolver change has
been written or run. It is stated separately from the MEASURED row above and must not be added to it.

Why the other 2,860 static rows are NOT claimable at this precision: C# overloads share a name, so
`Assert.AreEqual` may be one of several `AreEqual` members. Picking one is exactly the
fabricated-identity failure this campaign rejects. Resolving them needs argument-count/type matching,
which is a different (larger) piece of work than a receiver-type column.

---

## 3. THE 20,567 VARIABLE RECEIVERS — the actual wall

These are `x.Trim()`, `list.Count`, `writer.WriteValue(...)` where `x` is a LOCAL. Three facts
measured from the store decide the cost:

**(a) The indexer deliberately does not emit locals as symbols.** Test: for the 20,567 variable-
receiver rows, how many have a qualifier matching ANY symbol in the same file?

| test | rows |
|---|---:|
| qualifier declared as a symbol in the SAME file | **336** (1.6%) |
| qualifier declared nowhere the store can see | **20,231** (98.4%) |

So the store cannot answer "what type is `x`" for 98.4% of them, because the declaration the answer
would come from is not a symbol at all.

**(b) `brain_relationship` has NO receiver-type column.** Measured schema:

```
id project_id source_symbol_id target_symbol_id source_external target_external
relationship_type confidence context line_number is_cross_language bridge_mechanism
is_cross_file metadata time_created time_updated
```

**(c) No analyzer emits a receiver type into metadata either.** Measured key presence on C#
member-position rows: `$.receiverType` present on **0**, `$.receiver` present on **0**.

---

## 4. WHAT POPULATING A RECEIVER TYPE WOULD COST

| element | cost | evidence |
|---|---|---|
| **Schema** | 1 nullable TEXT column on `brain_relationship` + a migration for every existing store | no such column exists today (schema printed above) |
| **C# analyzer work** | a type-inference pass for LOCALS — the declaration site is frequently not a symbol, so this is real inference (assignment walking, `var` resolution, parameter types, generics), not a lookup | 19,231/20,567 receivers have no same-file symbol |
| **Store growth** | one type name per member-position row | at C# scale ~20.5k rows/store; the fleet stores are 1.7M-edge scale |
| **Yield** | **≤ 20,567 rows in C#, and only those the inference gets RIGHT** — a wrong receiver type silently produces a wrong target, which is worse than the current NULL | the 2,545 static rows are available WITHOUT any of this |

The honest read: the schema column is the cheap part. The **type-inference pass is the whole cost**,
and it buys a class whose precision this campaign cannot verify from source alone — unlike the
external arms, there is no "is the name on the row's line" check that validates a receiver type.

---

## 5. THE SAME WALL IN FOUR LANGUAGES — measured, this is ONE decision

| language | store | receiver-typed refusal | rows |
|---|---|---|---:|
| javascript | `.tmp-js-lane` | `withdrawn-unproven-receiver` | **93,321** |
| typescript | `.tmp-ts-lane` | `withdrawn-unproven-receiver` | **13,963** |
| csharp | `.tmp-csharp-lane` | r1-withdrawn `calls` (member position) | **26,756** |
| java | `.tmp-java-lane` | `refused-java-static-receiver-overloads` | **5,845** |
| java | `.tmp-java-lane` | `refused-java-keyword-receiver` | **1,681** |
| go | `.tmp-go-lane` | `refused-unvalidated-qualifier` | **3,542** |

These policy names are the same underlying question asked six ways, and they are **not** disjoint
populations across languages (each is scoped to its own store). The point for the decision: the
largest single receiver-typed population in the fleet is **JavaScript at 93,321**, not C#.

**What is genuinely cheap and portable:** the *static-qualifier* rule in §2. Java's
`refused-java-static-receiver-overloads` name suggests that lane has already reached the same
conclusion — a static qualifier is decidable, an overload set is not. A shared helper
(`qualifierIsProjectClass + unique member`) would serve C#, Java and TypeScript without any schema
change.

**What is expensive and shared:** actual local type inference. If that is ever built it should be
built ONCE, at parse time, as an optional metadata key (not a column), so stores that do not want the
cost are unaffected.

---

## 6. RECOMMENDATION (the lead decides; nothing built)

1. **Take the 2,545 static-qualifier rows in C# now** as a small resolver pass, precision-first
   (unique member only). PROJECTED, not measured: it would move resolved 41,029 → ~43,574 and GAP
   unchanged (these rows are currently by_design, so this IS a resolution win, unlike arm 3).
2. **Do NOT schema-change for receiver types** on current evidence. The column is cheap; the
   inference pass is not, its precision is unverifiable from source, and the largest affected
   population is JavaScript (93,321), where the same inference would be needed anyway.
3. **If the decision is to build inference, scope it as one cross-language item**, keyed in
   `metadata.receiverType` first (no migration), and re-measure before promoting it to a column.

## 7. WHAT THIS NOTE DOES NOT CLAIM

- It does not claim any of the 5,405 or 2,545 rows as resolved. They are PROJECTED.
- It does not claim the 20,567 variable-receiver rows are unresolvable in principle — only that the
  store cannot decide them today and the declaration they depend on is usually not a symbol.
- The four-language table is per-store policy counts, not a deduplicated fleet total.
