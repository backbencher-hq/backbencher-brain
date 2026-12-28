# Cross-language bridge contract — the shared model every analyzer lane follows

Status: **live in code** as of this change. Shared model + gate live in `src/ast/bridge-contract.ts`,
`src/ast/bridge-extract.ts`, `src/ast/bridge-pairing.ts`, the `brain_bridge_fact` /
`brain_bridge_link` tables, and `script/xl/verify-bridge-contract.mts`.

This is the document to hand to every analyzer lane. It is a CONTRACT, not a narrative.

## The two planes (why)

A cross-language hand-off is NOT a call edge. It is a contract between two sides (a route, a
channel+method, an ABI name, a script path, a generated artifact). The previous implementation
wrote synthetic `uses` rows into `brain_relationship` and marked existing rows from file-level
imports, which made the graph claim calls that never happened. Measured on the reference store:
57/57 flagged rows touched fixtures/scripts; 669/681 Vue rows were labelled `import-path` while
still carrying `bindingBasis: name-only`.

So the model has two planes:

1. **Resolved symbol edges — `brain_relationship` (unchanged).** A binding the resolver proved.
   Cross-language is an attribute of the two endpoints, never evidence about the binding.
2. **Bridge facts — `brain_bridge_fact` + `brain_bridge_link` (new).** Analyzer-emitted facts
   about a contract; the shared pairing pass joins two facts on their contract key.

## What an analyzer lane emits

`ParseResult.bridgeFacts?: BridgeFact[]` (the engine already forwards whatever the analyzer
attaches; `pool-worker` forwards it too; `storeResults` stores it).

```ts
interface BridgeFact {
  mechanism: BridgeMechanism   // closed vocabulary below
  role: "defines" | "requests" | "binds" | "spawns" | "generates" | "imports"
  evidenceKind: "ast" | "import-row" | "marker-comment" | "regex-fallback"
  certainty: "declared" | "resolved" | "derived" | "candidate"
  from: BridgeEndpoint         // { kind: "symbol"|"file"|"route"|"external", name, file?, line?, method? }
  to: BridgeEndpoint
  contractKey?: string         // REQUIRED for pairing mechanisms
  witness?: string             // the literal / decorator / specifier that proves it
  line?: number                // the site line, not the declaration
  sourceLanguage?: string
  targetLanguage?: string
}
```

**Rules enforced by `bridgeFactRefusal()` (the store and the gate enforce them):**

- `mechanism` must be in the closed vocabulary; `evidenceKind`, `certainty`, `role` must be declared.
- `http-contract`, `platform-channel`, `ffi`, `message-contract`, `abi-link` MUST carry a `contractKey`.
- An AST-derived fact must come from a syntax node (a string literal in a comment must not produce one).
- `evidenceKind: "regex-fallback"` facts are admissible for legacy/opaque formats only and must be
  reported as candidates; they never render as `import_evidence`.
- No bare-name match becomes a cross-language link. If the only evidence is a shared name, the fact
  must be `certainty: "candidate"` and must not pair.

## Closed mechanism vocabulary

| mechanism | evidence | granularity |
|---|---|---|
| `import-path` | source file's own import row names the target FILE | file → file |
| `include-chain` | target reachable via a chain of the source's own includes | file → file |
| `ffi` | P/Invoke, JNI, cgo, ctypes, napi, wasm, `extern "C"`, `@_cdecl`, `#[no_mangle]` | symbol ↔ native symbol (same ABI name) |
| `abi-link` | built artifact symbol table (shared library export) | symbol ↔ native symbol |
| `subprocess` | spawn argument literal resolves to an in-project script/file | caller symbol → script file |
| `http-contract` | route DEFINED (method + path → handler) and request ISSUED (caller → method + path) | route ↔ handler / caller |
| `generated-code` | generated artifact → schema/source (`generatedFrom`) | file → file |
| `platform-channel` | Flutter/Dart `MethodChannel('name').invokeMethod('m')` ↔ Kotlin/Swift/ObjC/Java `setMethodCallHandler` handling `m` on the same channel | channel+method |
| `message-contract` | Kafka topic / SQS queue / Redis channel / event name | key-based |
| `schema-contract` | OpenAPI/GraphQL SDL/.proto/JSON Schema and its implementer/consumer | key-based |

## Cardinality — measured, never assumed

The pairing pass uses contract keys, so cardinality falls out:

| mechanism | shape | example |
|---|---|---|
| `ffi` / `abi-link` | 1↔1 (unique ABI name) | C# `[DllImport("native")] add_numbers` ↔ C `add_numbers` |
| `subprocess` | many callers → one script | several functions spawn `tool.py` |
| `generated-code` | one schema → many outputs | `x.proto` → `x_pb2.py`, `x.pb.go`, `X.cs` |
| `http-contract` | **many-to-many** | one route, several handlers, several call sites |
| `platform-channel` | **one channel → two hosts** | one Dart call ↔ Kotlin handler AND Swift handler |
| `import-path` / `include-chain` | file → set of reached files | C translation unit → transitive headers |

A `brain_bridge_link` row carries `cardinality` (`1:1` when one cross-family pair; `M:N` otherwise).

## Language clusters — the must-not-miss rule

`LANGUAGE_CLUSTERS` in `bridge-contract.ts` encodes real stacks. A project's presence of a
cluster language puts the whole cluster in scope; the pairing report lists every present language
that emitted no fact (`languagesWithoutFacts`, `clusters[].missingLanguages`). Key clusters:

- **flutter-mobile**: dart + kotlin/swift/objc/java + c/cpp/groovy — platform channels, FFI, codegen.
- **flutter-verification**: dart/python/typescript/javascript/bash — subprocess, HTTP.
- **nextjs-fullstack**: ts/js/tsx/jsx + html/css/scss + graphql/json — HTTP, import, codegen, schema.
- **web-backend**: frontend ↔ python/java/kotlin/go/csharp/php/ruby/rust — HTTP, message, schema.
- **jvm-interop**: java/kotlin/scala/groovy — FFI, platform channels, subprocess.
- **native-bridge**: c/cpp/rust/go/swift/objc/csharp/python/java/kotlin/dart — FFI, ABI, includes.
- **idl-codegen**: protobuf/graphql/json/yaml + consumers — generated, schema, HTTP.
- **node-tooling**: ts/js/python/bash/groovy/java — subprocess, import, HTTP.

This is a coverage checklist, not an allowlist. The contract still requires a witness for every pair.

## The lane's job (small)

1. In the language analyzer, detect the constructs the vocabulary covers and attach `bridgeFacts`
   on the ParseResult (or rely on `bridge-extract.ts` which already handles TS/JS/Python/Dart/
   Kotlin/Java/Swift/C/C++/C# basics).
2. Run: `npx tsx script/xl/verify-bridge-contract.mts` (gate; must pass).
3. Report: facts by mechanism, and the cluster languages present with no facts.
4. Do NOT add regexes over source text; use the tree-sitter AST. Do NOT write synthetic
   `brain_relationship` rows.

## The shared pieces (do not re-implement per language)

- `bridge-contract.ts`: vocabulary, `BridgeFact`, `normalizeBridgeRoutePath`, `routeContractKey`,
  `routeKeyMatches`, `LANGUAGE_CLUSTERS`, `clustersInScope`, `expectedBridgeLanguages`,
  `bridgeFactRefusal`, `pairBridgeFacts`.
- `bridge-extract.ts`: shared AST extractor for the constructs above.
- `bridge-pairing.ts`: `pairStoredBridgeFacts` — the only writer of `brain_bridge_link`.
- The indexer calls `pairStoredBridgeFacts` after the cross-language phase on full indexes and at
  the end of bounded post-processing.

## Acceptance

- The fixture stack (`validation/cross-language-fixtures/bridge-contract/`) produces links
  dart↔kotlin, dart↔swift, python↔typescript, csharp↔c, typescript→python.
- Comment/string text produces no fact; a same-language "collision" creates no link.
- `npx tsx script/xl/verify-bridge-contract.mts` is in `npm run test:xl`.

## 0.3.x — coverage, the retirement default, and bridge-aware traversal

**Extractor coverage.** `extractBridgeFacts` (the one entry the engine calls) now runs the
shared extractor plus three extension lanes, all AST-node driven and deduplicated at the
entry:

- `bridge-extract-langs.ts` — Go (routes, HTTP, cgo FFI, subprocess, gRPC), Swift (@_cdecl /
  @_silgen_name / @objc FFI, URLSession, Process), Objective-C (C FFI, NSURLSession),
  Julia (ccall, run), PHP (curl/Guzzle/file_get_contents HTTP, FFI::cdef), Ruby (Net::HTTP /
  Faraday / RestClient, system/exec/spawn, attach_function), Lua (os.execute/io.popen,
  ffi.load), Zig (export fn, @cImport, std.process), Nim (cdecl/exportc, execCmd), Groovy &
  Scala (subprocess, Kafka send), C/C++ (std::system/popen, extern "C" exports), C#
  (Process.Start).
- `bridge-extract-schema.ts` — `schema-contract` defines facts from OpenAPI/Swagger JSON+YAML
  (`paths` + method → route key), GraphQL SDL (`Query`/`Mutation` fields), protobuf
  (`service`/`rpc`, `message`); `generated-code` for non-TS generator banners
  (`source:`/`generated from` + marker) and filename conventions (`_pb2.py`, `_pb2_grpc.py`,
  `.pb.go/.ts/.js/.cs`, `.g.cs`, `.Designer.cs`, `.g.dart`, `.freezed.dart`, `.mocks.dart`).
- `bridge-extract-broker.ts` — `message-contract` producer/consumer for TS/JS, Python, Go,
  Rust, C# broker APIs with literal topics (consumer = defines, producer = requests); `abi-link`
  for built-artifact tables (JNI `RegisterNatives`, `__declspec(dllexport)` /
  `visibility("default")` exports). `.def` has no grammar in the engine and is a documented skip.
- Shared helpers live in `bridge-ast-util.ts`; nothing re-writes them.

**The legacy synthetic writer is RETIRED by default.** `deriveBridgeEdges` suppresses a legacy
`brain_relationship` row when the two-plane model already links the same mechanism + file pair
(the gate stays per-pair, so a pair the extractor does not cover keeps its legacy row).
`BB_XL_RETIRE_SYNTHETIC=0` opts out. Both stated preconditions were met: the two-plane model
covers the routes fixture 24/24 (mounted routers, chained routes, middleware, the Node client
vocabulary) and `verify-rvb1-3-bridges.mts` has a link-based citation arm.

**Bridge-aware traversal (opt-in).** `bb_graph` and `bb_impact` take `includeBridges: true`
(default false — the call graph stays clean). `bb_graph` emits `relationshipType: "bridge"`
edges with mechanism/contractKey/cardinality/endpoint witness; `bb_impact` returns a separate
`bridgeDependents` array. Both declare whether the bridge plane was searched vs not established.
Gate: `script/xl/verify-graph-bridges.mts`.

**Gates (all in `npm run test:xl`):** `verify-bridge-contract` (33), `verify-bridge-langs` (54),
`verify-bridge-schema` (44), `verify-bridge-broker` (36), `verify-graph-bridges` (17),
`validation/tools/bb_cross_language/verify-bridge-plane.ts` (10), routes fixture (24/24),
bridges fixture (12/12 on the two-plane model).
