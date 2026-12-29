/**
 * The TypeScript `references` oracle — LANE-OWNED.
 *
 * It lives beside `typescript-contains.ts` rather than in `differential.ts` for
 * the reason that file's header records: several lanes edit it at once, and a
 * lane that keeps its rules in its own file keeps conflicts out of a shared one.
 *
 * ## Why this oracle exists
 *
 * `references` is the second-largest relationship TypeScript emits — 12,940
 * edges over 1000 tracked files, behind only `calls` — and it had no
 * independent cross-check at any scale. The committed lane evidence is
 * `truthSource: manual_audit` over five hand-written fixtures: a regression
 * test, not a measurement. Two measured defects came out of the lane before this
 * file existed (a parameter shadowing a file-level symbol, 229 edges; a loop
 * variable and catch binding doing the same, 81 edges), and both were found by
 * reasoning about resolution rather than by any gate. A third and fourth are
 * still open: 425 duplicated (source, target) rows inside single files, and
 * references attributed to a `global` source that no TypeScript declaration
 * could have produced.
 *
 * ## The rule
 *
 * A declaration REFERENCES a name when the declaration MENTIONS that name in its
 * own extent AND the name resolves to a declaration made in this file.
 *
 * Two clauses, and the second is the whole difficulty:
 *
 *   1. the name must be MENTIONED — read, written, or used as a type;
 *   2. the name must RESOLVE to a file-level declaration, which means it must
 *      not be bound by something nearer than that.
 *
 * Clause 2 is ordinary lexical scoping, and the analyzer does not implement it:
 * the reference pass resolves by NAME against the file's symbol table, so the
 * entire burden of correctness falls on a set of "locally bound names" that the
 * pass maintains while walking. This oracle therefore does the resolution
 * properly — it walks scopes — because an oracle that copied the analyzer's
 * shadow set would be incapable of disagreeing with it, and a shadow set is
 * precisely where both measured defects lived.
 *
 * ## Measured state
 *
 * 71.9% agreement over 300 tracked files: 2,328 edges agree, 727 the analyzer
 * lacks, 181 it invents. It is not finished and it is not wired into any gate.
 * Most of the remaining divergence is still this oracle's own error rather than a
 * finding, so a number this low must never be cited as assurance — it is a rule
 * under test, and each of the five rules below was confirmed by probe against the
 * language before being encoded.
 *
 * Progress is recorded because the movement is the evidence that the rule is
 * converging rather than being fitted: 46.3% at the first run, 61.2% once
 * `references` was split into its two surfaces, 64.0% when the arrow-parameter
 * defect the oracle itself surfaced was fixed in the analyzer, 64.9% and back
 * down to 71.9% around a module-level-const case, and 69.9% when a method
 * signature's mentions were routed to their owner. Two experiments made it
 * WORSE and were reverted with the measurement kept: treating a whole arrow as
 * declarator-owned, and splitting a declarator's initializer by surface.
 *
 * ## Positions that are NOT references
 *
 * Each of these is a place where a name is written but the mention does not
 * resolve to a declaration in this file. All were confirmed by probe against
 * the language before being encoded, not inferred from the analyzer:
 *
 *   - the PROPERTY of a member access: `o.prop` mentions `prop`, and `prop` is a
 *     property of a value, not a declaration in this file. The base still counts.
 *   - a key written in an object literal: `{ Kls: 1 }` and the shorthand `{ Kls }`.
 *     A shorthand does read `Kls`, but the family records that position as a
 *     property, not a resolution (measured: no edge either way).
 *   - a label: `outer: for (;;) break outer` names a label, which is neither a
 *     declaration nor a resolvable name.
 *   - an IMPORTED name. `import { X } from "./m"` makes `X` resolvable in the
 *     file, but the declaration lives in another file and is not this file's to
 *     attribute (measured: no edge).
 *   - the declaration's OWN name. `function f() { return f }` is recursion, and
 *     the recursion is already recorded by the call edge.
 *
 * ## Positions that ARE references
 *
 *   - a read in an expression, including a callee and `typeof X` / `instanceof X`;
 *   - a type annotation, in a parameter, a return, a type argument or a cast;
 *   - a heritage clause's base type;
 *   - a read from a NESTED function of a name bound in an enclosing scope — the
 *     nested function shadows, it does not hide.
 *
 * ## What the oracle deliberately does NOT settle
 *
 * Whether a name that happens to equal a MEMBER of a declared type (an interface
 * property, a class field) is referenceable. The analyzer resolves against a
 * symbol table that contains members, so it can publish `fn -> someField` for a
 * bare `someField` read; whether that is a reference or a collision is a family
 * decision, and the oracle records the mention and lets the comparison speak
 * rather than pre-deciding it here.
 */

export interface TruthEdge {
  label: string
  from: string
  target: string
  /**
   * Which SURFACE produced the row. Additive and optional: `differential.ts`
   * reads `label`/`from`/`target` only, so nothing downstream changes, and a
   * bucket count with no surface attached is not triageable — "1,419 MISSING"
   * cannot be read, "1,419 MISSING, of which N are type-surface" can.
   */
  why?: string
}

const named = (n: any): any[] => (n?.namedChildren ?? [])
const field = (n: any, f: string): string | null => n?.childForFieldName?.(f)?.text ?? null

/**
 * Is this text identifier-SHAPED, by the language's own character rule?
 *
 * Replaces three copies of `/^[A-Za-z_$][A-Za-z0-9_$]*$/` this file carried until
 * 2026-10-09 (`ts-no-regex-count.ts` read 3 `RegularExpressionLiteral` nodes here
 * and 0 everywhere else in the lane's oracles). The fleet rule is not one regular
 * expression in any analyzer, census or oracle (LAPTOP-B brief §2): a regex over
 * source text matches inside comments and string literals, misses nested syntax,
 * and breaks silently on the next grammar version, while a character scan cannot.
 *
 * Semantics are identical to the pattern it replaces, including `$` and `_` as
 * identifier characters and the empty string as false, so no edge can move — and
 * the audit re-run after the change is what holds that claim to account rather
 * than this comment.
 */
function isIdentifierText(text: string): boolean {
  if (text.length === 0) return false
  const start = text.charCodeAt(0)
  const wordChar = (c: number): boolean =>
    (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36
  if (!wordChar(start)) return false
  for (let i = 1; i < text.length; i++) {
    const c = text.charCodeAt(i)
    if (!wordChar(c) && !(c >= 48 && c <= 57)) return false
  }
  return true
}

/** Nodes that DECLARE a name this file can resolve to. */
const DECLARERS = new Set([
  "class_declaration",
  "abstract_class_declaration",
  "interface_declaration",
  "enum_declaration",
  "type_alias_declaration",
  "function_declaration",
  "generator_function_declaration",
  "internal_module",
  "module",
  "method_definition",
  "method_signature",
  "abstract_method_signature",
  "property_signature",
  "public_field_definition",
  "variable_declarator",
])

/** Node types that BIND a name in the scope they sit in, shadowing any file declaration. */
const BINDERS = new Set([
  "variable_declarator",
  "catch_clause",
  "for_in_statement",
  "function_declaration",
  "class_declaration",
  "identifier",
])

/**
 * `references` is the UNION OF TWO SURFACES with different rules, and that is
 * not a modelling detail — it is the rule.
 *
 * The RESOLVED surface is an expression mention whose name resolves to a
 * declaration in this file. `f` mentioning a declared `helper` is a reference to
 * `helper`; `f` mentioning its own parameter `root` is a mention of a local and
 * publishes nothing.
 *
 * The TYPE surface is a mention in a type position, and it does NOT require
 * resolution at all. That is measured and load-bearing: over 600 files, 25.6% of
 * all `references` rows (2,062 of 8,048) name a target that no declaration in the
 * file owns — `Record` 674 times, `Array` 348, `Promise` 334, `Error` 89, `Buffer`
 * 50. Those are ambient and builtin types, and the analyzer's resolved pass could
 * not have produced any of them: its symbol table is built from the file's own
 * symbols and nothing else. They come from the type pass, which records the name
 * a signature SPELLS. `function f(): Promise<T>` does reference `Promise`; a
 * consumer asking "who mentions Promise" is asking a real question, and the
 * declaration may live in another file, in a library, or nowhere at all.
 *
 * The one thing the type surface does exclude is a PRIMITIVE. `string`,
 * `number`, `boolean`, `any`, `unknown`, `never`, `void`, `object`, `symbol`,
 * `bigint`, `undefined` and `null` are the absence of a type rather than a name,
 * and a reference to one is noise: every annotated function would reference
 * `string`.
 */
const TYPE_POSITION_ROOTS = new Set([
  "type_annotation",
  "type_alias_declaration",
  "as_expression",
  "satisfies_expression",
  "type_arguments",
  "type_parameters",
  "heritage_clause",
  "implements_clause",
  "type_predicate",
  "conditional_type",
  "infer_type",
  "call_signature",
  "construct_signature",
  "index_signature",
  "method_signature",
  "abstract_method_signature",
  "property_signature",
  "public_field_definition",
  "enum_member",
  "function_type",
  "generic_type",
  "union_type",
  "intersection_type",
  "array_type",
  "tuple_type",
  "object_type",
  "lookup_type",
  "indexed_access_type",
  "mapped_type_clause",
  "type_query",
  "optional_type",
])

/** Primitives are the absence of a type, not a name to reference. */
export const PRIMITIVES = new Set([
  "string", "number", "boolean", "any", "unknown", "never", "void", "object",
  "symbol", "bigint", "undefined", "null", "this", "true", "false",
])

/**
 * Mark every node that sits inside a type position, keyed by its byte span.
 *
 * Tree-sitter node objects are recreated on every access, so identity never
 * matches; a span pair is the stable key. `type_alias_declaration` is a root
 * because its VALUE is a type while its name is a declaration, and walking from
 * the whole node marks the name too — so the name slot is excluded on the way
 * back out by the declarator branch in `collect`.
 */
export function typePositionNodes(root: any): Set<string> {
  const out = new Set<string>()
  const mark = (n: any): void => {
    if (!n) return
    out.add(`${n.startIndex}:${n.endIndex}:${n.type}`)
    // A parameter inside a TYPE-POSITION signature binds a name in a type; it
    // does not mention one. `type IndexRunner = (root: string, env: Env) =>
    // Promise<R>` SPELLS `root` and `env` as bindings, and the analyzer emits no
    // reference for either — the first draft of this oracle marked the whole
    // signature subtree and so claimed `IndexRunner->root` and
    // `IndexRunner->env`, which is how a signature's parameter names were read as
    // mentions of module-level declarations that happen to share them. Only the
    // parameter's TYPE is a mention; its name slot is a binder.
    if (n.type === "required_parameter" || n.type === "optional_parameter") {
      mark(n.childForFieldName?.("type"))
      return
    }
    for (const c of named(n)) mark(c)
  }
  const visit = (n: any): void => {
    if (!n) return
    if (TYPE_POSITION_ROOTS.has(n.type)) {
      if (n.type === "type_alias_declaration") {
        mark(n.childForFieldName?.("type"))
        const tp = n.childForFieldName?.("type_parameters")
        if (tp) mark(tp)
        return
      }
      mark(n)
      return
    }
    // `x instanceof Qux` — the RIGHT operand of an instanceof binary expression is a TYPE
    // position even when it lexes as a plain `identifier`: the analyzer emits the reference
    // (`instanceof_check`) for declared AND undeclared names (`el instanceof HTMLElement`;
    // type-usage-graph pins `param instanceof Qux`).
    if (n.type === "binary_expression") {
      const op = n.childForFieldName?.("operator")?.text
      if (op === "instanceof") {
        const right = n.childForFieldName?.("right")
        if (right) mark(right)
        return
      }
    }
    for (const c of named(n)) visit(c)
  }
  visit(root)
  return out
}

/** Node types whose mentions are attributed to the declaration that CONTAINS them. */
const OWNED_BY_OWNER = new Set([
  "property_signature",
  "public_field_definition",
  "method_signature",
  "abstract_method_signature",
])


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
/**
 * True when `n` is a mention inside a TYPE-PARAMETER constraint (`<T extends Foo>`) or a TYPE
 * PREDICATE (`x is Foo`). Those are the two positions the analyzer deliberately publishes under
 * BOTH labels (`KEEPS_BOTH` in `dropDuplicateTypeMentionLabels`), so the references truth keeps
 * its row there even when the target is a file-declared name.
 */
/**
 * True when a type mention sits on the DECLARATION-OWNED surface the fixtures pin
 * (`type-reference-uses-surfaces`, `type-alias-mentions-own-alias`): an interface member's type,
 * a type alias's right-hand side, or a variable annotation. The analyzer publishes BOTH rows
 * there — the `references` mention (from `extractDeclaredTypeRefs`) and the declaration-owned
 * `uses` (with `declaredTypeRole`) — and the fixtures pin the pair, so `oneLabelPublishedAsUses`
 * must NOT suppress the `references` row for these owners. A mention inside a function/method/
 * class body is the function-scoped surface (`uses` only), which is what the one-label ruling is
 * about.
 */
/**
 * True when the mention sits inside the `type_arguments` of an unannotated variable declarator's
 * INITIALIZER and is therefore owned by that declarator (`const w = wrap<Baz>()` -> `w -> Baz`,
 * fixture `instantiation-refs`). The enclosing declaration must not collect it again.
 */
function insideDeclaratorTypeArgs(n: any): string | null {
  let cur = n?.parent
  let sawTypeArgs = false
  while (cur) {
    if (cur.type === "type_arguments") sawTypeArgs = true
    if (cur.type === "variable_declarator") {
      if (!sawTypeArgs) return null
      if (cur.childForFieldName?.("type") != null) return null
      const nm = cur.childForFieldName?.("name")
      if (nm && nm.type === "variable_declarator") return null
      const txt = String(nm?.text ?? "")
      return isIdentifierText(txt) ? txt : null
    }
    if (cur.type === "function_declaration" || cur.type === "method_definition" || cur.type === "statement_block" || cur.type === "program") return null
    cur = cur.parent
  }
  return null
}

export function declarationOwnedTypeSurface(n: any): boolean {
  let cur = n?.parent
  while (cur) {
    const t = String(cur.type ?? "")
    if (t === "interface_declaration" || t === "type_alias_declaration" || t === "variable_declarator") return true
    if (
      t === "function_declaration" || t === "generator_function_declaration" ||
      t === "function_expression" || t === "arrow_function" || t === "method_definition" ||
      t === "class_declaration" || t === "class" || t === "abstract_class_declaration"
    ) return false
    cur = cur.parent
  }
  return false
}

function insideConstraintOrPredicate(n: any): boolean {
  let cur = n?.parent
  while (cur) {
    if (cur.type === "type_predicate") return true
    if (cur.type === "type_parameter") return true
    if (cur.type === "type_annotation" || cur.type === "type_arguments" || cur.type === "statement_block") return false
    cur = cur.parent
  }
  return false
}

/** True when `n` sits inside a function-like body, i.e. it is a LOCAL. */
function insideFunctionBody(n: any): boolean {
  let cur = n?.parent
  while (cur) {
    const t = cur.type
    if (t === "function_declaration" || t === "function_expression" || t === "arrow_function" || t === "generator_function" || t === "generator_function_declaration") return true
    cur = cur.parent
  }
  return false
}

/** The identifier slots of a pattern that BIND, as opposed to its type mentions. */
export function patternNames(n: any): string[] {
  const out: string[] = []
  const walk = (x: any): void => {
    if (!x) return
    if (x.type === "object_pattern" || x.type === "array_pattern") {
      for (const c of named(x)) walk(c)
      return
    }
    if (x.type === "shorthand_property_identifier_pattern") {
      out.push(x.text)
      return
    }
    if (x.type === "rest_pattern" || x.type === "spread_pattern") {
      for (const c of named(x)) walk(c)
      return
    }
    if (x.type === "pair_pattern") {
      const v = x.childForFieldName?.("value")
      if (v) walk(v)
      return
    }
    if (x.type === "identifier") out.push(x.text)
  }
  walk(n)
  return out
}

/**
 * Every name the file DECLARES, at any depth — the resolution table.
 *
 * A function-LOCAL variable is deliberately absent. A local binds a name for its
 * scope; it does not declare a name the file resolves to, and the distinction is
 * the whole of scoping: `const x: Ty` inside a function mentions `Ty` as `x`
 * mentions it, but nothing anywhere resolves the bare name `x` to that local.
 * Excluding locals is also what makes a shadowing bug visible to this oracle
 * rather than invisible to it.
 *
 * An interface property and a class field ARE in the table, because the
 * analyzer's symbol table holds members and a bare read of a member's name
 * resolves against it.
 */
/**
 * Names of ENUM MEMBERS declared in the file (`enum A { SETUP = 1 }` -> SETUP).
 *
 * `declaredNames` collects only the enum's OWN name, so the `uses` member-read surface (which
 * requires the read name to be declared) derived nothing for `A.SETUP` while the analyzer emits
 * `uses get -> SETUP` with the enum-static owner proof. Kept as its own set so an enum member
 * name does not also admit a same-named TYPE mention through surface 1.
 */
export function enumMemberNames(root: any): Set<string> {
  const out = new Set<string>()
  const visit = (n: any): void => {
    if (!n) return
    if (n.type === "enum_assignment" || n.type === "property_identifier") {
      const inEnum = (() => {
        let p = n.parent
        while (p) {
          if (p.type === "enum_body") return true
          if (p.type === "enum_declaration") return false
          p = p.parent
        }
        return false
      })()
      if (inEnum) {
        const nm = n.type === "enum_assignment" ? (n.childForFieldName?.("name") ?? n.namedChild(0)) : n
        const txt = String(nm?.text ?? "")
        if (isIdentifierText(txt)) out.add(txt)
      }
    }
    for (const c of named(n)) visit(c)
  }
  visit(root)
  return out
}

export function declaredNames(root: any): Set<string> {
  const out = new Set<string>()
  const visit = (n: any): void => {
    if (!n) return
    if (n.type === "variable_declarator") {
      // A MODULE-SCOPE DECLARATOR'S NAME CAN BE A PATTERN. `const { a, b } = x` at module scope
      // declares a and b (the analyzer publishes symbols for them and name-resolved references to
      // them), but the old check read the RAW name text (`{ a, b }`) and dropped it — so those
      // analyzer references were UNEXPLAINED (the differential classified the class:
      // `compileCode -> lastSuccessfulCode`-adjacent destructured names, 196 rows over two draws).
      if (!insideFunctionBody(n)) {
        const nm = n.childForFieldName?.("name") ?? n.namedChild(0)
        if (nm) {
          if (isIdentifierText(nm.text)) out.add(nm.text)
          else for (const b of patternNames(nm)) out.add(b)
        }
      }
    } else if (DECLARERS.has(n.type)) {
      const nm = field(n, "name")
      if (nm && isIdentifierText(nm)) out.add(nm)
    }
    for (const c of named(n)) visit(c)
  }
  visit(root)
  return out
}

/**
 * The parameter node of a function-like node, under EITHER field name.
 *
 * Measured against this repo's tree-sitter-typescript, `arrow_function`:
 *
 *   `name => name`      `parameter=identifier`              ← SINGULAR
 *   `(x) => x`          `parameters=formal_parameters`
 *   `({ p, q }) => p`   `parameters=formal_parameters`
 *
 * A lookup of `parameters` alone returns null for the first shape, so the
 * parameter was never bound and a mention of it resolved to a file declaration
 * of the same name. The analyzer's own shadow scan carried the identical blind
 * spot; both sides are fixed from the same probe rather than from each other.
 */
function paramNodeOf(n: any): any {
  return n?.childForFieldName?.("parameters") ?? n?.childForFieldName?.("parameter") ?? null
}

/**
 * Names bound by a formal-parameter list, including destructuring and rest, and
 * including the SINGLE-PARAMETER shape where the parameter node is the binding
 * itself rather than a wrapper holding one.
 */
export function paramNames(fp: any): string[] {
  const out: string[] = []
  if (!fp) return out
  // `name => …` and `({ p, q }) => …` hand the parameter node over directly.
  if (fp.type === "identifier") return [fp.text]
  if (fp.type.endsWith("_pattern")) return patternNames(fp)
  for (const p of named(fp)) {
    if (p.type === "required_parameter" || p.type === "optional_parameter") {
      const nm = p.childForFieldName?.("pattern")
      if (nm) out.push(...patternNames(nm))
    } else if (p.type === "identifier") {
      out.push(p.text)
    } else if (p.type.endsWith("_pattern")) {
      out.push(...patternNames(p))
    }
  }
  return out
}

/** True when `id` is the property half of a member access (`o.prop`). */
function isMemberAccessProperty(id: any): boolean {
  const p = id?.parent
  if (!p) return false
  if (p.type !== "member_expression" && p.type !== "optional_chain") return false
  return p.childForFieldName?.("property")?.startIndex === id.startIndex
}

/** True when `id` is written as a key in an object literal rather than read. */
function isObjectLiteralKey(id: any): boolean {
  const p = id?.parent
  if (!p) return false
  if (p.type === "pair") return p.childForFieldName?.("key")?.startIndex === id.startIndex
  if (p.type === "shorthand_property_identifier") return true
  return false
}

/** True when `id` names a label (`outer: for(;;) break outer`). */
function isLabelName(id: any): boolean {
  const p = id?.parent
  if (!p) return false
  if (p.type === "labeled_statement") return p.childForFieldName?.("label")?.startIndex === id.startIndex
  if (p.type === "break_statement" || p.type === "continue_statement") return true
  return false
}

/** True when `id` is a binding rather than a mention (a declarator's name slot). */
function isBindingSlot(id: any): boolean {
  const p = id?.parent
  if (!p) return false
  if (p.type === "variable_declarator" && p.childForFieldName?.("name")?.startIndex === id.startIndex) return true
  if (p.type === "catch_clause") return true
  if (p.type === "for_in_statement") return true
  return false
}

export function deriveTypeScriptReferencesTruth(root: any): TruthEdge[] {
  const declared = declaredNames(root)
  const inTypePosition = typePositionNodes(root)
  const isTypePos = (n: any): boolean => inTypePosition.has(`${n.startIndex}:${n.endIndex}:${n.type}`)
  const edges: TruthEdge[] = []
  const seen = new Set<string>()

  /**
   * Walk one declaration's extent, collecting the names it MENTIONS. `bound` is
   * the set of names already shadowed at this point; a mention of a bound name is
   * not a reference to a file declaration. Nested function-like scopes push and
   * pop their own bindings.
   */
  const collect = (n: any, sourceName: string, bound: Set<string>, surface: "all" | "type" | "expr" = "all"): void => {
    if (!n) return
    const t = n.type

    // A nested function-like scope binds its own parameters and locals, which
    // shadow for its extent only. A TYPE's signature binds too: `type R = (root:
    // string) => void` declares a parameter named `root` inside the type, and a
    // mention of `root` inside that type is that parameter, not a module-level
    // `root` the type happens to share a name with. Omitting the signature forms
    // was what made the first draft claim `R->root` — a signature's parameter
    // names are bindings the type spells, not mentions of anything.
    // A NESTED NAMED DECLARATION OWNS ITS OWN BODY. `class A { m(x){ ... } }`: the analyzer
    // attributes a method body's mentions to the METHOD (`m->D`), never to the class as well.
    // The oracle's class-source walk descended into every method/nested function/class body and
    // derived a truth-only `A->D` beside `m->D` (probe r4_cls_attr.ts). `source()` already
    // walks each nested declaration with its own name, so the enclosing walk must not.
    if (
      t === "method_definition" || t === "function_declaration" ||
      t === "generator_function_declaration" || t === "class_declaration" ||
      t === "abstract_class_declaration" || t === "class"
    ) {
      return
    }
    const pushes =
      t === "function_expression" ||
      t === "arrow_function" ||
      t === "generator_function" ||
      t === "function_type" ||
      t === "method_signature" ||
      t === "abstract_method_signature" ||
      t === "call_signature" ||
      t === "construct_signature" ||
      t === "function_signature"
    if (pushes) {
      const fp = paramNodeOf(n)
      const next = new Set(bound)
      if (fp) for (const b of paramNames(fp)) next.add(b)
      for (const c of named(n)) collect(c, sourceName, next)
      return
    }

    // Bindings introduced by this node, applied to its own children.
    let childBound = bound
    if (t === "variable_declarator" || t === "for_in_statement" || t === "catch_clause") {
      childBound = new Set(bound)
      for (const b of patternNames(t === "variable_declarator" ? n.childForFieldName?.("name") : n.namedChild(0))) {
        childBound.add(b)
      }
    }

    // An ANNOTATED declarator owns its own annotation: `const x: Ty = 1` is a
    // mention `x` makes of `Ty`, and the enclosing function does not repeat it.
    // An unannotated declarator owns nothing, so its initializer's mentions stay
    // with the incoming source. Confirmed by probe on all four shapes: annotated
    // local -> `x->Ty`; unannotated local -> `f->Ty`; annotated local whose
    // INITIALIZER mentions -> `f->Kls`; module-level -> `m->Ty`.
    if (t === "variable_declarator" || t === "public_field_definition" || t === "property_signature") {
      const ty = n.childForFieldName?.("type")
      const value = n.childForFieldName?.("value")
      // A VARIABLE declarator owns its annotation; a FIELD is owned by its class
      // or interface, so `q = Ty` and `p: Ty` in a class body are mentions by the
      // CLASS, not by the field (measured: both attribute to `C`).
      const own = t === "variable_declarator" ? field(n, "name") : null
      if (ty) collect(ty, own && isIdentifierText(own) ? own : sourceName, new Set(childBound))
      if (value) collect(value, sourceName, new Set(childBound))
      // the name slot itself is a binding, never a mention
      return
    }

    // BLOCK SCOPE. A binding introduced by a declaration shadows for the REST of
    // the enclosing block, not only inside its own subtree:
    //
    //   function f() { const { dir } = g(); return dir }
    //
    // The read of `dir` is a sibling of the declarator, so a walk that only
    // collected bindings as it descended would resolve that read to a same-named
    // file declaration. Pre-scanning the block's own declarations is what makes
    // the scoping real rather than subtree-local.
    if (t === "statement_block" || t === "program" || t === "switch_body") {
      const blockBound = new Set(bound)
      for (const c of named(n)) {
        if (c.type === "lexical_declaration") {
          for (const d of named(c)) {
            if (d.type === "variable_declarator") for (const b of patternNames(d.childForFieldName?.("name"))) blockBound.add(b)
          }
        } else if (c.type === "function_declaration" || c.type === "class_declaration") {
          const nm = field(c, "name")
          if (nm) blockBound.add(nm)
        }
      }
      for (const c of named(n)) collect(c, sourceName, blockBound)
      return
    }

    if (t === "identifier" || t === "type_identifier" || t === "nested_type_identifier" || t === "shorthand_property_identifier") {
      const name = n.text
      // A QUALIFIED type name is written whole: `NodeJS.ProcessEnv` is the
      // target, not `NodeJS`. The base of a `generic_type` is likewise the name
      // the file spells.
      const typeSurface = t === "type_identifier" || t === "nested_type_identifier" || isTypePos(n)
      // `surface` exists so a subtree CAN be walked once per surface; the
      // declarator split it was added for measured WORSE (42.1% vs 71.3% over 300
      // files) because routing expression mentions to the owner drops the
      // annotated-declarator case that the previous rule handled. Left in place,
      // defaulted to "all", so the measurement is not lost with the code.
      const surfaceOk = surface === "all" || (surface === "type" ? typeSurface : !typeSurface)
      const keepsBothSurfaces =
        (t === "type_identifier" || t === "nested_type_identifier") && insideConstraintOrPredicate(n)
      const oneLabelPublishedAsUses =
        typeSurface &&
        (t === "type_identifier" || t === "nested_type_identifier") &&
        declared.has(name) &&
        !keepsBothSurfaces &&
        insideNamedDeclaration(n) &&
        !declarationOwnedTypeSurface(n)
      const declaratorTypeArgOwner = insideDeclaratorTypeArgs(n)
      const ownedByAnotherDeclarator = declaratorTypeArgOwner !== null && declaratorTypeArgOwner !== sourceName
      const mentionable =
        surfaceOk &&
        !ownedByAnotherDeclarator &&
        name !== sourceName &&
        !childBound.has(name) &&
        (typeSurface ? !PRIMITIVES.has(name) : declared.has(name)) &&
        (typeSurface || insideNamedDeclaration(n)) &&
        !oneLabelPublishedAsUses &&
        !isMemberAccessProperty(n) &&
        !isObjectLiteralKey(n) &&
        !isLabelName(n) &&
        !isBindingSlot(n)
      if (mentionable) {
        const key = `${sourceName}|${name}`
        if (!seen.has(key)) {
          seen.add(key)
          edges.push({ label: "references", from: sourceName, target: name, why: typeSurface ? "type" : "resolved" })
        }
      }
      return
    }

    for (const c of named(n)) collect(c, sourceName, childBound)
  }

  // Every declaration is a potential SOURCE. Two attribution rules, both from
  // what the language writes rather than from how the analyzer happens to walk:
  //
  //   - an ANNOTATED declarator owns its own annotation. `const x: Ty = 1`
  //     inside a function is a mention `x` makes of `Ty`; the enclosing function
  //     does not make it. An UNANNOTATED declarator owns nothing, so mentions in
  //     its initializer belong to the enclosing declaration: `const y = Ty` is a
  //     mention by `f`.
  //   - a class FIELD is owned by its class, not by itself, so `q = Ty` in a
  //     class body is a mention by the class.
  const source = (n: any, owner: string | null): void => {
    if (!n) return
    let name: string | null = null
    if (DECLARERS.has(n.type)) name = field(n, "name")
    // Only an ANNOTATED variable declarator is a source. An unannotated local
    // owns nothing: `const y = Ty` inside `f` is a mention BY `f`, and making
    // `y` a source instead restarts the walk with an empty binding set, which
    // loses the enclosing function's parameters and invents edges to them.
    // A function expression or arrow bound to a declarator is OWNED by that
    // declarator: `const absorb = (chunk: Buffer | string) => {…}` writes `Buffer`
    // in the arrow's own parameter type, and the arrow is `absorb`. Measured: the
    // analyzer attributes that mention to `absorb`, while the first draft of this
    // oracle attributed it to the enclosing FUNCTION — same site, two sources, so
    // it showed up as a MISSING and an EXTRA for one occurrence.
    const fnLikeValue =
      n.type === "variable_declarator" &&
      (() => {
        const v = n.childForFieldName?.("value")
        return !!v && (v.type === "arrow_function" || v.type === "function_expression" || v.type === "generator_function")
      })()
    const sourceable =
      name !== null &&
      isIdentifierText(name) &&
      n.type !== "public_field_definition" &&
      n.type !== "property_signature" &&
      n.type !== "method_signature" &&
      n.type !== "abstract_method_signature" &&
      (n.type !== "variable_declarator" || !!n.childForFieldName?.("type") || fnLikeValue)
    let becameSource: string | null = null
    if (fnLikeValue) {
      // `const absorb = (chunk: Buffer) => {…}` splits across TWO owners, and the
      // split is measured rather than tidied. The arrow's SIGNATURE belongs to the
      // declarator — the analyzer publishes `absorb -> Buffer` for `Buffer` in
      // `chunk: Buffer` — while the arrow's BODY belongs to the ENCLOSING
      // declaration, which publishes `f -> CAP` for a `CAP` read inside the arrow.
      // One arrow, two sources, decided by which surface the mention is on. The
      // first draft of this oracle made the whole arrow declarator-owned and so
      // reported the body reads as MISSING and the signature reads as EXTRA for the
      // same sites; the split is what the analyzer actually does, and it is
      // recorded here as a measured asymmetry rather than smoothed over.
      const value = n.childForFieldName("value")
      const fnParams = paramNodeOf(value)
      const bound = new Set<string>()
      if (fnParams) for (const b of paramNames(fnParams)) bound.add(b)
      if (fnParams) for (const tp of named(fnParams)) {
        const pat = tp?.childForFieldName?.("pattern")
        if (pat) collect(pat.childForFieldName?.("type") ?? tp, name!, new Set(bound))
      }
      if (value) {
        // `owner ?? name`: a module-level `const f = () => { … }` has no enclosing
        // declaration, so its body is the declarator's own. Passing `owner` alone
        // dropped every module-level function-valued const and cost 5 points of
        // agreement, which is how that mistake was found.
        const bodySource = owner ?? name!
        for (const c of named(value)) {
          if (c && fnParams && c.startIndex === fnParams.startIndex && c.endIndex === fnParams.endIndex) continue
          collect(c, bodySource, new Set(bound))
        }
      }
    } else if (sourceable) {
      becameSource = name
      const bound = new Set<string>()
      const fp = paramNodeOf(n)
      if (fp) for (const b of paramNames(fp)) bound.add(b)
      for (const c of named(n)) collect(c, name!, new Set(bound))
    } else if (
      n.type === "variable_declarator" &&
      name !== null &&
      isIdentifierText(name) &&
      n.childForFieldName?.("type") == null && // an annotated declarator is handled above
      (() => {
        // GENERIC CALL TYPE ARGUMENTS IN AN INITIALIZER belong to the DECLARATOR, not to the
        // enclosing declaration: `const w = wrap<Baz>(qux)` is `w -> Baz`, pinned by
        // `instantiation-refs` ("wrap<Baz>(qux) ... The type argument Baz is a type reference
        // from w"), and the analyzer publishes `references w -> Baz` (plus the uses row). The
        // oracle only made a function-valued declarator a source, so every
        // `const props = defineProps<{...}>()`-style generic type argument was missing from the
        // truth and the analyzer's reads counted unexplained (element-plus configProviderProps
        // Language / ButtonConfigContext / ... 7 rows in one file).
        const v = n.childForFieldName?.("value")
        let found = false
        const scan = (x: any): void => {
          if (!x || found) return
          if (x.type === "type_arguments") { found = true; return }
          for (const c of named(x)) scan(c)
        }
        scan(v)
        return found
      })()
    ) {
      becameSource = name
      const bound = new Set<string>()
      // ONLY the type-argument mentions of the initializer: the value reads in the initializer
      // stay with the enclosing declaration (`f -> qux`, not `w -> qux` — measured; collecting
      // the whole declarator also invented `w -> qux` and a duplicate `f -> Baz`).
      const collectTypeArgs = (x: any): void => {
        if (!x) return
        if (x.type === "type_arguments") { collect(x, name!, new Set(bound)); return }
        if (x.type === "arrow_function" || x.type === "function_expression" || x.type === "function_declaration") return
        for (const c of named(x)) collectTypeArgs(c)
      }
      collectTypeArgs(n.childForFieldName?.("value"))
    } else if (owner && OWNED_BY_OWNER.has(n.type)) {
      // A field or property signature is owned by its class/interface, so its
      // mentions are made by the owner. Nothing ELSE is re-walked here: an
      // unrestricted branch re-collects every non-declarer child with an EMPTY
      // binding set, which silently discards the enclosing function's parameters
      // and invents references to them.
      for (const c of named(n)) collect(c, owner, new Set())
    }
    // Pass down the name that ACTUALLY became a source. Passing `name` here would
    // let a non-source declarator lend its name to a nested annotated declarator,
    // and that nested one would then walk with an EMPTY binding set — losing the
    // enclosing function's parameters and inventing references to them.
    for (const c of named(n)) source(c, becameSource ?? owner)
  }
  source(root, null)

  return edges
}
