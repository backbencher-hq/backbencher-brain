# WHAT GROOVY, SCALA AND KOTLIN SHOULD INHERIT FROM THE JAVA LANE

Written by the java lane. **I have implemented none of this for those languages** — each needs its own
owner. This file names the port, the evidence, and the measured population so that owner does not
start from zero.

Everything below is a **LANGUAGE FACT** first and a defect second. The java guards work because a
particular binding is *logically impossible*, not because it looks unusual — that is why they are
refusals rather than heuristics, and why they port.

---

## UNIT 1a — `super.X()` SELF-BINDING: **PORTS TO KOTLIN AND SCALA. MEASURED, NOT GUESSED.**

### The language fact

`super.method(...)` denotes the PARENT of the type in which the call is written. It therefore never
names a declaration owned by the calling class. This is true in Java, in Kotlin and in Scala — it is
the same JVM dispatch rule spelled three ways, and none of the three grammars gives `super` any other
meaning.

### The grammar evidence (probed, not assumed)

I parsed each construct with the project's own WASM grammars and dumped the node tree.

**Kotlin** — `super.foo()` and `super<B>.bar()`:

```
call_expression :: "super.foo()"
  navigation_expression :: "super.foo"
    super_expression :: "super"          <-- a DEDICATED NODE TYPE
      super :: "super"
    navigation_suffix :: ".foo"
      simple_identifier :: "foo"
```

Kotlin has a first-class `super_expression` node. The guard is a node-type test: a
`navigation_expression` whose first named child is `super_expression`.

**Scala** — `super.foo()` and `super[B].bar()`:

```
call_expression :: "super.foo()"
  field_expression :: "super.foo"
    identifier :: "super"                <-- a bare identifier whose text is "super"
    identifier :: "foo"
```

Scala has no dedicated node; `super` parses as an ordinary `identifier`. **The identifier text is
therefore the test** — and that is safe here for a specific reason I checked: `super` is a RESERVED
WORD in Scala, so a user binding cannot shadow it. I confirmed the grammar's own behaviour:

```
class A { val super = 1 }        parses to ->  val_definition / identifier :: "super"
```

The parser accepts it without an ERROR node, so the grammar will NOT protect you — but the Scala
language spec reserves `super`, and scalac rejects this file. **So: use a bare-identifier text
comparison in Scala and say plainly in the comment that it is a reserved-word test, not a name match.**
If a lane later finds a grammar version that rejects it as an ERROR, promote to
`node.type === "identifier" && node.text === "super"` which is what I recommend writing anyway.

### The measured population — this is not theoretical

Re-read from the existing stores on disk (no re-index), joining each `calls`/`references`/`uses` row
to its source line and testing whether that line is `super.<target>`:

| language | store | rows on a resolvable line | target owned by the CALLING class | **`super.<target>` rows bound to the CALLING class** |
| --- | --- | --: | --: | --: |
| **kotlin** | `.tmp-un3/kotlin` (Exposed, 1,052 .kt) | 56,656 | 8,529 | **295** |
| **scala** | `.tmp-small-langs/bb-data-scala` (Scalatra, 239 .scala) | 7,486 | 1,073 | **40** |

Verified at source, six of the 295 Kotlin rows — each one is the java defect exactly:

```
Exceptions.kt:44   override fun toString() = "${super.toString()}…"
                   owner=ExposedSQLException  calls toString  BOUND TO ExposedSQLException  <- SELF
Op.kt:454          super.toQueryBuilder(queryBuilder)
                   owner=LikeEscapeOp         BOUND TO LikeEscapeOp                        <- SELF
EntityClass.kt:1227 val transactionCache = super.warmCache()
                   owner=ImmutableCachedEntityClass  BOUND TO ImmutableCachedEntityClass     <- SELF
EntityClass.kt:1260 super.forceUpdateEntity(entity, column, value)          <- SELF
ColumnType.kt:276  override fun hashCode(): Int = 31 * super.hashCode() + …
ColumnType.kt:548  super.valueToDB(value)                                   <- SELF
```

**Port size: 295 kotlin + 40 scala = 335 rows**, and on the Java analogue the guard's population was
100% wrong against the compiler oracle, so the expected precision is high.

### What the port needs — and the one gap

The java guard reads `metadata.javaCallExpression` to know the callee text was `super.copyEntry`, then
checks whether the bound target's owner is the calling class. **Kotlin already records the equivalent**:
`real-kotlin-analyzer.ts:765` calls `buildKotlinCallExpression(n)` and stores it, and the callee text
for `super.foo()` will carry the `super.` prefix.

**Scala and Groovy do NOT record a receiver at all.** `real-groovy-analyzer.ts:81` states it outright:

> `self`/`super` receivers are NOT recorded. The enclosing type is already the edge's `source`, so
> claiming it as the owner would make the row a self-reference.

So the honest split:

| language | callee text available? | port |
| --- | --- | --- |
| **kotlin** | **yes** (`kotlinCallExpression` / `callExpression`) | guard ports directly, ~295 rows |
| **scala** | **no** — no receiver channel | needs the analyzer to record `scalaCallExpression` FIRST, then the guard. ~40 rows, 46 `super.x` sites total |
| **groovy** | **no** — and the analyzer states it deliberately | needs the same channel first; my probe found the `super` construct IS parseable (`super.foo()` in a `method_invocation`), so it is a recording gap, not a grammar gap |

**Recommended shape**, matching java exactly so the three lanes stay reconcilable:

```ts
export interface JavaSuperSelfBindingResult { scanned: number; withdrawn: number; kept: number }
export function apply<Kotlin|Scala|Groovy>SuperSelfBindingRefusal(rawDb: any, projectId: string):
  <Kotlin|Scala|Groovy>SuperSelfBindingResult
```

Refuse only when BOTH hold: the row's recorded callee text is `super.<member>`, AND the bound target's
owner is the source symbol's owner. Keep everything where the owner differs — that is genuine super
dispatch (`real` java measured 66 such rows kept out of 1,237).

**Deliberately NOT included, same as java:** `this.foo()`. `this` legitimately names the caller's own
class; measured on java, 136 of its 160 same-owner bindings were correct.

---

## UNIT 1b — OVERRIDE SELF-EDGE: **ALREADY PRESENT IN KOTLIN AND SCALA. THIS IS THE BIGGEST PORT.**

The java guard refuses an `overrides` row whose `source_symbol_id = target_symbol_id`: an override
edge names the overridden member in an ANCESTOR, so it can never name its own declaration.

**Measured in the existing stores:**

| language | `overrides` total | resolved | **self-edges** |
| --- | --: | --: | --: |
| **kotlin** | 2,702 | 2,685 | **2,685 (100%)** |
| **scala** | 248 | 248 | **154 (62%)** |
| java (for scale) | 20,180 | 20,180 | 19,354 (95.9%) |

Sample kotlin rows, all self-edges: `Cities.kt:11 primaryKey`, `Users.kt:13 primaryKey`,
`Exceptions.kt:40 getSQLState`, `Exceptions.kt:42 getErrorCode`, `Exceptions.kt:44 toString`,
`ExplainQuery.kt:21 prepareSQL`.

**Kotlin's `overrides` column is 100% self-edges — every single one is impossible.** That is 2,685
rows in one corpus, purely from this one rule, and the guard is a single `WHERE source_symbol_id =
target_symbol_id` with no language knowledge at all. It is the cheapest large win available to any
lane and it will also apply to groovy.

The java rebind (+45) is the second half: when the row's metadata carries `declaringType` and exactly
one ancestor of that name is a proven ancestor declaring exactly one such member, bind it. Kotlin
faces the same ambiguity java did (14,270 of 19,354 named a type existing in several files), so a
lane should expect the bindable share to be SMALL and should not build it optimistically.

---

## UNIT 1c — STATIC-IMPORT PRECEDENCE: **THE HAZARD EXISTS IN ALL THREE. THE EVIDENCE DOES NOT.**

The java guard refuses a row when the source file's `metadata.importedFrom` names a container that is
not the bound target's owner — the import says the name comes from `Strings`, the binding says
`Platform`, so the binding cannot be what the line means. 5,530 rows withdrawn, 0 false positives.

**The JVM-wide hazard is real in all three languages**, because all three let a single import put one
member's simple name into the file's scope:

| language | construct | grammar shape (probed) |
| --- | --- | --- |
| **scala** | `import a.b.C.foo` | `import_declaration` → identifiers + `.` + `identifier` |
| **scala** | `import a.b.C.{foo, bar => baz}` | `import_declaration` → `namespace_selectors` → `arrow_renamed_identifier` |
| **scala** | `import a.b.C._` | `import_declaration` → `namespace_wildcard` |
| **kotlin** | `import a.b.C.foo` | `import_header` → `identifier` (dotted) |
| **kotlin** | `import a.b.c as d` | `import_header` → `import_alias` |
| **groovy** | `import static a.b.C.foo` | `import_declaration` → `static` + `scoped_identifier` |
| **groovy** | `import static a.b.C.*` | `import_declaration` → `static` + `scoped_identifier` |

So the grammar exposes it in every case and the port is mechanically possible. **But the evidence
channel does not exist yet:** none of the three analyzers writes `importedFrom`
(grep for `importedFrom` / `staticImportPaths` in `real-scala-analyzer.ts`,
`real-kotlin-analyzer.ts`, `real-groovy-analyzer.ts` returns nothing), and the stores confirm it —
**0 `importedFrom` rows in the kotlin store, 2 in scala.**

**Therefore: a lane CANNOT port this guard today.** It needs two steps, in this order:
1. the analyzer must record, on a bare member edge whose name a single-type import brings into scope,
   `metadata.importedFrom = "<container>.<member>"` — this is the java seam at
   `real-java-analyzer.ts` `attachJavaImportedFromSeam`;
2. then the guard is a ~60-line copy that compares the container against the target file's FQN.

One caution from the java lane that will bite a careless port: `import a.b._` and
`import a.b.C.*` are WILDCARD imports and carry NO precedence claim of their own. My guard only fires
on a single-type/single-member import, because a wildcard does not say "this name comes from here".
Do not widen it to wildcards to find more rows.

Scala has a second hazard java does not: `import a.b.{D => E}` RENAMES. The bound name is `E` and the
declared name is `D`, so a naive text comparison sees a contradiction that is not one. The port must
read `arrow_renamed_identifier` and compare against the RIGHT-HAND name.

---

## UNIT 1d — CROSS-BUILD-TREE: **DO NOT PORT AS-IS.**

This java guard refuses a row that crosses two independent Maven reactors, when the source reactor
also declares the target's FQN (91,640 rows). It is `Guava-shaped`: my own later measurement showed it
keys on build metadata derived from a second aggregator `pom.xml` and is *inert* on ordinary layouts.
None of kotlin/scala/groovy here presented a duplicated-library-two-reactors layout, and porting the
predicate without such a layout would add a guard that never fires and cannot be falsified.

**Recommendation: skip this one** unless a lane's corpus genuinely contains a second reactor
publishing the same library twice.

---

## THE ONE-LINE SUMMARY FOR EACH LANE

| lane | inherit | rows available on the stores I measured |
| --- | --- | --: |
| **kotlin** | override self-edge refusal; `super.` refusal (callee text already recorded) | **2,685 + 295 = 2,980** |
| **scala** | override self-edge refusal; `super.` refusal AFTER adding a callee channel | 154 + 40 (+ needs channel) |
| **groovy** | override self-edge refusal; `super.` refusal AFTER adding a callee channel | unknown (no store measured) |

Order matters in each lane, exactly as it did in java: **run the static-import guard first** if it
ever exists, then the override self-edge refusal, then the rebind. In java, running the self-edge
refusal first would have consumed the 826 cross-symbol rows that the import guard needed to see.
