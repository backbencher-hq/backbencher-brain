// ─────────────────────────────────────────────────────────────────────────────
// Shared tree-sitter node helpers for the bridge-fact extractors.
//
// `bridge-extract.ts` owns the main bilingual extractor; the per-language and
// per-mechanism modules (bridge-extract-langs.ts, bridge-extract-contracts.ts)
// import these helpers instead of re-implementing them, so the tree walk is ONE
// implementation. No regex over source text: literals are read from literal
// AST nodes, never by scanning the file.
// ─────────────────────────────────────────────────────────────────────────────

export type TSNode = any

export function childNodes(node: TSNode): TSNode[] {
  const out: TSNode[] = []
  if (!node) return out
  const n = typeof node.namedChildCount === "number" ? node.namedChildCount : node.childCount ?? 0
  for (let i = 0; i < n; i++) {
    const c = typeof node.namedChild === "function" ? node.namedChild(i) : node.child(i)
    if (c) out.push(c)
  }
  return out
}

export function allChildren(node: TSNode): TSNode[] {
  const out: TSNode[] = []
  if (!node) return out
  for (let i = 0; i < (node.childCount ?? 0); i++) {
    const c = node.child(i)
    if (c) out.push(c)
  }
  return out
}

export function walk(node: TSNode, visit: (n: TSNode) => void): void {
  if (!node) return
  visit(node)
  for (const c of allChildren(node)) walk(c, visit)
}

export function unquote(raw: string): string {
  let s = raw.trim()
  if (s.length >= 2) {
    const a = s[0]!
    const b = s[s.length - 1]!
    if ((a === "'" && b === "'") || (a === '"' && b === '"') || (a === "`" && b === "`")) s = s.slice(1, -1)
  }
  return s
}

/** String literal nodes only — a string in a comment is not a node, and a
 *  template/string in code IS a literal by the grammar, so this is safe.
 *  Does NOT descend into a literal node's children (a Python `string` wraps
 *  `string_content`, which would otherwise be pushed twice). */
export function stringLiterals(node: TSNode): string[] {
  const out: string[] = []
  const visit = (n: TSNode): void => {
    if (!n) return
    const t = String(n.type ?? "")
    const isLiteral =
      t === "string" || t === "template_string" || t === "string_literal" ||
      t === "interpreted_string_literal" || t === "raw_string_literal" ||
      t === "line_string_literal" || t === "multi_line_string_literal" ||
      t === "string_content" || t === "verbatim_string_literal" ||
      t === "char_literal"
    if (isLiteral) {
      out.push(unquote(String(n.text ?? "")))
      return
    }
    if (t === "concatenated_string") {
      for (const c of allChildren(n)) visit(c)
      return
    }
    for (const c of allChildren(n)) visit(c)
  }
  visit(node)
  return out
}

/** The enclosing function/method/symbol name for a call node, or null. */
export function enclosingFunctionName(node: TSNode): string | null {
  let p = node?.parent ?? null
  while (p) {
    const t = String(p.type ?? "")
    if (
      t === "function_declaration" || t === "function_definition" || t === "method_definition" ||
      t === "method_declaration" || t === "function" || t === "method_signature" ||
      t === "function_body" || t === "function_item" || t === "method" ||
      t === "function_definition" || t === "func_literal"
    ) {
      for (const c of childNodes(p)) {
        if (c.type === "identifier" || c.type === "simple_identifier" || c.type === "property_identifier" ||
            c.type === "name" || c.type === "field_identifier") {
          return String(c.text ?? "")
        }
      }
    }
    p = p.parent
  }
  return null
}
