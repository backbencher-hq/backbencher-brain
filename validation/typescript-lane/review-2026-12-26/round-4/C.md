# Round 4 — Lane C: cross-language bridge contract audit (ts-review-c)

Worktree: `.agents/worktrees/typescript-round4` (branch `typescript-round4-2026-12-28`, main @ `2bd3b8eeb`).
Write scope: `src/ast/bridge-*.ts`, `src/ast/cross-language-bridges.ts`,
`src/ast/cross-language-evidence.ts`, `src/lsp/bridge_facts.ts`, `src/cli/bridges.ts`,
`src/intelligence/contracts.ts`, `src/intelligence/graph/graph-engine.ts`,
`src/lsp/impact.ts`, `script/xl/*`, `validation/cross-language-fixtures/**`,
`validation/typescript-lane/review-2026-12-26/round-4/C.md`, `scratch/xl4-*.ts`.

## Baseline (main @ 2bd3b8eeb, measured at start of this audit)

| gate | baseline |
|---|---|
| `script/xl/verify-bridge-contract.mts` | 33/33 |
| `script/xl/verify-bridge-langs.mts` | 54/54 |
| `script/xl/verify-bridge-schema.mts` | 80 checks, 0 failed |
| `script/xl/verify-bridge-broker.mts` | 36/36 |
| `script/xl/verify-graph-bridges.mts` | 17/17 |
| `script/xl/verify-bridge-flow.mts` | 45/45 |
| `script/xl/verify-cli-bridges.mts` | 19 checks |
| `validation/cross-language-fixtures/routes/verify.mts` | 24/24 |
| `script/xl/verify-rvb1-3-bridges.mts` | 11/11 |
| `validation/tools/bb_cross_language/verify-bridge-plane.ts` | 10/10 |
| `npx tsc --noEmit` | clean |
| `bun run script/m14/run-fixtures.ts --lang typescript` | 147/0 |

## Findings and fixes

### TS-C4-001 — TS↔GraphQL consumer facts missing (severity: high; fixes the round-3 open item)

**Evidence before.** `gql\`query GetUser { user(id: 1) { id } }\`` in a `.ts` file produced
`extractBridgeFacts(...) === []`. `pairBridgeFacts` treated `schema-contract` as a
self-pair mechanism ( `bridge-contract.ts` grouped it with `subprocess/import-path/
include-chain/generated-code`), so even a consumer `requests` fact could never join the
SDL `defines` fact `Query.user`. Net result: a TS project consuming a `.graphql` schema
linked to nothing.

**Fix.** `src/ast/bridge-extract-schema.ts` gains a GraphQL consumer arm
(`extractGraphQlConsumerFacts`): a structural document scanner reads root fields of
`query`/`mutation`/`subscription` operations and shorthand `{ ... }` (Query) from the
literal of `gql`/`graphql` tagged templates or `graphql(...)` calls; aliases record the
FIELD (not the alias), nested selection sets, arguments, directives and `#` comments are
skipped; only packages in `GRAPHQL_TAG_PACKAGES` (Apollo, urql, graphql-request,
graphql-tag, …) or bare `gql`/`graphql` qualify as tags, so a comment, a plain string or
an unknown tag yields nothing. `src/ast/bridge-contract.ts` makes `schema-contract` a
define×request join by exact contract key and adds `schema-contract` equality in the
match block. Gate: `verify-bridge-schema` grows 80 → 94 checks (then 97 with TS-C4-007).
Fixture: `bridge-contract/schema/schema.graphql` + `web/gql_api.ts`; flow gate asserts
the `graphql ↔ typescript` `schema-contract` link (46/46).

**Commit.** `b0097febf` (GraphQL consumer + schema-contract join + SvelteKit route;
fixture in `678f6d160`).

### TS-C4-002 — Next.js/SvelteKit/Vue SFC framework route coverage (severity: medium)

**Evidence before.** Next.js app-router `route.ts` exported handlers only fired for
`function_declaration`; `export const POST = async ...` produced nothing. SvelteKit
`src/routes/**/+server.ts` (the exact SvelteKit analog of Next `route.ts`) produced
nothing. Routes fixture was 24/24 (no framework file-convention cases).

**Fix.** `src/ast/bridge-extract.ts` file-convention pass now covers both Next.js
`app/**/route.ts` and SvelteKit `src/routes/**/+server.ts`, composing the path from the
directory (`[id]` → `{}`, `[...rest]` → `{*}`, route groups dropped), and requires the
handler to be EXPORTED (`export function GET`, `export const POST = ...` or a function
expression) so an internal unexported helper named GET is not a route. This also fixes
the Next.js `export const HANDLER` miss. `bridge-contract` gains two checks (35→38 with
TS-C4-006). Routes fixture grows to **26/26** (Next.js + SvelteKit via Python client),
then **27/27** with a Vue SFC route file `UserPage.vue` whose `<script setup>` fetch
links to the Flask route (embedded SFC extraction exercised through the fixture).

**Commit.** `b0097febf` (Next/SvelteKit + gate), `a66f9ccf2` (Vue SFC route fixture).

### TS-C4-003 — KafkaJS `consumer.subscribe({ topic })` produced no defines fact (severity: medium)

**Evidence before.** `consumer.subscribe({ topic: "orders" })` yielded `[]`; the TS
`subscribe` arm only accepted a first direct string argument, so a KafkaJS consumer
never emitted `message-contract` `defines` and a TS producer/consumer pair could never
link.

**Fix.** `src/ast/bridge-extract-broker.ts` TS arm reads `{ topic }` and `{ topics: [...] }`
from the object argument (before the Redis string form). Gate: broker 40/40
(`TS-C4-004` checks + KafkaJS subscribe checks).

**Commit.** `678f6d160` (fix), `3594268af` (gate checks).

### TS-C4-004 — over-broad TS `send(literal)` fabricated message topics (severity: medium)

**Evidence before.** In element-plus / vue-core real code, `res.send('<html>')` and
`res.send('hello world')` emitted `message-contract requests` facts with the body string
as the topic; `socket.send('ping')` and `client.send('GET /x')` did too. 315
`message-contract requests` facts in em-against element-plus — all `emitter.emit(...)`
events, none paired.

**Fix.** `send(literal)` now requires a producer/kafka/kafkajs receiver; the KafkaJS
`{ topic }` object shape still pairs any receiver. Gate 40/40 pins `res.send`,
`socket.send`, `client.send` → no message fact and `producer.send('orders')` still
requests.

**Commit.** `6d0b0c1e7` (fix), `3594268af` (gate).

### TS-C4-005 — plain C functions falsely claimed as FFI boundaries (severity: high)

**Evidence before.** `extractCFunctions` emitted an `ffi`/`binds` fact for EVERY
`function_definition` in a `.c`/`.cpp` file, including `static` helpers and `main()`:
`int helper`, `static int internal_fn`, `int main` all became ABI facts keyed on their
names, so a C# `DllImport("x") helper` or a TS `.node` require could pair with an
unrelated static C function of the same name.

**Fix.** A C/C++ function is a boundary only when it is not `static`, not `main`, and
not internal (`extern "C"` exports remain covered by the `linkage_specification` arm;
`__declspec(dllexport)` / `visibility("default")` remain explicit). Probe after fix:
`static internal_fn` and `main` produce nothing, `helper` still does.

**Commit.** `d63571dfe`.

### TS-C4-006 — self-pair `import-path` links to files the project does not contain (severity: high)

**Evidence before.** On the fresh element-plus store, 18 of 20 `import-path`
`brain_bridge_link` rows pointed at non-project targets: `dayjs/plugin/localeData.js`,
`*.d.ts`, `**/*.md/*.ts` — external package specifiers and unresolved globs in
`eslint.config.js` / `vite.config.mts`. `pairBridgeFacts` self-paired without checking
the target file exists.

**Fix.** `pairBridgeFacts(facts, { knownFiles })` requires a self-pair's target to be in
the project's `brain_file` census (relative targets resolved against the importer's
directory); `pairStoredBridgeFacts` passes the census. Re-measured: element-plus links
18 → **2** (both real: `skeleton-item.vue → skeleton-item.ts`, `skeleton.vue →
skeleton.ts`); vue-core 8 → **1** (real `vitest.config.ts → scripts/aliases.js`). Gate:
bridge-contract 38/38.

**Commit.** `1b12e651f`.

### TS-C4-007 — OpenAPI `schema-contract` route define never paired its consumer (severity: medium)

**Evidence before.** An `openapi.json` `GET /api/users/{id}` emitted
`schema-contract`/`defines` `GET /api/users/{}`; a TS `fetch(\`/api/users/${id}\`)`
emitted `http-contract`/`requests` on the same key; `pairBridgeFacts` returned `[]`
(mechanism-grouped loop never compares across mechanisms).

**Fix.** `pairBridgeFacts` joins `schema-contract` route defines × `http-contract`
requests with the same `routeKeyMatches` predicate (path patterns included) and emits
the link under `schema-contract`. Gate: schema 97 checks, 0 failed (3 new OpenAPI
pair checks, including the negative GET-vs-POST).

**Commit.** `05fe60426` (TS-C4-007).

## Retirement default (task item 1) — PASS

Probe `scratch/xl4-retire.ts` indexes the `bridge-contract` fixture plus a legacy-only
pair (a spawn whose script literal is split so the AST extractor sees no script path),
runs `applyCrossLanguageEvidence` once at default (retire ON) and once with
`BB_XL_RETIRE_SYNTHETIC=0`, and compares the legacy `brain_relationship` bridge rows
with the new-plane `brain_bridge_link` pairs.

- default: legacy bridge rows **0**; `retiredDuplicates` = `{generated-code:1, subprocess:5, ffi:2, http-contract:3}` (11 suppressed rows); new-plane links **26**.
- opt-out: legacy rows **11** (10 distinct mechanism+file pairs; two symbols spawn the same script), `retiredDuplicates` all 0; new-plane links the same 26.
- **legacy-only pairs lost: 0** — every legacy pair (mechanism + file pair) produced under `BB_XL_RETIRE_SYNTHETIC=0` is either still present in the default run or covered by a `brain_bridge_link` row.
- Suppression is per mechanism + pair: `ffi` legacy row `native/addon.c ↔ native/addon.ts` is suppressed only because the new plane links the same two files (the link is the `.node` require → `addon.c` pair); `ffi` target/`http-contract` pairs not linked by the new plane would keep their legacy row by the `addBridge` guard.

So the retirement default suppresses exactly the pairs the two-plane model already links
and loses none.

**TS-C4-008 (low) — retired rows reported as extractor absence.** `scratch/xl4-reasons.ts`
on the fixture with retirement ON: the outcome was all-zero `counts` with
`unavailableReasons` saying "the evidence exists but names no counterpart in a different
family", while `retiredDuplicates` showed 10 suppressed rows on the plain fixture (11 with a
legacy-only probe pair) — the zero was caused by the retirement gate, not by an empty
counterpart population. Fix: the reason now appends
"`N legacy row(s) suppressed because the two-plane model already links the same
mechanism + file pair (BB_XL_RETIRE_SYNTHETIC=0 opts out)`". Also corrected the
`newPlaneLinks` doc (it reads facts, not links — it runs before link pairing on a fresh
index) and the stale `BB_XL_RETIRE_SYNTHETIC=1` phrasing. Commit `93e088170`.

## False-claim audit (task item 2) — summary

| lane | negative probe result |
|---|---|
| langs: Go/Swift/ObjC/Julia/PHP/Ruby/Lua/Zig/Nim/Groovy/Scala/C/C++/C# | comment/string negative snippets produce [] in every gate case (54/54) |
| schema: OpenAPI/JSON Schema/GraphQL SDL/protobuf | plain JSON with `paths`/`properties`, non-local `$ref`, string banner — no fact (97 checks); consumer comment/string/unknown tag — no fact |
| broker: message-contract/abi-link | comment/string negatives 40/40; new: `res.send`/`socket.send`/`client.send` no fact; C `static`/`main` no ffi |
| SFC/HTML embedded | Vue `UserPage.vue` emits request facts with host-file lines (blob 27/27) |
| dedupe | entry-point dedupe on fact identity; gate fixes prove single emission per site |
| candidate certainty | candidate never pairs (contract gate, both join and self-pair paths) |
| same-family | no link joins the same family (contract/flow/fixture gates all green) |

Over-broad patterns found and fixed: TS `send(literal)` (TS-C4-004), C plain function
FFI (TS-C4-005), self-pair target existence (TS-C4-006). Remaining declared breadth:
`emit`/`on` are admitted as `message-contract` ("emitter event" in the contract's
message description) and do not pair in vue-core/element-plus (0 links); this is a
truthful fact-under-contract, not a false pair — see Open items.

## TS↔Java/Kotlin/Go/C#/Dart/Swift package/import bridge (task item 4) — DECISION

**Declared not-in-contract.** The bridge contract's file/file mechanisms are
`import-path`/`include-chain` (same-family ordinary resolution), and cross-family links
require a contract key. A TS `import { UsersApi } from "@company/users-client"` is a
module specifier, not a contract the Java/Go/C# service publishes: there is no shared
key (no ABI name, route path, topic or schema field), and a generated-client package
name is not derivable without a codegen manifest. Wiring a consumer→producer join on
package names alone would be `name-resolution` in disguise — the exact thing the
two-plane model forbids. TS↔Java/Kotlin/Go/C#/Dart/Swift therefore stays covered by
`http-contract` (routes/requests), plus `ffi`/`abi-link` where the native side declares
the boundary and `generated-code` where a banner names the schema. No invented edges.
Recorded here as the written decision; no code.

## Graph/impact bridge traversal (task item 7) — TRUTH CHECK

- default `graphTraversal`: `bridgesIncluded=false`, `bridgeEdgesExcluded.notSearched=true`,
  `edgesByType` has no `bridge` key (17/17).
- `includeBridges: true`: bridge edges carry mechanism, contractKey, cardinality,
  endpoint side and both endpoints; `summary.bridgeEdges` / `edgesByType.bridge` count
  links (de-duplicated across direction lists); a link whose define fact is a route
  (fromName = route path) matches only the handler side by file, never by a symbol whose
  name happens to be the path — `bridgeSideMatch` checks define.fromName then
  define.fromFile then the request side.
- impact: `bridgeDependents` separated from `impact`, declaration `{included, storeReadable,
  candidates}`, default reports not included.
- the fresh store run (below) exercises the real path end to end.

## Fresh store (task items 6 & 8) — DONE

Indexed `vue-core` (636 files) and `element-plus` (2,583 files) from
`/home/ishaq2321/bb_tests/repositories` through the real CLI into a worktree-local
`BB_DATA_DIR` (`.ts-xl4-store`, never vscode), with the fixes above in the code.
Both projects indexed cleanly; then `pairStoredBridgeFacts` was re-run after TS-C4-006
(the initial full index was written before the census fix, so the repair pass demonstrates
the corrected pairing on the same facts).

### Per-pair matrix (TS↔X) — mechanisms that fired in these two TS/Vue projects

| TS ↔ X | mechanism | vue-core facts (links) | element-plus facts (links) | truth check |
|---|---|---|---|---|
| TS ↔ JS/TSX/Vue | `import-path` | 1 link (`vitest.config.ts → scripts/aliases.js`) | 2 links (`skeleton-item.vue → skeleton-item.ts`, `skeleton.vue → skeleton.ts`) | each target exists; same-family (ts↔tsx) excluded by family collapse |
| TS ↔ HTML/CSS/SCSS/JSON | — | html 1 (no fact), css/scss 0 | html/scss ~50 each (no bridge fact) | cluster report names them `missingLanguages`; no false link |
| TS ↔ Python | `http-contract` | 3 requests facts (GitHub API/absolute URLs); 0 links | 4 requests facts (docs fetches); 0 links | no project route defines those paths; no link |
| TS ↔ GraphQL/OpenAPI | `schema-contract` | 0 (no schema file) | 0 | fixture gates cover both arms (TS-C4-001/007) |
| TS ↔ message broker | `message-contract` | 88 facts (73 requests/15 defines; emitter events), 0 links | 315 facts (all emitter events), 0 links | no cross-language topic; emitter facts stay under the contract's "event name" wording |
| TS ↔ C/C++ | `ffi` | 0 | 0 | no `.node` addon |
| TS ↔ Java/Kotlin/Go/C#/Dart/Swift | — | 0 | 0 | no such languages present; package/import bridge declared not-in-contract (above) |

Before TS-C4-006 the same stores held 20 (`element-plus`) and 8 (`vue-core`) `import-path`
links, all but a handful pointing at files the project does not contain (external package
specifiers/globs). After the census filter: 2 and 1, all real (element-plus 18 of 20 were
non-project; vue-core 7 of 8).

`bb bridges /home/ishaq2321/bb_tests/repositories/element-plus --json` on the fresh store:
`available: true`, facts `{import-path:2418, message-contract:315, http-contract:4}`,
links `{import-path:2}` (1:1 ×2), active clusters `nextjs-fullstack`, `node-tooling`
with `missingLanguages` naming html/css/scss/json (no facts) and `languagesWithoutFacts`
listing the non-emitting present languages — absence is named, not zeroed.

### Gates after all fixes (fresh code, all green)

| gate | result |
|---|---|
| `verify-bridge-contract` | 38/38 (was 33/33) |
| `verify-bridge-langs` | 54/54 |
| `verify-bridge-schema` | 97 checks, 0 failed (was 80) |
| `verify-bridge-broker` | 40/40 (was 36) |
| `verify-graph-bridges` | 17/17 |
| `verify-bridge-flow` | 46/46 (was 45) |
| `verify-cli-bridges` | 19 checks |
| `verify-rvb1-3-bridges` | 11/11 |
| `route` fixture | 27/27 (was 24/24) |
| `bridges` fixture default | 12/12 |
| `bridges` fixture `BB_XL_RETIRE_SYNTHETIC=0` | 23/23 |
| `validation/tools/bb_cross_language/verify-bridge-plane.ts` | 10/10 |
| `npx tsc --noEmit` | clean |
| `bun run script/m14/run-fixtures.ts --lang typescript` | 147/0 |

## Remaining / open items

- **Retirement naming**: `newPlaneLinks` doc says "links", implementation counts facts; rename or document. Low.
- **Package/import bridge**: declared not-in-contract (above).
- **Ts emitter/on**: stay as message-contract facts per the contract description; 0
  links in the two reference stores (no cross-language pair). Revisit only if a project
  pairs emitter events across families.
- **Go `//export` name**: pair gRPC `Invoke` emits `http-contract` requests not
  `schema-contract` proto pairs (the proto rpc key is `Service.Rpc`, gRPC path is
  `/pkg.Service/Rpc`); not linked — open, low priority.
