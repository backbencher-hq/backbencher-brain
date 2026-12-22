# WAVE 5 — ANALYZERS LANE

Scope: `src/ast/real-typescript-analyzer.ts`, the 50 `src/ast/real-*-analyzer.ts` registries, and the
extraction seams that carry their output into `brain_symbol` (visibility, parameters, return_type,
generic_parameters, super_types, annotations, is_override/is_getter/is_setter, is_async/is_static/
is_abstract, complexity, symbol_type, scope_kind, owner_symbol_id).

Method: read-only SQLite over the live index, plus `npx tsx` probes that call `ASTEngine.parseFile`
against `src/` (the `bin/bb` binary loads `dist/`, so a CLI probe would measure a different build).
Every decisive measurement below was run **twice** and both outputs are reproduced verbatim.

**Store at measurement:** project `1d3d57103be91b8f9716d70199fe28a3f39245d9`, HEAD `731b84149`,
**215,849 `brain_symbol` rows / 7,390 `brain_file` rows**. Connection:
`sqlite3.connect('file:<corpus-root>/.bb/projects/1d3d57103be91b8f9716d70199fe28a3f39245d9/brain.db?mode=ro', uri=True)`
with `PRAGMA query_only=ON`. No `bb index` ran during measurement (`ps -eo args | grep -E 'bin/bb (index|tool)' | grep -v grep | wc -l` = `0`), no DB copy was made, no `src/` file was modified.

**Already settled — not re-filed here.** `DEFECT-LEDGER.md` A1 (the INSERT omits `is_override`/
`is_getter`/`is_setter`, `src/ast/parallel-indexer.ts:5542`), A2 (`visibility` answers two questions),
A3 (endLine clamping absent in 44 analyzers), A4, A5, D5, R8, R9, G8, W1, W7, D9, K17; and
`WAVE4-ANALYZERS.md` A1 (three boolean columns NULL at the INSERT), A2, A3 (the fields beside them
hold). Every row below cites a fact those rows do not.

---

## Findings

| id | defect | evidence | status | request |
|---|---|---|---|---|
| **AN-T1** | `scope_kind` receives a scope **name**, never a scope **kind** — the column cannot answer the question its own DDL documents | 210,056 non-null / **24,706 distinct**; only **317 (0.15%)** fall in the documented vocabulary; **47,882** contain a `.` (a qualified name) | **REAL** | `src/ast/parallel-indexer.ts:5587` binds `symbol.scope` into `scope_kind`; `src/brain/schema-ddl.ts:78` and `src/brain/brain.sql.ts:86` document `"global" \| "class" \| "function" \| "module"` |
| **AN-T2** | Function-modifier booleans are computed **inside `metadata`** by the C# analyzer, while the INSERT reads only the **top-level** fields — every `static`/`abstract` modifier is dropped for that language | 7 C# rows whose own `source_text` contains `static` → `SUM(is_static)` = **0**; 1 `abstract` in source → `SUM(is_abstract)` = **0**. Java control over the same seam: 28 static sources / **19** flagged | **REAL** | Writer `src/ast/real-csharp-analyzer.ts:2272` (`isStatic`) and `:2271` (`isAbstract`) sit at indent 12 inside `metadata: {…}` (`:2266`); reader `src/ast/pool-worker.ts:1922-1924` reads `s.isStatic` / `s.isAsync` / `s.isAbstract` top-level only |
| **AN-T3** | Rust's modifier loop scans `function_item`'s **direct children** for `const`/`async`/`unsafe`, but this grammar nests them under `function_modifiers` — the loop never matches, so `isAsync`/`isConstFn`/`isUnsafeFn` are permanently false | 3 fixture fns declaring `const`, `unsafe`, `async` → all three publish `isAsync=undefined`, `md.isAsyncFn=false`, `md.isConstFn=false`, `md.isUnsafeFn=false`. Live: 2 Rust rows with `async fn` in source → `SUM(is_async)` = **0**, `md.isAsyncFn=1` = **0** | **REAL** | `src/ast/real-rust-analyzer.ts:4089-4094` (`node.namedChild(i)` where the child is `function_modifiers`, not `async`); consequence written at `:4117-4119` |
| **AN-T4** | `return_type` is populated on **non-callable** symbols — the column asserts a return type for properties, constants, classes and variables, where no return exists | 144,548 non-null; callable (`function\|method\|constructor`) **23,654**; non-callable **120,894 (83.6%)**. The JSON lane alone writes **45,563**, all JSON *value* types | **REAL** | `src/ast/real-json-analyzer.ts:568` sets `returnType: valueType` on properties/objects; the field is copied unconditionally at `src/ast/pool-worker.ts:1917` and bound at `src/ast/parallel-indexer.ts:5542` |
| **AN-T5** | `annotations` is **two different types in one column**: an object of boolean metadata for most languages, a JSON **array** of decorator strings for others — a consumer that parses it one way silently loses the other | `json_type`: **object 82,057 · null 133,549 · array 243**. The two writers are mutually exclusive, so 243 rows lose their `metadata` object and 82,057 lose their decorator list | **REAL** | `src/ast/parallel-indexer.ts:5560` binds `symbol.metadata ? JSON.stringify(symbol.metadata) : symbol.decorators ? JSON.stringify(symbol.decorators) : null` — the ternary, not an array, is the published contract |
| **AN-T6** | `complexity` on **module** rows is not a complexity measurement — it is the file's symbol count, so a module reads `1` whenever the file declares one symbol and `N` for an `N`-symbol file | Files where every symbol's `complexity` equals the file's symbol count: TypeScript 381, Markdown 51, JavaScript 14, Bash 5, Python 3. Module rows: 1,100 total, of which `complexity=1` on 1,023 | **REAL** | `src/ast/real-markdown-analyzer.ts:783` `complexity: symbols.length`; `src/ast/real-json-analyzer.ts:309` `complexity: ctx.symbols.length + ctx.relationships.length` |
| **AN-T7** | The endLine clamp guard is **absent** in two analyzers that publish symbol ranges — the A3 mechanism has two live unguarded sites left, not zero | `src/ast/real-c-analyzer.ts` and `src/ast/real-typescript-analyzer.ts` `nodeRange` carry no guard; a 1-line C `int f(void) { return 1; }` publishes `L1-1` correctly, so **no live violation reproduces** — stated as a guard-absence row, not a data-corruption claim | **REAL (latent)** | `src/ast/real-c-analyzer.ts:9761` `endLine: endRow + 1` inside `nodeToRange` (`:9746`); `src/ast/real-typescript-analyzer.ts:12771` `endLine: targetNode.endPosition.row + 1` inside `nodeRange` (`:12699`) — neither function contains `endsAtLineStart` |
| **AN-T8** | Cross-language inheritance flags are correct and self-consistent — recorded so the A1/A2 blast radius is bounded | `owner_symbol_id` dangling **0**, self-owner **0**, owner in a different file **0**; `line_start < 1` **0**; `line_end < line_start` **0**; negative byte spans **0** | **MEASURED-SOUND** | `—` |
| **AN-T9** | Rust `genericParameters` uses a different representation than every other analyzer: it keeps the **angle brackets** and the trait bound (`"<T: Clone>"`), while Java publishes bare names (`["T"]`) — the same column carries two grammars | Rust `pick` → `["<T: Clone>"]`; Java `Gen` → `["T"]`, `map` → `["R"]` | **REAL** | `src/ast/real-rust-analyzer.ts` struct branch publishes `genericParameters` with the raw modifier text; `src/ast/real-java-analyzer.ts:1226` publishes `getJavaGenericParameters(node)` (bare identifiers) |
| **AN-T10** | Rust **struct/enum** generics are dropped entirely while trait/function generics survive — the analyzer records type parameters only on the kinds it happened to special-case | `pub struct Wrap<T>` → `genericParameters=undefined`, `metadata={}`; `pub enum E<A>` → `undefined`; `pub trait Tr<B>` → `["<B>"]` (kept) | **REAL** | `src/ast/real-rust-analyzer.ts` `struct_item`/`enum_item` branches never assign `genericParameters`, unlike the trait branch |

---

## Evidence

### AN-T1 — `scope_kind` stores a name, not a kind

```sql
SELECT COUNT(*) FROM brain_symbol WHERE scope_kind IS NOT NULL;                              -- 210056
SELECT COUNT(DISTINCT scope_kind) FROM brain_symbol WHERE scope_kind IS NOT NULL;            -- 24706
SELECT COUNT(*) FROM brain_symbol WHERE scope_kind IN ('global','class','function','module');-- 317
SELECT COUNT(*) FROM brain_symbol WHERE scope_kind LIKE '%.%';                               -- 47882
```

Both runs identical:

```
sk_nonnull                210056    210056 SAME
sk_distinct                24706     24706 SAME
sk_invocab                   317       317 SAME
sk_dotted                  47882     47882 SAME
```

Top values are scope *names* (`Q` 4000, `Row` 1533, `verify-closure` 1461, `decisions` 1227,
`frequency_distribution` 534, `real-clojure-analyzer` 462, `global` 317): the enumeration is a
symbol-level container name, and only the single literal `global` agrees with the DDL's vocabulary.

The write is `src/ast/parallel-indexer.ts:5587`:

```ts
               symbol.scope || null,
```

bound into the `scope_kind` slot of the 31-column list at `:5542`. The DDL states the intended
domain at `src/brain/schema-ddl.ts:78` and `src/brain/brain.sql.ts:86`:

```
    scope_kind: text(), // "global", "class", "function", "module"
```

The value is real (it is the analyzer's scope), it is simply **not the measured fact the column
documents**. `src/ast/graph.ts:529` reads it straight back as `scope: symbol[0].scope_kind`, so the
consumer inherits the name under a kind-shaped key.

### AN-T2 — C# modifiers die between `metadata` and the top-level record

Source truth is taken from each row's own `source_text`, not from a guess about the file:

```sql
SELECT COUNT(*), COALESCE(SUM(is_static),0)
  FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
 WHERE f.language='csharp' AND s.source_text LIKE '%static %';       -- (7, 0)
SELECT COUNT(*), COALESCE(SUM(is_abstract),0)
  FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
 WHERE f.language='csharp' AND s.source_text LIKE '%abstract %';     -- (1, 0)
```

Both runs identical:

```
cs_static_src                  7         7 SAME
cs_static_col                  0         0 SAME
cs_abs_src                     1         1 SAME
cs_abs_col                     0         0 SAME
```

Java over the same seam is the **control** — it publishes the flags top-level, so the column does
carry them there:

```sql
SELECT COUNT(*), COALESCE(SUM(is_static),0)
  FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
 WHERE f.language='java' AND s.source_text LIKE '%static %';        -- (28, 19)
```

```
java_static_src               28        28 SAME
java_static_col               19        19 SAME
```

The loss is located at the writer, `src/ast/real-csharp-analyzer.ts:2266-2273` (indent 12 — inside
the `metadata:` object, not the symbol literal):

```ts
          metadata: {
            returnType,
            isExtensionMethod,
            isVirtual: this.hasModifier(node, "virtual"),
            isOverride: this.hasModifier(node, "override"),
            isAbstract: this.hasModifier(node, "abstract"),
            isStatic: this.hasModifier(node, "static"),
          },
```

and the reader `src/ast/pool-worker.ts:1922-1924` reads only the top-level fields:

```ts
          isStatic: s.isStatic,
          isAsync: s.isAsync,
          isAbstract: s.isAbstract,
```

A direct analyzer probe confirms the values exist but under the wrong key — the assertion is
computed, then filed where the INSERT cannot see it:

```
$ npx tsx /tmp/w5probe10.mts   # validation/m12/framework-fixtures/dotnet/MathUtil.cs
   Add    method  vis=public isStatic=undefined md={"returnType":"int",…,"isOverride":false,"isAbstract":false,"isStatic":true}
   Clamp  method  vis=public isStatic=undefined md={"returnType":"int",…,"isOverride":false,"isAbstract":false,"isStatic":true}
```

### AN-T3 — Rust's modifier loop cannot match this grammar's node shape

`src/ast/real-rust-analyzer.ts:4086-4094`:

```ts
    let isConstFn = false
    let isAsyncFn = false
    let isUnsafeFn = false
    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (c && c.type === "const") isConstFn = true
      if (c && c.type === "async") isAsyncFn = true
      if (c && c.type === "unsafe") isUnsafeFn = true
    }
```

The grammar's actual shape, dumped from the same parser the analyzer uses:

```
$ npx tsx /tmp/w5probe13.mts        # "async fn f() {}" / "const fn g() {}" / "unsafe fn h() {}"
function_item named=true text="async fn f() {}"
  function_modifiers named=true text="async"
    async named=false text="async"
  fn named=false
  identifier named=true text="f"
```

The `async`/`const`/`unsafe` tokens are **anonymous children of `function_modifiers`**, not named
children of `function_item`, so `node.namedChild(i).type` is never `"async"` and every flag stays
false. Measured consequence — three declarations, all three flags false:

```
$ npx tsx /tmp/w5probe14.mts        # rsmod.rs: const fn g / unsafe fn h / async unsafe fn k
   g    top.isAsync=undefined md.isAsyncFn=false md.isConstFn=false md.isUnsafeFn=false
   h    top.isAsync=undefined md.isAsyncFn=false md.isConstFn=false md.isUnsafeFn=false
   k    top.isAsync=undefined md.isAsyncFn=false md.isConstFn=false md.isUnsafeFn=false
```

Live store agrees (`rs_md_isasyncfn`, `rs_md_isconstfn` both `0` on both runs).

### AN-T4 — `return_type` on symbols that have no return

```sql
SELECT COUNT(*) FROM brain_symbol WHERE return_type IS NOT NULL;                             -- 144548
SELECT COUNT(*) FROM brain_symbol
 WHERE return_type IS NOT NULL
   AND symbol_type NOT IN ('function','method','constructor');                               -- 120894
SELECT COUNT(*) FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
 WHERE f.language='json' AND s.return_type IS NOT NULL;                                      -- 45563
```

Both runs identical: `rt_nonnull 144548 · rt_noncall 120894 · rt_json 45563`.

Breakdown of the 120,894: `property` 60,928, `constant` 38,959, `variable` 10,017, `class` 9,083,
`type` 2,012. The JSON contribution is a *value* type, from `src/ast/real-json-analyzer.ts:568`:

```ts
      returnType: valueType
```

whose live values are `string 20089, number 12507, object 8586, array 3096, boolean 1041, null 244`.
A property's JSON value type is a real measured fact — it is simply not a return type, and the
column offers no discriminator that says which question a given row answered.

### AN-T5 — `annotations` is an object or an array, never both

```sql
SELECT json_type(annotations), COUNT(*) FROM brain_symbol GROUP BY 1;   -- (None,133549),(array,243),(object,82057)
```

Both runs identical. Per-language array-shaped rows:

```
python 161, csharp 46, scala 29, kotlin 5, cpp 1, dart 1     (243 total)
```

The single writer is a ternary that *chooses* between the two, at `src/ast/parallel-indexer.ts:5560`:

```ts
  symbol.metadata ? JSON.stringify(symbol.metadata) : symbol.decorators ? JSON.stringify(symbol.decorators) : null
```

so a symbol that has both a decorator list and a metadata object publishes only the object. A
downstream reader that does `JSON.parse(annotations)` and reads `.isOverride` gets `undefined` on
the 243 array rows, and a reader that treats it as a decorator list gets nothing on the 82,057
object rows. The column has no declared shape.

### AN-T6 — `complexity` on module rows is a symbol count

```sql
SELECT COUNT(*) FROM brain_symbol WHERE symbol_type='module';                    -- 1100
SELECT COUNT(*) FROM brain_symbol WHERE symbol_type='module' AND complexity=1;   -- 1023
```

Files where **every** symbol's complexity equals the file's symbol count:

```
typescript 381, markdown 51, javascript 14, bash 5, python 3, sql 2, sass 2, kotlin 1, json 1, elixir 1, cpp 1, c 1   (463 files total)
```

The two file-level writers:

```ts
// src/ast/real-markdown-analyzer.ts:783
        complexity: symbols.length,
// src/ast/real-json-analyzer.ts:309
        complexity: ctx.symbols.length + ctx.relationships.length,
```

whole-store distribution is `complexity=1` on **195,998 of 215,849** rows (90.8%) — most of that is
legitimate (non-code lanes have no branches), but the module rows are a *derived count wearing the
name of a cyclomatic measurement*, and the file-level number is not the complexity of anything.

### AN-T7 — two unguarded symbol-range sites remain

The A3 guard is `node.endPosition.column === 0 && endRow > 1 → endRow - 1`. Enumerated per
enclosing function over all 50 analyzers: **120 code occurrences**, present in all 50 files. Two
symbol-range publishers that carry none:

```ts
// src/ast/real-c-analyzer.ts:9746   private nodeToRange(node: Node)
//   :9761
      endLine: endRow + 1,
```
```ts
// src/ast/real-typescript-analyzer.ts:12699  private nodeRange(node, preferParentStatement = true)
//   :12771
      endLine: targetNode.endPosition.row + 1,
```

Both functions were read in full (`:9746-9766` and `:12699-12776`) and neither contains
`endsAtLineStart` or the `column === 0` test. **No live violation reproduces**: a one-line C
`int f(void) { return 1; }` reports `L1-1`, multi-line C functions report correct extents, and the
store has `0` rows with `line_end > brain_file.line_count`. This is filed as guard-absence, not as
corruption — the C analyzer's raw `+1` is the one A3 site left that the earlier sweep did not cover.

### AN-T9 / AN-T10 — Rust generics use a second grammar and are missing on two kinds

```
$ npx tsx /tmp/w5probe18.mts        # Gen.java + Gen.rs
=== Java generics (analyzer level)
   Gen   class   genericParameters=["T"]
   map   method  genericParameters=["R"]
=== Rust generics (analyzer level)
   pick  function genericParameters=["<T: Clone>"]
```
```
$ npx tsx /tmp/w5probe19.mts        # rsgen.rs: struct/enum/trait with type params
   Wrap  struct        genericParameters=undefined md={}
   E     enum          genericParameters=undefined md={"type":"enum"}
   Tr    trait         genericParameters=["<B>"] md={"type":"trait","genericParameters":["<B>"]}
   m     method        genericParameters=undefined
```

Java publishes bare identifiers, Rust publishes the raw `<T: Clone>` text with brackets and bound —
so a consumer comparing generic parameters across languages compares `T` against `<T: Clone>`.
And on Rust the same column is populated for `trait` but absent for `struct` and `enum`, so the
field's presence depends on which branch happened to assign it. Live: `generic_parameters` non-null
on **105** rows, **all TypeScript** — no Rust or Java row in the store carries a type parameter at
all (`gen_nonnull 105` on both runs).

### AN-T8 — invariants that hold (recorded, not a request)

Both runs identical, each **0 violations** over 215,849 rows: `owner_symbol_id` dangling; owner
pointing at itself; owner declaring in a different file; `line_start < 1`; `line_end < line_start`;
`byte_end < byte_start`.

---

## Notes on method

* **Two runs, both reproduced.** Every decisive block above was executed twice in the same quiet
  window and printed `SAME` on every counter. Noise, not luck, is what the second run rules out.
* **Source truth comes from the row's own `source_text`.** AN-T2/AN-T3 compare the stored flag
  against the text stored beside it on the same row, so a fixture that fails to parse cannot
  manufacture the finding.
* **The Java lane is a control, not a second finding.** AN-T2's point is that the *same* seam
  publishes correctly for a language that writes the field top-level; the C# zero is therefore a
  writer-shape defect, not a missing feature.
* **AN-T7 is declared latent.** The guard is absent, the mechanism is real, and the store shows no
  violation — which is exactly why it is filed as a guard gap with that caveat attached rather than
  as data corruption.
* **A fixture going GREEN proves nothing about the product.** AN-T3 and AN-T10 report the fixture
  result *and* the live-store counter (`rs_md_isasyncfn=0`, `gen_nonnull=105 all typescript`) so the
  claim does not rest on a file written for the purpose.

---

## Summary

| status | count | ids |
|---|---|---|
| **REAL** | 9 | AN-T1, AN-T2, AN-T3, AN-T4, AN-T5, AN-T6, AN-T7 *(latent)*, AN-T9, AN-T10 |
| **MEASURED-SOUND** | 1 | AN-T8 |
| **REFUTED** | 0 | — |

**Most important extraction defect: AN-T1.** `scope_kind` is the clearest instance of this
campaign's named defect class. The column exists to report a *kind* — its DDL spells out four legal
values — and the INSERT fills it with a scope *name* instead (`src/ast/parallel-indexer.ts:5587`,
`symbol.scope || null`). The result is 210,056 non-null values covering 24,706 distinct names of
which 317 are the documented vocabulary: the field is populated on virtually every row and still
cannot answer the one question it was added to answer. Unlike a NULL, which at least announces its
absence, this column reports 210,056 measurements that answer a different question than the one
asked, and `src/ast/graph.ts:529` reads it straight back out under a kind-shaped key.
