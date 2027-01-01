/**
 * real-java-analyzer.ts — the Java `.java` AST analyzer.
 *
 * Author: Muhammad Ishaq Khan.
 *
 * WHAT IT IS. `RealJavaAnalyzer` implements `ASTEngine.LanguageAnalyzer` for `.java`: one
 * tree-sitter walk publishes symbols and the ten relationship types this lane covers —
 * contains, imports, exports, references, uses, calls, instantiates, extends, implements,
 * overrides. Wired at `src/ast/engine.ts` `getAnalyzer` → `case "java"`.
 *
 * THE FOUR EXTENDED VOCABULARY VALUES ARE RULED, NOT IMPLEMENTED (2026-10-23) — `decorates`,
 * `renders`, `mixes_in`, `part_of` leave the denominator by RULING, each with a whole-population
 * count and a falsifier (validation/m14/verification/JAVA-EXTENDED-TYPES-2026-10-23.md):
 * `decorates` is ONTOLOGICAL — an annotation is a type mention with CONSTANT arguments (JLS 9.7.1),
 * not an applied callable, and it is already published here as references{isAnnotation,
 * annotatedKind}; `renders`/`mixes_in`/`part_of` are GRAMMAR-ABSENCE — 0 of the served grammar's
 * 143 named node types is a render, mixin or part-inclusion production, and R2 is unavailable in
 * principle because a patched node would fire 0. Instrument:
 * script/m14/java-extended-types-census.ts; measurements in validation/m14/measurements/
 * java-extended-types-census.json, java-grammar-nodes.json, java-r1-grammar.json.
 *
 * WHERE THE REST LIVES. Docs: `docs/analyzers/java.md` (grammar provenance +
 * per-type emission sites). Declaration spec: `script/m14/spec/java-completeness.json`.
 * Fixtures + expectations: `validation/m14/fixtures/java/**`. Gate: `script/m14/
 * incoming-gate.ts`, arbiter `script/m14/incoming-rule.ts` — BOTH SHARED/Lead-owned: propose
 * in `validation/m14/proposals/java-*.md`, never edit. Owner state: `validation/m14/
 * verification/JAVA-STATE.md`.
 *
 * WHEN THIS FILE CHANGES, ALSO EDIT: the docs file above, the completeness spec when a type's
 * coverage moves, the java fixtures + their `.expectation.json`, and JAVA-STATE.md with the
 * before/after gate columns. A take from another branch that replaces this file loses
 * gate-measured fixes (see JAVA-STATE.md §3) — re-measure the gate's columns, not only the
 * fixture failure count.
 *
 * GRAMMAR. `tree-sitter-java`, shipped as `wasm/tree-sitter-java.wasm` (a redistributor
 * build of `tree-sitter-wasms@0.1.11`; sha256 + provenance in the docs file). There is NO
 * vendored grammar source under `grammars/` for this lane, so the wasm cannot be rebuilt
 * from this tree — only re-sourced and re-admitted.
 *
 * ARBITER CONTRACT THIS FILE RELIES ON. A target must name a DECLARATION (a leaf name, not
 * `Owner.member`: the resolver's key space is declaration names) or carry a claim the arbiter
 * verifies — `metadata.isExternal*` through `externalClaimOf`/`verifyExternalClaim`, and the
 * family binding spelling `${caller}${BINDING_SEP}${binding}` with `metadata.localBinding`.
 * `script/m14/**` owns them; this file only consumes those rules.
 *
 * 2026-10-18 COMPLETE-SURFACE WAVE (all of it measured; see docs/analyzers/java.md):
 *   - ANNOTATION type mentions emit `references` (+ isAnnotation/annotatedKind) in every position,
 *     including package annotations; TYPE-PARAMETER BOUNDS emit `relationshipType:
 *     type_parameter_bound` (+ boundFor); an ENUM CONSTANT BODY is an anonymous subclass
 *     (`anonymous_<CONSTANT>`, JLS 8.9.1) so its members stop leaking into the enum's containment.
 *   - RECEIVER TYPING on the store's EXISTING channel: `metadata.owner` + `metadata.ownerEvidence`
 *     in {field,param,local,return} on calls AND receiver-variable reads (field / parameter /
 *     local / method return / typed lambda parameter / enhanced-for / try-with-resources / caught
 *     exception). Deliberately owner-less where the file does not state the type — implicit this,
 *     static-class receivers, super, inherited fields, var, untyped lambdas, multi-catch.
 *   - `kotlin.`/`kotlinx.` are LIBRARY namespaces, not reserved platform ones: they are no longer
 *     claimed external (a project may own them; the kotlinx project does). External claims are
 *     verified in their own gate columns and never merged into resolved.
 *   - No regex in this file: the R2 register's no-regex census lists java as clean.
 * OUT OF SCOPE BY MEASUREMENT, not by omission: an annotation type element's `throws` clause
 * (JLS 9.6.1) is unparseable by the pinned wasm (one MISSING node); module `opens` has no node.
 */
function stringIncludes(str: string, val: string): boolean {
  return str.indexOf(val) !== -1
}

/**
 * Is this a PLAIN Java identifier — `[A-Za-z_$][A-Za-z0-9_$]*` — by CHAR SCAN, not a regex
 * (the R2 register: the analyzers are AST walkers and `no-regex-gate.sh` counts regex literals in
 * them; java's one literal lived at the project-scope external claim below and was found by the
 * fresh HEAD-blob regex census on 2026-10-18).
 *
 * Used by `markExternalTargets`' project-scope rule, which may only claim a BARE identifier (a dotted
 * target belongs to the arbiter's `importPath` claim, a path/URI names no symbol). The scan is the
 * exact character class the regex encoded: ASCII letters, `_` and `$` to start; those plus digits to
 * continue.
 */
function isPlainJavaIdentifier(name: string): boolean {
  if (name.length === 0) return false
  const isStart = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 36 || c === 95
  const isPart = (c: number) => isStart(c) || (c >= 48 && c <= 57)
  if (!isStart(name.charCodeAt(0))) return false
  for (let i = 1; i < name.length; i++) {
    if (!isPart(name.charCodeAt(i))) return false
  }
  return true
}

type JavaTypeBindings = ReadonlyMap<string, string | undefined>
type JavaOverrideParent = { name: string; typeArguments: readonly string[] }
type JavaOverrideTask = {
  fqn: string
  methodName: string
  signature: string
  ownerFqn: string
  methodTypeParameters?: readonly string[]
  unboundedMethodTypeParameters?: boolean
  returnType?: string
  explicit?: boolean
  line: number
}

/** Substitute declared variables in a type spelling. An unbound variable makes the comparison inconclusive. */
function substituteJavaType(type: string, bindings: JavaTypeBindings): string | undefined {
  const identifierStart = (c: string) => isPlainJavaIdentifier(c) || c.charCodeAt(0) > 127
  let result = ""
  for (let i = 0; i < type.length;) {
    const start = i++
    if (!identifierStart(type[start])) {
      result += type[start]
      continue
    }
    while (i < type.length) {
      const c = type[i]
      if (!identifierStart(c) && !(c >= "0" && c <= "9")) break
      i++
    }
    const name = type.slice(start, i)
    if (result.trimEnd().endsWith(".") || !bindings.has(name)) {
      result += name
      continue
    }
    const replacement = bindings.get(name)
    if (replacement === undefined) return undefined
    result += replacement
  }
  return result
}

/** Split on a single delimiter character by walk (no regex). */
function splitByChar(text: string, delim: string): string[] {
  const out: string[] = []
  let start = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === delim) {
      out.push(text.slice(start, i))
      start = i + 1
    }
  }
  out.push(text.slice(start))
  return out
}

/** Split into whitespace-delimited tokens by walk (no regex). */
function tokenizeWhitespace(text: string): string[] {
  const out: string[] = []
  let cur = ""
  const flush = () => {
    if (cur) {
      out.push(cur)
      cur = ""
    }
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f" || ch === "\v") {
      flush()
    } else {
      cur += ch
    }
  }
  flush()
  return out
}

/** Strip leading @Annotation prefixes (and trailing spaces) by walk. */
function stripJavaAnnotations(text: string): string {
  let out = ""
  let i = 0
  while (i < text.length) {
    const ch = text[i]
    if (ch === "@") {
      // Skip the annotation name (word chars incl $, and dots), then any
      // whitespace.
      i++
      while (i < text.length) {
        const c = text[i]
        const isWord = (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c === "_" || c === "." || c === "$"
        if (!isWord) break
        i++
      }
      // Also consume a balanced (...) argument list — @NotNull(message = "x")
      // must not leave its arguments behind as phantom type text.
      while (i < text.length && (text[i] === " " || text[i] === "\t" || text[i] === "\n" || text[i] === "\r")) i++
      if (text[i] === "(") {
        let depth = 0
        while (i < text.length) {
          if (text[i] === "(") depth++
          else if (text[i] === ")") { depth--; if (depth === 0) { i++; break } }
          i++
        }
      }
      while (i < text.length && (text[i] === " " || text[i] === "\t" || text[i] === "\n" || text[i] === "\r")) i++
      continue
    }
    out += ch
    i++
  }
  return out
}

/** Deterministic framework pick for metadata.framework: fixed priority
 *  (most-specific first), then alphabetical tiebreak. Import-order must
 *  never change the reported value. */
const JAVA_FRAMEWORK_PRIORITY = [
  "spring_data", "spring_mvc", "spring_core", "spring", "jpa", "hibernate",
  "mybatis", "quarkus", "micronaut", "jackson", "slf4j",
]

/**
 * JAVA RESERVED WORDS — the one exclusion `markExternalTargets`' project-scope rule needs.
 *
 * `markExternalTargets` may now claim a plain identifier external when a COMPLETE project index does not
 * declare it (task-172). A reserved word must never take that claim: the statement "the project declares no
 * `super`" is true and says nothing, and a marker that turns a NON-NAME into an external claim is the
 * laundering class this programme refuses. `this`/`super` reach the relationship stream as call/reference
 * leaves (`this()` constructor chaining, `super.method()` roots), so the exclusion is load-bearing rather
 * than defensive.
 *
 * The list is JLS §3.9's reserved words plus the literals (`true`/`false`/`null`); `var`, `yield`, `record`
 * and `sealed` are restricted identifiers, not reserved, but they are listed too because a bare target with
 * one of those spellings is a construct, not a name. `_` is a keyword since Java 9.
 */
/** JAVA PRIMITIVE KEYWORDS (JLS 4.2) — a cast/instanceof/class-literal over a primitive ARRAY
 *  reduces to its element type, which can be one of these; no declaration can carry such a
 *  name and no external claim may be written for a keyword. Used by the cast/instanceof/
 *  class-literal arms (round-2 review 2026-12-26). */
const JAVA_PRIMITIVE_KEYWORDS: ReadonlySet<string> = new Set([
  "boolean", "byte", "char", "short", "int", "long", "float", "double", "void",
])

const JAVA_RESERVED: ReadonlySet<string> = new Set([
  "abstract", "assert", "boolean", "break", "byte", "case", "catch", "char", "class", "const",
  "continue", "default", "do", "double", "else", "enum", "extends", "final", "finally", "float",
  "for", "goto", "if", "implements", "import", "instanceof", "int", "interface", "long", "native",
  "new", "package", "private", "protected", "public", "return", "short", "static", "strictfp",
  "super", "switch", "synchronized", "this", "throw", "throws", "transient", "try", "void",
  "volatile", "while", "true", "false", "null", "_", "var", "yield", "record", "sealed", "permits",
  "non-sealed",
])

/**
 * THE JDK `java.lang` CLOSED VOCABULARY — JAVA-REFERENCES, the name-level claim the lane can make
 * WITHOUT a project index.
 *
 * SOURCE, and it is generated rather than curated: JDK **17.0.20.1** (OpenJDK, `java -version`
 * 2026-08-18) ships its platform classes in `lib/modules`; the list below is that image's complete
 * `java/lang` package namespace, top-level class names only:
 *
 *   jimage list /usr/lib/jvm/java-17-openjdk-amd64/lib/modules
 *   (then, per emitted path, the top-level class name: perl -ne 'print "$1\n" if m{java/lang/([A-Z][^/]*)\.class}')
 *   -> 137 names (this list)
 *
 * WHAT IT CLAIMS, exactly: "this bare target is a name the JDK's own `java.lang` package defines, so
 * no declaration of the PROJECT answers it". JLS §7.3 makes `java.lang.*` implicitly imported in
 * every compilation unit — that is why the reference can be written bare — and a name in this list
 * that the project does not declare cannot be project code. The claim is carried on the edge as
 * `languageNamespace`, the arbiter's list-verified claim kind (graphql's built-in scalars and
 * python's module namespace use the same channel), and the arbiter verifies the SPELLING against
 * this carried list rather than trusting a marker.
 *
 * THE SCOPE IS HONEST, not a shortcut:
 *   - It is not "any unresolved name": only these exact spellings, only bare (no dot), only when the
 *     file does not declare it, and only when this file has NOT imported a same-named JVM type
 *     (an import of `foo.String` shadows `java.lang.String`, and claiming it would be a false
 *     statement the verifier would accept).
 *   - It does not touch `amb(decl)` or any tie-break: the claim never selects a declaration.
 *   - A project class named `String` is the one known shadowing cost, disclosed in
 *     `validation/m14/verification/JAVA-REFERENCES-STATE.md`; the list is the language's, and a
 *     project that redefines a `java.lang` name is the project's exception, not the lane's evidence.
 */
const JAVA_LANG_TYPES: ReadonlySet<string> = new Set([
"AbstractMethodError", "AbstractStringBuilder", "Appendable", "ApplicationShutdownHooks", "ArithmeticException", "ArrayIndexOutOfBoundsException", "ArrayStoreException", "AssertionError", "AssertionStatusDirectives", "AutoCloseable", "Boolean", "BootstrapMethodError", "Byte", "Character", "CharacterData", "CharacterData00", "CharacterData01", "CharacterData02", "CharacterData03", "CharacterData0E", "CharacterDataLatin1", "CharacterDataPrivateUse", "CharacterDataUndefined", "CharacterName", "CharSequence", "Class", "ClassCastException", "ClassCircularityError", "ClassFormatError", "ClassLoader", "ClassNotFoundException", "ClassValue", "Cloneable", "CloneNotSupportedException", "Comparable", "Compiler", "CompoundEnumeration", "ConditionalSpecialCasing", "Deprecated", "Double", "Enum", "EnumConstantNotPresentException", "Error", "Exception", "ExceptionInInitializerError", "FdLibm", "Float", "FunctionalInterface", "IllegalAccessError", "IllegalAccessException", "IllegalArgumentException", "IllegalCallerException", "IllegalMonitorStateException", "IllegalStateException", "IllegalThreadStateException", "IncompatibleClassChangeError", "IndexOutOfBoundsException", "InheritableThreadLocal", "InstantiationError", "InstantiationException", "Integer", "InternalError", "InterruptedException", "Iterable", "LayerInstantiationException", "LinkageError", "LiveStackFrame", "LiveStackFrameInfo", "Long", "Math", "Module", "ModuleLayer", "NamedPackage", "NegativeArraySizeException", "NoClassDefFoundError", "NoSuchFieldError", "NoSuchFieldException", "NoSuchMethodError", "NoSuchMethodException", "NullPointerException", "Number", "NumberFormatException", "Object", "OutOfMemoryError", "Override", "Package", "Process", "ProcessBuilder", "ProcessEnvironment", "ProcessHandle", "ProcessHandleImpl", "ProcessImpl", "PublicMethods", "Readable", "Record", "ReflectiveOperationException", "Runnable", "Runtime", "RuntimeException", "RuntimePermission", "SafeVarargs", "SecurityException", "SecurityManager", "Short", "Shutdown", "StackFrameInfo", "StackOverflowError", "StackStreamFactory", "StackTraceElement", "StackWalker", "StrictMath", "String", "StringBuffer", "StringBuilder", "StringCoding", "StringConcatHelper", "StringIndexOutOfBoundsException", "StringLatin1", "StringUTF16", "SuppressWarnings", "System", "Terminator", "Thread", "ThreadDeath", "ThreadGroup", "ThreadLocal", "Throwable", "TypeNotPresentException", "UnknownError", "UnsatisfiedLinkError", "UnsupportedClassVersionError", "UnsupportedOperationException", "VerifyError", "VersionProps", "VirtualMachineError", "Void", "WeakPairMap"
])
function pickJavaFramework(frameworks: string[]): string | undefined {
  for (let i = 0; i < JAVA_FRAMEWORK_PRIORITY.length; i++) {
    if (inArray(frameworks, JAVA_FRAMEWORK_PRIORITY[i])) return JAVA_FRAMEWORK_PRIORITY[i]
  }
  const sorted = [...frameworks].sort()
  return sorted[0]
}

function inArray(arr: any[], val: any): boolean {
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] === val) return true
  }
  return false
}

/**
 * JPMS module directives, read from the grammar's own field names.
 *
 * The field names are the grammar's, not this file's invention: measured against
 * `node_modules/tree-sitter-java/grammar.js` (`module_directive`, lines 777-824)
 * and re-measured on the shipped wasm by reading `childForFieldName` and
 * `childrenForFieldName` on real trees — `requires_module_directive` carries
 * `module` plus a repeated `modifiers`, `exports_module_directive` /
 * `opens_module_directive` carry `package` plus a repeated `modules`,
 * `uses_module_directive` carries `type`.
 *
 * A table rather than positional index-picking because the shapes are not
 * positional: `requires transitive com.google.common;` puts a `requires_modifier`
 * named child BEFORE the target, so "the first named child" reads the modifier
 * for one directive and the target for the next. Field names do not have that
 * failure mode.
 *
 * `unfieldedAfter` exists for exactly ONE grammar asymmetry, and it is worth
 * naming because it is invisible until a `provides` directive has two
 * implementations. The grammar reads
 *
 *     provides SERVICE with IMPL (, field('provider', IMPL))*
 *
 * — the FIRST implementation after `with` is a bare `_name` with NO field, and
 * only the ones behind a comma are fielded. So `childrenForFieldName("provider")`
 * returns every implementation EXCEPT the first, and reading providers by field
 * alone silently drops it (measured: the module-info fixture failed exactly that
 * row). The unfielded tail is therefore read as "every named child that is a
 * name node and is not the fielded one", which is still grammar-driven —
 * `identifier` / `scoped_identifier` are node types, not text.
 */
type JavaDirectiveTarget = { field: string; role: string; unfieldedAfter?: string }
const JAVA_MODULE_DIRECTIVE_FIELDS: Record<string, JavaDirectiveTarget[]> = {
  // requires [transitive|static] MODULE ;
  requires_module_directive: [{ field: "module", role: "requires_module" }],
  // exports PACKAGE [to field('modules', M) (, field('modules', M))*] ;
  exports_module_directive: [
    { field: "package", role: "module_exports_package" },
    { field: "modules", role: "module_exports_package_to", unfieldedAfter: "package" },
  ],
  // opens PACKAGE [to field('modules', M) (, field('modules', M))*] ;
  opens_module_directive: [
    { field: "package", role: "module_opens_package" },
    { field: "modules", role: "module_opens_package_to", unfieldedAfter: "package" },
  ],
  // uses TYPE ;
  uses_module_directive: [{ field: "type", role: "module_uses_provided_type" }],
  // provides field('provided', S) with I (, field('provider', I))* ;  <- first I unfielded
  provides_module_directive: [
    { field: "provided", role: "module_provides_service" },
    { field: "provider", role: "module_provides_service_with", unfieldedAfter: "provided" },
  ],
}

/** A module/package name node, by NODE TYPE. `identifier` covers the
 *  single-segment module name (`requires junit;`); `scoped_identifier` covers
 *  the dotted one. */
function isJavaNameNode(n: Node | null): n is Node {
  return !!n && (n.type === "identifier" || n.type === "scoped_identifier")
}

/**
 * EXPORTS_JAVA2: the BASE NAME of a Java type node — the name an importer can
 * write, with every type argument, wildcard and type-use annotation removed.
 *
 * WHY IT IS A NODE WALK AND NOT A STRING SLICE. A `scoped_type_identifier`
 * carries its scope as a NESTED NODE, so `Red<String>.Yellow` is
 *
 *     scoped_type_identifier
 *       generic_type "Red<String>"        <- the scope, WITH its arguments
 *       type_identifier "Yellow"          <- the name
 *
 * and `java.util.@Nullable Optional` is the same node with a `marker_annotation`
 * wedged between the scope and the name. Reading `node.text` therefore returns
 * SOURCE TEXT, not a name, and an endpoint built from it cannot join to
 * anything: the index holds a symbol called `Red.Yellow` (or `Red`, or
 * `Yellow`), never `Red<String>.Yellow`.
 *
 * MEASURED on java-lib's 3,275 files, before this function existed: 160 emitted
 * endpoints carried no character any Java declaration's name can contain, in
 * four shapes.
 *
 *   129  `references` / declared_type    Red<String>.Yellow (68),
 *                                         java.util.@Nullable Optional (29),
 *                                         Mall<?> (14), Mall<? extends X> (14),
 *                                         LinkedHashMultimap<String, Integer>
 *                                         .ValueSet (2),
 *                                         TwoTypeArgs<?, ?>.InnerType (2)
 *    10  `references` / cast_target      @Nullable V[] (8), @Nullable T (2)
 *     6  `extends`                       AbstractMultiset<E>.EntrySet (6)
 *    15  `references` / method_reference_receiver — a SEPARATE defect at its own
 *        site: the receiver of a method reference can be an EXPRESSION
 *        (`MultimapBuilder.linkedHashKeys().arrayListValues()`), and for an
 *        expression there is no name to publish.
 *
 * The first three shapes are one root cause and one fix, which is why they are
 * one function: `declared_type` (collectJavaTypeNames), `cast_target` /
 * `instanceof_check` / `class_literal` / `record_pattern`, and `extends` /
 * `implements` each went through text at some point.
 *
 * NO REGEX and no slice: the walk is over node types. A slice would have to find
 * the `<`, and `java.util.@Nullable Optional` carries its junk on the OTHER side
 * of the name from `Red<String>.Yellow` — one rule cannot strip both, and a rule
 * that tried would also truncate a legal name.
 *
 * Returns "" when no bare name is derivable. "" means ABSENCE, never a
 * placeholder: an emitter that cannot name something publishes no edge (R7).
 */
function javaTypeBaseName(node: Node | null | undefined): string {
  if (!node) return ""
  const t = node.type
  if (t === "type_identifier" || t === "identifier") return node.text
  // A PRIMITIVE type is a NAME, not source text: `(byte) b`, `o instanceof
  // int`, `void.class` all name a type, and the grammar gives each its own leaf
  // node rather than a `type_identifier`. Leaving these out cost 3,422 real
  // `cast_target` rows and 14 `instanceof_check` rows on java-lib — measured by
  // the before/after edge diff, not guessed. The node types are the grammar's:
  // `integral_type` (byte/short/int/long/char), `floating_point_type`
  // (float/double), `boolean_type`, `void_type`.
  if (t === "integral_type" || t === "floating_point_type" || t === "boolean_type" || t === "void_type") return node.text
  if (t === "generic_type") {
    // The base is its first NAME child; `type_arguments` is a SIBLING and is
    // deliberately not descended into, because a generic ARGUMENT is a separate
    // reference with its own site (`List<Object>` references Object too).
    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (!c) continue
      if (c.type === "type_identifier" || c.type === "scoped_type_identifier" || c.type === "generic_type") {
        const b = javaTypeBaseName(c)
        if (b) return b
      }
    }
    return ""
  }
  if (t === "scoped_type_identifier") {
    const parts: string[] = []
    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (!c) continue
      // A type-use annotation (`@Nullable`) annotates a TYPE; it is not part of
      // the type's name (JLS 9.7.4). Dropped here rather than appended.
      if (c.type === "annotation" || c.type === "marker_annotation") continue
      const b = javaTypeBaseName(c)
      if (b) parts.push(b)
    }
    return parts.join(".")
  }
  if (t === "annotated_type") {
    // `@Nullable V[]` — descend past the annotation to the annotated type.
    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (!c) continue
      if (c.type === "annotation" || c.type === "marker_annotation") continue
      const b = javaTypeBaseName(c)
      if (b) return b
    }
    return ""
  }
  if (t === "array_type") {
    // `V[]` names V; the brackets are a shape, not a name.
    return javaTypeBaseName(node.childForFieldName("element"))
  }
  if (t === "field_access") {
    // `ImmutableList.Builder::add` — a QUALIFIED NAME receiver. The grammar
    // spells it `field_access`, not `scoped_type_identifier`, because from the
    // parser's point of view `A.B` is a field read until something says
    // otherwise. So the chain is walked link by link and REFUSED if any link is
    // not an identifier: `foo().bar` is also a `field_access`, and its text
    // (`foo().bar`) is not a name. A `this` / `super` link is refused too —
    // `this.foo::m` names the enclosing instance, not a type, and the existing
    // keyword-receiver check only fires when the WHOLE name is the keyword.
    const links: string[] = []
    let cur: Node | null = node
    let guard = 0
    // `done` and not `cur === null` for success: the walk ENDS by setting cur to
    // null when it reaches the head identifier, so a null cursor means the whole
    // chain was walked and every link was a name. The first version tested
    // `!cur` for failure and therefore rejected every chain, which silently
    // dropped 68 VALID rows (`ImmutableList.Builder::add`) along with the 15
    // invalid ones the change was for — measured by the before/after edge diff.
    let done = false
    while (cur && guard++ < 64) {
      if (cur.type === "field_access") {
        const f = cur.childForFieldName("field")
        const o = cur.childForFieldName("object")
        if (!f || f.type !== "identifier") return ""
        links.unshift(f.text)
        cur = o
        continue
      }
      if (cur.type === "identifier" || cur.type === "type_identifier" || cur.type === "scoped_identifier") {
        links.unshift(cur.text)
        done = true
        break
      }
      return "" // this / super / a call / a literal / an index — no name
    }
    if (!done) return ""
    return links.join(".")
  }
  return ""
}

// Real Java Intelligence Engine
// AST analysis for Java language — single-pass O(N) iterative state machine.
//
// M14 HONESTY-CONTRACT §1 bans "perfect" in an M14 artifact, and this comment
// carried it. The word was also unfalsifiable: O(N) is a claim about the walk's
// cost, not about the analyzer's output, and the complexity envelope with its
// measured symbols/s and relationships/s is the artifact that carries a number.
// The same word was in `analysisVersion` below; both were removed together.

import type { Node } from "web-tree-sitter"
import { ASTEngine } from "./engine"
import { findDeclaringParent, localEdgeLabel, localEdgeName } from "./override-context"
import type { ProjectIndex } from "./project-index"
import { jdkPackageDeclares } from "./java-jdk-types"

// ── RECEIVER TYPING (owner contract 2026-10-18, additive) ───────────────────────────────────────
//
// Java is statically typed: a call's receiver has a DECLARED type written in the
// file (field / formal parameter / local variable / a method's return type), and
// the calls edge currently drops it — `data.find()` publishes the leaf `find` and
// nothing else, so a consumer cannot tell which type's `find` was called. The
// contract is ADDITIVE metadata only: `metadata.owner` = the declared type's
// name as written, `metadata.ownerEvidence` ∈ {field, param, local, return} =
// WHICH declaration stated it. No target spelling changes (JD20's bare-leaf
// contract and the differential oracle both stay), so this cannot move a
// resolution or an ambiguity count; it only records what the syntax already says.
//
// WHAT IS DELIBERATELY NOT CLAIMED, each because the evidence is not in the file:
//   * an implicit `this.method()` receiver — the enclosing type is already the
//     edge's source, so owner would be a second spelling of the same fact;
//   * a CLASS-qualified static call `Foo.bar()` — the receiver names its owner in
//     the call expression, so the leaf target lost nothing;
//   * `super.method()`, chained access through an untyped receiver (`a.b.c()`),
//     `var` declarations (JLS 14.4 inference is invisible here), primitives, and
//     any name that resolves to a FIELD OF AN INHERITED type — the file cannot
//     state their type, and "probably" is what this metadata must not say.
type JavaTypeEvidence = "field" | "param" | "local" | "return" | "initializer" | "this" | "super" | "enum" | "new" | "cast" | "element"

/** One name a declaration binds to a written type, with the scope that binds it.
 *  `declStart` is where the declaration is written (a local must precede its use,
 *  JLS 6.3); `scopeStart`/`scopeEnd` are the range in which the binding is legal
 *  (the enclosing block for a local, the whole type/body otherwise). */
type JavaDeclaredMember = { type: string; evidence: JavaTypeEvidence; declStart: number; scopeStart: number; scopeEnd: number; /** the declaration's written form was an ARRAY type — `type` is its ELEMENT type (JLS 10.1), used by the element-receiver class and refused for ordinary receiver uses (an array is not a class owner) */ isArray?: boolean }

/** A lexical scope's name→declared-type table. `type` scopes carry FIELDS, `method`
 *  scopes carry parameters and locals.
 *
 *  THE THREE OPTIONAL TYPE-SCOPE FACTS serve the depth campaign's new receiver-IDENTITY
 *  classes (2026-10-19): they let the resolver answer "which TYPE is this receiver"
 *  for `this`/`super`/class-qualified/`var` receivers — and they GUARD the emitted
 *  owner so the store never withdraws a name binding for an owner chain that cannot
 *  contain the target (see javaOwnerResolvable) — the channel-exact guard. */
type JavaTypeScope = {
  start: number
  end: number
  members: Map<string, JavaDeclaredMember>
  /** JAVA-R-A-011 (review 2026-12-26): every declaration of a name in this scope, in
   *  source order. Two same-named locals in sibling blocks overwrote each other in
   *  `members` (single slot), so a use in the first block failed `declStart < pos` and
   *  lost its owner. The resolver scans this list and applies the range test to each. */
  memberList?: Array<JavaDeclaredMember & { name: string }>
  /** JAVA-R2-C-001 (round-2 review, 2026-12-27): names this method/lambda scope BINDS whose
   *  type the file does not state — an untyped lambda parameter (JLS 15.27.1) and a `var`
   *  whose initializer has no inferable type (JLS 14.4). They still SHADOW an enclosing
   *  field of the same name (JLS 6.4.1); without this set the field's type was attached to
   *  the lambda/local receiver, a WRONG owner (the store withdraws the name binding and
   *  binds the field's class member). name -> declaration start index. */
  shadowedNames?: Map<string, number>
  /** The type's own declared name. Absent for an anonymous class body — an anonymous
   *  class is not a project declaration, so it can never be a resolvable owner. */
  name?: string
  /** The type's DIRECT base names as written (superclass, then the interface list,
   *  JLS 8.1.4/8.1.5/9.1.3). Read only for the `super` receiver class. */
  parents?: string[]
  /** Every MEMBER NAME this type declares (methods, constructors, fields, enum
   *  constants, nested types). The new owner classes are attached only when the target
   *  can be a member of the owner chain; without this the channel would withdraw the
   *  name binding and then decline, trading a resolution for nothing. */
  memberNames?: Set<string>
  /** The METHOD-kind subset of `memberNames` (methods, constructors, annotation
   *  elements). The owner channel filters candidate members by the ROW's relationship
   *  kind (calls accepts function/method/constructor, uses accepts any member), so the
   *  guard must apply the same filter: a `calls` row whose name the owner carries only
   *  as a FIELD is a guaranteed `noMember` decline. */
  methodNames?: Set<string>
}

/** The per-file index the receiver resolver reads. Built once per file in a
 *  pre-pass, because a call site is visited before the declarations later in the
 *  file are seen by the main walk (`x.foo()` above `void foo()` is the normal
 *  shape, not the exception). */
type JavaReceiverTypeIndex = {
  methodScopes: JavaTypeScope[]
  typeScopes: JavaTypeScope[]
  /** names of types DECLARED in this file — an identifier matching one of these in
   *  receiver position is a type (static call), not a variable */
  typeNames: Set<string>
  /** Declared type name -> the DECLARATION NODE's kind (class/interface/enum/record/
   *  annotation), needed by the enum-constant receiver class: only an enum constant's
   *  static type is its enum (JLS 8.9.1), a class's static field's type is not the class. */
  typeKindsByName: Map<string, string>
  /** local names bound by a single-type import — same purpose, and the reason a
   *  static call to an imported class is never mistaken for a variable read */
  importSingleTypes: Set<string>
  /** import LEAF -> the module path AS WRITTEN (`List` -> `java.util.List`). Used by the
   *  `importedFrom` metadata seam: joining it to a type-shaped target yields the target's
   *  qualified name, which is what a cross-file resolver needs to bind it. */
  importSinglePaths: Map<string, string>
  /** method name -> the set of declared return type names in THIS file. A name with
   *  more than one distinct return type is an overload set and is refused. */
  methodReturns: Map<string, Set<string>>
  /** JAVA-W3-C-002 (wave-3 review, 2026-12-28): declaring type name -> method name -> the
   *  declared return types in THIS file. The type-scoped answer for a CHAINED receiver
   *  (`x.m().n()`): when the type of `x` is stated, the return type of `m` is the one its
   *  DECLARING type writes, not the file-global `methodReturns` set (which refused every
   *  chain whose method name recurs across classes and could only pick a wrong type when
   *  the names differed in return). Same "one distinct return type" rule per type. */
  typeMethodReturns: Map<string, Map<string, Set<string>>>
  /** Declared type name -> its TYPE scope. The receiver-identity classes use it for the
   *  in-file member/ancestor checks (an inner class's OWN members answer before the
   *  project index is consulted). */
  typeScopesByName: Map<string, JavaTypeScope>
  /** Member names brought into scope by `import static …;` — an unqualified call whose
   *  name is here is NOT an implicit-this member (JLS 7.5.3/7.5.4), so the `this` owner
   *  must not be attached: the enclosing type is then the wrong owner. */
  staticImportLeaves: Set<string>
  /** True when the file has any static-on-demand import: an unqualified call may then
   *  come from a type the file never names, so implicit-this is refused outright. */
  hasStaticOnDemand: boolean
  /** STATIC single-member import LEAF -> the container path AS WRITTEN (`sort` ->
   *  `java.util.Collections`). The analyzer half of the D7 `staticImport` CLAIM proposal:
   *  an unqualified call/read whose leaf is here was brought into scope by that import. */
  staticImportPaths: Map<string, string>
  /** JAVA-W6-D-001: the PACKAGES this file type-imports on demand (`import java.util.*;` ->
   *  `java.util`). JLS 7.5.2: such an import brings every accessible top-level type of the
   *  package into scope — the evidence a `wildcardOwner` claim is verified against. */
  wildcardPackages: string[]
}

/**
 * LIBRARY-NAMESPACE CITATIONS — the analyzer's copy of the shared vocabulary
 * `java-platform-libraries` (`script/m14/citations.ts`), and the rule that makes it safe:
 * THE DECLARED LIST MUST BE A SUBSET OF THE REGISTRY. The arbiter's `namespace` claim
 * (`metadata.languageNamespace`) verifies a target whose LEADING SEGMENTS match a declared
 * root, counts it in `extOK` with `verifiedBy: "namespace"` and NEVER in `resolved`, and
 * REFUTES a root that is not declared — so inventing a root here would be a false claim the
 * gate must catch. These roots are library/platform namespaces the corpus population cannot
 * own: `jakarta` (Jakarta EE), `androidx` (AndroidX), `org.yaml` (SnakeYAML),
 * `dotty.tools` (Scala 3 compiler). Registry id: java-platform-libraries.
 */
const JAVA_LIBRARY_NAMESPACE_CITATIONS: readonly string[] = ["jakarta", "androidx", "dotty.tools", "org.yaml"]

/**
 * EXTERNAL STATIC-IMPORT CONTAINERS — the roots a `staticImport` / imported-binding claim may
 * cite. An import from one of these roots names a library/platform member, so the bound name is
 * NOT a project declaration; a static import from any other root may name the project's own class
 * and must resolve internally instead of being claimed. Both lists are Lead-owned vocabulary
 * (JLS §6.1 reserved roots; `script/m14/citations.ts` `java-platform-libraries`).
 */
const JAVA_EXTERNAL_STATIC_IMPORT_ROOTS: readonly string[] = ["java.", "javax.", "jdk.", "sun.", "com.sun."]

// Reuse immutable lookup tables across files and call sites; the old per-call
// allocations were unnecessary on large Java source populations.
const JAVA_BUILTIN_CALLS: ReadonlySet<string> = new Set([
      "System.out.println", "System.out.print", "System.out.printf",
      "System.err.println", "System.err.print",
      "System.exit", "System.gc", "System.currentTimeMillis",
      "System.nanoTime", "System.getProperty", "System.getenv",
      "System.identityHashCode", "System.arraycopy",
      "toString", "hashCode", "equals", "getClass", "notify", "notifyAll", "wait",
      "clone", "finalize",
    ])
const JAVA_BUILTIN_ROOTS: ReadonlySet<string> = new Set([
      // java.lang
      "System", "String", "Integer", "Long", "Double", "Float", "Boolean",
      "Byte", "Short", "Character", "Math", "StrictMath", "Object", "Class",
      "Thread", "Runnable", "Runtime", "Process", "ProcessBuilder",
      "Throwable", "Error", "Exception", "StackTraceElement",
      "Enum", "Void", "Compiler", "Package",
      // java.util
      "ArrayList", "LinkedList", "HashMap", "HashSet", "TreeMap", "TreeSet",
      "LinkedHashMap", "LinkedHashSet", "WeakHashMap", "IdentityHashMap",
      "Collections", "Arrays", "Objects", "Optional", "OptionalInt",
      "OptionalLong", "OptionalDouble", "Stream", "Collectors", "Comparator",
      "Iterator", "ListIterator", "Spliterator", "Random", "UUID",
      "Date", "Calendar", "TimeZone", "Locale", "Currency",
      "Base64", "Scanner", "Formatter", "StringJoiner",
      "AbstractList", "AbstractMap", "AbstractSet", "AbstractCollection",
      "EnumMap", "EnumSet", "Queue", "Deque", "Stack", "Vector",
      "Hashtable", "Properties", "BitSet", "Dictionary",
      "List", "Map", "Set", "Collection", "Iterable",
      // java.io / java.nio
      "File", "Files", "Path", "Paths", "InputStream", "OutputStream",
      "Reader", "Writer", "BufferedReader", "BufferedWriter",
      "FileInputStream", "FileOutputStream", "FileReader", "FileWriter",
      "ByteArrayInputStream", "ByteArrayOutputStream",
      "StringReader", "StringWriter", "PrintWriter", "PrintStream",
      "IOException", "FileNotFoundException", "EOFException",
      // java.net / java.sql / javax
      "URL", "URI", "HttpURLConnection", "URLEncoder", "URLDecoder",
      "Connection", "DriverManager", "ResultSet", "Statement",
      "PreparedStatement", "SQLException", "DataSource",
      "javax",
      // kotlin stdlib
      "kotlin", "Unit", "Nothing", "Any", "Int", "String",
      // Common JDK prefixes
      "java", "jdk", "sun",
      // Logger frameworks (always stdlib when called by these names)
      "Logger", "LoggerFactory", "LogManager", "Level", "LogRecord",
      "Marker", "MDC", "NDC",
      // Common annotations (never architectural)
      "Override", "Deprecated", "SuppressWarnings", "SafeVarargs",
      "FunctionalInterface", "Nullable", "NotNull", "NonNls",
      "Test", "Before", "After", "BeforeClass", "AfterClass", "Ignore",
      "RunWith", "Suite", "Parameterized",
      // org.slf4j / logging
      "slf4j", "log4j", "logback",
    ])


export class RealJavaAnalyzer implements ASTEngine.LanguageAnalyzer {
  analyze(
    rootNode: Node,
    content: string,
    filePath: string,
    context?: ASTEngine.AnalyzeContext,
  ): Omit<ASTEngine.ParseResult, "language" | "metadata"> & { metadata: Partial<ASTEngine.FileMetadata> } {
    const symbols: ASTEngine.UniversalSymbol[] = []
    const relationships: ASTEngine.UniversalRelationship[] = []
    const imports: ASTEngine.ImportInfo[] = []
    const exports: ASTEngine.ExportInfo[] = []
    const errors: ASTEngine.ParseError[] = []

    const frameworks: Record<string, boolean> = {}
    const patterns: Record<string, boolean> = {}
    let currentPackage = ""
    // EXPORTS_JAVA2: the JPMS module this file declares, read from
    // `module_declaration`'s `name` field. Empty for every file that is not a
    // module-info.java; carried on FileMetadata so a consumer can tell "no
    // module" from "a module nobody read".
    let moduleName = ""
    let cyclomaticComplexity = 0

    // O(1) Quick Lookups
    const symbolMap = new Map<string, ASTEngine.UniversalSymbol>()
    const classHierarchy = new Map<string, string[]>()
    const overrideParents = new Map<string, JavaOverrideParent[]>()
    const overrideTasks: JavaOverrideTask[] = []
    // Index overloads by declaring type so their substituted signatures can be compared.
    const methodsByOwner: Map<string, Map<string, ASTEngine.UniversalSymbol[]>> = new Map()

    interface Scope {
      node: Node
      name: string
      kind: ASTEngine.SymbolKind
      fqn: string
      symbolRef?: ASTEngine.UniversalSymbol
      visibility: "public" | "private" | "protected" | undefined
      isAbstract: boolean
      isInterface: boolean
      isRecord: boolean
      annotations: string[]
      fields: ASTEngine.UniversalSymbol[]
      parents: string[]
    }

    const scopeStack: Scope[] = []

    interface StackItem {
      node: Node
      parentContext?: Scope
      isExit?: boolean
    }

    const stack: StackItem[] = [{ node: rootNode }]

    // RECEIVER TYPING (see the JavaReceiverTypeIndex contract above the class): one
    // pre-pass over the same tree the walk is about to visit, because a call site
    // is seen before the declarations that FOLLOW it in the file. The index is read
    // only to ADD metadata to a calls edge; it never selects a target, so it cannot
    // move a resolution count.
    const receiverTypes = this.collectJavaReceiverTypeIndex(rootNode)

    while (stack.length > 0) {
      const item = stack.pop()!
      const { node, parentContext, isExit } = item

      if (isExit) {
        if (parentContext) {
          this.processPhantomSymbols(parentContext, symbols, symbolMap, receiverTypes)
          if (scopeStack.length > 0 && scopeStack[scopeStack.length - 1] === parentContext) {
            scopeStack.pop()
          }
        }
        continue
      }

      if (node.isMissing || node.hasError) {
        if (node.type === "ERROR" || node.type === "MISSING") {
          errors.push({
            message: `Syntax ${node.type} detected.`,
            range: this.nodeToRange(node),
            severity: "warning",
          })
        }
      }

      let newContext = parentContext
      const type = node.type
      let pushedScope = false

      if (
        type === "if_statement" ||
        type === "for_statement" ||
        type === "enhanced_for_statement" ||
        type === "while_statement" ||
        type === "do_statement" ||
        type === "catch_clause" ||
        type === "switch_block_statement_group" ||
        type === "switch_rule" ||
        type === "ternary_expression"
      ) {
        cyclomaticComplexity++
      } else if (type === "binary_expression") {
        const op = node.childForFieldName("operator")?.text
        if (op === "&&" || op === "||") cyclomaticComplexity++
      }

      if (type === "package_declaration") {
        const pkgName = this.childText(node, "scoped_identifier") || this.childText(node, "identifier")
        if (pkgName) currentPackage = pkgName
      } else if (type === "module_declaration") {
        // EXPORTS_JAVA2 (M14 ontology, 2026-10-05): JPMS module declarations.
        //
        // BEFORE: a module-info.java emitted **0 symbols, 0 relationships, 0
        // imports and 0 exports**. Measured on java-lib: all 3 module-info.java
        // files behaved that way, and spec decision G5 had ruled the file out of
        // scope on prose ("rare, low-value"). Instrument A over the grammar's 222
        // node types finds `exports_module_directive` PRESENT 24x across those 3
        // files, `requires_module_directive` 12x in 2, `module_declaration` 3x in
        // 3 — so the absence was a gap, not a fact about the language, and the
        // ontology gate's own rule ("a ruled type whose construct probe finds a
        // non-zero count is FALSIFIED") is what settles it.
        //
        // ONE IMPLEMENTATION, ONE WALK OF THE MODULE BODY. Two of them landed on
        // this branch during the JPMS wave — this in-visitor walk of
        // JAVA_MODULE_DIRECTIVE_FIELDS and a second `module_declaration` arm lower
        // in the same if/else chain that called `emitJavaModuleDeclaration`. The
        // second was UNREACHABLE (the earlier `else if` already matched the node),
        // so the module symbol, the exported-package Namespace symbols, the
        // `exports` edges and the whole `imports[]` channel for `requires` were
        // dead code: a module-info.java still emitted 0 symbols, 0 exports[] and 0
        // imports, and only the `references` rows below existed, because they were
        // the half the live arm produced. The `references`-only label decision that
        // comment justified is superseded by the fixture set: three INCOMING_JAVA
        // fixtures (java/module-info, java/jpms-module-exports,
        // java/module-exports-jpms) pin BOTH labels per directive, which is the
        // family rule this lane already states for `import` declarations ("Both
        // labels are kept … `imports` is the DEPENDENCY, `references` is the
        // MENTION" — see the import site below), and java/module-info-directives' own
        // forbid of an `exports` row for a package is re-pinned with the reason
        // recorded in that file.
        moduleName = node.childForFieldName("name")?.text ?? ""
        this.emitJavaModuleDeclaration(node, symbols, relationships, imports)
      } else if (type === "import_declaration") {
        // EXPORTS_JAVA2: `static` and `*` are read as NODE TYPES, not searched
        // for in the declaration's text.
        //
        // The previous form was `node.text.indexOf("static ") !== -1` and
        // `node.text.indexOf(".*") !== -1`. Both are text searches over a node
        // that the grammar has already parsed, and the grammar hands both over
        // as distinct children — measured on the pinned wasm by dumping the tree:
        //
        //   import_declaration            <- "static" is an unnamed child
        //     import     "import"          and "*" is an `asterisk` named child,
        //     static     "static"          neither of which can occur inside a
        //     scoped_identifier           scoped_identifier.
        //
        // So the tree answers both questions exactly and the text search is a
        // second, weaker way of asking the same thing — the shape of defect the
        // workstream's instrument-A rule exists to prevent, where a probe
        // matches inside a string literal or a comment.
        let isStatic = false
        let isAsterisk = false
        for (let k = 0; k < node.childCount; k++) {
          const kid = node.child(k)
          if (!kid) continue
          if (kid.type === "static") isStatic = true
          else if (kid.type === "asterisk") isAsterisk = true
        }

        let moduleName = this.childText(node, "scoped_identifier") || this.childText(node, "identifier")
        if (moduleName) {
          imports.push({
            module: moduleName,
            items: [],
            isDefault: false,
            range: this.nodeToRange(node),
            isNamespace: isAsterisk,
            metadata: { isWildcard: isAsterisk, isStatic }
          })
          this.detectFrameworksFromImport(moduleName, frameworks)
          // DependsOn for imports. The source is resolved to the file's primary
          // type at the end of analysis (imports precede the type declaration,
          // so the type name is not known yet at this point).
          //
          // BOTH LABELS, and this is the family rule rather than a local choice.
          // Erlang's analyzer states it for its own `-import`: "Both labels stay:
          // `imports` is the dependency, `references` is the mention" — and it
          // gives the reason, which is a CONSUMER: the module-dependency pass reads
          // `brain_import` rows (`dependencies.ts:27-28`, where
          // `resolved_symbol_id` is routinely null and only the specifier and the
          // `is_external` flag matter). Go (#910/#799) and python moved to the
          // `imports` kind for the same reason: an import names a MODULE, not a
          // symbol, and the family's label for a dependency is `imports`. With only
          // `references`, every java import path landed in the references target
          // surface — and an import path is a dotted name whose segments
          // (`com.google.common.collect.testing.google`) no declaration in the
          // importing file can contain, so the references surface could never be
          // clean.
          //
          // Measured on the lane's corpus before this change: `imports` 0 edges on
          // 3,275 files while 38,923 `import_declaration` nodes were read. The
          // node was always read; the edge kind was never used.
          relationships.push({
            source: currentPackage || "root",
            target: moduleName,
            type: ASTEngine.RelationshipType.Imports,
            confidence: 1.0,
            // M59 (#825): the line the imported module is NAMED on. 1.0 and not
            // 0.9: `import_declaration` names the module in the grammar's own
            // `scoped_identifier`, so this is the dependency the module pass reads,
            // not a name matched from text. The `references` mention beside it keeps
            // 0.9, which is the tier the family uses for a name-resolved mention.
            //
            // THE TARGET STAYS THE MODULE PATH, and the re-spelling tried here is
            // MEASURED AND REJECTED rather than forgotten. `d5385c960` restated local
            // imports to their leaf (+ `module` metadata) and measured "0 false locals" —
            // a true statement about LOCALITY that is not this gate's question. Re-measured
            // at cap 400 with `--index`: the gate indexes 4,020 qualifiedName aliases, so
            // `com.example.core.Foo` ALREADY resolves to the declaration's qualified name,
            // and the re-spelling moved `imports` resolved 104 → 64 with amb(decl) 0 → 40
            // (unresolved unchanged at 263). A leaf whose FQN was unique can collide by
            // name; the FQN cannot. The declaration is reached; the re-spelling lost it.
            ...this.lineField(this.findChildByType(node, "scoped_identifier") || this.findChildByType(node, "identifier"), node),
            metadata: { relationshipType: "import_declaration", isJavaImport: true, isWildcard: isAsterisk, isStatic, isModuleDependency: true },
          })
          relationships.push({
            source: currentPackage || "root",
            target: moduleName,
            type: ASTEngine.RelationshipType.References,
            confidence: 0.9,
            // M59 (#825): the line the imported module is NAMED on.
            ...this.lineField(this.findChildByType(node, "scoped_identifier") || this.findChildByType(node, "identifier"), node),
            metadata: { relationshipType: "import_declaration_mention", isJavaImport: true, isWildcard: isAsterisk, isStatic },
          })
          // EXPORTS_JAVA2 — the `imports` DEPENDENCY edge, and why the source is
          // the PACKAGE rather than the file's primary type.
          //
          // The consumer that reads this kind is `bb_graph`'s `dependencies`
          // section, and its SQL is exact (src/lsp/graph_request.ts:291-297):
          //
          //   WHERE relationship_type = 'imports'
          //     AND source_symbol_id IS NULL AND target_symbol_id IS NULL
          //     AND source_external = ?      <- the root node's FILE PATH
          //
          // and `classifyFileLevel` (src/lsp/graph_usages.ts:103-107) throws on
          // any relationship_type outside {imports, exports}, so there is no
          // second path. Measured before this edge existed, on 30 java-lib files
          // carrying 360 imports: 30 files, 0 rows. The imports were in
          // `imports[]` and in the brain_import TABLE the whole time; the
          // relationship channel held zero, so the one surface whose whole job is
          // to answer "what does this file import" had nothing to show.
          //
          // `fileLevel: true` is the flag that produces the required storage
          // shape: parallel-indexer.ts:3481-3487 writes `source_external` = the
          // file's repo-relative path and leaves `source_symbol_id` NULL exactly
          // when the source resolves to no symbol in this file. c, php, nim and
          // powershell set it; java had no fileLevel concept, which is precisely
          // why no java row could ever match. The SOURCE below is the package,
          // which is a name no declaration in this file carries — so the
          // non-resolution is the intended path, not a fallback.
          //
          // Both labels are kept, and that is the family rule rather than a local
          // preference: `imports` is the DEPENDENCY (a module the file needs) and
          // `references` is the MENTION (the dotted path, which is what the
          // reference-resolution surface joins against). Erlang states the same
          // pairing for its `-import`. Dropping either loses a question.
          //
          // 1.0, not 0.9: the import declaration NAMES its module in the grammar,
          // so the dependency is written in the source rather than inferred from
          // a use site.
          relationships.push({
            source: currentPackage || "root",
            target: moduleName,
            type: ASTEngine.RelationshipType.Imports,
            confidence: 1.0,
            ...this.lineField(this.findChildByType(node, "scoped_identifier") || this.findChildByType(node, "identifier"), node),
            metadata: {
              relationshipType: isStatic ? "static_member_import" : isAsterisk ? "type_on_demand_import" : "single_type_import",
              isJavaImport: true,
              isWildcard: isAsterisk,
              isStatic,
              fileLevel: true,
            },
          })
        }
      }

      else if (
        type === "class_declaration" ||
        type === "record_declaration" ||
        type === "interface_declaration" ||
        type === "enum_declaration" ||
        type === "annotation_type_declaration"
      ) {
        const name = this.childText(node, "identifier")
        if (name) {
          const kind = this.mapTypeToSymbolKind(type)
          const modifiers = this.getJavaModifiers(node)
          const annotations = this.getJavaAnnotations(node)
          const visibility = this.getJavaVisibility(modifiers)
          const fqn = this.buildFqn(currentPackage, scopeStack, name)

          const inheritance = this.extractJavaInheritance(node)
          const parents: string[] = []
          // EXPORTS_JAVA2: never record an empty parent name. A parent of ""
          // would reach both `classHierarchy` (the override BFS) and an
          // `extends`/`implements` endpoint, and "" is a symbol no file contains.
          if (inheritance.extendsClass && inheritance.extendsClass.name) parents.push(inheritance.extendsClass.name)
          for (let i = 0; i < inheritance.extendsInterfaces.length; i++) {
            if (inheritance.extendsInterfaces[i].name) parents.push(inheritance.extendsInterfaces[i].name)
          }
          for (let i = 0; i < inheritance.implementsInterfaces.length; i++) {
            if (inheritance.implementsInterfaces[i].name) parents.push(inheritance.implementsInterfaces[i].name)
          }
          classHierarchy.set(fqn, parents)
          overrideParents.set(fqn, [
            ...(inheritance.extendsClass ? [inheritance.extendsClass] : []),
            ...inheritance.extendsInterfaces,
            ...inheritance.implementsInterfaces,
          ])

          // ONTOLOGY (M60 java, 2026-10-02): the `exports` LABEL for an ordinary
          // type. JLS 7.6 — a type in a NAMED package is exported iff it is
          // public, and JLS 7.5.1/7.5.2 make every other case a compile error, so
          // "this package publishes this type" is exactly what an import resolves
          // against. The analyzer already computed this set — it is the M49 JAD3
          // `exports` list, the one whose rationale says "exports are importable
          // units — top-level types … ONLY" — and stored it as `ExportInfo` with
          // NO relationship behind it. Measured on the pinned corpus before this
          // change: 3,334 `ExportInfo` rows and 8 `exports` edges, all 8 from the
          // Spring-MVC route site and all 8 with a METHOD as their source. So the
          // type-export population was stored and compared against nothing.
          //
          // Two conditions are load-bearing and both are language rules, not
          // conveniences:
          //   `visibility === "public"` — JLS 7.6. A package-private top-level type
          //     is not exportable; measured 737 such types on the pinned corpus
          //     that a visibility-blind implementation would have fabricated.
          //   `!parentContext` — top-level only. A nested type's container is its
          //     owner, and JAD3 already ruled membership to `contains`.
          //   `currentPackage` non-empty — a type in the DEFAULT package cannot be
          //     imported by name at all (JLS 7.4.2), so publishing it would claim
          //     a reachability the language denies.
          // THE EXPORT EDGE IS EMITTED ONCE, in the export post-pass below — this
          // site is folded into it (M60 java fold).
          //
          // Both sites were live, so every public top-level type carried TWO
          // `exports` rows with the SAME key (`package -> simpleName`): one here
          // labeled `exported_type` at 1.0, one there labeled
          // `java_exportable_unit` with `exportForm`. Two rows for one publication
          // is the duplicate-channel defect the family has been folding out
          // (`expectRelationshipCount` exists to catch it), and the surviving
          // channel is the post-pass for three measured reasons:
          //   1. it is the one this lane's oracle measures
          //      (script/m14/lanes/java-imports-exports-oracle.ts: `meta` is
          //      `java_exportable_unit|<reasonCode>`), and the java-verify evidence
          //      records that surface by that label (`exports/java_exportable_unit:
          //      3283 -> 3297`);
          //   2. it is the one that records the PACKAGE-PRIVATE tier the two
          //      EXPORTS_JAVA2 fixtures pin (java/exports-public-top-level-types
          //      requires the 0.6 row for `internal` with its reasonCode) — this
          //      site was public-only, so retiring the other one instead would have
          //      made java's 718 package-private top-level types vanish from the
          //      export surface rather than being published at a discounted tier;
          //   3. its metadata is the richer set. `kind` + `dottedName` +
          //      `isJavaExport` (this site's keys, the ones the imported
          //      java/exported-types pins) are carried there now, so nothing this
          //      site published is lost with it.

          // Sealed hierarchy: sealed class → permitted subtype. Direction is
          // parent→child (opposite of inheritance edges) and the subtypes are
          // deliberately NOT added to classHierarchy.parents.
          for (let k = 0; k < inheritance.permitsSubtypes.length; k++) {
            if (!inheritance.permitsSubtypes[k].name) continue
            relationships.push({
              source: name,
              target: inheritance.permitsSubtypes[k].name,
              type: ASTEngine.RelationshipType.References,
              confidence: 1.0,
              // M59 (#825): the subtype is named in the `permits` clause.
              line_number: inheritance.permitsSubtypes[k].line,
              metadata: { relationshipType: "permits" },
            })
          }

          if (inheritance.extendsClass && inheritance.extendsClass.name) {
            relationships.push({
              source: name,
              target: this.javaDisambiguateTypeTarget(inheritance.extendsClass.name, currentPackage, receiverTypes, context?.projectIndex),
              type: ASTEngine.RelationshipType.Inheritance,
              confidence: 1.0,
              // M59 (#825): the parent's OWN line — a long `extends A\n implements B`
              // list puts each parent on its own line, and the clause's start line
              // named only the first of them.
              line_number: inheritance.extendsClass.line,
              metadata: { relationshipType: type === "interface_declaration" ? "extends_interface" : "extends" },
            })
          }
          // JLS 9.1.3: every interface in an interface's extends clause is inheritance
          for (let k = 0; k < inheritance.extendsInterfaces.length; k++) { const iface = inheritance.extendsInterfaces[k]
            if (!iface.name) continue
            relationships.push({
              source: name,
              target: this.javaDisambiguateTypeTarget(iface.name, currentPackage, receiverTypes, context?.projectIndex),
              type: ASTEngine.RelationshipType.Inheritance,
              confidence: 1.0,
              line_number: iface.line,
              metadata: { relationshipType: "extends_interface" },
            })
          }
          for (let k = 0; k < inheritance.implementsInterfaces.length; k++) { const iface = inheritance.implementsInterfaces[k]
            if (!iface.name) continue
            relationships.push({
              source: name,
              target: this.javaDisambiguateTypeTarget(iface.name, currentPackage, receiverTypes, context?.projectIndex),
              type: ASTEngine.RelationshipType.Implementation,
              confidence: 1.0,
              line_number: iface.line,
              metadata: { relationshipType: "implements" },
            })
          }

          const annNames = this.getJavaAnnotationNames(node)
          // A matching annotation short name is not proof of framework identity.
          const springBeanAnnotation = this.findJavaBoundAnnotation(node, {
            Service: ["org.springframework.stereotype.Service"],
            Repository: ["org.springframework.stereotype.Repository"],
            Component: ["org.springframework.stereotype.Component"],
            Controller: ["org.springframework.stereotype.Controller"],
            RestController: ["org.springframework.web.bind.annotation.RestController"],
          }, receiverTypes)
          const isSpringBean = !!springBeanAnnotation
          const boundEntity = this.findJavaBoundAnnotation(node, {
            Entity: ["jakarta.persistence.Entity", "javax.persistence.Entity"],
          }, receiverTypes)
          const boundTable = this.findJavaBoundAnnotation(node, {
            Table: ["jakarta.persistence.Table", "javax.persistence.Table"],
          }, receiverTypes)
          // @Table alone is not an entity declaration.
          const isEntity = !!boundEntity
          let tableName = name.toLowerCase()
          // Whether the table name is actually WRITTEN in this file. Only an
          // explicit `@Table(name=...)` writes one; the bare lowercased class
          // name is an ORM runtime convention, not a declaration.
          let tableNameIsDeclared = false
          
          if (isEntity) {
            frameworks["jpa"] = true
            patterns["entity_pattern"] = true
            // Table presence is decided by annotation NAME (AST-resolved, works
            // for fully-qualified annotations), never by raw-text prefix match.
            if (boundTable) {
              const n = this.getAnnotationValue(node, "Table", "name", boundTable.node)
              if (n) { tableName = n; tableNameIsDeclared = true }
            }
            relationships.push({
              source: name,
              target: tableName,
              type: ASTEngine.RelationshipType.Uses,
              // JD-J9 (M60 java deep review, 2026-09-27): a DECLARED table name
              // is written in this file, so 1.0 is honest. The bare-`@Entity`
              // default is not: `@Entity class Item` contains the string "item"
              // nowhere, and JPA's documented default is the ENTITY NAME
              // UNCHANGED (`AuctionItem`), so the lowercased form matches no
              // standard naming strategy either. Publishing that at 1.0 with no
              // marker states a certainty the source does not contain — and
              // bb_graph, bb_impact and hover all repeat it verbatim as a real
              // relationship to a table that may not exist.
              //
              // Measured consequence: it was also a standing FALSE FABRICATION in
              // the corpus. `uses` joined java's compare set in this same wave
              // (JD-J2), and the very first fresh draw reported
              // `UNEXPLAINED Item.java :: uses Item -> item` at conf 1.0 — an
              // unmatched CONFIDENT edge, which the harness counts as a
              // fabrication, not a heuristic. No language-derived oracle can
              // match it, because no language rule declares that name.
              //
              // So: declared stays 1.0; the inferred default drops below the
              // 0.7 fabrication threshold and is marked, making it declared
              // suspicion — visible in the heuristic bucket (surfaced by JD-J1)
              // rather than counted as a relationship. Nothing is lost: the
              // edge still exists, and a consumer can filter on `inferred`.
              confidence: tableNameIsDeclared ? 1.0 : 0.6,
              // M59 (#825): the table is named inside `@Table`, so that is the
              // line the name is written on. Absent for the inferred default —
              // there is no line to point at, and borrowing the class
              // declaration's line would invent one (#823).
              ...(this.annotationLine(node, "Table") ? { line_number: this.annotationLine(node, "Table")! } : {}),
              metadata: { isDatabase: true, relationshipType: "mapped_table", table: tableName, inferred: !tableNameIsDeclared },
            })
          }

          if (isSpringBean) {
             frameworks["spring"] = true;
             if (springBeanAnnotation?.name === "Service") patterns["service_layer"] = true
             if (springBeanAnnotation?.name === "Repository") patterns["repository_pattern"] = true
             if (springBeanAnnotation?.name === "RestController" ||
                 springBeanAnnotation?.name === "Controller") patterns["mvc_pattern"] = true
          }

          // FeignClient presence by AST-resolved name; value read via the
          // same name-matched path.
          const boundFeign = this.findJavaBoundAnnotation(node, {
            FeignClient: ["org.springframework.cloud.openfeign.FeignClient"],
          }, receiverTypes)
          if (boundFeign) {
            const targetService = this.getAnnotationValue(node, "FeignClient", "name", boundFeign.node) || this.getAnnotationValue(node, "FeignClient", "value", boundFeign.node)
            if (targetService) {
              relationships.push({
                source: name,
                target: targetService,
                type: ASTEngine.RelationshipType.Calls,
                confidence: 1.0,
                // M59 (#825): the service is named inside `@FeignClient`.
                ...(this.annotationLine(node, "FeignClient") ? { line_number: this.annotationLine(node, "FeignClient")! } : {}),
                metadata: { isFeignClient: true, microservice: targetService },
              })
            }
          }

          const javadoc = this.extractJavadocComment(node)
          const sym: ASTEngine.UniversalSymbol = {
              name,
              kind,
              // M14 INCOMING — the declaration's QUALIFIED name, published.
              //
              // The analyzer has always computed this (`buildFqn`, above, is the
              // JLS name: package + nesting + own name) and used it internally for
              // `classHierarchy`, then dropped it: no java symbol carried a
              // `qualifiedName`, so `pool-worker.ts:1154` filled the field with its
              // last-resort fallback and `script/m14/incoming-gate.ts` measured
              // `qualifiedNameAliases: 0` for this lane — against 33,750 for
              // typescript. What that costs is resolution, not tidiness: an edge
              // whose target is spelled `com.acme.Foo` (a fully-qualified reference,
              // an import's module, another package's type) has nothing to match,
              // because the only key the pool publishes for this declaration is the
              // leaf `Foo`.
              qualifiedName: fqn,
              // M59 (#825): the declaration's line, annotations skipped.
              range: this.symbolRange(node),
              visibility,
            comments: javadoc ? [javadoc] : [],
            decorators: annotations,
            genericParameters: this.getJavaGenericParameters(node),
            ownerName: parentContext?.name,
            ownerKind: parentContext?.kind,
            metadata: {
              nodeType: type,
              modifiers,
              annotations,
              javaHasExplicitSuperclass: inheritance.extendsClass !== null,
              isPublic: visibility === "public",
              isAbstract: modifiers.indexOf("abstract") !== -1 || type === "interface_declaration",
              // DIRECT SUPER TYPES, PUBLISHED (java lane, 2026-11-17).
              //
              // `metadata.superTypes` is the field the store copies into
              // `brain_symbol.super_types`, and that column is the ancestry the resolution
              // machinery walks: `member-owner-resolution.ts` builds its ancestor frontier
              // from it (`superTypesById` -> `ancestorsOf`), and `override-retarget.ts`
              // reads it. Before this, java published the key ONLY for anonymous classes,
              // so every named java type had NO ancestry in the resolver — an
              // owner-carrying call could not be resolved through the class that inherits
              // the member, and attaching an owner to an inherited member measurably LOST
              // resolutions (pinned corpus: resolved 646,596 -> 645,690).
              //
              // The list is the same one `classHierarchy` and the `extends`/`implements`
              // edges already use, so nothing is invented here: one source of truth,
              // published one level lower. Omitted when the type declares no supertype —
              // JLS 8.1.4 makes an omitted superclass `Object` for member lookup, but
              // claiming `Object` here would publish ancestry the source never wrote.
              ...(parents.length > 0 ? { superTypes: [...parents] } : {}),
              ...(isSpringBean ? { spring_bean: true, springBeanRole: springBeanAnnotation!.name } : {})
            },
          }

          if (type === "record_declaration") {
            sym.parameters = this.extractJavaParameters(node, relationships, name, receiverTypes)
            // Record components are constructor-backed members (JLS 8.10.3): emit
            // each as a Property symbol so they are first-class like fields.
            const formalParams = this.findChildByType(node, "formal_parameters")
            if (formalParams) {
              for (let i = 0; i < formalParams.namedChildCount; i++) {
                const comp = formalParams.namedChild(i)
                if (!comp) continue
                // Varargs record components (record Foo(int... xs)) are
                // spread_parameter nodes; their name lives in the trailing
                // variable_declarator, not a "name" field.
                if (comp.type !== "formal_parameter" && comp.type !== "spread_parameter") continue
                const compName =
                  comp.type === "spread_parameter"
                    ? (() => {
                        const decl = this.findChildByType(comp, "variable_declarator")
                        return decl ? this.findChildByType(decl, "identifier") : null
                      })()
                    : comp.childForFieldName("name")
                if (!compName) continue
                let compReturnType: string | undefined = undefined
                if (comp.type === "spread_parameter") {
                  for (let cIdx = 0; cIdx < comp.namedChildCount; cIdx++) {
                    const c = comp.namedChild(cIdx)
                    if (c && c.type !== "modifiers" && !stringIncludes(c.type, "annotation") && c.type !== "variable_declarator") {
                      compReturnType = c.text + "[]"
                      break
                    }
                  }
                } else {
                  compReturnType = this.extractJavaParameterType(comp)
                }                  const compSym: ASTEngine.UniversalSymbol = {
                    name: compName.text,
                    kind: ASTEngine.SymbolKind.Property,
                    // M59 (#825): a record component's own line (its modifiers,
                    // which carry any parameter annotations, are skipped).
                    range: this.symbolRange(comp),
                  returnType: compReturnType,
                  visibility: "public",
                  ownerName: name,
                  ownerKind: kind,
                  metadata: { nodeType: "record_component" },
                }
                symbols.push(compSym)
              }
            }
          }

          symbols.push(sym)
          symbolMap.set(fqn, sym)
          // Bare-name alias: convenience key. Set-if-absent (first-wins) — a
          // bare overwrite would let nested same-name classes (Outer.Inner vs
          // Other.Inner) silently repoint the alias. The only symbolMap getter
          // is FQN-keyed (override BFS), so bare keys are informational.
          if (!symbolMap.has(name)) symbolMap.set(name, sym)

          // JLS 4.4: the type parameters this class/interface/record declares are
          // DECLARATIONS, and until this call they were recorded only as a string
          // list on the class symbol — while the declared-type walk emitted
          // `references` edges TO those very strings. The declaration existed as
          // metadata and every edge naming it pointed at nothing that could ever
          // resolve. See emitJavaTypeParameterSymbols for the measurement.
          this.emitJavaTypeParameterSymbols(node, name, kind, type, symbols)

          newContext = {
            node,
            name,
            kind,
            fqn,
            symbolRef: sym,
            visibility,
            isAbstract: inArray(modifiers, "abstract"),
            isInterface: type === "interface_declaration",
            isRecord: type === "record_declaration",
            annotations,
            fields: [],
            parents
          }
          scopeStack.push(newContext)
          pushedScope = true
        }
      }

      else if (type === "method_declaration" || type === "constructor_declaration" || type === "compact_constructor_declaration" || type === "annotation_type_element_declaration") {
        const nameNode = this.findChildByType(node, "identifier")
        const name = nameNode ? nameNode.text : null

        if (name) {
          const isConstructor = type === "constructor_declaration" || type === "compact_constructor_declaration"
          // Compact record constructors (E { ... }) declare no parameter list;
          // their parameters are implicitly the record components.
          const isCompactCtor = type === "compact_constructor_declaration"
          const modifiers = this.getJavaModifiers(node)
          const annotations = this.getJavaAnnotations(node)
          const visibility = this.getJavaVisibility(modifiers)

          const parameters = isCompactCtor && parentContext
            ? this.extractJavaParameters(parentContext.node, relationships, parentContext.name, receiverTypes)
            : this.extractJavaParameters(node, relationships, parentContext ? parentContext.name : undefined, receiverTypes)
                    let sigParams = ""
          for (let i = 0; i < parameters.length; i++) {
             if (i > 0) sigParams += ","
             sigParams += parameters[i].type || "unknown"
          }
          const signature = `(${sigParams})`

          const fqn = parentContext ? `${parentContext.fqn}.${name}${signature}` : `${name}${signature}`
          const localOwnerPrefix = parentContext ? `${parentContext.name}.${name}${signature}` : `${name}${signature}`
          const returnType = isConstructor ? undefined : this.extractJavaReturnType(node)

          // Declared-type references for RETURN types — the declared-type graph
          // covered fields, params, locals, catch, throws, and casts, but the
          // method's return type emitted nothing (probe: `List<User> getUsers()`
          // produced zero edges to List/User, 2026-09-08). Same contract as the
          // field branch: every named type in the type clause becomes a
          // References edge from the owning class; primitives/void contribute
          // nothing (collectJavaTypeNames only visits name-bearing nodes).
          if (!isConstructor && parentContext) {
            const retTypeNode = node.childForFieldName("type")
            if (retTypeNode) {
              for (const { name: t, line } of this.collectJavaTypeNames(retTypeNode)) {
                if (t === "var") continue
                relationships.push({
                  source: parentContext.name,
                  target: t,
                  type: ASTEngine.RelationshipType.References,
                  confidence: 0.95,
                  // M59 (#825): the line the return TYPE is named on.
                  line_number: line,
                  metadata: { relationshipType: "declared_type", declaredOn: "return_type" },
                })
              }
            }
          }
          
          let isApiEndpoint = false
          let fullRoute = ""
          
          // An annotation's short spelling is not proof of its framework identity.
          // Only a qualified annotation or an explicit single-type import binds
          // Spring MVC / JAX-RS; a local @GetMapping must not create an endpoint.
          const boundMapping = this.findJavaBoundAnnotation(node, {
            GetMapping: ["org.springframework.web.bind.annotation.GetMapping"],
            PostMapping: ["org.springframework.web.bind.annotation.PostMapping"],
            PutMapping: ["org.springframework.web.bind.annotation.PutMapping"],
            DeleteMapping: ["org.springframework.web.bind.annotation.DeleteMapping"],
            PatchMapping: ["org.springframework.web.bind.annotation.PatchMapping"],
            RequestMapping: ["org.springframework.web.bind.annotation.RequestMapping"],
          }, receiverTypes)
          const boundJaxPath = this.findJavaBoundAnnotation(node, {
            Path: ["jakarta.ws.rs.Path", "javax.ws.rs.Path"],
          }, receiverTypes)
          const boundJaxVerb = this.findJavaBoundAnnotation(node, {
            GET: ["jakarta.ws.rs.GET", "javax.ws.rs.GET"],
            POST: ["jakarta.ws.rs.POST", "javax.ws.rs.POST"],
            PUT: ["jakarta.ws.rs.PUT", "javax.ws.rs.PUT"],
            DELETE: ["jakarta.ws.rs.DELETE", "javax.ws.rs.DELETE"],
            HEAD: ["jakarta.ws.rs.HEAD", "javax.ws.rs.HEAD"],
            OPTIONS: ["jakarta.ws.rs.OPTIONS", "javax.ws.rs.OPTIONS"],
          }, receiverTypes)
          const mappingAnnotation = boundMapping?.name ?? boundJaxPath?.name ?? boundJaxVerb?.name ?? ""
          
          if (mappingAnnotation) {
            // In JAX-RS, @Path without @GET/@POST/etc is a subresource
            // locator, not a request method. Do not manufacture an HTTP route.
            isApiEndpoint = !!boundMapping || !!boundJaxVerb
            let httpMethod = boundJaxVerb?.name ?? "GET"
            if (mappingAnnotation === "PostMapping") httpMethod = "POST"
            else if (mappingAnnotation === "PutMapping") httpMethod = "PUT"
            else if (mappingAnnotation === "DeleteMapping") httpMethod = "DELETE"
            else if (mappingAnnotation === "PatchMapping") httpMethod = "PATCH"
            else if (mappingAnnotation === "Path" && !boundJaxVerb) httpMethod = "ANY"
            else if (mappingAnnotation === "RequestMapping") {
              // JLS/Spring semantics: @RequestMapping(method = GET) declares the
              // HTTP verb — the pre-fix code defaulted to ANY without reading the
              // key (probe-verified 2026-09-08). The value is an identifier
              // (GET) or an array_initializer ({GET, POST}); the first element
              // names the primary verb, absent key means ANY (Spring default).
              const m = this.getAnnotationValue(node, "RequestMapping", "method", boundMapping?.node)
              if (m) {
                // An enum constant such as RequestMethod.GET is a qualified
                // name, not the concatenated text REQUESTMETHODGET. The last
                // segment is the verb; an array/unknown expression stays ANY.
                const verb = m.trim().slice(m.lastIndexOf(".") + 1).toUpperCase()
                if (verb === "GET" || verb === "POST" || verb === "PUT" || verb === "DELETE" || verb === "PATCH" || verb === "HEAD" || verb === "OPTIONS") httpMethod = verb
                else httpMethod = "ANY"
              } else httpMethod = "ANY"
            }

            // Route composition. JAVA-W5-C-002 (wave-5 review, 2026-12-31): a mapping
            // whose path is an ARRAY (`@GetMapping({"/a","/b"})`, `@RequestMapping(value =
            // {"/c","/d"})`, JAX-RS `@Path({"/g","/h"})`) declares ONE ENDPOINT PER ROUTE.
            // The pre-fix code read only the FIRST element (and for the `value = {...}`
            // spelling leaked the raw initializer text, which the pool-worker garbage filter
            // then deleted — so `@PostMapping(value = {"/c","/d"})` produced NO endpoint at
            // all). `getAnnotationValues` returns every string literal of the key, both the
            // positional `{"/a","/b"}` and the named `value = {"/a","/b"}` shapes; the
            // class-level base is read the same way and composed with each method route
            // (Spring's cartesian product of class paths x method paths).
            const routeAnnotation = boundMapping ?? boundJaxPath
            const methodRoutes = routeAnnotation
              ? this.getAnnotationValues(node, routeAnnotation.name, "value", routeAnnotation.node)
              : []
            const pathRoutes = methodRoutes.length > 0
              ? methodRoutes
              : (routeAnnotation ? this.getAnnotationValues(node, routeAnnotation.name, "path", routeAnnotation.node) : [])
            let basePaths: string[] = [""]
            if (parentContext) {
              const classMapping = this.findJavaBoundAnnotation(parentContext.node,
                boundMapping
                  ? { RequestMapping: ["org.springframework.web.bind.annotation.RequestMapping"] }
                  : { Path: ["jakarta.ws.rs.Path", "javax.ws.rs.Path"] },
                receiverTypes)
              if (classMapping) {
                const classRoutes = this.getAnnotationValues(parentContext.node, classMapping.name, "value", classMapping.node)
                const classPathRoutes = classRoutes.length > 0
                  ? classRoutes
                  : this.getAnnotationValues(parentContext.node, classMapping.name, "path", classMapping.node)
                if (classPathRoutes.length > 0) basePaths = classPathRoutes
              }
            }
            const bases = basePaths.some((b) => b.length > 0) ? basePaths : [""]
            const routes = pathRoutes.length > 0 ? pathRoutes : [""]
            // JAVA-R2-C-001 (round-2 review 2026-12-27): a RELATIVE method path written
            // without a leading slash (`@GetMapping("health")` under `@RequestMapping("/api")`)
            // was concatenated verbatim into `/apihealth`. Spring treats a mapping value as a
            // path RELATIVE to the class prefix, so the separator must be inserted — the
            // cross-language composer already did this (`deriveSpringRoutesInText`) and the
            // analyzer's own `api_contract_path` disagreed with it for the same source.
            fullRoute = ""
            const composedRoutes: string[] = []
            for (const basePath of bases) {
              for (const methodRoute of routes) {
                if (basePath.length === 0 && methodRoute.length === 0) continue
                const composedParts: string[] = []
                if (basePath.length > 0) composedParts.push(basePath)
                if (methodRoute.length > 0) {
                  if (basePath.length > 0 && !methodRoute.startsWith("/")) composedParts.push("/" + methodRoute)
                  else composedParts.push(methodRoute)
                }
                const joinedRoute = composedParts.join("")
                // Collapse repeated slashes in the composed route (pure string normalization).
                let normalized = ""
                for (let i = 0; i < joinedRoute.length; i++) {
                  const ch = joinedRoute[i]
                  if (ch === "/" && normalized.length > 0 && normalized[normalized.length - 1] === "/") continue
                  normalized += ch
                }
                if (!normalized.startsWith("/")) normalized = "/" + normalized
                if (!composedRoutes.includes(normalized)) composedRoutes.push(normalized)
              }
            }

            if (composedRoutes.length > 0 && isApiEndpoint) {
              // apiContractPath is a single field: the FIRST declared route, stable with the
              // single-route fixtures; every route has its own exports edge.
              fullRoute = composedRoutes[0]!
              for (const route of composedRoutes) {
                relationships.push({
                  source: localOwnerPrefix,
                  target: route,
                  type: ASTEngine.RelationshipType.Exports,
                  confidence: 1.0,
                  // M59 (#825): the route text is written inside the mapping
                  // annotation, so that is the line that carries the name.
                  ...(this.annotationLine(node, mappingAnnotation) ? { line_number: this.annotationLine(node, mappingAnnotation)! } : {}),
                  metadata: { isApiEndpoint: true, httpMethod, route, relationshipType: "api_endpoint" },
                })
              }
            } else {
              // Mapping annotation present, no route component: the method IS
              // an endpoint but its path is undeclared at parse level — record
              // the fact without fabricating a route value.
              isApiEndpoint = false
              fullRoute = ""
            }
            if (isApiEndpoint) frameworks[boundMapping ? "spring_mvc" : "jax_rs"] = true
          }

          const boundMethodDb = this.findJavaBoundAnnotation(node, {
            Column: ["jakarta.persistence.Column", "javax.persistence.Column"],
            OneToMany: ["jakarta.persistence.OneToMany", "javax.persistence.OneToMany"],
            ManyToOne: ["jakarta.persistence.ManyToOne", "javax.persistence.ManyToOne"],
            OneToOne: ["jakarta.persistence.OneToOne", "javax.persistence.OneToOne"],
            ManyToMany: ["jakarta.persistence.ManyToMany", "javax.persistence.ManyToMany"],
          }, receiverTypes)
          const dbMapping = boundMethodDb?.name ?? ""
          if (dbMapping && parentContext) {
            let target = name.startsWith("get") ? name.charAt(3).toLowerCase() + name.slice(4) : name
            const explicit = this.getAnnotationValue(node, dbMapping, "name", boundMethodDb?.node)
            if (explicit) target = explicit
            
            relationships.push({
              source: localOwnerPrefix,
              target,
              type: ASTEngine.RelationshipType.Uses,
              confidence: 1.0,
              // M59 (#825): the column is named inside its mapping annotation.
              ...(this.annotationLine(node, dbMapping) ? { line_number: this.annotationLine(node, dbMapping)! } : {}),
              metadata: { isDatabase: true, relationshipType: "mapped_column" },
            })
          }

          const hasBody = !!this.findChildByType(node, "block")
          const isAbstract = modifiers.indexOf("abstract") !== -1 || !!(parentContext?.isInterface && !hasBody && modifiers.indexOf("default") === -1)

          // JAD3 (M37 java wave): interface members are implicitly public
          // (JLS 9.4 methods, 9.3 constants). An unmodified interface method
          // had visibility undefined, which excluded it from exports — the
          // most intentional API surface in Java silently missing from the
          // export list. Modifiers still win (a private method in an
          // interface body, JLS 9.4.1.3, stays private).
          const effectiveVisibility = visibility ?? (parentContext?.isInterface ? "public" : undefined)

          const methodTypeParameters = this.getJavaGenericParameters(node)
          const unboundedMethodTypeParameters = this.hasOnlyUnboundedJavaTypeParameters(node)
          // JAVA-R-A-008 (review 2026-12-26): a fully-qualified `@java.lang.Override` is the
          // same explicit override declaration; the exact-string test missed it because
          // `getJavaAnnotations` stores the written text (`@java.lang.Override`).
          const isAnnotatedOverride = annotations.some(
            (a) => a === "@Override" || a === "@java.lang.Override" || a.endsWith(".Override"),
          )
          // JLS 8.4.8: @Override is a compile-time CHECK, not a requirement —
          // an un-annotated instance method whose signature matches an
          // accessible ancestor method still overrides it. Annotation-heavy
          // corpora (grails) never exposed this; clojure/ASF java code omits
          // @Override on most overrides (two-corpus gate finding 2026-09:
          // SubVector.iterator() vs APersistentVector.iterator()). Implicit
          // tasks are resolved by resolveOverrides but emitted ONLY on a
          // in-file signature match, including class type substitution. The explicit
          // @Override tasks keep the pass-2 companion / pass-3 first-parent
          // guess tiers, so overloads like `nth(int)` against a base
          // `nth(int, Object)` never fabricate an override edge.
          if (isAnnotatedOverride && parentContext) {
             overrideTasks.push({
               fqn,
               methodName: name,
               signature,
               ownerFqn: parentContext.fqn,
               methodTypeParameters,
               unboundedMethodTypeParameters,
               returnType,
               explicit: true,
               // M59 (#825): the OVERRIDING declaration's own line (annotations
               // skipped, so an `@Override` method does not report the
               // annotation) — captured here while the node is in hand rather
               // than resolved later by name, which could match namesakes.
               line: this.declarationLineNode(node).startPosition.row + 1,
             })
          } else if (parentContext && !isConstructor &&
                     modifiers.indexOf("static") === -1 && visibility !== "private") {
            overrideTasks.push({
              fqn,
              methodName: name,
              signature,
              ownerFqn: parentContext.fqn,
              methodTypeParameters,
              unboundedMethodTypeParameters,
              returnType,
              explicit: false,
               line: this.declarationLineNode(node).startPosition.row + 1,
             })
          }

          const methodDoc = this.extractJavadocComment(node)
          // CTOR IDENTITY: a constructor symbol is named after ITS CLASS, not with
          // the literal "constructor".
          //
          // This branch previously carried two contradictory halves (a merge left
          // both in place): one arguing for the class name on the csharp family
          // convention, one arguing for the literal on the M12 truth file. The
          // FIXTURES settle it, and three of them say so in their own rationales:
          //   ctor-delegation        `{"name": "CtorDelegation", "kind": "constructor"}`
          //   ctor-value-injection   `{"name": "PriceConfig",   "kind": "constructor"}`
          //   record-varargs-compact-ctor `{"name": "Point", "kind": "constructor"}`
          // — all three citing M37.21 C3: "constructor symbols carry their CLASS
          // NAME (… not the old colliding literal 'constructor') so distinct
          // classes' ctors and their overloads stay distinguishable". The literal
          // made `contains:A->constructor` and `contains:B->constructor`
          // indistinguishable, and it collided in the store's name resolution for
          // every ctor of every class in a project. The kotlin lane's pins call the
          // class-name rule "the java C3 family convention" and groovy folded to it
          // in the same wave, so this is the family's rule rather than a local
          // preference.
          //
          // The `kind` field still says Constructor; the container is the
          // owning class, so nothing about which class a ctor belongs to is lost.
          //
          // Branch-local on purpose: naming every member after its owner would
          // rename every METHOD too. `overrideTasks` below is guarded by
          // `!isConstructor` and keeps using the declared method name.
          const memberName = isConstructor ? (parentContext?.name ?? name) : name
          const sym: ASTEngine.UniversalSymbol = {
            name: memberName,
            kind: isConstructor ? ASTEngine.SymbolKind.Constructor : ASTEngine.SymbolKind.Method,
            // M14 INCOMING — the member's QUALIFIED name, WITHOUT the signature.
            //
            // `fqn` above carries it (`Owner.method(int,String)`) and that is the
            // right key for the override BFS, but no edge spells a signature: an
            // `overrides` target is `Owner.method` and a `calls` target is
            // `receiver.method`. Publishing the signature-bearing form would add a
            // key nothing can match. Overloads therefore share one qualified name —
            // correct for the JLS (a method's qualified name is `Type.method`;
            // overloading is a signature matter) and harmless to the candidate
            // count, which counts DECLARING FILES, so N overloads in one file are
            // still one candidate.
            qualifiedName: parentContext ? `${parentContext.fqn}.${memberName}` : memberName,
              // M59 (#825): the declaration's line, annotations skipped.
              range: this.symbolRange(node),
            comments: methodDoc ? [methodDoc] : [],
            complexity: this.calculateJavaMethodComplexity(node),
            visibility: effectiveVisibility,
            parameters,
            returnType,
            qualified_calls: [],
            apiContractPath: isApiEndpoint ? fullRoute : undefined,
            isStatic: modifiers.indexOf("static") !== -1,
            isAbstract,
            decorators: annotations,
            genericParameters: this.getJavaGenericParameters(node),
            ownerName: parentContext?.name,
            ownerKind: parentContext?.kind,
            metadata: { nodeType: type, modifiers, annotations,
              ...(unboundedMethodTypeParameters ? { javaUnboundedMethodTypeParameters: true } : {}),
            },
          }

          symbols.push(sym)
          symbolMap.set(fqn, sym)
          symbolMap.set(localOwnerPrefix, sym)
          if (parentContext?.fqn && !isConstructor) {
            let byName = methodsByOwner.get(parentContext.fqn)
            if (!byName) {
              byName = new Map()
              methodsByOwner.set(parentContext.fqn, byName)
            }
            const members = byName.get(name)
            if (members) members.push(sym)
            else byName.set(name, [sym])
          }

          // JLS 8.4.4 / 4.4: a METHOD's own type parameters (`<T extends Number>
          // T pick(T a, T b)`) are declarations in exactly the sense the class
          // case above describes, and they were the same gap: a `references ->
          // T` edge with nothing behind it.
          this.emitJavaTypeParameterSymbols(node, name, ASTEngine.SymbolKind.Method, type, symbols)

          newContext = {
            node,
            name,
            kind: ASTEngine.SymbolKind.Method,
            fqn,
            symbolRef: sym,
            visibility: effectiveVisibility,
            isAbstract,
            isInterface: false,
            isRecord: false,
            annotations,
            fields: [],
            parents: []
          }
          scopeStack.push(newContext as Scope)
          pushedScope = true
        }
      }

      else if (type === "constant_declaration") {
        // Interface constants: public static final by definition (JLS 9.3)
        const fieldType = this.extractJavaFieldType(node)
        for (let decIdx = 0; decIdx < node.namedChildCount; decIdx++) {
          const declarator = node.namedChild(decIdx)
          if (!declarator || declarator.type !== "variable_declarator") continue
          const nameNode = this.findChildByType(declarator, "identifier")
          if (!nameNode || !parentContext) continue
          symbols.push({
            name: nameNode.text,
            kind: ASTEngine.SymbolKind.Constant,
            range: this.nodeToRange(declarator),
            returnType: fieldType,
            visibility: "public",
            ownerName: parentContext.name,
            ownerKind: parentContext.kind,
            metadata: { nodeType: type },
          })
        }
        // JD-J15 (M60 java deep review, 2026-09-27): this branch created the
        // Constant SYMBOL and stored the field's type on it as `returnType` —
        // but emitted no References edge for that type, so the GRAPH could not
        // see it. An interface's constants are part of its public surface
        // (JLS 9.3: public static final by definition), so
        //   interface I { String IDENTITY = "id"; }
        // published no reference to `String` at all, while every neighbouring
        // position fired: a class field, an enum's `static final` field, a
        // record component and an annotation element all publish their type.
        //
        // The symbol carrying a type the relationship graph omits is the same
        // disagreement the M59 #825 line work exists to prevent, one level up:
        // hover on the constant could report a type that no edge supports.
        //
        // The fix belongs HERE and not in the `field_declaration` branch below:
        // this branch claims `constant_declaration` first, so adding the node
        // type there is dead code — the first attempt at this fix changed nothing
        // for exactly that reason, and a fix that provably does nothing needs
        // explaining before it needs fixing.
        //
        // Found by the DIFFERENTIAL, which is worth recording: after nine
        // defects in the four oracles this review wrote, the oracle is finally
        // catching an analyzer defect rather than the other way round. It
        // surfaced as the last two MISSING rows at 400 files
        // (GormProperties.java -> String, clojure/asm/Opcodes.java -> Integer) —
        // both ubiquitous types, both interface constants.
        const constTypeNode = node.childForFieldName("type")
        if (constTypeNode && parentContext) {
          for (const { name: t, line } of this.collectJavaTypeNames(constTypeNode)) {
            relationships.push({
              source: parentContext.name,
              target: t,
              type: ASTEngine.RelationshipType.References,
              confidence: 0.95,
              // M59 (#825): the line the constant's TYPE is named on.
              line_number: line,
              metadata: { relationshipType: "declared_type", declaredOn: type },
            })
          }
        }
      }
      else if (type === "field_declaration") {
        const modifiers = this.getJavaModifiers(node)
        const annotations = this.getJavaAnnotations(node)
        const visibility = this.getJavaVisibility(modifiers)
        const isStatic = inArray(modifiers, "static")
        const isConstant = modifiers.indexOf("final") !== -1 && isStatic
        const fieldType = this.extractJavaFieldType(node)

        // Declared-type reference edges (same contract as locals/params):
        // every named type in the field's type clause becomes a References
        // edge from the owning class.
        const fieldTypeNode = node.childForFieldName("type")
        if (fieldTypeNode && parentContext) {
          for (const { name: t, line } of this.collectJavaTypeNames(fieldTypeNode)) {
            relationships.push({
              source: parentContext.name,
              target: t,
              type: ASTEngine.RelationshipType.References,
              confidence: 0.95,
              // M59 (#825): the line the field's TYPE is named on.
              line_number: line,
              metadata: { relationshipType: "declared_type", declaredOn: type },
            })
          }
        }

        const declarators = this.findAllChildrenByType(node, "variable_declarator")
        for (let decIdx = 0; decIdx < declarators.length; decIdx++) { const declarator = declarators[decIdx]
          const nameNode = this.findChildByType(declarator, "identifier")
          if (nameNode && parentContext) {
            const fieldName = nameNode.text
            const localOwnerPrefix = `${parentContext.name}.${fieldName}`

            const boundFieldDb = this.findJavaBoundAnnotation(node, {
              Column: ["jakarta.persistence.Column", "javax.persistence.Column"],
              OneToMany: ["jakarta.persistence.OneToMany", "javax.persistence.OneToMany"],
              ManyToOne: ["jakarta.persistence.ManyToOne", "javax.persistence.ManyToOne"],
              OneToOne: ["jakarta.persistence.OneToOne", "javax.persistence.OneToOne"],
              ManyToMany: ["jakarta.persistence.ManyToMany", "javax.persistence.ManyToMany"],
            }, receiverTypes)
            const dbMapping = boundFieldDb?.name ?? ""
            if (dbMapping) {
              const explicit = this.getAnnotationValue(node, dbMapping, "name", boundFieldDb?.node)
              const target = explicit ?? fieldName
              // JD-J9, same defect as the `mapped_table` default above: an
              // explicit `@Column(name="col_id")` WRITES the column name in this
              // file, so 1.0 is honest. A bare `@Column` does not — the column
              // name defaults to the field name by ORM convention, and that
              // convention is not written anywhere in the source. Measured on
              // grails-core: `UNEXPLAINED Watcher.java :: uses
              // Watcher.auctionItem -> auctionItem` and `SecondTable.java ::
              // uses SecondTable.secondName -> secondName`, both unmatched
              // CONFIDENT edges, which the harness counts as fabrications.
              const columnNameIsDeclared = !!explicit

              relationships.push({
                source: localOwnerPrefix,
                target,
                type: ASTEngine.RelationshipType.Uses,
                confidence: columnNameIsDeclared ? 1.0 : 0.6,
                // M59 (#825): the column name is written inside its mapping annotation when explicit; the field line when implicit.
                ...(explicit
                  ? { line_number: this.annotationLine(node, dbMapping, explicit) }
                  : { line_number: nameNode.startPosition.row + 1 }),
                metadata: { isDatabase: true, relationshipType: "mapped_column", inferred: !columnNameIsDeclared },
              })
            }

            const boundFieldValue = this.findJavaBoundAnnotation(node, {
              Value: ["org.springframework.beans.factory.annotation.Value"],
            }, receiverTypes)
            if (boundFieldValue) {
              const valMatch = this.getAnnotationValue(node, "Value", "value", boundFieldValue.node)
              if (valMatch && valMatch.startsWith("${") && valMatch.endsWith("}")) {
                let configKey = valMatch.substring(2, valMatch.length - 1)
                if (stringIncludes(configKey, ":")) configKey = configKey.split(":")[0]
                relationships.push({
                  source: localOwnerPrefix,
                  target: configKey,
                  type: ASTEngine.RelationshipType.Uses,
                  confidence: 1.0,
                  // M59 (#825): the key is written inside `@Value`.
                  ...(this.annotationLine(node, "Value") ? { line_number: this.annotationLine(node, "Value")! } : {}),
                  metadata: { isConfiguration: true, relationshipType: "config_property" }
                })
              }
            }

            const fieldDoc = this.extractJavadocComment(node)
            const sym: ASTEngine.UniversalSymbol = {
              name: fieldName,
              kind: isConstant ? ASTEngine.SymbolKind.Constant : ASTEngine.SymbolKind.Property,
              range: this.nodeToRange(declarator),
              comments: fieldDoc ? [fieldDoc] : [],
              returnType: fieldType,
              visibility,
              isStatic,
              decorators: annotations,
            genericParameters: this.getJavaGenericParameters(node),
              ownerName: parentContext.name,
              ownerKind: parentContext.kind,
              metadata: { nodeType: type, modifiers, annotations, isConstant },
            }

            symbols.push(sym)
            parentContext.fields.push(sym)
          }
        }
      }

      else if (type === "enum_constant") {
        const nameNode = this.findChildByType(node, "identifier")
        if (nameNode && parentContext) {            symbols.push({
              name: nameNode.text,
              kind: ASTEngine.SymbolKind.EnumMember,
              // M59 (#825): the constant's own line, annotations skipped.
              range: this.symbolRange(node),
              visibility: "public",
            ownerName: parentContext.name,
            ownerKind: parentContext.kind,
            metadata: { nodeType: type }
          })
          // ENUM CONSTANT BODIES (owner ruling 2026-10-18, Java-only constructs:
          // "enum constant bodies"). An enum constant with a body — `ONE { void
          // act() {} }` — declares an ANONYMOUS SUBCLASS of the enum (JLS 8.9.1),
          // and its members were being attributed to the ENUM: probe on the pinned
          // grammar, `enum Mode { ONE { void act() { helper(); } }, TWO; void
          // helper() {} }` emitted `contains Mode->act` with no symbol for the body
          // and a calls edge sourced at `act`, so the body's members leaked into the
          // enum's containment graph and the body itself did not exist. Same defect
          // class the object_creation handler fixed for `new Foo() { … }` (JD18/
          // JD32), fixed the same way: the family's `anonymous_<token>` noise name
          // (never leaks into the index), ownerName = the enclosing type, a pushed
          // scope so members attribute to the body, and classHierarchy registered to
          // the ENUM so an @Override inside the body has an ancestor to BFS.
          const constantBody = this.findChildByType(node, "class_body")
            if (constantBody) {
              const anonName = `anonymous_${nameNode.text}`
              const anonFqn = parentContext.fqn ? `${parentContext.fqn}.${anonName}` : anonName
              const anonSym: ASTEngine.UniversalSymbol = {
                name: anonName,
                kind: ASTEngine.SymbolKind.Class,
                range: this.nodeToRange(constantBody),
                visibility: "package-private",
                ownerName: parentContext.name,
                ownerKind: parentContext.kind,
                metadata: { nodeType: type, isAnonymousClass: true, enumConstantBody: true, superTypes: [parentContext.name] },
              }
              symbols.push(anonSym)
              symbolMap.set(anonFqn, anonSym)
              classHierarchy.set(anonFqn, [parentContext.name])
              newContext = {
                node: constantBody,
                name: anonName,
                kind: ASTEngine.SymbolKind.Class,
                fqn: anonFqn,
                symbolRef: anonSym,
                // A Scope's visibility union has no `package-private` member (the
                // SYMBOL can spell it; the scope carries the enclosing declaration's
                // visibility, exactly as the object_creation anonymous-class site does).
                visibility: parentContext.visibility,
                isAbstract: false,
                isInterface: false,
                isRecord: false,
                annotations: [],
                fields: [],
                parents: [parentContext.name],
              }
              scopeStack.push(newContext as Scope)
              pushedScope = true
            }
        }
      }

      else if (type === "method_invocation") {
         const callExpression = this.buildJavaCallExpression(node)
         if (callExpression && !this.isJavaBuiltin(callExpression, receiverTypes, node, context?.projectIndex)) {
            // RECEIVER TYPING (owner contract 2026-10-18): the declared type of the
            // receiver, when the file itself states it. Additive metadata only —
            // see the JavaReceiverTypeIndex contract above the class for what is
            // claimed, from which declaration, and what is deliberately refused.
            const receiverOwner = this.javaReceiverOwnerType(node, receiverTypes, context?.projectIndex)
            const receiverMetadata = receiverOwner
              ? { owner: receiverOwner.type, ownerEvidence: receiverOwner.evidence }
              : {}
            // JLS 4.12.5/15.9: Java objects are created ONLY by `new`
            // (object_creation_expression, handled separately). A
            // method_invocation is never an instantiation — PascalCase method
            // names are idiomatic (JsonObject(), DateUtils.now()), so a
            // name-shape heuristic here fabricated edges on real code
            // (measured: 4.2% of instantiation edges in the grails-core
            // sample were fabrications). Deliberately removed, M14.1.
            if (parentContext && parentContext.kind === ASTEngine.SymbolKind.Method && parentContext.symbolRef) {
              if (!parentContext.symbolRef.qualified_calls) parentContext.symbolRef.qualified_calls = []
              parentContext.symbolRef.qualified_calls.push(callExpression)
              // M49 R3 (overload disambiguation payload, review claim 1):
              // the bare-name target stays the matching contract (JD20 —
              // oracle mirrors it), but the ARGUMENT COUNT is carried so a
              // downstream consumer can tell process(String) from process(int)
              // without a resolution engine. Leaf target + argumentCount is
              // additive; the differential's label+target matching is unaffected.
              let argumentCount: number | undefined
              const argsNode = node.childForFieldName("arguments")
              if (argsNode) {
                argumentCount = 0
                for (let ai = 0; ai < argsNode.namedChildCount; ai++) {
                  const ac = argsNode.namedChild(ai)
                  // tree-sitter-java serializes comments as `line_comment` /
                  // `block_comment` — there is no `comment` node type in the
                  // pinned grammar (F6 audit). The old `!== "comment"` guard
                  // could never fire, so a comment inside an argument list was
                  // counted as an argument: `g(1 /* c */, 2)` reported
                  // argumentCount 3 (probe-verified). Comments are not
                  // arguments — counting skips both real comment node types.
                  if (ac && ac.type !== "line_comment" && ac.type !== "block_comment") argumentCount!++
                }
              }
              relationships.push({
                source: parentContext.name || parentContext.symbolRef.name,
                target: callExpression.split(".").pop() || callExpression,
                type: ASTEngine.RelationshipType.Calls,
                confidence: 0.7,
                // M59 (#825): the line is where the CALL IS WRITTEN — the name
                // field of the method_invocation, not the invocation node's own
                // start. Measured with the M59 oracle on real java: a
                // `method_invocation` starts at its RECEIVER, so `a.b()\n  .c()`
                // put c on the line a.b() opened on. java, kotlin and groovy
                // share this node shape, so this is the family pattern.
                ...this.lineField(node.childForFieldName("name"), node),
                metadata: { javaCallExpression: callExpression, callSiteStartIndex: node.startIndex, ...(argumentCount !== undefined ? { argumentCount } : {}), ...receiverMetadata },
              })
            } else {
              // M14 #419 G4: calls outside method bodies (static/instance
              // initializers, field initializers, enum constant bodies,
              // annotation values) previously vanished because the guard
              // above required a Method scope. Attribute the edge to the
              // nearest enclosing type scope so the call graph is not
              // silently missing edges. No symbol payload exists to attach
              // qualified_calls to — the edge itself is the honest signal.
              const typeScope = this.resolveEnclosingTypeScope(scopeStack)
              if (typeScope && typeScope.name) {
                relationships.push({
                  source: typeScope.name,
                  target: callExpression.split(".").pop() || callExpression,
                  type: ASTEngine.RelationshipType.Calls,
                  confidence: 0.7,
                  // M59 (#825): same rule as the in-method branch above.
                  ...this.lineField(node.childForFieldName("name"), node),
                  metadata: { javaCallExpression: callExpression, callSiteStartIndex: node.startIndex, callSite: parentContext?.node?.type ?? node.parent?.type, inInitializer: true, ...receiverMetadata },
                })
              }
            }
         }
      }

      else if (type === "explicit_constructor_invocation") {
        // M14 #419 G2: constructor delegation — super(...)/this(...)/Foo.super(...)
        // — is a call edge and was previously invisible (only the argument
        // list was walked). super/this are UNNAMED keyword children, so the
        // receiver is read from node text; the qualified form Foo.super()
        // keeps its receiver. The target is NOT resolved to the parent type:
        // parents[] mixes extends and implements entries, so any guess could
        // fabricate a wrong edge — the honest edge names the receiver and the
        // class's own extends edge carries the real parent. confidence 1.0:
        // the delegation is structural syntax, not a heuristic.
        const text = node.text.trim()
        const source = parentContext?.name || parentContext?.symbolRef?.name || "global"
        let target = "super"
        let ctorKind = "super"
        if (text.startsWith("this")) { target = "this"; ctorKind = "this" }
        else if (text.startsWith("super")) { target = "super"; ctorKind = "super" }
        else { const q = text.split("(")[0].trim().split("."); target = q[0] + ".super"; ctorKind = "qualified" }
        relationships.push({
          source,
          target,
          type: ASTEngine.RelationshipType.Calls,
          confidence: 1.0,
          // M59 (#825): the delegation is written exactly where the node is, and
          // `super`/`this` are unnamed keyword children — the invocation node's
          // own line is the only site that carries the name.
          line_number: node.startPosition.row + 1,
          metadata: { relationshipType: "constructor_invocation", constructorReceiver: ctorKind, callExpression: text },
        })
      }

      else if (type === "object_creation_expression") {
        // new Foo() → Instantiates relationship. The type node is a
        // type_identifier for plain types, a generic_type for diamond
        // constructions (new HashMap<>()), and a scoped_type_identifier for
        // qualified or inner-class constructions (new java.util.ArrayList(),
        // new Outer.Builder()) — all must be handled or those instantiations
        // are silently dropped.
        const typeNode = this.findChildByType(node, "type_identifier") || this.findChildByType(node, "generic_type") || this.findChildByType(node, "scoped_type_identifier") || this.findChildByType(node, "identifier")
        if (typeNode) {
          const source = parentContext?.name || parentContext?.symbolRef?.name || "global"
          const typeName = typeNode.type === "identifier" ? typeNode.text : this.extractJavaTypeBaseName(typeNode)
          // EXPORTS_JAVA2: `extractJavaTypeBaseName` can now return "" (no bare
          // name derivable from a malformed type node) where it used to return
          // the node's source text. An empty endpoint is worse than a missing
          // one — it is a symbol no file contains — so the edge is skipped.
          if (!typeName) continue
          // `new Action()` has the same collision shape as a heritage clause: the source
          // writes a leaf and the project may declare several types with that name. The
          // same compilation-unit evidence decides it (JLS 7.5.1 single-type import, JLS
          // 6.5.5 own package), under the same narrow guards — complete index only, only
          // when the project really does declare more than one, never when this file
          // declares the name, and only to a path the project key space holds.
          relationships.push({
            source,
            target: this.javaDisambiguateTypeTarget(typeName, currentPackage, receiverTypes, context?.projectIndex),
            type: ASTEngine.RelationshipType.Instantiates,
            confidence: 0.95,
            // M59 (#825): the instantiated type is NAMED by its type node — that
            // node's line, not the statement's, which matters for
            // `new\n  Foo()` and for a type named inside a multi-line argument.
            line_number: typeNode.startPosition.row + 1,
            metadata: { relationshipType: "instantiates", isNew: true },
          })
          // M37.21 #610 (user-suspect #1, probe-verified): an anonymous class
          // body (new Comparator<String>() { ... }) declares REAL methods that
          // were previously attributed to whatever scope was active before the
          // anonymous class (contains:Service→compare on the probe) — the
          // members leaked into the enclosing type's contains graph and no
          // symbol existed for the anonymous type itself. Family convention:
          // anonymous_${superName} (noise name, never leaks into the index),
          // Class symbol, and a pushed scope so the body's members attribute
          // to the anonymous type (contains:anonymous_Comparator→compare).
          //
          // M49/M37 #867 ruled the OWNER question for all four JVM analyzers:
          // ownerName = the innermost enclosing DECLARATION (parentContext
          // here), so a literal inside a method is owned by that method. This
          // code did that from the start, but the comment used to claim it was
          // mirroring kotlin's "enclosing type" — kotlin was the outlier and
          // was changed to match this; the comment now describes the ruling
          // instead of a language that no longer behaves that way.
          const classBody = this.findChildByType(node, "class_body")
          if (classBody && parentContext) {
            const anonName = typeName ? `anonymous_${typeName}` : "anonymous_class"
            const anonFqn = parentContext.fqn ? `${parentContext.fqn}.${anonName}` : anonName
            const anonSym: ASTEngine.UniversalSymbol = {
              name: anonName,
              kind: ASTEngine.SymbolKind.Class,
              range: this.nodeToRange(node),
              visibility: parentContext.visibility || "package-private",
              ownerName: parentContext.name,
              ownerKind: parentContext.kind,
              metadata: { nodeType: type, isAnonymousClass: true, superTypes: typeName ? [typeName] : [] },
            }
            symbols.push(anonSym)
            symbolMap.set(anonFqn, anonSym)
            // Claim 30: the anonymous type never registered its hierarchy, so
            // an @Override method inside the anon body had NO ancestor to BFS
            // — the override task fell out with no edge at all. Registering
            // the supertype gives the existing resolveOverrides machinery the
            // same in-file reach it has for named classes.
            classHierarchy.set(anonFqn, [typeName])
            overrideParents.set(anonFqn, [{ name: typeName, typeArguments: this.overrideTypeArguments(typeNode) }])
            newContext = {
              node: classBody,
              name: anonName,
              kind: ASTEngine.SymbolKind.Class,
              fqn: anonFqn,
              symbolRef: anonSym,
              visibility: parentContext.visibility,
              isAbstract: false,
              isInterface: false,
              isRecord: false,
              annotations: [],
              fields: [],
              parents: typeName ? [typeName] : [],
            }
            scopeStack.push(newContext)
            pushedScope = true
          }
        }
      }

      else      if (type === "cast_expression" || type === "instanceof_expression" || type === "class_literal") {
        // JLS 15.16 / 15.20.2 / 15.8.2: casts, instanceof checks, and class
        // literals all reference a type by name. Grammar field access
        // ("type"/"right") is preferred over child search so identifiers
        // inside the operand expression are not mistaken for the type.
        const typeNode =
          node.childForFieldName("type") ||
          node.childForFieldName("right") ||
          this.findChildByType(node, "type_identifier") ||
          this.findChildByType(node, "generic_type") ||
          this.findChildByType(node, "scoped_type_identifier") ||
          // EXPORTS_JAVA2: `Foo[].class` — a class literal over an ARRAY type.
          // The `array_type` was missing from this list, and because the three
          // searches above only look at DIRECT children, `Foo[].class` resolved
          // to nothing and emitted NO edge at all (probe: `class X { Object o =
          // Foo[].class; }` produced only the `declared_type` edge for Object).
          // That is a missing edge rather than a wrong one, and it also left
          // `javaTypeBaseName`'s `array_type` branch unreachable from every
          // emission site — a branch that cannot match is dead code, which is
          // the question this lane is here to answer.
          this.findChildByType(node, "array_type")
        if (typeNode) {
          // JAVA-R2-001 (round-2 review 2026-12-26): a cast/instanceof/class-literal over a
          // PRIMITIVE ARRAY (`(long[]) value`, `value instanceof byte[]`, `int[].class`)
          // reduces to its ELEMENT type — which may be a primitive KEYWORD. `extractJavaTypeBaseName`
          // returns the element's text for `array_type`, so the edge named `long`, a spelling
          // no declaration can carry and the analyzer never claimed external (measured: 1,648
          // unresolved rows across the corpus, `int` 543 · `byte` 355 · `char` 210 · `long` 152
          // · `double` 143 · `float` 137 · `short` 78 · `boolean` 33). The scalar cast sites
          // already refuse primitives through `javaDeclaredTypeBaseName` (which returns null for
          // integral/floating/boolean/void nodes); the array form needs the same refusal.
          // `array_creation_expression` handles the same rule by inverting the type test.
          const typeName = typeNode.type === "type_identifier" ? typeNode.text : this.extractJavaTypeBaseName(typeNode)
          if (typeName && typeName !== "var" && !JAVA_PRIMITIVE_KEYWORDS.has(typeName)) {
            // JD-J12 (M60 java deep review, 2026-09-27) recorded why this edge
            // publishes the ELEMENT type and the BASE of a generic:
            //   (List<String>)      generic_type -> List        (arguments dropped)
            //   (Class<?>[])        array_type   -> Class<?>    (arguments KEPT)
            // which was two spellings of one type, and a `Class<?>` row can never
            // match the `Class` that `(Class<?>)` and a `Class<?> field` both emit.
            //
            // EXPORTS_JAVA2: the two slices that fixed it here were REMOVED, and
            // `javaTypeBaseName` does the work instead. Keeping both was worse
            // than either alone: the site-level strip masked the walk, so a
            // mutant that restored `[]` and `<...>` inside `javaTypeBaseName`
            // SURVIVED the fixture lane (measured) — the behaviour was pinned in
            // two places and therefore observable in neither. One rule, one site.
            const castTarget = typeName
            relationships.push({
              source: parentContext?.name || parentContext?.symbolRef?.name || "global",
              // Cast arrays: `(String[]) o` — the EDGE TARGET is the element
              // type (String), not the JVM-erasure text with brackets
              // (probe 2026-09-08: `String[]` target joined nothing). The
              // declaredOn shape stays visible in metadata below.
              target: castTarget,
              type: ASTEngine.RelationshipType.References,
              confidence: 0.95,
              // M59 (#825): the cast/instanceof/class-literal type is named by
              // its type node.
              ...this.lineField(typeNode, node),
              metadata: {
                relationshipType:
                  type === "cast_expression" ? "cast_target" : type === "instanceof_expression" ? "instanceof_check" : "class_literal",
              },
            })
          }
        }
      }

      else if (type === "record_pattern") {
        // M14 #419 G3: record patterns (JLS 14.30.2) reference the record type
        // by name. The pinned grammar names the type child `identifier` (NOT
        // type_identifier) followed by record_pattern_body — which is why the
        // generic type_identifier search in the instanceof branch missed it
        // entirely. Emitting from the record_pattern node covers both the
        // instanceof form (o instanceof Point(int x)) and the switch-case form
        // (case Point(int x) -> ...).
        for (let i = 0; i < node.namedChildCount; i++) {
          const c = node.namedChild(i)
          if (c && c.type !== "record_pattern_body") {
            const typeName = c.type === "type_identifier" ? c.text : this.extractJavaTypeBaseName(c)
            if (typeName && typeName !== "var") {
              relationships.push({
                source: parentContext?.name || parentContext?.symbolRef?.name || "global",
                target: typeName,
                type: ASTEngine.RelationshipType.References,
                confidence: 0.95,
                // M59 (#825): the pattern's type is named by the pattern node.
                ...this.lineField(c, node),
                metadata: { relationshipType: "record_pattern" },
              })
            }
            break
          }
        }
      }

      else if (type === "array_creation_expression") {
        // JLS 15.10.1: new T[n] references the element type T. Primitive
        // element types (int[], double[], char[], boolean[]) are integral_type /
        // floating_point_type / boolean_type nodes, never type_identifier, so
        // they are correctly skipped.
        //
        // JD-J14 (M60 java deep review, 2026-09-27): that comment stated an
        // invariant the code did not hold. The test below was
        // `elemNode.type === "type_identifier" ? … : extractJavaTypeBaseName(…)`,
        // so a primitive fell to the ELSE branch — and `extractJavaTypeBaseName`
        // returns the node's own text, so `new char[n]` published
        // `references -> char` and `new int[n]` published `references -> int`.
        // A primitive is not a named type and names nothing: the edge pointed at
        // a type the JVM does not have.
        //
        // Found by the differential only because `references` became comparable
        // for the first time (JD-J3). Measured on clojure, three such rows in one
        // 60-file draw, every one an UNEXPLAINED confident edge — i.e. counted
        // fabrications:
        //   SymbolTable.java:177          char[] charBuffer = new char[...]
        //   MethodWriter.java:607         (an int[] allocation)
        //   LocalVariablesSorter.java:58   private int[] remappedVariableIndices
        //
        // Fixed by INVERTING the test rather than by enumerating primitive node
        // types: only a type-bearing node is emitted at all. That is robust to
        // the grammar's spelling of primitives (which could not be re-probed
        // here — web-tree-sitter's bun loader fails on this wasm, see the commit
        // note) and keeps `Widget` (type_identifier) and `List<X>` (generic_type)
        // working exactly as before.
        const elemNode = node.childForFieldName("type")
        if (elemNode) {
          const typeBearing = elemNode.type === "type_identifier" || elemNode.type === "scoped_type_identifier" || elemNode.type === "generic_type"
          const typeName = typeBearing
            ? (elemNode.type === "type_identifier" ? elemNode.text : this.extractJavaTypeBaseName(elemNode))
            : null
          if (typeName) {
            relationships.push({
              source: parentContext?.name || parentContext?.symbolRef?.name || "global",
              target: typeName,
              type: ASTEngine.RelationshipType.References,
              confidence: 0.95,
              // M59 (#825): `new T[...]` names T on the element-type node.
              ...this.lineField(elemNode, node),
              metadata: { relationshipType: "array_creation" },
            })
          }
        }
      }

      else if (type === "method_reference") {
        // JLS 15.13: `T::m` — the receiver is a type reference and the method
        // name is an unresolved call target. Constructor refs (`int[]::new`)
        // have only the receiver as a named child ("new" is an unnamed token),
        // so no Calls edge is emitted for them.
        const kids: Node[] = []
        for (let i = 0; i < node.namedChildCount; i++) {
          const k = node.namedChild(i)
          if (k) kids.push(k)
        }
        const refSource = parentContext?.name || parentContext?.symbolRef?.name || "global"
        if (kids.length > 0) {
          const recv = kids[0]
          // JD-J16 (2026-10-05, whole-corpus probe): the receiver used to be
          // named by `extractJavaTypeBaseName`, which returns the node's OWN TEXT
          // for anything that is not a `generic_type`/`scoped_type_identifier`.
          // For a receiver that is not a type at all, that text is the whole
          // construct, so the edge's target was a CALL or a STRING LITERAL:
          //
          //   references -> "newArrayList(v3(), v4())"
          //     android/guava-testlib/.../google/MultimapPutIterableTester.java L51, L64
          //   references -> "\"com.google.common.\""
          //     android/guava-tests/test/.../WriteReplaceOverridesTest.java L59
          //
          // JLS 15.13 says the first operand of a method reference is an
          // ExpressionName or a ReferenceType — neither a method invocation nor a
          // string literal — so these edges named something the language cannot
          // declare. They survived the production path: pool-worker's
          // `filterNoiseRelationships` bans `{}`, backticks, angle brackets and
          // newlines in a target leaf, and a call's text carries none of them.
          //
          // MEASURED receiver node types over every `method_reference` in the
          // corpus (1,117 nodes, 306 files): identifier 1,000, field_access 68,
          // this 25, method_invocation 13, generic_type 9, string_literal 2.
          // The two shapes that cannot be a name are named here rather than
          // pattern-matched, and `identifier` — the shape the differential's
          // `references:getStatus:String` oracle already audits — is left exactly
          // as it was, so an audited behaviour does not move.
          const recvType = recv.type
          const recvName =
            recvType === "type_identifier" || recvType === "identifier"
              ? recv.text
              : recvType === "scoped_type_identifier" || recvType === "generic_type" || recvType === "field_access"
                ? this.extractJavaTypeBaseName(recv)
                : null
          // this::m / super::m are instance-receiver method refs — the receiver
          // is the enclosing instance, not a named type; int[]::new is a
          // primitive-array constructor ref. Neither references a TYPE symbol
          // (probe 2026-09-08: m->this and m->int[] were noise edges).
          const isKeywordReceiver = recvName === "this" || recvName === "super"
          const isArrayTypeRef = recv.type === "array_type" || recv.text.endsWith("[]")
          // `Outer.this::m` (JLS 15.8.4) parses as a `field_access` whose text
          // ends in `.this`. Its LEAF is the keyword, not a name, and the keyword
          // is in pool-worker's NOISE_TARGETS — so the row was already being
          // discarded on the way to the index while the analyzer still published
          // it. `StandardTable.this` twice in guava's StandardTable.java (L808,
          // L883) is the measured population.
          const isQualifiedThis = recvName !== null && (recvName === "this" || recvName.endsWith(".this"))
          if (recvName && !isKeywordReceiver && !isArrayTypeRef && !isQualifiedThis && this.isJavaNameShape(recvName)) {
            relationships.push({
              source: refSource,
              target: recvName,
              type: ASTEngine.RelationshipType.References,
              confidence: 0.9,
              // M59 (#825): the referenced type is named by the receiver.
              ...this.lineField(recv, node),
              metadata: { relationshipType: "method_reference_receiver", javaCallExpression: node.text },
            })
          }
        }
        if (kids.length >= 2) {
          relationships.push({
            source: refSource,
            target: kids[kids.length - 1].text,
            type: ASTEngine.RelationshipType.Calls,
            confidence: 0.8,
            // M59 (#825): the referenced method is named by its own node.
            ...this.lineField(kids[kids.length - 1], node),
            metadata: { javaCallExpression: node.text },
          })
        }
      }

      else if (type === "switch_label") {
        // JLS 14.30.2: type patterns (`case String t -> ...`) reference the
        // pattern's type. Constant/default labels carry no type and are
        // correctly skipped.
        const pat = this.findChildByType(node, "pattern")
        if (pat) {
          const tp = this.findChildByType(pat, "type_pattern") || pat
          const tnode =
            this.findChildByType(tp, "type_identifier") ||
            this.findChildByType(tp, "generic_type") ||
            this.findChildByType(tp, "scoped_type_identifier")
          if (tnode) {
            const typeName = tnode.type === "type_identifier" ? tnode.text : this.extractJavaTypeBaseName(tnode)
            if (typeName) {
              relationships.push({
                source: parentContext?.name || parentContext?.symbolRef?.name || "global",
                target: typeName,
                type: ASTEngine.RelationshipType.References,
                confidence: 0.95,
                // M59 (#825): the case pattern's type is named by its node.
                ...this.lineField(tnode, node),
                metadata: { relationshipType: "switch_pattern" },
              })
            }
          }
        }
      }

      else if (
        type === "local_variable_declaration" ||
        type === "formal_parameter" ||
        type === "spread_parameter" ||
        type === "catch_formal_parameter" ||
        // JD-J10 (M60 java deep review, 2026-09-27): two MORE declared-variable
        // positions were missing, so the branch above did not implement the rule
        // its own comment states. Both name a type in a declaration:
        //   `for (Widget b : xs)`      JLS 14.14 — the for-each variable
        //   `try (Widget w = open())`  JLS 14.20.3 — a try-with-resources
        // Both are `enhanced_for_statement` and `resource` in this grammar, and
        // NEITHER was in the list, so neither emitted a References edge.
        //
        // Found by turning `references` comparable for the first time (JD-J3):
        // the truth derives the for-each loop type, the analyzer had no edge for
        // it, and the differential reported it as MISSING. Verified with controls
        // so the finding could not be an artifact of the probe — `Widget` in a
        // local, a formal parameter and a catch parameter all emit, and `Widget`
        // appears ONLY in the loop variable and is silently absent. (An earlier
        // probe of mine appeared to show the for-each working; it was wrong —
        // the `Object` it saw came from a `List<Object>` in the method SIGNATURE,
        // emitted as `formal_parameter`. The loop type was missing in both
        // cases. Recording that because the first measurement was the misleading
        // one.)
        type === "enhanced_for_statement" ||
        type === "resource"
      ) {
        // JLS 8.3/14.4/8.4.1: every declared variable references its type.
        // These edges were never emitted before M14 — the corpus oracle only
        // checked imports/inheritance/instantiations, so the entire
        // type-usage graph was silently absent. Generic types contribute
        // both the base and all argument types (Map<String, List<X>> →
        // Map, String, X).
        const typeNode = node.childForFieldName("type") || this.findChildByType(node, "catch_type") || this.findChildByType(node, "type_identifier")
        if (typeNode) {
          for (const { name: t, line } of this.collectJavaTypeNames(typeNode)) {
            // JLS 14.4: `var` is NOT a type — it is reserved type inference
            // with the inferred type unknown at parse level. The cast and
            // record_pattern paths already filtered it; the declared-variable
            // path did not, emitting a bogus `References ->var` edge for every
            // `var x = ...` (probe-verified 2026-09-08).
            if (t === "var") continue
            relationships.push({
              source: parentContext?.name || parentContext?.symbolRef?.name || "global",
              target: t,
              type: ASTEngine.RelationshipType.References,
              confidence: 0.95,
              // M59 (#825): the line the declared TYPE is named on.
              line_number: line,
              metadata: { relationshipType: "declared_type", declaredOn: type },
            })
          }
        }
      }

      else if (type === "annotation" || type === "marker_annotation") {
        // ANNOTATION TYPE REFERENCES (M14 owner ruling 2026-10-18, directed as
        // "annotations produce ZERO relationship rows — a real missing
        // relationship"). An annotation is a TYPE mentioning itself in a
        // declaration position (JLS 9.6 declares an annotation interface; JLS 9.7
        // uses it). The pinned grammar gives it two node types — `marker_annotation`
        // (`@Override`) and `annotation` (`@SuppressWarnings("x")`, the only
        // difference being the argument list) — and until this site existed NEITHER
        // emitted a relationship: the names reached `decorators`/
        // `metadata.annotations` as PAYLOAD only, so the type-usage graph had no
        // edge to the annotation class. Measured by the shared census over a
        // 203-file draw: 1,475 `marker_annotation` + 119 `annotation` nodes, 0
        // relationship rows. Probe on the fixture authored for this site: pre-fix
        // `java/annotation-references` emitted 0 rows carrying `isAnnotation`.
        //
        // THE EDGE. `references` — the type is MENTIONED, and every other type
        // mention in this analyzer is `references` (declared types, casts,
        // instanceof, throws, class literals) — at confidence 0.95 for the
        // declaration's structural spelling, with the line on the annotation NAME
        // (not the statement), the same M59 rule every other site here follows.
        // `annotatedKind` records WHICH declaration carries the annotation, because
        // a class, method, field, parameter, local, type parameter, enum constant
        // and record component are different facts to a consumer and the annotation
        // node alone cannot tell them apart.
        //
        // TARGET SPELLING IS THE WRITTEN SPELLING, not a leaf: `@Override` emits
        // `Override` while `@org.springframework.stereotype.Service` emits the full
        // path — the rule `throws java.sql.SQLException` already follows here (the
        // file wrote the qualifier, so the edge carries it). Truncating to a leaf
        // would be a second spelling of one name and unexplainable by the diff.
        //
        // ONE EDGE PER ANNOTATED DECLARATION, which is why the sources are a LIST:
        // JLS 8.3 makes `@Deprecated int a, b;` annotate BOTH declarators, and a
        // consumer asking "what is annotated with X" must get both fields. A
        // parameter/local/type-parameter has no published symbol, so its annotation
        // is attributed to the declaration that carries it (the enclosing
        // method/constructor/type) — the same attribution this lane already uses
        // for those positions' `declared_type` references.
        const annotationNameNode = this.javaAnnotationNameNode(node)
        if (annotationNameNode) {
          const annotationSources = this.javaAnnotatedDeclarationSources(node, parentContext)
          for (let annotationIdx = 0; annotationIdx < annotationSources.length; annotationIdx++) {
            const annotationSource = annotationSources[annotationIdx]
            relationships.push({
              source: annotationSource.name,
              target: annotationNameNode.text,
              type: ASTEngine.RelationshipType.References,
              confidence: 0.95,
              // M59 (#825): the annotation TYPE is named by its name node — the
              // `@` sigil and an argument list are not the name.
              line_number: annotationNameNode.startPosition.row + 1,
              metadata: {
                relationshipType: "annotation",
                isAnnotation: true,
                annotatedKind: annotationSource.declKind,
                evidenceClass: "structural",
              },
            })
          }
          // JAVA DECORATES — the clause-6 kind the lane's own declaration records as a REAL
          // GAP, not a ruling (`validation/m14/instruments/java/incoming-declaration.json`,
          // `causeRulings.__byKind.decorates.expressibility`: "MEASURED ZERO AND THIS IS A
          // DEFECT, NOT A RULING"). The reference edge above stays: `references` is the type
          // MENTION, `decorates` is the APPLICATION, and the family's decorates contract is
          // source = the DECORATED declaration, target = the decorator name
          // (`src/ast/types.ts` Decorates; Kotlin/Scala/Swift/C# emit the same direction).
          //
          // ONLY ANNOTATIONS THAT DECORATE A NAMED DECLARATION. A type-use annotation
          // (`List<@Nullable String>`) or a parameter annotation has no decorated declaration
          // of its own in Java; the reference edge above attributes it to the carrying
          // declaration, and a `decorates` edge there would claim the annotation is applied to
          // that method/type rather than to a TYPE OCCURRENCE. So the edge is emitted only
          // when the annotation's OWN annotated declaration node is one of the named
          // declaration kinds (class/interface/enum/record/annotation-type/method/ctor/field/
          // enum-constant/compact-ctor/annotation-type-element/module).
          const annotDecl = this.javaAnnotatedDeclarationNode(node)
          const NAMED_DECLARED = new Set([
            "class_declaration", "interface_declaration", "enum_declaration", "record_declaration",
            "annotation_type_declaration", "method_declaration", "constructor_declaration",
            "compact_constructor_declaration", "field_declaration", "constant_declaration",
            "enum_constant", "annotation_type_element_declaration", "module_declaration",
          ])
          if (annotDecl && NAMED_DECLARED.has(annotDecl.type)) {
            for (let annotationIdx = 0; annotationIdx < annotationSources.length; annotationIdx++) {
              const annotationSource = annotationSources[annotationIdx]
              relationships.push({
                source: annotationSource.name,
                target: annotationNameNode.text,
                type: ASTEngine.RelationshipType.Decorates,
                confidence: 1.0,
                line_number: annotationNameNode.startPosition.row + 1,
                metadata: {
                  relationshipType: "annotation_application",
                  isDecorator: true,
                  decoratorName: annotationNameNode.text,
                  decoratedDeclarationKind: annotDecl.type,
                  evidenceClass: "structural",
                },
              })
            }
          }
        }
      }

      else if (type === "type_parameter") {
        // JLS 4.4: a type parameter's BOUNDS are type MENTIONS —
        // `<T extends Number & Comparable<T>>` names Number and Comparable, and
        // until this site existed java emitted NOTHING for them: probe on the
        // pinned grammar, `class Bounds<T extends Number & Comparable<T>, U extends
        // Serializable>` produced 2 references (the import mention only) and ZERO
        // for Number/Comparable/Serializable. `java-completeness.json` G6 had ruled
        // this a declared LIMITATION on the reasoning that bounds are "rarely
        // load-bearing"; the owner ruling of 2026-10-18 ("complete surface") makes
        // the ruling obsolete, and the emission is honest with the label the ten
        // already have — a bound type is a type mention, so `references`, NOT a new
        // relationship kind invented for it.
        //
        // ONE EDGE PER BOUND TYPE: a bound is a TYPE LIST, so `Number &
        // Comparable<T>` is two mentions (plus T inside the argument, which the
        // declared-type walk already publishes for generic arguments — the same
        // consistency rule as `List<T>`). `boundFor` records WHICH type parameter
        // the bound constrains, because a class with three bounded parameters is
        // otherwise indistinguishable from three unrelated references.
        const boundNode = this.findChildByType(node, "type_bound")
        if (boundNode) {
          const paramNameNode =
            node.childForFieldName("name") ||
            this.findChildByType(node, "type_identifier") ||
            this.findChildByType(node, "identifier")
          const boundReadSource = parentContext?.name || parentContext?.symbolRef?.name || "global"
          for (const { name: boundType, line } of this.collectJavaTypeNames(boundNode)) {
            relationships.push({
              source: boundReadSource,
              target: boundType,
              type: ASTEngine.RelationshipType.References,
              confidence: 0.95,
              // M59 (#825): the line the BOUND type is named on.
              line_number: line,
              metadata: {
                relationshipType: "type_parameter_bound",
                ...(paramNameNode ? { boundFor: paramNameNode.text } : {}),
                evidenceClass: "structural",
              },
            })
          }
        }
      }

      else if (type === "throws") {
        // JLS 8.4.4: throws clauses reference each exception type.
        for (let i = 0; i < node.namedChildCount; i++) {
          const child = node.namedChild(i)
          if (!child) continue
          for (const { name: t, line } of this.collectJavaTypeNames(child)) {
            relationships.push({
              source: parentContext?.name || parentContext?.symbolRef?.name || "global",
              target: t,
              type: ASTEngine.RelationshipType.References,
              confidence: 0.95,
              // M59 (#825): the line the THROWN type is named on.
              line_number: line,
              metadata: { relationshipType: "throws_type" },
            })
          }
        }
      }

      if (type === "identifier") {
         // Pattern-shape detection is a TYPE-DECLARATION signal: Singleton /
         // *Factory / *Builder name a design pattern when they name a TYPE.
         // Pre-fix every identifier node fed this check, so a local variable
         // `myFactory` or a method `buildFactory()` set the file's factory
         // pattern (probe-verified 2026-09-08). The name child of a type
         // declaration is a direct identifier whose parent is the declaration.
         const pt = node.parent?.type
         if (
           pt === "class_declaration" || pt === "interface_declaration" ||
           pt === "enum_declaration" || pt === "record_declaration"
         ) {
            const pat = node.text.endsWith("Factory") ? "factory" : node.text === "Singleton" ? "singleton" : node.text.endsWith("Builder") ? "builder" : null
            if (pat) patterns[pat] = true
         }
      }

      if (pushedScope) {
        stack.push({ node, parentContext: newContext, isExit: true })
      }

      // JAVA-R-A-005 (review 2026-12-26): an anonymous `new Foo(args) { ... }` pushes the
      // anonymous scope at the object_creation node. Its ARGUMENT LIST is evaluated in the
      // ENCLOSING declaration (JLS 15.9.5), so children other than the class body keep the
      // PREVIOUS context; only the class body gets the anonymous scope.
      let anonBodyChild: Node | null = null
      if (
        type === "object_creation_expression" &&
        newContext !== parentContext &&
        newContext &&
        newContext.name.startsWith("anonymous_")
      ) {
        anonBodyChild = this.findChildByType(node, "class_body")
      }
      for (let i = node.namedChildCount - 1; i >= 0; i--) {
        const child = node.namedChild(i)
        if (child) {
          // identity compare by span: wrapper Nodes are not guaranteed to be ===
          const isAnonBody =
            anonBodyChild !== null &&
            child.startIndex === anonBodyChild.startIndex &&
            child.endIndex === anonBodyChild.endIndex
          const childContext = anonBodyChild && !isAnonBody ? parentContext : newContext
          stack.push({ node: child, parentContext: childContext })
        }
      }
    }

    this.resolveOverrides(overrideTasks, classHierarchy, symbolMap, relationships, context?.overrideCompanion, methodsByOwner, overrideParents, receiverTypes.importSinglePaths)

    // Rewrite import-reference sources from the package name to the file's
    // primary type (the first top-level type declared). Imports precede the
    // type declaration in source order, so this post-pass is required to give
    // references a symbol identity instead of a package identity.
    const primaryType = symbols.find((s) => {
      if (s.ownerName || s.scope) return false
      return s.kind === ASTEngine.SymbolKind.Class ||
             s.kind === ASTEngine.SymbolKind.Interface ||
             s.kind === ASTEngine.SymbolKind.Enum
    })
    if (primaryType) {
      for (const rel of relationships) {
        // BOTH the `references` mention and the `imports` dependency are
        // re-sourced. The `imports` half was left out of this post-pass when the
        // edge kind was added, and the census caught it immediately: 2,167 of 2,167
        // `imports` edges on a 200-file draw had a source that binds to no symbol of
        // the file, against 0 of 8,909 `references` edges on the same draw. An
        // edge whose SOURCE is a package string enters the graph through a node
        // nothing can traverse, which is the same reason the mention needed
        // rewriting in the first place.
        // FILE-LEVEL ROWS ARE EXEMPT, and that is the whole point of them: the
        // file-level dependency names the PACKAGE precisely so that its source
        // resolves to no symbol in the file, which is what makes
        // parallel-indexer write `source_external` (the file path) and leave
        // `source_symbol_id` NULL — the shape `bb_graph`'s per-file dependency
        // query requires (`source_symbol_id IS NULL AND target_symbol_id IS NULL
        // AND source_external = <file>`). Rewriting the source to the primary type
        // resolved it to a symbol and the edge stopped answering the question it
        // exists for. Measured: java/import-dependency-edges pins the package
        // source (`com.acme.app`) on every `*_import` row; groovy folded to the
        // identical rule for the identical reason.
        //
        // The MENTION keeps the rewrite: `references` (and the 1.0
        // `import_declaration` dependency row, which carries no `fileLevel`) name a
        // dotted path a reader resolves against the importing file's own type, and
        // a source that binds to no symbol in the file is an edge nothing can
        // traverse. So both labels answer their own question.
        const isFileLevel = (rel.metadata ?? {}).fileLevel === true
        if (!isFileLevel &&
          (rel.type === ASTEngine.RelationshipType.References || rel.type === ASTEngine.RelationshipType.Imports)
          && (rel.source === currentPackage || rel.source === "root")) {
          rel.source = primaryType.name
          continue
        }
        // The 1.0 `imports` edge from an import declaration rides the same
        // rewrite, gated on `isJavaImport` so it can never capture a JPMS
        // `requires` edge whose module name happens to equal the package (a
        // module-info.java has no package, and a file with both is possible).
        if (
          !isFileLevel &&
          rel.type === ASTEngine.RelationshipType.Imports &&
          (rel.metadata ?? {}).isJavaImport === true &&
          (rel.source === currentPackage || rel.source === "root")
        ) {
          rel.source = primaryType.name
        }
      }
    }

    const finalFrameworks: string[] = []
    for (const k in frameworks) finalFrameworks.push(k)
    const finalPatterns: string[] = []
    for (const k in patterns) finalPatterns.push(k)
    
    let hasSpring = false
    for (let i = 0; i < finalFrameworks.length; i++) {
       if (finalFrameworks[i] === "spring") { hasSpring = true; break; }
    }
    
    if (hasSpring) {
      let hasSpringCore = false
      for (let i = 0; i < symbols.length; i++) {
         if (this.hasJavaAnnotation(symbols[i], "Service") || this.hasJavaAnnotation(symbols[i], "Repository") || this.hasJavaAnnotation(symbols[i], "Component")) {
             hasSpringCore = true; break;
         }
      }
      if (hasSpringCore) finalFrameworks.push("spring_core")
    }

    // Add Contains relationships: owner → owned symbols
    for (const s of symbols) {
      const _owner = s.ownerName || s.scope
      if (_owner) {
        // JD-J13 (M60 java deep review, 2026-09-27): a PHANTOM member is
        // synthesized, not declared. lombok `@Getter`/`@Setter` on a field
        // manufactures `getX`/`setX`; Spring-Data repository methods carry the
        // INTERFACE's range. Neither name is written anywhere in the file, so a
        // containment edge naming one states a certainty the source does not
        // contain — and this analyzer already knows it, which is what makes the
        // confidence the odd one out: the line is omitted for a phantom (the
        // code below says so, and #823 forbids inventing one) while the edge
        // still claimed 1.0.
        //
        // Measured on grails-core, where `@Setter @Getter @Entity class
        // FirstTable { Long id; String name; SecondTable secondTable; }` yields
        // SIX such edges — getId, setId, getName, setName, getSecondTable,
        // setSecondTable — all `isPhantom: true`, all line-less, all at
        // confidence 1.0. They surfaced only once `contains` became comparable
        // (JD-J4): the differential counted them as FABRICATIONS, because a
        // language-derived containment oracle cannot state a member that is not
        // declared, and being right about that is the oracle's whole job.
        //
        // Third instance of one defect shape in this review — an inference
        // published as a certainty — after `mapped_table`/`mapped_column` and
        // after javascript's `<module>:*` import targets. Same fix each time:
        // keep the edge (the containment is real and useful), mark it, and
        // demote below the fabrication threshold so it reads as declared
        // suspicion and a consumer can filter on it.
        const isPhantomMember = s.metadata?.isPhantom === true
        relationships.push({
          source: _owner,
          target: s.name,
          type: ASTEngine.RelationshipType.Contains,
          confidence: isPhantomMember ? 0.6 : 1.0,
          // M59 (#825): a containment edge has no call site, but it does have a
          // navigable one — the member's own declaration line, taken from the
          // symbol so the edge and the symbol cannot disagree. Omitted, never
          // zeroed, when the symbol has no line (#820/#821).
          //
          // A SYNTHESISED member has no declaration at all: java's phantoms
          // (Spring-Data repository methods carry the INTERFACE's range, lombok
          // getters/setters carry the FIELD's) name methods that are written
          // nowhere in the source, so the class/field line can never be the site
          // of the name. Same contract and same reasoning as kotlin's data-class
          // phantoms — the line is omitted, not guessed.
          ...(s.metadata?.isPhantom !== true && s.range?.startLine ? { line_number: s.range.startLine } : {}),
          metadata: { isContained: true, ...(isPhantomMember ? { inferred: true } : {}) },
        })
      }
    }

    // Add Uses relationships for field accesses (this.name, obj.method)
    this.collectFieldAccessUses(rootNode, relationships, symbols, receiverTypes, context?.projectIndex)
    // THE IMPORTED-NAME SEAM (task-17 item 2): a type-shaped target written through a
    // SINGLE-TYPE IMPORT has a qualified name the file already states. Attaching the
    // joined path is additive metadata — the target stays the bare leaf for the
    // differential and the key space — and it is the seam a cross-file resolver needs
    // to bind the row instead of leaving it ambiguous.
    this.attachJavaImportedFrom(relationships, receiverTypes, symbols)
    // LIBRARY-NAMESPACE CITATIONS (Lead ruling 2026-10-19, vocabulary java-platform-libraries):
    // a target whose leading segments name a registry root is claimed through the arbiter's
    // existing `namespace` channel — a CITATION, never a resolution. Subset-only: the list above
    // is copied from `script/m14/citations.ts` and an undeclared root REFUTES.
    this.attachJavaLibraryNamespaceCitations(relationships, symbols, receiverTypes, context?.projectIndex)
    // IMPORTED-BINDING CLAIM (Lead imported-binding claim kind, 2026-10-19): static single-member
    // imports bind names the file uses unqualified; the claim states exactly that and the arbiter
    // verifies it from the run's OWN import evidence published below.
    this.attachJavaImportedBindingClaims(relationships, symbols, receiverTypes, context?.projectIndex)
    // THE EXTERNAL SINGLE-TYPE-IMPORT BINDING CLAIM (java lane, 2026-10-20): the same claim
    // shape the static-import arm proved (391 claims, bindFAIL 0), applied to the OTHER import
    // form java has. `import java.util.List;` binds the simple name `List` (JLS 6.4.1), and the
    // file's own import is the evidence the arbiter verifies the claim against. The analyzer
    // half is the emission below; the arbiter half is the claim kind that already exists.
    this.attachJavaSingleTypeImportBindingClaims(relationships, symbols, receiverTypes, context?.projectIndex)
    // THE RECEIVER-POSITION IMPORT CLAIM (wave-4 review 2026-12-29, JAVA-W4-C-001): a member
    // call/read on a receiver whose declared type is a type this file SINGLE-TYPE-IMPORTS from
    // an EXTERNAL specifier (`import org.eclipse.swt.widgets.Text; Text f; f.getText()`) states
    // `metadata.receiverImport = { specifier, binding }` — the live claim kind JS and Python
    // already emit. It is verified by the arbiter against the file's own import evidence
    // (`importedBindings` + `module` on the imports edge) and lands in bindOK, never resolved.
    this.attachJavaReceiverImportClaims(relationships, symbols, receiverTypes, context?.projectIndex)
    // THE WILDCARD-OWNER CLAIM (wave-6 review 2027-01-01, JAVA-W6-D-001): a receiver whose
    // declared type comes from a TYPE-IMPORT-ON-DEMAND (`import java.util.*;` -> `Map`, `List`)
    // has NO single-type import naming it, so the imported-binding claim has no evidence. JLS
    // 7.5.2 makes the wildcard import put every accessible top-level type of that package in
    // scope, so `import java.util.*` + a `Map` that the JDK catalog lists under `java.util`
    // proves the owner is the JDK type — see `attachJavaWildcardOwnerClaims` for the guards.
    this.attachJavaWildcardOwnerClaims(relationships, symbols, receiverTypes, context?.projectIndex)
    // AMBIGUOUS REFERENCE TARGETS (java lane, 2026-11-17). Run LAST, after every pass
    // that reads a target's spelling, so nothing above sees a rewritten name. A bare
    // reference to a type whose SIMPLE NAME the project declares more than once is the
    // largest addressable slice of this lane's ambiguity, and the same compilation-unit
    // evidence that settles heritage clauses settles it: a single-type import
    // (JLS 7.5.1) or the file's own package (JLS 6.5.5). Only bare targets are
    // considered, only when a COMPLETE index says the name really is ambiguous, never
    // when this file declares it, and only to a path the project key space holds.
    this.attachJavaDisambiguatedReferenceTargets(relationships, symbols, currentPackage, receiverTypes, context?.projectIndex)

    for (let i = 0; i < symbols.length; i++) {
      const s = symbols[i]
      // JAD3 (REVERSED, M49 JVM-closure exports-family ruling — see
      // reviews/jvm-closure-audit.md and reviews/regex-policy.md sibling):
      // exports are **importable units** — top-level types ONLY. Java imports
      // types and static members, never bare member names: a member export
      // cannot identify its provider (two overloads emitted ["Svc","greet","greet"]
      // — probe-pinned), while membership is already fully carried by Contains
      // edges (Svc->save). The member-export half of JAD3 is hereby removed; the
      // interface-member intent lives in Contains, which emits for interfaces
      // identically.
      //
      // EXPORTS_JAVA2: the guard is now the grammar's node type, NOT `!s.ownerName`
      // alone, and the reason is measured rather than argued.
      //
      // `!s.ownerName` was doing two jobs — "is top-level" and "is a type" — and
      // the second job fails on a real corpus. Walking all 3,275 java-lib files
      // through the production path, 60 symbols carry NO ownerName while not being
      // a top-level type declaration: every one is a `method_declaration`, in 2
      // files. Both are overload blocks whose methods the single-pass scope stack
      // loses the owner for. `!s.ownerName` admits all 60, the name-dedupe below
      // collapses them to 14 distinct names, and the export surface then publishes
      // 14 METHODS as importable units — `com.google.common.base -> checkNotNull`,
      // `-> checkElementIndex`, `-> badPositionIndex` and 11 more, measured by the
      // lane's own oracle at 14 false positives against 0 false negatives.
      //
      // That is a fabricated edge: JLS 7.6 makes importability a property of a
      // top-level TYPE, and `import com.google.common.base.checkNotNull` does not
      // compile. A member name cannot identify its provider, which is the reason
      // the M49 ruling gave.
      //
      // `metadata.nodeType` is the grammar's own node type, so the test asks the
      // tree what kind of declaration this is rather than inferring it from a
      // scope attribute that a second bug can erase. It is the same reason the
      // lane's other type tests read node types.
      //
      // BOTH halves are required and dropping either is a measured defect:
      // nodeType alone publishes every NESTED type (measured: 479 exports edges
      // against the oracle's 294 at 300 files, i.e. +185, every one of them a
      // type with an owner — `Api.Nested` and every member type in the corpus),
      // and `!s.ownerName` alone publishes the 60 owner-less methods above. The
      // export set is "top-level AND a type declaration", which is what JLS 7.6
      // says and neither attribute can say alone.
      const exportNodeType = String(s.metadata?.nodeType ?? "")
      const isTopLevelTypeDecl =
        exportNodeType === "class_declaration" ||
        exportNodeType === "interface_declaration" ||
        exportNodeType === "enum_declaration" ||
        exportNodeType === "record_declaration" ||
        exportNodeType === "annotation_type_declaration" ||
        // JLS 7.7 — a MODULE is an importable unit too, named by another
        // module's `requires M` clause: `module com.example.widget` is written
        // once, in this file, and that is the name a `requires` directive binds.
        // java/module-exports-jpms pins it in `exports[]` with `kind: module`.
        // (The module symbol carries no package, so the export-EDGE post-pass
        // below declines it — `exportsWithNoPackage` — rather than fabricating a
        // `package -> module` row; the Namespace symbols it owns are members and
        // ride `contains`.)
        exportNodeType === "module_declaration"
      if (!s.metadata?.isPhantom && !s.ownerName && isTopLevelTypeDecl) {
        exports.push({ name: s.name, kind: s.kind, range: s.range, visibility: s.visibility })
      }
    }

    // EXPORTS-JAVA2 (M14 ontology, 2026-10-05): the export SET above becomes an
    // export EDGE. Read FROM the array, never recomputed — a second predicate
    // would be a second answer, and the day the two disagreed this lane would
    // publish an export set contradicting its own export list. That is the go
    // lane's PHASE-5b reasoning (real-go-analyzer.ts:392-405) and r's
    // (real-r-analyzer.ts:307-320), both of which exist because the identical
    // gap cost each of them the question the edge is for.
    //
    // WHAT WAS MEASURED BEFORE THIS WAS WRITTEN. Over java-lib's 3,275 .java
    // files the `exports[]` channel held 3,289 entries in 3,227 files, and
    // `exports` appeared on the RELATIONSHIP channel **0** times — the only
    // emission site (real-java-analyzer.ts:679, the Spring-MVC route branch)
    // needs an annotation Guava does not have. Worse, nothing persists
    // `result.exports`: grep for a reader finds engine.ts:1801 (a pass-through)
    // and no read at all in parallel-indexer.ts, the only writer of
    // brain_relationship. So the surface existed in the parse result and in no
    // edge, in no table, and in no graph. `firing-check-v2` reported java as
    // silent on `exports`, and it was right to: the type did not fire.
    //
    // WHY A CONFIDENCE TIER AND NOT ONE FLAT 1.0. An `exports` edge asserts
    // IMPORTABILITY, and Java's rule for a top-level type is `public`
    // (JLS 6.5.5.1, 7.6): a package-private top-level type is bindable only
    // inside its own package, so publishing it as a 1.0 export asserts something
    // the language does not. Measured on this corpus the export set is
    // `public` 2,565 / no visibility modifier 718 / `private` 6 — so 21.8% of
    // the set would have been a fabricated 1.0. The public subset is the 1.0
    // edge; the rest is published at 0.6 with a machine-readable reason code,
    // which puts it below the 0.7 `patterns.ts` fabrication threshold exactly
    // as the 0.5 override-guess tier does. Both tiers are measured live on this
    // corpus, so neither is a dead branch.
    //
    // `private` cannot occur on a top-level type in compilable Java; the 6
    // occurrences are recorded in the census ledger
    // (docs/analyzers/java-ontology-census.md) rather than papered over.
    //
    // SOURCE IS THE PACKAGE, which is what owns a top-level type. Measured: 0 of
    // the 3,227 files carrying an export set declare no package, so this is
    // available for every one of them — and when a file has no package there is
    // nothing truthful to name, so NO edge is emitted and the count is
    // accumulated in `exportsWithNoPackage` for the caller rather than
    // fabricated.
    //
    // NO REGEX. `splitByChar` is the file's own delimiter walk.
    let exportsWithNoPackage = 0
    if (exports.length > 0) {
      const exported = new Set<string>()
      for (let i = 0; i < exports.length; i++) {
        const e = exports[i]
        const target = e.name
        if (!target) continue
        if (exported.has(target)) continue // name-first-wins: a duplicate cannot identify its provider
        exported.add(target)
        const isPublic = e.visibility === "public"
        if (!currentPackage) { exportsWithNoPackage++; continue }
        relationships.push({
          source: currentPackage,
          target,
          type: ASTEngine.RelationshipType.Exports,
          confidence: isPublic ? 1.0 : 0.6,
          // M59 (#825): the exported DECLARATION's own line — the name is
          // written there, not at whatever construct encloses it. Absent rather
          // than 0 when the symbol carried no range (#823).
          ...(e.range?.startLine ? { line_number: e.range.startLine } : {}),
          metadata: {
            relationshipType: "java_exportable_unit",
            exportForm: isPublic ? "public_top_level_type" : "package_private_top_level_type",
            ...(isPublic ? {} : { reasonCode: "package_private_top_level_type" }),
            // The folded site's keys (see the note at the type-declaration
            // branch, where this edge used to be emitted a second time).
            //
            // `isJavaExport` is TRUE only on the importable tier: JLS 7.6 makes a
            // PUBLIC top-level type importable from another package, while a
            // package-private one is reachable by name only from its own package
            // (JLS 6.6.1) — which is exactly the claim the 0.6 tier and its
            // `reasonCode` discount, and marking it as an export outright would
            // assert the stronger fact.
            ...(isPublic ? { isJavaExport: true } : {}),
            kind: String(e.kind ?? ""),
            // The join key, stated because it is not obvious: an `exports` edge is
            // `package -> simpleName`, so `source + "." + target` reconstructs the
            // dotted path an `imports` edge targets and the two labels meet without
            // a resolver.
            dottedName: `${currentPackage}.${target}`,
          },
        })
      }
    }
    this.classifyEvidenceTier(relationships)
    // M14 incoming: mark the targets this file CANNOT bind to a declaration here, so the
    // incoming gate counts them as a declared exception instead of an unresolved edge. Same
    // principle as the typescript lane's marker (real-typescript-analyzer.ts:4030), on a Java
    // vocabulary and with a narrower proof set — see the method for what is NOT marked.
    this.markExternalTargets(relationships, symbols, imports, context)

    return {
      symbols,
      relationships,
      imports,
      exports,
      errors,
      metadata: {
        // +1 base: the walk above counts raw decision points; the stored
        // metric is textbook cyclomatic complexity (family contract).
        complexity: cyclomaticComplexity + 1,
        linesOfCode: content.split("\n").length,
        cyclomaticComplexity: cyclomaticComplexity + 1,
        // Deterministic single-framework pick (hygiene 2026-09-08): the old
        // finalFrameworks[0] depended on import ORDER. Fixed priority list,
        // alphabetical tiebreak — same file always reports the same value.
        framework: pickJavaFramework(finalFrameworks),
        patterns: finalPatterns,
currentPackage,
        // EXPORTS_JAVA2: the JPMS module this file declares ("" when the file is
        // not a module-info.java). Absent means "no module declared"; it never
        // means "a module nobody read" — that distinction is the whole reason the
        // field exists.
        ...(moduleName ? { moduleName } : {}),
        detectedFrameworks: finalFrameworks,
        frameworkPatterns: this.getJavaFrameworkPatterns(finalFrameworks, symbols),
        hasTypeInference: true,
        hasFrameworkIntelligence: true,
        analysisVersion: "4.0.0-java-single-pass-stateless",
      },
    }
  }

  /**
   * M14 #299 - evidence-tier classification for EVERY emitted relationship.
   * Tiers: structural (grammar clauses, conf 1.0) | usage_contextual (calls,
   * field access, companion-apply idioms) | import_based | reference_qualified
   * | inferred (sub-1.0 resolutions). Applied centrally at end of analyze()
   * so no emission site can forget it.
   */
  protected classifyEvidenceTier(relationships: ASTEngine.UniversalRelationship[]): void {
    for (const r of relationships) {
      const md = r.metadata ?? (r.metadata = {})
      if (md.evidenceClass) continue
      const t = String(r.type ?? r.relationshipType ?? "")
      const conf = typeof r.confidence === "number" ? r.confidence : 1
      if (t === "contains" || t === "exports") { md.evidenceClass = "structural"; continue }
      // `imports` (wire value `brain_import`). The shared taxonomy in
      // docs/M14-COMPLETENESS-LEDGER.md Matrix 1c puts it at import_based / 0.9.
      // The JPMS and JLS 7.5 import edges are 1.0 because the grammar hands the
      // module name over directly, and the tier records HOW the edge was read
      // rather than restating the confidence — so a `requires` directive and an
      // `import` statement are both import_based, and the confidence column is
      // where the difference between them is visible.
      if (t === "imports" || t === "brain_import") { md.evidenceClass = "import_based"; continue }
      if (t === "references") {
        // EXPORTS_JAVA2: `isModuleDirective` joins the dependency-declared set.
        // A JPMS directive (`requires java.logging`) is a dependency named in the
        // file by its module specifier, which is the same evidentiary fact as an
        // import path — not a reference qualified by a type. Marked on the new
        // edges only, so every pre-existing `references` edge keeps the tier it
        // already had.
        md.evidenceClass = (md.isJavaImport || md.isGroovyImport || md.isImport || md.isModuleDirective) ? "import_based" : "reference_qualified"
        continue
      }
      if (t === "extends" || t === "implements") {
        md.evidenceClass = conf >= 1 ? "structural" : "inferred"
        continue
      }
      if (t === "overrides") {
        md.evidenceClass = conf >= 1 ? "structural" : conf >= 0.85 ? "usage_contextual" : "inferred"
        continue
      }
      if (t === "instantiates") {
        md.evidenceClass = md.isNew || conf >= 0.9 ? "structural" : "usage_contextual"
        continue
      }
      // EXPORTS_JAVA2: `imports` is a DEPENDENCY the file writes down, so its
      // tier is `import_based` — the same evidentiary fact as the `references`
      // half of the same import, and the tier the shared
      // `evidence_tier.ts` IMPORT_KINDS set and `brain-relationship-enrichment`
      // already expect. Measured before this line: all 38,935 `imports` edges
      // fell through to the catch-all below and were labelled
      // `usage_contextual`, which is the tier for a call inferred from a use
      // site. An import declaration is not inferred from anything.
      if (t === "imports") { md.evidenceClass = "import_based"; continue }
      md.evidenceClass = "usage_contextual"
    }
  }


  /**
   * EXPORTS_JAVA2: one JPMS module-directive edge.
   *
   * `source` is the module that writes the directive and `target` is the name the
   * directive names — a package for `exports`/`opens`, a module for `requires`, a
   * type for `uses`, a service and its implementations for `provides`. The line is
   * the DIRECTIVE's own line, because that is where the name is written; the
   * grammar gives the named target a span inside it, and a `to a, b` list puts
   * every target on the directive's line anyway.
   *
   * Confidence 1.0 and `reasonCode: "module_directive"`: the dependency is
   * written in the file. Nothing here is inferred — the one thing a static reader
   * cannot know (whether the required module is on the module path at compile
   * time) is not what this edge claims.
   */
  private pushModuleDirective(
    relationships: ASTEngine.UniversalRelationship[],
    module: string,
    targetNode: Node,
    role: string,
  ): void {
    const target = targetNode.text
    if (!module || !target) return
    const line = targetNode.startPosition.row >= 0 ? { line_number: targetNode.startPosition.row + 1 } : {}
    // M59 (#825): the line the name is written on — the DIRECTIVE's line. The
    // directive node is not passed in, so the target node's own start line is
    // used; for every directive shape in the grammar the target is on the
    // directive's line (`to a, b` and `with a, b` included).
    relationships.push({
      source: module,
      target,
      type: ASTEngine.RelationshipType.References,
      confidence: 1.0,
      ...line,
      metadata: {
        relationshipType: role,
        isModuleDirective: true,
        isJavaModuleDirective: true,
        reasonCode: "module_directive",
        moduleName: module,
      },
    })
    // NO `requires` ARM HERE. The JPMS dependency edge (`imports`, labelled
    // `module_requires`) is emitted by emitJavaModuleDeclaration, which reads the
    // `requires_modifier` that decides `transitive` vs `static` — facts this
    // role-table walk cannot see, since it only carries a field name and a role.
    //
    // This function used to carry a `if (role === "requires_module")` arm that
    // pushed a second `imports` row labelled `module_requires_dependency`. With
    // both paths live, every `requires` directive produced two `imports` rows for
    // one declaration, and the two disagreed about the modifier: the arm below
    // hard-coded transitiveness from the FIELD, so `requires static java.sql` was
    // published as a transitive dependency at 1.0. The role table keeps its
    // `requires_module_directive` entry because the shape registry is also the
    // grammar's own documentation of what these directives look like; nothing
    // dispatches on it any more.
  }

  private findChild(node: Node, predicate: (child: Node) => boolean): Node | null {
      for (let i = 0; i < node.childCount; i++) {
        const child = node.child(i);
        if (child && predicate(child)) return child;
      }
      return null;
    }
  
  private resolveOverrides(
    tasks: JavaOverrideTask[],
    classHierarchy: Map<string, string[]>,
    symbolMap: Map<string, ASTEngine.UniversalSymbol>,
    relationships: ASTEngine.UniversalRelationship[],
    companion: Map<string, Set<string>> | undefined,
    methodsByOwner: Map<string, Map<string, ASTEngine.UniversalSymbol[]>>,
    overrideParents: Map<string, JavaOverrideParent[]>,
    singleTypeImports: ReadonlyMap<string, string>,
  ) {
    // PERF (review 2026-09-08, claim 11): the suffix index is built ONCE per
    // file (O(C)) instead of per task (was O(T·C)); the BFS below uses an
    // index cursor instead of queue.shift() (O(1) vs O(N) per dequeue).
    let suffixIndex: Map<string, string[]> | null = null
    // Resolve an in-file parent relative to the type writing its heritage
    // clause. A same-named nested class elsewhere is not an ancestor.
    // Unknown ambiguous parents do not become guessed override targets.
    // The first dot is NOT the top-level boundary in named packages.
    // Walk actual declared type owners until only the package remains.
    const enclosingTopLevel = (fqn: string): string => {
      let owner = fqn
      while (true) {
        const dot = owner.lastIndexOf(".")
        if (dot < 0) return owner
        const enclosing = owner.slice(0, dot)
        if (!classHierarchy.has(enclosing)) return owner
        owner = enclosing
      }
    }
    const candidateVisible = (candidate: string, fromOwner: string): boolean => {
      const sym = symbolMap.get(candidate)
      if (!sym || sym.visibility !== "private") return true
      const dot = candidate.lastIndexOf(".")
      if (dot < 0) return false
      const declaringType = candidate.slice(0, dot)
      return enclosingTopLevel(declaringType) === enclosingTopLevel(fromOwner)
    }
    const parentCandidates = (fromOwner: string, written: string): { matches: string[]; ambiguous: boolean; rejectedInaccessible: boolean } => {
      const knownParent = (candidate: string) => candidateVisible(candidate, fromOwner)
        ? { matches: [candidate], ambiguous: false, rejectedInaccessible: false }
        : { matches: [], ambiguous: false, rejectedInaccessible: true }
      let scope = fromOwner
      while (scope.lastIndexOf(".") !== -1) {
        scope = scope.slice(0, scope.lastIndexOf("."))
        const local = `${scope}.${written}`
        if (classHierarchy.has(local)) return knownParent(local)
      }
      if (classHierarchy.has(written)) return knownParent(written)
      // JLS 7.5.1: a single-type import also binds the leading name of
      // a QUALIFIED member type (Map.Entry under import java.util.Map).
      // Lexically enclosing declarations still take priority above. Never
      // suffix-match another class's Map.Entry when Map comes from an import.
      const firstDot = written.indexOf(".")
      const importedHead = firstDot === -1 ? written : written.slice(0, firstDot)
      const imported = singleTypeImports.get(importedHead)
      if (imported) {
        const resolvedName = imported + (firstDot === -1 ? "" : written.slice(firstDot))
        return classHierarchy.has(resolvedName)
          ? knownParent(resolvedName)
          : { matches: [], ambiguous: false, rejectedInaccessible: false }
      }
      const leaf = written.slice(written.lastIndexOf(".") + 1)
      const matches = (suffixIndex?.get(leaf) ?? []).filter(fqn => fqn.endsWith(`.${written}`))
      // A unique spelling is not proof of visibility. A member type inside
      // another class can be inherited, but a coincidental matching leaf
      // cannot be borrowed from that class. Prove an inherited owner through
      // this file's declared hierarchy, or abstain.
      const resolveDeclaredParent = (owner: string, name: string): string | undefined => {
        let scope = owner
        while (scope.lastIndexOf(".") !== -1) {
          scope = scope.slice(0, scope.lastIndexOf("."))
          const local = `${scope}.${name}`
          if (classHierarchy.has(local)) return local
        }
        if (classHierarchy.has(name)) return name
        const dot = name.indexOf(".")
        const importedName = dot === -1 ? name : name.slice(0, dot)
        const imported = singleTypeImports.get(importedName)
        if (imported) {
          const resolved = imported + (dot === -1 ? "" : name.slice(dot))
          if (classHierarchy.has(resolved)) return resolved
        }
        return undefined
      }
      const inheritedMemberOwner = (candidate: string): boolean => {
        const dot = candidate.lastIndexOf(".")
        if (dot < 0) return false
        const declaringType = candidate.slice(0, dot)
        const queue: string[] = []
        let scope = fromOwner
        while (scope.length > 0) {
          if (classHierarchy.has(scope)) queue.push(scope)
          const lastDot = scope.lastIndexOf(".")
          if (lastDot < 0) break
          scope = scope.slice(0, lastDot)
        }
        const visited = new Set<string>()
        for (let head = 0; head < queue.length; head++) {
          const owner = queue[head]
          if (visited.has(owner)) continue
          visited.add(owner)
          // An inherited member type may itself qualify another nested type.
          // For "InnerBase.Deep", reaching Ancestor proves its declared
          // "Ancestor.InnerBase.Deep" is accessible through that hierarchy,
          // even though Ancestor.InnerBase was not a BFS vertex.
          if (owner === declaringType || candidate === `${owner}.${written}`) {
            // A bare private member type is never inherited, even when the
            // child resides in the same nest. Qualified access is different:
            // a private nested type may be named through an accessible
            // qualifier inside its enclosing top-level class.
            if (written.indexOf(".") === -1 && symbolMap.get(candidate)?.visibility === "private") return false
            return candidateVisible(candidate, fromOwner)
          }
          for (const base of classHierarchy.get(owner) ?? []) {
            const resolved = resolveDeclaredParent(owner, base)
            if (resolved && !visited.has(resolved)) queue.push(resolved)
          }
        }
        return false
      }
      const reachable = matches.filter(inheritedMemberOwner)
      // rejectedInaccessible: candidates exist in the file but were all
      // rejected by inheritedMemberOwner (e.g. private member type not
      // visible from this context). Distinct from "no candidates at all"
      // so the caller does not fall through to first-parent-guess.
      const rejectedInaccessible = matches.length > 0 && reachable.length === 0
      return reachable.length === 1
        ? { matches: reachable, ambiguous: false, rejectedInaccessible: false }
        : { matches: [], ambiguous: reachable.length > 1, rejectedInaccessible }
    }
    for (let taskIdx = 0; taskIdx < tasks.length; taskIdx++) { const task = tasks[taskIdx]
      let targetFqn: string | null = null
      // JAVA-R-A-007: the JDK declaring type for an implicit superclass override
      // (java.lang.Record / java.lang.Enum / java.lang.Object).
      let implicitDeclaringTypeForRow: string | null = null
      // Confidence reflects EVIDENCE TIER, and it is consumed downstream
      // (patterns.ts filters relationships at >= 0.7): pass 1 is an exact
      // in-file signature match, pass 2 uses project-level companion
      // evidence, pass 3 is a guess — the first hierarchy parent, which may
      // not even declare the method. Guesses at confidence 1.0 were
      // indistinguishable from verified overrides in pattern analysis.
      let confidence = 1.0
      let reasonCode = "exact-in-file"

      // Pass 1: exact-signature BFS over the hierarchy (in-file declarations;
      // works without any project context).
      // M37.21 #610 (user-suspect wave, clojure PersistentTreeMap finding):
      // classHierarchy is keyed by FQN but inheritance parents are stored as
      // BARE leaf names, so hop-1 resolved through symbolMap's bare
      // localOwnerPrefix aliases while hop-2+ looked up classHierarchy with
      // the bare name and missed — nested-class chains (BlackVal extends
      // Black extends Node) silently lost overrides whose declaring ancestor
      // sat two+ levels up (val/left/right on Node). Resolve parent names
      // against the enclosing lexical scopes before considering an in-file
      // suffix. A matching method on an unrelated nested class is not evidence
      // of inheritance. The BFS still checks accessible (non-private,
      // non-static) ancestor method signatures in hierarchy order.
      // PERF (review 2026-09-08): suffixIndex is hoisted above the task loop.
      if (!suffixIndex) {
        suffixIndex = new Map<string, string[]>()
        for (const fqn of classHierarchy.keys()) {
          const bare = fqn.slice(fqn.lastIndexOf(".") + 1)
          const arr = suffixIndex.get(bare)
          if (arr) arr.push(fqn)
          else suffixIndex.set(bare, [fqn])
        }
      }
      const parentsOf = (owner: string): JavaOverrideParent[] =>
        overrideParents.get(owner) ?? (classHierarchy.get(owner) ?? []).map(name => ({ name, typeArguments: [] }))
      const queue = parentsOf(task.ownerFqn).map(parent => ({
        parent, fromOwner: task.ownerFqn, bindings: new Map() as JavaTypeBindings,
      }))
      const seen = new Set<string>()
      const unresolvedParents = new Set<string>()
      let head = 0
      while (head < queue.length && !targetFqn) {
        const { parent, fromOwner, bindings: childBindings } = queue[head++]
        const { matches: candidates, ambiguous, rejectedInaccessible } = parentCandidates(fromOwner, parent.name)
        // An ambiguous in-file parent is not evidence of an external parent.
        // Candidates rejected due to inaccessibility (e.g. private member type)
        // must not fall through to first-parent-guess either.
        if (task.explicit && parent.name && candidates.length === 0 && !ambiguous && !rejectedInaccessible) {
          unresolvedParents.add(parent.name)
        }
        for (const cand of candidates) {
          // Valid Java hierarchies cannot inherit conflicting instantiations.
          // Key by declaration to bound the walk on malformed, cyclic source.
          if (seen.has(cand)) continue
          seen.add(cand)
          const variables = symbolMap.get(cand)?.genericParameters ?? []
          const bindings = new Map<string, string | undefined>()
          for (const [i, variable] of variables.entries()) {
            const arg = parent.typeArguments[i]
            bindings.set(variable, candidates.length === 1 && arg !== undefined ? substituteJavaType(arg, childBindings) : undefined)
          }
          const potentialTargetFqn = `${cand}.${task.methodName}${task.signature}`
          const baseSym = symbolMap.get(potentialTargetFqn)
          // A literal signature match is not sufficient when a method has
          // its own generic scope: its bounds and alpha-equivalent variables
          // must go through the structured method-generic check below.
          if (variables.length === 0 && baseSym && baseSym.visibility !== "private" &&
              !baseSym.isStatic && !(baseSym.genericParameters?.length) &&
              !(task.methodTypeParameters?.length)) {
            targetFqn = potentialTargetFqn
            break
          }
          for (const member of methodsByOwner.get(cand)?.get(task.methodName) ?? []) {
            // A non-generic declaring TYPE may still declare generic METHODS.
            // The check below handles both class-generic substitution and
            // method-generic alpha-equivalence; neither requires class variables.
            if (member.visibility === "private" || member.isStatic) continue
            // Method-generic variables have their own alpha-equivalent scope.
            // Never infer equality of bounded methods from parameter names.
            const baseVars = member.genericParameters ?? []
            const childVars = task.methodTypeParameters ?? []
            if (baseVars.length || childVars.length) {
              if (!baseVars.length || baseVars.length !== childVars.length ||
                  !task.unboundedMethodTypeParameters ||
                  member.metadata?.javaUnboundedMethodTypeParameters !== true) continue
              const classBindings = new Map(bindings)
              const methodBindings = new Map<string, string>()
              for (let i = 0; i < baseVars.length; i++) {
                classBindings.delete(baseVars[i]) // method declaration shadows class variable
                methodBindings.set(baseVars[i], childVars[i])
              }
              const original = (member.parameters ?? []).map(p => p.type ?? "unknown")
              const afterClass = original.map(type => substituteJavaType(type, classBindings))
              if (afterClass.includes(undefined)) continue
              const normalized = afterClass.map(type => substituteJavaType(type!, methodBindings))
              if (normalized.includes(undefined) ||
                  `(${normalized.join(",")})` !== task.signature) continue
              // Covariant returns require an actual subtype proof; this
              // syntax-local path only claims equal return types after the
              // same class and method variable substitutions.
              if (!member.returnType || !task.returnType) continue
              const classReturn = substituteJavaType(member.returnType, classBindings)
              if (classReturn === undefined ||
                  substituteJavaType(classReturn, methodBindings) !== task.returnType) continue
              targetFqn = `${cand}.${task.methodName}(${original.join(",")})`
              confidence = variables.length > 0 ? 0.9 : 1.0
              reasonCode = "generic-method-alpha-equivalence"
              break
            }
            const original = (member.parameters ?? []).map(p => p.type ?? "unknown")
            const resolved = original.map(type => substituteJavaType(type, bindings))
            if (resolved.includes(undefined) || `(${resolved.join(",")})` !== task.signature) continue
            targetFqn = `${cand}.${task.methodName}(${original.join(",")})`
            if (original.some((type, i) => type !== resolved[i])) {
              confidence = 0.9
              reasonCode = "generic-substitution"
            }
            break
          }
          if (targetFqn) break
          for (const ancestor of parentsOf(cand)) queue.push({ parent: ancestor, fromOwner: cand, bindings })
        }
      }

      // java.lang.Object is the implicit direct superclass of an ordinary
      // class without an explicit extends clause (JLS 8.1.4). The tree has
      // no superclass node for it, so the ordinary BFS cannot discover
      // Object.toString()/hashCode(). Keep this narrowly compiler-justified:
      // public instance methods with exact return/parameter signatures,
      // never a similarly named overload or an explicitly derived class.
      if (!targetFqn) {
        const ownerSymbol = symbolMap.get(task.ownerFqn)
        const memberSymbol = symbolMap.get(task.fqn)
        // JAVA-R-A-007 (review 2026-12-26): a RECORD implicitly extends java.lang.Record
        // (JLS 8.10) whose abstract equals/hashCode/toString the record's explicit methods
        // override; an ENUM implicitly extends java.lang.Enum (JLS 8.9), whose toString is
        // the overridable one (equals/hashCode are final there). The guard used to accept
        // only `class_declaration`, so neither construct got its implicit override edge.
        const implicitOwnerKind = ownerSymbol?.metadata?.nodeType
        const implicitDeclaringType =
          implicitOwnerKind === "record_declaration" ? "java.lang.Record"
          : implicitOwnerKind === "enum_declaration" ? "java.lang.Enum"
          : "java.lang.Object"
        const implicitEligible =
          implicitOwnerKind === "class_declaration" ||
          implicitOwnerKind === "record_declaration" ||
          (implicitOwnerKind === "enum_declaration" && task.methodName === "toString")
        if (implicitEligible &&
            ownerSymbol?.metadata?.javaHasExplicitSuperclass === false &&
            memberSymbol?.visibility === "public" && !memberSymbol.isStatic) {
          const isToString =
            task.methodName === "toString" && task.signature === "()" &&
            (task.returnType === "java.lang.String" ||
              (task.returnType === "String" && !singleTypeImports.has("String") && !symbolMap.has("String")))
          const isHashCode = task.methodName === "hashCode" &&
            task.signature === "()" && task.returnType === "int"
          const isEquals = task.methodName === "equals" &&
            (task.signature === "(java.lang.Object)" ||
              (task.signature === "(Object)" && !singleTypeImports.has("Object") && !symbolMap.has("Object"))) &&
            task.returnType === "boolean"
          if (isToString || isHashCode || isEquals) {
            targetFqn = `${implicitDeclaringType}.${task.methodName}${task.signature}`
            implicitDeclaringTypeForRow = implicitDeclaringType
            confidence = 1.0
            reasonCode = "implicit-java-lang-object"
          }
        }
      }

      // The companion stores names only. An explicit annotation supplies the
      // override intent and the companion suggests its external declaring type.
      if (!targetFqn && companion && unresolvedParents.size > 0) {
        const declaring = findDeclaringParent(
          task.methodName,
          [...unresolvedParents],
          companion,
          (t) => classHierarchy.get(t) ?? [],
        )
        if (declaring) {
          targetFqn = `${declaring}.${task.methodName}${task.signature}`
          confidence = 0.65
          reasonCode = "companion-index"
        }
      }

      // Pass 3: deterministic per-file fallback — first hierarchy parent. Only
      // reached when no context was provided or no ancestor declares the
      // method (the true declaring parent is unknowable from this file alone).
      // IMPLICIT (un-annotated) tasks never reach it: guessing an override
      // for `nth(int)` against a base that only has `nth(int, Object)` would
      // fabricate an override that is really an overload (two-corpus finding
      // 2026-09). The explicit @Override annotation asserts intent, so its
      // tasks keep the guess tier.
      const firstUnresolved = unresolvedParents.values().next().value
      if (!targetFqn && firstUnresolved) {
        targetFqn = `${firstUnresolved}.${task.methodName}${task.signature}`
        // Below the patterns.ts default confidenceThreshold (0.7): visible in
        // raw output, but never contaminating thresholded analysis.
        confidence = 0.5
        reasonCode = "first-parent-guess"
      }

      if (targetFqn) {
        // `Owner.method`, with the signature deleted rather than cut: see
        // localEdgeLabel's doctrine. This call site's own history is the reason
        // the rule is shared — the split-at-first-"(" shape it replaced
        // truncated a paren-bearing owner chain (`Child.getInner().
        // anonymous_Inner.foo(String)` -> `Child.getInner`, a WRONG name), and
        // the split-the-last-two-segments shape that fixed that one re-broke
        // on a parameter list carrying a dot (a QUALIFIED or GENERIC parameter
        // type -> `handle.Criterion,…boolean)`, not a name). Neither single cut
        // is right in both directions; deleting balanced groups first is.
        const localSource = localEdgeLabel(task.fqn)
        // THE TARGET IS THE MEMBER NAME, NOT `Owner.member` — restoring the branch's measured
          // fix (`45b879423`) that a file-level take from main reverted. The resolver binds against
          // DECLARATIONS, and a declaration is named by its leaf: measured on this lane, 100% of
          // overrides targets were dotted, 100% had their leaf declared in the edge's own file, and
          // 100% classified `unresolved` (cap-400: 1,182 of 1,194). `localEdgeName` derives the
          // leaf AFTER the paren deletion `localEdgeLabel` performs, so a dotted parameter list
          // cannot be cut into a non-name. The owner is REAL identity and now lives in metadata
          // (`declaringType`), not in a target no declaration can answer to.
        const localTarget = localEdgeName(targetFqn)
        const localQualified = localEdgeLabel(targetFqn)
        // Keep the JDK's canonical owner for implicit Object methods.
        // localEdgeLabel intentionally discards package segments for graph
        // source/target compatibility; the metadata owner must not.
        const declaringType = reasonCode === "implicit-java-lang-object"
          ? (implicitDeclaringTypeForRow ?? "java.lang.Object")
          : localQualified.lastIndexOf(".") > 0
            ? localQualified.slice(0, localQualified.lastIndexOf("."))
            : ""

        relationships.push({
          source: localSource,
          target: localTarget,
          type: ASTEngine.RelationshipType.Overrides,
          confidence,
          // M59 (#825): the override occurs at the OVERRIDING declaration, which
          // the task carries from the node itself. Omitted, never zeroed, when it
          // is somehow absent (#821).
          ...(task.line ? { line_number: task.line } : {}),
          metadata: {
            relationshipType: "method_override",
            isJavaOverride: true,
            reasonCode,
            ...(declaringType ? { declaringType } : {}),
          },
        })
      }
    }
  }

  private processPhantomSymbols(
    scope: any, 
    symbols: ASTEngine.UniversalSymbol[], 
    symbolMap: Map<string, ASTEngine.UniversalSymbol>,
    index: JavaReceiverTypeIndex,
  ) {
    // Derive framework identity from the written import (or a qualified
    // heritage name). A mere JpaRepository/CrudRepository suffix does not
    // identify Spring Data: user code may declare types with those names.
    const springRepositoryPaths = new Set([
      "org.springframework.data.jpa.repository.JpaRepository",
      "org.springframework.data.repository.CrudRepository",
    ])
    const isSpringRepositoryParent = (written: string): boolean => {
      if (springRepositoryPaths.has(written)) return true
      if (written.includes(".")) return false
      return springRepositoryPaths.has(index.importSinglePaths.get(written) ?? "")
    }
    if (scope.isInterface) {
      const isRepo = scope.parents.some((parent: string) => isSpringRepositoryParent(parent))
      if (isRepo) {
        const defaultMethods = ["save", "findById", "findAll", "deleteById", "delete", "count"]
        // Real declarations take precedence over inferred repository members.
        // A redeclaration is a single method, not a second phantom method.
        const body = this.findChildByType(scope.node, "interface_body")
        const declaredMethods = new Set<string>()
        if (body) {
          for (let i = 0; i < body.namedChildCount; i++) {
            const child = body.namedChild(i)
            if (child?.type === "method_declaration") {
              const declaredName = child.childForFieldName("name")
              if (declaredName) declaredMethods.add(declaredName.text)
            }
          }
        }
        for (let j = 0; j < defaultMethods.length; j++) {
          const method = defaultMethods[j]
          // Name-level abstention is conservative for overloads: a missing
          // synthetic overload is safer than duplicating a source declaration.
          if (declaredMethods.has(method)) continue
          const sym = {
            name: method,
            kind: ASTEngine.SymbolKind.Method,
            scope: scope.name,
            ownerName: scope.name,
            ownerKind: ASTEngine.SymbolKind.Interface,
            modifiers: ["phantom", "framework_generated", "spring-data"],
            range: scope.node ? this.nodeToRange(scope.node) : { startLine: 0, startColumn: 0, endLine: 0, endColumn: 0 },
            // Payload consistency (claim 21): the symbolMap key carries the
            // REAL signature (findById(Object), save(Object)) while the symbol
            // payload said parameters:[] — resolution and display disagreed.
            // A phantom method with an arity-carrying key has arity.
            // Spring Data's S, T and ID are NOT universally Object. Keep
            // arity, but do not publish a made-up declared parameter type.
            parameters: method === "findById" || method === "deleteById" || method === "save" || method === "delete" ? [{ name: "entity", isOptional: false }] : [],
            // Generic T/S/ID cannot be honestly reduced to Object. Record
            // return types only where the API contract is exact.
            returnType: method === "count" ? "long" :
              method === "deleteById" || method === "delete" ? "void" : undefined,
            metadata: {
              isPhantom: true,
              javaReturnTypeUnbound: method !== "count" && method !== "deleteById" && method !== "delete",
              javaParameterTypeUnbound: method === "findById" || method === "deleteById" || method === "save" || method === "delete",
            },
          }
          symbols.push(sym)
                    let phantomSig = "()"
          if (method === "findById" || method === "deleteById" || method === "save" || method === "delete") {
             // Unknown generic signature must never collide with a real
             // declaration named method(Object).
             phantomSig = "(unknown)"
          }
          symbolMap.set(`${scope.fqn}.${method}${phantomSig}`, sym)
        }
      }
    }

    if (!scope.isInterface && !scope.isEnum) {
      let isDataOrGetter = false
      let isDataOrSetter = false
      for (let i = 0; i < scope.annotations.length; i++) {
         const d = scope.annotations[i]
         // Annotation SIMPLE names do not prove Lombok identity. Only
         // lombok.X spelled in source or a corresponding single-type import
         // licenses a generated accessor claim. Wildcard imports abstain.
         let written = d.startsWith("@") ? d.slice(1) : d
         const paren = written.indexOf("(")
         if (paren !== -1) written = written.slice(0, paren)
         const resolved = written.includes(".")
           ? written
           : index.importSinglePaths.get(written) ?? ""
         if (resolved === "lombok.Data" || resolved === "lombok.Getter") isDataOrGetter = true
         if (resolved === "lombok.Data" || resolved === "lombok.Setter") isDataOrSetter = true
      }

      if (isDataOrGetter || isDataOrSetter) {
        for (let idx = 0; idx < scope.fields.length; idx++) {
          const prop = scope.fields[idx]
          const fieldModifiers = (prop.metadata?.modifiers ?? []) as string[]
          // Lombok accessors ignore static fields. Final fields cannot
          // receive generated setters, including those under @Data.
          if (fieldModifiers.includes("static")) continue
          const capitalizedName = prop.name.charAt(0).toUpperCase() + prop.name.slice(1)
          // Default Lombok getters use isX for primitive boolean, not boxed Boolean.
          // A field already named isReady keeps isReady() and uses setReady().
          const primitiveBoolean = prop.returnType === "boolean"
          const isBooleanIsName = primitiveBoolean && prop.name.startsWith("is") &&
            prop.name.length > 2 && prop.name.charAt(2) >= "A" && prop.name.charAt(2) <= "Z"
          const propertyStem = isBooleanIsName ? prop.name.slice(2) : capitalizedName
          const getterName = primitiveBoolean
            ? (isBooleanIsName ? prop.name : `is${capitalizedName}`)
            : `get${capitalizedName}`
          
          if (isDataOrGetter && !symbolMap.has(`${scope.fqn}.${getterName}()`)) {
            const sym = {
              name: getterName,
              kind: ASTEngine.SymbolKind.Method,
              scope: scope.name,
              ownerName: scope.name,
              ownerKind: ASTEngine.SymbolKind.Class,
              modifiers: ["phantom", "lombok_generated"],
              range: prop.range,
              parameters: [],
              returnType: prop.returnType || "Object",
              metadata: { isPhantom: true },
            }
            symbols.push(sym)
            symbolMap.set(`${scope.fqn}.${getterName}()`, sym)
          }

          if (isDataOrSetter && !fieldModifiers.includes("final") &&
              !symbolMap.has(`${scope.fqn}.set${propertyStem}(${prop.returnType || "Object"})`)) {
             const sym = {
              name: `set${propertyStem}`,
              kind: ASTEngine.SymbolKind.Method,
              scope: scope.name,
              ownerName: scope.name,
              ownerKind: ASTEngine.SymbolKind.Class,
              modifiers: ["phantom", "lombok_generated"],
              range: prop.range,
              parameters: [{ name: "value", type: prop.returnType || "Object" }],
              returnType: "void",
              metadata: { isPhantom: true },
            }
            symbols.push(sym)
            symbolMap.set(`${scope.fqn}.set${propertyStem}(${prop.returnType || "Object"})`, sym)
          }
        }
      }
    }
  }

  private detectFrameworksFromImport(mod: string, frameworks: Record<string, boolean>) {
    if (mod.startsWith("org.springframework")) frameworks["spring"] = true
    if (mod.startsWith("org.springframework.web")) frameworks["spring_mvc"] = true
    if (mod.startsWith("org.springframework.data")) frameworks["spring_data"] = true
    if (mod.startsWith("javax.persistence") || mod.startsWith("jakarta.persistence")) frameworks["jpa"] = true
    if (mod.startsWith("org.hibernate")) frameworks["hibernate"] = true
    if (mod.startsWith("org.mybatis")) frameworks["mybatis"] = true
    if (mod.startsWith("io.quarkus")) frameworks["quarkus"] = true
    if (mod.startsWith("io.micronaut")) frameworks["micronaut"] = true
    if (mod.startsWith("org.junit")) frameworks["junit"] = true
    if (mod.startsWith("org.mockito")) frameworks["mockito"] = true
    if (mod.startsWith("javax.servlet") || mod.startsWith("jakarta.servlet")) frameworks["servlet"] = true
    if (mod.startsWith("javax.ws.rs") || mod.startsWith("jakarta.ws.rs")) frameworks["jax_rs"] = true
  }

  private mapTypeToSymbolKind(type: string): ASTEngine.SymbolKind {
    if (type === "class_declaration" || type === "record_declaration") return ASTEngine.SymbolKind.Class
    if (type === "interface_declaration") return ASTEngine.SymbolKind.Interface
    if (type === "enum_declaration") return ASTEngine.SymbolKind.Enum
    return ASTEngine.SymbolKind.Class
  }

  private buildFqn(pkg: string, scopeStack: any[], name: string): string {
    const parts = []
    if (pkg) parts.push(pkg)
    for (let idx = 0; idx < scopeStack.length; idx++) { const scope = scopeStack[idx]
      if (scope.kind !== ASTEngine.SymbolKind.Method) {
        parts.push(scope.name)
      }
    }
    parts.push(name)
    return parts.join(".")
  }

  /**
   * Javadoc extraction: block_comment starting with '/**' immediately
   * preceding the declaration (previous sibling). Previously java symbols
   * carried NO comments - docstrings were silently lost (M14 #383).
   */
  /**
   * Per-method cyclomatic complexity (1 + decision points). Previously java
   * method symbols stored complexity=1 always - only the file-level counter
   * was real. Kotlin parity (M14 #301 prerequisite).
   */
  private calculateJavaMethodComplexity(node: Node): number {
    let complexity = 1
    const stack: Node[] = [node]
    while (stack.length > 0) {
      const n = stack.pop()!
      if (
        n.type === "if_statement" ||
        n.type === "for_statement" ||
        n.type === "enhanced_for_statement" ||
        n.type === "while_statement" ||
        n.type === "do_statement" ||
        n.type === "switch_rule" ||
        n.type === "switch_block_statement_group" ||
        n.type === "catch_clause" ||
        n.type === "ternary_expression"
      ) {
        complexity++
      } else if (n.type === "binary_expression") {
        // Short-circuit operators are decision points. The previous
        // `case "&&": case "||":` matched NODE TYPES that don't exist in
        // this grammar (&&/|| live inside binary_expression as an operator
        // field) — dead cases, so && never counted.
        const op = n.childForFieldName("operator")?.text
        if (op === "&&" || op === "||") complexity++
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const child = n.namedChild(i)
        if (child) stack.push(child)
      }
    }
    return complexity
  }

  private extractJavadocComment(node: Node): string | undefined {
    // KAD2 twin (M37 #597 sweep): the forward scan's `sibling === node`
    // stop was dead (fresh wrappers), so the scan ran past this declaration
    // and returned the FIRST javadoc in the file — doc contamination.
    // Span-locate the declaration, scan BACKWARD, stop at the first
    // non-doc sibling (strict adjacency — the kotlin KAD2 contract).
    const parent = node.parent
    if (!parent) return undefined
    let selfIdx = -1
    for (let i = 0; i < parent.namedChildCount; i++) {
      const c = parent.namedChild(i)
      if (c && c.startIndex === node.startIndex && c.endIndex === node.endIndex) { selfIdx = i; break }
    }
    for (let i = selfIdx - 1; i >= 0; i--) {
      const sibling = parent.namedChild(i)
      if (!sibling) continue
      if (sibling.type === "block_comment" && sibling.text.startsWith("/**")) return sibling.text
      break
    }
    return undefined
  }

  private nodeToRange(node: Node) {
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

  /**
   * M59 (#825): the `line_number` field for a relationship, taken from the node
   * that CARRIES THE NAME the edge is about.
   *
   * java shared scala's defect class in full: a `method_invocation` starts at
   * its receiver, a type expression's start is not the line of the types inside
   * it, and a definition node can start at its modifiers. The rule that holds in
   * all cases is one sentence — the line belongs to the name, never to the
   * construct that contains it — so callers pass the NAME node and this returns
   * nothing at all when there is none (never 0: #820/#821, 0 means "unknown" to
   * every reader, so unknown must be absent).
   *
   * `fallback` exists for sites where the analyzed construct has no name-bearing
   * child at all (a `this(...)`/`super(...)` delegation, a `new` with a diamond).
   */
  private lineField(nameNode: Node | null | undefined, fallback?: Node | null): { line_number?: number } {
    const n = nameNode ?? fallback
    return n ? { line_number: n.startPosition.row + 1 } : {}
  }

  /**
   * M59 (#825): the node whose start is the DECLARATION's own line.
   *
   * An annotation is a modifier — `@SuppressWarnings("unused")` decorates the
   * class, it is not where the class is written. Measured, not assumed: on a
   * 300-file real java sample, **25 of 93 symbols (27%)** had their line on an
   * annotation, so a tool navigating to a java symbol landed on `@Override` or
   * `@SuppressWarnings` instead of the declaration. tree-sitter-java nests the
   * annotations in a `modifiers` child, which is what is skipped here; the
   * contract is scala's (settled first and pinned there), applied to java's node
   * shape so kotlin and groovy can copy one rule instead of two.
   *
   * The symbol range and its `contains` edge move together, exactly as in scala:
   * a symbol and the edge that names it must never disagree about the line.
   */
  private declarationLineNode(node: Node): Node {
    // THE NAME WINS, and that is the fixture contract rather than a preference.
    //
    // M59 (#825) / java/declaration-lines-825 states it in its own header: "the
    // line a java relationship carries is the line its NAME is written on — not
    // the line of the enclosing construct, and not the line of a modifier", and
    // then pins the two cases: `@SuppressWarnings("unused")` on 20 must NOT be
    // the line of `Annotated` (21), and `@Override` on 26 must NOT be the line of
    // the overriding `label` (27). scala settled the same contract first and
    // kotlin/csharp copy it; groovy folded to it in the same wave.
    //
    // The M12-era comment this replaces cited a hand audit that recorded the
    // ANNOTATION line (`@Service L9 / class UserService truth 9`) and returned the
    // `modifiers` child when it carried an annotation. That audit is the historical
    // record `script/verify-m12-final-audit.ts` reads for existence only — it never
    // re-runs an analyzer — so it cannot overrule a live fixture that says the
    // opposite, and the fixtures state the cost: 25 of 93 symbols on a 300-file
    // real sample landed on an annotation, so navigating to a symbol opened
    // `@SuppressWarnings` instead of the declaration.
    const named = this.declarationNameNode(node)
    if (named) return named
    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (!c) continue
      // `modifiers` carries the annotations AND the keyword modifiers; the
      // declaration is written after it, so it is skipped rather than returned.
      if (c.type === "modifiers") continue
      // The grammar's OWN comment node names — M59 (#825) / F6: a literal the
      // grammar cannot produce is dead code, and this guard's `"comment"` was
      // one (tree-sitter-java emits `line_comment`/`block_comment`; there is no
      // `comment` node). The per-grammar sets, verified against each wasm's
      // node-type table: java/groovy line_comment+block_comment, kotlin
      // line_comment+multiline_comment, scala comment+block_comment.
      if (c.type === "line_comment" || c.type === "block_comment") continue
      return c
    }
    return node
  }

  /**
   * The NAME node of a declaration, or null when the shape has none.
   *
   * `childForFieldName("name")` is the grammar's own answer for every shape that
   * has one — class/interface/enum/record/annotation-type declarations, methods,
   * constructors, enum constants and type parameters. A FIELD is the exception:
   * its name lives in a nested `variable_declarator`, so the declarator is asked
   * instead. Multi-declarator fields (`int a, b;`) carry one declarator each; the
   * FIRST one is the declaration's own line, which is also the line the field
   * symbol is published under.
   */
  private declarationNameNode(node: Node): Node | null {
    const field = node.childForFieldName?.("name")
    if (field && (field.type === "identifier" || field.type === "type_identifier")) return field
    if (node.type === "field_declaration") {
      const declarator = this.findChildByType(node, "variable_declarator")
      const name = declarator?.childForFieldName?.("name")
      if (name) return name
    }
    return null
  }

  /**
   * M59 (#825): the line of the ANNOTATION that names this edge's target.
   *
   * Annotation-derived edges (a JPA table, a mapped column, a FeignClients
   * service, a `@Value` config key, a route) carry a target whose NAME IS WRITTEN
   * INSIDE THE ANNOTATION. The declaration's line is not where that name is, so
   * pointing the edge at the declaration would fail the very source check this
   * milestone exists for — the check looks for the target name on the claimed
   * line. Returns undefined when the annotation is absent, and callers omit the
   * field rather than writing 0 (#821).
   */
  private annotationLine(node: Node, name: string, targetName?: string): number | undefined {
    const mods = this.findChildByType(node, "modifiers") ?? node
    for (let i = 0; i < mods.namedChildCount; i++) {
      const c = mods.namedChild(i)
      if (!c) continue
      if (c.type !== "annotation" && c.type !== "marker_annotation") continue
      const id =
        c.childForFieldName?.("name") ??
        this.findChildByType(c, "identifier") ??
        this.findChildByType(c, "scoped_identifier")
      const leaf = id ? String(id.text).split(".").pop() : ""
      if (leaf === name) {
        if (targetName) {
          const quoted = `"${targetName}"`
          const found = this.findStringToken(c, quoted)
          if (found) return found.startPosition.row + 1
        }
        return c.startPosition.row + 1
      }
    }
    return undefined
  }

  /** First descendant whose text is exactly the quoted token (the string literal that carries an annotation target name). */
  private findStringToken(node: Node, quoted: string): Node | null {
    if (node.text === quoted) return node
    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (!c) continue
      const hit = this.findStringToken(c, quoted)
      if (hit) return hit
    }
    return null
  }

  /** The range of a SYMBOL (not of an import or an error): annotations skipped. */
  private symbolRange(node: Node) {
    const decl = this.declarationLineNode(node)
    const base = this.nodeToRange(node)
    return {
      ...base,
      startLine: decl.startPosition.row + 1,
      startColumn: decl.startPosition.column + 1,
      startIndex: decl.startIndex,
    }
  }

  private findChildByType(node: Node, type: string): Node | null {
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child && child.type === type) return child
    }
    return null
  }

  private findAllChildrenByType(node: Node, type: string): Node[] {
    const results: Node[] = []
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child && child.type === type) results.push(child)
    }
    return results
  }

  /**
   * All named types referenced inside a type subtree: the base of a generic
   * (`List<X>` → List), each type argument recursively (`Map<String,
   * List<X>>` → Map, String, X), scoped names in full dotted form per the
   * M14 dotted-name convention (`java.util.List` stays dotted), and array
   * element types. Union catch types are visited via their catch_type parent.
   * Primitives never match these node shapes and are correctly excluded.
   */
  /**
   * M59 (#825): `{name, line}` pairs, not bare names.
   *
   * Every edge these names feed is a `references` edge, and its line must be the
   * line the TYPE IS NAMED — not the line the enclosing type expression starts
   * on. java writes long type expressions across lines (`Map<String,\n  List<X>>`),
   * so the two differ in exactly the places a tool would point at the wrong code.
   * The shape is the one scala settled on for the same reason: collect the node
   * with the name, then the line cannot be taken from the parent by accident.
   */
  private collectJavaTypeNames(node: Node): Array<{ name: string; line: number }> {
    const out: Array<{ name: string; line: number }> = []
    const seen = new Set<string>()
    const visit = (n: Node): void => {
      if (n.type === "type_identifier" || n.type === "scoped_type_identifier") {
        // EXPORTS_JAVA2: `scoped_type_identifier` is a CHAIN of nodes, so its
        // `.text` includes any type argument and any type-use annotation the
        // source wrote — `Red<String>.Yellow`, `java.util.@Nullable Optional`.
        // 129 endpoints on java-lib carried source text here instead of a name.
        // The base name is a node walk; a single-segment `type_identifier` has
        // nothing to strip and still short-circuits on the cheap path.
        const nm = n.type === "type_identifier" ? n.text : javaTypeBaseName(n)
        if (nm && !seen.has(nm)) {
          seen.add(nm)
          out.push({ name: nm, line: n.startPosition.row + 1 })
        }
        return
      }
      // Wildcards are never themselves names, but BOUNDED wildcards
      // (`? extends CharSequence`) carry the bound type inside — descend.
      for (let i = 0; i < n.namedChildCount; i++) {
        const child = n.namedChild(i)
        if (child) visit(child)
      }
    }
    visit(node)
    return out
  }

  /**
   * THE IMPORTED-BINDING CLAIM FOR STATIC IMPORTS (Lead claim kind, live 2026-10-19).
   *
   * Two halves, and BOTH are needed because the arbiter verifies one against the other:
   *
   * 1. EVIDENCE ON THE IMPORT EDGE. For every `import static pkg.Type.member;` the analyzer
   *    publishes `metadata.importedBindings = [member]` and `metadata.module = pkg.Type` (the
   *    CONTAINER as written — the gate's evidence map is keyed by exactly that specifier). The
   *    written target stays the full member path; this is additive metadata.
   *
   * 2. THE CLAIM ON THE USE EDGE. A calls row whose call expression is a BARE name (no receiver)
   *    or a uses row that is a BARE READ, whose target is the bound name and whose import's
   *    container root is EXTERNAL, carries
   *       metadata.importedBinding = { specifier: pkg.Type, binding: member }.
   *    The arbiter verifies it against the evidence map (own column: bindOK), never folds it into
   *    resolved, and refutes a claim whose evidence contradicts it.
   *
   * REFUSALS, each a way the claim could become FALSE: a container that is NOT external (a project
   * class's static member is project code and must resolve internally); a name the FILE itself
   * declares (the declaration shadows the import — the call/read is not the imported binding); a
   * receiver-carrying call (its target is a member leaf, not the bound name); an on-demand static
   * import (`import static X.*` binds no name this file states).
   */
  private attachJavaImportedBindingClaims(
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
    index: JavaReceiverTypeIndex,
    projectIndex?: ProjectIndex,
  ): void {
    if (index.staticImportPaths.size === 0) return
    const fileDeclared = new Set<string>()
    for (const s of symbols) if (s && s.name) fileDeclared.add(s.name)
    const isExternalContainer = (container: string): boolean => {
      // A complete project index is authoritative over any lexical namespace
      // convention. For ordinary, project-ownable namespaces (jakarta,
      // androidx, org.yaml, dotty.tools) absence of that proof abstains.
      if (projectIndex?.complete === true &&
          (projectIndex.typeKinds.has(container) || projectIndex.symbolNames.has(container))) return false
      for (const root of JAVA_EXTERNAL_STATIC_IMPORT_ROOTS) if (container.startsWith(root)) return true
      if (projectIndex?.complete !== true) return false
      for (const root of JAVA_LIBRARY_NAMESPACE_CITATIONS) {
        if (container.startsWith(`${root}.`)) return true
      }
      return false
    }
    // 1) evidence on the import edges
    for (const r of relationships) {
      if (String(r.type ?? "") !== "imports") continue
      const md = r.metadata as Record<string, unknown> | undefined
      if (!md || typeof md !== "object") continue
      if (md.isStatic !== true || md.isWildcard === true) continue
      const target = String(r.target ?? "")
      const dot = target.lastIndexOf(".")
      if (dot <= 0 || dot >= target.length - 1) continue
      const container = target.slice(0, dot)
      const member = target.slice(dot + 1)
      if (!isExternalContainer(container)) continue
      md.importedBindings = [member]
      md.module = container
    }
    // 2) claims on the use edges
    for (const r of relationships) {
      const label = String(r.type ?? "")
      if (label !== "calls" && label !== "uses") continue
      const md = r.metadata as Record<string, unknown> | undefined
      if (!md || typeof md !== "object") continue
      if (md.importedBinding !== undefined) continue
      const target = String(r.target ?? "")
      if (!isPlainJavaIdentifier(target)) continue
      if (fileDeclared.has(target)) continue
      const container = index.staticImportPaths.get(target)
      if (!container || !isExternalContainer(container)) continue
      // THE TARGET MUST BE THE BINDING ITSELF, not a member leaf of some receiver.
      if (label === "calls") {
        const callExpr = typeof md.javaCallExpression === "string" ? md.javaCallExpression : ""
        if (callExpr.length === 0 || callExpr.indexOf(".") !== -1) continue // receiver-carrying call
      } else if (md.isBareRead !== true) {
        continue // a field-access read's target is a member leaf, not the bound name
      }
      md.importedBinding = { specifier: container, binding: target }
    }
  }

  /**
   * THE PROJECT'S OWN KEY SPACE, read the way the ARBITER reads it: how many declarations answer
   * to a name. The arbiter's key space counts every published symbol by its SIMPLE name — a type,
   * a method, a field, a constant, an enum constant, a constructor — and a declaration's simple
   * name is exactly what the name-keyed resolver looks up.
   *
   * THE INDEX'S TWO CHANNELS ARE THE SAME COUNT, SPLIT. `symbolCounts` holds the TYPES by name;
   * `typeMembers` holds the MEMBERS by owner. A name the project declares ONCE as a type and ONCE
   * as a field — the `public static final Foo Foo = new Foo();` idiom, which is what most of the
   * lane's AMBIGUOUS type-shaped rows are (measured: 34,306 of 39,779) — answers to the name
   * TWICE, and the type channel alone would say once. So the count is the sum of the two, and it
   * is cached per index because the index is per REPOSITORY and the answer is per name.
   */
  private static readonly javaDeclCountCache = new WeakMap<ProjectIndex, Map<string, number>>()
  private static javaDeclCounts(index: ProjectIndex): Map<string, number> {
    const hit = RealJavaAnalyzer.javaDeclCountCache.get(index)
    if (hit) return hit
    const counts = new Map<string, number>()
    for (const [name, n] of index.symbolCounts) counts.set(name, (counts.get(name) ?? 0) + n)
    for (const members of index.typeMembers.values()) {
      for (const name of members) counts.set(name, (counts.get(name) ?? 0) + 1)
    }
    RealJavaAnalyzer.javaDeclCountCache.set(index, counts)
    return counts
  }

  /**
   * THE EXTERNAL SINGLE-TYPE-IMPORT BINDING CLAIM (java lane, 2026-10-20).
   *
   * THE SHAPE IS THE ARBITER'S, NOT THIS LANE'S. `metadata.importedBinding = { specifier, binding }`
   * says *"the name `binding` is bound, in this file, by the import `specifier`"*, and the arbiter
   * verifies it against the run's OWN import evidence — the `importedBindings` + `module` metadata
   * an `imports` edge publishes — in its OWN column (`bindOK`), never in `resolved`. The
   * static-import arm proved the shape on this lane: **391 verified claims, bindFAIL 0** (the
   * `java/library-import-binding` fixture, 76/0). This method applies the SAME shape to the OTHER
   * import form java has: the SINGLE-TYPE import, `import java.util.List;`, which binds the simple
   * name `List`.
   *
   * WHY IT IS A TRUE STATEMENT (JLS 6.4.1). A single-type-import declaration d in a compilation unit
   * c of package p that imports a type named n shadows, throughout c, the declarations of any top
   * level type named n declared in another compilation unit of p, and any type named n imported on
   * demand in c. A type in another package is not in scope at all unless it is imported. So INSIDE
   * THE FILE the simple name is UNAMBIGUOUS: it names the imported type and nothing else. The
   * store's key space is NAME-KEYED and repo-wide, so it answers a different question ("how many
   * declarations in this repo are called `List`?") — which is why the row stays a tie, and why the
   * tie is a NAME-MODEL artefact rather than a fact about the file.
   *
   * THE CLAIM IS A TIE-BREAKER, AND IT IS ONLY EMITTED WHERE A TIE EXISTS. Three conditions, each
   * one a way the claim could become FALSE or pointless:
   *
   *   1. **THE PROJECT'S KEY SPACE GIVES THE SIMPLE NAME MORE THAN ONE ANSWER.** This is the wall
   *      the claim exists to close. With EXACTLY ONE answer the name model RESOLVES the row, and a
   *      claim there would trade a resolution for a claim — the campaign's "claims are never
   *      merged into resolution", read in the direction that keeps the strongest class. With NO
   *      answer the analyzer's own external claim ("the project declares no such name") already
   *      verifies the row, and a second claim on it would replace one verified claim with another
   *      and move the row between two verified columns for no gain at all. So the claim is emitted
   *      for the TIE and for nothing else.
   *      **A COMPLETE PROJECT INDEX IS REQUIRED TO SEE A TIE AT ALL**, so the rule is fail-closed:
   *      no complete index ⇒ no claim ⇒ the no-index arm is byte-identical to its previous value.
   *   2. **THE IMPORTED TYPE IS OUTSIDE THE PROJECT.** With the complete index in hand, the
   *      project must NOT declare the qualified path: the index saw the project's whole admitted
   *      file set, so "the project declares no such type" is a STATEMENT and not a guess — and it
   *      REFUTES the claim when the project DOES declare it. A project-internal import names
   *      project code, which must resolve through the owner/name model.
   *   3. **THE FILE DOES NOT DECLARE THE NAME, AND NO STATIC IMPORT BINDS IT.** A name the file
   *      declares shadows the import (JLS 6.4.1); a name a static import also binds is the static
   *      arm's shape (two imports of one name is a compile error).
   *
   * AND THE CLAIM IS ONLY PUT ON A ROW WHERE THE TARGET IS THE BOUND NAME, IN A TYPE POSITION.
   * `references` / `instantiates` / `extends` / `implements` only: a read or a call target is a
   * member leaf, and a local variable may shadow a type name in an expression (JLS 6.5.5.1), so
   * only a type position is safe. A dotted target is not the bound name either.
   */
  private attachJavaSingleTypeImportBindingClaims(
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
    index: JavaReceiverTypeIndex,
    projectIndex?: ProjectIndex,
  ): void {
    // FAIL-CLOSED: a TIE is a fact about the PROJECT's key space, and a sampled or absent index
    // cannot see one. No complete index ⇒ no claim.
    if (projectIndex?.complete !== true) return
    if (index.importSinglePaths.size === 0) return
    const fileDeclared = new Set<string>()
    for (const s of symbols) if (s && s.name) fileDeclared.add(s.name)
    const declCounts = RealJavaAnalyzer.javaDeclCounts(projectIndex)
    // THE ELIGIBLE IMPORTS: the simple name the import binds -> the qualified path AS WRITTEN.
    const eligible = new Map<string, string>()
    for (const [leaf, path] of index.importSinglePaths) {
      if (leaf.length === 0 || path.length === 0) continue
      if (fileDeclared.has(leaf)) continue
      if (index.staticImportPaths.has(leaf)) continue
      // CONDITION 1 — THE TIE. The project's own key space, read the way the arbiter reads it: more
      // than one declaration answering to the simple name is a tie, which is the wall the claim
      // closes. Exactly one is a resolution (do not touch it) and none is a row the analyzer's own
      // external claim already verifies.
      if ((declCounts.get(leaf) ?? 0) < 2) continue
      // CONDITION 2 — THE IMPORTED TYPE IS OUTSIDE THE PROJECT. The index answers in BOTH
      // directions: a project-declared path is project code and must RESOLVE.
      if (projectIndex.typeKinds.has(path) || projectIndex.symbolNames.has(path)) continue
      eligible.set(leaf, path)
    }
    if (eligible.size === 0) return
    // 1) EVIDENCE on the import edges — the half the arbiter verifies the claim against. The
    //    specifier key is the module path AS WRITTEN, which is the same string the claim carries.
    for (const r of relationships) {
      if (String(r.type ?? "") !== "imports") continue
      const md = r.metadata as Record<string, unknown> | undefined
      if (!md || typeof md !== "object") continue
      if (md.isStatic === true || md.isWildcard === true) continue
      const target = String(r.target ?? "")
      const dot = target.lastIndexOf(".")
      if (dot <= 0 || dot >= target.length - 1) continue
      const leaf = target.slice(dot + 1)
      const path = eligible.get(leaf)
      if (!path || path !== target) continue
      md.importedBindings = [leaf]
      md.module = path
    }
    // 2) THE CLAIM on the use edges — the target must BE the bound name, in a TYPE position.
    const TYPE_LABELS = new Set(["references", "instantiates", "extends", "implements", "decorates"])
    for (const r of relationships) {
      const label = String(r.type ?? "")
      if (!TYPE_LABELS.has(label)) continue
      const md = r.metadata as Record<string, unknown> | undefined
      if (!md || typeof md !== "object") continue
      if (md.importedBinding !== undefined) continue
      const target = String(r.target ?? "")
      if (!isPlainJavaIdentifier(target)) continue
      const path = eligible.get(target)
      if (!path) continue
      md.importedBinding = { specifier: path, binding: target }
    }
  }

  /**
   * JAVA-W4-C-001 — THE RECEIVER-POSITION IMPORT CLAIM FOR JAVA.
   *
   * THE POPULATION. The largest unresolved class in the whole-population arm is the owner
   * channel's declined rows whose `metadata.owner` names a type the file single-type-imports
   * from an external specifier but which is not a project declaration (ownerAbsent 86,022 rows;
   * on an 800-file sample 1,459 ownerAbsent + 543 noMember + 252 ownerAmbiguous + 250
   * chainAmbiguous of them single-type-import an external owner). The analyzer already publishes
   * the owner (`Text`) and the import (`org.eclipse.swt.widgets.Text`) but no claim, so the row
   * stays NULL.
   *
   * THE CLAIM. `metadata.receiverImport = { specifier, binding }` (plus the flat mirrors
   * `receiverImportSpecifier`/`receiverImportBinding`, the shape the JS lane's contract uses) on
   * a `calls`/`uses` row whose target is a member leaf accessed on the imported receiver binding.
   * The arbiter reads it in `externalClaimOf` and verifies it against the run's own import
   * evidence (`importedBindings` + `module` on the imports edge) — `bindingVerified`, the bindOK
   * family, NEVER folded into `resolved`. The statement is true by JLS 6.4.1: a single-type
   * import binds the simple name throughout the compilation unit.
   *
   * IT COVERS ALL FOUR OWNER-CHANNEL DECLINE REASONS — `ownerAbsent`, `noMember`,
   * `ownerAmbiguous`, `chainAmbiguous`. The claim is about the RECEIVER's type, not about
   * whether the owner channel can find the member: an external owner has no project member map
   * (ownerAbsent), a member inherited from a library supertype is absent by construction
   * (noMember/chainAmbiguous), and a project class of the same simple name elsewhere is
   * shadowed inside this file by the import (ownerAmbiguous).
   *
   * THE GUARDS, ALL FAIL-CLOSED:
   *  1. A COMPLETE PROJECT INDEX IS REQUIRED — the externality of the import path is a statement
   *     about the project, and without the index the claim would have to assume it;
   *  2. THE IMPORT PATH IS NOT PROJECT CODE — the exact path, or a TYPE prefix of it (a nested
   *     type of a project type), must not be declared by the project. This is the test that
   *     keeps `import org.a.Log; Log l; l.toString()` (a project type) unclaimed: the owner
   *     channel resolves project types, and a claim there would replace a resolution with a
   *     binding;
   *  3. THE FILE DOES NOT DECLARE THE NAME — a declaration in the unit shadows the import
   *     (JLS 6.4.1);
   *  4. THE OWNER IS A PLAIN IDENTIFIER and the TARGET is a PLAIN MEMBER LEAF DISTINCT FROM IT
   *     (the arbiter refutes `target == binding` and non-name shapes);
   *  5. ONLY A MEMBER ACCESS — a `calls` row whose written call expression carries a receiver
   *     (a dot), or a `uses` row that is a field access. A bare read's owner is the enclosing
   *     type, not a receiver type; an unqualified call's owner is not a receiver either.
   *
   * EVIDENCE IS PUBLISHED ONLY FOR THE IMPORTS THAT BACK A CLAIM. The gate's `importsByFile` is
   * built from `metadata.importedBindings` + `metadata.module` on `imports` edges, and the
   * EXISTING tie-breaker claim (`attachJavaSingleTypeImportBindingClaims`) publishes that
   * evidence for TIE imports only — its fixture `single-type-import-binding` FORBIDS evidence on
   * imports the name model answers uniquely, and the `singleimportproject/ExternalUse` fixture
   * FORBIDS it on a project import. Publishing evidence for every external single-type import
   * would therefore break both pinned contracts. Instead the pass publishes the evidence on
   * exactly the imports whose bound name the claim uses, which is the half the arbiter verifies.
   */
  private attachJavaReceiverImportClaims(
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
    index: JavaReceiverTypeIndex,
    projectIndex?: ProjectIndex,
  ): void {
    if (projectIndex?.complete !== true) return
    // NOT gated on `importSinglePaths.size`: a `java.lang` receiver has NO import edge (JLS 7.3
    // implicit import) and is claimed from the closed vocabulary below. Every other owner needs
    // a single-type import and the lookup fails closed.
    const fileDeclared = new Set<string>()
    for (const s of symbols) if (s && s.name) fileDeclared.add(s.name)
    // A PATH IS PROJECT CODE when the project declares it, or a TYPE PREFIX of it (a nested
    // type of a project type: `import com.acme.Outer.Inner` under a project `com.acme.Outer`).
    const projectOwnsImportPath = (path: string): boolean => {
      if (projectIndex.typeKinds.has(path) || projectIndex.symbolNames.has(path)) return true
      const segs = path.split(".")
      for (let i = segs.length - 1; i >= 2; i--) {
        if (projectIndex.typeKinds.has(segs.slice(0, i).join("."))) return true
      }
      return false
    }
    const claimedPaths = new Map<string, string>()
    for (const r of relationships) {
      const label = String(r.type ?? "")
      if (label !== "calls" && label !== "uses") continue
      const md = r.metadata as Record<string, unknown> | undefined
      if (!md || typeof md !== "object") continue
      if (md.receiverImport !== undefined || md.importedBinding !== undefined) continue
      const owner = typeof md.owner === "string" ? md.owner : ""
      if (!owner || !isPlainJavaIdentifier(owner)) continue
      if (fileDeclared.has(owner)) continue
      // JAVA-W4-C-006 (wave-4 review, 2026-12-29): JLS 7.3 makes `java.lang.*` implicitly
      // imported into every compilation unit, so a receiver typed `StringBuilder` / `String`
      // has NO `import` edge for the importsByFile evidence. The same claim is published with
      // the synthesised specifier `java.lang.<Owner>`; the verifier treats `java.lang.<X>` as
      // implicitly imported (a shared-file change, co-ordinated with the lead).
      // FAIL-CLOSED: only the closed JDK java.lang vocabulary, only when this file binds no
      // single-type import for the name (an import of `foo.String` shadows java.lang.String),
      // only when the COMPLETE project index declares no type of that name (a project class
      // named `String` is project code and must resolve through the owner channel), and only
      // when no type prefix of `java.lang.<Owner>` is project code.
      const importedSpecifier = index.importSinglePaths.get(owner)
      let specifier: string | null = null
      if (importedSpecifier && importedSpecifier.length > 0) {
        specifier = importedSpecifier
      } else if (JAVA_LANG_TYPES.has(owner)) {
        if (projectIndex.symbolNames.has(owner) || projectIndex.typeKinds.has(owner)) continue
        specifier = `java.lang.${owner}`
      } else {
        continue
      }
      if (projectOwnsImportPath(specifier)) continue
      const target = String(r.target ?? "")
      if (!isPlainJavaIdentifier(target) || target === owner) continue
      if (label === "calls") {
        const expr = typeof md.javaCallExpression === "string" ? md.javaCallExpression : ""
        if (expr.length === 0 || expr.indexOf(".") === -1) continue
      } else if (md.isFieldAccess !== true) {
        continue
      }
      md.receiverImport = { specifier, binding: owner }
      md.receiverImportSpecifier = specifier
      md.receiverImportBinding = owner
      claimedPaths.set(specifier, owner)
    }
    if (claimedPaths.size === 0) return
    for (const r of relationships) {
      if (String(r.type ?? "") !== "imports") continue
      const md = r.metadata as Record<string, unknown> | undefined
      if (!md || typeof md !== "object") continue
      if (md.isStatic === true || md.isWildcard === true) continue
      const target = String(r.target ?? "")
      const leaf = claimedPaths.get(target)
      if (!leaf) continue
      const dot = target.lastIndexOf(".")
      if (dot <= 0 || target.slice(dot + 1) !== leaf) continue
      md.importedBindings = [leaf]
      md.module = target
    }
  }

  /**
   * THE WILDCARD-OWNER CLAIM (JAVA-W6-D-001, 2027-01-01): a receiver whose declared type comes
   * from a TYPE-IMPORT-ON-DEMAND (`import java.util.*;` -> `Map`, `List`) has no single-type
   * import naming it, so `receiverImport` has no evidence to verify against. JLS 7.5.2: such an
   * import puts every accessible TOP-LEVEL type of that package in scope, so `import java.util.*`
   * plus a `Map` that the JDK catalog lists as a `java.util` top-level type proves the owner is
   * the JDK type. Emits `metadata.wildcardOwner = { owner, packages }` on the calls/uses row
   * (the packages are the file's own wildcard JDK imports that declare the owner), which the
   * gate verifies against the file's own `imports` edges (`isWildcard: true` + package target)
   * and the SAME catalog.
   *
   * FAIL-CLOSED GUARDS (every one refuses the claim rather than guess):
   *   1. a complete project index is required (the project key space must be knowable);
   *   2. the row is a `calls` (dotted receiver expression) or `uses` (field access) on a plain
   *      identifier owner, distinct from a plain-identifier target;
   *   3. the owner is NOT declared in this file (JLS 6.4.1: a local declaration shadows the
   *      import), NOT bound by a single-type import (JLS 7.5.1: a single-type import beats an
   *      on-demand one), and NOT declared ANYWHERE in the complete project index;
   *   4. the file has NO non-JDK wildcard import competing for the name (a same-named type could
   *      come from that package — cannot be checked without its catalog);
   *   5. the owner must be a public top-level type of one of the file's JDK wildcard packages
   *      (the catalog), and EXACTLY the packages listed are those that declare it.
   */
  private attachJavaWildcardOwnerClaims(
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
    index: JavaReceiverTypeIndex,
    projectIndex?: ProjectIndex,
  ): void {
    if (projectIndex?.complete !== true) return
    const wildcardPkgs = Array.isArray(index.wildcardPackages) ? index.wildcardPackages : []
    if (wildcardPkgs.length === 0) return
    const jdkWild = wildcardPkgs.filter((p) => p.startsWith("java.") || p.startsWith("javax."))
    if (jdkWild.length === 0) return
    // A non-JDK wildcard in the same file means a same-named type COULD come from it: the name
    // is not proven JDK, so no claim.
    if (jdkWild.length !== wildcardPkgs.length) return
    const fileDeclared = new Set<string>()
    for (const s of symbols) if (s && s.name) fileDeclared.add(s.name)
    for (const r of relationships) {
      const label = String(r.type ?? "")
      if (label !== "calls" && label !== "uses") continue
      const md = r.metadata as Record<string, unknown> | undefined
      if (!md || typeof md !== "object") continue
      if (md.receiverImport !== undefined || md.importedBinding !== undefined || md.wildcardOwner !== undefined) continue
      const owner = typeof md.owner === "string" ? md.owner : ""
      if (!owner || !isPlainJavaIdentifier(owner)) continue
      if (fileDeclared.has(owner)) continue
      if (index.importSinglePaths.has(owner) || index.importSingleTypes.has(owner)) continue
      // the complete project key space: a project type of this name is project code.
      if (projectIndex.symbolNames.has(owner) || projectIndex.typeKinds.has(owner)) continue
      const declaring = jdkWild.filter((p) => jdkPackageDeclares(p, owner))
      if (declaring.length === 0) continue
      if (label === "calls") {
        const expr = typeof md.javaCallExpression === "string" ? md.javaCallExpression : ""
        if (expr.length === 0 || expr.indexOf(".") === -1) continue
      } else if (md.isFieldAccess !== true) {
        continue
      }
      const target = String(r.target ?? "")
      if (!isPlainJavaIdentifier(target) || target === owner) continue
      md.wildcardOwner = { owner, packages: declaring }
      md.wildcardOwnerPackages = declaring
    }
  }

  /**
   * LIBRARY-NAMESPACE CITATIONS — attach the arbiter's `languageNamespace` claim to targets whose
   * LEADING SEGMENTS name a root in the shared registry `java-platform-libraries`.
   *
   * WHAT IT MOVES AND WHAT IT CANNOT. The arbiter's namespace claim is a CITATION: a target whose
   * leading segments equal a declared root is `externalVerified` (`verifiedBy: "namespace"`), is
   * counted in `extOK`, and is NEVER folded into `resolved`. It is refutable by construction (a
   * root not in the declared list REFUTES), which is why the declared list is the registry's
   * subset and nothing else. A BARE target (a type name with no dots) can never match a prefix
   * segment and is therefore NOT claimed here — those rows need the imported-binding claim kind
   * (Lead task-19), which is why the depth wave leaves them as a sized residual.
   *
   * Measured before this: the depth residual `ext?` 2,446 carried 1,160 non-reserved dotted rows
   * (jakarta 1,114 · androidx.media3 10 · org.yaml 4 · dotty.tools 2) whose roots are exactly this
   * registry entry. Nothing is claimed for roots outside it.
   */
  private attachJavaLibraryNamespaceCitations(
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
    index: JavaReceiverTypeIndex,
    projectIndex: ProjectIndex | undefined,
  ): void {
    // A CITATION NEEDS A PROJECT KEY SPACE. Without a COMPLETE index the analyzer cannot know
    // whether the project itself owns the target — and the recorded reproduction measured what
    // happens when it claims anyway: 468 previously-RESOLVED rows were withdrawn, most of them
    // TRUE project references (scala3's own `dotty.tools.xsbt.*` classes, the androidx sources
    // vendored inside flutter's repo). The arbiter's namespace claim is the SOLE authority for
    // its rows, so an over-claim is an extOK row in place of a resolution — a fabrication in the
    // direction the campaign refuses. Fail-closed: no complete index, no citation.
    if (projectIndex?.complete !== true) return
    const projectOwnsQualified = (qualified: string): boolean =>
      projectIndex.typeKinds.has(qualified) || projectIndex.symbolNames.has(qualified)
    const fileDeclared = new Set<string>()
    for (const s of symbols) if (s && s.name) fileDeclared.add(s.name)
    // Longest root first so `org.yaml` cannot be shadowed by a shorter registry entry.
    const roots = [...JAVA_LIBRARY_NAMESPACE_CITATIONS].sort((a, b) => b.length - a.length)
    for (const r of relationships) {
      const md = r.metadata as Record<string, unknown> | undefined
      if (!md || typeof md !== "object") continue
      if (md.languageNamespace !== undefined) continue
      const target = String(r.target ?? "")
      if (target.length === 0) continue
      // An existing project declaration is not an external citation, and
      // must not abort the other independent citation sites in this file.
      //
      // THE PROJECT KEY SPACE IS NOT LEXICAL SCOPE (remediation 2026-11-16).
      // `projectOwnsQualified(target)` is a WHOLE-PROJECT test, so it also fires for a
      // same-named type declared in ANOTHER file — `collisions.Filter` in the fixture
      // directory beside a file that does `import jakarta.servlet.Filter`. That is not
      // this compilation unit's binding. JLS 7.5.1: a single-type import binds the
      // simple name throughout the importing compilation unit, and a same-package type
      // of that name is SHADOWED by it. Only a declaration in THIS file competes, and
      // that case is the `fileDeclared` test in the bare-symbol half below.
      //
      // Compiler-verified rather than reasoned: with `collisions.Filter` and
      // `jakarta.servlet.Filter` both on the source path, javac compiles a file that
      // imports the latter, and `javap` reports its field as
      // `jakarta/servlet/Filter field` dispatching to
      // `jakarta/servlet/Filter.doFilter` — the import won, as JLS 7.5.1 says.
      // Before this guard the citation was dropped on exactly that shape, and the
      // bare-symbol branch below was unreachable because this `continue` fired first.
      const bareImportedPath = index.importSinglePaths.get(target)
      const importBindsBareName =
        !fileDeclared.has(target) &&
        bareImportedPath !== undefined &&
        !projectOwnsQualified(bareImportedPath)
      if (projectOwnsQualified(target) && !importBindsBareName) continue
      for (const root of roots) {
        if (target !== root && !target.startsWith(`${root}.`)) continue
        // THE PROJECT'S OWN KEY SPACE WINS. `dotty.tools.dotc.reporting.Diagnostic` is a
        // REGISTRY-rooted path AND scala3's own class in that repo; the citation must not
        // launder a project reference into extOK.
        md.languageNamespace = [root]
        break
      }
      if (md.languageNamespace !== undefined) continue
      // THE BARE-SYMBOL HALF. A bare type name has no leading segments, so a
      // DOTTED-PREFIX root can never match it; the file's own SINGLE-TYPE IMPORT is the
      // evidence that the name comes from a cited library namespace (the same evidence the
      // JVM-root paired-import claim uses). The declared root is then the TARGET ITSELF —
      // `namespaceMatchOf`'s bare-symbol form — which is why the import's root must be in
      // the registry: without that check this would certify any imported name whatsoever.
      if (fileDeclared.has(target)) continue
      const importedPath = index.importSinglePaths.get(target)
      if (!importedPath) continue
      for (const root of roots) {
        if (!importedPath.startsWith(`${root}.`)) continue
        if (projectOwnsQualified(importedPath)) break
        md.languageNamespace = [target]
        break
      }
    }
  }

  /**
   * THE IMPORTED-NAME SEAM — `metadata.importedFrom` on type-shaped reference edges whose
   * first name segment is a KNOWN single-type import of this file.
   *
   * WHAT IT IS FOR (task-17 item 2 / D7): the wall `references type-shaped` is 84,751
   * ambiguous+unresolved rows whose targets are bare type names; for 32,176 of them the
   * FILE's own import states which package the name comes from. The store's name-keyed
   * resolver cannot see the file's imports, so the row stays a tie — but joining the
   * import path to the target yields the declaration's QUALIFIED NAME, which the store's
   * symbol table already carries (`qualifiedName` aliases are indexed). This method is the
   * ANALYZER HALF of that instrument: it publishes the seam; the resolver change that
   * consumes it is Lead-owned (`parallel-indexer.resolveRelationships`), and the sizing
   * comes from the lane's ambiguity classifier (same-file 81,448 · single-type-import
   * 39,828 over all labels).
   *
   * ADDITIVE ONLY: the target spelling is untouched (JD20's bare-leaf contract and the
   * differential oracle both stay), the key is not in any claim channel, and a row that
   * already carries `importedFrom` keeps it. Nested spellings join the remainder too —
   * `Map.Entry` under `import java.util.Map` publishes `java.util.Map.Entry`, which is
   * exactly the qualified form of the nested type.
   */
  private attachJavaImportedFrom(
    relationships: ASTEngine.UniversalRelationship[],
    index: JavaReceiverTypeIndex,
    symbols: ASTEngine.UniversalSymbol[],
  ): void {
    if (index.importSinglePaths.size === 0) return
    // Names this FILE declares are never imported names — the same precedence the external
    // marker uses (a local declaration wins over an import).
    const declared = new Set<string>()
    for (const s of symbols) if (s && s.name) declared.add(s.name)
    const TYPE_LABELS = new Set(["references", "instantiates", "extends", "implements", "decorates"])
    const MEMBER_LABELS = new Set(["calls", "uses"])
    for (const r of relationships) {
      const label = String(r.type ?? "")
      if (!TYPE_LABELS.has(label) && !MEMBER_LABELS.has(label)) continue
      const md = r.metadata as Record<string, unknown> | undefined
      if (!md || typeof md !== "object" || md.importedFrom !== undefined) continue
      const target = String(r.target ?? "")
      if (target.length === 0) continue
      // A STATIC SINGLE-MEMBER IMPORT (`import static java.util.Collections.sort;`) states
      // where an unqualified member name comes from (JLS 7.5.3) — the evidence the D7
      // `staticImport` CLAIM proposal rests on.
      if (MEMBER_LABELS.has(label) && index.staticImportPaths.has(target) && !declared.has(target)) {
        md.importedFrom = `${index.staticImportPaths.get(target)}.${target}`
        continue
      }
      if (!TYPE_LABELS.has(label)) continue
      const first = target.split(".")[0]
      if (first.length === 0 || declared.has(first)) continue
      const imported = index.importSinglePaths.get(first)
      if (!imported) continue
      const remainder = target.length > first.length ? target.slice(first.length) : ""
      // Refuse anything that is not a dotted Java name (a path, a URI, whitespace or
      // bracket fragments): the seam must not turn a non-name into a qualified name.
      if (remainder.length > 0) {
        let shapeOk = remainder.startsWith(".")
        for (let i = 1; shapeOk && i < remainder.length; i++) {
          const code = remainder.charCodeAt(i)
          if (code === 46) continue
          const isStart = (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 36 || code === 95
          const isPart = isStart || (code >= 48 && code <= 57)
          if (!isPart) { shapeOk = false; break }
          if (i > 0 && code !== 46) {
            const prev = remainder.charCodeAt(i - 1)
            const prevIsDot = prev === 46
            if (prevIsDot && !isStart) { shapeOk = false; break }
          }
        }
        if (!shapeOk) continue
      }
      md.importedFrom = remainder.length > 0 ? `${imported}${remainder}` : imported
    }
  }

  /**
   * Collect Uses relationships from field_access expressions (this.name, obj.method)
   */
  private collectFieldAccessUses(
    rootNode: Node,
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
    receiverTypes: JavaReceiverTypeIndex,
    projectIndex?: ProjectIndex,
  ) {
    // Walk with an enclosing-type scope so `this`/`super` receivers resolve to
    // the containing class/interface/enum instead of the literal keyword, and
    // an enclosing-METHOD scope for member-read attribution. JAD2 (M37 java
    // wave): reads sourced to the receiver variable (`cfg.limit` -> cfg) or the
    // type put edges from non-symbol nodes into the graph — the calls walk
    // attributes `cfg.helper()` to the enclosing METHOD, so the uses walk must
    // agree (two walks, one owner; php/objc/python family rule). M49 W15 #814:
    // this/super ALSO resolve to the method now — the TYPE-owner exception
    // (JAD2, "the swift precedent") was ruled out family-wide, and swift moved
    // with java in the same ruling.
    // M49 #739 (CONV-J-1): owner -> declared member names, resolved ONCE.
    // A bare identifier read is only a member read when it resolves to a
    // declared member of the enclosing type, and `symbols.some()` per
    // identifier would be O(N*S) on large files. Inherited members are NOT
    // walked (no hierarchy BFS here), so a subclass read of an inherited
    // field loses an edge rather than gaining a fabricated one — missing is
    // strictly better than false (M49 #299 precision rule).
    const membersByOwner = new Map<string, Set<string>>()
    for (const s of symbols) {
      const o = s.ownerName || s.scope
      if (!o) continue
      const set = membersByOwner.get(o)
      if (set) set.add(s.name)
      else membersByOwner.set(o, new Set([s.name]))
    }
    const stack: { node: Node; owner: string | null; method: string | null; locals: Set<string> }[] = [
      { node: rootNode, owner: null, method: null, locals: new Set<string>() },
    ]
    const seen = new Set<string>()
    while (stack.length > 0) {
      const item = stack.pop()!
      const { node, owner, method, locals } = item

      if (
        node.type === "class_declaration" ||
        node.type === "interface_declaration" ||
        node.type === "enum_declaration" ||
        node.type === "record_declaration" ||
        // M37.21 C17: member reads INSIDE an @interface body previously kept
        // the outer owner — @interface is a type declaration like the others,
        // so its member declarations must rebind the read owner.
        node.type === "annotation_type_declaration"
      ) {
        const nameNode = this.findChildByType(node, "identifier")
        const nextOwner = nameNode ? nameNode.text : owner
        for (let i = node.namedChildCount - 1; i >= 0; i--) {
          const child = node.namedChild(i)
          // #739: a type body opens a FRESH binding scope — an enclosing
          // method's locals must not suppress member reads in a nested class.
          if (child) stack.push({ node: child, owner: nextOwner, method: null, locals: new Set<string>() })
        }
        continue
      }

      // JAD2: method/constructor bodies rebind the read-owner. Nested/local
      // classes re-enter the type branch above; their bodies keep their own
      // methods. A body-less method (interface) has no reads to attribute.
      let nextMethod = method
      let nextLocals = locals
      if (
        node.type === "method_declaration" ||
        node.type === "constructor_declaration" ||
        node.type === "compact_constructor_declaration"
      ) {
        const nameNode = node.childForFieldName("name") || this.findChildByType(node, "identifier")
        // A ctor body's read-owner is the ENCLOSING TYPE, which is the symbol
        // that now carries the constructor's name (see the ctor-identity note in
        // the member branch). It used to be the literal "constructor", which
        // resolved to the ctor symbol only while ctors were named that way — the
        // same rename left this source dangling, and `uses` endpoints are joined
        // against symbols (R7). `owner` is the enclosing type here; the fallback
        // keeps the pre-fix spelling for a ctor whose owner the walk lost.
        nextMethod =
          node.type === "constructor_declaration" || node.type === "compact_constructor_declaration"
            ? (owner ?? "constructor")
            : nameNode?.text ?? method
        // #739 GATE B (CGD15 family rule): a name the CURRENT function binds
        // locally is not a member read. Without this, `int count = 5; return
        // count;` inside a method that also declares a field `count` would
        // fabricate uses(shadowed->count) — the false-edge class the ruling
        // ranks worse than a missing edge.
        nextLocals = this.collectBoundNames(node)
      }

      if (node.type === "field_access") {
        const parts = node.text.split(".")
        // JAVA-R-A-010 (review 2026-12-26): `Outer.this` (JLS 15.8.4) is a QUALIFIED this,
        // not a member read; the keyword must never be a relationship target.
        const qualifiedThis = parts.length >= 2 && parts[parts.length - 1] === "this"
        // JAVA-R-A-009 (review 2026-12-26, narrowed): a chain rooted at a RESERVED PLATFORM
        // package root (`java.util.List`, `javax.sql...`) has PACKAGE segments as intermediates
        // — segments no declaration can carry. The pure-field-chain fixture pins all-segments
        // fidelity for ordinary chains (`config.server.host`), so only platform-rooted chains
        // drop their intermediate segments; the member leaf is still emitted.
        const PLATFORM_ROOT = parts.length >= 2 && (parts[0] === "java" || parts[0] === "javax" || parts[0] === "jdk" || parts[0] === "sun" || parts[0] === "com" && parts[1] === "sun")
        const intermediateOfPlatformChain = PLATFORM_ROOT &&
          node.parent?.type === "field_access" &&
          node.parent.childForFieldName("object")?.startIndex === node.startIndex
        if (parts.length >= 2 && !qualifiedThis && !intermediateOfPlatformChain) {
          const first = parts[0]
          const readOwner = method ?? owner
          // M49 W15 #814 (owner rule: converge on METHOD source). JAD2 sourced
          // this/super reads to the enclosing TYPE ("a self-read is a read of
          // the type's member — the swift precedent"), while every OTHER
          // receiver already resolved to the method. The swift precedent moved
          // in this same ruling, so the exception is gone: the enclosing
          // method is the actor that reads, and `x calls read` + `read uses
          // count` now composes into reachability.
          const source = first === "this" || first === "super" ? (method ?? owner ?? first) : readOwner ?? first
          // JAD1 (M37 java wave): assignment LHS is a WRITE, not a read —
          // `this.x = v` emitted a bogus uses edge for x (every other
          // managed-OO analyzer gates this: php/python/csharp/dart). The
          // array_access write below shares the same parent gate.
          const parent = node.parent
          // F1 audit 2026-09-04: the pinned java grammar emits
          // assignment_expression (not `assignment` — that was a dead literal,
          // though the || with the real type kept the gate working).
          const lhs = parent && parent.type === "assignment_expression" ? parent.namedChild(0) : null
          const isWrite = !!lhs && lhs.startIndex === node.startIndex && lhs.endIndex === node.endIndex
          const key = `${source}.${parts[parts.length - 1]}`
          if (!isWrite && !seen.has(key)) {
            seen.add(key)
            // RECEIVER TYPING ON READS (the same store channel as calls — see the
            // JavaReceiverTypeIndex contract above the class). A read's TARGET is
            // the member leaf, so for `config.timeout` the edge says `read ->
            // timeout` and nothing names the type that declares it; `metadata.owner`
            // is the channel production already resolves member rows through
            // (member-owner-resolution.ts), and `ownerEvidence` prices which
            // declaration proved it. Only receiver-VARIABLE shapes resolve here
            // (field/param/local/return evidence); `this.x` / `super.x` /
            // class-qualified reads stay owner-less on purpose, because their
            // receiver is not one of the four declaration classes the contract
            // names — a wrong owner is worse than none (the store withdraws the
            // name binding then declines).
            const readReceiver = this.javaReceiverOwnerType(node, receiverTypes, projectIndex, "uses")
            relationships.push({
              source,
              target: parts[parts.length - 1],
              type: ASTEngine.RelationshipType.Uses,
              confidence: 0.6,
              // M59 (#825): the READ is where the field NAME is written — the
              // `field` node, not the field_access (which starts at its
              // receiver, the same defect class as the call site).
              ...this.lineField(node.childForFieldName("field"), node),
              metadata: {
                isFieldAccess: true,
                ...(readReceiver ? { owner: readReceiver.type, ownerEvidence: readReceiver.evidence } : {}),
              },
            })
          }
        }
      }

      // M14 #419 G1: array reads/writes (xs[i]) are USES of the array
      // expression and must be visible to the graph. The grammar names the
      // operands via fields 'array' and 'index' (verified against the pinned
      // wasm). Bare identifiers resolve to the enclosing type (consistent
      // with this.x -> uses:A->x); dotted arrays resolve to the receiver and
      // dedupe against the field_access emission above (obj.rows[i] emits
      // one uses:obj->rows edge, not two).
      if (node.type === "array_access") {
        const arrayNode = node.childForFieldName("array")
        if (arrayNode) {
          // JAD1: array-assignment LHS (xs[0] = v) is a WRITE — the pre-fix
          // code emitted uses for it.
          const parent = node.parent
          // F1 audit: assignment_expression is the real node type.
          const lhs = parent && parent.type === "assignment_expression" ? parent.namedChild(0) : null
          const isWrite = !!lhs && lhs.startIndex === node.startIndex && lhs.endIndex === node.endIndex
          const at = arrayNode.type
          let source: string | null = null
          let target: string | null = null
          if (at === "identifier") {
            const readOwner = method ?? owner
            source = readOwner ?? arrayNode.text
            target = arrayNode.text
          } else if (at === "field_access" || at === "scoped_identifier") {
            const parts = arrayNode.text.split(".")
            if (parts.length >= 2) {
              const first = parts[0]
              const readOwner = method ?? owner
              // #814: same convergence as the field_access site above.
              source = first === "this" || first === "super" ? (method ?? owner ?? first) : readOwner ?? first
              target = parts[parts.length - 1]
            }
          }
          if (source && target && !isWrite) {
            const key = `${source}.${target}`
            if (!seen.has(key)) {
              seen.add(key)
              relationships.push({
                source,
                target,
                type: ASTEngine.RelationshipType.Uses,
                confidence: 0.6,
                // M59 (#825): the array read is named by the array expression.
                ...this.lineField(arrayNode, node),
                metadata: { isArrayAccess: true },
              })
            }
          }
        }
      }
      // M49 #739 (CONV-J-1): BARE identifier reads. Pre-fix only field_access
      // and array_access were scanned, so `return count;` on a declared field
      // emitted NOTHING while `return this.count;` emitted uses(m->count) —
      // probe-confirmed on the pinned grammar (java dotted=1, bare=0). Mirrors
      // the #744 javascript bare-read block; csharp already emits both shapes.
      // GATE A: the name must resolve to a DECLARED MEMBER of the enclosing
      // type (membersByOwner above). GATE B: it must not be bound by the
      // current function (`locals`) and must not be a write, a callee, a
      // declaration's own name, or an annotation's name.
      if (node.type === "identifier") {
        const txt = node.text
        if (txt !== "this" && txt !== "super") {
          const parent = node.parent
          const memberish =
            parent?.type === "field_access" ||
            parent?.type === "method_invocation" ||
            parent?.type === "scoped_identifier" ||
            parent?.type === "array_access"
          const annotationName =
            parent?.type === "marker_annotation" || parent?.type === "annotation"
          const declName =
            (parent?.type === "variable_declarator" ||
              parent?.type === "formal_parameter" ||
              parent?.type === "method_declaration" ||
              parent?.type === "constructor_declaration" ||
              parent?.type === "class_declaration" ||
              parent?.type === "interface_declaration" ||
              parent?.type === "enum_declaration" ||
              parent?.type === "record_declaration" ||
              parent?.type === "annotation_type_declaration" ||
              parent?.type === "enum_constant" ||
              parent?.type === "catch_formal_parameter" ||
              parent?.type === "enhanced_for_statement" ||
              // A COMPACT CONSTRUCTOR (JLS 8.10.4) and an ANNOTATION TYPE ELEMENT
              // (JLS 9.6.1) both NAME a member: `R { ... }` and `Class<?> value();`.
              // The first is the constructor's own name and the second is an element
              // declaration, so neither is a read of an enclosing member — but the
              // list above did not include them and probe on the pinned grammar
              // showed both fabricated a bare read: record R(int x) { R { ... } }
              // emitted `uses R -> R` and `@interface Ann { List<String> list(); }`
              // emitted `uses Ann -> list`. A name is not a read; GATE A below then
              // let the fabricated edge through because the member map carried it.
              parent?.type === "compact_constructor_declaration" ||
              parent?.type === "annotation_type_element_declaration") &&
            parent.childForFieldName("name")?.startIndex === node.startIndex
          let isWrite = false
          if (parent?.type === "assignment_expression") {
            const lhs = parent.childForFieldName("left") ?? parent.namedChild(0)
            isWrite = !!lhs && lhs.startIndex === node.startIndex
          }
          // JAVA-R2-C-002 (round-2 review, 2026-12-27): a RECORD PATTERN's type is the first
          // child of `record_pattern` (`o instanceof Point(int x)`), and the grammar names it
          // with an `identifier` node. The bare-read block treated it as a read of an
          // enclosing member of the same name, fabricating `uses -> Point` (measured in the
          // arm: `LightGrid.onPaint -> RedrawCell`, owner absent, kind noMember). A pattern
          // type is a TYPE reference (emitted separately as `references record_pattern`), never
          // a member read. `instanceof Point p` uses type_identifier, so only the record form
          // needs this.
          const recordPatternType =
            parent?.type === "record_pattern" &&
            parent.namedChild(0)?.type === "identifier" &&
            parent.namedChild(0)?.startIndex === node.startIndex
          // JAVA-W3-C-001 (wave-3 review, 2026-12-28): a METHOD REFERENCE's two operands —
          // the receiver (`f::hashCode`, `A::staticWork`) and the method name — are not
          // member READS. The bare-read block treated a field receiver and a method name that
          // happen to match an enclosing declared member as reads of it: probe
          // `Runnable a = this::childWork; Runnable b = f::hashCode; Runnable c = A::staticWork;`
          // emitted `uses refs -> childWork` / `-> f` / `-> staticWork` (all `isBareRead`, owner
          // this). A method reference publishes its own `calls` edge to the method; a bare read
          // here is a fabrication. Only the `identifier` form is affected — `this`/`super` are
          // already excluded by txt, and an expression receiver (`Widget.create()`) is memberish.
          const methodRefOperand =
            parent?.type === "method_reference" &&
            (parent.namedChild(0)?.startIndex === node.startIndex ||
              parent.namedChild(parent.namedChildCount - 1)?.startIndex === node.startIndex)
          const isDeclaredMember = !!owner && (membersByOwner.get(owner)?.has(txt) ?? false)
          // METHOD source, not type source. M49 W15 #814 is an OWNER RULING, not a
          // preference: the family (java/javascript/swift, with python/dart/cpp already
          // agreeing) attributes a member read to the METHOD that performs it, so that
          // `x calls read` + `read uses count` composes into reachability. This block
          // used to source the bare form at the TYPE (`owner ?? method`) with a comment
          // claiming "this lane's truth expects" four type-sourced rows — and that claim
          // is unsupported: the java `uses` oracle (differential.ts deriveJavaUsesTruth)
          // wildcards the source as `(expr)`, so method-sourcing produces no false
          // negative there, while the ruling's own fixture pair forbids exactly the
          // spelling this block emitted. The inconsistency was visible in ONE body: the
          // dotted read of `this.count` was method-sourced (fixture member-read-source)
          // while the bare `count` read beside it was type-sourced. The defect had a
          // fixture and two mutants waiting for it — bare-member-read-uses pinned
          // `from: bare` and stayed RED, and java/bare-read-type-attribution (re-source
          // bare reads to the type) SURVIVED the mutation suite because the mutant and
          // the live code were the same shape. With this fix the fixture passes and the
          // mutant dies.
          const readSource = method ?? owner
          const key = readSource ? `${readSource}.#${txt}` : null
          if (
            !memberish &&
            !annotationName &&
            !declName &&
            !isWrite &&
            !recordPatternType &&
            !methodRefOperand &&
            !locals.has(txt) &&
            isDeclaredMember &&
            readSource &&
            key &&
            !seen.has(key)
          ) {
            seen.add(key)
            // DEPTH CAMPAIGN (2026-10-19): a BARE read is an implicit-`this` member read
            // (JLS 15.8.3), so the declaring type is the ENCLOSING TYPE — the first
            // evidence the calls wall shares. Attached only when the store can use it
            // (complete index; the type is declared exactly once; the member is in the
            // type's chain), the same guard the calls classes use, because an owner the
            // channel cannot resolve would withdraw the name binding for nothing.
            let bareOwner: string | null = null
            if (
              owner &&
              this.javaTypeEligible(owner, receiverTypes, projectIndex) &&
              this.javaOwnerResolvable(owner, txt, "uses", receiverTypes, projectIndex)
            ) {
              bareOwner = owner
            }
            relationships.push({
              source: readSource,
              target: txt,
              type: ASTEngine.RelationshipType.Uses,
              // 1.0, not the 0.6 an inferred read carries. This edge is gated on
              // `isDeclaredMember`, i.e. the owner was CHECKED to declare the member
              // (`membersByOwner`), so "this type declares this field" is verified rather
              // than guessed. At 0.6 the harness classified it as emitted-but-not-claimed
              // (below the 0.7 threshold) while truth says "resolved" -- a false negative
              // for a correct edge.
              confidence: 1.0,
              // M59 (#825): the bare read IS its identifier node.
              line_number: node.startPosition.row + 1,
              metadata: { isBareRead: true, ...(bareOwner ? { owner: bareOwner, ownerEvidence: "this" } : {}) },
            })
          }
        }
      }

      for (let i = node.namedChildCount - 1; i >= 0; i--) {
        const child = node.namedChild(i)
        if (child) stack.push({ node: child, owner, method: nextMethod, locals: nextLocals })
      }
    }
  }

  /**
   * M49 #739 GATE B: the names a function body BINDS — parameters, locals,
   * catch/enhanced-for/lambda/resource bindings. A bare read of any of these
   * is not a member read (CGD15 family rule shared with c/cpp).
   *
   * Deliberately method-wide rather than block-scoped: a local declared AFTER
   * a use still suppresses that use, which can only LOSE an edge, never
   * fabricate one — the correct direction under the precision rule. Nested
   * type bodies reset this set (the class branch above), so a nested class's
   * member reads are never suppressed by the enclosing method.
   */
  private collectBoundNames(fnNode: Node): Set<string> {
    const names = new Set<string>()
    const stack: Node[] = [fnNode]
    while (stack.length > 0) {
      const n = stack.pop()!
      if (
        n.type === "variable_declarator" ||
        n.type === "formal_parameter" ||
        n.type === "catch_formal_parameter" ||
        n.type === "enhanced_for_statement" ||
        n.type === "resource"
      ) {
        const nm = n.childForFieldName("name") || this.findChildByType(n, "identifier")
        if (nm) names.add(nm.text)
      } else if (n.type === "lambda_expression") {
        const params = n.childForFieldName("parameters")
        if (params) {
          if (params.type === "identifier") names.add(params.text)
          else for (let i = 0; i < params.namedChildCount; i++) {
            const c = params.namedChild(i)
            if (c) names.add(c.text)
          }
        }
      } else if (n.type === "instanceof_expression") {
        // `o instanceof String y` — the grammar names the binder via the `name` FIELD on the
        // instanceof node itself (no type_pattern wrapper), so the type_pattern arm below never
        // saw it. Probe `PatDecl.java`: `uses p -> y` line 6 before this.
        const nb = n.childForFieldName("name")
        if (nb && nb.type === "identifier") names.add(nb.text)
      } else if (n.type === "type_pattern" || n.type === "record_pattern_component") {
        // JAVA-R2-C-009 (round-2 review, 2026-12-27): a TYPE-PATTERN binder
        // (`o instanceof String y`, `case Integer x ->`) and a record-decomposition component
        // (`case Pair(Integer x, String s)`) declare a variable; that identifier is the LAST
        // identifier child and is NOT a bare member read. Without this the bare-read block
        // emitted `uses -> y` / `uses -> x` (read as an enclosing field of the same name) when
        // a field shared the binder's name — probe `PatDecl.java`: `uses p -> y` line 6 and
        // `uses q -> x` line 9 before, both gone after.
        let lastId: Node | null = null
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (c && c.type === "identifier") lastId = c
        }
        // A type_pattern's last identifier is the binder; its type is a type node, never an
        // identifier. A record_pattern_component's last identifier is the component binder.
        if (lastId) names.add(lastId.text)
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) stack.push(c)
      }
    }
    return names
  }

  private childText(node: Node, type: string): string | null {
    const child = this.findChildByType(node, type)
    return child ? child.text : null
  }

  private getJavaModifiers(node: Node): string[] {
    const modifiers: string[] = []
    const modifiersNode = this.findChildByType(node, "modifiers")
    if (modifiersNode) {
      for (let i = 0; i < modifiersNode.childCount; i++) {
        const modifier = modifiersNode.child(i)
        // Accept unnamed modifiers (like 'public', 'static') and ignore annotations
        if (modifier && !stringIncludes(modifier.type, "annotation")) {
          modifiers.push(modifier.text)
        }
      }
    }
    return modifiers
  }

  private getJavaAnnotations(node: Node): string[] {
    const annotations: string[] = []
    // Unification (claim 22): getJavaAnnotations and getJavaAnnotationNames
    // used different node sources — the former read ONLY modifiers children,
    // the latter fell back to the node itself. Annotations live in the
    // modifiers node in this grammar, but a grammar revision moving them
    // would silently split the two readers. Both now share the same lookup.
    const modifiersNode = this.findChildByType(node, "modifiers")
    const target = modifiersNode || node
    for (let i = 0; i < target.namedChildCount; i++) {
      const child = target.namedChild(i)
      if (child && (child.type === "annotation" || child.type === "marker_annotation")) {
        annotations.push(child.text)
      }
    }
    return annotations
  }

  /**
   * The NAME child of an annotation / marker_annotation node — the annotation
   * TYPE as the file wrote it. The grammar serializes it as
   * `$._name = choice(identifier, scoped_identifier)` (probe-verified: `@Override`
   * has a direct `identifier`, `@org.springframework.stereotype.Service` a
   * `scoped_identifier`), and `findChildByType` only inspects DIRECT children, so
   * an identifier inside an argument list can never be mistaken for the name.
   */
  private javaAnnotationNameNode(ann: Node): Node | null {
    return this.findChildByType(ann, "identifier") || this.findChildByType(ann, "scoped_identifier")
  }

  /** The declaration kinds whose annotations this lane attributes to a published
   *  name. Every entry is a node type of the pinned tree-sitter-java grammar; the
   *  list is exhaustive for the positions Java permits a type annotation in
   *  (`modifiers`, type-use, parameter, type-parameter, receiver, record
   *  component, enum constant). */
  private static readonly JAVA_ANNOTATED_DECLARATIONS: ReadonlySet<string> = new Set([
    "class_declaration", "interface_declaration", "enum_declaration",
    "record_declaration", "annotation_type_declaration", "module_declaration",
    "method_declaration", "constructor_declaration", "compact_constructor_declaration",
    "annotation_type_element_declaration", "field_declaration",
    "constant_declaration", "local_variable_declaration", "enum_constant",
    "formal_parameter", "spread_parameter", "catch_formal_parameter",
    "receiver_parameter", "type_parameter",
  ])

  /** Positions whose annotated thing is NOT a published symbol of its own: the
   *  annotation belongs to the declaration that carries the position. */
  private static readonly JAVA_ANNOTATION_CARRIER_POSITIONS: ReadonlySet<string> = new Set([
    "formal_parameter", "spread_parameter", "catch_formal_parameter",
    "receiver_parameter", "type_parameter", "local_variable_declaration",
  ])

  /**
   * The declaration an annotation node decorates, found by climbing ancestors to
   * the first node type in JAVA_ANNOTATED_DECLARATIONS.
   *
   * WHY A CLIMB AND NOT `parent.parent`: a declaration annotation sits under the
   * declaration's `modifiers` child (one hop), but a TYPE-USE annotation
   * (`List<@Nullable String>`, JLS 9.7.4) is nested inside the type node
   * (`annotated_type` > `type_arguments` > `generic_type` > …), and a parameter /
   * record-component annotation sits under `formal_parameter`'s modifiers. The
   * fixed-hop version would work for exactly one of those shapes and silently
   * emit nothing for the others.
   */
  private javaAnnotatedDeclarationNode(ann: Node): Node | null {
    let cur: Node | null = ann.parent
    let guard = 0
    while (cur && guard++ < 64) {
      if (RealJavaAnalyzer.JAVA_ANNOTATED_DECLARATIONS.has(cur.type)) return cur
      cur = cur.parent
    }
    return null
  }

  /** The name of the nearest enclosing named declaration (method / constructor /
   *  type), used for positions that publish no symbol of their own. */
  private javaEnclosingDeclarationName(node: Node): string | undefined {
    let cur: Node | null = node.parent
    let guard = 0
    while (cur && guard++ < 64) {
      const named = this.findChildByType(cur, "type_identifier")
      if (
        cur.type === "class_declaration" || cur.type === "interface_declaration" ||
        cur.type === "enum_declaration" || cur.type === "record_declaration" ||
        cur.type === "annotation_type_declaration" || cur.type === "module_declaration" ||
        cur.type === "method_declaration" || cur.type === "constructor_declaration" ||
        cur.type === "compact_constructor_declaration" ||
        cur.type === "annotation_type_element_declaration"
      ) {
        const namedChild =
          cur.childForFieldName("name") ||
          this.findChildByType(cur, "identifier") ||
          named
        if (namedChild) return namedChild.text
      }
      cur = cur.parent
    }
    return undefined
  }

  /**
   * The names an annotation edge is emitted FROM, with the annotated declaration's
   * node type beside each. See the `annotation` branch in the walk for the
   * contract; this helper exists so the branch reads as one edge shape.
   */
  private javaAnnotatedDeclarationSources(ann: Node, parentContext: any): Array<{ name: string; declKind: string }> {
    const fallback: Array<{ name: string; declKind: string }> = parentContext?.name
      ? [{ name: String(parentContext.name), declKind: "enclosing_scope" }]
      : []
    const decl = this.javaAnnotatedDeclarationNode(ann)
    if (!decl) {
      // PACKAGE ANNOTATION (JLS 7.4.1 — `@Deprecated package p;`, the package-info.java
      // shape). The annotated declaration is the PACKAGE, which publishes no symbol, so
      // the source is the package NAME: that is the only identity the file states, and
      // the package's `exports` rows are published under the same name. Found by walking
      // to the root rather than by reading `currentPackage`, because the annotation is
      // written BEFORE the package declaration and the walk has not set the package yet
      // when it visits the annotation.
      let root: Node | null = ann
      let rootGuard = 0
      while (root.parent && root.type !== "program" && rootGuard++ < 64) root = root.parent
      if (root.type === "program") {
        for (let i = 0; i < root.namedChildCount; i++) {
          const top = root.namedChild(i)
          if (!top || top.type !== "package_declaration") continue
          const pkgName = this.findChildByType(top, "scoped_identifier") || this.findChildByType(top, "identifier")
          if (pkgName) return [{ name: pkgName.text, declKind: "package_declaration" }]
        }
      }
      return fallback
    }
    const declKind = decl.type

    // Fields and constants publish one symbol PER DECLARATOR (JLS 8.3.1: one
    // annotation on `@Deprecated int a, b;` applies to both variables), so each
    // declarator gets its own edge. A LOCAL publishes no symbol at all, so its
    // annotation is attributed to the carrying declaration below.
    if (declKind === "field_declaration" || declKind === "constant_declaration") {
      const names: Array<{ name: string; declKind: string }> = []
      for (let i = 0; i < decl.namedChildCount; i++) {
        const c = decl.namedChild(i)
        if (!c || c.type !== "variable_declarator") continue
        const n = c.childForFieldName("name") || this.findChildByType(c, "identifier")
        if (n) names.push({ name: n.text, declKind })
      }
      return names.length > 0 ? names : fallback
    }

    if (RealJavaAnalyzer.JAVA_ANNOTATION_CARRIER_POSITIONS.has(declKind)) {
      const carrier = this.javaEnclosingDeclarationName(decl)
      return carrier ? [{ name: carrier, declKind }] : fallback
    }

    const ownName =
      decl.childForFieldName("name") ||
      this.findChildByType(decl, "identifier") ||
      this.findChildByType(decl, "type_identifier")
    return ownName ? [{ name: ownName.text, declKind }] : fallback
  }

  // ── RECEIVER TYPING — the pre-pass and the resolver ─────────────────────────────────────────────

  /**
   * Build the per-file receiver-type index in ONE pre-pass over the same tree.
   *
   * WHY A PRE-PASS. The main walk is single-pass and visits a call site before it
   * visits declarations written BELOW it — `x.foo()` above `void foo()` is the
   * normal shape, not the exception — and Java allows fields and methods in any
   * order. Reading what the file states therefore has to happen before the
   * emission that consumes it. The pre-pass visits the same tree and emits nothing.
   *
   * WHAT IS INDEXED, and each entry is a DECLARATION, not an inference:
   *   * type scopes (class/interface/enum/record/@interface bodies, plus anonymous
   *     class bodies) with their FIELDS;
   *   * method/constructor scopes with their FORMAL PARAMETERS, and their LOCALS
   *     (a local is recorded with its enclosing block's range, so a declaration in
   *     a sibling block cannot bind a use outside it);
   *   * method name -> declared return type, only when this file declares it and
   *     the name has ONE distinct return type in the file (an overload set with
   *     differing return types is refused, not guessed);
   *   * type names declared in the file and single-type-import local names, which
   *     is how a CLASS-QUALIFIED static call (`Helper.help()`) is told apart from a
   *     variable read.
   */
  private collectJavaReceiverTypeIndex(rootNode: Node): JavaReceiverTypeIndex {
    const index: JavaReceiverTypeIndex = {
      methodScopes: [],
      typeScopes: [],
      typeNames: new Set(),
      typeKindsByName: new Map(),
      importSingleTypes: new Set(),
      importSinglePaths: new Map(),
      methodReturns: new Map(),
      typeMethodReturns: new Map(),
      typeScopesByName: new Map(),
      staticImportLeaves: new Set(),
      hasStaticOnDemand: false,
      staticImportPaths: new Map(),
      wildcardPackages: [],
    }
    const TYPE_DECLARATIONS = new Set([
      "class_declaration", "interface_declaration", "enum_declaration",
      "record_declaration", "annotation_type_declaration",
    ])
    const BLOCK_NODES = new Set([
      "block", "constructor_body", "switch_block", "for_statement", "enhanced_for_statement",
      "try_statement", "catch_clause", "finally_clause", "synchronized_statement", "lambda_expression",
      "static_initializer",
    ])

    const addFields = (scope: JavaTypeScope, body: Node): void => {
      for (let i = 0; i < body.namedChildCount; i++) {
        const child = body.namedChild(i)
        if (!child) continue
        // enum bodies keep their fields behind `enum_body_declarations`; descend one level.
        if (child.type === "enum_body_declarations") {
          for (let j = 0; j < child.namedChildCount; j++) {
            const inner = child.namedChild(j)
            if (inner && (inner.type === "field_declaration" || inner.type === "constant_declaration")) {
              this.addJavaDeclaredMembers(inner, "field", scope, body, index)
            }
          }
          continue
        }
        if (child.type === "field_declaration" || child.type === "constant_declaration") {
          this.addJavaDeclaredMembers(child, "field", scope, body, index)
        }
      }
    }
    /** Member names + enum-constant bindings, filled when the type scope is made.
     *  Enum constants are receivers with a statically known type (JLS 8.9.1: the
     *  constant's type IS the enum), so they are recorded exactly like fields. */
    const addMemberNamesAndEnumConstants = (scope: JavaTypeScope, body: Node): void => {
      const names = scope.memberNames
      const methods = scope.methodNames
      if (!names) return
      const addName = (decl: Node | null | undefined): void => {
        if (!decl) return
        const nameNode = decl.childForFieldName("name")
        if (nameNode && nameNode.text) {
          names.add(nameNode.text)
          if (decl.type === "method_declaration" || decl.type === "constructor_declaration" || decl.type === "annotation_type_element_declaration") {
            methods?.add(nameNode.text)
          }
          return
        }
        // A FIELD declares its names on VARIABLE_DECLARATOR children (`int a, b;`), not on a
        // `name` field — the first version of this reader missed every field, so `this.x`
        // reads and implicit-`this` calls could not see the enclosing type's own fields.
        if (decl.type === "field_declaration" || decl.type === "constant_declaration") {
          for (let k = 0; k < decl.namedChildCount; k++) {
            const d = decl.namedChild(k)
            if (!d || d.type !== "variable_declarator") continue
            const n = d.childForFieldName("name")
            if (n && n.text) names.add(n.text)
          }
        }
      }
      for (let i = 0; i < body.namedChildCount; i++) {
        const child = body.namedChild(i)
        if (!child) continue
        if (child.type === "enum_body_declarations") {
          for (let j = 0; j < child.namedChildCount; j++) addName(child.namedChild(j))
          continue
        }
        if (
          child.type === "method_declaration" || child.type === "constructor_declaration" ||
          child.type === "compact_constructor_declaration" || child.type === "field_declaration" ||
          child.type === "constant_declaration" || TYPE_DECLARATIONS.has(child.type)
        ) {
          addName(child)
          continue
        }
        if (child.type === "enum_constant") {
          const nameNode = child.childForFieldName("name") || this.findChildByType(child, "identifier")
          if (!nameNode || !nameNode.text) continue
          names.add(nameNode.text)
          if (scope.name) {
            scope.members.set(nameNode.text, {
              type: scope.name, evidence: "field",
              declStart: child.startIndex, scopeStart: scope.start, scopeEnd: scope.end,
            })
          }
        }
      }
    }
    const makeTypeScope = (body: Node, name?: string, parents?: string[]): JavaTypeScope => {
      const scope: JavaTypeScope = {
        start: body.startIndex, end: body.endIndex, members: new Map(),
        name, parents, memberNames: new Set(), methodNames: new Set(),
      }
      addFields(scope, body)
      addMemberNamesAndEnumConstants(scope, body)
      if (name) index.typeScopesByName.set(name, scope)
      index.typeScopes.push(scope)
      return scope
    }
    const makeBodyScope = (n: Node): JavaTypeScope => {
      const body = this.findChildByType(n, "block") || this.findChildByType(n, "constructor_body")
      const scope: JavaTypeScope = {
        start: body ? body.startIndex : n.startIndex,
        end: body ? body.endIndex : n.endIndex,
        members: new Map(),
      }
      const params = this.findChildByType(n, "formal_parameters")
      if (params) {
        for (let i = 0; i < params.namedChildCount; i++) {
          const p = params.namedChild(i)
          if (!p) continue
          if (p.type !== "formal_parameter" && p.type !== "spread_parameter") continue
          const typeNode = p.childForFieldName("type")
          const nameNode = p.childForFieldName("name") || this.findChildByType(p, "identifier")
          const arrayBinding = this.javaArrayBindingType(typeNode)
          const typeName = arrayBinding ? arrayBinding.type : this.javaDeclaredTypeBaseName(typeNode)
          if ((typeName || arrayBinding) && nameNode) {
            scope.members.set(nameNode.text, {
              type: typeName ?? "", evidence: "param",
              declStart: p.startIndex, scopeStart: scope.start, scopeEnd: scope.end,
              ...(arrayBinding ? { isArray: true } : {}),
            })
          }
        }
      }
      index.methodScopes.push(scope)
      return scope
    }

    const visit = (n: Node, methodScope: JavaTypeScope | null, typeScopes: JavaTypeScope[], block: Node | null): void => {
      const t = n.type
      let nextMethod = methodScope
      let nextTypeScopes = typeScopes
      const nextBlock = BLOCK_NODES.has(t) ? n : block
      if (TYPE_DECLARATIONS.has(t)) {
        const nameNode = n.childForFieldName("name")
        const typeName = nameNode?.text
        if (typeName) {
          index.typeNames.add(typeName)
          index.typeKindsByName.set(typeName, t)
        }
        const body =
          this.findChildByType(n, "class_body") ||
          this.findChildByType(n, "enum_body") ||
          this.findChildByType(n, "interface_body") ||
          this.findChildByType(n, "annotation_type_body")
        if (body) {
          nextTypeScopes = [...typeScopes, makeTypeScope(body, typeName, typeName ? this.javaDeclaredParentNames(n) : undefined)]
        }
      }
      if (t === "object_creation_expression") {
        // An anonymous class body declares real fields and methods; calls inside it
        // must resolve against ITS fields first, not the enclosing type's. It has NO
        // declared name (so it can never be an owner) but its creation type IS its
        // superclass, which is what a `super.m()` inside the body resolves against.
        const body = this.findChildByType(n, "class_body")
        if (body) {
          const superNode =
            this.findChildByType(n, "type_identifier") ||
            this.findChildByType(n, "generic_type") ||
            this.findChildByType(n, "scoped_type_identifier")
          const superName = superNode ? this.javaDeclaredTypeBaseName(superNode) : null
          nextTypeScopes = [...typeScopes, makeTypeScope(body, undefined, superName ? [superName] : undefined)]
        }
      }
      if (t === "method_declaration" || t === "constructor_declaration" || t === "compact_constructor_declaration") {
        nextMethod = makeBodyScope(n)
        if (t === "method_declaration") {
          const nameNode = n.childForFieldName("name")
          const returnType = this.javaDeclaredTypeBaseName(n.childForFieldName("type"))
          if (nameNode && returnType) {
            const set = index.methodReturns.get(nameNode.text) ?? new Set<string>()
            set.add(returnType)
            index.methodReturns.set(nameNode.text, set)
            // JAVA-W3-C-002: also record the return type under the DECLARING type.
            const enclosingType = [...typeScopes].reverse().find((sc) => sc.name !== undefined)?.name
            if (enclosingType) {
              const perType = index.typeMethodReturns.get(enclosingType) ?? new Map<string, Set<string>>()
              const typeSet = perType.get(nameNode.text) ?? new Set<string>()
              typeSet.add(returnType)
              perType.set(nameNode.text, typeSet)
              index.typeMethodReturns.set(enclosingType, perType)
            }
          }
        }
      }
      if (t === "import_declaration") {
        // BOTH facts are NODE facts, not text matches: the grammar gives `static`
        // as an unnamed keyword child and the wildcard as an `asterisk` node. The
        // first version of this read `n.text` with a regex, which the R2 register
        // forbids in analyzers (probe-verified: the no-regex gate counted it).
        let isStatic = false
        for (let ci = 0; ci < n.childCount; ci++) {
          const childNode = n.child(ci)
          if (childNode && childNode.type === "static") { isStatic = true; break }
        }
        const isWildcard = this.findChildByType(n, "asterisk") !== null
        if (isStatic) {
          // JLS 7.5.3/7.5.4: a static import brings a MEMBER (or a container's members)
          // into the file's unqualified scope. Recorded so the `this` receiver class can
          // refuse an unqualified call the enclosing type does not own.
          const staticName = this.findChildByType(n, "scoped_identifier") || this.findChildByType(n, "identifier")
          if (staticName) {
            const text = staticName.text
            const leaf = text.slice(text.lastIndexOf(".") + 1)
            if (isWildcard) index.hasStaticOnDemand = true
            else if (leaf) {
              index.staticImportLeaves.add(leaf)
              const container = text.slice(0, text.lastIndexOf("."))
              if (container.length > 0) index.staticImportPaths.set(leaf, container)
            }
          }
        }
        // JAVA-W6-D-001: a non-static type-import-on-demand names a PACKAGE this file brings
        // into scope (JLS 7.5.2) — the evidence for a `wildcardOwner` claim.
        if (!isStatic && isWildcard) {
          const pkgNode = this.findChildByType(n, "scoped_identifier") || this.findChildByType(n, "identifier")
          const pkg = String(pkgNode?.text ?? "").trim()
          if (pkg.length > 0 && !index.wildcardPackages.includes(pkg)) index.wildcardPackages.push(pkg)
        }
        if (!isStatic && !isWildcard) {
          const nameNode = this.findChildByType(n, "scoped_identifier") || this.findChildByType(n, "identifier")
          if (nameNode) {
            const text = nameNode.text
            const leaf = text.slice(text.lastIndexOf(".") + 1)
            if (leaf) {
              index.importSingleTypes.add(leaf)
              index.importSinglePaths.set(leaf, text)
            }
          }
        }
      }
      if (t === "lambda_expression") {
        // A LAMBDA PARAMETER is a typed formal parameter and therefore one of the
        // contract's four evidence classes. Its scope is the lambda node; the
        // enclosing method's locals stay reachable because javaReceiverOwnerType
        // searches EVERY covering method scope, innermost first, rather than only
        // the innermost one.
        const lambdaScope: JavaTypeScope = { start: n.startIndex, end: n.endIndex, members: new Map() }
        const paramsNode = n.childForFieldName("parameters")
        const paramChildren: any[] = paramsNode
          ? (paramsNode.type === "identifier" ? [paramsNode] : Array.from({ length: paramsNode.namedChildCount }, (_: unknown, i: number) => paramsNode.namedChild(i)))
          : []
        for (const p of paramChildren) {
          if (!p) continue
          if (p.type !== "formal_parameter" && p.type !== "spread_parameter" && p.type !== "identifier") continue
          const typeNode = p.type === "identifier" ? null : p.childForFieldName("type")
          const nameNode = p.type === "identifier" ? p : (p.childForFieldName("name") || this.findChildByType(p, "identifier"))
          const lambdaType = this.javaDeclaredTypeBaseName(typeNode)
          if (lambdaType && nameNode) {
            lambdaScope.members.set(nameNode.text, {
              type: lambdaType, evidence: "param",
              declStart: p.startIndex, scopeStart: lambdaScope.start, scopeEnd: lambdaScope.end,
            })
          } else if (nameNode) {
            // JAVA-R2-C-001: an UNTYPED lambda parameter declares no type, so no owner can be
            // attached — but it still shadows an enclosing field of the same name.
            if (!lambdaScope.shadowedNames) lambdaScope.shadowedNames = new Map()
            lambdaScope.shadowedNames.set(nameNode.text, p.startIndex)
          }
        }
        index.methodScopes.push(lambdaScope)
        nextMethod = lambdaScope
      }
      if (t === "local_variable_declaration" && methodScope) {
        const scopeNode = block ?? (n.parent ?? n)
        this.addJavaDeclaredMembers(n, "local", methodScope, scopeNode, index)
      }
      // JAVA-R-A-006 (review 2026-12-26): PATTERN VARIABLES bind a name to a type the file
      // writes — `instanceof Box b` and `case B b ->`. The pre-pass recorded params/locals/
      // catch/for/resource/lambda/var only, so a call on the variable had no owner. Flow
      // scoping is approximated by the enclosing block / switch rule (a superset), and the
      // range test + newest-first scan below keep a nearer local winning.
      if (methodScope && t === "instanceof_expression") {
        const rightType = n.childForFieldName("right") || this.findChildByType(n, "type_identifier")
        const patName = n.childForFieldName("name")
        const patType = this.javaDeclaredTypeBaseName(rightType)
        if (patName && patType) {
          let scopeNode: Node = n
          let climb: Node | null = n.parent
          let guard = 0
          while (climb && guard++ < 32) {
            if (climb.type === "block" || climb.type === "if_statement" || climb.type === "switch_rule" || climb.type === "switch_block") { scopeNode = climb; break }
            climb = climb.parent
          }
          const binding: JavaDeclaredMember & { name: string } = {
            type: patType, evidence: "local", declStart: n.startIndex,
            scopeStart: scopeNode.startIndex, scopeEnd: scopeNode.endIndex, name: patName.text,
          }
          const list = methodScope.memberList ?? (methodScope.memberList = [])
          list.push(binding)
          if (!methodScope.members.has(patName.text)) methodScope.members.set(patName.text, binding)
        }
      }
      if (methodScope && t === "type_pattern") {
        const typeNode = this.findChildByType(n, "type_identifier") || this.findChildByType(n, "generic_type") || this.findChildByType(n, "scoped_type_identifier")
        const patName = this.findChildByType(n, "identifier")
        const patType = this.javaDeclaredTypeBaseName(typeNode)
        if (patName && patType && typeNode !== patName) {
          let scopeNode: Node = n
          let climb: Node | null = n.parent
          let guard = 0
          while (climb && guard++ < 32) {
            if (climb.type === "switch_rule" || climb.type === "switch_block") { scopeNode = climb; break }
            climb = climb.parent
          }
          const binding: JavaDeclaredMember & { name: string } = {
            type: patType, evidence: "local", declStart: n.startIndex,
            scopeStart: scopeNode.startIndex, scopeEnd: scopeNode.endIndex, name: patName.text,
          }
          const list = methodScope.memberList ?? (methodScope.memberList = [])
          list.push(binding)
          if (!methodScope.members.has(patName.text)) methodScope.members.set(patName.text, binding)
        }
      }
      if (methodScope && t === "record_pattern_component") {
        // JAVA-R2-C-004 (round-2 review, 2026-12-27): a RECORD-DECOMPOSITION pattern binds a
        // typed variable per component (`o instanceof Pair(Widget w, int n)` — JLS 14.30.2).
        // The `type_pattern` arm above covers `case B b` and `instanceof B b` (which the grammar
        // spells type_pattern), but a record pattern's component is a `record_pattern_component`
        // with a type child and an identifier child and NO fields — so the component variables
        // were never recorded in the receiver index and calls on them lost their owner
        // (probe Pair(Widget w, ...): `w.paint()` had no owner). Scope follows the
        // enclosing pattern: a switch rule's block or an `instanceof` condition's block.
        const typeNode =
          this.findChildByType(n, "type_identifier") ||
          this.findChildByType(n, "generic_type") ||
          this.findChildByType(n, "scoped_type_identifier")
        const patName = this.findChildByType(n, "identifier")
        const patType = this.javaDeclaredTypeBaseName(typeNode)
        if (patName && patType && typeNode !== patName) {
          let scopeNode: Node = n
          let climb: Node | null = n.parent
          let guard = 0
          while (climb && guard++ < 32) {
            if (climb.type === "block" || climb.type === "if_statement" || climb.type === "switch_rule" || climb.type === "switch_block") { scopeNode = climb; break }
            climb = climb.parent
          }
          const binding: JavaDeclaredMember & { name: string } = {
            type: patType, evidence: "local", declStart: n.startIndex,
            scopeStart: scopeNode.startIndex, scopeEnd: scopeNode.endIndex, name: patName.text,
          }
          const list = methodScope.memberList ?? (methodScope.memberList = [])
          list.push(binding)
          if (!methodScope.members.has(patName.text)) methodScope.members.set(patName.text, binding)
        }
      }
      if (methodScope && t === "catch_formal_parameter") {
        // JLS 14.20: the caught variable is DECLARED with a type (a union type is
        // multi-typed and is refused by javaDeclaredTypeBaseName, which is correct —
        // the receiver's type would be a guess). Its scope is the catch clause.
        const typeNode = n.childForFieldName("type") || this.findChildByType(n, "catch_type")
        const nameNode = n.childForFieldName("name") || this.findChildByType(n, "identifier")
        // The grammar gives a catch parameter a `catch_type` node, not a `type`
        // field, and javaDeclaredTypeBaseName cannot reduce that node — so the
        // caught variable's type is read with the type-NAME walk the declared_type
        // emission already uses. A MULTI-CATCH (`catch (A | B e)`, JLS 14.20) is
        // more than one name and is refused: the receiver's declared type would be
        // a guess, and a wrong owner is worse than none.
        const catchNames = typeNode && typeNode.type === "catch_type" ? this.collectJavaTypeNames(typeNode) : []
        const catchType = catchNames.length === 1 ? catchNames[0].name : this.javaDeclaredTypeBaseName(typeNode)
        if (catchType && nameNode) {
          // The binding's scope is the CATCH CLAUSE (the parameter node itself ends
          // before the body, so a call in the handler would fall outside it).
          let catchScopeNode: Node = n
          let catchClimb: Node | null = n.parent
          let catchGuard = 0
          while (catchClimb && catchGuard++ < 8) {
            if (catchClimb.type === "catch_clause") { catchScopeNode = catchClimb; break }
            catchClimb = catchClimb.parent
          }
          methodScope.members.set(nameNode.text, {
            type: catchType, evidence: "local",
            declStart: n.startIndex, scopeStart: catchScopeNode.startIndex, scopeEnd: catchScopeNode.endIndex,
          })
        }
      }
      if (methodScope && t === "enhanced_for_statement") {
        // JLS 14.14.2: the enhanced-for variable carries a DECLARED type.
        const typeNode = n.childForFieldName("type")
        const nameNode = n.childForFieldName("name")
        const forType = this.javaDeclaredTypeBaseName(typeNode)
        if (forType && nameNode) {
          methodScope.members.set(nameNode.text, {
            type: forType, evidence: "local",
            declStart: n.startIndex, scopeStart: n.startIndex, scopeEnd: n.endIndex,
          })
        }
      }
      if (methodScope && t === "resource") {
        // JLS 14.20.3: a try-with-resources resource with a TYPE declares a variable.
        // The second grammar shape (`existingVar = ...`) has no `type` field and
        // therefore records nothing — it declares no type either.
        const typeNode = n.childForFieldName("type")
        const nameNode = n.childForFieldName("name") || this.findChildByType(n, "identifier")
        const resType = this.javaDeclaredTypeBaseName(typeNode)
        if (resType && nameNode) {
          let scopeNode: Node = n
          let climb: Node | null = n.parent
          let guard = 0
          while (climb && guard++ < 8) {
            if (climb.type === "try_statement" || climb.type === "try_with_resources_statement") { scopeNode = climb; break }
            climb = climb.parent
          }
          methodScope.members.set(nameNode.text, {
            type: resType, evidence: "local",
            declStart: n.startIndex, scopeStart: scopeNode.startIndex, scopeEnd: scopeNode.endIndex,
          })
        }
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const child = n.namedChild(i)
        if (child) visit(child, nextMethod, nextTypeScopes, nextBlock)
      }
    }
    visit(rootNode, null, [], null)
    return index
  }

  /** Record every declarator a field/constant/local declaration binds, with the
   *  declaration's written type and the range in which the binding is legal. A
   *  declaration whose type is not a named type (a primitive, `var`) records
   *  nothing: a primitive receiver has no type whose members could be resolved. */
  private addJavaDeclaredMembers(
    decl: Node,
    evidence: JavaTypeEvidence,
    scope: JavaTypeScope,
    scopeNode: Node,
    index?: JavaReceiverTypeIndex,
  ): void {
    const typeNode = decl.childForFieldName("type")
    const isVarForm = typeNode?.type === "type_identifier" && typeNode.text === "var"
    // AN ARRAY DECLARATION states its ELEMENT type (JLS 10.1): `Foo[] xs` is the one
    // receiver shape whose class belongs to `xs[i]`, not to `xs`. Recorded separately
    // (`isArray`) because an array binding used AS a receiver has no class owner — the
    // wrapper refuses that case rather than attaching the element type to `xs`.
    let arrayElement: string | null = null
    const isArrayType = typeNode?.type === "array_type"
    if (isArrayType) {
      for (let i = 0; i < typeNode.namedChildCount; i++) {
        const c = typeNode.namedChild(i)
        if (!c) continue
        if (c.type === "type_identifier" || c.type === "generic_type" || c.type === "scoped_type_identifier") {
          const base = this.javaDeclaredTypeBaseName(c)
          if (base) { arrayElement = base; break }
        }
      }
    }
    // JAVA-W3-C-003 (wave-3 review, 2026-12-28): a PRIMITIVE array (`byte[] data`,
    // `int[] xs`) has no class element type, but `javaDeclaredTypeBaseName` on the
    // `array_type` node returns the primitive keyword through `javaTypeBaseName`'s
    // array branch — so the binding carried `type:"byte"` with NO `isArray` flag and a
    // read of its `.length` emitted `owner:"byte"` (probe `.tmp-java-w3/PrimArr.java`;
    // arm: 539 unresolved `uses -> length` rows, 209 `ownerAbsent/param`). An array binding
    // with no named element type is recorded as an ARRAY with no owner type instead.
    const typeName = isVarForm
      ? null
      : (arrayElement ?? (isArrayType ? null : this.javaDeclaredTypeBaseName(typeNode)))
    if (!typeName && !isVarForm) {
      if (!isArrayType) return
      for (let i = 0; i < decl.namedChildCount; i++) {
        const declarator = decl.namedChild(i)
        if (!declarator || declarator.type !== "variable_declarator") continue
        const nameNode = declarator.childForFieldName("name") || this.findChildByType(declarator, "identifier")
        if (!nameNode) continue
        const binding: JavaDeclaredMember = {
          type: "", evidence,
          declStart: declarator.startIndex,
          scopeStart: evidence === "field" ? scope.start : scopeNode.startIndex,
          scopeEnd: evidence === "field" ? scope.end : scopeNode.endIndex,
          isArray: true,
        }
        scope.members.set(nameNode.text, binding)
        if (!scope.memberList) scope.memberList = []
        scope.memberList.push({ ...binding, name: nameNode.text })
      }
      return
    }
    for (let i = 0; i < decl.namedChildCount; i++) {
      const declarator = decl.namedChild(i)
      if (!declarator || declarator.type !== "variable_declarator") continue
      const nameNode = declarator.childForFieldName("name") || this.findChildByType(declarator, "identifier")
      if (!nameNode) continue
      // `var` (JLS 14.4 inference) — the depth campaign's "initializer" evidence class.
      // The binding's type is the INITIALIZER's written type, never a guess: an
      // object-creation/cast type is stated, a file-local single-return-type method is
      // stated, and anything else records nothing. The emission is still guarded
      // downstream (only a PROJECT-declared owner is ever attached), so a `var` whose
      // initializer names a library type adds no owner and cannot cost a binding.
      let memberType = typeName
      let memberEvidence: JavaTypeEvidence = evidence
      if (isVarForm) {
        if (!index) continue
        const inferred = this.javaInferVarInitializerType(declarator, index)
        if (!inferred) {
          // JAVA-R2-C-001: a `var` whose initializer states no type (a library call, a
          // lambda, an array) records no owner, but its name still shadows an enclosing
          // field for the rest of the block (JLS 6.4.1).
          if (!scope.shadowedNames) scope.shadowedNames = new Map()
          scope.shadowedNames.set(nameNode.text, declarator.startIndex)
          continue
        }
        memberType = inferred
        memberEvidence = "initializer"
      }
      if (!memberType) continue
      const binding: JavaDeclaredMember = {
        type: memberType, evidence: memberEvidence,
        declStart: declarator.startIndex,
        scopeStart: evidence === "field" ? scope.start : scopeNode.startIndex,
        scopeEnd: evidence === "field" ? scope.end : scopeNode.endIndex,
        ...(arrayElement !== null || isArrayType ? { isArray: true } : {}),
      }
      scope.members.set(nameNode.text, binding)
      if (!scope.memberList) scope.memberList = []
      scope.memberList.push({ ...binding, name: nameNode.text })
    }
  }

  /**
   * The statically stated type of a `var` declarator's INITIALIZER (JLS 14.4 / 10.3.2:
   * `var` takes the type of its initializer, it is not inferred from later use).
   *
   * Only shapes whose type the FILE WRITES are read: `new Foo()`, a cast's type, and a
   * method invocation whose name has exactly ONE declared return type in this file (an
   * overload set with differing returns is refused, the same rule the `return` evidence
   * class already states). String literals, chained calls on foreign types, lambdas and
   * arrays are refused: their type is not written in this file, and a wrong owner is
   * worse than none.
   */
  private javaInferVarInitializerType(declarator: Node, index: JavaReceiverTypeIndex): string | null {
    let value = declarator.childForFieldName("value")
    // `var x = (Foo) y;` — the cast states the type. Descend parentheses.
    for (let guard = 0; guard < 8 && value; guard++) {
      if (value.type !== "parenthesized_expression") break
      value = value.namedChild(0)
    }
    if (!value) return null
    if (value.type === "object_creation_expression") {
      const typeNode =
        this.findChildByType(value, "type_identifier") ||
        this.findChildByType(value, "generic_type") ||
        this.findChildByType(value, "scoped_type_identifier")
      return typeNode ? this.javaDeclaredTypeBaseName(typeNode) : null
    }
    if (value.type === "cast_expression") {
      return this.javaDeclaredTypeBaseName(value.childForFieldName("type"))
    }
    if (value.type === "method_invocation") {
      const nameNode = value.childForFieldName("name")
      const name = nameNode ? nameNode.text : ""
      if (!name) return null
      // A locally declared method's return type is stronger evidence than a
      // conventional builtin spelling (for example a user method toString()).
      if (this.isJavaBuiltin(name) && !index.methodReturns.has(name)) return null
      const returns = index.methodReturns.get(name)
      return returns && returns.size === 1 ? [...returns][0] : null
    }
    return null
  }

  /** The type name a declared-type node writes, or null when the node is a
   *  primitive / `var` / malformed. `javaTypeBaseName` keeps a qualified spelling
   *  (`java.util.List`) as written, which is what "the receiver's statically known
   *  type" means to this lane. */
  private javaDeclaredTypeBaseName(typeNode: Node | null): string | null {
    if (!typeNode) return null
    const t = typeNode.type
    if (t === "integral_type" || t === "floating_point_type" || t === "boolean_type" || t === "void_type") return null
    const base = javaTypeBaseName(typeNode)
    if (!base || base === "var" || base === "void") return null
    return base
  }

  /**
   * JAVA-W3-C-003: the binding payload for a PARAMETER resource / lambda / catch / for
   * declaration whose type is an ARRAY. An array binding stores its ELEMENT type when that
   * element is a named type (`Foo[] xs` -> type `Foo`, isArray) and stores NO type when the
   * element is a primitive (`byte[] data` -> type "", isArray): the array itself has no
   * class owner, and its primitive element names no declaration (probe `.tmp-java-w3/PrimArr.java`
   * emitted `owner:"byte"` for `param.length` before this).
   */
  private javaArrayBindingType(typeNode: Node | null): { type: string; isArray: boolean } | null {
    if (!typeNode || typeNode.type !== "array_type") return null
    const element = typeNode.childForFieldName("element")
    const base = element ? this.javaDeclaredTypeBaseName(element) : null
    return { type: base ?? "", isArray: true }
  }

  /** The base names a type declaration writes in its heritage clauses (JLS 8.1.4/8.1.5,
   *  9.1.3, 8.10.3): superclass first, then the interface list. Used ONLY by the depth
   *  campaign's `super` receiver class — ancestry is otherwise never inferred. */
  private javaDeclaredParentNames(declNode: Node): string[] {
    const inheritance = this.extractJavaInheritance(declNode)
    const names: string[] = []
    if (inheritance.extendsClass?.name) names.push(inheritance.extendsClass.name)
    for (const p of inheritance.extendsInterfaces) if (p.name) names.push(p.name)
    for (const p of inheritance.implementsInterfaces) if (p.name) names.push(p.name)
    return names
  }

  /** The declared type a bare identifier is BOUND to: method/lambda scopes first (innermost
   *  first, with the declaration-before-use rule of JLS 6.3), then the enclosing types' fields.
   *  Extracted from the receiver resolver so the array-element class can reuse the SAME schema
   *  walk — a second, divergent copy is what this file's audits exist to catch. */
  private javaResolveIdentifierBinding(
    name: string,
    pos: number,
    index: JavaReceiverTypeIndex,
  ): JavaDeclaredMember | null {
    const coveringMethods: JavaTypeScope[] = []
    for (const scope of index.methodScopes) {
      if (scope.start <= pos && pos <= scope.end) coveringMethods.push(scope)
    }
    coveringMethods.sort((a, b) => b.start - a.start)
    for (const methodScope of coveringMethods) {
      // JAVA-R-A-011 (review 2026-12-26): scan the per-name declaration LIST (sibling-block
      // locals + pattern variables) newest-first so an innermost shadowing local wins. A
      // PARAMETER lives in `members` and not in `memberList`, so the fallback below keeps
      // every param/local pair the single-slot map resolved before.
      let matchedListName = false
      if (methodScope.memberList) {
        for (let i = methodScope.memberList.length - 1; i >= 0; i--) {
          const hit = methodScope.memberList[i]
          if (hit.name !== name) continue
          matchedListName = true
          if (hit.declStart < pos && hit.scopeStart <= pos && pos <= hit.scopeEnd) return hit
        }
      }
      if (matchedListName) continue
      const hit = methodScope.members.get(name)
      if (hit && hit.declStart < pos && hit.scopeStart <= pos && pos <= hit.scopeEnd) return hit
      // JAVA-R2-C-001: an untyped `var` / lambda parameter in this scope still SHADOWS an
      // enclosing field; return a typeless binding so the field's type is NOT attached.
      const shadowDecl = methodScope.shadowedNames?.get(name)
      if (shadowDecl !== undefined && shadowDecl < pos) {
        return { type: "", evidence: "local", declStart: shadowDecl, scopeStart: methodScope.start, scopeEnd: methodScope.end }
      }
    }
    const coveringTypes: JavaTypeScope[] = []
    for (const scope of index.typeScopes) {
      if (scope.start <= pos && pos <= scope.end) coveringTypes.push(scope)
    }
    coveringTypes.sort((a, b) => b.start - a.start)
    for (const scope of coveringTypes) {
      const hit = scope.members.get(name)
      if (hit) return hit
    }
    return null
  }

  /** The innermost TYPE scope containing `pos` that has a NAME. An anonymous class body
   *  deliberately has none: it is not a project declaration, so it can never be an owner. */
  private javaEnclosingTypeScope(index: JavaReceiverTypeIndex, pos: number): JavaTypeScope | null {
    let best: JavaTypeScope | null = null
    for (const scope of index.typeScopes) {
      if (!scope.name) continue
      if (scope.start <= pos && pos <= scope.end) {
        if (!best || scope.start >= best.start) best = scope
      }
    }
    return best
  }

  /** WOULD THE OWNER CHANNEL RESOLVE THIS ROW? — the guard, now shaped exactly like
   *  `member-owner-resolution.ts` rather than merely "some member of that name exists".
   *
   *  The channel's candidate model (its own code, mirrored):
   *   1. candidates are the owner's members with the relationship's KIND filter —
   *      `calls` accepts function/method/constructor, `uses` accepts any member;
   *   2. if the OWNER declares the name, the row resolves there (even when an ancestor
   *      also declares it: the direct hit wins);
   *   3. otherwise the members collected across the ancestor chain must be EXACTLY ONE —
   *      two ancestors declaring the name is `ambiguousInChain`, a decline.
   *
   *  Java's ProjectIndex CARRIES ancestry since 2026-10-20 — the spec-local `baseResolver` in
   *  `JAVA_DECLARATION_SPEC` reads each type's DIRECT bases (measured: java's `typeBases` went
   *  from EMPTY to populated; the fix is confined to the java spec block, and the other
   *  languages' `typeBases` are byte-identical before and after). **THIS CHANNEL STILL WALKS
   *  ONLY IN-FILE ANCESTRY**: the walk below reads `index.typeScopesByName`, and when a parent
   *  is not in this file it consults the project's MEMBERS for that parent but does not walk
   *  the PROJECT's ancestry. So a row whose only chance is a CROSS-FILE inherited member is
   *  still refused (missing, never wrong).
   *
   *  **THE PROJECT ANCESTRY IS NOW AVAILABLE TO BE USED HERE — AND THAT IS A SEPARATE INSTRUMENT,
   *  NOT THIS COMMENT.** Walking `projectIndex.typeBases` would let this channel decide the
   *  cross-file inherited-member rows the project index now knows the shape of; it would also
   *  change the lane's recorded arm, so it is not a lane's unilateral change. Until it is
   *  decided, the behaviour is exactly what it was. */
  private javaOwnerResolvable(
    ownerName: string,
    memberName: string,
    rowType: "calls" | "uses",
    index: JavaReceiverTypeIndex,
    projectIndex: ProjectIndex | undefined,
  ): boolean {
    if (!ownerName || !memberName) return false
    const wantsMethod = rowType === "calls"
    const fileScope = index.typeScopesByName.get(ownerName)
    const directFile = wantsMethod
      ? (fileScope?.methodNames?.has(memberName) ?? false)
      : (fileScope?.memberNames?.has(memberName) ?? false)
    const directProject = projectIndex?.complete === true
      ? (projectIndex.typeMembers.get(ownerName)?.has(memberName) ?? false)
      : false
    if (directFile || directProject) return true
    let hits = 0
    const walk = (name: string, depth: number): void => {
      if (depth > 8) return
      const scope = index.typeScopesByName.get(name)
      for (const parent of scope?.parents ?? []) {
        const parentScope = index.typeScopesByName.get(parent)
        if (parentScope) {
          const has = wantsMethod
            ? (parentScope.methodNames?.has(memberName) ?? false)
            : (parentScope.memberNames?.has(memberName) ?? false)
          if (has) hits++
          walk(parent, depth + 1)
          continue
        }
        if (projectIndex?.complete === true && (projectIndex.typeMembers.get(parent)?.has(memberName) ?? false)) hits++
      }
    }
    walk(ownerName, 0)
    // CROSS-FILE ANCESTRY FALLBACK — now that `metadata.superTypes` is published, the
    // resolution machinery can walk a java owner's ancestors, so attaching an owner to an
    // inherited member is no longer a one-way trade of a resolved bare name for an
    // unresolvable qualified one.
    //
    // Runs ONLY when the in-file walk found nothing (`hits === 0`): a row that resolves
    // today cannot start resolving elsewhere, so this cannot take a decision away from any
    // file. Keeps the same "exactly one declaration" rule, is visited-set bounded,
    // depth-capped, and gated on `projectIndex.complete === true`.
    if (hits === 0 && projectIndex?.complete === true) {
      const visited = new Set<string>()
      const projectWalk = (name: string, depth: number): void => {
        if (depth > 12 || hits > 1) return
        if (visited.has(name)) return
        visited.add(name)
        for (const base of projectIndex.typeBases.get(name) ?? []) {
          const baseScope = index.typeScopesByName.get(base)
          const has = baseScope
            ? (wantsMethod
                ? (baseScope.methodNames?.has(memberName) ?? false)
                : (baseScope.memberNames?.has(memberName) ?? false))
            : (projectIndex.typeMembers.get(base)?.has(memberName) ?? false)
          if (has) hits++
          projectWalk(base, depth + 1)
        }
      }
      projectWalk(ownerName, 0)
    }
    return hits === 1
  }

  /** SPELL A BARE TYPE NAME THE WAY THE PROJECT CAN RESOLVE IT — but only when the
   *  bare spelling is AMBIGUOUS, and only when the qualified path is PROVEN to name a
   *  project declaration.
   *
   *  WHY THIS EXISTS. `class Foo extends Action` writes the leaf `Action`. If the project
   *  declares more than one `Action`, the indexer cannot pick one and the edge is counted
   *  ambiguous — the largest addressable share of this lane's ambiguity. The compilation
   *  unit ordinarily says WHICH `Action` it means: a single-type import (JLS 7.5.1) or the
   *  file's own package (JLS 6.5.5). This reads that evidence and re-spells the target.
   *
   *  WHY IT IS DELIBERATELY NARROW — each guard removes a way to turn a resolution into
   *  something worse, which is the failure mode measured when owners were attached without
   *  ancestry (`7e63e10f7`):
   *    * no COMPLETE project index -> return the source spelling untouched (a fragment's
   *      opinion about collisions is not evidence);
   *    * already qualified -> nothing to do;
   *    * exactly one or zero project declarations -> return untouched: the name is not
   *      ambiguous, so re-spelling can only lose the spelling the source wrote (and the
   *      zero case is external, where a bare leaf is the honest form);
   *    * the FILE declares the name -> JLS 6.4.1, the local declaration shadows the import,
   *      so re-spelling would point at the wrong type;
   *    * the imported path is NOT a project declaration -> external; re-spelling would trade
   *      an ambiguity for an unresolved edge and move nothing, so it is left alone.
   *  When a rule fires, the target becomes a path `projectIndex.typeKinds` already holds,
   *  which is the same key space `qualifiedName` aliases are built from. */
  private javaDisambiguateTypeTarget(
    leaf: string,
    currentPackage: string,
    index: JavaReceiverTypeIndex,
    projectIndex: ProjectIndex | undefined,
  ): string {
    if (!leaf || leaf.indexOf(".") !== -1) return leaf
    if (projectIndex?.complete !== true) return leaf
    const declCount = projectIndex.symbolCounts.get(leaf) ?? 0
    if (declCount <= 1) return leaf
    if (index.typeNames.has(leaf)) return leaf
    const imported = index.importSinglePaths.get(leaf)
    if (imported && projectIndex.typeKinds.has(imported)) return imported
    // THE OWN-PACKAGE RULE IS DELIBERATELY ABSENT, and java/singleimportproject/ExternalUse
    // is the fixture that proved why. `JAVA_DECLARATION_SPEC` sets `qualifyTypeWithFile`,
    // which files every declared type under the SUFFIXES OF ITS DIRECTORY PATH — including
    // NESTED types, whose declared name is the leaf alone. So a nested `Tool` inside
    // `pkg/ToolOwners.java` is filed as `pkg.Tool`, indistinguishable from a top-level
    // `pkg.Tool`. Re-spelling a reference to `pkg.Tool` therefore cannot be shown to name
    // the top-level declaration, and a rule that guesses is exactly the fabrication this
    // lane removes. Only the SINGLE-TYPE IMPORT is usable evidence: it states a full path
    // the source itself wrote.
    return leaf
  }

  /** Re-spell ambiguous bare `references` targets with the declaring path the
   *  compilation unit names (single-type import, then own package).
   *
   *  Runs as the LAST post-pass so no earlier pass sees a rewritten target. Only
   *  `references` rows are touched; `imports`/`exports` name modules, `calls` names a
   *  member, `uses` names a field and `contains` names a child — none of those is a
   *  type that package qualification could spell. Rows carrying an import MENTION are
   *  skipped: their target IS the module path already. */
  private attachJavaDisambiguatedReferenceTargets(
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
    currentPackage: string,
    index: JavaReceiverTypeIndex,
    projectIndex: ProjectIndex | undefined,
  ): void {
    if (projectIndex?.complete !== true) return
    const fileDeclared = new Set<string>()
    for (const s of symbols) if (s && s.name) fileDeclared.add(s.name)
    for (const r of relationships) {
      if (String(r.type) !== "references") continue
      const target = String(r.target ?? "")
      if (!target || target.indexOf(".") !== -1) continue
      if (fileDeclared.has(target)) continue
      const md = r.metadata as Record<string, unknown> | undefined
      if (md && String(md.relationshipType ?? "") === "import_declaration_mention") continue
      if ((projectIndex.symbolCounts.get(target) ?? 0) <= 1) continue
      const resolved = this.javaDisambiguateTypeTarget(target, currentPackage, index, projectIndex)
      if (resolved !== target) r.target = resolved
    }
  }

  /** Can an owner spelled `ownerName` be attached at all?
   *
   *  A type DECLARED IN THIS FILE is eligible: the enclosing-type classes are exactly the
   *  declarations this file contains. A type declared only in the PROJECT is eligible when a
   *  COMPLETE index declares it exactly once; completeness is the bit that turns "declared
   *  once in the project" from a fragment's opinion into a statement. When the complete
   *  index shows the simple name declared MORE THAN ONCE the owner is refused: the channel
   *  reports `ownerAmbiguous` and would withdraw the name binding for nothing. */
  private javaTypeEligible(ownerName: string, index: JavaReceiverTypeIndex, projectIndex: ProjectIndex | undefined): boolean {
    if (!ownerName) return false
    const inFile = index.typeNames.has(ownerName)
    if (projectIndex?.complete === true) {
      const count = projectIndex.symbolCounts.get(ownerName) ?? 0
      if (count > 1) return false
      if (inFile) return true
      return projectIndex.typeKinds.has(ownerName) && count === 1
    }
    return inFile
  }

  /**
   * The declared type of a call's receiver — the depth campaign's evidence classes.
   *
   * The 2026-10-18 contract classes (field / param / local / return) are read from THE
   * FILE'S OWN DECLARATIONS by `javaReceiverOwnerTypeFromFile` and are byte-identical to
   * that contract.
   *
   * The 2026-10-19 depth classes are evidence the file states, each guarded by
   * `javaOwnerResolvable` (the owner channel's own kind + ancestor rule) and
   * `javaTypeEligible`:
   *   * `this`        — an implicit-`this` call (JLS 15.12.1) and an explicit `this.m()`;
   *                     also implicit-`this` READS. Refused when an unqualified name could
   *                     come from a static import (JLS 7.5.3/7.5.4).
   *   * `super`       — `super.m()`: the first IN-FILE base that declares the member.
   *   * `enum`        — `Mode.ONE.act()` and a READ of the constant: its static type IS the
   *                     enum (JLS 8.9.1).
   *   * `initializer` — `var` whose initializer states the type (JLS 14.4).
   *   * `new`         — a receiver that IS an object-creation expression (`new Foo().m()`):
   *                     the created type is written.
   *   * `cast`        — a receiver that is a cast (`((Foo) x).m()`): the cast type is written.
   *   * `element`     — an array-element receiver (`foos[i].m()`): the declared element type
   *                     of the array binding is written (the binding comes from the schema
   *                     classes above).
   *
   * Returns null — never a guess — for a receiver whose type no static evidence here states:
   * an inherited field, a chained call on a foreign/unknown return type, a library-typed
   * parameter, an untyped lambda parameter, multi-catch, and a CLASS-QUALIFIED STATIC CALL
   * (`Helper.help()` — its receiver already names its owner, which the 2026-10-18 contract
   * and its fixture deliberately keep owner-less).
   */
  /**
   * JAVA-W4-C-002: the simple declaration name for a DOTTED owner that names an IN-FILE nested
   * type. `A.Inner` resolves to `Inner` only when this file declares both a type scope named
   * `Inner` that lies INSIDE a type scope named `A` — the qualifier chain proves the scope, and
   * a project-only nested type (qualifier not declared in this file) is refused. Returns null
   * otherwise, so the caller keeps the pre-existing "dotted owner is dropped" behaviour.
   */
  private javaNestedOwnerLeaf(dotted: string, index: JavaReceiverTypeIndex): string | null {
    const parts = dotted.split(".")
    if (parts.length < 2) return null
    for (const p of parts) if (!isPlainJavaIdentifier(p)) return null
    const leaf = parts[parts.length - 1]!
    // THE WRITTEN QUALIFIER CHAIN, read as an enclosure chain of NAMED type scopes: the leaf's
    // scope must sit inside a scope named `parts[k-2]` which sits inside `parts[k-3]`, ... and
    // the outermost qualifier must be a top-level scope (no named enclosure). This is what makes
    // `A.Inner` select A's Inner when the file ALSO declares `B.Inner` (typeScopesByName is keyed
    // by simple name and would pick whichever was registered last), and what refuses a
    // project-only nested type whose outer qualifier this file does not declare.
    const enclosingNamed = (scope: JavaTypeScope): JavaTypeScope | null => {
      let best: JavaTypeScope | null = null
      for (const other of index.typeScopes) {
        if (other === scope || other.name === undefined) continue
        if (!(other.start <= scope.start && scope.end <= other.end)) continue
        if (!best || other.start >= best.start) best = other
      }
      return best
    }
    // THE OWNER NAME MUST IDENTIFY ONE DECLARATION. The owner channel keys `byName` by the
    // SIMPLE name, so a file declaring `A.Inner` and `B.Inner` (two `Inner` scopes) would make
    // `owner:"Inner"` ambiguous project-wide and the channel would withdraw the name binding.
    // The nested leaf is emitted only when the file declares exactly one type scope named `leaf`
    // (the project-index count check in `javaTypeEligible` covers the cross-file case).
    const sameName = index.typeScopes.filter((sc) => sc.name === leaf)
    if (sameName.length !== 1) return null
    const scope = sameName[0]!
    let cursor: JavaTypeScope | null = scope
    for (let i = parts.length - 2; i >= 0; i--) {
      cursor = enclosingNamed(cursor!)
      if (!cursor || cursor.name !== parts[i]) return null
    }
    // the outermost written qualifier must be top-level
    if (enclosingNamed(cursor!) !== null) return null
    return leaf
  }

  private javaReceiverOwnerType(
    callNode: Node,
    index: JavaReceiverTypeIndex,
    projectIndex?: ProjectIndex,
    rowType: "calls" | "uses" = "calls",
  ): { type: string; evidence: JavaTypeEvidence } | null {
    const fieldLocal = this.javaReceiverOwnerTypeFromFile(callNode, index)
    const targetNode = callNode.childForFieldName("name") ?? callNode.childForFieldName("field")
    const targetName = targetNode ? targetNode.text : ""
    if (fieldLocal) {
      // JAVA-R-A-004 (review 2026-12-26): a DOTTED owner (`Outer.Helper`, `java.util.List`)
      // is not a simple declaration name, and the owner channel's candidate map is keyed by
      // simple names (`member-owner-resolution.ts` `byName`). Such an owner can never resolve
      // — the channel declines and production holds the row NULL, whereas the bare-name path
      // (no owner) could still bind it. Drop the owner so the row keeps its name resolution.
      // The pinned fixture contract (receiver-owner-type) requires the WRITTEN SIMPLE NAME
      // for `List`/`Object` receivers, so bare library owners are deliberately kept.
      //
      // JAVA-W4-C-002 (wave-4 review, 2026-12-29): a dotted owner that IS an in-file nested
      // type (`A.Inner` where `Inner` is declared inside `A` in this file) is resolved to its
      // simple LEAF, which is the declaration name the owner channel keys by. The proof is the
      // written chain itself: the leaf's type scope must sit inside the named qualifier's type
      // scope, and the normal owner-resolvability guard must pass — otherwise the dotted owner
      // is dropped exactly as before. A project-only nested type (qualifier not in this file)
      // is NOT resolved: the index keys it by simple name with no containment proof here.
      if (fieldLocal.type.indexOf(".") !== -1) {
        const nestedLeaf = this.javaNestedOwnerLeaf(fieldLocal.type, index)
        if (!nestedLeaf) return null
        if (!this.javaTypeEligible(nestedLeaf, index, projectIndex)) return null
        if (!this.javaOwnerResolvable(nestedLeaf, targetName, rowType, index, projectIndex)) return null
        return { type: nestedLeaf, evidence: fieldLocal.evidence }
      }
      // The `initializer` class is subject to the same guards as the new identity classes:
      // a `var` whose inferred type is a library type must not attach an owner (it would
      // withdraw the name binding and decline).
      if (fieldLocal.evidence !== "initializer") return fieldLocal
      if (!this.javaTypeEligible(fieldLocal.type, index, projectIndex)) return null
      if (!this.javaOwnerResolvable(fieldLocal.type, targetName, rowType, index, projectIndex)) return null
      return fieldLocal
    }
    if (!targetName) return null
    const objectNode = callNode.childForFieldName("object")
    const pos = callNode.startIndex
    const enclosing = this.javaEnclosingTypeScope(index, pos)
    // Receiver shapes that are provable from THIS FILE, in one place: the guard is common.
    const emit = (type: string, evidence: JavaTypeEvidence): { type: string; evidence: JavaTypeEvidence } | null => {
      if (!this.javaTypeEligible(type, index, projectIndex)) return null
      if (!this.javaOwnerResolvable(type, targetName, rowType, index, projectIndex)) return null
      return { type, evidence }
    }
    if (!objectNode) {
      // 1) IMPLICIT `this`.
      // JAVA-R-A-002 (review 2026-12-26): inside an ANONYMOUS class body, an unqualified call
      // names the anonymous type's own member when that body declares (or inherits) it —
      // JLS 15.12.1: `this` is the innermost enclosing class, which is the anonymous one.
      // `javaEnclosingTypeScope` skips unnamed scopes, so the check is made here. The anon
      // type has no published declaration name, so its owner is the synthetic
      // `anonymous_<Super>` the walk publishes (the symbol the row's source already uses).
      let anonScope: JavaTypeScope | null = null
      for (const scope of index.typeScopes) {
        if (!(scope.start <= pos && pos <= scope.end)) continue
        if (scope.name !== undefined) continue
        if (!anonScope || scope.start >= anonScope.start) anonScope = scope
      }
      if (anonScope && (anonScope.methodNames?.has(targetName) === true || anonScope.memberNames?.has(targetName) === true)) {
        // The member belongs to the anonymous type, which is not a published project
        // declaration (so no owner can resolve). Claiming the ENCLOSING named type instead
        // would be a wrong owner — return no owner so the row keeps its name binding.
        return null
      }
      if (!enclosing?.name) return null
      if (index.staticImportLeaves.has(targetName) || index.hasStaticOnDemand) return null
      return emit(enclosing.name, "this")
    }
    const ot = objectNode.type
    // 2) explicit `this.m()` / `this.field`.
    if (ot === "this") {
      if (!enclosing?.name) return null
      return emit(enclosing.name, "this")
    }
    // 3) `super.m()`.
    // JAVA-R-A-001 (review 2026-12-26): `super` denotes the IMMEDIATELY ENCLOSING class's
    // superclass. Inside an anonymous class body that is the anonymous type's own superclass
    // (`new Base() { ... super.go() }` -> Base), NOT the enclosing named class's parent. The
    // anonymous scope has no name, so `javaEnclosingTypeScope` never selected it; the innermost
    // type scope that carries parents is read here instead.
    if (ot === "super") {
      let innermost: JavaTypeScope | null = null
      for (const scope of index.typeScopes) {
        if (!(scope.start <= pos && pos <= scope.end)) continue
        if (!innermost || scope.start >= innermost.start) innermost = scope
      }
      const superScope = innermost?.parents && innermost.parents.length > 0 ? innermost : enclosing
      if (!superScope) return null
      for (const parent of superScope.parents ?? []) {
        const hit = emit(parent, "super")
        if (hit) return hit
      }
      return null
    }
    // 4) `new Foo().m()` — the created type is written.
    if (ot === "object_creation_expression") {
      const createdNode =
        this.findChildByType(objectNode, "type_identifier") ||
        this.findChildByType(objectNode, "generic_type") ||
        this.findChildByType(objectNode, "scoped_type_identifier")
      const created = createdNode ? this.javaDeclaredTypeBaseName(createdNode) : null
      if (!created) return null
      // JAVA-W4-C-002: an IN-FILE nested created type (`new A.Inner().go()`) resolves to its
      // simple leaf, like the field/param arm above.
      if (created.indexOf(".") !== -1) {
        const leaf = this.javaNestedOwnerLeaf(created, index)
        return leaf ? emit(leaf, "new") : null
      }
      return emit(created, "new")
    }
    // 5) `((Foo) x).m()` — the cast type is written. Java writes a cast in a
    //    parenthesized expression, so the parentheses are traversed first.
    if (ot === "cast_expression" || ot === "parenthesized_expression") {
      let expr: Node | null = objectNode
      for (let guard = 0; guard < 8 && expr && expr.type === "parenthesized_expression"; guard++) {
        expr = expr.namedChild(0)
      }
      if (expr && expr.type === "cast_expression") {
        const castType = this.javaDeclaredTypeBaseName(expr.childForFieldName("type"))
        if (!castType) return null
        return emit(castType, "cast")
      }
      return null
    }
    // 6) `foos[i].m()` — the array binding's declared ELEMENT type.
    if (ot === "array_access") {
      const arrayNode = objectNode.childForFieldName("array")
      if (!arrayNode || arrayNode.type !== "identifier") return null
      const binding = this.javaResolveIdentifierBinding(arrayNode.text, pos, index)
      if (!binding || !binding.isArray) return null
      return emit(binding.type, "element")
    }
    // 7) ENUM-CONSTANT (`Mode.ONE`) receivers: a READ of the constant, and a call
    //    `Mode.ONE.act()`. The root must be an ENUM declared in this file and the second
    //    segment a member of it (the pre-pass records enum constants as members).
    if (ot === "identifier" && callNode.type === "field_access") {
      const enumName = objectNode.text
      if (index.typeKindsByName.get(enumName) !== "enum_declaration") return null
      return emit(enumName, "enum") ?? null
    }
    if (ot === "field_access") {
      const parts = objectNode.text.split(".")
      // JAVA-R-A-019 (review 2026-12-26): `super.field.m()` and `Outer.this.field.m()` —
      // a field reached through a QUALIFIED receiver. The field's declared type is written in
      // an enclosing class (super's parent or the named outer type) and the IM field/read is
      // known from the pre-pass. Emit the field's type as the owner with `field` evidence.
      // Only when the field is DECLARED in an in-file ancestor/outer type (the same rule the
      // inherited-field refusal uses: an inherited field this file cannot see is NO owner).
      const isSuperField = parts.length === 2 && parts[0] === "super"
      const isOuterThisField = parts.length === 3 && parts[1] === "this"
      if (isSuperField || isOuterThisField) {
        const fieldName = parts[parts.length - 1]!
        const ownerTypeName = isSuperField ? null : parts[0]!
        const candidates: JavaTypeScope[] = []
        for (const scope of index.typeScopes) {
          if (!(scope.start <= pos && pos <= scope.end)) continue
          candidates.push(scope)
        }
        candidates.sort((a, b) => a.start - b.start)
        let hitType: string | null = null
        if (isSuperField) {
          // walk up the enclosing type's own parents; the first parent declaring the field wins
          const enclosingScope = this.javaEnclosingTypeScope(index, pos)
          const walk = (parent: string, depth: number): boolean => {
            if (depth > 8) return false
            const ps = index.typeScopesByName.get(parent)
            const hit = ps?.members.get(fieldName)
            if (hit) { hitType = hit.type; return true }
            for (const up of ps?.parents ?? []) if (walk(up, depth + 1)) return true
            return false
          }
          for (const parent of enclosingScope?.parents ?? []) if (walk(parent, 0)) break
        } else {
          // the named outer type must be an enclosing type in this file; its field's type wins
          const outer = candidates.find((sc) => sc.name === ownerTypeName)
          const hit = outer?.members.get(fieldName)
          if (hit) hitType = hit.type
        }
        if (hitType && hitType.indexOf(".") === -1) {
          const emitted = emit(hitType, "field")
          if (emitted) return emitted
        }
        return null
      }
      if (parts.length === 2 && index.typeKindsByName.get(parts[0]) === "enum_declaration") {
        // The call target must be a member of the enum TYPE; the constant's own type is
        // the enum, which is what `emit`'s chain check verifies for the enum.
        if (!index.typeScopesByName.get(parts[0])?.memberNames?.has(parts[1])) return null
        // The RECEIVER is the constant; the call's target is the member being called, and
        // the emitting side already knows it only as `targetName` — guard on that.
        const enumName = parts[0]
        return emit(enumName, "enum")
      }
      return null
    }
    return null
  }

  /**
   * The 2026-10-18 contract: the declared type of a receiver from THE FILE'S OWN
   * DECLARATIONS. Returns null — never a guess — for every receiver whose type this file
   * does not state: an implicit `this`, a class-qualified static call, `super`, chained
   * access on an untyped receiver, an inherited field, and a `var` local. The four
   * evidence classes are the declarations the contract names: field / param /
   * local / return.
   */
  /**
   * JAVA-W3-C-002: the declared type name of an expression whose type this file STATES:
   * a local/param/field binding (`x`), `this`, `this.field`, `new T()`, and a chained
   * `x.m()` whose receiver type's declaring class states ONE return type for `m`.
   * Returns null when the file does not state it — a library receiver (`List.get`)
   * has no in-file declaration to read a return type from, and guessing one would be
   * the wrong-owner hazard JAVA-R2-C-003 fixed.
   */
  private javaReceiverTypeName(expr: Node, index: JavaReceiverTypeIndex): string | null {
    if (expr.type === "identifier") {
      const binding = this.javaResolveIdentifierBinding(expr.text, expr.startIndex, index)
      if (binding && binding.type.length > 0 && !binding.isArray) return binding.type
      return index.typeScopesByName.has(expr.text) ? expr.text : null
    }
    if (expr.type === "this") return this.javaEnclosingTypeScope(index, expr.startIndex)?.name ?? null
    if (expr.type === "field_access") {
      const parts = expr.text.split(".")
      if (parts.length === 2 && parts[0] === "this") {
        const covering: JavaTypeScope[] = []
        for (const scope of index.typeScopes) {
          if (scope.start <= expr.startIndex && expr.startIndex <= scope.end) covering.push(scope)
        }
        covering.sort((a, b) => b.start - a.start)
        for (const scope of covering) {
          const hit = scope.members.get(parts[1]!)
          if (hit) return hit.type.length > 0 && !hit.isArray ? hit.type : null
        }
      }
      return null
    }
    if (expr.type === "object_creation_expression") {
      const createdNode =
        this.findChildByType(expr, "type_identifier") ||
        this.findChildByType(expr, "generic_type") ||
        this.findChildByType(expr, "scoped_type_identifier")
      return createdNode ? this.javaDeclaredTypeBaseName(createdNode) : null
    }
    if (expr.type === "method_invocation") {
      const name = expr.childForFieldName("name")?.text
      if (!name) return null
      const receiver = expr.childForFieldName("object")
      const receiverType = receiver
        ? this.javaReceiverTypeName(receiver, index)
        : (this.javaEnclosingTypeScope(index, expr.startIndex)?.name ?? null)
      if (!receiverType) return null
      // The RECEIVER's declared type, then its in-file ancestors (JLS 8.4.8: a subclass
      // inherits the superclass's method and its return type). One distinct return type at
      // the first declaring level wins; two ancestors disagreeing is refused.
      const returnsOf = (type: string, visited: Set<string>): string | null => {
        if (visited.has(type)) return null
        visited.add(type)
        const own = index.typeMethodReturns.get(type)?.get(name)
        if (own && own.size === 1) return [...own][0]!
        if (own && own.size > 1) return null
        const found = new Set<string>()
        for (const parent of index.typeScopesByName.get(type)?.parents ?? []) {
          const r = returnsOf(parent, visited)
          if (r) found.add(r)
        }
        return found.size === 1 ? [...found][0]! : null
      }
      return returnsOf(receiverType, new Set())
    }
    if (expr.type === "parenthesized_expression") {
      return this.javaReceiverTypeName(expr.namedChild(0) ?? expr, index)
    }
    if (expr.type === "cast_expression") {
      return this.javaDeclaredTypeBaseName(expr.childForFieldName("type"))
    }
    return null
  }

  private javaReceiverOwnerTypeFromFile(
    callNode: Node,
    index: JavaReceiverTypeIndex,
  ): { type: string; evidence: JavaTypeEvidence } | null {
    const objectNode = callNode.childForFieldName("object")
    if (!objectNode) return null
    const pos = callNode.startIndex

    if (objectNode.type === "identifier") {
      const binding = this.javaResolveIdentifierBinding(objectNode.text, pos, index)
      // An ARRAY binding is not an instance of a class: its element type belongs to
      // `xs[i]`, which the element class handles, never to a call on `xs` itself.
      // JAVA-R2-C-001: a typeless binding (an untyped `var` / lambda parameter that shadows
      // an enclosing field) carries no type, so no owner can be attached.
      if (binding && binding.type.length > 0 && !binding.isArray) return { type: binding.type, evidence: binding.evidence }
      // A receiver name that is a TYPE is a static call; its owner is already the
      // written receiver, so there is nothing to add (the 2026-10-18 contract).
      return null
    }

    if (objectNode.type === "field_access") {
      const parts = objectNode.text.split(".")
      if (parts.length === 2 && parts[0] === "this") {
        const name = parts[1]
        // JAVA-R-A-003 (review 2026-12-26): the innermost enclosing type's field wins (JLS
        // 6.5.6.1 — a field declared in the inner class shadows the outer one). The loop used
        // to take the FIRST covering scope in index order, which is the outermost class.
        const covering: JavaTypeScope[] = []
        for (const scope of index.typeScopes) {
          if (scope.start <= pos && pos <= scope.end) covering.push(scope)
        }
        covering.sort((a, b) => b.start - a.start)
        for (const scope of covering) {
          const hit = scope.members.get(name)
          if (hit) return { type: hit.type, evidence: "field" }
        }
      }
      return null
    }

    if (objectNode.type === "method_invocation") {
      const nameNode = objectNode.childForFieldName("name")
      const name = nameNode ? nameNode.text : null
      if (!name) return null
      // A locally declared method's return type is stronger evidence than a
      // conventional builtin spelling (for example a user method toString()).
      if (this.isJavaBuiltin(name) && !index.methodReturns.has(name)) return null
      // JAVA-R2-C-003 (round-2 review, 2026-12-27): the return type of `m()` is evidence ONLY
      // when the RECEIVER's declared type is the type that declares `m`.
      // JAVA-W3-C-002 (wave-3 review, 2026-12-28): the owner is the declared return type of
      // `objectNode`'s method on the type that declares the receiver — `p.get().act()` has
      // owner Q where `P.get(): Q`. `javaReceiverTypeName(objectNode)` resolves the chain
      // through each class's OWN declaration (`typeMethodReturns`), so a project chain is
      // typed even when another class has a same-named method with a different return, and
      // a library receiver (no in-file declaration) gets no owner.
      const chainType = this.javaReceiverTypeName(objectNode, index)
      if (!chainType) return null
      return { type: chainType, evidence: "return" }
    }

    return null
  }

  /**
   * Short annotation name from an annotation/marker_annotation node's name
   * child. The pinned grammar serializes the name as $._name =
   * choice(identifier, scoped_identifier) — probe-verified: `@Override` has a
   * direct identifier, `@org.springframework.stereotype.Service` has a
   * scoped_identifier. The short name is the last dotted segment; bare names
   * pass through unchanged.
   *
   * F6 audit: a third `_reserved_identifier` fallback had been added here on
   * the claim that the grammar's `_name` was a triple choice including it.
   * That name is an underscore-prefixed HIDDEN rule, so `.type` can never
   * equal it and `findChildByType` can never match it — a branch that could
   * not fire. Removed; the two real shapes cover every annotation name.
   */
  private getJavaAnnotationShortName(ann: Node): string | null {
    const nameNode = this.findChildByType(ann, "identifier") || this.findChildByType(ann, "scoped_identifier")
    if (!nameNode) return null
    const text = nameNode.text
    const lastDot = text.lastIndexOf(".")
    return lastDot === -1 ? text : text.slice(lastDot + 1)
  }

  /**
   * Prove a framework annotation's declaration identity from its explicit
   * qualified spelling or single-type import. Wildcard imports and bare-name
   * conventions are insufficient, because project annotations can shadow them.
   */
  private findJavaBoundAnnotation(
    declaration: Node,
    acceptedPaths: Readonly<Record<string, readonly string[]>>,
    index: JavaReceiverTypeIndex,
  ): { name: string; node: Node } | null {
    const target = this.findChildByType(declaration, "modifiers") ?? declaration
    for (let i = 0; i < target.namedChildCount; i++) {
      const annotation = target.namedChild(i)
      if (!annotation || (annotation.type !== "annotation" && annotation.type !== "marker_annotation")) continue
      const nameNode = this.findChildByType(annotation, "scoped_identifier") ||
        this.findChildByType(annotation, "identifier")
      if (!nameNode) continue
      const written = nameNode.text
      const name = written.slice(written.lastIndexOf(".") + 1)
      const validPaths = acceptedPaths[name]
      if (!validPaths) continue
      // A locally declared member annotation type in an enclosing scope
      // shadows a single-type import under Java's member-type lookup rules.
      // An explicit fully qualified annotation bypasses this ambiguity.
      if (!written.includes(".")) {
        let scope: Node | null = declaration
        let locallyShadowed = false
        while (scope && !locallyShadowed) {
          if (
            scope.type === "class_declaration" ||
            scope.type === "record_declaration" ||
            scope.type === "interface_declaration" ||
            scope.type === "enum_declaration" ||
            scope.type === "annotation_type_declaration"
          ) {
            const body =
              this.findChildByType(scope, "class_body") ||
              this.findChildByType(scope, "interface_body") ||
              this.findChildByType(scope, "enum_body") ||
              this.findChildByType(scope, "annotation_type_body")
            if (body) {
              for (let j = 0; j < body.namedChildCount; j++) {
                const member = body.namedChild(j)
                if (member?.type !== "annotation_type_declaration") continue
                const memberName = member.childForFieldName("name")
                if (memberName?.text === written) { locallyShadowed = true; break }
              }
            }
          }
          scope = scope.parent
        }
        if (locallyShadowed) continue
      }
      const resolved = written.includes(".") ? written : index.importSinglePaths.get(written)
      if (resolved && validPaths.includes(resolved)) return { name, node: annotation }
    }
    return null
  }

  /**
   * Bare annotation names extracted from the AST (@Service → Service), read
   * from the identifier field of each annotation node — never from text.
   */
  private getJavaAnnotationNames(node: Node): string[] {
    const names: string[] = []
    const modifiersNode = this.findChildByType(node, "modifiers")
    const target = modifiersNode || node
    for (let i = 0; i < target.namedChildCount; i++) {
      const child = target.namedChild(i)
      if (child && (child.type === "annotation" || child.type === "marker_annotation")) {
        const name = this.getJavaAnnotationShortName(child)
        if (name) names.push(name)
      }
    }
    return names
  }

  /**
   * Semantic text of a value node: for string_literal nodes the concatenated
   * string_fragment children (unquoted) instead of raw quoted text; for all
   * other node types the raw text.
   */
  private extractStringValue(node: Node | null | undefined): string | undefined {
    if (!node) return undefined
    // M37.21 C23: text blocks ("""…""") concatenate their string_fragment
    // children like ordinary literals; a constant-foldable `+` chain
    // ("/a" + "/b") resolves to the JOINED literal instead of leaking raw
    // source text. Non-literal operands (variables, method calls) return
    // undefined — statically unresolvable, never folded from names.
    if (node.type === "string_literal") {
      let fragmentText = ""
      for (let i = 0; i < node.namedChildCount; i++) {
        const c = node.namedChild(i)
        // Probed grammar: plain literals carry string_fragment; text blocks
        // (\"\""…\"\"\") parse as string_literal TOO — with a
        // multiline_string_fragment child — so one reader covers both.
        if (c && (c.type === "string_fragment" || c.type === "multiline_string_fragment")) fragmentText += c.text
      }
      if (fragmentText) return fragmentText
    }
    if (node.type === "binary_expression") {
      return this.extractJavaConstantString(node)
    }
    return node.text
  }

  /** Strict constant-string folder: literals/text blocks/parens/+ chains
   *  only. Any non-literal operand makes the whole expression unresolved. */
  private extractJavaConstantString(node: Node): string | undefined {
    if (node.type === "parenthesized_expression") {
      const inner = node.namedChild(0)
      return inner ? this.extractJavaConstantString(inner) : undefined
    }
    if (node.type === "string_literal") {
      let fragmentText = ""
      for (let i = 0; i < node.namedChildCount; i++) {
        const c = node.namedChild(i)
        if (c && (c.type === "string_fragment" || c.type === "multiline_string_fragment")) fragmentText += c.text
      }
      return fragmentText || undefined
    }
    if (node.type === "binary_expression") {
      const op = node.childForFieldName("operator")?.text
      if (op !== "+") return undefined
      const l = node.namedChild(0)
      const r = node.namedChild(1)
      if (!l || !r) return undefined
      const lt = this.extractJavaConstantString(l)
      const rt = this.extractJavaConstantString(r)
      if (lt === undefined || rt === undefined) return undefined
      const joined = lt + rt
      return joined || undefined
    }
    return undefined
  }

  private getJavaVisibility(modifiers: string[]): "public" | "private" | "protected" | undefined {
    if (modifiers.indexOf("public") !== -1) return "public"
    if (modifiers.indexOf("private") !== -1) return "private"
    if (modifiers.indexOf("protected") !== -1) return "protected"
    return undefined
  }

  /**
   * Extract the base type name from a type node, stripping type arguments so
   * inheritance targets are clean symbol names (Repository<T> → Repository).
   * A scoped type (BaseService.Entity) keeps its full dotted name.
   */
  /**
   * M14 #419 G4: nearest enclosing type scope for call attribution when a
   * method_invocation sits outside any method body (initializer blocks,
   * field initializers, enum constant bodies). Scans the scope stack from
   * the top, skipping member-level scopes (Property/Constant/EnumMember),
   * and returns the nearest type-level scope. Defined in-class so the
   * handler above can reach it without exposing Scope publicly.
   */
  private resolveEnclosingTypeScope(scopeStack: { kind: ASTEngine.SymbolKind; name: string }[]): { name: string; kind: ASTEngine.SymbolKind } | undefined {
    for (let i = scopeStack.length - 1; i >= 0; i--) {
      const s = scopeStack[i]
      if (s.kind === ASTEngine.SymbolKind.Class || s.kind === ASTEngine.SymbolKind.Interface || s.kind === ASTEngine.SymbolKind.Enum || s.kind === ASTEngine.SymbolKind.Type) {
        return { name: s.name, kind: s.kind }
      }
    }
    return undefined
  }

  /**
   * Can this string be a java NAME? Letters, digits, `_`, `$`, and `.` for a
   * qualified name. No regex (analyzers carry no regex literals, R2 register) —
   * a character walk, the same shape as the census instrument's.
   *
   * Used to refuse an edge whose target is not a name at all, rather than to
   * invent one. `newArrayList(v3(), v4())` and `"com.google.common."` both fail
   * it; `V`, `com.google.common.collect`, `ImmutableList.Builder` and
   * `CollectionFeature.NONE` all pass.
   */
  private isJavaNameShape(s: string): boolean {
    if (!s) return false
    for (let i = 0; i < s.length; i++) {
      const c = s[i]
      const ok =
        (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") ||
        c === "_" || c === "$" || c === "."
      if (!ok) return false
    }
    return true
  }

  private extractJavaTypeBaseName(typeNode: Node): string {
    // EXPORTS_JAVA2: this used to return `typeNode.text` for anything that was
    // not a `generic_type`, which is why `extends AbstractMultiset<E>.EntrySet`
    // published the endpoint `AbstractMultiset<E>.EntrySet` and a cast of
    // `@Nullable V[]` published `@Nullable V[]` — 16 such endpoints measured on
    // java-lib, none of which can join to a symbol.
    //
    // It ALSO used to fall back to `node.text` whenever no base name was
    // derivable, and that fallback was the same defect wearing a second hat: it
    // put `this.field` back as the endpoint of `this.field::hashCode`, and it
    // would have put an EMPTY name on an edge for a malformed `generic_type`.
    // "" is the honest answer in both cases — R7's absence rather than a
    // placeholder or a piece of source text — and every caller below is guarded
    // on it.
    return javaTypeBaseName(typeNode)
  }

  /**
   * M59 (#825): every parent is `{name, line}` — the line the PARENT IS NAMED on.
   *
   * java writes a long heritage list on separate lines
   * (`class A extends B\n    implements C, D`), so a clause-start line named only
   * the first entry. Same rule as scala's `extractSupertypes` and the reason the
   * shape is pairs rather than names.
   */
  private overrideTypeArguments(type: Node): string[] {
    const args = this.findChildByType(type, "type_arguments")
    return args?.namedChildren.flatMap(arg => arg && !arg.isExtra ? [arg.text] : []) ?? []
  }

  private extractJavaInheritance(classNode: Node) {
    type Parent = JavaOverrideParent & { line: number }
    const inheritance = {
      extendsClass: null as Parent | null,
      // interface_declaration > extends_interfaces > type_list: EVERY parent is an extends (JLS 9.1.3)
      extendsInterfaces: [] as Parent[],
      implementsInterfaces: [] as Parent[],
      // sealed class permits clause (JLS 8.1.1.2): permitted subtypes are
      // CHILDREN of the sealed class, not ancestors — kept out of parents[]
      // and surfaced separately so callers can emit directional edges.
      permitsSubtypes: [] as { name: string; line: number }[]
    }
    const superclass = this.findChildByType(classNode, "superclass")
    if (superclass) {
      const typeIdentifier = this.findChildByType(superclass, "scoped_type_identifier") ||
                             this.findChildByType(superclass, "generic_type") ||
                             this.findChildByType(superclass, "type_identifier")
      if (typeIdentifier) inheritance.extendsClass = { name: this.extractJavaTypeBaseName(typeIdentifier), typeArguments: this.overrideTypeArguments(typeIdentifier), line: typeIdentifier.startPosition.row + 1 }
    }
    const superInterfaces = this.findChildByType(classNode, "super_interfaces") || this.findChildByType(classNode, "extends_interfaces")
    if (superInterfaces) {
      const targetList = this.findChildByType(superInterfaces, "type_list") || superInterfaces
      const isInterfaceExtends = superInterfaces.type === "extends_interfaces"
      const bucket = isInterfaceExtends ? inheritance.extendsInterfaces : inheritance.implementsInterfaces
      for (let i = 0; i < targetList.namedChildCount; i++) {
        const interfaceType = targetList.namedChild(i)
        if (interfaceType && (interfaceType.type === "type_identifier" || interfaceType.type === "generic_type" || interfaceType.type === "scoped_type_identifier")) {
          bucket.push({ name: this.extractJavaTypeBaseName(interfaceType), typeArguments: this.overrideTypeArguments(interfaceType), line: interfaceType.startPosition.row + 1 })
        }
      }
    }
    const permitsNode = this.findChildByType(classNode, "permits")
    if (permitsNode) {
      const permitsList = this.findChildByType(permitsNode, "type_list") || permitsNode
      for (let i = 0; i < permitsList.namedChildCount; i++) {
        const subtype = permitsList.namedChild(i)
        if (subtype && (subtype.type === "type_identifier" || subtype.type === "generic_type" || subtype.type === "scoped_type_identifier")) {
          inheritance.permitsSubtypes.push({ name: this.extractJavaTypeBaseName(subtype), line: subtype.startPosition.row + 1 })
        }
      }
    }
    return inheritance
  }

  private extractJavaParameters(node: Node, relationships?: ASTEngine.UniversalRelationship[], ownerPrefix?: string, index?: JavaReceiverTypeIndex): ASTEngine.Parameter[] {
    const parameters: ASTEngine.Parameter[] = []
    const formalParams = this.findChildByType(node, "formal_parameters")
    const targetNode = formalParams ? formalParams : node

    for (let i = 0; i < targetNode.namedChildCount; i++) {
      const param = targetNode.namedChild(i)
      if (param && param.type === "formal_parameter") {
        const nameNode = param.childForFieldName("name") || this.findChildByType(param, "identifier")
        if (nameNode) {
          const paramType = this.extractJavaParameterType(param)
          parameters.push({ name: nameNode.text, type: paramType, isOptional: false })
          
          if (relationships && ownerPrefix) {
            const boundParamValue = index ? this.findJavaBoundAnnotation(param, {
              Value: ["org.springframework.beans.factory.annotation.Value"],
            }, index) : null
            if (boundParamValue) {
              // Read the key from the PARAMETER's own annotation: constructor
              // injection (@Value on a ctor param) never has the annotation on
              // the enclosing method node, so looking up there silently found
              // nothing and dropped every config_property edge.
              const valMatch = this.getAnnotationValue(param, "Value", "value", boundParamValue.node)
              if (valMatch && valMatch.startsWith("${") && valMatch.endsWith("}")) {
                relationships.push({
                  source: ownerPrefix + "." + nameNode.text,
                  target: valMatch.substring(2, valMatch.length - 1).split(":")[0],
                  type: ASTEngine.RelationshipType.Uses,
                  confidence: 1.0,
                  // M59 (#825): the key is written in the PARAMETER's own
                  // `@Value` — the parameter is the node that carries it.
                  ...(this.annotationLine(param, "Value") ? { line_number: this.annotationLine(param, "Value")! } : {}),
                  metadata: { isConfiguration: true, relationshipType: "config_property" }
                })
              }
            }
          }
        }
      } else if (param && param.type === "spread_parameter") {
        // Varargs (JLS 8.4.1): grammar has no named fields; the name lives
        // inside the trailing variable_declarator, the type is the remaining
        // child. Modeled as an array type ("T[]"), matching the ERROR-node
        // recovery convention and JVM erasure shape.
        const decl = this.findChildByType(param, "variable_declarator")
        const nameNode = decl ? this.findChildByType(decl, "identifier") : null
        if (nameNode) {
          let spreadType: string | undefined = undefined
          for (let cIdx = 0; cIdx < param.namedChildCount; cIdx++) {
            const c = param.namedChild(cIdx)
            if (c && c.type !== "modifiers" && !stringIncludes(c.type, "annotation") && c.type !== "variable_declarator") {
              spreadType = c.text
              break
            }
          }
          parameters.push({ name: nameNode.text, type: (spreadType || "unknown") + "[]", isOptional: false, variadic: true })
        }
      } else if (param && param.type === "ERROR") {
        // ERROR-node recovery: tree-sitter exposes no structure for malformed
        // parameter text, so this block is best-effort text processing — but
        // every tokenization/stripping step is done by character walk, never
        // regex (the M12 census must stay green: zero unclassified usages).
        let rawText = param.text
        if (rawText.startsWith(",")) rawText = rawText.slice(1)
        rawText = rawText.trim()
        if (rawText) {
          const parts = splitByChar(rawText, ",")
          for (const p of parts) {
            const pt = p.trim()
            if (!pt) continue
            const tokens = tokenizeWhitespace(pt)
            let name = tokens[tokens.length - 1]
            let cleanName = ""
            for (let ci = 0; ci < name.length; ci++) {
              const ch = name[ci]
              if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || (ch >= "0" && ch <= "9") || ch === "_") cleanName += ch
            }
            name = cleanName
            if (name) {
              const lastToken = tokens[tokens.length - 1]
              let typeGuess = pt.length > lastToken.length ? pt.slice(0, pt.length - lastToken.length).trim() : ""
              // Strip @Annotation prefixes and ellipsis varargs by char walk.
              typeGuess = stripJavaAnnotations(typeGuess).split("...").join("[]").trim() || "unknown"
              parameters.push({ name, type: typeGuess, isOptional: false })
            }
          }
        }
      }
    }
    return parameters
  }

  private extractJavaParameterType(paramNode: Node): string | undefined {
    const typeNode = paramNode.childForFieldName("type")
    if (typeNode) return typeNode.text
    for (let i = 0; i < paramNode.namedChildCount; i++) {
      const child = paramNode.namedChild(i)
      // Annotation nodes are NOT types (claim 27): the spread path skipped
      // them, this fallback did not — a modifier-only parameter degraded to
      // its annotation text as the type.
      if (child && child.type !== "identifier" && child.type !== "modifiers" && !stringIncludes(child.type, "annotation")) return child.text
    }
    return undefined
  }

  private extractJavaReturnType(node: Node): string | undefined {
    const typeNode = node.childForFieldName("type")
    if (typeNode) return typeNode.text
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child && (child.type === "type_identifier" || child.type === "generic_type" || child.type === "array_type" || child.type === "scoped_type_identifier" || child.type === "void_type" || child.type === "integral_type" || child.type === "floating_point_type" || child.type === "boolean_type")) {
        return child.text
      }
    }
    return undefined
  }

  private extractJavaFieldType(fieldNode: Node): string | undefined {
    return this.extractJavaReturnType(fieldNode)
  }

  private buildJavaCallExpression(invocationNode: Node): string {
    const objectNode = invocationNode.childForFieldName("object")
    const nameNode = invocationNode.childForFieldName("name")
    if (!nameNode) {
      // Defensive fallback (claim 26): the no-name path returned the RAW text
      // (`foo(a,b)`), whose split(".").pop() kept the argument list in the
      // call target. Strip at the first '(' so a degraded shape never leaks
      // args into the graph.
      const text = invocationNode.text
      const paren = text.indexOf("(")
      return paren === -1 ? text : text.slice(0, paren)
    }
    if (objectNode) {
      const objectText = objectNode.type === "method_invocation" ? this.buildJavaCallExpression(objectNode) : objectNode.text
      return `${objectText}.${nameNode.text}`
    }
    return nameNode.text
  }

  /**
   * Is a type name lexically visible at this use site? Same-name nested
   * types in UNRELATED classes are not visible, even when this file's
   * global type-name index contains their leaf.
   *
   * Restrict this to lexical declarations. Imported types and project-index
   * declarations are handled separately by the call filter.
   */
  private javaLexicalTypeVisible(name: string, site: Node): boolean {
    const isType = (type: string): boolean =>
      type === "class_declaration" || type === "interface_declaration" ||
      type === "enum_declaration" || type === "record_declaration" ||
      type === "annotation_type_declaration"
    for (let cursor: Node | null = site; cursor; cursor = cursor.parent) {
      if (isType(cursor.type) && cursor.childForFieldName("name")?.text === name) return true
      let container: Node | null = null
      if (cursor.type === "program") container = cursor
      else if (isType(cursor.type)) {
        container = this.findChildByType(cursor, "class_body") ||
          this.findChildByType(cursor, "interface_body") ||
          this.findChildByType(cursor, "enum_body") ||
          this.findChildByType(cursor, "annotation_type_body")
      }
      if (!container) continue
      for (let i = 0; i < container.namedChildCount; i++) {
        const candidate = container.namedChild(i)
        if (candidate && isType(candidate.type) &&
            candidate.childForFieldName("name")?.text === name) return true
      }
    }
    return false
  }

  /** A JDK-looking name is not evidence that a call binds to the JDK. */
  private isJavaBuiltin(
    call: string,
    index?: JavaReceiverTypeIndex,
    site?: Node,
    projectIndex?: ProjectIndex,
  ): boolean {
    const dot = call.indexOf(".")
    const root = dot >= 0 ? call.slice(0, dot) : call
    const historicallyBuiltin = JAVA_BUILTIN_CALLS.has(call) || JAVA_BUILTIN_ROOTS.has(root)
    if (!historicallyBuiltin) return false
    if (index) {
      if (dot >= 0) {
        if (site && this.javaLexicalTypeVisible(root, site)) return false
        // A variable/field receiver shadows an imported type name.
        if (site && this.javaResolveIdentifierBinding(root, site.startIndex, index)) return false
        // A named single-type import binds this type unless a nearer lexical
        // declaration or variable won above. An unrelated nested declaration
        // elsewhere in this compilation unit cannot defeat that import.
        const imported = index.importSinglePaths.get(root)
        if (imported) {
          if (!imported.startsWith("java.") && !imported.startsWith("javax.") &&
              !imported.startsWith("jdk.") && !imported.startsWith("sun.")) return false
          return historicallyBuiltin
        }
        // Only a type, not a coincidentally named field/method, counts as
        // a declaration of a conventionally named class in another file.
        if (projectIndex?.complete === true && projectIndex.typeKinds.has(root)) return false
      } else if (site) {
        const enclosing = this.javaEnclosingTypeScope(index, site.startIndex)
        if (enclosing?.methodNames?.has(call)) return false
      }
    }
    return historicallyBuiltin
  }

  /**
   * M14 incoming — the external-target marker, and only for the PROVABLE cases.
   *
   * `script/m14/incoming-gate.ts` counts an edge as resolved (one declaration), ambiguous
   * (several), or unresolved. A JDK symbol is a fourth thing — legitimately outside the
   * corpus — and an unmarked edge of that kind is indistinguishable from a broken one, so it
   * counts against the lane. Measured before this marker existed on java (200 files,
   * `npx tsx script/m14/incoming-gate.ts java java 200 --json`): **16,021 unresolved of 26,095
   * edges, `markedExternal 0` on EVERY type**, and `imports` 2,716 of 2,716 unresolved.
   *
   * Only two facts are provable from a single file, so only two are asserted:
   *   - the target carries a JVM-platform / Kotlin-stdlib qualifier (`java.`, `javax.`,
   *     `jakarta.`, `jdk.`, `sun.`, `com.sun.`, `kotlin.`, `kotlinx.`);
   *   - the target's ROOT segment is a local name the file IMPORTS from such a module, and the
   *     file does not declare that name itself.
   *
   * Deliberately NOT marked, because the prefix proves nothing about a single file:
   *   - `org.` / `com.` third-party packages — in a multi-module build `com.acme` IS project
   *     source, the same reason `com.sun` and `com.mycompany` were separated in `isJavaBuiltin`;
   *   - wildcard imports (`import java.util.*`) — the file never names the type;
   *   - java.lang simple names used with no import (`String`, `Object`, `System`). They are
   *     *probably* the platform types, and "probably" is what this marker must not say: an
   *     unproven marker hides a genuine unresolved edge behind a claim the file cannot make.
   *     They stay counted against the lane until a rule can prove them.
   */
  private markExternalTargets(
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
    imports: ASTEngine.ImportInfo[],
    context?: ASTEngine.AnalyzeContext,
  ): number {
    // THE CLAIM'S NAMESPACE LIST, and `kotlin.`/`kotlinx.` are NOT on it. Measured at WHOLE
    // POPULATION (11,155 files, `incoming-gate java java 0`, 2026-10-18): 28 imports and 1 references
    // carrying a kotlin/kotlinx external claim were REFUTED by the project key space — the
    // kotlinx-coroutines project own those packages (its own module-info publishes `exports
    // kotlinx.coroutines…` as Namespace symbols, and `targetOwner("kotlinx.coroutines.BuildersKt")`
    // is exactly `kotlinx.coroutines`). A library namespace is not a reserved platform namespace:
    // JLS §6.1 / JPMS / JEP 260 reserve `java.`/`javax.`/`jdk.`/`sun.`/`com.sun.` (the arbiter's own
    // `RESERVED_PLATFORM_NAMESPACES` citation list), while ANY project can legally define packages
    // under `kotlin.`, `kotlinx.` or `jakarta.`. A claim the project can refute is not a claim this
    // marker may make, so kotlin/kotlinx targets now stay UNCLAIMED (honest unresolved rows) instead
    // of being excused by a per-file marker. The cost is measured, not hidden: 225 verified claims
    // and 29 refuted ones move from the claim columns to unresolved, and `extFAIL` gains 0.
    // jakarta.* is project-ownable; absence of a project symbol is not a
    // JVM/platform proof. The evidence-aware citation channel handles it.
    const JVM_ROOTS = ["java.", "javax.", "jdk.", "sun.", "com.sun."]

    const isJvmModule = (name: string): boolean => JVM_ROOTS.some((r) => name.startsWith(r))

    const declared = new Set<string>()
    for (const s of symbols) {
      const n = String(s?.name ?? "")
      if (n.length > 0) declared.add(n)
      const q = String((s as { qualifiedName?: string })?.qualifiedName ?? "")
      if (q.length > 0) declared.add(q)
    }

    // Local name -> module, taken from THIS file's own import list. The analyzer already
    // emitted it for the engine, so the proof is the lane's own output rather than a guess
    // about a classpath the analyzer cannot see.
    const importedFromJvm = new Map<string, string>()
    for (const im of imports as any[]) {
      const module = String(im?.module ?? "")
      if (module.length === 0 || !isJvmModule(module)) continue
      if (im?.isNamespace === true || im?.metadata?.isWildcard === true || module.endsWith(".*")) continue
      const items = Array.isArray(im?.items) ? im.items : []
      let named = false
      for (const it of items) {
        const n = String(it?.name ?? it?.alias ?? "")
        if (n.length > 0) {
          importedFromJvm.set(n, module)
          named = true
        }
      }
      if (!named) {
        const leaf = module.slice(module.lastIndexOf(".") + 1)
        if (leaf.length > 0 && leaf !== "*") importedFromJvm.set(leaf, module)
      }
    }

    let marked = 0
    for (const r of relationships as any[]) {
      const target = String(r?.target ?? "")
      if (target.length === 0) continue
      const md = (r.metadata ?? (r.metadata = {})) as Record<string, unknown>
      if (md.isExternalTarget === true) continue
      // A name this file or the complete project declares is project code,
      // regardless of whether its spelling resembles a library namespace.
      if (declared.has(target)) continue
      if (context?.projectIndex?.complete === true &&
          (context.projectIndex.typeKinds.has(target) || context.projectIndex.symbolNames.has(target))) continue

      // THE PAIRED IMPORT MENTION — the narrow claim. An `import_declaration_mention` references edge
      // carries the same module path as its `imports` sibling, and the claim is its evidence. It is
      // NARROWED TO JVM-ROOT MODULES (`java.`/`javax.`/`jakarta.`/`jdk.`/`sun.`/`com.sun.`/`kotlin.`):
      // those can never be project code, so the claim cannot override a resolution the key space
      // answers. Measured at whole-repo scope, claiming EVERY mention stole 4,285 already-resolved
      // references (project-internal `com.<project>.*` imports resolve via qualifiedName), which is a
      // regression with a nicer `unresolved` — the class this programme refuses.
      if (String(r?.type ?? "") === "references"
          && (md as any).relationshipType === "import_declaration_mention"
          && isJvmModule(target) && !declared.has(target)) {
        md.languageNamespace = [target]
        // AND THE STORE-VISIBLE HALF OF THE SAME CLAIM (java lane, 2026-12-06).
        //
        // MEASURED DEFECT. This branch stated its claim in ONE of the two vocabularies the programme
        // reads. `languageNamespace` is the ARBITER's channel (`script/m14/incoming-rule.ts`
        // `extractExternalClaim` reads it FIRST and `namespaceMatchOf` verifies it), so
        // `incoming-gate.ts` counts these rows `externalVerified`. `isExternalTarget` is the STORE's
        // channel: `brain/schema-ddl.ts` builds the generated `target_basis` column from
        // `json_extract(metadata,'$.isExternalTarget')` ALONE, so every row this branch claimed still
        // read `target_basis='unresolved'` in the live store. The two instruments therefore disagreed
        // about the SAME ROWS: on the store's java population, `java.util.List` carried 5 `imports`
        // rows marked `builtin-lib-type` AND 5 `references` rows this branch claimed, with the
        // references half counted as unresolved — 63 referential rows, 20 distinct targets, exactly
        // the targets `java.*`/`javax.*` that JLS §6.1 reserves so no project may declare them.
        //
        // WHY THIS CLAIM IS UNREFUTABLE (rule 2 of this campaign). The target carries a reserved
        // platform root (`java.`, `javax.`, `jdk.`, `sun.`, `com.sun.`), which JLS §6.1 / JPMS / JEP 260
        // reserve to the platform, so project code cannot legally declare a competing namespace; the
        // project key space is consulted anyway at the guard above when it is complete. Measured on
        // the full store population: 0 of these 20 targets is declared by ANY project symbol, and 0
        // of 20 by a Java symbol.
        //
        // NOT A NEW CLASS OF CLAIM: this is the same `builtin-lib-type` marker the `imports` sibling
        // of every one of these rows already carries, with the same specifier vocabulary, so the
        // store now states about a mention what it already stated about the import that produced it.
        md.isExternalTarget = true
        md.externalReason = "builtin-lib-type"
        md.externalSpecifier = JVM_ROOTS.find((p) => target.startsWith(p)) ?? ""
        marked++
        continue
      }

      // THE JAVA.LANG CLOSED-VOCABULARY CLAIM — see JAVA_LANG_TYPES above. Bare names only, never a
      // declaration of this file, never shadowed by a same-named import of another JVM type.
      // THE CLOSED-VOCABULARY CLAIM, now on the HERITAGE and CONSTRUCTION kinds too: `extends
      // Exception`, `implements Runnable`, `new StringBuilder()` all name JDK types this project
      // cannot declare, so they can never resolve against its key space. The claim says exactly
      // that ("the project's own facts do not answer a name the JDK's java.lang defines") and is
      // verified against the carried list — it does NOT select a declaration, so it cannot move
      // `arbitraryTwin` or `resolved`; measured whole-repo before/after confirms both.
      // references, extends, implements and instantiates only: the heritage/construction surface.
      // JAVA DECORATES: the annotation APPLICATION is the same platform name the `references`
      // edge beside it already claims; include the kind so a JDK annotation decorates row
      // resolves through the same closed-vocabulary claim instead of landing in the GAP.
      const CLAIMED_KINDS = new Set(["references", "extends", "implements", "instantiates", "decorates"])
      if (JAVA_LANG_TYPES.has(target) && !importedFromJvm.has(target)
          && CLAIMED_KINDS.has(String(r?.type ?? ""))) {
        md.languageNamespace = [target]
        // AND THE STORE-VISIBLE HALF, ONLY WHERE IT IS PROVABLE (java lane, 2026-12-06).
        //
        // THE DEFECT IS THE SAME ONE AS THE BRANCH ABOVE, but this branch's evidence is a CLOSED
        // VOCABULARY rather than a reserved namespace, so the proof required is different and is
        // demanded here rather than assumed. Measured on the live store: 70 referential rows are
        // counted `unresolved` while the arbiter counts them `externalVerified`, on 11 distinct
        // java.lang names (`String` 38, `AssertionError` 9, `IllegalArgumentException` 4,
        // `Override` 5, `Exception` 4, `CharSequence` 3, `Long` 2, `IllegalStateException` 2,
        // `Comparable` 1, `Iterable` 1, `Double` 1).
        //
        // WHY THE GUARD, AND WHY IT IS NOT PEDANTRY. JLS §7.3 implicitly imports `java.lang.*` into
        // every compilation unit, so these names are USUALLY the platform types — but "usually" is
        // precisely the claim this file's own doctrine refuses to publish into the store: a project
        // MAY declare its own `String`, and then the marker would assert "outside the project" about
        // a project class. The measurement found the risk is not hypothetical in this very
        // repository: `Override` — which is on the JDK vocabulary list above — is ALSO declared by a
        // project symbol (`RelationshipType.Override`, src/ast/types.ts), so 5 of these rows would
        // become a FALSE external claim if the whole vocabulary were marked. The guard is therefore
        // the campaign's rule 2 expressed in code: on a COMPLETE project index, a name the project
        // declares is project code and is never claimed. Without a complete index the row keeps its
        // existing arbiter-channel citation and stays unresolved in the store — fail-closed, the
        // same `=== true` discipline the project-scope branch below already applies.
        if (context?.projectIndex?.complete === true
            && !context.projectIndex.symbolNames.has(target)) {
          md.isExternalTarget = true
          md.externalReason = "project-scope-bare-name"
          md.externalProof = `ProjectIndex.complete === true; symbolNames has no "${target}"; the name is also in the JDK java.lang vocabulary (JLS 7.3 implicit import)`
        }
        marked++
        continue
      }

      // Module URIs — the `<module>:<name>` form this lane emits for `imports`.
      const colon = target.indexOf(":")
      if (colon > 0 && !target.startsWith("/") && !target.includes("/")) {
        const module = target.slice(0, colon)
        if (isJvmModule(module)) {
          md.isExternalTarget = true
          md.externalReason = "builtin-module"
          md.externalSpecifier = module
          marked++
        }
        continue
      }

      if (isJvmModule(target)) {
        md.isExternalTarget = true
        md.externalReason = "builtin-lib-type"
        md.externalSpecifier = JVM_ROOTS.find((p) => target.startsWith(p)) ?? ""
        marked++
        continue
      }

      const root = target.split(".")[0]
      if (root.length === 0 || declared.has(root)) continue
      const module = importedFromJvm.get(root)
      if (module !== undefined) {
        md.isExternalTarget = true
        md.externalReason = "builtin-lib-type"
        md.externalReceiver = root
        md.externalSpecifier = module
        marked++
        continue
      }

      // ── A PLAIN IDENTIFIER THE WHOLE PROJECT DOES NOT DECLARE IS PLATFORM CODE (task-172) ──
      //
      // THE RULING THIS REPLACES, AND WHY IT IS NOW OBSOLETE. `JAVA-RESIDUAL.md` §4 ruled the largest
      // cause NOT DOABLE with this file's own earlier reasoning quoted back:
      //   *"`String`, `Object`, `System`… are **probably** the platform types, and 'probably' is what this
      //   marker must not say: an unproven marker hides a genuine unresolved edge behind a claim the file
      //   cannot make. They stay counted against the lane until a rule can prove them."*
      // That refusal was RIGHT about a per-file analyzer, which has no project key space. It became
      // WRONG on 2026-10-17 when `ProjectIndex.complete` landed — the index can now state that
      // it saw the project's WHOLE admitted file set, which turns "the project declares no such name"
      // from a guess into a statement a claim may rest on.
      //
      // THE TEST IS `=== true`, NEVER OBJECT TRUTHINESS. `complete` is optional and FAIL-CLOSED: every
      // constructor leaves it undefined, `deserializeProjectIndex` reads an absent field as `false`, and
      // a SAMPLED run (`maxFiles > 0`) stamps false over even a cached whole-run payload. A sampled index
      // is not the project: a declaration in an unsampled file of the SAME repository would refute the
      // claim, raising `extFAIL` — the must-not-rise column. So a sampled or legacy index adds NOTHING
      // here, and the no-`--index` arm stays byte-identical to its pre-change value.
      //
      // SCOPE, DELIBERATELY NARROW:
      //  * PLAIN identifier only (`/^[A-Za-z_$][A-Za-z0-9_$]*$/`). Dotted and qualified targets keep
      //    their existing paths above: `imports` module paths belong to the arbiter's `importPath` claim
      //    (`incoming-rule.ts`, landed in `JAVA-AND-BASH-OWED.md` ITEM 1) and the binding family is
      //    untouched — the proposal's own constraint.
      //  * Reserved words are NOT names: `this`/`super`/`int`/`class`… are refused rather than claimed,
      //    because "the project declares no `super`" is true and says nothing. A marker that launders a
      //    non-name into an external claim is the class this programme refuses.
      //  * A name THIS file declares never reaches here (`declared.has(target)` above), and a name the
      //    PROJECT declares is refused by `symbolNames` — that second check is the CONTROL: a two-file
      //    repository that declares its own `Map` is not marked, and the claim would flip to refuted if
      //    this test were dropped.
      if (md.isExternalTarget === true) continue
      if (context?.projectIndex?.complete !== true) continue
      if (String(r?.type ?? "") === "imports" || String(r?.type ?? "") === "brain_import") continue
      if (!isPlainJavaIdentifier(target)) continue
      if (JAVA_RESERVED.has(target)) continue
      if (context.projectIndex.symbolNames.has(target)) continue
      md.isExternalTarget = true
      md.externalReason = "project-scope-bare-name"
      md.externalProof = `ProjectIndex.complete === true; symbolNames has no "${target}"`
      marked++
    }
    return marked
  }

  private getAnnotationValue(node: any, annotationName: string, key: string, exactAnnotation?: Node): string | undefined {
    const findAllAnnotations = (n: Node) => {
      const results = [];
      for (let i = 0; i < n.namedChildCount; i++) {
        const child = n.namedChild(i)
        if (child && (child.type === "annotation" || child.type === "marker_annotation")) results.push(child);
      }
      return results;
    };
    
    let annotations = exactAnnotation ? [exactAnnotation] : findAllAnnotations(node);
    const modifiersNode = (() => {
      for (let i = 0; i < node.namedChildCount; i++) {
        const child = node.namedChild(i); if (child && child.type === "modifiers") return child;
      }
      return null;
    })();
    
    if (modifiersNode && !exactAnnotation) {
      annotations = annotations.concat(findAllAnnotations(modifiersNode));
    }
    
    for (let j = 0; j < annotations.length; j++) { const ann = annotations[j]
      const name = this.getJavaAnnotationShortName(ann)
      if (name && name === annotationName) {
        const argsNode = this.findChildByType(ann, "annotation_argument_list")
        if (!argsNode) return undefined
        
        for (let i = 0; i < argsNode.namedChildCount; i++) {
          const arg = argsNode.namedChild(i)
          if (!arg) continue
          if (arg.type === "element_value_pair") {
             const keyNode = this.findChildByType(arg, "identifier")
             if (keyNode && keyNode.text === key) {
                const valNode = arg.namedChild(arg.namedChildCount - 1)
                return this.extractStringValue(valNode)
             }
          } else if (key === "value" && arg.type === "element_value_array_initializer") {
            // Array-valued routes: @RequestMapping({"/a","/b"}) — the FIRST
            // element is the primary route under the single-route model; the
            // pre-fix path fell to extractStringValue(arg) and leaked the RAW
            // initializer text (probe: route `{"/a","/b"}`, 2026-09-08).
            const first = arg.namedChild(0)
            if (first) return this.extractStringValue(first)
            return undefined
          } else if (key === "value" && arg.type !== "element_value_pair") {
             return this.extractStringValue(arg)
          }
        }
      }
    }
    return undefined
  }

  /**
   * JAVA-W5-C-002: EVERY string literal a mapping annotation states for `key` — an
   * array-valued route (`@GetMapping({"/a","/b"})`, `@RequestMapping(value = {"/c","/d"})`,
   * JAX-RS `@Path({"/g","/h"})`) declares one endpoint per element (Spring: the set of
   * paths a handler maps). Both the positional form (`key === "value"`, an
   * `element_value_array_initializer` or a single value) and the named
   * `element_value_pair` form (`value = ...`, `path = ...`) are read, and an array returns
   * ALL its elements instead of the first. Returns [] when the key is absent or holds no
   * resolvable literal (a constant/variable path stays unresolved — never folded from names).
   */
  private getAnnotationValues(node: any, annotationName: string, key: string, exactAnnotation?: Node): string[] {
    const findAllAnnotations = (n: Node) => {
      const results: Node[] = []
      for (let i = 0; i < n.namedChildCount; i++) {
        const child = n.namedChild(i)
        if (child && (child.type === "annotation" || child.type === "marker_annotation")) results.push(child)
      }
      return results
    }
    let annotations = exactAnnotation ? [exactAnnotation] : findAllAnnotations(node)
    const modifiersNode = (() => {
      for (let i = 0; i < node.namedChildCount; i++) {
        const child = node.namedChild(i)
        if (child && child.type === "modifiers") return child
      }
      return null
    })()
    if (modifiersNode && !exactAnnotation) annotations = annotations.concat(findAllAnnotations(modifiersNode))
    const collect = (valNode: Node | null | undefined): string[] => {
      if (!valNode) return []
      if (valNode.type === "element_value_array_initializer") {
        const out: string[] = []
        for (let k = 0; k < valNode.namedChildCount; k++) {
          const el = valNode.namedChild(k)
          if (!el) continue
          const v = this.extractStringValue(el)
          if (v !== undefined && v.length > 0) out.push(v)
        }
        return out
      }
      const v = this.extractStringValue(valNode)
      return v !== undefined && v.length > 0 ? [v] : []
    }
    for (const ann of annotations) {
      if (this.getJavaAnnotationShortName(ann) !== annotationName) continue
      const argsNode = this.findChildByType(ann, "annotation_argument_list")
      if (!argsNode) return []
      for (let i = 0; i < argsNode.namedChildCount; i++) {
        const arg = argsNode.namedChild(i)
        if (!arg) continue
        if (arg.type === "element_value_pair") {
          const keyNode = this.findChildByType(arg, "identifier")
          if (keyNode && keyNode.text === key) {
            const valNode = arg.namedChild(arg.namedChildCount - 1)
            return collect(valNode)
          }
        } else if (key === "value") {
          return collect(arg)
        }
      }
    }
    return []
  }

  /** Accept alpha-equivalence only for structurally unbounded method variables. */
  private hasOnlyUnboundedJavaTypeParameters(node: Node): boolean {
    const params = this.findChildByType(node, "type_parameters")
    if (!params) return false
    let count = 0
    for (let i = 0; i < params.namedChildCount; i++) {
      const param = params.namedChild(i)
      if (!param || param.type !== "type_parameter") continue
      count++
      if (this.findChildByType(param, "type_bound") || param.namedChildCount !== 1) return false
      if (param.namedChild(0)?.type !== "type_identifier") return false
    }
    return count > 0
  }

  private getJavaGenericParameters(node: any): string[] | undefined {
    const typeParamsNode = this.findChildByType(node, "type_parameters");
    if (!typeParamsNode) return undefined;
    const params: string[] = [];
    for (let i = 0; i < typeParamsNode.namedChildCount; i++) {
      const child = typeParamsNode.namedChild(i);
      if (child && child.type === "type_parameter") {
        // The payload is the VARIABLE name, not the declaration text —
        // `<T extends Foo>` pushes T (probe 2026-09-08 pushed "T extends Foo",
        // mixing bounds into the name). Bounds remain visible in source; the
        // grammar gives the variable as a type_identifier child (no name field).
        const nameChild = child.childForFieldName("name") || this.findChildByType(child, "type_identifier")
        params.push(nameChild ? nameChild.text : child.text);
      }
    }
    return params.length > 0 ? params : undefined;
  }

  /**
   * JLS 7.7 — a `module-info.java` compilation unit. The ONE implementation.
   *
   * WHAT IS EMITTED, PER DIRECTIVE SHAPE, and every row below is pinned by a
   * fixture (three of them are INCOMING_JAVA fixtures written for this file):
   *
   *   `module M { … }`        a `Module` symbol. It carries no `ownerName`, so
   *                           the existing post-pass also lists it in `exports[]`
   *                           — correct, because `requires M` is how another
   *                           module names it (java/module-exports-jpms).
   *   `exports P [to M…];`    a `Namespace` symbol for P owned by M, an `exports`
   *                           edge M -> P (`module_exports`, with the `to` list in
   *                           `qualifiedTo`), a `references` MENTION of P
   *                           (`module_exports_mention`), and a `references` row
   *                           per `to` module (`module_exports_package_to`).
   *   `requires [t|s] M2;`    an `imports` edge M -> M2 (`module_requires`), a
   *                           `references` mention (`module_requires_mention`),
   *                           and an `imports[]` entry (ImportInfo) — the channel
   *                           `brain_import` reads.
   *   `opens`/`uses`/`provides`  one `references` row per named target, labelled
   *                           from JAVA_MODULE_DIRECTIVE_FIELDS.
   *
   * BOTH LABELS PER DIRECTIVE is the family rule this lane already states for
   * `import` declarations at the analyzer's import site ("`imports` is the
   * DEPENDENCY … and `references` is the MENTION"), and erlang's analyzer states
   * it for its own `-import`. java/jpms-module-exports pins it row by row; the
   * `mentions` are what the reference-resolution surface joins against, the
   * dependencies are what the module-dependency pass reads.
   *
   * WHY `requires` IS AN `imports` EDGE AND `exports` AN `exports` EDGE. JLS 7.7.1
   * makes `requires M` a compile-time MODULE DEPENDENCY, which is the same fact an
   * `import` states, so it takes the same kind — the two halves of JPMS must not
   * share a label or "what does this file depend on" becomes unanswerable
   * (java/jpms-module-exports forbids an `imports` row for an exported package,
   * and an `exports` row for a required module). JLS 7.7.2 makes `exports P`
   * "this unit makes P visible to importers", which is exactly the `exports`
   * kind's claim, and java/module-info + java/jpms-module-exports pin the row.
   *
   * `opens` grants deep REFLECTIVE access and is not an export in any sense the
   * `exports` kind asserts, so no `exports` row is emitted for it (pinned by
   * java/jpms-module-exports' forbid); it keeps its `references` row. The `to`
   * clause RESTRICTS who may read P, so an `exports` edge from M to a `to` target
   * would assert the opposite of what the clause says: it stays a mention plus
   * `qualifiedTo` metadata.
   *
   * `requires static` is an OPTIONAL dependency at compile time and REQUIRED at
   * run time, which is a different claim from a plain `requires`, so it is
   * published at 0.9 with `inferred: true` and
   * `reasonCode: "optional-module-dependency"` (java/module-info pins
   * confidenceMin AND confidenceMax at 0.9 for exactly that row) rather than
   * being spelled as a second label.
   *
   * `provides`/`uses` rows are the two remaining directive shapes in the grammar.
   * This corpus contains 0 of both (probe: 0 `opens_module_directive`, 0
   * `provides_module_directive`, 0 `uses_module_directive` over 3,275 files), so
   * their labels are pinned by fixtures rather than by corpus frequency and are
   * recorded as such.
   *
   * Node shapes are probe-verified against the pinned wasm, not assumed
   * (java-node-shape-probe.mts):
   *   module_declaration         field `name` -> scoped_identifier | identifier,
   *                              field `body` -> module_body
   *   exports_module_directive   FIRST named child is the package; any `to`
   *                              clause follows the anonymous `to` token
   *   requires_module_directive  first named child is the module name, UNLESS a
   *                              `requires_modifier` (`transitive`/`static`)
   *                              comes first — so the modifier is skipped by node
   *                              type, never by position
   */
  private emitJavaModuleDeclaration(
    declNode: Node,
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
    imports: ASTEngine.ImportInfo[],
  ): void {
    const nameNode = declNode.childForFieldName("name") || this.findChildByType(declNode, "scoped_identifier") || this.findChildByType(declNode, "identifier")
    if (!nameNode) return
    const moduleName = nameNode.text
    if (!moduleName) return

    symbols.push({
      name: moduleName,
      kind: ASTEngine.SymbolKind.Module,
      range: this.nodeToRange(nameNode),
      visibility: "public",
      comments: [],
      metadata: { nodeType: "module_declaration", isJavaModule: true },
    })

    const body = declNode.childForFieldName("body") || this.findChildByType(declNode, "module_body")
    if (!body) return

    // A declared package gets ONE Namespace symbol and ONE edge even when two
    // directives name it (or one directive repeats it), so the module's export
    // set cannot double-count a package.
    const emittedPackages = new Set<string>()
    for (let i = 0; i < body.namedChildCount; i++) {
      const n = body.namedChild(i)
      if (!n) continue
      if (n.type === "exports_module_directive") {
        const pkgNode = this.findChildByType(n, "scoped_identifier") || this.findChildByType(n, "identifier")
        if (pkgNode && pkgNode.text && !emittedPackages.has(pkgNode.text)) {
          const pkgName = pkgNode.text
          emittedPackages.add(pkgName)
          const qualifiedTo = this.readJavaQualifiedExportTargets(n)
          symbols.push({
            name: pkgName,
            kind: ASTEngine.SymbolKind.Namespace,
            // The package is named on the `exports` line, not on `module`.
            range: this.nodeToRange(pkgNode),
            visibility: "public",
            ownerName: moduleName,
            ownerKind: ASTEngine.SymbolKind.Module,
            metadata: { nodeType: "exports_module_directive", isExportedPackage: true },
          })
          relationships.push({
            source: moduleName,
            target: pkgName,
            type: ASTEngine.RelationshipType.Exports,
            // JLS 7.7.2 is structural syntax: the directive is written, so this
            // is a parse fact and not a heuristic.
            confidence: 1.0,
            // The line the PACKAGE is named on — the directive's own name node.
            line_number: pkgNode.startPosition.row + 1,
            metadata: {
              relationshipType: "module_exports",
              isModuleDirective: true,
              isJavaModuleDirective: true,
              moduleName,
              ...(qualifiedTo ? { qualifiedTo } : {}),
            },
          })
          // The MENTION beside the dependency, the same pairing every import
          // declaration in this lane keeps: the dotted path is what the
          // reference-resolution surface joins against.
          relationships.push({
            source: moduleName,
            target: pkgName,
            type: ASTEngine.RelationshipType.References,
            confidence: 1.0,
            line_number: pkgNode.startPosition.row + 1,
            metadata: {
              relationshipType: "module_exports_mention",
              isModuleDirective: true,
              isJavaModuleDirective: true,
              reasonCode: "module_directive",
              moduleName,
            },
          })
        }
      } else if (n.type === "requires_module_directive") {
        // The modifier is read as a NAMED NODE whose own text says which of the
        // two it is: `requires transitive com.x` and `requires static com.y` are
        // the same node type with different tokens, and the two are different
        // facts (JLS 7.7.1). Skipping by node type alone (the pre-fold code)
        // read BOTH as transitive.
        let modNode: Node | null = null
        let transitive = false
        let isStatic = false
        for (let j = 0; j < n.namedChildCount; j++) {
          const c = n.namedChild(j)
          if (!c) continue
          if (c.type === "requires_modifier") {
            if (c.text.trim() === "transitive") transitive = true
            else if (c.text.trim() === "static") isStatic = true
            continue
          }
          if (isJavaNameNode(c)) { modNode = c; break }
        }
        const required = modNode?.text ?? ""
        if (!required) continue
        const line = modNode!.startPosition.row + 1
        const shared = {
          isModuleDirective: true,
          isJavaModuleDirective: true,
          moduleName,
          isModuleRequires: true,
        }
        // JLS 7.7.1: a `requires` clause is a compile-time module dependency, and
        // `imports` is this family's label for a dependency (see the import site).
        relationships.push({
          source: moduleName,
          target: required,
          type: ASTEngine.RelationshipType.Imports,
          // `requires static` is mandatory at compile time but optional at
          // run time (JLS 7.7.1). The 0.9 tier denotes that weaker runtime
          // dependency claim; the declaration itself is a structural fact.
          // Keep the reason machine-readable (honesty contract §4).
          confidence: isStatic ? 0.9 : 1.0,
          line_number: line,
          metadata: {
            relationshipType: "module_requires",
            ...shared,
            isStatic,
            isTransitive: transitive,
            fileLevel: true,
            ...(isStatic
              ? { inferred: true, reasonCode: "optional-module-dependency" }
              : { reasonCode: "module_directive" }),
          },
        })
        relationships.push({
          source: moduleName,
          target: required,
          type: ASTEngine.RelationshipType.References,
          confidence: 1.0,
          line_number: line,
          metadata: {
            relationshipType: "module_requires_mention",
            ...shared,
            reasonCode: "module_directive",
          },
        })
        // The ImportInfo channel: `brain_import` reads it, and a module
        // dependency is a dependency on the module system's own terms. The
        // `transitive`/`isStatic` flags stay in metadata rather than becoming
        // importType strings, so the wire value keeps meaning "which module".
        imports.push({
          module: required,
          items: [],
          isDefault: false,
          range: this.nodeToRange(modNode!),
          metadata: {
            isModuleRequires: true,
            ...(transitive ? { transitive: true } : {}),
            ...(isStatic ? { isStatic: true } : {}),
          },
          importType: transitive ? "java-module-requires-transitive" : "java-module-requires",
        })
        continue
      }
      // Every remaining directive shape: one `references` row per named target,
      // read from the GRAMMAR'S OWN FIELD (`package`, `modules`, `type`,
      // `provided`, `provider`) — never from node text, so a directive with a
      // qualified name, a `to a, b` list or a `with a, b` list cannot be
      // mis-split.
      const shape = JAVA_MODULE_DIRECTIVE_FIELDS[n.type]
      if (!shape) continue
      for (let k = 0; k < shape.length; k++) {
        const { field, role, unfieldedAfter } = shape[k]
        // The exported PACKAGE is handled by the `exports` arm above, which
        // labels its mention `module_exports_mention`. Letting the role table
        // emit it as well published a second `references` row for the same
        // package under the pre-fold label `module_exports_package` — two
        // mentions of one name, one of them in the retired vocabulary (found by
        // java/module-exports-jpms' forbid of that label). The `to`-list role
        // below is untouched: those targets are MODULES that may read P, a
        // different fact from the package being exported.
        if (role === "module_exports_package") continue
        const targets: (Node | null)[] = n.childrenForFieldName?.(field) ?? []
        if (unfieldedAfter) {
          // The grammar leaves the first target of `to`/`with` unfielded, so the
          // field alone is not the whole list. Every named NAME node that is not
          // the anchor is a target; the `,` and `with` / `to` keywords are
          // anonymous children and never appear in `namedChildren`, so nothing
          // else can.
          const anchor = n.childForFieldName(unfieldedAfter)
          for (let j = 0; j < n.namedChildCount; j++) {
            const c = n.namedChild(j)
            if (isJavaNameNode(c) && c.startIndex !== anchor?.startIndex && c.endIndex !== anchor?.endIndex) {
              targets.push(c)
            }
          }
        }
        for (let j = 0; j < targets.length; j++) {
          const t = targets[j]
          if (t) this.pushModuleDirective(relationships, moduleName, t, role)
        }
      }
    }
  }

  /** The `to M1, M2` target list of a qualified export, or null when unqualified. */
  private readJavaQualifiedExportTargets(directive: Node): string[] | null {
    const out: string[] = []
    // The `to` token is ANONYMOUS in this grammar — there is no
    // `to_module_directive` node, which the whole-corpus probe confirms (0
    // occurrences, and the node type is absent from the grammar's output). So the
    // clause boundary is read from the children that follow the package: every
    // name-shaped node after the first is a target module, and the `,`
    // separators are anonymous.
    let seenPackage = false
    for (let i = 0; i < directive.namedChildCount; i++) {
      const c = directive.namedChild(i)
      if (!c) continue
      const isName = c.type === "scoped_identifier" || c.type === "identifier"
      if (!isName) continue
      if (!seenPackage) { seenPackage = true; continue }
      out.push(c.text)
    }
    return out.length > 0 ? out : null
  }

  /**
   * JLS 4.4 — publish each DECLARED type variable as a `SymbolKind.Type` symbol.
   *
   * WHY. The analyzer already read every one of them: `getJavaGenericParameters`
   * above put `["K","V"]` on the class symbol's `genericParameters`, and the
   * declared-type walk emitted a `references` edge to each string it met in a
   * field type, parameter type, return type, cast or `throws` clause. So the
   * GRAPH already asserted that `Box` references `K` — and no symbol named `K`
   * existed anywhere, so the assertion had nothing to bind to. The rule-R7 /
   * endpoint question ("do both ends resolve to a real symbol?") could not be
   * answered for those edges at any rate above zero, and the honest cause was
   * not cross-file reach: the declaration was in the SAME FILE and was simply
   * never published.
   *
   * MEASURED, not assumed (instrument
   * `validation/m14/measurements/java/java-construct-probe.mts`, whole corpus,
   * 3,275 `.java` files, all parsed, 0 failed): 9,780 `type_parameter` nodes
   * over 1,543 files (47.1% of the corpus), 55 distinct declared variable
   * names. On the 250-file store slice this produced 1,588 `references` rows
   * naming a declaration that existed nowhere in the index (`V` 815, `K` 773).
   *
   * WHY `Type` AND NOT SOMETHING ELSE. `SymbolKind.Type = "type"` is declared
   * at `src/ast/types.ts:18`, `CONTAINER_TYPES_LOOKUP` in parallel-indexer
   * already treats `type` as a container kind, and this analyzer's own
   * evidence classifier at `resolveEnclosingTypeScope` already tests for it.
   *
   * THE CONTAINMENT EDGE IS NOT INVENTED HERE. The symbol carries `ownerName`,
   * so the existing post-pass (`for (const s of symbols) { const _owner =
   * s.ownerName || s.scope; … }`) emits `owner -> variable` at confidence 1.0
   * with the variable's own declaration line — one code path for every member,
   * not a second spelling of containment.
   *
   * WHY THE NAME STAYS BARE. A `references -> V` edge names `V`. Publishing
   * the symbol as `Box.V` would leave every one of those edges unresolved
   * again, which is the defect being fixed. The cost is honest and recorded:
   * a class type variable and a method type variable that share a spelling in
   * one file (`class A<T> { <T> T m(T t) {} }`) are two symbols with one name,
   * and the store's name resolution picks one. That is a genuine ambiguity, not
   * a fabrication — both declarations are real, and JLS 6.3 scopes both to the
   * body that names them.
   *
   * The `contains` post-pass skips nothing here: `ownerName` is set, so these
   * do NOT reach the `exports[]` channel (a type variable is not an importable
   * top-level unit — `requires Box.V` is not a thing any module can write).
   */
  private emitJavaTypeParameterSymbols(
    declNode: Node,
    ownerName: string,
    ownerKind: ASTEngine.SymbolKind,
    declaredOn: string,
    symbols: ASTEngine.UniversalSymbol[],
  ): void {
    const typeParamsNode = this.findChildByType(declNode, "type_parameters");
    if (!typeParamsNode) return;
    for (let i = 0; i < typeParamsNode.namedChildCount; i++) {
      const tp = typeParamsNode.namedChild(i);
      if (!tp || tp.type !== "type_parameter") continue;
      // Probe-verified against the pinned wasm (java-node-shape-probe.mts):
      // a `type_parameter` has NO `name` field. Its FIRST named child is always
      // the `type_identifier` holding the variable, and a bound, when written,
      // follows in a `type_bound` sibling (`<V extends Comparable<? super V>>`).
      const nameNode = tp.childForFieldName("name") || this.findChildByType(tp, "type_identifier");
      if (!nameNode) continue;
      const tpName = nameNode.text;
      if (!tpName) continue;
      const bound = this.findChildByType(tp, "type_bound");
      symbols.push({
        name: tpName,
        kind: ASTEngine.SymbolKind.Type,
        // The VARIABLE's own line, so the symbol and the `contains` edge that
        // names it cannot disagree (M59 #825's rule, applied to the position).
        range: this.nodeToRange(nameNode),
        ownerName,
        ownerKind,
        metadata: {
          nodeType: "type_parameter",
          isTypeParameter: true,
          declaredOn,
          declarationOrder: i,
          ...(bound ? { bound: bound.text } : {}),
        },
      });
    }
  }

  /**
   * Exact short-name annotation test on a symbol's decorators. Decorator text
   * is raw source ("@Service", "@org.x.Service", "@Service(...)") — normalize
   * to the short name before comparing so fully-qualified and parameterized
   * annotations match exactly like bare ones.
   */
  private hasJavaAnnotation(symbol: ASTEngine.UniversalSymbol, annotationName: string): boolean {
    if (!symbol.decorators) return false
    for (let i = 0; i < symbol.decorators.length; i++) {
      let t = symbol.decorators[i]
      if (t.startsWith("@")) t = t.slice(1)
      const paren = t.indexOf("(")
      if (paren !== -1) t = t.slice(0, paren)
      const dot = t.lastIndexOf(".")
      if (dot !== -1) t = t.slice(dot + 1)
      if (t === annotationName) return true
    }
    return false
  }

  private getJavaFrameworkPatterns(frameworks: string[], symbols: ASTEngine.UniversalSymbol[]): any[] {
     const patterns: any[] = []
     if (inArray(frameworks, "spring")) {
         const springPatterns: string[] = []
         let hasService = false, hasRepo = false, hasController = false
         for (let i = 0; i < symbols.length; i++) {
            const role = symbols[i].metadata?.springBeanRole
            if (role === "Service") hasService = true
            if (role === "Repository") hasRepo = true
            if (role === "Controller" || role === "RestController") hasController = true
         }
         if (hasService) springPatterns.push("service_layer")
         if (hasRepo) springPatterns.push("repository_pattern")
         if (hasController) { springPatterns.push("mvc_pattern"); springPatterns.push("api_endpoints"); }
         if (springPatterns.length > 0) patterns.push({ framework: "Spring Framework", patterns: springPatterns })
     }
     // M37.21 C25: the other DETECTED frameworks never surfaced —
     // getJavaFrameworkPatterns only read the bare `spring` key, so
     // spring_mvc/spring_data/jpa/hibernate imports produced framework flags
     // with zero pattern payload. Vocabulary matches the spring block
     // (mvc_pattern/api_endpoints) plus orm_mapping for persistence layers.
     if (inArray(frameworks, "spring_mvc")) {
       patterns.push({ framework: "Spring MVC", patterns: ["mvc_pattern", "api_endpoints"] })
     }
     if (inArray(frameworks, "spring_data")) {
       patterns.push({ framework: "Spring Data", patterns: ["repository_pattern", "orm_mapping"] })
     } else if (inArray(frameworks, "jpa")) {
       patterns.push({ framework: "JPA", patterns: ["orm_mapping"] })
     } else if (inArray(frameworks, "hibernate")) {
       patterns.push({ framework: "Hibernate", patterns: ["orm_mapping"] })
     }
     return patterns
  }
}
