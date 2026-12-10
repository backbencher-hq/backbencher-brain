# C# — WHOLE-POPULATION AXIS B VERIFICATION

Checker: `validation/csharp-lane/verify_csharp_whole_population.py`
Falsifier: `validation/csharp-lane/falsify_csharp_checker.py`
Store: `.tmp-cs-e2e/data/projects/7353af29b968e61ac89a659cc9bfdac11a6b75c5/brain.db` (**`complete`**, 990 files)
Corpus: `.corpus2/newtonsoft` (Newtonsoft.Json, 951 `.cs` files)

## Result — 1 WRONG of 29,709 decided

| | value |
|---|---:|
| **examined, C#-source rows** | **30,135** |
| **decided** | **29,709** |
| **WRONG** | **1** |
| **wrong rate** | **0.003%** |
| UNVERIFIABLE | 426 (1.41%) |

| type | resolved | OK | WRONG | UNVER | decided | rate |
|---|---:|---:|---:|---:|---:|---:|
| contains | 13,791 | 13,491 | 0 | 300 | 13,491 | 0.000% |
| calls | 6,377 | 6,376 | **1** | 0 | 6,377 | 0.016% |
| uses | 4,172 | 4,172 | 0 | 0 | 4,172 | 0.000% |
| references | 4,128 | 4,128 | 0 | 0 | 4,128 | 0.000% |
| instantiates | 1,115 | 1,115 | 0 | 0 | 1,115 | 0.000% |
| overrides | 332 | 332 | 0 | 0 | 332 | 0.000% |
| decorates | 94 | 94 | 0 | 0 | 94 | 0.000% |
| extends | 88 | 0 | 0 | 88 | 0 | n/a |
| implements | 38 | 0 | 0 | 38 | 0 | n/a |

`extends` (88) and `implements` (38) are entirely UNVERIFIABLE: the checker asks whether the row's line
names the target in a supertype position, and for C# partial classes and interface-listing lines this
does not reduce cleanly. They are reported as undecidable rather than as clean.

## Why this language had to be re-indexed

The registry carried **0.75% (683/88,746)** marked `STALE`, and its store **no longer exists** — no
`brain.db` anywhere in the workspace contains more than a handful of `csharp` files. An unbacked number
cannot be re-measured, so `.corpus2/newtonsoft` was re-indexed from scratch through the shipped binary to
`status = complete` (990 files) and measured fresh.

The old figure is superseded, and the two are not comparable: 88,746 resolved versus 30,135 examined means
the earlier run counted a different store with a different file set.

## The one WRONG row is a genuine off-by-one

```
Src/Newtonsoft.Json.Tests/FuzzRegressionTests.cs
  line 123:  foreach (var c in cases) {
  line 124:      Roundtrip(c);
  row claims `calls` to Roundtrip AT LINE 123
```

`Roundtrip` does not occur on line 123. The call is on 124. This is a **line-number defect in the indexer**
rather than a wrong-target defect, and it is the kind of thing a name-only checker cannot see and this one
catches because it requires the name on the row's own line. Recorded precisely rather than smoothed.

## C# call syntax, derived rather than copied

C# call shapes are `f()`, `f<T>()`, and the null-conditional `f?()` / `f?.Invoke()`. A trailing `{` is an
object or collection **initialiser** (`new Foo { ... }`), not a call on a name — so unlike Kotlin, `{` is
NOT accepted here.

| language | accepted call followers | the trap |
|---|---|---|
| Kotlin | `(`, `<`, `{` | trailing lambda `f { }` IS a call |
| TypeScript | `(`, `<`, `` ` ``, `?`+`(`, `!`+`(` | `f?.()` and `f!()` are calls |
| Rust | `(`, `<`, `!`, `:` | `f?` is the try operator, NOT a call |
| **C#** | `(`, `<`, `?`+`(`, `?`+`.` | `?...`/`{` differ: `{` is an initialiser, not a call |

Four languages, four different answers. A checker that copies another language's answer mis-scores
silently, which is why each is derived and then falsified.

## Control — PASS

```
baseline: 1 wrong of 29,709 decided
PLANT-TARGET: planted 300 · caught-as-WRONG 164 · refused-as-UNVERIFIABLE 136 · STILL-OK 0
              (0 explained, 0 unexplained)  PASS
PLANT-TEXT:   planted 300 · rows that stopped reading OK 300 · FALSE-PASS 0  PASS
PASS — every planted row was caught at the checker's OWN judged positions.
```

Classification is by the checker's own returned verdict, not by arithmetic: 136 plants became
UNVERIFIABLE, which is a refusal to vouch — neither a catch nor a false pass.

## Limits

1. **`extends` (88) and `implements` (38) are entirely undecidable** by this instrument.
2. **`contains` is decided by owner link only** (13,491 of 13,791); 300 have no owner link.
3. Name-presence plus invocation-shape is necessary, not sufficient: no overload resolution, no generics
   instantiation check, no receiver-static-type check.
4. One corpus (Newtonsoft.Json, 951 files).
5. The oracle is the corpus. `brain_symbol` supplies identity only and never a verdict.
