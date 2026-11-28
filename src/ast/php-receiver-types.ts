import type { Node } from "web-tree-sitter"

export interface PhpReceiverType {
  owner: string
  ownerIdentity: string
  receiverTypeEvidence: "stable-parameter" | "stable-local" | "stable-property"
  /** Byte offset of the ONE assignment that fixed this local's type. A call before it
   *  cannot use the fact: the variable is not that class yet. Absent for parameters. */
  assignedAt?: number
}

/** Conservative, scope-local parameter facts; no assignment or runtime flow guesses. */
export function stablePhpParameterReceivers(
  declaration: Node | null,
  resolve: (name: string) => { owner: string; ownerIdentity: string } | undefined,
): ReadonlyMap<string, PhpReceiverType> {
  const types = new Map<string, PhpReceiverType>()
  const parameters = declaration?.childForFieldName("parameters")
  if (!parameters) return types
  for (const parameter of parameters.namedChildren) {
    if (!parameter) continue
    if (parameter.type === "variadic_parameter" || parameter.childForFieldName("reference_modifier")) continue
    const name = parameter.childForFieldName("name")
    let type = parameter.childForFieldName("type")
    if (type?.type === "optional_type") type = type.namedChild(0)
    // A union/intersection does not establish a unique receiver declaration.
    if (!name || type?.type !== "named_type") continue
    const resolved = resolve(type.text)
    if (resolved) types.set(name.text, { ...resolved, receiverTypeEvidence: "stable-parameter" })
  }
  if (!types.size) return types
  const invalidateVariables = (node: Node): void => {
    const pending = [node]
    while (pending.length) {
      const current = pending.pop()!
      if (current.type === "variable_name") types.delete(current.text)
      else for (const child of current.namedChildren) if (child) pending.push(child)
    }
  }
  const body = declaration?.childForFieldName("body")
  const pending: Node[] = body ? [body] : []
  while (pending.length && types.size) {
    const node = pending.pop()!
    const kind = node.type
    if (["dynamic_variable_name", "eval_expression", "include_expression", "include_once_expression", "require_expression", "require_once_expression"].includes(kind)) return new Map()
    if (kind === "function_call_expression") {
      const callee = node.childForFieldName("function")?.text.toLowerCase().split("\\").at(-1)
      // extract/eval can create or replace local variables without naming them.
      if (callee === "extract" || callee === "eval") return new Map()
    }
    if (kind === "assignment_expression" || kind === "augmented_assignment_expression") {
      const left = node.childForFieldName("left")
      if (left) invalidateVariables(left)
    } else if (["reference_assignment_expression", "update_expression", "unset_statement", "foreach_statement", "catch_clause", "global_declaration", "static_variable_declaration", "anonymous_function_use_clause", "argument"].includes(kind)) {
      // Passing a parameter can expose it to an unknown by-reference callee.
      // Captures and nested writes are deliberately declined rather than guessed.
      invalidateVariables(node)
    }
    for (const child of node.namedChildren) if (child) pending.push(child)
  }
  return types
}

/**
 * LOCALS WHOSE TYPE THE SAME BODY FIXES — `$v = new C(...)` with exactly one binding of `$v`.
 *
 * Measured on phpunit: 16,060 member calls are made on a simple `$var` receiver and the
 * lane resolved 0 of them, because a receiver type was read from PARAMETERS only. The
 * population this recovers is the shape the lane's own corpora write most: a value created
 * locally and used a few lines later.
 *
 * ## The three tests, each of them a way to be wrong that this refuses
 *
 * 1. ONE BINDING OF THE NAME in the body. A second assignment (any kind), a `foreach` value,
 *    a `catch` variable, a `global`/`static` declaration, or a destructuring element means the
 *    name can hold another value, and a wrong owner points a reverse walk at a real method on
 *    the wrong class. The bind predicate is the caller's (`isPhpBindSite`), so the two halves
 *    cannot disagree about what a binding is.
 * 2. THAT BINDING IS `$v = new C(...)` with a NAMEABLE class. `new $class()`, `clone $x`,
 *    `$v = make()`, and `$v = $other` all state nothing about the class and are declined.
 *    `new self()/static()/parent()` resolve through the caller's resolver, which knows the
 *    enclosing declaration.
 * 3. THE CALL SITE IS AFTER THE BINDING. `assignedAt` is carried and checked at use; a call
 *    written before the assignment proves nothing (and would be a runtime error on null).
 *
 * `extract()`/`eval`/`$$name` defeat any name-based statement — they can create or replace a
 * local without writing its name — so a body containing one contributes nothing, the same
 * bail-out the parameter rule uses.
 *
 * THE VARS COME FROM THE BODY, NOT THE WHOLE DECLARATION: an anonymous function inside the
 * body is a different scope (it can capture by value only), so nested callables are skipped,
 * exactly as `collectPhpScopeBinds` skips them.
 */
export function stablePhpLocalReceivers(
  declaration: Node | null,
  resolve: (name: string) => { owner: string; ownerIdentity: string } | undefined,
  isBindSite: (node: Node) => boolean,
): ReadonlyMap<string, PhpReceiverType> {
  const body = declaration?.childForFieldName("body")
  if (!body) return new Map()
  type Bind = { at: number; classText?: string }
  const binds = new Map<string, Bind[]>()
  // A NAME THIS BODY CAN NO LONGER SPEAK FOR. The one-binding test is not enough on its own:
  // a variable passed to an unknown callee may be REBOUND by reference, and one captured by
  // reference (`use (&$v)`) can be replaced when the closure runs. Both are the same hazard the
  // parameter reader already declines, and leaving them out would publish an owner the file does
  // not guarantee — the one direction this pass treats as worse than no edge.
  const disqualified = new Set<string>()
  // CAPTURE BY REFERENCE, PRE-PASS: `use (&$v)` lets the closure replace the local when it runs,
  // and the closure subtree is skipped by the binding walk (it is a different scope) — so the
  // clause has to be read before the skip, or a captured local keeps an owner it no longer has.
  {
    const stack: Node[] = [body]
    while (stack.length) {
      const node = stack.pop()!
      if (node.type === "anonymous_function_use_clause" && node.text.includes("&")) {
        // THE GRAMMAR WRAPS A BY-REFERENCE CAPTURE (`by_ref: &$motor`), so the variable is not a
        // direct child of the clause — a first version looked only at direct children and the
        // fixture caught it (the owner survived a capture that can replace it).
        const inner: Node[] = [node]
        while (inner.length) {
          const c = inner.pop()!
          if (c.type === "variable_name") disqualified.add(c.text)
          for (const g of c.namedChildren) if (g) inner.push(g)
        }
      }
      for (const child of node.namedChildren) if (child) stack.push(child)
    }
  }
  const pending: Node[] = [body]
  while (pending.length) {
    const node = pending.pop()!
    const kind = node.type
    // (the use clause is reached by the WHOLE-BODY pre-pass below, not here: the closure that owns
    // it is skipped as a different scope, so its clause would never be visited in this walk)
    if (["argument", "reference_assignment_expression", "update_expression", "global_declaration", "static_variable_declaration"].includes(kind)) {
      // THE VARIABLE ITSELF, NOT EVERY NAME UNDER THE NODE. `foo($v->m())` passes the RESULT of
      // the call; `$v` is not exposed to the callee, and disqualifying it made the fixture's
      // `strlen($obj->viaPlainVariable())` lose an owner it had proved. Only a bare `$v` argument
      // (or a spread of it) can be rebound by reference.
      for (const child of node.namedChildren) {
        const target = child?.type === "spread_element" ? child.namedChild(0) : child
        if (target?.type === "variable_name") disqualified.add(target.text)
      }
    }
    if (kind === "unset_statement") {
      const stack: Node[] = [node]
      while (stack.length) {
        const c = stack.pop()!
        if (c.type === "variable_name") disqualified.add(c.text)
        for (const g of c.namedChildren) if (g) stack.push(g)
      }
    }
    if (node !== body && ["anonymous_function", "arrow_function", "function_definition", "method_declaration", "class_declaration", "trait_declaration", "interface_declaration", "enum_declaration"].includes(kind)) continue
    if (kind === "dynamic_variable_name" || kind === "eval_expression") return new Map()
    if (kind === "function_call_expression") {
      const callee = node.childForFieldName("function")?.text.toLowerCase().split("\\").at(-1)
      if (callee === "extract" || callee === "eval") return new Map()
    }
    if (kind === "variable_name" && isBindSite(node)) {
      const name = node.text
      const assignment = node.parent
      let classText: string | undefined
      if (assignment?.type === "assignment_expression" && assignment.namedChild(0)?.startIndex === node.startIndex) {
        const right = assignment.namedChild(1)
        if (right?.type === "object_creation_expression") {
          const cls = right.namedChild(0)
          if (cls && (cls.type === "name" || cls.type === "qualified_name" || cls.type === "relative_name")) classText = cls.text
        }
      }
      const list = binds.get(name) ?? []
      if (list.length < 2) list.push({ at: node.startIndex, classText })
      binds.set(name, list)
    }
    for (const child of node.namedChildren) if (child) pending.push(child)
  }
  const types = new Map<string, PhpReceiverType>()
  for (const [name, list] of binds) {
    if (list.length !== 1 || disqualified.has(name)) continue
    const bind = list[0]!
    if (bind.classText === undefined) continue
    const resolved = resolve(bind.classText)
    if (resolved) types.set(name, { ...resolved, receiverTypeEvidence: "stable-local", assignedAt: bind.at })
  }
  return types
}
