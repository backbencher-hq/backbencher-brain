// ─────────────────────────────────────────────────────────────────────────────
// THE CROSS-LANGUAGE BRIDGE CONTRACT — the shared vocabulary, data model and
// pairing rules every language analyzer speaks.
//
// WHY THIS EXISTS. The indexer used to derive "cross-language" rows in one
// central pass: regexes over stored symbol text, marking existing `calls`/`uses`
// rows as `import-path` when the two FILES were connected, and writing synthetic
// `uses` rows whose endpoints were an arbitrary file representative. Measured on
// the reference store: 57/57 cross-language rows touched test/fixture/script
// paths, one was the detector matching its own regex literal, and 669/681 rows
// in the Vue store carried `bindingBasis: name-only` yet were labelled
// `import-path`.
//
// The model is TWO PLANES:
//   1. RESOLVED SYMBOL EDGES (`brain_relationship`): a binding the resolver
//      proved from syntax to a declaration. Cross-language is an ATTRIBUTE of
//      the two endpoints, never evidence about the binding.
//   2. BRIDGE FACTS (`brain_bridge_fact`): a contract-level hand-off — a route
//      definition / request, a platform channel method / handler, a generated
//      file and its schema, an FFI declaration and its native definition, a
//      spawn site and its script, an import/include path. A bridge fact names its
//      mechanism, the granularity of each end (symbol | file | route | external),
//      the witness (a file+line or contract key) and how it was extracted
//      (ast | import-row | marker-comment | regex-fallback). A bridge NEVER
//      invents a symbol endpoint to look like a call.
//
// WHAT ANALYZER LANES DO. An analyzer emits `bridgeFacts` on its ParseResult
// (AST-derived only; a string literal is not a call and a comment is not a
// declaration). The indexer stores them; the shared pairing pass below waits
// until every file in the project is stored, then joins facts across languages
// by their CONTRACT KEY. Cardinality is a result of the join, not an assumption:
// one-to-one (FFI name, generated file), one-to-many (one schema → many
// artifacts, many callers → one route), many-to-many (a route with two
// handlers and several call sites).
//
// WHAT IT COVERS. The mechanisms below are the closed vocabulary. A project's
// language stack is described by CLUSTERS: if a project has one language of a
// cluster, the co-occurring languages that cluster connects must be admitted and
// checked too — otherwise a Flutter project would link dart↔kotlin and miss
// swift, or a Next.js project would link the browser and miss the Node backend.
// That rule lives in the registry at the bottom; it is data, not fifty
// per-language allowlists.
// ─────────────────────────────────────────────────────────────────────────────

/** Closed mechanism vocabulary. A bridge fact uses one of these, never a
 *  free-text label and never `name-resolution` (a name match is not a bridge). */
export const BRIDGE_MECHANISMS = [
  /** The source file's own import/include row names the target FILE. File-level. */
  "import-path",
  /** The target file is reachable through a chain of the source's own includes. */
  "include-chain",
  /** A native boundary an analyzer declared: P/Invoke, JNI, cgo, ctypes,
   *  napi, wasm, `extern "C"`, `@_cdecl`, `#[no_mangle]`. */
  "ffi",
  /** A process spawn whose argument literal resolves to an in-project script/file. */
  "subprocess",
  /** A route DEFINED (method + path → handler symbol) and a request ISSUED
   *  (caller symbol → method + path). Paired by method + normalized path. */
  "http-contract",
  /** A generated artifact and the schema/source it was generated from. */
  "generated-code",
  /** Flutter/Dart platform channels, Pigeon/ffi-gen APIs, or a message bridge:
   *  `MethodChannel('name').invokeMethod('m')` ↔ Kotlin/Swift/ObjC/Java
   *  `setMethodCallHandler` handling `m` on the same channel. */
  "platform-channel",
  /** A native library boundary linked by build/ABI name (shared library exports,
   *  JNI signature table, wasm import). Distinct from `ffi` (a source-level
   *  declaration): this is the built artifact's symbol table. */
  "abi-link",
  /** A message topic / queue / event bus name shared across services
   *  (Kafka topic, SQS queue, Redis channel, event name). */
  "message-contract",
  /** A schema file (OpenAPI, GraphQL SDL, .proto, JSON Schema) and the code or
   *  route that implements/consumes it. */
  "schema-contract",
] as const

export type BridgeMechanism = (typeof BRIDGE_MECHANISMS)[number]
export const BRIDGE_MECHANISM_SET: ReadonlySet<string> = new Set(BRIDGE_MECHANISMS)

/** How the fact was extracted. `regex-fallback` is admitted for legacy or
 *  opaque formats only and can NEVER render as a structural/import_based tier. */
export const BRIDGE_EVIDENCE_KINDS = ["ast", "import-row", "marker-comment", "regex-fallback"] as const
export type BridgeEvidenceKind = (typeof BRIDGE_EVIDENCE_KINDS)[number]
export const BRIDGE_EVIDENCE_KIND_SET: ReadonlySet<string> = new Set(BRIDGE_EVIDENCE_KINDS)

/** Categorical certainty. No numeric confidence: 0.85 was a literal, not a
 *  measurement, and it mixed the resolver's confidence in a name with the
 *  bridge's own evidence. */
export const BRIDGE_CERTAINTIES = ["declared", "resolved", "derived", "candidate"] as const
export type BridgeCertainty = (typeof BRIDGE_CERTAINTIES)[number]
export const BRIDGE_CERTAINTY_SET: ReadonlySet<string> = new Set(BRIDGE_CERTAINTIES)

export const BRIDGE_ENDPOINT_KINDS = ["symbol", "file", "route", "external"] as const
export type BridgeEndpointKind = (typeof BRIDGE_ENDPOINT_KINDS)[number]
export const BRIDGE_ENDPOINT_KIND_SET: ReadonlySet<string> = new Set(BRIDGE_ENDPOINT_KINDS)

/** One end of a bridge fact, at the granularity the mechanism actually resolves. */
export interface BridgeEndpoint {
  kind: BridgeEndpointKind
  /** symbol name, project-relative file path, route key, or external name */
  name: string
  /** file the endpoint lives in (symbol/route) — project-relative when known */
  file?: string
  /** declaration line for a symbol, witness line for a site */
  line?: number
  /** HTTP method for a route endpoint (`GET`/`POST`/...), upper-case */
  method?: string
}

/** What an analyzer emits on ParseResult.bridgeFacts. */
export interface BridgeFact {
  mechanism: BridgeMechanism
  /** which end is the definition/handler/provider side. A `defines` fact plus a
   *  `requests` fact on the same contract form one pairing; `generates` links
   *  generated artifact → schema; `binds` links declaration → definition;
   *  `spawns` links caller → script; `imports` links file → target file. */
  role: "defines" | "requests" | "binds" | "spawns" | "generates" | "imports"
  evidenceKind: BridgeEvidenceKind
  certainty: BridgeCertainty
  /** The side that owns the behaviour (handler, caller, generated file, decl). */
  from: BridgeEndpoint
  /** The contract key side (route endpoint, channel, ABI name, schema file, …).
   *  For file-level facts both ends are files and `from` imports/spawns `to`. */
  to: BridgeEndpoint
  /** Shared key used to join facts across languages. Required for pairing
   *  mechanisms (http-contract, platform-channel, ffi, message-contract, abi-link). */
  contractKey?: string
  /** The witness anchor: a source span, literal, decorator, import specifier. */
  witness?: string
  /** Site line (the line the hand-off happens on; not the declaration line). */
  line?: number
  /** Language of the source file, when the analyzer knows a finer dialect. */
  sourceLanguage?: string
  /** Language the contract targets, when the mechanism implies it. */
  targetLanguage?: string
}

/** Normalize an HTTP route path by string operations only (the repo's no-regex
 *  rule applies to analyzers; this helper is shared by the pairing pass).
 *  Flask `<int:uid>`, Express `:id`, template `${id}`, ASP.NET/Spring `{id}`
 *  all collapse to the same positional placeholder `{}`; a catch-all remains
 *  distinct. Query/hash and trailing slashes drop; absolute origins drop. */
export function normalizeBridgeRoutePath(raw: string): string | null {
  let p = String(raw ?? "").trim()
  if (p === "") return null
  // absolute URL → path
  const scheme = p.indexOf("://")
  if (scheme > 0) {
    const rest = p.slice(scheme + 3)
    const slash = rest.indexOf("/")
    p = slash >= 0 ? rest.slice(slash) : "/"
  }
  // template base `${BASE}/x` or `BASE + '/x'` arrives as the suffix; strip a
  // leading base hole before the first slash.
  if (p.startsWith("${")) {
    const close = p.indexOf("}")
    if (close > 0 && p[close + 1] === "/") p = p.slice(close + 1)
  }
  if (!p.startsWith("/")) return null
  const q = p.indexOf("?")
  if (q >= 0) p = p.slice(0, q)
  const h = p.indexOf("#")
  if (h >= 0) p = p.slice(0, h)
  while (p.length > 1 && p.endsWith("/")) p = p.slice(0, -1)
  if (p.length <= 1) return null
  const segments = p.slice(1).split("/")
  const out: string[] = []
  for (const seg of segments) {
    if (seg === "") continue
    let s = seg
    // `${...}` template hole
    while (s.includes("${")) {
      const a = s.indexOf("${")
      const b = s.indexOf("}", a)
      if (b < 0) break
      s = s.slice(0, a) + "{}" + s.slice(b + 1)
    }
    // Flask `<int:uid>` / `<uid>`
    if (s.startsWith("<") && s.endsWith(">")) {
      s = s.includes("*") ? "{*}" : "{}"
    }
    // Express `:id`
    if (s.startsWith(":") && s.length > 1) s = "{}"
    // ASP.NET/Spring `{id}`, `{id:int}`, `{*path}`
    if (s.startsWith("{") && s.endsWith("}")) {
      s = s.includes("*") ? "{*}" : "{}"
    }
    out.push(s)
  }
  return out.length === 0 ? null : "/" + out.join("/")
}

export function normalizeBridgeMethod(method: string | undefined | null): string | null {
  if (typeof method !== "string") return null
  const m = method.trim().toUpperCase()
  // `ALL` is Express `app.all('/x', h)` / NestJS `@All()` — the route answers EVERY verb, the
  // same wildcard as `*`/`ANY` in routeKeyMatches (`d.method !== "*"`). Returning the literal
  // "ALL" made the key `ALL /api/x` never match a `GET /api/x` request.
  if (m === "" || m === "*" || m === "ANY" || m === "ALL") return null
  return m
}

/** A normalized route key used for pairing, e.g. `GET /api/users/{}`. */
export function routeContractKey(method: string | undefined | null, path: string): string | null {
  const norm = normalizeBridgeRoutePath(path)
  if (norm === null) return null
  const m = normalizeBridgeMethod(method)
  return `${m ?? "*"} ${norm}`
}

/** Does a definition route (possibly a pattern with `{}`) match a concrete
 *  request path? Segment-by-segment; a `{*}` catches a tail. */
export function routeKeyMatches(defKey: string, requestKey: string): boolean {
  const split = (k: string): { method: string; path: string } | null => {
    const i = k.indexOf(" ")
    if (i <= 0) return null
    return { method: k.slice(0, i), path: k.slice(i + 1) }
  }
  const d = split(defKey)
  const r = split(requestKey)
  if (!d || !r) return false
  if (d.method !== "*" && r.method !== "*" && d.method !== r.method) return false
  const ds = d.path.slice(1).split("/")
  const rs = r.path.slice(1).split("/")
  for (let i = 0; i < ds.length; i++) {
    const seg = ds[i]!
    if (seg === "{*}") return i === ds.length - 1 && rs.length > i
    const actual = rs[i]
    if (actual === undefined) return false
    if (!seg.includes("{")) {
      if (seg !== actual) return false
      continue
    }
    // `file-{}` style: literal prefix/suffix around one or more holes
    const parts = seg.split("{}")
    if (i === ds.length - 1 && rs.length !== ds.length) return false
    if (parts[0] && !actual.startsWith(parts[0]!)) return false
    const tail = parts[parts.length - 1]!
    if (tail && !actual.endsWith(tail)) return false
    if (actual.length < parts[0]!.length + tail.length) return false
  }
  return ds.length === rs.length
}

/** Does a QUALIFIED gRPC route (`/<pkg>.<Service>/<Rpc>`, emitted by the protobuf
 *  extractor) match a BARE one (`/<Service>/<Rpc>`, emitted by a hand-written Rust tonic
 *  server/client, where the package is not written)? Bounded to gRPC-shaped keys: exactly
 *  two segments, the RPC segment starts upper-case, and the service segment's last dotted
 *  component starts upper-case; the service leaf and the RPC must be equal. This rejects
 *  ordinary REST paths (`/api/users`, `/v2/users`, `/Users/list` vs `/Admin/list`). */
export function grpcKeyMatches(qualifiedKey: string, bareKey: string): boolean {
  const split = (k: string): { method: string; seg: [string, string] } | null => {
    const sp = k.indexOf(" ")
    if (sp <= 0) return null
    const path = k.slice(sp + 1)
    if (!path.startsWith("/")) return null
    const parts = path.slice(1).split("/")
    if (parts.length !== 2) return null
    return { method: k.slice(0, sp), seg: [parts[0]!, parts[1]!] }
  }
  const isUpper = (x: string): boolean => x.length > 0 && x[0]! >= "A" && x[0]! <= "Z"
  const a = split(qualifiedKey)
  const b = split(bareKey)
  if (!a || !b) return false
  if (a.method !== b.method) return false
  const grpcShaped = (x: { seg: [string, string] }): boolean =>
    isUpper(x.seg[1]) && isUpper(x.seg[0].slice(x.seg[0].lastIndexOf(".") + 1))
  if (!grpcShaped(a) || !grpcShaped(b)) return false
  const leaf = (s: string): string => s.slice(s.lastIndexOf(".") + 1)
  const aQualified = a.seg[0].includes(".")
  const bQualified = b.seg[0].includes(".")
  // Both sides spell a package: the packages must be IDENTICAL. Matching only the leaf turned
  // `a.Hello/SayHello` into a pair for `b.Hello/SayHello` (RUST-W4-X-03).
  if (aQualified && bQualified) return a.seg[0] === b.seg[0] && a.seg[1] === b.seg[1]
  // One side is bare (hand-written Rust cannot spell the package): compare the service leaf.
  return leaf(a.seg[0]) === leaf(b.seg[0]) && a.seg[1] === b.seg[1]
}

// ─────────────────────────────────────────────────────────────────────────────
// LANGUAGE CLUSTERS — the coverage rule the owner asked for: do not link two
// languages and silently miss the third that is commonly present in the same
// project. A cluster is a set of languages that co-occur in a real stack and
// the mechanisms that genuinely connect them. When a project contains a
// language from a cluster, the whole cluster is "in scope": the pairing pass
// reports a cluster as COVERED only if every cluster language present on disk
// emitted at least one fact for at least one of the cluster's mechanisms.
//
// This is NOT an allowlist of permitted pairs (that was the removed P02 policy).
// It is a completeness checklist over stacks: the contract is still required
// for every pair; the cluster only says which languages we must NOT forget.
// ─────────────────────────────────────────────────────────────────────────────
export interface LanguageCluster {
  id: string
  /** Human label, for reports. */
  label: string
  /** Languages that commonly co-occur in this stack. */
  languages: readonly string[]
  /** The mechanisms that actually connect these languages in this stack. */
  mechanisms: readonly BridgeMechanism[]
  /** Languages whose presence activates the cluster. */
  triggers: readonly string[]
}

export const LANGUAGE_CLUSTERS: readonly LanguageCluster[] = [
  {
    id: "flutter-mobile",
    label: "Flutter/Dart mobile app + platform hosts + verification + build",
    // A Flutter mobile app is never dart alone: Android host is Kotlin (or
    // Java), iOS host is Swift (or Objective-C), and the native boundaries are
    // platform channels or FFI.
    languages: ["dart", "kotlin", "swift", "objective-c", "java", "c", "cpp", "groovy"],
    mechanisms: ["platform-channel", "ffi", "abi-link", "generated-code", "subprocess", "schema-contract"],
    triggers: ["dart", "kotlin", "swift"],
  },
  {
    id: "flutter-verification",
    label: "Flutter/Node stack verified by Python scripts",
    languages: ["dart", "python", "typescript", "javascript", "bash"],
    mechanisms: ["subprocess", "http-contract", "generated-code"],
    triggers: ["dart", "python"],
  },
  {
    id: "nextjs-fullstack",
    label: "Next.js/React frontend + Node.js backend + shared GraphQL/REST",
    languages: ["typescript", "javascript", "tsx", "jsx", "html", "css", "scss", "graphql", "json"],
    mechanisms: ["http-contract", "import-path", "generated-code", "schema-contract", "platform-channel"],
    triggers: ["typescript", "javascript", "tsx", "jsx"],
  },
  {
    id: "web-backend",
    label: "Web frontend ↔ API backend (Node/Python/Java/Kotlin/Go/C#/PHP/Ruby)",
    languages: ["typescript", "javascript", "python", "java", "kotlin", "go", "csharp", "php", "ruby", "rust"],
    mechanisms: ["http-contract", "schema-contract", "message-contract", "generated-code"],
    triggers: ["python", "java", "kotlin", "go", "csharp", "php", "ruby", "rust"],
  },
  {
    id: "jvm-interop",
    label: "JVM family (Java/Kotlin/Scala/Groovy/Gradle)",
    languages: ["java", "kotlin", "scala", "groovy"],
    mechanisms: ["ffi", "platform-channel", "abi-link", "subprocess", "generated-code"],
    triggers: ["java", "kotlin", "scala", "groovy"],
  },
  {
    id: "native-bridge",
    label: "Native boundary (C/C++/Rust/Go/Swift/ObjC + host language)",
    languages: ["c", "cpp", "rust", "go", "swift", "objective-c", "csharp", "python", "java", "kotlin", "dart"],
    mechanisms: ["ffi", "abi-link", "include-chain", "generated-code"],
    triggers: ["c", "cpp", "rust", "go", "swift", "objective-c", "csharp"],
  },
  {
    id: "idl-codegen",
    label: "Schema/IDL code generation (protobuf/GraphQL/OpenAPI → any consumer)",
    languages: ["protobuf", "graphql", "json", "yaml", "typescript", "javascript", "python", "go", "java", "kotlin", "csharp", "cpp", "c", "ruby", "dart", "swift", "rust"],
    mechanisms: ["generated-code", "schema-contract", "http-contract"],
    triggers: ["protobuf", "graphql"],
  },
  {
    id: "node-tooling",
    label: "Node.js/TypeScript backend + build scripts + Python verification",
    languages: ["typescript", "javascript", "python", "bash", "groovy", "java"],
    mechanisms: ["subprocess", "import-path", "http-contract", "generated-code"],
    triggers: ["typescript", "javascript"],
  },
]

/** Normalize a language label to the family the contract uses, so `.tsx` and
 *  `.ts` do not count as two different languages for cluster coverage. */
export function bridgeLanguageFamily(language: string | null | undefined): string {
  const l = String(language ?? "").trim().toLowerCase()
  if (l === "tsx" || l === "mts" || l === "cts") return "typescript"
  if (l === "jsx" || l === "mjs" || l === "cjs") return "javascript"
  if (l === "") return ""
  return l
}

/** Best-effort language from a file path, used ONLY for self-pairing facts whose
 *  target side is a file (a spawn literal, a generated artifact, a route target).
 *  A path with no known extension returns "" (never guessed). */
export function inferLanguageFromFile(file: string | null | undefined): string {
  const f = String(file ?? "").trim().toLowerCase()
  if (f === "") return ""
  const dot = f.lastIndexOf(".")
  if (dot < 0) return ""
  const ext = f.slice(dot + 1)
  const map: Record<string, string> = {
    ts: "typescript", tsx: "typescript", mts: "typescript", cts: "typescript",
    js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
    py: "python", dart: "dart", kt: "kotlin", kts: "kotlin", java: "java",
    // JVM family (JAVA-W5-X-15): `.scala`/`.groovy` were missing from this map, so a
    // self-pair fact whose TARGET is a Scala/Groovy file (a JVM dotted import candidate
    // `src/main/scala/...`, a `ProcessBuilder` spawning `tool.scala`, a generated
    // artifact) resolved its target language to "" and `differentFamily()` refused it —
    // every such link was silently dropped. The language labels match the analyzers.
    scala: "scala", sc: "scala", groovy: "groovy", gradle: "groovy",
    swift: "swift", go: "go", rs: "rust", rb: "ruby", php: "php", cs: "csharp",
    c: "c", h: "c", cpp: "cpp", cc: "cpp", hpp: "cpp", sh: "bash", bash: "bash",
    proto: "protobuf", graphql: "graphql", gql: "graphql", sql: "sql", rb2: "ruby",
    // web association stack (js-wave3): an html/css/scss/library target must infer its language so
    // self-pairing import-path facts link across families (html -> css, html -> js, css -> scss).
    html: "html", htm: "html", css: "css", scss: "scss", sass: "scss",
    vue: "vue", svelte: "svelte",
    // TS-C5-006: a code file importing a JSON/YAML data file (`import pkg from
    // '../package.json'`, `import IconCategories from './icons-categories.json'`) is a
    // real import row naming a real project file; without the mapping the target's
    // language inferred as "" and the self-pair never formed (measured on element-plus:
    // 2 such imports, `scripts/gen-version.ts` and `icons.vue`).
    json: "json", yaml: "yaml", yml: "yaml",
  }
  return map[ext] ?? ""
}

/** The clusters a project activates, given the languages present on disk. */
export function clustersInScope(presentLanguages: readonly string[]): LanguageCluster[] {
  const present = new Set(presentLanguages.map(bridgeLanguageFamily))
  return LANGUAGE_CLUSTERS.filter((c) => c.triggers.some((t) => present.has(t)))
}

/** The set of languages a project is expected to have a bridge story for.
 *  Returns every cluster language that is present on disk (the ones we can
 *  actually connect). A cluster member absent from disk is not "missing" — it
 *  simply is not in this project. */
export function expectedBridgeLanguages(presentLanguages: readonly string[]): Set<string> {
  const present = new Set(presentLanguages.map(bridgeLanguageFamily))
  const expected = new Set<string>()
  for (const cluster of clustersInScope(presentLanguages)) {
    for (const lang of cluster.languages) {
      const fam = bridgeLanguageFamily(lang)
      if (present.has(fam)) expected.add(fam)
    }
  }
  return expected
}

/** Validate one analyzer-emitted fact. Returns the reason it is refused, or
 *  null when it is admissible. The same rules the store and the gate enforce. */
export function bridgeFactRefusal(fact: BridgeFact): string | null {
  if (!fact || typeof fact !== "object") return "fact is not an object"
  if (!BRIDGE_MECHANISM_SET.has(fact.mechanism)) return `mechanism ${JSON.stringify(fact.mechanism)} is not in the closed vocabulary`
  if (!BRIDGE_EVIDENCE_KIND_SET.has(fact.evidenceKind)) return `evidenceKind ${JSON.stringify(fact.evidenceKind)} is not declared`
  if (!BRIDGE_CERTAINTY_SET.has(fact.certainty)) return `certainty ${JSON.stringify(fact.certainty)} is not declared`
  if (!["defines", "requests", "binds", "spawns", "generates", "imports"].includes(fact.role)) return `role ${JSON.stringify(fact.role)} is not declared`
  for (const [label, ep] of [["from", fact.from], ["to", fact.to]] as const) {
    if (!ep || typeof ep !== "object") return `${label} endpoint missing`
    if (!BRIDGE_ENDPOINT_KIND_SET.has(ep.kind)) return `${label}.kind ${JSON.stringify(ep.kind)} is not declared`
    if (typeof ep.name !== "string" || ep.name.trim() === "") return `${label}.name is empty`
  }
  // A name match alone is never evidence: a fact grounded only in a name
  // collision must say `candidate`, and a pairing mechanism needs a contract key.
  const needsKey: ReadonlySet<string> = new Set(["http-contract", "platform-channel", "ffi", "message-contract", "abi-link"])
  if (needsKey.has(fact.mechanism) && (typeof fact.contractKey !== "string" || fact.contractKey.trim() === "")) {
    return `${fact.mechanism} requires a contractKey`
  }
  if (fact.certainty === "candidate" && fact.evidenceKind === "ast") {
    // admissible: an AST-derived candidate is still labelled candidate
  }
  return null
}

/** A pairing produced by the shared join of two facts on the same contract key. */
export interface BridgePairing {
  mechanism: BridgeMechanism
  contractKey: string
  defineFactId: string
  requestFactId: string
  /** The two endpoint languages, computed from the stored facts. */
  defineLanguage: string | null
  requestLanguage: string | null
  /** `1:1`, `1:N`, `M:N` — the cardinality of this contract key's join. */
  cardinality: string
}

/** Join facts by contract key into pairings. The join is deliberately pure and
 *  language-blind: cardinality falls out of the data. Rules per mechanism:
 *   - `http-contract`: a `defines` route with method+path and a `requests` route
 *     whose method+path matches (exact or pattern); cross-family only.
 *   - `platform-channel`: define side handles a channel+method (`*` = any);
 *     request invokes the same channel+method; cross-family only.
 *   - `ffi` / `abi-link`: define (`binds` declaration) and `binds` native
 *     definition share the ABI name; cross-family only; ambiguity is left
 *     unpaired rather than guessed.
 *   - `message-contract`: define/requests share the topic key.
 *   - `schema-contract`: a schema `defines` fact and a consumer `requests` fact
 *     share the contract key (`Query.user`, `GET /api/users/{}`); a schema route
 *     define also joins an `http-contract` `requests` fact via the route predicate.
 *   - `generated-code`: the fact itself pairs generated file → schema; each
 *     fact is its own pairing (1:1 per artifact, 1:N per schema across artifacts).
 *   - `subprocess` / `import-path` / `include-chain`: the fact itself IS the
 *     pairing (from → to); with `knownFiles` supplied the target must be one of
 *     the project's files.
 */
export function pairBridgeFacts(
  facts: ReadonlyArray<{ id: string; fact: BridgeFact; language: string | null }>,
  opts: { knownFiles?: ReadonlySet<string> } = {},
): BridgePairing[] {
  // DETERMINISM (2027-01-01): the facts arrive in the store's INSERTION order (the pairing
  // pass reads `brain_bridge_fact` without an ORDER BY, and workers insert in completion
  // order). For a SYMMETRIC `binds` pair the orientation (which side is define, which is
  // request) came from that order, so a full index and a `--post` re-pair of the SAME facts
  // could write different link sets — measured on the bridge-flow fixture: full index 28
  // links, `--post` 27 (the ABI dedupe keeps one orientation per (key, define, request)).
  // Sort by fact id here so the join is a pure function of the fact SET, not of arrival
  // order: one deterministic output for the same facts, on every path.
  const ordered = [...facts].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  facts = ordered
  const knownFiles = opts.knownFiles
  /** The census paths a self-pair fact's target may name, in RESOLUTION ORDER.
   *  TS-C4-006 required the target to exist in the project; TS-C5-002 adds the
   *  ordinary extension/index resolution an import specifier uses, because an
   *  extensionless specifier (`./constants`, `./affix`, `../../composables/lang`)
   *  names a real project file (`constants.ts`, `affix.ts`) that the exact-path
   *  check never saw. Measured on element-plus: 2,221 of 2,951 import-path facts
   *  are extensionless, and only 2 of the 597 vue→typescript imports linked — a
   *  Vue SFC importing a TS composable without writing `.ts` is the normal shape.
   *  The order is the TS/Vite resolution order (`.ts` before `.vue`; directory
   *  `index.*` after the file forms), so an ambiguous stem (`alert.ts` and
   *  `alert.vue`) resolves the way the compiler resolves it — a declared order,
   *  not a guess, and the FIRST existing candidate is the one the specifier names. */
  const TARGET_PROBE_EXT = [
    "", ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs",
    ".d.ts", ".vue", ".svelte", ".json", ".scss", ".css", ".sass", ".less",
    ".py", ".go", ".rs", ".java", ".kt", ".scala", ".cs", ".c", ".cc", ".cpp", ".h", ".hpp",
    ".rb", ".php", ".swift", ".dart", ".lua",
  ]
  const TARGET_INDEX = [
    "index.ts", "index.tsx", "index.js", "index.jsx", "index.mjs", "index.cjs",
    "index.vue", "index.d.ts", "__init__.py",
  ]
  const resolveTargetPath = (f: { fact: BridgeFact; language: string | null }): string | null => {
    const raw = String(f.fact.to.file ?? f.fact.to.name ?? "").trim().replace(/\\/g, "/")
    if (raw === "") return null
    let rel = raw
    if (raw.startsWith("./") || raw.startsWith("../")) {
      const src = String(f.fact.from.file ?? "").replace(/\\/g, "/")
      const dir = src.includes("/") ? src.slice(0, src.lastIndexOf("/")) : ""
      const parts = (dir ? `${dir}/${raw}` : raw).split("/")
      const out: string[] = []
      for (const seg of parts) {
        if (seg === "" || seg === ".") continue
        if (seg === "..") { out.pop(); continue }
        out.push(seg)
      }
      rel = out.join("/")
    }
    if (knownFiles) {
      // The fact's own target first (exact), then extension / index resolution.
      if (knownFiles.has(rel)) return rel
      const base = rel.replace(/\.(js|jsx|mjs|cjs)$/i, "")
      const esmShift = [".ts", ".tsx", ".vue", ".d.ts"]
      for (const ext of TARGET_PROBE_EXT) {
        if (ext !== "" && knownFiles.has(rel + ext)) return rel + ext
      }
      for (const idx of TARGET_INDEX) {
        if (knownFiles.has(rel + "/" + idx)) return rel + "/" + idx
      }
      for (const ext of esmShift) {
        if (base !== rel && knownFiles.has(base + ext)) return base + ext
      }
      return null
    }
    // No census: keep the old exact spelling (the caller cannot verify a probe).
    return rel
  }
  /** True when the self-pair target names a project file (TS-C4-006 + TS-C5-002). */
  const targetExists = (f: { fact: BridgeFact; language: string | null }): boolean => {
    if (!knownFiles) return true
    return resolveTargetPath(f) !== null
  }
  const out: BridgePairing[] = []
  const differentFamily = (a: string | null, b: string | null): boolean => {
    const fa = bridgeLanguageFamily(a)
    const fb = bridgeLanguageFamily(b)
    return fa !== "" && fb !== "" && fa !== fb
  }
  /** The contract's own rule, enforced for every pairing path: a fact whose ONLY
   *  evidence is a shared name is `candidate` and MUST NOT materialise a link.
   *  (The doc states it; the first implementation filtered neither the self-pair
   *  path nor the defines×requests join, so two candidates on one contract key
   *  produced a link.) */
  const isCandidate = (f: { fact: BridgeFact }): boolean => f.fact.certainty === "candidate"
  const selfPair = (f: { id: string; fact: BridgeFact; language: string | null }): void => {
    if (isCandidate(f)) return
    // Self-pairing facts (a spawn → script, an import → file, a generated
    // artifact → schema) are only cross-language when the target side is known
    // to be a DIFFERENT language family. Same-family edges are not this layer's
    // business — the ordinary resolver already records them.
    if (!targetExists(f)) return
    // The RESOLVED target file decides the target language (an extensionless
    // specifier `./constants` resolves to `constants.ts`); the raw specifier has
    // no extension to infer from.
    const resolved = resolveTargetPath(f)
    const targetLanguage = f.fact.targetLanguage ?? inferLanguageFromFile(resolved ?? f.fact.to.file)
    if (!differentFamily(f.language, targetLanguage)) return
    out.push({
      mechanism: f.fact.mechanism,
      contractKey: f.fact.contractKey ?? `${f.fact.mechanism}:${f.fact.from.name}->${resolved ?? f.fact.to.name}`,
      defineFactId: f.id,
      requestFactId: f.id,
      defineLanguage: f.language,
      requestLanguage: targetLanguage,
      cardinality: "1:1",
    })
  }
  type FactRow = { id: string; fact: BridgeFact; language: string | null }
  const grouped = new Map<string, { defs: FactRow[]; reqs: FactRow[] }>()
  // TS-C4-007: an OpenAPI schema defines a route (schema-contract `defines` keyed
  // `GET /api/users/{}`), while a consumer (TS fetch, Python requests, ...) emits
  // an http-contract `requests` fact keyed the same way. The two are different
  // mechanisms, so the mechanism-grouped loop below never compared them. Collect
  // schema-contract route defines and http-contract requests and join them with the
  // same route predicate. `schema-contract` stays its own mechanism in the output link.
  const schemaRouteDefs: FactRow[] = []
  const httpRequests: FactRow[] = []
  // JAVA-W5-X-13 (2026-12-31): a schema route define ALSO joins the server route that IMPLEMENTS
  // it (an http-contract `defines` on the same method+path, cross-family) — an OpenAPI spec and
  // the Java Spring controller that serves it are one contract, and until now a schema define
  // only joined a CLIENT `requests` fact. Same route predicate; the link's mechanism stays
  // `schema-contract` (the schema is the contract, the server is one implementer).
  const httpDefines: FactRow[] = []
  for (const f of facts) {
    if (isCandidate(f)) continue
    const mechanism = f.fact.mechanism
    if (mechanism === "subprocess" || mechanism === "import-path" || mechanism === "include-chain" || mechanism === "generated-code") {
      selfPair(f)
      continue
    }
    if (mechanism === "schema-contract" && f.fact.role === "defines" && f.fact.contractKey) schemaRouteDefs.push(f)
    if (mechanism === "http-contract" && f.fact.role === "requests") httpRequests.push(f)
    if (mechanism === "http-contract" && f.fact.role === "defines") httpDefines.push(f)
    // `schema-contract` is a JOIN: a schema `defines` fact and a consumer `requests`
    // fact share the contract key (`Query.user`, `GET /api/users`, ...). It used to
    // self-pair, which meant a GraphQL consumer request could never link the schema
    // that defines its field (TS-C4-001). Its `binds`/`generates` facts have no
    // counterpart and simply produce no pair.
    // JAVA-R2-X-020 (round-2, 2026-12-27): `http-contract` and `platform-channel` pair by a
    // MATCH PREDICATE (`routeKeyMatches` / channel `*` wildcard), not by key equality — a
    // pattern definition `GET /api/users/{}` and a concrete request `GET /api/users/5` have
    // DIFFERENT contract keys. Grouping by `mechanism|contractKey` put them in separate groups
    // so `routeKeyMatches` below was never reached and no pattern route ever paired
    // (measured: TS fetch `/api/users/5` + Java `@GetMapping("/users/{id}")` produced facts
    // but no link). Those two mechanisms group by MECHANISM alone; the equality mechanisms
    // (ffi/abi-link/message-contract) keep the exact-key grouping.
    // JAVA-W3-X-001: `ffi` and `abi-link` are the SAME symmetric ABI contract class
    // (the doc: "`ffi` / `abi-link`: define (`binds` declaration) and `binds` native").
    // A RegisterNatives entry (`abi-link`, keyed by the canonical `Java_…` ABI name)
    // must pair with the Java `native` declaration (`ffi`, same ABI key), so the two
    // mechanisms group together under one ABI group; an equality mechanism that is not
    // an ABI one keeps its own mechanism-prefixed group.
    const isAbi = mechanism === "ffi" || mechanism === "abi-link"
    const key = mechanism === "http-contract" || mechanism === "platform-channel"
      ? mechanism
      : isAbi
        ? `abi|${f.fact.contractKey ?? ""}`
        : `${mechanism}|${f.fact.contractKey ?? ""}`
    if (!grouped.has(key)) grouped.set(key, { defs: [], reqs: [] })
    const g = grouped.get(key)!
    if (f.fact.role === "defines" || f.fact.role === "binds") {
      // `binds` has a declaration side and a definition side; the side with a
      // non-native language is the one we keep as the "definition". The pair
      // join below treats every `binds` fact uniformly by language family.
      g.defs.push(f)
    } else if (f.fact.role === "requests") {
      g.reqs.push(f)
    }
  }
  for (const [, g] of grouped) {
    if (g.defs.length === 0) continue
    // A candidate never reaches a group: the loader above skipped it (XL-C-001).
    // For `binds` (ffi/abi-link) BOTH sides are `binds` facts on the same ABI
    // name: pair every cross-language combination of them. For the route and
    // channel mechanisms the join is defines × requests.
    // JAVA-R2-X-024 (round-2, 2026-12-27): `message-contract` pairs DEFINE × REQUEST
    // (producer/consumer on the same topic key — see the rule list above), not binds × binds.
    // Including it in the `binds` group made `reqs` the DEFINE list, so a `defines`+`requests`
    // message pair could never link (probe `msg-pair-probe.ts`: []). Only the ABI mechanisms
    // (ffi / abi-link) are symmetric binds pairs.
    const isBindPair = g.defs.some((f) => f.fact.mechanism === "ffi" || f.fact.mechanism === "abi-link")
    const defs = g.defs
    const reqs = isBindPair ? g.defs : g.reqs
    if (defs.length === 0 || reqs.length === 0) continue
    // RUST-W4-X-09 (wave 5): cardinality is a property of the COMPLETE cross-family pair set
    // for a CONTRACT KEY, never of the order facts arrived in. The old `pairCount` was
    // local to the (mechanism) group, so two unrelated route keys (`GET /a` and `GET /b`) in
    // the http-contract group gave the second key `M:N` although it has exactly one pair.
    // Count every key first, then label all pairings of a key consistently.
    const groupPairs: Omit<BridgePairing, "cardinality">[] = []
    for (let di = 0; di < defs.length; di++) {
      for (let ri = 0; ri < reqs.length; ri++) {
        const d = defs[di]!
        const r = reqs[ri]!
        if (d.id === r.id) continue
        // A `binds` pair is symmetric: emit once per unordered pair (i < j).
        if (isBindPair && ri <= di) continue
        if (!differentFamily(d.language, r.language)) continue
        const mech = d.fact.mechanism
        let matches = false
        if (mech === "http-contract") {
          const dk = routeContractKey(d.fact.to.method ?? d.fact.from.method, d.fact.to.kind === "route" ? d.fact.to.name : d.fact.from.name)
          const rk = routeContractKey(r.fact.to.method ?? r.fact.from.method, r.fact.to.kind === "route" ? r.fact.to.name : r.fact.from.name)
          // routeKeyMatches first (exact/wildcard); then the bounded gRPC qualified-vs-bare
          // fallback (`/<pkg>.<Service>/<Rpc>` from the .proto vs `/<Service>/<Rpc>` from
          // hand-written Rust tonic source, RUST-W3-X-04).
          matches = dk !== null && rk !== null && (routeKeyMatches(dk, rk) || grpcKeyMatches(dk, rk) || grpcKeyMatches(rk, dk))
          // RUST-W4-X-03 follow-up (wave 5): a BARE gRPC key (`/Hello/SayHello`, no package) may
          // pair with a qualified proto definition (`/a.Hello/SayHello`) only when that service
          // leaf is unambiguous. Two qualified definitions with the same leaf (two packages) are
          // both candidates for one bare request — the contract refuses ambiguity rather than
          // guessing one, so the leaf fallback is withheld when >1 qualified def shares the leaf.
          if (matches && grpcKeyMatches(dk!, rk!)) {
            // The key is `<METHOD> <path>`; the SERVICE segment is the first path segment.
            const pathOf = (k: string): string => k.slice(k.indexOf(" ") + 1)
            const isQualified = (k: string): boolean => {
              const p = pathOf(k)
              const svc = p.slice(1).split("/")[0] ?? ""
              return svc.includes(".")
            }
            const qualKey = isQualified(dk!) ? dk! : isQualified(rk!) ? rk! : null
            const bareKey = isQualified(dk!) ? rk! : isQualified(rk!) ? dk! : null
            if (qualKey !== null && bareKey !== null) {
              // The LEAF is the service's last dotted component plus the rpc — the same pair
              // `grpcKeyMatches` compares when one side is bare.
              const leafOf = (k: string): string => {
                const parts = pathOf(k).slice(1).split("/")
                const svc = parts[0] ?? ""
                const svcLeaf = svc.slice(svc.lastIndexOf(".") + 1)
                return svcLeaf + "/" + (parts[1] ?? "")
              }
              const targetLeaf = leafOf(qualKey)
              const candidates = defs.filter((df) => {
                const xk = routeContractKey(df.fact.to.method ?? df.fact.from.method, df.fact.to.kind === "route" ? df.fact.to.name : df.fact.from.name)
                return xk !== null && xk !== bareKey && grpcKeyMatches(xk, bareKey) && leafOf(xk) === targetLeaf
              })
              if (candidates.length > 1) matches = false
            }
          }
        } else if (mech === "platform-channel") {
          matches = (d.fact.contractKey ?? "") === (r.fact.contractKey ?? "")
        } else if (mech === "ffi" || mech === "abi-link") {
          matches = (d.fact.contractKey ?? "") === (r.fact.contractKey ?? "")
        } else if (mech === "message-contract") {
          matches = (d.fact.contractKey ?? "") === (r.fact.contractKey ?? "")
        } else if (mech === "schema-contract") {
          matches = (d.fact.contractKey ?? "") !== "" && (d.fact.contractKey ?? "") === (r.fact.contractKey ?? "")
        }
        if (matches) {
          // The bucket key is the DEFINE side's contract key (`GET /users/{}`), so a pattern
          // route with two concrete requests (`GET /users/1`, `GET /users/2`) is ONE contract
          // key with two pairs -> M:N; two unrelated keys (`GET /a`, `GET /b`) stay 1:1.
          groupPairs.push({
            mechanism: mech,
            contractKey: d.fact.contractKey ?? "",
            defineFactId: d.id,
            requestFactId: r.id,
            defineLanguage: d.language,
            requestLanguage: r.language,
          })
        }
      }
    }
    // RUST-W6-X-02 (wave 6): a C/C++ symbol carrying `__declspec(dllexport)` or
    // `__attribute__((visibility("default")))` emits BOTH an `ffi/binds` fact (extractCFunctions)
    // and an `abi-link/binds` fact (extractAbiC) for the same contract key and file, so one
    // C++<->Rust hand-off produced TWO links. Dedupe the ABI class per (key, define language,
    // request language), preferring the `ffi` mechanism. Restricted to ABI bind-pair groups: an
    // http-contract group may legitimately hold two definitions of one route.
    let deduped: Omit<BridgePairing, "cardinality">[] = groupPairs
    if (isBindPair) {
      const abiSeen = new Map<string, Omit<BridgePairing, "cardinality">>()
      for (const pair of groupPairs) {
        const abiKey = `${pair.defineLanguage ?? ""}|${pair.requestLanguage ?? ""}|${pair.contractKey}`
        const prior = abiSeen.get(abiKey)
        if (!prior) { abiSeen.set(abiKey, pair); continue }
        if (prior.mechanism !== "ffi" && pair.mechanism === "ffi") abiSeen.set(abiKey, pair)
      }
      deduped = [...abiSeen.values()]
    }
    const bucketCounts = new Map<string, number>()
    for (const pair of deduped) {
      const bucket = pair.mechanism + "|" + pair.contractKey
      bucketCounts.set(bucket, (bucketCounts.get(bucket) ?? 0) + 1)
    }
    for (const pair of deduped) {
      const count = bucketCounts.get(pair.mechanism + "|" + pair.contractKey) ?? 1
      out.push({ ...pair, cardinality: count <= 1 ? "1:1" : "M:N" })
    }
  }
  // schema-contract route defines × http-contract requests, joined by the route
  // predicate (path patterns included). A schema file and its consumer are different
  // language families by construction (json/yaml vs code).
  for (const d of schemaRouteDefs) {
    const dk = routeContractKey(d.fact.to.method ?? d.fact.from.method, d.fact.to.kind === "route" ? d.fact.to.name : d.fact.from.name)
    if (dk === null) continue
    let pairCount = 0
    for (const r of [...httpRequests, ...httpDefines]) {
      if (r.id === d.id) continue
      if (!differentFamily(d.language, r.language)) continue
      const rk = routeContractKey(r.fact.to.method ?? r.fact.from.method, r.fact.to.kind === "route" ? r.fact.to.name : r.fact.from.name)
      if (rk === null || !routeKeyMatches(dk, rk)) continue
      pairCount++
      out.push({
        mechanism: "schema-contract",
        contractKey: d.fact.contractKey ?? dk,
        defineFactId: d.id,
        requestFactId: r.id,
        defineLanguage: d.language,
        requestLanguage: r.language,
        cardinality: pairCount <= 1 ? "1:1" : "M:N",
      })
    }
  }
  return out
}
