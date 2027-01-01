# Round-5 Java cross-language audit (wave 5) — 2026-12-31

**Reviewer:** `java-deep-xlang` · **Worktree:** `.agents/worktrees/java-wave5-2026-12-31` (`java-wave5-2026-12-31`)
**Base:** `main` at `3eedca9df` (+ wave-5 commits `1ab033b81..b444f4cf2`).
**Scope:** wave-4 open items X-11, X-13, X-08, X-14; re-audit of the wave-4 Java cross-language
coverage table after the wave-4 merge; legacy relationship-plane vs two-plane agreement for the new facts.

**Verification (all after the last edit):**
- `npx tsc --noEmit -p tsconfig.json` → exit 0
- `bun run script/m14/run-fixtures.ts --lang java` → all fixtures pass
- `npx tsx script/xl/verify-bridge-contract.mts` → **69/69** (was 65; added test-root/shared-root JVM import arms + Scala/Groovy target-inference link arms)
- `npx tsx script/xl/verify-bridge-langs.mts` → **89/89** (was 81; added RouteShapes arm: Feign value alias, produces not a route, class array prefix, exchange verbs)
- `npx tsx script/xl/verify-bridge-broker.mts` → 43/43
- `npx tsx script/xl/verify-bridge-schema.mts` → 106 checks, 0 failed
- `npx tsx script/xl/verify-bridge-flow.mts` → 46/46
- `npx tsx script/xl/verify-graph-bridges.mts` → 18/18
- `npx tsx validation/cross-language-fixtures/routes/verify.mts` → 27/27
- `npx tsx script/xl/verify-xl-admission.ts` → 10/10 · `verify-xl-fixes.ts` → 9/9 · `verify-resolution-fixes.mts` → 48/48
- `npx tsx script/tools/verify-regex-policy.ts` → PASS (0 new) · `bash script/m14/no-regex-gate.sh` → PASS

**Probes (all under `validation/java-lane/review-2026-12-31/probes/`):** `r5-schema-pair-probe.ts`
(X-13 before/after), `r5-x13-audit-probe.ts` (non-over-link check), `r5-x11-audit-probe.ts` /
`r5-x11-gaps-probe.ts` / `r5-x11-multi-probe.ts` / `r5-x11-suppress-probe.ts` (JVM import facts,
roots, pairing, dual-plane agreement), `r5-feign-value-probe.ts`, `r5-ann-edge-probe.ts`,
`r5-pos-ast-probe.ts`, `r5-legacy-text-probe.ts`, `r5-legacy-java-probe.ts`, `r5-wave4-coverage-probe.ts`,
`r5-ann-ast-probe.ts`, `r5-import-ast-probe.ts` / `r5-import-ast2-probe.ts` / `r5-import-ast3-probe.ts` /
`r5-static-import-ast.ts`, `r5-x08-x14-probe.ts`, `r5-x14-method-probe.ts` (lead's arms).

---

## Findings

| ID | Sev | Area | Issue | Evidence | State |
|---|---|---|---|---|---|
| JAVA-W5-X-11 | P2 | import-path / JVM | JVM dotted imports had no new-plane fact (`import com.acme.Service` → 0 facts). | Fixed by lead `39529106d` — one fact per plausible sibling-language target, source-root package rule, census keeps the real one; gate 65/65. My audit (`r5-x11-audit-probe.ts`, `r5-x11-gaps-probe.ts`) found the candidate list missed **two real layouts**, fixed below (X-19). | **FIXED** `39529106d` + X-19 |
| JAVA-W5-X-13 | P3 | schema-contract / http-contract | OpenAPI `schema-contract` defines and a Java Spring implementer on the same path produced no link. | Probe `r5-schema-pair-probe.ts`: before `links: []`; after `schema-contract GET /api/orders/{} yaml->java`. Design question answered YES: the schema define's key equals the route key and the languages are cross-family; a schema route define now joins an `http-contract` **defines** (implementer) as well as a `requests` (consumer); the link's mechanism stays `schema-contract`. `r5-x13-audit-probe.ts` confirms a protobuf gRPC route (`POST /api.V1/GetOrders`) does NOT cross-match an OpenAPI `GET` define (no over-link). | **FIXED** `b18a7dbdd` |
| JAVA-W5-X-08 | P2 | bridge facts / routes | Annotation array values read only the first literal. | Fixed by lead `55a0ebf4f` + fixture `ff3c7e533`; probe `r5-httpexchange-probe.ts`: `@GetMapping({"/a","/b"})` → both; `@RequestMapping(value={"/a","/b"}, method={GET,POST})` → all 4. | **FIXED** `55a0ebf4f` |
| JAVA-W5-X-14 | P2 | bridge facts / routes | `@HttpExchange(method = HttpMethod.POST)` / `@GetExchange` verbs and paths. | Probe `r5-httpexchange-probe.ts`: all five `@XxxExchange` verbs + `@HttpExchange(method=…)` now carry the right verb; `@GetExchange("/x")` and `@GetExchange(url="/x")` both read. | **FIXED** `55a0ebf4f` + X-17 |
| JAVA-W5-X-15 | P2 | pairing / language inference | **`.scala`/`.groovy` absent from `inferLanguageFromFile`**: a self-pair fact whose TARGET is a Scala/Groovy file resolved its target language to `""`, so `differentFamily()` refused it — every JVM import-path link to a `src/main/scala/...` or `src/main/groovy/...` candidate was silently dropped (and a `ProcessBuilder` spawning `tool.scala` / a generated Scala artifact too). | Probe `r5-x11-multi-probe.ts`: before — only the `java` candidate linked (3 facts, 1 link); after — `kotlin->java`, `kotlin->scala`, `kotlin->groovy` all link. Gate arms added (`verify-bridge-contract` 69/69). | **FIXED** `da66c026f` |
| JAVA-W5-X-16 | P1 | http-contract / FeignClient | **`@FeignClient(value = "orders")` LOST the route**: `value` is the alias for `name` (the service name), not a URL prefix; the wave-4 code read `args["value"]` as the class prefix, composed `orders/orders/{id}` without a leading slash and `normalizeBridgeRoutePath` refused it → 0 request facts. (`@FeignClient("orders")` positional worked because positional args were not in `args`.) | Probe `r5-feign-value-probe.ts`: before `(NO ROUTE — lost)`; after `requests GET /orders/{}`. A prefix is now accepted only when URL/path shaped (`/…` or `http(s)://…`); `@HttpExchange`'s `value`/`url` is still read as the path. | **FIXED** `da66c026f` |
| JAVA-W5-X-17 | P1 | http-contract / routes | **False route from a named non-path argument**: `@GetMapping(produces = "application/json")` emitted route `GET /application/json` (the reader took the first string literal of the annotation regardless of argument); same for `@GetExchange(url = "/x", produces = "application/json")` — emitted TWO routes, the second `/application/json`. `@GetMapping(produces = …)` with a class prefix emitted `GET /api/application/json`. | Probe `r5-ann-edge-probe.ts`: before `GET /api/application/json` + `/application/json`; after none (no path argument = no route). `javaAnnotations` now carries `positional` (a direct literal / array initializer child), and every route arm reads `args[...]` first, then `positional` — never `literals`. Gate arm in `verify-bridge-langs` (89/89). | **FIXED** `da66c026f` (new-plane) and `b444f4cf2` (legacy composer) |
| JAVA-W5-X-18 | P2 | http-contract / routes | **Class-level ARRAY prefix kept only the first mount**: `@RequestMapping({"/api","/v2"})` + `@GetMapping("/x")` emitted only `GET /api/x`; Spring mounts every method under EACH prefix, so `/v2/x` was lost (new plane AND legacy composer). | Probe `r5-ann-edge-probe.ts` / `r5-legacy-text-probe.ts`: before `/api/x` only; after `/api/x` + `/v2/x` in both planes; `@RequestMapping(value={"/a","/b"}, method={GET,POST})` unchanged. | **FIXED** `da66c026f` (new-plane) and `b444f4cf2` (legacy composer) |
| JAVA-W5-X-19 | P2 | import-path / JVM | **X-11 candidate list missed two real JVM layouts**: (a) a **test** source root importing a **main** class (`src/test/kotlin/.../MainTest.kt` → `com.acme.Service` declared in `src/main/java`) — Gradle/Maven put main on the test classpath, but the candidate list only searched sibling TEST roots, so the import resolved to nothing; (b) a **shared root** (`src/com/acme/...`, no language directory — the evidence pass's `jvmPackageOfDir` `src/` fallback layout) and a flat `java/com/acme` root — the candidate loop only emitted the source language's own extension, so `src/com/acme/Use.kt` importing `com.acme.Helper` (java) emitted no cross-language candidate. | Probe `r5-x11-gaps-probe.ts`: before test-root → only `src/test/*` candidates, shared root → `(no import-path fact)`; after test-root → `main/java` + `main/kotlin` + `main/scala` + `main/groovy` candidates, shared root → `src/com/acme/Helper.java/.scala/.groovy`. Gate arms added (test-root emits a main-root candidate; shared `src/com/acme` emits a cross-language candidate). | **FIXED** (this commit) |
| JAVA-W5-X-20 | P2 | legacy plane / Feign direction | **Legacy composer treated a `@FeignClient` / `@HttpExchange` interface as a route DEFINITION**: a Feign client method's `@GetMapping("/orders/{id}")` was emitted as a route the server serves, so a TS `fetch('/orders/5')` paired client↔client as if the Feign interface served it. The new plane emits `requests` (W4/X-16); the legacy composer had no equivalent. | Probe `r5-legacy-java-probe.ts`: before `http-contract route=/orders/{} handler=getOrder` with a TS fetch (wrong direction); after 0 definitions for the interface. | **FIXED** `b444f4cf2` |
| JAVA-W5-X-21 | P3 | legacy plane / routes | Legacy composer had no `@HttpExchange`/`@GetExchange` support and read only the first literal of an annotation array (`@GetMapping({"/api/a","/api/b"})` + TS fetch `/api/b` → 0 rows). | Probe `r5-legacy-text-probe.ts` / `r5-legacy-java-probe.ts`: before array `/a` only, exchange none; after both array literals, class-array prefixes cartesian, `@HttpExchange`/`@GetExchange` composed and the client interface treated as a request (not a define). | **FIXED** `b444f4cf2` |
| JAVA-W5-X-22 | P3 | retireSynthetic / dual-plane agreement | **X-11 dual-plane agreement verified**: with JVM `import-path` facts the legacy evidence pass still certifies the cross-family CALL row (`is_cross_language=1, bridge_mechanism=import-path`), the new plane emits file→file `import-path` links, and `deriveBridgeEdges` adds no duplicate legacy row (it never derived import-path). The two are different planes for different rows (call vs file hand-off), not a duplicate. | Probe `r5-x11-suppress-probe.ts`: evidence `{"import-path":1}`, new-plane link `import-path kotlin->java`, `deriveBridgeEdges` rows off=1 / on=1, `retiredDuplicates` all 0. | **Verified — no defect.** |
| JAVA-W5-X-23 | P3 | wave-4 re-audit | **Wave-4 coverage re-verified after the merge** — gRPC generated-stub route vs Go/Rust clients (java→go, java→rust links; protobuf→rust via `grpcKeyMatches`), JNA bare-key pair (`ffi getpid java->c`), Groovy/Scala topic keys (`message-contract orders java->groovy/scala`), `retireSynthetic` agreement (Spring/JNI/route shapes), all unchanged/green. | Probe `r5-wave4-coverage-probe.ts`. | **Verified — no defect.** |

---

## Commits

- `da66c026f` (lead) — JVM `.scala`/`.groovy` inference, `@FeignClient(value=…)` alias fix, annotation positional args (produces not a route), class array prefixes (X-15..X-18 new plane)
- `b444f4cf2` (lead) — legacy composer: array prefixes, `@HttpExchange` clients as requests not defines (X-16/X-18 legacy)
- `java wave 5: JVM test→main and shared-root import candidates; route/annotation gate arms` — this commit: X-19 + gate arms (`verify-bridge-langs` RouteShapes, `verify-bridge-contract` JVM import/inference arms)

## Shared-file needs (outside this lane's scope)

1. **`real-java-analyzer.ts` (core)** — `@FeignClient(value=…)` / `@HttpExchange` / class-array prefixes
   are bridge-fact scope only; if the analyzer's own `api_endpoint` rows use the same Spring text
   reader they inherit X-17/X-18 (the core lane owns the analyzer; W5-C-002 covers array routes).
2. **`parallel-indexer.ts`** — no change needed for the facts; JVM import facts are file→file and
   flow through the existing `storeResults` path.
3. **`docs/CROSS-LANGUAGE-BRIDGE-CONTRACT.md`** — the contract's `import-path` row says "the source
   file's own import row names the target FILE"; X-11/X-19 is the JVM spelling of that (dotted type
   import → target file under the source-root package rule). A doc sentence would make it explicit,
   not urgent.
