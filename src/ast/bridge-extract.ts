// ─────────────────────────────────────────────────────────────────────────────
// AST -> bridge facts. One extractor per language construct, walking the
// tree-sitter tree. No regex over source text; string literals are read from
// string/template nodes, never by scanning the file.
//
// An analyzer lane only needs to call `extractBridgeFacts` (or emit the same
// fact shapes itself) and return them as `ParseResult.bridgeFacts`. The
// indexer stores them in `brain_bridge_fact`; the pairing pass joins them by
// contract key. Nothing here invents a symbol endpoint: a route is an endpoint
// of kind `route`, a channel is the contract key, a script is a file.
// ─────────────────────────────────────────────────────────────────────────────
import {
  normalizeBridgeRoutePath,
  normalizeBridgeMethod,
  routeContractKey,
  inferLanguageFromFile,
  type BridgeFact,
  type BridgeEndpoint,
} from "./bridge-contract"
import { extractBridgeFactsForLangs } from "./bridge-extract-langs"
import { extractBridgeSchemaFacts } from "./bridge-extract-schema"
import { extractBridgeBrokerFacts } from "./bridge-extract-broker"

type TSNode = any

function childNodes(node: TSNode): TSNode[] {
  const out: TSNode[] = []
  if (!node) return out
  const n = typeof node.namedChildCount === "number" ? node.namedChildCount : node.childCount ?? 0
  for (let i = 0; i < n; i++) {
    const c = typeof node.namedChild === "function" ? node.namedChild(i) : node.child(i)
    if (c) out.push(c)
  }
  return out
}

function allChildren(node: TSNode): TSNode[] {
  const out: TSNode[] = []
  if (!node) return out
  for (let i = 0; i < (node.childCount ?? 0); i++) {
    const c = node.child(i)
    if (c) out.push(c)
  }
  return out
}

function walk(node: TSNode, visit: (n: TSNode) => void): void {
  if (!node) return
  visit(node)
  for (const c of allChildren(node)) walk(c, visit)
}

/** String literal nodes only — a string in a comment is not a node, and a
 *  template/string in code IS a literal by the grammar, so this is safe.
 *
 *  PY-R3-01: do NOT descend into a string node's children. Python spells a plain literal
 *  `string -> string_content`, and the old recursive walk pushed BOTH (`"/api"` twice:
 *  once unquoted from `string`, once as the `string_content` text) — so a one-literal
 *  keyword argument read as `["/api", "/api"]` and the `length === 1` prefix guard never
 *  fired. A node that is already a literal is pushed ONCE and its children are not
 *  visited. `concatenated_string` keeps its children walked because its pieces are real
 *  separate literals; everything else that matched as a single literal stops here. */
function stringLiterals(node: TSNode): string[] {
  const out: string[] = []
  const visit = (n: TSNode): void => {
    if (!n) return
    const t = String(n.type ?? "")
    const isLiteral =
      t === "string" || t === "template_string" || t === "string_literal" ||
      t === "interpreted_string_literal" || t === "raw_string_literal" ||
      t === "line_string_literal" || t === "multi_line_string_literal" ||
      t === "string_content" || t === "verbatim_string_literal" ||
      // CSS/SCSS spell a quoted string `string_value` (the @import/@use literal). It is a
      // literal-shaped node in that grammar only, so adding it changes no other lane.
      t === "string_value"
    if (isLiteral) {
      out.push(unquote(String(n.text ?? "")))
      return
    }
    if (t === "concatenated_string") {
      for (const c of allChildren(n)) visit(c)
      return
    }
    for (const c of allChildren(n)) visit(c)
  }
  visit(node)
  return out
}

function unquote(raw: string): string {
  let s = raw.trim()
  if (s.length >= 2) {
    const a = s[0]!
    const b = s[s.length - 1]!
    if ((a === "'" && b === "'") || (a === '"' && b === '"') || (a === "`" && b === "`")) s = s.slice(1, -1)
  }
  return s
}

export interface BridgeExtractInput {
  language: string
  filePath: string
  content: string
  /** Either the tree (with `.rootNode`) or the root node itself. */
  tree: TSNode
}

/** Entry point. Returns facts derived ONLY from AST nodes for the supported
 *  constructs. An unsupported language returns [] — that is a declared gap,
 *  not a silent "no bridges": the lane gate reports cluster coverage separately. */
export function extractBridgeFacts(input: BridgeExtractInput): BridgeFact[] {
  const { language, tree } = input
  const lang = String(language ?? "").toLowerCase()
  const facts: BridgeFact[] = []
  const root: TSNode = tree?.rootNode ?? tree
  if (!root) return facts
  try {
    if (lang === "typescript" || lang === "tsx" || lang === "javascript" || lang === "jsx") {
      extractJsRoutesAndRequests(root, input.filePath, facts)
      extractJsPlatformChannels(root, input.filePath, facts)
      extractJsSubprocess(root, input.filePath, facts)
      extractJsFfi(root, input.filePath, facts)
      extractTsDecoratorRoutes(root, input.filePath, facts)
      extractTsNodeAddonFacts(root, input.filePath, facts)
      extractTsGeneratedFacts(root, input.filePath, facts)
    } else if (lang === "python") {
      extractPythonRoutesAndRequests(root, input.filePath, facts)
      extractPythonResidualRoutes(root, input.filePath, facts)
      extractPythonGrpcRequests(root, input.filePath, facts)
      extractPythonSubprocess(root, input.filePath, facts)
      extractPythonFfi(root, input.filePath, facts)
    } else if (lang === "dart") {
      extractDartChannels(root, input.filePath, facts)
    } else if (lang === "java") {
      // JAVA (round-2 xl): one extractor that composes the class-level Spring/JAX-RS
      // prefix with the method-level route, emits JNI ABI facts, and reads Java HTTP clients.
      // The generic decorator extractor cannot compose the class prefix (it only sees the
      // method annotation) and skips `marker_annotation` nodes (`@GET`), and the FFI arm had no
      // Java side at all.
      extractJavaFacts(root, input.filePath, facts)
      extractMessageContracts(root, input.filePath, lang, facts)
    } else if (lang === "kotlin") {
      extractKotlinChannels(root, input.filePath, lang, facts)
      extractDecoratorRoutes(root, input.filePath, lang, facts)
      // JAVA-W3-X-003: a Kotlin Spring controller that composes a class-level
      // `@RequestMapping("/api")` with a method-level `@GetMapping("/users/{id}")` is
      // the SAME route shape as Java's (the JVM family writes both), and
      // `extractDecoratorRoutes` only sees the method annotation — it emitted
      // `GET /users/{}` for the fixture and the route never paired with
      // `/api/users/5`. `extractKotlinComposedRoutes` composes the class prefix.
      extractKotlinComposedRoutes(root, input.filePath, lang, facts)
      extractMessageContracts(root, input.filePath, lang, facts)
    } else if (lang === "swift") {
      extractSwiftChannels(root, input.filePath, facts)
    } else if (lang === "go") {
      extractGoRoutes(root, input.filePath, facts)
    } else if (lang === "c" || lang === "cpp") {
      extractCFunctions(root, input.filePath, lang, facts)
      extractCVariables(root, input.filePath, lang, facts)
    } else if (lang === "csharp") {
      extractCSharpDllImport(root, input.filePath, facts)
      extractDecoratorRoutes(root, input.filePath, "csharp", facts)
    } else if (lang === "rust") {
      extractRustRoutes(root, input.filePath, facts)
      extractRustRequests(root, input.filePath, facts)
      extractRustSubprocess(root, input.filePath, facts)
      extractRustFfi(root, input.filePath, facts)
      extractRustGrpc(root, input.filePath, facts)
    } else if (lang === "html" || lang === "vue" || lang === "svelte") {
      // A Vue/Svelte SFC uses the same element/script_element/style_element nodes as html for its
      // `<script src>` / `<style src>` / `<img src>` carriers, so one extractor serves all three.
      extractHtmlResourceFacts(root, input.filePath, facts, lang)
    } else if (lang === "css" || lang === "scss") {
      extractStylesheetImportFacts(root, input.filePath, lang, facts)
    }
    extractImportFacts(root, input.filePath, lang, facts)
    extractGeneratedCodeFacts(input.filePath, lang, facts)
    // The three extension lanes (all AST-node driven, each wrapped in its own try):
    //   - `bridge-extract-langs`   Swift/ObjC/Julia/PHP/Ruby/Lua/Zig/Nim/JVM/C++ subprocess,
    //                              Go routes+HTTP+cgo, FFI exports
    //   - `bridge-extract-schema`  schema-contract (OpenAPI/GraphQL/proto) + generated-code
    //                              for non-TS generator conventions and banners
    //   - `bridge-extract-broker`  message-contract producer/consumer beyond Java/Kotlin,
    //                              abi-link built-artifact tables (JNI RegisterNatives, exports)
    try { facts.push(...extractBridgeFactsForLangs({ language: lang, filePath: input.filePath, content: input.content, root })) } catch {}
    try { facts.push(...extractBridgeSchemaFacts({ language: lang, filePath: input.filePath, content: input.content, root })) } catch {}
    try { facts.push(...extractBridgeBrokerFacts({ language: lang, filePath: input.filePath, content: input.content, root })) } catch {}
  } catch {
    // A malformed tree yields no facts, not a failed index.
  }
  // Deduplicate: a nested call node repeats the same call text and would emit
  // the same fact twice. Key on the whole fact identity, not on text alone.
  //
  // PY-R4-XL05 applied across the TS generators (D2, bridge-corpus audit 2027-01-01): a
  // TS/JS artifact carries ONE generated-code fact. The TS lane's banner extractor
  // (`extractTsGeneratedFacts`, `marker-comment`) now coexists with the schema module's
  // filename CONVENTION (`ast`) for `.pb.ts`/`.pb.js`, and a `.pb.ts` WITH a banner would
  // emit both. The banner is the exact source statement; the convention is only the filename
  // fallback — so a convention fact for an artifact that already carries a banner is dropped.
  // Keyed on the ARTIFACT FILE, not the contractKey: the TS banner stores the source as the
  // banner wrote it (`order.proto`) while the convention fact stores the schema resolved
  // against the artifact's directory (`/tmp/.../order.proto`), so a contractKey compare missed
  // and still emitted TWO facts (measured `.tmp-wave6/pbstore.mts`).
  const bannerArtifacts = new Set<string>()
  for (const f of facts) {
    if (f.mechanism === "generated-code" && f.evidenceKind === "marker-comment") {
      bannerArtifacts.add(String(f.from?.file ?? f.from?.name ?? ""))
    }
  }
  const seen = new Set<string>()
  return facts.filter((f) => {
    if (
      f.mechanism === "generated-code" &&
      f.evidenceKind !== "marker-comment" &&
      bannerArtifacts.has(String(f.from?.file ?? f.from?.name ?? ""))
    ) return false
    const key = [
      f.mechanism, f.role, f.evidenceKind, f.certainty, f.contractKey ?? "",
      f.from?.kind, f.from?.name, f.from?.file ?? "", f.from?.line ?? "",
      f.to?.kind, f.to?.name, f.to?.file ?? "", f.to?.line ?? "",
    ].join("\u0001")
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function enclosingFunctionName(node: TSNode): string | null {
  let p = node?.parent ?? null
  while (p) {
    const t = String(p.type ?? "")
    if (t === "function_declaration" || t === "function_definition" || t === "method_definition" ||
        t === "method_declaration" || t === "function" || t === "method_signature" ||
        t === "function_body") {
      for (const c of childNodes(p)) {
        if (c.type === "identifier" || c.type === "simple_identifier" || c.type === "property_identifier") {
          return String(c.text ?? "")
        }
      }
    }
    p = p.parent
  }
  return null
}

/** Route definition = a call like `app.get('/x', handler)` or `@app.route('/x')`
 *  where the path is a string literal in the AST. The handler name is the
 *  second argument when it is an identifier, never invented. */

/** Parse a chained route `r.route('/p').verb(h)` from the inner `route('/p')` call node. */
function stepOuterChain(node: TSNode, filePath: string, out: BridgeFact[]): boolean {
  const parent = node.parent
  if (!parent || parent.type !== "member_expression") return false
  const verb = String(childNodes(parent).slice(-1)[0]?.text ?? "")
  if (!/^(get|post|put|patch|delete|all|head|options)$/i.test(verb)) return false
  const outer = parent.parent
  if (!outer || outer.type !== "call_expression") return false
  const outerText = String(outer.text ?? "")
  // The LAST `(` is the outer verb call's argument list (the first is the inner route(...)).
  const paren = outerText.lastIndexOf("(")
  if (paren < 0) return false
  const args = outerText.slice(paren + 1, outerText.length - 1)
  const parts = args.split(",")
  const hArg = parts[parts.length - 1]!.trim()
  const hName = /^(?:async\s+)?(?:function\s+)?([A-Za-z_$][\w$]*)/.exec(hArg)?.[1] ?? "(anonymous)"
  const lits = stringLiterals(node)
  const path = normalizeBridgeRoutePath(lits[0] ?? "")
  if (!path) return false
  out.push({
    mechanism: "http-contract", role: "defines", evidenceKind: "ast", certainty: "declared",
    from: { kind: "route", name: path, method: verb.toUpperCase(), file: filePath, line: node.startPosition?.row + 1 },
    to: { kind: "symbol", name: hName, file: filePath, line: node.startPosition?.row + 1 },
    contractKey: routeContractKey(verb.toUpperCase(), path) ?? undefined,
    witness: `route chain ${outerText.slice(0, paren)}`,
    line: node.startPosition?.row + 1,
  })
  return true
}

function extractJsRoutesAndRequests(root: TSNode, filePath: string, out: BridgeFact[]): void {
  const routeMethods = new Set(["get", "post", "put", "patch", "delete", "all", "options", "head"])
  // The Node / Nuxt / Deno client vocabulary (JA-B06): the same names the legacy routes
  // fixture exercises. `$fetch` is a valid identifier in JS (a `$` is a name character).
  const clientNames = new Set(["fetch", "axios", "ky", "got", "superagent", "ofetch", "request", "$fetch"])
  const clientMembers = new Set(["get", "post", "put", "patch", "delete", "request"])
  const clientReceivers = /^(api|axios|client|http|service|got|superagent|request|ky|ofetch|\$fetch)$/i

  // MOUNTED ROUTERS (JA-B05): `app.use('/api2', mountedRouter)` serves every route the
  // named router registers under that prefix. Read the (prefix path -> router variable)
  // pairs from the AST first, so a `mountedRouter.get('/mounted', h)` is registered at
  // `/api2/mounted` — the same composition the legacy route pass performs.
  const mountPrefixByRouter = new Map<string, string>()
  walk(root, (node) => {
    if (node.type !== "call_expression") return
    const kids = childNodes(node)
    const callee = kids[0]
    if (!callee || callee.type !== "member_expression") return
    const parts = childNodes(callee)
    const prop = String(parts[parts.length - 1]?.text ?? "")
    if (prop !== "use") return
    const argNode = kids[kids.length - 1]
    const args = argNode ? childNodes(argNode) : []
    if (args.length < 2) return
    const prefix = stringLiterals(args[0]!)[0]
    const routerVar = args[1] && args[1].type === "identifier" ? String(args[1].text ?? "") : ""
    if (!prefix || !routerVar) return
    const norm = normalizeBridgeRoutePath(prefix)
    if (norm) mountPrefixByRouter.set(routerVar, norm)
  })

  // FILE-LOCAL ROUTER ALIASES (JA-041): `const r = Router()` / `const r = express.Router()`
  // binds a short/arbitrary name to a router, and that name is a definition receiver even
  // though it is neither `app|router|…` nor `*Router`. Read from the AST (the declaration the
  // file itself states), never guessed from the name. Mirrors the legacy pass's
  // `localRouterAliases`, which the two-plane extractor lacked (probe: `const r = Router();
  // r.get('/api/short', h)` produced a request fact only).
  const localRouterAliases = new Set<string>()
  walk(root, (node) => {
    if (node.type !== "variable_declarator") return
    const kids = childNodes(node)
    const nameNode = kids[0]
    const value = kids[kids.length - 1]
    if (!nameNode || nameNode.type !== "identifier" || !value || value.type !== "call_expression") return
    const called = childNodes(value)[0]
    if (!called) return
    let ctor = String(called.text ?? "")
    if (called.type === "member_expression") {
      const cparts = childNodes(called)
      ctor = String(cparts[cparts.length - 1]?.text ?? "")
    }
    if (ctor === "Router") localRouterAliases.add(String(nameNode.text ?? ""))
  })

  walk(root, (node) => {
    // NAVIGATION REQUEST (JA-B06): `window.location = '/api/a'` is a client request the browser
    // issues to the route — an assignment, not a call. Read it from the assignment AST.
    if (node.type === "assignment_expression") {
      const kids = childNodes(node)
      const lhs = String(kids[0]?.text ?? "")
      if (/^(window\.)?location(\.href)?$/i.test(lhs)) {
        const lits = stringLiterals(kids[kids.length - 1])
        const path = lits.length > 0 ? normalizeBridgeRoutePath(lits[0]!) : null
        if (path) out.push(requestFact(node, filePath, "GET", path, `navigation ${lhs} = ${JSON.stringify(lits[0]!)}`))
      }
      return
    }
    if (node.type !== "call_expression") return
    const kids = childNodes(node)
    const callee = kids[0]
    if (!callee) return
    const calleeType = String(callee.type ?? "")
    const calleeText = String(callee.text ?? "")
    const argNode = kids[kids.length - 1]
    const argsText = String(argNode?.text ?? "")
    const lits = argNode ? stringLiterals(argNode) : []
    if (lits.length === 0) return
    const first = lits[0]!
    // --- Server side route registration: app.get('/path', handler) ---
    if (calleeType === "member_expression") {
      const parts = childNodes(callee)
      const prop = String(parts[parts.length - 1]?.text ?? "")
      const recv = String(parts[0]?.text ?? "")
      // A ROUTE REGISTRATION MUST PASS A HANDLER: `app.get('/x', handler)` carries a second
      // argument; a client call `api.get('/x')` closes the argument list with one argument.
      // `api` is a CLIENT receiver, never a server router (the same rule the derive pass fixed:
      // a JS `api.get('/api/x')` client call registered as a definition paired a Python client
      // with it as a cross-language row). Server receivers: app/router/server/fastify/koa/kr and
      // names ending Router/App/Server. (JS bridge-contract audit, 2026-12-27)
      const argsChildren = argNode ? childNodes(argNode) : []
      const hasHandlerArg = argsChildren.length >= 2
      const serverRecv = /^(app|router|server|fastify|koa|kr|routes?)$/i.test(recv) ||
        /(?:Router|App|Server)$/.test(recv) ||
        localRouterAliases.has(recv)
      if (routeMethods.has(prop) && serverRecv && hasHandlerArg) {
        // MOUNTED ROUTER prefix composition: `app.use('/api2', mountedRouter)` +
        // `mountedRouter.get('/mounted', h)` -> `/api2/mounted`.
        const mountPrefix = mountPrefixByRouter.get(recv)
        const path = normalizeBridgeRoutePath(mountPrefix ? `${mountPrefix.replace(/\/+$/, "")}/${first.replace(/^\/+/, "")}` : first)
        if (path) {
          // The HANDLER is the LAST argument (Express/Fastify/Koa: `(path, ...middleware, handler)`),
          // not the first identifier after the path — the first is middleware (JA-B05).
          const argKids = childNodes(argNode!)
          const lastArg = argKids[argKids.length - 1]
          // An INLINE handler (arrow / function expression) has no name of its own. The
          // truthful owner is the ENCLOSING function that registers it (`function
          // registerRoutes(router) { router.get('/x', function(){}) }` -> registerRoutes),
          // never the literal word `function`.
          const lastType = String(lastArg?.type ?? "")
          let handlerText = lastArg ? String(lastArg.text ?? "").trim() : (lits.length > 1 ? lits[lits.length - 1]! : undefined)
          let handler = handlerText ? handlerText.replace(/[^A-Za-z0-9_$].*$/, "") : undefined
          if (!handler || handler === "function" || handler === "async" || handler === "(" || lastType === "arrow_function" || lastType === "function_expression" || lastType === "function") {
            handler = enclosingFunctionName(node) ?? handler ?? "(anonymous)"
          }
          out.push({
            mechanism: "http-contract",
            role: "defines",
            evidenceKind: "ast",
            certainty: "declared",
            from: { kind: "route", name: path, method: prop.toUpperCase(), file: filePath, line: node.startPosition?.row + 1 },
            to: { kind: "symbol", name: handler || "(anonymous)", file: filePath, line: node.startPosition?.row + 1 },
            contractKey: routeContractKey(prop, path) ?? undefined,
            witness: `route registration ${recv}.${prop}(${JSON.stringify(first)})${mountPrefix ? ` mounted at ${mountPrefix}` : ""}`,
            line: node.startPosition?.row + 1,
          })
          return
        }
      }
      // --- Client request: fetch('/x') is an identifier callee, not a member ---
      if (clientMembers.has(prop) && clientReceivers.test(recv)) {
        const path = normalizeBridgeRoutePath(first)
        if (path) {
          out.push(requestFact(node, filePath, prop.toUpperCase(), path, `client ${recv}.${prop}(${JSON.stringify(first)})`))
          return
        }
      }
      // `router.route('/p').get(handler)` — a chain on the route builder; the verb is the outer
      // call name and the handler is its last argument. (JA-B05 family, 2026-12-27)
      // CHAINED ROUTE: `r.route('/p').get(h)` — the OUTER call has callee `r.route('/p').get`,
      // whose parts[0] is the inner call `r.route('/p')` (not a plain receiver name). Read the
      // chain from the outer node text. (JA-B05 family, 2026-12-27)
      // CHAINED ROUTE: `r.route('/p').get(h)` — the OUTER call has no string argument, so the
      // chain is parsed at the INNER `r.route('/p')` call: its parent is the member `.get` and
      // the parent of that is the outer call `...get(h)`. (JA-B05 family, 2026-12-27)
      if (prop === "route" && stepOuterChain(node, filePath, out)) return
      // Fastify object form: `fastify.route({ method: 'GET', url: '/x', handler })`.
      if (prop === "route" && /^(app|router|server|fastify)$/i.test(recv)) {
        const objArg = argNode ? childNodes(argNode)[0] : undefined
        const objText = String(objArg?.text ?? "")
        const um = /url\s*:\s*["'`]([^"'`\n]{1,160})["'`]/.exec(objText)
        if (um) {
          const path = normalizeBridgeRoutePath(um[1]!)
          const mm = /method\s*:\s*["'`]([^"'`\n]+)["'`]/.exec(objText)
          const verb = (mm?.[1] ?? "GET").toUpperCase()
          const hm = /handler\s*:\s*([A-Za-z_$][\w$]*)/.exec(objText)
          if (path) {
            out.push({
              mechanism: "http-contract", role: "defines", evidenceKind: "ast", certainty: "declared",
              from: { kind: "route", name: path, method: verb, file: filePath, line: node.startPosition?.row + 1 },
              to: { kind: "symbol", name: hm?.[1] ?? "(anonymous)", file: filePath, line: node.startPosition?.row + 1 },
              contractKey: routeContractKey(verb, path) ?? undefined,
              witness: `fastify route object ${recv}.route({ url: ${JSON.stringify(um[1])}, method: ${verb}, handler: ${hm?.[1] ?? ""} })`,
              line: node.startPosition?.row + 1,
            })
            return
          }
        }
      }
    }
    if (calleeType === "identifier" && clientNames.has(calleeText)) {
      const path = normalizeBridgeRoutePath(first)
      if (path) {
        // `fetch(url, { method: 'POST' })` — read the method from the options object's `method`
        // pair instead of assuming GET; an axios/ky config object is the same shape. Without
        // this a POST request was paired with a GET route definition (wrong contract).
        let method = "GET"
        const argsNode = childNodes(node).find((c) => c.type === "arguments")
        if (argsNode) {
          const opt = childNodes(argsNode).find((c) => c.type === "object")
          if (opt) {
            for (const pair of childNodes(opt)) {
              if (pair.type !== "pair") continue
              const key = childNodes(pair)[0]
              if (key && String(key.text ?? "") === "method") {
                const lit = stringLiterals(pair)[0]
                if (lit) method = lit.toUpperCase()
              }
            }
          }
        }
        out.push(requestFact(node, filePath, method, path, `fetch(${JSON.stringify(first)})`))
        return
      }
    }
    // Next.js API route / exported handler name (GET/POST/...)
    const enclosing = enclosingFunctionName(node)
    if (enclosing && /^(GET|POST|PUT|PATCH|DELETE|OPTIONS|HEAD)$/.test(enclosing)) {
      return // handled below by file-path convention
    }
  })

  // Framework FILE-CONVENTION routes. Both Next.js app-router (`app/**/route.ts`) and
  // SvelteKit (`src/routes/**/+server.ts`) export per-verb handlers; a `<script>`-embedded
  // SvelteKit page is not a server route. The path comes from the file's directory, with
  // dynamic segments normalized exactly like every other route ([id] -> {}, [...rest] -> {*}).
  const isNextRoute = filePath.includes("/route.") && (filePath.startsWith("app/") || filePath.includes("/app/"))
  const isSvelteKitServer = filePath.includes("/+server.") || filePath.startsWith("+server.")
  if (isNextRoute || isSvelteKitServer) {
    let rel = filePath
    if (isNextRoute) {
      const appIdx = rel.indexOf("app/")
      if (appIdx >= 0) rel = rel.slice(appIdx + 4)
    } else {
      const routesIdx = rel.indexOf("routes/")
      rel = routesIdx >= 0 ? rel.slice(routesIdx + 7) : rel
    }
    const noFile = isNextRoute
      ? rel.replace(/\/?route\.[a-z]+$/i, "")
      : rel.replace(/\/?\+server\.[a-z]+$/i, "")
    const segments = noFile.split("/").filter((s) => s.length > 0 && !(s.startsWith("(") && s.endsWith(")")))
    const normalized = "/" + segments.map((s) => {
      if (s.startsWith("[") && s.endsWith("]")) return s.startsWith("[...") ? "{*}" : "{}"
      return s
    }).join("/")
    const path = normalizeBridgeRoutePath(normalized)
    const routeFileKind = isNextRoute ? "Next.js" : "SvelteKit"
    if (path) {
      const emit = (nameNode: TSNode, name: string, decl: TSNode): void => {
        const method = name.toUpperCase()
        if (!routeMethods.has(name.toLowerCase())) return
        out.push({
          mechanism: "http-contract",
          role: "defines",
          evidenceKind: "ast",
          certainty: "declared",
          from: { kind: "route", name: path, method, file: filePath, line: decl.startPosition?.row + 1 },
          to: { kind: "symbol", name, file: filePath, line: decl.startPosition?.row + 1 },
          contractKey: routeContractKey(method, path) ?? undefined,
          witness: `${routeFileKind} route handler export ${name} in ${filePath}`,
          line: decl.startPosition?.row + 1,
        })
      }
      // Exported handlers only: `export async function GET` (function declaration) and
      // `export const POST = ...` (a variable bound to a function/arrow). An internal
      // unexported helper named GET is not an HTTP handler.
      const visit = (n: TSNode, exported: boolean): void => {
        if (!n) return
        if (n.type === "export_statement") {
          for (const c of childNodes(n)) visit(c, true)
          return
        }
        if (n.type === "function_declaration" || n.type === "function") {
          const nameNode = childNodes(n).find((c) => c.type === "identifier")
          const name = String(nameNode?.text ?? "")
          if (name && routeMethods.has(name.toLowerCase()) && exported) emit(nameNode, name, n)
          return
        }
        if (n.type === "variable_declarator") {
          const nameNode = childNodes(n).find((c) => c.type === "identifier")
          const name = String(nameNode?.text ?? "")
          const value = childNodes(n)[childNodes(n).length - 1]
          const isFn = !!value && (value.type === "arrow_function" || value.type === "function_expression" || value.type === "function")
          if (name && isFn && routeMethods.has(name.toLowerCase()) && exported) emit(nameNode, name, n)
          return
        }
        if (n.type === "lexical_declaration" || n.type === "variable_declaration") {
          for (const c of childNodes(n)) if (c.type === "variable_declarator") visit(c, exported)
          return
        }
        for (const c of childNodes(n)) visit(c, exported)
      }
      walk(root, (n) => {
        if (n.type === "export_statement") {
          visit(n, true)
        }
      })
    }
  }
}

function requestFact(node: TSNode, filePath: string, method: string, path: string, witness: string): BridgeFact {
  const caller = enclosingFunctionName(node) ?? "(module)"
  return {
    mechanism: "http-contract",
    role: "requests",
    evidenceKind: "ast",
    certainty: "declared",
    from: { kind: "symbol", name: caller, file: filePath, line: node.startPosition?.row + 1 },
    to: { kind: "route", name: path, method, file: filePath },
    contractKey: routeContractKey(method, path) ?? undefined,
    witness,
    line: node.startPosition?.row + 1,
  }
}


/**
 * JS NATIVE-ADDON FFI (the contract doc names `napi` as FFI evidence; there was no JS arm).
 * `const { addNumbers } = require('./addon.node')` binds a native export by its ABI name; the
 * declared name is the contract key, which is what pairs with the C `addNumbers` definition.
 * Only a `.node` require is admitted: an ordinary virtual module is not a native boundary.
 */
function extractJsFfi(root: TSNode, filePath: string, out: BridgeFact[]): void {
  walk(root, (node) => {
    if (node.type !== "variable_declarator") return
    const kids = childNodes(node)
    const nameNode = kids[0]
    const value = kids[kids.length - 1]
    if (!nameNode || !value || value.type !== "call_expression") return
    const callee = String(childNodes(value)[0]?.text ?? "")
    if (callee !== "require") return
    const lits = stringLiterals(value)
    const spec = lits[0] ?? ""
    if (!spec.endsWith(".node")) return
    // Destructured bindings `{ addNumbers }` name the ABI symbols directly.
    const declared: string[] = []
    if (nameNode.type === "object_pattern") {
      for (const c of childNodes(nameNode)) {
        if (c.type === "shorthand_property_identifier_pattern" || c.type === "identifier") declared.push(String(c.text ?? ""))
      }
    }
    for (const name of declared) {
      if (!name) continue
      out.push({
        mechanism: "ffi",
        role: "binds",
        evidenceKind: "ast",
        certainty: "declared",
        from: { kind: "symbol", name, file: filePath, line: node.startPosition?.row + 1 },
        to: { kind: "external", name, file: filePath, line: node.startPosition?.row + 1 },
        contractKey: name,
        witness: `require(${JSON.stringify(spec)}) destructures native export ${name}`,
        line: node.startPosition?.row + 1,
        sourceLanguage: "javascript",
      })
    }
  })
}

function extractJsPlatformChannels(root: TSNode, filePath: string, out: BridgeFact[]): void {
  // JS/TS has no Flutter platform channels in the Dart/Kotlin/Swift sense;
  // Electron/Tauri message channels are out of the first contract. Leave empty.
  void root
  void filePath
  void out
}

/** The script-like token of a spawned command string: `"python3 tools/x.py"` ->
 *  `tools/x.py`; `sh -c "python3 x.py"` -> `x.py` (the shell's command literal is the
 *  nested string, and the script token is read from it). A token with no script extension
 *  and no path separator is not accepted (a bare program name is not a file). */
function spawnScriptToken(lit: string): string {
  if (!lit) return ""
  if (!/\s/.test(lit)) return lit
  // PY-R7-XL01: a shell command string often quotes the command after `-c`
  // (`sh -c 'python3 tools/x.py'`, `exec('sh -c "python3 tools/x.py"')`). The quote belongs
  // to the shell syntax, not the path: a token kept the trailing quote (`tools/x.py'`), so
  // the script extension test failed and the spawn produced no fact. Strip straight/back
  // quotes from both ends of each candidate token before returning it.
  const stripQuotes = (t: string): string => {
    let x = t
    while (x.length > 0 && (x[0] === "'" || x[0] === '"' || x[0] === "`")) x = x.slice(1)
    while (x.length > 0 && (x[x.length - 1] === "'" || x[x.length - 1] === '"' || x[x.length - 1] === "`")) x = x.slice(0, -1)
    return x
  }
  const tokens = lit.trim().split(/\s+/).map(stripQuotes)
  for (const token of tokens) {
    if (token.includes(".") || token.includes("/")) return token
  }
  return ""
}

function extractJsSubprocess(root: TSNode, filePath: string, out: BridgeFact[]): void {
  const spawnNames = new Set(["spawn", "spawnSync", "execFile", "execFileSync", "execSync", "exec", "fork"])
  walk(root, (node) => {
    if (node.type !== "call_expression") return
    const kids = childNodes(node)
    const callee = kids[0]
    const calleeText = String(callee?.text ?? "")
    let name = calleeText
    if (callee?.type === "member_expression") {
      const parts = childNodes(callee)
      name = String(parts[parts.length - 1]?.text ?? "")
    }
    if (!spawnNames.has(name)) return
    const argNode = kids[kids.length - 1]
    const lits = argNode ? stringLiterals(argNode) : []
    // PY-R4-XL04: a shell command string (`exec("python3 tools/x.py")`,
    // `spawn("sh", ["-c", "python3 tools/x.py"])`) carries the script path inside ONE
    // literal with the interpreter as the first token; the old code stored the whole
    // command line as the target file and never gave it a targetLanguage. The script token
    // is the one with a path separator or script extension, and its language comes from the
    // extension so the self-pair can cross families.
    // PY-R7-XL03: `spawn("python3", ["-m", "pkg.mod"])` — a module invocation, not a script
    // path. The `-m` flag literal followed by the dotted module literal names `pkg/mod.py`
    // (the same rule the Python subprocess arm applies to `sys.executable -m pkg.mod`), so
    // the hand-off to the Python module can pair. Without this the module name was stored as
    // a file target `pkg.mod` with no language and could never resolve.
    for (let i = 0; i < lits.length - 1; i++) {
      if (lits[i] !== "-m") continue
      const mod = lits[i + 1] ?? ""
      if (!PY_MODULE_NAME.test(mod)) continue
      const caller = enclosingFunctionName(node) ?? "(module)"
      out.push({
        mechanism: "subprocess",
        role: "spawns",
        evidenceKind: "ast",
        certainty: "declared",
        from: { kind: "symbol", name: caller, file: filePath, line: node.startPosition?.row + 1 },
        to: { kind: "file", name: `${mod.replace(/\./g, "/")}.py`, file: `${mod.replace(/\./g, "/")}.py` },
        witness: `${name}([..., "-m", ${JSON.stringify(mod)}])`,
        line: node.startPosition?.row + 1,
        targetLanguage: "python",
      })
      break
    }
    for (const lit of lits) {
      const script = spawnScriptToken(lit)
      if (!script || (!script.includes(".") && !script.includes("/"))) continue
      const dot = script.lastIndexOf(".")
      const ext = dot >= 0 ? script.slice(dot + 1).toLowerCase() : ""
      const langMap: Record<string, string> = {
        py: "python", sh: "bash", bash: "bash", zsh: "bash", rb: "ruby", pl: "perl",
        js: "javascript", mjs: "javascript", cjs: "javascript", ts: "typescript", tsx: "typescript",
        go: "go", rs: "rust", lua: "lua", php: "php", ps1: "powershell", bat: "batch", cmd: "batch",
        jar: "java", groovy: "groovy", scala: "scala", jl: "julia", nim: "nim", zig: "zig",
      }
      const targetLanguage = langMap[ext]
      const caller = enclosingFunctionName(node) ?? "(module)"
      out.push({
        mechanism: "subprocess",
        role: "spawns",
        evidenceKind: "ast",
        certainty: "declared",
        from: { kind: "symbol", name: caller, file: filePath, line: node.startPosition?.row + 1 },
        to: { kind: "file", name: script, file: script },
        witness: `${name}(${JSON.stringify(lit)})`,
        line: node.startPosition?.row + 1,
        targetLanguage,
      })
      break
    }
  })
}

/**
 * TypeScript/JS NATIVE ADDON BOUNDARY: a `require('./x.node')` / `import './x.node'`
 * specifier names a compiled addon whose ABI name is the `.node` stem. Emitted as an
 * `ffi` fact (`binds`, contractKey = stem) so the two-plane model sees the boundary even
 * though the binary itself is not an indexed language. The native side may declare a
 * definition with the same ABI name; if not, the fact simply stays unpaired — an honest
 * "declared boundary, no counterpart", never a name guess. AST-only: the specifier is read
 * from the string literal node, so a comment cannot produce a fact.
 */
function extractTsNodeAddonFacts(root: TSNode, filePath: string, out: BridgeFact[]): void {
  const specs: Array<{ spec: string; line: number }> = []
  walk(root, (n) => {
    if (n.type !== "call_expression") return
    const fn = n.childForFieldName?.("function") ?? childNodes(n)[0]
    if (!fn || fn.type !== "identifier" || String(fn.text ?? "") !== "require") return
    const args = n.childForFieldName?.("arguments") ?? childNodes(n).find((c) => c.type === "arguments")
    for (const l of args ? stringLiterals(args) : []) {
      if (l.endsWith(".node")) specs.push({ spec: l, line: (n.startPosition?.row ?? 0) + 1 })
    }
  })
  walk(root, (n) => {
    if (n.type !== "import_statement") return
    for (const l of stringLiterals(n)) {
      if (l.endsWith(".node")) specs.push({ spec: l, line: (n.startPosition?.row ?? 0) + 1 })
    }
  })
  const seen = new Set<string>()
  for (const { spec, line } of specs) {
    if (seen.has(spec)) continue
    seen.add(spec)
    const base = spec.slice(spec.lastIndexOf("/") + 1)
    const stem = base.endsWith(".node") ? base.slice(0, base.length - ".node".length) : base
    if (!stem) continue
    out.push({
      mechanism: "ffi",
      role: "binds",
      evidenceKind: "ast",
      certainty: "declared",
      from: { kind: "file", name: filePath, file: filePath },
      to: { kind: "external", name: spec, file: filePath },
      contractKey: stem,
      witness: `.node addon require ${JSON.stringify(spec)} (ABI stem ${stem})`,
      line,
      sourceLanguage: "typescript",
      targetLanguage: undefined,
    })
  }
  // ABI MEMBER ACCESS (TS-R-041): `const addon = require('./addon.node'); addon.add(a, b)`
  // calls the native export by its ABI NAME (`add`), which is what the C definition
  // declares. Bind the addon variable from its `require` declarator, then emit one
  // `ffi`/`binds` fact per member name accessed on it, contractKey = that member — the
  // name the far side declares. This is the symbol-level pair the stem-only fact cannot
  // express; the stem fact remains as the file-level boundary declaration.
  const addonVarBySpec = new Map<string, string>()
  walk(root, (n) => {
    if (n.type !== "variable_declarator") return
    const kids = childNodes(n)
    const varName = String(kids[0]?.text ?? "")
    const value = kids[kids.length - 1]
    if (!varName || !value || value.type !== "call_expression") return
    const callee = childNodes(value)[0]
    if (!callee || callee.type !== "identifier" || String(callee.text ?? "") !== "require") return
    const args = childNodes(value).find((c) => c.type === "arguments")
    const spec = args ? stringLiterals(args)[0] : undefined
    if (spec && spec.endsWith(".node")) addonVarBySpec.set(varName, spec)
  })
  for (const [varName, spec] of addonVarBySpec) {
    walk(root, (n) => {
      if (n.type !== "call_expression") return
      const callee = childNodes(n)[0]
      if (!callee || callee.type !== "member_expression") return
      const parts = childNodes(callee)
      const recv = String(parts[0]?.text ?? "")
      const member = String(parts[parts.length - 1]?.text ?? "")
      if (recv !== varName || member === "" || member === "default") return
      const caller = enclosingFunctionName(n) ?? "(module)"
      out.push({
        mechanism: "ffi",
        role: "binds",
        evidenceKind: "ast",
        certainty: "declared",
        from: { kind: "symbol", name: caller, file: filePath, line: (n.startPosition?.row ?? 0) + 1 },
        to: { kind: "external", name: member, file: filePath },
        contractKey: member,
        witness: `.node addon member ${varName}.${member} from ${JSON.stringify(spec)}`,
        line: (n.startPosition?.row ?? 0) + 1,
        sourceLanguage: "typescript",
      })
    })
  }
}

/**
 * GENERATED ARTIFACT facts (TS/JS): a file whose own leading COMMENT node carries a
 * generator banner naming the schema it was generated from is a `generated-code` fact
 * `generates` -> that schema file. AST-only: the banner is read from tree-sitter `comment`
 * nodes (so a marker inside a string literal is not a comment node and cannot match), and
 * the source path is parsed with string helpers, never regex over source.
 *
 * The banner shapes read (the ones real generators write):
 *   // Generated by protoc-gen-ts. DO NOT EDIT.  +  // source: proto/user.proto
 *   // @generated by protobuf-ts 2.9.1           +  // @generated from file user.proto (package x)
 *   // Code generated by graphql-codegen. DO NOT EDIT.
 * A banner with no named source yields no fact (a "generated" claim with no counterpart is
 * not a link, and inventing one would be a guess).
 */
function extractTsGeneratedFacts(root: TSNode, filePath: string, out: BridgeFact[]): void {
  const comments: Array<{ text: string; line: number }> = []
  walk(root, (n) => {
    if (n.type === "comment") comments.push({ text: String(n.text ?? ""), line: (n.startPosition?.row ?? 0) + 1 })
  })
  if (comments.length === 0) return
  let marked = false
  let schema: string | null = null
  for (const c of comments) {
    // Strip the comment delimiters with string helpers (the text came from an AST comment
    // node; no regex literal is needed to read its banner).
    let body = c.text
    if (body.startsWith("//")) body = body.slice(2)
    else if (body.startsWith("/*")) body = body.slice(2)
    while (body.endsWith("*") || body.endsWith("/")) body = body.slice(0, -1)
    body = body.trim()
    const lower = body.toLowerCase()
    if (
      lower.includes("code generated by") ||
      lower.includes("generated by the protocol buffer compiler") ||
      lower.startsWith("@generated") ||
      lower.includes("do not edit") ||
      lower.includes("auto-generated")
    ) {
      marked = true
    }
    for (const marker of ["source:", "@generated from file ", "generated from file ", "from file "]) {
      const at = lower.indexOf(marker)
      if (at < 0) continue
      const rest = body.slice(at + marker.length).trim()
      let token = ""
      for (let i = 0; i < rest.length; i++) {
        const ch = rest[i]!
        if (ch === " " || ch === "\t" || ch === "(" || ch === "," || ch === ";") break
        token += ch
      }
      token = token.replace(/^["'`]+/, "").replace(/["'`]+$/, "")
      if (token.includes(".") && !token.includes("://")) {
        schema = token
        break
      }
    }
    if (schema) break
  }
  if (!marked || !schema) return
  // D3 (bridge-corpus audit, 2027-01-01): a banner naming a RELATIVE source token is
  // anchored to the GENERATED FILE's own directory, the same rule `extractGeneratedBannerFacts`
  // (bridge-extract-schema.ts) applies: protoc writes `// source: order.proto` beside the
  // artifact while the schema ships as `schema/order.proto`. Storing the bare basename
  // (`order.proto`) made the pairing census (`resolveTargetPath`, bridge-contract.ts) miss it —
  // it resolves `./`/`../` anchors only — so the fact existed and linked NOTHING. An absolute or
  // `./`-anchored token is kept as written. (Probe `.tmp-wave6/ban*.mts`; corpus gate check 5.)
  // A token with a directory component is already rooted (project-relative or `./`/`../` or
  // absolute); anchoring it again invented `schema/schema/order.proto` and broke the link that
  // `schema/order.proto` had. Only a BARE BASENAME (`b.proto` beside the artifact) is anchored
  // to the generated file's directory.
  const srcDir = filePath.includes("/") ? filePath.slice(0, filePath.lastIndexOf("/") + 1) : ""
  const isBareBasename = !schema.startsWith("/") && !schema.startsWith("./") && !schema.startsWith("../") && !schema.includes("/")
  const anchored = isBareBasename && srcDir ? `${srcDir}${schema}` : schema
  out.push({
    mechanism: "generated-code",
    role: "generates",
    evidenceKind: "marker-comment",
    certainty: "declared",
    from: { kind: "file", name: filePath, file: filePath },
    to: { kind: "file", name: anchored, file: anchored },
    contractKey: `gen:${anchored}`,
    witness: `generated banner names source ${JSON.stringify(schema)}`,
    line: 1,
    sourceLanguage: "typescript",
    ...(inferLanguageFromFile(anchored) !== "" ? { targetLanguage: inferLanguageFromFile(anchored) } : {}),
  })
}
/** Python keyword argument values read as AST children: `url_prefix="/api"` and
 *  `methods=["POST", "PUT"]` both arrive as `keyword_argument` nodes; the list is
 *  read from the value's `string` children, never from the node's text. */
function pythonKeywordArgs(argList: TSNode): Map<string, { node: TSNode; strings: string[] }> {
  const out = new Map<string, { node: TSNode; strings: string[] }>()
  if (!argList) return out
  for (const kw of childNodes(argList)) {
    if (kw.type !== "keyword_argument") continue
    const kids = childNodes(kw)
    const name = String(kids[0]?.text ?? "")
    const valueNode = kids[kids.length - 1]
    if (!name || !valueNode) continue
    out.set(name, { node: valueNode, strings: stringLiterals(valueNode) })
  }
  return out
}

/** Compose a Flask/FastAPI prefix (`Blueprint(..., url_prefix="/api")`,
 *  `APIRouter(prefix="/v1")`) onto a route path. Both sides are literal strings;
 *  a non-literal or empty side refuses rather than guessing. */
function composePythonRoutePrefix(prefix: string, rawPath: string): string {
  const a = prefix.trim()
  const b = rawPath.trim()
  if (a === "") return b
  if (b === "") return a
  return `${a.replace(/\/+$/, "")}/${b.replace(/^\/+/, "")}`
}

/** The FIRST positional argument of a Python call as a STATIC literal path, or null.
 *  `PY-R4-XL02`: `requests.get(httpbin("/status/204"))` (a nested call producing the URL) and
 *  `requests.get(f"https://localhost:{port}/")` (an f-string — its literal text is
 *  `f"https://..."`, so normalizing it kept a quote and produced key `GET /"`) were both
 *  stored as HTTP requests. Only an un-prefixed string literal (or adjacent static literals)
 *  proves a static route path; a call / variable / f-string / bytes literal is refused. */
function pythonStaticPathArg(argList: TSNode): string | null {
  const first = childNodes(argList)[0]
  if (!first) return null
  if (first.type === "keyword_argument") return null
  const staticLiteral = (node: TSNode): string | null => {
    if (node.type !== "string") return null
    const raw = String(node.text ?? "")
    let i = 0
    while (i < raw.length && raw[i] !== "'" && raw[i] !== '"') i++
    const prefix = raw.slice(0, i).toLowerCase()
    if (prefix.includes("f") || prefix.includes("b") || prefix.includes("r")) return null
    return unquote(raw)
  }
  if (first.type === "string") return staticLiteral(first)
  if (first.type === "concatenated_string") {
    let s = ""
    for (const p of childNodes(first)) {
      const part = staticLiteral(p)
      if (part === null) return null
      s += part
    }
    return s
  }
  return null
}

function extractPythonRoutesAndRequests(root: TSNode, filePath: string, out: BridgeFact[]): void {
  const routeNames = new Set(["route", "get", "post", "put", "patch", "delete"])
  const clientMethods = new Set(["get", "post", "put", "patch", "delete", "head", "options"])
  // PY-R3-01: the router's OWN prefix. `bp = Blueprint("x", __name__, url_prefix="/api")`
  // or `router = APIRouter(prefix="/v1")` composes onto every `@bp.route("/orders")` /
  // `@router.get("/items")` in the file; without it the definition registered `/orders`
  // while clients requested `/api/orders`. Variable -> prefix from the same AST.
  const prefixByVar = new Map<string, string>()
  walk(root, (node) => {
    if (node.type !== "assignment") return
    const left = childNodes(node).find((c) => c.type === "identifier")
    const call = childNodes(node).find((c) => c.type === "call")
    if (!left || !call) return
    const callee = childNodes(call)[0]
    const ctor = String(callee?.text ?? "")
    if (ctor !== "Blueprint" && ctor !== "APIRouter" && !/\.(?:Blueprint|APIRouter)$/.test(ctor)) return
    const argList = childNodes(call)[1]
    const kw = pythonKeywordArgs(argList)
    const pref = kw.get("url_prefix") ?? kw.get("prefix")
    if (pref && pref.strings.length >= 1 && pref.strings[0]!.startsWith("/")) {
      prefixByVar.set(String(left.text ?? ""), pref.strings[0]!)
    }
  })
  // PY-R5-XL02: mounted routers declared in the SAME FILE.
  //   FastAPI: `app.include_router(router, prefix="/api/v1")` — the prefix COMPOSES with the
  //   router's own `APIRouter(prefix="/items")`, so a route on `router` is served at
  //   `/api/v1/items/...`.
  //   Flask: `app.register_blueprint(bp, url_prefix="/api")` — an explicit registration
  //   `url_prefix` OVERRIDES the blueprint's own `Blueprint(..., url_prefix="/orders")`
  //   (Flask BlueprintSetupState: options.get("url_prefix") or blueprint.url_prefix); without
  //   one the blueprint's own prefix applies. Nested registrations compose with the parent's.
  //   Cross-file mounting (`from .routes import router` then `app.include_router(router, ...)`)
  //   is NOT derivable from this file alone and is a documented limit (no guess).
  type PyMount = { parent: string; child: string; explicit: string; kind: "fastapi" | "flask" }
  const mounts: PyMount[] = []
  walk(root, (node) => {
    if (node.type !== "call") return
    const kids = childNodes(node)
    const callee = kids[0]
    if (!callee || callee.type !== "attribute") return
    const parts = childNodes(callee)
    const prop = String(parts[parts.length - 1]?.text ?? "")
    if (prop !== "include_router" && prop !== "register_blueprint" && prop !== "add_router") return
    const parentVar = String(parts[0]?.text ?? "")
    if (!parentVar) return
    const argList = kids[1]
    if (!argList) return
    const argKids = childNodes(argList)
    // Django Ninja: `api.add_router("/api/", router)` — prefix FIRST, router SECOND.
    if (prop === "add_router") {
      const prefLit = argKids[0] ? pythonStaticPathArg(argList) : null
      const routerNode = argKids.find((c) => c.type === "identifier" && String(c.text ?? "") !== parentVar)
      if (!routerNode || prefLit === null || !prefLit.startsWith("/")) return
      mounts.push({ parent: parentVar, child: String(routerNode.text ?? ""), explicit: prefLit, kind: "fastapi" })
      return
    }
    const first = argKids[0]
    if (!first || first.type !== "identifier") return
    const childVar = String(first.text ?? "")
    const kw = pythonKeywordArgs(argList)
    const explicit = (kw.get("prefix") ?? kw.get("url_prefix"))?.strings[0] ?? ""
    if (explicit !== "" && !explicit.startsWith("/")) return
    mounts.push({ parent: parentVar, child: childVar, explicit, kind: prop === "include_router" ? "fastapi" : "flask" })
  })
  /** Effective prefixes for a router var. A recursive walk over the mount graph: a router
   *  can be mounted more than once (release prefixes / nested blueprints), so the result is
   *  a set; a cycle is cut (a router cannot mount itself, and if source says so we refuse). */
  const effectivePrefixes = (variable: string, visiting: Set<string> = new Set()): string[] => {
    if (visiting.has(variable)) return []
    const own = prefixByVar.get(variable) ?? ""
    const incoming = mounts.filter((m) => m.child === variable)
    if (incoming.length === 0) return [own]
    const next = new Set(visiting)
    next.add(variable)
    const result = new Set<string>()
    for (const m of incoming) {
      const parentEffective = effectivePrefixes(m.parent, next)
      // `composePythonRoutePrefix("", "")` = "" (no prefix) — pass through the empty side.
      const compose = (a: string, b: string): string => {
        if (a === "") return b
        if (b === "") return a
        return composePythonRoutePrefix(a, b)
      }
      if (m.kind === "fastapi") {
        for (const pe of parentEffective) result.add(compose(compose(pe, m.explicit), own))
      } else if (m.explicit !== "") {
        // Flask: registration url_prefix overrides the blueprint's own prefix.
        for (const pe of parentEffective) result.add(compose(pe, m.explicit))
      } else {
        // Flask: no registration prefix -> the blueprint's own prefix, under the parent's.
        for (const pe of parentEffective) result.add(compose(pe, own))
      }
    }
    return [...result]
  }
  // PY-R5-XL03: file-scoped set of HTTP-client variables, computed ONCE per file. It used
  // to be recomputed inside the per-call walk callback, which made one full-tree pass per
  // call node (O(N^2) on a large file: mapper.py 169 KB -> 87 s for the whole extractor,
  // almost all of it here). One pass now.
  const pythonClientVars = pythonHttpClientVars(root)
  // Decorators: @app.route('/x', methods=['POST'])
  // PY-R3-06: EVERY decorator on a decorated_definition is read, not only the first. A
  // route decorator that is not first (`@auth_required` then `@bp.route("/secret")`) was
  // silently dropped because the walk took `.find((c) => c.type === "decorator")` and read
  // one; the source states the route regardless of its position in the decorator stack.
  walk(root, (node) => {
    if (node.type === "decorated_definition") {
      const decs = childNodes(node).filter((c) => c.type === "decorator")
      const fn = childNodes(node).find((c) => c.type === "function_definition" || c.type === "class_definition")
      if (decs.length === 0 || !fn) return
      const handlerNode = childNodes(fn).find((c) => c.type === "identifier")
      const handler = String(handlerNode?.text ?? "")
      for (const dec of decs) {
        const call = childNodes(dec).find((c) => c.type === "call")
        if (!call) continue
        const kids = childNodes(call)
        const attrNode = kids[0]
        if (!attrNode || attrNode.type !== "attribute") continue
        const parts = childNodes(attrNode)
        const prop = String(parts[parts.length - 1]?.text ?? "")
        if (!routeNames.has(prop)) continue
        const recv = String(parts[0]?.text ?? "")
        const argList = kids[1]
        const lits = argList ? stringLiterals(argList) : []
        if (lits.length === 0) continue
        const prefixes = effectivePrefixes(recv)
        for (const prefix of prefixes) {
          const composed = composePythonRoutePrefix(prefix, lits[0]!)
          const path = normalizeBridgeRoutePath(composed)
          if (!path) continue
          let methods: string[] = []
          if (prop !== "route") methods = [prop.toUpperCase()]
          else methods = httpMethodsFromArgs(argList)
          if (methods.length === 0) methods = ["GET"]
          for (const method of methods) {
            out.push({
              mechanism: "http-contract",
              role: "defines",
              evidenceKind: "ast",
              certainty: "declared",
              from: { kind: "route", name: path, method, file: filePath, line: dec.startPosition?.row + 1 },
              to: { kind: "symbol", name: handler, file: filePath, line: fn.startPosition?.row + 1 },
              contractKey: routeContractKey(method, path) ?? undefined,
              witness: `@${recv ? recv + "." : ""}${prop}(${JSON.stringify(lits[0])})${prefix ? ` under ${JSON.stringify(prefix)}` : ""} on ${handler}`,
              line: dec.startPosition?.row + 1,
            })
          }
        }
      }
      return
    }
    if (node.type === "call") {
      const kids = childNodes(node)
      const callee = kids[0]
      if (!callee) return
      let recv = ""
      let prop = ""
      if (callee.type === "attribute") {
        const parts = childNodes(callee)
        recv = String(parts[0]?.text ?? "")
        prop = String(parts[parts.length - 1]?.text ?? "")
      } else if (callee.type === "identifier") {
        recv = String(callee.text ?? "")
      }
      // PY-R5-XL03: a Python HTTP client is not only `requests.get`: a session/client object
      // created from a client constructor (`s = requests.Session()`,
      // `with requests.Session() as s:`, `c = httpx.Client()`, `aiohttp.ClientSession()`) is
      // the receiver in real code, and `self.session.get(...)` is the common attribute spelling.
      // A variable is accepted when the SAME file assigned it from a client constructor (same
      // AST evidence rule as the router prefix), or when its final attribute segment names a
      // client. The path still has to be a static literal beginning with `/`.
      const recvLeaf = recv.includes(".") ? recv.slice(recv.lastIndexOf(".") + 1) : recv
      const recvKnown = /^(requests|httpx|session|client|http)$/i.test(recv) || pythonClientVars.has(recv) || pythonClientVars.has(recv.split(".")[0] ?? "") || /^(session|client|http|https)$/i.test(recvLeaf)
      if (!clientMethods.has(prop) || !recvKnown) return
      const argList = kids[1]
      // PY-R4-XL02: a STATIC literal path only — see pythonStaticPathArg.
      const lit = argList ? pythonStaticPathArg(argList) : null
      if (lit === null) return
      const path = normalizeBridgeRoutePath(lit)
      if (!path) return
      const caller = enclosingFunctionName(node) ?? "(module)"
      out.push({
        mechanism: "http-contract",
        role: "requests",
        evidenceKind: "ast",
        certainty: "declared",
        from: { kind: "symbol", name: caller, file: filePath, line: node.startPosition?.row + 1 },
        to: { kind: "route", name: path, method: prop.toUpperCase(), file: filePath },
        contractKey: routeContractKey(prop.toUpperCase(), path) ?? undefined,
        witness: `${recv}.${prop}(${JSON.stringify(lit)})`,
        line: node.startPosition?.row + 1,
      })
    }
  })
}

/** Variables in this file bound to a Python HTTP client constructor:
 *  `s = requests.Session()`, `with requests.Session() as s:`, `c = httpx.Client()`,
 *  `c = httpx.AsyncClient()`, `s = aiohttp.ClientSession()`, and the bare-imported
 *  `Session()` / `Client()` spellings. AST only: the RHS call's callee is inspected. */
const PY_HTTP_CLIENT_CTOR = /^(?:requests\.(?:Session|session)|httpx\.(?:Client|AsyncClient)|aiohttp\.ClientSession|Session|Client|AsyncClient)$/
function pythonHttpClientVars(root: TSNode): Set<string> {
  const out = new Set<string>()
  const isClientCtorCall = (call: TSNode | null): boolean => {
    if (!call || call.type !== "call") return false
    const callee = childNodes(call)[0]
    return PY_HTTP_CLIENT_CTOR.test(String(callee?.text ?? ""))
  }
  walk(root, (node) => {
    if (node.type === "assignment") {
      const kids = childNodes(node)
      const left = kids[0]
      const right = kids[1]
      if (left && left.type === "identifier" && isClientCtorCall(right)) out.add(String(left.text ?? ""))
      return
    }
    if (node.type === "with_item") {
      // `with requests.Session() as s:` — the `as_pattern` carries the call and the target.
      const asPat = childNodes(node).find((c) => c.type === "as_pattern")
      if (!asPat) return
      const ak = childNodes(asPat)
      const call = ak.find((c) => c.type === "call")
      const target = ak.find((c) => c.type === "as_pattern_target")
      if (!call || !target) return
      if (!isClientCtorCall(call)) return
      const id = childNodes(target).find((c) => c.type === "identifier") ?? target
      const nm = String(id.text ?? "").trim()
      if (nm) out.add(nm)
    }
  })
  return out
}

/** `methods=[...]` from the AST: the keyword argument's VALUE is a list whose
 *  elements are string nodes. No text slicing; a non-list or non-string element
 *  contributes nothing. */
function httpMethodsFromArgs(argList: TSNode): string[] {
  if (!argList) return []
  const out: string[] = []
  const kw = pythonKeywordArgs(argList)
  const methods = kw.get("methods")
  if (!methods) return out
  const seen = new Set<string>()
  const add = (lit: string): void => {
    const m = normalizeBridgeMethod(lit)
    if (m && ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].includes(m) && !seen.has(m)) {
      seen.add(m)
      out.push(m)
    }
  }
  const readList = (node: TSNode): void => {
    if (!node) return
    if (node.type === "list" || node.type === "tuple" || node.type === "set") {
      for (const c of childNodes(node)) {
        if (c.type === "string") add(unquote(String(c.text ?? "")))
      }
      return
    }
    if (node.type === "string") add(unquote(String(node.text ?? "")))
  }
  readList(methods.node)
  return out
}

/**
 * PY-R6-XL03: Python gRPC CLIENT calls. `import pkg_pb2_grpc; stub = pkg_pb2_grpc.UserServiceStub(channel)`
 * then `stub.GetUser(...)` names the RPC on the service the generated stub class belongs to.
 * The proto side emits `POST /<pkg>.<Service>/<Rpc>` (bridge-extract-schema.ts); this emits
 * the bare `POST /<Service>/<Rpc>` request, which `grpcKeyMatches` pairs with the qualified
 * route. Only a stub variable assigned from a `*Stub(...)` constructor in the same file is
 * accepted (no guess from a receiver name), and only a call on it whose method is an
 * identifier. AST only.
 */
function extractPythonGrpcRequests(root: TSNode, filePath: string, out: BridgeFact[]): void {
  const stubServices = new Map<string, string>()
  walk(root, (node) => {
    if (node.type !== "assignment") return
    const kids = childNodes(node)
    const left = kids[0]
    const right = kids[1]
    if (!left || left.type !== "identifier" || !right || right.type !== "call") return
    const callee = childNodes(right)[0]
    if (!callee || callee.type !== "attribute") return
    const parts = childNodes(callee)
    const leaf = String(parts[parts.length - 1]?.text ?? "")
    if (!leaf.endsWith("Stub")) return
    const service = leaf.slice(0, leaf.length - "Stub".length)
    if (!service) return
    stubServices.set(String(left.text ?? ""), service)
  })
  if (stubServices.size === 0) return
  walk(root, (node) => {
    if (node.type !== "call") return
    const callee = childNodes(node)[0]
    if (!callee || callee.type !== "attribute") return
    const parts = childNodes(callee)
    const recv = String(parts[0]?.text ?? "")
    const rpc = String(parts[parts.length - 1]?.text ?? "")
    const service = stubServices.get(recv)
    if (!service || !rpc || rpc === "Stub") return
    const path = `/${service}/${rpc}`
    const line = node.startPosition?.row + 1
    out.push({
      mechanism: "http-contract",
      role: "requests",
      evidenceKind: "ast",
      certainty: "declared",
      from: { kind: "symbol", name: enclosingFunctionName(node) ?? "(module)", file: filePath, line },
      to: { kind: "route", name: path, method: "POST", file: filePath },
      contractKey: routeContractKey("POST", path) ?? undefined,
      witness: `grpc stub ${recv}.${rpc}() on ${service}`,
      line,
      sourceLanguage: "python",
    })
  })
}

/**
 * PYTHON SUBPROCESS (PY-R3-01): `subprocess.run/Popen/call/check_output/check_call` —
 * and `os.system` — with a script path literal in the argument list, plus
 * `[sys.executable, "-m", "pkg.tool"]` module invocations. The interpreter is often the
 * FIRST string in the list, so every string child of the argument list is read (the
 * script literal is the one with a known script extension); a `-m` flag is found by
 * literal equality `"-m"`, and the module name by the NEXT string. AST only.
 */
const PY_SPAWN_FUNCS = new Set([
  "subprocess.run", "subprocess.Popen", "subprocess.call", "subprocess.check_output", "subprocess.check_call", "os.system",
  // PY-R6-XL02: os.popen(command) is os.system with a pipe; os.exec*/os.spawn* take the program
  // path (and an argv literal) — the script token is read from the literals the same way.
  "os.popen", "os.execv", "os.execve", "os.execvp", "os.execvpe", "os.execl", "os.execle", "os.execlp", "os.execlpe",
  "os.spawnl", "os.spawnle", "os.spawnlp", "os.spawnlpe", "os.spawnv", "os.spawnve", "os.spawnvp", "os.spawnvpe",
])
const PY_SCRIPT_EXT = /\.(py|sh|bash|zsh|rb|pl|js|mjs|cjs|ts|tsx|go|rs|lua|php|ps1|bat|cmd|jar|exe|class)$/i
const PY_MODULE_NAME = /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)+$/

/**
 * PY-R6-XL01: residual Python web-route shapes (static AST evidence only, no regex over source):
 *   Starlette  `Route(path, handler, methods=[...])` / `WebSocketRoute(path, handler)` in a list
 *   Django     `path("route/", view)` / `re_path(...)` inside `urlpatterns` (path converters
 *              `<int:pk>` normalize to `{}`; `include(...)` is skipped — its target is another
 *              file's URLconf and the pattern is not a route)
 *   Flask      `app.add_url_rule(path, endpoint, handler, methods=[...])`
 *   Django Ninja `@router.get` / `@api.get` are already decorator routes; `api.add_router`
 *              prefix composition is in the mount graph (PY-R6-XL01b).
 *   aiohttp    `@routes.get(...)` over `web.RouteTableDef()` already flows through the decorator
 *              arm above (any attribute `@<recv>.<method>` is read), so no new arm is needed.
 * The handler symbol is read from the AST argument (identifier / attribute leaf), never from a
 * string. A path with no `/` prefix is normalized by `normalizeBridgeRoutePath` as usual.
 */
function extractPythonResidualRoutes(root: TSNode, filePath: string, out: BridgeFact[]): void {
  const argIdentifier = (call: TSNode, argIndex: number): string => {
    const args = childNodes(call)[1]
    if (!args) return ""
    const a = childNodes(args)[argIndex]
    if (!a) return ""
    if (a.type === "identifier") return String(a.text ?? "")
    if (a.type === "attribute") {
      const parts = childNodes(a)
      return String(parts[parts.length - 1]?.text ?? "")
    }
    return ""
  }
  const routeKeyOf = (path: string, method: string): string | undefined => routeContractKey(method, path) ?? undefined
  walk(root, (node) => {
    if (node.type !== "call") return
    const kids = childNodes(node)
    const callee = kids[0]
    if (!callee) return
    const calleeText = String(callee.text ?? "")

    // Starlette: Route("/users/{id}", handler, methods=["GET","POST"]) / WebSocketRoute("/ws", ws)
    if (calleeText === "Route" || calleeText === "WebSocketRoute" || /\.(?:Route|WebSocketRoute)$/.test(calleeText)) {
      const argList = kids[1]
      if (!argList) return
      const lit = pythonStaticPathArg(argList)
      if (lit === null) return
      const path = normalizeBridgeRoutePath(lit)
      if (!path) return
      let handler = argIdentifier(node, 1)
      if (!handler) {
        // Starlette accepts the handler as keyword `endpoint=`/`handler=`.
        const kw = pythonKeywordArgs(argList)
        for (const k of ["endpoint", "handler", "app"]) {
          const v = kw.get(k)
          if (v && v.node) {
            if (v.node.type === "identifier") handler = String(v.node.text ?? "")
            else if (v.node.type === "attribute") handler = String(childNodes(v.node).slice(-1)[0]?.text ?? "")
            break
          }
        }
      }
      if (!handler || handler === "endpoint") return
      const isWs = calleeText.endsWith("WebSocketRoute")
      let methods: string[] = isWs ? ["WS"] : httpMethodsFromArgs(argList)
      if (methods.length === 0) methods = [isWs ? "WS" : "GET"]
      for (const method of methods) {
        out.push({
          mechanism: "http-contract", role: "defines", evidenceKind: "ast", certainty: "declared",
          from: { kind: "route", name: path, method, file: filePath, line: node.startPosition?.row + 1 },
          to: { kind: "symbol", name: handler, file: filePath, line: node.startPosition?.row + 1 },
          contractKey: routeKeyOf(path, method),
          witness: `${calleeText}(${JSON.stringify(lit)}, ${handler})`,
          line: node.startPosition?.row + 1,
          sourceLanguage: "python",
        })
      }
      return
    }

    // Django: path("api/users/", views.user_list) / re_path(r"^api/(?P<id>\d+)/$", view)
    if (calleeText === "path" || calleeText === "re_path") {
      const argList = kids[1]
      if (!argList) return
      const first = childNodes(argList)[0]
      if (!first) return
      // `include(...)` is a different URLconf file, not a route path: skip it as a ROUTE,
      // but the literal module it names is an honest import-path dependency (`blog.urls` ->
      // `blog/urls.py`), which is what `include("blog.urls")` / `include(("api.urls", "api"))`
      // states statically. It stays file-level and same-family (no link).
      const second = childNodes(argList)[1]
      if (second && second.type === "call" && String(childNodes(second)[0]?.text ?? "") === "include") {
        const incArgs = childNodes(second)[1]
        if (incArgs) {
          const incLits = stringLiterals(incArgs)
          const mod = incLits.find((l) => PY_MODULE_NAME.test(l) && !l.includes(".py") && !l.includes("/"))
            ?? (incLits.length > 0 && PY_MODULE_NAME.test(incLits[0]!) ? incLits[0]! : "")
          if (mod) {
            out.push({
              mechanism: "import-path", role: "imports", evidenceKind: "import-row", certainty: "declared",
              from: { kind: "file", name: filePath, file: filePath },
              to: { kind: "file", name: `${mod.replace(/\./g, "/")}.py`, file: `${mod.replace(/\./g, "/")}.py` },
              witness: `django include(${JSON.stringify(mod)})`,
              line: node.startPosition?.row + 1,
              sourceLanguage: "python",
            })
          }
        }
        return
      }
      const lit = pythonStaticPathArg(argList)
      if (lit === null) return
      // `re_path` is a REGEX: only a pattern made of plain path characters is a route path.
      // A pattern with anchors/groups (`^api/(?P<id>\\d+)/$`) is refused rather than turned
      // into a fabricated path segment.
      if (calleeText === "re_path") {
        const meta = "^$\\()[]{}*+?|"
        let hasMeta = false
        for (const ch of lit) if (meta.includes(ch)) { hasMeta = true; break }
        if (hasMeta) return
      }
      // Django path converters `<int:pk>` normalize to `{}` (normalizeBridgeRoutePath handles <...>).
      const path = normalizeBridgeRoutePath("/" + lit.replace(/^\/+/, ""))
      if (!path) return
      const handler = argIdentifier(node, 1)
      if (!handler) return
      out.push({
        mechanism: "http-contract", role: "defines", evidenceKind: "ast", certainty: "declared",
        from: { kind: "route", name: path, method: "GET", file: filePath, line: node.startPosition?.row + 1 },
        to: { kind: "symbol", name: handler, file: filePath, line: node.startPosition?.row + 1 },
        contractKey: routeKeyOf(path, "GET"),
        witness: `django ${calleeText}(${JSON.stringify(lit)}, ${handler})`,
        line: node.startPosition?.row + 1,
        sourceLanguage: "python",
      })
      return
    }

    // Flask: app.add_url_rule("/api/items", "items", list_items, methods=["GET","POST"])
    if (callee.type === "attribute" && String(childNodes(callee).slice(-1)[0]?.text ?? "") === "add_url_rule") {
      const argList = kids[1]
      if (!argList) return
      const lit = pythonStaticPathArg(argList)
      if (lit === null) return
      const path = normalizeBridgeRoutePath(lit)
      if (!path) return
      // signature: (rule, endpoint, view_func, ...) — the handler is the 3rd positional arg (or
      // `view_func=` keyword); the endpoint string is NOT a symbol.
      let handler = argIdentifier(node, 2)
      if (!handler) {
        const vf = pythonKeywordArgs(argList).get("view_func")
        if (vf && vf.node) {
          if (vf.node.type === "identifier") handler = String(vf.node.text ?? "")
          else if (vf.node.type === "attribute") handler = String(childNodes(vf.node).slice(-1)[0]?.text ?? "")
        }
      }
      if (!handler) return
      let methods = httpMethodsFromArgs(argList)
      if (methods.length === 0) methods = ["GET"]
      for (const method of methods) {
        out.push({
          mechanism: "http-contract", role: "defines", evidenceKind: "ast", certainty: "declared",
          from: { kind: "route", name: path, method, file: filePath, line: node.startPosition?.row + 1 },
          to: { kind: "symbol", name: handler, file: filePath, line: node.startPosition?.row + 1 },
          contractKey: routeKeyOf(path, method),
          witness: `flask add_url_rule(${JSON.stringify(lit)}, ... ${handler}, methods=${JSON.stringify(methods)})`,
          line: node.startPosition?.row + 1,
          sourceLanguage: "python",
        })
      }
    }
  })
}

function extractPythonSubprocess(root: TSNode, filePath: string, out: BridgeFact[]): void {
  walk(root, (node) => {
    if (node.type !== "call") return
    const kids = childNodes(node)
    const callee = String(kids[0]?.text ?? "")
    if (!PY_SPAWN_FUNCS.has(callee)) return
    const argList = kids[1]
    if (!argList) return
    const caller = enclosingFunctionName(node) ?? "(module)"
    const line = node.startPosition?.row + 1
    // Collect every string literal in the argument list, in order, together with the
    // identifier/text of the preceding argument so `sys.executable` can be recognised as
    // an interpreter without hardcoding its spelling.
    const lits: string[] = []
    walk(argList, (n) => {
      if (n.type === "string") lits.push(unquote(String(n.text ?? "")))
    })
    // A direct script literal with a known extension — or a shell command string
    // (`subprocess.run(["sh", "-c", "python3 tools/x.py"])`, `os.system("python3 x.py")`),
    // where the script token is the path inside the command literal (PY-R4-XL04).
    for (const raw of lits) {
      const lit = /\s/.test(raw) ? spawnScriptToken(raw) : raw
      if (!lit || !PY_SCRIPT_EXT.test(lit)) continue
      const targetLanguage = inferLanguageOfScript(lit)
      out.push({
        mechanism: "subprocess",
        role: "spawns",
        evidenceKind: "ast",
        certainty: "declared",
        from: { kind: "symbol", name: caller, file: filePath, line },
        to: { kind: "file", name: lit, file: lit },
        witness: `${callee}(${JSON.stringify(raw)})`,
        line,
        sourceLanguage: "python",
        ...(targetLanguage ? { targetLanguage } : {}),
      })
      break
    }
    // `python -m pkg.tool` — the `-m` flag literal followed by a dotted module literal.
    for (let i = 0; i < lits.length - 1; i++) {
      if (lits[i] !== "-m") continue
      const mod = lits[i + 1] ?? ""
      if (!PY_MODULE_NAME.test(mod)) continue
      out.push({
        mechanism: "subprocess",
        role: "spawns",
        evidenceKind: "ast",
        certainty: "declared",
        from: { kind: "symbol", name: caller, file: filePath, line },
        to: { kind: "file", name: `${mod.replace(/\./g, "/")}.py`, file: `${mod.replace(/\./g, "/")}.py` },
        witness: `${callee}([..., "-m", ${JSON.stringify(mod)}])`,
        line,
        sourceLanguage: "python",
        targetLanguage: "python",
      })
    }
  })
}

function inferLanguageOfScript(lit: string): string | undefined {
  const dot = lit.lastIndexOf(".")
  if (dot < 0) return undefined
  const ext = lit.slice(dot + 1).toLowerCase()
  const map: Record<string, string> = {
    py: "python", sh: "bash", bash: "bash", zsh: "bash", rb: "ruby", pl: "perl",
    js: "javascript", mjs: "javascript", cjs: "javascript", ts: "typescript", tsx: "typescript",
    go: "go", rs: "rust", lua: "lua", php: "php", ps1: "powershell", bat: "batch", cmd: "batch",
  }
  return map[ext]
}

/**
 * PYTHON FFI (PY-R3-01): `lib = ctypes.CDLL("native.so")` (or WinDLL/cdll/windll/PyDLL/
 * LoadLibrary, a bare `CDLL(...)`, `cffi.FFI().dlopen(...)`, `ffi.dlopen(...)`) binds a
 * library variable; `add_numbers = lib.add_numbers` (or `lib.add_numbers(...)`) names a
 * native symbol on that library. Each bound name is one `ffi`/`binds` fact whose
 * contractKey is the native symbol name — the same key the C/C++/C# extractors use, so
 * the pairing pass joins Python ↔ native by ABI name. The library name is kept in the
 * witness; no symbol endpoint is invented for the Python side (the bound name is the
 * endpoint, the native name is the contract key).
 */
// PY-R7-XL04: `ctypes.cdll.LoadLibrary("x")` / `ctypes.windll.LoadLibrary("x")` (and the
// dependents `LoadLibrary`) are library constructors; the old alternation only matched
// `ctypes.LoadLibrary`/`ctypes.cdll` at the END of the callee, so the dotted-LoadLibrary
// spellings (ansible user.py, display.py, ansible _crypt.py) produced no library variable and
// therefore no FFI facts. The nested `ctypes.util.find_library('c')` literal is the library
// name witness.
const PY_FFI_LIB_CTOR = /(?:ctypes\.(?:CDLL|WinDLL|cdll|windll|PyDLL)|ctypes\.(?:cdll|windll)\.LoadLibrary|ctypes\.LoadLibrary|CDLL|cffi\.FFI|ffi\.dlopen|dlopen)$/

function extractPythonFfi(root: TSNode, filePath: string, out: BridgeFact[]): void {
  // 1. library variables: `lib = ctypes.CDLL("native.so")`, `clib = ffi.dlopen("native.so")`.
  const libVars = new Map<string, string>()
  walk(root, (node) => {
    if (node.type !== "assignment") return
    const kids = childNodes(node)
    const left = kids[0]
    const right = kids[1]
    if (!left || left.type !== "identifier" || !right || right.type !== "call") return
    const callee = String(childNodes(right)[0]?.text ?? "")
    if (!PY_FFI_LIB_CTOR.test(callee)) return
    const lits = stringLiterals(childNodes(right)[1] ?? right)
    const lib = lits[0] ?? ""
    if (lib) libVars.set(String(left.text ?? ""), lib)
  })
  if (libVars.size === 0) return
  // 2. bound native symbols: `name = lib.sym` and direct calls `lib.sym(...)`.
  const bound = new Map<string, { local: string; lib: string; node: TSNode }>()
  walk(root, (node) => {
    if (node.type === "assignment") {
      const kids = childNodes(node)
      const left = kids[0]
      const right = kids[1]
      if (!left || left.type !== "identifier" || !right || right.type !== "attribute") return
      const attrKids = childNodes(right)
      const obj = String(attrKids[0]?.text ?? "")
      const sym = String(attrKids[attrKids.length - 1]?.text ?? "")
      if (!sym || !libVars.has(obj)) return
      bound.set(`${obj}:${sym}`, { local: String(left.text ?? ""), lib: libVars.get(obj)!, node })
      return
    }
    if (node.type === "call") {
      const fn = childNodes(node)[0]
      if (!fn || fn.type !== "attribute") return
      const attrKids = childNodes(fn)
      const obj = String(attrKids[0]?.text ?? "")
      const sym = String(attrKids[attrKids.length - 1]?.text ?? "")
      if (!sym || !libVars.has(obj)) return
      bound.set(`${obj}:${sym}`, { local: sym, lib: libVars.get(obj)!, node })
    }
  })
  for (const [key, b] of bound) {
    const sym = key.slice(key.indexOf(":") + 1)
    const line = b.node.startPosition?.row + 1
    out.push({
      mechanism: "ffi",
      role: "binds",
      evidenceKind: "ast",
      certainty: "declared",
      from: { kind: "symbol", name: b.local, file: filePath, line },
      to: { kind: "external", name: sym, file: filePath, line },
      contractKey: sym,
      witness: `ctypes/cffi: ${JSON.stringify(b.lib)} -> ${sym}`,
      line,
      sourceLanguage: "python",
    })
  }
}

/**
 * GENERATED-CODE FACTS (PY-R3-01): a file whose NAME is a known generator convention
 * (`x_pb2.py`, `x_pb2_grpc.py`, `x.pb.go`, `X.pb.cs`, `X.g.dart`, `X.Designer.cs`, ...)
 * is a generated artifact. The fact is `generates`: generated file -> the schema/source
 * the convention names (`x.proto`, `x.resx`, ...), with the contract key being that
 * source stem so a `.proto` schema fact can pair on the same key. A file that carries
 * NO such convention emits nothing; the extension map is a spelling rule, not a scan.
 */
const GENERATED_ARTIFACT_PATTERNS: ReadonlyArray<{ suffix: string; sourceExt: string }> = [
  { suffix: "_pb2_grpc.py", sourceExt: "proto" },
  { suffix: "_pb2.py", sourceExt: "proto" },
  { suffix: ".pb.go", sourceExt: "proto" },
  { suffix: ".pb.js", sourceExt: "proto" },
  { suffix: ".pb.ts", sourceExt: "proto" },
  { suffix: ".pb.cc", sourceExt: "proto" },
  { suffix: ".pb.h", sourceExt: "proto" },
  { suffix: ".pb.cpp", sourceExt: "proto" },
  { suffix: ".pb.cs", sourceExt: "proto" },
  { suffix: ".g.dart", sourceExt: "" },
  { suffix: ".g.cs", sourceExt: "" },
  { suffix: ".g.ts", sourceExt: "" },
  { suffix: ".g.js", sourceExt: "" },
  { suffix: ".Designer.cs", sourceExt: "resx" },
]

function extractGeneratedCodeFacts(filePath: string, lang: string, out: BridgeFact[]): void {
  // PY-R4-XL05: the generated-code convention is owned by bridge-extract-schema (it carries
  // the single contract key `gen:<schema>` and the language inference). Reading it here
  // too stored a SECOND fact per artifact with a bare-stem key (`service`), so one
  // `service_pb2.py` produced three generated-code links against "a proto". This file keeps
  // only the TS generator BANNER (extractTsGeneratedFacts); the filename conventions live
  // in exactly one place.
  void filePath; void lang; void out
}

function extractDartChannels(root: TSNode, filePath: string, out: BridgeFact[]): void {
  // channel variables: static const MethodChannel _ch = MethodChannel('pkg/chan')
  const channelByVar = new Map<string, string>()
  walk(root, (node) => {
    if (node.type === "static_final_declaration" || node.type === "initialized_variable_definition") {
      const txt = String(node.text ?? "")
      const idx = txt.indexOf("MethodChannel(")
      if (idx < 0) return
      const nameNode = childNodes(node)[0]
      const varName = String(nameNode?.text ?? "")
      const lits = stringLiterals(node)
      if (varName && lits.length > 0) channelByVar.set(varName, lits[0]!)
    }
  })
  walk(root, (node) => {
    const t = String(node.text ?? "")
    // Dart's `invokeMethod` sits on an `identifier` + `selector` chain (no
    // call_expression wrapper), so match the smallest `await_expression` /
    // `unary_expression` / `selector` node that carries the full call text.
    if (!t.includes("invokeMethod(")) return
    if (node.type !== "await_expression") return
    const lits = stringLiterals(node)
    if (lits.length === 0) return
    const method = lits[0]!
    let channel: string | undefined
    for (const [v, ch] of channelByVar) if (t.includes(v)) channel = ch
    if (!channel) return
    const caller = enclosingFunctionName(node) ?? "(module)"
    out.push({
      mechanism: "platform-channel",
      role: "requests",
      evidenceKind: "ast",
      certainty: "declared",
      from: { kind: "symbol", name: caller, file: filePath, line: node.startPosition?.row + 1 },
      to: { kind: "external", name: channel, file: filePath },
      contractKey: `${channel}|${method}`,
      witness: `${channel}.invokeMethod(${JSON.stringify(method)})`,
      line: node.startPosition?.row + 1,
      sourceLanguage: "dart",
      targetLanguage: "kotlin|swift",
    })
  })
  // Channel declarations alone are not a cross-language fact; the request
  // above is what pairs with the Kotlin/Swift handler. A file that only
  // constructs a channel (and never invokes) publishes no fact — that is
  // honest: no hand-off happened there.
}

function extractKotlinChannels(root: TSNode, filePath: string, lang: string, out: BridgeFact[]): void {
  const kind = lang === "java" ? "java" : "kotlin"
  walk(root, (node) => {
    const t = String(node.text ?? "")
    if (node.type !== "call_expression" && node.type !== "method_invocation" && node.type !== "method_declaration") return
    if (!t.includes("setMethodCallHandler")) return
    const lits = stringLiterals(node)
    if (lits.length === 0) return
    const channel = lits[0]!
    // Method names handled inside the lambda: the `when_entry` conditions under
    // `when (call.method)` — their string literals, not the channel or the
    // result payload. AST-derived so a literal in a comment cannot match.
    const methods: string[] = []
    walk(node, (n) => {
      if (n.type !== "when_entry") return
      const cond = childNodes(n).find((c) => c.type === "when_condition")
      if (!cond) return
      for (const l of stringLiterals(cond)) if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(l)) methods.push(l)
    })
    const handler = enclosingFunctionName(node) ?? "(module)"
    for (const method of methods) {
      out.push({
        mechanism: "platform-channel",
        role: "defines",
        evidenceKind: "ast",
        certainty: "declared",
        from: { kind: "symbol", name: handler, file: filePath, line: node.startPosition?.row + 1 },
        to: { kind: "external", name: channel, file: filePath },
        contractKey: `${channel}|${method}`,
        witness: `${kind} setMethodCallHandler on ${JSON.stringify(channel)} handling ${JSON.stringify(method)}`,
        line: node.startPosition?.row + 1,
        sourceLanguage: kind,
        targetLanguage: "dart",
      })
    }
  })
}

function extractSwiftChannels(root: TSNode, filePath: string, out: BridgeFact[]): void {
  // The channel name is usually bound to a variable first:
  //   let channel = FlutterMethodChannel(name: "pkg/chan", ...)
  //   channel.setMethodCallHandler { ... }
  // Future finder knows node names, so map variable -> name from string
  // literals in the variable declaration, then pair with setMethodCallHandler.
  const channelByVar = new Map<string, string>()
  walk(root, (node) => {
    if (node.type !== "property_declaration") return
    const t = String(node.text ?? "")
    if (!t.includes("FlutterMethodChannel(") && !t.includes("MethodChannel(")) return
    const lits = stringLiterals(node)
    if (lits.length === 0) return
    // Swift's `name:` label is usually first; the first string literal is fine.
    const name = lits[0]!
    const kids = allChildren(node)
    const varName = kids.find((c) => c.type === "pattern" || c.type === "simple_identifier")?.text
    if (varName) channelByVar.set(String(varName), name)
  })
  walk(root, (node) => {
    if (node.type !== "call_expression") return
    const t = String(node.text ?? "")
    if (!t.includes("setMethodCallHandler")) return
    // Skip nested call_expression duplicates by requiring the navigation_
    // expression receiver to be a variable we saw.
    let channel: string | undefined
    for (const [v, ch] of channelByVar) if (t.includes(v)) channel = ch
    if (!channel) return
    // Method names handled inside the closure: `call.method == "X"` (and the
    // `switch call.method` case forms) — AST comparisons only, not any string.
    const methods: string[] = []
    walk(node, (n) => {
      if (n.type === "equality_expression") {
        const lhs = String(childNodes(n)[0]?.text ?? "")
        if (!lhs.includes(".method")) return
        for (const l of stringLiterals(n)) if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(l)) methods.push(l)
      } else if (n.type === "switch_entry") {
        const cond = childNodes(n).find((c) => c.type === "switch_pattern" || c.type === "switch_condition")
        if (cond) for (const l of stringLiterals(cond)) if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(l)) methods.push(l)
      }
    })
    const handler = enclosingFunctionName(node) ?? "(module)"
    for (const method of methods) {
      out.push({
        mechanism: "platform-channel",
        role: "defines",
        evidenceKind: "ast",
        certainty: "declared",
        from: { kind: "symbol", name: handler, file: filePath, line: node.startPosition?.row + 1 },
        to: { kind: "external", name: channel, file: filePath },
        contractKey: `${channel}|${method}`,
        witness: `swift setMethodCallHandler on ${JSON.stringify(channel)} handling ${JSON.stringify(method)}`,
        line: node.startPosition?.row + 1,
        sourceLanguage: "swift",
        targetLanguage: "dart",
      })
    }
  })
}

function extractCFunctions(root: TSNode, filePath: string, lang: string, out: BridgeFact[]): void {
  // A plain C file does NOT declare an FFI boundary (TS-C4-005). Before this guard
  // every `function_definition` in a .c/.cpp file — including `static` helpers and
  // `main` — emitted an `ffi`/`binds` fact, so a C# DllImport or a TS `.node`
  // require could pair with an unrelated C function of the same name. A C/C++
  // function is a boundary only when it is EXPORTED: an `extern "C"` linkage
  // specification (C++, handled below), a default-visibility attribute
  // (`__attribute__((visibility("default")))`), `__declspec(dllexport)`, or a
  // non-static declaration (a public symbol a foreign linker can actually reach).
  // `static` and `main` are internal and never exported.
  const isExported = (node: TSNode): boolean => {
    const head = String(node.text ?? "").split("{")[0] ?? ""
    if (/\bstatic\b/.test(head)) return false
    if (/\bmain\s*\(/.test(head)) return false
    if (head.includes("dllexport") || head.includes("visibility")) return true
    // non-static: an external symbol in the object file
    return true
  }
  walk(root, (node) => {
    if (node.type !== "function_definition") return
    const fnDecl = childNodes(node).find((c) => c.type === "function_declarator")
    if (!fnDecl) return
    const nameNode = childNodes(fnDecl).find((c) => c.type === "identifier")
    const name = String(nameNode?.text ?? "")
    if (!name) return
    // `PYBIND11_MODULE(native, m)` parses as a function_definition whose declarator is the
    // MACRO call, not a C function. It is handled below as the abi-link PyInit_native entry;
    // the macro name itself is not an ABI symbol and is not emitted as a generic `ffi` fact.
    if (name === "PYBIND11_MODULE") return
    // main (TS-C4-005): a plain C function is a boundary only when EXPORTED (non-static,
    // not main, or with default visibility). PyInit_<module> entries are non-static, so
    // they pass this guard and keep the CPython extension ABI handling below.
    if (!isExported(node)) return
    // PY-R4-XL07: a CPython extension entry point `PyInit_<module>` is the C symbol the
    // interpreter resolves when importing the built extension; it is an ABI export like any
    // other. Emitted as an abi-link binds fact keyed on the entry symbol, with the module
    // name kept in the witness — so it is visible, and never guessed as a Python symbol.
    const isPyInit = name.startsWith("PyInit_")
    out.push({
      mechanism: isPyInit ? "abi-link" : "ffi",
      role: "binds",
      evidenceKind: "ast",
      certainty: "declared",
      from: { kind: "symbol", name, file: filePath, line: node.startPosition?.row + 1 },
      to: { kind: "external", name, file: filePath },
      contractKey: name,
      witness: isPyInit
        ? `${lang} CPython extension entry ${name} (module ${name.slice("PyInit_".length)})`
        : `${lang} exported function definition ${name}`,
      line: node.startPosition?.row + 1,
      sourceLanguage: lang,
    })
  })
  // pybind11: `PYBIND11_MODULE(native, m) { ... }` expands at build time to the CPython
  // entry point `PyInit_native` (the macro's first argument is the module name and the
  // generated symbol is `PyInit_<module>`). That is a real shared-library export, so it is
  // emitted as an abi-link binds fact keyed on `PyInit_<module>`; a pybind11 module and a
  // hand-written CPython extension therefore declare the same ABI entry. `m.def("add", ...)`
  // method names are Python-visible module attributes, NOT ABI symbols — they are NOT
  // emitted here (a ctypes binder `lib.add` cannot bind them; documented limit).
  walk(root, (node) => {
    if (node.type !== "function_definition") return
    const fnDecl = childNodes(node).find((c) => c.type === "function_declarator")
    const headName = String(childNodes(fnDecl ?? node).find((c) => c.type === "identifier")?.text ?? "")
    if (headName !== "PYBIND11_MODULE") return
    const params = childNodes(fnDecl!).find((c) => c.type === "parameter_list")
    const paramsText = String(params?.text ?? "")
    const modName = paramsText.replace(/^\(/, "").split(",")[0]?.trim() ?? ""
    if (!modName || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(modName)) return
    const entry = `PyInit_${modName}`
    out.push({
      mechanism: "abi-link",
      role: "binds",
      evidenceKind: "ast",
      certainty: "declared",
      from: { kind: "symbol", name: entry, file: filePath, line: node.startPosition?.row + 1 },
      to: { kind: "external", name: entry, file: filePath },
      contractKey: entry,
      witness: `pybind11 PYBIND11_MODULE(${modName}, ...) entry ${entry}`,
      line: node.startPosition?.row + 1,
      sourceLanguage: "cpp",
    })
  })
}

/** C/C++ file-scope VARIABLE definitions with external linkage (RUST-W5-X-08): `int
 *  GLOBAL_VAR = 1;` is an exported ABI symbol a Rust `#[no_mangle] pub static GLOBAL_VAR` /
 *  `extern "C" { static C_KEY; }` can pair with. `static` (internal linkage) and `extern`
 *  (declaration, not definition) are refused; function prototypes and locals are excluded. */
function extractCVariables(root: TSNode, filePath: string, lang: string, out: BridgeFact[]): void {
  walk(root, (node) => {
    if (node.type !== "declaration") return
    // File scope only (a local declaration's parent is a compound_statement); C++ `extern "C" {
    // int X = 1; }` puts the declaration in a declaration_list under linkage_specification.
    const parentType = String(node.parent?.type ?? "")
    const inLinkage = parentType === "declaration_list" && String(node.parent?.parent?.type ?? "") === "linkage_specification"
    if (parentType !== "translation_unit" && !inLinkage) return
    const storage = childNodes(node).filter((c) => c.type === "storage_class_specifier").map((c) => String(c.text ?? "").trim())
    if (storage.includes("static") || storage.includes("extern")) return
    const nameOfDeclarator = (d: TSNode): string => {
      let n: TSNode | null = d
      for (let guard = 0; n && guard < 10; guard++) {
        const t = String(n.type ?? "")
        if (t === "identifier") return String(n.text ?? "")
        if (t === "function_declarator") return ""
        const next = n.childForFieldName?.("declarator") ?? null
        if (next && next !== n) { n = next; continue }
        const inner = childNodes(n).find((c) => c.type === "identifier" || c.type === "pointer_declarator" || c.type === "array_declarator" || c.type === "parenthesized_declarator")
        if (inner && inner !== n) { n = inner; continue }
        return ""
      }
      return ""
    }
    for (const c of childNodes(node)) {
      if (c.type === "function_declarator") continue
      let d: TSNode | null = null
      if (c.type === "init_declarator") d = c.childForFieldName?.("declarator") ?? childNodes(c)[0] ?? null
      else if (c.type === "identifier" || c.type === "pointer_declarator" || c.type === "array_declarator") d = c
      if (!d) continue
      const name = nameOfDeclarator(d)
      if (!name || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) continue
      out.push({
        mechanism: "ffi",
        role: "binds",
        evidenceKind: "ast",
        certainty: "declared",
        from: { kind: "symbol", name, file: filePath, line: node.startPosition?.row + 1 },
        to: { kind: "external", name, file: filePath },
        contractKey: name,
        witness: `${lang} exported file-scope variable ${name}`,
        line: node.startPosition?.row + 1,
        sourceLanguage: lang,
      })
    }
  })
}

function extractCSharpDllImport(root: TSNode, filePath: string, out: BridgeFact[]): void {
  walk(root, (node) => {
    if (node.type !== "method_declaration") return
    const attrs = childNodes(node).filter((c) => c.type === "attribute_list")
    const methodName = childNodes(node).find((c) => c.type === "identifier")?.text
    for (const attr of attrs) {
      const txt = String(attr.text ?? "")
      if (!txt.includes("DllImport") && !txt.includes("LibraryImport")) continue
      const lits = stringLiterals(attr)
      const library = lits[0] ?? ""
      const methodNameText = String(methodName ?? "")
      if (!methodNameText) continue
      // RUST-W5-X-01 (wave 5): the ABI symbol a P/Invoke binds is its `EntryPoint`, not the
      // managed method name. `[DllImport("native", EntryPoint="c_hash")] public static extern
      // int Hash(..)` exports the C symbol `c_hash`; keying the fact on `Hash` meant a Rust
      // `extern "C" { fn c_hash; }` (key `c_hash`) could never pair. Read the EntryPoint
      // literal when present (it is the string after `EntryPoint =`), else the method name.
      let abiName = methodNameText
      const attrText = String(attr.text ?? "")
      const epAt = attrText.indexOf("EntryPoint")
      if (epAt >= 0) {
        const eq = attrText.indexOf("=", epAt)
        if (eq >= 0) {
          const q1 = attrText.indexOf('"', eq)
          const q2 = q1 >= 0 ? attrText.indexOf('"', q1 + 1) : -1
          const ep = q1 >= 0 && q2 > q1 + 1 ? attrText.slice(q1 + 1, q2) : ""
          if (ep.length > 0) abiName = ep
        }
      }
      const name = methodNameText
      out.push({
        mechanism: "ffi",
        role: "binds",
        evidenceKind: "ast",
        certainty: "declared",
        from: { kind: "symbol", name, file: filePath, line: node.startPosition?.row + 1 },
        to: { kind: "external", name: library, file: filePath },
        contractKey: abiName,
        witness: `[DllImport(${JSON.stringify(library)})] on ${name}${abiName !== name ? ` (EntryPoint ${JSON.stringify(abiName)})` : ""}`,
        line: node.startPosition?.row + 1,
        sourceLanguage: "csharp",
      })
    }
  })
}


// ── More shared extractors: decorator/attribute routes, Go mux, imports ────

const ROUTE_DECO_METHODS: Record<string, string> = {
  GetMapping: "GET", PostMapping: "POST", PutMapping: "PUT", PatchMapping: "PATCH", DeleteMapping: "DELETE",
  Get: "GET", Post: "POST", Put: "PUT", Patch: "PATCH", Delete: "DELETE",
  HttpGet: "GET", HttpPost: "POST", HttpPut: "PUT", HttpPatch: "PATCH", HttpDelete: "DELETE",
  Route: "GET",
}

/** Java/Kotlin `@GetMapping("/x")` and C# `[HttpGet("/x")]`: the decorator's
 *  string literal is the path; the next declaration is the handler. */
function extractDecoratorRoutes(root: TSNode, filePath: string, lang: string, out: BridgeFact[]): void {
  walk(root, (node) => {
    const t = String(node.text ?? "")
    // PY-R3-07: an `attribute` node's own text has NO brackets (`HttpGet("/x")` — the `[...]`
    // belongs to its `attribute_list` parent), so the old `t.startsWith("[")` guard never let
    // a C# attribute reach the extractor. Accept the node TYPE too.
    if (!t.startsWith("@") && !t.startsWith("[") && node.type !== "attribute") return
    let method: string | null = null
    let path: string | null = null
    if (node.type === "annotation" || node.type === "attribute") {
      const txt = node.type === "annotation" ? t.replace(/^@/, "") : t.replace(/^\[/, "").replace(/\]$/, "")
      const name = txt.slice(0, txt.search(/[^A-Za-z]/) < 0 ? txt.length : txt.search(/[^A-Za-z]/))
      if (!name || !(name in ROUTE_DECO_METHODS)) return
      method = ROUTE_DECO_METHODS[name]!
      const lits = stringLiterals(node)
      if (lits.length === 0) return
      path = normalizeBridgeRoutePath(lits[0]!)
    }
    if (!path || !method) return
    // JAVA-W3-X-004: a Kotlin/Java Spring controller whose ENCLOSING class declares a
    // `@RequestMapping("/prefix")` composes its route in `extractKotlinComposedRoutes` /
    // `extractJavaFacts`. This per-annotation pass cannot see the class prefix, so it
    // would emit the UNPREFIXED route (`GET /users/{}` for a controller mounted at
    // `/api`) — a route that does not exist on the server. Skip here; the composed pass
    // owns that controller.
    let enclosing: TSNode = node.parent
    while (enclosing && enclosing.type !== "class_declaration" && enclosing.type !== "object_declaration") enclosing = enclosing.parent
    if (enclosing) {
      const clsAnns = javaAnnotations(enclosing)
      let classPrefix = ""
      for (const a of clsAnns) {
        if (a.name !== "RequestMapping") continue
        const v = a.args["value"]?.[0] ?? a.args["path"]?.[0] ?? a.positional[0] ?? a.literals[0]
        if (v) classPrefix = v
      }
      if (classPrefix !== "") return
    }
    // PY-R3-07 (finding 11): the handler is the DECLARATION the annotation/attribute is
    // attached to, read from the AST — not a regex over a sibling's whole text. A Kotlin
    // annotation lives under the declaration's `modifiers`, and its .parent is the modifiers
    // node, so the sibling lookup found nothing and the handler was `(anonymous)`; the old
    // `match(/fun|def|.../)` also parsed raw source text, which the contract forbids.
    let p: TSNode = node.parent
    while (p && (p.type === "modifiers" || p.type === "annotation" || p.type === "attribute" || p.type === "attribute_list" || p.type === "decorator")) {
      p = p.parent
    }
    const sibling: TSNode = p && /(?:^|_)(?:declaration|definition|method|function)$/.test(String(p.type ?? ""))
      ? p
      : (node.parent ? childNodes(node.parent).find((c) => c.startPosition?.row > node.startPosition?.row) : undefined) ?? node.nextSibling ?? p
    const handler = ((): string => {
      if (!sibling) return ""
      // The method NAME is the identifier immediately BEFORE the parameter list; picking the
      // first identifier of a Java/C# declaration returns its RETURN TYPE (`String`,
      // `IActionResult`) instead. Kotlin spells the name as a direct `simple_identifier`
      // child; Java/C# as the `identifier` just before `formal_parameters` /
      // `parameter_list`. Collect the declaration's own name children in order.
      const kids = childNodes(sibling)
      const isName = (c: TSNode): boolean =>
        c.type === "identifier" || c.type === "simple_identifier" || c.type === "property_identifier"
      const isParamList = (c: TSNode): boolean =>
        c.type === "formal_parameters" || c.type === "parameter_list" || c.type === "function_value_parameters" || c.type === "parameters"
      for (let i = 0; i < kids.length; i++) {
        const c = kids[i]!
        if (!isParamList(c)) continue
        for (let j = i - 1; j >= 0; j--) {
          const cand = kids[j]!
          if (isName(cand)) return String(cand.text ?? "")
        }
      }
      const direct = kids.find(isName)
      if (direct?.text) return String(direct.text)
      // An annotation may wrap a declaration whose name is one level deeper.
      const deep = kids.find((c) => /(?:^|_)(?:declaration|definition)$/.test(String(c.type ?? "")))
      if (deep) {
        const dk = childNodes(deep)
        for (let i = 0; i < dk.length; i++) {
          if (!isParamList(dk[i]!)) continue
          for (let j = i - 1; j >= 0; j--) if (isName(dk[j]!)) return String(dk[j]!.text ?? "")
        }
        const dn = dk.find(isName)
        if (dn?.text) return String(dn.text)
      }
      return ""
    })()
    out.push({
      mechanism: "http-contract",
      role: "defines",
      evidenceKind: "ast",
      certainty: "declared",
      from: { kind: "route", name: path, method, file: filePath, line: node.startPosition?.row + 1 },
      to: { kind: "symbol", name: handler || "(anonymous)", file: filePath, line: sibling?.startPosition?.row + 1 },
      contractKey: routeContractKey(method, path) ?? undefined,
      // JAVA-W3-X-004: a Kotlin/Java Spring controller with a class-level
      // `@RequestMapping` gets its composed route from the composed pass. When that
      // composed route EXISTS, this per-annotation fact is a duplicate that would pair
      // against a bare `/users/5` client that the real server (`/api/users/5`) does not
      // serve — a false route. Java already emits composed-only; Kotlin gets the same
      // guard here.
      witness: `${lang} ${t.slice(0, 60)}`,
      line: node.startPosition?.row + 1,
      sourceLanguage: lang,
    })
  })
}

/** Kotlin Spring composed routes (JAVA-W3-X-003): a class-level `@RequestMapping("/api")`
 *  composes with a method-level `@GetMapping("/users/{id}")` exactly as it does in Java.
 *  `extractDecoratorRoutes` is per-annotation and cannot see the class prefix, so a Kotlin
 *  controller emitted `GET /users/{}` and never paired with the `/api/users/5` client. */
function extractKotlinComposedRoutes(root: TSNode, filePath: string, lang: string, out: BridgeFact[]): void {
  const VERBS: Record<string, string> = {
    GetMapping: "GET", PostMapping: "POST", PutMapping: "PUT", PatchMapping: "PATCH", DeleteMapping: "DELETE",
  }
  walk(root, (node) => {
    if (node.type !== "class_declaration" && node.type !== "object_declaration") return
    const classAnns = javaAnnotations(node)
    let prefix = ""
    for (const a of classAnns) {
      if (a.name === "RequestMapping") {
        const v = a.args["value"]?.[0] ?? a.args["path"]?.[0] ?? a.positional[0] ?? a.literals[0]
        if (v) prefix = v
      }
    }
    if (!prefix) return
    const body = childNodes(node).find((c) => c.type === "class_body")
    if (!body) return
    for (const m of childNodes(body)) {
      if (m.type !== "function_declaration") continue
      const mAnns = javaAnnotations(m)
      let method: string | null = null
      let path: string | null = null
      for (const a of mAnns) {
        if (a.name in VERBS) {
          const v = a.args["value"]?.[0] ?? a.positional[0] ?? a.literals[0]
          if (!v) continue
          method = VERBS[a.name]!
          path = joinRoute(prefix, v)
          break
        }
        if (a.name === "RequestMapping") {
          const v = a.args["value"]?.[0] ?? a.args["path"]?.[0] ?? a.positional[0] ?? a.literals[0]
          if (!v) continue
          method = "GET"
          path = joinRoute(prefix, v)
          break
        }
      }
      if (!method || !path) continue
      const norm = normalizeBridgeRoutePath(path)
      if (!norm) continue
      const nameNode = childNodes(m).find((c) => c.type === "simple_identifier" || c.type === "identifier")
      const handler = nameNode ? String(nameNode.text ?? "") : "(anonymous)"
      out.push({
        mechanism: "http-contract",
        role: "defines",
        evidenceKind: "ast",
        certainty: "declared",
        from: { kind: "route", name: norm, method, file: filePath, line: (m.startPosition?.row ?? 0) + 1 },
        to: { kind: "symbol", name: handler, file: filePath, line: (m.startPosition?.row ?? 0) + 1 },
        contractKey: routeContractKey(method, norm) ?? undefined,
        witness: `${lang} Mapping ${JSON.stringify(path)}`,
        line: (m.startPosition?.row ?? 0) + 1,
        sourceLanguage: lang,
      })
    }
  })
}

// ── JAVA: Spring/JAX-RS composed routes, JNI ABI, HTTP clients ───────────────

/** Java annotations on a declaration's `modifiers` child, as {name, literals, args}.
 *
 *  `args` is the annotation's named-argument map (`name = "orders"`, `topics = {...}`),
 *  read from the AST `element_value_pair` nodes of its `annotation_argument_list` — the
 *  bare `literals` array loses WHICH argument a literal belonged to, so
 *  `@KafkaListener(groupId = "g", topics = "orders")` read `g` as the topic (JAVA-W4-X-03),
 *  and `@FeignClient(name = "orders", path = "/api")` lost the class-level path prefix.
 *  AST-only: named arguments are identifier + string/array nodes; no source-text scan. */
interface JavaAnnotation {
  name: string
  literals: string[]
  /** Named arguments by key: string-literal values when present, else the raw value text
   *  (an enum constant like `RequestMethod.POST`, an identifier, an array initializer's
   *  first non-literal value). */
  args: Record<string, string[]>
  /** POSITIONAL arguments: a direct `string_literal` or `element_value_array_initializer`
   *  child of the argument list (NOT inside an `element_value_pair`). An annotation with a
   *  positional argument has an EMPTY `args` in the grammar; `literals` cannot stand in for
   *  it because it scans EVERY string literal in the annotation — including non-path named
   *  arguments. Measured JAVA-W5-X-17: `@GetMapping(produces = "application/json")` read
   *  `application/json` as the ROUTE and emitted `GET /application/json`. */
  positional: string[]
}

function javaAnnotations(decl: TSNode): JavaAnnotation[] {
  const out: JavaAnnotation[] = []
  for (const m of childNodes(decl)) {
    if (m.type !== "modifiers") continue
    for (const a of childNodes(m)) {
      if (a.type !== "annotation" && a.type !== "marker_annotation") continue
      const txt = String(a.text ?? "").replace(/^@/, "")
      let i = 0
      // A fully-qualified annotation `@javax.annotation.Generated(...)` / `@org.x.Y`
      // names its SIMPLE name in the last dotted segment; the old scan stopped at the
      // first `.` and produced `javax` (JAVA-W4-X-01b: the generated-code marker check
      // on `@javax.annotation.Generated` never matched).
      const parenAt = txt.indexOf("(")
      const head = parenAt >= 0 ? txt.slice(0, parenAt) : txt
      while (i < head.length) {
        const c = head.charCodeAt(i)
        const ok = (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95 || c === 36 || c === 46
        if (!ok) break
        i++
      }
      const simpleName = head.slice(0, i).split(".").pop() ?? ""
      const args: Record<string, string[]> = {}
      const positional: string[] = []
      // Named arguments: `identifier = value` pairs inside the annotation's argument list.
      // The value is the pair's LAST named child: tree-sitter node wrappers are not
      // reference-stable, so `c !== keyNode` cannot identify the value node.
      for (const list of childNodes(a)) {
        if (list.type !== "annotation_argument_list") continue
        for (const pair of childNodes(list)) {
          if (pair.type === "element_value_pair") {
            const pk = childNodes(pair)
            const keyNode = pk[0]
            if (!keyNode) continue
            const key = String(keyNode.text ?? "").split(".").pop() ?? ""
            if (!key) continue
            const valueNode = pk.length > 1 ? pk[pk.length - 1] : null
            // String values first (`value = "/api"`), else the raw value text — an enum
            // constant is not a string literal and `stringLiterals` returns [] for it.
            // JAVA-W5-X-08/X-14 (2026-12-31): an ARRAY value (`method = {RequestMethod.GET,
            // RequestMethod.POST}`) is ONE `element_value_array_initializer` node; the old code
            // stored its WHOLE text as a single array entry, so `verbOf` saw one malformed string
            // and only the first verb survived. Flatten the initializer's own children instead.
            const arrChildren = valueNode && valueNode.type === "element_value_array_initializer"
              ? childNodes(valueNode).filter((c) => c.type !== "}" && c.type !== "{")
              : null
            if (arrChildren !== null) {
              const elems: string[] = []
              for (const el of arrChildren) {
                const lits = stringLiterals(el)
                if (lits.length > 0) { elems.push(...lits); continue }
                const t = String(el.text ?? "").trim()
                if (t.length > 0) elems.push(t)
              }
              if (elems.length > 0) { args[key] = elems; continue }
            }
            const vals = valueNode ? stringLiterals(valueNode) : stringLiterals(pair)
            if (vals.length > 0) { args[key] = vals; continue }
            if (valueNode) args[key] = [String(valueNode.text ?? "").trim()]
            continue
          }
          // POSITIONAL argument: `@GetMapping("/x")`, `@GetMapping({"/a","/b"})`.
          if (pair.type === "element_value_array_initializer") {
            for (const el of childNodes(pair)) {
              if (el.type === "}" || el.type === "{") continue
              const lits = stringLiterals(el)
              if (lits.length > 0) positional.push(...lits)
            }
          } else if (pair.type === "string_literal" || pair.type === "text_block") {
            const lits = stringLiterals(pair)
            if (lits.length > 0) positional.push(...lits)
          }
        }
      }
      // Kotlin's grammar spells an annotation's arguments as `constructor_invocation` →
      // `value_arguments` (no `annotation_argument_list` node), so the loop above collected
      // nothing there. For those annotations the annotation's own string literals ARE its
      // positional arguments (a named argument's literal also lands here, but the JVM
      // route arms read `args` first and only fall back to `positional`).
      const lits = stringLiterals(a)
      if (positional.length === 0 && Object.keys(args).length === 0) positional.push(...lits)
      out.push({ name: simpleName, literals: lits, args, positional })
    }
  }
  return out
}

/** MESSAGE CONTRACT (shared Java + Kotlin): a Kafka/Rabbit/JMS consumer annotation declares the
 *  topic it handles; a template `send("topic", ...)` requests it. Both sides share the topic as
 *  the contract key, which is what `pairBridgeFacts` joins on for `message-contract`. */
function extractMessageContracts(root: TSNode, filePath: string, lang: string, out: BridgeFact[]): void {
  const MESSAGE_DEF_ANN = new Set(["KafkaListener", "RabbitListener", "JmsListener", "StreamListener", "RocketMQMessageListener"])
  // The annotation ARGUMENT that names the topic/queue/destination, in priority order.
  // The old code read `literals[0]` regardless of which argument it belonged to, so
  // `@KafkaListener(groupId = "g", topics = "orders")` emitted the GROUP ID as a topic and
  // `@KafkaListener(id = "x", groupId = "g")` emitted `x` — false message contracts
  // (JAVA-W4-X-03).
  const TOPIC_ARGS: Record<string, readonly string[]> = {
    KafkaListener: ["topics", "topicPattern", "topicPartitions"],
    RabbitListener: ["queues", "queuesToDeclare", "value"],
    JmsListener: ["destination", "value"],
    StreamListener: ["value", "destination"],
    RocketMQMessageListener: ["topic", "value"],
  }
  walk(root, (node) => {
    const t = String(node.type ?? "")
    if (t !== "method_declaration" && t !== "function_declaration") return
    const anns = javaAnnotations(node)
    for (const a of anns) {
      if (!MESSAGE_DEF_ANN.has(a.name)) continue
      const namedKeys = Object.keys(a.args)
      let topics: string[] = []
      if (namedKeys.length > 0) {
        // Named-argument form: only the topic-bearing argument names a topic. An
        // annotation with no topic-bearing argument (`@KafkaListener(groupId = "g")`)
        // names no topic and emits nothing.
        for (const key of TOPIC_ARGS[a.name] ?? []) {
          if (a.args[key] && a.args[key]!.length > 0) { topics = a.args[key]!.slice(); break }
        }
      } else if (a.positional.length > 0) {
        // Positional form: `@KafkaListener("orders")` (Kotlin: the value_arguments form
        // lands in `positional` via the literals fallback). Named non-topic arguments
        // (`@KafkaListener(groupId = "g")` with no positional topic) reach neither arm.
        topics = a.positional.slice()
      }
      if (topics.length === 0) continue
      // handler name: the declaration's identifier child (Java) or after `fun` (Kotlin)
      let handler = "(anonymous)"
      const idNode = childNodes(node).find((c) => c.type === "identifier")
      if (idNode) handler = String(idNode.text ?? "")
      else {
        const txt = String(node.text ?? "")
        const m = /\bfun\s+([A-Za-z_]\w*)/.exec(txt)
        if (m) handler = m[1]!
      }
      for (const topic of topics) {
        // A placeholder (`${topic.name}` / `#{...}`) is not a literal topic: no fact.
        if (!topic || topic.startsWith("$") || topic.startsWith("#") || topic.startsWith("{")) continue
        out.push({
          mechanism: "message-contract",
          role: "defines",
          evidenceKind: "ast",
          certainty: "declared",
          from: { kind: "symbol", name: handler, file: filePath, line: (node.startPosition?.row ?? 0) + 1 },
          to: { kind: "external", name: topic, file: filePath },
          contractKey: topic,
          witness: `${lang} @${a.name} topic ${JSON.stringify(topic)} on ${handler}`,
          line: (node.startPosition?.row ?? 0) + 1,
          sourceLanguage: lang,
        })
      }
    }
  })
  walk(root, (node) => {
    if (node.type !== "method_invocation" && node.type !== "call_expression") return
    const nm = node.childForFieldName("name") ?? childNodes(node).find((c) => c.type === "identifier")
    const mnameRaw = String(nm?.text ?? "")
    // Kotlin call_expression: the callee is a navigation_expression whose text ends `.send`
    // (no direct identifier child), so read the callee text too.
    const calleeText = String(childNodes(node)[0]?.text ?? "")
    let mname = mnameRaw
    if (!mname) {
      for (const cand of ["send", "convertAndSend", "publish", "produce"]) {
        if (calleeText.endsWith("." + cand)) { mname = cand; break }
      }
    }
    if (mname !== "send" && mname !== "convertAndSend" && mname !== "publish" && mname !== "produce") return
    // args: Java `argument_list` (direct child) or Kotlin `value_arguments` (nested in call_suffix)
    let args = node.childForFieldName("arguments") ?? childNodes(node).find((c) => c.type === "argument_list" || c.type === "value_arguments")
    if (!args) {
      // walk this call's own subtree for the Kotlin call_suffix -> value_arguments
      let found: TSNode | null = null
      walk(node, (n) => { if (!found && n.type === "value_arguments") found = n })
      args = found
    }
    if (!args) return
    const lits = stringLiterals(args)
    if (lits.length === 0) return
    const topic = lits[0]!
    // JAVA-W4-X-06b (2026-12-29): a URL literal is an HTTP request, not a message topic —
    // `java.net.http.HttpClient.send(URI.create("http://…/api/orders/5"))` and
    // `HttpUrl.parse("http://…")` reached this `.send(literal)` arm and emitted a
    // message-contract fact for the URL beside the correct http-contract fact. The scheme
    // is a property of the literal, not a guess: skip it here (the HTTP-client arm owns it).
    if (!topic || topic.startsWith("/") || topic.startsWith("http://") || topic.startsWith("https://") || topic.startsWith("ws://") || topic.startsWith("wss://")) return
    out.push({
      mechanism: "message-contract",
      role: "requests",
      evidenceKind: "ast",
      certainty: "declared",
      from: { kind: "symbol", name: enclosingFunctionName(node) ?? "(module)", file: filePath, line: (node.startPosition?.row ?? 0) + 1 },
      to: { kind: "external", name: topic, file: filePath },
      contractKey: topic,
      witness: `${lang} ${mname}(${JSON.stringify(topic)})`,
      line: (node.startPosition?.row ?? 0) + 1,
      sourceLanguage: lang,
    })
  })
}

/** Enclosing declaration name + its FQN for a Java node (walking up). */
function javaEnclosingTypeFqn(node: TSNode): { name: string; fqn: string } | null {
  const names: string[] = []
  let p: TSNode = node?.parent ?? null
  while (p) {
    const t = String(p.type ?? "")
    if (t === "class_declaration" || t === "interface_declaration" || t === "enum_declaration" ||
        t === "record_declaration" || t === "annotation_type_declaration") {
      const n = childNodes(p).find((c) => c.type === "identifier")
      if (n) names.unshift(String(n.text ?? ""))
    }
    if (t === "program") {
      const pkg = childNodes(p).find((c) => c.type === "package_declaration")
      if (pkg) {
        const id = childNodes(pkg).find((c) => c.type === "scoped_identifier" || c.type === "identifier")
        if (id) names.unshift(String(id.text ?? ""))
      }
      break
    }
    p = p.parent
  }
  if (names.length === 0) return null
  const leaf = names[names.length - 1]!
  return { name: leaf, fqn: names.join(".") }
}

/** JNI mangling (JNI spec): `_` -> `_1`, `$` -> `_00024`, `.` -> `_`; overloads add `__sig`. */
function javaJniMangle(text: string): string {
  let out = ""
  for (const ch of text) {
    if (ch === "_") out += "_1"
    else if (ch === "$") out += "_00024"
    else if (ch === ".") out += "_"
    else out += ch
  }
  return out
}

function javaJniExportName(fqn: string, method: string): string {
  return "Java_" + javaJniMangle(fqn) + "_" + javaJniMangle(method)
}

function joinRoute(prefix: string, path: string): string {
  if (!prefix) return path
  if (!path) return prefix
  if (path.startsWith("/")) return prefix.replace(/\/+$/, "") + path
  return prefix.replace(/\/+$/, "") + "/" + path
}

/** One Java file's bridge facts: composed routes, JNI, HTTP-client requests. */
function extractJavaFacts(root: TSNode, filePath: string, out: BridgeFact[]): void {
  const PREFIX_MAPPING: Record<string, string> = {
    GetMapping: "GET", PostMapping: "POST", PutMapping: "PUT", PatchMapping: "PATCH", DeleteMapping: "DELETE",
  }
  // Spring 6 `@GetExchange` / `@PostExchange` — the HTTP-interface declaration forms.
  const HTTP_EXCHANGE_METHODS: Record<string, string> = {
    GetExchange: "GET", PostExchange: "POST", PutExchange: "PUT", PatchExchange: "PATCH", DeleteExchange: "DELETE",
  }
  // JAX-RS verb annotations; @Path alone is a subresource locator, not a route.
  const JAXRS_VERBS: Record<string, string> = {
    GET: "GET", POST: "POST", PUT: "PUT", DELETE: "DELETE", PATCH: "PATCH", HEAD: "HEAD", OPTIONS: "OPTIONS",
  }
  walk(root, (node) => {
    const t = String(node.type ?? "")
    if (t === "class_declaration" || t === "interface_declaration" || t === "enum_declaration" || t === "record_declaration" || t === "annotation_type_declaration") {
      const classAnns = javaAnnotations(node)
      // JAVA-W5-X-18: a class-level mapping may be an ARRAY (`@RequestMapping({"/api","/v2"})`),
      // and Spring mounts every method mapping under EACH prefix — the old single-string
      // prefix kept only the first and dropped `/v2/x`. Kept as a LIST; method paths are
      // composed against every prefix (cartesian product).
      let springPrefixes: string[] = [""]
      let jaxrsPrefixes: string[] = [""]
      let feignPrefix = ""
      for (const a of classAnns) {
        // `@RequestMapping(value = "/api")` / `@RequestMapping("/api")` — the value is the
        // route prefix; the alternative `path = "/api"` spelling is read too.
        if (a.name === "RequestMapping") {
          // JAVA-W5-X-17: `positional` (not `literals`) — a named non-path argument
          // (`produces = "application/json"`) must never be read as a route path.
          const vs = a.args["value"] ?? a.args["path"] ?? a.positional
          if (vs.length > 0) springPrefixes = vs
        }
        if (a.name === "Path") {
          const vs = a.args["value"] ?? a.positional
          if (vs.length > 0) jaxrsPrefixes = vs
        }
        // JAVA-W4-X-04: a `@FeignClient(name = "orders", path = "/api")` declares the
        // class-level URL prefix; the method annotation carries only the suffix. The
        // old code read `literals[0]` as the prefix and LOST `path = "/api"`, so
        // `@FeignClient(name = "orders", path = "/api")` + `@GetMapping("/orders/{id}")`
        // emitted `GET /orders/{}` — a request for a route that does not exist on the
        // server (`/api/orders/{}`). Read the `path` argument (Spring Cloud OpenFeign's
        // documented prefix) for the client classes.
        //
        // JAVA-W5-X-16 (2026-12-31): `value` is NOT a prefix on `@FeignClient` — it is the
        // alias for `name` (the service name), so `@FeignClient(value = "orders")` set
        // feignPrefix = "orders", composed `orders/orders/{id}` without a leading slash and
        // `normalizeBridgeRoutePath` refused it — the whole route was LOST (measured: probe
        // r5-feign-value-probe). `@FeignClient("orders")` positional already worked because
        // positional args are not in `args`. A prefix is only accepted when it is URL/path
        // shaped (`/…` or `http(s)://…`); `@HttpExchange`'s `value`/`url` IS the path
        // (Spring 6 aliases `value` to `url`), so it is still read there.
        if (a.name === "FeignClient" || a.name === "HttpExchange") {
          const cands = a.name === "FeignClient"
            ? [a.args["path"]?.[0], a.args["url"]?.[0]]
            : [a.args["url"]?.[0], a.args["value"]?.[0], a.args["path"]?.[0]]
          const p = cands.find((x): x is string => typeof x === "string" && (x.startsWith("/") || x.startsWith("http://") || x.startsWith("https://")))
          if (p) feignPrefix = p
        }
      }
      // method declarations directly under this type's body (walk again for nested methods)
      const body = childNodes(node).find((c) => c.type === "class_body" || c.type === "interface_body" || c.type === "enum_body" || c.type === "record_body" || c.type === "annotation_type_body")
      if (!body) return
      for (const m of childNodes(body)) {
        if (m.type !== "method_declaration" && m.type !== "constructor_declaration") continue
        const nameNode = childNodes(m).find((c) => c.type === "identifier")
        const handler = nameNode ? String(nameNode.text ?? "") : ""
        const mAnns = javaAnnotations(m)
        // Spring: @GetMapping/@PostMapping/... or @RequestMapping(method=...)
        // JAVA-W5-X-08/X-14 (2026-12-31): an annotation value may be an ARRAY
        // (`@GetMapping({"/a","/b"})`, `@RequestMapping(value={"/a","/b"}, method={GET,POST})`)
        // and every literal/verb it lists is a real route; the old code read only the first
        // (`literals[0]`, `args.method[0]`). And `@HttpExchange(method = HttpMethod.POST)`
        // carried its VERB as an enum argument the old code ignored (it defaulted to GET) —
        // the same wrong-verb defect JAVA-W4-X-05 fixed for @RequestMapping.
        const httpVerbs = new Set(["GET", "POST", "PUT", "DELETE", "PATCH", "HEAD", "OPTIONS"])
        const verbOf = (v: string): string | null => {
          const s = String(v ?? "").trim()
          if (s.length === 0) return null
          const leaf = s.slice(s.lastIndexOf(".") + 1).toUpperCase()
          return httpVerbs.has(leaf) ? leaf : null
        }
        let methods: string[] = []
        let paths: string[] = []
        let isJaxRs = false
        for (const a of mAnns) {
          if (a.name === "RequestMapping") {
            const mps = a.args["value"] ?? a.args["path"] ?? a.positional
            if (mps.length > 0) {
              paths = mps
              const vs = (a.args["method"] ?? []).map(verbOf).filter((v): v is string => v !== null)
              methods = vs.length > 0 ? [...new Set(vs)] : ["GET"]
              break
            }
          }
          if (a.name in PREFIX_MAPPING) {
            const lits = a.args["value"] ?? a.args["path"] ?? a.positional
            if (lits.length > 0) {
              methods = [PREFIX_MAPPING[a.name]!]
              paths = lits
              break
            }
          }
          if (a.name in HTTP_EXCHANGE_METHODS) {
            // `@GetExchange(url = "/x")` / `@GetExchange("/x")` / `value =` — `url` is an
            // explicit alias on the exchange annotations (probe r5-ann-edge-probe).
            const lits = a.args["url"] ?? a.args["value"] ?? a.args["path"] ?? a.positional
            if (lits.length > 0) {
              methods = [HTTP_EXCHANGE_METHODS[a.name]!]
              paths = lits
              break
            }
          }
          if (a.name === "HttpExchange") {
            const eps = a.args["url"] ?? a.args["value"] ?? a.positional
            if (eps.length > 0) {
              const vs = (a.args["method"] ?? []).map(verbOf).filter((v): v is string => v !== null)
              methods = vs.length > 0 ? [...new Set(vs)] : ["GET"]
              paths = eps
            }
          }
        }
        if (paths.length === 0) {
          // JAX-RS: a verb annotation + optional method @Path
          for (const a of mAnns) {
            if (a.name in JAXRS_VERBS) { methods = [JAXRS_VERBS[a.name]!]; isJaxRs = true; break }
          }
          if (methods.length > 0) {
            let mps: string[] = []
            for (const a of mAnns) {
              if (a.name === "Path") { const v = a.args["value"]; mps = v ?? a.positional; if (mps.length > 0) break }
            }
            paths = mps.length > 0 ? mps : [""]
          }
        }
        // JAVA-W5-X-18: every method route is mounted under EVERY class-level prefix
        // (cartesian product). JAX-RS composes its own `@Path` prefix; a Spring route
        // composes the `@RequestMapping` prefixes (and a Feign/HttpExchange client its own
        // `path`/`url`). `isClient` prefixes only the client interfaces.
        const isClient = classAnns.some((a) => a.name === "FeignClient" || a.name === "HttpExchange")
        for (const path of paths) for (const method of methods) for (const classPrefix of isJaxRs ? jaxrsPrefixes : springPrefixes) {
          {
          let fullPath = path
          if (classPrefix) fullPath = joinRoute(classPrefix, path)
          if (isClient && feignPrefix) fullPath = joinRoute(feignPrefix, path)
          const norm = normalizeBridgeRoutePath(fullPath)
          if (norm) {
            // JAVA-W3-X-005: a `@FeignClient` (or `@HttpExchange`) interface is an HTTP
            // CLIENT, not a server route. Emitting it as `defines` made it pair with a
            // browser `fetch` of the same path as if the Feign interface served the
            // route — a client↔client link with the wrong direction. The contract says
            // the ISSUING side is `requests` (caller → method + path): a Feign method
            // issues the request.
            if (isClient) {
              out.push({
                mechanism: "http-contract",
                role: "requests",
                evidenceKind: "ast",
                certainty: "declared",
                from: { kind: "symbol", name: handler || "(anonymous)", file: filePath, line: (m.startPosition?.row ?? 0) + 1 },
                to: { kind: "route", name: norm, method, file: filePath, line: (m.startPosition?.row ?? 0) + 1 },
                contractKey: routeContractKey(method, norm) ?? undefined,
                witness: `java FeignClient ${JSON.stringify(path)}`,
                line: (m.startPosition?.row ?? 0) + 1,
                sourceLanguage: "java",
              })
            } else {
              out.push({
                mechanism: "http-contract",
                role: "defines",
                evidenceKind: "ast",
                certainty: "declared",
                from: { kind: "route", name: norm, method, file: filePath, line: (m.startPosition?.row ?? 0) + 1 },
                to: { kind: "symbol", name: handler || "(anonymous)", file: filePath, line: (m.startPosition?.row ?? 0) + 1 },
                contractKey: routeContractKey(method, norm) ?? undefined,
                witness: `java ${isJaxRs ? "@Path" : "Mapping"} ${JSON.stringify(path)}`,
                line: (m.startPosition?.row ?? 0) + 1,
                sourceLanguage: "java",
              })
            }
          }
          }
        }
      }
    }
  })
  // JNI: a `native` method declaration is a Java-side FFI declaration; its contract key is
  // the ABI export name the C side must define (`Java_pkg_Class_method`).
  walk(root, (node) => {
    if (node.type !== "method_declaration") return
    const mods = childNodes(node).find((c) => c.type === "modifiers")
    if (!mods) return
    const mt = String(mods.text ?? "")
    let hasNative = false
    for (const tok of mt.split(/\s+/)) if (tok === "native") hasNative = true
    if (!hasNative) return
    const nameNode = childNodes(node).find((c) => c.type === "identifier")
    const mname = nameNode ? String(nameNode.text ?? "") : ""
    if (!mname) return
    const owner = javaEnclosingTypeFqn(node)
    if (!owner) return
    const key = javaJniExportName(owner.fqn, mname)
    out.push({
      mechanism: "ffi",
      role: "binds",
      evidenceKind: "ast",
      certainty: "declared",
      from: { kind: "symbol", name: mname, file: filePath, line: (node.startPosition?.row ?? 0) + 1 },
      to: { kind: "external", name: key, file: filePath },
      contractKey: key,
      witness: `java native ${owner.fqn}.${mname} -> JNI ${key}`,
      line: (node.startPosition?.row ?? 0) + 1,
      sourceLanguage: "java",
    })
  })
  // JNA: a `com.sun.jna` interface (`interface LibC extends Library`) binds each declared
  // Java method to the C symbol of the SAME NAME — JNA's default FunctionMapper maps a
  // method name to the function name (the `Native.load("c", LibC.class)` call only names
  // the library). The ABI contract IS the bare method name here, unlike JNI's mangled
  // `Java_…` export, so the contract key is the method name and the C definition of that
  // name pairs through the `ffi` group (JAVA-W4-X-02: the new plane had NO JNA arm at
  // all; the legacy FFI table also only matched a `native`/`loadLibrary` marker, so a
  // JNA interface was invisible in both planes).
  {
    let isJnaFile = false
    walk(root, (n) => {
      if (isJnaFile) return
      if (n.type === "import_declaration" && String(n.text ?? "").includes("com.sun.jna")) isJnaFile = true
      if (n.type === "class_declaration" || n.type === "interface_declaration") {
        if (String(n.text ?? "").includes("com.sun.jna")) isJnaFile = true
      }
    })
    if (isJnaFile) {
      walk(root, (n) => {
        if (n.type !== "interface_declaration") return
        const extendsNode = childNodes(n).find((c) => c.type === "extends_interfaces")
        const extendsText = String(extendsNode?.text ?? "")
        // A JNA interface extends Library / NativeLibrary / StdCallLibrary (the base
        // interface of every mapped native library). A plain interface (e.g. a Feign
        // client) is not one — the OLD file-wide `hasLoad` check let any interface in a
        // file containing one Native.load emit JNA facts (measured: a FeignClient
        // interface's `fetchOrder` became `ffi/binds fetchOrder`).
        const extendsJna = /(?:^|\s|\b)(?:Library|NativeLibrary|StdCallLibrary|StdCallLibrary\.|FunctionMapper)\b/.test(extendsText)
        const body = childNodes(n).find((c) => c.type === "interface_body")
        if (!body) return
        const ifaceName = String(childNodes(n).find((c) => c.type === "identifier")?.text ?? "")
        if (!extendsJna) {
          // Alternative: the interface BODY itself binds a JNA library via
          // `INSTANCE = Native.load("c", ThisInterface.class)` (a typed constant with
          // no `extends Library`). Require the class literal to name THIS interface.
          let selfLoad = false
          walk(body, (x) => {
            if (selfLoad || x.type !== "method_invocation") return
            const t = String(x.text ?? "")
            if (!t.includes("Native.load") && !t.includes("NativeLibrary.getInstance") && !t.includes("Native.loadLibrary")) return
            if (ifaceName && t.includes(ifaceName + ".class")) selfLoad = true
          })
          if (!selfLoad) return
        }
        for (const m of childNodes(body)) {
          if (m.type !== "method_declaration") continue
          // A `Native.load(...)` declaration is the binder, not a C symbol.
          const mtext = String(m.text ?? "")
          if (mtext.includes("Native.load") || mtext.includes("NativeLibrary")) continue
          const mname = String(childNodes(m).find((c) => c.type === "identifier")?.text ?? "")
          if (!mname) continue
          const owner = javaEnclosingTypeFqn(m)
          const iface = owner?.fqn ?? ifaceName
          out.push({
            mechanism: "ffi",
            role: "binds",
            evidenceKind: "ast",
            certainty: "declared",
            from: { kind: "symbol", name: mname, file: filePath, line: (m.startPosition?.row ?? 0) + 1 },
            to: { kind: "external", name: mname, file: filePath },
            contractKey: mname,
            witness: `java JNA interface ${iface} method ${mname} binds C symbol ${mname}`,
            line: (m.startPosition?.row ?? 0) + 1,
            sourceLanguage: "java",
          })
        }
      })
    }
  }
  // Java HTTP clients: RestTemplate / WebClient / OkHttpClient / HttpClient calls with a path literal.
  const HTTP_METHODS: Record<string, string> = {
    getForObject: "GET", getForEntity: "GET", postForObject: "POST", postForEntity: "POST",
    put: "PUT", delete: "DELETE", exchange: "GET", get: "GET", post: "POST", target: "GET",
    uri: "GET", send: "GET",
  }
  // Flutter platform channel on Android (Dart ↔ Java): `new MethodChannel(messenger, "name")`
  // + `channel.setMethodCallHandler(...)`. The channel name is a string literal in the
  // construction; the handled method names are string literals compared against `call.method`
  // (`.equals("x")`) or switch labels on `call.method`. AST-only — no source text scan.
  const channelByVar = new Map<string, string>()
  walk(root, (node) => {
    if (node.type === "assignment_expression") {
      const left = node.childForFieldName("left") ?? childNodes(node)[0]
      const right = node.childForFieldName("right") ?? childNodes(node)[1]
      if (left && right && String(right.text ?? "").includes("new MethodChannel(")) {
        const lits = stringLiterals(right)
        // constructor args: (messenger, "name") — the name is the LAST string literal.
        if (lits.length > 0) channelByVar.set(String(left.text ?? "").trim(), lits[lits.length - 1]!)
      }
    }
    if (node.type === "variable_declarator") {
      const nm = node.childForFieldName("name") ?? childNodes(node).find((c) => c.type === "identifier")
      const value = node.childForFieldName("value")
      if (nm && value && String(value.text ?? "").includes("new MethodChannel(")) {
        const lits = stringLiterals(value)
        if (lits.length > 0) channelByVar.set(String(nm.text ?? ""), lits[lits.length - 1]!)
      }
    }
  })
  walk(root, (node) => {
    if (node.type !== "method_invocation") return
    const nm = node.childForFieldName("name") ?? childNodes(node).find((c) => c.type === "identifier")
    if (String(nm?.text ?? "") !== "setMethodCallHandler") return
    const obj = node.childForFieldName("object")
    const objText = String(obj?.text ?? "")
    let channel: string | undefined
    // inline `new MethodChannel(..., "x").setMethodCallHandler(...)`
    if (objText.includes("new MethodChannel(")) {
      const lits = stringLiterals(obj!)
      if (lits.length > 0) channel = lits[lits.length - 1]
    }
    if (!channel) {
      for (const [v, ch] of channelByVar) if (objText === v || objText.endsWith("." + v)) channel = ch
    }
    if (!channel) return
    const handler = enclosingFunctionName(node) ?? "(module)"
    const methods: string[] = []
    walk(node, (n) => {
      if (n.type === "switch_block_statement_group") {
        for (const c of childNodes(n)) {
          if (c.type !== "switch_label") continue
          for (const l of stringLiterals(c)) if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(l)) methods.push(l)
        }
      }
      if (n.type === "method_invocation") {
        const mnm = childNodes(n).find((c) => c.type === "identifier" && String(c.text ?? "") === "equals")
        const mobj = n.childForFieldName("object")
        const arg = childNodes(n).find((c) => c.type === "argument_list")
        if (mnm && mobj && String(mobj.text ?? "").endsWith(".method") && arg) {
          for (const l of stringLiterals(arg)) if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(l)) methods.push(l)
        }
      }
      if (n.type === "switch_label") {
        for (const l of stringLiterals(n)) if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(l)) methods.push(l)
      }
    })
    const seenM = new Set<string>()
    for (const method of methods) {
      if (seenM.has(method)) continue
      seenM.add(method)
      out.push({
        mechanism: "platform-channel",
        role: "defines",
        evidenceKind: "ast",
        certainty: "declared",
        from: { kind: "symbol", name: handler, file: filePath, line: (node.startPosition?.row ?? 0) + 1 },
        to: { kind: "external", name: channel, file: filePath },
        contractKey: `${channel}|${method}`,
        witness: `java setMethodCallHandler on ${JSON.stringify(channel)} handling ${JSON.stringify(method)}`,
        line: (node.startPosition?.row ?? 0) + 1,
        sourceLanguage: "java",
        targetLanguage: "dart",
      })
    }
  })
  walk(root, (node) => {
    if (node.type !== "method_invocation") return
    const nameNode = node.childForFieldName("name") ?? childNodes(node).find((c) => c.type === "identifier")
    const mname = nameNode ? String(nameNode.text ?? "") : ""
    if (!(mname in HTTP_METHODS)) return
    const obj = node.childForFieldName("object")
    const objText = String(obj?.text ?? "")
    const isClient = objText.includes("RestTemplate") || objText.includes("WebClient") || objText.includes("OkHttpClient") ||
      objText.includes("HttpClient") || objText.includes("restTemplate") || objText.includes("webClient") ||
      objText.includes("okHttp") || objText.includes("client")
    if (!isClient) return
    const args = node.childForFieldName("arguments") ?? childNodes(node).find((c) => c.type === "argument_list")
    if (!args) return
    const lits = stringLiterals(args)
    for (const lit of lits) {
      // JAVA-W4-X-06: a client URL may be absolute (`http://host:8080/api/x`) — the
      // path is the contract, the host is not (normalizeBridgeRoutePath strips it).
      // The old guard `lit.startsWith("/")` dropped every absolute-URL client call, so
      // RestTemplate.getForObject("http://localhost:8080/api/x") was invisible while
      // the relative spelling linked.
      const path = normalizeBridgeRoutePath(lit)
      if (!path) continue
      const method = HTTP_METHODS[mname]!
      out.push({
        mechanism: "http-contract",
        role: "requests",
        evidenceKind: "ast",
        certainty: "declared",
        from: { kind: "symbol", name: enclosingFunctionName(node) ?? "(module)", file: filePath, line: (node.startPosition?.row ?? 0) + 1 },
        to: { kind: "route", name: path, method, file: filePath },
        contractKey: routeContractKey(method, path) ?? undefined,
        witness: `java client ${mname}(${JSON.stringify(lit)})`,
        line: (node.startPosition?.row ?? 0) + 1,
        sourceLanguage: "java",
      })
      break
    }
  })
  // JAVA-W4-X-07: Java HTTP clients whose URL is not an argument of the method call:
  //   · `Request.Builder().url("http://…/api/x")`, `HttpUrl.parse("http://…/api/x")`,
  //     `URI.create("http://…/api/x")`, `new URL("http://…/api/x")`, JAX-RS
  //     `client.target("http://…/api/x")` — the literal is a URL argument of a call
  //     whose callee names the client/URL type.
  //   · `java.net.http.HttpRequest`/`URI.create(...)` inside a `send(…)`.
  // The literal must be a URL/path; the witness names the callee.
  walk(root, (node) => {
    if (node.type !== "method_invocation") return
    const nameNode = node.childForFieldName("name") ?? childNodes(node).find((c) => c.type === "identifier")
    const mname = nameNode ? String(nameNode.text ?? "") : ""
    const idRelevant = mname === "url" || mname === "parse" || mname === "create" || mname === "target" || mname === "newBuilder" || mname === "uri"
    if (!idRelevant) return
    const args = node.childForFieldName("arguments") ?? childNodes(node).find((c) => c.type === "argument_list")
    if (!args) return
    for (const lit of stringLiterals(args)) {
      if (!lit.startsWith("http://") && !lit.startsWith("https://")) continue
      const path = normalizeBridgeRoutePath(lit)
      if (!path) continue
      const objText = String(node.childForFieldName("object")?.text ?? "")
      const isClient = /Request|HttpUrl|URI|URL|target|request|webClient|client/i.test(`${objText} ${String(node.text ?? "").slice(0, 40)}`)
      if (!isClient) continue
      const method = mname === "target" ? "GET" : "GET"
      out.push({
        mechanism: "http-contract",
        role: "requests",
        evidenceKind: "ast",
        certainty: "declared",
        from: { kind: "symbol", name: enclosingFunctionName(node) ?? "(module)", file: filePath, line: (node.startPosition?.row ?? 0) + 1 },
        to: { kind: "route", name: path, method, file: filePath },
        contractKey: routeContractKey(method, path) ?? undefined,
        witness: `java url ${mname}(${JSON.stringify(lit)})`,
        line: (node.startPosition?.row ?? 0) + 1,
        sourceLanguage: "java",
      })
      break
    }
  })
  // JAVA-W4-X-08: Java subprocess. `new ProcessBuilder("python3", "scripts/tool.py").start()`
  // and `Runtime.getRuntime().exec("python3 scripts/tool.py")` are the Java process
  // spawns; the legacy relationship plane only saw `exec` (not `start`) so
  // ProcessBuilder was invisible and Runtime.exec was attributed to the wrong symbol.
  // The script literal is the argument that looks like a script path; the caller is the
  // enclosing method.
  walk(root, (node) => {
    if (node.type !== "method_invocation") return
    const nameNode = node.childForFieldName("name") ?? childNodes(node).find((c) => c.type === "identifier")
    const mname = nameNode ? String(nameNode.text ?? "") : ""
    if (mname !== "start" && mname !== "exec") return
    const objText = String(node.childForFieldName("object")?.text ?? "")
    const spawnText = `${objText} ${String(node.text ?? "").slice(0, 120)}`
    const isProcess = mname === "start"
      ? /ProcessBuilder|Process/.test(spawnText)
      : /Runtime|ProcessBuilder|exec/.test(spawnText)
    if (!isProcess) return
    // The command literal lives in the receiver (ProcessBuilder constructor / Runtime.exec
    // argument), not the `start()` call's own (empty) argument list.
    const lits = stringLiterals(node)
    for (const lit of lits) {
      const path = normalizeBridgeRoutePath(lit)
      void path
      // A script token: contains a path separator or a known script extension. Read from
      // the literal itself; a bare program name ("python3") is not a target.
      const tokens = lit.trim().split(/\s+/)
      const target = tokens.find((t) => t.includes("/") || /\.(py|sh|bash|js|mjs|cjs|ts|rb|pl|go|rs|lua|php|ps1|bat|cmd|jar|groovy|scala)$/i.test(t)) ?? ""
      if (!target) continue
      const targetLang = /\.(py)$/i.test(target) ? "python" : /\.(sh|bash)$/i.test(target) ? "bash" : /\.(js|mjs|cjs)$/i.test(target) ? "javascript" : /\.ts$/i.test(target) ? "typescript" : /\.rb$/i.test(target) ? "ruby" : undefined
      out.push({
        mechanism: "subprocess",
        role: "spawns",
        evidenceKind: "ast",
        certainty: "declared",
        from: { kind: "symbol", name: enclosingFunctionName(node) ?? "(module)", file: filePath, line: (node.startPosition?.row ?? 0) + 1 },
        to: { kind: "file", name: target, file: target },
        witness: `java ${mname} process ${JSON.stringify(target)}`,
        line: (node.startPosition?.row ?? 0) + 1,
        sourceLanguage: "java",
        ...(targetLang ? { targetLanguage: targetLang } : {}),
      })
      break
    }
  })
  // JAVA-W4-X-01b: generated Java from the `@javax.annotation.Generated` / `@Generated`
  // annotation, which is how protoc-gen-grpc-java (and many generators) mark the artifact:
  //   @javax.annotation.Generated(value = "by gRPC proto compiler (version 1.57.2)",
  //                               comments = "Source: processMediator.proto")
  // The `.proto` path is an AST string literal in `comments` — the same evidence a
  // leading `// source:` banner gives, and the generated-code plane's marker. Without
  // this, a `*Grpc.java` file has NO generated-code edge to its `.proto` (measured on
  // IntelliJ's generated ProcessManagerGrpc.java: generated-code facts = 0).
  {
    walk(root, (n) => {
      if (n.type !== "class_declaration" && n.type !== "interface_declaration" && n.type !== "enum_declaration" && n.type !== "record_declaration") return
      for (const a of javaAnnotations(n)) {
        if (a.name !== "Generated" && a.name !== "GeneratedValue") continue
        const comments = a.args["comments"]?.[0] ?? a.args["value"]?.[0] ?? ""
        // The source marker: `Source: <path>.proto` (also accept `generated from <path>`).
        let marker = ""
        for (const prefix of ["Source: ", "source: ", "generated from ", "Generated from "]) {
          const at = comments.indexOf(prefix)
          if (at >= 0) { marker = comments.slice(at + prefix.length).trim(); break }
        }
        if (!marker) continue
        const token = marker.split(/\s+/)[0] ?? ""
        if (!token.includes(".")) continue
        const targetLang = inferLanguageFromFile(token)
        out.push({
          mechanism: "generated-code",
          role: "generates",
          evidenceKind: "ast",
          certainty: "declared",
          from: { kind: "file", name: filePath, file: filePath, line: (n.startPosition?.row ?? 0) + 1 },
          to: { kind: "file", name: token, file: token },
          contractKey: `gen:${token}`,
          witness: `java @Generated annotation names source ${JSON.stringify(token)}`,
          line: (n.startPosition?.row ?? 0) + 1,
          sourceLanguage: "java",
          ...(targetLang ? { targetLanguage: targetLang } : {}),
        })
        break
      }
    })
  }
  // JAVA-W4-X-01: Java gRPC from the GENERATED stub's own literals. The wave-3 conclusion
  // ("joining a stub call to `Greeter.SayHello` is a name convention") was right for a
  // BARE hand-written stub call, but protoc-gen-grpc-java writes the wire route as TWO
  // EXPLICIT LITERALS in every generated `XxxGrpc.java`:
  //     public static final String SERVICE_NAME = "hello.v1.Greeter";
  //     .setFullMethodName(generateFullMethodName(SERVICE_NAME, "SayHello"));
  // The rpc name `"SayHello"` is a string literal in the AST and SERVICE_NAME is a field
  // declaration whose literal is in the same file — so the route
  // `/hello.v1.Greeter/SayHello` is an AST FACT, the same shape the protobuf extractor
  // emits (`http-contract` defines `POST /hello.v1.Greeter/SayHello`). The parse is
  // purely literal: no suffix-stripping, no lowerCamel→Pascal re-capitalisation.
  {
    // The generated `*Grpc.java` guard: the class is named `…Grpc` and declares
    // SERVICE_NAME (the generator's marker) — a hand-written class is not this shape.
    const base = filePath.slice(filePath.lastIndexOf("/") + 1)
    const isGrpcStub = base.endsWith("Grpc.java")
    if (isGrpcStub) {
      // SERVICE_NAME's string literal (generated gRPC stubs declare it as a field).
      let serviceName = ""
      walk(root, (n) => {
        if (serviceName || n.type !== "field_declaration") return
        const decl = childNodes(n).find((c) => c.type === "variable_declarator")
        if (!decl) return
        const nameNode = childNodes(decl).find((c) => c.type === "identifier")
        if (String(nameNode?.text ?? "") !== "SERVICE_NAME") return
        const lits = stringLiterals(decl)
        if (lits.length > 0) serviceName = lits[0]!
      })
      if (serviceName) {
        walk(root, (n) => {
          if (n.type !== "method_invocation") return
          const nm = n.childForFieldName("name") ?? childNodes(n).find((c) => c.type === "identifier")
          // The generator's helper that carries BOTH the service and rpc arguments:
          // `generateFullMethodName(SERVICE_NAME, "SayHello")`. The outer
          // `setFullMethodName(generateFullMethodName(...))` repeats the same text one
          // level up — matching only the inner helper keeps one fact per rpc.
          if (String(nm?.text ?? "") !== "generateFullMethodName") return
          // The rpc literal is a string argument of the call (not SERVICE_NAME).
          const lits = stringLiterals(n).filter((l) => l !== "" && l !== serviceName)
          // `generateFullMethodName(SERVICE_NAME, "SayHello")` — the non-service literal
          // is the rpc name. Require exactly one such literal in the call.
          const rpcLits = [...new Set(lits)]
          if (rpcLits.length !== 1) return
          const rpc = rpcLits[0]!
          if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(rpc)) return
          const route = "/" + serviceName + "/" + rpc
          out.push({
            mechanism: "http-contract",
            role: "defines",
            evidenceKind: "ast",
            certainty: "declared",
            from: { kind: "file", name: filePath, file: filePath, line: (n.startPosition?.row ?? 0) + 1 },
            to: { kind: "route", name: route, method: "POST", file: filePath, line: (n.startPosition?.row ?? 0) + 1 },
            contractKey: routeContractKey("POST", route) ?? undefined,
            witness: `java generated gRPC ${JSON.stringify(serviceName)}.${JSON.stringify(rpc)} -> ${route}`,
            line: (n.startPosition?.row ?? 0) + 1,
            sourceLanguage: "java",
          })
        })
      }
    }
  }
}

/** Go `mux.HandleFunc("/x", handler)` / `http.HandleFunc`. */
function extractGoRoutes(root: TSNode, filePath: string, out: BridgeFact[]): void {
  walk(root, (node) => {
    if (node.type !== "call_expression") return
    const kids = childNodes(node)
    const callee = String(kids[0]?.text ?? "")
    if (!/(HandleFunc|Handle|\.Get|\.Post|\.Put|\.Delete)$/.test(callee)) return
    const lits = stringLiterals(kids[kids.length - 1] ?? node)
    if (lits.length === 0) return
    const path = normalizeBridgeRoutePath(lits[0]!)
    if (!path) return
    const method = callee.endsWith(".Get") ? "GET" : callee.endsWith(".Post") ? "POST" : callee.endsWith(".Put") ? "PUT" : callee.endsWith(".Delete") ? "DELETE" : "GET"
    const handler = lits.length > 1 ? lits[1]! : ""
    out.push({
      mechanism: "http-contract",
      role: "defines",
      evidenceKind: "ast",
      certainty: "declared",
      from: { kind: "route", name: path, method, file: filePath, line: node.startPosition?.row + 1 },
      to: { kind: "symbol", name: handler || "(anonymous)", file: filePath, line: node.startPosition?.row + 1 },
      contractKey: routeContractKey(method, path) ?? undefined,
      witness: `go ${callee}(${JSON.stringify(lits[0])})`,
      line: node.startPosition?.row + 1,
      sourceLanguage: "go",
    })
  })
}

/** TypeScript/JavaScript NestJS-style decorator routes: `@Controller('prefix')` on a class and
 *  `@Get(':id')` / `@Post()` / ... on a method. The route path is the composed
 *  `prefix + methodPath`; the contract key is `METHOD path`. Parsed from AST nodes only. */
function extractTsDecoratorRoutes(root: TSNode, filePath: string, out: BridgeFact[]): void {
  const decMethods: Record<string, string> = {
    Get: "GET", Post: "POST", Put: "PUT", Patch: "PATCH", Delete: "DELETE", Options: "OPTIONS", Head: "HEAD", All: "ALL",
  }
  const decoratorParts = (node: TSNode): { name: string; literals: string[] } | null => {
    if (!node || node.type !== "decorator") return null
    const call = childNodes(node).find((c) => c.type === "call_expression")
    const target = call ? childNodes(call)[0] : childNodes(node)[0]
    if (!target) return null
    let name = ""
    if (target.type === "identifier") name = String(target.text ?? "")
    else if (target.type === "member_expression") {
      const parts = childNodes(target)
      name = String(parts[parts.length - 1]?.text ?? "")
    }
    if (!name) return null
    const args = call ? childNodes(call).find((c) => c.type === "arguments") : null
    return { name, literals: args ? stringLiterals(args) : [] }
  }
  const decoratorsOf = (classNode: TSNode, cls: TSNode): TSNode[] => {
    const direct = childNodes(classNode).filter((c) => c.type === "decorator")
    // In the TS grammar a decorated exported class keeps its decorator on the wrapping
    // export_statement (`export_statement decorator: (decorator) declaration: (class_declaration)`).
    const parent = cls.parent
    const onParent = parent && parent.type === "export_statement" ? childNodes(parent).filter((c) => c.type === "decorator") : []
    return [...direct, ...onParent]
  }
  walk(root, (node) => {
    if (node.type !== "class_declaration" && node.type !== "class") return
    const clsDecorators = decoratorsOf(node, node)
    if (clsDecorators.length === 0) return
    let prefix = ""
    for (const d of clsDecorators) {
      const info = decoratorParts(d)
      if (info && info.name === "Controller" && info.literals.length > 0) {
        prefix = info.literals[0]!
        break
      }
    }
    const body = node.childForFieldName?.("body") ?? childNodes(node).find((c) => c.type === "class_body")
    if (!body) return
    // In the TS grammar a method/field DECORATOR is a SIBLING of the member inside
    // `class_body`, not a child of `method_definition`. Attach a pending decorator to the
    // member that follows it.
    let pendingDecs: TSNode[] = []
    for (const member of childNodes(body)) {
      if (member.type === "decorator") { pendingDecs.push(member); continue }
      if (member.type !== "method_definition" && member.type !== "public_field_definition") { pendingDecs = []; continue }
      const nameNode = member.childForFieldName?.("name") ?? childNodes(member).find((c) => c.type === "property_identifier" || c.type === "identifier")
      const methodName = String(nameNode?.text ?? "")
      const memberDecs = [...pendingDecs, ...childNodes(member).filter((c) => c.type === "decorator")]
      pendingDecs = []
      if (!methodName) continue
      for (const d of memberDecs) {
        const info = decoratorParts(d)
        if (!info || !(info.name in decMethods)) continue
        const verb = decMethods[info.name]!
        const sub = info.literals.length > 0 ? info.literals[0]! : ""
        const rawPath = (prefix || "") + (sub.startsWith("/") || prefix === "" ? sub : "/" + sub)
        if (!prefix && !sub) continue
        const path = normalizeBridgeRoutePath(rawPath.startsWith("/") ? rawPath : "/" + rawPath)
        if (!path) continue
        out.push({
          mechanism: "http-contract",
          role: "defines",
          evidenceKind: "ast",
          certainty: "declared",
          from: { kind: "route", name: path, method: verb, file: filePath, line: d.startPosition?.row + 1 },
          to: { kind: "symbol", name: methodName, file: filePath, line: member.startPosition?.row + 1 },
          contractKey: routeContractKey(verb, path) ?? undefined,
          witness: `@${info.name}(${JSON.stringify(sub)}) on ${methodName}${prefix ? ` (Controller ${JSON.stringify(prefix)})` : ""}`,
          line: d.startPosition?.row + 1,
          sourceLanguage: "typescript",
        })
      }
    }
  })
}
/** Rust (axum/actix) route attributes: `#[get("/users")]` / `#[post]` / `#[put]` /
 *  `#[delete]` / `#[patch]` / `#[head]` / `#[options]` / `#[route("/x", get)]` on the
 *  NEXT item. The path/method come from the string literal and the attribute's own name
 *  in the AST; the handler is the following function/async fn identifier. Axum's `{id}`
 *  placeholders normalize with the shared route helper. */
function extractRustRoutes(root: TSNode, filePath: string, out: BridgeFact[]): void {
  const VERB_ATTRS: Record<string, string> = { get: "GET", post: "POST", put: "PUT", delete: "DELETE", patch: "PATCH", head: "HEAD", options: "OPTIONS" }
  const attrs = (node: TSNode): TSNode[] => childNodes(node).filter((c) => c.type === "attribute_item")
  // Sibling attributes on an item: the item's previousSibling chain.
  walk(root, (node) => {
    const t = String(node.type ?? "")
    if (t !== "function_item" && t !== "mod_item") return
    const handlerNode = t === "function_item" ? childNodes(node).find((c) => c.type === "identifier") : null
    const handler = String(handlerNode?.text ?? "")
    if (t === "function_item" && !handler) return
    let sib: TSNode | null = node.previousSibling
    for (let guard = 0; sib && guard < 24; guard++) {
      const st = String(sib.type ?? "")
      if (st === "line_comment" || st === "block_comment") { sib = sib.previousSibling; continue }
      if (st !== "attribute_item") break
      const inner = childNodes(sib).find((c) => c.type === "attribute") ?? sib
      const innerText = String(inner.text ?? "")
      const nameEnd = (() => { for (let i = 0; i < innerText.length; i++) { const ch = innerText[i]!; if (ch === "(" || ch === " " || ch === "=") return i } return innerText.length })()
      const attrName = innerText.slice(0, nameEnd)
      let method: string | null = null
      if (attrName in VERB_ATTRS) method = VERB_ATTRS[attrName]!
      else if (attrName === "route") {
        // axum `#[route("/x", get)]` and `#[route("/x", method = "DELETE")]`: the arguments
        // live in a `token_tree` whose text is the WHOLE `("/x", get)` — the old test read the
        // token tree as one "name" (never a verb) and defaulted to GET, so every non-GET route
        // was published with the wrong method (RUST-W3-X-02). Parse the token-tree text: strip
        // the path string literal, then read a bare verb token or `method = "VERB"`. No verb ->
        // no fact (never a fabricated GET).
        const tt = childNodes(inner).find((c) => c.type === "token_tree")
        const ttText = String(tt ? tt.text : inner.text ?? "")
        const withoutPath = ttText.replace(/["'`][^"'`]*["'`]/, "")
        const mv = /\b(get|post|put|delete|patch|head|options)\b/i.exec(withoutPath)
        const mm = /method\s*=\s*["']?([A-Za-z]+)/.exec(withoutPath)
        if (mv) method = mv[1]!.toUpperCase()
        else if (mm) method = mm[1]!.toUpperCase()
        if (!method) { sib = sib.previousSibling; continue }
      } else { sib = sib.previousSibling; continue }
      const lits = stringLiterals(inner)
      if (lits.length === 0) { sib = sib.previousSibling; continue }
      const path = normalizeBridgeRoutePath(lits[0]!)
      if (!path) { sib = sib.previousSibling; continue }
      out.push({
        mechanism: "http-contract",
        role: "defines",
        evidenceKind: "ast",
        certainty: "declared",
        from: { kind: "route", name: path, method, file: filePath, line: sib.startPosition?.row + 1 },
        to: { kind: "symbol", name: handler || "(anonymous)", file: filePath, line: node.startPosition?.row + 1 },
        contractKey: routeContractKey(method, path) ?? undefined,
        witness: `rust #[${attrName}(${JSON.stringify(lits[0])})] on ${handler || t}`,
        line: sib.startPosition?.row + 1,
        sourceLanguage: "rust",
      })
      sib = sib.previousSibling
    }
  })
  // axum: `Router::new().route("/users", get(list_users))` / `.route("/users/{id}",
  // axum::routing::post(create_user))` — a method call named `route` whose first argument is a
  // path literal and whose second is a handler builder `get(handler)` / `post(handler)`.
  walk(root, (node) => {
    if (node.type !== "call_expression") return
    const kids = childNodes(node)
    const fn = kids[0]
    if (!fn || fn.type !== "field_expression") return
    const fld = fn.childForFieldName?.("field")?.text
    if (fld !== "route") return
    const args = kids[kids.length - 1]
    if (!args) return
    const argNodes = childNodes(args)
    const pathLit = stringLiterals(argNodes[0] ?? args)[0]
    if (!pathLit) return
    const path = normalizeBridgeRoutePath(pathLit)
    if (!path) return
    const second = argNodes[1]
    const secondText = String(second?.text ?? "")
    let method: string | null = null
    let handler = ""
    // `get(list_users)` / `axum::routing::post(create_user)`
    const m = secondText.match(/\b(get|post|put|patch|delete|head|options)\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)/i)
    if (m) {
      method = m[1]!.toUpperCase()
      handler = m[2]!
    }
    if (!method) return
    let ownerName = "(module)"
    let p: TSNode | null = node.parent
    while (p) {
      if (p.type === "function_item") {
        const nm = p.childForFieldName?.("name")?.text ?? childNodes(p).find((c) => c.type === "identifier")?.text
        if (nm) { ownerName = String(nm); break }
      }
      p = p.parent
    }
    out.push({
      mechanism: "http-contract",
      role: "defines",
      evidenceKind: "ast",
      certainty: "declared",
      from: { kind: "route", name: path, method, file: filePath, line: node.startPosition?.row + 1 },
      to: { kind: "symbol", name: handler || ownerName || "(anonymous)", file: filePath, line: node.startPosition?.row + 1 },
      contractKey: routeContractKey(method, path) ?? undefined,
      witness: `rust axum router.route(${JSON.stringify(pathLit)}, ${m ? m[1] : ""}(${handler}))`,
      line: node.startPosition?.row + 1,
      sourceLanguage: "rust",
    })
  })
  // actix-web resource: `.to(handler)` / `.route(web::verb().to(handler))` on a
  // `web::resource("/x")` call, and warp `path("a").path("b").and(warp::verb()).and_then(handler)`
  // (wave-3 RUST-W3-X-03). Both are the same parse-time shape as axum: the path literal is the
  // resource/first `path()` argument and the handler is the `to(...)`/`and_then(...)` argument.
  const VERB_SET = new Set(["get", "post", "put", "delete", "patch", "head", "options"])
  /** The HTTP verb a route expression calls, read from the verb-BUILDER call node
   *  (`web::post()` / `warp::post()` / `post(...)`), never from the path literal or any
   *  argument text — the old text regex took the first word of `"/get"` and turned a POST route
   *  into GET (RUST-W4-X-04). Returns null when no verb builder is present (no fabricated GET). */
  const verbOf = (n: TSNode): string | null => {
    let found: string | null = null
    const w: TSNode[] = [n]
    while (w.length > 0) {
      const q = w.pop()!
      if (q.type === "scoped_identifier" && q.parent && q.parent.type === "call_expression") {
        const leaf = q.childForFieldName?.("name")?.text ?? String(q.text ?? "").split("::").pop() ?? ""
        if (VERB_SET.has(String(leaf).toLowerCase())) { found = String(leaf).toUpperCase(); break }
      } else if (q.type === "call_expression") {
        const fn = childNodes(q)[0]
        if (fn && fn.type === "identifier" && VERB_SET.has(String(fn.text ?? "").toLowerCase())) {
          found = String(fn.text).toUpperCase(); break
        }
        if (fn && fn.type === "field_expression") {
          const fld = String(fn.childForFieldName?.("field")?.text ?? "")
          if (VERB_SET.has(fld.toLowerCase())) { found = fld.toUpperCase(); break }
        }
      }
      for (let i = q.namedChildCount - 1; i >= 0; i--) { const c = q.namedChild(i); if (c) w.push(c) }
    }
    return found
  }
  const handlerOfArg = (text: string): string => {
    const m = /\b(?:to|and_then|and_then_async)\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)/.exec(text)
    return m ? m[1]! : ""
  }
  const ownerOf = (n: TSNode): string => {
    let p: TSNode | null = n.parent
    while (p) {
      if (p.type === "function_item") {
        const nm = p.childForFieldName?.("name")?.text ?? childNodes(p).find((c) => c.type === "identifier")?.text
        if (nm) return String(nm)
      }
      p = p.parent
    }
    return "(module)"
  }
  walk(root, (node) => {
    if (node.type !== "call_expression") return
    const fn = childNodes(node)[0]
    // actix: web::resource("/x").to(h) / .route(web::get().to(h))
    if (fn && fn.type === "field_expression") {
      const f = String(fn.childForFieldName?.("field")?.text ?? "")
      if (f === "to" || f === "route" || f === "route_service") {
        const recv = fn.childForFieldName?.("value")
        const recvText = String(recv?.text ?? "")
        if (!/(?:web|actix_web)\s*::\s*resource\b/.test(recvText)) return
        // The literal must come from the resource(...) call, not from a handler path.
        const firstLit = ((): string | null => {
          const w: TSNode[] = [recv!]
          while (w.length > 0) {
            const q = w.pop()!
            const l = stringLiterals(q)[0]
            if (l) return l
            for (let i = 0; i < q.namedChildCount; i++) { const c = q.namedChild(i); if (c) w.push(c) }
          }
          return null
        })()
        if (!firstLit) return
        const path = normalizeBridgeRoutePath(firstLit)
        if (!path) return
        const argsText = String(node.text ?? "")
        // No verb builder -> the resource answers every method; do NOT fabricate GET.
        const method = verbOf(node) ?? "*"
        const handler = handlerOfArg(argsText) || "handler"
        out.push({
          mechanism: "http-contract",
          role: "defines",
          evidenceKind: "ast",
          certainty: "declared",
          from: { kind: "route", name: path, method, file: filePath, line: node.startPosition?.row + 1 },
          to: { kind: "symbol", name: handler, file: filePath, line: node.startPosition?.row + 1 },
          contractKey: routeContractKey(method, path) ?? undefined,
          witness: `rust actix resource(${JSON.stringify(firstLit)}) ${f}`,
          line: node.startPosition?.row + 1,
          sourceLanguage: "rust",
        })
        return
      }
      // warp: path("a").path("b").and(warp::get()).and_then(h) — the outermost call has
      // field `and_then`; join the `path("...")` literals from the receiver text in order.
      if (f === "and_then" || f === "and_then_async") {
        const recv = fn.childForFieldName?.("value")
        const recvText = String(recv?.text ?? "")
        if (!recvText.includes("path(") || !recvText.includes("warp")) return
        const segs: string[] = []
        const w: TSNode[] = [recv!]
        while (w.length > 0) {
          const q = w.pop()!
          if (q.type === "scoped_identifier" && String(q.text ?? "").includes("path")) {
            const par = q.parent
            if (par && par.type === "call_expression") {
              for (const l of stringLiterals(par)) segs.push(l)
            }
          }
          for (let i = 0; i < q.namedChildCount; i++) { const c = q.namedChild(i); if (c) w.push(c) }
        }
        if (segs.length === 0) return
        segs.reverse()
        const path = normalizeBridgeRoutePath("/" + segs.join("/"))
        if (!path) return
        const method = verbOf(recv!) ?? "*"
        const handler = handlerOfArg(String(node.text ?? "")) || "handler"
        out.push({
          mechanism: "http-contract",
          role: "defines",
          evidenceKind: "ast",
          certainty: "declared",
          from: { kind: "route", name: path, method, file: filePath, line: node.startPosition?.row + 1 },
          to: { kind: "symbol", name: handler, file: filePath, line: node.startPosition?.row + 1 },
          contractKey: routeContractKey(method, path) ?? undefined,
          witness: `rust warp path(${JSON.stringify(segs.join("/"))}) and_then(${handler})`,
          line: node.startPosition?.row + 1,
          sourceLanguage: "rust",
        })
        void ownerOf
      }
    }
  })
}

/** Rust tonic/gRPC (wave 3, RUST-W3-X-04): a `#[tonic::async_trait] impl <Service> for <Impl>`
 *  is a service DEFINITION (`/<Service>/<Rpc>` per method, snake→Pascal), and a call on a
 *  `*Client<Channel>` receiver (`c.say_hello(req)`) is a REQUEST for `/<Service>/<Rpc>`. The
 *  package is not written in hand-written Rust, so the route is the bare `/<Service>/<Rpc>`;
 *  a proto with a `package` emits the qualified route (see bridge-extract-schema.ts) and the
 *  bounded gRPC key matcher in bridge-contract.ts pairs the two. */
function extractRustGrpc(root: TSNode, filePath: string, out: BridgeFact[]): void {
  // build.rs: `tonic_build::compile_protos("proto/x.proto")` / `prost_build::Config::new()
  // .compile_protos(&["a.proto"], …)` — the .rs generated from each proto is linked by the
  // `.pb.rs` convention / the file banner; this fact names the PROTO the build script compiles.
  // (`build.rs` files have no generated artifact symbol here, so the fact is a `generates`
  // from the build script to the proto — a same-file-list convention the schema lane cannot see,
  // because it reads each file in isolation.)
  const isBuildScript = /(^|\/)build\.rs$/.test(filePath)
  if (isBuildScript) {
    walk(root, (node) => {
      if (node.type !== "call_expression") return
      const fld = node.childForFieldName?.("function")?.childForFieldName?.("field")?.text
      const calleeText = String(node.childForFieldName?.("function")?.text ?? "")
      // RUST-W6-X-05 (wave 6): the tonic-build BUILDER form
      // `tonic_build::configure().build_server(true).compile(&["proto/x.proto"], &["proto"])`
      // also compiles protos; only `compile_protos(..)` was read. Accept a `.compile(..)` call
      // whose receiver text names tonic (tonic_build / build_server / build_client).
      const isCompileProto = fld === "compile_protos" || calleeText.endsWith("compile_protos")
      const isTonicCompile = fld === "compile" && /tonic/i.test(calleeText)
      if (!isCompileProto && !isTonicCompile) return
      const args = childNodes(node).find((c) => c.type === "arguments")
      for (const lit of stringLiterals(args ?? node)) {
        if (!lit.toLowerCase().endsWith(".proto")) continue
        out.push({
          mechanism: "generated-code",
          role: "generates",
          evidenceKind: "ast",
          certainty: "declared",
          from: { kind: "file", name: filePath, file: filePath, line: node.startPosition?.row + 1 },
          to: { kind: "file", name: lit, file: lit },
          contractKey: `gen:${lit}`,
          witness: `rust build.rs compile_protos(${JSON.stringify(lit)})`,
          line: node.startPosition?.row + 1,
          sourceLanguage: "rust",
          targetLanguage: "protobuf",
        })
      }
    })
    return
  }
  const pascal = (s: string): string => s.split("_").filter((x) => x.length > 0).map((x) => x[0]!.toUpperCase() + x.slice(1)).join("")
  const ownerOf = (n: TSNode): string => {
    let p: TSNode | null = n.parent
    while (p) {
      if (p.type === "function_item") {
        const nm = p.childForFieldName?.("name")?.text ?? childNodes(p).find((c) => c.type === "identifier")?.text
        if (nm) return String(nm)
      }
      p = p.parent
    }
    return "(module)"
  }
  // Client variables: `c: &mut HelloClient<Channel>` or `let mut c = HelloClient::connect(…)`.
  const clientService = new Map<string, string>()
  // A tonic client is `<Service>Client<Channel>` or a `<X>Client` obtained from `::connect(`. A
  // bare `*Client<T>` (`DbClient<Pool>`, `RedisClient<String>`) is NOT a gRPC service (RUST-W4-X-02),
  // so the type must carry tonic evidence: the `Channel` generic argument (the tonic transport type)
  // or a path spelling that includes `tonic::`.
  const serviceFromTypeText = (text: string): string | null => {
    if (!/tonic\s*::|\bChannel\b/.test(text)) return null
    const m = /([A-Z][A-Za-z0-9_]*)Client\s*</.exec(text)
    if (m) return m[1]!
    return null
  }
  walk(root, (node) => {
    if (node.type === "parameter") {
      const pat = node.childForFieldName?.("pattern")
      if (pat?.type === "identifier") {
        const svc = serviceFromTypeText(String(node.text ?? ""))
        if (svc) clientService.set(String(pat.text), svc)
      }
      return
    }
    if (node.type === "let_declaration") {
      const pat = node.childForFieldName?.("pattern")
      if (pat?.type === "identifier") {
        const t = String(node.text ?? "")
        const m = /([A-Z][A-Za-z0-9_]*)Client\s*::\s*connect\b/.exec(t)
        // `::connect` on a type in a tonic context only (the caller's `tonic` import or a
        // `Channel`/`tonic::` spelling in the initializer); a bare `XClient::connect` is not.
        if (m && /tonic\s*::|Channel|::connect\s*\(\s*"http/.test(t)) clientService.set(String(pat.text), m[1]!)
        else if (serviceFromTypeText(t)) clientService.set(String(pat.text), serviceFromTypeText(t)!)
      }
      return
    }
    // Server impl: `impl Hello for HelloService { async fn say_hello(...) }`
    if (node.type === "impl_item") {
      const traitNode = node.childForFieldName?.("trait")
      if (!traitNode) return
      const traitText = String(traitNode.text ?? "").trim()
      if (!/^[A-Z][A-Za-z0-9_]*$/.test(traitText)) return
      // Require the `#[tonic::async_trait]` attribute SIBLING — a tonic call or comment inside
      // the body (or an unrelated `#[tokio::test]` + tonic elsewhere) must not turn an arbitrary
      // `impl Trait for T` into a gRPC service (RUST-W4-X-01). The trait must also be a plain
      // service name (upper-case first letter, not a std trait), and a body-only marker is refused.
      let tonicMarked = false
      {
        let sib: TSNode | null = node.previousSibling
        for (let g = 0; sib && g < 12; g++) {
          const st = String(sib.type ?? "")
          if (st === "line_comment" || st === "block_comment") { sib = sib.previousSibling; continue }
          if (st !== "attribute_item") break
          const at = String(sib.text ?? "")
          // Only `#[tonic::...]` (an attribute whose path root is tonic) counts.
          if (/^#\[\s*(?:tonic|tonic_build)::/.test(at)) tonicMarked = true
          sib = sib.previousSibling
        }
      }
      if (!tonicMarked) return
      {
        const STD_TRAITS = new Set(["Display", "Debug", "Clone", "Copy", "Default", "Drop", "From", "Into", "TryFrom", "TryInto",
          "PartialEq", "Eq", "PartialOrd", "Ord", "Hash", "Iterator", "IntoIterator", "Send", "Sync", "Sized", "Unpin",
          "Read", "Write", "Error", "Fn", "FnMut", "FnOnce", "AsRef", "AsMut", "Deref", "DerefMut", "Borrow", "BorrowMut",
          "Serialize", "Deserialize", "JsonSchema", "Parser", "CommandFactory", "Subcommand", "Handler", "Service"])
        if (STD_TRAITS.has(traitText)) return
      }
      const list = childNodes(node).find((c) => c.type === "declaration_list")
      if (!list) return
      for (const f of childNodes(list)) {
        if (f.type !== "function_item") continue
        const rpcName = f.childForFieldName?.("name")?.text ?? childNodes(f).find((c) => c.type === "identifier")?.text
        if (!rpcName) continue
        const rpc = pascal(String(rpcName))
        const route = `/${traitText}/${rpc}`
        out.push({
          mechanism: "http-contract",
          role: "defines",
          evidenceKind: "ast",
          certainty: "declared",
          from: { kind: "symbol", name: ownerOf(f), file: filePath, line: node.startPosition?.row + 1 },
          to: { kind: "route", name: route, method: "POST", file: filePath, line: f.startPosition?.row + 1 },
          contractKey: routeContractKey("POST", route) ?? undefined,
          witness: `rust tonic impl ${traitText} fn ${rpcName}`,
          line: node.startPosition?.row + 1,
          sourceLanguage: "rust",
        })
      }
      return
    }
    // Client call: `c.say_hello(...)` where c is a *Client<Channel> receiver.
    if (node.type === "call_expression") {
      const fn = childNodes(node)[0]
      if (!fn || fn.type !== "field_expression") return
      const recv = fn.childForFieldName?.("value")
      if (!recv || recv.type !== "identifier") return
      const svc = clientService.get(String(recv.text))
      if (!svc) return
      const fld = String(fn.childForFieldName?.("field")?.text ?? "")
      if (!fld || fld === "connect" || fld.startsWith("connect_")) return
      const rpc = pascal(fld)
      const route = `/${svc}/${rpc}`
      out.push({
        mechanism: "http-contract",
        role: "requests",
        evidenceKind: "ast",
        certainty: "declared",
        from: { kind: "symbol", name: ownerOf(node), file: filePath, line: node.startPosition?.row + 1 },
        to: { kind: "route", name: route, method: "POST", file: filePath, line: node.startPosition?.row + 1 },
        contractKey: routeContractKey("POST", route) ?? undefined,
        witness: `rust tonic client ${recv.text}.${fld}()`,
        line: node.startPosition?.row + 1,
        sourceLanguage: "rust",
      })
    }
  })
}

/** Rust HTTP client requests from the AST: `reqwest::get("…")`, `ureq::get("…")`,
 *  `Client::new().get("…")`, `hyper::Client::new().request(uri)`, `surf::get`, plus a
 *  `.get("…")` chained on a client-shaped receiver. The literal must be a URL/path
 *  literal in a call argument; `reqwest::get` is the common generated-client shape. */
function extractRustRequests(root: TSNode, filePath: string, out: BridgeFact[]): void {
  const CLIENT_FNS = new Set(["get", "post", "put", "delete", "patch", "head", "options", "request"])
  // Local variable names whose initializer is a reqwest/hyper/ureq Client (`let c =
  // reqwest::Client::new();`). `c.get("…")` is the dominant generated-client shape and the
  // receiver `c` carries no client token, so the name alone was refused (RUST-W3-X-01).
  // Scope client variables per ENCLOSING FUNCTION (RUST-W4-X-08): a file-level set let a
  // `let c = reqwest::Client::new()` in fn a turn a `c: &Widget` param in fn b into a client.
  // Also require a qualified client constructor — a bare `Client::new` matches `db::Client::new`.
  const clientVarsByFn = new Map<string, Set<string>>()
  const clientVarsOf = (node: TSNode): Set<string> => {
    let p: TSNode | null = node.parent
    let key = "(module)"
    while (p) {
      if (p.type === "function_item") {
        const nm = p.childForFieldName?.("name")?.text ?? childNodes(p).find((c) => c.type === "identifier")?.text
        key = `fn:${nm ?? ""}:${p.startPosition?.row ?? ""}`
        break
      }
      p = p.parent
    }
    let set = clientVarsByFn.get(key)
    if (!set) clientVarsByFn.set(key, (set = new Set()))
    return set
  }
  const isClientInit = (text: string): boolean =>
    /(?:reqwest|hyper|surf|isahc)\s*::\s*Client|reqwest::Client::builder|isahc\s*::\s*HttpClient/i.test(text)
  const methodFromText = (text: string): string | null => {
    const m = /\b(GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)\b/i.exec(text)
    if (m) return m[1]!.toUpperCase()
    const s = /Method\s*::\s*([A-Za-z]+)/.exec(text)
    if (s) return s[1]!.toUpperCase()
    return null
  }
  walk(root, (node) => {
    if (node.type === "parameter") {
      // A function parameter written as a Client (`c: &reqwest::Client`, `http: Client<…>`).
      const pat = node.childForFieldName?.("pattern")
      const nm = pat?.type === "identifier" ? pat.text : ""
      if (nm && isClientInit(String(node.text ?? ""))) clientVarsOf(node).add(String(nm))
      return
    }
    if (node.type === "let_declaration") {
      const pat = node.childForFieldName?.("pattern")
      const nm = pat?.type === "identifier" ? pat.text : ""
      if (nm) {
        // The initializer is the expression child after the pattern (and optional type).
        const init = childNodes(node).filter((c) => c.type !== "identifier" && c.type !== "type_identifier").pop()
        const initText = String(init?.text ?? node.text ?? "")
        const set = clientVarsOf(node)
        if (isClientInit(initText) || isClientInit(String(node.text ?? ""))) set.add(String(nm))
        else if (set.has(String(nm))) set.delete(String(nm))
      }
      return
    }
    // RUST-W5-X-07 (wave 5): an assignment to a client variable invalidates (or re-establishes)
    // its client-ness — `c = other();` must stop `c.get("…")` from reading as an HTTP request.
    if (node.type === "assignment_expression") {
      const left = node.childForFieldName?.("left") ?? childNodes(node)[0]
      const right = node.childForFieldName?.("right") ?? childNodes(node)[childNodes(node).length - 1]
      if (left && left.type === "identifier" && right) {
        const set = clientVarsOf(node)
        if (isClientInit(String(right.text ?? ""))) set.add(String(left.text))
        else set.delete(String(left.text))
      }
      return
    }
    if (node.type !== "call_expression") return
    const kids = childNodes(node)
    const fn = kids[0]
    if (!fn) return
    let method: string | null = null
    let ok = false
    const fnText = String(fn.text ?? "")
    if (fn.type === "scoped_identifier") {
      const leaf = fn.childForFieldName?.("name")?.text ?? fnText.slice(fnText.lastIndexOf("::") + 2)
      const root = fnText.slice(0, fnText.lastIndexOf("::") || fnText.length)
      if (CLIENT_FNS.has(String(leaf)) && /(?:reqwest|ureq|surf|hyper|isahc)/i.test(root)) { method = String(leaf).toUpperCase(); ok = true }
    } else if (fn.type === "field_expression") {
      const f = String(fn.childForFieldName?.("field")?.text ?? "")
      const recvNode = fn.childForFieldName?.("value")
      const v = String(recvNode?.text ?? "")
      if (CLIENT_FNS.has(f) && (
        /(?:reqwest|ureq|surf|hyper|Client::new|client)/i.test(v) ||
        (recvNode?.type === "identifier" && clientVarsOf(node).has(v))
      )) {
        if (f === "request") {
          // `.request(Method::GET, "url")` — method in the first argument, path in the second.
          const args = kids[kids.length - 1]
          const argKids = args ? childNodes(args) : []
          method = methodFromText(String(argKids[0]?.text ?? "")) ?? methodFromText(fnText)
          ok = method !== null
        } else {
          method = f.toUpperCase()
          ok = true
        }
      }
    }
    if (!ok || !method) return
    const args = kids[kids.length - 1]
    const lits = args ? stringLiterals(args) : []
    if (lits.length === 0) return
    // `.request(method, "url")` — the path is the SECOND argument, not the first (which is the
    // method / Method value); when the first argument holds a string (a URL) use it.
    let lit = lits[0]!
    if (fn.type === "field_expression" && String(fn.childForFieldName?.("field")?.text ?? "") === "request") {
      const argKids = args ? childNodes(args) : []
      const second = argKids.length > 1 ? stringLiterals(argKids[1])[0] : undefined
      if (second) lit = second
    }
    const path = normalizeBridgeRoutePath(lit)
    if (!path) return
    let caller = "(module)"
    let p: TSNode | null = node.parent
    while (p) {
      if (p.type === "function_item") {
        const nm = p.childForFieldName?.("name")?.text ?? childNodes(p).find((c) => c.type === "identifier")?.text
        if (nm) { caller = String(nm); break }
      }
      p = p.parent
    }
    out.push({
      mechanism: "http-contract",
      role: "requests",
      evidenceKind: "ast",
      certainty: "declared",
      from: { kind: "symbol", name: caller, file: filePath, line: node.startPosition?.row + 1 },
      to: { kind: "route", name: path, method, file: filePath, line: node.startPosition?.row + 1 },
      contractKey: routeContractKey(method, path) ?? undefined,
      witness: `rust ${fnText}(${JSON.stringify(lit)})`,
      line: node.startPosition?.row + 1,
      sourceLanguage: "rust",
    })
  })
}

/** Rust subprocess spawns: `Command::new("python3").arg("tools/x.py")` and the
 *  `std::process::Command::new` spelling. The script path is a string literal in the
 *  call's argument chain (a path-shaped literal, `.rs`/`.py`/…), and the caller is the
 *  enclosing function; the pairing pass resolves the path against the project's files. */
function extractRustSubprocess(root: TSNode, filePath: string, out: BridgeFact[]): void {
  walk(root, (node) => {
    if (node.type !== "call_expression") return
    const kids = childNodes(node)
    const fn = kids[0]
    if (!fn) return
    const fnText = String(fn.text ?? "")
    // `Command::new(program)` — the literal program name; the script literal is in an
    // `.arg("…")` chained call, which is a call_expression over this one. Collect the
    // literals in the parent chain's argument list.
    if (!/(?:^|::)Command::new$/.test(fnText) && !/(?:^|::)Command::new$/.test(fnText.replace(/\s+/g, ""))) return
    // RUST-W5-X-06 (wave 5): the program ALSO has to be able to RUN a script. `Command::new("echo")
    // .arg("hello.py")` is an echo of a filename, not a spawn of that script. Accept an
    // interpreter/shell/runner program (python*, node, sh/bash/zsh, ruby, perl, php, lua,
    // deno, bun, go, java, dotnet, powershell, cmd) OR a direct executable path (`./tool.sh`).
    const progKids = childNodes(node)
    const progArg = progKids[progKids.length - 1]
    const progLit = progArg ? (stringLiterals(progArg)[0] ?? "") : ""
    const progText = progLit || String((progArg ? childNodes(progArg)[0]?.text : "") ?? "")
    const RUNNER = /(?:^|\/)(?:python[0-9.]*|node|deno|bun|sh|bash|zsh|ruby|perl|php|lua[0-9.]*|go|java|dotnet|pwsh|powershell|cmd|raku|swift|Rscript)$/i
    const directScript = /\.(?:sh|bash|zsh|py|rb|pl|js|mjs|cjs|ts|tsx|go|lua|php|ps1|bat|cmd)$/i.test(progText)
    if (!RUNNER.test(progText) && !directScript) return
    let outer: TSNode | null = node
    let lits: string[] = []
    for (let guard = 0; outer && guard < 8; guard++) {
      if (outer.type === "call_expression") {
        const ak = childNodes(outer)
        const args = ak[ak.length - 1]
        if (args) lits.push(...stringLiterals(args))
      }
      if (outer.parent && (String(outer.parent.text ?? "").includes(".arg") || String(outer.parent.text ?? "").includes(".args"))) { outer = outer.parent; continue }
      break
    }
    if (lits.length === 0) return
    let caller = "(module)"
    let p: TSNode | null = node.parent
    while (p) {
      if (p.type === "function_item") {
        const nm = p.childForFieldName?.("name")?.text ?? childNodes(p).find((c) => c.type === "identifier")?.text
        if (nm) { caller = String(nm); break }
      }
      p = p.parent
    }
    for (const lit of lits) {
      if (!/\.(sh|bash|zsh|py|rb|pl|js|mjs|cjs|ts|tsx|go|rs|lua|php|ps1|bat|cmd)$/i.test(lit)) continue
      // A literal with whitespace is a command line (`python scripts/tool.py` after `-c`), not a
      // script path; and a bare `hello.py` argument of a non-path program is still a file name,
      // so only the whitespace class is refused here (RUST-W4-X-05).
      if (/\s/.test(lit)) continue
      out.push({
        mechanism: "subprocess",
        role: "spawns",
        evidenceKind: "ast",
        certainty: "declared",
        from: { kind: "symbol", name: caller, file: filePath, line: node.startPosition?.row + 1 },
        to: { kind: "file", name: lit, file: lit },
        contractKey: lit,
        witness: `rust Command::new + ${JSON.stringify(lit)}`,
        line: node.startPosition?.row + 1,
        sourceLanguage: "rust",
      })
    }
  })
}

/** Rust FFI: (a) exports — an outer `#[no_mangle]` / `#[export_name = "sym"]` / `#[unsafe(no_mangle)]`
 *  on a function/item, the ABI contract is the symbol name (or the export_name literal);
 *  (b) imports — a declaration inside `extern "C" { … }` (`fn my_c_fn(…);`) names a symbol the
 *  LINKER provides, which pairs with a C/C++ definition of that name. Both are one 1↔1 pair per
 *  ABI name, never a guess: the name is written in the declaration. */
function extractRustFfi(root: TSNode, filePath: string, out: BridgeFact[]): void {
  walk(root, (node) => {
    const t = String(node.type ?? "")
    // `extern "C" { fn c_fn(…); pub static c_val: …; }` — a LINKER-provided declaration. The
    // block is `foreign_mod_item`; each item in it is a declaration, not a Rust definition.
    if (t === "foreign_mod_item") {
      const list = childNodes(node).find((c) => c.type === "declaration_list") ?? node
      const decls = childNodes(list).filter((c) => c.type === "function_signature_item" || c.type === "static_item")
      for (const d of decls) {
        const nm = d.childForFieldName?.("name")?.text ?? childNodes(d).find((c) => c.type === "identifier")?.text
        if (!nm) continue
        out.push({
          mechanism: "ffi",
          role: "binds",
          evidenceKind: "ast",
          certainty: "declared",
          from: { kind: "symbol", name: String(nm), file: filePath, line: d.startPosition?.row + 1 },
          to: { kind: "external", name: String(nm), file: filePath },
          contractKey: String(nm),
          witness: `rust extern "C" declaration of ${nm}`,
          line: d.startPosition?.row + 1,
          sourceLanguage: "rust",
        })
      }
      return
    }
    if (t !== "function_item" && t !== "static_item") return
    let name = ""
    const nmNode = node.childForFieldName?.("name") ?? childNodes(node).find((c) => c.type === "identifier")
    name = String(nmNode?.text ?? "")
    if (!name) return
    let sib: TSNode | null = node.previousSibling
    for (let guard = 0; sib && guard < 24; guard++) {
      const st = String(sib.type ?? "")
      if (st === "line_comment" || st === "block_comment") { sib = sib.previousSibling; continue }
      if (st !== "attribute_item") break
      const inner = childNodes(sib).find((c) => c.type === "attribute") ?? sib
      const innerText = String(inner.text ?? "")
      const isNoMangle = /^\s*(?:no_mangle\b|unsafe\s*\(\s*no_mangle\b)/.test(innerText)
      const expMatch = /^\s*(?:export_name\s*=\s*"?)([^"\s)]+)/.exec(innerText)
      const isExportName = /^\s*export_name\b/.test(innerText) && expMatch !== null
      if (!isNoMangle && !isExportName) { sib = sib.previousSibling; continue }
      const abiName = isExportName && expMatch ? expMatch[1]! : name
      out.push({
        mechanism: "ffi",
        role: "binds",
        evidenceKind: "ast",
        certainty: "declared",
        from: { kind: "symbol", name, file: filePath, line: node.startPosition?.row + 1 },
        to: { kind: "external", name: abiName, file: filePath },
        contractKey: abiName,
        witness: `rust ${innerText.trim()} on ${name}`,
        line: sib.startPosition?.row + 1,
        sourceLanguage: "rust",
      })
      sib = sib.previousSibling
    }
  })
}

/** File-level imports that resolve to a project file (import-path). The target
 *  is resolved later by the shared pairing/read layer using the file index; here
 *  we record the specifier and the fact with kind "imports". */
/**
 * HTML RESOURCE ASSOCIATIONS (import-path): a document's own <script src>, <link rel=stylesheet|
 * preload|modulepreload|icon href> and <img src> name a project file it loads. This is the HTML
 * half of the js/html/css/scss association the stack clusters promise; without it an html file
 * emits NO bridge fact (cluster coverage names it as a language without facts).
 * Only a resource that names an in-project path is emitted; absolute/protocol URLs are skipped.
 * A resource element carries the path as an attribute, so the witness reads the attribute value
 * with stringLiteral-free attribute parsing (quoted or unquoted). (js-wave3, 2026-12-28)
 */
function extractHtmlResourceFacts(root: TSNode, filePath: string, out: BridgeFact[], sourceLanguage = "html"): void {
  const RESOURCE_ATTRS = new Set(["href", "src", "srcset", "poster", "data"])
  /** `srcset` holds comma-separated candidates each with an optional descriptor
   *  (`a.webp 1x, b.webp 2x`); take the URL word of each candidate. Pure string ops. */
  const srcsetUrls = (value: string): string[] => {
    const out: string[] = []
    for (const part of value.split(",")) {
      const url = part.trim().split(/\s+/)[0] ?? ""
      if (url) out.push(url)
    }
    return out
  }
  const RESOURCE_RELS = new Set(["stylesheet", "preload", "modulepreload", "icon", "shortcut", "manifest"])
  const isProjectPath = (v: string): boolean => {
    const t = v.trim()
    if (t === "") return false
    // a scheme (`http:`, `//`, `mailto:`) or an absolute root is not a project path
    if (t.startsWith("//") || t.startsWith("/") || t.includes(":")) return false
    return /\.(css|scss|sass|js|mjs|cjs|jsx|ts|tsx|json|png|jpe?g|svg|webp|avif|gif|ico|woff2?|ttf|eot|otf|mp4|webm|ogg|mp3|wav|pdf|html?)([?#].*)?$/.test(t)
  }
  const readAttrs = (tag: TSNode): Array<{ name: string; value: string }> => {
    const attrs: Array<{ name: string; value: string }> = []
    for (const c of childNodes(tag)) {
      if (c.type !== "attribute") continue
      const nameNode = childNodes(c).find((x) => x.type === "attribute_name")
      const rawVal = childNodes(c).find((x) => x.type === "quoted_attribute_value" || x.type === "attribute_value")
      if (!nameNode || !rawVal) continue
      const name = String(nameNode.text ?? "").toLowerCase()
      let val = String(rawVal.text ?? "")
      if (val.length >= 2 && ((val[0] === '"' && val[val.length - 1] === '"') || (val[0] === "'" && val[val.length - 1] === "'"))) val = val.slice(1, -1)
      attrs.push({ name, value: val })
    }
    return attrs
  }
  const emit = (spec: string, line: number, tag: string): void => {
    out.push({
      mechanism: "import-path",
      role: "imports",
      evidenceKind: "ast",
      certainty: "declared",
      from: { kind: "file", name: filePath, file: filePath },
      to: { kind: "file", name: spec, file: spec },
      witness: `${sourceLanguage} <${tag}> ${spec}`,
      line,
      sourceLanguage,
    })
  }
  walk(root, (n) => {
    if (n.type !== "element" && n.type !== "script_element" && n.type !== "style_element") return
    // Find the start tag (element's first named child is start_tag or self_closing_tag)
    const tagNode = childNodes(n).find((c) => c.type === "start_tag" || c.type === "self_closing_tag")
    if (!tagNode) return
    const tagNameNode = childNodes(tagNode).find((c) => c.type === "tag_name")
    const tag = String(tagNameNode?.text ?? n.type).toLowerCase()
    const attrs = readAttrs(tagNode)
    // `<a href>` / `<area href>` is a HYPERLINK, not a fetch: the analyzer's carrier table
    // records it as a navigation, never an import. An `href` names a loaded resource only on
    // <link> (rel-filtered), <script>, <style> and the SVG carriers.
    const HREF_CARRIER_TAGS = new Set(["link", "script", "style", "use", "image", "base"])
    for (const a of attrs) {
      if (!RESOURCE_ATTRS.has(a.name)) continue
      if (a.name === "href") {
        if (!HREF_CARRIER_TAGS.has(tag)) continue
        const rel = attrs.find((x) => x.name === "rel")?.value.toLowerCase() ?? ""
        const rels = rel.split(/\s+/).filter(Boolean)
        if (rels.length > 0 && !rels.some((r) => RESOURCE_RELS.has(r))) continue
      }
      // `data` names a resource only on <object>; anywhere else it is not a carrier.
      if (a.name === "data" && tag !== "object") continue
      const candidates = a.name === "srcset" ? srcsetUrls(a.value) : [a.value]
      for (const spec of candidates) {
        if (!isProjectPath(spec)) continue
        emit(spec, (n.startPosition?.row ?? 0) + 1, tag)
      }
    }
  })
}

/**
 * STYLESHEET IMPORT ASSOCIATIONS (import-path): a CSS/SCSS file's own `@import` / `@use` names the
 * stylesheet it loads. Emitted as an import-path fact (file → file) so the two-plane model sees
 * the css/scss association; the HTML↔CSS side comes from `extractHtmlResourceFacts`. Absolute or
 * scheme URLs are skipped. (js-wave3, 2026-12-28)
 */
function extractStylesheetImportFacts(root: TSNode, filePath: string, lang: string, out: BridgeFact[]): void {
  walk(root, (n) => {
    // CSS `@import` + SCSS `@use` and `@forward` (a forwarded module is one the file's consumers
    // load; the node type is `forward_statement` in the scss grammar).
    if (n.type !== "import_statement" && n.type !== "use_statement" && n.type !== "forward_statement") return
    for (const l of stringLiterals(n)) {
      const spec = l.trim()
      if (spec === "" || spec.startsWith("//") || spec.includes(":")) continue
      // A bare module name (`@import "theme"`) is still a stylesheet the file loads; keep it.
      out.push({
        mechanism: "import-path",
        role: "imports",
        evidenceKind: "ast",
        certainty: "declared",
        from: { kind: "file", name: filePath, file: filePath },
        to: { kind: "file", name: spec, file: spec },
        witness: `${lang} import ${JSON.stringify(spec)}`,
        line: (n.startPosition?.row ?? 0) + 1,
        sourceLanguage: lang,
      })
    }
  })
}

function extractImportFacts(root: TSNode, filePath: string, lang: string, out: BridgeFact[]): void {
  const extOk = (spec: string): boolean => /\.(py|js|jsx|ts|tsx|mjs|cjs|dart|kt|java|swift|c|cc|cpp|h|hpp|go|rs|rb|php|cs)$/.test(spec) || spec.startsWith("./") || spec.startsWith("../")
  const specs: string[] = []
  // JAVA-W5-X-11 (2026-12-31): JVM DOTTED IMPORTS have no new-plane fact — `import com.acme.Service`
  // (Kotlin/Scala/Java/Groovy) names a TYPE, not a file path, so the extractor (one file at a time)
  // emitted nothing and `brain_bridge_link` could not carry a JVM import (the legacy evidence pass
  // still certifies those rows). The FILE target is derivable from the importing file's OWN
  // source-root: under `src/main/kotlin`, `import com.acme.util.Helper` is
  // `src/main/kotlin/com/acme/util/Helper.<ext>`; under a shared root, `src/main/java/...`. We
  // emit one `import-path` fact per PLAUSIBLE extension (java/kt/scala/groovy); the pairing's
  // `knownFiles` census keeps the one that exists (a direct `pairBridgeFacts` without a census
  // would pair speculatively — `pairStoredBridgeFacts` always passes the census).
  const jvmImportSpecs: Array<{ spec: string; line: number }> = []
  if (lang === "java" || lang === "kotlin" || lang === "scala" || lang === "groovy") {
    const JVM_ROOTS: ReadonlyArray<ReadonlyArray<string>> = [
      ["src", "main", "java"], ["src", "main", "kotlin"], ["src", "main", "scala"], ["src", "main", "groovy"],
      ["src", "test", "java"], ["src", "test", "kotlin"], ["src", "test", "scala"], ["src", "test", "groovy"],
      ["src", "integrationTest", "java"], ["src", "it", "java"],
      ["java"], ["kotlin"], ["scala"], ["groovy"],
    ]
    const segs = filePath.replace(/\\/g, "/").split("/").filter((x) => x.length > 0)
    // the DEEPEST recognised source root (a module prefix may precede it); the segments below it
    // are the package. `rootPrefix` is the path up to and including that root.
    let rootAt = -1
    let rootLen = 0
    for (let p = 0; p < segs.length; p++) {
      for (const root of JVM_ROOTS) {
        if (root.length > segs.length - p) continue
        let ok = true
        for (let i = 0; i < root.length; i++) if (segs[p + i] !== root[i]) { ok = false; break }
        if (ok && p + root.length > rootLen) { rootAt = p; rootLen = p + root.length }
      }
    }
    let rootPrefix = rootAt >= 0 ? segs.slice(0, rootAt + rootLen).join("/") : ""
    // JAVA-W5-X-19: a layout with no recognised JVM root but a `src` directory
    // (`src/com/acme/...`) is the evidence pass's `src/` fallback layout — read its imports
    // too, so the candidate loop below can resolve them.
    if (rootPrefix === "") {
      const srcAt = segs.lastIndexOf("src")
      if (srcAt >= 0) rootPrefix = segs.slice(0, srcAt + 1).join("/")
    }
    if (rootPrefix !== "") {
      const collect = (text: string, line: number): void => {
        // strip trailing `;`, a wildcard `*` (a package, not a type) and an alias `as X`.
        // A STATIC import names a MEMBER (field/method), not a type file — no file target.
        let t = text.replace(/^import\s+/, "").replace(/;\s*$/, "").trim()
        if (t.startsWith("static ")) return
        t = t.replace(/\s+as\s+[A-Za-z_$][\w$]*$/, "").trim()
        if (t.endsWith(".*") || t.endsWith(".*;")) return
        if (!/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)+$/.test(t)) return
        jvmImportSpecs.push({ spec: t, line })
      }
      if (lang === "java") {
        walk(root, (n) => {
          if (n.type !== "import_declaration") return
          collect(String(n.text ?? ""), (n.startPosition?.row ?? 0) + 1)
        })
      } else {
        walk(root, (n) => {
          if (n.type !== "import_header") return
          collect(String(n.text ?? ""), (n.startPosition?.row ?? 0) + 1)
        })
      }
    }
  }
  if (lang === "typescript" || lang === "tsx" || lang === "javascript" || lang === "jsx") {
    walk(root, (n) => {
      if (n.type !== "import_statement") return
      for (const l of stringLiterals(n)) if (extOk(l)) specs.push(l)
    })
    // CommonJS `require('./tool.py')` loads a project file; the AST callee is the identifier
    // `require` (member calls like `foo.require(...)` are a different API and excluded).
    walk(root, (n) => {
      if (n.type !== "call_expression") return
      const fn = n.childForFieldName?.("function") ?? childNodes(n)[0]
      if (fn && fn.type === "identifier" && String(fn.text ?? "") === "require") {
        const args = n.childForFieldName?.("arguments") ?? childNodes(n).find((c) => c.type === "arguments")
        for (const l of args ? stringLiterals(args) : []) if (extOk(l)) specs.push(l)
        return
      }
      // DYNAMIC import(): `await import('./tool.py')` / `import('./mod')` — the AST callee is an
      // `import` node (not an identifier), so the require arm above never saw it. (XL-C-003)
      if (fn && fn.type === "import") {
        const args = n.childForFieldName?.("arguments") ?? childNodes(n).find((c) => c.type === "arguments")
        for (const l of args ? stringLiterals(args) : []) if (extOk(l)) specs.push(l)
      }
    })
    // RE-EXPORT: `export { x } from './util'` / `export * from './util2'` loads the module the
    // same way an import does, and an `import-path` fact is owed for it (the file's own edge
    // names the target). AST-only: only string literals inside `export_statement` nodes read.
    walk(root, (n) => {
      if (n.type !== "export_statement") return
      for (const l of stringLiterals(n)) if (extOk(l)) specs.push(l)
    })
  } else if (lang === "python") {
    // PY-R3-02: the relative-import fact used to be `txt.replace(/\./g, "/") + ".py"`, so
    // `from .util import helper` produced `/util.py` (or `//pkg.py` for `from ..pkg`): not a
    // path anything can resolve. The target is derived from the IMPORTER's own directory:
    // one leading dot = same directory (`./util.py`), two = the parent (`../pkg.py`), and so
    // on; the module tail is dots -> slashes. Absolute dotted imports (`import pkg.util`,
    // `from pkg import y`) were not emitted at all and are now included as `pkg/util.py`
    // (the extension is spelled here because the fact is file-level and the resolver keys on
    // the path; whether the project actually ships that file is the pairing/read layer's job).
    //
    // PY-R5-XL01 (wave 5): three Python from-import shapes were still wrong/unemitted, all
    // measured on the corpora (657 `from . import` / `from .. import` statements across
    // requests/sqlalchemy/cython/ansible, 52 star imports):
    //   (a) `from . import core` (no module after the dots, the NAME is the submodule) fell to
    //       the ABSOLUTE branch and emitted `core.py` — the repository root — instead of
    //       `./core.py`, and `from .. import util` emitted `util.py` instead of `../util.py`.
    //       The relative_import node carries only the dots; the name is a sibling dotted_name
    //       (or aliased_import) and names a module relative to the importer's package.
    //   (b) `from . import *` emitted nothing: the target is the package the importer lives in
    //       (`./__init__.py` for one dot, `../__init__.py` for two, ...).
    //   (c) `from pkg import a, b` / `from . import a, b` emitted at most ONE fact: it read the
    //       first dotted_name only. Each imported name is its own module candidate
    //       (`pkg/a.py`, `pkg/b.py`; `./a.py`, `./b.py`), and the package module itself
    //       (`pkg.py`) is kept for the `pkg`-as-a-module shape.
    //   (d) `importlib.import_module("pkg.sub.mod")` (and the `from importlib import
    //       import_module [as im]` spelling) is the dynamic import Python uses when the
    //       module name is a literal; a literal is static evidence and emits `pkg/sub/mod.py`.
    //       A non-literal name is refused (no guess), and a relative name without a literal
    //       `package=` base is refused too.
    const relDirs = (dots: string): string => {
      const n = Math.max(0, dots.length - 1)
      return n === 0 ? "./" : "../".repeat(n)
    }
    const relImportBase = (node: TSNode): { dir: string; mod: string } | null => {
      const rel = childNodes(node).find((c) => c.type === "relative_import")
      if (!rel) return null
      const prefix = childNodes(rel).find((c) => c.type === "import_prefix")
      const modNode = childNodes(rel).find((c) => c.type === "dotted_name")
      const dots = String(prefix?.text ?? ".").length
      return { dir: relDirs(".".repeat(dots)), mod: String(modNode?.text ?? "").replace(/\./g, "/") }
    }
    /** Names imported by a from-statement (siblings after the module): dotted_name or
     *  aliased_import, never the module's own leading dotted_name (absolute form) or the
     *  relative_import node. The grammar puts the module first in both forms, so index 0
     *  is always the module/base and the imported names start at index 1. */
    const importedNames = (node: TSNode): string[] => {
      const out: string[] = []
      const kids = childNodes(node)
      for (let i = 1; i < kids.length; i++) {
        const c = kids[i]!
        if (c.type === "dotted_name") out.push(String(c.text ?? ""))
        else if (c.type === "aliased_import") {
          const nm = childNodes(c).find((x) => x.type === "dotted_name")
          if (nm) out.push(String(nm.text ?? ""))
        }
      }
      return out
    }
    const emitAbs = (absMod: string, names: string[]): void => {
      // `from pkg import a, b`: the import names a MEMBER of `pkg`; the file that can satisfy
      // it is `pkg.py` (the module) — a member name is not provably a submodule (it may be a
      // class/function defined in `pkg`), so `pkg/a.py` is NOT guessed (measured: guessing it
      // produced `typing/Any.py`, `typing/TYPE_CHECKING.py`, ...). One canonical candidate per
      // import keeps the fact plane from carrying a twin path that cannot exist.
      const base = absMod.replace(/\./g, "/")
      if (!base) return
      specs.push(`${base}.py`)
    }
    const emitRel = (dir: string, mod: string, names: string[]): void => {
      if (mod !== "") {
        // `from .core import Widget`: `Widget` is a member; the target is the module `core`.
        specs.push(`${dir}${mod}.py`)
        return
      }
      if (names.length === 0) {
        // `from . import *` / `from .. import *`: the package the importer sits in.
        specs.push(`${dir}__init__.py`)
        return
      }
      // `from . import core`: the package is `.`, so each imported name IS a submodule of the
      // importer's own package (`./core.py`).
      for (const nm of names) specs.push(`${dir}${nm.replace(/\./g, "/")}.py`)
    }
    walk(root, (n) => {
      if (n.type === "import_from_statement") {
        const names = importedNames(n)
        const base = relImportBase(n)
        if (base) { emitRel(base.dir, base.mod, names); return }
        const modNode = childNodes(n).find((c) => c.type === "dotted_name")
        const mod = String(modNode?.text ?? "")
        if (mod) emitAbs(mod, names)
        return
      }
      if (n.type === "import_statement") {
        for (const c of childNodes(n)) {
          const mod = c.type === "dotted_name"
            ? String(c.text ?? "")
            : c.type === "aliased_import"
              ? String(childNodes(c).find((x) => x.type === "dotted_name")?.text ?? "")
              : ""
          if (mod) specs.push(`${mod.replace(/\./g, "/")}.py`)
        }
      }
    })
    // Dynamic imports with a STATIC literal module name: `importlib.import_module("pkg.m")`,
    // `from importlib import import_module; import_module("pkg.m")`, alias `im = import_module`.
    let importModuleAlias = ""
    walk(root, (n) => {
      if (n.type !== "import_from_statement") return
      const modNode = childNodes(n).find((c) => c.type === "dotted_name")
      if (String(modNode?.text ?? "") !== "importlib") return
      for (const c of childNodes(n)) {
        if (c.type === "dotted_name" && String(c.text ?? "") === "import_module") {
          importModuleAlias = "import_module"
        } else if (c.type === "aliased_import") {
          const nm = childNodes(c).find((x) => x.type === "dotted_name")
          const alias = childNodes(c).filter((x) => x.type === "identifier").pop()
          if (String(nm?.text ?? "") === "import_module" && alias) importModuleAlias = String(alias.text ?? "")
        }
      }
    })
    walk(root, (n) => {
      if (n.type !== "call") return
      const kids = childNodes(n)
      const callee = kids[0]
      const calleeText = String(callee?.text ?? "")
      const isImportModule =
        calleeText === "importlib.import_module" ||
        (importModuleAlias !== "" && calleeText === importModuleAlias) ||
        (callee?.type === "identifier" && calleeText === "import_module")
      if (!isImportModule) return
      const argList = kids[1]
      if (!argList) return
      const nameLit = pythonStaticPathArg(argList)
      if (nameLit === null || nameLit === "") return
      const kw = pythonKeywordArgs(argList)
      const pkg = kw.get("package")?.strings[0] ?? ""
      if (nameLit.startsWith(".")) {
        // `import_module(".sub", package="pkg")` — relative to the literal package; without a
        // literal package the base is unknown and no fact is emitted.
        if (!pkg) return
        const dots = nameLit.length - nameLit.replace(/^\.+/, "").length
        const tail = nameLit.slice(dots).replace(/\./g, "/")
        specs.push(`${pkg.replace(/\./g, "/")}/${tail}.py`)
        return
      }
      specs.push(`${nameLit.replace(/\./g, "/")}.py`)
    })
  } else if (lang === "dart") {
    walk(root, (n) => {
      if (n.type !== "import_specification") return
      for (const l of stringLiterals(n)) if (extOk(l)) specs.push(l)
    })
  } else if (lang === "c" || lang === "cpp") {
    walk(root, (n) => {
      if (n.type !== "preproc_include") return
      for (const l of stringLiterals(n)) if (extOk(l) || l.endsWith(".h") || l.endsWith(".hpp")) specs.push(l)
    })
  } else if (lang === "go") {
    walk(root, (n) => {
      if (n.type !== "import_spec") return
      for (const l of stringLiterals(n)) if (l.includes("/") || l.includes(".")) specs.push(l)
    })
  } else if (lang === "rust") {
    // RUST-W6-X-01 (wave 6): Rust has NO import-path bridge facts — `use crate::a::b;` and
    // `mod a;` are the file graph, and every other lane emits an `import-path` fact for its
    // import statements. The path arithmetic mirrors `rustModuleFileCandidates` at the
    // PROJECT-RELATIVE level (the extractor has no project root / file list; the pairing's
    // `knownFiles` census keeps the candidate that exists):
    //   * `crate::a::b` (or `mod a;` / `use a::b`) in `src/lib.rs`/`src/main.rs` ->
    //     `src/a/b.rs` and `src/a/b/mod.rs`; a crate-root item (`crate::Item`) -> the root file.
    //   * `self::a::b` -> the module directory (`src/<mod>/a/b.rs` for `src/m.rs`).
    //   * `super::a::b` -> the parent module directory.
    //   * a `use` naming an ITEM (upper-case leaf) targets the module prefix, not the leaf.
    // Explicit `[package]`-less paths and `std::`-rooted paths are refused (no project file).
    const relPath = filePath.replace(/\\/g, "/")
    // the crate source root: the deepest ancestor ending in `src` (or `src/bin`), else the dir.
    const relSegs = relPath.split("/").filter((x) => x.length > 0)
    let srcRoot = relSegs.slice(0, -1).join("/")
    {
      for (let i = relSegs.length - 2; i >= 0; i--) {
        if (relSegs[i] === "src") { srcRoot = relSegs.slice(0, i + 1).join("/"); break }
      }
    }
    const baseName = relSegs[relSegs.length - 1] ?? ""
    const isRootFile = baseName === "lib.rs" || baseName === "main.rs"
    const isModRs = baseName === "mod.rs"
    const stem = baseName.endsWith(".rs") ? baseName.slice(0, -3) : baseName
    const modDir = isModRs || isRootFile ? srcRoot : `${srcRoot}${stem ? "/" + stem : ""}`
    // `self::` inside an INLINE module (`mod inner { use super::flags::Flag; }`) anchors on the
    // inline module directory — the file's module dir plus the enclosing inline module names.
    // Collect them per `use` node by walking its parent chain.
    const inlineMount = (node: TSNode): string[] => {
      const out: string[] = []
      let cur: TSNode | null = node.parent
      while (cur) {
        if (cur.type === "mod_item" && childNodes(cur).some((c) => c.type === "declaration_list")) {
          const nm = cur.childForFieldName?.("name")?.text
          if (nm) out.unshift(String(nm))
        }
        cur = cur.parent
      }
      return out
    }
    const pushCand = (p: string): void => {
      if (p && !p.startsWith("/") && !p.includes("..")) specs.push(p)
    }
    const emitUnder = (base: string, segs: string[]): void => {
      if (segs.length === 0) return
      const stemPath = base === "" ? segs.join("/") : `${base}/${segs.join("/")}`
      pushCand(`${stemPath}.rs`)
      pushCand(`${stemPath}/mod.rs`)
    }
    const splitPath = (raw: string): string[] => raw.split("::").map((x) => x.trim()).filter((x) => x.length > 0)
    const isItemLeaf = (s: string): boolean => s.length > 0 && s.charCodeAt(0) >= 65 && s.charCodeAt(0) <= 90
    const handleUseOrMod = (pathText: string, mount: string[] = []): void => {
      const parts = splitPath(pathText)
      if (parts.length === 0) return
      const root = parts[0]!
      if (root === "std" || root === "core" || root === "alloc") return
      const last = parts[parts.length - 1]!
      // a leaf that is an ITEM (upper-case) names the module PREFIX's file
      const eff = parts.length >= 2 && isItemLeaf(last) ? parts.slice(0, -1) : parts
      if (root === "crate") {
        if (eff.length === 1) return
        emitUnder(srcRoot, eff.slice(1))
        return
      }
      const mountDir = mount.length > 0 ? `${modDir}/${mount.join("/")}` : modDir
      if (root === "self") {
        if (eff.length < 2) return
        emitUnder(mountDir, eff.slice(1))
        return
      }
      if (root === "super") {
        let ups = 0
        while (ups < eff.length - 1 && eff[ups + 1] === "super") ups++
        let base = mountDir
        for (let u = 0; u <= ups; u++) base = base.includes("/") ? base.slice(0, base.lastIndexOf("/")) : ""
        emitUnder(base, eff.slice(1 + ups))
        return
      }
      // a relative path (no leading crate/self/super): a sibling module of the crate root or the
      // current module dir — the first segment is a module name.
      emitUnder(srcRoot, eff)
    }
    walk(root, (n) => {
      if (n.type === "mod_item") {
        // `mod a;` (no body) or `mod a {..}`: a file module declaration names `a.rs`/`a/mod.rs`.
        const name = n.childForFieldName?.("name")?.text ?? ""
        if (!name) return
        const body = childNodes(n).find((c) => c.type === "declaration_list")
        const atFileScope = !body || body !== undefined
        void atFileScope
        // a file module declared inside an inline module lives under that module's dir
        emitUnder(inlineMount(n).length > 0 ? `${modDir}/${inlineMount(n).join("/")}` : modDir, [String(name)])
        return
      }
      if (n.type === "use_declaration") {
        const txt = String(n.text ?? "")
        // the path spelling after `use ` up to `;` (strip `pub`, `use`, braces)
        let t = txt.replace(/^\s*(?:pub(?:\([^)]*\))?\s+)?use\s+/, "").replace(/;\s*$/, "").trim()
        const brace = t.indexOf("{")
        if (brace >= 0) {
          // `use crate::a::{b, c}`: the module prefix is the file
          t = t.slice(0, brace).trim()
          if (t.endsWith("::")) t = t.slice(0, -2)
          if (t.length > 0) handleUseOrMod(t, inlineMount(n))
          return
        }
        // `use a::b::c;` / `use a::b as c;`
        t = t.replace(/\s+as\s+[A-Za-z_][\w]*$/, "").trim()
        if (t.length === 0) return
        // the path may carry a nested `::self` (`use a::b::{self, c}`); drop a trailing ::self
        handleUseOrMod(t, inlineMount(n))
      }
    })
  }
  for (const spec of specs) {
    out.push({
      mechanism: "import-path",
      role: "imports",
      evidenceKind: "import-row",
      certainty: "declared",
      from: { kind: "file", name: filePath, file: filePath },
      to: { kind: "file", name: spec, file: spec },
      witness: `${lang} import ${JSON.stringify(spec)}`,
      sourceLanguage: lang,
    })
  }
  // JAVA-W5-X-11: one fact per plausible target extension; the pairing census keeps the real one.
  if (jvmImportSpecs.length > 0) {
    const segs = filePath.replace(/\\/g, "/").split("/").filter((x) => x.length > 0)
    const JVM_ROOTS: ReadonlyArray<ReadonlyArray<string>> = [
      ["src", "main", "java"], ["src", "main", "kotlin"], ["src", "main", "scala"], ["src", "main", "groovy"],
      ["src", "test", "java"], ["src", "test", "kotlin"], ["src", "test", "scala"], ["src", "test", "groovy"],
      ["src", "integrationTest", "java"], ["src", "it", "java"],
      ["java"], ["kotlin"], ["scala"], ["groovy"],
    ]
    let rootAt = -1
    let rootLen = 0
    for (let p = 0; p < segs.length; p++) {
      for (const root of JVM_ROOTS) {
        if (root.length > segs.length - p) continue
        let ok = true
        for (let i = 0; i < root.length; i++) if (segs[p + i] !== root[i]) { ok = false; break }
        if (ok && p + root.length > rootLen) { rootAt = p; rootLen = p + root.length }
      }
    }
    let rootPrefix = rootAt >= 0 ? segs.slice(0, rootAt + rootLen).join("/") : ""
    // JAVA-W5-X-19: a layout with no recognised JVM root but a `src` directory
    // (`src/com/acme/...`) is the evidence pass's `src/` fallback layout. Use the path
    // up to and including `src` as the shared root so both planes resolve it the same.
    let sharedRoot = false
    if (rootPrefix === "") {
      const srcAt = segs.lastIndexOf("src")
      if (srcAt >= 0) { rootPrefix = segs.slice(0, srcAt + 1).join("/"); sharedRoot = true }
    }
    if (rootPrefix !== "") {
      // A JVM import's class may live under a SIBLING language root (`src/main/kotlin` importing
      // `src/main/java`); each candidate root names its OWN language extension, and the SOURCE
      // language's own root is skipped (a same-family fact never links, so emitting its candidates
      // is dead weight). The pairing census keeps the one candidate that exists.
      const ROOT_LANG_EXT: Record<string, string> = { java: "java", kotlin: "kt", scala: "scala", groovy: "groovy" }
      const srcLangDir: Record<string, string> = { java: "java", kotlin: "kotlin", scala: "scala", groovy: "groovy" }
      const rootParts = rootPrefix.split("/")
      const lastSeg = rootParts[rootParts.length - 1] ?? ""
      const parentPrefix = rootParts.length > 1 && ROOT_LANG_EXT[lastSeg] !== undefined
        ? rootParts.slice(0, -1).join("/")
        : ""
      const candidates: Array<{ root: string; ext: string }> = []
      const addRoot = (root: string, ext: string): void => {
        if (root === "" || ext === "") return
        if (!candidates.some((c) => c.root === root && c.ext === ext)) candidates.push({ root, ext })
      }
      if (sharedRoot) {
        // shared root (`src/com/acme/...`): every language shares the same directory tree
        for (const [langDir, ext] of Object.entries(ROOT_LANG_EXT)) {
          if (langDir === srcLangDir[lang]) continue
          addRoot(rootPrefix, ext)
        }
      } else if (ROOT_LANG_EXT[lastSeg] !== undefined) {
        // the source's own root and its sibling language roots (skipping the source's own language)
        const siblingBase = parentPrefix !== "" ? `${parentPrefix}/` : ""
        for (const [langDir, ext] of Object.entries(ROOT_LANG_EXT)) {
          if (langDir === srcLangDir[lang]) continue
          addRoot(`${siblingBase}${langDir}`, ext)
        }
        // JAVA-W5-X-19: a TEST source root imports MAIN classes — Gradle/Maven put main
        // on the test classpath. `src/test/kotlin/com/acme/MainTest.kt` importing
        // `com.acme.Service` (declared in `src/main/java`) is the ordinary JUnit shape;
        // the old candidate list only searched sibling TEST roots, so such an import
        // resolved to nothing and the link was lost. Add the matching main roots.
        if (rootParts.includes("test") || rootParts.includes("integrationTest") || rootParts.includes("it")) {
          const mainParts = rootParts.slice()
          for (let i = mainParts.length - 1; i >= 0; i--) {
            if (mainParts[i] === "test" || mainParts[i] === "integrationTest" || mainParts[i] === "it") { mainParts[i] = "main"; break }
          }
          const mainBase = mainParts.slice(0, -1).join("/")
          for (const [langDir, ext] of Object.entries(ROOT_LANG_EXT)) {
            addRoot(`${mainBase !== "" ? mainBase + "/" : ""}${langDir}`, ext)
          }
        }
      } else {
        // JAVA-W5-X-19: a shared root (`src/com/acme/...`, no language directory) is a
        // real JVM layout (the evidence pass's `jvmPackageOfDir` strips `src/`), and a
        // flat `<lang>/com/acme` root with a single path segment. The old `else` branch
        // emitted ONLY the source language's own extension, so `src/com/acme/Use.kt`
        // importing `com.acme.Helper` (java) emitted no cross-language candidate at all.
        for (const [langDir, ext] of Object.entries(ROOT_LANG_EXT)) {
          if (langDir === srcLangDir[lang]) continue
          addRoot(rootPrefix, ext)
        }
      }
      // JAVA-W5-X-19: `rootPrefix` may end in a language dir (`java` when the file is
      // `src/main/java/...` — handled above) or be a flat `src`/`java` root. The
      // evidence pass's package rule (`jvmPackageOfDir`) is the arbiter; these candidate
      // paths are its spelling. `rootPrefix` for a matched root is the source root,
      // and for the shared/`src` layout it is that layout's directory prefix.
      for (const { spec, line } of jvmImportSpecs) {
        const rel = spec.split(".").join("/")
        for (const { root, ext } of candidates) {
          const target = `${root}/${rel}.${ext}`
          out.push({
            mechanism: "import-path",
            role: "imports",
            evidenceKind: "import-row",
            certainty: "declared",
            from: { kind: "file", name: filePath, file: filePath, line },
            to: { kind: "file", name: target, file: target },
            witness: `${lang} import ${JSON.stringify(spec)} -> ${target} (source-root package rule)`,
            line,
            sourceLanguage: lang,
          })
        }
      }
    }
  }
}
