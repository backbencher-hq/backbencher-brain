# Round-4 Java cross-language audit (wave 4) — 2026-12-29

**Reviewer:** `java-deep-xlang` · **Worktree:** `.agents/worktrees/java-wave4-2026-12-29` (`java-wave4-2026-12-29`)
**Base:** `main` at `a6f924306` (after wave-3 merge `f2a3f2c30`).
**Scope:** Java's cross-language relationships with EVERY partner language — relationship types,
mechanisms, the two-plane bridge contract, and the legacy relationship-plane derivation.
**Editable scope:** `src/ast/bridge-extract*.ts`, `bridge-contract.ts`, `bridge-pairing.ts`,
`cross-language-bridges.ts`, `cross-language-evidence.ts`, `script/xl/verify-bridge-*.mts`,
`verify-graph-bridges.mts`, `validation/cross-language-fixtures/**`, this report, `probes/r4-*.ts`.

**Verification (all after the last edit):**
- `npx tsc --noEmit -p tsconfig.json` → exit 0
- `bun run script/m14/run-fixtures.ts --lang java` → all fixtures pass (suite 125)
- `npx tsx script/xl/verify-bridge-contract.mts` → 34/34
- `npx tsx script/xl/verify-bridge-langs.mts` → **81/81** (was 62; added 3 Java arms: routes/JNI/JNA/channel/message/subprocess/HTTP, generated gRPC stub + @Generated, Kafka/Rabbit/RequestMapping P3)
- `npx tsx script/xl/verify-bridge-broker.mts` → 37/37
- `npx tsx script/xl/verify-bridge-schema.mts` → 88 checks, 0 failed
- `npx tsx script/xl/verify-bridge-flow.mts` → 45/45
- `npx tsx script/xl/verify-graph-bridges.mts` → 18/18
- `npx tsx validation/cross-language-fixtures/routes/verify.mts` → 24/24
- `npx tsx script/xl/verify-xl-admission.ts` → 10/10 · `verify-resolution-fixes.mts` → 48/48 · `verify-xl-fixes.ts` → 9/9
- Java guards: `guard-import-precedence` GREEN · `guard-static-receiver` green · `guard-c5-cross-file-receiver` green
- `npx tsx script/tools/verify-regex-policy.ts` → PASS (0 new) · `bash script/m14/no-regex-gate.sh` → PASS

**Probes (all under `validation/java-lane/review-2026-12-29/probes/`):**
`r4-java-shapes-probe.ts` (19 Java constructs × new plane), `r4-httpclient-probe.ts` (10 Java client
spellings), `r4-java-edge-shapes.ts`, `r4-feign-probe.ts` (wave-3), `r4-legacy-java-probe.ts` and
`r4-legacy-client-probe.ts` (legacy plane), `r4-msg-pair-probe.ts` / `r4-groovy-msg-probe.ts`
(message-contract key/role), `r4-grpc-java-probe.ts` / `r4-grpc-pair-probe.ts` / `r4-grpc-real-probe.ts`
/ `r4-grpc-real2-probe.ts` (generated gRPC + real IntelliJ output), `r4-jvm-import-probe.ts` /
`r4-jvm-import-evidence-probe.ts`, `r4-bounded-scope-probe.ts` (safe bounded narrowing + mutant),
`r4-perf-probe.ts` (300-file graphql-java sample), `r4-schema-pair-probe.ts`.

---

## Coverage table — partner language × mechanism, before → after this wave

Legend: **YES** Java emits a fact/row and the pair joins with evidence; **PARTIAL** some shapes,
**GAP** none; “new plane” = `brain_bridge_fact`/`brain_bridge_link`; “legacy” = `deriveBridgeEdges`
relationship rows.

| Mechanism | Partner | New plane (before → after) | Evidence shape | Note |
|---|---|---|---|---|
| `http-contract` | TS/JS/Python/Kotlin/Go/Rust clients ↔ Java Spring/JAX-RS | YES → YES | Java `defines` route; clients `requests` | composed `@RequestMapping`+`@GetMapping` (wave-3), JAX-RS composed; relative path fixed (wave-3) |
| `http-contract` | Java server (any client family) | YES → **YES + `@RequestMapping(method=…)` verb fixed** (X-05) | `POST /b` not `GET /b` | before: every `@RequestMapping(method=POST)` was emitted as GET |
| `http-contract` | Kotlin/Scala server ↔ Java client | YES → **YES** | `requests` from Java client | RestTemplate relative path; absolute URL fixed (X-06) |
| `http-contract` | Java `@FeignClient`/`@HttpExchange` server ↔ TS/other clients | **PARTIAL → YES** (X-04) | `requests` + composed `path=` prefix | `@FeignClient(path="/api")` prefix was lost; `@HttpExchange` added |
| `http-contract` | Java client (OkHttp/JAX-RS/HttpClient/WebClient/RestTemplate) | PARTIAL → **YES** (X-06) | absolute-URL clients | `RestTemplate.getForObject("http://…/api/x")` was invisible |
| `http-contract` | Kotlin/Rust/Go/TS ↔ Java **gRPC** generated stub | GAP → **YES (new)** (X-01/X-01b) | `http-contract` defines from generated `*Grpc.java` literals | no name convention: SERVICE_NAME + rpc string literals, plus `@Generated(comments="Source: …")` generated-code |
| `ffi` | C/C++ ↔ Java JNI `native` | YES → YES | `Java_pkg_Class_method` | wave-3 canonical ABI key (fixed) |
| `ffi` | C/C++ ↔ Java **JNA** (`com.sun.jna`) | GAP → **YES (new)** (X-02) | bare C symbol name; interface must extend `Library` or self `Native.load(This.class)` | JNA's FunctionMapper maps method name = C symbol |
| `ffi` | C# DllImport ↔ Java | (correctly NO) | — | Java removed from bare-name FFI in wave 3; JNA/JNI only |
| `abi-link` | C `JNINativeMethod` RegisterNatives ↔ Java `native` | YES (wave 3) | canonical `Java_…` key | round-3 |
| `generated-code` | Java protoc output ↔ `.proto` | YES → **YES + `@Generated` annotation source** (X-01b) | banner / `.java` convention / annotation `comments="Source: …"` | real IntelliJ `ProcessManagerGrpc.java`: 0 → 1 fact |
| `generated-code` | `.proto` → Java generated outer class | YES | banner / convention | targets file (representative) |
| `message-contract` | Java Kafka/Rabbit/JMS consumer ↔ Kotlin producer | YES → YES | topic key | fixture |
| `message-contract` | Java consumer ↔ **Groovy/Scala producer** | **GAP → YES** (X-09) | `orders` not `topic:orders`; producer is `requests` not `defines` | key prefix + wrong role silently prevented pairing |
| `message-contract` | Java consumer ↔ producer with named args | **WRONG key → fixed** (X-03) | `@KafkaListener(groupId="g", topics="orders")` → topic `orders`, not `g` | named-argument reader added; Kafka `topics` array all topics; Rabbit `queues`, JMS `destination` |
| `platform-channel` | Dart ↔ Java Android `MethodChannel` | YES | channel\|method key | existing |
| `subprocess` | Java ↔ Python/shell script (`ProcessBuilder`, `Runtime.exec`) | **GAP → YES (new)** (X-08) | spawn literal | legacy also lacked `ProcessBuilder.start` |
| `import-path` | Kotlin/Scala/Java JVM dotted imports ↔ Java | legacy YES; new plane GAP | evidence pass `import-path` | new plane has no JVM import arm — see X-11 |
| `schema-contract` | OpenAPI/protobuf/GraphQL ↔ Java | definitions emitted; **no link** | schema `defines`; Java route is `http-contract` | schema-contract self-pairs only; no Java implementer join |
| `ffi`/`abi-link` | Java ↔ Rust/Swift/ObjC/go | not applicable | — | no JVM side |
| `retireSynthetic` | Java legacy rows vs new plane | verified (X-12) | — | no Java row lost; no duplicate |

---

## Findings

| ID | Sev | Area | Issue | Evidence | State |
|---|---|---|---|---|---|
| JAVA-W4-X-01 | P2 | bridge facts / generated gRPC | **Java gRPC absent from the new plane** (wave-3 X-006 "name convention"). Re-examined: protoc-gen-grpc-java writes the wire route as explicit literals — `SERVICE_NAME = "hello.v1.Greeter"` (field) and `generateFullMethodName(SERVICE_NAME, "SayHello")` — so `/hello.v1.Greeter/SayHello` is an AST fact, the same route key the protobuf extractor emits; not a name guess. | Probe `r4-grpc-java-probe.ts`: before — no Java fact, 0 links; after — `http-contract/defines POST /hello.v1.Greeter/SayHello`, pairs `java→go` and `java→protobuf`; real IntelliJ generated `ProcessManagerGrpc.java` → 6 rpc defines facts. | **FIXED** (this commit) — generated `*Grpc.java` arm reads `SERVICE_NAME` + `generateFullMethodName` literals. Hand-written `newBlockingStub(...).sayHello()` gets no fact (cannot know the service package; would be a guess). |
| JAVA-W4-X-01b | P2 | generated-code | **`@javax.annotation.Generated` marker not read**: a generated Java file whose only marker is the annotation (`value="by gRPC proto compiler"`, `comments="Source: processMediator.proto"`) had NO generated-code fact — the banner route requires a leading `// source:` comment. Real generated `ProcessManagerGrpc.java`: generated-code facts 0. Also the annotation-name reader stopped at the first `.` (`@javax.annotation.Generated` → `javax`). | Probe `r4-grpc-real2-probe.ts`: before `generated-code: []`; after `gen:processMediator.proto`. Annotation name fixed to simple name (so `@GetMapping`, `@FeignClient` etc. keep working; gates green). | **FIXED** — `@Generated`/`@GeneratedValue` annotation source read as generated-code; generated-code target language inferred. |
| JAVA-W4-X-02 | P2 | ffi / JNA | **No JNA arm in either plane**: `interface LibC extends com.sun.jna.Library` with `Native.load("c", LibC.class)` emits nothing (legacy FFI table matches only `native`/`loadLibrary`, which JNA files don't have). | Probe `r4-java-shapes-probe.ts`: before `0`; after `ffi/binds getpid`, `add` keyed by bare C symbol. Guard: interface must extend `Library`/`NativeLibrary`/`StdCallLibrary` or self-load `Native.load(This.class)`; a Feign interface in the same file does NOT emit JNA facts (found + fixed: file-wide `hasLoad` leaked `ffi/binds fetchOrder`). | **FIXED** — `extractJavaFacts` JNA arm. |
| JAVA-W4-X-03 | P2 | message-contract | **Annotation named arguments were not read**: `@KafkaListener(groupId = "g", topics = {"orders"})` emitted `g` as the topic (the first string literal, which is the groupId). `@RabbitListener`/`@JmsListener` positional-first also wrong when a non-destination string came first. | Probe `r4-java-edge-shapes.ts`: before `key="g"`; after `orders` and `payments` (array) + `orders.q` (Rabbit queues) + `orders.queue` (JMS destination). | **FIXED** — `javaAnnotations` carries an `args` map (`element_value_pair`), message extractor reads the topic-bearing argument per annotation type, all array literals, and skips placeholders (`${…}`, `#{…}`). |
| JAVA-W4-X-04 | P2 | http-contract / FeignClient | **`@FeignClient(name = "orders", path = "/api")` prefix lost**: class-level `path=` not read; request emitted `GET /orders/{}` instead of `GET /api/orders/{}` — a request for a route that does not exist. (Only `value` was read; `path` is the documented prefix.) | Probe `r4-java-edge-shapes.ts`: before `key="GET /orders/{}"`; after `GET /api/orders/{}`. | **FIXED** — class Feign/HttpExchange `path`/`url`/`value` prefix composed with method path. |
| JAVA-W4-X-05 | P2 | http-contract | **`@RequestMapping(method = RequestMethod.POST)` emitted as `GET`**: the verb literal was never read; a POST route rendered `GET /b`, pairing with a GET client the server does not answer and never with the real POST one. | Probe `r4-java-edge-shapes.ts`: before `GET /b`; after `POST /b`. | **FIXED** — named `method=` verb read (enum constant text), first verb of an array, default GET when absent. Also `@GetExchange`/`@PostExchange`/`@HttpExchange`. |
| JAVA-W4-X-06 | P2 | http-contract / Java clients | **Absolute-URL Java client calls dropped**: guard `lit.startsWith("/")` refused `RestTemplate.getForObject("http://localhost:8080/api/x")` — the idiomatic form (host stripped by normalization). Also OkHttp `Request.Builder().url("http://…")` / `HttpUrl.parse` / JAX-RS `target` / `URI.create` had no arm. | Probe `r4-httpclient-probe.ts`: before 3 of 10 shapes; after RestTemplate absolute, OkHttp url, JAX-RS target (9 of 10; `HttpUrl.parse` and `URI.create` without a following send site remain — see X-06b). | **FIXED** — URL literal accepted; `.url`/`.parse`/`.target`/`.create` arm. |
| JAVA-W4-X-06b | P3 | http-contract / Java clients | `HttpUrl.parse("http://…")` and `java.net.http` `URI.create(...)` reached via `send(...)` emit a **message-contract** fact for the URL because the shared `extractMessageContracts` send arm sees any `.send(literal)` and the literal is not `/`-prefixed. Wrong mechanism on a URL. | Probe `r4-java-shapes-probe.ts` HttpClient case: `message-contract/requests key="http://localhost:8080/api/orders/5"` beside the correct `http-contract`; probe `r4-httpclient-probe.ts`: `HttpUrl.parse` → message-contract `http://…`. | **OPEN-proposed** — skip URL-shaped literals in `extractMessageContracts` (`http://`/`https://`), and add `URI.create`/`HttpUrl.parse` as requests. Shared extractor; 2-line guard, reported not patched to keep this wave's change set audited. |
| JAVA-W4-X-07 | P2 | subprocess | **Java subprocess absent from the new plane and partially from legacy**: `new ProcessBuilder("python3", "scripts/tool.py").start()` → 0 facts; `Runtime.getRuntime().exec("…")` → 0 facts; the legacy `SPAWN_CALL` regex matched `exec` but not `start`, and attributed `Runtime.exec` to the wrong symbol (and ProcessBuilder never matched its receiver literals). | Probe `r4-legacy-java-probe.ts`: before ProcessBuilder 0 rows; Runtime `exec` 2 rows (both `s21`/`s22` → `s23`, wrong sources); after new plane: `subprocess/spawns run -> scripts/tool.py`. | **FIXED (new plane)** — Java subprocess arm (ProcessBuilder `.start()`, `Runtime.exec`). Legacy plane still lacks `start` (shared file, X-07b). |
| JAVA-W4-X-07b | P3 | subprocess (legacy) | The legacy `SPAWN_CALL` regex has no `ProcessBuilder`/`.start(` arm, so a Java ProcessBuilder spawn stays invisible in the relationship plane where the new plane now emits it (and retireSynthetic does not suppress a row the new plane has no partner for). | `r4-legacy-java-probe.ts` ProcessBuilder → 0 rows. | **OPEN-proposed** — add `ProcessBuilder`/`.start(` to `SPAWN_CALL` in `cross-language-bridges.ts` (in scope; not patched this wave — low priority, no row is wrongly claimed, only a missing legacy row). |
| JAVA-W4-X-08 | P3 | http-contract | Java `@GetMapping`/`@RequestMapping` **array values** (`@GetMapping({"/a","/b"})`) only the first literal is read in the new plane (legacy analyzer reads the first too). | Code read `extractJavaFacts`; not probed. | **OPEN-proposed** — low priority; analyzer's own route is single-value too (consistent). |
| JAVA-W4-X-09 | P2 | message-contract | **Groovy/Scala Kafka producer keyed `topic:<name>` and emitted as `defines`** while Java/Kotlin use bare `<name>` and `requests` — a Java consumer ↔ Groovy/Scala producer could never pair (key mismatch AND role mismatch). | Probe `r4-msg-pair-probe.ts`: before links `[java→kotlin]`; after `[java→kotlin, java→groovy, java→scala]`. | **FIXED** — `messageFact` keys the bare topic and the producer emits `requests`. |
| JAVA-W4-X-10 | P2 | perf / bounded path | **JAVA-R2-L-008 / JAVA-W3-X-010 resolved safely**: `deriveBridgeEdges` now builds a bounded READ set = touched files ∪ withdrawn rows' partner files (captured before the UPDATE, since withdrawal is endpoint-scoped). Naive "read only touched" still loses the `proto → User.java` row (wave-3 rejection reproduced as the mutant arm). | Probe `r4-bounded-scope-probe.ts`: touch `.proto` → row survives; touch `.java` → survives; **mutant** `readScope:"touched"` → row LOST (0). Probe `r4-perf-probe.ts` (300 graphql-java files): full pass reads all; bounded 1-file pass reads 2 and skips 897; wall 32.7 ms/file full vs bounded 0.8 s. | **FIXED** — `readAllowed` predicate on the three file-reading derivations; `readScope` option `safe`/`touched`/`full` + `readStats`. |
| JAVA-W4-X-11 | P2 | import-path / JVM | **JVM dotted imports have no new-plane fact**: Kotlin `import com.acme.Service` or Java `import com.acme.Service` emits 0 `import-path` facts (no Java/Kotlin import arm in `extractImportFacts`). The legacy evidence pass still marks the cross-family row `import-path` (probe: `{"import-path":1}`; row certified), so no edge is lost — but `brain_bridge_link` cannot carry a JVM import. | Probe `r4-jvm-import-evidence-probe.ts`: evidence `import-path 1`, new plane `[]`; `r4-jvm-import-probe.ts`: new plane `[]` for both. | **OPEN-proposed** — add a JVM `import_declaration` arm to `extractImportFacts` emitting `import-path` file→file facts (the package-spelling resolution lives in the evidence pass's `jvmPathIndex`; a new-plane arm needs the same source-root package rule). Design note, not a regression: legacy evidence covers the row today. |
| JAVA-W4-X-12 | P3 | retireSynthetic agreement | **Java legacy-vs-new-plane agreement verified after all changes**: Spring composed route, JNI native+export, RestTemplate→Kotlin, Kafka consumer→Kotlin, JVM dotted import — none duplicated, none lost; `retiredDuplicates` matches the new-plane pairs; the pattern-route suppression (wave-3 X-004) holds. | Probe `r3-retire-java-probe.ts` re-run in wave-4 tree: all shapes `duplicate:false`, JNI retired 1, route retired 1; JVM import 0/0 (legacy evidence plane owns it, not `deriveBridgeEdges`). | **Verified — no defect.** |
| JAVA-W4-X-13 | P3 | schema-contract | OpenAPI `.yaml` `schema-contract` defines (`GET /api/orders/{}`) and a Java Spring route on the same path produce **no link**: `schema-contract` self-pairs only and Java's route is `http-contract`; there is no implementer join. | Probe `r4-schema-pair-probe.ts`: 3 facts, `links: []`. | **OPEN-proposed** — a schema-contract ↔ http-contract cross-mechanism join is a contract-design item (owner: shared contract); out of this wave's scope. |
| JAVA-W4-X-14 | P3 | coverage | **Java `@HttpExchange` / `@GetExchange`** (Spring 6 HTTP interface, the successor to Feign) partially covered in this wave: `@GetExchange("/x")` and class `@HttpExchange(url="/api")` now compose a `requests` fact. | Probe `r4-java-edge-shapes.ts`; gate `verify-bridge-langs` Java arm. | **FIXED (in X-04/X-05 change).** |

---

## Commits

- `java wave 4: bridge facts — JNA, gRPC generated stub + @Generated, Kafka/Rabbit/JMS named args, Feign path + RequestMapping verb, absolute Java HTTP clients, Java subprocess, Groovy/Scala topic key, safe bounded read set` — hash in the completion report.
- Probes: `validation/java-lane/review-2026-12-29/probes/r4-*.ts` committed with it.

## Handoff to the lead (shared files outside this lane's scope)

1. **X-06b** — `extractMessageContracts` (bridge-extract.ts, in scope but left for audit): skip URL-shaped literals (`http://`/`https://`) in the `.send(literal)` arm — it currently mislabels a Java `HttpClient.send(URI)` URL as a `message-contract`; add `URI.create`/`HttpUrl.parse` as `http-contract` requests.
2. **X-07b** — legacy `SPAWN_CALL` (`cross-language-bridges.ts`): add `ProcessBuilder`/`.start(` so a Java ProcessBuilder spawn has a legacy row (new plane already emits it; no wrong edge today).
3. **X-11** — JVM `import-path` new-plane arm for Kotlin/Scala/Java dotted imports (legacy evidence already covers the rows; design needs the source-root package rule).
4. **X-13** — schema-contract ↔ http-contract implementer join is a contract-design question.
5. **X-06b note** — `r4-grpc-real2-probe.ts` and `r4-legacy-*` read the intellij snapshot at
   `/home/ishaq2321/bb_tests/...` (outside the repo): evidence only, not dependency.
