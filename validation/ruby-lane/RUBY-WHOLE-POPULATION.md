# RUBY — WHOLE-POPULATION AXIS B VERIFICATION

Checker: `validation/ruby-lane/verify_ruby_wrong_rate.py`
Store: `.tmp-un3/ruby/projects/5eeb0f616e19ccaf713e8eaeddc24f0ec1512b60/brain.db` (status `complete`)
Corpus: `.corpus3/ruby-sinatra`

## Result — 8.77%, and the published 0.00% was a 3.2% sample

**424 WRONG of 4,833 decided = 8.77%**, over the WHOLE population of 9,281 resolved rows.

| | value |
|---|---|
| resolved rows | 9,281 |
| judged | 9,281 |
| OK | 4,409 |
| **WRONG** | **424** |
| UNVERIFIABLE | 4,448 (**47.93%** — never counted as OK) |
| decided (OK+WRONG) | 4,833 |

The archived figure was `0.00% (0 of 295)` — a sample of **3.2%**. A whole-population measurement does
not reproduce it: it finds 424 wrong rows. **This is the clearest demonstration in the campaign that a
thin sample is not a rate.**

## PER RELATIONSHIP TYPE — the language average hides two broken types

| type | rows | OK | WRONG | UNVER | rate |
|---|---:|---:|---:|---:|---:|
| **uses** | 509 | 263 | **246** | 0 | **48.33%** |
| **imports** | 21 | 0 | **21** | 0 | **100.00%** |
| extends | 35 | 32 | 3 | 0 | 8.57% |
| contains | 1,923 | 1,711 | 105 | 107 | 5.78% |
| calls | 6,481 | 2,092 | 48 | 4,341 | 2.24% |
| overrides | 47 | 46 | 1 | 0 | 2.13% |
| references | 110 | 110 | 0 | 0 | 0.00% |
| instantiates | 124 | 124 | 0 | 0 | 0.00% |
| mixes_in | 16 | 16 | 0 | 0 | 0.00% |
| exports | 15 | 15 | 0 | 0 | 0.00% |

**`uses` at 48.33% and `imports` at 100%** would both be invisible in the 8.77% average.

## The dominant defect, verified at source

236 of the 424 are `uses` rows of one shape: an **instance variable bound to a distant class's
accessor**. Example, verified:

```
test/middleware_test.rb:30   @app.use UpcaseMiddleware
  source class: MiddlewareTest (declared line 3) which sets `@app` at line 5
  store target: Sinatra::Base.@app  (lib/sinatra/base.rb:968, declared by
                                    `attr_accessor :app, :env, ...` at line 973)
```

`MiddlewareTest` does not inherit from `Sinatra::Base`. Its `@app` is a local instance variable set by
`mock_app`. The store bound it to a class the test never touches. **47 rows of this exact shape appear
in `test/middleware_test.rb` alone.**

The other verified `uses` class: `attribute-not-read-on-the-row-line` (10 rows).

## The 100%-wrong `imports` type

21 rows, both reasons `require-bound-to-an-unrelated-declaration` (20) and
`require-bound-to-a-symbol-in-the-requiring-file` (1). A `require` statement names a FILE or a gem, not
a symbol; the resolver is binding it to a same-named declaration. This is a distinct defect class and
worth fixing on its own — a type that is 100% wrong should never resolve.

## The 105 `contains` wrongs are ONE checker rule, and they are questionable

All 105 are `yaml-member-not-nested-under-source` on `.github/workflows/*.yml`. The rule compares
indentation of a YAML key against its claimed parent and rejects when the child is not deeper.
Example: `.github/workflows/test.yml:97` (`- { ruby: "4.0", ... }`, indent 10) claimed under
`include:` (line 96, indent 8) — the child IS deeper, yet it is reported wrong.

**This is a probable false-WRONG class and must be resolved before the 8.77% is quoted as final.**
Recorded here rather than smoothed: the number below is the instrument's current output, and 105 of its
424 wrongs are under suspicion.

## UNVERIFIABLE at 47.93% is stated, not absorbed

Ruby is dynamic; `calls` alone contributes 4,341 unverifiable rows
(`definition-in-a-file-not-reachable-by-this-model` 2,713 +
`target-file-has-a-non-literal-require` 1,267 + `file-has-a-require-with-no-literal-path` 361).
That is an honest limit of static analysis on Ruby, and it means **the decided 4,833 rows are not a
representative sample of the 9,281** — they are the rows whose reachability could be established.

## Reproducibility

Deterministic: re-runs produce identical counts.

## Status

**NOT yet quotable.** Two blockers:
1. The 105 YAML `contains` wrongs need adjudication (likely checker false-positives).
2. The 47.93% unverifiable share means the rate is over a reachability-selected subset, and that has to
   be stated whenever the number is quoted.
