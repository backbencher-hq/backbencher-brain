;; CLJ-D91 / CLJ-D92 / CLJ-D92b (2026-11-29) — THE THREE IDENTITIES A BARE NAME CAN CARRY.
;;
;; CLJ-D91: `clojure.lang.RT` imports `java.lang.*` (CLJ-D70's closed list) AND `java.math.BigInteger`
;; and `java.math.BigDecimal` — which is why `(BigInteger. 1)` compiles with no `:import` at all.
;; MEASURED: 3 files use a bare `(BigInteger. …)` and NONE imports `java.math`, including clojure's own
;; `core.clj` (`(BigInteger. x)` inside `bigint`). The written leaf named nothing.
;;
;; CLJ-D92: a REFERRED protocol is that namespace's type. `(:require [donor :refer [DonorProto]])`
;; brings the protocol into scope by name, so `(extend-protocol DonorProto …)` names
;; `clj.fixture.donor/DonorProto`. Measured: 45 `implements` rows in clj-kondo's inlined rewrite-clj
;; tree (all of `rewrite-clj/node/coerce.clj`), every one bound to a stranger's declaration.
;;
;; CLJ-D92b: a PREFIX LIST's sub-spec refers names too — `[clj.fixture [donor :refer [DonorProto]]]`
;; is the spelling clj-kondo's vendored tree uses throughout, and the prefix branch read only `:as`.
(ns clj.fixture.core-identities
  (:require [clj.fixture.donor :refer [DonorProto]]
            [clj.fixture [donor2 :refer [SecondProto]]]))

(defn bigint-of [x] (BigInteger. (str x)))
(defn bigdec-of [x] (BigDecimal. (str x)))

(extend-protocol DonorProto
  String
  (donor-method [_] :string)
  nil
  (donor-method [_] :nil))

(deftype Second [] SecondProto)
