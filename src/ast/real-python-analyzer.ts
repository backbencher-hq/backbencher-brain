// Real Python Intelligence Engine — Author: Muhammad Ishaq Khan
// WHAT THIS FILE IS. The production AST analyzer for python (.py, .pyi, .pyw): tree-sitter-python
// in, UniversalSymbols + UniversalRelationships out, pure AST extraction, NO REGEX in the file (the
// two predicates that used to be regexes are character scans; `isPyIdentifier` /
// `pyStringLiteralContent` are the shared ones). IT EMITS ELEVEN RELATIONSHIP TYPES — the ten
// canonical ones (calls, uses, contains, imports, references, exports, extends, implements,
// overrides, instantiates) AND `decorates`, the new canonical value python was first to emit — each
// pinned by validation/m14/fixtures/python/ (declaration of record: script/m14/spec/python-
// completeness.json, whose `coverage` block is the lane's APPLICABLE SET; the grammar's node census:
// script/m14/spec/python-spec-table.json).
// THE APPLICABLE SET IS ELEVEN, NOT FOURTEEN, AND THE THREE THAT ARE NOT ARE RULED WITH A
// CITATION, NOT LEFT UNCLASSIFIED: the live vocabulary is fourteen values, and python's grammar
// cannot express `renders` (no `jsx_*`/element/component node type), `mixes_in` (no `mixin*` node
// type and no mixin field — python's `with_statement` is the CONTEXT MANAGER statement, a decoy,
// not Dart's `class C with M`) or `part_of` (no `part_*` node type). The pinned grammar
// (wasm/tree-sitter-python.wasm, sha256 16108b50df4ee9a30168794252ab55e7c93bfc5765d7fa0aa3e335752c515f47),
// its node-type inventory and the corpus half are measured by the lane's own instrument
// script/m14/python-type-census.ts, and the negative direction is pinned by the fixture
// validation/m14/fixtures/python/ruled-out-extended-values.py. The whole classification, with the
// cell and the wall ledger, is script/m14/spec/python-completeness.json's `coverage` block (the
// rulings, each with its measurement) plus validation/m14/measurements/python-type-census-2026-10-21.json
// (the grammar inventory they cite).
// WHERE ITS CONTRACT LIVES. docs/analyzers/python.md (long form, and its section "The final-review
// rules (2026-11-27)" for the four rules stated below), script/m14/spec/python-completeness.json (the
// decision record: `coverage`, `_claims`, PY-D1..PY-D36), the instruments under script/m14/
// (py-resolution-classify, py-decorates-oracle-diff, python-endpoint-resolution, python-ontology-
// census, python-type-census, python-guess-accuracy) and the fixtures' *.mts probes. Incoming
// resolution is arbitrated by script/m14/incoming-gate.ts under the rule in
// script/m14/incoming-rule.ts — READ THAT FIRST when adding a claim: a claim is read ONLY where the
// target names nothing, is verified against the project key space, and never raises `resolved`.
// NINE DOCUMENTS THIS HEADER AND THE LANE DOC USED TO CITE ARE **NOT PRESENT IN THIS CHECKOUT** and
// must never be reported as verified evidence: validation/m14/verification/PYTHON-FIX.md,
// PYTHON-STATE.md, PYTHON-RESOLUTION-CLASSIFICATION.md, PYTHON-APPLICABLE-SET.md,
// PYTHON-CLASSIFICATION-2026-10-21.md, PYTHON-D7-WALLS.md, PYTHON-DEPTH-D7.md,
// reviews/m60-01-python-extended-values.md and measurements/python-cell-noindex-2026-10-21.txt.
// They were written outside the repository and were never committed: `git rev-list --all --objects |
// grep -c PYTHON-FIX` reads 0, i.e. no object in this repository's entire history carries any of
// those paths. The claims they carried that still matter are re-stated in the files named above,
// which ARE present; the rest is declared unmeasured in docs/analyzers/python.md's "Evidence
// integrity status" section rather than presented as verified.
// WHEN THIS FILE CHANGES, ALSO EDIT the fixture(s) pinning the shape, the contract section of the
// lane doc, and the decision record in script/m14/spec/python-completeness.json. A new metadata KEY
// the arbiter reads lives in script/m14/incoming-rule.ts, which is SHARED and Lead-owned: propose,
// never edit it from a lane.
// GRAMMAR: tree-sitter-python. Module-level symbols are ownerless, class members ride `contains`,
// call/use endpoints are LEAVES with the written chain in metadata.qualified (eight fixtures pin it),
// imports are `module:item`, exports come from `__all__`, decorators emit `decorates`.
// THE OWNER CHANNEL (2026-10-18, DEPTH EXTENSION 2026-10-19). A member edge carries
// `metadata.owner` (the class-like type the receiver is statically known to have) +
// `metadata.ownerEvidence` in {self, annotation, assignment, annotation-element, field}: the
// last two are the depth campaign's new static proof classes — a FOR TARGET over an annotated
// container (`for x in xs` with `xs: list[Foo]`) and a two-dot receiver through a `@dataclass`
// field (`self.body.send()` with `body: Foo`). LOCAL BINDINGS ARE CLAIMED, NOT BOUND: a bare
// callee that names an enclosing function's binding is spelled `<caller>\u0000<binding>` with
// `metadata.localBinding` (the family contract's separator), so the arbiter VERIFIES a claim in
// its own bindOK column instead of binding the bare name to an unrelated declaration.
// The store's src/ast/member-owner-resolution.ts resolves such rows through the owner and WITHDRAWS
// the name binding, so a WRONG owner is worse than a missing one: class-like means declared in this
// file or `class` in a COMPLETE project index — never capitalisation — and the refusals (conflicting
// bindings, container annotations, unions of two classes) are pinned in python/owner-evidence-classes.
// THE ANALYZER-SIDE PROJECT INDEX (2026-10-18, handoff §8.3). `applyProjectIndexFacts` runs ONLY when
// context.projectIndex.complete === true: project-local imports re-spell to the bindable ITEM (only
// when symbolCounts says declared once), third-party imports carry the `moduleNamespace` claim, and a
// name whose module is this project's own code keeps NO external claim. Fail-closed: every sampled /
// index-less / incremental run is byte-identical to the behaviour before the capability.
// IMPORTS CARRY A PROVABLE EXTERNAL CLAIM (2026-10-17). An import whose top-level module is in
// `sys.stdlib_module_names` (PY_STDLIB_MODULES, top-level-segment rule, and deliberately NO
// leading-underscore heuristic because `_pytest` is third-party) is emitted with `isStdlib: true` +
// `externalReason: "pythonStdlib"`, so the arbiter can VERIFY the claim instead of refusing it. Before
// this, python emitted zero claims on imports and all 385 edges read `unresolved`; after, 96 verify.
// THE LEADING DOT IS PART OF THE ANSWER: a relative import (`.types`) is LOCAL by the grammar of the
// source. Stripping the dot once claimed `from .types import UUID` as stdlib (`types` IS a stdlib name),
// and because a relative import's target is the BARE item, the arbiter found nothing and VERIFIED it —
// 6 false `verified external` edges, which is the one outcome this programme treats as a false
// statement about another repository. `isPyStdlibModule` now returns false for any module starting
// with `.`. A false verification is worse than an unresolved edge; it looks solved.
import type { Node } from "web-tree-sitter"
import { ASTEngine } from "./engine"
import { BINDING_SEP } from "./types"

/**
 * `replace(/^@/, "")` as a prefix check (M49.R2 wave 2026-09-25: the AST census counted
 * the literal as the python lane's only regex, and a single-character prefix needs no
 * engine).
 *
 * Equivalence proof: `/^@/` is an anchored single-character match with no `g`, so
 * `replace` removes the `@` iff the string starts with one and removes nothing
 * otherwise — `"@@a"` loses exactly one `@` under both rules, `"a@"` is untouched by
 * both. `startsWith` + `slice(1)` is that function; unlike `$`, `^` has no
 * before-final-newline special case, so there is no edge-case gap to disclose.
 * The javascript lane ruled the identical shape (`stripLeadingAt`, M49 R2 closure) and
 * this mirrors it rather than inventing a second spelling for the same predicate.
 */
function stripLeadingAt(text: string): string {
  return text.startsWith("@") ? text.slice(1) : text
}

/**
 * THE ROOT OF A PURE DOTTED NAME, or "" when the text is not one.
 *
 * `os.path.join` -> `os`; `self.store.save` -> `self`; `argparse.ArgumentParser` -> `argparse`.
 * `re.sub(...).strip().lower` -> "" — and that is the whole reason this exists.
 *
 * A call's `fullCallee` is the TEXT of the function child, and when the receiver is an
 * EXPRESSION that text is the expression: `re.sub(...).strip().lower` starts with an imported
 * module's name but its final member is `str.lower` on the RESULT, not a member of `re`. A claim
 * built from `fullCallee.split(".")[0]` would certify that edge external and be FALSE. So the
 * evidence reader accepts only a chain of identifier segments separated by dots — no call, no
 * subscript, no whitespace, no operator — and the member edges (`uses`, `references`, `extends`)
 * already carry that shape because their `qualified` field comes from an `attribute` node.
 *
 * A character scan rather than a regex, like every other shape test in this lane (the
 * `no-regex-gate` counts them).
 */
/**
 * A PYTHON IDENTIFIER, BY CHARACTER SCAN — and the content of a python string LITERAL.
 *
 * Both are here, at module scope, because TWO sites need them and a second copy would be a second
 * rule: the `__getattr__` provision reader (which unquotes a literal name) and the receiver-typing
 * pre-pass (which reads a FORWARD-REFERENCE annotation `x: "Foo"` as the class Foo). The lane
 * carries no regex literal (the fleet's no-regex gate counts them), so the shapes are stated as
 * scans: a literal is an optional letter prefix, an opening ' or ", and a closing quote that is the
 * SAME character — content is everything between them, greedy to the LAST such quote, which is
 * exactly the shape the old `/^[A-Za-z]*(["'])([\s\S]*)\1$/` encoded.
 */
function isPyIdentifier(text: string): boolean {
  if (text.length === 0) return false
  const first = text.charCodeAt(0)
  const firstOk = (first >= 65 && first <= 90) || (first >= 97 && first <= 122) || first === 95
  if (!firstOk) return false
  for (let i = 1; i < text.length; i++) {
    const c = text.charCodeAt(i)
    const ok = (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95
    if (!ok) return false
  }
  return true
}

/** A dotted chain of python identifiers: `name`, `pkg.name`, `self.create`. Char scan, regex-free
 *  (the fleet's no-regex gate counts literals in the analyzer). Each segment must be a valid
 *  identifier (`isPyIdentifier`); the separator is a single `.`. */
function isPyDottedChain(text: string): boolean {
  if (text.length === 0) return false
  // Split on dots without a regex: a segment is between separators.
  let start = 0
  for (let i = 0; i <= text.length; i++) {
    if (i === text.length || text[i] === ".") {
      if (i === start) return false
      if (!isPyIdentifier(text.slice(start, i))) return false
      start = i + 1
    }
  }
  return true
}

function pyStringLiteralContent(text: string): string | null {
  let i = 0
  while (i < text.length) {
    const c = text.charCodeAt(i)
    const letter = (c >= 65 && c <= 90) || (c >= 97 && c <= 122)
    if (!letter) break
    i++
  }
  if (i >= text.length) return null
  const quote = text[i]
  if (quote !== '"' && quote !== "'") return null
  if (text.length - 1 <= i) return null
  if (text[text.length - 1] !== quote) return null
  return text.slice(i + 1, text.length - 1)
}

function dottedChainRoot(text: string): string {
  if (text.length === 0) return ""
  let i = 0
  let root = ""
  while (i < text.length) {
    const first = text.charCodeAt(i)
    const firstOk = (first >= 65 && first <= 90) || (first >= 97 && first <= 122) || first === 95
    if (!firstOk) return ""
    let j = i + 1
    while (j < text.length) {
      const c = text.charCodeAt(j)
      const ok = (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95
      if (!ok) break
      j++
    }
    if (root === "") root = text.slice(i, j)
    if (j === text.length) return root
    if (text.charCodeAt(j) !== 46) return ""
    i = j + 1
    if (i === text.length) return ""
  }
  return root
}

/**
 * Names the STORE has reserved, so a bare endpoint equal to one is indistinguishable from a
 * synthetic scope. Derived from the indexer's own list rather than restated, because a
 * second hand-maintained copy is exactly what standing rule R7 was written about: a copied
 * list is correct on the day it is written and silently wrong the day the indexer grows.
 *
 * The list cannot be imported — `parallel-indexer.ts` is a downstream consumer, not a
 * dependency of an analyzer, and importing it would invert the layering. So the names are
 * declared here as the documented contract and `RESERVED_ENDPOINT_NAMES` is the single
 * place to extend, with the source line named beside it. If the indexer's set grows, this
 * one must grow with it; that is a stated obligation, not an accident.
 *
 * Measured over the whole derived population (5,984 python files, production parseFile):
 * 7 emitted edges had a reserved endpoint, all from `SafeUUID.unknown`.
 * @see src/ast/parallel-indexer.ts:3519 — `GENERIC_SOURCE_NAMES`
 * @see validation/m60/ledger.json — rule R7
 */
const RESERVED_ENDPOINT_NAMES: ReadonlySet<string> = new Set([
  "unknown",
  "SCSS_FILE_SCOPE",
  "window",
  "exports",
  "default",
  "GlobalScope",
])

/**
 * `dir(object)` — the CLOSED root's member set: 23 names on CPython 3.10.12.
 *
 * Why this lane needs the list written down. The override resolution below has a third
 * tier: when NO base declares the name, it guesses the first base this file never read.
 * For every other external base that guess is genuinely open — the question is what an
 * unread module contains, and nothing here can answer it. `object` is different in kind:
 * it is the closed root of the python hierarchy, every class inherits its members whether
 * or not the base list writes it, and its contents are a fact about the interpreter rather
 * than an assumption about unread code.
 *
 * So a guess naming `object` is CHECKABLE, and for a method `object` does not declare it is
 * a false statement carrying a 0.5 label. MEASURED (script/m14/python-guess-accuracy.ts,
 * which imports each guessed base and asks `hasattr(base, method)` on the interpreter):
 * over 184 corpus files the tier emitted 41 guessed edges, TRUE 1 / FALSE 23 / UNKNOWN 17,
 * and seventeen of the twenty-three FALSE were `object.<method>` — one per method of a
 * `unittest.TestCase` subclass whose only written base is `object`. The lane's own
 * differential cannot see this class of defect: its verdict on a guess is vacuous for a
 * base the file never read, because the oracle's tree does not contain the base either, so
 * it calls the edge refuted whether it is true or false. The verdict came from CPython.
 *
 * The refusal is deliberately narrow — PY-33, pinned by
 * `validation/m14/fixtures/python/object-base-guess-refused`, whose three classes fix both
 * boundaries: a `object` guess for a name object DOES declare survives at 0.5 (it is still
 * a guess, not promoted), and a guess naming any OTHER unreadable base is untouched, so
 * this is not a removal of the family's third tier (M37.10 pins the tier for
 * php/ruby/python/js/perl/java/swift, and one lane cannot delete its copy unilaterally).
 */
const OBJECT_MEMBERS: ReadonlySet<string> = new Set([
  "__class__",
  "__delattr__",
  "__dir__",
  "__doc__",
  "__eq__",
  "__format__",
  "__ge__",
  "__getattribute__",
  "__gt__",
  "__hash__",
  "__init__",
  "__init_subclass__",
  "__le__",
  "__lt__",
  "__ne__",
  "__new__",
  "__reduce__",
  "__reduce_ex__",
  "__repr__",
  "__setattr__",
  "__sizeof__",
  "__str__",
  "__subclasshook__",
])

/**
 * Publish a member name so it can never BE a reserved bare word.
 *
 * `exports` is the sharpest of the six after `unknown`: an `__all__` entry legitimately
 * named `exports` is a real export, and an unqualified `exports` target is what the store
 * treats as a synthetic scope. `default` is the same shape (`from mod import default` is
 * legal Python).
 *
 * A name that is not reserved is returned UNCHANGED — this is not a blanket qualifier. The
 * 88,535 `contains` edges this analyzer emits are published as bare members and resolve at
 * 100.0%; qualifying all of them would have changed every one of them for no reason and
 * broken the resolution the store already does by leaf name.
 */
function qualifyReservedEndpoint(name: string, owner: string): string {
  return RESERVED_ENDPOINT_NAMES.has(name) ? `${owner}.${name}` : name
}

interface PythonScope {
  node: Node
  name: string
  kind: ASTEngine.SymbolKind
}

/**
 * What this file PROVES about the names it uses, gathered before the walk so that a class
 * declared ABOVE the import which proves its base still resolves. See
 * `collectInterfaceBindings` for why the proof is the import and not the spelling.
 */
interface InterfaceBindings {
  /** `from abc import ABC` / `ABCMeta` — an abstract base class declaration. */
  abcNames: Set<string>
  /** `from typing`/`typing_extensions import Protocol` — a structural interface. */
  protocolNames: Set<string>
  /** `from collections.abc import X` — the stdlib interface catalogue; all 25 exported
   *  names are ABCs (measured against CPython's own `_collections_abc.py`: 7 declare
   *  `metaclass=ABCMeta`, 18 inherit it from a base that does, and the one non-ABC class in
   *  that module, `_CallableGenericAlias`, is not exported). */
  collectionsAbcNames: Set<string>
  /** dotted roots this file imports, so `abc.ABC` is self-proving once `abc` is bound. */
  importRoots: Set<string>
  /** namespace aliases, e.g. `import collections.abc as cabc` -> `cabc: collections.abc`. */
  moduleAliases: Map<string, string>
  /**
   * The LINE each stdlib marker name was BOUND on, by bound name.
   *
   * PY-29 — a bare base name has to be read POSITIONALLY, because python evaluates the base
   * expression against the module globals as they stand on that line. `class ABC:` in the
   * middle of a file REBINDS a name an `from abc import ABC` above it had bound, so a
   * subclass declared after the rebinding inherits the LOCAL class whatever the import says;
   * one declared before it inherits the stdlib one. `python/interface-implements` pins both
   * sides by name (`AboveTheRebind` / `BelowTheRebind`), and reading the binding without its
   * line was the whole defect: the pre-pass asked "is `ABC` an interface anywhere in this
   * file?", which is a different question from "what does `ABC` name HERE?" — and the second
   * is the one python answers.
   */
  markerLines: Map<string, number>
  /**
   * Every class THIS FILE declares, with its line and its base list as BOUND DATA.
   *
   * This is what makes tier 1 (`in-file-interface-base`) expressible at all: `class
   * SubAbcBase(AbcBase)` is an interface implementation when `AbcBase`'s own header declares
   * an interface, and that is a fact about ANOTHER declaration, its bases and their order.
   * The bases are recorded as strings rather than nodes because this pass runs to completion
   * before the verdict pass, and a web-tree-sitter wrapper is per-access — a stored node is
   * a handle whose reads belong to the walk that produced it.
   */
  classDecls: PyClassDecl[]
  /** classes THIS file declares an interface — `X.register(Y)` on one of them is a
   *  conformance declaration with no inheritance behind it, and a subclass of one is an
   *  interface implementation by tier 1. */
  localAbstractClasses: Set<string>
}

/** One base in one class's header, as the pass records it: enough to decide a marker. */
interface PyBaseRef {
  /** the base's LEAF name — `abc.ABC` -> `ABC`, `pa.Table[T]` -> `Table`. */
  leaf: string
  /** the full dotted spelling when the source wrote one (`abc.ABC`, `typing.Protocol`),
   *  else null. A subscript records its HEAD's spelling (`typing.Protocol[T]` ->
   *  `typing.Protocol`), which is PY-29: the head is the qualified name, and reading the
   *  subscript as a bare name is what made the positional test answer for a spelling the
   *  source never wrote. */
  dotted: string | null
}

/** One class declaration in the file: its line and the header evidence tier 1 needs. */
interface PyClassDecl {
  name: string
  /** 1-based line the class is declared on. */
  line: number
  /** `metaclass=ABCMeta` (or `metaclass=abc.ABCMeta`) is on the header. */
  namesAbcMeta: boolean
  bases: PyBaseRef[]
}

interface PythonContext {
  content: string
  filePath: string
  symbols: ASTEngine.UniversalSymbol[]
  relationships: ASTEngine.UniversalRelationship[]
  imports: ASTEngine.ImportInfo[]
  exports: ASTEngine.ExportInfo[]
  errors: ASTEngine.ParseError[]
  frameworks: Record<string, boolean>
  patterns: Record<string, boolean>
  // O(1) call-source/declaration lookups
  functionSymbolIndex: Record<string, number>
  // O(1) instantiates check: names of in-file declared classes/enums
  declaredTypes: Set<string>
  /**
   * INCOMING_PY: the ROOT module of every import this file declares.
   *
   * Seeded by the SAME pre-pass that seeds `declaredTypes`, so it costs no additional
   * walk — `preScan` already visits every node in the file and this is one `split` per
   * import statement. It exists so `calls` can tell an EXTERNAL member apart from a
   * dispatch through a receiver it cannot follow: `os.path.join` names `os.path`, a
   * module attribute chain this file imported, and a consumer holding the imports can
   * reach `join` through it; `recv.join` names a local whose type is written down
   * nowhere. Both publish a leaf named `join`, and without this set the reason code
   * cannot tell them apart — which would make the code assert "no static target" about
   * the one shape that HAS one.
   */
  importRoots: Set<string>
  /**
   * THE IMPORT-EVIDENCE BINDING, per file: each name a MODULE-LEVEL import binds, mapped to the
   * module it came from (`Path` -> `pathlib`, `pa` -> `pyarrow`, `os` -> `os`).
   *
   * Collected by `collectModuleImportBindings` BEFORE the walk (python resolves names at runtime,
   * not positionally, so an import written after its first use still binds it). Only module-level
   * imports are recorded: a function-local import is a LOCAL binding (`functionLocals`), and the
   * external claim refuses those names. Read by `certifyImportEvidenceClaims`, which publishes the
   * arbiter's external claim (`metadata.isExternalTarget` + `externalReason` + `externalSpecifier`).
   */
  moduleImportBindings: Map<string, string>
  /**
   * THE SHAPE OF EACH IMPORT BINDING — `item` (`from a import b` binds `b`), `alias`
   * (`from a import b as c` binds `c`) or `namespace` (`import a` / `import a.b` binds a module
   * root, not an item).
   *
   * WHY IT IS NEEDED (the `importedName` claim's evidence shape, measured). The arbiter verifies
   * the `importedName` claim against the GATE's own import-evidence map, and that map is built from
   * the analyzer's IMPORT EDGES: the key is the edge's `metadata.module` and the value is the set
   * of IMPORTED ITEM names (`metadata.importedBindings`, plus the edge target's item half). So the
   * evidence exists for an `item` binding and does NOT exist for the other two shapes:
   *
   *   · `alias` — the gate's map holds the ITEM (`from a import b as c` -> `a` -> {`b`}), while the
   *     edge this claim rides names the ALIAS (`c`). The arbiter requires `target === claim.name`,
   *     so the claim would ask the map for `c` and be REFUTED. Withheld here; the gate-side
   *     counterpart (recording `metadata.importedAs` in the evidence map) is a proposal, not an edit.
   *   · `namespace` — `import a.b` publishes the edge target `a.b:*`, whose item half is `*`, and
   *     the gate's map builder skips a `*` item, so the map has no entry for `a.b` at all. A claim
   *     on it would be REFUTED. Withheld here, and the shape is reported as a named residual.
   *
   * The map is parallel to `moduleImportBindings` and follows the SAME first-wins rule: a name bound
   * twice keeps the FIRST binding's shape, because that is the binding a reader reaches first.
   */
  moduleImportBindingShape: Map<string, "item" | "alias" | "namespace">
  /**
   * Names whose module-level import is conditional (inside `if`, `try`, `match`, or another
   * runtime-selected block). Such a binding proves existence of the name, but it is not
   * proof that every execution binds that name to the same specifier.
   */
  conditionalImportBindings: Set<string>
  /**
   * WHERE each CONDITIONAL import binds its name — the line range of the block that holds the
   * import statement (`if …:` body, `try:` body, `else:` body, `except:` body …).
   *
   * WHY A RANGE AND NOT JUST THE NAME. `conditionalImportBindings` refuses an import-evidence claim
   * for every name bound under a runtime-selected branch, because the binding is not proof that
   * EVERY execution binds that specifier. But the refusal is too wide where the edge sits INSIDE the
   * SAME branch that binds the name: `ansible/_internal/_yaml/_loader.py` writes
   *
   *     if HAS_LIBYAML:
   *         from yaml.cyaml import CParser
   *         class _Parser(CParser): ...
   *     else:
   *         from yaml.reader import Reader
   *         ...
   *         class _Parser(Reader, Scanner, Parser, Composer): ...
   *
   * and measured 4 `extends` rows unresolved (`CParser`, `Reader`, `Scanner`, `Composer`) plus the
   * `action_type`/`TraversableResources` family — each a TRUE external dependency refused because
   * the binding it rests on is conditional SOMEWHERE ELSE in the file. A use inside the block that
   * binds the name is exactly as proven as a use after an unconditional import.
   *
   * ABSENT RANGES KEEP THE OLD REFUSAL (`conditionalImportHides` answers `true`).
   */
  conditionalImportBindingBlocks?: Map<string, Array<{ start: number; end: number }>>
  /**
   * THE SPECIFIER EACH CONDITIONAL BRANCH BINDS, keyed by name and scoped by line range.
   *
   * A name bound in BOTH branches of one `if` has two specifiers, while `moduleImportBindings` keeps
   * ONE (first-wins, and the walk is LIFO — so "first" is not even source order). Measured on this
   * lane's own fixture: `class A(Thing)` inside `if FLAG: from ext_one import Thing` was claimed with
   * **ext_two**, the `else` branch's module. A claim states a specifier, so it must state the one IN
   * FORCE AT THE USE: this map is consulted first, by range, and the flat map is the fallback.
   */
  conditionalImportBindingSites?: Map<string, Array<{ module: string; start: number; end: number }>>
  /**
   * THE LOCAL NAMES THIS FILE'S RELATIVE IMPORTS BIND, with the specifier as written. PY-D50 uses it
   * ONLY where the project index proves the name model has no answer (`symbolCounts !== 1`), which is
   * what makes the claim additive: the same claim emitted UNCONDITIONALLY cost 73,291 resolutions
   * (PY-D43), and that measurement is why the map is read behind the index and not on its own.
   */
  relativeImportBindings?: Map<string, { specifier: string; binding: string }>
  /**
   * THE COMPLETE PROJECT INDEX'S ANSWER for one imported module: `project-local` (the repo ships
   * the module — resolve, never claim external), `third-party` (the complete index's `modules`
   * says the project does not ship it — claim territory) or `unknown` (a same-named file exists
   * somewhere in the project but the dotted path does not match it — neither resolve nor claim).
   *
   * SET ONLY WHEN `context.projectIndex.complete === true`. Absent (every sampled, index-less
   * and incremental run) means every consumer behaves exactly as it did before this capability
   * existed — the fail-closed contract the ProjectIndex documents.
   */
  projectModuleVerdict?: (module: string) => "project-local" | "third-party" | "unknown"
  /**
   * THE LEXICAL SCOPES A NAME CAN BE LOCAL TO, with their 1-based line ranges: one entry per
   * `def`, one per `lambda`, one per comprehension. Built from `functionLocals` plus a range
   * walk, and read by the import-evidence certifier to answer "is this name a LOCAL at the
   * EDGE'S OWN LINE?".
   *
   * WHY PER-LINE AND NOT PER-FILE. The first version used a file-wide shadow set, and the lane's
   * own fixture measured what that costs: a single `def f(os): ...` anywhere in a file stripped
   * the `os` claim from every OTHER function's `os.path.*` edges — under-claiming so hard that a
   * true positive and a true negative in one fixture could not both hold. Python's LEGB rule is
   * positional; so is this.
   */
  functionScopes: Array<{ startLine: number; endLine: number; bound: Set<string> }>
  /**
   * THE RETURN-ANNOTATION OWNER MAP, keyed `${function}` / `${Class.method}` (PY-R4-03).
   * Read by the call emitter for a CHAINED receiver: `Svc.create().send()` names the
   * member `send` on the value `create()` returns. The map is filled by
   * `collectReceiverTypeHints` (the same reader that types `w = Svc.create()`), so the
   * two render one fact one way. Absent in files with no annotated returns.
   */
  returnAnnotationOwner?: Map<string, string>
  /**
   * THE RECEIVER-TYPED OWNER LOOKUP — "what class-like type does this receiver name have AT
   * THIS LINE", from static evidence only, or nothing.
   *
   * This EXTENDS the owner channel (`metadata.owner`, read by `src/ast/member-owner-resolution.ts`)
   * beyond the implicit `self`/`cls` parameter without inventing a second channel: the value
   * published on the edge is the same `owner` key the store's resolution already treats as
   * authoritative, and `ownerEvidence` says which class of syntax proved it so each can be priced
   * separately. Absent on every file where nothing is proven — a missing owner is a name-strategy
   * row, which is exactly today's behaviour; a WRONG owner is worse, because the store withdraws
   * the name binding and then declines (see the ruling).
   */
  receiverTypeOwner?: (receiverName: string, line: number) => { owner: string; evidence: "annotation" | "assignment" | "annotation-element" | "return-annotation" } | undefined
  /**
   * PY-R5-01 — THE OWNER OF AN INDEXED RECEIVER: `d["k"].render()` where `d: dict[str, Widget]`,
   * `xs[0].render()` where `xs: list[Widget]`, and `self.cache["a"].render()` where
   * `self.cache: dict[str, Widget]`. The receiver expression is a SUBSCRIPT, and python's typing
   * rule says indexing a mapping yields its VALUE type and indexing a sequence its ELEMENT type.
   * Only a one-level subscript over an annotated container is answered; a nested/compound
   * expression (`rows[0][1]`, `d[k].x`) is refused, as is an unannotated or union container.
   * Evidence kind is the existing `annotation-element` (the receiver is an element of an
   * annotated container); the store's owner channel already treats `metadata.owner` as
   * authoritative whatever the evidence string.
   */
  indexedReceiverOwner?: (receiverText: string, line: number, enclosingClass: string | undefined) => { owner: string; evidence: "annotation-element" } | undefined
  /**
   * DATACLASS FIELD TYPES — the next static evidence class of the owner channel.
   *
   * `self.body.send()` names two facts at once: `body` is a field of the enclosing class, and the
   * DATACLASS DECLARATION writes that field's type down (`body: Payload`). The one-dot receiver
   * rule deliberately refuses a second dot (`self.store.save` must not label `save` with the
   * OUTER class), so a two-dot receiver carries no owner today and the wall counted it as
   * untyped. A field whose type is DECLARED IN THE CLASS BODY is a static proof, and the owner
   * for the member call is the FIELD'S TYPE, not the enclosing class.
   *
   * RESTRICTED TO `@dataclass` CLASSES ON PURPOSE. A bare class-body annotation in Python is not
   * a runtime field declaration at all — it is a type-checker hint the runtime ignores, and
   * untyped python routinely rebinds `self.body` to something else. A dataclass IS the language's
   * declaration form (the decorator generates `__init__` from these annotations), so the
   * annotation there is exactly the field's type as the language defines it. The narrower rule is
   * the honest one: a wrong owner costs a resolution, because the store withdraws the name
   * binding for owner-carrying rows.
   */
  classFieldOwner?: (className: string | undefined, field: string) => { owner: string; evidence: "field" } | undefined
  /**
   * PY-R5-A02 — A `NamedTuple` / `TypedDict` FIELD, with the STRUCT KIND. The member form
   * (`nt.w.render()`) types like a dataclass field; the TypedDict subscript form
   * (`td["w"].render()`) takes the field's declared type through this lookup. A dataclass
   * field is NOT in this map (its kind is not a struct), so the two evidence reads stay
   * separable.
   */
  typedStructFieldOwner?: (className: string | undefined, field: string) => { owner: string; evidence: "field"; kind: "namedtuple" | "typeddict" } | undefined
  /**
   * `super().member` -> the class DECLARATION in this file whose MRO position the name resolves
   * to, or undefined.
   *
   * WHY THIS IS A PROOF AND NOT A GUESS. `super()` is not a value the source hands the analyzer
   * — it is an INSTRUCTION to continue the method-resolution order after the enclosing class —
   * so the member it then names is decided by the hierarchy, which `metadata.superTypes` already
   * records for every class this lane emits (PY-35). Within ONE FILE the hierarchy is complete
   * and closed, so "the first class after `C` in `C`'s base order that declares `m`" is a fact
   * about the source, exactly as the verified override tier is. It is published on the SAME
   * `metadata.owner` key those rows already carry (`ownerEvidence: "super"`), so the store's
   * existing member-owner resolution binds `super().__init__()` to the class that declares it
   * instead of leaving it to a project-wide name count that reads ambiguous (every class in a
   * project declares `__init__`).
   *
   * REFUSALS, and each one is the direction that matters: a base written QUALIFIED
   * (`unittest.TestCase`) names another module, so it is never walked; a base this file does not
   * declare is never walked (its body is unread, so nothing can be proven about its members); and
   * a member NO in-file class in the chain declares gets NO owner rather than the outermost
   * guess. A wrong owner is worse than a missing one — the store WITHDRAWS the name binding for
   * an owner-carrying row and then declines.
   */
  superMemberOwner?: (classKey: string | undefined, member: string, startClass?: string) => string | undefined
  /**
   * Does the class DECLARATION (`name@line`) — or an in-file ancestor of it — declare `member`?
   *
   * The guard that lets a DUNDER member call keep its edge: a magic method is only a graph node
   * when some class in the observed hierarchy declares it, and `self.__class__()` is the shape
   * that proves the guard is load-bearing (`__class__` is provided by the interpreter, declared by
   * nothing, and an owner-carrying row for it would make the store withdraw the name binding and
   * then decline — a LOST edge dressed as a new one).
   */
  classDeclaresMember?: (classKey: string | undefined, member: string) => boolean
  seenRels: Set<string>
  // (class\u001fattr) — one Property per instance attribute per class (PYD1)
  instanceAttrs: Set<string>
  /** Set before the main walk; read by `extractClass` to decide implements-vs-extends. */
  interfaceBindings?: InterfaceBindings
  currentModule: string | undefined
  currentClass: string | undefined
  /** PERL-MR15: the cross-file companion. Read from `AnalyzeContext.overrideCompanion`,
   *  which is the channel `engine.ts` populates and `pool-worker` forwards. */
  overrideCompanion?: Map<string, Set<string>>
  currentFunction: string | undefined
  /**
   * PY-D14 (round 7): each `function_definition` NODE -> the bare names bound in THAT function's
   * own scope (parameters, nested def/class names, local assignment/for/with/except/walrus
   * targets). Filled by `collectFunctionLocals` before the walk, and read at a call site by
   * walking the call's own ancestors — so no scope state has to be threaded, and the nested `def`
   * the main walk deliberately does not open a scope for needs no special case.
   */
  functionLocals: Map<string, Set<string>>
  moduleName: string
  /**
   * The current class DECLARATION, not its name — `${name}@${startLine}`.
   *
   * Two `class C` declarations in one file are two different classes that happen to share a
   * name, and every lookup that keys on the name alone merges them. This is the third genuine
   * analyzer defect the independent oracle found, and it is a MISATTRIBUTION rather than a
   * loss: `basesByClass` was keyed by class name, so a `class C` that extends NOTHING inherited
   * the bases of an unrelated `class C(Base)` declared elsewhere in the file and published
   * overrides to them. CPython is the referee and it disagrees —
   *
   *     L7   class C(Base)      # CPython: bases ['Base']
   *     L11  class C            # CPython: bases None
   *
   * and the lane emitted `C.m -> Base.m` at the line of BOTH `m` definitions, so a class
   * extending nothing claims to override something.
   */
  currentClassKey: string | undefined
  /** base leaves -> the class DECLARATION that has them, keyed by `currentClassKey`'s form */
  basesByClassKey: Map<string, string[]>
  /** base leaves the source spelled QUALIFIED, per class declaration — those are external */
  qualifiedBasesByClassKey: Map<string, string[]>
}


/**
 * PYTHON STDLIB CITATION ROOTS — the `python-stdlib` citation vocabulary (id: "python-stdlib"),
 * copied from `script/m14/citations.ts` (analyzers must not import script/; a lane copies the list
 * and names the vocabulary id it cites, per that file's contract). The citation is the EXISTING
 * `namespace` claim (`metadata.languageNamespace`): the arbiter checks the TARGET's root against
 * this array and a root not listed is REFUTED — so the emission is limited to rows whose target
 * root really is one of these modules, and the fixture pins the non-emission side (undeclared root).
 */
export const PY_STDLIB_CITATION_ROOTS: ReadonlySet<string> = new Set(["sys","os","re","json","typing","__future__","collections","itertools","functools","operator","pathlib","datetime","time","logging","unittest","subprocess","socket","http","urllib","sqlite3","csv","io","abc","enum","dataclasses","asyncio","threading","multiprocessing","hashlib","random","math","warnings","contextlib","copy","pickle","struct","base64","tempfile","shutil","glob","fnmatch","textwrap","string","traceback","weakref","types","inspect","importlib","pkgutil","platform","uuid","decimal","fractions","statistics","heapq","bisect","array","queue","signal","errno","stat","zlib","gzip","bz2","lzma","tarfile","zipfile","configparser","argparse","getopt","shlex","cmd","pdb","profile","timeit","doctest","ast","dis","code","compileall","py_compile","symtable","token","tokenize","keyword","builtins","__builtin__","gc","atexit","site","sysconfig","ctypes","mmap","select","selectors","ssl","smtplib","ftplib","poplib","imaplib","xml","html","email","mimetypes","quopri","uu","binascii","secrets","hmac","locale","gettext","calendar","numbers","cmath","graphlib"])

// Python builtins — never legitimate in-file call targets.
// Exported: the differential oracle imports this EXACT set (never a
// hand-duplicated copy — a drift would fabricate or hide call edges).
export const PYTHON_BUILTINS = new Set([
  // `aiter`/`anext` are the ASYNC-ITERATOR builtins added in python 3.10, and they were
  // missing while `next` and `iter` were present — the filter is otherwise complete for its
  // own rule, which is that a builtin is a call into the interpreter and not a graph node.
  // The independent oracle found it by deriving from `sys.stdlib_module_names`-equivalent
  // knowledge rather than from this list: it filtered both names, so `anext(x)` appeared as a
  // relationship the tree did not support. Two edges in the corpus, and the interesting part is
  // the direction — the oracle was right and the lane was wrong, which is the opposite of most
  // of the disagreements in this review.
  "aiter", "anext",
  "abs", "all", "any", "ascii", "bin", "bool", "breakpoint", "bytearray", "bytes",
  "callable", "chr", "classmethod", "compile", "complex", "delattr", "dict",
  "dir", "divmod", "enumerate", "eval", "exec", "filter", "float", "format",
  "frozenset", "getattr", "globals", "hasattr", "hash", "help", "hex", "id",
  "input", "int", "isinstance", "issubclass", "iter", "len", "list", "locals",
  "map", "max", "memoryview", "min", "next", "object", "oct", "open", "ord",
  "pow", "print", "property", "range", "repr", "reversed", "round", "set",
  "setattr", "slice", "sorted", "staticmethod", "str", "sum", "super", "tuple",
  "type", "vars", "zip", "__import__",
])

/**
 * THE LANGUAGE-NAMESPACE CLAIM — the evidence list is the INTERPRETER'S OWN BUILTIN NAMESPACE,
 * and it is a declared table rather than a copy of `PYTHON_BUILTINS` above for a measured
 * reason: that set is the CALL FILTER ("never legitimate in-file call targets") and it holds no
 * exception or warning name at all, so `class MyError(Exception)` and `x: BaseException` were
 * outside it. The claim's list is therefore the namespace itself:
 *
 *     python3 -c "import builtins; print(' '.join(sorted(dir(builtins))))"     # 157 names, 3.12
 *
 * The six names `site` adds to that module (`exit`, `quit`, `copyright`, `credits`, `license`,
 * `help`) are NOT filtered out: the table states what the interpreter's `builtins` module
 * carries, which is the fact the claim rests on, and a rule with a subtraction in it is a
 * second claim about which of python's names are real. `PYTHON_BUILTINS` is a subset of this
 * list; it is deliberately NOT extended by the claim, so a name added to the CALL filter never
 * silently becomes a namespace claim.
 *
 * WHY THIS CLAIM AND NOT THE MODULE ROUTES. A member call through a module (`os.path.dirname`)
 * is the lane's larger class, and python — like rust — computes the full chain
 * (`metadata.qualified`) and publishes the leaf as the endpoint. Republishing the chain AS the
 * target was implemented, measured, and REVERTED: it breaks eight pinned fixtures that state the
 * lane's endpoint contract in their own words (`python/qualified-endpoint-spellings`,
 * `python/member-read-is-not-a-declaration`, `python/implements-interface-bases`,
 * `python/implements-proof-requires-binding`, `python/interface-declaration-needs-abc-meta`,
 * `python/interface-qualified-subscript-head`, `python/dispatch-reason-codes`,
 * `python/star-import-is-a-binding-rule`), and a claim verified against the target's own root
 * cannot be attached to a leaf. The measurement and the fixture evidence are in
 * `validation/m14/verification/PYTHON-FIX.md`.
 */
const PY_BUILTIN_NAMESPACE: ReadonlySet<string> = new Set(
  (
    "ArithmeticError AssertionError AttributeError BaseException BaseExceptionGroup BlockingIOError "
    + "BrokenPipeError BufferError BytesWarning ChildProcessError ConnectionAbortedError ConnectionError "
    + "ConnectionRefusedError ConnectionResetError DeprecationWarning EOFError Ellipsis EncodingWarning "
    + "EnvironmentError Exception ExceptionGroup False FileExistsError FileNotFoundError FloatingPointError "
    + "FutureWarning GeneratorExit IOError ImportError ImportWarning IndentationError IndexError "
    + "InterruptedError IsADirectoryError KeyError KeyboardInterrupt LookupError MemoryError "
    + "ModuleNotFoundError NameError None NotADirectoryError NotImplemented NotImplementedError OSError "
    + "OverflowError PendingDeprecationWarning PermissionError ProcessLookupError RecursionError "
    + "ReferenceError ResourceWarning RuntimeError RuntimeWarning StopAsyncIteration StopIteration "
    + "SyntaxError SyntaxWarning SystemError SystemExit TabError TimeoutError True TypeError "
    + "UnboundLocalError UnicodeDecodeError UnicodeEncodeError UnicodeError UnicodeTranslateError "
    + "UnicodeWarning UserWarning ValueError Warning ZeroDivisionError __build_class__ __debug__ __doc__ "
    + "__import__ __loader__ __name__ __package__ __spec__ abs aiter all anext any ascii bin bool "
    + "breakpoint bytearray bytes callable chr classmethod compile complex copyright credits delattr dict "
    + "dir divmod enumerate eval exec exit filter float format frozenset getattr globals hasattr hash help "
    + "hex id input int isinstance issubclass iter len license list locals map max memoryview min next "
    + "object oct open ord pow print property quit range repr reversed round set setattr slice sorted "
    + "staticmethod str sum super tuple type vars zip"
  ).split(" "),
)

/**
 * THE EDGE TYPES A LANGUAGE-NAMESPACE CLAIM IS CERTIFIED ON — and only these, because the
 * claim says "the TARGET names a language namespace" and on some types the target is not a name
 * at all.
 *
 *   `uses`   EXCLUDED, and this is the one that would have been wrong. A `uses` edge is a
 *            MEMBER READ: its target is the member's own leaf (`self.stash` publishes `stash`,
 *            `obj.type` publishes `type`), so a leaf that happens to spell a builtin is a
 *            member NAME and not the interpreter's namespace. Measured on the 400-file gate
 *            row: including `uses` certified 409 edges, 200 of them edges the project had
 *            already RESOLVED — the false-claim class, removed by this exclusion.
 *            THE ONE QUALIFICATION IS ADDITIVE AND NARROW: `uses` itself is still excluded for the
 *            reason above. What the exclusion does not reach is a row whose TARGET is a namespace
 *            name, and that shape was measured and refused (see the `uses` note inside
 *            `certifyLanguageNamespaceRoutes`): the claim is verified against the TARGET, so a
 *            member-leaf target cannot carry it, and widening the claim kind is the shared
 *            arbiter's decision, not this lane's.
 *   `calls`  EXCLUDED for the BLANKET claim, and the exclusion is right for the reason it gives:
 *            the call emitter returns on a `PYTHON_BUILTINS` target (`processOneCall`), so a bare
 *            `len(x)` / `print(x)` can never be an edge at all. What it does NOT cover is every
 *            name in the NAMESPACE that is not a call in the filter — `SystemExit`,
 *            `AssertionError`, `ValueError` are raised, not called, and are edge targets. Those
 *            are admitted by `PY_NAMESPACE_BARE_CALL_REASONS` below: the row must be a CALL whose
 *            reason says the callee is a BARE name, and the target must be OUTSIDE the call filter.
 *            Measured on this population: 26 rows (24 `raise SystemExit(...)`, 2
 *            `raise AssertionError(...)`), all previously unmarked and reading `unresolved`.
 *   `contains`, `exports`, `imports`, `overrides`, `instantiates` name declarations and import
 *            specifiers rather than language namespaces.
 *
 * What is left is exactly the types on which a bare name IS a reference to something the
 * interpreter owns: a type annotation, a heritage base, an interface base — and, since the
 * `decorates` emission, a decorator (`@property`, `@staticmethod`, `@classmethod` are BUILTIN
 * names, and the same two guards do the work: a file that declares or imports the name keeps
 * no claim, and a decorated declaration's own nested/local shape publishes no row at all).
 */
const PY_NAMESPACE_CLAIM_TYPES: ReadonlySet<string> = new Set([
  "references", "extends", "implements", "decorates",
])

/**
 * THE NAMESPACE NAMES THE CALL EMITTER CAN NEVER HAVE SWALLOWED — the interpreter's namespace
 * MINUS the call filter (`PYTHON_BUILTINS`), computed from the two declared lists rather than
 * written out again.
 *
 * WHY THE SUBTRACTION IS THE GUARD. `PY_NAMESPACE_CLAIM_TYPES` excluded `calls` because the call
 * emitter returns on a `PYTHON_BUILTINS` target — true, and it says exactly which names a `calls`
 * row can therefore never carry. The 86 names the namespace holds and the filter does not are
 * legal call targets, and the lane measures them: `raise SystemExit(main())` is a `calls` row with
 * reason `bare-name-callee` and target `SystemExit`, and before this set it carried no claim and
 * read `unresolved`. The subtraction keeps the original exclusion's property intact — a claim on a
 * name the filter DID swallow is unreachable — while closing the half the exclusion assumed away.
 */
const PY_NAMESPACE_CALL_SURVIVORS: ReadonlySet<string> = (() => {
  const out = new Set<string>()
  for (const n of PY_BUILTIN_NAMESPACE) if (!PYTHON_BUILTINS.has(n)) out.add(n)
  return out
})()

/**
 * THE REASON CODES ON WHICH A `calls` EDGE'S TARGET IS A NAME THE SOURCE WROTE BARE.
 *
 * `bare-name-callee` is the call emitter's own code for `f(...)` where `f` is not bound in an
 * enclosing function (`isLocalCalleeName`) — the shape `raise ValueError(...)` and `raise
 * SystemExit(...)` produce. `in-file-class-constructor` is NOT here: an `instantiates` row names a
 * class THIS FILE declared, which is the opposite of a namespace name.
 *
 * The other call codes carry receivers (`dispatch-on-receiver`, `external-member-call`) or are
 * covered by their own claim mechanisms, and a `calls` row whose reason is not in this set keeps
 * the old, blanket exclusion.
 */
const PY_NAMESPACE_BARE_CALL_REASONS: ReadonlySet<string> = new Set(["bare-name-callee"])


/**
 * THE REASON CODES THAT SAY THE NAME IS BOUND IN THIS FILE, NOT IN THE LANGUAGE.
 *
 * `dynamicTypeBindingReason` returns these when the name is a parameter, assignment, walrus or
 * comprehension target, a nested `def`/`class` name, a PEP-695 type parameter, or a member of a
 * runtime object. In every one of those the source is NOT naming the interpreter's builtin —
 * `def f(type): ... isinstance(x, type)` names the parameter — so the claim would be false and
 * the analyzer has already stated why. A claimed edge keeps its reason code; it simply does not
 * get a namespace claim on top of a reason that says the opposite.
 */
const PY_NAMESPACE_REFUSING_REASONS: ReadonlySet<string> = new Set([
  "local-binding-target", "inline-type-parameter", "member-read",
])

/**
 * THE IMPORT-EVIDENCE EXTERNAL CLAIM — the class this lane's census calls `EXTERNAL`, published
 * on the key the arbiter reads.
 *
 * THE DEFECT THIS CLOSES. `python-endpoint-resolution.ts` already bins an endpoint whose name
 * "binds to a name this file IMPORTED and to nothing in the corpus" as EXTERNAL — its own words,
 * its own axis — and on the 400-file census that bin holds calls 545 · uses 68 · references
 * 1,105 · extends 28 (project scope, `cause-400.log`). The analyzer published NO marker for
 * them, so the arbiter counted every one as `unresolved`: an unmarked external edge is
 * indistinguishable from a broken one, and the gate says so in its own docstring. This is the
 * fleet's finding (a), on this lane: the reason is computed and thrown away.
 *
 * THE CLAIM IS THE FILE'S OWN IMPORT STATEMENT, and the evidence is checkable in the file:
 *
 *   `from pathlib import Path`   binds `Path`                  -> `Path` is pathlib's name
 *   `import os`                  binds `os`                    -> `os.path.exists` is os.path's
 *   `import pyarrow as pa`       binds `pa`                    -> `pa.Table` is pyarrow's
 *
 * The target stays the LEAF in every case — the endpoint contract eight fixtures pin — and this
 * pass only ADDS metadata. It cannot raise `resolved`, cannot move a tie-break, and cannot touch
 * `collRes`: the arbiter reads an external claim only where the target names nothing.
 *
 * WHY THIS IS NOT THE "MARK EVERY UNRESOLVED EDGE EXTERNAL" FREE PASS. Three properties, each
 * one a fact about the FILE rather than about the corpus being empty:
 *   1. THE NAME MUST BE BOUND BY A MODULE-LEVEL IMPORT of this file (`bound`), or the target's
 *      own written route must start at such a binding (`route`). A dynamic member call
 *      (`self.m()`), a local receiver (`recv.m()`), a bare name bound by nothing — all keep
 *      the old reading. That is the boundary the census draws between `declared-external` and
 *      `declared-dynamic`, and the boundary the previous round proved CLOSED for a declared
 *      cause (the target is a bare leaf, so `targetOwner` is null and a `baseBeyondRunScope`
 *      claim is REFUTED by the arbiter's own spelling check).
 *   2. A NAME THIS FILE DECLARES IS NOT EXTERNAL (`declaredHere`), and neither is a name any
 *      function in this file binds (`shadowedAnywhere`) — the local shadows the import by
 *      python's own LEGB rule, so the import is not the binding the read sees.
 *   3. IT IS REFUTABLE BY THE PROJECT. The arbiter verifies the claim against the project key
 *      space (`verifyExternalClaim`); a project that declares the name in the SAME FILE
 *      contradicts it (`claimDispositionOnAmbiguous` -> `contradicted`) and one that declares it
 *      in another file contributes no failure but is reported `ownFileSilent`.
 *
 * RELATIVE and `__future__` imports are excluded: the first names THIS project, the second binds
 * no name at all (PY-D19's own ruling), so neither is evidence of externality.
 *
 * ONE CLAIM PER EDGE. An edge that already carries the builtin namespace claim keeps it (the
 * earlier certifier runs first), which is the rule zig's post-pass states: a reader can see
 * WHICH mechanism verified what.
 */
const PY_IMPORT_CLAIM_TYPES: ReadonlySet<string> = new Set([
  "calls", "uses", "references", "extends", "implements", "decorates",
])

/**
 * THE REASON CODES THAT SAY THE NAME IS BOUND IN THIS FILE, NOT IN AN IMPORT.
 *
 * `local-binding-target` and `inline-type-parameter` are the reference-side refusals the namespace
 * claim already lists; `local-callee` is the call-side one (PY-D14: a nested `def`, a parameter or
 * a local assignment shadows the module name by LEGB). A `uses` edge's `member-read` is NOT a
 * refusal here: its ROUTE is the evidence, and `self.x` / `rows.x` simply have no imported root.
 */
const PY_IMPORT_REFUSING_REASONS: ReadonlySet<string> = new Set([
  "local-binding-target", "inline-type-parameter", "local-callee",
])

/**
 * VERIFY_PY10 — REMOVED, with the measurement that removed it.
 *
 * This set gated the name on a `class_definition` and a `function_definition`, which is
 * the one place it could not do any good: if the grammar produced a `def X` or a
 * `class X` node, then `X` IS a declaration. The list reads as if it were written to keep
 * synthetic scope names out of the symbol table, and it does that job elsewhere — but
 * here it was filtering DECLARATIONS by name, and one of its four entries is a legal
 * method name that a real framework ships.
 *
 *     django/template/loader_tags.py:71     def super(self):
 *
 * `super` is a builtin FUNCTION, so the gate skipped the whole `function_definition`
 * branch — not just the symbol, but `ctx.currentFunction = "super"` and the exit frame
 * that restores it. The walk then descended into that method's body with
 * `currentFunction === undefined` and `currentClass === "BlockNode"`, which is the shape
 * of a class body. Measured consequences, all in that one file, all from this one line:
 *
 *   LOSS        1 symbol (`BlockNode.super`) and its `contains` edge. `super` is not a
 *               scratch name in django — `{{ block.super }}` is the documented template
 *               API for it.
 *   FABRICATION 1 symbol (`BlockNode.render_context`, a method LOCAL at L77) published as
 *               a class member, because a local assignment inside a mis-scoped method
 *               reaches the class-body Property branch.
 *   DANGLING    7 `uses` edges with source `super` — `extractMemberUses` is a SECOND
 *               walk with no denylist, so it bound the owner the main walk refused to
 *               bind. The graph therefore carried edges naming a symbol that did not
 *               exist, which is the "stored and compared against nothing" shape.
 *   MISATTRIB   4 `calls` edges sourced to the CLASS instead of the method.
 *
 * The independent oracle found this as 4 `missing calls` + 5 `unexplained calls` + 1
 * `missing contains` + 1 `unexplained contains` on django — 11 rows, 10 of them this one
 * gate.
 *
 * BLAST RADIUS, measured before removing anything: every `def`/`class` declaration in all
 * 5,364 code-bearing corpus files whose name is in this set. Exactly ONE — the `super`
 * above. Zero named `self`, `cls`, `this`, `None`, `True` or `False`. (`None`, `True` and
 * `False` are keywords, so they can never be a declaration name at all; `self`, `cls` and
 * `this` are ordinary identifiers and simply do not occur in this corpus.) So the change
 * is zero-delta on 5,363 of 5,364 files and fixes the 5,364th.
 */

/**
 * INCOMING_PY / M14 §4 — the reason a `references` edge is at 0.95 rather than 1.0,
 * keyed by the annotation POSITION the name was written in.
 *
 * Declared as a table rather than inlined at the push site because the position is
 * already an input to that call and a table is the only spelling that cannot drift
 * from the field it mirrors: `metadata.relationshipType` and `metadata.reasonCode`
 * are both derived from `relType`, one lookup apart.
 */
const PY_REFERENCE_REASON: Record<string, string> = {
  declared_type: "annotation-type",
  return_type: "return-annotation",
  instanceof_check: "instanceof-check",
  // PY-D44: the two CALL positions that name a type rather than a value. `cast(Foo, x)` and
  // `TypeVar("T", bound=Foo)` are type references by the language's own convention, and neither is
  // an annotation — a consumer that filters on "the author wrote a type here" wants them apart from
  // `x: Foo`, so they get their own codes rather than borrowing `annotation-type`.
  cast_type: "cast-type",
  typevar_bound: "typevar-bound",
  // PY-D45: the VALUE of a PEP 695 alias — `type Vec = list[Payload]` writes `Payload` in a type
  // position and the statement is not an assignment, so no existing branch saw it.
  type_alias_value: "type-alias-value",
}

/**
 * PY-D15 / PY-D16 (round 8) — THE TWO WAYS A TYPE-HOLDING NAME BINDS LOCALLY, and why each is a
 * different fact rather than two spellings of one.
 *
 * A `references` edge names a type. When the name is bound in the reference's OWN ENCLOSING
 * FUNCTION, no project-wide declaration exists for it and none can be invented — but WHICH local
 * scope bound it changes what a consumer should do, so the code says which one:
 *
 *   local-binding-target    a parameter, a walrus target, an assignment / `for` / `with` / `except`
 *                           target, or a nested `def`/`class` name. The name holds a VALUE at
 *                           runtime — `isinstance(obj, type_or_tuple)` where `type_or_tuple` comes
 *                           from a dict lookup, `class Row(dump_cls)` where the base was chosen by
 *                           an `if`. Nothing in this file decides its type; a reader of the edge
 *                           must not treat the leaf as a class name.
 *   inline-type-parameter   a PEP-695 `def f[T]` / `class C[T]` / `type A[T]` type parameter,
 *                           declared by the reference's own def. This is NOT shadowing and NOT a
 *                           value: the name is a TYPE, introduced by the signature being annotated.
 *                           It stays unresolved at project scope for a reason worth stating — the
 *                           parameter is bound in the def's own lexical scope, python exposes it
 *                           nowhere else, so publishing a file-scope symbol for it would be a lie
 *                           about scope (and two `def get[TValue]` in one file would publish two
 *                           symbols of one name, which the store can only call ambiguous).
 *
 * Both are DECLARED, not defects: the analyzer is stating a fact about python's LEGB rule, exactly
 * as `local-callee` does for a call. The local check runs FIRST of the two, so a def whose body
 * rebinds a type-parameter name is reported by the binding that actually holds at runtime.
 */
// (The two codes are emitted by `dynamicTypeBindingReason`; they are read back by the resolution
// verdict's `DECLARED_LOCAL` axis, which is where the mapping from a code to an axis lives.)

/**
 * The python framework trigger surface (#747).
 *
 * The context carried a `frameworks: Record<string, boolean>` field that NOTHING ever
 * wrote, while the emitter published `hasFrameworkIntelligence: true` on every file — a
 * capability claimed over a surface that could never fire. Measured before the fix: a
 * minimal Django model and a minimal Flask app both detected `[]`, 0 of 187 real corpus
 * files ever detected anything, and the R8 census reported the surface as DEAD.
 *
 * The markers are IMPORT ROOTS taken from the parsed AST, never text scanning, and the
 * table is declared the way csharp's CS_FRAMEWORK_MARKERS is (CONV-CS-2, java sibling)
 * rather than inferred from a corpus. One root per line, so a marker that stops matching
 * is a visible deletion here and not a silent loss of detection.
 *
 * MEASURED, and the reason the table grew: 3,271 corpus `.py` files carrying 160 distinct
 * non-stdlib import roots (stdlib list from `sys.stdlib_module_names`, not guessed). Of the
 * nine roots this table declared, SEVEN NEVER FIRE — `celery`, `django`, `fastapi`, `flask`,
 * `sqlalchemy`, `starlette` and `tornado` occur zero times. Only `pytest` (1,010 sites) and
 * `aiohttp` (1) matched anything at all. A marker that fires nowhere is not coverage, it is
 * a line in a table, and the original census had no way to tell the two apart because the
 * only evidence it gathered was that the surface was reachable.
 *
 * The four roots added below are the corpus's own, and each is a FRAMEWORK rather than a
 * library — the distinction matters because `metadata.framework` is a single primary pick,
 * so admitting `requests` or `numpy` here would make thousands of files report a library as
 * their framework. `ansible` is the corpus's dominant framework by an order of magnitude
 * (3,452 sites across 322 directories) and was entirely absent. `unittest` is the STANDARD
 * LIBRARY's own test framework, detected in 132 corpus files, while `pytest` was already
 * present: the table could name the third-party test runner and not the one that ships with
 * the language. `setuptools` (20) and `sphinx` (19) are the build and documentation
 * frameworks.
 *
 * Cython is deliberately NOT here. It is the corpus's second-largest root by a wide margin
 * (260 lower-case + 169 capitalised import sites) and it is a DIALECT, not a framework — and
 * no lane in this repository publishes a `dialect` field, so a Cython marker here would have
 * to be recorded as a framework in order to be recorded at all. That is a cross-lane concept
 * worth having and not one to invent inside a single analyzer; it is filed in the review as
 * PY-16 rather than smuggled in under `framework`.
 *
 * A SECOND, INDEPENDENT python framework table exists — `FrameworkDetector.detectPythonFrameworks`
 * in `src/ast/framework-intelligence.ts` — and `enhanceWithFrameworkIntelligence` MERGES its
 * output into this metadata, so the field a consumer reads is the union of the two and neither
 * table alone explains it. Measured on the corpus, the union is 10 frameworks and the split is
 * not the one this table's shape suggests: `pandas`, `numpy`, `tensorflow` and `pytorch` come
 * ONLY from the shared detector and appear nowhere here, while `starlette`, `sqlalchemy`,
 * `aiohttp`, `celery`, `ansible`, `setuptools`, `sphinx` and `unittest` come ONLY from here.
 * Five entries — `django`, `flask`, `fastapi`, `tornado`, `pytest` — are declared in BOTH, and
 * those five are free to drift apart with nothing to notice. That duplication is PY-17 and it is
 * the more interesting half of this finding: the seven dead markers above are mostly markers the
 * shared detector already covers, so the table was not providing coverage the product lacked so
 * much as a second source of truth for a field it already had. The four roots added here are
 * precisely the ones the shared detector does NOT carry, which is why they are the four worth
 * having.
 */
const PY_FRAMEWORK_MARKERS: Record<string, { framework: string; pattern: string }> = {
  django: { framework: "Django", pattern: "orm" },
  flask: { framework: "Flask", pattern: "wsgi_app" },
  fastapi: { framework: "FastAPI", pattern: "asgi_app" },
  starlette: { framework: "Starlette", pattern: "asgi_app" },
  sqlalchemy: { framework: "SQLAlchemy", pattern: "orm" },
  tornado: { framework: "Tornado", pattern: "async_web" },
  aiohttp: { framework: "aiohttp", pattern: "async_http" },
  celery: { framework: "Celery", pattern: "task_queue" },
  ansible: { framework: "ansible", pattern: "automation" },
  setuptools: { framework: "setuptools", pattern: "build" },
  sphinx: { framework: "sphinx", pattern: "documentation" },
  // Testing frameworks stay LAST, so `framework` (the primary pick, taken from the first
  // entry) reports the application framework in a file that imports both — the same rule
  // and the same reason as the table's original ordering.
  pytest: { framework: "pytest", pattern: "testing" },
  unittest: { framework: "unittest", pattern: "testing" },
}

/** framework name -> its declared pattern kind, so the emitted array stays aligned. */
const PY_FRAMEWORK_PATTERN: Record<string, string> = Object.fromEntries(
  Object.values(PY_FRAMEWORK_MARKERS).map((m) => [m.framework, m.pattern]),
)

/**
 * The emitted ORDER, and therefore the primary pick: the table's own declaration order,
 * which is application frameworks first and test frameworks last — the same rule and the
 * same reason as csharp's CS_FRAMEWORK_ORDER (CONV-CS-2), so a file that imports pytest
 * BEFORE django still reports Django as its framework. Import order would make the pick
 * depend on how the imports happen to be sorted, which is not a property of the code.
 */
const PY_FRAMEWORK_ORDER: string[] = Object.values(PY_FRAMEWORK_MARKERS).map((m) => m.framework)

/**
 * PYTHON'S STANDARD LIBRARY, AS A CLOSED SET — the one import class a SINGLE FILE can prove is
 * outside the project.
 *
 * WHY THIS EXISTS. `imports` measures 385 of 385 unresolved with `extOK 0` and `ext? 0`, i.e. not one
 * import edge carries any claim. Clause 1 admits two states — RESOLVED, or "carries a claim the
 * project verifies" — so an `import argparse` edge with no claim can only be counted as a failure,
 * even though the standard library is provably not part of the checkout. The fix is a CLAIM, never a
 * target: `argparse` is not a symbol this project declares, and inventing one would be the laundering
 * the contract forbids.
 *
 * THE SET IS AUTHORITATIVE, NOT A HEURISTIC: it is `sys.stdlib_module_names` from the pinned
 * interpreter (300 names), generated rather than typed, and the rule is stated here because it is the whole
 * justification — THE TOP-LEVEL SEGMENT of the imported module decides. `os` and `os.path` are both
 * stdlib; `pytest` is not, and `_pytest` is NOT matched by a leading-underscore heuristic, which is
 * why there is no such heuristic in the test below.
 *
 * WHAT THIS DOES NOT CLAIM, stated so the residue stays honest: a THIRD-PARTY module (`django`,
 * `pydantic`) and a PROJECT-LOCAL module imported absolutely (`ansible.errors`) are indistinguishable
 * from a single file — the analyzer has no project index — so neither is marked, and both stay
 * unresolved. That is the measured majority of this lane's import residual and it needs the
 * `context.projectIndex` route, not a wider set here.
 */
const PY_STDLIB_MODULES = new Set<string>([
  "__future__", "_abc", "_aix_support", "_ast", "_asyncio", "_bisect", "_blake2", "_bz2",
  "_codecs", "_codecs_cn", "_codecs_hk", "_codecs_iso2022", "_codecs_jp", "_codecs_kr", "_codecs_tw", "_collections",
  "_collections_abc", "_compat_pickle", "_compression", "_contextvars", "_crypt", "_csv", "_ctypes", "_curses",
  "_curses_panel", "_datetime", "_dbm", "_decimal", "_elementtree", "_frozen_importlib", "_frozen_importlib_external", "_functools",
  "_gdbm", "_hashlib", "_heapq", "_imp", "_io", "_json", "_locale", "_lsprof",
  "_lzma", "_markupbase", "_md5", "_msi", "_multibytecodec", "_multiprocessing", "_opcode", "_operator",
  "_osx_support", "_overlapped", "_pickle", "_posixshmem", "_posixsubprocess", "_py_abc", "_pydatetime", "_pydecimal",
  "_pyio", "_pylong", "_queue", "_random", "_scproxy", "_sha1", "_sha2", "_sha3",
  "_signal", "_sitebuiltins", "_socket", "_sqlite3", "_sre", "_ssl", "_stat", "_statistics",
  "_string", "_strptime", "_struct", "_symtable", "_thread", "_threading_local", "_tkinter", "_tokenize",
  "_tracemalloc", "_typing", "_uuid", "_warnings", "_weakref", "_weakrefset", "_winapi", "_zoneinfo",
  "abc", "aifc", "antigravity", "argparse", "array", "ast", "asyncio", "atexit",
  "audioop", "base64", "bdb", "binascii", "bisect", "builtins", "bz2", "cProfile",
  "calendar", "cgi", "cgitb", "chunk", "cmath", "cmd", "code", "codecs",
  "codeop", "collections", "colorsys", "compileall", "concurrent", "configparser", "contextlib", "contextvars",
  "copy", "copyreg", "crypt", "csv", "ctypes", "curses", "dataclasses", "datetime",
  "dbm", "decimal", "difflib", "dis", "doctest", "email", "encodings", "ensurepip",
  "enum", "errno", "faulthandler", "fcntl", "filecmp", "fileinput", "fnmatch", "fractions",
  "ftplib", "functools", "gc", "genericpath", "getopt", "getpass", "gettext", "glob",
  "graphlib", "grp", "gzip", "hashlib", "heapq", "hmac", "html", "http",
  "idlelib", "imaplib", "imghdr", "importlib", "inspect", "io", "ipaddress", "itertools",
  "json", "keyword", "lib2to3", "linecache", "locale", "logging", "lzma", "mailbox",
  "mailcap", "marshal", "math", "mimetypes", "mmap", "modulefinder", "msilib", "msvcrt",
  "multiprocessing", "netrc", "nis", "nntplib", "nt", "ntpath", "nturl2path", "numbers",
  "opcode", "operator", "optparse", "os", "ossaudiodev", "pathlib", "pdb", "pickle",
  "pickletools", "pipes", "pkgutil", "platform", "plistlib", "poplib", "posix", "posixpath",
  "pprint", "profile", "pstats", "pty", "pwd", "py_compile", "pyclbr", "pydoc",
  "pydoc_data", "pyexpat", "queue", "quopri", "random", "re", "readline", "reprlib",
  "resource", "rlcompleter", "runpy", "sched", "secrets", "select", "selectors", "shelve",
  "shlex", "shutil", "signal", "site", "smtplib", "sndhdr", "socket", "socketserver",
  "spwd", "sqlite3", "sre_compile", "sre_constants", "sre_parse", "ssl", "stat", "statistics",
  "string", "stringprep", "struct", "subprocess", "sunau", "symtable", "sys", "sysconfig",
  "syslog", "tabnanny", "tarfile", "telnetlib", "tempfile", "termios", "textwrap", "this",
  "threading", "time", "timeit", "tkinter", "token", "tokenize", "tomllib", "trace",
  "traceback", "tracemalloc", "tty", "turtle", "turtledemo", "types", "typing", "unicodedata",
  "unittest", "urllib", "uu", "uuid", "venv", "warnings", "wave", "weakref",
  "webbrowser", "winreg", "winsound", "wsgiref", "xdrlib", "xml", "xmlrpc", "zipapp",
  "zipfile", "zipimport", "zlib", "zoneinfo",
])

/**
 * Is the imported module the Python standard library? TOP-LEVEL SEGMENT ONLY, and a RELATIVE module is
 * NEVER stdlib — that second clause is a measured bug fix, not caution.
 *
 * The first version stripped leading dots before taking the top segment, so `from .types import UUID`
 * (module `.types`, project-local by the grammar) looked up `types` — a real stdlib name — and marked a
 * PROJECT-LOCAL import as the standard library. On the cap-50 stride sample that produced the claim's
 * ONLY 5 `externalVerified` edges, i.e. **every edge the instrument called "verified external" was a
 * false claim**: `.types`, `.select`, `.inspect` are this project's modules that happen to share a
 * spelling with stdlib names. A relative specifier is local BY THE GRAMMAR OF THE SOURCE, which is the
 * same rule the relative-import retarget below already relies on — so the dot is the whole answer.
 */
function isPyStdlibModule(moduleName: string): boolean {
  const m = String(moduleName ?? "").trim()
  if (m === "" || m.startsWith(".")) return false
  const top = m.split(".")[0] ?? ""
  return top !== "" && PY_STDLIB_MODULES.has(top)
}

/**
 * THE PROJECT'S OWN FILE SPACE, as a python-module predicate — the analyzer-side half of the
 * `context.projectIndex` capability (handoff §8.3), and the ONLY place this lane reads `modules`.
 *
 * WHAT IT ANSWERS, and the three-valued answer is the whole design:
 *
 *   `project-local`  some indexed file's path ENDS WITH the dotted module as a directory path
 *                    (`ansible.module_utils.facts.network.base` -> `.../facts/network/base.py`,
 *                    or `.../base/__init__.py`). The suffix, not the full path, because the repo
 *                    root is not python's `sys.path` root: ansible's files live under `lib/` while
 *                    the import is rooted at `ansible`. Two or more segments are required: a
 *                    ONE-segment dotted name could match a same-named file anywhere in the repo,
 *                    and that is exactly the false-binding class this lane already refused
 *                    (5 py / 432 ts / 276 js same-named project symbols).
 *   `third-party`    NO indexed file carries the module's root or its full dotted tail. This is
 *                    the only state in which the lane may CLAIM externality, and only when the
 *                    index is `complete === true` — a fragment that says "no such file" is not
 *                    the project saying it.
 *   `unknown`        a same-named file or a matching directory EXISTS somewhere, but the dotted
 *                    path does not line up (or the module is one segment). Neither resolved nor
 *                    claimed: a wrong resolution is worse than an unresolved row.
 *
 * RELATIVE MODULES ARE NEVER ASKED (the caller filters them): a relative import names this
 * project BY THE GRAMMAR, and the leading dot is part of the rule — stripping it once certified
 * a project-local import as the standard library (the 6-verified-false-edges defect in this
 * file's head comment).
 *
 * CACHED ON THE INDEX OBJECT: the predicate's backing sets cost one pass over the project's file
 * list, and the index is one object for the whole run (the WeakMap key is the ProjectIndex; a
 * run that replaces it gets a fresh answer). A per-file rebuild would be O(files) per file.
 */
const PY_MODULE_LOCALITY_CACHE = new WeakMap<object, (module: string) => "project-local" | "third-party" | "unknown">()

function projectModuleLocalityOf(index: { modules?: Set<string> }): (module: string) => "project-local" | "third-party" | "unknown" {
  const cached = PY_MODULE_LOCALITY_CACHE.get(index as object)
  if (cached) return cached
  const modules = index.modules ?? new Set<string>()
  // Normalised once: the index stores each file's path (as the builder received it — absolute in
  // the gate/production callers), its basename and its stem. Only the PATH entries are useful for
  // suffix matching, and a stem entry must be compared exactly.
  const paths: string[] = []
  const stems = new Set<string>()
  const dirSegments = new Set<string>()
  for (const raw of modules) {
    // BACKSLASHES TO SLASHES BY CHARACTER SCAN, not `replace(/\\/g, "/")`: the lane carries no
    // regex literal (the fleet's no-regex gate counts them per analyzer), and a one-character
    // substitution needs none. The index stores whatever separator the builder received, so both
    // spellings must normalise the same way before suffix matching.
    const rawText = String(raw)
    let m = ""
    for (let i = 0; i < rawText.length; i++) m += rawText[i] === "\\" ? "/" : rawText[i]
    if (m.length === 0) continue
    paths.push(m)
    const slash = m.lastIndexOf("/")
    const base = slash >= 0 ? m.slice(slash + 1) : m
    const dot = base.lastIndexOf(".")
    if (dot > 0) {
      const stem = base.slice(0, dot)
      if (stem.length > 0) stems.add(stem)
    }
    if (slash > 0) {
      const dir = m.slice(0, slash)
      const dSlash = dir.lastIndexOf("/")
      dirSegments.add(dSlash >= 0 ? dir.slice(dSlash + 1) : dir)
    }
  }
  const PY_EXTS = [".py", ".pyi", ".pyw"]
  const hasPathSuffix = (suffix: string): boolean => {
    for (const p of paths) {
      for (const ext of PY_EXTS) {
        if (p === suffix + ext || p.endsWith(`/${suffix}${ext}`) || p.endsWith(`/${suffix}/__init__${ext}`)) return true
      }
    }
    return false
  }
  const locality = (module: string): "project-local" | "third-party" | "unknown" => {
    const m = String(module ?? "").trim()
    if (m === "" || m.startsWith(".")) return "unknown"
    const segments = m.split(".").filter((s) => s.length > 0)
    if (segments.length === 0) return "unknown"
    // MULTI-SEGMENT: the dotted tail must line up with a real path suffix, longest tail first so
    // `a.b.c` is not satisfied by an unrelated `b/c.py` when `a/b/c.py` also exists.
    //
    // THE FLOOR WAS 2, AND THAT MARKED EVERY TOP-LEVEL MODULE EXTERNAL. A `from a import x`
    // import names a SINGLE segment, so the loop never ran for it; the verdict fell through
    // to the stem check below, where `a` matches `a.py`'s stem and therefore answered
    // `unknown` rather than `project-local`. `unknown` does not suppress the externality
    // stamp, so a call to a symbol the project itself declares was stored as an EXTERNAL
    // target (`externalReason:"imported-name"`, `bindingPolicy:"refused-external-claim"`)
    // and never bound — measured on the two-file fixture: 2 `calls` rows naming the
    // project's own `ref_target_py` with no target, on an index that holds it.
    //
    // The 2-segment floor is right for a MULTI-segment module (`a.b.c` must not be
    // satisfied by an unrelated `c.py`), and it is wrong for a single one, where the
    // whole module name is the path suffix. So the floor is the number of segments: 1.
    const floor = segments.length === 1 ? 1 : 2
    for (let k = segments.length; k >= floor; k--) {
      if (hasPathSuffix(segments.slice(segments.length - k).join("/"))) return "project-local"
    }
    // NOT PROVEN LOCAL. Claim externality only when the project shows no trace of the root: a
    // same-named file stem or directory segment anywhere makes the answer unknowable from here.
    const root = segments[0]!
    if (stems.has(root) || dirSegments.has(root)) return "unknown"
    return "third-party"
  }
  PY_MODULE_LOCALITY_CACHE.set(index as object, locality)
  return locality
}

export class RealPythonAnalyzer implements ASTEngine.LanguageAnalyzer {
  analyze(
    rootNode: Node,
    content: string,
    filePath: string,
    // The engine has always passed this fourth argument; Python was the one
    // lane whose signature stopped at three, so `overrideCompanion` was
    // unreachable and the resolver below read a `_overrideCompanion` key that
    // nothing ever set.
    context?: ASTEngine.AnalyzeContext,
  ): ASTEngine.ParseResult {
    // Regex-free module-name derivation: last path segment minus its final
    // extension (pure char scan — the extension is after the LAST dot).
    const base = filePath.split("/").pop() || "module"
    const dotIndex = base.lastIndexOf(".")
    const stem = dotIndex > 0 ? base.slice(0, dotIndex) : base
    // PY-13. The module name was the filename stem verbatim, so a file called
    // `my-module.py` published the scope `my-module` — which is not a valid Python
    // identifier, cannot be a symbol name, and cannot be typed. It was found by writing
    // a fixture: the harness's expected `from` did not match because the analyzer spelled
    // the module with a hyphen in it.
    //
    // Python module names ARE identifiers, so the stem is normalised to one: every
    // character that cannot appear in an identifier becomes `_`, and a leading digit gets
    // an underscore so the result is a legal name rather than a legal-looking one. This
    // changes nothing for the overwhelming majority of files (`__init__` and
    // `service_facts` are already identifiers) and makes the rest honest.
    const moduleName = (() => {
      let out = ""
      for (let i = 0; i < stem.length; i++) {
        const c = stem.charCodeAt(i)
        const ok = (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95
        out += ok ? stem[i] : "_"
      }
      if (out.length === 0) return "module"
      const first = out.charCodeAt(0)
      const startsWithDigit = first >= 48 && first <= 57
      return startsWithDigit ? `_${out}` : out
    })()
    const ctx: PythonContext = {
      content,
      filePath,
      symbols: [],
      relationships: [],
      imports: [],
      exports: [],
      errors: [],
      frameworks: {},
      patterns: {},
      functionSymbolIndex: {},
      declaredTypes: new Set(),
      importRoots: new Set(),
      moduleImportBindings: new Map(),
      moduleImportBindingShape: new Map(),
      conditionalImportBindings: new Set(),
      functionScopes: [],
      seenRels: new Set(),
      instanceAttrs: new Set(),
      currentModule: moduleName,
      currentClass: undefined,
      // RESOLVED 2026-10-02 (branch consolidation): a UNION.
      //   local  -- seeds the #924 class-key maps so bases resolve per CLASS, not per name.
      //   remote -- seeds `overrideCompanion` from the outer AnalyzeContext.
      currentClassKey: undefined,
      basesByClassKey: new Map(),
      qualifiedBasesByClassKey: new Map(),
      overrideCompanion: context?.overrideCompanion,
      currentFunction: undefined,
      functionLocals: new Map(),
      moduleName,
    }

    let cyclomaticComplexity = 1

    // PYD1 forward-reference pre-pass: collect in-file class/enum names
    // BEFORE the main walk. The walk resolves calls as it visits them, so a
    // class declared LATER in the file than its use site (`self.x =
    // ClosureTempAllocator(scope)` in Code.py L1224, class at L3732) was
    // invisible at call time — no instantiates edge. Python resolves names
    // at runtime, not positionally; the oracle's pre-pass never had this
    // bug (differential proved it: 72 forward-reference instantiates lost).
    const preScan = (n: Node): void => {
      if (n.type === "class_definition") {
        const nameNode = this.findChildByType(n, "identifier")
        if (nameNode?.text) ctx.declaredTypes.add(nameNode.text)
      }
      // INCOMING_PY — the import vocabulary, gathered in the walk that was already
      // happening. `import a.b as c` roots at `a`; `from .m import x` names no package
      // (a leading dot is not a root) and contributes nothing, exactly as
      // `noteFramework` already rules.
      if (n.type === "import_statement" || n.type === "import_from_statement") {
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (!c) continue
          if (c.type === "import" || c.text === "import") continue
          if (c.type !== "dotted_name" && c.type !== "relative_import" && c.type !== "aliased_import") continue
          if (c.text.startsWith(".")) continue
          const first = c.type === "aliased_import" ? (c.childForFieldName("name") ?? c.namedChild(0)) : c
          const root = first?.text.split(".")[0]
          if (root) ctx.importRoots.add(root)
        }
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) preScan(c)
      }
    }
    preScan(rootNode)

    // Interface bindings, same argument as `preScan` above and for the same reason:
    // `class C(ABC)` can sit ABOVE the `from abc import ABC` that proves the base is not a
    // user class named ABC, and python resolves names at runtime rather than positionally.
    ctx.interfaceBindings = this.collectInterfaceBindings(rootNode)

    // THE IMPORT-EVIDENCE BINDINGS, before the walk: `certifyImportEvidenceClaims` needs every
    // module-level import this file makes, including the ones written BELOW the name's first use.
    const IMPORT_BINDINGS = this.collectModuleImportBindings(rootNode)
    ctx.moduleImportBindings = IMPORT_BINDINGS.bindings
    ctx.moduleImportBindingShape = IMPORT_BINDINGS.shapes
    ctx.conditionalImportBindings = IMPORT_BINDINGS.conditional
    ctx.conditionalImportBindingBlocks = IMPORT_BINDINGS.conditionalBlocks
    ctx.conditionalImportBindingSites = IMPORT_BINDINGS.conditionalSites
    ctx.relativeImportBindings = IMPORT_BINDINGS.relative
    // A NAME THIS FILE REBINDS AT MODULE SCOPE IS NOT THE IMPORT'S ANY MORE. `import os` then
    // `os = build_client()` leaves the import statement in the file and the name bound to a VALUE —
    // the exact shape a rule keyed on the import list would certify. `collectGlobalWriteNames`
    // already covers `global os; os = …` inside a function.
    for (const nm of this.collectModuleRebindings(rootNode)) {
      ctx.moduleImportBindings.delete(nm)
      ctx.moduleImportBindingShape.delete(nm)
      IMPORT_BINDINGS.dataclasses.delete(nm)
    }

    // PY-D14 (round 7): the local binding set of every function, computed before the walk for the
    // same reason the two pre-passes above are — a bare-name callee's scope is a fact about the
    // whole function body, not about the position the walk happens to reach it from.
    ctx.functionLocals = this.collectFunctionLocals(rootNode)

    // THE LEXICAL SCOPES with line ranges, AFTER `functionLocals` exists: the certifier asks
    // "is this name a local at the EDGE'S OWN LINE?", so the ranges must carry the locals they
    // own. Built here rather than beside the import pre-pass because that runs earlier and would
    // see an empty map — which is exactly how the first version of this guard passed a negative
    // it was written to refuse.
    ctx.functionScopes = this.collectFunctionScopes(rootNode, ctx.functionLocals)

    // RECEIVER TYPING from static evidence, BEFORE the walk: the owner channel's extension
    // (`metadata.owner` for receivers whose type the source writes down). The lookup is lexical
    // and line-addressed, so it has to exist before any call/read site is walked; it also reads
    // `context.projectIndex` (only a COMPLETE index, fail-closed) so a project-declared class can
    // be proven class-like rather than guessed at from capitalisation.
    this.collectReceiverTypeHints(rootNode, ctx, context)

    // DATACLASS FIELD TYPES, same pre-walk reason: a field's declared type is a fact about the
    // class body, and the emission site needs it before it walks any method body.
    this.collectClassFieldOwners(rootNode, ctx, IMPORT_BINDINGS.dataclasses, context)

    // `super()`'s TARGET CLASS, same pre-walk reason and a stronger one: the call site is walked
    // before the sibling class declarations below it, so the hierarchy the lookup needs has to
    // exist before the first `super().__init__()` is reached. See `collectSuperMemberOwners`.
    this.collectSuperMemberOwners(rootNode, ctx, context)

    // #748 (M49 dup-key family ruling, Option A — the same rule js/ts/vue
    // pinned): python binds the LAST definition of a name in one container
    // scope, so an EARLIER same-name def is a PHANTOM — the runtime has
    // already rebound that attribute by the time the module finishes
    // executing, and the shadowed body can never run. Computed as a pre-pass
    // because the walk reaches the phantom BEFORE it can know a winner
    // follows; the walk then skips the whole subtree (no symbol, no body
    // edges, no complexity), which is the family contract's "phantom body
    // edges dropped" in the one place python can honour it — at emission.
    const phantomDefs = this.collectPhantomDefs(rootNode)

    // Iterative stack traversal (no recursion, no call-stack explosions).
    // Each frame carries the node plus scope bookkeeping so class/function
    // nesting is tracked exactly (siblings never inherit a parent scope).
    const stack: {
      node: Node
      isExit?: boolean
      // Exit frames ALWAYS restore both scopes (may restore to undefined).
      setClass?: string
      setFunc?: string
      /** the class DECLARATION to restore, which is not the same thing as the class name */
      setClassKey?: string
    }[] = [{ node: rootNode }]

    while (stack.length > 0) {
      const { node, isExit, setClass, setFunc, setClassKey } = stack.pop()!

      if (isExit) {
        ctx.currentClass = setClass
        ctx.currentClassKey = setClassKey
        ctx.currentFunction = setFunc
        continue
      }

      if (node.isMissing) continue

      // The shadowed earlier definition: unreachable by construction (see
      // collectPhantomDefs). Its subtree is not walked, so it contributes no
      // symbol, no outbound edge, and no cyclomatic decision point.
      if (this.isPhantom(node, phantomDefs)) continue

      if (node.hasError) {
        if (node.type === "ERROR") {
          ctx.errors.push({
            message: `Syntax ${node.type} detected. The Brain Engine is bypassing this broken node.`,
            range: this.nodeToRange(node),
            severity: "warning",
          })
        }
      }

      // --- Complexity: the grammar's emitted decision points ---
      if (
        node.type === "if_statement" || node.type === "elif_clause" ||
        node.type === "for_statement" || node.type === "while_statement" ||
        node.type === "match_statement" || node.type === "case_clause" ||
        node.type === "try_statement" || node.type === "except_clause" ||
        node.type === "with_statement" || node.type === "conditional_expression"
      ) {
        cyclomaticComplexity++
      } else if (node.type === "boolean_operator") {
        // `and`/`or` are anonymous operator tokens at child index 1.
        for (let i = 0; i < node.childCount; i++) {
          const c = node.child(i)
          if (c && (c.type === "and" || c.type === "or")) {
            cyclomaticComplexity++
            break
          }
        }
      }

      // --- Pattern tracking (metadata only, never synthetic symbols) ---
      if (node.type === "list_comprehension" || node.type === "set_comprehension" ||
          node.type === "dictionary_comprehension" || node.type === "generator_expression") {
        ctx.patterns["Comprehensions"] = true
      }
      if (node.type === "lambda") ctx.patterns["Lambdas"] = true
      if (node.type === "yield") ctx.patterns["Generators"] = true
      if (node.type === "await") ctx.patterns["Async"] = true
      if (node.type === "assert_statement") ctx.patterns["Assertions"] = true

      switch (node.type) {
        case "class_definition": {
          const nameNode = this.findChildByType(node, "identifier")
          if (nameNode && nameNode.text) {
            this.extractClass(node, ctx)
            const prevClass = ctx.currentClass
            const prevFunc = ctx.currentFunction
            const prevClassKey = ctx.currentClassKey
            ctx.currentClass = nameNode.text
            ctx.currentClassKey = `${nameNode.text}@${node.startPosition.row + 1}`
            ctx.currentFunction = undefined
            stack.push({
              node,
              isExit: true,
              setClass: prevClass,
              setFunc: prevFunc,
              setClassKey: prevClassKey,
            })
          }
          break
        }
        case "function_definition": {
          // NOTE: this grammar emits `function_definition` for async defs too
          // (an anonymous `async` token is child 0) — `async_function_definition`
          // never appears. Async-ness is detected via the token scan below.
          const nameNode = this.findChildByType(node, "identifier")
          if (nameNode && nameNode.text) {
            // Nested function inside another function body: scoped noise —
            // NOT a symbol, and its body's calls attribute to the enclosing
            // function (JS-family contract: locals/params/lambda-params are
            // not symbols; inner bodies keep the outer call source).
            if (ctx.currentFunction) {
              // A def inside a def is a lexical local, not a published symbol.
              // Descend through its body and signature for calls, uses, and
              // references, while preserving the enclosing function as source.
              for (let i = node.namedChildCount - 1; i >= 0; i--) {
                const child = node.namedChild(i)
                if (child) stack.push({ node: child })
              }
              break
            }
            if (ctx.currentClass) {
              this.extractMethod(node, ctx.currentClass, ctx)
            } else {
              this.extractFunction(node, ctx)
            }
            const prevFunc = ctx.currentFunction
            const prevClassKey = ctx.currentClassKey
            ctx.currentFunction = nameNode.text
            stack.push({
              node,
              isExit: true,
              setClass: ctx.currentClass,
              setFunc: prevFunc,
              // The class DECLARATION must be restored alongside the class NAME, and this exit
              // frame omitted it — so entering ANY method cleared `currentClassKey` on the way
              // out, and only the FIRST method of a class kept its owner's declaration.
              // Measured in `test_dataclasses.py`: of fifteen methods owned by
              // `TestMakeDataclass`, FOURTEEN had no `ownerClassKey`. The override resolution
              // then fell back to the name-keyed base table, which is precisely the path that
              // cannot tell a namesake from a base, and a class inheriting `unittest.TestCase`
              // next to a local `class TestCase` published fabricated overrides again.
              //
              // It is the same mistake as PY-21's defect three, one field wide: two pieces of
              // state that mean the same thing were tracked separately, and only one of them was
              // maintained on every path. The exit frame is the ONLY place a scope is restored,
              // which makes it the place a scope has to be complete.
              setClassKey: prevClassKey,
            })
          }
          break
        }
        case "import_statement":
        case "import_from_statement":
        // ROUND 18: tree-sitter-python gives `from __future__ import x` a node type of its own, so a
        // dispatch that lists only the two above leaves the file's own `__future__` dependency
        // unwalked — no row, no edge. See `extractImport` for the measurement and for what is
        // deliberately NOT changed for this shape (it binds no name).
        case "future_import_statement": {
          this.extractImport(node, ctx)
          break
        }
        case "assignment":
        case "augmented_assignment":
        case "named_expression": {
          this.extractAssignment(node, ctx)
          break
        }
        case "call": {
          this.processCall(node, ctx)
          break
        }
        case "type_alias_statement": {
          this.extractTypeAlias(node, ctx)
          break
        }
        case "decorated_definition": {
          // The decorator nodes are metadata on the wrapped class/function AND, since
          // `extractDecoratorReferences`, an EDGE (declaration -> decorator name with
          // `metadata.isDecorator`); the class/function node itself is visited as a
          // child normally.
          ctx.patterns["Decorators"] = true
          break
        }
        case "except_clause": {
          // Exception types in except clauses are references to exception
          // classes; keep as a pattern only (no relationship noise).
          ctx.patterns["Exception Handling"] = true
          break
        }
      }

      // Push children in reverse order to maintain document-order traversal.
      for (let i = node.namedChildCount - 1; i >= 0; i--) {
        const child = node.namedChild(i)
        if (child) stack.push({ node: child })
      }
    }

    // PY-D18 (round 10): `global X` + a creating write is a MODULE-scope binding, so publish the
    // symbol the write proves — after the walk, so the dedupe sees everything the file declared.
    // The dangling edges that named such a name now resolve to a real declaration in the real
    // scope CPython resolved it to, rather than being excused as unresolvable.
    this.publishGlobalWriteBindings(rootNode, ctx)

    // PY-D23 (round 12): a module-scope or class-scope binding written by a statement that is NOT
    // an assignment — `for x in …`, `with … as x`, `except E as x`. Same post-loop placement for
    // the same reason: the dedupe must see every declaration the file's other paths published.
    this.publishScopeBinderBindings(rootNode, ctx)

    // Post-loop: contains for class → member ownership (module-level symbols
    // are ownerless — Python has no module declaration, JS-family contract).
    for (const s of ctx.symbols) {
      const owner = s.ownerName
      if (owner) {
        // PY-23 (R7). The endpoint of this edge is a bare leaf, and a bare leaf can be a
        // name the STORE has already reserved. `SafeUUID` in CPython's `uuid.py` is an Enum
        // with a member literally named `unknown`:
        //
        //     class SafeUUID(Enum):
        //         safe = 0
        //         unsafe = -1
        //         unknown = None
        //
        // which published `contains SafeUUID -> unknown`. `unknown` is the placeholder
        // literal standing rule R7 forbids as an endpoint AND a member of the indexer's
        // own `GENERIC_SOURCE_NAMES` (`src/ast/parallel-indexer.ts:3519`), so a real
        // symbol and a synthetic scope became the same string, and nothing downstream can
        // tell them apart.
        //
        // Measured over the whole derived population (5,984 files) this was 7 edges, all
        // from this one construct: 1 `contains` and 6 `uses`, 4 of them in `uuid.py`
        // itself. Found by the RESOLVED question of the six-questions instrument and by
        // nothing else — no fixture, no mutant, no completeness gate, because the edge is
        // structurally perfect and its endpoint is a real member of a real class.
        //
        // The fix is not to drop the edge: the containment is true and `SafeUUID.unknown`
        // is navigable in Python. The fix is to publish the name the way every other
        // member edge in this analyzer already does — qualified by its owner — so the
        // endpoint is a real symbol path rather than a reserved bare word. Resolution then
        // finds the member instead of the indexer's synthetic-scope list matching first.
        this.pushRel(ctx, owner, qualifyReservedEndpoint(s.name, owner), ASTEngine.RelationshipType.Contains, 1.0, {}, s.range?.startLine)
      }
    }

    // Overrides: Derived.method -> Base.method when the base declares the
    // same-name method (in-file or via the cross-file companion index).
    this.extractOverrideRelationships(ctx, context)

    // PYD1 family contract: member READS emit `uses` (csharp/dart/php/ruby/
    // swift/objc all do — python was the only managedoo analyzer with none).
    // classifyEvidenceTier runs LAST so every edge — including declared-type
    // refs and member uses created above — leaves with an evidenceClass.
    this.extractDeclaredTypeRefs(rootNode, ctx.relationships, phantomDefs, ctx.moduleName, ctx.functionLocals, ctx)
    this.extractMemberUses(rootNode, ctx, phantomDefs)
    this.extractVirtualRegistrations(rootNode, ctx)
    // DECORATORS — `decorates` rows (declaration -> decorator name as written). Emitted
    // BEFORE `classifyEvidenceTier` so the new rows leave with an evidenceClass, and
    // before the claim passes so a decorator naming an imported module member is
    // certified like any other route (the claims only ADD metadata; they never rewrite
    // a target). See `extractDecoratorReferences` for the source/line/argument rules.
    this.extractDecoratorReferences(rootNode, ctx, phantomDefs)
    // THE PROJECT-INDEX PASS — only ever active when `context.projectIndex.complete === true`
    // (fail-closed: every sampled/index-less run is byte-identical to the behaviour before the
    // capability). It runs BEFORE the claim passes because it both ADDS a claim (third-party
    // imports) and SUPPRESSES one (a name whose module the project itself ships), and the
    // import-evidence certifier reads `ctx.projectModuleVerdict` for the suppression half.
    this.applyProjectIndexFacts(ctx, context)
    // PY-D47 — the qualified base, claimed only where the index proves the leaf is AMBIGUOUS.
    this.applyIndexQualifiedBaseClaims(ctx, context)
    // PY-D50 — a relative import's binding, claimed only where the name model has no answer.
    this.applyIndexRelativeBindingClaims(ctx, context)
    this.classifyEvidenceTier(ctx.relationships)
    // AND LAST, the language-namespace claim: it runs over the COMPLETE relationship set — so
    // that an edge added by any of the passes above is certified too — and it only ADDS a
    // metadata key, never a target, which is why it must not run before the emitters.
    this.certifyLanguageNamespaceRoutes(ctx)
    // AND THE IMPORT-EVIDENCE CLAIM, after the namespace claim so an edge carries ONE mechanism
    // (a builtin name this file also imports is claimed by the import, because the import
    // shadows the builtin at that name; the namespace certifier refuses import-bound names).
    this.certifyImportEvidenceClaims(ctx)
    this.certifyNamespaceCitations(ctx)
    this.certifyOwnerMemberAbsentClaims(rootNode, ctx, context)
    // THE `importedName` CLAIM — REBUILT AND LIVE (2026-10-20, the lane's D7 depth round). It was
    // HELD here from 2026-10-19 ("the cap-50 arm with the claim live read bindOK 266 / bindFAIL 2
    // and erodes extOK by 125") and PARKED as an INSTRUMENT GAP by the §18.30 ruling
    // ("extOK −16,025, ext? −7,540, bindOK +23,204, bindFAIL 361" on a full-population arm). The
    // rebuild replaces the lane-maintained vocabulary gate with the PROJECT's OWN answer, so the
    // claim lands exactly on the class the arbiter's project-absolute refiner leaves UNVERIFIABLE
    // and nowhere else — the erosion is removed by construction, not by narrowing after the fact.
    // FAIL-CLOSED: without a COMPLETE project index the method returns immediately, so every
    // sampled / index-less / incremental run is byte-identical to the behaviour before it existed.
    this.certifyImportedNameClaims(ctx, context)

    const detectedFrameworks: string[] = PY_FRAMEWORK_ORDER.filter((f) => ctx.frameworks[f])
    const detectedPatterns: string[] = []
    for (const p in ctx.patterns) detectedPatterns.push(p)

    // ── A MEMBER'S QUALIFIED NAME, PUBLISHED WHERE THIS ANALYZER ALREADY SPELLS IT ─────────
    //
    // `contains` for a member whose name is a RESERVED endpoint (`default`, `exports`, `unknown`,
    // the dunders) is spelled `Owner.member` — see `qualifyReservedEndpoint` and PY-23, which fixed
    // a real collision between a member literally named `unknown` and the indexer's synthetic-scope
    // list. But nothing in this analyzer published `Owner.member` as a DECLARATION: the symbol
    // carried `name: "default"` + `ownerName: "LegacyControllerJSONEncoder"` and no qualified
    // identity at all, so the edge's target named a path no symbol answered to. Measured on the
    // whole population: **53 `contains` rows unresolved**, and a corpus walk found 52 such targets
    // with **52 of 52** having a member symbol in their own file — the target was RIGHT and the
    // declaration it named was never published.
    //
    // Every other analyzer in this tree publishes the qualified identity
    // (`real-clean-analyzer.ts`, `real-hcl-analyzer.ts`, `real-dart-analyzer.ts`), and the arbiter
    // reads it as an ALIAS of the same declaration (`incoming-gate.ts`). Python was the lane with the
    // qualified TARGET and no qualified IDENTITY, which is why its own edge could not resolve.
    //
    // NARROWED TO THE RESERVED SET, AND THAT NARROWING IS A MEASUREMENT RATHER THAN A TASTE. The
    // first version published the identity for EVERY member. On the whole population that closed
    // the 53 rows (contains 135,605 -> 135,658 resolved, **0 unresolved**) and ALSO moved
    // `decorates` 1,468 -> 1,599 resolved — 27 of them real (`@_DirectCall.mark` on a module-level
    // instance of a class that declares `mark`), the rest rows whose dotted target happens to equal
    // some `Class.member` key in ANOTHER file of the repository (`@register.init` verifying against
    // a class named `register` that declares `init`). Buying 53 resolutions with a name-model
    // coincidence on ~100 decorator rows is a bad trade, so the field is published exactly where
    // this analyzer already SPELLS the qualified path: the `contains` target of a reserved member.
    // Re-measured with the narrowing: contains 135,658 / 135,658 resolved, 0 unresolved, and EVERY
    // other label byte-identical to the run before it.
    for (const s of ctx.symbols) {
      const owner = String(s.ownerName ?? "")
      if (owner.length === 0) continue
      const name = String(s.name ?? "")
      if (name.length === 0) continue
      if (!RESERVED_ENDPOINT_NAMES.has(name)) continue
      const existing = String((s as any).qualifiedName ?? "")
      if (existing.length > 0) continue
      ;(s as any).qualifiedName = `${owner}.${name}`
    }

    // ── THE MODULE ITSELF, AS A SYMBOL (PY-D53, 2026-12-07) ──────────────────────────────────
    //
    // Python has no module declaration node, so this lane never published one — while `from
    // memory_guard import memory_guard` and plain `import memory_guard` NAME the module as their
    // target. Those rows had nothing to bind to: `brain_import.resolved_symbol_id` was 0 of 1,238
    // on the SampleApp corpus, and `imports` EDGES spell `memory_guard:*`, whose item `*` the
    // resolver declines as "a namespace has no single target".
    //
    // THE NAME IS THE MODULE STEM (`brain_sdk`, not the path). That is what an import writes and
    // what `ImportInfo.module` / the edge target already carry, so the row and the symbol agree by
    // construction. A path-spelled name would be a second spelling of one fact and would not match
    // anything an importer says.
    //
    // MEASURED, AND THE NUMBER IS WHY THIS IS WORTH PUBLISHING. Simulating the store's OWN
    // `resolveImportLane` over the corpus's 121 internal python rows, with the two resolver gates
    // that currently block them corrected (`.py` is absent from `IMPORT_EXTENSIONS`, and
    // `import-resolution.ts:2138` re-forces every bare specifier to external, discarding the
    // `is_external=0` this analyzer now writes):
    //     WITHOUT a module symbol  97 of 121 resolve
    //     WITH    a module symbol 119 of 121 resolve
    // The 22-row difference is exactly the `import X` shape, where the item IS the module. So this
    // symbol is not decoration — it is the target of a fifth of this lane's internal imports.
    //
    // IT IS ALSO THE ONLY SPAN IN THIS ANALYZER THAT MAY NOT EXCEED ITS FILE, so the extent is
    // computed with the same trailing-newline convention the markdown lane had to fix (a file
    // ending in "\n" has n lines, not n+1): a symbol whose `line_end` outruns `brain_file.line_count`
    // breaks an invariant the rest of the store relies on.
    {
      const lineCount = content.length === 0 ? 0 : content.split("\n").length - (content.endsWith("\n") ? 1 : 0)
      const stemIsTaken = ctx.symbols.some(
        (s) => String(s.name ?? "") === stem && String((s as any).ownerName ?? "") === "",
      )
      // A MODULE SYMBOL IS PUBLISHED EVEN WHEN A TOP-LEVEL DECLARATION SHARES THE STEM, because the
      // two are different bindings in python (`import m` rebinds the module; `from m import m`
      // takes the declaration) and the resolver's ambiguity guard, not this publisher, is the
      // right place to refuse a tie. Only ONE corpus file of 156 hits that shape, so the collision
      // is rare enough that hiding the module symbol would cost 22 real targets to dodge it.
      void stemIsTaken
      ctx.symbols.push({
        name: stem,
        kind: ASTEngine.SymbolKind.Module,
        id: stem,
        qualifiedName: stem,
        range: { startLine: 1, startColumn: 0, endLine: lineCount, endColumn: 0 },
        visibility: undefined,
        scope: "",
        metadata: { nodeType: "module", isPythonModule: true, isModuleScope: true },
      })
    }

    return {
      language: "python",
      symbols: ctx.symbols,
      relationships: ctx.relationships,
      imports: ctx.imports,
      exports: ctx.exports,
      errors: ctx.errors,
      metadata: {
        complexity: cyclomaticComplexity,
        linesOfCode: content.split("\n").length,
        cyclomaticComplexity,
        framework: detectedFrameworks[0],
        patterns: detectedPatterns,
        detectedFrameworks,
        frameworkPatterns: detectedFrameworks.map((f) => ({
          framework: f,
          patterns: [
            {
              type: PY_FRAMEWORK_PATTERN[f] ?? "usage",
              detected: true,
              description: `${f} usage detected`,
            },
          ],
        })),
        hasTypeInference: true,
        hasFrameworkIntelligence: true,
        analysisVersion: "3.1.0-python-m12.27",
      },
    }
  }

  // ========================================================================
  // EXTRACTION METHODS
  // ========================================================================

  /**
   * What this FILE proves about the names it uses — the evidence an `implements` edge
   * needs, gathered before the main walk because a class can precede the import that
   * proves its base (python resolves names at runtime, not positionally; the same reason
   * `preScan` exists above for forward references).
   *
   * WHY AN EDGE IS NEEDED AT ALL. Python has no `interface` keyword and no `implements`
   * clause. Measured over the whole derived corpus (5,984 python files through production
   * `parseFile`), the grammar produces 117 node types and NONE of
   * `interface_declaration` / `protocol_declaration` / `abstract_class_declaration` /
   * `implements_clause` / `trait_declaration`, against 21,008 `class_definition` nodes.
   * So the construct cannot arrive as its own grammar node — it arrives as something INSIDE
   * the base list, which is exactly where every other OO language puts `extends`.
   *
   * The base list therefore carries TWO distinct facts and the analyzer was publishing only
   * one of them as `extends`:
   *
   *   class C(Base)       Base is a class.            -> extends
   *   class C(Mapping)    Mapping is an INTERFACE.    -> implements
   *
   * The second line is not a python quirk. `collections.abc` is the standard library's
   * interface catalogue and `typing.Protocol` is its structural-interface primitive; measured
   * over the corpus, 100 class bases are proven to be one of these, 85 classes declare one
   * with `metaclass=ABCMeta`, and 113 classes declare one by carrying `@abstractmethod`
   * methods. `sqlite3/dbapi2.py:54` goes further and states conformance with NO inheritance
   * at all — `collections.abc.Sequence.register(Row)`.
   *
   * WHY THIS IS A PRE-PASS AND NOT A NAME LOOKUP. The proof is the FILE'S OWN IMPORT, not a
   * name's spelling. `ABC` is a legal class name a user can define, and 27 base occurrences
   * of `Protocol` in this corpus are exactly that (24 of them inside CPython's own
   * `typing.py`, which DEFINES the class it then names, plus asyncio's local `protocols`
   * module). Accepting the spelling would have relabelled 27 `extends` edges that are
   * correct. Every proof below is therefore either an import in this file, a dotted spelling
   * whose root this file imported, or a class this file itself declared abstract.
   */
  private collectInterfaceBindings(rootNode: Node): InterfaceBindings {
    const out: InterfaceBindings = {
      abcNames: new Set(),
      protocolNames: new Set(),
      collectionsAbcNames: new Set(),
      importRoots: new Set(),
      moduleAliases: new Map(),
      markerLines: new Map(),
      classDecls: [],
      localAbstractClasses: new Set(),
    }
    // ONE ITERATIVE WALK, not two recursive ones.
    //
    // MEASURED, and this is the reason the shape is what it is. The first version did a
    // recursive import scan and then a recursive abstract-class scan, both over the whole
    // tree and both before the main walk. On a derived 400-file sample through the
    // production path that cost +32.04% wall clock (36,426 ms -> 48,096 ms) against the
    // e73c3e58e baseline, for 30 additional edges — +0.00% relationship payload. A 32%
    // latency charge for 30 edges is a bad trade at any volume, and the brief is explicit
    // that an addition regressing a budget is to be reported rather than absorbed.
    //
    // Two things make it cheap now. The walks are MERGED: the abstract-class question needs
    // the import bindings, so a second pass existed only to sequence them, and the
    // dependency is resolved per class AFTER the walk instead — each class records the raw
    // evidence (does it name ABCMeta, which abstract-decorator leaves does its body use) and
    // the verdict is computed once the file's bindings are known. And the traversal is
    // ITERATIVE, matching this file's own stated contract ("Iterative stack traversal (no
    // recursion, no call-stack explosions)") — the recursive version was a latent stack
    // overflow on a deeply nested file, which is a correctness risk a timing number does not
    // show.
    const stack: Node[] = [rootNode]
    while (stack.length) {
      const n = stack.pop()!
      if (n.type === "import_statement") {
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (c?.type === "dotted_name") {
            out.importRoots.add(c.text.split(".")[0])
          } else if (c?.type === "aliased_import") {
            const imported = c.childForFieldName("name")?.text
            const alias = c.childForFieldName("alias")?.text
            if (imported && alias) {
              out.importRoots.add(alias)
              out.moduleAliases.set(alias, imported)
            }
          }
        }
      } else if (n.type === "import_from_statement") {
        const modNode = n.childForFieldName("module_name")
        const mod = modNode?.text ?? ""
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          // `.id`, not object identity: web-tree-sitter hands back a FRESH wrapper
          // on every access, so `c === modNode` was never true and the module name
          // of `from X import a` was read as a bound name — the guard this comment
          // describes had been a no-op since the day it was written (hygiene class
          // KAD2/TSD2, caught by script/m14/verify-analyzer-hygiene.ts).
          if (!c || c.id === modNode?.id) continue
          // `from X import a, b` — each named child after the module is a bound name.
          // An aliased import makes TWO names matter and conflating them is a real bug this
          // fixture caught: `from abc import ABC as BaseABC` PROVES the import name `ABC`
          // and BINDS the alias `BaseABC`. Testing the bound name against the literal
          // "ABC" silently failed to prove it, so `class C(BaseABC)` stayed `extends` — the
          // one shape that is unambiguously an abstract base class, mislabelled by an
          // alias.
          let imported: string | undefined
          let bound: string | undefined
          if (c.type === "identifier") { imported = c.text; bound = c.text }
          else if (c.type === "dotted_name") { imported = c.text; bound = c.text.slice(c.text.lastIndexOf(".") + 1) }
          else if (c.type === "aliased_import") {
            const alias = c.childForFieldName("alias")
            const nm = c.childForFieldName("name")
            imported = nm?.text
            bound = alias?.text ?? (imported ? imported.slice(imported.lastIndexOf(".") + 1) : undefined)
          }
          if (!imported || !bound) continue
          const importedLeaf = imported.slice(imported.lastIndexOf(".") + 1)
          // PY-29: every marker binding records the LINE it was made on, for the positional
          // bare-name test. `python/interface-implements` declares a local `class ABC` at L75
          // and a subclass at L80: without the line, `ABC` looks like the stdlib everywhere
          // in the file and that subclass gets a fabricated `implements`.
          const boundLine = n.startPosition.row + 1
          if (mod === "abc") {
            if (importedLeaf === "ABC" || importedLeaf === "ABCMeta") {
              out.abcNames.add(bound)
              out.markerLines.set(bound, boundLine)
            }
          } else if (mod === "typing" || mod === "typing_extensions") {
            // typing_extensions is the backport and is what a library still supporting 3.7
            // imports; measured on this corpus, pydantic writes
            // `from typing_extensions import Protocol` in 21 of its base lists. Accepting
            // only `typing` would have left the corpus's largest source of Protocol
            // declarations relabelled as `extends`.
            if (importedLeaf === "Protocol") {
              out.protocolNames.add(bound)
              out.markerLines.set(bound, boundLine)
            }
          } else if (mod === "collections.abc") {
            out.collectionsAbcNames.add(bound)
            out.markerLines.set(bound, boundLine)
          }
        }
      } else if (n.type === "class_definition") {
        // Record the class's RAW header evidence — the bases AS WRITTEN and whether the
        // header names ABCMeta. The tier verdict waits for the whole file's bindings, which
        // is the only ordering the single walk has to respect.
        const nameNode = this.findChildByType(n, "identifier")
        let namesAbcMeta = false
        const bases: PyBaseRef[] = []
        const args = this.findChildByType(n, "argument_list")
        if (args) {
          for (let i = 0; i < args.namedChildCount; i++) {
            const a = args.namedChild(i)
            if (!a) continue
            if (a.type === "keyword_argument") {
              const kn = a.childForFieldName("name")?.text
              const kv = a.childForFieldName("value")
              if (kn === "metaclass") {
                if (this.baseClassLeaf(kv) === "ABCMeta" || this.dottedTail(kv) === "abc.ABCMeta") namesAbcMeta = true
              }
              continue
            }
            const leaf = this.baseClassLeaf(a)
            if (!leaf) continue
            bases.push({ leaf, dotted: this.baseDottedSpelling(a) })
            if (leaf === "ABCMeta") namesAbcMeta = true
          }
        }
        if (nameNode?.text) {
          out.classDecls.push({
            name: nameNode.text,
            line: n.startPosition.row + 1,
            namesAbcMeta,
            bases,
          })
        }
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) stack.push(c)
      }
    }

    // Now that the file's bindings are known, settle each class. O(number of classes), not
    // O(tree).
    //
    // A CLASS DECLARES AN INTERFACE BY ITS HEADER, and by nothing else. The pass this
    // replaced also accepted `@abstractmethod` on a method — and that is a different claim,
    // measured false on the interpreter: `__abstractmethods__` is computed by
    // `ABCMeta.__new__`, so an `@abstractmethod` on a class whose metaclass is `type` is a
    // marker the interpreter does nothing with. `class ProductBuilder(object)` with four
    // such decorators (swift-corpus's `swift_build_support/products/product.py:544`) has an
    // empty `__abstractmethods__` and INSTANTIATES, and the lane was publishing a fabricated
    // `implements` at confidence 1.0 with `evidenceClass: structural` for every subclass of
    // such a class. Both spellings are pinned as forbid rows by
    // `python/interface-declaration-needs-abc-meta` (`SubNoopAbstract`, `SubPlain`), whose
    // positive rows (`SubAbcBase`, `SubMetaclassBase`, `SubProtocolBase`, `SubParameterised`,
    // `SubEmptyAbc`) are the three header shapes that DO declare one, at tier 0 and tier 1
    // alike. The decorator branch that fed it is deleted rather than left dormant: a rule
    // that fires on a spelling the interpreter ignores is not a rule a later edit should be
    // able to switch back on by accident.
    for (const c of out.classDecls) {
      if (this.pythonDeclaresInterface(c.name, out)) out.localAbstractClasses.add(c.name)
    }
    return out
  }

  /**
   * The dotted spelling a base expression was written with, or null for a bare name.
   *
   * PY-29: a SUBSCRIPT base records its HEAD's spelling. `typing.Protocol[RuntimeT]` is a
   * `subscript` whose head is the dotted name `typing.Protocol`, and the pre-pass read
   * "qualified" as `base.type === "attribute"`, so this head was classified as BARE and
   * resolved against whatever the file last bound `Protocol` to. In
   * `python/interface-qualified-subscript-head` that is a LOCAL class three lines below, so
   * both rows the fixture pins went missing; in the neighbouring fixture the same wrong rule
   * happens to reach the right answer, which is exactly why one fixture could not falsify it.
   * `extractClass` already reads that head as qualified for `qualifiedBases` — the same rule,
   * one position over, in the same file — so this is that rule made shareable rather than a
   * second convention.
   */
  private baseDottedSpelling(node: Node | null | undefined): string | null {
    if (!node) return null
    const head = node.type === "subscript" ? node.namedChild(0) : node
    if (!head) return null
    return this.dottedTail(head)
  }

  /**
   * Is this base an interface the file can PROVE, and by which reading?
   *
   * Tier 0 (`stdlib-interface-marker`): the base names a stdlib interface — `abc.ABC` /
   * `abc.ABCMeta`, `typing`/`typing_extensions.Protocol`, or anything out of
   * `collections.abc` — and the proof is this FILE's own binding, never the spelling. A
   * DOTTED base is self-proving once its ROOT is imported here (`import abc` makes `abc.ABC`
   * unspellable as a user class). A BARE base is positional: the name must be bound to the
   * marker by an import at or ABOVE the class's own line, and no class declaration may have
   * rebound it in between, because python evaluates the base expression against the module
   * globals as they stand on that line.
   *
   * Tier 1 (`in-file-interface-base`): the base names a class THIS FILE declares and whose
   * own header declares an interface — the transitivity python actually has, and the reason
   * `class Service(Repository)` is an implementation when `Repository(ABC)` is. Recursion is
   * guarded both by a visited set and by declaration ORDER (a base is declared before the
   * class that inherits it, or it is not the base), so a cyclic or forward reference cannot
   * loop or claim an interface that does not exist yet.
   */
  private pythonDeclaresInterface(name: string, ib: InterfaceBindings, seen: Set<string> = new Set()): boolean {
    if (seen.has(name)) return false
    seen.add(name)
    const decl = ib.classDecls.find((c) => c.name === name)
    if (!decl) return false
    if (decl.namesAbcMeta) return true
    for (const b of decl.bases) {
      if (this.pythonMarkerKindForBase(b, decl.line, ib)) return true
      const inFile = ib.classDecls.find((c) => c.name === b.leaf && c.line < decl.line)
      if (inFile && this.pythonDeclaresInterface(b.leaf, ib, seen)) return true
    }
    return false
  }

  /**
   * Tier 0 only: the stdlib marker a base proves, or null.
   *
   * Split out from `interfaceBaseKind` because the tier-1 verdict asks this question about
   * OTHER classes' bases, where there is no AST node in hand — only the recorded spelling
   * and the line it was written on.
   */
  private pythonMarkerKindForBase(base: PyBaseRef, atLine: number, ib: InterfaceBindings): string | null {
    if (base.dotted) {
      const root = base.dotted.split(".")[0]
      if (!ib.importRoots.has(root)) return null
      const module = ib.moduleAliases.get(root) ?? root
      const qualified = `${module}${base.dotted.slice(root.length)}`
      if (qualified === "abc.ABC" || qualified === "abc.ABCMeta") return "abc"
      if (qualified === "typing.Protocol" || qualified === "typing_extensions.Protocol") return "typing"
      if (qualified.startsWith("collections.abc.")) return "collections.abc"
      return null
    }
    const boundLine = ib.markerLines.get(base.leaf)
    if (boundLine === undefined || boundLine > atLine) return null
    // A class THIS FILE declares with the same name, above this line, rebinds the name and
    // wins: the base expression sees the local class, not the import.
    const shadow = ib.classDecls.find((c) => c.name === base.leaf && c.line < atLine)
    if (shadow) return null
    if (ib.abcNames.has(base.leaf)) return "abc"
    if (ib.protocolNames.has(base.leaf)) return "typing"
    if (ib.collectionsAbcNames.has(base.leaf)) return "collections.abc"
    return null
  }

/**
   * Is this class base an INTERFACE rather than a class?
   *
   * Returns the proving module when it is, and null when it is not — the caller then emits
   * `extends`. One base, one edge, and the label is the most specific true label: this is
   * the same decision the C# lane made on the same construct
   * (`src/ast/real-csharp-analyzer.ts:1371-1380`, `isImplements ? Implements : Extends`),
   * and it is why publishing BOTH labels is not done here either — two edges for one
   * syntactic fact double the graph without adding information, which is the argument this
   * lane already used to rule `references` out.
   *
   * `typing.Generic` is measured and EXCLUDED: 291 base occurrences in this corpus, more
   * than `ABC` and `Protocol` combined, and it is a type-parameter marker, not an
   * interface. Accepting it would have made `implements` the largest type in the analyzer
   * and been wrong about every one of those edges.
   *
   * PY-25 — THAT EXCLUSION WAS DEAD CODE, and mutation is what found it. This method
   * originally carried an explicit `leaf === "Generic"` refusal. Mutant M5b deleted the
   * clause outright and **every one of the 21 python fixtures still passed**, because
   * `Generic` is never in `abcNames`, `protocolNames` or `collectionsAbcNames` — only
   * `Protocol` is carried from `typing` — so the clause could never have fired. A dead
   * branch is exactly what the workstream says source derivation cannot see ("a branch that
   * never matches is dead code and derivation cannot see it"), and this is that case found
   * by deliberately breaking the code rather than by reading it.
   *
   * So the clause is deleted, because leaving a guard that guards nothing is worse than
   * not having it: it advertises a protection that a future edit can remove without any
   * test noticing. The real mechanism is one line above in `collectInterfaceBindings` —
   * only `Protocol` is carried out of `typing` — and the measurement that keeps it that
   * way is in the fixture, as a forbid row on `GenericOnly -> Generic` which fails the
   * moment anyone adds `Generic` to the typing set.
   */
  private interfaceBaseKind(base: Node, ib: InterfaceBindings, atLine: number): { kind: string; reasonCode: string } | null {
    const leaf = this.baseClassLeaf(base)
    if (!leaf) return null
    // A DOTTED base is a DIFFERENT BINDING from the bare name, and the bare-name proofs
    // must not be consulted for it.
    //
    // PY-26, found by the fixture row written to kill a different mutant. Given
    //
    //     from typing import Protocol
    //     class Unbound(vendor_base.Protocol): ...
    //
    // the bare route fired first — `Protocol` IS a proven name in this file — and relabelled
    // `vendor_base.Protocol`, which is some third-party module's own class called Protocol,
    // that this analyzer has never read. `typing.Protocol` and `vendor_base.Protocol` share
    // a leaf and nothing else. Every routing decision here has to be made on the SHAPE of
    // the base, and the shape is the whole question: `Protocol` proves `Protocol`,
    // `abc.ABC` proves itself once `abc` is bound, and `vendor_base.Protocol` proves
    // nothing until this file has bound `vendor_base`.
    //
    // PY-29: the shape is read by `baseDottedSpelling`, so a SUBSCRIPT records its head —
    // `typing.Protocol[RuntimeT]` is the qualified spelling, not a bare `Protocol`.
    const written: PyBaseRef = { leaf, dotted: this.baseDottedSpelling(base) }
    const marker = this.pythonMarkerKindForBase(written, atLine, ib)
    if (marker) {
      // `stdlib-interface-marker` is the reason code the fixture set assigns to this tier:
      // the proof is a stdlib import in this file, and the code names THAT fact rather than
      // repeating the confidence. `interfaceKind` still carries which module proved it —
      // `abc`, `typing`, `collections.abc` — because three different proofs with three
      // different measured bases are not one fact.
      return { kind: marker, reasonCode: "stdlib-interface-marker" }
    }
    // TIER 1 — the base is a class THIS FILE declares and ITS header declares an interface.
    // `class Service(Repository)` with `class Repository(ABC)` is an interface
    // implementation, and it is the tier where a header-only rule pays off: the same
    // fixture (`python/interface-declaration-needs-abc-meta`) pins `SubNoopAbstract` and
    // `SubPlain` as forbids, so a class whose only abstractness is an `@abstractmethod`
    // marker is NOT a tier-1 interface and its subclasses stay ordinary inheritance.
    const inFile = ib.classDecls.find((c) => c.name === leaf && c.line < atLine)
    if (inFile && this.pythonDeclaresInterface(leaf, ib)) {
      return { kind: "in-file", reasonCode: "in-file-interface-base" }
    }
    return null
  }

  /** The dotted text of a name expression: `abc.ABC` -> "abc.ABC", `X` -> null. */
  private dottedTail(n: Node | null | undefined): string | null {
    if (!n) return null
    if (n.type === "identifier") return null
    if (n.type === "attribute") {
      const obj = n.childForFieldName("object")
      const attr = n.childForFieldName("attribute")
      if (!obj || !attr) return null
      const head = obj.type === "identifier" ? obj.text : this.dottedTail(obj)
      return head ? `${head}.${attr.text}` : attr.text
    }
    if (n.type === "decorator") {
      const first = n.namedChild(0)
      return first ? this.dottedTail(first) : null
    }
    return null
  }

  /**
   * `SomeABC.register(SomeClass)` — Python's conformance declaration with NO inheritance.
   *
   * This is the one form where the language states conformance outright, and it is why the
   * `implements` verdict is GAP rather than RULED. But the SPELLING `.register(` is a
   * homonym: measured over 5,984 corpus files there are 493 `X.register(Y)` calls and only
   * ONE whose receiver is provably an abstract base class. The rest are `site.register` (241),
   * `selector.register` (21), `SyncManager.register` (17), `self.register` (17) and Flask's
   * `blueprint.register` — emitting from the bare spelling would have fabricated ~492 wrong
   * edges and poisoned bb_graph on any project that uses a plugin registry. So the receiver
   * must be proven, and the surviving site is real:
   *
   *     cpython-stdlib/sqlite3/dbapi2.py:54   collections.abc.Sequence.register(Row)
   *
   * Confidence is 0.9, not 1.0: the receiver is proven but the ARGUMENT is read as a leaf
   * name, and `Row` is a class this analyzer may not have read the declaration of.
   */
  private extractVirtualRegistrations(rootNode: Node, ctx: PythonContext): void {
    const ib = ctx.interfaceBindings
    if (!ib) return
    const walk = (n: Node): void => {
      if (n.type === "call") {
        const fn = n.childForFieldName("function")
        if (fn?.type === "attribute") {
          const attr = fn.childForFieldName("attribute")
          if (attr?.text === "register") {
            const recv = fn.childForFieldName("object")
            let kind: string | null = null
            const recvDotted = this.dottedTail(recv)
            const recvLeaf = this.baseClassLeaf(recv)
            if (recvDotted && ib.importRoots.has(recvDotted.split(".")[0])) {
              const root = recvDotted.split(".")[0]
              const module = ib.moduleAliases.get(root) ?? root
              const qualified = `${module}${recvDotted.slice(root.length)}`
              if (qualified === "abc.Sequence" || qualified === "abc.Iterable" ||
                  qualified === "abc.Container" || qualified === "abc.Hashable" ||
                  qualified === "abc.Sized" || qualified === "abc.Mapping" ||
                  qualified === "abc.Set") kind = "abc"
              else if (qualified === "collections.abc.Sequence" || qualified === "collections.abc.Iterable" ||
                       qualified === "collections.abc.Mapping" || qualified === "collections.abc.Set" ||
                       qualified === "collections.abc.Hashable") kind = "collections.abc"
            } else if (recvLeaf) {
              if (ib.collectionsAbcNames.has(recvLeaf)) kind = "collections.abc"
              else if (ib.localAbstractClasses.has(recvLeaf)) kind = "declared-abstract-class"
            }
            if (kind) {
              const args = n.childForFieldName("arguments")
              const first = args?.namedChild(0)
              const target = first ? this.baseClassLeaf(first) : null
              if (target && target !== "unknown") {
                const owner = ctx.currentClass ?? ctx.moduleName
                this.pushRel(ctx, target, recvLeaf ?? recvDotted ?? "", ASTEngine.RelationshipType.Implements, 0.9, {
                  pythonSpecific: true,
                  interfaceKind: kind,
                  reasonCode: "virtual-registration",
                  note: "declared conformance via ABC.register, with no inheritance in the base list",
                }, this.nodeLine(n))
                void owner
              }
            }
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

  private extractClass(node: Node, ctx: PythonContext) {
    const nameNode = this.findChildByType(node, "identifier")
    if (!nameNode?.text) return
    const className = nameNode.text

    const docstring = this.extractDocstring(node)
    const baseClasses: string[] = []
    // THE SAME BASES, AS WRITTEN — the identity, with the qualifier kept. `baseClasses` (and the
    // `superTypes` column copied from it) is the LEAF form every existing walk reads; this list is
    // the form a consumer keys by when it must not confuse two classes that share a leaf name.
    const baseClassesWritten: string[] = []
    let isEnum = false

    const argsNode = this.findChildByType(node, "argument_list")
    if (argsNode) {
      for (let i = 0; i < argsNode.namedChildCount; i++) {
        const arg = argsNode.namedChild(i)
        if (!arg) continue
        // PYD6 (two-corpus gate finding, requests/_types.py:157): TypedDict
        // declarations carry KEYWORD arguments in the base list —
        // `class X(TypedDict, total=False)` parses the kwarg as a
        // keyword_argument child (`total` name + `False` value), and the
        // blanket descent named `total` as a fabricated base class
        // (extends X -> total). Keywords are NOT base classes; skip them
        // (also skips splat/unpacking forms, which are never class bases).
        if (arg.type === "keyword_argument") continue
        // Base class leaf: `Generic[T]` → `Generic`, dotted `a.b` → `b`.
        const baseLeaf = this.baseClassLeaf(arg)
        if (!baseLeaf) continue
        baseClasses.push(baseLeaf)
        const baseWritten = this.baseClassWritten(arg)
        if (baseWritten) baseClassesWritten.push(baseWritten)
        // REVIEW 2026-12-26 (PY-R-021 / PASS-A PY-A-015): the ENUM bases python's own
        // `enum` module declares — `IntEnum`, `StrEnum`, `Flag`, `IntFlag` (and the
        // legacy `Enum` subclasses aliases `Bytes[]`? no) — are enums too. The lane
        // recognised only the exact leaf `Enum`, so `class Code(IntEnum)` published a
        // plain `class` whose members were `property` symbols instead of an `enum` with
        // `enum_member` children. The set is the module's own base classes, not a
        // spelling guess: every one of these is `enum`'s documented `Enum` subclass.
        if (
          baseLeaf === "Enum" ||
          baseLeaf === "IntEnum" ||
          baseLeaf === "StrEnum" ||
          baseLeaf === "Flag" ||
          baseLeaf === "IntFlag" ||
          baseLeaf === "ReprEnum"
        ) {
          isEnum = true
        }
        // Name-collision suppression (#299): `class _X(_X):` (the real
        // IpythonMagic.py PGO shadowing idiom) rebinds the name — the inner
        // class is NOT the outer one, so a same-name extends edge is a
        // fabricated self-loop. Skip it (the leaf text is still recorded in
        // baseClasses metadata for payload honesty).
        // A BARE same-name base is the self-rebind/PGO-shadow case and is suppressed.
        // A QUALIFIED same-name base is a different declaration: `class ArgumentParser(argparse.ArgumentParser)`
        // inherits the external ArgumentParser and must not become a self-loop merely because both
        // spellings share a leaf. Qualified identity is retained as `metadata.qualified`.
        const baseQualifierForCollision = ((): string | undefined => {
          if (arg.type === "attribute") return arg.text
          if (arg.type === "subscript") {
            const head = arg.namedChild(0)
            if (head && head.type === "attribute") return head.text
          }
          return undefined
        })()
        if (baseLeaf !== className || baseQualifierForCollision) {
          // `implements`, not `extends`, when this file proves the base is an interface.
          // RELABEL, not addition: one base, one edge, most specific true label. Publishing
          // both would put two rows for one syntactic fact into `brain_relationship` for
          // every one of these, and the six-questions instrument's pairwise co-occurrence
          // measure would immediately report an `extends|implements` cell that means
          // "this analyzer has not decided". The C# lane made the same call on the same
          // construct (real-csharp-analyzer.ts:1371-1380).
          //
          // Confidence is 1.0 and not a heuristic, and the reason is a measurement rather
          // than a convention: the proof is an IMPORT IN THIS FILE, so the source itself
          // asserts both that the name is the stdlib's and that the class conforms to it.
          // There is no case where the import exists and the claim is false.
          const ifaceKind = ctx.interfaceBindings
            ? this.interfaceBaseKind(arg, ctx.interfaceBindings, node.startPosition.row + 1)
            : null
          // INCOMING_PY — the base's SPELLING, when the source wrote one: `class
          // SiblingCase(unittest.TestCase)` names the leaf `TestCase` and proves `unittest`
          // is the module that carries the lookup, so a consumer can follow the import edge
          // to the real base instead of guessing among every same-named leaf in the project.
          // A base spelled as a bare identifier records NOTHING, because `Bare` written alone
          // has no receiver and `qualified: "Bare"` would be a spelling the source never
          // wrote — pinned as a negative row by `python/qualified-endpoint-spellings`.
          // Subscripts mirror `qualifiedBases` below (`pa.Table[T]` qualifies as `pa.Table`):
          // one rule, two readers, so the exclusion that keeps a qualified base from binding
          // to a local namesake and the metadata a consumer reads can never disagree.
          const baseQualifier = ((): string | undefined => {
            if (arg.type === "attribute") return arg.text
            if (arg.type === "subscript") {
              const head = arg.namedChild(0)
              if (head && head.type === "attribute") return head.text
            }
            return undefined
          })()
          // PY-D15 (round 8) — A BASE THAT IS A VARIABLE, not a class.
          //
          // `class Row(dump_cls)` is real python and real in the corpus: the base is decided at
          // RUNTIME by whichever branch ran (`dump_cls = _py_row.BaseRow` or `_cy_row.BaseRow`)
          // and the class it names does not exist until then. The edge is worth publishing — the
          // source does name a base — but a consumer must be able to tell it from
          // `class SiblingCase(unittest.TestCase)`, which is the same shape and an entirely
          // different claim.
          //
          // MEASURED over the whole-population verdict before this line: 15 UNEXPLAINED
          // `extends` targets, 14 of them a name bound in the ENCLOSING FUNCTION (a test method's
          // local, a parameter) and 1 a file CPython itself cannot parse. Confidence stays 1.0
          // because the SOURCE fact is exact — the class body's base list is literally these names
          // — which is the same reasoning that lets `implements` carry a reason code at 1.0 three
          // lines below. What the code adds is that the TARGET is a value whose type nothing here
          // knows, so a resolution step must not read the leaf as a class name.
          const baseBindingReason = this.dynamicTypeBindingReason(arg, baseLeaf, ctx.functionLocals)
          this.pushRel(ctx, className, baseLeaf, ifaceKind
            ? ASTEngine.RelationshipType.Implements
            : ASTEngine.RelationshipType.Extends, 1.0, {
            pythonSpecific: true,
            ...(baseQualifier ? { qualified: baseQualifier } : {}),
            ...(ifaceKind ? { interfaceKind: ifaceKind.kind, reasonCode: ifaceKind.reasonCode } : {}),
            ...(!ifaceKind && baseBindingReason ? { reasonCode: baseBindingReason } : {}),
          }, this.nodeLine(arg))
        }
      }
    }

    const decorators = this.extractDecorators(node, ctx, className)

    const kind = isEnum ? ASTEngine.SymbolKind.Enum : ASTEngine.SymbolKind.Class
    // A CLASS NESTED IN A CLASS BODY IS A MEMBER OF IT. `Outer.Inner` is reachable from
    // `Outer` in Python without any lookup machinery, so the nesting is a real containment
    // and not a lexical coincidence.
    //
    // This was the first genuine ANALYZER defect the independent oracle found, and it is
    // worth recording how: the differential reported 66 `contains` edges that the tree
    // supports and the analyzer did not emit, across 24 corpus files — `_Multipart._Part`
    // in `urllib/parse.py`, `CryptFacade._CryptData`, and a dozen class-in-class test
    // fixtures. Every earlier disagreement in this review turned out to be the oracle's,
    // which is exactly why an instrument that cannot lie is worth the trouble of building:
    // this one was the analyzer's, and no fixture, mutant or completeness gate had noticed,
    // because `contains` is derived from `ownerName` and a nested class simply had none.
    //
    // The guard is `currentFunction === undefined` and it is load-bearing. `currentClass`
    // alone would also be true for a class declared inside a METHOD — `Outer.om` defines
    // `Deep` — and that `Deep` is a LOCAL of `om`, not a member of `Outer`: it is not
    // reachable as `Outer.Deep` and claiming it is would put a name on the outer class's
    // surface that the source does not give it. Entering a class clears `currentFunction`
    // and entering a function sets it, so "in a class body" and "in a method" are
    // distinguishable here without a second piece of state.
    const enclosingClass = ctx.currentClass && !ctx.currentFunction ? ctx.currentClass : undefined
    ctx.symbols.push({
      name: className,
      kind,
      range: this.nodeToRange(node),
      ...(enclosingClass
        ? { ownerName: enclosingClass, ownerKind: ASTEngine.SymbolKind.Class }
        : {}),
      visibility: "public",
      decorators,
      docstring,
      comments: docstring ? [docstring] : [],
      metadata: {
        pythonSpecific: true,
        baseClasses,
        // THE BASES AS WRITTEN — the identity behind the leaf. Published ALONGSIDE `baseClasses`
        // and `superTypes` (which stay in the leaf form, because the walks that read them resolve
        // by name), so a consumer that must not fold a qualified name onto a local class of the
        // same leaf has the written form to key by. The `ownerMemberAbsent` claim's closure and
        // the gate's owner map are the two consumers this exists for.
        basesAsWritten: baseClassesWritten,
        // PY-35 — THE WALKABLE HERITAGE COLUMN, and it is published from the FULL base list.
        //
        // `metadata.superTypes` is the one field the store copies into
        // `brain_symbol.super_types`, and that column is what the resolution machinery walks
        // (`member-owner-resolution.ts` builds its ancestor frontier from it,
        // `override-retarget.ts` reads it, and the pool worker carries it across the
        // analyzer boundary — the PHPD41 fix, whose allowlist now admits this key). This lane
        // published `baseClasses` and NOT this, so every python class had a NULL heritage
        // column: the ancestor walk had no parents for the whole language, and a member read
        // through a base could not be resolved at all.
        //
        // It carries EVERY base, including the ones whose edge is `implements`. That is the
        // point, and it is the half of PY-34's ruling that keeps `implements` from costing a
        // fact: a proven interface base still publishes ONE relationship (`implements`, the
        // most specific true label — pinned by `python/implements-interface-bases` and
        // `python/interface-qualified-subscript-head`, whose additive `extends` rows this
        // change removes), while the MRO parent stays reachable for every consumer that
        // walks the hierarchy, because the column that exists to be WALKED is not the edge
        // label. A consumer asking "what does this class inherit from" reads the same list
        // the override resolution does, and gets `Mapping` whether the edge is spelled
        // `extends` or `implements`.
        superTypes: baseClasses,
        isEnum,
        ...(enclosingClass ? { isNestedClass: true } : {}),
      },
    })
    ctx.functionSymbolIndex[`::${className}`] = ctx.symbols.length - 1
    ctx.declaredTypes.add(className)
    // Bases are recorded against THIS DECLARATION, not against the class name. Two classes
    // may share a name in one file and have nothing to do with each other, so a name-keyed
    // base table hands a base-less class the bases of an unrelated namesake.
    ctx.basesByClassKey.set(`${className}@${node.startPosition.row + 1}`, baseClasses.slice())
    // ...and separately, which of those bases were written QUALIFIED in the source. A base
    // spelled `unittest.TestCase` NAMES A CLASS THIS FILE HAS NOT READ, whatever a local class
    // happens to be called, and recording that distinction is what stops a leaf collision from
    // becoming an inheritance claim.
    const qualifiedBases: string[] = []
    {
      const argsNode = this.findChildByType(node, "argument_list")
      if (argsNode) {
        for (let i = 0; i < argsNode.namedChildCount; i++) {
          const arg = argsNode.namedChild(i)
          if (!arg || arg.type === "keyword_argument") continue
          if (arg.type === "attribute") {
            const leaf = this.baseClassLeaf(arg)
            if (leaf) qualifiedBases.push(leaf)
          } else if (arg.type === "subscript") {
            const first = arg.namedChild(0)
            if (first && first.type === "attribute") {
              const leaf = this.baseClassLeaf(first)
              if (leaf) qualifiedBases.push(leaf)
            }
          }
        }
      }
    }
    ctx.qualifiedBasesByClassKey.set(`${className}@${node.startPosition.row + 1}`, qualifiedBases)

    // Enum members: assignments with constant values inside the class body.
    if (isEnum) {
      const bodyNode = this.findChildByType(node, "block")
      if (bodyNode) {
        for (let i = 0; i < bodyNode.namedChildCount; i++) {
          const stmt = bodyNode.namedChild(i)
          if (!stmt || stmt.type !== "expression_statement") continue
          const assign = stmt.namedChild(0)
          if (!assign || assign.type !== "assignment") continue
          const left = assign.namedChild(0)
          const right = assign.namedChild(assign.namedChildCount - 1)
          if (!left || left.type !== "identifier") continue
          const unwrapLiteral = (n: Node | null | undefined): Node | null | undefined => {
            let v = n
            while (v && v.type === "parenthesized_expression") {
              v = v.namedChild(0)
            }
            return v
          }
          const literalRight = unwrapLiteral(right)
          // PY-27. `-1` parses as a `unary_operator` wrapping an `integer`, not as an `integer`,
          // so the earlier literal-only filter lost CPython's own `class SafeUUID(Enum)` member
          // `unsafe = -1` (1 site in 253 enum members over 132 enum classes). The signed-numeric
          // patch that fixed it was a special case inside the same allowlist the block below now
          // replaces wholesale: CPython creates a member for ANY value expression, so `~1`,
          // `not True`, `1 + 2`, `r | w` and `"x".upper()` are members too. The signed/container
          // spellings therefore needed no clause of their own, and the two variables that carried
          // them (`signedNumeric`, `literalContainer`) were deleted rather than left as dead
          // predicates that read as if they still decided something.
          // The NAME rule CPython's Enum actually applies, and it is the reason the
          // container spelling could not simply be accepted wholesale: a `NAME = value` in
          // an enum body is a member unless ENUM reserves the name. `__dunder__` and
          // `_sunder_` attributes are machinery (`_ignore_`, `_order_`, `__members__`), not
          // members, and `_EnumDict` refuses them for exactly that reason. Before PY-30 the
          // value filter hid this for the container shapes; widening the filter without
          // this line would publish `_order_ = "a b c"` — a string, already accepted today —
          // as an enum member of a class that has three real ones.
          const reservedByEnum =
            (left.text.startsWith("__") && left.text.endsWith("__")) ||
            (left.text.startsWith("_") && left.text.endsWith("_") && left.text.length > 1)
          // CPYTHON REFUTES THE OLD VALUE ALLOWLIST, and this is the last review of the lane, so
          // the allowlist is replaced by the rule the interpreter actually implements.
          //
          // MEASURED against CPython 3.12 before writing a line — every one of these becomes a
          // member:
          //
          //     class E(Enum): A = 1; C = ~1; D = "x".upper(); F = len([1,2]); G = 1 + 2
          //     list(E.__members__) -> ['A', 'C', 'D', 'F', 'G']
          //     class F2(Flag): r = 1; w = 2; rw = r | w   -> ['r', 'w', 'rw']
          //
          // The old filter accepted only a closed list of LITERAL node types (plus a signed
          // numeric and the container spellings), so a computed value — a `Flag` combination
          // (`rw = r | w`, the single commonest non-literal enum value in python), a bitwise or
          // unary expression, an attribute reference, a call chain — published NO member and no
          // `contains` edge, for a value the language turns into a member. The lane's own fixture
          // pinned the wrong side of this (`reserved-endpoint-qualification`'s `inverted` /
          // `negated` forbids) and the oracle derived the members the analyzer refused; CPython is
          // the referee and it says they are members.
          //
          // WHAT IS STILL NOT A MEMBER, also measured on the same interpreter — descriptors are
          // routed to the class's METHOD surface instead (`class P(Enum): v = 1; p = property(...);
          // q = cached_property(...); s = staticmethod(...); c = classmethod(...)` reads
          // `['v']`), and a `lambda` value is a function, so it is a method rather than a member:
          //
          //     class Fn(Enum): x = lambda: 1; y = 3   -> ['y']
          //
          // An assignment with no VALUE (`x: int`) never reaches this branch (the grammar makes it
          // an `expression_statement` holding a `type`, not an `assignment`).
          const descriptorValue = ((): boolean => {
            if (!literalRight) return false
            if (literalRight.type === "lambda") return true
            if (literalRight.type !== "call") return false
            const callee = literalRight.childForFieldName("function") ?? literalRight.namedChild(0)
            const calleeName = callee?.type === "identifier"
              ? callee.text
              : callee?.type === "attribute"
                ? (callee.childForFieldName("attribute") ?? callee.namedChild(callee.namedChildCount - 1))?.text
                : undefined
            return calleeName === "property" || calleeName === "staticmethod" ||
              calleeName === "classmethod" || calleeName === "cached_property" ||
              calleeName === "abstractmethod" || calleeName === "nonmember"
          })()
          if (!reservedByEnum && literalRight && !descriptorValue) {
            ctx.symbols.push({
              name: left.text,
              kind: ASTEngine.SymbolKind.EnumMember,
              range: this.nodeToRange(left),
              ownerName: className,
              ownerKind: ASTEngine.SymbolKind.Enum,
              visibility: "public",
              metadata: { pythonSpecific: true, isEnumMember: true },
            })
          }
        }
      }
    }
  }

  /**
   * #748: the defs a container scope has already rebound away by the time the
   * module finishes executing — every same-name SYMBOL-LEVEL def except the
   * LAST one in its container.
   *
   * Container identity is the scope NODE, not the class NAME: two classes that
   * happen to share a name (redeclared, or in different branches) are different
   * containers, so their members never collide — the W2/J3 identity ruling,
   * applied to python's scope tree. "Symbol-level" is the analyzer's own scope
   * model, mirrored exactly: a `class_definition` opens a container AND clears
   * the function scope (so a method of a class nested in a function is a
   * symbol, exactly as the walk registers it), while a def inside a def is not
   * a symbol at all (PYD5) and therefore cannot be a phantom either.
   *
   * MEASURED before the change (range-keyed, 2026-09-24): 25 duplicate-name
   * scopes across both pinned corpora (cython 475 + requests 37 files) — 21
   * declaration chains and 3 BRANCH ALTERNATIVES (both kept), leaving exactly
   * ONE genuine rebinding in the whole corpus: tests/run/class_scope.py
   * MethodRedef.a, whose own docstring asserts this rule (`MethodRedef().a(5)`
   * is 7 — the SECOND body wins). requests has none. The corpus delta is
   * therefore ZERO edges on both sides, which is why the differential can never
   * score this rule and a fixture has to hold it.
   */
  private collectPhantomDefs(rootNode: Node): Set<string> {
    const phantoms = new Set<string>()
    // Container key -> name -> def keys, in document order. Both maps are keyed
    // by BYTE RANGE, never by node object or class name: web-tree-sitter hands
    // out a fresh wrapper per access (so `Set<Node>` membership silently never
    // holds — the same reason the parent gates above compare startIndex), and
    // container identity must be the scope NODE so two same-named classes stay
    // distinct containers.
    const byContainer = new Map<string, Map<string, { key: string; node: Node }[]>>()
    const containerKey = (n: Node): string => `${n.type}:${n.startIndex}:${n.endIndex}`
    const frames: { n: Node; container: string; inFn: boolean }[] = [
      { n: rootNode, container: containerKey(rootNode), inFn: false },
    ]
    while (frames.length > 0) {
      const { n, container, inFn } = frames.pop()!
      let nextContainer = container
      let nextInFn = inFn
      if (n.type === "class_definition" || n.type === "module") {
        nextContainer = containerKey(n)
        nextInFn = false
        if (n.type === "class_definition" && !inFn && container === containerKey(rootNode)) {
          const name = this.findChildByType(n, "identifier")?.text
          if (name) {
            const m = byContainer.get(container) ?? new Map<string, { key: string; node: Node }[]>()
            m.set(name, [...(m.get(name) ?? []), { key: this.phantomKey(n), node: n }])
            byContainer.set(container, m)
          }
        }
      } else if (n.type === "function_definition") {
        if (!inFn) {
          const name = this.findChildByType(n, "identifier")?.text
          if (name) {
            const m = byContainer.get(container) ?? new Map<string, { key: string; node: Node }[]>()
            m.set(name, [...(m.get(name) ?? []), { key: this.phantomKey(n), node: n }])
            byContainer.set(container, m)
          }
        }
        nextInFn = true
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) frames.push({ n: c, container: nextContainer, inFn: nextInFn })
      }
    }
    // ALTERNATIVES ARE NOT SHADOWS. Two same-name defs in different branches
    // (`if cond: def f ... else: def f ...`, `try: ... else: def f ...`) are
    // both live — exactly one of them runs, and which one is a runtime fact the
    // source does not settle — so neither may be dropped. MEASURED: 3 of the 4
    // duplicate-name sites the first (block-blind) version of this rule removed
    // from cython are this shape and NOT rebindings at all (Dependencies.py
    // record_results under `if os.environ.get('XML_RESULTS')`, runtests.py
    // skip_test under `try/except/else`, Pythran.py
    // pythran_is_numpy_func_supported under `if pythran is None`), and dropping
    // them cost 2 real edges. A rebinding is the same statement BLOCK binding a
    // name twice; a branch body is a different block by construction.
    const blockKey = (n: Node): string => {
      for (let p: Node | null = n.parent; p; p = p.parent) {
        if (p.type === "block") return `${p.type}:${p.startIndex}:${p.endIndex}`
      }
      return "" // module-level: the container itself is the block
    }
    for (const m of byContainer.values()) {
      for (const [name, defs] of m) {
        // A DECLARATION CHAIN is not a rebinding: type-checker overload stubs
        // (`@overload`) and property accessors (`@property` / `@x.setter` /
        // `@x.getter` / `@x.deleter`) coexist by design, and the family ruling
        // keeps them (the ts/dupkey rationale: "class-body overloads and
        // get/set pairs untouched"). MEASURED on python's pinned corpora: 21 of
        // the 25 duplicate-name scopes are chains (5 @overload groups in
        // cython's Shadow.py, 9 in requests, 7 accessor chains) — a blanket
        // last-wins would delete real symbols and real setter bodies from both.
        if (this.isDeclarationChain(defs, name)) continue
        for (let i = 0; i < defs.length - 1; i++) {
          const later = defs.slice(i + 1).some((d) => blockKey(d.node) === blockKey(defs[i].node))
          if (later) phantoms.add(defs[i].key)
        }
      }
    }
    return phantoms
  }

  /**
   * #748: does this group of same-name defs in one container form a declaration
   * CHAIN — defs the runtime is meant to keep together — rather than a
   * rebinding that shadows all but the last?
   *
   * Two markers, both read from the def's own decorators:
   *   * a CHAIN LEAF — `overload` (including `typing.overload`), `property`,
   *     `setter`, `getter`, `deleter`. The accessor leaves are enough without
   *     the receiver because the only thing `@x.setter` can decorate is a
   *     same-name def in the same container.
   *   * a SELF-QUALIFIED decorator — `@<name>.<attr>` (`prop.setter`,
   *     `f.register`). The general form of the same fact: the new function is
   *     DERIVED FROM the earlier binding of that name, so the earlier one is
   *     not shadowed at all.
   */
  private isDeclarationChain(defs: { key: string; node: Node }[], name: string): boolean {
    for (const d of defs) {
      const parent = d.node.parent
      if (!parent || parent.type !== "decorated_definition") continue
      for (let i = 0; i < parent.namedChildCount; i++) {
        const c = parent.namedChild(i)
        if (!c || c.type !== "decorator") continue
        const leaf = this.decoratorLeafName(c)
        if (leaf === "overload" || leaf === "property" || leaf === "setter" || leaf === "getter" || leaf === "deleter") return true
        if (stripLeadingAt(c.text).trim().startsWith(`${name}.`)) return true
      }
    }
    return false
  }

  /**
   * The phantom set's identity: a def's byte range. web-tree-sitter wrappers
   * are per-access, so `Set<Node>` membership never holds across two reads of
   * the same node — the range is the only stable handle (php/ruby/erl lines
   * carry the same constraint, and the analyzer's parent gates compare ranges
   * for the same reason).
   */
  private phantomKey(n: Node): string {
    return `${n.startIndex}:${n.endIndex}`
  }

  /**
   * Is `n` a shadowed definition whose body must not be walked? #748.
   *
   * PERF. This runs on EVERY node, in each of the three walks that scan a python file, and
   * `phantomKey` builds a `${startIndex}:${endIndex}` string from two WASM property accesses
   * before hashing it into a Set — so on a file with no phantoms at all it was paying string
   * allocation and a hash lookup per node, per walk, to answer a question whose answer is
   * always `false`.
   *
   * Measured over 600 python files, **96.7% have no phantom definitions at all**: a phantom
   * needs a same-named redefinition in one file, and that is rare. `Set.has` on an empty Set is
   * `false` for every key, so guarding on `phantoms.size` is exactly equivalent — not an
   * approximation, and not a behavioural change on any file. The 3.3% that do have phantoms
   * take the original path unchanged.
   */
  private isPhantom(n: Node, phantoms: Set<string>): boolean {
    return phantoms.size > 0 && phantoms.has(this.phantomKey(n))
  }

  private extractFunction(node: Node, ctx: PythonContext) {
    const nameNode = this.findChildByType(node, "identifier")
    if (!nameNode?.text) return
    const funcName = nameNode.text

    const docstring = this.extractDocstring(node)
    const parameters = this.extractParameters(node)
    const returnType = this.extractReturnType(node)
    const decorators = this.extractDecorators(node, ctx, funcName)
    const isAsync = this.isAsyncFunction(node)

    let hasTypeHints = returnType !== undefined
    if (!hasTypeHints) {
      for (const p of parameters) {
        if (p.type !== undefined) { hasTypeHints = true; break }
      }
    }

    ctx.symbols.push({
      name: funcName,
      kind: ASTEngine.SymbolKind.Function,
      range: this.nodeToRange(node),
      visibility: this.pythonVisibility(funcName),
      isAsync,
      docstring,
      comments: docstring ? [docstring] : [],
      parameters,
      returnType,
      decorators,
      complexity: this.methodComplexity(node),
      metadata: {
        pythonSpecific: true,
        hasDocstring: !!docstring,
        hasTypeHints,
        isAsync,
      },
    })
    ctx.functionSymbolIndex[`${ctx.currentClass || ""}::${funcName}`] = ctx.symbols.length - 1
  }

  private extractMethod(node: Node, className: string, ctx: PythonContext) {
    const nameNode = this.findChildByType(node, "identifier")
    if (!nameNode?.text) return
    const methodName = nameNode.text

    const docstring = this.extractDocstring(node)
    const parameters = this.extractParameters(node)
    const returnType = this.extractReturnType(node)
    const decorators = this.extractDecorators(node, ctx, methodName)
    const isAsync = this.isAsyncFunction(node)

    if (methodName.startsWith("__") && methodName.endsWith("__")) {
      ctx.patterns["Dunder (Magic) Methods"] = true
      if (methodName === "__enter__" || methodName === "__exit__") ctx.patterns["Context Manager"] = true
      if (methodName === "__iter__" || methodName === "__next__") ctx.patterns["Iterator Pattern"] = true
    }

    let hasTypeHints = returnType !== undefined
    if (!hasTypeHints) {
      for (const p of parameters) {
        if (p.type !== undefined) { hasTypeHints = true; break }
      }
    }

    let isStatic = false
    let isClassMethod = false
    let isAbstract = false
    for (const d of decorators) {
      if (d === "staticmethod") isStatic = true
      if (d === "classmethod") isClassMethod = true
      if (d === "abstractmethod") isAbstract = true
    }

    ctx.symbols.push({
      name: methodName,
      kind: ASTEngine.SymbolKind.Method,
      range: this.nodeToRange(node),
      ownerName: className,
      ownerKind: ASTEngine.SymbolKind.Class,
      // Which `class className` DECLARATION owns this method. `ownerName` alone cannot say:
      // two classes may share a name in one file, and an override lookup keyed on the name
      // gives a class the bases of an unrelated namesake — see `basesByClassKey`.
      ownerClassKey: ctx.currentClassKey,
      visibility: this.pythonVisibility(methodName),
      isAsync,
      isStatic,
      isAbstract,
      docstring,
      comments: docstring ? [docstring] : [],
      parameters,
      returnType,
      decorators,
      complexity: this.methodComplexity(node),
      metadata: {
        pythonSpecific: true,
        hasTypeHints,
        isClassMethod,
        isAbstract,
        isAsync,
      },
    })
    ctx.functionSymbolIndex[`${className}::${methodName}`] = ctx.symbols.length - 1
  }

  /**
   * Record a framework from an import's ROOT module. A relative import (`from . import x`)
   * names no package, so it is skipped rather than matched against the root `.`.
   *
   * The accumulator is a Record, so it dedupes by construction — the multiplicity defect
   * the ruby lane had cannot arise here, which is why python's fix is a LIVE surface and
   * not a dedupe.
   */
  private noteFramework(ctx: PythonContext, moduleName: string): void {
    if (!moduleName || moduleName.startsWith(".")) return
    const marker = PY_FRAMEWORK_MARKERS[moduleName.split(".")[0]]
    if (marker) ctx.frameworks[marker.framework] = true
  }

  private extractImport(node: Node, ctx: PythonContext) {
    // THE IMPORT AUTHOR IS THE SCOPE THAT WRITES IT. A module-level import is the module's
    // dependency (`ctx.moduleName`), but an import written inside `def f()` binds a LOCAL name
    // (`ctx.functionLocals` holds it, and the module-scope claim channels already refuse it) —
    // publishing it with the module as source would say the FILE imports a module it only
    // imports at call time. The family's import edges are file-level for top-level imports;
    // this lane's `calls`/`references` attribute work to the enclosing function, and a
    // function-local import is work too. Nested defs keep the outermost function's source, the
    // same rule the main walk applies to calls (`ctx.currentFunction` is not re-set for a
    // nested def). Paired with the oracle's `walkImports` (first enclosing def wins).
    const importSource = ctx.currentFunction || ctx.moduleName
    if (node.type === "import_statement") {
      // `import os, sys` / `import numpy as np` — namespace imports.
      for (let i = 0; i < node.namedChildCount; i++) {
        const name = node.namedChild(i)
        if (!name || !(name.type === "dotted_name" || name.type === "aliased_import")) continue
        let moduleName = name.text
        let alias: string | undefined
        if (name.type === "aliased_import") {
          const modNode = name.childForFieldName("name") || name.namedChild(0)
          const aliasNode = name.childForFieldName("alias") || name.namedChild(1)
          if (modNode) moduleName = modNode.text
          if (aliasNode) alias = aliasNode.text
        }
        ctx.imports.push({
          module: moduleName,
          alias,
          items: ["*"],
          isDefaultImport: false,
          isNamespaceImport: true,
          isNamespace: true,
          range: this.nodeToRange(node),
          metadata: { pythonSpecific: true, isAliased: name.type === "aliased_import" },
        })
        this.noteFramework(ctx, moduleName)
        this.pushRel(ctx, importSource, `${moduleName}:*`, ASTEngine.RelationshipType.Imports, 1.0, {
          pythonSpecific: true,
          // Same claim as the from-import site: a stdlib module is outside the project by the
          // language's own manifest, so the edge carries it instead of reading as a failure.
          ...(isPyStdlibModule(moduleName) ? { isStdlib: true, externalReason: "pythonStdlib" } : {}),
          // PY-D13 (round 7): the BOUND local name. `import typing as t` binds `t`, and `t`
          // is the only word in the file that spells this module in front of a member
          // (`t.Protocol`, `t.Callable`), while the edge's target is the `module:*` pair the
          // store keys on — so without this key the alias rides no relation at all and every
          // `t.X` endpoint reads as a name bound by nothing. Published only when the binding
          // DIFFERS from the imported name: `import typing` binds `typing`, and a key that
          // repeats the module is noise a consumer would have to filter. See `PY-D13` in the
          // lane spec for the half of this that is NOT fixed here (the worker projection
          // drops `alias`, so the STORE still cannot see it).
          ...(alias ? { importedAs: alias } : {}),
          // THE ROOT A NAMESPACE IMPORT BINDS — `import a.b` binds the LOCAL NAME `a` (python's
          // rule: the root of the dotted path is what enters the scope; `a.b` is not a name), and
          // the edge's target is the `module:*` pair, so the bound name rides NO edge today: the
          // target's item half is `*`, and the gate's import-evidence map SKIPS a `*` item. So a
          // claim about the name `a` was UNVERIFIABLE against a map that could not hold it — the
          // mirror of the alias case the gate now reads (`metadata.importedAs`, Lead 838b72ac3).
          //
          // Published as `metadata.importedBindings` — THE CONTRACT java, typescript and kotlin
          // ALREADY USE for exactly this fact ("the local names this import binds") — so the
          // gate's map holds it through its EXISTING generic path, with no gate change at all.
          // Published ONLY for the un-aliased shape: `import a.b as c` binds `c` (published above
          // as `importedAs`) and does NOT bind the root, so publishing the root there would
          // publish a name the file does not bind.
          ...(alias || moduleName.startsWith(".") || moduleName.length === 0
            ? {}
            : { importedBindings: [moduleName.split(".")[0]!] }),
        }, this.nodeLine(name))
      }
    } else if (node.type === "import_from_statement" || node.type === "future_import_statement") {
      // `from .models import User, Role, format_name as fmt`
      // module = relative_import or dotted_name (first named child before import)
      //
      // ROUND 18 — THE MODULE IS RECORDED BY NODE, because the ITEM loop below has to skip it and
      // skipping it by TEXT is what dropped a real binding. `from datetime import datetime` spells
      // the module and the item with the SAME string, so
      // `if (c.text !== moduleName)` threw away the item and kept the module: the row carried
      // `items: ["UTC"]` for `from datetime import UTC, datetime`, both the row and the EDGE lost the
      // binding `datetime`, and `datetime.date(...)` in that file named a name bound by nothing.
      // Measured: **158** such items in the python population, each with its file and line in
      // `.tmp-py/round18-surface-price.log` (`.tmp-py/price-import-surface-ast.py`); found by the
      // two-instrument cross-check in `.tmp-py/compare-rows-instruments.py`, where this is the cause
      // of the one file the projection and the `ast` model disagreed on by one.
      //
      // `id`, NOT OBJECT IDENTITY, for the reason this file's own PY-D18 collector records at its own
      // module-vs-item guard: web-tree-sitter hands back a FRESH wrapper on every access, so `c ===
      // moduleNode` is never true. The comparison has to be on the underlying node id.
      let moduleName = ""
      let seenImport = false
      let moduleNodeId: number | undefined
      if (node.type === "future_import_statement") {
        // A `__future__` IMPORT IS A NODE TYPE OF ITS OWN, and the module is NOT a named child. The
        // grammar hard-codes the module in the rule, so before this round `from __future__ import
        // annotations` fell through the walk's dispatch (`import_statement` /
        // `import_from_statement` only) and produced NO row and NO edge — the file's own import
        // surface silently lacked it. Measured over the population: **1,286** statements, **1,298**
        // items, each reaching nothing (`.tmp-py/round18-surface-price.log`); the sample that found it
        // is the cross-check's third disagreement, `cython/Demos/run_primes.py:1`.
        //
        // The module is stated HERE rather than derived, because there is nothing to derive it from:
        // the item loop over this node sees `absolute_import`, `print_function`, `annotations` — the
        // ITEMS — and would otherwise read the first item as the module (that is exactly what the
        // scan below would do). `__future__` is the one module python has under that name, and a
        // statement of this node type cannot name any other.
        //
        // NOTHING ELSE IS CHANGED FOR THIS SHAPE, and the omissions are decisions, not oversights: a
        // `__future__` import BINDS NO NAME (`from __future__ import annotations` does not make
        // `annotations` callable, it is a compiler directive), so `addImportBoundNames` must keep
        // ignoring it — adding it there would publish a symbol that no file can use — and
        // `ctx.importRoots` (the pre-scan and the PY-D18 collector) must keep ignoring it too, for the
        // same reason: `annotations` is not an imported root a `annotations.X()` call could resolve
        // against. What the file genuinely does declare is a DEPENDENCY on `__future__`, and that is
        // what the row and the edge carry.
        moduleName = "__future__"
      } else {
        for (let i = 0; i < node.namedChildCount; i++) {
          const c = node.namedChild(i)
          if (!c) continue
          if (c.type === "import" || c.text === "import") { seenImport = true; continue }
          if (c.type === "relative_import" || c.type === "dotted_name") {
            if (!seenImport && !moduleName) { moduleName = c.text; moduleNodeId = c.id }
          }
        }
      }

      const items: string[] = []
      // M59.A7 (#825): each item carries its OWN node, because the item's line
      // is where the name is written (`from typing import (` / newline /
      // `Optional,` — the statement starts on the `from` line, the item on its
      // own). The relationship is emitted per item, so the node must survive
      // the string collection.
      const itemNodes: Array<{ name: string; node: Node | null; bound?: string }> = []
      for (let i = 0; i < node.namedChildCount; i++) {
        const c = node.namedChild(i)
        if (!c) continue
        if (c.type === "dotted_name" || c.type === "identifier") {
          // ROUND 18: skip the MODULE by node id, not by its text. The text guard dropped every ITEM
          // that spells the module name; see the note on `moduleNodeId` above for the measurement.
          if (moduleNodeId === undefined || c.id !== moduleNodeId) {
            items.push(c.text); itemNodes.push({ name: c.text, node: c })
          }
        } else if (c.type === "aliased_import") {
          // PY-D13 (round 7) — `from x import Z as W` binds `W`, and this branch recorded only
          // the IMPORTED name `Z`: the alias node was read for nothing, so the name the file
          // actually calls and annotates with (`W`, and `t` in `import typing as t`) appeared
          // on no edge this lane published. The alias is a fact the parse already carries, so
          // it is captured here and published per item below — one import statement can alias
          // some items and not others, which is why the binding rides the ITEM and not the row.
          const itemNameNode = c.childForFieldName("name") || c.namedChild(0)
          const aliasNode = c.childForFieldName("alias") || c.namedChild(1)
          const bound = aliasNode?.text
          if (itemNameNode) {
            items.push(itemNameNode.text)
            itemNodes.push({ name: itemNameNode.text, node: itemNameNode, ...(bound ? { bound } : {}) })
          }
        } else if (c.type === "wildcard_import") {
          items.push("*"); itemNodes.push({ name: "*", node: c })
        }
      }

      // M60.R7 paydown (python lane, 2026-09-22): this published
      // `module: moduleName || "<unknown>"` — a placeholder literal standing in for
      // a module name, which is R7's class (a name-bearing field holding something
      // that is not a name: the pipeline can match, count and display a module
      // called `<unknown>` that no file declares). MEASURED UNREACHABLE before
      // changing it, because an unreachable fallback and a live one are different
      // findings and only the probe can tell them apart
      // (script/m14/tmp/py-module-unknown-probe.ts, 19 shapes): EVERY parse that
      // yields an `import_from_statement` hands this handler a named child for the
      // module — the module itself on well-formed input (`from a.b import c`), the
      // imported ITEM on damaged input (`from import c` -> `c`, the item taken as
      // the module) — and the shapes that would leave `moduleName` empty (`from`,
      // `from . import`, `from (`) produce NO import_from_statement node at all, so
      // the handler never runs. Same class as the php lane's two unreachable
      // markers, and the same treatment: the honest form is ABSENCE.
      //
      // The row is still published when there is no module (the imported NAMES are
      // real names in the source, and dropping the row would lose an observation
      // the file does make), but `module` is then omitted rather than invented, and
      // no relationship is emitted — an import edge's target is `module:item`, so
      // with no module it would name nothing.
      const importRow: ASTEngine.ImportInfo = {
        items,
        isDefaultImport: false,
        isNamespaceImport: false,
        isNamespace: true,
        range: this.nodeToRange(node),
      }
      // ROUND 17 — THE BOUND NAME, ON THE ROW THE SEAM READS (PY-D13's store half).
      // `itemNodes` has carried the per-item binding since round 7 — it is what the `imports` EDGE
      // publishes as `metadata.importedAs` — and the row the store consumes carried NONE of it: the
      // worker projection emits `{name, path, type, isExternal, line}` and the indexer writes
      // `brain_import.imported_as` from `imp.alias ?? imp.localName`, so the column stayed NULL for
      // this shape while the FALLBACK path filled it (M60). The list is PER ITEM and NAME-KEYED
      // rather than a single `alias` because one statement binds several names
      // (`from m import a as b, c as d`) and each item's row needs its OWN binding. `items` keeps the
      // IMPORTED names: those are what the `module:item` edge target spells and what the verdict
      // counts, so the binding must not move into them.
      const boundItems = itemNodes.filter((it) => it.bound)
      if (boundItems.length > 0) {
        importRow.itemBindings = boundItems.map((it) => ({ name: it.name, as: it.bound as string }))
      }
      if (moduleName.length > 0) importRow.module = moduleName
      ctx.imports.push(importRow)
      this.noteFramework(ctx, moduleName)
      if (moduleName.length > 0) {
        for (const item of itemNodes) {
        // THE BARE ITEM NAME, FOR A LOCAL MODULE ONLY. THREE lanes emit `<module>:<item>` — this one,
        // javascript and python — and a
        // colon makes the target path-like to the gate's `pathLikeTarget` AND is refused by
        // `_i13_pick`'s own predicate (`instr(target_external,':') = 0`, parallel-indexer.ts:4484)
        // — two independent refusals, measured: `imports` resolved 0 with 0 ambiguous in every lane.
        // The edge's target is the SYMBOL it refers to; the module is already in `metadata.module`.
        //
        // NOT JAVA, and the count was corrected here after being written wrong: `real-java-analyzer.ts`
        // emits `target: moduleName` with no colon at all (`:600`, `:658`), and `grails-core` measures
        // 0 colon edges across 1,942 java files — java's `imports` zero has a different cause and must
        // not be priced with this change.
        //
        // LOCAL ONLY, and the restriction is the difference between a fix and a defect: measured on
        // the recorded ceiling, 432 (ts) + 276 (js) + 5 (py) EXTERNAL items would resolve to a
        // project-local symbol that merely SHARES THE NAME — a false binding, not a fix. A relative
        // (`./`, `../`) or absolute specifier is local by the grammar of the source itself; anything
        // else keeps its current spelling untouched, which is what makes the external half provably
        // unmoved.
          const pyBareLocalItem = item.name !== "" && item.name !== "*" && (moduleName.startsWith(".") || moduleName.startsWith("/"))
          this.pushRel(ctx, importSource, pyBareLocalItem ? item.name : `${moduleName}:${item.name === "*" ? "*" : item.name}`, ASTEngine.RelationshipType.Imports, 1.0, {
            pythonSpecific: true,
            // CLAUSE 1'S SECOND ARM FOR THE ONE IMPORT CLASS A FILE CAN PROVE: a standard-library
            // module is not this project's, and saying so is a claim the project verifies rather
            // than an invented target. See `PY_STDLIB_MODULES`.
            ...(isPyStdlibModule(moduleName) ? { isStdlib: true, externalReason: "pythonStdlib" } : {}),
            // THE MODULE, NOW THAT IT IS NO LONGER GLUED INTO THE TARGET: for a local module the
            // target is the bare item, and without this the module half would be LOST, not moved.
            module: moduleName,
            // the item's BOUND name, when the source wrote one (`… as W`). Absent for a plain
            // item, because there the bound name IS the imported name the target already spells.
            ...(item.bound ? { importedAs: item.bound } : {}),
            // PY-D19 (round 10) — A WILDCARD IMPORT IS A DIFFERENT BINDING RULE, AND THE TARGET
            // SPELLING CANNOT SAY SO. `from M import *` and `import M` both publish `M:*` (the
            // target is the same import-graph endpoint), and the store's per-item projection
            // (`pool-worker`: `{name, path, type, isExternal, line}`) flattens BOTH to
            // `name: "*", type: "namespace"` — so the one fact that decides whether a bare name
            // in this file can come from M's namespace is dropped one layer below the analyzer.
            // The fact is stated HERE, on the edge the analyzer itself returned, where the
            // resolution verdict reads it: `from M import *` binds M's public namespace into
            // THIS module, `import M` binds only `M`.
            ...(item.name === "*" ? { starImport: true } : {}),
          }, this.nodeLine(item.node))
        }
      }
    }
  }

  /**
   * Is this node inside a BINDING SCOPE that is not the class body — a `lambda` or a
   * comprehension?
   *
   * Both open an implicit function, so a name bound inside one is a local of that function
   * and not a member of whatever class encloses it. The parent chain is the direct way to
   * ask, and it needs no state: a counter threaded through the walk would have to be
   * balanced on entry and exit for every such node, and one missed decrement would leave the
   * guard open for the rest of the file rather than for one node.
   *
   * The comprehension half is not a guess about Python's rules. A named expression in a
   * comprehension binds in the ENCLOSING scope, which in a class body would mean binding
   * into the class — and Python refuses that outright:
   *
   *     class C:
   *         from_comp = [(r := i * 2) for i in range(3)]
   *     SyntaxError: assignment expression within a comprehension cannot be used in a class body
   *
   * So for this shape there is no correct member to publish: the class body does not compile.
   * tree-sitter is error-tolerant and parses it anyway, and the lane was publishing
   * `contains C -> r` for a class that cannot exist. Inside a FUNCTION the same construct is
   * legal and binds in the function, so it is a local there too — which is why the guard
   * covers both rather than special-casing the class body.
   */
  private insideNonClassScope(node: Node): boolean {
    let cur: Node | null = node.parent
    while (cur) {
      const t = cur.type
      if (t === "lambda" || t === "list_comprehension" || t === "set_comprehension" ||
          t === "dictionary_comprehension" || t === "generator_expression") return true
      cur = cur.parent
    }
    return false
  }

  /**
   * Is this node inside a `lambda` body that no FUNCTION encloses before it?
   *
   * PY-31. `lambda` opens a function scope in python and this analyzer publishes no SYMBOL
   * for one, so an edge sourced from inside it names a scope the graph does not have. That
   * was already this lane's rule for `uses` (a member read inside a lambda was declined, and
   * `python/lambda-body-has-no-call-source` pins that as a forbid so the calls fix cannot
   * quietly widen it). `calls` did not apply it, so a call inside a lambda written directly
   * in a CLASS BODY or at MODULE scope was attributed to that class or to that module:
   * `ShareableList -> decode` is a false statement about a class — a class body does not
   * call anything, and `ShareableList.decode` is not a name a reader of the graph can go
   * and look at. MEASURED over 678 real python files: 113 call nodes and 98 attribute nodes
   * sit inside a lambda body across 43 files, every one attributed to a class or a module.
   *
   * The stop at `function_definition` is what keeps the rule narrow, and it is the half that
   * matters: a lambda INSIDE a def is that def's business — the calls contract has always
   * attributed a nested body's calls to the enclosing function — so `key=lambda k:
   * k.strip()` inside `sorted(...)` in a method still publishes `f -> strip`. Callers pair
   * this with `ctx.currentFunction === undefined` for the same reason and by the same rule:
   * a lambda whose nearest enclosing named scope is a def is not the defect, whichever way
   * the walk discovers it.
   */
  private insideLambdaWithoutEnclosingFunction(node: Node): boolean {
    let cur: Node | null = node.parent
    while (cur) {
      const t = cur.type
      if (t === "function_definition") return false
      if (t === "lambda") return true
      cur = cur.parent
    }
    return false
  }

  private extractAssignment(node: Node, ctx: PythonContext) {
    const left = node.namedChild(0)
    if (!left) return

    // INCOMING_PY: A TARGET WITH NO NAME IS NOT A SYMBOL.
    //
    // tree-sitter is error-tolerant and hands an `assignment` a named child even when
    // the text before `=` is not an identifier at all. `Int DEFINITIONS ::= BEGIN` —
    // ASN.1 notation, which the `otp` corpus carries under a `.py` extension in 29
    // files — parses as an assignment whose LHS is a zero-width, EMPTY identifier, and
    // both the module-Variable path and the class-Property path published it:
    //
    //     { name: "", kind: "variable", startLine: 27, startIndex: 731, endIndex: 731 }
    //
    // A symbol whose name is the empty string is not a weak symbol, it is a node that
    // joins to nothing and can be counted, displayed and matched by every consumer
    // downstream — and the workstream's completion condition names empty names as a
    // failure alongside unknown symbols. Measured over the 679-file INCOMING_PY
    // corpus, `extractAssignment` published 2 of them, both in
    // `otp/lib/asn1/examples/Int.py`; a guard on the name removes exactly those two
    // and changes nothing else, because the tree carries no other name for them.
    //
    // The honest state is ABSENCE (R7's rule), not `""`.
    if (left.text.length === 0) return

    // Instance attribute write: `self.host = ...` inside a method. The LHS is
    // an `attribute` node (object + attr), NOT an identifier — the pre-M14
    // code required `left.type === "identifier"` and therefore never reached
    // this branch (dead code; the Property contract never fired). PYD1.
    if (left.type === "attribute" && ctx.currentClass && ctx.currentFunction) {
      const obj = left.namedChild(0)
      if (obj && (obj.text === "self" || obj.text === "cls")) {
        // PYD1 family contract: instance attribute WRITE → Property symbol
        // only (the family excludes assignment-LHS writes from uses —
        // ruby/php/objc/swift all gate them out; reads are handled by
        // extractMemberUses). One Property per (class, attribute).
        const attr = left.namedChild(left.namedChildCount - 1)
        if (attr && attr.text) {
          const key = `${ctx.currentClass}\u001f${attr.text}`
          if (!ctx.instanceAttrs.has(key)) {
            ctx.instanceAttrs.add(key)
            ctx.symbols.push({
              name: attr.text,
              kind: ASTEngine.SymbolKind.Property,
              range: this.nodeToRange(attr),
              ownerName: ctx.currentClass,
              ownerKind: ASTEngine.SymbolKind.Class,
              visibility: this.pythonVisibility(attr.text),
              metadata: { pythonSpecific: true, isInstanceAttribute: true },
            })
          }
        }
      }
      return
    }

    // PY-D21 (round 11) — A TARGET IS A TARGET, WHATEVER SHAPE IT IS WRITTEN IN.
    //
    // `left.type !== "identifier"` was the gate, and it refused EVERY multi-target assignment:
    // `a, b = f()`, `[a, b] = f()`, `(a, b) = f()`, `a, *rest = f()` all bind names in the scope
    // they are written in, and all published NOTHING. The measured cost is not a hypothetical: the
    // file this was found in, `pb-grpc/examples/python/auth/async_customized_auth_client.py`, binds
    // `helloworld_pb2, helloworld_pb2_grpc = grpc.protos_and_services("helloworld.proto")` at module
    // scope, and every annotation in the repo's gRPC examples that names `helloworld_pb2` was an
    // UNEXPLAINED reference while the binding sat in the file two lines above it
    // (`.tmp-py/price-tuple-targets.py`: 12 residual rows, all `references`).
    //
    // The names are read with the shared pattern walker, so this reader and the local collector
    // cannot disagree about what a target is — the defect that survived nine rounds in
    // `collectFunctionLocals`'s `with_item` case.
    const name = left.text
    const targetNodes = left.type === "identifier" ? [left] : this.patternTargetNodes(left)
    if (targetNodes.length === 0) return

    // __all__ → the explicit export contract, and ONLY at module scope.
    //
    // A CLASS body can contain `__all__` — cython's `Shadow.py` does exactly that, inside
    // `CythonDotParallel` at L786 — and the assignment there is a plain class attribute, not an
    // export contract. `from shadow import *` reads the MODULE's `__all__` and never looks at a
    // class's, so publishing `exports Shadow -> parallel/prange/threadid` claims a public
    // surface that does not exist. Those edges were in the graph and NEITHER the differential
    // NOR a fixture caught them: my own oracle derived them from the same unstated assumption,
    // so two derivations agreed on the same wrong fact. An agreement between two things I wrote
    // is not evidence, and that is the whole argument for pinning a fixture on the SEMANTICS
    // (`import *` ignores class `__all__`) rather than on the code path.
    //
    // The second half is a MISSING edge, not a false one: `__all__` in a class body really is
    // in that class's `__dict__`, so it is a member like any other and now falls through to the
    // class-member path below instead of being swallowed by this branch.
    if (name === "__all__" && !ctx.currentClass && !ctx.currentFunction) {
      // PY-14. Only a `list` was read, so `__all__ = ("a", "b")` published nothing —
      // and the tuple spelling is ordinary older python. Set literals are valid too.
      // Measured over 400 pinned corpus
      // files: 16 `__all__` assignments, 13 lists, **3 tuples that produced no edge at
      // all**, so 19% of the module's declared public surface was invisible for a reason
      // that has nothing to do with the author. A list and a tuple are the same
      // declaration to every tool that reads `__all__`, including `from mod import *`.
      const right = node.childForFieldName("right") ?? node.namedChild(node.namedChildCount - 1)
      // INCOMING_PY: `expression_list` is another spelling, and it was the one still
      // missing. PY-14 added `tuple`; the grammar has a separate node for a bare
      // comma-separated RHS with no brackets at all:
      //
      //     __all__ = "a", "b"          -> (expression_list (string) (string))
      //
      // which is a legal module-level export declaration — `from mod import *` honours
      // it identically to the bracketed spellings — and published NOTHING, because the
      // allowlist read `list` or `tuple` and `expression_list` is neither. Measured on
      // CPython 3.10's own stdlib: `__all__` is assigned in 238 files and **9 of them
      // use this spelling** (`asyncio/coroutines.py` line 1 is
      // `__all__ = 'coroutine', 'iscoroutinefunction', 'iscoroutine'`), so 3.8% of the
      // standard library's declared public surfaces were invisible for a reason that
      // has nothing to do with the author. On the pinned fixture corpus the count is
      // **0** — no `__all__` there uses this shape — and that is reported as 0 rather
      // than folded into the stdlib number, because a measurement from outside the
      // pinned corpus is a different measurement.
      //
      // `__all__ = (a + b + [...])` — a concatenation — stays a declared boundary, as
      // does a comprehension: neither has a statically knowable member list.
      const dunderAllContainer = right
        ? (right.type === "list" || right.type === "tuple" || right.type === "set" || right.type === "expression_list") ? right : undefined
        : undefined
      if (dunderAllContainer) {
        const form = dunderAllContainer.type
        for (let i = 0; i < dunderAllContainer.namedChildCount; i++) {
          const child = dunderAllContainer.namedChild(i)
          if (child && child.type === "string") {
            const exportName = this.unquote(child)
            if (exportName) {
              // `form` records WHICH `__all__` spelling declared this name, alongside the
              // same fact on the relationship edge. `list`, `tuple` and a bare
              // `expression_list` are one declaration to `from mod import *`, so this is
              // provenance rather than meaning — and it is what lets PY-14's revert be
              // expressed as a shape instead of as a list of fixture strings.
              ctx.exports.push({ name: exportName, type: "list_item", form })
              this.pushRel(ctx, ctx.moduleName, exportName, ASTEngine.RelationshipType.Exports, 1.0, {
                pythonSpecific: true,
                // WHICH SPELLING declared the export. All three are the same declaration
                // to `from mod import *`, so the edge is the same either way — but a
                // reader triaging a surface wants to know that a module declares it
                // twice in two forms, and it gives the mutant harness a way to express
                // PY-14's revert generically instead of by naming fixture strings.
                dunderAllForm: form,
              }, this.nodeLine(child))
            }
          }
        }
      }
      return
    }

    // A BINDING WRITTEN IN A CLASS **HEADER** IS NOT A CLASS MEMBER.
    //
    // `class Aliased(x := make_base())` evaluates its base list in the scope ENCLOSING the class
    // (python evaluates bases and decorators before the class body exists), so `x` is the module's
    // — or the enclosing function's — binding and is NOT reachable as `Aliased.x`. The walk enters
    // the class node before it descends the header, so `ctx.currentClass` is already this class
    // and this method published the walrus target as a class Property, together with a `contains`
    // edge the source does not support. Found by the lane's own independent differential on
    // `validation/m14/fixtures/python/payload-and-complexity.py` (`contains Aliased ->
    // type_alias_statement`), which is the one instrument that can see a FABRICATED member: both
    // sides of that comparison derive members from the tree, and only this one derived it.
    //
    // MEASURED BLAST RADIUS, so the narrowness is declared rather than assumed: `grep -rnE
    // '^class [A-Za-z_][A-Za-z0-9_]*\([^)]*:='` over the admitted corpus is 0 sites, and a walrus
    // in a decorator (`@dec(x := 1)`) is 0 more — the fixture is the entire observed population.
    // The binding is still published where the language puts it (a module Variable, or a Property
    // of the enclosing CLASS when the class is nested in another class's body), and a class
    // declared inside a function keeps publishing nothing, because that binding is a local.
    const headerScope = this.classHeaderBindingScope(node)
    if (headerScope !== undefined) {
      if (headerScope.kind === "local") return
      for (const t of targetNodes) {
        if (headerScope.kind === "class" && headerScope.owner) {
          ctx.symbols.push({
            name: t.text,
            kind: ASTEngine.SymbolKind.Property,
            range: this.nodeToRange(t),
            ownerName: headerScope.owner,
            ownerKind: ASTEngine.SymbolKind.Class,
            visibility: this.pythonVisibility(t.text),
            metadata: { pythonSpecific: true, isClassVariable: true, boundInClassHeader: true },
          })
        } else {
          ctx.symbols.push({
            name: t.text,
            kind: ASTEngine.SymbolKind.Variable,
            range: this.nodeToRange(t),
            visibility: this.pythonVisibility(t.text),
            metadata: { pythonSpecific: true, isModuleVariable: true, boundInClassHeader: true },
          })
        }
      }
      return
    }

    // Inside a function body: locals are NOT symbols (universal
    // scripting-family contract).
    if (ctx.currentFunction) return

    // Inside a class body (not a method): class variable → Property. Enum
    // bodies are skipped — their constant assignments are already emitted as
    // EnumMember symbols by extractClass.
    if (ctx.currentClass) {
      const classSymbol = ctx.symbols[ctx.functionSymbolIndex[`::${ctx.currentClass}`]]
      if (classSymbol?.kind === ASTEngine.SymbolKind.Enum) return
      // A LAMBDA IS A FUNCTION SCOPE, and an assignment inside one is a LOCAL of it.
      //
      // This is the second genuine analyzer defect the independent oracle found, and it is
      // the worse of the two: it FABRICATES a member rather than missing one. In
      // `cython/tests/run/extra_walrus.py`, a class body contains
      // `x1 = (lambda y_global: (y_global := y_global + 1) + y_global)(2) + y_global`, and
      // the walrus target `y_global` — a LAMBDA PARAMETER — was published as a member of
      // the class. `C.y_global` does not resolve in Python; the name belongs to the lambda.
      //
      // The oracle found it, and the ground truth is not a matter of opinion: CPython was
      // asked, and for a class body holding a direct walrus, a lambda call, a walrus inside a
      // lambda, and a method with its own walrus, `vars(C)` returns exactly three names and
      // `q` — the lambda parameter — is not among them. Everything else this branch emits
      // for that file is correct: a walrus directly in a class body genuinely does create a
      // class attribute, so the rule cannot simply be "no walrus in a class body".
      //
      // Which is why the guard is a SCOPE test and not a syntax test. Walking the parent
      // chain is the direct way to ask "is there a function boundary between this node and
      // the class body", and it needs no state threaded through the walk — the alternative,
      // a lambda counter, would have to be incremented on entry and decremented on exit for
      // every lambda in the file, and a single missed decrement would silently re-open this
      // defect for the rest of the walk.
      if (this.insideNonClassScope(node)) return
      // `__slots__ = ("a", "b")` DECLARES THE SLOT NAMES AS CLASS ATTRIBUTES (PY-R4-A05).
      // CPython's own citation: `vars(C)` for a class whose body is only `__slots__ = ("a", "b")`
      // contains `a` and `b` (and `__slots__`) — the slot descriptor is a class attribute, and a
      // later `self.a` read resolves through it. The analyzer published only `__slots__` (the
      // assignment target) and missed the declared names, so `contains`/member lookups could not
      // reach the slot. Read the literal string elements of the RHS tuple/list/single string; a
      // non-literal RHS (a computed name) proves nothing and is skipped, as is a class with a
      // non-literal element. Each slot is a `property` member at the slot string's own line.
      if (left?.type === "identifier" && left.text === "__slots__") {
        const rhs = node.childForFieldName("right")
        const slotStrings: Node[] = []
        const collectSlotStrings = (m: Node | null | undefined): void => {
          if (!m) return
          if (m.type === "string") { slotStrings.push(m); return }
          if (m.type === "tuple" || m.type === "list" || m.type === "set") {
            for (let i = 0; i < m.namedChildCount; i++) collectSlotStrings(m.namedChild(i))
          }
        }
        collectSlotStrings(rhs)
        for (const sn of slotStrings) {
          const raw = pyStringLiteralContent(sn.text)
          if (raw === null || !isPyIdentifier(raw)) continue
          // PER SITE, NOT PER NAME (PY-R6-A02): a class that annotates `_mapped_by_synonym` in
          // its body AND lists the same name in `__slots__` declares the member at TWO sites —
          // the lane's class-member contract publishes per-site (by name AND line), and the
          // oracle derives `contains` for the slot string too. The earlier name-dedupe
          // suppressed the slot row and left 20 `contains` rows MISSING on sqlalchemy (measured
          // 2026-12-30: `ColumnProperty -> _mapped_by_synonym @L141`, `_AttributeImpl -> class_
          // @L935`, …). A slot name the class already has at the annotation line gets its own
          // slot-site symbol as well, the same way a duplicated `x = 1` site would.
          ctx.symbols.push({
            name: raw,
            kind: ASTEngine.SymbolKind.Property,
            range: this.nodeToRange(sn),
            ownerName: ctx.currentClass,
            ownerKind: ASTEngine.SymbolKind.Class,
            visibility: this.pythonVisibility(raw),
            metadata: { pythonSpecific: true, isClassVariable: true, isSlot: true },
          })
        }
      }
      for (const t of targetNodes) {
        ctx.symbols.push({
          name: t.text,
          kind: ASTEngine.SymbolKind.Property,
          range: this.nodeToRange(t),
          ownerName: ctx.currentClass,
          ownerKind: ASTEngine.SymbolKind.Class,
          // PYD3: underscore-prefix visibility is a PYTHON semantic, not a
          // class-body-only one — `_cache` at class scope is exactly as
          // protected as `_cache` at module scope (both now pythonVisibility()).
          // The old hard-coded "public" made class variables the ONE symbol
          // kind where the convention silently didn't apply.
          visibility: this.pythonVisibility(t.text),
          metadata: { pythonSpecific: true, isClassVariable: true, ...this.multiTargetForm(left) },
        })
      }
      return
    }

    // Module-level assignment → Variable.
    for (const t of targetNodes) {
      ctx.symbols.push({
        name: t.text,
        kind: ASTEngine.SymbolKind.Variable,
        range: this.nodeToRange(t),
        visibility: this.pythonVisibility(t.text),
        metadata: { pythonSpecific: true, isModuleVariable: true, ...this.multiTargetForm(left) },
      })
    }
  }

  /**
   * WHERE A BINDING WRITTEN IN A CLASS HEADER BELONGS — `undefined` when the node is not in one.
   *
   * The header is everything before the class body (`body` block): the base list, its keyword
   * arguments, and the decorators. Python evaluates all of it in the ENCLOSING scope, which is
   * what makes `ctx.currentClass` the wrong answer there even though the walk has already entered
   * the class node.
   *
   * The three answers are the three scopes a header can sit in: the module, a CLASS body (a class
   * nested in another class), and a FUNCTION (a class declared inside a def, where the binding is
   * a local this lane never publishes). A class inside another class's HEADER is neither, so the
   * walk keeps going outward rather than stopping at the first class ancestor.
   */
  private classHeaderBindingScope(node: Node): { kind: "module" | "local" | "class"; owner?: string } | undefined {
    let headerClass: Node | null = null
    for (let p: Node | null = node.parent; p; p = p.parent) {
      if (p.type === "class_definition") {
        const body = p.childForFieldName("body") ?? this.findChildByType(p, "block")
        if (body && node.startIndex < body.startIndex) headerClass = p
        // The FIRST class ancestor decides: inside its body the binding is a member (the ordinary
        // path, which this method must not interfere with), inside its header it is the header's.
        break
      }
    }
    if (!headerClass) return undefined
    const cls = headerClass
    for (let p: Node | null = cls.parent; p; p = p.parent) {
      if (p.type === "function_definition" || p.type === "lambda") return { kind: "local" }
      if (p.type === "class_definition") {
        const body = p.childForFieldName("body") ?? this.findChildByType(p, "block")
        if (body && cls.startIndex >= body.startIndex) {
          const nm = this.findChildByType(p, "identifier")
          return nm?.text ? { kind: "class", owner: nm.text } : { kind: "local" }
        }
      }
    }
    return { kind: "module" }
  }

  /**
   * PROVENANCE for a symbol published from a MULTI-TARGET assignment: the shape the binding was
   * written in. Empty for the ordinary single-identifier form, so an existing symbol's metadata is
   * byte-identical to what it was — the fact is added, nothing is renamed.
   *
   * It is on the symbol for the reason round 10 put `boundByGlobalWrite` on one: a reader triaging a
   * surface wants to know why a module variable exists when the source line at that position looks
   * like `a, b = ...`, and the mutant harness needs a way to express the revert as a shape rather
   * than as a fixture string.
   */
  private multiTargetForm(left: Node): Record<string, string> {
    return left.type === "identifier" ? {} : { multiTargetForm: left.type }
  }

  private extractTypeAlias(node: Node, ctx: PythonContext) {
    // PEP 695: `type Alias = ...` — left child is the alias name.
    const left = node.namedChild(0)
    if (left) {
      ctx.symbols.push({
        name: left.text,
        kind: ASTEngine.SymbolKind.Type,
        range: this.nodeToRange(node),
        visibility: "public",
        metadata: { pythonSpecific: true, isTypeAlias: true },
      })
    }
  }

  /**
   * If `node` sits inside a function's PARAMETER LIST (a default value, a default-expression or
   * an annotation), the enclosing `function_definition`; else undefined.
   *
   * A default argument is evaluated when the `def` statement executes — in the scope that
   * ENCLOSES the definition, not in the function's own body. `def outer(x=make())` calls `make`
   * before `outer` exists, and a method's default runs while the class body runs. The call
   * source therefore has to be the enclosing scope (PY-R-019).
   */
  private enclosingParameterFunction(node: Node): Node | undefined {
    let p: Node | null = node.parent
    while (p) {
      if (p.type === "parameters") {
        const f = p.parent
        if (f && f.type === "function_definition") return f
        return undefined
      }
      if (p.type === "function_definition" || p.type === "class_definition" || p.type === "module") return undefined
      p = p.parent
    }
    return undefined
  }

  /** Is this function definition nested inside another function/lambda (a local def, not a
   *  module-level or class-body declaration)? */
  private functionIsNested(fn: Node): boolean {
    for (let p: Node | null = fn.parent; p; p = p.parent) {
      if (p.type === "function_definition" || p.type === "lambda") return true
      if (p.type === "class_definition" || p.type === "module") return false
    }
    return false
  }

  private processCall(node: Node, ctx: PythonContext) {
    let caller = ctx.currentFunction || ctx.currentClass || ctx.moduleName
    // PY-R-019: a call written in a default argument (or any parameter expression) runs when the
    // `def` executes, in the scope ENCLOSING the definition — module for a top-level def, the
    // class body for a method. A nested def's default is left on the enclosing function, which
    // is what `currentFunction` already holds (nested defs are not a scope on this lane).
    const paramFn = this.enclosingParameterFunction(node)
    if (paramFn && !this.functionIsNested(paramFn)) {
      caller = ctx.currentClass || ctx.moduleName
    }
    // A call with NO enclosing scope belongs to the MODULE, and the module scope is named
    // after the file. The old guard compared that name to the LITERAL string `"module"` to
    // avoid a synthetic placeholder — and `module.py` is one of the most common filenames in
    // the corpus (four here, all ansible test modules), so every module-level call in such a
    // file was silently dropped. The `if __name__ == "__main__": main()` guard at the end of an
    // ansible module is the clearest case: `main()` is a real call made by the module and the
    // graph had no edge for it at all.
    //
    // The right test is "is there an enclosing scope", not "is the scope called module" — the
    // second is a question about a NAME and the module's own name is not ours to reserve. The
    // independent oracle found it: it derives `calls module -> main` and the analyzer had
    // nothing, which is a MISSING relationship and the only direction of this report that means
    // something is absent from the graph rather than over-claimed in it.
    if (!caller) return

    // PY-D17 (round 9) — NO CALL IS DERIVED FROM A REGION THE PARSER FLAGGED.
    //
    // Same rule as the type-clause guard, on the other emitter. An ASN.1 document carrying a `.py`
    // extension (`otp/lib/asn1/test/asn1_SUITE_data/*.py`, 22 files in the population) parses as a
    // tree with hundreds of errors, and the analyzer was reading ASN.1 grammar as python calls —
    // `calls BitStr -> STRING`, `-> SIZE`, `-> sunday` — every one of them a name that appears in
    // the file but at no call position in any language. Two shapes are refused: a call whose own
    // subtree contains an error (the parser failed inside the callee or its arguments), and a call
    // that sits INSIDE an error node (the parser swallowed the statement whole). Both are the
    // parser's verdict, not a guess about the source.
    if ((node as any).hasError === true) return
    for (let anc = node.parent; anc; anc = anc.parent) {
      if (anc.type === "ERROR" || (anc as any).isMissing === true) return
    }

    // Decorator calls (@dataclass(...)) are metadata on the decorated
    // symbol, not runtime call edges. BUT A CALL INSIDE THE DECORATOR'S ARGUMENT IS A REAL CALL:
    // `@app.route(helper())` evaluates `helper()` at declaration time, and the decorator's own
    // call is the one that is metadata — not the expressions it is handed. So the refusal is
    // narrow: only the decorator's FUNCTION call (the decorator node's first named child, or a
    // parenthesised/attribute head at that position) is refused; anything nested below it that is
    // an argument is walked and emitted with the enclosing scope as its source.
    let p = node.parent
    while (p) {
      if (p.type === "decorator") {
        const head = p.namedChild(0)
        if (node.startIndex === head?.startIndex && node.endIndex === head?.endIndex) return
        // A decorator written WITHOUT a call (`@login`) has no argument position, so a call
        // inside it can only be the application itself — keep the refusal for that shape too.
        if (!head || head.type !== "call") return
        // `@deco(...)`: this node is an argument (or deeper), so it is a real call.
        break
      }
      if (p.type === "function_definition" || p.type === "class_definition" || p.type === "module") break
      p = p.parent
    }

    // PY-31 — a lambda is a function scope and this analyzer publishes no symbol for one, so
    // a call in its body has no source to attach to. Refused only when NO def encloses it:
    // the source would be a class body or the module, and neither calls anything. See
    // `insideLambdaWithoutEnclosingFunction` for the measurement and for the half of the
    // rule that is deliberate (a lambda inside a def keeps that def as its source).
    if (!ctx.currentFunction && this.insideLambdaWithoutEnclosingFunction(node)) return

    const funcChild = node.namedChild(0)
    if (!funcChild) return

    const fullCallee = funcChild.text
    // EVERY name this callee can have. A conditional expression picks its callee at runtime,
    // so `(A if cond else B)(x)` has TWO real targets, and publishing either one alone drops a
    // relationship the code can produce. See `callLeafNames`.
    const callees = this.callLeafNames(funcChild)
    if (callees.length === 0) return
    for (const callee of callees) {
      this.processOneCall(ctx, caller, fullCallee, callee.name, callee.node)
    }
  }

  /**
   * Emit the one relationship a single callee NAME implies.
   *
   * Split out of `processCall` because a callee can have SEVERAL names and each is a separate
   * edge that goes through the same builtin/dunder filters, the same in-file-class test and the
   * same line rule. Keeping the policy in one place and looping over the names is what stops the
   * second branch from being governed by slightly different rules than the first.
   */
  private processOneCall(
    ctx: PythonContext,
    caller: string,
    fullCallee: string,
    targetName: string,
    calleeLeaf: Node,
  ): void {
    // M59.A7 (#825): the edge NAMES the callee leaf (callLeafName's node twin),
    // so the line is the leaf's own — never the receiver the construct starts
    // at (`items` on 17 while `.upper` is written on 19).
    if (PYTHON_BUILTINS.has(targetName)) return
    // DUNDER CALLEES ARE PROTOCOL SURFACE, NOT GRAPH NODES — until the edge can name the class
    // that DECLARES the member. This filter is what stopped `super().__init__()` (1,322 corpus
    // sites) and every other explicit magic-method call from producing an edge, and its rule is
    // kept but NARROWED here rather than deleted: a dunder whose receiver type is proven is a
    // call to a method this lane publishes as a symbol, so the edge names a real declaration; a
    // dunder on an unproven receiver is a name binding nowhere in particular, and emitting it
    // would add an ambiguous row and no fact. The test therefore runs AFTER the owner is known
    // (see the guard below the owner computation).
    const isDunderTarget = targetName.startsWith("__") && targetName.endsWith("__")

    // Uppercase head → instantiation (Python has no `new` keyword), but only
    // when the target is a class declared in-file (imported classes like
    // TypeVar are external — no in-file target to instantiate).
    const firstChar = targetName[0]
    const isUppercase = firstChar === firstChar.toUpperCase() && firstChar !== firstChar.toLowerCase()
    // PY-11. An uppercase callee became `instantiates` when the class is declared in
    // this file and was DROPPED ENTIRELY otherwise. Both halves of that were wrong.
    //
    // Dropping was the serious half. Measured over 300 pinned corpus files: 1,152
    // uppercase callees in the source, 263 became `instantiates`, and **889 — 77.2% —
    // produced no relationship at all.** 368 of those name a class the file EXPLICITLY
    // IMPORTS, so the most characteristic edge in an Ansible module was missing from the
    // graph: `module = AnsibleModule(...)`, file after file, with nothing to show for
    // it. A call is a call whether or not this analyzer can see the callee's class, and
    // dropping it loses the fact rather than qualifying it.
    //
    // The instinct behind the drop was right and is kept: do not claim an INSTANTIATION
    // of a class you have not read. `TypeVar(...)` and `Exception(...)` are not
    // constructions of project classes and calling them one would be a fabrication. So
    // the claim is narrowed, not the edge dropped:
    //
    //   uppercase callee that IS an in-file class/enum -> `instantiates` (a claim)
    //   every other callee, uppercase or not            -> `calls`      (a fact)
    //
    // The second branch needs no new policy: it is the branch every lowercase callee
    // already took, and a bare `Name(...)` is a call syntactically whatever its
    // capitalisation says about intent.
    //
    // REVIEW 2026-12-26 (PY-R-009): A DOTTED CALLEE IS NOT A CONSTRUCTOR OF THE IN-FILE
    // CLASS THAT SHARES ITS LEAF. `obj.Widget()` names a member of `obj` (a method, a
    // factory) and never names the class `Widget` declared in this file; `json.Encoder()`
    // is the same shape against an imported module. The test below compared only the
    // LEAF against `declaredTypes`, so all of those published an `instantiates` claiming
    // `in-file-class-constructor` with the wrong `qualified` — a fabricated instantiation
    // of a class the call does not construct. A constructor is written BARE (`Widget(...)`),
    // so only a callee with NO receiver can carry the claim; everything dotted is a call.
    const isBareCallee = !fullCallee.includes(".")
    if (isUppercase && isBareCallee && ctx.declaredTypes.has(targetName)) {
      // O(1): declaredTypes holds exactly the in-file class/enum names.
      this.pushRel(ctx, caller, targetName, ASTEngine.RelationshipType.Instantiates, 0.9, {
        pythonSpecific: true,
        qualified: fullCallee,
        // M14 §4: a sub-1.0 confidence must carry a machine-readable reason code, and
        // for python the reason is worth naming because it is the whole narrowing —
        // the class is one THIS parse declared, so the callee is its constructor and not
        // merely something that happens to be spelled with a capital.
        reasonCode: "in-file-class-constructor",
      }, this.nodeLine(calleeLeaf))
      return
    }

    // INCOMING_PY — WHY THE TARGET IS NOT DISPATCHABLE, in machine-readable form.
    //
    // This is the lane's whole subject. Python resolves a callee at RUNTIME through the
    // receiver's type and the MRO, so `self.m()` names a method whose defining class is
    // a fact about the caller of `m`, not about this file. The lane was already emitting
    // the honest NAME (PY-11: dropping it loses the fact), but it emitted the name with
    // nothing saying WHICH of the three situations produced it, and a consumer reading
    // `calls f -> g` cannot tell a call it can trust from a call it cannot.
    //
    // M14 §4 is the contract that says so: any relationship at confidence < 1.0 must
    // carry a reason code, not just a number. Measured before this line over the
    // 679-file INCOMING_PY corpus: 29,877 `calls` edges at 0.9, **0 of them carrying a
    // reason code**. The partition those codes express, measured on the same corpus:
    //
    //   in-file-callee        the leaf names a symbol this parse declared
    //   dispatch-on-parameter `self.m()` / `cls.m()` — the receiver is the implicit
    //                        first parameter, so the target class is decided by
    //                        whoever constructed the instance. NO static target.
    //   dispatch-on-receiver  `recv.m()` where recv is a local or a parameter — the
    //                        receiver's type is not written down. NO static target.
    //   external-member-call  `os.path.m()` — the receiver is rooted at a module THIS
    //                        file imported, so the member is reachable through the
    //                        import edge even though its definition is not in view.
    //   bare-name-callee      `f(...)` — the name is a value, and may equally be a
    //                        module global, an injected dependency, or `from x import *`.
    //
    // `external-member-call` is separated from `dispatch-on-receiver` because they are
    // opposite facts and merging them makes the code lie in one direction: `os.path.join`
    // HAS a reachable target (the import says so) and calling it unrecoverable would
    // teach a consumer to discard the edges it should follow.
    //
    // The edge is still emitted in every case, because the name IS what the source
    // wrote; what changes is that the uncertainty is now a field rather than an
    // absence, and `bb_graph` can decline to walk an edge it cannot justify.
    const dispatchClass = fullCallee.includes(".")
      ? (fullCallee.startsWith("self.") || fullCallee.startsWith("cls.")
          ? "dispatch-on-parameter"
          : ctx.importRoots.has(fullCallee.split(".")[0]!) ? "external-member-call" : "dispatch-on-receiver")
      : this.isLocalCalleeName(calleeLeaf, fullCallee, ctx.functionLocals)
        ? "local-callee"
        : "bare-name-callee"
    // The relation-level OWNER CHANNEL — published on the SAME narrow shape the reason is
    // (`receiver.member`, one dot), so the store can resolve the member through the class that
    // declares it. The receiver's type must be PROVEN: the implicit `self`/`cls` (`memberOwnerOf`),
    // a parameter annotation, or a single `x = Foo(...)` binding (`collectReceiverTypeHints`).
    // `self.store.save` carries NO owner: its receiver is a VALUE whose type this parse does not
    // know, and labelling it with the enclosing class would let the store bind `save` to a member
    // of the OUTER class. `ownerEvidence` prices which evidence class set the key.
    const dotIdx = fullCallee.indexOf(".")
    const receiverName = dotIdx > 0 && fullCallee.indexOf(".", dotIdx + 1) === -1
      ? fullCallee.slice(0, dotIdx)
      : undefined
    const ownerInfo = this.memberOwnerInfo(receiverName, ctx.currentClass, ctx, this.nodeLine(calleeLeaf) ?? 0, calleeLeaf)
    // DATACLASS FIELD RECEIVER (`self.body.send()`): one more dot than the one-dot owner rule
    // allows, and the field's declared type is the owner of the MEMBER CALL. Only when the
    // one-dot rule abstained — a proven receiver keeps its own evidence.
    const fieldInfo = ownerInfo === undefined || ownerInfo === null
      ? this.dottedFieldOwner(fullCallee, ctx)
      : undefined
    // CHAINED CALL RECEIVER (`Svc.create().send()`, `make_widget().render()`, PY-R4-03): the
    // receiver is a CALL whose callee's written return annotation names the type. `fullCallee`
    // is `Svc.create().send`; the receiver text is `Svc.create()` (a balanced call expression
    // up to the last dot), and the same `returnAnnotationOwner` map that types
    // `w = Svc.create()` answers it. Only when every cheaper proof abstained.
    const chainInfo = ownerInfo === undefined && fieldInfo === undefined
      ? this.chainedCallReceiverOwner(fullCallee, ctx, ctx.currentClass, this.nodeLine(calleeLeaf) ?? 0)
      : undefined
    // INDEXED RECEIVER (`d["k"].render()`, `xs[0].render()`, `self.cache["a"].render()`, PY-R5-01):
    // the receiver is a SUBSCRIPT of an annotated container, and python's typing rule gives the
    // subscript the VALUE/ELEMENT type. Only when every cheaper proof abstained.
    const recvExpr = this.receiverExpression(fullCallee)
    const indexedInfo = ownerInfo === undefined && fieldInfo === undefined && chainInfo === undefined && recvExpr !== undefined
      ? this.indexedReceiverOwnerFor(recvExpr, ctx, ctx.currentClass, this.nodeLine(calleeLeaf) ?? 0)
      : undefined
    // NAMEDTUPLE / TYPEDDICT FIELD RECEIVER (`nt.w.render()`, `td["w"].render()`, PY-R5-A02): the
    // receiver is a struct field whose declared type the class body writes down. Only when every
    // cheaper proof abstained, and only for the two typing struct forms (a plain class's
    // class-body annotation stays refused — the pinned negative).
    const structInfo = ownerInfo === undefined && fieldInfo === undefined && chainInfo === undefined && indexedInfo === undefined && recvExpr !== undefined
      ? this.typedStructReceiverOwner(recvExpr, ctx, this.nodeLine(calleeLeaf) ?? 0)
      : undefined
    // `typing.cast(Widget, raw).render()` (PY-R5-A05): the chain receiver is a CAST whose first
    // argument names the type. Only when every cheaper proof abstained.
    const castInfo = ownerInfo === undefined && fieldInfo === undefined && chainInfo === undefined && indexedInfo === undefined && structInfo === undefined
      ? this.castChainReceiverOwner(fullCallee, ctx)
      : undefined
    // `super().member` — the MRO successor that DECLARES the member, proven inside this file by
    // `collectSuperMemberOwners`. Only when neither cheaper proof applied, and only for a receiver
    // that IS a `super(...)` call: `super` is an instruction about the hierarchy, so the class it
    // names is a fact about the source, not an inference from the receiver's value.
    const superReceiver = this.superReceiver(receiverName)
    const superInfo = superReceiver.isSuper &&
      ownerInfo === undefined && fieldInfo === undefined && ctx.superMemberOwner
      ? (() => {
          const ownerName = ctx.superMemberOwner!(ctx.currentClassKey, targetName, superReceiver.startClass)
          return ownerName === undefined ? undefined : { owner: ownerName, evidence: "super" as const }
        })()
      : undefined
    // THE NARROWED DUNDER RULE (see the top of this method): a dunder keeps its edge only where a
    // class in the OBSERVED hierarchy declares the member — the `super()` proof names that class
    // itself, and for an implicit `self`/`cls` receiver the enclosing declaration (or one of its
    // in-file ancestors) must carry the method. `self.__class__()` is the refusal that shows the
    // guard is not decoration: `__class__` is interpreter-provided and declared by nothing in the
    // ordinary case, so a class that does not declare it gets NO edge. If a class DOES declare
    // `def __class__`, that is a method the lane publishes as a symbol, so the explicit call is a
    // real call on a real method and keeps its edge (PY-R-028: the earlier "refused entirely"
    // wording described the no-declaration case only; the code checks the observed hierarchy,
    // which is the right rule).
    if (isDunderTarget) {
      const proven = superInfo !== undefined ||
        (ownerInfo !== undefined && ownerInfo.evidence === "self" &&
          ctx.classDeclaresMember?.(ctx.currentClassKey, targetName) === true)
      if (!proven) return
    }
    // LOCAL-BINDING CLAIM (family contract, JS lane's spelling; Lead landed the arbiter-verifiable
    // kind): a BARE callee that is bound in an ENCLOSING FUNCTION's scope (`def outer(): def
    // inner(): ...; inner()`) names a BINDING this family never publishes as a symbol, so the
    // honest target is not the bare name — which could bind to an unrelated same-named declaration
    // anywhere in the project — but the binding SPELLING. `BINDING_SEP` cannot appear in a
    // published key (it is a NUL, and keys are node text), so the arbiter verifies the claim from
    // the spelling and the claim is never merged into `resolved` (own bindOK column). This is the
    // python half of the JS 365,748-row class, measured before it was proposed.
    const localBindingTarget = dispatchClass === "local-callee" && caller !== ""
      ? `${caller}${BINDING_SEP}${targetName}`
      : undefined
    this.pushRel(ctx, caller, localBindingTarget ?? targetName, ASTEngine.RelationshipType.Calls, 0.9, {
      pythonSpecific: true,
      qualified: fullCallee,
      reasonCode: dispatchClass,
      ...(localBindingTarget ? { localBinding: true } : {}),
      ...(ownerInfo ? { owner: ownerInfo.owner, ownerEvidence: ownerInfo.evidence }
        : fieldInfo ? { owner: fieldInfo.owner, ownerEvidence: fieldInfo.evidence }
        : chainInfo ? { owner: chainInfo.owner, ownerEvidence: chainInfo.evidence }
        : indexedInfo ? { owner: indexedInfo.owner, ownerEvidence: indexedInfo.evidence }
        : structInfo ? { owner: structInfo.owner, ownerEvidence: structInfo.evidence }
        : castInfo ? { owner: castInfo.owner, ownerEvidence: castInfo.evidence }
        : superInfo ? { owner: superInfo.owner, ownerEvidence: superInfo.evidence } : {}),
    }, this.nodeLine(calleeLeaf), localBindingTarget ? targetName : undefined)
  }

  // ========================================================================
  // OVERRIDES (harness companion contract, mirrors JS analyzer)
  // ========================================================================

  /**
   * PYD1 — member READ uses (managed-OO family contract). `self.host`,
   * `obj.attr`, `self.svc.inner` parse as `attribute`; the leaf name is the
   * last named child. Excluded — each for a documented reason:
   * - assignment LHS (`self.x = v`): a WRITE, not a read (extractAssignment
   *   already emits the isWrite edge there — this walk never sees parents,
   *   so compare byte ranges the php way);
   * - a call's function child (`self.ping()`): that edge is the caller's
   *   `calls self.ping` — a uses edge here would double-count;
   * - the receiver position of a member call (`self.svc.ping()`): `self` and
   *   `svc` are traversal, the read is `ping`'s receiver — emit ONLY the
   *   deepest read leaf (`inner`) so `self.svc.inner` yields one edge.
   * Sources: the enclosing function (method scope), never `global`.
   * Pure AST — parents come from tree-sitter, never source text.
   */
  /**
   * REVIEW 2026-12-26 (PY-R-010): IS THIS ATTRIBUTE NODE A STORE TARGET THE EXISTING
   * GATES MISS?
   *
   * The member-read walk's existing gates cover a DIRECT assignment LHS and one
   * enclosing assignment level, so these real Python store targets all leaked `uses`
   * member-read edges for a name the code WRITES, not reads:
   *   - `self.a, self.b = 1, 2`   (target inside a `pattern_list`)
   *   - `del self.d`              (`delete_statement`)
   *   - `for self.e in xs:`       (`for_statement` target)
   *   - `with x as self.w:`       (`as_pattern_target`)
   *   - `(self.w := 1)`           (`named_expression`)
   * The rule the lane's own contract already states ("assignment LHS is a WRITE, not a
   * read") is a grammar-position fact, so this reads the position by climbing the
   * pattern wrappers the grammar puts around a target. It stays NARROW: nested attribute
   * targets (`self.a` in `self.a.b = 1`), subscript targets (`self.x[0] = 1`) and
   * augmented assignments are unchanged, matching the derivation in
   * `script/m14/oracles/python-truth.ts` (paired edit).
   */
  private isNonReadMemberTarget(n: Node): boolean {
    const covers = (outer: Node | null | undefined, inner: Node): boolean =>
      !!outer && outer.startIndex <= inner.startIndex && outer.endIndex >= inner.endIndex
    let cur: Node = n
    let p: Node | null = n.parent
    let guard = 0
    while (p && guard++ < 24) {
      const t = p.type
      if (t === "assignment" || t === "augmented_assignment") {
        // tuple/pattern assignment LHS: `self.a, self.b = ...`
        return covers(p.namedChild(0), cur) && cur.type !== "attribute"
      }
      if (t === "delete_statement" || t === "as_pattern_target" || t === "named_expression") return true
      if (t === "for_statement" || t === "for_in_clause") return covers(p.namedChild(0), cur)
      if (t === "pattern_list" || t === "list_pattern" || t === "tuple_pattern" || t === "parenthesized_expression") {
        cur = p
        p = p.parent
        continue
      }
      return false
    }
    return false
  }

  private extractMemberUses(rootNode: Node, ctx: PythonContext, phantoms: Set<string>): void {
    // PERF. The grandparent is CARRIED, not re-read. These five gates need it, and reading it as
    // `parent.parent` costs one wrapper allocation per attribute node — and this file's own
    // comment records why that is not free: "web-tree-sitter wrappers are per-access, identity
    // never holds". Every `.parent` is a fresh object crossing the WASM boundary. Recursion
    // already has the value in hand, because a node's parent is the `parent` its caller passed.
    const walk = (n: Node, inFn: string | undefined, cls: string | undefined, parent: Node | null, gp: Node | null, clsKey?: string): void => {
      const t = n.type
      // #748: a shadowed definition's body is never walked — its member reads
      // belong to a body the runtime has already rebound away.
      if (this.isPhantom(n, phantoms)) return
      // PYD5: rebind the owner ONLY when entering a symbol-level def (inFn is
      // still undefined). A def inside a def is NOT a symbol — the calls
      // contract attributes its body to the ENCLOSING function
      // (`if (ctx.currentFunction) break` in the main walk), so its member
      // reads must keep the outer owner too (two walks, one owner; php
      // mirror: inFunction never rebinds for nested bodies).
      let nextFn = inFn
      if (t === "function_definition" && !inFn) {
        const nameNode = this.findChildByType(n, "identifier")
        nextFn = nameNode?.text
      }
      // INCOMING_PY: the enclosing CLASS, carried down for the same reason the enclosing
      // function is — a nested def's `self.` reads still belong to the method's class. A
      // `class_definition` rebinds it; the module scope leaves it undefined, which is what
      // keeps a module-level `def f(self)` from inventing an owner it does not have.
      let nextCls = cls
      let nextClsKey = clsKey
      if (t === "class_definition") {
        const classNameNode = this.findChildByType(n, "identifier")
        if (classNameNode?.text) {
          nextCls = classNameNode.text
          nextClsKey = `${classNameNode.text}@${n.startPosition.row + 1}`
        }
      }
      if (t === "attribute" && parent) {
        const leaf = n.namedChild(n.namedChildCount - 1)
        // Recursion guard: the deepest attribute's leaf must be a real leaf
        // (identifier), not another nested attribute node.
        if (leaf && leaf.type !== "attribute") {
          // Parent-based gates (byte-range compare — web-tree-sitter wrappers
          // are per-access, identity never holds). PYD6: the old form was a
          // dead ternary — `namedChild(0) === undefined ? false : ...` where
          // the assignment's first named child IS the LHS by grammar, so the
          // condition could never fire true. Plain range compare, php-style.
          const isAssignLhs = parent.type === "assignment" &&
            parent.namedChild(0)?.startIndex === n.startIndex && parent.namedChild(0)?.endIndex === n.endIndex
          const gpIsAssign = gp?.type === "assignment"
          const gpLhs = gpIsAssign ? gp!.namedChild(0) : undefined
          const isGpAssignLhs = gpLhs && gpLhs.startIndex === n.startIndex && gpLhs.endIndex === n.endIndex
          // augmented_assignment: `self.count += 1` — LHS is a write.
          const isAugLhs = parent.type === "augmented_assignment" && parent.namedChild(0)?.startIndex === n.startIndex && parent.namedChild(0)?.endIndex === n.endIndex
          // call function position: `self.ping()` — the attribute IS the call.
          const isCallFn = parent.type === "call" && parent.namedChild(0)?.startIndex === n.startIndex && parent.namedChild(0)?.endIndex === n.endIndex
          // receiver of a member call: `self.svc.ping()` — self.svc is the
          // receiver (traversal), never a read.
          const gpIsCall = gp?.type === "call"
          const gpFn = gpIsCall ? gp!.namedChild(0) : undefined
          const isReceiverOfCall = gpIsCall && !!gpFn && gpFn.type === "attribute" && gpFn.startIndex === n.startIndex && gpFn.endIndex === n.endIndex
          const isNonReadTarget = this.isNonReadMemberTarget(n)
          if (!isAssignLhs && !isGpAssignLhs && !isAugLhs && !isCallFn && !isReceiverOfCall && !isNonReadTarget) {
            // PY-23 (R7), the same defect as the `contains` fix above and the same
            // construct: `SafeUUID.unknown` in CPython's `uuid.py` is a member read whose
            // LEAF is `unknown`, publishing `uses __init__ -> unknown`. Six such edges
            // across 5,984 corpus files, four of them in `uuid.py`.
            //
            // The qualifier is the receiver when the receiver is a type this file DECLARES,
            // and only then. `SafeUUID.unknown` names a member of a class the analyzer has
            // read, so `SafeUUID.unknown` is the navigable name. `self.unknown` is
            // instance state the analyzer has not seen declared anywhere, and inventing an
            // owner for it would be the fabrication R7 exists to stop — so a reserved leaf
            // under a receiver the analyzer cannot vouch for keeps its bare spelling and is
            // counted by the six-questions instrument instead of being quietly qualified.
            const recv = n.namedChild(0)
            const recvName = recv && recv.type === "identifier" ? recv.text : undefined
            const qualified = recvName && ctx.declaredTypes.has(recvName)
              ? qualifyReservedEndpoint(leaf.text, recvName)
              : leaf.text
            // The relation-level OWNER CHANNEL, published only when the receiver's TYPE IS
            // PROVEN: the implicit `self`/`cls` (the identifier form the enclosing class is the
            // value of), a parameter annotation, or a single `x = Foo(...)` binding. The same
            // boundary as `calls`: a receiver the store cannot type (`table.num_rows`,
            // `self.svc.inner`) carries NO owner, so the store leaves the row to the name
            // strategies rather than binding the member to the wrong class. `ownerEvidence`
            // prices which class of syntax set the key. See `memberOwnerOf` /
            // `collectReceiverTypeHints`.
            const ownerInfo = this.memberOwnerInfo(recvName, cls, ctx, this.nodeLine(leaf) ?? 0, leaf)
            // The read's receiver may itself be an ATTRIBUTE (`self.body.send` as a bare read of
            // `send`, or `self.body.label`): resolve it through the same dataclass-field rule so
            // calls and reads never answer "whose member is this" differently (memberOwnerInfo's
            // whole reason to exist).
            const ownField = ownerInfo === undefined || ownerInfo === null
              ? this.dottedFieldOwnerKey(n.text, ctx, nextClsKey)
              : undefined
            // INDEXED RECEIVER READ (`x = d["k"].label`, `row = self.cache["a"].title`, PY-R5-01):
            // the receiver is a subscript of an annotated container; the read's owner is the
            // value/element type, the same proof a call site uses. Only when both cheaper proofs
            // abstained (ownField and the enclosing-class owner).
            const ownIndexed = ownerInfo === undefined || ownerInfo === null
              ? (() => {
                  if (ownField !== undefined) return undefined
                  const re = this.receiverExpression(n.text)
                  if (re === undefined) return undefined
                  return this.indexedReceiverOwnerFor(re, ctx, nextCls, this.nodeLine(leaf) ?? 0)
                })()
              : undefined
            // THE SAME TWO-SITES RULE FOR THE R5 READER CLASSES (PY-R5-A02/A04/A05): a member READ
            // through a NamedTuple/TypedDict field, a typed-root chained return, or a cast chain
            // must answer exactly what the CALL site answers for the same expression. Each is
            // tried only after the cheaper proofs above abstained, in the same order as `calls`.
            const ownStruct = ownerInfo === undefined || ownerInfo === null
              ? (() => {
                  if (ownField !== undefined || ownIndexed !== undefined) return undefined
                  const re = this.receiverExpression(n.text)
                  if (re === undefined) return undefined
                  return this.typedStructReceiverOwner(re, ctx, this.nodeLine(leaf) ?? 0)
                })()
              : undefined
            const ownChain = ownerInfo === undefined || ownerInfo === null
              ? (() => {
                  if (ownField !== undefined || ownIndexed !== undefined || ownStruct !== undefined) return undefined
                  return this.chainedCallReceiverOwner(n.text, ctx, nextCls, this.nodeLine(leaf) ?? 0)
                })()
              : undefined
            const ownCast = ownerInfo === undefined || ownerInfo === null
              ? (() => {
                  if (ownField !== undefined || ownIndexed !== undefined || ownStruct !== undefined || ownChain !== undefined) return undefined
                  return this.castChainReceiverOwner(n.text, ctx)
                })()
              : undefined
            // `super().member` READ — the same MRO proof the call site uses, so a `uses` row and
            // a `calls` row on one expression can never answer differently about whose member it
            // is. `extractMemberUses` is its own walk with its OWN class chain, which is why the
            // class key is passed explicitly rather than read from `ctx` (the two-sites-disagree
            // defect the field evidence already documented).
            const superRead = ownField === undefined && recv?.type === "call" && nextClsKey !== undefined
              ? (() => {
                  const s = this.superReceiver(recv.text)
                  if (!s.isSuper || !ctx.superMemberOwner) return undefined
                  const ownerName = ctx.superMemberOwner(nextClsKey, leaf.text, s.startClass)
                  return ownerName === undefined ? undefined : { owner: ownerName, evidence: "super" as const }
                })()
              : undefined
            // PY-25 / INCOMING_PY — the read's ROUTE, which is the whole subject of a member
            // read in python: `self.stash` and a bare `stash` are the same leaf and two
            // different facts, and the lane was publishing them identically.
            // `qualified` carries the chain the SOURCE wrote — `self.stash`, `os.path`,
            // `pa.Table`, `table.num_rows` — including when the receiver's type is written
            // down nowhere (`table` is a parameter): the field records the spelling and does
            // not claim the type is known. `reasonCode: member-read` names the same reading
            // `calls` names with its dispatch codes, so a consumer filtering by code sees a
            // read it can follow and a read it cannot as two populations rather than one.
            // Pinned by `python/dispatch-reason-codes` (`self.stash`, `os.path`) and
            // `python/qualified-endpoint-spellings` (`pa.Table` through an alias,
            // `table.num_rows` through a parameter, `rows.num_rows` from another function —
            // the leaf collision is why the endpoint needs a route and not just a name).
            this.pushRel(ctx, inFn ?? cls ?? ctx.moduleName, qualified, ASTEngine.RelationshipType.Uses, 0.9, {
              pythonSpecific: true, isMemberRead: true,
              qualified: n.text,
              reasonCode: "member-read",
              ...(qualified !== leaf.text ? { qualifiedTarget: true, receiver: recvName } : {}),
              ...(ownerInfo ? { owner: ownerInfo.owner, ownerEvidence: ownerInfo.evidence }
                : ownField ? { owner: ownField.owner, ownerEvidence: ownField.evidence }
                : ownIndexed ? { owner: ownIndexed.owner, ownerEvidence: ownIndexed.evidence }
                : ownStruct ? { owner: ownStruct.owner, ownerEvidence: ownStruct.evidence }
                : ownChain ? { owner: ownChain.owner, ownerEvidence: ownChain.evidence }
                : ownCast ? { owner: ownCast.owner, ownerEvidence: ownCast.evidence }
                : superRead ? { owner: superRead.owner, ownerEvidence: superRead.evidence } : {}),
            }, this.nodeLine(leaf))
          }
        }
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) walk(c, nextFn, nextCls, n, parent, nextClsKey)
      }
    }
    walk(rootNode, undefined, undefined, null, null)
  }

  /**
   * M14 — declared-type reference graph. Python type hints: annotated
   * assignments (`x: T`), typed parameters, and return annotations all carry
   * a `type` field node. isinstance(x, T) is the runtime type check. Builtin
   * scalar types (str/int/float/bool/bytes) are excluded from names; unions
   * (T | U), optionals, and generics descend via their children.
   */
  /**
   * WHICH `typing` CALLEE THIS IS — `cast`, `TypeVar`, or undefined — PROVEN FROM THE FILE'S OWN IMPORTS.
   *
   * A project function named `cast` proves nothing about a type argument, and guessing from the
   * spelling is how this lane's false bindings started. Two proven shapes only: the name bound by
   * `from typing import cast` (`bindings.get("cast") === "typing"`), and a namespace alias bound to
   * typing (`import typing as t` → `bindings.get("t") === "typing"`, then `t.cast(...)`).
   * `typing_extensions` re-exports both and is accepted for the same reason the interface rule
   * accepts it: it declares the same object.
   */
  private typingCalleeName(fn: Node | null | undefined, ctx?: PythonContext): "cast" | "TypeVar" | undefined {
    if (!fn || !ctx) return undefined
    const bindings = ctx.moduleImportBindings
    if (!bindings || bindings.size === 0) return undefined
    const fromTyping = (mod: string | undefined): boolean => mod === "typing" || mod === "typing_extensions"
    if (fn.type === "identifier") {
      if (fn.text !== "cast" && fn.text !== "TypeVar") return undefined
      if (!fromTyping(bindings.get(fn.text))) return undefined
      return fn.text === "cast" ? "cast" : "TypeVar"
    }
    if (fn.type === "attribute") {
      const obj = fn.childForFieldName("object") ?? fn.namedChild(0)
      const attr = fn.childForFieldName("attribute") ?? fn.namedChild(fn.namedChildCount - 1)
      if (!obj || !attr || obj.type !== "identifier" || attr.type !== "identifier") return undefined
      if (attr.text !== "cast" && attr.text !== "TypeVar") return undefined
      if (!fromTyping(bindings.get(obj.text))) return undefined
      return attr.text === "cast" ? "cast" : "TypeVar"
    }
    return undefined
  }

  private extractDeclaredTypeRefs(rootNode: Node, relationships: ASTEngine.UniversalRelationship[], phantoms: Set<string>, moduleName: string, functionLocals: Map<string, Set<string>>, ctx?: PythonContext): void {
    const emitted = new Set<string>()
    const PRIMITIVES = new Set(["str", "int", "float", "complex", "bool", "bytes", "object", "None", "Any", "self", "cls"])

    // M59.A7 (#825): nodes, not just names — the edge's line is where the
    // type NAME is written (a wrapped annotation's own line), so the node must
    // survive the collection.
    const collectTypeNodes = (n: Node, out: Node[]): void => {
      // PY-D17 (round 9) — A CLAUSE THE PARSER FLAGGED NAMES NO TYPE.
      //
      // tree-sitter is error-tolerant, and where it fails it still hands back a tree with a
      // plausible SHAPE whose node boundaries do not match the source. Descending that shape
      // publishes names the author never wrote at a type position, and the clearest measured case
      // is a parameter's OWN NAME:
      //
      //     def optional_memoryview(d: double[:], o: Optional[double[:]]): ...
      //     (typed_parameter (identifier "d")
      //        type: (type (generic_type (identifier "double")
      //                     (type_parameter (ERROR)                       <- "[:]"
      //                       (type (constrained_type (type (identifier))  <- "o"  <- THE NEXT PARAM
      //                               (type (generic_type (identifier "Optional") ...))))))))
      //
      // `double[:]` is VALID CPython (an annotation is an arbitrary expression; `double[:]` is a
      // slice) and tree-sitter's python grammar rejects it, so the whole parameter list collapses
      // into ONE `typed_parameter` that swallowed `, o: Optional[...]`. The analyzer read that
      // garbled `constrained_type` and published `references optional_memoryview -> o` — a
      // fabricated edge in which a parameter is claimed to be a type. Reproduced minimally, and it
      // is the same class of defect as PY-D11 (a keyword argument's NAME published as a type) and
      // as the empty-identifier guard above.
      //
      // The rule is uniform and needs no shape enumeration: a type clause that CONTAINS a parser
      // error is not trusted at all. `hasError` is the parser's own verdict on the subtree, so this
      // is a statement about the parse rather than a heuristic about names. The cost is declared:
      // the well-formed-looking `double`/`Optional` inside that same clause are dropped WITH it,
      // because a name read out of a structure the parser got wrong is luck, not reading — and a
      // confidently-wrong edge is worse than an honest NULL.
      if ((n as any).hasError === true) return
      if (n.type === "identifier") {
        // INCOMING_PY: an identifier with NO TEXT names nothing, and an edge endpoint
        // that names nothing is worse than a weak one — it is a row every consumer can
        // count, join and display while pointing at no node. tree-sitter recovers a
        // zero-width identifier wherever the grammar is damaged, and an error-tolerant
        // parse of non-python under a `.py` extension produces those by the hundred:
        // `small SmallInt ::= 17` (ASN.1, `otp/lib/asn1/examples/Int.py`) parses as an
        // assignment AND as a `type` clause holding an empty identifier, which
        // published `references asn2 -> ` — a real relationship row with an empty
        // target. `pushRel`'s `if (!source || !target) return` guard cannot catch it,
        // because this walk builds its rows directly and never goes through it.
        //
        // The honest state is ABSENCE: there is no type name in the source, so there is
        // no reference to publish. Measured over the 679-file INCOMING_PY corpus with
        // the R7 half of `script/m60/python-resolution-census.ts` widened to convict an
        // EMPTY value as well as a placeholder literal.
        if (n.text.length === 0) return
        if (!PRIMITIVES.has(n.text) && !out.some((x) => x.text === n.text)) out.push(n)
        return
      }
      if (n.type === "none" || n.type === "string" || n.type === "concatenated_string") return
      // INCOMING_PY (round 6) — A KEYWORD ARGUMENT'S NAME IS NOT A TYPE.
      //
      // In `read_token: Annotated[str, Field(min_length=1, strict=True, max_length=2048)]` the
      // annotation expression holds a CALL, and this walk used to descend into it and publish
      // `references ... -> min_length`, `-> strict` and `-> max_length` — the keyword NAMES of a
      // validator. Those names are not types and bind to nothing; they were a measured slice of the
      // UNEXPLAINED incoming targets the resolution verdict named (the census's own
      // `unexplainedTargetNames`). The rule that fixes it is the same one `keyword_argument` already
      // teaches everywhere else: the NAME is a parameter label, the VALUE is the expression.
      //
      // The VALUE is still walked, because a real type can live in one — `TypeVar("T", bound=Base)`
      // must keep `Base` — so the fix drops the NAME child and recurses into the value rather than
      // refusing the whole call.
      if (n.type === "keyword_argument") {
        const v = n.childForFieldName("value")
        if (v) collectTypeNodes(v, out)
        return
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) collectTypeNodes(c, out)
      }
    }

    /**
     * INCOMING_PY — the QUALIFIER an annotated type was written with, or nothing.
     *
     * `def f(t: pa.Table)` names the type `Table` and writes the qualifier `pa`. The
     * leaf is the target, which is right; the qualifier is what makes it findable, and
     * it was discarded exactly as `unittest.TestCase` was on `extends` and `pa.Table`
     * was on `uses`. Measured over the 679-file INCOMING_PY corpus before this line,
     * **1,498 `references` edges, 331 (22.1%) resolved in-file, 553 (36.9%) through an
     * import, and 614 (41.0%) to nothing** — the worst in-file ratio of any type the
     * lane emits, and the annotation case is where it is cheapest to fix because the
     * qualifier is a PARENT of the identifier, not a sibling of it.
     *
     * `dotted_name` and `attribute` are the two nodes a qualified type annotation
     * parses as (a parameter annotation gives `attribute`, a `dotted_name` where the
     * grammar emits one), and in both the identifier this collector reaches is the
     * LAST named child — the same leaf convention `callLeafName` and `baseClassLeaf`
     * already use, and for the same reason: `pa.Table` names `Table`. Returns undefined
     * for a bare identifier, which is most annotations and gains nothing by being
     * spelled, and for the RECEIVER identifier of the chain, which is a module alias
     * rather than the type being named.
     */
    const typeQualifier = (n: Node): string | undefined => {
      const p = n.parent
      if (!p || (p.type !== "dotted_name" && p.type !== "attribute")) return undefined
      if (p.namedChildCount === 0) return undefined
      const leaf = p.namedChild(p.namedChildCount - 1)
      if (!leaf || leaf.startIndex !== n.startIndex || leaf.endIndex !== n.endIndex) return undefined
      return p.text
    }

    /**
     * PY-24 — the source is the scope this analyzer's OWN WALK would be in at that node,
     * replayed over the ancestor chain.
     *
     * This used to return the name of the NEAREST enclosing `function_definition`. For a
     * nested def that is a name nothing published: python binds `def inner` inside `def
     * outer` as a LOCAL of `outer`, this analyzer's rule is that a def inside a def is not a
     * symbol, and the main walk therefore attributes a nested body's calls and member reads
     * to the ENCLOSING function. The type-reference walk had its own resolver and did not
     * apply that rule, so the annotation on a nested def's parameter published
     * `references inner -> SomeType` — a source nothing can be traversed from. MEASURED
     * before the fix, through the production path: 18 such edges on python-codesql (2.8% of
     * the type) and 60 on CPython's stdlib (4.8%); the corpus shape is
     * `scripts/regression_test_python.py`, whose `fetch_native`/`fetch_pandas`/`fetch_arrow`
     * are three nested defs inside `test_tpch` all annotating `rel: duckdb.DuckDBPyRelation`.
     * Same defect class as PY-4, which returned the keyword `global` as a scope.
     *
     * The replay is the walk's model, not a new rule: entering a CLASS sets the class and
     * CLEARS the function scope (so a def directly in a class body is a Method of that
     * class, and a def inside a def two levels deep still belongs to the OUTERMOST def on
     * the path); entering a function while one is already open changes nothing.
     * The chain is replayed outermost-first, which is what makes the second rule expressible
     * in one pass. `python/nested-def-reference-source` pins all four shapes — a nested def's
     * parameter, an annotated assignment two defs deep, a module-scope nested def, and a bare
     * module-level annotation — and `python/reference-source-scope-and-reason-codes` pins the
     * two inside a class nested in a function, where the CLASS wins for its own method.
     */
    const resolveSource = (start: Node): string => this.resolveReferenceSource(start, moduleName)

    const emit = (source: string, roots: (Node | null | undefined)[], relType: string): void => {
      for (const r of roots) {
        if (!r) continue
        const nodes: Node[] = []
        collectTypeNodes(r, nodes)
        for (const tn of nodes) {
          const t = tn.text
          const key = `${source}|${t}|${relType}`
          if (emitted.has(key)) continue
          emitted.add(key)
          const qualifier = typeQualifier(tn)
          // PY-D15 / PY-D16 (round 8) — THE POSITION IS NOT ALWAYS THE REASON.
          //
          // `relationshipType` says WHERE the name was written; the code above derived the
          // reason from it and stopped there, so `isinstance(obj, type_or_tuple)` published
          // `references is_safe_attribute -> type_or_tuple` at 0.95 with reasonCode
          // `instanceof-check` — true, and useless: `type_or_tuple` is a WALRUS TARGET of the
          // very condition it appears in, so the runtime type is decided by a dict lookup, and
          // a consumer reading `instanceof-check` has no way to tell it from
          // `isinstance(instance, SomeClass)`. MEASURED over the whole-population verdict before
          // this line: of 389 UNEXPLAINED `references` targets, 232 name a binding of an
          // ENCLOSING FUNCTION (parameters, walrus targets, locals) and 52 name a PEP-695
          // `def f[T]` inline type parameter — 73.0% of the defect axis, one mechanism, and the
          // same fact `calls` already states per edge since PY-D14.
          //
          // The POSITION is not lost: `metadata.relationshipType` still carries it, and it is the
          // field whose whole job that is. The code NARROWS from the position to the binding
          // whenever the binding is the reason the target cannot resolve, which is exactly what
          // M14 §4 asks a reason code to say.
          const bindingReason = this.dynamicTypeBindingReason(tn, t, functionLocals)
          relationships.push({
            source,
            target: t,
            type: ASTEngine.RelationshipType.References,
            confidence: 0.95,
            ...(this.nodeLine(tn) ? { line_number: this.nodeLine(tn)! } : {}),
            // INCOMING_PY / M14 §4: `relationshipType` already said WHICH annotation
            // position the name was written in, and it is exactly the reason the edge is
            // at 0.95 rather than 1.0 — an annotation is a claim by the author about a
            // type, and a claim is not a declaration. Measured over the 679-file corpus
            // before this line: 1,498 `references` edges at 0.95, 0 with a reason code.
            // `reasonCode` mirrors the position so the code is queryable on its own,
            // and the two can never drift because they are set from one variable.
            //
            // `qualified` is the qualifier the annotation was written with (`pa.Table`),
            // when it had one — same field, same meaning and same reason as `extends`'
            // and `uses`'. It goes INSIDE metadata, which is where the other three put
            // it: `calls` has carried `metadata.qualified` since PY-11, and a field
            // that lives at the top level on one type and in metadata on another is two
            // fields with one name, which is a consumer bug waiting to happen.
            metadata: {
              relationshipType: relType,
              reasonCode: bindingReason ?? PY_REFERENCE_REASON[relType] ?? "declared-type",
              ...(qualifier ? { qualified: qualifier } : {}),
            },
          })
        }
      }
    }

    const typeClauseOf = (n: Node): Node | null => {
      // Newer tree-sitter-python wraps annotations in a `type` node; some
      // versions expose it as a field. Handle both shapes.
      const f = n.childForFieldName?.("type")
      if (f) return f
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c && c.type === "type") return c
      }
      return null
    }

    const walk = (n: Node): void => {
      // #748: no type reference is derived from a shadowed definition's body —
      // the oracle's flat walk skips the same subtree, so both sides agree.
      if (this.isPhantom(n, phantoms)) return
      switch (n.type) {
        case "assignment": {
          emit(resolveSource(n), [typeClauseOf(n)], "declared_type")
          break
        }
        case "typed_parameter":
        case "typed_default_parameter": {
          emit(resolveSource(n), [typeClauseOf(n)], "declared_type")
          break
        }
        case "function_definition": {
          emit(resolveSource(n), [typeClauseOf(n)], "return_type")
          break
        }
        case "type_alias_statement": {
          // PY-D45 — A PEP 695 ALIAS NAMES A TYPE IN ITS VALUE, AND NOTHING READ IT.
          //
          // `type Vec = list[Payload]` publishes the symbol `Vec` (kind `type`) and, before this
          // branch, NO relationship at all: measured on the corpus, 15 aliases in 4 files, and the
          // classes they name read as unused because the only place naming them was this value.
          //
          // THE STATEMENT HAS TWO `type` CHILDREN AND THEY MEAN OPPOSITE THINGS: the first is the
          // ALIAS NAME being declared (`Vec`), the second is the VALUE. `typeClauseOf` returns the
          // FIRST, which here would publish a class referencing its own alias — the exact fabrication
          // the class-header rule exists to stop — so the value is read as the LAST `type` child and
          // the name is never walked as a reference.
          let value: Node | null = null
          for (let i = n.namedChildCount - 1; i >= 0; i--) {
            const c = n.namedChild(i)
            if (c && c.type === "type") { value = c; break }
          }
          if (value) emit(resolveSource(n), [value], "type_alias_value")
          break
        }
        case "call": {
          // isinstance(x, T) / issubclass(a, B): second positional argument
          // names a type.
          const fn = n.childForFieldName?.("function")
          if (fn && (fn.text === "isinstance" || fn.text === "issubclass")) {
            const args = n.childForFieldName?.("arguments")
            if (args && args.namedChildCount >= 2) emit(resolveSource(n), [args.namedChild(args.namedChildCount - 1)], "instanceof_check")
          }
          // ── PY-D44: THE TWO CALL POSITIONS THAT NAME A TYPE ─────────────────────────
          //
          // `cast(Foo, x)` and `TypeVar("T", bound=Foo)` write a type as an ARGUMENT, so the
          // annotation walk never sees it: measured on the whole corpus, **1,103 `cast(` calls of
          // which 302 name a bare non-primitive identifier**, and 332 `TypeVar(` calls — every one
          // of them produced no `references` edge at all. A graph consumer asking "what types does
          // this module name" was blind to a third of its casts.
          //
          // IT IS NOT FIRE-AND-FORGET ON ANY CALL NAMED `cast`. Both callees must be proven to come
          // from `typing`: the name bound by `from typing import cast`, or a namespace alias bound to
          // `typing` (`import typing as t` → `t.cast`). A project function called `cast` proves
          // nothing, and guessing from the spelling is how `@property`-style false bindings start.
          //
          // THE ARGUMENT READ IS NARROW BY CONSTRUCTION: the first positional of `cast`, and the
          // `bound=` VALUE plus every positional AFTER the TypeVar's own name (its constraints, which
          // are types too). Everything else is left alone, and the collector refuses string forms
          // (`cast("Foo", x)`) and primitives exactly as it does in an annotation.
          const callee = this.typingCalleeName(fn, ctx)
          if (callee !== undefined) {
            const args = n.childForFieldName?.("arguments")
            if (args) {
              if (callee === "cast") {
                const first = args.namedChild(0)
                if (first && first.type !== "keyword_argument") emit(resolveSource(n), [first], "cast_type")
              } else {
                for (let i = 0; i < args.namedChildCount; i++) {
                  const a = args.namedChild(i)
                  if (!a) continue
                  if (a.type === "keyword_argument") {
                    const label = a.childForFieldName?.( "name") ?? a.namedChild(0)
                    const value = a.childForFieldName?.( "value") ?? a.namedChild(a.namedChildCount - 1)
                    if (label?.text === "bound" && value) emit(resolveSource(n), [value], "typevar_bound")
                    continue
                  }
                  // positional 0 is the TypeVar's own NAME (a string) — skipped by the collector;
                  // positionals 1.. are CONSTRAINTS, which are types.
                  if (i > 0) emit(resolveSource(n), [a], "typevar_bound")
                }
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

  private extractOverrideRelationships(ctx: PythonContext, context?: ASTEngine.AnalyzeContext) {
    const byName = new Map<string, ASTEngine.UniversalSymbol[]>()
    for (const s of ctx.symbols) {
      const list = byName.get(s.name) ?? []
      list.push(s)
      byName.set(s.name, list)
    }
    // PY-8. ALL bases, in declaration order — not just the leftmost.
    //
    // Python's rule is "the first base in MRO order that actually DECLARES the name",
    // and keeping only the first base is a different rule. It looks equivalent until a
    // multi-base class inherits a name from a LATER base, which is ordinary Python:
    //
    //     class Requirement(_ComputedReqKindsMixin, RequirementNamedTuple):
    //         def __new__(cls, *args, **kwargs): ...
    //
    // `_ComputedReqKindsMixin` declares `__init__` and no `__new__`;
    // `RequirementNamedTuple` is a NamedTuple and so necessarily has `__new__`. This
    // analyzer emitted `Requirement.__new__ -> _ComputedReqKindsMixin.__new__` at 0.5 —
    // naming a method that class does not have — and never considered the base that
    // does, because it is not leftmost.
    //
    // The distinction that makes the old rule defensible in principle — the leftmost
    // base is the most-derived ancestor — is exactly what makes it wrong here: a more-
    // derived ancestor that does not define the name contributes nothing, and the name
    // is inherited from further left in the MRO than the class itself.
    //
    // So: walk the bases in order, take the first that declares the method, and emit
    // ONE verified edge to it. Guess only when NO base declares it, and then guess the
    // leftmost, because the leftmost is the best candidate for where an unseen method
    // would live.
    const basesByClass = new Map<string, string[]>()
    for (const r of ctx.relationships) {
      if (r.type === ASTEngine.RelationshipType.Extends && r.source && r.target) {
        const list = basesByClass.get(r.source)
        if (list) {
          if (!list.includes(r.target)) list.push(r.target)
        } else {
          basesByClass.set(r.source, [r.target])
        }
      }
    }
    // Every class name declared in this file. A base NOT in here is one this analyzer
    // has never read, which is the distinction the guess below turns on.
    const declaredClasses = new Set<string>()
    for (const s of ctx.symbols) {
      // REVIEW 2026-12-26 (PY-R-011): an ENUM declared in this file is a class this
      // analyzer HAS read. The set held only SymbolKind.Class, so `class Sub(MyEnum)`
      // with an in-file `class MyEnum(Enum)` fell into the "base never read" tier and
      // published a 0.5 first-parent-guess override for a method the enum does not
      // declare — a guess about a body the file fully read. Declared means declared.
      if ((s.kind === ASTEngine.SymbolKind.Class || s.kind === ASTEngine.SymbolKind.Enum) && s.name) {
        declaredClasses.add(s.name)
      }
    }
    // PERL-MR15. This read `(ctx as any)._overrideCompanion`, a channel nothing
    // populates: the engine puts the companion on `AnalyzeContext.overrideCompanion`
    // and the pass repopulates it on re-analysis, so the Python rule ran with no
    // companion at all and every cross-file base stayed a guess.
    const overrideCompanion = ctx.overrideCompanion
    // ── PY-R7-A01 — THE PROJECT-INDEX PROOF FOR CROSS-FILE BASES (PY-R-027) ──────────────────
    //
    // At the R6 head the `overrides` guess tier stood at 3,972 guesses on sqlalchemy (682
    // verified, 3,972 at 0.5 `first-parent-guess`; ~2% historically confirmed). The tier exists
    // because a base in another module was "unread". That was true for a per-file parse and is
    // NOT true when the run carries a COMPLETE project index: `typeKinds`/`typeMembers`/
    // `typeBases` (PYTHON_DECLARATION_SPEC has a base resolver, so the closure is
    // inheritance-closed) were built from the same admitted files.
    //
    // Measured on sqlalchemy at the R7 head with the complete index: of the 3,972 guesses,
    //   943 bases PROVABLY DECLARE the method   -> a verified 0.95 proof
    // 1,829 bases PROVABLY DO NOT declare it    -> no edge (a base we have read cannot be
    //                                               overridden; the same rule the in-file base
    //                                               follows)
    // 1,200 bases cannot be decided (not in the index, an ambiguous name, or an ancestor the
    //       index cannot resolve)              -> the 0.5 guess stays, as the family contract
    //                                               says it should where the question is open.
    //
    // FAIL-CLOSED: without a COMPLETE index (`complete === true`) and the four maps this is the
    // no-op the fixture/differential arms see, byte-identical. A base name declared more than once
    // in the project is AMBIGUOUS and treated as unknown (no proof in either direction); a base
    // the index does not know as a class is unknown (external); an ancestor with unresolved
    // bases makes the closure unknown. `object` is left to the OBJECT_MEMBERS rule below.
    const pIndex = context?.projectIndex
    const pIndexReady = pIndex?.complete === true &&
      typeof pIndex.typeKinds?.get === "function" &&
      typeof pIndex.typeMembers?.get === "function" &&
      typeof pIndex.typeBases?.get === "function" &&
      typeof pIndex.symbolCounts?.get === "function"
    type IndexClosure = { members: Set<string>; unknown: number }
    const indexClosureCache = new Map<string, IndexClosure>()
    const indexClosure = (name: string, seen: Set<string>): IndexClosure => {
      const cached = indexClosureCache.get(name)
      if (cached) return cached
      if (!pIndexReady || seen.has(name)) return { members: new Set(), unknown: seen.has(name) ? 0 : 1 }
      seen.add(name)
      // A name the project declares more than once identifies no single class -> unknown.
      const count = pIndex.symbolCounts.get(name) ?? 0
      if (count !== 1 || pIndex.typeKinds.get(name) === undefined) {
        const r = { members: new Set<string>(), unknown: 1 }
        indexClosureCache.set(name, r)
        return r
      }
      const out = new Set<string>()
      for (const m of pIndex.typeMembers.get(name) ?? []) out.add(m)
      let unknown = 0
      for (const b of pIndex.typeBases.get(name) ?? []) {
        const c = indexClosure(b, new Set(seen))
        for (const m of c.members) out.add(m)
        unknown += c.unknown
      }
      const r = { members: out, unknown }
      indexClosureCache.set(name, r)
      return r
    }
    /** "declares" | "absent" | "unknown" for a cross-file base AND a member. Only a complete
     *  index with a fully resolved, unambiguous closure may decide either way. */
    const indexProof = (base: string, member: string): "declares" | "absent" | "unknown" => {
      if (!pIndexReady) return "unknown"
      // An in-file class of the same name is the in-file rule's business, never the index's.
      if (declaredClasses.has(base)) return "unknown"
      if (base === "object") return "unknown"
      const c = indexClosure(base, new Set())
      if (c.unknown > 0) return "unknown"
      return c.members.has(member) ? "declares" : "absent"
    }
    // (The companion tier is read inline where the MRO walk asks `declaring` — see the
    // `overrideCompanion?.get(b)?.has(s.name)` clause there and the `firstUnread` check below.
    // A second `baseDeclares` predicate used to sit here and was never called; deleted rather
    // than left reading as if it still decided anything (PY-R-016).)
    // REVIEW 2026-12-26 (PY-R-002): ONE override edge per (owner class, method name).
    // A declaration chain — `@overload` stubs plus their implementation, or a property
    // getter/setter pair — publishes one symbol per declaration (kept on purpose, they
    // are real declarations), but the override FACT is about the name: every stub emits
    // the same `overrides Owner.name -> name` edge against the same base, so a 2-stub
    // chain produced 3 identical edges (sqlalchemy `sqltypes.Numeric.__init__` lines
    // 613/622/630; oracle truth = 1; 22 multiplicity disagreements on the lib corpus).
    // The first declaration in document order emits the edge; the later chain members
    // still publish their symbols, containment and body edges.
    const emittedOverride = new Set<string>()
    for (const s of ctx.symbols) {
      if (s.kind === ASTEngine.SymbolKind.Method && s.ownerName) {
        const overrideKey = `${s.ownerClassKey ?? s.ownerName}\u0000${s.name}`
        if (emittedOverride.has(overrideKey)) continue
        // The bases of THIS class DECLARATION. `basesByClass` is name-keyed and merges every
        // same-named class in the file, which is how a `class C` extending nothing ended up
        // publishing overrides to the bases of an unrelated `class C(Base)` — CPython's own
        // `ast` reports `bases: None` for that class, and the lane claimed it overrode a
        // method it does not inherit. The name-keyed table is kept as the fallback for a
        // method whose owner declaration was not recorded, so the resolution degrades to the
        // old behaviour rather than to nothing.
        const raw =
          (s.ownerClassKey ? ctx.basesByClassKey.get(s.ownerClassKey) : undefined) ??
          basesByClass.get(s.ownerName)
        // A base that spells the class's OWN name is the #299 rebind case — `class
        // ArgumentParser(ArgumentParser)` shadows an IMPORT of the same name — and it must
        // not become an override target either. It was already excluded from the `extends`
        // EDGE (the leaf is still recorded in `baseClasses` metadata, so nothing is lost),
        // and reading overrides from that same metadata without re-applying the exclusion
        // made every such class publish `C.m -> C.m`: a class overriding itself, which is not
        // a thing a class can do. The exclusion belongs to both derivations, not one of them.
        // A base the SOURCE spelled QUALIFIED is a class this file has not read, and it stays
        // one however a local class is named. `class Other(unittest.TestCase)` does not inherit
        // from a local `class TestCase` — both independently inherit `unittest.TestCase` — and
        // binding the override to the local namesake asserts an inheritance that does not
        // exist. The `extends` EDGE still publishes the leaf, because a leaf is the declared
        // spelling of the base; what cannot be right is treating that leaf as proof the file
        // has read the base and knows its methods.
        //
        // This is the fifth defect the independent oracle found, and the smallest repro in the
        // set — six lines, no corpus, no Cython:
        //
        //     import unittest
        //     class TestCase:  def test_init_var(self): ...
        //     class Other(unittest.TestCase):  def test_init_var(self): ...
        //
        // published `overrides Other.test_init_var -> TestCase.test_init_var`. The oracle
        // already refused that binding — `qualifiedBases.has(b)` — which is why it showed up as
        // four unexplained edges concentrated in `test_dataclasses.py`, where a dozen test
        // classes each inherit `unittest.TestCase` beside a local class of that name.
        const declaredQualified = s.ownerClassKey
          ? (ctx.qualifiedBasesByClassKey.get(s.ownerClassKey) ?? [])
          : []
        const bases = raw?.filter((b) => b !== s.ownerName && !declaredQualified.includes(b))
        if (!bases || bases.length === 0) continue
        // MRO order: the first base that DECLARES THIS NAME AS A METHOD owns the override.
        //
        // "AS A METHOD" is the fourth genuine analyzer defect the independent oracle found,
        // and the most damaging shape of the four, because it FABRICATES an edge *and* marks
        // it verified. The check was `some(bm => bm.ownerName === b)` — any symbol with that
        // name and owner — and a class VARIABLE satisfies it:
        //
        //     class Base:
        //         attr = None            # a class variable, not a method
        //     class Derived(Base):
        //         def attr(self): ...    # a method
        //
        // published `overrides Derived.attr -> Base.attr` at **0.95 with no reasonCode**, which
        // reads as a verified fact and is not one: there is no method to override. CPython's
        // own `ast` on that pair reports `attr(var)` for `Base` and `attr(def)` for `Derived`,
        // and the two are different kinds of member — python's `Base.attr` is the value `None`.
        //
        // The corpus makes this common rather than exotic. Cython classes declare their state
        // at class level, so `Cython/Compiler/Nodes.py` has `code_object = None` in
        // `FuncDefNode` at L1996 and a `code_object` property in `CFuncDefNode` — which is how
        // this surfaced, as 20 fabricated verified edges concentrated in one file.
        const ownerLine = s.ownerClassKey
          ? Number(s.ownerClassKey.slice(s.ownerClassKey.lastIndexOf("@") + 1))
          : 0
        const exactBaseKey = (base: string): string | undefined => {
          let best: { key: string; line: number } | undefined
          for (const key of ctx.basesByClassKey.keys()) {
            const at = key.lastIndexOf("@")
            if (at < 0 || key.slice(0, at) !== base) continue
            const line = Number(key.slice(at + 1))
            if (!Number.isFinite(line) || (ownerLine > 0 && line >= ownerLine)) continue
            if (!best || line > best.line) best = { key, line }
          }
          return best?.key
        }
        const declaring = bases.find((b) => {
          const baseKey = exactBaseKey(b)
          const inFile = byName.get(s.name)?.some(
            (bm) => bm.ownerName === b &&
              bm.ownerClassKey === baseKey &&
              bm.kind === ASTEngine.SymbolKind.Method,
          ) ?? false
          if (inFile || !!overrideCompanion?.get(b)?.has(s.name)) return true
          // PY-R7-A01: a COMPLETE project index that resolves the base's closure and finds the
          // method declared proves the override as squarely as the in-file read does.
          return indexProof(b, s.name) === "declares"
        })
        if (declaring) {
          // INCOMING_PY / M14 §4: 0.95 is below 1.0, so this edge owes a reason code
          // like every other one, and the reason it carries is the strongest claim the
          // lane makes: the target is not a guess about a module it has not read, it is
          // the first base in MRO order that DECLARES this method — a fact about code
          // in front of it. Measured over the 679-file INCOMING_PY corpus before this
          // line: 670 `overrides` edges below 1.0 and 81 of them (the verified tier)
          // carried no reason code, so a consumer could not tell a verified MRO edge
          // from the `first-parent-guess` tier except by reading the confidence.
          emittedOverride.add(overrideKey)
          this.pushRel(ctx, `${s.ownerName}.${s.name}`, s.name, ASTEngine.RelationshipType.Overrides, 0.95, { reasonCode: "mro-base-declares-method" }, s.range?.startLine)
          continue
        }
        // `object.__init__` is the one external override that is a FACT and not a
        // guess: every class in Python inherits it, so a class defining `__init__`
        // overrides `object.__init__` whatever its bases say. Emitted at the same
        // confidence as a verified edge because it is the same kind of claim — read from
        // the language, not inferred across a module boundary. It is 27 of the 1,190
        // guesses the oracle confirmed, so it is the part worth keeping.
        if (s.name === "__init__" && bases.includes("object")) {
          emittedOverride.add(overrideKey)
          this.pushRel(ctx, `${s.ownerName}.__init__`, "__init__", ASTEngine.RelationshipType.Overrides, 0.95, { reasonCode: "object-init-universal" }, s.range?.startLine)
        }
        // No base declares it, so this is a guess. Guess the best candidate — and the
        // best candidate is NOT always the leftmost.
        //
        // A base that is declared in THIS file and lacks the name is evidence of
        // absence: we have read it. A base that is external is merely unknown. Guessing
        // a base we have just ruled out names the one class we KNOW does not have the
        // method, which is the worst possible guess — and it is what the leftmost rule
        // did for `class Requirement(_ComputedReqKindsMixin, RequirementNamedTuple)`,
        // where the mixin was read and found to have `__init__` but no `__new__`, and
        // the NamedTuple that necessarily has `__new__` was never named.
        //
        // This is the change that matters most in this method, and the measurement that
        // forced it: the guess was 98% WRONG. Over 400 corpus files the unconditional
        // version emitted 1,313 override edges the tree contradicts against 27 it
        // confirms — and those 1,313 were overwhelmingly bases this analyzer had
        // ALREADY READ and found lacking.
        //
        // A base declared IN THIS FILE that lacks the name is not a candidate at all: we
        // read its body, it does not define the method, so the subclass is not
        // overriding anything. An edge emitted anyway is not honest suspicion — it is a
        // false statement carrying a confidence label, and at 1,313 rows it is 1.3% of
        // this lane's relationships.
        //
        // The rule is therefore: a verified edge to the first base that DECLARES the
        // name; a 0.5 guess ONLY to a base this file never read, where the question is
        // genuinely open; and NO edge when every base is in-file and none declares the
        // name. That last case is not a gap — the tree says the method is new rather
        // than overriding, and emitting nothing is what the tree says.
        //
        // The 0.5 and the reasonCode stay, because where a guess is still permitted it
        // should still be answerable. Making it answerable is not the same as making it
        // right, and this measurement is the difference.
        // PY-7, CORRECTED AFTER BEING MEASURED. An earlier pass in this review removed
        // the first-parent guess outright on the strength of the measurement below, and
        // that was wrong — not about the number, but about whose decision it was.
        //
        // THE MEASUREMENT, which stands:
        //   over 400 pinned corpus files the guess emitted 1,163 override edges the block
        //   grammar CONTRADICTS, against 27 it confirms. 98% wrong.
        //
        // WHY THE REMOVAL WAS REVERTED: this is not a python decision. `external-override`
        // is a CROSS-LANE family contract — javascript, ruby and python each carry the
        // fixture, and the completeness spec states the three tiers together for
        // php/ruby/python/js/perl/java/swift: verified in-file, then companion-index, then
        // a 0.5 first-parent guess marked `inferred` and counted as heuristic. Deleting a
        // family's contract in one lane because that lane measured its bottom tier at 2%
        // is precisely the unilateral move a shared contract exists to prevent. So the
        // measurement is KEPT and the conclusion it supports is about the CONTRACT: tier 2
        // is the one that is missing, and that is the finding.
        //
        //   The fixture this lane pins says the companion index "is never populated in
        //   production". So tier 2 is dead, tier 3 absorbs 100% of external overrides, and
        //   a tier designed as a last resort is doing all the work. The fix is not to
        //   delete tier 3 — it is to implement tier 2 so that tier 3 becomes rare by
        //   construction. That is a real piece of work and it is owed.
        //
        // WHAT SURVIVES from the removed pass, because it is correct under the contract
        // as written: an in-file base that lacks the name is not a candidate at all. We
        // have read its body, so the subclass is not overriding anything — and the
        // contract's tiers put that case nowhere, since it is not an "external base".
        // Measured: 150 refuted edges removed, every one of that shape.
        //
        // So the guess is restored, narrowed to bases this file never read, which is
        // where the question is genuinely open and where the family's 0.5 tier belongs.
        // ONE guess, from the FIRST base this file never read — which is what the
        // family's "first-parent guess" means, and narrowing it from "every base" to
        // "the first unreadable one" is the only change to the tier's scope. A class with
        // three external bases gets one guessed override, not three: the contract's claim
        // is about the MRO's first candidate, and three edges would be three claims.
        // PY-33: the one guess this lane can CHECK is the one it must not make when the
        // answer is already known. `object` is the closed root — `dir(object)` is 23 names
        // and every class inherits them — so guessing `object.<name>` for a name object does
        // not declare is not honest suspicion, it is a false statement at 0.5. See
        // OBJECT_MEMBERS for the measurement and for the two boundaries this refusal keeps:
        // a name object DOES declare still gets its 0.5 guess, and every other unreadable
        // base is untouched.
        // PY-R7-A01: the guess candidate is the FIRST base this file never read, as the contract
        // says. A base the project index RESOLVES and proves does NOT declare the method is one
        // we HAVE read (through the index) and found lacking — so the guess is SUPPRESSED, not
        // moved to the next unread base. Moving on would fabricate an edge against a base the
        // source's MRO never pointed at; `companion-index/comp-child` pins exactly that
        // (`Redirect(Mixin, SecondUnknown).__init__`: Mixin is resolved and lacks `__init__`, so
        // there is NO edge, not a guess against SecondUnknown).
        const firstUnread = bases.find((b) => !declaredClasses.has(b))
        const objectGuessIsFalse = firstUnread === "object" && !OBJECT_MEMBERS.has(s.name)
        const indexSaysAbsent = firstUnread !== undefined && indexProof(firstUnread, s.name) === "absent"
        if (firstUnread !== undefined && !overrideCompanion?.has(firstUnread) && !objectGuessIsFalse && !indexSaysAbsent) {
          emittedOverride.add(overrideKey)
          this.pushRel(ctx, `${s.ownerName}.${s.name}`, s.name, ASTEngine.RelationshipType.Overrides, 0.5, { reasonCode: "first-parent-guess" }, s.range?.startLine)
        }
        // (The duplicate 60-line rationale that used to follow here, and the
        //  "PY-7, resolved by measurement. The first-parent guess is GONE" block
        //  that contradicted it, were removed 2026-10-05. Two comments in one
        //  method disagreed with each other AND with the three lines of live code
        //  above: one said the guess was restored and narrowed to the first
        //  unreadable base, the other said it was gone and that emitting nothing was
        //  the honest count. The code above is the first-parent guess, still emitted
        //  at 0.5 with reasonCode "first-parent-guess", because it is a CROSS-LANE
        //  family contract (M37.10, pinned for php/ruby/python/js/perl/java/swift)
        //  and python does not remove one lane's copy of it unilaterally. The
        //  reasoning that still holds is kept immediately above; what was removed is
        //  the copy that said the opposite, and a copy of that copy.)
        continue
      }
    }
  }

  // ========================================================================
  // CORE UTILITIES (regex-free)
  // ========================================================================

  /**
   * The relation-level OWNER of a member-position edge, or `undefined`.
   *
   * PHPD42's lever, ported to this lane. The store's `resolveMemberTargetsByOwner`
   * (`src/ast/member-owner-resolution.ts`) resolves a member target THROUGH the class that
   * declares it and that class's `super_types` ancestors, instead of binding the bare member
   * name by the insert-time ranking that picks the alphabetically-first `s.id` among every
   * same-named declaration in the project. That ranking is not a fact about python — `render`
   * is a method on many classes at once — and the owner channel is the one signal that turns
   * "which of N" into "the class the receiver actually is".
   *
   * The key is published ONLY when the receiver is EXACTLY the implicit first parameter, spelled
   * `self` or `cls` — the lane's own convention, and the same spelling its `dispatch-on-parameter`
   * reason code already trusts. The exclusion is the whole point of the helper and it is not
   * cosmetic: `self.store.save` names `save` on the VALUE of `self.store`, whose type this parse
   * does not know, so labelling it with the enclosing class would let the store resolve `save` to
   * a method of the OUTER class — a confident wrong edge, which is the failure the owner channel
   * exists to remove. One dot, receiver `self`/`cls`, or no owner.
   *
   * The key is OMITTED rather than set to `undefined`/`null`, so a consumer can test presence and
   * a fixture's `meta.owner: null` ("this edge must NOT carry an owner") is a real assertion about
   * the absent case rather than a vacuous one — the same contract php's `withMemberOwner` states.
   */
  /**
   * PY-R4-03 — THE CHAINED-CALL RECEIVER: `Svc.create().send()` / `make_widget().render()`.
   *
   * `fullCallee` is the whole chain text (a call's function child); the member is after the
   * LAST top-level dot, and the receiver is everything before it. When that receiver ends in
   * `)` it is a CALL, whose callee's written return annotation names the member's owner —
   * `def create(cls) -> Payload` makes `Svc.create()` a Payload, so `send` is Payload's
   * member. Refused unless the receiver text is a single call followed by nothing (balanced
   * parentheses, no expression operators at depth 0): a `foo(x).bar(baz).m()` chain's text
   * does not parse as one simple callee and is left unowned, which is the safe direction.
   */
  private chainedCallReceiverOwner(
    fullCallee: string,
    ctx: PythonContext,
    enclosingClass: string | undefined,
    line: number,
  ): { owner: string; evidence: "return-annotation" } | undefined {
    const owners = ctx.returnAnnotationOwner
    if (!owners || owners.size === 0) return undefined
    // Last top-level dot (outside call parens/subscripts) separates the member from the receiver.
    let depth = 0
    let lastDot = -1
    for (let i = 0; i < fullCallee.length; i++) {
      const ch = fullCallee[i]
      if (ch === "(" || ch === "[" || ch === "{") depth++
      else if (ch === ")" || ch === "]" || ch === "}") depth--
      else if (ch === "." && depth === 0) lastDot = i
    }
    if (lastDot <= 0) return undefined
    const recv = fullCallee.slice(0, lastDot).trim()
    if (!recv.endsWith(")")) return undefined
    const open = recv.indexOf("(")
    if (open <= 0) return undefined
    const callee = recv.slice(0, open).trim()
    // The receiver must be ONE call: `callee(...)` with nothing after the matching `)`.
    let d = 0
    let closeAt = -1
    for (let i = open; i < recv.length; i++) {
      if (recv[i] === "(") d++
      else if (recv[i] === ")") { d--; if (d === 0) { closeAt = i; break } }
    }
    if (closeAt !== recv.length - 1) return undefined
    // `callee` must be a plain dotted chain of identifiers (`create`, `Svc.create`,
    // `self.create`, `cls.create`) — a nested call or operator is left unowned.
    // Char scan (the analyzer is regex-free): a plain dotted chain of identifiers only.
    if (!isPyDottedChain(callee)) return undefined
    const dot = callee.lastIndexOf(".")
    let key: string | undefined
    if (dot >= 0) {
      const root = callee.slice(0, dot)
      const leaf = callee.slice(dot + 1)
      if ((root === "self" || root === "cls") && enclosingClass) key = `${enclosingClass}.${leaf}`
      else if (!root.includes(".") && ctx.declaredTypes.has(root)) key = `${root}.${leaf}`
      else if (!root.includes(".") && ctx.receiverTypeOwner) {
        // PY-R5-A04: the receiver ROOT is a typed local/parameter (`ctor: Factory` ->
        // `ctor.create().render()`). The root's proven type names the class whose `create`
        // return annotation types the chain — the same `receiverTypeOwner` map that types
        // `v = ctor.build()`. Only when the root has a proven class-like type.
        const recvOwner = ctx.receiverTypeOwner(root, line)?.owner
        if (recvOwner !== undefined) key = `${recvOwner}.${leaf}`
      }
    } else {
      key = callee
    }
    if (key === undefined) return undefined
    const owner = owners.get(key)
    return owner ? { owner, evidence: "return-annotation" } : undefined
  }

  /**
   * PY-R5-A05 — `typing.cast(Widget, raw).render()`: the receiver of the member is the VALUE
   * `cast(...)` returns, and its type is the first argument of the cast. The callee must be
   * PROVEN to be typing's `cast` from the file's own import binding (`ctx.moduleImportBindings`
   * — the same proof `typingCalleeName` uses for the type-reference walk, mirrored here for the
   * call-chain shape because this reader works on TEXT, not the node tree). The type argument
   * must be ONE in-file class-like name — a forward-ref string is read too — and the cast must
   * be the whole receiver (no nested call after it).
   */
  private castChainReceiverOwner(
    fullCallee: string,
    ctx: PythonContext,
  ): { owner: string; evidence: "annotation" } | undefined {
    let depth = 0
    let lastDot = -1
    for (let i = 0; i < fullCallee.length; i++) {
      const ch = fullCallee[i]
      if (ch === "(" || ch === "[" || ch === "{") depth++
      else if (ch === ")" || ch === "]" || ch === "}") depth--
      else if (ch === "." && depth === 0) lastDot = i
    }
    if (lastDot <= 0) return undefined
    const recv = fullCallee.slice(0, lastDot).trim()
    if (!recv.endsWith(")")) return undefined
    const open = recv.indexOf("(")
    if (open <= 0) return undefined
    // The receiver must be exactly `callee(...)` with nothing after the matching `)`.
    let d = 0
    let closeAt = -1
    for (let i = open; i < recv.length; i++) {
      if (recv[i] === "(") d++
      else if (recv[i] === ")") { d--; if (d === 0) { closeAt = i; break } }
    }
    if (closeAt !== recv.length - 1) return undefined
    const callee = recv.slice(0, open).trim()
    // The callee is `cast` or `typing.cast` — a plain dotted chain; the root binding must be
    // `typing`/`typing_extensions` for the qualified form, or the name bound by a `from typing
    // import cast` for the bare form.
    let isCast = false
    if (callee === "cast") {
      const spec = ctx.moduleImportBindings.get("cast")
      isCast = spec === "typing" || spec === "typing_extensions"
    } else if (callee.endsWith(".cast")) {
      const root = callee.slice(0, callee.length - ".cast".length)
      if (!isPyIdentifier(root)) return undefined
      const spec = ctx.moduleImportBindings.get(root)
      isCast = spec === "typing" || spec === "typing_extensions"
    }
    if (!isCast) return undefined
    const inner = recv.slice(open + 1, recv.length - 1).trim()
    if (inner.length === 0) return undefined
    // The first argument: up to the first top-level comma (a cast may pass a `type` and value).
    let cdepth = 0
    let comma = -1
    for (let i = 0; i < inner.length; i++) {
      const ch = inner[i]
      if (ch === "(" || ch === "[" || ch === "{") cdepth++
      else if (ch === ")" || ch === "]" || ch === "}") cdepth--
      else if (ch === "," && cdepth === 0) { comma = i; break }
    }
    if (comma < 0) return undefined
    let typeText = inner.slice(0, comma).trim()
    // Forward-ref spelling: `cast("Widget", raw)` / `cast('Widget', raw)`.
    const unquoted = pyStringLiteralContent(typeText)
    if (unquoted !== null) typeText = unquoted.trim()
    if (!isPyIdentifier(typeText)) return undefined
    if (!ctx.declaredTypes.has(typeText)) return undefined
    return { owner: typeText, evidence: "annotation" }
  }

  /**
   * PY-R5-01 — THE RECEIVER EXPRESSION OF A MEMBER ATTRIBUTE TEXT (`self.cache["a"].render` ->
   * `self.cache["a"]`). The member is after the LAST top-level dot (dots inside `()`/`[]`/`{}`
   * do not split); a text with no dot, or an empty receiver, answers undefined. Regex-free char
   * scan.
   */
  private receiverExpression(fullText: string): string | undefined {
    let depth = 0
    let lastDot = -1
    for (let i = 0; i < fullText.length; i++) {
      const ch = fullText[i]
      if (ch === "(" || ch === "[" || ch === "{") depth++
      else if (ch === ")" || ch === "]" || ch === "}") depth--
      else if (ch === "." && depth === 0) lastDot = i
    }
    if (lastDot <= 0) return undefined
    const recv = fullText.slice(0, lastDot).trim()
    return recv.length > 0 ? recv : undefined
  }

  /**
   * PY-R5-01 — THE BASE NAME OF A ONE-LEVEL SUBSCRIPT RECEIVER, or undefined.
   *
   * `d["k"]` -> `d`; `xs[0]` -> `xs`; `self.cache["a"]` -> `self.cache`; `cls.registry[k]` ->
   * `cls.registry`. A nested subscript (`d["a"]["b"]`) or a compound base (`foo()[0]`,
   * `a.b.c[0]`) answers undefined. The index expression is ignored, but the bracket must
   * MATCH: the scan balances `[]`/`()` from the end, finds the opening `[` that returns the
   * depth to 0, and takes everything before it. Regex-free.
   */
  private subscriptBaseText(receiverText: string): string | undefined {
    const t = receiverText.trim()
    if (!t.endsWith("]")) return undefined
    let depth = 0
    let open = -1
    for (let i = t.length - 1; i >= 0; i--) {
      const ch = t[i]
      if (ch === "]" || ch === ")") depth++
      else if (ch === "[" || ch === "(") {
        depth--
        if (depth === 0 && ch === "[") { open = i; break }
      }
    }
    if (open <= 0) return undefined
    const base = t.slice(0, open).trim()
    if (base.length === 0 || base.endsWith("]")) return undefined
    // `self.cache` / `cls.registry` are the two attribute bases read; a bare identifier is the
    // local/parameter form. A longer dotted chain or a call base names no annotated local here.
    if (base === "self" || base === "cls") return undefined
    if (base.startsWith("self.") || base.startsWith("cls.")) {
      const attr = base.slice(base.indexOf(".") + 1)
      return isPyIdentifier(attr) ? base : undefined
    }
    return isPyIdentifier(base) ? base : undefined
  }

  /** PY-R5-01: the indexed-receiver owner via the ctx closure (kept as a helper so calls and
   *  member-reads can never disagree about one expression — the same two-sites rule the rest of
   *  the owner channel follows). */
  private indexedReceiverOwnerFor(
    receiverText: string,
    ctx: PythonContext,
    enclosingClass: string | undefined,
    line: number,
  ): { owner: string; evidence: "annotation-element" } | undefined {
    if (!ctx.indexedReceiverOwner) return undefined
    return ctx.indexedReceiverOwner(receiverText, line, enclosingClass)
  }

  /**
   * PY-R5-A02 — THE FIELD TYPE OF A STRUCT RECEIVER: `nt.w.render()` where `nt: NT` and
   * `class NT(NamedTuple): w: Widget`, and `td["w"].render()` where `td: TD` and
   * `class TD(TypedDict): w: Widget`.
   *
   * The receiver expression is `name.field` (NamedTuple attribute form) or `name["key"]`
   * (TypedDict subscript form). The NAME's own receiver type is the struct class (from the
   * same `receiverTypeOwner` map that types any parameter/assignment), the struct kind is
   * checked (`NamedTuple` for the attribute form, `TypedDict` for the subscript form — a
   * plain class's class-body annotation is still refused, the pinned negative), and the
   * field's declared type is the owner of the member call. Evidence kind is `field` (the
   * declared-type class, exactly like the dataclass field owner).
   */
  private typedStructReceiverOwner(
    receiverText: string,
    ctx: PythonContext,
    line: number,
  ): { owner: string; evidence: "field" } | undefined {
    if (!ctx.typedStructFieldOwner || !ctx.receiverTypeOwner) return undefined
    const t = receiverText.trim()
    if (t.length === 0) return undefined
    // Form B: `name["key"]`
    if (t.endsWith("]")) {
      const base = this.subscriptBaseText(t)
      if (base === undefined || base.startsWith("self.") || base.startsWith("cls.")) return undefined
      const open = t.lastIndexOf("[")
      if (open <= 0) return undefined
      const idxText = t.slice(open + 1, t.length - 1).trim()
      const key = pyStringLiteralContent(idxText)
      if (key === null || key.length === 0) return undefined
      const owner = ctx.receiverTypeOwner(base, line)?.owner
      if (owner === undefined) return undefined
      const fieldOwner = ctx.typedStructFieldOwner(owner, key)
      if (fieldOwner === undefined || fieldOwner.kind !== "typeddict") return undefined
      return { owner: fieldOwner.owner, evidence: "field" }
    }
    // Form A: `name.field`
    const dot = t.lastIndexOf(".")
    if (dot <= 0) return undefined
    const root = t.slice(0, dot).trim()
    const field = t.slice(dot + 1).trim()
    if (!isPyIdentifier(root) || !isPyIdentifier(field)) return undefined
    const owner = ctx.receiverTypeOwner(root, line)?.owner
    if (owner === undefined) return undefined
    const fieldOwner = ctx.typedStructFieldOwner(owner, field)
    if (fieldOwner === undefined || fieldOwner.kind !== "namedtuple") return undefined
    return { owner: fieldOwner.owner, evidence: "field" }
  }

  private memberOwnerOf(receiverName: string | undefined, enclosingClass: string | undefined): string | undefined {
    if (!enclosingClass || !receiverName) return undefined
    return receiverName === "self" || receiverName === "cls" ? enclosingClass : undefined
  }

  /**
   * THE OWNER CHANNEL, with the evidence class that set it — one helper for both emission sites
   * (`calls` and member-read `uses`), because the two must never answer "whose type is this
   * receiver" differently: they are the same fact about the same expression, read from two
   * grammatical positions.
   *
   * PRECEDENCE IS THE IMPLICIT PARAMETER FIRST: `self`/`cls` inside a class body is the enclosing
   * class even if an outer scope happens to have a module variable of the same spelling (a python
   * method cannot rebind `self` as a local without shadowing the parameter, which is a different
   * program). Then `ctx.receiverTypeOwner`, which only ever contains PROVEN types.
   *
   * `line` is the line of the member's own leaf, so the lexical lookup answers for the scope the
   * RECEIVER is read in, not for some other occurrence of the name.
   */

  /**
   * DATACLASS FIELD RECEIVER -> the FIELD'S declared type, as the OWNER of the member the edge
   * names, or undefined when the receiver is not exactly `self.<field>` / `cls.<field>`.
   *
   * Deliberately a SEPARATE helper from `memberOwnerInfo`: the receiver here is an attribute, not
   * a name, and the one-dot owner rule's whole safety argument is that it refuses a second
   * segment. This adds the second segment ONLY when a dataclass declares what it holds.
   */
  private dottedFieldOwner(fullCallee: string, ctx: PythonContext): { owner: string; evidence: "field" } | undefined {
    return this.dottedFieldOwnerKey(fullCallee, ctx, ctx.currentClassKey)
  }

  /**
   * The key-explicit form. The MEMBER-READS pass is its own walk with its own class chain
   * (`extractMemberUses`) and does NOT run inside the main walk's class bookkeeping, so
   * `ctx.currentClassKey` is undefined there — the first version of the read-path call silently
   * resolved nothing on a fixture that PASSED the calls path, which is the exact two-sites-disagree
   * defect `memberOwnerInfo` exists to prevent. The caller passes the key from ITS walk.
   */
  private dottedFieldOwnerKey(fullCallee: string, ctx: PythonContext, classKey: string | undefined): { owner: string; evidence: "field" } | undefined {
    if (!ctx.classFieldOwner || !classKey) return undefined
    const parts = fullCallee.split(".")
    if (parts.length !== 3) return undefined
    const root = parts[0]
    if (root !== "self" && root !== "cls") return undefined
    return ctx.classFieldOwner(classKey, parts[1]!)
  }

  /**
   * Is this RECEIVER SPELLING a `super(...)` call, and which class does an explicit first argument
   * name? ONE reader for both emission sites, because `calls` and `uses` must never disagree about
   * what a receiver is — the same reason `memberOwnerInfo` exists.
   *
   * `super()`, `super(C, self)` and `super(type(self), self)` are the three corpus spellings. The
   * first has no start class (the enclosing declaration is the start), the second names it, and
   * the third is an EXPRESSION rather than a class name — refused by `isPyIdentifier`, which is
   * the safe direction: an unproven start class gets no owner rather than the enclosing class's.
   */
  private superReceiver(receiverText: string | undefined): { isSuper: boolean; startClass?: string } {
    if (receiverText === undefined || !receiverText.startsWith("super(")) return { isSuper: false }
    const inner = receiverText.slice("super(".length, receiverText.lastIndexOf(")"))
    const first = inner.split(",")[0]?.trim() ?? ""
    return isPyIdentifier(first) ? { isSuper: true, startClass: first } : { isSuper: true }
  }

  /**
   * `super()`'s TARGET CLASS WITHIN THIS FILE — the `metadata.owner` channel's FIFTH evidence
   * class, and the one that needs no annotation at all because the SOURCE writes the answer down.
   *
   * WHAT `super()` MEANS, stated as the rule this reader implements: inside `class D(B1, B2)` a
   * `super().m` continues the method-resolution order AFTER `D`, so the member named is declared by
   * the first class in `D`'s base order (and that class's own bases, recursively) that declares
   * it. That is python's rule, not an inference from capitalisation, and within ONE FILE the whole
   * hierarchy is present — which is what makes the answer a PROOF rather than the first-parent
   * guess the override tier is limited to.
   *
   * WHY IT MATTERS, measured: `super().__init__()` is the most common call in object-oriented
   * python (2,198 explicit dunder-member calls in the admitted corpus, 1,322 of them `__init__`)
   * and NOT ONE of them produced an edge. Two separate rules were stopping it — the dunder callee
   * filter, and the absence of any owner for a `super()` receiver — and the second is why the
   * first could never have been relaxed safely: without an owner the target is a bare method name
   * every class in the project declares, which is precisely the row the store cannot bind.
   *
   * THE CHAIN IS WALKED IN BASE-LIST ORDER, depth first, which is exact for the single-inheritance
   * chain that dominates real python and is the SAME order the verified override tier already
   * reads (`bases.find(...)` in `extractOverrideRelationships`); a diamond whose C3 order differs
   * from a depth-first walk can only change WHICH in-file ancestor is named, never whether the
   * named one declares the member.
   *
   * REFUSALS, each in the safe direction:
   *   · a base written QUALIFIED (`unittest.TestCase`) names another module — its members are
   *     unread, so it is never walked and never named;
   *   · a base this file does not DECLARE is never walked (same reason: unread body);
   *   · a member no in-file class declares gets NO owner (a missing owner costs a name-strategy
   *     resolution; a wrong one costs the store's withdrawn binding AND the resolution);
   *   · two same-name classes in one file are resolved POSITIONALLY — only a declaration above the
   *     subclass's own line can be its base — the same rule `extractOverrideRelationships` applies
   *     to `exactBaseKey`, so the two never disagree about which declaration a base names.
   */
  private collectSuperMemberOwners(rootNode: Node, ctx: PythonContext, context?: ASTEngine.AnalyzeContext): void {
    interface Decl {
      key: string
      name: string
      line: number
      /** base leaves, in written order; `qualified` bases are recorded but never walked */
      bases: Array<{ leaf: string; qualified: boolean }>
      methods: Set<string>
    }
    const decls = new Map<string, Decl>()
    const keysByLeaf = new Map<string, string[]>()
    const nodes: Node[] = []
    const stack: Node[] = [rootNode]
    while (stack.length > 0) {
      const n = stack.pop()!
      if (n.type === "class_definition") nodes.push(n)
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) stack.push(c)
      }
    }
    const baseLeafOf = (n: Node | null | undefined): string | null => {
      if (!n) return null
      if (n.type === "identifier") return n.text
      if (n.type === "attribute" || n.type === "dotted_name") {
        const leaf = n.type === "attribute"
          ? (n.childForFieldName("attribute") ?? n.namedChild(n.namedChildCount - 1))
          : n.namedChild(n.namedChildCount - 1)
        return leaf?.type === "identifier" ? leaf.text : null
      }
      if (n.type === "subscript" || n.type === "generic_type") return baseLeafOf(n.namedChild(0))
      return null
    }
    const baseIsQualified = (n: Node | null | undefined): boolean => {
      if (!n) return false
      if (n.type === "attribute" || n.type === "dotted_name") return true
      if (n.type === "subscript" || n.type === "generic_type") return baseIsQualified(n.namedChild(0))
      return false
    }
    for (const node of nodes) {
      const nameNode = this.findChildByType(node, "identifier")
      if (!nameNode?.text) continue
      const line = node.startPosition.row + 1
      const key = `${nameNode.text}@${line}`
      const decl: Decl = { key, name: nameNode.text, line, bases: [], methods: new Set() }
      const sup = node.childForFieldName("superclasses")
      if (sup) {
        for (let i = 0; i < sup.namedChildCount; i++) {
          const c = sup.namedChild(i)
          if (!c || c.type === "keyword_argument") continue
          const leaf = baseLeafOf(c)
          if (leaf) decl.bases.push({ leaf, qualified: baseIsQualified(c) })
        }
      }
      const body = node.childForFieldName("body") ?? this.findChildByType(node, "block")
      if (body) {
        // A METHOD DECLARED INSIDE AN `if` IS STILL A METHOD OF THE CLASS. `sqlalchemy/orm/
        // properties.py` declares `__clause_element__` under `if TYPE_CHECKING:` (a `@overload`
        // stub) and calls `self.__clause_element__()` from the method below it — so collecting
        // only the body's DIRECT children published no declaring class for a member the class
        // visibly declares, and the read lost its edge. The walk descends the class body's
        // statements (if/try/for/with) and stops at every function, lambda and nested class,
        // because those open scopes of their own.
        const collectMethods = (n: Node): void => {
          for (let i = 0; i < n.namedChildCount; i++) {
            const st = n.namedChild(i)
            if (!st) continue
            if (st.type === "function_definition") {
              const fn = this.findChildByType(st, "identifier")
              if (fn?.text) decl.methods.add(fn.text)
              continue
            }
            if (st.type === "decorated_definition") {
              const inner = st.childForFieldName("definition") ?? st.namedChild(st.namedChildCount - 1)
              if (inner?.type === "function_definition") {
                const fn = this.findChildByType(inner, "identifier")
                if (fn?.text) decl.methods.add(fn.text)
              }
              continue
            }
            if (st.type === "lambda" || st.type === "class_definition") continue
            collectMethods(st)
          }
        }
        collectMethods(body)
      }
      decls.set(key, decl)
      const list = keysByLeaf.get(decl.name) ?? []
      list.push(key)
      keysByLeaf.set(decl.name, list)
    }
    if (decls.size === 0) return
    /** The DECLARATION a base leaf names, positionally: the nearest one above `before`. */
    const declFor = (leaf: string, before: number): Decl | undefined => {
      let best: Decl | undefined
      for (const key of keysByLeaf.get(leaf) ?? []) {
        const d = decls.get(key)
        if (!d || d.line >= before) continue
        if (!best || d.line > best.line) best = d
      }
      return best
    }
    // ── THE PROJECT ARM: the bases this FILE cannot see ────────────────────────────────────
    //
    // A class whose base lives in another module has an EMPTY in-file chain, so `super().m()`
    // stayed unresolved even though the project declares that base and `m` with it. Measured
    // before this arm existed: 2,807 `super().` sites, 404 of which prove an owner inside their own
    // file — the other 2,403 were silent for no better reason than the file boundary.
    //
    // WHY IT IS SAFE TO NAME A CLASS THE FILE NEVER READ. `typeMembers`/`typeBases` are the
    // PROJECT's declarations, and a name may only be used here when the project declares it ONCE
    // (`symbolCounts === 1`) and as a `class` — the same uniqueness proof the owner channel and the
    // import claims rest on, and the one whose absence lets a same-named unrelated class steal a
    // member. Two classes named `Base` anywhere in the project => NO project owner, exactly like a
    // name declared twice in one file.
    //
    // FAIL-CLOSED BY CONSTRUCTION: `complete === true` and all four maps are required. Every
    // sampled run, every flat fixture and every index-less caller takes the no-op, because an
    // index that saw a fragment of the project cannot prove a base is absent from it.
    //
    // A QUALIFIED base STAYS REFUSED even here: the maps are keyed by BARE name and carry no
    // module identity, so `other.Base` cannot be checked against the project's `Base` — resolving
    // it would be exactly the qualified-name false binding this lane already refused once.
    const index = context?.projectIndex
    const indexUsable =
      index?.complete === true &&
      typeof index.typeMembers?.get === "function" &&
      typeof index.typeBases?.get === "function" &&
      typeof index.symbolCounts?.get === "function" &&
      typeof index.typeKinds?.get === "function"
    const lastSegment = (name: string): string => {
      let cut = 0
      for (let i = 0; i < name.length; i++) {
        const ch = name[i]
        if (ch === "." || ch === ":") cut = i + 1
      }
      return cut === 0 ? name : name.slice(cut)
    }
    /** The project class a bare name PROVES, or undefined (declared twice / not a class). */
    const projectClass = (raw: string): string | undefined => {
      if (!indexUsable) return undefined
      const name = lastSegment(raw)
      if (name.length === 0) return undefined
      if (index!.typeKinds.get(name) !== "class") return undefined
      if ((index!.symbolCounts.get(name) ?? 0) !== 1) return undefined
      return name
    }
    /** Breadth-first over the PROJECT's base lists; depth-bounded, cycle-safe. */
    const declaringInProject = (startNames: string[], member: string): string | undefined => {
      if (!indexUsable || startNames.length === 0) return undefined
      let frontier = startNames
      const seen = new Set<string>()
      for (let depth = 0; depth < 8 && frontier.length > 0; depth++) {
        const next: string[] = []
        for (const raw of frontier) {
          const name = projectClass(raw)
          if (name === undefined || seen.has(name)) continue
          seen.add(name)
          if (index!.typeMembers.get(name)?.has(member) === true) return name
          for (const b of index!.typeBases.get(name) ?? []) next.push(b)
        }
        frontier = next
      }
      return undefined
    }
    /** The first class after `from` whose own chain declares `member`, or undefined. */
    const declaring = (from: Decl | undefined, member: string, seen: Set<string>): string | undefined => {
      if (!from) return undefined
      for (const b of from.bases) {
        // A QUALIFIED base names another module: its body is not in this file, so nothing about
        // its members can be proven here and it is never named as an owner.
        if (b.qualified) continue
        const d = declFor(b.leaf, from.line)
        if (!d) {
          // NOT DECLARED IN THIS FILE — the project arm is the only way to know what the base
          // declares, and it answers only from a complete index and a unique class name.
          const projectOwner = declaringInProject([b.leaf], member)
          if (projectOwner !== undefined) return projectOwner
          continue
        }
        if (seen.has(d.key)) continue
        seen.add(d.key)
        if (d.methods.has(member)) return d.name
        const up = declaring(d, member, seen)
        if (up) return up
        // NO HOP IS NEEDED HERE. The recursion above descends this file's bases and, at the first
        // base the FILE does not declare, the `!d` branch hands the question to the project — so a
        // `are-we-at-the-file-boundary` hop written here would be a second path to the same answer.
        // Measured: with such a hop added, deleting it changed NO check in the probe (13/13 either
        // way), which is what a redundant path looks like. This comment is the record of that
        // measurement rather than a claim that the code is obvious.
      }
      return undefined
    }
    // ── PY-D51: A DOUBLY-DECLARED OWNER NAMES NO SINGLE CLASS, SO IT IS NOT PUBLISHED ────────────
    //
    // The owner channel declines a row whose owner's name is carried by more than one class
    // (`chainAmbiguous`, 8,812 rows on the two-repository indexed arm), and the store cannot resolve
    // through a name that identifies no single declaration. Publishing that owner anyway buys nothing
    // and costs the row its name-model chance; withholding it is the same rule this lane already applies
    // to a base or a module it cannot prove (PY-D39's `symbolCounts === 1`, PY-D50's `count > 1`).
    //
    // FAIL-CLOSED AND INDEX-ONLY: without a COMPLETE index every owner is published exactly as before,
    // because a per-file analyzer cannot know the project's counts.
    const ownerIsUnique = (name: string): boolean => {
      const index = context?.projectIndex
      if (!index || index.complete !== true) return true
      const counts = index.symbolCounts
      if (!counts || typeof counts.get !== "function") return true
      return (counts.get(name) ?? 0) <= 1
    }
    ctx.superMemberOwner = (classKey, member, startClass) => {
      if (!classKey || member.length === 0) return undefined
      const owner = decls.get(classKey)
      if (!owner) return undefined
      // `super(C, self)` continues the MRO after `C`, not after the enclosing class.
      if (startClass !== undefined && startClass.length > 0) {
        const from = declFor(startClass, owner.line + 1) ?? declFor(startClass, owner.line)
        if (from) {
          const name = declaring(from, member, new Set([from.key]))
          return name !== undefined && ownerIsUnique(name) ? name : undefined
        }
      }
      const resolved = declaring(owner, member, new Set([owner.key]))
      return resolved !== undefined && ownerIsUnique(resolved) ? resolved : undefined
    }
    const declaresInChain = (from: Decl, member: string, seen: Set<string>): boolean => {
      if (from.methods.has(member)) return true
      for (const b of from.bases) {
        if (b.qualified) continue
        const d = declFor(b.leaf, from.line)
        if (!d || seen.has(d.key)) continue
        seen.add(d.key)
        if (declaresInChain(d, member, seen)) return true
      }
      return false
    }
    ctx.classDeclaresMember = (classKey, member) => {
      if (!classKey || member.length === 0) return false
      const owner = decls.get(classKey)
      return owner === undefined ? false : declaresInChain(owner, member, new Set([owner.key]))
    }
  }

  /**
   * `@dataclass` FIELD TYPES -> the owner channel's `field` evidence class.
   *
   * Reads the class BODY only (no method bodies): `body: Payload` / `body: "Payload"` /
   * `body: Optional[Payload]` / `body: Payload | None` are the same four spellings
   * `annotationOwnerName` already reads for parameters and annotated assignments, so the reader
   * is shared rather than re-implemented (a second reader is how two emission sites start
   * disagreeing).
   *
   * WHAT IS REFUSED AND WHY:
   *   - a NON-`@dataclass` class body annotation: runtime python ignores it and untyped code
   *     rebinds `self.x` freely, so it is not a field declaration;
   *   - a CONTAINER field (`tags: list[Payload]`): the field is the list, not a Payload —
   *     `annotationOwnerName` refuses it by construction and the fixture forbids the row;
   *   - a field type that is not class-like (not declared in this file, not a class in a COMPLETE
   *     project index): capitalisation is not evidence;
   *   - the class declares the same field twice: ambiguity refuses.
   *
   * Keyed by `currentClassKey` (`name@line`), not by name: two same-name classes in one file are
   * two different field sets.
   */
  private collectClassFieldOwners(
    rootNode: Node,
    ctx: PythonContext,
    dataclasses: ReadonlyMap<string, { kind: "item" | "module"; endIndex: number }>,
    context?: ASTEngine.AnalyzeContext,
  ): void {
    const index = context?.projectIndex
    const classLike = (name: string): boolean => {
      if (name === "") return false
      if (ctx.declaredTypes.has(name)) return true
      return index?.complete === true && index.typeKinds?.get(name) === "class"
    }
    const isDataclass = (def: Node): boolean => {
      const parent = def.parent
      // Class decorators run at declaration time. A class-local namespace would
      // need a separate binding check, so require a module-level declaration.
      if (!parent || parent.type !== "decorated_definition" || parent.parent?.id !== rootNode.id) return false
      for (let i = 0; i < parent.namedChildCount; i++) {
        const c = parent.namedChild(i)
        if (!c || c.type !== "decorator") continue
        let inner: Node | null = c.namedChild(0)
        if (!inner) continue
        // `@dataclass(...)` — the decorator is a CALL; the name is its function child.
        if (inner.type === "call") {
          inner = inner.childForFieldName("function") ?? inner.namedChild(0)
        }
        if (!inner) continue
        if (inner.type === "identifier") {
          const binding = dataclasses.get(inner.text)
          if (binding?.kind === "item" && binding.endIndex <= c.startIndex) return true
        }
        if (inner.type === "attribute") {
          const object = inner.childForFieldName("object")
          const leaf = inner.childForFieldName("attribute")
          if (object?.type !== "identifier" || leaf?.text !== "dataclass") continue
          const binding = dataclasses.get(object.text)
          if (binding?.kind === "module" && binding.endIndex <= c.startIndex) return true
        }
      }
      return false
    }
    // PY-R5-A02 — A `NamedTuple` / `TypedDict` SUBCLASS DECLARES ITS FIELDS IN THE CLASS BODY.
    // Python's own typing rules make those annotations the runtime surface: a `NamedTuple`'s
    // fields ARE its attributes (`nt.w`), and a `TypedDict`'s fields ARE its keys (`td["w"]`).
    // Both are checked against the file's own import of the typing name (a project class named
    // `NamedTuple` is not typing's), the same proof the dataclass check uses. Their fields join
    // the SAME classFieldOwner map, so a member call through the field (`nt.w.render()`,
    // `td["w"].render()`) carries the field's type as owner — `evidence: "field"`.
    const isTypedStruct = (def: Node): { kind: "namedtuple" | "typeddict"; key: string } | undefined => {
      const nameNode = this.findChildByType(def, "identifier")
      if (!nameNode?.text) return undefined
      const argsNode = this.findChildByType(def, "argument_list")
      if (!argsNode) return undefined
      for (let i = 0; i < argsNode.namedChildCount; i++) {
        const arg = argsNode.namedChild(i)
        if (!arg || arg.type === "keyword_argument") continue
        const leaf = this.baseClassLeaf(arg)
        if (!leaf) continue
        const isTypingBase = (n: string): boolean => {
          if (n === "NamedTuple" || n === "TypedDict") return true
          if (arg.type === "attribute") {
            const obj = arg.childForFieldName("object")
            const attr = arg.childForFieldName("attribute")
            if (obj?.type === "identifier" && attr?.text === n) {
              const binding = dataclasses.get(obj.text)
              return binding?.kind === "module" && binding.endIndex <= def.startIndex
            }
          }
          return false
        }
        if (!isTypingBase(leaf)) continue
        // The typing name must be bound by an EARLIER import of this file.
        const bound = dataclasses.get(leaf)
        if (bound === undefined && !isTypingBase(leaf)) continue
        if (bound !== undefined && bound.endIndex > def.startIndex) continue
        if (bound === undefined) {
          // The import map also carries `from typing import NamedTuple` as an item, not a
          // module — `dataclasses` only records `dataclasses` module/`dataclass` item. Check
          // the file's typing import bindings for the leaf name.
          const spec = ctx.moduleImportBindings.get(leaf)
          if (spec !== "typing" && spec !== "typing_extensions") continue
        }
        return { kind: leaf === "NamedTuple" ? "namedtuple" : "typeddict", key: `${nameNode.text}@${def.startPosition.row + 1}` }
      }
      return undefined
    }
    type FieldMap = Map<string, string>
    const byClass = new Map<string, FieldMap>()
    const duplicated = new Map<string, Set<string>>()
    const structKind = new Map<string, "namedtuple" | "typeddict">()
    const stack: Node[] = [rootNode]
    while (stack.length > 0) {
      const n = stack.pop()!
      if (n.type === "function_definition" || n.type === "lambda") continue
      if (n.type === "class_definition") {
        const nameNode = this.findChildByType(n, "identifier")
        const body = n.childForFieldName("body")
        const ds = isDataclass(n)
        const ts = ds ? undefined : isTypedStruct(n)
        if (nameNode?.text && body && (ds || ts !== undefined)) {
          const classKey = `${nameNode.text}@${n.startPosition.row + 1}`
          const fields: FieldMap = byClass.get(classKey) ?? new Map<string, string>()
          const dups: Set<string> = duplicated.get(classKey) ?? new Set<string>()
          for (let i = 0; i < body.namedChildCount; i++) {
            const stmt = body.namedChild(i)
            if (!stmt) continue
            const a = stmt.type === "expression_statement" ? stmt.namedChild(0) : stmt
            if (!a || a.type !== "assignment") continue
            const left = a.childForFieldName("left")
            const typeNode = a.childForFieldName("type")
            if (!left || left.type !== "identifier" || !typeNode || !left.text) continue
            const owner = this.annotationOwnerName(typeNode)
            if (owner === undefined || !classLike(owner)) continue
            if (fields.has(left.text)) dups.add(left.text)
            else fields.set(left.text, owner)
          }
          byClass.set(classKey, fields)
          if (ts) structKind.set(classKey, ts.kind)
          if (dups.size > 0) duplicated.set(classKey, dups)
        }
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) stack.push(c)
      }
    }
    if (byClass.size === 0) return
    ctx.classFieldOwner = (classKey: string | undefined, field: string): { owner: string; evidence: "field" } | undefined => {
      if (!classKey) return undefined
      if (duplicated.get(classKey)?.has(field)) return undefined
      const owner = byClass.get(classKey)?.get(field)
      return owner ? { owner, evidence: "field" } : undefined
    }
    // The struct kind is ALSO published so the TypedDict INDEXED form (`td["w"].render()`)
    // can find which classes are TypedDicts (a mapping subscript is the value type, not an
    // element) and the NamedTuple ATTRIBUTE form gets the same field owner a dataclass has.
    // Keyed by CLASS NAME (the receiver hint carries the name): a name declared MORE THAN ONCE
    // in this file is a maybe and refuses — the same ambiguity rule every other owner read uses.
    const structKeysByName = new Map<string, string[]>()
    for (const [key, kind] of structKind) {
      const cls = key.slice(0, key.lastIndexOf("@"))
      const list = structKeysByName.get(cls) ?? []
      list.push(key)
      structKeysByName.set(cls, list)
    }
    ctx.typedStructFieldOwner = (className: string | undefined, field: string): { owner: string; evidence: "field"; kind: "namedtuple" | "typeddict" } | undefined => {
      if (!className) return undefined
      const keys = structKeysByName.get(className)
      if (!keys || keys.length !== 1) return undefined
      const classKey = keys[0]!
      const kind = structKind.get(classKey)
      if (!kind) return undefined
      if (duplicated.get(classKey)?.has(field)) return undefined
      const owner = byClass.get(classKey)?.get(field)
      return owner ? { owner, evidence: "field", kind } : undefined
    }
  }

  private annotationOwnerName(typeNode: Node | null): string | undefined {
      if (!typeNode) return undefined
      const names = new Set<string>()
      const visit = (m: Node): void => {
        switch (m.type) {
          case "type": {
            for (let i = 0; i < m.namedChildCount; i++) {
              const c = m.namedChild(i)
              if (c) visit(c)
            }
            return
          }
          case "identifier":
            if (m.text) names.add(m.text)
            return
          case "string": {
            const v = pyStringLiteralContent(m.text)
            if (v !== null && isPyIdentifier(v)) names.add(v)
            return
          }
          case "none":
            return
          case "union_type": {
            for (let i = 0; i < m.namedChildCount; i++) {
              const c = m.namedChild(i)
              if (c) visit(c)
            }
            return
          }
          case "binary_operator": {
            // PEP 604's OTHER SPELLING: `Widget | None` over plain names parses as a
            // `binary_operator` (the `union_type` node appears when an operand is itself a
            // generic, e.g. `list[int] | None` — BOTH shapes were probed on the pinned wasm).
            // Only `|` is a union; `&`, shifts and arithmetic are not annotations this rule reads.
            let isUnion = false
            for (let i = 0; i < m.childCount; i++) {
              const op = m.child(i)
              if (op && op.text === "|") { isUnion = true; break }
            }
            if (!isUnion) return
            const left = m.childForFieldName("left")
            const right = m.childForFieldName("right")
            if (left) visit(left)
            if (right) visit(right)
            return
          }
          case "generic_type": {
            const head = m.namedChild(0)
            const headName = head && head.type === "identifier" ? head.text : undefined
            if (headName !== "Optional" && headName !== "Union") return
            for (let i = 1; i < m.namedChildCount; i++) {
              const p = m.namedChild(i)
              if (!p) continue
              if (p.type === "type_parameter") {
                for (let j = 0; j < p.namedChildCount; j++) {
                  const c = p.namedChild(j)
                  if (c) visit(c)
                }
              } else visit(p)
            }
            return
          }
          case "parenthesized_expression": {
            const inner = m.namedChild(0)
            if (inner) visit(inner)
            return
          }
          default:
            return
        }
      }
      visit(typeNode)
      return names.size === 1 ? [...names][0] : undefined
    }

  /**
   * THE ELEMENT TYPE OF A CONTAINER ANNOTATION, as a method — the shared reader behind
   * `collectReceiverTypeHints`'s loop-element typing and the round-2 return-annotation element
   * class. Same refusals as the inline version: only a container of exactly one named class-like
   * type (`list[Widget]`, `tuple[Widget, ...]`); refused for mappings, unparameterised
   * containers, unions and nested containers.
   */
  private annotationElementOwnerFn(typeNode: Node | null): string | undefined {
    if (!typeNode) return undefined
    if (typeNode.type === "type") {
      const inner = typeNode.namedChild(0)
      return inner ? this.annotationElementOwnerFn(inner) : undefined
    }
    const genericArgs = (m: Node): Node[] => {
      const args: Node[] = []
      for (let i = 1; i < m.namedChildCount; i++) {
        const p = m.namedChild(i)
        if (!p) continue
        if (p.type === "type_parameter") {
          for (let j = 0; j < p.namedChildCount; j++) {
            const c = p.namedChild(j)
            if (c) args.push(c)
          }
        } else args.push(p)
      }
      return args
    }
    const CONTAINER_HEADS = new Set([
      "list", "List", "set", "Set", "frozenset", "FrozenSet", "Sequence", "MutableSequence",
      "Iterable", "Iterator", "Collection", "Deque", "deque", "AbstractSet",
    ])
    // PY-R4-01: a TYPE ALIAS's value is `list[Widget]` parsed as a `subscript` (not a
    // `generic_type`, which is the annotation-position wrapper). Read the same
    // container-of-one-named-type rule from the subscript's children directly:
    // `subscript -> (head identifier, type argument...)`.
    if (typeNode.type === "subscript") {
      const head = typeNode.namedChild(0)
      const headName = head?.type === "identifier" ? head.text : undefined
      if (!headName) return undefined
      const args: Node[] = []
      for (let i = 1; i < typeNode.namedChildCount; i++) {
        const c = typeNode.namedChild(i)
        if (c) args.push(c)
      }
      if (headName === "tuple" || headName === "Tuple") {
        if (args.length === 1) return this.annotationOwnerName(args[0]!)
        if (args.length === 2 && String(args[1]!.text).trim() === "...") return this.annotationOwnerName(args[0]!)
        return undefined
      }
      if (!CONTAINER_HEADS.has(headName) || args.length !== 1) return undefined
      return this.annotationOwnerName(args[0]!)
    }
    if (typeNode.type === "generic_type") {
      const head = typeNode.namedChild(0)
      const headName = head?.type === "identifier" ? head.text : undefined
      if (!headName) return undefined
      const args = genericArgs(typeNode)
      if (headName === "tuple" || headName === "Tuple") {
        if (args.length === 1) return this.annotationOwnerName(args[0]!)
        if (args.length === 2 && String(args[1]!.text).trim() === "...") return this.annotationOwnerName(args[0]!)
        return undefined
      }
      if (!CONTAINER_HEADS.has(headName) || args.length !== 1) return undefined
      return this.annotationOwnerName(args[0]!)
    }
    return undefined
  }

  /**
   * PY-R5-01 — THE VALUE TYPE OF A MAPPING ANNOTATION: `dict[str, Widget]` -> `Widget`,
   * `Mapping[str, Widget]` / `MutableMapping[K, V]` -> `V`. The receiver of `d["k"].render()`
   * is the VALUE the mapping holds, and python's own typing rule says `d[k]` has that type.
   *
   * REFUSED: a mismatched arity (`dict[Widget]`), a non-class-like value, a union value, and
   * any mapping-ish head outside the declared set (a bare `dict` carries no key/value types).
   * The KEY type is required to be present (arity 2) but is NOT consulted: `d[0]` on
   * `dict[str, Widget]` is a runtime error, not a type fact, so refusing only on shape is
   * the static reading — the source writes the VALUE type down and the receiver is a value.
   */
  private annotationMappingValueOwnerFn(typeNode: Node | null): string | undefined {
    if (!typeNode) return undefined
    if (typeNode.type === "type") {
      const inner = typeNode.namedChild(0)
      return inner ? this.annotationMappingValueOwnerFn(inner) : undefined
    }
    const MAPPING_HEADS = new Set([
      "dict", "Dict", "Mapping", "MutableMapping", "DefaultDict", "OrderedDict", "ChainMap",
      "MappingProxyType", "Counter",
    ])
    const argsOf = (m: Node): Node[] => {
      const args: Node[] = []
      for (let i = 1; i < m.namedChildCount; i++) {
        const p = m.namedChild(i)
        if (!p) continue
        if (p.type === "type_parameter") {
          for (let j = 0; j < p.namedChildCount; j++) {
            const c = p.namedChild(j)
            if (c) args.push(c)
          }
        } else args.push(p)
      }
      return args
    }
    const read = (headName: string | undefined, args: Node[]): string | undefined => {
      if (!headName || !MAPPING_HEADS.has(headName)) return undefined
      if (args.length !== 2) return undefined
      const value = this.annotationOwnerName(args[1]!)
      return value !== undefined ? value : undefined
    }
    if (typeNode.type === "subscript") {
      const head = typeNode.namedChild(0)
      const headName = head?.type === "identifier" ? head.text : undefined
      const args: Node[] = []
      for (let i = 1; i < typeNode.namedChildCount; i++) {
        const c = typeNode.namedChild(i)
        if (c) args.push(c)
      }
      // The last type argument is the VALUE type; the subscript spelling puts a single
      // `type_parameter`/`type` wrapper around the args in some grammars.
      if (args.length === 1 && args[0]!.type === "tuple") {
        const inner: Node[] = []
        for (let i = 0; i < args[0]!.namedChildCount; i++) {
          const c = args[0]!.namedChild(i)
          if (c) inner.push(c)
        }
        return read(headName, inner)
      }
      return read(headName, args)
    }
    if (typeNode.type === "generic_type") {
      const head = typeNode.namedChild(0)
      const headName = head?.type === "identifier" ? head.text : undefined
      return read(headName, argsOf(typeNode))
    }
    return undefined
  }

  /**
   * PY-R5-01 — THE ELEMENT TYPE OF AN INDEXED RECEIVER: `xs[0]` where `xs: list[Widget]`.
   * The receiver of `xs[0].render()` is the element, and python's typing rule says indexing a
   * sequence has the element type. The head reader is the container one; this returns the
   * class-like element of a sequence annotation, refusing mappings (a subscript of a dict is
   * the mapping VALUE, read by `annotationMappingValueOwnerFn`, not an element).
   */
  private annotationIndexElementOwnerFn(typeNode: Node | null): string | undefined {
    return this.annotationElementOwnerFn(typeNode)
  }

  private memberOwnerInfo(
    receiverName: string | undefined,
    enclosingClass: string | undefined,
    ctx: PythonContext,
    line: number,
    atNode?: Node,
  ): { owner: string; evidence: "self" | "annotation" | "assignment" | "annotation-element" | "field" | "return-annotation" } | undefined {
    // A `self`/`cls` bound by a NESTED function's own parameter list is that function's local,
    // not the enclosing class's implicit receiver. `class C: def m(self): def inner(self):
    // self.other()` binds `inner`'s `self` to `inner`'s argument; labelling the call with the
    // enclosing class would let the store bind `other` to a method of `C` the receiver is not
    // an instance of. The rule is python's own: the implicit receiver convention belongs to the
    // function that declares the parameter, and a nested def is not a method of the class.
    // (A nested def that does NOT declare `self` closes over the enclosing method's parameter,
    // so the class owner stays — the check is on the innermost function's own bindings.)
    if (atNode && enclosingClass && this.implicitReceiverShadowsClass(atNode, receiverName)) return undefined
    const implicit = this.memberOwnerOf(receiverName, enclosingClass)
    if (implicit !== undefined) return { owner: implicit, evidence: "self" }
    if (!receiverName || !ctx.receiverTypeOwner) return undefined
    return ctx.receiverTypeOwner(receiverName, line)
  }

  /**
   * Does the nearest enclosing FUNCTION ABOVE THIS NODE bind `self`/`cls` as its OWN parameter
   * while itself nested inside another function (i.e. it is a local def, not a method of the
   * enclosing class)?
   *
   * `atNode` is the receiver's leaf node. Walking UP to the first `class_definition` (or the
   * module) counts the function definitions in between: a method sits one function below its
   * class (count 1, no shadow — the implicit receiver convention applies), while a def nested
   * in that method sits two (count >= 2). Only the innermost function's own parameter binding
   * decides: a nested def that mentions `self` without declaring it is closing over the outer
   * method's `self`, which really is the class instance, so the class owner stays.
   */
  private implicitReceiverShadowsClass(atNode: Node, receiverName: string | undefined): boolean {
    if (receiverName !== "self" && receiverName !== "cls") return false
    let functions = 0
    let innermost: Node | null = null
    for (let p: Node | null = atNode.parent; p; p = p.parent) {
      if (p.type === "lambda" || p.type === "function_definition") {
        if (!innermost) innermost = p
        functions++
        continue
      }
      if (p.type === "class_definition") break
      if (p.type === "module") return false
    }
    if (functions < 2 || !innermost) return false
    const params = innermost.type === "lambda"
      ? innermost.childForFieldName("parameters")
      : this.findChildByType(innermost, "parameters")
    if (!params) return false
    const bound = new Set<string>()
    this.addParameterNames(params, bound)
    return bound.has(receiverName)
  }

  /**
   * PY-D14 (round 7) — a bare-name callee is `local-callee` when the name is bound in an
   * ENCLOSING FUNCTION's scope.
   *
   * The verdict named this lane's largest honest hole: 4,837 `calls` edges whose callee binds to
   * nothing the project declares. The top names show one cause, not many — `run_eval` is a NESTED
   * `def` inside `main` (a scope-local name this lane deliberately publishes no symbol for, on the
   * JS-family contract), `django_capture_on_commit_callbacks` is a pytest-INJECTED PARAMETER — and
   * they are the same fact: the callee is bound in an enclosing FUNCTION's scope, so no
   * project-wide declaration exists for the edge to reach, and no amount of store work can invent
   * one. Python's LEGB rule makes it a statement about the language rather than a guess about
   * intent: a name bound in an enclosing function resolves to THAT binding, and a module-level
   * name of the same spelling is shadowed for the whole body — so "local" is the MORE correct
   * answer, not a fallback for a failed lookup.
   *
   * The check walks the CALL SITE'S OWN ANCESTORS and asks the pre-pass map, innermost outward, so
   * it is the call's lexical position that decides and the answer needs no scope bookkeeping. A
   * `global`/`nonlocal` name is subtracted by the pre-pass, because a write to it is not a local
   * binding — the one shape where a naive collector would over-claim. Under-claiming is deliberate
   * and safe: a lambda's or a comprehension's own parameters are not collected, so a call inside
   * one stays `bare-name-callee` and is counted, never mislabelled.
   *
   * PY-D22 (round 11) — THE UNDER-CLAIM IS OVER, and it was never safe, only cheaper.
   *
   * That sentence was the whole argument for skipping comprehension and lambda scopes, and it named
   * the cost as "counted, never mislabelled". The count is what round 10 finally read: a
   * comprehension's `for` target IS a binding of the comprehension's own scope, so a read of it in
   * the body resolves to THAT binding by python's own scoping rules — `[comp(page) for comp in
   * comparison]` calls the comprehension's `comp`, and the graph said the name belonged to no scope
   * in the project. `bare-name-callee` is not a weaker answer there, it is the WRONG one: it claims
   * a project-wide name for a binding written four characters earlier.
   *
   * The check is the SAME shape as the function check beside it — walk the read's own ancestors and
   * ask each scope node for its OWN bindings — so there is no scope bookkeeping and no state to
   * thread. `locals.size === 0` was an early exit that made the helper answer `false` for a whole
   * module-scope comprehension (a file with no `def` in it), so it is gone; the walk is bounded by
   * the read's own depth either way.
   */
  private isLocalCalleeName(calleeLeaf: Node, name: string, locals: Map<string, Set<string>>): boolean {
    if (!name) return false
    let cur: Node | null = calleeLeaf.parent
    while (cur) {
      if (cur.type === "function_definition") {
        const bound = locals.get(this.functionLocalsKey(cur))
        if (bound && bound.has(name)) return true
      } else if (this.scopeOwnBindings(cur).has(name)) {
        return true
      }
      cur = cur.parent
    }
    return false
  }

  /**
   * PY-D22 (round 11) — the names a NON-`def` scope node binds in its OWN scope: a comprehension's
   * `for` targets and a lambda's parameters.
   *
   * MEASURED SHAPES (`.tmp-py/round11-shapes.mts`), because the two are not spelled alike:
   *
   *     [x for x in s]              list_comprehension -> for_in_clause(left: identifier)
   *     [v for k, v in d.items()]   for_in_clause(left: pattern_list) — every target of every clause
   *                                 is a binding of the SAME comprehension scope (measured with
   *                                 three chained `for`s, all three clauses are direct children)
   *     lambda q_, *args, k=1:      lambda -> lambda_parameters (NOT `parameters`)
   *
   * A target goes through the shared pattern walker, so `k, v` binds two names. Anything that is not
   * one of these five node types binds nothing here, so the function returns an empty set and both
   * callers keep their previous answer — the comprehension/lambda skip in `collectFunctionLocals`
   * stays exactly as it was, because a comprehension's bindings are NOT its enclosing function's.
   */
  private scopeOwnBindings(scope: Node): Set<string> {
    const out = new Set<string>()
    switch (scope.type) {
      case "list_comprehension":
      case "set_comprehension":
      case "dictionary_comprehension":
      case "generator_expression":
        for (let i = 0; i < scope.namedChildCount; i++) {
          const c = scope.namedChild(i)
          if (c?.type !== "for_in_clause") continue
          this.addPatternTargets(c.childForFieldName("left") ?? c.namedChild(0), out)
        }
        return out
      case "lambda": {
        const params = scope.childForFieldName("parameters")
        if (params) this.addParameterNames(params, out)
        return out
      }
      default:
        return out
    }
  }

  /**
   * The names a `parameters` / `lambda_parameters` node binds — the ONE reader, shared by PY-D14's
   * function-local collector and PY-D22's scope check.
   *
   * Extracted in round 11 for the reason `addPatternTargets` was extracted in round 10: two readers
   * of the same shape is how a dead case (`with_item`'s `alias`) survived nine rounds in this very
   * file. A parameter binds its NAME only — `default_parameter` / `typed_default_parameter` carry a
   * `name` field, `typed_parameter` leads with the identifier or the splat, and a splat/tuple falls
   * back to identifier children — so `def f(x: SomeType = SOME_DEFAULT)` adds `x` and never
   * `SomeType`, and a lambda's `*args` / `**kw` add `args` / `kw`.
   */
  private addParameterNames(params: Node, into: Set<string>): void {
    const addParam = (p: Node): void => {
      switch (p.type) {
        case "identifier":
          into.add(p.text)
          return
        case "default_parameter":
        case "typed_default_parameter": {
          const nm = p.childForFieldName("name")
          if (nm && nm.type === "identifier") into.add(nm.text)
          return
        }
        case "typed_parameter": {
          const first = p.namedChild(0)
          if (first?.type === "identifier") into.add(first.text)
          else if (first) for (let i = 0; i < first.namedChildCount; i++) {
            const c = first.namedChild(i)
            if (c?.type === "identifier") into.add(c.text)
          }
          return
        }
        default: {
          for (let i = 0; i < p.namedChildCount; i++) {
            const c = p.namedChild(i)
            if (c?.type === "identifier") into.add(c.text)
          }
        }
      }
    }
    for (let i = 0; i < params.namedChildCount; i++) {
      const p = params.namedChild(i)
      if (p) addParam(p)
    }
  }

  /**
   * PY-D15 / PY-D16 (round 8) — the reason a TYPE-HOLDING name has no project-wide declaration:
   * it is bound by the reference's own enclosing scope. Returns the code, or `undefined` when the
   * name is not a local binding (in which case the caller keeps the position-based code).
   *
   * This is the reference-side sibling of `isLocalCalleeName`, and it is deliberately a SEPARATE
   * helper rather than a widening of that one. A CALL's target is a callee and its code is
   * `local-callee`; a REFERENCE's target is a type and its codes are the two above. Merging them
   * would put one vocabulary on two axes — the mistake `external-member-call` is deliberately
   * separated from `dispatch-on-receiver` to avoid.
   *
   * The LOCAL check comes first because it is the binding that actually holds at runtime: python's
   * function scope is one namespace, so a def that both declares `[T]` and assigns `T = 5` binds a
   * local when the body runs, and reporting the type parameter there would name the signature's
   * binding for a name the body rebound. A name that is ONLY a type parameter is in no
   * `functionLocals` set (the pre-pass reads `parameters`, never `type_parameter`), so the second
   * check is reached exactly when the first cannot answer.
   *
   * Both checks walk the LEAF'S ANCESTORS, so the answer comes from the reference's own lexical
   * position and needs no scope bookkeeping — the same property that makes `isLocalCalleeName`
   * correct for a nested def whose enclosing function is three levels up.
   */
  private dynamicTypeBindingReason(leaf: Node | null | undefined, name: string, locals: Map<string, Set<string>>): string | undefined {
    if (!leaf || !name) return undefined
    // PY-D24 (round 12) — A MEMBER READ IS NOT A NAME, and when its receiver is a RUNTIME OBJECT
    // the lane must say so instead of leaving a dangling declaration name.
    //
    // `isinstance(x, self._self_owner)`, `issubclass(source.__class__, field.related_model)`,
    // `isinstance(w.message, passlib_exc.PasslibHashWarning)` — the type argument is an ATTRIBUTE
    // of a local (a parameter, an assignment, a walrus target). The emitter publishes the last
    // identifier as the target and the whole spelling as `metadata.qualified`, so the edge names
    // `_self_owner` / `related_model` / `PasslibHashWarning` as if the file declared them, and the
    // verdict could only call all three UNEXPLAINED (measured: exactly these 3 rows in the round-11
    // residual, plus `gdb.SignalEvent`, whose ROOT is bound by nothing and is covered by the
    // not-bound-in-file axis instead). The statement the source makes is not about a project-wide
    // type; it is a member read on an object whose type nothing in the file states.
    //
    // The gate is the receiver's ROOT, resolved by python's own lexical walk: only a receiver that
    // is a LOCAL of an enclosing function can have no static target here. An import-bound root
    // (`nn.Module`) keeps the qualified-external route, and a class this file declares
    // (`Config.DEFAULTS`) keeps the chance to resolve against the store.
    if (leaf.parent?.type === "attribute") {
      const attr = leaf.parent
      // The MEMBER, not the receiver: the last named child is the attribute's own name, the same
      // test `typeQualifier` uses to build the qualified spelling. Without it the receiver leaf
      // (`field` inside `field.related_model`) fires this rule too, and a reference to a LOCAL
      // binding would be relabelled `member-read` — which the probe showed on the first run, three
      // rows of it, and is the reason this test is here rather than a check on the parent alone.
      const lastNamed = attr.namedChild(attr.namedChildCount - 1)
      if (!lastNamed || lastNamed.startIndex !== leaf.startIndex || lastNamed.endIndex !== leaf.endIndex) {
        // fall through to the binding walk below
      } else {
      const object = attr.childForFieldName?.("object") ?? attr.namedChild(0)
      const root = object ? this.firstIdentifier(object) : undefined
      if (root && object) {
        let up: Node | null = leaf.parent
        while (up) {
          if (up.type === "function_definition") {
            const bound = locals.get(this.functionLocalsKey(up))
            if (bound && bound.has(root)) return "member-read"
          } else if (this.scopeOwnBindings(up).has(root)) {
            return "member-read"
          }
          up = up.parent
        }
      }
      }
    }
    let cur: Node | null = leaf.parent
    while (cur) {
      if (cur.type === "function_definition") {
        const bound = locals.get(this.functionLocalsKey(cur))
        if (bound && bound.has(name)) return "local-binding-target"
      } else if (this.scopeOwnBindings(cur).has(name)) {
        // PY-D22 (round 11) — a comprehension's `for` target and a lambda's parameter are bindings
        // of their own scope, so an annotation naming one is bound by the SCOPE, not by the
        // project. Measured shape: wagtail's `any(...)` guard over
        // `[comp(...) for comp in comparison]` and saleor's `allowed_err` inside a comprehension
        // that binds it were published as `instanceof-check` / `annotation-type`, which claims the
        // name is a project-wide type.
        return "local-binding-target"
      }
      if (cur.type === "function_definition" || cur.type === "class_definition") {
        if (this.typeParameterNames(cur).has(name)) return "inline-type-parameter"
      }
      cur = cur.parent
    }
    return undefined
  }

  /**
   * The names a PEP-695 `type_parameter` clause binds — `def f[T]`, `class C[T: str]`, `type A[U]`.
   *
   * The clause is one node whose named children are `type` nodes, one per parameter, and each
   * parameter's NAME is the FIRST identifier in it: `TValue` is `type -> identifier`, and the
   * bounded form `T: str` is `type -> constrained_type -> type -> identifier` with the bound's
   * `str` following the name. Taking the first identifier therefore reads the name in every shape
   * the grammar produces without enumerating them, and never mistakes a BOUND (`str`) for a name.
   *
   * A def with no clause returns the empty set, so the caller's two checks cost one child scan per
   * enclosing def — bounded by the def's own direct children, not by its body.
   */
  private typeParameterNames(def: Node): Set<string> {
    const out = new Set<string>()
    for (let i = 0; i < def.namedChildCount; i++) {
      const c = def.namedChild(i)
      if (!c || c.type !== "type_parameter") continue
      for (let j = 0; j < c.namedChildCount; j++) {
        const tp = c.namedChild(j)
        if (!tp) continue
        const nm = this.firstIdentifier(tp)
        if (nm) out.add(nm)
      }
    }
    return out
  }

  /** The first `identifier` inside a subtree, in document order — or nothing. */
  private firstIdentifier(n: Node): string | undefined {
    if (n.type === "identifier") return n.text
    for (let i = 0; i < n.namedChildCount; i++) {
      const c = n.namedChild(i)
      if (!c) continue
      const found = this.firstIdentifier(c)
      if (found !== undefined) return found
    }
    return undefined
  }

  /**
   * A stable key for a function node, because a `Node` can never be one.
   *
   * The lane already learned this once and says so at `extractMemberUses`: web-tree-sitter hands
   * back a FRESH wrapper on every `.parent` / `.namedChild()` access — "identity never holds, every
   * `.parent` is a fresh object crossing the WASM boundary" — so a `Map<Node, …>` is a map no
   * lookup can hit. The pre-pass stores under the function's own start position instead, which is a
   * plain number pair on the underlying tree and is therefore identical across wrappers. (The first
   * version of this map keyed on the node and read `bare-name-callee` for every call in the file,
   * which the probe showed immediately — the reason codes were all one value.)
   */
  private functionLocalsKey(n: Node): string {
    return `${n.startPosition.row}:${n.startPosition.column}`
  }

  /**
   * Descend a binding TARGET through tuple/list pattern containers only, collecting the
   * `identifier` names it binds.
   *
   * `identifier` binds. A `tuple_pattern` / `list_pattern` / `pattern_list` (the bare `a, b`
   * form) and a `tuple` / `list` literal used as a target are CONTAINERS
   * whose elements bind. An `as_pattern_target` is the same question one level down —
   * `with open(...) as (a, b)` wraps the container in one — so it is descended too. Nothing
   * else is guessed at: a member or an index target (`self.x`, `d[k]`) binds a member or an
   * element rather than a bare name, and an expression is not a target at all.
   *
   * Extracted in round 10 so the `global`-write collector reads a target EXACTLY as PY-D14's
   * local collector does. The two helpers that read this shape separately is how the
   * `with_item` / `except_clause` bug below survived nine rounds.
   *
   * `typed_pattern` WAS IN THIS LIST AND ROUND 10 REMOVED IT, because `verify-fixture-coverage.ts`
   * flagged it as a DEAD LITERAL and the measurement agreed: no python fixture contains such a node,
   * the eight source shapes that could plausibly produce one (`def f(a: int)`, `with ... as (a, b)`,
   * `except E as e`, `match`/`case` with and without `as`, `for (a, b) in x`, a lambda default, a
   * bare `x: int`, `(a): int = 1`) all parse as `typed_parameter` / `as_pattern` / `tuple_pattern`
   * instead (`.tmp-py/typed-pattern-probe.mts`), and a walk of the whole corpus — 11,309 `.py` /
   * `.pyi` files, tree-sitter's own tree — found **0** occurrences
   * (`.tmp-py/typed-pattern-corpus.txt`). A branch that can never fire is a claim with no evidence,
   * which is the lesson round 9 wrote down when it removed the fabricated reference.
   *
   * ROUND 11 ADDED `list_splat_pattern`, and it is the SAME lesson read the other way: `a, *rest = f()`
   * binds `rest`, the probe (`.tmp-py/round11-shapes.mts`) shows the grammar spells that element
   * `list_splat_pattern` (a `pattern_list` child holding one `identifier`), and the walker did not
   * descend it — so `rest` was bound by no symbol and was not a function local either. It is covered
   * by a fixture, which is the condition this docstring sets for keeping a literal. `**kw` in a
   * target is NOT added: no python program binds one, so a `dictionary_splat_pattern` branch here
   * would be exactly the dead literal round 10 deleted.
   *
   * Returns NODES, not names, because a caller that has to publish a symbol needs the identifier's
   * own range (one declaration per name, each at its own position) while a caller that only needs
   * membership needs the set. Both read the SAME walk: one reader, so the two can never disagree
   * about what a binding target is.
   */
  private patternTargetNodes(target: Node | null | undefined): Node[] {
    const out: Node[] = []
    if (!target) return out
    const stack: Node[] = [target]
    while (stack.length > 0) {
      const t = stack.pop()!
      if (t.type === "identifier") { out.push(t); continue }
      if (t.type === "tuple_pattern" || t.type === "list_pattern" || t.type === "pattern_list" ||
          t.type === "as_pattern_target" || t.type === "list_splat_pattern" ||
          t.type === "list" || t.type === "tuple") {
        for (let i = 0; i < t.namedChildCount; i++) {
          const c = t.namedChild(i)
          if (c) stack.push(c)
        }
      }
    }
    return out
  }

  /** The names a binding TARGET binds — the name-only face of `patternTargetNodes`. */
  private addPatternTargets(target: Node | null | undefined, into: Set<string>): void {
    for (const n of this.patternTargetNodes(target)) into.add(n.text)
  }

  /**
   * The TARGET of an `as` binding on a `with_item` / `except_clause`, read from the shape the
   * grammar actually produces — which is NOT the shape this file read for nine rounds.
   *
   * MEASURED (`.tmp-py/global-shape-probe.mts`, round 10) on this grammar:
   *
   *     with open("x") as W:      with_item   value -> as_pattern -> as_pattern_target
   *     except Exception as V:    except_clause value -> as_pattern -> as_pattern_target
   *
   * Round 7's `collectFunctionLocals` read `childForFieldName("alias")` for the `with_item` case
   * and `childForFieldName("name")` for the `except_clause` case. BOTH ARE NULL on every real
   * node, so neither case ever fired: the two spellings were documented as collected while the
   * analyzer collected nothing, which is a claim with no falsifier — the same failure mode round 9
   * removed a fabrication with. A `with`/`except` target therefore stayed in no local set, and
   * every use of one was one reason code away from being read as a project-wide name.
   */
  private asBindingTarget(n: Node): Node | null {
    const pat = n.childForFieldName("value")
    if (pat?.type === "as_pattern") return this.findChildByType(pat, "as_pattern_target") ?? pat.namedChild(1)
    const nested = this.findChildByType(n, "as_pattern")
    if (nested) return this.findChildByType(nested, "as_pattern_target") ?? nested.namedChild(1)
    return null
  }

  /**
   * PY-D18 (round 10) — the names a function's OWN body creates in the MODULE namespace, keyed by
   * the node of the earliest creating write, for the pairs the source STATES: a `global X` in that
   * body plus a write to `X` in that same body that creates the binding.
   *
   * WHY THIS IS A RESOLUTION AND NOT AN EXCUSE. `global X; X = value` binds X in the MODULE
   * namespace — the file's own scope, a place the ontology can hold — so the name is publishable
   * as an ownerless module variable. Excusing it (a reason code that says "not resolvable") would
   * be weaker than the source allows: python named the scope, and the scope is this file.
   *
   * PRICED before it was written (`.tmp-py/price-globals9.py`, CPython's own `ast`): 397 pairs in
   * the corpus, 140 already module-bound, 257 that can carry a residual row, and a blast on the
   * round-9 UNEXPLAINED dump of 98 rows (8 calls + 90 references, every call `bare-name-callee`,
   * every reference `annotation-type`). Real shapes: cython's `Demos/benchmarks/run_benchmarks.py`
   * declares `global run_python` in `init()`, assigns it, and calls it from module level 40 lines
   * later; a sqlalchemy test module declares `global str30` inside a test function, assigns
   * `Annotated[...]`, and a nested class annotates against it.
   *
   * PRECISION, re-measured against CPython rather than assumed:
   *   * a CREATING write needs a VALUE. CPython: `exec("x: int", m.__dict__)` leaves `m.__dict__`
   *     without `x`, so an `assignment` with no `right` field (`X: T`) does NOT count here even
   *     though the price script counted it — the price was an upper bound, this is the rule.
   *   * `X += 1` is a READ-modify-write: it requires the binding to already exist, so
   *     `augmented_assignment` does not count. `del X` removes the binding, so
   *     `delete_statement` does not count.
   *   * OWN BODY ONLY. A nested `def`/`class` body is a different scope with its own `global`
   *     statements, and each nested function is visited by this same sweep as its own node — so
   *     nothing has to be inferred and nothing is inherited. A `lambda` or comprehension opens its
   *     own scope too.
   *   * the binding forms counted are the ones CPython binds a module name with: `X = …`,
   *     `X: T = …`, `for X in …`, `with … as X`, `except E as X`, `(X := …)`, and an `import`
   *     inside the function (which reaches the module namespace only after a `global` — exactly
   *     the gate this helper applies).
   */
  private collectGlobalWriteNames(rootNode: Node): Map<string, Node> {
    const out = new Map<string, Node>()
    const functions: Node[] = []
    const sweep: Node[] = [rootNode]
    while (sweep.length > 0) {
      const n = sweep.pop()!
      if (n.type === "function_definition") functions.push(n)
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) sweep.push(c)
      }
    }
    for (const fn of functions) {
      const declared = new Set<string>()
      const created = new Map<string, Node>()
      const note = (into: Set<string>, node: Node | null | undefined): void => {
        if (!node) return
        for (const nm of into) {
          const prev = created.get(nm)
          if (!prev || node.startIndex < prev.startIndex) created.set(nm, node)
        }
      }
      const stack: Node[] = []
      for (let i = 0; i < fn.namedChildCount; i++) {
        const c = fn.namedChild(i)
        if (!c) continue
        // The function's own NAME and its return annotation are not body statements.
        if (c.type === "identifier" || c.type === "type" || c.type === "parameters") continue
        stack.push(c)
      }
      while (stack.length > 0) {
        const n = stack.pop()!
        const t = n.type
        if (t === "function_definition" || t === "class_definition") continue
        if (t === "lambda" || t === "list_comprehension" || t === "set_comprehension" ||
            t === "dictionary_comprehension" || t === "generator_expression") continue
        switch (t) {
          case "global_statement":
            for (let i = 0; i < n.namedChildCount; i++) {
              const c = n.namedChild(i)
              if (c?.type === "identifier") declared.add(c.text)
            }
            break
          case "assignment": {
            if (!n.childForFieldName("right")) break
            const left = n.childForFieldName("left") ?? n.namedChild(0)
            const names = new Set<string>()
            this.addPatternTargets(left, names)
            note(names, left)
            break
          }
          case "for_statement": {
            const left = n.childForFieldName("left") ?? n.namedChild(0)
            const names = new Set<string>()
            this.addPatternTargets(left, names)
            note(names, left)
            break
          }
          case "with_item":
          case "except_clause": {
            const target = this.asBindingTarget(n)
            const names = new Set<string>()
            this.addPatternTargets(target, names)
            note(names, target)
            break
          }
          case "named_expression": {
            const target = n.childForFieldName("name") ?? n.namedChild(0)
            const names = new Set<string>()
            this.addPatternTargets(target, names)
            note(names, target)
            break
          }
          case "import_statement":
          case "import_from_statement": {
            const names = new Set<string>()
            this.addImportBoundNames(n, names)
            note(names, n)
            break
          }
          default:
            break
        }
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (c) stack.push(c)
        }
      }
      for (const nm of declared) {
        const w = created.get(nm)
        if (!w) continue
        const prev = out.get(nm)
        if (!prev || w.startIndex < prev.startIndex) out.set(nm, w)
      }
    }
    return out
  }

  /**
   * The names an import STATEMENT binds in the scope it appears in. `import a.b` binds `a` (the
   * first segment, not the whole dotted path); `import a.b as c` and `from m import S as R` bind
   * the ALIAS; `from m import S` binds `S`; a `from` clause's module half binds nothing; a
   * `wildcard_import` binds no single name (see PY-D19 for where those names are handled).
   *
   * Shared by PY-D18's write collector and its module-scope dedupe, so the two cannot drift on
   * what an import statement binds.
   */
  private addImportBoundNames(node: Node, into: Set<string>): void {
    let seenImport = node.type === "import_statement"
    for (let i = 0; i < node.childCount; i++) {
      const c = node.child(i)
      if (!c) continue
      if (c.type === "import") { seenImport = true; continue }
      if (!seenImport) continue
      if (c.type === "dotted_name") {
        const first = c.namedChild(0)
        if (first?.type === "identifier") into.add(first.text)
      } else if (c.type === "identifier") {
        into.add(c.text)
      } else if (c.type === "aliased_import") {
        const alias = c.childForFieldName("alias") ?? c.namedChild(c.namedChildCount - 1)
        if (alias?.type === "identifier") { into.add(alias.text); continue }
        const nm = c.childForFieldName("name") ?? c.namedChild(0)
        const first = nm?.namedChild(0) ?? nm
        if (first?.type === "identifier") into.add(first.text)
      }
    }
  }

  /**
   * THE MODULE-LEVEL IMPORT BINDINGS: every name this file's MODULE scope binds by an import,
   * mapped to the module that supplies it. The evidence `certifyImportEvidenceClaims` turns into
   * the arbiter's external claim.
   *
   * SCOPE IS THE POINT. It descends through module-level `if`/`try`/`with` blocks (an import
   * inside `try:` is still a module binding) but NOT into a `def`/`class`/`lambda`/comprehension
   * body: an import there binds a local (or a class attribute), not a module name, and claiming
   * a module-level relation for it would be a fact about a different scope. Relative imports are
   * skipped because they name THIS project, and `__future__` imports are skipped because they
   * bind no name at all — PY-D19's own ruling, stated at `extractImport`.
   *
   * The SHAPES read are the ones the grammar produces, not what the words look like:
   *
   *   import a.b               binds `a`      module `a.b`
   *   import a.b as c          binds `c`      module `a.b`
   *   from a.b import C        binds `C`      module `a.b`
   *   from a.b import C as D   binds `D`      module `a.b`
   *   from . import C          SKIPPED (relative)
   *   from a import *          binds no single name
   *
   * A duplicate binding (`from a import X` then `from b import X`) keeps the FIRST module in
   * file order, which is the one a reader reaches first and the one the later import replaces;
   * the ambiguity is why the claim is only ever a statement about where the LAST binding came
   * from. This is deliberately conservative: under-claiming cannot make a false statement.
   *
   * THE SHAPE COMES OUT OF THE SAME WALK, because the shape is a property of the binding and a
   * second walk would be a second chance to disagree with the first: `item` (`from a import b`),
   * `alias` (`from a import b as c`) or `namespace` (`import a` / `import a.b`). The `importedName`
   * claim can only be verified for the `item` shape — the gate's evidence map holds IMPORTED ITEM
   * names, so an alias or a namespace binding has no evidence to be found in. See
   * `PythonContext.moduleImportBindingShape`.
   */
  private collectModuleImportBindings(rootNode: Node) {
    const out = new Map<string, string>()
    const shapes = new Map<string, "item" | "alias" | "namespace">()
    const conditional = new Set<string>()
    const relative = new Map<string, { specifier: string; binding: string }>()
    const dataclasses = new Map<string, { kind: "item" | "module"; endIndex: number }>()
    const seenBindings = new Set<string>()
    let hasWildcard = false
    // THE BLOCK A CONDITIONAL IMPORT LIVES IN, so the refusal can be scoped to uses OUTSIDE it.
    // The nearest `block` ancestor is the clause body that holds the statement (`if`/`else`/`try`/
    // `except`/`finally`), which is exactly the region in which the binding is in force.
    const conditionalBlocks = new Map<string, Array<{ start: number; end: number }>>()
    // AND WHICH SPECIFIER EACH OF THOSE BLOCKS BINDS. A name bound in BOTH branches of one `if` has
    // two specifiers, and the map's first-wins value is whichever branch the LIFO walk reached
    // first — measured: `class A(Thing)` inside `if FLAG: from ext_one import Thing` was claimed with
    // **ext_two**, the `else` branch's module, because the walk visits the last child first. A claim
    // must state the specifier IN FORCE AT THE USE, so each conditional binding keeps its own range.
    const conditionalSites = new Map<string, Array<{ module: string; start: number; end: number }>>()
    const blockRangeOf = (statement: Node): { start: number; end: number } | undefined => {
      let n: Node | null = statement.parent
      while (n) {
        if (n.type === "block") {
          return { start: n.startPosition.row + 1, end: n.endPosition.row + 1 }
        }
        n = n.parent
      }
      return undefined
    }
    const put = (bound: string, module: string, shape: "item" | "alias" | "namespace", statement: Node, item?: string, isConditional = false): void => {
      if (bound.length === 0 || module.length === 0) return
      // A RELATIVE IMPORT'S LOCAL BINDING, kept for the claim the index scopes. Emitted UNCONDITIONALLY
      // this cost 73,291 resolutions (PY-D43); behind `symbolCounts > 1` it cannot displace one, because
      // that is a name the model is guaranteed not to answer.
      if (module.startsWith(".") && !relative.has(bound)) relative.set(bound, { specifier: module, binding: bound })
      if (isConditional) {
        conditional.add(bound)
        const range = blockRangeOf(statement)
        if (range) {
          const list = conditionalBlocks.get(bound) ?? []
          list.push(range)
          conditionalBlocks.set(bound, list)
          if (!module.startsWith(".")) {
            const sites = conditionalSites.get(bound) ?? []
            sites.push({ module, start: range.start, end: range.end })
            conditionalSites.set(bound, sites)
          }
        }
      }
      if (!module.startsWith(".") && !out.has(bound)) { out.set(bound, module); shapes.set(bound, shape) }
      if (seenBindings.has(bound)) dataclasses.delete(bound)
      else if (statement.parent?.id === rootNode.id && module === "dataclasses" && (item === undefined || item === "dataclass")) {
        dataclasses.set(bound, { kind: item === undefined ? "module" : "item", endIndex: statement.endIndex })
      }
      seenBindings.add(bound)
    }
    const stack: Array<{ node: Node; conditional: boolean }> = [{ node: rootNode, conditional: false }]
    while (stack.length > 0) {
      const entry = stack.pop()!
      const n = entry.node
      const isConditional = entry.conditional ||
        n.type === "if_statement" || n.type === "try_statement" || n.type === "match_statement" ||
        n.type === "for_statement" || n.type === "while_statement"
      if (n.type === "function_definition" || n.type === "class_definition") {
        const name = n.childForFieldName("name")?.text
        if (name) { seenBindings.add(name); dataclasses.delete(name) }
      }
      if (n.type === "function_definition" || n.type === "class_definition" || n.type === "lambda" ||
          n.type === "list_comprehension" || n.type === "set_comprehension" ||
          n.type === "dictionary_comprehension" || n.type === "generator_expression") continue
      if (n.type === "future_import_statement") continue
      if (n.type === "import_statement") {
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (!c) continue
          if (c.type === "dotted_name") {
            const first = c.namedChild(0)
            if (first?.type === "identifier") put(first.text, c.text, "namespace", n, undefined, isConditional)
          } else if (c.type === "aliased_import") {
            const nm = c.childForFieldName("name") ?? c.namedChild(0)
            const alias = c.childForFieldName("alias") ?? c.namedChild(c.namedChildCount - 1)
            const module = nm?.text ?? ""
            const bound = alias?.type === "identifier" ? alias.text : module.split(".")[0] ?? ""
            if (module.length > 0 && bound.length > 0) put(bound, module, "alias", n, undefined, isConditional)
          }
        }
        continue
      }
      if (n.type === "import_from_statement") {
        // THE MODULE IS THE FIRST named child of type dotted_name/relative_import; every OTHER
        // named child is an ITEM. The `import` keyword is an ANONYMOUS token, not a named child —
        // the first version of this loop waited for `sawImport` and therefore recorded NO item of
        // ANY `from` import (the whole class of `from pathlib import Path` bindings was missing,
        // which the fixture caught immediately). The module is skipped by NODE ID, not by text,
        // for the reason round 18 states at `extractImport`: `from datetime import datetime`
        // spells the module and the item with the same string.
        let module = ""
        let moduleId: number | undefined
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (!c) continue
          if (c.type === "relative_import" || c.type === "dotted_name") {
            module = c.text
            moduleId = c.id
            break
          }
        }
        // A relative import names this project's own tree; `__future__` handles itself above.
        if (module.length === 0) continue
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (!c) continue
          if (moduleId !== undefined && c.id === moduleId) continue
          if (c.type === "identifier" || c.type === "dotted_name") {
            put(c.text, module, "item", n, c.text, isConditional)
          } else if (c.type === "aliased_import") {
            const nm = c.childForFieldName("name") ?? c.namedChild(0)
            const alias = c.childForFieldName("alias") ?? c.namedChild(c.namedChildCount - 1)
            const item = nm?.text ?? ""
            const bound = alias?.type === "identifier" ? alias.text : item
            if (item.length > 0) put(bound, module, "alias", n, item, isConditional)
          }
          if (c.type === "wildcard_import") hasWildcard = true
        }
        continue
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) stack.push({ node: c, conditional: isConditional })
      }
    }
    if (hasWildcard) dataclasses.clear()
    return { bindings: out, shapes, dataclasses, conditional, conditionalBlocks, conditionalSites, relative }
  }

  /**
   * THE LEXICAL SCOPES, with line ranges: every `def`, `lambda` and comprehension node, paired
   * with the names ITS OWN scope binds. Read by `certifyImportEvidenceClaims` to ask whether a
   * route root is a LOCAL at the edge's own line.
   *
   * The `def` bindings come from `functionLocals` (PY-D14's pre-pass); the lambda/comprehension
   * bindings come from `scopeOwnBindings` (PY-D22's reader), so the two scopes are read by the
   * functions that already own those rules rather than re-derived here. Ranges NEST, so a check
   * that walks every scope containing the line sees an enclosing function's binding from inside
   * a nested def, which is python's LEGB rule rather than an approximation of it.
   */
  private collectFunctionScopes(
    rootNode: Node,
    locals: Map<string, Set<string>>,
  ): Array<{ startLine: number; endLine: number; bound: Set<string> }> {
    const out: Array<{ startLine: number; endLine: number; bound: Set<string> }> = []
    const stack: Node[] = [rootNode]
    while (stack.length > 0) {
      const n = stack.pop()!
      if (n.type === "function_definition") {
        out.push({
          startLine: n.startPosition.row + 1,
          endLine: n.endPosition.row + 1,
          bound: locals.get(this.functionLocalsKey(n)) ?? new Set<string>(),
        })
      } else if (n.type === "lambda" || n.type === "list_comprehension" || n.type === "set_comprehension" ||
                 n.type === "dictionary_comprehension" || n.type === "generator_expression") {
        out.push({
          startLine: n.startPosition.row + 1,
          endLine: n.endPosition.row + 1,
          bound: this.scopeOwnBindings(n),
        })
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) stack.push(c)
      }
    }
    return out
  }

  /**
   * RECEIVER TYPING FROM STATIC EVIDENCE — the analyzer half of the owner channel's extension.
   *
   * THE CHANNEL ALREADY EXISTS AND IS AUTHORITATIVE IN PRODUCTION:
   * `src/ast/member-owner-resolution.ts` (`claimOwnerCarryingTargets` + `resolveMemberTargetsByOwner`,
   * called from both resolution paths in `parallel-indexer.ts`) reads `metadata.owner`, requires it to
   * name exactly one class-like symbol, resolves the member from that owner's candidates with a
   * per-type kind filter, walks the owner's ancestors through `brain_symbol.super_types`, and
   * WITHDRAWS the name-based binding for owner-carrying rows. This lane already publishes that key
   * for `self.m()` / `cls.m()`; this pass publishes it for the receivers whose type the SOURCE writes
   * down, so the same store rule can narrow those rows too.
   *
   * THREE EVIDENCE CLASSES, and each is emitted only where the syntax PROVES the type:
   *
   *   self        `self` / `cls` — the enclosing class. Already published; tagged here so the
   *               evidence column can price the pre-existing emission beside the new ones.
   *   annotation  a PARAMETER annotation that is a single bare identifier (`def f(x: Foo)` ->
   *               `x.m()` is a member of Foo). A dotted/aliased/subscripted annotation proves no
   *               single class name and is refused rather than guessed at.
   *   assignment  a SINGLE binding `x = Foo(...)` (or `with Foo() as x`) in one lexical scope, where
   *               Foo is class-like — and NO other binding of `x` in that scope (a second assignment,
   *               a for/with/except target, a walrus, a del or a global/nonlocal declaration all
   *               make the receiver's type a maybe, and a maybe is not an owner). A second
   *               assignment could legally produce the same type; refusing it is the conservative
   *               direction, because the store WITHDRAWS the name binding for an owner-carrying row.
   *
   * WHAT "CLASS-LIKE" MEANS HERE, exactly: a class this file DECLARES (`ctx.declaredTypes`), or —
   * only on a `complete === true` project index — a name the index records as `typeNodes: "class"`.
   * A name that is merely capitalised is not evidence: the channel's rule is "the owner names
   * exactly one class-like symbol", and a wrong owner is worse than a missing one (Lead's ruling).
   *
   * SCOPING IS LEXICAL, not file-wide: hints are collected per function body (nested functions
   * excluded — their bindings are theirs) with line ranges, and looked up from the INNERMOST
   * containing scope outward, then the module. A name declared at module scope is visible everywhere
   * unless shadowed; a parameter is visible only in its own body. Under-claiming is deliberate: the
   * fixture pins that a name rebound in the same body gets NO owner rather than the first type.
   */
  private collectReceiverTypeHints(rootNode: Node, ctx: PythonContext, context?: ASTEngine.AnalyzeContext): void {
    const index = context?.projectIndex
    const classLike = (name: string): boolean => {
      if (name === "") return false
      if (ctx.declaredTypes.has(name)) return true
      return index?.complete === true && index.typeKinds?.get(name) === "class"
    }
    /**
     * MODULE-LEVEL TYPE ALIASES (PY-R4-01): `OrderList = list[Order]` (and PEP 695
     * `type OrderList = list[Order]`) names a type expression under a short name. The
     * annotation `items: OrderList` is then the same static statement as
     * `items: list[Order]` — the alias is resolved to its written VALUE so the existing
     * readers answer correctly. Only a module-level `NAME = <type expression>` whose RHS
     * is itself a pure type expression (identifier / dotted / generic / union / `|`)
     * qualifies; a runtime assignment (`X = make_thing()`) is NOT an alias. A name
     * assigned more than once at module level is a maybe and is dropped.
     */
    const typeAliases = new Map<string, Node>()
    {
      const aliasCount = new Map<string, number>()
      const isTypeExpr = (n: Node | null | undefined): boolean => {
        if (!n) return false
        let v: Node = n
        if (v.type === "type") {
          const inner = v.namedChild(0)
          if (!inner) return false
          v = inner
        }
        if (v.type === "identifier" || v.type === "string" || v.type === "none") return true
        if (v.type === "dotted_name") return true
        if (v.type === "attribute") return true
        if (v.type === "subscript") return v.namedChildCount >= 1 && isTypeExpr(v.namedChild(0))
        if (v.type === "generic_type") return isTypeExpr(v.namedChild(0))
        if (v.type === "union_type" || v.type === "binary_operator") {
          for (let i = 0; i < v.namedChildCount; i++) if (!isTypeExpr(v.namedChild(i))) return false
          return true
        }
        if (v.type === "parenthesized_expression") return isTypeExpr(v.namedChild(0))
        return false
      }
      for (let si = 0; si < rootNode.namedChildCount; si++) {
        const stmt = rootNode.namedChild(si)
        if (!stmt) continue
        const a = stmt.type === "expression_statement" ? stmt.namedChild(0) : stmt
        if (a?.type === "assignment") {
          const left = a.childForFieldName("left")
          const right = a.childForFieldName("right")
          if (left?.type === "identifier" && left.text && isTypeExpr(right)) {
            aliasCount.set(left.text, (aliasCount.get(left.text) ?? 0) + 1)
            if (!typeAliases.has(left.text)) typeAliases.set(left.text, right!)
          }
          continue
        }
        // PEP 695 `type OrderList = list[Order]` (a `type_alias_statement`).
        if (a?.type === "type_alias_statement") {
          const left = a.namedChild(0)
          let value: Node | null = null
          for (let i = a.namedChildCount - 1; i >= 0; i--) {
            const c = a.namedChild(i)
            if (c && c.type === "type") { value = c; break }
          }
          if (left?.type === "identifier" && left.text && value && isTypeExpr(value)) {
            aliasCount.set(left.text, (aliasCount.get(left.text) ?? 0) + 1)
            if (!typeAliases.has(left.text)) typeAliases.set(left.text, value)
          }
        }
      }
      for (const [nm, count] of aliasCount) if (count > 1) typeAliases.delete(nm)
    }
    const resolveAliasNode = (typeNode: Node | null): Node | undefined => {
      if (!typeNode) return undefined
      const inner = typeNode.type === "type" ? typeNode.namedChild(0) : typeNode
      if (!inner) return undefined
      if (inner.type === "identifier" && typeAliases.has(inner.text)) return typeAliases.get(inner.text)
      return undefined
    }
    // AN ALIAS NAME IS NOT A CLASS: `Alias = list[Order]` read by `annotationOwnerName`
    // returns the STRING `Alias`, which is not class-like. So the alias is resolved FIRST
    // (when the type node IS an alias name); a non-alias read falls straight through.
    const ownerOfType = (typeNode: Node | null): string | undefined => {
      const viaAlias = resolveAliasNode(typeNode)
      if (viaAlias !== undefined) {
        const resolved = this.annotationOwnerName(viaAlias)
        if (resolved !== undefined) return resolved
      }
      return this.annotationOwnerName(typeNode)
    }
    const elementOfType = (typeNode: Node | null): string | undefined => {
      const viaAlias = resolveAliasNode(typeNode)
      if (viaAlias !== undefined) {
        const resolved = this.annotationElementOwnerFn(viaAlias)
        if (resolved !== undefined) return resolved
      }
      return this.annotationElementOwnerFn(typeNode)
    }
    /**
     * `w = cast(Widget, raw)` / `w = typing.cast("Widget", raw)` (PY-R4-01): the first
     * argument of a `typing.cast` call states the receiver's type, exactly as an
     * annotation does. The callee must be PROVEN to be typing's `cast` — the file's own
     * import binding, the same proof `typingCalleeName` uses for the reference type walk —
     * so a project function named `cast` proves nothing.
     */
    const castOwner = (value: Node | null): string | undefined => {
      if (!value) return undefined
      let v: Node = value
      if (v.type === "await") {
        const inner = v.namedChild(0)
        if (!inner) return undefined
        v = inner
      }
      if (v.type !== "call") return undefined
      const fn = v.childForFieldName("function") ?? v.namedChild(0)
      if (!fn) return undefined
      if (this.typingCalleeName(fn, ctx) !== "cast") return undefined
      const args = v.childForFieldName("arguments") ?? v.namedChild(1)
      if (!args) return undefined
      const first = args.namedChild(0)
      if (!first || first.type === "keyword_argument") return undefined
      return ownerOfType(first)
    }
    type Hint = { owner: string; evidence: "annotation" | "assignment" | "annotation-element" | "return-annotation" }
    type Scope = { startLine: number; endLine: number; hints: Map<string, Hint>; indexed: Map<string, string>; narrowed: Array<{ name: string; owner: string; startLine: number; endLine: number }> }
    const scopes: Scope[] = []
    /**
     * PY-R4-02: the element type of an ANNOTATED SELF ATTRIBUTE (`self.orders: list[Order]`),
     * keyed `${enclosingClass}.${field}`. This types the loop ELEMENT of `for o in self.orders`
     * only — the attribute's own member access (`self.orders.append`) keeps no owner, which is
     * the pinned negative of the owner channel.
     */
    const selfAttrElement = new Map<string, string>()
    /**
     * PY-R5-01: the element/value owner of an annotated SELF container attribute, keyed
     * `${Class}.${field}` (`self.cache: dict[str, Widget]` -> Widget, `self.items: list[Widget]`
     * -> Widget). Read for an INDEXED receiver `self.cache["a"]`; the attribute's own member
     * access (`self.cache.get`) stays unowned, the pinned negative.
     */
    const selfAttrIndexed = new Map<string, string>()
    // Scan EVERY `self.<field>: <container>` annotation in the file first (any method), keyed
    // `Class.field` by the enclosing class — an attribute annotated in `__init__` is read in
    // every method of the same class.
    {
      const scanSelf = (n: Node, cls: string | undefined): void => {
        if (n.type === "function_definition") {
          const nm = n.childForFieldName("name")?.text ?? ""
          if (nm) {
            const body = n.childForFieldName("body") ?? this.findChildByType(n, "block")
            const visitBody = (m: Node): void => {
              if (m.type === "function_definition" || m.type === "lambda" || m.type === "class_definition") return
              if (m.type === "assignment") {
                const lhs = m.childForFieldName("left")
                const annType = m.childForFieldName("type")
                if (lhs?.type === "attribute" && annType && cls) {
                  const obj = lhs.childForFieldName("object") ?? lhs.namedChild(0)
                  const attr = lhs.childForFieldName("attribute") ?? lhs.namedChild(lhs.namedChildCount - 1)
                  if (obj?.type === "identifier" && (obj.text === "self" || obj.text === "cls") && attr?.text) {
                    const el = this.annotationElementOwnerFn(annType)
                    if (el !== undefined && classLike(el)) selfAttrElement.set(`${cls}.${attr.text}`, el)
                    // An INDEXED receiver `self.cache["a"]` / `self.items[0]` takes the mapping
                    // VALUE or the sequence ELEMENT — both are the one "indexable" fact.
                    const mapped = this.annotationMappingValueOwnerFn(annType)
                    const indexedOwner = el ?? mapped
                    if (indexedOwner !== undefined && classLike(indexedOwner)) selfAttrIndexed.set(`${cls}.${attr.text}`, indexedOwner)
                  }
                }
              }
              for (let i = 0; i < m.namedChildCount; i++) {
                const c = m.namedChild(i)
                if (c) visitBody(c)
              }
            }
            if (body) visitBody(body)
          }
        }
        let nextCls = cls
        if (n.type === "class_definition") {
          nextCls = n.childForFieldName("name")?.text ?? cls
          // CLASS-BODY ANNOTATED ATTRIBUTE: `class Service: items: list[Order]` names the same
          // container element for every `for o in self.items:` in the class.
          const cbody = n.childForFieldName("body")
          if (cbody && nextCls) {
            for (let i = 0; i < cbody.namedChildCount; i++) {
              const st = cbody.namedChild(i)
              if (!st) continue
              const a = st.type === "expression_statement" ? st.namedChild(0) : st
              if (a?.type !== "assignment") continue
              const left = a.childForFieldName("left")
              const annType = a.childForFieldName("type")
              if (left?.type !== "identifier" || !left.text || !annType) continue
              const el = this.annotationElementOwnerFn(annType)
              if (el !== undefined && classLike(el)) selfAttrElement.set(`${nextCls}.${left.text}`, el)
              const mapped = this.annotationMappingValueOwnerFn(annType)
              const indexedOwner = el ?? mapped
              if (indexedOwner !== undefined && classLike(indexedOwner)) selfAttrIndexed.set(`${nextCls}.${left.text}`, indexedOwner)
            }
          }
        }
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (c) scanSelf(c, nextCls)
        }
      }
      scanSelf(rootNode, undefined)
    }

    /**
     * THE CLASS AN ANNOTATION NAMES, when it names exactly ONE — or undefined.
     *
     * The first version read only a bare identifier (`x: Foo`) and refused everything else, which
     * was honest but left three shapes on the floor that the source writes down just as plainly:
     *
     *   `x: "Foo"`              a FORWARD REFERENCE — the same class, spelled as a string literal
     *                           (read through the module-scope character-scan predicates, the same
     *                           ones the `__getattr__` reader uses)
     *   `x: Optional[Foo]`      `typing.Optional` / `typing.Union` with exactly ONE named type and
     *   `x: Union[Foo, None]`   nothing but `None` beside it — the receiver is Foo-or-None, and a
     *                           member read on it is Foo's member when it is not None
     *   `x: Foo | None`         the PEP 604 union spelling of the second case
     *
     * REFUSED, because each proves no single owner: two or more named classes (`Union[A, B]`,
     * `A | B`), a CONTAINER (`list[Foo]` — the receiver is the list, not a Foo), and any other
     * expression. The rule is the same one the assignment branch applies: a maybe is not an owner,
     * and a wrong owner is worse than a missing one because the store withdraws the name binding.
     */
    /**
     * THE ELEMENT TYPE OF A CONTAINER ANNOTATION — `list[Widget]` -> Widget, `tuple[Widget, ...]` ->
     * Widget — or undefined when the annotation is not a container of exactly one named type.
     *
     * This is what makes a STATIC LOOP VARIABLE provable: `for x in xs:` where `xs: list[Widget]`
     * binds `x` to the element type, which is Python's own typing rule rather than an inference.
     * The reader is separate from `annotationOwnerName` on purpose — that one refuses containers
     * precisely because the RECEIVER of `xs.render()` is the list and not an element, and that
     * refusal stays; the container only types an ELEMENT read, never the container itself.
     *
     * REFUSED: an unparameterised container (`xs: list`), a mapping (the value/keys are not the
     * iteration element of `for x in d` — keys are, and the key type of `dict[str, Foo]` is str,
     * not a class), a tuple of two or more named types (the element is a union — a maybe), and any
     * nested container (`list[list[Widget]]` types the element as `list[Widget]`, not Widget).
     */
    const CONTAINER_HEADS = new Set([
      "list", "List", "set", "Set", "frozenset", "FrozenSet", "Sequence", "MutableSequence",
      "Iterable", "Iterator", "Collection", "Deque", "deque", "AbstractSet",
    ])
    const annotationElementOwner = (typeNode: Node | null): string | undefined => {
      if (!typeNode) return undefined
      // The annotation FIELD is a `type` wrapper node around the real type expression — the same
      // one-level unwrap `annotationOwnerName` handles by recursing children; measured shape:
      // `typed_parameter -> type -> generic_type(list, type_parameter -> type -> identifier)`.
      if (typeNode.type === "type") {
        const inner = typeNode.namedChild(0)
        return inner ? annotationElementOwner(inner) : undefined
      }
      const genericArgs = (m: Node): Node[] => {
        const args: Node[] = []
        for (let i = 1; i < m.namedChildCount; i++) {
          const p = m.namedChild(i)
          if (!p) continue
          if (p.type === "type_parameter") {
            for (let j = 0; j < p.namedChildCount; j++) {
              const c = p.namedChild(j)
              if (c) args.push(c)
            }
          } else args.push(p)
        }
        return args
      }
      if (typeNode.type === "generic_type") {
        const head = typeNode.namedChild(0)
        const headName = head?.type === "identifier" ? head.text : undefined
        if (!headName) return undefined
        const args = genericArgs(typeNode)
        if (headName === "tuple" || headName === "Tuple") {
          if (args.length === 1) return ownerOfType(args[0]!)
          // the variadic spelling: the trailing `...` arrives as a `type` node whose text IS
          // "...", not an `ellipsis` node (probed on the pinned wasm)
          if (args.length === 2 && String(args[1]!.text).trim() === "...") return ownerOfType(args[0]!)
          return undefined
        }
        if (!CONTAINER_HEADS.has(headName) || args.length !== 1) return undefined
        return ownerOfType(args[0]!)
      }
      return undefined
    }

    /** `Foo(...)` -> `Foo` when Foo is class-like; an await-wrapped call is unwrapped once. */
    const constructorOwner = (value: Node | null): string | undefined => {
      if (!value) return undefined
      let v: Node = value
      if (v.type === "await") {
        const inner = v.namedChild(0)
        if (!inner) return undefined
        v = inner
      }
      if (v.type !== "call") return undefined
      const fn = v.childForFieldName("function") ?? v.namedChild(0)
      if (!fn) return undefined
      if (fn.type === "identifier") return classLike(fn.text) ? fn.text : undefined
      // MODULE-QUALIFIED CONSTRUCTOR (`w = helpers.Widget()`): the callee is an attribute, and the
      // class being constructed is its LEAF when that leaf names a class-like type. The qualified
      // spelling does not change what is constructed — `pkg.Widget(...)` constructs `Widget` — and
      // the assignment evidence rule is the same one-binding rule as the bare form. A qualified
      // FACTORY (`x = helpers.make_widget()`) is refused by the same test: the leaf is not a
      // class-like name, so its return type is written nowhere.
      if (fn.type === "attribute") {
        const leaf = fn.childForFieldName("attribute") ?? fn.namedChild(fn.namedChildCount - 1)
        if (!leaf || leaf.type !== "identifier") return undefined
        return classLike(leaf.text) ? leaf.text : undefined
      }
      return undefined
    }

    /**
     * THE RETURN ANNOTATION OF EVERY IN-FILE FUNCTION, BY BARE NAME — `def make_widget() -> Widget:`
     * is the source writing the type of whatever `make_widget()` returns. This is what makes a
     * call-result receiver provable: `w = make_widget(); w.render()` has a class-like type the
     * source states, symmetrically with `w: Widget`. A `@staticmethod`/`@classmethod`/plain method
     * with a return annotation is read the same way (`Factory.create()` -> Svc).
     *
     * REFUSED: a name declared as a function more than once in the file (two same-named defs with
     * different returns are a maybe), a return annotation naming no single class-like type (two
     * names / a union of two / a container), and any name the file does not define as a function.
     * The reader is read-only on the same tree; it never invents a name.
     */
    /**
     * THE RETURN ANNOTATION OF AN IN-FILE FUNCTION OR METHOD, keyed so a method name does not
     * collide across classes: a module-level function by its bare name (`make`), and a class
     * method by `Class.method` (`Widget.create`). `x = Widget.create()` / `x = self.make()` is a
     * receiver whose type the source writes down, symmetrically with `w: Widget`.
     *
     * REFUSED: a key with more than one declaration (or a differently-annotated sibling), a
     * def with NO return annotation (a same-named def could return anything), and a return
     * naming no single class-like type. A module-qualified call (`helpers.make()`) is out of
     * scope — the module is unread, so its return is not known here.
     */
    const returnOwnerByKey = new Map<string, string>()
    const returnElementByKey = new Map<string, string>()
    {
      // ONE pass fills both return-annotation maps (PY-R4-06 perf): the owner map and the
      // container-ELEMENT map read the same `function_definition` return annotations, so the
      // two walks this code used to run over the whole tree are one.
      const ambiguousOwner = new Set<string>()
      const ambiguousElement = new Set<string>()
      const defCount = new Map<string, number>()
      const visit = (n: Node, enclosing: string | undefined): void => {
        if (n.type === "function_definition") {
          const nm = n.childForFieldName("name")
          const rt = n.childForFieldName("return_type")
          if (nm?.text) {
            const key = enclosing ? `${enclosing}.${nm.text}` : nm.text
            defCount.set(key, (defCount.get(key) ?? 0) + 1)
            const owner = ownerOfType(rt)
            if (!rt || !owner || !classLike(owner)) {
              ambiguousOwner.add(key)
            } else if (returnOwnerByKey.has(key) && returnOwnerByKey.get(key) !== owner) {
              ambiguousOwner.add(key)
            } else {
              returnOwnerByKey.set(key, owner)
            }
            const el = elementOfType(rt)
            if (!rt || !el || !classLike(el)) {
              ambiguousElement.add(key)
            } else if (returnElementByKey.has(key) && returnElementByKey.get(key) !== el) {
              ambiguousElement.add(key)
            } else {
              returnElementByKey.set(key, el)
            }
          }
        }
        let nextEnclosing = enclosing
        if (n.type === "class_definition") {
          const cn = n.childForFieldName("name")
          nextEnclosing = cn?.text ?? enclosing
        }
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (c) visit(c, nextEnclosing)
        }
      }
      visit(rootNode, undefined)
      // ANY key declared more than once is a maybe even when every def agrees: a decorator or
      // condition could pick either body, and the annotation is a claim about one of them.
      for (const [key, count] of defCount) {
        if (count > 1) { ambiguousOwner.add(key); ambiguousElement.add(key) }
      }
      for (const key of ambiguousOwner) returnOwnerByKey.delete(key)
      for (const key of ambiguousElement) returnElementByKey.delete(key)
    }
    ctx.returnAnnotationOwner = returnOwnerByKey

    /**
     * THE FUNCTION-OR-METHOD KEY of a receiver CALL — the one key both return-annotation maps are
     * consulted with. `make()` -> `make`; `Widget.create()` -> `Widget.create`; `self.make()` /
     * `cls.make()` -> `<enclosing class>.make`. Any other shape (module-qualified unread module,
     * call-of-call, subscript) is undefined and refused rather than guessed.
     */
    const returnKeyOfCall = (value: Node | null, enclosing: string | undefined): string | undefined => {
      if (!value) return undefined
      let v: Node = value
      if (v.type === "await") {
        const inner = v.namedChild(0)
        if (!inner) return undefined
        v = inner
      }
      if (v.type !== "call") return undefined
      const fn = v.childForFieldName("function") ?? v.namedChild(0)
      if (!fn) return undefined
      if (fn.type === "identifier") return fn.text
      if (fn.type === "attribute") {
        const obj = fn.childForFieldName("object") ?? fn.namedChild(0)
        const attr = fn.childForFieldName("attribute") ?? fn.namedChild(fn.namedChildCount - 1)
        if (!obj || obj.type !== "identifier" || attr?.type !== "identifier") return undefined
        if (obj.text === "self" || obj.text === "cls") {
          return enclosing ? `${enclosing}.${attr.text}` : undefined
        }
        return ctx.declaredTypes.has(obj.text) ? `${obj.text}.${attr.text}` : undefined
      }
      return undefined
    }

    /** The element type of a call whose callee has an annotated container return. */
    const callReturnElementOwner = (value: Node | null, enclosing: string | undefined): string | undefined => {
      const key = returnKeyOfCall(value, enclosing)
      return key === undefined ? undefined : returnElementByKey.get(key)
    }

    /** `make_widget()` / `Widget.create()` / `self.make()` / `cls.make()` -> annotated return owner. */
    const callReturnOwner = (value: Node | null, enclosing: string | undefined): string | undefined => {
      const key = returnKeyOfCall(value, enclosing)
      return key === undefined ? undefined : returnOwnerByKey.get(key)
    }

    /** Bindings of one lexical body, with the single-binding guard applied at the end. */
    /**
     * The INDEXED-RECEIVER map for one body: `d: dict[str, Widget]` -> `d` -> Widget, and
     * `xs: list[Widget]` -> `xs` -> Widget (PY-R5-01). Separate from the `hints` map because a
     * container name is NOT a class-like receiver (`d.render()` must stay unowned) — only a
     * SUBSCRIPT of it yields the value/element type. Refused: an unparameterised container, a
     * union, a nested container (`list[list[W]]` -> no single class), a mapping value that is a
     * union. `elementOrValue` covers both a sequence element and a mapping value.
     */
    const containerIndexedOwner = (typeNode: Node | null): string | undefined => {
      const el = elementOfType(typeNode)
      if (el !== undefined) return el
      const viaAlias = resolveAliasNode(typeNode)
      if (viaAlias !== undefined) {
        const mapped = this.annotationMappingValueOwnerFn(viaAlias)
        if (mapped !== undefined) return mapped
      }
      return this.annotationMappingValueOwnerFn(typeNode)
    }
    const collectBody = (body: Node | null, parameters: Node | null, enclosingClass?: string): { hints: Map<string, Hint>; indexed: Map<string, string>; narrowed: Array<{ name: string; owner: string; startLine: number; endLine: number }> } => {
      const seen = new Map<string, { count: number; owner?: string; evidence?: "annotation" | "assignment" | "return-annotation" }>()
      const bump = (name: string, owner?: string, evidence?: "annotation" | "assignment" | "return-annotation") => {
        if (name === "") return
        const e = seen.get(name) ?? { count: 0 }
        e.count++
        if (owner !== undefined && e.owner === undefined) {
          e.owner = owner
          e.evidence = evidence
        }
        seen.set(name, e)
      }
      if (parameters) {
        for (let i = 0; i < parameters.namedChildCount; i++) {
          const p = parameters.namedChild(i)
          if (!p) continue
          if (p.type === "identifier") { bump(p.text); continue }
          if (p.type === "typed_parameter" || p.type === "typed_default_parameter") {
            const nameNode = p.childForFieldName("name") ?? this.findChildByType(p, "identifier")
            const typeNode = p.childForFieldName("type") ?? this.findChildByType(p, "type")
            const owner = ownerOfType(typeNode)
            if (nameNode) bump(nameNode.text, owner && classLike(owner) ? owner : undefined, "annotation")
            continue
          }
          if (p.type === "default_parameter") {
            const nameNode = p.childForFieldName("name") ?? this.findChildByType(p, "identifier")
            if (nameNode) bump(nameNode.text)
            continue
          }
          if (p.type === "list_splat_pattern" || p.type === "dictionary_splat_pattern") {
            for (const t of this.patternTargetNodes(p)) bump(t.text)
          }
        }
      }
      const walk = (n: Node): void => {
        // A nested function/lambda/class has its OWN bindings; its uses are closure reads of THIS
        // scope, which the outer hint legitimately answers — so stop descending, do not skip the
        // name entirely.
        if (n.type === "function_definition" || n.type === "lambda" || n.type === "class_definition") return
        if (n.type === "assignment") {
          // AN ANNOTATED ASSIGNMENT TO A SELF ATTRIBUTE (`self.orders: list[Order] = []`)
          // states a container element type for a later `for o in self.orders:` loop
          // (PY-R4-02). This only types the loop ELEMENT, never the attribute's own member
          // access — `self.orders.append` keeps NO owner (pinned). Recorded separately from
          // the identifier-binding map because `self.x` is not a local name.
          // AN ANNOTATED ASSIGNMENT STATES THE TYPE IN THE SOURCE: `z: Foo = make()` proves the
          // receiver as squarely as a parameter annotation does, so it is ANNOTATION evidence and
          // it outranks the constructor reading of the right-hand side (which may be a factory
          // call whose return type is written nowhere). Only when there is no usable annotation
          // does the `x = Foo(...)` constructor path decide.
          const annotated = ownerOfType(n.childForFieldName("type"))
          if (annotated !== undefined && classLike(annotated)) {
            for (const t of this.patternTargetNodes(n.childForFieldName("left"))) bump(t.text, annotated, "annotation")
          } else {
            const ctorOwner = constructorOwner(n.childForFieldName("right"))
            const cast = ctorOwner === undefined ? castOwner(n.childForFieldName("right")) : undefined
            const owner = ctorOwner ?? cast ?? callReturnOwner(n.childForFieldName("right"), enclosingClass)
            // `cast(Widget, x)` states a type the way an annotation does — the existing
            // `annotation` evidence kind, not `return-annotation` (which is about a callee's
            // return type).
            const evidence: "assignment" | "annotation" | "return-annotation" =
              ctorOwner !== undefined ? "assignment" : cast !== undefined ? "annotation" : "return-annotation"
            for (const t of this.patternTargetNodes(n.childForFieldName("left"))) bump(t.text, owner, evidence)
          }
        } else if (n.type === "augmented_assignment") {
          for (const t of this.patternTargetNodes(n.childForFieldName("left"))) bump(t.text)
        } else if (n.type === "named_expression") {
          const nameNode = n.childForFieldName("name")
          const value = n.childForFieldName("value") ?? n.namedChild(n.namedChildCount - 1)
          // A walrus binds the value it assigns, so the same static read as `x = f()` applies:
          // `(w := get_widget())` with `-> Widget` makes `w` a Widget receiver.
          if (nameNode?.type === "identifier") {
            const ctor = constructorOwner(value)
            const cast = ctor === undefined ? castOwner(value) : undefined
            const owner = ctor ?? cast ?? callReturnOwner(value, enclosingClass)
            if (owner !== undefined) bump(nameNode.text, owner, ctor !== undefined ? "assignment" : "return-annotation")
            else bump(nameNode.text)
          }
        } else if (n.type === "for_statement") {
          for (const t of this.patternTargetNodes(n.childForFieldName("left"))) bump(t.text)
        } else if (n.type === "for_in_clause") {
          for (const t of this.patternTargetNodes(n.childForFieldName("left"))) bump(t.text)
        } else if (n.type === "with_item") {
          const target = this.asBindingTarget(n)
          if (target) {
            // THE GRAMMAR SPELLS THE CONTEXT EXPRESSION ONE LEVEL DOWN when there is an `as`:
            // `with_item value -> as_pattern -> (call, as_pattern_target)`. `asBindingTarget`
            // already knows that (round 10 measured it), so the call is the as_pattern's first
            // named child; without the unwrap, `with Widget() as w2` bumps a binding with NO
            // owner and the receiver stays untyped for a type the source plainly writes.
            const rawValue = n.childForFieldName("value")
            const contextExpr = rawValue?.type === "as_pattern" ? rawValue.namedChild(0) : rawValue
            // `with Foo() as x` / `with make_ctx() as x`: the constructor OR an annotated-return
            // call names the context manager. If the manager's own `__enter__` carries a return
            // annotation (`def __enter__(self) -> Widget`), THAT is what the `as` target binds.
            const ctor = constructorOwner(contextExpr)
            const manager = ctor ?? callReturnOwner(contextExpr, enclosingClass)
            let enterOwner: string | undefined
            if (manager !== undefined) {
              const enter = returnOwnerByKey.get(`${manager}.__enter__`)
              if (enter !== undefined && classLike(enter)) enterOwner = enter
            }
            const owner = enterOwner ?? manager
            const evidence: "assignment" | "return-annotation" = ctor !== undefined && enterOwner === undefined ? "assignment" : "return-annotation"
            for (const t of this.patternTargetNodes(target)) bump(t.text, owner, evidence)
          }
        } else if (n.type === "except_clause") {
          const target = this.asBindingTarget(n)
          if (target) for (const t of this.patternTargetNodes(target)) bump(t.text)
        } else if (n.type === "global_statement" || n.type === "nonlocal_statement") {
          for (const t of this.patternTargetNodes(n)) bump(t.text)
        }
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (c) walk(c)
        }
      }
      if (body) walk(body)
      const hints = new Map<string, Hint>()
      for (const [name, e] of seen) {
        // EXACTLY ONE binding event and it is the typed/constructed one. Two events — even two of
        // the same owner — refuse the hint: the receiver is a value whose type the file does not
        // pin down to a single declaration.
        if (e.count === 1 && e.owner !== undefined && e.evidence !== undefined) hints.set(name, { owner: e.owner, evidence: e.evidence })
      }
      // ── LOCAL ALIAS PROPAGATION (PY-R6-A03) ─────────────────────────────────────────────────
      // `y = x` where `x: Widget` (or any other proven hint in this body) makes `y` a Widget too:
      // the RHS names the SAME object, so the receiver type is the source's. Only when the alias
      // is bound ONCE in this body (a rebinding makes it a maybe), the RHS is a bare identifier
      // PROVEN in this body (never a global/outer name — a different proof), and the target has no
      // other evidence. A fixed point over the alias edges resolves chains (`b = a; a = x`).
      {
        const aliasEdges: Array<{ to: string; from: string }> = []
        const walkAliases = (n: Node): void => {
          if (n.type === "function_definition" || n.type === "lambda" || n.type === "class_definition") return
          if (n.type === "assignment") {
            const lhs = n.childForFieldName("left")
            const rhs = n.childForFieldName("right")
            if (lhs?.type === "identifier" && lhs.text && rhs?.type === "identifier" && rhs.text) {
              aliasEdges.push({ to: lhs.text, from: rhs.text })
            }
          }
          for (let i = 0; i < n.namedChildCount; i++) {
            const c = n.namedChild(i)
            if (c) walkAliases(c)
          }
        }
        if (body) walkAliases(body)
        const aliasCount = new Map<string, number>()
        for (const e of aliasEdges) aliasCount.set(e.to, (aliasCount.get(e.to) ?? 0) + 1)
        let changed = true
        let guard = 0
        while (changed && guard < 8) {
          changed = false
          guard++
          for (const e of aliasEdges) {
            if (aliasCount.get(e.to) !== 1) continue
            if (hints.has(e.to)) continue
            const src = seen.get(e.to)
            if (!src || src.count !== 1) continue
            const from = hints.get(e.from)
            if (from === undefined) continue
            hints.set(e.to, { owner: from.owner, evidence: from.evidence })
            changed = true
          }
        }
      }

      // ── INDEXED-RECEIVER TYPING (`d["k"].render()` / `xs[0].render()`) ───────────────────────
      // The subscript receiver's base name is annotated as a mapping or sequence; python's typing
      // rule gives the index expression the VALUE/ELEMENT type. Only a name that is bound once
      // and carries a single-class container qualifies (a rebinding name is a maybe).
      const indexed = new Map<string, string>()
      {
        const noteIndexed = (name: string, typeNode: Node | null): void => {
          if (name === "") return
          const el = containerIndexedOwner(typeNode)
          if (el !== undefined && classLike(el)) indexed.set(name, el)
        }
        if (parameters) {
          for (let i = 0; i < parameters.namedChildCount; i++) {
            const p = parameters.namedChild(i)
            if (!p || (p.type !== "typed_parameter" && p.type !== "typed_default_parameter")) continue
            const nameNode = p.childForFieldName("name") ?? this.findChildByType(p, "identifier")
            const typeNode = p.childForFieldName("type") ?? this.findChildByType(p, "type")
            if (nameNode?.type === "identifier") noteIndexed(nameNode.text, typeNode)
          }
        }
        const noteIndexedFromBody = (n: Node): void => {
          if (n.type === "function_definition" || n.type === "lambda" || n.type === "class_definition") return
          if (n.type === "assignment") {
            const typeNode = n.childForFieldName("type")
            if (typeNode) {
              for (const t of this.patternTargetNodes(n.childForFieldName("left"))) noteIndexed(t.text, typeNode)
            }
          }
          for (let i = 0; i < n.namedChildCount; i++) {
            const c = n.namedChild(i)
            if (c) noteIndexedFromBody(c)
          }
        }
        if (body) noteIndexedFromBody(body)
        // A name bound more than once is a maybe: drop it, the same rule the hints map uses.
        for (const [name, e] of seen) {
          if (e.count > 1) indexed.delete(name)
        }
      }
      // ── CONTAINER-ELEMENT TYPING (`for x in xs:` where `xs: list[Widget]`) ──────────────────
      // The static proof is the annotation ON THE ITERABLE, and the language's rule for a `for`
      // target is that it binds the element. Collected as a SEPARATE map first (iterables can be
      // declared after the loop), then the loop target gets the element owner only when the
      // binding is unambiguous: exactly ONE binding event for the target name in this scope (the
      // `for` itself). A loop that rebinds its own variable (`x = make_other()` inside the body) is
      // two events and stays untyped, exactly like every other maybe.
      const elementOf = new Map<string, string>()
      // PY-R7-A03: the mapping VALUE type of an annotated mapping (`d: dict[str, Widget]` ->
      // Widget), for `for k, v in d.items():`. The KEY type is the first argument and is a
      // separate fact (usually `str`, never a class); the loop's SECOND target gets the value.
      const mappingValueOf = new Map<string, string>()
      const noteElement = (name: string, typeNode: Node | null): void => {
        // Alias-aware: `xs: OrderList` with `OrderList = list[Order]` is the same statement
        // as `xs: list[Order]` (PY-R4-01).
        const el = elementOfType(typeNode) ?? annotationElementOwner(typeNode)
        if (name !== "" && el !== undefined && classLike(el)) elementOf.set(name, el)
        const mv = this.annotationMappingValueOwnerFn(typeNode)
        if (name !== "" && mv !== undefined && classLike(mv)) mappingValueOf.set(name, mv)
      }
      if (parameters) {
        for (let i = 0; i < parameters.namedChildCount; i++) {
          const p = parameters.namedChild(i)
          if (!p || (p.type !== "typed_parameter" && p.type !== "typed_default_parameter")) continue
          const nameNode = p.childForFieldName("name") ?? this.findChildByType(p, "identifier")
          const typeNode = p.childForFieldName("type") ?? this.findChildByType(p, "type")
          if (nameNode?.type === "identifier") noteElement(nameNode.text, typeNode)
        }
      }
      const noteElementsFromBody = (n: Node): void => {
        if (n.type === "function_definition" || n.type === "lambda" || n.type === "class_definition") return
        if (n.type === "assignment") {
          const typeNode = n.childForFieldName("type")
          if (typeNode) {
            for (const t of this.patternTargetNodes(n.childForFieldName("left"))) noteElement(t.text, typeNode)
          }
        }
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (c) noteElementsFromBody(c)
        }
      }
      if (body) noteElementsFromBody(body)
      // The loop-element pass runs whenever the body exists: a `for w in widgets()` loop needs
      // the call-return element map even when NO container-annotated name lives in this scope.
      if ((elementOf.size > 0 || mappingValueOf.size > 0 || returnElementByKey.size > 0 || selfAttrElement.size > 0 || selfAttrIndexed.size > 0) && body) {
        const addLoopElements = (n: Node): void => {
          if (n.type === "function_definition" || n.type === "lambda" || n.type === "class_definition") return
          if (n.type === "for_statement") {
            const right = n.childForFieldName("right")
            const left = n.childForFieldName("left")
            if (left) {
              // Two static proofs for the iterable's element type: a container-annotated NAME in
              // this scope (`xs: list[Widget]`), and a CALL whose callee's written return is an
              // annotated container (`def widgets() -> list[Widget]`) — `for w in widgets()` binds
              // w to Widget exactly as the parameter form does.
              let el: string | undefined
              if (right?.type === "identifier") el = elementOf.get(right.text)
              else if (right?.type === "call") el = callReturnElementOwner(right, enclosingClass)
              else if (right?.type === "attribute") {
                // `for o in self.orders:` where `self.orders: list[Order]` was annotated in this
                // method (PY-R4-02). Only the `self.<field>` spelling, and only when the field's
                // annotated container was seen in THIS body's own class.
                const obj = right.namedChild(0)
                const attr = right.namedChild(right.namedChildCount - 1)
                if (obj?.type === "identifier" && (obj.text === "self" || obj.text === "cls") && attr?.text) {
                  el = selfAttrElement.get(`${enclosingClass ?? ""}.${attr.text}`)
                }
              }
              // PY-R7-A03 — `for k, v in d.items():` where `d: dict[K, Widget]`: `.items()`
              // yields (key, value) pairs, so the SECOND target binds the mapping's VALUE type.
              // Refused unless the receiver is a mapping NAME annotated in this scope (or an
              // annotated self attribute), the call is exactly `.items()` with no arguments, and
              // the pattern is a two-name tuple with no rebinding. The KEY target is NOT typed
              // (the key type is `str` in practice and the annotation's first argument is not
              // read here — a key-typed receiver would need its own proof).
              if (el === undefined && right?.type === "call") {
                const fn = right.childForFieldName("function") ?? right.namedChild(0)
                if (fn?.type === "attribute" && fn.childForFieldName("attribute")?.text === "items") {
                  const recv = fn.childForFieldName("object") ?? fn.namedChild(0)
                  const args = right.childForFieldName("arguments") ?? right.namedChild(1)
                  if (recv && args && args.namedChildCount === 0) {
                    let mv: string | undefined
                    if (recv.type === "identifier") mv = mappingValueOf.get(recv.text)
                    else if (recv.type === "attribute") {
                      const o = recv.namedChild(0)
                      const a = recv.namedChild(recv.namedChildCount - 1)
                      if (o?.type === "identifier" && (o.text === "self" || o.text === "cls") && a?.text) {
                        // `selfAttrIndexed` carries the mapping VALUE or element type of an
                        // annotated self attribute; for a dict annotation it is the value.
                        mv = selfAttrIndexed.get(`${enclosingClass ?? ""}.${a.text}`)
                      }
                    }
                    if (mv !== undefined && classLike(mv)) {
                      const targets = this.patternTargetNodes(left)
                      if (targets.length === 2) {
                        // `patternTargetNodes` walks the pattern LIFO, so `k, v` comes back
                        // ["v", "k"] — the VALUE is the first node it returns, not the second.
                        // Pick by the SOURCE position (the later identifier is the value) rather
                        // than by array order.
                        const t1 = targets[0]!.startPosition.column > targets[1]!.startPosition.column ? targets[0]! : targets[1]!
                        const known = seen.get(t1.text)
                        if (t1.type === "identifier" && known !== undefined && known.count === 1 && known.owner === undefined) {
                          hints.set(t1.text, { owner: mv, evidence: "annotation-element" })
                        }
                      }
                    }
                  }
                }
              }
              if (el !== undefined) {
                // ONE target identifier, ONE binding event: `for a, b in xs` has two targets whose
                // elements the annotation does not distinguish, so it is refused rather than shared.
                const targets = this.patternTargetNodes(left)
                if (targets.length === 1) {
                  const t0 = targets[0]!
                  const known = seen.get(t0.text)
                  if (t0.type === "identifier" && known !== undefined && known.count === 1 && known.owner === undefined) {
                    hints.set(t0.text, { owner: el, evidence: "annotation-element" })
                  }
                }
              }
            }
          }
          // COMPREHENSION ELEMENT TYPING (PY-R4-02): `[w.render() for w in xs]` binds `w` to
          // the element type of `xs` exactly as a `for` statement does, and the comprehension
          // target is a local of the comprehension scope (never a member). The target is read
          // from the `for_in_clause`'s `left`; the owner is the same annotation-derived element.
          if (n.type === "for_in_clause" && n.parent && (n.parent.type === "list_comprehension" || n.parent.type === "set_comprehension" ||
              n.parent.type === "dictionary_comprehension" || n.parent.type === "generator_expression")) {
            const right = n.childForFieldName("right") ?? n.namedChild(n.namedChildCount - 1)
            const left = n.childForFieldName("left") ?? n.namedChild(0)
            let el: string | undefined
            if (right?.type === "identifier") el = elementOf.get(right.text)
            else if (right?.type === "call") el = callReturnElementOwner(right, enclosingClass)
            else if (right?.type === "attribute") {
              const obj = right.namedChild(0)
              const attr = right.namedChild(right.namedChildCount - 1)
              if (obj?.type === "identifier" && (obj.text === "self" || obj.text === "cls") && attr?.text) {
                el = selfAttrElement.get(`${enclosingClass ?? ""}.${attr.text}`)
              }
            }
            if (el !== undefined && left) {
              const targets = this.patternTargetNodes(left)
              if (targets.length === 1) {
                const t0 = targets[0]!
                if (t0.type === "identifier" && !hints.has(t0.text)) {
                  hints.set(t0.text, { owner: el, evidence: "annotation-element" })
                }
              }
            }
          }
          for (let i = 0; i < n.namedChildCount; i++) {
            const c = n.namedChild(i)
            if (c) addLoopElements(c)
          }
        }
        addLoopElements(body)
      }
      // ── `isinstance` NARROWING WITHIN THIS BODY (PY-R5-A03) ─────────────────────────────────
      // A runtime type guard PROVES the type for the region it governs, statically:
      //   - NEGATIVE guard: `if not isinstance(x, Foo): return/raise/continue/break` — the
      //     statement after the `if` therefore has x: Foo for the REST OF THE BODY;
      //   - `assert isinstance(x, Foo)` — the rest of the body (after the assert) has x: Foo;
      //   - POSITIVE branch: `if isinstance(x, Foo): <block>` — INSIDE that block only, x: Foo.
      // The guard's second argument must be ONE in-file class-like name (a tuple of classes or a
      // non-class proves no single owner); the guarded name must be a parameter or local already
      // bound in this body (a global would be a different proof); a name REBOUND anywhere in the
      // body is a maybe and the narrowing is dropped for it. The narrowed region is a line range,
      // checked in `receiverTypeOwner` before the ordinary hints (a guard is fresh evidence for
      // the region it governs; it does not apply outside it).
      const narrowed: Array<{ name: string; owner: string; startLine: number; endLine: number }> = []
      {
        const bodyEndLine = body ? body.endPosition.row + 1 : 0
        const bodyStartLine = body ? body.startPosition.row + 1 : 0
        // `isinstance(name, Foo)` -> { name, owner } with ONE class-like owner, or undefined.
        const isinstanceOf = (n: Node): { name: string; owner: string } | undefined => {
          if (n.type !== "call") return undefined
          const fn = n.childForFieldName("function") ?? n.namedChild(0)
          if (!fn || fn.type !== "identifier" || fn.text !== "isinstance") return undefined
          const args = n.childForFieldName("arguments") ?? n.namedChild(1)
          if (!args || args.namedChildCount !== 2) return undefined
          const first = args.namedChild(0)
          const second = args.namedChild(1)
          if (!first || first.type !== "identifier" || !second) return undefined
          // The class expression must be ONE identifier naming an in-file class-like type.
          let clsNode: Node | null = second
          if (clsNode.type === "type") clsNode = clsNode.namedChild(0)
          if (!clsNode || clsNode.type !== "identifier") return undefined
          const owner = clsNode.text
          if (!classLike(owner)) return undefined
          return { name: first.text, owner }
        }
        const stmtsOf = (b: Node): Node[] => {
          const out: Node[] = []
          for (let i = 0; i < b.namedChildCount; i++) {
            const c = b.namedChild(i)
            if (c) out.push(c)
          }
          return out
        }
        const collectNarrowed = (n: Node): void => {
          if (n.type === "function_definition" || n.type === "lambda" || n.type === "class_definition") return
          if (n.type === "if_statement") {
            const cond = n.childForFieldName("condition")
            const cons = n.childForFieldName("consequence")
            const alt = n.childForFieldName("alternative")
            // POSITIVE: `if isinstance(x, Foo): <cons>` — narrowed inside cons.
            const pos = cond ? isinstanceOf(cond) : undefined
            if (pos && cons) {
              narrowed.push({ name: pos.name, owner: pos.owner, startLine: cons.startPosition.row + 1, endLine: cons.endPosition.row + 1 })
            }
            // NEGATIVE: `if not isinstance(x, Foo): return` — narrowed for the rest of the body.
            if (cond && cond.type === "not_operator" && cons) {
              const inner = cond.namedChild(0)
              const neg = inner ? isinstanceOf(inner) : undefined
              const exits = ((): boolean => {
                for (const st of stmtsOf(cons)) {
                  if (st.type === "return_statement" || st.type === "raise_statement" || st.type === "break_statement" || st.type === "continue_statement") return true
                }
                return false
              })()
              if (neg && exits) {
                narrowed.push({ name: neg.name, owner: neg.owner, startLine: n.endPosition.row + 2, endLine: bodyEndLine })
              }
            }
            // The negative guard's ALTERNATIVE (`else`) also has the narrowed name.
            if (cond && cond.type === "not_operator" && alt) {
              const inner = cond.namedChild(0)
              const neg = inner ? isinstanceOf(inner) : undefined
              if (neg) narrowed.push({ name: neg.name, owner: neg.owner, startLine: alt.startPosition.row + 1, endLine: alt.endPosition.row + 1 })
            }
          }
          // `assert isinstance(x, Foo)` — the rest of the body after this statement.
          if (n.type === "assert_statement") {
            const first = n.namedChild(0)
            const asrt = first ? isinstanceOf(first) : undefined
            if (asrt) narrowed.push({ name: asrt.name, owner: asrt.owner, startLine: n.endPosition.row + 2, endLine: bodyEndLine })
          }
          // `assert_type(x, Foo)` (typing, PY-R5-A07) — a written type ASSERTION: the call is a
          // runtime no-op that exists to state the type, so the rest of the body after it has
          // x: Foo. The callee must be PROVEN to be typing's `assert_type` from the file's own
          // import binding (a project function named `assert_type` proves nothing), and the
          // second argument must be ONE in-file class-like name (a tuple/union proves no single
          // owner). The argument's name must be bound in this body (a module global is a
          // different proof) and not rebound.
          if (n.type === "expression_statement") {
            const call = n.namedChild(0)
            if (call?.type === "call") {
              const fn = call.childForFieldName("function") ?? call.namedChild(0)
              const args = call.childForFieldName("arguments") ?? call.namedChild(1)
              let isAssertType = false
              if (fn && args && args.namedChildCount === 2) {
                if (fn.type === "identifier") {
                  const spec = ctx.moduleImportBindings.get(fn.text)
                  isAssertType = fn.text === "assert_type" && (spec === "typing" || spec === "typing_extensions")
                } else if (fn.type === "attribute") {
                  const obj = fn.childForFieldName("object") ?? fn.namedChild(0)
                  const attr = fn.childForFieldName("attribute") ?? fn.namedChild(fn.namedChildCount - 1)
                  if (obj?.type === "identifier" && attr?.text === "assert_type") {
                    const spec = ctx.moduleImportBindings.get(obj.text)
                    isAssertType = spec === "typing" || spec === "typing_extensions"
                  }
                }
              }
              if (isAssertType) {
                const first = args!.namedChild(0)
                const second = args!.namedChild(1)
                if (first?.type === "identifier" && second) {
                  let clsNode: Node | null = second
                  if (clsNode.type === "type") clsNode = clsNode.namedChild(0)
                  if (clsNode?.type === "identifier" && classLike(clsNode.text)) {
                    narrowed.push({ name: first.text, owner: clsNode.text, startLine: n.endPosition.row + 2, endLine: bodyEndLine })
                  }
                }
              }
            }
          }
          for (let i = 0; i < n.namedChildCount; i++) {
            const c = n.namedChild(i)
            if (c) collectNarrowed(c)
          }
        }
        if (body) collectNarrowed(body)
        // A name REBOUND (more than one binding event) is a maybe; drop its narrowings. Also a
        // narrowing referring to a name NOT bound in this body (module global) is not this proof.
        for (const [name, e] of seen) {
          if (e.count > 1) {
            for (let i = narrowed.length - 1; i >= 0; i--) if (narrowed[i]!.name === name) narrowed.splice(i, 1)
          }
        }
        for (let i = narrowed.length - 1; i >= 0; i--) {
          if (!seen.has(narrowed[i]!.name)) narrowed.splice(i, 1)
        }
        // A narrowed name with an ANNOTATION already typed differently in this body is refused:
        // the guard must not override a written annotation (e.g. `x: Other` then isinstance(x, Foo)).
        for (let i = narrowed.length - 1; i >= 0; i--) {
          const h = hints.get(narrowed[i]!.name)
          if (h !== undefined && h.owner !== narrowed[i]!.owner) narrowed.splice(i, 1)
        }
      }
      return { hints, indexed, narrowed }
    }

    // Every function body is a scope; the module is the fallback scope.
    const stack: Node[] = [rootNode]
    while (stack.length > 0) {
      const n = stack.pop()!
      if (n.type === "function_definition") {
        // THE ENCLOSING CLASS of this def, for `self.make()`/`cls.make()` return-annotation lookups.
        let enclose: string | undefined
        for (let p: Node | null = n.parent; p; p = p.parent) {
          if (p.type === "class_definition") { enclose = p.childForFieldName("name")?.text ?? undefined; break }
          if (p.type === "module") break
        }
        const collected = collectBody(n.childForFieldName("body") ?? this.findChildByType(n, "block"), this.findChildByType(n, "parameters"), enclose)
        if (collected.hints.size > 0 || collected.indexed.size > 0 || collected.narrowed.length > 0) {
          scopes.push({ startLine: n.startPosition.row + 1, endLine: n.endPosition.row + 1, hints: collected.hints, indexed: collected.indexed, narrowed: collected.narrowed })
        }
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) stack.push(c)
      }
    }
    const moduleCollected = collectBody(rootNode, null, undefined)
    const moduleHints = moduleCollected.hints
    const moduleIndexed = moduleCollected.indexed
    const moduleNarrowed = moduleCollected.narrowed

    // PERF (round 2): the lookup is asked once per member-position edge, and the first version
    // FILTERED and SORTED the whole `scopes` array on every call (plus a linear `.some()` over
    // `ctx.functionScopes` per candidate) — O(edges x scopes) on a large file. The scopes are
    // static after this pass, so the sorted-once order is computed HERE and the shadow test is
    // precomputed as a Set lookup per scope. The answer is byte-identical: same containment
    // test, same innermost-first order, same shadow rule.
    const scopesBySpan = scopes.slice().sort((a, b) => (a.endLine - a.startLine) - (b.endLine - b.startLine))
    const shadowBySpan = new Map<string, Set<string>>()
    for (const fs2 of ctx.functionScopes) {
      const k = `${fs2.startLine}:${fs2.endLine}`
      const prev = shadowBySpan.get(k)
      // exact mirror of the old `.some(...)`: ANY scope on that span that binds the name shadows
      // it, so two scopes sharing a span must be a UNION if a collision ever happens.
      if (prev) { for (const n of fs2.bound) prev.add(n) } else shadowBySpan.set(k, new Set(fs2.bound))
    }
    ctx.receiverTypeOwner = (receiverName: string, line: number): Hint | undefined => {
      if (receiverName === "" || line <= 0) return undefined
      // INNERMOST containing scope outward — LEGB. A parameter's annotation is not visible from a
      // sibling function, and a module-level hint is shadowed by a local binding (the local one
      // simply has no hint when it is not provable, which is the honest absence).
      for (const s of scopesBySpan) {
        if (line < s.startLine || line > s.endLine) continue
        // R5-A03: an `isinstance`/`assert` narrowing governs ONLY its own line range and is
        // fresh evidence for the region it guards — checked before the ordinary hints.
        for (const nr of s.narrowed) {
          if (nr.name === receiverName && line >= nr.startLine && line <= nr.endLine) {
            return { owner: nr.owner, evidence: "annotation" }
          }
        }
        const hit = s.hints.get(receiverName)
        if (hit) return hit
        // A name this scope BINDS but cannot type shadows the outer hint: the receiver here is
        // that binding, whose type is unknown, so no owner — not the outer type.
        if (shadowBySpan.get(`${s.startLine}:${s.endLine}`)?.has(receiverName)) return undefined
      }
      for (const nr of moduleNarrowed) {
        if (nr.name === receiverName && line >= nr.startLine && line <= nr.endLine) {
          return { owner: nr.owner, evidence: "annotation" }
        }
      }
      return moduleHints.get(receiverName)
    }
    ctx.indexedReceiverOwner = (receiverText: string, line: number, enclosingClass: string | undefined): { owner: string; evidence: "annotation-element" } | undefined => {
      if (receiverText === "" || line <= 0) return undefined
      const base = this.subscriptBaseText(receiverText)
      if (base === undefined) return undefined
      let owner: string | undefined
      if (base.startsWith("self.") || base.startsWith("cls.")) {
        const attr = base.slice(base.indexOf(".") + 1)
        if (enclosingClass) owner = selfAttrIndexed.get(`${enclosingClass}.${attr}`)
        if (owner === undefined) {
          // The class key of the CURRENT class is by name; a same-name class elsewhere in the
          // file is a maybe — the map is keyed by name here (the collector keys by enclosing
          // class name), so require the name to be unique among in-file classes.
          const candidates: string[] = []
          for (const [k, v] of selfAttrIndexed) if (k.endsWith(`.${attr}`)) candidates.push(v)
          if (enclosingClass && candidates.length === 1) owner = candidates[0]
        }
        return owner !== undefined ? { owner, evidence: "annotation-element" } : undefined
      }
      // Local/parameter form: innermost containing scope outward, shadowed names refused.
      for (const s of scopesBySpan) {
        if (line < s.startLine || line > s.endLine) continue
        const hit = s.indexed.get(base)
        if (hit) return { owner: hit, evidence: "annotation-element" }
        if (shadowBySpan.get(`${s.startLine}:${s.endLine}`)?.has(base)) return undefined
      }
      const m = moduleIndexed.get(base)
      return m !== undefined ? { owner: m, evidence: "annotation-element" } : undefined
    }
  }

  /**
   * THE NAMES THIS FILE REBINDS AT MODULE SCOPE — the subtraction that keeps the import-evidence
   * claim truthful when the import statement is still in the file but no longer the binding.
   *
   *     import os
   *     os = build_client()          # module scope: `os` is a value now
   *     os.getenv("X")               # a member call on the client, NOT on the module
   *
   * The shapes are the module-level binding forms python has: assignment / augmented assignment,
   * `for` targets, `with … as` and `except … as` targets, walrus targets, `del`, and — through
   * `collectGlobalWriteNames`, which PY-D18 already wrote for the module-namespace question — a
   * `global X; X = …` inside a function. A `def`/`class` binding is covered by the certifier's
   * `declaredHere` guard instead, because those ARE published symbols.
   *
   * POSITION IS NOT CONSULTED, deliberately: a rebinding written ABOVE the import is overwritten by
   * the import at runtime, so subtracting it under-claims (the safe direction) rather than risking a
   * claim about a name whose final binding the map cannot order without storing every import line.
   */
  private collectModuleRebindings(rootNode: Node): Set<string> {
    const out = new Set<string>()
    const stack: Array<{ node: Node; conditional: boolean }> = [{ node: rootNode, conditional: false }]
    while (stack.length > 0) {
      const entry = stack.pop()!
      const n = entry.node
      const conditional = entry.conditional ||
        n.type === "if_statement" || n.type === "try_statement" || n.type === "match_statement" ||
        n.type === "for_statement" || n.type === "while_statement"
      if (n.type === "function_definition" || n.type === "class_definition" || n.type === "lambda" ||
          n.type === "list_comprehension" || n.type === "set_comprehension" ||
          n.type === "dictionary_comprehension" || n.type === "generator_expression") continue
      switch (n.type) {
        case "assignment":
        case "augmented_assignment": {
          const left = n.childForFieldName("left") ?? n.namedChild(0)
          if (!conditional) this.addPatternTargets(left, out)
          break
        }
        case "for_statement": {
          const left = n.childForFieldName("left") ?? n.namedChild(0)
          if (!conditional) this.addPatternTargets(left, out)
          break
        }
        case "with_item":
        case "except_clause": {
          if (!conditional) this.addPatternTargets(this.asBindingTarget(n), out)
          break
        }
        case "named_expression": {
          const target = n.childForFieldName("name") ?? n.namedChild(0)
          if (!conditional) this.addPatternTargets(target, out)
          break
        }
        case "delete_statement": {
          for (let i = 0; i < n.namedChildCount; i++) {
            const c = n.namedChild(i)
            if (!conditional && c?.type === "identifier") out.add(c.text)
          }
          break
        }
        default:
          break
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) stack.push({ node: c, conditional })
      }
    }
    for (const nm of this.collectGlobalWriteNames(rootNode).keys()) out.add(nm)
    return out
  }

  /**
   * PY-D18's SECOND HALF — publish the module-scope symbol for each `global`-created name that has
   * no module-scope declaration already, AFTER the walk so the dedupe sees every symbol the file
   * published (a module `def X`, a class `X`, a module-level `X = …`, an `import X`).
   *
   * The symbol is ownerless (python has no module declaration; the module scope is named after the
   * file — the JS-family contract this lane already follows for module variables) and marked so a
   * reader can tell WHERE the binding came from: the write inside the function, at the write's own
   * line. Nothing else is emitted — no `contains` (there is no owner), no export, no relationship;
   * the edge that was dangling now names a real declaration in the real scope python resolved it
   * to, and the resolver in `python-endpoint-resolution.ts` finds it by name like any other.
   */
  private publishGlobalWriteBindings(rootNode: Node, ctx: PythonContext): void {
    const writes = this.collectGlobalWriteNames(rootNode)
    if (writes.size === 0) return
    const bound = new Set<string>()
    for (const s of ctx.symbols) if (s.name && !s.ownerName) bound.add(s.name)
    for (const im of ctx.imports) {
      if (im.alias) bound.add(im.alias)
      if (im.module && im.isNamespaceImport) bound.add(im.module.split(".")[0]!)
      // A `from` row's items are the names it binds EXCEPT when an item carries an alias (the
      // ImportInfo shape keeps one alias for the row, not per item) — and a `*` binds no single
      // name. Skipping an aliased row entirely is the conservative direction: it can only mean
      // fewer symbols published, never a symbol published over a name the import already binds.
      if (!(im.items ?? []).includes("*")) {
        for (const it of im.items ?? []) if (it !== "*") bound.add(it)
      }
    }
    for (const [name, node] of writes) {
      if (bound.has(name)) continue
      ctx.symbols.push({
        name,
        kind: ASTEngine.SymbolKind.Variable,
        range: this.nodeToRange(node),
        visibility: this.pythonVisibility(name),
        metadata: {
          pythonSpecific: true,
          isModuleVariable: true,
          // WHICH mechanism published it. A reader triaging a module variable whose declaration
          // is not a module-level assignment needs the fact in hand, not a line number to go read.
          boundByGlobalWrite: true,
        },
      })
    }
  }

  /**
   * PY-D23 (round 12) — a MODULE-scope (or CLASS-scope) binding written by a statement that is not
   * an assignment.
   *
   * `for mixin in mixins:` at module scope binds `mixin` in the module namespace; `with … as fh`
   * and `except E as err` bind at the scope they are written in, and so does a class-level
   * `for`. The assignment walker published NONE of them, so a read of one had no declaration to
   * resolve against and the verdict could only call it UNEXPLAINED — measured, one row:
   * `wagtail/wagtail/snippets/api/v3/router.py:76` reads `mixin` inside a module-level `for` loop
   * over `mixins`, published as `references … -> mixin [instanceof-check]` with no binding in the
   * store.
   *
   * PRICED with CPython's own `ast` before this method existed (`.tmp-py/price-module-bindings.py`):
   * 351 module `for` targets, 98 `with … as`, 48 `except … as` and 6 module-scope walrus targets in
   * 283 files, plus 13 `for` targets in class bodies — 516 binder rows. MEASURED on the shipped
   * analyzer (`.tmp-py/probe-binder-row-gap.mts`, `.tmp-py/census-bound-by-binder-failed.mts`): those
   * files publish **480** symbols carrying `metadata.boundByBinder` — every one of them named by a
   * priced row, 0 un-named — the walk dedupes a row whose name the file already declares in that
   * scope (34 `for` + 1 `with` + 6 walrus rows measured naming a symbol without the field), and 56
   * files CPython REJECTS contribute **14** more, for **494**: exactly the corpus-wide symbol delta of
   * this round (206,445 -> 206,939), with every other label unmoved. One residual row depends on them
   * today; the value of publishing them is that the analyzer's statement of the module namespace
   * becomes TRUE of the source, so a future read of any of these names cannot be UNEXPLAINED for a
   * reason the source never wrote.
   *
   * NOTE THE SEAM: `metadata.boundByBinder` is ANALYZER-SIDE only. `src/ast/pool-worker.ts`'s symbol
   * metadata allowlist carries 1 of the 17 keys this analyzer publishes (`superTypes`, carried because
   * the php lane's owner pass reads the ancestor column), so a store-level reader sees NULL — measured
   * at 0% survival by `.tmp-py/seam-metadata-probe.mts` over the priced files. The SYMBOL crosses
   * (which is what the mechanism is for); the provenance FIELD does not. That gap is PY-D26 in
   * `docs/analyzers/python.md`, declared with its numbers rather than fixed here, because the
   * allowlist's own rule is that a key belongs there once a READER consumes it and no store-level
   * reader consumes this one yet.
   *
   * The TARGET is read through the shared walkers (`addPatternTargets` / `asBindingTarget`), so
   * `for k, v in …` binds two names and this reader cannot disagree with `collectFunctionLocals`
   * about what a target is. The WALK follows the scope rule that method states: descend compound
   * statements, never enter a function body (its binders are PY-D14's locals — not symbols), and
   * never enter a lambda or a comprehension (their targets bind their own scope). It is an
   * explicit-stack preorder for the reason the dart lane recorded: a recursive walk dies on deep
   * nesting after the corpus walk has already been paid for.
   */
  private publishScopeBinderBindings(rootNode: Node, ctx: PythonContext): void {
    type Pending = { name: string; node: Node; boundBy: string; className: string | null }
    const pending: Pending[] = []
    // WHICH IMPORT STATEMENTS ARE ABOUT THE MODULE NAMESPACE (round 15, PY-D31's narrowing). The
    // publication guard below reads the file-wide import channel, so a name a FUNCTION-LOCAL import
    // happens to bind blocked a module-scope publication — the guard's own sentence says "a
    // module-scope declaration (or an import-bound name)", and a local import is neither. The walk
    // already knows the answer: it never enters a function body (it `continue`s on one, below) and it
    // sets `currentClass` inside a class body, so any import statement popped HERE with no class open
    // is a module-scope import by construction. PRICED BEFORE THE CHANGE with CPython over the corpus
    // (`.tmp-py/price-guard-narrowing.py`, `guard-narrowing-price.json`): the guard drops exactly 2
    // candidates corpus-wide (`build_ext`, `codecs`), both PROVISIONS and both dropped by a
    // function-local import, while the BINDER half loses ZERO rows — so the narrowing publishes 2
    // symbols and moves no round-12 number, which is what the previous round could not say.
    const moduleScopeImportLines = new Set<number>()
    const stack: Array<{ node: Node; isExit?: boolean; setClass?: string | null }> = [{ node: rootNode }]
    let currentClass: string | null = null
    while (stack.length > 0) {
      const frame = stack.pop()!
      const n = frame.node
      if (frame.isExit) {
        currentClass = frame.setClass ?? null
        continue
      }
      // PY-D28 (round 14) — a MODULE-level `def __getattr__(name)` (PEP 562) PROVIDES names, and
      // the provision is written in the file: `if name == "X": return …` / `if name in (…)`. The
      // walk must read it BEFORE the function-body skip below, and it does not descend into the
      // body for anything else: a module `__getattr__`'s own locals are PY-D14's business.
      if (n.type === "function_definition" && currentClass === null) {
        this.collectModuleGetattrProvisions(n, pending)
      }
      // A function body is another scope (PY-D14 reads its binders); a lambda and a comprehension
      // are scopes of their own. None of their bindings is a module or class attribute.
      if (
        n.type === "function_definition" || n.type === "lambda" ||
        n.type === "list_comprehension" || n.type === "set_comprehension" ||
        n.type === "dictionary_comprehension" || n.type === "generator_expression"
      ) continue
      if (n.type === "class_definition") {
        const nm = this.findChildByType(n, "identifier")
        stack.push({ node: n, isExit: true, setClass: currentClass })
        currentClass = nm && nm.text ? nm.text : null
      } else {
        switch (n.type) {
          case "for_statement": {
            const left = n.childForFieldName("left") ?? n.namedChild(0)
            this.collectBinderNames(left, "for", currentClass, pending)
            break
          }
          case "with_item": {
            this.collectBinderNames(this.asBindingTarget(n), "with", currentClass, pending)
            break
          }
          case "except_clause": {
            this.collectBinderNames(this.asBindingTarget(n), "except", currentClass, pending)
            break
          }
          case "case_clause": {
            // PY-D37 (2026-11-27) — A `case` PATTERN BINDS NAMES, and a `match` statement written
            // directly in a module or class body binds them in THAT namespace, exactly as a `for`
            // target does. Round 12 priced `for`/`with`/`except` and stopped there, so
            // `match command:` / `case ["go", direction]:` published nothing and a read of
            // `direction` had no declaration to resolve against.
            //
            // THE PATTERN GRAMMAR, probed on the pinned wasm rather than assumed: a `case_clause`
            // holds a `case_pattern` (and, separately, a guard expression); a capture is a
            // `dotted_name` with exactly ONE identifier, an attribute pattern (`Color.RED`) is one
            // with two, a `splat_pattern` holds the name for both `*x` and `**x`, `as_pattern`'s
            // LAST child is the alias, `class_pattern`'s FIRST child is the CLASS (never a binding)
            // and a `keyword_pattern`'s first child is the KEYWORD (`x=`), not the binding.
            for (let i = 0; i < n.namedChildCount; i++) {
              const c = n.namedChild(i)
              if (c && c.type === "case_pattern") this.collectCasePatternBinderNames(c, currentClass, pending)
            }
            break
          }
          case "import_statement":
          case "import_from_statement": {
            const importLine = this.nodeLine(n)
            if (currentClass === null && typeof importLine === "number") moduleScopeImportLines.add(importLine)
            break
          }
        }
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) stack.push({ node: c })
      }
    }
    if (pending.length === 0) return

    // Dedupe against everything the file already declared, in the SCOPE the binding belongs to:
    // a module-scope binder must not shadow a module-scope declaration (or an import-bound name),
    // and a class-scope one must not duplicate a member of that class.
    const ownerless = new Set<string>()
    const byOwner = new Map<string, Set<string>>()
    for (const s of ctx.symbols) {
      if (!s.name) continue
      if (s.ownerName) {
        const set = byOwner.get(s.ownerName) ?? new Set<string>()
        set.add(s.name)
        byOwner.set(s.ownerName, set)
      } else {
        ownerless.add(s.name)
      }
    }
    // MODULE-SCOPE IMPORTS ONLY, and every shape the two import handlers build is read exactly as
    // they write it: `import a.b` contributes the ROOT (`a`), `import a.b as c` contributes BOTH `c`
    // and `a`, and `from m import a, b` contributes the ITEM names — never a bound alias, because the
    // `as` name rides the item's relationship metadata and not the ImportInfo the channel is built
    // from. That asymmetry is measured rather than assumed: `from os import sep as X` puts `sep` in
    // the channel and not `X`, which is why round 14 had to pin both spellings in the fixture. An
    // import row with no line (never observed in this lane, both handlers set `range`) is kept — a
    // missing position must not silently WIDEN the publication, so it is treated as module scope.
    const imported = new Set<string>()
    for (const im of ctx.imports) {
      const r = im.range as any
      const line: number | null = typeof r?.startLine === "number" ? r.startLine
        : typeof r?.start?.line === "number" ? r.start.line : null
      if (line !== null && !moduleScopeImportLines.has(line)) continue
      if (im.alias) imported.add(im.alias)
      if (im.module && im.isNamespaceImport) imported.add(im.module.split(".")[0]!)
      if (!(im.items ?? []).includes("*")) {
        for (const it of im.items ?? []) if (it !== "*") imported.add(it)
      }
    }
    // PER SITE, NOT PER NAME, FOR THE CLASS HALF — and per NAME for the module half, with the
    // reason for the difference measured rather than assumed (round 13).
    //
    // A class member is addressed by name AND LINE: that is what makes `contains` (and a member
    // read) resolve against the right span, and it is why every other class-member path publishes
    // PER SITE — `Y = 1` twice in a class body publishes two Properties. Round 12's binder walk
    // deduped on `(scope, name)`, so two `for method in (…):` loops in one class body published ONE
    // member, at the first target's line. The differential is what exposed it: the truth oracle
    // derives members from the source per site, and reported `AnsibleUnwantedChecker -> method @L157`
    // as MISSING while the analyzer had published it at L141.
    //
    // PRICED before the fix (CPython over the verdict's population): exactly ONE class-scope binder
    // name in the corpus has more than one site (`ansible/test/.../pylint/plugins/unwanted.py`,
    // `AnsibleUnwantedChecker.method`, L141 and L157), and ZERO binder names are also declared in the
    // same class by an assignment, a method or an import — so the `already a member` guard below is
    // inert today, the fix adds exactly ONE symbol and ONE `contains` edge, and no member is
    // duplicated against the assignment path.
    //
    // The MODULE half stays per NAME, and that is a measured deferral rather than an oversight: a
    // module Variable has no owner and therefore no containment edge, so nothing in the differential,
    // the store's member channel or this lane's gates disagrees with it; and making it per site would
    // add 90 symbols across the 58 names that hold more than one module-scope site — MEASURED this
    // round by `.tmp-py/price-class-binder-sites.py` (11,245 files parsed, name-and-file-keyed; the
    // round-12 estimate of ~100 symbols for 70 names was target-and-kind-keyed, so the two counts
    // differ in metric rather than in corpus) — whose effect on the RESOLVED/AMBIGUOUS split is not
    // yet measured. Recorded with its price so the next round inherits a number instead of a
    // surprise.
    const seenModuleNames = new Set<string>()
    for (const p of pending) {
      if (p.className === null) {
        if (seenModuleNames.has(p.name)) continue
        seenModuleNames.add(p.name)
      }
      if (p.className) {
        if (byOwner.get(p.className)?.has(p.name)) continue
      } else if (ownerless.has(p.name) || imported.has(p.name)) continue
      ctx.symbols.push({
        name: p.name,
        kind: p.className ? ASTEngine.SymbolKind.Property : ASTEngine.SymbolKind.Variable,
        range: this.nodeToRange(p.node),
        ...(p.className
          ? { ownerName: p.className, ownerKind: ASTEngine.SymbolKind.Class }
          : {}),
        visibility: this.pythonVisibility(p.name),
        metadata: {
          pythonSpecific: true,
          ...(p.className ? { isClassVariable: true } : { isModuleVariable: true }),
          // WHICH statement binds it — the module/class counterpart of `boundByGlobalWrite`.
          boundByBinder: p.boundBy,
        },
      })
    }
  }

  /**
   * PY-D28 (round 14) — the names a MODULE-level `__getattr__` PROVIDES, from the file's own text.
   *
   * THE DEFECT THIS CLOSES, measured before the code existed. The verdict's last 7 unexplained rows
   * were all `exports`; TWO of them are `tree_sitter_clean/__init__.py -> HIGHLIGHTS_QUERY` and
   * `-> TAGS_QUERY`, and that file states the provision in its own source: a module-level
   * `def __getattr__(name)` with `if name == "HIGHLIGHTS_QUERY": return _get_query(…)` and the same
   * for `TAGS_QUERY` (both also listed in `__all__`). `hasattr(module, name)` is TRUE for those
   * names at runtime; the analyzer published no declaration, so the module's own export edge could
   * not resolve against its own file.
   *
   * PRICED with CPython's own `ast` over the corpus, TWICE, and the second pass is what the numbers
   * below come from. The first pass (`.tmp-py/price-module-getattr-exports.py`, whose job was
   * classifying the 7 verdict rows) hardcoded the parameter NAME to the word `name` and accepted only
   * the shape it happened to read by hand; the second (`.tmp-py/price-module-getattr-round14.py`,
   * `module-getattr-round14-price.json`) measures THIS rule's shape and is the authority:
   *
   *   - **26 files** define a MODULE-level `__getattr__` (11,245 parsed, 55 CPython rejects);
   *     **6** of them spell any name as a literal, and **20** spell none (they forward to
   *     `globals()`, build a dict, import dynamically) — a measured limit of the rule, not an
   *     accident: this rule reads a provision the file SPELLS.
   *   - those 6 files hold **14 literal names** (7 `== "LITERAL"` comparisons + 3 collection
   *     comparisons: 3 tuples were read by the first pass, and `_text.py`'s
   *     `in {"to_bytes", "to_native", "to_text"}` is a SET, which the first version of this method
   *     refused — 3 names it published nothing for);
   *   - of the 14, **1 is already statically bound in its own file** (cython's `gs`, published at L706)
   *     and 2 more were in the file's import channel — `_text.py`'s `codecs` (the local `import codecs`
   *     written INSIDE the branch that provides it) and `Build/__init__.py`'s `build_ext`. ROUND 15
   *     NARROWED that guard to module-scope imports, which is the rule's own sentence, so those 2 are
   *     published as well and the count is **13 of the 14**;
   *   - **2** of the 14 are the verdict's `__all__` rows (`HIGHLIGHTS_QUERY`, `TAGS_QUERY`).
   *
   * VERIFIED on the shipped analyzer, not asserted: `.tmp-py/census-getattr-provisions.mts` walks
   * EXACTLY the 6 files the price names and prints **13 published, 0 unexplained misses**, with the
   * only drop the one statically-bound name.
   *
   * WHAT IS READ, exactly: the comparison's left side must be the function's OWN parameter name (not
   * the literal word `name` — 18 of the 26 files name their parameter something else, `_text.py`
   * writes `importable_name`, and the first pass would have missed every literal in one of those),
   * the operator must be `==` or `in`, and the right side must be a string literal or a tuple/list/
   * SET of them. The parameter is read through the grammar's wrappers (`typed_parameter`,
   * `default_parameter`, `typed_default_parameter`): 6 of the 26 files annotate their first parameter
   * (`def __getattr__(name: str)`), and the first version of this method refused that spelling
   * outright — which is how the probe, and not the price, is what settled the annotated case. A
   * comparison whose enclosing `if` conSEQUENTLY raises `AttributeError` is the INVERTED shape
   * (`if name in (…): raise`) — it states what is NOT provided, so it is skipped. MEASURED over the
   * 26 files: **0** such rows exist today; the guard is here so a future one cannot publish its own
   * deny-list as declarations. (The first version of the price's detector reported 3 — it counted the
   * `else: raise` arm of the ordinary provide-or-die guard, which also hid `EvaluatorCompiler` from
   * its own tally. The fix in that detector is why the two passes disagree on that name.)
   *
   * The position is the STRING LITERAL's own line, because that is where the file writes the name.
   * `metadata.boundByBinder` carries `"getattr"`, the same key the binder walk uses, with a value
   * naming this mechanism — no new metadata key is introduced, so the worker seam's key count (and
   * PY-D26's 17-published / 1-carried measurement) is unchanged by this round.
   */
  private collectModuleGetattrProvisions(
    fn: Node,
    into: Array<{ name: string; node: Node; boundBy: string; className: string | null }>,
  ): void {
    const nameNode = fn.childForFieldName("name")
    if (!nameNode || nameNode.text !== "__getattr__") return
    const params = fn.childForFieldName("parameters")
    const raw = params && params.namedChildCount > 0 ? params.namedChild(0) : null
    // THE PARAMETER'S NAME, THROUGH THE GRAMMAR'S WRAPPERS. `def __getattr__(name)`, `def
    // __getattr__(name: str)` and `def __getattr__(name: str = "")` all NAME their parameter; only
    // the node type differs (`identifier`, `typed_parameter`, `typed_default_parameter`), and the
    // name is the wrapper's first named child. The refuse-on-wrapper version of this line published
    // SIX fewer provisions than the price said — 2 of the 5 priced files annotate their parameter
    // (`ansible/.../common/json.py` names 5, `sqlalchemy/orm/evaluator.py` names 1) — and the probe
    // (`.tmp-py/debug-getattr-shapes.mts`) is what showed the refusal was about the grammar rather
    // than about the source. A splat (`*args`) and a name-less parameter are still refused: they
    // state no name to compare against, and this rule reads a name the file SPELLS.
    const param =
      raw && (raw.type === "typed_parameter" || raw.type === "default_parameter" || raw.type === "typed_default_parameter")
        ? (raw.childForFieldName("name") ?? raw.namedChild(0))
        : raw
    if (!param || param.type !== "identifier") return
    const paramName = param.text
    const body = fn.childForFieldName("body")
    if (!body) return

    // NO REGEX. One implementation, at module scope (`isPyIdentifier` / `pyStringLiteralContent`),
    // because the receiver-typing pre-pass reads forward-reference annotations through the SAME
    // two predicates: a second copy would be a second rule.
    const unquote = (text: string): string | null => {
      const value = pyStringLiteralContent(text)
      if (value === null) return null
      // A name is a python identifier or it is not a name this rule can publish.
      return isPyIdentifier(value) ? value : null
    }

    const stack: Node[] = [body]
    while (stack.length > 0) {
      const n = stack.pop()!
      if (n.type === "comparison_operator" && n.childCount >= 3) {
        const left = n.child(0)
        const op = n.child(1)
        const right = n.child(2)
        if (left && op && right && left.type === "identifier" && left.text === paramName &&
            (op.type === "==" || op.type === "in")) {
          // The INVERTED guard: an `if` whose own branch raises AttributeError names what the
          // module does NOT provide. Skip it rather than publish a deny-list.
          let inverted = false
          let up: Node | null = n.parent
          while (up && up.id !== body.id) {
            if (up.type === "if_statement") {
              const cons = up.childForFieldName("consequence")
              if (cons && cons.text.includes("raise") && cons.text.includes("AttributeError")) inverted = true
              break
            }
            up = up.parent
          }
          if (!inverted) {
            // tuple, list AND set: `if name in {"to_bytes", "to_native", "to_text"}` is the
            // spelling `ansible/module_utils/_text.py` writes (measured — the first version of this
            // rule accepted only tuple/list and published 3 fewer names than the price said, all in
            // that one `elif`). All three are a literal collection of names; a `dict` is not, and
            // `right.type === "string"` below is the single-literal spelling.
            const lower =
              right.type === "tuple" || right.type === "list" || right.type === "set" ? right : null
            const cands: Node[] = []
            if (lower) {
              for (let i = 0; i < lower.namedChildCount; i++) {
                const el = lower.namedChild(i)
                if (el && el.type === "string") cands.push(el)
              }
            } else if (right.type === "string") {
              cands.push(right)
            }
            for (const c of cands) {
              const nm = unquote(c.text)
              if (nm) into.push({ name: nm, node: c, boundBy: "getattr", className: null })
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

  /** The names a binder statement's target writes, through the shared target walker. */
  /**
   * EVERY NAME A `case` PATTERN BINDS — PY-D37.
   *
   * The shapes are the grammar's, probed on the pinned `wasm/tree-sitter-python.wasm` rather than
   * assumed, because three of them are traps a blanket "every identifier under the pattern" walk
   * would get wrong in the FABRICATION direction:
   *
   *   case name:                 `dotted_name` with ONE identifier   -> binds `name`
   *   case [1, 2, *tail]:        `splat_pattern`                     -> binds `tail`
   *   case {"k": v, **rest}:     `dict_pattern` + `splat_pattern`    -> binds `v` and `rest`
   *   case (a, b):               `tuple_pattern` of `dotted_name`s   -> binds `a`, `b`
   *   case Color.RED:            `dotted_name` with TWO identifiers -> binds NOTHING (attribute pattern)
   *   case Point(x=px, y=py):    `class_pattern`                     -> binds `px`, `py`, NOT `Point`
   *                              (the class being matched) and NOT `x`/`y` (the keyword labels)
   *   case str() | bytes() as s: `as_pattern`                        -> binds `s`
   *   case _:                    `case_pattern` with no named child  -> binds NOTHING
   *
   * Each name carries the IDENTIFIER's own line, because `contains` resolves by name AND line and a
   * statement-line rule would put a multi-line pattern's second name on the first one's line — the
   * defect round 13 fixed for multi-target assignments.
   */
  private collectCasePatternBinderNames(
    pattern: Node,
    className: string | null,
    into: Array<{ name: string; node: Node; boundBy: string; className: string | null }>,
  ): void {
    const push = (idNode: Node | null | undefined): void => {
      if (!idNode || idNode.type !== "identifier" || !idNode.text) return
      into.push({ name: idNode.text, node: idNode, boundBy: "match", className })
    }
    const walk = (n: Node): void => {
      switch (n.type) {
        case "dotted_name": {
          if (n.namedChildCount === 1) push(n.namedChild(0))
          return
        }
        case "splat_pattern": {
          // `*name` and `**name` are the same node type; the name is its identifier child. (Read as
          // a NODE, not through `firstIdentifier`, which returns text — the range comes from here.)
          const id = n.namedChild(n.namedChildCount - 1)
          push(id?.type === "identifier" ? id : undefined)
          return
        }
        case "as_pattern": {
          const last = n.namedChild(n.namedChildCount - 1)
          if (last && last.type === "identifier") push(last)
          for (let i = 0; i < n.namedChildCount - 1; i++) {
            const c = n.namedChild(i)
            if (c) walk(c)
          }
          return
        }
        case "class_pattern": {
          for (let i = 1; i < n.namedChildCount; i++) {
            const c = n.namedChild(i)
            if (c) walk(c)
          }
          return
        }
        case "keyword_pattern": {
          const v = n.namedChild(n.namedChildCount - 1)
          if (v) walk(v)
          return
        }
        case "string":
        case "concatenated_string":
        case "integer":
        case "float":
        case "true":
        case "false":
        case "none":
          return
        default: {
          for (let i = 0; i < n.namedChildCount; i++) {
            const c = n.namedChild(i)
            if (c) walk(c)
          }
        }
      }
    }
    walk(pattern)
  }

  private collectBinderNames(
    target: Node | null | undefined,
    boundBy: string,
    className: string | null,
    into: Array<{ name: string; node: Node; boundBy: string; className: string | null }>,
  ): void {
    if (!target) return
    const names = new Set<string>()
    this.addPatternTargets(target, names)
    for (const nm of names) into.push({ name: nm, node: target, boundBy, className })
  }

  /**
   * PY-D14 — every function's OWN local bindings, keyed on the function NODE.
   *
   * Keyed on the node rather than on the name for the reason `currentClassKey` is: two `def f` in
   * one file are two different scopes, and a name-keyed map would let one answer for the other.
   *
   * WHAT IS COLLECTED: parameters, nested `def`/`class` NAMES, and assignment / for-target / `with
   * as` / `except as` / walrus TARGET names. WHAT IS NOT, and why each exclusion matters:
   * a nested function's or class's BODY (its bindings belong to IT, so the walk stops at the
   * declaration and records only the name); a comprehension's or lambda's targets (their own scope);
   * an `attribute` / `subscript` target (it binds a member or an element, not a bare name); a
   * parameter's DEFAULT VALUE or ANNOTATION expression (only the parameter's own `name` field is
   * read, so `def f(x=RETRY_LIMIT)` does not make `RETRY_LIMIT` a local); and a name a `global` /
   * `nonlocal` statement declares (a write to it targets another scope, so it is subtracted).
   */
  private collectFunctionLocals(rootNode: Node): Map<string, Set<string>> {
    const out = new Map<string, Set<string>>()
    // Descend a binding TARGET through the shared pattern walker. `identifier` binds; a member or
    // an index does not bind a bare name, and an expression is not a target — so neither is
    // guessed at. One walker, so every reader of a target agrees on what a target is.
    const addTargets = (target: Node | null | undefined, into: Set<string>): void =>
      this.addPatternTargets(target, into)
    // A parameter binds its NAME only — the reader is `addParameterNames` (extracted in round 11 so
    // PY-D22's scope check reads the same shapes).
    const functions: Node[] = []
    const queue: Node[] = [rootNode]
    while (queue.length > 0) {
      const n = queue.pop()!
      if (n.type === "function_definition") functions.push(n)
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) queue.push(c)
      }
    }
    for (const fn of functions) {
      const names = new Set<string>()
      const rebinds = new Set<string>()
      const stack: Node[] = []
      for (let i = 0; i < fn.namedChildCount; i++) {
        const c = fn.namedChild(i)
        if (!c) continue
        if (c.type === "parameters") {
          this.addParameterNames(c, names)
          continue
        }
        stack.push(c)
      }
      while (stack.length > 0) {
        const n = stack.pop()!
        const t = n.type
        if (t === "function_definition" || t === "class_definition") {
          const nm = this.findChildByType(n, "identifier")
          if (nm?.text) names.add(nm.text)
          continue // its BODY is its own scope; only its name binds here
        }
        if (t === "lambda" || t === "list_comprehension" || t === "set_comprehension" ||
            t === "dictionary_comprehension" || t === "generator_expression") continue
        switch (t) {
          case "assignment":
          case "augmented_assignment":
            addTargets(n.childForFieldName("left") ?? n.namedChild(0), names)
            break
          case "for_statement":
            addTargets(n.childForFieldName("left") ?? n.namedChild(0), names)
            break
          case "named_expression":
            addTargets(n.childForFieldName("name") ?? n.namedChild(0), names)
            break
          case "with_item":
          case "except_clause":
            // ROUND 10: the alias of BOTH is inside an `as_pattern` (`value -> as_pattern ->
            // as_pattern_target`), and the fields these two cases used to read — `alias` for
            // `with_item`, `name` for `except_clause` — are null on every real node. Both cases
            // were dead code documented as working; see `asBindingTarget` for the probe.
            addTargets(this.asBindingTarget(n), names)
            break
          case "global_statement":
          case "nonlocal_statement":
            for (let i = 0; i < n.namedChildCount; i++) {
              const c = n.namedChild(i)
              if (c?.type === "identifier") rebinds.add(c.text)
            }
            break
          case "case_clause": {
            // A `match`/`case` CAPTURE binds in the enclosing function scope — the same rule a
            // `for` target follows. Without this, `case x:` then `x(1)` was reported
            // `bare-name-callee` (PY-R4-04), claiming the name belongs to no local scope; the
            // pattern reader is the shared `collectCasePatternBinderNames` so the local and
            // the module/class publication cannot disagree about what a pattern binds.
            const captures: Array<{ name: string; node: Node; boundBy: string; className: string | null }> = []
            for (let i = 0; i < n.namedChildCount; i++) {
              const c = n.namedChild(i)
              if (c && c.type === "case_pattern") this.collectCasePatternBinderNames(c, null, captures)
            }
            for (const nm of captures) names.add(nm.name)
            break
          }
          default:
            break
        }
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (c) stack.push(c)
        }
      }
      for (const r of rebinds) names.delete(r)
      out.set(this.functionLocalsKey(fn), names)
    }
    return out
  }

  private pushRel(
    ctx: PythonContext,
    source: string,
    target: string,
    type: ASTEngine.RelationshipType,
    confidence: number,
    metadata: Record<string, any>,
    line?: number,
    /**
     * THE IDENTITY A CLAIM RE-SPELLS, when its published target is not that identity.
     *
     * Relationship identity is `source/type/target/line`. A claim that changes the TARGET STRING
     * therefore SPLITS a row that previously collapsed with a same-line same-target row — the
     * adversarial finding from the solidity W8 claim (charter §18.5: a claim must RE-SPELL, not
     * ADD). The local-binding claim publishes `<caller>\u0000<binding>`; its identity is the BARE
     * callee leaf, so it passes that leaf here and the row keeps the population it always had.
     */
    dedupeAs?: string,
  ) {
    if (!source || !target) return
    // PY-6. The dedup key was (type, source, target) with NO LINE, which is STRICTLY
    // COARSER than the store's own relationship key. The store's primary key is
    // (source, type, target, line) — the M59 #822 rule — so a `contains` edge to each
    // of two same-named members is a DISTINCT row the store is willing to keep, and the
    // analyzer was discarding one of them before it ever got there.
    //
    // Python makes this common rather than exotic, and the shape is a getter/setter
    // pair, which is idiomatic Python:
    //
    //     @property
    //     def collection_finder(cls): ...
    //     @collection_finder.setter
    //     def collection_finder(cls, value): ...
    //
    // Both `def`s are real declarations, both published as symbols (measured:
    // L50 and L54 in ansible's `_collection_config.py`), and ONE `contains` edge was
    // emitted — the second member was unreachable from its class in the graph, so
    // bb_graph's callers and bb_impact could not reach the setter. Same class of defect
    // as markdown's MD-2, and it is the same fix markdown's analyzer already carries:
    // the site's LINE is part of a relationship's identity, not a decoration on it.
    //
    // The line is included only when there is one. A relationship with no line keeps
    // the coarse key, because there is nothing finer to distinguish it by and
    // inventing a 0 would be a fabricated position.
    const key = `${type}\u001f${source}\u001f${dedupeAs ?? target}\u001f${line ?? ""}`
    if (ctx.seenRels.has(key)) return
    ctx.seenRels.add(key)
    ctx.relationships.push({
      source,
      target,
      fromSymbol: source,
      toSymbol: target,
      type,
      relationshipType: type,
      confidence,
      // M59.A7 (#825): the call-site line is the node that NAMES the edge.
      // Absent when there is no node to ask (never a fabricated 0).
      ...(typeof line === "number" ? { line_number: line } : {}),
      metadata,
    })
  }

  /**
   * M59.A7 (#825): the 1-based line of the node that NAMES an edge. Callers
   * pass the node the edge's target is written as — never the construct that
   * contains it. A decorated definition's name is on its `def`/`class` line,
   * an import item's on its own item line, a call's on its callee leaf, a
   * member read's on the read leaf. Returns undefined when there is no node to
   * ask; a missing line is honest, a fabricated 0 is not.
   */
  private nodeLine(node: Node | null | undefined): number | undefined {
    if (!node) return undefined
    return node.startPosition.row + 1
  }

  /** The node that names a call's callee — callLeafName's node twin (same shapes). */
  private callLeafNode(node: Node | null | undefined): Node | null {
    if (!node) return null
    if (node.type === "identifier") return node
    if (node.type === "attribute") {
      return node.namedChild(node.namedChildCount - 1) ?? null
    }
    if (node.type === "parenthesized_expression") {
      return this.callLeafNode(node.namedChild(0))
    }
    // Anything else names nothing, so there is no node to attribute the edge to.
    // A missing line is honest; a line taken from a branch the call does not
    // necessarily take is not (which is why this follows callLeafName exactly).
    return null
  }

  /**
   * The name a base-list entry carries — and NOTHING when it carries none.
   *
   * The same list of static-name shapes as callLeafName, one position over (this
   * is #902's sibling, found by the differential the moment the call walk stopped
   * lying — the python lane's next UNEXPLAINED edge):
   *   identifier   `Base`            → Base
   *   subscript    `Base[T]`         → Base   (the generic HEAD, not its arguments)
   *   attribute    `mod.Base`        → Base   (the leaf, PYD1)
   * and every other shape names NOTHING. The one that matters is a CALL base:
   *   call         `class T(namedtuple('Tbase', 'a')):`
   * inherits from the class that call RETURNS — an anonymous type — so naming
   * `namedtuple` was a category error (a function is not a class, and T does not
   * inherit from it). The differential's oracle names only the three shapes above,
   * so naming the factory was the single edge it could not explain (measured on
   * cython:python: `extends T -> namedtuple`, Tools/dataclass_test_data/
   * test_dataclasses.py:1637). MEASURED on the two pinned corpora (cython +
   * requests, 513 files, 1937 base-list entries), the shapes are identifier 1762,
   * attribute 130, keyword_argument 24 (skipped before this call, PYD6), subscript
   * 20, call 1 — so this list removes exactly ONE fabricated edge corpus-wide and
   * changes nothing else.
   * The previous body's last resort was `namedChild(0)` for any unlisted shape,
   * which is how the call case silently named its callee; the fallback was the
   * defect, exactly as it was in callLeafName.
   */
  /**
   * The base's name **AS WRITTEN** — the qualifier KEPT.
   *
   * `baseClassLeaf` answers "which class is this?" for the WALK that resolves a member by name
   * (`unittest.TestCase` → `TestCase`), and that walk needs the leaf because a name in the source
   * is written without its module. But a name is not an identity: `unittest.TestCase` and a local
   * `class TestCase` are TWO DIFFERENT CLASSES that share a leaf, and a consumer that folds the
   * qualified name to its leaf cannot tell them apart — the lane's own owner-claim closure did
   * exactly that, and the gate's owner map does it too.
   *
   * So the written form is published ALONGSIDE the leaf, never INSTEAD of it: `baseClasses` and
   * `superTypes` keep the leaf form every existing walk reads, and `metadata.basesAsWritten` holds
   * the form a consumer must key by when it wants the identity (`unittest.TestCase` → the class in
   * `unittest`, `Base` → the local `Base`).
   */
  private baseClassWritten(node: Node | null | undefined): string | undefined {
    if (!node) return undefined
    if (node.type === "identifier") return node.text
    if (node.type === "subscript") {
      // `Base[int]` names the class `Base`; the type arguments are not part of the name.
      const first = node.namedChild(0)
      return first ? this.baseClassWritten(first) : undefined
    }
    if (node.type === "attribute") {
      // `a.b.c` — the WHOLE chain, because the chain IS the name.
      const text = node.text.trim()
      return text.length > 0 ? text : undefined
    }
    return undefined
  }

  private baseClassLeaf(node: Node | null | undefined): string | undefined {
    if (!node) return undefined
    if (node.type === "identifier") return node.text
    if (node.type === "subscript") {
      const first = node.namedChild(0)
      return first ? this.baseClassLeaf(first) : undefined
    }
    if (node.type === "attribute") {
      const last = node.namedChild(node.namedChildCount - 1)
      return last ? last.text : undefined
    }
    return undefined
  }

  /**
   * The name a call's callee carries — and NOTHING when it carries none.
   *
   * The rule is a list of shapes that name their callee statically:
   *   identifier            `f(...)`            → f
   *   attribute             `o.m(...)`          → m (the leaf, PYD1)
   *   parenthesized         `(f)(...)`          → unwrap, judge the inside
   * and every other shape names NOTHING:
   *   subscript             `FACTORIES[k](x)`   (PYD1: the callee is the dict's
   *                                               value, not the dict)
   *   conditional           `(f if c else g)()` — the callee is whichever branch
   *                                               the condition selects; naming the
   *                                               `if` branch was a fabrication and
   *                                               the differential's oracle refuses
   *                                               it, giving one UNEXPLAINED edge on
   *                                               cython:python (#902)
   *   lambda                `(lambda: f)()`     — the callee is the lambda; `f` is
   *                                               its BODY, so naming it fabricated a
   *                                               call that the source never writes
   *   call                  `f()()`             — the callee is the RESULT of `f()`;
   *                                               the inner call emits `calls f` on
   *                                               its own node, so descending here
   *                                               duplicated a true edge onto a false
   *                                               one (same target, wrong site)
   *   string                `"f"(...)`
   * The previous body fell through to `namedChild(0)` for anything unlisted, which
   * silently turned ALL FOUR of the above into a name — the fallback was the defect.
   * Grouping is the one wrapper that is genuinely transparent, so it unwraps.
   */
  /**
   * The name a call may NAME — an ALLOWLIST, and that is the whole design (M60 #902).
   *
   * `identifier` and `attribute` name their callee, `parenthesized_expression` unwraps because
   * grouping is genuinely transparent, and **every other shape names NOTHING**: conditional,
   * lambda, call, subscript, string.
   *
   * I added a `conditional_expression` case here on the reasoning that a conditional picks its
   * callee at runtime so both branches are real targets — and `python/callee-shapes` failed on
   * the next run, because that fixture already adjudicated the question against me and cited
   * the decision. `(f if flag else g)()` publishing `calls -> f` names a call site that exists
   * only when the condition is true, which is a fabricated call site otherwise, and a graph
   * that cannot express the condition should decline the edge rather than assert half of it.
   *
   * The allowlist is also a better rule than my reasoning on its own terms: it says which SHAPES
   * may name a callee, which is answerable from the grammar, rather than which candidates a
   * branch happens to contain, which is a data-flow question this lane does not do.
   */
  private callLeafNames(node: Node | null | undefined): Array<{ name: string; node: Node }> {
    if (!node) return []
    if (node.type === "identifier") return [{ name: node.text, node }]
    if (node.type === "attribute") {
      const last = node.namedChild(node.namedChildCount - 1)
      return last ? [{ name: last.text, node: last }] : []
    }
    if (node.type === "parenthesized_expression") return this.callLeafNames(node.namedChild(0))
    return []
  }

  private callLeafName(node: Node): string | undefined {
    return this.callLeafNames(node)[0]?.name
  }

  private extractDecorators(node: Node, ctx: PythonContext, ownerName: string): string[] {
    const out: string[] = []
    const parent = node.parent
    if (parent && parent.type === "decorated_definition") {
      for (let i = 0; i < parent.namedChildCount; i++) {
        const c = parent.namedChild(i)
        if (c && c.type === "decorator") {
          const name = this.decoratorName(c)
          if (name) {
            out.push(name)
            const leaf = this.decoratorLeafName(c)
            if (leaf === "dataclass") ctx.patterns["Dataclasses"] = true
            if (leaf === "staticmethod" || leaf === "classmethod") ctx.patterns["Static/Class Methods"] = true
            if (leaf === "property") ctx.patterns["Properties (Getters/Setters)"] = true
          }
        }
      }
    }
    return out
  }

  /**
   * THE WRITTEN DECORATOR NAME — the SAME spelling the `decorates` edge target carries, so the
   * symbol payload and the graph row cannot disagree (`@functools.wraps` is `functools.wraps` in
   * both; `@app.route("/x")` is `app.route`). The payload used to be the LEAF (`functools.wraps`
   * -> `wraps`), which is the wrong route for any consumer that wants to reach the dependency, and
   * it disagreed with the edge this lane emits four lines away. Decorator arguments are stripped
   * by `decoratorReferenceTarget` (a call's name is its function; a subscript's is its value).
   */
  private decoratorName(decorator: Node): string | undefined {
    return this.decoratorReferenceTarget(decorator)?.target
  }

  /** The LEAF of a decorator's written name (`functools.wraps` -> `wraps`), for the internal
   *  pattern/declaration-chain classifiers that compare against bare marker words. */
  private decoratorLeafName(decorator: Node): string | undefined {
    const target = this.decoratorName(decorator)
    if (!target) return undefined
    const cut = target.lastIndexOf(".")
    return cut >= 0 ? target.slice(cut + 1) : target
  }

  /**
   * DECORATORS — the one python declaration modifier that emitted NO relationship row.
   *
   * MEASURED BEFORE THIS PASS, on a 50-file stride of the admitted population: `decorator`
   * is a named grammar node and the analyzer put its NAME on the wrapped symbol's
   * `decorators` array and nowhere else. A symbol payload is not an edge: no consumer of the
   * GRAPH could see that `@app.route("/x")` depends on `app.route`, so `bb_graph`,
   * `bb_impact` and `bb_migrate` could not reach the decorator from the declaration at all.
   * The relationship is real in the source — the decorator IS applied to the declaration —
   * and the lane's contract is that a fact the grammar states gets an edge, not a field no
   * reader sees.
   *
   * THE LABEL IS `decorates`, THE FIRST OF THE FOUR NEW CANONICAL MEMBERS the owner admitted
   * to the stored domain (`src/ast/types.ts`), and python is its first emitter. One row per
   * decorator per decorated symbol; multiple decorators are multiple rows; a decorator's
   * ARGUMENTS are not rows (`@lib.inject("db")` depends on `lib.inject`; the `"db"` is an
   * argument of that call, not a second dependency of the decorated declaration).
   *
   * THE EDGE IS (decorated declaration symbol) -> (the decorator expression's NAME, as
   * written): `@lib.inject("db")` -> `lib.inject`, `@pkg.decorator` -> `pkg.decorator`,
   * `@login` -> `login`. That is the spelling for this vocabulary and it is
   * deliberately NOT the leaf+`metadata.qualified` shape the ten legacy labels use: the
   * decorator's name is the thing a reader navigates to, and `decorates` has no legacy
   * consumer to stay compatible with. `metadata.qualified` still carries the written chain
   * when there IS one, because the import-evidence claim's route-bound shape reads it.
   *
   * THE SOURCE MUST BE A PUBLISHED SYMBOL. A def/class inside a FUNCTION BODY is a local on
   * this family's contract (PY-28) and publishes no symbol, so a decorator applied to it
   * emits NO row — deliberately NOT re-attributed to the enclosing symbol, because a
   * decorator is part of the decorated declaration's identity, not a fact about the body
   * that contains it. Shadowed definitions (`phantoms`, #748) are skipped for the same
   * reason: the graph holds the surviving declaration, not that one.
   *
   * THE LINE is the decorator NAME's own line, never the `def`/`class` line — the other
   * half of the M59 contract. The fixture `python/decorator-column-lines` pins the
   * declaration's SYMBOL range to the def line; this edge names the other event, so a
   * consumer can tell "this name is written on the `@` line" from "this name is the
   * declaration".
   */
  /**
   * PY-R6-A01 — the receiver classification for a DOTTED decorator target (`@app.route`,
   * `@register.simple_tag`, `@MyClass.deco`), read from the written chain's root:
   *   `self`/`cls`                                  -> dispatch-on-parameter
   *   root bound by this file's import (importRoots) -> undefined (the route explains it:
   *                                                    external-member-call / qualified-external)
   *   anything else                                  -> dispatch-on-receiver (a module-level
   *                                                    value; its type is not statically known)
   * Bare decorators carry no reasoning (their target is the name itself and the import
   * evidence claims them directly).
   */
  private decoratorReceiverReason(chain: string, ctx: PythonContext): "dispatch-on-parameter" | "dispatch-on-receiver" | undefined {
    const root = dottedChainRoot(chain)
    if (root === "" || root === chain) return undefined
    if (root === "self" || root === "cls") return "dispatch-on-parameter"
    // An IMPORTED module root is classified by the import-evidence claim (external-member-call
    // / qualified-external) from the written route — leave it uncoded.
    if (ctx.importRoots.has(root)) return undefined
    // An IN-FILE class root (`@Cls.deco`) is statically named: the store's qualified/symbol
    // route can bind it, so it is NOT a dynamic receiver and gets no code.
    if (ctx.declaredTypes.has(root)) return undefined
    // Everything else — a module-level VALUE (`register = template.Library()`, `app = Flask()`)
    // whose type no static evidence in this file names — is the honest dispatch-on-receiver.
    return "dispatch-on-receiver"
  }

  private extractDecoratorReferences(rootNode: Node, ctx: PythonContext, phantoms: Set<string>): void {
    const walk = (n: Node): void => {
      if (n.type === "decorated_definition") {
        const def =
          n.childForFieldName("definition") ??
          this.findChildByType(n, "function_definition") ??
          this.findChildByType(n, "class_definition")
        const nameNode = def?.childForFieldName("name")
        // THE SOURCE MUST BE A PUBLISHED SYMBOL, and there are exactly two ways this shape
        // fails that test — both are SKIPS, not attributions:
        //
        //   1. a def/class inside a FUNCTION BODY is a LOCAL on this family's contract
        //      (PY-28). It publishes no symbol, so the decorator has no declaration in the
        //      graph to be applied TO. The ruling for this emission is explicit: no
        //      row, and do not re-attribute it to the enclosing symbol — a decorator is
        //      part of the DEF's identity, not a fact about the body that contains it.
        //   2. a SHADOWED definition (`phantoms`, #748) is a body the runtime rebound away;
        //      its decorators belong to a declaration the graph does not hold either.
        if (def && nameNode?.text && !this.isPhantom(def, phantoms) && !this.hasEnclosingFunctionBody(def)) {
          for (let i = 0; i < n.namedChildCount; i++) {
            const c = n.namedChild(i)
            if (!c || c.type !== "decorator") continue
            const target = this.decoratorReferenceTarget(c)
            if (!target) continue
            this.pushRel(ctx, nameNode.text, target.target, ASTEngine.RelationshipType.Decorates, 1.0, {
              pythonSpecific: true,
              isDecorator: true,
              // THE WRITTEN ROUTE, for the import-evidence claim's route-bound shape
              // (`@functools.wraps(...)` -> target `functools.wraps`, route the same chain,
              // root `functools` bound by this file's import). For a bare name the target IS
              // the route and the claim's target-bound shape reads it directly.
              ...(target.chain ? { qualified: target.chain } : {}),
              // PY-R6-A01 — THE RECEIVER'S PROVENANCE, as a reason code. A dotted decorator is a
              // member of its root: `@app.route` / `@register.simple_tag` / `@MyClass.deco`.
              // The SAME classification the call emitter gives a member call:
              //   - `self.`/`cls.` root           -> dispatch-on-parameter (implicit receiver)
              //   - root is an IMPORTED MODULE     -> NO code here (the import-evidence claim
              //                                      classifies it `external-member-call` /
              //                                      qualified-external from the written route)
              //   - any other root (a module-level VALUE: `register = template.Library()`,
              //     `app = Flask(...)`, a class attribute) -> dispatch-on-receiver: the member's
              //     owner is a value whose type no static evidence names in this file.
              // Without this code the instrument's verdict axis had no bucket for those rows and
              // counted them UNEXPLAINED (65 rows of `@register.simple_tag`/`@inclusion_tag`,
              // measured 2026-12-30); with it they land on the declared-dynamic axis, which is
              // the honest one — the receiver is a runtime value, not a dangling name.
              ...(target.chain ? { reasonCode: this.decoratorReceiverReason(target.chain, ctx) } : {}),
            }, this.nodeLine(target.node))
          }
        }
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const child = n.namedChild(i)
        if (child) walk(child)
      }
    }
    walk(rootNode)
  }

  /**
   * IS THIS DECLARATION INSIDE A FUNCTION BODY? — the python scope test the main walk applies
   * (`a def inside a def is a local; only a module/class-body def is published`), asked here
   * as a property of the node so the decorator pass and the symbol publisher cannot disagree.
   * The walk starts at the declaration's PARENT: the declaration's own `function_definition`
   * node is not an enclosing body, it is the symbol.
   */
  private hasEnclosingFunctionBody(def: Node): boolean {
    let p: Node | null = def.parent
    while (p) {
      if (p.type === "function_definition" || p.type === "lambda") return true
      p = p.parent
    }
    return false
  }

  /**
   * THE PROJECT-INDEX PASS — the analyzer side of `context.projectIndex` (handoff §8.3), and the
   * capability the whole project-index contract was built for on this lane (Lead commits
   * `c83faa798` / `26c90c99d`: `modules` and `symbolCounts` exist exactly so this pass can be
   * written without fabricating a verification).
   *
   * FAIL-CLOSED BY CONSTRUCTION. No index, or `complete !== true`, returns before touching an
   * edge: every sampled run, every index-less run and every incremental run is byte-identical to
   * the behaviour before this method existed. The completeness bit is the whole licence — a
   * fragment of a project that says "no such module" is not the project saying it, and the
   * fragment-vs-project confusion is the defect the ProjectIndex docstring records.
   *
   * THREE OPERATIONS, and their difference is the difference between a resolution and a claim:
   *
   *   · RESOLUTION (`project-local`) — the file's own import names a module the COMPLETE index
   *     proves this project ships (a dotted-path suffix match, at least two segments; see
   *     `projectModuleLocalityOf`). The edge's target becomes the ITEM the import binds — the
   *     symbol the edge actually refers to — but ONLY when `symbolCounts` says that name is
   *     declared exactly ONCE in the project: the same-named false-binding risk is the measured
   *     5 py / 432 ts / 276 js class, and a count of 1 is production's own strategy-2 condition.
   *     The module stays in `metadata.module`, and `metadata.qualified` gains the written route,
   *     so nothing the edge means is lost. A namespace/wildcard import (`import a.b`,
   *     `from a.b import *`) binds no single name, so it gains the FACT
   *     (`metadata.projectLocalModule`) and no retarget.
   *
   *   · CLAIM (`third-party`) — the complete index proves the project does not ship the module.
   *     The IMPORTS edge (a `module:item` spelling no claim kind could verify before the
   *     `moduleNamespace` kind existed) is certified with that kind: `isExternalTarget` +
   *     `externalReason: "module-namespace"` + `externalSpecifier`. It is verify-never-refute at
   *     the arbiter (a module the project turns out to ship reads `ext?`, never a refutation), so
   *     a wrong answer here can cost a pass but can never become a false statement about another
   *     repository.
   *
   *   · SUPPRESSION (`project-local` on a name-bound route) — handled by
   *     `certifyImportEvidenceClaims`, which consults `ctx.projectModuleVerdict` and refuses the
   *     external claim for a name whose module the index proves is this project's OWN code. A
   *     claim of externality on project code is the one outcome this lane treats as a false
   *     statement, and before the index existed it had no way to avoid it.
   *
   * THE LEADING DOT IS PART OF THE RULE. A relative module names this project BY THE GRAMMAR, so
   * it is never asked about (and never claimed external); the previous round already paid for
   * stripping it (`from .types import UUID` became a verified stdlib edge — 6 false
   * `verified external` rows).
   */
  /**
   * PY-D50 (2026-11-27) — A RELATIVE IMPORT'S BINDING, CLAIMED ONLY WHERE THE NAME MODEL HAS NO ANSWER.
   *
   * `from .utils import urlparse` binds `urlparse` in this file, and no declaration HERE answers to it.
   * Measured on the whole population: **3,163 unresolved rows** name a binding a relative import
   * introduced (2,786 bare, 377 aliased; 711 files). The claim shape has existed since PY-D43 — and so
   * has its price: emitted UNCONDITIONALLY it converted 3,014 rows and TOOK 73,291 resolutions, because
   * an import-evidence claim is authoritative over the name model at the arbiter. The lane reverted it
   * rather than narrowing, because a per-file analyzer could not tell which rows the model had answered.
   *
   * THE INDEX CAN TELL. `projectIndex.symbolCounts` is the project's own declaration count per name:
   * `1` means the name model WILL answer the row, and a claim there would replace a resolution with a
   * binding; `0` or `>1` means it will not, and a claim on those rows is ADDITIVE by construction.
   * Everything else is unchanged from the refused version: the binding must come from this file's own
   * relative import, the target must not be declared here, and the row must not already carry a claim.
   */
  private applyIndexRelativeBindingClaims(ctx: PythonContext, context?: ASTEngine.AnalyzeContext): void {
    const index = context?.projectIndex
    if (!index || index.complete !== true) return
    const counts = index.symbolCounts
    if (!counts || typeof counts.get !== "function") return
    const relatives = ctx.relativeImportBindings
    if (!relatives || relatives.size === 0) return
    const declaredHere = new Set<string>()
    for (const s of ctx.symbols) {
      const nm = String(s.name ?? "")
      if (nm.length > 0) declaredHere.add(nm)
    }
    for (const r of ctx.relationships) {
      const md = (r.metadata ?? {}) as Record<string, any>
      if (md.isExternalTarget === true) continue
      if (md.importedBinding !== undefined || md.importedName !== undefined || md.receiverImport !== undefined) continue
      if (md.owner !== undefined || md.localBinding === true) continue
      if (md.languageNamespace !== undefined) continue
      const target = String(r.target ?? "")
      if (target.length === 0 || target.includes(".") || target.includes(":")) continue
      if (declaredHere.has(target)) continue
      // THE SCOPING CONDITION, and the whole reason this claim is admissible: the name model answers
      // a name declared EXACTLY ONCE, so a claim is unsound there and sound everywhere else.
      const count = counts.get(target) ?? 0
      if (count <= 1) continue
      const bound = relatives.get(target)
      if (bound === undefined) continue
      if (bound.specifier.length === 0 || bound.binding.length === 0) continue
      md.importedBinding = { specifier: bound.specifier, binding: bound.binding }
    }
  }

  /**
   * PY-D47 (2026-11-27) — THE QUALIFIED BASE, USED WHERE IT IS THE ONLY EVIDENCE LEFT.
   *
   * `class LegacyControllerJSONEncoder(_legacy.Encoder)` writes the base QUALIFIED, and this analyzer
   * already keeps that spelling in `metadata.qualified`. Measured over the whole population: of 2,640
   * ambiguous `extends` rows, **1,461 (55%) are qualified** and 1,179 are bare — so for the majority the
   * evidence is published and unused.
   *
   * WHY IT CANNOT BE EMITTED WITHOUT THE INDEX. An import-evidence claim is AUTHORITATIVE over the name
   * model at the arbiter (PY-D43 measured the price: **-73,291 resolutions** when claims landed on rows
   * the model had answered). So the claim may only ride on rows the model CANNOT answer, and the only
   * way a per-file analyzer can know that is the project's own declaration counts: `symbolCounts > 1`
   * means more than one declaration carries the leaf, which is exactly what makes the row ambiguous.
   *
   * THE GUARDS, all fail-closed: a COMPLETE index; the leaf declared MORE THAN ONCE (else the row
   * resolves by name and a claim would replace a resolution with a binding); the leaf not written
   * dotted; the root of the written chain bound by an ABSOLUTE import in this file; the import not
   * conditional-hidden at the row's line.
   */
  private applyIndexQualifiedBaseClaims(ctx: PythonContext, context?: ASTEngine.AnalyzeContext): void {
    const index = context?.projectIndex
    if (!index || index.complete !== true) return
    const counts = index.symbolCounts
    if (!counts || typeof counts.get !== "function") return
    const declaredHere = new Set<string>()
    for (const s of ctx.symbols) {
      const nm = String(s.name ?? "")
      if (nm.length > 0) declaredHere.add(nm)
    }
    for (const r of ctx.relationships) {
      const label = String(r.type ?? (r as any).relationshipType ?? "")
      if (label !== "extends" && label !== "implements") continue
      const md = (r.metadata ?? (r.metadata = {})) as Record<string, any>
      if (md.isExternalTarget === true || md.importedBinding !== undefined || md.importedName !== undefined) continue
      const target = String(r.target ?? "")
      if (target.length === 0 || target.includes(".") || target.includes(":")) continue
      const route = String(md.qualified ?? "")
      if (route.indexOf(".") <= 0) continue
      if (declaredHere.has(target)) continue
      const count = counts.get(target) ?? 0
      if (count < 2) continue
      const root = dottedChainRoot(route)
      if (root.length === 0) continue
      const specifier = ctx.moduleImportBindings.get(root)
      if (specifier === undefined || specifier.length === 0) continue
      // THE ROOT MUST BE A MODULE, NOT A CLASS. `from sqlalchemy.orm import RelationshipProperty`
      // followed by `class MyFactory(RelationshipProperty.Comparator)` writes a dotted base whose root
      // is an imported CLASS, so `RelationshipProperty.Comparator` is an ATTRIBUTE of a class and not a
      // member of a module — claiming it as an imported module member is a false statement, and the
      // arbiter refuted exactly those rows (2 of them, `sqlalchemy/test/orm/test_mapper.py:3323/3331`).
      // The binding SHAPE is the discriminator, and it is the same one the namespace claim uses.
      if (ctx.moduleImportBindingShape.get(root) !== "namespace") continue
      if (this.conditionalImportHides(ctx, root, Number((r as any).line_number ?? 0))) continue
      // RECEIVER POSITION, NOT TARGET POSITION — and the first version of this line got it wrong in a
      // way only the arbiter could see. `import pkg._legacy as _legacy` binds `_legacy`, so the file's
      // import evidence holds `{pkg._legacy -> {_legacy}}` and a claim `{specifier, binding: "Encoder"}`
      // is REFUTED (measured: `bindFAIL 0 -> 810` on the two-repository indexed arm). The truth is that
      // the base is a MEMBER of an imported RECEIVER, which is the shape `receiverImport` states and
      // the arbiter verifies by checking the RECEIVER's binding.
      md.receiverImport = { specifier, binding: root }
    }
  }

  private applyProjectIndexFacts(ctx: PythonContext, context?: ASTEngine.AnalyzeContext): void {
    const index = context?.projectIndex
    if (!index || index.complete !== true) return
    if (!index.modules || index.modules.size === 0) return
    const locality = projectModuleLocalityOf(index)
    ctx.projectModuleVerdict = locality
    for (const r of ctx.relationships) {
      if (String(r.type ?? r.relationshipType ?? "") !== "imports") continue
      const md = (r.metadata ?? (r.metadata = {})) as Record<string, any>
      const target = String(r.target ?? "")
      let module = typeof md.module === "string" ? String(md.module) : ""
      const colon = target.lastIndexOf(":")
      if (module === "" && colon > 0) module = target.slice(0, colon)
      if (module === "" || module.startsWith(".") || module === "__future__") continue
      const verdict = locality(module)
      if (verdict === "third-party") {
        md.isExternalTarget = true
        md.externalReason = "module-namespace"
        md.externalSpecifier = module
        continue
      }
      if (verdict !== "project-local") continue
      md.projectLocalModule = true
      // A PROJECT-LOCAL IMPORT IS NOT STDLIB, whatever its top segment spells: the suffix proof
      // outranks the name list, and the name list was the only evidence before the index.
      delete md.isStdlib
      if (md.externalReason === "pythonStdlib") delete md.externalReason
      const item = colon > 0 ? target.slice(colon + 1) : "*"
      if (item === "" || item === "*" || item.indexOf(".") !== -1 || dottedChainRoot(item) !== item) continue
      // THE TRUST TEST IS THE COUNT, not presence: `symbolNames.has` cannot tell one declaration
      // from four, and picking one of four same-named declarations is the false-binding class the
      // lane already refused. Absent counts (an older payload) read as "cannot trust".
      const count = index.symbolCounts?.get(item)
      if (count !== 1) continue
      r.target = item
      if (typeof (r as any).toSymbol === "string") (r as any).toSymbol = item
      md.qualified = `${module}.${item}`
      md.projectIndexResolution = "item-declared-once"
      // The edge is a RESOLUTION candidate, so it must not carry an external claim it would
      // contradict; a project-local import was never external evidence anyway.
      delete md.isExternalTarget
      delete md.externalSpecifier
    }
    // ── THE IMPORT ROWS, WHICH ARE A DIFFERENT SEAM FROM THE EDGES (PY-D52, 2026-12-07) ────────
    //
    // The loop above settles what the EDGE says. It does not settle what `brain_import` says, and
    // the two are written from different fields: `brain_import.is_external` is projected by the
    // worker from `ImportInfo.isExternal`, and this analyzer NEVER SET IT. So the column fell to
    // the worker's fallback — `!module.startsWith(".") && !module.startsWith("/")`, a JS/TS idiom
    // meaning "a bare specifier is a package" — applied to a language where `from brain_sdk import
    // SampleAppBrain` and `from typing import Optional` are spelled identically, and where the
    // project's OWN modules are imported bare because python puts their directory on `sys.path`.
    //
    // MEASURED on the SampleApp corpus (156 files, 1,238 import rows, complete project index):
    // **121 rows are marked `is_external=1` while the root of their `import_path` is a module this
    // project SHIPS** — 98 of them importing a name declared INSIDE that very file
    // (`brain_sdk` -> `SampleAppBrain` in `tools/brain/sdk/python/brain_sdk.py`). The store was
    // saying "not ours" about its own code, which is the one outcome this lane treats as a false
    // statement.
    //
    // WHY THE INDEX IS THE ONLY HONEST EVIDENCE. A per-file analyzer cannot know whether
    // `brain_sdk` is this project's module or a pip package — the name alone never says it. The
    // complete project index does, and it carries the two facts this question needs:
    // `index.modules` (every path, stem and directory segment the project ships) and
    // `index.symbolCounts`.
    //
    // THE PREDICATE IS NOT `projectModuleLocalityOf`, AND THAT DIFFERENCE WAS MEASURED. That
    // predicate answers a BINDING question ("does this dotted module line up with a real file, so
    // the item can be bound?") and therefore requires TWO OR MORE segments — a one-segment name
    // could match a same-named file anywhere, which is the false-binding class this lane already
    // refused. Applied here it returns `unknown` for `brain_sdk`, `sys` and `memory_guard` alike,
    // so it settled nothing: measured, the pass changed ZERO of the 1,238 rows.
    //
    // THIS question is different and needs a different rule: "may a reader look INSIDE the project
    // for this module?" A one-segment import CAN name a project module (python puts the module's
    // directory on `sys.path`, and SampleApp imports its own `brain_sdk`, `memory_guard`,
    // `context_ranker` that way), and answering `false` here does not bind anything — it only says
    // the module is not third-party.
    //
    // THE STDLIB EXCLUSION IS THE WHOLE SAFETY. `typing`, `sys`, `json` and `os` are exactly the
    // spellings a project stem can collide with (this corpus has files named nothing like them, but
    // a project MAY ship `json.py`), and a stdlib name is external by the LANGUAGE's manifest. So a
    // root in the committed stdlib vocabulary keeps its external flag, whatever the project ships —
    // measured on this corpus, that exclusion protects 1,041 of the 1,162 bare-specifier claims.
    const projectRoots = new Set<string>()
    for (const raw of index.modules ?? new Set<string>()) {
      const text = String(raw)
      let norm = ""
      for (let i = 0; i < text.length; i++) norm += text[i] === "\\" ? "/" : text[i]
      if (norm.length === 0) continue
      const slash = norm.lastIndexOf("/")
      const base = slash >= 0 ? norm.slice(slash + 1) : norm
      const dot = base.lastIndexOf(".")
      if (dot > 0 && base.slice(0, dot).length > 0) projectRoots.add(base.slice(0, dot))
      if (slash > 0) {
        const dir = norm.slice(0, slash)
        const dSlash = dir.lastIndexOf("/")
        projectRoots.add(dSlash >= 0 ? dir.slice(dSlash + 1) : dir)
      }
    }
    for (const imp of ctx.imports) {
      const module = String(imp.module ?? imp.path ?? "")
      if (module === "" || module.startsWith(".") || module.startsWith("/")) continue
      const root = module.split(".")[0] ?? ""
      if (root === "") continue
      // A stdlib name is external by the language's own manifest — never overridden here.
      if (PY_STDLIB_MODULES.has(root)) continue
      if (!projectRoots.has(root)) continue
      // TWO KEYS, AND THE SECOND ONE IS THE ONE THAT REACHES THE STORE. `ImportInfo.isExternal`
      // is the analyzer-side field, and the worker projection DOES read it — but only as a
      // `=== true` test: its ternary checks `declared.isExternal === false` for the negative case
      // and never `i.isExternal === false`, so a bare `false` on the field falls through to the
      // bare-specifier heuristic and is read as external again. Measured directly: setting the
      // field alone moved ZERO of the 1,238 rows. `metadata.isExternal` is the spelling that
      // ternary DOES honour on the negative side, so both are written — the field for any direct
      // reader of `ctx.imports`, the metadata for the projection.
      ;(imp as Record<string, any>).isExternal = false
      const md = (imp.metadata ?? (imp.metadata = {})) as Record<string, any>
      md.isExternal = false
    }
  }

  /**
   * The NAME a `decorator` node WRITES, the node that writes it, and the written CHAIN.
   *
   * `decorator` is `"@"` + one of {identifier, attribute, call, subscript} in this grammar,
   * and a call's `function` / a subscript's `value` / a parenthesised expression's inner node
   * are the same shapes one level down. THE ARGUMENTS ARE NOT PART OF THE NAME: `@lib.inject("db")`
   * depends on `lib.inject`, and the `"db"` in the parens is an argument of that call, not a
   * second dependency of the decorated declaration.
   *
   * The TARGET is the written chain (`lib.inject`, `login`) — the spelling for this
   * emission — and `chain` is present only when the written name HAS a chain, so the
   * import-evidence claim can read the route it needs. Anything that names no readable
   * decorator (a lambda, a comprehension) returns null rather than a text-sliced guess.
   */
  private decoratorReferenceTarget(
    decorator: Node,
  ): { target: string; node: Node; chain?: string } | null {
    const read = (n: Node): { target: string; node: Node; chain?: string } | null => {
      if (n.type === "identifier") return n.text === "" ? null : { target: n.text, node: n }
      if (n.type === "attribute") {
        const leaf = n.childForFieldName("attribute") ?? n.namedChild(n.namedChildCount - 1)
        if (!leaf || leaf.type !== "identifier" || leaf.text === "") return null
        return { target: n.text, node: leaf, chain: n.text }
      }
      if (n.type === "call") {
        const fn = n.childForFieldName("function") ?? n.namedChild(0)
        return fn ? read(fn) : null
      }
      if (n.type === "subscript") {
        const value = n.childForFieldName("value") ?? n.namedChild(0)
        return value ? read(value) : null
      }
      if (n.type === "parenthesized_expression") {
        const inner = n.namedChild(0)
        return inner ? read(inner) : null
      }
      return null
    }
    const inner = decorator.namedChild(0)
    return inner ? read(inner) : null
  }

  /**
   * THE PUBLISHED SYMBOL A STATEMENT INSIDE A BODY BELONGS TO — PY-28's rule, extracted so
   * the type-reference walk and the decorator pass cannot disagree about it (they are the
   * same question asked at two sites: "this fact is written inside a body; which symbol in
   * the graph does that body belong to?").
   *
   * The replay is the main walk's model, replayed OUTERMOST-FIRST: entering a `class`
   * sets the class and CLEARS the function scope (a def directly in a class body is a
   * Method of that class), and entering a `function_definition` while one is already open
   * changes nothing — so a def two levels deep still belongs to the OUTERMOST def on the
   * path, which is the published one. A statement with no enclosing def or class belongs to
   * the MODULE, and the module's name is the file stem — the same derivation `imports`
   * uses, so one file has one module identity (PY-4).
   *
   * WHY THIS IS A METHOD AND NOT A LOCAL CLOSURE ANY MORE: the decorated-definition pass
   * needs exactly this answer for a decorated NESTED def (`@login def nested()` inside a
   * method), and a second copy of the rule would be two rules. Pinned by
   * `python/nested-def-reference-source` (the four reference shapes) and
   * `python/decorators-are-references` (the nested-decorator shape).
   */
  private resolveReferenceSource(start: Node, moduleName: string): string {
    // Include the start node itself: a function's return annotation
    // resolves to the function, not its enclosing scope.
    const chain: Node[] = []
    let p: Node | null = start
    while (p) { chain.push(p); p = p.parent }
    let fn: string | undefined
    let cls: string | undefined
    for (let i = chain.length - 1; i >= 0; i--) {
      const n = chain[i]
      if (n.type === "class_definition") {
        const nm = this.findChildByType(n, "identifier")?.text
        if (nm) { cls = nm; fn = undefined }
      } else if (n.type === "function_definition") {
        if (fn === undefined) {
          const nm = this.findChildByType(n, "identifier")?.text
          if (nm) fn = nm
        }
      }
    }
    if (fn !== undefined) return fn
    if (cls !== undefined) return cls
    return moduleName
  }

  private isAsyncFunction(node: Node): boolean {
    // This grammar emits `function_definition` for async defs too — an
    // anonymous `async` token is the first child.
    for (let i = 0; i < node.childCount; i++) {
      const c = node.child(i)
      if (c && c.type === "async") return true
    }
    return false
  }

  private findChildByType(node: Node, type: string): Node | null {
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child && child.type === type) return child
    }
    return null
  }

  private extractParameters(node: Node): ASTEngine.Parameter[] {
    const paramsList = this.findChildByType(node, "parameters")
    if (!paramsList) return []
    const params: ASTEngine.Parameter[] = []
    for (let i = 0; i < paramsList.namedChildCount; i++) {
      const p = paramsList.namedChild(i)
      if (!p) continue
      if (p.type === "identifier") {
        params.push({ name: p.text })
      } else if (p.type === "list_splat_pattern") {
        const inner = this.findChildByType(p, "identifier")
        if (inner) params.push({ name: `*${inner.text}`, isVariadic: true })
      } else if (p.type === "dictionary_splat_pattern") {
        const inner = this.findChildByType(p, "identifier")
        if (inner) params.push({ name: `**${inner.text}`, isVariadic: true })
      } else if (p.type === "typed_parameter") {
        const nameNode = this.findChildByType(p, "identifier")
        const typeNode = this.findChildByType(p, "type")
        if (nameNode) params.push({ name: nameNode.text, type: typeNode ? typeNode.text : undefined })
      } else if (p.type === "default_parameter" || p.type === "typed_default_parameter") {
        const nameNode = this.findChildByType(p, "identifier")
        const typeNode = this.findChildByType(p, "type")
        if (nameNode) params.push({ name: nameNode.text, type: typeNode ? typeNode.text : undefined, isOptional: true })
      }
    }
    return params
  }

  private extractReturnType(node: Node): string | undefined {
    const typeNode = this.findChildByType(node, "type")
    return typeNode ? typeNode.text : undefined
  }

  private extractDocstring(node: Node): string | undefined {
    const body = this.findChildByType(node, "block")
    if (body && body.namedChildCount > 0) {
      const firstStmt = body.namedChild(0)
      if (firstStmt && firstStmt.type === "expression_statement") {
        const strNode = firstStmt.namedChild(0)
        if (strNode && strNode.type === "string") {
          return this.unquote(strNode)
        }
      }
    }
    return undefined
  }

  // Regex-free string literal unquoting: prefers the grammar's
  // string_content child; falls back to a first/last-char scan.
  private unquote(node: Node): string {
    const content = this.findChildByType(node, "string_content")
    if (content) return content.text
    const text = node.text.trim()
    if (text.length >= 6) {
      const triple = text.slice(0, 3)
      if ((triple === '"""' || triple === "'''") && text.endsWith(triple)) {
        return text.slice(3, -3).trim()
      }
    }
    if (text.length >= 2) {
      const first = text[0]
      if ((first === '"' || first === "'") && text[text.length - 1] === first) {
        return text.slice(1, -1)
      }
    }
    return text
  }

  private pythonVisibility(name: string): string {
    if (name.startsWith("__") && !name.endsWith("__")) return "private"
    if (name.startsWith("_")) return "protected"
    return "public"
  }

  /**
   * PYD1 — per-symbol cyclomatic complexity (family contract: csharp #264,
   * ruby RUBD6, js/ts methodComplexity). Python decision points: if/elif,
   * for/while, match/case, try/except, with, conditional_expression, and the
   * `and`/`or` boolean_operator nodes. The walker's global counter counts the
   * whole FILE; this per-node walk scopes the count to one function body.
   * Nested defs are skipped — their branches belong to the nested symbol.
   */
  private methodComplexity(node: Node): number {
    let c = 1
    const stack: Node[] = [node]
    while (stack.length) {
      const n = stack.pop()!
      if (
        n.type === "if_statement" || n.type === "elif_clause" ||
        n.type === "for_statement" || n.type === "while_statement" ||
        n.type === "match_statement" || n.type === "case_clause" ||
        n.type === "try_statement" || n.type === "except_clause" ||
        n.type === "with_statement" || n.type === "conditional_expression"
      ) {
        c++
      } else if (n.type === "boolean_operator") {
        for (let i = 0; i < n.childCount; i++) {
          const ch = n.child(i)
          if (ch && (ch.type === "and" || ch.type === "or")) { c++; break }
        }
      }
      // Nested function/class bodies are separate symbols — do not count
      // their decision points into this one.
      if (n !== node && (n.type === "function_definition" || n.type === "class_definition")) continue
      for (let i = 0; i < n.namedChildCount; i++) {
        const child = n.namedChild(i)
        if (child) stack.push(child)
      }
    }
    return c
  }

  /**
   * PYD1 — evidence tiers (csharp #419-D family contract). Every edge leaves
   * this analyzer with an evidenceClass: contains/exports structural,
   * imports import_based, references reference_qualified, extends/overrides
   * structural, calls/uses/instantiates usage_contextual. Metadata already
   * set at emission sites is never overwritten.
   */
  private classifyEvidenceTier(relationships: ASTEngine.UniversalRelationship[]): void {
    for (const r of relationships) {
      const md = r.metadata ?? (r.metadata = {})
      if (md.evidenceClass) continue
      const t = String(r.type ?? r.relationshipType ?? "")
      if (t === "overrides") {
        // M37.10 family contract: verified overrides are structural; a
        // Pass-3 first-parent guess is only "inferred" (the external base
        // may not even declare the method).
        md.evidenceClass = (r.confidence ?? 0) >= 0.9 ? "structural" : "inferred"
        continue
      }
      if (t === "contains" || t === "exports" || t === "extends") {
        md.evidenceClass = "structural"
        continue
      }
      if (t === "implements") {
        // `implements` gets the same tier as `extends` when it is written in the HEADER —
        // `class Repository(ABC)` is a declaration this parse read, at confidence 1.0, and
        // `python/interface-implements` pins `evidenceClass: structural` on it.
        //
        // NOT for every row of the type, though. The `.register()` form is read from a CALL
        // SITE (`collections.abc.Sequence.register(Row)`), which is a use of the interface
        // rather than a declaration in a header, and it is 0.9 because the argument is a
        // leaf name the analyzer may not have read. Calling that `structural` would put a
        // usage-derived claim in the tier reserved for what the source says outright, so it
        // keeps the default. The split is on the SAME boundary the reason codes draw
        // (`interface-base-proven`-family vs `virtual-registration`), so the two fields
        // cannot drift into disagreeing about which rows are declarations.
        md.evidenceClass = (r.confidence ?? 0) >= 0.95 ? "structural" : "usage_contextual"
        continue
      }
      if (t === "imports") { md.evidenceClass = "import_based"; continue }
      if (t === "decorates") {
        // A decorator is WRITTEN in the declaration's header — `@lib.inject("db")` is applied
        // to the def/class by the source itself, at confidence 1.0 — so it is a declaration
        // fact, the same tier `extends`/`implements`-from-header get. It is not a call: the
        // ARGUMENTS are a different dependency (and are not rows), the decorator application
        // is not dispatched through a value at this site.
        md.evidenceClass = "structural"
        continue
      }
      if (t === "references") {
        md.evidenceClass = md.isImport ? "import_based" : "reference_qualified"
        continue
      }
      md.evidenceClass = "usage_contextual"
    }
  }

  /**
   * THE LANGUAGE-NAMESPACE CLAIM — certify the edges whose TARGET is a name in the
   * interpreter's own builtin namespace.
   *
   * THE DEFECT THIS CLOSES. Python's runtime namespace is not a project, so `dict`, `tuple`,
   * `object`, `Exception` and `ValueError` can never be answered by any key space this corpus
   * builds — and the lane measures them as a named axis (`builtin`, 868 of 8,715 unresolved on
   * its own 400-file draw; 461 of them `references`, 330 `calls`, 77 `extends`) while publishing
   * NOTHING the arbiter reads. `causeOK` is 0 on every type of this lane, so clause 2 is
   * satisfied vacuously: an unmarked external edge is indistinguishable from a broken one, and
   * the gate says so (`incoming-gate.ts` docstring: *"an unmarked external edge is
   * indistinguishable from a broken one, so it counts against the lane"*). This is the fleet's
   * finding (a): the lane already computes the reason and publishes it on no key the gate reads.
   *
   * WHY A CLAIM AND NOT A RESOLUTION. The namespace claim is read ONLY where the target names
   * nothing (`classifyEdge`'s `decls === 0` branch), so it CANNOT raise `resolved`, cannot move
   * a tie-break, and cannot touch `collRes` — the axis this programme measures at ~75% wrong.
   * Everything it can do is re-label an edge that is already a gap as a STATED, refutable one.
   *
   * FIVE GUARDS, each evidential:
   *   1. the target is in `PY_BUILTIN_NAMESPACE` — the declared, closed list that IS the claim's
   *      evidence (the interpreter's `builtins` namespace, one command to regenerate);
   *   2. the file does not DECLARE that name itself (`declaredHere`) — `class Exception: ...` in
   *      a real file makes the name a declaration, and the claim would then be false;
   *   3. the file does not BIND it by an import (`boundByImport`) — `from mymod import
   *      Exception` makes the name a local binding of this file, and python resolves it there
   *      before the builtin namespace is ever consulted. Import bindings are NOT published as
   *      symbols, so guard 2 alone does not cover them;
   *   4. the edge type is one whose target names a thing rather than a member or a declaration
   *      (`PY_NAMESPACE_CLAIM_TYPES`);
   *   5. the edge's own reason code does not say the name is bound in this file
   *      (`PY_NAMESPACE_REFUSING_REASONS`).
   *
   * One claim per edge, and an edge that already carries a claim keeps its mechanism — the rule
   * zig's own post-pass states, so a reader can see WHICH mechanism verified what. THE TARGET IS
   * NEVER REWRITTEN HERE: the value is additive metadata, so every pre-existing field of every
   * edge this lane emitted is byte-identical.
   */
  private certifyLanguageNamespaceRoutes(ctx: PythonContext): void {
    const declaredHere = new Set<string>()
    for (const s of ctx.symbols) declaredHere.add(String(s.name))
    // The same rule the module-variable publisher uses for "an import already binds this name"
    // (`collectGlobalWriteNames`): an aliased row binds its alias, a namespace import binds its
    // root, and a `from` row binds its items.
    const boundByImport = new Set<string>()
    for (const im of ctx.imports) {
      if (im.alias) boundByImport.add(im.alias)
      if (im.module && im.isNamespaceImport) boundByImport.add(im.module.split(".")[0]!)
      if (!(im.items ?? []).includes("*")) {
        for (const it of im.items ?? []) if (it !== "*") boundByImport.add(it)
        for (const binding of im.itemBindings ?? []) {
          if (binding.as) boundByImport.add(String(binding.as))
        }
      }
    }
    // THE IMPORT-BOUND NAMES, for the guard list above and nothing else. `boundByImport` is this
    // certifier's REFUSAL list — "a file that imports this name owns it, not the interpreter" —
    // and the two claim branches below each re-derive their own import evidence from
    // `moduleImportBindings` where the fact they need is the INVERSE (an import is what makes the
    // name a module). Keeping the two roles apart is what stops a refusal from being read as
    // evidence.
    for (const r of ctx.relationships) {
      const md = r.metadata as Record<string, any> | undefined
      if (!md || typeof md !== "object") continue
      if (md.languageNamespace !== undefined) continue
      const label = String(r.type ?? r.relationshipType ?? "")
      const tgt = String(r.target ?? "")
      if (tgt.length === 0) continue
      // ── A CALL WHOSE TARGET IS A NAMESPACE NAME THE EMITTER COULD NOT SWALLOW ──────────────
      // `raise SystemExit(main())` / `raise AssertionError(...)` are `calls` rows; the emitter's
      // builtin filter only covers the CALLABLE builtins, so the exception and warning names reach
      // the edge set and used to read `unresolved`. The three guards here are the ones the
      // existing claim already stated (not declared here, not imported here, not a local binding)
      // plus the reason code, which is what makes the target a name the source wrote BARE rather
      // than a receiver's member leaf.
      if (label === "calls") {
        if (!PY_NAMESPACE_BARE_CALL_REASONS.has(String(md.reasonCode ?? ""))) continue
        if (!PY_NAMESPACE_CALL_SURVIVORS.has(tgt)) continue
        if (declaredHere.has(tgt)) continue
        if (boundByImport.has(tgt)) continue
        if (PY_NAMESPACE_REFUSING_REASONS.has(String(md.reasonCode ?? ""))) continue
        md.languageNamespace = [...PY_BUILTIN_NAMESPACE]
        continue
      }
      // ── A MEMBER READ IS NOT ADMITTED HERE, AND THAT WAS MEASURED, NOT ASSUMED ──────────────
      // The tempting extension is the `uses` row whose route is a module (`os.path`, `sys.argv`):
      // the LEAF is not a namespace name, but the ROOT is. It was implemented and MEASURED on this
      // population and the arbiter REFUTED it on **119 rows** — and the refutation is the arbiter
      // being right. The namespace claim is verified by matching its declared roots against the
      // TARGET (`namespaceMatchOf(tgt, roots)`), and on a `uses` row the target is the member LEAF,
      // so the claim can never verify a route. Widening the claim kind is not this lane's edit to
      // make (the arbiter is shared by every lane), so the row keeps the old reading: the leaf it
      // publishes is not a name the interpreter owns, and `unresolved` is the honest answer.
      if (!PY_NAMESPACE_CLAIM_TYPES.has(label)) continue
      if (!PY_BUILTIN_NAMESPACE.has(tgt)) continue
      if (declaredHere.has(tgt)) continue
      if (boundByImport.has(tgt)) continue
      if (PY_NAMESPACE_REFUSING_REASONS.has(String(md.reasonCode ?? ""))) continue
      md.languageNamespace = [...PY_BUILTIN_NAMESPACE]
    }
  }

  /**
   * THE IMPORT-EVIDENCE EXTERNAL CLAIM, certified on the COMPLETE edge set.
   *
   * The evidence and the guards are stated on `PY_IMPORT_CLAIM_TYPES`; this is the mechanism.
   * Two shapes, because a python name reaches a module in two ways:
   *
   *   TARGET-BOUND  the target IS a name this file's module scope binds by import
   *                 (`from pathlib import Path` -> `references f -> Path`)
   *   ROUTE-BOUND   the target is a MEMBER, and the edge's own `metadata.qualified` chain starts
   *                 at such a binding (`import os` -> `calls f -> getenv`, route `os.getenv`)
   *
   * THE ROUTE IS READ FROM THE EDGE, not re-derived: it is the spelling the source wrote, and it
   * is the same field the endpoint fixtures pin. A dotted target whose root is NOT a binding
   * (`self.x`, `rows.x`) gets nothing — that is the dynamic class, and it is deliberately left
   * unresolved.
   *
   * THE CLAIM'S SPELLING follows java's precedent (`real-java-analyzer.ts:4029-4040`):
   * `isExternalTarget` (the key the arbiter's EXTERNAL_KEYS list reads) plus `externalReason`
   * and `externalSpecifier`, so a reader can audit WHY this edge was certified and WHICH module
   * the name came from instead of trusting a boolean.
   */

  /**
   * THE PYTHON-STDLIB CITATION (D7 depth, 2026-10-19): an external claim whose TARGET's namespace
   * root is a CPython standard-library module is CITABLE through the existing `namespace` claim
   * kind, and this method declares the root on the edge (`metadata.languageNamespace: [root]`).
   *
   * WHY ONLY SOME ROWS. The arbiter checks the root OF THE TARGET against the array and REFUTES
   * anything outside it. Measured on the arm's 40,419 ext? rows: 116 match under the dotted
   * matcher and 11,167 more are colon-shaped imports (`pathlib:Path`, `typing:Union`) now that the
   * Lead's colon-aware split exists — 11,283 in all. The remaining 29,136 are BARE imported names
   * (`Optional`, `mkstemp`) with NO namespace segment in the target; no root rule can verify them,
   * so they are deliberately left uncited (they need the importedName claim kind, Lead queue).
   *
   * EVIDENCE REQUIRED, so the citation cannot become a blanket excuse: the edge must ALREADY carry
   * the analyzer's external marker (`isExternalTarget`) — a resolved row never acquires a claim
   * here, which is what keeps `resolved` unchanged — and the root is looked up in the committed
   * vocabulary `PY_STDLIB_CITATION_ROOTS` (id `python-stdlib`).
   *
   * PROPERTY 1, STATED IN THE FIXTURE'S OWN TERMS: the namespace claim NEVER consults the symbol
   * table, so a project that declared a module named `typing` cannot refute it; the only refutation
   * is an undeclared ROOT. That is why the fixture's negative is an undeclared-root row and not a
   * "project declares the name" row — the latter is not expressible through this claim by design.
   */

  /**
   * THE `importedName` CLAIM (Lead arbiter, charter §18.19): a bare name the file IMPORTS from a
   * stdlib-rooted specifier names a BINDING that occupies this file's scope, not a project
   * declaration. The claim is `metadata.importedName = {specifier, name}`, VERIFIED by the gate from
   * the run's own import evidence (the file's import of `specifier` brings `name` into scope) and
   * rides the binding family (`bindOK`, verifiedBy importEvidence) — NEVER resolved.
   *
   * THE EVIDENCE IS THIS LANE'S OWN IMPORT TABLE: `moduleImportBindings` maps exactly the names a
   * module-level import binds to the specifier it came from (`from tempfile import mkstemp` ->
   * mkstemp -> tempfile), which the analyzer already certifies. A row is claimed only when that map
   * resolves the name, and only for specifiers whose ROOT is in the committed `python-stdlib`
   * vocabulary — the principled restriction this file sets: third-party roots can be the project's own
   * code in their checkout (kotlinx precedent) and project-rooted imports are local, so neither is
   * cited; those stay NAMED in the D7 ledger until a project-module test exists.
   */
  private certifyImportedNameClaims(ctx: PythonContext, context?: ASTEngine.AnalyzeContext): void {
    // ── THE CLAIM IS A PROJECT-SCOPE CLASS, SO IT NEEDS A PROJECT-SCOPE GATE (2026-10-20) ──────────
    //
    // WHY THE REBUILD. The claim was implemented, narrowed twice and PARKED as an INSTRUMENT GAP
    // (D7 W3, Lead ruling §18.30): on a full-population arm the claim's mechanics were right
    // (resolved / amb / unresolved all unchanged) but it moved **extOK −16,025** and **bindOK
    // +23,204** with **bindFAIL 361**. The reading was "the emission gate cannot distinguish rows
    // whose external marker would VERIFY (extOK) from rows whose marker is unverifiable (ext?)",
    // and "narrowing to rows with NO external marker would target an empty class (all 7,540
    // intended rows carry markers)".
    //
    // THE MISSING NARROWING, FOUND BY READING THE ARBITER'S OWN PROJECT-ABSOLUTE REFINER
    // (`incoming-rule.ts`, the `claim.kind === "owner"` branch): a bare imported name reaches
    // `ext?` for ONE reason — the generic external marker verifies it against the SYMBOL key space
    // ("the project declares no symbol named X") and the refiner then DEMOTES it because the
    // claim's SPECIFIER names a module the PROJECT ITSELF SHIPS ("the project might ship this
    // module, so the claim cannot be checked here"). The demotion test is
    // `projectModuleNames(facts).has(root)` — a PROJECT-scope fact, and the reason a per-file
    // analyzer could not narrow the claim: the old gate used a LANE-MAINTAINED VOCABULARY
    // (`PY_STDLIB_CITATION_ROOTS`) instead, which has nothing to do with the class the claim exists
    // for and therefore selected rows on both sides of the ext?/extOK boundary.
    //
    // THE GATE, THEN, IS THE PROJECT'S OWN MODULE-NAME SET — the same set the refiner reads, and
    // the same set the COMPLETE project index carries (`index.modules` is the lane's admitted file
    // list, which is what the gate's `facts.files` is). So the claim is emitted EXACTLY where the
    // arbiter's generic marker cannot verify the row, and NOWHERE ELSE:
    //   · on an ext? row it converts the class the claim exists for;
    //   · on an extOK row it is not emitted at all, so there is NO extOK erosion;
    //   · on a row the project declares elsewhere it is not emitted, so the name model keeps it.
    //
    // FAIL-CLOSED, TWICE OVER. No COMPLETE index => no project key space => no claim, and every
    // sampled / index-less / incremental run is byte-identical to the behaviour before this method
    // existed. That is also why the claim is an INDEXED-ARM instrument: production's project index
    // covers python (`PROJECT_INDEX_EXTENSIONS`), so the claim fires where production runs.
    const index = context?.projectIndex
    if (!index || index.complete !== true) return
    if (!index.modules || index.modules.size === 0) return
    // THE PROJECT'S OWN ANSWER for the specifier, and it is the SAME ANSWER THE ARBITER'S
    // REFINER GIVES: `projectModuleLocalityOf` reads the index's module stems and directory
    // basenames, and its `unknown` verdict is exactly "the project shows a trace of this root",
    // which is the arbiter's `projectModuleNames(facts).has(root)` demotion. So the `unknown`
    // verdict IS the ext? class — the class the claim exists for — and the `third-party` verdict
    // is the extOK class the claim must NOT touch.
    const verdict = ctx.projectModuleVerdict
    if (!verdict) return
    // NO EXISTING CLAIM MARKER MAY BE PRESENT (Lead precedence ruling): a claim must not shrink
    // existing accounting. A row that already carries isExternal*/moduleNamespace/namespace/
    // projectIndex*/cause*/owner/localBinding/... is ALREADY routed by that marker; attaching
    // `importedName` would re-route and displace its outcome (cap-50 measured extOK 672 -> 547).
    // The claim lands only where the row is currently UNCLAIMED (the name-model/ext? classes).
    // ALLOWED: the GENERIC external marker (`isExternalTarget`/`externalReason`/`externalSpecifier`)
    // — that is the owner-claim marker that puts a row in the ext? class this claim exists to
    // convert; excluding it would exclude the class itself. SKIPPED: every SPECIFIC claim kind and
    // evidence marker — a row already routed/verified by one of those must keep its outcome
    // (cap-50 measured the extOK erosion 672->547 when the claim displaced them).
    const CLAIM_MARKERS = [
      "isStdlib", "owner", "localBinding", "importedBinding", "importedName", "languageNamespace",
      "projectIndexResolution", "projectLocalModule", "isImportFile", "importOutsideProject",
      "remoteRef", "sourcePath", "cause", "packageScope",
    ]
    const mdKeys = (md: any): string[] => Object.keys(md ?? {})
    for (const r of ctx.relationships) {
      const md = r.metadata as Record<string, any> | undefined
      if (!md) continue
      if (mdKeys(md).some((k) => CLAIM_MARKERS.some((c) => k === c || k.startsWith(c)))) continue
      const target = String(r.target ?? "")
      if (target.length === 0) continue
      // BARE NAME only: `module:item` rows belong to the namespace citation, dotted routes are
      // member access, not an imported name.
      if (target.includes(":") || target.includes(".")) continue
      if (md.importedName !== undefined) continue
      // FAIL-CLOSED AGAINST DECOYS THE LANE CAN SEE: a name THIS FILE declares itself resolves
      // locally; claiming it would withdraw a real resolution (the decoy class the
      // "resolved must not fall" guard names). Cross-file declarations are not visible without the
      // project index, and that residual is MEASURED and reported rather than hidden.
      if (ctx.declaredTypes.has(target)) continue
      // THE ARBITER READS THIS CLAIM ONLY WHERE THE NAME MODEL HAS NOTHING (`decls === 0`), so a
      // name the PROJECT declares elsewhere keeps its name-model answer. The index's `symbolNames`
      // is the project's declaration set, and it is a SUBSET of the arbiter's key space, so this
      // test withholds at least as much as the arbiter would ignore — the claim never displaces a
      // name-model answer, and a row it is emitted on but the arbiter ignores reads exactly as it
      // read before.
      if (index.symbolNames?.has(target) === true) continue
      const specifier0 = this.importSpecifierAt(ctx, target, Number((r as any).line_number ?? 0))
      const specifier = specifier0 === undefined || specifier0.length === 0 ? ctx.moduleImportBindings.get(target) : specifier0
      if (specifier === undefined || specifier.length === 0) continue
      if (this.conditionalImportHides(ctx, target, Number((r as any).line_number ?? 0))) continue
      if (specifier.startsWith(".")) continue
      // THE EVIDENCE SHAPE, AND IT IS THE REFUTATION CLASS. The arbiter verifies this claim against
      // the GATE's import-evidence map, which is built from the run's IMPORT EDGES: the key is the
      // edge's `metadata.module` and the value is the set of IMPORTED ITEM names. Only an `item`
      // binding (`from a import b`) is in that map: an ALIAS (`from a import b as c`) leaves the map
      // holding `b` while the edge this claim rides names `c`, and a NAMESPACE import (`import a.b`)
      // publishes the target `a.b:*`, whose `*` item the map builder skips — so a claim on either
      // shape would be REFUTED, which is the bindFAIL class the parked arm measured.
      if (ctx.moduleImportBindingShape.get(target) !== "item") continue
      // THE GATE'S EVIDENCE KEY IS THE MODULE, and the certifier published it on the row: the
      // import edge's `metadata.module` and the claim's specifier are the same string, which is
      // what makes the map lookup land.
      const published = typeof md.externalSpecifier === "string" ? md.externalSpecifier : ""
      if (published.length === 0 || published !== specifier) continue
      // THE ARBITER'S MAP IS KEYED BY THE CERTIFIER'S OWN EVIDENCE: only rows the analyzer certified
      // as an imported NAME are guaranteed to have a matching `module:item` item in the run's import
      // map. Anything else (aliased/relative/conditional imports, `import m` attribute uses, dotted
      // module spellings the gate normalises) is WITHHELD — the 1,524 bindFAIL class. Requiring
      // the marker also INHERITS every guard the import-evidence certifier already applied: the
      // name is not declared in this file, is not a local at the edge's own line, and the module is
      // not project-local.
      if (md.externalReason !== "imported-name") continue
      // ── THE CLASS THE CLAIM EXISTS FOR ──────────────────────────────────────────────────────────
      // The specifier must be the `unknown` verdict — "the project shows a trace of this root" —
      // which is the arbiter's own project-absolute demotion, so the claim lands exactly on the
      // rows the generic external marker CANNOT verify (ext?). A `third-party` specifier is
      // VERIFIED by the generic marker (extOK), and claiming it there is the erosion this rebuild
      // exists to remove. A `project-local` specifier never reaches here: the import-evidence
      // certifier suppresses the external marker for it, so the row carries no marker to claim.
      if (verdict(specifier) !== "unknown") continue
      md.importedName = { specifier, name: target }
    }
  }


  /**
   * THE `ownerMemberAbsent` CLAIM (Lead instrument, charter §18.32; INDEXED ARM ONLY, FAIL-CLOSED).
   *
   * A calls/uses row that carries `metadata.owner` is a row whose receiver type the lane PROVED, and
   * the production owner channel DECLINED it because no member of the target name is declared under
   * that owner. "This owner type (inheritance-closed) declares no member with this name" is a fact
   * the project index can VERIFY, so the row is a CLAIM, not a resolution: the arbiter counts it in
   * the ext/claimed family, and reads it only where the name model has nothing (decls === 0), so it
   * cannot displace a binding.
   *
   * EVIDENCE, and why it is right by construction: the index carries `typeKinds`, `typeMembers` and
   * `typeBases` (PYTHON_DECLARATION_SPEC HAS a baseResolver — so the closure is INHERITANCE-CLOSED,
   * not direct-members-only), and it is built from the same project the run's symbols come from.
   * The gate's own evidence is the same closure (gate: `ownerMembers`, built from run symbols +
   * `superTypes`, leaf names). Divergences that could REFUTE are withheld rather than risked:
   *   - owner not a class in the index, or declared more than once (`symbolCounts != 1`) => skip;
   *   - an ancestor name the index cannot RESOLVE while the project declares symbols of that name
   *     (`symbolCounts > 0`) => skip (the two closures could differ on its members);
   *   - the member is declared somewhere in this file's own published symbols => skip;
   *   - the row already carries a specific claim marker => skip (never displace a claim kind);
   *   - any ancestor could not be resolved but contributed nothing — the gate's closure does the
   *     same (unknown names contribute no members), so this is the shared reading, not a shortcut.
   * FAIL-CLOSED CONTROL: without `BB_PY_OWNER_MEMBER_ABSENT=1` or without a COMPLETE index this
   * method returns immediately, so the no-index arm and every fixture are byte-identical.
   */
  private certifyOwnerMemberAbsentClaims(rootNode: Node, ctx: PythonContext, context?: ASTEngine.AnalyzeContext): void {
    if (process.env.BB_PY_OWNER_MEMBER_ABSENT !== "1") return
    const index = context?.projectIndex
    if (!index || index.complete !== true) return
    const kinds = index.typeKinds
    const counts = index.symbolCounts
    if (!kinds) return
    const CLAIM_MARKERS = [
      "isExternalTarget", "isStdlib", "externalReason", "externalSpecifier",
      "localBinding", "importedBinding", "importedName", "languageNamespace",
      "projectIndexResolution", "projectLocalModule", "isImportFile", "importOutsideProject",
      "remoteRef", "sourcePath", "cause", "ownerMemberAbsent",
    ]
    // LOCAL, SYMBOL-COMPLETE CLASS MODEL. The gate's owner-member evidence comes from the run's
    // SYMBOLS, and python's symbols include MORE than the index's callable members: a class-level
    // assignment AND a `self.x = ...` instance attribute are published as `property` symbols with
    // ownerName (measured: `kind`/`state` in a three-line class). The project index's typeMembers
    // holds callable members only, so an absence proof from the index alone is WRONG by construction
    // in exactly the direction that refutes a claim (gate holds a member the index does not). The
    // claim is therefore restricted to owners whose whole inheritance closure is declared IN THIS
    // FILE, where the same-AST member set (methods + class assignments + self-attribute assignments)
    // can be built and compared like for like. A base the project declares but this file does not
    // makes the closure unknowable => WITHHOLD; a base no project symbol declares contributes no
    // members to the gate either (it is not in membersByName), so it is safe to traverse through.
    type ClassInfo = { members: Set<string>; bases: Array<{ leaf: string; qualified: boolean }> }
    const classes = new Map<string, ClassInfo>()
    const baseLeaf = (n: Node | null): string | null => {
      if (!n) return null
      if (n.type === "identifier") return n.text
      if (n.type === "attribute") {
        const leaf = n.childForFieldName("attribute") ?? n.namedChild(n.namedChildCount - 1)
        return leaf?.type === "identifier" ? leaf.text : null
      }
      if (n.type === "subscript" || n.type === "generic_type") {
        const v = n.namedChild(0)
        return baseLeaf(v)
      }
      return null
    }
    // IS THE BASE WRITTEN WITH A QUALIFIER? `unittest.TestCase` parses as an `attribute` node and
    // `a.b[int]` as a `subscript` whose inner node is one (MEASURED on the grammar, not assumed) —
    // and a QUALIFIED NAME IS A NAME IN ANOTHER MODULE. That is the whole point of keeping the
    // identity: a class named `TestCase` in THIS file is not `unittest.TestCase`, and a closure
    // that cannot tell them apart mixes two classes' members and can neither prove nor refute an
    // absence.
    const baseIsQualified = (n: Node | null): boolean => {
      if (!n) return false
      if (n.type === "attribute" || n.type === "dotted_name") return true
      if (n.type === "subscript" || n.type === "generic_type") return baseIsQualified(n.namedChild(0))
      return false
    }
    const collectAssigned = (target: Node | null, out: Set<string>): void => {
      if (!target) return
      if (target.type === "identifier") { out.add(target.text); return }
      const attrs: Node[] = []
      if (target.type === "attribute") attrs.push(target)
      else if (target.type === "pattern_list" || target.type === "tuple_pattern") {
        for (let i = 0; i < target.namedChildCount; i++) { const c = target.namedChild(i); if (c) collectAssigned(c, out) }
        return
      }
      for (const a of attrs) {
        const base = a.namedChild(0)
        if (base?.type === "identifier" && (base.text === "self" || base.text === "cls")) continue
        const leaf = a.childForFieldName("attribute") ?? a.namedChild(a.namedChildCount - 1)
        if (leaf?.type === "identifier") out.add(leaf.text)
      }
    }
    const scanClass = (cls: Node): void => {
      const nm = this.findChildByType(cls, "identifier")
      if (!nm?.text) return
      const info: ClassInfo = classes.get(nm.text) ?? { members: new Set<string>(), bases: [] }
      const sup = cls.childForFieldName("superclasses")
      if (sup) for (let i = 0; i < sup.namedChildCount; i++) {
        const c = sup.namedChild(i)
        if (!c || c.type === "keyword_argument") continue
        const b = baseLeaf(c)
        if (b) info.bases.push({ leaf: b, qualified: baseIsQualified(c) })
      }
      const body = cls.childForFieldName("body")
      if (body) {
        for (let i = 0; i < body.namedChildCount; i++) {
          const st = body.namedChild(i)
          if (!st) continue
          const def = st.type === "decorated_definition" ? (st.childForFieldName("definition") ?? st.namedChild(st.namedChildCount - 1)) : st
          if (def?.type === "function_definition") {
            const fn = this.findChildByType(def, "identifier")
            if (fn?.text) info.members.add(fn.text)
            // property-equivalent symbols: `self.x = ...` / `self.x.y = ...` inside ANY method body
            const walk = (n: Node): void => {
              if (n.type === "assignment" || n.type === "augmented_assignment") collectAssigned(n.childForFieldName("left"), info.members)
              for (let j = 0; j < n.namedChildCount; j++) { const c = n.namedChild(j); if (c) walk(c) }
            }
            walk(def)
          } else if (def?.type === "expression_statement") {
            const a = def.namedChild(0)
            if (a?.type === "assignment") {
              const left = a.childForFieldName("left")
              if (left?.type === "identifier") info.members.add(left.text)
              else collectAssigned(left, info.members)
            }
          }
        }
      }
      classes.set(nm.text, info)
    }
    const stack: Node[] = [rootNode]
    while (stack.length > 0) {
      const n = stack.pop()!
      if (n.type === "function_definition" || n.type === "lambda") continue
      if (n.type === "class_definition") scanClass(n)
      for (let i = 0; i < n.namedChildCount; i++) { const c = n.namedChild(i); if (c) stack.push(c) }
    }
    if (classes.size === 0) return
    const closureOf = (owner: string): Set<string> | null => {
      const out = new Set<string>()
      const seen = new Set<string>([owner])
      const st = [owner]
      while (st.length > 0) {
        const cur = st.pop() as string
        const info = classes.get(cur)
        if (!info) return null
        for (const m of info.members) out.add(m)
        for (const b of info.bases) {
          if (seen.has(b.leaf)) continue
          seen.add(b.leaf)
          // A QUALIFIED BASE (`unittest.TestCase`) NAMES A CLASS IN ANOTHER MODULE, so a local
          // class with the same LEAF name is a DIFFERENT class and its members are not the base's.
          // Two consequences, and the second is the expensive one:
          //   · the local class must NOT be walked as the base (it would put ANOTHER class's members
          //     into the owner's closure — the mirror of the gate's own leaf-keyed map, which
          //     measures as a REFUTATION on rows whose claim is true);
          //   · the base contributes members the file cannot see, so the closure is only comparable
          //     with the verifier's when the project declares NOTHING under that leaf name. The
          //     gate's map is keyed by the leaf, so a class with that leaf ANYWHERE in the project
          //     makes the map's key a MIXTURE of unrelated classes, and the two closures then answer
          //     different questions about the same owner. ⇒ WITHHOLD: the claim is fail-closed.
          if (b.qualified) {
            if ((counts?.get(b.leaf) ?? 0) > 0 || kinds.has(b.leaf)) return null
            continue
          }
          if (classes.has(b.leaf)) st.push(b.leaf)
          else if ((counts?.get(b.leaf) ?? 0) > 0 || kinds.has(b.leaf)) return null
          // else: no project symbol declares this base — the gate's map has no members for it either
        }
      }
      return out
    }
    const ownNames = new Set<string>()
    for (const sym of ctx.symbols ?? []) if (sym?.name) ownNames.add(String(sym.name))
    for (const r of ctx.relationships) {
      const md = r.metadata as Record<string, any> | undefined
      if (!md || typeof md.owner !== "string" || md.owner.length === 0) continue
      const keys = Object.keys(md)
      if (keys.some((k) => CLAIM_MARKERS.some((c) => k === c || k.startsWith(c)))) continue
      const target = String(r.target ?? "")
      if (target.length === 0 || target.includes(":") || target.includes(".")) continue
      if (ownNames.has(target)) continue
      if (!classes.has(md.owner)) continue
      if ((counts?.get(md.owner) ?? 0) !== 1) continue
      const closed = closureOf(md.owner)
      if (closed === null || closed.has(target)) continue
      md.ownerMemberAbsent = { owner: md.owner, member: target }
    }
  }

  private certifyNamespaceCitations(ctx: PythonContext): void {
    for (const r of ctx.relationships) {
      const md = r.metadata as Record<string, any> | undefined
      if (!md || (md.isExternalTarget !== true && md.isStdlib !== true && md.externalReason === undefined)) continue
      if (Array.isArray(md.languageNamespace) && md.languageNamespace.length > 0) continue
      const target = String(r.target ?? "")
      // The arbiter's split: `:` first (python's `module:item`), then `.`/`::` prefix walk.
      // ★ NO REGEX (owner's DONE criterion, 2026-10-23). `split(/[:.]|::/)` is a split on EITHER
      // of two single characters: the `[:.]` alternative matches one character, so the `::`
      // alternative could never fire and is dead. The scan below reproduces the live behaviour
      // exactly, including the empty segments a repeated separator produces.
      const segs = (() => {
        const out: string[] = []
        let cur = ""
        for (const ch of target) {
          if (ch === ":" || ch === ".") { out.push(cur); cur = "" } else cur += ch
        }
        out.push(cur)
        return out
      })()
      let root: string | null = null
      for (let n = segs.length; n >= 1; n--) {
        const cand = segs.slice(0, n).join(".")
        if (PY_STDLIB_CITATION_ROOTS.has(cand)) { root = cand; break }
      }
      if (root !== null) md.languageNamespace = [root]
    }
  }

  /**
   * DOES A CONDITIONAL IMPORT OF `name` REFUSE A CLAIM AT `line`?
   *
   * `true` — the name is bound only inside a runtime-selected branch and the edge is NOT inside the
   * block that binds it, so the specifier is not proven for that use (the old, correct refusal).
   * `false` — the import is unconditional, OR the edge sits inside the very block that binds the
   * name. `if HAS_LIBYAML: from yaml.cyaml import CParser` followed by `class _Parser(CParser)` in
   * the SAME branch is as proven as an unconditional import, and refusing it measured 4 `extends`
   * rows unresolved in ansible's yaml loader plus the `action_type`/`TraversableResources` family.
   *
   * ABSENT RANGES ANSWER `true`: a context that did not record blocks gets today's refusal, never a
   * wider claim. Ranges are 1-based and inclusive, the same convention as the edge's `line_number`.
   */
  /**
   * THE SPECIFIER IN FORCE AT `line` — the branch's own binding where the use sits inside one.
   *
   * Falls back to the flat map (unconditional bindings, and conditional names used outside any
   * branch). Returns `undefined` where this file binds the name not at all.
   */
  private importSpecifierAt(ctx: PythonContext, name: string, line: number | undefined): string | undefined {
    const sites = ctx.conditionalImportBindingSites?.get(name)
    if (sites && sites.length > 0 && line !== undefined && Number.isFinite(line) && line > 0) {
      for (const s of sites) if (line >= s.start && line <= s.end) return s.module
    }
    return ctx.moduleImportBindings.get(name)
  }

  private conditionalImportHides(ctx: PythonContext, name: string, line: number | undefined): boolean {
    if (!ctx.conditionalImportBindings.has(name)) return false
    const blocks = ctx.conditionalImportBindingBlocks?.get(name)
    if (!blocks || blocks.length === 0) return true
    if (line === undefined || !Number.isFinite(line) || line <= 0) return true
    for (const b of blocks) if (line >= b.start && line <= b.end) return false
    return true
  }

  private certifyImportEvidenceClaims(ctx: PythonContext): void {
    const bindings = ctx.moduleImportBindings
    if (!bindings || bindings.size === 0) return
    const declaredHere = new Set<string>()
    for (const s of ctx.symbols) {
      const nm = String(s.name ?? "")
      if (nm.length > 0) declaredHere.add(nm)
    }
    // IS THE NAME A LOCAL AT THIS EDGE'S OWN LINE? python's LEGB rule is POSITIONAL, so the
    // question is asked of the scopes that CONTAIN the line (ranges nest, so an enclosing
    // function's binding is visible from a nested def). A file-wide set was measured wrong by
    // this lane's own fixture: one `def f(os)` stripped every OTHER function's `os.*` claim.
    //
    // PY-R-025 (perf): the per-edge question is answered against a NAME-INDEXED range table
    // built ONCE — name -> the [start,end] line ranges of the scopes that bind it — instead of
    // scanning all `ctx.functionScopes` for every claim edge. The old loop was O(edges x scopes)
    // and measured 125 -> 294 ms as the function count went 1k -> 4k on a fixed 1,000-edge file
    // (`ef1000/ef2000/ef4000`); the index makes the per-edge cost the number of ranges that bind
    // THAT name (usually 0 or 1) plus a lookup of a name the claim already carries (`ctx.
    // moduleImportBindings` / `shadowedAt` callers have it). Semantics are unchanged: same
    // containment test, same name, same ranges — a pure data-structure swap.
    const shadowRangesByName = new Map<string, Array<{ start: number; end: number }>>()
    for (const scope of ctx.functionScopes) {
      for (const n of scope.bound) {
        const list = shadowRangesByName.get(n)
        if (list) list.push({ start: scope.startLine, end: scope.endLine })
        else shadowRangesByName.set(n, [{ start: scope.startLine, end: scope.endLine }])
      }
    }
    const shadowedAt = (line: number, name: string): boolean => {
      const ranges = shadowRangesByName.get(name)
      if (!ranges || ranges.length === 0) return false
      if (line > 0) {
        for (const r of ranges) if (line >= r.start && line <= r.end) return true
        return false
      }
      return true
    }
    for (const r of ctx.relationships) {
      const label = String(r.type ?? "")
      if (!PY_IMPORT_CLAIM_TYPES.has(label)) continue
      const md = r.metadata as Record<string, any> | undefined
      if (!md || typeof md !== "object") continue
      // ONE CLAIM PER EDGE, and the builtin namespace claim (certified first) keeps its edges.
      if (md.isExternalTarget === true || md.languageNamespace !== undefined) continue
      const tgt = String(r.target ?? "")
      if (tgt.length === 0) continue
      if (declaredHere.has(tgt)) continue
      const line = Number((r as any).line_number ?? 0)
      if (PY_IMPORT_REFUSING_REASONS.has(String(md.reasonCode ?? ""))) continue
      const route = String(md.qualified ?? "")
      const root = dottedChainRoot(route)
      // ── THE DOTTED DECORATOR: A MODULE CLAIM, NOT AN OWNER CLAIM (PY-D40, 2026-11-27) ──────
      //
      // `decorates` is the ONE label whose target is the WRITTEN CHAIN (`t.overload`,
      // `cython.cfunc`), not a leaf with the chain in `metadata.qualified`. The route-bound claim
      // below is verified by the arbiter as an OWNER claim: the target's owner (everything before
      // the last dot = the MODULE ROOT) must not be published. For a leaf target that owner is a
      // real declaration; for a CHAIN target the owner is a MODULE ROOT, and a project that
      // publishes ANY symbol with that spelling (`t`, `patch`, `timeout` are ordinary variable
      // names) REFUTES the claim.
      //
      // MEASURED on the whole-population indexed arm (11,559 files, 51 repos): `decorates` extFAIL
      // **4,370** — the only refuted claims in the entire lane — samples `t.runtime_checkable`,
      // `t.overload`, `patch.object`, `timeout.timeout`, cython's compiler directives. Every one is
      // a TRUE external dependency whose module root happens to be spelled like some project
      // symbol: the MARKER was wrong for the shape, not the dependency wrong for the project. So
      // the OWNER claim is refused here, permanently.
      //
      // THE CLAIM THAT FITS THE SHAPE IS A MODULE CLAIM. `@t.overload` is a member of the module
      // `typing` — the module is what the sentence is about, and the module is a DIRECTORY/FILE
      // space, not a declaration space (`moduleNamespace`, the kind the imports pass already uses).
      // Its verification is VERIFY-NEVER-REFUTE: a module the project turns out to ship reads
      // `ext?` instead of a refutation, so `extFAIL` cannot rise by construction. And the evidence
      // this needs is evidence a per-file analyzer CANNOT fake: the root's own import binding plus
      // an index that proves the module is not this project's code. Both are required below.
      //
      // FAIL-CLOSED: `projectModuleVerdict` is set only on `projectIndex.complete === true`, and
      // only a `third-party` verdict claims. Absent (`unknown`, `project-local`) keeps the row
      // exactly where it was — unresolved and honestly so.
      if (label === "decorates" && route.indexOf(".") > 0) {
        if (root.length === 0) continue
        const specifier = this.importSpecifierAt(ctx, root, line)
        if (!specifier) continue
        if (this.conditionalImportHides(ctx, root, line)) continue
        if (shadowedAt(line, root)) continue
        if (ctx.projectModuleVerdict?.(specifier) !== "third-party") continue
        md.isExternalTarget = true
        md.externalReason = "module-namespace"
        md.externalSpecifier = specifier
        continue
      }
      if (root.length > 0 && route.indexOf(".") > 0) {
        const specifier = this.importSpecifierAt(ctx, root, line)
        if (!specifier) continue
        if (this.conditionalImportHides(ctx, root, line)) continue
        if (shadowedAt(line, root)) continue
        // THE PROJECT-INDEX SUPPRESSION. A claim of externality on this project's OWN code is
        // the one outcome the lane treats as a false statement, and only a complete index can
        // prove it: the module this route's root was imported from is a file the project ships,
        // so the member is project code even though a per-file analyzer cannot see its
        // declaration. Only `project-local` suppresses — `unknown`/absent keeps the old
        // behaviour, because the index has not proved anything about those modules.
        if (ctx.projectModuleVerdict?.(specifier) === "project-local") continue
        md.isExternalTarget = true
        md.externalReason = "imported-module-member"
        md.externalSpecifier = specifier
        continue
      }
      const specifier = this.importSpecifierAt(ctx, tgt, line)
      if (!specifier) continue
      if (this.conditionalImportHides(ctx, tgt, line)) continue
      if (shadowedAt(line, tgt)) continue
      // The same suppression on the TARGET-BOUND shape (`from a.b import C` -> a read of `C`).
      if (ctx.projectModuleVerdict?.(specifier) === "project-local") continue
      md.isExternalTarget = true
      md.externalReason = "imported-name"
      md.externalSpecifier = specifier
    }
  }

  private nodeToRange(node: Node): ASTEngine.UniversalSymbol["range"] {
    // M59.A7 (#825): a decorated definition ranges at its OWN `def`/`class`
    // line — the line its NAME is written on — never the decorator's. The old
    // form preferred the `decorated_definition` parent, whose start is the `@`
    // line, so `@paramatize("x", [1])` on 23 made `decorated` claim 23 while
    // its name is written on 24 (the requests 30-row class the line fixture
    // pins). Only the start moves: a decorated_definition ENDS where its
    // declaration ends, so endLine/endIndex are unchanged.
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
}
