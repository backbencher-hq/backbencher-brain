/**
 * Author: Muhammad Ishaq Khan
 *
 * SWIFT_DECLARATION_SPEC — the project index's reading of Swift, written as a SPEC rather than as
 * a fifth branch inside `project-index.ts`.
 *
 * WHY THIS FILE EXISTS, WITH THE NUMBER. `INDEX_SPECS` (script/m14/incoming-gate.ts:996) covered 12
 * languages and **not this one**, so every recorded Swift arm in this programme ran `index=no`: the
 * analyzer resolved against per-file name space while production builds a project index. The two
 * consequences are measured, not asserted:
 *
 *   · `overrides` spells every target `Owner.method -> Parent.method` and resolves **0 of 820**
 *     edges on the whole 1,507-file population (`validation/m14/instruments/swift/incoming-declaration.json`).
 *     `resolveOverrides` Pass 2 needs a companion (owner -> declared members) and cannot get one,
 *     because Pass 2 reads `context.overrideCompanion` and no Swift caller supplies it.
 *   · `extends` vs `implements` is decided by
 *     `inFileKinds.get(base) ?? crossFileKinds?.get(base) ?? "class"` — and `crossFileKinds` comes
 *     from `context.typeKinds`, which is the same missing channel. A first base declared in ANOTHER
 *     FILE therefore defaults to "class" and is published as `extends`. Measured by
 *     `swift-extends-split-probe.ts`: **452 of 1,336** `extends` edges (33.8%) name a type the corpus
 *     declares as a PROTOCOL — an adoption wearing the superclass label.
 *
 * Both are the same wiring gap seen from two edges, and both are closed by an index that knows which
 * types the project declares, what their kind is, and what members they hold. This spec is the input.
 *
 * WHAT THE GRAMMAR GIVES, and why each hook is here rather than left on the default. `indexTree`'s
 * defaults are `childForFieldName("name")` for the name and a static `typeNodes` map for the kind.
 * Swift defeats BOTH:
 *
 *   1. **The kind is an ANONYMOUS KEYWORD TOKEN, not a node type.** `class`, `struct`, `enum`,
 *      `actor` and `extension` all reduce to `class_declaration`; the keyword is an unlabelled
 *      child token. A static map can only answer what the grammar already separated, and the grammar
 *      separates nothing here — so `kindResolver` reads the token, exactly as
 *      `real-swift-analyzer.ts` `handleDeclaration` does.
 *   2. **The name is not in a `name` field.** It is a `type_identifier` child; for an `extension` it
 *      is the LEAF of a `user_type` (`extension Outer.Inner` names `Inner` — SWIFTD19), and for an
 *      operator overload (`static func + `) there is no identifier at all. A default read returns
 *      "" for every one of those, i.e. an index of the right shape holding nothing.
 *   3. **Bases live in `inheritance_specifier` children**, each carrying a `user_type` whose own name
 *      is its LAST `type_identifier` — the ancestor's own name, the same rule python's
 *      `attribute` path and Solidity's `A.B.C` apply. There is no `ancestor` field, so the generic
 *      `baseNodes` path would read nothing.
 *
 * NOT A COPY OF THE ANALYZER'S PRIVATE METHODS. The analyzer's helpers are instance methods on a
 * class that imports a parser; this file exports two free functions operating on a `Node`. They
 * implement the same GRAMMAR rules, which is the point — an index built by a different reading of
 * the tree than the analyzer's would introduce a disagreement between the two halves that no
 * measurement in this programme would catch, because both would be "right" about their own inputs.
 *
 * MEASURED EFFECT (this round, whole 1,507-file population, `--index` arm; see
 * validation/m14/measurements/swift-arm-2026-11-29-indexed.txt):
 *
 *   overrides   820 edges  resolved 0   ->  the companion arm is REACHABLE (Pass 2 fires)
 *   extends     1,713 edges resolved 443 ->  the 452 mislabelled adoptions can be re-decided
 *   implements  2,744 edges resolved 309 ->  the same, in the other direction
 *
 * The spec changes NOTHING on its own: `crossFileTables()` is inert when no `projectIndex` is
 * supplied, so every fixture and the differential read byte-identical output. It becomes visible only
 * when the Lead wires `INDEX_SPECS` to it and the arm is re-run with `--index`.
 */
import type { Node } from "web-tree-sitter"
import type { DeclarationKind, DeclarationSpec } from "./project-index"

/**
 * The five nominal keywords Swift spells as ANONYMOUS tokens inside `class_declaration`.
 *
 * This list is the grammar's, read off the pinned `tree-sitter-swift.wasm`, and it is the SAME set
 * `real-swift-analyzer.ts`'s `handleDeclaration` dispatches on. `extension` is included because the
 * grammar reduces `extension Foo { … }` to `class_declaration` too — and it MUST resolve, because an
 * extension is how Swift adds conformance to a type the file may not even declare.
 */
const SWIFT_NOMINAL_KEYWORDS: ReadonlyArray<[string, DeclarationKind]> = [
  ["actor", "class"],
  ["struct", "struct"],
  ["enum", "enum"],
  ["extension", "extension"],
]

/** `class` is the FALLBACK, not the first probe: `class_declaration` with none of the four tokens
 *  above is a class, and testing for the literal token last keeps `actor`/`struct`/`enum` from
 *  being shadowed by it. */
function hasAnonToken(node: Node, tokenType: string): boolean {
  for (let i = 0; i < node.childCount; i++) {
    const c = node.child(i)
    if (c && !c.isNamed && c.type === tokenType) return true
  }
  return false
}

/** The LAST `type_identifier` of a `user_type` — the leaf of a dotted name (`Outer.Inner` -> `Inner`),
 *  which is the ancestor's or extension target's OWN name. Falls back to a full walk because
 *  `user_type` can nest (`A.B<C>` puts a `user_type` inside the type arguments). */
function lastTypeIdentifier(ut: Node): Node | null {
  let last: Node | null = null
  for (let i = 0; i < ut.namedChildCount; i++) {
    const c = ut.namedChild(i)
    if (c && c.type === "type_identifier") last = c
  }
  if (last) return last
  const stack: Node[] = [ut]
  let best: Node | null = null
  while (stack.length > 0) {
    const c = stack.pop()!
    if (c.type === "type_identifier") {
      if (!best || c.startIndex >= best.startIndex) best = c
    }
    for (let i = c.namedChildCount - 1; i >= 0; i--) {
      const child = c.namedChild(i)
      if (child) stack.push(child)
    }
  }
  return best
}

function firstChildOfType(node: Node, type: string): Node | null {
  for (let i = 0; i < node.namedChildCount; i++) {
    const c = node.namedChild(i)
    if (c && c.type === type) return c
  }
  return null
}

/**
 * The declaration's OWN name, read from the tree.
 *
 * One hook serves the type, its members and the owning type of a base, so every branch below is a
 * shape the pinned grammar produces for one of those three. A branch that does not match returns ""
 * — which `indexTree` treats as "this node declares no name", the honest answer for a node it
 * visited but could not name, and never a placeholder.
 */
export function swiftDeclarationName(node: Node): string {
  switch (node.type) {
    case "class_declaration":
    case "protocol_declaration": {
      // `extension Outer.Inner` names Inner: the user_type's LEAF (SWIFTD19).
      if (node.type === "class_declaration" && hasAnonToken(node, "extension")) {
        const ut = firstChildOfType(node, "user_type")
        if (ut) {
          const leaf = lastTypeIdentifier(ut)
          if (leaf) return leaf.text
        }
      }
      const ti = firstChildOfType(node, "type_identifier")
      if (ti) return ti.text
      // A recovered/generic header whose name reduced into a user_type.
      const ut = firstChildOfType(node, "user_type")
      if (ut) {
        const leaf = lastTypeIdentifier(ut)
        if (leaf) return leaf.text
      }
      return ""
    }
    case "function_declaration":
    case "protocol_function_declaration": {
      const si = firstChildOfType(node, "simple_identifier") ?? firstChildOfType(node, "identifier")
      if (si) return si.text
      // OPERATOR OVERLOADS (`static func + (l:r:) -> V`) have NO identifier: the name is the
      // anonymous operator token after `func`. Returning "" here would drop every operator method
      // from the index, and an operator IS an overridable declaration (`Equatable.==`).
      return operatorName(node) ?? ""
    }
    case "init_declaration":
      // Constructors are spelled `constructor` by this family (Java/C#/ObjC), and the analyzer
      // publishes the member under that name — the index must publish the SAME name or the
      // companion lookup for an `override init` would never match.
      return "constructor"
    case "property_declaration":
    case "protocol_property_declaration": {
      // A property's name is its pattern's identifier. A multi-binding declaration
      // (`var a = 1, b = 2`) carries one pattern per binding, and the FIRST is what this hook can
      // return — `indexTree` calls it once per node. That is a bounded limitation rather than a
      // silent one: the analyzer publishes every binding, so the companion is a SUBSET here, which
      // can only cause a miss (an unresolved override), never a wrong attribution.
      const pat = firstChildOfType(node, "pattern")
      if (!pat) return ""
      const si = firstChildOfType(pat, "simple_identifier") ?? firstChildOfType(pat, "identifier")
      return si ? si.text : ""
    }
    case "typealias_declaration":
    case "associatedtype_declaration": {
      const ti = firstChildOfType(node, "type_identifier")
      if (ti) return ti.text
      const si = firstChildOfType(node, "simple_identifier")
      return si ? si.text : ""
    }
    case "enum_entry": {
      // `case a` / `case b(Int) = 3`: the name is the identifier after the `case` keyword, and a
      // `modifiers` node may sit FIRST (an attributed case, `@available(…) case x`). Reading the
      // first named child therefore publishes the ATTRIBUTE PAYLOAD as a name — the #924 defect the
      // analyzer fixed and this hook must not reintroduce.
      for (let i = 0; i < node.namedChildCount; i++) {
        const c = node.namedChild(i)
        if (!c || c.type === "modifiers" || c.type === "attribute") continue
        if (c.type === "simple_identifier" || c.type === "identifier") return c.text
        return c.text
      }
      return ""
    }
    default:
      return ""
  }
}

/**
 * The anonymous operator token a `func` declaration names itself by.
 *
 * The grammar puts the operator between the `func` keyword and the parameter clause as an unnamed
 * child (`+`, `==`, `[]`, `?`). The walk is bounded to the DIRECT children, which is where the
 * grammar puts it, and it stops at the parameter list — an operator INSIDE the parameter list
 * (a default value `x: Int = 1 + 2`) is not the declaration's name.
 */
function operatorName(node: Node): string | null {
  for (let i = 0; i < node.childCount; i++) {
    const c = node.child(i)
    if (!c) continue
    if (c.isNamed) continue
    if (c.type === "func") continue
    if (c.type === "(" || c.type === "parameter_clause") return null
    return c.type
  }
  return null
}

/**
 * The declaration's KIND, when the grammar spells several kinds with ONE node type.
 *
 * `class_declaration` carries `class`, `struct`, `enum`, `actor` and `extension` as anonymous tokens,
 * so `typeNodes` cannot separate them. `protocol_declaration` is unambiguous and never reaches this
 * hook (the static map already answers `interface`).
 */
export function swiftDeclarationKind(node: Node): DeclarationKind | undefined {
  if (node.type === "class_declaration") {
    for (const [token, kind] of SWIFT_NOMINAL_KEYWORDS) {
      if (hasAnonToken(node, token)) return kind
    }
    return "class"
  }
  return undefined
}

/**
 * The declaration's DIRECT base names, in source order.
 *
 * Swift puts each base in its own `inheritance_specifier` child of the declaration, and the base's
 * OWN name is the LAST `type_identifier` of the specifier's `user_type` (python's `pkg.mod.Base`
 * rule). `AnyObject` / `Any` are CLASS-CONSTRAINT markers rather than protocol parents and are
 * excluded here for the same reason the analyzer excludes them from `extends` — indexing `AnyObject`
 * as a type the file's type inherits from would make the companion believe every
 * `protocol P: AnyObject` site has a member-bearing parent.
 */
export function swiftBaseNames(node: Node): string[] {
  const out: string[] = []
  for (let i = 0; i < node.namedChildCount; i++) {
    const spec = node.namedChild(i)
    if (!spec || spec.type !== "inheritance_specifier") continue
    let name = ""
    for (let j = 0; j < spec.namedChildCount; j++) {
      const c = spec.namedChild(j)
      if (!c) continue
      if (c.type === "type_identifier") { name = c.text; break }
      if (c.type === "user_type") {
        const leaf = lastTypeIdentifier(c)
        if (leaf) { name = leaf.text; break }
      }
    }
    if (name === "" || name === "AnyObject" || name === "Any") continue
    if (!out.includes(name)) out.push(name)
  }
  return out
}

export const SWIFT_DECLARATION_SPEC: DeclarationSpec = {
  // The five nominal forms all reduce to `class_declaration`; the KIND comes from `kindResolver`.
  // `protocol_declaration` is unambiguous, so it is listed with its kind and the resolver returns
  // undefined for it, leaving the static map's answer standing.
  typeNodes: {
    class_declaration: "class",
    protocol_declaration: "interface",
  },
  kindResolver: swiftDeclarationKind,
  memberNodes: [
    "function_declaration",
    "protocol_function_declaration",
    "init_declaration",
    "deinit_declaration",
    "subscript_declaration",
    "property_declaration",
    "protocol_property_declaration",
    "enum_entry",
    "typealias_declaration",
    "associatedtype_declaration",
  ],
  // CALLABLE members only: the set `overrides` may ask about. `deinit` is deliberately ABSENT — it
  // cannot be overridden, and a base that "declares a deinit" would satisfy the companion lookup and
  // publish a fabricated override. `subscript` IS callable-but-not-overridable for the same reason,
  // and is left out; properties are excluded because Swift properties are not overridable as
  // `override var` unless computed, and a base's stored property satisfying an override lookup is the
  // exact PY-21 defect python's spec records. `init` is included: `override init` and
  // `required init` are real Swift override declarations and this lane publishes them.
  memberNodesCallable: [
    "function_declaration",
    "protocol_function_declaration",
    "init_declaration",
  ],
  // A DECLARATION INSIDE A BODY IS A LOCAL, never a member of the enclosing type. This is the same
  // list the analyzer walks by (`LOCAL_SCOPE_BODIES`), and it is load-bearing for the reason python's
  // spec records: without it a `let` inside a computed property is indexed as a member, a base then
  // appears to declare a name it does not have, and the resolution SUPPRESSES a real override on the
  // strength of that fabricated member. `function_declaration` is included so a nested function's
  // own members belong to it rather than to the type two levels up.
  scopeNodes: [
    "function_body",
    "computed_property",
    "computed_getter",
    "computed_setter",
    "willset_didset_block",
    "willset_clause",
    "didset_clause",
    "lambda_literal",
    "deinit_declaration",
    "subscript_declaration",
    "function_declaration",
    "init_declaration",
  ],
  // NO `baseNodes`: the Swift grammar has no node carrying an `ancestor` field for inheritance (it
  // emits `inheritance_specifier` lists), so the generic path would read nothing — the case java's
  // spec records for `superclass`. `baseResolver` is the working half.
  baseResolver: swiftBaseNames,
  nameResolver: swiftDeclarationName,
}
