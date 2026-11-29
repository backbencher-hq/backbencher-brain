;; CLJ-D82 (2026-11-29) — A QUALIFIED DEFINING MACRO DEFINES THE SAME THING AS THE CORE SPELLING.
;;
;; `schema.core/defrecord`, `schema.core/defprotocol`, `potemkin/defprotocol`, `deftype+` are macros that
;; expand to the core form. A file that writes one declares exactly what a file writing the bare spelling
;; declares — and the analyzer's dispatch compared the WHOLE head against `"defrecord"`, so every
;; qualified spelling fell through EVERY branch.
;;
;; WHAT THAT COST, MEASURED (646 files, 3 repos): `(s/defrecord RecordSchema …)` published no class, no
;; field, no `contains`, no `export` — while `(RecordSchema. …)` in the same file still emitted
;; `instantiates -> RecordSchema`, an edge whose target no symbol answered (18 such rows across the
;; population). The construct is not exotic: schema's whole 4,252-file extent (the lane's own
;; deep-audit population) is written this way.
;;
;; BOTH DIRECTIONS ARE PINNED: the cluster and its members EXIST as symbols with their owners, the
;; relations are emitted from the right owner, and the constructor binds to the cluster the file itself
;; declares rather than to a stranger that happens to share the name.
(ns clj.fixture.qualified-defs
  (:require [schema.core :as s]
            [potemkin]))

(s/defprotocol Qualified (qmethod [this] [this x]))

(s/defrecord QualifiedRec [a b]
  Qualified
  (qmethod [this] a)
  (qmethod [this x] x))

(potemkin/defprotocol PotemkinProtocol
  (pmethod [this]))

;; the constructor of the cluster the file declares: `instantiates` names it, and it must bind here
(defn build [] (QualifiedRec. 1 2))
(defn build-map [] (map->QualifiedRec {:a 1 :b 2}))

;; the bare spellings must keep behaving identically — one rule, two spellings
(defprotocol BareProto (bmethod [this]))
(defrecord BareRec [c] BareProto (bmethod [_] c))
(defn build-bare [] (BareRec. 3))
