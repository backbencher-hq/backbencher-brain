/**
 * The Rust `contains` oracle — LANE-OWNED.
 *
 * It lives here rather than in `differential.ts` for the reason the JSON oracle's
 * header records: that shared file is edited by several lanes at once, and every
 * line a lane keeps out of a shared file is a line that cannot conflict.
 *
 * The oracle is written from Rust's own item structure and shares no rule table, key
 * set, member list or resolver with `RealRustAnalyzer`. That is the only property
 * that makes a MATCH mean something: an oracle derived from the analyzer cannot
 * disagree with it.
 *
 * ## Why this oracle exists
 *
 * `contains` had truth for a handful of languages — java, kotlin, scala, csharp,
 * typescript, and since the M60 round also dart and erlang — while rust published
 * `contains` that the differential's allowlist dropped, so none of it was compared
 * and the lane's percentage did not know.
 *
 * ## The rule
 *
 * A Rust item CONTAINS the items declared inside it. Both ends are names written in
 * the file, so no name resolution is involved — this is a "what did the programmer
 * declare here" question.
 *
 * From tree-sitter-rust's own node types:
 *
 *   mod_item    -> identifier       + declaration_list
 *   struct_item -> type_identifier  + field_declaration_list
 *   enum_item   -> type_identifier  + enum_variant_list
 *   trait_item  -> type_identifier  + declaration_list
 *   impl_item   -> type_identifier  + declaration_list
 *
 * ## The two decisions worth stating
 *
 * 1. **An `impl` block is contained by the TYPE it implements, not by a block
 *    symbol.** `impl S { fn new() }` makes `new` a member of `S`. There is no
 *    `impl` entity in Rust to own it, and inventing one would put a node in the
 *    graph that the language does not have. This also composes correctly with the
 *    inherent impls and the trait impls of the same type.
 * 2. **A `use` declaration is not a member.** It brings a name INTO scope; it does
 *    not declare one here. `use_declaration` is therefore never read as a member,
 *    and the lane's `imports` label covers it separately.
 *
 * A trait's members arrive as `function_signature_item` (a bodiless signature) and
 * are read the same way as a function — a declaration is a declaration whether or
 * not it has a body, which is the whole point of `contains`.
 */

export type RustContainsEdge = { label: "contains"; from: string; target: string }

/** Items that declare a member inside a `declaration_list`. */
const MEMBER_ITEM = new Set([
  "function_item",
  "function_signature_item",
  "const_item",
  "static_item",
  "type_item",
  "type_alias",
  "associated_type",
  "mod_item",
  "struct_item",
  "enum_item",
  "union_item",
  "trait_item",
  "macro_definition",
])

/** Items whose NAME is a `type_identifier` rather than an `identifier`. */
const TYPE_NAMED_ITEM = new Set([
  "struct_item",
  "enum_item",
  "union_item",
  "trait_item",
  "type_item",
  "type_alias",
  "associated_type",
])

/** Items that own a `declaration_list` or a variant/field list. */
const CONTAINER_ITEM = new Set([
  "mod_item",
  "struct_item",
  "enum_item",
  "union_item",
  "trait_item",
  "impl_item",
])

export function deriveRustContainsTruth(root: any): RustContainsEdge[] {
  const out: RustContainsEdge[] = []
  const seen = new Set<string>()
  const named = (n: any): any[] => (n?.namedChildren ?? [])
  const firstOfType = (n: any, t: string): any => named(n).find((c: any) => c?.type === t) ?? null

  // RUST-W4-S-01 (wave 4): the analyzer publishes the CANONICAL name for a raw identifier
  // (`fn r#async` -> `async`); the oracle must publish the same spelling or the pair reads MISSING.
  const RUST_KW = new Set(["as","async","await","break","const","continue","crate","dyn","else","enum","extern","false","fn","for","if","impl","in","let","loop","match","mod","move","mut","pub","ref","return","self","Self","static","struct","super","trait","true","type","unsafe","use","where","while","try","abstract","become","box","do","final","macro","override","priv","typeof","unsized","virtual","yield"])
  const canon = (s: string): string => {
    const t = s.trim()
    if (!t.startsWith("r#") || t === "r#impl") return t
    const tail = t.slice(2)
    // RUST-W5-S-01: a raw identifier keeps `r#` when the tail is a keyword (r#type, r#async).
    return RUST_KW.has(tail) && tail.length > 0 ? t : tail
  }
  const add = (from: string, target: string): void => {
    const o = canon(String(from ?? ""))
    const t = canon(String(target ?? ""))
    // A BLANK NAME DECLARES NOTHING (added 2026-11-27, the analyzer's R12 rule): `const _: u32 = 0;`
    // is valid Rust and `_` is not a symbol — the analyzer refuses it, and this oracle used to emit
    // `contains Outer -> _` for it (1 row over the whole population, and it read as MISSING).
    if (!o || !t || o === t || t === "_") return
    const k = `${o}|${t}`
    if (seen.has(k)) return
    seen.add(k)
    out.push({ label: "contains", from: o, target: t })
  }

  /**
   * A TYPE item is named by a `type_identifier`; a VALUE item (fn, const, static) is
   * named by an `identifier`. These must not share one lookup that prefers
   * `type_identifier`, because a function's RETURN TYPE is also a `type_identifier`
   * and comes later in the node: `fn new() -> Self` was being named `Self`. The
   * minimal repro is two lines — `struct S; impl S { fn from_x(a: i32) -> i32 { a }
   * pub fn new() -> Self { S } }` — where `from_x` (no return type) came out right
   * and `new` came out as `Self`, i.e. the oracle was publishing a type where the
   * language declares a function.
   */
  /**
   * A type's name, tolerant of the three ways a type is spelled at a use site.
   *
   * A GENERIC impl is the case that matters: `impl<W: Write> CounterWriter<W> { ... }`
   * puts the self type in a `generic_type` node, not a bare `type_identifier`, so the
   * first draft read an empty owner and DROPPED every method in the block — 159
   * analyzer rows on a 40-file ripgrep draw, all of them real methods
   * (`new`, `reset_count`, `get_mut`, `into_inner`). Same failure shape as erlang's
   * module-less header: an empty owner silently removes the whole subtree rather than
   * producing an unmatched row. A `scoped_type_identifier` is the third spelling
   * (`std::fmt::Display`), where the base type is the last segment.
   */
  const typeItemName = (n: any): string => {
    const bare = firstOfType(n, "type_identifier")
    if (bare?.text) return bare.text
    const generic = firstOfType(n, "generic_type")
    if (generic) {
      const inner = firstOfType(generic, "type_identifier")
      if (inner?.text) return inner.text
    }
    const scoped = firstOfType(n, "scoped_type_identifier")
    if (scoped) {
      const parts = String(scoped.text).split("::").map((x) => x.trim()).filter(Boolean)
      const last = parts[parts.length - 1]
      if (last) return last
    }
    const ident = firstOfType(n, "identifier")
    return ident?.text ?? ""
  }
  const valueItemName = (n: any): string => {
    const t = firstOfType(n, "identifier") ?? firstOfType(n, "field_identifier")
    return t?.text ?? ""
  }
  const itemName = (n: any): string => (TYPE_NAMED_ITEM.has(n.type) ? typeItemName(n) : valueItemName(n))

  const implSelfType = (node: any): string => {
    let type = node.childForFieldName("type")
    while (type && ["generic_type", "reference_type", "pointer_type", "parenthesized_type"].includes(type.type)) {
      type = type.childForFieldName("type") ?? named(type).find(child =>
        child && child.type !== "lifetime" && child && child.type !== "mutable_specifier")
    }
    const name = type && ["type_identifier", "scoped_type_identifier", "primitive_type"].includes(type.type)
      ? type.text : ""
    // RUST-D41 — A TYPE PARAMETER IS NOT A CONTAINER (`impl<T: Copy> Describe for T`).
    //
    // This oracle used to return the written self type unconditionally, so a generic impl named
    // its container after the block's OWN parameter: `T contains Item`, `T contains describe`. The
    // analyzer deliberately refuses that (RUST-D41: a parameter may not occupy a container
    // identity, an `implements` source or `Self`), and it publishes the family's declared synthetic
    // container `anonymous_impl` instead — which the oracle already uses for every impl that names
    // no type at all.
    //
    // Measured 2026-11-30: `impl<'a, T> Describe for &'a mut T` produced oracle rows for `T` that
    // the analyzer answered under `anonymous_impl`, and `verify-rust-ruby-endpoint-reconciliation`
    // read the disagreement as an analyzer regression. The analyzer's rule is the correct one —
    // `impl<T: Copy> Describe for T` implements Describe for every T, so `T` names nothing this
    // file declares — so the oracle adopts it rather than the analyzer being pushed back.
    if (name && typeParameterNames(node).has(name)) return ""
    return name
  }

  /** The names an `impl` block binds as type parameters (`T` in `impl<T: Copy>`, also `N` in
   *  `impl<const N: usize>`). A parameter is not a type: it may never name a container. */
  const typeParameterNames = (implNode: any): Set<string> => {
    const out = new Set<string>()
    const tps = implNode.childForFieldName("type_parameters")
    if (!tps) return out
    for (const tp of named(tps)) {
      if (tp.type === "type_parameter" || tp.type === "const_parameter") {
        const id = firstOfType(tp, "type_identifier") ?? firstOfType(tp, "identifier")
        if (id?.text) out.add(id.text)
      } else if (tp.type === "lifetime") {
        // lifetimes are not type parameters and never name a container
      }
    }
    return out
  }
  const containedItemName = (node: any): string => {
    if (node.type !== "impl_item") return itemName(node)
    const type = implSelfType(node)
    return type ? `${type}::r#impl` : "anonymous_impl"
  }

  /** the members declared directly inside a container's body list */
  const membersOf = (list: any, owner: string, kind: "decl" | "field" | "variant"): void => {
    if (!list || !owner) return
    // A TUPLE struct's field list IS the `ordered_field_declaration_list` (review 2026-12-26,
    // RUST-A-11): the analyzer publishes one property per position (`0`, `1`, …). Mirror it.
    if (kind === "field" && list.type === "ordered_field_declaration_list") {
      let pos = 0
      for (const f of named(list)) {
        if (f.type === "visibility_modifier" || f.type === "attribute_item") continue
        add(owner, String(pos))
        pos++
      }
      return
    }
    for (const c of named(list)) {
      if (kind === "field") {
        // Review 2026-12-26 (RUST-A-11): tuple struct fields are members too — the analyzer
        // publishes one property per position, named `0`, `1`, … (`pair.0` is the field's real
        // name in Rust). Mirror that rule so the differential does not read those rows as
        // analyzer-only.
        if (c.type === "ordered_field_declaration_list") {
          let pos = 0
          for (const f of named(c)) {
            if (f.type === "visibility_modifier" || f.type === "attribute_item") continue
            add(owner, String(pos))
            pos++
          }
          continue
        }
        if (c.type !== "field_declaration") continue
        const id = firstOfType(c, "field_identifier") ?? firstOfType(c, "identifier")
        if (id?.text) add(owner, id.text)
        continue
      }
      if (kind === "variant") {
        if (c.type !== "enum_variant") continue
        const id = firstOfType(c, "identifier")
        if (id?.text) add(owner, id.text)
        continue
      }
      if (!MEMBER_ITEM.has(c.type) && c.type !== "impl_item") continue
      const nm = containedItemName(c)
      if (nm) add(owner, nm)
    }
  }

  /**
   * A FUNCTION can own things too. Rust allows `impl` blocks and nested `fn`s inside
   * a function body, and the analyzer's owner is `ownerName || scope`, so a
   * declaration inside a function is contained BY that function:
   * `with_separator -> replace_separator`. Reading only module/type containers left
   * those rows with no truth — 6 on a 40-file ripgrep draw, which is small enough to
   * look like noise and is not: each one is a real nested declaration.
   */
  const FUNCTION_CONTAINER = new Set(["function_item", "function_signature_item"])
  /**
   * What a function body can OWN. The analyzer's owner rule is `ownerName || scope`, and since
   * the R7 change a function-local `const`/`static` IS a named declaration owned by the enclosing
   * function (the analyzer publishes 43 function-local `const` + 22 `static` corpus-wide and the
   * `contains` owner row with them). This oracle originally excluded VALUES here and produced
   * truth-only rows on an older analyzer; the current analyzer publishes them, so the truth must
   * too — measured on the 60-file draws: `contains` unexplained 20 (ripgrep) / 7 (cargo), all
   * function-local value declarations (`set_windows_exe_options -> MANIFEST`, ...). `let` stays
   * excluded (a local binding is not a declaration; it is not in MEMBER_ITEM at all).
   */
  const FUNCTION_LOCAL_ITEMS = MEMBER_ITEM

  /** A variant's payload fields are members of the VARIANT (the analyzer's owner chain is
   *  enum -> variant -> field, review 2026-12-26 RUST-A-11): named fields by name, positional
   *  fields by their position (`0`, `1`, …). */
  const variantMembers = (variant: any): void => {
    const vname = firstOfType(variant, "identifier")?.text
    if (!vname) return
    for (const c of named(variant)) {
      if (c.type === "field_declaration_list") {
        for (const f of named(c)) {
          if (f.type !== "field_declaration") continue
          const fid = firstOfType(f, "field_identifier") ?? firstOfType(f, "identifier")
          if (fid?.text) add(vname, fid.text)
        }
      } else if (c.type === "ordered_field_declaration_list") {
        let pos = 0
        for (const f of named(c)) {
          if (f.type === "visibility_modifier" || f.type === "attribute_item") continue
          add(vname, String(pos))
          pos++
        }
      }
    }
  }
  const walk = (n: any): void => {
    if (n.type === "enum_variant") variantMembers(n)
    if (FUNCTION_CONTAINER.has(n.type)) {
      const owner = valueItemName(n)
      const block = firstOfType(n, "block")
      if (owner && block) {
        const pending = [...named(block)]
        while (pending.length) {
          const child = pending.pop()
          if (FUNCTION_LOCAL_ITEMS.has(child.type) || child.type === "impl_item") {
            const name = containedItemName(child)
            if (name) add(owner, name)
          } else {
            pending.push(...named(child))
          }
        }
      }
    }
    if (CONTAINER_ITEM.has(n.type)) {
      const owner = n.type === "impl_item" ? implSelfType(n) || "anonymous_impl" :
        n.type === "mod_item" ? valueItemName(n) : typeItemName(n)
      if (owner) {
        const decl = firstOfType(n, "declaration_list")
        const fields = firstOfType(n, "field_declaration_list")
        const ordered = n.type === "struct_item" || n.type === "union_item"
          ? firstOfType(n, "ordered_field_declaration_list")
          : null
        const variants = firstOfType(n, "enum_variant_list")
        if (decl) membersOf(decl, owner, "decl")
        if (fields) membersOf(fields, owner, "field")
        if (ordered) membersOf(ordered, owner, "field")
        if (variants) membersOf(variants, owner, "variant")
      }
    }
    for (const c of named(n)) walk(c)
  }

  walk(root)
  return out
}
