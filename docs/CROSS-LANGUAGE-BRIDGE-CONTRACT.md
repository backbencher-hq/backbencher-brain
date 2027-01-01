# Cross-language bridges — the two-plane model

`bb` records cross-language hand-offs (an HTTP route and its client, a Flutter
channel and its host handler, an FFI declaration and its native definition, a
spawned script, a generated artifact and its schema) as **bridge facts**, kept in
a plane of their own rather than as fake call edges. This page is the feature
doc: what a bridge is, the closed mechanism vocabulary, the languages that emit
facts, how to read them, and the gates that hold the claim to the code.

## Two planes

A cross-language hand-off is not a call edge. It is a contract between two sides
(a route, a channel+method, an ABI name, a script path, a generated artifact).
`bb` therefore stores two different things:

1. **Resolved symbol edges — `brain_relationship`.** A binding the resolver
   proved from syntax to a declaration. Cross-language is an attribute of the two
   endpoints (`is_cross_language = 1`), never evidence about the binding. Read
   them with `bb_cross_language` (`facts`, `memberFacts`) and `bb_graph`.
2. **Bridge facts — `brain_bridge_fact` + `brain_bridge_link`.** Analyzer-emitted
   facts about a contract; the shared pairing pass joins two facts on their
   contract key and writes a link. A link is a contract relationship, not a
   synthetic call edge, and it never invents a symbol endpoint to look like one.

The old central writer that turned name/fixture coincidences into synthetic
`uses` rows is **retired by default**: `deriveBridgeEdges` suppresses a legacy
`brain_relationship` row only when the two-plane model already links the same
mechanism + file pair, so a pair the extractor does not cover still keeps its
legacy row. `BB_XL_RETIRE_SYNTHETIC=0` opts out.

## The closed mechanism vocabulary

`BRIDGE_MECHANISMS` in `src/ast/bridge-contract.ts` is a closed set. A fact uses
one of these, never a free-text label and never `name-resolution` (a name match
is not a bridge).

| mechanism | evidence | granularity |
|---|---|---|
| `import-path` | the source file's own import row names the target FILE | file → file |
| `include-chain` | the target is reachable through a chain of the source's own includes | file → file |
| `ffi` | P/Invoke, JNI, cgo, ctypes, napi, wasm, `extern "C"`, `@_cdecl`, `#[no_mangle]` | symbol ↔ native symbol (same ABI name) |
| `abi-link` | a built artifact's symbol table: shared-library exports, JNI `RegisterNatives` | symbol ↔ native symbol |
| `subprocess` | a spawn argument literal resolves to an in-project script/file | caller symbol → script file |
| `http-contract` | a route DEFINED (method + path → handler) and a request ISSUED (caller → method + path) | route ↔ handler / caller |
| `generated-code` | a generated artifact and the schema/source it came from | file → file |
| `platform-channel` | Flutter/Dart `MethodChannel('name').invokeMethod('m')` ↔ Kotlin/Swift/ObjC/Java `setMethodCallHandler` handling `m` on the same channel | channel+method |
| `message-contract` | a Kafka topic / SQS queue / Redis channel / event name shared across services | key-based |
| `schema-contract` | OpenAPI/GraphQL SDL/.proto/JSON Schema and its implementer/consumer | key-based |

Each fact also declares:

- `role`: `defines` / `requests` / `binds` / `spawns` / `generates` / `imports`
- `evidenceKind`: `ast` / `import-row` / `marker-comment` / `regex-fallback`
  (the vocabulary admits `regex-fallback` for legacy/opaque formats; the shipped
  extractors emit AST-node facts only)
- `certainty`: `declared` / `resolved` / `derived` / `candidate`

`bridgeFactRefusal()` enforces the rules that make a fact admissible: the
mechanism, evidence kind, certainty and role must be declared; the pairing
mechanisms `http-contract`, `platform-channel`, `ffi`, `message-contract` and
`abi-link` must carry a non-empty `contractKey`; and a fact grounded only in a
shared name must be `certainty: "candidate"` and never pairs.

## Cardinality — measured, never assumed

The pairing pass joins facts on their contract key, so cardinality falls out of
the data:

| mechanism | shape | example |
|---|---|---|
| `ffi` / `abi-link` | 1↔1 (unique ABI name) | C# `[DllImport("native")] add_numbers` ↔ C `add_numbers` |
| `subprocess` | many callers → one script | several functions spawn `tool.py` |
| `generated-code` | one schema → many outputs | `x.proto` → `x_pb2.py`, `x.pb.go`, `X.cs` |
| `http-contract` | many-to-many | one route, several handlers, several call sites |
| `platform-channel` | one channel → two hosts | one Dart call ↔ Kotlin handler AND Swift handler |
| `import-path` / `include-chain` | file → set of reached files | a C translation unit → transitive headers |

A `brain_bridge_link` row carries `cardinality` (`1:1` when one cross-family pair
shares the key, `M:N` when several do). Only facts in **different language
families** pair (`tsx` folds to `typescript`, `jsx` to `javascript`); a
same-family hand-off is the ordinary resolver's business and creates no link.
Pairing rules per mechanism: `http-contract` and `platform-channel` match
define/request by route predicate or channel key; `ffi` / `abi-link` pair
symmetric `binds` facts on the ABI name; `message-contract` pairs
define × request on the topic key; `subprocess`, `import-path`, `include-chain`,
`generated-code` self-pairs from → to. `schema-contract` is a JOIN: a schema `defines` fact and
a consumer `requests` fact share the contract key (and schema route definitions join
http-contract requests through the route predicate).

## Language clusters — the must-not-miss rule

`LANGUAGE_CLUSTERS` in `bridge-contract.ts` encodes real stacks. A project's
presence of a cluster trigger language puts the whole cluster in scope, so a
present language is **named** rather than left looking like "no bridges exist".
Two different questions are reported separately:

- `languagesWithoutFacts` — present languages that emitted no bridge fact of
  their own (a target language that only RECEIVES facts, like css in an
  html→css link, is listed here and is not a gap);
- `clusters[].missingLanguages` — present cluster languages with **no hand-off
  at all**: no fact of their own AND no participation in any link on either
  side. A language that receives a link counts as covered.

This is a coverage checklist, not an allowlist: the contract still requires a
witness for every pair.

| cluster | languages (triggers in bold) | mechanisms |
|---|---|---|
| flutter-mobile | **dart**, **kotlin**, **swift**, objective-c, java, c, cpp, groovy | platform-channel, ffi, abi-link, generated-code, subprocess, schema-contract |
| flutter-verification | **dart**, **python**, typescript, javascript, bash | subprocess, http-contract, generated-code |
| nextjs-fullstack | **typescript**, **javascript**, **tsx**, **jsx**, html, css, scss, graphql, json | http-contract, import-path, generated-code, schema-contract, platform-channel |
| web-backend | **python**, **java**, **kotlin**, **go**, **csharp**, **php**, **ruby**, **rust**, typescript, javascript | http-contract, schema-contract, message-contract, generated-code |
| jvm-interop | **java**, **kotlin**, **scala**, **groovy** | ffi, platform-channel, abi-link, subprocess, generated-code |
| native-bridge | **c**, **cpp**, **rust**, **go**, **swift**, **objective-c**, **csharp**, python, java, kotlin, dart | ffi, abi-link, include-chain, generated-code |
| idl-codegen | **protobuf**, **graphql**, json, yaml, typescript, javascript, python, go, java, kotlin, csharp, cpp, c, ruby, dart, swift, rust | generated-code, schema-contract, http-contract |
| node-tooling | **typescript**, **javascript**, python, bash, groovy, java | subprocess, import-path, http-contract, generated-code |

## What is extracted, by language

Facts are extracted from the tree-sitter AST, never with regexes over source
text. The engine runs the shared extractor (`bridge-extract.ts`) plus three
extension lanes, all deduplicated at the entry point, and also runs the shared
extractor over `<script>` blocks embedded in Vue/Svelte SFCs and HTML (with line
numbers shifted to the host file).

- **Shared extractor** (`bridge-extract.ts`): TypeScript/JavaScript/TSX/JSX
  (routes, HTTP requests, platform channels, subprocess, FFI, decorator routes,
  Node addons, generated-code banners, import-path), Python (routes — Flask, FastAPI,
  Starlette Route/WebSocketRoute, Django path()/urlpatterns, Flask add_url_rule, Django
  Ninja add_router, aiohttp RouteTableDef; HTTP requests incl. requests/httpx/aiohttp sessions
  and gRPC *Stub calls; subprocess incl. os.popen/exec*/spawn*; FFI incl. ctypes/cffi and
  PyInit_*/pybind11 abi-link; import-path incl. bare-dot relatives, star, import_module and
  `_pb2` generated artifacts), Dart (platform channels), Java (Spring/JAX-RS routes, JNI,
  HTTP clients, message contracts), Kotlin (platform channels, decorator routes,
  message contracts), Swift (platform channels), Go (routes), C/C++ (`extern "C"`
  functions), C# (DllImport keyed on EntryPoint, decorator routes), Rust (routes, requests,
  subprocess, FFI, gRPC, message-contract, generated-code).
- **`bridge-extract-langs.ts`**: Go (routes, HTTP, cgo FFI, subprocess, gRPC),
  Swift (`@_cdecl`/`@_silgen_name`/`@objc` FFI, URLSession, Process),
  Objective-C (C FFI, NSURLSession), Julia (`ccall`, `run`), PHP (curl/Guzzle/
  `file_get_contents`, `FFI::cdef`), Ruby (Net::HTTP/Faraday/RestClient,
  system/exec/spawn, `attach_function`), Lua (`os.execute`/`io.popen`,
  `ffi.load`), Zig (`export fn`, `@cImport`, `std.process`), Nim (`cdecl`/
  `exportc`, `execCmd`), Groovy & Scala (subprocess, Kafka send), C/C++
  (`std::system`/`popen`, `extern "C"` exports), C# (`Process.Start`).
- **`bridge-extract-schema.ts`**: `schema-contract` defines from OpenAPI/Swagger
  JSON+YAML, GraphQL SDL, and protobuf (`service`/`rpc`, `message`);
  `generated-code` from non-TS generator banners (`source:`/`generated from` +
  marker) and filename conventions (`_pb2.py`, `_pb2_grpc.py`, `.pb.go/.ts/.js/
  .cs`, `.g.cs`, `.Designer.cs`, `.g.dart`, `.freezed.dart`, `.mocks.dart`).
- **Web associations (HTML/CSS/SCSS, shared extractor)**: an HTML document's
  `<link rel=stylesheet|preload|modulepreload|icon|manifest|prefetch href>`,
  `<script src>`, `<img src|srcset>`, `<source src|srcset>`, `<video src|poster>`,
  `<audio>`, `<track>`, `<embed>`, `<iframe>/<frame>` and `<object data>` name an
  in-project file → one `import-path` fact; the same carriers are read from Vue/Svelte
  SFCs (`<script src>`, `<style src>`, `<img src>`), and CSS/SCSS `@import` / `@use`
  literals emit stylesheet → stylesheet `import-path` facts. Only in-project paths are
  emitted (a scheme, `//`, absolute root, or unknown extension is skipped). `inferLanguageFromFile`
  maps html/css/scss/vue/svelte so an html→css or html→js fact links across families.
- **`bridge-extract-broker.ts`**: `message-contract` producer/consumer for
  TS/JS, Python, Go, Rust and C# broker APIs with literal topics (consumer =
  defines, producer = requests); `abi-link` for built-artifact tables (JNI
  `RegisterNatives`, `__declspec(dllexport)` / `visibility("default")` exports).
  `.def` has no grammar in the engine and is a documented skip.

Shared helpers live in `bridge-ast-util.ts`; nothing re-implements them. The
indexer stores the facts and runs `pairStoredBridgeFacts` (the only writer of
`brain_bridge_link`) after the cross-language phase on full indexes and at the
end of bounded post-processing.

## Reading bridges

- **`bb_cross_language`** returns the stored bridge facts and links that touch a
  symbol in its `bridge` section, kept separate from the resolved-edge `facts`:
  `bridge.facts` (rows whose `from_name` is the symbol or whose `source_file` /
  `from_file` is one of the symbol's copies), `bridge.links` (links whose
  define/request fact is one of the shown facts), `bridge.declaredAbsent` /
  `bridge.absenceNote`, and `bridge.clusterCoverage` (the activated clusters,
  present/covered/missing languages, `languagesWithoutFacts`, `factsByMechanism`,
  `linkCount`, and `available` — false, not zero, on a store written before the
  bridge tables existed). See [`BB_CROSS_LANGUAGE.md`](./BB_CROSS_LANGUAGE.md).
- **`bb bridges [dir] [--json]`** is the one-command project report: facts and
  links by mechanism, links by mechanism + cardinality, activated clusters with
  covered and MISSING languages, and the project-wide languages without bridge
  facts. A store with no bridge tables reports `available: false` with `null`
  counts (not established, never zero); an unindexed project exits non-zero.
- **Editor hover** renders the same stored bridge facts in a separate **bridge
  facts** section.
- **Opt-in traversal.** `bb_graph` and `bb_impact` accept `includeBridges: true`
  (default false — the call graph stays clean). `bb_graph` emits
  `relationshipType: "bridge"` edges carrying `bridgeLinkId`, `bridgeMechanism`,
  `contractKey`, `cardinality`, `bridgeEndpoint`, `bridgeWitness` and
  `bridgeFactLine`, counted under `summary.edgesByType.bridge` and
  `summary.bridgeEdges`. `bb_impact` returns a separate `bridgeDependents` array,
  never mixed into `impact`. Both declare whether the bridge plane was searched
  (`bridgesIncluded` / `bridgeDeclaration`) and how many stored links were not
  emitted (`bridgeEdgesExcluded`: `notSearched`, `noMatchingLink`,
  `bridgesInStore`, `bridgesNotEmitted`, `storeReadable`), so `0` is never read
  as "no bridges exist".

## Gates (all in `npm run test:xl`)

`verify-bridge-contract.mts` (33), `verify-bridge-langs.mts` (54),
`verify-bridge-schema.mts` (80), `verify-bridge-broker.mts` (36),
`verify-graph-bridges.mts` (17), `verify-cli-bridges.mts` (19),
`verify-bridge-flow.mts` (45 — the end-to-end fixture walk through the stored
tables, `bb_cross_language`, hover, graph, impact and idempotent re-index),
`validation/tools/bb_cross_language/verify-bridge-plane.ts` (10),
`validation/cross-language-fixtures/routes/verify.mts` (24/24 client calls
linked), and `verify-rvb1-3-bridges.mts` (11). The fixture stack at
`validation/cross-language-fixtures/bridge-contract/` indexes to links across
dart↔kotlin/swift, python↔typescript, csharp↔c, rust↔typescript/c, and more;
comment/string text produces no fact and a same-family collision creates no link.

## The shared pieces (do not re-implement per language)

- `bridge-contract.ts`: vocabulary, `BridgeFact`, `normalizeBridgeRoutePath`,
  `routeContractKey`, `routeKeyMatches`, `LANGUAGE_CLUSTERS`, `clustersInScope`,
  `expectedBridgeLanguages`, `bridgeFactRefusal`, `pairBridgeFacts`.
- `bridge-extract.ts` + the three extension lanes: the AST extractors.
- `bridge-pairing.ts`: `pairStoredBridgeFacts` — the only writer of
  `brain_bridge_link`.
- `src/lsp/bridge_facts.ts`: the one read surface (`storedBridgeFactsForSymbol`,
  `bridgeClusterCoverage`) shared by `bb_cross_language` and the editor hover.
- `src/brain/bridge-links.ts`: the `brain_bridge_link` read door.


## Wave 6 — residual Python shapes (2026-12-31)

Added to the shared extractor and gated in `script/xl/verify-bridge-contract.mts` (67 checks):

- **Starlette** `Route(path, handler, methods=[...])` (GET default; `methods` list honoured) and
  `WebSocketRoute(path, ws)` (`WS` method marker).
- **Django** `path("route/", view)` / `re_path` inside `urlpatterns` (converters `<int:pk>` →
  `{}`; `include(...)` skipped because it names another URLconf; a `re_path` regex with
  metacharacters is refused rather than fabricated into a path).
- **Flask** `app.add_url_rule(path, endpoint, view, methods=[...])` (handler from the third
  positional argument or `view_func=`; the endpoint string is never the symbol).
- **Django Ninja** `api.add_router("/api/", router)` composes the router's decorated routes
  under the prefix (same mount graph as FastAPI `include_router`).
- **aiohttp** `web.RouteTableDef` + `@routes.get(...)` (decorator arm already reads it; gated).
- **subprocess**: `os.popen`, `os.exec*`, `os.spawn*` script literals resolve to the script
  token and language; `shutil.which` is a path probe, not a spawn, and emits nothing.
- **gRPC Python clients**: `stub = pkg_pb2_grpc.UserServiceStub(channel)` then
  `stub.GetUser(...)` emits an `http-contract` request `POST /UserService/GetUser`; the proto
  side emits `POST /<pkg>.UserService/GetUser` and `grpcKeyMatches` pairs the two.
- **Ruled / documented**: Cython `.pyx`/`.pxd` stay unrouted (no grammar; no verifiable
  `.pyx → .c` banner convention); `.pyi` is Python (same family, no generated-code convention);
  `PyMethodDef` names and pybind11 `m.def` are Python-visible attributes, not ABI symbols (the
  underlying exported C function is the `ffi` fact); pydantic/dataclass classes are not
  cross-language schemas; Celery task names have no foreign counterpart; `ctypes.WinDLL`/`dll`
  are already accepted by the FFI constructor rule and pair only when a native counterpart
  exists.

Measurements and sample truth verification: `validation/cross-language/PYTHON-R6-MEASUREMENTS.md`.


## Wave 7 — Python residuals and the Cython decision (2026-12-31)

- **Shell-quoted spawns** (`sh -c 'python3 tools/x.py'`, `exec('sh -c "python3 tools/x.py"')`):
  the shell quote is stripped from the script token before the extension test, so the spawn
  resolves to the file with its language (gate: quoted `sh -c` check).
- **JS `-m` module spawn** (`spawn("python3", ["-m", "pkg.mod"])`): resolves to `pkg/mod.py`
  with `targetLanguage: "python"`, the same rule the Python subprocess arm applies.
- **ctypes `cdll.LoadLibrary` / `windll.LoadLibrary`** (and `LoadLibrary(ctypes.util.find_library('c'))`):
  the dotted-LoadLibrary constructors now create the library variable, so their bound native
  symbols become `ffi` facts (`ansible` `user.py` `getspnam`, `display.py` `wcwidth`/
  `wcswidth`). A library that comes from a variable or `None` (`CDLL(lib_path)`, `CDLL(None)`)
  stays fact-less — no static library name, no guess.
- **Django `include("blog.urls")`** (and `include(("api.urls", "api"))`): emits a file-level
  `import-path` (`blog/urls.py`, `api/urls.py`); a bare non-module name is refused;
  `include()` is still not a route path.
- **Cython `.pyx` / `.pxd` — decided, not extracted.** `detectLanguageFromPath` returns `null`
  for both, `ASTEngine.parseTree` throws `Unsupported file type`, and the indexer admits files
  only through that router, so there is no tree, no `brain_file` row and no `brain_symbol` row
  for a `.pyx`/`.pxd`. A text/line scan would be a new non-AST evidence class for a format the
  Python grammar cannot represent (59 of 60 sampled `.pyx` carry ERROR nodes), and the shipped
  extractors are AST-node facts only. The bridge plane therefore leaves `.pyx` FFI/hand-offs
  as a declared coverage gap; the cython corpus's Python `.py` files (1,715 import-path, 2
  subprocess) and its C/C++ files (108 exported `ffi` facts) are fully measured.
  Measurements: `validation/cross-language/PYTHON-R7-MEASUREMENTS.md`.
