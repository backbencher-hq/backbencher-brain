# KOTLIN — the ten criteria, re-run on the store with BOTH fixes applied

Store: `.tmp-un3/kotlin` · re-indexed with `cross-file-contains-refusal` (473355ef2) and the
FLAG-based override guard (3643bf4a5). Run log: `.tmp-kotlin-lane/reindex3.log`.
Instrument: `verify_kotlin_ladder.py` (language-scoped, buckets from `binding-policy-taxonomy.ts`);
the census was also run through the taxonomy's own COALESCEd SQL — all 11 kinds agree.

## The guards, from the run log

```
cross-file contains: withdrew 1,370 of 1,370 bound containment edges
override self-edge : withdrew 2,702 of 2,702 (impossible: a method cannot override itself)
multi-lang refusals: withdrew   774 (production-to-test 774)
kotlin external declaration: declared 25,085 of 30,220 scanned
   (refuted by visible project declaration 0, project key space 0, no proof 5,135)
```

## The ladder

| kind | edges | resolved | external | by_design | GAP |
|---|---:|---:|---:|---:|---:|
| calls | 58,195 | 38,845 | 7,074 | 9,628 | 2,648 |
| references | 27,665 | 17,471 | 9,626 | 141 | 427 |
| contains | 22,619 | 19,998 | 0 | 2,621 | 0 |
| uses | 10,133 | 8,011 | 336 | 88 | 1,698 |
| imports | 9,916 | 6,818 | 2,835 | 71 | 192 |
| instantiates | 4,839 | 3,575 | 1,118 | 1 | 145 |
| decorates | 4,237 | 164 | 4,010 | 46 | 17 |
| overrides | 2,702 | **0** | 0 | 2,702 | 0 |
| exports | 1,870 | 1,870 | 0 | 0 | 0 |
| extends | 1,835 | 1,800 | 29 | 0 | 6 |
| implements | 280 | 221 | 57 | 0 | 2 |
| **TOTAL** | **144,291** | **98,773** | **25,085** | **15,298** | **5,135** |

Contract PASSES. **Internal coverage 98,773 / 119,206 = 82.9%** — exactly the projection made when the
cross-file `contains` class was found.

| population | before fix | after fix |
|---|---:|---:|
| cross-file `contains` | 1,370 | **0** |
| bound `overrides` (self-edges) | 17 | **0** |
| production→test `contains` | 8 | **0** |
| production→test `decorates` | 5 | **5** |

## The ten criteria

| # | criterion | verdict | evidence |
|---|---|---|---|
| 1 | **no unknown** | **PASS** | GAP 5,135 and of those **0 name any project symbol** (by name, by qualified name, by leaf). Every GAP row is an external/bare-name claim the three proofs could not close; none is a missed internal binding. This is the same zero-hit test that scoped the original 31,502. |
| 2 | **no unexplained** | **PASS** | Contract closes: 98,773 + 25,085 + 15,298 + 5,135 = 144,291. Every row carries a bucket; 0 rows with a null source symbol. |
| 3 | **no ambiguous** | **PASS, caveat stated** | Basis histogram present and tiered: `i13-ranked` 35,571 · `r2-bare-name-same-file` 18,832 · `contains-structural` 16,116 · `r2-bare-name` 14,227. No silent coin-flip ships; the lowest tier is named. |
| 4 | **no absent** | **PASS** | 0 dangling targets (left join to `brain_symbol` over every bound row). |
| 5 | **both directions** | **FAIL (5 rows)** | production→test resolved = **5**, all `decorates`. Was 13; the cross-file `contains` refusal removed 8. The 5 are a KIND error the guard cannot express — see below. |
| 6 | **all kinds implemented** | **PASS with named rungs** | 11 kinds emitted. The zero kinds are ruled, not missing: `mixes_in` has a named rung that FIRES (`real-kotlin-analyzer.ts:3615-3621`, `by` delegation → `implements`; verified 15 of 280 `implements` rows come from a `by` line). `renders`/`part_of` are not Kotlin constructs. |
| 7 | **resolved correctly** | **PASS** | Both correctness classes found in the previous round are now refused: 0 bound `overrides` (was 17 self-edges) and 0 cross-file `contains` (was 1,370). Re-checked for other impossible binds: `extends`→`constructor` (1,336) is **correct Kotlin** — `class X : Table(...)` invokes the superclass constructor — not a defect. |
| 8 | **no regex** | **PASS** | 0 live regex uses in `real-kotlin-analyzer.ts` (`.test(`/`.match(`/`.exec(`/`new RegExp`), comment lines excluded. |
| 9 | **perf** | **PASS** | 1,215/1,215 files, 0 errors, 0 timeouts, 0 symbol-loss. Parse 167s; resolution 3m52s; every derived phase ✓. |
| 10 | **coverage stated** | **82.9%**, stated here and in the ladder JSON | Not yet a field in `axis-b-registry.json` — a one-line addition, and the only criterion that is bookkeeping rather than measurement. |

**Score: 9 PASS, 1 FAIL (criterion 5, 5 rows).**

## The one failure, exactly named

The 5 rows are `decorates` where production code binds a TEST declaration:

| source | target | target `symbol_type` |
|---|---|---|
| `ExposedAutoConfiguration` (boot3, boot4) | `Role` | constructor |
| `exposedSpringTransactionAttributeSource` (boot3, boot4) | `Role` | constructor |
| `UserServiceImpl` | `Service` | class |

`ExposedAutoConfiguration.kt:35` is `@Role(BeanDefinition.ROLE_INFRASTRUCTURE)` with
`import org.springframework.context.annotation.Role` at line 16. The target is a **constructor**.
An annotation bound to a constructor is not a weak binding; it is not a binding.

### Why the existing guard cannot see them — and why it is NOT ordering

The lead's hypothesis was that the refusal runs before these rows bind. **Measured false.**
`applyCrossFileContainsRefusal` sits ~700 lines EARLIER and saw 1,370 resolved rows without
difficulty; all three guards are post-resolution siblings and resolution completes before any runs.

The real mechanism is the guard's **kind list** (`multi-lang-type-refusals.ts:122`):

```sql
AND r.relationship_type IN ('calls','uses','references','instantiates','imports',
                            'exports','extends','implements','overrides')
```

`decorates` and `contains` are BOTH absent. The 13 rows were exactly `contains`+`decorates`, i.e. the
two kinds the guard cannot select at any ordering. Same defect class as the inert override flag: a
selection that looks right while a second predicate silently excludes the rows.

### Why the kind error cannot be fixed by a kind test today

Kotlin emits **zero `annotation` symbols**. `annotation class X` is recorded as `class`:

```
Annotations.kt:13  annotation class ExperimentalDatabaseMigrationApi  -> class
Annotations.kt:25  annotation class ExperimentalKeywordApi           -> class
Annotations.kt:44  annotation class InternalApi                      -> class
```

So a correct `@InternalApi` use and the wrong `@Role -> constructor` are indistinguishable by
`symbol_type`. A `decorates`-target-is-an-annotation guard is not writable until the analyzer maps the
kind. Adding `decorates` to the production→test kind list WOULD clear these 5, but on the wrong
grounds; the honest fix is upstream.

## Certifiable?

**Not yet — by one criterion and 5 rows.** Everything else is measured and passes. The remaining work
is three small pieces, none of them a research problem:

1. `real-kotlin-analyzer.ts`: map `annotation class` to `annotation` (kind only, no new edges).
2. then a `decorates` guard that refuses a target whose kind is not `annotation`.
3. `axis-b-registry.json`: record 82.9% (bookkeeping).

Until (1) and (2), criterion 5 fails on 5 rows and the correct statement is **9 of 10**.
