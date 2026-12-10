# The 62 WRONG rows, each verified at source

Every row below was read at its source line and its recorded target file. Each is a
**resolvable-but-wrong binding**: the target file does declare a symbol of that name, so a
name-existence check passes it, but the SOURCE FILE CANNOT REACH that namespace — it does not
`require` it, and the name is a `cljs.core` protocol method or macro available without a require.

| # | type | name | source:line | bound target | why it is wrong |
|---|------|------|-------------|--------------|-----------------|
| 1 | calls | `-lookup` | `map_entry_test.cljs:33` | `extend_to_native_test.cljs` | `ILookup/-lookup` is a `cljs.core` protocol method; map_entry_test requires only `cljs.test` |
| 2-12 | calls | `-lookup` x9, `-find` x4 | `map_entry_test.cljs:33-42,118-121` | `extend_to_native_test.cljs` | same protocol dispatch, bound to an unrelated test file |
| 13-20 | calls | `-nth` x8 | `map_entry_test.cljs:78-87` | `destructuring_test.cljs` | `INth/-nth` is `cljs.core`; destructuring_test is never required |
| 21-32 | calls | `-assoc`, `-assoc-n`, `-conj`, `-count`, `-contains-key?`, `-rseq`, `-seq`, `-key`, `-compare`, `-iterator` | `map_entry_test.cljs` etc | `extend_to_native_test.cljs`, `core_test.cljs`, `new_new_test.cljs` | protocol methods of `cljs.core` protocols |
| 33-36 | calls | `run-tests` x4 | `test_runner.cljs:76`, `lite_test_runner.cljs:76`, `cljs_3311_regress/core.cljs:5`, `self_host/test.cljs:1621` | `self_parity/test.cljs` | `run-tests` is `(defmacro run-tests ...)` in `cljs.test:324`; no source requires `self-parity/test` |
| 37-38 | calls | `bit-shift-right-zero-fill` x2 | `source_map/base64_vlq.cljs:35,40` | `src/main/clojure/cljs/source_map/base64_vlq.clj` | the CLJ implementation; the CLJS file declares `(ns cljs.source-map.base64-vlq)` requiring only `clojure.string` + `base64` — the function is `cljs.core:3060` |
| 39 | calls | `demunge` | `cljs/js.cljs:42` | `src/main/clojure/cljs/repl.cljc` | `js.cljs` ns does NOT require `cljs.repl`; `demunge` is `cljs.core:12108` |
| 40 | calls | `mm` | `cljs/spec/alpha.cljs:553` | `src/test/cljs/cljs/spec_test.cljs` | `mm` is a LOCAL `let` binding (`#(let [mm @mmvar] ...)`); binding a local to an unrelated test namespace |
| 41 | calls | `ns-interns` | `cljs/analyzer.cljc` | `cljs/analyzer/api.cljc` | `analyzer.cljc` does not require `cljs.analyzer.api`; the alias `ana` points elsewhere |
| 42-43 | imports/references | `com.cognitect.transit` | `vendor/cognitect/transit.clj:20` | `cljs/analyzer.cljc` | an `:import` of a JAVA CLASS, bound to a Clojure `(def transit (delay ...))` var in an unrelated file |
| 44-62 | calls | `path`, `add`, `a`, `b`, `array`, `-reduce` ... | assorted test files | assorted | same pattern: unrequired namespace, protocol/local symbol |

## The common shape

**45 of 62 (73%)** are protocol methods (`-lookup`, `-nth`, `-assoc`, `-find`, ... `-seq`, `-key`) or
core macros (`run-tests`) that the resolver bound to an arbitrary file in the corpus that happens to
declare a same-named symbol. The resolver is matching on NAME ACROSS THE WHOLE STORE without
filtering to namespaces the source can actually reach.

That is one defect with many instances, not 62 independent defects. It is still 62 WRONG rows,
because each row individually claims a binding the source contradicts.

## Why the previous 0.33% did not surface these

The previous checker asked only "does the target file declare a symbol of this name". Every row above
PASSES that test — that is exactly why it is wrong. The reachability dimension is what makes them
visible, and it is new in this measurement.
