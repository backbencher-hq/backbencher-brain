# PASS-W3-B-XL — Rust lane under the two-plane bridge contract (wave 3)

Worktree: `/home/ishaq2321/mcp/backbencher-brain/.agents/worktrees/rust-wave3-2026-12-28`
(branch `rust-wave3-2026-12-28`, base main `2bd3b8eeb`)
Date: 2026-12-28
Scope (read-only): `docs/CROSS-LANGUAGE-BRIDGE-CONTRACT.md`,
`src/ast/bridge-extract.ts` (Rust arms), `bridge-extract-schema.ts`,
`bridge-extract-broker.ts`, `bridge-contract.ts`, `cross-language-bridges.ts`
(legacy retirement), `script/xl/verify-bridge-*.mts`, `docs/analyzers/rust.md`.

Probes: `.tmp-probes/probe-w3.ts`, `probe-w3b.ts`, `probe-w3c.ts`, `probe-w3d.ts`,
`probe-w3e.ts` — each parses a Rust snippet with the real grammar
(`ASTEngine.parseTree`) and runs `extractBridgeFacts`.

## Verdict

The new plane fixes the wave-2 blockers for the **common** Rust shapes: axum/actix
route attributes, `#[route]` paths, axum `Router::route`, `reqwest::get`,
`ureq`/`surf`, `Command::new` subprocess, `#[no_mangle]`/`#[export_name]` FFI,
`extern "C"` declarations, prost/tonic banners with a source line, and rdkafka /
NATS broker literals all produce facts. Remaining defects: two wrong/missing
claims in the main HTTP shapes (short client receiver, `#[route]` method), whole
families absent (tonic/gRPC, warp/actix resource, generated `.rs` convention,
`build.rs`), and no Rust coverage in three of the gates.

## Findings

| ID | Severity | File:line | Evidence | Fix |
|---|---|---|---|---|
| RUST-W3-X-01 | **High** | `src/ast/bridge-extract.ts:1978-1981` (`extractRustRequests` receiver test) | `const v = String(fn.childForFieldName?.("value")?.text ?? "")` then `/reqwest\|ureq\|surf\|hyper\|Client::new\|client/i.test(v)`. A variable named `c` (or `http`, `api`) carries none of those tokens, so `let c = reqwest::Client::new(); c.get("http://x/api/1")` produces **no fact**. Probe `probe-w3b` "client-forms": only 5 of 13 client calls emitted; missing: `c.get(...)`/`c.post(...)` (receiver `c`), `Client::post` (works), `reqwest::Client::new().request(Method::GET, "…")`, `hyper::Client::new().request(Method::GET, Uri::from_static("…"))`, `c.request("POST", "…")`, `reqwest::Request::new(...)`. `.request` is not in `CLIENT_FNS` at all (`:1965`). This is the most common generated-client shape. | Two-part: (a) track local variable types in the AST: a `let_binding`/`let_declaration` whose initializer text matches `Client::new`/`reqwest::Client`/`hyper::Client` puts the variable in a `clientVars` set; accept any `field_expression` call whose receiver name is in `clientVars`. (b) add `request` to the method branch and handle its two-arg shape: `request(Method::GET\|POST, "uri")` / `request("POST", "uri")` — read the method from the first arg text and the path from the second string literal; also accept `Uri::from_static("…")` as a nested literal. |
| RUST-W3-X-02 | **High (false claim)** | `src/ast/bridge-extract.ts:1880-1888` (`#[route]` method) | Probe `probe-w3d`: `#[route("/a", post)]` → key `GET /a`; `#[route("/b", method = "DELETE")]` → key `GET /b`. Both are wrong methods. Root cause (probe `probe-w3e`): the `attribute` node's children are `identifier:route` and `token_tree:("/a", post)`; the code does `childNodes(inner)` and checks `String(k.text).trim().toLowerCase() in VERB_ATTRS` — the token_tree text is the whole `("/a", post)`, never `post` or `method="DELETE"`. The `if (!method) method = "GET"` fallback then fabricates GET. | Read the method from the token-tree text: scan for bare tokens `post|put|delete|patch|head|options|get` (outside the first string literal), or `method\s*=\s*"?(\w+)`; if neither, do **not** default to GET — emit no route fact (or `*`). The `attribute_item` scan should also skip the first token tree only for the path literal. |
| RUST-W3-X-03 | **Medium** | `src/ast/bridge-extract.ts:1908-1957` (route forms) | Probe `probe-w3b` "route-forms": `web::resource("/b").route(web::get().to(b))`, `warp::path("c").and(warp::get()).and_then(c)`, `actix_web::web::resource("/d").to(d)` all produce **no fact**. Only axum `Router::new().route("/x", get(h))` is handled (and only when `route` is a direct field of a call whose first arg is a string; a `.route_service`, `.nest`, or a route built in a helper variable is missed). Rust docs (`rust.md:251-254`) claim axum/actix attributes + `#[route]` only, so the gap is consistent with the doc but not with the frameworks named ("axum/actix"). | Add an actix arm: `call_expression` with callee `resource`/`to` on `web::resource("/x").to(h)` and `.route(web::get().to(h))`; add a warp arm: `path("seg")` chained with `warp::get()`/`post()` and `.and_then(h)` (the path is the joined `path(...)` literals). Or narrow `rust.md` to "axum `#[...]`/`Router::route` only". |
| RUST-W3-X-04 | **Medium** | `src/ast/bridge-extract.ts:141-155` (Rust dispatch), `bridge-extract-schema.ts:324-392` (proto defines) | Probe `probe-w3b` "grpc": a tonic client call `c.say_hello(HelloRequest{…}).await` and a `#[tonic::async_trait] impl Hello for HelloService { async fn say_hello … }` produce **no fact**. There is no tonic/gRPC arm in any lane: the shared extractor has no `grpc`/`tonic` branch, `bridge-extract-schema` emits only a `.proto` `service`/`rpc` defines fact, and `pairBridgeFacts` self-pairs `schema-contract` (a schema fact pairs only with itself), so a `.proto` service can never link to a Rust server/client. | Add a proto ↔ Rust arm: in `extractRustFfi`/a new `extractRustGrpc`, detect `impl <Service> for <Type>` with a `#[tonic::async_trait]` attribute and methods matching the `.proto` rpc names, and `*Client::…` client calls; emit `schema-contract` `defines` (server) / `requests` (client) with contractKey `<pkg>.<Service>.<rpc>` or the bare rpc name, so `pairBridgeFacts`'s schema-contract join (which currently only self-pairs) has a cross-language partner. |
| RUST-W3-X-05 | **Medium** | `src/ast/bridge-extract-schema.ts:502-513` (`GENERATED_CONVENTIONS`), `:477-495` (banner) | Probe `probe-w3c`: `users.pb.rs` (no banner) → 0 facts; `build.rs` containing `tonic_build::compile_protos("proto/users.proto")` → 0 facts; `include!(concat!(env!("OUT_DIR"), "/users.rs"))` → 0 facts; a prost banner **without** a `source:` line → 0 facts (correct per "a generated claim with no counterpart is not a link"). A prost banner with `source: users.proto` and a tonic banner both work (probe-w3 / w3c). The doc's claim (see RUST-W3-X-09) that generated-code conventions are not covered is only partly true: banners with a source are covered, conventions are not. | Add `.rs` convention rows mapping to the sibling `.proto` stem (e.g. `X.v1.rs` and `X.rs` only when a `.proto` sibling exists), and a `build.rs` arm that reads `compile_protos("path.proto")` to emit a `generated-code` fact from the output `.rs`/the crate to the proto (contractKey `gen:path.proto`). |
| RUST-W3-X-06 | **Low** | `src/ast/bridge-extract.ts:2072-2130` (`extractRustFfi`) | Probe `probe-w3b` "ffi": `extern "C" { fn crypto_hash; static KEY; }` now emits two `ffi` `binds` facts, and `#[no_mangle]`/`#[export_name]`/`#[unsafe(no_mangle)]` emit binds — good. `#[link(name = "crypto")]` on the `extern` block is **not** extracted (no library fact); that is arguably fine, but the C side's `#[link]` counterpart cannot pair. No false positive seen: doc comments and strings did not produce facts. | Optional: emit an `abi-link`/`ffi` fact keyed on the `#[link(name=...)]` value only if a same-named library artifact is indexed; otherwise document it as not covered. |
| RUST-W3-X-07 | **Medium** | `script/xl/verify-bridge-langs.mts`, `verify-bridge-schema.mts`, `verify-graph-bridges.mts`, `verify-bridge-flow.mts` (0 Rust references); `verify-bridge-contract.mts:110-112` (3 Rust link checks only) | `grep -c -i rust`: contract 4, broker 5, rvb1-3 1 (comment only), **langs 0, schema 0, graph 0, flow 0**. The Rust fixture `validation/cross-language-fixtures/bridge-contract/rust/src/lib.rs` has only `#[get]`, `reqwest::get`, `Command::new`, `#[no_mangle]`; there is no fixture for `#[route("/x", post)]`, a short client receiver, warp/actix resource, tonic, or a `.rs` generated banner, and no negative (comment/string) Rust case in the gate. The `#[route]` method defect (RUST-W3-X-02) and the receiver defect (RUST-W3-X-01) are therefore ungated. | Add Rust cases to `verify-bridge-langs.mts` with positive/negative snippets covering: `#[route("/x", post)]` expecting `POST`, `let c = reqwest::Client::new(); c.get(...)`, `c.request(Method::GET, "…")`, `web::resource(...)`, tonic client/server, and a comment/string negative. Add a `.rs` banner/convention case to `verify-bridge-schema.mts` and a Rust arm to `verify-graph-bridges.mts`/`verify-bridge-flow.mts`. |
| RUST-W3-X-08 | **Low (info)** | `src/ast/cross-language-bridges.ts:246-314, 474-480, 3110-3143, 981, 656` | The legacy arms are still present and still emit: Rust HTTP definitions read the `exports(handler -> route)` edge (`:3110-3143`), `SPAWN_CALL` includes `Command::new` (`:981`), generated-code has a `.rs` banner pattern (`:656`). With `retireSynthetic` default on, `addBridge` suppresses a legacy row when `newPlanePairKeys` holds the same `mechanism|sortedFilePair` (`:156-159`, `:474-480`); the new plane's Rust facts produce those pair keys, so no double rows for the covered shapes. The legacy arms still matter for shapes the new extractor misses (RUST-W3-X-01/02), which is by design. | No change required for duplicates; once RUST-W3-X-01/02 are fixed, the legacy Rust HTTP/route arms can be retired/documented as fallback. |
| RUST-W3-X-09 | **Low** | `docs/analyzers/rust.md:247-271` | The "Cross-language bridge facts" section is stale against the code: (a) it says `extern "C" { … }` declarations are "not covered today", but `probe-w3b` shows they are extracted as `ffi` `binds`; (b) it says generated-code conventions (prost/tonic output, `build.rs`, `OUT_DIR`) are not covered — true for conventions/build.rs, but banners with `source:` ARE covered through the schema lane (`probe-w3`); (c) it does not mention broker facts (rdkafka/NATS) now emitted for Rust, and does not mention the `#[route]` method-loss defect; (d) the "axum/actix" claim for routes is narrower than reality (see RUST-W3-X-03). | Update the section: add the broker bullet; move `extern "C"` declarations to covered; qualify generated-code as "banner with a source line covered; filename conventions and `build.rs` not"; state axum `Router::route` is covered and warp/actix `web::resource` are not. |

## Probe evidence (verbatim excerpts)

```
## client-forms (probe-w3b)   # only these emitted, the rest produced no fact
POST /api/3  reqwest::Client::new().post(...)
POST /api/5  reqwest::Client::post(...)
POST /api/8  ureq::post(...)
GET  /api/10 reqwest::Client::builder().build().unwrap().get(...)
POST /api/11 client.post(...)
# missing: c.get("/api/1"), c.post("/api/2"), c.request(...),
#          reqwest::Client::new().request(Method::GET, "/api/6"),
#          hyper::Client::new().request(Method::GET, Uri::from_static("/api/7")),
#          ureq::get is covered; Client::new().request not.

## route-forms (probe-w3b)
GET /e   #[get("/e")]
GET /a   axum Router::new().route("/a", get(a))
# missing: web::resource("/b").route(web::get().to(b)),
#          warp::path("c").and(warp::get()).and_then(c),
#          actix_web::web::resource("/d").to(d)

## grpc (probe-w3b): (none)   # tonic client + server impl emit no fact

## route method (probe-w3d)
GET /a  witness= rust #[route("/a", post)] on a        # WRONG method
GET /b  witness= rust #[route("/b", method = "DELETE")] on b   # WRONG method
```

```
## generated banners (probe-w3c)
prost banner w/o source: 0 facts
protoc rust banner (source line): 1 fact  generated-code from src/users.rs to users.proto
users.pb.rs convention: 0 facts
build.rs OUT_DIR include: 0 facts
include OUT_DIR rs: 0 facts
nats subscribe string: 2 facts (defines/requests "orders")
tonic generated .rs banner: 1 fact  generated-code to api.proto
```

```
## broker (probe-w3)
message-contract/requests "orders" (send(FutureRecord::to("orders")))
message-contract/defines  "orders","billing" (subscribe([...]))
message-contract/requests "subject" (nc.publish)
message-contract/requests "topic" (producer.produce)
```

```
## ffi (probe-w3 / w3b)
ffi/binds crypto_hash (extern "C" declaration)
ffi/binds KEY (extern "C" static)
ffi/binds add_numbers (#[no_mangle])
ffi/binds my_sym (#[export_name = "my_sym"])
ffi/binds rust2 (#[unsafe(no_mangle)])
```

## Gate coverage matrix

| gate | Rust coverage | missing |
|---|---|---|
| verify-bridge-contract | 3 link checks (HTTP rust↔ts, ffi rust↔c, subprocess rust→python) | — |
| verify-bridge-broker | 3 checks (rdkafka send/subscribe, NATS publish) | tonic/gRPC, actix resource |
| verify-bridge-langs | **none** | route `#[route]` method, client receiver, warp, negative |
| verify-bridge-schema | **none** | `.rs` banner/convention, build.rs |
| verify-graph-bridges | **none** | Rust bridge edges |
| verify-bridge-flow | **none** | Rust fixture through stored tables |
| verify-rvb1-3-bridges | comment only | Rust citation arm |
