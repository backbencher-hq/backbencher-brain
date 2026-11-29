;; CLJ-D76 (2026-11-29) — THE `is` OPERATORS ARE NOT CALLS.
;;
;; `(is (thrown? java.lang.Exception (boom)))` is clojure.test's assertion form: `thrown?`,
;; `thrown-with-msg?` and `thrown-with-cause-msg?` are OPERATORS the `is` macro expands, never vars
;; the program calls. The analyzer walked the form as an ordinary list and published
;; `calls -> thrown?` — a target no file in any corpus declares (315 rows on the 3-repo arm, the
;; third-largest residual `calls` class).
;;
;; `fails-with-cause?` is the fourth, and it is clj-kondo's OWN assertion helper rather than a
;; clojure.test one: it appears 100+ times in that project's test suite and is declared nowhere the
;; analyzer can see. It is treated the same way, by the same list, because the list is about the
;; SHAPE (`is`-family operand) and the shape is identical.
;;
;; THE OPERATOR'S ARGUMENTS ARE STILL CODE — `(boom)` and the exception class inside the form are
;; walked, so the call to `boom` below must survive. Dropping the whole form would trade one
;; fabricated edge for a lost real one, which is the failure mode this fixture's second half pins.

(ns clj.fixture.assert-operators
  (:require [clojure.test :refer [is deftest thrown?]]))

(defn boom [] (throw (ex-info "boom" {})))

(deftest thrown-operators
  (is (thrown? Exception (boom)))
  (is (thrown-with-msg? Exception #"boom" (boom)))
  (is (thrown-with-cause-msg? Exception Exception #"boom" (boom)))
  (is (fails-with-cause? Exception #"boom" (boom))))

;; The refer above proves the suppression is POSITIONAL in one direction only: a `:refer` of
;; `thrown?` names a real var, and Clojure's own test suite does refer it. Suppressing the operator
;; is therefore a decision about the SHAPE (an `is` operand), not about the name never existing.
