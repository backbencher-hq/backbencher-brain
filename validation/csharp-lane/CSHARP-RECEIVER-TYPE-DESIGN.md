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

---

# ROUND 4 — THE 2,545 BECAME 2,460 MEASURED (and the projection was 85 too optimistic)

**Implemented, re-posted, MEASURED.** The rebind pass ships as
`src/ast/csharp-static-qualifier-rebind.ts`, wired in `parallel-indexer.ts` immediately after the
r1 namespace-reachability pass.

## The projection was wrong, in the safe direction

| | rows |
|---|---:|
| design-note PROJECTION (qualifier has ≥1 class, member count 1 across all of them) | 2,545 |
| **MEASURED (qualifier names EXACTLY ONE class, then exactly one member)** | **2,460** |

The 85-row gap is one guard I had not separated in the note: 15 of the 74 distinct qualifier names
map to **more than one** project class, and my note's count collapsed them. This round splits the
guard in two — (a) qualifier → exactly one class, then (b) exactly one member in that class — which
is what the note's own recommendation asked for.

## The measured funnel on the live store

| guard | rows in | rows out |
|---|---:|---:|
| withdrawn `calls` rows scanned | — | 26,756 |
| (a) qualifier does not name a project class → variable receiver, NOT touched | 26,756 | 21,225 |
| (a) qualifier names >1 project class → ambiguous | 4,911 | 620 |
| (b) class declares >1 member of that name → overloaded | 4,911→ | 2,358 |
| (b) class declares no such member | — | 85 |
| (c) calling file declares the qualifier's name → shadowed | — | 8 |
| **REBOUND** | | **2,460** |

## MEASURED — the store after re-post

| | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| before this round | 108,258 | 41,029 | 12,120 | 52,346 | 2,763 |
| **after (MEASURED)** | **108,258** | **43,489** | 12,120 | **49,886** | **2,763** |
| Δ | 0 | **+2,460** | 0 | **−2,460** | **0** |

**RAW 37.90% → 40.17%. NET (resolved + external) 49.09% → 51.37%.**

**The rebind assertion passes both ways** — this is the check the brief demanded:
`Δresolved == rebound` exactly (+2,460), `Δby_design == −2,460`, `ΔGAP == 0`. A relabel would have
moved by_design without moving resolved; this one moved resolved, and the GAP did not change because
every rebound row was already in by_design, not in the gap.

## Falsification — three arms, on the live store

| test | result |
|---|---|
| full call expression ON the row's own line | **2,460 / 2,460 = 100.00%**, 0 off-line |
| target's OWNER is the qualifier class | **2,460 correct, 0 wrong** |
| PLANTED wrong target (expression repointed to a class that does not declare the member) | row stays **UNBOUND**; rebound falls 2,460 → 2,459 |

All 11 derived phases printed `✓`, run exit 0, `PRAGMA quick_check` = **ok**.

## Java does NOT port — measured, 0 rows

Task asked to report, not edit. On `.tmp-java-lane/bb-ship` (Guava):

| test | rows |
|---|---:|
| `refused-java-static-receiver-overloads` rows with a `javaCallExpression` | 5,845 |
| — qualifier names a **unique** project class | **0** |
| — qualifier names a class declared **more than once** | 5,837 |

Java's top qualifiers are Guava names that the corpus itself declares several times — `ImmutableList`
alone exists as **3** separate classes (`TypeToken` 560, `ImmutableList` 320, `ImmutableMap` 299).
The discriminator that carries C# resolves nothing on that store. The lane's file was not touched.

## An instrument defect found before the store was — again

The first version of the pass rebound **0** rows while its internal maps were correctly sized
(classes 1,453, member keys 12,966). An identical Python reproduction of the same logic returned
2,468, which located it: a **NUL byte** had been written into the key-separator template literal, so
every `Map.get` missed. The separator is now `\u0001` and the source is pure ASCII.

## What remains fenced off, unchanged

- **20,231 variable receivers (98.4% of 20,567)** — no same-file symbol for the qualifier; the store
  cannot say what type the receiver is. Schema decision, not a lane fix.
- **2,358 overloaded static members** — need argument matching, a larger item.
- **620 ambiguous qualifiers** — more than one project class of that name.

---

# ROUND 5 — THE 2,358 OVERLOADED ROWS: the store does NOT carry arity

**STOPPED AT THE INSTRUCTION.** The brief said: *"Measure how many of the 2,358 have an arity that
selects exactly one overload. If the store does not carry arity, say so and stop — do not infer it."*
The store does not carry arity. Nothing was implemented and no store was written this round.

## The measurement that settles it

Every metadata key present on ALL C# `calls` rows (`json_each` over the whole population):

```
bindingBasis  bindingPolicy  criticality  csharpCallExpression  evidenceClass  frequency
inferredAt  inputVersions  isConstructorInitializer  isTestCode  layerFlow  pattern
reasonCode  recursive  refusedTarget  role  staticQualifierProof
```

**No arity key of any spelling.** Tested explicitly, each returning 0 rows:

| key probed | rows carrying it |
|---|---:|
| `argumentCount` | 0 |
| `argCount` | 0 |
| `arity` | 0 |
| `parameterCount` | 0 |
| `args` | 0 |
| `argumentTypes` | 0 |
| `callArguments` | 0 |

`csharpCallExpression` holds only the **callee path** (`JsonConvert.DeserializeObject`), not the
argument list. So arity is not in the row, and recovering it means re-reading corpus source.

## What I measured anyway, to size the opportunity (PROJECTED, not claimed)

Reported because the lead asked for the number, and explicitly NOT as a result — no pass was
written, no row was rebound.

Arity IS recoverable from the corpus source line the row cites, by balanced-paren parsing:

| | rows | % of 2,358 |
|---|---:|---:|
| arity recovered from the cited source line | 1,978 | 83.88% |
| not recoverable on that line (multi-line call, wrap) | 380 | 16.12% |

Of the 2,358 overloaded rows, applying exact-arity match against each overload's stored
`parameters` JSON:

| outcome | rows | % of 2,358 |
|---|---:|---:|
| **arity selects exactly ONE overload** | **677** | **28.71%** |
| arity matches MORE than one overload (same arity, differ by type) | 1,300 | 55.13% |
| arity matches no overload | 1 | 0.04% |
| arity not recoverable | 380 | 16.12% |

A stricter rule (`required <= arity <= total`, honouring optional parameters) selects **the same 677
rows, the same targets** — the two rules agree completely.

**Why 1,300 rows stay ambiguous: 64.2% of the 570 overload groups contain same-arity duplicates**
that differ only by parameter TYPE (`('JsonConvert','SerializeObject') [1,2,2,3,2,3,3,4]`). Arity
cannot separate those; only argument types can, and the store carries `argumentTypes` on 0 rows.

## What this means for the decision

- **677 rows (0.63% of 108,258 edges) are reachable** — but only by READING CORPUS SOURCE at resolve
  time, which is a different instrument class from every other arm in this lane (all of which read
  the store alone). That is a design change, not an extension, so I did not make it unilaterally.
- **The honest alternative is one metadata key**: if the C# analyzer wrote `argumentCount` when it
  already computes the call expression, all 2,358 become decidable from the store with the rule
  already proven above, and the 1,300 same-arity rows stay correctly ambiguous. That is a 1-line
  analyzer change plus a re-index — the lead's call, not mine.

## Task 2 — the row re-verified on the current instrument

| | edges | resolved | external | by_design | GAP | sum of four |
|---|---:|---:|---:|---:|---:|---:|
| **MEASURED** | **108,258** | **43,489** | 12,120 | 49,886 | 2,763 | **108,258 (residual 0)** |

RAW **40.17%**, NET **51.37%**. The contract closes exactly on the RAW/NET + file-level instrument.
File-level rows still counted: 6,427 (symbol-source 101,831 + file-level 6,427 = 108,258).
