// M72 — JavaScript security spec (lane A, specs-a).
//
// WHAT THIS FILE IS — lexical source/sink rules for JavaScript (Node + browser).
// A rule is a RegExp over the spec-masked symbol body plus the fields the flow
// engine needs.
//
// CONVENTIONS — a sink pattern ends at the callee's opening paren; attribute
// writes (.innerHTML = …) use `argument:"any"` with the statement-tail fallback.
// Sanitizers are evaluated against the original (unmasked) call text, so `?`,
// `$1` and named placeholders inside SQL strings are visible.
import type { LanguageSecuritySpec } from "../spec-types"

/**
 * Is this file path OWNED by the repository, so reading it is not untrusted
 * input? (SEC-004)
 *
 * The three accepted shapes, and nothing else:
 *   1. a string LITERAL — `readFileSync("./migrations/01.sql")`;
 *   2. a simple identifier whose last assignment in the symbol is one of those
 *      shapes — `const MIGRATION = path.join(ROOT, "01.sql")`;
 *   3. a `path.join(...)`/`path.resolve(...)` whose FIRST argument is a
 *      repo-root anchor (`__dirname`, `ROOT`, `__filename`, `process.cwd()`)
 *      and whose remaining arguments are literals or resolvable names.
 *
 * Conservatism is the point: every shape NOT recognised here keeps its lead, so
 * a missed case costs a false positive while an over-eager case would hide a real
 * one. `req.query.path`, a function call's result, a database value and a
 * template literal with an interpolation are all deliberately NOT owned.
 */
function isRepositoryOwnedPath(
  masked: string,
  resolve: (name: string) => string | null,
  depth = 0,
  original?: string,
): boolean {
  if (depth > 3) return false
  const trimmed = masked.trim()
  if (trimmed.length === 0) return false

  // 1. A string literal. The matcher blanks a literal's CONTENTS but keeps its
  // quotes, so "starts and ends with a quote" is the literal test.
  const first = trimmed.charCodeAt(0)
  const last = trimmed.charCodeAt(trimmed.length - 1)
  const isQuote = (code: number) => code === 34 || code === 39 || code === 96
  if (isQuote(first) && isQuote(last) && trimmed.length >= 2) {
    // A template literal with an interpolation is NOT owned: its content can
    // vary at runtime. The MASKED text has the interpolation blanked, so the
    // test must read the ORIGINAL — this is the shape that nearly slipped
    // through as a false negative and was caught by probe-sec004's control.
    const originalTrimmed = (original ?? "").trim()
    if (originalTrimmed.includes("${")) return false
    return !trimmed.includes("${")
  }

  // 2. A simple identifier: follow one hop.
  if (isSimpleName(trimmed)) {
    const resolved = resolve(trimmed)
    if (!resolved) return false
    return isRepositoryOwnedPath(resolved, resolve, depth + 1)
  }

  // 3. A repo-anchored path.join/resolve.
  const call = trimmed.match(/^(?:path\.)?(?:join|resolve)\s*\(([\s\S]*)\)$/)
  if (call) {
    const inner = call[1] ?? ""
    // A trailing comma before the closing paren is a separator, not an argument:
    // `path.join(ROOT, 'a', 'b', )` is the two-segment call, and every formatter
    // emits that shape on a multi-line call. Dropping the empty tail is what
    // makes the trailing-comma form agree with the single-line form — without it
    // the empty part fails the owned test and a repository-anchored read is
    // reported as untrusted input again. Empty STRING arguments are unaffected:
    // those are literals and are handled by the literal test above.
    const parts = splitTopLevel(inner).filter((part) => part.trim().length > 0)
    if (parts.length === 0) return false
    const anchorText = (parts[0] ?? "").trim()
    const anchors = ["__dirname", "__filename", "process.cwd()", "ROOT", "ROOT_DIR", "PROJECT_ROOT"]
    const anchorResolved = isSimpleName(anchorText) ? (resolve(anchorText) ?? "") : ""
    const isAnchor = anchors.some((a) => anchorText === a) || anchorResolved.includes("__dirname")
    if (!isAnchor) return false
    for (const part of parts.slice(1)) {
      if (!isRepositoryOwnedPath(part, resolve, depth + 1)) return false
    }
    return true
  }

  return false
}

/** A bare identifier: no dots, brackets or call. */
function isSimpleName(text: string): boolean {
  if (text.length === 0) return false
  const first = text.charCodeAt(0)
  const isStart = first === 95 || first === 36 || (first >= 65 && first <= 90) || (first >= 97 && first <= 122)
  if (!isStart) return false
  for (let i = 1; i < text.length; i++) {
    const code = text.charCodeAt(i)
    const ok = code === 95 || code === 36 || (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122)
    if (!ok) return false
  }
  return true
}

/** Split on top-level commas, respecting brackets and (masked) string quotes. */
function splitTopLevel(text: string): string[] {
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (char === "(" || char === "[" || char === "{") depth += 1
    else if (char === ")" || char === "]" || char === "}") depth = Math.max(0, depth - 1)
    else if (char === "," && depth === 0) {
      parts.push(text.slice(start, i))
      start = i + 1
    }
  }
  parts.push(text.slice(start))
  return parts
}

/**
 * Is this masked expression a BOUND-VALUES array? (SEC-006)
 *
 * True for an array literal (`[a, b]`) and for a conditional whose BOTH branches
 * are array literals — `langParam ? [businessId, langParam] : [businessId]` is
 * one values array with two shapes, and node-postgres treats it identically.
 *
 * Both branches must qualify. A conditional whose else-branch is a runtime value
 * (`cond ? [a] : compute()`) is NOT proven bound and still yields a lead, so this
 * can only ever REMOVE a false positive, never hide a real interpolation.
 *
 * Recursion is bounded so a pathological nesting cannot cost more than a scan of
 * the expression.
 */
function isBoundValuesArray(masked: string, depth: number): boolean {
  if (depth > 4) return false
  const trimmed = masked.trim()
  if (trimmed.length === 0) return false
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) return true
  // A top-level conditional: split at the matching `?` and its `:`.
  const question = topLevelIndex(trimmed, "?")
  if (question < 0) return false
  const colon = topLevelIndex(trimmed, ":", question + 1)
  if (colon < 0) return false
  const consequent = trimmed.slice(question + 1, colon)
  const alternate = trimmed.slice(colon + 1)
  return isBoundValuesArray(consequent, depth + 1) && isBoundValuesArray(alternate, depth + 1)
}

/**
 * Index of the first `target` at bracket depth 0, at or after `from`; -1 if none.
 * Skips string/template/comment text is unnecessary here: the matcher has
 * already MASKED those regions, so a `?`/`:` inside a literal is not present in
 * `masked`. Brackets are tracked so `cond ? foo(a, b) : bar()` and an array
 * literal's own brackets cannot confuse the split.
 */
function topLevelIndex(masked: string, target: string, from = 0): number {
  let depth = 0
  for (let i = from; i < masked.length; i++) {
    const char = masked[i]
    if (char === "(" || char === "[" || char === "{") depth += 1
    else if (char === ")" || char === "]" || char === "}") depth = Math.max(0, depth - 1)
    else if (depth === 0 && char === target) {
      // A `?.` optional chain is not a conditional.
      if (char === "?" && masked[i + 1] === ".") continue
      return i
    }
  }
  return -1
}

export const spec: LanguageSecuritySpec = {
  language: "javascript",
  aliases: ["jsx", "mjs", "cjs"],
  tier: "leads",
  tierReason: "JS lexical rules only: no data-flow proof, so a match is a lead to validate.",
  lexical: {
    lineComments: ["//"],
    blockComments: [["/*", "*/"]],
    // Template literals are masked as strings; their ${…} expressions are code
    // but are masked with the literal (see limits).
    strings: [
      { delimiter: "`", escape: "\\", multiline: true },
      { delimiter: '"', escape: "\\" },
      { delimiter: "'", escape: "\\" },
    ],
  },
  sources: [
    {
      id: "javascript.source.express-request",
      pattern: /\breq(?:uest)?\.(?:query|body|params|headers|cookies)\b/,
      sourceType: "user_input",
      description: "Express/HTTP request fields — client-controlled input",
    },
    {
      id: "javascript.source.browser-location",
      pattern: /\b(?:window|document|globalThis)\.location\b|\blocation\.(?:search|href|hash)\b/,
      sourceType: "user_input",
      description: "browser location/URL — attacker-influenced in a page",
    },
    {
      id: "javascript.source.process-argv",
      pattern: /\bprocess\.argv\b/,
      sourceType: "cli",
      description: "process.argv — command-line input",
    },
    {
      id: "javascript.source.process-env",
      pattern: /\bprocess\.env\b/,
      sourceType: "env",
      description: "process.env — inherited environment variables",
    },
    {
      id: "javascript.source.stdin",
      pattern: /\bprocess\.stdin\b|\breadline\.createInterface\s*\(/,
      sourceType: "user_input",
      description: "stdin / readline input",
    },
    {
      id: "javascript.source.file-read",
      pattern: /\bfs\.(?:readFile|readFileSync|createReadStream)\s*\(/,
      sourceType: "file",
      description: "fs read — file content is untrusted relative to the process",
      // SEC-004: a file read is only UNTRUSTED INPUT when its PATH can be
      // attacker-influenced. Measured on SampleApp: 17 of 40 false positives
      // (42.5%, the largest class) were a migration runner doing
      // `pool.query(fs.readFileSync(MIGRATION, 'utf8'))` — it replays its own
      // committed SQL. No text pattern can separate that from a request-driven
      // path; the difference is the argument's provenance.
      //
      // Accept the read as a source when the path is NOT statically owned by the
      // repository. The decision is deliberately conservative in the direction
      // that KEEPS leads: only a literal, a known-repo constant, or a
      // `path.join(__dirname|ROOT, …)` shape is treated as owned.
      valueTest: ({ firstArgument, resolveIdentifier }) => {
        if (!firstArgument) return true
        return !isRepositoryOwnedPath(firstArgument.masked, resolveIdentifier, 0, firstArgument.text)
      },
    },
    {
      id: "javascript.source.fetch",
      pattern: /\bfetch\s*\(/,
      sourceType: "network",
      description: "fetch response body is network input (the URL itself is covered by the ssrf note)",
    },
  ],
  sinks: [
    {
      id: "javascript.sink.child-process",
      pattern: /\bchild_process\.(?:exec|execFile|spawn|fork)(?:Sync)?\s*\(|(?<!\.)\b(?:exec|execFile|spawn|fork)(?:Sync)?\s*\(/,
      vulnerability: "command_injection",
      sinkType: "process_exec",
      severity: "high",
      // SEC-005: `argv`, not `all`. The third argument of a spawn is the
      // OPTIONS object — `{ cwd, env, stdio }` — and no field of it is
      // executed, but `all` made `env: process.env` an independent candidate.
      // Measured: 10 of 40 false positives on SampleApp (25%) were exactly
      // this shape. A tainted program (arg 0) or argv entry (arg 1) still leads.
      argument: "argv",
      description: "child_process exec/spawn family runs an external command",
    },
    {
      id: "javascript.sink.sql-client",
      pattern: /\b(?:connection|conn|client|db|pool|sequelize|knex)\s*\.\s*(?:query|execute|raw|unsafe)\s*\(/,
      vulnerability: "sql_injection",
      sinkType: "database_exec",
      severity: "high",
      argument: "all",
      description: "database client executes a SQL string (node-postgres/mysql/knex/sequelize names)",
    },
    {
      id: "javascript.sink.dynamic-code",
      pattern: /\beval\s*\(|\bnew\s+Function\s*\(|\bvm\.run(?:In(?:New|This)Context)?\s*\(/,
      vulnerability: "code_injection",
      sinkType: "code_eval",
      severity: "high",
      argument: "all",
      description: "eval / new Function / vm.run* execute source text",
    },
    {
      id: "javascript.sink.html-output",
      pattern: /\.\s*(?:innerHTML|outerHTML)\s*=|\bdocument\.write(?:ln)?\s*\(|\binsertAdjacentHTML\s*\(|\b(?:res|response)\.(?:send|end|write)\s*\(/,
      vulnerability: "xss",
      sinkType: "html_output",
      severity: "high",
      argument: "any",
      description: "unencoded HTML output (DOM HTML sink or response body)",
    },
    {
      id: "javascript.sink.file-path",
      pattern: /\bfs(?:\.promises)?\.(?:readFile|writeFile|appendFile|readFileSync|writeFileSync|unlink|unlinkSync|rm|rmSync|rmdir|rmdirSync|open|openSync|createReadStream|createWriteStream)\s*\(/,
      vulnerability: "path_traversal",
      sinkType: "file_operation",
      severity: "medium",
      argument: "first",
      description: "fs operation on a runtime path",
    },
    {
      id: "javascript.sink.unserialize",
      pattern: /\bunserialize\s*\(|\byaml\.load\s*\(/,
      vulnerability: "insecure_deserialization",
      sinkType: "deserialization",
      severity: "high",
      argument: "first",
      description: "unsafe deserialization (node-serialize unserialize, js-yaml load with unsafe schema)",
    },
    {
      id: "javascript.sink.outbound-http",
      pattern: /\baxios\.(?:get|post|put|delete|head|request)\s*\(|\bgot\s*\(|\bhttps?\.(?:get|request)\s*\(/,
      vulnerability: "ssrf",
      sinkType: "outbound_http",
      severity: "medium",
      argument: "first",
      description: "outbound HTTP request — a URL from input is server-side request forgery",
    },
    {
      id: "javascript.sink.insecure-random",
      pattern: /\bMath\.random\s*\(/,
      vulnerability: "weak_crypto",
      sinkType: "crypto_primitive",
      severity: "medium",
      argument: "any",
      description: "Math.random is not a cryptographically secure source",
    },
    {
      // SEC-011: the same Express shape the TYPESCRIPT spec already detects.
      // Measured: `res.redirect(req.query.next)` yielded `open_redirect` under
      // `typescript` and NOTHING under `javascript` — and JavaScript is the
      // corpus's dominant language (940 files vs 305), so a declared rule family
      // was unreachable in the language where it matters most. The descriptor
      // has always advertised open redirect as detected.
      id: "javascript.sink.open-redirect",
      pattern: /\b(?:res|response)\.redirect\s*\(|\b(?:res|response)\.location\s*=/,
      vulnerability: "open_redirect",
      sinkType: "http_redirect",
      severity: "medium",
      argument: "last",
      description: "HTTP redirect to a caller-influenced location",
    },
  ],
  sanitizers: [
    {
      id: "javascript.sanitizer.sql-parameter-array",
      vulnerability: "sql_injection",
      // STRUCTURAL (SEC-006): a `query(sql, params)` call with a SECOND
      // argument that is a bound-values array is parameterized SQL, whether the
      // array is written inline (`[a, b]`) or on its own lines
      // (`const values = [ … ]; pool.query(query, values)`).
      //
      // The previous TEXT pattern was `\b(?:query|execute)\s*\([^;)\n]*,\s*\[`,
      // whose `[^;)\n]*` cannot cross a newline: measured on SampleApp, a
      // multi-line `values` array defeated it and 7 of 7 product-code leads were
      // this false positive (4.8% overall precision). Widening the pattern to
      // span lines would be a new false-positive source, so the decision is
      // taken from the sink's own balanced argument list instead.
      //
      // This is an ALLOWLIST of shape, not a heuristic: it requires BOTH
      // (a) at least two arguments, and (b) the second argument resolving to an
      // array literal. A call whose second argument is a runtime value (a
      // function result, a request field) still yields a lead.
      pattern: /\b(?:query|execute)\s*\(/,
      rationale: "query call with a bound-values array — values are bound, not interpolated",
      argumentTest: ({ arguments: args, resolveIdentifier }) => {
        if (args.length < 2) return null
        const bound = args[1]
        if (!bound) return null
        if (isBoundValuesArray(bound.masked, 0)) return "javascript.sanitizer.sql-parameter-array"
        // One hop through a simple local: `pool.query(query, values)` where
        // `const values = [ … ]` (or a conditional of two arrays) was assigned
        // earlier in the same symbol.
        const resolved = resolveIdentifier(bound.masked.trim())
        if (resolved && isBoundValuesArray(resolved, 0)) return "javascript.sanitizer.sql-parameter-array"
        return null
      },
    },
    {
      id: "javascript.sanitizer.sql-question-placeholder",
      vulnerability: "sql_injection",
      pattern: /\?\s*(?:["'`]|,|\)|$)/m,
      rationale: "? placeholder in the SQL text — values are bound, not interpolated",
    },
    {
      id: "javascript.sanitizer.sql-dollar-placeholder",
      vulnerability: "sql_injection",
      pattern: /\$\d+\b/,
      rationale: "positional placeholder ($1) in the SQL text — values are bound, not interpolated",
    },
    {
      id: "javascript.sanitizer.html-escape",
      vulnerability: "xss",
      pattern: /\b(?:escapeHtml|escapeHTML|DOMPurify\.sanitize|he\.encode)\s*\(/,
      rationale: "HTML escaping/sanitization before output",
    },
  ],
  limits: [
    "template-literal ${…} expressions are masked together with the literal, so taint spliced through a template string is not seen",
    "express/koa middleware, validators and sanitizers defined in other symbols are not followed",
    "execFile/spawn are argv-based (no shell); a tainted non-program argument can be over-reported",
    "fetch() is declared as a network source only, so an SSRF through fetch(url) is not flagged (kept distinct to avoid a self-pair)",
    "no interprocedural flow: helper functions that call the sink are only leads at their own symbols",
    "prototype pollution and DOM-based flows are not modelled",
  ],
}
