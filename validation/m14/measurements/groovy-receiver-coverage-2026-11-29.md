# THE RECEIVER-TYPE CHANNEL FOR `calls` — the index is built, and the proof case does not exist

Date: 2026-11-29 · Lane: groovy · Status: **Commit 1 landed (index inert); Commit 2 STOPPED on a measured finding, as instructed.**

## What was built

`buildReceiverTypeIndex` in `src/ast/real-groovy-analyzer.ts` — a per-file map of local name → declared
type, from four facts the file states: a declared **parameter** type, a declared **field/property**
type, a `def x = new Foo()` **binding**, and a **cast**. It carries the four refusals (no `self`/`super`,
no chains deeper than one segment, no name with two conflicting types in one file, and pooled-callsite
disagreement must withdraw).

**IT IS INERT.** No edge carries `metadata.owner`; verified — `edges carrying metadata.owner: 0`.
The build publishes only a count on the file metadata so it is auditable:

```
references-reserved-root.groovy → names 2 · conflicts 0 · sightings {field: 2}
RestfulResourceMappingSpec.groovy → names 4 · conflicts 0 · sightings {parameter: 2, binding: 3}
```

## Commit 2's gate: the proof case does not move — it does not EXIST

The lead's instruction was explicit: measure `RestfulResourceMappingSpec.groovy` alone, and *if the file
does not move, stop and report before going wider — a 486-row proof case that does not move is a much
cheaper finding than a whole arm that does not move.*

```
file: grails-core/grails-web-url-mappings/src/test/groovy/grails/web/mapping/RestfulResourceMappingSpec.groovy
calls edges: 804
  claimable (receiver type written in-file): 1
  not claimable                            : 803
  top targets: matchAll(486) link(99) find(42) getUrlMappingsHolder(25) size(25)
  samples: ctx:MockApplicationContext -> registerMockBean
```

**1 of 804.** The 486 `matchAll` rows are unreachable, and the reason is visible in the source:

```groovy
def urlMappingsHolder = getUrlMappingsHolder {      // ← a CALL, not `new Foo()`
    "/api/work"(resources:"work")
}
urlMappingsHolder.matchAll('/api/work', 'GET')      // ← the receiver has no WRITTEN type
```

`urlMappingsHolder` is bound to a **method call**, so its type is the factory method's return type —
a fact the file does not state locally. `getUrlMappingsHolder` is declared in a *different* module
(`grails-testing-support-web/.../UrlMappingsUnitTest.groovy:91`, returning `UrlMappingsHolder`). The
receiver's type is therefore **knowable only by cross-module method-return inference**, which is a
different and much larger instrument than a receiver-type index.

## The slice census — the same shape at scale

300 files, the same slice as the round's other censuses:

```
calls edges: 3,228   bare: 3,226
  receiver has a WRITTEN type in-file  : 300   (9.3%)   ← the channel CAN reach these
  receiver has NO written type in-file : 898  (27.8%)   ← a receiver index cannot move these
  no single-segment receiver (chain / literal / free call): 2,028 (62.9%)
```

Typed samples, so the positive class is real and not hypothetical:
`project:Project -> configure` · `includedManuals:ListProperty -> addAll` · `versions:String -> each` ·
`baseExtension:BaseExtension -> isSnapshot`.

## ⇒ VERDICT: this matches kotlin's finding, and the arm is NOT run

Kotlin measured its `calls` residual at **79.6% true ambiguity on a fluent DSL** and concluded a
receiver index cannot move it, because on such a DSL the receiver carries no written type. **Groovy is
the same shape, and worse**: 62.9% of bare calls are not even single-segment receivers, and of the rest
only 9.3% have a type written in the file. The buildable ceiling on this slice is **300 rows**, and the
proof case that was supposed to demonstrate a whole-file movement has **one** movable row.

The lead's expectation was checked first and cheaply: *"your 65.9% corpus-declared figure includes both
cases — if most of it is DSL-with-no-written-receiver, commit 2 will tell you cheaply."* It did. **The
65.9% is not a receiver-typing deficit; it is a dynamic-DSL surface with no written receiver types.**

## What that means for the 65.9%

Those rows name methods the corpus declares, but they are reached through receivers whose types Groovy
**deliberately does not write** (`def x = factory { ... }`, builder DSLs, `Mock(...)`, Spock/Gradle
closures). Recovering them needs either cross-module return-type inference (large, and beyond a
receiver index) or accepting them as a named, permanent residual. **Recommendation: rule them, don't
chase them this round.**

## The inert index is PROVEN inert, not asserted

The analyzer's digest changed, so the sign-off gate correctly flagged the instrument STALE. Rather than
refresh the digest on the strength of a comment, the slice was re-measured and every row compared:

```
type           edges  resolved    unres   extOK  extFAIL
calls           7462      1083     5593       0        0   UNCHANGED
references      3310        71     3160      71        0   UNCHANGED
uses            1031       175      739       0        0   UNCHANGED
instantiates     808       151      604       0        0   UNCHANGED
decorates        608         1      120     486        0   UNCHANGED
TOTAL          18936      3952    10647    3367        0   UNCHANGED
```

**Every type byte-identical to the pre-index run.** That is what "inert" has to mean: not that no code
changed, but that no NUMBER changed. The digest was then refreshed from a measurement rather than from a
claim.

## Gates at this commit

fixtures **84/84** · mutants **78/78 CAUGHT, 0 survived** · writer self-test **5/5 PASS** ·
`edges carrying metadata.owner: 0` (the index is inert, proven rather than asserted).
