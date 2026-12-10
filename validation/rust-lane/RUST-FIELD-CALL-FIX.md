# RUST — the `calls`-to-struct-field refusal

Guard: `src/ast/rust-calls-to-field-refusal.ts` (`applyRustFieldCallRefusal`)
Wired: `src/ast/parallel-indexer.ts`, after the kotlin guard
Store: `.tmp-sa/rust/projects/ed767df5…/brain.db` (`complete`, 157 files)
Corpus: `.corpus3/rust-ripgrep`

## The defect — and it was 18.3% of `calls`, not 0%

`real-rust-analyzer.ts:3761` creates a `SymbolKind.Property` for every `field_declaration` inside a
`field_declaration_list`, and **nowhere else**. So on a Rust file `symbol_type = 'property'` means
exactly one thing: **a struct field**. The resolver binds `receiver.name(...)` to it by name-and-scope
preference, asserting a FIELD was invoked.

```
col1.len()        bound to  `len: usize`        crates/globset/src/lib.rs:321
dir.pcre2(true)   bound to  a struct field      tests/util.rs
...map(|x| ...)   bound to  `map: FlagMap`      crates/core/flags/parse.rs:165
```

`col1.len()` is `str::len`. The field of the same name in another file has nothing to do with it.

## How much this was hidden — the checker had to be fixed first

`validation/rust-lane/verify_rust_whole_population.py` **passed these rows as OK**, because
`col1.len()` satisfies "the name is on the line and is followed by `(`". The instrument was measuring
call *shape*, not call *resolvability*.

The fix was to read the **target's own declaration line from the corpus** — a plain field
`name: Type,` with no `fn` is not callable. It deliberately does NOT use `symbol_type='property'`,
because that would be store data deciding a store fact — the circular trap that made three lanes in
this campaign unable to fail.

With the corrected instrument the same store reads:

| | before the guard | after |
|---|---:|---:|
| rust `calls` decided | 9,562 | 7,751 |
| rust `calls` WRONG | **1,749** | **0** |
| rust `calls` rate | **18.291%** | **0.000%** |
| **rust TOTAL wrong rate** | **10.619%** | **0.020%** |

The published rust figure was 0.018%. The truth was **10.62%** — a 580× understatement, produced by an
instrument defect, not by a store defect. This is the largest correction of the campaign and it only
became visible after the instrument was fixed.

## Why this guard refuses ALL of them, where the kotlin guard keeps some

The kotlin guard keeps function-typed properties because the store records `return_type` for them
(6,688 of 8,620) and `val f: () -> Unit` really is invocable.

**Rust's store records no type for these symbols at all**: 0 of 1,498 properties carry a `return_type`,
0 carry `parameters`. There is no type evidence to keep anything on. But there IS structural evidence
to refuse on, and it is stronger than a missing type — the analyzer's own emission site proves the
symbol is a `field_declaration`. A field is callable only through an `Fn` trait bound, which the
analyzer does not record.

Measured independently before writing the guard:

```
distinct rust call-target properties: 163
  declared as a callable field type : 0     (fn(, impl Fn, Box<dyn Fn>, &dyn Fn, Rc<dyn Fn>, Arc<dyn Fn>)
  declared as a plain field         : 163
  unreadable                        : 0
```

## Result — measured

```
RESULT scanned=1811 withdrawn=1811
RESOLVED 20608 -> 18797 (delta -1811)
MARKER ROWS 1811
IDEMPOTENT 2nd run withdrawn=0
```

Withdrawal is **marked, not deleted**: each row keeps source, spelling and line and gains
`bindingPolicy = 'withdrawn-rust-calls-to-struct-field'` plus `withdrawnFieldName`,
`withdrawnFieldOwner` and `withdrawnAt`. It refuses rather than rebinding because the true target
(`str::len`) is in the standard library and is not in the corpus — there is nothing to rebind TO.

## The guard-to-checker discipline this establishes

A guard and its checker are two instruments and **either can be wrong**. Here the checker was wrong,
the store was wrong, and the guard was right. The sequence that found it was:

1. Apply the guard on a copy → `withdrawn=1811`.
2. Re-measure with the existing checker → `calls WRONG` stayed **0**, decided fell 9,562 → 7,751.
3. **A fall in decided with no fall in WRONG is the signature of an instrument that cannot see the
   defect it is being asked about.** That is what prompted fixing the checker.
4. With the corrected checker: before 1,749 WRONG, after 0.

## What remains open

1. `contains` (2,128 unverifiable), `imports` (95) and `implements` (21) are still undecidable by this
   instrument, unchanged.
2. The three remaining rust WRONGs are `references`/`instantiates` rows naming a type instead of a
   member — a separate defect from this one.
3. csharp has 55 `calls` rows bound to a `property`; the same treatment applies and is not yet done.
