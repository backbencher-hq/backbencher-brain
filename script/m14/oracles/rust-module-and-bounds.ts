/**
 * The Rust `imports`/`references` oracle for the two sites the lane added on 2026-11-27 — LANE-OWNED.
 *
 * It lives here rather than in `differential.ts` for the reason its siblings (`rust-renders.ts`,
 * `rust-contains.ts`, `rust-overrides.ts`) record: that shared file is edited by several lanes at
 * once, and every line a lane keeps out of a shared file is a line that cannot conflict.
 *
 * ## Why this file exists
 *
 * Two relationship SITES were missing from the rust analyzer, both of them real dependencies the
 * language states explicitly:
 *
 *   1. `mod x;` — a FILE MODULE. The declaration is in this file and the body is in another one, so
 *      the two files stand in a dependency relation. Before 2026-11-27 the analyzer published nothing
 *      for it: 1,308 file-module declarations over the admitted population, 0 rows.
 *   2. a GENERIC PARAMETER'S BOUND (`<T: Repository<User>>`, `<I: IntoIterator<Item = u8>>`) — the
 *      bound names a trait the declaration depends on. The declared-type pass skipped every
 *      `type_parameters` subtree because a parameter LIST declares its own names, and that skip took
 *      the bounds with it.
 *
 * Both are emitted with resolution claims (`importProjectFile` for the module file, the file's own
 * `use`/manifest/prelude evidence for a bound), and the differential — which compares the analyzer's
 * rows against truth derived by a SECOND walker over the same grammar — had no truth for either. The
 * first run after the change read exactly that: ripgrep 30 unexplained `imports` + 33 `references`,
 * cargo 10 + 4. This oracle is the missing half, written the way the lane's other oracles are: the
 * rules below are stated from tree-sitter's own node types and implemented WITHOUT importing the
 * analyzer, so agreement means two walkers agreed.
 *
 * ## What this oracle deliberately does NOT do
 *
 * It does not read `ctx.imports`, does not consult the analyzer's symbol table for the module rows
 * (the module NAME is the written target — the declaration's identity is the analyzer's claim, not
 * the oracle's), and it does not attempt an INLINE module (`mod x { … }`), which is not a file
 * dependency and emits nothing. Bindings, aliases and the `importProjectFile` claim are not this
 * file's business either: `import-claim-census.mts` and `incident-gate` verify those.
 */

export type RustOracleEdge = { label: "imports" | "references"; from: string; target: string }

/** The item node types that can OWN a generic parameter list or hold a `mod` declaration. */
const OWNER_ITEM_TYPES = new Set([
  "function_item", "function_signature_item", "struct_item", "union_item", "enum_item",
  "trait_item", "type_item", "associated_type", "const_item", "static_item", "mod_item", "impl_item",
])

/** The named children of `type_parameters` that DECLARE a parameter. */
const PARAM_ITEM_TYPES = new Set(["type_parameter", "const_parameter", "lifetime_parameter"])

/** The type-node kinds a bound may be written as. */
const BOUND_TYPE_KINDS = new Set(["type_identifier", "scoped_type_identifier", "generic_type"])

function namedChildren(n: any): any[] {
  const out: any[] = []
  for (let i = 0; i < n.namedChildCount; i++) {
    const c = n.namedChild(i)
    if (c) out.push(c)
  }
  return out
}

/** The unwrapped nominal LEAF of an impl's implemented type: `&mut Foo<T>` -> `Foo`. */
function implTypeLeaf(typeNode: any): string | null {
  let cur: any = typeNode
  for (let guard = 0; cur && guard < 16; guard++) {
    const t = String(cur.type)
    if (t === "reference_type" || t === "pointer_type" || t === "parenthesized_type") {
      const inner = cur.childForFieldName?.("type") ?? cur.namedChild(cur.namedChildCount - 1)
      if (!inner) return null
      cur = inner
      continue
    }
    break
  }
  if (!cur) return null
  const t = String(cur.type)
  if (t !== "type_identifier" && t !== "primitive_type" && t !== "scoped_type_identifier" && t !== "generic_type") return null
  const text = String(cur.text)
  const lt = text.indexOf("<")
  const bare = lt >= 0 ? text.slice(0, lt) : text
  const segs = bare.split("::").filter((x) => x.length > 0)
  return segs.length > 0 ? segs[segs.length - 1] : null
}

/**
 * THE NAME an edge is written FROM, for the two sites here: the nearest enclosing declaration.
 * An `impl` block has no name field of its own, so its source is the implemented type's LEAF — the
 * same identity the analyzer's impl-block edges use — and a node with no nameable owner yields
 * `null` (the analyzer refuses the edge rather than spelling a placeholder).
 */
function enclosingSourceName(node: any): string | null {
  for (let p = node.parent; p; p = p.parent) {
    if (!OWNER_ITEM_TYPES.has(String(p.type))) continue
    if (String(p.type) === "impl_item") {
      const leaf = implTypeLeaf(p.childForFieldName?.("type"))
      // A BLANKET IMPL NAMES NO TYPE OF THIS FILE (2026-11-28): when the implemented type is one of
      // the block's own parameters (`impl<P: Bound> Trait for P`) the parameter may not occupy a
      // source slot, and the analyzer writes the bound from the family's synthetic CONTAINER
      // (`anonymous_impl`) instead. The oracle derives the same identity so the two sides stay
      // comparable row for row.
      if (leaf === null) return "anonymous_impl"
      if (implParameterNames(p).has(leaf)) return "anonymous_impl"
      return leaf
    }
    const nm = p.childForFieldName?.("name")
    return nm && String(nm.text).length > 0 ? String(nm.text) : null
  }
  return null
}

/** The generic PARAMETER names an impl block binds. */
function implParameterNames(implNode: any): Set<string> {
  const out = new Set<string>()
  const tp = implNode.childForFieldName?.("type_parameters")
  if (!tp) return out
  const stack: any[] = [tp]
  while (stack.length > 0) {
    const n = stack.pop()
    if (String(n.type) === "type_parameter" || String(n.type) === "const_parameter") {
      const id = n.namedChild(0)
      if (id) out.add(String(id.text))
    }
    for (const c of namedChildren(n)) stack.push(c)
  }
  return out
}
/** The parameter NAMES an item declares — never the names inside its bounds. */
function parameterNamesOf(item: any): Set<string> {
  const out = new Set<string>()
  const tp = item.childForFieldName?.("type_parameters")
  if (!tp) return out
  for (const p of namedChildren(tp)) {
    if (!PARAM_ITEM_TYPES.has(String(p.type))) continue
    const nm = p.namedChild(0)
    if (nm && (String(nm.type) === "type_identifier" || String(nm.type) === "identifier")) out.add(String(nm.text))
  }
  return out
}

/** The parameter names in scope for a node: EVERY enclosing generic item, not only the first.
 *  `trait Input { fn get_integer<G: Getter<S>>(..) }` binds both `G` (the function's) and `S` (the
 *  trait's), so a bound mentioning `S` is not a dependency — the analyzer states the same rule and
 *  this walker must too, or the two disagree on a construct both of them handle. */
function inScopeParameterNames(node: any): Set<string> {
  const out = new Set<string>()
  for (let p = node.parent; p; p = p.parent) {
    const t = String(p.type)
    if (
      t === "function_item" || t === "function_signature_item" || t === "trait_item" ||
      t === "struct_item" || t === "enum_item" || t === "type_item" || t === "impl_item"
    ) {
      for (const nm of parameterNamesOf(p)) out.add(nm)
    }
  }
  return out
}

/**
 * Derive every `imports` truth row for one parsed rust file's FILE MODULES.
 *
 * A row exists when a `mod_item` has NO `declaration_list` child (that is what makes it a file
 * module: `mod x;` versus `mod x { … }`) and carries a name. The row is `imports(<scope> -> <name>)`
 * where the scope is the innermost enclosing named declaration — a `mod` block or a function body —
 * else `(file)`, which is the family's declared spelling for the file scope.
 */
export function deriveRustModuleImportsTruth(root: any): RustOracleEdge[] {
  const out: RustOracleEdge[] = []
  const walk = (n: any): void => {
    if (!n) return
    if (String(n.type) === "mod_item") {
      const hasBody = namedChildren(n).some((c) => String(c.type) === "declaration_list")
      const nm = n.childForFieldName?.("name")
      const name = nm ? String(nm.text) : ""
      if (!hasBody && name.length > 0) {
        out.push({ label: "imports", from: enclosingSourceName(n) ?? "(file)", target: name })
      }
    }
    for (const c of namedChildren(n)) walk(c)
  }
  walk(root)
  return out
}

/**
 * Derive every `references` truth row for a GENERIC PARAMETER'S BOUND.
 *
 * A row exists for every named type mentioned in a `trait_bounds` child of a `type_parameter`:
 *
 *   `struct Service<T: Repository<u8>>`  ->  references Service -> Repository
 *   `fn show<X: Clone>(..)`              ->  references show    -> Clone
 *   `impl<T: Display> Foo<T>`            ->  references Foo     -> Display
 *
 * The generic parameters of the enclosing item are NOT references (they are locally bound), and the
 * WHERE-clause surface belongs to the analyzer's own where branch, so a `where_clause` is not walked
 * here. The mention is the `type_identifier` LEAVES of the bound node — the same leaf-target
 * contract the declared-type rows follow — so `Repository<User>` contributes both names.
 */
export function deriveRustGenericBoundRefsTruth(root: any): RustOracleEdge[] {
  const out: RustOracleEdge[] = []
  const leavesOf = (n: any, acc: string[]): void => {
    const t = String(n.type)
    if (t === "where_clause" || t === "type_parameters") return
    if (t === "type_identifier") { acc.push(String(n.text)); return }
    for (const c of namedChildren(n)) leavesOf(c, acc)
  }
  const walk = (n: any): void => {
    if (!n) return
    if (String(n.type) === "type_parameter") {
      const source = enclosingSourceName(n)
      const gparams = inScopeParameterNames(n)
      for (const c of namedChildren(n)) {
        if (String(c.type) !== "trait_bounds") continue
        for (const b of namedChildren(c)) {
          if (!BOUND_TYPE_KINDS.has(String(b.type))) continue
          const names: string[] = []
          leavesOf(b, names)
          for (const name of names) {
            if (name.length === 0 || name === "Self" || gparams.has(name)) continue
            if (source === null) continue
            out.push({ label: "references", from: source, target: name })
          }
        }
      }
    }
    for (const c of namedChildren(n)) walk(c)
  }
  walk(root)
  return out
}
