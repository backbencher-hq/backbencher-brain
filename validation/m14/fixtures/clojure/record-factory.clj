;; CLJ-D72 (2026-11-29) — `(map->Rec …)` IS A CONSTRUCTOR, NOT A CALL.
;;
;; A `defrecord` compiles two positional factories `->Rec` / `map->Rec` into the record's
;; namespace, and the analyzer already published `->Rec` as `instantiates`. `map->Rec` took the
;; generic-call branch instead, so every map-based record construction in the corpus published
;; `calls -> map->Rec` — a target that is a GENERATED factory no file declares, and therefore a
;; dangling edge (44 sites on the 3-repo arm: the largest single class of record-constructor
;; miss).
;;
;; The identity is the record's, not the factory's: `map->Rec` constructs `Rec`, so the edge names
;; `Rec` (this file's own, qualified) and the metadata records which factory spelling produced it.
;;
;; BOTH DIRECTIONS ARE PINNED HERE: the positional and map factories produce `instantiates` with
;; the cluster's qualified name, and NO `calls` edge may name either factory — the negative half is
;; what the mutation battery's `clojure/record-factory-as-call` needs in order to be red-able.
(ns clj.fixture.record-factory)

(defrecord Rec [a b])

(defn build-map [] (map->Rec {:a 1 :b 2}))

(defn build-positional [] (->Rec 1 2))

;; A record from another namespace: the written spelling names the cluster, so the edge keeps the
;; qualifier the source wrote and does not claim a namespace this file does not declare.
(defn build-foreign [] (other.ns/map->Other {:a 1}))

;; Not factory forms, and must not become `instantiates`: a bare `map->` with no record (not a
;; symbol), and an ordinary function call that merely mentions the record in its name.
(defn not-a-factory [x] (my-map->Rec x))
