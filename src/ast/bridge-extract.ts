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
    } else if (lang === "python") {
      extractPythonRoutesAndRequests(root, input.filePath, facts)
    } else if (lang === "dart") {
      extractDartChannels(root, input.filePath, facts)
    } else if (lang === "kotlin" || lang === "java") {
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
      if (routeMethods.has(prop) && /^(app|router|server|fastify|api|routes?)$/i.test(recv)) {
        const path = normalizeBridgeRoutePath(first)
        if (path) {
          const handler = lits.length > 1 ? lits[1]! : (kids[1] && childNodes(argNode!).length > 1 ? String(childNodes(argNode!)[1]?.text ?? "") : undefined)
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
    }
    if (calleeType === "identifier" && clientNames.has(calleeText)) {
      const path = normalizeBridgeRoutePath(first)
      if (path) {
        const method = "GET"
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
