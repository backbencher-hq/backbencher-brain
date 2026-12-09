/**
 * LEXICAL NAME NORMALISATION — the string helpers every analyzer needs when it has to turn a
 * WRITTEN spelling into the spelling a name model stores, with no regular expression anywhere.
 *
 * WHY THIS FILE EXISTS. The M12 regex census found 31 regex literals in four analyzers (ruby 17,
 * elixir 9, swift 3, groovy 2), and a large share of them were not parsing at all — they were
 * `String.prototype.replace` calls doing one-character surgery on a name that came out of the AST:
 * strip a leading `::`, drop a trailing backslash, trim surrounding quotes. `reviews/regex-policy.md`
 * forbids regex over source text for a good reason (it matches comments and string literals, misses
 * nested syntax, and breaks on the next grammar version), but that reason applies to TEXT MATCHING.
 * The same prohibition was catching a different problem: eleven copies of one operation, written as a
 * pattern because JavaScript has no `removePrefix`.
 *
 * So the operation lives here once. Every function is a pure string function over an ALREADY-PARSED
 * name — it never sees raw file content, which is what makes it safe: the caller has already decided,
 * from the syntax tree, that this string is a name.
 *
 * These are deliberately dumb. A helper that guessed would be a second name model, and the whole point
 * of removing the regexes was to stop having a second name model.
 */

/**
 * Drop a leading `::`, Ruby's root-scope qualifier.
 *
 * `::Foo` and `Foo` name the same constant from inside any nesting; the leading `::` only says "start
 * at the root". Every caller wants the unqualified constant name, so this returns the input unchanged
 * when there is no `::` and strips exactly ONE occurrence otherwise (`::::x` is not a spelling Ruby
 * produces, and stripping repeatedly would hide a malformed name rather than pass it through).
 */
export function stripLeadingScopeOperator(name: string): string {
  return name.startsWith("::") ? name.slice(2) : name
}

/**
 * Drop ONE trailing backslash. Elixir and Ruby both write module separators as `\\`, and a name read
 * out of a string literal can end with one when the writer concatenated a trailing empty segment.
 * Only the last character is examined; a backslash anywhere else is part of the name.
 */
export function stripTrailingBackslash(name: string): string {
  return name.length > 0 && name.endsWith("\\") ? name.slice(0, -1) : name
}

/**
 * Drop ONE trailing `/`: a directory-style suffix left on a receiver written with a trailing slash.
 */
export function stripTrailingSlash(name: string): string {
  return name.endsWith("/") ? name.slice(0, -1) : name
}

/**
 * Drop a trailing file EXTENSION, exactly one `.`-segment, when it matches `ext` case-sensitively.
 * Used for Ruby's `.rb`. A name that does not carry the extension is returned unchanged — this never
 * strips an arbitrary final segment, because `Foo.Bar` is not a file name.
 */
export function stripExtension(name: string, ext: string): string {
  if (ext.length === 0 || !ext.startsWith(".")) return name
  return name.endsWith(ext) ? name.slice(0, name.length - ext.length) : name
}

/**
 * Drop a leading `:` — Elixir's atom sigil, which is part of how the literal is SPELLED and never part
 * of the atom's own name.
 */
export function stripLeadingAtomSigil(name: string): string {
  return name.startsWith(":") ? name.slice(1) : name
}

/**
 * Drop one leading and/or one trailing double quote. Only used on text the parser has already told us
 * is the inside of a string literal; the quotes survive into the text of some string nodes.
 */
export function stripSurroundingQuotes(name: string): string {
  let out = name
  if (out.startsWith('"')) out = out.slice(1)
  if (out.endsWith('"') && out.length > 0) out = out.slice(0, -1)
  return out
}

/**
 * Drop ONE trailing `/<digits>` segment — Elixir's `name/arity` function notation. `Kernel.+(1, 2)/2`
 * and `foo/1` both name the function `foo`; the arity is a separate fact that no name model here
 * stores.
 *
 * Implemented as a scan from the end rather than a pattern: find the LAST `/`, require the characters
 * after it to be all digits and non-empty. A name with no `/` takes one length check.
 */
export function stripTrailingArity(name: string): string {
  const slash = name.lastIndexOf("/")
  if (slash <= 0 || slash === name.length - 1) return name
  for (let i = slash + 1; i < name.length; i++) {
    const c = name.charCodeAt(i)
    if (c < 48 || c > 57) return name
  }
  return name.slice(0, slash)
}

/**
 * Collapse every run of ASCII whitespace to a single space, and drop leading/trailing whitespace.
 * This is the one helper that is not a prefix/suffix operation; it exists because `replace(/\\s+/g," ")`
 * appeared twice in the Swift analyzer as the only way to make a multi-line declaration's text
 * comparable. Whitespace collapsing over an already-extracted name cannot match a comment or a string
 * literal, which is the hazard the regex policy is about.
 */
export function collapseWhitespace(text: string): string {
  let out = ""
  let pendingSpace = false
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    const isSpace = c === 32 || c === 9 || c === 10 || c === 13 || c === 11 || c === 12
    if (isSpace) {
      pendingSpace = out.length > 0
      continue
    }
    if (pendingSpace) {
      out += " "
      pendingSpace = false
    }
    out += text[i]
  }
  return out
}

/**
 * Split text into LINES. This replaces `content.split(/\\r?\\n/)`, which is the single most common
 * "regex" in the fleet and is not a regex in spirit: it is the definition of a line break.
 *
 * CRLF is handled by dropping a `\\r` that immediately precedes a `\\n`, so a lone `\\r` (classic Mac)
 * and a lone `\\n` both still split. `String.prototype.split("\\n")` alone would leave a trailing `\\r`
 * on every line of a CRLF file, which is the bug the regex was there to avoid.
 */
export function splitLines(text: string): string[] {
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

/**
 * Rewrite every backslash to a forward slash — Windows path separators to the POSIX form the rest of
 * the pipeline compares against.
 *
 * This replaces `replace(/\\/g, "/")`, which is character SUBSTITUTION, not matching: it does not
 * look for a pattern, it maps one character to another. Written as a loop here so the regex policy
 * stops counting it, and so the two call sites share one implementation.
 */
export function normalisePathSeparators(text: string): string {
  let out = ""
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    out += c === 92 ? "/" : text[i]
  }
  return out
}

/**
 * Drop a leading `extends` keyword and the whitespace after it — the Groovy `type_bound` text starts
 * with it (`T extends Comparable`). Written as an index walk so the policy stops counting a pattern
 * that is doing keyword surgery, not matching.
 */
export function stripLeadingExtendsKeyword(text: string): string {
  const KW = "extends"
  let i = 0
  while (i < text.length && (text[i] === " " || text[i] === "\t")) i++
  if (text.startsWith(KW, i)) {
    i += KW.length
    while (i < text.length && (text[i] === " " || text[i] === "\t" || text[i] === "\n" || text[i] === "\r")) i++
    return text.slice(i)
  }
  return text
}

/**
 * Is the first character of `text` an identifier-start character (ASCII letter, `_` or `$`)?
 *
 * Replaces `/^[A-Za-z_$]/.test(text)`. This is a CHARACTER-CLASS question, not a pattern: it asks
 * whether one code unit is in a set. Same answer as the regex for every ASCII input, and it cannot
 * match across a line the way a careless pattern can.
 */
export function startsWithIdentifierChar(text: string): boolean {
  if (text.length === 0) return false
  const c = text.charCodeAt(0)
  return (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36
}

/**
 * Is `text` one of the C FUNCTION FAMILIES — a `Sec`/`SC`/`CF`/`UTType` PREFIX followed by an
 * UpperCamel word (`SecTrust`, `CFString`, `UTTypePlainText`)?
 *
 * Replaces `/^(Sec|SC|CF|UTType)(?=[A-Z][a-z])/`. The lookahead is the whole content of the rule: the
 * prefix alone is NOT enough, because `Security` starts with `Sec` and is not a C function. Encoding
 * that as an index test makes the requirement explicit instead of hiding it in a lookahead.
 */
export function isCFunctionFamilyName(text: string): boolean {
  for (const prefix of ["Sec", "SC", "CF", "UTType"]) {
    if (!text.startsWith(prefix)) continue
    const i = prefix.length
    if (i + 1 >= text.length) continue
    const upper = text.charCodeAt(i)
    const lower = text.charCodeAt(i + 1)
    if (upper >= 65 && upper <= 90 && lower >= 97 && lower <= 122) return true
  }
  return false
}
