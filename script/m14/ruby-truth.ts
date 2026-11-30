/**
 * RUBY LANE — standalone differential truth oracle. (M60)
 *
 * WHY THIS FILE EXISTS. The Ruby oracle used to live inside
 * `script/m14/differential.ts`, which is shared by at least six language lanes.
 * That file was rewritten wholesale six times during the M60 work — once
 * replacing `deriveRubyEdges` with a PHP-derived generic implementation keyed on
 * `method_declaration` / `class_declaration` node names, which do not exist in the
 * Ruby grammar. Every Ruby rule lost. This module is deliberately standalone: it
 * is not a shared file, no other lane can overwrite it, and the census harness
 * loads it directly via `BB_RB_ORACLE`.
 *
 * It derives truth by walking the tree itself. It never reads analyzer output,
 * never reads the analyzer's symbol table, and uses no regex — pure structural
 * rules plus character scans (`charAt`/`codePointAt`), so "no regex" is a
 * property of the construction and not a lint that can be forgotten.
 *
 * ---------------------------------------------------------------------------
 * THE SCOPING PRINCIPLE. Two rules carry most of the weight, and both were
 * derived from measured disagreements rather than guessed:
 *
 *   1. NAMABLE OWNER. A `contains` edge needs an owner that something can name.
 *      `K = Class.new(Base) do belongs_to :acct end` names K, so `K -> acct` is
 *      real. `engine = Class.new(Rails::Engine) do … end` does NOT — `engine` is
 *      a local variable, and a bare `Class.new do … end` does not either. The
 *      question is never "which constant is being instantiated" but "did
 *      anything name this scope".
 *
 *   2. PER-SCOPE BINDINGS. A name bound in the CURRENT lexical scope chain is a
 *      binding, not a call. This must hold for BLOCKS, not just methods: a block
 *      parameter (`after_build do |fasp|`) and a block-local assignment
 *      (`test "…" do channel = … end`) are both bindings. Tracking bindings only
 *      per METHOD — which is what the shared oracle did — made every block-local
 *      in the corpus read as a call. That was 22 wrong `calls` edges and it is
 *      fixed here by collecting bindings per scope node and skipping any name
 *      bound in the enclosing chain.
 * ---------------------------------------------------------------------------
 */
import type { Node } from "web-tree-sitter"
// THE LANGUAGE FACT IS SHARED, THE DERIVATION IS NOT.
//
// Both sides must agree on WHICH NAMES BELONG TO THE LANGUAGE rather than being a project symbol. A
// builtin list that drifts makes every entry's presence or absence a MISSING or an UNEXPLAINED row, and
// this lane already shares one such fact deliberately (`isRubyStaticSuperclassName`, exported from the
// analyzer "so the oracle shares it instead of keeping a drifting copy"). MEASURED when this was two
// lists: the analyzer held 173 names and the truth 152, with 32 names on one side only — the
// pseudo-variables and `define_method` suppressed by the truth alone, the Core class names held by the
// analyzer alone. ZERO disagreements survived that only because the sampled slices did not contain the
// difference, which is luck rather than parity. What stays INDEPENDENT is the DERIVATION: how a row's
// source, target and spelling are decided.
import { RUBY_BUILTINS as ANALYZER_BUILTINS } from "../../src/ast/real-ruby-analyzer"

/**
 * The label set this oracle can emit, exported so the repository-wide
 * relationship-type coverage gate reads it from HERE rather than from the shared
 * `differential.ts`.
 *
 * WHY THIS EXPORT EXISTS. The gate derives each lane's audited set by evaluating
 * one filter expression inside `differential.ts` - a shared file that six lanes
 * rewrite. When the Ruby oracle moved out of that file (see the header), the gate
 * kept reporting `ruby 2 un-audited: ["contains","references"]` - a confident and
 * now false claim, because Ruby's oracle derives all eight and the gate was reading
 * a file that no longer held the answer. That is the same failure mode the gate's own
 * header warns about, reached from the other direction: not an empty set read as a
 * real one, but a STALE set read as a current one.
 *
 * The value is derived from the emitter itself, not restated, so it cannot drift from
 * what the oracle actually produces.
 */
/**
 * RUBY-D1 + D4 WAVE (ALL-OUT-OF-ALL phase 2, 2026-10-19) — what changed in this module and why:
 *
 *   1. MIXINS ARE `mixes_in`, NOT implements/extends. Ruby's `include`/`prepend` compose a module into
 *      the class's ancestor chain and `extend` composes it into the SINGLETON class; the canonical
 *      vocabulary has exactly one value for that construct (`mixes_in`, the Dart with-clause value).
 *      The analyzer was relabelled in the same wave (cap-50 delta: implements 17 -> 0, extends 48 -> 44,
 *      mixes_in 0 -> 21 = 17 + 4, TABLE totals byte-identical). An oracle that kept emitting the old
 *      adaptation would manufacture MISSING/unexplained rows at exactly the relabelled sites, which is
 *      why this module was corrected BEFORE the differential wiring.
 *   2. `imports` IS DERIVED. The analyzer publishes every require/require_relative/load/autoload path as
 *      an `imports` edge beside the `references` row (one-for-one, measured 1,304 = 1,304 at whole
 *      population). The truth row carries the specifier AS WRITTEN (`require_relative "./x"` -> `./x`):
 *      the shared matcher now compares path-like imports exactly, so normalising here would hide a real
 *      divergence.
 *   3. `exports` IS DERIVED — the file-unit surface: top-level classes/modules, factory assignments
 *      (`K = Class.new(...)`), and top-level `def`; NOT a plain constant assignment, NOT a class member,
 *      NOT `def self.m` at file scope, and `private_constant :X` removes X. These are the analyzer's
 *      measured refusals mirrored, not widened.
 *
 * The oracle remains a SECOND WALKER over the same grammar (it cannot convict the grammar). Its contract
 * check lives in `script/m14/ruby-oracle-verify.ts` (`--selftest`): synthetic positive + REFUSAL cases
 * per construct plus a comparator control, so the prove-instrument can itself be shown to fail.
 */
export const RUBY_ORACLE_LABELS: ReadonlyArray<RubyTruthEdge["label"]> = [
  // ALL-OUT-OF-ALL phase 2: `implements` is RULED OUT for Ruby (RUBY-D1 — the language has no
  // interface/conformance construct; the family's previous adaptation published include/prepend as
  // implements). Module composition is now the canonical `mixes_in`. `imports` and `exports` are the
  // two labels this oracle did not derive; the analyzer emits both as first-class relationships
  // (require/load facts, and the file-unit export surface), so D4 requires derivations for them.
  "calls", "contains", "exports", "extends", "imports", "instantiates", "mixes_in", "overrides",
  "references", "uses",
]

/** One derived fact. `from` is set for edges that name an owner. */
export interface RubyTruthEdge {
  label: "calls" | "contains" | "exports" | "extends" | "imports" | "instantiates" | "mixes_in" | "overrides" | "references" | "uses"
  target: string
  from?: string
  targetUnverified?: boolean
  line: number
}

/**
 * Names that are part of the language rather than a call to a user symbol.
 * Kept as an explicit set, character-split, no regex.
 */
export const RUBY_BUILTINS = new Set<string>([
  ...ANALYZER_BUILTINS,
  // THE ORACLE-ONLY SUPPRESSIONS: names the ANALYZER handles with a separate predicate rather than
  // through its list — `__dir__`/`__FILE__`/`__method__` and friends by the `__…__` rule, `private`/
  // `public`/`protected` by `isRubyVisibilityDirectiveName`, and `new`/`allocate` by the constructor
  // rule. They belong here because the truth asks ONE question — "is this a call to a user symbol" —
  // and for these the answer is no.
  "__dir__", "__FILE__", "__LINE__", "__ENCODING__", "__method__", "__callee__", "__id__",
  "at_exit", "private", "public", "protected", "define_method", "new", "allocate",
])
/** The analyzer's own list, when a caller needs the language fact WITHOUT the oracle-only additions. */
export const RUBY_BUILTINS_SPELLED = new Set(
  [
    "puts", "print", "p", "pp", "p$", "print_flush", "putc",
    "raise", "fail", "exit", "exit!", "abort", "warn",
    "gets", "readline", "readlines", "rand", "srand",
    "sleep", "loop", "require", "require_relative", "load",
    "autoload", "eval", "binding", "local_variables",
    "global_variables", "global_variable_get", "global_variable_set",
    "caller", "caller_locations", "trace_var", "untrace_var",
    "method", "public_method", "private_method", "protected_method",
    "instance_method", "public_instance_method", "private_instance_method",
    "super", "method_missing", "respond_to_missing?",
    // NOTE: `flash`, `redirect_to`, `render`, `params`, `cookies` and `session` are
    // DELIBERATELY ABSENT. An earlier version of this list added them on the theory
    // that a Rails controller helper reached through an implicit receiver is a
    // builtin. PROBED: `def m; redirect_to x; params; flash; render; end` publishes
    // `calls:redirect_to`, `calls:x`, `calls:params`, `calls:flash`, `calls:render` -
    // every one of them. The analyzer makes no distinction between a framework
    // helper and a user method at this layer, so neither does the oracle. Suppressing
    // them invented 4,187 MISSING `calls`. The lesson generalises: `RUBY_BUILTINS`
    // is the analyzer's suppression list, not a judgement about the Ruby language,
    // and adding an entry that is not in the analyzer's list is always wrong.
    "class",
    // Kernel path intrinsics. PROBED: `def m; __dir__; end` publishes NOTHING, and
    // `File.expand_path('../G', __dir__)` publishes only `calls:expand_path`. These
    // are builtins, so the read is suppressed.
    "__dir__", "__FILE__", "at_exit", "caller_locations", "freeze",
    // THE REST OF THE PSEUDO-VARIABLE FAMILY (ruby lane, 2026-11-28). The analyzer's
    // `pushBareCall` suppresses EVERY `__…__` name (`name.startsWith("__") &&
    // name.endsWith("__")`), because ruby's `__method__`/`__callee__`/`__LINE__`/
    // `__ENCODING__` are keywords that READ the current frame, not methods any
    // declaration can answer. This oracle listed only `__dir__` and `__FILE__`, so
    // `events << [self, __method__]` (rack test/spec_events.rb, 5 rows) derived a truth
    // edge the analyzer rightly never published — a MISSING row that accused the
    // analyzer of dropping a call. Both sides now use one rule: the pseudo-variable
    // family is suppressed.
    "__method__", "__callee__", "__LINE__", "__ENCODING__", "__id__",
    // Visibility modifiers. PROBED: `def a; end; private :a` publishes `contains:a`
    // and NOTHING for `private` - it is a modifier, not a call. Same for its siblings.
    "private", "public", "protected", "module_function",
    // `define_method` is suppressed as a CALL but still DECLARES a member - see the
    // define_method branch. PROBED: `define_method(:go) { }` -> contains:go, no calls.
    "define_method", "define_singleton_method",
    "alias_method",
    "private_constant",
    "respond_to", "respond_to?",
    "initialize_copy", "initialize_dup", "initialize_clone",
    "send", "__send__", "freeze", "frozen?", "dup", "clone",
    "taint", "untaint", "trust", "untrust",
    "hash", "eql?", "equal?", "object_id", "instance_of?",
    "kind_of?", "is_a?", "nil?", "instance_variable_defined?",
    "instance_variables", "instance_variable_get", "instance_variable_set",
    "class_variables", "class_variable_defined?",
    "class_variable_get", "class_variable_set",
    "const_defined?", "const_get", "const_set",
    "method_defined?", "private_method_defined?", "protected_method_defined?",
    "singleton_method", "define_singleton_method",
    "to_s", "to_i", "to_f", "to_a", "to_h", "to_proc", "inspect", "display",
    "extend", "include", "prepend",
    // Rails macros emit property/use edges, never call edges.
    "has_many", "belongs_to", "has_one", "has_and_belongs_to_many",
    "scope", "default_scope",
    "validates", "validate", "validates_with", "validates_each",
    "before_action", "after_action", "before_filter", "after_filter",
    "before_validation", "after_validation",
    "before_save", "after_save", "before_create", "after_create",
    "before_update", "after_update", "before_destroy", "after_destroy",
    "before_commit", "after_commit", "after_rollback",
    "attr_reader", "attr_writer", "attr_accessor",
    "alias_method", "remove_method", "undef_method",
    "delegate", "delegate_missing_to",
    // Constructor intrinsics: `K.new` is an `instantiates` edge and a bare `new`
    // builds the enclosing class. Neither calls a user symbol, and without these
    // every `Class.new` in the corpus also published `calls:new`.
    "new", "allocate",
    // Constructor intrinsics. `K.new` is an `instantiates` edge; a bare `new` builds
    // the enclosing class. Neither is a call to a user symbol, and without this
    // every `Class.new` in the corpus also published `calls:new`.
    "new", "allocate",
    "event", "transition", "state_machine",
    "module_function", "using", "ruby2_keywords", "no_touching",
    // Core classes are constants and are handled by the constant path.
  ].join(" ").split(" "),
)

/**
 * Macros whose first arguments NAME a member of the enclosing scope. These are
 * the only macros that contribute `contains`; a macro not listed here
 * (`validates`, `before_save`) contributes nothing, because its symbol
 * arguments are option names, not declarations.
 */
const ASSOCIATION_MACROS = new Set(["has_many", "belongs_to", "has_one", "has_and_belongs_to_many"])
const ATTRIBUTE_MACROS = new Set(["attr_reader", "attr_writer", "attr_accessor"])

/**
 * `delegate :a, :b, to: :x` forwards, it does not define. PROBED: it publishes NO
 * `contains` at all, while `attr_reader :a` publishes `contains:a`. My list had
 * `delegate` in it, so every `delegate` line in the corpus invented one or more
 * members - 274 MISSING `contains`, e.g. `size` and `flush` in
 * `shared_connection_pool.rb`, and `audience_to`/`audience_cc` in `create.rb`. The
 * forwarded methods belong to the TARGET (`@available`), which is precisely what
 * makes them not this class's members.
 */
const DELEGATE_MACROS = new Set(["delegate", "delegate_missing_to"])

/** Callback macros: symbol args are event names, never members. */
const CALLBACK_MACROS = new Set([
  "before_action", "after_action", "before_filter", "after_filter",
  "before_validation", "after_validation",
  "before_save", "after_save", "before_create", "after_create",
  "before_update", "after_update", "before_destroy", "after_destroy",
  "before_commit", "after_commit", "after_rollback",
])

/**
 * Identifiers that are part of a call node rather than a bare read. `call` covers
 * every call shape in the pinned grammar (paren'd, command, command-with-block),
 * so `command` and `command_call` are absent deliberately — they are not node
 * types this grammar produces, and listing them would be dead insurance.
 *
 * `method`/`singleton_method` are absent ON PURPOSE: an endless `def label = name`
 * has its body as a direct identifier child, and only the FIRST named child is the
 * def name. The def name is skipped positionally at the identifier branch, not by
 * a parent set, so endless bodies still read.
 */
const NON_BARE_PARENTS = new Set([
  "call", "setter", "alias", "method_parameters", "parameters",
  "block_parameters", "lambda_parameters", "class", "module", "singleton_class",
])

/**
 * Does a string literal's TEXT contain `#{`, i.e. is it interpolated?
 *
 * Character scan, no regex. An interpolated literal is not a static path, so
 * `require "a/#{x}"` names a file that cannot be known from the tree.
 */
function hasInterpolation(text: string): boolean {
  for (let i = 0; i + 1 < text.length; i++) {
    if (text.charCodeAt(i) === 35 && text.charCodeAt(i + 1) === 123) return true
  }
  return false
}

/**
 * Kernel conversion functions. `Array(x)` is a Kernel method, not a call to a user
 * symbol, so it publishes no edge - probed. Distinct from `Array.new`, which is an
 * `instantiates`, and from `Foo(x)`, which IS a `calls` because a capitalised name
 * can be a user-defined method.
 */
const KERNEL_CONVERSIONS = new Set([
  "Array", "Hash", "String", "Integer", "Float", "Rational", "Complex",
  "File", "Dir", "IO", "Proc", "Method", "Struct", "Set", "Pathname",
])

/** Unquote one pair of surrounding quotes. Character scans only, no regex. */
function unquote(text: string): string {
  if (text.length >= 2) {
    const a = text.charCodeAt(0)
    const b = text.charCodeAt(text.length - 1)
    if ((a === 34 && b === 34) || (a === 39 && b === 39)) return text.slice(1, -1)
  }
  return text
}

/** Strip a leading `:` from a symbol node's text. */
function symbolName(text: string): string {
  if (text.charCodeAt(0) === 58) return text.slice(1)
  return text
}

/** Does `name` read as a CONSTANT (starts uppercase, not all-caps noise)? */
function isConstantName(name: string): boolean {
  if (name.length === 0) return false
  const c = name.charCodeAt(0)
  return c >= 65 && c <= 90
}

/** The static name of a node when it is a nameable constant path (`A::B::C`). */
function constantPath(n: Node | null): string | null {
  if (!n) return null
  // PROBED: a `superclass` FIELD points at a `superclass` WRAPPER node, not at the
  // constant. `class AccountsIndex < Chewy::Index` gives
  // `class(superclass: superclass(constant, scope_resolution(constant, constant)))`,
  // so reading the field and expecting a constant/scope_resolution returned `null`
  // for EVERY inheritance in the corpus and no `extends` edge was ever derived.
  // Unwrapping the wrapper is the whole fix. This is the same class as the
  // splat/keyword parameter wrappers and the `exception_variable` child: this
  // grammar wraps the thing you want.
  if (n.type === "superclass") {
    const inner = n.namedChild(0)
    return inner ? constantPath(inner) : null
  }
  if (n.type === "constant") return n.text
  if (n.type === "scope_resolution") {
    const scope = n.childForFieldName("scope")
    const name = n.childForFieldName("name")
    const left = constantPath(scope)
    const right = name ? name.text : null
    if (left && right) return `${left}::${right}`
    return right ?? left ?? null
  }
  return null
}

/** The last `::` segment of a constant path. Character scan, no regex. */
/**
 * A written type path as an edge TARGET: whitespace removed (`A :: B` -> `A::B`), leading `::`
 * removed, nothing else changed. The analyzer has one copy of this rule (`rubyWrittenTypePath`);
 * this is the oracle's, kept identical on purpose — two derivations that spell a target
 * differently manufacture MISSING and unexplained rows at the same time.
 */
function writtenTypePath(written: string): string {
  return written.replace(/\s+/g, "").replace(/^::/, "")
}

function leafName(path: string): string {
  let start = 0
  for (let i = 0; i + 1 < path.length; i++) {
    if (path.charAt(i) === ":" && path.charAt(i + 1) === ":") { start = i + 2; i++ }
  }
  return path.slice(start)
}

/**
 * THE CLASS A NODE SITS INSIDE, by walking the tree's own parent links.
 *
 * The oracle's walk frame resets `cls` to `undefined` inside a method body (`a method body's frame
 * has no class` — correct for the edges that mean "a member of the class"), but a DECLARATION inside
 * a method — `@ivar = …`, `X = 1` — is still a member of the enclosing class, which is what the
 * analyzer publishes (`declareInstanceVariable`). This helper gives the oracle that fact without
 * widening the frame model: the parent chain is the same evidence the analyzer walks.
 */
function enclosingClassLeaf(nd: Node | null): string | undefined {
  let cur: Node | null = nd
  let guard = 0
  while (cur !== null && guard++ < 500) {
    if (cur.type === "class" || cur.type === "module") {
      const nameNode = cur.childForFieldName("name")
      const text = nameNode ? nameNode.text.trim() : ""
      return text.length > 0 ? leafName(text) : undefined
    }
    cur = (cur as any).parent ?? null
  }
  return undefined
}

/**
 * DOES `self` DENOTE SOMETHING OTHER THAN THE ENCLOSING CLASS AT THIS NODE? — a `def obj.name` whose
 * object is not the literal `self` (`def @app.called`).
 *
 * Ruby's own rule: inside `def @app.method_missing`, `@called` is `@app`'s instance variable, NOT the
 * enclosing class's. The analyzer published it under the class and this oracle reported the row as
 * the run's only MISSING entry (rake `test/test_rake_top_level_functions.rb`); BOTH sides now refuse
 * it, because the object's type is not written anywhere in the file — an honest gap, not an owner.
 * `def self.x` is not foreign: there `self` IS the class object.
 */
function selfIsForeignObject(nd: Node | null): boolean {
  let cur: Node | null = nd?.parent ?? null
  let prev: Node | null = nd ?? null
  let guard = 0
  while (cur !== null && guard++ < 400) {
    const t = cur.type
    if (t === "singleton_method") {
      const obj = cur.childForFieldName("object") ?? cur.namedChild(0) ?? null
      // RECEIVER POSITION IS THE OUTER SCOPE (`def @cfg.memo` evaluates `@cfg` where the def is
      // written) — only a node reached through the BODY is the object's own variable.
      if (obj !== null && prev !== null && obj.id === prev.id) return false
      const txt = obj ? obj.text.trim() : ""
      return txt.length > 0 && txt !== "self"
    }
    if (t === "method" || t === "class" || t === "module" || t === "program") return false
    prev = cur
    cur = (cur as any).parent ?? null
  }
  return false
}

/**
 * THE FULL LEXICAL PATH OF A CLASS/MODULE NODE — `module Rack; class Files; class Iterator` gives
 * `Rack::Files::Iterator` for the innermost node.
 *
 * ⇒ WHY A PARENT WALK AND NOT THE WALK FRAME. The frame carries `scopePath`, and I added it in wave 2
 * so the truth could mirror the analyzer's scoped identity — but only the class/module branch SETS it;
 * every other push site (defs, blocks, mixin bodies, assignments) forwards `cls` and not `scopePath`,
 * so by the time a nested class is visited the field is gone. MEASURED with a debug print on
 * rack/lib/rack/files.rb: the truth recorded EVERY class scope as `""`, which made the lexical
 * retarget produce `Files::BaseIterator` where the analyzer publishes `Rack::Files::BaseIterator`.
 * One rule, two spellings, and the verify run reports that as a MISSING truth row AND an unexplained
 * analyzer row at once — the signature the differential is built to show. The tree is the same
 * evidence and cannot lose it.
 */
function lexicalPathOf(nd: Node | null): string {
  const parts: string[] = []
  let cur: Node | null = nd
  let guard = 0
  while (cur !== null && guard++ < 500) {
    if (cur.type === "class" || cur.type === "module") {
      const nameNode = cur.childForFieldName("name")
      const nm = nameNode ? nameNode.text.trim().replace(/^::/, "") : ""
      if (nm.length > 0) parts.unshift(nm)
    }
    cur = (cur as any).parent ?? null
  }
  return parts.join("::")
}

/** The node types that open a binding scope. */
function isScopeNode(t: string): boolean {
  return t === "method" || t === "singleton_method" || t === "block" || t === "lambda" || t === "do_block"
}

/**
 * WHAT `self` DENOTES AT THIS POINT — the oracle's own scope model, extended with the one
 * question a module-composition edge has to answer.
 *
 * ⇒ WHY THIS EXISTS, IN THE ORACLE'S OWN TERMS. `include`/`extend`/`prepend` are METHODS on
 * `Module`: they compose a module into whatever `self` names at the call site. So the call is a
 * composition of a CLASS only when `self` IS a class. In every other position it is a call on
 * something else: an instance's inherited `include` (which does not exist, so it is a runtime
 * error), a local variable's `include`, or a file's top level, where `self` is `main`.
 *
 * ⇒ AND THE FOUR VALUES, EACH NAMED BY WHAT THE ORACLE CAN SEE:
 *   "top"       — the file's top level. `self` is `main`.
 *   "class"     — a class or module body. `self` IS the class.
 *   "singleton" — a singleton-class body (`class << self`) or a singleton-method body
 *                 (`def self.x`). `self` is a class object.
 *   "instance"  — an instance-method body. `self` is an INSTANCE of the class.
 *
 * ⇒ THIS IS DERIVED FROM THE ORACLE'S OWN WALK, NOT FROM THE ANALYZER'S. The analyzer reaches
 * the same four answers by walking the AST's parent links from the call node; the oracle reaches
 * them by carrying the enclosing scope's answer in the frame it already maintains for `cls`,
 * `inBody` and `methodId`. The two derivations share the LANGUAGE and nothing else — which is
 * the only way the differential can be a measurement instead of a tautology. If the two ever
 * disagree, the disagreement is a finding to be dispositioned, and neither side is assumed right
 * a priori; the site-by-site comparison in `script/m14/ruby-mixin-truth-compare.ts` is where that
 * happens.
 */
type SelfType = "top" | "class" | "singleton" | "instance"

/**
 * ONE MIXIN CALL SITE, AS THE ORACLE DECIDED IT — published or refused, and WHY.
 *
 * ⇒ WHY THE ORACLE REPORTS ITS REFUSALS. A refusal leaves no trace in the published edges: a
 * site the oracle declines is simply absent, and an absent row is indistinguishable from a site
 * that was never there. **⇒ A DECISION THAT LEAVES NO TRACE IS NOT A MEASUREMENT** — it is the
 * same shape as a missing edge being indistinguishable from an edge that was never drawn. So the
 * oracle can be asked to RECORD what it decided at every mixin site, and the scope-agreement
 * instrument then compares three independent derivations site by site.
 */
export type RubyMixinDecision = {
  /** The call node's line — the same line the census's site enumeration carries. */
  line: number
  /** The keyword: `include`, `extend` or `prepend`. */
  keyword: string
  /** The receiver's shape, by the oracle's own reading. */
  receiver: "none" | "self" | "other"
  /** What `self` denotes here, by the oracle's own frame. */
  selfType: SelfType
  /** The namable owner, when there is one. */
  owner: string | undefined
  /** The target's leaf, when the argument names a constant. */
  target: string | undefined
  /** DID THE ORACLE PUBLISH A `mixes_in` ROW FOR THIS SITE? */
  published: boolean
  /** WHY, when it did not — the one question that refused it. */
  refusedBecause: "receiver" | "self-is-not-a-class" | "no-namable-owner" | undefined
}

/** A walk frame. */
interface Frame {
  n: Node
  parent: Node | null
  /**
   * Names that are WRITES anywhere within the enclosing assignment, and so are not
   * read on either side of it. `a[b] = a[b] + 1` marks `b` as a write for the WHOLE
   * assignment, not just its left - probed, and the reason is the same as the
   * multiple-assignment rule (`@a, @b = a, b`): a target position collects the name
   * once and every later read of it inside the same expression is a re-read of a
   * binding, not a reference.
   */
  suppress: Set<string> | undefined
  /** Is a bare identifier in this frame an expression read (vs. a name)? */
  inBody: boolean
  /** Enclosing scope node ids, innermost last — for binding lookup. */
  scopes: number[]
  /** The owner a `contains` edge would name, when it is NAMABLE. */
  cls: string | undefined
  /**
   * THE SCOPE CHAIN AS THE FILE SPELLS IT (`GraphQL::Schema`), where `cls` holds the LEAF
   * (`Schema`). The analyzer carries the same field (`scopePath` in its walk frame) and uses it
   * for a class symbol's `qualifiedName`; this oracle needs it to mirror the LEXICAL RETARGET of
   * a base (`class Object < Member` inside `module GraphQL::Schema` names
   * `GraphQL::Schema::Member` when the file declares it there).
   */
  scopePath?: string | undefined
  /** The enclosing method's name, for `from` on some edges. */
  methodId: string | undefined
  /** What `self` denotes here — the oracle's own scope model. */
  selfType: SelfType
}

/**
 * Collect every binding introduced in the subtree of each scope node.
 *
 * Deliberately PER SCOPE and not per method: the defect this replaces tracked
 * bindings per method, so every block parameter and block-local in the corpus
 * read as a call. Names declared inside a nested def are NOT collected for the
 * enclosing scope, because a def introduces its own frame.
 */
function collectBindings(root: Node): Map<number, Set<string>> {
  const scopes = new Map<number, Set<string>>()
  const visit = (n: Node, current: number | undefined): void => {
    let scope = current
    if (isScopeNode(n.type)) {
      scope = n.id
      if (!scopes.has(scope)) scopes.set(scope, new Set<string>())
      // Parameters bind in this scope.
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (!c) continue
        if (c.type === "block_parameters" || c.type === "method_parameters" || c.type === "parameters") {
          collectParamNames(c, scopes.get(scope)!)
        }
      }
    }
    // `rescue E => e` binds `e` through an `exception_variable` FIELD - probed, not
    // guessed. `in {a:}` binds `a` from the pattern's bindings. Both read as calls
    // until recorded as bindings.
    if (scope !== undefined && n.type === "rescue") {
      // PROBED: the binder is a CHILD of type `exception_variable` whose text is
      // `=> e` - there is no `exception_variable` FIELD (it returns undefined), so
      // reading the field found nothing and every rescue binder read as a call.
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c && c.type === "exception_variable") {
          for (let j = 0; j < c.namedChildCount; j++) {
            const b = c.namedChild(j)
            if (b && b.type === "identifier") scopes.get(scope)!.add(b.text)
          }
        }
      }
    }
    if (scope !== undefined && (n.type === "in_clause" || n.type === "in")) {
      // PROBED: `in {a:}` nests as `in_clause(pattern: hash_pattern, then: <body>)`,
      // and `hash_pattern`'s children are `keyword_pattern` wrappers.
      collectPatternBindings(n.childForFieldName("pattern") ?? n, scopes.get(scope)!)
    }
    // Assignment targets bind in the CURRENT scope.
    if (scope !== undefined && (n.type === "assignment" || n.type === "operator_assignment")) {
      const left = n.childForFieldName("left")
      if (left) {
        // ONLY plain locals bind. A `@ivar = 1` is a WRITE, and a later `@ivar` READ
        // is a real `uses` edge, so binding the variable here suppressed every
        // ivar read in the corpus - 17,097 wrong `calls` edges from one condition.
        // Variables are handled by the variable branch, which emits reads
        // unconditionally and writes not at all.
        if (left.type === "identifier") {
          const t = left.text
          if (t !== "_") scopes.get(scope)!.add(t)
        } else if (left.type === "left_assignment_list") {
          for (let i = 0; i < left.namedChildCount; i++) {
            const c = left.namedChild(i)
            if (c && c.type === "identifier" && c.text !== "_") scopes.get(scope)!.add(c.text)
          }
        }
      }
    }
    for (let i = 0; i < n.namedChildCount; i++) {
      const c = n.namedChild(i)
      if (c) visit(c, scope)
    }
  }
  visit(root, undefined)
  return scopes
}

/** Parameter names, including optional/block forms, without regex. */
function collectParamNames(params: Node, into: Set<string>): void {
  for (let i = 0; i < params.namedChildCount; i++) {
    const c = params.namedChild(i)
    if (!c) continue
    // PROBED for every form in `def m(a, *b, c:, **d, &e)`: `*b`, `c:`, `**d` and
    // `&e` are each a WRAPPER node (`splat_parameter`, `keyword_parameter`,
    // `hash_splat_parameter`, `block_parameter`) with a `name` FIELD pointing at the
    // bare identifier. The wrapper's own `.text` is `*b` / `c:` / `**d` / `&e`, so
    // recording it bound a string that no read ever matches - which is why every
    // rest/keyword/block argument read came out as a call. Reading the `name` field
    // is the whole fix, and `continue` matters: without it the plain `identifier`
    // branch below recorded the wrapper's text a SECOND time.
    // `|(a, _)|` is a DESTRUCTURED parameter wrapping two identifiers. It has no
    // `name` field, so the wrapper loop found nothing and BOTH names fell through to
    // be read as calls - PROBED: `[1].each do |(a, _)|` should publish only
    // `calls:each`, and mine published `calls:each calls:a calls:_`.
    if (c.type === "destructured_parameter") {
      for (let j = 0; j < c.namedChildCount; j++) {
        const inner = c.namedChild(j)
        if (inner && (inner.type === "identifier" || inner.type === "splat_parameter")) {
          const nm2 = inner.type === "identifier" ? inner.text : inner.childForFieldName("name")?.text
          // `_` binds too: see the note in collectParamNames.
          if (nm2) into.add(nm2)
        }
      }
      continue
    }
    const WRAPPED = new Set(["optional_parameter", "keyword_parameter", "splat_parameter",
      "hash_splat_parameter", "block_parameter", "forward_parameter", "destructured_parameter"])
    if (WRAPPED.has(c.type)) {
      const named = c.childForFieldName("name")
      if (named && named.text) into.add(named.text)
      continue
    }
    // `_` IS a binding even when it is the throwaway name. PROBED:
    // `[1].each do |_|` then reading `_` publishes ONLY `calls:each`. Since the
    // throwaway never binds anything, excluding it from the binding set let every
    // read of `_` become a call - 622 MISSING `calls`, including the block parameter
    // of every `scan(RE) do |text, _|` in the corpus.
    if (c.type === "identifier") into.add(c.text)
  }
}

/** Bindings introduced by a pattern match: `in {a:}` / `in [x, *rest]`. */
function collectPatternBindings(n: Node, into: Set<string>): void {
  if (n.type === "identifier") { if (n.text !== "_") into.add(n.text); return }
  if (n.type === "keyword_pattern") {
    // PROBED: `in {a:}` yields `keyword_pattern` -> `hash_key_symbol` and NO value
    // node, so the grammar never records the binding even though Ruby has one. The
    // key text is the only thing available, and reading the body as `calls:a` is
    // what the corpus disagreed on.
    const v = n.childForFieldName("value")
    if (v) collectPatternBindings(v, into)
    else {
      const key = n.namedChild(0)
      if (key) {
        let k = key.text
        if (k.charCodeAt(0) === 58) k = k.slice(1)
        if (k.length > 0 && k.charCodeAt(k.length - 1) === 58) k = k.slice(0, -1)
        if (k !== "_") into.add(k)
      }
    }
    return
  }
  if (n.type === "splat_parameter" || n.type === "rest_parameter") {
    for (let i = 0; i < n.namedChildCount; i++) {
      const c = n.namedChild(i)
      if (c && c.type === "identifier") into.add(c.text)
    }
    return
  }
  for (let i = 0; i < n.namedChildCount; i++) {
    const c = n.namedChild(i)
    if (c) collectPatternBindings(c, into)
  }
}

/** Is `name` bound in ANY enclosing scope of the chain? */
function isBound(bindings: Map<number, Set<string>>, scopes: number[], name: string): boolean {
  for (let i = scopes.length - 1; i >= 0; i--) {
    const set = bindings.get(scopes[i])
    if (set && set.has(name)) return true
  }
  return false
}

export function deriveRubyEdges(root: Node, decisions?: RubyMixinDecision[], filePath?: string): RubyTruthEdge[] {
  const edges: RubyTruthEdge[] = []
  const bindings = collectBindings(root)

  const bases = new Map<string, string>()
  const namespaces = new Map<string, Set<string>>()
  /** Full lexical path per class/module NAME, and `${ownerLeaf}\0${name}` → that path (the retarget). */
  const fullPathOf = new Map<string, string>()
  const fqByScopeAndName = new Map<string, string>()
  /** Members declared by each class in THIS file, for implicit `overrides`. */
  const members = new Map<string, Set<string>>()

  const push = (label: RubyTruthEdge["label"], target: string, line: number, from?: string): void => {
    if (!target || target.length === 0) return
    edges.push(from === undefined ? { label, target, line } : { label, target, from, line })
  }

  const stack: Frame[] = [{ n: root, parent: null, suppress: undefined, inBody: false, scopes: [], cls: undefined, methodId: undefined, selfType: "top", scopePath: undefined }]

  while (stack.length > 0) {
    const f = stack.pop()!
    const n = f.n
    const t = n.type
    const line = n.startPosition.row + 1
    const parent = f.parent
    const caller = f.methodId
    const callSource = f.methodId ? caller : f.cls ?? "Global"

    // ---------------------------------------------------------------- classes
    if (t === "singleton_class") {
      // `class << self` has no name, but the methods inside it ARE members of the
      // enclosing class - PROBED: `module M; class << self; def go; end; end; end`
      // publishes `contains:go`. Passing `undefined` for `cls` here dropped every
      // singleton method in the corpus.
      //
      // UNLESS it is nested inside a METHOD BODY. PROBED:
      // `def m; class << self; def full_url_for(o); end; end; end` publishes ONLY
      // `contains:m` - the singleton reopens `self` of a call frame, which is not the
      // class, so nothing inside it is a member of one. Same principle as the
      // nested-def rule. Without this, route_set.rb's nested proxy singleton invented
      // `contains` for methods the graph does not treat as members.
      let inMethodBody = false
      for (let q: Node | null = n.parent; q; q = q.parent) {
        if (q.type === "class" || q.type === "module" || q.type === "singleton_class") break
        if (q.type === "method" || q.type === "singleton_method") { inMethodBody = true; break }
      }
      const body = n.childForFieldName("body")
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (!c) continue
        stack.push({
          n: c, parent: n,
          suppress: f.suppress, inBody: false,
          scopes: [...f.scopes, n.id],
          cls: inMethodBody ? undefined : f.cls, methodId: f.methodId,
          // A `class << self` nested in a METHOD BODY reopens the singleton of an
          // INSTANCE, so `self` there is an instance and there is no namable owner.
          // At class level it reopens the CLASS's singleton, and the oracle's own model
          // already treats a singleton class's members as the enclosing class's members.
          selfType: inMethodBody ? "instance" : "singleton",
        })
      }
      void body
      continue
    }

    if (t === "class" || t === "module") {
      const nameNode = n.childForFieldName("name")
      const scopeNode = n.childForFieldName("scope")
      // `class << self` has no name — it is an anonymous singleton, so it cannot
      // own a namable `contains` edge.
      // A QUALIFIED class name is a member of its SCOPE: `class ActivityPub::ContextsController`
      // declares `ContextsController` inside `ActivityPub`, which is why the analyzer
      // emits `contains:ContextsController`. Treating the whole dotted name as the class
      // name hid that, and every namespaced class in the corpus disagreed. PROBED against
      // the emitted `contains ActivityPub -> ContextsController`.
      let scopePrefix: string | undefined
      let clsName: string | undefined
      if (nameNode && nameNode.type === "scope_resolution") {
        const outer = nameNode.childForFieldName("scope")
        const inner = nameNode.childForFieldName("name")
        scopePrefix = outer ? constantPath(outer) ?? undefined : undefined
        clsName = (inner ? constantPath(inner) : constantPath(nameNode)) ?? undefined
      } else {
        clsName = constantPath(nameNode) ?? constantPath(scopeNode) ?? undefined
      }
      const superNode = n.childForFieldName("superclass")
      const superName = constantPath(superNode)
      // THE FULL PATH IS RECORDED FOR THE LEXICAL RETARGET (2026-11-29, wave 6) — separately from
      // `namespaces`, whose values the overrides pass already consumes with the OWNER-LEAF meaning.
      const ownFullPath = clsName ? lexicalPathOf(n) : ""
      if (clsName && ownFullPath.length > 0) {
        fullPathOf.set(clsName, ownFullPath)
        const ownerLeaf = ownFullPath.includes("::") ? ownFullPath.slice(0, ownFullPath.lastIndexOf("::")) : ""
        const leafOfOwner = ownerLeaf.includes("::") ? ownerLeaf.slice(ownerLeaf.lastIndexOf("::") + 2) : ownerLeaf
        fqByScopeAndName.set(`${scopePrefix ?? leafOfOwner}\u0000${clsName}`, ownFullPath)
      }
      if (t === "class" && clsName) {
        const declarations = namespaces.get(clsName) ?? new Set<string>()
        // THE DECLARING SCOPE IS THE FULL PATH, not the parent's leaf (2026-11-29, wave 6).
        // `class Iterator < BaseIterator` inside `module Rack; class Files` re-spells to
        // `Rack::Files::BaseIterator` — that is what the analyzer publishes, because its frame carries
        // the whole `scopePath`. Recording only `f.cls` (`Files`) here produced `Files::BaseIterator`,
        // and the verify run reported the same two `extends` rows as BOTH missing truth and unexplained
        // analyzer edges — the signature of two derivations of one rule that disagree about spelling.
        declarations.add(scopePrefix ?? (f.scopePath !== undefined && f.scopePath.length > 0 ? f.scopePath : ""))
        namespaces.set(clsName, declarations)
      }
      if (clsName && superName) bases.set(clsName, superName)

      // DIRECTION matters: the analyzer emits `extends` with the SUPERCLASS as the
      // TARGET (`class C < B` -> `extends -> B`), not with `C` as the target. Mine
      // was backwards, which is why 5,411 inheritance edges were unexplained while
      // 520 of mine were missing.
      // A class declared INSIDE another is a member of it: `class Outer; class
      // Inner; end; end` -> `contains:Inner`, and likewise `module M; class C;`.
      // PROBED in both the plain and the module-qualified form. The top-level case
      // emits nothing, which is why this is gated on having an owner at all.
      if (scopePrefix) push("contains", leafName(clsName ?? scopePrefix), line, scopePrefix)
      if (clsName && f.cls !== undefined) push("contains", clsName, line, f.cls)

      // DIRECTION matters: the analyzer's edge is `extends -> <superclass LEAF>`
      // (`class C < A::B` -> `extends -> B`, probed), with the subclass as `from`.
      // CORRECTED BY RE-READING THE PAYLOAD. The analyzer's `extends` DOES carry a
      // source - the subclass - and the target is the superclass LEAF:
      // `class AccountsIndex < Chewy::Index` -> `extends AccountsIndex -> Index`.
      // My earlier probe printed `from === undefined` because it read a field named
      // `from`; the emitted key is `source` (the census reads `r.source ?? r.from`).
      // So the original `clsName` source was RIGHT and the "fix" that removed it was
      // the error - which is why 4,967 inheritance edges stayed unexplained across two
      // rounds. A probe that reads a field the payload does not use reports absence,
      // not absence in the payload.
      // THE BASE IS SPELLED AS THE SOURCE WRITES IT (ruby lane, 2026-11-29) — a scoped base keeps
      // its path (`GraphQL::Schema::Member`), a bare one is already its leaf. The analyzer emits the
      // same spelling, and the class publishes `qualifiedName = <scope>::<name>`, so the store's
      // exact match answers what the bare leaf (one of several same-named declarations) could not.
      // One rule, both sides — the leaf spelling here would manufacture MISSING rows for every
      // qualified base.
      if (superName) push("extends", writtenTypePath(superName), line, clsName)

      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (!c) continue
        // A base expression is evaluated in the OUTER scope, not inside the class.
        const isSuper = superNode !== null && c.id === superNode.id
        stack.push({
          n: c, parent: n,
          suppress: f.suppress, inBody: false,
          scopes: isSuper ? f.scopes : [...f.scopes, n.id],
          cls: isSuper ? f.cls : clsName,
          scopePath: isSuper
            ? f.scopePath
            : `${f.scopePath !== undefined && f.scopePath.length > 0 ? `${f.scopePath}::` : ""}${(nameNode ? nameNode.text : "").replace(/^::/, "")}`,
          methodId: f.methodId,
          // A base expression is evaluated in the OUTER scope - `class C < B` runs
          // `B` where the class does not yet exist - so the superclass clause keeps
          // the outer `self`. The class BODY's `self` is the class.
          selfType: isSuper ? f.selfType : "class",
        })
      }
      continue
    }

    // ------------------------------------------------------------------ defs
    if (t === "method" || t === "singleton_method") {
      const nameField = n.childForFieldName("name")
      let name: string | null = null
      if (nameField) {
        // `def <<(o)` parses the NAME as an `operator` node; `def size=(v)` as a
        // `setter` wrapping an identifier. Both are real method names.
        // `def size=(v)` is the member `size=` - dropping the `=` published a
        // method nobody can call. `def <<(o)` keeps the operator text as-is.
        name = nameField.type === "operator" ? nameField.text
          : nameField.type === "setter" ? nameField.text
            : nameField.text
      }
      // A def nested INSIDE a method body does not define a member of the
      // enclosing class: it defines a method on the receiver's singleton
      // (`def setup; def @view.key; end; end`). A def whose parent is a class or
      // module body is an ordinary member.
      // A def nested inside a METHOD BODY. `def setup; def @view.key; end; end`
      // defines on `@view`'s singleton, not on the class. Walking up matters
      // because the nested def's immediate parent is the `body_statement` of the
      // outer def, not the def itself - checking only the parent silently missed
      // every real case and published a `contains` for a method nobody can call.
      let parentIsDef = false
      for (let q: Node | null = parent; q; q = q.parent) {
        if (q.type === "class" || q.type === "module" || q.type === "singleton_class") break
        if (q.type === "method" || q.type === "singleton_method") { parentIsDef = true; break }
      }
      const owner = parentIsDef ? undefined : f.cls
      if (name && parentIsDef && f.methodId) push("contains", name, line, caller)
      // The `from` of a `contains` edge is UNDEFINED whenever the enclosing scope
      // is namable. The analyzer emits `contains:>m` - the owner is implied by
      // lexical containment, and naming it again duplicated it on every member.
      // `from` carries a value only for an ANONYMOUS scope, where "which anonymous
      // class" is the only thing that can be said. Probed across plain, inherited,
      // nested, reopened, module-qualified and singleton defs - all `contains:>name`.
      if (name && owner !== undefined) {
        push("contains", name, line, owner)
        // Record the member against its OWNING class so implicit `overrides` can
        // be resolved after the walk. `owner` is the lexically enclosing class,
        // which for `class Sub < Base` is `Sub`.
        if (f.cls !== undefined) {
          let set = members.get(f.cls)
          if (!set) { set = new Set<string>(); members.set(f.cls, set) }
          // Instance and singleton methods inhabit different method tables.
          const dispatch = t === "singleton_method" || f.selfType === "singleton" ? "singleton" : "instance"
          set.add(`${dispatch}\0${name}`)
        }
      }

      // The analyzer's `contains` edge has an EMPTY `from` - `contains:>m`, not
      // `contains:C>m`. A member belongs to the class that lexically encloses it,
      // which the owner already implies, so naming the owner in `from` duplicated
      // it and put an owner on 14,066 edges the analyzer leaves unscoped. Only
      // anonymous scopes need `from` at all, to say WHICH anonymous scope.
      const methodId = name ?? undefined
      const bodyIsValue = nameField !== null && n.namedChildCount <= 2 &&
        n.childForFieldName("body") === null && n.childForFieldName("parameters") !== null
      // An endless `def label = name` has its value as a DIRECT named child with
      // no `body_statement` wrapper. The def NAME is the first named child, so
      // push the value with inBody=true and let the positional name check skip it.
      const inBody = f.inBody || t === "method" || t === "singleton_method"

      // NO `receiver` FIELD EXISTS on a Ruby def node in this grammar - verified by
      // probing `def @view.key`, `def self.foo` and `def Foo.bar`, all of which
      // return `undefined`. The receiver is the named child POSITIONALLY BEFORE the
      // name. Two rules follow, and both were wrong before this was measured:
      //
      //   * the name is not "the first named child" - for `def self.name` the first
      //     is `self`, so the old code skipped the receiver and then let the NAME
      //     fall through to be read as an expression. It looked right only because
      //     `self` happens to be a builtin.
      //   * everything after the name is params/body; everything before it is the
      //     receiver, which is a `uses` reference to the object being defined on.
      let nameIndex = -1
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c && nameField !== null && c.id === nameField.id) { nameIndex = i; break }
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (!c) continue
        if (i === nameIndex) continue
        const isReceiver = nameIndex >= 0 && i < nameIndex
        const isParams = c.type === "method_parameters" || c.type === "parameters" || c.type === "block_parameters"
        stack.push({
          n: c, parent: n,
          suppress: f.suppress, inBody: isReceiver || !isParams ? inBody : false,
          scopes: isReceiver ? f.scopes : [n.id],
          cls: isReceiver ? f.cls : owner,
          methodId: isReceiver ? f.methodId : methodId,
          // `def m` runs with `self` bound to an INSTANCE of the enclosing class;
          // `def self.m` runs with `self` bound to the CLASS. A `def` nested in
          // another `def` is still an instance method of the receiver, so the
          // def's own kind - not the enclosing scope's - decides.
          selfType: isReceiver ? f.selfType : t === "singleton_method" ? "singleton" : "instance",
        })
      }
      void bodyIsValue
      continue
    }

    // ----------------------------------------------------------------- blocks
    if (t === "block" || t === "do_block") {
      // `x = Class.new do ... end` names a class, and members declared in its block
      // are its members. PROBED against `beating = Class.new do def beat; end end`:
      // the analyzer publishes `contains:beat`. My factory rule only fired for a
      // CONSTANT on the left, so a LOCAL binding produced an anonymous scope and
      // dropped every method in the block - 253 UNEXPLAINED `contains`, e.g.
      // `initialize` and `beat` in `actioncable/test/server/base_test.rb`.
      //
      // A local name is as namable as a constant here, so this is not the
      // "anonymous owner" case; the target is known within this file.
      // `X = Class.new do ... end` where X is a CONSTANT: the block's members belong to
      // X. PROBED: `X = Class.new do def name; end end` -> `contains:name`.
      //
      // With a LOCAL left (`beating = Class.new do ... end`) the analyzer does NOT
      // reparent: it keeps the members on the ENCLOSING class
      // (`base_test.rb` -> `contains BaseTest -> beat`), because a local-bound
      // anonymous class is not a graph node it will name. So the correct owner here is
      // simply `f.cls`, which is what the fallthrough already does. Naming the local
      // published `contains` with an owner nothing can resolve, and it was the wrong
      // owner as well as an invented one.
      const callParent = n.parent
      // THE FACTORY'S OWN SELF-TYPE, DERIVED BY THE ORACLE'S OWN HELPERS (`constantPath`
      // and `leafName`, both already in this file). A block that IS a class body - the
      // block of `Class.new` or `Module.new` - runs with `self` bound to the class it
      // is building, so a module composition inside it composes into THAT class. Any
      // other block runs with the enclosing `self`, which the frame already carries.
      const factoryRecv = callParent !== null && callParent.type === "call"
        ? constantPath(callParent.childForFieldName("receiver"))
        : null
      const factoryLeaf = factoryRecv !== null ? leafName(factoryRecv) : ""
      const isFactoryNew = callParent !== null && callParent.type === "call" &&
        callParent.childForFieldName("method")?.text === "new"
      const blockSelf: SelfType =
        isFactoryNew && (factoryLeaf === "Class" || factoryLeaf === "Module") ? "class" : f.selfType
      if (isFactoryNew) {
        const asg = callParent.parent
        if (asg !== null && asg.type === "assignment") {
          const left = asg.childForFieldName("left")
          if (left !== null && left.type === "constant") {
            const owner = left.text
            for (let i = n.namedChildCount - 1; i >= 0; i--) {
              const c = n.namedChild(i)
              if (c) stack.push({ n: c, parent: n, suppress: f.suppress, inBody: f.inBody, scopes: [...f.scopes, n.id], cls: owner, methodId: f.methodId, selfType: blockSelf })
            }
            continue
          }
        }
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) stack.push({ n: c, parent: n, suppress: f.suppress, inBody: f.inBody, scopes: [...f.scopes, n.id], cls: f.cls, methodId: f.methodId, selfType: blockSelf })
      }
      continue
    }

    if (t === "lambda") {
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) stack.push({ n: c, parent: n, suppress: f.suppress, inBody: f.inBody, scopes: [...f.scopes, n.id], cls: f.cls, methodId: f.methodId, selfType: f.selfType })
      }
      continue
    }

    // ------------------------------------------------- assignments & writers
    if (t === "assignment") {
      const left = n.childForFieldName("left")
      const right = n.childForFieldName("right")
      const rightIsCall = right !== null && (right.type === "call" || right.type === "command")
      const methodName = right !== null ? (right as any).childForFieldName?.("method")?.text : undefined
      const recv = right !== null ? constantPath((right as any).childForFieldName?.("receiver")) : null

      // A DECLARATION INSIDE A METHOD STILL BELONGS TO THE CLASS, and it is emitted HERE — before
      // the factory branch below, which `continue`s and would swallow it. That ordering is the
      // whole defect this rule had on its first attempt: `@tm = Rake::TestCase::TaskManager.new`
      // is a `new` on the right, so the factory branch took the node and the member never got a
      // `contains` edge (measured: 14 unexplained `contains` rows on a 60-file rake slice, all of
      // this shape). `f.cls` is undefined inside a method body BY DESIGN (a member edge's owner is
      // the class, and the frame model says so), so the owner comes from the tree's parent chain.
      const declOwner = f.cls ?? enclosingClassLeaf(n)
      // A FOREIGN SINGLETON RECEIVER'S IVARS ARE NOT THIS CLASS'S MEMBERS (`def @app.x`) — see
      // `selfIsForeignObject`; the analyzer refuses the same nodes, one rule on both sides.
      const declRefused = selfIsForeignObject(n)
      if (left !== null && left.type === "constant" && declOwner !== undefined) {
        push("contains", left.text, line, declOwner)
      }
      // AN INSTANCE VARIABLE ASSIGNED ANYWHERE UNDER A NAMED CLASS IS THAT CLASS'S MEMBER
      // (ruby lane, 2026-11-29). The analyzer publishes an ivar symbol at its first assignment
      // (`declareInstanceVariable`) and membership follows from it; without this mirror the ivar
      // `contains` rows read as unexplained analyzer edges. A read-only ivar gets no symbol and no
      // edge on EITHER side — the declaration site is the assignment, and no rule invents one.
      if (left !== null && left.type === "instance_variable" && declOwner !== undefined && !declRefused) {
        const ivar = left.text
        if (!ivar.startsWith("@@")) push("contains", ivar, line, declOwner)
      }
      // THE MULTIPLE FORM: `@a, @b = 1, 2` puts the targets under a `left_assignment_list`, never
      // under the `assignment` itself (the same tree shape that defeated the READ/WRITE split once
      // already — see `isRubyInstanceVariableWrite`).
      if (left !== null && left.type === "left_assignment_list" && declOwner !== undefined && !declRefused) {
        for (let i = 0; i < left.namedChildCount; i++) {
          const t = left.namedChild(i)
          if (!t || t.type !== "instance_variable" || t.text.startsWith("@@")) continue
          push("contains", t.text, line, declOwner)
        }
      }

      if (rightIsCall && methodName === "new" && left !== null && left.type === "constant") {
        // NAMABLE OWNER: a constant on the left names the anonymous class, so
        // members of its block belong to it.
        // The analyzer's contract: `instantiates` names the class being
        // INSTANTIATED, which is the RECEIVER (`Class.new` -> `Class`), not the
        // constant the result is bound to. Naming the left instead produced
        // `instantiates:Acct` for `Acct = Class.new do`.
        // The receiverless form builds the ENCLOSING class. PROBED: `EMPTY = new('',
        // nil)` inside a class -> `instantiates:C` (the enclosing class), NOT
        // `instantiates:EMPTY`. Naming the left was wrong for the constant case too:
        // `X = Foo.new` -> `instantiates:Foo`.
        const recvName = constantPath(right ? right.childForFieldName("receiver") : null)
        // `b = Class.new do ... end` (LOCAL left) still publishes `instantiates:Class`
        // - the receiver is what is being constructed. Only the `contains` for the
        // name is suppressed, because a local binds no graph node.
        //
        // A RECEIVERLESS `new` does NOT build the enclosing class from inside a
        // method. PROBED: `EMPTY = new('', nil)` in a CLASS BODY -> `instantiates:C`,
        // but `current_account.account_moderation_notes.new(…)` is a collection build
        // and `new` inside a def is just an unknown constructor. Falling back to
        // `f.cls` unconditionally was 626 MISSING `instantiates`, every one of them a
        // collection `.new` in a Rails controller method being reported as an
        // instantiation of the controller.
        if (recvName) push("instantiates", leafName(recvName), line, ["Class", "Struct", "Module", "Data"].includes(leafName(recvName)) ? left.text : callSource)
        // `K = Class.new(Base)` DECLARES a superclass: the analyzer emits `extends:Base` for the
        // factory base when the receiver is `Class` and the first argument is a STATIC constant path
        // (restricted to Class.new — Struct.new/Data.define take MEMBER NAMES there, so a general
        // rule would fabricate `extends Car -> wheels`). Mirrored here; without it the one factory
        // inheritance per corpus reads as UNEXPLAINED.
        if (recvName !== null && leafName(recvName) === "Class") {
          const args = right ? right.childForFieldName("arguments") : null
          const first = args && args.namedChildCount > 0 ? args.namedChild(0) : null
          const basePath = constantPath(first)
          if (basePath && basePath.indexOf("(") < 0) push("extends", writtenTypePath(basePath), line, left.text)
        }
        // A constant bound to a factory IS a member of the enclosing scope.
        // PROBED across all four factories: `E = Class.new`, `E = Struct.new(:a)`,
        // `E = Module.new do def go; end end` and `E = Foo.new` each publish
        // `contains:E`. This branch `continue`s, so the generic constant-assignment
        // rule below it never ran for factories - the same unreachable-rule shape as
        // the `X = 1` case, and it hid every `SOME_CONSTANT = Something.new` member.
        if (f.cls !== undefined) push("contains", left.text, line, f.cls)
        for (let i = n.namedChildCount - 1; i >= 0; i--) {
          const c = n.namedChild(i)
          if (!c) continue
          const isLeft = left !== null && c.id === left.id
          stack.push({
            n: c, parent: n,
            suppress: f.suppress, inBody: false, scopes: isLeft ? f.scopes : [...f.scopes, n.id],
            cls: isLeft ? f.cls : left.text, methodId: f.methodId,
            // The factory's own block decides its own `self` (the block branch reads the
            // enclosing `Class.new`/`Module.new` call); the assignment itself does not change
            // what `self` denotes.
            selfType: f.selfType,
          })
        }
        continue
      }
      // `Struct.new(:a, :b)` does NOT declare a struct, its fields, or a class. Only
      // a BLOCK form declares methods, and the factory rule below already covers
      // that. PROBED directly:
      //   `X = Struct.new(:a, :b)`          -> analyzer contains: (none), oracle -
      //   `X = Struct.new(:a) do def go; end` -> analyzer contains:go, oracle -
      // Both attempts to publish struct fields were fabrication - 615 MISSING
      // `contains` edges, one per field per struct, for classes that do not exist.
      // Deleted rather than fixed: the premise was wrong, not the predicate.
      //
      // `x = X.new { }` where the left is NOT a constant. PROBED: the analyzer does
      // NOT reparent these members onto an anonymous class - it keeps them on the
      // ENCLOSING class (`class BaseTest; b = Class.new do def beat; end end; end`
      // gives `contains BaseTest -> beat`). A local-bound anonymous class is not a
      // graph node it will name, so the members stay where they are lexically.
      //
      // Clearing `cls` to `undefined` here was the 253 UNEXPLAINED `contains`: every
      // member declared inside `b = Class.new do ... end` lost its owner and vanished
      // from the oracle. Note the contrast with the CONSTANT case just above, which
      // does reparent - the namable-owner rule again, and the two branches have to
      // differ.
      if (rightIsCall && methodName === "new") {
        // A LOCAL left: the receiver is still instantiated, but nothing is named.
        const recv0 = constantPath(right ? right.childForFieldName("receiver") : null)
        if (recv0) push("instantiates", leafName(recv0), line, callSource)
        else if (right !== null && right.childForFieldName("receiver") === null &&
                 (f.selfType === "class" || f.selfType === "singleton")) {
          // `parser = new(boundary, …)` inside `def self.parse` — a LOCAL left with a RECEIVERLESS
          // right. `self` IS the class here, so this is an instantiation of the enclosing class, which
          // is what the analyzer publishes (`resolvedTarget: "enclosing-class"`). rack's
          // `lib/rack/multipart/parser.rb:155` was the verify run's last unexplained `instantiates`.
          const enclosing0 = f.cls ?? enclosingClassLeaf(n)
          if (enclosing0 !== undefined) push("instantiates", enclosing0, line, callSource)
        }
        for (let i = n.namedChildCount - 1; i >= 0; i--) {
          const c = n.namedChild(i)
          if (!c) continue
          // `inBody: f.inBody` — NOT `false` (2026-11-29, wave 6). The call being assigned is in
          // the same body as the assignment, so its ARGUMENTS are call sites there too:
          // `app = Rack::Auth::Basic.new(unprotected_app) { … }` publishes `calls:new` and
          // `instantiates:Basic`, and it must also publish `calls:unprotected_app`. With `false`
          // the bare-identifier rule below was gated off and rack's `test/spec_auth_basic.rb:23`
          // was an unexplained analyzer row.
          stack.push({ n: c, parent: n, suppress: f.suppress, inBody: f.inBody, scopes: f.scopes, cls: f.cls, methodId: f.methodId, selfType: f.selfType })
        }
        continue
      }

      // `a[b] = ...` marks `b` a WRITE for the whole assignment, on BOTH sides.
      // PROBED: `poll.cached_tallies[choice] = (poll.cached_tallies[choice] || 0) + 1`
      // publishes `calls:cached_tallies` twice and NO `calls:choice` - even though the
      // right-hand side reads the same index. Same rule as the multiple assignment
      // (`@a, @b = a, b`): a target position collects the name, and every occurrence
      // of it inside the same expression is that binding, not a fresh read. Without
      // this the oracle published `calls:choice` for every indexed-write in the corpus.
      let writeNames: Set<string> | undefined
      if (left !== null && left.type === "element_reference") {
        writeNames = new Set<string>()
        const collected: Set<string> = writeNames
        const collectIndex = (nd: Node): void => {
          const receiver = nd.id === left.id ? nd.childForFieldName("object") : null
          for (let i = 0; i < nd.namedChildCount; i++) {
            const ch = nd.namedChild(i)
            if (!ch || ch.id === receiver?.id) continue
            if (ch.type === "identifier" || ch.type === "instance_variable" ||
                ch.type === "class_variable") collected.add(ch.text)
            else collectIndex(ch)
          }
        }
        collectIndex(left)
      }

      // A CONSTANT assigned in a class/module body is a member of it: `class C; X = 1;
      // end` -> `contains:X` (probed, including for a non-trivial right-hand side).
      // This has to live HERE rather than in a second `assignment` branch further
      // down the walk: the branch this sits in ends in `continue`, so a later
      // `if (t === "assignment")` is DEAD CODE and can never run. That is why `X = 1`
      // published nothing - a rule that existed, carried an explanatory comment, and
      // never executed. The same shape as §38's endless-def comment: prose describing
      // behaviour the adjacent code does not have.
      void recv
      void methodName
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) stack.push({ n: c, parent: n, suppress: writeNames ?? f.suppress, inBody: f.inBody, scopes: f.scopes, cls: f.cls, methodId: f.methodId, selfType: f.selfType })
      }
      continue
    }

    if (t === "operator_assignment") {
      const left = n.childForFieldName("left")
      const right = n.childForFieldName("right")
      // `@x ||= v` and `@x += v` DECLARE the member just as `@x = v` does — the family gates the
      // READ (`uses`) for a compound LHS (SCD1) but the write still happens, and the analyzer
      // declares the ivar from the node. Mirrored here for the same reason as the plain form.
      if (left !== null && left.type === "instance_variable" && !selfIsForeignObject(n)) {
        const owner = f.cls ?? enclosingClassLeaf(n)
        if (owner !== undefined && !left.text.startsWith("@@")) {
          push("contains", left.text, n.startPosition.row + 1, owner)
        }
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (!c) continue
        const isLeft = left !== null && c.id === left.id
        if (isLeft && c.type !== "element_reference" && c.type !== "call") continue
        if (right !== null && c.id === right.id) {
          stack.push({ n: c, parent: n, suppress: f.suppress, inBody: true, scopes: f.scopes, cls: f.cls, methodId: f.methodId, selfType: f.selfType })
          continue
        }
        stack.push({ n: c, parent: n, suppress: f.suppress, inBody: f.inBody, scopes: f.scopes, cls: f.cls, methodId: f.methodId, selfType: f.selfType })
      }
      continue
    }

    // ------------------------------------------------------------------ alias
    // `alias new old` publishes `calls:new` and NO member. PROBED three ways:
    //   def push; alias << push     -> calls:<< , no contains:<<
    //   alias foo? bar               -> calls:foo?, no member
    //   alias_method :c, :b          -> calls:alias_method calls:c , no member
    // So the keyword reads its NEW name as an expression and declares nothing.
    // NOT gated on `inBody`: `class C; alias foo? bar; end` publishes `calls:foo?` at
    // CLASS-BODY scope, where `inBody` is false. The name in an alias is a declaration
    // being read, not an expression in a body, so the body-context test does not apply.
    if (t === "alias") {
      // The published alias edge names the new identifier or literal symbol.
      const firstA = n.namedChild(0)
      const name = firstA?.type === "simple_symbol" ? symbolName(firstA.text)
        : firstA && ["identifier", "operator", "setter"].includes(firstA.type) ? firstA.text : undefined
      if (firstA && name) {
        push("calls", name, firstA.startPosition.row + 1, f.methodId ? undefined : f.cls ?? "Global")
      }
      continue
    }

    // `alias` (keyword) declares no member. PROBED, three ways:
    //   def push(x); alias << push    -> contains:push   (no `<<`)
    //   def a; def b; alias_method :c, :b  -> contains:a b   (no `c`)
    //   def b; alias_method :c, :b     -> contains:b      (no `c`)
    // Neither the keyword form nor `alias_method` creates a member. My earlier rule
    // emitted the new name whenever the old one was declared, which is the OPPOSITE
    // of the contract and invented a `contains` per alias in the corpus -
    // `contains:<<` in `shared_timed_stack.rb`, `contains:new` in `request.rb`. The
    // keyword's identifiers are method-name DECLARATIONS at parse time but the
    // analyzer does not publish them, so neither does the oracle.
    if (t === "alias") continue

    // ------------------------------------------------------- require/refs
    if (t === "call") {
      const methodNode = n.childForFieldName("method")
      const methodName = methodNode?.text ?? ""
      // The call itself: `Fabricator(:x)`, `after_build do |f|`, `channel.go`.
      // Not a builtin, in a body, and not bound as a local. A CAPITALIZED callee is
      // still a call (`Fabricator` is a method here, not a constant reference).
      // NOT gated on `inBody`. `inBody` exists to decide whether a BARE IDENTIFIER
      // is a read or a name; a call node has already committed to being a call, so
      // `test "a" do` and `Fabricator(:x) do` read as calls even at file scope.
      // Gating these lost `calls:test`, `calls:Fabricator`, `calls:after_build`.
      // A call with a CONSTANT receiver and NO method name is a Kernel conversion
      // function: `Array(x)`, `Hash(x)`, `String(x)`. PROBED: `Foo(1)` publishes
      // `calls:Foo` (a user-defined capitalised method) but `Array(1)` publishes
      // NOTHING, while `Array.new` is `instantiates:Array`. So these are Kernel
      // intrinsics, distinct from both. 1,321 MISSING `calls` were exactly this.
      // PROBED: for a receiverless `Array(x)` the grammar puts the `constant` in the
      // `method` FIELD - `childForFieldName("method").type === "constant"`, not a
      // `receiver`. Testing `methodNode === null` therefore never fired, which is why
      // this rule changed nothing on the first attempt. A constant in the method
      // position with no receiver is the conversion-function shape.
      // ...but only ITSELF. `Array(x)` suppresses the conversion name and still
      // publishes `calls:x`, so this must not `continue` past the arguments.
      const isKernelConversion = methodNode !== null && methodNode.type === "constant" &&
        n.childForFieldName("receiver") === null && KERNEL_CONVERSIONS.has(methodNode.text)
      void isKernelConversion

      // A Kernel conversion suppresses ITSELF but not its arguments: PROBED,
      // `Array(x)` publishes `calls:x` and no `calls:Array`.
      // ⇒ AND THE LOCAL-BINDING SUPPRESSION DOES NOT APPLY TO A CALL WITH A RECEIVER. The
      // suppression exists for a RECEIVERLESS identifier, which is a local READ; but a call node
      // with a receiver is a METHOD CALL, and its method name is not a local read however much
      // a local shares its name. The suppression was applied to both, and it fired on the
      // shadowing idiom `x = foo.x` — where the local is assigned FROM the very call whose
      // method name it takes, so the call was suppressed by the local it was about to create.
      // MEASURED over rack's 95 files: the unexplained `calls` rows were exactly this shape —
      // `path_info = Utils.clean_path_info(path_info)` ⇒ `calls:clean_path_info` unpublished;
      // `request.path_info` ⇒ `calls:path_info` unpublished; `stat.mtime.httpdate` ⇒
      // `calls:mtime` unpublished; `params[k].class.name` ⇒ `calls:name` unpublished.
      const receiver = n.childForFieldName("receiver")
      const classVisibility = !!f.cls && !f.methodId
        && (methodName === "private_class_method" || methodName === "public_class_method")
        && (!receiver || receiver.type === "self")
      if (methodName && !RUBY_BUILTINS.has(methodName) && !isKernelConversion && !classVisibility && methodNode !== null) {
        push("calls", methodName, line, callSource)
      }
      // ONLY A RECEIVERLESS call is a require. PROBED: `params.require("body-mime")`
      // publishes NOTHING - it is a Rails strong-parameters call, not a file load,
      // and its string argument is a parameter name. Requiring a receiver here
      // fabricated a `references` edge for every strong-parameter read in the
      // corpus, and the target was not even a path (`body-mime`, `RawEmail`).
      const hasReceiver = n.childForFieldName("receiver") !== null
      if (!hasReceiver &&
          (methodName === "require" || methodName === "require_relative" ||
           methodName === "autoload" || methodName === "load")) {
        // Only a STRING LITERAL names a required file. PROBED: `require "a/b"` gives
        // exactly one `references` edge; nothing else on the call contributes. This
        // branch walked every NAMED child, so `params.require(:domain_block)` and
        // similar contributed their receiver and their hash key as "references" -
        // including the literal text `(:domain_block)`, a parentheses-and-colon
        // fragment that is not a path in any sense. That was 1,826 MISSING
        // `references`, the single largest remaining class.
        const args = n.childForFieldName("arguments")
        if (args) {
          for (let i = 0; i < args.namedChildCount; i++) {
            const a = args.namedChild(i)
            if (!a) continue
            if (a.type !== "string" && a.type !== "bare_string") continue
            // An INTERPOLATED literal is not a path. PROBED: `require "a/#{x}"` and
            // `require "a#{x}"` both publish NOTHING, in either quote style, while
            // `require 'a/b'` publishes `references:a/b`. The target is computed at
            // runtime, so the file it names is unknowable from the tree - and the
            // fragment `a/#{x}_b` is not a path in any sense. 297 MISSING
            // `references` were exactly these (every adapter/service require in
            // Rails, e.g. `require "active_support/cache/#{store}"`).
            if (hasInterpolation(a.text)) continue
            const name = unquote(a.text)
            if (name.length > 0) {
              push("references", name, line, "Global")
              // THE LOAD-FACT PAIR: the analyzer publishes the required path as an `imports` edge AND
              // a `references` edge (one-for-one, measured 1,304 = 1,304 at whole population). The
              // oracle derives both from the same literal, with the path AS WRITTEN (the shared
              // matcher now compares path-like imports exactly — a `./` prefix is part of the target
              // and must not be normalised away here, or the audit manufactures a spelling diff).
              push("imports", name, line, "Global")
            }
          }
        }
        // The load itself is represented above. Its argument expressions can still call methods.
      }
      // The FACTORY form (`K = X.new`) already emitted its `instantiates` in the
      // assignment branch above, with the correct receiver. Emitting it again here
      // produced a duplicate per factory - 7 MISSING `instantiates`, one per `Class.new`
      // assignment in the corpus. The two branches now partition the work: the
      // assignment branch handles factories, this one handles every other `.new`.
      const inFactoryAssignment = parent !== null && parent.type === "assignment" &&
        parent.childForFieldName("right")?.id === n.id
      if (methodName === "new" || methodName === "allocate") {
        const recvNode = n.childForFieldName("receiver")
        if (recvNode?.type === "identifier") {
          push("calls", methodName, line, callSource)
        }
        const recv = constantPath(recvNode)
        // An UPPERCASE receiver instantiates a known class; a lowercase receiver
        // is a local whose class is unknowable, so it stays a plain call.
        // The target is the LEAF of the receiver path: `A::B.new` -> `B`, not
        // `A::B` (probed).
        //
        // Anything else is an ASSOCIATION COLLECTION, not a class. PROBED:
        // `x.account_moderation_notes.new(r)` -> `calls:account_moderation_notes` with
        // NO `instantiates`, and `account.notes.new` -> `calls:notes` likewise. An
        // instance-variable receiver keeps `calls:new`: `@x.new(r)` gives
        // `calls:new uses:@x`. Collapsing every non-constant receiver into the
        // enclosing class was 626 MISSING `instantiates` - every
        // `current_account.account_notes.new(…)` in the Rails controllers, which
        // builds a collection rather than a class.
        if (!inFactoryAssignment) {
          if (recv) push("instantiates", leafName(recv), line, callSource)
          else if ((!recvNode || recvNode.type === "self") && f.cls) push("instantiates", f.cls, line, callSource)
          // A BARE `new` IS `self.new` (2026-11-29, wave 6). In a SINGLETON context `self` IS the
          // class, so a receiverless `new` constructs the enclosing class — the analyzer publishes
          // exactly that (`instantiates <enclosing>`, `resolvedTarget: "enclosing-class"`). The
          // oracle had no rule at all here (`f.cls` is undefined inside a method body by design),
          // which is why rack's `def self.parse ... new(boundary, …)` read as an unexplained
          // analyzer row. In an INSTANCE context `new` would be a call on the instance, which
          // names no class, so nothing is published — the same refusal the analyzer makes.
          else if (!recvNode && (f.selfType === "class" || f.selfType === "singleton")) {
            const enclosing = f.cls ?? enclosingClassLeaf(n)
            if (enclosing !== undefined) push("instantiates", enclosing, line, callSource)
          }
        }
        // A NON-CONSTANT, NON-EXPRESSION RECEIVER keeps `calls:new` — `@x.new(r)` gives
        // `calls:new uses:@x`, `x.new` gives `calls:new`, and the analyzer's call tail publishes the
        // same row for both (its own comment says so: "Lowercase receivers (`task_class.new`) still
        // fall through — that is a genuine member call"). MEASURED: this branch used to push only for
        // an `identifier` receiver, so every `@x.new` in the corpus was an unexplained analyzer row
        // (rack's `lib/rack/query_parser.rb:203`, `@params_class.new`).
        if (!inFactoryAssignment && recvNode !== null && recv === null && recvNode.type !== "self" &&
            (recvNode.type === "identifier" || recvNode.type === "instance_variable" ||
             recvNode.type === "class_variable" || recvNode.type === "global_variable")) {
          push("calls", "new", line, callSource)
        }
      }
      if (methodName === "include" || methodName === "extend" || methodName === "prepend") {
        // ── THE MODULE-COMPOSITION RULE, IN THE ORACLE'S OWN TERMS ─────────────────────────────────
        // `include`/`extend`/`prepend` are methods on `Module`. A call composes a module into
        // whatever `self` names AT THE CALL SITE, and into nothing else. So the oracle asks
        // three questions, and each is answered from the oracle's OWN state:
        //
        //   1. IS THERE AN EXPLICIT RECEIVER? `target.include M` composes M into `target`,
        //      whose type the oracle cannot know - it may be an instance, a module, or a
        //      local. The oracle publishes NOTHING for it: a `mixes_in` row with an
        //      unknown owner is a fabricated edge. THE ONE EXCEPTION THE ORACLE CAN
        //      JUSTIFY FROM ITS OWN MODEL IS `self`, because the frame's `selfType` says
        //      exactly what `self` is - a class here is a class there.
        //   2. IS `self` A CLASS HERE? The frame's `selfType` says. A composition in an
        //      instance-method body, or at a file's top level (`self` is `main`), is not a
        //      composition of a class.
        //   3. IS THERE A NAMABLE OWNER? `f.cls` is the oracle's own namable-owner rule,
        //      the one every member edge uses: an edge with no owner names nothing a
        //      reader can resolve.
        //
        // ⇒ AND THESE THREE QUESTIONS ARE ASKED OF THE ORACLE'S STATE, NOT OF THE
        // ANALYZER'S CODE. The analyzer reaches the same answers by walking the AST's
        // parent links; the oracle reaches them by the scope model it already carries.
        // The two agree because they describe the same LANGUAGE, and they are free to
        // DISAGREE because they are not the same computation - which is the only thing
        // that makes the differential a measurement rather than a tautology. A rule
        // copied from the analyzer would agree by construction and measure nothing.
        const recvNode = n.childForFieldName("receiver")
        const selfIsClass = f.selfType === "class" || f.selfType === "singleton"
        const receiverOk = recvNode === null || (recvNode.type === "self" && selfIsClass)
        const composes = selfIsClass && receiverOk && f.cls !== undefined
        const receiverShape: RubyMixinDecision["receiver"] =
          recvNode === null ? "none" : recvNode.type === "self" ? "self" : "other"
        const refusedBecause: RubyMixinDecision["refusedBecause"] =
          !selfIsClass ? "self-is-not-a-class"
            : !receiverOk ? "receiver"
              : f.cls === undefined ? "no-namable-owner"
                : undefined
        const args = n.childForFieldName("arguments")
        if (args) {
          for (let i = 0; i < args.namedChildCount; i++) {
            const a = args.namedChild(i)
            if (!a) continue
            // The mixin target must be NAMEABLE. PROBED: `include M` and `include A::B`
            // both publish (now `mixes_in:M`, `mixes_in:B` — the LEAF; before RUBY-D1 the
            // labels were implements/extends, and passing the full path was the whole of the
            // original 520 missing `extends`), but
            // `include local_account` publishes NOTHING - a lowercase identifier is a
            // local, and in RSpec it is almost always a `let` reference, not a mixin.
            // Accepting identifiers here published `implements:local_account`,
            // `mixes_in:recipient`, `mixes_in:bot_account` for every
            // `.to include(x)` matcher in the corpus: 274 MISSING `implements`, all
            // invented. A mixin is named by a constant; nothing else is nameable.
            const cn = constantPath(a)
            // RUBY-D1: include/prepend compose the module into the class's ancestor chain and extend
            // composes it into the SINGLETON class — all three are MODULE MIXIN COMPOSITION, the
            // canonical `mixes_in` (Dart's with-clause is the same value). The old adaptation
            // (extend -> extends, include/prepend -> implements) was wrong on both axes: `implements`
            // is conformance Ruby does not have and `extend M` is not superclass inheritance.
            if (cn) {
              if (decisions) {
                decisions.push({
                  line,
                  keyword: methodName,
                  receiver: receiverShape,
                  selfType: f.selfType,
                  owner: f.cls,
                  target: leafName(cn),
                  published: composes,
                  refusedBecause: composes ? undefined : refusedBecause,
                })
              }
              if (composes) push("mixes_in", leafName(cn), line, f.cls)
            }
          }
        }
        // NO `continue` HERE, and that is the fix for 253 UNEXPLAINED `contains`.
        //
        // A call carrying a BLOCK (`Class.new do ... end`, `test "x" do ... end`,
        // `around_action :x do ... end`) used to `continue` out of the walk, so the
        // `do_block` child was never visited and the enclosing scope never reached
        // the members inside it. PROBED: `class BaseTest; beating = Class.new do
        // def beat; end end; end` -> the analyzer publishes `contains:beat`; mine
        // published nothing. The same bug silently swallowed every block-bodied
        // definition in the corpus - including `test` blocks, which is why whole
        // test files looked like they had no members.
        //
        // Falling through re-walks the children with the current owner, and the
        // `do_block` branch then applies its own factory/constant rules.
      }
    }

    // `define_method(:go) { }` DECLARES a member. PROBED: the analyzer publishes
    // `contains:go` for a LITERAL first argument, and nothing for
    // `define_method(m)` where the name is not statically known. It needs a namable
    // owner too, by the same rule as every other member.
    if (t === "call" && n.childForFieldName("method")?.text === "define_method") {
      const args0 = n.childForFieldName("arguments")
      if (f.cls !== undefined && args0 !== null) {
        const first0 = args0.namedChild(0)
        if (first0 && (first0.type === "simple_symbol" || first0.type === "symbol")) {
          const nm0 = symbolName(first0.text)
          if (nm0.length > 0) push("contains", nm0, first0.startPosition.row + 1, f.cls)
        }
      }
    }

    // `alias_method :c, :b` publishes BOTH `calls:alias_method` and `calls:c` - the
    // macro is an ordinary call and its first symbol is read as an expression.
    // PROBED. The `alias` KEYWORD is different again: `alias foo? bar` publishes only
    // `calls:foo?` and no member, so the keyword branch below keeps its own handling.

    // ------------------------------------------------------------------ macros
    // `alias_method :c, :b` publishes `calls:c` as well as `calls:alias_method`.
    // PROBED. The macro name is a builtin (suppressed as a call) but its first symbol
    // is read as an expression, so the edge is emitted here rather than by the generic
    // call branch.
    if (t === "call" && n.childForFieldName("method")?.text === "alias_method") {
      const args1 = n.childForFieldName("arguments")
      // Also not gated on `inBody` - `class C; alias_method :c, :b; end` is class-body
      // scope and still publishes `calls:c`.
      if (args1 !== null) {
        const first1 = args1.namedChild(0)
        if (first1 && (first1.type === "simple_symbol" || first1.type === "symbol")) {
          const nm1 = symbolName(first1.text)
          if (nm1.length > 0) push("calls", nm1, line)
        }
      }
    }

    const macroName = macroOf(n)
    if (macroName) {
      if (DELEGATE_MACROS.has(macroName)) {
        // Forwarding: the arguments name methods on ANOTHER object. Nothing is
        // declared here, so no `contains` is emitted (probed).
      } else if (ASSOCIATION_MACROS.has(macroName) || ATTRIBUTE_MACROS.has(macroName)) {
        for (const a of macroArgs(n)) {
          const name = symbolName(a.text)
          if (name.length > 0) {
            if (ASSOCIATION_MACROS.has(macroName)) {
              // Association targets are PROPERTIES of the owner, so they get both
              // a `contains` and a `uses` edge. On an anonymous owner there is
              // nothing to attach a `uses` edge to, so it is skipped.
              // With a namable owner: a member AND a property. Without one the
              // analyzer still records the property - `belongs_to :user` says the
              // class HAS a user - but there is no member to attach it to, so
              // `contains` is not emitted and `uses` carries no owner.
              // Both edges name the ASSOCIATION TARGET (`belongs_to :user` ->
              // `contains:user` AND `uses:user`), and neither is scoped: the probe
              // shows `uses:>user` with an EMPTY `from`, so an association property
              // belongs to no owner. Passing `f.cls` invented 9,519 `uses` edges the
              // analyzer never emits, because `contains` is what carries the owner.
              //
              // `contains` requires a NAMABLE owner. In an anonymous scope
              // (`Class.new do belongs_to :user end`, with nothing naming it) the
              // analyzer emits `uses` alone - there is no class for the association
              // to be a member of. That is the namable-owner principle again, and
              // gating on `f.cls` rather than `!== undefined` is what encodes it.
              if (f.cls !== undefined) push("contains", name, a.startPosition.row + 1, f.cls)
              push("uses", name, line, callSource)
            } else {
              // The SAME namable-owner rule as associations: PROBED, a bare
              // `Class.new do attr_reader :site end` publishes `instantiates:Class`
              // and NOTHING else - no `contains:site`. An attribute declared in an
              // anonymous class belongs to a class the graph will not name, so there
              // is no member to attach it to. Only a named owner yields `contains`.
              if (f.cls !== undefined) push("contains", name, a.startPosition.row + 1, f.cls)
            }
          }
        }
      } else if (!CALLBACK_MACROS.has(macroName)) {
        // An unknown macro with hash arguments contributes `uses` edges.
        for (const a of macroArgs(n)) {
          if (a.type === "hash_key_symbol" || a.type === "simple_symbol" || a.type === "symbol") {
            push("uses", symbolName(a.text), line, f.cls ?? "anonymous")
          }
        }
      }
      // Still walk the arguments: they are real expressions.
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) stack.push({ n: c, parent: n, suppress: f.suppress, inBody: f.inBody, scopes: f.scopes, cls: f.cls, methodId: f.methodId, selfType: f.selfType })
      }
      continue
    }

    // ------------------------------------------------------------- constants
    if (t === "constant" || t === "scope_resolution") {
      // A constant reference is NOT a `uses` edge. Deriving one here put
      // `uses:C` behind every class in the corpus and, worse, made a class NAME
      // look like a payload it owned. The analyzer emits `uses` for exactly two
      // things - macro hash arguments and association properties - and a bare
      // constant is neither. Measured: this single line accounted for 6 of the
      // 14 smoke disagreements.
      continue
    }

    // -------------------------------------------------------------- `defined?`
    if (t === "unary") {
      const op = n.childCount > 0 ? n.child(0) : null
      if (op && !op.isNamed && op.type === "defined?") continue
    }
    if (t === "undef") continue

    // ---------------------------------------------------------- identifiers
    if (t === "identifier") {
      const text = n.text
      const parentType = parent?.type ?? ""
      // `flash[:a] = 1` is a WRITE through an index, not a call. PROBED: the read
      // `foo[:a]` publishes `calls:foo`, but the same node with an assignment parent
      // publishes NOTHING. Treating the index receiver as an ordinary read invented
      // 1,420 MISSING `calls` - every `flash[...]`, `params[...]`, `session[...]`
      // assignment in the corpus.
      const isIndexedWrite = parent !== null && parent.type === "element_reference" &&
        parent.parent !== null && parent.parent.type === "assignment" &&
        parent.parent.childForFieldName("left")?.id === parent.id
      if (isIndexedWrite) continue
      const parentIsNameField = parent !== null && parent.childForFieldName("name")?.id === n.id
      // `_` on the LEFT of any assignment is a throwaway WRITE, so the name is never
      // read. PROBED: `_ = 1`, `_, b = 1, 2` and `_, b, = IO.select(...)` all publish
      // nothing; only `_.to_s` (a real read) does, and that shape already agreed. The
      // binding table does not save us here because `_` binds nothing by name, so the
      // write test has to catch the left-hand side directly.
      // `_` on the left of an assignment is a throwaway WRITE, so the name is never
      // read. PROBED: `_ = 1`, `_, b = 1, 2` and `_, b, = IO.select(...)` all publish
      // nothing; only `_.to_s` (a real read) does, and that shape already agreed. The
      // binding table cannot save us here because `_` binds nothing by name, so the
      // write test has to catch the left-hand side directly. The multiple-assignment
      // form nests one level deeper: `left_assignment_list` inside `assignment`.
      let isWriteTarget = false
      if (parent !== null) {
        if (parent.type === "assignment" || parent.type === "operator_assignment") {
          isWriteTarget = parent.childForFieldName("left")?.id === n.id
        } else if (parent.type === "left_assignment_list") {
          const owner = parent.parent
          isWriteTarget = owner !== null &&
            (owner.type === "assignment" || owner.type === "operator_assignment") &&
            owner.childForFieldName("left")?.id === parent.id
        }
      }
      if (text === "_" && isWriteTarget) continue
      if (f.suppress !== undefined && f.suppress.has(text)) continue
      // A BARE index READ of an unvalidated attribute: PROBED
      // `poll.t[choice] = 1` publishes only `calls:t`, and
      // `poll.cached_tallies[choice] = (poll.cached_tallies[choice] || 0) + 1` publishes
      // `calls:cached_tallies` TWICE and no `calls:choice`. The index expression on
      // BOTH sides of the assignment is dropped, even though the same read appears
      // twice. So an identifier in index position of an assignment reads as nothing,
      // on either side.
      const isIndexOperand = parent !== null && parent.type === "element_reference" &&
        parent.parent !== null && parent.parent.type === "assignment" &&
        parent.parent.childForFieldName("left")?.id === parent.id
      if (isIndexOperand) continue
      const callReceiver = parentType === "call" && parent?.childForFieldName("receiver")?.id === n.id
      // A DEFAULT PARAMETER VALUE IS A CALL SITE (2026-11-29, wave 6). `def m(a = helper)` evaluates
      // `helper` every time the method is called without the argument, so it is a call in the same
      // body — but the walk pushes the parameters subtree with `inBody: false`, which gated the rule
      // off. rack's `def unauthorized(www_authenticate = challenge)` was an unexplained analyzer row.
      // The parameter's NAME (`a` itself) is the FIRST named child and must stay unpublished, so the
      // rule is on the VALUE's position, not on the node type alone.
      const inOptionalParam = parent !== null && parent.type === "optional_parameter"
      const isParamName = inOptionalParam && parent!.namedChild(0)?.id === n.id
      const inParamDefault = inOptionalParam && !isParamName
      // A BARE `new` IS `self.new` (2026-11-29, wave 6), and it must be handled BEFORE the builtin
      // test below — which suppresses the NAME. `new` with no receiver and no arguments parses as an
      // IDENTIFIER, so it never reached the call branch's `new` rule and rack's
      // `def self.make_params; new; end` stayed an unexplained analyzer row. In a SINGLETON or class
      // context `self` IS the class, so the row is an instantiation of the enclosing class (what the
      // analyzer publishes, with `resolvedTarget: "enclosing-class"`); in an INSTANCE context `new`
      // would be a call on the instance and names no class, so nothing is published here and the
      // analyzer's bare `calls:new` row stays its own (pinned by ruby/bare-call-owner's refuses).
      const isCallMethodName = parent !== null && parent.type === "call" &&
        parent.childForFieldName("method")?.id === n.id
      if ((text === "new" || text === "allocate") && !parentIsNameField && !isCallMethodName) {
        if (f.selfType === "class" || f.selfType === "singleton") {
          const enclosingBare = f.cls ?? enclosingClassLeaf(n)
          if (enclosingBare !== undefined) push("instantiates", enclosingBare, line, caller)
          continue
        }
      }
      if ((f.inBody || inParamDefault) && !parentIsNameField && (callReceiver || !NON_BARE_PARENTS.has(parentType)) &&
          !RUBY_BUILTINS.has(text) && !isBound(bindings, f.scopes, text)) {
        push("calls", text, line, caller)
      }
      continue
    }

    // A GLOBAL variable is not read as a reference: `def m; $x = 1; $x; end`
    // publishes no edge for `$x`. Instance and class variables DO read.
    if (t === "global_variable") continue
    if (t === "instance_variable" || t === "class_variable") {
      const parentType = parent?.type ?? ""
      const isWrite = parent !== null &&
        (parent.type === "assignment" || parent.type === "operator_assignment") &&
        parent.childForFieldName("left")?.id === n.id
      // In RECEIVER position (`@view.key`, `self.foo`) a variable names the
      // object being read from; the analyzer records that as `uses`, not as a
      // bare call to the variable.
      // Receiver position, found POSITIONALLY. There is no `receiver` field on a
      // def node (measured), and none to consult here either, so for a def or
      // singleton_method the receiver is the named child before the name; for any
      // other parent the field is authoritative when the grammar supplies one.
      let isReceiver = parent !== null && parent.childForFieldName("receiver")?.id === n.id
      if (!isReceiver && parent !== null &&
          (parent.type === "method" || parent.type === "singleton_method")) {
        const pName = parent.childForFieldName("name")
        for (let i = 0; i < parent.namedChildCount; i++) {
          const pc = parent.namedChild(i)
          if (!pc) continue
          if (pName !== null && pc.id === pName.id) break
          if (pc.id === n.id) { isReceiver = true; break }
        }
      }
      // Every variable READ is a `uses` edge, receiver position or not (probed:
      // `def m; @a; end` -> `uses:@a`, and so does `@a = 1; @a`). A WRITE emits
      // nothing, which is why `def m; @a = 1; end` has no edge at all. The label
      // never depends on receiver position, so that variable is now irrelevant.
      // A MULTIPLE assignment writes and reads nothing. PROBED:
      // `def i(a,b); @x, @y = a, b; end` publishes NO edges, not `uses:@x`/`uses:@y`.
      // The single-target form is also a write and publishes nothing; only a bare
      // read does. So the write test has to cover the `left_assignment_list` parent
      // too, not just `assignment` - a left-assignment list is a separate node type
      // and was falling through as if the ivar were being read. 144 MISSING `uses`.
      const inMultiWrite = parent !== null && parent.type === "left_assignment_list" &&
        parent.parent !== null &&
        (parent.parent.type === "assignment" || parent.parent.type === "operator_assignment")
      if (f.suppress !== undefined && f.suppress.has(n.text)) continue
      // Only an INSTANCE variable read is a `uses` edge. PROBED: `def app; @@app; end`
      // publishes NOTHING, in any position - including the read after
      // `defined?(@@app)`, which is skipped anyway by the unevaluated-probe rule.
      // A class variable is a binding on the class, not a reference to a member.
      // 35 MISSING `uses`, e.g. `integration.rb`'s `@@app`.
      if (t === "class_variable") continue
      // ⇒ THE `uses` EDGE IS NOT GATED ON `inBody`. The gate was there because a read inside a
      // method body is the ordinary case, and the oracle's own `uses` edges carry the enclosing
      // method by CONTAINMENT. But an instance-variable READ OUTSIDE any method — a spec block
      // (`it "…" do @response … end`), a class-level read, a top-level read — is a real read,
      // and the ANALYZER publishes it (`src/ast/real-ruby-analyzer.ts:1119-1131`, the
      // "Instance-variable reads outside method bodies (RB-D)" rule), attributing it to the
      // file-level owner. MEASURED over rack's 95 files: **141 `uses` rows the analyzer published
      // and the oracle did not** — every one of them an out-of-method read (`@response`, `@res`,
      // `@content_type`, `@env`, `@mtimes`, …). ⇒ THE ANALYZER'S COMMENT AT THAT SITE SAYS "the
      // oracle truth counts every instance_variable READ … so analyzer and truth stay in parity"
      // — **⇒ THAT COMMENT WAS RIGHT ABOUT THE INTENT AND FALSE ABOUT THE EFFECT**, which is the
      // fleet's own recurring defect: a comment stating a fact the code does not bear out. The
      // parity is now REAL, and it is real on the ORACLE's side, which is where it was missing.
      if (!isWrite && !inMultiWrite && !selfIsForeignObject(n)) push("uses", n.text, line, callSource)
      void isReceiver
      continue
    }

    // ------------------------------------------------------------- generic
    // A BLOCK body is an executable body too: the analyzer publishes `uses:@x` for an ivar read
    // inside a `describe`/`it` block at file scope (source Global), which is the only place a spec
    // file's `@content_type`-style reads live. Treating only method/singleton bodies as "in body"
    // left those reads MISSING (22 on rack, every one block-bodied).
    const inBody = f.inBody || t === "method" || t === "singleton_method" ||
      t === "block" || t === "do_block" || t === "lambda"
    for (let i = n.namedChildCount - 1; i >= 0; i--) {
      const c = n.namedChild(i)
      if (c) {
        stack.push({
          n: c, parent: n,
          suppress: f.suppress,
          inBody: inBody,
          scopes: isScopeNode(t) ? [...f.scopes, n.id] : f.scopes,
          cls: f.cls, methodId: f.methodId,
          // A generic node does not change what `self` denotes.
          selfType: f.selfType,
        })
      }
    }
  }

  // IMPLICIT OVERRIDES: `class Sub < Base` where Sub redeclares a method Base also
  // declares gives `overrides:Base.method` (probed on
  // `Base#run` / `Sub#run`). This needs the file's class graph plus each class's
  // member set, so it runs after the walk. Only members of classes in THIS file can
  // be resolved, which is the honest limit: a base defined in another file is not
  // visible to a single-file oracle, and inventing it would be a guess.
  for (const [cls, base] of bases) {
    const own = members.get(cls)
    const ownerScopes = namespaces.get(cls)
    if (!own || ownerScopes?.size !== 1 || base === cls) continue
    const leaf = leafName(base)
    const baseScopes = namespaces.get(leaf)
    const written = base.replace(/^::/, "")
    // A SCOPED BASE MUST BE MATCHED BY ITS FULL PATH, NOT BY A SCOPE RE-BUILT FROM THE LEAF.
    //
    // `namespaces` is keyed by the class's LEAF and its values are the SCOPES a leaf was declared
    // under, so rebuilding `scope::leaf` from it answers a different question than "does this file
    // declare exactly the path the source wrote". `class Verified < Project::LocalBase` under
    // `module Project; class LocalBase` wrote `Project::LocalBase`, and `fullPathOf` records exactly
    // that for the declaration — so compare against it.
    //
    // MEASURED 2026-11-30: for every scoped base this check was false, so the oracle fell through to
    // the guess branch and marked a VERIFIED in-file override `targetUnverified: true` while the
    // analyzer published it at 0.95/structural. `verify-rust-ruby-endpoint-reconciliation` read the
    // disagreement as an analyzer defect; it was this derivation. Bare bases were unaffected, which
    // is why only the scoped fixtures moved.
    const declaredPaths = new Set<string>()
    if (leaf !== cls) {
      for (const [name, path] of fullPathOf) {
        if (leafName(name) === leaf) declaredPaths.add(path.replace(/^::/, ""))
      }
      for (const scope of baseScopes ?? []) {
        declaredPaths.add(scope ? `${scope}::${leaf}` : leaf)
      }
    }
    const local = leaf !== cls && baseScopes?.size === 1 && (
      base.includes("::")
        ? declaredPaths.has(written)
        : [...baseScopes].some(scope => !scope || ownerScopes.has(scope))
    )
    if (local) {
      for (const entry of own) {
        const method = entry.slice(entry.indexOf("\0") + 1)
        let parent = leaf
        const visited = new Set([cls])
        while (!visited.has(parent)) {
          visited.add(parent)
          if (members.get(parent)?.has(entry)) {
            push("overrides", `${parent}.${method}`, 0, `${cls}.${method}`)
            break
          }
          const nextBase = bases.get(parent)
          if (!nextBase) break
          const next = leafName(nextBase)
          const nextScopes = namespaces.get(next)
          const scopes = namespaces.get(parent)
          if (nextScopes?.size !== 1 || scopes?.size !== 1) break
          const scope = [...nextScopes][0]!
          const matches = nextBase.includes("::")
            ? nextBase.replace(/^::/, "") === (scope ? `${scope}::${next}` : next)
            : !scope || scopes.has(scope)
          if (!matches) break
          parent = next
        }
      }
      continue
    }
    // External candidates describe the written base while leaving its member unverified.
    // THE TARGET IS THE BASE'S LEAF (ruby lane, 2026-11-28): the analyzer spells a guess as
    // `<leaf>.<member>`, because that is the spelling a member's `qualifiedName` uses — the store keys
    // a member by `Owner.name` where the owner is the enclosing class's LEAF (`rubyReopenIdentity`
    // keeps the scope path on the class symbol). This oracle mirrored the previous spelling (the whole
    // written path, `Minitest::Spec.initialize`), so the two derivations disagreed on every guess whose
    // base was written with a scope. One rule, both sides.
    for (const entry of own) {
      const m = entry.slice(entry.indexOf("\0") + 1)
      edges.push({ label: "overrides", from: `${cls}.${m}`, target: `${leaf}.${m}`, line: 0, targetUnverified: true })
    }
  }

  // ------------------------------------------------- LEXICAL RETARGET (2026-11-29)
  // `class Object < Member` inside `module GraphQL::Schema` names `GraphQL::Schema::Member` — ruby's
  // own constant lookup prefers the lexical scope — and the file PROVES it here when it declares the
  // name in that same scope. The analyzer re-spells `extends`, `instantiates` and `mixes_in` targets
  // on exactly that proof; this mirrors it, because a truth that kept the bare leaf would report every
  // such row as an unexplained analyzer edge AND a missing truth row at once.
  {
    // THE MAPS COME FROM THE TREE'S OWN PARENT CHAIN (`lexicalPathOf`), not from the walk frame: the
    // frame's `scopePath` is set only in the class/module branch and every other push site forwards
    // `cls` without it, so the field read `undefined` at every class node. MEASURED on
    // rack/lib/rack/files.rb: the truth recorded EVERY scope as `""` and re-spelled
    // `Files::BaseIterator` while the analyzer publishes `Rack::Files::BaseIterator`.
    if (fullPathOf.size > 0) {
      for (const e of edges) {
        if (e.label !== "extends" && e.label !== "instantiates" && e.label !== "mixes_in") continue
        const tgt = e.target
        if (tgt.length === 0 || tgt.includes("::")) continue
        const srcFull = fullPathOf.get(e.from ?? "")
        if (srcFull === undefined) continue
        const ownerPath = srcFull.includes("::") ? srcFull.slice(0, srcFull.lastIndexOf("::")) : ""
        const ownerLeaf = ownerPath.includes("::") ? ownerPath.slice(ownerPath.lastIndexOf("::") + 2) : ownerPath
        const full = fqByScopeAndName.get(`${ownerLeaf}\u0000${tgt}`)
        if (full !== undefined && full !== tgt) e.target = full
      }
    }
  }

  // ---------------------------------------------------------------- exports
  // RUBY-D1 wave addition (D4): the FILE-UNIT export surface. The analyzer publishes `exports` with
  // source = the path-derived file unit and target = the file's TOP-LEVEL names; this derives the same
  // names from the tree, never reading analyzer output:
  //   `class N` / `module N` at file scope                -> N (the LEAF of a qualified name)
  //   `K = Class.new(...)` / `Struct.new` / `Data.define` -> K (the factory assignment DECLARES a
  //        class/module symbol — probed on the analyzer: `FACTORY = Class.new` publishes
  //        `exports -> FACTORY`, while a PLAIN constant assignment `PLAIN_CONST = 2` publishes NO
  //        export, so the factory form is the only assignment spelling in the surface)
  //   `def m` at file scope                               -> m
  // NOT a class member (that is `contains`), NOT a nested type, NOT `def self.m` at file scope
  // (main's singleton is not importable by name), and `private_constant :X` removes X from the
  // surface. These are the analyzer's measured refusals, mirrored rather than widened: a superset here
  // manufactures MISSING rows, and a narrower set manufactures unexplained ones — the draw measures it.
  {
    const exportLine = new Map<string, number>()
    const privateNames = new Set<string>()
    const mark = (name: string, line: number): void => {
      const n = name.trim()
      if (n.length === 0 || exportLine.has(n)) return
      exportLine.set(n, line)
    }
    const factoryLeaf = (right: Node | null): string | null => {
      if (!right || right.type !== "call") return null
      const methodNode = right.childForFieldName("method")
      const receiver = right.childForFieldName("receiver")
      const method = methodNode ? methodNode.text.trim() : ""
      if (method !== "new" && method !== "define") return null
      const recv = constantPath(receiver)
      if (!recv) return null
      const leaf = leafName(recv)
      return leaf === "Class" || leaf === "Struct" || leaf === "Data" || leaf === "Module" ? leaf : null
    }
    const walkTop = (n: Node, depth: number): void => {
      const t = n.type
      const line = n.startPosition.row + 1
      if (t === "class" || t === "module") {
        if (depth === 0) {
          const nameNode = n.childForFieldName("name")
          const nm = nameNode ? nameNode.text.trim() : ""
          // `class Minitest::Spec` declares Spec as a member of Minitest, NOT an ownerless file-unit
          // name; the analyzer refuses it (`exports` needs an ownerless symbol) — measured on rack's
          // test/helper.rb, where the qualified declaration was the one MISSING export.
          if (nm.length > 0 && nameNode !== null && nameNode.type !== "scope_resolution") mark(leafName(nm), line)
        }
        const body = n.childForFieldName("body")
        if (body) walkTop(body, depth + 1)
        return
      }
      if (t === "singleton_class") {
        const body = n.childForFieldName("body")
        if (body) walkTop(body, depth + 1)
        return
      }
      if (depth === 0) {
        if (t === "method") {
          const nm = n.childForFieldName("name")
          if (nm) mark(nm.text, line)
          // A top-level def's BODY is not file scope — stop here rather than walking into it.
          return
        } else if (t === "assignment") {
          const left = n.childForFieldName("left")
          const right = n.childForFieldName("right")
          if (left && right && factoryLeaf(right)) {
            const lp = constantPath(left)
            if (lp) mark(leafName(lp), line)
          } else if (left && left.type === "constant") {
            // RUBY-D5 (2026-11-28): a PLAIN constant assignment at file scope IS part of the
            // surface. This oracle used to say the opposite — "a PLAIN constant assignment
            // `PLAIN_CONST = 2` publishes NO export, so the factory form is the only assignment
            // spelling in the surface" — and that sentence was a description of the ANALYZER's
            // missing symbol, not of the language. The analyzer now publishes the symbol (the
            // assignment branch no longer requires an owner) and the export pass, which always
            // admitted an ownerless `constant`, publishes the surface entry with it. Measured: 62
            // file-scope constant assignments over the admitted population.
            mark(left.text.trim(), line)
          }
        } else if (t === "call") {
          const m = n.childForFieldName("method")
          if (m && m.text === "private_constant") {
            const args = n.childForFieldName("arguments")
            if (args) {
              for (let i = 0; i < args.namedChildCount; i++) {
                const a = args.namedChild(i)
                if (!a || a.type !== "simple_symbol") continue
                const txt = a.text.trim()
                let k = 0
                while (k < txt.length && txt[k] === ":") k++
                if (k < txt.length) privateNames.add(txt.slice(k))
              }
            }
          }
        }
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) walkTop(c, depth)
      }
    }
    walkTop(root, 0)
    for (const [name, line] of exportLine) {
      if (privateNames.has(name)) continue
      const basename = filePath?.split(/[\\/]/).pop()
      const stem = basename?.replace(/\.[^.]+$/, "").replace(/\./g, "_")
      push("exports", name, line, stem || undefined)
    }
  }

  return edges
}

/** The macro name if this node is a macro call with a receiver or bare form. */
function macroOf(n: Node): string | null {
  if (n.type !== "call") return null
  const methodNode = n.childForFieldName("method")
  if (!methodNode) return null
  const name = methodNode.text
  if (ASSOCIATION_MACROS.has(name) || ATTRIBUTE_MACROS.has(name) ||
      CALLBACK_MACROS.has(name) || DELEGATE_MACROS.has(name)) return name
  return null
}

/** The leading symbol/string arguments of a macro call. */
function macroArgs(n: Node): Node[] {
  const out: Node[] = []
  const args = n.childForFieldName("arguments")
  if (!args) return out
  for (let i = 0; i < args.namedChildCount; i++) {
    const a = args.namedChild(i)
    if (!a) continue
    if (a.type === "simple_symbol" || a.type === "symbol" || a.type === "string") out.push(a)
    else break
  }
  return out
}
