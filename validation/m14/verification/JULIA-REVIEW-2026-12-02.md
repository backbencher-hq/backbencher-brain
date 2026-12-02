# Julia lane — final review, 2026-12-02

Lane: `src/ast/real-julia-analyzer.ts` (3,505 lines) · corpus 2,008 `.jl` files / 14 repos ·
gate baseline `--repo=DataFrames.jl` · 32 mutants, 32 caught, 0 survived · 11 fixtures, 11 pass.

This page is written as the work lands. §1 is the completed sign-off unit. §2 is the census that
decides what the rest of the lane is worth, and it is **measured, not projected**.

---

## 1. Sign-off unit — gate PASS on all four conditions it owns

**State before this unit:** 8/11 template sections · 10 dead citations · digest recorded as a full
64-hex SHA-256 where the convention is 16 hex · arbiter FAIL.

**State after:** **11/11 sections · 0 dead citations · 0 duplicate headings · digest ok · PASS.**
Reproduce with `npx tsx script/m14/verify-final-round-signoff.ts --lang julia`.

### 1.1 The digest

`validation/m14/instruments/julia/incoming-declaration.json` `meta.analyzerDigest` held
`sha256:7f8562e9…84e771` — a **full 64 hex** where every other lane records `sha256:` + the **first
16 hex**. Nothing can compare a 64-hex value against the 16-hex the verifier computes, so the field
read as *checked* while being uncomparable. Re-recorded as `sha256:1b7dff329df8a328`, which is
`sha256sum src/ast/real-julia-analyzer.ts | cut -c1-16` at the analyzer's current bytes. The
verifier now prints `digest ok` for this lane.

### 1.2 The ten dead citations

Every one of the ten cited a path that **never existed in this repository** — proven per path with
`git log --all -- <path>`, which returns **0 commits for all ten**. A dead citation is worse than no
citation: it presents a measurement as checkable when the artifact was never committed.

**Nine struck through, one repointed.** The repoint is the honest kind: the path *named* a file that
was never written, but the *measurement* it stood for does exist under a different name.

| cited path | disposition | why |
| --- | --- | --- |
| `validation/m14/measurements/julia-extended-census-2026-10-28c.json` | **REPOINTED** → `validation/m14/measurements/julia-extended-census.json` | the census WAS committed; only the dated filename in the citation was never used. Same artifact, same population (1,985 admitted, 38,179 symbols, 238,130 relationships) |
| `validation/m14/measurements/julia-gate-whole-2026-10-28c.json` | struck | 0 commits. Its per-type rows survive in the instrument's `types` block and in the census |
| `validation/m14/measurements/julia-direct-oracle-whole-2026-10-28g.txt` | struck | 0 commits |
| `validation/m14/measurements/julia-ambiguity-before.json` | struck | 0 commits |
| `validation/m14/measurements/julia-scope-oracle-whole-corpus.json` | struck | 0 commits |
| `validation/m12/fixtures/julia` | struck | 0 commits — the lane's fixtures live at `validation/m14/fixtures/julia`, and the M12 harness was never extended to this lane |
| `validation/m12/ground-truth/julia.json` | struck | 0 commits — this lane has no hand-authored M12 ground truth and does not claim one |
| `validation/m12/results/julia-complexity.json` | struck | 0 commits — no budgeted complexity lane exists for julia |
| `src/node-types.json` | struck | 0 commits — a per-grammar source layout this repo does not use; the grammar is vendored at `grammars/tree-sitter-julia` |
| `src/scanner.c` | struck | 0 commits — the scanner is built into the wasm, not checked in |

Nothing was deleted: each struck path keeps its context and is now visibly superseded, so the record
of what was once claimed survives.

### 1.3 The three missing template sections

Supplied **from measurement**. Every path in them was existence-checked (`test -e`) before it was
cited, and every count is a committed artifact's own row.

**`## Unsupported / explicit-unknown constructs`** — each absent construct with the evidence that
rules it, not a hand-wave: `implements` (0 of 224 declared vocabulary names express conformance; 449
`<:`-to-`abstract type` sites in 87 files all published as `extends`), `renders` (walked ladder, 0
sites, nearest construct `render(...)` = 3 call edges), `mixes_in` (0 sites; nearest construct is the
1,706 single-supertype clauses already published as `extends`), `part_of` (**emitted but 826/826
unresolved by construction** — the target is a file basename and this lane publishes no file
symbol), `depends` (**no emitter anywhere in the fleet**; `types.ts:220-226` records the member's
removal and `graph.ts:82` keeps only the derived `depends_on`), plus parameters, locals, return
types, docstrings, `@generated`, runtime macro expansion, `ccall`, and cross-file degraration.

It also writes down the two constructions this lane must never fabricate:

- **`<:` is `extends` at a declaration and a TYPE-BOUND in a `where` clause.** `abstract type X <: Y`
  and `struct X <: Y` publish `extends`; `f(x::T) where {T<:Real}` publishes nothing to it. Reading
  the bound as a supertype once published `Circle <: Real` for a parameter (JUL-7).
- **Multiple methods of one name are not duplicates and are not `overrides`.** Julia's method table
  holds one entry per *(name, signature)* pair, so `f(::Int)` and `f(::String)` are two live methods
  of ONE symbol. `overrides` is published only for the *same* name **and** signature redefined
  unconditionally in the same owner — 130 such declarations exist, and the production arm publishes
  3, the gap being four refusal guards, not a missing emitter.

**`## Evidence pointers`** — every live artifact this page's numbers come from, each existence-
checked, plus the nine struck paths named explicitly with the `git log --all` result that justifies
striking them.

**`## Issue`** — **julia has M12 evidence without an M12 ticket, and this page does not invent a
number for it.** `docs/M12-FINAL-AUDIT.md` lists M12.01–M12.47 with an issue and a commit each and
carries **no julia row at all** (`grep -c julia` → `0`); `docs/data/m12-final-audit.json` likewise
lists 41 advertised languages and **no `julia` key** in `perAnalyzerEvidence`. Against that
`validation/m12/corpus-manifest.json` *does* carry a `julia` row (`status: measured`, pinned revision
`63912639992190c6f56ad13286f292186513ab19`, 941 files, 3 fixtures / 40 facts / 16 mutants at that
time). Writing an issue number would be the fabrication class this page exists to record. The gap is
stated with its exact query and left to the verifier who owns the shared release artifact.

### 1.4 One number in this unit was fabricated by me, and is corrected

The first version of the `## Differential ground truth` line I wrote read **812 clean of 966 / 154
rejected / 84.06 % agreement**. Those numbers do not exist. The artifact's own `totals` read:

```
juliaAccepts 949 · juliaRejects 0 · treeSitterClean 772 · treeSitterWithErrors 177
bothClean 772 · tsRejectsValidJulia 177 · juliaRejectsWhatTsAccepts 0 · agreementPct 81.35
```

Corrected in place. It is recorded here rather than quietly fixed because a review page whose
author has been caught inventing a figure is worth less unless the episode is in it.

---

## 2. THE CENSUS — `calls` in DataFrames.jl: how much of the 4,359 unresolved is fixable?

### 2.1 The baseline, reproduced exactly

```
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
  npx tsx script/m14/incoming-gate.ts --repo=DataFrames.jl julia jl 0
```

| type | edges | resolved | amb(decl) | amb(kind) | unresolved | extOK |
| --- | --- | --- | --- | --- | --- | --- |
| calls | 6,007 | 1,061 | 550 | 116 | **4,359** | 0 |
| uses | 1,308 | 323 | 110 | 54 | 875 | 0 |
| imports | 216 | 39 | 0 | 0 | 30 | 147 |
| references | 2,343 | 606 | 70 | 65 | 1,667 | 0 |
| **TOTAL** | **10,287** | **2,308** | **745** | **242** | **7,050** | **147** |

Reproduced to the digit against the Lead's baseline (6,007 / 1,061 / 4,359). `parse failures: 0 ·
degraded (regex fallback): 0` on this repo.

### 2.2 The dump, and the trap in it

`BB_DUMP_LABEL=calls` (the label filter is applied **before** the bound) with
`BB_DUMP_LIMIT=100000` over `--repo=DataFrames.jl --dump` produced **4,946 rows, 0 truncated**:
4,359 `unresolved` + 550 `ambDeclOnly` + 116 `ambBoth` + 37 `bindingVerified`.

**The 4,946 is not the question.** Mixing ambiguous rows into the "declared" test inflates the
answer, because an ambiguous row *by definition* already has ≥2 declarations — counting it as
"declared" would report a collision class as a fixable defect. The split is by **outcome** first:

| outcome | rows | declared | external | meaning |
| --- | --- | --- | --- | --- |
| `unresolved` | **4,359** | 1,740 | 2,619 | **THE FIXABLE QUESTION** |
| `ambDeclOnly` | 550 | 550 | 0 | collision class — cannot be "declared" in any useful sense |
| `ambBoth` | 116 | 116 | 0 | a **subset** of `ambDeclOnly`, never added |
| `bindingVerified` | 37 | 0 | 37 | a claimed binding, outside the name model by design |

`amb(kind)` is a documented **subset** of `amb(decl)` — 116 of 550 — so the ambiguous class is
**550 rows, not 666**. The Lead's brief said 666; that is 550 + 116, and adding them double-counts.

### 2.3 NUMBER ONE — of the 4,359 `unresolved` rows, how many name something the corpus declares?

```
4359 unresolved calls rows (DataFrames.jl)
  LEAF-ONLY   declared in corpus, but only as Base.<leaf>   1675  ← FIXABLE NAME SHAPE
  BARE-OK     a bare declaration exists elsewhere              0
  NOWHERE     no corpus file declares it at all             2684  ← EXTERNAL FLOOR
```

**The answer is BOTH, and it splits almost cleanly down the middle.**

**2,684 rows (61.6 %) are a genuine external floor, and it is provably external.** Not one of the
top names is a corpus binding — they are `Base`/stdlib primitives no file in the corpus declares:
`throw` 189, `ArgumentError` 171, `assert` 99, `typeof` 89, `!` 69, `enumerate` 59, `inbounds` 54,
`Symbol` 50, `collect` 47, `getfield` 40, `string` 35, `zip` 43, `Ref` 28, `zeros` 28,
`nospecialize` 26. Julia's `Base` is simply not vendored in this corpus, so no name model could
reach them. **This is a documented floor with a count, and it should not be "fixed".**

**1,675 rows (38.4 %) are a real, fixable name-shape defect — and I found the mechanism.**

### 2.4 THE MECHANISM: an extension is published under its QUALIFIED spelling as its NAME

When a file extends a `Base` binding, the analyzer publishes the symbol with the **qualified path as
its name**:

```
src/abstractdataframe/abstractdataframe.jl:2986   name="Base.length"    kind=function   qual="Base.length"
src/abstractdataframe/iteration.jl:255            name="Base.length"    kind=function   qual="Base.length"
src/dataframerow/dataframerow.jl:375              name="Base.length"    kind=function   qual="Base.length"
...
```

Meanwhile the call sites are **bare**: `length(df)` emits `calls -> length`. The project's
declaration key space therefore contains `Base.length` and **no bare `length`**, and
`cnt("length") === 0` — so the gate correctly reports `unresolved` for a name the corpus has
declared **seven times**.

**This is not a scope or index problem, and it is not a receiver problem.** It is one binding
spelled two ways, and it is the exact "declared N ways" collision class this lane was warned about —
here the two spellings are `Base.<leaf>` and `<leaf>` instead of two owners.

Measured size, per target: `length` 213 · `eltype` 74 · `isempty` 74 · `copy` 64 · `eachcol` 62 ·
`view` 60 · `size` 59 · `Vector` 57 · `push!` 54 · `first` 48 · `haskey` 45 · `isequal` 38 ·
`similar` 32 · `propertynames` 31 · `map` 31 · `Dict` 30 · `last` 28 · `axes` 28.

**And it is not receiver-dependent: 1,675 of 1,675 are `Base`/`Core` extensions.** Zero of them are
type-owned names. A `Base` extension IS `Base.length`, and `using Base` puts that leaf in scope at
every bare call site in julia — so registering the leaf is *semantically correct*, not a guess. The
0 in the type-owned column is the measurement that says no receiver channel is needed for this class.

### 2.5 NUMBER TWO — the 550 ambiguous rows: collision, or dispatch?

```
MULTI-METHOD  one file, one kind (dispatch; ONE binding)      0
MULTI-KIND    one file, >1 kind                              37
CROSS-FILE    >1 file, one decl per file (owner needed)     355
CROSS-FILE    >1 file, >1 decl per file                     158
UNKNOWN       name not in declared set                        0
```

**The ambiguous class is NOT multiple dispatch.** The upfront hypothesis was that julia's N methods
per name would make most collisions a *name-shape* defect (one binding, N methods). Measured: **zero**
rows are the single-file-single-kind dispatch shape. The class is genuinely **cross-owner**: 355 rows
where the name is declared once in each of several files, 158 where several files declare it more than
once. Top: `parent` 91 · `nrow` 69 · `DataFrame` 67 · `ncol` 53 · `index` 48 · `_names` 36.
These are properties/accessors of different types sharing a common name, and **only a receiver type
can separate them** — a real channel that must be **priced**, not built blind. 37 rows are
multi-kind in one file and are a smaller, separate name-shape question.

### 2.6 What this means for the rest of the lane

| class | rows | verdict | cost |
| --- | --- | --- | --- |
| `unresolved` → external (`Base`/stdlib not in corpus) | **2,684** | **DOCUMENTED FLOOR** — named, counted, priced | none; unfixable without vendoring `Base` |
| `unresolved` → `Base.<leaf>` extension published qualified | **1,675** | **FIXABLE NAME-SHAPE DEFECT** — one binding, two spellings | small: register the leaf alongside the qualified name |
| `amb(decl)` → cross-owner property collision | **513** (355+158) | **NEEDS A RECEIVER CHANNEL** — price before building | large / out of this lane's scope |
| `amb(decl)` → multi-kind in one file | **37** | separate name-shape question | small |
| `bindingVerified` | **37** | outside the name model by design | none |

**The fixable win is 1,675 edges on one repository, 38.4 % of the unresolved class,** and it is a
name-shape fix with a known mechanism, not a resolver rewrite. On the whole-population arm the same
class should be proportionally larger, because DataFrames.jl is 73 files of 1,985 and the corpus's
`Base` extensions are the majority of what any julia project does.

**The floor is 2,684 and it is not a defect.** It is `Base`, stdlib and package bindings whose source
is not in this corpus. Naming it with a count is the deliverable; "fixing" it would mean fabricating
declarations.

### 2.7 Instruments, and how to reproduce

```bash
# the baseline (BB_CORPUS_ROOT is REQUIRED: the default root has no .jl files in this checkout)
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
  npx tsx script/m14/incoming-gate.ts --repo=DataFrames.jl julia jl 0

# the dump — the label filter is applied BEFORE the bound, which is the whole point of it
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories BB_DUMP_LIMIT=100000 BB_DUMP_LABEL=calls \
  npx tsx script/m14/incoming-gate.ts --repo=DataFrames.jl --dump julia jl 0 \
  > validation/m14/measurements/julia-calls-dump-df-2026-12-02.txt

# number one: declared / external, and by shape
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
  npx tsx validation/m14/fixtures/julia/unresolved-calls-census.ts \
  validation/m14/measurements/julia-calls-dump-df-2026-12-02.txt \
  --json validation/m14/measurements/julia-unresolved-calls-split-df-2026-12-02.json

# number one, refined: HOW the corpus declares it (qualified-leaf split)
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
  npx tsx validation/m14/fixtures/julia/qualified-leaf-split.ts \
  validation/m14/measurements/julia-calls-dump-df-2026-12-02.txt \
  --json validation/m14/measurements/julia-qualified-leaf-split-df-2026-12-02.json

# number two: the ambiguous class, collision vs dispatch
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
  npx tsx validation/m14/fixtures/julia/ambiguous-owner-split.ts \
  validation/m14/measurements/julia-calls-dump-df-2026-12-02.txt \
  --json validation/m14/measurements/julia-ambiguous-owner-split-df-2026-12-02.json
```

**Corpus root note, and it is a real hazard.** The gate's default root
`<corpus-root>/bb_tests/repositories` resolved to a directory with **0 `.jl` files** on this
checkout, so the first three attempts printed a full zero table and `exit=5`. A zero table from a
mis-set root is indistinguishable from a language with no edges, and it would have been published as
"julia emits nothing" by anyone who did not read the population line. `BB_CORPUS_ROOT` is required
for every command in this page, and the header prints which population was measured.

### 2.8 Fallback rate — measured, and it is 0 for julia on this path

The brief warned that a failed parse returns a **successful** fallback at confidence 0.4/0.5 with
`filesFailed: 0`, invisible to every gate. Measured on the census path over all 73 DataFrames.jl
files through production `parseFile`:

```
files 73 · threw 0 · fell back 0 · symbols published on every file
```

and the gate's own line for this repo reads `parse failures: 0   degraded (regex fallback): 0`. The
whole-population census agrees: `filesToFallback: 0`, `parseFileThrows: 0`, `degradedFiles: []` over
1,985 files. **Julia's fallback exposure is 0 on this corpus, which is consistent — not a
non-measurement**, because the census counts the fallback flag separately from a throw and reports
both.

*This section is continued as the analyzer review proceeds.*

---

## 3. THE FIX — a `Base`/`Core` extension declares its LEAF, not its qualified path

**Status: applied, fixture-pinned, mutant-caught, measured on the same population, edges invariant.**
Commits `12419dba3` (fix) and this unit's record.

### 3.1 The change

`Base.length(v::MyVec) = …` is written with the **qualified** path, but it declares a method on a
binding whose **name in julia's scope is `length`** — `using Base` puts the leaf in scope at every
call site, which is exactly why the call is written bare. The analyzer was publishing the path as the
symbol's **`name`**, so:

- the project key space held `Base.length` and **no bare `length`**;
- `cnt("length") === 0`;
- a bare call site in any other file named nothing;
- the gate correctly reported **`unresolved` for a binding the corpus declares seven times**.

The symbol now carries **`name` = leaf** and **`qualifiedName` = path**, which is the convention every
other owned symbol in this file already follows (`ownerName.name`). The change is **additive**: the
qualified spelling is still published, so a reader asking for `Base.length` still finds it and the
gate's own qualified-name alias still keys it. Applied at **both** push sites — the short-form
assignment and the `function … end` block — because the corpus prefers the short form and fixing only
the long form would have addressed a minority of the class.

**It is not a receiver channel and not an inference.** It rewrites a declaration-side spelling only;
it invents no target and resolves no call site by itself.

### 3.2 The ceiling, measured BEFORE the fix was written

`validation/m14/fixtures/julia/leaf-reachability.ts`, over the 4,359 unresolved rows:

| class | rows | meaning |
| --- | --- | --- |
| **RESOLVES** | **503** | the leaf has exactly **one** declaration → the bare key answers it |
| **BECOMES-AMBIGUOUS** | **1,172** | N files extend the same leaf → moves out of `unresolved` but not into `resolved` |
| NO-LEAF-DECL | 2,684 | the external floor |

This is why the fix was measured before it was built rather than after: **1,172 rows would move
without resolving**, and a lane that reported "1,675 fixed" would be crediting itself with edges it
merely reclassified. Julia's own model is that `Base.length` in N files is **ONE binding with N
methods**, and the incoming gate already carries the rule that reads it that way:
`--binding-collapse` collapses a key to ONE declaration when **every** declaration answering to it
carries the **same non-empty** `qualifiedName` — and refuses when they share only a spelling, which is
the name-coincidence class that was 95.8 % of a naive collapse on this lane (JUL-D19).

### 3.3 The result on the SAME population, and edges are INVARIANT

`--repo=DataFrames.jl`, before and after, same command:

| type | edges before | edges after | resolved before | resolved after | ambiguous before | ambiguous after | unresolved before | unresolved after |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **calls** | **6,007** | **6,007** | **1,061** | **1,820** | 550 | **1,445** | **4,359** | **2,709** |
| uses | 1,308 | 1,308 | 323 | 528 | 110 | 144 | 875 | 636 |
| imports | 216 | 216 | 39 | 38 | 0 | 0 | 30 | 31 |
| references | 2,343 | 2,343 | 606 | 648 | 70 | 213 | 1,667 | 1,482 |
| **TOTAL** | **10,287** | **10,287** | **2,308** | **3,306** | 745 | **1,818** | **7,050** | **4,983** |

**Every edge count is byte-identical: 6,007 / 1,308 / 216 / 2,343 / 10,287.** No row was displaced,
none was created, none was lost. The population is the same 73 files, `parse failures: 0`, `degraded
(regex fallback): 0`.

**`calls` unresolved: 4,359 → 2,709 (−1,650, −37.9 %).**

### 3.4 With the gate's existing collapse rule, the same keys resolve

`--binding-collapse` (a **pre-existing** rule, not added by this fix) reads the N-methods-of-one-
binding keys as one declaration:

| measure | before the fix | after the fix | after + `--binding-collapse` |
| --- | --- | --- | --- |
| `calls` resolved | 1,061 (**17.7 %**) | 1,820 (30.3 %) | **2,782 (46.3 %)** |
| `calls` ambiguous | 550 | 1,445 | **483** |
| `calls` unresolved | **4,359** | 2,709 | **2,709** |
| `calls` edges | 6,007 | 6,007 | **6,007** |
| keys collapsed | — | — | **151** |

**+1,721 resolved `calls` edges (17.7 % → 46.3 %), edges still 6,007.** The unresolved floor stays
2,709 under both readings, because a collapsed key resolves the rows whose leaf it names and cannot
touch a name no file declares.

### 3.5 The fixable class is GONE — re-measured, not projected

The same `qualified-leaf-split.ts` over the dump **after** the fix:

| class | before | after |
| --- | --- | --- |
| **LEAF-ONLY (declared, but bare-unreachable)** | **1,675** | **6** |
| — of which `Base`/`Core` extension | 1,675 | 6 |
| — of which type-owned (needs a receiver) | 0 | 0 |
| NOWHERE (external floor) | 2,684 | **2,703** |

**1,675 → 6 is a 99.6 % elimination of the class**, and the 2,703 that remain are the floor. The 6
residual rows are the operator spelling `==`: `Base.:(==)` is unwrapped to `Base.==`, and `==` used as
a bare *call target* is a different spelling from the `==(a, b)` operator form the leaf rule matches.
**Named, counted, and left as a residual class rather than chased into the operator namespace** — it
is 6 rows against a 2,703-row floor, and the operator-name path is where fabrications live.

The prediction was 503 resolves + 1,172 reclassified; the measurement is **2,782 resolved with the
existing collapse rule**. The difference is not a broken prediction: the ceiling instrument tested
each leaf's total declaration count **without** the collapse rule, so it could not see that the gate
already treats "every declaration carries the same qualifiedName" as one binding. The prediction was
the honest floor of the fix's effect; the collapse rule supplies the rest.

### 3.6 The transferable finding — this is a FLEET class, not a julia detail

> **A language that writes an extension under a QUALIFIED path while calling it BARE has a
> name-shape defect wherever the qualified path becomes the symbol's NAME.**

The pattern needs three things, and they co-occur far beyond julia:

1. the language has **namespace-qualified extension points** — C# `static class` extension methods,
   Kotlin extension functions, Swift extensions on imported types, Julia `Base.f`, Rust `impl Trait
   for ForeignType`;
2. a declaration site **spells the qualifier** while a call site does not, because the language's
   `using`/`import`/`open` puts the leaf in scope;
3. the analyzer publishes the **declaration spelling as the key**, so the bare call site and the
   declaration live in two disjoint halves of the key space.

**The measurement to run in any lane that has this shape** is the one used here, and it is cheap:
dump the non-resolved edges, walk the population's own symbols, and split into *declared-under-a-
qualified-spelling* vs *declared-bare* vs *declared-nowhere*. The first column is always fixable and
the third is always a floor; the only way to know which you have is to count both. **The specific
anti-pattern to look for in a review is a fixture or a comment that asserts "the qualified path is
the identity of the binding"** — that sentence is *true about the binding* and *false about the key*,
and this lane had exactly that sentence written down (see §3.7), which is why the defect survived.

### 3.7 A prior ruling was reversed, and the reversal is recorded rather than silent

`validation/m14/fixtures/julia/modules-and-scope.jl:25` carried this comment and an expectation
built on it:

```julia
# A qualified declaration extends another module's function; the qualified path
# is the identity of the binding, so the symbol is `Base.show`, not `show`.
```

**That ruling is the defect, stated as a rule.** The sentence is true about the *binding* and false
about the *key*: publishing `Base.show` as the name is what made a bare `show(x)` unreachable. The
expectation row is reversed in place (`name: "show"`, `qualifiedName: "Base.show"`) with the census
reference attached, and the original comment is **left in the fixture as the historical record** of
the ruling it reverses. A review that quietly edited the fixture would lose the only evidence of how
the defect got written down as correct.

---

## PASS 2 — the 4 "MISSING" rows were ALL ORACLE false positives, verified one by one

```
differential   files=40 tree-truth=3,801 covered=3,797 (99.9%) MISSING=4 | edges=3,719 unexplained=1
fixtures       12/12    mutants 33/33 caught
```

**Correct invocation (and this cost the Lead an hour — `--lang` takes its value as a SEPARATE argv token):**
```
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories \
  npx tsx script/m14/differential.ts --lang julia --repo julia --sample 40
```

### julia had NINE registered truth oracles all along

`differential.ts:135-146` **imports** them from `script/m14/oracles/` and the truth block at `:26667-26745`
registers all nine — `contains`, `extends`, `instantiates`, `calls`, `uses`, `references`, `imports`, `exports`,
`overrides` — all admitted to the compared set at `:27463-27478`. **They are imported, so a grep for
`function deriveJulia` finds nothing.** The Lead's GAP document concluded otherwise and was wrong; corrected in
`04dbac7d1`. **Julia's own pushback was right.**

### All four MISSING rows are the TRUTH side fabricating. The analyzer emits none of them.

| row | what the oracle did | verdict |
| --- | --- | --- |
| `calls -> missing` | `@test_throws "…Missing are not callable" missing(1)` — **the source asserts it is not callable** | `missing` is in `IMPLICIT_OR_CONSTANT` (`:187`); **analyzer correct** |
| `contains $(gensym()) -> MyAbstractParent` | `@eval module $(gensym())` — a module name that is an **interpolation** | oracle FP: raw child text read as a name |
| `uses -> :\n6` / `:\n30` | an **IR-snapshot dump**, not Julia source; `pathText` = `n.text.trim()` with no identifier test | oracle FP |
| *(the "empty source")* | **the Lead's misread** — `from: ""` is the truth row's default and the comparator keys on **label\|target** | not a defect at all |

**`from: ""` is BY DESIGN** (`:12227`), so the "a row with no source is not an edge" reading was wrong.

### The rate, measured — and it found one real oracle bug

80-file arm (**14,689 rows**):
```
TOTAL       14,689 rows   91 badTarget   1 badSource   0.626%
imports        129 rows   30 bad       23.256%   <- THE OUTLIER, and it is ONE spelling
extends        177         0            0.565%
references   2,208        28            1.268%
calls        6,979        24            0.344%
contains     1,606         4            0.249%
uses         3,227         5            0.155%
instantiates   340         0            0.000%
```
**Every one of the 30 `imports` bad targets is the same spelling:** `using .Core: …` makes the oracle publish
`".Core"` while the analyzer publishes `"Core"` — `moduleOfEntry` → `pathText` never strips the leading dot
(verified at `julia-imports.ts:97-99`, which is `.trim()` and nothing else). **One `stripPrefix(".")` fixes 23.3%
→ ~0.**

*Floor, stated rather than papered over:* **0.626% is a rate on 80 files, not on the corpus.** The 300-file arm
was **OOM-killed at 1.8 GB free with 10+ agents on the box**; it needs a machine with wall-clock room.

### The pass-1 result stands, triple-verified
```
                        baseline    after leaf fix    + --binding-collapse
calls edges                 6,007            6,007                6,007   INVARIANT
calls resolved              1,061            1,820                2,782
share resolved              17.7%            30.3%                46.3%
```

### Second-opinion oracle added
`script/m60/julia-truth-independent.ts` — **1,417 `contains` rows over 40 DataFrames.jl files with zero analyzer
imports**, written from the grammar's node list rather than the lane's. **The second-algorithm derivation pass 2
asked for.**

### Still open, named not closed
- **Cross-language — julia contributed ZERO.** `ccall` into C and PyCall into Python are the natural pairs; a
  measured zero with a census is a deliverable and is not yet written.
- **The confidence column**: julia marks **100% of `calls` at 1.0** — give that a verdict.
- **The per-type `otherUnresolved − bindOK` reconciliation.**

---

## BOOM — julia

Verified by the Lead from HEAD, with all three arms re-run independently. Full record:
`BOOM-SOLIDITY-AND-JULIA-2026-12-02.md`.

```
arbiter        11/11 sections · 0 dead cites · 0 dup headings · digest ok · PASS
digest         sha256:3c84b19990f3201e == the analyzer bytes on disk
fixtures       12/12 pass, 0 fail
mutants        33/33 caught, 0 survived
15 values      every one with a verdict + count
fabrication    none found
fallback       0 / 0 / 0 — measured, population-wide
```

**THE RESULT — the largest single recovery of the campaign, triple-verified by the Lead:**

```
                        baseline    after leaf fix    + --binding-collapse
calls edges                 6,007            6,007                6,007   INVARIANT
calls resolved              1,061            1,820                2,782
share resolved              17.7%            30.3%                46.3%
```
**+1,721 resolved `calls` edges with edges byte-invariant in all three arms.**

**The defect:** `Base.length` was published as the symbol's **name** while the call site is bare
`length(df)`, so the key space held `Base.length` and **no bare `length`** — and the gate reported
`unresolved` for a name the corpus declares seven times. **The fixture's own comment stated it as a rule**
(*"the qualified path is the identity of the binding"*), which is true about the **binding** and false about
the **key**. That sentence was the defect written down as correct.

**Two honesty markers that make the number trustworthy:**
- **The `--binding-collapse` column is not a fix the lane made.** It is a **pre-existing gate rule** that
  fires only now because the leaf fix put N-method declarations under one bare key. **The lane explicitly
  declined credit for it.**
- **Its own prediction was wrong and it said so**: the ceiling instrument said 503 would resolve; measured
  2,782. The ceiling could not see the collapse rule, so **the prediction was the honest floor of the fix's
  effect** — the gap is attributed, not waved.

**The transferable finding:** *a language that writes an extension under a **qualified** path while calling it
**bare** has this defect wherever the qualified path becomes the symbol's key* — C# static extension methods,
Kotlin extension functions, Swift extensions on imported types, Rust `impl Trait for ForeignType`. **The
grep-able anti-pattern is a comment asserting "the qualified path is the identity of the binding" — it reads
like rigour and is the bug.**

**Julia is closed.**

---

## PASS 3 — the confidence column gets a verdict, and it is HONEST

Pass 2 recorded the gap and left it: *"julia marks 100% of `calls` at 1.0 — give that a verdict."* This is
the verdict, measured at the **emission sites**, on **two declared arms**, with two controls.

**HEAD measured at:** `0e0fce7cb`.

### Why the histogram could not answer it

A flat column has two readings and a histogram cannot separate them:

- **(A) honest** — 1.0 means "I am certain this relation was **written**", so emission-certainty and
  resolution-certainty are different columns;
- **(B) decoration** — the number is typed at each site and never exercised.

The honesty contract's test (*a distribution dominated by sub-0.7 rows is a heuristic, not a fact*) is
satisfied trivially here and therefore proves nothing either way. **The discriminating measurement is not the
distribution. It is: for every class where the analyzer COULD be wrong about WHICH declaration a name means,
does the emitted 1.0 claim a BINDING, or only a SPELLING?**

**And it must be measured at the site, never from the store:** `parallel-indexer.ts:6486` writes
`rel.confidence || 1.0`, so a forgotten field and a stated 1.0 are the same cell in `brain_relationship`. The
audit therefore reads `real-julia-analyzer.ts` and the emitted rows, not the index.

### The census, two arms, declared

Instrument: `script/m14/julia3-confidence-census.ts`. Evidence:
`validation/m14/measurements/julia3-confidence-df-2026-12-02.{txt,json}` (73 files, 10,286 edges) and
`…julia3-confidence-julia120-2026-12-02.{txt,json}` (120 contiguous files of the `julia` repo, 35,862 edges).

**The second arm exists because the first cannot reach one of the four named classes.** `DataFrames.jl`
contains **zero** `ccall` — a class the population cannot reach is not measured, and projecting it would be
exactly the error this campaign keeps paying for. The `julia` prefix was chosen because the alphabetically
first ~25 files (`base/array.jl`, `base/asyncevent.jl`, `base/atomics.jl`, `base/Base_compiler.jl`) carry it.

```
type          DF.jl    julia-120   distinct confidence values
calls          6,007     18,692     1.0
references     2,342      9,174     1.0 (2,303/9,030) · 0.95 (39/144)
uses           1,308      3,989     0.9
contains         147      1,820     1.0
imports          216        112     1.0
exports           66        825     1.0
extends           44        335     1.0
instantiates      70        513     0.9
decorates         51        384     1.0
part_of           35         18     1.0
```

**Three values in the whole lane: 1.0, 0.95, 0.9. Sub-0.7 floor 0 of 10,286 and 0 of 35,862.**

### The four classes that were named, each answered

| doubt class | rows (DF / julia-120) | conf | verdict |
| --- | ---: | --- | --- |
| **multi-method dispatch** | 2 / 14 | **1.0** | the target is the **written leaf**; `f(x)` emits `calls -> f`, never a chosen method. N methods of one name is ONE binding in julia — there is no choice to be unsure between. |
| **`Base.<leaf>` alias** (the pass-2 fix) | inside cross-owner | **1.0** | the fix changed which spelling the **declaration** publishes; it changed no call site and no target. **A leaf-matched call is certain about the spelling by construction** — the leniency is the gate's `--binding-collapse`, a resolution rule, not an emission one. |
| **ambiguous leaf** (cross-owner) | 1,843 / 7,568 | **1.0** | the row carries the bare name and claims no owner. **Structural proof that no binding is claimed: 1,115 of 4,636 call sites carry more than one `calls` row, and every extra row is a SECOND WRITTEN INVOCATION on the same line** (`DataFrame(rand(1:10^4, 10^7, 4), :auto)` → two calls), never a second candidate for one invocation. |
| **the 513-row cross-owner channel** | 1,843 / 7,568 contain it | **1.0** | these are the rows a receiver channel would resolve. The two columns are consistent because they answer different questions: *was this call written?* (yes — 1.0) vs *which of the 7 `show` declarations?* (unknown — `ambiguous`). |
| **`ccall` into C** | 0 / **918** | **1.0** | the C symbol gets its own edge (`calls -> jl_stored_inline`) with `isForeignCall`/`foreignSymbol`/`foreignLibrary`. The literal states the symbol, so the spelling is certain; **the edge does not claim a Julia binding**, which is what makes 1.0 correct. 37 of the 918 are also `bare:declared-nowhere` — a C symbol matching no Julia declaration, which is the expected shape. |

**No site emits a guess at 1.0.** The analyzer has no resolution branch to guess in: where it cannot name a
binding it publishes the spelling and the gate records the ambiguity. **So no fixture and no mutant are owed**
— this is a measurement of what the sites already do.

### Two controls, because a zero is only a deliverable if the instrument can fire

1. **The absent-confidence detector** is exercised against six planted records (number, 0-free number,
   `undefined`, `null`, `NaN`, string `"1.0"`) before any corpus row is read, and all six are distinguished.
   **`ABSENT 0` is therefore a measured zero and not a detector that never looks** — and it accounts for
   `parallel-indexer.ts:6486`, whose fill rule would otherwise make this the one defect the census could not
   see.
2. **The 1.0-is-a-name control:** a 1.0 row whose target is a span, a newline or a `$(…)` splice would be a
   fabrication at maximum certainty. Measured: **8,869 rows at 1.0 (DF) / 31,216 (julia-120), 0 with a
   non-name target**, and **0 non-name target rows at ANY confidence** in the whole arm.

### What the verdict does NOT claim

**A 1.0 means the relation was WRITTEN, not that the edge RESOLVES.** The whole-population arm reads 111,762
resolved of 241,349 edges (46.3%) with 66,191 ambiguous, so *"100% at 1.0"* must never be read as *"100%
correct"*. The honest reading of julia's flat column: **the lane emits no low-confidence row because it emits
no inferred row.**

**Written into `docs/analyzers/julia.md` under a new `## Confidence` section**, which the page did not have —
the doc-table gate is unaffected (it locates tables by header: `Relationship type/Emitted?/Files`;
`type/edges/in-file unique`; `disambiguated/residual/total`; `type/EXISTS/FIRES/CORRECT/LABELLED/RESOLVED` —
none of which the new section uses).

### The doc-table gate's pre-existing failures, named rather than inherited

`npx tsx validation/m14/fixtures/julia/doc-tables-check.ts` **FAILS at HEAD with 31 mismatches that this pass
did not create and could not fix**: the doc says *Eleven fixtures / 86 expectSymbols / 82
expectRelationships / 32 mutants*, the instrument says **12 / 94 / 85 / 33** — i.e. **pass 2's own fourth
fixture and thirty-third mutant were never transcribed into the doc's §7 cells.** The remaining mismatches
(`calls targetsDistinct 127 vs 139`, `unresolvedTargets 563 vs 531`, the `incoming-check` block) need
`census.ts --json` re-run, which is a whole-population arm outside this pass's budget. **Pass 2's ledger
records "arbiter 11/11 · digest ok" for this lane; it does not record doc-tables-check, and that gate is red.**
Recorded here as a named residual, not closed, and **not caused by this pass** (verified: those cells are
byte-identical at `HEAD` and in the working tree).
