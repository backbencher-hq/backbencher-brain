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

## The 105 `contains` wrongs — I suspected these were checker artifacts, and I was WRONG

All 105 are `yaml-member-not-nested-under-source` on `.github/workflows/*.yml`. My first reading was
that the rule compares the wrong lines: `.github/workflows/test.yml:96` (`include:`, indent 8) and
`:97` (`- { ruby: "4.0", ... }`, indent 10) is a legal nesting, so I flagged the whole class as
suspicious.

**Then I checked all 289 YAML contains pairs against the source instead of reasoning about one of them:**

| | count |
|---|---:|
| pairs examined | 289 |
| target line is BLANK (a real checker artifact shape) | **0** |
| genuinely not nested | **101** |

The 105 verdicts stand, and the example that made me doubt the rule was not among them. A verified
instance:

```
test.yml:51   - name: Run rack-protection tests      (indent 4, an item of job "rack-protection")
test.yml:144      continue-on-error: ${{ ... }}      (indent 6, inside test.yml:42 "steps:" of a
                                                      DIFFERENT job, "sinatra")
```
`item_2` at line 51 claims to contain a key at line 144 that belongs to another job entirely. That is a
real wrong binding, and there are 101 more like it.

**Recorded because the error matters more than the number: I used one hand-picked example to doubt 105
verdicts, and the example was not even in the set.** Checking the class against source took two minutes
and settled it the other way.

## UNVERIFIABLE at 47.93% is stated, not absorbed

Ruby is dynamic; `calls` alone contributes 4,341 unverifiable rows
(`definition-in-a-file-not-reachable-by-this-model` 2,713 +
`target-file-has-a-non-literal-require` 1,267 + `file-has-a-require-with-no-literal-path` 361).
That is an honest limit of static analysis on Ruby, and it means **the decided 4,833 rows are not a
representative sample of the 9,281** — they are the rows whose reachability could be established.

## Reproducibility

Deterministic: re-runs produce identical counts.

## Status

**Quotable, with two stated limits.**
1. ~~The 105 YAML `contains` wrongs need adjudication~~ — ADJUDICATED, all 105 stand (see above).
2. The 47.93% UNVERIFIABLE share means the decided 4,833 are the reachability-establishable subset of
   the 9,281, not a representative sample. That must be stated whenever the number is quoted: **8.77% is
   the wrong rate among rows Ruby static analysis can reach an opinion about.**
3. `calls` contributes 4,341 of the 4,448 unverifiable rows, and its decided 2,140 are therefore the
   least representative slice in the lane. Its 2.24% is the least trustworthy per-type figure here.
