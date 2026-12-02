/**
 * The Vue TEMPLATE-READ (`uses`) oracle — LANE-OWNED, and the largest unaudited
 * surface this lane publishes.
 *
 * ## Why this file exists
 *
 * Pass 1 measured the template surface and published it as a table — 3,303
 * `isTemplateExpression` rows + 207 `isTemplateInterpolation` rows over the
 * admitted population — but `uses` was never in vue's compared-label set, so
 * **not one of those rows was ever checked against an independent reading.** The
 * analyzer derives them by running a hand-written stack machine
 * (`collectIdentifiers`) over the *text* of each attribute value and each
 * `{{ … }}` fragment; the differential had no second opinion about whether the
 * names that machine produced are the names the template actually reads.
 *
 * The class of defect that hides there is specific and it is not exotic: the
 * stack machine has to decide, per identifier, whether it is a read, an object
 * key, a string body, a member's `.`-suffixed property, or a `v-for` loop
 * variable that shadows a member — and every one of those decisions is a place
 * a wrong answer produces a *plausible* edge rather than a missing one.
 *
 * ## Independence
 *
 * This oracle shares no code with `RealVueAnalyzer`. It does **not** call
 * `collectIdentifiers`, does not reuse the analyzer's shadow stack, and does not
 * read the analyzer's symbol list. It derives, from the template tree alone:
 *
 *   1. the identifier tokens written in each `interpolation`'s `raw_text` and in
 *      each `directive_attribute`'s value — tokenized here, over the tree's own
 *      node text, with the same *language* rules (a `.`-chained property is not
 *      a read of its own name; a string body is not code; an object-literal key
 *      is not a read);
 *   2. the names bound LOCALLY by the enclosing scopes (`v-for` aliases, slot
 *      props) — from the template structure, by descending the element tree and
 *      accumulating bindings, which is what makes this a *tree* walk rather than
 *      a re-run of a linear scanner;
 *   3. the names the `<script>` blocks declare, read straight off the script
 *      trees.
 *
 * A template read is a `uses` edge only when the name resolves to a script-side
 * declaration — the analyzer's own rule ("emit only for identifiers that resolve
 * to a member symbol; intrinsics and globals stay silent — no junk edges"), which
 * is a *contract* decision and therefore has to be mirrored, not invented.
 * Mirroring the contract while deriving the names independently is what makes a
 * disagreement mean something.
 *
 * ## What is deliberately NOT derived
 *
 * `v-for`'s collection expression is derived (it IS a read). The alias head is
 * not, and neither is a slot's destructured props — those are bindings. A
 * `:is` dynamic component contributes its expression as a read and no `renders`,
 * which is the analyzer's documented and correct behaviour.
 */
export interface UsesRow {
  label: string
  from: string
  target: string
}

const IDENT_START = (ch: string): boolean =>
  (ch >= "A" && ch <= "Z") || (ch >= "a" && ch <= "z") || ch === "_" || ch === "$"
const IDENT_PART = (ch: string): boolean => IDENT_START(ch) || (ch >= "0" && ch <= "9")

function nodeText(n: any): string {
  return typeof n?.text === "string" ? n.text : ""
}

function childrenOfType(n: any, type: string): any[] {
  const out: any[] = []
  if (!n) return out
  for (let i = 0; i < n.namedChildCount; i++) {
    const c = n.namedChild(i)
    if (c && c.type === type) out.push(c)
  }
  return out
}

function firstChildOfType(n: any, type: string): any {
  if (!n) return null
  for (let i = 0; i < n.namedChildCount; i++) {
    const c = n.namedChild(i)
    if (c && c.type === type) return c
  }
  return null
}

/**
 * Identifier tokens in a fragment of template expression text.
 *
 * The rules, each of which is a decision the analyzer also has to make:
 *   - a token inside a string body (`'…'`, `"…"`, a template literal's literal
 *     span) is not a read;
 *   - a token after `.` / `?.` / `#` is a PROPERTY, not a read of that name;
 *   - a token that is an object-literal KEY (`{ key: v }`, with no pending `?`
 *     at that brace depth) is not a read.
 * The `?` tracking exists for the ternary/object ambiguity: in
 * `show ? count : total` the colon follows a *value*, so `count` is read.
 */
function identifiersIn(text: string): string[] {
  const out: string[] = []
  const stack: string[] = []
  let braceDepth = 0
  const ternaryAt = new Set<number>()
  let i = 0
  const skipString = (quote: string): void => {
    i++
    while (i < text.length) {
      if (text[i] === "\\") { i += 2; continue }
      if (text[i] === quote) { i++; return }
      i++
    }
  }
  while (i < text.length) {
    const ch = text[i]
    if (ch === "'" || ch === '"') { skipString(ch); continue }
    if (ch === "`") { stack.push("`"); i++; continue }
    if (ch === "}" && stack.length > 0 && stack[stack.length - 1] === "${") {
      stack.pop(); braceDepth--
      i++
      continue
    }
    if (stack.length > 0) {
      // inside a template literal: only `${` re-enters code
      if (ch === "\\") { i += 2; continue }
      if (ch === "$" && text[i + 1] === "{") { stack.push("${"); braceDepth++; i += 2; continue }
      if (ch === "`") { stack.pop(); i++; continue }
      i++
      continue
    }
    if (ch === "{") { braceDepth++; ternaryAt.delete(braceDepth); i++; continue }
    if (ch === "}") { ternaryAt.delete(braceDepth); braceDepth--; i++; continue }
    if (ch === "?") {
      if (text[i + 1] !== "." && text[i + 1] !== "?") ternaryAt.add(braceDepth)
      i++
      continue
    }
    if (ch === ":") { ternaryAt.delete(braceDepth); i++; continue }
    if (!IDENT_START(ch)) { i++; continue }
    const start = i
    while (i < text.length && IDENT_PART(text[i])) i++
    const word = text.slice(start, i)
    // preceding non-space char decides chaining / key position
    let k = start - 1
    while (k >= 0 && (text[k] === " " || text[k] === "\t" || text[k] === "\n" || text[k] === "\r")) k--
    const prev = k >= 0 ? text[k] : ""
    const prev2 = k - 1 >= 0 ? text[k - 1] : ""
    const chained = prev === "." || (prev2 === "?" && prev === ".") || prev === "#"
    if (chained) continue
    // object-literal key: this token is followed (after spaces) by `:` that is
    // not a ternary closer, and not `::`
    let j = i
    while (j < text.length && (text[j] === " " || text[j] === "\t" || text[j] === "\n" || text[j] === "\r")) j++
    const isKey = text[j] === ":" && text[j + 1] !== ":" && !ternaryAt.has(braceDepth)
    if (isKey) continue
    out.push(word)
  }
  return out
}

/** The directive's own name, e.g. `v-for` / `:label` / `@click` / `v-slot:row`. */
function directiveName(attr: any): string {
  return nodeText(firstChildOfType(attr, "directive_name")).trim()
}

/** The directive's argument when written as a bare argument node (`v-slot:row`). */
function directiveArgument(attr: any): string {
  return nodeText(firstChildOfType(attr, "directive_argument")).trim()
}

/** The value expression text of a directive/attribute, if it has one. */
function attributeValue(attr: any): string {
  const q = firstChildOfType(attr, "quoted_attribute_value") ?? firstChildOfType(attr, "attribute_value")
  if (!q) {
    const v = firstChildOfType(attr, "attribute_value")
    return v ? nodeText(v) : ""
  }
  const inner = firstChildOfType(q, "attribute_value")
  return inner ? nodeText(inner) : nodeText(q).replace(/^["']|["']$/g, "")
}

/**
 * `v-for="item in items"` / `(row, col) in grid` / `value of map`.
 *
 * Returns the alias names (BINDINGS — never reads) and the collection expression
 * (a READ). Written from the directive grammar: the head is the alias list up to
 * ` in ` / ` of `, the tail is the collection.
 */
function parseVFor(value: string): { aliases: string[]; collection: string } {
  const text = value.trim()
  let inAt = -1
  let kw = ""
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "'" || text[i] === '"' || text[i] === "`") {
      const q = text[i]
      i++
      while (i < text.length && text[i] !== q) { if (text[i] === "\\") i++; i++ }
      continue
    }
    if (i > 0 && (text[i - 1] === " " || text[i - 1] === "\n" || text[i - 1] === "\t")) {
      if (text.startsWith("in ", i) || text.startsWith("in\t", i)) { inAt = i; kw = "in"; break }
      if (text.startsWith("of ", i) || text.startsWith("of\t", i)) { inAt = i; kw = "of"; break }
    }
  }
  if (inAt < 0) return { aliases: [], collection: text }
  const head = text.slice(0, inAt).trim()
  const collection = text.slice(inAt + kw.length).trim()
  const aliases: string[] = []
  let cur = ""
  for (const ch of head) {
    if (IDENT_PART(ch)) cur += ch
    else if (cur) { aliases.push(cur); cur = "" }
  }
  if (cur) aliases.push(cur)
  return { aliases, collection }
}

/** Names declared by a `<script>` tree — the pool a template read must resolve into. */
export function declaredScriptNames(scriptRoots: any[]): Set<string> {
  const names = new Set<string>()
  for (const root of scriptRoots) {
    const stack: any[] = [root]
    while (stack.length > 0) {
      const n = stack.pop()!
      if (n.type === "variable_declarator") {
        // `const a = …`, `let { b, c } = …` — the PATTERN's identifiers are the
        // declarations; a member expression on the LHS is not a declaration.
        const nameNode = n.childForFieldName?.("name") ?? null
        if (nameNode) {
          const ps: any[] = [nameNode]
          while (ps.length > 0) {
            const p = ps.pop()!
            if (p.type === "identifier" || p.type === "shorthand_property_identifier_pattern" || p.type === "property_identifier") {
              if (p.type === "identifier" || p.type === "shorthand_property_identifier_pattern") names.add(nodeText(p))
            }
            for (let i = 0; i < p.namedChildCount; i++) {
              const c = p.namedChild(i)
              if (c) ps.push(c)
            }
          }
        }
      }
      if (n.type === "function_declaration" || n.type === "class_declaration" || n.type === "enum_declaration") {
        const nm = n.childForFieldName?.("name") ?? firstChildOfType(n, "identifier") ?? firstChildOfType(n, "type_identifier")
        if (nm) names.add(nodeText(nm))
      }
      if (n.type === "interface_declaration" || n.type === "type_alias_declaration") {
        const nm = firstChildOfType(n, "type_identifier")
        if (nm) names.add(nodeText(nm))
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) stack.push(c)
      }
    }
  }
  return names
}

/**
 * The template-read truth.
 *
 * @param root          the `.vue` parse tree
 * @param scriptRoots   the embedded `<script>` trees (already extracted)
 * @param componentName the component's identity (its `contains`/`uses` source)
 */
export function deriveVueTemplateUsesTruth(
  root: any,
  scriptRoots: any[],
  componentName: string,
): UsesRow[] {
  const declared = declaredScriptNames(scriptRoots)
  const rows: UsesRow[] = []
  const seen = new Set<string>()
  const add = (target: string): void => {
    // The analyzer emits only for a name that RESOLVES to a member, and never
    // for the component's own identity.
    if (!target || target === componentName) return
    if (!declared.has(target)) return
    if (seen.has(target)) return
    seen.add(target)
    rows.push({ label: "uses", from: componentName, target })
  }
  // The template subtree only. Walking from the document root but SKIPPING
  // script/style blocks is the same scope the analyzer's template pass has.
  const templateRoots: any[] = []
  for (let i = 0; i < root.namedChildCount; i++) {
    const c = root.namedChild(i)
    if (c && c.type === "template_element") templateRoots.push(c)
  }
  // A component/template at the document root can also appear unwrapped; if no
  // template_element exists, walk everything but the script/style blocks.
  const walkRoots = templateRoots.length > 0 ? templateRoots : [root]

  const visit = (n: any, bound: Set<string>): void => {
    if (n.type === "script_element" || n.type === "style_element") return
    let scope = bound
    // Bindings declared ON this node apply to the node's own subtree, including
    // the element's own attributes — which is what makes `v-for="i in xs"` read
    // `xs` while `<span>{{ i }}</span>` reads nothing.
    if (n.type === "element" || n.type === "template_element") {
      const start = firstChildOfType(n, "start_tag")
      if (start) {
        for (let i = 0; i < start.namedChildCount; i++) {
          const c = start.namedChild(i)
          if (!c) continue
          if (c.type === "directive_attribute") {
            const dn = directiveName(c)
            if (dn === "v-for") {
              const { aliases } = parseVFor(attributeValue(c))
              if (aliases.length > 0) { scope = new Set(scope); for (const a of aliases) scope.add(a) }
            }
            if (dn === "v-slot" || dn === "#") {
              const arg = directiveArgument(c)
              const names = [arg, ...identifiersIn(attributeValue(c))]
              scope = new Set(scope)
              for (const nm of names) if (nm) scope.add(nm)
            }
          }
        }
      }
    }
    if (n.type === "interpolation") {
      const raw = firstChildOfType(n, "raw_text")
      if (raw) for (const w of identifiersIn(nodeText(raw))) if (!scope.has(w)) add(w)
    }
    if (n.type === "directive_attribute") {
      const dn = directiveName(c_shim(n))
      const val = attributeValue(n)
      if (dn === "v-for") {
        // The collection IS read; the alias head is not.
        const { collection } = parseVFor(val)
        for (const w of identifiersIn(collection)) if (!bound.has(w)) add(w)
      } else if (dn === "v-slot" || dn === "#" || dn === "v-else" || dn === "v-if" || dn === "v-else-if" || dn === "v-show") {
        // v-if / v-show values are reads. v-slot's value is a DESTRUCTURE of
        // slot props — bindings, not reads — so it contributes nothing.
        if (dn !== "v-slot" && dn !== "#") {
          for (const w of identifiersIn(val)) if (!scope.has(w)) add(w)
        }
      } else {
        // `:prop="expr"`, `@click="handler"`, `v-model="x"`, `v-bind`, custom
        // directives: the value is an expression and every unresolvable-to-local
        // identifier in it is a read.
        for (const w of identifiersIn(val)) if (!scope.has(w)) add(w)
      }
    }
    for (let i = 0; i < n.namedChildCount; i++) {
      const c = n.namedChild(i)
      if (c) visit(c, scope)
    }
  }
  for (const r of walkRoots) visit(r, new Set())
  return rows
}

/** Identity shim so the directive walk never depends on an outer binding. */
function c_shim(n: any): any { return n }
