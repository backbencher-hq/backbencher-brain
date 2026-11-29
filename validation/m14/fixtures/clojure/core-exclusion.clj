;; CLJ-D89 (2026-11-29) — THE NAMESPACE CAN EDIT THE CORE SURFACE, AND THE EDIT IS BINDING.
;;
;; `(:refer-clojure :exclude [replace])` takes `replace` OUT of clojure.core for this namespace: after
;; it, `(replace s m r)` is a call to whatever ELSE provides the name (clojure.string's own var in
;; real code, a local helper in this fixture) — NOT a clojure.core call, and not a call that may be
;; silenced. The analyzer consumed the clause as DATA (correctly: its name list must never be read as
;; a libspec) and then dropped its MEANING, so `isCoreCallSuppressed` kept answering from the core
;; list alone and the call published nothing. That is the opposite defect to a fabricated row, and no
;; count that only looks for extra edges can see it.
;;
;; `:rename {map core-map}` is the other direction: `core-map` IS clojure.core's `map` under a local
;; spelling, so a call to it is a core call and must publish nothing (it is not a var in this file).
;;
;; MEASURED on the 646-file population: 93 `:refer-clojure :exclude` sites, 1 `:only` site and 1
;; `:rename` site. BOTH DIRECTIONS ARE PINNED below.
(ns clj.fixture.core-exclusion
  (:refer-clojure :exclude [replace] :rename {map core-map}))

(defn use-excluded [s]
  ;; `replace` is NOT clojure.core's here, so this IS a relationship
  (replace s "a" "b"))

(defn use-renamed [f xs]
  ;; `core-map` IS clojure.core's `map`: a core call, so NO relationship
  (core-map f xs))

(defn use-ordinary [f xs]
  ;; untouched core names stay suppressed
  (inc (count xs)))

(defn use-excluded-then-renamed [f xs]
  (core-map (fn [x] (replace x "1" "2")) xs))
