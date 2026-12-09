/**
 * ELIXIR: read a project's `mix.exs` dependencies WITHOUT a regular expression.
 *
 * WHY THIS FILE EXISTS. The elixir analyzer carried nine regex literals, and five of them were one
 * job: find the `deps` function body, drop commented lines, and pull the `{:name, ...}` tuples out of
 * it. That is a small structural parse of a file the analyzer genuinely must read — the manifest is
 * not source the analyzer is indexing, it is a sibling configuration file — and it was written with
 * patterns because Elixir tuples are easy to recognise by eye.
 *
 * The regex policy's reason applies here exactly as it does everywhere: a pattern run over text
 * matches inside comments and string literals, misses nesting, and breaks on the next grammar
 * version. The corpus proved the comment half of that already — `# {:no_warn_undefined, ...}` in
 * absinthe's mix.exs produced a phantom package named `no_warn`, and `plt_file: {:no_warn, ...}` in
 * its dialyzer options produced another. Both were fixed by adding more restrictions TO THE PATTERN.
 * This is the same logic as an explicit character walk, where each restriction is a line of code.
 *
 * THE PARSER IS DELIBERATELY NARROW. It understands the four things a `deps` list actually contains
 * — a function head, its `end`, line comments, and `{:atom, ...}` tuples — and nothing else. It does
 * not tokenise Elixir, does not handle multi-line strings, and does not try to. A manifest that
 * defeats it yields FEWER dependencies, never invented ones: every failure mode here is a miss, and
 * a miss leaves the row unresolved, which is the safe direction. An invented package would let the
 * citation claim a name the project does not depend on.
 */

/** The dependency roots one project declares, keyed three ways (raw, CamelCase, dotted). */
export interface MixDeps {
  /** `atom spelling -> package name`, with all three spellings of each dependency recorded. */
  roots: Map<string, string>
}

/**
 * Split on `\n`, dropping a trailing `\r` from each line so a CRLF manifest reads like an LF one.
 * This is the `split(/\r?\n/)` the analyzer used, written as a walk.
 */
function splitLines(text: string): string[] {
  const out: string[] = []
  let start = 0
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) !== 10) continue
    const end = i > start && text.charCodeAt(i - 1) === 13 ? i - 1 : i
    out.push(text.slice(start, end))
    start = i + 1
  }
  out.push(text.slice(start))
  return out
}

/** Whitespace as Elixir's grammar treats it for this purpose: space and tab only. */
function isIndentChar(ch: string): boolean {
  return ch === " " || ch === "\t"
}

function isDigit(ch: string): boolean {
  return ch >= "0" && ch <= "9"
}

function isLower(ch: string): boolean {
  return ch >= "a" && ch <= "z"
}

function isUpper(ch: string): boolean {
  return ch >= "A" && ch <= "Z"
}

/**
 * Is this a `def deps do` / `defp deps do` head? Returns the HEAD INDENT (the whitespace before
 * `def`) and the index just past `do`, or null.
 *
 * The three tokens are checked in sequence: `def`, an optional `p`, `deps`, `do`. A comment line is
 * rejected before anything else, so a commented-out `# defp deps do` cannot start the body — the
 * restriction the pattern version kept having to grow.
 */
function matchDepsHead(line: string): { indent: string; afterDo: number } | null {
  let i = 0
  while (i < line.length && isIndentChar(line[i])) i++
  const indent = line.slice(0, i)
  // `#` first: a commented declaration is not a declaration.
  if (line[i] === "#") return null
  if (!line.startsWith("def", i)) return null
  i += 3
  if (line[i] === "p") i++
  if (!line.startsWith("deps", i)) return null
  i += 4
  // `deps` must END here — `deps_extra do` is a different function.
  if (i < line.length && (isLower(line[i]) || isDigit(line[i]) || line[i] === "_")) return null
  while (i < line.length && isIndentChar(line[i])) i++
  if (!line.startsWith("do", i)) return null
  i += 2
  // `do` must not be the start of `done`/`downcase` — a word may not continue past it.
  if (i < line.length && (isLower(line[i]) || isUpper(line[i]) || isDigit(line[i]) || line[i] === "_")) return null
  return { indent, afterDo: i }
}

/**
 * Is this line the `end` that closes a block opened at `indent`? The closing `end` sits at the HEAD's
 * own indentation, which is what distinguishes it from an `end` inside the body.
 */
function isClosingEnd(line: string, indent: string): boolean {
  if (!line.startsWith(indent)) return false
  let i = indent.length
  if (line[i] !== "e" || !line.startsWith("end", i)) return false
  i += 3
  // Nothing but whitespace, or a closing bracket/comment, may follow the `end`.
  while (i < line.length) {
    const c = line[i]
    if (isIndentChar(c) || c === "#") return true
    return false
  }
  return true
}

/**
 * Read the first dependency atom at `i` in `{:name, ...}` form.
 *
 * Accepts both spellings the corpus contains: a bare atom (`:plug`) and a quoted atom (`:"ex_doc"`),
 * because hex's own docs use the quoted form for names that are not bare atoms. The name charset is
 * the one the arbiter's reader uses — letters, digits, `_`, `?`, `!` — so the two cannot disagree
 * about what a package is called, which is the falsifier this mechanism is held to.
 */
function readAtomAt(text: string, i: number): { name: string; end: number } | null {
  // The caller has already established `{:`, so the colon is at i.
  if (text[i] !== ":") return null
  i++
  let quoted = false
  if (text[i] === '"') {
    quoted = true
    i++
  }
  const start = i
  while (i < text.length) {
    const c = text[i]
    if (isLower(c) || isUpper(c) || isDigit(c) || c === "_" || c === "?" || c === "!") {
      i++
      continue
    }
    break
  }
  if (i === start) return null
  const name = text.slice(start, i)
  if (quoted) {
    if (text[i] !== '"') return null
    i++
  }
  return { name, end: i }
}

/**
 * Every `{:name, ...}` tuple head in the text.
 *
 * The tuple is recognised by its opener `{` followed by whitespace, a `:`, and an atom, then
 * whitespace and a `,`. Requiring the comma is what makes this a TUPLE rather than any map or list
 * that happens to start with an atom — the same restriction the pattern carried, made explicit.
 */
function dependencyAtoms(text: string): string[] {
  const out: string[] = []
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== "{") continue
    let j = i + 1
    while (j < text.length && isIndentChar(text[j])) j++
    const atom = readAtomAt(text, j)
    if (atom === null) continue
    j = atom.end
    while (j < text.length && (isIndentChar(text[j]) || text[j] === "\n" || text[j] === "\r")) j++
    if (text[j] !== ",") continue
    out.push(atom.name)
  }
  return out
}

/**
 * The three spellings a hex package is written in, all recorded because all three are real:
 * `nimble_options` -> `NimbleOptions` (concatenated, the spelling hex's own module uses) and
 * `phoenix_html` -> `Phoenix.Html` (dotted). A single convention is not the language's.
 */
function spellings(name: string): { concat: string; dotted: string } {
  const parts = name.split("_").filter((p) => p.length > 0)
  const cap = (p: string): string => p.charAt(0).toUpperCase() + p.slice(1)
  return { concat: parts.map(cap).join(""), dotted: parts.map(cap).join(".") }
}

/**
 * Parse a `mix.exs` body into its dependency roots.
 *
 * SCOPE IS DELIBERATE, and matches the arbiter reader's two restrictions for the same measured
 * reasons: only the `deps` FUNCTION BODY (a `{:name, "…"}` tuple in the dialyzer options is not a
 * dependency), and no commented entries (a commented dependency is not a dependency).
 */
export function parseMixDependencies(text: string): MixDeps {
  const lines = splitLines(text)
  const roots = new Map<string, string>()

  // Locate the deps function body. When there is no recognisable head the whole file is used, which
  // is what the pattern version did: a manifest without `def deps do` is already unusual, and
  // restricting to a body we cannot find would silently report zero dependencies.
  let bodyStart = 0
  let bodyEnd = lines.length

  for (let n = 0; n < lines.length; n++) {
    const head = matchDepsHead(lines[n])
    if (head === null) continue
    bodyStart = n + 1
    for (let m = bodyStart; m < lines.length; m++) {
      if (isClosingEnd(lines[m], head.indent)) {
        bodyEnd = m
        break
      }
    }
    break
  }

  const live: string[] = []
  for (let n = bodyStart; n < bodyEnd; n++) {
    const line = lines[n]
    let k = 0
    while (k < line.length && (line[k] === " " || line[k] === "\t")) k++
    const trimmed = line.slice(k)
    if (trimmed.length === 0) continue
    if (trimmed.charAt(0) === "#") continue
    live.push(line)
  }

  const seen = new Set<string>()
  for (const name of dependencyAtoms(live.join("\n"))) {
    if (name.length === 0 || seen.has(name)) continue
    seen.add(name)
    const { concat, dotted } = spellings(name)
    roots.set(name, name)
    roots.set(concat, name)
    roots.set(dotted, name)
  }

  return { roots }
}

/** Strip a trailing `/<digits>` arity from a name, e.g. `Enum.map/2` -> `Enum.map`. Index walk. */
export function stripTrailingArity(name: string): string {
  let slash = -1
  for (let i = name.length - 1; i >= 0; i--) {
    if (name[i] !== "/") continue
    slash = i
    break
  }
  if (slash <= 0 || slash === name.length - 1) return name
  for (let i = slash + 1; i < name.length; i++) {
    if (!isDigit(name[i])) return name
  }
  return name.slice(0, slash)
}
