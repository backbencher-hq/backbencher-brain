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
  type BridgeFact,
  type BridgeEndpoint,
} from "./bridge-contract"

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
 *  template/string in code IS a literal by the grammar, so this is safe. */
function stringLiterals(node: TSNode): string[] {
  const out: string[] = []
  walk(node, (n) => {
    if (n.type === "string" || n.type === "template_string" || n.type === "string_literal" ||
        n.type === "interpreted_string_literal" || n.type === "raw_string_literal" ||
        n.type === "line_string_literal" || n.type === "multi_line_string_literal" ||
        n.type === "string_content" || n.type === "concatenated_string" ||
        n.type === "verbatim_string_literal") {
      out.push(unquote(String(n.text ?? "")))
    }
  })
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
      extractTsDecoratorRoutes(root, input.filePath, facts)
      extractTsNodeAddonFacts(root, input.filePath, facts)
      extractTsGeneratedFacts(root, input.filePath, facts)
    } else if (lang === "python") {
      extractPythonRoutesAndRequests(root, input.filePath, facts)
    } else if (lang === "dart") {
      extractDartChannels(root, input.filePath, facts)
    } else if (lang === "java") {
      // JAVA (round-2 xl): one extractor that composes the class-level Spring/JAX-RS
      // prefix with the method-level route, emits JNI ABI facts, and reads Java HTTP clients.
      // The generic decorator extractor cannot compose the class prefix (it only sees the
      // method annotation) and skips `marker_annotation` nodes (`@GET`), and the FFI arm had no
      // Java side at all.
      extractJavaFacts(root, input.filePath, facts)
    } else if (lang === "kotlin") {
      extractKotlinChannels(root, input.filePath, lang, facts)
      extractDecoratorRoutes(root, input.filePath, lang, facts)
    } else if (lang === "swift") {
      extractSwiftChannels(root, input.filePath, facts)
    } else if (lang === "go") {
      extractGoRoutes(root, input.filePath, facts)
    } else if (lang === "c" || lang === "cpp") {
      extractCFunctions(root, input.filePath, lang, facts)
    } else if (lang === "csharp") {
      extractCSharpDllImport(root, input.filePath, facts)
      extractDecoratorRoutes(root, input.filePath, "csharp", facts)
    } else if (lang === "rust") {
      extractRustRoutes(root, input.filePath, facts)
      extractRustRequests(root, input.filePath, facts)
      extractRustSubprocess(root, input.filePath, facts)
      extractRustFfi(root, input.filePath, facts)
    }
    extractImportFacts(root, input.filePath, lang, facts)
  } catch {
    // A malformed tree yields no facts, not a failed index.
  }
  // Deduplicate: a nested call node repeats the same call text and would emit
  // the same fact twice. Key on the whole fact identity, not on text alone.
  const seen = new Set<string>()
  return facts.filter((f) => {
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
  const clientNames = new Set(["fetch", "axios", "ky", "got", "superagent"])
  const clientMembers = new Set(["get", "post", "put", "patch", "delete", "request"])

  walk(root, (node) => {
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
        /(?:Router|App|Server)$/.test(recv)
      if (routeMethods.has(prop) && serverRecv && hasHandlerArg) {
        const path = normalizeBridgeRoutePath(first)
        if (path) {
          // The HANDLER is the LAST argument (Express/Fastify/Koa: `(path, ...middleware, handler)`),
          // not the first identifier after the path — the first is middleware (JA-B05).
          const argKids = childNodes(argNode!)
          const lastArg = argKids[argKids.length - 1]
          const handlerText = lastArg ? String(lastArg.text ?? "").trim() : (lits.length > 1 ? lits[lits.length - 1]! : undefined)
          const handler = handlerText ? handlerText.replace(/[^A-Za-z0-9_$].*$/, "") : undefined
          out.push({
            mechanism: "http-contract",
            role: "defines",
            evidenceKind: "ast",
            certainty: "declared",
            from: { kind: "route", name: path, method: prop.toUpperCase(), file: filePath, line: node.startPosition?.row + 1 },
            to: { kind: "symbol", name: handler || "(anonymous)", file: filePath, line: node.startPosition?.row + 1 },
            contractKey: routeContractKey(prop, path) ?? undefined,
            witness: `route registration ${recv}.${prop}(${JSON.stringify(first)})`,
            line: node.startPosition?.row + 1,
          })
          return
        }
      }
      // --- Client request: fetch('/x') is an identifier callee, not a member ---
      if (clientMembers.has(prop) && /^(api|axios|client|http|service)$/i.test(recv)) {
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

  // Next.js route file convention: app/<segments>/route.ts exporting GET/POST...
  if (filePath.includes("/route.") && (filePath.startsWith("app/") || filePath.includes("/app/"))) {
    let rel = filePath
    const appIdx = rel.indexOf("app/")
    if (appIdx >= 0) rel = rel.slice(appIdx + 4)
    const noFile = rel.replace(/\/?route\.[a-z]+$/i, "")
    const segments = noFile.split("/").filter((s) => s.length > 0 && !(s.startsWith("(") && s.endsWith(")")))
    const normalized = "/" + segments.map((s) => {
      if (s.startsWith("[") && s.endsWith("]")) return s.startsWith("[...") ? "{*}" : "{}"
      return s
    }).join("/")
    const path = normalizeBridgeRoutePath(normalized)
    if (path) {
      walk(root, (n) => {
        if (n.type !== "function_declaration" && n.type !== "function") return
        const nameNode = childNodes(n).find((c) => c.type === "identifier")
        const name = String(nameNode?.text ?? "")
        const method = name.toUpperCase()
        if (!routeMethods.has(name.toLowerCase())) return
        out.push({
          mechanism: "http-contract",
          role: "defines",
          evidenceKind: "ast",
          certainty: "declared",
          from: { kind: "route", name: path, method, file: filePath, line: n.startPosition?.row + 1 },
          to: { kind: "symbol", name, file: filePath, line: n.startPosition?.row + 1 },
          contractKey: routeContractKey(method, path) ?? undefined,
          witness: `Next.js route handler export ${name} in ${filePath}`,
          line: n.startPosition?.row + 1,
        })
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

function extractJsPlatformChannels(root: TSNode, filePath: string, out: BridgeFact[]): void {
  // JS/TS has no Flutter platform channels in the Dart/Kotlin/Swift sense;
  // Electron/Tauri message channels are out of the first contract. Leave empty.
  void root
  void filePath
  void out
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
    for (const lit of lits) {
      if (!lit.includes(".") && !lit.includes("/")) continue
      const caller = enclosingFunctionName(node) ?? "(module)"
      out.push({
        mechanism: "subprocess",
        role: "spawns",
        evidenceKind: "ast",
        certainty: "declared",
        from: { kind: "symbol", name: caller, file: filePath, line: node.startPosition?.row + 1 },
        to: { kind: "file", name: lit, file: lit },
        witness: `${name}(${JSON.stringify(lit)})`,
        line: node.startPosition?.row + 1,
        targetLanguage: undefined,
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
  out.push({
    mechanism: "generated-code",
    role: "generates",
    evidenceKind: "marker-comment",
    certainty: "declared",
    from: { kind: "file", name: filePath, file: filePath },
    to: { kind: "file", name: schema, file: schema },
    contractKey: `gen:${schema}`,
    witness: `generated banner names source ${JSON.stringify(schema)}`,
    line: 1,
    sourceLanguage: "typescript",
  })
}

function extractPythonRoutesAndRequests(root: TSNode, filePath: string, out: BridgeFact[]): void {
  const routeNames = new Set(["route", "get", "post", "put", "patch", "delete"])
  const clientMethods = new Set(["get", "post", "put", "patch", "delete", "head", "options"])
  // Decorators: @app.route('/x', methods=['POST'])
  walk(root, (node) => {
    if (node.type === "decorated_definition") {
      const dec = childNodes(node).find((c) => c.type === "decorator")
      const fn = childNodes(node).find((c) => c.type === "function_definition" || c.type === "class_definition")
      if (!dec || !fn) return
      const call = childNodes(dec).find((c) => c.type === "call")
      if (!call) return
      const kids = childNodes(call)
      const attrNode = kids[0]
      if (!attrNode || attrNode.type !== "attribute") return
      const parts = childNodes(attrNode)
      const prop = String(parts[parts.length - 1]?.text ?? "")
      if (!routeNames.has(prop)) return
      const argList = kids[1]
      const lits = argList ? stringLiterals(argList) : []
      if (lits.length === 0) return
      const path = normalizeBridgeRoutePath(lits[0]!)
      if (!path) return
      let methods: string[] = []
      if (prop !== "route") methods = [prop.toUpperCase()]
      else methods = httpMethodsFromArgs(argList)
      if (methods.length === 0) methods = ["GET"]
      const handlerNode = childNodes(fn).find((c) => c.type === "identifier")
      const handler = String(handlerNode?.text ?? "")
      for (const method of methods) {
        out.push({
          mechanism: "http-contract",
          role: "defines",
          evidenceKind: "ast",
          certainty: "declared",
          from: { kind: "route", name: path, method, file: filePath, line: node.startPosition?.row + 1 },
          to: { kind: "symbol", name: handler, file: filePath, line: fn.startPosition?.row + 1 },
          contractKey: routeContractKey(method, path) ?? undefined,
          witness: `@${prop}(${JSON.stringify(lits[0])}) on ${handler}`,
          line: node.startPosition?.row + 1,
        })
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
      if (!clientMethods.has(prop) || !/^(requests|httpx|session|client|http)$/i.test(recv)) return
      const argList = kids[1]
      const lits = argList ? stringLiterals(argList) : []
      if (lits.length === 0) return
      const path = normalizeBridgeRoutePath(lits[0]!)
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
        witness: `${recv}.${prop}(${JSON.stringify(lits[0])})`,
        line: node.startPosition?.row + 1,
      })
    }
  })
}

function httpMethodsFromArgs(argList: TSNode): string[] {
  if (!argList) return []
  const out: string[] = []
  for (const kw of allChildren(argList)) {
    if (kw.type !== "keyword_argument") continue
    const kids = allChildren(kw)
    const name = String(kids[0]?.text ?? "")
    if (name !== "methods") continue
    const lit = String(kw.text ?? "")
    const eq = lit.indexOf("=")
    const rhs = eq >= 0 ? lit.slice(eq + 1) : ""
    for (const m of ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]) {
      if (rhs.toUpperCase().includes(m)) out.push(m)
    }
  }
  return out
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
  walk(root, (node) => {
    if (node.type !== "function_definition") return
    const fnDecl = childNodes(node).find((c) => c.type === "function_declarator")
    if (!fnDecl) return
    const nameNode = childNodes(fnDecl).find((c) => c.type === "identifier")
    const name = String(nameNode?.text ?? "")
    if (!name) return
    out.push({
      mechanism: "ffi",
      role: "binds",
      evidenceKind: "ast",
      certainty: "declared",
      from: { kind: "symbol", name, file: filePath, line: node.startPosition?.row + 1 },
      to: { kind: "external", name, file: filePath },
      contractKey: name,
      witness: `${lang} function definition ${name}`,
      line: node.startPosition?.row + 1,
      sourceLanguage: lang,
    })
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
      const name = String(methodName ?? "")
      if (!name) continue
      out.push({
        mechanism: "ffi",
        role: "binds",
        evidenceKind: "ast",
        certainty: "declared",
        from: { kind: "symbol", name, file: filePath, line: node.startPosition?.row + 1 },
        to: { kind: "external", name: library, file: filePath },
        contractKey: name,
        witness: `[DllImport(${JSON.stringify(library)})] on ${name}`,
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
    if (!t.startsWith("@") && !t.startsWith("[")) return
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
    // handler = the next declaration sibling (function/method)
    let sibling = node.parent ? childNodes(node.parent).find((c) => c.startPosition?.row > node.startPosition?.row) : undefined
    if (!sibling) sibling = node.nextSibling
    const handler = sibling ? String(sibling.text ?? "").match(/(?:fun|def|public|private|protected|static|async|void|\w+)\s+(\w+)\s*\(/)?.[1] ?? "" : ""
    out.push({
      mechanism: "http-contract",
      role: "defines",
      evidenceKind: "ast",
      certainty: "declared",
      from: { kind: "route", name: path, method, file: filePath, line: node.startPosition?.row + 1 },
      to: { kind: "symbol", name: handler || "(anonymous)", file: filePath, line: sibling?.startPosition?.row + 1 },
      contractKey: routeContractKey(method, path) ?? undefined,
      witness: `${lang} ${t.slice(0, 60)}`,
      line: node.startPosition?.row + 1,
      sourceLanguage: lang,
    })
  })
}

// ── JAVA: Spring/JAX-RS composed routes, JNI ABI, HTTP clients ───────────────

/** Java annotations on a declaration's `modifiers` child, as {name, literals}. */
function javaAnnotations(decl: TSNode): Array<{ name: string; literals: string[] }> {
  const out: Array<{ name: string; literals: string[] }> = []
  for (const m of childNodes(decl)) {
    if (m.type !== "modifiers") continue
    for (const a of childNodes(m)) {
      if (a.type !== "annotation" && a.type !== "marker_annotation") continue
      const txt = String(a.text ?? "").replace(/^@/, "")
      let i = 0
      while (i < txt.length) {
        const c = txt.charCodeAt(i)
        const ok = (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95 || c === 36
        if (!ok) break
        i++
      }
      out.push({ name: txt.slice(0, i), literals: stringLiterals(a) })
    }
  }
  return out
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
  // JAX-RS verb annotations; @Path alone is a subresource locator, not a route.
  const JAXRS_VERBS: Record<string, string> = {
    GET: "GET", POST: "POST", PUT: "PUT", DELETE: "DELETE", PATCH: "PATCH", HEAD: "HEAD", OPTIONS: "OPTIONS",
  }
  walk(root, (node) => {
    const t = String(node.type ?? "")
    if (t === "class_declaration" || t === "interface_declaration" || t === "enum_declaration" || t === "record_declaration" || t === "annotation_type_declaration") {
      const classAnns = javaAnnotations(node)
      let springPrefix = ""
      let jaxrsPrefix = ""
      for (const a of classAnns) {
        if (a.name === "RequestMapping" && a.literals.length > 0) springPrefix = a.literals[0]!
        if (a.name === "Path" && a.literals.length > 0) jaxrsPrefix = a.literals[0]!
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
        let method: string | null = null
        let path: string | null = null
        let isJaxRs = false
        for (const a of mAnns) {
          if (a.name in PREFIX_MAPPING && a.literals.length > 0) {
            method = PREFIX_MAPPING[a.name]!
            path = joinRoute(springPrefix, a.literals[0]!)
            break
          }
          if (a.name === "RequestMapping" && a.literals.length > 0) {
            method = "GET" // generic mapping: no verb literal to read statically
            path = joinRoute(springPrefix, a.literals[0]!)
            break
          }
        }
        if (!path) {
          // JAX-RS: a verb annotation + optional method @Path
          for (const a of mAnns) {
            if (a.name in JAXRS_VERBS) { method = JAXRS_VERBS[a.name]!; isJaxRs = true; break }
          }
          if (method) {
            let mp = ""
            for (const a of mAnns) {
              if (a.name === "Path" && a.literals.length > 0) { mp = a.literals[0]!; break }
            }
            path = joinRoute(jaxrsPrefix, mp)
          }
        }
        if (method && path) {
          const norm = normalizeBridgeRoutePath(path)
          if (norm) {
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
      if (!lit.startsWith("/")) continue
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

<<<<<<< /home/ishaq2321/mcp/backbencher-brain/.agents/worktrees/typescript-review-2026-12-26/validation/typescript-lane/review-2026-12-26/scratch/.ours-be.ts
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
=======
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
        // axum `#[route("/x", get)]`: method is the non-string identifier argument
        const kids = childNodes(inner)
        for (const k of kids) {
          const kt = String(k.text ?? "").trim().toLowerCase()
          if (kt in VERB_ATTRS) { method = VERB_ATTRS[kt]!; break }
        }
        if (!method) method = "GET"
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
}

/** Rust HTTP client requests from the AST: `reqwest::get("…")`, `ureq::get("…")`,
 *  `Client::new().get("…")`, `hyper::Client::new().request(uri)`, `surf::get`, plus a
 *  `.get("…")` chained on a client-shaped receiver. The literal must be a URL/path
 *  literal in a call argument; `reqwest::get` is the common generated-client shape. */
function extractRustRequests(root: TSNode, filePath: string, out: BridgeFact[]): void {
  const CLIENT_FNS = new Set(["get", "post", "put", "delete", "patch"])
  walk(root, (node) => {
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
      const f = fn.childForFieldName?.("field")?.text ?? ""
      const v = String(fn.childForFieldName?.("value")?.text ?? "")
      if (CLIENT_FNS.has(String(f)) && /(?:reqwest|ureq|surf|hyper|Client::new|client)/i.test(v)) { method = String(f).toUpperCase(); ok = true }
    }
    if (!ok || !method) return
    const args = kids[kids.length - 1]
    const lits = args ? stringLiterals(args) : []
    if (lits.length === 0) return
    const path = normalizeBridgeRoutePath(lits[0]!)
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
      witness: `rust ${fnText}(${JSON.stringify(lits[0])})`,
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
>>>>>>> /home/ishaq2321/mcp/backbencher-brain/.agents/worktrees/typescript-review-2026-12-26/validation/typescript-lane/review-2026-12-26/scratch/.theirs-be.ts
    }
  })
}

/** File-level imports that resolve to a project file (import-path). The target
 *  is resolved later by the shared pairing/read layer using the file index; here
 *  we record the specifier and the fact with kind "imports". */
function extractImportFacts(root: TSNode, filePath: string, lang: string, out: BridgeFact[]): void {
  const extOk = (spec: string): boolean => /\.(py|js|jsx|ts|tsx|mjs|cjs|dart|kt|java|swift|c|cc|cpp|h|hpp|go|rs|rb|php|cs)$/.test(spec) || spec.startsWith("./") || spec.startsWith("../")
  const specs: string[] = []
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
    walk(root, (n) => {
      if (n.type !== "import_from_statement") return
      const rel = childNodes(n).find((c) => c.type === "relative_import" || c.type === "dotted_name" || c.type === "import_prefix")
      const txt = String(rel?.text ?? "")
      if (txt.startsWith(".")) specs.push(txt.replace(/\./g, "/") + ".py")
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
}
