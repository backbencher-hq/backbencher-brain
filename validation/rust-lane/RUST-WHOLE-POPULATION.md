# RUST — WHOLE-POPULATION AXIS B VERIFICATION

Checker: `validation/rust-lane/verify_rust_whole_population.py`
Falsifier: `validation/rust-lane/falsify_rust_checker.py`
Store: `.tmp-sa/rust/projects/ed767df5f89a22d7f40724b8aa3db46379a6c053/brain.db` (status `complete`, 157 files)
Corpus: `.corpus3/rust-ripgrep` (ripgrep)

## Result — 3 WRONG of 16,498 decided

| | value |
|---|---:|
| **examined, Rust-source rows** | **18,743** |
| **decided** | **16,498** |
| **WRONG** | **3** |
| **wrong rate** | **0.018%** |
| UNVERIFIABLE | 2,245 (11.98%) |

The published figure was **1.36% (303/22,345)** — measured on a *different store* whose
`brain_index_status` is `partial` (156 of 157 files, `.tmp-small-langs/bb-data-rust`). On the complete
store the rate is **0.018%, roughly 75× lower**.

| type | resolved | OK | WRONG | UNVER | decided | rate |
|---|---:|---:|---:|---:|---:|---:|
| calls | 9,562 | 9,562 | 0 | 0 | 9,562 | 0.000% |
| contains | 3,808 | 1,680 | 0 | 2,128 | 1,680 | 0.000% |
| uses | 2,904 | 2,904 | 0 | 0 | 2,904 | 0.000% |
| references | 990 | 987 | **2** | 1 | 989 | 0.202% |
| instantiates | 652 | 651 | **1** | 0 | 652 | 0.153% |
| decorates | 548 | 548 | 0 | 0 | 548 | 0.000% |
| mixes_in | 141 | 141 | 0 | 0 | 141 | 0.000% |
| overrides | 22 | 22 | 0 | 0 | 22 | 0.000% |
| imports | 95 | 0 | 0 | 95 | 0 | n/a |
| implements | 21 | 0 | 0 | 21 | 0 | n/a |

`imports` (95) and `implements` (21) are entirely UNVERIFIABLE: Rust's `use` statements name *modules and
items by path*, not a lexical identifier that appears on the import line in the way Java/TS do, so this
instrument cannot decide them. They are reported as undecidable rather than as clean.

## The three WRONG rows, verified at source

```
crates/ignore/src/lib.rs:476   pub fn or(self, other: Self) -> Self {   bound to `Match`
crates/globset/src/glob.rs:130  fn from_str(glob: &str) -> Result<Self, Self::Err>   bound to `Glob`
crates/globset/src/glob.rs:131  Self::new(glob)   bound to `Glob`
```

The first is unambiguous: the string `Match` **does not occur** on line 476 at all (`grep -c` → 0), so a
`references` row claiming that line names `Match` is refuted by the text itself. The other two are
`Self::`-qualified impl members, where the row's own line does not name `Glob` — the store bound the
containing type rather than the method.

## Rust's call syntax, and why it differs from TypeScript's

This checker was derived from the TypeScript one and the call-shape test had to be *re-derived*, not
copied. Rust call shapes are `f()`, `f::<T>()`, `f!(...)` (macro), and method `.f()`. A trailing `?` in
Rust is the **try operator applied to a result** (`foo()?.bar`), so `f?` is *not* a call — the exact
opposite of TypeScript, where `f?.()` is an optional call.

| language | accepted call followers | the trap |
|---|---|---|
| Kotlin | `(`, `<`, `{` | trailing lambda `f { }` is a call |
| TypeScript | `(`, `<`, `` ` ``, `?`+`(`, `!`+`(` | `f?.()` and `f!()` are calls |
| Rust | `(`, `<`, `!`, `:` | `f?` is the try operator, **not** a call |

Three languages, three different answers to "is this invoked here". A checker that copies another
language's answer silently mis-scores; this is why each one is derived and then falsified.

## Control — PASS

```
baseline: 3 wrong of 16,498 decided
PLANT-TARGET: planted 300 · caught-as-WRONG 239 · refused-as-UNVERIFIABLE 60 · STILL-OK 1
              (1 explained by same-named lexical candidates, 0 unexplained)  PASS
PLANT-TEXT:   planted 300 · rows that stopped reading OK 300 · FALSE-PASS 0  PASS
PASS — every planted row was caught at the checker's OWN judged positions.
```

The single survivor is a plant moved to a **same-named symbol declared in the row's own file**, which the
checker accepts because Rust binds such a name lexically. It is classified EXPLAINED and reported rather
than tuned away — the same treatment the Java lane's 52-row measurement received.

## Limits

1. **`imports` and `implements` are entirely undecidable here** (116 rows) — Rust path-based imports do not
   reduce to "the name appears on the import line".
2. **`contains` is decided by owner link only** (1,680 of 3,808); 2,128 have no owner link.
3. Name-presence plus invocation-shape is necessary, not sufficient: no trait-method resolution, no
   overload selection, no receiver-static-type check.
4. One corpus (ripgrep, 157 files). The previous 1.36% came from a **partial** store and is superseded.
5. The oracle is the corpus. `brain_symbol` supplies identity only and never a verdict.
