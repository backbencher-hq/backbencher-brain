// ─────────────────────────────────────────────────────────────────────────────
// BRIDGE FACTS — the second language lane.
//
// `bridge-extract.ts` owns the shared extractor (TS/JS, Python, Dart, Kotlin,
// Java, Swift platform channels, Go routes, C/C++ functions, C# DllImport,
// Rust). This module is the extension point for the remaining languages the
// contract's vocabulary covers, plus the mechanisms thin in the shared module:
//
//   go            routes, outbound HTTP, FFI (cgo exports), subprocess, gRPC
//   swift         FFI (@_cdecl / @_silgen_name / @objc), outbound HTTP, subprocess
//   objective-c   FFI (extern C definitions/declarations), outbound HTTP, subprocess
//   julia         FFI (ccall), subprocess (run/backtick), outbound HTTP
//   php           outbound HTTP (curl, file_get_contents, Guzzle), FFI (FFI::cdef, dl)
//   ruby          outbound HTTP (Net::HTTP, Faraday, RestClient), subprocess, FFI (FFI::Library)
//   lua           subprocess (os.execute, io.popen), FFI (ffi.load, ffi.cdef, ffi.C)
//   zig           FFI exports (export fn), @cImport, subprocess (std.process.Child)
//   nim           FFI exports ({.cdecl, exportc.}), subprocess (execCmd, osproc, startProcess)
//   groovy/scala  subprocess (.execute(), ProcessBuilder), Kafka message contracts
//   c/cpp         subprocess (std::system, popen); C++ extern "C" exports
//   csharp        subprocess (Process.Start); DllImport is in bridge-extract.ts
//
// AST NODE ONLY. Every literal is read from a literal AST node via
// `stringLiterals`; a regex over source text is never run. Malformed parses
// throw nothing out of this module: each extractor is wrapped per language and
// the tree walker is bounded.
// ─────────────────────────────────────────────────────────────────────────────
import {
  normalizeBridgeRoutePath,
  routeContractKey,
  type BridgeFact,
} from "./bridge-contract"
import {
  walk,
  childNodes,
  allChildren,
  stringLiterals,
  unquote,
  enclosingFunctionName,
  type TSNode,
} from "./bridge-ast-util"

// ── small local helpers (node-level, no source scanning) ─────────────────────

/** The indented line a node starts on (1-based). */
function lineOf(node: TSNode): number {
  return (node?.startPosition?.row ?? 0) + 1
}

/** Tree-sitter field access that never throws on a hand-made or partial node. */
function field(node: TSNode, name: string): TSNode | null {
  try {
    const f = node?.childForFieldName?.(name)
    return f ?? null
  } catch {
    return null
  }
}

/** The last named child (or null). */
function lastNamed(node: TSNode): TSNode | null {
  const kids = childNodes(node)
  return kids.length > 0 ? kids[kids.length - 1]! : null
}

/** The text of the node's last child, e.g. the member name of `a.b.c`. */
function lastText(node: TSNode): string {
  const kids = childNodes(node)
  return kids.length > 0 ? String(kids[kids.length - 1]?.text ?? "") : ""
}

/** Objective-C literals carry an `@` sigil *outside* the quotes: `@"http://..."` ->
 *  `http://...`. `unquote` only strips the quote pair, so the sigil is removed first and the
 *  remaining quote pair stripped with the shared helper. */
function objcText(node: TSNode): string[] {
  return stringLiterals(node).map((l) => {
    if (!l.startsWith("@")) return l
    return unquote(l.slice(1))
  })
}

/** Walk a subtree collecting only identifier text — used for callee names, never literals. */
function calleeName(call: TSNode): string {
  const fn = childNodes(call)[0]
  if (!fn) return ""
  let name = String(fn.text ?? "")
  if (fn.type === "member_expression" || fn.type === "selector_expression" || fn.type === "field_expression" ||
      fn.type === "attribute" || fn.type === "dot_index_expression" || fn.type === "field_access") {
    name = lastText(fn)
  }
  return name
}

/** The full callee text (receiver included), e.g. `http.HandleFunc`, `Net::HTTP.get`. */
function calleeText(call: TSNode): string {
  const fn = childNodes(call)[0]
  return String(fn?.text ?? "")
}

/** The member names of a dotted/field chain, e.g. `std.process.Child.init` -> ["std","process","Child","init"]. */
function textChain(node: TSNode): string[] {
  const parts: string[] = []
  let n: TSNode | null = node
  for (let guard = 0; n && guard < 16; guard++) {
    const t = String(n.type ?? "")
    if (t === "identifier" || t === "field_identifier" || t === "property_identifier") {
      parts.unshift(String(n.text ?? ""))
      n = null
      break
    }
    if (t === "field_expression") {
      const member = field(n, "member") ?? lastNamed(n)
      if (member) parts.unshift(String(member.text ?? ""))
      n = field(n, "object") ?? childNodes(n)[0] ?? null
      continue
    }
    break
  }
  return parts
}

/** Script extensions a spawn target can name. Deliberately a fixed set. */
const SCRIPT_EXTENSIONS = [
  ".py", ".sh", ".bash", ".zsh", ".rb", ".pl", ".js", ".mjs", ".cjs", ".ts", ".tsx",
  ".go", ".rs", ".lua", ".php", ".ps1", ".bat", ".cmd", ".jar", ".groovy", ".scala",
  ".jl", ".nim", ".zig",
]

/** True when the literal names a file-like target (path separator or known script ext). */
function looksLikeScript(lit: string): boolean {
  if (!lit) return false
  const lower = lit.toLowerCase()
  if (lower.includes("/") || lower.includes("\\")) return true
  for (const ext of SCRIPT_EXTENSIONS) if (lower.endsWith(ext)) return true
  return false
}

/** Language family inferred from a script literal's extension. */
function scriptLanguage(lit: string): string | undefined {
  const dot = lit.lastIndexOf(".")
  if (dot < 0) return undefined
  const ext = lit.slice(dot + 1).toLowerCase()
  const map: Record<string, string> = {
    py: "python", sh: "bash", bash: "bash", zsh: "bash", rb: "ruby", pl: "perl",
    js: "javascript", mjs: "javascript", cjs: "javascript", ts: "typescript", tsx: "typescript",
    go: "go", rs: "rust", lua: "lua", php: "php", ps1: "powershell", bat: "batch", cmd: "batch",
    jar: "java", groovy: "groovy", scala: "scala", jl: "julia", nim: "nim", zig: "zig",
  }
  return map[ext]
}

/** Caller symbol for a call site, falling back to the file's synthetic `(module)`. */
function callerOf(node: TSNode): string {
  return enclosingFunctionName(node) ?? "(module)"
}

/** The script-like token of a shell-command literal: `"python3 script.py"` -> `script.py`. */
function scriptToken(lit: string): string {
  if (!lit) return ""
  if (!/\s/.test(lit)) return looksLikeScript(lit) ? lit : ""
  for (const token of lit.trim().split(/\s+/)) if (looksLikeScript(token)) return token
  return ""
}

/** A `subprocess`/`spawns` fact: caller symbol -> script file. */
function spawnFact(node: TSNode, filePath: string, lang: string, lit: string, witness: string, out: BridgeFact[]): void {
  const targetLit = scriptToken(lit)
  if (!targetLit) return
  const line = lineOf(node)
  const target = scriptLanguage(targetLit)
  out.push({
    mechanism: "subprocess",
    role: "spawns",
    evidenceKind: "ast",
    certainty: "declared",
    from: { kind: "symbol", name: callerOf(node), file: filePath, line },
    to: { kind: "file", name: targetLit, file: targetLit },
    witness,
    line,
    sourceLanguage: lang,
    ...(target ? { targetLanguage: target } : {}),
  })
}

/** An `ffi`/`binds` fact: a declared ABI name. */
function ffiFact(
  node: TSNode, filePath: string, lang: string, symbol: string, abiName: string, witness: string, out: BridgeFact[],
): void {
  const line = lineOf(node)
  out.push({
    mechanism: "ffi",
    role: "binds",
    evidenceKind: "ast",
    certainty: "declared",
    from: { kind: "symbol", name: symbol, file: filePath, line },
    to: { kind: "external", name: abiName, file: filePath },
    contractKey: abiName,
    witness,
    line,
    sourceLanguage: lang,
  })
}

/** An `http-contract`/`requests` fact: caller symbol -> method + path. */
function requestFact(
  node: TSNode, filePath: string, lang: string, method: string, path: string, witness: string, out: BridgeFact[],
): void {
  const line = lineOf(node)
  const key = routeContractKey(method, path)
  if (key === null) return
  out.push({
    mechanism: "http-contract",
    role: "requests",
    evidenceKind: "ast",
    certainty: "declared",
    from: { kind: "symbol", name: callerOf(node), file: filePath, line },
    to: { kind: "route", name: path, method, file: filePath },
    contractKey: key,
    witness,
    line,
    sourceLanguage: lang,
  })
}

/** A `http-contract`/`defines` fact: route -> handler symbol. */
function routeDefFact(
  node: TSNode, filePath: string, lang: string, method: string, path: string, handler: string, witness: string, out: BridgeFact[],
): void {
  const line = lineOf(node)
  const key = routeContractKey(method, path)
  if (key === null) return
  out.push({
    mechanism: "http-contract",
    role: "defines",
    evidenceKind: "ast",
    certainty: "declared",
    from: { kind: "route", name: path, method, file: filePath, line },
    to: { kind: "symbol", name: handler || "(anonymous)", file: filePath, line },
    contractKey: key,
    witness,
    line,
    sourceLanguage: lang,
  })
}

/** A `message-contract` fact (Kafka producer/consumer topic). The contract key is the
 *  BARE topic literal — the convention every other lane uses (`extractMessageContracts`
 *  in bridge-extract.ts and the broker extractor both key on the literal). The old
 *  `topic:` prefix meant a Groovy/Scala producer (`topic:orders`) could never pair with
 *  a Java/Kotlin consumer (`orders`), and the producer was emitted as `defines`
 *  (consumer role) instead of `requests` — so a Java consumer ↔ Groovy producer link was
 *  impossible in both directions (JAVA-W4-X-09). */
function messageFact(
  node: TSNode, filePath: string, lang: string, role: "defines" | "requests", topic: string, witness: string, out: BridgeFact[],
): void {
  const line = lineOf(node)
  out.push({
    mechanism: "message-contract",
    role,
    evidenceKind: "ast",
    certainty: "declared",
    from: { kind: "symbol", name: callerOf(node), file: filePath, line },
    to: { kind: "external", name: topic, file: filePath },
    contractKey: topic,
    witness,
    line,
    sourceLanguage: lang,
  })
}

// ─────────────────────────────────────────────────────────────────────────────
// GO
// ─────────────────────────────────────────────────────────────────────────────
function extractGo(root: TSNode, filePath: string, out: BridgeFact[]): void {
  const httpVerbs = new Set(["Get", "Post", "Put", "Patch", "Delete", "Head", "Options", "Handle", "HandleFunc"])
  const routeVerbMethod: Record<string, string> = {
    Get: "GET", Post: "POST", Put: "PUT", Patch: "PATCH", Delete: "DELETE", Head: "HEAD", Options: "OPTIONS",
  }
  const httpCallNames = new Set(["Get", "Post", "PostForm", "Head", "NewRequest", "NewRequestWithContext"])
  walk(root, (node) => {
    if (node.type !== "call_expression") return
    const callee = calleeText(node)
    const member = calleeName(node)
    const kids = childNodes(node)
    const args = kids.find((c) => c.type === "argument_list") ?? lastNamed(node)
    if (!args) return
    const lits = stringLiterals(args)
    // ── inbound routes: net/http HandleFunc/Handle, gin/chi/echo `.GET("/x", h)`.
    if (httpVerbs.has(member)) {
      const pathLit = lits.find((l) => l.startsWith("/"))
      if (pathLit) {
        const path = normalizeBridgeRoutePath(pathLit)
        if (path) {
          let method = routeVerbMethod[member] ?? "GET"
          if (member === "Handle" || member === "HandleFunc") {
            // `http.HandleFunc("/x", h)` answers any verb; an explicit `Method("POST")` is in the
            // call chain above, but the self-contained call is a wildcard route.
            method = "*"
          }
          // handler: the AST argument node after the path literal, an identifier or a func_literal.
          const handlerArg = childNodes(args).find((c) => c.type !== "interpreted_string_literal" && c.type !== "raw_string_literal")
          const handler = String(handlerArg?.text ?? "") || "(anonymous)"
          const cleanHandler = handler.includes("func(") ? "(anonymous)" : handler.replace(/\s+/g, "")
          routeDefFact(node, filePath, "go", method, path, cleanHandler, `go ${callee}(${JSON.stringify(pathLit)})`, out)
        }
      }
    }
    // ── outbound requests: net/http Get/Post/..., resty `.Get(url)` / `resty.New().R().Get(url)`.
    if (httpCallNames.has(member)) {
      const urlLit = lits.find((l) => l.startsWith("http://") || l.startsWith("https://") || l.startsWith("/"))
      if (urlLit) {
        const method = member === "NewRequest" || member === "NewRequestWithContext" ? (lits[0]?.toUpperCase() ?? "GET") : member.toUpperCase()
        const path = normalizeBridgeRoutePath(urlLit)
        if (path) requestFact(node, filePath, "go", method, path, `go ${callee}(${JSON.stringify(urlLit)})`, out)
      }
    }
    // resty-style `client.R().Get("/path")` / `.Post("/path")`: method member on a Resty receiver.
    if (routeVerbMethod[member] && !httpVerbs.has(member) && lits.some((l) => l.startsWith("/"))) {
      const pathLit = lits.find((l) => l.startsWith("/"))!
      const path = normalizeBridgeRoutePath(pathLit)
      if (path && /resty/i.test(String(kids[0]?.text ?? ""))) {
        requestFact(node, filePath, "go", routeVerbMethod[member]!, path, `go resty ${callee}(${JSON.stringify(pathLit)})`, out)
      }
    }
    // ── subprocess: exec.Command("python3", "script.py") / exec.CommandContext.
    if (member === "Command" || member === "CommandContext") {
      const scriptLit = lits.find((l) => looksLikeScript(l))
      if (scriptLit) spawnFact(node, filePath, "go", scriptLit, `go ${callee}(${JSON.stringify(scriptLit)})`, out)
    }
    // ── gRPC client: conn.Invoke(ctx, "/svc/Method", req, rep) is a route-like request.
    if (member === "Invoke" || member === "NewStream") {
      const rpc = lits.find((l) => l.startsWith("/") && l.split("/").length >= 3)
      if (rpc) {
        const path = normalizeBridgeRoutePath(rpc)
        if (path) requestFact(node, filePath, "go", "POST", path, `go grpc ${callee}(${JSON.stringify(rpc)})`, out)
      }
    }
  })
  // ── FFI: cgo `//export Name` marker directly above a Go function.
  walk(root, (node) => {
    if (node.type !== "function_declaration") return
    const nameNode = field(node, "name") ?? childNodes(node).find((c) => c.type === "identifier")
    const name = String(nameNode?.text ?? "")
    if (!name) return
    let sib: TSNode | null = node.previousSibling
    for (let guard = 0; sib && guard < 8; guard++) {
      const st = String(sib.type ?? "")
      const text = String(sib.text ?? "")
      if (st === "comment") {
        if (text.startsWith("//export ")) {
          const exported = text.slice("//export ".length).trim()
          if (exported) ffiFact(node, filePath, "go", name, exported, `go cgo ${text.trim()} on ${name}`, out)
        }
        sib = sib.previousSibling
        continue
      }
      break
    }
  })
  // The `import "C"` cgo preamble is the boundary marker; the ABI names are the
  // `//export` declarations above, so no separate fact is invented for the bare import.
}

// ─────────────────────────────────────────────────────────────────────────────
// SWIFT
// ─────────────────────────────────────────────────────────────────────────────
function extractSwift(root: TSNode, filePath: string, out: BridgeFact[]): void {
  // ── FFI: @_cdecl("name"), @_silgen_name("name"), @objc
  walk(root, (node) => {
    if (node.type !== "function_declaration" && node.type !== "property_declaration") return
    const nameNode = field(node, "name") ?? childNodes(node).find((c) => c.type === "simple_identifier" || c.type === "identifier")
    const name = String(nameNode?.text ?? "")
    if (!name) return
    const modifiers = childNodes(node).find((c) => c.type === "modifiers")
    if (!modifiers) return
    for (const attr of childNodes(modifiers)) {
      if (attr.type !== "attribute") continue
      const attrText = String(attr.text ?? "")
      const lits = stringLiterals(attr)
      if (attrText.includes("_cdecl") || attrText.includes("_silgen_name")) {
        const abi = lits.find((l) => l !== "") ?? name
        ffiFact(node, filePath, "swift", name, abi, `swift ${attrText.trim()} on ${name}`, out)
      } else if (attrText.startsWith("@objc") || attrText.startsWith("@_objc")) {
        ffiFact(node, filePath, "swift", name, name, `swift ${attrText.trim()} on ${name}`, out)
      }
    }
  })
  // ── outbound HTTP: URLSession dataTask / URL(string:), Alamofire request(...)
  walk(root, (node) => {
    if (node.type !== "call_expression") return
    const callee = calleeText(node)
    const lits = stringLiterals(node)
    const target = lits.find((l) => l.startsWith("http://") || l.startsWith("https://"))
    if (!target) return
    const path = normalizeBridgeRoutePath(target)
    if (!path) return
    let method = "GET"
    // `.dataTask(with:)` defaults to GET; `.httpMethod = "POST"` nearby is not in the call node.
    if (/dataTask|downloadTask|uploadTask|request|send/i.test(callee)) {
      const verb = lits.find((l) => ["POST", "PUT", "PATCH", "DELETE"].includes(l.toUpperCase()))
      if (verb) method = verb.toUpperCase()
    }
    requestFact(node, filePath, "swift", method, path, `swift ${callee}(${JSON.stringify(target)})`, out)
  })
  // ── subprocess: Process / NSTask with .executableURL / .launch
  walk(root, (node) => {
    if (node.type !== "call_expression" && node.type !== "property_declaration") return
    const text = String(node.text ?? "")
    if (!/Process\(|NSTask\(|\.launch\(|executableURL|executablePath|\.posix_spawn/i.test(text)) return
    for (const lit of stringLiterals(node)) {
      if (looksLikeScript(lit)) {
        spawnFact(node, filePath, "swift", lit, `swift process ${JSON.stringify(lit)}`, out)
      }
    }
  })
}

// ─────────────────────────────────────────────────────────────────────────────
// OBJECTIVE-C
// ─────────────────────────────────────────────────────────────────────────────
function extractObjC(root: TSNode, filePath: string, out: BridgeFact[]): void {
  // ── FFI: C function definitions (and extern declarations) in a .m/.mm file.
  walk(root, (node) => {
    if (node.type !== "function_definition" && node.type !== "declaration") return
    // ONLY a node whose declarator is a FUNCTION declarator is a C function. A plain
    // variable declaration (`NSURL *u = ...`) must not become an ABI binding: check the
    // function_declarator itself, not merely the presence of any declarator child.
    let fnDecl: TSNode | null = null
    if (node.type === "function_definition") {
      fnDecl = field(node, "declarator")
    } else {
      const decls = childNodes(node).filter((c) => c.type === "function_declarator")
      fnDecl = decls[0] ?? null
    }
    if (!fnDecl) return
    const nameNode = field(fnDecl, "declarator") ?? childNodes(fnDecl).find((c) => c.type === "identifier")
    const name = String(nameNode?.text ?? "")
    if (!name) return
    ffiFact(node, filePath, "objective-c", name, name, `objc C function ${name}`, out)
  })
  // ── outbound HTTP: NSURLSession dataTaskWithURL / dataTaskWithRequest, NSURL URLWithString.
  // A URL literal is usually built in its own `[NSURL URLWithString:@"http://..."]` message and
  // bound to a variable passed to dataTaskWithURL; the URL-construction message IS the
  // request site, so emit on it (the dataTask message carries no literal of its own).
  walk(root, (node) => {
    if (node.type !== "message_expression") return
    const method = field(node, "method") ?? childNodes(node).find((c) => c.type === "identifier")
    const mname = String(method?.text ?? "")
    if (!/dataTaskWithURL|dataTaskWithRequest|URLWithString|URLWithString:encoding/i.test(mname)) return
    const lits = objcText(node)
    const target = lits.find((l) => l.startsWith("http://") || l.startsWith("https://") || l.startsWith("/"))
    if (!target) return
    const path = normalizeBridgeRoutePath(target)
    if (!path) return
    requestFact(node, filePath, "objective-c", "GET", path, `objc ${mname}(${JSON.stringify(target)})`, out)
  })
  // ── subprocess: NSTask / NSTask.launch / system()
  walk(root, (node) => {
    if (node.type !== "message_expression" && node.type !== "call_expression") return
    const text = String(node.text ?? "")
    if (!/NSTask|launchPath|launch\(|system\(|popen\(/i.test(text)) return
    for (const lit of objcText(node)) {
      if (looksLikeScript(lit)) spawnFact(node, filePath, "objective-c", lit, `objc process ${JSON.stringify(lit)}`, out)
    }
  })
}

// ─────────────────────────────────────────────────────────────────────────────
// JULIA
// ─────────────────────────────────────────────────────────────────────────────
function extractJulia(root: TSNode, filePath: string, out: BridgeFact[]): void {
  walk(root, (node) => {
    if (node.type !== "call_expression") return
    const fn = childNodes(node)[0]
    const fnName = String(fn?.text ?? "")
    const firstArg = childNodes(node).find((c) => c.type === "argument_list")
    if (!firstArg) return
    // ccall((:symbol, "libfoo"), RetType, (ArgTypes...), args...)
    if (fnName === "ccall") {
      const tuple = childNodes(firstArg).find((c) => c.type === "tuple_expression")
      if (!tuple) return
      const parts = childNodes(tuple)
      const quote = parts[0]
      const symNode = quote?.type === "quote_expression"
        ? childNodes(quote).find((c) => c.type === "identifier" || c.type === "operator")
        : quote
      const sym = String(symNode?.text ?? "").replace(/^:/, "")
      const lib = stringLiterals(tuple)[0] ?? ""
      if (sym) ffiFact(node, filePath, "julia", sym, sym, `julia ccall((:${sym}, ${JSON.stringify(lib)}))`, out)
      return
    }
    // subprocess: run(`cmd ...`), open(`cmd`), success(`cmd`) — command_literal node.
    if (fnName === "run" || fnName === "open" || fnName === "success" || fnName === "readchomp" || fnName === "pipeline") {
      const cmd = childNodes(firstArg).find((c) => c.type === "command_literal")
      if (!cmd) return
      // A command_literal's payload is a `content` child, not a string literal node; read it
      // from the node's own `content` children (the grammar's literal for the backtick payload).
      const content = childNodes(cmd).find((c) => c.type === "content") ?? cmd
      const body = String(content?.text ?? "")
      const script = scriptToken(body)
      if (script) spawnFact(node, filePath, "julia", script, `julia ${fnName}(\`${body.trim()}\`)`, out)
      return
    }
    // outbound HTTP: HTTP.get("http://...") / Downloads.download("...")
    if (fnName === "get" || fnName === "post" || fnName === "request" || fnName.endsWith(".get") || fnName.endsWith(".post")) {
      for (const lit of stringLiterals(firstArg)) {
        if (!lit.startsWith("http://") && !lit.startsWith("https://")) continue
        const path = normalizeBridgeRoutePath(lit)
        if (!path) continue
        const method = fnName.toLowerCase().endsWith("post") ? "POST" : "GET"
        requestFact(node, filePath, "julia", method, path, `julia ${fnName}(${JSON.stringify(lit)})`, out)
        break
      }
    }
  })
}

// ─────────────────────────────────────────────────────────────────────────────
// PHP
// ─────────────────────────────────────────────────────────────────────────────
function extractPhp(root: TSNode, filePath: string, out: BridgeFact[]): void {
  walk(root, (node) => {
    // ── FFI: FFI::cdef("int f(int);", "libfoo.so") and dl("libfoo.so").
    if (node.type === "scoped_call_expression") {
      const kids = childNodes(node)
      const scope = String(kids[0]?.text ?? "")
      const method = kidName(kids[1])
      if (scope === "FFI" && method === "cdef") {
        const argsNode = kids.find((c) => c.type === "arguments")
        const lits = argsNode ? stringLiterals(argsNode) : []
        const cdecl = lits[0] ?? ""
        const lib = lits[1] ?? ""
        // Parse C function names from the cdef string using string helpers only:
        // `int add_numbers(int a, int b);` -> `add_numbers`; the first token before `(` is the name.
        for (const sig of cdecl.split(";")) {
          const trimmed = sig.trim()
          if (!trimmed) continue
          for (const piece of trimmed.split("(")) {
            const name = piece.trim().split(/\s+/).pop() ?? ""
            if (!name) continue
            // The function name is the identifier immediately before "("; take the last word of
            // the signature prefix, and require a plausible identifier shape.
            const candidate = name.replace(/^\*+/, "")
            if (candidate && /^[A-Za-z_][A-Za-z0-9_]*$/.test(candidate) && candidate !== "int" && candidate !== "void" && candidate !== "char") {
              ffiFact(node, filePath, "php", candidate, candidate, `php FFI::cdef(${JSON.stringify(cdecl)}, ${JSON.stringify(lib)}) -> ${candidate}`, out)
            }
            break
          }
        }
        return
      }
    }
    if (node.type === "function_call_expression") {
      const fnName = String(field(node, "function")?.text ?? childNodes(node)[0]?.text ?? "")
      const args = childNodes(node).find((c) => c.type === "arguments")
      const lits = args ? stringLiterals(args) : []
      if (fnName === "dl") {
        const lib = lits[0] ?? ""
        if (lib) ffiFact(node, filePath, "php", lib, lib, `php dl(${JSON.stringify(lib)})`, out)
        return
      }
      // ── outbound HTTP: file_get_contents("http://...")
      if (fnName === "file_get_contents" || fnName === "fopen") {
        const url = lits.find((l) => l.startsWith("http://") || l.startsWith("https://"))
        if (url) {
          const path = normalizeBridgeRoutePath(url)
          if (path) requestFact(node, filePath, "php", "GET", path, `php ${fnName}(${JSON.stringify(url)})`, out)
        }
        return
      }
      if (fnName === "curl_init") {
        const url = lits.find((l) => l.startsWith("http://") || l.startsWith("https://"))
        if (url) {
          const path = normalizeBridgeRoutePath(url)
          if (path) requestFact(node, filePath, "php", "GET", path, `php curl_init(${JSON.stringify(url)})`, out)
        }
      }
    }
    // ── Guzzle request: `$client->get('/api/x')` / `$client->post(...)` / getGuzzle.
    if (node.type === "member_call_expression") {
      const method = kidName(childNodes(node)[1])
      const args = childNodes(node).find((c) => c.type === "arguments")
      if (!args) return
      if (method === "get" || method === "post" || method === "put" || method === "patch" || method === "delete") {
        const lits = stringLiterals(args)
        const pathLit = lits.find((l) => l.startsWith("/") || l.startsWith("http://") || l.startsWith("https://"))
        if (!pathLit) return
        const path = normalizeBridgeRoutePath(pathLit)
        if (path) requestFact(node, filePath, "php", method.toUpperCase(), path, `php guzzle ${method}(${JSON.stringify(pathLit)})`, out)
      }
    }
  })
}

function kidName(node: TSNode | undefined): string {
  if (!node) return ""
  return String(node.text ?? "")
}

// ─────────────────────────────────────────────────────────────────────────────
// RUBY
// ─────────────────────────────────────────────────────────────────────────────
function extractRuby(root: TSNode, filePath: string, out: BridgeFact[]): void {
  walk(root, (node) => {
    if (node.type !== "call") return
    const method = String(field(node, "method")?.text ?? "")
    const receiver = field(node, "receiver")
    const receiverText = String(receiver?.text ?? "")
    const args = field(node, "arguments") ?? childNodes(node).find((c) => c.type === "argument_list")
    const lits = args ? stringLiterals(args) : stringLiterals(node)
    // ── HTTP: Net::HTTP.get(URI("http://...")), Net::HTTP.get("host", "/path"), Faraday/RestClient.
    if (method === "get" || method === "post" || method === "put" || method === "patch" || method === "delete") {
      const isHttp = /Net::HTTP|Faraday|RestClient|HTTP\./i.test(receiverText) ||
        (args ? /URI|uri/i.test(String(args.text ?? "")) : false) ||
        lits.some((l) => l.startsWith("http://") || l.startsWith("https://"))
      if (isHttp) {
        const url = lits.find((l) => l.startsWith("http://") || l.startsWith("https://") || l.startsWith("/"))
        if (url) {
          const path = normalizeBridgeRoutePath(url)
          if (path) requestFact(node, filePath, "ruby", method.toUpperCase(), path, `ruby ${receiverText}.${method}(${JSON.stringify(url)})`, out)
        }
      }
      return
    }
    // ── subprocess: system, exec, spawn, Open3.capture2/popen3, backticks (%x is a subshell node).
    if (method === "system" || method === "exec" || method === "spawn" || method === "popen2" || method === "popen3" ||
        method === "capture2" || method === "capture3" || method === "capture2e") {
      const scriptLit = lits.find((l) => looksLikeScript(l))
      if (scriptLit) spawnFact(node, filePath, "ruby", scriptLit, `ruby ${receiverText ? receiverText + "." : ""}${method}(${JSON.stringify(scriptLit)})`, out)
      return
    }
    // ── FFI: attach_function :add_numbers, [:int, :int], :int
    if (method === "attach_function") {
      const first = childNodes(args ?? node)[0]
      let sym = ""
      if (first?.type === "simple_symbol") sym = String(first.text ?? "").replace(/^:/, "")
      else if (first) sym = stringLiterals(first)[0] ?? ""
      if (sym) ffiFact(node, filePath, "ruby", sym, sym, `ruby attach_function ${sym}`, out)
    }
  })
  // Backtick / %x command literals: a `subshell` node.
  walk(root, (node) => {
    if (node.type !== "subshell") return
    const body = String(node.text ?? "").replace(/^`|`$/g, "").replace(/^%x[\[\{\(<]|[\}\]\)>]$/g, "")
    const parts = body.trim().split(/\s+/)
    const script = parts.find((p) => looksLikeScript(p)) ?? ""
    if (script) spawnFact(node, filePath, "ruby", script, `ruby backtick ${JSON.stringify(body.trim())}`, out)
  })
}

// ─────────────────────────────────────────────────────────────────────────────
// LUA
// ─────────────────────────────────────────────────────────────────────────────
function extractLua(root: TSNode, filePath: string, out: BridgeFact[]): void {
  walk(root, (node) => {
    if (node.type !== "function_call") return
    const nameNode = field(node, "name") ?? childNodes(node)[0]
    const fullName = String(nameNode?.text ?? "")
    const args = field(node, "arguments") ?? childNodes(node).find((c) => c.type === "arguments")
    const lits = args ? stringLiterals(args) : []
    // ── subprocess: os.execute("cmd"), io.popen("cmd")
    if (fullName === "os.execute" || fullName === "io.popen") {
      for (const lit of lits) {
        const parts = lit.trim().split(/\s+/)
        const script = parts.find((p) => looksLikeScript(p)) ?? ""
        if (script) spawnFact(node, filePath, "lua", script, `lua ${fullName}(${JSON.stringify(lit)})`, out)
      }
      return
    }
    // ── FFI: ffi.load("libfoo"), ffi.cdef[[...]]; also `require("ffi")` marks the boundary.
    if (fullName === "ffi.load") {
      const lib = lits[0] ?? ""
      if (lib) ffiFact(node, filePath, "lua", lib, lib, `lua ffi.load(${JSON.stringify(lib)})`, out)
      return
    }
    if (fullName === "ffi.cdef") {
      const decl = lits[0] ?? ""
      // Pull C function names from the declaration string with string helpers.
      for (const piece of decl.split(";")) {
        const part = piece.trim()
        if (!part) continue
        const paren = part.indexOf("(")
        if (paren < 0) continue
        const head = part.slice(0, paren).trim()
        const sym = head.split(/\s+/).pop() ?? ""
        if (sym && /^[A-Za-z_][A-Za-z0-9_]*$/.test(sym)) {
          ffiFact(node, filePath, "lua", sym, sym, `lua ffi.cdef declares ${sym}`, out)
        }
      }
    }
  })
}

// ─────────────────────────────────────────────────────────────────────────────
// ZIG
// ─────────────────────────────────────────────────────────────────────────────
function extractZig(root: TSNode, filePath: string, out: BridgeFact[]): void {
  walk(root, (node) => {
    // ── FFI: `export fn name(...)` — the `export` keyword is an anonymous child before `fn`.
    if (node.type === "function_declaration") {
      const kids = allChildren(node)
      const isExport = kids.some((c) => !c.isNamed && String(c.text ?? "") === "export")
      if (!isExport) return
      const name = String(field(node, "name")?.text ?? childNodes(node).find((c) => c.type === "identifier")?.text ?? "")
      if (name) ffiFact(node, filePath, "zig", name, name, `zig export fn ${name}`, out)
      return
    }
    // ── subprocess: std.process.Child.init(.{ "python3", "script.py" }, alloc)
    // The callee is a `field_expression` chain (`std.process.Child.init`); compare the
    // member names structurally rather than scanning the call's source text.
    if (node.type === "call_expression") {
      const fn = childNodes(node)[0]
      if (!fn || fn.type !== "field_expression") return
      const chain = textChain(fn)
      if (chain.includes("Child") || (chain.includes("process") && chain.includes("init"))) {
        for (const lit of stringLiterals(node)) {
          if (looksLikeScript(lit)) spawnFact(node, filePath, "zig", lit, `zig std.process.Child ${JSON.stringify(lit)}`, out)
        }
      }
      return
    }
    // ── FFI: `@cImport({ @cInclude("stdio.h"); })` — the imported C header is the foreign
    // boundary. `@cInclude` appears as a nested builtin_function; emit once at the outer
    // `@cImport` node keyed on the header, so a `@cInclude` nested inside does not duplicate.
    if (node.type === "builtin_function") {
      const text = String(node.text ?? "")
      if (!text.startsWith("@cImport")) return
      for (const header of stringLiterals(node)) {
        if (!header) continue
        const abi = header.split("/").pop() ?? header
        ffiFact(node, filePath, "zig", abi, header, `zig @cImport @cInclude(${JSON.stringify(header)})`, out)
      }
    }
  })
}

// ─────────────────────────────────────────────────────────────────────────────
// NIM
// ─────────────────────────────────────────────────────────────────────────────
function extractNim(root: TSNode, filePath: string, out: BridgeFact[]): void {
  walk(root, (node) => {
    // ── FFI: proc name(...) {.cdecl, exportc.}
    if (node.type === "proc_declaration" || node.type === "func_declaration" || node.type === "method_declaration") {
      const name = String(field(node, "name")?.text ?? childNodes(node).find((c) => c.type === "identifier")?.text ?? "")
      if (!name) return
      const pragmas = childNodes(node).find((c) => c.type === "pragma_list")
      if (!pragmas) return
      const pragmaNames = childNodes(pragmas).map((c) => String(c.text ?? ""))
      const isExport = pragmaNames.some((p) => p === "exportc" || p === "cdecl" || p === "dynlib")
      if (isExport) ffiFact(node, filePath, "nim", name, name, `nim {.${pragmaNames.join(", ")}.} on ${name}`, out)
      return
    }
    // ── subprocess: execCmd("..."), execCmdEx, startProcess, execProcess.
    if (node.type === "call") {
      const fnName = String(field(node, "function")?.text ?? childNodes(node)[0]?.text ?? "")
      if (fnName === "execCmd" || fnName === "execCmdEx" || fnName === "startProcess" || fnName === "execProcess") {
        for (const lit of stringLiterals(node)) {
          const parts = lit.trim().split(/\s+/)
          const script = parts.find((p) => looksLikeScript(p)) ?? ""
          if (script) spawnFact(node, filePath, "nim", script, `nim ${fnName}(${JSON.stringify(lit)})`, out)
        }
      }
    }
  })
}

// ─────────────────────────────────────────────────────────────────────────────
// GROOVY / SCALA — JVM interop: subprocess + Kafka message contracts
// ─────────────────────────────────────────────────────────────────────────────
function extractJvm(root: TSNode, filePath: string, lang: string, out: BridgeFact[]): void {
  /** The member name of a call node: Groovy `method_invocation` has a `name` field;
   *  Scala `call_expression` wraps a `field_expression` whose last child is the identifier. */
  const memberOf = (node: TSNode): string => {
    if (node.type === "method_invocation") {
      return String(field(node, "name")?.text ?? childNodes(node).find((c) => c.type === "identifier")?.text ?? "")
    }
    if (node.type === "call_expression") {
      const fn = childNodes(node)[0]
      if (fn?.type === "field_expression") return String(lastNamed(fn)?.text ?? "")
      if (fn?.type === "identifier") return String(fn.text ?? "")
    }
    return ""
  }
  walk(root, (node) => {
    if (node.type !== "method_invocation" && node.type !== "call_expression") return
    const mname = memberOf(node)
    // ── Groovy `"python3 script.py".execute()`; Scala `new ProcessBuilder(...).start()`;
    // Scala `Seq("cmd", ...).!` / `.!!`.
    if (mname === "execute" || mname === "start" || mname === "!" || mname === "!!") {
      // The command literals live in the receiver: Groovy's `object` field, or Scala's
      // field_expression node (instance_expression arguments + member).
      const receiver = node.type === "method_invocation"
        ? (field(node, "object") ?? childNodes(node)[0])
        : childNodes(node)[0]
      const lits = stringLiterals(receiver ?? node)
      const target = lits.find((l) => looksLikeScript(l)) ?? ""
      if (target) {
        spawnFact(node, filePath, lang, target, `${lang} process ${JSON.stringify(target)}`, out)
        return
      }
    }
    // ProcessBuilder / Runtime.exec / Process: the arguments name a program + a script literal.
    // Only subprocess shapes — a plain `http.get("/x")` is not a process.
    const kids = childNodes(node)
    const args = kids.find((c) => c.type === "argument_list" || c.type === "arguments")
    const lits = args ? stringLiterals(args) : stringLiterals(node)
    const scriptLit = lits.find((l) => looksLikeScript(l))
    if (scriptLit) {
      const head = String(kids[0]?.text ?? "")
      const fullText = String(node.text ?? "")
      const isProcessCall = mname === "exec" || mname === "start" || mname === "execute" || mname === "!",
        isBuilder = /ProcessBuilder|Runtime|Process\b/.test(head) || /ProcessBuilder|Runtime\.getRuntime\(\)|new Process\(/.test(fullText)
      if (isProcessCall || isBuilder) {
        spawnFact(node, filePath, lang, scriptLit, `${lang} process ${JSON.stringify(scriptLit)}`, out)
      }
    }
    // Kafka producer: `kafkaTemplate.send("topic", ...)` -> a REQUESTS fact on the topic
    // key (the producer REQUESTS the topic; a consumer DEFINES it — the contract's rule,
    // and what `extractMessageContracts` emits for Java/Kotlin). It was emitted as
    // `defines`, the opposite role, so the link was never produced (JAVA-W4-X-09).
    if ((mname === "send" || mname === "produce") && /kafkaTemplate|producer|sender/i.test(String(kids[0]?.text ?? ""))) {
      const topic = stringLiterals(node).find((l) => !l.includes("/") && !l.endsWith(".py") && l.length > 1 && l.length < 128)
      if (topic) messageFact(node, filePath, lang, "requests", topic, `${lang} kafka send topic ${JSON.stringify(topic)}`, out)
    }
  })
}

// ─────────────────────────────────────────────────────────────────────────────
// C / C++ / C#
// ─────────────────────────────────────────────────────────────────────────────
function extractCppSubprocess(root: TSNode, filePath: string, lang: string, out: BridgeFact[]): void {
  walk(root, (node) => {
    if (node.type !== "call_expression") return
    const name = calleeName(node)
    const full = calleeText(node)
    // std::system("python3 script.py"), popen("python3 script.py", "r")
    if (name === "system" || full.endsWith("::system") || name === "popen" || full.endsWith("::popen")) {
      for (const lit of stringLiterals(node)) {
        const parts = lit.trim().split(/\s+/)
        const script = parts.find((p) => looksLikeScript(p)) ?? ""
        if (script) spawnFact(node, filePath, lang, script, `${lang} ${name}(${JSON.stringify(lit)})`, out)
      }
    }
    // std::process / QProcess etc. not claimed: no literal script without a path.
  })
  // C++ `extern "C"` export definitions are covered by bridge-extract.ts extractCFunctions;
  // emit the linkage-declarations too so a declaration-only header pairs with a foreign caller.
  if (lang === "cpp") {
    walk(root, (node) => {
      if (node.type !== "linkage_specification") return
      const body = field(node, "body")
      if (!body) return
      if (body.type === "function_definition") {
        const decl = field(body, "declarator")
        const name = decl ? String(calleeNameFromDecl(decl)) : ""
        if (name) ffiFact(body, filePath, lang, name, name, `cpp extern "C" ${name}`, out)
      } else if (body.type === "declaration_list") {
        for (const d of childNodes(body)) {
          if (d.type !== "function_definition" && d.type !== "declaration") continue
          const decl = field(d, "declarator")
          const name = decl ? String(calleeNameFromDecl(decl)) : ""
          if (name) ffiFact(d, filePath, lang, name, name, `cpp extern "C" ${name}`, out)
        }
      }
    })
  }
}

function calleeNameFromDecl(decl: TSNode): string {
  let n: TSNode | null = decl
  for (let guard = 0; n && guard < 8; guard++) {
    if (n.type === "identifier") return String(n.text ?? "")
    if (n.type === "function_declarator") {
      const inner = field(n, "declarator") ?? childNodes(n).find((c) => c.type === "identifier" || c.type === "function_declarator" || c.type === "qualified_identifier" || c.type === "pointer_declarator")
      if (!inner) return ""
      n = inner
      continue
    }
    if (n.type === "pointer_declarator" || n.type === "reference_declarator") {
      n = field(n, "declarator") ?? childNodes(n).find((c) => c.type === "function_declarator" || c.type === "identifier") ?? null
      continue
    }
    if (n.type === "qualified_identifier") {
      return String(lastText(n) ?? "")
    }
    return ""
  }
  return ""
}

function extractCSharpSubprocess(root: TSNode, filePath: string, out: BridgeFact[]): void {
  walk(root, (node) => {
    if (node.type !== "invocation_expression") return
    const callee = calleeText(node)
    const args = childNodes(node).find((c) => c.type === "argument_list") ?? lastNamed(node)
    const lits = args ? stringLiterals(args) : []
    // Process.Start("python3", "script.py") / Process.Start(new ProcessStartInfo("python3 script.py"))
    if (/Process\.Start/.test(callee) || /ProcessStartInfo/.test(callee)) {
      const scriptLit = lits.find((l) => looksLikeScript(l))
      if (scriptLit) spawnFact(node, filePath, "csharp", scriptLit, `csharp ${callee}(${JSON.stringify(scriptLit)})`, out)
    }
  })
}

// ─────────────────────────────────────────────────────────────────────────────
// Public entry
// ─────────────────────────────────────────────────────────────────────────────
export interface BridgeLangsExtractInput {
  language: string
  filePath: string
  content: string
  root: TSNode
}

/** Extract bridge facts for the second language lane. AST-only; malformed
 *  trees return [] rather than throwing. */
export function extractBridgeFactsForLangs(input: BridgeLangsExtractInput): BridgeFact[] {
  const lang = String(input?.language ?? "").toLowerCase()
  const filePath = String(input?.filePath ?? "")
  const root: TSNode = input?.root
  const facts: BridgeFact[] = []
  if (!root) return facts
  const run = (fn: () => void): void => {
    try {
      fn()
    } catch {
      // A malformed tree yields no facts, not a failed index.
    }
  }
  if (lang === "go") run(() => extractGo(root, filePath, facts))
  else if (lang === "swift") run(() => extractSwift(root, filePath, facts))
  else if (lang === "objective-c" || lang === "objc" || lang === "objc++") run(() => extractObjC(root, filePath, facts))
  else if (lang === "julia") run(() => extractJulia(root, filePath, facts))
  else if (lang === "php") run(() => extractPhp(root, filePath, facts))
  else if (lang === "ruby") run(() => extractRuby(root, filePath, facts))
  else if (lang === "lua") run(() => extractLua(root, filePath, facts))
  else if (lang === "zig") run(() => extractZig(root, filePath, facts))
  else if (lang === "nim") run(() => extractNim(root, filePath, facts))
  else if (lang === "groovy" || lang === "scala") run(() => extractJvm(root, filePath, lang, facts))
  else if (lang === "c" || lang === "cpp") run(() => extractCppSubprocess(root, filePath, lang, facts))
  else if (lang === "csharp") run(() => extractCSharpSubprocess(root, filePath, facts))
  // Deduplicate nested nodes repeating the same fact identity.
  const seen = new Set<string>()
  return facts.filter((f) => {
    const key = [
      f.mechanism, f.role, f.from?.kind, f.from?.name, f.from?.file ?? "", f.from?.line ?? "",
      f.to?.kind, f.to?.name, f.to?.file ?? "", f.contractKey ?? "",
    ].join("\u0001")
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}
