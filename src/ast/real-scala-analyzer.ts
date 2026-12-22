// Scala Intelligence Engine — Author: Muhammad Ishaq Khan
// What this file is: the pure-AST analyzer for Scala (.scala/.sc, routed by
// src/ast/language-detection.ts); it produces the symbols and relationships the graph engine stores.
// Relationship types covered: extends, implements, overrides, calls, uses, contains, imports, exports,
// references, instantiates — per-type rulings and emission sites in
// script/m14/spec/scala-completeness.json; lane docs docs/analyzers/history/scala-lane-notes.md and
// docs/analyzers/scala.md.
// Where its scripts and validations live: script/m14/spec/scala-completeness.json · fixtures
// validation/m14/fixtures/scala/** (`bun run script/m14/run-fixtures.ts --lang scala`).
// WHEN THIS FILE CHANGES, EDIT THESE TOO (the co-edit list): docs/analyzers/scala.md and
// docs/analyzers/history/scala-lane-notes.md, the spec JSON's emission sites, and the fixtures/expectations pinning an
// edge whose type or target moved; inherited-member resolution here also reads
// src/ast/override-context.ts, so a change to that helper changes this lane too.
// Grammar: tree-sitter-scala (wasm/tree-sitter-scala.wasm).

import type { Node } from "web-tree-sitter"
import { ASTEngine } from "./engine"
import { findDeclaringParent, localEdgeLabel, localEdgeName } from "./override-context"

/**
 * SCD1: is this infix operator an ASSIGNMENT?
 *
 * The gate started as a hand-list, and two claims made about it were false on
 * real code, in opposite directions.
 *
 * FALSE, in the direction of missing writes: `++=`, `&&=`, `||=` were removed
 * from the list with the note "NOT Scala operators (no legal parse produces
 * them) — dead entries". A grammar has no table of legal Scala operators; it
 * lexes an `operator_identifier`, so a user-defined one is indistinguishable
 * from a built-in at parse time. dotty DEFINES `def ++=` (MutableSet.scala:31,
 * SepCheck.scala:152, Implicits.scala:2183) and uses it 105 times in 400 files.
 * Measured over 400 scala3 files (script/m14/tmp/scala-assign-op-census.ts),
 * the infix operators ending in `=` that the hand-list did not know:
 *
 *     105 ++=    20 ::=    16 :=     6 &~=     5 ||=     3 +++=
 *       2 &&=     1 :+=     1 ~~=
 *
 * and the ones that end in `=` but are NOT assignments: 4 `===` and 2
 * `frozen_=:=`, both comparisons.
 *
 * FALSE, in the direction of phantom writes (that one was the ORACLE's, fixed
 * there): `++` and `--` were in the list, and Scala has neither `++=`-style
 * `++` nor `--` as an assignment — `a ++ b` concatenates and `a -- b`
 * subtracts, and both are reads.
 *
 * So the rule is the LANGUAGE rule, stated once: an infix operator is an
 * assignment when it ends with `=` and is not a comparison and not an arrow.
 * Comparisons are the ones ending in `==`, `<=` or `>=`, or carrying `=:=` /
 * `<:<`; the arrows are `=>`, `<-`, `<:`, `>:` and `=:`. Both halves are needed:
 * `==`, `<=`, `>=`, `=>` all end in `=`, and `===` ends in `==`.
 */
const COMPOUND_ASSIGN_OPS = new Set(["+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=", "<<=", ">>=", ">>>="])
function scalaOperatorIsAssignment(op: string): boolean {
  if (!op || !op.endsWith("=")) return false
  // The built-in compound assignments, enumerated so the set is visible rather
  // than implied; the checks below are what make the rule CORRECT for the rest.
  if (COMPOUND_ASSIGN_OPS.has(op)) return true
  if (op.endsWith("==") || op.endsWith("<=") || op.endsWith(">=")) return false
  if (op.includes("=:=") || op.includes("<:<")) return false
  if (op === "=>" || op === "<-" || op === "<:" || op === ">:" || op === "=:") return false
  return true
}

/**
 * S1.17 (M49 #715): does this parameter-type signature carry a GENERIC TYPE
 * VARIABLE (T, A, F — Scala's single-capital type-parameter convention,
 * possibly compound like `H :: T` or bracketed like `List[A]`)? Char-scan
 * (R2: no regex literals in analyzers — the register may only shrink). The
 * old hasTypeVar regex required a preceding `(,:` boundary, so bracketed
 * args (`List[A]` → "(List[A])") never registered as type variables and the
 * generic-substitution override fallback never fired for them.
 */
/**
 * M60 (#924, scala half): quoting syntax is not part of an identifier's NAME.
 * `@Test def `object` =` declares the identifier `object`, and the corpus's
 * own references spell it WITHOUT the backticks — a published name that keeps the
 * syntax is a name no reference can spell. Same remedy as the swift half
 * (real-swift-analyzer.ts stripNameQuoting), with kotlin's semantics: the strings
 * this file publishes are also ids and qualified names ("A.`object`"), so every
 * COMPLETE backtick run is quoting, wherever it sits in the string; an unmatched
 * backtick is not a run and is kept verbatim. Measured before the fix on the
 * census's own samples: 104 occurrences / 52 distinct names, and 52 of those
 * names were invisible to the register's whitespace-keyed routing
 * (script/m14/tmp/c924-name-surface-probe.ts).
 */
function stripScalaQuoting(text: string): string {
  if (!text.includes("`")) return text
  let out = ""
  let i = 0
  while (i < text.length) {
    if (text.charCodeAt(i) === 96) {
      const close = text.indexOf("`", i + 1)
      if (close === -1) {
        out += text.slice(i)
        break
      }
      out += text.slice(i + 1, close)
      i = close + 1
    } else {
      out += text[i]
      i++
    }
  }
  return out
}

function sigHasTypeVar(sig: string): boolean {
  const n = sig.length
  let i = 0
  while (i < n) {
    const c = sig[i]
    if (c === "(" || c === "," || c === ":" || c === "|" || c === "[" || c === "<" || c === "&" || i === 0) {
      // scan forward past separators to the identifier start
      let j = i
      while (j < n && (sig[j] === "(" || sig[j] === "[" || sig[j] === " " || sig[j] === ":" || sig[j] === ",")) j++
      if (j < n && sig[j] >= "A" && sig[j] <= "Z") {
        let end = j + 1
        while (end < n && ((sig[end] >= "A" && sig[end] <= "Z") || (sig[end] >= "a" && sig[end] <= "z") || (sig[end] >= "0" && sig[end] <= "9") || sig[end] === "_")) end++
        // a SINGLE capital letter alone is a type variable (T, F, A);
        // multi-capital words like Int/List are concrete types. Two-token
        // compounds (H :: T) are caught when the outer loop reaches `::`.
        if (end === j + 1) return true
        i = end
        continue
      }
      i = j > i ? j : i + 1
      continue
    }
    i++
  }
  return false
}

/**
 * A symbol cannot override ITSELF. Measured at 200-file depth on scala3:
 * `Position.checkInput -> Position.checkInput` (line 106) — `private[scala]
 * object Position extends Position`, so the declaring ancestor resolves back to
 * the owning name. The oracle refuses the same edge by its own rule ("self-
 * collision guard": `parentName === occName` seeds no override chain), so the
 * analyzer and the truth machinery agree that it is unrepresentable rather than
 * merely unverified. Guarded by class identity rather than by the emitted
 * source/target text, because two distinct classes may share a leaf name and
 * THAT override is legitimate.
 */
function isSelfOverride(declaring: string | undefined | null, ownerName: string | undefined | null): boolean {
  return !!declaring && !!ownerName && declaring === ownerName
}

/**
 * THE JVM PLATFORM NAMESPACES — the closed, declared list a `languageNamespace` claim certifies.
 *
 * ## The gap this closes, measured
 *
 * `bun run script/m14/incoming-gate.ts scala scala 400` reads **6,733 unresolved of 21,792 edges**,
 * and the bucket the lane can honestly answer is the target that names a **JVM platform type the
 * corpus cannot contain**: `java.util.concurrent.TimeUnit`, `java.lang.management.ManagementFactory`,
 * `java.util.concurrent.atomic.AtomicInteger`, `javax.management.ObjectName`. Those are real
 * dependencies, they are not project declarations, and before this claim they were
 * indistinguishable from a broken edge.
 *
 * The lane had no external marker of ANY kind: `real-scala-analyzer.ts` published zero
 * `EXTERNAL_KEYS` spellings, so a JDK type and a typo read the same in every column. Six sibling
 * lanes already carry this exact claim kind (`real-zig-analyzer.ts:1377` `["std"]`,
 * `real-powershell-analyzer.ts:3087` `["System"]`, `real-protobuf-analyzer.ts:743`,
 * `real-python-analyzer.ts:4882`, `real-graphql-analyzer.ts:508`, `real-hcl-analyzer.ts`), which is
 * why the mechanism is copied rather than invented.
 *
 * ## The list is a MEASUREMENT, not a taste
 *
 * Whole scala corpus (19,168 files, 3 repos), 2026-10-16:
 *
 *   * files declaring a package under `java|javax|jdk|sun`: **1** —
 *     `scala3/tests/pos/t8367.scala:1` writes `package java.lang` (the file's own comment calls the
 *     package definition "pretty sneaky"), and it declares `class Throwable`. `certifyJvmPlatformTargets`
 *     refuses EVERY claim in a file whose own module is under a platform root, which is exactly that
 *     file, and the per-target `declaredHere` guard is the second line of the same defence.
 *   * `jdk` is DELIBERATELY ABSENT: `scala3/library/src/scala/jdk/package.scala:49` declares
 *     `package object jdk`, so `jdk.X` is a spelling a scala file can mean a PROJECT declaration by —
 *     the protobuf-`google`/hcl-29 false-external shape. It costs nothing: 0 dotted `jdk.*` targets
 *     exist in the measured population.
 *   * bare declarations NAMED `java` DO exist (`tests/pos/i5033b.scala:1` declares `class java`,
 *     `Evaluator.scala:16` declares `val java`), which is why a claim requires a DOT in the target —
 *     14 of the 117 candidate edges in the measured population are a BARE `java` read and every one
 *     of them is refused by that rule.
 *
 * ## Why it cannot make anything worse, structurally
 *
 * `classifyEdge` reads a namespace claim as the SOLE AUTHORITY for its edge and returns before the
 * declaration count (`script/m14/incoming-rule.ts:1073-1090`), so a claim on an edge whose target IS
 * a project declaration would relabel a RESOLUTION as `externalVerified` — a hiding risk, not a
 * laundering one. It is measured at zero on this population: of the 117 edges whose target leads with
 * a platform root, **0 are `resolved` or `ambiguous`** (census §H). The claim is refutable by
 * construction too — a target whose leading segments match no listed root reads `externalRefuted`,
 * which is what the 10 REFUTED import claims already in this lane's TABLE 1 look like.
 */
const SCALA_JVM_PLATFORM_ROOTS: ReadonlySet<string> = new Set(["java", "javax", "sun"])

/**
 * SDJ-19 (2026-11-29): THE BARE PLATFORM TYPE NAMES, A CLOSED LIST, CERTIFIED `strict-absent`.
 *
 * ## Why this is a separate list from SCALA_JVM_PLATFORM_ROOTS
 *
 * The roots list above is DOTTED-ONLY by construction and must stay so: `java`, `javax` and `sun` are
 * NAMESPACES, and a bare `java` is refused because a scala file can declare `class java`. These are the
 * opposite shape — BARE names of the language's own primitive and core types, which a corpus writes
 * without any qualifier because they are in `scala.*` and always in scope.
 *
 * ## The defect, measured
 *
 * On cats-effect, whole project (462 files), from the gate's own `references` dump
 * (`validation/m14/measurements/scala-calls-census-cats-effect-2026-11-29.txt` and its references twin):
 * **2,865 non-resolved `references` rows name one of these 16 spellings, and the project declares
 * NONE of them** — the census is exact and per-name:
 *
 *     Unit 894 · Int 670 · Long 318 · Throwable 281 · Boolean 269 · String 242 · Any 59
 *     Nothing 35 · Byte 34 · AnyRef 28 · Double 13 · Short 10 · Float 8 · Char 4        = 2,865
 *
 * A bare `Int` in a project that declares no `Int` can only be `scala.Int`. The row is not ambiguous
 * and it is not a defect — it is a MISSING CLAIM, and the claim is provable.
 *
 * ## Why bare names are safe HERE and were refused for the `scala` root
 *
 * The `scala` ROOT was refused (§ SDJ-16) because scala3 declares inside `package scala.*` — 1,015
 * files — so certifying `scala.collection.immutable.List` external would HIDE a resolution. That
 * argument does not transfer, for two independent reasons:
 *
 *   1. **`strict-absent`.** These rows are emitted with `languageNamespacePolicy: "strict-absent"`, and
 *      the arbiter honors a namespace claim ONLY where the run declares nothing for the target
 *      (`script/m14/incoming-rule.ts:2145`: `strictAbsent === true && decls > 0` falls through to the
 *      name model). So a project that declares its own `String`/`Int` keeps its own resolution — the
 *      claim CANNOT displace a resolution, structurally, not by measurement alone.
 *   2. **The list is CLOSED and the names are individually audited.** Not a pattern, not a prefix rule,
 *      not "anything with a capital letter". Each spelling above is named with its measured count, so a
 *      reader can check any single one.
 *
 * ## The falsifier, pre-registered
 *
 * **Any `extFAIL` on the rows this reaches REFUTES the emission rule.** `extFAIL` must also stay 0.
 * A claim that turns out refuted is a false statement the gate must catch, not a recall improvement.
 *
 * ## MEASURED AFTER THE CHANGE (cats-effect, 462 files) — the falsifier did NOT fire
 *
 *     references   edges 17,772 (INVARIANT)      resolved 7,365 (INVARIANT)
 *                  extOK 0 -> 3,023               extFAIL 0
 *                  unresolved 7,979 -> 4,956      (-3,023)
 *
 * **Both invariants held** — edges and resolved did not move by one row — and `extFAIL` stayed at 0, so
 * the claim reaches its rows without refuting any. The 3,023 is the number all 16 spellings together
 * certify on this population; the 2,865-row census above is the `references`-only count on the same
 * repo, and the larger figure includes rows of other types naming the same 16 spellings.
 */
const SCALA_PLATFORM_BARE_TYPES: readonly string[] = [
  "Unit", "Int", "Long", "Throwable", "Boolean", "String", "Any", "Nothing",
  "Byte", "AnyRef", "Double", "Short", "Float", "Char", "AnyVal", "Null",
]

/**
 * SDJ-16 (2026-11-29): `scala` IS **NOT** A PLATFORM ROOT FOR THIS LANE, AND IT WAS PRICED AND
 * REFUSED BY MEASUREMENT — recorded here because it is the obvious next entry and the next reader
 * will propose it.
 *
 * THE CASE FOR IT LOOKS STRONG. On the cats-effect population, 358 `references` rows that lead with
 * `scala.` are non-resolved and **0 of the 768 dotted rows under that root read `resolved` or
 * `ambiguous`** (`validation/m14/measurements/scala-references-census-cats-effect-2026-11-29.txt`;
 * `java` 370/0, `javax` 7/0, `sun` 0/0 — the same invariant the claim was built on). On THAT corpus
 * the extension looks free.
 *
 * THE FALSIFIER IS THE OTHER CORPUS, AND IT IS DECISIVE. `scala3` is the Scala compiler AND its
 * standard library, so the library IS the namespace: **1,015 of its tracked `.scala`/`.sc`/`.sbt`
 * files open with `package scala.*`**. Under the claim, `library/src/scala/collection/immutable/List.scala`
 * declares `List`, and a compiler file's `scala.collection.immutable.List` is a target that names a
 * REAL PROJECT DECLARATION. Guard 4 would refuse certification inside the 1,015 library files, but
 * it cannot refuse it in the 17,000 non-library files that NAME those types — and there the claim
 * would relabel a resolution as `externalVerified`.
 *
 * MEASURED, not asserted, two ways (`git ls-files` over the scala3 checkout, the same tracked-set rule
 * the lane's population uses):
 *
 *   * **1,015 tracked `.scala` files declare `package scala.*`** — and all 1,015 are `.scala`, so this
 *     is not a spelling-set artefact.
 *   * **331 files OUTSIDE `library/` name a `scala.collection.<lower>.Type`** (3,459 name any
 *     `scala.<pkg>.<Type>`). Guard 4 CANNOT help with these and this is the point: `ownModuleHead` is
 *     read from the EDGE'S OWN FILE, so a compiler file rooted at `package dotty.tools` passes guard 4
 *     cleanly and then certifies `scala.collection.immutable.List` as external — a name the project
 *     itself declares at `library/src/scala/collection/immutable/List.scala`.
 *   * Spot-measured over a 2,000-file slice of `compiler/`: `scala.collection.immutable.VectorBuilder`
 *     40, `...Seq` 11, `...Nil` 6, `...List` 4, `...BitSet` 4, `...TreeMap` 2, `...SetNode` 2,
 *     `...IntMap` 2 — ordinary, not exotic usage.
 *
 * ⇒ THE RULE THIS RECORDS, and it generalises past scala: **a namespace claim's roots must be
 * namespaces the ADMITTED CORPUS cannot declare.** `java`/`javax`/`sun` pass on scala3 (1 file writes
 * `package java.lang`, which guard 4 already refuses). `scala` fails by 1,015 declaring files and 331
 * naming files the guard cannot reach. The cost of leaving it out is 358 honest unresolved rows on one
 * corpus; the cost of putting it in is a class of hidden resolutions on the largest corpus in the lane.
 * It is therefore NAMED HERE AND REFUSED, so a future reader sees it was considered and priced rather
 * than wondering why it is missing. (The Lead's initial ruling was YES and was withdrawn on this
 * evidence; the falsifier the first ruling set — "0 resolved-or-ambiguous on the 358" — HOLDS on
 * cats-effect and was the reason it looked safe. It was necessary and not sufficient: the invariant
 * was checked on the corpus where the root does NOT live.)

/**
 * THE CLAIM SPELLINGS THE ARBITER READS, all of them (`script/m14/incoming-rule.ts:164-339`).
 *
 * One claim per edge: an edge already carrying one keeps ITS mechanism, so a reader can always see
 * which mechanism spoke (property 3 of the namespace design). `isExternalBase`/`isStdlib`/… are
 * absent from this lane's emission sites today, and they are listed anyway because the guard's job is
 * the CONTRACT — a future site that adds one must not have a second claim stacked on top of it.
 */
const SCALA_CLAIM_KEYS_ON_EDGE: readonly string[] = [
  "localBinding",
  "remoteRef",
  "importProjectFile",
  "languageNamespace",
  "sourcePathClaim",
  "importOutsideProject",
  "baseBeyondRunScope",
  "isExternal",
  "isExternalTarget",
  "isStdlib",
  "stdlibModule",
  "isExternalBase",
  "external",
  "externalRef",
]

/**
 * SCALA RESERVED WORDS — the words a declaration may NOT be named (SLS 1.1,
 * plus the Scala 3 additions), each measured to produce an ERROR node in every
 * identifier position by the pinned grammar
 * (script/m14/tmp/scala-probe-keyword.ts).
 *
 * The Scala 3 SOFT keywords are deliberately ABSENT. `end`, `using`, `inline`,
 * `opaque`, `transparent`, `extension`, `derives`, `then`, `open` and `infix`
 * all parse cleanly as ordinary identifiers — the corpus relies on it
 * (`Reporting.scala:909` declares `case class Suppression(..., start: Int,
 * end: Int, ...)` and `DocComments.scala:417` declares `val end = ...`) — so
 * treating them as reserved would reject 265 legal published names.
 *
 * ESCAPED IDENTIFIERS ARE NOT IN SET. `` def `return`: Int `` declares a member
 * whose name IS `return`, and the source spells it that way; M60 #924 decided
 * the PUBLISHED name drops the backticks (quoting is syntax, not name), which
 * makes a published `return` that a reference can spell. Rejecting it here
 * would break real declarations. The census that forced this distinction is
 * script/m14/tmp/scala-keyword-name-census.ts (class A: escaped-identifier,
 * 80 endpoints on the full corpus — all correct).
 */
const SCALA_RESERVED = new Set([
  "abstract", "case", "catch", "class", "def", "do", "else", "extends", "false",
  "final", "finally", "for", "if", "implicit", "import", "lazy", "macro",
  "match", "new", "null", "object", "override", "package", "private", "protected",
  "return", "sealed", "super", "this", "throw", "trait", "true", "try",
  "type", "val", "var", "while", "with", "yield",
  // Scala 3 reserved additions
  "given", "enum", "export",
])

/**
 * Is this parsed name a Scala KEYWORD used where a NAME belongs?
 *
 * `def this(...)` is an auxiliary CONSTRUCTOR: `this` is the keyword that
 * introduces it and no file declares a member called `this`. The analyzer reads
 * the node's `name:` field — which the grammar fills with the keyword — and
 * publishes a method symbol for it, so every relationship sourced at that
 * invented symbol and every `contains` edge naming it points at a member that
 * does not exist. That is rule R7's exact shape ("a literal in a name-bearing
 * field becomes a symbol, or an edge endpoint, that does not exist in the
 * source") reached through the PARSER rather than through a typed fallback,
 * which is why script/m60/sentinel-census.ts cannot see it: there is no string
 * literal in this file to register.
 *
 * Measured on the full 9,353-file corpus (scala-keyword-name-census.ts):
 * 209 files, 1,336 published endpoints. CompilerCommand.scala:17-18 alone:
 *
 *     contains    CompilerCommand -> this
 *     calls       this -> this
 *     instantiates this -> Settings
 *     references  this -> List / String / Unit / Settings
 *
 * The fix is NOT to rename the symbol. An auxiliary constructor has no name,
 * and a name is what every published surface needs. It is to publish the
 * auxiliary constructor the way the language models it — as a CONSTRUCTOR of
 * the class, which already has a symbol — and attribute its body to the owner,
 * so `this(arguments, new Settings(error))` is an `instantiates Settings` on
 * `CompilerCommand` and a `calls this` is not published at all (`this(...)` in
 * an auxiliary constructor is constructor DELEGATION, not a call to a member
 * named `this`; the primary constructor already carries the `instantiates`).
 *
 * A keyword interpolated as a LITERAL is the same defect from the other side:
 * `s"$null"` interpolates the constant `null`, which no declaration names, and
 * `collectExpressionUses` reads the interpolation's identifier without asking
 * whether it is a reference. Measured: 7 endpoints, all in test/files/neg/
 * t5856.scala. `null`/`true`/`false` are excluded from the edge; the other
 * reserved words cannot appear in an expression at all, so the guard is stated
 * over the whole set and costs nothing.
 */
function isKeywordUsedAsName(name: string): boolean {
  return SCALA_RESERVED.has(name)
}

export class RealScalaAnalyzer implements ASTEngine.LanguageAnalyzer {
  // S1.21: stable per-file counter for anonymous given names (see handleGiven).
  // Reset at the top of every analyze() so each file counts from 1.
  private givenCounter = 0
  // M60: per-file anonymous-CLASS name disambiguation, same contract as
  // givenCounter above. `anonymous_<SuperName>` is only unique within its supertype,
  // and a file routinely declares several anonymous classes of the SAME supertype.
  // Measured on the full scala3 corpus: 3,330 anonymous symbols across 1,503 files,
  // of which **402 files declare a DUPLICATE name** (517 collisions).
  //
  // The cost was not cosmetic. `CheckCaptures.scala` declares FOUR distinct
  // `anonymous_TypeTraverser` classes (lines 161, 363, 384, 2308), and all their
  // members were published under ONE owner: 8 contains rows drawn from 4 different
  // classes, 7 of them attributed to the wrong one, with `traverse` appearing four
  // times under the same owner and collapsing to a single row after the harness's
  // (label, target) dedupe. One node where the source has four.
  //
  // The FIRST occurrence keeps the bare name, so every existing pin on
  // `anonymous_Runnable -> run` still holds; later ones take `#2`, `#3`, ... in
  // source order, which is rename-stable under upstream line insertions the same way
  // given_N is.
  private anonNameUse = new Map<string, number>()

  public analyze(
    rootNode: Node,
    content: string,
    filePath: string,
    context?: ASTEngine.AnalyzeContext,
  ): Omit<ASTEngine.ParseResult, "language" | "metadata"> & { metadata?: Partial<ASTEngine.FileMetadata> } {
    const symbols: ASTEngine.UniversalSymbol[] = []
    const imports: ASTEngine.ImportInfo[] = []
    const relationships: ASTEngine.UniversalRelationship[] = []
    const exports: ASTEngine.ExportInfo[] = []
    // S1.21: stable per-file counter for anonymous given names (see handleGiven).
    this.givenCounter = 0
    this.anonNameUse = new Map<string, number>()

    const patternsObj: Record<string, boolean> = {}
    const frameworksObj: Record<string, boolean> = {}
    let hasTypes = false
    // real cyclomatic complexity, java-convention (0-based branch count)
    let cyclomaticComplexity = 0

    const metadata: Partial<ASTEngine.FileMetadata> = {
      linesOfCode: 0,
      complexity: 0,
      architecturalScore: 85,
      codeQuality: "excellent",
      hasTypeInference: false,
      hasFrameworkIntelligence: true,
      analysisVersion: "scala-2.0",
      detectedFrameworks: [],
      patterns: [],
    }

    // S1.8 (M49 scala wave #715): the early return must carry the FULL empty
    // shape — downstream consumers destructure relationships/exports/metadata
    // unconditionally; the old { symbols, imports, errors } triage crashed
    // them on null-root files instead of honestly reporting an empty file.
    if (!rootNode) {
      return {
        symbols,
        imports,
        relationships,
        exports,
        metadata,
        errors: [],
      }
    }

    if (rootNode.hasError) {
      let reportedNodes = 0
      const errStack: Node[] = [rootNode]
      while (errStack.length > 0) {
        const n = errStack.pop()!
        if (n.type === "ERROR" || n.isMissing) {
          reportedNodes++
          if (!metadata.errors) metadata.errors = []
          metadata.errors.push({
            message: `Syntax ${n.type} detected. The Brain Engine is bypassing this broken node.`,
            range: {
              startLine: n.startPosition.row + 1, startColumn: n.startPosition.column + 1,
              endLine: n.endPosition.row + 1, endColumn: n.endPosition.column + 1,
              startIndex: n.startIndex, endIndex: n.endIndex,
            },
            severity: "warning",
          })
        }
        for (let i = n.namedChildCount - 1; i >= 0; i--) {
          const child = n.namedChild(i)
          if (child) errStack.push(child)
        }
      }
      // M60/SDJ-7: `hasError` WITHOUT a node to point at. The loop above reports
      // one diagnostic per ERROR / MISSING node, and the pinned grammar sometimes
      // flags damage without materialising either: 30 of the 513 damaged scala3
      // files in the corpus (18,446 files; 2.8% damaged overall) carry
      // `rootNode.hasError` with ZERO ERROR and ZERO MISSING nodes, so the file
      // was returned with an empty `errors` array and reported clean.
      //
      // Measured on all 513 damaged files (script/m14/tmp/scala-error-coverage.ts):
      // 483 published a diagnostic, 30 did not, and every one of the 30 has
      // ERROR nodes 0 / MISSING nodes 0 — so the gap is one shape, not a rate.
      //
      // The java ruling (JD36) is that a TYPED node with an embedded error is
      // silent on purpose, because tree-sitter recovery keeps the valid subtree and
      // a per-child file-level error would flood generated files. This is the
      // other case: the ROOT is damaged and there is nothing to bypass, so one
      // file-level diagnostic is the honest report. It cannot fire on a clean file
      // (`hasError` gates it) and cannot flood (at most one per file).
      if (reportedNodes === 0) {
        if (!metadata.errors) metadata.errors = []
        metadata.errors.push({
          message: "Syntax error detected. The parser flagged this file (rootNode.hasError) but recovered no ERROR or MISSING node to name, so no specific node is bypassed.",
          range: {
            startLine: 1, startColumn: 1,
            endLine: 1, endColumn: 1,
            startIndex: 0, endIndex: 0,
          },
          severity: "warning",
        })
      }
    }

    // Manually count loc
    let loc = 1
    for (let i = 0; i < content.length; i++) {
      if (content[i] === "\n") loc++
    }
    metadata.linesOfCode = loc

    // ─────────────────────────────────────────────────────────────────────
    // Type-index for O(1) owner lookups during the relationship post-pass.
    // Container kinds: class / trait(interface) / object(module) / enum /
    // given — exactly the symbol kinds that can own members.
    // ─────────────────────────────────────────────────────────────────────
    const typeIndex = new Map<string, ASTEngine.UniversalSymbol>()
    // ScalaD-G companion routing: same-name class/module entries coexist —
    // first-seen per KIND wins. Methods carry ownerKind (stamped at walk
    // time), so the override post-pass resolves the owner against the entry
    // matching its owner's KIND, never a first-wins global that a companion
    // module can shadow.
    const typeIndexByKind = new Map<string, ASTEngine.UniversalSymbol>()
    // M60/SDJ-12a: the same name+kind can be declared TWICE in one file, and the
    // index kept only the first. Owner resolution then answered with a class that
    // does not enclose the member at all. Measured on a 2,000-file scala3 draw:
    // tests/disabled/existential/neg/names-defaults-neg.scala declares
    // `class C(val s: String = "")` at line 85 AND `class C extends B` at line 113;
    // every member of the second was resolved against the first, whose superTypes
    // are empty, so no ancestor hop was possible and `C.foo -> B.foo` was
    // reported MISSING.
    //
    // The members are DISAMBIGUATED BY POSITION, not by a new published name: the
    // enclosing type is the one whose range contains the member's line. The
    // published identity is untouched, so no oracle has to move with this — it is
    // the same containment relation the storeable-span index uses to resolve a
    // relationship source.
    const typesByKindPos = new Map<string, ASTEngine.UniversalSymbol[]>()
    const kindKey = (name: string, kind: ASTEngine.SymbolKind) => `${kind}:${name}`
    const indexType = (s: ASTEngine.UniversalSymbol) => {
      if (!typeIndex.has(s.name)) typeIndex.set(s.name, s)
      const kk = kindKey(s.name, s.kind)
      if (!typeIndexByKind.has(kk)) typeIndexByKind.set(kk, s)
      let arr = typesByKindPos.get(kk)
      if (!arr) { arr = []; typesByKindPos.set(kk, arr) }
      arr.push(s)
    }
    // Owner resolution: exact kind match first, then the legacy first-wins
    // entry (pre-ownerKind symbols and unknown kinds keep old behavior).
    const resolveOwner = (s: ASTEngine.UniversalSymbol): ASTEngine.UniversalSymbol | undefined => {
      if (s.ownerKind) {
        const kk = kindKey(s.ownerName ?? "", s.ownerKind)
        const exact = typeIndexByKind.get(kk)
        if (exact) {
          // Only worth disambiguating when the name is genuinely declared more
          // than once; the single-declaration case keeps the O(1) lookup.
          const all = typesByKindPos.get(kk)
          if (!all || all.length < 2) return exact
          const line = s.range?.startLine ?? 0
          for (const cand of all) {
            const st = cand.range?.startLine ?? 0
            const en = cand.range?.endLine ?? st
            if (line >= st && line <= en) return cand
          }
          return exact
        }
      }
      return typeIndex.get(s.ownerName ?? "")
    }

    // ─────────────────────────────────────────────────────────────────────
    // Single-pass traversal. `parent` is the enclosing symbol (class/trait/
    // object/enum/given); ownership comes from it, so top-level declarations
    // (no parent) never produce self-contain edges. handleCall runs exactly
    // once per call_expression (the previous double-invocation produced
    // duplicate calls/instantiates edges).
    // ─────────────────────────────────────────────────────────────────────
    const stack: { node: Node; parent: ASTEngine.UniversalSymbol | null }[] = [{ node: rootNode, parent: null }]

    while (stack.length > 0) {
      const popped = stack.pop()
      if (!popped) continue

      const { node, parent } = popped
      let currentParent = parent

      if (node.type === "package_clause") {
        // package com.example.service — namespace marker only (no symbol,
        // matching the Java/Kotlin contract where packages are not symbols).
        // S1.9 (M49 #715): scope the name walk to the package_identifier
        // child ONLY. The old whole-subtree walk absorbed identifiers from
        // the `template_body` of `package foo { class Bar }`, producing
        // packageName "foo.Bar" — the class name is NOT part of the package.
        const pkgId = this.findChild(node, "package_identifier")
        const pkgChildren: string[] = []
        const walkPkg = (n: Node) => {
          if (n.type === "identifier") pkgChildren.push(n.text)
          for (let i = 0; i < n.namedChildCount; i++) {
            const ch = n.namedChild(i)
            if (ch) walkPkg(ch)
          }
        }
        if (pkgId) walkPkg(pkgId)
        if (pkgChildren.length > 0) {
          metadata.packageName = pkgChildren.join(".")
          patternsObj["Packages"] = true
        }
      } else if (node.type === "class_definition") {
        const cls = this.handleClass(node, symbols, relationships, exports, patternsObj, parent)
        if (cls) { currentParent = cls; indexType(cls) }
      } else if (node.type === "object_definition") {
        const obj = this.handleObject(node, symbols, relationships, exports, patternsObj, parent)
        if (obj) { currentParent = obj; indexType(obj) }
      } else if (node.type === "trait_definition") {
        const tr = this.handleTrait(node, symbols, relationships, exports, patternsObj, parent)
        if (tr) { currentParent = tr; indexType(tr) }
      } else if (node.type === "function_definition" || node.type === "function_declaration") {
        // function_declaration = abstract method (trait signatures, e.g.
        // `def save(item: T): T`). The old analyzer only handled
        // function_definition, silently dropping every abstract trait method.
        const fn = this.handleFunction(node, symbols, relationships, exports, patternsObj, parent)
        if (fn) currentParent = fn
      } else if (node.type === "val_definition" || node.type === "var_definition" || node.type === "val_declaration" || node.type === "var_declaration") {
        this.handleVariable(node, symbols, exports, parent)
      } else if (node.type === "type_definition") {
        this.handleTypeAlias(node, symbols, parent, exports)
      } else if (node.type === "import_declaration") {
        this.handleImport(node, imports)
      } else if (node.type === "enum_definition") {
        const en = this.handleEnum(node, symbols, relationships, exports, patternsObj, parent)
        if (en) { currentParent = en; indexType(en) }
      } else if (node.type === "given_definition") {
        const g = this.handleGiven(node, symbols, relationships, exports, patternsObj, parent)
        if (g) { currentParent = g; indexType(g) }
      } else if (node.type === "extension_definition") {
        // Scala 3 extension: `extension (s: String) { def shout(...) }`.
        // The extension wrapper itself is NOT a symbol — its inner
        // function_definitions are the extension methods and are emitted by
        // the generic function handler below (parent unchanged, so they stay
        // top-level functions unless the extension is nested in a type).
        patternsObj["Extension Methods (Scala 3)"] = true
      } else if (node.type === "export_declaration") {
        patternsObj["Exports (Scala 3)"] = true
        this.handleExportClause(node, relationships, currentParent)
      } else if (node.type === "match_expression") {
        patternsObj["Case Classes & Pattern Matching"] = true
      } else if (node.type === "for_expression") {
        patternsObj["For Comprehensions"] = true
      } else if (node.type === "type_identifier" || node.type === "type") {
        hasTypes = true
      } else if (node.type === "annotation") {
        // SCD5: annotation-NAME flags only. The previous text.includes checks
        // fabricated patterns from unrelated identifiers: a string literal
        // "Testing" triggered "Annotations", a method named mymain triggered
        // it too, and "@Deprecated" (real scala, common) never set anything
        // while any identifier containing "tailrec" did. NOTE: node IS the
        // annotation here — collectAnnotations scans a definition's CHILDREN,
        // so it must not be called on the annotation itself (always empty).
        const short = this.annotationShortName(node)
        if (short === "Test" || short === "main") patternsObj["Annotations"] = true
        if (short === "BeanProperty") patternsObj["Java Interop"] = true
        if (short === "tailrec") patternsObj["Tail Recursion"] = true
        if (short === "specialized") patternsObj["Specialized Generics"] = true
      } else if (node.type === "catch_clause") {
        patternsObj["Error Handling"] = true
      } else if (node.type === "lambda_expression") {
        patternsObj["Lambdas"] = true
      } else if (node.type === "self_type") {
        patternsObj["Self Types"] = true
      } else if (node.type === "context_bound") {
        patternsObj["Type Classes (Context Bounds)"] = true
      } else if (node.type === "infix_expression" || node.type === "infix_type") {
        patternsObj["Infix Notation"] = true
      } else if (node.type === "interpolated_string_expression" || node.type === "interpolated_string") {
        patternsObj["String Interpolation"] = true
      } else if (node.type === "derives_clause") {
        patternsObj["Derives (Typeclass Derivation)"] = true
      } else if (node.type === "package_object") {
        patternsObj["Package Objects"] = true
      } else if (node.type === "throw_expression" || node.type === "throw") {
        // SCD4: the throw's target must be a NAMEABLE type. The previous raw
        // node.text embedded the whole construction with its arguments
        // (`new IllegalArgumentException("negative: " + x)` became a single
        // unmatchable References target — garbage in the graph).
        // throw new IllegalArgumentException(...) -> IllegalArgumentException;
        // throw ex (bare identifier) -> ex.
        const thrown = node.namedChild(0)
        if (thrown) {
          let target: string | undefined
          if (thrown.type === "instance_expression") {
            const typeNode = thrown.namedChild(0)
            if (typeNode) {
              target = typeNode.type === "generic_type" ? (typeNode.namedChild(0)?.text ?? typeNode.text) : typeNode.text
            }
          } else if (thrown.type === "identifier") {
            target = thrown.text
          } else if (thrown.type === "call_expression") {
            // S1.14 (M49 #715): `throw Foo("x")` — the thrown EXPRESSION is a
            // construction whose callee leaf names the exception type. The old
            // handler only knew instance_expression|identifier, so the
            // common call-shaped throw was silently unrecorded.
            const callee = thrown.childForFieldName("function")
            if (callee) {
              const kids: string[] = []
              for (let i = 0; i < callee.namedChildCount; i++) {
                const c = callee.namedChild(i)
                if (c && c.type === "identifier") kids.push(c.text)
              }
              target = kids.length > 0 ? kids[kids.length - 1] : callee.text.split("[")[0]
            }
          } else if (thrown.type === "field_expression") {
            // `throw a.b` — a pre-constructed value referenced by its dotted
            // path; the full path is the honest target (leaf-only would lose
            // the receiver identity).
            target = thrown.text
          }
          if (target) {
            relationships.push({
              // S1.7: ONE top-level sentinel — throws join calls/refs on
              // "(script)" (was "global", the third disconnected root node).
              source: parent?.name || "(script)",
              target,
              type: ASTEngine.RelationshipType.References,
              // S1.4 (M49 #715): explicit confidence — undefined is treated
              // as 1 by the classifier but filtered inconsistently by
              // downstream >= 0.7 consumers. A throw target is structural.
              confidence: 0.95,
              // M59 (#825): the throw target is named at the throw expression.
              line_number: (thrown ?? node).startPosition.row + 1,
              metadata: { scalaSpecific: true, isThrow: true, relationshipType: "throw_target" },
            })
          }
        }
      } else if (node.type === "opaque_modifier") {
        patternsObj["Opaque Types (Scala 3)"] = true
      } else if (node.type === "inline_modifier" || node.type === "transparent_modifier") {
        patternsObj["Inline Methods (Scala 3)"] = true
      } else if (node.type === "using") {
        patternsObj["Using Clauses (Scala 3)"] = true
      } else if (node.type === "implicit") {
        patternsObj["Implicit Parameters & Conversions"] = true
      } else if (node.type === "lazy") {
        patternsObj["Lazy Initialization"] = true
      } else if (node.type === "override") {
        patternsObj["Override/Polymorphism"] = true
      }

      if (node.type === "call_expression") {
        this.handleCall(node, relationships, patternsObj, parent)
      } else if (node.type === "instance_expression") {
        // `new Type(...)` — constructor invocation. In v0.26.2 the grammar
        // models this as instance_expression (type_identifier + arguments),
        // NOT a call_expression wrapping it, so the old analyzer missed every
        // constructor. Emit instantiates from the enclosing symbol.
        this.handleInstantiation(node, relationships, parent)
        // M37.21 #610 (JD18 family lesson from java, probe-verified in
        // scala: run inside new Runnable {...} attributed to Service with no
        // anonymous symbol): an anonymous class body (template_body child)
        // declares REAL members. Mirror the kotlin/java family convention:
        // anonymous_<SuperName> Class symbol (noise name, never leaks into
        // the index) owned by the enclosing type, pushed as the walk parent
        // so the body's members attribute to the anonymous type
        // (contains anonymous_Runnable -> run).
        const templateBody = this.findChild(node, "template_body")
        if (templateBody) {
          const typeNode = node.namedChild(0)
          // M60 (#924, scala E): a SYNTHETIC name must be canonical — never source
          // text. M60/S3: the STRUCTURAL walk is the whole enforcement — the earlier
          // `stripTypeArgs(typeNode.text)` fallback published `anonymous_(IO ~> F)`
          // for a natural-transformation supertype and a multi-line
          // `anonymous_:\n  private var cur = ...` for a body with no supertype at
          // all. An unnameable supertype now takes the canonical fallback.
          const superName = this.stripTypeArgs(this.scalaAnonymousSupertypeName(typeNode))
          const anonBase = superName ? `anonymous_${superName}` : "anonymous_object"
          // Disambiguate only on COLLISION, so the common single-anonymous-class file
          // publishes exactly the name it always did.
          const seen = this.anonNameUse.get(anonBase) ?? 0
          this.anonNameUse.set(anonBase, seen + 1)
          const anonName = seen === 0 ? anonBase : `${anonBase}#${seen + 1}`
          // W1: `endPosition.row + 1` is one past the last line when the node ends at the START
          // of the row after its final token — which is exactly what a whole-document node does in
          // a file whose last line is terminated. A symbol ending at the start of line L does not
          // occupy L, so the end is clamped by one. Measured: every such file stored its `module`
          // symbol as `1-<line_count + 1>`, breaking the invariant `line_end <= file.line_count`.
          const endRow = node.endPosition.row + 1
          const endsAtLineStart = node.endPosition.column === 0 && endRow > 1
          const endLine = endsAtLineStart ? endRow - 1 : endRow
          const anonSym: ASTEngine.UniversalSymbol = {
            name: anonName,
            kind: ASTEngine.SymbolKind.Class,
            range: {
              startLine: node.startPosition.row + 1,
              startColumn: node.startPosition.column + 1,
              endLine,
              endColumn: node.endPosition.column + 1,
              startIndex: node.startIndex,
              endIndex: node.endIndex,
            },
            visibility: "public",
            ownerName: parent?.name,
            ownerKind: parent?.kind,
            metadata: { isAnonymousObject: true, superTypes: superName ? [superName] : [], scalaSpecific: true },
          }
          symbols.push(anonSym)
          indexType(anonSym)
          currentParent = anonSym
        }
      }

      if (
        node.type === "if_expression" || node.type === "while_expression" || node.type === "do_while_expression" || node.type === "for_expression"
      ) {
        cyclomaticComplexity++
      } else if (node.type === "case_clause") {
        // SCD10 family parity — ARMS are the decisions, wrappers are not:
        // java counts switch_block_statement_group (arm groups) but not
        // switch_statement; kotlin counts when_entry but not when_expression.
        // Scala's match arms (case_clause) and catch arms (case_clause
        // inside catch_clause) are the decision points; counting the
        // match/try/catch wrappers too would double-count every arm
        // (a 3-arm match scored 4 under the naive wrapper count).
        cyclomaticComplexity++
      } else if (node.type === "infix_expression") {
        const op = node.childForFieldName("operator")?.text
        if (op === "&&" || op === "||") cyclomaticComplexity++
      }

      for (let i = node.namedChildCount - 1; i >= 0; i--) {
        const child = node.namedChild(i)
        if (child) {
          stack.push({ node: child, parent: currentParent })
        }
      }
    }

    this.detectFrameworks(imports, frameworksObj)
    this.detectCompanionObjects(symbols, patternsObj)

    metadata.hasTypeInference = hasTypes
    // cross-language metric consistency (M14): complexity IS the cyclomatic
    // count (java convention), not a synthetic heuristic like the previous
    // symbols.length * 1.5.
    // +1 base: the walk counts raw decision points; stored metric is
    // textbook cyclomatic complexity (family contract).
    metadata.complexity = cyclomaticComplexity + 1
    metadata.cyclomaticComplexity = cyclomaticComplexity + 1

    for (const fw in frameworksObj) metadata.detectedFrameworks!.push(fw)
    for (const pat in patternsObj) metadata.patterns!.push(pat)

    // ─────────────────────────────────────────────────────────────────────

    // M60/SDJ-9 — EXTENSION METHOD IDENTITY.
    //
    // A Scala 3 extension method is in scope ONLY for its receiver type, so
    // (receiver, name) is its identity and the receiver is not a detail. The
    // walk used to publish the bare name, so every extension method in a file
    // collapsed onto `Owner.name` regardless of receiver.
    //
    // Measured over scala3 (script/m14/tmp/scala-extension-identity.ts): 660
    // files declare 3,203 extension methods across 1,399 blocks, and in **75
    // files, 177 names are declared in 2+ blocks with DIFFERENT receivers** —
    // e.g. FileUtils.scala declares `isPackage` for both AbstractFile and JFile
    // and published both as `FileUtils.isPackage`, byte-identical apart from
    // range. Nothing downstream could separate them.
    //
    // The fix decorates ONLY the ambiguous ones, as `name@Receiver`:
    //
    // - Not always. A call's target is the callee as WRITTEN (`f.isPackage` ->
    //   `isPackage`), and resolution matches that against a symbol name. If all
    //   3,203 were renamed, the ~3,026 unambiguous ones would stop resolving to
    //   fix the 177 broken ones — a large regression traded for a small gain.
    // - Not on the first/second occurrence. "Which one keeps the bare name"
    //   would be decided by source order, so the published identity of a given
    //   method would change when an unrelated line was added above it. Every
    //   colliding member is decorated instead, which is order-INDEPENDENT:
    //   both `isPackage` become `isPackage@AbstractFile` and `isPackage@JFile`.
    // - The receiver leaf follows the family `lastSegment` convention used for
    //   every other target, and it is the same string the `uses` edge already
    //   publishes, so the name and the edge cannot disagree.
    //
    // A genuine duplicate (same receiver AND same name declared twice) is a
    // compile error, not a naming problem; those keep the receiver form and the
    // index dedupes them as before.
    //
    // Runs HERE — after the walk, before any relationship pass — so that
    // contains, overrides and uses all build from the corrected name and no
    // pass has to be taught about the old one.
    {
      // owner -> name -> the extension methods declaring that name. The key is
      // `ownerName ?? ""` and NOT a skipped case: a TOP-LEVEL extension method has
      // no owner, so `parent.id + "." + name` collapses to the bare name and two
      // top-level extensions declaring the same name collide on it. Measured:
      // CaptureOps.scala declares `derivesFromCapability` for both `tp: Type` and
      // `sym: Symbol` in top-level blocks, and both published as the bare
      // `derivesFromCapability`. Top-level methods emit no `contains` edge at all,
      // so this needs no change on the oracle side.
      const extByOwnerName = new Map<string, Map<string, ASTEngine.UniversalSymbol[]>>()
      for (const s of symbols) {
        const recv = s.metadata?.extensionReceiver
        if (!recv) continue
        const own = s.ownerName ?? ""
        let byName = extByOwnerName.get(own)
        if (!byName) { byName = new Map(); extByOwnerName.set(own, byName) }
        const list = byName.get(s.name)
        if (list) list.push(s)
        else byName.set(s.name, [s])
      }
      // The receiver leaf: last dot/bracket-separated segment, no regex.
      const receiverLeaf = (t: string): string => {
        let s = t
        const cut = s.indexOf("[")
        if (cut > 0) s = s.slice(0, cut)
        const dot = s.lastIndexOf(".")
        if (dot >= 0) s = s.slice(dot + 1)
        return s.trim()
      }
      for (const byName of extByOwnerName.values()) {
        for (const group of byName.values()) {
          // The criterion is 2+ DECLARATIONS, not 2+ distinct receivers, and the
          // two are NOT the same thing: PPrint.scala:322 declares two `substring`
          // OVERLOADS inside ONE extension block
          // (`substring(range: Option[s.Range])` and `substring(range: s.Range)`).
          // Those are legitimate overloading — separable by signature, exactly like
          // the 1,522 plain same-owner overloads this lane deliberately leaves
          // alone — and they share a receiver, so the receiver cannot tell them
          // apart and decorating them would be a lie. They are also what a
          // method-COUNT criterion gets wrong: it would rename both to the same
          // `substring@SourceFile`, colliding them just as hard while telling the
          // user a distinction that is not there.
          //
          // It also breaks the lane outright. The oracle counts DISTINCT RECEIVERS,
          // so a method-count analyzer publishes `substring@SourceFile` where the
          // oracle publishes `substring` — a false MISSING on every overload in a
          // single-block extension. Found by running both sides over PPrint.scala
          // (script/m14/tmp/scala-ext-agree.ts).
          if (group.length < 2) continue
          const receivers = new Set(group.map((s) => String(s.metadata!.extensionReceiver!)))
          if (receivers.size < 2) continue
          for (const s of group) {
            const leaf = receiverLeaf(String(s.metadata!.extensionReceiver!))
            const renamed = leaf.length > 0 ? `${s.name}@${leaf}` : `${s.name}@ext${group.indexOf(s) + 1}`
            // The extension `uses` edge is pushed DURING the walk, before this
            // pass, so it still carries the bare name as its source. It cannot
            // be matched by name alone — two colliding members share that name —
            // but it already names its RECEIVER as the target, and that is
            // exactly what distinguishes them. Without this the edge would claim
            // a source that no symbol has.
            for (const r of relationships) {
              if (r.metadata?.relationshipType !== "scala_extension_method") continue
              if (r.source !== s.name) continue
              if (r.target !== s.metadata!.extensionReceiver) continue
              r.source = renamed
            }
            s.name = renamed
            s.id = s.ownerName ? `${s.ownerName}.${renamed}` : renamed
          }
        }
      }
    }

    // Relationship post-pass (matches the Kotlin/Java contract):
    //   contains    owner → member
    //   overrides   real methods with 'override' modifier → declaring parent
    //   references  imports → root
    // ─────────────────────────────────────────────────────────────────────
    // ScalaD-A/B (two-corpus gate wave 2026-09): the old keyworded path
    // emitted a first-supertype GUESS (0.5) whenever the companion index was
    // absent — even when the REAL declaring ancestor was in this file
    // (ConcurrentImpl.get -> CommonImpl.get @0.5, while CommonImpl never
    // declares get; AtomicCell does). And keywordless implementations of
    // ABSTRACT members (no `override` needed in Scala) emitted nothing at
    // all. Both now resolve the verified in-file declaring ancestor first:
    // same NAME + parameter-type signature anywhere up the in-file supertype
    // chain -> exact-in-file override @1.0. Only keyworded methods without an
    // exact in-file match keep the companion/first-supertype tiers.
    const sigText = (m: ASTEngine.UniversalSymbol): string =>
      "(" + (m.parameters ?? []).map((p) => this.compactType(p.type || "unknown")).join(",") + ")"
    // ScalaD-H (M37.21 #610, byname-implicits-13.scala / spec-example1.scala):
    // a param type that is a GENERIC TYPE VARIABLE (`def to(t: T)` in trait
    // Generic, `def m(x: T)` in @specialized class C) is substituted at the
    // implementation site (`to(t: AABB)`, `m(x: Int)`) — textual sig equality
    // then rejects a GENUINE override. Mirror the oracle's hasTypeVar rule:
    // if either sig carries a type-variable token (single-capital identifier,
    // possibly compound like `H :: T`), fall back to name-only pairing;
    // concrete-vs-concrete mismatches still never pair (overload guard).
    // S1.17 (M49 #715): the token test is now sigHasTypeVar (char-scan,
    // bracket-aware) — the regex missed bracketed vars (`List[A]` params),
    // so `def m(x: List[A])` vs `def m(x: List[Int])` never paired.
    const hasTypeVar = (sig: string): boolean => sigHasTypeVar(sig)
    const methodSigsByOwner = new Map<string, Map<string, Set<string>>>()
    // S1-perf (M49 #715): a name→symbol visibility index replaces the O(S)
    // symbols.some scan per ancestor hop inside findDeclaringAncestor
    // (O(hops·S) per method → O(1) lookups; scala3 Setup.scala carries 60+
    // methods in one file). Built once, reused by every method.
    const nonPrivateMethodsByOwner = new Map<string, Map<string, ASTEngine.UniversalSymbol[]>>()
    for (const s of symbols) {
      if (s.kind !== ASTEngine.SymbolKind.Method || !s.ownerName || s.visibility === "private") continue
      let byName = nonPrivateMethodsByOwner.get(s.ownerName)
      if (!byName) { byName = new Map(); nonPrivateMethodsByOwner.set(s.ownerName, byName) }
      let arr = byName.get(s.name)
      if (!arr) { arr = []; byName.set(s.name, arr) }
      arr.push(s)
    }
    // M60/SDJ-13b: the same rule, one step further. A base method may declare a
    // trailing `using` clause that its implementation ELIDES:
    //
    //   trait SrcPos   : def startPos(using ctx: Context): SourcePosition
    //   class SourcePosition extends SrcPos:
    //     def startPos: SourcePosition = ...          // no clause, still an override
    //
    // That is legal Scala — a using clause is supplied at the call site, so a
    // parameterless member implements one carrying only that clause. Compared as
    // written the sigs are `(Context)` and `()`, so they never paired and the
    // member was not recognised as an override at all. Measured on a 2,000-file
    // scala3 draw: `startPos`, `endPos` and `focus` were 3 of the lane's 5
    // remaining MISSING rows, all in SourcePosition.scala against SrcPos.
    //
    // So each method is indexed under a second sig with its TRAILING implicit
    // parameters removed, and a child matches on either. Direction matters: only
    // the BASE's elided form is added, so a child that ADDS a clause its base does
    // not declare still fails to pair, which is correct — that is not an override.
    // Elision removes only TRAILING implicits, so `foo(a: Int)(using C)` keeps its
    // `a: Int` and cannot collapse onto a bare `foo`.
    const sigTextElided = (m: ASTEngine.UniversalSymbol): string => {
      const ps = m.parameters ?? []
      let end = ps.length
      while (end > 0 && ps[end - 1].isImplicit) end--
      return sigText({ ...m, parameters: ps.slice(0, end) } as ASTEngine.UniversalSymbol)
    }
    for (const s of symbols) {
      if (s.kind !== ASTEngine.SymbolKind.Method || !s.ownerName || s.metadata?.isPhantom) continue
      let byName = methodSigsByOwner.get(s.ownerName)
      if (!byName) { byName = new Map(); methodSigsByOwner.set(s.ownerName, byName) }
      let sigs = byName.get(s.name)
      if (!sigs) { sigs = new Set(); byName.set(s.name, sigs) }
      sigs.add(sigText(s))
      sigs.add(sigTextElided(s))
    }
    // BFS over the in-file supertype chain for a non-private ancestor method
    // with the same name and signature (the declaring parent of `s`).
    const findDeclaringAncestor = (s: ASTEngine.UniversalSymbol): string | null => {
      const ownerSym = resolveOwner(s)
      if (!ownerSym) return null
      const sig = sigText(s)
      const seen = new Set<string>()
      const queue: string[] = [...(ownerSym.metadata?.superTypes ?? [])]
      while (queue.length > 0) {
        const parent = queue.shift()!
        if (seen.has(parent)) continue
        seen.add(parent)
        const parentMethods = methodSigsByOwner.get(parent)
        const parentSigs = parentMethods?.get(s.name)
        // S1-perf: O(1) non-private method lookup (name-keyed index built
        // above) replaces the symbols.some linear scan per hop.
        const ownerMethods = nonPrivateMethodsByOwner.get(parent)?.get(s.name) ?? []
        if (parentSigs?.has(sig)) {
          // Private members are not inherited (JLS/Scala): a private-only
          // exact-signature match is an independent member — keep searching.
          //
          // SDJ-13b: the elided form counts as a match here too, or the guard
          // would veto exactly the case the second sig was added for — a base
          // `def startPos(using ctx: Context)` whose implementation writes no
          // clause at all. The guard's JOB is "is some non-private ancestor
          // member really declared under this name and signature", and the
          // elided sig is a signature the ancestor genuinely declares.
          const nonPrivate = ownerMethods.some((bm) => sigText(bm) === sig || sigTextElided(bm) === sig)
          if (nonPrivate) return parent
        }
        // ScalaD-H generic-substitution fallback: the parent declares the
        // member under a type-variable sig (or the child is the substituted
        // form) — name-only pairing, same rule as the oracle. Private-only
        // members still never pair (checked below only on exact matches).
        if (!parentSigs?.has(sig) && parentSigs && parentSigs.size > 0 &&
            ([...parentSigs].some(hasTypeVar) || hasTypeVar(sig))) {
          if (ownerMethods.length > 0) return parent
        }
        const pSym = typeIndex.get(parent)
        if (pSym?.metadata?.superTypes) {
          for (const p of pSym.metadata.superTypes) queue.push(p)
        }
      }
      return null
    }
    for (const s of symbols) {
      const _owner = s.ownerName
      if (_owner) {
        relationships.push({
          source: _owner,
          target: s.name,
          type: ASTEngine.RelationshipType.Contains,
          confidence: 1.0,
          // M59 (#825): a containment edge has no "call site", but it does have
          // a navigable site — the member's own declaration line. Taken from the
          // symbol's range rather than a syntax node because this loop runs over
          // the symbol table, and omitted entirely when the symbol has no range
          // (never written as 0 — #820).
          ...(s.range?.startLine ? { line_number: s.range.startLine } : {}),
          metadata: { isContained: true },
        })
      }
      if (
        s.kind === ASTEngine.SymbolKind.Method &&
        s.ownerName &&
        !s.metadata?.isPhantom &&
        s.metadata?.isOverride
      ) {
        // ScalaD-B: keyworded methods first try the verified in-file declaring
        // ancestor (exact signature); only if none exists do the companion /
        // first-supertype guess tiers run.
        const declaringInFile = findDeclaringAncestor(s)
        if (declaringInFile && !isSelfOverride(declaringInFile, s.ownerName)) {
          relationships.push({
            // SDJ-14 (2026-11-29): THE `overrides` TARGET IS THE MEMBER NAME, NOT `Owner.member`.
            //
            // MEASURED, and it is the lane's largest single residual class: the committed
            // instrument (validation/m14/instruments/scala/incoming-declaration.json) reads
            // `overrides 15,601 edges / 0 resolved / 15,570 otherUnresolved / 31 external` — the
            // only type on the table with a ZERO resolved column. The cause is the spelling, not
            // the mechanism, and the remedy is the one already shipped for cpp/perl/groovy
            // (commit 32777d6a1) and standard in java (33,720/33,720 resolved), python
            // (33,541/33,541) and csharp: `localEdgeName` at override-context.ts:175.
            //
            // WHY THE SPELLING IS THE CAUSE. The gate (and production's store) resolves a target
            // against DECLARATIONS, and a declaration is keyed by its own `name` and by its
            // `qualifiedName` — which for a scala member is the CONTAINER CHAIN
            // (`Outer.Inner.member`), never the bare declaring type plus the member
            // (`Parent.member`). `override-context.ts:160-200` states the finding verbatim:
            // "100% of `overrides` targets are dotted `Owner.member`, 100% of them have their
            // LEAF declared in the edge's OWN FILE, and 100% classify as `unresolved`".
            //
            // THE OWNER IS REAL IDENTITY AND IS NOT LOST: it moves to `metadata.declaringType`
            // (java's :3403 pattern), which is where a consumer asks "which ancestor declares
            // this member" without needing a target no declaration can answer to.
            source: `${s.ownerName}.${s.name}`,
            target: localEdgeName(s.name),
            type: ASTEngine.RelationshipType.Overrides,
            confidence: 1.0,
            // M59 (#825): the override occurs at the OVERRIDING declaration, so
            // the line is the overriding method's own — not the base's.
            ...(s.range?.startLine ? { line_number: s.range.startLine } : {}),
            // S1.3 (M49 #715): override edges carry the parameter signature
            // payload — the source/target keep the family convention
            // (Owner.name → Parent.name), but the SIG travels in metadata so
            // overloads foo(Int)/foo(String) are distinguishable downstream.
            metadata: { isOverride: true, overrideParent: declaringInFile, declaringType: declaringInFile, reasonCode: "exact-in-file", overrideSig: sigText(s) },
          })
          continue
        }
        const ownerSym = resolveOwner(s)
        const parents: string[] = ownerSym?.metadata?.superTypes ?? []
        let overrideParent = parents.length > 0 ? parents[0] : ""
        // Confidence reflects EVIDENCE TIER (patterns.ts filters >= 0.7):
        // companion-resolved targets carry project-level evidence; the
        // per-file fallback is a first-supertype GUESS that may not even
        // declare the method.
        let confidence = 0.5
        let reasonCode = "first-supertype-guess"
        if (context?.overrideCompanion && parents.length > 0) {
          const declaring = findDeclaringParent(
            s.name,
            parents,
            context.overrideCompanion,
            (t) => typeIndex.get(t)?.metadata?.superTypes ?? [],
          )
          if (declaring) {
            overrideParent = declaring
            confidence = 0.9
            reasonCode = "companion-index"
          }
        }
        if (overrideParent && !isSelfOverride(overrideParent, s.ownerName)) {
          relationships.push({
            source: `${s.ownerName}.${s.name}`,
            target: localEdgeName(s.name),
            type: ASTEngine.RelationshipType.Overrides,
            confidence,
            ...(s.range?.startLine ? { line_number: s.range.startLine } : {}),
            metadata: { isOverride: true, overrideParent, declaringType: overrideParent, reasonCode, overrideSig: sigText(s) },
          })
        }
      }
    }

    // ScalaD-A: KEYWORDLESS implementations. Implementing an ABSTRACT member
    // needs no `override` in Scala (required only for CONCRETE base members),
    // so these are genuine, common overrides (cats-effect trait impls). A
    // keywordless exact-signature match is verified when the in-file ancestor
    // member exists and is non-private; keywordless + concrete ancestor of the
    // same signature cannot compile, so the match implies abstraction. No
    // guessing tier for implicit pairs — overloads must never pair.
    for (const s of symbols) {
      if (s.kind !== ASTEngine.SymbolKind.Method || !s.ownerName) continue
      if (s.metadata?.isPhantom || s.metadata?.isOverride || s.visibility === "private") continue
      const declaringInFile = findDeclaringAncestor(s)
      if (declaringInFile && !isSelfOverride(declaringInFile, s.ownerName)) {
        relationships.push({
          source: `${s.ownerName}.${s.name}`,
          target: localEdgeName(s.name),
          type: ASTEngine.RelationshipType.Overrides,
          confidence: 1.0,
          ...(s.range?.startLine ? { line_number: s.range.startLine } : {}),
          metadata: { isOverride: true, implicitOverride: true, overrideParent: declaringInFile, declaringType: declaringInFile, reasonCode: "exact-in-file", overrideSig: sigText(s) },
        })
      }
    }
    for (const imp of imports) {
      // M60/SDJ-11: `target: imp.module || ""` published a `references` edge with an
      // EMPTY target for any import whose module path failed to resolve — the error
      // recovery shapes in scala3's negative tests (`import`, `import}}`, and the
      // type-operator wildcard `import <:<.*`, where the only written name is an
      // operator that is not an `identifier` so no path segment is collected).
      // Measured on scala3 (script/m14/tmp/scala-empty-target.ts): 7 edges, all
      // `references`. An edge with an empty endpoint names nothing — it cannot be
      // resolved, hovered or followed — and it only inflates the edge count, so the
      // statement is kept in `imports` and the unnameable edge is simply not
      // published.
      if (!imp.module || imp.module.length === 0) continue
      relationships.push({
// Import references are sourced at "root".
        //
        // This reverses S1.7, which moved imports from "root" onto "(script)" so that
        // the whole top level would share ONE sentinel. That unification is real, but this
        // lane's hand-audited truth is sourced at "root" -- all six `references` rows it
        // expects cite an import and every one of them reads
        //     root -> com.example.base.BaseService   (import com.example.base.BaseService)
        //     root -> a.b                             (import a.b.{C, D => Renamed})
        //     root -> x.y.Z                           (import x.y.Z as W -- full module path)
        // so the choice of label is part of the contract the differential checks, and
        // "(script)" made every one of them an unmatched false negative.
        //
        // It also removes the rewrite below: an import referenced FROM the file's primary
        // type (`UserService -> com.example.base.BaseService`) was neither "root" nor
        // "(script)", so it was a false positive as well. Truth expects the import at the
        // file level, not attributed to whichever type happens to be declared first.
        //
        // RESOLVED 2026-10-02 during branch consolidation: the pinned hand-audited truth
        // at validation/m12/ground-truth/scala.json carries all six `references` rows with
        // sourceId "root" (verified by direct query), and that truth file is identical on
        // both sides of this merge. The evidence therefore decides: "root" is correct and
        // the local S1.7 "(script)" sentinel would have failed all six.
        source: "root",
        target: imp.module || "",
        type: ASTEngine.RelationshipType.References,
        confidence: 0.9,
        // M59 (#825): an import reference occurs where its TARGET is written —
        // the module's last segment (handleImport records that line), falling
        // back to the statement's start. Omitted, never zeroed, when neither is
        // known (#820).
        ...(imp.moduleLine || imp.range?.startLine ? { line_number: imp.moduleLine || imp.range!.startLine } : {}),
        metadata: { isImportDep: true },
      })
    }

    // M60 ontology `imports` (this lane's GAP, closed here).
    //
    // WHY A SECOND EDGE AND NOT A RELABEL. An import names a MODULE, and the
    // go lane measured what happens when that fact is published under
    // `references` (#910, real-go-analyzer.ts:337-352): every import path lands
    // in the lane's `references` TARGET SURFACE, and an import path is a dotted
    // string (`scala.collection.mutable`, `cats.effect.kernel`) whose separators
    // — `.`, `:` — no Scala declaration may contain. A Scala identifier is
    // `[A-Za-z_$][A-Za-z0-9_$]*` or an operator built from the operator character
    // set; it NEVER contains a dot, because a dot is the SELECTOR between two
    // names. So every one of the 13,352 `import_based` references edges on the
    // full corpus carries a target no declaration can spell, and they are
    // indistinguishable, in that surface, from a genuine qualified type
    // reference.
    //
    // The family precedent for the fix is a relabel (go publishes `imports` and
    // NOT a `references` edge for the same import). That is NOT available here,
    // and the reason is pinned evidence rather than preference: the hand-audited
    // truth at validation/m12/ground-truth/scala.json records all six of its
    // `references` rows sourced at "root" citing an import, and
    // deriveScalaReferencesTruth (differential.ts:4103, :4261) derives the import
    // path as a `references` row. Relabelling would turn 6 hand-audited facts
    // into MISSING and every derived import row with them. The pinned ground
    // truth and the oracle are MASTER-owned; a lane cannot move them.
    //
    // So `imports` is ADDED as its own label and `references` is left exactly
    // where the evidence puts it. Both are true of the same source line — one
    // says "this file depends on that module" (a dependency, the family's
    // `imports`), the other says "that module path is referenced from the file
    // root" (the audited fact). The two are not duplicates in the graph's terms:
    // `imports` is reachable by bb_graph's traversal default and answers a
    // dependency question, `references` joins the module path to the audited
    // symbol surface.
    //
    // This is a payload cost and it is stated rather than hidden: +1 edge per
    // import. Measured on the full corpus, 13,353 import_declaration nodes, so
    // +13,353 edges on 526,371 — 2.5%. The lane's payload/latency check is
    // re-run and its result reported.
    //
    // Source is "(file)" — the family sentinel for "this FILE, as a unit". It is
    // not "root", which is the scala import-`references` label and a different
    // node; and it is not a package name, because Scala's `package a.b { ... }`
    // is a namespace marker with no symbol (the walk deliberately publishes no
    // package symbol, matching the java/kotlin contract), so a package-named
    // source would name something the graph does not have.
    for (const imp of imports) {
      if (!imp.module || imp.module.length === 0) continue
      // A SELECTOR clause (`import scala.util.{Try, Success}`) names TWO
      // dependencies, and `imp.module` is the PACKAGE they live in, not either
      // of them. handleImport's `pathStr` stops at the package because a plain
      // selector is not part of the dotted path — correct for `imp.module`, whose
      // job is the prefix, and wrong for a dependency edge, whose target is the
      // thing depended on. So the selector names are appended here, where the
      // edge is built, and only for the clause forms that carry them.
      //
      // The three forms that must NOT be expanded, and why, all measured by
      // script/m14/tmp/scala-import-shape-probe.ts over the language's eight
      // import spellings:
      //   import scala.collection.mutable            items ["mutable"], module
      //     already ends in it -> the package IS the dependency, one edge.
      //   import scala.collection.{immutable => im}   handleImport DOES push the
      //     renamed segment into `parts` (differential's importPathOf does the
      //     same), so the module already reads scala.collection.immutable and
      //     ends in it -> one edge, already correct.
      //   import scala.util._                         items ["*"] -> the whole
      //     package is depended on; there is no name to append.
      // An EXCLUDED selector (`X => _`) is not a dependency, so it does not
      // become an edge target either. `alreadyFull` then collapses to the module
      // path, which is the right answer for a clause that only excludes:
      // `import treeBuilder.{global => _, unit => _}` depends on `treeBuilder`.
      const excluded = new Set<string>()
      for (const sp of (imp.specifiers ?? []) as any[]) if (sp?.excluded && typeof sp.imported === "string") excluded.add(sp.imported)
      // The base for a DEPENDENCY is the module path as it stood BEFORE the
      // selector clause, with the clause's own names appended to it. Falling back
      // to `imp.module` covers an import with no clause (`import a.b.C`).
      const impMeta = (imp.metadata ?? {}) as any
      const groupList: Array<{ prefix: string; names: string[] }> = Array.isArray(impMeta.importGroups) && impMeta.importGroups.length > 0
        ? impMeta.importGroups
        : [{ prefix: imp.module!, names: (imp.items ?? []).filter((s: any) => typeof s === "string" && s.length > 0) }]
      // One dependency per GROUP, one per imported name inside a group. A group
      // with no imported names is a package (`import a.b._`, `import a.b.C`, or a
      // clause of exclusions) and is depended on as itself.
      const targets: string[] = []
      for (const g of groupList) {
        const base = typeof g?.prefix === "string" ? g.prefix : ""
        if (base.length === 0) continue
        const names = (Array.isArray(g?.names) ? g.names : []).filter((n: any) => typeof n === "string" && n.length > 0 && n !== "*" && !excluded.has(n))
        if (names.length === 0) {
          targets.push(base)
          continue
        }
        const alreadyFull = names.every((n: string) => base.endsWith(`.${n}`) || base === n)
        if (alreadyFull) targets.push(base)
        else for (const n of names) targets.push(`${base}.${n}`)
      }
      // The target is the depended-on NAME'S MODULE PATH, so the selector is
      // joined onto the path unconditionally. The first cut joined only when the
      // path was already dotted, which made the shape of the IMPORT decide the
      // precision of the edge: `import scala.collection.{Try}` published
      // `scala.collection.Try` and `import mutable.{Buffer}` published bare
      // `Buffer`, for a `mutable` that is this file's own alias for
      // `scala.collection.mutable` (src/compiler/scala/tools/nsc/ast/parser/
      // MarkupParsers.scala:19,53). One invariant, both spellings.
      // One edge per DISTINCT target: a clause may name the same selector twice
      // (`import a.{b, b}`) and a duplicated edge is not a second dependency.
      const emittedHere = new Set<string>()
      for (const t of targets) {
        if (t.length === 0 || emittedHere.has(t)) continue
        emittedHere.add(t)
        relationships.push({
          source: "(file)",
          target: t,
          type: ASTEngine.RelationshipType.Imports,
          confidence: 1.0,
          ...(imp.range?.startLine ? { line_number: imp.range.startLine } : {}),
          // `isImport` is what script/m14/completeness-inventory.ts section B reads
          // to pin the kind, so the label is claimed twice over — by the enum and
          // by the marker — exactly as the go lane's edge does.
          metadata: { isImport: true, isScalaImport: true, packageName: t },
        })
      }
    }

    // M60 ontology `exports` (this lane's GAP, closed here).
    //
    // The construct EXISTS and it is large. Measured on the full corpus
    // (script/m14/tmp/scala-ontology-census.ts, instrument B on the parse tree):
    // 19,826 top-level declarations that are neither private nor protected,
    // across 9,315 of 9,353 files — Scala's export surface is a CONVENTION (the
    // ABSENCE of `private`), which is precisely why a grammar inventory cannot
    // rule it: the ontology gate's own json `exports` note records that ruling
    // being wrong for exactly this reason.
    //
    // `exports: ExportInfo[]` was ALREADY being filled (handleClass/Object/
    // Trait/Enum/Given/Function/Variable, 18,586 entries on the full corpus) but
    // nothing published a RELATIONSHIP, so bb_graph's traversal default could
    // never return an export: the type was in the enum, in the traversal default
    // and in no analyzer's output. That is the "a value can be neither used nor
    // accounted for" shape the rel-type-coverage gate's CHECK 4 names, and it is
    // why `exports` showed as 0 edges with 18,586 export records sitting beside
    // it.
    //
    // Source "(file)" for the convention half, matching the `imports` edge above
    // and the family convention (zig's `(file)`, dart's module name). Scala's
    // package is a namespace with no symbol, so the FILE is the unit an importer
    // binds against — and it is a sentinel the graph already uses, not a name
    // that would have to resolve.
    //
    // The Scala 3 RE-EXPORT clause (`export a.b.{x, y}`, `export a.b.*`) is a
    // DIFFERENT relationship and is emitted separately below: it says this file
    // re-exports a name it does not own, which is not what "public declaration"
    // means. Measured on the full corpus it occurs 0 times — the pinned
    // v0.26.2 grammar parses only the standalone clause form, not `export class`
    // (script/m14/tmp/scala-probe-export.ts measured `export class Alpha` as an
    // ERROR node) — and scala3's own source uses none. It is emitted anyway
    // because the corpus is one repository and the construct is real: a ruling
    // measured on a corpus that happens not to use a construct is not a ruling
    // that the language lacks it.
    const publishedExports = new Set<string>()
    for (const e of exports) {
      if (!e.name || publishedExports.has(e.name)) continue
      publishedExports.add(e.name)
      relationships.push({
        source: "(file)",
        target: e.name,
        type: ASTEngine.RelationshipType.Exports,
        confidence: 1.0,
        ...(e.range?.startLine ? { line_number: e.range.startLine } : {}),
        metadata: { isScalaExport: true, exportKind: String(e.kind ?? "") },
      })
    }
    this.collectScalaReExports(rootNode, relationships)

    // M14 #419 G1: rewrite import-reference sources from the placeholder
    // "root" to the file's primary top-level type so references carry a
    // symbol identity (imports precede declarations in source order) —
    // matching kotlin. Scoped to isImportDep edges only: top-level
    // declared-type refs also resolve to the file sentinel.
    // S1.7: the unparented-file sentinel is now "(script)" (one node for the
    // whole top level), so the rewrite matches against that instead of root.
    // The M14 #419 G1 rewrite (import references -> the file's primary top-level type) is
    // REMOVED rather than retargeted. It was introduced so references would "carry a symbol
    // identity", but the label it chose is the one truth does not expect: see the note on
    // the import emit above. `root` is what the hand audit records for every import row.
    void 0

    // ─────────────────────────────────────────────────────────────────────
    // `exports` — the PUBLIC SURFACE OF THIS MODULE.
    //
    // The lane filled `ParseResult.exports` (an ExportInfo[] on the side) and
    // published NO relationship of this label, so the one label that states
    // "this module offers this name" was stored and compared against nothing:
    // 12 lanes fleet-wide shared the shape, and scala was one of them.
    //
    // Scala states its export surface two ways, and both are read here:
    //
    //   A. IMPLICIT — every public TOP-LEVEL declaration is exported from its
    //      package. There is no keyword for this: it is visibility plus
    //      placement. It is the whole surface of a Scala 2 corpus and the same
    //      shape go (`package -> name`), zig (`(file) -> name`) and
    //      typescript (`module -> name`) already emit.
    //
    //   B. EXPLICIT — the Scala 3 `export` clause (`export a.b.c`,
    //      `export a.b.{c, d}`, `export a.b.{c => d}`, `export a.b.{given C}`,
    //      `export a.b.*`, `export a.b.given`), a re-export statement. The walk
    //      read it only to set a pattern flag. All six forms parse under the
    //      wired wasm with zero ERROR nodes (probe:
    //      script/m14/tmp/scala-scala3-export-clause.mts).
    //
    // The SOURCE is the module: the file's full package path, or the
    // FILE_MODULE sentinel when the file declares no package. It is NOT
    // `metadata.packageName`, and the reason is measured rather than stylistic:
    // that field is assigned by every `package_clause` the walk meets, so on the
    // CHAINED form this corpus writes —
    //
    //     package scala.tools.nsc
    //     package typechecker
    //
    // — it holds `typechecker`, and on Global.scala's three-clause header it
    // holds `nsc` (probe: script/m14/tmp/scala-package-identity.mts, 600 files,
    // 308 of them multi-clause). A fragment is not a module name; it is neither
    // resolvable nor equal to the package the name is actually visible in, and an
    // `exports` edge built on it would be confidently wrong. The full path is
    // computed from the clauses themselves instead (join the top-level clause
    // paths with "."), which is the identity a reference site spells:
    // `import scala.tools.nsc.typechecker.Contexts`.
    //
    // Deduplicated on (module, name): a companion pair publishes the class and
    // the object under ONE name, and the ExportInfo array's own
    // object-suppression is order-dependent — measured 42 repeated names in 883
    // entries across 600 files, every one an `object Foo` declared BEFORE
    // `class Foo` (Contexts.scala:2003 object, :2109 class), so the object is
    // pushed first and the class pushes a second entry for a name already
    // present. Two edges would say the module exports `ContextMode` twice.
    // Nothing is lost: the two entries are the same fact, and `contains` still
    // carries both members.
    this.emitExportSurface(rootNode, exports, relationships)

    // Declared-type reference graph (M14): constructor params, val/var type
    // clauses, function params, return types, @throws annotations,
    // asInstanceOf/isInstanceOf targets. Absent until M14 — the corpus
    // oracle never checked it.
    this.collectDeclaredTypeRefs(rootNode, relationships, symbols)
    this.collectExpressionUses(rootNode, relationships)
    // SDJ-20 (2026-11-29): `decorates` was a MISSING EMITTER, not an absence — see the method.
    this.collectDecorates(relationships, symbols)

    this.classifyEvidenceTier(relationships)
    // AFTER the tier pass, so nothing downstream can be re-keyed by a marker it never saw — the same
    // ordering reason the kotlin lane's platform marker is applied at the end of analyze.
    // AFTER the tier pass, so nothing downstream can be re-keyed by a marker it never saw — the same
    // ordering reason the kotlin lane's platform marker is applied at the end of analyze.
    this.certifyJvmPlatformTargets(rootNode, relationships, symbols)
    // SDJ-19: the BARE platform type names, a separate pass because the rule is a different rule —
    // see SCALA_PLATFORM_BARE_TYPES. Runs AFTER the dotted pass so an edge already claimed there is
    // never re-read (guard 3 of the dotted pass is the same discipline applied per-pass).
    this.certifyScalaPlatformBareTypes(relationships, symbols)
    // SDJ-21 (2026-12-13): the DISPOSITION the store reads. The two passes above publish
    // `languageNamespace`, which the store's generated `target_basis` column never tests — measured,
    // 0 of 1,734 namespace-claimed rows are GAP and 0 of the 4,962 GAP rows carry the key. This pass
    // writes `isExternalTarget` so the same decision reaches the column that scores it.
    this.certifyScalaStdlibExternals(rootNode, relationships, symbols)

    return {
      symbols,
      relationships,
      imports,
      exports,
      metadata,
      errors: metadata.errors || [],
    }
  }

  /**
   * The MODULE a Scala file belongs to: its full package path.
   *
   * Read from the `package_clause` nodes themselves rather than from
   * `metadata.packageName`, which the walk overwrites per clause. Scala writes a
   * package header two ways and this corpus uses the chained one exclusively:
   *
   *     package scala.tools.nsc        <- one dotted clause
   *     package typechecker             <- a second clause CHAINED onto it
   *
   * The full path is the two joined with "."; a single braced clause
   * (`package a.b { … }`) needs no join. Measured on 600 corpus files
   * (script/m14/tmp/scala-package-identity.mts): 599 files chained-only, 1
   * mixed, 0 braced-only, and `metadata.packageName` equals the FULL path in
   * only the 292 single-clause files — on the other 308 it holds the last
   * fragment (`typechecker`, `nsc`), which is not a package any reference site
   * spells.
   *
   * Only TOP-LEVEL clauses are joined. A clause nested in a braced block is
   * already written as its full path (`package reflect { … }` inside
   * `package scala { … }` still spells `scala.reflect`), and joining it again
   * would double the prefix.
   *
   * FILE_MODULE is the fallback for a file with no package clause at all — the
   * default package, where the compilation unit IS the module. It is a sentinel
   * and not a symbol, declared as such: zig's `(file)` and this lane's own
   * `(script)`/`root` sentinels are the same kind of thing, and the alternative
   * — publishing an empty source — is the defect the M60/SDJ-11 work removed.
   */
  static readonly FILE_MODULE = "(file)"

  private scalaModuleName(rootNode: Node): string {
    const parts: string[] = []
    for (let i = 0; i < rootNode.namedChildCount; i++) {
      const c = rootNode.namedChild(i)
      if (!c || c.type !== "package_clause") continue
      let id: Node | null = null
      for (let j = 0; j < c.namedChildCount; j++) {
        const x = c.namedChild(j)
        if (x && x.type === "package_identifier") { id = x; break }
      }
      if (!id) continue
      const segs: string[] = []
      const collect = (n: Node): void => {
        if (n.type === "identifier") segs.push(n.text)
        for (let k = 0; k < n.namedChildCount; k++) {
          const y = n.namedChild(k)
          if (y) collect(y)
        }
      }
      collect(id)
      const seg = segs.join(".")
      if (seg.length > 0) parts.push(stripScalaQuoting(seg))
    }
    if (parts.length === 0) return RealScalaAnalyzer.FILE_MODULE
    return parts.join(".")
  }

  /**
   * `exports` — this module's public surface, as relationships.
   *
   * Two producers, one dedupe (see the call site for the measurement behind
   * both):
   *
   *   A. IMPLICIT, from the `ExportInfo[]` the walk already builds: every public
   *      TOP-LEVEL class/trait/object/enum/function/val/var/named-given. The
   *      array is the lane's existing definition of the surface — it is what the
   *      fixture gate's F3 export-uniqueness check reads — so the edges are
   *      derived from it rather than from a second, divergent rule that could
   *      drift from it.
   *
   *   B. EXPLICIT, from Scala 3 `export_declaration`. The exported NAME is the
   *      leaf that is actually introduced here: a selector, or the final segment
   *      of a plain path. Two forms publish NO edge and the reason is the
   *      language's, not caution:
   *
   *        `export a.b.*`      re-exports an unknown set of names — the clause
   *                           names a set, not a name, so an edge per member
   *                           would mean inventing members this file never
   *                           writes.
   *        `export a.b.given`  re-exports the GIVEN INSTANCES resolved for
   *                           `a.b`'s type — a set defined by implicit
   *                           resolution in another compilation unit.
   *
   *      Both are recorded in the edge metadata (`exportForm`) rather than
   *      dropped, so a reader can see that the file re-exports a wildcard and
   *      that the analyzer declines to enumerate it.
   *
   * `confidence: 1.0` and `evidenceClass: structural` (the tier classifier
   * already routes `exports` there): the edge is read off a declaration, and
   * nothing about it is inferred.
   */
  private emitExportSurface(
    rootNode: Node,
    exports: ASTEngine.ExportInfo[],
    relationships: ASTEngine.UniversalRelationship[],
  ): void {
    const moduleName = this.scalaModuleName(rootNode)
    // A declaration is on the module's surface when it is STRUCTURALLY top level:
    // reachable from the compilation unit through package blocks and package
    // objects, and through nothing else. The `!parent` guard every handler uses
    // cannot decide this on a file the grammar damaged, because tree-sitter's
    // recovery re-parents the contents of a broken construct to the ERROR node —
    // the walk then never saw the enclosing type, the symbol has no owner, and
    // the members read as module-level declarations.
    //
    // Measured on scala/scala, both directions:
    //
    //   FALSE EDGES without this rule: CommentFactoryBase.scala, whose `trait
    //   CommentFactoryBase { this: MemberLookupBase => …` fails to parse and puts
    //   18 of the trait's members on the module's surface
    //   (`scala.tools.nsc.doc.base -> global`, `-> createComment`,
    //   `-> checkList`, …), plus Checks_0.scala:8 (`check` out of `class Checks`)
    //   and 4 members of a type in the negative test t5702. Those are `contains`
    //   relationships, not exports.
    //
    //   FALSE EDGES with the first attempt at this rule, which excluded any
    //   declaration whose start index fell inside an ERROR span: an unclosed
    //   construct makes the ERROR span run to end-of-file, so 6 genuinely
    //   top-level declarations in damaged files were dropped with it
    //   (`case object Const` in t2968.scala, `var Const` beside it, and the four
    //   `val fnMinusPlus…` of variant-placeholders-future.scala). Reachability
    //   through the package structure distinguishes the two cases where an index
    //   test cannot: a swallowed member is reachable only through the ERROR, and
    //   a top-level declaration after a broken one still is.
    //
    // The array stays the source of NAMES and KINDS — this only decides which of
    // its entries are on the surface, so the visibility rule is not restated here.
    const surfaceIndexes = new Set<number>()
    const SURFACE_DECLS = new Set([
      "class_definition", "trait_definition", "object_definition", "enum_definition",
      "val_definition", "var_definition", "val_declaration", "var_declaration",
      "function_definition", "given_definition",
    ])
    const collectSurface = (scope: Node): void => {
      for (let i = 0; i < scope.namedChildCount; i++) {
        const c = scope.namedChild(i)
        if (!c) continue
        if (SURFACE_DECLS.has(c.type)) {
          surfaceIndexes.add(this.declarationLineNode(c).startIndex)
          continue
        }
        // `package a.b { … }` and `package object a { … }`: their bodies are
        // module scope. The body of a braced package is a `block`, not a
        // `template_body` (measured), and both spellings are accepted.
        if (c.type === "package_clause" || c.type === "package_object") {
          for (let j = 0; j < c.namedChildCount; j++) {
            const b = c.namedChild(j)
            if (b && (b.type === "block" || b.type === "template_body")) collectSurface(b)
          }
        }
      }
    }
    collectSurface(rootNode)

    const seen = new Set<string>()
    // FLEET SENTINEL RULING (2026-10-19): for a file with NO package clause the surface channel's
    // moduleName IS FILE_MODULE "(file)", which the export-array channel already publishes for the same
    // names — emitting both would double every default-package export. Skip the surface channel there;
    // the array channel carries the (file) rows (fixture scala/exports-default-package: exactly 1).
    const surfaceChannelDuplicated = moduleName === RealScalaAnalyzer.FILE_MODULE
    const key = (name: string): string => `${moduleName} ${name}`
    for (const e of exports) {
      if (surfaceChannelDuplicated) continue
      const name = stripScalaQuoting(String(e.name ?? ""))
      if (name.length === 0) continue
      // The array's own start index is `declarationLineNode`'s (M59/#825), which
      // is what collectSurface records, so the two address the same span.
      if (e.range?.startIndex !== undefined && !surfaceIndexes.has(e.range.startIndex)) continue
      if (seen.has(key(name))) continue
      seen.add(key(name))
      relationships.push({
        source: moduleName,
        target: name,
        type: ASTEngine.RelationshipType.Exports,
        confidence: 1.0,
        // M59 (#825): the surface is declared where the name is declared.
        ...(e.range?.startLine ? { line_number: e.range.startLine } : {}),
        metadata: {
          exportForm: "public-top-level-declaration",
          symbolKind: String(e.kind ?? ""),
        },
      })
    }

    const visit = (n: Node): void => {
      if (n.type === "export_declaration") {
        for (const t of this.scalaExportClauseTargets(n)) {
          const k = key(t.name)
          if (seen.has(k)) continue
          seen.add(k)
          relationships.push({
            source: moduleName,
            target: t.name,
            type: ASTEngine.RelationshipType.Exports,
            confidence: 1.0,
            line_number: n.startPosition.row + 1,
            metadata: { exportForm: t.form },
          })
        }
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) visit(c)
      }
    }
    visit(rootNode)
  }

  /**
   * The names one Scala 3 `export` clause introduces into this file, read from
   * the grammar's own node types (probe:
   * script/m14/tmp/scala-scala3-export-clause.mts dumps all six forms):
   *
   *   export a.b.c              -> export_declaration > identifier "." identifier
   *                                  "." identifier            => leaf `c`
   *   export a.b.{c, d}         -> namespace_selectors > identifier   => `c`, `d`
   *   export a.b.{c => d, e}    -> namespace_selectors > arrow_renamed_identifier
   *                                  > identifier "=>" identifier      => `d`
   *                                  (the name INTRODUCED here is `d`; `c` is
   *                                  only reachable under it)
   *   export a.b.{given C}      -> namespace_selectors > given type_identifier
   *                                  => `C`
   *   export a.b.*              -> namespace_wildcard           => no name to publish
   *   export a.b.given          -> namespace_wildcard `given`   => no name to publish
   *
   * Each entry carries the FORM it came from, so the edge metadata says which
   * spelling produced the name.
   */
  private scalaExportClauseTargets(node: Node): { name: string; form: string }[] {
    const out: { name: string; form: string }[] = []
    // The path segments before any selector/wildcard child, in source order.
    const path: string[] = []
    // `*` and `given` re-export a SET. The first version of this reader fell
    // through to the path fallback below and published the clause's LAST PATH
    // SEGMENT (`export other.module.*` -> an export of `module`), which names
    // something this file neither declares nor re-exports: an intermediate
    // package, not a member. The fixture's forbid entry caught it
    // (scala/exports-surface, `forbid target: module`), and the flag below is
    // that finding made structural — a wildcard suppresses the fallback.
    let wildcard = false
    let sawSelectors = false
    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (!c) continue
      if (c.type === "identifier") { path.push(c.text); continue }
      if (c.type === "namespace_selectors") {
        sawSelectors = true
        for (let j = 0; j < c.namedChildCount; j++) {
          const s = c.namedChild(j)
          if (!s) continue
          if (s.type === "identifier") {
            out.push({ name: stripScalaQuoting(s.text), form: "scala3-export-selector" })
          } else if (s.type === "arrow_renamed_identifier") {
            // `c => d` introduces `d`; take its LAST identifier, which is the
            // name bound in this file.
            let last: string | null = null
            for (let k = 0; k < s.namedChildCount; k++) {
              const id = s.namedChild(k)
              if (id && id.type === "identifier") last = id.text
            }
            if (last) out.push({ name: stripScalaQuoting(last), form: "scala3-export-renamed-selector" })
          } else if (s.type === "type_identifier") {
            out.push({ name: stripScalaQuoting(s.text), form: "scala3-export-given-selector" })
          } else if (s.type === "generic_type") {
            // `export m.{given Ordering[Int]}` — an APPLIED type, so the
            // selector's child is `generic_type`, not `type_identifier`, and
            // reading only the bare form silently yielded nothing (measured:
            // the fixture's `given Ordering[Int]` clause published the path
            // leaf `module` instead of `Ordering` before this case existed).
            // scalaTypeHeadName descends the head position and returns the
            // base name, so `Ordering[Int]` -> `Ordering` and
            // `scala.math.Ordering[Int]` -> `scala.math.Ordering`.
            out.push({ name: this.scalaTypeHeadName(s), form: "scala3-export-given-selector" })
          }
        }
        continue
      }
      if (c.type === "namespace_wildcard") {
        // `*` and `given` re-export a SET the clause does not name. There is no
        // name to publish, and inventing one would be a fabricated endpoint.
        wildcard = true
      }
    }
    // The path fallback names the LAST SEGMENT, and it is only honest when the
    // clause named nothing else: with a wildcard there is no name at all, and
    // with selectors there IS one — it is simply a shape this reader does not
    // recognise, and answering with `module` instead would name an intermediate
    // package as an export.
    if (out.length === 0 && !wildcard && !sawSelectors && path.length > 0) {
      out.push({ name: stripScalaQuoting(path[path.length - 1]), form: "scala3-export-clause" })
    }
    return out.filter((t) => t.name.length > 0)
  }

  private detectFrameworks(imports: ASTEngine.ImportInfo[], frameworksObj: Record<string, boolean>) {
    for (let i = 0; i < imports.length; i++) {
      const source = imports[i].module
      if (!source) continue
      if (source.indexOf("play.api") !== -1) frameworksObj["Play Framework"] = true
      if (source.indexOf("akka") !== -1) frameworksObj["Akka"] = true
      if (source.indexOf("org.apache.spark") !== -1) frameworksObj["Apache Spark"] = true
      // S1.23 (M49 #715): the dominant Scala ecosystems were invisible. The
      // roots below are unambiguous module-path prefixes (no substring
      // false-positives: indexOf against a root like "cats." cannot match
      // user code that merely CONTAINS the letters).
      const isRoot = (root: string): boolean => source === root || source.startsWith(root + ".")
      if (isRoot("cats")) frameworksObj["Cats Effect"] = true
      if (isRoot("zio")) frameworksObj["ZIO"] = true
      if (isRoot("org.http4s")) frameworksObj["http4s"] = true
      if (isRoot("slick") || isRoot("org.slick")) frameworksObj["Slick"] = true
      if (isRoot("fs2")) frameworksObj["FS2"] = true
      if (isRoot("org.scalatest")) frameworksObj["ScalaTest"] = true
      // S1.24 (M49 #741, CONV-S-1): Spring was invisible to scala while java,
      // kotlin and groovy all detect it — the only JVM language blind to the
      // dominant enterprise ecosystem (and to the JSON/HTTP libraries that come
      // with a mixed JVM shop). Same unambiguous root-prefix rule as above:
      // `com.mycompany.springframework` is user code and stays undetected.
      // Names follow kotlin's for the same ecosystem ("Spring Boot" /
      // "Spring Framework"), which is also scala's own Title-Case list style;
      // java and groovy instead emit the lowercase key "spring". That
      // divergence is recorded in the spec (D21) rather than silently resolved
      // here — one analyzer must not unilaterally rename a family payload.
      if (isRoot("org.springframework.boot")) frameworksObj["Spring Boot"] = true
      if (isRoot("org.springframework")) frameworksObj["Spring Framework"] = true
      if (isRoot("com.fasterxml.jackson")) frameworksObj["Jackson"] = true
      if (isRoot("com.github.plokhotnyuk.jsoniter_scala")) frameworksObj["jsoniter-scala"] = true
      if (isRoot("com.softwaremill.sttp")) frameworksObj["sttp"] = true
    }
  }

  private detectCompanionObjects(symbols: ASTEngine.UniversalSymbol[], patternsObj: Record<string, boolean>) {
    const classNames: Record<string, boolean> = {}
    const objectNames: Record<string, boolean> = {}

    // First pass: index class and object names
    for (let i = 0; i < symbols.length; i++) {
      const sym = symbols[i]
      if (sym.kind === ASTEngine.SymbolKind.Class || sym.metadata?.isTrait) {
        classNames[sym.name] = true
      } else if (sym.metadata?.isObject) {
        objectNames[sym.name] = true
      }
    }

    // Second pass: link companion objects
    for (let i = 0; i < symbols.length; i++) {
      const sym = symbols[i]
      if ((sym.kind === ASTEngine.SymbolKind.Class || sym.metadata?.isTrait) && objectNames[sym.name]) {
        if (!sym.metadata) sym.metadata = {}
        sym.metadata.hasCompanionObject = true
        patternsObj["Companion Objects"] = true
      } else if (sym.metadata?.isObject && classNames[sym.name]) {
        if (!sym.metadata) sym.metadata = {}
        sym.metadata.isCompanionObject = true
        patternsObj["Companion Objects"] = true
      }

      if (sym.metadata?.isCaseClass) {
        if (!sym.metadata) sym.metadata = {}
        sym.metadata.hasCompanionObject = true // automatically has companion object
      }
    }
  }

  private extractIdentifier(node: Node, field: string): string | null {
    const child = node.childForFieldName(field)
    if (child) return child.text

    for (let i = 0; i < node.childCount; i++) {
      const c = node.child(i)
      if (
        c &&
        c.isNamed &&
        (c.type === "identifier" || c.type === "type_identifier")
      ) {
        return c.text
      }
    }
    return null
  }

  /** Collect modifiers (sealed/abstract/final/case/implicit/override/etc). */
  private collectModifiers(node: Node): Set<string> {
    const mods = new Set<string>()
    for (let i = 0; i < node.childCount; i++) {
      const c = node.child(i)
      if (!c) continue
      if (c.type === "modifiers") {
        for (let j = 0; j < c.childCount; j++) {
          const m = c.child(j)
          if (m) mods.add(m.type)
        }
      } else {
        mods.add(c.type) // case / sealed / etc. as direct unnamed children
      }
    }
    return mods
  }

  /**
   * SCD5: the short name of ONE annotation node (@Deprecated →
   * "Deprecated", @org.x.Transactional → "Transactional"). The walk calls
   * this on the annotation node itself; collectAnnotations (below) reuses it
   * for every annotation child of a definition.
   */
  private annotationShortName(ann: Node): string | null {
    for (let k = 0; k < ann.namedChildCount; k++) {
      const nc = ann.namedChild(k)
      if (nc && (nc.type === "identifier" || nc.type === "type_identifier" || nc.type === "stable_type_identifier")) {
        const text = nc.text
        const dot = text.lastIndexOf(".")
        return dot === -1 ? text : text.slice(dot + 1)
      }
    }
    return null
  }

  /**
   * Annotation short names from a definition's modifiers (@Deprecated →
   * "Deprecated", @org.x.Transactional → "Transactional"). Previously
   * annotations were consumed only as pattern-flag substrings and symbols
   * carried no decorator data at all, unlike every sibling analyzer.
   */
  private collectAnnotations(node: Node): string[] {
    const out: string[] = []
    // Annotations appear BOTH as direct children of the definition AND
    // inside a modifiers wrapper depending on construct — scan both.
    for (let i = 0; i < node.childCount; i++) {
      const c = node.child(i)
      if (!c) continue
      if (c.type !== "annotation" && c.type !== "modifiers") continue
      const container = c.type === "annotation" ? null : c
      const sources: Node[] = container ? [container] : [c]
      for (const src of sources) {
        for (let j = 0; j < src.childCount; j++) {
          const ann = container ? src.child(j) : src
          if (!ann || ann.type !== "annotation") continue
          const short = this.annotationShortName(ann)
          if (short) out.push(short)
          if (!container) break // direct annotation child: handled itself
        }
      }
    }
    return out
  }

  /**
   * M59 (#825): the node whose START is the declaration's own line.
   *
   * tree-sitter-scala gives a definition the line of its LEADING ANNOTATION —
   * measured, not assumed: for
   *
   *     @tailrec                  ← row 4
   *     def loop(n: Int): Int =   ← row 5
   *
   * the `function_definition` node starts at row 4 while its `name` field is at
   * row 5. Stamping the node's start put the `contains` edge (and the symbol's
   * own line) on the annotation, so the line no longer contained the declared
   * name — 4 of 13 remaining scala oracle failures on a 60-file sample, and the
   * shape that would otherwise be copied by java/kotlin/groovy.
   *
   * An annotation is a modifier: it decorates the declaration, it is not where
   * the declaration is written. Skipping leading annotations (and `modifiers`
   * wrappers) gives the declaration keyword line, which is what a tool must
   * point at and what the tier contract can check against the source.
   *
   * COMMENTS are skipped for the same reason, and that is not hypothetical —
   * measured on cats-effect's QueueBenchmark.scala, where
   *
   *     @Param(Array("32768")) // must be a power of 2
   *     var size: Int = _
   *
   * gives `var_definition` the named children `annotation, comment, identifier,
   * type_identifier, wildcard`: skipping only the annotation selected the
   * trailing COMMENT, so the symbol and its `contains` edge landed on the
   * annotation's line (47, column 26) instead of the declaration's (48, column
   * 6). A comment is text ABOUT the declaration, never the declaration.
   */
  private declarationLineNode(node: Node): Node {
    // M60 name-anchor fold (fixture scala/declaration-name-anchoring, held RED as a named defect):
    // the contract is M59/#825 — the anchor of a declaration is the node its NAME is written on.
    // The positional walk below is exact for `class Foo` but anchors on the MODIFIER for
    // modifier-prefixed declarations (tree-sitter-scala models `opaque`/`inline` as their own named
    // child nodes: `opaque type Size` anchored at column 1, `final opaque type Guarded` at 7).
    // Read the grammar's own `name` field first — the family's answer (java/kotlin read
    // `childForFieldName("name")`) — and keep the walk as the fallback for nodes without one.
    const nameNode = node.childForFieldName?.("name")
    if (nameNode) return nameNode
    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (!c) continue
      if (c.type === "annotation" || c.type === "modifiers" || c.type === "opaque_modifier" || c.type === "inline_modifier") continue
      // M59 (#825) / F6: tree-sitter-scala's comment nodes are `comment` and
      // `block_comment` — `line_comment` does not exist in that grammar (the
      // wasm node-type table is the check), so it was dead code.
      if (c.type === "comment" || c.type === "block_comment") continue
      return c
    }
    return node
  }

  private getVisibility(node: Node): string {
    let modifiersNode: Node | null = null
    for (let i = 0; i < node.childCount; i++) {
      const c = node.child(i)
      if (c && c.type === "modifiers") {
        modifiersNode = c
        break
      }
    }
    if (modifiersNode) {
      for (let i = 0; i < modifiersNode.childCount; i++) {
        const mod = modifiersNode.child(i)
        if (mod && mod.type === "access_modifier") {
          // `private[effect]` / `protected[pkg]` SCOPE qualifiers are NOT a
          // hard private: a qualified private is visible (and overridable)
          // within its scope — ScalaD-C (two-corpus wave 2026-09): IO.tag is
          // `private[effect]` and its 26 inner IO subclasses implement it
          // keywordless. Modeled as package-scoped so it is never exported
          // but still inheritable. Bare private stays private.
          if (mod.text.includes("[")) return "package"
          const inner = mod.child(0)
          if (inner && (inner.type === "private" || inner.type === "protected")) return inner.type
        }
        if (mod && (mod.type === "private" || mod.type === "protected")) return mod.type
      }
    }
    return "public"
  }

  private isPublic(node: Node): boolean {
    return this.getVisibility(node) === "public"
  }

  private isCaseClass(node: Node): boolean {
    for (let i = 0; i < node.childCount; i++) {
      const c = node.child(i)
      if (c && c.type === "case") return true
    }
    return false
  }

  /**
   * ScalaDoc extraction: a multiline_comment starting with '/**' immediately
   * preceding the declaration (previous sibling). Mirrors the kotlin KDoc
   * approach; previously scala symbols carried NO comments at all.
   */
  private extractScalaDoc(node: Node): string | undefined {
    // KAD2 twin (M37 #597 sweep): dead `sibling === node` stop leaked the
    // first ScalaDoc in the file onto every doc-less declaration.
    // Strict adjacency (kotlin KAD2 contract).
    //
    // M60: this used to LOCATE its own index by scanning every named sibling
    // forward, comparing spans. The backward loop below that scan then examined
    // exactly ONE sibling before its unconditional `break` — so the whole
    // quadratic was computing the answer `previousNamedSibling` gives directly.
    // It was measured at 88% of all scala analysis time (7,792ms of 8,839ms on a
    // 2,500-definition file, profiled: ts_node__child 3.9s inside
    // extractScalaDoc), superlinear at exponent 1.53 — doubling a file's
    // definition count cost 2.89x the time. The cost is Node WRAPPER allocation:
    // web-tree-sitter does not intern nodes (`root.namedChild(0) ===
    // root.namedChild(0)` is false), so each `namedChild(i)` builds a new object.
    // The corpus consequence was tests/pos/large.scala at 156s, 30x worse per
    // byte than the next-worst large file, against a 317-byte median of 2.7ms.
    const sibling = node.previousNamedSibling
    // scala grammar types doc comments as block_comment (kotlin uses
    // multiline_comment - each grammar names them differently)
    if (sibling && sibling.type === "block_comment" && sibling.text.startsWith("/**")) return sibling.text
    return undefined
  }

  /**
   * Generic type-parameter extraction from type_parameters nodes
   * (`class Store[T]`, `def map[R](...)`). Previously scala symbols carried
   * NO generic information at all - silent absence (M14 #383 fix).
   */
  private extractScalaTypeParameters(node: Node): string[] {
    const tpNode = node.namedChildren.find((c: any) => c.type === "type_parameters")
    if (!tpNode) return []
    const out: string[] = []
    for (let i = 0; i < tpNode.namedChildCount; i++) {            const c = tpNode.namedChild(i)
            if (c && this.isTypeishNodeName(c.type)) {
        out.push(c.text.trim())
      }
    }
    return out
  }

  /**
   * SDJ-15 (2026-11-29): PUBLISH THE TYPE PARAMETERS AS SYMBOLS — a binding that edges already name.
   *
   * ## The defect, measured
   *
   * `references` is this lane's largest non-resolved block (322,518 edges / 70,275 resolved on the
   * committed instrument). A full-dump census on the cats-effect population
   * (`validation/m14/measurements/scala-references-census-cats-effect-2026-11-29.txt`, 14,600
   * non-resolved rows) decomposes it, and the largest single class is a target SHAPED LIKE A SCALA
   * TYPE PARAMETER: **4,019 rows, 27.5%** — `F` 1,271, `A` 1,229, `B` 454, `E` 371, `G` 161, `R` 122.
   *
   * A Scala type parameter is a DECLARATION (SLS 4.4 / 5.2.1), but until this method it was recorded
   * only as a STRING in `symbol.metadata.typeParameters` — while the declared-type walk emitted
   * `references` edges to those very strings. The declaration existed as metadata and every edge
   * naming it pointed at nothing that could ever resolve.
   *
   * Offline proof (`script/m14/tmp/scala-typeparam-probe.ts`, one synthetic file, no corpus walk):
   * six type parameters declared, nine symbols published and **ZERO of them a type parameter**, while
   * **10 of the 12** `references` edges in that file name one.
   *
   * ## Why this is a copy and not an invention
   *
   * Java fixed exactly this and the remedy is shipped: `emitJavaTypeParameterSymbols`
   * (`real-java-analyzer.ts:6885`), whose own comment records the measurement (9,780 `type_parameter`
   * nodes over 1,543 files; 1,588 `references` rows naming a declaration that existed nowhere,
   * `V` 815 / `K` 773). Three of its decisions are followed here VERBATIM because each one was forced
   * by a measurement on the other side of the JVM:
   *
   *   1. **THE NAME STAYS BARE.** The edges already spell `A`; publishing `Box.A` would leave every
   *      one of them unresolved again — the very defect being fixed. The cost is honest and recorded:
   *      a class type parameter and a method type parameter sharing a spelling in one file are two
   *      symbols with one name, and the store's name resolution picks one. Both declarations are real.
   *   2. **The range is the VARIABLE's own line**, never the declaration's, so a symbol and the
   *      `contains` edge that names it cannot disagree (M59 #825's rule, applied to position).
   *   3. **`ownerName` is set**, so these reach the `contains` post-pass like any member and never
   *      reach the `exports[]` channel — a type variable is not an importable top-level unit.
   *
   * ## The scala NODE SHAPE, probe-verified against the pinned wasm
   *
   * `script/m14/tmp/scala-tp-shape.ts` — and it is NOT java's shape, which is why this is a separate
   * reader rather than a shared helper. A scala `type_parameters` is a FLAT list where each parameter
   * is one of:
   *
   *     identifier                      `A`            (the common case)
   *     covariant_type_parameter        `+C`   -> identifier
   *     contravariant_type_parameter    `-T`   -> identifier
   *     covariant_type_parameter        `+CC[X]` -> [identifier, type_parameters, upper_bound]
   *
   * and a BOUND is a SIBLING that follows the parameter it constrains, not a child of it:
   * `upper_bound` (`<: AnyRef`), `lower_bound` (`>: Null`), `context_bound` (`: Ordering` — several
   * per parameter). So the reader walks the flat list, takes each parameter's own identifier, and
   * attaches the bound siblings that follow it up to the next parameter. `<: AnyRef` naming `AnyRef`
   * is a DIFFERENT fact (a type reference) and the existing declared-type walk already publishes it;
   * this method only records the bound text as metadata.
   *
   * ## What it deliberately does NOT do
   *
   * It publishes no `higher_kinded` marker and no variance flag beyond metadata, because nothing
   * consumes them yet and an unpinned payload field is a claim nobody can falsify.
   */
  private emitScalaTypeParameterSymbols(
    declNode: Node,
    ownerName: string,
    ownerKind: ASTEngine.SymbolKind,
    declaredOn: string,
    symbols: ASTEngine.UniversalSymbol[],
  ): void {
    const tpNode = declNode.namedChildren.find((c: any) => c.type === "type_parameters")
    if (!tpNode) return
    const PARAM_WRAPPERS: ReadonlySet<string> = new Set([
      "covariant_type_parameter",
      "contravariant_type_parameter",
    ])
    const BOUND_TYPES: ReadonlySet<string> = new Set(["upper_bound", "lower_bound", "context_bound"])
    // The name node of a parameter: the wrapper's own identifier child, or the flat identifier.
    const nameNodeOf = (c: any): Node | null => {
      if (c.type === "identifier") return c
      if (PARAM_WRAPPERS.has(c.type)) {
        for (let i = 0; i < c.namedChildCount; i++) {
          const x = c.namedChild(i)
          if (x && x.type === "identifier") return x
        }
      }
      return null
    }
    let order = 0
    let boundText: string[] = []
    const flush = (): void => {
      if (boundText.length === 0) return
      // Attached to the MOST RECENTLY emitted parameter — the caller owns that symbol.
      const last = symbols[symbols.length - 1]
      if (last && last.metadata?.isTypeParameter && String(last.ownerName ?? "") === ownerName) {
        last.metadata.bound = boundText.join(" ")
      }
      boundText = []
    }
    for (let i = 0; i < tpNode.namedChildCount; i++) {
      const c = tpNode.namedChild(i)
      if (!c) continue
      if (BOUND_TYPES.has(c.type)) {
        boundText.push(c.text)
        continue
      }
      const nameNode = nameNodeOf(c)
      if (!nameNode) continue
      const tpName = nameNode.text
      if (!tpName) continue
      flush()
      symbols.push({
        name: tpName,
        kind: ASTEngine.SymbolKind.Type,
        // THE VARIABLE'S OWN LINE (decision 2) — the same rule java states at :6909.
        range: {
          startLine: nameNode.startPosition.row + 1,
          startColumn: nameNode.startPosition.column + 1,
          endLine: nameNode.endPosition.row + 1,
          endColumn: nameNode.endPosition.column + 1,
          startIndex: nameNode.startIndex,
          endIndex: nameNode.endIndex,
        },
        parent: ownerName || undefined,
        ownerName: ownerName || undefined,
        ownerKind,
        // A qualifier is part of the GRAPH identity and must not collide with a real
        // declaration of the same bare name in the same file.
        id: `${ownerName ? ownerName + "." : ""}${tpName}`,
        metadata: {
          nodeType: c.type,
          isTypeParameter: true,
          declaredOn,
          declarationOrder: order++,
          // `+C` / `-T` is syntax on the BINDING, so it is recorded rather than stripped:
          // the NAME is the identifier (bare), the variance is this field.
          ...(PARAM_WRAPPERS.has(c.type)
            ? { variance: c.type === "covariant_type_parameter" ? "covariant" : "contravariant" }
            : {}),
        },
      })
    }
    flush()
  }

  private buildScalaCallPath(fnNode: Node): string {
    const parts: string[] = []
    let cur: Node | null = fnNode
    while (cur) {
      if (cur.type === "field_expression") {
        parts.unshift(cur.namedChild(cur.namedChildCount - 1)?.text ?? "")
        cur = cur.namedChild(0)
      } else if (cur.type === "call_expression") {
        cur = cur.namedChild(0) // descend into the called function: drop argument text
      } else {
        parts.unshift(cur.text)
        break
      }
    }
    return parts.filter(Boolean).join(".")
  }

  /**
   * Per-function cyclomatic complexity (1 + decision points) - java/kotlin
   * parity (M14 #301 prerequisite).
   */
  private calculateScalaFunctionComplexity(node: Node): number {
    let complexity = 1
    const stack: Node[] = [node]
    while (stack.length > 0) {
      const n = stack.pop()!
      if (
        n.type === "if_expression" ||
        n.type === "while_expression" ||
        n.type === "do_while_expression" ||
        n.type === "for_expression"
      ) {
        complexity++
      } else if (n.type === "case_clause") {
        // SCD10 family parity: ARMS are the decisions (java counts
        // switch_block_statement_group not switch_statement; kotlin counts
        // when_entry not when_expression). Match arms AND catch arms are
        // case_clause nodes; wrappers (match_expression/try_expression/
        // catch_clause) are deliberately NOT counted — that double-counts.
        complexity++
      } else if (n.type === "infix_expression") {
        // Short-circuit operators are decision points (family contract).
        // Previously never counted on scala.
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

  /**
   * M14 #299 - evidence-tier classification for EVERY emitted relationship.
   * Tiers: structural (grammar clauses, conf 1.0) | usage_contextual (calls,
   * field access, companion-apply idioms) | import_based | reference_qualified
   * | inferred (sub-1.0 resolutions). Applied centrally at end of analyze()
   * so no emission site can forget it.
   */
  /**
   * Declared-type reference graph (M14). References edges from the enclosing
   * function/class to every named type in a declaration position. Scala's
   * @throws[IO] annotation parses as generic_type("throws", [IO]) — the
   * "throws" name is skipped, its arguments become throws_type edges.
   */
  private collectDeclaredTypeRefs(
    rootNode: Node,
    relationships: ASTEngine.UniversalRelationship[],
    declaredSymbols: ASTEngine.UniversalSymbol[] = [],
  ): void {
    const emitted = new Set<string>()
    // R7: the names THIS FILE declares. Used only to decide the wildcard type
    // names below, and the rule is deliberately narrow — see the guard in
    // collectTypeNames. Measured: 49 `references X -> ?` endpoints on the
    // 9,353-file corpus whose emitting file declares no `?`
    // (script/m14/tmp/scala-ontology-census.ts, R7 undeclared column), against
    // 16 that DO declare one (`type ?[A]`, test/files/neg/qmark-deprecated.scala,
    // where `?` is a real class symbol and its references are correct).
    const declaredNames = new Set<string>()
    for (const s of declaredSymbols) if (s?.name) declaredNames.add(stripScalaQuoting(String(s.name)))

    // M59 (#825, second half): a type name is stamped with the line of the
    // NODE THAT CARRIES THE NAME, not with the line its enclosing type
    // expression happens to start on. `type Shape[T] = Shape.Cases[(\n
    //   Shape.Case[Cons[T], (T, Lst[T])],\n  Shape.Case[Nil.type, Unit]\n)]`
    // names Cons/Lst/Unit on lines 2-4 of that expression; stamping the root's
    // line put all of them on the `type` line, which fails the oracle against
    // the source (9 of 13 remaining scala failures on a 60-file sample). The
    // call-site half of the same defect was fixed in this round too: the line
    // belongs to the name, never to the construct that contains it.
    const collectTypeNames = (n: Node, out: Array<{ name: string; line: number }>): void => {
      const push = (name0: string): void => {
        // M60/S15: quoting is not part of a NAME, on the TYPE-NAME path too. A
        // backticked type is written that way precisely because the bare spelling
        // is not a legal identifier — `library/src/scala/runtime/$throws.scala`
        // declares `type `$throws` = Throwable`, and the edge published the target
        // "`$throws`", which no reference can spell. Same rule and same helper as
        // createSymbol (M60 #924), handleImport (S7) and collectExpressionUses (S13);
        // this was the last of the sites that built a published name from raw node
        // text. Measured 2 rows on a 2000-file scala3 draw.
        const name = stripScalaQuoting(name0)
        if (!name || name === "throws") return
        // SCALA4 (R7): a WILDCARD is not a type name. `Class[?]` and `Class[_]` parse
        // as generic_type > type_arguments > type_identifier("?" / "_"), so the walk
        // below reached the wildcard and published it as a referenced TYPE. Measured
        // over the whole corpus through production parseFile (18,965 files):
        //
        //   compiler/src/dotty/tools/dotc/config/Properties.scala:24
        //       protected def pickJarBasedOn: Class[?]     -> references `?`
        //   library/src/scala/collection/ArrayOps.scala:1037, 1236
        //   compiler/src/dotty/tools/backend/sjs/JSCodeGen.scala:1239, 1457
        //
        // 878 `references` endpoints were a placeholder literal resolving to NO symbol
        // this run published — 874 spelled `?`, and every one of them named nothing.
        // An endpoint that names nothing cannot be resolved, hovered or followed, so
        // the edge is the same class rule R7 bans, reached by a route nobody had walked:
        // not by inventing a name but by MISTAKING the wildcard for one. SCALA3 closed
        // the same class for `exports` (`export p.{x => _, _}` publishing `*`).
        //
        // THE FIX IS POSITIONAL, and the corpus says why. 17 other `?` targets DO
        // resolve, because `def ?` is a legal Scala predicate — and they arrive through
        // `method_value` (a capitalized receiver, a field_expression), NOT through a
        // type position. 193 `*` targets also resolve: `def *(x: Byte): Int` is
        // declared six times over in library/src/scala/Char.scala. A literal ban here
        // would delete 210 real edges; refusing the wildcard only where it IS a
        // wildcard cannot. Enumerated, not pattern-matched, because each spelling was
        // checked against what the grammar can put in a type position.
        //
        // BUG (fixture scala/qmark-declared-is-a-name, RESOLVED 2026-10-19): this
        // unconditional reject made the per-file guard in the type_identifier branch
        // DEAD CODE, so a file that DECLARES `type ?[A]` (legal Scala 3) lost its real
        // `references -> ?` edges. The narrow rule lives in that branch: `?`/`_` are
        // refused only where the node is a WILDCARD and the file declares no such name
        // (SCALA4/R7's corpus measurements stand; only the redundant blanket ban goes).
        if (out.some((x) => x.name === name)) return
        out.push({ name, line: n.startPosition.row + 1 })
      }
      if (n.type === "type_identifier") {
        // R7 (measured: 6 endpoints over the whole 9,353-file corpus —
        // script/m14/tmp/scala-placeholder-fragment-probe.ts). A Scala 3
        // PLACEHOLDER type is not a name: `val fnMinusPlus1: -_ => +_` means
        // `Function1[-_, +_]`, and the pinned grammar splits each half into the
        // operator character plus a wildcard:
        //
        //   infix_type "-_ => +_"
        //     infix_type "-_ =>"
        //       type_identifier "-"        <- read as a TYPE NAME
        //       identifier "_"
        //       type_identifier "=>"
        //     operator_identifier "+"
        //     wildcard "_"
        //
        // so reading every `type_identifier` published `references Test -> -`,
        // a type no file declares (the file declares `-_`, at line 4, in
        // ESCAPED form). Three sites on the corpus, in
        // test/files/pos/variant-placeholders-future.scala and its neg twin,
        // for `-`, `+` and the `*` of `-_*`.
        //
        // It is a FRAGMENT, not a name: the published endpoint is a substring of
        // what the source spells. A corpus-wide name lookup cannot see this —
        // `-` and `+` ARE declared elsewhere in the corpus as operator methods
        // (`def -(x: Byte): Double`, src/library/scala/Double.scala:149) — so
        // the instrument that finds it asks whether the endpoint is a whole token
        // at the line the edge points at.
        //
        // R7's rule is the honest state: ABSENCE, not a string. Note what is
        // NOT touched: the ESCAPED `-_` is a real type alias, parses as ONE
        // backticked identifier with no wildcard sibling, and keeps its edge.
        if (this.isScalaPlaceholderFragment(n)) return
        // R7, third measurement (49 endpoints over the corpus; the census's R7
        // undeclared column, every one of them `?`). `Map[? <: AnyRef, ? >: Null]`
        // (test/files/neg/wildcards-future.scala:6) is Scala 3's WILDCARD
        // VARIABLE syntax: `?` alone means an inferred type and `? >: Null` a
        // bound on one. The grammar spells both as a bare `type_identifier "?"`,
        // which is indistinguishable from the legal Scala 3 type name `?` —
        // `class ?`, `type ?[A]` — so no amount of reading the NODE settles it.
        //
        // What settles it is the FILE: a name is a name here if this file
        // declares it. So the guard is stated over the two characters that are
        // wildcards in some position and a declared type name in another, and
        // only when this file declares neither. `=:=` and `<:<` are NOT in the
        // set: they are real external types (src/library/scala/typeConstraints.scala:205
        // declares `sealed abstract class =:=[From, To]`), and a rule broad
        // enough to suppress them would trade 49 fabrications for a larger loss
        // of true edges — measured: 26 `references -> =:=` sites in
        // src/library/scala/jdk/FunctionExtensions.scala that resolve to a type
        // this repository declares elsewhere.
        const bare = stripScalaQuoting(n.text)
        if ((bare === "?" || bare === "_") && !declaredNames.has(bare)) return
        // SDJ-17 (2026-11-29): `*` IS THE THIRD SPELLING OF THE SAME WILDCARD, and it was left
        // out on a measurement that stopped one case short.
        //
        // THE OLD REASONING, quoted so its error is visible: "193 `*` targets also resolve:
        // `def *(x: Byte): Int` is declared six times over in library/src/scala/Char.scala. A
        // literal ban here would delete 210 real edges". That is true of METHOD-NAMED `*`, which
        // arrives through a `method_value`/`field_expression` position and never reaches THIS
        // branch. It is NOT true of `*` in a TYPE position, which is the KIND-PROJECTOR
        // type-lambda placeholder and names nothing at all.
        //
        // MEASURED on cats-effect, whole project (462 files), from the gate's own dump
        // (`validation/m14/measurements/scala-refs-classC-cats-effect-2026-11-29.txt`):
        // **230 `references` rows have the target `*` and the project declares `*` NOWHERE**
        // (projectDecls(*)=0). Every one is a type position such as
        // `Kleisli[F, B, *] ~> F` (Resource.scala:243), `Outcome[Resource[F, *], Throwable, A]`
        // (:594) — 30 in Resource.scala alone, across 6+ files. The pinned grammar parses the
        // placeholder as a bare `type_identifier "*"` (probe: script/m14/tmp/scala-star-shape.ts),
        // NOT as a `wildcard`, so neither `isScalaPlaceholderFragment` nor the `restype` walk
        // ever sees it.
        //
        // THE GUARD IS THE `?`/`_` GUARD, unchanged in SHAPE and in SAFETY: refuse only when this
        // FILE declares no such name. A file that declares `def *(...)` or `type *` keeps its
        // edges, exactly as a file declaring `type ?[A]` does — which is why the earlier blanket
        // ban on `?` was itself a defect (fixture scala/qmark-declared-is-a-name). `*` is the one
        // spelling of the three whose METHOD form is common enough to have been mistaken for its
        // only form.
        if (bare === "*" && !declaredNames.has(bare)) return
        push(n.text)
        return
      }
      // S1.11 (M49 #715): `stable_type_identifier` — dotted/qualified types
      // (js.Object, scala.Any, collection.mutable.Map) recursed into plain
      // `identifier` children that collectTypeNames ignored, so qualified
      // type positions emitted ZERO references. The FULL dotted text is the
      // honest target (cross-language convention: kotlin/java keep dotted).
      if (n.type === "stable_type_identifier") {
        push(n.text)
        return
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) collectTypeNames(c, out)
      }
    }

    const resolveSource = (start: Node): string => {
      let p: Node | null = start.type === "function_definition" || start.type === "function_declaration"
        ? start
        : start.parent
      while (p) {
        if (p.type === "function_definition" || p.type === "function_declaration") {
          const name = this.scalaDeclaredNameOf(p)
          if (name) return name
        }
        if (p.type === "class_definition" || p.type === "object_definition" || p.type === "trait_definition" || p.type === "enum_definition") {
          const name = this.scalaDeclaredNameOf(p)
          if (name) return name
        }
        p = p.parent
      }
      // S1.7 (M49 #715): ONE top-level sentinel — "(script)" everywhere
      // (calls/instantiates/throws/refs/imports). The old split left the
      // file root as three disconnected graph nodes.
      return "(script)"
    }

    const emit = (decl: Node, roots: Node[], kind: string, relType = "declared_type", sourceOverride?: string, leafOnly = false): void => {
      const source = sourceOverride ?? resolveSource(decl)
      for (const r of roots) {
        if (!r) continue
        const names: Array<{ name: string; line: number }> = []
        collectTypeNames(r, names)
        for (const { name: raw, line: nameLine } of names) {
          // S1.11-merge: the G6 recorded contract (derives-refs fixture) is
          // LEAF targets for derives clauses ("scala.util.hashing.Hashing"
          // references Hashing — the family lastSegment convention); type
          // POSITIONS (val/param/return/given) keep the full dotted form per
          // the M14.1 cross-language convention. surface-specific, recorded.
          const t = leafOnly ? (raw.includes(".") ? raw.slice(raw.lastIndexOf(".") + 1) : raw) : raw
          if (!t) continue
          const key = `${source}|${t}|${kind}`
          if (emitted.has(key)) continue
          emitted.add(key)
          relationships.push({
            source,
            target: t,
            type: ASTEngine.RelationshipType.References,
            confidence: 0.95,
            // M59 (#825): a type reference occurs where the type is NAMED, so
            // the line is the type node's own — this one site covers
            // declared_type / return_type / pattern_type / type_alias /
            // cast_target / instanceof_check / given_type / tuple_type /
            // annotation_type, which together were 1,129 line-less edges on a
            // 60-file scala sample. Note what it is NOT: the declaration's line.
            // `def f: Map[K, V]` written over several lines references Map on
            // the line Map is written on. `nameLine` (not `r`'s start) is what
            // makes that true when the type expression itself is multi-line.
            line_number: nameLine,
            metadata: { relationshipType: relType, declaredOn: decl.type },
          })
        }
      }
    }

    const walk = (n: Node): void => {
      switch (n.type) {
        case "given_definition": {
          // SCD12: `given Ordering[Int] with {}` / `given od: Ordering[Int]` —
          // the given's type clause references the type it PROVIDES. The
          // generic_type/type_identifier child IS that clause (the named
          // identifier child, when present, is the given's own name —
          // excluded). Previously givens emitted zero type references.
          // S1.11: stable_type_identifier joins (qualified given types).
          const roots: Node[] = []
          for (let i = 0; i < n.namedChildCount; i++) {
            const c = n.namedChild(i)
            if (c && this.isTypePositionNode(c.type)) roots.push(c)
          }
          if (roots.length) emit(n, roots, "given_definition", "given_type")
          break
        }
        case "class_parameter":
        case "parameter": {
          emit(n, [n], n.type)
          break
        }
        case "val_definition":
        case "var_definition":
        case "val_declaration":
        case "var_declaration": {
          // SCD9 joins: abstract val/var declarations now emit symbols, so
          // their type clauses must emit refs too (trait Service { val name:
          // String } references String — previously invisible). Same type
          // child shapes as the definition forms.
          // Type clause = direct type children. The name identifier precedes
          // the type in this grammar, so no positional break; initializers
          // are call_expression/literal children and never match type nodes.
          // S1.11: stable_type_identifier (js.Object) is a type child too —
          // `val x: js.Object` emitted zero refs without it.
          const roots: Node[] = []
          for (let i = 0; i < n.namedChildCount; i++) {
            const c = n.namedChild(i)
            if (c && this.isTypePositionNode(c.type)) roots.push(c)
          }
          if (roots.length) emit(n, roots, n.type)
          break
        }
        case "annotation": {
          // @throws[IO] — see function_definition note.
          const gt = this.findChild(n, "generic_type")
          if (gt && gt.namedChild(0)?.text === "throws") {
            const argsNode = this.findChild(gt, "type_arguments")
            if (argsNode) emit(n, [argsNode], "throws_annotation", "throws_type")
          }
          break
        }
        case "function_definition":
        case "function_declaration": {
          let sawParams = false
          // S1.12: is there a parameters clause at all? A parameterless def
          // (`def size: Int`) has none — its type child IS the return type.
          const hasParamsClause = !!this.findChild(n, "parameters")
          for (let i = 0; i < n.namedChildCount; i++) {
            const c = n.namedChild(i)
            if (!c) continue
            if (c.type === "parameters") { sawParams = true; continue }
            // M14 #419 G5: tuple_type (and other *_type forms) in RETURN
            // position — def pair(): (Int, String) references Int and String.
            // M14.0.F6: "functional_type" was a dead literal — the pinned
            // tree-sitter-scala grammar names arrow types "function_type"
            // (probe-verified 2026-09: def pair(): (Int, String) => Int). It
            // was added here once and could never fire, silently dropping
            // arrow-type return references.
            // S1.12 (M49 #715): a PARAMETERLESS def (`def size: Int`) never
            // sets sawParams, so its return type was labeled annotation_type
            // / declared_type — invisible to return-filtered consumers. A
            // type child AFTER an empty-but-present parameter list is still a
            // return; a type child with NO parameters clause at all in a
            // FUNCTION is the parameterless return form.
            if (c.type === "generic_type" || c.type === "type_identifier" || c.type === "function_type" || c.type === "tuple_type" || c.type === "stable_type_identifier") {
              // @throws[IO] annotation type parses as generic_type("throws",
              // [IO]) and appears BEFORE parameters; skip "throws" itself,
              // emit its arguments as throws_type edges.
              if (!sawParams && c.namedChild(0)?.text === "throws") {
                const argsNode = this.findChild(c, "type_arguments")
                if (argsNode) emit(n, [argsNode], "throws_annotation", "throws_type")
                continue
              }
              // M14 #419 G5: tuple_type return refs carry declaredOn tuple_type
              // so the mutant pins the fix precisely.
              emit(n, [c], c.type === "tuple_type" ? "tuple_type" : ((sawParams || !hasParamsClause) ? "return_type" : "annotation_type"), sawParams || !hasParamsClause ? "return_type" : "declared_type")
            }
          }
          break
        }
        case "call_expression": {
          // x.asInstanceOf[T] / o.isInstanceOf[T] (call-shaped parses)
          const fn = n.childForFieldName?.("function")
          const fnText = fn ? fn.text : ""
          if (fnText.endsWith("asInstanceOf") || fnText.endsWith("isInstanceOf")) {
            const args = n.childForFieldName?.("arguments") || this.findChild(n, "type_arguments")
            if (args) emit(n, [args], fnText.endsWith("asInstanceOf") ? "cast_target" : "instanceof_check")
          }
          break
        }
        case "generic_function": {
          // x.asInstanceOf[T] / o.isInstanceOf[T] parse as generic_function
          // (field_expression + type_arguments), not call_expression.
          const fe = this.findChild(n, "field_expression")
          const tail = fe ? (fe.namedChild(fe.namedChildCount - 1)?.text ?? "") : ""
          if (tail === "asInstanceOf" || tail === "isInstanceOf") {
            const args = this.findChild(n, "type_arguments")
            if (args) emit(n, [args], tail === "asInstanceOf" ? "cast_target" : "instanceof_check", tail === "asInstanceOf" ? "cast_target" : "instanceof_check")
          }
          break
        }
        case "typed_pattern": {
          // M14 #419 G2: case p: Point — the pattern type is the LAST named
          // child (type_identifier / type form). Previously pattern types
          // were invisible; only the case-class param types emitted refs.
          const last = n.namedChild(n.namedChildCount - 1)
          if (last) emit(n, [last], "typed_pattern", "pattern_type")
          break
        }
        case "case_class_pattern": {
          // M14 #419 G2: case Point(a, b) — the constructor type is the
          // FIRST named child (type_identifier).
          const first = n.namedChild(0)
          if (first) emit(n, [first], "case_class_pattern", "pattern_type")
          break
        }
        case "derives_clause": {
          // M14 #419 G6: derives Show, Hashing — the clause references the
          // derived typeclasses; source is the enclosing declaration.
          // S1.11-merge: leafOnly — the G6 recorded contract pins LEAF
          // targets for qualified derives (see emit()).
          emit(n, [n], "derives_clause", "derives_type", undefined, true)
          break
        }
        case "type_definition": {
          // M14 #419 G7: type Fn = (Int) => String — the alias references
          // its RHS types; source is the ALIAS name itself (not the
          // enclosing declaration). The alias's own type parameters are
          // bindings, not references.
          const tName = this.findChild(n, "type_identifier") ?? this.findChild(n, "identifier")
          if (tName) {
            const rhs: Node[] = []
            for (let i = 0; i < n.namedChildCount; i++) {
              const c = n.namedChild(i)
              if (c && c !== tName && c.type !== "type_parameters") rhs.push(c)
            }
            emit(n, rhs, "type_definition", "type_alias", tName.text)
          }
          break
        }
        case "self_type": {
          // M14 #419 G9: self: Service => — the self type is the LAST named
          // child; source is the enclosing trait/class.
          const last = n.namedChild(n.namedChildCount - 1)
          if (last) emit(n, [last], "self_type", "self_type")
          // ─────────────────────────────────────────────────────────────────────
          // SCALA-IMPL-1 — THE SELF-TYPE IS SCALA'S CONFORMANCE-WITHOUT-COMPOSITION,
          // AND IT IS THE `implements` ROW THE LANE WAS MEASURED OWING.
          //
          // THE FALSIFIER FIRED, AND IT FIRED WITH A COUNT. The fleet MIXIN RULING
          // (2026-10-19, option (b)) ruled `implements` NOT-APPLICABLE for scala with
          // the falsifier: "a Scala construct that declares conformance WITH NO
          // COMPOSITION semantics", and it named the self-type `this: T =>` in the same
          // sentence without MEASURING it. Measured over the whole admitted population
          // (script/m14/scala-construct-census.ts → validation/m14/measurements/
          // scala-construct-census.json): 1,017 self_type sites in 636 files, of which
          // 671 carry a required type after the ":".
          //
          // ⇒ THE LADDER'S RUNG IS R3, NOT A RUING: the construct is ALREADY EXPRESSIBLE
          // in the WIRED grammar (`self_type` is a NAMED node type of the pinned build,
          // sha256 393cc91ba940440f598a2102cddd6fee92217096cedaef7f793392598f0c9917,
          // 189 named of 455 ids — validation/m14/measurements/scala-grammar-inventory.json)
          // and the ANALYZER could not READ it as a conformance. No grammar change is
          // needed or taken; the relation's SEMANTICS decide, not the node type's absence.
          //
          // THE ROW: source = the type that DECLARES the conformance, target = the type it
          // REQUIRES. `trait Service { this: Logging => }` says Service can only exist as
          // part of something that IS a Logging — a conformance with NO supertype position
          // and NO mixin composition, which is exactly what `implements` credits and what
          // `extends`/`mixes_in` do NOT.
          //
          // THE INFORMATION TEST IS APPLIED, and the corpus decides it: `transparent trait
          // Pure extends Any: this: Pure =>` (library/src/scala/caps/Pure.scala:19-20)
          // names ITSELF, and a Pure -> Pure row carries no information, so it is not
          // published. The same rule refuses the language's own self-references.
          //
          // THE `references` EDGE ABOVE IS NOT TOUCHED. It is a DIFFERENT fact — the
          // required type is NAMED — and it is a pinned contract
          // (validation/m14/fixtures/scala/self-type-ref.expectation.json). The
          // conformance is an ADDITIONAL relation, not a replacement.
          // SCALA-IMPL-EMIT-BLOCK:BEGIN — the removal boundary for the RED PROOF
          // (script/m14/scala-implements-red-proof.ts). The proof removes EXACTLY this block
          // from a COPY of this file, runs the copy over the fixture, and prints the
          // `implements` rows it publishes. Before the block: 0. After it: 6. A RED PROOF
          // that needs a git round-trip is a proof nobody can re-run while other lanes
          // work in the same checkout — and this checkout is SHARED.
          const required = this.selfTypeRequiredTypeNames(n)
          if (required.length > 0) {
            const src = resolveSource(n)
            for (const { name: rname, line: rline } of required) {
              if (!rname) continue
              // THE INFORMATION TEST — an X -> X row carries no information. Compared on
              // the LEAF, because a qualified spelling of the same type is still itself.
              const leaf = rname.includes(".") ? rname.slice(rname.lastIndexOf(".") + 1) : rname
              if (rname === src || leaf === src) continue
              const ikey = `implements|${src}|${rname}`
              if (emitted.has(ikey)) continue
              emitted.add(ikey)
              relationships.push({
                source: src,
                target: rname,
                type: ASTEngine.RelationshipType.Implements,
                // S1.4: an explicit conformance requirement is 1.0 — the construct says so.
                confidence: 1.0,
                // M59 (#825): the NAME's own line, not the declaration's.
                line_number: rline,
                metadata: { relationshipType: "self_type", isSelfType: true },
              })
            }
          }
          // SCALA-IMPL-EMIT-BLOCK:END
          break
        }
        case "field_expression": {
          // M14 #419 G3: Foo.bar method values — a field_expression whose
          // receiver is a CAPITALIZED identifier is a type-qualified member
          // handle and references the type. Call positions (the function of
          // a call_expression, e.g. xs.map) are skipped — the call edge
          // carries them; lowercase receivers (h.value) are Uses (G8, in
          // collectExpressionUses). Package paths (com.foo.bar) start
          // lowercase and never match.
          const isCallFn = n.parent && n.parent.type === "call_expression" && n.parent.childForFieldName?.("function")?.id === n.id
          if (!isCallFn) {
            const recv = this.leftmostIdentifier(n)
            // The receiver is an `identifier` (Foo), NOT a type_identifier,
            // so the emit helper's collectTypeNames would never see it — push
            // the edge directly.
            if (recv && recv.text.length > 0 && recv.text.charCodeAt(0) >= 65 && recv.text.charCodeAt(0) <= 90) {
              const source = resolveSource(n)
              const key = `${source}|${recv.text}|field_expression`
              if (!emitted.has(key)) {
                emitted.add(key)
                relationships.push({
                  source,
                  target: recv.text,
                  type: ASTEngine.RelationshipType.References,
                  confidence: 0.95,
                  // M59 (#825): the referenced type is named by the receiver.
                  line_number: recv.startPosition.row + 1,
                  metadata: { relationshipType: "method_value", declaredOn: "field_expression" },
                })
              }
            }
          }
          break
        }
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) walk(c)
      }
    }
    walk(rootNode)
  }

  /**
   * M14 #419 G4/G8: expression-level Uses edges.
   * - interpolated_string_expression > interpolation: s"hi $name" USES the
   *   interpolated identifier (simple $name form — the direct identifier
   *   child). The ${expr} block form is expression-use territory (scala
   *   emits no expression-level uses by design — D1/D3 boundary).
   * - field_expression (non-call position): h.value reads/writes and nullary
   *   access xs.length USE the receiver — scala had no field-access uses
   *   collector (only extension methods emitted Uses), the family gap vs
   *   java/groovy/kotlin. Receiver-only: never guess method-vs-field (D3
   *   ruling). Call positions (xs.map(...)) are skipped — the call edge
   *   carries them; capitalized receivers (Foo.bar) are References (G3,
   *   collectDeclaredTypeRefs). Deduped per (source, target).
   */
  private collectExpressionUses(rootNode: Node, relationships: ASTEngine.UniversalRelationship[]): void {
    const emitted = new Set<string>()
    const resolveSource = (start: Node | null): string => {
      let p: Node | null = start && (start.type === "function_definition" || start.type === "function_declaration")
        ? start
        : start ? start.parent : null
      while (p) {
        if (p.type === "function_definition" || p.type === "function_declaration") {
          const name = this.scalaDeclaredNameOf(p)
          if (name) return name
        }
        if (p.type === "class_definition" || p.type === "object_definition" || p.type === "trait_definition" || p.type === "enum_definition") {
          const name = this.scalaDeclaredNameOf(p)
          if (name) return name
        }
        p = p.parent
      }
      // S1.7: one top-level sentinel (see collectDeclaredTypeRefs).
      return "(script)"
    }
    const emitUse = (n: Node, target: string, nameNode?: Node): void => {
      if (!target) return
      // SCALA4 (R7): `_` is not a legal Scala identifier — it is the wildcard and the
      // placeholder, never a declaration — so an edge naming it names nothing. The
      // grammar nevertheless emits it as an `identifier`, in exactly the shapes this
      // walk reads:
      //
      //   repl/src/dotty/tools/repl/AbstractFileClassLoader.scala:86-92
      //       case s"java.$_" => super.loadClass(name)        (7 of the 8)
      //   tests/pending/run/t7715.scala:21
      //       case rx"${_} by ${I(b)}" => b
      //   project/scripts/bisect.scala:261
      //       case s"$major.$minor.$patch-$_" => …
      //
      // `interpolation` with an `identifier` child is exactly the `$name` form, and `_`
      // parses the same way as any other identifier, so the first version of this walk
      // published `uses loadClass -> _`. Measured over the whole corpus through
      // production parseFile: 8 such edges, all of them in files with ZERO parse
      // diagnostics — this is not the fuzz corpus, these are ordinary repl and build
      // scripts.
      //
      // Only `_` is refused. `*` and `?` are legal Scala method names (`def *`,
      // `def ?`) and this walk legitimately targets them; `unknown` is a legal `val`
      // name (library/test/scala/collection/IterableTest.scala:89 declares one) and
      // banning it here would delete a real edge. The literal set is enumerated
      // because each one was checked against what the language can declare.
      if (target === "_") return
      // SCD1 (JAD1/KAD1 family contract): assignment LHS is a WRITE, not a
      // read. `h.value = 5` previously emitted uses h. Both write shapes are
      // gated (probe-verified): `=` parses as assignment_expression (LHS =
      // first named child); `+=` and friends parse as infix_expression whose
      // operator_identifier text is the compound-assign op — gated ONLY for
      // that op set, because infix_expression is also the BINARY node
      // (`h.value + 1` is a read and must still emit; ==/<= must too).
      // The read side of `h.value = h.value + 1` still emits (span check
      // hits only the LHS occurrence).
      const p = n.parent
      const isCompoundAssign = p !== null && p.type === "infix_expression" && scalaOperatorIsAssignment(p.childForFieldName?.("operator")?.text ?? p.namedChild(1)?.text ?? "")
      const lhs = p && (p.type === "assignment_expression" || isCompoundAssign) ? p.namedChild(0) : null
      if (lhs && lhs.startIndex === n.startIndex && lhs.endIndex === n.endIndex) return
      const source = resolveSource(n.parent)
      const key = `${source}|${target}|uses`
      if (emitted.has(key)) return
      emitted.add(key)
      relationships.push({
        source,
        target,
        type: ASTEngine.RelationshipType.Uses,
        // M59 (#825): a read happens where the NAME is written, so the line
        // comes from the name node — not from `n`, which for a field access is
        // the receiver and would hand a multi-line chain the line it opened on
        // (the same defect class fixed for calls above). `n` is the fallback
        // only when no name node was passed.
        line_number: (nameNode ?? n).startPosition.row + 1,
        confidence: 0.9,
        metadata: { relationshipType: "expression_use" },
      })
    }
    const walk = (n: Node): void => {
      if (n.type === "interpolation") {
        const id = n.namedChild(0)
        // R7 (measured: 7 endpoints, all in test/files/neg/t5856.scala). The
        // `$name` form interpolates an IDENTIFIER, but the grammar gives the
        // same shape for a KEYWORD literal: `s"$null"`, `s"$false"`, `s"$true"`
        // all parse as interpolation > identifier, and `null`/`true`/`false` are
        // constants no declaration names. So the edge would claim
        // `Test uses null` — a symbol the file does not declare.
        //
        // It is the same rule the auxiliary-constructor fix states (a keyword
        // used where a NAME belongs is not a name), applied to the read path.
        // Measured source, scala3 test/files/neg/t5856.scala:1-10, is a
        // deliberate negative test of exactly this: `val s1 = s"$null"` through
        // `val s9 = s"$"`.
        //
        // R7, second measurement (9 endpoints over the whole corpus —
        // script/m14/tmp/scala-placeholder-fragment-probe.ts): `$_` and `${_}`
        // interpolate the WILDCARD, and `_` is never a name in any Scala
        // position. `s"\\*{$_}"` (test/files/neg/t7715.scala:10) published
        // `uses Test -> _`; `val q"type $_ = $res"`
        // (test/scalacheck/.../QuasiquoteProperties.scala:94) published
        // `uses typecheckTyp -> _`. The wildcard is spelled `_` INSIDE a longer
        // token, which is why a corpus-wide name lookup calls it legal — some
        // other file writes `val _ = readNameRef()` (AttributeUnpickler.scala:36),
        // a DISCARDING val that names nothing at all.
        //
        // `_` alone is the whole guard: it is the only wildcard that reaches this
        // path (the `?` wildcard arrives as a bare `type_identifier` in a TYPE
        // position and is handled, or not, by isScalaPlaceholderFragment), and a
        // bare `_` can never be a member name.
        if (id && id.type === "identifier" && !isKeywordUsedAsName(id.text) && id.text !== "_") emitUse(n, id.text, id)
      } else if (n.type === "field_expression") {
        const isCallFn = n.parent && n.parent.type === "call_expression" && n.parent.childForFieldName?.("function")?.id === n.id
        if (!isCallFn) {
          const recv = this.leftmostIdentifier(n)
          // M49 W15 (family-parity gate G9, the `member-read-through-receiver`
          // construct): `this.count` emitted `uses <method> -> this` — the edge
          // targeted the literal KEYWORD, which is not a symbol in the graph at
          // all, so the member read was invisible and the target was garbage.
          // Every other managed-OO analyzer targets the MEMBER here
          // (java/swift/python/dart/cpp/csharp/php/go/rust all emit
          // `<method> -> count`; probe-verified across 13 analyzers). A
          // self-receiver resolves to its member leaf; any other receiver keeps
          // the base-variable read (reading `h.value` also reads `h`).
          const isSelfReceiver = recv !== null && (recv.text === "this" || recv.text === "super")
          if (isSelfReceiver) {
            const leaf = n.childForFieldName?.("field")
            // M60/S13: quoting is not part of a NAME, on the read path as well as
            // the declaration path. `` `enum`.values `` published the read target
            // "`enum`" — a spelling no reference uses, because the only other way
            // to write that identifier is `enum` (and it is backticked precisely
            // because `enum` is a Scala 3 keyword). Same rule and same helper as
            // createSymbol (M60 #924) and handleImport (M60/S7); the read path was
            // the last one missed.
            if (leaf && leaf.text.length > 0) emitUse(n, stripScalaQuoting(leaf.text), leaf)
          } else if (recv && recv.text.length > 0 && !(recv.text.charCodeAt(0) >= 65 && recv.text.charCodeAt(0) <= 90)) {
            // Capitalized receivers are type references (G3) — never Uses.
            // The capitalisation test runs on the QUOTED text, which is the same
            // character: a backtick is not a letter, so `` `enum` `` reads as
            // lowercase and stays a read, which it is.
            emitUse(n, stripScalaQuoting(recv.text), recv)
          }
        }
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) walk(c)
      }
    }
    walk(rootNode)
  }

  /**
   * SCALA 3 RE-EXPORT CLAUSES — `export a.b.{x, y}`, `export a.b.*`,
   * `export a.b.{x => y}`.
   *
   * This is NOT the export convention. A public top-level declaration is this
   * file's OWN API; a re-export clause names something the file does not define
   * and makes it reachable under this package — a different fact, and the only
   * one of the two that is a DEPENDENCY in the graph's sense (it points at
   * another compilation unit's name).
   *
   * Node shape, measured (script/m14/tmp/scala-probe-export.ts):
   *   export a.b.{x, y}   -> (export_declaration path: (identifier) path: (identifier)
   *                                     (namespace_selectors (identifier) (identifier)))
   *   export a.b.*        -> (export_declaration path: … path: … (namespace_wildcard))
   *   export a.b.{x => y} -> (export_declaration … (namespace_selectors (arrow_renamed_identifier
   *                                                             name: (identifier) alias: (identifier))))
   *
   * The pinned grammar parses ONLY this standalone form. `export class Alpha`,
   * `export object Beta`, `export type Foo = Int` and `export def f(..)` all
   * produce an ERROR node, so the export MODIFIER spelling of the language does
   * not reach this analyzer at all — a separate limitation, recorded in the lane
   * doc, because a construct the grammar drops cannot be read by any walker over
   * it. (dotty's own sources use no re-export clause: 0 occurrences over 9,353
   * files. The emission is here because the CORPUS is one repository and the
   * construct is real — "the corpus does not use it" is not "the language cannot
   * express it", which is the distinction the ontology gate's json `exports`
   * note exists to enforce.)
   *
   * The target is the FULL re-exported path (`a.b.x`), not the bare selector,
   * because the clause's meaning is "this package now offers the name a.b.x";
   * publishing `x` alone would name a symbol the file neither declares nor
   * imports. That is the same `lastSegment` exception the derives-clause already
   * makes (emit()'s `leafOnly`, G6), stated for the same reason: a re-export is
   * written as a path.
   */
  private collectScalaReExports(rootNode: Node, relationships: ASTEngine.UniversalRelationship[]): void {
    const stack: Node[] = [rootNode]
    while (stack.length > 0) {
      const n = stack.pop()!
      if (n.type === "export_declaration") {
        const parts: string[] = []
        let wildcard = false
        for (let i = 0; i < n.childCount; i++) {
          const c = n.child(i)
          if (!c) continue
          if (c.type === "identifier") parts.push(stripScalaQuoting(c.text))
          else if (c.type === "namespace_wildcard") wildcard = true
          else if (c.type === "namespace_selectors") {
            for (let j = 0; j < c.childCount; j++) {
              const sel = c.child(j)
              if (!sel) continue
              if (sel.type === "identifier") parts.push(stripScalaQuoting(sel.text))
              else if (sel.type === "arrow_renamed_identifier") {
                // `x => y` re-exports x under the name y; the re-exported PATH
                // ends at x (what is actually offered), which is the `name:`
                // field. The ALIAS is the local binding and is not part of it.
                const nm = sel.childForFieldName?.("name") ?? sel.namedChild(0)
                if (nm) parts.push(stripScalaQuoting(nm.text))
              }
            }
          }
        }
        if (parts.length === 0) continue
        const target = parts.join(".")
        relationships.push({
          source: "(file)",
          target,
          type: ASTEngine.RelationshipType.Exports,
          confidence: 1.0,
          line_number: n.startPosition.row + 1,
          metadata: { isScalaExport: true, isScalaReExport: true, wildcard },
        })
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) stack.push(c)
      }
    }
  }

  /**
   * CERTIFY THE JVM PLATFORM TARGETS — one pass over the finished edge list, additive.
   *
   * The claim, the list and the measurements behind it are on `SCALA_JVM_PLATFORM_ROOTS` above. This
   * method is the mechanism; these are the four guards, each one forced by a measured case rather than
   * by taste:
   *
   *   1. **DOTTED ONLY.** A bare target is refused even when it IS a platform word, because a scala
   *      file can and does declare that name (`class java`, `val java`). 14 of the 117 candidate edges
   *      in the measured population are a bare `java` read; every one of them is refused here.
   *   2. **NOT A NAME THIS FILE DECLARES.** The same guard zig uses, and the second line of defence
   *      behind guard 4.
   *   3. **NO SECOND CLAIM.** An edge already certified by another mechanism keeps it.
   *   4. **NOT IN A FILE THAT WRITES IN A PLATFORM NAMESPACE.** `scala3/tests/pos/t8367.scala` declares
   *      `package java.lang` and a `class Throwable` in it; a file whose own module leads with a
   *      platform root is writing IN the namespace, so nothing it names is certified.
   *
   * RETURNS the number of edges certified, so a caller can print it — the count is not asserted here
   * because the analyzer publishes no file-level metadata key for it (adding one would change a payload
   * every fixture reader sees, for a number the gate already reports).
   */
  /**
   * SDJ-19 — CERTIFY THE BARE PLATFORM TYPE NAMES, `strict-absent`. The rule, its measurement and the
   * refusal it is NOT are on `SCALA_PLATFORM_BARE_TYPES` above; this is the mechanism.
   *
   * THE FOUR GUARDS, each one a fact rather than a preference:
   *
   *   1. **BARE ONLY.** A target with a separator is the dotted pass's business (`java.lang.String`),
   *      and letting this pass see dotted targets would double-claim the same row under two roots.
   *   2. **EXACT SPELLING IN THE CLOSED LIST.** No prefix, no case folding, no "looks like a type".
   *   3. **NO SECOND CLAIM.** An edge already certified keeps it — the same guard the dotted pass has.
   *   4. **NOT A NAME THIS FILE DECLARES.** The second line of defence behind `strict-absent`: a file
   *      that writes `class String` locally is naming ITS OWN type, and certifying it external would be
   *      wrong even though the arbiter would then fall through. Stated here so the emission is honest
   *      on its own terms rather than leaning on the arbiter to undo it.
   *
   * THE `strict-absent` MARKER IS THE SAFETY, and it is the half that makes a bare claim defensible at
   * all: the arbiter honors the claim ONLY where the run declares nothing for the target
   * (`incoming-rule.ts:2145`), so the claim CAN ONLY REPLACE AN UNRESOLVED ROW WITH A VERIFIED EXTERNAL
   * ONE — it has no direction in which it can displace a resolution. That sentence is groovy's, from
   * its identical decorates claim, and it is quoted because it is the whole argument.
   */
  private certifyScalaPlatformBareTypes(
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
  ): number {
    const bareSet = new Set(SCALA_PLATFORM_BARE_TYPES)
    const declaredHere = new Set<string>()
    for (const s of symbols) {
      if (s.name) declaredHere.add(String(s.name))
    }
    let certified = 0
    for (const rel of relationships) {
      const md = rel.metadata as Record<string, unknown> | undefined
      if (!md || typeof md !== "object") continue
      let claimed = false
      for (const k of SCALA_CLAIM_KEYS_ON_EDGE) {
        if (md[k] !== undefined) { claimed = true; break }
      }
      if (claimed) continue
      const target = String(rel.target ?? "")
      // Guard 1: a bare name has no separator. `scala.Int` is the dotted pass's question.
      if (target.length === 0 || hasQualifierSeparator(target)) continue
      // Guard 2: exact spelling in the closed list.
      if (!bareSet.has(target)) continue
      // Guard 4: this file declares it -> it is naming its own type.
      if (declaredHere.has(target)) continue
      // Literal keys, not the arbiter's exported constants: this analyzer writes every claim with the
      // literal spelling (the dotted pass above sets `md.languageNamespace`) and imports nothing from
      // script/, which is a verification tree — an analyzer that imported from the gate could drift
      // the gate's own contract into the product without anyone noticing.
      md.languageNamespace = [...SCALA_PLATFORM_BARE_TYPES]
      md.languageNamespacePolicy = "strict-absent"
      certified++
    }
    return certified
  }

  /**
   * SDJ-21 (2026-12-13): THE `scala-stdlib` EXTERNAL DISPOSITION — `isExternalTarget` ON THE RELATIONSHIP.
   *
   * ## The measured defect this closes
   *
   * The scala store (`.tmp-small-langs/bb-data-scala`, 281 files, `complete`) holds **4,962 GAP rows**
   * — rows whose `target_symbol_id` is NULL and which carry no `bindingPolicy`, no `isExternalTarget`
   * and no `externalReason`. The lane's own P1 census attributes 96% of them to the standard library,
   * but **`target_basis` is a generated column that tests exactly `$.isExternalTarget`**
   * (`schema-ddl.ts:139`), so an unmeasured, unflagged stdlib reference and a broken edge read the
   * same in every column. That is the escalation: the evidence class was known and the DISPOSITION was
   * never published.
   *
   * ## Why the ANALYSIS was right and the two existing claim passes could not fix it
   *
   * `certifyJvmPlatformTargets` and `certifyScalaPlatformBareTypes` both publish
   * `metadata.languageNamespace`. Measured on this store: **1,734 rows carry `languageNamespace`, and
   * NONE of them is in the GAP** — the claim reaches the rows it reaches and then leaves them reading
   * `symbol`/`unresolved` because the store's generated column never tests that key. The fix is not a
   * new decision about which targets are external; it is to publish the decision in the spelling the
   * store reads.
   *
   * ## THE RULE IS AN FQN PREFIX TEST, NOT "LOOKS STANDARD" — and that distinction is measured
   *
   * The brief allows a bare name "on the Predef/AnyVal surface". Measured on this store's 4,384 bare
   * GAP targets, that rule would be a falsehood at scale: the uppercase-initial population is
   * dominated by **third-party** names — `Matchers`/`Specification`/`AnyWordSpec` (ScalaTest),
   * `Mockito`/`ArgumentMatchers`, `JValue`/`JField`/`JObject`/`JString` (json4s),
   * `CloseableHttpClient`/`ServerConnector` (Jetty/Apache HC), `CacheBuilder` (Guava). Those are
   * library dependencies, NOT the language's predeclared vocabulary, and calling them stdlib would
   * relabel a real unresolved dependency as a proven external — the laundering direction this
   * campaign forbids. So the bare arm is NOT taken here; it stays with the existing closed, audited
   * `SCALA_PLATFORM_BARE_TYPES` list and its `strict-absent` policy, which is a priced decision this
   * method does not re-open.
   *
   * The arm taken is the one with EVIDENCE ON THE ROW: a target that is dotted and rooted at a
   * namespace root. Measured reach on this store: **204 rows**, all `scala.*` (`scala.jdk.CollectionConverters`,
   * `scala.util.matching.Regex`, `scala.io.Codec`, `scala.annotation.tailrec`, `scala.util.Try`, …).
   * Dotted `java.*`/`javax.*` GAP rows: **0** (already claimed by the JVM pass), which is why the
   * count is 204 rather than the 4,962 the lane's 96% figure describes.
   *
   * ## THE FIVE GUARDS, each a fact
   *
   *   1. **A DOT IS REQUIRED.** `scala` alone is a name a file can declare (`class scala`), not a
   *      namespace.
   *   2. **FQN ROOT IN THE CLOSED SET.** `substr(target, 0, dot)` must be `scala`/`java`/`javax`/`sun`
   *      — the same roots the JVM pass certifies, spelled once.
   *   3. **THE FILE'S OWN MODULE IS NOT UNDER THAT ROOT.** Identical to the JVM pass's guard and for
   *      the same reason: a file that writes `package scala.collection` is naming ITS OWN declarations.
   *   4. **THE FILE DOES NOT DECLARE THE TARGET.** Second line of defence, same as both existing passes.
   *   5. **NO SECOND CLAIM.** An edge already carrying a claim keeps it (the `SCALA_CLAIM_KEYS_ON_EDGE`
   *      sweep) — so this pass never stacks on top of the JVM/bare passes.
   *
   * ## Relationship to SDJ-16, which REFUSED the `scala` root — stated, not hidden
   *
   * SDJ-16 refused `scala` as a PACKAGE the lane may certify, because scala3's own library declares
   * under `package scala.*` (1,015 files), and the arbiter's namespace claim would then HIDE a
   * resolution. This method makes the same claim in a DIFFERENT channel with different consequences,
   * and it is honest to say the residual risk is not zero: `isExternalTarget` excludes a row from
   * later resolution arms, so on a corpus that declares `package scala.*` a row could be labelled
   * external where a declaration exists. Three facts bound it: (a) on the admitted scala corpora
   * measured so far the store declares **0 symbols** under `scala.*`/`java.*`/`javax.*` (this store:
   * 281 files, all `org.scalatra`/`org.eclipse`/…); (b) guards 3 and 4 refuse the case where the
   * naming file itself is the declarer; (c) `externalReason` is stamped so every row carries its
   * provenance and the class is countable and revisitable rather than silent.
   */
  private certifyScalaStdlibExternals(
    rootNode: Node,
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
  ): number {
    const moduleName = this.scalaModuleName(rootNode)
    const headDot = moduleName.indexOf(".")
    const ownModuleHead =
      moduleName === RealScalaAnalyzer.FILE_MODULE ? "" : headDot < 0 ? moduleName : moduleName.slice(0, headDot)
    // Guard 3: this file's own module decides which roots are local to it.
    const localRoot = SCALA_JVM_PLATFORM_ROOTS.has(ownModuleHead) || ownModuleHead === "scala" ? ownModuleHead : ""

    const declaredHere = new Set<string>()
    for (const s of symbols) {
      if (s.name) declaredHere.add(String(s.name))
      const q = (s as { qualifiedName?: unknown }).qualifiedName
      if (typeof q === "string" && q.length > 0) declaredHere.add(q)
    }

    let certified = 0
    for (const rel of relationships) {
      const md = rel.metadata as Record<string, unknown> | undefined
      if (!md || typeof md !== "object") continue
      // SDJ-22 (2026-12-14): GUARD 5 NO LONGER COUNTS *THIS LANE'S OWN* namespace claim as a foreign
      // claim. Measured on the large scala store (18,503 scala files): 2,190 GAP `references` rows
      // carry `metadata.languageNamespace` authored by `certifyJvmPlatformTargets` — a `java.*`
      // target the lane had ALREADY certified external in the claim spelling the store does not read
      // (`target_basis` tests exactly `$.isExternalTarget`, schema-ddl.ts:136-144). Because
      // `languageNamespace` is a member of SCALA_CLAIM_KEYS_ON_EDGE and this pass runs AFTER that
      // one, every such row was skipped as "already claimed" and left GAP: the same wrong-key
      // suppression this campaign has found six times, here caused by ORDERING rather than by a
      // misnamed key. The JVM pass's claim is the same decision this pass publishes, so it is
      // re-published rather than left unread.
      //
      // WHAT IS STILL REFUSED: a claim from any OTHER spelling stays foreign — a `localBinding`, an
      // `importProjectFile`, an `importOutsideProject` or a bare-type `languageNamespace` (which
      // carries `languageNamespacePolicy: "strict-absent"` and is a DIFFERENT, priced rule) is never
      // re-stamped by this pass. Only the JVM pass's FQN-platform claim is adopted, and only when
      // its own spelling agrees that the target IS under one of those roots.
      let claimed = false
      const targetEarly = String(rel.target ?? "")
      for (const k of SCALA_CLAIM_KEYS_ON_EDGE) {
        if (md[k] === undefined) continue
        if (k === "languageNamespace" && this.isJvmPlatformNamespaceClaim(md, targetEarly)) continue
        claimed = true
        break
      }
      if (claimed) continue
      const target = targetEarly
      // Guard 1: a dot is what makes the leading segment a NAMESPACE rather than a name.
      const dot = target.indexOf(".")
      if (dot <= 0) continue
      // Guard 2: the FQN root, in the closed set.
      const root = target.slice(0, dot)
      if (localRoot === root) continue
      if (!SCALA_JVM_PLATFORM_ROOTS.has(root) && root !== "scala") continue
      // Guard 4: a name this file declares is its own declaration.
      if (declaredHere.has(target)) continue
      md.isExternalTarget = true
      md.externalReason = "scala-stdlib"
      md.externalProof =
        "the target carries an FQN rooted at a standard-library/platform namespace the admitted corpus cannot declare " +
        "(`scala`/`java`/`javax`/`sun`), it is dotted so the leading segment is a namespace and not a bare name, the " +
        "naming file's own module is not under that root, and the file declares no symbol of that spelling"
      certified++
    }
    return certified
  }

  /**
   * SDJ-22 (2026-12-14): IS THIS EDGE'S `languageNamespace` CLAIM THE JVM PASS'S PLATFORM CLAIM?
   *
   * `certifyJvmPlatformTargets` publishes `languageNamespace` as the FULL platform-root list
   * (`["java","javax","sun"]`, spelled once at line 3316) on a dotted target rooted at one of those
   * roots. `certifyScalaPlatformBareTypes` publishes the SAME key with a different meaning — the bare
   * name list plus `languageNamespacePolicy: "strict-absent"` — which is a priced decision this pass
   * must not re-open. So the test is not "the key exists", it is "the key exists AND is the JVM pass's
   * own value", which is what makes the adoption narrow enough to be safe:
   *
   *   - the policy marker is absent (the bare pass always writes it);
   *   - the value is an array (the JVM pass always writes an array);
   *   - at least one entry is a JVM platform root;
   *   - the target's own root is in SCALA_JVM_PLATFORM_ROOTS.
   *
   * A `scala.*` claim is NOT adopted: the JVM pass never writes one, so a `languageNamespace` on a
   * `scala.*` target came from somewhere else and stays foreign.
   */
  private isJvmPlatformNamespaceClaim(md: Record<string, unknown>, target: string): boolean {
    if (md["languageNamespacePolicy"] !== undefined) return false
    const ns = md["languageNamespace"]
    if (!Array.isArray(ns)) return false
    const dot = target.indexOf(".")
    if (dot <= 0) return false
    if (!SCALA_JVM_PLATFORM_ROOTS.has(target.slice(0, dot))) return false
    for (const entry of ns) {
      if (typeof entry === "string" && SCALA_JVM_PLATFORM_ROOTS.has(entry)) return true
    }
    return false
  }

  private certifyJvmPlatformTargets(
    rootNode: Node,
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
  ): number {
    const moduleName = this.scalaModuleName(rootNode)
    const headDot = moduleName.indexOf(".")
    const ownModuleHead =
      moduleName === RealScalaAnalyzer.FILE_MODULE ? "" : headDot < 0 ? moduleName : moduleName.slice(0, headDot)
    if (SCALA_JVM_PLATFORM_ROOTS.has(ownModuleHead)) return 0

    const declaredHere = new Set<string>()
    for (const s of symbols) {
      if (s.name) declaredHere.add(String(s.name))
      const q = (s as { qualifiedName?: unknown }).qualifiedName
      if (typeof q === "string" && q.length > 0) declaredHere.add(q)
    }

    let certified = 0
    for (const rel of relationships) {
      const md = rel.metadata as Record<string, unknown> | undefined
      if (!md || typeof md !== "object") continue
      // Guard 3 is checked FIRST so a claimed edge is never even read for a target shape.
      let claimed = false
      for (const k of SCALA_CLAIM_KEYS_ON_EDGE) {
        if (md[k] !== undefined) {
          claimed = true
          break
        }
      }
      if (claimed) continue
      const target = String(rel.target ?? "")
      // Guard 1: a dot is what makes the leading segment a NAMESPACE rather than a name.
      const dot = target.indexOf(".")
      if (dot <= 0) continue
      // Guard 4's per-target half (the module half ran above): a word in the target's own spelling.
      if (declaredHere.has(target)) continue
      if (!SCALA_JVM_PLATFORM_ROOTS.has(target.slice(0, dot))) continue
      md.languageNamespace = [...SCALA_JVM_PLATFORM_ROOTS]
      certified++
    }
    return certified
  }

  /**
   * SDJ-20 (2026-11-29): `decorates` — A MISSING EMITTER, NOT AN ABSENCE.
   *
   * ## The question the brief asks, and the answer for scala
   *
   * The instrument read `decorates: 0 edges`. The brief says a `0` is either a real absence (the
   * language has no such concept) or a MISSING EMITTER, and proving which is the finding. For scala it
   * is the second, and every part of the evidence is a measurement:
   *
   *   * The grammar HAS the node: `annotation` is a named node type of the pinned build
   *     (`validation/m14/measurements/scala-grammar-inventory.json`).
   *   * The analyzer ALREADY READS them: `collectAnnotations` puts them on `symbol.decorators` and
   *     `metadata.annotations`, and has since M14 — the payload carried the data while no edge did.
   *   * The construct is COMMON, not exotic: on cats-effect (462 files) **359 declarations carry at
   *     least one annotation** — `@Benchmark` 83, `@tailrec` 56, `@deprecated` 51, `@static` 42,
   *     `@inline` 39, `@Param` 26 (`validation/m14/measurements/scala-decorates-census-2026-11-29.txt`).
   *
   * So scala publishes 0 `decorates` edges for a construct it reads on 359 declarations in ONE repo.
   * That is exactly the shape the brief calls out.
   *
   * ## The direction is the FLEET's, not invented here
   *
   * `types.ts` states it, corrected 2026-10-21 against three agreeing sources: **source = the DECORATED
   * declaration, target = the DECORATOR's name**. Python (`real-python-analyzer.ts:6991`) and
   * javascript (`:2953`) emit both ways; this follows them.
   *
   * ## The target is the SHORT name, and that is a decision with a reason
   *
   * `@tailrec` -> `tailrec`, `@org.example.Benchmark` -> `Benchmark`. The analyzer's
   * `annotationShortName` already normalises this for the `decorators` payload, and the edge uses the
   * SAME spelling so the two channels cannot disagree about one annotation. A fully-qualified target
   * would also be unresolved in practice: an annotation's import is usually absent (`@tailrec` comes
   * from `scala.annotation`, imported only sometimes), so the dotted spelling would name something the
   * file never imports.
   *
   * ## What is deliberately NOT emitted
   *
   * No edge for a declaration whose `decorators` is empty, and none for the compiler's own
   * non-annotation modifiers (`private`, `final`, `override`) — those are `modifiers` and publishing
   * them as `decorates` would inflate the type with things the fleet vocabulary does not mean by it.
   */
  private collectDecorates(
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
  ): void {
    for (const s of symbols) {
      const dec = (s as { decorators?: string[] }).decorators
      if (!dec || dec.length === 0) continue
      const source = s.name
      if (!source) continue
      const seen = new Set<string>()
      for (const d of dec) {
        const target = String(d ?? "").trim()
        if (!target || seen.has(target)) continue
        seen.add(target)
        relationships.push({
          type: ASTEngine.RelationshipType.Decorates,
          source: String(source),
          target,
          confidence: 1.0,
          line_number: s.range?.startLine,
          metadata: {
            // Structural confidence, same reasoning as `mixes_in`: an annotation is a GRAMMAR FIELD,
            // so "this declaration carries this annotation" is a token fact, not an inference.
            scalaSpecific: true,
            isDecorator: true,
          },
        } as ASTEngine.UniversalRelationship)
      }
    }
  }

  private classifyEvidenceTier(relationships: ASTEngine.UniversalRelationship[]): void {
    for (const r of relationships) {
      const md = r.metadata ?? (r.metadata = {})
      if (md.evidenceClass) continue
      const t = String(r.type ?? r.relationshipType ?? "")
      const conf = typeof r.confidence === "number" ? r.confidence : 1
      if (t === "contains" || t === "exports") { md.evidenceClass = "structural"; continue }
      // M60 ontology: `imports` is import_based for the same reason `references`
      // with isImportDep is — the edge exists because of an `import` statement,
      // not because of any type position. Stated here rather than inherited so a
      // future `imports` edge from another site is re-classified on its own
      // merits instead of defaulting to usage_contextual.
      if (t === "imports") { md.evidenceClass = "import_based"; continue }
      if (t === "references") {
        // M14 #419 G1: isImportDep — the JVM-family tier bug (the classifier
        // ignored the flag, so every scala import edge was mislabeled
        // reference_qualified; kotlin/java/groovy now recognize their flags).
        md.evidenceClass = md.isImportDep ? "import_based" : "reference_qualified"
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
        md.evidenceClass = conf >= 0.9 ? "structural" : "usage_contextual"
        continue
      }
      md.evidenceClass = "usage_contextual"
    }
  }


  private createSymbol(
    name: string,
    kind: ASTEngine.SymbolKind,
    node: Node,
    parent: ASTEngine.UniversalSymbol | null,
    extraMetadata: any = {},
  ): ASTEngine.UniversalSymbol {
    // M60 (#924, scala half): quoting syntax is not part of a NAME — and this
    // factory is the one place every published scala name is built. id,
    // ownerName and every `contains` target are derived FROM this string, so
    // stripping here keeps the whole surface consistent; it cannot break
    // resolution, because the analysis resolves references against the SOURCE's
    // own spellings (a reference to a backticked name is itself backticked)
    // long before anything is published. Backticked CALLS need nothing here:
    // handleCall and the oracle both refuse a backticked callee in lockstep, so
    // no call target can carry the syntax.
    name = stripScalaQuoting(name)
    const decorators = this.collectAnnotations(node)
    const kdoc = this.extractScalaDoc(node)
    // M59 (#825): the DECLARATION's own line (annotations skipped), so the
    // symbol line and its `contains` edge agree and both point at the keyword.
    const decl = this.declarationLineNode(node)
    // W1: `endPosition.row + 1` is one past the last line when the node ends at the START
    // of the row after its final token — which is exactly what a whole-document node does in
    // a file whose last line is terminated. A symbol ending at the start of line L does not
    // occupy L, so the end is clamped by one. Measured: every such file stored its `module`
    // symbol as `1-<line_count + 1>`, breaking the invariant `line_end <= file.line_count`.
    const endRow = node.endPosition.row + 1
    const endsAtLineStart = node.endPosition.column === 0 && endRow > 1
    const endLine = endsAtLineStart ? endRow - 1 : endRow
    return {
      name,
      kind,
      range: {
        startLine: decl.startPosition.row + 1,
        startColumn: decl.startPosition.column + 1,
        endLine,
        endColumn: node.endPosition.column + 1,
        startIndex: decl.startIndex,
        endIndex: node.endIndex,
      },
      id: `${parent ? parent.id + "." : ""}${name}`,
      parent: parent ? parent.name : undefined,
      ownerName: parent ? parent.name : undefined,
      // ScalaD-G (M37.21 #610, scala3 Setup.scala): companion objects share
      // the class NAME (object Setup + class Setup) and the override post-pass
      // looks up the OWNER in a name-keyed typeIndex — without ownerKind the
      // module shadowed the class and its superTypes were unreachable (BFS
      // died at hop 0, Setup.isPreCC -> SetupAPI.isPreCC never emitted).
      // Stamp ownerKind at walk time so the post-pass routes lookups to the
      // same-kind index entry.
      ownerKind: parent ? parent.kind : undefined,
      visibility: this.getVisibility(node),
      parameters: extraMetadata.parameters,
      returnType: extraMetadata.returnType,
      decorators,
      comments: kdoc ? [kdoc] : [],
      // Hoisted top-level per family contract: the DB ingester reads
      // symbol.complexity (|| 1) for gravity scoring — leaving it only in
      // metadata left every scala symbol at complexity 1 in the index.
      complexity: extraMetadata.complexity,
      metadata: { ...extraMetadata, annotations: decorators },
    }
  }

  // ==========================================================================
  // ZERO-REGEX STRING HELPERS (M49 JVM-closure wave, user directive: analyzers
  // carry no regex unless a text micro-parse genuinely requires it).
  //
  // Each helper replaces a former regex literal with a char-scan whose
  // equivalence is provable by string algebra, recorded here per the
  // closure-audit rule that equivalence claims carry their own proof:
  //
  // - stripBracketGroups ≡ replace(/\[[^\[\]]*\]/g, ""), FAITHFULLY:
  //     the regex matches `[` + a run containing NO `[` and NO `]` + `]`.
  //     At each `[` the scan looks for the FIRST `]`; if any `[` occurs
  //     before it, the match at this position fails (regex would advance)
  //     and the `[` is emitted verbatim. A bare `>` or `<` is NEVER
  //     consumed — measured on cats-effect `ParallelF[Id, *] ~> Id` where
  //     a depth-scanner prototype dropped the `>` of `~>` (fabricated
  //     `(ParallelF ~ Id)` targets, caught by the corpus differential).
  // - stripAngleGroups ≡ replace(/<[^<>]*>/g, ""), same first-delimiter
  //     discipline for `<`/`>`; `~>` survives because a `>` with no
  //     preceding unmatched `<` is copied through.
  // - stripTypeArgs ≡ bracket pass THEN angle pass (the original chained
  //     replaces ran left-to-right in that order), then trim. Callers
  //     loop to a fixpoint for nested groups, as before.
  // - compactType ≡ replace(/\s+/g, ""): `\s+` is a maximal whitespace
  //     run; the scan copies non-space chars and skips runs — identical
  //     output for every input (whitespace = Unicode space class per
  //     JS \s; the scan uses the same set via c===" "||\t||\n||\r||\f||\v).
  // - isTypeishNodeName ≡ /identifier|type_identifier|_parameter$/.test
  //     (unanchored) and ≡ /_type$|type_identifier/.test: `includes(sub)`
  //     ≡ unanchored literal alternation; suffix tests use endsWith.
  // - isTypePositionNode ≡ (/type$|_type$/.test(t) || t==="type_identifier"
  //     || t==="stable_type_identifier" || t==="generic_type"):
  //     /type$|_type$/ over a node-type string ≡ endsWith("type") because
  //     _type$ is subsumed by type$ (any string ending in "_type" ends
  //     in "type") — the disjunction is exactly endsWith("type").
  // =========================================================================

  private stripBracketGroups(s: string): string {
    // Faithful emulation of replace(/\[[^\[\]]*\]/g, ""): at each `[`,
    // find the first `]`; match only if NO `[` lies between (else emit the
    // `[` and advance — exactly the regex engine's next-position retry).
    let out = ""
    for (let i = 0; i < s.length; i++) {
      if (s[i] !== "[") { out += s[i]; continue }
      let j = i + 1
      let nested = false
      while (j < s.length && s[j] !== "]") {
        if (s[j] === "[") { nested = true; break }
        j++
      }
      if (j < s.length && !nested) { i = j; continue }
      out += s[i]
    }
    return out
  }

  private stripAngleGroups(s: string): string {
    // Faithful emulation of replace(/<[^<>]*>/g, ""): first `>` with no
    // `<` between; otherwise emit and advance. `~>` / `=>` survive.
    let out = ""
    for (let i = 0; i < s.length; i++) {
      if (s[i] !== "<") { out += s[i]; continue }
      let j = i + 1
      let nested = false
      while (j < s.length && s[j] !== ">") {
        if (s[j] === "<") { nested = true; break }
        j++
      }
      if (j < s.length && !nested) { i = j; continue }
      out += s[i]
    }
    return out
  }

  /**
   * M60 (#924, scala E): the HEAD TYPE NAME of a type node — never the node's source
   * text. `new ScalaRandom[F](Applicative[F].pure(new JavaSecureRandom())) with
   * SecureRandom[F] {}` is an instance_expression whose type is a compound_type: a
   * whole EXPRESSION (constructor arguments included) whose NAME is the head type
   * constructor. The generic_type path already collapsed to the head; this applies the
   * same collapse to every type shape, descending the head position (compound base →
   * applied constructor → generic type) and falling back to the old text behaviour only
   * when the shape is none of those. Measured: SecureRandomCompanionPlatform.scala:70,
   * node shape in script/m14/tmp/c924-scala-val-shape.ts.
   */
  private scalaTypeHeadName(typeNode: Node): string {
    let n: Node | null = typeNode
    for (let guard = 0; n && guard < 8; guard++) {
      if (n.type === "type_identifier") return n.text
      if (n.type === "compound_type") n = n.childForFieldName("base") ?? n.namedChild(0)
      else if (n.type === "applied_constructor_type") n = n.namedChild(0)
      else if (n.type === "generic_type") n = n.namedChild(0)
      else break
    }
    return this.stripTypeArgs(typeNode.text)
  }

  /**
   * M60/S3: the SUPER TYPE NAME for an ANONYMOUS class — structurally walked, and
   * "" when no type name is reachable.
   *
   * This exists beside scalaTypeHeadName rather than replacing it because the two
   * answer different questions. scalaTypeHeadName names an INSTANTIATION target,
   * where the node's own text is the honest type (`new (IO ~> F) {}` really does
   * instantiate the natural-transformation type `(IO ~> F)`), and that label is
   * audited. An ANONYMOUS CLASS's name is SYNTHETIC — the analyzer's own rule,
   * stated at its emission site, is "a SYNTHETIC name must be canonical - never
   * source text" (#924) — and scalaTypeHeadName's text fallback violates it: for
   * a type shape the walk does not recognise it returns `stripTypeArgs(text)`.
   *
   * Measured on both corpora (script/m14/tmp/scala-garbage-names.ts, 400 files
   * each) — `anonymous_<source text>` symbols, whose name is no declared name in
   * their own file:
   *
   *   cats-effect 20 of 291, of which 18 are a natural-transformation supertype
   *     `new (IO ~> F) { ... }` -> `anonymous_(IO ~> F)` (LiftIO.scala:36,
   *     Async.scala:199, Resource.scala:244/580/997/1123, pure.scala x5, ...)
   *   scala3 15 of 191, of which 2 are a MULTI-LINE body published as a NAME:
   *     `anonymous_:\n      private var cur = Env.this\n      def hasNext = ...`
   *     (CheckCaptures.scala:77, CapturedVars.scala:114)
   *
   * The shapes that must still resolve, probed before this was written rather
   * than guessed (script/m14/tmp/scala-snip.ts /tmp/anon.txt):
   *
   *   new Runnable {}                     -> instance_expression > type_identifier
   *   new java.util.Comparator[String] {} -> generic_type > stable_type_identifier
   *                                          > stable_identifier(id,id) + type_identifier
   *   new Console.MapKConsole[Int] {}      -> generic_type > stable_type_identifier
   *                                          > identifier + type_identifier
   *   new ScalaRandom[F](a) with Sec[F] {} -> compound_type > base >
   *                                          applied_constructor_type > generic_type
   *
   * A qualified name is its leading identifiers joined by "." plus the final
   * type_identifier — which is what the text happened to be, now for a reason.
   */
  private scalaAnonymousSupertypeName(typeNode: Node | null): string {
    if (!typeNode) return ""
    const walk = (n: Node | null, guard: number): string => {
      if (!n || guard > 8) return ""
      switch (n.type) {
        case "type_identifier":
          return n.text
        case "compound_type": {
          const base = n.childForFieldName("base")
          return walk(base ?? n.namedChild(0), guard + 1)
        }
        case "applied_constructor_type":
        case "generic_type":
          return walk(n.namedChild(0), guard + 1)
        case "stable_type_identifier": {
          // `java.util.concurrent.Callable` arrives RIGHT-NESTED:
          //   stable_identifier( stable_identifier(java, util), concurrent )
          // so the segments must be collected RECURSIVELY — a flat scan of the
          // direct children drops `concurrent` and publishes
          // `anonymous_concurrent.Callable` (measured on
          // `new java.util.concurrent.Callable[String] { ... }`).
          const segs: string[] = []
          const collectStable = (t: Node, guard: number): void => {
            if (guard > 8) return
            for (let i = 0; i < t.namedChildCount; i++) {
              const c = t.namedChild(i)
              if (!c || c.type === "type_identifier") continue
              if (c.type === "stable_identifier") collectStable(c, guard + 1)
              else if (c.type === "identifier") segs.push(c.text)
            }
          }
          collectStable(n, 0)
          let last = ""
          for (let i = 0; i < n.namedChildCount; i++) {
            const c = n.namedChild(i)
            if (c && c.type === "type_identifier") last = c.text
          }
          if (!last) return ""
          return segs.length > 0 ? `${segs.join(".")}.${last}` : last
        }
        default:
          return ""
      }
    }
    return walk(typeNode, 0)
  }

  private stripTypeArgs(s: string): string {
    // Original order preserved: bracket groups strip first, then angle
    // groups (replace-chain semantics), then trim.
    return this.stripAngleGroups(this.stripBracketGroups(s)).trim()
  }

  private compactType(s: string): string {
    let out = ""
    for (let i = 0; i < s.length; i++) {
      const c = s[i]
      if (c === " " || c === "\t" || c === "\n" || c === "\r" || c === "\f" || c === "\v") continue
      out += c
    }
    // M60/SDJ-21: drop a QUALIFIER, keeping type arguments. `overrideSig` is built
    // from these strings and compared for equality, so a member that qualifies the
    // same type its base declares did not match, and the override was never
    // recognised. Measured on the full 4,008-file scala3 draw:
    //
    //   abstract class Lifter     { def noLift(expr: Tree)(using Context): Boolean }
    //   class LiftImpure extends Lifter { def noLift(expr: tpd.Tree)(using Context) = ... }
    //   class LiftComplex extends Lifter { def noLift(expr: tpd.Tree)(using Context) = ... }
    //
    // Three real overrides in compiler/src/dotty/tools/dotc/typer/EtaExpansion.scala,
    // none published, because `(Tree,Context)` never equalled `(tpd.Tree,Context)`.
    // Implementing an ABSTRACT member needs no `override` keyword in Scala, so the
    // keywordless tier was the only path and its signature match is what failed.
    //
    // The qualifier is dropped and the type ARGUMENTS are kept, deliberately: stripping
    // arguments as well would collapse `f(x: List[Int])` and `f(x: List[String])`, which
    // is a different (and unnecessary) widening. Stripping only the dotted prefix is
    // the minimum that makes a qualified spelling compare equal to its bare one, and it
    // matches the family `lastSegment` convention every other published target already
    // uses. No regex — a char scan, consistent with this file's zero-regex rule.
    let seg = ""
    let sawDot = false
    for (let i = 0; i < out.length; i++) {
      const c = out[i]
      if (c === ".") {
        // keep the last segment only: drop everything up to and including this dot
        sawDot = true
        seg = ""
        continue
      }
      seg += c
    }
    return sawDot ? seg : out
  }

  /** ≡ /identifier|type_identifier|_parameter$/.test(t): unanchored "identifier" ≡ includes (type_identifier is subsumed by it). NO _type disjunct — deliberately narrower than isExtensionReceiverTypeNode. */
  private isTypeishNodeName(t: string): boolean {
    return t.includes("identifier") || t.endsWith("_parameter")
  }

  /** ≡ /_type$|type_identifier/.test(t): suffix or the exact node type — NOT the bare-identifier disjunct of isTypeishNodeName. */
  private isExtensionReceiverTypeNode(t: string): boolean {
    return t.endsWith("_type") || t.includes("type_identifier")
  }

  /** ≡ /type$|_type$/.test(t) || t === "type_identifier" || t === "stable_type_identifier" (generic_type variant adds itself). */
  private isTypePositionNode(t: string): boolean {
    return t.endsWith("type") || t === "type_identifier" || t === "stable_type_identifier"
  }

  /**
   * Is this `type_identifier` part of a Scala 3 PLACEHOLDER rather than a type
   * name?
   *
   * The grammar splits `-_` / `+_` / `-_*` into the operator character as a
   * `type_identifier` and the wildcard as a NEIGHBOUR TOKEN — but not always as
   * a sibling, which is why a first version of this guard (next SIBLING only)
   * suppressed 2 of the 6 corpus sites and left 4 published. Both shapes are
   * measured, on `scala/wildcard-is-not-a-name` line 12 and on the two corpus
   * files:
   *
   *   vararg: -_*        infix_type          -> type_identifier "-" + identifier "_" + type_identifier "*"
   *   byname: => -_      lazy_parameter_type -> type_identifier "-", and the `_`
   *                      lands as an ERROR SIBLING OF THE PARAMETER, one level up
   *
   * So the test is on the ADJACENT TOKEN in source order, found by walking to
   * the parent for as long as the node is the last child. A placeholder's
   * `_` is what follows the operator and what precedes the `*`, so the test is
   * "the next token is a wildcard, or the previous token is `_`".
   *
   * What this deliberately does NOT decide: a `?` wildcard (`def f(x: List[?])`)
   * parses as a BARE `type_identifier "?"` with no wildcard neighbour, so it is
   * indistinguishable here from the legal Scala 3 type name `?` (`type ?[A]`,
   * test/files/neg/qmark-deprecated.scala). Deciding it needs the file's
   * declared-type table, which this collector does not hold; it is recorded as
   * an open item in the lane doc rather than guessed at.
   */
  private isScalaPlaceholderFragment(n: Node): boolean {
    if (n.type !== "type_identifier") return false
    // forward
    let cur: Node | null = n
    while (cur) {
      const p: Node | null = cur.parent
      if (!p) break
      let sawNext = false
      for (let i = 0; i < p.childCount; i++) {
        const c = p.child(i)
        if (!c) continue
        if (c.id === cur.id) {
          const next = p.child(i + 1)
          if (next) {
            sawNext = true
            if (next.text === "_" || next.text === "?") return true
          }
          break
        }
      }
      if (sawNext) break
      cur = p
    }
    // backward
    cur = n
    while (cur) {
      const p: Node | null = cur.parent
      if (!p) break
      let sawPrev = false
      for (let i = p.childCount - 1; i >= 0; i--) {
        const c = p.child(i)
        if (!c) continue
        if (c.id === cur.id) {
          const prev = p.child(i - 1)
          if (prev) {
            sawPrev = true
            if (prev.text === "_") return true
          }
          break
        }
      }
      if (sawPrev) break
      cur = p
    }
    return false
  }

  /**
   * THE SELF-TYPE'S REQUIRED TYPE — the names a self type REQUIRES.
   *
   * ★ WHY THIS IS A DEDICATED READER AND NOT `collectTypeNames`. Two shapes need a decision the
   *   generic reader does not make, and both are MEASURED over the admitted population
   *   (validation/m14/measurements/scala-construct-census.json, 1,017 self_type sites in 636 files):
   *
   *   1. `singleton_type` — `this: IO.type =>` — spells its target as an `identifier` child
   *      (`N:identifier A:. A:type`), and the generic reader only pushes `type_identifier` and
   *      `stable_type_identifier`, so it would publish NOTHING for the 154 singleton sites.
   *      The target of a singleton type is the MODULE's name, and that is the name the row needs.
   *   2. `type_arguments` — `this: xs.Cap[A] =>` — the `[A]` is a type PARAMETER of the required
   *      type, NOT a second conformance requirement. The generic reader recurses into it and
   *      would publish `A` as a conformance target, which is a fabrication: `A` is bound by the
   *      required type, not required BY the declaring type.
   *
   * ★ AND THE POSITION IS FOUND BY THE ":" TOKEN, NOT BY INDEX. The grammar spells a self type
   *   `<self-name> [":" <type>] "=>"`, and a trailing block comment is a NAMED child too — the
   *   measured shape `identifier | block_comment | : | type_identifier | block_comment | =>`
   *   would make "the second named child" the comment.
   *
   * ★ AND A `self =>` WITH NO ":" IS NOT A CONFORMANCE. It binds a self NAME and requires
   *   nothing: the measured shapes are 344 `identifier =>` and 2 `wildcard =>` against 671 that
   *   carry a type, so this reader returns nothing for them and the `implements` row is not
   *   published — a self name is not a conformance requirement.
   *
   * ★ AND A `structural_type` REQUIRED TYPE NAMES NO CONFORMANCE TARGET: `this: { def f: Int } =>`
   *   (4 sites) describes a shape, and the members inside it are not types the declaring type
   *   conforms to. It is refused rather than mined for a name.
   */
  private selfTypeRequiredTypeNames(st: Node): Array<{ name: string; line: number }> {
    const out: Array<{ name: string; line: number }> = []
    let colon = -1
    for (let i = 0; i < st.childCount; i++) {
      const c = st.child(i)
      if (c && !c.isNamed && c.type === ":") { colon = i; break }
    }
    if (colon < 0) return out
    let req: Node | null = null
    for (let i = colon + 1; i < st.childCount; i++) {
      const c = st.child(i)
      if (!c || !c.isNamed) continue
      if (c.type === "block_comment" || c.type === "comment") continue
      req = c
      break
    }
    if (!req) return out
    if (req.type === "structural_type") return out
    if (req.type === "singleton_type") {
      // `IO.type` is `N:identifier A:. A:type`, `acme.Module.type` is
      // `N:stable_identifier A:. A:type` and `acme.M.type` is
      // `N:stable_type_identifier A:. A:type` — the target is the MODULE's name, and a
      // qualified module keeps the FULL dotted spelling, per the cross-language convention.
      for (let i = 0; i < req.namedChildCount; i++) {
        const c = req.namedChild(i)
        if (c && (c.type === "identifier" || c.type === "stable_identifier" || c.type === "stable_type_identifier")) {
          const nm = stripScalaQuoting(c.text)
          if (nm) out.push({ name: nm, line: c.startPosition.row + 1 })
          return out
        }
      }
      return out
    }
    // THE REQUIRED TYPE'S OWN NAME(S). A union (`A | B`) names two requirements; a type
    // lambda's ARGUMENTS are not requirements, so `type_arguments` is not descended into.
    const seen = new Set<string>()
    const walk = (n: Node): void => {
      if (n.type === "type_arguments" || n.type === "wildcard") return
      if (n.type === "type_identifier" || n.type === "stable_type_identifier") {
        const nm = stripScalaQuoting(n.text)
        if (nm && !seen.has(nm)) {
          seen.add(nm)
          out.push({ name: nm, line: n.startPosition.row + 1 })
        }
        return
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) walk(c)
      }
    }
    walk(req)
    return out
  }

  /** Extract supertypes from an extends_clause (direct type children in v0.26.2). */
  /**
   * M59 (#825): each supertype name is paired with the LINE IT IS WRITTEN ON.
   *
   * Scala writes the parents of a long inheritance list one per line:
   *
   *     trait IterableLike[+A]
   *       extends FromIterable          ← 106
   *          with IterableOps[A]        ← 107
   *          with IterablePolyTransforms[A]   ← 108
   *
   * Stamping the clause's start line put IterableOps/PolyTransforms on 106, a
   * line they are not written on — 8 of 8 remaining scala oracle failures at the
   * 300-file scale, including the `trait T1 extends { ... } with Base` form where
   * the parent appears AFTER an early-init block. Same defect family as the call
   * site (`#825` half one) and the declared-type reference: the line belongs to
   * the NAME, never to the construct containing it.
   */
  private extractSupertypes(extendsClause: Node): Array<{ name: string; line: number }> {
    const out: Array<{ name: string; line: number }> = []
    const push = (name: string, n: Node): void => {
      if (!name) return
      if (out.some((x) => x.name === name)) return
      out.push({ name, line: n.startPosition.row + 1 })
    }
    for (let i = 0; i < extendsClause.childCount; i++) {
      const c = extendsClause.child(i)
      if (!c || !c.isNamed) continue
      if (c.type === "type_identifier" || c.type === "identifier") {
        push(c.text, c)
      } else if (c.type === "stable_type_identifier") {
        // dotted parents like js.Object / scala.Any: keep FULL dotted name
        // (cross-language convention decided in M14.1)
        push(c.text, c)
      } else if (c.type === "generic_type") {
        // Prefer a dotted base (stable_type_identifier:
        // collection.mutable.ArrayBuffer[Int] -> full dotted name per
        // cross-language convention). Bare type_identifier alone would
        // drop qualified generic supertypes.
        let pushed = false
        for (let j = 0; j < c.childCount; j++) {
          const ch = c.child(j)
          if (ch && ch.type === "stable_type_identifier") {
            push(ch.text, ch)
            pushed = true
            break
          }
        }
        if (!pushed) {
          for (let j = 0; j < c.childCount; j++) {
            const ch = c.child(j)
            if (ch && ch.type === "type_identifier") {
              push(ch.text, ch)
              break
            }
          }
        }
      } else if (c.type === "compound_type") {
        for (let j = 0; j < c.namedChildCount; j++) {
          const ch = c.namedChild(j)
          if (ch && (ch.type === "type_identifier" || ch.type === "generic_type" || ch.type === "annotated_type")) {
            if (ch.type === "type_identifier") push(ch.text, ch)
            else if (ch.type === "annotated_type") {
              // SCALA-ANN-SUPERTYPE-BLOCK-B:BEGIN
              // ★ AN ANNOTATED TYPE INSIDE A COMPOUND — `extends A with B @uncheckedVariance`.
              //   The annotation is a MODIFIER on the type; the BASE TYPE is inside it.
              const base = this.annotatedTypeBase(ch)
              if (base) push(base.name, base.node)
              // SCALA-ANN-SUPERTYPE-BLOCK-B:END
            } else {
              const inner = this.extractSupertypes(ch)
              if (inner.length > 0) push(inner[0].name, ch)
              else push(ch.text, ch)
            }
          }
        }
      } else if (c.type === "annotated_type") {
        // SCALA-ANN-SUPERTYPE-BLOCK-A:BEGIN
        // ★ AN ANNOTATED TYPE IS THE TYPE WITH AN ANNOTATION ON IT — `extends AnyRef @MyAnnotation(...)`.
        //   The clause's DIRECT named child is the `annotated_type`, and the BASE TYPE is its FIRST
        //   named child (`annotated_type` -> `type_identifier` + `annotation`). The annotation is a
        //   MODIFIER on the type, not the type, so the supertype is the base.
        //
        //   ★ MEASURED over the ADMITTED population (19,347 files, 4 repos) with the lane's own
        //   heritage blind-spot probe: 35 `extends_clause` clauses name a REAL supertype ONLY
        //   through an `annotated_type` — 22 whose only direct named child is one
        //   (`scala3/tests/pos/annotations/MyClass.scala` :: `extends AnyRef @MyAnnotation(Name="Foo")`)
        //   and 13 with two (`scala3/tests/pos/annot.scala` :: `extends A @uncheckedVariance () with
        //   B @uncheckedVariance`). EVERY ONE OF THEM PUBLISHED NO EDGE BEFORE THIS BRANCH EXISTED.
        //   Rung R3 — `annotated_type` is ALREADY a named node type of the pinned build, so no
        //   grammar change is taken; the analyzer simply was not reading through it.
        const base = this.annotatedTypeBase(c)
        if (base) push(base.name, base.node)
        // SCALA-ANN-SUPERTYPE-BLOCK-A:END
      }
    }
    return out
  }

  /**
   * ★ THE BASE TYPE UNDER AN ANNOTATION. `annotated_type` holds the TYPE and then the `annotation`,
   *   so the base is its first named child — and it is the base that names the supertype.
   *
   *   The shape is measured from the pinned build, not assumed: `annotated_type` ->
   *   (`type_identifier` | `generic_type` | `stable_type_identifier`) + `annotation`.
   */
  // SCALA-ANN-SUPERTYPE-BLOCK-C:BEGIN
  private annotatedTypeBase(n: Node): { name: string; node: Node } | null {
    for (let j = 0; j < n.namedChildCount; j++) {
      const ch = n.namedChild(j)
      if (!ch) continue
      if (ch.type === "type_identifier" || ch.type === "identifier" || ch.type === "stable_type_identifier") {
        return { name: ch.text, node: ch }
      }
      if (ch.type === "generic_type") {
        // A GENERIC BASE UNDER AN ANNOTATION — `extends List[Int] @ann`: the base is the generic
        //   type's own head, preferring the DOTTED form (the cross-language convention).
        for (let k = 0; k < ch.childCount; k++) {
          const g = ch.child(k)
          if (g && g.type === "stable_type_identifier") return { name: g.text, node: g }
        }
        for (let k = 0; k < ch.childCount; k++) {
          const g = ch.child(k)
          if (g && g.type === "type_identifier") return { name: g.text, node: g }
        }
        return null
      }
    }
    return null
  }
  // SCALA-ANN-SUPERTYPE-BLOCK-C:END

  private handleClass(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
    exports: ASTEngine.ExportInfo[],
    patternsObj: Record<string, boolean>,
    parent: ASTEngine.UniversalSymbol | null,
  ): ASTEngine.UniversalSymbol | null {
    const name = this.extractIdentifier(node, "name")
    if (!name) return null

    const mods = this.collectModifiers(node)
    const isCase = this.isCaseClass(node)
    const isSealed = mods.has("sealed")
    const isAbstract = mods.has("abstract")
    const isFinal = mods.has("final")
    const isImplicit = mods.has("implicit")

    // Constructor parameters: emit a constructor symbol + property symbols
    // for val/var params (case class params are implicitly val).
    const classParamsNode = this.findChild(node, "class_parameters")
    const constructorParams: string[] = []
    if (classParamsNode) {
      // S1.1 (M49 #715): ctor/property symbols previously created with
      // parent=null, so createSymbol derived id from the NAME alone — every
      // class's ctor collapsed to id "constructor" and every val param to
      // id "x" (probe: two classes → ["constructor","constructor"],["x","x"]).
      // A stub parent (id = class name, never pushed to symbols) qualifies
      // the ids: A.constructor / A.x. Same fix in handleEnum.
      // M60 (#924, scala E) follow-through: `ownerName` is the SOURCE of every
      // `contains` edge these members publish, and it was the RAW identifier
      // text — so a class declared as ``implicit class `not in Ordered` `` gave
      // its constructor and its `v` property the owner "`not in Ordered`" WITH
      // the backticks, while the class symbol itself was "not in Ordered"
      // (createSymbol strips quoting). Two spellings of one owner, so those
      // two `contains` edges pointed at a node that does not exist and the same
      // class's other members pointed at one that does. Measured on scala/scala
      // ScalaVersion.scala:124 (script/m14/tmp/scala-endpoint-defects.mts).
      const ownerName = stripScalaQuoting(name)
      const idStub = { id: ownerName, name: ownerName } as unknown as ASTEngine.UniversalSymbol
      const ctor = this.createSymbol("constructor", ASTEngine.SymbolKind.Constructor, classParamsNode, idStub, {
        type: "constructor",
        ownerName,
        ownerKind: ASTEngine.SymbolKind.Class,
        scalaSpecific: true,
      })
      // ownerName must point at the class so contains resolves
      ctor.ownerName = ownerName
      // S1.15: the ctor carries its parameter payload (names + types),
      // mirroring the java convention of copying components into the ctor.
      const ctorParams: ASTEngine.Parameter[] = []
      symbols.push(ctor)

      for (let i = 0; i < classParamsNode.namedChildCount; i++) {
        const cp = classParamsNode.namedChild(i)
        if (cp?.type !== "class_parameter") continue
        const pName = cp.childForFieldName("name")?.text
        if (!pName) continue
        constructorParams.push(pName)
        const paramType = cp.childForFieldName("type")?.text
        if (paramType) ctorParams.push({ name: pName, type: paramType, isImplicit: false })
        const pMods = this.collectModifiers(cp)
        const isVal = pMods.has("val")
        const isVar = pMods.has("var")
        if (isVal || isVar || isCase) {
          // val/var constructor params and case class params are real fields
          const prop = this.createSymbol(pName, ASTEngine.SymbolKind.Property, cp, idStub, {
            type: isVar ? "var" : "val",
            isConstructorProperty: true,
            ownerName,
            ownerKind: ASTEngine.SymbolKind.Class,
            isCaseClassParam: isCase,
          })
          prop.ownerName = ownerName
          symbols.push(prop)
        }
      }
      if (ctorParams.length > 0) ctor.parameters = ctorParams
    }

    if (isSealed) patternsObj["Sealed Types"] = true

    const symbol = this.createSymbol(name, ASTEngine.SymbolKind.Class, node, parent, {
      type: "class",
      isObject: false,
      isCaseClass: isCase,
      isSealed,
      isAbstract,
      isFinal,
      isImplicit,
      constructorParams: constructorParams.length > 0 ? constructorParams : undefined,
    })
    symbols.push(symbol)

    if (isImplicit) patternsObj["Implicit Classes (Extension Methods)"] = true

    // S1.5 (M49 #715): nested types must NOT export — handleVariable already
    // guards `!parent`; class/object/trait/enum were missing the guard, so
    // `class Outer { class Inner }` exported Inner as a top-level API name.
    if (this.isPublic(node) && !parent) {
      exports.push({
        // `symbol.name`, not the raw `name`: createSymbol strips quoting syntax,
        // so the array used to publish `` `strip margin` `` where the symbol was
        // `strip margin` — one public surface with two spellings of every
        // backticked name in it. Measured on scala/scala (package.scala:40,
        // `implicit val `strip margin``), and the `exports` RELATIONSHIP derives
        // from this array, so the two spellings would have met in the graph.
        name: symbol.name,
        kind: ASTEngine.SymbolKind.Class,
        range: symbol.range,
      })
    }

    const typeParams = this.extractScalaTypeParameters(node)
    if (typeParams.length > 0) {
      symbol.genericParameters = typeParams
      symbol.metadata!.typeParameters = typeParams
    }
    // SDJ-15: the type parameters are DECLARATIONS, and until now they existed only as the
    // string list above while the declared-type walk published `references` edges to them.
    // Emitted for every type handler, whether or not the string list came out non-empty, so a
    // shape `extractScalaTypeParameters` misses cannot silently keep the edges unresolved.
    this.emitScalaTypeParameterSymbols(node, symbol.name, symbol.kind, node.type, symbols)

    const extendsClause = this.findChild(node, "extends_clause")
    if (extendsClause) {
      const supertypes = this.extractSupertypes(extendsClause)
      symbol.metadata!.superTypes = supertypes.map((s) => s.name)
      for (let i = 0; i < supertypes.length; i++) {
        relationships.push({
          source: symbol.name,
          target: supertypes[i].name,
          // FLEET MIXIN RULING (2026-10-19, Lead): position 0 is the single
          // supertype `extends`; positions >=1 are MIXIN COMPOSITION and publish
          // `mixes_in`, the canonical value for `class A with M` / Ruby
          // `include/extend/prepend` / Dart `with`. They are NOT `implements`
          // conformance (the implements value is ruled NOT-APPLICABLE for scala;
          // the false-negative-if-conformance-without-composition falsifier is in
          // the lane's SCALA-CENSUS.md). This shape is the same for the
          // object handler below.
          type: i === 0 ? ASTEngine.RelationshipType.Extends : ASTEngine.RelationshipType.MixesIn,
          // S1.4: explicit structural confidence (1.0) — undefined is
          // classifier-defaulted today but downstream >= 0.7 filters read
          // the field directly.
          confidence: 1.0,
          // M59 (#825): the parent's OWN line, not the clause's.
          line_number: supertypes[i].line,
          metadata: { isTrait: i > 0 },
        })
      }
    }

    return symbol
  }

  private handleObject(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
    exports: ASTEngine.ExportInfo[],
    patternsObj: Record<string, boolean>,
    parent: ASTEngine.UniversalSymbol | null,
  ): ASTEngine.UniversalSymbol | null {
    const name = this.extractIdentifier(node, "name")
    if (!name) return null

    const mods = this.collectModifiers(node)
    const isCase = this.isCaseClass(node)
    const isSealed = mods.has("sealed")

    const symbol = this.createSymbol(name, ASTEngine.SymbolKind.Module, node, parent, {
      type: "object",
      isObject: true,
      isCaseObject: isCase,
      isSealed,
      scalaSpecific: true,
      isStatic: true,
    })

    ;(symbol as any).isStatic = true

    symbols.push(symbol)

    // S1.5: nested objects must not export (top-level guard, same as class).
    // M49 JVM-closure exports invariant: a companion object shares its
    // class's NAME (class Service + object Service), so the object's export
    // entry duplicates the class's — the F3 export-uniqueness gate (see
    // run-fixtures.ts) rejects duplicate export names. The class is the
    // importable unit; the companion resolves through it. Suppressed only
    // when a same-name type export already exists in THIS file.
    if (this.isPublic(node) && !parent && !exports.some((e) => e.name === symbol.name)) {
      exports.push({
        name: symbol.name,
        kind: ASTEngine.SymbolKind.Module,
        range: symbol.range,
      })
    }

    const typeParams = this.extractScalaTypeParameters(node)
    if (typeParams.length > 0) {
      symbol.genericParameters = typeParams
      symbol.metadata!.typeParameters = typeParams
    }
    // SDJ-15: the type parameters are DECLARATIONS, and until now they existed only as the
    // string list above while the declared-type walk published `references` edges to them.
    // Emitted for every type handler, whether or not the string list came out non-empty, so a
    // shape `extractScalaTypeParameters` misses cannot silently keep the edges unresolved.
    this.emitScalaTypeParameterSymbols(node, symbol.name, symbol.kind, node.type, symbols)

    const extendsClause = this.findChild(node, "extends_clause")
    if (extendsClause) {
      const supertypes = this.extractSupertypes(extendsClause)
      symbol.metadata!.superTypes = supertypes.map((s) => s.name)
      for (let i = 0; i < supertypes.length; i++) {
        relationships.push({
          source: symbol.name,
          target: supertypes[i].name,
          // FLEET MIXIN RULING (2026-10-19, Lead): position 0 is the single
          // supertype `extends`; positions >=1 are MIXIN COMPOSITION and publish
          // `mixes_in`, the canonical value for `class A with M` / Ruby
          // `include/extend/prepend` / Dart `with`. They are NOT `implements`
          // conformance (the implements value is ruled NOT-APPLICABLE for scala;
          // the false-negative-if-conformance-without-composition falsifier is in
          // the lane's SCALA-CENSUS.md). This shape is the same for the
          // object handler below.
          type: i === 0 ? ASTEngine.RelationshipType.Extends : ASTEngine.RelationshipType.MixesIn,
          confidence: 1.0,
          line_number: extendsClause.startPosition.row + 1,
          metadata: { isTrait: i > 0 },
        })
      }
    }

    return symbol
  }

  private handleTrait(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
    exports: ASTEngine.ExportInfo[],
    patternsObj: Record<string, boolean>,
    parent: ASTEngine.UniversalSymbol | null,
  ): ASTEngine.UniversalSymbol | null {
    const name = this.extractIdentifier(node, "name")
    if (!name) return null

    const mods = this.collectModifiers(node)
    const isSealed = mods.has("sealed")
    if (isSealed) patternsObj["Sealed Types"] = true

    const symbol = this.createSymbol(name, ASTEngine.SymbolKind.Interface, node, parent, {
      type: "trait",
      isTrait: true,
      scalaSpecific: true,
      isSealed,
    })
    symbols.push(symbol)

    // S1.5: nested traits must not export (top-level guard, same as class).
    if (this.isPublic(node) && !parent) {
      exports.push({
        name: symbol.name,
        kind: ASTEngine.SymbolKind.Interface,
        range: symbol.range,
      })
    }

    const typeParams = this.extractScalaTypeParameters(node)
    if (typeParams.length > 0) {
      symbol.genericParameters = typeParams
      symbol.metadata!.typeParameters = typeParams
    }
    // SDJ-15: the type parameters are DECLARATIONS, and until now they existed only as the
    // string list above while the declared-type walk published `references` edges to them.
    // Emitted for every type handler, whether or not the string list came out non-empty, so a
    // shape `extractScalaTypeParameters` misses cannot silently keep the edges unresolved.
    this.emitScalaTypeParameterSymbols(node, symbol.name, symbol.kind, node.type, symbols)

    const extendsClause = this.findChild(node, "extends_clause")
    if (extendsClause) {
      const supertypes = this.extractSupertypes(extendsClause)
      symbol.metadata!.superTypes = supertypes.map((s) => s.name)
      for (let i = 0; i < supertypes.length; i++) {
        relationships.push({
          source: symbol.name,
          target: supertypes[i].name,
          // FLEET MIXIN RULING (2026-10-19): a trait's own supertype list is
          // the same composition construct — position 0 stays `extends`, every
          // further trait in the list is `mixes_in` (it is not interface
          // conformance; implements is ruled NOT-APPLICABLE for scala).
          type: i === 0 ? ASTEngine.RelationshipType.Extends : ASTEngine.RelationshipType.MixesIn,
          confidence: 1.0,
          // M59 (#825): the parent's OWN line, not the clause's.
          line_number: supertypes[i].line,
          metadata: { isTrait: i > 0 },
        })
      }
    }

    return symbol
  }

  private handleEnum(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
    exports: ASTEngine.ExportInfo[],
    patternsObj: Record<string, boolean>,
    parent: ASTEngine.UniversalSymbol | null,
  ): ASTEngine.UniversalSymbol | null {
    const name = this.extractIdentifier(node, "name")
    if (!name) return null

    const symbol = this.createSymbol(name, ASTEngine.SymbolKind.Enum, node, parent, { type: "enum", scala3: true })
    symbols.push(symbol)
    patternsObj["Scala 3 Enums"] = true

    // S1.5: nested enums must not export; S1-NEW-1: enum HERITAGE — the old
    // handleEnum never looked at extends_clause, so `enum Color(val hex: Int)
    // extends Serializable` emitted ZERO extends edges and NO superTypes
    // metadata — and the oracle never derived it either (a J3-class shared
    // blind spot the differential could never catch; probe s1-probe3). The
    // extractor + walk mirror handleTrait (all supertypes are extends).
    if (this.isPublic(node) && !parent) {
      exports.push({ name: symbol.name, kind: ASTEngine.SymbolKind.Enum, range: symbol.range })
    }

    const enumExtends = this.findChild(node, "extends_clause")
    if (enumExtends) {
      const supertypes = this.extractSupertypes(enumExtends)
      symbol.metadata!.superTypes = supertypes.map((s) => s.name)
      for (let i = 0; i < supertypes.length; i++) {
        const st = supertypes[i]
        relationships.push({
          source: name,
          target: st.name,
          // FLEET MIXIN RULING (2026-10-19): same extends_clause composition
          // construct — first supertype extends, further ones mixes_in.
          type: i === 0 ? ASTEngine.RelationshipType.Extends : ASTEngine.RelationshipType.MixesIn,
          confidence: 1.0,
          // M59 (#825): the parent's OWN line, not the clause's.
          line_number: st.line,
          metadata: { isTrait: true },
        })
      }
    }

    // SCD6b: enum constructor params (class_parameters > class_parameter,
    // identical shape to handleClass) — mirror handleClass: constructor
    // symbol + val-param property symbols. `enum Planet(val mass: Double)`
    // previously emitted NO constructor and NO mass field; every case of
    // the enum carries that field.
    const enumParamsNode = this.findChild(node, "class_parameters")
    if (enumParamsNode) {
      // S1.1: stub-parent id qualification (see handleClass).
      // Same rule as handleClass: the stub parent and the ownerName overrides
      // carry the STRIPPED name, or an enum declared ``enum `odd name` `` would
      // publish `contains` edges from a spelling no symbol has.
      const ownerName = stripScalaQuoting(name)
      const idStub = { id: ownerName, name: ownerName } as unknown as ASTEngine.UniversalSymbol
      const ctor = this.createSymbol("constructor", ASTEngine.SymbolKind.Constructor, enumParamsNode, idStub, {
        type: "constructor",
        ownerName,
        ownerKind: ASTEngine.SymbolKind.Enum,
        scalaSpecific: true,
      })
      ctor.ownerName = ownerName
      // S1.15: ctor parameter payload (enum parity with handleClass).
      const ctorParams: ASTEngine.Parameter[] = []
      symbols.push(ctor)

      for (let i = 0; i < enumParamsNode.namedChildCount; i++) {
        const cp = enumParamsNode.namedChild(i)
        if (cp?.type !== "class_parameter") continue
        const pName = cp.childForFieldName("name")?.text
        if (!pName) continue
        const paramType = cp.childForFieldName("type")?.text
        if (paramType) ctorParams.push({ name: pName, type: paramType, isImplicit: false })
        const pMods = this.collectModifiers(cp)
        const isVal = pMods.has("val")
        const isVar = pMods.has("var")
        if (isVal || isVar) {
          const prop = this.createSymbol(pName, ASTEngine.SymbolKind.Property, cp, idStub, {
            type: isVar ? "var" : "val",
            isConstructorProperty: true,
            ownerName,
            ownerKind: ASTEngine.SymbolKind.Enum,
          })
          prop.ownerName = ownerName
          symbols.push(prop)
        }
      }
      if (ctorParams.length > 0) ctor.parameters = ctorParams
    }

    // Enum cases: simple_enum_case (`case Red`) and full_enum_case
    // (`case Red extends Color(0xff0000)` / `case B(val x: Int) extends E`).
    const walkEnumBody = (n: Node) => {
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (!c) continue
        if (c.type === "simple_enum_case" || c.type === "full_enum_case") {
          const caseName = this.findChildIdentifier(c)
          if (caseName) {
            const member = this.createSymbol(caseName, ASTEngine.SymbolKind.EnumMember, c, symbol, {
              type: "enum_case",
              // stripped, like every other ownerName (see handleClass): a case
              // declared ``case `type` `` must not source its `contains` edge
              // from a spelling the symbol index does not hold.
              ownerName: stripScalaQuoting(name),
              ownerKind: ASTEngine.SymbolKind.Enum,
              scala3: true,
            })
            member.ownerName = stripScalaQuoting(name)
            symbols.push(member)
          }
        } else {
          walkEnumBody(c)
        }
      }
    }
    const enumBody = this.findChild(node, "enum_body")
    if (enumBody) walkEnumBody(enumBody)

    return symbol
  }

  private handleTypeAlias(node: Node, symbols: ASTEngine.UniversalSymbol[], parent: ASTEngine.UniversalSymbol | null, exports: ASTEngine.ExportInfo[]) {
    const name = this.extractIdentifier(node, "name")
    if (!name) return

    const symbol = this.createSymbol(name, ASTEngine.SymbolKind.Type, node, parent, { isTypeAlias: true })
    symbols.push(symbol)

    // M60 ontology: a type alias is part of the export surface exactly when the
    // val/def next to it is. `package object io { type PlainFile = … }`
    // (src/compiler/scala/tools/nsc/io/package.scala:27) is reachable as
    // `io.PlainFile` — `import io._` brings it in — while the `val File` two
    // lines up WAS exported, because handleVariable has an export path and this
    // handler had none. Found by the lane's adjudicator as ANALYZER-ONLY/ORACLE-
    // ONLY pairs on that file; the asymmetry is the finding, not the magnitude.
    //
    // `parent` is null inside a `package object` as well as at the file's top
    // level, and both are package-level surfaces in Scala, which is why the
    // guard is the same one every other declaration uses rather than a new one.
    if (this.isPublic(node) && !parent) exports.push({ name, kind: ASTEngine.SymbolKind.Type, range: symbol.range })
  }

  // ───────────────────────────────────────────────────────────────────────
  // Scala 3 EXPORT CLAUSE -> `exports` relationships.
  //
  // The lane handover recorded `exports` as silent and the census measured the
  // construct present: `export_declaration` — 277 nodes in 158 files of the
  // 18,965-file population (script/m14/tmp/scala3-ontology-census.ts), e.g.
  // compiler/src/dotty/tools/dotc/core/Flags.scala, library/src/scala/
  // NamedTuple.scala. So this is a GAP, not an absence, and a prose ruling
  // ("Scala has no export construct") would have been wrong on 277 measured
  // nodes — the ontology gate's founding premise.
  //
  // THE RECONSTRUCTION, and why child position cannot do it. The natural first
  // rule — "everything before the last named child is the qualifier, the last
  // named child is the selection" — is wrong on real corpus shapes, measured in
  // script/m14/tmp/scala3-export-reconstruct-census.mts:
  //
  //   * `export toppingPrice.apply, crustPrice.apply, crustPrice.unlift`
  //     (tests/neg/i20511-1.scala) parses with SIX `field: path` children and
  //     NO selection node at all. The positional rule reads the qualifier as
  //     "toppingPrice.apply.crustPrice.apply.crustPrice" — three unrelated
  //     exportees fused into one nonsense path. The FIELD is what separates
  //     them: a `,` terminates the exportee and the path children after it
  //     begin the next one.
  //   * the anonymous `.` between path segments does NOT consistently carry
  //     `field: path` (it does between two path segments, it does NOT before a
  //     selection node), so it has to be skipped by node type, not by field.
  //
  // With that, the rule reconstructs 277 of 277 declarations and produces 280
  // exportees. The first version of the rule reconstructed 90 of 277; the
  // 187 it missed were all wildcards and selector lists, which is why the
  // coverage number is printed rather than asserted.
  //
  // WHAT AN EDGE IS. A Scala 3 export clause re-publishes members of another
  // object under the enclosing declaration's own name. So the edge reads
  //     <enclosing declaration>  exports  <exported name>
  // which is the same shape makefile/python/zig emit (module -> name) and the
  // shape parallel-indexer's file-level `exports` section expects. The
  // QUALIFIER is carried in metadata rather than glued into the target: it is
  // the SOURCE path of the member, not part of the name the export publishes,
  // and gluing it would produce targets no symbol in the graph is named by.
  //
  // CONFIDENCE. 1.0 on a NAMED exportee: the name is written in the clause, so
  // there is nothing inferred. A wildcard exportee (`export X._`, 133 of the
  // 277 declarations) names no member, so an edge naming one would be
  // fabricated; it is published at 0.7 with `reasonCode: "export-wildcard"` and
  // an `isWildcard` flag, which makes it countable as a heuristic per
  // M14-HONESTY-CONTRACT §4 rather than silently indistinguishable from the
  // named ones.
  //
  // ENDPOINT RESOLUTION. The source is the enclosing declaration's name, which
  // is a symbol the same walk publishes, so it resolves. The target is a member
  // name that is usually NOT a symbol in this file (it lives on the qualifier's
  // object), so it resolves externally or not at all — which is the same
  // position every `references` import edge is already in, and is why the
  // qualifier goes in metadata where a consumer can still find it.
  private handleExportClause(
    node: Node,
    relationships: ASTEngine.UniversalRelationship[],
    parent: ASTEngine.UniversalSymbol | null,
  ): void {
    interface Exportee { prefix: string[]; selKind: string; src: Node; names: string[]; exportedAs?: string }

    const SELECTION_TYPES = new Set(["namespace_selectors", "namespace_wildcard", "as_renamed_identifier"])
    const exportees: Exportee[] = []
    let pathParts: string[] = []
    // The NODE each path segment came from. Without it the line of a plain
    // `export a.b` edge would be the declaration's first line rather than the
    // line `b` is written on, which is the class #825 closed everywhere else in
    // this file.
    let pathNodes: Node[] = []

    for (let i = 0; i < node.childCount; i++) {
      const c = node.child(i)
      if (!c) return // an unreadable child: publish nothing rather than guess
      const t = c.type
      const field = node.fieldNameForChild(i) ?? ""

      if (t === "export") continue
      if (t === ",") {
        // A comma ends the exportee. `export a.b, c.d` is two exportees, and the
        // path children after the comma start the next one.
        if (pathParts.length === 0) continue
        const leaf = pathParts.pop()!
        const leafNode = pathNodes.pop() ?? c
        exportees.push({ prefix: pathParts, selKind: "identifier", src: leafNode, names: [leaf] })
        pathParts = []
        pathNodes = []
        continue
      }
      // The separator between path segments is never a name, and it does not
      // consistently carry `field: path` (it does between two path segments,
      // it does not before a selection node), so it is skipped by node type.
      if (t === ".") continue
      // scala3's semanticdb `.expect.scala` format parks an ASSERTION comment
      // in the qualifier (`export decode/*->...Codec#decode.*/._`) and in the
      // selector list. A comment names nothing; treating it as a segment would
      // publish the comment text as a path.
      if (c.isNamed && t === "block_comment") continue

      if (c.isNamed && SELECTION_TYPES.has(t)) {
        if (field !== "") continue // a selection is never a path segment
        if (t === "namespace_wildcard") {
          // `export X._` / `export X.*` — no member is named.
          exportees.push({ prefix: pathParts.slice(), selKind: t, src: c, names: [] })
        } else if (t === "namespace_selectors") {
          // One edge PER SELECTOR, each on the line that selector is written
          // on. A single shared `src` would put every name of a multi-line
          // `export Target.{ alpha,\n beta,\n gamma }` on the `export`
          // line, which is the class #825 closed everywhere else in this file:
          // `alpha` is written on line 3, not line 2.
          const picked: Array<{ name: string; node: Node; exportedAs?: string }> = []
          // A `_` / `*` selector INSIDE a selector list means "the rest of this
          // object's members" — `export printUnit.{status => _, _}`
          // (tests/pos/reference/exports.scala:21) exports `status` and then
          // everything else on printUnit. It names no member, so it must not
          // become a target: the first version published `Copier exports *` at
          // confidence 1.0, and `*` is not a legal Scala identifier, so that
          // edge had an endpoint nothing could ever resolve. The same class as
          // the `unknown` placeholder banned by rule R7
          // (validation/m60/ledger.json), reached by a different route.
          // It becomes a wildcard exportee on the QUALIFIER instead, which is
          // the scope the clause really does re-publish.
          let innerWildcard = false
          for (let j = 0; j < c.namedChildCount; j++) {
            const s = c.namedChild(j)
            if (!s || (s.isNamed && s.type === "block_comment")) continue
            if (s.type === "namespace_wildcard") { innerWildcard = true; continue }
            const nm = this.exportSelectorName(s)
            if (nm === null) continue
            // A selector can rename too: `export p.{ epsilon as eps }`.
            const alias = this.exportSelectorAlias(s)
            picked.push({ name: nm, node: s, ...(alias && alias !== "*" ? { exportedAs: alias } : {}) })
          }
          for (const pk of picked) {
            exportees.push({ prefix: pathParts.slice(), selKind: t, src: pk.node, names: [pk.name], ...(pk.exportedAs ? { exportedAs: pk.exportedAs } : {}) })
          }
          if (innerWildcard && pathParts.length > 0) {
            exportees.push({ prefix: pathParts.slice(), selKind: "namespace_wildcard", src: c, names: [] })
          }
        } else {
          // `x as y` — the SOURCE member is the first identifier; `as _` means
          // "no rename", so the published name stays the source name.
          const srcNode = c.namedChild(0)
          const srcName = srcNode ? this.exportSelectorName(srcNode) : null
          if (srcName !== null) {
            const alias = this.exportSelectorAlias(c)
            exportees.push({ prefix: pathParts.slice(), selKind: t, src: srcNode ?? c, names: [srcName], ...(alias && alias !== "*" ? { exportedAs: alias } : {}) })
          }
        }
        pathParts = []
        pathNodes = []
        continue
      }

      if (field === "path") {
        if (c.isNamed) { pathParts.push(c.text); pathNodes.push(c) }
        continue
      }
      return // an unrecognised child: publish nothing rather than a guess
    }
    if (pathParts.length > 0) {
      const leaf = pathParts.pop()!
      const leafNode = pathNodes.pop() ?? node
      exportees.push({ prefix: pathParts, selKind: "identifier", src: leafNode, names: [leaf] })
    }
    if (exportees.length === 0) return

    // The SOURCE endpoint. An export clause with no enclosing declaration is a
    // TOP-LEVEL export — legal Scala 3, and 39 of the 277 measured declarations
    // are one (tests/pos/i11141.scala, tests/pos/i13476.scala and the
    // package-level exports in tests/neg/package-export/package.scala). Those
    // publish no owner symbol to point at, so they are sourced at the FILE_MODULE
    // sentinel "(file)" — the family sentinel for "this FILE, as a unit"
    // (FLEET SENTINEL RULING 2026-10-19, Lead: "(script)" is the STATEMENT-scope
    // sentinel and must never name a FILE-as-a-unit source) — never at a
    // fabricated type name.
    const source = parent?.name ?? RealScalaAnalyzer.FILE_MODULE
    const seen = new Set<string>()

    for (const e of exportees) {
      const qualifier = e.prefix.join(".")
      if (e.names.length === 0) {
        // A wildcard exportee: the clause re-publishes EVERY member of the
        // qualifier, and no member is written. The edge is real (this
        // declaration does export that object's surface) but it names a scope,
        // not a symbol, so it is a heuristic edge and says so.
        if (qualifier.length === 0) continue
        const key = `${source}|${qualifier}|*`
        if (seen.has(key)) continue
        seen.add(key)
        relationships.push({
          source,
          target: qualifier,
          type: ASTEngine.RelationshipType.Exports,
          confidence: 0.7,
          line_number: e.src.startPosition.row + 1,
          metadata: { isExportClause: true, isWildcard: true, reasonCode: "export-wildcard", exportKind: "all_members", evidenceClass: "structural" },
        })
        continue
      }
      for (const nm of e.names) {
        // `as y` renames on export: the PUBLISHED name is the alias.
        const published = e.exportedAs ?? nm
        const target = stripScalaQuoting(published)
        if (target.length === 0 || target === "throws") continue
        // Rule R7 in its general form (validation/m60/ledger.json): no edge
        // endpoint may be a placeholder literal. `_` and `*` are the spellings
        // Scala uses for "no name here", and `unknown` is this repository's
        // banned placeholder; a target equal to any of them names nothing.
        // Enumerated, not pattern-matched, because each one was checked against
        // what the grammar can declare.
        if (target === "_" || target === "*" || target === "unknown" || target === "?") continue
        const key = `${source}|${target}`
        if (seen.has(key)) continue
        seen.add(key)
        relationships.push({
          source,
          target,
          type: ASTEngine.RelationshipType.Exports,
          confidence: 1.0,
          // M59 (#825): the exported name is written in the clause, so the line
          // is where that NAME is written — the selector's own line inside a
          // selector list, the leaf segment's own line for `export a.b`, and
          // never the declaration's first line.
          line_number: e.src.startPosition.row + 1,
          metadata: {
            isExportClause: true,
            exportKind: e.exportedAs ? "renamed" : "named",
            ...(qualifier.length > 0 ? { exportFrom: qualifier } : {}),
            ...(e.exportedAs ? { exportedAs: stripScalaQuoting(e.exportedAs) } : {}),
            evidenceClass: "structural",
          },
        })
      }
    }
  }

  /** The RENAMING alias one selector publishes, or null when it does not
   *  rename. `x as y` / `x => y` publish `y`; `x as _` / `x => _` publish `x`,
   *  which is why `_` and `*` are never returned as an alias. */
  private exportSelectorAlias(sel: Node): string | null {
    const t = sel.type
    if (t !== "as_renamed_identifier" && t !== "arrow_renamed_identifier") return null
    if (sel.namedChildCount < 2) return null
    const last = sel.namedChild(sel.namedChildCount - 1)
    if (!last) return null
    const txt = last.text
    // `_` is the "no rename" spelling, not a name anybody can spell.
    if (txt === "_" || txt === "*") return null
    return this.exportSelectorName(last)
  }

  /** The member name ONE selector contributes, or null when it contributes
   *  none. `as`/`=>` forms contribute their SOURCE name; the alias is read
   *  separately so the caller can record the rename. */
  private exportSelectorName(sel: Node): string | null {
    const t = sel.type
    if (t === "identifier" || t === "operator_identifier" || t === "type_identifier") return sel.text
    if (t === "generic_type") {
      // `export defaults.{given Ring[Int]}` — the exported TYPE is its head.
      const head = sel.namedChild(0)
      return head ? this.exportSelectorName(head) : null
    }
    if (t === "as_renamed_identifier" || t === "arrow_renamed_identifier") {
      const src = sel.namedChild(0)
      return src ? this.exportSelectorName(src) : null
    }
    if (t === "namespace_wildcard") return "*"
    return null
  }

  private handleGiven(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
    exports: ASTEngine.ExportInfo[],
    patternsObj: Record<string, boolean>,
    parent: ASTEngine.UniversalSymbol | null,
  ): ASTEngine.UniversalSymbol | null {
    patternsObj["Given/Using (Scala 3)"] = true
    patternsObj["Contextual Abstractions"] = true

    // M60/S6: the given's name is its `name:` FIELD and nothing else.
    //
    // The old read was `findChildIdentifier(node)` — the first DIRECT named
    // child of type `identifier` — which is wrong for a given in a way that is
    // invisible in a snippet and loud in a corpus: an ANONYMOUS given has no
    // `name:` field, and its BODY is often a bare identifier, so the body was
    // published as the given's name.
    //
    //   given Show[String] = ShowAny   -> published as `ShowAny`
    //   given given Context = this      -> published as `this`
    //   given ArgsSummary = state0      -> published as `state0`
    //
    // Two failures in one: the declared name (there is none) is invented, and
    // every such given in one owner then publishes the SAME name — in
    // Formatting.scala, 24 `given Show[X] = ShowAny` lines collapse onto the
    // single name `ShowAny`, which is ALSO a real `object ShowAny` in the file.
    // Measured on 400 files (script/m14/tmp/scala-given-body-census.ts):
    // scala3 has 85 anonymous givens, 40 of which carry a bare-identifier child,
    // and 28 of the 40 publish a name another symbol under the same owner
    // already holds. cats-effect has no given at all, so the corpus split is
    // 40/0.
    //
    // A named given still carries the name in the same field, and the field's
    // node type varies with the name (`given myOrd: ...` is an `identifier`,
    // `given + : Ord[Int] with ...` an `operator_identifier`) — which is why the
    // field is read rather than a node type matched.
    const explicitName = node.childForFieldName("name")?.text ?? null
    // S1.21 (M49 #715): anonymous given names were derived from the SOURCE
    // ROW (`given_${node.startPosition.row + 1}`), so any edit ABOVE the given
    // silently renamed the symbol and broke every stored reference. A stable
    // per-file COUNTER (first-anonymous = 1) is rename-stable under upstream
    // edits (only intra-file ordering shifts count, which re-analysis
    // recomputes atomically).
    if (!explicitName) this.givenCounter += 1
    const name = explicitName || `given_${this.givenCounter}`

    const symbol = this.createSymbol(name, ASTEngine.SymbolKind.Constant, node, parent, {
      type: "given",
      isGiven: true,
      scala3: true,
      anonymous: !explicitName,
    })
    symbols.push(symbol)
    // S1.21b: a NAMED given is a public top-level value — it is callable,
    // importable, and takes part in implicit resolution exactly like a val.
    // The old handler had no export path at all, so `given myOrd: Ordering[Int]`
    // vanished from the public API surface.
    if (explicitName && this.isPublic(node) && !parent) {
      exports.push({ name: symbol.name, kind: ASTEngine.SymbolKind.Constant, range: symbol.range })
    }
    return symbol
  }

  private handleFunction(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
    exports: ASTEngine.ExportInfo[],
    patternsObj: Record<string, boolean>,
    parent: ASTEngine.UniversalSymbol | null,
  ): ASTEngine.UniversalSymbol | null {
    const name = this.extractIdentifier(node, "name")

    let extensionReceiverType: string | undefined
    // M59 #825 follow-through (found by the oracle at HEAD, scala3
    // tests/warn/ext-override.scala): the use of the receiver TYPE is written
    // where the type node is — `extension (x: Bla)` names Bla on the extension
    // line, which need not be the method's line. The old stamp took the
    // method's declaration node, so a multi-line extension claimed a line its
    // name is not written on — the exact class #825 closed everywhere else.
    let extensionReceiverTypeNode: Node | null = null
    {
      // index-loop idiom, consistent with every other traversal in this file
      let anc: Node | null = node.parent
      while (anc) {
        if (anc.type === "extension_definition") {
          for (let i = 0; i < anc.namedChildCount; i++) {
            const pc = anc.namedChild(i)
            if (!pc || pc.type !== "parameters") continue
            if (pc.namedChildCount > 0 && pc.namedChild(0)) {
              const p0 = pc.namedChild(0)!
              for (let j = 0; j < p0.namedChildCount; j++) {
                const tc = p0.namedChild(j)
                if (tc && this.isExtensionReceiverTypeNode(tc.type)) {
                  // Nullable-extension receiver `String.?(...)` (Scala 3):
                  // strip ONE trailing ? — the old /\?$/ anchor is exact.
                  const t = tc.text
                  extensionReceiverType = t.endsWith("?") ? t.slice(0, -1) : t
                  extensionReceiverTypeNode = tc
                  break
                }
              }
            }
            break
          }
          break
        }
        if (anc.type === "class_definition" || anc.type === "trait_definition" || anc.type === "object_definition") break
        anc = anc.parent
      }
    }
    if (!name) return null

    // R7 (measured: 1,336 endpoints over 209 files on the 9,353-file corpus —
    // see isKeywordUsedAsName). `def this(...)` is an AUXILIARY CONSTRUCTOR,
    // not a method named `this`. The grammar fills the node's `name:` field with
    // the keyword, so the generic handler below would publish a method symbol
    // named `this` and every edge sourced at it would name a member no file
    // declares.
    //
    // It is handled as what it IS — a constructor of the enclosing class. The
    // class already owns a `constructor` symbol carrying the PRIMARY
    // constructor's parameters, and an auxiliary constructor is not reachable
    // by name in Scala either (`new C(a, b)` binds the class, never the
    // auxiliary). So the honest publication is: no new symbol, the parameters
    // folded into the owner's constructor payload, and the body's relationships
    // attributed to the OWNER. `return parent` makes the walk push the owner as
    // the parent for the auxiliary's body, which is what the rest of this
    // function does with `parent` — the auxiliary's `new Settings(error)` then
    // sources from `CompilerCommand`, which is a real symbol.
    //
    // Returning `parent` rather than a new symbol is also what keeps `contains`
    // honest: before, the class carried a member named `this` that no
    // declaration in the file spells.
    if (name === "this" && parent && (parent.kind === ASTEngine.SymbolKind.Class || parent.kind === ASTEngine.SymbolKind.Module)) {
      // Fold the auxiliary's parameter list into the constructor symbol the
      // class published, so the payload is not lost. Additive and deduped by
      // (name, type): a file may declare several auxiliary constructors that
      // differ only in arity, and each is a distinct signature.
      let ctor: ASTEngine.UniversalSymbol | undefined
      for (const s of symbols) {
        if (s.ownerName === parent.name && s.kind === ASTEngine.SymbolKind.Constructor && s.name === "constructor") { ctor = s; break }
      }
      if (ctor) {
        const existing = new Set((ctor.parameters ?? []).map((p) => `${p.name}:${p.type}`))
        const ps = ctor.parameters ?? (ctor.parameters = [])
        for (let i = 0; i < node.namedChildCount; i++) {
          const pn = node.namedChild(i)
          if (!pn || pn.type !== "parameters") continue
          for (let j = 0; j < pn.namedChildCount; j++) {
            const p = pn.namedChild(j)
            if (!p || p.type !== "parameter") continue
            const pname = p.childForFieldName("name")?.text || ""
            const ptype = p.childForFieldName("type")?.text || ""
            const key = `${pname}:${ptype}`
            if (existing.has(key)) continue
            existing.add(key)
            ps.push({ name: pname, type: ptype, isImplicit: false })
          }
        }
      }
      patternsObj["Auxiliary Constructors"] = true
      return parent
    }

    const isMethod =
      parent &&
      (parent.metadata?.type === "class" ||
        parent.metadata?.type === "trait" ||
        parent.metadata?.type === "object" ||
        parent.kind === ASTEngine.SymbolKind.Class ||
        parent.kind === ASTEngine.SymbolKind.Interface ||
        parent.kind === ASTEngine.SymbolKind.Module)

    const mods = this.collectModifiers(node)
    const isAbstract = node.type === "function_declaration" || mods.has("abstract")
    const isOverride = mods.has("override")
    const isImplicit = mods.has("implicit")
    const isInline = mods.has("inline_modifier") || mods.has("transparent_modifier")

    const parameters: ASTEngine.Parameter[] = []
    let returnType: string | undefined = undefined

    for (let i = 0; i < node.childCount; i++) {
      const child = node.child(i)
      if (!child) continue

      if (child.type === "parameters") {
        let hasImplicit = false
        // M60/SDJ-13c: this scanned NAMED children only, so it could never see
        // Scala 3's `using` — `using` is an ANONYMOUS token in this grammar:
        //
        //   parameters "(using ctx: Context)"  (childCount=4 named=1)
        //     [0] arguments       named=false  "("
        //     [1] using           named=false  "using"     <-- not a named child
        //     [2] parameter       named=true   "ctx: Context"
        //     [3] )               named=false  ")"
        //
        // So EVERY Scala 3 using parameter was published with isImplicit=false.
        // That is wrong on its own, and it also silently disabled SDJ-13b: the
        // elided signature only drops TRAILING implicit parameters, so with
        // `ctx: Context` not marked implicit the elided form was byte-identical
        // to the full one and an implementation that omits the clause still did
        // not pair with the declaration it implements. Scanned over ALL children,
        // which costs nothing and also still catches Scala 2's named `implicit`.
        for (let j = 0; j < child.childCount; j++) {
          const paramChild = child.child(j)
          if (paramChild && (paramChild.type === "implicit" || paramChild.type === "using")) {
            hasImplicit = true
            break
          }
        }
        for (let j = 0; j < child.namedChildCount; j++) {
          const paramNode = child.namedChild(j)
          if (!paramNode) continue
          if (paramNode.type === "parameter") {
            const paramName = paramNode.childForFieldName("name")?.text || ""
            const paramType = paramNode.childForFieldName("type")?.text || ""
            parameters.push({
              name: paramName,
              type: paramType,
              isImplicit: hasImplicit,
            })
            continue
          }
          // M60/SDJ-13: a Scala 3 `using` clause may OMIT the parameter name, and
          // then the grammar does not emit a `parameter` node at all — the type
          // sits directly under `parameters`:
          //
          //   def sourcePos(using Context)      -> parameters > type_identifier("Context")
          //   def sourcePos(using ctx: Context)  -> parameters > parameter("ctx: Context")
          //
          // Only the second shape was read, so the unnamed form produced an EMPTY
          // parameter list. That is not cosmetic: `overrideSig` is built from the
          // parameter TYPES, so an abstract `def sourcePos(using ctx: Context)` in
          // a trait and its unnamed implementation `def sourcePos(using Context)`
          // compared as `(Context)` against `()` and never paired, so the
          // implementation was not recognised as an override of it.
          //
          // Measured on a 2,000-file scala3 draw (differential --sample 2000):
          // 4 of the lane's 6 MISSING rows were exactly this — SourcePosition's
          // `sourcePos`, `startPos`, `endPos` and `focus` overriding `SrcPos`'s,
          // all four written `(using Context)` against a trait that writes
          // `(using ctx: Context)`. The name is recorded as "" because none is
          // written; `overrideSig` compares types, so the pair matches on the
          // thing that is actually written.
          const isTypeNode =
            paramNode.type.endsWith("_type") || paramNode.type.includes("type_identifier")
          if (isTypeNode) {
            parameters.push({ name: "", type: String(paramNode.text), isImplicit: true })
          }
        }
      }
    }

    const returnTypeNode = node.childForFieldName("return_type") || node.childForFieldName("type")
    if (returnTypeNode) {
      returnType = returnTypeNode.text
    }

    // S1.5b (M49 #715): enum methods leaked as free `Function` exports — the
    // isMethod check omits parent.kind === Enum (the enum body container is
    // the enum symbol but its metadata.type is "enum"), so `def hex` inside
    // `enum E` both misclassified AND exported at top level. Enum members
    // are methods of the enum (they need an enum instance).
    const isEnumMethod = parent?.kind === ASTEngine.SymbolKind.Enum || parent?.metadata?.type === "enum"
    const methodKind = isMethod || isEnumMethod ? ASTEngine.SymbolKind.Method : ASTEngine.SymbolKind.Function

    const symbol = this.createSymbol(
      name,
      methodKind,
      node,
      parent,
      {
        type: "function",
        parameters: parameters.length > 0 ? parameters : undefined,
        returnType,
        isAbstract,
        isOverride,
        isImplicit,
        isInline,
        // Scala 3 extension methods: the receiver lives on the enclosing
        // extension_definition's parameters, NOT on the function node, and
        // the wrapper never becomes a parent symbol. Detect via ancestors.
        isExtension: !!extensionReceiverType,
        // M60/SDJ-9: the receiver is SEMANTIC — a Scala 3 extension method is
        // in scope only for its receiver type — and it was recorded NOWHERE.
        // Two `isPackage` methods, one on AbstractFile and one on JFile,
        // published byte-identical symbols: same id (`FileUtils.isPackage`),
        // same kind, same owner, no field to tell them apart. Storing the
        // receiver is pure information gain and is what lets the identity pass
        // below separate them.
        extensionReceiver: extensionReceiverType,
        complexity: this.calculateScalaFunctionComplexity(node),
      },
    )

    symbols.push(symbol)

    // function-level generics: def map[R](...) — attach post-push (#383)
    const fnTypeParams = this.extractScalaTypeParameters(node)
    if (fnTypeParams.length > 0) {
      symbol.genericParameters = fnTypeParams
      symbol.metadata!.typeParameters = fnTypeParams
    }
    // SDJ-15: a METHOD's own type parameters are declarations in exactly the sense the
    // class case describes — `def map[R]` publishes `references -> R` today and nothing
    // answers to it. Same reader, same bare-name rule (java :1667 has the identical note).
    this.emitScalaTypeParameterSymbols(node, symbol.name, symbol.kind, node.type, symbols)

    // M60/SDJ-1: the polarity of this gate was INVERTED, and it is the whole of
    // SDJ-1's residual. `isMethod` asks whether the walk parent is a TYPE, so
    // `!isMethod` meant "emit the extension receiver only when the extension is
    // nested inside a METHOD" — and dropped it for the far more common shape,
    // an extension block directly in an object, class or trait. The rule has no
    // dependence on where the extension sits: a def inside an
    // `extension_definition` uses that extension's receiver type.
    //
    // Measured on 400 files (script/m14/tmp/scala-extension-census.ts):
    // scala3 has 131 extension blocks holding 648 defs; this gate published 237
    // of them and dropped 382. cats-effect has 0 extension blocks at all, which
    // is why a corpus-level reading of this gate looks clean there.
    //
    // The ORACLE carried the same inversion from the other side — its gate was
    // `/^\s*def\s/.test(node.text)`, which is false for a def carrying modifiers
    // (`private inline def isGlobalTerminal`) and true for a bare one. So the two
    // sides were wrong on COMPLEMENTARY subsets and agreed, by accident, only on
    // a plain def inside an extension nested in a type.
    if (extensionReceiverType) {
      relationships.push({
        source: name,
        target: extensionReceiverType,
        type: ASTEngine.RelationshipType.Uses,
        confidence: 0.9,
        // M59 (#825): the line belongs to the NAME — the receiver TYPE node,
        // not the method that uses it. `extension (x: Bla)` on its own line
        // puts `Bla` there; the method body follows below.
        line_number: (extensionReceiverTypeNode ?? node).startPosition.row + 1,
        metadata: { relationshipType: "scala_extension_method", isExtension: true },
      })
    }

    // S1.5 (family contract): only TOP-LEVEL public functions export — the
    // old push skipped isMethod but not local functions (`def inner` inside
    // `def outer` escaped as a top-level export) nor enum methods (5b above).
    if (this.isPublic(node) && methodKind === ASTEngine.SymbolKind.Function && !parent) {
      exports.push({
        name: symbol.name,
        kind: ASTEngine.SymbolKind.Function,
        range: symbol.range,
      })
    }

    if (name === "apply") patternsObj["Factory Pattern (apply)"] = true
    if (name === "unapply" || name === "unapplySeq") patternsObj["Extractor Pattern (unapply)"] = true

    return symbol
  }

  private handleVariable(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
    exports: ASTEngine.ExportInfo[],
    parent: ASTEngine.UniversalSymbol | null,
  ): void {
    // Skip LOCAL variables inside function bodies (val/var declared in a
    // method/extension/lambda body are not project-level symbols — matches
    // the Kotlin contract where `val store` inside `createService()` is not
    // emitted). Class-level and top-level val/var ARE emitted.
    let ancestor = node.parent
    while (ancestor) {
      if (
        ancestor.type === "function_definition" ||
        ancestor.type === "function_declaration" ||
        ancestor.type === "lambda_expression" ||
        (ancestor.type === "block" && ancestor.parent?.type === "function_definition")
      ) {
        return
      }
      if (
        ancestor.type === "class_definition" ||
        ancestor.type === "trait_definition" ||
        ancestor.type === "object_definition" ||
        ancestor.type === "enum_definition" ||
        // M49/M37 #866: `template_body` is the body of an anonymous class
        // (`new Runnable { val field = target() }`). A val/var written
        // directly in it is a MEMBER of that type, not a local of the method
        // the literal happens to sit in — so the boundary check comes first,
        // exactly like the three named type forms above. Pre-fix the scan
        // walked past the body, reached the enclosing `def`, and dropped the
        // member entirely (java/groovy emit `property field
        // owner=anonymous_Runnable`). The body's PARENT must be the
        // instance_expression, otherwise this is a named/anonymous class body
        // handled by the branches above.
        (ancestor.type === "template_body" && ancestor.parent?.type === "instance_expression")
      ) {
        break
      }
      ancestor = ancestor.parent
    }

    // SCD9: ABSTRACT members parse as val_declaration / var_declaration (a
    // type clause with no initializer) while concrete ones are
    // val_definition / var_definition. The walk only handled the concrete
    // forms, so `trait Service { val name: String }` — every abstract
    // interface member — emitted NOTHING (abstract def was fixed earlier;
    // this is the same gap for fields). declarations carry the same name
    // child shape as definitions.
    let patternNode = node.childForFieldName("pattern")
    if (!patternNode) {
      for (let i = 0; i < node.childCount; i++) {
        const child = node.child(i)
        if (child && child.isNamed && child.type === "identifier") {
          patternNode = child
          break
        }
      }
    }
    if (!patternNode) return

    // S1.19 (M49 #715): tuple destructuring (`val (a, b) = pair`) parses the
    // name as a tuple_pattern — the old code emitted a literal "(a, b)"
    // symbol. Destructured fields are a run-time VALUE SHAPE, not declared
    // API symbols (there is no single symbol to name them); skip instead of
    // emitting garbage. Each element's USES are still emitted by the
    // expression collectors (the identifiers are ordinary reads).
    if (patternNode.type === "tuple_pattern") return

    // R7: a `val`/`var` whose PATTERN is the keyword `this`. The pinned grammar
    // accepts `val this = this` (scala3 test/files/pos/t8365.scala:7 — measured,
    // node shape `val_definition pattern: (identifier "this")`) even though the
    // language rejects the bare spelling, so the pattern node arrives carrying
    // the keyword and the generic path below published a property named `this`
    // plus `contains A -> this`.
    //
    // The guard is on the RAW pattern text, not the reserved set: an ESCAPED
    // `` val `this` = ... `` is a legal declaration whose published name drops
    // the backticks (M60 #924), and refusing it would drop a real member. The
    // auxiliary-constructor handler in handleFunction states the same rule.
    if (patternNode.text === "this") return

    // M60/S12: that refusal was for ONE of five pattern shapes, and the other
    // four published the PATTERN'S SOURCE TEXT as the symbol name. A `val`'s
    // pattern is a NAME only when it is a name; every other pattern is a
    // destructuring or matching shape with no single name to publish:
    //
    //   val State(queue, size) = s          -> `State(queue, size)`
    //   val selfRef :: regularRef = r       -> `selfRef :: regularRef`
    //   val vdef @ ValDef(_, tpt, rhs) = t  -> `vdef @ ValDef(_, tpt, rhs)`
    //   val _ = w                           -> `_`
    //   val s"${RootPackageName @ _}/" = rp  -> `s"${RootPackageName @ _}/"`
    //
    // None of them is spellable by a reference and none can be joined to
    // anything, so they are graph garbage with a name-shaped disguise — and the
    // analyzer's own rule (M60 #924, "quoting syntax is not part of a NAME",
    // createSymbol's "a SYNTHETIC name must be canonical") says a published name
    // is a NAME.
    //
    // The census is what makes the list exhaustive rather than a guess
    // (script/m14/tmp/scala-val-pattern-census.ts, 400 files each). scala3
    // 15,216 val/var definitions: identifier 14704, tuple_pattern 375,
    // case_class_pattern 91, infix_pattern 23, capture_pattern 10,
    // identifiers 8, operator_identifier 3, interpolated_string_expression 2.
    // cats-effect 3,577: identifier 3396, tuple_pattern 123, wildcard 54,
    // case_class_pattern 4. So the NAME shapes are `identifier`, `identifiers`
    // and `operator_identifier`; everything else is a pattern.
    //
    // Measured reach on the corpora: 2 published rows on a 400-file scala3 draw
    // (semanticdb/Scala3.scala:187-188, the symbolic-value string pattern — the
    // only one of the five that occurs at class/object level in that draw; the
    // rest sit inside methods and are already dropped by the function-scope
    // gate). All five are reachable at class or object level and are pinned by
    // validation/m14/fixtures/scala/m60-val-pattern-is-a-name.
    if (
      patternNode.type !== "identifier" &&
      patternNode.type !== "identifiers" &&
      patternNode.type !== "operator_identifier"
    ) return

    // M60 (#924, scala E): `val A, B = Value` declares TWO constants — the grammar
    // carries them as an `identifiers` node, and publishing its source text made
    // `A, B` one name that no reference can spell (measured: EnumerationTests.scala:3,
    // node shape in script/m14/tmp/c924-scala-val-shape.ts). Unlike the tuple_pattern
    // refused above (a run-time VALUE shape, S1.19), every child here IS a declared
    // name, so each is published as its own symbol over the definition's own range.
    const kind = node.type === "val_definition" || node.type === "val_declaration"
      ? ASTEngine.SymbolKind.Constant
      : ASTEngine.SymbolKind.Variable
    const declared: string[] = []
    if (patternNode.type === "identifiers") {
      for (let i = 0; i < patternNode.childCount; i++) {
        const child = patternNode.child(i)
        if (child && child.isNamed && child.type === "identifier") declared.push(child.text)
      }
    }
    if (declared.length === 0) declared.push(patternNode.text)
    for (const name of declared) {
      const symbol = this.createSymbol(name, kind, node, parent, { type: node.type, isAbstract: node.type === "val_declaration" || node.type === "var_declaration" })
      symbols.push(symbol)

      if (this.isPublic(node) && !parent) {
        exports.push({
          name: symbol.name,
          kind: kind,
          range: symbol.range,
        })
      }
    }
  }

  private handleInstantiation(
    node: Node,
    relationships: ASTEngine.UniversalRelationship[],
    parent: ASTEngine.UniversalSymbol | null,
  ) {
    // instance_expression :: type_identifier | arguments  (v0.26.2)
    // Top-level constructions (no enclosing symbol) are attributed to the
    // "(script)" sentinel rather than silently dropped - matches the
    // kotlin/groovy script-attribution convention (M14.1).
    const sourceName = parent?.name ?? "(script)"
    const typeNode = node.namedChild(0)
    if (!typeNode) return
    // M60 (#924, scala E): the instantiated NAME is the head type — a compound_type's
    // text carries the constructor ARGUMENTS, which are syntax, not a name.
    let typeName = this.scalaTypeHeadName(typeNode)
    // Scala renders type arguments with SQUARE brackets: List[(A, B)](args)
    // — targets must be clean base names, so strip bracketed type args in
    // both syntaxes iteratively (nested args List[(A[B], C)] need repeated
    // passes; the <> form arrives via generic_type nodes).
    let prevTypeName: string | undefined
    do {
      prevTypeName = typeName
      typeName = this.stripTypeArgs(typeName)
    } while (typeName !== prevTypeName)
    if (typeName && typeName !== "unknown") {
      relationships.push({
        source: sourceName,
        target: typeName,
        type: ASTEngine.RelationshipType.Instantiates,
        confidence: 0.9,
        line_number: typeNode.startPosition.row + 1,
        metadata: { isInstantiation: true },
      })
    }
  }

  private handleCall(
    node: Node,
    relationships: ASTEngine.UniversalRelationship[],
    patternsObj: Record<string, boolean>,
    parent: ASTEngine.UniversalSymbol | null,
  ) {
    const fnNode = node.childForFieldName("function")
      if (fnNode) {
        // Scala 3 quote/splice syntax ('{ ... }, 'Sym) and backtick literals:
        // callees beginning with a quote character are not method calls or
        // constructions. Previously they emitted bogus PascalCase
        // Instantiates edges on macro-heavy code (dotty compiler corpus).
        if (fnNode.text.startsWith("'") || fnNode.text.startsWith("`")) return
        // Matrix 1b payload: symbol-level qualified call list (#383).
        // Dotted path WITHOUT argument text (family contract with java):
        // raw fnNode.text embedded inner-call arguments on chains
        // (`db.list(user).map` was stored as "db.list(user).map").
        // SCD7: AFTER the curried-application guard — the push previously
        // ran BEFORE it, so `self.add(1)(2)` double-pushed "self.add" (once
        // from the outer wrapper, once from the inner call). The guard
        // returns for wrapper nodes, so pushing below it is exact.
        if (parent && fnNode.type !== "call_expression") {
          if (!parent.qualified_calls) parent.qualified_calls = []
          parent.qualified_calls.push(this.buildScalaCallPath(fnNode))
        }
        // Curried application wrapper: `self.add(1)(2)` parses as an outer
        // call_expression whose function is the inner call `self.add(1)`. The
        // inner call is visited separately by the walker and emits the correct
        // `calls → add` edge — emitting here too would produce the noise target
        // `self.add(1)` AND a duplicate `add` edge.
        if (fnNode.type === "call_expression") return
        // M60/S11: a `calls` / `instantiates` TARGET MUST BE A NAME, so the CALLEE must
        // be a name-bearing shape. `calledName = fnNode.text` below is a NAME only
        // for those shapes; for anything else it is the callee EXPRESSION, and the
        // edge becomes unmatchable garbage — the class the analyzer already
        // documents and fixed for `throw` (SCD4, "the raw node.text embedded the
        // whole construction with its arguments ... became a single unmatchable
        // References target") and had not fixed here.
        //
        // Two shapes were live on the corpora:
        //   instance_expression         a CURRIED CONSTRUCTION — `new
        //     LensRef[F, A, B](ref)(get, set)` parses as a call_expression whose
        //     function is the instance_expression, so the target was
        //     `new LensRef(ref)`. handleInstantiation already publishes the
        //     `instantiates` edge for the construction itself, so nothing is lost.
        //   infix_expression / parenthesized_expression — dotty's right-associative
        //     `/:` reads `deps /: f(x)` as a call whose function is the infix
        //     expression, so the target was the WHOLE expression, newlines and all
        //     (`!inIntersection\n || accountsFor(elem)\n || ...`).
        //
        // The allowlist is the census, not a guess
        // (script/m14/tmp/scala-callee-shape-census.ts, 400 files each):
        //   identifier 25081 / field_expression 18842 / call_expression 1824 /
        //   generic_function 300 / instance_expression 15 / infix_expression 10 /
        //   parenthesized_expression 9 / wildcard 4 / prefix_expression 2 /
        //   operator_identifier 1        (scala3)
        //   identifier 8063 / field_expression 9477 / call_expression 1560 /
        //   generic_function 711 / wildcard 12 / instance_expression 8   (cats-effect)
        // `wildcard` is excluded: `_(x)` applies a PLACEHOLDER lambda, and `_` is
        // not a name in the graph.
        //
        // This was a SHARED BLIND SPOT with deriveScalaEdges, which fell back to
        // the same node text, so the differential reported 0 unexplained while
        // both sides published the same garbage — the J3 class a differential
        // cannot catch by construction. Measured before the fix: 8 analyzer rows
        // on cats-effect and 34 on scala3 whose target contains a space or a
        // parenthesis, and every one of them was in the oracle too. A name cannot
        // contain a space or a parenthesis, so the census test is exact.
        const CALLEE_NAME_SHAPES = new Set([
          "identifier", "field_expression", "generic_function", "operator_identifier",
          "type_identifier", "stable_type_identifier",
        ])
        if (!CALLEE_NAME_SHAPES.has(fnNode.type)) return
        // S1.10 (M49 #715): a GENERIC function node (`generic_function`, e.g.
        // `foo.bar[Baz](1)`) is a call whose leaf must be extracted BEFORE the
        // bracket strip — the old code fell through with fnNode.text
        // ("foo.bar[Baz]"), left the dotted "foo.bar" as the Calls target, and
        // the oracle emitted the same dotted shape: a shared blind spot no
        // differential could catch (probe s1-probe3). Extract the LAST
        // identifier leaf, mirroring the field_expression path.
        let calledName = ""
        let isQualified = false
        // M59 (#825): the emitted line must be the CALLEE's line, not the
        // call_expression's. A call_expression starts at its receiver, so in a
        // multi-line chain every call in the chain inherits the line the chain
        // opened on: measured on cats-effect Example.scala, `…replicateA_(2)
        // .as(ExitCode(2))` — written on line 23 — was reported on line 22,
        // because the parenthesised group that opens the chain starts there.
        // The callee leaf's own position is the line the call is written on.
        let calleeNode: Node | null = null
        if (fnNode.type === "generic_function") {
          const leaves: Node[] = []
          const findLeaves = (nn: Node): void => {
            if (nn.type === "identifier") { leaves.push(nn); return }
            if (nn.type === "type_arguments") return
            for (let i = 0; i < nn.namedChildCount; i++) {
              const c = nn.namedChild(i)
              if (c) findLeaves(c)
            }
          }
          findLeaves(fnNode)
          if (leaves.length > 0) {
            calleeNode = leaves[leaves.length - 1]
            calledName = calleeNode.text
            isQualified = leaves.length > 1
          }
        } else {
          calledName = fnNode.text
          calleeNode = fnNode
          isQualified = fnNode.type === "field_expression"
          if (isQualified) {
            // obj.method — the leaf identifier is the method name
            //
            // The leaf set is `identifier` OR `operator_identifier`, and the
            // second disjunct is not decoration: `super.==(new AnyRef)` parses
            // as field_expression > value:(identifier "super")
            // field:(operator_identifier "=="), so collecting only `identifier`
            // found no leaf past the receiver and the edge published
            // `calls f4 -> super` — the RECEIVER as the callee, which names a
            // keyword no file declares (R7) and loses the method entirely.
            // Measured 13 endpoints over the corpus (t3736.scala:6-7,19-21,
            // t5063.scala:2), every one of them an operator-named member reached
            // through `super`. `super.toString` was already right because its
            // leaf is a plain identifier.
            const leaves: Node[] = []
            for (let i = 0; i < fnNode.namedChildCount; i++) {
              const c = fnNode.namedChild(i)
              if (c && (c.type === "identifier" || c.type === "operator_identifier")) leaves.push(c)
            }
            if (leaves.length > 0) {
              calleeNode = leaves[leaves.length - 1]
              calledName = calleeNode.text
            }
          }
        }
        const calleeLine = (calleeNode ?? node).startPosition.row + 1
      // Top-level (script-style) calls have no enclosing symbol. Attributing
      // them to a "(script)" sentinel mirrors handleInstantiation — dropping
      // them silently hollowed out top-level call graphs.
      // S1.7 (M49 #715): ONE top-level sentinel. The old code split the file
      // root across THREE nodes — (script) for calls/instantiates, root for
      // declared refs/imports, global for throws — so one file's top level
      // was three disconnected graph nodes (cross-language oddity; kotlin/java
      // each use one). Everything unparented now sources to "(script)".
      const sourceName = parent?.name ?? "(script)"
      // R7: `this(...)` is CONSTRUCTOR DELEGATION, never a call to a member
      // named `this`. An auxiliary constructor's body opens with it —
      // `def this(arguments: List[String], error: String => Unit) = this(arguments,
      // new Settings(error))` — and publishing `calls CompilerCommand -> this`
      // names a member no file declares. The class's own `constructor` symbol
      // and the `instantiates` edge for the delegated construction carry the
      // fact, so nothing is lost. Measured: 88 targets at 400-file depth, all of
      // them this one form.
      if (calledName === "this") return
      if (calledName) {
        // Companion-apply construction idiom (Type(...)): in Scala, PascalCase
        // receiver-less calls ARE constructions (case-class/class companion
        // apply). MEASURED twice: M14.1 kept the heuristic (0.5% noise on the
        // scala3 60-file differential vs Java's removed 4.2% grails-core
        // fabrication); 2026-08 re-measure on a 300-file scala3 sample found
        // 1156 QUALIFIED PascalCase calls obj.Method() — enum-case/module
        // member accesses (LoadDestination.Jump, tpd.This), all fabricated
        // Instantiates when fed through the heuristic. Restriction: bare
        // Type(...) stays Instantiates; qualified obj.Method() emits Calls.
        const first = calledName.charCodeAt(0)
        const isCapitalized = first >= 65 && first <= 90
        // Same bracket-arg hygiene for companion-apply targets, iterative
        // for nested args: List[(A[B], C)](...) must target List.
        let prevCalled: string | undefined
        do {
          prevCalled = calledName
          calledName = this.stripBracketGroups(calledName).trim()
        } while (calledName !== prevCalled)
        if (isCapitalized && !isQualified) {
          relationships.push({
            source: sourceName,
            target: calledName,
            type: ASTEngine.RelationshipType.Instantiates,
            // S1.4: explicit heuristic confidence — a bare PascalCase call is
            // a companion-apply GUESS (documented 0.7 contract), never an
            // implicit-1.0 structural edge.
            confidence: 0.7,
            line_number: calleeLine,
            metadata: { isInstantiation: true },
          })
        } else {
          relationships.push({
            source: sourceName,
            target: calledName,
            type: ASTEngine.RelationshipType.Calls,
            // S1.4: method calls carry the documented 0.9 confidence (docs
            // promise 0.9 for calls; the classifier reads it explicitly).
            confidence: 0.9,
            line_number: calleeLine,
            metadata: {},
          })
        }
        if (["map", "filter", "flatMap", "foreach", "fold", "reduce", "collect"].includes(calledName)) {
          patternsObj["Higher-Order Functions"] = true
          patternsObj["Functional Programming"] = true
        }
      }
    }
  }

  private handleImport(node: Node, imports: ASTEngine.ImportInfo[]): void {
    if (node.type !== "import_declaration") return

    const parts: string[] = []
    // `excluded` marks the Scala 3 EXCLUSION selector (`X => _`), which is a
    // name the import WITHHOLDS. The type is declared here rather than in
    // src/ast/types.ts (master-owned) because `ImportInfo` carries an index
    // signature, so the extra key travels without a change to the contract.
    const selectors: { local: string; imported: string; excluded?: boolean }[] = []
    /** The facts a SELECTOR clause carries for the dependency edges: the module
     *  path as it stood before the clause, and the names the clause imports.
     *  Set only when the import HAS a `{...}` clause. */
    // The DEPENDENCY facts, one entry per GROUP of a Scala 3 multi-clause
    // import (`import sbt._, Keys._` is TWO dependencies; `parts` concatenates
    // them into `sbt.Keys`, which is neither). Measured on the corpus: 149
    // multi-clause import declarations, the commonest shape being two wildcard
    // clauses. `groupParts` resets at each `,`, so a group's prefix is the path
    // as WRITTEN in that group — which is what `parts` cannot express once two
    // groups have contributed to it.
    const groups: { prefix: string; names: string[] }[] = []
    let groupParts: string[] = []
    // M59 (#825): the line the TARGET of the import edge is written on. The
    // target is the dotted module, and its LAST segment is the name the edge
    // names — which is not always on the statement's first line. Measured on
    // cats-effect TestInstances.scala: the module `cats.effect.kernel.testkit`
    // opens on 21 while the renamed segment
    // (`TestInstances => KernelTestkitTestInstances`) that the analyzer appends
    // to it is written on 29, so the edge claimed a line its own name is not on.
    // Tracking the last segment's line is exact for every form (plain, renamed,
    // aliased) because `parts` IS the target.
    let moduleLine = node.startPosition.row + 1

    // M60/S7: quoting is not part of a NAME, so it is stripped from every
    // segment of the module path — the same rule createSymbol applies to every
    // symbol (M60 #924, whose comment states that factory is "the one place
    // every published scala name is built"). handleImport was the one site that
    // built a published name from raw node text, so
    // `import scala.language.`2.13`` published an `imp.module` AND a
    // `references` target of "scala.language.`2.13`" — a name no other edge can
    // spell, since the only other way to write that package is
    // `scala.language.2.13` (and `2.13` is backticked precisely because it is
    // not a legal Scala identifier). The reference could not join to anything.
    //
    // Measured on the full corpus (script/m14/tmp/scala-quoting-census.ts):
    // 658 of 23,650 import declarations in scala3 carry a backticked path
    // segment; cats-effect has 0 of 1,337. The 60-file lane rotation drew 8 of
    // them, which is why the differential saw the disagreement at all.
    const part = (text: string): string => stripScalaQuoting(text)

    for (let i = 0; i < node.childCount; i++) {
      const child = node.child(i)
      if (!child) continue

      if (child.type === "identifier" || child.type === ".") {
        if (child.type === "identifier") {
          parts.push(part(child.text))
          groupParts.push(part(child.text))
          moduleLine = child.startPosition.row + 1
        }
      } else if (child.type === ",") {
        // A `,` between groups: the path accumulated so far is a COMPLETE group
        // and must be published as one, then the next path starts fresh. The
        // first cut only reset `groupParts` here, which DROPPED the first group
        // of `import scala.collection.mutable, mutable.ArrayDeque`
        // (src/compiler/scala/tools/nsc/CompilationUnits.scala:17) — the
        // adjudicator derived both dependencies and the analyzer published one.
        // `parts` deliberately keeps accumulating: it is the audited module path.
        const completed = groupParts.join(".")
        if (completed.length > 0) groups.push({ prefix: completed, names: [] })
        groupParts = []
      } else if (child.type === "namespace_wildcard") {
        selectors.push({ local: "*", imported: "*" })
        const gprefix = groupParts.join(".")
        if (gprefix.length > 0) groups.push({ prefix: gprefix, names: [] })
        groupParts = []
      } else if (child.type === "namespace_selectors") {
        // A clause with TWO OR MORE renames cannot be expressed by ONE module
        // path. `import scala.collection.mutable.{Field => JField, Method =>
        // JMethod}` (src/library/scala/Enumeration.scala:16) depends on
        // `...mutable.Field` AND `...mutable.Method`, and pushing each renamed
        // segment into `parts` CONCATENATES them: the path came out as
        // `scala.collection.mutable.Field.Method`, which then reached three
        // surfaces at once — the `references` target, `ImportInfo.path`, and
        // the `imports` edges, where each selector is appended AGAIN:
        //
        //   imports (file) -> treeBuilder.global.unit.global
        //   imports (file) -> treeBuilder.global.unit.unit
        //
        // for `import treeBuilder.{global => _, unit => _}`
        // (src/compiler/scala/reflect/quasiquotes/Parsers.scala:107). Measured on
        // the corpus: 63 clauses carry two or more renames, against 682 with
        // exactly one.
        //
        // So with 2+ renames the module path stays the PACKAGE PREFIX and every
        // renamed name rides in `selectors`, which is what a plain selector list
        // (`import scala.util.{Try, Success}`) already does. With 0 or 1 rename
        // nothing changes here, and that restraint is load-bearing: the
        // single-rename form is pinned by evidence a lane does not own —
        // validation/m12/ground-truth/scala.json records
        // `import scala.collection.{immutable => im}` as the module
        // `scala.collection.immutable`, and differential.ts's
        // deriveScalaReferencesTruth derives the same path.
        // The MODULE PATH keeps the audited convention — a renamed segment joins
        // it — because that path is what the `references` edge publishes and two
        // master-owned artifacts pin it: validation/m12/ground-truth/scala.json
        // and differential.ts's importPathOf (differential.ts:4054, which appends
        // every arrow-renamed name and ignores plain selectors). Changing it here
        // to "prefix only" would turn every such clause into a MISSING row in a
        // harness this lane does not own, which is a report, not a fix.
        //
        // The DEPENDENCY edges cannot use that path, so the clause's own facts
        // are recorded beside it: the path as it stood BEFORE the clause, and
        // the names the clause imports. `import parser.{symbXMLBuilder => handle,
        // o2p, r2p}` (src/compiler/scala/tools/nsc/ast/parser/MarkupParsers.scala:76)
        // depends on three members of `parser`; folding one renamed name into the
        // path and appending the rest produced `parser.symbXMLBuilder.o2p`, which
        // is a package that does not exist. Both edges are right only if they are
        // computed from different bases, so they are.
        const groupPrefix = groupParts.join(".")
        const groupNames: string[] = []
        for (let j = 0; j < child.childCount; j++) {
          const sel = child.child(j)
          if (!sel) continue
          if (sel.type === "identifier") {
            groupNames.push(part(sel.text))
            selectors.push({ local: sel.text, imported: sel.text })
          } else if (sel.type === "arrow_renamed_identifier") {
            // `D => Renamed` — local alias is the RHS, imported name is the
            // LHS. The imported segment MUST join the module path
            // (scala.collection.{immutable => im} imports
            // scala.collection.immutable) — dropping it truncated the
            // references edge target, same failure mode the as-form fix
            // below solved.
            const imported = sel.namedChild(0)
            const local = sel.namedChild(1)
            if (imported && local) {
              // `X => _` is an EXCLUSION, not an inclusion: Scala 3 spells
              // "import everything from this package EXCEPT X" as
              // `import a.{X => _, *}`. The dependency is therefore the PACKAGE,
              // and naming `X` as a dependency would assert the opposite of what
              // the statement says — that this file needs `a.X`. The grammar
              // spells the alias as a `wildcard` node, which is how the two forms
              // are told apart (`Field => JField` has an identifier there).
              // Measured on the corpus: 103 rename-to-wildcard selectors, e.g.
              // `import treeBuilder.{global => _, unit => _}`
              // (src/compiler/scala/reflect/quasiquotes/Parsers.scala:107).
              const isExclusion = local.type === "wildcard" || local.text === "_"
              parts.push(part(imported.text))
              moduleLine = imported.startPosition.row + 1
              if (!isExclusion) groupNames.push(part(imported.text))
              selectors.push({ local: isExclusion ? "_" : local.text, imported: imported.text, excluded: isExclusion })
            }
          }
        }
        if (groupPrefix.length > 0) groups.push({ prefix: groupPrefix, names: groupNames })
        groupParts = []
      } else if (child.type === "as_renamed_identifier") {
        // `Z as W` — the module path keeps the ORIGINAL segment (`x.y.Z`),
        // the alias is the local name. Losing `Z` truncated the module path
        // and broke the references edge for renamed imports.
        const original = child.namedChild(0)
        const alias = child.namedChild(1)
        if (original && original.type === "identifier") {
          parts.push(part(original.text))
          groupParts.push(part(original.text))
          moduleLine = original.startPosition.row + 1
          selectors.push({ local: alias && alias.type === "identifier" ? alias.text : original.text, imported: original.text })
          const gprefix = groupParts.join(".")
          if (gprefix.length > 0) groups.push({ prefix: gprefix, names: [] })
          groupParts = []
        }
      }
    }

    // A group still open at the end of the statement is a bare path:
    // `import java.nio.charset.{...}, StandardCharsets.UTF_8`.
    const tailPrefix = groupParts.join(".")
    if (tailPrefix.length > 0) groups.push({ prefix: tailPrefix, names: [] })

    const pathStr = parts.join(".")

    if (selectors.length === 0 && pathStr.length > 0) {
      // M60/SDJ-11: a bare `import` with no path AND no selector is an ERROR
      // RECOVERY shape — scala3's negative tests carry `import`, `import}}` and
      // `import =:=._`. The old code synthesised a selector anyway: `last` started
      // at `*`, and with an empty path the `if (last === "*") last = pathStr` line
      // made it the empty string, so a `references` edge was published whose target
      // was "". Measured on scala3 (script/m14/tmp/scala-empty-target.ts): 7 such
      // edges, all `references`, once the operator names were accounted for. An
      // edge with an empty endpoint names nothing — it cannot be resolved, hovered
      // or followed, and it only inflates the edge count. The import STATEMENT is
      // still recorded below with empty items, which is the honest shape.
      const idx = pathStr.lastIndexOf(".")
      const last = idx >= 0 ? pathStr.substring(idx + 1) : pathStr
      if (last.length > 0) selectors.push({ local: last, imported: last })
    }

    // W1: `endPosition.row + 1` is one past the last line when the node ends at the START
    // of the row after its final token — which is exactly what a whole-document node does in
    // a file whose last line is terminated. A symbol ending at the start of line L does not
    // occupy L, so the end is clamped by one. Measured: every such file stored its `module`
    // symbol as `1-<line_count + 1>`, breaking the invariant `line_end <= file.line_count`.
    const endRow = node.endPosition.row + 1
    const endsAtLineStart = node.endPosition.column === 0 && endRow > 1
    const endLine = endsAtLineStart ? endRow - 1 : endRow
    imports.push({
      module: pathStr,
      // M59 (#825): the line the module's last segment is written on (see above).
      moduleLine,
      // S1.25 (M49 #715): family consumers read `items` (engine.ts
      // ImportInfo.items: string[]) — scala was the ONLY family member
      // populating the legacy `specifiers` shape, so downstream import
      // listing silently showed nothing for scala. Both shapes are filled:
      // items = imported names, specifiers kept for any legacy reader.
      items: selectors.map((s) => s.imported),
      specifiers: selectors,
      // Read by the `imports` edge builder; see handleImport's comment on why the
      // dependency edges and the module path are computed from different bases.
      ...(groups.length > 0 ? { metadata: { importGroups: groups } } : {}),
      range: {
        startLine: node.startPosition.row + 1,
        startColumn: node.startPosition.column + 1,
        endLine,
        endColumn: node.endPosition.column + 1,
        startIndex: node.startIndex,
        endIndex: node.endIndex,
      },
    })
  }

  /**
   * M14 #419 G3/G8: the LEFTMOST identifier of a field_expression — for
   * a.b.c that is a (recursing through nested field_expressions); package
   * paths (com.foo.bar) yield com, so capitalized-receiver detection is
   * safe against package-qualified members.
   */
  private leftmostIdentifier(node: Node): Node | null {
    if (node.type === "identifier") return node
    const first = node.namedChild(0)
    return first ? this.leftmostIdentifier(first) : null
  }

  /**
   * The DECLARED NAME of a definition, read from its `name:` FIELD.
   *
   * M60/S8: this replaces "first child of type identifier", which is wrong for
   * an operator-named method. `def <&[B](that: IO[B]): IO[A]` carries its name
   * as an `operator_identifier`, so the first `identifier` child is the TYPE
   * PARAMETER `B` — and `resolveSource` then attributed every reference inside
   * that method to a type parameter named `B`. Two failures in one: the edge's
   * source is a binding rather than a declaration, and because the edge dedupe
   * key is (source, target, kind), every operator-named method in a file
   * collapses onto ONE bogus source, so the edge COUNT drops too.
   *
   * Measured on cats-effect/core/shared/src/main/scala/cats/effect/IO.scala,
   * where the operators `<*`, `<&`, `*>`, `>>`, `!>`, `&>` are the only sources
   * the derived truth attributes references to and the analyzer does not: 26
   * rows on the whole cats-effect corpus, and the whole of a 60-file rotation
   * read clean because the draw did not include this file.
   *
   * The lane's comparison matches on (label, target), so it cannot see a wrong
   * SOURCE at all — which is why this survived the `uses` audit at 100% too:
   * collectExpressionUses carries the same resolveSource.
   */
  private scalaDeclaredNameOf(node: Node): string | null {
    // M60/S16: the name is read from the `name:` FIELD (M60/S8) and then
    // quoting-stripped (M60 #924), because this string becomes an edge SOURCE and
    // a backticked source cannot match anything. `def `dont crash on many
    // options`(` — legal Scala, and common in a test suite — published every
    // reference inside it under the source "`dont crash on many options`" with
    // the backticks, while the declared name everywhere else in the analyzer is
    // stripped. Measured 12 rows on a 2000-file scala3 draw
    // (compiler/test/dotty/tools/dotc/SettingsTests.scala), all of them
    // mis-attributed for that reason.
    const f = node.childForFieldName?.("name")
    // R7: an AUXILIARY CONSTRUCTOR's `name:` field holds the keyword `this`.
    // This string becomes an edge SOURCE, so returning it publishes
    // `references this -> List` — a symbol no file declares. Returning null
    // makes the caller's walk CONTINUE to the enclosing class, which is the
    // right answer: `def this(arguments: List[String], settings: Settings)` is
    // a constructor of CompilerCommand, so the `List` it names is referenced by
    // CompilerCommand. Measured: 143 endpoints over 31 files at 400-file depth,
    // all downstream of this one read.
    //
    // The guard is `=== "this"` and not the RESERVED set on purpose. An ESCAPED
    // identifier (`` def `return` ``) also lands here with a reserved word, and
    // that IS a legal declared name the source spells — M60 #924's quoting rule
    // makes the published `return` referenceable, so refusing it would drop real
    // declarations. Only `this` is a keyword where a NAME cannot be written at
    // all. See isKeywordUsedAsName.
    if (f) return f.text === "this" ? null : stripScalaQuoting(f.text)
    const i = this.findChild(node, "identifier")?.text
    if (i === undefined) return null
    return i === "this" ? null : stripScalaQuoting(i)
  }

  private findChild(node: Node, type: string): Node | null {
    for (let i = 0; i < node.childCount; i++) {
      const c = node.child(i)
      if (c && c.type === type) return c
    }
    return null
  }

  /**
   * The declared name of a node that carries it as a bare `identifier` child —
   * an enum case (`case Red`, `case B(val x: Int) extends E`). Its `name:` field
   * would serve too, but the grammar's enum-case shape is the one place a
   * first-identifier scan and the field agree, and this helper is NOT safe for a
   * `given`: an anonymous given has no `name:` field and its BODY can be a bare
   * identifier, so the scan returns the given's VALUE. handleGiven reads the
   * field for that reason (M60/S6).
   */
  private findChildIdentifier(node: Node): string | null {
    for (let i = 0; i < node.childCount; i++) {
      const c = node.child(i)
      if (c && c.isNamed && c.type === "identifier") return c.text
    }
    return null
  }
}

/** Does this spelling carry a qualifier separator (`.` or `:`)? Character test, not a pattern:
 *  `scala.Int` is the dotted pass's question and `scala:Int` is a path, and a BARE name has neither. */
export function hasQualifierSeparator(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!
    if (c === "." || c === ":") return true
  }
  return false
}
