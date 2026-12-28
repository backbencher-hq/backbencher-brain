# Java analyzer — ROUND-2 deep review ledger (2026-12-27)

**Branch:** `java-review-2026-12-26` · **Worktree:** `.agents/worktrees/java-review-2026-12-26`
**Main:** round-1 work merged into `main` at `4bedd3c43`; this branch then merged `main` back.

Round-1 ledger: [JAVA-REVIEW-LEDGER.md](./JAVA-REVIEW-LEDGER.md) (35 findings fixed, 1 rejected, 1 blocked-by-design).
Round-2 reports: `ROUND2-CORE.md`, `ROUND2-XLANG.md`.

Scope of round 2: read the whole Java analyzer, store passes and cross-language layer again for
unresolved / ambiguous / unexplained relationships, wrong cross-language claims, missing symbols and
performance; mine the `.tmp-java-review/arm-final.txt` dump (878,265 non-resolved rows) to find the
largest unresolved classes rather than guessing.

## Ledger (round 2)

| ID | Sev | Area | Issue | Evidence | State | Fix |
|---|---|---|---|---|---|---|
| JAVA-R2-L-001 | P1 | references | Cast/instanceof/class-literal over a **primitive array** (`(long[]) value`, `value instanceof byte[]`, `int[].class`) published a `references` edge to the primitive KEYWORD as the element type — a target no declaration can carry and the analyzer never marks external | dump: 1,648 unresolved rows (`int` 543 · `byte` 355 · `char` 210 · `long` 152 · `double` 143 · `float` 137 · `short` 78 · `boolean` 33); probe `(long[]) value` -> `references long` | FIXED `1b45d3498` | scalar cast sites already refuse primitives via `javaDeclaredTypeBaseName`; the array form now refuses through `JAVA_PRIMITIVE_KEYWORDS` |
| JAVA-R2-L-002 | P2 | overloads | Static-receiver rebinds refused **every** overload set, ignoring the `argumentCount` metadata the analyzer already records and the method `parameters` stored on the symbol | dump: `ret1` 4,008 ambiguous (`Util.ret1(Object,Object)` vs `Util.ret1(ISeq,Object)`); `Multi.overloads(int)`/`(int,int)` gate arm | FIXED `ff5428357` | arity-aware selection in both static-receiver rebinds: fixed-arity match beats varargs (JLS 15.12.2), exactly one candidate binds, none/several still refuse; varargs parameters marked `variadic: true` by the analyzer |
| JAVA-R2-L-003 | P2 | routes | Relative Spring/JAX-RS method path (`@GetMapping("health")` under `@RequestMapping("/api")`) composed WITHOUT a separator -> `api_contract_path` `/apihealth`, disagreeing with the cross-language composer's `/api/health` | probe `RouteRel.java`: pre-fix `/apihealth`; derived route `/api/health` | FIXED `63db4216e` | composition inserts the separator for a relative path; probe now `/api/health` |
| JAVA-R2-L-004 | P1 | xlang evidence | JVM dotted imports were indexed by every directory suffix, so an import of a NON-EXISTENT package (`import acme.Service`) certified against `com/acme/Service.java`; wildcard imports (`com.acme.*`) never matched; same-package Kotlin/Scala interop got no mechanism | `r2-import-overclaim-probe.ts`, `r2-jvm-interop-probe.ts` | FIXED `9f58c12f7` | index keyed by one source-root-relative package per file; wildcard package import and same-package interop certified |
| JAVA-R2-L-005 | P0 | ffi | JNI paired by BARE Java name (`native compute` -> any C `compute`), so two same-named natives in classes A/B both linked to one export and a native paired with a plain C function that is not a JNI export; `NATIVE_LANGS` included `java` | `r2-jni-pair-probe.ts`; the old xl-probe "ffi 1" was the defect itself | FIXED `9f58c12f7` | JNI mangling implemented (`Java_…`, `_1`, `_00024`, overload prefix); Java pairs only through the mangled export; java removed from `NATIVE_LANGS` |
| JAVA-R2-L-006 | P1 | xlang routes | Round-1 JVM HTTP clients were inert (candidate query did not select `RestTemplate`/`WebClient`/`OkHttpClient` symbols); `api_contract_path` for a relative Spring path was wrong (see L-003); analyzer vs derived route shapes disagreed | `r2-xlang-probe.ts`, `r2-route-symbol-probe.ts` | FIXED `9f58c12f7`, `63db4216e` | candidate query widened; route composition fixed |
| JAVA-R2-L-007 | P2 | receiver typing | Untyped lambda / `var` receivers inherited an enclosing field's owner (shadowing) | probe `ShadowVar.java`: `xs.forEach(w -> w.paint())` where a field `Widget w` exists — the lambda param shadowed the field but the field's type was attached | FIXED `0e0925ee0` | `shadowedNames` in the method/lambda scope: an untyped lambda param / uninferable `var` shadows the field and returns a typeless binding (no owner), probe now emits no owner |
| JAVA-R2-L-010 | P1 | receiver typing | `return`-evidence owner came from `index.methodReturns` keyed by bare method name across the whole FILE, so `e.make().go()` attached the return type of some OTHER class's `make` | probe `Ret4`: owner X on `External.make().go()`; see `ffa21c09b` | FIXED `ffa21c09b` | `javaReceiverDeclaresMethod`: the return type is evidence only when the receiver's declared type (or its in-file ancestry) declares the method |
| JAVA-R2-L-008 | P2 | xlang perf | file-text/banner reads and import indexes rebuilt on every evidence pass; bounded runs pay O(project) I/O for one changed file | `ROUND2-XLANG.md` X-013/X-014; measured 300-file sample 16.2 ms/file | OPEN — bounded-path narrowing needs a `touchedFileIds` parameter through `deriveBridgeEdges`/`markImportPathEdges` (shared signature; property of the shared xlang pass, not Java-only) | — |
| JAVA-R2-L-013 | P2 | imports | file-level ON-DEMAND (wildcard) imports missed `IMPORT_KINDS`, so `import org.eclipse.swt.widgets.*;` file-level dependency rows never got the outside-project claim | probe `wildclaim-probe.ts`: before `ext-file ext=null`; 3,197 such rows in the arm; symbol-scoped sibling for the same line WAS claimed | FIXED `880a33cb8` | `type_on_demand_import` added to `IMPORT_KINDS` |
| JAVA-R2-L-014 | P2 | ffi | Java `native` method trigger missed start-of-body / newline shapes (`native int compute(int x);`) | `r2-jni-name-probe.ts`; query `:1016-1025` | FIXED `58f086d2f` | query covers `native %`, newline prefix and trailing modifier |
| JAVA-R2-L-015 | P3 | xlang routes | Kotlin/Scala JAX-RS scope was an explicit-set no-op; protobuf Java filename convention had no banner requirement | `r2-xlang-probe.ts` | FIXED `c161d4547` | JAX-RS scope declared as `{java,kotlin,scala}`; `.java` convention requires the protoc banner |
| JAVA-R2-L-009 | P3 | docs | `docs/analyzers/java.md` / `validation` notes need the round-2 facts (arity selection, JNI mangling, relative route composition) | `ROUND2-XLANG.md` X-015..X-019 | FIXED `73e1ba9cd` | docs get "2026-12-27 — ROUND-2 DEEP REVIEW" section; stale `decorates` gap note corrected |

| JAVA-R2-L-011 | — | references | 35,707 `references` rows with `import_declaration_mention` targets (`org.jkiss.code.NotNull`) read unresolved in the GATE dump — suspected unclaimed externals | probe `refclaim-probe.ts`: the store pass `applyJavaExternalDeclaration` claims BOTH the `imports` and the `references` mention row (`isExternalTarget=1`, `java-import-path-outside-project`, `declared-external`) because `IMPORT_KINDS` includes `import_declaration_mention` | REJECTED (not a defect) | the gate dump is the analyzer's pre-store view; the store's declaration pass covers these. No fix needed. |
| JAVA-R2-L-012 | P2 | receiver typing | Generic record-decomposition patterns (`case Pair(var a, var b)`) left component variables untyped | see `6f5fe5caf` | FIXED `6f5fe5caf` | components typed from the record declaration (round-2 core) |

## Cross-language bridge contract (new two-plane model, landed in main 2026-12-27)

The shared model (`src/ast/bridge-contract.ts` / `bridge-extract.ts` / `bridge-pairing.ts`,
`docs/CROSS-LANGUAGE-BRIDGE-CONTRACT.md`) replaces synthetic relationship rows with BRIDGE FACTS
(`brain_bridge_fact`) paired by contract key into `brain_bridge_link`. Java participation was
reviewed against it and extended:

| ID | Sev | Area | Issue | Evidence | State | Fix |
|---|---|---|---|---|---|---|
| JAVA-R2-X-020 | P1 | bridge pairing | `pairBridgeFacts` grouped facts by `mechanism|contractKey`, so a pattern definition `GET /api/users/{}` and a concrete request `GET /api/users/5` landed in different groups — `routeKeyMatches` was never reached and NO pattern route ever paired | e2e probe: TS fetch `/api/users/5` + Java `@GetMapping("/users/{id}")` produced facts but 0 http links; direct `routeKeyMatches("GET /api/users/{}","GET /api/users/5")` = true | FIXED `c75e70ed2` | http-contract and platform-channel group by mechanism; equality mechanisms keep the exact key; e2e link `GET /api/users/{}` java→typescript forms |
| JAVA-R2-X-021 | P2 | bridge facts (Java) | The shared extractor had NO Java participation for JAX-RS (`@Path` + `@GET`), JNI `native` declarations, or Java HTTP clients, and its generic decorator route extractor could not compose the class-level Spring `@RequestMapping` prefix (route published `/users/{}` not `/api/users/{}`) | `bridge-facts-probe.ts`: before — Spring `/users/{}`, JAX-RS `[]`, JNI `[]`, HttpClient `[]`; after — `/api/users/{}`, `/root/users/{}`, `Java_com_acme_N_compute`, `GET /api/users/1` | FIXED `c75e70ed2` | `extractJavaFacts` in `bridge-extract.ts`: class-prefix composition (Spring + JAX-RS), JNI ABI contract key, RestTemplate/WebClient/OkHttp/HttpClient requests |
| JAVA-R2-X-023 | P2 | bridge facts (Java) | Flutter `MethodChannel` on the Android host (Dart ↔ Java) emitted NO fact: the shared extractor had a Kotlin `setMethodCallHandler` walker that matched `when_entry` (Kotlin) only, and Java's `switch_block_statement_group`/`call.method.equals(..)` forms were not read | `java-channel-probe.ts`: before `[]`; after `platform-channel` `com.example.app/users|getUser` from `onAttachedToEngine` | FIXED `1bac1afc5` | `extractJavaFacts` reads `new MethodChannel(messenger, "name")` assignments/field initialisers + `setMethodCallHandler` with Java switch labels and `call.method.equals("x")`; fixture `UserChannelJava.java` + gate check "Dart ↔ Java platform channel link" (18/18) |
| JAVA-R2-X-024 | P1 | bridge pairing | `message-contract` was in the `binds` group, so a Kafka `defines` (consumer) and `requests` (producer) pair could never link | probe `msg-pair-probe.ts`: before `pairs: []`; after `{mechanism:"message-contract", contractKey:"orders", java→kotlin}` | FIXED `65a9d6f77` | `isBindPair` is ffi/abi-link only; message-contract joins defines×requests |
| JAVA-R2-X-025 | P2 | bridge facts | No `message-contract` extractor existed for Java or Kotlin (Kafka/Rabbit/JMS consumer annotation and template `send(topic)` produced no fact) | `msg-extract-probe.ts` / `kt-probe.ts` | FIXED `780094310` | shared `extractMessageContracts` for java+kotlin: `@KafkaListener(topics="x")` → defines, `kafkaTemplate.send("x")` → requests; fixture `messaging/OrderConsumer.java` + `order_consumer.kt`; gate 19/19 |
| JAVA-R2-X-022 | P2 | bridge contract fixture | The bridge-contract gate had no Java fixture, so a Java route or JNI break would not be caught | `verify-bridge-contract.mts` 15/15 → 17/17 | FIXED `365093f31` | `bridge-contract/api-java/OrderController.java` + `native-jni/{NativeMath.java,orders.c}` + `web/orders.ts`; checks "Java Spring route ↔ TypeScript client" and "Java JNI native ↔ C mangled export" |

Note: the OLD relationship-plane derivation in `cross-language-bridges.ts` still runs in parallel
(`applyCrossLanguageEvidence` → `deriveBridgeEdges`), and the new bridge-link table is an additional
plane. The Java findings from round-2 xlang (JNI mangling, composed routes, JVM dotted imports, HTTP
clients) remain valid on the relationship plane; this section makes the same Java knowledge present in
the new bridge-fact plane so both agree.


## Round-2 measurement (whole-population indexed arm, 11,152 files, 19 repos, 2026-12-27)

| row | round-1 end | round-2 end |
| --- | ---: | ---: |
| edges | 1,541,409 | 1,539,757 |
| resolved | 663,144 | **663,228** (+84) |
| ambiguous | 166,171 | 166,667 (+496) |
| unresolved | 143,817 | **141,585** (−2,232) |
| residual | 309,988 | **308,252** (−1,736) |
| extOK | 565,377 | 565,377 |
| decorates | 62,451 | 62,451 |

Per-kind: `references` unresolved 44,644 → **42,993** (the 1,648 primitive-array keyword
rows, minus residual); `calls` resolved 143,193 → **143,268**; `uses` resolved 73,240 → **73,249**;
`calls` unresolved 88,570 → 88,004; `references` edges 554,563 → 552,912. `instantiates`,
`overrides`, `contains`, `imports`, `exports`, `extends`, `implements` unchanged.

The **store-side** arity rebind gain is not in this table: the gate models per-file name resolution and
the `argumentCount` narrowing happens in the store's static-receiver passes after resolution, so it
shows up in `resolved` on a real indexed store, not in the per-file gate. Gate arms
`guard-static-receiver.ts` pin it (ARM 11/12/13).

Ambiguous rose 496 (calls +491): the new `decorates`/return-evidence owner edges add candidates to the
project key space; they are name collisions the file cannot settle, not wrong rows.

Perf: 300-file sample, 16.2 ms/file, 57,023 edges, 16.7 s user CPU (round-1: 15.8 ms/file, 55,401
edges). Within noise; the +1,622 edges are the decorates emission.

Files: `.tmp-java-review/arm-r2.txt` (not tracked), `.tmp-java-review/gate-1000-r2.txt`.

After L-013/L-014 (1000-file sample): resolved **37,566** (was 37,543), ambiguous 2,867, unresolved
**59,425** (was 59,460), edges 142,019.

Final whole-population arm (`.tmp-java-review/arm-r2-final.txt`, 2026-12-27): **unchanged from the
arm above** (663,228 resolved / 141,585 unresolved / 308,252 residual). L-013/L-014/L-015 are
STORE-SIDE and analyzer-metadata changes: the gate measures the analyzer's per-file emission, and the
store's `java-external-declaration` pass runs after it (the same reason the arity rebind gain is not
in the table: the gate models per-file name resolution). The dump still shows
`import org.eclipse.swt.widgets` unresolved at the analyzer level — the store's claim is the fix.

L-013's store-side effect was verified directly by `wildclaim-probe.ts` (file-level
`type_on_demand_import` row `ext=1`, `java-import-path-outside-project`), and A-018's method-source
binding by `a18-store.ts`.

## Open core findings — adjudication (lead, 2026-12-27)

**C-005 (library-typed receiver owners) — NOT a defect; the withdrawal is correct.** The store
withdraws the name binding of every owner-carrying row and then re-binds only through the owner
channel. For a LIBRARY owner (`List.add`, `StringBuilder.append`, `Object.toString`) the owner is not
in the project population, so the row ends NULL. The alternative (keep the bare-name binding) would
bind `list.add(x)` to whatever project class happens to declare `add` — a wrong edge of exactly the
kind the owner channel exists to prevent. Dropping the owner in the analyzer instead would change the
pinned `receiver-owner-type` contract (`List`/`Object` owners are required there) and lose the
owner channel's correct inherited-member resolution for project owners. Recorded as a deliberate
honesty trade, not a bug.

**C-006 (fluent chains)** — probe `Chain.java` shows a PROJECT fluent chain (`b.add("a").add("b")
.done()` where `Builder.add` returns `Builder`) already gets `owner:"Builder"` on EVERY step through
the return map; the gap is only on LIBRARY-typed chains (`sb.append("a").append("b")`, probe
`Chain2.java`), where the inner call gets owner `StringBuilder` and the outer steps get none. An owner
for a library chain would be a library owner the store channel cannot resolve (the C-005 trade), so
adding one would not raise a single resolution and could only introduce a wrong-owner risk. Left as a
planned depth item; project chains are already correct.

**C-007 (non-JVM import mentions in the gate)** — verified by probe: the store pass
`applyJavaExternalDeclaration` claims `org.jkiss.code.*` paths already; the gate does not model that
pass, so they read unresolved there. No analyzer change.

**C-008 / C-010** — genuine ambiguity and correct by-design refusals respectively.

**NEW — `kindAmbiguous` uses rows (969, cross-lane, shared file).** A `uses` read whose owner
declares BOTH a field and a method of the same name (`isInterface` field + `isInterface()` method,
e.g. clojure `Handle.java:152`) declines as `kindAmbiguous`: the owner channel's candidate list has
members of two kinds and refuses to choose. The analyzer's own `metadata.isBareRead` / `isFieldAccess`
ALREADY states this is a field read, so a `memberKind` hint could let the channel pick the property
candidate. Proposed fix (shared file `member-owner-resolution.ts`, not edited by this lane): read an
optional `metadata.memberKind` (analyzer: `property` for a bare/field read, `callable` for a call)
and filter candidates to it before the kind-ambiguity refusal. 969 unresolved `uses` rows on the
round-2 arm; probe `.tmp-java-review` none needed — the dump rows carry `ownerEvidence` and
`kindAmbiguous` in col 14.

**C-009 (pattern binder bare reads) — FIXED `473218efe`.** `o instanceof String y` (binder named by
the `instanceof_expression` `name` field) and `case Integer x ->` (a `type_pattern` binder) were
treated as bare member reads when a field shared the name (`uses p -> y`, `uses q -> x`). Both binder
shapes are now recorded in `collectBoundNames`, so no fabricated `uses` row; probe `PatDecl.java`
clean. Fixture `pattern-binder-not-bare-read` added.



## Merge state (2026-12-27)

Round-2 work is merged into `main`: merge commit `bffa0d411` (java branch tip `e75d83caf`).
Verified on the merged tree: `npx tsc --noEmit -p tsconfig.json` exit 0, Java fixtures 124/124 pass,
bridge-contract gate 18/18, route fixtures 22/22.

The cross-language work in `main` is now the TWO-PLANE contract
(`docs/CROSS-LANGUAGE-BRIDGE-CONTRACT.md`): `brain_bridge_fact` / `brain_bridge_link`, written by
`pairStoredBridgeFacts`, with the legacy relationship-plane derivation still running in parallel.
Java now participates in BOTH planes: relationship-plane (JNI mangled naming, composed Spring/JAX-RS
routes, JVM dotted imports, HTTP clients) and bridge-fact plane (composed Spring/JAX-RS route facts,
JNI ABI facts, Java HTTP-client facts, Java Flutter MethodChannel facts).


## Final gate sample (1000 files, after the round-2 bridge-contract work)

`BB_CORPUS_ROOT=/home/ishaq2321/bb_tests/repositories npx tsx script/m14/incoming-gate.ts java java 1000`
→ edges 142,019 · resolved **37,566** · ambiguous 2,867 · unresolved **59,425** · extOK 42,093.
Round-1 end on the same sample: resolved 37,444 · unresolved 59,460. The remaining movement is the
analyzer-side fixes (primitive-array casts, return-evidence owners, shadowing, record patterns,
pattern binders); the bridge-fact and store-side work is measured separately (store probes, bridge
gate 18/18, xl gates 9/9).


## Round-2 close (2026-12-27, final)

All round-2 work is merged into `main`; the java branch tip is an ancestor of `main`.
Verified on the java worktree and on merged main: `npx tsc --noEmit -p tsconfig.json` exit 0,
Java fixtures **124/124 pass**, bridge-contract gate **22/22** (Java rows: Spring route, JNI ABI,
Flutter Android channel, Kafka message-contract), route fixtures 22/22, xl resolution fixes 46/46,
Java store e2e PASS, regex policy PASS (0 new).

Only one item remains open, and it is a shared-pass performance signature (not Java-specific):
JAVA-R2-L-008 — narrowing the bounded-path xlang evidence/bridge reads by `touchedFileIds`
belongs in the shared `cross-language-evidence.ts` / `cross-language-bridges.ts` signature that
every lane owns, so it is left for the shared-pass owner; measured cost is 16.2 ms/file on the
300-file sample, within noise of round 1 (15.8 ms/file).


## Remaining work — handoff for the next Java session (state at 2026-12-28)

The Java lane's round-1 and round-2 work is complete and merged (`main` contains
`java-review-2026-12-26`). The user is taking the shared cross-language layer; the items below are
the ones still open when the Java lane resumes. Each is a fresh-review candidate, not a known
regression.

### Blocked on the shared cross-language layer (owner: user)
- **JAVA-R2-L-008** — bounded-path xlang reads rebuild every file-text/banner/import index. Needs a
  `touchedFileIds` parameter threaded through `deriveBridgeEdges` / `markImportPathEdges` (shared
  signatures). Measured 16.2 ms/file on the 300-file sample, no regression.
- When the shared bridge contract changes again (it moved twice during this review), re-check that
  Java's bridge-fact emission in `extractJavaFacts` / `extractMessageContracts` still matches the
  contract and that the bridge-contract gate still covers the Java rows (Spring route, JNI ABI,
  Flutter Android channel, Kafka message-contract).

### Open in the analyzer / store (next Java pass)
- **`kindAmbiguous` `uses` rows** (~969 on the round-2 arm): a read whose owner declares BOTH a
  field and a method of the same name declines. The analyzer's own `isBareRead` / `isFieldAccess`
  already states it is a read; a `metadata.memberKind` narrowing in the shared owner channel
  (`member-owner-resolution.ts`) was drafted and REVERTED because the gate's mirror
  (`script/m14/owner-channel.ts` `ownerChannelVerdict`) would need the same rule to stay in sync.
  Proposed: add the hint in both places and a control arm.
- **`ownerAbsent` on library-typed receivers** (66k calls): adjudicated as correct (C-005) — do not
  "fix" by keeping the bare-name binding; only revisit if the owner channel gains a library-type
  index.
- **`references` unresolved on dotted external imports** (e.g. `org.jkiss.code.NotNull`, 35,707
  rows): verified NOT a defect — the store's `applyJavaExternalDeclaration` claims them; the gate
  does not model that pass. Only changes if the gate gains store-pass modelling.
- **Fluent chains on library types** (C-006): project chains are typed; library chains have no
  resolvable owner. Planned depth item only.
- **A-016-era fixture gaps** that were not covered by the 8 new fixtures: `this::`/`super::`,
  `synchronized`, `finally`, `yield` switch expressions, text blocks — probes show no corruption but
  there is no fixture pinning them.
- **`unresolved` residual**: after round 2, unresolved 141,585 / ambiguous 166,171 on the
  whole-population arm (residual 308,252). The remaining wall is the name-collision mass and the
  library-owner class; both were mined and adjudicated in `ROUND2-CORE.md` /
  `ROUND2-XLANG.md`. The next pass should start from the dump (`.tmp-java-review/arm-r2.txt`, not
  tracked) and re-mine the top classes rather than restating these.

### Verification to re-run when resuming
```
bun run script/m14/run-fixtures.ts --lang java
npx tsc --noEmit -p tsconfig.json
npx tsx script/xl/verify-bridge-contract.mts
npx tsx validation/cross-language-fixtures/routes/verify.mts
npx tsx script/xl/verify-xl-fixes.mts
npx tsx script/java-lane/guard-import-precedence.ts
npx tsx script/java-lane/guard-static-receiver.ts
npx tsx script/java-lane/guard-c5-cross-file-receiver.ts
bun run validation/java-lane/review-2026-12-26/probes/xl-probe.ts
bun run validation/java-lane/review-2026-12-26/probes/r2-xlang-probe.ts
```
State at handoff: java fixtures 124/124, tsc exit 0, bridge gate 22/22, routes 22/22.
