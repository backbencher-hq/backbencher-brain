// verify-bridge-schema.mts — gate for the schema-contract + generated-code lane.
//
// Parses real snippets with the tree-sitter grammars (ASTEngine.parseTree) and
// asserts the facts the module emits for:
//   - OpenAPI JSON: `paths` → path keys → method keys → schema-contract defines
//   - OpenAPI YAML: the same through block_mapping_pair
//   - OpenAPI `$ref`: same-document alias resolution (`{"$ref": "#/..."}` and a
//     bare `#/...` string), and no fact when the target does not exist
//   - JSON Schema: `properties` names when the root carries a `$schema` URL
//   - GraphQL SDL: Query/Mutation fields with their arguments, including
//     `extend type Query` / `extend type Mutation`
//   - protobuf: rpc + message, and `import` → import-path fact
//   - generated-code: leading comment banner (source named in the banner) and
//     filename conventions (`_pb2.py`, `.pb.go`, `.freezed.dart`, ...)
// Plus the negatives:
//   - a plain JSON/YAML object with `paths` but no openapi/swagger marker is
//     NOT a schema (tsconfig's `paths` must not produce route facts)
//   - a JSON object with `properties` but NO `$schema` marker is NOT a schema
//   - a `$ref` string that appears only in a JSON value (comment/prose) does
//     not resolve anything and yields no fact
//   - an unresolvable `$ref` (missing target, external file) yields no fact
//   - a comment-only file without a banner produces NO generated-code fact
//   - a string literal that looks like a banner inside code is not a comment
//     node and produces NO fact
//
// Run: npx tsx script/xl/verify-bridge-schema.mts

import { join, resolve } from "node:path"

const ROOT = resolve(import.meta.dirname, "..", "..")

let checks = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  checks++
  if (ok) console.log(`  ok: ${label}`)
  else {
    failures.push(detail ? `${label} — ${detail}` : label)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

async function main(): Promise<void> {
  const { ASTEngine } = await import(join(ROOT, "src/ast/engine.ts"))
  const { extractBridgeSchemaFacts } = await import(join(ROOT, "src/ast/bridge-extract-schema.ts"))
  const { bridgeFactRefusal } = await import(join(ROOT, "src/ast/bridge-contract.ts"))

  let parsed = 0
  async function factsFor(language: string, filePath: string, content: string): Promise<any[]> {
    const t: any = await ASTEngine.parseTree(filePath, content)
    parsed++
    try {
      return extractBridgeSchemaFacts({ language, filePath, content, root: t.tree.rootNode })
    } finally {
      try {
        t.tree.delete?.()
      } catch {}
    }
  }

  const all: any[] = []
  const collect = (label: string, facts: any[]): void => {
    all.push(...facts)
    for (const f of facts) {
      const reason = bridgeFactRefusal(f)
      check(`${label}: fact admissible (${f.mechanism}/${f.role})`, reason === null, String(reason ?? ""))
    }
  }

  // ── OpenAPI JSON ────────────────────────────────────────────────────────
  console.log("OpenAPI (json)")
  const jsonFacts = await factsFor(
    "json",
    "openapi.json",
    JSON.stringify({ openapi: "3.0.0", paths: { "/api/users": { get: {}, post: {} }, "/api/users/{id}": { delete: {} } } }, null, 2),
  )
  collect("openapi.json", jsonFacts)
  check("json: three operations read", jsonFacts.length === 3, `got ${jsonFacts.length}`)
  check(
    "json: GET /api/users fact with route key",
    jsonFacts.some((f) => f.to.kind === "route" && f.to.name === "/api/users" && f.to.method === "GET" && f.contractKey === "GET /api/users"),
  )
  check(
    "json: POST /api/users fact",
    jsonFacts.some((f) => f.to.name === "/api/users" && f.to.method === "POST" && f.contractKey === "POST /api/users"),
  )
  check(
    "json: DELETE /api/users/{id} normalizes the path in the contract key",
    jsonFacts.some((f) => f.to.method === "DELETE" && f.to.name === "/api/users/{id}" && f.contractKey === "DELETE /api/users/{}"),
  )
  check("json: facts come from the schema file endpoint", jsonFacts.every((f) => f.from.kind === "file" && f.from.name === "openapi.json"))

  // ── OpenAPI `$ref` resolution ───────────────────────────────────────────
  console.log("OpenAPI ($ref)")
  const refJson = await factsFor(
    "json",
    "refs.json",
    JSON.stringify(
      {
        openapi: "3.0.0",
        paths: {
          "/api/users": { $ref: "#/components/paths/Users" },
          "/api/orders": "#/x-paths/Orders",
          "/api/missing": { $ref: "#/components/paths/Nope" },
          "/api/external": { $ref: "other.json#/components/paths/Ext" },
        },
        components: { paths: { Users: { get: {}, post: {} } } },
        "x-paths": { Orders: { delete: {} } },
      },
      null,
      2,
    ),
  )
  collect("refs.json", refJson)
  check("ref json: $ref mapping resolved to two operations", refJson.filter((f) => f.to.name === "/api/users").length === 2, `got ${refJson.length} total`)
  check("ref json: GET /api/users via $ref", refJson.some((f) => f.contractKey === "GET /api/users"))
  check("ref json: POST /api/users via $ref", refJson.some((f) => f.contractKey === "POST /api/users"))
  check("ref json: bare string alias resolved", refJson.some((f) => f.contractKey === "DELETE /api/orders"))
  check("ref json: witness names the resolved reference", refJson.some((f) => String(f.witness ?? "").includes("#/components/paths/Users")))
  check("ref json: missing and external refs emit nothing", !refJson.some((f) => f.to.name === "/api/missing" || f.to.name === "/api/external"))

  const refYaml = await factsFor(
    "yaml",
    "refs.yaml",
    'openapi: 3.0.0\npaths:\n  /api/users:\n    $ref: "#/components/paths/Users"\n  /api/orders:\n    $ref: "#/components/paths/Nope"\ncomponents:\n  paths:\n    Users:\n      get: {}\n',
  )
  collect("refs.yaml", refYaml)
  check("ref yaml: GET /api/users via $ref", refYaml.some((f) => f.contractKey === "GET /api/users"))
  check("ref yaml: unresolved $ref emits nothing", refYaml.length === 1, `got ${refYaml.length}`)

  // ── OpenAPI YAML ────────────────────────────────────────────────────────
  console.log("OpenAPI (yaml)")
  const yamlFacts = await factsFor(
    "yaml",
    "api.yaml",
    "openapi: 3.0.0\npaths:\n  /api/users:\n    get:\n      responses: {}\n    post:\n      responses: {}\n  /api/orders:\n    patch:\n      responses: {}\n",
  )
  collect("api.yaml", yamlFacts)
  check("yaml: three operations read", yamlFacts.length === 3, `got ${yamlFacts.length}`)
  check("yaml: GET /api/users", yamlFacts.some((f) => f.contractKey === "GET /api/users"))
  check("yaml: POST /api/users", yamlFacts.some((f) => f.contractKey === "POST /api/users"))
  check("yaml: PATCH /api/orders", yamlFacts.some((f) => f.contractKey === "PATCH /api/orders"))

  // ── JSON Schema ─────────────────────────────────────────────────────────
  console.log("JSON Schema")
  const jsonschemaFacts = await factsFor(
    "json",
    "user.schema.json",
    JSON.stringify(
      {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        properties: { id: { type: "string" }, name: { type: "string" }, address: { type: "object" } },
      },
      null,
      2,
    ),
  )
  collect("user.schema.json", jsonschemaFacts)
  check("json schema: three property facts", jsonschemaFacts.length === 3, `got ${jsonschemaFacts.length}`)
  check("json schema: contract key is the property name", jsonschemaFacts.some((f) => f.contractKey === "id") && jsonschemaFacts.some((f) => f.contractKey === "name"))
  check("json schema: consumer endpoint is the property name", jsonschemaFacts.every((f) => f.to.kind === "symbol" && f.to.name === f.contractKey))
  check("json schema: witness carries the draft URL", jsonschemaFacts.every((f) => String(f.witness ?? "").includes("2020-12")))

  // ── GraphQL SDL ─────────────────────────────────────────────────────────
  console.log("GraphQL SDL")
  const gqlFacts = await factsFor(
    "graphql",
    "schema.graphql",
    "type Query {\n  user(id: ID, name: String): User\n  users: [User!]!\n}\ntype Mutation { createUser(name: String!): User }\n",
  )
  collect("schema.graphql", gqlFacts)
  check("graphql: three root fields read", gqlFacts.length === 3, `got ${gqlFacts.length}`)
  check("graphql: Query.user key + argument witness", gqlFacts.some((f) => f.contractKey === "Query.user" && String(f.witness ?? "").includes("id")))
  check("graphql: Query.users", gqlFacts.some((f) => f.contractKey === "Query.users"))
  check("graphql: Mutation.createUser", gqlFacts.some((f) => f.contractKey === "Mutation.createUser"))

  // ── GraphQL `extend type` ───────────────────────────────────────────────
  console.log("GraphQL extend type")
  const gqlExtFacts = await factsFor(
    "graphql",
    "extend.graphql",
    "extend type Query {\n  profile(id: ID!): Profile\n}\nextend type Mutation {\n  deleteUser(id: ID!): Boolean\n}\n",
  )
  collect("extend.graphql", gqlExtFacts)
  check("graphql extend: two fields read", gqlExtFacts.length === 2, `got ${gqlExtFacts.length}`)
  check("graphql extend: Query.profile key + argument witness", gqlExtFacts.some((f) => f.contractKey === "Query.profile" && String(f.witness ?? "").includes("id")))
  check("graphql extend: Mutation.deleteUser key", gqlExtFacts.some((f) => f.contractKey === "Mutation.deleteUser"))
  check("graphql extend: witness names the extension", gqlExtFacts.some((f) => String(f.witness ?? "").startsWith("GraphQL extend ")))

  // ── GraphQL consumer (TS/JS document tags) — TS-C4-001 ──────────────────
  console.log("GraphQL consumers")
  const gqlConsumer = await factsFor(
    "typescript",
    "src/consumer.ts",
    `import { gql } from "@apollo/client"\n` +
      `const GET_USER = gql\`query GetUser($id: ID!) {\n  user(id: $id) {\n    id\n    friends { name }\n  }\n}\`\n` +
      `const CREATE = gql\`mutation CreateUser($name: String!) { createUser(name: $name) { id } }\`\n` +
      `const SHORTHAND = gql\`{ users { id } }\`\n` +
      `const ALIASED = gql\`query Q { me: user(id: "1") { id } }\`\n`,
  )
  collect("consumer.ts", gqlConsumer)
  check("graphql consumer: Query.user request key", gqlConsumer.some((f) => f.mechanism === "schema-contract" && f.role === "requests" && f.contractKey === "Query.user"))
  check("graphql consumer: Mutation.createUser request key", gqlConsumer.some((f) => f.contractKey === "Mutation.createUser"))
  check("graphql consumer: shorthand `{ ... }` is a Query request", gqlConsumer.some((f) => f.contractKey === "Query.users"))
  check("graphql consumer: alias `me: user` records the FIELD, not the alias", gqlConsumer.some((f) => f.contractKey === "Query.user" && !gqlConsumer.some((g) => g.contractKey === "Query.me")))
  check("graphql consumer: nested selection fields do not become root requests", !gqlConsumer.some((f) => f.contractKey === "Query.friends"))
  check("graphql consumer: one request per root field (no nested duplicates)", gqlConsumer.filter((f) => f.contractKey === "Query.user").length === 2, `got ${gqlConsumer.filter((f) => f.contractKey === "Query.user").length}`)
  const gqlConsumerFn = await factsFor(
    "typescript",
    "src/request.ts",
    `import { graphql } from "graphql-request"\nconst doc = graphql(\`query GetUser { user(id: 1) { id } }\`)\n`,
  )
  check("graphql consumer: graphql(...) function call yields a request fact", gqlConsumerFn.some((f) => f.contractKey === "Query.user" && f.role === "requests"))
  const gqlConsumerBad = await factsFor(
    "typescript",
    "src/bad.ts",
    `// gql\`query Fake { nope }\`\nconst s = "gql\`query Fake { nope }\`"\nconst x = notGql\`query Fake { nope }\`\nexport const y = 1\n`,
  )
  check("graphql consumer: comment / plain string / unknown tag yields NO request fact", gqlConsumerBad.filter((f) => f.mechanism === "schema-contract").length === 0, JSON.stringify(gqlConsumerBad))
  // Pairing: SDL defines `Query.user` + TS requests `Query.user` => one cross-family link.
  const { pairBridgeFacts } = await import(join(ROOT, "src/ast/bridge-contract.ts"))
  const gqlPairs = pairBridgeFacts([
    ...gqlFacts.map((f, i) => ({ id: `s${i}`, language: "graphql", fact: f })),
    ...gqlConsumer.map((f, i) => ({ id: `c${i}`, language: "typescript", fact: f })),
  ])
  check(
    "graphql consumer pairs with its SDL define on the same contract key",
    gqlPairs.some((p) => p.mechanism === "schema-contract" && p.contractKey === "Query.user" && p.defineLanguage === "graphql" && p.requestLanguage === "typescript"),
    JSON.stringify(gqlPairs),
  )
  const gqlSelfOnly = pairBridgeFacts(gqlConsumer.map((f, i) => ({ id: `x${i}`, language: "typescript", fact: f })))
  check("graphql consumer requests alone do not self-pair (no schema, no link)", gqlSelfOnly.length === 0, JSON.stringify(gqlSelfOnly))

  // ── OpenAPI consumer pairing (TS fetch -> schema-contract route) — TS-C4-007 ──
  console.log("OpenAPI consumers")
  const openApiPair = await factsFor(
    "json",
    "openapi.json",
    JSON.stringify({ openapi: "3.0.0", paths: { "/api/users/{id}": { get: {} }, "/api/orders": { post: {} } } }, null, 2),
  )
  const { extractBridgeFacts } = await import(join(ROOT, "src/ast/bridge-extract.ts"))
  const clientTree: any = await ASTEngine.parseTree(
    "src/client.ts",
    "export async function load(id: string) { return fetch(`/api/users/${id}`) }\n" +
      "export async function create() { return fetch('/api/orders', { method: 'POST' }) }\n",
  )
  const tsClient = extractBridgeFacts({ language: "typescript", filePath: "src/client.ts", content: "", tree: clientTree.tree.rootNode }) as any[]
  const openApiPairs = pairBridgeFacts([
    ...openApiPair.map((f, i) => ({ id: `o${i}`, language: "json", fact: f })),
    ...tsClient.map((f, i) => ({ id: `t${i}`, language: "typescript", fact: f })),
  ])
  check(
    "openapi: TS fetch('/api/users/5') pairs with the GET /api/users/{} schema define",
    openApiPairs.some((p) => p.mechanism === "schema-contract" && p.contractKey === "GET /api/users/{}" && p.requestLanguage === "typescript"),
    JSON.stringify(openApiPairs),
  )
  check("openapi: POST /api/orders pairs too (method-sensitive)", openApiPairs.some((p) => p.contractKey === "POST /api/orders"))
  check(
    "openapi: a GET request to /api/orders does not pair the POST schema define",
    pairBridgeFacts([
      ...openApiPair.filter((f) => String(f.contractKey).startsWith("POST ")).map((f, i) => ({ id: `g${i}`, language: "json", fact: f })),
      ...tsClient.filter((f) => String(f.contractKey).startsWith("GET ")).map((f, i) => ({ id: `q${i}`, language: "typescript", fact: f })),
    ] as any).length === 0,
  )

  // ── JAVA-W5-X-13: OpenAPI schema define ↔ Java Spring route IMPLEMENTER ──
  console.log("OpenAPI implementer (Java)")
  {
    const javaTree: any = await ASTEngine.parseTree(
      "src/main/java/com/acme/UserController.java",
      `package com.acme;\n@RestController\n@RequestMapping("/api")\npublic class UserController {\n` +
        `  @GetMapping("/users/{id}")\n  public String getUser() { return "x"; }\n}\n`,
    )
    const javaFacts = extractBridgeFacts({ language: "java", filePath: "src/main/java/com/acme/UserController.java", content: "", tree: javaTree.tree.rootNode }) as any[]
    const implPairs = pairBridgeFacts([
      ...openApiPair.map((f, i) => ({ id: `o${i}`, language: "json", fact: f })),
      ...javaFacts.map((f, i) => ({ id: `j${i}`, language: "java", fact: f })),
    ])
    check(
      "openapi: the schema GET /api/users/{} define pairs the Java Spring route that implements it (yaml->java)",
      implPairs.some((p) => p.mechanism === "schema-contract" && p.contractKey === "GET /api/users/{}" && p.defineLanguage === "json" && p.requestLanguage === "java"),
      JSON.stringify(implPairs),
    )
    check("openapi: a Java GET does not pair the POST /api/orders schema define",
      !implPairs.some((p) => p.contractKey === "POST /api/orders" && p.requestLanguage === "java"),
      JSON.stringify(implPairs),
    )
  }

  // ── protobuf ────────────────────────────────────────────────────────────
  console.log("protobuf")
  const protoFacts = await factsFor(
    "protobuf",
    "user.proto",
    'syntax = "proto3";\nservice UserService {\n  rpc GetUser (GetUserRequest) returns (User);\n}\nmessage User { string id = 1; }\n',
  )
  collect("user.proto", protoFacts)
  const protoSchemaFacts = protoFacts.filter((f) => f.mechanism === "schema-contract")
  check("protobuf: rpc + message read", protoSchemaFacts.length === 2, `got ${protoSchemaFacts.length}`)
  check("protobuf: rpc key UserService.GetUser", protoSchemaFacts.some((f) => f.contractKey === "UserService.GetUser"))
  check("protobuf: message key User", protoSchemaFacts.some((f) => f.contractKey === "User"))
  // RUST-W3-X-04 (wave 3): every rpc also emits its gRPC wire route as an
  // http-contract defines (`/<Service>/<Rpc>` without a package), so a gRPC
  // client request can pair with it.
  check("protobuf: rpc route is an http-contract defines", protoFacts.some((f) => f.mechanism === "http-contract" && f.role === "defines" && f.contractKey === "POST /UserService/GetUser"))
  const protoPkgFacts = await factsFor("protobuf", "hello.proto", 'syntax = "proto3";\npackage hello.v1;\nservice Hello { rpc SayHello (Req) returns (Resp); }\nmessage Req { string a = 1; }\n')
  check("protobuf: package prefix in the rpc route", protoPkgFacts.some((f) => f.mechanism === "http-contract" && f.contractKey === "POST /hello.v1.Hello/SayHello"))
  // RUST-W4-X-03 negative (wave 5): two different packages with the same service leaf must NOT
  // match each other, and a bare request must not pair when both qualified definitions exist.
  {
    const { grpcKeyMatches, pairBridgeFacts } = await import(join(ROOT, "src/ast/bridge-contract.ts"))
    check("gRPC: different packages with the same service leaf do not match", !grpcKeyMatches("POST /a.Hello/SayHello", "POST /b.Hello/SayHello"))
    check("gRPC: qualified vs bare matches the service leaf", grpcKeyMatches("POST /a.Hello/SayHello", "POST /Hello/SayHello"))
    const mk = (id: string, lang: string, role: string, key: string, file: string) => ({ id, language: lang, fact: {
      mechanism: "http-contract", role, evidenceKind: "ast", certainty: "declared",
      from: { kind: role === "defines" ? "file" : "symbol", name: id, file },
      to: { kind: role === "defines" ? "route" : "route", name: key.split(" ")[1], method: key.split(" ")[0], file },
      contractKey: key, sourceLanguage: lang } })
    const pairs = pairBridgeFacts([
      mk("p1", "protobuf", "defines", "POST /a.Hello/SayHello", "a.proto"),
      mk("p2", "protobuf", "defines", "POST /b.Hello/SayHello", "b.proto"),
      mk("r1", "rust", "requests", "POST /Hello/SayHello", "main.rs"),
    ] as any)
    // a bare request with two candidate qualified definitions is ambiguous: the contract refuses
    // ambiguity rather than guessing one of them.
    check("gRPC: bare request pairs at most one of two same-leaf qualified definitions", pairs.length <= 1, JSON.stringify(pairs))
  }

  // gRPC clients send the wire path `/<pkg>.<Service>/<Rpc>`: Go `conn.Invoke(ctx, path, ...)` and
  // Rust tonic both emit http-contract requests on that path. The proto's rpc route define
  // must pair with them (round-4C gap, now covered — pinned here so it cannot regress).
  const goGrpcTree: any = await ASTEngine.parseTree(
    "client.go",
    `package main\nfunc main() {\n  conn.Invoke(ctx, "/hello.v1.Hello/SayHello", req, rep)\n}\n`,
  )
  const goGrpcFacts = extractBridgeFacts({ language: "go", filePath: "client.go", content: "", tree: goGrpcTree.tree.rootNode }) as any[]
  check(
    "go: gRPC conn.Invoke emits an http-contract request on the wire path",
    goGrpcFacts.some((f: any) => f.mechanism === "http-contract" && f.role === "requests" && f.contractKey === "POST /hello.v1.Hello/SayHello"),
    JSON.stringify(goGrpcFacts.map((f: any) => [f.mechanism, f.role, f.contractKey])),
  )
  const grpcPairs = pairBridgeFacts([
    ...protoPkgFacts.map((f, i) => ({ id: `p${i}`, language: "protobuf", fact: f })),
    ...goGrpcFacts.map((f, i) => ({ id: `g${i}`, language: "go", fact: f })),
  ])
  check(
    "protobuf rpc route pairs with the Go gRPC Invoke request (protobuf -> go)",
    grpcPairs.some((p) => p.mechanism === "http-contract" && p.contractKey === "POST /hello.v1.Hello/SayHello" && p.defineLanguage === "protobuf" && p.requestLanguage === "go"),
    JSON.stringify(grpcPairs),
  )

  // ── protobuf `import` ───────────────────────────────────────────────────
  console.log("protobuf imports")
  const protoImportFacts = await factsFor(
    "protobuf",
    "order.proto",
    'syntax = "proto3";\nimport "common/types.proto";\nimport public "shared/ids.proto";\nmessage Order { string id = 1; }\n',
  )
  collect("order.proto", protoImportFacts)
  const importFacts = protoImportFacts.filter((f) => f.mechanism === "import-path")
  check("protobuf: two import-path facts", importFacts.length === 2, `got ${importFacts.length}`)
  check("protobuf: import fact is import-row with imports role", importFacts.every((f) => f.evidenceKind === "import-row" && f.role === "imports"))
  check("protobuf: import target is the imported relative name", importFacts.some((f) => f.to.kind === "file" && f.to.name === "common/types.proto"))
  check("protobuf: public import read", importFacts.some((f) => f.to.name === "shared/ids.proto"))
  check("protobuf: import line anchor", importFacts.some((f) => f.line === 2 && f.to.name === "common/types.proto"))

  // ── generated-code: leading comment banner ─────────────────────────────
  console.log("generated-code banners")
  const pyGen = await factsFor("python", "user_pb2.py", "# Generated by protoc. DO NOT EDIT.\n# source: user.proto\nprint(1)\n")
  // The filename convention also fires for `user_pb2.py`; find the banner fact.
  const bannerFacts = pyGen.filter((f) => f.evidenceKind === "marker-comment")
  check("python: banner names user.proto", bannerFacts.some((f) => f.to.name === "user.proto" && f.contractKey === "gen:user.proto"))
  check("python: banner target language is protobuf", bannerFacts.some((f) => f.targetLanguage === "protobuf"))
  collect("user_pb2.py", pyGen)

  const goGen = await factsFor("go", "api.pb.go", "// Code generated by protoc-gen-go. DO NOT EDIT.\n// source: api/v1/api.proto\npackage main\n")
  collect("api.pb.go", goGen)
  check("go: banner source api/v1/api.proto", goGen.some((f) => f.evidenceKind === "marker-comment" && f.to.name === "api/v1/api.proto" && f.contractKey === "gen:api/v1/api.proto"))
  check("go: convention fact agrees on the target", goGen.some((f) => f.to.name === "api/v1/api.proto"))

  console.log("generated-code Rust (prost banner)")
  const rustGen = await factsFor("rust", "gen/users.rs", "// This file is @generated by prost-build.\n// source: users.proto\npub struct User {}\n")
  // PY-R4-05 anchors a relative banner path to the artifact's own directory, so the
  // Rust banner `users.proto` in `gen/users.rs` names `gen/users.proto` (the same rule
  // as the Python banner test). The wave-3 check predated the anchoring and expected
  // the unanchored token; the merge surfaced the disagreement.
  check("rust: prost banner names the anchored gen/users.proto", rustGen.some((f) => f.evidenceKind === "marker-comment" && f.to.name === "gen/users.proto" && f.contractKey === "gen:gen/users.proto"))
  check("rust: banner target language is protobuf", rustGen.some((f) => f.targetLanguage === "protobuf"))
  const rustGenNoMarker = await factsFor("rust", "gen/plain.rs", "// source: users.proto\n// a plain comment, no generator marker\npub struct User {}\n")
  check("rust: a source comment without a generator marker yields no generated-code fact", rustGenNoMarker.filter((f) => f.mechanism === "generated-code").length === 0)
  const rustUniffi = await factsFor("rust", "src/mylib_uniffi.rs", "pub struct User {}\n")
  check("rust: _uniffi.rs convention names mylib.udl", rustUniffi.some((f) => f.mechanism === "generated-code" && String(f.to.name).endsWith("mylib.udl")))
  const cbindgenHeader = await factsFor("c", "include/native.h", "/* This file is auto-generated by cbindgen. Do not edit. */\nint add(int a, int b);\n")
  check("c: cbindgen header convention names a Rust lib candidate", cbindgenHeader.some((f) => f.mechanism === "generated-code" && String(f.to.name).endsWith("src/lib.rs")))
  const plainHeader = await factsFor("c", "include/native.h", "int add(int a, int b);\n")
  check("c: an ordinary header is not generated code", plainHeader.filter((f) => f.mechanism === "generated-code").length === 0)
  const rustPbConvention = await factsFor("rust", "src/users.pb.rs", "pub struct User {}\n")
  check("rust: .pb.rs convention names users.proto", rustPbConvention.some((f) => f.mechanism === "generated-code" && String(f.to.name).endsWith("/users.proto") && f.contractKey === "gen:src/users.proto"))
  const rustBare = await factsFor("rust", "src/users.rs", "pub struct User {}\n")
  check("rust: a bare .rs with no banner yields no generated-code fact", rustBare.filter((f) => f.mechanism === "generated-code").length === 0)

  // ── generated-code: filename conventions ───────────────────────────────
  console.log("generated-code conventions")
  const dartGen = await factsFor("dart", "lib/models/user.freezed.dart", "part 'user.g.dart';\nclass User {}\n")
  collect("user.freezed.dart", dartGen)
  check(
    "dart: .freezed.dart convention names the .dart source",
    dartGen.some((f) => f.to.name === "lib/models/user.dart" || f.to.name.endsWith("user.dart")),
  )
  const mocksGen = await factsFor("dart", "test/user.mocks.dart", "class MockUser {}\n")
  check("dart: .mocks.dart convention fires", mocksGen.some((f) => f.mechanism === "generated-code" && String(f.to.name).endsWith("user.dart")))
  const csGen = await factsFor("csharp", "Form1.Designer.cs", "namespace X { partial class Form1 {} }\n")
  check("csharp: .Designer.cs convention names the .resx source", csGen.some((f) => f.to.name.endsWith("Form1.resx")))
  const grpcGen = await factsFor("python", "user_pb2_grpc.py", "print(1)\n")
  check("python: _pb2_grpc.py convention fires", grpcGen.some((f) => f.mechanism === "generated-code" && String(f.to.name).endsWith("user.proto")))

  // ── negatives ───────────────────────────────────────────────────────────
  console.log("negatives")
  const tsconfig = await factsFor("json", "tsconfig.json", JSON.stringify({ compilerOptions: { paths: { "@/*": ["./src/*"] } } }, null, 2))
  check("json: a non-OpenAPI object with `paths` yields no schema fact", tsconfig.length === 0, `got ${tsconfig.length}`)

  const bareProperties = await factsFor("json", "pkg.json", JSON.stringify({ name: "pkg", properties: { id: { type: "string" } } }, null, 2))
  check("json: `properties` without a `$schema` marker is not a schema (no fact)", bareProperties.length === 0, `got ${bareProperties.length}`)

  const refInValue = await factsFor(
    "json",
    "prose.json",
    JSON.stringify(
      { openapi: "3.0.0", paths: { "/x": { get: { summary: "$ref #/components/paths/Users" } } }, description: "$ref" },
      null,
      2,
    ),
  )
  check("json: a `$ref` mentioned only in a value/comment does not resolve anything", refInValue.length === 1 && refInValue[0].contractKey === "GET /x", `got ${refInValue.length}`)

  const schemaRef = await factsFor(
    "json",
    "unresolved.json",
    JSON.stringify({ openapi: "3.0.0", paths: { "/api/x": { $ref: "other.json#/paths/X" } } }, null, 2),
  )
  check("json: a non-local `$ref` is not followed and emits nothing", schemaRef.length === 0, `got ${schemaRef.length}`)

  const plainComment = await factsFor("python", "plain.py", "# just prose about this file\n# source: foo.proto\nprint(1)\n")
  check("python: a comment naming a source without a generator marker yields no generated-code fact", plainComment.filter((f) => f.mechanism === "generated-code").length === 0)

  const stringBanner = await factsFor("python", "str.py", 'DOC = "# Generated by protoc. DO NOT EDIT.\\n# source: x.proto"\nprint(DOC)\n')
  check("python: a banner-shaped STRING literal is not a comment and yields no fact", stringBanner.length === 0, `got ${stringBanner.length}`)

  const plainJs = await factsFor("javascript", "plain.js", "// just a normal comment\nconst x = 1\n")
  check("javascript: no generated-code fact (TS lane is not this module's)", plainJs.length === 0)

  console.log(`\n${checks} checks, ${failures.length} failed (${parsed} snippets parsed)`)
  if (failures.length > 0) {
    console.log("FAILURES:")
    for (const f of failures) console.log(`  - ${f}`)
    process.exitCode = 1
  }
}

main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
