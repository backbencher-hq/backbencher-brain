# groovy.md

## Language

- Analyzer file: `src/ast/real-groovy-analyzer.ts`
- Parser: patched `tree-sitter-groovy` (WASM in `wasm/tree-sitter-groovy.wasm`; grammar source vendored at `grammars/tree-sitter-groovy/`; also mirrored to `~/.bb/wasm`)
- Build toolchain (verified, replaces an earlier unverified claim): **`tree-sitter-cli` 0.25.1 + `tree-sitter-java` 0.23.5**, then `tree-sitter generate && tree-sitter build --wasm`. No emscripten: the CLI's bundled WASI toolchain is sufficient. `grammar.js` does `require("tree-sitter-java/grammar.js")`, so the grammar **cannot be generated at all** without that package installed.
- Shipped wasm sha256: `f1e68cb398e63f3498c63b1675bb65496a33bd194efb65ec461bb3f589cece04`.
  **Corpus baseline (re-measured 2026-11-29): 0 of 8,102 files fail to parse** — `parse failures: 0
  degraded (regex fallback): 0` over the whole admitted population
  (`validation/m14/measurements/groovy-baseline-full-2026-11-29.txt:8`).
  The sentence that used to sit here — "215 of 7,114 files fail to parse" — is **withdrawn**: it named a
  population nothing on this host produces (see *Corpus pin* below) and it is contradicted by every run
  of the gate at every file count tried (10, 60, 300, 500, 4,000, 6,000, 8,102).
- **Reproducibility check — CORRECTED.** This doc previously repeated the lane's older claim that `tree-sitter build --wasm` is *not* byte-reproducible (two builds of identical source differ). That was measured with the historical emscripten toolchain. With the pinned toolchain above it **is** byte-reproducible: two independent builds and the committed artifact all produce sha256 `f1e68cb398e63f3498c63b1675bb65496a33bd194efb65ec461bb3f589cece04`. So a hash comparison is now a valid first check.
  Behaviour is still the check that matters, because it is the one that survives a toolchain change:
  `script/m59/groovy-grammar-ab.mts` parses every corpus file with both wasms and compares the
  ERROR/MISSING count and a hash of the node-type sequence.
  **Current state of that check (2026-11-29): it CANNOT RUN on this host.** Its first positional
  argument (or `/tmp/groovy-rebuild.wasm` by default) is the rebuild to compare, and no such artifact
  exists — the script exits with `no rebuild to compare: /tmp/groovy-rebuild.wasm`. The claim that used
  to sit here ("7,114 files, 7,114 identical parse trees, 0 differences, 1,205 ERROR/MISSING on both
  sides") is therefore **unreproducible today**, and it is quoted as history rather than as a current
  result. Build a rebuild first, then run it:
  ```
  npx tsx script/m59/groovy-grammar-ab.mts /tmp/rebuild.wasm
  ```
  (`GROOVY_CORPUS` overrides the corpus; it defaults to `<corpus-root>/bb_tests/xml/repos/grails-core`,
  which is not present on this host — pass `GROOVY_CORPUS=/home/ishaq2321/bb_tests/repositories/grails-core`.)
- Parse-error triage: `script/m59/groovy-parse-triage.mts` groups corpus failures by normalised
  first-error signature, separating templates from real source. **The 56-template / 159-real-source
  split it used to report is withdrawn with the population it was measured on**: with 0 parse failures
  over 8,102 files there is no file population left for it to triage. ERROR/MISSING *nodes* can still
  occur inside files that recover cleanly, which is a different measurement and is not counted here.
- Language detection: extension `.groovy` / `.gradle` → `language-detection.ts`
- Wired in: `engine.ts getAnalyzer` → `RealGroovyAnalyzer`

### Grammar patch (M12.06)

Both upstream Groovy grammars are incomplete — on *different* constructs:

| Construct | amaanq v0.1.2 (previously wired) | murtaza64 v0.0.1 (alternative) |
| --- | --- | --- |
| Untyped params `def dyn(arg)` | ❌ | ✅ |
| Safe-nav `?.`, spread `*.`, elvis `?:` | ❌ | ✅ |
| Trait | ❌ | ✅ |
| Constructor `Foo(String a)` | ✅ | ❌ (catastrophic) |
| Enum, generics, static-init, Spock names | ❌ | ❌ |
| Newline-terminated fields/members | ❌ (silent missing-`;`) | ❌ |

amaanq fails the most common Groovy idioms; murtaza fails the constructor
itself. Neither reaches the M12 bar of zero parse errors + zero missing
tokens on a real corpus. The wired grammar was therefore patched in-repo
(grammar source vendored for reproducibility): untyped/optional-type
`formal_parameter`, `trait_declaration`, safe-nav `?.`, spread `*.`,
elvis `?:`, `as` casts, Spock string method names, `[:]` empty maps,
newline-terminated `field_declaration`/`constant_declaration` (Groovy's
DELIMITER instead of Java's required `;`), newline-separated enum members,
single-expression closure bodies, command chains, and the ~15 genuine
Groovy ambiguities resolved via tree-sitter `conflicts` (parenthesized
expression / untyped param list / lambda params / reserved identifiers).
The patch is surgical: the grammar is a fork of tree-sitter-java
(v0.23.4 pinned), so the Groovy surface is layered onto a proven Java base.

Result as written in M12.06: "33/33 construct matrix clean" and "0/400 grails-core
sample files with grammar errors or missing tokens". **The 0/400 figure was
false and is corrected below (2026-09-14, M49 W17).** The patch is real and it
did move the needle — the pinned grammar parses untyped params, safe-nav `?.`,
spread `*.`, elvis `?:`, traits, `[:]` maps, GString nested quoting, Spock string
method names and single-arg command chains, all of which the stock amaanq build
rejects — but it does not deliver the four cells below, and it never delivered a
clean corpus.

> **Correction (M49 W17, issue #742).** Measured over all **6,564** tracked
> `*.groovy` files through the production `parseFile` pipeline:
> **3,874 error files (59.0%)** — 3,172 with a true `ERROR` node (48.3%) and
> 2,014 with a `MISSING` token (30.7%). The **same 400 files this section names
> measure 250/400 (62.5%)**. A 15-cell construct probe against the committed
> wasm (`wasm/tree-sitter-groovy.wasm`, `93fb188ab031`) passes 11 and **fails
> four the patch claims to fix**, each named in the patch list above: `as` casts,
> newline-terminated field declarations, an unbraced body followed by another
> statement, and enum constructor arguments. `MISSING ;` is the single largest
> derived failure class (2,698 nodes corpus-wide) — i.e. the newline-terminator
> work is the largest remaining gap, not a solved one.
>
> Why it survived from M12 to now: the claim had **no executable evidence**.
> `script/m12/` carries a `*-corpus-errors.ts` for 35 languages and none for
> java, kotlin, scala or groovy, and `script/verify-m12-final-audit.ts` passes
> regardless. The measurement now exists —
> `script/m12/jvm-corpus-errors.ts` writes
> `validation/m12/results/groovy-corpus-errors.json` — and its failure classes
> are derived from the parse tree rather than hard-coded, so the number in this
> document cannot drift from the measurement again.
>
> **Rebuild (M49 W18, issue #742 — closes the last environment claim).** W17
> registered the grammar fix as *blocked on a wasm rebuild needing emscripten*.
> That was wrong: the grammar source is vendored in-repo
> (`grammars/tree-sitter-groovy/`) and the local `tree-sitter` CLI builds wasm
> with its bundled WASI toolchain (`tree-sitter generate && tree-sitter build
> --wasm`). Rebuilt, the pinned grammar now passes the **full 15/15 construct
> matrix** (all four cells above now pass), `MISSING ;` corpus-wide is **340
> nodes** (from 2,698), and the measured corpus failure falls from **58.5% to
> 24.5%** (tree walk) / **59.0% to 25.0%** (production pipeline); the recorded
> 400-file sample falls from **250/400 (62.5%) to 115/400 (28.7%)**. Constructs
> added by the rebuild: `as` coercion, `=~`/`==~`, closure parameter lists
> (including typed), untyped modifier fields, newline-terminated `throw` /
> `super(…)` / annotation members, spread call arguments, and the **empty
> single-quoted string** `''` (Java's inherited `character_literal` is
> `repeat1`). Pins: fixture `groovy/grammar-rebuild-constructs`, groovy fixtures
> 46/46, and all 550 mutants caught (`groovy/as-cast-drop` had been silently
> surviving on a dead mis-parse marker and was re-keyed). Residual class —
> slashy strings `/…/`, spread-map `f(*:map)`, GString nested quoting — is
> registered separately; see `reviews/m49-w18-groovy-grammar-rebuild.md`.
>
> The corpus is therefore **not clean** at 21.9% error files; what changed is
> that the largest classes named here are fixed and measured, and the remaining
> work is ordinary grammar work rather than an environment claim.

## Symbol contract

| Field | Supported? | How extracted (AST node/field) |
| --- | --- | --- |
| name | ✅ | `class_declaration`/`interface_declaration`/`trait_declaration`/`enum_declaration`/`method_declaration`/`constructor_declaration`/`field_declaration` → `name` field; enum members → `enum_body` constant names; constructors normalized to `constructor` |
| kind | ✅ | class → Class, trait/interface → Interface, enum → Enum, enum member → EnumMember, method → Method, constructor → Constructor, `static final` field → Constant, plain field → Property |
| qualified/container name | ✅ | `id` = parent chain + name; `parent` = enclosing symbol name |
| ownerName / ownerKind | ✅ | enclosing type symbol (class/trait/interface/enum); top-level declarations have no owner |
| range (start/end line + column) | ✅ | `startPosition`/`endPosition` (1-based lines, 0-based columns — same as Java/Kotlin) |
| parameters | ✅ | `formal_parameters` → `formal_parameter` (name + optional type); constructor params likewise |
| returnType / type | ✅ | `type` field on method/field/param; `void`/inferred handled |
| documentation/comments | ❌ (not extracted) | non-goal for M12.06 (matching the Java-family fixture contract) |
| complexity metrics | ✅ | cyclomatic on `if`/`while`/`for`/`switch`/`try`/`catch`; `complexity` = symbols × 1.5 |
| syntax errors | ✅ | ERROR/MISSING nodes pushed as warning `ParseError` (never silently dropped) |
| decorators/attributes | ✅ | `annotation` nodes → pattern flags (`@Override`, `@Test`, `@Transactional`, etc.) |

## Relationship ontology

Measured verdicts (M60, analyzer/GROOVY); the detailed table follows this canonical heading.

Every row below is a MEASUREMENT through the production entry
(`src/ast/pool-worker.ts` `parseFile`, which is what `parallel-indexer` stores),
over **all 2,825 tracked `*.groovy`/`*.gradle` files** of the pinned corpus
`<corpus-root>/groovy`, in **15 shards of 200 with none
lost** (`script/m60/groovy-ontology-census.ts --from N --max 200`). The shard flag
exists because the engine's per-file watchdog kills the whole process on a
wall-clock timeout, which on a shared box truncates a single-pass corpus run
silently.

The `project-resolved` column is question 5 with the right denominator: both
endpoints resolved against the WHOLE PROJECT's 24,640 distinct symbol names rather
than the same file's (`script/m60/groovy-project-resolution-census.ts`, which
reports both figures and states in its own header why the per-file number is the
wrong denominator for most of this graph — an `extends` target is usually declared
in another file, and an `imports` target is a dotted module path by construction).

| Relationship type | Emitted? | Corpus edges | Files | project-resolved | Confidence (measured) |
| --- | --- | --- | --- | --- | --- |
| calls | ✅ | 82,994 | 2,515 | 55.7% | 0.70 ×82,878 · 1.00 ×116 |
| uses | ✅ | 19,764 | 1,565 | 49.2% | 0.60 ×18,830 · 0.90 ×668 · 1.00 ×266 |
| contains | ✅ | 27,267 | 2,490 | 100.0% | 1.00 |
| imports | ✅ | 10,596 | 2,373 | 99.2% | 0.90 |
| references | ✅ | 10,858 | 2,377 | 98.8% | 0.90 ×10,617 · 0.95 ×241 |
| exports | ✅ | 4,350 | 2,505 | 82.9% | 1.00 |
| extends | ✅ | 1,123 | 871 | 72.0% | 1.00 |
| implements | ✅ | 379 | 202 | 61.2% | 1.00 |
| overrides | ✅ | 872 | 288 | 100.0% | 0.50 ×805 · 1.00 ×67 |
| instantiates | ✅ | 12,054 | 1,250 | 27.2% | 0.95 |
| decorates | ✅ | — | — | — | 1.00 |

Run-to-run variance, disclosed because the numbers above are compared against a
before-run: the pool's per-file `analyzer timeout` fallback returns a degraded
result under load, so a second pass over the same 2,825 files at the same commit
moved `contains` by 36 of 27,267 (0.13%), `overrides` by 14 of 872 (1.6%) and
`imports` by 25 of 10,596 (0.24%). The only delta this change can cause is in
`uses` (−115 edges on the same file set, and +1.4 points of project-wide
resolution), because `collectFieldAccessUses` emits nothing but `uses`.

**All ten types are EMITTED.** None is RULED and none is outstanding: the two that
were missing at handover (`imports`, `exports`) are real Groovy constructs, were
implemented, and are measured above.

| Relationship type | How resolved |
| --- | --- |
| calls | `method_invocation` → `name` field; command-chain `juxt_function_call`; `leading_dot_call`; `explicit_constructor_invocation` (`super`/`this`, honest literal target). Source = the enclosing method, or the `(script)` sentinel at script level. **Single pass** — no duplicate edges. |
| extends | `superclass` → type child (class/trait → class); `extends_interfaces` → type children (interface → interface). |
| implements | `super_interfaces` → type children (class/trait → interface/trait). |
| instantiates | `object_creation_expression` (`new Type(...)`), with `type_identifier`, `generic_type` or `scoped_type_identifier` receivers. |
| decorates | one edge **per decorator** on a declaration (`real-groovy-analyzer.ts:555`, the annotation post-pass). Source = the DECORATED declaration's symbol name; target = the decorator expression **as written** (the annotation's short name, taken from `sym.decorators`); confidence **1.0**; `line_number` = the decorator's own line, carried from `sym.metadata.decoratorLines` so two decorators on one declaration get their own lines rather than the declaration's. |
| overrides | `@Override`, or an un-annotated instance method; three resolution tiers recorded in `metadata.reasonCode` — `exact-in-file` (1.0), `companion-index` (0.85), `first-parent-guess` (0.5). |
| uses | `field_access` → leaf identifier; `array_access` reads; `leading_dot_call` member reads; GString interpolation reads. A receiver that is not a plain name yields **no** source and the read is attributed to the enclosing method (see the receiver section below). |
| references | import MENTIONS (target = the dotted module path) plus declared-type references, qualified names only (see the qualification rule below). |
| imports | one dependency per `import_declaration`, in all five Groovy forms, named in `metadata.relationshipType`: `single_type`, `on_demand_type`, `static_member`, `static_on_demand`. The `as` alias stays metadata and is never the target. |
| exports | the importable units a file publishes — top-level types and top-level script methods — **sourced at the PACKAGE**, so `exports.source + "." + exports.target` reconstructs exactly the dotted name an `imports` edge targets. Two language-rule gates, each measured: a named package (a default-package type has no importable name; 270 of the 2,825 corpus files declare no package) and `visibility === "public"` (measured: 3,689 top-level types with no modifier written — Groovy's default is public — 39 written `public`, 5 `private`, 1 `protected`; the gate costs 6 rows and saves 6 fabrications). |
| contains | owner → owned symbol via `ownerName`; top-level declarations never self-contain. |

### The two rules narrower than the family, and what each costs

Both are deliberate. Both are counted here rather than left in a comment, because a
narrowing that is not counted reads as coverage.

1. **`references` declared types are QUALIFIED-ONLY.** `collectDeclaredTypeRefs`
   drops every bare type name (`if (!t.name.includes(".")) continue`). Measured with
   `script/m60/groovy-bare-type-ref-census.ts` over all 2,825 files: 47,302
   declared-type positions visited, **158 qualified names written against 24,049
   bare names refused** — 50.8% of positions — of which **29.6% are followable** (a
   type declared in the same file, 950, or imported by a dotted path whose leaf
   matches, 6,239); the other 16,860 name a JDK/stdlib/Gradle type this corpus
   cannot bind. The lane's stated reason is its hand-audited truth: 79 relationship
   rows with **no bare target anywhere in them**. The java analyzer emits bare names
   deliberately, with the defect that made it do so named in its own comment
   (`GormProperties.java -> String`, `Opcodes.java -> Integer`). Two committed
   contracts disagree and the adjudication belongs to the owner.
2. **A `uses` read at script level is sourced at the receiver variable.** A read
   with no enclosing class or method takes the receiver's own name as its source,
   and this lane does not publish locals as symbols. That is why `uses` resolves at
   47.8% project-wide while `contains` resolves at 100%, and it produces 166
   `uses X -> X` self-edges corpus-wide (`args -> args`, `__parts -> __parts`) where
   the receiver and the leaf share a name. Named for the record; not changed, because
   the alternative (`(script)`) is a family-wide vocabulary decision (GAD2/M14.1).

### `overrides` is mostly a guess on this corpus, and the number says so

Corpus-wide **805 of 872 `overrides` edges (92.3%) are `first-parent-guess` at
confidence 0.50** — the tier-3 fallback that fires when an `@Override` method's
parent lives in another file and no companion index is supplied. Only 67 edges
(7.7%) reach `exact-in-file` at 1.0. That is the honest shape of the construct on a
large codebase (Groovy scripts and Gradle build logic inherit from types this corpus
does not contain), and the tier exists so these never contaminate thresholded
analysis — `patterns.ts` filters at ≥ 0.7. Reported rather than presented as
verified override resolution.

### A name recovered from source text instead of from the node (M60)

`collectFieldAccessUses` took both endpoints of a `uses` edge out of
`node.text.split(".")`: the receiver from the first segment and the member from the
last. That is correct only while both are bare identifiers, and three ordinary
Groovy shapes are not — for the receiver:

| written | receiver node | pre-fix SOURCE |
| --- | --- | --- |
| `new File(dir).canonicalFile` | `object_creation_expression` | `new File(dir)` |
| `verdicts[0].rev` | `array_access` | `verdicts[0]` |
| `(m).label` | `parenthesized_expression` | `(m)` |

— and one for the member. A member can be written as a **string literal**, which is
the Gradle DSL's spelling of a dotted property key:

| written | `field` node | pre-fix TARGET |
| --- | --- | --- |
| `buildModel.properties.'maven.compiler.release'` | `character_literal` | `release'` |

Measured over all 2,825 files by `script/m60/groovy-r7-census.ts`, whose endpoint
classes are counted in five buckets rather than two (see its header for why a single
"does it look like a name?" test is wrong in three directions at once). Before the
fix, the `punctuated` bucket — an endpoint carrying a character that appears in no
name this lane or the language writes — held **32 rows in the first 60 files** of
`uses` alone; the count is deliberately held apart from the `(script)` sentinel count
so the two populations are never added into one reassuring total.

The receiver is now read from the node's `object` field and the member from its
`field` field. A receiver that is not a name yields **no** source, the read being
attributed to the enclosing method — the rule the walk already applied to a receiver
it could not resolve. This is the defect the `calls` walk was already fixed for
(`buildGroovyQualifiedCall`'s comment records `db.list(user).collect` being stored
whole); the read walk kept the raw split, so the two walks disagreed about what a
receiver is in the same file.

Pinned by `groovy/receiver-not-a-name` (8 expectations, 5 forbids) and guarded by
three mutants, all caught: `groovy/receiver-text-fragment` restores the split and its
failure output names `new File(dir)`, `verdicts[0]` and `(m)`;
`groovy/leaf-text-slice` restores the text-sliced member;
`groovy/receiver-as-source` is the plausible wrong fix — source the read at the
receiver — which leaves every expected row in place and is invisible to an
expect-only matcher.

### A quoted CALLEE is left alone, on purpose, and here is the count

The same defect has a third member, and it is **measured, implemented, and reverted**
because two committed pins state the opposite on purpose. A callee can be a string
literal and the Gradle and Spock DSLs write one constantly:
`'Foo.groovy'('println "Hello"')` (src/spec/test/builder/FileTreeBuilderTest.groovy),
`"$name"(value)` (src/main/groovy/groovy/cli/internal/CliBuilderInternal.groovy),
`'/500'(to: …)` and `'*'(to: …)` (Grails UrlMappings). The pinned grammar puts the
literal straight in the `name` field, so the published `calls` target carries its
quotes.

`groovy/quoted-callee-paren-call-841` expects `calls MappingCfg -> "'/500'"`,
`-> "'in'"`, `-> "'*'"`, `-> "'user-type'"` and `-> '"double"'`, and its own rationale
gives the reason: *"a quoted callee that is not an identifier at all — the reason
this is a grammar rule and not a name normalization"*. `groovy/grammar-round3-841`
expects `calls dispatch -> "\"$entry.key\""`. `*` is not a name any normalisation
could produce, so the pin's argument stands on its own terms, and re-authoring
either expectation to match new output is what `docs/M14-HONESTY-CONTRACT.md` §5.2
forbids. So the endpoint keeps the written form,
`metadata.groovyCallExpression` carries it as well, and the count is reported
instead: **1,045 `calls` targets in the `punctuated` class over all 2,825 files**.
Recorded at the emission site and here as an open question for the owner.

### Honesty contract §4.1 is unmet on this lane, and on every JVM lane

§4.1 requires every relationship emitted at `confidence < 1.0` to carry a
machine-readable reason code, not just a number. Measured over all 2,825 files, this
lane's sub-1.0 population is:

| type | sub-1.0 edges | of those, carrying a `reasonCode` |
| --- | --- | --- |
| calls | 82,878 | **0** |
| uses | 19,498 | **0** |
| imports | 10,596 | **0** |
| references | 10,858 | **0** |
| instantiates | 12,054 | **0** |
| overrides | 805 | **805** (`first-parent-guess`) |

So `overrides` complies and the other five do not — **142,884 sub-1.0 edges with no
reason code**, which is why "how much of this graph is guesswork" is not a queryable
number for groovy today. This is NOT lane-specific and NOT fixed here: `grep` shows
`reasonCode` appears 4 times in `src/ast/real-groovy-analyzer.ts` and 5 times in each
of `real-java-analyzer.ts`, `real-kotlin-analyzer.ts`, `real-scala-analyzer.ts` and
`real-python-analyzer.ts`, and in every one of those files it is used **only** on the
`overrides` path. Emitting codes on `calls`/`uses`/`imports`/`references`/
`instantiates` would make groovy an outlier with five extra metadata keys per edge and
no family agreement behind it, which is a repository decision, not a lane fix. Reported
with the count so the decision has a number in it.

### R7 census — what is clean and what is deliberate

The before/after on the identical file set, from `script/m60/groovy-r7-census.ts`
run against the same 600 files both times:

| endpoint class `punctuated` | before | after |
| --- | --- | --- |
| `uses` (any endpoint) | **66** | **0** |
| `calls` (target) | 22 | 22 |

`calls` is unchanged because the quoted-callee change was reverted — see the section
above. The 30 `punctuated` `uses` endpoints that remain over all 2,825 files are
**GPath operator names**, written literally in Groovy source as `*`, `**`, `@attr`,
`@id`, `@url` (src/spec/test/UserGuideXmlSlurperTest.groovy,
src/test/groovy/groovy/xml/GpathSyntaxTestSupport.groovy, gradle/idea.gradle). They
are names in the DSL Groovy embeds, not defects, and they are counted in their own
bucket rather than hidden.

What the same census reports over all 2,825 files:

- **Empty-named symbols: 0.** The analyzer refuses and counts them instead
  (`metadata.emptyNameRefusals` = 11 corpus-wide, every one the `@Unparsed`
  annotation shape the pinned grammar reads as `name: (MISSING identifier)`).
- **`unknown` as a target: exactly 1**, and it is a true positive —
  `src/spec/test/SyntaxTest.groovy:806`, `assert colors.unknown == null`. A Groovy
  property genuinely named `unknown`. The census's `target === "unknown"` heuristic
  is wrong in this one case and the source line settles it.
- **Punctuated endpoints that are the written form, kept deliberately:** 206 `calls`
  targets (the quoted/GString callees of the Gradle, Spock, Grails and markup DSLs —
  `'Foo.groovy'(…)`, `"$name"(…)`, `'/500'(to: …)`, `'(Box)'`, `'static'`), 9 `contains`
  and 12 `instantiates` endpoints that are Spock feature-method names containing `#`
  or a backslash in their string (`should handle \\r\\n line feeds correctly`), and the
  30 GPath operators above. A handful of the 206 are grammar misparses rather than DSL
  callees — `calls testArgWith -> "[0]"`, `calls testZeroArgMethodCallInTheMiddleOfTheChain -> "check()"`,
  `calls start -> "doStart()"` — and are left for the same reason the quoted callee is:
  the shape is pinned by `groovy/grammar-round3-841` and `groovy/quoted-callee-paren-call-841`.
- **Documented sentinel endpoints.** `calls` 8,353 `(script)` sources, plus 92
  `super` and 25 `this` TARGETS which are the deliberate honest literal of
  `explicit_constructor_invocation` (pinned by `groovy/ctor-delegation`, which also
  forbids resolving them to a parent type). `instantiates` 1,016 `(script)` sources,
  `references` 117, `imports` 73, `uses` 18.
- **Residual, reported rather than hidden:** 33 `calls` + 11 `uses` + 3 `contains`
  edges whose TARGET is the literal `root`; 1 `calls` + 4 `uses` + 1 `contains`
  whose target is `self`; 28 `uses` rows whose SOURCE is `this`. These are the
  GAD2 pre-unification sentinels surviving on real sites and are R7 findings the
  owner should see.

## Supported constructs

- Classes with typed/untyped fields (`String name` or `def name`) — class + Property/Constant — `BaseService.groovy`
- Traits (`trait Audited`) + interface implementation (`implements Audited`) — `BaseService.groovy`
- Abstract + concrete methods in base types — `BaseService.groovy`, `Repository.groovy`
- Cross-file inheritance + override resolution: `class UserService extends BaseService<User> implements Repository<User>` → clean extends/implements; `@Override User save` → `BaseService.save` via companion index — `UserService.groovy`
- Enums with members + constructor (`enum Color(String hex) { RED("#f00") }`) — enum + EnumMember + constructor — `Features.groovy`
- Spock specs (`class MathSpec extends Specification { def "addition works"() { ... } }`) — string method names — `Features.groovy`
- Safe-nav `?.`, spread `*.`, elvis `?:`, `as` casts, `[:]` maps, closures with params — `Features.groovy`
- `@Override` on interface implementations, `static` methods, top-level methods, class fields, constructors — `UserService.groovy`
- Negative fixture (`Negative.groovy`): `println`/`print`/`printf` are language builtins — never symbols or call targets; `assert`/`sleep`/`synchronized` and JVM `Object` methods (`toString`/`hashCode`/`equals`/`wait`/`clone`) are filtered; closure params (`it`, `x`) are not symbols; local variables inside method bodies are suppressed (Kotlin contract); field access to undeclared names is not a `uses` edge; `def` untyped locals are not symbols; `new Foo()` IS Instantiates (positive control).

## Unsupported / explicit-unknown constructs

- **Compiler-generated members**: Groovy auto-properties (`getName`/`setName` for `String name`) are NOT materialized as synthetic symbols — pure AST contract (the old analyzer emitted synthetic getters/setters plus a phantom closure `it`; all removed).
- **Cross-file override targets**: resolved with the optional `AnalyzeContext.overrideCompanion` (shared `override-context.ts`); without context the analyzer deterministically emits the first hierarchy parent — the honest per-file default (production wiring tracked by M12.44, same as Java/Kotlin).
- **Multi-arg space-separated command chains** (`foo a b` beyond single-arg): the grammar's command-chain support covers single-arg and parenthesized forms; multi-arg space-separated chains are a documented grammar limitation (comma-juxt is unambiguous).
- **Assignment-RHS command chains** (`def x = foo "bar"`): rare; the juxt call is not reachable from every expression context — documented grammar limitation, not in the fixture corpus.
- **Destructuring multi-assignment** (`def (a, b) = pair`): dropped to keep the grammar's ambiguity surface minimal — documented grammar limitation.
- **field_access edges** beyond declared fields: only materialized when the target resolves to a declared symbol.

## Regex inventory

From `validation/m12/results/regex-census.json` (entries for this analyzer).

**0 usages** — the Groovy analyzer is fully regex-free. The census gate
confirms zero regex literal or `RegExp` nodes in the source. The rewritten
analyzer uses pure char-code checks (PascalCase via `first >= 65 && first
<= 90`) and string operations (`startsWith`/`endsWith`) throughout.

Rule: **zero unclassified regex** — trivially satisfied (no regex remains).

## Complexity envelope

From `validation/m12/results/groovy-complexity.json`:

| Run | files | symbols | relationships | wall ms | symbols/s | relationships/s | peak RSS |
| --- | --- | --- | --- | --- | --- | --- | --- |
| fixtures | 5 | 51 | 79 | 346.2 | 147 | 228 | 190.9 MB |
| corpus_subset | 400 | 2,953 | 14,053 | 3,635.8 | 812 | 3,865 | 271.5 MB |

Declared budget: fixtures < 2 s; 400-file corpus < 60 s.

Hot-path audit: single-pass iterative traversal (explicit stack, no
recursion depth risk); `symbolMap` (Map) gives O(1) owner/name lookups;
override resolution uses the shared `findDeclaringParent` BFS over the
(tiny) hierarchy. No O(n²) or per-symbol O(n) scans.

## Resolution — the whole-population arm, and the `overrides` trap

Merged closure over **528,318 edges / 8,102 files**
(`validation/m14/measurements/groovy-arm-closure-2026-10-22.json`, 17 contiguous ≤500-file slices):

| type | edges | resolved | amb(decl) | unresolved | extOK | residual |
| --- | --- | --- | --- | --- | --- | --- |
| calls | 185,292 | 39,205 | 40,939 | 105,148 | 0 | 146,087 |
| uses | 35,061 | 8,605 | 7,093 | 19,363 | 0 | 26,456 |
| contains | 57,518 | 57,518 | 0 | 0 | — | 0 |
| imports | 81,040 | 0 | 0 | 3,366 | 77,336 | 3,366 |
| references | 102,124 | 7,714 | 3,398 | 88,506 | **2,506** | 91,904 |
| exports | 9,932 | 9,932 | 0 | 0 | — | 0 |
| extends | 5,138 | 1,261 | 457 | 3,420 | 0 | 3,877 |
| implements | 3,007 | 1,224 | 48 | 1,735 | 0 | 1,783 |
| overrides | 5,863 | **5,863** | 0 | 0 | 0 | 0 |
| instantiates | 25,428 | 6,316 | 3,383 | 15,729 | 0 | 19,112 |
| decorates | 17,915 | 827 | 85 | 3,099 | **13,904** | **3,184** |
| renders / mixes_in / part_of | 0 | — | — | — | — | ruled |
| **TOTAL** | **528,318** | **138,465 (26.2%)** | **55,403** | **240,366** | **93,746** | **295,769** |

`extFAIL 0 · bindFAIL 0 · causeFAIL 0`. `imports` resolves 0 **by construction** — its target is a
module path and the row is sourced at the package / `(script)` sentinel precisely so
`source_symbol_id` stays NULL and `parallel-indexer` writes `source_external`. Its 0% is not a defect
and must not be folded into a "resolution rate" without that sentence.

### ★ `overrides` AT 100% IS NOT HEALTH — IT IS A SELF-PICK

**Of the 5,863 resolved `overrides` rows, ≈ 5,863 bind the OVERRIDING METHOD ITSELF and ≈ 0 bind the
declaring ancestor.**

Measured on two independent contiguous 300-file slices of the gate's own sorted admitted list:
**123 resolved rows, 123 self-bound (100.0%), 0 ancestor-bound**
(`validation/m14/measurements/groovy-overrides-selfsplit-2026-11-29.md`). It is 100% **by mechanism**,
so more sampling cannot move it:

1. The gate resolves a bare target only when the name occurs **exactly once** in the project.
2. This lane's `overrides` target is `localEdgeName(targetFqn)` — the **bare member leaf**.
3. The overriding method is **itself a declaration carrying that leaf**.

⇒ If the ancestor also carried the leaf the name would occur ≥2 times and the row would read
**ambiguous**, not resolved. ⇒ A resolved bare-leaf `overrides` row requires exactly one declaration of
the leaf, **and that one declaration is the source method.** The edge's *claim* (Sub.speak overrides
Base.speak) is true; the *binding* proves nothing about it.

⇒ **Never cite this lane's `overrides` resolved count as correctness.** Comparison: kotlin 15.3%
ancestor-verified / 84.7% self-bound; groovy 0.0% / 100%. The instrument publishes the pair under
`meta.overridesSelfResolution`. The real fix is an index-side target spelling (`Owner.member`) and is
out of scope this round.

### `decorates` — 17,145 residual → 3,184, via the `groovy-annotation-libraries` citation

The `decorates` target is a bare annotation NAME, and the census over the whole admitted population
found **78.2% of the 17,915 edges name an annotation that no file in the corpus declares**
(`validation/m14/measurements/groovy-decorates-cause-2026-11-29.txt`). The lane emitted **no claim of
any kind** before this round — `languageNamespace`/`isExternalTarget`/`isStdlib`/`externalTarget` all
occurred zero times, while java emits them on the same JVM family.

The claim is the arbiter's **`namespace` kind** (`languageNamespace` + `languageNamespacePolicy:
"strict-absent"`), whose root list is the `groovy-annotation-libraries` vocabulary in
`script/m14/citations.ts` — built from the census's **complement**, so every entry is a name measured
as declared by no file in the population. `strict-absent` is the safety property: the arbiter honours
the claim **only where the run declares nothing for the target**, so a project that vendors its own
`@Override` still resolves to its own declaration.

**Deliberately NOT certified: `package`, `class`, `name`.** Error recovery lexes those keywords as
annotation names (9 edges in the census); they are not annotation types in any Groovy program, and a
citation on one would launder a parse defect into `extOK`.

Result: **unresolved+amb 17,145 → 3,184 (−13,961), extOK 0 → 13,904, extFAIL 0**, edges invariant at
17,915 and `resolved` unchanged for every type the claim does not touch. Three mutants pin it:
`decorates-claim-dropped` (the pre-fix shape), `decorates-claim-list-blind` (certifies a project's own
`@interface` — the hiding risk), `decorates-artifact-certified` (the parse-artifact leak).

### `references` — the reserved-platform-root citation, 71 rows on a slice and **2,506 on the population**

`references` carried **extOK 0** against 91,012 unresolved: the same asymmetry that made `decorates`
recoverable, one kind over. The census (`groovy-residual-census-2026-11-29.md`) classified every dotted
`references` row by whether its root is a package the corpus DECLARES — all 8,078 files scanned:

| | rows | share |
| --- | --- | --- |
| dotted root the corpus **DECLARES** | **1,161** | 77.5% |
| dotted root it does **NOT** declare | 346 | 22.9% |

The top roots — `org` 706 · `grails` 256 · `spock` 154 · `groovy` 89 · `graphql` 85 · `geb` 47 — are
**all packages this corpus declares**. ⇒ **A blanket namespace claim on the dotted half would have
certified 1,161 rows of the project's own code as external.** So the claim is root-by-root:
**`java` / `javax` / `jakarta` only** (JLS §6.1 / JPMS, reserved to the platform by specification);
`org`/`grails`/`spock`/`groovy`/`graphql`/`geb`/`liquibase`/`com`/`io` are **excluded by name**. The
exclusion list is evidence, not taste — and the sentence that governs, against any future reader who
wants to "simplify" it, is the census's own: a blanket claim *"would have looked like a 1,903-row win
and cost 3,682 hidden rows"*, and the same trade at `references` scale is 346 won for 1,161 hidden.

Bare targets are **not** claimed: `TimeUnit` has no leading segment for `namespaceMatchOf` to match, and
the census measured `calls`/`uses`/`instantiates` at 99.9% / 100% / 97.9% **bare** — which is why no
claim was built for those kinds at all.

Result: **`references` extOK 0 → 2,506, unresolved 91,012 → 88,506, `extFAIL` 0**, with edges (528,318)
and resolved (138,465) **invariant** — the claim adds no edge, removes none, and displaces no
resolution, because every candidate row was already unresolved.

### Type parameters are published as SYMBOLS

`class Box<T>`, `class Bounded<T extends Comparable>`, `class Pair<K, V extends Number>` and
`<T> T identity(T x)` each declare a type-parameter **variable**, and this analyzer publishes it:
`name` bare (`T`, never `Box.T`), `kind: Type`, `metadata.isTypeParameter: true`,
`metadata.declaredOn`, `metadata.bound` when a bound is written, `ownerName`/`ownerKind` set, and the
range on the **variable's own line**. A `contains` edge (`Box → T`) makes it reachable from its owner.

Before this, the lane published **no** type-parameter symbol — `genericParameters` carried the names as
text only — so every `references`/`calls` edge naming `T`/`E`/`K`/`V` pointed at a declaration the store
did not hold. Purely additive: measured on a 300-file slice, `references` **edges invariant (+0)** with
**resolved +11**, and `contains` +13 for the new owner→parameter edges.

**The grammar was probed against the pinned wasm, not copied from another lane** — and Groovy has none of
swift's trap, where `childForFieldName("name")` answered the *bound*:

```
type_parameter "T extends Comparable"  → child[0] type_identifier "T"      (the VARIABLE)
                                        child[1] type_bound "extends Comparable"
childForFieldName("name")              → null
```

So the variable is read structurally as `child[0]`, which is what keeps the bound out. **A wildcard is
structurally excluded too:** on this grammar `?` lives in `type_arguments` and never in
`type_parameters`, so it cannot reach the emitting path (scala removed 230 fabricated `?` rows).

**Two measured limitations, recorded rather than hidden:**

1. **`enum E<T> { A }` does not parse on the pinned grammar** (`ERROR` node, no enum declaration). A
   grammar limitation, not an analyzer defect. **0 generic enums exist in the corpus**, so it costs
   nothing measurable today.
2. **`def <T> T id(T x)` mis-parses as a `field_declaration`** — with **0 ERROR nodes** and no
   `type_parameters`, so nothing looks wrong while the generic method silently becomes a field. The
   spelling that parses is `<T> T id(T x)`; the method path is wired to that, and the fixture pins it.

### PINNED-GRAMMAR LIMITS A READER MUST KNOW (measured against the shipped wasm)

These are limitations of `wasm/tree-sitter-groovy.wasm`, not analyzer choices. Each was probed, each is
counted, and each is recorded so a reader does not mistake the consequence for a defect.

**1. A generic ENUM does not parse.** `enum E<T> { A }` produces an `ERROR` node — the grammar cannot
represent a generic enum, so no enum declaration is emitted at all. **0 generic enums exist in the
corpus**, so this costs nothing measurable today; it is a limit, not a gap.

**2. `def` before a type-parameter list destroys the METHOD parse — silently.** `def <T> T f(T x)`
produces **zero ERROR nodes** and parses as:

```
field_declaration "def <T> T"
  generic_type { type_identifier "def", type_arguments { type_identifier "T" } }
  variable_declarator "T"
constructor_declaration "f(T x) { x }"      ← the real method, mislabelled
```

An `ERROR`-count check cannot see this. Two damages followed and both are now refused structurally
(`def` can never be a type name, so a `generic_type` headed by `def` is a parse artefact):

| damage | measured before the fix |
| --- | --- |
| fabricated field/property symbols named after the type parameter | **43** |
| `references <owner> -> <type-parameter>` edges attributed to the CLASS | **169** |

Corpus scale: **95 `def`-form declarations in 56 files**. The form that DOES parse is `<T> T f(T x)`
(**507** declarations), and its type parameters are published normally — so the fixture
`groovy/def-generic-misparse` pins both halves: the misparse's fabrications forbidden, the parseable
form's type parameter required.

**The transferable lesson, recorded because it cost this round real work:** a grammar with an optional
keyword before type parameters can lose the whole generic-method path silently, and only a structural
assert on the node type catches it. A related trap found in the same investigation: **tree-sitter's
`namedChild(i)` returns a fresh JavaScript wrapper on every call**, so `a === b` is `false` for the same
node while `a.id === b.id` is `true` — a `Set<Node>` guard NEVER matches. Identity must be compared by
`id`.

**3. The three zero relationship values are REAL ABSENCE, not missing emitters.** `mixes_in`: Groovy
composes a trait with `implements` (3,182 clauses, already emitted), and `@Mixin` was removed from the
language in Groovy 2.3 (0 occurrences). `part_of`: a Dart directive; Groovy has no part-file mechanism.
`renders`: the value denotes JSX/TSX element creation; Groovy builds markup imperatively
(`MarkupBuilder`, 83 sites) with no component identity to point at. Full verdicts:
`validation/m14/measurements/groovy-three-zeros-2026-11-29.md`.

### READING THE INSTRUMENT'S `types` BLOCK

Two columns mislead an honest reader if summed without this note, and the artifact carries the same
note in `meta.columnMeanings` / `meta.twoAccountingTraps`:

- **`resolved`** means bound to a declaration in the file's own project. It does **NOT** include
  certified-external rows — that is the `external` column (94,084 across the lane). For `imports`,
  `resolved` is **0 by construction** (dotted module path, sourced so `source_symbol_id` stays NULL)
  while `external` is 77,674; summing `resolved` alone under-reports that type by 95%.
- **`answered = resolved + external`** is the count of non-residual rows. It is a counting aid, **not
  correctness**: it includes `overrides`' 5,863 self-picks and every verified citation.
- **`overrides` at 5,863/5,863 is 100% self-bound by mechanism** and must never be cited as health.
  `meta.overridesSelfResolution` publishes the measured pair.

### KNOWN PERMANENT RESIDUAL — `calls` on dynamic-DSL receivers

`calls` is the lane's largest unresolved block and it is **named rather than chased**. The remedy is
**cross-module method-return inference**, which is **out of scope with its own budget**.

**Why a receiver-type index cannot move it.** The mechanism exists in this analyzer
(`buildReceiverTypeIndex`) and is sound — it resolves a local name to its written type from a parameter,
a field/property, a `def x = new Foo()` binding, or a cast. But most Groovy call receivers carry no
written type, because the receiver is bound to a **call**:

```groovy
def urlMappingsHolder = getUrlMappingsHolder { ... }   // bound to a CALL, not `new Foo()`
urlMappingsHolder.matchAll('/api/work', 'GET')         // no written type anywhere in this file
```

`getUrlMappingsHolder(Closure)` is declared in **other modules** (e.g.
`grails-test-suite-uber/.../BaseDomainClassRendererSpec.groovy:155`), and several competing declarations
exist — so the type is knowable only across module boundaries.

**Measured ceiling of the cheap instrument** (300-file slice, 3,228 bare `calls`):

| bare `calls` | rows | share |
| --- | --- | --- |
| **not even a single-segment receiver** (chain / literal / free call) | **2,028** | **62.9%** |
| receiver present, **no written type** in file | 898 | 27.8% |
| **reachable** (receiver type written in-file) | **300** | **9.3%** |

On the designated proof file (`RestfulResourceMappingSpec.groovy`, 804 `calls` edges) the reachable count
is **1**, against 486 unreachable `matchAll` rows.

**The 300 reachable rows are deliberately NOT shipped.** At 9.3% coverage a wrong attribution produces a
**false binding** rather than an honest unresolved row — the same trade refused for `extFAIL`, for the
`scala` dotted root, and for the `*-claim-list-blind` mutant. **Three claims at `extFAIL 0` beat one that
lies about receivers.**

**The mechanism is not hypothetical** — the typed positives exist, the corpus is simply dynamic-DSL:
`project:Project -> configure` · `includedManuals:ListProperty -> addAll` · `versions:String -> each` ·
`baseExtension:BaseExtension -> isSnapshot`.

⇒ **The 65.9% corpus-declared `calls` figure was never a receiver-typing deficit.** The real wall is the
62.9% that are not single-segment receivers at all. A later round that wants this block should price
cross-module return-type inference — the cheap index is already in the tree and inert, so it starts from
a working base rather than from zero.

## Differential ground truth

- Ground truth: `validation/m12/ground-truth/groovy.json`
  (authority: `manual_audit`, 130 facts across 5 fixtures — 4 positive + 1 negative)
- Result: `validation/m12/results/groovy-differential.json`
- **Measured 2026-11-29** (`bun script/m12/verify-analyzer.ts groovy`,
  `validation/m14/measurements/groovy-m12-verify-2026-11-29.txt`):

  | | value |
  |---|---|
  | expected facts | 130 |
  | observed resolved | 189 |
  | TP / FP / FN | **111 / 78 / 19** |
  | precision / recall | **0.587 / 0.854** |
  | unknown / unsupported | 0 / 0 |

  **The differential does NOT pass.** The committed artifact says so in its own words:
  `validation/m12/results/groovy-differential.json` carries `passing.passed: false` and the same
  111/78/19 counts, with `earliestFailingLayer: "ast_extraction"`.

- **Withdrawn claim.** This section used to read "**1.000 / 1.000 / 0 / 0 / 0** — 130/130 facts ...
  zero parse errors". That is false, and it was false against the repository's own committed evidence:
  the artifact it cites has said `passed: false` since it was last written. A reader checking either
  the doc or the artifact alone was misled, and the doc is the one read first. The residual is not
  noise and it has a shape: the FPs are dominated by `exports`/`imports`/`references` rows the
  hand-audited truth does not contain (the truth predates the DERIV_EXPORTS_GROOVY3 export surface and
  the declared-type reference graph), and the FNs are dominated by constructor identity
  (`symbol:*:constructor:constructor`, 5 rows) plus the four dotted-parent `overrides` rows
  (`UserService.format:BaseService.format` and siblings) — the same bare-leaf target problem recorded
  under `overrides` in the resolution section.

## Corpus validation

- Corpus target: `validation/m12/corpus-manifest.json` → `grails_core@a83f8748`
  (registered in `validation/m11/corpus-manifest.json`; clean repo, 6,564
  committed `.groovy` files — the previous target `intellij_community` is
  dirty and not evidence-eligible)
- 400 tracked `*.groovy` files (deterministic first-400 sorted, pinned
  revision, clean repo)
- Files / symbols / relationships / errors: **400 / 2,953 / 14,053 / 0
  grammar errors** as recorded in M12 — **superseded**, see the correction
  above. Re-measured on the identical 400 paths with the committed wasm:
  **250/400 files with parse errors** (51.0% `ERROR`, 36.8% `MISSING`).
- Full corpus, all 6,564 tracked `*.groovy` files: **3,874 error files (59.0%)**,
  0 crashes, 34 files where the tree walk and the production pipeline disagree
  (a zero-width `ERROR` node leaves `rootNode.hasError` false — see issue filed
  from `script/m14/tmp/groovy-pipeline-mismatch.ts`).
- Evidence: `validation/m12/results/groovy-corpus-errors.json`,
  reproducible with `bun script/m12/jvm-corpus-errors.ts groovy [--full]`.
- **Sampling caveat (why the old 400-file figure was never representative):**
  "deterministic first-400 sorted" sorts paths alphabetically, so the sample
  covers only the lexicographically-first top-level modules and **excludes 60+
  modules entirely** — including `grails-test-examples` (2,024 files),
  `grails-data-hibernate7` (520) and `grails-spring-security` (390). The sample
  measured 62.5% while covering 6% of the corpus; the corpus measures 59.0%.
  See `script/m14/tmp/groovy-sample-bias.ts`.

## Differential status

`npx tsx script/m12/verify-analyzer.ts groovy`, against the 130 hand-audited facts in
`validation/m12/ground-truth/groovy.json` (5 fixtures):

| | TP | FP | FN | precision | recall |
|---|---|---|---|---|---|
| at HEAD (2026-06-29 record) | 111 | 46 | 19 | 0.707 | 0.854 |
| **measured 2026-11-29** | **111** | **78** | **19** | **0.587** | **0.854** |

**The "now" row this table used to carry — TP 130 / FP 3 / FN 0, precision 0.977, recall 1.000 — is
WITHDRAWN.** It never matched the committed artifact beside it, which has recorded
`passing.passed: false` with 111/78/19 since it was last written. Re-measured on 2026-11-29 the counts
are identical to HEAD: recall is unchanged at 0.854 across 19 FNs, and the false positives have grown
from 46 to 78 because the analyzer acquired the DERIV_EXPORTS_GROOVY3 export surface and the
declared-type reference graph after the truth file was pinned — those rows are real emissions the
hand audit never recorded.

The residual false positives are **not** analysed here as a defect list; the emission sites hold
their own rulings, and two of them are worth keeping visible because they are the lane's only
truth-vs-analyzer contract disagreements:

- `Features.groovy:uses:describe:name` and `Negative.groovy:uses:bump:count` — reads of
  `${name}` / `${count}` inside a GString. The G7 contract is that an interpolated name **is**
  a read; measured over 300 grails-core files, 123 of 2,275 `uses` edges (5.4%, across 41
  files) are interpolation reads, and removing them is how 2,115 files once contributed zero
  reads. The fixture's rule 6 ("String interpolation identifiers ($name) are NOT symbols/uses")
  and this truth disagree. Note the disagreement is narrow: `describe -> toUpperCase`,
  `describe -> collect` and `bump -> info` are all matched, so it is about the interpolated
  *identifier*, not about calls made in the same method.
- `Features.groovy:overrides:Robot.walk:Walkable.walk` — `class Robot implements Walkable`
  really does supply `walk()`. All four `overrides` rows truth expects cite `@Override`; the
  implicit tier (an un-annotated method with a *verified* exact in-file signature match) is
  deliberate java JAO1 parity and stops a missing annotation from erasing a real edge.

Resolving either would trade real corpus coverage for 1–2 fixture rows, which is a lane-owner
decision, not a bug fix. Note that these two rows are 2 of the 78 false positives, not "3 residual
false positives" — the withdrawn table counted them as if they were the whole remainder.

### Corpus pin and declared exclusions

The corpus is pinned by absolute path to a real checkout,
`<corpus-root>/bb_tests/repositories/grails-core` at revision `a83f8748`, which holds
**6,564 tracked `.groovy` files** (7,018 including `.gradle`). The earlier pin named a directory
that did not exist, so the lane audited **0 files** and reported a clean result over an empty
measurement; the audit now fails on a zero-file universe.

**Corpus pin corrected 2026-11-29.** This sentence used to claim **7,114 tracked `.groovy` files**, and
no checkout on this host produces that number: grails-core at its pinned revision has 6,564 `.groovy`,
and its `.groovy`+`.gradle` total is 7,018. The lane's *whole-population* admitted set is a different
and larger thing again — 8,102 files across 8 repositories (`grails-core` 7,018 · `geb` 693 ·
`graphql-java` 367 · `dart-http` 13 · `pb-grpc` 6 · `flutter-packages` 6 · `fmt` 1 · `Exposed` 1), less
3 tracked-but-absent files. Three numbers were in circulation for one population; the arithmetically
reproducible one is 8,102 and it is the one the gate prints.

`excludeDirs` in `script/m14/differential.ts` declares the non-source population — Grails
scaffolding templates and every `skeleton/` root (all seven profile skeletons plus the
`grails-spring-security` test-app skeletons). The excluded count is reported beside the lane's
numbers so a quietly-emptied universe stays visible.

**Second corpus: `geb`, present and measured (corrected 2026-11-29).** This paragraph used to say
geb "has no checkout anywhere on this machine; the pin was removed, so the groovy lane is
single-corpus and its two-corpus gate is not running." All three clauses are false: `geb` **is**
checked out (646 `.groovy` files), it **is** declared as this lane's second corpus at
`script/m14/differential.ts:892` (`groovy: "geb"`), and a scoped run measures **both** corpora:

```
BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories bun script/m14/differential.ts --lang groovy
→ validation/m14/measurements/groovy-differential-2026-11-29.txt
```
```
[grails-core] groovy: files=60 tree-truth=852 covered=852 (100%) MISSING=0 | analyzer-edges=888 unexplained=4 (0.5%) | unexplained-by-label: uses=4
[geb]         groovy: files=60 tree-truth=781 covered=780 (99.9%) MISSING=1 | analyzer-edges=804 unexplained=16 (2%) | unexplained-by-label: uses=16
```

The single MISSING row is `uses (expr) -> @href` — a GString interpolation read in
`gebScript.groovy`, the `punktuated`/interpolated-identifier class the lane already documents. Both
corpora also carry `overrides (33 / 15 comparable, 0 truth)` as a **declared ruling**: the lane has no
`overrides` oracle, so those rows land in `heuristic` (the analyzer's own declared suspicion) rather
than being counted as fabrication. That is a stated gap, not a hidden one.

## Evidence pointers

- Fixtures: `validation/m14/fixtures/groovy/` (82 fixtures, 82 pass) and the M12 suite at
  `validation/m12/fixtures/groovy/`
- Ground truth: `validation/m12/ground-truth/groovy.json`
- Differential: `validation/m12/results/groovy-differential.json`
- Complexity: `validation/m12/results/groovy-complexity.json`
- Whole-population arm: `validation/m14/measurements/groovy-baseline-full-2026-11-29.txt`
  — 8,102 files, 528,318 edges, 148,771 resolved (28.2%)
- Differential (both corpora): `validation/m14/measurements/groovy-differential-2026-11-29.txt`
- M12 verify run: `validation/m14/measurements/groovy-m12-verify-2026-11-29.txt`
- `decorates` cause census: `validation/m14/measurements/groovy-decorates-cause-2026-11-29.txt`
- The lane instrument: `validation/m14/instruments/groovy/incoming-declaration.json`
  (records `meta.analyzerDigest`; dated 2026-10-22 and **not** regenerable until a measurement slot
  produces its closure file — see the review page)
- Review: `validation/m14/verification/GROOVY-REVIEW-2026-11-29.md`
- Grammar source: `grammars/tree-sitter-groovy/`
- Docs: this file

**Dead citation removed 2026-11-29.** This list used to cite a "Corpus sample" file under
`validation/m12/results/` (`groovy-corpus-sample.txt`). That file **never existed in this
repository**: a `git log --all` for the path returns nothing and `git ls-files` refuses it as unknown.
It was a citation to an artifact that was never committed, so it is deleted rather than produced —
the population claim it stood for is now carried by the whole-population arm above, which is
re-derivable with one command.

## Issue

Closes M12.06 (GitHub issue #145).
