# TYPE PARAMETERS AS SYMBOLS — the fix, and what it moved

Date: 2026-11-29 · Lane: groovy · Purely additive: a symbol published that was not published before.

## Why

`grep -c isTypeParameter src/ast/real-groovy-analyzer.ts` was **0**. The lane's `genericParameters`
reader collected type parameters as **TEXT only**, so every `references`/`calls` edge naming `T`/`E`/`K`/`V`
pointed at a declaration the store did not hold — with `references` at 91,012 unresolved in the merged
closure. Scala moved 3,963 of 4,019 (98.6%) with the same fix; java's precedent is
`real-java-analyzer.ts:6916`.

## The grammar was PROBED, not copied — and Groovy differs from swift

Swift's trap: `childForFieldName("name")` answered the **BOUND** (`Equatable`) instead of the variable,
with the field truthy, so a fallback behind `if (!nameNode)` never ran.

```
type_parameter "T"                       → child[0] type_identifier "T"
type_parameter "T extends Comparable"    → child[0] type_identifier "T"
                                           child[1] type_bound "extends Comparable"
childForFieldName("name")                → null
```

**Groovy has no such trap.** The variable is always `child[0]`, the bound is a `type_bound` **sibling** at
`child[1]`, and the name field is absent. Reading `child[0]` **structurally** is what excludes the bound —
there is no fallback to get wrong.

**The wildcard sink is structurally excluded, not text-tested.** Scala removed 230 fabricated rows whose
target was `?`. On this grammar a wildcard lives in `type_arguments` and **never** in `type_parameters`:

```
List<? extends Foo>       → type_arguments → wildcard   (NOT type_parameters)
class Holder<? extends Foo> → produces NO type_parameters at all
```

So `?` cannot reach the emitting path.

## Emission, verified against the probe cases

```
simple             -> T:type@Box
bounded            -> T:type@Box<:Comparable
multi              -> K:type@Pair, V:type@Pair<:Number
generic method     -> T:type@id
generic interface  -> T:type@Repo
wildcard only      -> (none)          ← correct
generic enum       -> (none)          ← GRAMMAR LIMITATION, see below
```

## TWO HONEST LIMITATIONS, both measured

1. **`enum E<T> { A }` DOES NOT PARSE on the pinned wasm** — `(ERROR (identifier) (type_parameters ...))`.
   Not a defect in this fix: the grammar cannot represent a generic enum. **0 generic enums exist in the
   corpus** (`grep -rlE "enum +[A-Za-z_]+<"` over all repos → 0 files), so this costs nothing measurable
   today. Recorded rather than papered over.
2. **`def <T> T id(T x)` MIS-PARSES as a `field_declaration`** with **0 ERROR nodes** and **no
   `type_parameters` at all** — so it silently becomes a field symbol and the generic path never sees it.
   The spelling that parses is `<T> T id(T x)` → `method_declaration type_parameters: …`, and that is
   what the method path is wired to. The fixture pins the spelling that works; the misparse is recorded
   in the analyzer's own comment so no reader assumes the `def` form is covered.

## The measurement — 300-file slice, the same slice as every other census this round

| type | edges | resolved | unresolved | delta |
| --- | --- | --- | --- | --- |
| contains | 1,928 | 1,928 | 0 | **edges +13, resolved +13** |
| references | 3,310 | **82** | 3,149 | edges **+0**, resolved **+11**, unresolved **−11** |
| calls | 7,462 | 1,083 | 5,593 | unchanged |
| uses | 1,031 | 175 | 739 | unchanged |
| instantiates | 808 | 151 | 604 | unchanged |
| decorates | 608 | 1 | 120 | unchanged |
| **TOTAL** | 18,949 | **3,976** | 10,636 | edges +13, resolved **+24** |

**Exactly the predicted shape: `references` EDGES INVARIANT (+0) with RESOLVED UP (+11).** The +13 edges
are the new `contains` rows (`Box → T`), which is the symbol being reachable from its owner rather than
floating in the name index — an addition, not a displacement.

Measured, not projected. The whole-population figure is not quoted here because the arm was not re-run.

## Gates

fixtures **85/85** (one new fixture; **0 of 84 existing fixtures moved**, as predicted) ·
mutants **81/81 CAUGHT, 0 survived** (78 prior + 3 new) ·
the three new mutants: `type-parameter-symbol-dropped` (the pre-fix shape),
`type-parameter-bound-as-variable` (swift's trap on groovy),
`type-parameter-wildcard-fabricated` (the `?` sink).
