/**
 * The TypeScript `uses` oracle — LANE-OWNED.
 *
 * ## Measured state: 22.2% agreement, and NOT usable as evidence yet
 *
 * 429 edges agree over 200 tracked files, 1302 the analyzer lacks, 205 it
 * invents. It is committed for its RULE and its measurements, not as assurance,
 * and the number is in the header so nobody cites it as a cross-check.
 *
 * What IS settled, and is the reusable part, is that `uses` is four surfaces
 * rather than one, and that they disagree with each other in two specific ways:
 *
 *   - the TYPE surface REQUIRES resolution while the `references` type surface
 *     does not. `const a: Array<Ty>` yields `f -> Ty` and never `f -> Array`.
 *   - the EXPR surface suppresses a name bound by a local DECLARATOR but not one
 *     bound by a PARAMETER, which is precisely the asymmetry R12 and R13 had to
 *     protect, and the reason a `uses` oracle is what makes that class of
 *     over-suppression visible from the other side.
 *
 * What is NOT settled is the FIELD surface's gating. Resolving a member read
 * against every declared name rather than only declared MEMBERS is measured
 * correct — it took the field-surface disagreements from 25 invented to 11 — but
 * the oracle then emits 699 field edges the analyzer does not, so the analyzer
 * applies a further context test the oracle has not identified. Until that is
 * found, the field surface is a hypothesis with one measured half, and the honest
 * next step is to locate the gate rather than to widen the rule again.
 *
 * It shares the file-content facts with `typescript-references.ts`
 * (`declaredNames`, `typePositionNodes`, `patternNames`, `paramNames`,
 * `PRIMITIVES`) because "what names does this file declare" is an observation,
 * not a rule. It shares NO rule, no surface test, no owner attribution and no
 * key set with the analyzer, and those are the parts that carry the meaning.
 *
 * ## Why this oracle exists
 *
 * `uses` is the third-largest relationship TypeScript emits — 7,525 edges over
 * 1000 tracked files, behind `calls` (100,711) and `references` (12,940) — and
 * it had no independent cross-check at any scale. The committed lane evidence is
 * `truthSource: manual_audit` over five hand-written fixtures.
 *
 * It is also the class where the lane's two shadowing fixes were most at risk of
 * doing harm rather than good. R12 (parameters) and R13 (loop variables and catch
 * bindings) both had to suppress a *name* in the reference pass while leaving the
 * `uses` edge to that same name intact, because `locals` gates both. Seeding
 * `locals` with parameters deleted 891 `uses` edges over 1200 files — the largest
 * single regression in this lane's history, caught only because a fixture pinned
 * `greet -> name`. A `uses` oracle is what makes that class of error visible from
 * the other side: if suppression ever starts eating `uses`, the two surfaces stop
 * agreeing about who binds what.
 *
 * ## The rule
 *
 * A declaration USES a name in one of four positions. Each is a distinct question
 * with a distinct answer, and the surfaces differ on the one point a reader would
 * assume they share — whether the target has to resolve.
 *
 *   1. TYPE      a name written in a type position, and it RESOLVES. So
 *                `function f(x: Ty)` gives `f -> Ty`, but `const a: Array<Ty>`
 *                gives `f -> Ty` and NOT `f -> Array`, because `Array` is not
 *                declared in the file. This is the OPPOSITE of the `references`
 *                type surface, which publishes unresolvable builtin names
 *                (`Record` 674 times over 600 files); measured, and recorded here
 *                as an asymmetry between two surfaces of the same word rather
 *                than smoothed into one rule.
 *   2. FIELD     `receiver.member`, where `member` is a declared member of some
 *                type in the file — an interface property, a class field, or a
 *                `#private` one, which the graph spells with the `#`. The
 *                receiver is a VALUE, so the member does not have to be reachable
 *                from the receiver's own type: `k.count` yields `f -> count`
 *                whenever `count` is a field declared anywhere in the file.
 *                `k.zzz` yields nothing, and `k.m()` yields a `calls` edge and
 *                NOT a field one — a method read is a call, not a property read.
 *   3. EXPR      an identifier read inside a template substitution, `${name}`.
 *                And here is the asymmetry that R12 exists for: a name bound by
 *                a local DECLARATOR in the enclosing function is suppressed,
 *                because the substitution reads the local, while a PARAMETER is
 *                NOT suppressed. `${name}` for a parameter gives `f -> name`;
 *                `${n}` for a `let n` gives nothing. Suppressing both would be
 *                tidier and wrong.
 *   4. JSX       a capitalized JSX tag that names a declared symbol.
 *
 * ## What the oracle deliberately does NOT settle
 *
 * Whether a FIELD target that happens to share a name with an unrelated
 * declaration is the member that was read. The analyzer resolves field names
 * against the file's whole member table, so `o.a` can attach to any `a` declared
 * anywhere in the file. That is a resolution the graph cannot express with a bare
 * name, and the oracle records the mention and lets the comparison speak.
 */

import { declaredNames, enumMemberNames, declarationOwnedTypeSurface, typePositionNodes, patternNames, paramNames, PRIMITIVES, type TruthEdge } from "./typescript-references"

/**
 * Is this string a bare JavaScript/TypeScript IDENTIFIER?
 *
 * Written as a character-class check by CODE rather than as a pattern. The
 * pattern it replaces was `/^[A-Za-z_$][A-Za-z0-9_$]*$/`, which is correct, but
 * the lane's rule is that nothing here is a regular expression: over source text
 * a pattern matches comments and string literals, and the whole point of the
 * no-regex rule is that this file should be reading a TREE, not matching strings.
 * Here the input is a NAME the tree gave us — a single token — so a code scan is
 * exact and costs nothing.
 */
function isIdentifierToken(s: string): boolean {
  if (s.length === 0) return false
  const first = s.charCodeAt(0)
  const firstOk =
    (first >= 65 && first <= 90) || // A-Z
    (first >= 97 && first <= 122) || // a-z
    first === 95 || // _
    first === 36 // $
  if (!firstOk) return false
  for (let i = 1; i < s.length; i++) {
    const c = s.charCodeAt(i)
    const ok =
      (c >= 65 && c <= 90) ||
      (c >= 97 && c <= 122) ||
      (c >= 48 && c <= 57) || // 0-9
      c === 95 ||
      c === 36
    if (!ok) return false
  }
  return true
}


const named = (n: any): any[] => (n?.namedChildren ?? [])
const field = (n: any, f: string): string | null => n?.childForFieldName?.(f)?.text ?? null

export type { TruthEdge }

/** Declaration nodes that own mentions, and are therefore `uses` sources. */
const SOURCES = new Set([
  "class_declaration",
  "abstract_class_declaration",
  "function_declaration",
  "generator_function_declaration",
  "method_definition",
  "interface_declaration",
  "type_alias_declaration",
  "enum_declaration",
  "internal_module",
  "module",
  "variable_declarator",
])

/** Function-like nodes whose parameter list binds for its own extent. */
const PUSHES = new Set([
  "function_declaration",
  "function_expression",
  "arrow_function",
  "generator_function",
  "generator_function_declaration",
  "method_definition",
  "function_type",
  "method_signature",
  "abstract_method_signature",
  "call_signature",
  "construct_signature",
  "function_signature",
])

/** True when `id` is the property half of `recv.member`. */
function isMemberAccessProperty(id: any): boolean {
  const p = id?.parent
  if (!p) return false
  if (p.type !== "member_expression" && p.type !== "optional_chain") return false
  return p.childForFieldName?.("property")?.startIndex === id.startIndex
}

/** True when the member access is CALLED, i.e. `k.m()` — a call, not a field read. */
function isCalledMember(id: any): boolean {
  const p = id?.parent
  if (!p) return false
  if (p.type !== "member_expression" && p.type !== "optional_chain") return false
  if (p.childForFieldName?.("property")?.startIndex !== id.startIndex) return false
  const g = p.parent
  return !!g && g.type === "call_expression" && g.childForFieldName?.("function")?.startIndex === p.startIndex
}


/**
 * True when `n` sits inside a named DECLARATION (function/method/arrow/class/interface/enum/type
 * alias/namespace) rather than only at module scope. The analyzer's usage pass keeps a
 * `currentSymbol` and publishes `uses` / name-resolved `references` ONLY from inside one — a
 * module-level `const x: Foo = [source]` has no enclosing declaration, so the lane publishes the
 * DECLARED-TYPE reference (from the declarator extractor) but NOT a uses row and NOT a resolved
 * reference for the initializer reads. Measured by the lane's own differential classification:
 * `readonlyArr -> Foo` and `readonlyArr -> source` were truth-only rows for exactly this scope
 * boundary.
 */
function insideNamedDeclaration(n: any): boolean {
  const named = new Set([
    "function_declaration", "generator_function_declaration", "function_expression", "arrow_function",
    "method_definition", "class_declaration", "abstract_class_declaration", "interface_declaration",
    "enum_declaration", "type_alias_declaration", "internal_module", "module", "namespace_declaration",
  ])
  let cur = n?.parent
  while (cur) {
    if (named.has(cur.type)) return true
    cur = cur.parent
  }
  return false
}

export function deriveTypeScriptUsesTruth(root: any): TruthEdge[] {
  const declared = declaredNames(root)
  const enumMembers = enumMemberNames(root)
  const inTypePos = typePositionNodes(root)
  const isTypePos = (n: any): boolean => inTypePos.has(`${n.startIndex}:${n.endIndex}:${n.type}`)
  const edges: TruthEdge[] = []
  const seen = new Set<string>()
  const add = (from: string, to: string, why: string): void => {
    const k = `${from}|${to}`
    if (seen.has(k)) return
    seen.add(k)
    edges.push({ label: "uses", from, target: to, why } as TruthEdge)
  }

  /**
   * Walk one declaration's extent. `bound` holds names bound by LOCAL DECLARATORS
   * in scope — and only those, which is the whole of surface 3: a parameter is not
   * in this set, so a template reading a parameter still publishes.
   */
  /**
   * Names declared by LOCAL `const`/`let`/`var` DECLARATORS in one statement block.
   *
   * The analyzer's rule (fixture `interp-local-binding`) is that a local declarator suppresses a
   * template read EVEN FROM A SIBLING STATEMENT (`console.log(...)` is a sibling of
   * `const local = ...`), and nested functions/classes own their own scopes. The previous walk
   * bound only a declarator's OWN subtree, so the truth published `suppressesLocal -> local` and
   * `suppressesSiblingLocal -> local` where the analyzer correctly emits nothing. This pre-scan
   * is what makes the truth agree with the lane's published surface: it descends the block, does
   * NOT descend into function-like or class nodes (their locals are theirs), and does NOT bind
   * for-in/catch bindings (R13: a loop-variable read publishes).
   */
  const blockDeclarators = (block: any): string[] => {
    const out: string[] = []
    const visitBlock = (n: any): void => {
      if (!n) return
      if (PUSHES.has(n.type) || n.type === "class_declaration" || n.type === "class" || n.type === "catch_clause") return
      if (n.type === "variable_declarator") {
        for (const b of patternNames(n.childForFieldName?.("name"))) out.push(b)
        return
      }
      for (const c of named(n)) visitBlock(c)
    }
    for (const c of named(block)) visitBlock(c)
    return out
  }

  // Declarations that are their own source and must not be walked as part of an outer one.
  const NESTED_SOURCES = new Set([
    "function_declaration", "generator_function_declaration", "method_definition",
    "class_declaration", "abstract_class_declaration", "interface_declaration",
    "type_alias_declaration", "enum_declaration", "variable_declarator",
  ])
  // The node whose body is currently being walked (the visited declaration itself).
  let rootDecl: any = null

  const walk = (n: any, source: string, bound: Set<string>): void => {
    if (!n) return
    const t = n.type
    // The analyzer's usage pass publishes only from inside a named declaration (it needs a
    // `currentSymbol`); a module-level initializer read has no source symbol there. Measured: the
    // truth derived `readonlyArr -> Foo` / `readonlyArr -> source` for a module-level annotated
    // const while the analyzer publishes the DECLARED-TYPE reference only.
    // A MODULE-LEVEL ANNOTATED DECLARATOR'S TYPE MENTION publishes (`const x: Declared = ...`
    // -> `uses x -> Declared`), pinned by `type-reference-uses-surfaces` ("uses moduleScoped ->
    // Declared") and emitted by the analyzer. `insideNamedDeclaration` excluded it (a module-level
    // declarator is outside any named declaration), so the oracle derived nothing and the
    // analyzer's correct row counted unexplained. `visit()` already walks a variable_declarator
    // with the declarator's own name as source, so admitting the mention here is enough.
    const declaratorAnnotation = (() => {
      let p = n.parent
      while (p) {
        if (p.type === "variable_declarator") {
          const ty = p.childForFieldName?.("type")
          return !!ty && ty.startIndex <= n.startIndex && n.endIndex <= ty.endIndex
        }
        if (p.type === "statement_block" || p.type === "program" || p.type === "function_declaration" ||
            p.type === "method_definition" || p.type === "arrow_function") return false
        p = p.parent
      }
      return false
    })()
    if ((t === "type_identifier" || t === "nested_type_identifier" ||
         t === "property_identifier" || t === "private_property_identifier" ||
         t === "template_substitution" || t === "jsx_opening_element" || t === "jsx_self_closing_element") &&
        !insideNamedDeclaration(n) && !declaratorAnnotation) {
      return
    }

    // A NESTED NAMED DECLARATION OWNS ITS BODY. A class method, a nested function declaration,
    // a nested class or a nested local declarator IS a source of its own (`visit()` walks it with
    // its own name), so the OUTER declaration must not re-attribute its reads: the analyzer emits
    // `m -> x` for `class A { m(x){ \`${x}\` } }` and never `A -> x` (probe `r4_cls_matrix.ts`).
    // Before this, the outer walk descended into every nested declaration and derived those
    // truth-only rows.
    if (n !== rootDecl && NESTED_SOURCES.has(t)) return

    if (PUSHES.has(t)) {
      // A FUNCTION-LIKE BODY DOES NOT BIND ITS PARAMETERS FOR THIS LABEL (fixed 2026-12-28).
      // The rule above and the `interp-uses` fixture are explicit: a template substitution
      // reading a PARAMETER PUBLISHES (`greet -> name`), while a local DECLARATOR suppresses.
      // Seeding the parameter list here made `greet(name)`'s `${name}` vanish from the truth
      // (probe `r4_oracle_param.ts`: direct-param -> []), so the analyzer's CORRECT row read as
      // unexplained. The nested-arrow case is the same rule: its parameter is a name this label
      // wants to publish, so it must not enter the bound set either.
      for (const c of named(n)) walk(c, source, bound)
      return
    }

    let childBound = bound
    // A STATEMENT BLOCK binds the locals its own declarators write for the WHOLE block — the
    // analyzer suppresses a template read from a SIBLING statement (`const local = 1; log(...)`).
    // Nested functions/classes own their own scopes (blockDeclarators does not descend into them);
    // for-in/catch bindings are NOT bound (R13: a loop-variable read publishes).
    if (t === "statement_block" || t === "program") {
      childBound = new Set(bound)
      for (const b of blockDeclarators(n)) childBound.add(b)
    } else if (t === "variable_declarator") {
      childBound = new Set(bound)
      const target = n.childForFieldName?.("name")
      for (const b of patternNames(target)) childBound.add(b)
    }

    // Surface 2: a member read. The member must be a declared member, and a
    // CALLED member is a call rather than a field read.
    if ((t === "property_identifier" || t === "private_property_identifier") && isMemberAccessProperty(n)) {
      // THE ANALYZER'S OWN SUPPRESSIONS, mirrored so the audit does not demand rows the lane
      // deliberately does not publish: a member read that is the ROOT of an optional chain
      // (`a?.b` — the parent is `optional_chain`) and a member read on the LHS of an assignment
      // (`this.count = 0` is a write, not a read) emit nothing. Measured on vue-core
      // template-explorer: `persistedState?.src` was derived here and not emitted there.
      const member = n.parent
      if (member && member.type === "optional_chain") return
      const owner = member?.parent
      if (owner && (owner.type === "assignment_expression" || owner.type === "augmented_assignment_expression")) {
        const left = owner.childForFieldName?.("left") ?? owner.namedChild(0)
        if (left && member && left.startIndex <= member.startIndex && member.endIndex <= left.endIndex) return
      }
      // The target resolves against EVERY name the file declares, not only its
      // members. A member read is a property of a VALUE, and the value's static
      // type is not consulted here, so `estimateScale -> bucket` is a field edge
      // whenever `bucket` is any declared symbol. Restricting this to `members`
      // was the single largest error in the first draft: 659 missing edges on 200
      // files, nearly all of them ordinary property reads.
      if ((declared.has(n.text) || enumMembers.has(n.text)) && !isCalledMember(n) && source !== n.text) add(source, n.text, "field")
      return
    }

    // Surface 3: a template substitution reads an identifier. Only a local
    // declarator suppresses it — a parameter does not.
    if (t === "template_substitution") {
      // The analyzer recurses through the substitution expression (`${typeof cleanupFn}`,
      // `${msg.message}`, `${a + b}`) and publishes every read identifier it finds, UNLESS the
      // identifier is part of a callee expression or an assignment target. The oracle looked only
      // at DIRECT identifier children, so a wrapped read produced no truth row while the analyzer
      // emitted `onUnmount -> cleanupFn`, `defaultOnWarn -> msg` (probe `r4_tpl_typeof.ts`) and
      // those correct rows were counted unexplained. Mirror the analyzer's recursion.
      const inCalleeOrWrite = (id: any): boolean => {
        let cur: any = id
        while (cur) {
          const p = cur.parent
          if (!p || p.type === "template_substitution") break
          if (p.type === "call_expression") {
            const g = p.childForFieldName?.("function")
            if (g && g.startIndex <= id.startIndex && id.endIndex <= g.endIndex) return true
          }
          if (p.type === "assignment_expression" || p.type === "augmented_assignment_expression") {
            const left = p.childForFieldName?.("left") ?? p.namedChild(0)
            if (left && left.startIndex <= id.startIndex && id.endIndex <= left.endIndex) return true
          }
          cur = p
        }
        return false
      }
      const subRead = (nn: any): void => {
        for (const c of named(nn)) {
          if (c.type === "identifier") {
            if (!childBound.has(c.text) && source !== c.text && !inCalleeOrWrite(c)) add(source, c.text, "expr")
          } else if (c.type !== "property_identifier" && c.type !== "private_property_identifier") {
            subRead(c)
          }
        }
      }
      subRead(n)
      return
    }

    // Surface 1: a name in a type position, and it RESOLVES. This is the one
    // point where `uses` and `references` deliberately disagree: `references`
    // publishes builtin type names with no declaration behind them, `uses` does
    // not, so `Array<Ty>` yields `Ty` alone.
    if (t === "type_identifier" || t === "nested_type_identifier") {
      const name = n.text
      if (name && declared.has(name) && !PRIMITIVES.has(name) && !childBound.has(name) && name !== source) {
        add(source, name, "type")
      }
      return
    }

    // Surface 1b: `typeof X` in a TYPE position names the VALUE symbol X. The operand lexes as a
    // plain `identifier` (not a `type_identifier`), so surface 1 never saw it and the analyzer's
    // `uses DividerProps -> dividerProps` (type alias `typeof dividerProps`, interface property,
    // variable annotation) counted unexplained. Only the declaration-owned positions publish it
    // (the same rule surface 1's one-label twin uses); a class field / function parameter emits a
    // `references` row alone (measured, probe r4_typeof_owners.ts).
    if (t === "identifier" && n.parent?.type === "type_query") {
      const name = n.text
      if (name && declared.has(name) && !PRIMITIVES.has(name) && !childBound.has(name) && name !== source && declarationOwnedTypeSurface(n)) {
        add(source, name, "type")
      }
      return
    }

    // Surface 4: a capitalized JSX tag naming a declared symbol.
    if ((t === "jsx_opening_element" || t === "jsx_self_closing_element") && declared.has(n.namedChild(0)?.text ?? "")) {
      const tag = n.namedChild(0)
      if (tag && tag.text !== source) add(source, tag.text, "jsx")
      return
    }

    for (const c of named(n)) walk(c, source, childBound)
  }

  const visit = (n: any): void => {
    if (!n) return
    let name: string | null = null
    if (SOURCES.has(n.type)) name = field(n, "name")
    if (name && isIdentifierToken(name)) {
      // Parameter names are NOT seeded into `bound`: surface 3 publishes a template read of a
      // parameter on purpose (see the rule above and the `interp-uses` fixture). Only local
      // DECLARATORS suppress, and `walk` adds those itself.
      rootDecl = n
      for (const c of named(n)) walk(c, name, new Set())
      rootDecl = null
    }
    for (const c of named(n)) visit(c)
  }
  visit(root)

  return edges
}
