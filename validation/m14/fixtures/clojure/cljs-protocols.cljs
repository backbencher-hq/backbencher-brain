(ns clj.fixture.cljs-protocols)

;; CLJ-D90: `cljs.core` is referred into every cljs namespace implicitly, so a BARE cljs.core
;; protocol is the LANGUAGE's, not the project's: `(deftype T [] IPending ...)` means
;; `cljs.core/IPending`. The written leaf bound to whatever same-named thing the project held
;; (measured: 45 `implements` rows over the population).
(deftype PendingThing []
  IPending
  (realized? [_] true))

(deftype Writer []
  IPrintWithWriter
  (-pr-writer [_ writer _] (writer "x")))
