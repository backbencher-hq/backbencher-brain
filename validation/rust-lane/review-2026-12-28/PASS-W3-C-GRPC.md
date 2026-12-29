# PASS-W3-C-GRPC — RUST-W3-X-04 (tonic/gRPC) design + probes (wave 3)

Worktree: `.agents/worktrees/rust-wave3-2026-12-28` (branch `rust-wave3-2026-12-28`).
Date: 2026-12-29. Read-only: no src edits; probes under `.tmp-probes/probe-grpc{1..6}.ts`.

## Question 1 — What Go gRPC facts exist and do they pair with anything?

`bridge-extract-langs.ts:325-331` (Go `conn.Invoke`/`NewStream`) emits an
`http-contract` **requests** fact. Probe `probe-grpc1.ts`:

```
go grpc: 1
  http-contract/requests key="POST /hello.Hello/SayHello" src=go
    from=symbol:call to=route:/hello.Hello/SayHello
    witness=go grpc conn.Invoke("/hello.Hello/SayHello")
```

The protobuf lane emits only `schema-contract` **defines** facts keyed
`<Service>.<Rpc>` (`Hello.SayHello`) and message facts (`bridge-extract-schema.ts:351-379`).
`pairBridgeFacts` self-pairs `schema-contract` only (`bridge-contract.ts:476-478`) and
`http-contract` requires defines × requests (`:484-489, 526-533`). Probe `probe-grpc1.ts`
`pairBridgeFacts(go + proto)` = **0 links**. Confirmed: **a Go gRPC request currently pairs
with NOTHING**, and the same is true for a Rust tonic client. The Go path `/hello.Hello/SayHello`
contains the proto package `hello` + service `Hello`; nothing emits it as a route definition.

## Question 2 — Design: protobuf emits an http-contract `defines` per rpc

Grammar probe `probe-grpc1.ts` / `probe-grpc6.ts`:

- `package` is a real node: `package acme.greet.v1;` → `package` with child
  `full_ident:acme.greet.v1` (`childNodes` / `childForFieldName` both work; text after
  `package` = full dotted name).
- `service` has `service_name` child; `rpc` has `rpc_name` child (already used at
  `bridge-extract-schema.ts:354-358`).
- `normalizeBridgeRoutePath("/hello.Hello/SayHello")` → `/hello.Hello/SayHello` (2 segments,
  no `{`,`<>`,`:`, so untouched) and `routeContractKey("POST", …)` → `POST /hello.Hello/SayHello`.
  **Important:** the path is *not* split/collapsed; the whole first segment is one path segment,
  so `routeKeyMatches` is exact-segment. Assertion probes: qualified-vs-bare `routeKeyMatches`
  = **false**; `pairBridgeFacts` with the proposed `http-contract` defines (key
  `POST /hello.Hello/SayHello`, `sourceLanguage: "protobuf"`) + Go request pairs **1:1**
  (`defineLanguage: "protobuf"`, `requestLanguage: "go"`), because `differentFamily` is
  protobuf ≠ go.

**Verdict A (proto side, YES):** the .proto extractor should emit one extra
`http-contract` `defines` fact per rpc. Route construction:
`"/" + (pkg ? pkg + "." : "") + serviceName + "/" + rpcName`, method `POST`.
When a `package` declaration exists use `/<pkg>.<Service>/<Rpc>`, else `/<Service>/<Rpc>`.
This is the same spelling gRPC's wire path uses (`/pkg.Service/Rpc`), and it is what Go's
`Invoke` carries. Keep the existing `schema-contract` rpc fact unchanged (it still feeds
the schema plane); add the `http-contract` fact **alongside** it, not instead.
The `schema-contract` self-pair means it can never link cross-language, so the extra fact
is the only cross-language carrier.

**Consequence of a package in the .proto (important):** a Rust tonic source has no `package`
token, so a Rust client/server fact can only honestly carry a bare `/<Service>/<Rpc>`.
Probe `probe-grpc5.ts` shows `routeKeyMatches("POST /hello.Hello/SayHello", "POST /Hello/SayHello")`
= false — so with the package-qualified proto route the Rust bare key **will not pair**.
Two options, and only the second is honest:
(a) emit the bare route for Rust and accept that a proto WITH `package` does not pair to Rust
    (matches the proto's own package-qualified Go path only if Go also passed a qualified path
    — Go does, so proto↔Go pairs, proto↔Rust does not);
(b) add a bounded gRPC-key fallback matcher so a qualified `/<pkg>.<Service>/<Rpc>` matches a
    bare `/<Service>/<Rpc>` **only** when both keys are 2-segment gRPC-shaped (second segment
    starts uppercase = RPC, first segment's last dotted component starts uppercase = Service)
    and the RPC parts are equal. Probe `probe-grpc5.ts` shows this matches
    `hello.Hello/SayHello` ↔ `Hello/SayHello`, rejects REST `/api/users` ↔ `/v2/users`, and
    rejects `/Users/list` ↔ `/Admin/list` (guards against a REST path with uppercase segments).
    Recommendation: **do (b)** at the pairing site only (do not change `routeKeyMatches`), or
    alternatively emit the proto fact's `method`/route as bare when the service has a package
    and let the service-name-only match be the rule — but (b) is exact and bounded.

**Minimal diff (proto side):** in `extractProtobufFacts` (`bridge-extract-schema.ts:329`),
before/at the `if (n.type === "service")` branch (`:351`), read the package once from the
root's `package` node (`full_ident` child text), then for each rpc push:
```ts
out.push({
  mechanism: "http-contract", role: "defines", evidenceKind: "ast", certainty: "declared",
  from: { kind: "file", name: filePath, file: filePath, line: lineOf(rpc) },
  to: { kind: "route", name: grpcRoute, method: "POST", file: filePath, line: lineOf(rpc) },
  contractKey: routeContractKey("POST", grpcRoute) ?? undefined,
  witness: `protobuf rpc ${grpcRoute}`,
  line: lineOf(rpc), sourceLanguage: lang,
})
```
where `grpcRoute = "/" + (pkg ? pkg + "." : "") + serviceName + "/" + rpcName`.
`sourceLanguage: lang` is `protobuf` (family differs from go/rust).

## Question 3 — Rust tonic server + client extraction

AST probes `probe-grpc2.ts` / `probe-grpc4.ts`:

- Server: `impl_item` has `trait = type_identifier:Hello` and `type = type_identifier:HelloService`;
  fn children are `function_item` with `name: say_hello`, `list_items`.
- Client: `call_expression` callee is `field_expression` with `field = say_hello`, `value =
  identifier:c`; parameter is `parameter` with `type = reference_type:&mut HelloClient<Channel>`;
  let-binding `let mut cli = HelloClient::connect("http://x").await?`.
  The service name is derivable from the client type `HelloClient` → strip trailing `Client`
  → `Hello`; from the param/let type text. RPC name = field name `say_hello` →
  snake→Pascal `SayHello`.
- Today both produce **0 facts** (probe-grpc2): no tonic code paths in `extractRustRequests`
  or the FFI/route extractors. A tonic-generated file emits only its banner `generated-code`
  fact (probe-grpc2 "tonic generated client": 1 fact, and no route/RPC fact even though the
  generated body has `GrpcMethod::new("hello.Hello", "SayHello")` and
  `PathAndQuery::from_static("/hello.Hello/SayHello")`).

Contract key format decision: `POST /<Service>/<Rpc>` (bare service), method `POST`,
contractKey `routeContractKey("POST", "/Service/Rpc")`. The package is not knowable from
Rust source in general (it appears only inside generated code, if the file exists); a
tonic-generated file could carry it via `GrpcMethod::new("<pkg>.<Service>", "<Rpc>")`, but
that is generated output, not the user's server/client source. So bare is the honest key for
hand-written Rust. Consequence: without the gRPC matcher (Question 2 option b), a
proto-with-`package` file will **not** pair with a Rust client/server; with the bounded
matcher it pairs.

Minimal diff (Rust side), in `extractRustRequests` or a new `extractRustGrpc` dispatched at
`bridge-extract.ts:149-153`:
1. Server: walk `impl_item` whose `trait` field text is a single identifier (the service) and
   whose body has `#[tonic::async_trait]` (or any `impl <Service> for <Type>` with tonic in
   scope); for each `function_item` name, snake→Pascal → rpc, emit
   `http-contract` `defines` `POST /<Service>/<Rpc>` from the impl file/line with `to: route`,
   `contractKey: routeContractKey("POST", "/Service/Rpc")`, `sourceLanguage: "rust"`.
2. Client: collect `clientVars` whose type text matches `([A-Z]\w*)Client\s*<` (parameter
   `type` node text and let initializer `...Client::connect`); for each `call_expression`
   on such a receiver whose field is not `connect`, emit `http-contract` `requests`
   `POST /<Service>/<Rpc>` with the rpc = snake→Pascal(field). Caller from the enclosing
   `function_item` (existing helper pattern).
3. Optionally also read `GrpcMethod::new("pkg.Service", "Rpc")` / `PathAndQuery::from_static`
   in generated tonic files to get the qualified route (helps the package case).
Note: this must not collide with `extractRustRequests`'s HTTP client arms — `HelloClient`
is not in the current `clientVars` set (`isClientInit` matches reqwest/hyper/surf/isahc
`Client`, not `*Client<`), so a separate tonic pass is cleaner.

## Question 4 — What can be proven end-to-end with a tiny sqlite fixture through `pairBridgeFacts`

Proven with `probe-grpc3.ts` (a real `pairBridgeFacts` call, not a simulation of pairing):

- **Go gRPC request ↔ proto http-contract defines**: YES. With the proposed proto fact
  `http-contract/defines POST /hello.Hello/SayHello` (sourceLanguage `protobuf`) and the
  existing Go `http-contract/requests POST /hello.Hello/SayHello` (`go`), `pairBridgeFacts`
  returns one link `{mechanism:"http-contract", defineLanguage:"protobuf",
  requestLanguage:"go", cardinality:"1:1"}`. This needs only the one proto-side change
  (no pairing-rule change), for the package-qualified case where Go carries the package.
- **Rust tonic request ↔ proto defines**: only with the bounded gRPC matcher (Question 2
  option b); probe-grpc5 shows `pairBridgeFacts` returns `[]` under the current
  `routeKeyMatches` for qualified-proto vs bare-Rust, and the patched matcher returns
  `{protobuf ↔ rust, match:"grpc"}`. Server `defines` (Rust) pairs similarly against a
  proto/other-language request; note `defines` × `requests` only, so a Rust server's
  `defines` pairs with a Go/Rust client's `requests` on the same key.
- **Current code (no changes)**: proto schema-contract only + Go request = **0 links**
  (probe-grpc3 "current schema-contract only": []).

Exact code locations for the minimal diff:
1. `src/ast/bridge-extract-schema.ts:329-379` (`extractProtobufFacts`): read root `package`
   (`full_ident` child of the `package` node, text after `package`), push the extra
   `http-contract` defines per rpc beside the existing `schema-contract` fact.
2. `src/ast/bridge-extract.ts:149-153` (Rust dispatch): add `extractRustGrpc(root, filePath,
   facts)`.
3. `src/ast/bridge-contract.ts:526-533` (`pairBridgeFacts` http-contract arm): add the
   bounded `grpcKeyMatches` fallback (2-segment, uppercase RPC + uppercase service leaf)
   OR accept the package mismatch; plus a gate case in `verify-bridge-schema.mts`
   (proto package + Go Invoke link) and `verify-bridge-langs.mts` (tonic server/client),
   and update `docs/analyzers/rust.md:269-272` (currently states tonic/gRPC not covered).
   Also note `verify-bridge-schema.mts:199` asserts `protoFacts.length === 2` for a
   service+message fixture with **no package** — adding one http-contract fact per rpc
   changes that count to 3; those assertions must be updated to filter by mechanism
   (`protoFacts.filter(f => f.mechanism === "schema-contract")`) rather than total length.

## Probe evidence (verbatim)

```
# probe-grpc1: go grpc fact exists; proto facts are schema-contract only; pairing = 0
http-contract/requests key="POST /hello.Hello/SayHello" src=go
schema-contract/defines key="Hello.SayHello" src=protobuf
pairBridgeFacts(go + proto): 0 []
route normalize "/hello.Hello/SayHello" -> "/hello.Hello/SayHello" key: POST /hello.Hello/SayHello

# probe-grpc3: proposed proto http-contract defines pairs with Go request (real pairBridgeFacts)
pairs with proposed proto http-contract defines: [
  { "mechanism": "http-contract", "contractKey": "POST /hello.Hello/SayHello",
    "defineFactId": "proto0", "requestFactId": "go0",
    "defineLanguage": "protobuf", "requestLanguage": "go", "cardinality": "1:1" } ]
pairs with BARE proto route: []
pairs with current schema-contract only: []

# probe-grpc5: current routeKeyMatches qualified vs bare = false; bounded grpc matcher = true
current routeKeyMatches qualified vs bare: false
proposed grpcMatches qualified vs bare: true
guard: REST /api/users vs /v2/users: false
guard: REST /Users/list vs /Admin/list: false

# probe-grpc2: tonic server impl and client call emit 0 facts today
## server impl: 0
## client call: 0
## tonic generated client: 1 (only generated-code banner)
# probe-grpc4: AST shapes
impl.trait = type_identifier:Hello ; impl.type = type_identifier:HelloService
fn: say_hello
call field: "c.say_hello" -> field: say_hello value: identifier:c
param "c: &mut HelloClient<Channel>" type: reference_type:&mut HelloClient<Channel>
```
