// ─────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — the shared AST safety primitives: identifier occurrences
//   tagged with grammar node identity, the comment/string syntax mask, declared
//   names, body ranges, comment sites, and the freshness assertions an edit uses
//   to prove its bounds come from bytes on disk.
// WHICH TOOL IT SERVES — bb_edit (all modes: write, update, insert, delete,
//   refactor, batch), and any read path that must distinguish live code from
//   comments and string literals.
// WHY IT IS SHAPED THIS WAY — a rename or a delete is decided by IDENTITY, not by
//   text: whether an occurrence is a reference depends on its grammar node and
//   parent, and whether a byte is live code depends on the syntax tree, not on a
//   character scanner. The primitives here therefore return structures carrying
//   node types and exact ranges; callers compare those, and a bare substring match
//   cannot stand in for one. The mask is a Uint8Array walked once per parse so the
//   classifier is O(bytes) and allocation-free at the per-occurrence level, and
//   the tree is released by the caller that owns the parse (a transient tree
//   leaked per edit is a real leak on a large project).
// WHERE ITS EVIDENCE LIVES — validation/tools/bb_edit/** (mask/body probes and
//   artifacts); gates: script/m13/verify-edit-mask.ts,
//   script/m13/verify-edit-body.ts, script/m15/verify-edit-mask.ts, and
//   script/m15/verify-edit-regex.ts for the no-regex rule.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/intelligence/edit/edit-engine.ts,
//   src/ast/import-pruner.ts, src/ast/brain-surgical-patcher.ts, and those gates.
// CONTRACTS IT MUST NOT BREAK — an occurrence is only ever reported with the node
//   identity that made it one; a mask byte is 1 for live code and 0 for a
//   comment/string byte; no regular expression classifies source here; a parse
//   failure returns a typed error rather than a partial guess.
// ─────────────────────────────────────────────────────────────────────────────

// safety-primitives.ts — (B4): shared safety primitives for the edit
// tool and any read path that must distinguish live code from comments/strings.
//
// Why this exists: the edit engine previously used a hand-rolled, JS/C-only
// character scanner (codeMask) and a raw-text substring scan (identifierOffsets)
// to decide what to rename. That is text substitution, not AST identity. These
// primitives replace both with tree-sitter-derived structures:
//
//   1. extractIdentifierOccurrences — identity-tagged reference sites (each
//      carries its grammar node type, parent type, and exact byte range), never
//      a raw-text substring match.
//   2. buildSyntaxMask / collectMaskedRanges — per-language comment/string
//      masking derived from the grammar's own comment/string nodes, with
//      interpolation code (${...}, #{...}, f-strings, $var) correctly re-exposed
//      as live code.
//   3. assertFreshFiles / assertFreshSymbols — freshness assertions reusable on
//      every symbol/relationship/file read path (not just the target symbol).
//
// No regex is used to classify code vs comment/string: the tree-sitter grammar
// is the sole source of truth. The only regex in this file is inside
// ASTEngine.parseTree's C/C++ compiler-extension normalization, which is shared
// with parseFile so byte offsets always agree.

import { ASTEngine } from "./engine"
import { checkFileFreshness, checkSymbolFreshness } from "../brain/freshness"

// ============================================================================
// TYPES
// ============================================================================

/** A single identifier-like reference site extracted from the syntax tree. */
export interface IdentifierOccurrence {
  /** The exact source text of this occurrence (unchanged bytes). */
  text: string
  /** Byte offsets into the original file content (0-indexed, [start, end)). */
  startIndex: number
  endIndex: number
  /** Grammar node type: "identifier", "type_identifier", "field_identifier", … */
  nodeType: string
  /** Parent node type: "call_expression", "variable_declarator", … */
  parentType: string
  /** True when this occurrence is the member name of a dotted access or a
   *  property key (obj.name / obj.name() / { name }), not automatically a
   *  standalone reference. A rename engine must NOT treat it as a reference
   *  unless the receiver resolves to a MODULE/NAMESPACE binding (see
   *  `memberReceiver`): `pkg.F` and `import * as ns; ns.f` ARE references to F,
   *  `obj.method` on a value is not. */
  isMemberName: boolean
  /** When `isMemberName` is true: the simple identifier spelling of the access's
   *  receiver/operand (`modules` in `modules.LoadModules`, `m` in `m.target`,
   *  `obj` in `obj.method`), or null when the receiver is not a simple
   *  identifier (a call, indexed expression, nested access, …).
   *
   *  This is the evidence a consumer needs to distinguish a package/namespace
   *  reference from a value-receiver member without re-parsing: the consumer
   *  resolves the receiver against the file's imports (Go package import, TS/JS
   *  `import * as`, Python module import). Populated by extraction, never by
   *  text scanning. */
  memberReceiver?: string | null
  /** The tree-sitter field this occurrence fills in its parent node
   *  ("name", "value", "left", "right", "object", "key", …) or null when it
   *  fills no named field. Lets classification distinguish `x = <ref>` (right
   *  side is a use) from `x = <binding>` (left side binds) without text scans. */
  parentField: string | null
  /** Set when the occurrence is a Python import-statement name, naming its role:
   *  `module` is a path/package component (`target` in `import target` or the
   *  module half of `from target import target`), `symbol` is the imported item
   *  (`target` after `import`), and `alias` is the local binding after `as`.
   *  Only the imported symbol can be renamed with the declaration; rewriting a
   *  module path or the user's chosen alias would corrupt the import. */
  importRole?: "module" | "symbol" | "alias"
  /** 1-indexed line/column (column is 1-indexed to match tree-sitter display). */
  startLine: number
  startColumn: number
  endLine: number
  endColumn: number
}

/** A byte range that is comment/string literal (masked) or re-exposed code. */
export interface MaskedRange {
  startIndex: number
  endIndex: number
  kind: "comment" | "string"
  nodeType: string
}

export interface BodyRange {
  startIndex: number
  endIndex: number
  nodeType: string
}

/**
 * A name INTRODUCED by a declaration node, taken from the grammar's own `name`
 * field rather than from a text pattern.
 *
 * bb_edit's `update` mode has to answer "is this new content the symbol's
 * own declaration, or a fragment to splice into its body?". It used to answer
 * with two regexes that required a keyword (`function`, `def`, `fn`, …) or a
 * modifier (`public`, `static`, …) IMMEDIATELY before the symbol name. Kotlin's
 * `fun`, a C-family return type between the modifier and the name, a Haskell
 * binding with no keyword at all and a bare class method fragment all failed
 * that test, so a FULL declaration was spliced into the old body as if it were a
 * body fragment — measured: Kotlin, C# and Dart got a nested duplicate
 * declaration and `validated: true` (script/m71/probe-edit-review.ts).
 *
 * This is the structural half of the replacement: every node that is a
 * declaration CONTAINER and exposes its declared name through a `name` field
 * contributes one entry here, whatever the grammar calls its identifier node
 * (PHP names it `name`, Kotlin `simple_identifier`, Haskell `variable` — the
 * occurrence extractor sees none of those, the name field sees all of them).
 */
export interface DeclaredName {
  /** The declared identifier's exact text. */
  text: string
  /** Byte range of the NAME node itself. */
  startIndex: number
  endIndex: number
  /** The declaration container's node type (function_declaration, method_definition, …). */
  declarationType: string
  /** Byte range of the whole DECLARATION node. */
  declarationStart: number
  declarationEnd: number
}

export interface SafetyParse {
  /** comment sites read from the tree before it is released. */
  commentSites: CommentSite[]

  /** names the fragment/file DECLARES, from each declaration's `name` field. */
  declaredNames: DeclaredName[]
  /** tree-sitter reported an ERROR node anywhere in the tree. */
  hasSyntaxError: boolean

  language: string
  content: string
  /** Byte mask: 1 = live code, 0 = comment/string-literal byte. */
  mask: Uint8Array
  /** Identifier-like reference sites (AST identity, not text scan). */
  occurrences: IdentifierOccurrence[]
  /** Comment + string-literal ranges (what buildSyntaxMask masks out). */
  maskedRanges: MaskedRange[]
  /** Code ranges re-exposed inside strings (interpolation), kept live. */
  codeRanges: MaskedRange[]
  /** Byte ranges of body blocks ({ }, indented block, do/end) in source order. */
  bodyRanges: BodyRange[]
}

export interface StaleEntry {
  fileId: string
  path: string
  status: "stale" | "missing"
}

// ============================================================================
// NODE-TYPE CLASSIFICATION
// ============================================================================

/** Identifier-like container nodes that wrap sub-identifiers (not leaf sites). */
const NON_LEAF_IDENTIFIER_TYPES = new Set([
  "scoped_identifier",
  "scoped_type_identifier",
  "qualified_identifier",
  "aliased_identifier",
  "qualified_name",
])

/** Reference sites that do not use an "*identifier" node type in their grammar. */
const EXTRA_REFERENCE_TYPES = new Set([
  "variable_name", // PHP $var, Bash $var
  "simple_variable", // PowerShell $var
  "variable", // Haskell function/pattern var, PowerShell $var (named node)
  "constructor", // Haskell data constructor
  "type", // Haskell type name (named node; anonymous `type` keywords are excluded by isNamed)
  "module", // Haskell module name (named node)
  "constant", // Ruby CONST
])

/** True when a node type is an identifier-like reference site. */
export function isIdentifierNodeType(type: string): boolean {
  if (!type || NON_LEAF_IDENTIFIER_TYPES.has(type)) return false
  return type === "identifier" || type.endsWith("identifier") || EXTRA_REFERENCE_TYPES.has(type)
}

/** True when a node type is a comment in any supported grammar. */
export function isCommentNodeType(type: string): boolean {
  const t = type.toLowerCase()
  return (
    t === "comment" ||
    t.endsWith("comment") || // line_comment, block_comment, doc_comment, container_doc_comment, documentation_comment
    t === "shebang" ||
    t === "haddock" || // Haskell doc comments
    t === "marginalia" // SQL /* ... */ block comments (tree-sitter-sql)
  )
}

/** True when a node type is a string literal in any supported grammar. */
export function isStringNodeType(type: string): boolean {
  const t = type.toLowerCase()
  return (
    t.includes("string") || // string, string_content, string_fragment, string_literal, raw_string, template_string, string_value, string_scalar, interpolated_string, here_string, triple_quoted_string, verbatim_string_literal, multiline_string_literal, string_start/end, line_string_literal, …
    t.includes("heredoc") || // heredoc, heredoc_body, heredoc_beginning, heredoc_end, heredoc_template
    t === "charlist" || // Elixir '...'
    t === "str_lit" || // Clojure "..."
    t === "char_lit" || // Clojure \a character literal
    t === "literal" || // SQL string/numeric literal; Haskell literal container (string/integer/char — all non-reference bytes)
    t === "double_quote_scalar" || // YAML "..."
    t === "single_quote_scalar" || // YAML '...'
    t.startsWith("block_scalar") // YAML | / > multiline scalars
  )
}

/** Grammar node types that are inherently member/property identifiers (the
 *  field/property/method name in a dotted access or object literal — never a
 *  standalone reference to the renamed symbol). */
export const MEMBER_NODE_TYPES = new Set([
  "property_identifier",
  "field_identifier",
  "shorthand_property_identifier",
  "statement_identifier",
  "label_name",
])

/** Field names that hold the receiver/access of a dotted access. */
const MEMBER_ACCESS_OBJECT_FIELDS = ["object", "receiver"]
/** Field names that hold the member/name/field/property of a dotted access. */
const MEMBER_ACCESS_NAME_FIELDS = ["name", "property", "field", "attribute", "member"]

/** Field names scanned to tag each occurrence with its parent-field role.
 *  Positional identity (same byte range as the field's child) is checked, so
 *  this is AST structure, never text. */
const PARENT_FIELD_CANDIDATES = [
  "name", "value", "left", "right", "key", "target", "pattern", "object",
  "receiver", "property", "field", "attribute", "member", "alias", "operator",
  "type", "body", "expression", "arguments", "initializer", "declarator",
]

/** Which field of the parent this occurrence fills (byte-identity match). */
export function parentFieldOf(node: any): string | null {
  const parent = node?.parent
  if (!parent || typeof parent.childForFieldName !== "function") return null
  for (const f of PARENT_FIELD_CANDIDATES) {
    const child = parent.childForFieldName(f)
    if (child && child.startIndex === node.startIndex && child.endIndex === node.endIndex) return f
  }
  return null
}

/** True when an `import_statement` node is the Python shape: a `dotted_name` or
 *  `aliased_import` child (or `.`/`*` for relative/wildcard) with no `source`
 *  string field, which TS/JS always carries. Structural — never by file name. */
function isPythonImportStatement(node: any): boolean {
  if (typeof node.childForFieldName === "function" && node.childForFieldName("source")) return false
  for (let i = 0; i < node.namedChildCount; i++) {
    const child = node.namedChild(i)
    const type = String(child?.type ?? "")
    if (type === "dotted_name" || type === "aliased_import" || type === "namespace_import" || type === "wildcard_import") return true
  }
  return false
}

/**
 * The role a Python import-statement identifier plays, derived from the node's
 * ancestors and named fields (never from text):
 *
 *   `module` — a module/package path component (`target` in `import target`, or
 *              the `module_name` field of `from target import target`).
 *   `symbol` — the imported item named after `import`.
 *   `alias`  — the local binding named after `as`.
 *
 * Returns undefined when the identifier is not inside an import statement. The
 * walk climbs ancestors and checks the grammar's own fields, so nested shapes
 * (`from . import x`, `from m import (a, b)`, `import a.b as c`) all classify.
 */
export function pythonImportRoleOf(node: any): "module" | "symbol" | "alias" | undefined {
  let insideAlias = false
  let cur = node
  while (cur && cur.parent) {
    const parent = cur.parent
    if (typeof parent.childForFieldName === "function") {
      const aliasField = parent.childForFieldName("alias")
      if (aliasField && aliasField.startIndex <= node.startIndex && node.endIndex <= aliasField.endIndex) {
        insideAlias = true
      }
    }
    if (parent.type === "import_from_statement") {
      if (insideAlias) return "alias"
      const moduleField = typeof parent.childForFieldName === "function" ? parent.childForFieldName("module_name") : null
      if (moduleField && moduleField.startIndex <= node.startIndex && node.endIndex <= moduleField.endIndex) return "module"
      return "symbol"
    }
    // `import_statement` is shared by TS/JS (`import { x } from './a'`) and
    // Python (`import target`, `import target as t`). Only the Python shape is
    // claimed here: its children are `dotted_name`/`aliased_import` directly and
    // it has no `source` string field. A TS/JS specifier is left unclassified.
    if (parent.type === "import_statement" && isPythonImportStatement(parent)) {
      if (insideAlias) return "alias"
      return "module"
    }
    // A rename to a Python keyword (`target` → `class`) turns the import into an
    // ERROR node. The module path still sits between the `from` and `import`
    // tokens, so recover its role structurally rather than re-flagging it as a
    // leftover reference; the syntax failure itself is reported by validateFile.
    if (parent.type === "ERROR" || parent.type === "ERROR_NODE") {
      let fromEnd = -1
      let importStart = -1
      let hasStringChild = false
      for (let i = 0; i < parent.childCount; i++) {
        const c = parent.child(i)
        if (c.type === "from" && fromEnd < 0) fromEnd = c.endIndex
        if (c.type === "import" && importStart < 0) importStart = c.startIndex
        if (c.type === "string" || c.type === "string_fragment") hasStringChild = true
      }
      if (!hasStringChild && fromEnd >= 0 && importStart >= 0 && fromEnd <= node.startIndex && node.endIndex <= importStart) return "module"
    }
    cur = parent
  }
  return undefined
}

/**
 * True when a leaf identifier node is the member name of a dotted access
 * (`obj.name`, `obj.name()`, `self.name`) or an object-literal property key —
 * never a standalone reference to a symbol of the same name. Uses grammar node
 * types plus tree-sitter field names (object/receiver vs name/field), not text.
 */
export function isMemberNameNode(node: any): boolean {
  if (MEMBER_NODE_TYPES.has(node.type)) return true
  const parent = node.parent
  if (!parent) return false
  const objNode = MEMBER_ACCESS_OBJECT_FIELDS
    .map((f) => (typeof parent.childForFieldName === "function" ? parent.childForFieldName(f) : null))
    .find((n) => n != null)
  if (!objNode) return false
  // The receiver itself is not a member name (renaming `obj` must rename `obj.name`).
  if (objNode.startIndex === node.startIndex && objNode.endIndex === node.endIndex) return false
  // This node must be the access's name/field/property (not an argument or subexpr).
  const isName = MEMBER_ACCESS_NAME_FIELDS
    .map((f) => (typeof parent.childForFieldName === "function" ? parent.childForFieldName(f) : null))
    .some((n) => n != null && n.startIndex === node.startIndex && n.endIndex === node.endIndex)
  return isName
}

/** Field names that hold the RECEIVER/operand of a dotted access, across the
 *  grammars this engine edits. Wider than MEMBER_ACCESS_OBJECT_FIELDS because
 *  this list only READS the receiver for evidence (it does not change which
 *  nodes are member names): Go `selector_expression` spells it `operand`,
 *  Rust `field_expression` uses `value`, Python `attribute` uses `object`. */
const MEMBER_ACCESS_RECEIVER_FIELDS = ["object", "receiver", "operand", "value"]

/**
 * The simple identifier spelling of a member access's receiver, or null.
 *
 * Only a LEAF identifier/alias counts: `modules.LoadModules` → "modules",
 * `m.target` → "m", `obj.method` → "obj". A call/index/nested-access receiver
 * (`get().target`, `a.b.target`, `xs[0].target`) returns null, because resolving
 * those to an import would require evaluation semantics this layer does not
 * have — and a wrong "module" verdict would rename a value's member.
 */
export function memberReceiverName(node: any): string | null {
  const parent = node.parent
  if (!parent || typeof parent.childForFieldName !== "function") return null
  for (const field of MEMBER_ACCESS_RECEIVER_FIELDS) {
    const receiver = parent.childForFieldName(field)
    if (!receiver) continue
    if (receiver.startIndex === node.startIndex && receiver.endIndex === node.endIndex) continue
    if (receiver.namedChildCount !== 0) return null
    if (!isIdentifierNodeType(String(receiver.type))) return null
    return String(receiver.text ?? "")
  }
  return null
}

/**
 * True when a node type is a function/type BODY container across grammars:
 * brace bodies ({ }), indented blocks (Python), and keyword-terminated bodies
 * (Ruby body_statement, Elixir do_block, Lua block … end). Used by bb_edit
 * inside-top/inside-bottom to find the insertion region without a { } scan.
 */
export function isBodyNodeType(type: string): boolean {
  const t = type.toLowerCase()
  return (
    t.endsWith("body") || // function_body, class_body, interface_body, enum_body, method_body, constructor_body, accessor_body, object_body, impl_body, script_block_body, enum_class_body
    t === "block" || // Rust, Go, Java, C#, Python, Lua, Dart
    t === "compound_statement" || // C/C++, Bash
    t === "statement_block" || // TypeScript/JavaScript
    t === "body_statement" || // Ruby
    t === "do_block" || // Elixir
    t === "script_block" || // PowerShell
    t === "declaration_list" || // C# class/interface/enum body
    t === "field_declaration_list" || // Rust struct / Go struct body
    t === "enum_variant_list" // Rust enum body
  )
}

/**
 * Node types that carry live code INSIDE a string literal and must be
 * re-exposed as code when masking (interpolation/substitution/expansion).
 */
const INTERPOLATION_NODE_TYPES = new Set([
  "template_substitution", // JS/TS `${...}`
  "interpolation", // Ruby #{...}, Python f-string {...}
  "interpolation_expression", // Swift \(...)
  "string_interpolation", // Scala s"...${...}", Dart $expr / ${expr}
  "expansion", // Bash $var / $(...) / ${...}
  "simple_expansion", // Bash $var
  "command_substitution", // Bash $(...)
  "arithmetic_expansion", // Bash $((...))
  "process_substitution", // Bash <(...)
  "subshell", // Bash (...)
  "variable_name", // PHP $var / Bash $var (live code reference)
  "interpolated_expression", // PHP {$var}
])

// ============================================================================
// AST WALKING
// ============================================================================

/** Iterative DFS over all nodes (children array includes named + anonymous). */
function walkNodes(rootNode: any): Generator<any> {
  const stack: any[] = [rootNode]
  return (function* () {
    while (stack.length > 0) {
      const node = stack.pop()
      yield node
      const children = node.children
      for (let i = children.length - 1; i >= 0; i--) stack.push(children[i])
    }
  })()
}

// ============================================================================
// COMMENT/STRING MASKING
// ============================================================================

/**
 * Collect the ranges to mask (comment + string literals) and the ranges to
 * re-expose (interpolation code nested inside those strings). Derived entirely
 * from tree-sitter node types — no character scanning.
 */
export function collectMaskedRanges(tree: any): { masked: MaskedRange[]; code: MaskedRange[] } {
  const masked: MaskedRange[] = []
  const code: MaskedRange[] = []
  for (const node of walkNodes(tree.rootNode)) {
    const type = node.type
    if (isCommentNodeType(type)) {
      masked.push({ startIndex: node.startIndex, endIndex: node.endIndex, kind: "comment", nodeType: type })
      continue // comments are opaque — no nested code
    }
    if (isStringNodeType(type)) {
      masked.push({ startIndex: node.startIndex, endIndex: node.endIndex, kind: "string", nodeType: type })
    }
    if (INTERPOLATION_NODE_TYPES.has(type)) {
      code.push({ startIndex: node.startIndex, endIndex: node.endIndex, kind: "string", nodeType: type })
    }
  }
  return { masked, code }
}

/** Paint masked ranges to 0, then re-expose code ranges to 1. */
export function buildMaskFromRanges(
  masked: MaskedRange[],
  code: MaskedRange[],
  contentLength: number,
): Uint8Array {
  const len = Math.max(0, contentLength)
  const mask = new Uint8Array(len)
  mask.fill(1)
  for (const r of masked) {
    const end = Math.min(r.endIndex, len)
    for (let i = r.startIndex; i < end; i++) mask[i] = 0
  }
  for (const r of code) {
    const end = Math.min(r.endIndex, len)
    for (let i = r.startIndex; i < end; i++) mask[i] = 1
  }
  return mask
}

/** Convenience: build a per-language comment/string mask from a parsed tree. */
export function buildSyntaxMask(tree: any, contentLength: number): Uint8Array {
  const { masked, code } = collectMaskedRanges(tree)
  return buildMaskFromRanges(masked, code, contentLength)
}

/**
 * Node types that DECLARE a name in their `name` field.
 *
 * Deliberately not `isBindingParentType`, which is built for the opposite
 * question ("is this occurrence a binding?") and whose substring rules include
 * `parameter`, `catch_clause` and `import`: a fragment `catch (target) {}` or a
 * parameter list must never be read as a declaration of `target`. This list is
 * measured on the fragments the update path must recognise — see
 * script/m71/probe-declaration-shapes.ts, which prints the node type each
 * language uses for a top-level declaration.
 */
export function isDeclarationContainerType(type: string): boolean {
  const t = type.toLowerCase()
  return (
    t.includes("declarator") || // C/C++ function_declarator; JS/TS variable_declarator
    t.includes("declaration") || // function_declaration, method_declaration, function_declaration_left (F#)
    t.includes("definition") || // function_definition (Python/PHP/Scala), method_definition (TS/JS)
    t.includes("signature") || // Dart function_signature
    t.endsWith("_item") || // Rust function_item
    t.endsWith("_spec") || // Go type_spec
    t === "function" || // Haskell top-level binding
    t === "function_clause" || // Erlang
    // C#: a bare `int Target() { … }` fragment is not inside a class, so the
    // grammar parses it as a LOCAL FUNCTION. Measured shape; without this entry
    // a full C# method declaration is invisible to the structural detector.
    t === "local_function_statement" ||
    t === "method" || // Ruby `def`
    t === "class" || // Ruby class (bare `class` node)
    t === "module" || // Ruby module
    t === "constructor"
  )
}

/**
 * Every name introduced by a declaration node in the tree.
 *
 * The `name` field is required to be a LEAF: a container (scoped_identifier,
 * qualified_name, generic_type) is not a declared name and descending into it
 * would report a fragment of a type expression as a declaration.
 */
export function collectDeclaredNames(tree: any): DeclaredName[] {
  const out: DeclaredName[] = []
  for (const node of walkNodes(tree.rootNode)) {
    if (!node.isNamed) continue
    if (!isDeclarationContainerType(node.type)) continue
    const named = typeof node.childForFieldName === "function" ? node.childForFieldName("name") : null
    let nameNode = named && named.namedChildCount === 0 ? named : null
    if (nameNode === null && named === null) {
      // A grammar may declare the name in a direct child WITHOUT a `name` field.
      // MEASURED: tree-sitter-kotlin's `fun target(): Int { … }` — the name is a
      // `simple_identifier` child with no field, so the field lookup returns null
      // and the whole detector misses Kotlin (which is how a full Kotlin
      // declaration was spliced into its own body). The declared name is the
      // first direct child that is an identifier-like LEAF: keywords are
      // anonymous, and a container (type_parameters, scoped_identifier) is not a
      // leaf, so the name is what is left.
      nameNode =
        (node.children ?? []).find(
          (child: any) =>
            child &&
            child.isNamed &&
            child.namedChildCount === 0 &&
            isIdentifierNodeType(String(child.type)),
        ) ?? null
    }
    if (!nameNode) continue
    const text = String(nameNode.text ?? "")
    if (text.length === 0) continue
    out.push({
      text,
      startIndex: nameNode.startIndex,
      endIndex: nameNode.endIndex,
      declarationType: node.type,
      declarationStart: node.startIndex,
      declarationEnd: node.endIndex,
    })
  }
  return out
}

/** Collect every body-block byte range (see isBodyNodeType) in source order. */
export function collectBodyRanges(tree: any): BodyRange[] {
  const out: BodyRange[] = []
  for (const node of walkNodes(tree.rootNode)) {
    if (!node.isNamed) continue
    if (!isBodyNodeType(node.type)) continue
    out.push({ startIndex: node.startIndex, endIndex: node.endIndex, nodeType: node.type })
  }
  return out
}

/** True when the byte at `index` is live code (not inside a comment/string). */
export function isCodeAt(mask: Uint8Array, index: number): boolean {
  return index < 0 || index >= mask.length || mask[index] === 1
}

// ============================================================================
// REFERENCE-OCCURRENCE EXTRACTION
// ============================================================================

/**
 * Extract identifier-like reference sites from the syntax tree. Each site is an
 * actual grammar node (leaf identifier) with its exact byte range and node type
 * — never a raw-text substring match. Comments are skipped entirely, and string
 * literal content is not an identifier node, so neither produces a site. Code
 * inside interpolation (${...}, #{...}, f-strings) IS parsed as real identifier
 * nodes and is correctly included.
 */
export function extractIdentifierOccurrences(tree: any, content: string): IdentifierOccurrence[] {
  const out: IdentifierOccurrence[] = []
  for (const node of walkNodes(tree.rootNode)) {
    const type = node.type
    if (isCommentNodeType(type)) continue // opaque — never a reference site
    if (!node.isNamed) continue // anonymous tokens (keywords/operators) are never reference sites
    if (!isIdentifierNodeType(type)) continue
    if (node.namedChildCount !== 0) continue // container (scoped/qualified) — descend, not a site
    const text = content.substring(node.startIndex, node.endIndex)
    if (text.length === 0) continue
    const memberName = isMemberNameNode(node)
    const importRole = pythonImportRoleOf(node)
    out.push({
      text,
      startIndex: node.startIndex,
      endIndex: node.endIndex,
      nodeType: type,
      parentType: node.parent ? node.parent.type : "",
      isMemberName: memberName,
      memberReceiver: memberName ? memberReceiverName(node) : null,
      parentField: parentFieldOf(node),
      ...(importRole !== undefined ? { importRole } : {}),
      startLine: node.startPosition.row + 1,
      startColumn: node.startPosition.column + 1,
      endLine: node.endPosition.row + 1,
      endColumn: node.endPosition.column + 1,
    })
  }
  return out
}

/** Filter occurrences to those matching `name` within a byte range [start, end). */
export function occurrencesMatching(
  occurrences: IdentifierOccurrence[],
  name: string,
  start = 0,
  end = Number.MAX_SAFE_INTEGER,
): IdentifierOccurrence[] {
  return occurrences.filter((o) => o.text === name && o.startIndex >= start && o.endIndex <= end)
}

// ============================================================================
// ONE-SHOT PARSE (tree is deleted before returning)
// ============================================================================

/**
 * Parse a file with tree-sitter (shared preprocessing with parseFile), build the
 * syntax mask and identifier occurrences, then delete the tree. The tree is
 * never exposed to the caller, so callers cannot leak WASM memory.
 */
/** One comment node, located by the line it ENDS on (1-based). */
export interface CommentSite {
  endLine: number
  text: string
}

/**
 * Every comment node in a tree, with the line each one ends on.
 *
 * `isCommentNodeType` is the file's OWN predicate (declared above) and is CALLED
 * here rather than re-spelled. A first version of this added a second,
 * near-identical predicate — which is exactly the duplicated-vocabulary drift
 * this repository keeps having to undo, and tsc caught the merged declaration.
 *
 * The line matters more than the text: a documentation comment belongs to a
 * declaration only when it is ADJACENT to it, and "ends on the line immediately
 * above" is the check that makes that decidable.
 */
export function extractCommentSites(tree: any): CommentSite[] {
  const out: CommentSite[] = []
  const stack: any[] = tree?.rootNode ? [tree.rootNode] : []
  while (stack.length > 0) {
    const node = stack.pop()
    if (node === null || node === undefined) continue
    if (isCommentNodeType(String(node.type))) {
      out.push({ endLine: Number(node?.endPosition?.row ?? 0) + 1, text: String(node?.text ?? "") })
    }
    // `children` is an ARRAY. The first version wrote `children - 1` as if it
    // were a length, so the index was NaN, the loop never ran, and the function
    // returned [] for every file — which looks exactly like "this grammar emits no
    // comments". It is the kind of bug that produces a confident empty answer.
    const children = node?.children ?? []
    for (let i = children.length - 1; i >= 0; i--) {
      if (children[i] !== null && children[i] !== undefined) stack.push(children[i])
    }
  }
  return out
}

export async function parseForSafety(filePath: string, content: string): Promise<SafetyParse> {
  const { language, tree, parser, transientLuaGrammar } = await ASTEngine.parseTree(filePath, content)
  try {
    const { masked, code } = collectMaskedRanges(tree)
    return {
      language,
      content,
      mask: buildMaskFromRanges(masked, code, content.length),
      occurrences: extractIdentifierOccurrences(tree, content),
      maskedRanges: masked,
      codeRanges: code,
      bodyRanges: collectBodyRanges(tree),
      commentSites: extractCommentSites(tree),
      declaredNames: collectDeclaredNames(tree),
      hasSyntaxError: Boolean(tree?.rootNode?.hasError),
    }
  } finally {
    try {
      if (tree && typeof tree.delete === "function") tree.delete()
    } catch {}
    if (language === "lua") {
      try {
        if (parser && typeof parser.delete === "function") parser.delete()
      } catch {}
      try {
        if (transientLuaGrammar && typeof transientLuaGrammar.delete === "function") transientLuaGrammar.delete()
      } catch {}
    }
  }
}

// ============================================================================
// FRESHNESS ASSERTIONS (reusable on every read path)
// ============================================================================

/** Collect every fileId whose on-disk content no longer matches the index. */
export function collectStaleFiles(raw: any, fileIds: string[]): StaleEntry[] {
  const out: StaleEntry[] = []
  const seen = new Set<string>()
  for (const fileId of fileIds) {
    if (!fileId || seen.has(fileId)) continue
    seen.add(fileId)
    const f = checkFileFreshness(raw, fileId)
    if (f && f.status !== "fresh") out.push({ fileId, path: f.path, status: f.status })
  }
  return out
}

/** Throw if any file is stale/missing — never silently proceed on stale rows. */
export function assertFreshFiles(raw: any, fileIds: string[], context: string): void {
  const stale = collectStaleFiles(raw, fileIds)
  if (stale.length > 0) {
    const detail = stale.map((s) => `${s.path} (${s.status})`).join(", ")
    throw new Error(`${context}: ${stale.length} file(s) are not fresh — ${detail}`)
  }
}

/** Collect every symbolId whose backing file is stale/missing. */
export function collectStaleSymbols(raw: any, symbolIds: string[]): StaleEntry[] {
  const out: StaleEntry[] = []
  const seen = new Set<string>()
  for (const symbolId of symbolIds) {
    if (!symbolId || seen.has(symbolId)) continue
    seen.add(symbolId)
    const f = checkSymbolFreshness(raw, symbolId)
    if (f && f.status !== "fresh") out.push({ fileId: f.fileId, path: f.path, status: f.status })
  }
  return out
}

/** Throw if any symbol's backing file is stale/missing. */
export function assertFreshSymbols(raw: any, symbolIds: string[], context: string): void {
  const stale = collectStaleSymbols(raw, symbolIds)
  if (stale.length > 0) {
    const detail = stale.map((s) => `${s.path} (${s.status})`).join(", ")
    throw new Error(`${context}: ${stale.length} symbol file(s) are not fresh — ${detail}`)
  }
}
