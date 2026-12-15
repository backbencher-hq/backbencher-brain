/**
 * PHP Intelligence Engine — Author: Muhammad Ishaq Khan
 * What this file is: the pure-AST analyzer for PHP (extensions php/phtml), wired in engine.ts
 * getAnalyzer → RealPhpAnalyzer. It resolves class and base-class names while walking
 * (`baseByClass`) and routes the include/require surface through src/ast/file-claim.ts, so a
 * path target carries a claim the gate can CHECK instead of a dangling name.
 * Grammar: tree-sitter-php.wasm (with tree-sitter-php_only.wasm in the pinned set), loaded by
 * engine.ts.
 * Relationship types covered: calls, uses, contains, imports, references, exports, extends,
 * implements, overrides, instantiates.
 * Where its scripts/validations live: docs/analyzers/php.md,
 * script/m14/spec/php-completeness.json, validation/m14/fixtures/php/**, and the LANG_CONFIG
 * row in script/m14/completeness-inventory.ts.
 * EDIT THESE TOO when this file changes: src/ast/file-claim.ts (the include/require claim
 * machinery this analyzer emits through), the spec, the fixtures, the doc above, and the
 * LANG_CONFIG row.
 */
import type { Node } from "web-tree-sitter"
import { readFileSync, statSync } from "node:fs"
import * as path from "node:path"
import { ASTEngine } from "./engine"
import { fileClaimForTarget } from "./file-claim"
import { stablePhpLocalReceivers, stablePhpParameterReceivers, type PhpReceiverType } from "./php-receiver-types"
import { phpSignatureShape, phpSignatureShapeCompatible } from "./php-signature-shape"
import { phpClassSubtype, phpSignatureVariance } from "./php-signature-variance"
import { phpTraitComposition } from "./php-trait-composition"
// The separator a BINDING's target carries, imported from the FAMILY constant rather than
// re-spelled here: the analyzer writes it, the arbiter checks it, and two copies of a spelling
// would be two rules (`src/ast/types.ts:190`).
import { BINDING_SEP } from "./types"
import {
  PHP_INTERNAL_FUNCTIONS,
  PHP_INTERNAL_CLASSES,
  PHP_INTERNAL_CONSTANTS,
  PHP_LANGUAGE_CONSTRUCTS,
  phpInternalKind,
  PHP_INTERNAL_PROVENANCE,
  type PhpInternalKind,
} from "./php-internal-symbols"

export { PHP_INTERNAL_FUNCTIONS, PHP_INTERNAL_CLASSES, PHP_INTERNAL_CONSTANTS, PHP_LANGUAGE_CONSTRUCTS, phpInternalKind, PHP_INTERNAL_PROVENANCE }
export type { PhpInternalKind }

// ============================================================================
// PHP BUILTINS — global functions filtered from call relationships, plus the reserved
// keywords, which are the other half of the same question: a callee spelled `isset` is the
// LANGUAGE, not a program.
//
// This was a hand-curated 218-name list until 2026-10-05. It is now derived: the whole
// internal surface is read from php-src's own declarations by
// `validation/m14/fixtures/php/internal-symbol-table.mts`, which PARSES php-src's
// `*.stub.php` files with `parseFile` and reads the reserved keywords from
// `Zend/zend_language_parser.y`'s token declarations. Measured: 2,389 functions and 92
// keywords/globals, and every one of the 218 hand-written names is inside the derived table
// (0 dropped), so this is a superset of the old behaviour and no edge that was filtered
// before is emitted now.
//
// WHY IT IS NOT A LOCAL CONSTANT. `script/m14/differential.ts` imports this export as DATA —
// `script/m60/php-oracle-independence.ts` classifies the import that way deliberately, with
// the reason: "a hand-copied list of builtin names drifts, and the drift would fabricate or
// hide call edges." Both sides must read ONE declaration, so the declaration lives in its own
// module and both read it. Provenance (php-src commit, file count, per-bucket counts) rides in
// `PHP_INTERNAL_PROVENANCE` so a consumer never has to trust this comment.
//
// Member calls (`$obj->persist()`) are NOT filtered: those are user code.
// ============================================================================
export const PHP_BUILTINS: ReadonlySet<string> = new Set([...PHP_INTERNAL_FUNCTIONS, ...PHP_LANGUAGE_CONSTRUCTS])

// Type-hint node kinds (parameter and return types).
const TYPE_NODES = new Set([
  "primitive_type", "named_type", "optional_type", "union_type",
  "intersection_type", "nullable_type", "type",
])

// ============================================================================
// PHP VALUE SCOPE — persistent scope frames for bare-`$var` reads (PHP2).
// PHP scoping: file statements see file bindings; function/method bodies see
// params+locals+`global` imports (never file locals); closures see params+
// `use` (never the enclosing frame); arrow functions chain the enclosing
// frame (implicit capture); named nested functions start fresh. Universals
// (superglobals, top-level functions, consts, defines, use-imports) are
// visible everywhere. Frames are persistent (child snapshots parent) so no
// exit bookkeeping is needed on the iterative walks.
// ============================================================================
type PhpValueScope = {
  bound: Set<string>
  parent: PhpValueScope | null
}

function phpScopeHas(scope: PhpValueScope | null, name: string): boolean {
  let cur: PhpValueScope | null = scope
  while (cur) {
    if (cur.bound.has(name)) return true
    cur = cur.parent
  }
  return false
}

// Superglobals: ambient authority, bound in every scope (bare names here,
// without the `$` — variableBareName strips it before lookup).
const PHP_SUPERGLOBALS: ReadonlySet<string> = new Set([
  "_GET", "_POST", "_SERVER", "_COOKIE", "_SESSION", "_FILES", "_ENV",
  "_REQUEST", "GLOBALS", "argv", "argc",
])

// Magic constants: `name` nodes, never values (`__DIR__` etc. — boolean/
// null literals are dedicated node types and never reach the read rules).
const PHP_MAGIC_CONSTANTS: ReadonlySet<string> = new Set([
  "__DIR__", "__FILE__", "__LINE__", "__FUNCTION__", "__CLASS__",
  "__METHOD__", "__NAMESPACE__", "__TRAIT__",
])
/**
 * R9 (#835) — the declared-type reference graph: a declaration that WRITES a type name
 * depends on the type it names.
 *
 * php was one of the lanes that emitted NOTHING for this class while ten siblings had it
 * (rust's R13 header calls it a family standard; measured 2026-09-22 by
 * script/m60/declared-type-refs-census.ts under M60's rule R9). The class was invisible
 * to every gate the lane had, because an absent capability emits no edge for a per-edge
 * oracle to adjudicate — see reviews/m60-csharp-declared-type-graph.md for the full
 * shape of that argument, and this function's header for php's own conventions.
 *
 * PHP's positions, from the tree dump (script/m14/tmp/php-dt-tree.ts), NOT from the
 * grammar's documentation:
 *
 *     property_declaration.type              `private Dep $f;`  (incl. static, readonly)
 *     const_declaration.type                 `const Dep X = 1;`  (PHP 8.3 typed class constant)
 *     method_declaration.return_type         `function m(): Dep`
 *     function_definition.return_type        a top-level `function m(): Dep`
 *     simple_parameter.type                  `function m(Dep $a)`
 *     variadic_parameter.type                `function m(Dep ...$rest)`
 *     property_promotion_parameter.type      `__construct(private Dep $f)`
 *
 * and the wrappers `optional_type` (`?Dep`), `union_type` (`Dep|Other`) and
 * `intersection_type` (`Dep&IShape`) descend to their members, because each member is a
 * dependency. `named_type` carries the name; its `qualified_name` form publishes its
 * LEAF (`\App\Lib\Dep` -> `Dep`), which is what every other php edge keys on.
 *
 * THREE RULES INHERITED FROM THIS LANE, not invented here:
 *
 *   source     a property's / constant's dependency belongs to the enclosing TYPE; a
 *              parameter's / return's to the enclosing CALLABLE — the same attribution
 *              the csharp round measured off java/kotlin/python and pinned. A promoted
 *              parameter is a PARAMETER (that is the position it is written in). A
 *              FILE-SCOPE typed constant has no enclosing type and is attributed to
 *              `global` — the same file-scope owner the read rules use when nothing
 *              encloses the position (the trait-use precedent, PHP-O1) — rather than
 *              dropped, because a written dependency is not less real for having no
 *              owner symbol.
 *   marker     `declared_type`, except a return type, which the family publishes as
 *              `return_type` (java/kotlin/python/typescript all do).
 *   relative   `self` / `static` resolve to the ENCLOSING CLASS and `parent` to its
 *              declared base — this lane's own probe-verified `new self()` rule, reused
 *              rather than re-derived. MEASURED, not assumed: the first prototype passed
 *              the attribution source instead and published `copy -> copy` for
 *              `function copy(): self`. An unresolvable `parent` emits NOTHING, exactly
 *              as the `new parent()` path does — a wrong edge is worse than no edge.
 *
 * SILENT: `primitive_type` (`int`, `string`, `void`, `mixed`, ...) — the grammar tags
 * them, so no name test is needed (the exclusion java gets from its primitive_type node).
 * That covers `const string S = "a"` as well as `private string $s`.
 *
 * BOUNDARIES, DISCLOSED: `@var` / `@return` docblock annotations (not syntax),
 * closure/arrow-function return types whose enclosing callable has no name in the file,
 * and `catch (Dep $e)` clause types. Each is a real position; each is unwritten rather
 * than silently approximated.
 *
 * TYPED CLASS CONSTANTS ARE NOT ON THAT LIST, and used to be. The M60 master review
 * found the disclosure honest but UNRULED and the position not a boundary at all: the
 * grammar carries the type as an ordinary `type` field on `const_declaration` (the
 * `const_declaration` case below is the evidence), and the spec claims
 * `const_declaration` is `handled_verified` with no decision naming typed class
 * constants either way. Ruling it out would have manufactured a gap to avoid two lines
 * of code, so it is HANDLED, attributed exactly like `private Dep $f`. The lesson worth
 * keeping is the shape, not the constant: a boundary written only in a source comment,
 * with no matching entry in the adjudication set, is not a recorded decision — it is an
 * unexamined claim wearing a disclosure's clothes.
 *
 * This is the production derivation. The differential harness uses its separate
 * derivePhpDeclaredTypeEdgesIndependent walker; callers reusing this helper
 * establish consistency, rather than independent verification.
 */
export interface PhpDeclaredTypeRef {
  source: string
  target: string
  /** The M59.A7 (#825) line: where the TARGET name is written. */
  line: number | null
  relationshipType: "declared_type" | "return_type"
  declaredOn: string
  typeStart: number
}

/** The relative types php resolves against the enclosing class (never real symbols). */
const PHP_RELATIVE_TYPES = new Set(["self", "static", "parent"])
const PHP_INTERNAL_CLASS_IDENTITIES = new Set([...PHP_INTERNAL_CLASSES].map(name => name.toLowerCase()))

/** Declarations a member's dependency is attributed to. */
const PHP_TYPE_DECLARATIONS = new Set([
  "class_declaration", "interface_declaration", "trait_declaration", "enum_declaration",
])

/** Callables a parameter's / return's dependency is attributed to. */
const PHP_CALLABLE_DECLARATIONS = new Set([
  "method_declaration", "function_definition", "anonymous_function", "arrow_function",
])

/** The text of a SINGLE named type, or undefined for a union/intersection/primitive. */
function namedPhpTypeText(node: Node | null | undefined): string | undefined {
  if (!node) return undefined
  if (node.type === "named_type") return node.text
  if (node.type === "optional_type") {
    const inner = node.namedChild(0)
    return inner?.type === "named_type" ? inner.text : undefined
  }
  return undefined
}

/** The leaf `name` node of a written type — the token that writes the published name. */
function phpDeclaredTypeLeafNode(n: Node | null | undefined): Node | null {
  if (!n) return null
  if (n.type === "name") return n
  const nm = n.childForFieldName("name")
  if (nm) return phpDeclaredTypeLeafNode(nm)
  // qualified_name(namespace_name(...), name): the trailing name is the leaf.
  for (let i = n.namedChildCount - 1; i >= 0; i--) {
    const c = phpDeclaredTypeLeafNode(n.namedChild(i))
    if (c) return c
  }
  return null
}

/**
 * R9 (#835): the declared-type reference graph of one parsed php file.
 *
 * `resolveParent` supplies the enclosing class's DECLARED base, or undefined when it is
 * not resolvable in this file. The analyzer supplies a type-site-specific parent
 * display captured in its lexical frame, so duplicate class leaves in different
 * namespaces cannot overwrite each other's parent references.
 */
export function phpDeclaredTypeRefs(
  root: Node,
  resolveParent?: (ownerType: string, typeNode?: Node) => string | undefined,
): PhpDeclaredTypeRef[] {
  const out: PhpDeclaredTypeRef[] = []
  const emitted = new Set<string>()

  const enclosing = (from: Node, kinds: Set<string>): string => {
    let cur: Node | null = from.parent
    while (cur) {
      if (kinds.has(cur.type)) {
        const nm = cur.childForFieldName("name")?.text
        if (nm) return nm
      }
      cur = cur.parent
    }
    return ""
  }

  /**
   * Every NAMED type written inside one declared type, in source order.
   *
   * `ownerType` is the enclosing CLASS — the resolution of a relative type, which is a
   * different thing from the attribution source (measured: conflating them published
   * `copy -> copy` for `function copy(): self`).
   */
  const leaves = (typeRoot: Node | null | undefined, ownerType: string): { node: Node; target: string; typeStart: number }[] => {
    const acc: { node: Node; target: string; typeStart: number }[] = []
    const walk = (n: Node | null | undefined): void => {
      if (!n) return
      if (n.type === "primitive_type") return
      if (n.type === "named_type") {
        const leaf = phpDeclaredTypeLeafNode(n)
        const text = String(leaf?.text ?? "").trim()
        if (!leaf || !text) return
        const relative = text.toLowerCase()
        if (PHP_RELATIVE_TYPES.has(relative)) {
          if (relative === "parent") {
            const base = ownerType ? resolveParent?.(ownerType, n) : undefined
            if (base) acc.push({ node: leaf, target: base, typeStart: n.startIndex })
            return
          }
          if (ownerType) acc.push({ node: leaf, target: ownerType, typeStart: n.startIndex })
          return
        }
        acc.push({ node: leaf, target: text, typeStart: n.startIndex })
        return
      }
      // Wrappers (optional_type / union_type / intersection_type) and any other
      // container: each member is a dependency of its own.
      for (let i = 0; i < n.namedChildCount; i++) walk(n.namedChild(i))
    }
    walk(typeRoot)
    return acc
  }

  const push = (
    source: string,
    typeRoot: Node | null | undefined,
    ownerType: string,
    relationshipType: "declared_type" | "return_type",
    declaredOn: string,
  ): void => {
    if (!source || !typeRoot) return
    for (const leaf of leaves(typeRoot, ownerType)) {
      const line = leaf.node.startPosition.row + 1
      const key = `${source}\u0000${leaf.target}\u0000${line}`
      if (emitted.has(key)) continue
      emitted.add(key)
      out.push({ source, target: leaf.target, line, relationshipType, declaredOn, typeStart: leaf.typeStart })
    }
  }

  const stack: Node[] = [root]
  while (stack.length > 0) {
    const n = stack.pop()!
    const ownerType = enclosing(n, PHP_TYPE_DECLARATIONS)
    switch (n.type) {
      case "property_declaration":
        push(ownerType, n.childForFieldName("type"), ownerType, "declared_type", "property_declaration")
        break
      // M60 php F4: TYPED CLASS CONSTANTS (PHP 8.3) — `const Dep X = 1;`.
      //
      // This position was previously listed under BOUNDARIES, DISCLOSED as a
      // deliberate non-handling. The master review found the disclosure honest but
      // UNRULED: the spec claims `const_declaration` is handled_verified and carries
      // no decision naming typed class constants, so the lane had a boundary that was
      // documented in code, absent from the adjudication set, and — on the grammar's
      // own evidence — not actually a boundary at all.
      //
      // The grammar carries the type as an ordinary child of the declaration
      // (probe-verified against the pinned wasm):
      //
      //     const_declaration
      //       const
      //       named_type        <- `const Dep X = 1;`   the DEPENDENCY
      //         name
      //       const_element
      //         name            <- `X`, the declaration's own name
      //
      // so the position is a sibling of the one `property_declaration` already
      // handles, in the same declaration_list, naming the same kind of thing. A
      // class that writes `const Dep X` depends on `Dep` exactly as it does when it
      // writes `private Dep $f;`, and the two are attributed the same way — a
      // member's dependency belongs to the enclosing TYPE. Ruling this out would
      // have been a NEW gap created to avoid writing two lines; the family standard
      // (R9) is that a declaration which WRITES a type name depends on the type it
      // names, and this declaration writes one.
      //
      // `primitive_type` (`const string S = "a"`) is SILENT for the same reason it is
      // silent on a property: the grammar tags it, and `int`/`string` are not
      // dependencies on a userland symbol. The shared `leaves` walk already skips
      // them, so this case adds no exclusion of its own.
      //
      // FILE-SCOPE CONSTANTS are the one judgement call. A top-level
      // `const Dep TOP = 1;` has no enclosing type, and a `references` edge needs a
      // source; it is attributed to `global`, the same file-scope owner the lane's
      // read rules use when neither a callable nor a class encloses the position
      // (the trait-use precedent, PHP-O1). The alternative — dropping file-scope
      // typed constants — would leave a real, written dependency invisible for the
      // sake of a source name, and `global` is a source the lane already publishes.
      case "const_declaration": {
        const owner = ownerType || "global"
        push(owner, n.childForFieldName("type"), ownerType, "declared_type", "const_declaration")
        break
      }
      case "method_declaration":
      case "function_definition":
        push(
          n.childForFieldName("name")?.text ?? ownerType,
          n.childForFieldName("return_type"),
          ownerType,
          "return_type",
          "return_type",
        )
        break
      case "simple_parameter":
      case "variadic_parameter":
      case "property_promotion_parameter":
        push(
          enclosing(n, PHP_CALLABLE_DECLARATIONS),
          n.childForFieldName("type"),
          ownerType,
          "declared_type",
          // A promoted parameter is written in a parameter list, so it is a parameter
          // position; the property it also declares is reported by its own node type.
          n.type === "property_promotion_parameter" ? "property_promotion_parameter" : "parameter",
        )
        break
    }
    for (let i = 0; i < n.namedChildCount; i++) {
      const c = n.namedChild(i)
      if (c) stack.push(c)
    }
  }
  return out
}

/**
 * PHP include/require path resolution — ONE rule, TWO consumers: the analyzer's
 * `emitInclude` and the differential oracle's truth both call this function, so
 * a change here moves both sides together instead of leaving one side to
 * disagree (the failure mode that turns a capability fix into an
 * "analyzer-only edge" finding).
 *
 * A path is emitted ONLY when it is statically known. The pre-R10 rule read the
 * raw text of any `binary_expression`, so a concatenation with a runtime part
 * published a reconstructed EXPRESSION as both the import module and a
 * `references` target:
 *
 *     include $this->baseDir . 'revision-info.php';   // phpmyadmin src/Git.php:97
 *     target = "$this->baseDir.'revision-info.php'"
 *
 * That spelling carries `$`, `->`, `.` and a quote — no php symbol can ever be
 * named that way, so the edge can never resolve — and because the oracle derived
 * its truth from the same rule, BOTH sides emitted it and no per-edge gate could
 * see it (R10's target-spelling census is what did). `__DIR__ . '/helpers.php'`
 * is unaffected: its operands are all static, so it keeps the exact shape the
 * lane has always published (the concatenation's text, whitespace-collapsed) —
 * this rule narrows WHICH concatenations are paths, not how a path is spelled.
 *
 * Shapes below are probe-verified against the pinned grammar (binary_expression:
 * two named operands with the concat operator as an anonymous child between
 * them; `"{$a}/x.php"` is an `encapsed_string` carrying a `variable_name`).
 */
export function phpStaticIncludePath(node: Node): string | undefined {
  for (let i = 0; i < node.namedChildCount; i++) {
    const child = node.namedChild(i)
    if (!child) continue
    if (!PHP_PATH_SHAPES.has(child.type)) continue
    return phpStaticPathValue(child)
  }
  return undefined
}

/** Static call spellings only; variable callables remain value reads, not named callees.
 * Namespace-relative, qualified and unqualified spellings publish display leaves;
 * processFunctionCall preserves their distinct canonical lookup candidates.
 */
export function phpStaticCallableName(fn: Node | null | undefined): string | undefined {
  if (!fn) return undefined
  if (fn.type !== "name" && fn.type !== "qualified_name" && fn.type !== "relative_name") return undefined
  return phpLeafNameText(fn.text) || undefined
}

/** The last namespace segment of a possibly-qualified php name. */
export function phpLeafNameText(name: string): string {
  const idx = name.lastIndexOf("\\")
  return idx >= 0 ? name.substring(idx + 1) : name
}

/**
 * Drop every leading namespace separator — R1 ("no regex") as a char scan.
 *
 * This was the php ANALYZER's only regular expression (`raw.replace(/^\\+/, "")`,
 * authored 2026-09-07 and carried here for 16 days while reviews/m60-oo-family-plan.md
 * §3.7-R1 claimed "the other OO lanes carry none" — a claim the R1 section's own
 * standard is supposed to keep true, and which a census of the analyzers refutes:
 * this lane and ruby each carried exactly one). Character-code 92 is `\\`, so the
 * rule is a prefix scan and needs no engine.
 */
/** The name of a `$variable` token without the sigil — a char test, not a pattern (R1). */
export function phpVariableBareText(raw: string | undefined): string | undefined {
  if (raw === undefined) return undefined
  return raw.charCodeAt(0) === 36 ? raw.substring(1) : raw
}

export function phpStripLeadingBackslashes(raw: string): string {
  let i = 0
  while (i < raw.length && raw.charCodeAt(i) === 92) i++
  return raw.substring(i)
}

/**
 * The ORDER this lane publishes its frameworks in (#934) — the marker table's own order,
 * application frameworks first and the test framework last.
 *
 * `R8`'s register states the family rule through the lane it was first fixed on: python's second
 * caught mutant is literally "the emitted order following import order instead of the marker
 * table"; swift's `SWIFT_FRAMEWORK_ORDER` and objc's `OBJC_FRAMEWORK_ORDER` are the same
 * instrument; csharp's `CS_FRAMEWORK_ORDER` is the rule python's header cites.
 *
 * php never had a table, so it published `[...detectedFrameworks]` — a Set's INSERTION order,
 * i.e. whichever marker fired first IN THE FILE. That is python's defect verbatim. The register
 * never named it for php because php's framework row already carried a different debt (the two
 * dead markers, #931), and a lane's row can only hold what someone measured. A file importing
 * Symfony before Illuminate reported Symfony as primary; with the table it reports Laravel, and
 * the pick stops depending on the statement layout of one file.
 */
const PHP_FRAMEWORK_ORDER: readonly string[] = [
  "Laravel",
  "Symfony",
  "WordPress",
  "Magento",
  "Drupal",
  "Doctrine",
  "PHPUnit",
]

/** The only `name` nodes whose VALUE is a path by definition. Used by `phpStaticPathValue` to decide
 *  whether a bare name may contribute to a concatenated path; every other constant is unknowable. */
const PHP_MAGIC_PATH_CONSTANTS: ReadonlySet<string> = new Set(["__DIR__", "__FILE__"])

const PHP_PATH_SHAPES: ReadonlySet<string> = new Set([
  "string",
  "encapsed_string",
  "binary_expression",
  "name",
  "qualified_name",
])

/** The static VALUE of a path-shaped node, or undefined when it is not static. */
function phpStaticPathValue(n: Node): string | undefined {
  switch (n.type) {
    case "string":
      return phpCleanStringText(n.text)
    case "encapsed_string":
      // Interpolation is dynamic: `include "{$a}/dyn.php"` has no fixed path.
      return phpHasInterpolation(n) ? undefined : phpCleanStringText(n.text)
    case "name":
    case "qualified_name":
      // `__DIR__`, `__FILE__` and a defined path constant are static by
      // definition; the lane has always published them as written.
      return n.text
    case "binary_expression": {
      const operands: Node[] = []
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) operands.push(c)
      }
      if (operands.length !== 2) return undefined
      const between = n.text.slice(operands[0].endIndex - n.startIndex, operands[1].startIndex - n.startIndex).trim()
      // Only `.` composes a path. Any other operator is not a concatenation.
      if (between !== ".") return undefined
      // --- A CONSTANT'S NAME IS NOT ITS VALUE, AND A COMPOSITION OF UNKNOWNS IS NOT A PATH --------
      //
      // `require_once ROOT_PATH . 'app/vendor_config.php'` (`phpmyadmin/app/constants.php:5`) was
      // published as `part_of -> "ROOT_PATHapp/vendor_config.php"`. That string names nothing in any
      // filesystem: it is a constant's SPELLING glued to a string literal. `phpStaticPathValue` returns
      // `n.text` for a `name`, which is right for the standalone case (the lane has always published
      // `__DIR__`/`__FILE__` as written) but WRONG as one term of a concatenation, where it must supply
      // a VALUE and the value of `ROOT_PATH` is not knowable from this file.
      //
      // The rule added here is narrow on purpose: in a `.` composition, a bare `name` operand must be a
      // MAGIC constant (`__DIR__`/`__FILE__`, whose value is a path by definition). Any other constant
      // makes the whole composition unknowable, so no edge is emitted rather than a fabricated one.
      // MEASURED on phpmyadmin: `ROOT_PATHapp/...`-shaped targets, 3 sampled in a 300-file window.
      const isMagicPathConstant = (n: Node): boolean => n.type === "name" && PHP_MAGIC_PATH_CONSTANTS.has(n.text)
      const operandValue = (n: Node): string | undefined => {
        if (n.type === "name" && !PHP_MAGIC_PATH_CONSTANTS.has(n.text)) return undefined
        return phpStaticPathValue(n)
      }
      const left = operandValue(operands[0])
      const right = operandValue(operands[1])
      if (left === undefined || right === undefined) return undefined
      // The path is the CONCATENATION OF THE OPERANDS' VALUES, not the source
      // text of the concatenation. The R10 census (script/m60/target-spelling-
      // census.ts) caught the difference on phpunit's autoloaders: returning
      // `n.text` published `__DIR__.'/src/DeprecatedClass.php'` as a `references`
      // target — the operator, the quotes and the magic constant's spelling, in
      // a string no symbol can be named and which both sides agreed on, so no
      // gate could see it. Both operands are static by the test above, so their
      // values compose exactly: `__DIR__` + `/src/DeprecatedClass.php`. The
      // decision (is this path static?) was always right; only the rendering was
      // wrong, which is why this narrows a fabrication without dropping a single
      // include edge.
      return left + right
    }
    default:
      return undefined
  }
}

function phpHasInterpolation(n: Node): boolean {
  if (n.type === "variable_name" || n.type === "dynamic_variable_name") return true
  for (let i = 0; i < n.namedChildCount; i++) {
    const c = n.namedChild(i)
    if (c && phpHasInterpolation(c)) return true
  }
  return false
}

function phpCleanStringText(text: string): string {
  if (text.length >= 2) {
    const first = text.charCodeAt(0)
    const last = text.charCodeAt(text.length - 1)
    if ((first === 34 && last === 34) || (first === 39 && last === 39)) return text.substring(1, text.length - 1)
  }
  return text
}

export class RealPhpAnalyzer implements ASTEngine.LanguageAnalyzer {
  // class name -> declared base class (leaf name), populated as class
  // declarations are encountered; consumed by processObjectCreation to
  // resolve `new parent()` to the superclass.
  private baseByClass = new Map<string, string>()
  private baseIdentityByClass = new Map<string, string>()
  private activeNamespace: string | undefined
  private activeClassAliases: ReadonlyMap<string, string> = new Map()
  private activeFunctionAliases: ReadonlyMap<string, string> = new Map()
  private activeReceiverTypes: ReadonlyMap<string, PhpReceiverType> = new Map()
  private declaredTypeIdentities = new Map<number, Record<string, unknown>>()
  private declaredParentDisplays = new Map<number, string>()
  /** Class -> declared property type (leaf text), for `$this->prop->m()` receivers. */
  private propertyTypesByClass = new Map<string, Map<string, string>>()
  /** composer.json autoload prefixes per project root (`null` = no readable composer.json). */
  private autoloadRootsByRoot = new Map<string, readonly string[] | null>()
  /** The project this file belongs to, for `use`-clause externality (see `phpUseIsExternal`). */
  private activeProjectRoot: string | null = null

  analyze(
    rootNode: Node,
    content: string,
    filePath: string,
    context?: ASTEngine.AnalyzeContext,
  ): ASTEngine.ParseResult {
    const symbols: ASTEngine.UniversalSymbol[] = []
    const relationships: ASTEngine.UniversalRelationship[] = []
    /** The project this file belongs to, when the caller said — the scope an include path is
     *  resolved and claimed against, and the only thing that makes a file claim computable. */
    const projectRoot = typeof context?.projectRoot === "string" && context.projectRoot.length > 0 ? context.projectRoot : null
    // The `use`-clause externality question is asked per clause and belongs to the same project
    // every other project-relative fact here does. Cached on the instance so `emitUseClause` (a
    // deep walk call) does not have to thread a parameter through five call sites for one fact.
    this.activeProjectRoot = projectRoot
    // Per-file resolution state: `new parent()` maps to the base declared in
    // THIS file. Cross-file inheritance is not resolved (honest no-edge).
    this.baseByClass = new Map()
    this.baseIdentityByClass = new Map()
    this.activeNamespace = undefined
    this.activeClassAliases = new Map()
    this.activeFunctionAliases = new Map()
    this.activeReceiverTypes = new Map()
    this.declaredTypeIdentities = new Map()
    this.declaredParentDisplays = new Map()
    this.propertyTypesByClass = new Map()
    const imports: ASTEngine.ImportInfo[] = []
    const exports: ASTEngine.ExportInfo[] = []
    const errors: ASTEngine.ParseError[] = []
    const detectedFrameworks = new Set<string>()
    const patterns = new Set<string>()

    if (!rootNode) {
      return this.result(symbols, relationships, imports, exports, errors, content, rootNode, detectedFrameworks, patterns)
    }

    // --- Error collection ---
    if (rootNode.hasError) {
      const errStack: Node[] = [rootNode]
      while (errStack.length > 0) {
        const n = errStack.pop()!
        if (n.type === "ERROR" || n.isMissing) {
          errors.push({
            message: `Syntax ${n.type} detected.`,
            range: this.nodeToRange(n),
            severity: "warning",
          })
        }
        for (let i = n.namedChildCount - 1; i >= 0; i--) {
          const child = n.namedChild(i)
          if (child) errStack.push(child)
        }
      }
    }

    // ========================================================================
    // EXTRACTIVE WALK — iterative stack, single pass
    // ========================================================================
    type Frame = {
      node: Node
      owner: string | undefined
      ownerKind: ASTEngine.SymbolKind | undefined
      ns: string | undefined
      inFunction: string | undefined
      scope: PhpValueScope
      /** Set by the RECOVERY-ESCAPE (see `pushRecoveredBodyDeclarations`): this callable was
       *  recovered from a body the parser could not close, so its owner is the class (or the
       *  namespace) rather than the method it was nested inside. */
      recoveredFromBody?: boolean
    }
    // PHP2 file scope: prescanned top-level bindings (uniform — valid code
    // declares before use; hoisted functions resolve regardless of order).
    // Function/method/closure bodies do NOT inherit file locals (PHP
    // scoping); they consult funcValues/constValues/superglobals separately
    // (see read rules).
    const fileScope: PhpValueScope = { bound: new Set<string>(), parent: null }
    // Universals: visible in EVERY scope. funcValues (top-level function
    // names + use-function imports — PHP functions hoist) and constValues
    // (file consts + define() + use-const imports). Superglobals
    // (PHP_SUPERGLOBALS) are ambient in every frame lookup. File VARIABLES
    // live only in fileScope (functions never inherit them).
    const funcValues = new Set<string>()
    const constValues = new Set<string>()
    this.collectPhpFileScope(rootNode, fileScope.bound, funcValues, constValues)
    this.collectPropertyTypes(rootNode)
    const classAliases = new Map<string, string>()
    const functionAliases = new Map<string, string>()
    const stack: Frame[] = [{ node: rootNode, owner: undefined, ownerKind: undefined, ns: undefined, inFunction: undefined, scope: fileScope }]

    while (stack.length > 0) {
      const { node, owner, ownerKind, ns, inFunction, scope, recoveredFromBody } = stack.pop()!
      // Body walks are synchronous within this frame. Keep the lexical class
      // import environment available to receiver extraction as well as heritage.
      this.activeNamespace = ns
      this.activeClassAliases = classAliases
      this.activeFunctionAliases = functionAliases
      this.activeReceiverTypes = new Map()
      const type = node.type
      if (type === "named_type") this.recordDeclaredType(node, owner)

      // ── PHP ATTRIBUTES ARE `decorates` (PHP-R3, 2026-12-04) ────────────────────────────────
      // `#[Foo]` on a declaration IS a decorator application: PHP ≥ 8.0 reads the attribute class
      // by reflection and applies it to the annotated declaration, which is the same construct
      // python's `@decorator` and javascript's `@Decorator` are, and the fleet's `decorates`
      // contract is written for exactly it ("source = the decorated declaration, target = the
      // decorator's name"). MEASURED BEFORE THIS LINE: 6,507 attributes over 1,799 files were
      // PARSED and published ZERO `decorates` edges — the lane's ruling called that "ontological,
      // passive metadata", but the fleet's own vocabulary decision (src/ast/types.ts:75-88, the
      // owner's 2026-10-18 ruling) admitted `decorates` precisely because the ten could not spell
      // the construct, and python/javascript both emit it. A parsed construct with no edge is the
      // clause-6 defect ("expressible but not produced"), not a language boundary.
      //
      // THE DIRECTION IS THE EMITTED ONE, not the comment this lane used to carry: source = the
      // DECORATED declaration, target = the ATTRIBUTE name. The decorator is what is applied TO
      // the declaration, and `types.ts` corrects the outlier comment to say so.
      //
      // THE OWNER IS THE NEAREST ENCLOSING DECLARATION, which is what the attribute annotates:
      // a method's attribute decorates the METHOD, not its class. `owner` here is exactly that
      // (the extractive walk sets it while descending), and a file-scope attribute falls back to
      // the namespace, then to `global`, so no row is dropped for want of a symbol name.
      if (type === "attribute_group") {
        // ★ NO `continue` — the attribute's ARGUMENTS are real reads. `#[Foo(RUN_NAME)]` is a
        //   `uses` edge on this declaration (pinned by php/bare-value-reads), and skipping the
        //   subtree to publish the decorator dropped two fixture rows. The branch publishes the
        //   `decorates` edge and lets the ordinary traversal descend, so the argument's reads are
        //   attributed exactly as they were before this kind existed.
        this.emitAttributeDecorations(node, relationships, owner, ns, inFunction)
      }

      if (type === "namespace_definition") {
        classAliases.clear()
        functionAliases.clear()
        const nameNode = this.findChildByType(node, "namespace_name")
        const nsName = nameNode?.text
        if (nsName) {
          symbols.push({
            name: nsName,
            kind: ASTEngine.SymbolKind.Namespace,
            range: this.nodeToRange(node),
            visibility: "public",
            metadata: { phpSpecific: true },
          })
          patterns.add("Namespaces")
          this.detectFramework(nsName, detectedFrameworks)
        }
        // Namespace applies to subsequent top-level declarations.
        for (let i = node.namedChildCount - 1; i >= 0; i--) {
          const child = node.namedChild(i)
          if (child) stack.push({ node: child, owner: undefined, ownerKind: undefined, ns: nsName, inFunction: undefined, scope })
        }
        continue
      }

      if (type === "class_declaration") {
        const nameNode = this.findChildByType(node, "name")
        const className = nameNode ? nameNode.text : `anonymous_class_${node.startIndex}`
        const baseClause = this.findChildByType(node, "base_clause")
        // The public target retains the display spelling. Canonical identity
        // below determines self-inheritance; equal leaves are insufficient.
        // The node that NAMES the extends edge: the first base-clause child (#929).
        const baseNode = baseClause?.namedChild(0) ?? null
        const rawBase = baseNode?.text
        const baseIdentity = rawBase ? this.resolveClassIdentity(rawBase, ns, classAliases) : undefined
        if (baseIdentity) this.baseIdentityByClass.set([ns, className].filter(Boolean).join("\\").toLowerCase(), baseIdentity)
        const baseName = baseClause ? this.heritageTarget(rawBase ?? "", className) : undefined
        // Display leaves can coincide across namespaces. Reject only a base
        // whose canonical PHP identity is this declaration itself; for example,
        // App\\Exception extending \\Exception is real inheritance.
        const baseUnresolvable = !!baseIdentity && baseIdentity === [ns, className].filter(Boolean).join("\\").toLowerCase()
        const interfaces: string[] = []
        const ifaceClause = this.findChildByType(node, "class_interface_clause")
        if (ifaceClause) {
          for (let i = 0; i < ifaceClause.namedChildCount; i++) {
            const iface = ifaceClause.namedChild(i)
            if (!iface) continue
            const ifaceName = this.heritageTarget(iface.text, className)
            // PHPD43: a clause that resolves to the class's OWN name is not an interface it implements,
            // in EITHER spelling. See `baseUnresolvable` above for why the bare route is included and
            // why the separable same-leaf case survives.
            if (this.resolveClassIdentity(iface.text, ns, classAliases) === [ns, className].filter(Boolean).join("\\").toLowerCase()) continue
            interfaces.push(ifaceName)
            relationships.push({
              source: className,
              target: ifaceName,
              type: ASTEngine.RelationshipType.Implements,
              confidence: 1.0,
              line_number: this.nodeLine(iface),
              metadata: { phpSpecific: true, ...this.classReference(iface.text, owner) },
            })
          }
        }

        const modifiers = this.extractModifiers(node)
        // M60 php round — THE PROJECT-WIDE HIERARCHY, PUBLISHED ON THE SYMBOL.
        //
        // php published heritage as EDGES and never on the symbol, and the store seam that
        // persists a hierarchy reads `metadata.superTypes` (parallel-indexer.ts:3590 ->
        // `brain_symbol.super_types`). So that column was NULL on every php row and
        // `retargetCrossFileOverrides` — which opens `if (supertypes.size === 0) return out` —
        // had nothing to walk: php's inheritance was, to a store consumer, ABSENT rather than
        // thin. That is the blocker behind the ambiguity census's one SOUND lever
        // (`owner+inherited`, 24,223 endpoints): no implementation of it can resolve a member
        // through a class's ancestors while the store cannot say what those ancestors ARE.
        //
        // The list MIRRORS the heritage edges this declaration emits — same spellings, same
        // omissions — so it is assembled from `baseUnresolvable`/`baseName`/`interfaces` rather
        // than re-read from the node. Both halves matter and both are already decided above:
        //   * a base `heritageTarget` could not separate from the class's own name emits NO
        //     extends edge, so it must not appear here either — a self-loop is always fabrication,
        //     and writing one into the column that exists to be WALKED is worse than omitting it;
        //   * a same-leaf QUALIFIED base keeps its qualification on the edge, so the payload
        //     carries the same string: a consumer holding this column cannot re-leaf it.
        //
        // OMITTED when the list is empty rather than published as `[]`. The store's own test is
        // `Array.isArray(...) && length > 0`, so the two are one fact downstream; omitting it is
        // therefore a spelling choice, and the fixture pins it so the spelling cannot drift
        // without a decision.
        //
        // What this unblocks is the WALK, not its soundness: the existing consumer keys its map
        // on the symbol's bare `name`, so two classes called `Child` in different namespaces still
        // merge their parents — the leaf collision the `overrides` oracle bounded itself around.
        // Fixing THAT is a consumer decision and is not claimed here.
        //
        // TRAITS ARE ABSENT, deliberately. `use SomeTrait` is not a heritage clause: this column
        // is walked as a nearest-declaring-ANCESTOR chain, and a trait is a flattened mixin rather
        // than an ancestor, so admitting it would change what "nearest" means for every class that
        // mixes one in. A declared boundary, not an oversight.
        const superTypes = [...(baseUnresolvable || !baseName ? [] : [baseName]), ...interfaces]
        symbols.push({
          name: className,
          kind: ASTEngine.SymbolKind.Class,
          range: this.nodeToRange(node),
          visibility: "public",
          isAbstract: modifiers.includes("abstract"),
          isStatic: modifiers.includes("static"),
          // M60 NAMESPACE CONTAINMENT. A top-level class belongs to its
          // namespace, and PHP's own resolution says so: an unqualified name is
          // looked up in the current namespace FIRST, which is only true because
          // the namespace scopes it. So this is a parse fact, not a guess, and
          // it is emitted at the same 1.0 / structural the member-level
          // containment edge already uses (the `contains` edges are generated
          // from `ownerName` at line ~1158, so setting the owner here is what
          // creates the edge — there is no second code path to keep in step).
          //
          // The convention is the project's, not php's own invention: the csharp
          // analyzer sets `ownerName`/`ownerKind: Namespace` for a top-level type
          // (verified on `namespace App.Services { interface IRunner; class Runner; }`
          // -> `contains App.Services -> IRunner`, `contains App.Services -> Runner`)
          // and the typescript analyzer does the same through
          // `ScopeKind.Namespace`. php emitted 4,442 `namespace` symbols and
          // joined NONE of them to anything, so before this the lane's 4th-largest
          // label carried the member level and stopped there.
          //
          // Gated on `!owner` so a declaration nested in another declaration is
          // never re-parented: PHP has no nested named classes, so this is
          // belt-and-braces against a future frame that sets `owner`.
          ownerName: owner ?? ns,
          ownerKind: owner ? ownerKind : (ns ? ASTEngine.SymbolKind.Namespace : ownerKind),
          metadata: {
            phpSpecific: true,
            fqn: ns ? `${ns}\\${className}` : className,
            namespace: ns,
            baseClass: baseUnresolvable ? undefined : baseName,
            baseIdentity,
            phpTraits: phpTraitComposition(node, raw => this.resolveClassIdentity(raw, ns, classAliases)),
            superTypeIdentities: this.classHeritageIdentities(node, className, ns, classAliases),
            interfaces,
            // The hierarchy the store persists — see `superTypes` above for the mirror rule, the
            // self-loop omission and the trait boundary.
            ...(superTypes.length ? { superTypes } : {}),
            isFinal: modifiers.includes("final"),
            isAnonymous: false,
          },
        })

        if (baseName && !baseUnresolvable) {
          relationships.push({
            source: className,
            target: baseName,
            type: ASTEngine.RelationshipType.Extends,
            confidence: 1.0,
            line_number: this.nodeLine(baseNode),
            metadata: { phpSpecific: true, phpTypeReference: true, targetIdentity: baseIdentity },
          })
          // For `new parent()` resolution: map class -> declared base class
          // (leaf name). Registered at declaration time so any `new parent`
          // inside this class's methods (walked later from the same stack)
          // resolves to the base, not to the class itself.
          this.baseByClass.set(className, baseName)
        }
        if (className.endsWith("Controller")) patterns.add("MVC Architecture (Controllers)")
        if (className.endsWith("Service")) patterns.add("Service Layer Pattern")
        this.detectFramework(ns ?? "", detectedFrameworks)
        // #931 — PHPUnit's GLOBAL-namespace base.
        //
        // The table's PHPUnit marker has two spellings — an import of
        // `PHPUnit\Framework` and the bare name `TestCase` — but `detectFramework`
        // was only ever handed a NAMESPACE, and a class in the global namespace
        // has no namespace at all, so `class MyTest extends TestCase` (the shape a
        // PHPUnit project writes when it does not import the framework) could
        // never fire. MEASURED at HEAD: the probe's `phpunit-global-base` case
        // detected [] while claiming `PHPUnit`, alongside `laravel-app-root-only`.
        //
        // The base CLAUSE is the node that names this relationship, and it is
        // already resolved two lines up, so the marker's own two spellings are
        // tested against the name the source actually writes. Deliberately only
        // this marker: the table's substring entries (`WordPress`, `wp_`) would
        // fire on a class merely NAMED after a framework if base names were fed
        // through the whole table, and that is a different, unevidenced claim.
        if (rawBase === "TestCase" || (rawBase?.includes("PHPUnit\\") ?? false)) {
          detectedFrameworks.add("PHPUnit")
        }

        const body = this.findChildByType(node, "declaration_list")
        if (body) {
          this.pushMembers(body, stack, className, ASTEngine.SymbolKind.Class, ns, scope)
        }
        this.pushNonBodyChildren(node, stack, undefined, undefined, ns, scope)
        continue
      }

      if (type === "interface_declaration") {
        const nameNode = this.findChildByType(node, "name")
        if (!nameNode) continue
        const ifaceName = nameNode.text
        // Pinned grammar: interface inheritance is a base_clause ("extends
        // BaseRepo, AnotherInterface") — probe-verified 2026-08-30.
        // 'interface_base_clause' was a dead literal from an older grammar.
        const baseClause = this.findChildByType(node, "base_clause")
        const extended: string[] = []
        if (baseClause) {
          for (let i = 0; i < baseClause.namedChildCount; i++) {
            const parent = baseClause.namedChild(i)
            if (!parent) continue
            // Preserve a qualified display target when the leaf repeats.
            // Canonical namespace identity below decides whether it is self.
            const parentName = this.heritageTarget(parent.text, ifaceName)
            // A global Foo and a namespaced Foo are different declarations.
            if (this.resolveClassIdentity(parent.text, ns, classAliases) === [ns, ifaceName].filter(Boolean).join("\\").toLowerCase()) continue
            extended.push(parentName)
            relationships.push({
              source: ifaceName,
              target: parentName,
              type: ASTEngine.RelationshipType.Extends,
              confidence: 1.0,
              line_number: this.nodeLine(parent),
              metadata: { phpSpecific: true, ...this.classReference(parent.text, owner) },
            })
          }
        }
        symbols.push({
          name: ifaceName,
          kind: ASTEngine.SymbolKind.Interface,
          range: this.nodeToRange(node),
          visibility: "public",
          // M60 NAMESPACE CONTAINMENT — see the class_declaration branch for
          // the derivation and the csharp/typescript precedent.
          ownerName: owner ?? ns,
          ownerKind: owner ? ownerKind : (ns ? ASTEngine.SymbolKind.Namespace : ownerKind),
          // An interface's parents are `extends` edges, so they are its heritage too — same
          // mirror rule as the class branch (see `superTypes` there): the list is the one the
          // edges above were emitted from, unresolvable same-leaf parents already skipped, and
          // the key is omitted rather than published empty so the store sees "no supertypes".
          metadata: {
            phpSpecific: true,
            fqn: ns ? `${ns}\\${ifaceName}` : ifaceName,
            namespace: ns,
            extendedInterfaces: extended,
            superTypeIdentities: this.classHeritageIdentities(node, ifaceName, ns, classAliases),
            ...(extended.length ? { superTypes: extended } : {}),
          },
        })
        const body = this.findChildByType(node, "declaration_list")
        if (body) this.pushMembers(body, stack, ifaceName, ASTEngine.SymbolKind.Interface, ns, scope)
        this.pushNonBodyChildren(node, stack, undefined, undefined, ns, scope)
        continue
      }

      if (type === "trait_declaration") {
        const nameNode = this.findChildByType(node, "name")
        if (!nameNode) continue
        const traitName = nameNode.text
        symbols.push({
          name: traitName,
          kind: ASTEngine.SymbolKind.Trait,
          range: this.nodeToRange(node),
          visibility: "public",
          // M60 NAMESPACE CONTAINMENT — see the class_declaration branch.
          ownerName: owner ?? ns,
          ownerKind: owner ? ownerKind : (ns ? ASTEngine.SymbolKind.Namespace : ownerKind),
          metadata: { phpSpecific: true, isTrait: true, fqn: ns ? `${ns}\\${traitName}` : traitName, namespace: ns,
            phpTraits: phpTraitComposition(node, raw => this.resolveClassIdentity(raw, ns, classAliases)) },
        })
        const body = this.findChildByType(node, "declaration_list")
        if (body) this.pushMembers(body, stack, traitName, ASTEngine.SymbolKind.Trait, ns, scope)
        this.pushNonBodyChildren(node, stack, undefined, undefined, ns, scope)
        continue
      }

      if (type === "enum_declaration") {
        const nameNode = this.findChildByType(node, "name")
        if (!nameNode) continue
        const enumName = nameNode.text
        // M37.13: PHP 8.1 enums implement interfaces via the SAME
        // class_interface_clause shape classes use (`enum Status implements
        // Labeled`). Probe-verified: enum_declaration carries the clause; the
        // pre-M37.13 code never read it, silently dropping enum implements.
        const ifaceClause = this.findChildByType(node, "class_interface_clause")
        // One derivation, two consumers: the implements EDGES below and the heritage payload on
        // the symbol. The metadata used to recompute `heritageTarget` for every child a second
        // time, which is exactly how a payload and its edges drift apart.
        const implementedInterfaces: string[] = []
        if (ifaceClause) {
          for (let i = 0; i < ifaceClause.namedChildCount; i++) {
            const iface = ifaceClause.namedChild(i)
            if (!iface) continue
            const ifaceName = this.heritageTarget(iface.text, enumName)
            // PHPD43 (final review): the guard the class and interface branches have had since PHPD10
            // and this branch NEVER did. `enum Foo implements \\Foo` published `implements Foo -> Foo`
            // and mirrored the same string into `metadata.superTypes` — a self-loop written into the
            // column that exists to be WALKED. The asymmetry survived every gate in the lane because
            // the differential's oracle already skips this shape for enums (`heritageOrSkip(c.text,
            // enumCls)`), so the two sides disagreed only on an input the pinned 60-file draws happen
            // never to contain. `validation/m14/fixtures/php/enum-self-heritage.php` is that input.
            if (this.resolveClassIdentity(iface.text, ns, classAliases) === [ns, enumName].filter(Boolean).join("\\").toLowerCase()) continue
            implementedInterfaces.push(ifaceName)
            relationships.push({
              source: enumName,
              target: ifaceName,
              type: ASTEngine.RelationshipType.Implements,
              confidence: 1.0,
              line_number: this.nodeLine(iface),
              metadata: { phpSpecific: true, isEnumImplements: true, ...this.classReference(iface.text, owner) },
            })
          }
        }
        symbols.push({
          name: enumName,
          kind: ASTEngine.SymbolKind.Enum,
          range: this.nodeToRange(node),
          visibility: "public",
          // M60 NAMESPACE CONTAINMENT — see the class_declaration branch.
          ownerName: owner ?? ns,
          ownerKind: owner ? ownerKind : (ns ? ASTEngine.SymbolKind.Namespace : ownerKind),
          // Preserve display spellings and canonical parent identities separately.
          metadata: {
            phpSpecific: true,
            fqn: ns ? `${ns}\\${enumName}` : enumName,
            namespace: ns,
            implementedInterfaces,
            phpTraits: phpTraitComposition(node, raw => this.resolveClassIdentity(raw, ns, classAliases)),
            superTypeIdentities: this.classHeritageIdentities(node, enumName, ns, classAliases),
            ...(implementedInterfaces.length ? { superTypes: implementedInterfaces } : {}),
          },
        })
        const list = this.findChildByType(node, "enum_declaration_list")
        if (list) {
          for (let i = 0; i < list.namedChildCount; i++) {
            const child = list.namedChild(i)
            if (child) stack.push({ node: child, owner: enumName, ownerKind: ASTEngine.SymbolKind.Enum, ns, inFunction: undefined, scope })
          }
        }
        this.pushNonBodyChildren(node, stack, undefined, undefined, ns, scope)
        continue
      }

      if (type === "enum_case") {
        const nameNode = this.findChildByType(node, "name")
        if (nameNode && owner) {
          symbols.push({
            name: nameNode.text,
            kind: ASTEngine.SymbolKind.EnumMember,
            range: this.nodeToRange(node),
            ownerName: owner,
            ownerKind,
            visibility: "public",
            metadata: { phpSpecific: true },
          })
        }
      }

      if (type === "function_definition") {
        const nameNode = node.childForFieldName("name")
        if (!nameNode) continue
        const fnName = nameNode.text
        const parameters = this.extractParameters(node)
        const returnType = this.extractReturnType(node)
        // RECOVERY-ESCAPE, half 2 of 2 (half 1 is the skip in `walkBody`, and the measurements
        // are in `pushRecoveredBodyDeclarations`). A `function_definition` the escape recovered
        // from a CLASS member's damaged body is written where a class member is written — the
        // source spells it in the class body between members — so it publishes as a METHOD of
        // that class rather than as a global function. Publishing it as a function would
        // describe the damaged tree; php/error-recovery's contract ('the declarations AROUND it
        // still publish, INCLUDING THE ONES AFTER IT') describes the SOURCE. The kind is the
        // whole of the difference: ownership (`ownerName`) and the containment edge that follows
        // are the same either way, which is why the alternative reading is pinned by the
        // fixture's `forbidSymbols` rows rather than left to this comment.
        const escapedMember = recoveredFromBody === true && this.isClassLikeOwnerKind(ownerKind)
        symbols.push({
          name: fnName,
          kind: escapedMember ? ASTEngine.SymbolKind.Method : ASTEngine.SymbolKind.Function,
          range: this.nodeToRange(node),
          visibility: "public",
          parameters,
          returnType,
          // Per-symbol cyclomatic complexity (managed-OO family contract).
          complexity: this.calculateNodeComplexity(node),
          // M60 NAMESPACE CONTAINMENT — see the class_declaration branch. A
          // namespaced function is the case PHP's resolution leans on hardest:
          // `use function`/`call_user_func` reach a top-level function through
          // its namespace, and without this edge the namespace symbol carries
          // nothing at all.
          ownerName: owner ?? ns,
          ownerKind: owner ? ownerKind : (ns ? ASTEngine.SymbolKind.Namespace : ownerKind),
          metadata: escapedMember
            ? { phpSpecific: true, namespace: ns, isMethod: true, isMagicMethod: fnName.startsWith("__"), recoveredFromBody: true }
            : { phpSpecific: true, fqn: ns ? `${ns}\\${fnName}` : fnName, namespace: ns },
        })
        const body = node.childForFieldName("body")
        if (body) this.walkBody(body, symbols, relationships, imports, owner, ns, fnName, detectedFrameworks, patterns, { file: fileScope, funcValues, constValues })
        this.walkCallableHeader(node, symbols, relationships, imports, owner, ns, fnName, detectedFrameworks, patterns, { file: fileScope, funcValues, constValues })
        if (body) this.pushRecoveredBodyDeclarations(body, stack, owner, ownerKind, ns, scope)
        this.pushNonBodyChildren(node, stack, owner, ownerKind, ns, scope, true)
        continue
      }

      if (type === "method_declaration") {
        const nameNode = node.childForFieldName("name")
        if (!nameNode) continue
        const methodName = nameNode.text
        // M37.13 (dual-lens php): anonymous-class methods are reached only
        // through `new class { ... }` (owner undefined — a class body member
        // always carries its owner via pushMembers). The class has no nameable
        // symbol, so no method symbol / promoted-property is fabricated; the
        // body is still walked so calls/creations are not lost (mirrors
        // walkBody's treatment of anon classes nested inside named methods).
        if (!owner) {
          const body = node.childForFieldName("body")
          if (body) this.walkBody(body, symbols, relationships, imports, owner, ns, undefined, detectedFrameworks, patterns, { file: fileScope, funcValues, constValues })
          this.walkCallableHeader(node, symbols, relationships, imports, owner, ns, undefined, detectedFrameworks, patterns, { file: fileScope, funcValues, constValues })
          this.pushNonBodyChildren(node, stack, owner, ownerKind, ns, scope, true)
          continue
        }
        const modifiers = this.extractModifiers(node)
        let visibility = "public"
        if (modifiers.includes("private")) visibility = "private"
        else if (modifiers.includes("protected")) visibility = "protected"
        const parameters = this.extractParameters(node)
        const returnType = this.extractReturnType(node)
        symbols.push({
          name: methodName,
          kind: ASTEngine.SymbolKind.Method,
          range: this.nodeToRange(node),
          ownerName: owner,
          ownerKind: owner ? ownerKind : undefined,
          visibility,
          isStatic: modifiers.includes("static"),
          isAbstract: modifiers.includes("abstract"),
          parameters,
          returnType,
          // Per-symbol cyclomatic complexity (managed-OO family contract —
          // csharp/dart/swift/objc #264–#267). Same node set as the file-level
          // counter, scoped to this method's subtree; base 1.
          complexity: this.calculateNodeComplexity(node),
          metadata: {
            phpSpecific: true,
            isMethod: true,
            phpSignatureShape: phpSignatureShape(node, raw => {
              // Trait self/parent types depend on the consuming class, not the trait declaration.
              if (ownerKind === ASTEngine.SymbolKind.Trait && ["self", "parent"].includes(raw.toLowerCase())) return `@trait:${raw.toLowerCase()}`
              const identity = this.classReference(raw, owner).targetIdentity
              return typeof identity === "string" ? identity : undefined
            }),
            namespace: ns,
            isMagicMethod: methodName.startsWith("__"),
            isFinal: modifiers.includes("final"),
          },
        })
        // Property promotion: constructor params with a visibility modifier are
        // also declared properties of the class.
        this.extractPromotedProperties(node, owner, ownerKind, symbols)
        if (methodName.startsWith("__")) patterns.add("Magic Methods")
        const body = node.childForFieldName("body")
        if (body) this.walkBody(body, symbols, relationships, imports, owner, ns, methodName, detectedFrameworks, patterns, { file: fileScope, funcValues, constValues })
        this.walkCallableHeader(node, symbols, relationships, imports, owner, ns, methodName, detectedFrameworks, patterns, { file: fileScope, funcValues, constValues })
        // RECOVERY-ESCAPE — the members the parser could not close this body over. See
        // `pushRecoveredBodyDeclarations`.
        if (body) this.pushRecoveredBodyDeclarations(body, stack, owner, ownerKind, ns, scope)
        this.pushNonBodyChildren(node, stack, owner, ownerKind, ns, scope, true)
        continue
      }

      if (type === "property_declaration") {
        const modifiers = this.extractModifiers(node)
        let visibility = "public"
        if (modifiers.includes("private")) visibility = "private"
        else if (modifiers.includes("protected")) visibility = "protected"
        const propertyType = this.findTypeChild(node)?.text
        for (let i = 0; i < node.namedChildCount; i++) {
          const child = node.namedChild(i)
          if (!child || child.type !== "property_element") continue
          const varNode = this.findChildByType(child, "variable_name")
          if (!varNode) continue
          symbols.push({
            name: this.variableBareName(varNode),
            kind: ASTEngine.SymbolKind.Property,
            range: this.nodeToRange(varNode),
            ownerName: owner,
            ownerKind: owner ? ownerKind : undefined,
            visibility,
            isStatic: modifiers.includes("static"),
            returnType: propertyType,
            metadata: { phpSpecific: true },
          })
        }
      }

      if (type === "const_declaration") {
        const modifiers = this.extractModifiers(node)
        let visibility = "public"
        if (modifiers.includes("private")) visibility = "private"
        else if (modifiers.includes("protected")) visibility = "protected"
        for (let i = 0; i < node.namedChildCount; i++) {
          const child = node.namedChild(i)
          if (!child || child.type !== "const_element") continue
          const nameNode = this.findChildByType(child, "name")
          if (!nameNode) continue
          symbols.push({
            name: nameNode.text,
            kind: ASTEngine.SymbolKind.Constant,
            range: this.nodeToRange(nameNode),
            // M60 NAMESPACE CONTAINMENT — see the class_declaration branch. A
            // top-level `const` lives in the namespace in force exactly as a
            // top-level class does; it was the one top-level declaration kind
            // still left unowned after the class/interface/trait/enum/function
            // branches were converted.
            ownerName: owner ?? ns,
            ownerKind: owner ? ownerKind : (ns ? ASTEngine.SymbolKind.Namespace : undefined),
            visibility: owner ? visibility : "public",
            metadata: { phpSpecific: true, isConstant: true, fqn: !owner && ns ? `${ns}\\${nameNode.text}` : undefined, namespace: !owner ? ns : undefined },
          })
        }
      }

      if (type === "use_declaration") {
        // Trait use inside a class/interface/trait body — a TRAIT COMPOSITION, relabelled
        // `uses` -> `mixes_in` 1:1 (2026-10-23, rung R3: NO grammar change).
        //
        // WHY THIS IS NOT `uses`. The vocabulary was extended exactly for shapes the ten cannot
        // spell honestly (src/ast/types.ts:75-90), and `mixes_in` is the member that was added
        // for "a class COMPOSES a mixin into its supertype chain" (types.ts:155-162). PHP's
        // trait `use` IS that construct: the trait's members are flattened into the composing
        // type, it is not a value read (which is what `uses` asserts) and it is not an import
        // (there is no module binding). The three sources the campaign requires agree:
        //   · the CONSTRUCT exists with a measured population (the whole-population trait-use
        //     census in validation/m14/measurements/php-emission-census.json),
        //   · each of the ten is DISHONEST for it — `uses` was the old spelling and says
        //     "reads a name", which a composition does not,
        //   · the fleet already publishes this exact relabel: ruby's include/extend/prepend
        //     (real-ruby-analyzer.ts:2263-2280) and javascript's call-shaped heritage, both at
        //     R3 with no grammar change.
        //
        // THE RELABEL IS 1:1. Nothing else moves: source (the composing type), target (the
        // trait's leaf), confidence (1.0), line (the trait name), and the `isTraitUse` marker —
        // which STAYS, because it is the name the trait-composition class has always had for a
        // consumer (and for the mutant that drops these rows, php/drop-trait-use). The evidence
        // tier follows the construct, not the old label: `mixes_in` joins the declared-structural
        // group below, exactly as ruby's does.
        for (let i = 0; i < node.namedChildCount; i++) {
          const child = node.namedChild(i)
          if (!child || (child.type !== "name" && child.type !== "qualified_name")) continue
          const traitName = this.leafName(child.text)
          relationships.push({
            source: owner || "global",
            target: traitName,
            type: ASTEngine.RelationshipType.MixesIn,
            confidence: 1.0,
            line_number: this.nodeLine(child),
            metadata: { phpSpecific: true, isTraitUse: true, ...this.classReference(child.text, owner) },
          })
          patterns.add("Trait Composition (Mixins)")
        }
        continue
      }

      if (type === "namespace_use_declaration") {
        // M12.PHP-GROUPED-USE. A `use` declaration has TWO shapes, and only the
        // first was handled:
        //
        //   use App\Models\User;          -> namespace_use_clause           (direct child)
        //   use App\Models\{User, Post};  -> namespace_name + namespace_use_group
        //                                        ^prefix        ^the clauses live in here
        //
        // The loop below only ever looked at DIRECT children for a
        // namespace_use_clause, so the grouped form matched nothing and emitted
        // NO import and NO `imports` edge at all. Grouped use is the idiomatic
        // modern form, and it is absent from BOTH php corpora (phpunit and
        // phpmyadmin contain zero occurrences), which is why a full-corpus run
        // reported 100% coverage while missing it: the corpora cannot detect a
        // construct they do not contain, and the differential's oracle had the
        // same blind spot, so the two agreed on an absence. Only a hand-authored
        // construct matrix finds this class of gap.
        //
        // The prefix is the declaration's own namespace_name child; each grouped
        // member is prefix + "\\" + member, which is the FQN PHP actually binds.
        // Resolve the group prefix ONLY when a group is actually present. The
        // naive form scanned a declaration's children for `namespace_name`
        // unconditionally, which is wasted work on EVERY plain `use App\X;` —
        // and plain use is the overwhelming majority in real code. The scan
        // also read `.text` (a JS<->WASM crossing) for nothing on the common
        // path. Same output, strictly less work.
        let groupPrefix = ""
        for (let i = 0; i < node.namedChildCount; i++) {
          const child = node.namedChild(i)
          if (!child) continue
          if (child.type === "namespace_use_group") {
            for (let k = 0; k < node.namedChildCount; k++) {
              const pn = node.namedChild(k)
              if (pn && pn.type === "namespace_name") { groupPrefix = pn.text; break }
            }
            break
          }
        }
        for (let i = 0; i < node.namedChildCount; i++) {
          let child = node.namedChild(i)
          let prefix = ""
          // Descend one level into namespace_use_group, qualifying each member.
          if (child && child.type === "namespace_use_group") {
            if (!groupPrefix) continue
            for (let k = 0; k < child.namedChildCount; k++) {
              const member = child.namedChild(k)
              if (member && member.type === "namespace_use_clause") this.emitUseClause(member, relationships, imports, detectedFrameworks, groupPrefix, classAliases, functionAliases)
            }
            continue
          }
          if (child && child.type === "namespace_use_clause") this.emitUseClause(child, relationships, imports, detectedFrameworks, "", classAliases, functionAliases)
        }
        continue
      }


      if (type === "require_once_expression" || type === "include_once_expression" ||
          type === "require_expression" || type === "include_expression") {
        this.emitInclude(node, imports, relationships, ns)
      }

      // --- Top-level call/creation dispatch (M37.13 procedural gap) ---
      // The call/creation processors used to live ONLY inside walkBody
      // (method/function bodies). Statements at program/namespace scope
      // (`$x = new App(); $app->run(); run_it(); echo fn();` — PHP scripts,
      // config/bootstrap files, WP/plugin hook files) were silently dropped
      // by the extractive walk, so procedural files emitted ZERO relationship
      // edges while the differential oracle (a generic walk) derived them
      // all. These dispatchers fire wherever a call/creation is reached
      // OUTSIDE a body; the generic fallback below descends every unmatched
      // statement/expression wrapper until it finds them (nested args,
      // chained member calls, assignments, closures). Member READS are
      // deliberately not dispatched here — the oracle derives uses for
      // member_access only inside method/function bodies (inBody), which the
      // extractive walk never reaches (walkBody owns bodies).
      if (type === "function_call_expression") {
        this.processFunctionCall(node, relationships, owner, ns, inFunction, detectedFrameworks, patterns)
      } else if (type === "member_call_expression" || type === "nullsafe_member_call_expression") {
        this.processMethodCall(node, relationships, inFunction, owner)
      } else if (type === "scoped_call_expression") {
        this.processScopedCall(node, relationships, inFunction, owner)
      } else if (type === "object_creation_expression") {
        this.processObjectCreation(node, relationships, owner, inFunction)
      }
      // PHP2: bare value reads outside bodies (file scope, field defaults,
      // const initializers, attributes). Closures/arrows at this level get
      // their frames below before children are pushed.
      // Read edges attribute to the innermost function, else the
      // enclosing class (trait-use precedent, PHP-O1), else file scope.
      const readSource = inFunction || owner || "global"
      if (type === "variable_name") {
        this.emitPhpVariableRead(node, node.parent, scope, { file: fileScope, funcValues, constValues }, readSource, relationships)
      } else if (type === "name") {
        this.emitPhpConstRead(node, node.parent, { file: fileScope, funcValues, constValues }, readSource, relationships)
      }
      // PHP2 scope boundaries at top/class level (closures/arrows assigned
      // or nested outside any body).
      let extScope = scope
      if (type === "anonymous_function") {
        const fresh: PhpValueScope = { bound: new Set<string>(), parent: null }
        this.collectPhpScopeBinds(node, fresh.bound)
        extScope = fresh
      } else if (type === "arrow_function") {
        const chained: PhpValueScope = { bound: new Set<string>(), parent: scope }
        this.collectPhpScopeBinds(node, chained.bound)
        extScope = chained
      }

      // --- Top-level statement wrapper (e.g. `require_once ...;` is wrapped in
      // an expression_statement at the program level).
      if (type === "expression_statement") {
        for (let i = node.namedChildCount - 1; i >= 0; i--) {
          const child = node.namedChild(i)
          if (child) stack.push({ node: child, owner, ownerKind, ns, inFunction, scope: extScope })
        }
        continue
      }

      // --- Program root: forward children ---
      if (type === "program") {
        // M60 NAMESPACE CONTAINMENT, the half that makes the edge reachable.
        //
        // PHP has TWO namespace forms and the grammar spells them differently
        // (probe-verified against the pinned wasm):
        //
        //   braced     `namespace A { class B {} }` -> `namespace_definition`
        //               owns a `compound_statement`, so the declarations are
        //               CHILDREN and the existing `namespace_definition` branch
        //               reaches them with `ns` set.
        //
        //   semicolon  `namespace A; class B {}`  -> `namespace_definition`
        //               ends at the `;` and the declarations are SIBLINGS at
        //               `program` level. Nothing in the namespace_definition's
        //               own subtree names them, so `ns` is `undefined` for every
        //               one of them.
        //
        // The semicolon form is the overwhelmingly common one, so without this
        // the `namespace` symbol — which the lane emits 4,442 of corpus-wide —
        // would be joined to nothing at all. The scope of a semicolon form runs
        // to the NEXT `namespace` declaration or to end of file; that is PHP's
        // own rule, and it is what the segment index below encodes.
        const segments = this.namespaceSegments(node)
        for (let i = node.namedChildCount - 1; i >= 0; i--) {
          const child = node.namedChild(i)
          if (!child) continue
          // A `namespace_definition` reached directly at program level carries
          // its own name; a declaration takes the segment's namespace.
          const segNs = child.type === "namespace_definition" ? undefined : segments.get(child.startIndex)
          stack.push({ node: child, owner, ownerKind, ns: segNs ?? ns, inFunction, scope: extScope })
        }
        continue
      }

      // --- Generic fallback: descend every unmatched node ---
      // The extractive walk previously DROPPED any node type it did not
      // match (no default recursion), which is precisely how procedural
      // statements, anonymous-class bodies, and deep expression trees fell
      // into the void. Symbol-bearing branches above all `continue`, so this
      // only re-descends statement/expression wrappers — mirroring the
      // oracle's generic walk.
      for (let i = node.namedChildCount - 1; i >= 0; i--) {
        const child = node.namedChild(i)
        if (child) stack.push({ node: child, owner, ownerKind, ns, inFunction, scope: extScope })
      }
    }

    // --- Nested named functions: the declarations the symbol walk cannot reach ---
    this.publishNestedNamedFunctions(rootNode, symbols)

    // --- Member IDENTITY: `Owner.member` on every class-like member ---
    this.publishMemberIdentity(symbols)

    // --- Override relationships (implicit PHP overrides) ---
    this.resolveOverrides(symbols, relationships, context)

    // --- `exports`: a name this file PUBLISHES and does not declare ---
    this.emitDefineExports(rootNode, symbols, relationships, exports, filePath)

    // --- Contains relationships from ownerName ---
    for (const s of symbols) {
      if (s.ownerName) {
        relationships.push({
          source: s.ownerName,
          target: s.name,
          type: ASTEngine.RelationshipType.Contains,
          confidence: 1.0,
          // The member's own declaration line — the node that names it is its
          // symbol (ruby stamps its contains edges the same way).
          line_number: s.range?.startLine,
          metadata: { isContained: true },
        })
      }
    }

    // --- OWNER-QUALIFIED MEMBER TARGETS: the provable half of the ambiguity ---
    //
    // AFTER every emission, deliberately: the member edges are pushed during the walk and the
    // declaration they are checked against may be written LATER in the class, so a pass that ran
    // at emission time would prove only the forward half.
    const ownerQualified = this.qualifyProvenMemberTargets(symbols, relationships)
    if (ownerQualified > 0) patterns.add(`owner-qualified x${ownerQualified}`)

    // THE FILE CLAIM FOR AN INCLUDE PATH, in the same post-emission position and for the same
    // reason: every edge exists by now. See `claimResolvableIncludes`.
    const includeClaims = this.claimResolvableIncludes(relationships, filePath, projectRoot)
    if (includeClaims > 0) patterns.add(`include-file-claims x${includeClaims}`)

    if (symbols.some((s) => s.kind === ASTEngine.SymbolKind.Class || s.kind === ASTEngine.SymbolKind.Interface)) {
      patterns.add("Object-Oriented Programming")
    }

    return this.result(symbols, relationships, imports, exports, errors, content, rootNode, detectedFrameworks, patterns)
  }

  /**
   * PUBLISH a named function declared inside a CALLABLE — the declaration the symbol walk
   * structurally cannot reach.
   *
   * ## The measured population
   *
   * Over all 5,094 admitted php files (tree walk, 2026-10-07): **25** `function_definition` nodes
   * whose path to the program root passes through a callable, in **4** files. Twenty-two are the
   * recovery casualties of `markdown.php` — already published by the recovery escape, one layer up
   * — and the remaining **three** are the Slim test-helper idiom:
   *
   *   slim/tests/AppTest.php:1563                  `function handle(...)` inside `testInvokeFunctionName`
   *   slim/tests/CallableResolverTest.php:30       `function testAdvancedCallable(...)` inside `setUpBeforeClass`
   *   slim/tests/MiddlewareDispatcherTest.php:32   `function testProcessRequest(...)` inside `setUpBeforeClass`
   *
   * Both halves of that measurement matter. The 251 helpers phpunit guards with
   * `if (!function_exists('assertSame')) { function assertSame(...) {...} }` are NOT nested — a
   * top-level `if` is not a scope — and the ordinary walk publishes all 251 of them (measured; the
   * first version of this probe asked only "is the parent a `compound_statement`?" and reported 250
   * false positives in that one file). What the walk cannot reach is a declaration inside a
   * CALLABLE: those bodies belong to `walkBody`, whose job is call/read edges and scope frames, and
   * which never publishes symbols.
   *
   * ## Why publication is right, and what it is not
   *
   * A named function declared in a body enters PHP's GLOBAL function table when the enclosing code
   * runs, which is why `collectPhpFileScope` already registers it as a file-scope function VALUE for
   * resolution ("Global effects, visible everywhere regardless of nesting"). Resolution without
   * publication is precisely the divergence the orphan-endpoint round fixed, and here it costs more
   * than a missing symbol: `walkBody` keeps emitting edges SOURCED AT the nested name
   * (`references testProcessRequest -> ServerRequestInterface`, two of them in the Slim file), so the
   * store carried edges from a declaration it did not hold. Family check, measured against the
   * pinned grammars: javascript and typescript publish a nested `function innerHelper() {}`; python
   * and ruby do not — and PHP's semantics are the javascript ones, not the python ones (a Python
   * `def` in a `def` is a local binding; a PHP `function` in a method is global).
   *
   * The KIND is `function` with the file's NAMESPACE as owner, exactly as a top-level function is
   * published — not `method` of the enclosing class. "Publication must describe the source" (the
   * recovery round's rule) is what rejects that alternative: the source writes a function, not a
   * member, and a method symbol would describe the shape of the tree instead.
   *
   * ## The two guards, both measured
   *
   * 1. A DAMAGED BODY IS LEFT TO THE RECOVERY ESCAPE. A `function_definition` whose body parent
   *    `hasError` is skipped: those 22 markdown declarations are not nested functions at all, they
   *    are class members the parser could not close the body over, and the escape publishes them as
   *    MEMBERS (this is the difference the fixture `php/recovery-swallowed-members` pins with
   *    `forbidSymbols`). The probe that produced the 25/4 census used exactly this predicate and
   *    separated the two populations cleanly: `damagedBody=true` for all 22, `false` for all 3.
   * 2. ALREADY-PUBLISHED NODES ARE SKIPPED BY RANGE, so the escape and this pass cannot both
   *    publish one declaration.
   *
   * The publication pass emits no body edges. walkBody enters each nested callable
   * once with its own name and fresh scope, so call/read sources identify the
   * nested function rather than the enclosing callable. The fixture pins both
   * the positive source and absence of the former outer-function attribution.
   */
  private publishNestedNamedFunctions(rootNode: Node, symbols: ASTEngine.UniversalSymbol[]): void {
    const published = new Set<string>()
    for (const s of symbols) {
      if (s.kind !== ASTEngine.SymbolKind.Function && s.kind !== ASTEngine.SymbolKind.Method) continue
      published.add(this.rangeKey(s.name, s.range))
    }
    const segments = this.namespaceSegments(rootNode)
    const stack: Array<{ n: Node; ns: string | undefined; encl: string | null }> = [
      { n: rootNode, ns: undefined, encl: null },
    ]
    while (stack.length > 0) {
      const { n, ns, encl } = stack.pop()!
      const t = n.type
      // Namespace in force: the braced form applies to its own subtree, the semicolon form to the
      // segment its siblings belong to — the same two rules the main walk encodes.
      let childNs = ns
      if (t === "namespace_definition") {
        const nm = this.findChildByType(n, "namespace_name")?.text
        childNs = nm
      }
      if (t === "program") {
        for (let i = 0; i < n.namedChildCount; i++) {
          const child = n.namedChild(i)
          if (!child) continue
          const segNs = child.type === "namespace_definition" ? undefined : segments.get(child.startIndex)
          stack.push({ n: child, ns: segNs ?? ns, encl: null })
        }
        continue
      }
      let childEncl = encl
      if (t === "function_definition" || t === "method_declaration") {
        const nameNode = n.childForFieldName("name")
        if (t === "function_definition" && encl !== null) {
          const body = n.childForFieldName("body")
          const damaged = body ? (body as any).hasError === true : false
          const name = nameNode?.text
          if (name && !damaged && !published.has(this.rangeKey(name, this.nodeToRange(n)))) {
            published.add(this.rangeKey(name, this.nodeToRange(n)))
            symbols.push({
              name,
              kind: ASTEngine.SymbolKind.Function,
              range: this.nodeToRange(n),
              visibility: "public",
              parameters: this.extractParameters(n),
              returnType: this.extractReturnType(n),
              complexity: this.calculateNodeComplexity(n),
              ownerName: childNs,
              ownerKind: childNs ? ASTEngine.SymbolKind.Namespace : undefined,
              metadata: {
                phpSpecific: true,
                fqn: childNs ? `${childNs}\\${name}` : name,
                namespace: childNs,
                nestedIn: encl,
              },
            })
          }
        }
        childEncl = nameNode?.text ?? encl
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) stack.push({ n: c, ns: childNs, encl: childEncl })
      }
    }
  }

  /**
   * Identity of a declaration for the already-published guard. `startIndex` when the range carries
   * it (every range this lane builds does, via `nodeToRange`) — a node offset is exact, where a
   * line/column pair is only as exact as the positions the tree reports.
   */
  private rangeKey(name: string, range: ASTEngine.UniversalSymbol["range"] | undefined): string {
    const at = range?.startIndex ?? `${range?.startLine ?? ""}:${range?.startColumn ?? ""}`
    return `${name}\u0000${at}`
  }

  /**
   * `exports` — a name this file PUBLISHES which no declaration in it writes.
   *
   * ## Why this is here, and what it cost to find out
   *
   * This lane RULED `exports` inapplicable on a measured parse-tree count, and the
   * ruling was WRONG. The probe that supported it read `define('NAME', …)` as 0
   * occurrences over 4,642 corpus files, because it compared `arguments.namedChild(0)`
   * against `string` / `encapsed_string` and tree-sitter-php puts an `argument` node in
   * between:
   *
   *   function_call_expression
   *     name "define"
   *     arguments
   *       argument          <- what namedChild(0) returned
   *         encapsed_string <- the node the test wanted
   *
   * No corpus could falsify that zero, because no corpus makes it non-zero. A control
   * corpus containing `define("X", 1);` read 0 as well, until the wrapper was looked at.
   * With the wrapper descended, the corpus reads 60 occurrences in 20 files
   * (49 at file scope, 11 nested inside a function), so the construct is real and the
   * type is a GAP, not a ruling. See validation/m14/fixtures/php/exports-probe-controls.mts.
   *
   * ## What counts, and the three tests that decide it
   *
   *   1. the callee RESOLVES TO THE GLOBAL `define`. Two spellings do, and only two:
   *      the bare name `define` (which reaches the global function through PHP's
   *      unqualified-name fallback) and the FULLY QUALIFIED `\define` (which reaches it
   *      unconditionally — "Fully qualified names always resolve to the name without
   *      leading namespace separator"). A QUALIFIED `Foo\define` resolves against the
   *      current namespace, a RELATIVE `namespace\define` resolves to the current
   *      namespace and does NOT fall back (the fallback is a rule for unqualified names),
   *      and a variable callee resolves to nothing: none of the three is a publication.
   *      The `\define` shape is not a hypothesis — a whole-population define-audit
   *      (`validation/m14/fixtures/php/exports-probe.mts`) found 58 tree-implied
   *      file-scope publications against 57 emitted edges, and the missing one was
   *      phpunit's `tests/end-to-end/generic/_files/auto_prepend_file.php`, a file whose
   *      entire purpose is publishing a constant that later scripts read (PHP's
   *      `auto_prepend_file`), refused for its SPELLING alone. The two refused
   *      define-family shapes are priced there as well: `namespace\define` at 0
   *      occurrences, and the aliased `use function define as pub` — which does publish —
   *      at 0 occurrences over 5,094 admitted files, so it is recorded and not
   *      half-implemented. The audit also measured 0 files that declare their OWN
   *      `define`, which is the only way the bare-name test could have been unsound;
   *   2. the first argument's VALUE node is a `string` / `encapsed_string`, read
   *      THROUGH the `argument` wrapper. `define($n, …)` publishes a name nobody can
   *      write down, so there is nothing for an edge to point at (measured: 1 in the
   *      corpus, and it is left unemitted rather than given an invented endpoint);
   *   3. the call is at FILE scope — no enclosing function, method, closure or class
   *      body. A `define()` inside a function body publishes the name only if that
   *      function runs, so an edge from the FILE would assert something the file does
   *      not guarantee (measured: 11 such calls in the corpus, all correctly excluded).
   *      A top-level `if` is NOT a scope: it still executes when the file is included.
   *
   * All three are grammar facts read off nodes, so the edge is `confidence: 1` and
   * carries no name matching anywhere — there is no heuristic here to be honest about.
   *
   * ## Why a symbol is published for the name
   *
   * The edge needs an endpoint that resolves. `define('CLEANHOME', …)` writes no
   * declaration anywhere in the file, so without a symbol the target resolves to
   * nothing and the graph asserts a name that is not there — which is the
   * hopeless-target failure, not a resolution. `define()` does declare a constant, in
   * the GLOBAL namespace: PHP resolves the name it writes against the global scope, so
   * `ownerName` is deliberately left unset here even when the file is inside a
   * namespace, and the comment on the `const_declaration` branch above (which does set
   * `ownerName: ns`) is the deliberate contrast. That is also why the symbol is not
   * `ownerName`-linked and therefore gets no `contains` edge: nothing in this file
   * contains it.
   *
   * ## The source spelling, and what it costs
   *
   * `source: "global"` is the spelling PHP's other two file-scoped edge types already
   * use (`emitUseClause`, `emitInclude`), and consistency inside one analyzer matters
   * more here than a locally prettier choice: a reader filtering on
   * `relationship_type IN ('imports','exports')` (src/lsp/graph_request.ts:256) sees one
   * owner convention for all three. The honest cost is that `global` is not a published
   * symbol, so the SOURCE end of these edges resolves to no declaration — measured and
   * reported per type in docs/analyzers/php.md rather than papered over.
   * `metadata.file` carries the file identity for any consumer that needs to attribute
   * the edge: 3 of the 45 distinct names in the corpus are published by more than one
   * file, and without it those edges are indistinguishable.
   */
  private emitDefineExports(
    rootNode: Node,
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
    exports: ASTEngine.ExportInfo[],
    filePath: string,
  ): void {
    // A function, method, closure or class body. Deliberately NOT `if`,
    // `compound_statement` or `statement`: a top-level conditional still runs when
    // the file is included, so its `define()` does publish.
    const SCOPE = new Set([
      "function_definition", "method_declaration", "anonymous_function", "arrow_function",
      "class_declaration", "interface_declaration", "trait_declaration", "enum_declaration",
      "function_static_declaration",
    ])
    const isFileLevel = (n: Node): boolean => {
      let a: Node | null = n.parent
      let guard = 0
      while (a && guard++ < 64) {
        if (SCOPE.has(a.type)) return false
        if (a.type === "program") return true
        a = a.parent
      }
      return false
    }
    const stack: Node[] = [rootNode]
    while (stack.length > 0) {
      const n = stack.pop()!
      if (n.type === "function_call_expression") {
        const fn = n.childForFieldName("function")
        // Rule 1 as a RESOLUTION test, not a spelling test. See the header: `\define` is
        // a fully qualified name and therefore the global function in every program,
        // while `Foo\define` / `namespace\define` are a different function or nothing at
        // all. `calleeShape` is recorded because the two accepted spellings are not
        // interchangeable to a consumer that has to explain the edge, and because it is
        // the field a revert mutant filters on (script/m14/php-mutants.ts).
        const calleeShape = fn?.text === "define" ? "bare" : fn?.text === "\\define" ? "absolute-fq" : null
        if (fn && calleeShape && isFileLevel(n)) {
          const args = this.findChildByType(n, "arguments")
          const wrapper = args?.namedChild(0)
          // THROUGH the `argument` wrapper — see the header: testing the wrapper's own
          // type is what made this rule report 0 on a corpus that contains 60.
          const value = wrapper && wrapper.type === "argument" ? this.findChildByType(wrapper, "encapsed_string") ?? this.findChildByType(wrapper, "string") : wrapper
          if (value && (value.type === "string" || value.type === "encapsed_string")) {
            const name = value.text.slice(1, -1)
            // PHP's `define()` accepts ANY string as a constant name — `define('A B', 1)`
            // is legal and publishes the name `A B` — so no character-shape test belongs
            // here: inventing one would drop names the language really does publish. The
            // only names refused are the ones with no nameable content, because an edge
            // to an empty or whitespace-only endpoint is not an endpoint. (No regex: a
            // shape test over a name is exactly the text-matching this lane must not do,
            // and `trim()` is a string operation, not a pattern.)
            if (name.length > 0 && name.trim().length > 0) {
              // The symbol spans the NAME, not the quotes — the `const_declaration`
              // branch above ranges a constant on its `name` node, and a byte range that
              // included the quotes would disagree with it for the same kind.
              const nameNode = this.findChildByType(value, "string_content") ?? value
              symbols.push({
                name,
                kind: ASTEngine.SymbolKind.Constant,
                range: this.nodeToRange(nameNode),
                visibility: "public",
                metadata: { phpSpecific: true, isDefinedConstant: true, definedBy: "define", fileLevel: true },
              })
              relationships.push({
                source: "global",
                target: name,
                type: ASTEngine.RelationshipType.Exports,
                confidence: 1,
                line_number: this.nodeLine(n),
                metadata: {
                  phpSpecific: true,
                  fileLevel: true,
                  relationshipType: "define_call",
                  file: filePath,
                  calleeShape,
                  // The name is GLOBAL even inside a namespace, which is why the symbol
                  // carries no ownerName. Recorded so a consumer does not re-derive it
                  // from the file's namespace and get it wrong.
                  globalName: true,
                },
              })
              exports.push({
                name,
                kind: ASTEngine.SymbolKind.Constant,
                range: this.nodeToRange(nameNode),
                metadata: { phpSpecific: true, definedBy: "define", fileLevel: true, globalName: true },
              })
            }
          }
        }
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) stack.push(c)
      }
    }
  }

  // ========================================================================
  // BODY WALKER — call expressions inside a function/method body
  // ========================================================================
  private walkBody(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
    imports: ASTEngine.ImportInfo[],
    owner: string | undefined,
    ns: string | undefined,
    inFunction: string | undefined,
    detectedFrameworks: Set<string>,
    patterns: Set<string>,
    scopeCtx: { file: PhpValueScope; funcValues: Set<string>; constValues: Set<string> },
  ): void {
    // PHP2 entry seed: the body's declaration params (methods, functions,
    // closures incl. `use`) — fresh frame, never chained (only arrows chain,
    // handled inline below).
    const seed: PhpValueScope = { bound: new Set<string>(), parent: null }
    this.collectPhpScopeBinds(node.parent, seed.bound)
    // `entry` is the ENTRY NODE's own frame, and it is a FLAG rather than
    // `n === node` (which is what this traversal used to test, and which the
    // analyzer-hygiene gate rightly flags): web-tree-sitter hands out a fresh
    // wrapper per access, so a node identity test is the KAD2/TSD2 defect class
    // wherever the reference is not the stored one. It happened to work here —
    // the seed frame stores the very reference `node` is — but "it works
    // because of how this one frame was built" is not a property a reader can
    // check, and the gate could not tell the two cases apart. The flag says
    // which frame is the entry's, and the escape below reads it directly.
    const parameterTypes = this.mergedReceiverTypes(node.parent, node, owner)
    const firstRelationship = relationships.length
    const stack: Array<{ n: Node; parent: Node | null; scope: PhpValueScope; entry: boolean; receiverTypes: ReadonlyMap<string, PhpReceiverType> }> = [
      { n: node, parent: null, scope: seed, entry: true, receiverTypes: parameterTypes },
    ]
    while (stack.length > 0) {
      const { n, parent, scope, entry, receiverTypes } = stack.pop()!
      this.activeReceiverTypes = receiverTypes
      const type = n.type
      if (type === "named_type") this.recordDeclaredType(n, owner)

      // PHP-R3 — the SAME `decorates` emission as the extractive walk's, because a callable's
      // attribute list is reached through `walkCallableHeader` -> `walkBody`, never through the
      // extractive stack. MEASURED: without this, `#[Inject]` on a method and `#[FromBody]` on a
      // parameter published ZERO edges while `#[Attribute]` on the class published one — the kind
      // would have been "produced" on a per-file count that hid two thirds of its population.
      if (type === "attribute_group") {
        // NO `continue`: the arguments' reads must still be walked. See the extractive walk's
        // copy of this branch for the fixture that measured it.
        this.emitAttributeDecorations(n, relationships, owner, ns, inFunction)
      }

      if (type === "method_declaration" || type === "function_definition") {
        const name = n.childForFieldName("name")?.text
        if (!name) continue
        if (type === "method_declaration") {
          const modifiers = this.extractModifiers(n)
          symbols.push({
            name,
            kind: ASTEngine.SymbolKind.Method,
            range: this.nodeToRange(n),
            visibility: modifiers.includes("private") ? "private"
              : modifiers.includes("protected") ? "protected" : "public",
            parameters: this.extractParameters(n),
            returnType: this.extractReturnType(n),
            metadata: { phpSpecific: true, anonymousClassMember: true },
          })
        }
        const body = n.childForFieldName("body")
        if (body) this.walkBody(body, symbols, relationships, imports, undefined, ns, name,
          detectedFrameworks, patterns, scopeCtx)
        this.walkCallableHeader(n, symbols, relationships, imports, undefined, ns, name,
          detectedFrameworks, patterns, scopeCtx)
        continue
      }

      if (type === "function_call_expression") {
        this.processFunctionCall(n, relationships, owner, ns, inFunction, detectedFrameworks, patterns)
      } else if (type === "member_call_expression" || type === "nullsafe_member_call_expression") {
        this.processMethodCall(n, relationships, inFunction, owner)
      } else if (type === "scoped_call_expression") {
        this.processScopedCall(n, relationships, inFunction, owner)
      } else if (type === "object_creation_expression") {
        this.processObjectCreation(n, relationships, owner, inFunction)
      } else if (type === "require_once_expression" || type === "include_once_expression" ||
                 type === "require_expression" || type === "include_expression") {
        this.emitInclude(n, imports, relationships, ns)
      } else if (type === "member_access_expression" || type === "nullsafe_member_access_expression") {
        // Member READS (managed-OO family contract — dart/swift/objc emit
        // uses for property reads). `$this->balance`, `$obj->name`,
        // `$this->svc->inner` parse as member_access_expression with a
        // "name" field (probe-verified 2026-08-30); PHP 8 nullsafe reads
        // `$this->svc?->name` parse as nullsafe_member_access_expression
        // with the SAME "name" field (master-review wave-2 probe
        // 2026-09-07) — both emit uses -> the field name. Emit uses for
        // READS only: a member_access that is the FIRST child of an
        // assignment_expression is a WRITE (never a read).
        // PHP-A (first review): the old isCallReceiver gate skipped the
        // receiver of a member call — but receivers ARE read (`$this->dep`
        // in `$this->dep->run()` must be evaluated to dispatch `run`; the
        // nullsafe chain already emitted its links, so plain chains were
        // inconsistently silent). Only the call's own NAME is the call
        // target (handled by the call branches, never as member_access).
        // SCD1 family parity (M37 #599 pre-wave follow-up): the pinned
        // grammar parses compound-assign as a DIFFERENT node —
        // augmented_assignment_expression ($this->count += $step) — so the
        // plain-assign gate leaked RMW writes as uses (probe-verified).
        // Both shapes are gated now.
        // Pure AST (parent node carried in the walk), never source text
        // scanning.
        // Node wrappers are re-created per call in web-tree-sitter, so
        // identity (===) never holds — compare by byte range instead.
        const lhs = parent ? parent.namedChild(0) : null
        const isWrite = parent && (parent.type === "assignment_expression" || parent.type === "augmented_assignment_expression") && lhs && lhs.startIndex === n.startIndex && lhs.endIndex === n.endIndex
        if (!isWrite) {
          // M60 php round — a member READ names a member only when the name
          // field is a STATIC `name` node. The old gate was a proxy
          // (`!member.text.startsWith("$")`) and a proxy is exactly what the
          // dynamic spellings break: `$postParams->$param` (phpmyadmin
          // src/Http/ServerRequest.php:233) emitted NOTHING while the oracle
          // published the raw field text as a target (`uses -> $param` — a
          // spelling no other edge in this lane can produce), and
          // `$box->{'quoted'}` / `$box->{1}` published a STRING/INTEGER
          // LITERAL as a symbol name on BOTH sides, so no mirror could ever
          // show it (measured: script/m14/tmp/php-dynamic-member-shapes.ts).
          //
          // The braces ARE in the tree (probe: `$o->NAME` is `variable_name,
          // ~->, name`; `$o->{NAME}` is `variable_name, ~->, ~{, name, ~}`), so
          // the two shapes are distinguishable: a
          // braced field is a DYNAMIC selection — the property is chosen at
          // run time, the static graph holds no member symbol for it, and the
          // field's own expression reads (a `$var`, a file const, an inner
          // `$this->x`) are emitted by the ordinary rules for those nodes.
          const nameNode = n.childForFieldName("name")
          const member = nameNode && nameNode.type === "name" && !this.isBracedMemberName(n) ? nameNode : null
          if (member && member.text) {
            relationships.push({
              source: inFunction || "global",
              target: member.text,
              type: ASTEngine.RelationshipType.Uses,
              confidence: 0.9,
              line_number: this.nodeLine(member),
              // M60: `$this->prop` names a member OF THE ENCLOSING CLASS, and that is
              // published as (name, ownerName) on the symbol side. The receiver field here
              // is `object`; `$obj->prop` and `$this->svc->inner` deliberately carry no
              // owner — see `memberOwner` for why a guess is worse than nothing.
              metadata: this.withMemberOwner(
                { phpSpecific: true, isMemberRead: true },
                this.memberOwner(n, owner, "object"),
              ),
            })
          }
        }
      } else if (type === "scoped_property_access_expression") {
        // PHP-H (first review): static property reads (`C::$total`,
        // `self::$x`, `parent::$x`, `static::$x`) parse as
        // scoped_property_access with a variable_name member — the scoped
        // CALLS (`C::create()`) were always covered, the READS never were.
        // Same write gate as member reads; the scope (type/relative_scope)
        // is never a value read.
        const lhs = parent ? parent.namedChild(0) : null
        const isWrite = parent && (parent.type === "assignment_expression" || parent.type === "augmented_assignment_expression") && lhs && lhs.startIndex === n.startIndex && lhs.endIndex === n.endIndex
        if (!isWrite) {
          const varNode = this.findChildByType(n, "variable_name")
          const member = varNode ? this.variableBareName(varNode) : undefined
          if (member) {
            relationships.push({
              source: inFunction || "global",
              target: member,
              type: ASTEngine.RelationshipType.Uses,
              confidence: 0.9,
              line_number: this.nodeLine(varNode),
              // M60: `self::$x` / `C::$x` / `static::$x` name a member of the scope's class.
              // Receiver field is `scope`; `parent::$x` resolves through `baseByClass` and
              // emits nothing when the class declares no base.
              metadata: this.withMemberOwner(
                { phpSpecific: true, isMemberRead: true, isStaticRead: true },
                this.memberOwner(n, owner, "scope"),
              ),
            })
          }
        }
      } else if (type === "class_constant_access_expression") {        // PHP-D (first review): constant fetches (`Suit::Hearts`,
        // `parent::VERSION`, `C::MAX`) — the scoped CALLS were covered, the
        // constant READS never were (dart emits enum members the same way).
        // `::class` is a keyword, not a member — always skipped. The grammar
        // defines NO name field here — children are positional [scope, name],
        // so the constant is the LAST name child (the scope `Suit`/`C` is a
        // type, never a read).
        let member: string | undefined
        let memberNode: Node | null = null
        for (let i = n.namedChildCount - 1; i >= 0; i--) {
          const c = n.namedChild(i)
          if (c && c.type === "name") { member = c.text; memberNode = c; break }
        }
        if (member && member.toLowerCase() !== "class") {
          relationships.push({
            source: inFunction || "global",
            target: member,
            type: ASTEngine.RelationshipType.Uses,
            confidence: 0.9,
            line_number: this.nodeLine(memberNode),
            // M60: `C::K` names a constant of the scope's class. This node type has NO
            // field names — children are positional [scope, name] — so `memberOwner` is
            // called with `null` and reads namedChild(0). The `::class` guard above returns
            // first, so the keyword never reaches an owner (fixture row forbids it).
            metadata: this.withMemberOwner(
              { phpSpecific: true, isMemberRead: true, isConstFetch: true },
              this.memberOwner(n, owner, null),
            ),
          })
        }
      } else if (type === "variable_name" && parent && parent.type === "subscript_expression") {
        // PHP-B (first review): subscript bases (`$a['k']`, `$a[$k]`,
        // `$a['j'] = 5`) — an index operation presupposes a value (dart
        // DT-F parity). Only the FIRST named child (the base) reads; the
        // index is a bare value (review-2 inventory). Write-position bases
        // read the array address (OC-E parity).
        const first = parent.namedChild(0)
        if (first && first.startIndex === n.startIndex && first.endIndex === n.endIndex) {
          const base = this.variableBareName(n)
          if (base && base !== "this") {
            this.pushPhpBindingRead(relationships, { source: inFunction || "global", base, line: this.nodeLine(n), arm: "isSubscriptBase" })
          }
        }
      } else if (type === "variable_name" && parent && parent.type === "anonymous_function_use_clause") {
        // PHP-C (first review): closure captures (`use ($factor)`) copy
        // outer values — every name in the clause is a genuine read, and an
        // OUTER frame's binding, so it is spelled as one.
        const base = this.variableBareName(n)
        if (base && base !== "this") {
          this.pushPhpBindingRead(relationships, { source: inFunction || "global", base, line: this.nodeLine(n), arm: "isClosureCapture" })
        }
      } else if (type === "variable_name" && this.isInsideInterpolation(n)) {
        // PHP-F (first review): string interpolation reads (`"hello $name"`,
        // `"sum {$n}"`) — every variable inside an encapsed/dynamic string
        // is evaluated (dart DT-F blanket parity). `$this` is implicit.
        const base = this.variableBareName(n)
        if (base && base !== "this") {
          this.pushPhpBindingRead(relationships, { source: inFunction || "global", base, line: this.nodeLine(n), arm: "isInterpolationRead" })
        }
      } else if (type === "name" && parent && parent.type === "dynamic_variable_name") {
        // PHP-F: `"${o}"` parses the variable as a bare name inside a
        // dynamic_variable_name — unambiguously a read there, and a variable
        // read is a binding in either spelling.
        const base = n.text
        if (base && base !== "this") {
          this.pushPhpBindingRead(relationships, { source: inFunction || "global", base, line: this.nodeLine(n), arm: "isInterpolationRead" })
        }
      }

      // PHP2 scope boundaries: closures get fresh frames (params +
      // `use`), arrows chain the enclosing frame (implicit capture), named
      // nested functions start fresh (no capture).
      let childScope = scope
      let childReceiverTypes = receiverTypes
      if (type === "anonymous_function") {
        const fresh: PhpValueScope = { bound: new Set<string>(), parent: null }
        this.collectPhpScopeBinds(n, fresh.bound)
        childScope = fresh
        childReceiverTypes = this.parameterReceiverTypes(n, owner)
      } else if (type === "arrow_function") {
        const chained: PhpValueScope = { bound: new Set<string>(), parent: scope }
        this.collectPhpScopeBinds(n, chained.bound)
        childScope = chained
        childReceiverTypes = this.parameterReceiverTypes(n, owner)
      } else if (type === "function_definition" || type === "method_declaration") {
        const freshFn: PhpValueScope = { bound: new Set<string>(), parent: null }
        this.collectPhpScopeBinds(n, freshFn.bound)
        childScope = freshFn
      }
      // PHP2: bare value reads. variable_name positions resolve through the
      // scope chain, then file-scope functions, then superglobals; `name`
      // positions resolve through file consts only. $this never reads.
      // Declaration, write, label, member-link, callee and type positions
      // never read (mirrored exactly in the oracle).
      if (type === "variable_name") {
        this.emitPhpVariableRead(n, parent, scope, scopeCtx, inFunction || "global", relationships)
      } else if (type === "name") {
        this.emitPhpConstRead(n, parent, scopeCtx, inFunction || "global", relationships)
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const child = n.namedChild(i)
        if (!child) continue
        // RECOVERY-ESCAPE, half 1 of 2 (half 2 is `pushRecoveredBodyDeclarations`, called by the
        // `function_definition`/`method_declaration` branches; the measurements that justify the
        // rule are in its header). A callable sitting DIRECTLY in a body the parser could not
        // close is not a nested function — it is the next member of the class, recovered into
        // the wrong parent. The escape publishes it and walks its subtree as the declaration it
        // is, so descending into it HERE as well would emit every call and read inside it TWICE:
        // once attributed to the damaged method and once to the member itself. The skip is
        // restricted to the ENTRY node's own children (`entry`), so a declaration nested
        // inside a deeper statement of the same damaged body keeps the old, single walk — that
        // shape is not published by the escape and skipping it here would LOSE its edges.
        if (entry && this.recoveryMisnestedCallable(node, child)) continue
        stack.push({ n: child, parent: n, scope: childScope, entry: false, receiverTypes: childReceiverTypes })
      }
    }
    const declaration = node.parent
    if (declaration && ["function_definition", "method_declaration"].includes(declaration.type)) {
      for (let index = firstRelationship; index < relationships.length; index++) {
        const edge = relationships[index]
        if (edge.source !== inFunction || edge.metadata?.fileLevel) continue
        edge.metadata ??= {}
        edge.metadata.sourceStartIndex ??= declaration.startIndex
      }
    }
  }

  /** Ordered PHP function lookup; only unqualified, unimported names fall back globally. */
  private functionCandidates(raw: string, ns: string | undefined): string[] {
    if (raw.startsWith("\\")) return [phpStripLeadingBackslashes(raw).toLowerCase()]
    const parts = raw.split("\\")
    if (parts[0].toLowerCase() === "namespace") return [[ns, ...parts.slice(1)].filter(Boolean).join("\\").toLowerCase()]
    if (parts.length > 1) return [this.resolveClassIdentity(raw, ns, this.activeClassAliases)]
    const imported = this.activeFunctionAliases.get(raw.toLowerCase())
    if (imported) return [imported.toLowerCase()]
    const local = [ns, raw].filter(Boolean).join("\\").toLowerCase()
    return ns ? [local, raw.toLowerCase()] : [local]
  }

  private processFunctionCall(
    node: Node,
    relationships: ASTEngine.UniversalRelationship[],
    _owner: string | undefined,
    ns: string | undefined,
    inFunction: string | undefined,
    detectedFrameworks: Set<string>,
    patterns: Set<string>,
  ): void {
    const nameNode = node.childForFieldName("function")
    if (!nameNode) return
    const callName = phpStaticCallableName(nameNode)
    if (!callName) return
    const functionCandidates = this.functionCandidates(nameNode.text, ns)
    // Only a known global builtin is safely omitted. Inside a namespace an
    // unqualified builtin spelling can name a project function in another file.
    if (functionCandidates.length === 1 && PHP_BUILTINS.has(functionCandidates[0])) return
    if (callName.toLowerCase() === "add_action" || callName.toLowerCase() === "add_filter") {
      detectedFrameworks.add("WordPress")
      patterns.add("Event-Driven Architecture (WP Hooks)")
    }
    // PHP-E (first review): first-class callable `foo(...)` never invokes —
    // the sole `...` argument creates a Closure. A tear-off references.
    if (this.isFirstClassTearOff(node)) {
      relationships.push({
        source: inFunction || "global",
        target: callName,
        type: ASTEngine.RelationshipType.Uses,
        confidence: 0.9,
        line_number: this.nodeLine(nameNode),
        metadata: { phpSpecific: true, isTearOff: true, phpFunctionReference: true, functionCandidates },
      })
      return
    }
    relationships.push({
      source: inFunction || "global",
      target: callName,
      type: ASTEngine.RelationshipType.Calls,
      confidence: 0.9,
      line_number: this.nodeLine(nameNode),
      metadata: { phpSpecific: true, phpFunctionReference: true, functionCandidates },
    })
  }

  /**
   * PHP-E: first-class callable syntax — the call's arguments consist solely
   * of the `...` placeholder (`$this->handler(...)`, `strlen(...)`,
   * `Widget::make(...)`). Mixed forms (`$f($x, ...)`) genuinely invoke (and
   * error-recover in the pinned grammar); only the sole-placeholder shape
   * is a non-invoking reference.
   */
  private isFirstClassTearOff(node: Node): boolean {
    const args = this.findChildByType(node, "arguments")
    if (!args) return false
    let sawPlaceholder = false
    for (let i = 0; i < args.namedChildCount; i++) {
      const c = args.namedChild(i)
      if (!c) continue
      if (c.type === "variadic_placeholder") {
        if (sawPlaceholder) return false
        sawPlaceholder = true
        continue
      }
      return false
    }
    return sawPlaceholder
  }

  /**
   * M60 — the OWNER a member-position edge carries, derived from the receiver node that the
   * call/read rules were already holding.
   *
   * ## WHY
   *
   * A php member is PUBLISHED as `(bare name, ownerName)` — `ownerName` is set on every method
   * and `pool-worker.ts:1007` carries it into the store — but the EDGE carried no owner, so
   * `$this->render()`, `self::render()`, `parent::render()` and `Widget::render()` all
   * published the same target string and were mutually indistinguishable. `render` is a method
   * on many classes, so a reverse walk has to pick one declaration by a rule nobody chose.
   * Unlike an owner published on the target name, this costs no extra parse: the receiver is
   * on hand at all six emission sites and was discarded.
   *
   * ## WHAT IT DELIBERATELY DOES NOT DO
   *
   * It returns `undefined` in three shapes, and each is a case where a guess would be worse
   * than nothing, because a WRONG owner points a reverse walk at a real method on the WRONG
   * class — that is wrong refactoring advice, not a missing edge:
   *
   *   (a) a plain variable without a stable single-class parameter type. Parameter
   *       inference declines writes, escapes, captures, and dynamic binding operations.
   *   (b) a chained receiver (`$this->svc->m()`) — the object's type is the PROPERTY's
   *       declared type. This analyzer does not infer property types, so there is nothing to
   *       read.
   *   (c) `parent::` in a class with NO declared base — `baseByClass` has no entry. This is
   *       the position `processObjectCreation` already takes for `new parent()`.
   *
   * A base that IS declared but lives in another file is NOT one of these: the owner is that
   * name, the edge is right, and it simply does not resolve in this file's symbol set. That
   * asymmetry is why this returns the name and lets resolution fail downstream rather than
   * dropping the edge here.
   *
   * ## HOW IT READS THE TREE
   *
   * Node types and FIELD names only, probed against the pinned grammar rather than assumed:
   *
   *   member_call_expression / nullsafe_member_call_expression   : fields object, name
   *   member_access_expression / nullsafe_member_access_expression : fields object, name
   *   scoped_call_expression                                    : fields scope, name
   *   scoped_property_access_expression                         : fields scope, name
   *   class_constant_access_expression                          : NO fields — children are
   *       POSITIONAL [scope, name], so that caller passes `null` and this reads namedChild(0).
   *
   * `self`/`static` map to the enclosing class and `parent` to the declared base, which is the
   * same reading `processObjectCreation` applies to `new self()`/`new static()`/`new parent()`
   * (`static` is late static binding; the compile-time class is the best a static read can say).
   */
  private memberOwner(
    node: Node,
    owner: string | undefined,
    receiverField: "object" | "scope" | null,
  ): { owner: string; ownerIdentity: string; receiverTypeEvidence?: string } | undefined {
    const receiver = receiverField === null
      ? (node.namedChildCount > 0 ? node.namedChild(0) : null)
      : node.childForFieldName(receiverField)
    if (!receiver) return undefined
    if (this.inTraitContext(node) && (receiver.type === "relative_scope" || receiver.text === "$this")) return undefined
    const ownIdentity = owner ? [this.activeNamespace, owner].filter(Boolean).join("\\").toLowerCase() : undefined
    if (receiver.type === "relative_scope") {
      const text = receiver.text.toLowerCase()
      if ((text === "self" || text === "static") && owner && ownIdentity) return { owner, ownerIdentity: ownIdentity }
      if (text === "parent" && owner && ownIdentity) {
        const identity = this.baseIdentityByClass.get(ownIdentity)
        const base = this.baseByClass.get(owner)
        if (identity && base) return { owner: base, ownerIdentity: identity }
      }
      return undefined
    }
    if (receiver.type === "name" || receiver.type === "qualified_name" || receiver.type === "relative_name") {
      return {
        owner: this.leafName(receiver.text),
        ownerIdentity: this.resolveClassIdentity(receiver.text, this.activeNamespace, this.activeClassAliases),
      }
    }
    if (receiver.type === "variable_name") {
      if (receiver.text === "$this") return owner && ownIdentity ? { owner, ownerIdentity: ownIdentity } : undefined
      const fact = this.activeReceiverTypes.get(receiver.text)
      // A LOCAL's type is fixed by its one assignment; a call written before that assignment
      // cannot use it (the position is carried for exactly this test).
      if (!fact) return undefined
      if (fact.assignedAt !== undefined && fact.assignedAt > node.startIndex) return undefined
      return fact
    }
    // `$this->prop->m()`: the property's DECLARED type is the receiver's declaration, and this
    // file writes it. Only a property of THIS class is used — an inherited one is another
    // compilation unit's declaration, and a guess would be worse than nothing.
    if (receiver.type === "member_access_expression" || receiver.type === "nullsafe_member_access_expression") {
      if (this.inTraitContext(node) || !owner) return undefined
      const object = receiver.childForFieldName("object")
      const nameNode = receiver.childForFieldName("name")
      if (object?.type !== "variable_name" || object.text !== "$this") return undefined
      if (nameNode?.type !== "name" || this.isBracedMemberName(receiver)) return undefined
      const declared = this.propertyTypesByClass.get(owner)?.get(nameNode.text)
      if (!declared) return undefined
      return {
        owner: this.leafName(declared),
        ownerIdentity: this.resolveClassIdentity(declared, this.activeNamespace, this.activeClassAliases),
        receiverTypeEvidence: "stable-property",
      }
    }
    return undefined
  }

  /**
   * `metadata` for a member-position edge, carrying `owner` ONLY when one was derived.
   *
   * The key is OMITTED rather than set to `undefined`/`null`, so a consumer can test presence,
   * and so `meta.owner: null` in a fixture ("this edge must NOT carry an owner") is a real
   * assertion about the absent case rather than a vacuous one.
   */
  private withMemberOwner(
    meta: Record<string, unknown>,
    owner: { owner: string; ownerIdentity: string; receiverTypeEvidence?: string } | undefined,
  ): Record<string, unknown> {
    return owner === undefined ? { ...meta, phpMemberReference: true } : { ...meta, phpMemberReference: true, ...owner }
  }

  /**
   * PHP-TESTBASE — a `$this->assertSame(...)` in a class that extends PHPUnit's `TestCase` names a
   * method the PROJECT does not declare. PHPUnit owns it, so it is an external by construction.
   *
   * MEASURED on the phpmyadmin store (1,987 files): `calls` GAP was **13,909** and the top targets were
   * `assertSame` 3,561 · `__` 3,262 · `assertStringContainsString` 1,059 · `willReturn` 419 · `assertTrue`
   * 403 · `expects` 331. Every one is an inherited assertion or a double-builder call. None can name a
   * project declaration, and the analyzer wrote no key at all for them — the same shape as clojure's
   * `isLibraryDep` (`S2-51`): the evidence was knowable and unwritten.
   *
   * The test is the DECLARED HERITAGE, not the method name: a class whose `extends` names `TestCase` (or
   * any `PHPUnit\...` class — `PHPUnit\Framework\TestCase`, `PHPUnit\Framework\MockObject\MockBuilder`
   * consumers) is a test class, and EVERY unresolvable member call inside it is framework surface. That
   * keeps `$this->save()` in an ordinary class untouched, because that class does not extend TestCase.
   *
   * This flag is a claim about the BASE CLASS, which the tree states; it is not a guess about the method.
   */
  private isPhpTestClassContext(node: Node | null): boolean {
    for (let current = node; current; current = current.parent) {
      if (current.type !== "class_declaration" && current.type !== "anonymous_class") continue
      for (const clause of current.namedChildren) {
        if (!clause || clause.type !== "base_clause") continue
        for (const parent of clause.namedChildren) {
          if (!parent) continue
          const written = parent.text
          if (written === "TestCase" || written.endsWith("\\TestCase") || written.includes("PHPUnit\\")) return true
        }
      }
      return false
    }
    return false
  }

  /** Parameters PLUS single-assignment `new` locals of the same body (see the helper's header). */
  private mergedReceiverTypes(declaration: Node | null, body: Node, owner: string | undefined): ReadonlyMap<string, PhpReceiverType> {
    const parameters = this.parameterReceiverTypes(declaration, owner)
    if (this.inTraitContext(body)) return parameters
    const locals = stablePhpLocalReceivers(declaration, raw => {
      const reference = this.classReference(raw, owner)
      const identity = reference.targetIdentity
      return typeof identity === "string" ? { owner: this.leafName(raw), ownerIdentity: identity } : undefined
    }, n => this.isPhpBindSite(n))
    if (locals.size === 0) return parameters
    const merged = new Map(parameters)
    for (const [name, fact] of locals) if (!merged.has(name)) merged.set(name, fact)
    return merged
  }

  /**
   * Declared property types of each class-like declaration in THIS file: `$this->prop->m()`.
   *
   * One pre-pass rather than the member walk, because a chain can be written BEFORE the
   * property's declaration (PHP does not require declaration order) and the walk visits members
   * in source order. Only a SINGLE named type qualifies — a union/intersection states no unique
   * receiver declaration, the same rule the parameter reader applies. Promoted constructor
   * parameters are properties too and are collected from the promotion itself.
   */
  private collectPropertyTypes(rootNode: Node): void {
    const stack: Node[] = [rootNode]
    while (stack.length > 0) {
      const n = stack.pop()!
      if (PHP_TYPE_DECLARATIONS.has(n.type)) {
        const name = n.childForFieldName("name")?.text
        const body = n.childForFieldName("body") ?? this.findChildByType(n, "declaration_list")
        if (name && body) {
          const types = new Map<string, string>()
          for (const member of body.namedChildren) {
            if (!member) continue
            if (member.type === "method_declaration" && member.childForFieldName("name")?.text.toLowerCase() === "__construct") {
              for (const parameter of member.childForFieldName("parameters")?.namedChildren ?? []) {
                if (parameter?.type !== "property_promotion_parameter") continue
                const declaration = namedPhpTypeText(parameter.childForFieldName("type"))
                const varName = phpVariableBareText(parameter.childForFieldName("name")?.text)
                if (declaration && varName) types.set(varName, declaration)
              }
              continue
            }
            if (member.type !== "property_declaration") continue
            const declaration = namedPhpTypeText(member.childForFieldName("type"))
            if (!declaration) continue
            for (const element of member.namedChildren) {
              if (element?.type !== "property_element") continue
              const varNode = this.findChildByType(element, "variable_name")
              const varName = phpVariableBareText(varNode?.text)
              if (varName) types.set(varName, declaration)
            }
          }
          if (types.size > 0) this.propertyTypesByClass.set(name, types)
        }
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const child = n.namedChild(i)
        if (child) stack.push(child)
      }
    }
  }

  private parameterReceiverTypes(node: Node | null, owner: string | undefined): ReadonlyMap<string, PhpReceiverType> {
    return stablePhpParameterReceivers(node, raw => {
      if (this.inTraitContext(node) && ["self", "parent", "static"].includes(raw.toLowerCase())) return undefined
      const reference = this.classReference(raw, owner)
      const identity = reference.targetIdentity
      return typeof identity === "string" ? { owner: this.leafName(raw), ownerIdentity: identity } : undefined
    })
  }

  private inTraitContext(node: Node | null): boolean {
    for (let current = node; current; current = current.parent) {
      if (["class_declaration", "trait_declaration", "interface_declaration", "enum_declaration", "anonymous_class"].includes(current.type)) {
        return current.type === "trait_declaration"
      }
    }
    return false
  }

  /** Canonical PHP class identities for consumers that must not fall back to a leaf. */
  private classHeritageIdentities(node: Node, name: string, namespace: string | undefined, aliases: ReadonlyMap<string, string>): string[] {
    const own = [namespace, name].filter(Boolean).join("\\").toLowerCase()
    const identities: string[] = []
    for (const clause of node.namedChildren) {
      if (!clause || (clause.type !== "base_clause" && clause.type !== "class_interface_clause")) continue
      for (const parent of clause.namedChildren) {
        if (!parent) continue
        const identity = this.resolveClassIdentity(parent.text, namespace, aliases)
        if (identity !== own && !identities.includes(identity)) identities.push(identity)
      }
    }
    return identities
  }

  /** Namespace binding of a written class type, separate from its display leaf. */
  private classReference(raw: string, owner: string | undefined): Record<string, unknown> {
    const own = owner ? [this.activeNamespace, owner].filter(Boolean).join("\\").toLowerCase() : undefined
    const relative = raw.toLowerCase()
    if (relative === "static") return { phpTypeReference: true, lateStaticBinding: true }
    const targetIdentity = relative === "self" ? own
      : relative === "parent" ? (own ? this.baseIdentityByClass.get(own) : undefined)
      : this.resolveClassIdentity(raw, this.activeNamespace, this.activeClassAliases)
    return { phpTypeReference: true, ...(targetIdentity ? { targetIdentity } : {}) }
  }

  private recordDeclaredType(node: Node, owner: string | undefined): void {
    const consumerBound = this.inTraitContext(node) && ["self", "parent"].includes(node.text.toLowerCase())
    this.declaredTypeIdentities.set(node.startIndex, consumerBound
      ? { phpTypeReference: true, consumerBoundType: true } : this.classReference(node.text, owner))
    if (node.text.toLowerCase() !== "parent" || !owner) return
    const parent = this.baseByClass.get(owner)
    if (parent) this.declaredParentDisplays.set(node.startIndex, parent)
  }

  private processMethodCall(
    node: Node,
    relationships: ASTEngine.UniversalRelationship[],
    inFunction: string | undefined,
    owner: string | undefined,
  ): void {
    const nameNode = node.childForFieldName("name")
    const methodName = nameNode?.text
    if (!methodName) return
    const memberOwner = this.memberOwner(node, owner, "object")
    // PHP-E: `$this->handler(...)` is a tear-off reference, never a call.
    if (this.isFirstClassTearOff(node)) {
      relationships.push({
        source: inFunction || "global",
        target: methodName,
        type: ASTEngine.RelationshipType.Uses,
        confidence: 0.9,
        line_number: this.nodeLine(nameNode),
        metadata: this.withMemberOwner({ phpSpecific: true, isTearOff: true }, memberOwner),
      })
      return
    }
    relationships.push({
      source: inFunction || "global",
      target: methodName,
      type: ASTEngine.RelationshipType.Calls,
      confidence: 0.9,
      line_number: this.nodeLine(nameNode),
      metadata: this.withTestBaseExternal(this.withMemberOwner({ phpSpecific: true }, memberOwner), node),
    })
  }

  private processScopedCall(
    node: Node,
    relationships: ASTEngine.UniversalRelationship[],
    inFunction: string | undefined,
    owner: string | undefined,
  ): void {
    const nameNode = node.childForFieldName("name")
    const methodName = nameNode?.text
    if (!methodName) return
    // M60: the scope names the class outright (`Foo::m()`, `\A\B\Cls::m()`) or is a
    // `relative_scope` (`self`/`static`/`parent`). The receiver field is `scope` here, not
    // `object` — probed, not assumed; see `memberOwner`.
    const memberOwner = this.memberOwner(node, owner, "scope")
    // PHP-E: `Widget::make(...)` is a tear-off reference, never a call.
    if (this.isFirstClassTearOff(node)) {
      relationships.push({
        source: inFunction || "global",
        target: methodName,
        type: ASTEngine.RelationshipType.Uses,
        confidence: 0.9,
        line_number: this.nodeLine(nameNode),
        metadata: this.withMemberOwner({ phpSpecific: true, isTearOff: true }, memberOwner),
      })
      return
    }
    relationships.push({
      source: inFunction || "global",
      target: methodName,
      type: ASTEngine.RelationshipType.Calls,
      confidence: 0.9,
      line_number: this.nodeLine(nameNode),
      metadata: this.withTestBaseExternal(this.withMemberOwner({ phpSpecific: true }, memberOwner), node),
    })
  }

  /**
   * PHP-TESTBASE — attach the external claim when a member CALL sits in a class that extends PHPUnit's
   * `TestCase`. Kept separate from `withMemberOwner` because that helper is ALSO used by the member-read
   * and tear-off paths, and only a CALL inside a test class carries this claim.
   */
  private withTestBaseExternal(meta: Record<string, unknown>, node: Node): Record<string, unknown> {
    if (!this.isPhpTestClassContext(node)) return meta
    return { ...meta, isExternalTarget: true, externalReason: "php-test-base-method" }
  }

  private processObjectCreation(
    node: Node,
    relationships: ASTEngine.UniversalRelationship[],
    owner: string | undefined,
    inFunction: string | undefined,
  ): void {
    // object_creation_expression has no named field for the type; the first
    // named child is the class/interface name (or relative_scope for new self).
    let target: string | undefined
    // The node that NAMES the instantiates edge: the class name child (#929).
    let targetNode: Node | null = null
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (!child) continue
      if (child.type === "name" || child.type === "qualified_name" || child.type === "relative_name") {
        // Probe-verified 2026-09-01 (pinned grammar): `new self()/parent()/static()`
        // parses as object_creation_expression > name — relative_scope never
        // appears for these. PHP semantics:
        //   self   -> the enclosing class (compile-time class of the method)
        //   static -> late static binding; statically best-effort = owner
        //   parent -> the DECLARED base class of owner. Unresolvable (no base,
        //             or owner is not a class) emits NOTHING — a wrong edge
        //             is worse than no edge.
        const relative = child.text.toLowerCase()
        if (relative === "self" || relative === "static" || relative === "parent") {
          if (relative === "parent") {
            target = owner ? this.baseByClass.get(owner) : undefined
          } else {
            target = owner
          }
        } else {
          target = this.leafName(child.text)
        }
        targetNode = child
        break
      }
      if (child.type === "relative_scope") {
        // new self / new static / new parent (PHP semantics):
        //   self   -> the enclosing class (compile-time class of the method)
        //   static -> late static binding; statically best-effort = owner
        //   parent -> the DECLARED base class of owner. Unresolvable (owner
        //             has no base, or owner is not a class) emits NOTHING —
        //             a wrong edge is worse than no edge.
        if (child.text.toLowerCase() === "parent") {
          target = owner ? this.baseByClass.get(owner) : undefined
        } else {
          target = owner
        }
        targetNode = child
        break
      }
    }
    const consumerBound = !!targetNode && this.inTraitContext(node) && ["self", "parent", "static"].includes(targetNode.text.toLowerCase())
    if (consumerBound) target = targetNode!.text
    if (!target || !targetNode) return
    relationships.push({
      source: inFunction || "global",
      target,
      type: ASTEngine.RelationshipType.Instantiates,
      confidence: consumerBound || targetNode?.text.toLowerCase() === "static" ? 0.65 : 0.9,
      line_number: this.nodeLine(targetNode),
      metadata: { phpSpecific: true, isNew: true, ...(consumerBound
        ? { phpTypeReference: true, consumerBoundType: true } : this.classReference(targetNode.text, owner)),
        ...(!inFunction ? { fileLevel: true } : {}) },
    })
  }

  // ========================================================================
  // HELPERS
  // ========================================================================

  /**
   * M60 NAMESPACE CONTAINMENT — the namespace each top-level declaration sits
   * in, keyed by that declaration node's `startIndex`.
   *
   * Only the SEMICOLON form needs an index. The braced form nests its
   * declarations inside the `namespace_definition`'s own `compound_statement`,
   * so the walk reaches them with `ns` already set and they must NOT appear
   * here (a `namespace_definition` carrying a `compound_statement` is therefore
   * skipped, and its children are left to the normal descent).
   *
   * A file may carry several namespace blocks (`namespace A; ... namespace B;
   * ...`), and a semicolon form's scope runs to the next declaration or to end
   * of file. `use`/`declare` statements between blocks belong to the namespace
   * in force at that point, which is why the running value is not reset by
   * anything except the next `namespace_definition`.
   *
   * Byte offsets rather than child indices: the walk looks nodes up by identity
   * and web-tree-sitter re-creates the Node wrapper per call, so an index into
   * `namedChildren` would not be a stable key. `startIndex` is a value on the
   * node itself and is unique within a file.
   */
  private namespaceSegments(program: Node): Map<number, string> {
    const out = new Map<number, string>()
    let current: string | undefined
    for (let i = 0; i < program.namedChildCount; i++) {
      const child = program.namedChild(i)
      if (!child) continue
      if (child.type === "namespace_definition") {
        // The braced form owns a `compound_statement`; its declarations are
        // children of that and the normal descent already reaches them.
        if (this.findChildByType(child, "compound_statement")) continue
        const nsName = this.findChildByType(child, "namespace_name")?.text
        if (nsName) current = nsName
        continue
      }
      if (current) out.set(child.startIndex, current)
    }
    return out
  }

  /**
   * PHP2: push a declaration's non-body children (attributes, signatures)
   * for the extractive walk. Bodies belong to walkBody; heritage and names
   * belong to no value rule — but defaults, const initializers and
   * attribute arguments genuinely read (consts/globals via file frame).
   */
  /** Class-like owners: a recovered declaration under one of these publishes as a MEMBER. */
  /**
   * M60 php round — MEMBER IDENTITY: a class-like member's `qualifiedName` is `Owner.member`.
   *
   * ## Why this is not cosmetic
   *
   * The store resolves a relationship target by `qualified_name` EXACT match before anything else
   * (`src/ast/parallel-indexer.ts` strategy 1: `WHERE target_external = _res_qname.qualified_name`),
   * and that index is built `SELECT qualified_name, MIN(id) ... GROUP BY qualified_name` — a
   * deterministic winner for a DUPLICATE qualified name, which is the right rule when a qualified
   * name really identifies one thing. php published NEITHER `qualifiedName` nor `metadata.fqn` for a
   * member, so the store's `qualified_name` was the BARE member name and that index degenerated into
   * a name index whose tie-break is `MIN(id)` — the alphabetically first file. MEASURED on four
   * fixture files, before this change:
   *
   * ```
   *   goDirect          -> persist   landed on AlphaStore::persist    (written in GammaStore)
   *   goInherited       -> persist   landed on AlphaStore::persist    (written in a BetaStore subclass)
   *   goPlain           -> persist   landed on AlphaStore::persist    (a LOCAL VARIABLE's class — unknowable)
   *   goTwoAncestors    -> dup       landed on DupIface::dup          (two ancestors declare it)
   * ```
   *
   * Every one of those is a WRONG answer published as a resolved edge, and the failure is silent in
   * the expensive direction: a reverse walk from `AlphaStore::persist` reports callers in files that
   * never mentioned it. The lane's ambiguity census could not see it either, because the census
   * measures the ANALYZER's endpoint resolvability against the analyzer's own symbol set and never
   * asks what the store then bound it to — 48.3% of endpoints are "ambiguous" there while the store
   * was quietly resolving a large share of them to an arbitrary declaration.
   *
   * Publishing the owner-qualified spelling restores the index's contract. Three consequences, all
   * of them wanted:
   *
   *   1. a BARE member target no longer matches a member's qualified name, so an ambiguous member
   *      read is left UNRESOLVED (NULL, the honest state) instead of being attached to whichever
   *      declaration sorts first;
   *   2. the member reads the analyzer CAN prove — the ones carrying `metadata.owner` — are resolved
   *      by owner and ancestor walk (`src/ast/member-owner-resolution.ts`), which is a rule rather
   *      than a tie-break;
   *   3. `overrides` targets are ALREADY spelled `Owner.member`, so they now match this index
   *      exactly, and `retargetCrossFileOverrides` — whose `methodsByOwner` is built from
   *      `qualified_name` ending in `.${name}` and therefore found NOTHING for php, however
   *      populated `super_types` was — becomes able to do its job for this language at all.
   *
   * Deliberately NOT set on symbols whose owner is a NAMESPACE: a top-level function's `fqn` is
   * already `${ns}\\${name}` (PHP's own spelling, backslash-qualified), and a dotted alias would be a
   * second identity for one declaration. `metadata.fqn` is left alone for the same reason — this
   * publishes the one field the store's resolver reads.
   */
  private publishMemberIdentity(symbols: ASTEngine.UniversalSymbol[]): void {
    for (const s of symbols) {
      if (!s.ownerName || !this.isClassLikeOwnerKind(s.ownerKind)) continue
      s.qualifiedName = `${s.ownerName}.${s.name}`
    }
  }

  /**
   * RE-SPELL a member-position target `Owner.member` — but ONLY where the FILE ITSELF proves it.
   *
   * ## Why this is a proof and not a preference
   *
   * The lane's own census priced the ambiguity levers and this is the one the tree can settle: an
   * edge that already carries `metadata.owner` (the receiver was `$this->`, `self::`, `static::`,
   * `parent::`, or a NAMED class — the analyzer derived the class, it did not guess it) AND a
   * class-like member named exactly `<owner>.<target>` is published by THIS file means the
   * qualified name resolves to that very symbol. The qualified name's declarations are a SUBSET of
   * the bare name's, so ambiguity can only fall and resolution can only rise — measured, not
   * asserted: the whole-population probe reports no case where the qualified target added a
   * declaration.
   *
   * The lane's doc calls the alternative — preferring same-FILE or same-NAMESPACE candidates —
   * "a rule nobody chose", and refuses it. This refuses it too: nothing here picks between rivals,
   * because there is exactly one declaration the target could mean once it is spelled out.
   *
   * ## What it is worth, measured (whole admitted population, 5,094 files)
   *
   *   28,901 edges are provable this way. 12,849 of them name a target with MORE THAN ONE
   *   declaration today — `schema` 25 ways, `config` 17 — and become exactly-one: those move from
   *   `amb(decl)` to `resolved`, with `unresolved` untouched. The other 11,785 are already unique
   *   by name; they stay resolved and stop being a name lookup that production answers with
   *   `ORDER BY is_declaration, file_id, language, s.id LIMIT 1`, whose lexicographic id tie-break
   *   the indexer's own control arm measures as the WRONG symbol in 37,318 of 49,729 cases. The
   *   remaining 4,267 stay ambiguous even qualified, because two classes of the same leaf name in
   *   one project declare the member — a real name collision, not a spelling defect.
   *
   * Tool: validation/m14/fixtures/php/tools/owner-qualification-probe.mts.
   *
   * NOT DONE, deliberately: the store-side stage that resolves a read through the class's
   * ANCESTORS (census: 24,223). It needs another file's declaration, so proving it here is
   * impossible; it belongs to `src/ast/member-owner-resolution.ts`, outside this lane's paths.
   */
  private qualifyProvenMemberTargets(
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
  ): number {
    const members = new Map<string, Set<string>>()
    const classes = symbols.filter(s => this.isClassLikeOwnerKind(s.kind))
    for (const s of symbols) {
      if (!s.ownerName || !this.isClassLikeOwnerKind(s.ownerKind)) continue
      const owners = classes.filter(owner => owner.name === s.ownerName && owner.kind === s.ownerKind &&
        owner.range.startLine <= s.range.startLine && owner.range.endLine >= s.range.endLine)
      if (owners.length !== 1) continue
      const identity = String(owners[0]!.metadata?.fqn ?? owners[0]!.name).toLowerCase()
      const key = `${identity}.${s.name}`
      const kinds = members.get(key) ?? new Set<string>()
      kinds.add(s.kind)
      members.set(key, kinds)
    }
    if (members.size === 0) return 0
    let n = 0
    for (const r of relationships) {
      if (r.type !== ASTEngine.RelationshipType.Uses && r.type !== ASTEngine.RelationshipType.Calls) continue
      const md = r.metadata as Record<string, unknown> | undefined
      // NARROW `md` ITSELF, not just its `owner` field: reading the owner through optional chaining
      // leaves `md` possibly-undefined at the write below, which is where the repo's strict typecheck
      // caught this (`TS18048`). The behaviour is identical — an edge with no metadata has no owner,
      // so it was skipped either way — and a non-null assertion here would have hidden the question
      // rather than answered it.
      if (!md) continue
      // Parameter types infer a receiver declaration. Keep the written member
      // spelling; this pass reserves qualification for explicit receiver syntax.
      if (typeof md.receiverTypeEvidence === "string" && md.receiverTypeEvidence.length > 0) continue
      const owner = md.owner
      if (typeof owner !== "string" || owner.length === 0) continue
      const identity = typeof md.ownerIdentity === "string" ? md.ownerIdentity : owner.toLowerCase()
      const tgt = String(r.target ?? "")
      if (tgt.length === 0 || tgt.startsWith(`${owner}.`)) continue
      const key = `${owner}.${tgt}`
      const kinds = members.get(`${identity}.${tgt}`)
      if (!kinds) continue
      const matchesKind = r.type === ASTEngine.RelationshipType.Calls || md.isTearOff === true
        ? kinds.has(ASTEngine.SymbolKind.Method)
        : md.isConstFetch === true ? kinds.has(ASTEngine.SymbolKind.Constant) || kinds.has(ASTEngine.SymbolKind.EnumMember)
        : md.isMemberRead === true ? kinds.has(ASTEngine.SymbolKind.Property) : true
      if (!matchesKind) continue
      r.target = key
      md.resolvedBy = "owner-member-identity"
      n++
    }
    return n
  }

  /**
   * THE FILE CLAIM FOR AN INCLUDE PATH — `importProjectFile`, emitted only where the project's own
   * admitted list can confirm the target.
   *
   * ## The defect this closes, measured
   *
   * `include`/`require` emits the path AS WRITTEN, and in this corpus **188 of 208** such paths carry
   * a PHP magic constant: `require __DIR__ . '/../vendor/autoload.php'` becomes the target
   * `__DIR__/../vendor/autoload.php`. `__DIR__` is the directory of THE FILE BEING ANALYZED and
   * `__FILE__` is that file — both are known here, in pure String, with no filesystem — but kept
   * literal they are strings that can never match anything: **0 of the 188 verified** against the
   * project's admitted list. Resolving them, in pure String, moves **145** of them onto files the
   * project really carries. Whole-population instrument:
   * `validation/m14/fixtures/php/tools/magic-constant-include-probe.mts`.
   *
   * ## Why `.php` and why `statSync`, in that order
   *
   * The arbiter's facts are the lane's ADMITTED file list, which holds `.php` paths only, so a claim
   * about any other file can never verify — restricting the candidate is required by the key space
   * rather than chosen for convenience, and it is what removes the single disagreement the cross-tab
   * found (a `.inc` include that exists on disk and is not admitted). The `statSync` guard then
   * removes the 42 candidates that do not exist at all (untracked `vendor/`, a sibling checkout).
   * Measured over the whole population after both guards: **verify 145, REFUTE 0** — and a miss
   * REFUTES, which is why the guard is not optional.
   *
   * ## What it does NOT do
   *
   * The TARGET stays the path as written. The claim names the file the project can confirm
   * (`metadata.importProjectFile`), which is a statement ABOUT the target rather than a rewrite of
   * it, and resolving `__DIR__` into the target would invent a spelling no document contains.
   */
  private claimResolvableIncludes(
    relationships: ASTEngine.UniversalRelationship[],
    filePath: string,
    projectRoot: string | null,
  ): number {
    if (projectRoot === null || projectRoot.length === 0) return 0
    // THE REPLACEMENT VALUES MUST STAY PROJECT-RELATIVE, and that is a fact about the guard worth
    // stating where it bites: the substitution happens INSIDE `fileClaimForTarget` and BEFORE its
    // shape check, so an ABSOLUTE `__DIR__` makes the whole target absolute and the guard refuses it
    // as a path — which is exactly what happened the first time this pass was put on the guard, and
    // it cost 145 claims (extOK 6,443 -> 6,298) before the values below were made relative. A file at
    // the project root has an empty directory, and `.` is the spelling that keeps the target relative.
    const root = path.resolve(projectRoot)
    const fileRel = path.relative(root, filePath).split(path.sep).join("/")
    const slash = fileRel.lastIndexOf("/")
    const dirRel = slash < 0 ? "." : fileRel.slice(0, slash)
    let n = 0
    for (const r of relationships) {
      // THE TYPE TEST MOVED WITH THE RELABEL, AND IT WOULD HAVE COST 145 VERIFIED CLAIMS TO MISS.
      // Before 2026-10-23 include/require rows were stored as `imports`; they are `part_of` now.
      // This pass is what attaches `metadata.importProjectFile` — the FILE CLAIM the incoming
      // gate verifies against the project's own admitted list (measured: verify 145, REFUTE 0) —
      // so filtering on the old label here would silently drop every claim from every relocated
      // row and move them from `extOK` into `otherUnresolved` while the analyzer looked correct.
      // BOTH labels are accepted because the pass is about the WRITTEN CONSTRUCT (read from
      // `metadata.relationshipType`), not about the stored label — and the label is crossed once
      // more in this file's lifetime, so the construct is the stable key.
      if (r.type !== ASTEngine.RelationshipType.Imports && r.type !== ASTEngine.RelationshipType.PartOf) continue
      const md = r.metadata as Record<string, unknown> | undefined
      if (md?.relationshipType !== "include_path") continue
      const written = String(r.target ?? "")
      if (written.length === 0) continue
      // ON THE SHARED GUARD since 2026-10-11. The admitting is the guard's — shape, project
      // boundary, admitted extension (`.php`, which is exactly the lane's admitted list), and
      // `statSync` — while the MAGIC CONSTANTS stay this lane's, because they are the one thing only
      // the analyzer knows: `__DIR__` is this file's directory and `__FILE__` is this file, both in
      // pure String. `dirname(__FILE__)` is passed as its own key so the substitution happens before
      // the bare `__FILE__` (the guard substitutes longest-key-first for exactly this reason).
      const claim = fileClaimForTarget({
        projectRoot,
        filePath,
        written,
        admittedExtensions: ["php"],
        magicConstants: { "dirname(__FILE__)": dirRel, "__DIR__": dirRel, "__FILE__": fileRel },
      })
      if (claim === null) continue
      md!.importProjectFile = claim
      n++
    }
    return n
  }

  private isClassLikeOwnerKind(kind: ASTEngine.SymbolKind | undefined): boolean {
    return kind === ASTEngine.SymbolKind.Class || kind === ASTEngine.SymbolKind.Interface ||
      kind === ASTEngine.SymbolKind.Trait || kind === ASTEngine.SymbolKind.Enum
  }

  /**
   * RECOVERY MIS-NESTING — the ONE predicate the recovery-escape rests on, asked by both halves
   * of it so they cannot drift apart: `walkBody` skips this child when the escape will publish
   * it, and `pushRecoveredBodyDeclarations` publishes exactly what `walkBody` skips. A predicate
   * answered differently by the two halves is either a lost subtree (skipped, never published)
   * or a doubled one (published, still walked).
   *
   * True when `child` is a DIRECT child of `body` that is a NAMED callable declaration and
   * `body` is a `compound_statement` the parser errored inside.
   *
   * WHY THE PARENT MUST BE DAMAGED, and why this is not a general "nested functions are
   * members" rule: in a body the parser read correctly, a nested `function` really is a nested
   * function — PHP hoists it as a GLOBAL when the enclosing code runs, this lane already models
   * that for resolution (`collectPhpFileScope` registers it as a file-scope function value), and
   * publishing such a declaration as a class member would be a fabrication. The rule fires only
   * where the tree is known to be wrong about structure, which is the case the lane's own
   * `php/error-recovery` contract already speaks to: "the declarations AROUND it still publish,
   * INCLUDING THE ONES AFTER IT — degradation is PARTIAL, not total".
   *
   * WHY THE NAME IS REQUIRED: the escape publishes by pushing a frame, and a frame for a
   * nameless callable would publish nothing while the skip above had already stopped the only
   * other walk over its subtree — a silent LOSS of every call and read inside it, which is the
   * failure mode this whole lane treats as worse than a missing symbol.
   *
   * MEASURED, on the shape that produced it: `FSharp.Formatting/csharp/MarkdownSharpTests/source/
   * php/markdown.php:910` writes PHP-8-REMOVED curly-brace offset syntax
   * (`$level = $matches[2]{0} == '=' ? 1 : 2;`), the grammar errors there, and the enclosing
   * method's body is left open — `method_declaration _doHeaders_callback_setext 905-1575 >
   * compound_statement 905-1575 > the next twenty members`. Twenty declarations in one file, and
   * the corpus's ENTIRE residue in the lane's `DECLARED_IN_TREE_NOT_PUBLISHED` bucket: 19 `calls`
   * edges naming methods this file declares and the store never received. Bisected rather than
   * guessed: replacing that one expression with `$matches[2][0]` moves 11 of 12 members back to
   * direct children of the declaration_list (nested 9 -> 0), while the file's OTHER legacy offset
   * (`switch ($token{0})` at 1560) does not — the two damage sites have different effects, only
   * the first swallows, and a rule keyed on "the file has errors" rather than on this shape would
   * have fired on both.
   *
   * WHY THIS PREDICATE AND NOT THE ESCAPE'S WHOLE TYPE SET: the skip it answers for may only
   * cover a declaration whose subtree the escape then WALKS. A callable's subtree is walked by
   * its own frame (params, body), so skipping it here loses nothing. A `const_declaration` or
   * `property_declaration` is different: their branches publish symbols from the declaration and
   * never walk the initialiser, so the VALUE's reads live only in this walk — skipping them here
   * would silently drop them. Those two are therefore published WITHOUT being skipped
   * (`pushRecoveredBodyDeclarations`), which adds symbols and leaves every edge exactly where it
   * already was. One predicate for the paired halves, one list for the publish-only half.
   */
  private recoveryMisnestedCallable(body: Node, child: Node): boolean {
    if (child.type !== "function_definition" && child.type !== "method_declaration") return false
    if (body.type !== "compound_statement" || !body.hasError) return false
    return child.childForFieldName("name") !== null
  }

  /**
   * RECOVERY-ESCAPE, half 2 of 2 — publish the declarations recovery nested into the wrong
   * parent. See `recoveryMisnestedCallable` for the predicate, the measurements and the scope,
   * and the skip in `walkBody` for the other half.
   *
   * Frames are pushed with the CURRENT owner, so a swallowed declaration inside a class member's
   * body becomes a member of that class (the source writes it in the class body), and one inside
   * a top-level function's body becomes a top-level function under the namespace in force — the
   * same reading at both levels, which is what makes this one rule and not two. `inFunction` is
   * cleared so the declaration's own body attributes its edges to ITS name rather than to the
   * damaged method it was nested in; that attribution is the reason the escape consumes the
   * subtree in `walkBody` instead of leaving it to two walks.
   *
   * Returns the number of declarations escaped, so a caller could report it. It is NOT wired to a
   * pattern or a metadata counter: an aggregate nobody reads is the shape this lane keeps
   * finding, and the per-file evidence lives in `validation/m14/fixtures/php/
   * recovery-swallowed-members.*` plus the corpus audit instead.
   */
  private pushRecoveredBodyDeclarations(
    body: Node,
    stack: { node: Node; owner: string | undefined; ownerKind: ASTEngine.SymbolKind | undefined; ns: string | undefined; inFunction: string | undefined; scope: PhpValueScope; recoveredFromBody?: boolean }[],
    owner: string | undefined,
    ownerKind: ASTEngine.SymbolKind | undefined,
    ns: string | undefined,
    scope: PhpValueScope,
  ): number {
    if (!body.hasError) return 0
    let pushed = 0
    for (let i = body.namedChildCount - 1; i >= 0; i--) {
      const child = body.namedChild(i)
      if (!child) continue
      // Publish-only declarations: no skip in `walkBody`, because their branches do not walk the
      // initialiser and this walk is the only reader of the value (see the predicate's header).
      const publishOnly = child.type === "const_declaration" || child.type === "property_declaration"
      if (!publishOnly && !this.recoveryMisnestedCallable(body, child)) continue
      stack.push({ node: child, owner, ownerKind, ns, inFunction: undefined, scope, recoveredFromBody: true })
      pushed++
    }
    return pushed
  }

  private pushNonBodyChildren(
    node: Node,
    stack: { node: Node; owner: string | undefined; ownerKind: ASTEngine.SymbolKind | undefined; ns: string | undefined; inFunction: string | undefined; scope: PhpValueScope }[],
    owner: string | undefined,
    ownerKind: ASTEngine.SymbolKind | undefined,
    ns: string | undefined,
    scope: PhpValueScope,
    callableHeader = false,
  ): void {
    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (!c) continue
      // `attribute_list` and `formal_parameters` are NOT descended here for a
      // callable: they are owned by walkCallableHeader, which runs the BODY
      // walker over them (see its header for why). The branch is still live for
      // class/interface/trait/enum declarations, where truth's inBody is false
      // and the extracted walk's subset is the correct semantics.
      if (c.type === "attribute_list" || c.type === "formal_parameters") {
        if (callableHeader) continue
        for (let j = c.namedChildCount - 1; j >= 0; j--) {
          const g = c.namedChild(j)
          if (g) stack.push({ node: g, owner, ownerKind, ns, inFunction: undefined, scope })
        }
      }
    }
  }

  /**
   * A NAMED callable's declaration header — its parameter list and its
   * attribute list — is walked with the BODY walker.
   *
   * Why: the differential oracle gates its read rules on `inBody`, and that
   * boundary is the callable's whole SUBTREE, not just its body. Both the
   * parameter list and the attribute list sit inside it, so truth reads them
   * with the full rule set (a parameter DEFAULT and an attribute ARGUMENT are
   * expressions evaluated at call time — the same category as the field
   * default / const initializer this lane already reads). The extracted walk
   * visits those positions with a SUBSET of its read rules (file-const `name`
   * reads and variable reads only — no class-constant, static-property or
   * member branch), so `= self::DEFAULT` and `#[Spec(self::NAME)]` in a method
   * header emitted nothing while truth derived an edge.
   *
   * Measured, not assumed: phpunit FULL EXTENT (2,907 files, 2026-09-22) —
   * `Result::from(..., int $shellExitCode = self::SUCCESS)` was the lane's only
   * non-`calls` MISSING edge, and the fixture php/header-reads reports the
   * attribute-argument half as `oracle-only -> NAME` before this walk.
   *
   * walkBody is REUSED, never re-implemented: it already excludes the DECLARING
   * positions by ptype (`simple_parameter`, `variadic_parameter`,
   * `property_promotion_parameter` — mirrored exactly by the oracle), so walking
   * these subtrees emits the defaults'/arguments' reads and nothing else. Its
   * frame seed collects the declaration's own params, which is the frame the
   * oracle gives these nodes too. Source attribution is the enclosing callable,
   * as in the body.
   *
   * The boundary is deliberate and pinned by the fixture: the SAME attribute on
   * a CLASS is outside any callable, truth's inBody is false there, and it stays
   * on the extracted subset (no read).
   */
  private walkCallableHeader(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
    imports: ASTEngine.ImportInfo[],
    owner: string | undefined,
    ns: string | undefined,
    fnName: string | undefined,
    detectedFrameworks: Set<string>,
    patterns: Set<string>,
    scopeCtx: { file: PhpValueScope; funcValues: Set<string>; constValues: Set<string> },
  ): void {
    const returnType = node.childForFieldName("return_type")
    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (!c) continue
      if (c.type !== "formal_parameters" && c.type !== "attribute_list" && c.startIndex !== returnType?.startIndex) continue
      this.walkBody(c, symbols, relationships, imports, owner, ns, fnName, detectedFrameworks, patterns, scopeCtx)
    }
  }

  private pushMembers(
    body: Node,
    stack: { node: Node; owner: string | undefined; ownerKind: ASTEngine.SymbolKind | undefined; ns: string | undefined; inFunction: string | undefined; scope: PhpValueScope }[],
    owner: string,
    ownerKind: ASTEngine.SymbolKind,
    ns: string | undefined,
    scope: PhpValueScope,
  ): void {
    for (let i = body.namedChildCount - 1; i >= 0; i--) {
      const child = body.namedChild(i)
      if (child) stack.push({ node: child, owner, ownerKind, ns, inFunction: undefined, scope })
    }
  }

  private resolveClassIdentity(raw: string, namespace: string | undefined, aliases: ReadonlyMap<string, string>): string {
    if (raw.startsWith("\\")) return raw.slice(1).toLowerCase()
    const [head, ...rest] = raw.split("\\")
    const relative = head.toLowerCase() === "namespace"
    const alias = relative ? undefined : aliases.get(head.toLowerCase())
    if (alias) return [alias, ...rest].join("\\").toLowerCase()
    return [namespace, ...(relative ? rest : [head, ...rest])].filter(Boolean).join("\\").toLowerCase()
  }

  private resolveOverrides(
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
    context?: ASTEngine.AnalyzeContext,
  ): void {
    const typeHierarchy = new Map<string, string[][]>()
    for (const symbol of symbols) {
      if (![ASTEngine.SymbolKind.Class, ASTEngine.SymbolKind.Interface, ASTEngine.SymbolKind.Enum].includes(symbol.kind)) continue
      const identity = String(symbol.metadata?.fqn ?? symbol.name).toLowerCase()
      const declarations = typeHierarchy.get(identity) ?? []
      declarations.push(symbol.metadata?.superTypeIdentities ?? [])
      typeHierarchy.set(identity, declarations)
    }
    const variance = (child: any, parent: any, name: string) => phpSignatureVariance(child, parent, name,
      (sub, sup) => phpClassSubtype(typeHierarchy, sub, sup))
    const classes = new Map<string, ASTEngine.UniversalSymbol>()
    const leafCounts = new Map<string, number>()
    for (const symbol of symbols) {
      if (symbol.kind !== ASTEngine.SymbolKind.Class) continue
      const leaf = symbol.name.toLowerCase()
      classes.set((symbol.metadata?.fqn ?? symbol.name).toLowerCase(), symbol)
      leafCounts.set(leaf, (leafCounts.get(leaf) ?? 0) + 1)
    }
    const methods = new Map<string, Map<string, ASTEngine.UniversalSymbol>>()
    const duplicateMethods = new Set<string>()
    for (const symbol of symbols) {
      if (symbol.kind !== ASTEngine.SymbolKind.Method || !symbol.ownerName || symbol.ownerKind !== ASTEngine.SymbolKind.Class) continue
      const identity = [symbol.metadata?.namespace, symbol.ownerName].filter(Boolean).join("\\").toLowerCase()
      const members = methods.get(identity) ?? new Map()
      if (members.has(symbol.name.toLowerCase())) duplicateMethods.add(identity)
      members.set(symbol.name.toLowerCase(), symbol)
      methods.set(identity, members)
    }
    for (const [owner, members] of methods) {
      const ownerClass = classes.get(owner)
      // Stored member names are Owner.method. A duplicate owner leaf cannot
      // identify a unique source or destination through that spelling.
      if (!ownerClass || leafCounts.get(ownerClass.name.toLowerCase()) !== 1) continue
      if (duplicateMethods.has(owner)) continue
      // Check the whole known ancestry before accepting a nearby declaration.
      const ancestry = new Set<string>()
      let ancestor: ASTEngine.UniversalSymbol | undefined = ownerClass
      while (ancestor && !ancestry.has(String(ancestor.metadata?.fqn ?? ancestor.name).toLowerCase())) {
        ancestry.add(String(ancestor.metadata?.fqn ?? ancestor.name).toLowerCase())
        ancestor = classes.get(ancestor.metadata?.baseIdentity)
      }
      if (ancestor) continue
      for (const method of members.values()) {
        if (method.name.toLowerCase() === "__construct") {
          let contractParent = ownerClass.metadata?.baseIdentity
          const seenContracts = new Set<string>()
          let incompatibleContract = false
          while (contractParent && !seenContracts.has(contractParent)) {
            seenContracts.add(contractParent)
            const contract = methods.get(contractParent)?.get("__construct")
            if (contract?.metadata?.phpSignatureShape?.abstract &&
                (!phpSignatureShapeCompatible(method.metadata?.phpSignatureShape, contract.metadata.phpSignatureShape, method.name) ||
                 variance(method.metadata?.phpSignatureShape, contract.metadata.phpSignatureShape, method.name) === false)) {
              incompatibleContract = true
              break
            }
            contractParent = classes.get(contractParent)?.metadata?.baseIdentity
          }
          if (incompatibleContract) continue
        }
        const visited = new Set([owner])
        let current = ownerClass
        while (current.metadata?.baseIdentity && !visited.has(current.metadata.baseIdentity)) {
          const identity: string = current.metadata.baseIdentity
          visited.add(identity)
          const base = classes.get(identity)
          if (duplicateMethods.has(identity)) break
          const candidate = methods.get(identity)?.get(method.name.toLowerCase())
          if (!candidate && base?.metadata?.phpTraits?.length) break
          let target: string | undefined
          let typeCompatibility: boolean | undefined
          if (base && candidate && candidate.visibility !== "private") {
            const visibilityRank = (visibility?: string) => visibility === "private" ? 0 : visibility === "protected" ? 1 : 2
            if (candidate.metadata?.isFinal || !!candidate.isStatic !== !!method.isStatic || visibilityRank(method.visibility) < visibilityRank(candidate.visibility)) break
            if (!phpSignatureShapeCompatible(method.metadata?.phpSignatureShape, candidate.metadata?.phpSignatureShape, method.name)) break
            typeCompatibility = variance(method.metadata?.phpSignatureShape, candidate.metadata?.phpSignatureShape, method.name)
            if (typeCompatibility === false) break
            if (leafCounts.get(base.name.toLowerCase()) === 1) target = `${base.name}.${candidate.name}`
            else break
          } else if (!base) {
            const rawLeaf = current.metadata.baseClass
            // The legacy companion is keyed by leaf, so it can only supply an
            // inferred candidate. A conflicting local leaf makes even that ambiguous.
            if (rawLeaf && !leafCounts.has(this.leafName(identity)) &&
                this.leafName(rawLeaf).toLowerCase() === this.leafName(identity) &&
                context?.overrideCompanion?.get(rawLeaf)?.has(method.name)) target = `${rawLeaf}.${method.name}`
          }
          if (target) {
            relationships.push({
              source: `${method.ownerName}.${method.name}`,
              target,
              type: ASTEngine.RelationshipType.Overrides,
              confidence: base ? 0.85 : 0.65,
              line_number: method.range?.startLine,
              metadata: {
                phpSpecific: true, isOverride: true, evidenceClass: "inferred",
                reasonCode: base ? "local-declaration-hierarchy" : "companion-index",
                signatureCompatibility: typeCompatibility === true ? "checked" : "unchecked",
                signatureShapeChecked: !!method.metadata?.phpSignatureShape && !!candidate?.metadata?.phpSignatureShape,
              },
            })
            break
          }
          if (!base) break
          current = base
        }
      }
    }
  }

  private extractParameters(node: Node): ASTEngine.Parameter[] {
    const paramsList = node.childForFieldName("parameters")
    if (!paramsList) return []
    const params: ASTEngine.Parameter[] = []
    for (let i = 0; i < paramsList.namedChildCount; i++) {
      const child = paramsList.namedChild(i)
      if (!child) continue
      if (child.type !== "simple_parameter" && child.type !== "variadic_parameter" &&
          child.type !== "property_promotion_parameter") continue
      const varNode = child.childForFieldName("name") || this.findChildByType(child, "variable_name")
      if (!varNode) continue
      const name = this.variableBareName(varNode)
      if (!name) continue
      const typeNode = child.childForFieldName("type") || this.findTypeChild(child)
      const defaultValue = child.childForFieldName("default_value")?.text
      params.push({
        name,
        type: typeNode?.text,
        defaultValue,
        isOptional: defaultValue !== undefined || child.type === "variadic_parameter",
      })
    }
    return params
  }

  private extractPromotedProperties(
    node: Node,
    owner: string | undefined,
    ownerKind: ASTEngine.SymbolKind | undefined,
    symbols: ASTEngine.UniversalSymbol[],
  ): void {
    const paramsList = node.childForFieldName("parameters")
    if (!paramsList || !owner) return
    for (let i = 0; i < paramsList.namedChildCount; i++) {
      const child = paramsList.namedChild(i)
      if (!child || child.type !== "property_promotion_parameter") continue
      const varNode = child.childForFieldName("name") || this.findChildByType(child, "variable_name")
      if (!varNode) continue
      const modifiers = this.extractModifiers(child)
      let visibility = "public"
      if (modifiers.includes("private")) visibility = "private"
      else if (modifiers.includes("protected")) visibility = "protected"
      symbols.push({
        name: this.variableBareName(varNode),
        kind: ASTEngine.SymbolKind.Property,
        range: this.nodeToRange(varNode),
        ownerName: owner,
        ownerKind,
        visibility,
        returnType: child.childForFieldName("type")?.text || this.findTypeChild(child)?.text,
        metadata: { phpSpecific: true, isPromoted: true },
      })
    }
  }

  private extractReturnType(node: Node): string | undefined {
    const returnNode = node.childForFieldName("return_type")
    return returnNode?.text || undefined
  }

  private findTypeChild(node: Node): Node | null {
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child && TYPE_NODES.has(child.type)) return child
    }
    return null
  }

  private extractModifiers(node: Node): string[] {
    const mods: string[] = []
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child && child.type.endsWith("_modifier")) {
        mods.push(child.text.toLowerCase())
      }
    }
    return mods
  }

  /**
   * One `use` clause -> one ImportInfo + one `imports` edge.
   *
   * Shared by the plain form (`use App\Models\User;`) and the grouped form
   * (`use App\Models\{User, Post};`), which differ only in that a grouped
   * member is qualified by the declaration's own prefix — that prefix is what
   * `prefix` carries, so `Post` is recorded as `App\Models\Post`, the FQN PHP
   * actually binds, not as a bare `Post` that would collide with every other
   * group's members.
   */
  private emitUseClause(
    child: Node,
    relationships: ASTEngine.UniversalRelationship[],
    imports: ASTEngine.ImportInfo[],
    detectedFrameworks: Set<string>,
    prefix: string,
    classAliases: Map<string, string>,
    functionAliases: Map<string, string>,
  ): void {
    let fqn = ""
    let alias: string | undefined
    for (let j = 0; j < child.namedChildCount; j++) {
      const part = child.namedChild(j)
      if (!part) continue
      if (part.type === "name" || part.type === "qualified_name") {
        if (!fqn) fqn = part.text
        else alias = part.text
      }
    }
    if (!fqn) return
    if (prefix) fqn = `${prefix}\\${fqn}`
    const leaf = this.leafName(fqn)
    const declaration = child.parent?.type === "namespace_use_group" ? child.parent.parent : child.parent
    const importKind = (node: Node | null) => node?.children.find(part => part?.type === "function" || part?.type === "const")?.type
    const kind = importKind(child) ?? importKind(declaration)
    const classImport = !kind
    if (classImport) {
      classAliases.set((alias ?? leaf).toLowerCase(), phpStripLeadingBackslashes(fqn))
    }
    if (kind === "function") functionAliases.set((alias ?? leaf).toLowerCase(), phpStripLeadingBackslashes(fqn))
    // THE EXTERNALITY OF THIS CLAUSE — published only when this lane can PROVE it (see
    // `phpUseIsExternal`). `undefined` is deliberate and load-bearing: the projection in
    // `pool-worker.ts` falls through to its shape rule for an undeclared import, so a php row it
    // cannot classify keeps the historical `is_external = 1` instead of being guessed internal.
    const useExternal = classImport ? this.phpUseIsExternal(fqn, this.activeProjectRoot) : null
    imports.push({
      module: fqn,
      items: [alias || leaf],
      isDefaultImport: true,
      range: this.nodeToRange(child),
      ...(useExternal === null ? {} : { isExternal: useExternal }),
      metadata: {
        phpSpecific: true,
        aliased: !!alias,
        grouped: !!prefix,
        // THE FLAG GOES ON `metadata` AS WELL AS THE RECORD, and that is not redundancy:
        // `pool-worker.ts`'s projection reads a declaration as
        // `declared.isExternal === true || declared.isExternal === false` (metadata) and only
        // `i.isExternal === true` (record) — a RECORD-level `false` is not in its internal
        // branch and falls through to the js/ts shape rule, which is the very rule that made
        // every php row external. Publishing on `metadata` is the spelling that branch reads.
        ...(useExternal === null ? {} : { isExternal: useExternal, phpUseExternality: useExternal ? "no-project-evidence" : "project-declares-it" }),
      },
    })
    // M12.PHP-IMPORTS: a `use` clause is a MODULE DEPENDENCY, and the file-level
    // reader keys on it — src/lsp/graph_request.ts:256 is `relationship_type IN
    // ('imports','exports')`. Before this the clause was recorded only as
    // ImportInfo with no relationship, so every PHP module dependency was
    // invisible to that reader. `use` is per-compilation-unit in PHP, so the
    // owner is file scope — the same owner emitInclude uses for the include path.
    relationships.push({
      source: "global",
      target: fqn,
      type: ASTEngine.RelationshipType.Imports,
      confidence: 1,
      line_number: this.nodeLine(child),
      metadata: {
        phpSpecific: true,
        isImport: true,
        fileLevel: true,
        aliased: !!alias,
        grouped: !!prefix,
        relationshipType: "use_clause",
        ...(classImport ? { phpTypeReference: true, targetIdentity: phpStripLeadingBackslashes(fqn).toLowerCase() } : {}),
        ...(kind === "function" ? { phpFunctionReference: true, functionCandidates: [phpStripLeadingBackslashes(fqn).toLowerCase()] } : {}),
      },
    })
    this.detectFramework(fqn, detectedFrameworks)
  }

  private emitInclude(
    node: Node,
    imports: ASTEngine.ImportInfo[],
    relationships: ASTEngine.UniversalRelationship[],
    // Kept in the signature because both call sites pass it and the namespace is
    // still the right thing for a future include-side resolution to have. The
    // OWNER is unconditionally file scope — see the `source: "global"` note
    // below — so nothing here reads it.
    _ns: string | undefined,
  ): void {
    const filePath = this.extractIncludePath(node)
    if (!filePath) return
    imports.push({
      module: filePath,
      items: ["*"],
      isDefaultImport: true,
      range: this.nodeToRange(node),
      metadata: { phpSpecific: true, includeType: node.type.replace("_expression", "") },
    })
    relationships.push({
      // M60 NAMESPACE CONTAINMENT, the owner half. This was `ns || "global"`,
      // and it was only ever exercised one way: before that round `ns` was
      // UNDEFINED for every declaration under the common SEMICOLON namespace
      // form, so the fallback fired on essentially every real file and the
      // `ns` branch was reached only by a braced `namespace X { ... }`.
      //
      // Now that the semicolon form resolves, the branch became reachable at
      // scale — and it is WRONG. `require`/`include` resolves a PATH against
      // the file's own directory; the namespace in force has no part in it, and
      // PHP scopes `include` to the compilation unit exactly as it scopes `use`.
      // So the owner is file scope in both cases, which is what the doc's
      // `imports` row already claimed ("Owner is file scope") and what
      // `emitUseClause` hard-codes three branches above.
      //
      // Left as `ns || "global"`, one analyzer would have filed the SAME kind at
      // two different owners depending only on which namespace syntax the file
      // happened to use, and the `php/include-paths` fixture caught it: 6 of its
      // expected file-scope `imports` edges stopped matching. The fixture is the
      // contract here, not the code.
      source: "global",
      target: filePath,
      // `part_of`, relabelled `imports` -> `part_of` 1:1 (2026-10-23, rung R3: NO grammar
      // change). The contract is "A library unit INCLUDES a part file" (types.ts:163-190), and a
      // php `include`/`require` IS that shape: the included file is spliced into the including
      // file's compilation unit, it creates NO binding surface of its own (no names are imported
      // and no module scope is created — its declarations join the one global declaration space,
      // where a second declaration of the same name is a fatal error), so the ten cannot spell it
      // honestly: `imports` would assert a module binding that does not exist, and a value read
      // is not what a file-level directive is.
      //
      // IT IS A 1:1 RELABEL AND THE PREVIOUS TWO LABELS' HISTORY STAYS: it was filed `references`
      // until the M12.PHP-IMPORTS round proved that a file-level edge is not an intra-file symbol
      // read, then `imports` until this round. Only the STORED TYPE changes.
      //
      // THE DIRECTION IS THE DIRECTIVE'S OWN (types.ts:167-190): source is the file carrying the
      // directive (php's owner is file scope — see the block above), target is what it names, and
      // every row carries `metadata.partRole`. php has only ONE of Dart's two forms — there is no
      // `part of` in php — so every php row is the HOST that INCLUDES the part: partRole
      // "library", exactly as F#'s `#load` rows are (real-fsharp-analyzer.ts:1908,1968).
      //
      // THE WRITTEN FORM STAYS ON THE ROW AS EVIDENCE rather than being erased: `includeType`
      // names which of php's four directives wrote it (`include` / `require` / `include_once` /
      // `require_once`), and `relationshipType: "include_path"` is the construct name the lane's
      // own claim pass and residual probes already read. An `imports` ImportInfo record is ALSO
      // still pushed above, deliberately: it is the parsed directive LIST (persisted into
      // brain_import by src/ast/parallel-indexer.ts), not a relationship, so a consumer reading a
      // file's includes loses nothing when the relationship's label moves.
      type: ASTEngine.RelationshipType.PartOf,
      confidence: 0.9,
      line_number: this.nodeLine(node),
      metadata: {
        phpSpecific: true,
        isImport: true,
        fileLevel: true,
        relationshipType: "include_path",
        includeType: node.type.replace("_expression", ""),
        partRole: "library",
      },
    })
  }

  private extractIncludePath(node: Node): string | undefined {
    // R10 (#835): the static-path rule lives at module level because the
    // differential oracle calls the SAME function — a path the analyzer
    // refuses to fabricate must be refused on the truth side too, or the
    // narrowing reads as "analyzer lost 12 edges" in the next draw.
    return phpStaticIncludePath(node)
  }

  /**
   * M60 #929 — the line of the node that NAMES an edge. Mirrors ruby's `nodeLine`.
   *
   * The family contract (M59.A7, R6) is that EVERY relationship carries the line of
   * the node that names it: the base name for `extends`/`implements`, the trait name
   * for a trait `uses`, the callee name for `calls`, the member name for
   * `uses`/`contains`, the constructed class name for `instantiates`, the overriding
   * method for `overrides`, the include path for its `references`.
   *
   * php carried a line on exactly ONE label — `references`, the R9 declared-type graph
   * added 2026-09-22 — and none on the other seven. MEASURED at HEAD: 2,123 of 2,418
   * corpus edges (87.8%) with no `line_number` at all, while the completion matrix's
   * `lines` cell read PASS, because M60.P1's check asks whether the field is written
   * ANYWHERE rather than whether every edge carries one. The differential cannot see
   * it either (it matches on label/from/target, never on the line), and php's twelve
   * fixtures never pinned a line — three instruments, one blind spot. Hence the
   * fixture and the reverting mutant that hold this rule now.
   *
   * `undefined` when there is no node to ask: a missing line is honest, a fabricated
   * 0 is the M59 defect.
   */
  /**
   * PHP-R3 — `#[Foo]` IS A DECORATOR APPLICATION, AND THIS PUBLISHES IT.
   *
   * MEASURED BEFORE THIS EXISTED (2026-12-04): the attribute census parsed **6,507 attributes over
   * 1,799 files** and the analyzer published **0 `decorates` edges**. The lane's earlier ruling called
   * that "ontological, passive metadata", but the fleet's vocabulary decision admitted `decorates`
   * because the ten cannot spell the construct, python and javascript both emit it, and PHP ≥ 8.0
   * applies an attribute class to the annotated declaration by reflection exactly as `@decorator`
   * applies one. A construct that PARSES and yields no edge is clause 6's defect — "expressible but
   * not produced" — and no reason in a declaration can make it a language boundary.
   *
   * THE SHAPE, probed rather than assumed:
   *   attribute_list ⊃ attribute_group ⊃ attribute(name, arguments?) ⊃ name
   * The `name` child is the attribute's class; a qualified or fully-qualified name is kept as
   * spelled (the gate's qualified-name strategy resolves it), and the arguments are NOT emitted
   * here — the ordinary walk still descends into them, so a `new` inside an attribute argument is
   * still an `instantiation`.
   *
   * SOURCE = THE DECORATED DECLARATION (`owner`), which is the direction `src/ast/types.ts` was
   * corrected to state and the direction python/javascript emit. When a file-scope attribute has no
   * enclosing declaration, the namespace stands in, and finally `global` — a row is never dropped
   * for want of a name, because a dropped row is indistinguishable from a kind the lane cannot say.
   */
  private emitAttributeDecorations(
    groupOrList: Node,
    relationships: ASTEngine.UniversalRelationship[],
    owner: string | undefined,
    ns: string | undefined,
    inFunction: string | undefined,
  ): void {
    // ★ THE SOURCE IS THE ANNOTATED DECLARATION, AND IT IS READ OFF THE NODE — NOT OFF THE FRAME.
    //   The frame's `owner` is the enclosing scope's owner, which for a class-level `#[Foo]` is the
    //   NAMESPACE (the class is being DECLARED by this very node, so nothing has set `owner` to it
    //   yet). Measured: that produced `decorates | App -> Attribute` — namespace to attribute —
    //   which is the wrong direction and the wrong source. The annotated declaration is the
    //   attribute list's PARENT, so its own name child is the honest source.
    const list = groupOrList.type === "attribute_list" ? groupOrList : (groupOrList.parent ?? groupOrList)
    const decl = list.parent
    const declName = decl ? (decl.childForFieldName("name")?.text ?? this.findChildByType(decl, "name")?.text) : undefined
    const source = declName ?? owner ?? inFunction ?? ns ?? "global"
    // The attributes sit in `attribute_group` children of the list; a group holds one `attribute`
    // per `#[...]` entry, and a comma-grouped `#[Foo, Bar]` holds several. Both shapes are covered.
    const emitAttr = (attr: Node): void => {
      if (attr.type !== "attribute") return
      const nameNode = this.findChildByType(attr, "name")
      const raw = nameNode?.text ?? attr.childForFieldName("name")?.text
      if (!raw) return
      relationships.push({
        source,
        target: raw,
        type: ASTEngine.RelationshipType.Decorates,
        confidence: 1.0,
        line_number: this.nodeLine(nameNode ?? attr),
        metadata: {
          phpSpecific: true,
          isAttribute: true,
          // The count distinguishes `#[Foo]` from `#[Foo(1, 2)]` without re-parsing the file. The
          // ARGUMENTS themselves are walked by the ordinary traversal (a `new` INSIDE one is still
          // an instantiation), so this branch does not consume them.
          attributeArgumentCount: (() => {
            const args = this.findChildByType(attr, "arguments")
            return args ? args.namedChildCount : 0
          })(),
        },
      })
    }
    const visitList = (l: Node): void => {
      for (let i = 0; i < l.namedChildCount; i++) {
        const g = l.namedChild(i)
        if (!g) continue
        if (g.type === "attribute_group") for (let j = 0; j < g.namedChildCount; j++) { const a = g.namedChild(j); if (a) emitAttr(a) }
        else emitAttr(g)
      }
    }
    if (groupOrList.type === "attribute_list") visitList(groupOrList)
    else for (let j = 0; j < groupOrList.namedChildCount; j++) { const a = groupOrList.namedChild(j); if (a) emitAttr(a) }
  }

  private nodeLine(node: Node | null | undefined): number | undefined {
    if (!node) return undefined
    return node.startPosition.row + 1
  }

  private findChildByType(node: Node, type: string): Node | null {
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child && child.type === type) return child
    }
    return null
  }

  /**
   * PHP-F: bounded ancestor climb — is this node inside string
   * interpolation (encapsed_string / dynamic_variable_name)?
   */
  private isInsideInterpolation(n: Node): boolean {
    let p: Node | null | undefined = n.parent
    let guard = 0
    while (p && guard++ < 8) {
      if (p.type === "encapsed_string" || p.type === "dynamic_variable_name") return true
      // PHP bodies are compound_statement (function_body is not a node in
      // the pinned grammar) — interpolation never spans statements.
      if (p.type === "compound_statement" ||
          p.type === "class_declaration" || p.type === "program" ||
          p.type === "function_definition" || p.type === "method_declaration") return false
      p = p.parent
    }
    return false
  }

  /**
   * A `$variable` VALUE READ IS A BINDING, NOT A DECLARATION REFERENCE — and the SPELLING is what
   * says so.
   *
   * The family contract publishes no locals, parameters, superglobals or closure captures as
   * symbols (`src/ast/types.ts:148-190`), so an edge that reads one has no declaration to point at.
   * It still has to say WHICH binding it read, and the string it writes is what the store resolves:
   * `parallel-indexer.ts:resolveRelationships` matches the target against `qualified_name` and then
   * against a bare `name` admitted only while that name is declared exactly once in the project —
   * and **it never reads the edge's metadata**. A bare local name is therefore indistinguishable
   * from a declaration's name, and where the local's name collides with a unique declaration the
   * read is bound to that declaration.
   *
   * MEASURED, whole admitted population, before this change: `uses` on `metadata.isLocalRead` alone
   * read **resolved 10,484 · amb 48,219 · unresolved 45,497** (105,079 edges, and 10,484 false
   * links), and the declarations those "resolved" reads bound to were **property 7,714 · method
   * 2,713 · class 34 · interface 3 · function 20** — never a local, because a local is never
   * published. The phantom is reproduced in-repo against the gate's OWN rule:
   * `validation/m14/fixtures/php/local-read-phantom.mts` — `uses run -> counter` classifies
   * `resolved (decls=1, kinds=property)` and binds to `Telemetry::$counter` in a file `reads.php`
   * never names. The counterfactual is the argument: strip the separator and the store's own rule
   * re-creates the false link.
   *
   * DART TOOK THIS ROUTE FOR THE IDENTICAL DEFECT (`validation/m14/fixtures/dart/local-read-phantom.ts`),
   * and the gate has had the bucket all along — `bindOK`/`bind?`/`bindFAIL`, which read 0 for php
   * before this change because nothing ever MARKED a binding, so nothing could be wrong.
   *
   * WHY IT CANNOT LAUNDER A GAP: `verifyBindingClaim` REFUTES a binding claim whose target could
   * name a declaration, and the gate voids the claim's evidence for the whole population if any
   * published key carries the separator (measured here: 0 keys, 350,368 edges — stated before and
   * after, per HANDOFF §6.11).
   */
  private pushPhpBindingRead(
    relationships: ASTEngine.UniversalRelationship[],
    read: { source: string; base: string; /**
     * `nodeLine` is typed `number | undefined` and EVERY call site below passed it straight into
     * `line_number` before this helper existed, so the helpers' parameter must accept the same
     * type or the change is not behaviour-preserving — the first version typed it `number` and the
     * repo typecheck went RED on all seven sites (TS2322). The key stays PRESENT with an undefined
     * value, exactly as the code it replaces emitted it; a conditional spread would have dropped
     * the key and quietly changed the output shape.
     */
    line: number | undefined; arm: string },
  ): void {
    relationships.push({
      source: read.source,
      target: `${read.source}${BINDING_SEP}${read.base}`,
      type: ASTEngine.RelationshipType.Uses,
      confidence: 0.9,
      line_number: read.line,
      metadata: { phpSpecific: true, localBinding: true, [read.arm]: true },
    })
  }

  /**
   * PHP2: bare `$var` value reads. Lookup order encodes PHP scoping:
   * frame chain (params/locals/use/catch/loop), then file functions, then
   * superglobals. `$this` never reads. Skips: declaration/write/label
   * positions (isPhpBindSite covers binds), member-link and callee
   * positions (pass-1 owns member calls/reads), subscript/use-clause/
   * interpolation interiors (pass-1 owns those unconditionally), and
   * property declarations (members, never locals).
   */
  private emitPhpVariableRead(
    n: Node,
    parent: Node | null,
    scope: PhpValueScope,
    scopeCtx: { file: PhpValueScope; funcValues: Set<string>; constValues: Set<string> },
    source: string,
    relationships: ASTEngine.UniversalRelationship[],
  ): void {
    const base = this.variableBareName(n);
    if (!base || base === "this") return
    const ptype = parent?.type ?? ""
    // Pass-1 owns use-clause/interpolation positions and declaring
    // positions bind, never read. Subscript BASES belong to the
    // unconditional subscript rule — but index expressions read.
    if (
      ptype === "property_declaration" || ptype === "property_element" ||
      ptype === "simple_parameter" || ptype === "variadic_parameter" ||
      ptype === "property_promotion_parameter" ||
      ptype === "anonymous_function_use_clause"
    ) {
      return
    }
    if (ptype === "subscript_expression" && parent) {
      const first = parent.namedChild(0)
      if (first && first.startIndex === n.startIndex && first.endIndex === n.endIndex) return
    }
    if (this.isPhpBindSite(n)) return
    if (this.isInsideInterpolation(n)) return
    // Call-callee variables read the callable (`$fn(n)`); every other
    // variable position reads the value when bound.
    //
    // ALL THREE ARMS ARE BINDINGS and are spelled as such: a frame binding, a name that is also a
    // top-level function's, and a superglobal are each a VARIABLE, and none of them is a published
    // symbol. `pushPhpBindingRead` carries the measurement and the counterfactual.
    if (phpScopeHas(scope, base)) {
      this.pushPhpBindingRead(relationships, { source, base, line: this.nodeLine(n), arm: "isLocalRead" })
    } else if (scopeCtx.funcValues.has(base)) {
      this.pushPhpBindingRead(relationships, { source, base, line: this.nodeLine(n), arm: "isGlobalRead" })
    } else if (PHP_SUPERGLOBALS.has(base)) {
      this.pushPhpBindingRead(relationships, { source, base, line: this.nodeLine(n), arm: "isGlobalRead" })
    }
  }

  /**
   * PHP2: bare `NAME` constant reads (userland file consts, define(),
   * use-const imports). Magic constants never read; member/call/const-
   * fetch/heritage/label positions belong to other rules or nothing.
   */
  private emitPhpConstRead(
    n: Node,
    parent: Node | null,
    scopeCtx: { file: PhpValueScope; funcValues: Set<string>; constValues: Set<string> },
    source: string,
    relationships: ASTEngine.UniversalRelationship[],
  ): void {
    const txt = n.text
    if (!txt || PHP_MAGIC_CONSTANTS.has(txt)) return
    const ptype = parent?.type ?? ""
    // M60: the member-access exclusion covers the STATIC member-NAME position
    // (a name there names a member, not a value). A BRACED field is the dynamic
    // form — an expression context, where a bare name IS a value: in
    // `$o->{$CONST}` the constant selects the property, so it is read. Same
    // exception as the member rule above, same `{` token test, mirrored in the
    // oracle.
    const dynamicMemberField = !!parent &&
      (ptype === "member_access_expression" || ptype === "nullsafe_member_access_expression") &&
      this.isBracedMemberName(parent)
    if (
      (!dynamicMemberField && (ptype === "member_access_expression" || ptype === "nullsafe_member_access_expression")) ||
      ptype === "class_constant_access_expression" ||
      ptype === "function_call_expression" || ptype === "scoped_call_expression" ||
      ptype === "member_call_expression" || ptype === "nullsafe_member_call_expression" ||
      ptype === "base_clause" || ptype === "class_interface_clause"
    ) {
      return
    }
    // Const-element declarations (`const FOO = BAR`): only the FIRST name
    // declares; values nested after `=` read.
    if (ptype === "const_element" && parent) {
      const first = parent.namedChild(0)
      if (first && first.startIndex === n.startIndex && first.endIndex === n.endIndex) return
    }
    // Named-argument labels (`cb:`) name, never read: this name is a
    // label iff the next raw sibling is ':'.
    if (ptype === "argument" && parent) {
      for (let i = 0; i < parent.childCount; i++) {
        const c = parent.child(i)
        if (c && c.isNamed && c.startIndex === n.startIndex && c.endIndex === n.endIndex) {
          const nx = parent.child(i + 1)
          if (nx && !nx.isNamed && nx.type === ":") return
          break
        }
      }
    }
    // Enum-case declarations (`case Hearts = 1`): only the FIRST name
    // declares; backing values read.
    if (ptype === "enum_case" && parent) {
      const first = parent.namedChild(0)
      if (first && first.startIndex === n.startIndex && first.endIndex === n.endIndex) return
    }
    if (ptype === "namespace_use_clause" || ptype === "namespace_name") return
    let a: Node | null | undefined = parent
    let g = 0
    while (a && g++ < 4) {
      if (a.type === "namespace_use_clause" || a.type === "namespace_definition") return
      if (a.type === "compound_statement" ||
          a.type === "class_declaration" || a.type === "program" ||
          a.type === "expression_statement") break
      a = a.parent
    }
    if (scopeCtx.constValues.has(txt)) {
      relationships.push({
        source,
        target: txt,
        type: ASTEngine.RelationshipType.Uses,
        confidence: 0.9,
        line_number: this.nodeLine(n),
        metadata: { phpSpecific: true, isConstRead: true },
      });
    }
  }

  /** Bare name from a variable_name node (its `name` child, else strip `$`). */
  private variableBareName(node: Node): string {
    const nameChild = this.findChildByType(node, "name")
    if (nameChild) return nameChild.text
    const t = node.text
    return t.startsWith("$") ? t.slice(1) : t
  }

  /**
   * PHP2: collect the names a scope node binds — parameters (simple/
   * formal/constructor), closure `use` vars, catch vars, loop vars,
   * static/global/destructuring declarations and assignment targets.
   * Declaration SITES bind; reads elsewhere resolve against the frame.
   * Pure AST, span-compared, never regex.
   */
  private collectPhpScopeBinds(node: Node | null, out: Set<string>): void {
    if (!node) return
    const t = node.type
    // Parameters: simple/formal/constructor/super (direct variable child).
    if (t === "simple_parameter" || t === "variadic_parameter" ||
        t === "property_promotion_parameter") {
      const v = this.findChildByType(node, "variable_name")
      if (v) {
        const nm = this.variableBareName(v)
        if (nm && nm !== "this") out.add(nm)
      }
      return
    }
    // Closure `use (...)` vars (direct variable children).
    if (t === "anonymous_function_use_clause") {
      for (let i = 0; i < node.namedChildCount; i++) {
        const c = node.namedChild(i)
        if (c && c.type === "variable_name") {
          const nm = this.variableBareName(c)
          if (nm && nm !== "this") out.add(nm)
        }
      }
      return
    }
    // A declaration-ish subtree: walk it collecting binds.
    const stack: Node[] = [node]
    while (stack.length > 0) {
      const n = stack.pop()!
      const nt = n.type
      // Nested scopes bind their own frames — never leak outward.
      if (n !== node && (nt === "anonymous_function" || nt === "arrow_function" ||
          nt === "function_definition" || nt === "method_declaration")) {
        continue
      }
      if (nt === "variable_name" && this.isPhpBindSite(n)) {
        const nm = this.variableBareName(n)
        if (nm && nm !== "this") out.add(nm)
      }
      if (nt === "simple_parameter" || nt === "variadic_parameter" ||
          nt === "property_promotion_parameter") {
        const v = this.findChildByType(n, "variable_name")
        if (v) {
          const nm = this.variableBareName(v)
          if (nm && nm !== "this") out.add(nm)
        }
      }
      if (nt === "catch_clause") {
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (c && c.type === "variable_name") {
            const nm = this.variableBareName(c)
            if (nm && nm !== "this") out.add(nm)
          }
        }
      }
      if (nt === "anonymous_function_use_clause") {
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (c && c.type === "variable_name") {
            const nm = this.variableBareName(c)
            if (nm && nm !== "this") out.add(nm)
          }
        }
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) stack.push(c)
      }
    }
  }

  /**
   * PHP2: is this variable occurrence a BINDING site (declaration, write
   * target, loop var, catch var, use var, destructuring element)?
   */
  private isPhpBindSite(n: Node): boolean {
    const parent = n.parent
    if (!parent) return false
    const pt = parent.type
    if (pt === "static_variable_declaration" || pt === "global_declaration") return true
    if (pt === "catch_clause") return true
    // Assignment LHS (plain `=` and compound — span-matched): `$x = ...`
    // binds; `pair()`-style values never sit here.
    if (pt === "assignment_expression") {
      const lhs = parent.namedChild(0)
      return !!lhs && lhs.startIndex <= n.startIndex && lhs.endIndex >= n.endIndex
    }
    // Destructuring LHS (`list($a,$b) = ...`, `[$a,$b] = ...`): the list
    // must sit inside an assignment LHS span.
    if (pt === "list_literal") {
      let a: Node | null | undefined = parent.parent
      let g = 0
      while (a && g++ < 4) {
        if (a.type === "assignment_expression") {
          const lhs = a.namedChild(0)
          return !!lhs && lhs.startIndex <= parent.startIndex && lhs.endIndex >= parent.endIndex
        }
        if (a.type === "expression_statement" || a.type === "compound_statement" ||
            a.type === "program") return false
        a = a.parent
      }
      return false
    }
    // foreach key/value (`as $k => $v` — pair under foreach).
    if (pt === "pair") {
      let a: Node | null | undefined = parent.parent
      let g = 0
      while (a && g++ < 4) {
        if (a.type === "foreach_statement") return true
        if (a.type === "compound_statement" || a.type === "program" ||
            a.type === "expression_statement") return false
        a = a.parent
      }
      return false
    }
    // Bare foreach value (`as $item` — variable directly under the
    // foreach; the collection is always the first named child and reads).
    if (pt === "foreach_statement") {
      const first = parent.namedChild(0)
      return !!first && (first.startIndex !== n.startIndex || first.endIndex !== n.endIndex)
    }
    return false
  }

  /**
   * PHP2: file-scope prescan — top-level value bindings (uniform: valid
   * code declares before use; hoisted functions resolve regardless).
   * Functions (all depths — nested named functions are global in PHP),
   * file consts, define() names, use function/const imports, top-level
   * variable binds. Class/interface/trait/enum bodies contribute nothing
   * (members are never bare values).
   */
  private collectPhpFileScope(rootNode: Node, out: Set<string>, funcValues: Set<string>, constValues: Set<string>): void {
    // Scopes bind their own frames — never descend for file bindings, with
    // two global-effect exceptions handled at visit time below (hoisted
    // function names, define()).
    const isScopeRoot = (t: string): boolean =>
      t === "function_definition" || t === "method_declaration" ||
      t === "anonymous_function" || t === "arrow_function" ||
      t === "class_declaration" || t === "interface_declaration" ||
      t === "trait_declaration" || t === "enum_declaration"
    const stack: Array<{ n: Node; fileLevel: boolean }> = [{ n: rootNode, fileLevel: true }]
    while (stack.length > 0) {
      const { n, fileLevel } = stack.pop()!
      const t = n.type
      // Global effects, visible everywhere regardless of nesting.
      if (t === "function_definition") {
        const nm = n.childForFieldName("name")
        if (nm) funcValues.add(nm.text)
      }
      if (t === "function_call_expression") {
        const fn = n.childForFieldName("function")
        if (fn && fn.text === "define") {
          const args = this.findChildByType(n, "arguments")
          if (args) {
            const first = args.namedChild(0)
            if (first) {
              const txt = first.text
              if ((txt.startsWith("'") || txt.startsWith('"')) && txt.length >= 2) {
                constValues.add(txt.slice(1, -1))
              }
            }
          }
        }
      }
      if (t === "namespace_use_clause") {
        let isFn = false
        let isConst = false
        let leaf: string | null = null
        for (let i = 0; i < n.childCount; i++) {
          const c = n.child(i)
          if (!c) continue
          if (!c.isNamed && c.text === "function") isFn = true
          else if (!c.isNamed && c.text === "const") isConst = true
          if (c.isNamed && (c.type === "name" || c.type === "qualified_name")) {
            leaf = this.leafName(c.text)
          }
        }
        if (leaf && isFn) funcValues.add(leaf)
        else if (leaf && isConst) constValues.add(leaf)
      }
      // File-level const declarations bind globally.
      if (t === "const_declaration" && fileLevel) {
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (c && c.type === "const_element") {
            const nm = this.findChildByType(c, "name")
            if (nm) constValues.add(nm.text)
          }
        }
      }
      // File-level variable binds (declarations, assignments, loops...).
      if (fileLevel && !isScopeRoot(t)) {
        if (n.type === "variable_name" && this.isPhpBindSite(n)) {
          const nm = this.variableBareName(n)
          if (nm && nm !== "this") out.add(nm)
        }
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (!c) continue
        stack.push({ n: c, fileLevel: fileLevel && !isScopeRoot(t) })
      }
    }
  }

  /** Leaf name from a possibly-qualified FQN like App\Base\BaseService. */
  private leafName(name: string): string {
    const idx = name.lastIndexOf("\\")
    return idx >= 0 ? name.substring(idx + 1) : name
  }

  /**
   * PHPD10 (M37.13): namespaced heritage target resolution.
   * A class may inherit from a DIFFERENT class that shares its leaf name in
   * another namespace (`class Setup\\FeaturesForm extends
   * \\PhpMyAdmin\\Config\\Forms\\User\\FeaturesForm` — phpmyadmin's Setup form
   * family). Leaf-collapsing the fully-qualified base fabricates SELF edges
   * (extends FeaturesForm->FeaturesForm, verified self-overrides at 0.95,
   * `new parent()` -> self): the leaf equals the subclass's own name, so
   * every in-file/companion check matches the class's OWN methods. When the
   * declared base/interface text is namespace-qualified AND its leaf equals
   * the declaring class's name, keep the qualification (leading \\ stripped)
   * so the external entity stays distinct from the in-file class. Bare
   * unqualified names and non-colliding qualified names keep the leaf
   * (unchanged behavior).
   *
   * A single-segment global target can still share the display leaf.
   * Callers compare canonical namespace identities separately; this helper
   * does not establish self-inheritance or semantic class identity.
   * Historical display-only callers treated that as
   * UNRESOLVABLE and emit NO edge (a self-loop is always fabrication, and a
   * wrong edge is worse than no edge — family precedent: `new parent()`
   * with an unresolvable base).
   */
  private heritageTarget(raw: string, ownName: string): string {
    const leaf = this.leafName(raw)
    if (raw.includes("\\") && leaf === ownName) {
      return phpStripLeadingBackslashes(raw)
    }
    return leaf
  }

  /**
   * M60 php round: is this member access written in the BRACED dynamic form
   * (`$o->{$x}`, `$o->{'lit'}`, `$o->{CONST}`)? The pinned grammar keeps the
   * braces as ANONYMOUS `{`/`}` tokens around the name field, which is the only
   * thing distinguishing `$o->NAME` (a static member name) from `$o->{NAME}` (a
   * dynamic selection whose value happens to be a constant) — both carry a
   * `name` node. Pure AST, never source text. Mirrored exactly by the oracle's
   * phpIsBracedMember. 
   */
  private isBracedMemberName(n: Node): boolean {
    for (let i = 0; i < n.childCount; i++) {
      const c = n.child(i)
      if (c && !c.isNamed && c.type === "{") return true
    }
    return false
  }

  // `cleanString` and `collapseWhitespace` used to live here, as private methods.
  // Both are GONE as of the M60 php master review, and the note is the reason rather
  // than an empty space: nothing called them. When the R10 include-path rule moved
  // out of the class to module scope (commit bdce721aa) so the analyzer and the
  // differential oracle could share ONE implementation — `phpStaticIncludePath` /
  // `phpStaticPathValue` / `phpCleanStringText` — these two private copies were left
  // behind as orphans, each declared once and referenced nowhere.
  //
  // They survived because nothing can see them: `tsconfig.json` sets
  // `noUnusedLocals: false`, so tsc reports 0 errors for this file, and the repo has
  // no dead-code gate over analyzer sources. That is worth stating rather than
  // quietly fixing, because "the compiler is green" was the only evidence available
  // and it was evidence of nothing. The replacements are not identical and were not
  // meant to be: `phpCleanStringText` also serves the `name`/`qualified_name` shapes
  // (which `cleanString` never handled), and `phpStaticPathValue` composes the
  // OPERAND VALUES of a concatenation rather than collapsing the source text, which
  // is the fix that stopped `__DIR__.'/src/X.php'` being published as a `references`
  // target. So these were not "the same functions, tidied" — they were two
  // superseded drafts of a rule that has since been rewritten.

  private nodeToRange(node: Node): ASTEngine.UniversalSymbol["range"] {
    // W1: `endPosition.row + 1` is one past the last line when the node ends at the START
    // of the row after its final token — which is exactly what a whole-document node does in
    // a file whose last line is terminated. A symbol ending at the start of line L does not
    // occupy L, so the end is clamped by one. Measured: every such file stored its `module`
    // symbol as `1-<line_count + 1>`, breaking the invariant `line_end <= file.line_count`.
    const endRow = node.endPosition.row + 1
    const endsAtLineStart = node.endPosition.column === 0 && endRow > 1
    const endLine = endsAtLineStart ? endRow - 1 : endRow
    return {
      startLine: node.startPosition.row + 1,
      startColumn: node.startPosition.column + 1,
      endLine,
      endColumn: node.endPosition.column + 1,
      startIndex: node.startIndex,
      endIndex: node.endIndex,
    }
  }

  private detectFramework(text: string, detectedFrameworks: Set<string>): void {
    // #931 — the Laravel app root is a PREFIX, not an exact string.
    //
    // Laravel's own code lives under the `App\` namespace (`app/Http/Controllers`
    // => `App\Http\Controllers`). The marker read `text === "App\\"` — an exact
    // match on a string whose only possible producer is a namespace node whose
    // text ENDS in a backslash, which no node's text does. MEASURED at HEAD: the
    // probe's `laravel-app-root-only` case (`namespace App\Http\Controllers;`)
    // detected [] while claiming `Laravel`, and so did a plain `namespace App;`;
    // the register has carried it as a claim miss since 2026-09-22 and R8 still
    // read MET, because a marker that cannot fire is a detector every corpus
    // calls clean. The author's intent is visible in the literal — the `App\`
    // root — so the exact match becomes the prefix match it was written to be.
    //
    // Cost measured before applying: 0 of 3,231 phpunit + 1,232 phpmyadmin + 125
    // slim files declare any `App` namespace, so the runtime half (425 files, 0
    // findings) cannot move, and a namespace that merely STARTS with `App\` —
    // no other spelling can, `App` is followed by the separator — is the app
    // root by definition. `namespace App;` alone still does NOT fire: the
    // marker's own literal asked for the `App\` root, not for a project that
    // happens to name one namespace `App`.
    if (text.includes("Illuminate\\") || text.startsWith("App\\")) detectedFrameworks.add("Laravel")
    if (text.includes("Symfony\\")) detectedFrameworks.add("Symfony")
    if (text.startsWith("wp_") || text.includes("WordPress")) detectedFrameworks.add("WordPress")
    if (text.includes("Magento\\")) detectedFrameworks.add("Magento")
    if (text.includes("Drupal\\")) detectedFrameworks.add("Drupal")
    if (text.includes("PHPUnit\\Framework") || text === "TestCase") detectedFrameworks.add("PHPUnit")
    if (text.includes("Doctrine\\ORM")) detectedFrameworks.add("Doctrine")
  }

  /**
   * IS A `use A\B\C;` CLAUSE'S TARGET OUTSIDE THIS PROJECT? — THE ONE PLACE THE LANE ANSWERS IT.
   *
   * `brain_import.is_external` for php used to be answered by NOBODY in this file: `ImportInfo`
   * carried no `isExternal`, so `pool-worker.ts`'s projection fell through to its bare-specifier
   * shape rule (`!module.startsWith(".") && !module.startsWith("/")`) — a js/ts idiom in which
   * `foo` is a package and `./foo` is a file. A PHP use-clause is a NAMESPACE PATH, so it never
   * starts with `.` or `/` and EVERY php import row was written `is_external = 1`. Measured on the
   * live store: 13,030 of 13,030. The r1 reachability gate reads `brain_import` rows with
   * `WHERE is_external = 0` and therefore saw an EMPTY import list for every php file.
   *
   * THE EVIDENCE, in order, and every step answers `null` (= "this lane does not know", which
   * keeps the historical `is_external = 1`) unless it can say otherwise:
   *
   *   1  composer.json  `autoload`/`autoload-dev` `psr-4`/`psr-0` prefixes are the project's OWN
   *                    namespace roots. A `use` under one of them names a declaration this corpus
   *                    can hold -> FALSE (internal). READ-ONCE per project root, then cached.
   *   2  PSR-4 FALLBACK for a root `src/`   PSR-4 maps a namespace to a DIRECTORY, and `src/` for
   *                    the root namespace is the reference project layout. The mapped path
   *                    `src/<A>/<B>/<C>.php` must be a REAL FILE on disk. Shape alone never
   *                    decides it — a `use` whose mapped path does not exist stays unknown, and
   *                    unknown keeps the historical `is_external = 1`.
   *
   * A VENDOR NAMESPACE STAYS EXTERNAL BY CONSTRUCTION: nothing in this project's autoload roots or
   * its `src/` tree names it, so no row is flipped by guesswork. The rejected alternative is worth
   * stating so it is not retried: a shape rule (`fqn.startsWith("App\\")`) is a fixture convention,
   * not a corpus fact — the sample corpus uses `App\Features\Models\Content` over
   * `src/Features/Models/Content.php`, where the doubled prefix would answer EXTERNAL for exactly
   * the rows the r1 gate needs.
   */
  private phpUseIsExternal(
    fqn: string,
    projectRoot: string | null,
  ): boolean | null {
    if (projectRoot === null || projectRoot.length === 0) return null
    const fqnClean = phpStripLeadingBackslashes(fqn)
    if (fqnClean.length === 0) return null
    const parts = fqnClean.split("\\").filter(Boolean)
    if (parts.length === 0) return null

    // (1) the project's own autoload roots — the STRONGEST evidence, and it costs one read.
    const roots = this.phpAutoloadRoots(projectRoot)
    if (roots !== null) {
      const sorted = [...roots].sort((a, b) => b.length - a.length)
      const under = sorted.some((r) => {
        // A composer PSR-4 prefix is written WITH its trailing separator (`"Project\\": "src/"`),
        // so BOTH ends are stripped before the comparison — leaving the trailing backslash in
        // made the prefix `Project\\` and no `use` ever matched it. Trailing backslashes are
        // trimmed by a character scan, not a regex (R1: no regex decides a name/fact), and the
        // literal that used to sit here was the one regex the no-regex gate reported at HEAD.
        let end = r.length
        while (end > 0 && r.charCodeAt(end - 1) === 92) end--
        const norm = phpStripLeadingBackslashes(r.slice(0, end))
        return norm.length > 0 && fqnClean.toLowerCase().startsWith(norm.toLowerCase() + "\\")
      })
      if (under) return false
    }

    // (2) PSR-4 fallback: the namespace must map onto `src/` AND onto a real FILE. The file
    //     existing at the namespace-mapped path IS the evidence that this corpus declares it.
    const srcDir = path.join(projectRoot, "src")
    let srcIsDir = false
    try {
      srcIsDir = statSync(srcDir).isDirectory()
    } catch {
      srcIsDir = false
    }
    if (!srcIsDir) return null
    const candidates = [
      path.join(srcDir, ...parts.slice(0, -1), `${parts[parts.length - 1]}.php`),
      path.join(srcDir, ...parts),
    ]
    for (const candidate of candidates) {
      try {
        if (statSync(candidate).isFile()) return false
      } catch {
        // absent candidate: try the next spelling
      }
    }
    return null
  }

  /** composer.json's own `psr-4`/`psr-0` prefixes, cached per project root. `null` = unreadable. */
  private phpAutoloadRoots(projectRoot: string): readonly string[] | null {
    const cached = this.autoloadRootsByRoot.get(projectRoot)
    if (cached !== undefined) return cached
    let roots: readonly string[] | null = null
    try {
      const raw = JSON.parse(readFileSync(path.join(projectRoot, "composer.json"), "utf8")) as Record<string, unknown>
      const out = new Set<string>()
      for (const section of ["autoload", "autoload-dev"]) {
        const block = raw?.[section]
        if (block === null || typeof block !== "object") continue
        for (const key of ["psr-4", "psr-0"]) {
          const map = (block as Record<string, unknown>)[key]
          if (map === null || typeof map !== "object") continue
          for (const prefix of Object.keys(map as Record<string, unknown>)) {
            if (prefix.trim().length > 0) out.add(prefix.trim())
          }
        }
      }
      roots = [...out]
    } catch {
      roots = null
    }
    this.autoloadRootsByRoot.set(projectRoot, roots)
    return roots
  }

  private result(
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
    imports: ASTEngine.ImportInfo[],
    exports: ASTEngine.ExportInfo[],
    errors: ASTEngine.ParseError[],
    content: string,
    rootNode: Node,
    detectedFrameworks: Set<string>,
    patterns: Set<string>,
  ): ASTEngine.ParseResult {
    // Evidence-tier classification (managed-OO family contract — swift/dart/
    // csharp/objc #264–#267 precedent; M14 section D requires >=2 distinct
    // evidenceClass values). structural (grammar clauses, conf 1.0) |
    // usage_contextual (calls, member reads, conf >= 0.85) | import_based
    // (import directives) | inferred (confidence < 1 non-call edges).
    // R9 (#835): the declared-type reference graph — family standard, mirrors
    // go/c/rust/java/kotlin (see phpDeclaredTypeRefs' header for php's positions, the
    // inherited conventions and the disclosed boundaries). Emitted BEFORE
    // classifyEvidenceTier so these edges carry an evidence class like every other
    // reference edge. The oracle has a separate walker and parent derivation.
    for (const ref of phpDeclaredTypeRefs(rootNode, (_owner, node) => node ? this.declaredParentDisplays.get(node.startIndex) : undefined)) {
      relationships.push({
        source: ref.source,
        target: ref.target,
        type: ASTEngine.RelationshipType.References,
        confidence: 0.9,
        ...(ref.line ? { line_number: ref.line } : {}),
        metadata: { phpSpecific: true, phpTypeReference: true, relationshipType: ref.relationshipType, declaredOn: ref.declaredOn,
          ...this.declaredTypeIdentities.get(ref.typeStart) },
      })
    }

    // Cause C of the incoming-side work: an EXTERNAL reference emitted as if it were local.
    // Labelled, not dropped — see the method's header for why the two halves of this lane
    // treat `calls` differently from everything else. Placed BEFORE classifyEvidenceTier so a
    // label and an evidence class travel together on one edge, and after the declared-type
    // graph so `references` is covered too.

    const externalLabelling = this.labelExternalTargets(symbols, relationships)
    this.classifyEvidenceTier(relationships)
    const frameworks = PHP_FRAMEWORK_ORDER.filter((f) => detectedFrameworks.has(f)).concat(
      [...detectedFrameworks].filter((f) => !PHP_FRAMEWORK_ORDER.includes(f)),
    )
    const patternList = [...patterns]
    return {
      symbols,
      relationships,
      imports,
      exports,
      errors,
      metadata: {
        complexity: symbols.length + relationships.length,
        linesOfCode: content.split("\n").length,
        cyclomaticComplexity: this.calculateCyclomaticComplexity(rootNode),
        framework: frameworks[0],
        patterns: patternList,
        detectedFrameworks: frameworks,
        /**
         * The `metadata.external` labelling, counted, so a consumer can verify it without
         * re-walking the corpus: `labelled` edges carry `metadata.external`, `shadowed` edges
         * named an internal symbol THAT THIS FILE DECLARES and were therefore deliberately left
         * unlabelled (PHP's own resolution gives the local declaration precedence). `byKind`
         * splits the labelled population by which half of php-src's surface the name came from.
         */
        externalLabelling,
        frameworkPatterns: frameworks.map((f) => ({
          framework: f,
          patterns: [{ type: "usage", detected: true, description: `${f} usage detected` }],
        })),
      },
    }
  }

  /**
   * CAUSE C — mark every relationship whose TARGET php-src itself declares.
   *
   * ## The problem, priced
   *
   * Over the 5,094-file corpus walk (production `parseFile`,
   * `validation/m60/php/ambiguity-split.json`), 70,224 edges resolved to no published symbol
   * and carried no `metadata.external` label at all — the whole unresolved population was
   * indistinguishable from a local reference. The largest `imports` targets were `sprintf`
   * 439, `assert` 184, `is_string` 152, `PHP_EOL` 134, `is_array` 132, `in_array` 132; the
   * largest `instantiates` targets were `ReflectionProperty` 250, `ReflectionMethod` 190,
   * `ReflectionClass` 90, `DateTimeImmutable` 75, `SplObjectStorage` 23; `references` was
   * led by `DOMDocument` 47, `DateTimeImmutable` 30, `Countable` 29, `ArrayObject` 22. Every
   * one of those names is declared by php-src. None of them was in the corpus. They were
   * counted against php as if php had referenced them.
   *
   * ## Why this is ADDITIVE
   *
   * It sets one metadata key and removes nothing. The edge count is unchanged by
   * construction, so a consumer that ignores the key sees exactly the graph it saw before,
   * and a consumer that reads it can stop scoring externals as failures.
   *
   * THE CLAIM'S SPELLING IS PART OF THE INTERFACE, and getting it wrong is what made this
   * labelling invisible for its whole life: `metadata.external` is written as the BOOLEAN
   * `true` (the kind moves to `externalKind`), because the incoming gate's `EXTERNAL_KEYS`
   * test is `md[key] === true` or a non-empty array (`script/m14/incoming-rule.ts:249-258`)
   * and a string kind fails it. Measured on the gate's own `php php 60` sample (3,257
   * edges): 88 unresolved edges carried the label as a string, 0 as `true`. The lua lane
   * already writes the boolean (`real-lua-analyzer.ts:2023`), so this is the family
   * spelling, not a local preference.
   *
   * `calls` is the deliberate exception, and it is not this method: a call to a builtin is
   * filtered at emission by `PHP_BUILTINS` (`processFunctionCall`), which is the lane's
   * existing design and the reason the differential oracle reads that same export. Suppressing
   * there and labelling here is intentional — a `calls -> sprintf` edge carries no information
   * a reader did not already have, while `extends -> Countable` states that the class honours
   * PHP's contract and is worth keeping.
   *
   * ## THE GUARD, AND WHY IT IS NOT A MEASURED MARGIN
   *
   * PHP permits a program to declare a function whose name collides with a builtin
   * (`function count() {}` is legal), and then every call in that program resolves to the
   * declaration. So an unqualified check against the php-src table could label a LOCAL edge
   * external, or (for `calls`) filter a real local edge.
   *
   * The guard is therefore not a corpus-level margin that has to be measured and reported: it
   * is a per-file check against the symbols THIS file publishes, so a name the file itself
   * declares is never labelled external and never filtered. The property is structural, and
   * the population it protects is still measured — `labelExternalTargets` returns `shadowed`,
   * the count of edges whose target is both internal and declared here, which the corpus walk
   * aggregates. That number is the falsifier for this method: if it is ever large, the guard is
   * firing on the right edges and the measurement says so.
   *
   * ## WHY THE TARGET SIDE ONLY
   *
   * A relationship's SOURCE is the declaring context — a function, a class, `global` — and a
   * source named after an internal symbol is a declaration in this file, not a reference to
   * php-src. Labelling sources would be a claim about the file, not about externality.
   */
  private labelExternalTargets(
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
  ): { labelled: number; shadowed: number; byKind: Record<string, number> } {
    const declaredHere = new Set<string>()
    for (const s of symbols) {
      const n = (s as { name?: unknown } | undefined)?.name
      if (typeof n === "string" && n.length > 0) declaredHere.add(n)
    }
    const byKind: Record<string, number> = {}
    let labelled = 0
    let shadowed = 0
    for (const r of relationships) {
      const t = (r as { target?: unknown }).target
      if (typeof t !== "string" || t.length === 0) continue
      const typed = r.metadata?.phpTypeReference === true
      const identity = r.metadata?.targetIdentity
      const kind = typed
        ? (typeof identity === "string" && PHP_INTERNAL_CLASS_IDENTITIES.has(identity) ? "php-internal-class" : null)
        : phpInternalKind(t)
      if (kind === null) continue
      if (!typed && declaredHere.has(t)) {
        // PHP's own resolution: a declaration in this file wins over the global table.
        shadowed++
        continue
      }
      const md = ((r as { metadata?: Record<string, unknown> }).metadata ??= {})
      // THE VALUE IS A BOOLEAN, and that is an interface contract rather than a style
      // choice. The incoming gate reads a claim with `md[key] === true` (or a NON-EMPTY
      // ARRAY) over `EXTERNAL_KEYS` — `script/m14/incoming-rule.ts:249-258` — and this lane
      // was writing the KIND (`"php-internal-class"`, …) into `metadata.external`, so every
      // php-src label it has ever emitted was INVISIBLE to the arbiter and read as an edge
      // with no claim at all. Measured 2026-10-09 on the gate's own 60-file stride sample
      // (`php php 60`, 3,257 edges): 88 unresolved edges carried `metadata.external` as a
      // STRING and 0 carried it as `true`. The family already spells the claim this way
      // (`real-lua-analyzer.ts:2023` writes `metadata.external = true`), and the gate's
      // contract is stated in the same terms, so the boolean is the spelling that is read.
      // `externalKind` keeps the classification the string carried — nothing is lost — and
      // `metadata.externalLabelling.byKind` still counts it for the corpus walk.
      //
      // ── THE CLAIM WAS RIGHT AND THE TAXONOMY COULD NOT READ IT (fixed 2026-12-14) ──────────
      //
      // `metadata.external` is the GATE's spelling. The COVERAGE taxonomy does not read it:
      // `gapSql` in `src/ast/binding-policy-taxonomy.ts` tests exactly three keys —
      // `bindingPolicy IS NULL`, `isExternalTarget IS NULL`, `externalReason IS NULL`. So a row
      // labelled here carried a correct, named, one-file-decidable external claim and still
      // counted as GAP, because the taxonomy was looking for a different key.
      //
      // MEASURED on the phpmyadmin store (1,987 files, 186,181 edges): of the php lane's 17,182
      // GAP rows, **593 carried `external: true` AND a named `externalKind`** — 258
      // `php-internal-function`, 330 `php-language-construct`, 5 `php-internal-class` — and
      // **0 of the 593 carried `isExternalTarget` or `externalReason`**. Every one was a correct
      // decision read as unexamined work.
      //
      // This is the same defect as clojure's `isLibraryDep` (`S2-51`), the protobuf lane's
      // `externalTarget`, and php's own `isCaughtError`: **the analyzer already knows the answer
      // and writes it under a key the taxonomy does not read.** So the fix is not a new
      // classification — it is spelling the SAME claim in the keys the taxonomy reads. Nothing
      // is inferred here; `kind` was already derived from `phpInternalKind`/the identity table
      // above, and the shadowing guard above still owns the false-positive case.
      //
      // `external`/`externalKind` are KEPT rather than replaced: the incoming gate reads
      // `external`, and removing it would trade one invisible claim for another.
      md.external = true
      md.externalKind = kind
      md.isExternalTarget = true
      md.externalReason = `php-${kind}`
      labelled++
      byKind[kind] = (byKind[kind] ?? 0) + 1
    }
    return { labelled, shadowed, byKind }
  }

  /**
   * Evidence-tier classification — same rules as the swift/dart/csharp/objc
   * family (see swift wave #266 for the full rationale).
   */
  private classifyEvidenceTier(relationships: ASTEngine.UniversalRelationship[]): void {
    for (const r of relationships) {
      const type = r.type ?? r.relationshipType ?? ""
      const md: any = r.metadata ?? {}
      if (typeof md.receiverTypeEvidence === "string" && md.receiverTypeEvidence.length > 0) {
        r.confidence = Math.min(r.confidence ?? 0.8, 0.8)
        md.evidenceClass = "inferred"
        continue
      }
      if (type === "contains") { md.evidenceClass = "structural"; continue }
      if (type === "imports" || type === "exports" || type === "references") { md.evidenceClass = "import_based"; continue }
      // `part_of` (relabelled from `imports`, 2026-10-23) IS THE IMPORTS TIER, AND IT IS NOT A
      // DEFAULT — the same sentence the fsharp lane wrote for its `#load` rows
      // (real-fsharp-analyzer.ts:3028-3038). A `part_of` row is a FILE-COUPLING fact the SOURCE
      // WRITES: the directive names the file it includes. The default branch would call it
      // `usage_contextual`, which says the target was INFERRED from how the source uses a name —
      // the opposite of the fact.
      if (type === "part_of") { md.evidenceClass = "import_based"; continue }
      if (type === "calls" || type === "uses") {
        md.evidenceClass = (r.confidence ?? 0) >= 0.85 ? "usage_contextual" : "inferred"
        continue
      }
      // `mixes_in` (relabelled from `uses`, 2026-10-23) joins the DECLARED-STRUCTURAL group, not
      // the read group: a trait composition is a grammar clause in the declaration header, not a
      // value read, and the tier follows the construct rather than the old label — ruby's RUBY-D1
      // relabel made exactly this move (real-ruby-analyzer.ts:3260-3268).
      if (type === "instantiates" || type === "extends" || type === "implements" || type === "mixes_in") {
        md.evidenceClass = (r.confidence ?? 0) >= 0.9 ? "structural" : "inferred"
        continue
      }
      if (type === "overrides") {
        // Declaration ancestry plus bounded compatibility is inferred evidence.
        md.evidenceClass = "inferred"
        continue
      }
      md.evidenceClass = "usage_contextual"
    }
  }

  /**
   * Per-symbol cyclomatic complexity (managed-OO family contract — csharp
   * #264 wave precedent). Mirrors the file-level counter's node set exactly,
   * scoped to a single method/function subtree; base 1. Same decision nodes:
   * if/elseif/for/foreach/while/switch-arms/match-arms/catch/ternary +
   * short-circuit && || and or.
   */
  private calculateNodeComplexity(node: Node): number {
    if (!node) return 1
    let complexity = 1
    const stack: Node[] = [node]
    let guard = 0
    while (stack.length > 0 && guard++ < 200000) {
      const n = stack.pop()!
      switch (n.type) {
        case "if_statement":
        case "elseif_clause":
        case "for_statement":
        case "foreach_statement":
        case "while_statement":
        case "do_statement":
        case "case_statement":
        case "default_statement":
        case "match_conditional_expression":
        case "match_default_expression":
        case "catch_clause":
        case "conditional_expression":
          complexity++
          break
        case "binary_expression": {
          let hasLogic = false
          for (let i = 0; i < n.childCount; i++) {
            const c = n.child(i)
            if (c && (c.type === "&&" || c.type === "||" || c.type === "and" || c.type === "or")) {
              hasLogic = true
              break
            }
          }
          if (hasLogic) complexity++
          break
        }
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const child = n.namedChild(i)
        if (child) stack.push(child)
      }
    }
    return complexity
  }

  private calculateCyclomaticComplexity(rootNode: Node): number {
    if (!rootNode) return 1
    let complexity = 1
    const stack: Node[] = [rootNode]
    while (stack.length > 0) {
      const n = stack.pop()!
      switch (n.type) {
        case "if_statement":
        case "elseif_clause":
        case "for_statement":
        case "foreach_statement":
        case "while_statement":
        case "do_statement":
        case "case_statement":
        case "default_statement":
        case "match_conditional_expression":
        case "match_default_expression":
        case "catch_clause":
        case "conditional_expression":
          complexity++
          break
        case "binary_expression": {
          let hasLogic = false
          for (let i = 0; i < n.childCount; i++) {
            const c = n.child(i)
            if (c && (c.type === "&&" || c.type === "||" || c.type === "and" || c.type === "or")) {
              hasLogic = true
              break
            }
          }
          if (hasLogic) complexity++
          break
        }
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const child = n.namedChild(i)
        if (child) stack.push(child)
      }
    }
    return complexity
  }
}
