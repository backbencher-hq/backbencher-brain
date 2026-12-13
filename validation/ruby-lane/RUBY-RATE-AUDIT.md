# RUBY — AUDIT OF THE PUBLISHED 8.770% WRONG-RATE

**Verdict: VERIFIER DEFECT. The 8.770% is not ruby's resolver quality. It is the ruby verifier
counting its own blind spots as resolver errors.**

| | value |
|---|---|
| published | **8.773%** — 424 WRONG of 4,833 decided (registry records 0.0877) |
| corrected | **0.931%** — 45 WRONG of 4,833 decided |
| verdicts removed | **379** of 424, every one a verifier artifact |
| store | `.tmp-un3/ruby/projects/5eeb0f616e19ccaf713e8eaeddc24f0ec1512b60/brain.db` (untouched, `complete`) |
| corpus | `.corpus3/ruby-sinatra` @ `github.com/sinatra/sinatra` `2e3f79139154b8bfdaad7ad516f35dcb0e70446a` |
| verifier audited | `validation/ruby-lane/verify_ruby_wrong_rate.py` + `ruby_source_model.py` |
| re-measurement | `validation/ruby-lane/remeasure_ruby_rate.py` (reproduces published, then repairs) |

No index run, no rebuild, no store write was performed. The store was opened read-only
(`file:...?mode=ro`). `codebase_git` was read from the store itself, not assumed:
`SELECT codebase_git FROM brain_index_status WHERE project_id<>'__schema__'` →
`https://github.com/sinatra/sinatra.git|2e3f79139154b8bfdaad7ad516f35dcb0e70446a`.

---

## 1. The instrument is honest on the four campaign-wide traps

These four have broken verifiers elsewhere; the ruby verifier is clear on all four.

| trap | ledger | ruby verifier |
|---|---|---|
| GAP/RESOLVED by `NOT (...)` over nullable SQL | §16–§23 | **CLEAR** — no `NOT (` in any ruby-lane file; population is `target_symbol_id IS NOT NULL`, positive |
| rate computed over RESOLVED not DECIDED | §14 | **CLEAR** — `dec = t["OK"] + t["WRONG"]` (line 687); UNVERIFIABLE is never in the denominator and never counted OK |
| "declared here" test accepts a CALL as a declaration | kotlin lane | **CLEAR** — `ruby_declares()` was deleted; the file's own §1 records it as the bug that produced the fake 0.00%, and nothing re-introduces it |
| verifier reads a narrower surface than the pass | go lane §23 | **PARTIAL FAIL** — see D9: `j_imports` reads only `metadata.importProjectFile`; the pass also writes `languageNamespacePolicy`/`resolution` |

The repair script exits non-zero on no row and its control passes (see §5), so the number below is
a measurement, not a smaller claim about the same rows.

---

## 2. The nine defects, each with a source-verified example

All 379 removed verdicts fall into these. Every example is at a real line in the corpus on disk;
all 58 files named by the 424 wrong rows exist (0 missing).

### D1 — `enclosing_class()` is not a lexical frame (236 rows removed: 236 → 0 for `uses`)

`enclosing_class` scans every scope in the file and keeps the one with the **greatest indent** whose
line is above the row. Two independent failures follow.

**(a) A closed nested class beats the real enclosing class.** Indented Ruby means a nested class
declaration line can have a deeper indent than the enclosing scope, even though it has already
ended.

```
test/middleware_test.rb:30   @app.use UpcaseMiddleware
  real enclosing class : MiddlewareTest        (line 3, indent 0)
  verifier's answer    : MiddlewareTest::MockMiddleware  (line 15, indent 2)
```

**(b) The first of two same-indent top-level classes always wins.** `TestIndifferentHashBasics`
(line 9) and `TestIndifferentHash` (line 67) are both indent 0; `best` is only replaced on
`indent > best[0]`, so the first is returned forever.

```
test/indifferent_hash_test.rb:90   @hash.assoc(:d)
  real enclosing class : TestIndifferentHash          (line 67)
  verifier's answer    : TestIndifferentHashBasics    (line 9)
  97 wrong verdicts in this file alone, all from this one comparison
```

Because the wrong class is fed to `instance_chain`, the hierarchy question is asked about the wrong
class, so **all 236** `attribute-read-outside-the-target-class-hierarchy` verdicts are artifacts.

### D2 — the store's owner spelling is dotted, the model's is `::`-qualified (blocks D1's repair)

The store publishes an instance variable's owner as a **dotted simple name** —
`Stream.@front`, `Base.@env`, `MiddlewareTest.@app`. `j_uses` slices it to `Stream`, `Base`.
The model publishes `::` paths — `Sinatra::Helpers::Stream`, `Sinatra::Base`. `town in chain` is
therefore **never** true for a namespaced class:

```
target symbol : lib/sinatra/base.rb:487  name='@front'  qualified_name='Stream.@front'
model chain   : ['Sinatra::Helpers::Stream', 'Sinatra::Helpers', ...]
'Stream' in chain -> False     # correct binding judged WRONG
```

509 of 509 `uses` targets carry a dotted partial owner; 121 name a class that is not even a model
key under that spelling. Repair: resolve the store's leaf to the class **declared in the target's
own file**, then ask the model's real ancestry. Under the strict file-anchored form this heals 236
of 236 and still fires on planted wrong claims (§5).

### D3 — string stripping erases `#{}` interpolation (58 rows removed: 48 `calls` + 10 `uses`)

`coded()` calls `strip_strings()`, which replaces every `"..."` with `""` **without knowing about
interpolation**. Ruby interpolation is executed code, so this deletes real calls from evidence:

```
test/test_helper.rb:66   it(desc || "Example #{@example_count}", &block)
  verifier : WRONG attribute-not-read-on-the-row-line
  truth    : @example_count IS read — inside the interpolation
```

43 of the 48 `calls` wrongs are this, and **all 10** of the `uses` `attribute-not-read` wrongs.

### D4 — `/regexp/` bodies are treated as code strings (5 rows removed)

The same stripping has no regexp case, so a regexp literal's body is scanned as if it were code:

```
Rakefile:85   included = `git ... #{a.release}`.lines.map { |l| l.force_encoding('binary') }
  verifier : WRONG row-line-does-not-call-the-named-method  (target: Stream.map)
  truth    : `.lines.map` IS a call; `force_encoding` is called on line 85 as well
```

Together D3+D4 take `calls` from 48 WRONG to **0**.

### D5 — YAML `contains` ignores legal same-indent nesting (63 rows removed)

The rule says a YAML target must be **deeper** in indentation than its source
(`if row["tl"] == "yaml" and t_ind <= s_ind: WRONG`). But a YAML sequence item at the same indent as
its key is legal nesting, and indentation is not nesting at all. Adjudicating with a real YAML
parser (`yaml.compose`, path prefixes) instead of indentation flips 63:

```
test.yml:129  steps:            (path: jobs.sinatra.steps)
test.yml:130    - name: Install (path: jobs.sinatra.steps.[0])   <- IS a child, verifier said WRONG
```

### D6 — `def obj.method` is legal Ruby and is rejected (1 row removed)

`j_overrides` allows only `def self.name` or `def Const.name`:

```
test/helpers_test.rb:1012   def obj.method_missing(*a, &b) 60.send(*a, &b) end
  verifier : WRONG def-name-differs-from-the-overridden-method
  truth    : a singleton method on a local variable — legal Ruby, and the definition IS here
```

### D7 — a YAML `<<: *anchor` merge key is judged as a Ruby class header (3 rows removed)

`j_extends` applies `CLASS_HEADER.match(line)` to every row, including YAML source. A merge key is
YAML's inheritance:

```
with_env_defaults.yml:7   <<: *default
  verifier : WRONG row-line-is-not-a-class-header   (a ruby rule, applied to YAML)
  truth    : parsed, development inherits default's bar: baz  ->  a real extends edge
```

### D8 — the YAML branch never applies the source symbol's own line range (18 rows removed)

The ruby branch of `j_contains` is a frame test (`sls <= tls <= tle`). The YAML branch replaces it
with an indent comparison and **never consults the source symbol's recorded range**:

```
key_value.yaml  source symbol range = [1,7]  (the document root, recorded by the store itself)
                target 'foo' at line 2 -> INSIDE [1,7]
  verifier : WRONG yaml-member-not-nested-under-source
  truth    : a document root contains its top-level keys by construction
```

66 of the 105 YAML wrongs satisfy this frame rule; 18 of them are not also healed by D5.

### D9 — `j_imports` reads one metadata key; the pass writes three (0 rows removed — a REAL defect)

This is the go-lane §23 shape, and here it is **not** the cause of a wrong verdict — it is how the
real defect hides. 18 of the 21 `imports` rows carry `bindingBasis: r2-bare-name` and
`languageNamespacePolicy: strict-absent` in the store, i.e. the pass itself declared the name absent
from the project, and then bound it to a same-named declaration anyway. `j_imports` only reads
`importProjectFile`, so it cannot see the self-contradiction.

---

## 3. What is REAL — 45 rows, and these are resolver defects

The corrected rate is **0.931% (45/4,833)**. They are not uniform.

| type | rows | WRONG | rate | verdict |
|---|---:|---:|---:|---|
| **imports** | 21 | **21** | **100.00%** | **REAL — resolver defect** |
| **contains** | 1,923 | **24** | **1.32%** | **REAL — resolver defect** |
| calls | 6,481 | 0 | 0.00% | clean |
| uses | 509 | 0 | 0.00% | clean (was 48.33%) |
| overrides | 47 | 0 | 0.00% | clean |
| extends | 35 | 0 | 0.00% | clean |
| instantiates / references / mixes_in / exports | 265 | 0 | 0.00% | clean |
| **TOTAL** | **9,281** | **45** | **0.931%** | |

### 3a. `imports` — 21 of 21, a real resolver defect

A `require` statement names a **file or gem**, never a declaration. The resolver binds it to a
same-named symbol anywhere in the project:

```
lib/sinatra/base.rb:19        require 'uri'
  bound to : lib/sinatra/base.rb:323  Helpers.uri   <- a method named `uri`, unrelated to require
lib/sinatra/middleware/logger.rb:3  require 'logger'
  bound to : sinatra-contrib/lib/sinatra/custom_logger.rb:51  CustomLogger.logger
test/nokogiri_test.rb:4       require 'nokogiri'
  bound to : lib/sinatra/base.rb:798  Templates.nokogiri
```

All 21: `require` basename == bound symbol name, different file. 18 carry the store's own
`bindingBasis: r2-bare-name` + `languageNamespacePolicy: strict-absent` — the pass declared the name
absent and bound it anyway. **A 100%-wrong relationship type should never resolve.**

### 3b. `contains` — 24 of 1,816, a real resolver defect (cross-job YAML)

All 24 are `.github/workflows/test.yml`, and every one binds a **rack-protection job's** node to a
**sinatra job's** node. Parser-confirmed, not indentation-inferred:

```
test.yml:35  item_0 of jobs.rack-protection.strategy.matrix.include[0]
  claims to contain : jobs.sinatra.strategy.matrix.include[0].puma   (line 97)
  parent job        : sinatra   !=   source job: rack-protection     -> NOT nested
```

Same shape for `steps[0..5]` of rack-protection → `steps[0..5]` of sinatra (`:43->:130`, `:44->:141`,
`:51->:143`, `:58->:153`, `:60->:158`, `:62->:167`) and `include[0,1,4] -> :97/:98/:101`. This is
the same *class* the lane already found (a node attributed to the wrong job), but only 24 survive
adjudication — not 105.

---

## 4. Two claims in the lane's own evidence document are FALSIFIED

`RUBY-WHOLE-POPULATION.md` and the registry note both state the dominant defect in terms of an
example that the store does not support.

**Claim:** *"test/middleware_test.rb:30 reads `@app`... the store binds it to `Sinatra::Base.@app`
(lib/sinatra/base.rb:968, an `attr_accessor`), in a class the test never inherits from."*

**Falsified at the store.** The store binds it to `MiddlewareTest.@app` at
`test/middleware_test.rb:5` — its **own class**, which is correct:

```
middleware_test.rb:30  ->  MiddlewareTest.@app   test/middleware_test.rb:5   [CORRECT]
```

`Sinatra::Base.@app` is not at `base.rb:968` (that line is `class Base`; the `attr_accessor` is
line 975, and the symbol is at 980), and **no** `uses` row binds `@app` to `Sinatra::Base`. The only
`Base.@app` rows are 3, all in `lib/sinatra/base.rb` itself (lines 1039, 1041, 1134) where they are
correct. The example is not in the set — the same error the doc records having made with the YAML
example, repeated.

**Claim:** *"item_2 at test.yml:51 (indent 4) claims to contain continue-on-error at :144, which is
inside a DIFFERENT job."*

**Verified TRUE.** `item_2` at :51 is `jobs.rack-protection.steps[2]`; the target at :144 is
`jobs.sinatra.steps[2].continue-on-error`. Different job. This one stands.

The registry's `perType` figures also inherit the defects: `uses: 48.33%` collapses to **0.00%** and
`calls: 2.24%` to **0.00%**; neither is a resolver claim at all.

---

## 5. Falsification control — the repaired rules still fire

A repair that always returns OK would be worthless. Planted claims, run against the repaired rules:

```
CONTROL A — uses owner rule (store spelling)
  PASS  indifferent_hash_test.rb:90  here=TestIndifferentHash        claim=TestIndifferentHashBasics   expect_wrong=True  got=True
  PASS  indifferent_hash_test.rb:90  here=TestIndifferentHash        claim=TestIndifferentHash         expect_wrong=False got=False
  PASS  middleware_test.rb:30        here=MiddlewareTest             claim=MiddlewareTest.MockMiddleware expect_wrong=True got=True
  PASS  middleware_test.rb:30        here=MiddlewareTest             claim=MiddlewareTest              expect_wrong=False got=False
  PASS  lib/sinatra/base.rb:1000     here=Sinatra::Base              claim=Base                        expect_wrong=False got=False
  PASS  lib/sinatra/base.rb:1000     here=Sinatra::Base              claim=Request                     expect_wrong=True  got=True
  PASS  lib/sinatra/base.rb:488      here=Sinatra::Helpers::Stream   claim=Stream                      expect_wrong=False got=False
  PASS  lib/sinatra/base.rb:488      here=Sinatra::Helpers::Stream   claim=Base                        expect_wrong=True  got=True

CONTROL B — token rule
  PASS  Rakefile:85           map                expect_wrong=False got=False
  PASS  Rakefile:85           zzz_nope           expect_wrong=True  got=True
  PASS  test/test_helper.rb:66 @example_count    expect_wrong=False got=False
  PASS  test/test_helper.rb:66 @nope_xyz         expect_wrong=True  got=True
```

Both controls PASS. The repair removes blind spots, not verdicts.

---

## 6. Ruby-specific traps — checked

| trap | state |
|---|---|
| leading-dot calls (`.foo`) | read correctly — 1,167 `calls` rows are receiver-qualified; 0 remain WRONG after D3/D4 |
| operator methods (`<=>`, `[]`, `[]=`, `<<`) | read correctly — `leaf_of()` splits only on `::`/`.`, never on `:`/`.` inside an operator; the single operator target (`IndifferentHash.[]`) is OK |
| `attr_accessor`-generated methods | **LIMIT, not a defect here** — 31 attr-generated names exist, 19 are not registered as methods by the model, and 349 `calls` rows target them. They resolve through the model's ancestry branch or fall out as UNVERIFIABLE, never as WRONG. This inflates UNVERIFIABLE, not the wrong rate |
| `def self.foo` | read correctly — `DEF_LINE` captures `singleton`; 0 `overrides` rows target a `self.`-prefixed name |

---

## 7. Corrected number, with its denominator

```
published : 8.773%   424 / 4,833   (judged 9,281; 4,448 UNVERIFIABLE = 47.93%)
corrected : 0.931%    45 / 4,833   (denominator UNCHANGED; UNVERIFIABLE UNCHANGED)
```

**The denominator does not move.** The repairs change judgements, not the population, so 4,833 stays
comparable to the registry and to the other lanes. Ruby is not a 4x outlier: at **0.931%** it sits
inside the fleet's under-2% band (swift 2.010%, go 1.005%).

Caveat that still applies, unchanged: 47.93% of judged rows are UNVERIFIABLE (ruby is dynamic;
`calls` contributes 4,341 of them), so 0.931% is the wrong rate among rows ruby static analysis can
reach an opinion about — not a representative sample of the 9,281.

**Recommended registry change:** `wrongRate` 0.0877 → **0.00931**, `wrong` 424 → **45**, and
`perType.uses` 48.33% → 0.00%, `perType.calls` 2.24% → 0.00%, `perType.imports` 100.00% (unchanged,
and it is the one real defect). The example in the registry note (`middleware_test.rb:30`) must be
replaced — it is falsified in §4.

---

## 8. Reproduce

```
python3 validation/ruby-lane/verify_ruby_wrong_rate.py \
  .tmp-un3/ruby/projects/5eeb0f616e19ccaf713e8eaeddc24f0ec1512b60/brain.db \
  .corpus3/ruby-sinatra            # reproduces 424 / 4,833 = 8.773%

python3 validation/ruby-lane/remeasure_ruby_rate.py \
  .tmp-un3/ruby/projects/5eeb0f616e19ccaf713e8eaeddc24f0ec1512b60/brain.db \
  .corpus3/ruby-sinatra            # 45 / 4,833 = 0.931%
```

Both are deterministic and read-only against the store. No reindex is required to reproduce either.
