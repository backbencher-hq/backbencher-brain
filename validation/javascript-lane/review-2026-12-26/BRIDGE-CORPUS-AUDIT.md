# Cross-language bridge plane — polyglot corpus audit (2027-01-01, task-11)

**Worktree:** `.agents/worktrees/js-wave6-2027-01-01` · **Branch:** `js-wave6-2027-01-01` · HEAD `9ae845ee5` (merged main).
**Gate added:** `script/xl/verify-bridge-corpus.mts` — indexes ONE polyglot corpus through the real CLI
and compares stored facts (`brain_bridge_fact`) vs links (`brain_bridge_link`) vs source truth, with a
wrong-claim negative control beside every positive assertion. **39/39** at this HEAD.
It is wired into `package.json` `test:xl`.

## Method

Corpus (built in a temp dir, indexed with `bb index --force`), one file per clause of the task:

| mechanism | source evidence |
|---|---|
| http-contract | Flask routes `GET /api/orders/<int>` + `POST /api/orders`, js `fetch`/`axios.post`, Express route + TS fetch, Python `requests` to the TS route, plus a same-family TS route+TS client **negative** |
| import-path | HTML `<link>`→css, `<script>`→js, css `@import`→css (**same-family negative**), scss `@use`→scss, TS→TS extensionless (**same-family negative**) |
| subprocess | TS `spawn('python3', ['../scripts/tool.py'])` links; `spawn(...,['../scripts/nope.py'])` absent **negative**; bare-basename spawn limitation |
| ffi | NAPI `require('./addon.node')` + C `addon_add` |
| generated-code | banner `// source: schema/order.proto` links; `.pb.go` convention links; `.pb.ts` convention **gap**; bare-basename banner **gap** |
| schema-contract | OpenAPI under `api-spec.json` links TS fetch + pairs the implementer route; unnamed route **negative**; `schema/openapi.json` **gap** |
| message-contract | Java `@KafkaListener(topics="orders")` ↔ js kafkajs `producer.send({topic:'orders'})` |
| platform-channel | Dart `invokeMethod('getOrder')` ↔ Kotlin + Swift `setMethodCallHandler`, cardinality `M:N` |

## Verified TRUE (positive + negative)

- **http-contract** cross-family links form (`python→javascript`, `typescript→python`): JS fetch
  (template path) and `axios.post` both link; a **same-family** TS route + TS client produces NO link.
- **import-path** `html→css` and `html→js` links form; a **css→css** `@import` emits a fact with **no
  link** (shared pairing rule: links only join DIFFERENT language families); **TS→TS** links nothing.
- **subprocess** `../scripts/tool.py` links; an absent script produces NO link.
- **ffi** `c ↔ typescript` link on `addon_add`; no pairing to an unrelated C symbol.
- **generated-code** project-relative banner link and `.pb.go` convention link form; an unreferenced
  schema links nothing.
- **schema-contract** the OpenAPI `GET /api/orders/{}` define links the TS fetch and pairs the Flask
  **implementer** route (JAVA-W5-X-13); a route the schema does not define links nothing.
- **message-contract** Java↔JS link on the topic; **platform-channel** dart↔kotlin + dart↔swift links,
  cardinality **M:N** (per contract key; two defines × one request).
- CROSS-CUTTING: no link joins a same language family; every key-based link has a non-empty contract
  key; no link references an absent fact.

## Product-code defects / gaps found (NOT edited — script/ only; exact file:line)

1. **`/openapi\.json$/` is in the indexer's skip list** — `src/ast/parallel-indexer.ts:577`
   (`ParallelIndexerConfig.skipPatterns`) and `:949` (`cliSkipPatterns`). An OpenAPI spec named
   `openapi.json` (the most common name) is **never parsed**, so NO `schema-contract` fact is emitted
   and a client `fetch('/api/oa')` has a request fact with no contract. The SAME content under
   `api-spec.json` DOES emit and links (probes `.tmp-wave6/openapi*.mts`; gate known-gap checks 1–2).
   Fix direction: drop the openapi/swagger/schema json from the skip list, or admit them when the
   content carries an `openapi`/`swagger` root key (suggested; not done here).
2. **TS/JS generated-code filename convention is skipped** — **FIXED 2027-01-01**: the convention arm
   now runs for every lane (`bridge-extract-schema.ts` `extractGeneratedConventionFacts` no longer
   gated on `!TS_LANES.has(lang)`), while the schema module's BANNER arm stays non-TS (the TS lane's
   own `extractTsGeneratedFacts` reads the banner; running both emitted a second marker fact with the
   source path re-joined to the file's directory — `schema/schema/order.proto`). `extractBridgeFacts`
   now drops a convention fact for any artifact that already carries a banner (keyed on the artifact
   FILE, not contractKey: the banner stores `order.proto` while the convention resolves
   `/tmp/.../order.proto`), so one fact per artifact. Verified: a bannerless `proto/c.pb.ts` emits
   `generated-code` `ast|gen:proto/c.proto` and links `typescript → protobuf`; `.pb.ts` with a banner
   emits the banner fact only. Gate check 3 is now `FIXED D2` (39/39).
3. **A generator banner naming its schema by BARE BASENAME does not link** — **FIXED 2027-01-01**:
   a bare-basename source token is now anchored to the generated file's own directory in BOTH
   banner extractors (`extractTsGeneratedFacts` in `bridge-extract.ts` and
   `extractGeneratedBannerFacts` in `bridge-extract-schema.ts`), so `// source: b.proto` beside
   `proto/b.proto` resolves to `proto/b.proto` and links its sibling `.proto`. A token that
   ALREADY names a directory (`schema/order.proto`, `./x.proto`, an absolute path) keeps its
   spelling — an unconditional anchor double-prefixed it (`schema/schema/order.proto`) and broke
   the project-relative link (caught by `verify-bridge-contract` 94/94). Gate check 5 is now
   `FIXED D3` (39/39); `verify-bridge-contract` 94/94; `verify-bridge-schema` 114/0.

### Declared limitation (not a defect)
- **Bare-basename subprocess target** (`spawn('python3',['near.py'])` beside `near.py`): the spawn path
  is CWD-relative and cannot be anchored to the caller's directory without guessing the process CWD;
  `to.file = "near.py"` is refused by the census (fact, no link). `./near.py` and `../scripts/tool.py`
  resolve and link. Gate check labelled `limitation`.

## Gate results at HEAD `9ae845ee5`

| gate | result |
|---|---|
| `verify-bridge-corpus` (new) | **39/39** |
| `verify-bridge-contract` | 94/94 |
| `verify-bridge-langs` | 93/93 |
| `verify-bridge-schema` | 111 checks, 0 failed |
| `verify-bridge-broker` | 46/46 |
| `verify-graph-bridges` | 21/21 |
| `verify-bridge-flow` | 47/47 |
| `validation/cross-language-fixtures/routes/verify.mts` | 27/27 |
| `validation/cross-language-fixtures/bridges/verify.mts` | 12/12 |
| `validation/tools/bb_cross_language/verify-bridge-plane.ts` | 11/11 |
| `npx tsc --noEmit` | exit 0 |

Note: main's `36d0485d4` already carried the M:N platform-channel fix in `verify-bridge-flow.mts`;
this branch merged it (`9ae845ee5`) and my redundant edit was reverted before the merge.
