# KOTLIN `overrides` — the 17 unresolved rows are a REAL CELL, not a remainder

Question from the lead: `overrides` resolves 0 of 2,702, 2,685 carry the self-edge refusal. Are the
remaining 17 a real cell or just the residue?

**Answer: a real cell, with a named cause. They are genuine overrides that CANNOT bind because the
store dropped the declaration they override.**

## The split, measured

```
2,702 overrides rows (all unresolved)
  2,685  refused-override-self-edge   "an-override-edge-must-name-the-overridden-member-in-an-ancestor-and-this-row-named-its-own-declaration"
     16  (no policy)  reasonCode = first-supertype-guess
      1  (no policy)  reasonCode = in-file-verified
```

So 17 rows were never decided by any arm — they are not residue of the refusal, they are rows no
pass has claimed.

## What they are

Every one targets the same member: `arguments`. Their owners are the Exposed statement hierarchy:

```
AbstractQuery.kt:80                 constructor AbstractQuery   -> arguments   declaringType=Statement
BatchInsertStatement.kt:138         constructor                 -> arguments   declaringType=InsertStatement
InsertStatement.kt:115              constructor                 -> arguments   declaringType=UpdateBuilder
MergeStatement.kt:151               constructor MergeSelect...  -> arguments   declaringType=MergeStatement
JdbcConnectionImpl.kt:152           method executeInBatch       -> arguments   declaringType=Statement
JdbcTransactionCloseOrderTests.kt:57 constructor RecordingExecutable -> arguments  declaringType=Statement
... 17 total
```

These are correct Kotlin: `override fun arguments(): Iterable<Iterable<Pair<IColumnType<*>, Any?>>> = ...`
appears 15 times in the corpus and the parent declaration is
`exposed-core/.../statements/Statement.kt:25  abstract fun arguments(): ...`.

The ancestor chain is intact in the store — the `extends` rows reaching `Statement`,
`InsertStatement`, `UpdateStatement` and `BatchInsertStatement` are all resolved (8, 3, 1, 6 rows).
What is missing is the LEAF declaration.

## The cause — a whole-store symbol-name filter

`brain_symbol` holds **no symbol named `arguments`**, in any language:

```
symbols named 'arguments' in the kotlin store                       0
symbols named 'arguments' in the java / rust / python / ts / go /
  cpp stores                                                        0  (every one)
```

`arguments` is dropped at STORE TIME by `isIndexArtifactName`
(`src/ast/analysis-exclusions.ts:197`, and its SQL mirror at :263):

```js
if (/^(this|global|window|super|arguments|undefined|null)$/.test(name)) return true
```

That list is a set of **JavaScript** literals and globals. In Kotlin — and in Java, C#, Scala, Rust —
`arguments` is an ordinary identifier a class may declare. Measured over the whole Kotlin corpus:
**55 `abstract fun` declarations exist in source and 54 are recorded as symbols**. The single miss is
`Statement.arguments`. So the filter is not dropping "abstract functions"; it is dropping one name.

`arguments` is **not** a Kotlin keyword: the pinned grammar (`grammars/tree-sitter-kotlin/grammar.js`)
uses it only inside node names (`value_arguments`, `type_arguments`) and lists no such keyword.

## The code's own invitation

`analysis-exclusions.ts:158-163` documents this exact list as the **unmeasured remainder** and says so:

> "`global`/`window`/`arguments`/`undefined`/`null` have no lane measurement either way — they are JS
> literals and JS globals, and legal identifiers in languages this project parses, so **a lane that
> measures one is free to remove it the same way, with its count**."

This is that count:

| impact | rows |
|---|---:|
| `overrides` rows that become bindable | **17** |
| other unresolved Kotlin rows targeting `arguments` (`calls` 16, `contains` 20, `uses` 14) | 50 |
| declarations of `arguments` in the Kotlin corpus source | 27 |

## Why I did NOT change it in this round

`isIndexArtifactName` is shared by **every** lane — it is the store-time gate in
`parallel-indexer.ts:6971-6972`. Removing `arguments` from it would add a symbol to every language's
key space, and on a JavaScript corpus `arguments` genuinely IS an implicit binding that would then
shadow real resolutions. That is a fleet-wide decision with a JS-lane measurement attached, not a
Kotlin-lane one, so it is reported rather than taken unilaterally.

For Kotlin alone the 17 are a **named, bounded, understood** cell: a refused-by-omission class, not a
resolver defect. If the lead removes `arguments` from the list, these 17 bind with no other change
and the `overrides` column reaches 17/2,702.
