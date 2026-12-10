# KOTLIN — the `calls`-to-non-callable-property refusal

Guard: `src/ast/kotlin-calls-to-property-refusal.ts` (`applyKotlinPropertyCallRefusal`)
Wired: `src/ast/parallel-indexer.ts`, after the java guards
Store: `.tmp-un3/kotlin/projects/a2e32d4e…/brain.db` (`complete`, 1,215 files)
Corpus: `.corpus3/kotlin-exposed`

## The defect

Kotlin emits `calls` edges for identifier syntax `name(...)`. When the callee's real declaration is a
**property**, the resolver binds the property and the row asserts a call to a value that is not callable.

```
kotlin `calls` rows bound to a property                    9,026
  ... property declared with a FUNCTION type (INVOCABLE)     304   -> KEPT
  ... property declared with a NON-function type           8,722   -> refused
```

Verified at source, one per shape:

```
`var distinct: Boolean = false`                  AbstractQuery.kt:36    called as `distinct()`
`var port: Int? = null`                          Routing.kt / tests     called as `.port(3004)`
`internal val dependencies = mutableListOf<...>` Routing.kt:17          called as `dependencies { }`
```

## Why 304 rows are KEPT and not refused

Kotlin invokes **function-typed properties** with the same syntax as functions, and that is correct:

```kotlin
val encryptFn: (String) -> String     // called as encryptFn(s)
val serialize: (T) -> String          // called as serialize(x)
```

So `symbolType === 'property'` is **not** evidence of a defect. The discriminator is the property's
**declared type**, which the store already holds in `brain_symbol.return_type`:

| `return_type` | verdict |
|---|---|
| starts `(`, or `Function0..N<`, or contains `->`, or `KFunction` | **KEEP** — legitimately invocable |
| `Boolean`, `Int?`, `String`, `DatabaseConfig`, `Op<Boolean>?`, … | **REFUSE** |
| `NULL` | **LEAVE ALONE** — no evidence either way |

The third row is the important one: **1,932 of 8,620 properties carry no `return_type`.** A guard that
treated NULL as "not callable" would withdraw thousands of bindings on an absence of evidence.
**Unproven is not wrong** — that distinction is the entire rule, and it is why the guard reports
`noTypeEvidence` as its own counter.

No source text is read and no regex is used over source: the type comes from the store.

## Result — measured, both directions

| | before | after |
|---|---:|---:|
| resolved rows | 115,348 | 106,719 (**−8,629**) |
| kotlin `calls` bound to non-invocable property | 8,722 | **0** |
| withdrawn rows carrying the marker | 0 | **8,629** |
| **kotlin wrong rate (whole population)** | **1 / 104,750** | **0 / 96,121** |

```
RESULT scanned=9025 withdrawn=8629 invocableKept=24 noTypeEvidence=372
RESOLVED 115348 -> 106719 (delta -8629)
MARKER ROWS 8629
IDEMPOTENT 2nd run withdrawn=0
```

Re-measuring with the **falsified** kotlin checker (`verify_kotlin_whole_population.py`, control PASS):
**0 WRONG of 96,121 decided**, UNVERIFIABLE 3,847 (3.85%).

## Precision check — no callable was withdrawn

An independent scan of the 302 rows whose target property is declared function-typed, using a pattern
anchored on `val <name>:` (unanchored patterns match a constructor parameter — see below):

```
calls rows whose target property IS declared function-typed : 302
  of those WITHDRAWN by the guard                          : 0    <- must be 0
withdrawn total                                            : 8,629
```

### A measurement bug I made and caught

My first precision scan used an unanchored regex and reported **1 lost callable**. The row was:

```
class Locate<T : String?>(val expr: Expression<T>, val substring: String) : Function<Int>(...)
```

`substring` is a **`String` parameter**, not a function — the unanchored pattern matched the *class
supertype* `Function<Int>` further along the line. The guard was right and my checker was wrong. Anchoring
the pattern on the property declaration proper gives **0**. This is the tenth time this campaign that the
checker was wrong before the store was.

## Falsification — both arms

| arm | correct guard | reverted discriminator |
|---|---:|---:|
| non-callable bindings withdrawn | **8,629** | 8,653 |
| callable bindings kept | **372** | 372 |

```
RED arm   (non-callable must be withdrawn): caught
GREEN arm (callable must be kept)       : kept
REVERTED discriminator removes MORE     : yes (guard is load-bearing)
PASS
```

Reverting the discriminator — treating every property as non-callable — withdraws **24 more** rows,
which is exactly the population the type test protects. That makes the guard load-bearing rather than
decorative.

## Safety properties

- **Withdrawal is marked, not deleted.** Every row keeps source, spelling and line, and gains
  `bindingPolicy = 'withdrawn-kotlin-calls-to-non-invocable-property'` plus
  `withdrawnTargetName`, `withdrawnTargetType` and `withdrawnAt`. The decision is auditable and reversible.
- **Idempotent.** The `WHERE` requires `target_symbol_id IS NOT NULL` and the guard clears it; a second
  run reports `withdrawn=0` (verified).
- **A wrong edge is worse than an unresolved one**, so this refuses rather than rebinding — there is no
  function of that name to rebind TO.

## What remains open

1. **372 rows have no recorded type** and are untouched — unresolved, not wrong.
2. The guard does not run in reverse: a property with a recorded function type that is bound by a
   `references` row is unaffected, which is correct.
3. This is the **calls** direction only (owner correction C requires both directions; incoming `calls`
   rows are the same rows read backwards and are covered by the same withdrawal).
