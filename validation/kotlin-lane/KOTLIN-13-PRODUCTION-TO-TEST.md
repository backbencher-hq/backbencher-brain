# Why `multi-lang-type-refusals` cannot see the 5 `decorates` rows — and the hypothesis was wrong

Two questions from the lead: (1) does the production→test refusal run too late? (2) can the analyzer
even emit `decorates` to a non-attribute target?

## (1) ORDERING IS NOT THE CAUSE — tested, not assumed

The hypothesis was that the guard selects `target_symbol_id IS NOT NULL` and runs before `decorates`
rows bind. **Measured false.** All three guards are post-resolution siblings in the same block:

```
12455  applyCrossFileContainsRefusal      (withdrew 1,370 / 1,370)
13073  applyKotlinExternalDeclaration
13164  applyMultiLangTypeRefusals         (withdrew 774)
```

`applyCrossFileContainsRefusal` sits ~700 lines EARLIER than the type refusals and had no difficulty
seeing resolved rows (1,370 of them, all bound at that point). Resolution has completed before any of
these run: the phase log shows `[1/10] resolving cross-file relationships… elapsed 2m 33s` and the
guards print afterwards. Moving the call site would change nothing.

## THE ACTUAL MECHANISM: the guard's KIND LIST excludes `decorates`

`src/ast/multi-lang-type-refusals.ts:122`:

```sql
AND r.relationship_type IN ('calls','uses','references','instantiates','imports',
                            'exports','extends','implements','overrides')
```

| kind | in the guard's list |
|---|---|
| `calls` `uses` `references` `instantiates` `imports` `exports` `extends` `implements` `overrides` | yes |
| **`decorates`** | **NO** |
| **`contains`** | **NO** |

The 13 rows were exactly `contains` (8) and `decorates` (5) — **both kinds the guard cannot select**,
regardless of ordering. The 8 `contains` are now gone via the separate cross-file refusal; the 5
`decorates` have no guard at all.

This is the same class of defect as the inert override flag: a guard whose SELECTION looks right while
a second predicate — here the kind list — silently excludes the rows it was meant to protect. Worth
carrying to whichever lane next adds a kind.

## (2) THE 5 `decorates` ARE A KIND ERROR, NOT A LAYER ERROR

An attribute bound to a class is wrong before any question about files is asked.

| source | target | target `symbol_type` |
|---|---|---|
| `ExposedAutoConfiguration` | `Role` | **constructor** |
| `exposedSpringTransactionAttributeSource` | `Role` | **constructor** |
| `ExposedAutoConfiguration` (boot4) | `Role` | **constructor** |
| `exposedSpringTransactionAttributeSource` (boot4) | `Role` | **constructor** |
| `UserServiceImpl` | `Service` | **class** |

`@Role(...)` and `@Service` are attributes. Their targets are a constructor and a class. A
`constructor` target for an annotation use-site is not a weak binding — it is not a binding.

### And the store cannot express the difference: Kotlin emits ZERO `annotation` symbols

```
Kotlin symbol kinds in the store:
  method 7,565 · property 7,547 · type 1,755 · class 1,416 · function 1,180
  constructor 981 · enum_member 187 · interface 72 · enum 42
  annotation 0
```

`annotation class X` is recorded as **`class`**, verified against source:

```
exposed-core/.../core/Annotations.kt:13   annotation class ExperimentalDatabaseMigrationApi  -> class
exposed-core/.../core/Annotations.kt:25   annotation class ExperimentalKeywordApi           -> class
exposed-core/.../core/Annotations.kt:44   annotation class InternalApi                     -> class
```

So a correct `@InternalApi` use and the wrong `@Role -> constructor` are **indistinguishable by
`symbol_type`** in this store. Any kind-based guard over `decorates` is therefore impossible to write
correctly today — the fix is upstream, in the analyzer's kind mapping.

## What each fix would take

| fix | owner | shape |
|---|---|---|
| add `decorates` (+ `contains`) to the production→test kind list | lead (`multi-lang-type-refusals.ts`) | one-line kind list; but see the caveat below |
| emit `annotation` for `annotation class` | analyzer (`real-kotlin-analyzer.ts`) | kind mapping only; no new edges |
| refuse `decorates` whose target is not an `annotation` | needs the kind above first | impossible until the analyzer maps the kind |

**CAVEAT on the one-line kind fix.** Adding `decorates` to the production→test list would refuse these
5 — but on the wrong grounds, and it would also refuse the *correct* production→test annotation cases
if any exist (a production file annotating with a test-only annotation is the only real case, and it
is vanishingly rare). The kind error is the honest reason, so the kind list is a stopgap, not the fix.

## Post-fix state, measured

Re-indexed with both of the lead's fixes (log: `.tmp-kotlin-lane/reindex3.log`):

```
cross-file contains: withdrew 1,370 of 1,370 bound containment edges
override self-edge : withdrew 2,702 of 2,702
multi-lang refusals: withdrew 774 (production-to-test 774)
```

| population | before | after |
|---|---:|---:|
| cross-file `contains` | 1,370 | **0** |
| bound `overrides` (self-edges) | 17 | **0** |
| production→test `contains` | 8 | **0** |
| production→test `decorates` | 5 | **5** (no guard) |
