# L-3 — refusing the three linkage defects (C and C#)

The verification pass ([RESOLVED-TRUTH-c-family.md](RESOLVED-TRUTH-c-family.md)) found three
classes of provably-wrong bindings. This records the refusal predicates that remove them, the
delta each produces, and the control that proves no legitimate binding was withdrawn.

Harnesses: `script/xl/verify/apply-predicates.mts` (predicate + delta + control),
`run-c.mts` / `run-csharp.mts` (verifier), `falsify-c.mts` / `falsify-csharp.mts`.

## RECEIPTS

| | C (redis) | C# (newtonsoft) |
|---|---|---|
| `brain_relationship` table rows | 139,280 | 111,194 |
| resolved, all languages | 121,910 | 95,550 |
| resolved rows in this language | **93,358** | **88,746** |
| not attributable (NULL `source_symbol_id`) | 0 | 13,085 |

## THE PREDICATES, AND WHY EACH IS STORE-SIDE

Each is a relation between the SOURCE file and the TARGET file, so no per-file analyzer can see
it. `real-c-analyzer.ts` emits a bare `mstime()`; only the RESOLVER decides the target is another
file's `static mstime`. `parallel-indexer.ts` is lead-owned, so each predicate is delivered exact
and tested rather than patched here.

### P1 — internal linkage is invisible across translation units (C only)

```sql
EXISTS (SELECT 1 FROM brain_symbol ts JOIN brain_file tf ON tf.id = ts.file_id
         WHERE ts.id = r.target_symbol_id
           AND ts.is_static = 1
           AND tf.id <> sf.id
           AND tf.relative_path NOT LIKE '%.h'   -- + .hpp .hxx .inl .ipp
)
AND r.relationship_type IN ('calls','uses','references','instantiates')
```

The header exclusion is part of the rule: `static inline` in a header is compiled into every
including TU by design. Measured, that exclusion alone prevents 2,438 false positives.

**Delta: 291 rows.** Every one verified against source: in all 291 the target's own file declares
the name `static` (checked by re-reading each target file and matching its `static` declaration).
Example: `src/expire.c:421` binds `mstime()` to `redis-benchmark.c:199`'s `static mstime`, while
`server.h:3459` declares it publicly.

### P2 — a `private` member is reachable only inside its own type (C# only)

```sql
EXISTS (SELECT 1 FROM brain_symbol ts JOIN brain_file tf ON tf.id = ts.file_id
         WHERE ts.id = r.target_symbol_id
           AND ts.visibility = 'private'
           AND ts.owner_symbol_id IS NOT NULL
           AND tf.id <> sf.id
           AND EXISTS (SELECT 1 FROM brain_symbol ow
                        WHERE ow.id = ts.owner_symbol_id
                          AND ow.symbol_type IN ('class','struct','interface','record','enum')))
AND NOT EXISTS (... owner type declared in the source file, symbol table ...)
AND NOT EXISTS (... owner name present in the source file's declaredTypeNames ...)
```

**`InternalsVisibleTo` is honoured by scoping, not by a lookup.** IVT grants `internal` ONLY —
never `private` — so limiting the rule to `private` makes it IVT-safe by construction.
`Newtonsoft.Json/Properties/AssemblyInfo.cs:48` grants `Newtonsoft.Json.Tests`, and the 558
`internal` bindings it legitimises are **not touched by this rule at all**. That is why the rule
is not widened to `internal`: doing so would withdraw them.

**The owner test consults two sources, and the second was required.** A `partial` type carries ONE
symbol but several fragments, so `JsonReader.Async.cs` (opening `public abstract partial class
JsonReader`) stores no `JsonReader` symbol and the symbol-table test alone called its own
private-method calls violations. The analyzer now publishes `declaredTypeNames` per file
(`real-csharp-analyzer.ts`), read here via `json_each`. Measured: 14 false positives removed.

That publisher also had to be made robust: a `partial` declaration running into a preprocessor
directive mis-parses, and `childForFieldName("name")` returns the MACRO, not the type
(`HAVE_ASYNC_DISPOSABLE` instead of `JsonReader`). The name is therefore read from the token after
the `class`/`struct`/… keyword when an `ERROR` child is present.

**Delta: 616 rows.**

### P3 — a `field_access` edge cannot bind to a CALLABLE (C only)

```sql
json_extract(r.metadata,'$.relationshipType') = 'field_access'
AND EXISTS (SELECT 1 FROM brain_symbol ts
             WHERE ts.id = r.target_symbol_id
               AND ts.symbol_type IN ('function','method','constructor'))
```

**Delta: 18 rows net.** 118 rows match; 100 of them also match P1 (they target `intset.c`'s
`static void ok`), so P3's *incremental* contribution is 18. Stated rather than presented as 118.

### `static` DOES NOT MEAN THE SAME THING IN C AND C# — P1 IS C-ONLY

C: `static` at file scope = internal linkage, invisible to every other translation unit.
C#: `static` on a member = a **static member of a type**, callable from anywhere.

Applying C's rule to C# withdrew **16,275 legitimate bindings** (measured:
`JsonConvert.cs:550 public static string SerializeObject` is called from across the assembly).
The column is identical; the language fact is not. P1 and P3 are gated to `c`, P2 to `csharp`.

Likewise P2 is **not** applied to C. In C `visibility` is not a linkage concept at all: the C
analyzer marks unrelated locals `private` (`filter` in `commandfilter.c`, `tid` in `auth.c`, `x` in
`rand.c`). Applying P2 to C would have withdrawn 2,147 rows that are **false withdrawals**.

## THE DELTA, MEASURED BY RE-RUNNING THE VERIFIER

The copy is written under `.tmp-c-family/l3-*/`, not `/tmp` (which is wiped between tool calls
here — a copy written there makes "re-verify" a false claim).

### C

| type | resolved before | WRONG before | resolved after | WRONG after |
|---|---|---|---|---|
| calls | 48,756 | 190 | 48,565 | **6** |
| uses | 26,706 | 100 | 26,588 | **0** |
| references | 13,421 | 0 | 13,421 | 0 |
| contains | 4,403 | 0 | 4,403 | 0 |
| overrides / exports | 72 | 0 | 72 | 0 |
| **TOTAL** | **93,358** | **290** | **93,049** | **6** |

Withdrawn in total: 309 (291 P1 + 18 P3). **C WRONG 290 → 6 (−98%).**
The residual 6 are the R2 macro-outside-include-closure rows, which need a transitive include
closure a single SQL predicate cannot walk; they are reported, not swept.

### C#

| type | resolved before | WRONG before | resolved after | WRONG after |
|---|---|---|---|---|
| calls | 33,519 | 453 | 33,133 | **67** |
| uses | 14,537 | 83 | 14,454 | **0** |
| references | 13,588 | 70 | 13,518 | **0** |
| instantiates | 7,795 | 13 | 7,782 | **0** |
| decorates | 3,664 | 41 | 3,623 | **0** |
| extends | 675 | 23 | 652 | **0** |
| contains / overrides / implements | 14,968 | 0 | 14,968 | 0 |
| **TOTAL** | **88,746** | **683** | **88,130** | **67** |

Withdrawn in total: 616. **C# WRONG 683 → 67 (−90%).**
The residual 67 = 65 rows whose `owner_symbol_id` is a **namespace** (the store mis-attributes
some private methods to their namespace rather than their class — `ClearRecentString` →
`Newtonsoft.Json` instead of `JsonTextReader`) plus the 2 `internal` rows outside an IVT grant.
The 65 are deliberately left BOUND: refusing them would rest on a mis-attribution, and this
campaign does not withdraw on a guess.

## THE CONTROL — no legitimate binding withdrawn

The control counts cross-file bindings to a **non-private** target, which no rule may touch.

| | before | after |
|---|---|---|
| C: cross-file to non-static, non-private target | 52,815 | **52,815** |
| C#: cross-file to a non-private target | 59,107 | **59,107** |

**Unchanged in both**, so no legitimate `extern`/`public` binding was withdrawn. The lead's
SEED-3 control (a legitimate cross-file call must NOT be called WRONG) still passes in
`falsify-c.mts`.

## FALSIFICATION, BOTH DIRECTIONS

**RED on seeded wrongness** — each checker is run over a copy with rows re-pointed at targets
whose incorrectness is true by construction:

| | baseline WRONG | seeded WRONG | R1 census | R2 census | R3 census |
|---|---|---|---|---|---|
| C | 290 | 292 | 284 → 285 | — | 0 → 1 |
| C# | 683 | 685 | 681 → 682 | — | 0 → 1 |

C: 4/4 assertions PASS including SEED 3 (the legitimate cross-file call stays out of WRONG).
C#: 3/3 assertions PASS.

The assertions read the **rule censuses**, not the printed `WRONG population (first 20)` page —
that page is truncated to 20 rows, so diffing it between two runs is dominated by ordering churn
and produced a spurious FAIL before this was fixed.

**GREEN on reversion** — with the predicates applied the WRONG population collapses (290 → 6,
683 → 67) and the control is byte-identical. Both directions move.

## What is NOT claimed

`OK` remains 0: these are refutation predicates, so an unrefuted row is UNVERIFIABLE, not proven.
`contains` (4,403 C + 13,791 C#) is out of scope — it points at a declaration inside the source
span, which a line test cannot decide.

C++ remains **no corpus** (8 vendored files under `deps/`, 13.6 KB): not measured, not faked.
