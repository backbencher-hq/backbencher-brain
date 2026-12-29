# Java analyzer — WAVE-3 ledger (2026-12-28)

**Branch:** `java-wave3-2026-12-28` · **Worktree:** `.agents/worktrees/java-wave3-2026-12-28`
**Base:** `main` at `31f76505f` (xl: bridge contract completion + release 0.3.0).

Previous ledgers (all merged in main): `validation/java-lane/review-2026-12-26/JAVA-REVIEW-LEDGER.md`
(round 1: 37 fixed, 1 rejected, 1 blocked) and `JAVA-ROUND2-LEDGER.md` (round 2: 20 fixed, plus
adjudications), with reports `ROUND2-CORE.md` / `ROUND2-XLANG.md`.

This wave works the SAME remaining items under the new two-plane cross-language model. Issue IDs
carry over (`JAVA-R2-*`) where they are the same item; new findings get `JAVA-W3-###`.

## Baseline (measured at wave start, 2026-12-28)

- `bun run script/m14/run-fixtures.ts --lang java` → `{"java":{"pass":124,"fail":0}}`.
- Bridge gates: contract 33/33 · langs 54/54 · broker 36/36 · graph-bridges 17/17.
- Whole-population arm (`.tmp-java-w3/arm-w3-before.txt`): edges 1,539,757 · resolved 663,228 ·
  ambiguous 166,667 · unresolved 141,585 · residual 308,252 · extOK 565,377. This reproduces the
  round-2 end state exactly (the 0.3.0 XL merge did not move the Java lane's gate numbers).
- Owner channel model: 266,424 rows carried `metadata.owner`; resolved 159,561; declined 106,863 —
  ownerAbsent 86,520 · kindAmbiguous 969 · ownerAmbiguous 6,384 · chainAmbiguous 5,416 ·
  noMember 7,574 · sameKindDuplicate 13,585 · inherited 9,905 · direct 136,071.
  Of the ownerAbsent rows, **10,667 would resolve by name** in the name model — the C-005 class.

## Work items

| ID | Sev | Area | Item | State |
|---|---|---|---|---|
| JAVA-R2-C-005 | P1 | owner channel | library-typed receiver owners withdraw ~10,667 name-resolvable rows (86,520 `ownerAbsent`) — decide + implement with the gate mirror | **ADJUDICATED — NOT A DEFECT (keep the withdrawal)** — proof below |
| JAVA-R2-C-006 | P2 | receiver typing | fluent chains on library types have no owner (12k ambiguous calls) — after C-005 measurement | PENDING |
| JAVA-R2-L-016 | P2 | owner channel | `kindAmbiguous` `uses` rows (~969): field+method name clash; analyzer's `isBareRead`/`isFieldAccess` already states the read — add `memberKind` narrowing to channel + gate mirror | FIXED `aefbb8120` — read-flag narrowing in `member-owner-resolution.ts` + `owner-channel.ts` mirror + `verify-resolution-fixes.mts` control arms (48/48) |
| JAVA-W3-X-001 | P2 | xlang bridge | broker `JNI RegisterNatives` facts keyed by BARE Java method name vs `extractJavaFacts` keyed by mangled ABI name → the two shapes cannot pair | IN PROGRESS |
| JAVA-R2-X-015..019 | P3 | xlang bridge | duplicate http request sites; JAX-RS hosts set; protobuf `.java` convention; unused `allowedPairs` | PENDING |
| JAVA-R2-L-008 | P2 | xlang perf | bounded-path narrowing of xlang evidence reads (`touchedFileIds` through shared signatures) — only if entry points are stable after XL | PENDING |
| JAVA-R-B-015 | P2 | xlang discovery | endpoint/model discovery wiring — blocked on shared decision; re-check under 0.3.0 | PENDING |
| A-016 leftovers | P3 | fixtures | `this::`/`super::`, `synchronized`, `finally`, `yield`, text blocks fixtures | PENDING |

## Verification gates for this wave

```
bun run script/m14/run-fixtures.ts --lang java
npx tsc --noEmit -p tsconfig.json
npx tsx script/xl/verify-bridge-contract.mts
npx tsx script/xl/verify-bridge-langs.mts
npx tsx script/xl/verify-bridge-broker.mts
npx tsx script/xl/verify-graph-bridges.mts
npx tsx script/xl/verify-bridge-schema.mts
npx tsx validation/cross-language-fixtures/routes/verify.mts
npx tsx script/xl/verify-resolution-fixes.mts
npx tsx script/xl/verify-xl-fixes.mts
npx tsx script/java-lane/guard-import-precedence.ts
npx tsx script/java-lane/guard-static-receiver.ts
npx tsx script/java-lane/guard-c5-cross-file-receiver.ts
npx tsx script/tools/verify-regex-policy.ts
```

## C-005 adjudication — keep the withdrawal (proof)

`outputStream.toByteArray()` (clojure `ClassReader.java:331`, receiver `ByteArrayOutputStream` — a
JDK type) is one of the 10,667 rows the name model calls `resolved` after the owner channel declines
`ownerAbsent` (decls=1). The only declaration named `toByteArray` in the repo is
`ClassWriter.java:489` — binding the row there would be a WRONG edge. The owner channel's withdrawal
is exactly what prevents that. Same for `list.add(x)` -> `PersistentList.add` /
`ASeq.add` / `APersistentVector.add` (26 `add` declarations across clojure).

So option (b) ("keep the name binding when the owner names no project class") is REJECTED: it
would turn 10,667 honest NULLs into wrong bindings. The only honest route for these rows is an
external-receiver claim (like TS's `externalReceiver` + `importedBinding` on `computed(…)`), which is
a new claim kind and out of this wave's scope.

## X-010 / JAVA-R2-L-008 — bounded-path narrowing REJECTED as unsafe (measured reasoning)

The draft (pass `touchedFileIds` into `deriveBridgeEdges` and skip banner heads / file-text
reads for files outside scope) was implemented and then REVERTED after reasoning about the
withdrawal scope: `deriveBridgeEdges` withdraws a derived row when EITHER endpoint's file is in
`_xl_scope` (`scopeClause`), so a bounded run that touches `user.proto` withdraws the
`user.proto -> User.java` generated-code row — and if the untouched `User.java`'s banner head is
no longer read, the row is NOT re-derived and the pair is LOST. A touched TS client would likewise
withdraw its row and fail to re-derive the untouched Java controller's route text. Narrowing the
READS without narrowing the WITHDRAWAL is therefore a data-loss bug, not a perf fix.

Safe version for the shared owner: either (a) drive the *withdrawal* from the same touched set
(only rows whose BOTH endpoints are unchanged survive; a one-sided touched pair must re-derive
from the other side's persisted data), or (b) persist the banner/route facts at index time so a
bounded run reads facts, not files. Both are shared-pass design decisions; the measured cost is
16.2 ms/file and no regression was observed. Marked OPEN (shared owner).

## Fix log

_Empty — wave just opened._


## Wave-3 fix log (2026-12-28)

Core (`real-java-analyzer.ts`):
- `fe38eb8a8` C-001 method-reference operands are not bare member reads (uses fabrication)
- `d0a123b47` C-003 primitive array bindings carry no class owner (`uses length` owner byte/int)
- `4fda9db32` C-002 project method chains typed through each declaring type's return
- `6f048ee49` A-016 leftover fixture (this::/super::, synchronized, finally, yield, text block) — suite 125
- `592545e93` ROUND3-CORE.md + core-wave3-probe.ts

Owner channel / gates (lead):
- `aefbb8120` L-016 a READ names the field when the owner declares a field and a method (owner
  channel + gate mirror + verify-resolution-fixes control arms)
- `2b17d2009` ledger — C-005 adjudicated: withdrawal is CORRECT (name bindings would be wrong)
- `9c6749429` ledger — baseline arm numbers and owner-channel model
- `3cb93cfe2` X-008 remove unused pair-list binding + correct P02 comment
- `a9f69a7ba` X-004 retireSynthetic suppression follows the pattern-route predicate (route duplicate gone)
  + X-011 bridge-links "no such table" without a regex (regex policy back to PASS)
- `cc1d24b9b` (xlang) X-001 JNI RegisterNatives canonical ABI key, X-002 Kotlin composed Spring routes,
  X-003 FeignClient requests, X-005 Java graph-bridge fixture row

## New findings this round (2026-12-29)

| ID | Sev | Area | Issue | Evidence | State |
|---|---|---|---|---|---|
| JAVA-W3-L-017 | P2 | resolution seam | The `importedFrom` seam the analyzer publishes on type-shaped references was NOT CONSUMED by any store strategy: `import org.a.Log; Log log;` with two `Log` classes stayed unresolved, and the eager lookup bound it by luck (org.a when the first symbol sorted there, NULL when it sorted elsewhere — the import was never consulted). | probe `.tmp-java-w3/impf3` Maven layout: before unresolved; after `target_symbol_id = a/Log.java:Log:2`, `bindingBasis = r1-imported-from`. Flat-layout probe exposed a second issue (L-018). | FIXED `(this commit)` — `r1-imported-from` strategy in `resolveRelationships`: exact `_res_qname.qualified_name = importedFrom` match, before the name passes, binds only when the project declares that qualified name. |
| JAVA-W3-L-018 | P2 | project index / Java packages | `ProjectIndex` `qualifyTypeWithFile` derives a Java type's FQN from the FILE PATH, but a Java file's `package` declaration is authoritative. In a non-Maven layout (`a/Log.java` declaring `package org.a;`) the index holds `a.Log`, not `org.a.Log` — so the analyzer's own "imported type is outside the project" check (`projectIndex.typeKinds.has(path)`) misses a project class and the `importedBinding` claim marks it external (`declared-external-import`, `isExternalTarget:1`). In the Maven layout (`src/main/java/org/a/Log.java`) the path suffix matches the package and everything works. | probe `.tmp-java-w3/impf2` (flat) vs `impf3` (Maven): flat → row refused `declared-external-import`; Maven → bound `r1-imported-from` and resolved. | FIXED `783414c02` — `packageQualifier` hook in `project-index.ts`; `JAVA_DECLARATION_SPEC` reads the `package_declaration`; flat layout probe now binds `r1-imported-from` |

| JAVA-W3-L-019 | P2 | import guard / resolution | When the file's own import names a class the project declares, the static-import precedence guard WITHDREW the row the name pass had bound to the WRONG class and left it NULL — although `import org.b.Property; @Property` with `org.b.Property` declared can be resolved to the imported class. | probe `.tmp-java-w3/deco4`: before bound to org.a.Property then withdrawn → NULL; after bound to org.b.Property (`r1-imported-from`). | FIXED `2c3a4a342` — guard re-binds when exactly one declaration carries `importedFrom` (records `reboundToImport`); `importedFrom` also outranks the name-based bases in the resolution pass; gate schema carries `qualified_name`. |

## Open after wave 3

- **X-010 / JAVA-R2-L-008** — bounded-path read narrowing rejected as unsafe (above); needs shared design.
- **X-006** — Java gRPC new-plane extraction: NOT implemented, and the reason is the bridge contract's
  own rule. Joining a Java stub call (`GreeterGrpc.newBlockingStub(...).sayHello(...)`) or an impl
  (`extends GreeterGrpc.GreeterImplBase`) to the protobuf `schema-contract` key `Greeter.SayHello`
  requires deriving the service name by stripping the `Grpc` suffix and the rpc name by
  re-capitalising the lowerCamel stub method — a NAME convention, not an AST fact. The contract says
  a fact whose only evidence is a shared name is `candidate` and must not materialise a link, so an
  arm built this way would be a guess the two-plane model exists to refuse. Doing it honestly needs
  either an explicit generated-code binding (`GreeterGrpc.java` <- `greeter.proto` already linked by
  the generated-code plane) plus reading the generated stub's method table, or a candidate-only fact
  with a non-linking status. Recorded as a design item, not a defect.
- **C-004** — library fluent chains have no safe analyzer-side owner (no JDK signature table).
- **C-005 (wave-3 id, nested `Outer.Inner` receiver)** — dotted owners dropped by A-004; resolving an
  in-file nested type leaf when unique is a possible low-priority follow-up.


## After arm (2026-12-29)

Whole-population arm after wave-3 (`.tmp-java-w3/arm-w3-after.txt`, before L-017/L-018):

| row | before | after |
| --- | ---: | ---: |
| edges | 1,539,757 | 1,539,312 |
| resolved | 663,228 | **663,827** (+599) |
| ambiguous | 166,667 | 167,066 |
| unresolved | 141,585 | **140,142** (−1,443) |
| residual | 308,252 | **307,208** (−1,044) |
| extOK | 565,377 | 565,377 |

Per kind: `uses` resolved 73,249 → **73,919** (+670, unresolved 3,569 → 2,059) — the pattern-binder and
method-reference fixes; `calls` resolved 143,268 → 143,197 (−71), unresolved 88,004 → 88,071.
`references`, `decorates`, `instantiates`, `overrides`, `imports`, `exports`, `extends`, `implements`
unchanged. Owner channel: resolved 159,561 → 160,180; kindAmbiguous 969 → 0 (L-016 fixed).

L-017 (`r1-imported-from`) and L-018 (package qualifier) land AFTER this arm; their effect is
store-side (the gate models per-file resolution) and was verified by the two-layout probes.


## Round close (2026-12-29)

All wave-3 work is merged into `main` (merge `f692a59d8`, docs `2dbc1d28e`; java branch
`java-wave3-2026-12-28` is an ancestor of `main`).

Verified on the branch and on merged `main`: `npx tsc --noEmit` exit 0 · Java fixtures **125/125** ·
bridge-contract 34/34 · bridge-langs 54/54 · bridge-broker 37/37 · graph-bridges 18/18 ·
bridge-schema 44 checks 0 failed · resolution-fixes 48/48 · xl-admission 10/10 · routes 24/24 ·
Java import/static-receiver/c5 guards GREEN · Java store e2e PASS · regex policy PASS (0 new).

Wave-3 fixes: L-016 (read-kind narrowing in owner channel + gate mirror, kindAmbiguous 969 → 0),
L-017 (`importedFrom` resolution seam), L-018 (Java `package` is the project-index qualifier),
L-019 (static-import guard re-binds to the imported class), X-001 (JNI RegisterNatives canonical ABI
key + ffi/abi-link pairing), X-002 (Kotlin composed Spring routes), X-003 (FeignClient requests),
X-004 (retireSynthetic pattern-route suppression), X-005 (Java graph-bridge fixture),
X-008 (unused pair-list binding removed), X-011 (bridge-links regex), plus core C-001..C-003/C-006.

Open after wave 3 (all documented above): X-010/L-008 bounded-path read narrowing (needs shared
design; a naive implementation loses rows), X-006 Java gRPC (convention guess the contract refuses),
C-004 library fluent chains (no JDK signature table), C-005 nested `Outer.Inner` receiver leaf,
B-015 discovery wiring (shared decision).
