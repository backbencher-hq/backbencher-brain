// ─────────────────────────────────────────────────────────────────────────────
// M72 — the flow/evidence layer of the spec-driven security engine.
//
// WHAT THIS FILE IS — the decision layer between "a sink token exists" and "a
// lead is emitted". For one sink match it answers five questions, in this order:
//
//   1. IS THE DANGEROUS ARGUMENT DYNAMIC? A string/number/boolean literal (and a
//      literal-only expression such as `"a" + "b"`) is constant; a constant
//      argument is NEVER a lead, even when a spec sets
//      `requiresDynamicArgument: false` (the frozen contract in spec-types.ts).
//   2. IS THE SOURCE AND SINK THE SAME TOKEN? A source match that overlaps the
//      sink match is a self-pair (`RegExp.prototype.exec` matched by both a
//      "regex result" source rule and a `child_process.exec` sink rule) and is
//      discarded, not paired.
//   3. DOES A SOURCE-DERIVED VALUE ACTUALLY REACH THE ARGUMENT? Directly (the
//      source expression is inside the argument) or through a bounded
//      intra-symbol assignment chain (`x = req.body; db.query("..." + x)`), max
//      `DEFAULT_MAX_REACH_DEPTH` hops. There is no source×sink cartesian
//      product: a source that does not reach this argument contributes nothing.
//   4. IS THE SINK SANITIZED/PARAMETERIZED? A spec sanitizer whose vulnerability
//      matches (or is `*`) is tested against the ORIGINAL sink-call text, the
//      accepted argument text, and every assignment expression on the reach
//      path. Running sanitizers on the original text is deliberate: a
//      parameterized SQL placeholder (`?`, `$1`) lives INSIDE a string literal
//      that the matcher masked for token matching, and it must still be able to
//      exclude the sink.
//   5. WHAT SEVERITY MAY BE EMITTED? Rule-defined, but `critical` is reserved
//      for command/code execution with a dynamic argument and no sanitizer; a
//      SQL sink whose rule claims `critical` is lowered to `high`.
//
// WHY ASSIGNMENTS ARE EXTRACTED LEXICALLY — the engine runs on symbol bodies
// from a multi-language AST with no type/alias information. A bounded lexical
// chain (declaration keywords stripped, type annotations skipped, RHS continued
// across lines only while brackets are open or the line ends on an operator) is
// conservative in the right direction: it can miss a flow, but it cannot invent
// one from co-location.
//
// WHICH TOOL IT SERVES — bb_security via engine.ts.
// WHERE ITS EVIDENCE LIVES — docs/m72-security-rebuild/PLAN.md (the 16.0%
//   precision baseline and the "constant fopen / .exec() / comment" false
//   positives), script/m72/engine/run.ts.
// EDIT TOGETHER WHEN THIS CHANGES — matcher.ts (match shape), engine.ts
//   (lead assembly), spec-types.ts (contract), the per-language spec files.
// CONTRACTS IT MUST NOT BREAK — constant argument never leads; self-pair never
//   leads; sanitized sinks never lead; severity never exceeds command/code
//   execution; one deterministic source per sink; no language name in this file.
// ─────────────────────────────────────────────────────────────────────────────

import type { LanguageSecuritySpec, SanitizerArgumentTestContext, SanitizerRule, Severity, SinkRule } from "./spec-types"
import type {
  MaskedSource,
  MatchSymbolResult,
  SecuritySinkMatch,
  SecuritySourceMatch,
  SinkCallArgument,
  SinkSpan,
} from "./matcher"
import { firstCallArgument, lineAt } from "./matcher"

/** Maximum assignment hops followed while proving reachability. */
export const DEFAULT_MAX_REACH_DEPTH = 3

/** Bound on an assignment expression kept in evidence / reachPath. */
const ASSIGNMENT_TEXT_LIMIT = 160
/** Bound on a text region inspected by a sanitizer pattern. */
const SANITIZER_TEXT_LIMIT = 2000

/** One `variable = expression` assignment found in the symbol body. */
export interface AssignmentNode {
  /** Normalised target: a simple name or a dotted member chain (`this.sql`). */
  variable: string
  /** Proof text for evidence (`variable = expression`), trimmed and bounded. */
  expression: string
  /** Trimmed masked RHS — identifiers only, comments/string contents blanked. */
  maskedExpression: string
  /** Code-unit span of the assignment target in the symbol source. */
  targetStart: number
  targetEnd: number
  /** Code-unit span of the RHS expression in the symbol source. */
  expressionStart: number
  expressionEnd: number
  /** One-based line of the assignment target within the symbol. */
  line: number
}

/** Why a sink did not produce a lead. Never surfaced as a finding; used by tests/evidence. */
export type FlowRejection =
  | "self_pair"
  | "no_argument"
  | "constant_argument"
  | "no_reaching_source"
  | "sanitized"

/** One selector candidate (an argument expression, or the `any` trailing span). */
export interface FlowCandidate {
  kind: "argument" | "trailing"
  /** Argument index (0 for the trailing candidate). */
  index: number
  charStart: number
  charEnd: number
  /** Trimmed original-source text (bounded by the matcher's text limit). */
  text: string
  /** Trimmed masked text — lexical checks only. */
  masked: string
}

/** Options for `evaluateSinkFlow`. */
export interface FlowOptions {
  /** Maximum assignment hops followed while proving reachability. */
  maxReachDepth?: number
  /** Whole-file text, so a source guard can resolve MODULE-LEVEL constants (SEC-004). */
  fileScope?: string
}

/** The complete flow decision for one sink match. */
export interface FlowDecision {
  accepted: boolean
  /** Set when `accepted` is false. */
  rejection?: FlowRejection
  /** The argument the decision was made about (first candidate for rejects). */
  argument: FlowCandidate | null
  /** True when the inspected argument contains a non-literal atom. */
  dynamic: boolean
  /** Emitted severity (only on accepted decisions). */
  severity?: Severity
  /** The source whose value reaches the argument (only on accepted decisions). */
  source?: SecuritySourceMatch
  /**
   * Evidence chain. First element is the source rule id; every following element
   * is one assignment expression from the source towards the sink.
   */
  reachPath: string[]
  /** Original-source text of the accepted argument. */
  argumentText: string
  /** Set when the sink was excluded by a sanitizer/parameterization rule. */
  sanitizer?: { ruleId: string; rationale: string }
}

// ── lexical predicates ───────────────────────────────────────────────────────

const CONSTANT_LITERALS = new Set(["true", "false", "null", "nil", "none", "undefined", "nan", "infinity"])

const RESERVED_TARGETS = new Set([
  "if",
  "else",
  "while",
  "for",
  "do",
  "switch",
  "case",
  "default",
  "return",
  "break",
  "continue",
  "throw",
  "try",
  "catch",
  "finally",
  "new",
  "delete",
  "typeof",
  "instanceof",
  "in",
  "of",
  "yield",
  "function",
  "class",
  "def",
  "lambda",
  "import",
  "export",
  "from",
  "package",
  "using",
  "namespace",
  "struct",
  "enum",
  "interface",
  "type",
  "void",
  "this",
  "self",
  "super",
  "true",
  "false",
  "null",
  "nil",
  "none",
  "undefined",
  "and",
  "or",
  "not",
])

const DECLARATION_MODIFIER_PATTERN =
  /^(?:export|public|private|protected|internal|static|final|readonly|const|constexpr|let|var|val|auto|my|local|mut|volatile|register|synchronized)\s+/i

function isWhitespaceCode(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 13 || code === 11 || code === 12
}

function isIdentifierStart(code: number): boolean {
  return (
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95 ||
    code === 36 ||
    code > 127
  )
}

function isIdentifierPart(code: number): boolean {
  return isIdentifierStart(code) || (code >= 48 && code <= 57)
}

function isWhitespaceAt(text: string, index: number): boolean {
  return index >= 0 && index < text.length && isWhitespaceCode(text.charCodeAt(index))
}

/**
 * Conservative "is this expression dynamic?" test over MASKED text: true when at
 * least one identifier atom appears that is not a literal keyword. String
 * contents are already blanked, so `"SELECT * FROM t"` is constant while
 * `"SELECT * FROM t" + name` is dynamic.
 */
export function isDynamicExpression(masked: string): boolean {
  const text = typeof masked === "string" ? masked : ""
  let i = 0
  while (i < text.length) {
    const code = text.charCodeAt(i)
    if (!isIdentifierStart(code)) {
      i += 1
      continue
    }
    let end = i + 1
    while (end < text.length && isIdentifierPart(text.charCodeAt(end))) end += 1
    const token = text.slice(i, end)
    if (!CONSTANT_LITERALS.has(token.toLowerCase())) return true
    i = end
  }
  return false
}

/**
 * True when the source and sink matches cover the same CALLEE TOKEN (shared span).
 *
 * The self-pair is "the source rule matched the sink's own name" — `r.URL.Query()`
 * as a SQL sink, or `/x/.exec(` as a command. It is a property of the callee token,
 * NOT of the whole call: a source inside the argument list (`subprocess.run(
 * sys.argv[1], shell=True)`, `fopen(argv[1], "r")`, `os.system(cmd)`) is a real
 * flow, not a self-pair. The earlier test compared against the entire call span
 * (callee + parentheses + arguments), so every such source was silently dropped as
 * `self_pair` — measured as a false negative on the Python `subprocess_shell`
 * fixture, where `python.cmd.subprocess_shell` never fired.
 *
 * `callStart` is the callee match start; the callee token ends where the argument
 * list opens. Both bounds are exclusive.
 */
export function isSelfPair(source: SecuritySourceMatch, sink: SecuritySinkMatch): boolean {
  const calleeStart = sink.callStart
  const firstArgStart = sink.arguments[0]?.charStart
  const calleeEnd =
    typeof firstArgStart === "number" && Number.isFinite(firstArgStart) && firstArgStart > calleeStart
      ? firstArgStart
      : sink.callEnd > calleeStart
        ? sink.callEnd
        : sink.charEnd
  return source.charStart < calleeEnd && calleeStart < source.charEnd
}

/**
 * Is the source INSIDE the sink's own argument, so it is the thing being run
 * rather than data reaching it? (SEC-008)
 *
 * `isSelfPair` answers a different question: whether the source token and the
 * sink's CALLEE are the same token. A source nested inside the sink's ARGUMENT
 * is not a flow either — it is the operand. Measured on SampleApp, 2 of 40 false
 * positives were `HTTP=$(curl … -w '%{http_code}' …)`: the `curl` "source" is
 * inside the `$( )` being flagged, and the value captured into `HTTP` is an HTTP
 * status code that is later echoed, never executed.
 *
 * The mirror case — a source that is a SIBLING of the sink's enclosing
 * expression, `DEADLINE=$(( $(date +%s) + ${BUDGET:-540} ))` — is NOT covered
 * here: `$((` is now rejected structurally by SEC-007, which is the correct
 * place for it because the sink there is not a command substitution at all.
 */
export function isSourceInsideSinkArgument(source: SecuritySourceMatch, sink: SecuritySinkMatch): boolean {
  const openAt = sink.callStart >= 0 ? sink.callStart : sink.charStart
  const callEnd = sink.callEnd > openAt ? sink.callEnd : sink.charEnd
  if (callEnd <= openAt) return false
  // A source strictly inside the call's own span. Equality at either edge is not
  // "inside": a token that starts where the call starts is the callee.
  const inside = source.charStart >= openAt && source.charEnd <= callEnd && source.charStart > openAt
  if (!inside) return false

  // An `argv`-selected sink is the SECOND place containment does not apply, and
  // it is the mirror of the substitution case: `spawn("ls", [req.query.dir])`
  // CONSUMES its argv array, so a source nested in that array is exactly the
  // data reaching the process. SEC-005's own control caught this as a false
  // negative when this filter was first added.
  if (sink.argumentSelector === "argv") return false
  // NESTED INSIDE THE CALLEE ITSELF is not a flow even here: in
  // `H=$(curl … -w '%{http_code}' …)` the `curl` token is the command being RUN,
  // and the value captured into `H` is a status code that is later echoed, never
  // executed. That is the measured SEC-008 false positive.
  //
  // NESTED INSIDE THE SUBSTITUTION'S ARGUMENT is the real flow and must be kept:
  // `o=$(cat $1)` executes `cat` on a positional argument, so the data does reach
  // a command. The difference is WHERE in the substitution the source sits — at
  // the callee (the program) versus in its arguments (the data) — and the
  // sink's own argument list already tells us that boundary.
  if (sink.sinkType === "shell_command_substitution") {
    // The substitution body is ONE argument, so "before the first argument" is
    // not the callee boundary. The right question is what the captured value IS:
    // `$( command args )` captures the command's STDOUT, so a source token that
    // is the command word itself is the program producing that output, not data
    // being executed by it.
    //
    // Measured: `H=$(curl … -w '%{http_code}')` — `curl` is the command word and
    // the captured value is a status code, echoed later. `o=$(cat $1)` — `cat`
    // is the command word and `$1` is an argument that `cat` OPENS, so the data
    // really does reach a command. The discriminator is whether the source IS a
    // known command word, so ask the source's own rule: a `source.http` (curl/
    // wget) is the runner, a positional/env/file source is the data.
    const runnerRuleIds = new Set(["bash.source.http"])
    if (runnerRuleIds.has(source.ruleId)) {
      // Does the rule's token begin the substitution, i.e. is it the program?
      const bodyStart = sink.arguments[0]?.charStart ?? sink.charStart
      return source.charStart <= bodyStart
    }
    return false
  }

  // A DATA-OPERATION source nested in a sink argument is not a flow when it
  // PRODUCES that argument wholesale: `db.query(fs.readFileSync("./m.sql"))`
  // passes the read as the statement, so nothing flows INTO it. But a source
  // nested deeper IS a flow — `db.query(buildSql(req.body.q))` passes data
  // through a builder — and an INPUT-FIELD source is a VALUE the argument
  // consumes even at its head, which is why `child_process.exec(req.body.cmd)`
  // stays a critical command injection (the engine's own fixtures assert both).
  //
  // So the discriminator is the source RULE's kind, not the offsets: a
  // file-read-style source is an operation; an input-field source is a value.
  if (source.sourceType === "file") {
    for (const argument of sink.arguments ?? []) {
      if (source.charStart < argument.charStart || source.charEnd > argument.charEnd) continue
      return source.charStart <= argument.charStart
    }
  }
  return false
}

/**
 * Rule-declared severity, clamped by the M72 severity contract: `critical` only
 * for command/code execution with dynamic input and no sanitizer.
 */
export function securitySeverity(
  rule: Pick<SinkRule, "vulnerability" | "severity">,
  dynamic: boolean,
  sanitized: boolean,
): Severity {
  const isExecution = rule.vulnerability === "command_injection" || rule.vulnerability === "code_injection"
  if (rule.severity === "critical" && !(isExecution && dynamic && !sanitized)) return "high"
  return rule.severity
}

// ── selectors ────────────────────────────────────────────────────────────────

function asCandidate(kind: FlowCandidate["kind"], index: number, span: SinkSpan | SinkCallArgument): FlowCandidate {
  return {
    kind,
    index,
    charStart: span.charStart,
    charEnd: span.charEnd,
    text: span.text,
    masked: span.masked,
  }
}

/**
 * Selector semantics from the frozen contract:
 *   first — argument 0 only
 *   all   — every top-level argument is an independent candidate
 *   argv  — arguments 0 and 1 only: the COMMAND program and its argv (SEC-005).
 *           A process-spawn call's third argument is the options object
 *           (`{ cwd, env, stdio }`), and no field of it is executed, so `all`
 *           reported `env: process.env` as command injection on every spawn in
 *           the corpus. Fewer candidates can only remove a false positive; a
 *           genuinely tainted program or argv still yields a lead.
 *   any   — the call text after the callee (arguments + chained calls, or the
 *           statement tail for non-call sinks such as attribute writes)
 */
export function selectSinkArguments(sink: SecuritySinkMatch): FlowCandidate[] {
  if (sink.argumentSelector === "first") {
    const first = sink.arguments[0]
    return first ? [asCandidate("argument", 0, first)] : []
  }
  if (sink.argumentSelector === "last") {
    const last = sink.arguments[sink.arguments.length - 1]
    if (last) return [asCandidate("argument", last.index, last)]
    // An ATTRIBUTE-WRITE sink has no argument list at all: `res.location = url`
    // is an assignment, not a call. Falling through to `[]` made the second arm
    // of the open-redirect pattern DEAD — the same defect class SEC-011 exists
    // to fix. The matcher supplies a `trailing` span for exactly this shape, so
    // `last` uses it rather than returning nothing.
    return sink.trailing ? [asCandidate("trailing", 0, sink.trailing)] : []
  }
  if (sink.argumentSelector === "argv") {
    // `exec`/`execSync` take (SHELL_STRING, options) — argument 1 is ALWAYS the
    // options object, never an argv array, so it is not a command carrier. A
    // residual measured false positive: `execSync(`${cmd} 2>&1`, { cwd, env })`
    // reported the options object as the command because it happened to be
    // index 1.
    //
    // `spawn`/`execFile`/`fork` take (PROGRAM, ARGV_ARRAY, options), so for them
    // index 1 IS argv and must be kept.
    // The callee is the text BEFORE the opening paren, so anchor at the START:
    // an end-anchored test never matches (callText includes the arguments) and
    // would silently leave this branch dead.
    const callee = sink.callText.trim().slice(0, Math.max(0, sink.callText.trim().indexOf("(")))
    const calleeName = callee.slice(callee.lastIndexOf(".") + 1)
    const shellOnly = calleeName === "exec" || calleeName === "execSync"
    const maxIndex = shellOnly ? 0 : 1
    return sink.arguments
      .filter((argument) => argument.index <= maxIndex)
      .map((argument) => asCandidate("argument", argument.index, argument))
  }
  if (sink.argumentSelector === "all") {
    return sink.arguments.map((argument) => asCandidate("argument", argument.index, argument))
  }
  return sink.trailing ? [asCandidate("trailing", 0, sink.trailing)] : []
}

// ── assignment extraction ────────────────────────────────────────────────────

interface AssignmentOperator {
  index: number
  length: number
}

function findAssignmentOperators(masked: string): AssignmentOperator[] {
  const operators: AssignmentOperator[] = []
  for (let i = 0; i < masked.length; i++) {
    const char = masked[i]
    if (char === ":" && masked[i + 1] === "=") {
      if (masked[i - 1] === ":") continue // C++/Rust `::` — not an assignment
      operators.push({ index: i, length: 2 })
      i += 1
      continue
    }
    if (char === "<" && masked[i + 1] === "-") {
      if (masked[i + 2] === "-" || masked[i - 1] === "<") continue
      operators.push({ index: i, length: 2 })
      i += 1
      continue
    }
    if (char !== "=") continue
    const previous = masked[i - 1] ?? ""
    const next = masked[i + 1] ?? ""
    if (next === "=" || next === ">" || next === "~") continue // ==, =>, =~
    if ("=!<>+-*/%&|^~?:".includes(previous)) continue // compound/comparison operator
    operators.push({ index: i, length: 1 })
  }
  return operators
}

function statementStartBefore(masked: string, index: number): number {
  let i = index - 1
  while (i >= 0) {
    const char = masked[i]
    if (char === "\n" || char === "\r" || char === ";" || char === "{" || char === "}") return i + 1
    i -= 1
  }
  return 0
}

function lastIdentifier(text: string): string | null {
  const matches = text.match(/[A-Za-z_$][\w$]*/g)
  return matches && matches.length > 0 ? matches[matches.length - 1]! : null
}

/** Index of a single type-annotation colon (not `::`, not inside `<...>`). */
function findTypeColon(text: string): number {
  let angle = 0
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (char === "<") angle += 1
    else if (char === ">") angle = Math.max(0, angle - 1)
    else if (char === ":" && angle === 0 && text[i - 1] !== ":" && text[i + 1] !== ":") return i
  }
  return -1
}

interface ParsedTarget {
  variable: string
  start: number
  end: number
}

function parseAssignmentTarget(masked: string, from: number, to: number): ParsedTarget | null {
  let start = from
  let end = to
  while (start < end && isWhitespaceCode(masked.charCodeAt(start))) start += 1
  while (end > start && isWhitespaceCode(masked.charCodeAt(end - 1))) end -= 1
  if (end <= start) return null
  const raw = masked.slice(start, end)
  // Reject targets that are expressions rather than declaration/assignment lvalues.
  if (/[?=+!~^|]/.test(raw)) return null

  let stripped = raw
  for (;;) {
    const modifier = DECLARATION_MODIFIER_PATTERN.exec(stripped)
    if (!modifier) break
    stripped = stripped.slice(modifier[0].length)
  }
  if (!stripped) return null

  const colon = findTypeColon(stripped)
  if (colon >= 0) {
    // `name: Type` — the variable is the identifier before the annotation.
    const variable = lastIdentifier(stripped.slice(0, colon))
    if (!variable || RESERVED_TARGETS.has(variable.toLowerCase())) return null
    return { variable, start, end }
  }

  // No annotation: a subscript/call target is not a plain variable.
  if (/[[\]()]/.test(stripped)) return null
  const tail = /([A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*)\s*$/.exec(stripped)
  if (!tail?.[1]) return null
  const variable = tail[1].replace(/\s*\.\s*/g, ".")
  const last = variable.slice(variable.lastIndexOf(".") + 1)
  if (RESERVED_TARGETS.has(last.toLowerCase())) return null
  return { variable, start, end }
}

function lineContinues(masked: string, newlineIndex: number): boolean {
  let before = newlineIndex - 1
  while (before >= 0 && (masked[before] === " " || masked[before] === "\t" || masked[before] === "\r")) before -= 1
  const previous = before >= 0 ? masked[before]! : ""
  let after = newlineIndex + 1
  while (after < masked.length && isWhitespaceCode(masked.charCodeAt(after))) after += 1
  const next = after < masked.length ? masked[after]! : ""
  // Only explicit continuation: trailing operator, or leading operator on the
  // next line. Open brackets are handled by depth, not here.
  if (previous && "+-*/%&|^,.<>?:".includes(previous)) return true
  if (next && "+-*/%&|^,.<>:?".includes(next)) return true
  return false
}

function findExpressionEnd(masked: string, from: number): number {
  let depth = 0
  let i = from
  while (i < masked.length) {
    const code = masked.charCodeAt(i)
    if (code === 40 || code === 91 || code === 123) {
      depth += 1
      i += 1
      continue
    }
    if (code === 41 || code === 93 || code === 125) {
      if (depth === 0) break // closes an enclosing scope: the expression ends
      depth -= 1
      i += 1
      continue
    }
    if (depth === 0 && code === 59) break // ;
    if (depth === 0 && (code === 10 || code === 13)) {
      if (lineContinues(masked, i)) {
        i += 1
        continue
      }
      break
    }
    i += 1
  }
  return i
}

function boundedEvidence(source: string, start: number, end: number, limit: number): string {
  const raw = source.slice(Math.max(0, start), Math.min(end, source.length)).trim()
  if (raw.length <= limit) return raw
  return raw.slice(0, Math.max(0, limit)) + "…"
}

/**
 * Extract `variable = expression` nodes from the masked symbol body. Lexical and
 * bounded by design: this proves simple intra-symbol flows, not dataflow.
 */
export function extractAssignments(maskedSource: MaskedSource): AssignmentNode[] {
  const masked = typeof maskedSource?.masked === "string" ? maskedSource.masked : ""
  const source = typeof maskedSource?.source === "string" ? maskedSource.source : ""
  if (masked.length === 0) return []
  const nodes: AssignmentNode[] = []
  const seen = new Set<string>()
  for (const operator of findAssignmentOperators(masked)) {
    const target = parseAssignmentTarget(masked, statementStartBefore(masked, operator.index), operator.index)
    if (!target) continue
    let expressionStart = operator.index + operator.length
    while (expressionStart < masked.length && isWhitespaceCode(masked.charCodeAt(expressionStart))) expressionStart += 1
    const expressionEnd = findExpressionEnd(masked, expressionStart)
    let trimmedEnd = expressionEnd
    while (trimmedEnd > expressionStart && isWhitespaceCode(masked.charCodeAt(trimmedEnd - 1))) trimmedEnd -= 1
    if (trimmedEnd <= expressionStart) continue
    const key = `${target.start}:${expressionStart}`
    if (seen.has(key)) continue
    seen.add(key)
    nodes.push({
      variable: target.variable,
      expression: boundedEvidence(source, expressionStart, trimmedEnd, ASSIGNMENT_TEXT_LIMIT),
      maskedExpression: masked.slice(expressionStart, trimmedEnd),
      targetStart: target.start,
      targetEnd: target.end,
      expressionStart,
      expressionEnd: trimmedEnd,
      line: lineAt(source, target.start),
    })
  }
  nodes.sort((a, b) => a.expressionStart - b.expressionStart || a.targetStart - b.targetStart)
  return nodes
}

// ── reachability ─────────────────────────────────────────────────────────────

function assignmentKey(assignment: AssignmentNode): string {
  return `${assignment.targetStart}:${assignment.expressionStart}`
}

function assignmentMatchesVariable(assignment: AssignmentNode, chain: string): boolean {
  if (assignment.variable === chain) return true
  const assignmentLast = assignment.variable.slice(assignment.variable.lastIndexOf(".") + 1)
  const chainLast = chain.slice(chain.lastIndexOf(".") + 1)
  return assignmentLast === chainLast
}

/** Every identifier / dotted member chain in masked text, in source order. */
export function extractVariableChains(masked: string): string[] {
  const chains: string[] = []
  const text = typeof masked === "string" ? masked : ""
  const pattern = /[A-Za-z_$][\w$]*(?:\s*\.\s*[A-Za-z_$][\w$]*)*/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text)) !== null) {
    const chain = match[0].replace(/\s*\.\s*/g, ".")
    const last = chain.slice(chain.lastIndexOf(".") + 1)
    if (RESERVED_TARGETS.has(last.toLowerCase())) continue
    chains.push(chain)
  }
  return chains
}

interface ReachResult {
  path: string[]
  assignments: AssignmentNode[]
}

function resolveChain(
  chain: string,
  assignments: AssignmentNode[],
  source: SecuritySourceMatch,
  sinkCharStart: number,
  visited: Set<string>,
  depth: number,
): AssignmentNode[] | null {
  if (depth <= 0) return null
  const candidates = assignments.filter(
    (assignment) =>
      assignment.expressionStart < sinkCharStart &&
      assignmentMatchesVariable(assignment, chain) &&
      !visited.has(assignmentKey(assignment)),
  )
  // Deterministic: the nearest preceding assignment is tried first.
  candidates.sort(
    (a, b) => b.expressionStart - a.expressionStart || b.targetStart - a.targetStart,
  )
  for (const assignment of candidates) {
    if (assignment.expressionStart <= source.charStart && source.charEnd <= assignment.expressionEnd) {
      return [assignment]
    }
    const innerVisited = new Set(visited)
    innerVisited.add(assignmentKey(assignment))
    for (const inner of extractVariableChains(assignment.maskedExpression)) {
      const nested = resolveChain(inner, assignments, source, sinkCharStart, innerVisited, depth - 1)
      if (nested) return [assignment, ...nested]
    }
  }
  return null
}

function tryReach(
  source: SecuritySourceMatch,
  candidate: FlowCandidate,
  assignments: AssignmentNode[],
  sink: SecuritySinkMatch,
  maxDepth: number,
): ReachResult | null {
  // Direct: the source expression is inside the inspected argument.
  if (candidate.charStart <= source.charStart && source.charEnd <= candidate.charEnd) {
    return { path: [source.ruleId], assignments: [] }
  }
  // Variable identity: a rule that declares a source variable (`captureVariable`,
  // e.g. `export let x`, `defineProps`, `request.args`) and a sink that consumes
  // that same identifier are one flow, with no assignment in between. Without this
  // the captured variable is dead data and component/prop code reads as zero —
  // measured: Svelte `export let code; eval(code)` produced no lead while the
  // equivalent `const code = getInput(); eval(code)` did, purely because the second
  // had an assignment to follow.
  if (source.variable && source.variable.length > 0) {
    for (const chain of extractVariableChains(candidate.masked)) {
      if (!assignmentMatchesVariable({ variable: source.variable } as AssignmentNode, chain)) continue
      return { path: [source.ruleId], assignments: [] }
    }
  }
  for (const chain of extractVariableChains(candidate.masked)) {
    const resolved = resolveChain(chain, assignments, source, sink.charStart, new Set(), maxDepth)
    if (resolved) {
      return {
        path: [source.ruleId, ...resolved.map((assignment) => `${assignment.variable} = ${assignment.expression}`)],
        assignments: resolved,
      }
    }
  }
  return null
}

// ── sanitizers ───────────────────────────────────────────────────────────────

/** An identifier is a simple local only: no dots, no brackets, no call. */
function simpleIdentifier(text: string): string | null {
  const trimmed = text.trim()
  if (trimmed.length === 0 || trimmed.length > 128) return null
  const first = trimmed.charCodeAt(0)
  if (!isIdentifierStart(first)) return null
  for (let i = 1; i < trimmed.length; i++) {
    if (!isIdentifierPart(trimmed.charCodeAt(i))) return null
  }
  return trimmed
}

/**
 * The structural context a sanitizer's `argumentTest` is given (SEC-006).
 *
 * `resolveIdentifier` answers exactly one question — "is this argument variable
 * bound to an array literal?" — from the assignments the engine already
 * extracted for this symbol. It is deliberately NOT a data-flow resolver: one
 * hop, simple names only, and it returns the MASKED text so a decision can
 * never depend on a string literal's contents.
 */
/**
 * Find a MODULE-LEVEL `const NAME = <expression>` in the whole file text (SEC-004).
 *
 * Deliberately narrow, and scanned from the start of the file:
 *   - the declaration must be at column 0 (a top-level statement), so a local
 *     `const MIGRATION` inside another function is never mistaken for it;
 *   - the expression ends at the first `;` outside brackets, bounded;
 *   - the LAST such declaration wins, matching JavaScript's own last-assignment
 *     behaviour for a `const` re-declared in different top-level guards.
 *
 * Returns null when there is no such declaration, which leaves the caller's
 * decision unchanged. No regex: the scan is character-level over the file text.
 */
export function resolveModuleLevelExpression(fileText: string, name: string): string | null {
  if (typeof fileText !== "string" || fileText.length === 0) return null
  const needle = `const ${name}`
  let found: string | null = null
  let from = 0
  while (from < fileText.length) {
    const at = fileText.indexOf(needle, from)
    if (at < 0) break
    from = at + needle.length
    // Must be at the start of a line (top level) and followed by `=`/whitespace.
    const lineStart = at === 0 || fileText[at - 1] === "\n"
    if (!lineStart) continue
    let cursor = at + needle.length
    while (cursor < fileText.length && (fileText[cursor] === " " || fileText[cursor] === "\t")) cursor += 1
    if (fileText[cursor] !== "=") continue
    // `==` / `=>` are not this declaration's assignment.
    if (fileText[cursor + 1] === "=" || fileText[cursor + 1] === ">") continue
    cursor += 1
    while (cursor < fileText.length && isWhitespaceCode(fileText.charCodeAt(cursor))) cursor += 1
    let depth = 0
    let end = cursor
    const limit = Math.min(fileText.length, cursor + 2000)
    for (; end < limit; end++) {
      const char = fileText[end]
      if (char === "(" || char === "[" || char === "{") depth += 1
      else if (char === ")" || char === "]" || char === "}") depth = Math.max(0, depth - 1)
      else if (char === ";" && depth === 0) break
      else if (char === "\n" && depth === 0) {
        // A declaration without a semicolon: end at the first blank-ish line.
        const rest = fileText.slice(end + 1).trimStart()
        if (rest.length > 0 && fileText[end + 1] !== undefined) {
          const nextChar = rest[0]!
          if (!isWhitespaceCode(nextChar.charCodeAt(0)) && nextChar !== "?") {
            const trimmed = fileText.slice(cursor, end).trim()
            if (trimmed.length > 0 && !trimmed.endsWith(",") && !trimmed.endsWith("+")) break
          }
        }
      }
    }
    const expression = fileText.slice(cursor, end).trim()
    if (expression.length > 0) found = expression
  }
  return found
}

/**
 * Does this matched source really count as untrusted input? (SEC-004)
 *
 * A rule without `valueTest` is accepted unchanged, so this can only REMOVE a
 * false positive and never invent one. A rule with a `valueTest` is asked, and a
 * throw is treated as "not a source" — a broken guard must not manufacture a
 * lead, because the lead is the thing that costs a human time.
 */
function sourcePassesValueTest(
  spec: LanguageSecuritySpec,
  match: MatchSymbolResult,
  source: SecuritySourceMatch,
  assignments: AssignmentNode[],
  fileScope?: string,
): boolean {
  const rule = (spec.sources ?? []).find((candidate) => candidate.id === source.ruleId)
  if (!rule || typeof rule.valueTest !== "function") return true
  try {
    const firstArgument = firstCallArgument(
      match.masked ?? "",
      match.source ?? "",
      source.charStart,
      source.charEnd,
    )
    return rule.valueTest({
      firstArgument,
      resolveIdentifier: (name: string) => {
        const wanted = simpleIdentifier(name)
        if (!wanted) return null
        let found: AssignmentNode | null = null
        for (const assignment of assignments) {
          if (assignment.variable !== wanted) continue
          if (assignment.expressionStart > source.charStart) break
          found = assignment
        }
        if (found) return found.maskedExpression
        // SEC-004: fall back to the FILE's own top-level declarations. A proof
        // script defines `const MIGRATION_3004 = path.join(REPO_ROOT, …)` at
        // module scope, outside every symbol body, so the symbol-scoped
        // assignments above can never see it.
        return fileScope ? resolveModuleLevelExpression(fileScope, wanted) : null
      },
    }) === true
  } catch {
    return false
  }
}

function sanitizerStructure(
  sink: SecuritySinkMatch,
  assignments: AssignmentNode[],
): SanitizerArgumentTestContext {
  const argumentsList = (sink.arguments ?? []).map((argument) => ({
    index: argument.index,
    text: argument.text,
    masked: argument.masked,
  }))
  return {
    arguments: argumentsList,
    resolveIdentifier: (name: string) => {
      const wanted = simpleIdentifier(name)
      if (!wanted) return null
      let found: AssignmentNode | null = null
      for (const assignment of assignments) {
        if (assignment.variable !== wanted) continue
        // The LAST assignment before the call wins; assignments are sorted by
        // expressionStart, so keep overwriting until we pass the sink.
        if (assignment.expressionStart > sink.callStart) break
        found = assignment
      }
      return found ? found.maskedExpression : null
    },
  }
}

function sanitizerTexts(
  match: MatchSymbolResult,
  sink: SecuritySinkMatch,
  candidate: FlowCandidate,
  reach: AssignmentNode[],
): string[] {
  const texts: string[] = []
  const callEnd = Math.max(sink.callEnd, sink.charEnd)
  const callText = match.source.slice(sink.callStart, Math.min(callEnd, sink.callStart + SANITIZER_TEXT_LIMIT)).trim()
  if (callText.length > 0) texts.push(callText)
  if (candidate.text.length > 0) texts.push(candidate.text)
  for (const assignment of reach) {
    texts.push(`${assignment.variable} = ${assignment.expression}`)
  }
  return texts
}

/**
 * First sanitizer in spec order that applies to this vulnerability family and
 * matches one of the inspected texts, or `null`. Patterns run on ORIGINAL text,
 * so parameterized-SQL placeholders are visible.
 *
 * A sanitizer that declares an `argumentTest` is decided STRUCTURALLY from the
 * sink call's own balanced argument list instead of from text: a fact like
 * "the second argument is a bound-values array" is a property of the call, not
 * of a line, and a text pattern for it is defeated by a newline (SEC-006).
 */
export function findSanitizer(
  spec: LanguageSecuritySpec,
  vulnerability: SecuritySinkMatch["vulnerability"],
  texts: string[],
  structure?: SanitizerArgumentTestContext,
): SanitizerRule | null {
  for (const sanitizer of spec?.sanitizers ?? []) {
    if (!sanitizer) continue
    if (sanitizer.vulnerability !== "*" && sanitizer.vulnerability !== vulnerability) continue

    if (typeof sanitizer.argumentTest === "function") {
      if (!structure) continue
      try {
        if (sanitizer.argumentTest(structure)) return sanitizer
      } catch {
        // A structural predicate that throws is a bug in the rule, never a
        // reason to drop the lead: fall through to the text patterns.
      }
      continue
    }

    if (!(sanitizer.pattern instanceof RegExp)) continue
    let regex: RegExp
    try {
      regex = new RegExp(sanitizer.pattern.source, sanitizer.pattern.flags.replace(/g/g, ""))
    } catch {
      continue
    }
    for (const text of texts) {
      if (typeof text !== "string" || text.length === 0) continue
      regex.lastIndex = 0
      if (regex.test(text)) return sanitizer
    }
  }
  return null
}

// ── the decision ─────────────────────────────────────────────────────────────

function rejection(
  reason: FlowRejection,
  argument: FlowCandidate | null,
  dynamic: boolean,
  extra: Partial<FlowDecision> = {},
): FlowDecision {
  return {
    accepted: false,
    rejection: reason,
    argument,
    dynamic,
    reachPath: [],
    argumentText: argument?.text ?? "",
    ...extra,
  }
}

/**
 * Decide whether ONE sink match yields a lead, and with which source evidence.
 * Pure and deterministic. There is no cartesian product: the function returns at
 * most one accepted flow, anchored on a single sink occurrence.
 */
export function evaluateSinkFlow(
  spec: LanguageSecuritySpec,
  match: MatchSymbolResult,
  sink: SecuritySinkMatch,
  assignments: AssignmentNode[],
  options: FlowOptions = {},
): FlowDecision {
  // A source that covers the sink token is the same token, not a flow. This is
  // checked before argument selection: the self-pair is a property of the match,
  // not of the call shape.
  //
  // A source rule may also declare a structural `valueTest` (SEC-004): some
  // "sources" are only attacker-influenced when their ARGUMENT is. A file read
  // whose path is a repository literal is data the repo owns, not untrusted
  // input, and no text pattern can draw that line.
  const reachableSources = (match.sources ?? []).filter(
    (source) =>
      !isSelfPair(source, sink) &&
      !isSourceInsideSinkArgument(source, sink) &&
      sourcePassesValueTest(spec, match, source, assignments, options.fileScope),
  )
  const candidates = selectSinkArguments(sink)
  if ((match.sources ?? []).length > 0 && reachableSources.length === 0) {
    return rejection("self_pair", candidates[0] ?? null, isDynamicExpression(candidates[0]?.masked ?? ""))
  }
  if (candidates.length === 0) return rejection("no_argument", null, false)

  const dynamicCandidates = candidates.filter((candidate) => isDynamicExpression(candidate.masked))
  if (dynamicCandidates.length === 0) {
    const first = candidates[0] ?? null
    return rejection("constant_argument", first, false)
  }

  const orderedSources = [...reachableSources].sort(
    (a, b) => a.charStart - b.charStart || (a.ruleId < b.ruleId ? -1 : a.ruleId > b.ruleId ? 1 : 0),
  )
  const maxDepth =
    typeof options.maxReachDepth === "number" && options.maxReachDepth > 0
      ? options.maxReachDepth
      : DEFAULT_MAX_REACH_DEPTH

  for (const candidate of dynamicCandidates) {
    for (const source of orderedSources) {
      const reach = tryReach(source, candidate, assignments, sink, maxDepth)
      if (!reach) continue
      const sanitizer = findSanitizer(
        spec,
        sink.vulnerability,
        sanitizerTexts(match, sink, candidate, reach.assignments),
        sanitizerStructure(sink, assignments),
      )
      if (sanitizer) {
        return rejection("sanitized", candidate, true, {
          source,
          reachPath: reach.path,
          argumentText: candidate.text,
          sanitizer: { ruleId: sanitizer.id, rationale: sanitizer.rationale },
        })
      }
      return {
        accepted: true,
        argument: candidate,
        dynamic: true,
        severity: securitySeverity(sink, true, false),
        source,
        reachPath: reach.path,
        argumentText: candidate.text,
      }
    }
  }

  const firstDynamic = dynamicCandidates[0] ?? null
  return rejection("no_reaching_source", firstDynamic, true)
}
