# CLOJURE DEEP REVIEW — 2026-11-29 (second pass: correctness, not resolution)

The first pass measured **resolution** and the lane passed it. The owner's objection was correct and this page is the answer to
it: resolution is not correctness, and two new instruments were built to measure what the passing number was hiding.

- **A** `script/m14/clojure/false-resolution-census.ts` → `validation/m14/measurements/clojure-false-resolution-census.json`
- **B** `script/m14/clojure/edge-truth-audit.ts` → `validation/m14/measurements/clojure-edge-truth-audit.json`

Both run over the **whole admitted population**: 646 files · 3 repositories · 0 parse failures · `.clj,.cljs,.cljc,.edn`.

> **The instruments were wrong first, and that is recorded rather than hidden.** Version 1 of A scored `refer = 0` on every type
> (its libspec scanner did not know that `(:use lib)` takes a BARE symbol spec and refers every name) and version 1 of B keyed
> declarations by NAME instead of by declaration, which produced four false-positive classes — two `n`s under two `ns` forms, a
> protocol method beside its record implementation, an export from a file's second namespace, and `java.lang`/cljs-core bare class
> names. A caught to 1,325 wrong-bound rows; B fell from 703 to 235. A measurement instrument that reports a defect it invented is
> worse than no instrument, so every number below is from the corrected version, and the corrections are in the sources.

## 1 · ROWS BOUND TO THE WRONG DECLARATION — 1,325

A row is **wrong-bound** when the gate resolves it but the binding is impossible in the language: nothing in the file's scope
declares the target, and the file never refers it. Scope is read from the file's own libspecs (`:refer`, `:only`, `:rename`,
`:refer :all`, `:use`, prefix lists).

| type | own-file | refer | member | unreferred-required | foreign-only | collision | no-decl | **WRONG** |
|---|---|---|---|---|---|---|---|---|
| `calls` | 6,401 | 541 | 4 | 2 | 574 | 54 | 1,119 | **630** |
| `uses` | 513 | 0 | 1 | 12 | 301 | 312 | 2,286 | **625** |
| `references` | 9 | 2 | 0 | 33 | 4 | 0 | 50 | **37** |
| `implements` | 85 | 12 | 0 | 0 | 33 | 0 | 2 | **33** |
| `instantiates` / `extends` / `exports` / `overrides` | — | — | — | 0 | 0 | 0 | — | **0** |

**The `uses` column is the sharper defect**: a member read is not a var, so a row that binds to a Function declaration has bound to
a thing that cannot be what it names. Measured by KIND over the rows that bind: **function 415 · property 72 · variable 15 ·
class 11 · no-kind 626**.

## 2 · ROW-LEVEL VIOLATIONS THE TARGET METRIC CANNOT SEE — 235 (after correction)

| check | rows | what it means |
|---|---|---|
| `overrides.target-owner-not-in-file` | 105 | the target's owner is not found under the spelling it is written in — `ns.Proto/m` names a protocol whose members the analyzer publishes under the BARE type name. **A key-space mismatch between the edge's endpoint and the symbol's `ownerName`**, i.e. the override target may not bind to the protocol it names. |
| `overrides.source-owner-not-in-file` | 45 | the source is a FOREIGN type (`Object/to-rdr`, `String/to-pbr`) — legitimate per CLJ-D62, and it means 45 override rows name a type no project file declares |
| `implements.bare-class-not-imported` | 45 | `(extend-protocol P Object …)`: the PROTOCOL is written bare and is declared in another namespace, so the row binds to whatever same-named thing the project holds |
| `instantiates.bare-class-not-imported` | 18 | `(RecordSchema. …)` where `RecordSchema` was never published — **`(s/defrecord RecordSchema …)` produces NO symbol at all** |
| `contains.nil-type-owner` | 10 | `(extend-protocol P nil (m …))` publishes `contains nil -> m`: the source names a TYPE THE LANGUAGE HAS but no symbol |
| `instantiates.qualified-name-undeclared` | 4 | `js/Error` and friends — a language namespace, exempt once the shape is recognized |
| `exports.foreign-namespace` | 3 | `:spec-syntax/a` (a KEYWORD exported as a declaration) and `clojure.core -> /` (a name that is itself `/`, published without its namespace) |
| `calls.duplicate` / `uses.duplicate` | 5 | the same (type, source, target, line) fact twice |

## 3 · THE FIVE REAL DEFECT CLASSES, EACH WITH ITS POPULATION

### D1 · QUALIFIED DEFINING MACROS PUBLISH NOTHING — 6 forms, unbounded consequence

`(s/defrecord RecordSchema [ab] …)` publishes **no symbol**: the record cluster, its fields, its `contains` rows and its `export`
are all absent, while `(RecordSchema. …)` still emits `instantiates -> RecordSchema`, which then binds to nothing or to a stranger.
Measured population in this corpus: **5 `s/defrecord` + 1 `s/defprotocol`** sites; the clj-kondo/non-corpus extent is larger (the
metabase extent used `schema.core/defrecord` throughout). `s/defn` / `mu/defn` are already handled — the rule was applied to
functions only.

### D2 · `import-vars` IS NOT A DECLARATION — 8 files, hundreds of calls

`(import-vars [clj-kondo.impl.rewrite-clj.node.comment comment?] …)` makes `comment?` a var **in this namespace**, re-exported from
another. The analyzer models no such form, so the name is absent from the file and every bare call to it binds to a FOREIGN
same-named declaration. This is the single largest source of the 574 `calls/foreign-only` rows: the whole clj-kondo
`rewrite-clj` inlined tree is built on it (`node.clj` alone imports ~40 names).

### D3 · MEMBER READS CARRY NO OWNER EVEN WHEN THE CLASS IS KNOWN — 415 wrong-kind + 613 wrong-bind

`uses` rows that name a member of a class the analyzer **already knows** (static interop `String/toUpperCase`, dot form with an
imported class, record field access on a known type) publish `memberClass` but not `metadata.owner`, so the fleet's OWNER CHANNEL
never runs. That channel (`incoming-rule.ts` `ownerChannelVerdict`, already honoured by the gate) withdraws the name binding and
either binds the member under its type or DECLINES the row. Leaving it unset is what lets `uses -> toString` bind to one of 20
unrelated `toString` declarations.

### D4 · EXPORT TARGETS THAT ARE NOT NAMES — 3 rows, and a rule

`(s/def ::a any?)` publishes `:spec-syntax/a` as an **Interface symbol and an export**. An export is a declared var; a keyword is a
spec REGISTRATION. `(defn / …)` publishes its export as `clojure.core//`→`/` in one path and `/` in another — a name that is itself
the separator needs its own spelling rule.

### D5 · THE `nil` TYPE PUBLISHES EDGES FROM A NON-SYMBOL — 10 rows

`(extend-protocol P nil (m [x] …))` yields `contains nil -> m` and `overrides nil/m -> P/m`. `nil` is a genuine type in Clojure
(CLJ-D59 is right about that), but an edge SOURCE that no symbol answers is a dangling incoming row for every consumer that reads
`to` by id. The choice — a `nil` symbol, or a language-typed source marker — is a ruling this lane must make and state.

## 4 · WHAT IS *NOT* A DEFECT (measured, so nobody chases it)

- **`calls/collision` 54**: `foo` is declared 39 times across clj-kondo's fixture corpus. Genuine project-level ambiguity.
- **`uses/no-decl` 2,286**: the interop wall. No per-file evidence names a receiver type; unchanged and still documented (CLJ-D78).
- **`overrides` redefinition rows (42)**: bare var → var by design; the audit now counts them apart and checks only that the target is declared.
- **`exports` from a file's SECOND namespace** (`(in-ns 'foo.foo)` after `(ns deprecated-var)`): correct (CLJ-D64) once the audit reads all namespaces.
- **`java.lang` / cljs-core bare class names**: the language's own implicit refers; a closed list, not a defect.

## 5 · CROSS-LANGUAGE, MEASURED HONESTLY

The corpus contains **11** class-shaped targets whose class a NON-Clojure file in the same repository declares (0 before the audit
was written to look). The incoming gate cannot see them at all: its key space is built from the LANE'S admitted files, so a
Java/Kotlin/Scala declaration is not a candidate by construction. Cross-language correctness is therefore **unmeasurable by the
current arbiter**, not measured-and-zero — a fact that belongs in the todo list, not in a verdict.

## 6 · THE ARITHMETIC THAT MUST NOT BE FORGOTTEN

Resolution counts (the arm of record): 43,413 edges · 30,227 resolved · 8,051 extOK · 983 bindOK · 770 ambiguous · 2,530 unresolved.
Correctness counts (this page): **1,325 of the 41,760 non-external rows bind to a declaration the file's own scope cannot reach**,
plus **235 row-level endpoint violations**. The two sets are disjoint measurements of the same edges: the arm says a target was
found, this page says whether the target could have been the right one.
