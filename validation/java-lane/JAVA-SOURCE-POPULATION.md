# JAVA — SOURCE-POPULATION AXIS B VERIFICATION

Checker: `validation/java-lane/verify_java_source_population.py`
Falsifier: `validation/java-lane/falsify_java_source_checker.py`
Store: `.tmp-java-lane/bb-ship/projects/4b7814a78b4e58e9ba73b03da7f0eec7f460d866/brain.db` (`complete`)
Corpus: `.corpus2/guava` (3,254 `.java` files)

## Why a second Java instrument exists

The javac constant-pool oracle is strictly better than any text check for `calls` and `instantiates`,
because it knows the owner javac actually resolved. But it only decides rows at **call sites that carry
a line table entry** — 8,266 of the **282,031** Java-source resolved rows, i.e. **2.9% coverage**.

Under the owner's correction, 2.9% is a bound, not a rate. This instrument covers the other seven
types structurally, and the two instruments are reported separately rather than blended.

## Result — 1 WRONG of 196,029 decided

| | value |
|---|---:|
| `brain_relationship` total | 807,197 |
| resolved | 304,644 |
| Java-source resolved | 282,031 |
| **examined (the 7 source-decidable types)** | **204,958** |
| **decided** | **196,029** |
| **WRONG** | **1 (one)** |
| **wrong rate** | **0.001%** |
| UNVERIFIABLE | 8,929 (4.36%) |

| type | resolved | OK | WRONG | UNVER | decided | rate |
|---|---:|---:|---:|---:|---:|---:|
| contains | 94,119 | 85,194 | 0 | 8,925 | 85,194 | 0.000% |
| references | 83,877 | 83,876 | **1** | 0 | 83,877 | 0.001% |
| uses | 15,993 | 15,993 | 0 | 0 | 15,993 | 0.000% |
| imports | 8,490 | 8,490 | 0 | 0 | 8,490 | 0.000% |
| extends | 1,903 | 1,899 | 0 | 4 | 1,899 | 0.000% |
| implements | 523 | 523 | 0 | 0 | 523 | 0.000% |
| exports | 53 | 53 | 0 | 0 | 53 | 0.000% |

`calls` (67,764) and `instantiates` (8,438) are **not** judged here — they belong to the javac oracle,
which after the C1 refusal stands at **26.27%** on its own 6,240-row reach. The two numbers are not
comparable and must not be averaged: one is a text check over 196k rows, the other an owner-resolution
oracle over 6k.

## The two controllability failures found in this instrument

### 1. Corpus-root prefix — 58% false UNVERIFIABLE on the first run

The first run reported `source-unreadable` for **119,764 of 204,958** rows. The store's `relative_path`
is `guava/src/...`, so the corpus root must be `.corpus2/guava`, not `.corpus2/guava/guava/src`. A
wrong root turns every row into "cannot read the file", which reads as UNVERIFIABLE and would have
silently capped this instrument at 42% coverage. Caught because 58% unverifiable is not a plausible
shape for a clean store.

### 2. The control was scoring by arithmetic instead of by verdict

The first control reported **151 false passes of 300**. It was counting a plant as caught only if the
global WRONG total rose. For `contains`, repointing a row breaks the owner link, so the checker returns
**UNVERIFIABLE** — a refusal to vouch, which is not a false pass. Corrected to read each planted row's
own verdict:

```
PLANT-TARGET: planted 300 · caught-as-WRONG 149 · refused-as-UNVERIFIABLE 150 · STILL-OK 1
              (of which 1 explained by same-named lexical candidates, 0 unexplained)  PASS
PLANT-TEXT:   planted 300, caught 300, FALSE-PASS 0  PASS
```

### 3. The one survivor class, measured and stated rather than tuned away

A plant that moves a `references` row to a **different symbol carrying the same name, declared in the
row's own file** survives (`LinkedListMultimap.java:178` → `V`; `Maps.java:885` → `AsMapView`). The
checker judges `references` by name presence, and java binds such a name to the file-local declaration.

I measured the population before deciding whether to model lexical scoping:

| | rows |
|---|---:|
| `references`/`uses` rows | 99,870 |
| cross-file | 28,978 |
| cross-file **while the source file declares that same name** | **52** |

A lexical-preference rule would touch **52 rows — 0.05% of the type** — and risks mis-binding the
legitimate cross-file majority. It is recorded as a stated limit. Inventing a rule for 52 rows to make
a control green would be the defect, not the fix.

## What actually strengthens the instrument

Because a bare "the name is on the line" check is a spell-check, `references`/`uses` now also verify
**package locality**: when the occurrence is a qualified member access (`Integer.MAX_VALUE`,
`CaseFormat.LOWER_UNDERSCORE`), the qualifier is a **type** and names exactly one package. If the target
lives in a different package, nothing in the source text can make the binding right. That is the same
structural move the Go checker uses (qualifier → import path → expected directory), and it produced the
single WRONG this instrument reports.

## Limits

1. **`contains` is decided by owner link only** (85,194 of 94,119). The remaining 8,925 have no owner
   link on the row and are UNVERIFIABLE rather than wrong.
2. **Lexical scoping is not modelled**, deliberately — see the 52-row measurement above.
3. **Overload and receiver-static-type selection are not checked.** This instrument proves a name is
   present, correctly imported, and in a package the qualifier names; it does not prove the *particular*
   overload was chosen.
4. **One corpus.** Guava, 3,254 files. `calls`/`instantiates` are the javac oracle's business.
5. The oracle is the corpus. `brain_symbol` supplies identity (name, file, line, kind, owner) and never
   a verdict — three lanes this campaign built an oracle from `brain_symbol` itself and could not fail.

## END-TO-END PROOF THROUGH THE SHIPPED BINARY

The numbers above were first measured on a store COPY. A store copy is not the pipeline, so the
shipped `dist/` was rebuilt (with zero indexers alive, per standing rule 4) and guava was re-indexed
through `./bin/bb index .corpus2/guava --no-setup` with no instrumenting code anywhere.

The pipeline's own log lines, verbatim:

```
java super self-binding refused {"scanned":1245,"withdrawn":1165,"kept":80}
  super self-binding: withdrew 0 of 80 scanned, 80 genuine dispatch kept
java static-receiver rebind: bound 3997 of 31762 scanned
  (overload refused 5845, receiver not a type 2535, receiver ambiguous 479, already correct 3751)
java untyped-receiver refusal: refused 3662 of 4643 scanned
  (receiver is a type 981, no receiver 27876)
```

`refused 3,662 of 4,643 scanned` is **exactly** what the store-copy measurement produced, so the wiring
is live rather than merely present — the `S-8` class (built, never rebuilt) does not apply here.

Store facts confirming it wrote rather than logged:

| | value |
|---|---:|
| rows carrying `refused-java-untyped-receiver-member` | **3,662** |
| edges / resolved | 807,197 / 300,997 |
| source-population re-measure on THIS store | 1 WRONG of 196,029 — **identical to the copy** |

The re-measure reproducing the copy exactly is the strongest available evidence that the fix is
deterministic and that the store copy was a faithful stand-in.
