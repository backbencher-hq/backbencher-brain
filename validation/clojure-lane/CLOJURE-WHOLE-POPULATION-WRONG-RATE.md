# CLOJURE — a WHOLE-POPULATION wrong rate, verified per row

**0.2531% wrong — 62 WRONG of 24,492 judged. Coverage of the resolved population: 99.65%.**

This replaces the registry's `0.33% (1 of 300)`. That number was a deterministic sample of 300 rows
drawn from 16,586 checkable resolved rows — **1.2% coverage**, the second-thinnest in the fleet. The
owner rejected a rate drawn from that: a claim about the analyzer cannot rest on 1.2% of its
population. Every resolved row is judged here.

| | |
|---|---|
| **script** | `validation/clojure-lane/verify_clojure_wrong_rate.py` |
| **store** | `.tmp-un3/clojure/projects/5dbb05e1d5d80d506223c7524a20e0e7db02063f/brain.db` |
| **store status** | `complete` — verified in the DB itself, not taken on report |
| **store size** | 382 files, 10,090 symbols, **44,730 edges**, **24,578 resolved** |
| **corpus** | `.corpus3/clojure-clojurescript` (clojure/clojurescript @ `90182a17`) |
| **corpus verified** | 299 clojure target files, **0 missing from disk** |
| **run** | `validation/clojure-lane/results/clojure-whole-population.txt` |
| **machine-readable** | `validation/clojure-lane/results/clojure-whole-population.json` |
| **every wrong row at source** | `validation/clojure-lane/results/WRONG-ROWS.md` |

Reproduce exactly:

```sh
python3 validation/clojure-lane/verify_clojure_wrong_rate.py \
  .tmp-un3/clojure/projects/5dbb05e1d5d80d506223c7524a20e0e7db02063f/brain.db \
  .corpus3/clojure-clojurescript --control 30
```

## The denominator, stated plainly

| | rows |
|---|---:|
| edges in the store | 44,730 |
| **resolved** (`target_symbol_id` not null) | **24,578** |
| judged OK | 24,430 |
| judged WRONG | **62** |
| UNVERIFIABLE (never counted as OK) | 3 |
| STRUCTURAL (synthetic non-code nodes, excluded with a printed count) | 83 |
| **decided (OK + WRONG)** | **24,492** |

**Rate = 62 / 24,492 = 0.2531%.** Against the whole resolved population it is 62 / 24,578 = 0.2523%;
the two differ only by the 86 rows the instrument refuses to judge, and both are stated so neither
can be quoted as if it were the other.

Coverage: **24,492 of 24,578 resolved rows decided = 99.65%.** Nothing is sampled.

## Per-type rates — all 11 stored relationship types

| type | judged | OK | WRONG | UNVERIF | STRUCT | rate |
|---|---:|---:|---:|---:|---:|---:|
| calls | 11,507 | 11,456 | **51** | 0 | 0 | 0.443% |
| contains | 7,906 | 7,906 | 0 | 3 | 83 | 0.000% |
| references | 3,312 | 3,306 | **6** | 0 | 0 | 0.181% |
| imports | 559 | 554 | **5** | 0 | 0 | 0.894% |
| instantiates | 528 | 528 | 0 | 0 | 0 | 0.000% |
| implements | 258 | 258 | 0 | 0 | 0 | 0.000% |
| uses | 209 | 209 | 0 | 0 | 0 | 0.000% |
| exports | 184 | 184 | 0 | 0 | 0 | 0.000% |
| overrides | 28 | 28 | 0 | 0 | 0 | 0.000% |
| renders | 1 | 1 | 0 | 0 | 0 | 0.000% |
| **extends** | **0** | — | — | — | — | **no resolved rows** |

`extends` exists in the store as 2 edges and **0 resolved** — it is reported rather than omitted, so
"11 types checked" is auditable and the eleventh cannot be assumed measured.

**The wrongness is concentrated in one type.** All 62 WRONG rows are `calls` (51), `references` (6),
and `imports` (5). `contains` — 32% of the population — is 0.000%, and so are `instantiates`,
`implements`, `uses`, `exports`, `overrides`, `renders`.

## Control result — the falsifier was itself falsified

A checker repaired nine times has to prove it can still fail. **Two** controls were run, because a
control that plants one shape tests only one failure mode.

**CONTROL 1 — store tamper (28/28 = 100%).** On a COPY of the store, 28 known-wrong bindings were
planted in two shapes: repoint the target file keeping the spelling (14), and move *both* ends so the
store now agrees with itself while the source does not (14). All 28 detected.

**CONTROL 2 — CORPUS tamper (30/30 = 100%).** This is the decisive one. The **store is left
untouched**; the corpus copy has 30 real declarations broken. A checker reading the store would call
all 30 OK. All 30 read WRONG. This is the control that proves the instrument reads *source*.

Both controls failed on their first construction and **both failures were the falsifier's, not the
checker's** — recorded because an unfalsified falsifier is not evidence:

1. the corpus control wrote each plant from the pristine source, so a second plant in the same file
   silently reverted the first — detection read **26.67%**;
2. a plant on a name with several declaration sites (`core.cljs`'s `aget` is defined twice) left the
   declaration present, so the row was legitimately still OK — detection read **26.32%**.

Both are fixed: tampering is accumulated per file and written once, and a plant is only counted after
the final file text is confirmed not to declare the name.

## What this checks, and the one dimension it adds

Each row is asked: **does the target source really declare the symbol this row bound to, and can the
source file actually reach that declaration?**

The second clause is new and it is what finds the 62. The old checker asked only name-existence, and
every one of the 62 WRONG rows **passes** that test — that is precisely why they are wrong.

## THE CENTRAL REPAIR: the old instrument was CIRCULAR

The previous version accepted a row when the target symbol's name appeared among the symbol names the
store had already recorded for that file. **But the target symbol IS one of those names.** Measured on
the real store:

```
non-contains resolved rows                          16,586
  leaf in store-decls[target_path]  (pass by construction)   12,874
  NOT in store-decls                                          3,712
```

**12,874 of 16,586 rows (77.6%) could not fail.** A checker that consults the store to validate the
store cannot certify a rate. This version never reads `brain_symbol` to decide a verdict; it reads
the source, and Control 2 proves it.

## Checker bugs found and fixed — with the source line that proves each

Each was found by the scanner disagreeing with a source line. All were the *instrument's* fault.

| # | bug | source line proving it | rows affected |
|---|---|---|---|
| B1 | leaf extraction took the last `/`-segment, so `script/uberjar.MINOR` matched nothing | `script/uberjar` assigns `MINOR=`; `script/bootstrap:22` uses `$CLOJURE_RELEASE` | 5 false wrongs (prior version) |
| B2 | `kind='module'` is a NAMESPACE reference, not a declaration; demanding `(def core …)` is wrong | `samples/twitterbuzz/src/twitterbuzz/leaderboard.cljs:9-11` requires `[twitterbuzz.core :as buzz]`, used at `:20` | 73 false wrongs (prior version) |
| B3 | Clojure munges `-`→`_` in filenames | `cljs.js-deps` lives in `src/main/clojure/cljs/js_deps.cljc` | 6 false wrongs (prior version) |
| B4 | a qualified `defmethod` DECLARES another namespace's name in this file | `src/main/cljs/cljs/js.cljs:1234` `(defmethod comp/emit-constant* js/Function …)` | 2 false wrongs |
| B5 | a `\"` character literal was read as a string OPENER, swallowing the rest of the file | `src/main/clojure/cljs/compiler.cljc` `(str \" x \")`; scanner recall fell to 66% | 248 declarations lost |
| B6 | `'` is a legal Clojure symbol character | `src/test/cljs/cljs/array_access_test.cljs:144` `(defn checked-aget'-alias …)` | 4 declarations lost |
| B7 | `(ns ^{:doc …} clojure.set)` puts metadata/newline between `ns` and the name | `src/main/cljs/clojure/set.cljs:9-12`; `src/main/cljs/clojure/datafy.cljs:9-11` | 14 module files |
| B8 | `defrecord`/`deftype` field vectors declare symbols | `src/main/cljs/cljs/pprint.cljs:231-235` `(defrecord ^{:private true} logical-block [parent section start-col …])` | 325 declarations |
| B9 | `(declare …)` and qualified heads `(core/defmacro …)` are declarations | `src/main/cljs/cljs/spec/alpha.cljs:339` `(declare map-spec)`; `src/main/clojure/cljs/core.cljc:104` `(core/defmacro -> …)` | 5 declarations |
| **B10** | the Clojure tokenizer was reused as the oracle for YAML/JS/bash — it treats `:` as part of a token, so YAML `name:` never yields the token `name` | `.github/workflows/release.yml:1` `name: Release on demand` | **~900 false wrongs (91% on `uses`)** |
| **B11** | an XML *default* namespace is declared `xmlns="…"` and carries no name; the analyzer labels it `default` | `resources/cljs-logo.svg:6` `xmlns="http://www.w3.org/2000/svg"` | 3 rows → UNVERIFIABLE, not OK |
| **B12** | **REACHABILITY** — a cross-file binding is only correct if the source REQUIRES that namespace | `src/main/cljs/cljs/js.cljs:9-24` requires no `cljs.repl`, yet `:42` `(symbol (demunge lib-name))` bound to `cljs/repl.cljc`; `demunge` is `src/main/cljs/cljs/core.cljs:12108` | **finds 62** |
| **B13** | an alias bound as a symbol is not a call; refusing it on reachability is a false wrong | `src/main/clojure/cljs/core.cljc:3443` `(require '[clojure.pprint :as pp])`; `src/main/cljs/cljs/pprint.cljc:163` `(defmacro pp …)` | 8 false wrongs avoided |

B10 is worth naming separately: it made `uses` read **91.39% WRONG**, and the cause was the
instrument, not the store. That is the same failure mode this campaign keeps finding — a checker
whose own lexer is wrong reports the code as wrong.

Scanner recall against every clojure symbol the store records: **8,035 of 8,049 = 99.83%**. The 14
remaining are all `module` rows, judged by namespace identity instead.

## The 62 WRONG rows — one defect, many instances

**45 of 62 (73%)** are `cljs.core` protocol methods (`-lookup`, `-nth`, `-assoc`, `-find`, `-conj`,
`-seq`, `-count`, `-contains-key?`, `-key`, `-rseq`, `-reduce`, `-compare`, `-iterator`) or the
`cljs.test` `run-tests` macro, bound to an arbitrary file in the corpus that happens to declare a
same-named symbol. The resolver matches on NAME ACROSS THE ENTIRE STORE without filtering to
namespaces the source can actually reach.

The three most interesting, each verified at source:

1. **`run-tests` → `src/test/self/self_parity/test.cljs`** — `src/test/cljs/test_runner.cljs:76`
   calls `run-tests`, and the file requires `cljs.test` but never `self-parity/test`. The real
   declaration is `src/main/cljs/cljs/test.cljc:324` `(defmacro run-tests …)`. A **test macro** bound
   to an unrelated **test namespace**.
2. **`demunge` → `src/main/clojure/cljs/repl.cljc`** — `src/main/cljs/cljs/js.cljs:42`
   `(symbol (demunge lib-name))`. `js.cljs:9-24` requires ten namespaces and **not** `cljs.repl`.
   `demunge` is an ordinary `cljs.core` fn at `src/main/cljs/cljs/core.cljs:12108`, reachable with no
   require at all.
3. **`com.cognitect.transit` → `src/main/clojure/cljs/analyzer.cljc`** — the row's source is
   `src/main/clojure/cljs/vendor/cognitect/transit.clj:20`, an `(:import [com.cognitect.transit …])`
   of a **Java class**. It is bound to `(def transit (delay …))` in an unrelated file. A Java import
   and a Clojure var of coincidentally similar name, joined because both contain the token `transit`.

The full table with every row is `results/WRONG-ROWS.md`.

## Limits — what this rate is not

1. **Name-existence + reachability is necessary, not sufficient.** A file can declare a name more
   than once; this check cannot tell which declaration a row meant. **6,490 of 24,578 rows (26.4%)**
   target a name that is declared in more than one file, and for those the check cannot exclude that
   a *different* same-named file was meant.
2. **Overloads are never checked.** The check confirms the name resolves in a reachable file; it
   never confirms the arity or the overload a call site selects.
3. **Reachability is computed from `:require`/`:use`/`:import` forms.** Dynamic requires
   (`(require 'x)` at runtime, `cljs.js/eval`) are invisible to it, so a correct binding made through
   a runtime require would be reported WRONG. No such row was found in this corpus, but the
   instrument cannot exclude them in general.
4. **3 rows are UNVERIFIABLE** — XML default namespaces, which carry no name to match. They are
   excluded from the denominator and never counted as OK.
5. **83 rows are STRUCTURAL** — `item_0`, `code_block#2` and similar synthetic container nodes the
   analyzer emits for non-code files (YAML/XML/markdown). Excluded with a printed count.
6. **One corpus.** clojure-clojurescript only. A second clojure corpus has not been measured, so this
   rate is a claim about this codebase, not about the clojure analyzer in general.
7. **`uses` is thin (209 judged).** Its low count is a property of this store, not of the check.

## Verdict

**QUOTABLE.** The population is genuinely whole — 99.65% of resolved rows decided, no sampling, both
controls passing at 100%, and the store's `complete` status verified inside the database rather than
taken on report. The rate is **0.2531% (62 of 24,492)**, and the previous 0.33% was neither wrong by
much nor defensible: it was 1.2% coverage, and the instrument that produced it could not fail on
77.6% of its own rows.
