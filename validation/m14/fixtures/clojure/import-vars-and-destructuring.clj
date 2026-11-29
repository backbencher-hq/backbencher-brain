;; CLJ-D83 / CLJ-D84 (2026-11-29) — TWO WAYS A NAME IS LOCAL WITHOUT BEING A `def`.
;;
;; CLJ-D83: `(import-vars [donor-ns a b])` (potemkin and its twins) COPIES vars into this namespace.
;; After it, `comment?` is a var OF THIS NAMESPACE — public and callable bare — and the analyzer
;; modelled nothing, so every bare call to such a name bound to a FOREIGN same-named declaration.
;; MEASURED: the single largest source of the 574 `calls/foreign-only` rows; clj-kondo's inlined
;; rewrite-clj tree is built on it (`node.clj` imports ~40 names in one form).
;;
;; CLJ-D84: destructuring is NESTED, and a name inside a nested pattern is still a binding.
;; `(for [[name f msg] triples] (f msg))` binds `f`; every branch of the binding scan read only the
;; DIRECT children of a binding vector, so `f` was published as a call to a bare name that the
;; project answered with a stranger's var (`hooks.rum/f`). Same for `(defn f [[a b]] (a b))`,
;; `{:keys [x y]}`, and a method implementation's parameter vector
;; (`(extend-protocol P T (m [this] (m* this)))` — `this` is a local, not a var).
;;
;; BOTH DIRECTIONS ARE PINNED: the imported names EXIST as public Variables of THIS namespace with
;; their donor recorded, the destructured names are spelled as BINDINGS (`<caller>\0<name>`), and no
;; bare call to any of them may appear.
(ns clj.fixture.import-vars-and-destructuring
  (:require [clj.fixture.donor :as donor]))

(import-vars
  [clj.fixture.donor donor-fn donor-value]
  [clj.fixture.donor.other other-fn])

(defn uses-imported []
  (donor-fn (other-fn donor-value 1)))

;; the imported name is used bare, exactly as the construct intends
(defn calls-imported-directly []
  (donor-fn donor-value))

;; CLJ-D84: nested destructuring in every binding family
(defn nested-param [[a b]] (a b))

(defn for-destructuring [triples]
  (for [[name f msg] triples]
    (f msg)))

(defn map-destructuring [{:keys [x y] :as whole}] (x y whole))

(defprotocol Destructured (dmethod [this] [this x]))

(defrecord DestructuredRec [field]
  Destructured
  (dmethod [this] (dmethod this field))
  (dmethod [this x] (dmethod this (+ field x))))
