# Round-3 Java cross-language audit (wave 3) — 2026-12-28

**Reviewer:** `java-deep-xlang` · **Worktree:** `.agents/worktrees/java-wave3-2026-12-28` (`java-wave3-2026-12-28`)
**Base:** `main` at `31f76505f` (+ wave-3 commits `1d0d8dfa1`, `fe38eb8a8`).
**Scope:** the Java participation in the 0.3.0 two-plane bridge contract (`bridge-extract*.ts`,
`bridge-contract.ts`, `bridge-pairing.ts`), `retireSynthetic` default-ON survival of Java's legacy
relationship-plane bridges, and the round-2 P3 carry-overs (`JAVA-R2-X-015..019`, `JAVA-R2-L-008`).
**Editable scope:** `src/ast/bridge-extract*.ts`, `src/ast/bridge-contract.ts`,
`src/ast/bridge-pairing.ts`, `script/xl/verify-*.mts`, `validation/cross-language-fixtures/**`,
this report and `probes/r3-*.ts`. Reports needing `cross-language-bridges.ts` /
`cross-language-evidence.ts` / `parallel-indexer.ts` changes are marked **OPEN-proposed** and handed
to the lead.

**Verification (all after the last edit):**
- `npx tsc --noEmit -p tsconfig.json` → exit 0
- `bun run script/m14/run-fixtures.ts --lang java` → `{"java":{"pass":124,"fail":0}}`
- `npx tsx script/xl/verify-bridge-contract.mts` → **34/34** (was 33; added the Kotlin composed-route arm)
- `npx tsx script/xl/verify-bridge-langs.mts` → 54/54
- `npx tsx script/xl/verify-bridge-broker.mts` → **37/37** (was 36; RegisterNatives keyed by canonical ABI name)
- `npx tsx script/xl/verify-graph-bridges.mts` → **18/18** (was 17; added the Java Spring route ↔ TS fetch row)
- `npx tsx script/xl/verify-bridge-schema.mts` → 44 checks, 0 failed
- `npx tsx script/xl/verify-rvb1-3-bridges.mts` → 11/11 (after `npm run build`; the gate invokes `bin/bb`, which imports `dist/cli/index.js` — a clean worktree has no `dist/` until built)
- `npx tsx validation/cross-language-fixtures/routes/verify.mts` → 24/24
- `npx tsx script/tools/verify-regex-policy.ts` → **FAIL (pre-existing, out of scope)** 2 new regex uses in `src/brain/bridge-links.ts:162,191` (`/no such table/i`) — files this lane may not edit; reported below as X-011.

**Probes (all under `validation/java-lane/review-2026-12-28/probes/`):**
- `r3-jni-registernatives-probe.ts` — RegisterNatives table ↔ Java `native` pairing (positive + no-class negative).
- `r3-retire-java-probe.ts` — `retireSynthetic` ON vs OFF over every Java legacy bridge shape.
- `r3-newplane-shapes-probe.ts` — Java participation in the 0.3.0 extractors (JAX-RS, relative Spring path, Kotlin composition, Feign, gRPC, protobuf/OpenAPI schema, protoc banner).
- `r3-feign-probe.ts` — direction check for `@FeignClient`.
- `r3-kt-ast-probe.ts` / `r3-kt-ast-probe.ts` — Kotlin annotation AST + composed route dedupe.
- `r3-kt-ast-probe.ts` (Kotlin AST) also confirms the composed route is the only emitted route for the fixture.

---

## Findings

| ID | Sev | Area | Issue | Evidence | State |
|---|---|---|---|---|---|
| JAVA-W3-X-001 | P2 | abi-link / ffi | **RegisterNatives keyed by BARE Java method name while Java `native` facts are keyed by MANGLED ABI name** (`Java_pkg_Class_method`). Same JNI contract could not pair. | Probe `r3-jni-registernatives-probe.ts`: pre-fix C fact `abi-link/nativeFoo` vs Java fact `ffi/Java_com_example_orders_NativeMath_nativeFoo` → 0 links; the static `Java_…` export still paired. The pairing gate grouped `ffi`/`abi-link` by `mechanism|contractKey`, so even a shared ABI key could not cross the two mechanisms. | **FIXED** (`java wave 3: JNI pairs by canonical ABI name; Kotlin composed routes; FeignClient requests`) — broker emits the canonical `Java_<mangled class>_<mangled method>` key (class recovered from a `FindClass("com/example/Foo")` literal or a `Java_*` class export in the file; ambiguity → bare key with the witness saying so); `pairBridgeFacts` groups `ffi`+`abi-link` under one `abi|<key>` group and admits mixed-mechanism bind pairs. Probe: `compute -> Java_com_example_orders_NativeMath_nativeFoo`, 1:1. Broker gate updated honestly (37/37). |
| JAVA-W3-X-002 | P2 | new-plane / Kotlin JVM family | **Kotlin composite Spring routes never composed**: `extractDecoratorRoutes` saw only the method mapping and emitted `GET /users/{}` for a controller mounted at `/api`; a TS fetch of `/api/users/5` never linked (and a fetch of the bare `/users/5` would have false-linked). | Probe `r3-newplane-shapes-probe.ts`: pre-fix Kotlin facts `GET /users/{}` only; after fix `GET /api/users/{}` only. Java's `extractJavaFacts` already composed. Gate arm in `verify-bridge-contract.mts` now asserts the composed route key. | **FIXED** — `extractKotlinComposedRoutes` composes class `@RequestMapping` + method mapping; `extractDecoratorRoutes` skips a controller whose class declares a `@RequestMapping` prefix (no unprefixed duplicate). |
| JAVA-W3-X-003 | P2 | new-plane / Java HTTP direction | **`@FeignClient` interface emitted as a route `defines`**: a Feign client (an HTTP CLIENT) was keyed as a server route, so it paired with a browser `fetch` of the same path as a client↔client link with the wrong direction (`java` define ↔ `typescript` request). | Probe `r3-feign-probe.ts`: pre-fix `java facts: http-contract/defines/GET /api/orders/{}` → linked to TS fetch; after fix `requests`, links `[]`. | **FIXED** — `extractJavaFacts` reads the enclosing `@FeignClient` / `@HttpExchange` annotation and emits `role: "requests"` (caller → route) instead of `defines`. |
| JAVA-W3-X-004 | P2 | retireSynthetic / duplication | **`retireSynthetic` ON does not suppress a legacy http-contract row whose new-plane counterpart links through a pattern route**: the suppression group is `mechanism|exact contractKey` for http-contract, while a pattern `defines` (`GET /api/users/{}`) and a concrete `requests` (`GET /api/users/5`) are different keys — so the new plane links them (pattern matching) but suppression issues a map key from the exact same contract key and checks `http-contract|files`. Result: the legacy row is NOT noted as retired, so a legacy row survives ALONGSIDE the new-plane link (duplicate row / double count). | Probe `r3-retire-java-probe.ts`: Spring Java route + TS fetch → new-plane link exists, `retired: 0`, `surviving rows: [http-contract:1]`, `duplicate: true`. JNI / Kafka / RestTemplate shapes suppress correctly. | **OPEN-proposed** — `cross-language-bridges.ts::deriveBridgeEdges` (lead-owned): for `http-contract` group by mechanism only (as `pairBridgeFacts` does) or test each legacy row against the new-plane link list using `routeKeyMatches`. |
| JAVA-W3-X-005 | P3 | graph/impact traversal | Graph/impact bridge plane had no Java fixture row. | `verify-graph-bridges.mts` only seeded dart↔kotlin. | **FIXED** — added a Java Spring route ↔ TypeScript fetch row (http-contract, `GET /api/orders/{}`) traversed from the Java handler; gate 18/18. |
| JAVA-W3-X-006 | P2 | new-plane / Java shapes | **Java gRPC is not represented in the new plane**: a protobuf `service` gives `schema-contract` facts (`Greeter.SayHello`), but a Java gRPC stub call (`GreeterGrpc.newBlockingStub(...).sayHello(...)`) and a Java gRPC service impl (`extends GreeterGrpc.GreeterImplBase`) emit NO fact — the schema side has no consumer/implementer key to join. | Probe `r3-newplane-shapes-probe.ts`: gRPC stub call and service impl both `(no facts)`; protobuf service emits `schema-contract/defines/Greeter.SayHello`. | **OPEN-proposed** (new extractor work): add a Java gRPC arm reading `XxxGrpc.newBlockingStub` / `XxxGrpc.XxxImplBase` AST nodes into `schema-contract`/`ffi`-class facts keyed on the `service.rpc` key. Not in this round's scope (would need a new fact shape and a gate arm). |
| JAVA-W3-X-007 | P2 | retireSynthetic survival review | **Retirement does not silently drop Java legacy links.** Measured per Java shape with `retireSynthetic` OFF vs ON: Spring route + TS fetch → legacy row survives (duplicate, see X-004); JNI native + export → legacy row retired (new plane links it, verified); RestTemplate client → Kotlin controller → new plane links it (after X-002/X-003 fixes) and legacy row is 0; Kafka message-contract → new plane links it; JVM dotted import → neither legacy `deriveBridgeEdges` nor new plane handles it (the mechanism lives in the separate evidence pass `import-path`, not in `deriveBridgeEdges`), so nothing is dropped by retirement. | Probe `r3-retire-java-probe.ts` outputs above. | **Verified — no gap.** The one leftover is the X-004 duplicate, not a drop. |
| JAVA-W3-X-008 | P3 | carry-over P3s | **`allowedPairs` is still computed and unused** in `applyP02BindingGates` (`parallel-indexer.ts:5621`; `p02AllowedPairSqlList` at `:4444`) — the gate decides on `bridge_mechanism IS NULL`, not on pairs. Dead variable + comment still says the pair list is consulted. | `grep -n "allowedPairs" src/ast/parallel-indexer.ts` → only the binding; round-2 X-019 was not actioned in main. | **OPEN-proposed** (lead-owned `parallel-indexer.ts`): delete `const allowedPairs` / `p02AllowedPairSqlList` or keep exported for audit scripts and fix the gate comment. |
| JAVA-W3-X-009 | P3 | carry-over P3s | **Already fixed in main during the XL rewrite** (no action needed): duplicate http request sites deduped (`cross-language-bridges.ts:2866-2868`), JAX-RS host set scoped (`JAXRS_HOSTS` `:2927`), protobuf `.java` convention gated by the protoc banner (`requireBanner` `:649`), derived-vs-analyzer route composition aligned. | code read at base `31f76505f`. | **CLOSED — verified in main.** |
| JAVA-W3-X-010 | P2 | perf / bounded path | **`JAVA-R2-L-008`: bounded path now scopes the relationship pass (`touchedFileIds` in `applyCrossLanguageEvidence`) but `deriveBridgeEdges` still scans whole-project file text** for Java/Kotlin/Scala Spring routes (`readFileSync` per JVM file) and every Java file head for the protoc banner (4096 B) on each pass; the `scoped` flag only narrows row withdrawal, not the file scans. | `cross-language-bridges.ts`: `deriveBridgeEdges(rawDb, projectId, scoped, opts)` has no touched list; `fileTextOf` cache + banner head read (`:593-628` in the pre-base; current scan start ~`:825-880`/`:830-900`). Measured cost from the round-2 report: 16.2 ms/file on the 300-file sample (within noise); no regression measured here without a store. | **OPEN-proposed** — thread `touchedFileIds` into `deriveBridgeEdges` and skip file reads/banner heads for files outside scope (the per-file caches make this a filter). Signature change is in the shared `cross-language-bridges.ts` (lead-owned). |
| JAVA-W3-X-011 | P3 | regex policy | **`verify-regex-policy.ts` is RED on the base**: 2 new regex uses in `src/brain/bridge-links.ts:162,191` (`/no such table/i`). Not introduced by this lane; `bridge-links.ts` is outside this lane's write scope. | `npx tsx script/tools/verify-regex-policy.ts` output. | **OPEN-proposed** (lead-owned `src/brain/bridge-links.ts`): replace `/no such table/i.test(message)` with an `indexOf("no such table") >= 0` check. |
| JAVA-W3-X-012 | P3 | new-plane / Java shapes | Java shapes verified PRESENT in the new plane: JAX-RS composed route (`GET /root/users/{}`), Spring relative path (`GET /api/health`), `@RequestMapping(value=…, method=…)`, protoc Java banner → `.proto` (`generated-code`), protobuf `service`/`message`, OpenAPI YAML path, protobuf `.java` convention with `requireBanner`. No duplication/divergence found with `extractJvm`/schema/broker lanes (Java has no `extractJvm` arm and is only in `bridge-extract.ts`; broker's Java message contracts come from `extractMessageContracts`, not duplicated). | Probe `r3-newplane-shapes-probe.ts` output. | **Verified — no defect.** |

---

## Summary

- **Counts:** P2 = 6 (X-001, X-002, X-003, X-004, X-006, X-010) · P3 = 5 (X-005, X-008, X-011, X-012; X-007 is a verification, X-009 closed).
- **Fixed in this lane:** X-001 (JNI RegisterNatives canonical ABI key + ffi/abi-link pairing), X-002 (Kotlin composed Spring routes + dedupe), X-003 (`@FeignClient` direction), X-005 (Java graph-bridge fixture).
- **Handed to the lead (shared files):**
  1. **X-004** — `cross-language-bridges.ts::deriveBridgeEdges` suppression group for `http-contract` must be mechanism-level (or use `routeKeyMatches`) so a legacy row is not duplicated beside the new-plane link.
  2. **X-010** — thread `touchedFileIds` into `deriveBridgeEdges` to narrow the Java file-text/banner reads on the bounded `--changed` path (JAVA-R2-L-008).
  3. **X-008** — remove the unused `allowedPairs` binding and stale comment in `parallel-indexer.ts:5621`.
  4. **X-011** — the two `/no such table/i` regexes in `src/brain/bridge-links.ts:162,191` fail the regex-policy gate.
- **Deliberately open:** X-006 (Java gRPC new-plane extraction is new extractor work, not a regression).

## Commits

- `java wave 3: bridge JNI pairs by canonical ABI name, Kotlin Spring route composition, FeignClient client direction, Java graph-bridge row` — hash in `git log` of this worktree (recorded in the completion report).
- Probes: `validation/java-lane/review-2026-12-28/probes/r3-*.ts` (committed with the same message).
