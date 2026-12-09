// ─────────────────────────────────────────────────────────────────────────────
// M72 — frozen contract for the per-language security spec engine.
//
// WHAT THIS FILE IS — the types every language spec and the matcher/flow engine
// share. A spec is DATA, not code: rules are regex patterns plus the semantic
// fields the flow engine needs to decide whether a source actually reaches a
// sink. The engine never invents a flow from co-location: a lead is emitted only
// when a sink's argument is dynamic and a source-derived value reaches it, and a
// sanitizer/parameterized pattern is not present.
//
// WHICH TOOL IT SERVES — bb_security (via src/intelligence/security/rebuild).
// WHERE ITS EVIDENCE LIVES — docs/m72-security-rebuild/PLAN.md,
//   validation/m72/**, script/m72/**.
// EDIT TOGETHER WHEN THIS CHANGES — registry.ts, matcher.ts, flow.ts, engine.ts,
//   the per-language spec files, and the m72 verifiers.
// CONTRACTS IT MUST NOT BREAK — tiers are explicit; a sink with a constant
//   argument is never a lead; a same-token self-pair is never a lead; test files
//   are excluded by the pipeline; evidence carries rule id + byte offsets.
// ─────────────────────────────────────────────────────────────────────────────

/** Capability tier. `scan` may use vulnerability vocabulary; `leads` may not. */
export type SecurityTier = "scan" | "leads" | "unsupported"

/** Vulnerability families the engine may emit. Keep in sync with the handler labels. */
export type SecurityVulnerability =
  | "sql_injection"
  | "command_injection"
  | "code_injection"
  | "path_traversal"
  | "xss"
  | "insecure_deserialization"
  | "ssrf"
  | "open_redirect"
  | "weak_crypto"
  | "pii_leak"

/** Where a tainted value entered the symbol. Used for evidence, not for severity alone. */
export type SourceKind =
  | "user_input"
  | "env"
  | "cli"
  | "file"
  | "network"
  | "database"
  | "sensitive"
  | "argv"
  | "unknown"

export type Severity = "critical" | "high" | "medium" | "low"

/** Comment/string syntax for one language. The matcher masks these regions before matching. */
export interface LexicalSyntax {
  /** e.g. ["//", "#"] — a match starts anywhere after one of these on a line */
  lineComments: string[]
  /** e.g. C-style slash-star block comments and HTML comments */
  blockComments: Array<[string, string]>
  /** String delimiters; `escape` is the escape character (default "\\"). */
  strings: Array<{ delimiter: string; escape?: string; multiline?: boolean }>
}

/** A source rule: a call or value that introduces untrusted/derived data. */
export interface SourceRule {
  /** Stable rule id, e.g. "go.http.query". */
  id: string
  /** Regex over the masked symbol text. Must match a call/value expression. */
  pattern: RegExp
  sourceType: SourceKind
  /** Human explanation used in evidence. */
  description: string
  /** When true, the engine records the receiver/variable name from the match. */
  captureVariable?: boolean
  /**
   * Optional STRUCTURAL guard (SEC-004): the matched expression is only treated
   * as untrusted input when this returns true.
   *
   * Some "sources" are only attacker-influenced when their ARGUMENT is: reading
   * a file is untrusted input if the path came from a request, and data the
   * repository owns if the path is a literal. A text pattern cannot express
   * that — the difference is in the argument's provenance, not its spelling —
   * and a pattern that tried to would fire on every `readFileSync` in the tree.
   *
   * Measured on SampleApp: 17 of 40 false positives (42.5%) were a migration
   * runner replaying its own committed SQL file, matched as "file input
   * reaching a query".
   */
  valueTest?: SourceValueTest
}

/** What a structural source guard is given. */
export interface SourceValueTestContext {
  /** The matched call's first argument (trimmed original + masked text), or null. */
  firstArgument: { text: string; masked: string } | null
  /**
   * Resolve a simple identifier to the source text of its last assignment in the
   * symbol, or null when it is not a simple local.
   */
  resolveIdentifier: (name: string) => string | null
}

/** True when this match really is untrusted input. */
export type SourceValueTest = (context: SourceValueTestContext) => boolean

/** A sink rule: a dangerous API and how its argument is selected. */
export interface SinkRule {
  /** Stable rule id, e.g. "python.sql.execute". */
  id: string
  /** Regex over the masked symbol text. Must match the sink call. */
  pattern: RegExp
  vulnerability: SecurityVulnerability
  /** Engine label for the sink family, e.g. "database_write". */
  sinkType: string
  /** Base severity; the flow engine may raise it to critical only for code/command execution. */
  severity: Severity
  /**
   * Which argument must be dynamic for the sink to be a lead.
   * `first` = first argument expression, `all` = any argument, `any` = any part
   * of the call text after the callee (conservative), `argv` = the COMMAND
   * program and its argv only (arguments 0 and 1).
   *
   * `last` = the final argument expression. Express's `res.redirect` takes an
   * OPTIONAL status code first, so `res.redirect(302, url)` puts the URL in
   * argument 1 while `res.redirect(url)` puts it in argument 0 — and
   * `argument:"first"` therefore missed every redirect that carries a status
   * (SEC-011). The redirect TARGET is always last.
   *
   * `argv` exists because `all` is the wrong selector for a process spawn
   * (SEC-005): `spawn(cmd, args, { cwd, env, stdio })` has a THIRD argument
   * that is an options object, and `env: process.env` inside it is not a
   * command. Measured on SampleApp, that selector alone produced 10 of 40 false
   * positives — 25% — while `env`/`cwd`/`stdio` can never be executed.
   */
  argument: "first" | "all" | "any" | "argv" | "last"
  /** When true (default), a sink whose selected argument is a constant is not a lead. */
  requiresDynamicArgument?: boolean
  /** Engine label for the dangerous operation, used in evidence. */
  description: string
  /**
   * Optional STRUCTURAL rejection of a matched sighting (SEC-007).
   *
   * Some "sinks" are only sinks in a specific syntactic context that a text
   * pattern cannot see, because the distinguishing character is the one AFTER
   * the match: bash `$(` is command substitution, while `$((` is ARITHMETIC
   * expansion and cannot execute anything. A pattern that tried to express that
   * would need a negative lookahead over the following character — a new
   * false-positive source — so the rule is asked about the actual sighting.
   *
   * Returns true when the match IS a real sink. A rule without this hook is
   * unaffected.
   */
  matchGuard?: SinkMatchGuard
}

/**
 * What a sink match guard is given: the character window around the sighting.
 * `atEnd` is the text starting AT the match end, so "what follows" is a plain
 * string operation and never a lookahead.
 */
export interface SinkMatchGuardContext {
  /** The matched text itself. */
  text: string
  /** Source text from the match END onward, bounded to a few characters. */
  atEnd: string
  /** Source text immediately BEFORE the match start, bounded. */
  before: string
}

/** True when this sighting really is the dangerous operation. */
export type SinkMatchGuard = (context: SinkMatchGuardContext) => boolean

/** A sanitizer/parameterization rule: when present, the sink is not a lead (or is mitigated). */
export interface SanitizerRule {
  id: string
  /** Family this sanitizer applies to, or "*" for all. */
  vulnerability: SecurityVulnerability | "*"
  pattern: RegExp
  /** Evidence text explaining why the flow is excluded. */
  rationale: string
  /**
   * STRUCTURAL predicate, evaluated instead of `pattern` when present.
   *
   * The text patterns cannot see a fact that is a property of the SINK CALL's
   * argument list rather than of a line of source: `pool.query(query, params)`
   * binds its values whether the array literal is written inline or assigned on
   * a previous line, and `\s*,\s*\[` (the old rule) is defeated by a newline.
   * A pattern that tries to span lines cannot be written without becoming a
   * false-positive source, so this hook receives the balanced argument list the
   * matcher already produced and decides from structure.
   *
   * Only sinks whose `arguments` are populated (a real call) can satisfy it.
   */
  argumentTest?: SanitizerArgumentTest
}

/** What a structural sanitizer is given: the sink's own balanced argument list. */
export interface SanitizerArgumentTestContext {
  /**
   * The call's top-level arguments, in order. `masked` has comments and string
   * CONTENTS blanked, so a decision must not depend on a literal's text.
   */
  arguments: ReadonlyArray<{ index: number; text: string; masked: string }>
  /**
   * Resolve a simple identifier to the source text of its last assignment in the
   * symbol (`values` -> `[a, b, c]`), or `null` when it is not a simple local.
   * Bounded to one hop: this exists to answer "is the bound-value argument an
   * array literal?", not to re-implement data flow.
   */
  resolveIdentifier: (name: string) => string | null
}

/** Returns the rule id when the structure proves the flow is safe, else null. */
export type SanitizerArgumentTest = (context: SanitizerArgumentTestContext) => string | null

/** One language's complete security spec. */
export interface LanguageSecuritySpec {
  language: string
  /** Alternate language ids that resolve to this spec (e.g. tsx -> typescript). */
  aliases?: string[]
  tier: SecurityTier
  /** Why this tier; rendered in docs/evidence. */
  tierReason: string
  lexical: LexicalSyntax
  sources: SourceRule[]
  sinks: SinkRule[]
  sanitizers: SanitizerRule[]
  /** Known limits of this language's rules, rendered in the answer/docs. */
  limits: string[]
}

/** A matched token in a symbol body (byte offsets are relative to the symbol snippet). */
export interface TokenMatch {
  ruleId: string
  byteStart: number
  byteEnd: number
  /** One-based line within the symbol, when the matcher can compute it. */
  line: number
  /** Matched text, trimmed for evidence (bounded). */
  text: string
}

/** One emitted lead, before persistence. */
export interface SecurityLeadEvidence {
  ruleId: string
  vulnerability: SecurityVulnerability
  severity: Severity
  source: TokenMatch
  sink: TokenMatch
  /** The sink argument text the flow engine inspected. */
  argumentText: string
  /** True only when the argument is non-constant dynamic text. */
  dynamic: boolean
  /** Variable/assignment chain used to prove reachability, if any. */
  reachPath: string[]
  /** Sanitizer evidence when the sink was excluded or downgraded. */
  sanitizer?: { ruleId: string; rationale: string }
}

export interface SecurityLeadInput {
  language: string
  symbolId: string
  file: string
  /** One-based line of the symbol declaration (used to derive token lines). */
  symbolLine: number
  evidence: SecurityLeadEvidence
}

/** A rule-level decision returned by the engine for one symbol. */
export interface SecurityLead {
  language: string
  symbolId: string
  file: string
  vulnerability: SecurityVulnerability
  severity: Severity
  ruleId: string
  evidence: SecurityLeadEvidence
  /** Tier of the producing spec at scan time. */
  tier: SecurityTier
  /** `lead` for token-spec output; `candidate` only once reachability is proven. */
  state: "lead" | "candidate"
}
