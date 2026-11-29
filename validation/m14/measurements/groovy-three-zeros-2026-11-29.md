# THE THREE ZEROS — `renders`, `mixes_in`, `part_of`, and `depends`

Date: 2026-11-29 · Lane: groovy · The brief's core question: **real absence, missing emitter, or
unsatisfiable gate?** A verdict for each, with the three-part test applied (grammar node / analyzer
payload / corpus count).

## `mixes_in` — REAL ABSENCE in Groovy, proven by the language's own composition mechanism

**Verdict: REAL ABSENCE. There is no Groovy construct this vocabulary value denotes.**

The fleet's `mixes_in` means a class COMPOSES a mixin into its supertype chain — scala's
`extends A with B` (`real-scala-analyzer.ts:4024`, 4 sites), dart's `class C with M`. Groovy has no such
clause, and the corpus proves it:

```
class/trait declarations using a `with` clause : 0     <- the scala/dart shape does not exist in Groovy
trait declarations                             : 302
implements clauses                             : 3,182 <- Groovy composes a trait with `implements`
@Mixin annotations                             : 0     <- REMOVED from Groovy in 2.3
withTraits(...) runtime composition             : 3
```

**Groovy's trait composition IS `implements`** — `class C implements T` — and this lane already emits
`implements` (3,007 edges / 1,224 resolved). Emitting `mixes_in` for the same clause would DOUBLE-COUNT
one construct under two vocabulary values, which is exactly what the vocabulary's own doc forbids
(`types.ts`: a mixin "is not `extends` … and it is not `implements` (no conformance is declared)" — but
in Groovy a trait **does** declare conformance, so `implements` is the correct value).

`@Mixin` is not a missed emitter: it was **removed from the language in Groovy 2.3** (2014) and the
corpus contains zero. The 302 traits and 3,182 implements clauses are the modern mechanism and they are
covered.

**The interesting near-miss, named:** `@Delegate` (117 occurrences) IS a real composition construct —
but it is an ANNOTATION, and this lane already publishes it as `decorates` (`@Delegate` is in the
`groovy-annotation-libraries` vocabulary; 113 edges certified externally). It is not `mixes_in`: the
delegated type is composed as a FIELD, not into the supertype chain, and the vocabulary's definition is
explicitly about the chain.

## `part_of` — REAL ABSENCE: the directive is Dart's, not Groovy's

**Verdict: REAL ABSENCE.** `part`/`part of` are **Dart** directives (`types.ts` says so: "Measured on
Dart (`part 'x.dart'` / `part of`)"). Groovy has no part-file mechanism — a Groovy file is a
compilation unit or a script, and there is no directive that splits a library across files.

Corpus check: `^\s*part\s` matches **1** line, and it is ordinary code (`part = part.trim()`), not a
directive. The grammar produces no `part_of_directive` node for Groovy (probed: `part 'x.groovy'` parses
as a `juxt_function_call` with a `character_literal` — the string is not even a string literal).

## `renders` — REAL ABSENCE: the vocabulary value is about JSX/TSX element creation

**Verdict: REAL ABSENCE, and the closest call of the three.** `renders` is defined in `types.ts` as
"a component RENDERS another component … Measured population is TSX/JSX (`<Button/>` inside a
component)". That construct does not exist in Groovy: there is no JSX, and a Groovy "view" is either a
GSP template (`.gsp`, NOT a `.groovy` file, so it is outside this lane's admitted extensions) or markup
built imperatively.

Corpus: `MarkupBuilder`/`StreamingMarkupBuilder` appear **83** times, and they build XML by imperative
method calls (`new MarkupBuilder(w).html { … }`) — there is no `<Component/>`-shaped element-creation
node and no component identity to point an edge at. The builder's `html`/`div` calls are DSL method
calls, published today as `calls`, which is the honest value: nothing is being *rendered as a component*.

**A candidate remedy examined and REFUSED:** one could emit `renders` from `TagLib` classes (129 files)
to the tags they define. That is a gate that would be **unsatisfiable in the vocabulary's terms** — a
tag library DECLARES tags and the GSP layer invokes them; no `.groovy` file names a rendered component,
so the target of every such edge would be a symbol the analyzer never sees. Emitting it would fabricate
a relationship at confidence the store cannot check. Refused, with the count, rather than shipped.

## `depends` — NOT A VOCABULARY VALUE

**Verdict: NOT APPLICABLE.** `depends` is not one of the 14 emitted values. `DependsOn` was REMOVED from
the enum on 2026-10-17 (`types.ts:220`) and now exists only as the DERIVED
`GraphIntelligence.RelationshipType.DependsOnDerived` in `graph.ts`, computed by the engine over stored
edges. An analyzer cannot and must not emit it.

## Summary — all 15 values have a verdict

| value | groovy verdict |
| --- | --- |
| calls, uses, contains, imports, exports, references, extends, implements, overrides, instantiates, decorates | **EMITTING** (11 values, all with edges) |
| `mixes_in` | **REAL ABSENCE** — Groovy composes traits with `implements` (3,182 clauses), already emitted; `@Mixin` removed from the language in 2.3, 0 in corpus |
| `part_of` | **REAL ABSENCE** — a Dart directive; Groovy has no part-file mechanism (0 real occurrences) |
| `renders` | **REAL ABSENCE** — the value is JSX/TSX element creation; Groovy builds markup imperatively (83 builder sites, no component identity). A TagLib-based emitter was examined and refused as unsatisfiable |
| `depends` | **NOT APPLICABLE** — not a vocabulary value; derived by the engine, never emitted |
