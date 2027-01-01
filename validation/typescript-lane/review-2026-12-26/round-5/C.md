# Round 5 — Lane C: cross-language bridge truth audit (ts-review-c)

Worktree `.agents/worktrees/typescript-round5` (branch `typescript-round5-2026-12-29`, main @ `1e6b6b4ed`
+ lead baseline commits). Write scope: `src/ast/bridge-*.ts`, `src/ast/cross-language-bridges.ts`,
`src/ast/cross-language-evidence.ts`, `src/lsp/bridge_facts.ts`, `src/cli/bridges.ts`,
`src/intelligence/contracts.ts`, `src/intelligence/graph/graph-engine.ts`, `src/lsp/impact.ts`,
`script/xl/*`, `validation/cross-language-fixtures/**`, `round-5/C.md`, `scratch xl5-*.ts`.

## Baseline (lead, `round-5/LEAD-BASELINE.md`, `.ts-store-r5`)

Facts 3,270: import-path 2,951, message-contract 315 (all Vue/TS `emit`), http-contract 4.
Links 458, all import-path: typescript→vue 338, tsx→vue 112, typescript→scss 5, vue→typescript 2,
typescript→css 1. Cross-language rows 968. No ffi/subprocess/generated-code/schema-contract.
Gates at start: contract 45/45, langs 62/62, schema 104/0, broker 43/43, graph 18/18, flow 46/46, cli 19.

## Decision 1 — in-process Vue/TS `emitter.emit('<event>')` is NOT a message-contract (TS-C5-001, high)

**Verdict: restrict** the TS/JS `emit`/`on`/`once`/`addListener` arm to broker/event-bus receivers
(segment-boundary: producer, kafka, kafkajs, broker, bus, eventBus, redis, queue, nats, amqp, rabbit,
sqs, sns, channel, pubsub, stream, consumer, ... — or a variable bound to a broker constructor in the
same file), exactly the rule the Python arm gained in PY-R4-XL01 and the TS `send()` arm gained in
TS-C4-004. The contract says message-contract is "a message topic / queue / event bus name shared
across services"; a Vue component's `emit('click')` / `instance.emit('focus')` / `ctx.emit('select')`
is an in-process component event, not a channel shared across a service boundary.

**Evidence before.** On the round-5 element-plus store all 315 message-contract facts were
`emitter.emit(event)` from Vue/TS component code (`click` 11, `close` 14, `focus` 5, `select`, `pick`,
`scroll`, `visible-change`, ...; 95 files). They paired with nothing on element-plus, but a backend
Kafka topic named `click`/`focus` in the same project would have paired with a Vue component event —
the exact false cross-language claim the plane exists to prevent.

**Fix.** `src/ast/bridge-extract-broker.ts`: `TS_BROKER_SEGMENT`, `TS_BROKER_CTOR`,
`tsBrokerVars(root)`; `isBrokerReceiver(node)` requires a member-call receiver whose dotted chain
contains a broker segment (or a variable assigned from a broker constructor); a call-expression
receiver (`kafka.producer().send`) is refused (the call shape carries no binding). All TS method arms
are receiver-guarded (`sendToQueue`, `consume`, `publish`, `subscribe`/`psubscribe`, `emit`,
`on`/`once`/`addListener`); the KafkaJS `{topic}` / `{topics}` shapes and SQS/SNS property shapes stay.
`isProducerReceiver` (round-4 `send()` guard) kept as the narrower guard for the bare `send(literal)`
form.

**Evidence after.** Re-extracting the 95 store files through the real engine path with the fix:
message-contract facts **315 → 0**. Positive shapes still emit: `eventBus.emit/on`,
`bus.emit/on`, `kafka.producer()` variable, `new EventBus()` variable, `producer.send({topic})`,
`producer.send('orders')`, `sendToQueue/consume`, `redis.publish/subscribe`, SQS/SNS.
Gate: `verify-bridge-broker` 46/46 (was 43) with new negatives (Vue `defineEmits` `emit('click')`,
`instance.emit('focus')`, `ctx.emit`, `tree.ctx.emit`, `table?.emit`, `emit?.()`, `events.emit`) and
positives (broker-bound event vars).

**Commit. `316e3105c`.**

## TS-C5-002 (high) — extensionless import targets produced no link

**Evidence before.** `pairBridgeFacts` self-paired an `import-path` fact only when `to.file` was an
exact census path or a relative path that normalised to one. A Vue SFC importing a TS composable as
`./constants` (no extension) or `./affix` matched nothing: measured on element-plus, only **2 of 597**
vue→typescript imports linked, while **2,221 of 2,951** import-path facts are extensionless. The
ts→vue side linked because those imports wrote `./Comp.vue` explicitly (338 + 112 = 450).

**Fix.** `src/ast/bridge-contract.ts`: `resolveTargetPath` resolves a self-pair target through the
ordinary TS/Vite order — exact, then `.ts/.tsx/.mts/.cts/.js/.jsx/.mjs/.cjs/.d.ts/.vue/.svelte/.json/
.scss/.css/.sass/.less/.py/.go/...`, then directory `index.*`, then ESM `.js → .ts/.tsx/.vue/.d.ts`;
first existing candidate wins; the RESOLVED target decides the target language and the contract key.
`targetExists` requires the resolved target to be in the census (TS-C4-006 kept).

**Evidence after (same facts, re-paired on a work copy of the round-5 store).**
import-path links **458 → 909**: vue→typescript **2 → 453**, plus typescript→json 1 and vue→json 1
(TS-C5-006). Same-family targets (ts→ts) are still excluded; a missing candidate still produces no
link. Gate: `verify-bridge-contract` 63/63 (5 new checks: extensionless Vue→TS link, ambiguous stem
resolves `.ts` before `.vue`, directory index, missing candidate no link, cross-family only).

## TS-C5-003 (medium) — graph/impact self-pair edges named the IMPORTER as their own counterpart

**Evidence before.** A self-pair link (`import-path`/`subprocess`/`generated-code`/`include-chain`)
has ONE fact for both sides (`define_fact_id == request_fact_id`). `graphTraversal(includeBridges)`
resolved the "other" endpoint from `otherFact.from_name`, which for a self-pair is the SAME fact's
importer path — so the bridge edge pointed from the importer to a synthetic node named with the
importer's absolute file path ("counterpart = itself"); it never named the imported target.
`computeImpact` then reported `symbol.name = <importer absolute path>`.

**Fix.**
- `src/intelligence/graph/graph-engine.ts`: for a self-pair the other endpoint resolves from the
  fact's `to_kind`/`to_name`/`to_file` (the target file's highest-gravity symbol, else a file-level
  external node); `counterpartName`/`counterpartFile` name the target; the matched side still comes
  from `bridgeSideMatch` on `from_name`/`from_file`.
- `src/lsp/impact.ts`: a fact matched by file (`matchedOn: "from_file"`) has `fromName` = a path —
  `symbol.name` is the matched node; `counterpart` is the target file.

**Evidence after (tiny Vue fixture store + gate).** The bridge edge's target node is
`web/Widget.vue:widget` (was a synthetic node named `.../web/useWidget.ts`), `counterpartName =
"web/Widget.vue"`, `symbol.name = "useWidget"` (was the absolute path), `counterpart.file =
"web/Widget.vue"`. Gate: `verify-graph-bridges` 21/21 (3 new checks: target node/counterpart names
the target file, outgoing edge target is not the importer's file, impact symbol/counterpart).

## TS-C5-005 (medium) — refused file-level rows kept a bridge mechanism (columns disagreed)

**Evidence before.** The evidence clearing passes only touched rows joined to a TARGET symbol, so a
FILE-LEVEL row (`source_symbol_id IS NULL`, e.g. `imports`/`exports`) that the P02 non-code-target
gate refused kept `bridge_mechanism = 'import-path'` while `is_cross_language = 0`. Measured on the
round-5 element-plus store: **32 rows** (28 import-path, 4 include-chain), all
`bindingPolicy: refused-non-code-target-language`. The two columns then said "bridge" and "not a
bridge" in the same row.

**Fix.** `src/ast/cross-language-evidence.ts`: after the existing clearing passes, normalise
`COALESCE(is_cross_language,0)=0 AND bridge_mechanism IS NOT NULL → bridge_mechanism = NULL`
(full and scoped arms; scoped matches the touched source/target files), count folded into
`out.cleared`. On the tiny Vue fixture the row clears (`cleared: 1`, zero mechanism-set rows remain).
Gates: contract 64/64 and flow 47/47 assert the invariant across the whole fixture store.

## TS-C5-006 (low) — JSON/YAML import targets inferred no language, so they never linked

`inferLanguageFromFile` mapped no `json`/`yaml`/`yml`, so a real data-file import
(`scripts/gen-version.ts` → `../packages/element-plus/package.json`,
`icons.vue` → `./icons-categories.json`) resolved to an existing file whose target language was ""
and the self-pair never formed. Added `json`/`yaml`/`yml`; both links form (audit above). Contract
gate 66/66 (2 new checks).

## TS-C5-007 (low) — gRPC/GraphQL/OpenAPI/protobuf/Kafka verification

- **gRPC (round-4C open item): already implemented, now pinned.** A protobuf `rpc` emits BOTH the
  `schema-contract` define (`Service.Rpc`) and an `http-contract` route define
  `POST /<pkg>.<Service>/<Rpc>`; Go `conn.Invoke(ctx, "/pkg.Service/Rpc")` and Rust tonic emit
  `http-contract` requests on that wire path. Probe: `proto [schema-contract UserService.GetUser,
  http-contract POST /users.UserService/GetUser]` + `go [http-contract POST
  /users.UserService/GetUser]` → pair `http-contract protobuf→go`. Gate: schema 106/0 (3 new checks:
  Go Invoke emits the wire path; proto rpc route pairs with Go; package-prefixed form).
- **GraphQL**: TS `gql`/`graphql()` consumers emit `schema-contract` requests keyed
  `<Root>.<field>`; pair with SDL `Query/Mutation` defines (schema gate, flow gate).
- **OpenAPI**: `schema-contract` route defines pair with `http-contract` consumer requests (route
  predicate; schema gate).
- **Kafka**: broker gate 46/46 (KafkaJS producer/consumer, subscribe object shapes, Python/Go/Rust/C#
  broker shapes; Vue component events excluded).
- **protobuf**: service/rpc/message/import facts + rpc route (schema gate).

## Retirement residual / cluster coverage on the round-5 store (item 5)

- On the round-5 element-plus store: `brain_relationship` rows with `xlDerived` metadata = **0**
  (the legacy synthetic writer wrote nothing); `bridge_mechanism` rows are all evidence-pass
  import-path/include-chain (2,288 + 34 flagged; 32 stale refused rows fixed by TS-C5-005 on the
  next pass); 972 both-symbol flagged rows are cross-family, 0 same-family; source-null file-level
  rows 1,350 (renders 1,305, references 36, calls 6, imports 3 — file-level). No contradiction
  between the old and new planes: the two planes share no writer (legacy rows are only written by
  `deriveBridgeEdges`, which is gated off by default).
- `bb bridges` on the round-5 store (read-only): `available: true`, facts `{import-path 2951,
  message-contract 315, http-contract 4}`, links `{import-path 458}`, clusters `nextjs-fullstack`
  and `node-tooling`; `missingLanguages`: `nextjs-fullstack` html + json, `node-tooling` bash;
  `languagesWithoutFacts`: bash, css, html, json, markdown, yaml. **After** the fixes (fresh
  index, see below) facts drop the 315 message-contract (TS-C5-001); the missing lists stay
  honest — html 2 files / json 53 files / css 1 file / bash 5 files genuinely emit no bridge fact
  of their own (html/css join via links from TS/SCSS? on this store the only css/scss link is from
  TS; see below).
- Note: `css`/`scss` are in the `nextjs-fullstack` cluster and `css` reports missing; `scss` is
  covered through link participation (typescript→scss links). `html` is present (2 files) and emits
  no fact (its `play/index.html` references `/main.ts` — a root-absolute URL, deliberately not a
  project path; `ssr-testing/index.html` has no resource carriers). `json` (53 files) emits no fact
  of its own; after TS-C5-006 a json file participates in a link (typescript→json) so cluster
  coverage will cover json through links. `bash` (5 scripts) emits no fact — no subprocess bridge
  on this corpus.

## Final fresh-store measurement (after fixes)

A full `bb index /home/ishaq2321/bb_tests/repositories/element-plus --force` into a worktree-local
`BB_DATA_DIR` (`.ts-store-r5-after`) with the worktree code (TS-C5-001/002/003/005/006) parsed all
2,583 files. The full `--post`/derived phase of the CLI did not finish inside the session, so the
bridge derived passes were run directly on that freshly parsed store (`scratch/xl5-derived.ts`):
`pairStoredBridgeFacts` then `applyCrossLanguageEvidence`.

| metric | round-5 baseline | fresh store, after fixes |
|---|---:|---:|
| bridge facts | 3,270 | **2,955** |
| message-contract facts | 315 | **0** (all 315 were Vue/TS component events — TS-C5-001) |
| import-path facts | 2,951 | 2,951 |
| http-contract facts | 4 | 4 |
| bridge links | 458 | **911** |
| import-path links by language | ts→vue 338, tsx→vue 112, ts→scss 5, vue→ts 2, ts→css 1 | **vue→ts 453**, ts→vue 338, tsx→vue 112, ts→scss 5, ts→css 1, ts→json 1, vue→json 1 |
| cross-language rows (`is_cross_language=1`) | 968 | 1,455 (import-path 1,379 + include-chain 76) |
| same-family flagged rows | 0 | 0 (tsx→vue 1, ts→vue 2, vue→ts 1,374 — all cross-family) |
| rows with mechanism while flagged 0 | 32 | **0** (TS-C5-005) |
| message links | 0 | 0 |

Note: the 1,455 vs 968 cross-language-row delta reflects the TS-C5-002 link change plus the
`--post` pass over a fresh parse (`runPostProcessing` resolves more import edges when the store is
freshly built); the invariant checks (same-family 0, mechanism/flag agreement, no dangling links)
hold. On the baseline store re-paired as-is (`scratch/xl5-truth-table.ts`), links move 458 → 911 and
the 32 contradictory rows remain until the next evidence pass clears them.

## Gates after fixes (all green on final HEAD, verified after the merge with main)

| gate | baseline | after |
|---|---|---|
| verify-bridge-contract | 45/45 | **75/75** |
| verify-bridge-langs | 62/62 | 81/81 |
| verify-bridge-schema | 104/0 | 106/0 |
| verify-bridge-broker | 43/43 | 46/46 |
| verify-graph-bridges | 18/18 | 21/21 |
| verify-bridge-flow | 46/46 | 47/47 |
| verify-cli-bridges | 19 | 19 |
| verify-rvb1-3-bridges | 11/11 | 11/11 |
| verify-web-assoc | 28/28 | 28/28 |
| verify-bridge-plane | 10/10 | 11/11 |
| bridges fixture (default) | 12/12 | 12/12 |
| routes fixture | 27/27 | 27/27 |
| `bun run script/m14/run-fixtures.ts --lang typescript` | 150/0 | 150/0 (with concurrent analyzer edits stashed; those are another lane's files) |
| `npx tsc --noEmit` | clean | clean |

## Commits (on this branch, all with repo author metadata)

`316e3105c` TS-C5-001 (emitter guard) · `e01147c7b` TS-C5-002 + TS-C5-003 (extension resolution + graph/impact target) · `e5b716312` TS-C5-003 refinement · `608e4d52f` TS-C5-005 (stale mechanism) · `5a8109ef8` TS-C5-006 (json/yaml targets) · `43ff1e79e` TS-C5-007 (gRPC gate) · `2687fa252`/`cd0738c16` round-5C audit record. (SHAs are the pre-merge branch SHAs; same commits are in current HEAD as `f97adb699`, `6fd64be47`, `fafef989e`, `7a5129323`, `530c88051`, `bc129ef3e`.)

## Open items

- **Import-path witness language**: a Vue SFC's embedded-script imports are emitted with
  `evidenceKind: import-row`, `sourceLanguage: vue` (line shifted to the host file) but the witness
  text says `typescript import "./x"` because the embedded block is parsed as TypeScript. It is a
  true statement about the block's grammar, but a reader may read it as the file's language; the
  fact's `sourceLanguage` is authoritative. Low.
- **`include-chain` on the round-5 store** (34 rows) are Vue→TS chain edges that the evidence pass
  marks via include reach; the new-plane link for the same pairs exists only through import-path now
  (TS-C5-002). No conflict; the two planes describe different things (resolved row vs contract link).
- **Message-contract result on this corpus**: after the guard the corpus emits 0 message-contract
  facts (it has no broker); broker shapes are covered by the broker gate fixture.
