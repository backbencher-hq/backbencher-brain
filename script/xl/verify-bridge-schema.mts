// verify-bridge-schema.mts — gate for the schema-contract + generated-code lane.
//
// Parses real snippets with the tree-sitter grammars (ASTEngine.parseTree) and
// asserts the facts the module emits for:
//   - OpenAPI JSON: `paths` → path keys → method keys → schema-contract defines
//   - OpenAPI YAML: the same through block_mapping_pair
//   - GraphQL SDL: Query/Mutation fields with their arguments
//   - protobuf: rpc + message
//   - generated-code: leading comment banner (source named in the banner) and
//     filename conventions (`_pb2.py`, `.pb.go`, `.freezed.dart`, ...)
// Plus the negatives:
//   - a plain JSON/YAML object with `paths` but no openapi/swagger marker is
//     NOT a schema (tsconfig's `paths` must not produce route facts)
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

  // ── protobuf ────────────────────────────────────────────────────────────
  console.log("protobuf")
  const protoFacts = await factsFor(
    "protobuf",
    "user.proto",
    'syntax = "proto3";\nservice UserService {\n  rpc GetUser (GetUserRequest) returns (User);\n}\nmessage User { string id = 1; }\n',
  )
  collect("user.proto", protoFacts)
  check("protobuf: rpc + message read", protoFacts.length === 2, `got ${protoFacts.length}`)
  check("protobuf: rpc key UserService.GetUser", protoFacts.some((f) => f.contractKey === "UserService.GetUser"))
  check("protobuf: message key User", protoFacts.some((f) => f.contractKey === "User"))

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
