# RUST — rebind field-calls that have a real same-file function (917 recovered)

Guard: `src/ast/rust-field-vs-method-rebind.ts` (`applyRustFieldVsMethodRebind`)
Wired: `src/ast/parallel-indexer.ts`, **BEFORE** `applyRustFieldCallRefusal`
Store: `.tmp-sa/rust/projects/ed767df5…/brain.db` (`complete`, 157 files)
Corpus: `.corpus3/rust-ripgrep`

## The defect, and the defect in my previous fix

`rust-calls-to-field-refusal` (last round) **withdrew all 1,811** field-call rows because for most of
them the true target is in the standard library, outside the corpus:

```
col1.len()   ->  bound to `len: usize` (globset/src/lib.rs:321)  — that is str::len
```

That was **correct but blunt**. Measurement shows a large recoverable minority: **1,138 of the 1,811**
rows have a **same-file function or method of the target's name**, so the binding can be MOVED rather
than discarded.

```
rust `calls` rows with a same-file callable of the target name   1,138
  exactly ONE candidate                                          536   <- unambiguous
  several, all sharing ONE signature AND ONE owner               381   <- duplicates
  several with genuinely different signatures                    221   <- refuse
                                                  RECOVERABLE = 917
```

## Why `owner` is NOT the discriminator here, unlike Java

In Java the field's owner identifies the method (984 of 1,098). **In Rust only 591 of 3,192 callable
symbols carry an owner at all**, so an owner rule would resolve almost nothing. What IS populated is
`parameters`, so the discriminator is that the candidates collapse to a **single signature**. Measured:
all 381 multi-candidate same-signature rows also share one owner, so they are duplicates rather than
overloads. **A rule copied from the java guard would have resolved 0 rows in Rust.**

## Ordering is load-bearing

The rebind must run **before** `applyRustFieldCallRefusal`, which clears every field-call binding. Run
the other way round, the refusal withdraws the recoverable rows with the unrecoverable ones.

```
REBIND scanned=1138 rebound=917 ambiguous=221
REFUSE scanned=894 withdrawn=894
RESOLVED 20,608 -> 20,608 -> 19,714
REMAINING calls->property 0
```

## Result — 917 correct bindings recovered

| | refuse-only (last round) | + rebind (this round) |
|---|---:|---:|
| rust `calls` resolved | 7,751 | **8,668** |
| rust `calls` WRONG | 0 | **0** |
| rust TOTAL wrong rate | 0.020% | **0.019%** |

The wrong rate is unchanged and the retained population grew by 917. That is the right shape: a rebind
that moved rows to wrong targets would show up as WRONG; a rebind that moved them nowhere would be
indistinguishable from the refusal.

## Verified at source

All **917** rebinds checked: **0** have a declaration line that is not `fn <name>`.

## Falsified — both arms

```
CORRECT : rebound=917 ambiguous=221 untouched=221
REVERTED: rebound=0   untouched=1811
RED   (must rebind): caught
GREEN (must keep)  : kept
LOAD-BEARING       : yes
PASS
```

## Limits

1. **221 rows are refused** — several candidates with genuinely different signatures and no arity
   recorded on the call, so picking one would be a guess.
2. **894 rows are still refused** by the field-call guard: no same-file function exists, so the true
   target (usually `std`) is outside the corpus and there is nothing to rebind to.
3. This is a **within-file** correction; the javac-style file-FQN oracle cannot see it even in
   principle, so the evidence is the source reading above.
