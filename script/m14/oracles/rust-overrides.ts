/**
 * The Rust `overrides` oracle — LANE-OWNED.
 *
 * It lives here rather than in `differential.ts` for the reason its sibling
 * `rust-contains.ts` records: that shared file is edited by several lanes at
 * once, and every line a lane keeps out of a shared file is a line that cannot
 * conflict. It is written from Rust's own item structure and shares no rule
 * table, key set, member list or resolver with `RealRustAnalyzer`, which is the
 * only property that makes a MATCH mean something.
 *
 * ## Why this oracle exists
 *
 * `overrides` is in the differential's compared-label list for every lane except
 * csharp/dart/swift/cpp/go, so for rust the label was COMPARED while the oracle
 * derived none of it. That is the "compared against nothing" class the ontology
 * workstream names: nothing agrees with nothing, the harness prints
 * `COMPARED WITH NO TRUTH: overrides (35 comparable, 0 truth)`, and every true
 * row is counted as a confident fabrication. Measured on the pinned ripgrep
 * corpus before this oracle existed: 35 rows on the 60-file draw, 48 rows over
 * all 110 files.
 *
 * ## The rule, in Rust's own terms
 *
 * Rust has no `override` keyword and no base class. The one sense in which the
 * language overrides a member is structural: a method inside `impl Trait for
 * Type` IS the implementation of that trait's method of the same name, and it
 * replaces the trait's default body for that type. So an override edge is
 *
 *     Type.method  overrides  Trait.method
 *
 * for every method name the impl declares that the trait also declares.
 *
 * The family spells this edge `Owner.name -> Base.name` (scala, kotlin, java,
 * typescript), so this oracle uses the same spelling; the harness matches on
 * `label + normTarget(target)`, which reduces both spellings to the method name.
 *
 * ## The decisions worth stating
 *
 * 1. **A FOREIGN TRAIT IS OVERRIDDEN TOO — CORRECTED 2026-11-27.** This rule used
 *    to say "the trait must be declared IN THIS FILE", and that contract was
 *    SUPERSEDED on 2026-10-19 (Lead decision §21.11 via task-9): the analyzer
 *    publishes `impl Display for Point` as a real override at confidence 0.85 with
 *    `reasonCode: "cross-file-trait-signature"`, because both endpoints are
 *    SOURCE FACTS (`impl Display for Point` + `fn fmt`) and the target joins once
 *    the project is indexed. The oracle kept the old rule, so it was too NARROW:
 *    measured by `verify-rust-ontology-residual.ts` over the whole 2,532-file
 *    population, 40 analyzer rows had no oracle row (every one a foreign-trait
 *    impl: `Error.fmt`, `ApprovalDecision.default`, …) while 39 oracle rows had no
 *    analyzer row. A stale oracle does not read as stale — it reads as 79
 *    disagreements, i.e. as 79 suspected analyzer defects.
 * 2. **A path-prefixed trait reference IS claimed, by its LEAF — CORRECTED
 *    2026-11-27.** `impl serde::Serialize for PackageIdSpec` names the trait the
 *    impl implements; a per-file analyzer cannot say whether the root is a crate
 *    or a local module, and the edge names the MEMBER LEAF plus the trait LEAF,
 *    which is what the source states at both ends. This rule used to refuse the
 *    path form, which cost 23 analyzer-only rows over the population
 *    (`PackageIdSpec.serialize`, `PartialVersion.from_str`, …) — every one of them
 *    a real manual trait impl the oracle declined to derive.
 * 3. **A GENERIC PARAMETER IS NOT A TYPE (added 2026-11-27).** `impl<'a, M:
 *    Greeter> Greeter for &'a M` supplies the method for one caller's reference
 *    to whatever `M` is bound to, and the file has no name for that type, so the
 *    analyzer refuses it (fixture `rust/trait-impl-overrides`, whose forbid row
 *    pins `M.name`). This oracle did not model the refusal and derived 39 rows
 *    the analyzer correctly does not publish.
 * 4. **A cfg-gated duplicate is not an override.** ripgrep declares
 *    `DirEntryRaw::from_path` under `#[cfg(unix)]` and again under
 *    `#[cfg(windows)]`; those are alternative compilations that never coexist,
 *    and a name-counting probe reports 10 such sites on the corpus. They are
 *    deliberately NOT edges: the member that wins depends on the target
 *    platform, so the edge would be true for one build and false for the other.
 */

export type RustOverridesEdge = { label: "overrides"; from: string; target: string }

export function deriveRustOverridesTruth(root: any): RustOverridesEdge[] {
  const out: RustOverridesEdge[] = []
  const seen = new Set<string>()
  const named = (n: any): any[] => (n?.namedChildren ?? [])
  const firstOfType = (n: any, t: string): any => named(n).find((c: any) => c?.type === t) ?? null

  const add = (from: string, target: string): void => {
    const f = String(from ?? "").trim()
    const t = String(target ?? "").trim()
    if (!f || !t) return
    const k = `${f}|${t}`
    if (seen.has(k)) return
    seen.add(k)
    out.push({ label: "overrides", from: f, target: t })
  }

  /**
   * The trait a reference NAMES, or null when the reference cannot be resolved
   * to a trait of this file.
   *
   * Three spellings occur at an impl head: a bare name (`impl Log for L`), a
   * generic application (`impl Visitor<'de> for V` — measured on the pinned
   * wasm as a `generic_type` whose FIRST named child is the base type and whose
   * second is `type_arguments`, with no `type`/`name` field on the node), and a
   * path (`impl crate::traits::Log for L`, a `scoped_type_identifier` whose
   * `path` is the prefix and whose `name` is the trait).
   */
  const localTraitName = (n: any, depth = 0): string | null => {
    if (!n || depth > 6) return null
    if (n.type === "generic_type") {
      const base = firstOfType(n, "type_identifier") ?? firstOfType(n, "scoped_type_identifier")
      return base ? localTraitName(base, depth + 1) : null
    }
    if (n.type === "type_identifier") return n.text ?? null
    if (n.type === "scoped_type_identifier") {
      // THE LEAF, whatever the root (2026-11-27): the edge names the trait by its NAME, and whether
      // the prefix is a crate or a local module is not a fact this oracle can or needs to decide.
      const leaf = n.childForFieldName?.("name") ?? named(n).find((c: any) => c?.type === "type_identifier")
      return leaf?.text ?? null
    }
    return null
  }

  /**
   * The name of the type an impl implements. A reference is not a different
   * type: `impl ParallelVisitorBuilder for &'a mut P` is an impl of that trait
   * for the type `P`, and the family's edge names the type, so the reference and
   * pointer wrappers are stepped through and the innermost nominal name is the
   * answer. Measured: reading the text whole published `&'a mut P.method`, a
   * spelling no symbol has.
   */
  const implTypeName = (n: any, depth = 0): string | null => {
    if (!n || depth > 8) return null
    if (n.type === "reference_type" || n.type === "pointer_type" || n.type === "parenthesized_type") {
      const inner = n.childForFieldName?.("type") ?? named(n).find((c: any) => c?.type !== "lifetime")
      return inner ? implTypeName(inner, depth + 1) : null
    }
    if (n.type === "generic_type") {
      const base = firstOfType(n, "type_identifier") ?? firstOfType(n, "scoped_type_identifier")
      return base ? implTypeName(base, depth + 1) : null
    }
    // A primitive IS the type it names here: `impl IntoUsize for u64` is an impl
    // of a trait for the `u64` TYPE, and ruby's yjit has eight of them
    // (`as_usize`/`to_usize` over u8/u16/u32/u64/usize). Excluding them made the
    // analyzer's edges oracle-less on the full corpus — 4 residual rows — and the
    // edge is honest: the family names the implementing type, and `u64` is one.
    if (n.type === "type_identifier" || n.type === "primitive_type") return n.text ?? null
    if (n.type === "scoped_type_identifier") {
      const parts = String(n.text ?? "").split("::").map((x) => x.trim()).filter(Boolean)
      return parts[parts.length - 1] ?? null
    }
    return null
  }

  /** Member names declared by a trait body, in the file. Used only as a NEGATIVE filter: a trait
   *  this file declares and whose body does not declare the name is not overridden by it (an impl
   *  adding a method is `implements` + `contains`, not an override). A FOREIGN trait has no body
   *  here to compare against, and the analyzer pairs by name — so no filter applies to it. */
  const traitMembers = new Map<string, Set<string>>()
  const collectTraits = (n: any): void => {
    if (n.type === "trait_item") {
      const nm = n.childForFieldName?.("name")?.text
      const body = named(n).find((c: any) => c?.type === "declaration_list")
      if (nm && body) {
        const set = traitMembers.get(nm) ?? new Set<string>()
        for (const c of named(body)) {
          if (c?.type !== "function_item" && c?.type !== "function_signature_item") continue
          const fn = c.childForFieldName?.("name")?.text
          if (fn) set.add(fn)
        }
        traitMembers.set(nm, set)
      }
    }
    for (const c of named(n)) collectTraits(c)
  }
  collectTraits(root)

  /** The impl block's own type PARAMETER names — a locally bound name, never a type. */
  const implGenericParams = (implNode: any): Set<string> => {
    const out = new Set<string>()
    for (const c of named(implNode)) {
      if (c?.type !== "type_parameters") continue
      const stack: any[] = [c]
      while (stack.length > 0) {
        const n = stack.pop()
        if (n?.type === "type_parameter") {
          const id = named(n).find((x: any) => x?.type === "type_identifier" || x?.type === "identifier")
          if (id) out.add(String(id.text))
        }
        for (const k of named(n)) stack.push(k)
      }
    }
    return out
  }

  const walkImpls = (n: any): void => {
    if (n.type === "impl_item") {
      const traitRef = n.childForFieldName?.("trait")
      const typeRef = n.childForFieldName?.("type")
      if (traitRef && typeRef) {
        const traitName = localTraitName(traitRef)
        const typeName = implTypeName(typeRef)
        const gparams = implGenericParams(n)
        const declared = traitName ? traitMembers.get(traitName) : undefined
        // A trait this file DECLARES filters by its own members; a foreign trait does not (the
        // analyzer pairs a same-named method, which is what the source states).
        const filtered = declared !== undefined && declared.size > 0
        if (traitName && typeName && !gparams.has(typeName)) {
          const body = named(n).find((c: any) => c?.type === "declaration_list")
          for (const c of named(body)) {
            if (c?.type !== "function_item") continue
            const fn = c.childForFieldName?.("name")?.text
            if (!fn) continue
            if (filtered && !declared!.has(fn)) continue
            add(`${typeName}.${fn}`, `${traitName}.${fn}`)
          }
        }
      }
    }
    for (const c of named(n)) walkImpls(c)
  }
  walkImpls(root)
  return out
}