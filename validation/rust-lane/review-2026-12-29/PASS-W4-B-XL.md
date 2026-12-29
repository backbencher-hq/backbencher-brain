# PASS-W4-B-XL — Rust cross-language deep audit under the two-plane contract (wave 4)

Worktree: `.agents/worktrees/rust-wave4-2026-12-29` (branch `rust-wave4-2026-12-29`,
base main `259404050`).
Date: 2026-12-29. Read-only: no src edits; probes `.tmp-probes/probe-w4{a..p}.ts`;
real CLI index of a tiny project at `.tmp-probes/tinyproj` → `.tmp-probes/tinydata`
(5 files: proto+2 .rs+ts+build.rs; DB queried read-only).

## Proven good (real index, tiny project)

`brain_bridge_fact` = 10, links = 6:
- `http-contract` **proto qualified → Rust tonic client**: `POST /acme.users.v1.Users/GetUser`
  (`protobuf`) ↔ `POST /Users/GetUser` (`rust`) → link **protobuf→rust 1:1** (this was the
  wave-3 X-04 goal; works end-to-end through `pairBridgeFacts`).
- `http-contract` **Rust route ↔ TS fetch**: `GET /api/users/{}` (rust) ↔ `GET /api/users/1`
  (ts) → link rust→typescript 1:1.
- `subprocess` Rust `Command::new("python3").arg("scripts/tool.py")` → link rust→python 1:1.
- `generated-code` `.pb.rs` / `build.rs compile_protos` → links rust→protobuf.
- Comment-only probes (`// #[get]`, `// Command::new`, `/// tonic impl`) emit **no** fact.
- Old-plane `brain_relationship` farm: **0** cross-language legacy rows on this fixture,
  i.e. retirement default suppresses the duplicates.

## Findings

| ID | Severity | File:line | Evidence (probe) | Fix |
|---|---|---|---|---|
| RUST-W4-X-01 | **High (false claim)** | `src/ast/bridge-extract.ts:2299-2310` (`extractRustGrpc` server `tonicMarked`) | Server `impl` requires `/tonic/.test(implText)` on the WHOLE impl body text, not the `#[tonic::async_trait]` attribute. Probe-w4p: `impl Greeter for X { async fn say_hello(&self) { let _ = tonic::transport::Channel::from_static("x"); } }` (no tonic attribute, not a tonic trait — just a tonic call in the body) emits `POST /Greeter/SayHello`. Probe-w4p: `impl Foo for X { fn bar(&self) { /* tonic */ } }` emits `POST /Foo/Bar`. Probe-w4b: `impl Display for Foo { fn fmt(&self) {} }` with a `// tonic` comment above emits `POST /Display/Fmt` and `/Display/Bar` (any `impl Trait for T` with the word `tonic` anywhere in/above it is treated as a gRPC server). | Read the attribute sibling ONLY: `previousSibling` chain of `attribute_item` whose text contains `tonic` (`#[tonic::async_trait]`), not `/tonic/.test(node.text)`. Require `tonic` in the attribute path, e.g. `/^#\[\s*tonic::/.test(attrText)`. Also restrict the trait name to the proto/tonic service rule, and never treat a std trait (`Display`/`Debug`/…) as a service. |
| RUST-W4-X-02 | **High (false claim)** | `src/ast/bridge-extract.ts:2265-2290` (`serviceFromTypeText` / `clientService`) | Any `*Client<...>` type is treated as a tonic client: probe-w4j `fn f(c: &mut DbClient<Pool>) { c.query() }` → `POST /Db/Query`; `let mut r = RedisClient::connect("redis://x"); r.get("key")` → `POST /Redis/Get`; probe-w4b `OtherClient<u8>` → `POST /Other/Ping`; probe-w4m `RedisClient<Pool>` → `POST /Redis/Get`; probe-w4n `TonicClient<Channel>` → `POST /Tonic/Anything`. `serviceFromTypeText` accepts any `<X>Client<...>`, no tonic evidence. | Require the receiver's type or the file's `tonic` scope: accept only when the file has a `tonic::` use/import (or the type text contains `tonic::`/`Channel`), or when the client was built with `::connect(` on a type in a module that imports `tonic`. Better: record `tonicClientVars` only from `let … = <X>Client::connect(` / `tonic::transport::Channel`-typed params and refuse other `Client<…>` types (`DbClient`, `RedisClient`, `OtherClient` are not gRPC). |
| RUST-W4-X-03 | **High (false pair)** | `src/ast/bridge-contract.ts:252-272` (`grpcKeyMatches`), arm at `:575` | The matcher compares only the **service leaf** and RPC: `a.Hello/SayHello` vs `b.Hello/SayHello` returns true (probe-w4j). Real pairing: proto `a.Hello` defines + Go request `/b.Hello/SayHello` → link (probe-w4j). And the real index's tiny project has a `M:N`/link where a bare Rust client can pair both `a.Hello` and `b.Hello` (probe-w4e) — a wrong cross-package claim. Also the arm calls `grpcKeyMatches(dk, rk)` in both directions, so a qualified-vs-qualified pair with different packages still matches through the leaf. | Refine `grpcKeyMatches`: when **both** keys are qualified (both `seg[0]` contain a dot), require the full `seg[0]` equality (or package equality). Only allow leaf-only matching when one side is bare (no dot in `seg[0]`). Also, in the pairing arm, avoid emitting a link for a bare request when **two or more** qualified definitions with the same leaf exist (ambiguity → no link, matching the contract's "ambiguity is not evidence" rule): count qualified defs per `(leaf, rpc)` and suppress if >1. |
| RUST-W4-X-04 | **Medium (false claim)** | `src/ast/bridge-extract.ts:2109-2112` (`findMethodInText`), used at `:2153` (actix) and `:2191` (warp) | `findMethodInText` regex-scans the **whole call text**, including the path literal and any argument string. Probe-w4a: `web::resource("/get").route(web::post().to(handler))` → key **`GET /get`** (should be POST); `warp::path("get").and(warp::post()).and_then(handler)` → **`GET /get`**; probe-w4m path/method confusion. The text includes `"/get"` so the `get` in the path wins over `web::post()`. The default `?? "GET"` then fabricates GET. Same class of defect as wave-3 X-02, reintroduced for actix/warp. | Scan only the **verb builder call**, not the whole text: extract `web::<verb>(` / `warp::<verb>(` / `::<verb>(` occurrences and read the verb from that node; never take the first word from the path literal. If no verb builder exists, emit no fact (do not default GET). Use `node` children / AST `scoped_identifier` leaf names (`get`/`post`/…) rather than regex over text. |
| RUST-W4-X-05 | **Medium (false claim)** | `src/ast/bridge-extract.ts:2475-2522` (`extractRustSubprocess`, literal loop at `:2507-2508`) + `src/ast/bridge-contract.ts:466-486` (self-pair) | Subprocess literal is emitted for **any** `.py`-suffixed string in the argument chain, including a non-file command line and a non-existent path. Probe-w4m/real index: `Command::new("sh").arg("-c").arg("python scripts/tool.py")` emits `subprocess/spawns` with `to.file = "python scripts/tool.py"` (a command string, not a file) and it **self-pairs** to a link `rust→python 1:1`. Real index `.tmp-probes/tinyproj`: `Command::new("python3").arg("scripts/missing.py")` (file does not exist) produced a `rust→python 1:1` link (`brain_file` has no `scripts/missing.py`). Also `Command::new("echo").arg("hello.py")` (arg is just an argument, not a script) emits. | Require the literal to resolve to an indexed `brain_file` (the pairing pass / indexer has the file set; the fact should only link when `to.file` exists as a project file) — or mark it `certainty: "candidate"` when unresolved. Also exclude `-c`/`-e` command-line flags: only the literal in `.arg(` / `.args([...])` that looks like a path (no whitespace, starts with `./`/`/`/a segment, ends with a script ext) should be a fact; strings with spaces are shell command strings, not script paths. |
| RUST-W4-X-06 | **Medium (false claim)** | `src/ast/bridge-extract-broker.ts:387-427` (`extractRustMessages`) — generic method names with no broker evidence | Any `send`/`subscribe`/`publish`/`produce` call with a direct string arg emits a message-contract fact: probe-w4m/`src/m.rs`: `tx.send("hello")` (`std::sync::mpsc`) → `message-contract requests "hello"`; `b.subscribe("x")` → `defines "x"`; probe-w4p `bus.subscribe("user_events")` → `defines`; `redissub.subscribe("news")` → `defines`. This is not Rust-broker-specific and can produce false topic claims for std channels / arbitrary methods. | Gate on broker context: receiver/type evidence or the file's imports — e.g. only when the file imports `rdkafka`, `nats`, or the receiver text matches `producer|consumer|producer_|nc\.|nats|kafka|FutureRecord|StreamConsumer`; or require `.send(FutureRecord::to(…))` shape and `subscribe(&[...])` with a broker receiver for `subscribe`. `produce` should require a `kafka`/`rdkafka` producer receiver. |
| RUST-W4-X-07 | **Medium (false claim/count)** | `src/ast/bridge-extract.ts:2211-2260` (build.rs `compile_protos`) | `build.rs` emits a `generated-code` fact for **every** `.proto` literal, whether or not the proto file exists in the project: real index `.tmp-probes/tinyproj/build.rs` has `compile_protos("proto/ghost.proto")` (no such file) → `brain_bridge_fact` row `gen:proto/ghost.proto` → `brain_bridge_link` `generated-code rust→protobuf 1:1`; `brain_file` has 0 rows for `proto/ghost.proto`. Similarly `to.file` is not resolved to an indexed file. | Only emit the fact when the target resolves to a project file (pass/splice the project file set into the extractor, or let the pairing pass drop self-pairs whose `to.file` is not a `brain_file` row). Note `pairBridgeFacts` has no file census — the pairing pass in `bridge-pairing.ts` can filter `generated-code`/`subprocess` self-pairs by `brain_file` existence. |
| RUST-W4-X-08 | **Medium (false claim)** | `src/ast/bridge-extract.ts:2371-2398` (`clientVars` scope) | `clientVars` is a **file-level** Set: a `let c = reqwest::Client::new()` in fn `a` makes `c` a client in **every** later function in the file. Probe-w4l: fn `a` has `let c = reqwest::Client::new(); c.get(...)`; fn `b(c: &Widget)` then `c.get("http://x/api/2")` → **`GET /api/2`** emitted for the `Widget` param. Probe-w4l/`db::Client`: `let c = db::Client::new()` matches `Client::new\s*\(` in `isClientInit` → `GET /db` false fact. Shadowing inside a block is set globally too, and reassignment `c = other()` is not invalidated (probe-w4h `reassign` still emits). | Scope `clientVars` per function (or at least clear at each `function_item` boundary), key by declaration scope; tighten `isClientInit` to `reqwest::Client::new`/`hyper::Client::new`/`surf::Client::new`/`isahc::HttpClient` only (drop the bare `Client::new` alternative that matches `db::Client::new`); invalidate on assignment (`c = other()`) and on shadowing `let c = …` to a non-client. |
| RUST-W4-X-09 | **Low (accounting)** | `src/ast/bridge-contract.ts:558-588` (`pairCount`/`card` scope) | `pairCount` is initialised once per **group**, not per key, and the http-contract/platform-channel group is keyed by mechanism alone (`:527`). Probe-w4o: two independent route pairs `GET /a` (rust↔ts) and `GET /b` (rust↔ts) → first link `1:1`, second **`M:N`**, though each key has one define and one request. Same in the real index: after adding a second route pair, `M:N` appeared where 1:1 was expected. | Make `card` per key, not per group: compute the pair count for the same `contractKey` (or same define/request pair) before deciding `1:1`/`M:N`; or group http-contract by `getKey` and count per key (the pattern-vs-concrete case needs the define key, so count pairs sharing the same define fact). |
| RUST-W4-X-10 | **Low (docs)** | `docs/analyzers/rust.md:269-280`; `docs/CROSS-LANGUAGE-BRIDGE-CONTRACT.md:78-80` | rust.md says "Not covered today: `build.rs`/`include!(env!("OUT_DIR"))` generated-code" but the `build.rs` `compile_protos` arm now exists (and emits facts/links, as the tiny project's index shows); the bare `x.rs`/OUT_DIR include remains open, so the sentence is half-stale. Also the section doesn't mention the `#[tonic::async_trait]` marker requirement (a plain `impl Service for …` without tonic produces nothing) or the `*Client<…>` requirement for client requests. CROSS-LANGUAGE-BRIDGE-CONTRACT.md:78-80 says "`M:N` when several do" — see RUST-W4-X-09, the cardinality label is per-group, so two unrelated keys get M:N. | Update rust.md: move `build.rs compile_protos` to covered, keep bare `x.rs`/OUT_DIR open; document that tonic server requires the `#[tonic::async_trait]` attribute and client requires a `*Client<…>` type. Fix the contract doc once the cardinality computation is per-key, or state it is per-group. |
| RUST-W4-X-11 | **Info (gate gap)** | `script/xl/verify-bridge-langs.mts` / `verify-bridge-schema.mts` / `verify-bridge-contract.mts:109-112` | The Rust gate cases cover `#[route]` method, client var, request, ffi, subprocess, prost banner, `.pb.rs`, and the fixture's Rust facts, but there is **no** gate for tonic (server/client facts, proto package route, `grpcKeyMatches` qualified↔bare, and the two-proto ambiguity) and **no** negative for `impl Foo for X` with `tonic` in a comment or a non-tonic `*Client<…>`. The three false claims RUST-W4-X-01/02/03 are therefore ungated. | Add tonic cases to `verify-bridge-langs.mts` (server with `#[tonic::async_trait]`/without, `*Client<Channel>`/`DbClient<Pool>`, negative `impl Display`), a proto-package + Rust tonic link check to `verify-bridge-schema.mts`/`verify-bridge-contract.mts`, and a two-package same-leaf ambiguity negative. |

## Probe evidence (selected verbatim)

```
# tonic false positives (probe-w4b / w4m / w4n)
tonic-fake: 4  -> http-contract/defines POST /Display/Fmt, POST /Display/Bar
                  http-contract/requests POST /Other/Baz, POST /Other/Display
tonic-fp: http-contract/requests "POST /Other/Ping" | rust tonic client oc.ping()
tonic-fp: http-contract/requests "POST /Redis/Get" | rust tonic client rc.get()
http-contract defines POST /Parser/Parse | rust tonic impl Parser fn parse   (clap Parser, #[tonic::async_trait] in file)
http-contract defines POST /Outer/Demo | rust tonic impl Outer fn demo       (#[tokio::test] + tonic in body)

# grpc matcher false pair (probe-w4j / w4e)
grpcKeyMatches a.Hello vs b.Hello: true
qualified-vs-qualified different package pairs: [{"dl":"protobuf","rl":"go","key":"POST /a.Hello/SayHello"}]
two protos (a.Hello,b.Hello) + one rust bare client -> 2 links (a.Hello, b.Hello)

# actix/warp path-vs-method false claim (probe-w4a)
http-contract/defines key="GET /get" | rust actix resource("/get") route   # web::post()
http-contract/defines key="GET /get" | rust warp path("get") and_then(handler)  # warp::post()

# subprocess non-file + nonexistent script (probe-w4m + real index)
subprocess spawns "python scripts/tool.py"  -> link rust->python
subprocess spawns "scripts/missing.py" (brain_file 0 rows) -> link rust->python

# broker generic methods (probe-w4m)
message-contract requests "hello"   (std mpsc tx.send)
message-contract defines  "user_events" (bus.subscribe)
message-contract defines  "news"    (redissub.subscribe)

# clientVars cross-function leak (probe-w4l)
leak: GET /api/2 | rust c.get("http://x/api/2") | caller b   # b's param is &Widget
db::Client::new -> GET /db

# cardinality (probe-w4o)
[{"key":"GET /a","card":"1:1"},{"key":"GET /b","card":"M:N"}]   # two independent 1:1 keys

# real index tiny project (DB queried read-only)
FACTS 10, LINKS 6: rust↔ts route 1:1, protobuf↔rust grpc 1:1, rust→python subprocess 1:1,
generated-code gen:proto/users.proto + gen:proto/ghost.proto rust→protobuf 1:1,
legacy brain_relationship cross-language rows = 0
```
