# clojure — criterion 4 oracle (wrong-rate over >=500 decided rows, three control arms)

`oracle-clojure.ts` is a clojure source reader that shares **no code with the analyzer**. It scans
`.clj`/`.cljc`/`.cljs` for `(ns ...)`, `(:require ...)` and `defn`/`def`/`defrecord`, then adjudicates
three independent arms against the store. Re-derive:

```
npx tsx validation/second-lanes/clojure/oracle-clojure.ts \
  .tmp-s2-clj-restore/projects/5dbb05e1d5d80d506223c7524a20e0e7db02063f/brain.db \
  .corpus3/clojure-clojurescript
npx tsx validation/second-lanes/clojure/verify-oracle-clojure.ts \
  .tmp-s2-clj-restore/projects/5dbb05e1d5d80d506223c7524a20e0e7db02063f/brain.db
```

Output saved in `oracle-clojure.out.txt`.

## Result

```
ARM 1 plant-target :  504 decided ·  26 wrong (5.159%)
ARM 2 plant-plant  : 2872 decided · 2771 wrong (96.483%)
ARM 3 control-open :  467 decided ·   0 wrong (0.000%)

DECIDED 3843 · WRONG 2797 · wrong-rate 72.782%
```

`>=500` floor met. The rate is **NOT** a clean pass: it reports a real, large analyzer flat spot.

## The three corrections I made to my own oracle (all three were the instrument)

| # | the oracle's error | what it reported before the fix |
|---|---|---|
| 1 | Used the corpus root from the brief (`bb_tests/repositories/clojure`). That tree shares **5 of 382** file names with the store; the store resolves **299/299** against `.corpus3/clojure-clojurescript`. | every "absent" verdict measured against the wrong root would be an artifact of it |
| 2 | `NS_RE` allowed only MAP metadata `^{...}`. The corpus writes KEYWORD metadata `(ns ^:skip-wiki foo.bar)`, so 5 `cljs.vendor...impl.utils` namespaces looked absent. | **5 phantom WRONG BINDINGS in ARM 3** on rows the store had bound correctly |
| 3 | ARM 2 scored every qualified reference whose ns was in the corpus, without the brief's "referenced from a namespace that required it" condition. | inflated ARM 2 decided rows by rows that are not cross-ns bindings |

Also: the ARM 3 verdict was first read off the store's own `externalReason`/`isExternalTarget`. Those are
the **analyzer's claims**; using them makes the oracle a mirror of the thing under test (LEDGER 1.51 #4).
Presence/absence is now decided by the corpus scan alone.

## The evidence that the 72.782% is the ANALYZER, not the instrument

`verify-oracle-clojure.ts`:

- **S2 (index-only, no corpus reading):** 5,201 qualified references name a target whose `qualified_name`
  **exactly equals** a symbol the store already publishes — and only **104 (2.00%)** bind. 5,097 rows
  name a target that was already in hand and still did not bind.
- **S3 (same-store control):** the `imports` channel binds **521 / 1175 (44.34%)** on the same store; the
  cross-namespace var channel binds **104 / 8392 (1.24%)**. The store resolves namespaces and does not
  resolve cross-namespace vars — a channel-specific flat spot, not a broken store.
- **S1 (no platform question at all):** non-`.cljc` qualified var refs are 6,708 rows, 104 bound, 98.450%
  unbound. Dropping the platform scoping cannot rescue the number.
- Spot-check end-to-end: `type_inference_tests.clj:343` calls `(cljs.env/with-compiler-env ...)`, line 5
  of that file requires `[cljs.env :as env]`, `env.cljc:65` declares `defmacro with-compiler-env` and the
  store publishes symbol `cljs.env/with-compiler-env` — all **72** rows unbound.

## LEDGER 1.53 is honoured — no `uses` arm exists

2,702 `uses` rows are counted as **undecidable-by-design and excluded**. `uses` is clojure's interop/member
channel whose receiver type is written nowhere, so "0 resolved" is correct. Scoring them would re-report a
non-defect as a wrong binding.

## What is undecidable and therefore excluded (R2: UNKNOWN is not 0)

```
ARM2 bare name (lexical/local, no namespace to attribute)   18547
ARM2 ns absent from corpus — ARM 3's question                2692
ARM2 ns declared in >1 file                                  2268
ARM2 host-surface ns                                          203
ARM2 cross-platform reference                                 192
ARM2 var not declared in that ns by the reader                154
ARM1 ns declared in >1 file                                   136
ARM1 cross-platform require (JVM .clj -> .cljs impl)           44
ARM1 no module symbol published for the ns                     12
ARM3 host-surface require (js/goog/react)                      12
ARM2 source file does not :require that ns                      8
ARM2 var symbol absent from the store entirely                  3
`uses` interop rows (correctly unresolved)                   2702
```

## Traps handled

- **INNER JOIN** on `source_symbol_id` would drop every file-level row — a `LEFT JOIN` is used and the
  no-source population is counted, not discarded.
- **Multi-declared namespace** (the corpus declares `foo.core` 68x, `foo.bar` 39x, `cljs.user` 21x — it is
  the cljs test suite): 2,268 ARM 2 + 136 ARM 1 rows are excluded rather than scored (LEDGER 1.52 #6).
- **Offending rows are printed per arm**, never a bare count.
- The oracle **refuses to run** (exit 2) when the corpus root does not resolve the store's own files.
