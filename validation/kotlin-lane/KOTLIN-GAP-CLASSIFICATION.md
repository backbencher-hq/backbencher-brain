# KOTLIN — the GAP was never a binding failure: 31,502 → 5,202

Store: `.tmp-un3/kotlin/projects/a2e32d4e…/brain.db` (status `complete`, 1,215 files, 24,253 symbols)
Corpus: `.corpus3/kotlin-exposed` (JetBrains/Exposed)
Instrument: `validation/kotlin-lane/verify_kotlin_ladder.py` — language-scoped, buckets read from
`src/ast/binding-policy-taxonomy.ts`, contract arithmetic printed and asserted
Falsifiers: `validation/kotlin-lane/falsify.py`, `falsify-named.py`

## Result

| | before | after | Δ |
|---|---:|---:|---:|
| edges | 144,288 | 144,288 | 0 |
| resolved | 108,597 | 108,597 | **0** |
| external | 0 | 25,085 | **+25,085** |
| by-design | 4,189 | 5,404 | +1,215 |
| **GAP** | **31,502** | **5,202** | **−26,300** |
| internal coverage | 75.3% | **91.1%** | +15.8pp |

`resolved` did not move by a single row, and that is a property of the passes rather than a
coincidence: every statement is scoped `target_symbol_id IS NULL`, so an external/refusal claim
cannot re-point a bound edge.

## Per kind

| kind | edges | resolved | external | by_design | GAP before → after |
|---|---:|---:|---:|---:|---|
| calls | 58,195 | 47,336 | 7,074 | 1,121 | 9,738 → **2,664** |
| references | 27,665 | 17,471 | 9,626 | 141 | 10,053 → **427** |
| contains | 22,616 | 21,345 | 0 | 1,251 | 1,235 → **20** |
| uses | 10,133 | 7,997 | 336 | 88 | 2,048 → **1,712** |
| imports | 9,916 | 6,818 | 2,835 | 71 | 3,027 → **192** |
| instantiates | 4,839 | 3,575 | 1,118 | 1 | 1,263 → **145** |
| decorates | 4,237 | 164 | 4,010 | 46 | 4,027 → **17** |
| overrides | 2,702 | 0 | 0 | 2,685 | 17 → **17** |
| exports | 1,870 | 1,870 | 0 | 0 | 0 → **0** |
| extends | 1,835 | 1,800 | 29 | 0 | 35 → **6** |
| implements | 280 | 221 | 57 | 0 | 59 → **2** |

`decorates` moves 3.9% → 96.6% resolved+external because a Kotlin annotation is an imported
declaration, not a project symbol: `import kotlin.test.Test` + `@Test` is 3,026 of the 4,027 rows.

## The measurement that decided the design

Before writing any code, every one of the 31,502 GAP rows was tested against the project key space:

| test | rows matching |
|---|---:|
| target is a project symbol's **name** | **0** |
| target is a project symbol's **qualified name** | **0** |
| target's **leaf** is a project symbol's name | **0** |
| | **0 of 31,502** |

Not one row has a candidate inside the project. The resolver was not choosing between candidates and
picking wrong — it had nothing to pick. So no row was a "missed resolution", and the only question a
row could be asked is whether it PROVES its target is outside the project. That is why the fix is a
declared-external arm plus one refusal, and why it changes no `resolved` count.

## The classification of the 31,502 GAP rows

| class | rows | decision |
|---|---:|---|
| Kotlin default-imported platform vocabulary | 13,136 | **declared external** — `String`, `isNullOrBlank`, `@Suppress` are imported into every file |
| named import of an outside path | 9,047 | **declared external** — the file's own import list names the package |
| import path outside the project | 2,835 | **declared external** — a wildcard import names a PACKAGE, which is not a symbol |
| platform namespace path | 67 | **declared external** — `java.util.UUID` is reserved to the platform |
| anonymous object container (`contains`) | 1,215 | **refused, named policy** — the object literal is deliberately not published as a symbol |
| no positive proof | 5,202 | **left in the GAP** — honest, see below |

The four external classes and the refusal are language facts, not thresholds. Kotlin's resolution
order for a bare name is: explicit imports, the file's own package, star imports, default imports.
Each proof cites the scope that settles the row, and `externalSpecifier` records the path.

## Falsification — both arms, against corpus source, not against the store

**Default-import arm, 900 rows over 381 files: 0 false claims (0.00%).**
The first draft of the falsifier reported 5.17%, then 4.56%, then 3.44%, then 1.67% — and every one
of those "false claims" was the falsifier's own bug, in four successive forms:

1. `fun String.unquoted()` — an **extension** declares `unquoted`, not `String`. The detector read the
   receiver as the declaration.
2. The greedy receiver group consumed the dot, so the fix for (1) missed generic receivers.
3. `Pair<A,B>.inList()` — a **generic** receiver needs balanced `<>` scanning before the dot test.
4. `private fun <R> List<T>.groupByReference(...)` — a receiver whose type arguments contain commas.

The fix that holds reads the character position of the captured name: a name followed by `.` or by a
balanced type-argument list then `.` is a receiver. RED control fires on 877 of 900 re-pointed probes,
so the instrument can fail; it reports 0 against the pass.

**Named-import arm, 400 claims over 230 files: 400/400 TRUE (100%).** Each claim's cited
`import <path>` was found in the claiming file. RED control rejected 400/400 fabricated paths.

## What changed in `src/ast/`

| file | change |
|---|---|
| `kotlin-external-declaration.ts` | **new** — `applyKotlinExternalDeclaration`, four proofs, wired |
| `kotlin-anonymous-container-refusal.ts` | **new** — `applyKotlinAnonymousContainerRefusal`, wired |
| `parallel-indexer.ts` | two call sites, after `applyKotlinPropertyCallRefusal` (lead's file) |

Both are wired and measured: the counts below are from the live store, not a simulation.

## The guard, and how it was measured rather than assumed

A declared-external claim is false the moment the project ships the thing. The first draft guarded
this with a **file-level blanket**: claim nothing in a file carrying a star import. That was measured
**wrong** — it skipped **13,779 of 30,267** candidate rows (45% of the gap) to prevent a refutation
that, on this corpus, does not occur.

The sound question is not "what can this file see" but "could a PROJECT declaration be this target".
Kotlin resolves a bare name through explicit imports, then the file's own package, then star imports,
then default imports — so a project declaration reachable from the file's own package or any of its
star imports OUTRANKS the default import. That test is exact, and it is falsifiable:

| population | refutations |
|---|---:|
| already-RESOLVED same-name rows (positive control) | **773** — the predicate can fire |
| the 15,802 bare-name candidates of this pass | **0** |

It is kept and applied per row. `projectKeySpace` and `refutedVisible` are their own counters so a
future corpus where the guard bites is visible in the log rather than silent.

## What is left in the GAP (5,202) and why it is not closed

| class | rows |
|---|---:|
| bare name, no import in the file, not in the default vocabulary | 3,103 |
| parameter / local `val` of the enclosing declaration | 1,046 |
| `it` / `this` (implicit lambda and receiver) | 407 |
| path, URI or remote ref | 642 |

The 1,046 local-binding rows are the same class `binding-policy-taxonomy.ts` names
`terminal-local-binding`, and they COULD be claimed on the same proof the dart lane uses. They are
deliberately left as GAP in this round: a `val`/lambda name is only proved from the enclosing
symbol's `source_text`, and a false local-binding claim would hide a real reference to a project
declaration — the expensive direction. The 3,103 unproven bare names are Gradle DSL accessors
(`registering`, `include`, `getenv`) whose receiver type a per-file analyzer cannot see; claiming
them needs the enclosing script's type, which is not in the store.
