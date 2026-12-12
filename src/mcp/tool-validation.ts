import type { ToolDescriptor, JsonSchemaProperty } from "./tool-registry"
import { expandBatchRequest, type BatchEntry, type EditRequest } from "../intelligence/edit/edit-engine"

/**
 * M50.A2 (#764): accepted parameter aliases.
 *
 * A1 measured agents failing on vocabulary, not on capability: bb_graph / bb_impact /
 * bb_cross_language take `symbol` while bb_analyze / bb_doc / bb_visualize take
 * `target`, so a model that learned one family's spelling gets an error
 * round-trip on the other (`unknown or irrelevant options: target` — recorded
 * verbatim in validation/m50/results/A1.json). The alias table removes that
 * round-trip without changing any canonical name, schema, or default: the
 * canonical spelling stays the documented one, the other family's spelling is
 * forgiven, and a request that supplies BOTH with different values is rejected
 * loudly instead of silently picking one.
 *
 * Aliases are resolved before the unknown-option and required checks, so an
 * alias satisfies a required field — and passing nothing still fails exactly as
 * before (the "missing symbol rejected" contract is unchanged).
 *
 * NOT the same concept as `ToolDescriptor.aliases`, which is about TOOL names
 * and is deliberately empty everywhere (M48 unification). This table is about
 * PARAMETER spelling inside one tool.
 */
// `query` is in the table on purpose: bb_search and bb_ask — the two tools an
// agent reaches for first — spell their subject `query`, so `query` is the
// single most likely wrong guess on every other tool (recorded verbatim: 
// "bb_cross_language: unknown or irrelevant options: query"). Tools that DO
// define `query` (bb_search, bb_ask) are absent from this table by design.
export const PARAMETER_ALIASES: Record<string, Record<string, string>> = {
  bb_graph: { target: "symbol", symbolName: "symbol", query: "symbol" },
  bb_impact: { target: "symbol", symbolName: "symbol", query: "symbol" },
  bb_cross_language: { target: "symbol", symbolName: "symbol", query: "symbol" },
  bb_annotate: { target: "symbol", query: "symbol" },
  bb_annotations: { target: "symbol", query: "symbol" },
  bb_analyze: { symbol: "target", symbolName: "target", query: "target" },
  bb_doc: { symbol: "target", symbolName: "target", query: "target" },
  bb_visualize: { symbol: "target", query: "target" },
}

/** Rewrite alias keys to their canonical names (exported for the M50 gate). */
export function resolveParameterAliases(tool: string, args: Record<string, unknown>): Record<string, unknown> {
  const map = PARAMETER_ALIASES[tool]
  if (!map) return args
  const out: Record<string, unknown> = { ...args }
  for (const [alias, canonical] of Object.entries(map)) {
    if (!(alias in out)) continue
    const aliasValue = out[alias]
    delete out[alias]
    // Blank aliases are treated as absent (not as a satisfies-required value):
    // `target: "   "` on bb_graph must fail exactly like no target at all.
    if (aliasValue === undefined || aliasValue === null || (typeof aliasValue === "string" && aliasValue.trim() === "")) continue
    const canonicalValue = out[canonical]
    if (canonicalValue === undefined || canonicalValue === null || canonicalValue === "") {
      out[canonical] = aliasValue
      continue
    }
    if (String(canonicalValue) !== String(aliasValue)) {
      throw new Error(
        `${tool}: ${canonical} and ${alias} are aliases with different values ("${canonicalValue}" vs "${aliasValue}") — pass one`,
      )
    }
  }
  return out
}

export function validateToolArguments(descriptor: ToolDescriptor, args: unknown): Record<string, unknown> {
  if (!args || typeof args !== "object" || Array.isArray(args)) throw new Error(`${descriptor.name}: arguments must be a JSON object`)
  const object = resolveParameterAliases(descriptor.name, args as Record<string, unknown>)
  const properties = descriptor.inputSchema.properties ?? {}
  const unknown = Object.keys(object).filter((key) => !(key in properties))
  if (unknown.length) {
    // M50.A2 (#764): a rejection must TEACH, not dead-end. A1 recorded agents
    // burning a round-trip per wrong guess and then giving up on the tool;
    // naming the accepted options (plus the aliases this tool forgives) turns
    // the failure into the next correct call. The rejection itself is
    // unchanged — an unknown option is still an error, never ignored.
    const aliases = Object.keys(PARAMETER_ALIASES[descriptor.name] ?? {})
    const accepted = Object.keys(properties)
    throw new Error(
      `${descriptor.name}: unknown or irrelevant options: ${unknown.join(", ")} — accepted options: ${accepted.join(", ")}` +
        (aliases.length ? ` (aliases accepted: ${aliases.join(", ")})` : ""),
    )
  }
  for (const required of descriptor.inputSchema.required ?? []) {
    if (!(required in object) || object[required] === undefined || object[required] === null) throw new Error(`${descriptor.name}: missing required option: ${required}`)
  }
  // ANLZ-016 — A RETIRED MODE IS ANSWERED, NOT JUST REJECTED.
  //
  // The enum check below says `mode must be one of: …`, which is true and tells
  // a caller who typed a retired mode nothing about where the question moved.
  // A tool that cuts a duplicate owes the caller the sibling's name — the owner's
  // rule is that a tool is HELPFUL, not forced, and a cut that abandons the
  // caller at the boundary is the forced kind. So a tool may declare
  // `retiredModes` (verbatim refusal text, authored beside the tool that owns the
  // decision) and it is raised HERE, ahead of the generic enum message.
  //
  // Inert when the field is absent: every other tool takes the identical path it
  // took before, including the same enum error.
  if (descriptor.retiredModes !== undefined && typeof object.mode === "string") {
    const retired = descriptor.retiredModes[object.mode]
    if (retired !== undefined) throw new Error(retired)
  }
  for (const [name, value] of Object.entries(object)) validateProperty(descriptor.name, name, value, properties[name]!)
  validateModeSpecificArguments(descriptor.name, object)
  return object
}

/**
 * Options each bb_search mode can actually honor.
 *
 * `bb_search` is the only mode-discriminated tool in the registry that accepted
 * an option it never read: 33 of 48 mode×option cells validated cleanly and
 * then did nothing. `mode:"symbols"` with `filePath` returned matches from the
 * whole project; `mode:"content"` with `regex:true` ran a literal substring
 * search for the pattern TEXT; `mode:"symbol"` ignored `limit` entirely. A
 * filter the caller believes is scoping results, and which does not, is worse
 * than a rejection — the caller has evidence the option was accepted.
 *
 * So an option that is known to the schema but irrelevant to the chosen mode is
 * rejected here, by the same rule bb_edit already uses, with the accepted set
 * named so the rejection teaches the next correct call.
 */
const SEARCH_OPTIONS_BY_MODE: Record<string, readonly string[]> = {
  symbols: ["mode", "query", "limit", "offset", "language", "symbolKind", "includeContent", "exact", "caseSensitive", "regex", "refresh"],
  content: ["mode", "query", "limit", "offset", "language", "symbolKind", "refresh"],
  symbol: ["mode", "query", "symbolName", "filePath", "limit", "offset", "refresh"],
  file: ["mode", "filePath"],
}

/**
 * Page-size parameters that are also "how much work do I do" parameters must
 * not accept 0.
 *
 * M64.H2: `bb_health sampleSize` accepted 0 (the generic rule only rejects
 * negatives), and the provider then ran `Math.max(1, sampleSize)` — so
 * `bb_health({sampleSize: 0})` answered `freshness: 1 fresh / 0 stale / 0
 * missing (1/8, sampled)`. The caller asked to check no files and was told one
 * file was checked and clean. This is the rule bb_analyze's `limit: 0` already
 * follows for the same reason — "an empty page is indistinguishable from a real
 * answer" — and a 0 that silently becomes a 1 is the same confusion wearing a
 * different hat. Refused with the rule named, not clamped.
 */
function validateModeSpecificArguments(tool: string, args: Record<string, unknown>): void {
  // M64.D: `paths` asks about specific files, so every way it can be wrong is a
  // way it can LIE. A blank entry would resolve to the project root; a duplicate
  // would report a file twice; a huge list would turn a one-file question into a
  // project scan. All three are loud refusals rather than silently dropped
  // entries — a dropped path is a path the caller believes was checked.
  if (tool === "bb_health" && args.paths !== undefined) {
    const list = args.paths
    if (!Array.isArray(list)) throw new Error("bb_health paths must be an array of project-relative file paths")
    if (list.length === 0) throw new Error("bb_health paths must name at least one file — an empty list would check nothing while looking like a completed check; omit the option for a project-wide report")
    if (list.length > 50) throw new Error(`bb_health paths accepts at most 50 files (got ${list.length}) — for a whole-project census use freshness="complete" instead of naming files`)
    for (const p of list) {
      if (typeof p !== "string" || p.trim().length === 0) throw new Error("bb_health paths entries must be non-empty strings")
    }
    const trimmed = list.map((p) => (p as string).trim())
    if (new Set(trimmed).size !== trimmed.length) {
      const dupes = trimmed.filter((p, i) => trimmed.indexOf(p) !== i)
      throw new Error(`bb_health paths contains duplicate entries: ${[...new Set(dupes)].join(", ")} — each file is checked once, and a duplicate would report it twice`)
    }
  }
  if (tool === "bb_health" && args.sampleSize !== undefined) {
    const n = Number(args.sampleSize)
    if (!Number.isInteger(n) || n < 1) {
      throw new Error("bb_health sampleSize must be a whole number >= 1 — 0 would mean checking no files, which this tool reports as a clean result; use freshness=\"complete\" to check every indexed file")
    }
  }
  if (tool === "bb_search") {
    const mode = String(args.mode ?? "symbols")
    const accepted = SEARCH_OPTIONS_BY_MODE[mode]
    if (accepted) {
      const irrelevant = Object.keys(args).filter((key) => !accepted.includes(key))
      if (irrelevant.length > 0) {
        throw new Error(`bb_search ${mode} mode does not accept: ${irrelevant.join(", ")} — accepted for ${mode}: ${accepted.join(", ")}`)
      }
    }
    // A page-size ceiling stated in the descriptor must be refused at the DOOR,
    // with the handler's own words, rather than admitted here and refused later:
    // the same request would be valid through one door and refused through the
    // other, and a caller has no way to know which one it will meet.
    if (args.limit !== undefined && Number(args.limit) > 2000) {
      throw new Error("bb_search: limit must be between 0 and 2000 — refused rather than clamped, so a returned page always means the page asked for")
    }
    if (mode === "file") {
      if (typeof args.filePath !== "string" || args.filePath.trim().length === 0) {
        throw new Error("bb_search file mode requires filePath")
      }
      return
    }
    if (mode === "symbol") {
      const name = typeof args.symbolName === "string" ? args.symbolName : ""
      const query = typeof args.query === "string" ? args.query : ""
      const hasName = name.trim().length > 0
      const hasQuery = query.trim().length > 0
      if (!hasName && !hasQuery) throw new Error("bb_search symbol mode requires a non-empty symbolName or query")
      if (typeof args.symbolName === "string" && !hasName) {
        // A supplied-but-blank symbolName used to fall through the `??` at the
        // call site and answer with `""` — an empty, freshness-annotated
        // SUCCESS for a symbol that exists. Rejecting the blank is the honest
        // outcome; the caller's `query` is still usable, so the message says so.
        throw new Error(
          hasQuery
            ? `bb_search: symbolName must not be blank when query is given — drop symbolName, or pass a non-empty one`
            : "bb_search: symbolName must not be blank",
        )
      }
      if (hasName && hasQuery && name.trim() !== query.trim()) {
        // `??` at the call site made symbolName silently win, so the caller's
        // query was never looked up and the answer was an empty success.
        throw new Error(`bb_search: symbolName ("${name.trim()}") and query ("${query.trim()}") disagree — pass one`)
      }
      return
    }
    if (typeof args.query !== "string" || args.query.trim().length === 0) {
      throw new Error(`bb_search ${mode} mode requires a non-empty query`)
    }
  }
  if (tool === "bb_ask" && (typeof args.query !== "string" || args.query.trim().length === 0)) {
    throw new Error("bb_ask requires a non-empty query")
  }
  // The advertised page size is 1..100. Refused at the door with the handler's
  // own words so one request cannot be valid through one door and refused by
  // the other: 0 used to become the engine default and print results beside a
  // "0 requested" footer, and an unbounded page turns a question into a snippet
  // dump. Refused rather than clamped, always.
  if (tool === "bb_ask" && args.limit !== undefined) {
    const limit = Number(args.limit)
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new Error("bb_ask: limit must be a whole number between 1 and 100 — 0 would return no matches (it is refused, not silently answered), and above 100 the answer stops being a bounded page; refused rather than clamped.")
    }
  }
  // M31.T1: scoped graphs require a target — the handler previously fell back
  // to a project graph for missing/blank targets, contradicting the documented
  // error "Missing target for a scoped graph" (docs/tools/bb_visualize.md).
  if (tool === "bb_visualize") {
    const scope = String(args.scope ?? "project")
    if (["file", "module", "symbol", "feature"].includes(scope) && (typeof args.target !== "string" || args.target.trim().length === 0)) {
      throw new Error(`bb_visualize ${scope} scope requires a non-empty target`)
    }
  }
  // M31.T1: confidenceThreshold is documented as valid 0..1; out-of-range values
  // were silently accepted and produced misleading findings.
  // M63.T2: the same validation bb_graph's relationshipTypes gets. An empty
  // list would silently mean "no filter" upstream while the caller believes it
  // means "no dependencies", and a list that is not strings cannot reach the
  // SQL — both are loud errors, never a quiet reinterpretation.
  if ((tool === "bb_graph" || tool === "bb_impact") && args.relationshipTypes !== undefined) {
    const list = args.relationshipTypes
    if (!Array.isArray(list) || list.length === 0) {
      throw new Error(`${tool} relationshipTypes must name at least one relationship kind`)
    }
    if (list.some((t) => typeof t !== "string" || t.trim().length === 0)) {
      throw new Error(`${tool} relationshipTypes must be an array of non-empty relationship kind names`)
    }
  }
  if (tool === "bb_patterns" && args.confidenceThreshold != null) {
    const c = Number(args.confidenceThreshold)
    if (!Number.isFinite(c) || c < 0 || c > 1) {
      throw new Error("bb_patterns confidenceThreshold must be between 0 and 1")
    }
  }
  if (tool === "bb_edit") {
    validateEditArguments(args)
  }
}

/**
 * bb_edit is discriminated by `mode`. Each mode has its own required fields and
 * its own set of relevant fields; a field that is known to the schema but
 * irrelevant to the current mode is rejected here (not silently ignored).
 * `mode` and `position` enum membership are already enforced by validateProperty
 * against the registry schema; this layer enforces the per-mode contract.
 */
/**
 * bb_edit's mode → accepted-option contract (M71.D10).
 *
 * Exported, and single: the rejection below, the generated tool page
 * (`script/verify-tool-docs.ts` renders it) and the gates that pin the whole
 * mode × option matrix (`script/m13/verify-edit-boundary.ts`) all read THIS
 * object. The old private copy was a contract stated in three places — an error
 * message, a hand-written bullet, and the page — which is three chances to
 * describe the tool differently from how the tool behaves.
 *
 * Every entry here is honored by the engine, which was verified rather than
 * assumed: `write` reads `content ?? newContent` and no symbol; the four symbol
 * modes all resolve through the same `uniqueSymbol(projectId, name, filePath,
 * lineStart, …)`, so `filePath` and `lineStart` are real disambiguators for each
 * of them; `position` and `targetSymbolName` are read only by `insert`; `force`
 * only by `delete`; `newName` only by `refactor`; `format` and `dryRun` by all
 * five; `overwrite` only by `write`, which is the one mode that replaces a whole
 * file (`edit-engine.ts` writeGuardMessage, M71.D7).
 */
export const EDIT_OPTIONS_BY_MODE: Record<string, readonly string[]> = {
  write: ["mode", "dryRun", "filePath", "content", "newContent", "format", "overwrite"],
  update: ["mode", "dryRun", "filePath", "symbolName", "lineStart", "content", "newContent", "format"],
  insert: ["mode", "dryRun", "filePath", "targetSymbolName", "position", "lineStart", "content", "newContent", "format"],
  delete: ["mode", "dryRun", "filePath", "symbolName", "lineStart", "force", "format"],
  refactor: ["mode", "dryRun", "filePath", "symbolName", "lineStart", "newName", "format"],
  // M71.D13: a batch is its own mode rather than a flag on the five. Its options
  // are the batch-wide ones plus the entries; every per-file option is the
  // entry's own business, which is why none of them appear here — `batch` accepts
  // no `filePath`, no `symbolName`, and no `content` at the top level, and a
  // caller who passes one is told so rather than having it silently ignored.
  batch: ["mode", "dryRun", "edits", "files", "format"],
}

/**
 * M71.D13: a batch's entries are held to the SAME per-mode rule the single modes
 * get — `validateEditArguments` is called on the entry, so an entry cannot carry
 * an option its mode does not accept, cannot omit a field its mode requires, and
 * cannot smuggle in an unknown key. Nothing about the mode contract is restated
 * for batches.
 *
 * The shape rules (a non-empty `edits`, an entry mode, no nesting, no per-entry
 * `dryRun`/`format`, `files` as the filePath supplier, no repeated path, the cap)
 * are the ENGINE's own expansion, `expandBatchRequest`, called here rather than
 * reimplemented. Two implementations of one contract is how the boundary and the
 * engine come to disagree — the boundary admitting a batch the engine refuses, or
 * the reverse — and this repository has paid for that lesson more than once.
 */
function validateBatchArguments(args: Record<string, unknown>): void {
  // The SHAPE rules — a non-empty `edits`, an entry mode, no nesting, no per-entry
  // `dryRun`/`format`, `files` as the filePath supplier, no repeated path, the cap —
  // are the engine's own `expandBatchRequest`, imported rather than restated. A
  // second copy here would be a second contract, and the one failure worse than a
  // refusal no caller can act on is two refusals that disagree about the same
  // request: the boundary would admit a batch the engine refuses, or refuse one it
  // would have expanded. The message is passed through unchanged; it already names
  // what is wrong and what the request should say instead.
  let entries: BatchEntry[]
  try {
    entries = expandBatchRequest(args as unknown as EditRequest)
  } catch (e) {
    throw new Error(`bb_edit ${(e as Error).message ?? String(e)}`)
  }
  // Each entry is then held to the SAME per-mode contract as the single call it
  // mirrors — same function, same accepted set, same required fields — with the
  // entry index prefixed so a caller with six entries is not left bisecting their
  // own list to find the one that is wrong.
  for (const entry of entries) {
    try {
      validateEditArguments(entry.request)
    } catch (e) {
      throw new Error(`bb_edit batch entry ${entry.entry}: ${String((e as Error).message).replace(/^bb_edit (?:batch entry \d+: )?/, "")}`)
    }
  }
}

function validateEditArguments(args: Record<string, unknown>): void {
  const mode = args.mode
  const allowed = EDIT_OPTIONS_BY_MODE[String(mode)]
  if (allowed) {
    const irrelevant = Object.keys(args).filter((key) => !allowed.includes(key))
    if (irrelevant.length > 0) {
      // D10: the rejection NAMES the accepted set, the way bb_search's does. The
      // old message (`bb_edit update mode does not accept: position`) stated
      // what was wrong and nothing about what would be right, and the mode
      // contract lived only in the documentation — so the one place a caller
      // looks when they are wrong was the one place that did not teach. An
      // option that is accepted by exactly ONE other mode is named with it
      // (`position` on `update` means they wanted `insert`), which is the
      // round-trip this message exists to save; when several modes accept it, no
      // hint is offered rather than implying a single home.
      const hints = irrelevant
        .map((option) => {
          const homes = Object.entries(EDIT_OPTIONS_BY_MODE)
            .filter(([other, options]) => other !== String(mode) && options.includes(option))
            .map(([other]) => other)
          return homes.length === 1 ? ` (${option} is accepted for ${homes[0]})` : ""
        })
        .join("")
      throw new Error(
        `bb_edit ${String(mode)} mode does not accept: ${irrelevant.join(", ")}${hints} — accepted for ${String(mode)}: ${allowed.join(", ")}`,
      )
    }
  }

  if (mode === "write") {
    if (typeof args.filePath !== "string" || args.filePath.trim().length === 0) throw new Error("bb_edit write mode requires filePath")
    if (typeof args.content !== "string" && typeof args.newContent !== "string") throw new Error("bb_edit write mode requires content or newContent")
  } else if (mode === "update") {
    if (typeof args.symbolName !== "string" || args.symbolName.trim().length === 0) throw new Error("bb_edit update mode requires symbolName")
    if (typeof args.newContent !== "string" && typeof args.content !== "string") throw new Error("bb_edit update mode requires newContent or content")
  } else if (mode === "insert") {
    if (typeof args.targetSymbolName !== "string" || args.targetSymbolName.trim().length === 0) throw new Error("bb_edit insert mode requires targetSymbolName")
    if (typeof args.newContent !== "string" && typeof args.content !== "string") throw new Error("bb_edit insert mode requires newContent or content")
  } else if (mode === "delete") {
    if (typeof args.symbolName !== "string" || args.symbolName.trim().length === 0) throw new Error("bb_edit delete mode requires symbolName")
  } else if (mode === "refactor") {
    if (typeof args.symbolName !== "string" || args.symbolName.trim().length === 0) throw new Error("bb_edit refactor mode requires symbolName")
    if (typeof args.newName !== "string" || args.newName.trim().length === 0) throw new Error("bb_edit refactor mode requires newName")
  } else if (mode === "batch") {
    validateBatchArguments(args)
  }
}

/**
 * Page-size parameters must be whole numbers.
 *
 * A fractional `limit` reached SQLite as a float bound and surfaced as a raw
 * `datatype mismatch` from the driver, because `slice()` truncates a fractional
 * page silently while the SQL bound does not accept one at all. Rejecting the
 * value at the boundary names the rule instead of leaking a driver message.
 */
const INTEGER_PARAMETERS = new Set([
  "limit", "offset", "sampleSize", "maxFiles", "maxNodes", "maxLinks", "maxTokens", "lineStart", "edgeLimit",
])

function validateProperty(tool: string, name: string, value: unknown, schema: JsonSchemaProperty): void {
  if (value === null) throw new Error(`${tool}: ${name} must not be null`)
  const valid = schema.type === "string" ? typeof value === "string"
    : schema.type === "number" ? typeof value === "number" && Number.isFinite(value)
    : schema.type === "boolean" ? typeof value === "boolean"
    : schema.type === "array" ? Array.isArray(value) && (!schema.items || value.every((item) => item !== null && typeof item === schema.items!.type))
    : typeof value === "object" && !Array.isArray(value)
  if (!valid) throw new Error(`${tool}: ${name} must be ${schema.type}`)
  if (schema.enum && !schema.enum.includes(value as string)) throw new Error(`${tool}: ${name} must be one of: ${schema.enum.join(", ")}`)
  if (schema.type === "number") {
    if (INTEGER_PARAMETERS.has(name) && !Number.isInteger(value)) {
      throw new Error(`${tool}: ${name} must be a whole number (got ${String(value)})`)
    }
    if (INTEGER_PARAMETERS.has(name) && (value as number) < 0) throw new Error(`${tool}: ${name} must be non-negative`)
  }
  if (name === "confidenceThreshold" && ((value as number) < 0 || (value as number) > 1)) throw new Error(`${tool}: confidenceThreshold must be between 0 and 1`)
}
