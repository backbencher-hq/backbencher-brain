// ───────────────────────────────────────────────────────────────────────────────
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS — `RealTypeScriptAnalyzer`, the TypeScript/TSX AST analyzer. It is
// registered in `engine.ts` for BOTH language ids: `typescript` (.ts/.mts/.cts) and `tsx`
// (.tsx); the code is shared and only the wasm grammar differs.
// RELATIONSHIP TYPES IT EMITS — ALL FOURTEEN of the canonical vocabulary: the ten stored values
// (calls, uses, contains, imports, exports, references, extends, implements, overrides,
// instantiates) plus four the canonical ten could not spell honestly — `decorates` (a decorator is
// applied TO a declaration; `references` claimed the body mentioned it), `renders` (a JSX element
// renders a component; `uses` claimed a mention), `mixes_in` (a class heritage whose
// extends-expression is a CALL is an application, not inheritance) and `part_of` (a triple-slash
// reference directive).
//
// THIS HEADER SAID "12 OF 14" AND WAS WRONG ABOUT BOTH OF THE LAST TWO (corrected 2026-12-30). It
// claimed `mixes_in` had ZERO SITES and `part_of` was "GRAMMAR REMEDY PENDING" because the served
// build lexed the directive as a COMMENT. Both claims were stale: `extractMixinApplications` and
// `extractReferenceDirectives` are live passes, and the PATCHED build is the SERVED build — the
// bytes in `wasm/tree-sitter-typescript.wasm` digest to `b75fa34c…`, exactly the value pinned in
// `engine.ts`'s `PATCHED_GRAMMAR_SHA256`, and the grammar yields a `reference_directive` NODE.
// MEASURED on three directives: 3 `part_of` rows, `partRole` path/types/lib, no parse error node.
// MEASURED on `class X extends Mixin(Base)`: `extends X -> Mixin` AND `mixes_in X -> Mixin`.
// ⇒ so that no reader prices a live pass as pending, the KINDS statement is now the code's own and
//   the two sparse kinds are described by EXERCISE, not by absence.
//
// `mixes_in` and `part_of` are CORPUS-SPARSE, not unimplemented, and the two documents in this repo
// disagree about how sparse: docs/analyzers/typescript.md's kind census reports `mixes_in` 2 and
// `part_of` 49 over its admitted population (41 repos), while this header's own former measurement
// reported 0 and 0 over a different population (42 repos, digest 949d0fd6…). Those are two runs, not
// two facts, and neither is re-measured here — the CONSTRUCT is exercised either way, by the
// `mixin-application` fixture and by the triple-slash directive probe, which is the property this
// file is responsible for. A future round that re-runs the census should collapse them to one
// population rather than trusting either number.
// The applicable-set evidence for every construct and every type is
// validation/m14/verification/TYPESCRIPT-APPLICABLE-SET.md.
// WHERE ITS EVIDENCE LIVES — docs/analyzers/typescript.md (+ -ontology.md);
// fixtures validation/m14/fixtures/typescript/** (run `bun run script/m14/run-fixtures.ts
// --lang typescript`); gate `bun run script/m14/incoming-gate.ts typescript ts 400`; spec
// script/m14/spec/typescript-completeness.json; state validation/m14/verification/
// TYPESCRIPT-STATE.md; the named-cause census in fixtures/typescript/tools/*.mts.
// EDIT TOGETHER WHEN THIS FILE CHANGES — src/ast/engine.ts (wiring + grammar),
// src/ast/language-detection.ts (extensions), the two docs above, every fixture AND its
// .expectation.json pair, the completeness spec, and the census tools (their buckets
// reproduce the gate's rule and must be re-run, not re-spelled).
// GRAMMAR IT DEPENDS ON — tree-sitter-typescript 0.23.2: tree-sitter-typescript.wasm (ts)
// and tree-sitter-tsx.wasm (tsx, because the plain grammar carries no JSX). This file
// carries NO regex literal by contract (script/m14/no-regex-gate.sh).
// ───────────────────────────────────────────────────────────────────────────────

import type { Node } from "web-tree-sitter"
import { detectFrameworks, type FrameworkInfo } from "./framework-detectors"
import { ASTEngine } from "./engine"
import { BINDING_SEP } from "./types"
import * as path from "path"
import * as fs from "fs"
import { treeContainsNodeType } from "./node-walk"
import { loadWorkspacePackages } from "./workspace-packages"

/**
 * THE FILE-LEVEL SENTINEL — the SOURCE of a relationship whose actor is the MODULE, not a symbol.
 *
 * `(` and `)` cannot appear in a TypeScript identifier, so no declaration can be named `(file)`
 * and the store's name lookup cannot attach one of these rows to a symbol by accident. The
 * terminal tag pass at the end of `analyze()` sets `metadata.fileLevel: true` + `metadata.scopeName`
 * on every row carrying this source, which is what `parallel-indexer.ts` reads (M60/#910) to record
 * the project-relative path as `source_external`.
 *
 * WHY THIS REPLACED `moduleLeafName()` AS A SOURCE (2026-11-17, JS-twin parity): a module leaf is
 * the file's basename — a FILE PATH FRAGMENT wearing an endpoint's clothes whenever the stem is not
 * an identifier (`crowdin-credentials`, `api-table`, `component-changelog`). Measured with
 * `ts-r7-endpoint-probe.ts` on element-plus@1b45ace0: 400 NOT-AN-IDENTIFIER endpoints in 400 files
 * (261 of them SOURCES: imports 168, exports 49, calls 44) — an edge asserting a caller that cannot
 * exist. The javascript twin migrated `exports` to this sentinel first; this lane migrates every
 * module-level source class (imports, exports, and the calls fallback) because the store mechanism
 * is family-level and already used by nine analyzers.
 */
const FILE_LEVEL_SOURCE = "(file)"

// ============================================================================
// BUILTIN FILTER - C#-family contract
// Console output (console.log) and Object universal leaf methods are filtered;
// framework/static calls (Map.set, Promise.resolve, String.trim, array.map,
// RegExp.test) are KEPT like Java's JDK calls (save -> put) and C#'s
// Math.Sqrt -> Sqrt. `super` is a language keyword, not a callable.
// ============================================================================

const TS_CONSOLE_BUILTINS = new Set([
  "console.log",
  "console.warn",
  "console.error",
  "console.info",
  "console.debug",
  "console.trace",
  "console.table",
  "console.group",
  "console.groupEnd",
  "console.groupCollapsed",
  "console.time",
  "console.timeEnd",
  "console.assert",
  "console.count",
  "console.countReset",
  "console.dir",
  "console.dirxml",
  "console.clear",
  "console.profile",
  "console.profileEnd",
])
const TS_OBJECT_LEAF_METHODS = new Set([
  "toString",
  "valueOf",
  "hasOwnProperty",
  "isPrototypeOf",
  "propertyIsEnumerable",
  "toLocaleString",
  "__defineGetter__",
  "__defineSetter__",
])

// ============================================================================
// THE PROOF TABLES FOR "THIS NAME IS OUTSIDE THE CORPUS"
//
// These are the EVIDENCE for a claim, not a heuristic about what a name looks
// like, which is why they are PINNED here and printed in full:
//
//   TS_RUNTIME_GLOBALS     identifiers the LANGUAGE RUNTIME provides: the global
//                          namespace objects (`Object`, `JSON`, `Math`, `Reflect`,
//                          `console`), the standard classes, the host objects
//                          (`window`, `document`, `process`), and the global
//                          functions (`setTimeout`, `fetch`, `structuredClone`).
//                          `JS_GLOBAL_CONSTRUCTORS` at the bottom of this file
//                          already pins the CONSTRUCTOR half of this list for
//                          `instantiates`; this is its READ/ CALL half, and the
//                          overlap is deliberate — one class of thing, two uses.
//   TS_TEST_RUNNER_GLOBALS describe/it/test/expect/beforeEach/... — declared by the
//                          TEST FRAMEWORK in node_modules, not by the project.
//   TS_TEST_FRAMEWORK_MODULES
//                          the PACKAGE SPECIFIERS that prove the same origin when the file
//                          DOES bind the name: `import { expect } from "@jest/globals"` says
//                          where the declaration lives, and it is not this project.
//   TS_LIB_TYPE_NAMES      the TypeScript LIB types (`lib.es5.d.ts` and the utility
//                          types every compiler since 2.1 ships): `Partial`,
//                          `Record`, `Awaited`, `HTMLElement`, ...
//
// A NAME IN ONE OF THESE TABLES IS NOT PROOF BY ITSELF — a file may declare `Map`, `test`
// or `Date` and mean its own. So a claim requires the FILE to bind neither the name nor its
// receiver (see `markExternalTargets`), EXCEPT that a binding whose own import specifier is
// a pinned test-framework package is itself the evidence. The file's own symbol and import
// lists are the check either way.
// ============================================================================
const TS_RUNTIME_GLOBALS = new Set([
  // namespace objects
  "Object",
  "JSON",
  "Math",
  "Reflect",
  "console",
  "globalThis",
  "Intl",
  "Atomics",
  // standard classes / values
  "Array",
  "ArrayBuffer",
  "BigInt",
  "BigInt64Array",
  "BigUint64Array",
  "Boolean",
  "DataView",
  "Date",
  "Error",
  "EvalError",
  "Float32Array",
  "Float64Array",
  "Function",
  "Infinity",
  "Int8Array",
  "Int16Array",
  "Int32Array",
  "Map",
  "NaN",
  "Number",
  "Promise",
  "Proxy",
  "RangeError",
  "ReferenceError",
  "RegExp",
  "Set",
  "SharedArrayBuffer",
  "String",
  "Symbol",
  "SyntaxError",
  "TypeError",
  "URIError",
  "Uint8Array",
  "Uint8ClampedArray",
  "Uint16Array",
  "Uint32Array",
  "WeakMap",
  "WeakRef",
  "WeakSet",
  // host objects
  "window",
  "document",
  "navigator",
  "location",
  "history",
  "localStorage",
  "sessionStorage",
  "performance",
  "crypto",
  "process",
  "Buffer",
  "global",
  "module",
  "exports",
  "require",
  "URL",
  "URLSearchParams",
  "TextEncoder",
  "TextDecoder",
  "AbortController",
  "AbortSignal",
  "Blob",
  "File",
  "FileReader",
  "FormData",
  "Headers",
  "Request",
  "Response",
  "WebSocket",
  "Worker",
  "SharedWorker",
  "XMLHttpRequest",
  "Image",
  "Event",
  "CustomEvent",
  "MessageEvent",
  "MouseEvent",
  "KeyboardEvent",
  "ResizeObserver",
  "MutationObserver",
  "IntersectionObserver",
  // global functions
  "setTimeout",
  "clearTimeout",
  "setInterval",
  "clearInterval",
  "setImmediate",
  "queueMicrotask",
  "requestAnimationFrame",
  "cancelAnimationFrame",
  "fetch",
  "structuredClone",
  "atob",
  "btoa",
  "parseInt",
  "parseFloat",
  "isNaN",
  "isFinite",
  "encodeURIComponent",
  "decodeURIComponent",
  "encodeURI",
  "decodeURI",
  "eval",
])

/** The TEST-RUNNER globals — mocha/jest/vitest/jasmine's ambient API. Declared by the
 *  framework; a project that declares one of these names is caught by the same-file
 *  check below, and the arbiter still resolves the edge if the project publishes it. */
const TS_TEST_RUNNER_GLOBALS = new Set([
  "describe",
  "it",
  "test",
  "expect",
  "beforeEach",
  "afterEach",
  "beforeAll",
  "afterAll",
  "suite",
  "xit",
  "xdescribe",
  "fit",
  "fdescribe",
  "specify",
  "context",
  "jest",
  "vi",
  "vitest",
  "sinon",
  "cy",
  "assert",
  "spyOn",
  "mock",
  "fn",
])

/**
 * THE TEST-FRAMEWORK PACKAGES — the second, STRONGER evidence for the same claim.
 *
 * `TS_TEST_RUNNER_GLOBALS` above proves "this name is the framework's" only while the file
 * binds NEITHER the name nor its receiver. The common modern spelling defeats that proof:
 * `import { describe, it, expect } from "@jest/globals"` — the name IS bound, by an import
 * whose SPECIFIER names a package that lives in `node_modules`, not in the project. So the
 * file itself says where the declaration is, and it says it more specifically than any
 * table could. Measured on the 400-file stride: 662 calls edges (the largest remaining
 * doable class after the ambient-global pass) are a bare callee bound by an import from
 * one of these packages, and the previous `bound.has(target)` guard refused every one.
 *
 * PINNED, and matched by WHOLE SEGMENT (never substring): `@jest/globals` and its subpaths
 * match; `jest-utils` does not. A project that declares or re-exports one of these names
 * still blocks the claim through `declaredHere`, and the arbiter still refutes the claim
 * if the project publishes the name — so the list can only add claims the project can
 * check, never shelter a resolvable edge.
 */
const TS_TEST_FRAMEWORK_MODULES = new Set([
  "@jest/globals",
  "@jest/expect",
  "@jest/test-globals",
  "@jest/fake-timers",
  "jest",
  "vitest",
  "@vitest/expect",
  "@vitest/spy",
  "@vitest/runner",
  "mocha",
  "chai",
  "ava",
  "tap",
  "uvu",
  "jasmine",
  "sinon",
  "expect",
  "node:test",
  "bun:test",
  "cypress",
  "@playwright/test",
  "playwright",
  "@testing-library/jest-dom",
  "supertest",
])

/** Is `module` a pinned test-framework package? Whole segments only — see the table. */
function isTestFrameworkModule(module: string): boolean {
  if (module.length === 0) return false
  for (const pkg of TS_TEST_FRAMEWORK_MODULES) {
    if (module === pkg) return true
    if (module.startsWith(pkg + "/")) return true
  }
  return false
}

/** TypeScript LIB types the compiler ships, not the project. */
const TS_LIB_TYPE_NAMES = new Set([
  "Partial",
  "Required",
  "Readonly",
  "Pick",
  "Record",
  "Omit",
  "Exclude",
  "Extract",
  "NonNullable",
  "ReturnType",
  "Parameters",
  "ConstructorParameters",
  "InstanceType",
  "ThisParameterType",
  "OmitThisParameter",
  "ThisType",
  "Uppercase",
  "Lowercase",
  "Capitalize",
  "Uncapitalize",
  "Awaited",
  "PropertyKey",
  "PropertyDescriptor",
  "CallableFunction",
  "NewableFunction",
  "IArguments",
  "TemplateStringsArray",
  "ArrayLike",
  "ConcatArray",
  "ReadonlyArray",
  "ReadonlyMap",
  "ReadonlySet",
  "PromiseLike",
  "Iterable",
  "Iterator",
  "IterableIterator",
  "AsyncIterable",
  "AsyncIterator",
  "AsyncIterableIterator",
  "Generator",
  "AsyncGenerator",
  "GeneratorFunction",
  "AsyncGeneratorFunction",
  "HTMLElement",
  "Element",
  "Node",
  "NodeList",
  "Document",
  "Window",
  "EventTarget",
  "Storage",
])

/**
 * IS THIS TEXT A PLAIN IDENTIFIER? Regex-free by contract — this file carries no
 * regex literal (`script/m14/no-regex-gate.sh`), so the character classes are
 * written out. `$` and `_` are legal starts in TypeScript; digits are not.
 */
/**
 * PURE-STRING HELPERS FOR THE THREE SHAPES THAT KEPT RE-INTRODUCING A REGEX.
 *
 * This file carries NO regex literal by contract (`script/m14/no-regex-gate.sh`), and a later round
 * broke that contract three ways while adding the project-index pass: `module.replace(/^node:/, "")`,
 * `.split(/[./\\]/)[0]`, and `child.type.replace(/_declaration$/, "")`. The claim "no regexes" had
 * been verified against the file BEFORE those edits — the lesson is that the claim has to be
 * re-verified whenever this file changes, and a helper makes the correct form the easy one.
 */
function stripNodePrefix(specifier: string): string {
  return specifier.startsWith("node:")
    ? specifier.slice("node:".length)
    : specifier
}
function firstPathSegment(text: string): string {
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === "." || c === "/" || c === "\\") return text.slice(0, i)
  }
  return text
}
function declarationKindName(nodeType: string): string {
  const suffix = "_declaration"
  return nodeType.endsWith(suffix)
    ? nodeType.slice(0, nodeType.length - suffix.length)
    : nodeType
}

/**
 * A heritage clause's named children include nodes that NAME nothing: `comment` and `ERROR` are
 * named children of `extends_clause` / `extends_type_clause` / `implements_clause` in this grammar,
 * and their TEXT was published as an extends/implements target. Measured on the whole population
 * (13,950 admitted .ts files): `interface Hooks<D …> extends` with a comment between the clause and
 * its base produced `extends Hooks -> "/* note *\/"`, and one zero-width comment produced
 * `extends … -> ""` — the gate's noTarget class. Comments are trivia, not names.
 */
function isNameableHeritageNode(nodeType: string): boolean {
  return (
    nodeType !== "comment" &&
    nodeType !== "ERROR" &&
    nodeType !== "type_arguments"
  )
}
/**
 * DOES THIS ROW ALREADY CARRY A CLAIM? Every marker key the pipeline can attach, from the arbiter's
 * own vocabulary (`script/m14/incoming-rule.ts` claims) plus this analyzer's external marker.
 *
 * The guard exists because the arbiter's binding and imported-binding claims are SOLE AUTHORITY for
 * their rows (checked before the generic external markers). A row carrying BOTH therefore classifies
 * as `bindOK` and its `extOK`/`ext?` claim disappears — measured on the whole-population arm as
 * `extOK −27,459` and `ext? −3,633`, a defect the lane's first emission had. A claim may only land on
 * a row NOBODY else claimed, so this guard is consulted by BOTH binding passes.
 */
function carriesClaimMarker(md: Record<string, any> | undefined): boolean {
  if (!md || typeof md !== "object") return false
  if (md.isExternalTarget === true) return true
  const keys = [
    "localBinding",
    "importedBinding",
    "defaultExport",
    "moduleExports",
    "importOutsideProject",
    "importProjectFile",
    "remoteRef",
    "baseBeyondRunScope",
    "languageNamespace",
    "sourcePathClaim",
  ]
  for (const k of keys) {
    const v = md[k]
    if (v === true) return true
    if (v !== undefined && v !== null && v !== false) return true
  }
  return false
}

function isPlainIdentifier(text: string): boolean {
  if (text.length === 0) return false
  const first = text[0]
  const firstOk =
    first === "_" ||
    first === "$" ||
    (first >= "a" && first <= "z") ||
    (first >= "A" && first <= "Z")
  if (!firstOk) return false
  for (let i = 1; i < text.length; i++) {
    const c = text[i]
    if (
      c === "_" ||
      c === "$" ||
      (c >= "a" && c <= "z") ||
      (c >= "A" && c <= "Z") ||
      (c >= "0" && c <= "9")
    )
      continue
    return false
  }
  return true
}

/**
 * THE NAME A CALL EXPRESSION IS ROOTED AT, for the RECEIVER-IS-A-CALL proof:
 * `expect(trace).toEqual` -> `expect`. Returns null unless the text ENDS in `)`
 * and its head (everything before the first `(`) is a plain identifier, so
 * `(expect)(x)`, `foo.bar(x)`, `a[0]()` and `foo(x).bar` all refuse. Refusing is
 * the safe direction: an unmarked edge stays in the residual where a reader can
 * see it, while a WRONG claim is counted against the lane.
 */
function callHeadName(text: string): string | null {
  if (text.length === 0 || !text.endsWith(")")) return null
  const open = text.indexOf("(")
  if (open <= 0) return null
  const head = text.slice(0, open)
  return isPlainIdentifier(head) ? head : null
}

/**
 * THE CALLEE'S LEAF NAME, BY SHAPE — an ALLOWLIST, never `callee.text`.
 *
 * A `calls` target is a NAME. Before this reducer the target was the callee's raw
 * source text filtered by a DENYLIST (newlines, backticks, `${`, brace-equals,
 * >100 chars), and a denylist can only enumerate the garbage someone has already
 * seen. Measured over 32,672 `call_expression` nodes on 400 tracked corpus files,
 * the grammar produces TEN callee shapes — identifier 18,529 · member_expression
 * 14,030 · parenthesized_expression 51 · import 22 · non_null_expression 11 ·
 * super 10 · await_expression 8 · call_expression 6 · subscript_expression 3 ·
 * unary_expression 2 — and every shape the reducer did not understand published
 * its raw text as the target (`calls activate -> "!context.globalState.get"`,
 * `calls watchFile -> "ensureDynamicPollingWatchFile()"`, each a DUPLICATE of a
 * correct edge the named-child recursion already emitted, carrying a pseudo-name
 * no symbol index can join).
 *
 * THE ALLOWLIST IS DELIBERATELY NARROW, and the narrowness was MEASURED. Reducing
 * through `await`/`!`/`as` as well was the first cut; it retargeted 48 pseudo-name
 * edges, and 17 of them landed in the gate's `arbitraryTwin` class — the class where
 * wrong picks live — because `await this.request<X>({...})` then emitted the bare
 * leaf `request`, which the project declares as an unrelated constant in another
 * file (15 of the 17). A pseudo-name is unjoinable; a wrong name is BINDABLE. So a
 * wrapper around a MEMBER callee publishes nothing, and only the one wrapper that
 * changes no name — parentheses, `(foo)()` -> `foo` — is reduced through. The
 * measured effect on the 400-file stride: all 51 non-identifier target edges are
 * dropped (23,555 -> 23,504), `arbitraryTwin` is FLAT at 2,582, `resolved` FLAT at
 * 6,941, `collRes` FLAT at 1,592 and `amb(decl)` FLAT at 1,364.
 *
 * Returns null for every shape that names nothing or whose name cannot be stated
 * without its receiver: a call of a call (`f()(x)`), a subscript, `super`, an
 * anonymous function, and `await`/`!`/cast wrappers around a member. Returning
 * null means NO edge, never the text; the caller still walks the subtree, so calls
 * inside an IIFE body are kept (`calls-callee-shape-reduction` pins every case;
 * mutants typescript/calls-callee-raw-text and typescript/calls-callee-no-reduction).
 *
 * Bounded (8 unwrap steps), total, and regex-free by the file's contract.
 */
function calleeLeafName(node: Node | null | undefined): string | null {
  let n: Node | null = node ?? null
  // PARENTHESES, AND — SINCE 2026-12-02 — THE NON-NULL ASSERTION ON THE CALLEE.
  //
  // `(readNegated)("k")` names `readNegated`. **`o.value.parseUserInput!(v)` names
  // `parseUserInput`:** the `!` is a TYPE-level assertion that the value is non-null, so the
  // grammar wraps the ENTIRE member chain in `non_null_expression` and the callee node is no
  // longer a `member_expression` at all. This function returned `null`, so the edge was dropped.
  //
  // MEASURED (pass 3, element-plus, 40 files): this was the lane's LAST residual row —
  // `packages/components/time-picker/src/common/picker.vue:556`, one MISSING of 484 — and it was
  // the ANALYZER's, not the oracle's. The three-shape probe isolates it exactly:
  //
  //     o.value.parseUserInput!(v)   → NO edge        ← the defect
  //     o.value.parseUserInput(v)    → parseUserInput ← correct
  //     o!.value.parseUserInput(v)   → parseUserInput ← correct (the `!` is on the receiver)
  //
  // Why `!` and not every wrapper: the file already records why `as_expression` is refused —
  // a cast STATES a type, and stripping it re-derives the type from the operand, which is
  // backwards. `!` states no type; it asserts non-nullness of the SAME value, so it changes
  // neither the callable nor the receiver. That is `unwrapReceiverWrapper`'s own rule (`:838`,
  // *"a parenthesis and a `!` are wrappers that do not change what the receiver IS"*), and this
  // function was the one place that rule was not applied.
  for (
    let guard = 0;
    guard < 8 &&
    n &&
    (n.type === "parenthesized_expression" || n.type === "non_null_expression");
    guard++
  ) {
    n = n.namedChild(0)
  }
  if (!n) return null
  if (n.type === "identifier") return isPlainIdentifier(n.text) ? n.text : null
  if (n.type === "member_expression") {
    const property = n.childForFieldName("property")
    if (!property) return null
    // A PRIVATE MEMBER KEEPS ITS `#` IN THE NAME. `this.#step()` targets the method symbol
    // `#step` (the symbol is stored with the `#` spelling — M49 W15 #813), so the leaf is
    // callable-shaped when it is `#` followed by a plain identifier, and `#` alone is not.
    if (property.type === "private_property_identifier") {
      const text = property.text
      return text.length > 1 &&
        text[0] === "#" &&
        isPlainIdentifier(text.slice(1))
        ? text
        : null
    }
    return isPlainIdentifier(property.text) ? property.text : null
  }
  // `nested_identifier` is the grammar's `A.B` in a heritage/namespace position; a
  // call cannot have one as a callee today, but reducing it costs one branch and
  // keeps a future grammar honest rather than silent.
  if (n.type === "nested_identifier") {
    const last = n.namedChild(n.namedChildCount - 1)
    return last && isPlainIdentifier(last.text) ? last.text : null
  }
  return null
}

// ============================================================================
// ONE JSX COMPONENT RULE, CALLED BY BOTH ARMS (2026-12-30)
//
// The `renders` arm (extractCallRelationships) and the JSX half of the
// `instantiates` arm (extractUsageRelationships) each used to spell the
// component test themselves, and the two spellings DISAGREED. Measured on one
// tsx source before this function existed:
//
//   <Foo._x />   renders App -> Foo._x   AND  instantiates App -> _x
//   <Foo.$y />   renders App -> Foo.$y   AND  instantiates App -> $y
//
// The causes were three, one per column: the `instantiates` arm capitalized
// `name[0] === name[0].toUpperCase()`, which is TRUE for `_`, `$` and digits
// because those characters have no lower-case form (`renders` tested
// `c === c.toUpperCase() && c !== c.toLowerCase()`, which is the real rule);
// it took the LEAF after the last `.` where `renders` took the written tag; and
// it required `currentSymbol`, so module-level JSX got a `renders` row from the
// `(file)` sentinel and no `instantiates` row at all.
//
// ⇒ the rule lives here, once, and both arms call it. A component is an
//   OPENING identifier whose FIRST character is a cased upper-case letter;
//   the tag is the FULL WRITTEN spelling (`Foo.Bar` stays `Foo.Bar`), which is
//   what `renders` publishes and what `instantiates` reduces to its leaf.
// ----------------------------------------------------------------------------
function jsxOpeningElement(n: Node): Node | null {
  const opening =
    n.type === "jsx_self_closing_element"
      ? n
      : n.type === "jsx_element"
        ? n.namedChild(0)
        : null
  if (!opening) return null
  return opening.type === "jsx_self_closing_element" ||
    opening.type === "jsx_opening_element"
    ? opening
    : null
}

/**
 * The written component tag of a JSX element, or `null` when the element is not a
 * component. `null` covers, each for its own documented reason: a lowercase
 * intrinsic tag (`<div>` — an HTML element), a fragment (no opening identifier),
 * and any tag whose first character is not a cased capital (which excludes `_`,
 * `$` and digits, the three shapes the old `instantiates` spelling let through).
 */
function jsxComponentTag(n: Node): string | null {
  const opening = jsxOpeningElement(n)
  if (!opening) return null
  const identifier = opening.namedChild(0)
  if (!identifier) return null
  const t = identifier.type
  if (t !== "identifier" && t !== "nested_identifier" && t !== "member_expression")
    return null
  const tag = identifier.text
  if (tag.length === 0) return null
  const c = tag[0]
  return c === c.toUpperCase() && c !== c.toLowerCase() ? tag : null
}

/** The leaf of a written tag: `Foo.Bar` -> `Bar`, `Bar` -> `Bar`. Used by the
 *  `instantiates` arm, whose family contract is the constructor LEAF (the same
 *  reduction `new Ns.Thing()` gets). */
function jsxTagLeaf(tag: string): string {
  const dot = tag.lastIndexOf(".")
  return dot === -1 ? tag : tag.slice(dot + 1)
}

// ============================================================================
// PURE-STRING HELPERS (regex-free normalization)
// All token/type text normalization uses startsWith/endsWith + slice — never
// regex literals — keeping the analyzer fully regex-free (criterion 1). These
// are module-level pure functions shared by all classes in this file.
// ============================================================================

function stripLeading(text: string, prefix: string): string {
  return text.startsWith(prefix) ? text.slice(prefix.length).trimStart() : text
}

function stripLeadingColon(text: string): string {
  return stripLeading(text, ":")
}

function stripLeadingEquals(text: string): string {
  return stripLeading(text, "=")
}

function stripTrailingDot(text: string): string {
  return text.endsWith(".") ? text.slice(0, -1) : text
}

function stripTrailingQuestion(text: string): string {
  return text.endsWith("?") ? text.slice(0, -1) : text
}

function stripPrivatePrefix(name: string): string {
  return name.startsWith("#") ? name.slice(1) : name
}

function unquote(text: string): string {
  // Strip one level of matching surrounding quotes ("...", '...', `...`).
  if (text.length >= 2) {
    const first = text[0]
    if (
      (first === '"' || first === "'" || first === "`") &&
      text[text.length - 1] === first
    ) {
      return text.slice(1, -1)
    }
  }
  return text
}

function stringContent(node: Node): string {
  // Pure-AST string content: prefer the string_fragment child (tree-sitter
  // splits quoted literals into string + string_fragment), else unquote.
  for (let i = 0; i < node.namedChildCount; i++) {
    const c = node.namedChild(i)
    if (c && c.type === "string_fragment") return c.text
  }
  return unquote(node.text)
}

/**
 * A MODULE SPECIFIER, and only when it is one.
 *
 * `stringContent` above is the right reader for a quoted literal, and it is
 * wrong for a template: `` `data:text/javascript,${src}` `` has a
 * `string_fragment` child holding the LITERAL PREFIX, so `stringContent` returns
 * `data:text/javascript,` — a module path that does not exist and that no file
 * in any project can be joined against.
 *
 * Measured: `await import(`data:text/javascript;charset=utf-8,${encodeURIComponent(enumSource)}`)`
 * in tools/scripts/tsc/generate-enums.ts published `imports generate-enums ->
 * "data:text/javascript;charset=utf-8,:*"`. That is an `imports` edge whose
 * target names a module no injector can serve and no exporter can publish, and
 * it is the one row of 2,926 on a 200-file draw the imports oracle derived that
 * the analyzer did not — the audit found it because the oracle REFUSES to derive
 * a row for a computed specifier, which is the same rule stated on the other
 * side of the comparison.
 *
 * So: a specifier is a plain `string`, or a `template_string` with no
 * substitution in it. Anything else is computed, and a computed module path is
 * not an edge target.
 */
function literalModulePath(node: Node): string | undefined {
  if (!node) return undefined
  if (node.type === "string") return stringContent(node)
  if (node.type === "template_string") {
    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (c && c.type !== "string_fragment") return undefined
    }
    return stringContent(node)
  }
  return undefined
}

/**
 * An API PATH, and only when the source actually names one.
 *
 * SC-10. The `api_contract_path` column promises "the exact Route URL or Fetch
 * URL". A template literal with a substitution names no URL: `stringContent`
 * returns its literal PREFIX, so `` fetch(`http://127.0.0.1:${port}/json/list`) ``
 * published `http://127.0.0.1:` — a truncated URL that `new URL()` quietly
 * normalises to `http://127.0.0.1/`, inventing a port-less endpoint. That was the
 * ONLY non-workflow value in the reference store, so the column's entire
 * non-YAML population was this one fabrication.
 *
 * Three refusals, each for a measured shape:
 *  1. a template with any substitution  — a prefix is not a path;
 *  2. a bare relative word (`"users"`, `"api/users"`) — an API path is written
 *     with a leading slash or a scheme, and guessing one would add a character
 *     the source does not contain;
 *  3. a string that parses as a URL with an EMPTY port — the exact artefact
 *     above, kept as a guard because it can also arrive from a plain string.
 */
function literalApiPath(node: Node): string | undefined {
  if (!node) return undefined
  if (node.type === "template_string") {
    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (c && c.type !== "string_fragment") return undefined
    }
  } else if (node.type !== "string") {
    return undefined
  }
  const raw = stringContent(node).trim()
  if (raw === "") return undefined
  const trimmed = raw.endsWith("/") && raw.length > 1 ? raw.slice(0, -1) : raw
  if (raw.includes("${")) return undefined
  const hasScheme =
    raw.startsWith("http://") || raw.startsWith("https://") || raw.startsWith("//")
  if (!hasScheme && !trimmed.startsWith("/")) return undefined
  if (hasScheme) {
    try {
      const u = new URL(raw)
      if (u.port === "") {
        // `http://host:` — a colon with no port. `new URL` accepts and drops it,
        // which is precisely why it must be refused here.
        const afterScheme = raw.slice(raw.indexOf("//") + 2)
        const hostEnd = afterScheme.search("[/?#]")
        const hostPart = hostEnd === -1 ? afterScheme : afterScheme.slice(0, hostEnd)
        if (hostPart.endsWith(":")) return undefined
      }
    } catch {
      return undefined
    }
  }
  return raw
}

function stripCommentMarkers(text: string): string {
  if (text.startsWith("//")) return text.slice(2).trimStart()
  if (text.startsWith("/*")) {
    const end = text.endsWith("*/") ? text.length - 2 : text.length
    return text.slice(2, end).trim()
  }
  return text.trim()
}

/**
 * `/* … *&#47;` → the prose a human wrote.
 *
 * `stripCommentMarkers` above is the COMMENT-array reader and is deliberately
 * literal: it strips the two delimiters only, so a block comment arrives as
 *
 *     * The point of this.
 *     * @param x thing
 *
 * — the per-line `*` continuation survives, and every consumer that renders a
 * comment has to remember to strip it. A docstring is prose, not the comment's
 * raw text, so the per-line marker is removed here and nowhere else.
 *
 * Deliberately conservative in the same sense as `lsp/doc_comment.ts`
 * `stripCommentMarkup`: delimiters and continuation marks out, the author's
 * words otherwise unchanged. No reflow, no capitalisation, no rewriting.
 */
/** Space or tab — the only horizontal whitespace a comment line can carry. */
function isHorizontalSpace(code: number): boolean {
  return code === 32 || code === 9
}

/**
 * The whitespace set the comment lines can actually contain: space, tab, and the line
 * terminators a source file may use. No pattern — a fixed list of code points.
 */
function isLineWhitespace(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 11 || code === 12 || code === 13
}

function docstringProse(text: string): string {
  let body = text
  if (body.startsWith("/*")) body = body.slice(body.startsWith("/**") ? 3 : 2)
  if (body.endsWith("*/")) body = body.slice(0, -2)
  const lines: string[] = []
  for (const raw of body.split("\n")) {
    // NO REGEX (owner's DONE criterion). The line shape here is a continuation marker: some
    // indentation, one `*`, then at most one space. That is a fixed position relative to the
    // line's own edges, so it is read by walking the string rather than matching a pattern.
    // The AST already told us this node IS a comment and handed us its text; what is left is
    // deciding which characters are the marker, and that is an index, not a match.
    let end = raw.length
    while (end > 0 && isLineWhitespace(raw.charCodeAt(end - 1))) end--
    // The leading marker is removed ONLY when a `*` is actually there: leading indentation on a
    // line with no marker is the author's own prose indentation and must survive. Measured —
    // `"  plain  "` keeps its two leading spaces and loses its trailing ones.
    let start = 0
    while (start < end && isLineWhitespace(raw.charCodeAt(start))) start++
    if (start < end && raw.charCodeAt(start) === 42 /* * */) {
      start++
      if (start < end && isHorizontalSpace(raw.charCodeAt(start))) start++
    } else {
      start = 0
    }
    lines.push(raw.slice(start, end))
  }
  while (lines.length > 0 && lines[0]!.trim() === "") lines.shift()
  while (lines.length > 0 && lines[lines.length - 1]!.trim() === "") lines.pop()
  return lines.join("\n").trim()
}

/**
 * The DOCSTRING of the declaration `node` starts — the fact `brain_symbol
 * .docstring` carries — or `undefined` when the declaration is undocumented.
 *
 * ADJACENT, NOT NEAREST. A JSDoc block belongs to the declaration whose first
 * line is the line AFTER the comment's last line. That is the same rule
 * `lsp/doc_comment.ts` states for hover, and it is the rule that makes an
 * absence honest: a comment separated by a blank line, or by any statement,
 * documents nothing here and is NOT borrowed. `extractComments` above
 * deliberately tolerates a blank line (a comment run split by one blank line is
 * still the same remark); a docstring cannot, because a borrowed docstring is
 * confidently wrong and a reader has no way to tell it from an owned one.
 *
 * `export`/`declare` wrappers: the JSDoc precedes the `export` keyword, so the
 * anchor is the wrapper when there is one — exactly the walk `extractComments`
 * already does for the same reason.
 *
 * MEASURED CEILING (2026-12-05, this repository's own src/): 1,517 of 3,243
 * top-level declarations (46.8%) have an adjacent document block. That is the
 * population this can reach; the rest are genuinely undocumented, and returning
 * `undefined` for them is the correct answer rather than a gap.
 */
function adjacentDocstring(node: Node): string | undefined {
  const anchor = node.parent && node.parent.type === "export_statement" ? node.parent : node
  let prev = anchor.previousSibling
  const anchorRow = anchor.startPosition.row
  while (prev && prev.type === "comment" && prev.endPosition.row + 1 === anchorRow) {
    if (prev.text.startsWith("/*")) return docstringProse(prev.text)
    prev = prev.previousSibling
  }
  return undefined
}

function hasBraceEquals(text: string): boolean {
  // Malformed-call guard: any of { } ; = present (no regex).
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === "{" || ch === "}" || ch === ";" || ch === "=") return true
  }
  return false
}

function stripWhitespace(text: string): string {
  let out = ""
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch !== " " && ch !== "\t" && ch !== "\n" && ch !== "\r") out += ch
  }
  return out
}

/** EVERY character an ASCII DECIMAL DIGIT, and at least one. The exact `/^\d+$/`
 *  test, and the exactness matters: JavaScript's `\d` is `[0-9]`, NOT the Unicode
 *  digit class, so a "numeric" character walk would admit digits the regex refused. */
function isAsciiDigits(text: string): boolean {
  if (text.length === 0) return false
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 48 || code > 57) return false
  }
  return true
}

/** An ARRAY-INDEX key: `0`, or a decimal integer with NO leading zero, and
 *  numerically below 2^32-1. Replaces `/^(0|[1-9]\d*)$/.test(key) &&
 *  Number(key) < 0xffffffff` with the same two decisions: the character walk
 *  answers the shape, and `Number()` answers the bound, so the arithmetic stays
 *  the regex version's arithmetic rather than a re-implementation of it. */
function isArrayIndexKey(key: string): boolean {
  if (key.length === 0) return false
  const first = key.charCodeAt(0)
  if (first === 48) {
    // `0` alone: the regex's FIRST alternative. A leading zero followed by
    // anything is refused by BOTH alternatives, so length>1 is false here.
    if (key.length !== 1) return false
  } else if (first >= 49 && first <= 57) {
    // `[1-9]\d*`: a non-zero lead followed by digits only.
    for (let i = 1; i < key.length; i++) {
      const code = key.charCodeAt(i)
      if (code < 48 || code > 57) return false
    }
  } else {
    return false
  }
  return Number(key) < 0xffffffff
}

/** Does this field declaration WRITE a field NAMED `accessor`? A field named `accessor` is valid
 *  TypeScript (`accessor: number`), but the pinned grammar reads `accessor` as the auto-accessor
 *  KEYWORD: the isolated shape becomes `name: (MISSING property_identifier)` and a value-bearing
 *  shape becomes `(ERROR) name: (property_identifier "number")` — the annotation swallowed as the
 *  NAME. The written form is distinguishable from a real auto-accessor (`accessor x: T`): the
 *  keyword is followed IMMEDIATELY by a name-end (`:`, `?`, `!`, `=`), not by an identifier. */
function fieldDeclaresAccessorName(node: Node): boolean {
  const text = node.text
  if (!text.startsWith("accessor")) return false
  let i = 8
  while (
    i < text.length &&
    (text.charCodeAt(i) === 32 || text.charCodeAt(i) === 9)
  )
    i++
  if (i >= text.length) return false
  const c = text[i]
  return c === ":" || c === "?" || c === "!" || c === "="
}

/** The LEADING identifier characters of a node's own text — the WRITTEN NAME when the
 *  grammar lost it. Sole caller: `extractProperty`'s MISSING-name recovery (2026-11-18).
 *
 *  WHY THIS EXISTS: a class field legitimately NAMED `accessor` (`accessor: PrismaClient[...]`,
 *  redwood/packages/jobs/.../PrismaAdapter.ts:75) is valid TypeScript, but the pinned grammar
 *  reads `accessor` as the auto-accessor KEYWORD and emits a `public_field_definition` whose
 *  `name` is a MISSING token. The analyzer then published an EMPTY-named symbol and a
 *  containment edge with an empty target — the ONE no-target edge the whole-population arm
 *  flagged as a lane defect (992,652 edges, 1 empty target). The name the source wrote is the
 *  node's leading identifier, recovered by a character walk (no regex — the lane's rule). */
function leadingIdentifierOf(text: string): string {
  let end = 0
  while (end < text.length) {
    const c = text[end]
    const ok =
      (c >= "a" && c <= "z") ||
      (c >= "A" && c <= "Z") ||
      (c >= "0" && c <= "9") ||
      c === "_" ||
      c === "$"
    if (!ok) break
    end++
  }
  return text.slice(0, end)
}

/** THE LOCAL NAMES THIS FILE BINDS THROUGH AN `import`, so a receiver root that came from
 *  another file is recognisable as one this pass cannot type. Read from the tree rather than
 *  from the engine's import map because the map is filled by a LATER pass
 *  (`publishImportedBindingEvidence`), and a receiver fact computed before it would silently
 *  see an empty set — the same order-dependence that makes hidden instance state a trap here.
 *
 *  Both specifier shapes count: `import { w }` / `import { x as w }` bind a value name, and
 *  `import * as ns` binds the namespace. Type-only specifiers are included because a receiver
 *  root is a VALUE position; an `import type { T }` can never appear there, so counting it
 *  costs nothing and keeps the rule one line. */
function importedValueBindingNames(root: Node): Set<string> {
  const names = new Set<string>()
  const walk = (node: Node | null): void => {
    if (!node) return
    // ── THE STATEMENT-LEVEL `import type` IS A TOKEN, NOT A NODE ──────────────────────────────
    // This branch used to read `node.type === "type_only_import"`, a type the pinned grammar does
    // not declare (wasm/tree-sitter-typescript.wasm: 385 node types — `import_statement`,
    // `import_clause`, `import_specifier`, `namespace_import`, `import_alias` are present;
    // `type_only_import` is not, and no parse can produce it). It was written to "fall through to
    // the children" for a type-only import, and that is exactly why it was harmless-but-dead: the
    // walk below descends EVERY node unconditionally, so there was nothing for the arm to do even
    // with the right spelling.
    //
    // The fact it was reaching for — `import type { T } from "m"` — is real and is read from its
    // real node: an ANONYMOUS `type` token, a direct child of `import_statement` and a sibling of
    // `import_clause`, which `isTypeOnlyImport` (above) already reads by token index, and the
    // per-specifier inline form `import { type A, B }` by `isTypeOnlySpecifier`. Both are used
    // where the flag actually changes an edge (`extractImportRelationships`).
    //
    // A statement-level type-only import is DELIBERATELY still counted here: this set answers
    // "did this file bind the name through an import", and a type-only binding costs nothing
    // because a receiver root is a VALUE position — `import type { T }` can never appear there.
    if (node.type === "import_specifier" || node.type === "namespace_import") {
      const alias = node.childForFieldName("alias")
      const name = node.childForFieldName("name") ?? node.namedChild(0)
      if (alias?.text) names.add(alias.text)
      else if (name?.text && name.text !== "*") names.add(name.text)
    }
    for (let i = 0; i < node.namedChildCount; i++) walk(node.namedChild(i))
  }
  walk(root)
  return names
}

/** STRIP THE WRAPPERS THAT DO NOT CHANGE A RECEIVER'S TYPE, so a receiver is typed by
 *  what it actually IS rather than by the syntax wrapped around it.
 *
 *  `receiverOwnerType` branches on the receiver node's own `type`, and these three
 *  wrappers each hid the node underneath: `(new Worker()).run()` and
 *  `(new Worker() as Worker).run()` both arrive as a `parenthesized_expression` /
 *  `as_expression`, matched no branch, and emitted NO owner — so the store fell back to
 *  the NAME model and bound `run` to a same-named member in a file the caller never
 *  imports. MEASURED on a three-file repro: both bound to `other.ts:run` while the call
 *  names `Worker`.
 *
 *  `non_null_expression` (`w!.run()`) is included for the same reason: the `!` asserts a
 *  value is present, it does not change its type. Unlike the two above, that shape DID
 *  already carry `typescriptUnresolvedReceiver` and so was withdrawn rather than
 *  mis-bound — it becomes resolvable (and correct) through this unwrap.
 *
 *  Only the OUTERMOST chain is stripped, and only when a child exists: a cast to a
 *  DIFFERENT type (`(new Worker() as any).run()`) unwraps to `new Worker()` and is
 *  therefore reported as Worker — which is what the source wrote, and is why the cast
 *  and the parenthesis are treated identically here. */
function unwrapReceiverWrapper(node: Node | null | undefined): Node | null {
  let current = node ?? null
  // `as_expression` is DELIBERATELY ABSENT. A parenthesis and a `!` are wrappers that do not
  // change what the receiver IS; a cast is a STATEMENT of its type, and stripping it would
  // throw that statement away and re-derive the type from the operand — which for
  // `(value as Alpha).run()` against `let value: unknown` is exactly backwards. The cast is
  // handled where a stated type belongs: as its own owner evidence (`castTypeName`).
  // `satisfies_expression` IS STRIPPED (TS-A3-007, round 3): unlike `as`, `satisfies` does NOT
  // state the type of the expression — TypeScript's rule is that `x satisfies T` has the type of
  // `x` and only checks it against T. Stripping it therefore re-derives the OPERAND's type, which
  // is the expression's real type: `(o satisfies C).run()` where `o: C` is a `param`-evidenced C
  // (probe r3-sat3.ts: it was `typescriptUnresolvedReceiver` with no owner).
  while (
    current &&
    [
      "parenthesized_expression",
      "non_null_expression",
      "satisfies_expression",
    ].includes(current.type)
  ) {
    current = current.namedChild(0)
  }
  return current
}

/**
 * Strip the type-only VALUE wrappers from an expression to reach the value it holds.
 *
 * Unlike a receiver wrapper (where a cast states a type we must not discard), here we are asking
 * "does this initializer carry members?" — and `const o = { m() {} } as const` or
 * `const o = { m() {} } satisfies C` binds `o` to the object literal exactly as the bare literal
 * does. Without unwrapping, the walk saw only `as_expression`/`satisfies_expression` and the
 * object's methods were never extracted (no symbol, no calls attribution, no contains).
 */
function unwrapValueWrappers(node: Node | null | undefined): Node | null {
  let current = node ?? null
  while (
    current &&
    ["parenthesized_expression", "non_null_expression", "as_expression", "satisfies_expression"].includes(
      current.type,
    )
  ) {
    const inner =
      current.type === "as_expression" || current.type === "satisfies_expression"
        ? (current.namedChild(0) ?? null)
        : (current.namedChild(0) ?? null)
    if (!inner || inner === current) break
    current = inner
  }
  return current
}

/** The CONTENT of a quoted-string node's own text, when that text is ONE complete
 *  quoted literal. Replaces `/^(['"])([^\\\r\n]*)\1$/` + `slice(1, -1)`.
 *
 *  The regex's exact semantics are preserved, including the surprising half: the
 *  INNER text may contain an unescaped quote of either kind, because the character
 *  class excluded only backslash, CR and LF. A "cleaner" rule that also banned an
 *  inner quote would change behaviour. */
function literalStringContent(text: string): string | null {
  if (text.length < 2) return null
  const quote = text[0]
  if (quote !== '"' && quote !== "'") return null
  if (text[text.length - 1] !== quote) return null
  for (let i = 1; i < text.length - 1; i++) {
    const code = text.charCodeAt(i)
    if (
      code === 92 /* backslash */ ||
      code === 13 /* CR */ ||
      code === 10 /* LF */
    )
      return null
  }
  return text.slice(1, -1)
}

/** Strip a literal prefix. NO trimming — the exact `^prefix` behaviour, so it
 *  replaces `/^\.\.\./` on a rest-parameter pattern (`...args` -> `args`) with
 *  the leading space of a hypothetical `"... args"` preserved, exactly as the
 *  regex preserved it. */
function stripPrefix(text: string, prefix: string): string {
  return text.startsWith(prefix) ? text.slice(prefix.length) : text
}

/** Every character JS `\s` matches, spelled out. Carrying the set keeps
 *  `stripLeadingKeyword` provably identical to the `/^keyword\s+/` replace it
 *  replaces: an ASCII-only test would diverge on the Unicode spaces (`\s`
 *  matches U+00A0 and friends; `" " !== "\s"`). */
const WHITESPACE_CHARS = "\f\n\r\t\v                  　﻿"

/** Strip a leading keyword plus the whitespace after it.
 *  Pure string code, the exact `/^keyword\s+/` behaviour: the keyword must be
 *  followed by AT LEAST ONE whitespace character (so a bare `extends`, which
 *  the regex leaves alone, is left alone too), and a word that merely starts
 *  with the keyword (`extendsFoo`) is never cut. */
function stripLeadingKeyword(text: string, keyword: string): string {
  if (!text.startsWith(keyword)) return text
  let i = keyword.length
  if (i >= text.length || WHITESPACE_CHARS.indexOf(text[i]) === -1) return text
  while (i < text.length && WHITESPACE_CHARS.indexOf(text[i]) !== -1) i++
  return text.slice(i)
}

/** Generic type parameters of a declaration, as strings.
 *  `T`, `T extends object`, `T = string`, `T extends A = B`.
 *
 *  ONE implementation for the whole file: it existed three times (the
 *  TypeInferenceEngine copy and the RealTypeScriptAnalyzer copy had ZERO call
 *  sites — only the runner's was live), and the two dead copies were why the
 *  same `/^extends\s+/` regex appeared three times in the regex register.
 *
 *  Field names verified against the pinned tsx/typescript wasm (2026-09-16): a
 *  type_parameter carries name, constraint and value — NOT `extends`/`default`,
 *  which the pre-fix code read while the F1 field oracle was blind. `constraint`
 *  text includes the keyword ("extends object"), hence the strip. */
function extractTypeParametersOf(node: Node): string[] {
  const typeParams: string[] = []
  const typeArgs =
    node.childForFieldName("type_parameters") ||
    node.childForFieldName("type_arguments")
  if (!typeArgs) return typeParams
  for (let i = 0; i < typeArgs.namedChildCount; i++) {
    const param = typeArgs.namedChild(i)
    if (!param) continue
    const nameNode = param.childForFieldName("name")
    if (!nameNode) {
      typeParams.push(param.text)
      continue
    }
    let paramStr = nameNode.text
    const constraintNode = param.childForFieldName("constraint")
    const defaultValueNode = param.childForFieldName("value")
    if (constraintNode) {
      paramStr += ` extends ${stripLeadingColon(stripLeadingKeyword(constraintNode.text, "extends"))}`
    }
    if (defaultValueNode) {
      paramStr += ` = ${stripLeadingEquals(defaultValueNode.text)}`
    }
    typeParams.push(paramStr)
  }
  return typeParams
}

/**
 * The NAME a value expression is bound to, looking upward through the wrappers
 * that can sit between a value and its binding. PORTED from the javascript twin
 * (`bindingNameAbove`, real-javascript-analyzer.ts:211) so the two analyzers
 * answer one question the same way: `const K = class {…}` binds through a
 * `variable_declarator`, `K = class {…}` through an `assignment_expression`,
 * and anything else — a call argument, a `return`, an array element — names
 * nothing, so the answer is `undefined` rather than a guess. That "rather than a
 * guess" is load-bearing: the twin measured 183 of 204 remaining ownerless
 * members on the svelte corpus as exactly this correct-silence case, and 20 as
 * the assignment form, which was a real gap.
 */
function bindingNameAbove(value: Node): string | undefined {
  let q: Node | null = value.parent
  while (q) {
    if (q.type === "variable_declarator") {
      const nm = q.childForFieldName("name")
      return nm && nm.type === "identifier" ? nm.text : undefined
    }
    if (q.type === "assignment_expression") {
      const l = q.childForFieldName("left")
      return l && l.type === "identifier" ? l.text : undefined
    }
    if (
      q.type === "pair" ||
      q.type === "object" ||
      q.type === "class" ||
      q.type === "class_body" ||
      q.type === "return_statement" ||
      q.type === "expression_statement" ||
      q.type === "export_statement" ||
      // A value wrapper does not change what the object IS: `const o = { m(){} } as const`
      // and `const o = { m(){} } satisfies C` bind `o` to the literal, so the literal's members
      // are `o`'s members. Without these the walk stopped at the wrapper and cleared the owner.
      q.type === "as_expression" ||
      q.type === "satisfies_expression" ||
      q.type === "parenthesized_expression" ||
      q.type === "non_null_expression"
    ) {
      q = q.parent
      continue
    }
    return undefined
  }
  return undefined
}

/**
 * The owner a member's container names, PORTED from the javascript twin
 * (`containerOwnerName`, real-javascript-analyzer.ts:232).
 *
 * The class-EXPRESSION arm is what this analyzer was missing: `const A = class
 * Inner { m() {} }` produced NO member at all, because the variable path
 * suppressed descent for every non-`object` initializer, and the javascript
 * twin — which descends — emitted `method:m`. The oracle derives nothing for
 * the shape either, so no differential could ever have flagged it; the twin was
 * the only reference that could. A class expression's own declared name wins
 * (`class Inner`), else the binding it is initialised or assigned to; a
 * function boundary ends the search, because nothing inside a function body is
 * a module-level member of anything.
 */
/**
 * `get` / `set` are ANONYMOUS token children of a `method_definition` — not
 * named children — so a named-child walk never sees them. Verified against the
 * pinned typescript grammar: in `{ get size(){}, set size(v){} }` both members
 * are `method_definition` and each carries one anonymous `get`/`set` token.
 */
function accessorKindOf(node: Node): "get" | "set" | undefined {
  for (let i = 0; i < node.childCount; i++) {
    const c = node.child(i)
    if (c && (c.type === "get" || c.type === "set")) return c.type
  }
  return undefined
}

function containerOwnerName(n: Node): string | undefined {
  let p: Node | null = n.parent
  while (p) {
    if (
      p.type === "class_declaration" ||
      p.type === "abstract_class_declaration"
    ) {
      return p.childForFieldName("name")?.text
    }
    if (p.type === "class") {
      const own = p.childForFieldName("name")?.text
      if (own) return own
      return bindingNameAbove(p)
    }
    if (p.type === "object") {
      return bindingNameAbove(p)
    }
    if (
      p.type === "function_declaration" ||
      p.type === "function_expression" ||
      p.type === "arrow_function" ||
      p.type === "generator_function_declaration" ||
      p.type === "method_definition" ||
      p.type === "function"
    ) {
      return undefined
    }
    p = p.parent
  }
  return undefined
}

// Contract route paths always start with "/": join a controller base with a
// method route collapsing duplicate slashes (pure string ops, no regex —
// java composes basePath+methodRoute the same way).
function joinContractPaths(base: string, route: string | undefined): string {
  let b = base
  while (b.length > 1 && b.endsWith("/")) b = b.slice(0, -1)
  let r = route ?? ""
  while (r.startsWith("/")) r = r.slice(1)
  while (r.length > 0 && r.endsWith("/")) r = r.slice(0, -1)
  if (!b.startsWith("/")) b = "/" + b
  return r ? b + "/" + r : b
}

function ensureLeadingSlash(p: string): string {
  return p.startsWith("/") ? p : "/" + p
}

// ============================================================================
// SCOPE MANAGEMENT - Proper scope tracking with push/pop for all scope types
// ============================================================================

enum ScopeKind {
  Global = "global",
  Module = "module",
  Namespace = "namespace",
  Class = "class",
  Function = "function",
  Method = "method",
  Block = "block",
  ArrowFunction = "arrow_function",
  Constructor = "constructor",
  Interface = "interface",
  Enum = "enum",
  Type = "type",
}

interface ScopeEntry {
  kind: ScopeKind
  name: string
  node: Node
  symbols: Map<string, ASTEngine.UniversalSymbol>
}

interface StackEntry {
  node?: Node
  action?: () => void
}

class ScopeManager {
  private stack: ScopeEntry[] = []

  constructor() {
    // Start with global scope
    this.pushScope(ScopeKind.Global, "__global__", null as any)
  }

  pushScope(kind: ScopeKind, name: string, node: Node): void {
    this.stack.push({
      kind,
      name,
      node,
      symbols: new Map(),
    })
  }

  popScope(): ScopeEntry | undefined {
    if (this.stack.length > 1) {
      return this.stack.pop()
    }
    return undefined // Never pop global scope
  }

  currentScope(): ScopeEntry {
    return this.stack[this.stack.length - 1]
  }

  buildQualifiedName(name: string): string {
    const parts: string[] = []
    for (let i = 1; i < this.stack.length; i++) {
      const scope = this.stack[i]
      if (scope.kind !== ScopeKind.Block && scope.kind !== ScopeKind.Global) {
        parts.push(scope.name)
      }
    }
    parts.push(name)
    return parts.join(".")
  }

  getOwnerInfo():
    | { ownerName?: string; ownerKind?: ASTEngine.SymbolKind }
    | undefined {
    // Find the nearest class/namespace/interface owner
    for (let i = this.stack.length - 1; i >= 0; i--) {
      const scope = this.stack[i]
      switch (scope.kind) {
        case ScopeKind.Class:
          return {
            ownerName: scope.name,
            ownerKind: ASTEngine.SymbolKind.Class,
          }
        case ScopeKind.Namespace:
          return {
            ownerName: scope.name,
            ownerKind: ASTEngine.SymbolKind.Namespace,
          }
        case ScopeKind.Interface:
          return {
            ownerName: scope.name,
            ownerKind: ASTEngine.SymbolKind.Interface,
          }
        case ScopeKind.Enum:
          return {
            ownerName: scope.name,
            ownerKind: ASTEngine.SymbolKind.Enum,
          }
      }
    }
    return undefined
  }

  /**
   * R10: the owner of a DECLARATION, decided LEXICALLY.
   *
   * `getOwnerInfo()` alone answers the wrong question for a declaration nested
   * in a function body: it walks to the nearest class/namespace/interface/enum
   * scope and SKIPS function scopes, so `class K { go() { function inner(){} } }`
   * resolved `inner`'s owner to `K` and emitted `contains K->inner` — the graph
   * claiming the class has a member it does not have. The same false edge
   * appeared for a type alias and an interface declared in a method body, and for
   * a function declared inside a namespace function.
   *
   * It cannot be fixed in the scope stack, because that stack ACCUMULATES: the
   * class member loop extracts each member synchronously, so while member 2 is
   * being resolved, member 1's Method scope is still on top. A guard there —
   * "a function scope means local" — was tried and measured, and it stripped REAL
   * members, because member 2 legitimately resolves through member 1's leftover
   * scope to the class. The scope stack is a resource stack, not a faithful
   * lexical stack, so the question is asked of the TREE instead.
   *
   * A declaration belongs to the nearest enclosing BODY container; if any
   * function body sits between it and that container, it is a local of that
   * function and owns nothing. All five shapes measured:
   *
   *   class K { a(){} b(){} }                 -> b's parent is class_body  : member
   *   class K { go() { function inner(){} } }  -> inner meets `go` first    : local
   *   function f() { class C {} }              -> C meets `f` first         : local
   *   namespace N { export function f() {} }   -> f meets no function       : member
   *   function f() { class C { m(){} } }       -> m meets class_body first  : member
   */
  getOwnerInfoForDeclaration(
    node: any,
  ): { ownerName?: string; ownerKind?: ASTEngine.SymbolKind } | undefined {
    for (let p = node?.parent; p; p = p.parent) {
      const t = p.type
      if (
        t === "function_declaration" ||
        t === "generator_function_declaration" ||
        t === "function_signature" ||
        t === "function_expression" ||
        t === "arrow_function" ||
        t === "method_definition" ||
        t === "function"
      )
        return undefined
      if (t === "class_body" || t === "interface_body" || t === "enum_body")
        break
    }
    return this.getOwnerInfo()
  }

  findEnclosingClassNode(): Node | null {
    // Nearest Class scope's node (for class-level decorator lookup —
    // controller base paths). Returns null outside any class.
    for (let i = this.stack.length - 1; i >= 0; i--) {
      if (this.stack[i].kind === ScopeKind.Class) return this.stack[i].node
    }
    return null
  }

  registerSymbol(symbol: ASTEngine.UniversalSymbol): void {
    this.currentScope().symbols.set(symbol.name, symbol)
  }

  findSymbolInScope(name: string): ASTEngine.UniversalSymbol | undefined {
    // Search from innermost to outermost scope
    for (let i = this.stack.length - 1; i >= 0; i--) {
      const found = this.stack[i].symbols.get(name)
      if (found) return found
    }
    return undefined
  }

  isInsideClass(): boolean {
    return someItems(this.stack, (s) => s.kind === ScopeKind.Class)
  }

  isInsideFunction(): boolean {
    return someItems(
      this.stack,
      (s) =>
        s.kind === ScopeKind.Function ||
        s.kind === ScopeKind.Method ||
        s.kind === ScopeKind.ArrowFunction ||
        s.kind === ScopeKind.Constructor,
    )
  }

  getDepth(): number {
    return this.stack.length
  }

  reset(): void {
    this.stack = []
    this.pushScope(ScopeKind.Global, "__global__", null as any)
  }
}

// ============================================================================
// MODULE RESOLUTION - Real Node.js module resolution algorithm
// ============================================================================

class TypeScriptModuleResolver {
  constructor(private baseDir: string) {}

  resolveModulePath(specifier: string, fromFile: string): string {
    const fromDir = path.dirname(fromFile)

    // Handle relative imports — pure path algebra, no existence probes.
    if (specifier.startsWith("./") || specifier.startsWith("../")) {
      return path.resolve(fromDir, specifier)
    }

    // Handle absolute imports starting with /
    if (specifier.startsWith("/")) {
      return path.join(this.baseDir, specifier)
    }

    // Handle Node.js built-ins
    if (isBuiltinModule(specifier)) {
      return `node:${stripLeading(specifier, "node:")}`
    }

    // Bare package imports are recorded by logical identity
    // (`external:specifier`) — reached only when `isBuiltinModule` says the
    // specifier is not a Node runtime module. A previous revision walked up
    // to node_modules and sniffed package.json main/types entry points —
    // every answer it gave depended on the local machine, so the same repo
    // indexed differently per machine, at the cost of sync statSync I/O per
    // import per file. Nothing reads past the specifier (verified: no
    // metadata.resolvedPath consumers repo-wide; fixtures pin module/items
    // only). Deterministic on every machine.
    return `external:${specifier}`
  }
}

// Node.js built-in modules — module-level so every resolution doesn't
// reallocate the set (the old per-call construction ran per import).
//
// A PINNED contract, deliberately NOT `builtinModules` from node:module. That
// import would be shorter and self-maintaining, and it would also make
// classification depend on the Node version running the index: `node:sqlite`
// exists in the runtime's list and not in an older one's, so the same source
// would resolve differently on two machines — the exact machine-dependence the
// module resolver was rewritten to remove (no statSync, no node_modules
// sniffing, `external:` for bare packages). A fixed table plus the subpath-head
// rule below is the same answer on every machine and every Node version, which
// is worth more here than the maintenance saving. The table tracks Node >= 22
// (the `test` runner landed in 18; `sqlite`, `sea` and `diagnostics_channel`
// are the later additions).
const NODE_BUILTINS = new Set([
  "assert",
  "buffer",
  "child_process",
  "cluster",
  "console",
  "constants",
  "crypto",
  "dgram",
  "dns",
  "domain",
  "events",
  "fs",
  "http",
  "https",
  "module",
  "net",
  "os",
  "path",
  "process",
  "punycode",
  "querystring",
  "readline",
  "repl",
  "stream",
  "string_decoder",
  "sys",
  "timers",
  "tls",
  "tty",
  "url",
  "util",
  "v8",
  "vm",
  "zlib",
  "async_hooks",
  "inspector",
  "perf_hooks",
  "trace_events",
  "worker_threads",
  "wasi",
  // Node >= 18: the test runner and the other late additions. A stale list is
  // the same defect as a missing subpath branch — the module is real, the
  // table just predates it.
  "test",
  "sqlite",
  "sea",
  "diagnostics_channel",
])

function isBuiltinModule(specifier: string): boolean {
  const bare = stripLeading(specifier, "node:")
  if (NODE_BUILTINS.has(bare)) return true
  // Node's own spec exposes most builtins under SUBPATH names: `node:fs/promises`,
  // `stream/promises`, `readline/promises`, `timers/promises`, `dns/promises`,
  // `util/types`, `assert/strict`, `path/posix`, `node:test/reporters`. A head
  // that is a builtin makes the whole specifier a RUNTIME module, never a
  // package. Without this branch every one of them fell through to
  // `external:…`, so the index reported a dependency on an npm package called
  // `fs/promises` (and `node:test`, `stream/promises`, …) in every modern
  // Node codebase — the exact misclassification the bare-name set could not see.
  const slash = bare.indexOf("/")
  if (slash <= 0) return false
  return NODE_BUILTINS.has(bare.slice(0, slash))
}

// ============================================================================
// MODIFIER EXTRACTION - AST-based, no text.includes() hacks
// ============================================================================

interface ModifierInfo {
  isPublic: boolean
  isPrivate: boolean
  isProtected: boolean
  isStatic: boolean
  isAsync: boolean
  isAbstract: boolean
  isReadonly: boolean
  isExport: boolean
  isDefault: boolean
  isDeclare: boolean
  isConst: boolean
  isOverride: boolean
  decorators: string[]
  /** Decorator lines, PARALLEL to `decorators` (M59 #860). The name list is
   *  what the store reads on the symbol; this list lets a decorator's reference
   *  edge name the line the decorator is written on, exactly as
   *  extendsLines/implementsLines do for heritage. */
  decoratorLines: Array<number | null>
}

/** Record a decorator name WITH its own line, keeping the two lists in
 *  lockstep. A name already recorded keeps its first line (the same decorator
 *  is seen by both the own-children scan and the sibling collector). */
function addDecorator(
  m: ModifierInfo,
  name: string,
  line: number | null,
): void {
  if (m.decorators.includes(name)) return
  m.decorators.push(name)
  m.decoratorLines.push(line)
}

function extractModifiersFromNode(node: Node): ModifierInfo {
  const result: ModifierInfo = {
    isPublic: false,
    isPrivate: false,
    isProtected: false,
    isStatic: false,
    isAsync: false,
    isAbstract: false,
    isReadonly: false,
    isExport: false,
    isDefault: false,
    isDeclare: false,
    isConst: false,
    isOverride: false,
    decorators: [],
    decoratorLines: [],
  }

  // Check for decorators first (they come before modifiers)
  for (let i = 0; i < node.namedChildCount; i++) {
    const child = node.namedChild(i)
    if (!child) continue

    if (child.type === "decorator") {
      const decoratorName = extractDecoratorName(child)
      if (decoratorName) {
        addDecorator(result, decoratorName, child.startPosition.row + 1)
      }
    }
  }

  // Walk through all children to find modifiers
  for (let i = 0; i < node.childCount; i++) {
    const child = node.child(i)
    if (!child) continue

    const nodeType = child.type
    const nodeText = child.text

    // Handle accessibility modifiers
    if (nodeType === "accessibility_modifier") {
      switch (nodeText) {
        case "public":
          result.isPublic = true
          break
        case "private":
          result.isPrivate = true
          break
        case "protected":
          result.isProtected = true
          break
      }
      continue
    }

    // Handle individual keyword modifiers
    switch (nodeType) {
      case "static":
        result.isStatic = true
        break
      case "async":
        result.isAsync = true
        break
      case "abstract":
        result.isAbstract = true
        break
      case "readonly":
        result.isReadonly = true
        break
      case "export":
        result.isExport = true
        break
      case "default":
        result.isDefault = true
        break
      case "declare":
        result.isDeclare = true
        break
      case "const":
        result.isConst = true
        break
      case "override":
        result.isOverride = true
        break
    }

    // Also check text for keywords that might be typed differently
    if (nodeText === "static") result.isStatic = true
    if (nodeText === "async") result.isAsync = true
    if (nodeText === "abstract") result.isAbstract = true
    if (nodeText === "readonly") result.isReadonly = true
    if (nodeText === "export") result.isExport = true
    if (nodeText === "default") result.isDefault = true
    if (nodeText === "declare") result.isDeclare = true
    if (nodeText === "override") result.isOverride = true
  }

  return result
}

/**
 * Decorators for a class-level definition. Placement is ASYMMETRIC in this
 * grammar family: field decorators attach INSIDE public_field_definition,
 * but class decorators are children of export_statement/class_declaration
 * and METHOD decorators are SIBLINGS in class_body preceding the
 * method_definition. Reading only the definition node's own children sees
 * field decorators and misses everything else.
 */
function collectDecoratorsForMember(member: Node, body: Node | null): Node[] {
  const out: Node[] = []
  const own = extractModifiersFromNode(member).decorators
  if (own.length > 0) return [] // own-children scan already handled it

  // Method/class decorators: immediately-preceding consecutive decorator
  // siblings within the same body.
  if (body) {
    // web-tree-sitter returns FRESH wrapper objects per access — node
    // identity must be compared by startIndex, not object equality.
    let idx = -1
    for (let i = 0; i < body.namedChildCount; i++) {
      const c = body.namedChild(i)
      if (c && c.startIndex === member.startIndex && c.type === member.type) {
        idx = i
        break
      }
    }
    if (idx > 0) {
      for (let i = idx - 1; i >= 0; i--) {
        const sib = body.namedChild(i)
        if (sib && sib.type === "decorator") out.unshift(sib)
        else break
      }
    }
  }
  return out
}

/** Class decorators: own children, or the wrapping export_statement's. */
function collectDecoratorsForClass(node: Node): Node[] {
  const out: Node[] = []
  for (let i = 0; i < node.childCount; i++) {
    const c = node.child(i)
    if (c && c.type === "decorator") out.push(c)
  }
  if (out.length === 0 && node.parent?.type === "export_statement") {
    for (let i = 0; i < node.parent.childCount; i++) {
      const c = node.parent.child(i)
      if (c && c.type === "decorator") out.push(c)
    }
  }
  return out
}

function extractDecoratorName(decoratorNode: Node): string | null {
  // Decorator structure: @DecoratorName or @DecoratorName() or @module.Decorator()
  for (let i = 0; i < decoratorNode.namedChildCount; i++) {
    const child = decoratorNode.namedChild(i)
    if (!child) continue

    if (child.type === "identifier") {
      return child.text
    }

    if (child.type === "call_expression") {
      const callee = child.namedChild(0)
      if (callee) {
        if (callee.type === "identifier") {
          return callee.text
        }
        if (callee.type === "member_expression") {
          // Get the property name for qualified decorators
          const property = callee.childForFieldName("property")
          if (property) {
            return property.text
          }
          return callee.text
        }
      }
    }

    if (child.type === "member_expression") {
      // The decorator's NAME leaf (docs/analyzers/typescript.md: `@module.Decorator` → `Decorator`).
      // Returning the full qualified text made the edge target `ns.Decorator`, a spelling no
      // declaration carries, so the store could never bind it and the row fell to GAP.
      const property = child.childForFieldName("property")
      if (property) {
        return property.text
      }
      return child.text
    }
  }

  return null
}

// ============================================================================
// EXPORT STATUS ANALYSIS - AST parent analysis for export detection
// ============================================================================

function isNodeExported(node: Node): {
  isExported: boolean
  isDefault: boolean
} {
  let current: Node | null = node

  while (current) {
    const p = current.parent as Node | null
    if (!p) break

    // Check if wrapped in export statement
    if (p.type === "export_statement") {
      // Check for default export
      for (let i = 0; i < p.childCount; i++) {
        const child = p.child(i)
        if (child && child.text === "default") {
          return { isExported: true, isDefault: true }
        }
      }
      return { isExported: true, isDefault: false }
    }

    // NAMED-CONTAINER BOUNDARY (TS export semantics): a member of a
    // namespace/module needs its OWN export keyword — the container being
    // exported does not export its members. The unconditional climb marked
    // `class Hidden {}` inside `export namespace NS` as exported/public.
    if (p.type === "statement_block" && p.parent?.type === "internal_module") {
      const ownMods = extractModifiersFromNode(current)
      return { isExported: ownMods.isExport, isDefault: ownMods.isDefault }
    }

    // Check for inline export keyword
    if (
      p.type === "lexical_declaration" ||
      p.type === "function_declaration" ||
      p.type === "class_declaration" ||
      p.type === "interface_declaration" ||
      p.type === "type_alias_declaration" ||
      p.type === "enum_declaration"
    ) {
      const modifiers = extractModifiersFromNode(p)
      if (modifiers.isExport) {
        return { isExported: true, isDefault: modifiers.isDefault }
      }
    }

    current = p
  }

  // Also check the node itself for export keyword
  const modifiers = extractModifiersFromNode(node)
  if (modifiers.isExport) {
    return { isExported: true, isDefault: modifiers.isDefault }
  }

  return { isExported: false, isDefault: false }
}

// ============================================================================
// IMPORT CLAUSE PARSING - Full AST-based import clause extraction
// ============================================================================

interface ImportClauseInfo {
  defaultImport?: string
  namespaceImport?: string
  namedImports: Array<{ name: string; alias?: string }>
}

function extractImportClause(importNode: Node): ImportClauseInfo {
  const result: ImportClauseInfo = {
    namedImports: [],
  }

  for (let i = 0; i < importNode.namedChildCount; i++) {
    const child = importNode.namedChild(i)
    if (!child) continue

    switch (child.type) {
      case "import_clause": {
        // Process the import clause which contains default/named imports
        for (let j = 0; j < child.namedChildCount; j++) {
          const clauseChild = child.namedChild(j)
          if (!clauseChild) continue

          if (clauseChild.type === "identifier") {
            // Default import
            result.defaultImport = clauseChild.text
          } else if (clauseChild.type === "namespace_import") {
            // import * as name
            const asName =
              clauseChild.childForFieldName("name") || clauseChild.namedChild(0)
            if (asName) {
              result.namespaceImport = asName.text
            }
          } else if (clauseChild.type === "named_imports") {
            // { name1, name2 as alias2 }
            for (let k = 0; k < clauseChild.namedChildCount; k++) {
              const specifier = clauseChild.namedChild(k)
              if (specifier && specifier.type === "import_specifier") {
                const name = specifier.childForFieldName("name")
                const alias = specifier.childForFieldName("alias")

                if (name) {
                  result.namedImports.push({
                    name: name.text,
                    alias: alias?.text,
                  })
                }
              }
            }
          }
        }
        break
      }

      case "identifier": {
        // Direct identifier (default import in some tree-sitter versions)
        if (!result.defaultImport) {
          result.defaultImport = child.text
        }
        break
      }

      case "namespace_import": {
        const asName = child.childForFieldName("name") || child.namedChild(0)
        if (asName) {
          result.namespaceImport = asName.text
        }
        break
      }

      case "named_imports": {
        for (let k = 0; k < child.namedChildCount; k++) {
          const specifier = child.namedChild(k)
          if (specifier && specifier.type === "import_specifier") {
            const name = specifier.childForFieldName("name")
            const alias = specifier.childForFieldName("alias")

            if (name) {
              result.namedImports.push({
                name: name.text,
                alias: alias?.text,
              })
            }
          }
        }
        break
      }
    }
  }

  return result
}

/**
 * M59 (#825): the same items as `extractImportItems`, each paired with the node
 * that SPELLS the imported name — for `{ A as B }` that is `A`, because the edge
 * target is `module:A` and the line must be where the target is written. This is
 * scala mechanism 5 transferred: an import whose named segment sits on a later
 * line than its `import` keyword must not take the statement's first line, and a
 * string-only item list cannot say which line that is. Kept beside
 * `extractImportItems` so the two cannot drift (one is that walk's names, the
 * other its names plus their nodes).
 */
/**
 * The names an `import_statement` binds, each with the node that names it AND
 * whether that SPECIFIER carried TypeScript's inline `type` modifier
 * (`import { type A, B } from "m"`, TS 4.5+).
 *
 * The per-item flag is threaded through rather than recomputed by the caller
 * because this function returns the specifier's `name` FIELD, not the
 * `import_specifier` that owns the modifier — the caller holding `name` cannot
 * see a `type` sibling of it. Returning the specifier instead would change what
 * the `lineField` below stamps, since M59 (#825) pins the imported NAME's own
 * line, so the flag travels beside the node rather than replacing it.
 */
function extractImportItemsWithNodes(
  importNode: Node,
): Array<{ item: string; node: Node; typeOnly: boolean }> {
  const out: Array<{ item: string; node: Node; typeOnly: boolean }> = []
  for (let i = 0; i < importNode.namedChildCount; i++) {
    const child = importNode.namedChild(i)
    if (!child) continue
    if (child.type === "import_clause") {
      for (let j = 0; j < child.namedChildCount; j++) {
        const c = child.namedChild(j)
        if (!c) continue
        if (c.type === "identifier") {
          out.push({ item: c.text, node: c, typeOnly: false })
        } else if (c.type === "namespace_import") {
          const asName = c.childForFieldName("name") ?? c.namedChild(0)
          if (asName)
            out.push({
              item: `* as ${asName.text}`,
              node: asName,
              typeOnly: false,
            })
        } else if (c.type === "named_imports") {
          for (let k = 0; k < c.namedChildCount; k++) {
            const spec = c.namedChild(k)
            if (!spec || spec.type !== "import_specifier") continue
            const name = spec.childForFieldName("name")
            const alias = spec.childForFieldName("alias")
            if (name)
              out.push({
                item: alias ? `${name.text} as ${alias.text}` : name.text,
                node: name,
                typeOnly: isTypeOnlySpecifier(spec),
              })
          }
        }
      }
    } else if (child.type === "identifier") {
      out.push({ item: child.text, node: child, typeOnly: false })
    } else if (child.type === "namespace_import") {
      const asName = child.childForFieldName("name") ?? child.namedChild(0)
      if (asName)
        out.push({
          item: `* as ${asName.text}`,
          node: asName,
          typeOnly: false,
        })
    } else if (child.type === "named_imports") {
      for (let k = 0; k < child.namedChildCount; k++) {
        const spec = child.namedChild(k)
        if (!spec || spec.type !== "import_specifier") continue
        const name = spec.childForFieldName("name")
        const alias = spec.childForFieldName("alias")
        if (name)
          out.push({
            item: alias ? `${name.text} as ${alias.text}` : name.text,
            node: name,
            typeOnly: isTypeOnlySpecifier(spec),
          })
      }
    }
  }
  return out
}

/**
 * The twin's J4 rule, ported: does this `require(...)` bind the module's DEFAULT
 * export? A bare-identifier binding (`const m = require("m")`) takes the default;
 * a destructuring binding (`const { a } = require("m")`) takes named members. The
 * javascript lane hardcoded `true` for every require and flagged everything as a
 * default import, so the rule is stated once here rather than copied twice.
 */
function requireBindsDefault(call: Node): boolean {
  let vp: Node | null = call.parent
  while (
    vp &&
    vp.type !== "variable_declarator" &&
    vp.type !== "lexical_declaration" &&
    vp.type !== "variable_declaration" &&
    vp.type !== "export_statement" &&
    vp.type !== "expression_statement" &&
    vp.type !== "program"
  ) {
    vp = vp.parent
  }
  if (vp && vp.type === "variable_declarator") {
    const bindName = vp.childForFieldName("name")
    return !!bindName && bindName.type === "identifier"
  }
  return false
}

/**
 * The DESTRUCTURED names a `require("m")` call binds (TS-B2-007, round 2).
 *
 * `const { helper } = require("./lib")` binds `helper` to the module's `helper`, and
 * `const { helper: h } = require("./lib")` binds the LOCAL name `h` to the module's `helper`.
 * The require edge is a whole-module dependency (`<leaf>\0<m>:*`, localBinding), so the publisher
 * had no item list to read: `metadata.importedBindings` came out `[]` and no store pass could bind
 * the calls. This reads the declarator's object_pattern directly:
 *   shorthand `{ helper }`      -> item "helper", local "helper"
 *   pair `{ helper: h }`        -> item "helper", local "h"
 *   pair with nested pattern    -> item name, local = the bound identifier(s) (recursively)
 * Anything that is not an object_pattern returns an empty list (a plain `const lib = require(m)`
 * is the whole-module default binding, not a named one).
 */
function requireDestructuredBindings(call: Node): { item: string; local: string }[] {
  let vp: Node | null = call.parent
  while (
    vp &&
    vp.type !== "variable_declarator" &&
    vp.type !== "lexical_declaration" &&
    vp.type !== "variable_declaration" &&
    vp.type !== "export_statement" &&
    vp.type !== "expression_statement" &&
    vp.type !== "program"
  ) {
    vp = vp.parent
  }
  if (!vp || vp.type !== "variable_declarator") return []
  const nameNode = vp.childForFieldName("name")
  if (!nameNode || nameNode.type !== "object_pattern") return []
  const out: { item: string; local: string }[] = []
  const boundNames = (pat: Node | null): string[] => {
    if (!pat) return []
    const t = pat.type
    if (
      t === "identifier" ||
      t === "shorthand_property_identifier_pattern" ||
      t === "shorthand_property_identifier"
    )
      return [pat.text]
    if (t === "pair_pattern") return boundNames(pat.childForFieldName("value") ?? pat.namedChild(1))
    if (t === "assignment_pattern" || t === "object_assignment_pattern")
      return boundNames(pat.childForFieldName("left") ?? pat.namedChild(0))
    if (t === "rest_pattern" || t === "object_pattern" || t === "array_pattern")
      return pat.namedChildren.flatMap((c) => boundNames(c))
    return []
  }
  for (let i = 0; i < nameNode.namedChildCount; i++) {
    const child = nameNode.namedChild(i)
    if (!child) continue
    const t = child.type
    if (t === "shorthand_property_identifier_pattern" || t === "shorthand_property_identifier") {
      if (child.text.length > 0) out.push({ item: child.text, local: child.text })
      continue
    }
    if (t === "pair_pattern") {
      const key = child.childForFieldName("key") ?? child.namedChild(0)
      const value = child.childForFieldName("value") ?? child.namedChild(1)
      const item = key ? key.text : ""
      if (item.length === 0) continue
      for (const local of boundNames(value)) out.push({ item, local })
      continue
    }
    if (t === "object_assignment_pattern" || t === "assignment_pattern") {
      const left = child.childForFieldName("left") ?? child.namedChild(0)
      const localName = left ? (left.type === "identifier" ? left.text : "") : ""
      if (localName.length > 0) out.push({ item: localName, local: localName })
      continue
    }
    if (t === "rest_pattern") {
      // `const { a, ...rest } = require("m")` — `rest` is a namespace-like binding; the item it
      // stands for is not named, so it carries no item to join.
      continue
    }
  }
  return out
}

/**
 * The module path an `import_statement` names, for BOTH shapes the grammar uses.
 *
 * `import { a } from "./m"` puts the path in a `source` FIELD of the statement,
 * while `import m = require("./m")` wraps it in an `import_require_clause` whose
 * string is an ordinary named child (probed: `import_statement >
 * import_require_clause > identifier, string`). Reading only the `source` field
 * silently skipped the whole TypeScript form of CommonJS require, so those files
 * reported no dependency at all.
 */
function importStatementSource(importNode: Node): Node | null {
  const direct = importNode.childForFieldName?.("source")
  if (direct) return direct
  for (let i = 0; i < (importNode.namedChildCount ?? 0); i++) {
    const c = importNode.namedChild(i)
    if (!c || c.type !== "import_require_clause") continue
    for (let j = 0; j < c.namedChildCount; j++) {
      const s = c.namedChild(j)
      if (s && s.type === "string") return s
    }
  }
  return null
}

/** True when this `import_statement` is the `import x = require(...)` form. */
function isImportRequireClause(importNode: Node): boolean {
  for (let i = 0; i < (importNode.namedChildCount ?? 0); i++) {
    const c = importNode.namedChild(i)
    if (c && c.type === "import_require_clause") return true
  }
  return false
}

/**
 * True when this `import_statement` carries TypeScript's `type` modifier —
 * `import type { T } from "m"`, erased at compile time and unusable as a value.
 *
 * The modifier is an ANONYMOUS `type` child of the statement itself, a sibling
 * of `import_clause`, so a named-child walk cannot see it. Measured: 655
 * type-only `import_statement` nodes across 279 of 400 admitted element-plus
 * files, 982 type-only specifiers against 2,058 value specifiers — 32% of the
 * import surface on that corpus. The specifiers were already emitted as
 * `imports` edges (271 of 271 files with a type-only import produce one), so
 * this is not a missing edge: it is an edge that cannot say what it is. The
 * graph asserted a runtime dependency where the compiler asserts none, and a
 * consumer could not tell the two apart from the edge alone.
 *
 * `childCount`/`child(i)` rather than `namedChildCount`/`namedChild(i)` is the
 * whole point; `isImportRequireClause` above uses the named walk because
 * `import_require_clause` IS a named node.
 */
/** `export type { A } from "./m"` — the statement-level TYPE-ONLY re-export. The `type` token is
 *  an anonymous child of export_statement in the grammar (probed on tree-sitter-typescript
 *  0.23.2), so it is read by token, not by a named-node type. */
function isTypeOnlyExport(node: Node): boolean {
  for (let i = 0; i < node.childCount; i++) {
    const c = node.child(i)
    if (!c) continue
    if (c.text === "type") return true
    // Stop once the clause opens: a `type` inside the clause belongs to an individual specifier,
    // not to the statement's `type` keyword.
    if (c.type === "export_clause") break
  }
  return false
}

function isTypeOnlyImport(importNode: Node): boolean {
  for (let i = 0; i < (importNode.childCount ?? 0); i++) {
    const c = importNode.child(i)
    if (c && c.type === "type") return true
  }
  return false
}

/**
 * The INLINE type modifier of TypeScript 4.5+ — `import { type A, B } from "m"`,
 * where one specifier is erased and another is not, in a single statement.
 *
 * Same grammar fact as `isTypeOnlyImport` at a smaller radius: an anonymous
 * `type` child, this time of the `import_specifier` rather than of the
 * statement. `import def, { type Only, value } from "./mixed"` is a real and
 * common shape, and a statement-level flag alone gets it wrong in the
 * expensive direction — it would report `Only` as a runtime dependency the
 * compiler has already deleted. Statement-level `import type {...}` erases the
 * WHOLE statement, so it takes precedence when both could apply.
 */
function isTypeOnlySpecifier(specifierNode: Node): boolean {
  for (let i = 0; i < (specifierNode.childCount ?? 0); i++) {
    const c = specifierNode.child(i)
    if (c && c.type === "type") return true
  }
  return false
}

function extractImportItems(importNode: Node): string[] {
  const clause = extractImportClause(importNode)
  const items: string[] = []

  if (clause.defaultImport) {
    items.push(clause.defaultImport)
  }

  if (clause.namespaceImport) {
    items.push(`* as ${clause.namespaceImport}`)
  }

  for (const named of clause.namedImports) {
    if (named.alias) {
      items.push(`${named.name} as ${named.alias}`)
    } else {
      items.push(named.name)
    }
  }

  return items
}

// ============================================================================
// TYPE INFERENCE ENGINE - Real type inference from context and usage
// ============================================================================

interface TypeInfo {
  type: string
  isOptional: boolean
  isNullable: boolean
  isArray: boolean
  genericArgs?: string[]
  source: "explicit" | "inferred" | "unknown"
}

class TypeInferenceEngine {
  private inferredTypes = new Map<string, TypeInfo>()

  inferType(node: Node, hint?: string): TypeInfo {
    const nameNode = node.childForFieldName("name")
    const id = nameNode?.type === "identifier" ? nameNode.text : undefined

    // Check for explicit type annotation first
    const typeAnnotation = this.findTypeAnnotation(node)
    if (typeAnnotation) {
      const info = this.parseTypeAnnotation(typeAnnotation)
      if (id) this.inferredTypes.set(id, info)
      return info
    }

    // Try to infer from initializer
    const initializer =
      node.childForFieldName("value") ||
      node.childForFieldName("initializer") ||
      this.findInitializer(node)

    if (initializer) {
      const info = this.inferFromInitializer(initializer)
      if (id) this.inferredTypes.set(id, info)
      return info
    }

    // Try usage-based inference when no explicit type or initializer exists
    const usage = this.inferFromUsage(node)
    if (usage.type !== "unknown") {
      if (id) this.inferredTypes.set(id, usage)
      return usage
    }

    // Use hint if provided
    if (hint) {
      const info = {
        type: hint,
        isOptional: false,
        isNullable: false,
        isArray: false,
        source: "inferred" as const,
      }
      if (id) this.inferredTypes.set(id, info)
      return info
    }

    return {
      type: "unknown",
      isOptional: false,
      isNullable: false,
      isArray: false,
      source: "unknown",
    }
  }

  inferFromUsage(node: Node): TypeInfo {
    const nameNode = node.childForFieldName("name") || node.namedChild(0)
    if (nameNode?.type === "identifier") {
      const known = this.inferredTypes.get(nameNode.text)
      if (known) return known
    }

    const use =
      node.childForFieldName("value") ||
      node.childForFieldName("initializer") ||
      this.findInitializer(node)
    if (
      use &&
      (use.type === "identifier" ||
        use.type === "member_expression" ||
        use.type === "call_expression")
    ) {
      return this.inferFromInitializer(use)
    }

    return {
      type: "unknown",
      isOptional: false,
      isNullable: false,
      isArray: false,
      source: "unknown",
    }
  }

  inferFromInitializer(node: Node): TypeInfo {
    switch (node.type) {
      case "string":
      case "template_string":
        return {
          type: "string",
          isOptional: false,
          isNullable: false,
          isArray: false,
          source: "inferred",
        }

      case "number":
        return {
          type: "number",
          isOptional: false,
          isNullable: false,
          isArray: false,
          source: "inferred",
        }

      case "true":
      case "false":
        return {
          type: "boolean",
          isOptional: false,
          isNullable: false,
          isArray: false,
          source: "inferred",
        }

      case "null":
        return {
          type: "null",
          isOptional: false,
          isNullable: true,
          isArray: false,
          source: "inferred",
        }

      case "undefined":
        return {
          type: "undefined",
          isOptional: true,
          isNullable: false,
          isArray: false,
          source: "inferred",
        }

      case "array":
        const elementType = this.inferArrayElementType(node)
        return {
          type: `${elementType}[]`,
          isOptional: false,
          isNullable: false,
          isArray: true,
          source: "inferred",
        }

      case "object":
        return {
          type: "object",
          isOptional: false,
          isNullable: false,
          isArray: false,
          source: "inferred",
        }

      case "arrow_function":
      case "function":
      case "function_expression":
        const returnType = this.inferFunctionReturnType(node)
        return {
          type: `() => ${returnType}`,
          isOptional: false,
          isNullable: false,
          isArray: false,
          source: "inferred",
        }

      case "new_expression":
        const className = node.namedChild(0)?.text || "Object"
        return {
          type: className,
          isOptional: false,
          isNullable: false,
          isArray: false,
          source: "inferred",
        }

      case "call_expression":
        return this.inferFromCallExpression(node)

      case "await_expression":
        const awaitedType = this.inferFromInitializer(node.namedChild(0)!)
        // Unwrap Promise type
        if (awaitedType.type.startsWith("Promise<")) {
          const inner = awaitedType.type.slice(8, -1)
          return { ...awaitedType, type: inner }
        }
        return awaitedType

      case "binary_expression":
        return this.inferFromBinaryExpression(node)

      case "ternary_expression":
      case "conditional_expression":
        // Type is union of consequence and alternative
        const consequence = node.childForFieldName("consequence")
        const alternative = node.childForFieldName("alternative")
        if (consequence && alternative) {
          const t1 = this.inferFromInitializer(consequence)
          const t2 = this.inferFromInitializer(alternative)
          if (t1.type === t2.type) {
            return t1
          }
          return {
            type: `${t1.type} | ${t2.type}`,
            isOptional: false,
            isNullable: false,
            isArray: false,
            source: "inferred",
          }
        }
        return {
          type: "unknown",
          isOptional: false,
          isNullable: false,
          isArray: false,
          source: "unknown",
        }

      case "regex":
        return {
          type: "RegExp",
          isOptional: false,
          isNullable: false,
          isArray: false,
          source: "inferred",
        }

      case "as_expression":
        // Type assertion, use the asserted type
        const typeNode = node.childForFieldName("type")
        if (typeNode) {
          return this.parseTypeAnnotation(typeNode)
        }
        break

      case "identifier":
      case "member_expression":
        // Would need symbol table lookup for accurate inference
        return {
          type: "unknown",
          isOptional: false,
          isNullable: false,
          isArray: false,
          source: "unknown",
        }
    }

    return {
      type: "unknown",
      isOptional: false,
      isNullable: false,
      isArray: false,
      source: "unknown",
    }
  }

  private findTypeAnnotation(node: Node): Node | null {
    // Look for type_annotation child
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child && child.type === "type_annotation") {
        // Return the actual type node inside the annotation
        return child.namedChild(0) || child
      }
    }

    // Also check for return type in function declarations
    const returnType = node.childForFieldName("return_type")
    if (returnType) {
      return returnType.namedChild(0) || returnType
    }

    return null
  }

  private findInitializer(node: Node): Node | null {
    // Walk children looking for initializer patterns
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (!child) continue

      // Skip type annotations and identifiers
      if (child.type === "type_annotation" || child.type === "identifier")
        continue

      // Look for values after = sign
      if (
        node.type === "variable_declarator" ||
        node.type === "property_signature" ||
        node.type === "public_field_definition"
      ) {
        // The value is usually the last named child that's not a type
        if (
          i === node.namedChildCount - 1 &&
          child.type !== "type_annotation"
        ) {
          return child
        }
      }
    }

    return null
  }

  private parseTypeAnnotation(typeNode: Node): TypeInfo {
    const text = typeNode.text

    // Check for optional marker
    let isOptional = typeNode.type === "optional_type"
    let isNullable = false
    let isArray = typeNode.type === "array_type"

    const stack = [typeNode]
    while (stack.length > 0) {
      const n = stack.pop()!
      if (n.type === "optional_type") isOptional = true
      if (n.type === "array_type") isArray = true
      if (
        n.type === "null" ||
        n.type === "undefined" ||
        n.text === "null" ||
        n.text === "undefined"
      )
        isNullable = true
      for (let i = 0; i < n.namedChildCount; i++) {
        const child = n.namedChild(i)
        if (child) stack.push(child)
      }
    }

    // Extract generic args if present
    let genericArgs: string[] | undefined
    if (typeNode.type === "generic_type") {
      const typeArgs = typeNode.childForFieldName("type_arguments")
      if (typeArgs) {
        genericArgs = []
        for (let i = 0; i < typeArgs.namedChildCount; i++) {
          const arg = typeArgs.namedChild(i)
          if (arg) genericArgs.push(arg.text)
        }
      }
    }

    return {
      type: stripTrailingQuestion(text).trim(),
      isOptional,
      isNullable,
      isArray,
      genericArgs,
      source: "explicit",
    }
  }

  private inferArrayElementType(arrayNode: Node): string {
    if (arrayNode.namedChildCount === 0) return "unknown"

    const firstElement = arrayNode.namedChild(0)
    if (firstElement) {
      const elementType = this.inferFromInitializer(firstElement)
      return elementType.type
    }

    return "unknown"
  }

  public inferFunctionReturnType(funcNode: Node): string {
    // Look for explicit return type
    const returnType = funcNode.childForFieldName("return_type")
    if (returnType) {
      return stripLeadingColon(returnType.text)
    }

    // Try to infer from return statements
    const returns = this.findReturnStatements(funcNode)
    if (returns.length > 0) {
      const types = mapItems(returns, (r) => {
        const arg = r.namedChild(0)
        if (arg) {
          // T3 wave: `return x` where x is a declared parameter reads the
          // parameter's type annotation — otherwise every identifier return
          // degrades to unknown even with full annotations present.
          if (arg.type === "identifier") {
            const paramType = this.findParameterType(funcNode, arg.text)
            if (paramType) return paramType
          }
          return this.inferFromInitializer(arg).type
        }
        return "void"
      })

      const uniqueTypes = [...new Set(types)]
      if (uniqueTypes.length === 1) {
        return uniqueTypes[0]
      }
      return uniqueTypes.join(" | ")
    }

    return "void"
  }

  private findParameterType(funcNode: Node, name: string): string | undefined {
    // `formal_parameters` is a node TYPE, not a field: that second read could
    // never resolve. The positional fallback keeps the original intent for any
    // shape that carries an unnamed parameter list.
    const params =
      funcNode.childForFieldName("parameters") ||
      funcNode.namedChildren.find(
        (c: Node | null) => c?.type === "formal_parameters",
      )
    if (!params) return undefined
    for (let i = 0; i < params.namedChildCount; i++) {
      const p = params.namedChild(i)
      if (!p) continue
      const nm =
        p.childForFieldName("pattern") ||
        p.childForFieldName("name") ||
        p.namedChild(0)
      const matches =
        !!nm && (nm.type === "identifier" ? nm.text === name : nm.text === name)
      if (!matches) continue
      const t = p.childForFieldName("type")
      if (t) return stripLeadingColon(t.text)
      for (let j = 0; j < p.namedChildCount; j++) {
        const c = p.namedChild(j)
        if (c && c.type === "type_annotation") return stripLeadingColon(c.text)
      }
      return undefined
    }
    return undefined
  }

  private findReturnStatements(node: Node): Node[] {
    const returns: Node[] = []

    const traverse = (n: Node) => {
      if (n.type === "return_statement") {
        returns.push(n)
      }
      // Don't descend into nested functions
      if (
        n.type !== "arrow_function" &&
        n.type !== "function_declaration" &&
        n.type !== "function_expression"
      ) {
        for (let i = 0; i < n.namedChildCount; i++) {
          const child = n.namedChild(i)
          if (child) traverse(child)
        }
      }
    }

    // Start from function body
    const body = node.childForFieldName("body")
    if (body) {
      for (let i = 0; i < body.namedChildCount; i++) {
        const child = body.namedChild(i)
        if (child) traverse(child)
      }
    }

    return returns
  }

  private inferFromCallExpression(node: Node): TypeInfo {
    const callee = node.namedChild(0)
    if (!callee)
      return {
        type: "unknown",
        isOptional: false,
        isNullable: false,
        isArray: false,
        source: "unknown",
      }

    const calleeName = callee.text

    // Common known function return types
    const knownReturns: Record<string, string> = {
      parseInt: "number",
      parseFloat: "number",
      String: "string",
      Number: "number",
      Boolean: "boolean",
      Array: "unknown[]",
      "Object.keys": "string[]",
      "Object.values": "unknown[]",
      "Object.entries": "[string, unknown][]",
      "JSON.parse": "any",
      "JSON.stringify": "string",
      "Array.from": "unknown[]",
      "Array.isArray": "boolean",
      "Math.floor": "number",
      "Math.ceil": "number",
      "Math.round": "number",
      "Math.random": "number",
      "Date.now": "number",
      "Promise.resolve": "Promise<unknown>",
      "Promise.reject": "Promise<never>",
      "Promise.all": "Promise<unknown[]>",
    }

    if (knownReturns[calleeName]) {
      return {
        type: knownReturns[calleeName],
        isOptional: false,
        isNullable: false,
        isArray: false,
        source: "inferred",
      }
    }

    // Check for .map, .filter, .reduce patterns
    if (callee.type === "member_expression") {
      const property = callee.childForFieldName("property")
      if (property) {
        switch (property.text) {
          case "map":
          case "filter":
          case "slice":
          case "concat":
            return {
              type: "unknown[]",
              isOptional: false,
              isNullable: false,
              isArray: true,
              source: "inferred",
            }
          case "find":
            return {
              type: "unknown | undefined",
              isOptional: true,
              isNullable: false,
              isArray: false,
              source: "inferred",
            }
          case "reduce":
            return {
              type: "unknown",
              isOptional: false,
              isNullable: false,
              isArray: false,
              source: "inferred",
            }
          case "join":
            return {
              type: "string",
              isOptional: false,
              isNullable: false,
              isArray: false,
              source: "inferred",
            }
          case "length":
            return {
              type: "number",
              isOptional: false,
              isNullable: false,
              isArray: false,
              source: "inferred",
            }
          case "toString":
            return {
              type: "string",
              isOptional: false,
              isNullable: false,
              isArray: false,
              source: "inferred",
            }
        }
      }
    }

    return {
      type: "unknown",
      isOptional: false,
      isNullable: false,
      isArray: false,
      source: "unknown",
    }
  }

  private inferFromBinaryExpression(node: Node): TypeInfo {
    const operator = node.childForFieldName("operator")?.text

    switch (operator) {
      case "+":
        // Could be string concatenation or number addition
        const left = node.childForFieldName("left")
        const right = node.childForFieldName("right")
        if (left && right) {
          const leftType = this.inferFromInitializer(left)
          const rightType = this.inferFromInitializer(right)
          if (leftType.type === "string" || rightType.type === "string") {
            return {
              type: "string",
              isOptional: false,
              isNullable: false,
              isArray: false,
              source: "inferred",
            }
          }
          if (leftType.type === "number" && rightType.type === "number") {
            return {
              type: "number",
              isOptional: false,
              isNullable: false,
              isArray: false,
              source: "inferred",
            }
          }
        }
        return {
          type: "string | number",
          isOptional: false,
          isNullable: false,
          isArray: false,
          source: "inferred",
        }

      case "-":
      case "*":
      case "/":
      case "%":
      case "**":
      case "<<":
      case ">>":
      case ">>>":
      case "&":
      case "|":
      case "^":
        return {
          type: "number",
          isOptional: false,
          isNullable: false,
          isArray: false,
          source: "inferred",
        }

      case "==":
      case "===":
      case "!=":
      case "!==":
      case "<":
      case ">":
      case "<=":
      case ">=":
      case "&&":
      case "||":
      case "in":
      case "instanceof":
        return {
          type: "boolean",
          isOptional: false,
          isNullable: false,
          isArray: false,
          source: "inferred",
        }

      case "??":
        // Nullish coalescing - type is union of sides
        return {
          type: "unknown",
          isOptional: false,
          isNullable: false,
          isArray: false,
          source: "inferred",
        }
    }

    return {
      type: "unknown",
      isOptional: false,
      isNullable: false,
      isArray: false,
      source: "unknown",
    }
  }
}

// ============================================================================
// FRAMEWORK DETECTION - Deep pattern recognition for popular frameworks
// ============================================================================

interface FrameworkPattern {
  name: string
  type: string
  location: string
  metadata?: Record<string, any>
}

function extractFrameworkPatterns(
  symbols: ASTEngine.UniversalSymbol[],
  content: string,
): FrameworkPattern[] {
  const patterns: FrameworkPattern[] = []

  for (const symbol of symbols) {
    // React Hooks
    if (
      symbol.name.startsWith("use") &&
      symbol.kind === ASTEngine.SymbolKind.Function
    ) {
      const isReactHook =
        symbol.name.length > 3 &&
        symbol.name[3] === symbol.name[3].toUpperCase()
      if (isReactHook) {
        patterns.push({
          name: symbol.name,
          type: "react-hook",
          location: `${symbol.range.startLine}:${symbol.range.startColumn}`,
          metadata: {
            isCustomHook: ![
              "useState",
              "useEffect",
              "useRef",
              "useMemo",
              "useCallback",
              "useContext",
              "useReducer",
              "useLayoutEffect",
            ].includes(symbol.name),
          },
        })
      }
    }

    // React Components - More conservative detection
    // Note: This is heuristic-based and may have false positives
    // Ideal solution would analyze return types for JSX
    if (
      symbol.kind === ASTEngine.SymbolKind.Function ||
      symbol.kind === ASTEngine.SymbolKind.Variable
    ) {
      if (
        symbol.name.length > 0 &&
        symbol.name[0] >= "A" &&
        symbol.name[0] <= "Z" &&
        everyItem(
          symbol.name.split(""),
          (c) =>
            (c >= "A" && c <= "Z") ||
            (c >= "a" && c <= "z") ||
            (c >= "0" && c <= "9"),
        ) &&
        someItems(symbols, (s) => s.name === "React" || s.name === "jsx")
      ) {
        // Only tag as react-component if React context is present
        patterns.push({
          name: symbol.name,
          type: "react-component",
          location: `${symbol.range.startLine}:${symbol.range.startColumn}`,
          metadata: { confidence: 0.7 }, // Lower confidence for heuristic
        })
      }
    }

    // Vue Composition API / Setup
    if (
      symbol.name === "setup" &&
      symbol.kind === ASTEngine.SymbolKind.Function
    ) {
      patterns.push({
        name: symbol.name,
        type: "vue-setup",
        location: `${symbol.range.startLine}:${symbol.range.startColumn}`,
      })
    }

    // NestJS Controllers/Services
    if (symbol.decorators?.includes("Controller")) {
      patterns.push({
        name: symbol.name,
        type: "nestjs-controller",
        location: `${symbol.range.startLine}:${symbol.range.startColumn}`,
      })
    }
    if (symbol.decorators?.includes("Injectable")) {
      patterns.push({
        name: symbol.name,
        type: "nestjs-service",
        location: `${symbol.range.startLine}:${symbol.range.startColumn}`,
      })
    }

    // TypeORM Entities
    if (symbol.decorators?.includes("Entity")) {
      patterns.push({
        name: symbol.name,
        type: "typeorm-entity",
        location: `${symbol.range.startLine}:${symbol.range.startColumn}`,
      })
    }

    // Drizzle Schemas (variables ending with 'Table')
    if (
      symbol.kind === ASTEngine.SymbolKind.Variable &&
      symbol.name.endsWith("Table")
    ) {
      patterns.push({
        name: symbol.name,
        type: "drizzle-table",
        location: `${symbol.range.startLine}:${symbol.range.startColumn}`,
      })
    }

    // Route handlers (NestJS, generic)
    for (const dec of ["Get", "Post", "Put", "Delete", "Patch"]) {
      if (symbol.decorators?.includes(dec)) {
        patterns.push({
          name: symbol.name,
          type: "http-route",
          location: `${symbol.range.startLine}:${symbol.range.startColumn}`,
          metadata: { method: dec.toUpperCase() },
        })
      }
    }

    // Test patterns
    if (
      symbol.name === "describe" ||
      symbol.name === "it" ||
      symbol.name === "test"
    ) {
      patterns.push({
        name: symbol.name,
        type: "test-block",
        location: `${symbol.range.startLine}:${symbol.range.startColumn}`,
      })
    }
    // HTTP Clients (Axios, Fetch, TanStack Query)
    if (
      symbol.name === "fetch" ||
      symbol.name === "axios" ||
      symbol.name === "useQuery" ||
      symbol.name === "useMutation"
    ) {
      patterns.push({
        name: symbol.name,
        type: "http-client",
        location: `${symbol.range.startLine}:${symbol.range.startColumn}`,
      })
    }

    // Solid.js Primitives
    if (
      [
        "createSignal",
        "createMemo",
        "createResource",
        "createStore",
        "createContext",
      ].includes(symbol.name)
    ) {
      patterns.push({
        name: symbol.name,
        type: "solid-primitive",
        location: `${symbol.range.startLine}:${symbol.range.startColumn}`,
      })
    }

    // Qwik Components and Hooks
    if (
      symbol.name.endsWith("$") &&
      (symbol.kind === ASTEngine.SymbolKind.Function ||
        symbol.kind === ASTEngine.SymbolKind.Variable)
    ) {
      patterns.push({
        name: symbol.name,
        type: "qwik-component",
        location: `${symbol.range.startLine}:${symbol.range.startColumn}`,
        metadata: { isQwikOptimized: true },
      })
    }

    // Astro Components (special .astro files, but can have TS/JS logic)
    if (
      symbol.name === "Astro" &&
      symbol.kind === ASTEngine.SymbolKind.Variable
    ) {
      patterns.push({
        name: symbol.name,
        type: "astro-global",
        location: `${symbol.range.startLine}:${symbol.range.startColumn}`,
      })
    }

    // Remix Route Exports
    if (
      [
        "loader",
        "action",
        "meta",
        "links",
        "headers",
        "ErrorBoundary",
      ].includes(symbol.name) &&
      (symbol.kind === ASTEngine.SymbolKind.Function ||
        symbol.kind === ASTEngine.SymbolKind.Variable)
    ) {
      patterns.push({
        name: symbol.name,
        type: "remix-route-export",
        location: `${symbol.range.startLine}:${symbol.range.startColumn}`,
        metadata: { exportType: symbol.name },
      })
    }

    // SvelteKit Route Functions
    if (
      ["load", "actions"].includes(symbol.name) &&
      symbol.kind === ASTEngine.SymbolKind.Function
    ) {
      patterns.push({
        name: symbol.name,
        type: "sveltekit-route",
        location: `${symbol.range.startLine}:${symbol.range.startColumn}`,
      })
    }

    // TanStack Query Hooks - Only specific ones to avoid conflicts
    if (
      [
        "useInfiniteQuery",
        "useQueryClient",
        "useIsFetching",
        "useIsMutating",
      ].includes(symbol.name)
    ) {
      patterns.push({
        name: symbol.name,
        type: "tanstack-query-hook",
        location: `${symbol.range.startLine}:${symbol.range.startColumn}`,
      })
    }

    // Zustand Store Functions - Only detect with proper context
    // Note: Removed overly broad "create" detection to prevent false positives

    // tRPC Procedures
    if (
      ["publicProcedure", "protectedProcedure", "createTRPCRouter"].includes(
        symbol.name,
      )
    ) {
      patterns.push({
        name: symbol.name,
        type: "trpc-procedure",
        location: `${symbol.range.startLine}:${symbol.range.startColumn}`,
      })
    }

    // Vite Environment Detection - Removed invalid symbol-based detection
    // Note: import.meta is not extracted as a variable symbol

    // Modern State Management Patterns - More precise detection
    if (["createSlice", "configureStore"].includes(symbol.name)) {
      patterns.push({
        name: symbol.name,
        type: "state-management",
        location: `${symbol.range.startLine}:${symbol.range.startColumn}`,
        metadata: { library: "redux-toolkit" },
      })
    }
    // Generic state hooks without library attribution to avoid false positives
    if (["useStore", "useSelector", "useDispatch"].includes(symbol.name)) {
      patterns.push({
        name: symbol.name,
        type: "state-management",
        location: `${symbol.range.startLine}:${symbol.range.startColumn}`,
      })
    }

    // Component Library Patterns (Headless UI, Radix, etc.)
    if (
      symbol.decorators
        ? someItems(symbol.decorators, (d) =>
            ["forwardRef", "memo", "lazy", "Suspense"].includes(d),
          )
        : false
    ) {
      patterns.push({
        name: symbol.name,
        type: "component-wrapper",
        location: `${symbol.range.startLine}:${symbol.range.startColumn}`,
        metadata: {
          wrapperType: symbol.decorators
            ? findItem(symbol.decorators, (d) =>
                ["forwardRef", "memo", "lazy"].includes(d),
              )
            : undefined,
        },
      })
    }

    // API Route Patterns (Next.js API routes, Astro endpoints)
    if (
      (symbol.name === "GET" ||
        symbol.name === "POST" ||
        symbol.name === "PUT" ||
        symbol.name === "DELETE" ||
        symbol.name === "PATCH") &&
      symbol.kind === ASTEngine.SymbolKind.Function
    ) {
      patterns.push({
        name: symbol.name,
        type: "api-route-handler",
        location: `${symbol.range.startLine}:${symbol.range.startColumn}`,
        metadata: { httpMethod: symbol.name },
      })
    }
  }

  return patterns
}

// ============================================================================
// THE TYPESCRIPT ANALYZER - Complete implementation
// ============================================================================

/** The syntax-stated receiver facts one file yields, in one walk. `typeMembers` is
 *  typeName -> memberName -> the member's own declared type, so `cfg.worker.run()` can be
 *  typed one hop beyond the root's annotation. */
type ReceiverTypeHint = {
  type: string
  evidence: string
  availableFrom?: number
}
type ReceiverFacts = {
  /**
   * THE RECEIVER'S LOCAL TYPES, **SCOPED**.
   *
   * A name bound in one function is not bound in another, so a FILE-WIDE map is wrong for it: two
   * unrelated functions that each bind `result` (or `client`, or `state`) with DIFFERENT types
   * would make the second binding CONFLICT with the first, and the conflict rule (drop the name)
   * would delete the type for BOTH. MEASURED (whole population, 2026-10-19):
   * gql-federation/composition-js/src/merging/merge.ts binds `result` FOUR times with four
   * different types (`Sources<R>` line 128, `Sources<T>` line 139, `new FieldMergeContext(sources)`
   * line 1691, a template string line 4402). The first two conflict, so `result` was deleted, and
   * the row `result.setOverrideWithUnknownTarget(idx)` (line 1773) carried NO owner — although
   * `result` there is a `new FieldMergeContext(sources)` and `FieldMergeContext` is a class
   * DECLARED IN THE SAME FILE (line 177), which is exactly the `assignment` evidence class.
   *
   * The map is therefore keyed by SCOPE: the scope id is the nearest enclosing function-like
   * node's start index (0 = the module scope), and a lookup walks OUTWARD from the row's own
   * scope, so an inner scope sees an outer binding and a SIBLING scope does not.
   */
  locals: Map<string, ReceiverTypeHint>
  /** THE SCOPE OF EACH LOCAL BINDING — scope id -> name -> the type. A lookup walks OUTWARD from
   *  the row's scope through the enclosing scopes. An EMPTY map means the facts carry no scope
   *  information, and the lookup then falls back to the flat `locals` map. */
  localsByScope: Map<number, Map<string, ReceiverTypeHint | null>>
  /** THE SCOPE TREE — scope id -> the id of the scope that encloses it (0 = the module scope). */
  scopeParent: Map<number, number>
  /** Class declaration offset + instance/static side + field name. */
  classFields: Map<string, ReceiverTypeHint>
  typeMembers: Map<string, Map<string, string>>
  /** D7 RECEIVER-TYPING CLASSES (each is syntax-proven, unit-pinned, and counted in the gate's
   *  owner channel by `metadata.ownerEvidence`): */
  /** C2 DESTRUCTURED ELEMENT TYPES — `const { worker } = cfg` where `cfg` is a typed local/param. */
  /** C3 ARRAY/COLLECTION ELEMENT TYPES — annotation `T[]`/`Array<T>`/`Set<T>`, `new Array<T>()`; the
   *  receiver is `items[0]` (subscript) or a `for (const item of items)` binding. */
  elementTypes: Map<number, Map<string, string>>
  /** C4 GENERIC TYPE-ARGUMENT PROPAGATION — instantiated type args per lexical local (`Box<Widget>`) and
   *  the declared type parameters per class (`Box<T>`), so a member typed `T` resolves to `Widget`. */
  localTypeArgs: Map<number, Map<string, (string | null)[]>>
  typeParams: Map<string, string[]>
  /** C5 FACTORY-RETURN TYPING — lexical binding -> unambiguous annotated return type. */
  returnTypes: Map<number, Map<string, string | null>>
  /** C7 ENUM-MEMBER RECEIVERS — enum name -> member set; a local/field initialised `Status.Active`. */
  enumMembers: Map<string, Set<string>>
  /** C8 CLASS-STATIC RECEIVERS — class name -> member names declared in its body, so `Cls.staticM()`
   *  names an owner only when the class actually declares that member. */
  classMemberNames: Map<string, Set<string>>
  /** NAMESPACE RECEIVERS (TS-R-028) — namespace name -> member names declared in its body, so
   *  `N.f()` names the namespace member `f` only when the namespace declares it. */
  namespaceMemberNames: Map<string, Set<string>>
  /** C11b METHOD RETURN TYPES (TS-A3-004, round 3) — class name -> method name -> the method's
   *  annotated return type leaf, so `this.b().c()` where `b(): A` is typed as `A`. A one-hop
   *  chain whose inner call's return annotation is in this file is the same proof C5 uses for a
   *  top-level factory (`makeWidget().run()`), one receiver kind over. */
  methodReturns: Map<string, Map<string, string>>
}

/**
 * THE SCOPED BINDING LOOKUP — the binding of `name` VISIBLE FROM `scope`.
 *
 * A null entry is a binding whose type is unknown or ambiguous. It
 * stops the outward walk because the binding still shadows outer names.
 */
function lookupLocalInScope(
  facts: Pick<ReceiverFacts, "localsByScope" | "scopeParent">,
  scope: number,
  name: string,
  useIndex?: number,
): ReceiverTypeHint | null | undefined {
  let s: number | null = scope
  const seen = new Set<number>()
  while (s !== null && !seen.has(s)) {
    seen.add(s)
    const byScope = facts.localsByScope.get(s)
    if (byScope?.has(name)) {
      const hint = byScope.get(name)
      return hint?.availableFrom !== undefined &&
        (useIndex === undefined || useIndex < hint.availableFrom)
        ? null
        : hint
    }
    // THE MODULE SCOPE IS THE LAST STOP. A scope whose parent is 0 walks to 0, and 0's own parent
    // is absent — so the walk ends there. The module scope's own bindings (a module-level
    // `const x = new Widget()`) are visible from EVERY scope, and the walk must reach them.
    s = facts.scopeParent.get(s) ?? (s === 0 ? null : 0)
  }
  return undefined
}

/** Auxiliary type facts belong to the same lexical binding as the receiver. */
function lookupReceiverFact<T>(
  facts: Pick<ReceiverFacts, "localsByScope" | "scopeParent">,
  values: Map<number, Map<string, T>>,
  scope: number,
  name: string,
): T | undefined {
  let s: number | null = scope
  const seen = new Set<number>()
  while (s !== null && !seen.has(s)) {
    seen.add(s)
    if (facts.localsByScope.get(s)?.has(name)) return values.get(s)?.get(name)
    s = facts.scopeParent.get(s) ?? (s === 0 ? null : 0)
  }
  return undefined
}

const RECEIVER_FUNCTION_SCOPES = new Set([
  "function_declaration",
  "generator_function_declaration",
  "function_expression",
  "generator_function",
  "arrow_function",
  "method_definition",
  // Signature parameters bind only within that signature, never in its runtime container.
  "function_signature",
  "method_signature",
  "abstract_method_signature",
  "function_type",
  "constructor_type",
  "call_signature",
  "construct_signature",
])
const RECEIVER_BLOCK_SCOPES = new Set([
  "statement_block",
  "catch_clause",
  "for_statement",
  "for_in_statement",
  "switch_body",
])

class TypeScriptAnalysisRunner {
  private currentFile: string = ""
  private content: string = ""
  private scopeManager: ScopeManager
  private moduleResolver: TypeScriptModuleResolver | null = null
  private typeInference: TypeInferenceEngine
  private _pendingReExportImports: ASTEngine.ImportInfo[] = []
  /** Per-FILE imported-binding evidence: local name -> the specifier that binds it, for specifiers
   *  that are NOT project-local (external packages and node builtins). Built from this file's own
   *  import relationships, which is exactly the evidence the arbiter verifies the imported-binding
   *  claim against (`metadata.importedBindings` on the imports edges + `metadata.importedBinding` on
   *  the downstream edge). */
  private _importBindingSpecs: Map<string, string> = new Map()
  /** The project root this file was analysed under (see `findProjectRoot`), used by the imported-binding
   *  claim to decide whether a specifier is project-local (a project-local specifier is NOT claimable:
   *  it names a project module, and the claim would launder a resolvable edge as a binding). */
  private _projectRoot: string = ""
  private _projectPackages: Set<string> = new Set()
  // M49 dup-key ruling (#746): dead spans returned by the Phase-2.5
  // collapse, consumed by the post-walk phantom-edge filter.
  private _dupKeyDeadSpans:
    | {
        name: string
        startRow: number
        endRow: number
        startCol: number
        endCol: number
      }[]
    | null = null
  // Depth of nested function bodies being walked for symbol extraction.
  // Locals/params/lambda-params inside a function body are NOT symbols
  // (C#-family contract); only module/namespace/class-level declarations are.
  private insideFunctionDepth = 0
  /** Callback-bound object-literal binding names (TS-R-050, round 4). The oracle's containment rule
   *  (`typescript-contains.ts` `ctx === "callback"`) treats an object literal bound inside a
   *  CALL-ARGUMENT function body as a container (`it("x", () => { const App = { setup(){} } })` ->
   *  `contains App->setup`), while a plain function-local literal is not (`function f(){ const
   *  App = {...} }` -> no edge). The containment pass needs an owner SYMBOL in `symbols` to emit,
   *  and a callback local is not a symbol (TS-A3-003) — so these names are recorded here and
   *  `addContainmentRelationships` emits their member rows too. Function-local (non-callback)
   *  literals are NOT recorded, so they stay edge-less exactly as the oracle derives. */
  private _callbackBoundObjectOwners: Set<string> = new Set()
  /** Per-FILE facts every payload rule needs, gathered in ONE walk (the walk
   *  the React gate already paid for): JSX presence, a react/preact import, a
   *  solid-js import, and a child_process import. The sink rules need the last
   *  one to tell an imported `exec` from a project's own `exec`, and the solid
   *  flag replaces a whole-file `content.includes("solid-js")` text scan with
   *  an AST fact. */
  /** name -> every symbol declared with that name, in declaration order.
   *  R2b: the relationship passes resolve the enclosing symbol for every
   *  DECLARATION node, and each resolution used to be a linear scan of the
   *  whole symbol array (`findItem`) — O(declarations x symbols) per pass, run
   *  by two passes and by the qualified-calls post-pass. Bucketing by name
   *  keeps the scan inside one bucket, and iterating a bucket in declaration
   *  order preserves `findItem`'s first-match contract exactly, including the
   *  repeated-name case (two classes each declaring `save`). */
  private _symbolIndex: Map<string, ASTEngine.UniversalSymbol[]> | null = null
  private _fileSignals: {
    hasReact: boolean
    importsChildProcess: boolean
    solidJs: boolean
  } = {
    hasReact: false,
    importsChildProcess: false,
    solidJs: false,
  }
  // M3: `qualified_calls` is computed AFTER extraction, not during it. The
  // payload's owner resolution has to see the WHOLE symbol set: a nested
  // `function inner(){}` is pushed to `symbols` only after its enclosing
  // function finishes, so resolving mid-walk could not find it and the
  // callback's calls were charged to the outer symbol. The relationship passes
  // have always run after extraction for the same reason; this payload now
  // does too (the javascript twin likewise computes it in a later phase).
  private _pendingQualifiedCalls: Array<{
    symbol: ASTEngine.UniversalSymbol
    node: Node
  }> = []

  constructor(private readonly language: "typescript" | "tsx" = "typescript") {
    this.scopeManager = new ScopeManager()
    this.typeInference = new TypeInferenceEngine()
  }

  /** Delegates to the module-level `extractTypeParametersOf` (one
   *  implementation, one place the generic-parameter contract can change). */
  /**
   * THE PROJECT-INDEX PASS — the analyzer side of the `complete === true` capability.
   *
   * FAIL-CLOSED BY CONSTRUCTION: with no `context.projectIndex`, or any `complete !== true`, or a
   * payload that predates `symbolCounts`/`modules`, this returns before touching an edge. Every
   * sampled / index-less run is therefore byte-identical to the behaviour before this method
   * existed — that is the contract the wiring states (`ProjectIndex.complete`, "a reader must test
   * `=== true`, never truthiness").
   *
   * TWO OPERATIONS, and their difference is the difference between a resolution and a claim.
   *
   *   · RESOLUTION — an `imports` edge written `module:name` where the SPECIFIER is the project's
   *     own module space (a relative/absolute path, or a package the project's own
   *     `package.json` `workspaces` list declares) and the index says the name is declared
   *     EXACTLY ONCE project-wide. Re-spelling to the bare name gives the resolver a target it can
   *     join (`_res_name.cnt = 1`, production's own strategy). The "exactly once" test is the
   *     difference between a resolution and a gamble and it is what `symbolCounts` exists for: the
   *     first version of this pass tested `symbolNames.has()` and therefore re-spelled an
   *     external-package item that merely SHARED a name with a project class — the measured
   *     false-binding class (432 ts + 276 js external items) — and could not tell one declaration
   *     from two.
   *
   *   · CLAIM — an `imports` edge whose module is NOT in the project's module space names something
   *     outside it. The claim is `externalReason: "module-namespace"` + `externalSpecifier`, which
   *     the gate verifies against the project's own module space and can never REFUTE (it degrades
   *     to unverified), so it cannot launder a project-module import: a module root the project
   *     publishes is refused HERE as well (`projectIndexModuleShadowed`) rather than claimed.
   *     The same claim is then attached to every other edge whose target — or whose receiver ROOT
   *     — is a binding imported from that external module: `computed(…)` imported from `vue`,
   *     `path.join(…)` from `node:path`, a type mention of `Ref` from `vue`. A claim is not a
   *     resolution and nothing here reports it as one.
   *
   * WHAT IS DELIBERATELY NOT CLAIMED: a bare name is never claimed merely because the index does
   * not list it. `symbolNames` under `TYPESCRIPT_DECLARATION_SPEC` covers declared TYPES and their
   * MEMBERS; a free function or a module-scope binding is not in it, so absence from the index is
   * not evidence of externality. The earlier version of this pass did exactly that for `calls`
   * (one measured claim candidate was `h`, the most frequent callee in the sample) and a claim on
   * a local function's name would be a false statement about another file.
   */
  private applyProjectIndexClaims(
    relationships: ASTEngine.UniversalRelationship[],
    context?: ASTEngine.AnalyzeContext,
  ): void {
    const index = context?.projectIndex
    if (index?.complete !== true) return
    const counts: Map<string, number> | undefined = (index as any).symbolCounts
    const modules: Set<string> | undefined = (index as any).modules
    if (!counts || !modules) return
    const projectRoot =
      String((context as any)?.projectRoot ?? "") ||
      this.findProjectRoot(this.currentFile)
    const projectPackages = this.projectPackageNames(projectRoot)

    /** "the project declares this name exactly once" — the resolver's own binding precondition. */
    const declaredOnce = (name: string) => counts.get(name) === 1
    /** Local binding -> the EXTERNAL module it is imported from. Built by pass 1, read by pass 2. */
    const externalBindings = new Map<string, string>()
    /**
     * THE DOWNSTREAM CLAIM (calls/uses/references/instantiates/… whose target is a binding imported
     * from an external module). It is deliberately NOT a `module-namespace` claim: that kind is
     * verified by looking the module's ROOT up in the project's module-name space, and a project
     * DIRECTORY can share a bare package's spelling (`packages/utils/__tests__/vue/…` makes "vue" a
     * project module name) — measured on element-plus: 3,134 calls claims became `ext?` for that
     * reason alone. The claim that IS checkable here is the bare-name one: the target names
     * something the COMPLETE project index does not declare, and the edge's own metadata says which
     * external module the binding came from. The arbiter verifies a bare name against its key space
     * and never refuses to look at it.
     */
    const claimExternalBinding = (md: Record<string, any>, module: string) => {
      if (md.isExternalTarget === true) return
      md.isExternalTarget = true
      md.externalReason = "imported-from-external-module"
      md.externalSpecifier = module
      md.externalProof = `ProjectIndex.complete === true; the binding is imported from ${JSON.stringify(module)}, which is outside the project's own package/module space`
    }
    const claimModuleNamespace = (md: Record<string, any>, module: string) => {
      if (md.isExternalTarget === true) return
      md.isExternalTarget = true
      // The gate's module-path claim kind is selected by THIS reason string; its verification is
      // the project's module space (`projectModuleNames`), never the symbol table, so the claim is
      // checkable and stays separate from `resolved`. The evidence travels on the edge: a claim
      // without its citation is prose.
      md.externalReason = "module-namespace"
      md.externalSpecifier = module
      md.externalProof = `ProjectIndex.complete === true; the project's own module space and package manifests do not declare ${JSON.stringify(module)}`
    }

    // ── PASS 1: imports ────────────────────────────────────────────────────────────────────────
    for (const rel of relationships as any[]) {
      if (String(rel?.type) !== "imports") continue
      const md: Record<string, any> = (rel.metadata ??= {})
      // A whole-module binding (`:*`) has no item to join and is already clean in the gate's
      // binding column; a relative import already publishes the bare item (see
      // `extractImportRelationships`), so only `module:item` spellings reach the branches below.
      if (md.localBinding === true) continue
      const target = String(rel.target ?? "")
      const at = target.lastIndexOf(":")
      if (at <= 0 || at === target.length - 1) continue
      const module = target.slice(0, at)
      const item = target.slice(at + 1).trim()
      if (!isPlainIdentifier(item)) continue
      if (this.isProjectLocalSpecifier(module, projectPackages)) {
        // A PROJECT-LOCAL ROW IS NOT EXTERNAL (TS-A5-003), whatever resolution outcome follows.
        // The emission-time `isExternalItem` rule stamps every bare specifier `isExternalTarget:
        // true`; when the project index proves the specifier is the project's OWN workspace
        // package, that claim is stale. Clear it in all three branches — resolved, ambiguous,
        // and item-not-declared — so no project-local row carries an external claim beside its
        // project-index outcome.
        const clearStaleExternal = () => {
          if (md.isExternalTarget === true) {
            delete md.isExternalTarget
            if (md.externalReason !== undefined) delete md.externalReason
            if (md.externalSpecifier !== undefined) delete md.externalSpecifier
            if (md.externalProof !== undefined) delete md.externalProof
            if (md.isStdlib !== undefined) delete md.isStdlib
          }
        }
        if (declaredOnce(item)) {
          // RESOLUTION: a name the resolver can join, and only under the "exactly once" rule.
          rel.target = item
          md.resolvedViaProjectIndex = true
          md.projectIndexEvidence = `project-local module; symbolCounts[${JSON.stringify(item)}] === 1`
          clearStaleExternal()
        } else if ((counts.get(item) ?? 0) > 1) {
          // The project declares the name more than once: re-spelling would pick a stranger, so
          // the binding spelling stays and the ambiguity is recorded rather than gambled.
          md.projectIndexAmbiguous = true
          clearStaleExternal()
        } else {
          // The module is the project's, the name is not in the index. NOT a claim: an index
          // whose spec does not record this kind of declaration cannot prove externality.
          md.projectIndexItemNotDeclared = true
          clearStaleExternal()
        }
        continue
      }
      // ── EXTERNAL MODULE: module-path claim, with the project's own module space as the check ──
      const root = firstPathSegment(stripNodePrefix(module))
      if (root !== "" && modules.has(root)) {
        // The project publishes a module with this root; the claim would be refused as
        // unverifiable by the arbiter, and staking it would be a statement about the project that
        // its own index contradicts. Recorded, left unresolved.
        md.projectIndexModuleShadowed = root
        continue
      }
      claimModuleNamespace(md, module)
      externalBindings.set(item, module)
      if (typeof md.alias === "string" && md.alias.length > 0)
        externalBindings.set(String(md.alias), module)
    }

    // ── PASS 2: edges whose target (or receiver root) is a binding imported from an external module ──
    if (externalBindings.size === 0) return
    for (const rel of relationships as any[]) {
      const type = String(rel?.type ?? "")
      if (type === "imports") continue
      const md: Record<string, any> = (rel.metadata ??= {})
      if (
        md.isExternalTarget === true ||
        md.localBinding === true ||
        md.importedBinding !== undefined
      )
        continue
      const target = String(rel.target ?? "")
      if (target.length === 0) continue
      let module = externalBindings.get(target)
      if (module === undefined) {
        // A MEMBER of an imported binding: `path.join(…)`, `lodash.map(…)`, `defaults.foo`. The
        // receiver ROOT is the binding; the member belongs to the external module's export.
        const callee = String(md.calleeExpression ?? "")
        const dot = callee.indexOf(".")
        if (dot > 0) {
          const receiver = callee.slice(0, dot)
          if (isPlainIdentifier(receiver))
            module = externalBindings.get(receiver)
          if (module !== undefined) md.externalReceiver = receiver
        }
      }
      if (module === undefined) continue
      claimExternalBinding(md, module)
    }
  }

  /** package.json `name`s of the project and of every workspace member it declares. Cached per
   *  project root: one read per repo per process, not one per file. A read failure contributes
   *  nothing, which is fail-closed — an unknown package set claims nothing. */
  private static projectPackageCache = new Map<string, Set<string>>()
  private projectPackageNames(projectRoot: string): Set<string> {
    if (!projectRoot) return new Set()
    const cached = TypeScriptAnalysisRunner.projectPackageCache.get(projectRoot)
    if (cached !== undefined) return cached
    const names = new Set<string>()
    const readManifest = (manifest: string): any => {
      try {
        const j = JSON.parse(fs.readFileSync(manifest, "utf8"))
        if (typeof j?.name === "string" && j.name.length > 0) names.add(j.name)
        return j
      } catch {
        return null
      }
    }
    const rootPkg = readManifest(path.join(projectRoot, "package.json"))
    const workspaces: string[] = Array.isArray(rootPkg?.workspaces)
      ? rootPkg.workspaces.filter((w: any) => typeof w === "string")
      : Array.isArray(rootPkg?.workspaces?.packages)
        ? rootPkg.workspaces.packages.filter((w: any) => typeof w === "string")
        : []
    for (const pattern of workspaces) {
      const star = pattern.indexOf("*")
      if (star > 0) {
        // `packages/*` — one level, which is what npm/yarn/pnpm workspaces expand for the
        // `*` form. A deeper pattern contributes nothing rather than being guessed at.
        const dir = path.join(
          projectRoot,
          pattern.slice(0, pattern.lastIndexOf("/")),
        )
        try {
          for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            if (entry.isDirectory())
              readManifest(path.join(dir, entry.name, "package.json"))
          }
        } catch {
          /* an unreadable workspace directory is not evidence */
        }
      } else if (pattern.length > 0) {
        readManifest(path.join(projectRoot, pattern, "package.json"))
      }
    }
    // CLIMB TO THE WORKSPACE ROOT (TS-A5-003, round 5). `findProjectRoot(currentFile)` stops
    // at the NEAREST package.json, which in a monorepo is the member package dir
    // (`packages/hooks/package.json` — no `workspaces` field), so the read above saw ZERO
    // workspace members and `isProjectLocalSpecifier` claimed every `@element-plus/*` import
    // external. MEASURED on element-plus: 1,243 declared-external-import rows named the
    // project's OWN packages (@element-plus/utils 647, element-plus 341, @element-plus/hooks
    // 235, …). Walk UP to the nearest ancestor whose manifest (or pnpm-workspace.yaml)
    // declares the workspace and merge its members — `loadWorkspacePackages` reads both
    // spellings and caches by root. The member's own package.json was already added above.
    let wsRoot: string | null = null
    let dir = path.dirname(projectRoot)
    while (dir !== path.dirname(dir)) {
      let declaresWorkspace = false
      try {
        if (fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) declaresWorkspace = true
      } catch {
        /* unreadable is not evidence */
      }
      if (!declaresWorkspace) {
        try {
          const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"))
          const ws = pkg?.workspaces
          if (Array.isArray(ws) || Array.isArray(ws?.packages)) declaresWorkspace = true
        } catch {
          /* no/unreadable manifest at this level */
        }
      }
      if (declaresWorkspace) {
        wsRoot = dir
        break
      }
      dir = path.dirname(dir)
    }
    if (wsRoot) {
      try {
        for (const m of loadWorkspacePackages(wsRoot)) {
          if (m.name.length > 0) names.add(m.name)
        }
      } catch {
        /* an unreadable workspace declaration contributes nothing (fail-closed) */
      }
    }
    TypeScriptAnalysisRunner.projectPackageCache.set(projectRoot, names)
    return names
  }

  /** Is this import specifier the PROJECT's own module? Relative/absolute by path algebra;
   *  a bare specifier only when the project's own manifests declare that package (a workspace
   *  member). Node built-ins are never the project's. */
  private isProjectLocalSpecifier(
    specifier: string,
    projectPackages: Set<string>,
  ): boolean {
    if (specifier.startsWith(".") || specifier.startsWith("/")) return true
    const bare = stripNodePrefix(specifier)
    if (isBuiltinModule(bare)) return false
    const segs = bare.split("/")
    const pkg = bare.startsWith("@")
      ? segs.slice(0, 2).join("/")
      : (segs[0] ?? "")
    return pkg.length > 0 && projectPackages.has(pkg)
  }

  private extractTypeParameters(node: Node): string[] {
    return extractTypeParametersOf(node)
  }

  analyze(
    rootNode: Node,
    content: string,
    filePath: string,
    context?: ASTEngine.AnalyzeContext,
  ): ASTEngine.ParseResult & { metadata: Partial<ASTEngine.FileMetadata> } {
    // Reset state for new analysis
    this.currentFile = filePath
    this.content = content
    this.scopeManager.reset()
    this._symbolIndex = null

    // Initialize module resolver with project root
    const projectRoot = this.findProjectRoot(filePath)
    this.moduleResolver = new TypeScriptModuleResolver(projectRoot)
    // THE BINDING CLAIMS' project facts: which package names this project declares (a workspace
    // package specifier is project-local, so its imports are not claimable as external bindings).
    // `projectPackageNames` is cached per project root, so this is one read per repo per process.
    this._projectRoot = projectRoot
    this._projectPackages = this.projectPackageNames(projectRoot)
    this._importBindingSpecs = new Map()

    // PERF: one pre-pass so `inDecoratorPosition` can answer `false` without an
    // ancestor walk per node. See that method for the measurement — this lane read
    // `.type` 133.7 times per node before it, the worst ratio in the corpus.
    this.hasAnyDecoratorNode = treeContainsNodeType(rootNode, "decorator")

    const symbols: ASTEngine.UniversalSymbol[] = []
    const relationships: ASTEngine.UniversalRelationship[] = []
    const imports: ASTEngine.ImportInfo[] = []
    const exports: ASTEngine.ExportInfo[] = []
    const errors: ASTEngine.ParseError[] = []

    // ========================================================================
    // STAGE 3: RESILIENT PARSING & ERROR NODE BYPASS
    // ========================================================================
    if (rootNode.hasError) {
      const collectErrors = (node: Node) => {
        if (node.type === "ERROR" || node.type === "MISSING") {
          // W1: `endPosition.row + 1` is one past the last line when the node ends at the START
          // of the row after its final token — which is exactly what a whole-document node does in
          // a file whose last line is terminated. A symbol ending at the start of line L does not
          // occupy L, so the end is clamped by one. Measured: every such file stored its `module`
          // symbol as `1-<line_count + 1>`, breaking the invariant `line_end <= file.line_count`.
          const endRow = node.endPosition.row + 1
          const endsAtLineStart = node.endPosition.column === 0 && endRow > 1
          const endLine = endsAtLineStart ? endRow - 1 : endRow
          errors.push({
            message: `Syntax ${node.type} detected. The Brain Engine is bypassing this broken node.`,
            range: {
              startLine: node.startPosition.row + 1,
              startColumn: node.startPosition.column + 1,
              endLine,
              endColumn: node.endPosition.column + 1,
              startIndex: node.startIndex,
              endIndex: node.endIndex,
            },
            severity: `warning`,
          })
        }
        for (let i = 0; i < node.childCount; i++) {
          const child = node.child(i)
          if (child) collectErrors(child)
        }
      }
      collectErrors(rootNode)
    }

    // T1 (review wave): the Rules-of-Hooks check only means something in a
    // React file — in Vue/Svelte/Node codebases every `use*` util warned as
    // a parse error. Gate on a React signal (react import or JSX); the
    // SolidJS exclusion stays (different hook rules entirely).
    // R2c: ONE walk for imports AND the per-file signals, run BEFORE symbol
    // extraction. This scan used to be a second full traversal sitting next to
    // the imports walk, and it had to sit here (before the symbol passes)
    // because the taint sink rule reads `importsChildProcess` while building
    // payloads. The resolution is ordering, not a provisional list: the imports
    // walk is a pure tree read that needs no symbols, so running it first hands
    // the signals to everything downstream and the extra traversal is gone.
    // `imports` keeps the same content and the same order — the same walk over
    // the same tree — and the exports pass, which does need symbols, stays put.
    this._fileSignals = {
      hasReact: false,
      importsChildProcess: false,
      solidJs: false,
    }
    this.scanImportsAndFileSignals(rootNode, imports)
    if (this._fileSignals.hasReact && !this._fileSignals.solidJs) {
      errors.push(...this.detectReactHookAntiPatterns(rootNode))
    }

    // ONE module name, computed once, by the one function that owns the rule.
    //
    // This line used to be a second, independent `path.basename(filePath,
    // path.extname(filePath))`, which made the module name an answer with two
    // derivations that agreed on every ordinary file and disagreed on a
    // declaration file: `moduleLeafName()` (fixed 2026-10-05, VERIFY_TS10) said
    // `env`, this one still said `env.d`. The mutation run caught it — an
    // over-stripping mutant of `moduleLeafName()` passed the control fixture
    // precisely because this site was still answering correctly, which is the
    // shape a duplicated rule takes: one lane's fix, half applied, and a green
    // suite over the half that was not the one the edges come from.
    //
    // It matters beyond tidiness: this name is the MODULE SCOPE, so it is the
    // prefix of every `qualifiedName` in the file and the `scope` a symbol
    // carries. Two spellings of one module means a declaration file's symbols
    // were scoped `env.d.*` while its import and export edges were sourced from
    // `env`, and nothing joins those.
    this.scopeManager.pushScope(
      ScopeKind.Module,
      this.moduleLeafName(),
      rootNode,
    )

    // PHASE 1: Inject phantom symbols for better resolution
    // PHANTOM INJECTION REMOVED (Phase 3): fake this/constructor/globals polluted indexes.

    // PHASE 2: Extract all symbols with proper scoping. Statement-level FUNCTION OVERLOAD GROUPS
    // are pre-scanned first so only the implementation (or the last signature, in a .d.ts) is
    // extracted — the same last-wins rule the class member path already applies (TS-A2-003).
    this._overloadSignaturesToSkip = new Set(
      [...this.collectStatementOverloadGroups(rootNode).keys()],
    )
    this._callbackBoundObjectOwners = new Set()
    this.extractSymbols(rootNode, symbols)

    // PHASE 2.5 (M49 dup-key ruling, Option A — #746): object-literal
    // members collapse last-wins (family contract with the JS analyzer).
    // Runs before the symbol-map build and every relationship phase so
    // exports/calls/contains all derive from the collapsed array.
    // ONE call: this ran the full-tree collapse TWICE per file and threw the
    // first result away — a whole redundant walk, and two equally authoritative
    // looking answers to "which one is the dead-span list?". The pass is
    // tree-derived, so the second call also re-derived the same spans to splice
    // symbols the first call had already spliced.
    this._dupKeyDeadSpans = this.collapseDuplicateObjectMembers(
      rootNode,
      symbols,
    )

    // R2b: the name index every later resolution reads. Built HERE because it
    // must describe the post-collapse symbol set, and before the first reader
    // (the qualified-calls post-pass below).
    const byName = new Map<string, ASTEngine.UniversalSymbol[]>()
    for (const sym of symbols) {
      const bucket = byName.get(sym.name)
      if (bucket) bucket.push(sym)
      else byName.set(sym.name, [sym])
    }
    this._symbolIndex = byName

    // M3: fill `qualified_calls` now, with the complete symbol table in hand
    // (see the _pendingQualifiedCalls note). ONE map shared by every symbol's
    // walk, keyed by the SYMBOL (never by name — two classes may each declare
    // `save`), because a call inside a nested function or a callback is
    // charged to the symbol that owns it, not to the symbol whose body the
    // walk started from. That is the javascript twin's `bySource` contract
    // (real-javascript-analyzer.ts:1005 reads the payload out of the map).
    // A symbol the dup-key collapse removed is skipped — its payload died
    // with it.
    //
    // MEMBERSHIP IS A SET, NOT A SCAN (2026-12-30). This was
    // `symbols.indexOf(pending.symbol) === -1`, and there is ONE pending entry per
    // function, method, constructor and arrow/function-valued declarator
    // (`_pendingQualifiedCalls.push` at four sites), so the pass cost
    // O(symbols x pendings) reference comparisons — tens of millions on a 5k-symbol
    // file. The membership QUESTION is unchanged: this is the same object-identity
    // test, answered in O(1).
    const liveSymbols = new Set<ASTEngine.UniversalSymbol>(symbols)
    const qcByOwner = new Map<ASTEngine.UniversalSymbol, string[]>()
    for (const pending of this._pendingQualifiedCalls) {
      if (!liveSymbols.has(pending.symbol)) continue
      this.extractQualifiedCalls(
        pending.node,
        pending.symbol,
        symbols,
        qcByOwner,
      )
    }
    for (const pending of this._pendingQualifiedCalls) {
      const list = qcByOwner.get(pending.symbol)
      if (list && list.length > 0)
        pending.symbol.qualified_calls = [...new Set(list)]
    }
    this._pendingQualifiedCalls = []

    // NO EMPTY-NAME SYMBOL MAY LEAVE THIS ANALYZER (2026-11-18, belt and braces after the
    // `accessor:` MISSING-token recovery). An empty identity becomes an unbindable edge; this
    // filter makes that class impossible even if a future extractor forgets its own guard.
    for (let i = symbols.length - 1; i >= 0; i--) {
      if (String(symbols[i]?.name ?? "").length === 0) symbols.splice(i, 1)
    }

    // PHASE 3: Extract exports (imports were read before symbol extraction, so
    // the per-file signals were available to the payload rules)
    this._pendingReExportImports = []
    this.extractExports(rootNode, exports, symbols)
    this._overloadSignaturesToSkip = null
    imports.push(...this._pendingReExportImports)
    this._pendingReExportImports = []

    // PHASE 4: Analyze relationships between symbols
    //
    // ONE RECEIVER-TYPE COLLECTION PER FILE (2026-11-17, JS-twin parity). The calls pass used to
    // build this map itself and the uses pass had no access to it at all — which is why every
    // member read was published with NO `metadata.owner` (measured 0 of 606 uses rows on a 200-file
    // stride) while the JavaScript twin had carried owner per chain segment since its audit. The
    // collection is a pure function of the tree, so building it once here and handing it to BOTH
    // walks costs one walk instead of two and is what makes a call and a read of the same receiver
    // unable to disagree.
    const receiverFacts = this.collectLocalReceiverTypes(rootNode)
    this.extractRelationships(
      rootNode,
      relationships,
      symbols,
      exports,
      receiverFacts,
      importedValueBindingNames(rootNode),
    )

    // PHASE 5: Add containment relationships
    this.addContainmentRelationships(symbols, relationships)

    // PHASE 6: Detect frameworks and patterns
    const frameworks = detectFrameworks(content, symbols)
    const frameworkPatterns = extractFrameworkPatterns(symbols, content)

    // PHASE 7: Calculate metrics
    // ONE complexity walk feeds BOTH file-level metadata fields: they are the
    // same number by contract (1 + decision points — the M14 family rule), and
    // they used to be produced by two byte-identical implementations, i.e. two
    // full-tree walks per file whose answers could silently drift apart.
    const complexity = this.calculateComplexity(rootNode)
    // ALL lines, not the non-empty ones: `linesOfCode` is a cross-language
    // metric and the same source analyzed as .ts and as .js must not disagree.
    // This analyzer counted non-empty lines while the javascript twin counts
    // every line (`content.split("\n").length`), so one file reported two
    // different LOC values depending on its extension (measured: 6 vs 9 for the
    // same 7-line source with 2 blank lines). Both forms over-count a trailing
    // newline by one — a family-level nit, left alone here on purpose.
    const linesOfCode = content.split("\n").length
    const cyclomaticComplexity = complexity

    // PHASE 8: Code quality assessment
    const codeQuality = this.assessCodeQuality(
      symbols,
      relationships,
      complexity,
      cyclomaticComplexity,
    )

    this.scopeManager.popScope()

    // PHASE 6.5: Declared-type reference graph (M14). Every type_annotation
    // in the file (fields, params, returns, locals, interface members,
    // as-casts, instanceof checks) references its named types. Absent until
    // M14 — the corpus oracle never checked it.
    this.extractDeclaredTypeRefs(rootNode, relationships, symbols)
    // PHASE 6.6: the two constructs the lane's rulings name (M14 round 7).
    //
    // `mixes_in` (R3 — no grammar change): a mixin APPLICATION is a class whose extends-expression
    // is a CALL, `class X extends Mixin(Base) {}`. The discriminator against `extends` is THE SHAPE,
    // not the name: a plain name in the heritage position is inheritance, a call is an application.
    // ⇒ the pass is LIVE and it FIRES (measured 2026-12-30 on `class X extends Mixin(Base) {}`:
    // `extends X -> Mixin` AND `mixes_in X -> Mixin`, the latter at 0.9 with
    // `mixinCalleeShape`/`mixinArgCount`). The earlier note here claimed the population held ZERO
    // such sites and that the pass "adds no row on today's corpus"; docs/analyzers/typescript.md's
    // census reports 2 rows on ITS population, so the two measurements disagree rather than
    // establishing zero. What is not in dispute is that the construct is implemented and exercised:
    // the `mixin-application` fixture goes red without it, which is the property that makes it code
    // and not decoration.
    this.extractMixinApplications(rootNode, relationships)
    // `extends`/`implements` for an ANONYMOUS class EXPRESSION (TS-R-022). The class extractor only
    // runs for a class carrying a name (`class C {}` or a named expression); an anonymous
    // `const A = class extends Base {}` keeps its members (owned by the binding) but loses its
    // heritage edge, while the JS twin emits `extends A -> Base`. The binding name is the source.
    this.extractAnonymousClassExpressionHeritage(rootNode, relationships, symbols)
    // `part_of` (R2 — the grammar is patched by the lane): the triple-slash reference directive.
    //
    // THE PATCHED BUILD IS THE WIRED GRAMMAR (corrected 2026-12-30). This comment used to say the
    // SERVED build lexes the directive as a comment and that the pass "emits NOTHING until the
    // patched build … is the wired grammar". It already is: `wasm/tree-sitter-typescript.wasm`
    // digests to `b75fa34c…`, the exact value in `engine.ts`'s `PATCHED_GRAMMAR_SHA256`, and the
    // grammar produces a `reference_directive` NODE. MEASURED: three directives
    // (`path`/`types`/`lib`) produced three `part_of` rows with `partRole` set and NO error node.
    // The guard in the pass is therefore not a placeholder for a future grammar — it is the
    // ordinary "read the node type" contract, and it protects the tsx build and any stock build
    // that may be served if the digest ever fails to match.
    this.extractReferenceDirectives(rootNode, relationships, filePath)

    // THE FILE-LEVEL TAG PASS (2026-11-17, JS-twin parity; see FILE_LEVEL_SOURCE).
    //
    // It runs LAST, after every emission pass (calls/imports/exports in PHASE 4, the module-level
    // `part_of` rows from reference directives included), because a tag pass that runs before an
    // emitter silently misses that emitter's rows — the reason this block sits here and not beside
    // PHASE 5. Every row whose actor is the MODULE carries the sentinel as its source; this pass
    // declares that fact in the metadata the store reads: `metadata.fileLevel: true` makes
    // `parallel-indexer.ts` record the project-relative path as `source_external` (M60/#910), and
    // `metadata.scopeName` keeps the module leaf the analyzer would have spelled — nothing is
    // discarded, the row simply stops asserting that a FILE PATH FRAGMENT is a symbol. It cannot
    // touch a symbol-sourced row: the test is string identity against a spelling no declaration
    // can carry.
    for (const rel of relationships) {
      if (rel.source !== FILE_LEVEL_SOURCE) continue
      rel.metadata = {
        ...(rel.metadata ?? {}),
        fileLevel: true,
        scopeName: this.moduleLeafName(),
      }
    }

    // DERIV_TS (2026-10-03): ONE mention, ONE label.
    //
    // Two passes read a name written in a TYPE position and they disagree about
    // what to call it. `extractUsageRelationships` publishes `uses` at 0.9 with
    // `isTypeReference`; `extractDeclaredTypeRefs` publishes `references` at 0.95
    // with `relationshipType` (`declared_type`, `return_type`, `type_alias`,
    // `cast_target`, `type_argument`, `instanceof_check`, `satisfies_target`).
    // `extractDeclaredTypeRefs` runs LAST, and its `alreadyPublished` set holds
    // only `references` rows — so it cannot see the `uses` row that is already in
    // the array, and the same (source, target) reached the graph under BOTH labels.
    //
    // Measured on 200 tracked files of microsoft/TypeScript: `references` carried
    // 9,445 type-position rows and `uses` 733, and 733+ (source, target) pairs
    // appeared under both — the probe's row list capped at 200 samples, so 733 is
    // the `uses` side's full count and the OVERLAP is at least that. The zig lane
    // called the same shape a defect on the same grounds ("duplicating the
    // declared-type class that already publishes `references (declared-type)` for
    // the same text"), and this lane's own TSD18/TSD28 rulings established the
    // principle for template reads: one read, one label.
    //
    // The `references` row is the one that survives, for two measured reasons.
    // It is the SUPERSET: `uses` fires only when `symbolNames[typeName]` is set,
    // so 733 of the mentions `references` records were never in `uses` at all, and
    // keeping `uses` would delete 8,712 real rows. And it is the richer row — it
    // carries `relationshipType`, which says WHICH type position the mention is in,
    // and 0.95 rather than 0.9. Nothing is lost but the duplicate.
    //
    // The `uses` label therefore means, from here: a value or member READ in an
    // expression position — a field access, a template interpolation, a JSX tag.
    // `references` means: a mention of a TYPE. docs/analyzers/
    // typescript.md said the opposite for `uses` and was wrong.
    // THE ONE-LABEL RULING, NARROWED TO THE POSITIONS WHOSE FIXTURES PIN IT (2026-10-17, iteration 2).
    // Removing it entirely fixed `type-predicate-and-constraint-refs` and BROKE `usage-references`,
    // whose forbid rows are exactly `uses greet -> User` and `uses main -> User`: a type ANNOTATION
    // is a `references` row alone. The type-predicate and constraint POSITIONS are different — their
    // fixture requires the `uses` row to SURVIVE beside `references`. Same file, two contracts, so
    // the ruling is applied per POSITION instead of per mention: the drop skips a pair whose
    // `references` row was written by one of the labels below.
    this.dropDuplicateTypeMentionLabels(relationships)

    this.classifyEvidenceTier(relationships)

    // M49 dup-key ruling (#746) post-walk half: all relationship phases
    // (calls/uses/contains/references) have run — now drop the phantom
    // edges sourced from collapsed members' dead bodies.
    if (this._dupKeyDeadSpans && this._dupKeyDeadSpans.length > 0) {
      this.filterPhantomDupKeyEdges(relationships, this._dupKeyDeadSpans)
    }
    this._dupKeyDeadSpans = null

    // M60.P1 (#873): ONE row, ONE line base. `line_number` is 1-based
    // (`lineField`, every other analyzer, and the store column), while the
    // `metadata.line` mirror was written as `startPosition.row` at eight call
    // sites — 0-based, and sometimes a different NODE than the one `lineField`
    // stamped. Measured through the production pipeline (script/m14/tmp/
    // probe-metadata-line-base.ts, one file per language from real corpora):
    // typescript 148 of 155 rows off by one and 7 by more, tsx 173 of 179, vue 3
    // of 3 — and ZERO rows on java, kotlin, scala, groovy, cpp, python, js or
    // swift, because only this analyzer writes the mirror. The eight writers now
    // write the 1-based site, and this pass makes the two fields agree BY
    // CONSTRUCTION, so a ninth writer cannot reintroduce a second base by
    // forgetting one of them. It only ever corrects a present number: absence
    // stays absence (the ruled "unknown is a first-class state" contract).
    let baseMismatches = 0
    for (const r of relationships) {
      const meta = r.metadata as { line?: unknown } | undefined
      if (!meta || typeof r.line_number !== "number") continue
      if (typeof meta.line === "number" && meta.line !== r.line_number) {
        meta.line = r.line_number
        baseMismatches++
      }
    }
    // (No logging here: the analyzer is a pure function of the source text, and
    // the count is observable in the payload matrix and in the sweep probe.)
    void baseMismatches

    // THE BINDING CLAIMS (D7 depth round): both attach to rows that already exist.
    //   1. imported-binding EVIDENCE goes on the imports edges first — the arbiter verifies the
    //      downstream claims against it;
    //   2. local bindings are RE-SPELLED to the family binding spelling (this changes a target, so it
    //      runs BEFORE the claim passes, which read the target);
    //   3. the file-local external markers still own their rows (existing accounting must not shrink);
    //   4. imported-binding CLAIMS land only on rows nobody else claimed;
    //   5. the project-index pass runs LAST and skips both binding classes (see its PASS 2 guard).
    void this.publishImportedBindingEvidence(relationships)
    // LAST, AND DELIBERATELY SO. Every phase that can DROP an edge has run
    // (`dropDuplicateTypeMentionLabels`, `filterPhantomDupKeyEdges`), so a marker can only ever
    // land on a row that is actually published — marking earlier would leave claims on rows that
    // no longer exist, which is a claim about nothing. The pass reads this file's own symbols and
    // import edges as its evidence; it changes no target, no source and no line.
    void this.markExternalTargets(relationships, symbols)
    //
    // THE PASS ORDER WAS MEASURED AND THE OLD ORDER WAS WRONG (2026-11-17). The three lines above
    // described the intended order; the CODE ran `applyProjectIndexClaims` BEFORE the binding
    // passes, and because `carriesClaimMarker` makes the binding passes skip a claimed row, the
    // index pass took rows the binding claim would own. `script/m14/ts-claim-class-probe.ts` (1,313
    // files / 91,524 rows, no-index vs --index on the SAME rows) measured the displacement: the
    // index pass claimed 10,019 rows, and the SUPPRESSED binding claim would have said
    // `bindingVerified` for 10,015 of them (3 resolved, 1 bindingRefuted) — 99.96% of the displaced
    // rows were a VERIFIED binding claim being reclassified as an external one, purely because the
    // index was available. That made `bindOK`/`extOK` a function of pass order rather than of
    // evidence, and it contradicted the project-index pass's own header ("stays last and skips both
    // binding classes").
    //
    // THE RULING: the binding claim is the more specific evidence — it cites the file's OWN import
    // edge, while an external claim is answered through the project's symbol key space, where a
    // same-named declaration elsewhere is a decoy the binding claim exists to displace. So the
    // binding passes run FIRST and the project-index pass runs LAST; its PASS 2 guard then skips
    // every row carrying `localBinding`/`importedBinding`, and the index pass keeps only the rows
    // nobody claimed.
    void this.applyLocalBindingSpellings(rootNode, relationships, symbols)
    void this.applyImportedBindingClaims(relationships, symbols)
    // THE PROJECT-INDEX PASS, LAST — it can only run on a COMPLETE index and it is fail-closed, so
    // it is a no-op in every sampled run (see the method's header). It skips the binding classes by
    // its PASS 2 guard; rows no claim owns are the ones it may classify as external.
    void this.applyProjectIndexClaims(relationships, context)

    return {
      language: this.language,
      symbols,
      relationships,
      imports,
      exports,
      errors,
      metadata: {
        complexity,
        linesOfCode,
        cyclomaticComplexity,
        framework: frameworks.length > 0 ? frameworks[0].name : undefined,
        patterns: mapItems(frameworkPatterns, (p) => p.type),
        detectedFrameworks: mapItems(frameworks, (f) => f.name),
        frameworkPatterns,
        architecturalScore: this.calculateArchitecturalScore(
          symbols,
          relationships,
        ),
        codeQuality,
        hasTypeInference: true,
        hasFrameworkIntelligence: true,
        analysisVersion: "3.0.0-infallible-brain",
      },
    }
  }

  // ========================================================================
  // SYMBOL EXTRACTION - Complete TypeScript construct handling
  // ========================================================================

  private extractSymbols(
    rootNode: Node,
    symbols: ASTEngine.UniversalSymbol[],
  ): void {
    const stack: StackEntry[] = [{ node: rootNode }]

    while (stack.length > 0) {
      const entry = stack.pop()!
      if (entry.action) {
        entry.action()
        continue
      }

      const node = entry.node!
      let skipChildren = false

      switch (node.type) {
        case "function_declaration":
        case "generator_function_declaration":
        // A bodyless function DECLARATION is a different node type, and the
        // spec has carried `function_signature` as handled_verified since the
        // lane was declared conformant while the analyzer had no reference to
        // the type at all. It is what `declare function f(): void` parses to,
        // and an ambient module body is nothing but these — so every exported
        // function in a .d.ts was invisible: no symbol, no call edge, no
        // complexity, no api-contract row. The class and interface paths
        // already route `method_signature` and `abstract_method_signature` to
        // their extractors; this is the statement-level counterpart, and the
        // grammar distinction is only the absent body. extractFunction already
        // tolerates that (`if (body)`), and for a signature the api-contract
        // fields are exactly right: it IS a declaration of the API, with no
        // implementation to confuse them.
        case "function_signature":
          skipChildren = this.extractFunction(node, symbols, stack)
          break

        case "class_declaration":
        case "abstract_class_declaration":
          skipChildren = this.extractClass(node, symbols, stack)
          break

        // A NAMED class expression (`const K = class Inner { m(){} }`) is a class
        // DECLARATION named `Inner`: the name is written in the file, it is in
        // scope inside its own body, and `new Inner()` inside that body already
        // resolved to it. There was no `case "class"` at all, so the expression
        // was walked as a bare bag of members and LOST, measurably:
        //   * no `Inner` Class symbol — the class was invisible as a type;
        //   * therefore no `contains` edge either: the member extraction
        //     attributes `m` to owner `Inner`, and addContainmentRelationships
        //     drops an edge whose owner is not a symbol, so a named class
        //     expression contributed NO members to the hierarchy at all, while
        //     the javascript twin emitted a dangling `Inner->m` for the very
        //     same construct;
        //   * and `extends` / `implements` were lost with it, though heritage
        //     is clause structure the generic oracle derives.
        // Anonymous class expressions deliberately keep their existing path:
        // they have no name of their own, so their members belong to the binding
        // that holds the value (`const K = class { m(){} }` -> `K contains m`),
        // which resolves and is reachable.
        case "class":
          skipChildren = this.extractNamedClassExpression(node, symbols, stack)
          break

        case "interface_declaration":
          skipChildren = this.extractInterface(node, symbols, stack)
          break

        case "type_alias_declaration":
          skipChildren = this.extractTypeAlias(node, symbols)
          break

        case "enum_declaration":
          skipChildren = this.extractEnum(node, symbols, stack)
          break

        case "lexical_declaration":
        case "variable_declaration":
          // C#-family contract: variables declared inside a function body are
          // locals — not symbols. Only module/namespace/class-level declarations
          // become symbols (and do not descend into them at function depth).
          // W1 exception (JD18-class, JS parity): a function-body declarator
          // whose value is an OBJECT LITERAL still descends — the object's
          // shorthand methods are their own scopes (probed: class-body-local
          // `const local = { deep() {...} }` -> method:deep + deep -> inside
          // on the JS side; TS must match or the nested calls misattribute to
          // the enclosing method). The declarator symbol is still suppressed
          // (locals stay locals) — only the descent differs.
          if (this.insideFunctionDepth === 0) {
            skipChildren = this.extractVariables(node, symbols, stack)
          } else {
            const w1Descend = (node: Node): boolean => {
              for (let i = 0; i < node.namedChildCount; i++) {
                const d = node.namedChild(i)
                if (!d) continue
                if (d.type !== "variable_declarator") continue
                const v = unwrapValueWrappers(d.childForFieldName("value"))
                if (v && v.type === "object") return true
              }
              return false
            }
            skipChildren = !w1Descend(node)
          }
          break

        case "internal_module":
        case "ambient_declaration":
        case "module":
        case "namespace_declaration":
        case "module_declaration":
          skipChildren = this.extractNamespace(node, symbols, stack)
          break

        case "export_statement":
          for (let i = node.namedChildCount - 1; i >= 0; i--) {
            const child = node.namedChild(i)
            if (child) stack.push({ node: child })
          }
          skipChildren = true
          break

        case "method_definition":
          // W1 (JD18-class, web-family parity with JS): shorthand methods on
          // object literals ARE members. JS emits them at ANY depth (probed:
          // class-body-local `const local = { deep() {...} }` -> method:deep
          // + deep -> inside — the nested object's method is its own scope,
          // never misattributed to the enclosing method). Owner resolution:
          // walk up to the enclosing variable_declarator name; at module
          // level that's the object's binding (util/routes), inside a body
          // it's the local binding. Calls inside the method then attribute
          // to the method symbol itself via the rel-walk resolver.
          skipChildren = this.extractObjectLiteralMethod(node, symbols, stack)
          break

        case "arrow_function":
          break
      }

      if (!skipChildren) {
        // A class — DECLARATION, or an EXPRESSION that carries a name — is
        // fully handled by extractClass, which walks its own body, so the generic
        // descent must not descend into it or every member is extracted TWICE.
        // That exclusion has always covered `class_declaration`; the class
        // EXPRESSION node type was missing from it, which is exactly why R1 had
        // to reach class-expression members through the descent instead. An
        // ANONYMOUS class expression is deliberately NOT excluded: it has no
        // name, so its members belong to the binding that holds the value and
        // the descent is what finds them.
        const classOwnsItsMembers =
          node.type === "class" && !!node.childForFieldName("name")
        if (
          !classOwnsItsMembers &&
          ![
            "class_declaration",
            "abstract_class_declaration",
            "interface_declaration",
            "enum_declaration",
            "internal_module",
            "ambient_declaration",
            "module",
            "namespace_declaration",
            "module_declaration",
          ].includes(node.type)
        ) {
          // A FUNCTION-VALUED EXPRESSION IS A FUNCTION BOUNDARY (TS-A3-003, round 3). The walker
          // reaches an anonymous callback (`run(() => { const hidden = 1 })`), an IIFE, or a
          // function expression passed as an argument — none of them goes through `extractFunction`
          // or `extractVariables`, so `insideFunctionDepth` stayed 0 and their LOCAL declarations
          // were extracted as MODULE-LEVEL symbols: `const hidden = 1` inside `run(() => …)`
          // published a top-level `constant:hidden`, and every other function in the file then
          // "resolved" a reference to it (probe r3-sym-leak3.ts: `usesShared -> shared` against a
          // callback's private `const`, which the JS twin never emits). Depth is bumped for the
          // subtree and restored by a deferred action, the same pattern the named extractors use.
          if (
            node.type === "arrow_function" ||
            node.type === "function_expression" ||
            node.type === "function" ||
            node.type === "generator_function"
          ) {
            this.insideFunctionDepth++
            stack.push({ action: () => this.insideFunctionDepth-- })
          }
          for (let i = node.namedChildCount - 1; i >= 0; i--) {
            const child = node.namedChild(i)
            if (child) stack.push({ node: child })
          }
        }
      }
    }
  }

  private extractFunction(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
    stack: StackEntry[],
  ): boolean {
    const nameNode = node.childForFieldName("name")
    if (!nameNode) return false
    // A SUPERSEDED OVERLOAD SIGNATURE declares no symbol of its own (TS-A2-003): the group's
    // implementation (or its last signature) carries the declaration. Skipping the symbol here also
    // prevents the duplicate `exports (file)->name` row the exports pass would emit per signature.
    if (this._overloadSignaturesToSkip?.has(node.startIndex)) return false
    const name = nameNode.text
    const modifiers = extractModifiersFromNode(node)
    // An ambient declaration carries NO `declare` child of its own: the grammar
    // puts the keyword on a wrapping `ambient_declaration`, verified by ancestry
    // (`function_signature <- ambient_declaration <- [export_statement]`). So
    // `extractModifiersFromNode` cannot see it, and a bodyless declaration would
    // otherwise be indistinguishable from an implementation — which matters now
    // that these symbols exist: there is no body, and nothing to have measured.
    // Same reason `export` is not a child; that one is already covered by
    // isNodeExported, which walks ancestors.
    const isAmbientDeclaration =
      node.type === "function_signature" &&
      node.parent?.type === "ambient_declaration"
    const exportStatus = isNodeExported(node)
    const params = this.extractParameters(node)
    const returnType = this.extractReturnType(node)
    const typeParams = this.extractTypeParameters(node)
    const apiContract = this.extractApiContract(node)
    // ONE complexity walk per symbol: the top-level field and the metadata
    // mirror are the same number by contract, and each call re-walked the whole
    // function subtree.
    const ownComplexity = this.calculateComplexity(node)

    const symbol: ASTEngine.UniversalSymbol = {
      name,
      kind: ASTEngine.SymbolKind.Function,
      range: this.nodeRange(node),
      scope:
        stripTrailingDot(this.scopeManager.buildQualifiedName("")) || undefined,
      visibility: exportStatus.isExported ? "public" : "private",
      isStatic: modifiers.isStatic,
      isAsync: modifiers.isAsync,
      parameters: params,
      returnType,
      // Top-level per family contract: DB ingester reads symbol.complexity
      // (|| 1) for gravity scoring.
      complexity: ownComplexity,
      genericParameters: typeParams.length > 0 ? typeParams : undefined,
      decorators:
        modifiers.decorators.length > 0 ? modifiers.decorators : undefined,
      comments: this.extractComments(node),
      docstring: adjacentDocstring(node),
      qualified_calls: undefined, // M3: filled in the post-extraction pass
      apiContractPath: apiContract.path,
      taintSources: this.extractTaintSources(node),
      taintSinks: this.extractTaintSinks(node),
      ...this.scopeManager.getOwnerInfoForDeclaration(node),
      metadata: {
        apiMethod: apiContract.method,
        isGenerator: node.type === "generator_function_declaration",
        isExported: exportStatus.isExported,
        isDefault: exportStatus.isDefault,
        // `|| isAmbientDeclaration`: a signature wrapped in ambient_declaration
        // IS a declaration even though the keyword is not its own child.
        isDeclare: modifiers.isDeclare || isAmbientDeclaration,
        complexity: ownComplexity,
        decoratorLines:
          modifiers.decoratorLines.length > 0
            ? modifiers.decoratorLines
            : undefined,
      },
    }

    symbols.push(symbol)
    this.scopeManager.registerSymbol(symbol)
    this._pendingQualifiedCalls.push({ symbol, node })

    // Process function body for nested symbols
    this.scopeManager.pushScope(ScopeKind.Function, name, node)
    stack.push({ action: () => this.scopeManager.popScope() })
    const body = node.childForFieldName("body")
    if (body) {
      this.insideFunctionDepth++
      stack.push({ action: () => this.insideFunctionDepth-- })
      stack.push({ node: body })
    }
    return true
  }

  /**
   * A class EXPRESSION that carries a name is a class declaration, and routes to
   * the audited class extractor. An anonymous one keeps the existing path: its
   * members belong to the binding that holds the value, which already resolves.
   */
  private extractNamedClassExpression(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
    stack: StackEntry[],
  ): boolean {
    if (!node.childForFieldName("name")) return false
    return this.extractClass(node, symbols, stack)
  }

  private extractClass(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
    stack: StackEntry[],
  ): boolean {
    const nameNode = node.childForFieldName("name")
    if (!nameNode) return false
    const name = nameNode.text
    let modifiers = extractModifiersFromNode(node)
    const exportStatus = isNodeExported(node)
    // Class decorators live on the wrapping export_statement or as own children.
    // M59 #860: the sibling/export-statement collectors hold the decorator
    // NODES, so the class's decorators are recorded with their own lines.
    for (const d of collectDecoratorsForClass(node)) {
      const n = extractDecoratorName(d)
      if (n) addDecorator(modifiers, n, d.startPosition.row + 1)
    }

    // Extract heritage (extends/implements)
    const heritage = this.extractClassHeritage(node)
    const typeParams = this.extractTypeParameters(node)

    const symbol: ASTEngine.UniversalSymbol = {
      name,
      kind: ASTEngine.SymbolKind.Class,
      range: this.nodeRange(node),
      scope:
        stripTrailingDot(this.scopeManager.buildQualifiedName("")) || undefined,
      visibility: exportStatus.isExported ? "public" : "private",
      isAbstract: modifiers.isAbstract,
      decorators:
        modifiers.decorators.length > 0 ? modifiers.decorators : undefined,
      comments: this.extractComments(node),
      docstring: adjacentDocstring(node),
      genericParameters: typeParams.length > 0 ? typeParams : undefined,
      ...this.scopeManager.getOwnerInfoForDeclaration(node),
      metadata: {
        isExported: exportStatus.isExported,
        isDefault: exportStatus.isDefault,
        isDeclare: modifiers.isDeclare,
        extends: heritage.extends,
        extendsLines: heritage.extendsLines,
        implements: heritage.implements,
        implementsLines: heritage.implementsLines,
        // M60/SDJ-8 (wave 2, symbol columns): THE DIRECT SUPER TYPES, PUBLISHED.
        //
        // `metadata.superTypes` is the field pool-worker copies into
        // `brain_symbol.super_types`, and that column is the ancestry the resolution
        // machinery walks: `member-owner-resolution.ts` builds its ancestor frontier from
        // it (`superTypesById` -> `ancestorsOf`) and `override-retarget.ts` opens with
        // `if (supertypes.size === 0) return out`.
        //
        // TypeScript is 60.6% of this corpus (129,898 of 214,235 symbols) and published
        // this key on ZERO of them: the heritage was EXTRACTED right here — the
        // `extends`/`implements` EDGES were emitted and arrived intact — and then dropped
        // at this emit site, one key short. The column was empty because of a missing key,
        // not a missing parse: measured through the production path, the whole corpus held
        // 12 super_types rows, all of them java/php/python/ruby/kotlin/scala/groovy.
        //
        // The list is the SAME parent list the `extends`/`implements` edges already use,
        // concatenated in source order (extends first, then implements) — one source of
        // truth, published one level lower, which is the java lane's rule. Nothing is
        // invented here and `Object` is never claimed for a class that writes no heritage:
        // omitting the key IS the "no ancestry" fact, and the store writes NULL for it.
        ...(heritage.extends?.length || heritage.implements?.length
          ? { superTypes: [...(heritage.extends ?? []), ...(heritage.implements ?? [])] }
          : {}),
        decoratorLines:
          modifiers.decoratorLines.length > 0
            ? modifiers.decoratorLines
            : undefined,
      },
    }

    symbols.push(symbol)
    this.scopeManager.registerSymbol(symbol)

    // Process class body for methods, properties, constructor
    this.scopeManager.pushScope(ScopeKind.Class, name, node)
    // R10c: the pop must be DEFERRED onto the walk stack, not called here. A
    // member extractor pushes its OWN scope (a method pushes Method, a
    // constructor Constructor) and queues that member's body for later walking,
    // so an eager pop removed the INNERMOST scope — the method's — and the
    // method's own deferred pop then removed the class scope underneath it. The
    // class scope was therefore still on the stack while a method body was walked
    // and already gone by the time the next member was extracted, which is how a
    // function, type alias or interface declared INSIDE a method body came out as
    // a member of the class: `contains K->inner`, measured, and a false edge.
    // The five extractors that already deferred their pop (function, method,
    // constructor, static block, namespace) are the pattern being applied here.
    stack.push({ action: () => this.scopeManager.popScope() })

    const body = node.childForFieldName("body")
    if (body) {
      // Overload dedup (TS allows N declarations + 1 implementation per
      // name): keep the LAST declaration of each name — it carries the body.
      const lastDeclarationOfMethod = new Map<string, number>()
      for (let i = 0; i < body.namedChildCount; i++) {
        const m = body.namedChild(i)
        if (!m) continue
        if (
          m.type === "method_definition" ||
          m.type === "method_signature" ||
          m.type === "abstract_method_signature"
        ) {
          const n = m.childForFieldName("name")?.text
          // constructors included: ctor overload groups previously pushed a
          // DUPLICATE constructor symbol per declaration
          if (n) lastDeclarationOfMethod.set(n, i)
        }
      }
      const seenMethodNames = new Set<string>()
      const seenPropertyNames = new Set<string>()
      for (let i = 0; i < body.namedChildCount; i++) {
        const member = body.namedChild(i)
        if (!member) continue
        // Method/constructor decorators are class_body SIBLINGS immediately
        // preceding the definition — collect them here and pass down.
        const memberDecorators = collectDecoratorsForMember(member, body)

        switch (member.type) {
          case "method_definition":
          case "method_signature":
          case "abstract_method_signature": {
            const memberName = member.childForFieldName("name")?.text
            if (memberName === "constructor") {
              // Last-wins: ctor overload groups previously pushed a duplicate
              // constructor symbol per declaration.
              if (lastDeclarationOfMethod.get("constructor") !== i) break
              this.extractConstructor(member, symbols, stack, memberDecorators)
              break
            }
            // Overload groups (TS allows N declarations + 1 implementation
            // per name): keep ONLY the LAST declaration. First-wins kept the
            // body-less SIGNATURE — complexity 1, no qualified_calls, no
            // taint data — while the relationship walker still emitted
            // body-derived edges sourced from that symbol.
            if (memberName && lastDeclarationOfMethod.get(memberName) !== i) {
              break
            }
            if (memberName) seenMethodNames.add(memberName)
            this.extractMethod(member, symbols, stack, memberDecorators)
            break
          }

          case "public_field_definition":
          case "property_definition":
          case "field_definition": {
            const propName = member.childForFieldName("name")?.text
            if (propName && seenPropertyNames.has(propName)) break
            if (propName) seenPropertyNames.add(propName)
            this.extractProperty(member, symbols)
            break
          }

          case "index_signature":
            this.extractIndexSignature(member, symbols)
            break

          case "static_block":
            this.extractStaticBlock(member, symbols, stack)
            break
        }
      }
    }

    return false
  }

  private extractInterface(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
    stack: StackEntry[],
  ): boolean {
    const nameNode = node.childForFieldName("name")
    if (!nameNode) return false
    const name = nameNode.text
    const exportStatus = isNodeExported(node)

    // Extract extends clause
    const extendsClause = this.extractInterfaceExtends(node)
    const typeParams = this.extractTypeParameters(node)

    const symbol: ASTEngine.UniversalSymbol = {
      name,
      kind: ASTEngine.SymbolKind.Interface,
      range: this.nodeRange(node),
      scope:
        stripTrailingDot(this.scopeManager.buildQualifiedName("")) || undefined,
      visibility: exportStatus.isExported ? "public" : "private",
      comments: this.extractComments(node),
      docstring: adjacentDocstring(node),
      genericParameters: typeParams.length > 0 ? typeParams : undefined,
      ...this.scopeManager.getOwnerInfoForDeclaration(node),
      metadata: {
        isExported: exportStatus.isExported,
        isDefault: exportStatus.isDefault,
        extends: extendsClause?.names,
        extendsLines: extendsClause?.lines,
        // M60/SDJ-8 (wave 2, symbol columns): interface ancestry, same contract as the
        // class emit above. An interface's `extends` list IS its direct super types —
        // `extractInterfaceExtends` resolved each base to a clean type head already, so
        // this is a copy, not a second resolution.
        ...(extendsClause?.names?.length ? { superTypes: [...extendsClause.names] } : {}),
      },
    }

    symbols.push(symbol)
    this.scopeManager.registerSymbol(symbol)

    // Process interface body for members
    this.scopeManager.pushScope(ScopeKind.Interface, name, node)
    // R10c: the pop must be DEFERRED onto the walk stack, not called here. A
    // member extractor pushes its OWN scope (a method pushes Method, a
    // constructor Constructor) and queues that member's body for later walking,
    // so an eager pop removed the INNERMOST scope — the method's — and the
    // method's own deferred pop then removed the class scope underneath it. The
    // class scope was therefore still on the stack while a method body was walked
    // and already gone by the time the next member was extracted, which is how a
    // function, type alias or interface declared INSIDE a method body came out as
    // a member of the class: `contains K->inner`, measured, and a false edge.
    // The five extractors that already deferred their pop (function, method,
    // constructor, static block, namespace) are the pattern being applied here.
    stack.push({ action: () => this.scopeManager.popScope() })

    const body = node.childForFieldName("body")
    if (body) {
      this.extractInterfaceMembers(body, symbols, name)
    }

    return false
  }

  private extractInterfaceMembers(
    body: Node,
    symbols: ASTEngine.UniversalSymbol[],
    interfaceName: string,
  ): void {
    for (let i = 0; i < body.namedChildCount; i++) {
      const member = body.namedChild(i)
      if (!member) continue

      switch (member.type) {
        case "property_signature":
        case "public_field_definition": {
          const propName = member.childForFieldName("name")
          if (propName) {
            const typeAnnotation = member.childForFieldName("type")
            const isOptional = this.hasToken(member, "?")

            symbols.push({
              name: propName.text,
              kind: ASTEngine.SymbolKind.Property,
              range: this.nodeRange(member),
              scope: interfaceName,
              isStatic: false,
              returnType: typeAnnotation
                ? stripLeadingColon(typeAnnotation.text)
                : undefined,
              ownerName: interfaceName,
              ownerKind: ASTEngine.SymbolKind.Interface,
              // SC-2 second seam: a documented INTERFACE FIELD. The `property`
              // kind is 54% of this repository's symbols and carried a docstring
              // on 10 of 2,167 (0.5%) because this emitter never read one — the
              // class-field emitter beside it did. Measured on the 131-file
              // subtree: 733 of 11,121 documented field shapes were reachable in
              // the source and 0 reached the store.
              docstring: adjacentDocstring(member),
              metadata: {
                isOptional,
                isInterfaceMember: true,
              },
            })
          }
          break
        }

        case "method_signature": {
          const methodName = member.childForFieldName("name")
          if (methodName) {
            const params = this.extractParameters(member)
            const returnType = this.extractReturnType(member)

            symbols.push({
              name: methodName.text,
              kind: ASTEngine.SymbolKind.Method,
              range: this.nodeRange(member),
              scope: interfaceName,
              parameters: params,
              returnType,
              ownerName: interfaceName,
              ownerKind: ASTEngine.SymbolKind.Interface,
              // SC-2 third seam: a documented INTERFACE METHOD. Same gap as the
              // property emitter above (`interface`/`method` carried a docstring
              // on nothing), and the same one-line rule.
              docstring: adjacentDocstring(member),
              // SC-5: an interface METHOD may declare its OWN type parameters
              // (`interface Rows { select<T>(id: string): T }`). The METHOD_DEFINITION
              // emitter below already reads them; this signature emitter did not,
              // so a generic interface member was the only generic declaration in
              // the language that reached the store with a NULL column.
              genericParameters: (() => {
                const tp = this.extractTypeParameters(member)
                return tp.length > 0 ? tp : undefined
              })(),
              metadata: {
                isInterfaceMember: true,
              },
            })
          }
          break
        }

        case "index_signature": {
          this.extractIndexSignature(member, symbols)
          break
        }

        // A CALL SIGNATURE and a CONSTRUCT SIGNATURE declare no name. TypeScript
        // spells them `interface Event<T> { (listener: T): Disposable }` and
        // `interface Ctor { new (a: A): B }`, and there is no identifier there to
        // take. This used to publish a Method symbol literally named `(call)` and a
        // Constructor named `(new)`, which put a placeholder literal into the
        // symbol table and a `contains Event -> (call)` edge into the graph.
        //
        // That edge is not joinable: no declaration anywhere carries the name
        // `(call)`, so bb_graph cannot follow it, hover has nothing to resolve, and
        // every interface in every file shares ONE target name — so the rows
        // aggregate unrelated declarations into a single node. Standing rule R7
        // names exactly this ("a placeholder literal is not a name"), and the
        // differential agreed independently: on a 200-file draw these were the only
        // two `contains` rows of 6,357 that no oracle could derive, i.e. the
        // oracle read them as fabrications and the analyzer published them anyway.
        // 8 placeholder endpoints per 200 tracked files, all of them this shape.
        //
        // The FACT is not lost — it is recorded on the interface that declares it,
        // which is the symbol a consumer actually asks about. Nothing that read
        // `isCallSignature` / `isConstructSignature` existed to break: zero hits
        // outside this file.
        case "call_signature": {
          this.recordSignatureOnOwner(
            symbols,
            interfaceName,
            member,
            "hasCallSignature",
            "isCallSignature",
          )
          break
        }

        case "construct_signature": {
          this.recordSignatureOnOwner(
            symbols,
            interfaceName,
            member,
            "hasConstructSignature",
            "isConstructSignature",
          )
          break
        }
      }
    }
  }

  /**
   * Record an UNNAMED member on the declaration that owns it, under a key that
   * says what it is. `hasCallSignature` is a fact about the interface; `(call)` is
   * a name that does not exist. See the `call_signature` case for the measurement.
   */
  private recordSignatureOnOwner(
    symbols: ASTEngine.UniversalSymbol[],
    ownerName: string,
    member: Node,
    flag: string,
    legacyKey: string,
  ): void {
    const params = this.extractParameters(member)
    const returnType = this.extractReturnType(member)
    for (const s of symbols) {
      if (s.name !== ownerName) continue
      const metadata = (s.metadata ??= {})
      metadata[flag] = true
      // The legacy keys are kept because an evidence file or a fixture may name
      // them; they are metadata ON THE OWNER now, not a fabricated member.
      metadata[legacyKey] = true
      metadata.signature = { parameters: params, returnType }
    }
  }

  private extractTypeAlias(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
  ): boolean {
    const nameNode = node.childForFieldName("name")
    if (!nameNode) return false
    const name = nameNode.text
    const exportStatus = isNodeExported(node)
    const typeValue = node.childForFieldName("value")
    const typeParams = this.extractTypeParameters(node)

    const symbol: ASTEngine.UniversalSymbol = {
      name,
      kind: ASTEngine.SymbolKind.Type,
      range: this.nodeRange(node),
      scope:
        stripTrailingDot(this.scopeManager.buildQualifiedName("")) || undefined,
      visibility: exportStatus.isExported ? "public" : "private",
      returnType: typeValue?.text,
      genericParameters: typeParams.length > 0 ? typeParams : undefined,
      comments: this.extractComments(node),
      docstring: adjacentDocstring(node),
      ...this.scopeManager.getOwnerInfoForDeclaration(node),
      metadata: {
        isExported: exportStatus.isExported,
        isDefault: exportStatus.isDefault,
        isMappedType: (() => {
          if (!typeValue) return false
          const stack: any[] = [typeValue]
          while (stack.length > 0) {
            const n: any = stack.pop()
            if (!n) continue
            if (n.type === "mapped_type_clause") return true
            for (let i = 0; i < n.namedChildCount; i++)
              stack.push(n.namedChild(i))
          }
          return false
        })(),
        isConditionalType: typeValue?.type === "conditional_type",
        isUnionType: typeValue?.type === "union_type",
        isIntersectionType: typeValue?.type === "intersection_type",
      },
    }

    symbols.push(symbol)
    this.scopeManager.registerSymbol(symbol)

    // For object-shaped type aliases (export type X = { id: string; name: string }),
    // extract members as Property symbols so they appear alongside interface members.
    if (typeValue && typeValue.type === "object_type") {
      this.scopeManager.pushScope(ScopeKind.Type, name, node)
      for (let i = 0; i < typeValue.namedChildCount; i++) {
        const member = typeValue.namedChild(i)
        if (!member) continue
        if (member.type === "property_signature") {
          const propName = member.childForFieldName("name")
          if (!propName) continue
          const typeAnnotation = member.childForFieldName("type")
          symbols.push({
            name: propName.text,
            kind: ASTEngine.SymbolKind.Property,
            range: this.nodeRange(member),
            scope: name,
            visibility: exportStatus.isExported ? "public" : "private",
            returnType: typeAnnotation
              ? stripLeadingColon(typeAnnotation.text)
              : undefined,
            ownerName: name,
            ownerKind: ASTEngine.SymbolKind.Type,
            isStatic: false,
            docstring: adjacentDocstring(member),
            metadata: {
              isOptional: this.hasToken(member, "?"),
              isTypeAliasMember: true,
            },
          })
        } else if (member.type === "method_signature") {
          const methodName = member.childForFieldName("name")
          if (!methodName) continue
          symbols.push({
            name: methodName.text,
            kind: ASTEngine.SymbolKind.Method,
            range: this.nodeRange(member),
            scope: name,
            visibility: exportStatus.isExported ? "public" : "private",
            returnType: this.extractReturnType(member),
            parameters: this.extractParameters(member),
            ownerName: name,
            ownerKind: ASTEngine.SymbolKind.Type,
            isStatic: false,
            metadata: { isTypeAliasMember: true },
          })
        }
      }
      this.scopeManager.popScope()
    }

    return true
  }

  private extractEnum(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
    stack: StackEntry[],
  ): boolean {
    const nameNode = node.childForFieldName("name")
    if (!nameNode) return false
    const name = nameNode.text
    const modifiers = extractModifiersFromNode(node)
    const exportStatus = isNodeExported(node)

    const symbol: ASTEngine.UniversalSymbol = {
      name,
      kind: ASTEngine.SymbolKind.Enum,
      range: this.nodeRange(node),
      scope:
        stripTrailingDot(this.scopeManager.buildQualifiedName("")) || undefined,
      visibility: exportStatus.isExported ? "public" : "private",
      comments: this.extractComments(node),
      docstring: adjacentDocstring(node),
      ...this.scopeManager.getOwnerInfoForDeclaration(node),
      metadata: {
        isExported: exportStatus.isExported,
        isDefault: exportStatus.isDefault,
        isConst: modifiers.isConst,
      },
    }

    symbols.push(symbol)
    this.scopeManager.registerSymbol(symbol)

    // Extract enum members
    this.scopeManager.pushScope(ScopeKind.Enum, name, node)
    // R10c: the pop must be DEFERRED onto the walk stack, not called here. A
    // member extractor pushes its OWN scope (a method pushes Method, a
    // constructor Constructor) and queues that member's body for later walking,
    // so an eager pop removed the INNERMOST scope — the method's — and the
    // method's own deferred pop then removed the class scope underneath it. The
    // class scope was therefore still on the stack while a method body was walked
    // and already gone by the time the next member was extracted, which is how a
    // function, type alias or interface declared INSIDE a method body came out as
    // a member of the class: `contains K->inner`, measured, and a false edge.
    // The five extractors that already deferred their pop (function, method,
    // constructor, static block, namespace) are the pattern being applied here.
    stack.push({ action: () => this.scopeManager.popScope() })

    const body = node.childForFieldName("body")
    if (body) {
      for (let i = 0; i < body.namedChildCount; i++) {
        const member = body.namedChild(i)
        if (!member) continue

        if (
          member.type === "enum_assignment" ||
          member.type === "property_identifier"
        ) {
          const memberName =
            member.type === "enum_assignment"
              ? member.childForFieldName("name")?.text ||
                member.namedChild(0)?.text
              : member.text

          if (memberName) {
            const valueNode = member.childForFieldName("value")

            symbols.push({
              name: memberName,
              kind: ASTEngine.SymbolKind.EnumMember,
              range: this.nodeRange(member),
              scope: name,
              ownerName: name,
              ownerKind: ASTEngine.SymbolKind.Enum,
              metadata: {
                value: valueNode?.text,
                isEnumMember: true,
              },
            })
          }
        }
      }
    }

    return false
  }

  private extractVariables(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
    stack: StackEntry[],
  ): boolean {
    const isConst = node.text.startsWith("const")

    for (let i = 0; i < node.namedChildCount; i++) {
      const declarator = node.namedChild(i)
      if (!declarator || declarator.type !== "variable_declarator") continue

      const nameNode = declarator.childForFieldName("name")
      if (!nameNode) continue

      // Handle destructuring patterns
      if (
        nameNode.type === "object_pattern" ||
        nameNode.type === "array_pattern"
      ) {
        this.extractDestructuringPattern(nameNode, declarator, symbols, isConst)
        continue
      }

      const name = nameNode.text
      const valueNode = declarator.childForFieldName("value")
      const exportStatus = isNodeExported(node)

      // Check if this is an arrow function assignment
      let kind: ASTEngine.SymbolKind = isConst
        ? ASTEngine.SymbolKind.Constant
        : ASTEngine.SymbolKind.Variable
      let params: ASTEngine.Parameter[] | undefined
      let returnType: string | undefined
      let isAsync = false

      if (
        valueNode?.type === "arrow_function" ||
        valueNode?.type === "function"
      ) {
        kind = ASTEngine.SymbolKind.Function
        params = this.extractParameters(valueNode)
        // M49 #757 (TS self-audit): async arrows reported returnType "void" —
        // actively misleading for a value-returning function. TS semantics:
        // an async function ALWAYS returns a Promise; an expression-bodied
        // arrow has no return statements for the block walker, so infer the
        // body expression directly (T3's sync-arrow precedent, now actually
        // wired for the expression form the T3 probe missed). Explicit
        // annotations stay authoritative and are never re-wrapped.
        let isAsyncArrow = false
        for (let j = 0; j < valueNode.childCount; j++) {
          const child = valueNode.child(j)
          if (child && (child.type === "async" || child.text === "async")) {
            isAsyncArrow = true
            break
          }
        }
        isAsync = isAsyncArrow
        const explicitRet = valueNode.childForFieldName("return_type")
        const fnBody = valueNode.childForFieldName("body")
        const isExprBody = !!fnBody && fnBody.type !== "statement_block"
        if (explicitRet) {
          returnType = stripLeadingColon(explicitRet.text)
        } else if (isExprBody) {
          const info = this.typeInference.inferFromInitializer(fnBody!)
          const inner = info.type !== "unknown" ? info.type : "void"
          returnType = isAsyncArrow ? `Promise<${inner}>` : inner
        } else {
          returnType = this.extractReturnType(valueNode)
          if (isAsyncArrow) returnType = `Promise<${returnType}>`
        }
      } else {
        // Infer type from initializer
        const typeInfo = this.typeInference.inferType(declarator)
        returnType = typeInfo.type !== "unknown" ? typeInfo.type : undefined
      }

      const modifiers = extractModifiersFromNode(node)
      // M5: an arrow/function-valued variable is a Function symbol, so it gets
      // the same API-contract extraction a `function` declaration gets. Without
      // it the dominant handler shape carried no contract at all: the analyzer
      // reported `/api/fn` for `function fnHandler(){ return fetch("/api/fn") }`
      // and nothing for the identical `const arrowHandler = () => fetch(...)` —
      // while `extractApiContract` already had an `arrow_function` branch, so
      // the intent was there and the caller was missing.
      const apiContract =
        valueNode?.type === "arrow_function" || valueNode?.type === "function"
          ? this.extractApiContract(valueNode)
          : { path: undefined, method: undefined }

      const symbol: ASTEngine.UniversalSymbol = {
        name,
        kind,
        range: this.nodeRange(declarator),
        scope:
          stripTrailingDot(this.scopeManager.buildQualifiedName("")) ||
          undefined,
        visibility: exportStatus.isExported ? "public" : "private",
        isStatic: modifiers.isStatic,
        isAsync,
        parameters: params,
        returnType,
        decorators:
          modifiers.decorators.length > 0 ? modifiers.decorators : undefined,
        comments: this.extractComments(node),
        docstring: adjacentDocstring(node),
        // M3: qualified_calls is filled by the post-extraction pass (see
        // _pendingQualifiedCalls) — only arrow/function-valued declarators are
        // enqueued, and a plain variable has no call paths of its own.
        apiContractPath: apiContract.path,
        taintSources: valueNode
          ? this.extractTaintSources(valueNode)
          : undefined,
        taintSinks: valueNode ? this.extractTaintSinks(valueNode) : undefined,
        ...this.scopeManager.getOwnerInfoForDeclaration(node),
        metadata: {
          apiMethod: apiContract.method,
          isExported: exportStatus.isExported,
          isDefault: exportStatus.isDefault,
          isConst,
          isDeclare: modifiers.isDeclare,
          complexity:
            kind === ASTEngine.SymbolKind.Function && valueNode
              ? this.calculateComplexity(valueNode)
              : undefined,
          decoratorLines:
            modifiers.decoratorLines.length > 0
              ? modifiers.decoratorLines
              : undefined,
        },
      }

      symbols.push(symbol)
      this.scopeManager.registerSymbol(symbol)
      if (
        valueNode?.type === "arrow_function" ||
        valueNode?.type === "function"
      ) {
        this._pendingQualifiedCalls.push({ symbol, node: valueNode })
      }

      // If arrow function, process body for nested symbols (locals suppressed)
      if (
        valueNode?.type === "arrow_function" ||
        valueNode?.type === "function"
      ) {
        this.scopeManager.pushScope(ScopeKind.ArrowFunction, name, valueNode)
        stack.push({ action: () => this.scopeManager.popScope() })
        const body = valueNode.childForFieldName("body")
        if (body) {
          this.insideFunctionDepth++
          stack.push({ action: () => this.insideFunctionDepth-- })
          stack.push({ node: body })
        }
      }

      // W1 (JD18-class): object-literal VALUES carry members. Returning
      // false lets the walk descend naturally into the declarator's object
      // value, where the method_definition case extracts each member at ANY
      // depth (JS parity — nested object methods are their own scope).
      // R1: a CLASS EXPRESSION value carries members too, and the javascript
      // twin has always descended into it — `const A = class Inner { m() {} }`
      // emitted `method:m` there and NOTHING here, because the `object` test
      // below was the only descent trigger. The whole body was lost with it: no
      // member symbol, no `contains` edge, and the calls inside `m` attributed
      // to the enclosing function instead. The oracle derives nothing for the
      // shape, so no differential could have flagged it; the twin was the only
      // available reference.
      const unwrappedValue = unwrapValueWrappers(valueNode)
      if (unwrappedValue?.type === "object" || unwrappedValue?.type === "class") {
        return false
      }
    }
    return true
  }

  private extractDestructuringPattern(
    pattern: Node,
    declarator: Node,
    symbols: ASTEngine.UniversalSymbol[],
    isConst: boolean,
  ): void {
    // M59 (#825) follow-up, measured on element-plus drawer.vue: every binding
    // gets the range of the node that BINDS it — the old code collected bare
    // names and stamped the whole declarator (`const {` for all of
    // afterEnter/afterLeave/... on lines 155-168). Two latent defects fixed
    // with the same rewrite: `{ renamed: local }` named the KEY (or nothing —
    // a property_identifier is neither identifier branch) instead of the bound
    // VALUE, and `{ withDefault = 5 }` (object_assignment_pattern) was dropped
    // entirely. The line belongs to the name (family contract).
    const extractPairs = (
      node: Node,
      out: Array<{ name: string; node: Node }>,
    ): void => {
      for (let i = 0; i < node.namedChildCount; i++) {
        const child = node.namedChild(i)
        if (!child) continue

        if (
          child.type === "identifier" ||
          child.type === "shorthand_property_identifier" ||
          child.type === "shorthand_property_identifier_pattern"
        ) {
          out.push({ name: child.text, node: child })
        } else if (child.type === "pair_pattern") {
          // { key: value } — the VALUE side binds (key is the property read).
          const value = child.childForFieldName("value")
          if (value) {
            if (
              value.type === "identifier" ||
              value.type === "shorthand_property_identifier" ||
              value.type === "shorthand_property_identifier_pattern"
            ) {
              out.push({ name: value.text, node: value })
            } else {
              extractPairs(value, out)
            }
          }
        } else if (child.type === "rest_pattern") {
          const inner = child.namedChild(0)
          if (inner) {
            if (inner.type === "identifier") {
              out.push({ name: inner.text, node: inner })
            } else {
              extractPairs(inner, out)
            }
          }
        } else if (child.type === "assignment_pattern") {
          const left = child.childForFieldName("left") ?? child.namedChild(0)
          if (left) {
            if (
              left.type === "identifier" ||
              left.type === "shorthand_property_identifier" ||
              left.type === "shorthand_property_identifier_pattern"
            ) {
              out.push({ name: left.text, node: left })
            } else {
              extractPairs(left, out)
            }
          }
        } else if (
          child.type === "object_assignment_pattern" ||
          child.type === "object_pattern" ||
          child.type === "array_pattern"
        ) {
          extractPairs(child, out)
        }
      }
    }

    const pairs: Array<{ name: string; node: Node }> = []
    extractPairs(pattern, pairs)
    const exportStatus = isNodeExported(declarator)

    for (const { name, node: nameNode } of pairs) {
      symbols.push({
        name,
        kind: isConst
          ? ASTEngine.SymbolKind.Constant
          : ASTEngine.SymbolKind.Variable,
        range: this.nodeRange(nameNode, false),
        scope:
          stripTrailingDot(this.scopeManager.buildQualifiedName("")) ||
          undefined,
        visibility: exportStatus.isExported ? "public" : "private",
        // A destructured binding is a declaration too:  inside a
        // method is a local of that method, not a member of the class. The
        // lexical question is asked of the DECLARATOR, which is the node whose
        // ancestors describe where the binding is written.
        ...this.scopeManager.getOwnerInfoForDeclaration(declarator),
        metadata: {
          isDestructured: true,
          isConst,
        },
      })
    }
  }

  private extractMethod(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
    stack: StackEntry[],
    decoratorNodes?: Node[],
  ): boolean {
    const nameNode = node.childForFieldName("name")
    if (!nameNode) return false
    const name = nameNode.text
    const modifiers = extractModifiersFromNode(node)
    // Member decorators are class_body SIBLINGS, not children of the
    // method_definition — merge the sibling-collected names in.
    // M59 #860: method decorators are siblings, and those nodes carry the line
    // their reference edge must name.
    for (const d of decoratorNodes ?? []) {
      const n = extractDecoratorName(d)
      if (n) addDecorator(modifiers, n, d.startPosition.row + 1)
    }
    const params = this.extractParameters(node)
    const returnType = this.extractReturnType(node)
    const typeParams = this.extractTypeParameters(node)

    // get/set accessors parse as method_definition with a `get`/`set` token
    // child — classify as Property (family contract: accessors are properties).
    let isAccessor = false
    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (
        c &&
        (c.text === "get" || c.text === "set") &&
        (c.type === "get" || c.type === "set" || c.type === "identifier")
      ) {
        isAccessor = true
        break
      }
    }
    // Also check the direct token children (get/set are often anonymous tokens)
    if (!isAccessor) {
      for (let i = 0; i < node.childCount; i++) {
        const c = node.child(i)
        if (c && (c.text === "get" || c.text === "set") && !c.isNamed) {
          isAccessor = true
          break
        }
      }
    }

    // Determine visibility
    let visibility: "public" | "private" | "protected" = "public"
    if (modifiers.isPrivate || name.startsWith("#")) {
      visibility = "private"
    } else if (modifiers.isProtected) {
      visibility = "protected"
    }

    const ownerInfo = this.scopeManager.getOwnerInfoForDeclaration(node)
    // ONE complexity walk per method: the top-level field and the metadata
    // mirror are the same number by contract.
    const ownComplexity = this.calculateComplexity(node)
    const apiContract = this.extractApiContract(
      node,
      decoratorNodes && decoratorNodes.length > 0 ? decoratorNodes : undefined,
    )
    // T5 (review wave): compose a class-level base path (@Controller("users"),
    // @RequestMapping("/api")) with the method route, like java's
    // basePath+methodRoute composition. A bare @Get() under a base still
    // routes the base itself (NestJS semantics).
    let apiContractPath = apiContract.path
    if (apiContract.method) {
      const basePath = this.extractControllerBasePath()
      if (basePath !== undefined) {
        apiContractPath = joinContractPaths(basePath, apiContractPath)
      } else if (apiContractPath !== undefined) {
        apiContractPath = ensureLeadingSlash(apiContractPath)
      }
    }

    const symbol: ASTEngine.UniversalSymbol = {
      // M49 W15 (#813, owner ruling "symbol keeps the declared name"): a `#x`
      // member declares the name `#x`, and every edge that reads it already
      // carries that spelling — the old strip made the edge target name no
      // symbol at all (the join `edge.target -> symbol.name` failed for every
      // private member). `#` cannot appear in an identifier, so the declared
      // spelling can never collide with a module binding of the same text.
      name,
      kind: isAccessor
        ? ASTEngine.SymbolKind.Property
        : ASTEngine.SymbolKind.Method,
      range: this.nodeRange(node),
      scope: ownerInfo?.ownerName,
      visibility,
      isStatic: modifiers.isStatic,
      isAsync: modifiers.isAsync,
      isAbstract: modifiers.isAbstract,
      parameters: params,
      returnType,
      genericParameters: typeParams.length > 0 ? typeParams : undefined,
      decorators:
        modifiers.decorators.length > 0 ? modifiers.decorators : undefined,
      complexity: ownComplexity,
      comments: this.extractComments(node),
      docstring: adjacentDocstring(node),
      qualified_calls: undefined, // M3: filled in the post-extraction pass
      apiContractPath,
      taintSources: this.extractTaintSources(node),
      taintSinks: this.extractTaintSinks(node),
      ...ownerInfo,
      metadata: {
        apiMethod: apiContract.method,
        isOverride: modifiers.isOverride,
        isPrivateField: name.startsWith("#"),
        isGenerator: (() => {
          for (let i = 0; i < node.childCount; i++) {
            const c = node.child(i)
            if (c && !c.isNamed && c.text === "*") return true
          }
          return false
        })(),
        isAccessor,
        complexity: ownComplexity,
        decoratorLines:
          modifiers.decoratorLines.length > 0
            ? modifiers.decoratorLines
            : undefined,
      },
    }

    symbols.push(symbol)
    this._pendingQualifiedCalls.push({ symbol, node })

    // Process method body for nested symbols (function depth suppresses locals)
    this.scopeManager.pushScope(ScopeKind.Method, name, node)
    stack.push({ action: () => this.scopeManager.popScope() })
    const body = node.childForFieldName("body")
    if (body) {
      this.insideFunctionDepth++
      stack.push({ action: () => this.insideFunctionDepth-- })
      stack.push({ node: body })
    }
    return true
  }

  private extractConstructor(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
    stack: StackEntry[],
    decoratorNodes?: Node[],
  ): boolean {
    const params = this.extractParameters(node)
    const ownerInfo = this.scopeManager.getOwnerInfoForDeclaration(node)
    const modifiers = extractModifiersFromNode(node)
    const apiContract = this.extractApiContract(
      node,
      decoratorNodes && decoratorNodes.length > 0 ? decoratorNodes : undefined,
    )

    const symbol: ASTEngine.UniversalSymbol = {
      name: "constructor",
      kind: ASTEngine.SymbolKind.Constructor,
      range: this.nodeRange(node),
      scope: ownerInfo?.ownerName,
      visibility: "public",
      parameters: params,
      comments: this.extractComments(node),
      docstring: adjacentDocstring(node),
      qualified_calls: undefined, // M3: filled in the post-extraction pass
      apiContractPath: apiContract.path,
      ...ownerInfo,
      metadata: { apiMethod: apiContract.method },
    }

    symbols.push(symbol)
    this._pendingQualifiedCalls.push({ symbol, node })

    // Extract parameter properties (public/private/protected/readonly constructor params).
    // Modifier words must come from the parameter's actual keywords — substring
    // matching on default-value text fabricated phantom properties from string
    // defaults like t: string = "private".
    //
    // M59 (#825) follow-up, measured on element-plus cascader-panel/node.ts:
    // each property's range starts at its own PARAMETER's name line, not the
    // constructor's. The old nodeRange(node) stamped `constructor(` for every
    // member of a wrapped header (`readonly data/config/parent/root` all
    // claimed line 58, written on 59-62) — the line belongs to the name.
    const paramNameNodes = new Map<string, Node>()
    const formalParams = node.childForFieldName("parameters")
    if (formalParams) {
      for (let i = 0; i < formalParams.namedChildCount; i++) {
        const p = formalParams.namedChild(i)
        if (!p) continue
        const pat =
          p.childForFieldName("pattern") ?? p.childForFieldName("name")
        if (pat) paramNameNodes.set(stripPrefix(pat.text, "..."), pat)
      }
    }
    for (const param of params) {
      const mods: string[] = (param as any).modifiers ?? []
      const hasVis =
        mods.includes("public") ||
        mods.includes("private") ||
        mods.includes("protected")
      const hasRead = mods.includes("readonly")
      if (!hasVis && !hasRead) continue

      const vis: "public" | "private" | "protected" = mods.includes("private")
        ? "private"
        : mods.includes("protected")
          ? "protected"
          : "public"

      const name = param.name.startsWith("...")
        ? param.name.slice(3)
        : param.name
      const nameNode = paramNameNodes.get(name)
      const propRange = nameNode
        ? this.nodeRange(nameNode, false)
        : this.nodeRange(node)
      symbols.push({
        name,
        kind: ASTEngine.SymbolKind.Property,
        range: propRange,
        scope: ownerInfo?.ownerName,
        visibility: vis,
        returnType: param.type,
        ...ownerInfo,
        metadata: {
          isParameterProperty: true,
          isReadonly: hasRead,
        },
      })
    }

    // Process constructor body (function depth suppresses locals)
    this.scopeManager.pushScope(ScopeKind.Constructor, "constructor", node)
    stack.push({ action: () => this.scopeManager.popScope() })
    const body = node.childForFieldName("body")
    if (body) {
      this.insideFunctionDepth++
      stack.push({ action: () => this.insideFunctionDepth-- })
      stack.push({ node: body })
    }
    return true
  }

  private extractProperty(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
  ): void {
    const nameNode = node.childForFieldName("name")
    if (!nameNode) return

    // THE GRAMMAR LOST A NAME THE SOURCE WROTE (2026-11-18). A field NAMED `accessor` is valid
    // TypeScript, but the pinned grammar reads the keyword form and produces either a MISSING
    // name token (the whole-population arm's single NO-TARGET LANE DEFECT:
    // `contains PrismaAdapter -> ""`, redwood PrismaAdapter.ts:75) or an ERROR node that swallows
    // the annotation AS the name (`accessor: number` -> name "number"). Both are recovered from
    // the node's own text; the written form is unambiguous because a real auto-accessor
    // (`accessor x: T`) has an identifier after the keyword.
    const accessorNamed = fieldDeclaresAccessorName(node)
    let name = nameNode.text
    if (accessorNamed || name === "") {
      name = accessorNamed ? "accessor" : leadingIdentifierOf(node.text)
      if (name === "") return
    }
    if (name === "") return
    const modifiers = extractModifiersFromNode(node)
    const typeAnnotation = node.childForFieldName("type")
    const valueNode = node.childForFieldName("value")

    // Infer type if not explicitly annotated
    let returnType = typeAnnotation
      ? stripLeadingColon(typeAnnotation.text)
      : undefined
    if (accessorNamed && !typeAnnotation) {
      // The ERROR tree turned the annotation INTO the name; the written annotation is the text
      // between the first `:` and the initialiser, read by character walk (no regex).
      const colon = node.text.indexOf(":")
      if (colon >= 0) {
        let end = node.text.indexOf("=", colon)
        if (end < 0) end = node.text.length
        const written = node.text.slice(colon + 1, end).trim()
        if (written.length > 0) returnType = written
      }
    }
    if (!returnType && valueNode) {
      const typeInfo = this.typeInference.inferFromInitializer(valueNode)
      returnType = typeInfo.type !== "unknown" ? typeInfo.type : undefined
    }

    let visibility: "public" | "private" | "protected" = "public"
    if (modifiers.isPrivate || name.startsWith("#")) {
      visibility = "private"
    } else if (modifiers.isProtected) {
      visibility = "protected"
    }

    const ownerInfo = this.scopeManager.getOwnerInfoForDeclaration(node)

    const symbol: ASTEngine.UniversalSymbol = {
      // #813: the declared spelling is the member's one name (see the method
      // site above). `metadata.isPrivateField` stays as the flag consumers
      // read for the private-ness itself.
      name,
      kind: ASTEngine.SymbolKind.Property,
      range: this.nodeRange(node),
      scope: ownerInfo?.ownerName,
      visibility,
      isStatic: modifiers.isStatic,
      returnType,
      decorators:
        modifiers.decorators.length > 0 ? modifiers.decorators : undefined,
      comments: this.extractComments(node),
      docstring: adjacentDocstring(node),
      ...ownerInfo,
      metadata: {
        isReadonly: modifiers.isReadonly,
        isPrivateField: name.startsWith("#"),
        isAbstract: modifiers.isAbstract,
        hasInitializer: !!valueNode,
        decoratorLines:
          modifiers.decoratorLines.length > 0
            ? modifiers.decoratorLines
            : undefined,
      },
    }

    symbols.push(symbol)
  }

  /**
   * M14 — declared-type reference graph. TypeScript's grammar wraps every
   * declared type position in a `type_annotation` node, so hooking that one
   * node type covers interface members, class fields, ctor/method params,
   * return types, and typed locals uniformly. as-casts (`x as T`) parse as
   * as_expression; instanceof checks as binary_expression with the
   * instanceof operator — both handled here with their own labels.
   */
  private extractDeclaredTypeRefs(
    rootNode: Node,
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[] = [],
  ): void {
    // THE FILE's OWN SYMBOLS — the resolution gate for the `uses` surface below. A type mention
    // of a name THIS FILE DOES NOT DECLARE is a `references` row and no `uses` row, because
    // `uses` has always meant "the target resolves to something here". The gate is the file's own
    // symbol table, never the project index: an imported name is not declared here, and the
    // fixture `type-reference-uses-surfaces` pins BOTH halves of that gate (a declared type gets
    // `uses`, an imported one does not).
    const declaredHere = new Set<string>()
    for (const sym of symbols) if (sym?.name) declaredHere.add(sym.name)
    const emitted = new Set<string>()
    const PRIMITIVES = new Set([
      "string",
      "number",
      "boolean",
      "any",
      "unknown",
      "never",
      "void",
      "object",
      "symbol",
      "bigint",
      "undefined",
      "null",
    ])

    const collectTypeNames = (n: Node, out: string[]): void => {
      if (n.type === "type_identifier" || n.type === "nested_type_identifier") {
        if (!PRIMITIVES.has(n.text) && !out.includes(n.text)) out.push(n.text)
        return
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) collectTypeNames(c, out)
      }
    }

    /**
     * M59 (#825): the same walk as `collectTypeNames`, returning each name WITH
     * the node that spells it. A type expression's start is NOT the line of the
     * types inside it — a multi-line generic argument list opens on the base name
     * and puts its arguments on later lines (scala mechanism 2, measured on real
     * source), so the line has to come from the name node and the string-only walk
     * cannot supply it. Kept beside `collectTypeNames` so the two cannot drift: one
     * is that walk's names, the other its names plus their nodes.
     */
    const collectTypeNameNodes = (
      n: Node,
      out: Array<{ name: string; node: Node }>,
    ): void => {
      // A NODE CAN NAME NOTHING. Tree-sitter's error recovery inserts zero-width MISSING nodes whose
      // text is ""; when such a node sits in a type position it used to become a relationship with an
      // EMPTY target — an edge no resolver can bind and no intent test can place (the gate now counts
      // that class as `noTarget` and discloses it as a lane defect). Measured on
      // redwood/packages/internal/src/__tests__/fixtures/web/src/exports.ts, a `.ts` file containing
      // the JSX fragment `return <>Hello</>`: `myArrowFunctionExport -> ""` as a references/cast_target
      // row. An empty target is not a weaker claim, it is not a relationship at all.
      // `typeof X` NAMES THE VALUE SYMBOL X, and its operand lexes as a plain `identifier`
      // (`nested_identifier` for `typeof ns.X`) — never a `type_identifier`, so the collector used
      // to skip the whole node. The spec-table row `type_query -> declared_type` was therefore
      // declared implemented while emitting NOTHING. Measured on
      // vue-core/packages-private/dts-test/extractProps.test-d.ts: `declare const props:
      // Prettify<ExtractPropTypes<typeof propsOptions>>` produced no edge for `propsOptions`,
      // which the lane's own references/uses oracles DO derive — the differential named it.
      if (n.type === "type_query") {
        let operand: Node | null = null
        for (let i = n.namedChildCount - 1; i >= 0; i--) {
          const c = n.namedChild(i)
          if (c) {
            operand = c
            break
          }
        }
        if (operand) {
          if (operand.type === "identifier") {
            if (
              operand.text.length > 0 &&
              !PRIMITIVES.has(operand.text) &&
              !out.some((o) => o.name === operand!.text)
            )
              out.push({ name: operand.text, node: operand })
          } else {
            // The operand may be a nested_identifier (`typeof ns.X`), whose LAST identifier is the
            // name the file spells (the leaf, matching every other target rule on this lane).
            collectTypeNameNodes(operand, out)
          }
        }
        return
      }
      if (n.type === "type_identifier" || n.type === "nested_type_identifier") {
        if (
          n.text.length > 0 &&
          !PRIMITIVES.has(n.text) &&
          !out.some((o) => o.name === n.text)
        )
          out.push({ name: n.text, node: n })
        return
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) collectTypeNameNodes(c, out)
      }
    }

    /**
     * The symbol that OWNS a type mention, or `null` when nothing does.
     *
     * This pass's walk list is deliberately the ORIGINAL, narrow one — a
     * function, method, class, interface or module-level declarator — and the
     * change here is only to the FALLBACK. It used to answer `"global"` when the
     * walk found no owner, which published edges whose source is not a symbol in
     * the file: `global` appeared as a source 185 times over 700 tracked files and
     * was never once a real symbol, so all of those edges dangled at the source
     * end.
     *
     * The tempting repair was to WIDEN the list so a type alias or enum would
     * claim its own mentions. That is wrong, and measured: every one of those
     * mentions is already emitted by the main reference pass under the correct
     * owner. `type AutoIndexState = { index: IndexDetection }` already produced
     * `AutoIndexState->IndexDetection`; what the fallback added was the SAME edge
     * a second time with `global` in the source column. Widening the list
     * therefore converted 212 wrong-source duplicates into 212 right-source
     * duplicates — the row count did not fall, it rose. Verified on
     * `auto-index.ts`, where `AutoIndexState->IndexDetection` went from one row to
     * two.
     *
     * So the fallback was never carrying information. Where no listed declaration
     * owns the mention, the honest answer is NO EDGE — which is what `null` means
     * and what `emit` now does. A fabricated source is not a weaker claim than
     * silence; it is a wrong one, and it was the only source in the graph that no
     * consumer could resolve.
     */
    // THE OWNING DECLARATIONS — the list is unchanged; what changed is that the owner is now
    // returned WITH ITS NODE, because the `uses` surface below has to tell a DECLARATION that
    // writes a type (an interface property, a type alias's right-hand side, a variable's
    // annotation) from a FUNCTION that mentions one (a parameter, a return type). The two are
    // different surfaces and the fixture pins them differently: the declaration-owned one carries
    // `declaredTypeRole`, the function-scoped one carries `isTypeReference` and comes from the
    // main pass.
    const DECLARATION_OWNERS = new Set([
      "class_declaration",
      "class",
      "abstract_class_declaration",
      "interface_declaration",
      "type_alias_declaration",
      "enum_declaration",
      "internal_module",
      "module",
      "variable_declarator",
    ])
    const resolveOwner = (start: Node): { name: string; node: Node } | null => {
      let p: Node | null = start.parent
      while (p) {
        if (
          p.type === "class_declaration" ||
          p.type === "class" ||
          p.type === "abstract_class_declaration" ||
          p.type === "function_declaration" ||
          p.type === "generator_function_declaration" ||
          p.type === "method_definition" ||
          p.type === "interface_declaration" ||
          p.type === "type_alias_declaration" ||
          p.type === "enum_declaration" ||
          p.type === "internal_module" ||
          p.type === "module" ||
          p.type === "variable_declarator"
        ) {
          const name = this.findNamedChild(p)
          if (name) return { name: name.text, node: p }
        }
        p = p.parent
      }
      return null
    }
    const resolveSource = (start: Node): string | null =>
      resolveOwner(start)?.name ?? null

    /**
     * `references` rows already in the SHARED relationship array, so this pass
     * does not re-add a mention the main reference pass already recorded.
     *
     * Two passes cover type mentions — this one and the main pass — and they
     * overlap: `type AutoIndexState = { index: IndexDetection }` is emitted by
     * both. The main pass keeps its own per-key `processed` set and this pass its
     * own `emitted` set, and NEITHER can see the other, so an overlap used to
     * reach the graph twice. That duplication is invisible while both rows are
     * correct, which is why it survived; it only became visible when the source
     * differed and the two rows stopped agreeing.
     */
    const alreadyPublished = new Set<string>()
    for (const rel of relationships) {
      if (rel.type === ASTEngine.RelationshipType.References)
        alreadyPublished.add(`${rel.source}|${rel.target}`)
      else if (rel.type === ASTEngine.RelationshipType.Uses)
        // ALSO TRACK THE `uses` SURFACE (TS-A4-002, round 4): the main pass publishes a type
        // mention as `uses` with `isTypeReference` for a class/interface FIELD annotation
        // (`class C { field: Id }`), and this pass published a SECOND `uses C -> Id` with
        // `declaredTypeRole` beside it — the differential counted the duplicate as unexplained
        // (`class C { field: Id }` probe: two rows, one truth row). `references` was deduped here
        // but `uses` was not, so the two labels' overlap was invisible. Keyed separately
        // (`uses|…`) so a `references` row being present never suppresses the `uses` row, and a
        // declaration-owned `uses` row still lands when the main pass published none.
        alreadyPublished.add(`uses|${rel.source}|${rel.target}`)
    }

    const emit = (
      owner: { name: string; node: Node } | null,
      roots: Node[],
      relType: string,
    ): void => {
      // No owning declaration means no edge. See `resolveSource`.
      if (owner === null) return
      const source = owner.name
      // THE ROLE OF THE OWNER — the declaration that WRITES the mention.
      //
      // `type_alias` for a type alias's right-hand side; `declared_type` for a declaration that
      // writes a type some other way (an interface property, a variable's annotation, a class
      // property); and NOTHING for a function or a method, because a function's parameter and
      // return types are the OTHER surface — the one the main pass publishes with
      // `isTypeReference`, and the one the fixture pins under that name.
      const role: "declared_type" | "type_alias" | undefined =
        owner.node.type === "type_alias_declaration"
          ? "type_alias"
          : DECLARATION_OWNERS.has(owner.node.type)
            ? "declared_type"
            : undefined
      for (const r of roots) {
        if (!r) continue
        // Expression-position targets (instanceof) lex as plain identifiers;
        // type positions use type_identifier — accept both here.
        const pairs: Array<{ name: string; node: Node }> = []
        if (r.type === "identifier") {
          if (!PRIMITIVES.has(r.text)) pairs.push({ name: r.text, node: r })
        } else {
          collectTypeNameNodes(r, pairs)
        }
        for (const { name: t, node: tNode } of pairs) {
          // ERROR-RECOVERY GUARD: a zero-width MISSING node names nothing (see collectTypeNameNodes).
          if (t.length === 0) continue
          const key = `${source}|${t}|${relType}`
          if (emitted.has(key)) continue
          // A mention the main reference pass already published under this owner
          // is not published again here. See `alreadyPublished`.
          const published = `${source}|${t}`
          if (alreadyPublished.has(published)) continue
          emitted.add(key)
          alreadyPublished.add(published)
          relationships.push({
            source,
            target: t,
            type: ASTEngine.RelationshipType.References,
            confidence: 0.95,
            ...this.lineField(tNode),
            metadata: { relationshipType: relType },
          })
          // THE DECLARATION-OWNED `uses` SURFACE.
          //
          // A type mention is a USE of the type it names, from EVERY declaration that can write
          // one — not only from a function body. MEASURED: on 150 files of the corpus the
          // oracle published 718 `uses` rows across 50 files that the analyzer did not publish,
          // all of them from this surface, and that is larger than the `field` (113) and `expr`
          // (19) terms of that label's whole disagreement combined.
          //
          // THE GATE, in both directions, and it is the gate that makes the row a `uses` row and
          // not a `references` row: the target must be DECLARED IN THIS FILE. An imported name is
          // not declared here, so a mention of it stays a `references` row alone.
          //
          // AND THE ROW DOES NOT CARRY `isTypeReference`, so the one-label ruling
          // (`dropDuplicateTypeMentionLabels`) does not drop the `references` row beside it: the
          // two rows are DIFFERENT surfaces (the position, and the use) and the fixture pins both.
          //
          // A SELF-MENTION IS NOT A USE: `interface Rec { next?: Rec }` mentions itself, and a
          // `uses Rec -> Rec` row would be a declaration using itself. The fixture forbids it.
          if (
            role !== undefined &&
            declaredHere.has(t) &&
            t !== source &&
            !alreadyPublished.has(`uses|${source}|${t}`)
          ) {
            alreadyPublished.add(`uses|${source}|${t}`)
            relationships.push({
              source,
              target: t,
              type: ASTEngine.RelationshipType.Uses,
              confidence: 0.9,
              ...this.lineField(tNode),
              metadata: { declaredTypeRole: role },
            })
          }
        }
      }
    }

    const walk = (n: Node): void => {
      switch (n.type) {
        case "type_annotation": {
          // A type_annotation directly on a function/method AFTER its
          // parameter list is the return type — label it distinctly.
          const p = n.parent
          const isReturn =
            (p?.type === "method_definition" ||
              p?.type === "function_declaration") &&
            (() => {
              if (!p) return false
              let sawParams = false
              for (let i = 0; i < p.namedChildCount; i++) {
                const c = p.namedChild(i)
                if (!c) continue
                if (c.type === "formal_parameters") {
                  sawParams = true
                  continue
                }
                // Tree-sitter node objects are recreated per access — compare
                // by id, never by reference.
                if (n.id !== undefined && c.id === n.id) return sawParams
                if (c.startIndex === n.startIndex && c.type === n.type)
                  return sawParams
              }
              return false
            })()
          emit(resolveOwner(n), [n], isReturn ? "return_type" : "declared_type")
          break
        }
        case "as_expression": {
          if (n.namedChildCount >= 2) {
            const right = n.namedChild(n.namedChildCount - 1)
            if (!right) break
            emit(resolveOwner(n), [right], "cast_target")
          }
          break
        }
        case "binary_expression": {
          // The operator is an ANONYMOUS child token (no named field in this
          // grammar), so detect it by walking children.
          let isInstanceof = false
          for (let i = 0; i < n.childCount; i++) {
            const c = n.child(i)
            if (c && !c.isNamed && c.text === "instanceof") {
              isInstanceof = true
              break
            }
          }
          if (isInstanceof) {
            const right = n.namedChild(n.namedChildCount - 1)
            // Expression position: the target lexes as identifier, not
            // type_identifier — emit() handles both shapes.
            if (right) {
              // TS PARITY WITH JS JA-066 (2026-12-29): a MEMBER-EXPRESSION `instanceof` type
              // (`v instanceof ns.Thing`) is a RECEIVER reference, not a bare name — the same
              // defect JA-065 fixed for `new ns.Thing()`. emit() walks only TYPE nodes, so a
              // `member_expression` RHS published NOTHING at all; earlier the leaf was never a
              // type_identifier. Publish the LEAF as the row target with the receiver evidence
              // (`calleeExpression` + `typescriptUnresolvedReceiver` + `bindReason`), exactly
              // like a member call and the JS twin's JA-066 row: the owner withdrawal NULLs
              // the name-pass guess and binding-resolution re-attaches only an IMPORT-proven
              // receiver. A BARE `v instanceof Thing` is unchanged (emit() below).
              if (
                right.type === "member_expression" ||
                right.type === "nested_identifier"
              ) {
                const prop =
                  right.childForFieldName("property") ??
                  right.namedChild(right.namedChildCount - 1)
                const leaf = prop ? prop.text : ""
                const owner = resolveOwner(n)
                if (owner && leaf.length > 0 && !PRIMITIVES.has(leaf)) {
                  const key = `${owner.name}|${leaf}|instanceof_check|member`
                  if (!emitted.has(key)) {
                    emitted.add(key)
                    relationships.push({
                      source: owner.name,
                      target: leaf,
                      type: ASTEngine.RelationshipType.References,
                      confidence: 0.95,
                      ...this.lineField(prop ?? right),
                      metadata: {
                        relationshipType: "instanceof_check",
                        calleeExpression: String(right.text ?? ""),
                        typescriptUnresolvedReceiver: true,
                        bindReason: "receiver-type-unknown",
                      },
                    })
                  }
                }
                break
              }
              emit(resolveOwner(n), [right], "instanceof_check")
            }
          }
          break
        }
        case "type_alias_declaration": {
          // M14 #419 T2: the alias RHS references its own types —
          // type Fn = (a: Id) => Id references Id (param + return),
          // type Pair = [Id, Id] references Id, type Rec = { next?: Rec }
          // references Rec (self). Pre-fix the RHS types were silent; the
          // alias symbol emitted but carried no reference edges.
          const aliasName = n.childForFieldName("name")?.text
          const value = n.childForFieldName("value")
          if (aliasName && value) {
            // The value's own type_parameters (T, K) are bindings, not
            // references — collectTypeNames already skips nothing here, so
            // the RHS value node alone carries the referenced types.
            emit({ name: aliasName, node: n }, [value], "type_alias")
          }
          break
        }
        case "type_assertion": {
          // M14 #419 T8: <Foo>x — the angle-bracket cast form. The type
          // lives in the first named child (type_arguments wrapper holds
          // the type_identifier(s)).
          const inner = n.namedChild(0)
          if (inner) emit(resolveOwner(n), [inner], "cast_target")
          break
        }
        case "type_arguments": {
          // M14 #419 T9: explicit generic instantiation — f<Baz>(x) parses
          // as call_expression with a type_arguments child (no
          // instantiation_expression node), and foo<Bar> standalone parses
          // as instantiation_expression with a type_arguments child. The
          // walk recurses into type_arguments either way, so hooking the
          // node itself covers both shapes: the type names inside (Baz) are
          // references, not bindings.
          // SCD7 (M37 #599 pre-wave): when this type_arguments is embedded
          // in a type_annotation (`const local: Map<String, Foo>`), the
          // type_annotation case ALREADY emitted every nested name as
          // declared_type (the java/kotlin family contract: one
          // declared_type per type name). Emitting them again as
          // type_argument double-emitted String/Foo from the same site.
          // Call-site/instantiation type_arguments keep their edge.
          let inAnnotation = false
          for (let a = n.parent; a; a = a.parent) {
            if (a.type === "type_annotation") {
              inAnnotation = true
              break
            }
          }
          if (inAnnotation) break
          const names: string[] = []
          collectTypeNames(n, names)
          if (names.length > 0) emit(resolveOwner(n), [n], "type_argument")
          break
        }
        case "satisfies_expression": {
          // M14 #419 T5: x satisfies T — T is a type reference (TS 4.9).
          const last = n.namedChild(n.namedChildCount - 1)
          if (last) emit(resolveOwner(n), [last], "satisfies_target")
          break
        }
        // TYPE-PARAMETER CONSTRAINTS — `<T extends C>`. The type PARAMETER's own name is a
        // binding and is NOT a child of `constraint`, so collecting from this node names only
        // the constraint (`C`, and both arms of an intersection). Pre-fix this position was
        // silent: the only row was `references f -> T` (the binding), and `C` — the type the
        // declaration cannot be checked without — never appeared. Pinned by
        // `heritage-parameterized-leaves` (`references shrink -> Shape`), which is the fixture
        // this case is here to pass; the corpus draw in that fixture's rationale measured 53
        // constraint sites in 40 files, 13 of 24 distinct names reached before the fix.
        //
        // A TYPE-PREDICATE writer (`x is Foo` -> `type_predicate_target`) was TRIED BESIDE
        // THIS ONE AND WITHDRAWN, with its measurement: together they added 54 rows,
        // `unresolved` moved 10,103 -> 10,126 (+23) and `arbitraryTwin` +1, and neither
        // type-position fixture passed anyway because both require the `uses` row to SURVIVE
        // beside `references` — the one-label ruling `dropDuplicateTypeMentionLabels`
        // implements. The constraint writer alone pays for itself (one fixture passes,
        // `references` grows by a position that was silent); the predicate writer did not.
        case "type_predicate": {
          // `f(x): x is Foo` / `asserts x is Foo`. The grammar's `name` field is the PARAMETER
          // binding (`x`) and names no type; only the `type` field names a type. Both fixtures
          // pin the pair: a `references` row labelled `type_predicate_target` AND the `uses`
          // row the mention pass publishes for the same position. The binding is forbidden by
          // `type-predicate-and-constraint-refs`' forbid rows (x is not a type).
          const predType = n.childForFieldName("type")
          if (predType)
            emit(resolveOwner(n), [predType], "type_predicate_target")
          break
        }
        case "constraint": {
          emit(resolveOwner(n), [n], "type_parameter_constraint")
          break
        }
        // INTERFACE HERITAGE TYPE REFERENCES (TS-R-048, round 4): `interface A extends B` and
        // `interface A extends B<Widget>`. The heritage edge (`extends A -> B`) already exists,
        // but the TYPE MENTION was silent: the oracle derives BOTH `references A -> B` and
        // `uses A -> B` for an in-file base (an interface declaration is the declaration-owned
        // type surface, `declarationOwnedTypeSurface` in the references oracle), and
        // `references A -> B` alone for an imported base. The owner is the interface itself, so
        // `emit` (which resolves the owner by walking up and emits the pair for declaration-owned
        // positions) reproduces the oracle exactly: in-file names get references + uses
        // (declaredTypeRole), imported names get references only.
        // `extends_clause` (a CLASS's extends) is NOT handled here on purpose: its base is an
        // `identifier` expression mention the main pass already publishes, and the oracle derives
        // no `uses` row for it.
        case "extends_type_clause": {
          for (let i = 0; i < n.namedChildCount; i++) {
            const child = n.namedChild(i)
            if (child) emit(resolveOwner(n), [child], "heritage_type")
          }
          // Do NOT let the generic `type_arguments` case re-emit the same names under the same
          // owner — `alreadyPublished` in `emit` already suppresses the duplicate.
          break
        }
        // IMPORTED `implements` BASE REFERENCES (TS-R-048, round 4). `class C implements I`
        // where `I` is IMPORTED: the oracle derives `references C -> I` (a type-position mention
        // of a name the file does not declare — the one-label rule fires only when the target IS
        // declared, and the usage pass emits no `uses` row for an imported name because `uses`
        // requires resolution). Pre-fix the analyzer published NOTHING for that base: the
        // heritage pass emitted the `implements` edge, the usage pass's `type_identifier` branch
        // requires `symbolNames[typeName]` and silently skipped imported names. An IN-FILE base
        // is deliberately skipped here — the usage pass already emits `uses C -> I`
        // (`isTypeReference`) for it, and the oracle derives NO `references` row for a declared
        // target (it is the function-scoped one-label surface). Generic arguments
        // (`implements I<Widget>`) are handled by the `type_arguments` case below.
        case "implements_clause": {
          const owner = resolveOwner(n)
          if (!owner) break
          const names: Array<{ name: string; node: Node }> = []
          for (let i = 0; i < n.namedChildCount; i++) {
            const child = n.namedChild(i)
            if (child) collectTypeNameNodes(child, names)
          }
          for (const { name: t, node: tNode } of names) {
            if (t.length === 0 || declaredHere.has(t) || t === owner.name)
              continue
            const key = `${owner.name}|${t}|implements_heritage`
            if (emitted.has(key)) continue
            emitted.add(key)
            relationships.push({
              source: owner.name,
              target: t,
              type: ASTEngine.RelationshipType.References,
              confidence: 0.95,
              ...this.lineField(tNode),
              metadata: { relationshipType: "heritage_type" },
            })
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

  private findNamedChild(node: Node): Node | null {
    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (!c) continue
      if (
        c.type === "type_identifier" ||
        c.type === "identifier" ||
        c.type === "property_identifier"
      )
        return c
    }
    return null
  }

  /**
   * Drop the `uses` half of a type mention that `extractDeclaredTypeRefs` already
   * published as `references`. In-place compaction, order-preserving, and it only
   * ever removes a row whose (source, target) pair is still present under the other
   * label — so no mention loses its edge.
   *
   * `references` is not the only label `extractDeclaredTypeRefs` writes, but it is
   * the only one it writes for a TYPE POSITION, and the test is on the row's own
   * `isTypeReference` metadata rather than on the label, so a `uses` row from the
   * field or template surfaces is untouched: those are reads, not type mentions.
   */
  private dropDuplicateTypeMentionLabels(
    relationships: ASTEngine.UniversalRelationship[],
  ): void {
    // THE PIN WAS CORRECTED BY RULING (2026-10-17, iteration 2d; Lead-authorised pin-change set).
    // The one-label ruling exists to stop ONE mention being emitted TWICE — it does not say the
    // mention emits NOTHING. A type mention is a USE of the type, so the `uses` row is kept and
    // the DUPLICATE `references` row for that same mention is dropped. Two positions keep BOTH
    // surfaces because `type-predicate-and-constraint-refs` pins uses+references for them.
    // Four fixture pins moved with this contract (stated in each fixture's own source):
    // `usage-references`, `parameter-shadows-file-symbol`, `type-alias-mentions-own-alias`,
    // `unnamed-signature-members`.
    const KEEPS_BOTH = new Set([
      "type_parameter_constraint",
      "type_predicate_target",
    ])
    const typeSurfaceUses = new Set<string>()
    for (const r of relationships) {
      const meta = r.metadata as { isTypeReference?: unknown } | undefined
      if (
        r.type === ASTEngine.RelationshipType.Uses &&
        meta?.isTypeReference === true
      ) {
        typeSurfaceUses.add(`${r.source}|${r.target}`)
      }
    }
    if (typeSurfaceUses.size === 0) return
    let write = 0
    for (let read = 0; read < relationships.length; read++) {
      const r = relationships[read]
      if (r.type === ASTEngine.RelationshipType.References) {
        const label = String(
          (r.metadata as { relationshipType?: unknown } | undefined)
            ?.relationshipType ?? "",
        )
        if (
          !KEEPS_BOTH.has(label) &&
          typeSurfaceUses.has(`${r.source}|${r.target}`)
        )
          continue
      }
      relationships[write++] = r
    }
    relationships.length = write
  }

  /**
   * M14 #299 - evidence-tier classification for EVERY emitted relationship.
   * Same rules as the JVM family (structural / usage_contextual /
   * import_based / reference_qualified / inferred).
   */
  private classifyEvidenceTier(
    relationships: ASTEngine.UniversalRelationship[],
  ): void {
    for (const r of relationships) {
      const md = r.metadata ?? (r.metadata = {})
      if (md.evidenceClass) continue
      const t = String(r.type ?? r.relationshipType ?? "")
      const conf = typeof r.confidence === "number" ? r.confidence : 1
      if (t === "contains" || t === "exports") {
        md.evidenceClass = "structural"
        continue
      }
      // M14 #419 T1: the dedicated `imports` relationship kind carries
      // module dependencies (target module:item) — same evidence class the
      // JVM family gives its import references (isImportDep/import_based).
      // Pre-fix this kind fell through to usage_contextual.
      if (t === "imports") {
        md.evidenceClass = "import_based"
        continue
      }
      if (t === "references") {
        // `reference_qualified` unconditionally: the JVM family's
        // `isImport` discriminator is never set on a relationship this
        // analyzer emits (its import edges are the dedicated `imports` kind,
        // classified above), so the true branch was unreachable.
        md.evidenceClass = "reference_qualified"
        continue
      }
      if (t === "extends" || t === "implements") {
        md.evidenceClass = conf >= 1 ? "structural" : "inferred"
        continue
      }
      if (t === "overrides") {
        // STRUCTURAL UNCONDITIONALLY (the lane's own recorded defect, fixed 2026-11-17). A
        // structural override row is emitted only after the base declaration RESOLVES IN THIS FILE
        // (`resolveRelationshipSymbol` + the base method lookup); when the base is not declared
        // here the arm ABSTAINS rather than emitting a contextual guess. So every emitted row is
        // read off two declarations, which is the `contains`/`exports` class, and the old
        // `conf >= 1 ? structural : usage_contextual` ladder therefore labelled a node-derived fact
        // as contextual for every high-confidence structural row (measured 71/71 on element-plus
        // resolving rows). Confidence is a separate axis and is unchanged.
        md.evidenceClass = "structural"
        continue
      }
      if (t === "instantiates") {
        md.evidenceClass = conf >= 0.9 ? "structural" : "usage_contextual"
        continue
      }
      // `decorates` is STRUCTURAL unconditionally: the row is read off the decorated declaration's
      // own decorator list (the symbol the analyzer recorded), not inferred from a mention in a
      // body — the same class `contains`/`exports` get for being read off a declaration.
      if (t === "decorates") {
        md.evidenceClass = "structural"
        continue
      }
      // `renders` follows `instantiates`'s rule, because it is the same kind of fact: the JSX
      // element is the construction site written in the source. Confidence 0.9 (the capitalized-
      // component convention) is what decides structural vs contextual, exactly as it does there.
      if (t === "renders") {
        md.evidenceClass = conf >= 0.9 ? "structural" : "usage_contextual"
        continue
      }
      md.evidenceClass = "usage_contextual"
    }
  }

  // ══════════════════════════════════════════════════════════════════════════════════════════════
  // THE BINDING CLAIMS (D7 depth round, 2026-10-19): the two claim kinds the arbiter verifies from
  // evidence the CLAIM DOES NOT SUPPLY. Both are re-spellings or markers on rows the analyzer already
  // publishes — never new rows (the gate's dedupe key is `source\0type\0target\0line`; the JS lane
  // measured +49 rows from adding a second target spelling instead of re-spelling).
  // ══════════════════════════════════════════════════════════════════════════════════════════════

  /**
   * PUBLISH THE IMPORTED-BINDING EVIDENCE ON THIS FILE'S `imports` EDGES.
   *
   * The imported-binding claim ("this target is a local name bound by an import of `specifier`") is
   * verified by the arbiter against the FILE'S IMPORT EDGES (`metadata.importedBindings` on each
   * imports row, keyed by `metadata.module`), never against the claim's own word: a claim and its
   * evidence from one author is not a check. This method is that evidence.
   *
   * It also fills `_importBindingSpecs` — local name -> specifier — for specifiers that are NOT
   * project-local (external packages and node builtins). A project-local specifier (relative,
   * absolute, or a workspace package named in the project's package.json) is EXCLUDED: it names a
   * project module, and a claim over it would launder a resolvable edge as a binding.
   */
  private publishImportedBindingEvidence(
    relationships: ASTEngine.UniversalRelationship[],
  ): void {
    for (const rel of relationships as any[]) {
      if (String(rel?.type ?? "") !== "imports") continue
      const md: Record<string, any> = (rel.metadata ??= {})
      if (md.isReExport === true) continue
      const modulePath = typeof md.module === "string" ? md.module : ""
      if (modulePath.length === 0) continue
      const target = String(rel.target ?? "")
      // The local names this edge binds: the edge spells `<module>:<item>` for external items, the
      // BARE item for a project-local one, and the whole-module binding spelling (<leaf>NUL<module>:*)
      // for `* as ns` / require / side-effect rows (where the local name, if any, is `metadata.alias`).
      const localNames: string[] = []
      const alias =
        typeof md.alias === "string" && md.alias.length > 0 && md.alias !== "*"
          ? md.alias
          : null
      if (md.localBinding === true) {
        if (alias) localNames.push(alias)
        // TS-B2-007: `const { helper: h } = require("m")` binds `h` (item `helper`) — the
        // whole-module edge has no item list, so the destructured names travel beside it.
        if (Array.isArray(md.destructured)) {
          for (const d of md.destructured as Array<{ item?: unknown; local?: unknown }>) {
            if (typeof d?.local === "string" && d.local.length > 0 && d.local !== "*")
              localNames.push(d.local)
          }
        }
      } else {
        const spelled = target.includes("\u0000")
          ? target.slice(target.indexOf("\u0000") + 1)
          : target
        if (spelled.includes(":")) {
          const item = spelled.slice(spelled.lastIndexOf(":") + 1)
          if (item.length > 0 && item !== "*") localNames.push(alias ?? item)
        } else if (isPlainIdentifier(spelled)) {
          localNames.push(alias ?? spelled)
        }
      }
      md.importedBindings = localNames
      // Claimable specifier: NOT project-local. Node builtins are explicitly not project-local
      // (`isProjectLocalSpecifier` returns false for them); external package specifiers are not in
      // the project's package set; relative/absolute/workspace specifiers are.
      if (
        localNames.length > 0 &&
        !this.isProjectLocalSpecifier(modulePath, this._projectPackages)
      ) {
        for (const nm of localNames) {
          if (!this._importBindingSpecs.has(nm))
            this._importBindingSpecs.set(nm, modulePath)
        }
      }
    }
  }

  /**
   * MARK THE EDGES WHOSE TARGET (or whose RECEIVER ROOT) IS A BINDING IMPORTED FROM AN EXTERNAL
   * MODULE with `metadata.importedBinding = { specifier, binding }`.
   *
   * These are exactly the rows the index-side external claims could not reach (an index pass can
   * only claim a binding it built from `module:item` spellings, so namespace imports, shadowed
   * packages and non-indexed runs stayed unresolved). The claim is NOT a resolution: it lands in the
   * gate's `bindOK` column, never in `resolved`, and the arbiter verifies it from this file's own
   * import evidence. Rows already claimed by `markExternalTargets`/the project-index pass are
   * skipped (their existing accounting must not shrink), and a target that names a PUBLISHED
   * declaration is skipped too: the name model may legitimately resolve that row, and a claim over
   * it would steal a resolution into the claim column.
   */
  private applyImportedBindingClaims(
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
  ): number {
    // `symbols` is accepted for symmetry with the other passes and deliberately NOT consulted: the
    // imported-binding claim is read by the arbiter BEFORE every count-based branch (it is the sole
    // authority for its rows), so a same-named declaration elsewhere in the project is exactly the
    // name-model DECOY this claim exists to displace, not a reason to withhold it. A published
    // MEMBER name (`externalHelper.run()` where the file also declares `run()`) is the same case: the
    // claim states where the receiver comes from, and suppressing it would hand the row back to the
    // name model that binds `run` to the wrong class.
    void symbols
    if (this._importBindingSpecs.size === 0) return 0
    let claimed = 0
    for (const rel of relationships as any[]) {
      const label = String(rel?.type ?? "")
      if (label === "imports" || label === "contains") continue
      const md: Record<string, any> = (rel.metadata ??= {})
      if (carriesClaimMarker(md)) continue
      const target = String(rel.target ?? "")
      if (target.length === 0) continue
      const receiverRoot = (() => {
        const callee =
          typeof md.calleeExpression === "string" ? md.calleeExpression : ""
        const dot = callee.indexOf(".")
        return dot > 0 ? callee.slice(0, dot) : ""
      })()
      let binding: string | null = null
      if (isPlainIdentifier(target) && this._importBindingSpecs.has(target))
        binding = target
      else if (
        receiverRoot.length > 0 &&
        isPlainIdentifier(receiverRoot) &&
        this._importBindingSpecs.has(receiverRoot)
      )
        binding = receiverRoot
      if (binding === null) continue
      const specifier = this._importBindingSpecs.get(binding)!
      md.importedBinding = { specifier, binding }
      // Flat scalar mirrors: fixtures can pin scalar metadata (`meta.importedBindingSpecifier`) but
      // cannot pin an object by reference; the object itself is what the arbiter reads.
      md.importedBindingSpecifier = specifier
      md.importedBindingName = binding
      claimed++
    }
    return claimed
  }

  /**
   * COLLECT THIS FILE'S LEXICAL BINDINGS — names bound by something nearer than a published symbol:
   * parameters (incl. destructured/rest/default), type parameters, local declarators, nested
   * function/class declarations inside a function body, catch bindings and loop bindings.
   *
   * Only names INSIDE a function-like body (or a type-parameter list) are collected: a module-scope
   * declaration is a published symbol and its edges may resolve normally. The kind map is carried so
   * a consumer can tell a parameter from a type parameter (`metadata.bindingKind`).
   */
  private collectLocalBindingNames(root: Node): Map<string, string> {
    const out = new Map<string, string>()
    const bindPattern = (pat: Node | null, kind: string) => {
      if (!pat) return
      const walkPat = (p: any) => {
        if (!p) return
        // TYPE PARAMETERS lex as `type_identifier` in this grammar (measured on `class Box<T>`: the
        // name child is `type_identifier`, not `identifier`); requiring only `identifier` left every
        // type-parameter edge bare, which is the same blind spot the receiver collector hit earlier.
        if (
          p.type === "identifier" ||
          p.type === "type_identifier" ||
          p.type === "shorthand_property_identifier" ||
          p.type === "shorthand_property_identifier_pattern"
        ) {
          if (!out.has(p.text)) out.set(p.text, kind)
          return
        }
        if (p.type === "pair_pattern") {
          walkPat(
            p.childForFieldName?.("value") ??
              p.namedChild(1) ??
              p.namedChild(0),
          )
          return
        }
        if (
          p.type === "object_assignment_pattern" ||
          p.type === "assignment_pattern"
        ) {
          walkPat(p.childForFieldName?.("left") ?? p.namedChild(0))
          return
        }
        if (
          p.type === "rest_pattern" ||
          p.type === "object_pattern" ||
          p.type === "array_pattern"
        ) {
          for (let i = 0; i < p.namedChildCount; i++) walkPat(p.namedChild(i))
        }
      }
      walkPat(pat)
    }
    const walk = (n: Node, insideFunction: boolean) => {
      const t = n.type
      let next = insideFunction
      if (t === "type_parameter") {
        const nm = n.childForFieldName("name") ?? n.namedChild(0)
        if (nm && (nm.type === "type_identifier" || nm.type === "identifier"))
          bindPattern(nm, "type_parameter")
      } else if (t === "required_parameter" || t === "optional_parameter") {
        bindPattern(
          n.childForFieldName("pattern") ??
            n.childForFieldName("name") ??
            n.namedChild(0),
          "parameter",
        )
      } else if (
        t === "function_declaration" ||
        t === "generator_function_declaration" ||
        t === "function_expression" ||
        t === "arrow_function" ||
        t === "method_definition"
      ) {
        if (insideFunction) {
          const nm = n.childForFieldName("name") ?? n.namedChild(0)
          if (
            nm &&
            (nm.type === "identifier" || nm.type === "property_identifier")
          )
            bindPattern(
              nm.type === "identifier" ? nm : null,
              "nested_declaration",
            )
        }
        next = true
      } else if (t === "variable_declarator" && insideFunction) {
        bindPattern(n.childForFieldName("name") ?? n.namedChild(0), "local")
      } else if (t === "catch_clause") {
        const pat = n.childForFieldName("parameter") ?? n.namedChild(0)
        bindPattern(pat, "catch_binding")
      } else if (t === "for_in_statement" && insideFunction) {
        const left = n.childForFieldName("left") ?? n.namedChild(0)
        if (left && left.type === "identifier")
          bindPattern(left, "loop_binding")
        else if (left) {
          for (let i = 0; i < left.namedChildCount; i++) {
            const c = left.namedChild(i)
            if (c && c.type === "variable_declarator")
              bindPattern(
                c.childForFieldName("name") ?? c.namedChild(0),
                "loop_binding",
              )
          }
        }
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const child = n.namedChild(i)
        if (child) walk(child, next)
      }
    }
    walk(root, false)
    return out
  }

  /**
   * RE-SPELL THE EDGES THAT TARGET A LOCAL BINDING to the family binding spelling
   * `<callable>\u0000<binding>` and mark them `metadata.localBinding` (D7 local-binding seam).
   *
   * The family publishes no locals/parameters/lambda parameters as symbols, so a bare local name can
   * never name a declaration: the spelled target CANNOT be refuted by the key space, and the arbiter's
   * binding claim verifies it from its own spelling (`verifyBindingClaim`). This is a RE-SPELL of the
   * existing row (the row count does not move; the gate's dedupe key stays one row per edge).
   *
   * Refusals, each measured or contractual: a name the file PUBLISHES is a real symbol (skipped — its
   * edge may resolve); a name bound by an IMPORT is the imported-binding class, not a local one
   * (skipped); a row already carrying a claim/owner marker is left untouched (another author's claim
   * outranks this one); the target must be a plain identifier (a member or qualified spelling is not
   * a local binding).
   */
  private applyLocalBindingSpellings(
    root: Node,
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
  ): number {
    const localBindings = this.collectLocalBindingNames(root)
    if (localBindings.size === 0) return 0
    const published = new Set<string>()
    for (const sym of symbols) {
      if (sym?.name) published.add(String(sym.name))
      // ★ NO REGEX (owner's DONE criterion, 2026-10-23). `.split(/[:.]/)` splits on EACH ':' or '.'
      // and keeps empty segments; `filter(Boolean)` then drops them and `.pop()` takes the last.
      // The scan reproduces that order exactly rather than splitting on the first separator only.
      const leaf = (() => {
        const qn = String(
          (sym as { qualifiedName?: string })?.qualifiedName ?? "",
        )
        const parts: string[] = []
        let cur = ""
        for (const ch of qn) {
          if (ch === ":" || ch === ".") {
            parts.push(cur)
            cur = ""
          } else cur += ch
        }
        parts.push(cur)
        const kept = parts.filter(Boolean)
        return kept.length > 0 ? kept[kept.length - 1] : undefined
      })()
      if (leaf) published.add(leaf)
    }
    const labels = new Set([
      "calls",
      "uses",
      "references",
      "instantiates",
      "extends",
      "implements",
      "decorates",
    ])
    let spelled = 0
    for (const rel of relationships as any[]) {
      const label = String(rel?.type ?? "")
      if (!labels.has(label)) continue
      const md: Record<string, any> = (rel.metadata ??= {})
      if (carriesClaimMarker(md)) continue
      const target = String(rel.target ?? "")
      if (!isPlainIdentifier(target)) continue
      const kind = localBindings.get(target)
      if (kind === undefined) continue
      if (published.has(target) || this._importBindingSpecs.has(target))
        continue
      const source = String(rel.source ?? "")
      if (source.length === 0 || !isPlainIdentifier(source)) continue
      rel.target = `${source}${BINDING_SEP}${target}`
      md.localBinding = true
      md.bindingKind = kind
      spelled++
    }
    return spelled
  }

  /**
   * MARK WHAT THIS FILE PROVABLY CANNOT DECLARE — the lane's missing marking subsystem,
   * bounded to the four proofs that need nothing but the file.
   *
   * ## Why this file, and why now
   *
   * `validation/m14/verification/REAL-TYPESCRIPT-NO-MARKING-SUBSYSTEM-AND-THE-SCOPE-SPLIT.md`
   * records the state this method begins to fix, in this lane's own words: *"Every edge to a
   * dependency member, a Node builtin or a runtime global reads as an UNRESOLVED BINDING
   * instead of being MARKED — the shape the fleet gate calls out."* The edges ARE emitted; the
   * MARK is what is absent, and `script/m14/incoming-gate.ts` reads the mark through
   * `EXTERNAL_KEYS` (`isExternalTarget` among them). So this is the ADDITIVE half of that
   * port: no target, no source, no line and no edge is changed — a `metadata` claim is added
   * to edges whose callee this file can prove it does not bind.
   *
   * ## The five proofs, and the evidence for each
   *
   *   bare callee, test-runner global   `describe(...)`, `expect(...)` — a BARE identifier the
   *                                     file neither declares nor imports, in the pinned table.
   *   bare callee, framework package    `describe(...)` under `import { describe } from
   *                                     "@jest/globals"` — the file DOES bind it, and its own
   *                                     import SPECIFIER says the declaration is in node_modules.
   *                                     (Any export of a pinned package, not only tabled names.)
   *   bare callee, runtime global       `setTimeout(...)`, `Symbol(...)` — same test, pinned
   *                                     language/host table.
   *   member of a runtime global        `Object.keys(...)`, `JSON.stringify(...)` — the
   *                                     receiver text is an identifier in the pinned table and
   *                                     the file does not bind it.
   *   member of a framework call        `expect(x).toEqual(y)` — the receiver is a CALL whose
   *                                     head is a test-runner global or a pinned framework
   *                                     binding, so the receiver's type is the framework's.
   *   type-position lib name            `Date`, `Promise`, `Record` in a type position — the
   *                                     name is in the pinned lib table and unbound here.
   *
   * ## THE TRAP THIS AVOIDS, MEASURED
   *
   * The tempting spelling is the QUALIFIED one (`Object.keys` instead of `keys`), because it
   * "publishes the qualifier". MEASURED on this lane's own 400-file population
   * (`validation/m14/fixtures/typescript/tools/unresolved-census.mts --sim`, the gate's own
   * `classifyEdge` as the judge): retargeting the 263 `receiver.member` edges produced **18
   * refuted claims and 14 claims no check can reach**, where keeping the leaf produced **0 of
   * either** — because `verifyExternalClaim` looks a DOTTED target up by its OWNER (`path`),
   * which a project may well publish, while a DOTLESS target is looked up as itself and only
   * on the branch where the project publishes nothing of that name. So this method NEVER
   * rewrites a target, and it refuses any non-identifier target — the guard is what makes a
   * refutation unreachable rather than merely unobserved.
   *
   * ## What this is NOT
   *
   * It is not a resolution: an edge marked here is NOT counted resolved, by this analyzer or
   * by the arbiter — it moves from "no answer" to "a stated, refutable reason", and the
   * arbiter checks the reason against the project's own key space. It also does not touch
   * production: NO resolver reads `isExternalTarget` (`parallel-indexer.ts` and `engine.ts`
   * carry zero occurrences), so a marker can never suppress a binding in the store.
   *
   * The negative control is structural and worth stating: a name this file DECLARES is never
   * marked, whatever table it is in (`class Map {}`), and an import from a package that is NOT
   * a pinned test framework is never marked either (`import { expect } from "chai-adjacent"`,
   * a workspace package, the project's own `./helpers`).
   */
  private markExternalTargets(
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
  ): number {
    // WHAT THIS FILE BINDS. Three sets, because they answer three different questions:
    //   declaredHere  the file DECLARES the name (symbols) — never mark, whatever an import says;
    //   bound         the file binds the name at all (declarations + import locals) — a binding
    //                 with an UNKNOWN origin is not evidence the name is external;
    //   frameworkBound a binding whose own import SPECIFIER names a pinned test-framework
    //                 package — the file itself says where that declaration lives (node_modules).
    // The lane's own `imports` edges are the evidence, exactly as the java twin's
    // `markExternalTargets` reads its own import list rather than guessing.
    const declaredHere = new Set<string>()
    const bound = new Set<string>()
    const frameworkBound = new Map<string, string>()
    for (const s of symbols) {
      const n = String(s?.name ?? "")
      if (n.length > 0) {
        declaredHere.add(n)
        bound.add(n)
      }
      const q = String((s as { qualifiedName?: string })?.qualifiedName ?? "")
      if (q.length > 0) {
        declaredHere.add(q)
        bound.add(q)
      }
    }
    for (const r of relationships) {
      if (String(r?.type ?? "") !== "imports") continue
      const tgt = String(r?.target ?? "")
      const md = r?.metadata as
        | { module?: unknown; alias?: unknown }
        | undefined
      const module = String(md?.module ?? "")
      if (module.length === 0) continue
      const local = String(
        md?.alias ??
          (tgt.includes(":") ? tgt.slice(tgt.lastIndexOf(":") + 1) : tgt),
      )
      if (local.length > 0 && local !== "*") {
        bound.add(local)
        if (isTestFrameworkModule(module)) frameworkBound.set(local, module)
      }
    }

    let marked = 0
    for (const r of relationships) {
      const target = String(r?.target ?? "")
      if (target.length === 0) continue
      // DOTLESS IDENTIFIERS ONLY — see the docstring's TRAP section. A target with a dot is
      // looked up by its owner, and a claim on it can be refuted; a file (`foo.ts`) or a
      // fragment (`a b`) is refused by the verifier as unreachable. Neither can be earned here.
      if (!isPlainIdentifier(target)) continue
      // A NAME THIS FILE DECLARES is never external — the framework origin cannot outrank the
      // file's own declaration. Otherwise a binding blocks the claim UNLESS its import names a
      // pinned test-framework package, which is the new, stronger proof (see the table).
      if (declaredHere.has(target)) continue
      if (bound.has(target) && !frameworkBound.has(target)) continue
      const fromFramework = frameworkBound.has(target)
      const md = (r.metadata ?? (r.metadata = {})) as Record<string, unknown>
      if (md.isExternalTarget === true) continue
      const t = String(r.type ?? "")
      const callee = String(md.calleeExpression ?? "")
      let reason: string | null = null
      let receiver: string | null = null
      if (t === "calls" || t === "uses" || t === "instantiates") {
        if (callee.length === 0) {
          // No callee text: nothing here can tell the receiver from a local. Refuse.
        } else if (callee === target) {
          if (TS_TEST_RUNNER_GLOBALS.has(target)) reason = "test-runner-global"
          // ANY export of a pinned test package is framework-provided: the specifier is the
          // evidence, not the spelling of the name (`defineConfig` from `vitest/config`).
          else if (fromFramework) reason = "test-runner-global"
          else if (TS_RUNTIME_GLOBALS.has(target)) reason = "runtime-global"
        } else if (callee.endsWith(`.${target}`)) {
          const recv = callee.slice(0, callee.length - target.length - 1)
          if (isPlainIdentifier(recv) && fromFramework) {
            // `jest.fn()`, `vi.fn()`, `sinon.stub()` — a namespace import of a test package.
            reason = "test-runner-global"
            receiver = recv
          } else if (isPlainIdentifier(recv) && !bound.has(recv)) {
            if (TS_RUNTIME_GLOBALS.has(recv)) {
              reason = "builtin-lib-type"
              receiver = recv
            }
          } else {
            // THE RECEIVER IS A CALL: `expect(trace).toEqual`. Only the receiver's HEAD is
            // consulted, and only against the framework tables — a project function's result
            // (`buildThing().assert`) refuses, because `buildThing` is in neither.
            const head = callHeadName(recv)
            if (head !== null) {
              if (frameworkBound.has(head)) {
                reason = "test-runner-global"
                receiver = head
              } else if (!bound.has(head) && TS_TEST_RUNNER_GLOBALS.has(head)) {
                reason = "test-runner-global"
                receiver = head
              }
            }
          }
        }
      } else if (t === "references" || t === "extends" || t === "implements") {
        // A TYPE POSITION: the name is a lib type the compiler ships. `Record`, `Date` and
        // `Promise` are lib types AND plausible project names, which is why the `bound` test
        // above is what decides, and why the arbiter still resolves the edge if the PROJECT
        // declares the name — a marker that the project's own key space can answer is inert.
        // BOTH TABLES: the utility types are `lib.es5.d.ts`'s generics and the runtime table is
        // its value half — `Date`, `Promise`, `Array` arrive in type positions from the same
        // standard library, and one proof covers the two spellings of one origin.
        if (TS_LIB_TYPE_NAMES.has(target) || TS_RUNTIME_GLOBALS.has(target))
          reason = "builtin-lib-type"
      }
      if (reason === null) continue
      md.isExternalTarget = true
      md.externalReason = reason
      if (receiver !== null) md.externalReceiver = receiver
      marked++
    }
    return marked
  }

  private extractIndexSignature(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
  ): void {
    // [key: string]: T
    const ownerInfo = this.scopeManager.getOwnerInfo()

    // Extract the index parameter and value type
    let indexParam = ""
    let valueType = ""

    // Real grammar shape (tree-sitter-typescript): index_signature >
    //   identifier (key name) + type_annotation (value type).
    // The old branches referenced nonexistent node types
    // (index_signature_parameter/formal_parameter), so indexParam stayed
    // empty and valueType captured the KEY name instead of the value type.
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (!child) continue
      if (child.type === "identifier") {
        indexParam = child.text
      } else if (child.type === "type_annotation") {
        valueType = stripLeadingColon(child.text)
      }
    }

    const symbol: ASTEngine.UniversalSymbol = {
      name: `[${indexParam}]`,
      kind: ASTEngine.SymbolKind.Property,
      range: this.nodeRange(node),
      scope: ownerInfo?.ownerName,
      returnType: valueType || "unknown",
      ...ownerInfo,
      metadata: {
        isIndexSignature: true,
        indexParameter: indexParam,
        // The name `[key]` is INVENTED — the source writes `[key: string]`, and
        // `[key]` is not a member any caller can pass, which is why the Vue lane
        // suppresses the same shape on its own inline-type-literal path (VSD34).
        // Declaring it with the m60 surface audit's general mechanism keeps it out
        // of the "name not present in source" channel without an allowlist that
        // would have to enumerate every parameter name. Found via the Vue lane's
        // own audit, where it was the last of 125 findings.
        synthesized: true,
      },
    }

    symbols.push(symbol)
  }

  // W1 (JD18-class): object-literal shorthand methods are members of the
  // object's owning variable. Owner resolution: walk up from the
  // method_definition to the enclosing variable_declarator (const util = {
  // run() {...} } -> owner util). Nested objects inherit the same owner
  // (the outermost binding names the value). The resolver's method_definition
  // branch then attributes calls to the method symbol itself (matching the
  // JS contract: run -> helper, never util -> helper).
  /**
   * TRUE when an object literal's member sits under a variable binding declared inside a
   * CALL-ARGUMENT callback body — the oracle's `ctx === "callback"` (`typescript-contains.ts`).
   * The walk: member -> enclosing `object` literal -> up through the same value wrappers and
   * containers `bindingNameAbove` crosses -> a `variable_declarator` binding the literal -> the
   * nearest enclosing FUNCTION-LIKE ancestor of that declarator -> its parent must be an
   * `arguments` node of a call/new expression. A plain function body (declaration, arrow bound to a
   * variable, class method) is NOT a callback, and the oracle derives no containment there.
   */
  private objectLiteralInCallbackBody(member: Node): boolean {
    let obj: Node | null = member.parent
    while (obj && obj.type !== "object") obj = obj.parent
    if (!obj) return false
    let q: Node | null = obj.parent
    while (
      q &&
      (q.type === "pair" ||
        q.type === "object" ||
        q.type === "array" ||
        q.type === "class" ||
        q.type === "class_body" ||
        q.type === "return_statement" ||
        q.type === "expression_statement" ||
        q.type === "export_statement" ||
        q.type === "as_expression" ||
        q.type === "satisfies_expression" ||
        q.type === "parenthesized_expression" ||
        q.type === "non_null_expression")
    ) {
      q = q.parent
    }
    if (!q || q.type !== "variable_declarator") return false
    let f: Node | null = q.parent
    while (
      f &&
      ![
        "function_declaration",
        "generator_function_declaration",
        "function_signature",
        "function_expression",
        "arrow_function",
        "method_definition",
        "function",
      ].includes(f.type)
    ) {
      f = f.parent
    }
    if (!f) return false
    const args = f.parent?.type === "arguments" ? f.parent : null
    if (!args) return false
    const call = args.parent
    return (
      !!call &&
      (call.type === "call_expression" || call.type === "new_expression")
    )
  }

  private extractObjectLiteralMethod(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
    stack: StackEntry[],
  ): boolean {
    const nameNode = node.childForFieldName("name")
    if (!nameNode) return false
    const name = nameNode.text

    // R7: a get/set pair is ONE property in TypeScript's type system, and the
    // CLASS path already rules that way — its body pre-pass keeps the last
    // declaration of each name. The object-literal path had no such pass, so
    // `{ get size(){}, set size(v){} }` produced TWO `size` symbols sharing one
    // owner, and therefore TWO identical `contains owner -> size` rows: a
    // duplicate symbol, a duplicate edge, and an ambiguous name for every
    // consumer that resolves a member by name. Measured: 1 duplicate row per
    // accessor pair, in both the TypeScript and JavaScript lanes.
    //
    // Keeping the LAST accessor mirrors the class rule exactly. Returning false
    // also leaves the walker to descend into the skipped accessor's body, so its
    // calls are still recorded — against the OWNER, which is what the class path
    // does today (a getter body calling `compute()` yields `calls C -> compute`),
    // so this loses no edge that the class path keeps.
    if (accessorKindOf(node) !== undefined) {
      const parent = node.parent
      if (parent) {
        for (let i = 0; i < parent.namedChildCount; i++) {
          const sib = parent.namedChild(i)
          if (!sib || sib.startIndex <= node.startIndex) continue
          if (
            accessorKindOf(sib) !== undefined &&
            sib.childForFieldName("name")?.text === name
          )
            return false
        }
      }
    }
    // R1: the ownership rule is the twin's, ported verbatim
    // (`containerOwnerName`), so an object-literal member, a class-expression
    // member and a class-declaration member are resolved by ONE contract
    // instead of two hand-rolled walks that disagreed.
    const ownerName = containerOwnerName(node)
    // R10: an UNBOUND literal has no owner, and its members must not borrow the
    // enclosing one. This used to fall back to `getOwnerInfo()`, which is
    // invisible at module level (no scope to inherit) and wrong everywhere
    // else: `class K { go() { return { m(){} } } }` emitted `contains K->m`,
    // telling the graph that class K has a member `m` when `m` belongs to a
    // temporary object one of its methods returns. Measured across both twins
    // (typescript and javascript agree on the false edge, so this is a shared
    // defect, not a divergence) and in every enclosing-scope shape: a method
    // body, a static method, a nested callback, a namespace function.
    //
    // The bound case was always right and is untouched: `const o = { m(){} }`
    // inside a method gives `ownerName === "o"`, and `class K { go() { const o
    // = { m(){} } } }` already emitted no `K->m`. So the fallback was never
    // load-bearing for a literal that HAS a name; it only ever fired for the
    // nameless ones, which is exactly where it invented an owner.
    // TS-R-050: a callback-bound object literal's members still carry the binding as their owner;
    // record the name so the containment pass can emit `contains` even though the binding is not a
    // published symbol (callback locals are not symbols, TS-A3-003).
    if (ownerName && this.objectLiteralInCallbackBody(node)) {
      this._callbackBoundObjectOwners.add(ownerName)
    }
    const ownerInfo = ownerName
      ? {
          ownerName,
          ownerKind: ASTEngine.SymbolKind
            .Constant as unknown as ASTEngine.SymbolKind,
        }
      : undefined
    // Reuse extractMethod for full parity (params, complexity, qualified_calls,
    // taint payloads) with the owner info swapped in afterwards.
    const before = symbols.length
    const ok = this.extractMethod(node, symbols, stack)
    if (ok) {
      for (let i = before; i < symbols.length; i++) {
        const s = symbols[i]
        if (ownerInfo) {
          s.ownerName = ownerInfo.ownerName
          s.ownerKind = ownerInfo.ownerKind
          s.scope = ownerInfo.ownerName
        } else {
          // extractMethod seeds owner/scope from the enclosing scope; clear them
          // so a nameless literal's member is ownerless, which is what the
          // module-level case already produced.
          s.ownerName = undefined
          s.ownerKind = undefined
          s.scope = undefined
        }
      }
      // extractMethod pushed a Method scope named after the METHOD — for
      // object-literal members the body must descend with the method scope
      // (same as class methods), which extractMethod already arranged via
      // its own pushScope. Nothing further here.
    }
    return ok
  }

  private extractStaticBlock(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
    stack: StackEntry[],
  ): boolean {
    const ownerInfo = this.scopeManager.getOwnerInfo()

    const symbol: ASTEngine.UniversalSymbol = {
      name: "static {}",
      kind: ASTEngine.SymbolKind.Method,
      range: this.nodeRange(node),
      scope: ownerInfo?.ownerName,
      isStatic: true,
      ...ownerInfo,
      metadata: {
        isStaticBlock: true,
      },
    }

    symbols.push(symbol)

    // Process static block body
    this.scopeManager.pushScope(ScopeKind.Block, "static", node)
    stack.push({ action: () => this.scopeManager.popScope() })
    for (let i = node.namedChildCount - 1; i >= 0; i--) {
      const child = node.namedChild(i)
      if (child) stack.push({ node: child })
    }
    return true
  }

  private extractNamespace(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
    stack: StackEntry[],
  ): boolean {
    const nameNode = node.childForFieldName("name")
    if (!nameNode) {
      // NAMELESS ambient wrappers (`declare global { ... }`) have no name
      // FIELD at all — bailing here combined with the container no-descent
      // list silently dropped the ENTIRE subtree (jsx.d.ts extracted 0
      // symbols: every global-augmentation interface vanished). Descend
      // into the body so nested declarations are extracted.
      const body = node.childForFieldName("body")
      if (body) {
        stack.push({ node: body })
      } else {
        for (let i = node.namedChildCount - 1; i >= 0; i--) {
          const c = node.namedChild(i)
          if (c) stack.push({ node: c })
        }
      }
      return true
    }
    // String-named modules (`declare module "foo"`) keep their quotes in the
    // AST; strip them so qualified names stay clean.
    const rawName = nameNode.text
    const name =
      rawName.startsWith('"') || rawName.startsWith("'")
        ? rawName.slice(1, -1)
        : rawName
    const exportStatus = isNodeExported(node)
    const modifiers = extractModifiersFromNode(node)

    const symbol: ASTEngine.UniversalSymbol = {
      name,
      kind: ASTEngine.SymbolKind.Namespace,
      range: this.nodeRange(node),
      scope:
        stripTrailingDot(this.scopeManager.buildQualifiedName("")) || undefined,
      visibility: exportStatus.isExported ? "public" : "private",
      comments: this.extractComments(node),
      docstring: adjacentDocstring(node),
      ...this.scopeManager.getOwnerInfo(),
      metadata: {
        isExported: exportStatus.isExported,
        isDeclare: modifiers.isDeclare,
      },
    }

    symbols.push(symbol)
    this.scopeManager.registerSymbol(symbol)

    // Process namespace body
    this.scopeManager.pushScope(ScopeKind.Namespace, name, node)
    stack.push({ action: () => this.scopeManager.popScope() })
    const body = node.childForFieldName("body")
    if (body) stack.push({ node: body })
    return true
  }

  // ========================================================================
  // IMPORT/EXPORT EXTRACTION
  // ========================================================================

  /**
   * The file's imports, plus the three per-FILE facts the payload rules need —
   * in ONE walk (R2c).
   *
   * The signals used to come from a separate full traversal that had to run
   * before symbol extraction, because the taint sink rule asks whether the file
   * imports child_process while it is still building a symbol's payload. Since
   * the import walk needs no symbols, running it FIRST removes the second
   * traversal outright rather than deferring the question: every consumer below
   * reads the signals after this returns, and the `imports` array is unchanged
   * in content and order.
   */
  /** The three per-file facts, keyed on an import's module path. */
  private recordFileSignal(modulePath: string): void {
    if (
      modulePath === "react" ||
      modulePath === "react-dom" ||
      modulePath === "preact" ||
      modulePath === "preact/compat" ||
      modulePath.startsWith("react/") ||
      modulePath.startsWith("preact/")
    ) {
      this._fileSignals.hasReact = true
    }
    if (
      modulePath === "solid-js" ||
      modulePath.startsWith("solid-js/") ||
      modulePath.startsWith("@solidjs/")
    ) {
      this._fileSignals.solidJs = true
    }
    if (modulePath === "child_process" || modulePath === "node:child_process") {
      this._fileSignals.importsChildProcess = true
    }
  }

  private scanImportsAndFileSignals(
    node: Node,
    imports: ASTEngine.ImportInfo[],
  ): void {
    // `require("child_process")` and `await import("child_process")` are the
    // CommonJS and dynamic-import spellings of the same fact, and both hide it
    // in a CALL's argument: there is no import_statement and no
    // import_require_clause, so neither the imports walk nor the signal scan
    // that preceded it could see them. The consequence was a false NEGATIVE in
    // the taint sink rule — `const { execSync } = require("child_process")`
    // followed by a bare `execSync` produced no sink, because the rule's
    // evidence that a bare exec is Node's own never arrived. The callee must be
    // the bare `require` identifier or the `import` keyword; `foo.require(...)`
    // is somebody else's method and is deliberately excluded.
    if (node.type === "call_expression") {
      const callee = node.childForFieldName("function")
      if (
        callee &&
        (callee.type === "import" ||
          (callee.type === "identifier" && callee.text === "require"))
      ) {
        const firstArg = node.childForFieldName("arguments")?.namedChild(0)
        if (firstArg && firstArg.type === "string") {
          this.recordFileSignal(stringContent(firstArg))
        }
      }
    }

    // JSX presence is the React signal the Rules-of-Hooks gate needs.
    if (
      node.type === "jsx_element" ||
      node.type === "jsx_self_closing_element"
    ) {
      this._fileSignals.hasReact = true
    } else if (node.type === "import_require_clause") {
      // `import cp = require("child_process")` — here the node IS the module
      // string, which is why the old standalone scan read it separately.
      this.recordFileSignal(stringContent(node))
    }
    if (node.type === "import_statement") {
      const sourceNode = importStatementSource(node)
      if (!sourceNode) return

      const modulePath = stringContent(sourceNode)
      // `import m = require("./m")` IS a require: same edge shape, same default
      // rule, so it is recorded as one rather than as an ES import with no items.
      if (isImportRequireClause(node)) {
        const clauseNode = node.namedChildren.find(
          (c: any) => c && c.type === "import_require_clause",
        )
        const bindNode = clauseNode?.namedChildren?.find(
          (c: any) => c && c.type === "identifier",
        )
        imports.push({
          module: modulePath,
          items: ["*"],
          isDefault: !!bindNode,
          range: this.nodeRange(node),
          metadata: { type: "require" },
        })
        return
      }
      const items = extractImportItems(node)
      const clause = extractImportClause(node)
      this.recordFileSignal(modulePath)

      // Resolve actual module path
      const resolvedPath =
        this.moduleResolver?.resolveModulePath(modulePath, this.currentFile) ||
        modulePath

      imports.push({
        module: modulePath,
        items,
        isDefault: !!clause.defaultImport,
        alias: clause.namespaceImport,
        range: this.nodeRange(node),
        metadata: {
          resolvedPath,
        },
      })
    }

    // Dynamic `import()` and CommonJS `require()` are BOTH module dependencies,
    // and the javascript twin records both. typescript recorded only the dynamic
    // form, so every `require` dependency in a TypeScript file was missing from
    // the module graph — silent, because nothing reported it: the file's imports
    // were simply short. Measured on the tracked corpus this is the second-largest
    // edge class, and `require` is how build shims, `.d.ts`-adjacent code and
    // older Node packages actually pull a dependency in. This repository's own
    // shims do it (`require("child_process")`, `require("bun:sqlite")`).
    if (node.type === "call_expression") {
      const callee = node.childForFieldName("function")
      const isImportCall =
        !!callee &&
        (callee.type === "import" ||
          (callee.type === "identifier" && callee.text === "import"))
      const isRequireCall =
        !!callee && callee.type === "identifier" && callee.text === "require"
      if (isImportCall || isRequireCall) {
        const args = node.childForFieldName("arguments")
        if (args && args.namedChildCount > 0) {
          const pathArg = args.namedChild(0)
          // `literalModulePath`, for the reason in the helper: a template
          // specifier with a substitution is COMPUTED, and the literal prefix
          // `stringContent` would return is not a module. The relationship pass
          // below reads the same helper, so the `imports` array and the
          // `imports` edges cannot disagree about whether a specifier is one.
          const modulePath = pathArg ? literalModulePath(pathArg) : undefined
          if (modulePath) {
            imports.push({
              module: modulePath,
              items: ["*"],
              isDefault: isRequireCall ? requireBindsDefault(node) : false,
              range: this.nodeRange(node),
              ...(isRequireCall ? { metadata: { type: "require" } } : {}),
            })
          }
        }
      }
    }

    // Recurse
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child) {
        this.scanImportsAndFileSignals(child, imports)
      }
    }
  }

  private extractExports(
    node: Node,
    exports: ASTEngine.ExportInfo[],
    symbols: ASTEngine.UniversalSymbol[],
    insideAmbient: boolean = false,
  ): void {
    if (node.type === "export_statement") {
      // Check for default export
      const isDefault = this.hasToken(node, "default")
      let foundNamed: boolean = false
      // Names exported by THIS statement (used for re-export dependency
      // records — see the sourceNode block below).
      const namesFromThisStatement: string[] = []
      // THE NAMESPACE-EXPORT LOCAL BINDING — `export * as ns from "./ns"`.
      //
      // THE NAME ASKED FOR IS `*` (the WHOLE MODULE) and the LOCAL BINDING `ns` rides `alias`,
      // which is the field `brain_import.imported_as` is read for. Recording `items: ["ns"]`
      // instead asks "./ns" for a name "./ns" does not export — it is a question with no answer,
      // and the import table is the table the module graph is built from. (The re-export's EXPORT
      // name is still `ns` — that is a different question, and it is answered by the exports
      // edge, which is unaffected.)
      let namespaceAlias: string | undefined

      // Check for re-exports (export { x } from "y")
      const sourceNode = node.childForFieldName("source")

      // Find exported names
      for (let i = 0; i < node.namedChildCount; i++) {
        const child = node.namedChild(i)
        if (!child) continue

        if (child.type === "export_clause") {
          // Named exports: export { a, b as c }
          for (let j = 0; j < child.namedChildCount; j++) {
            const specifier = child.namedChild(j)
            if (specifier && specifier.type === "export_specifier") {
              const name = specifier.childForFieldName("name")
              const alias = specifier.childForFieldName("alias")

              if (name) {
                foundNamed = true
                const exportName = alias?.text || name.text
                namesFromThisStatement.push(exportName)
                exports.push({
                  name: exportName,
                  // `export { x as default }` IS the default export form; recording isDefault:false
                  // made every reader treat it as a named export of a binding literally called
                  // `default` (probe p2.ts exportAliasDefault).
                  isDefault: exportName === "default",
                  range: this.nodeRange(specifier),
                })
              }
            }
          }
        } else if (child.type === "namespace_export") {
          // `export * as ns from "./m"` — the re-exported name is the
          // namespace alias. (The '*' token is INSIDE namespace_export, so
          // a bare hasToken('*') check on the statement misses this shape.)
          const nameNode = child.namedChild(child.namedChildCount - 1)
          if (nameNode) {
            foundNamed = true
            namespaceAlias = nameNode.text
            namesFromThisStatement.push(nameNode.text)
            exports.push({
              name: nameNode.text,
              isDefault: false,
              range: this.nodeRange(child),
            })
          }
        } else if (
          child.type === "function_declaration" ||
          child.type === "function_signature" ||
          child.type === "generator_function_declaration" ||
          child.type === "class_declaration" ||
          child.type === "abstract_class_declaration" ||
          child.type === "interface_declaration" ||
          child.type === "type_alias_declaration" ||
          child.type === "enum_declaration" ||
          child.type === "internal_module" ||
          child.type === "module"
        ) {
          // THE EXPORTED DECLARATION FORMS THE FIRST EMITTER MISSED, each measured on the grammar:
          //   `export namespace container {}`   -> internal_module (the namespace NAME is exported)
          //   `export abstract class A {}`      -> abstract_class_declaration
          //   `export function f(): T;`         -> function_signature (the ambient/signature form)
          // A `declare module "x"` child carries a STRING name — that names no exported symbol.
          // A SUPERSEDED OVERLOAD SIGNATURE is not a separate export (TS-A2-003): the group exports
          // ONE name, so `export function parse(a: string): number; export function parse(a: any) {…}`
          // must not emit two `exports (file)->parse` rows (the later duplicate renders in the store
          // as a duplicate edge with a different line). `foundNamed` is still set: the group IS a
          // named export, so the `export default` fallback below must not add a synthetic `default`.
          if (this._overloadSignaturesToSkip?.has(child.startIndex)) {
            foundNamed = true
            continue
          }
          const nameNode =
            child.childForFieldName("name") ?? child.namedChild(0)
          if (nameNode && nameNode.type !== "string") {
            foundNamed = true
            exports.push({
              name: nameNode.text,
              isDefault,
              type: declarationKindName(child.type),
              range: this.nodeRange(child),
            })
          }
        } else if (child.type === "ambient_declaration") {
          // `export declare function f(): void` / `export declare const x: number` — the exported
          // name is inside the ambient wrapper, one level down. A wrapper around a STRING-named
          // `module "x"` names no symbol, which is why the string test below is on the inner node.
          const inner = child.namedChild(0)
          if (inner) {
            if (
              inner.type === "function_signature" ||
              inner.type === "function_declaration" ||
              inner.type === "class_declaration" ||
              inner.type === "abstract_class_declaration" ||
              inner.type === "interface_declaration" ||
              inner.type === "enum_declaration" ||
              inner.type === "type_alias_declaration"
            ) {
              const nameNode =
                inner.childForFieldName("name") ?? inner.namedChild(0)
              if (nameNode && nameNode.type !== "string") {
                foundNamed = true
                exports.push({
                  name: nameNode.text,
                  isDefault,
                  type: declarationKindName(inner.type),
                  range: this.nodeRange(inner),
                })
              }
            } else if (
              inner.type === "lexical_declaration" ||
              inner.type === "variable_declaration"
            ) {
              for (let j = 0; j < inner.namedChildCount; j++) {
                const declarator = inner.namedChild(j)
                if (!declarator || declarator.type !== "variable_declarator")
                  continue
                const nameNode =
                  declarator.childForFieldName("name") ??
                  declarator.namedChild(0)
                if (nameNode && nameNode.type === "identifier") {
                  foundNamed = true
                  exports.push({
                    name: nameNode.text,
                    isDefault,
                    type: "variable",
                    range: this.nodeRange(declarator),
                  })
                }
              }
            }
          }
        } else if (
          child.type === "lexical_declaration" ||
          child.type === "variable_declaration"
        ) {
          // export const x = ...
          for (let j = 0; j < child.namedChildCount; j++) {
            const declarator = child.namedChild(j)
            if (declarator && declarator.type === "variable_declarator") {
              const nameNode = declarator.childForFieldName("name")
              if (nameNode && nameNode.type === "identifier") {
                foundNamed = true
                exports.push({
                  name: nameNode.text,
                  isDefault,
                  type: "variable",
                  range: this.nodeRange(declarator),
                })
              }
            }
          }
        } else if (child.type === "identifier" && isDefault) {
          // export default identifier
          foundNamed = true
          exports.push({
            name: child.text,
            isDefault: true,
            range: this.nodeRange(child),
          })
        }
      }

      if (isDefault && !foundNamed) {
        exports.push({
          name: "default",
          isDefault: true,
          type: "default_export_expression",
          range: this.nodeRange(node),
        })
      }

      // Re-exports record a module dependency: `export { X } from "./mod"`
      // The analyzer surface includes this in `imports` via a synthetic
      // ImportInfo with `reExport: true`. Names are collected from THIS
      // statement's children during the pass above — an earlier version
      // re-scanned the global exports array by line-range overlap, which
      // fabricated cross-module items when two export statements shared a
      // line (minified/bundled code): `export { alpha } from "./m1";
      // export { beta } from "./m2"` claimed alpha came from m2.
      if (sourceNode) {
        const modulePath = stringContent(sourceNode)
        const reExportedNames = namesFromThisStatement.slice()
        // Star ONLY when the statement actually has one. An EMPTY clause
        // (`export {} from "./m"` — exports nothing) previously misfired
        // as a star re-export because !foundNamed was the only signal.
        if (reExportedNames.length === 0 && this.hasToken(node, "*")) {
          reExportedNames.push("*")
        }
        if (reExportedNames.length > 0) {
          // A NAMESPACE EXPORT asks the module for the MODULE, so the name ASKED FOR is `*` and
          // the local binding rides `alias` — see `namespaceAlias` above. The other re-export
          // shapes ask for the NAMES they list, and are unaffected.
          const askedFor =
            namespaceAlias !== undefined ? ["*"] : reExportedNames
          this._pendingReExportImports.push({
            module: modulePath,
            items: askedFor,
            ...(namespaceAlias !== undefined ? { alias: namespaceAlias } : {}),
            isDefault: false,
            range: this.nodeRange(node),
            metadata: { reExport: true },
          })
        }
      }
    }

    // Recurse
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (!child) continue
      // A NAMESPACE/MODULE IS A CLOSED EXPORT BOUNDARY (TS-A-011). `namespace N { export
      // function f(){} }` exports f from N, NOT from the module — the module-level export is N
      // (only if written `export namespace N`). Descending into the namespace's body emitted
      // module-level `exports (file)->f` for an inner export, a wrong edge the fixture
      // `namespace-member-export-boundary` does not forbid.
      //
      // AN AMBIENT WRAPPER IS NOT THAT BOUNDARY (TS-R-032, round 2). `declare global { namespace
      // JSX { export interface Element {} } }` and `declare module "x" { export interface Foo {} }`
      // are global/module AUGMENTATIONS: the declarations merge into a namespace every importing
      // module already carries, so the TS differential oracle derives their names as exports
      // (`deriveTypeScriptExportTruth` walks every `export_statement`), and the wave-8 blanket
      // skip of `ambient_declaration` turned jsx.d.ts's five global JSX members into new MISSING
      // rows. The boundary stays for a REAL namespace body; it is lifted only under an ambient
      // wrapper.
      const ambientHere = child.type === "ambient_declaration"
      const namespaceBoundary =
        child.type === "internal_module" ||
        child.type === "module_declaration" ||
        child.type === "namespace_declaration" ||
        child.type === "module"
      if (namespaceBoundary && !insideAmbient) continue
      this.extractExports(child, exports, symbols, insideAmbient || ambientHere)
    }
  }

  // ========================================================================
  // RELATIONSHIP EXTRACTION - All 10 relationship types
  // ========================================================================

  private extractRelationships(
    node: Node,
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
    exports: ASTEngine.ExportInfo[],
    receiverFacts: ReceiverFacts,
    importedNames: Set<string>,
  ): void {
    // 1. Extract inheritance (extends) relationships from classes
    this.extractInheritanceRelationships(symbols, relationships)

    // 2. Extract implementation relationships
    this.extractImplementsRelationships(symbols, relationships)

    // 3. Extract call relationships (and, in the same walk, instantiations)
    this.extractCallRelationships(
      node,
      relationships,
      symbols,
      receiverFacts,
      importedNames,
    )

    // 4. Extract usage/reference relationships
    this.extractUsageRelationships(node, relationships, symbols, receiverFacts)

    // 6. Extract decorator relationships
    this.extractDecoratorRelationships(symbols, relationships)

    // 7. Extract override relationships
    this.extractOverrideRelationships(symbols, relationships)

    // 8. Extract import relationships
    this.extractImportRelationships(node, relationships, symbols)

    // 9. Extract export relationships
    this.extractExportRelationships(exports, relationships, symbols)
  }

  /**
   * M59 (#825): the `line_number` field for a relationship, taken from the node
   * that CARRIES THE NAME the edge is about.
   *
   * typescript and javascript start where java did: **0 lines on every
   * relationship** — measured by the M59 oracle at 40 files/language before this
   * round: typescript 0 of 444, javascript 0 of 5,818, vue 0 of 3,940, svelte 0 of
   * 526, and the oracle could not even run its mutation self-test because no
   * line-bearing relationship existed. The contract is inherited from scala's
   * corrected reference, not re-invented, and it is one sentence: **the line
   * belongs to the name, never to the construct that contains it.** A
   * `call_expression` starts at its RECEIVER (scala mechanism 1), a type
   * expression's start is not the line of the types inside it (mechanism 2), and
   * a definition node can start at its decorators. So callers pass the NAME node,
   * and this returns nothing at all when there is none — never `0`, because
   * #820/#821 made `0` mean "unknown" to every reader and unknown must be absent.
   *
   * `fallback` exists only for sites whose construct has no name-bearing child.
   */
  private lineField(
    nameNode: Node | null | undefined,
    fallback?: Node | null,
  ): { line_number?: number } {
    const n = nameNode ?? fallback
    return n ? { line_number: n.startPosition.row + 1 } : {}
  }

  private extractInheritanceRelationships(
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
  ): void {
    for (const symbol of symbols) {
      if (
        symbol.kind === ASTEngine.SymbolKind.Class ||
        symbol.kind === ASTEngine.SymbolKind.Interface
      ) {
        const extendsTypes = symbol.metadata?.extends as string[] | undefined
        // M59 (#825): the base NAME's line, parallel to the name list (absent
        // when the heritage collector could not locate a node for it — unknown
        // must be absent, never `0`).
        const extendsLines = symbol.metadata?.extendsLines as
          | number[]
          | undefined
        if (extendsTypes) {
          for (let i = 0; i < extendsTypes.length; i++) {
            const baseType = extendsTypes[i]
            // A MISSING type (error recovery, `interface I extends {}`) has text "" — an includes a
            // target that names nothing, so it is not published. The parallel line list keeps its
            // index only for entries that are published, so a skipped name never borrows a line.
            if (baseType === undefined || baseType.trim().length === 0) continue
            relationships.push({
              source: symbol.name,
              target: baseType,
              type: ASTEngine.RelationshipType.Extends,
              confidence: 1.0,
              ...(extendsLines?.[i] ? { line_number: extendsLines[i] } : {}),
              metadata: {
                sourceKind: symbol.kind,
              },
            })
          }
        }
      }
    }
  }

  private extractImplementsRelationships(
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
  ): void {
    for (const symbol of symbols) {
      if (symbol.kind === ASTEngine.SymbolKind.Class) {
        const implementsTypes = symbol.metadata?.implements as
          | string[]
          | undefined
        // M59 (#825 discipline): the interface NAME's line, parallel to the name
        // list and absent when the collector could not locate a node for it —
        // unknown is absent, never `0`.
        const implementsLines = symbol.metadata?.implementsLines as
          | number[]
          | undefined
        if (implementsTypes) {
          for (let i = 0; i < implementsTypes.length; i++) {
            const iface = implementsTypes[i]
            if (iface === undefined || iface.trim().length === 0) continue
            relationships.push({
              source: symbol.name,
              target: iface,
              type: ASTEngine.RelationshipType.Implements,
              confidence: 1.0,
              ...(implementsLines?.[i]
                ? { line_number: implementsLines[i] }
                : {}),
              metadata: {},
            })
          }
        }
      }
    }
  }

  /**
   * M59 (#861): is this node written in DECORATOR position?
   *
   * A decorator is METADATA on the symbol it decorates, not a call or a
   * reference made by whoever lexically encloses it. The family already rules
   * this way: the JVM analyzers attach annotations as `decorators` metadata and
   * emit no call/reference from them, and the python oracle documents the same
   * rule (PYD1 — "the analyzer treats decorators as metadata on the decorated
   * symbol, not runtime call edges", with its oracle skipping the positions to
   * match). typescript was the exception: because a decorator is syntactically
   * a call expression inside the class body, `@inject("db")` produced
   * `calls Service -> inject` AND `references Service -> inject` from the CLASS
   * — so a class appeared to call a decorator it never mentions in its body —
   * alongside the correct `references pool -> inject` that
   * extractDecoratorRelationships emits from the decorated member.
   *
   * The walk stops at the enclosing statement/declaration boundary rather than
   * walking to the root: a decorator on a METHOD cannot make the method's own
   * body a decorator position (its decorators are siblings of
   * method_definition, never ancestors of the body).
   */
  /**
   * Whether the file being analyzed contains any `decorator` node. Set once per
   * `analyze`; see the short-circuit in `inDecoratorPosition` for the measurement.
   */
  private hasAnyDecoratorNode = false

  /** Statement-level function OVERLOAD GROUPS to skip (TS-A2-003, round 2). A bodyless declaration
   *  (`function parse(a: string): T;`) followed by the implementation is one declaration with N
   *  signatures; the class path already keeps ONLY the implementation (`extractClass`'s
   *  `lastDeclarationOfMethod`), so `class A { m():void; m(){} }` has one symbol. The statement-level
   *  path had no equivalent: `function parse(a: string): number; function parse(a: any) {…}` emitted
   *  TWO `parse` symbols, TWO `exports (file)->parse` rows and TWO `contains` rows for one declaration.
   *  Keyed by the signature node's startIndex. */
  private _overloadSignaturesToSkip: Set<number> | null = null

  /** Every statement-level overload group: name -> the node that KEEPS the declaration. A body-bearing
   *  declaration wins over its signatures; among signature-only declarations the last one is kept
   *  (the implementation, when present). A signature-only group with NO implementation keeps its LAST
   *  signature (a `.d.ts` overload set, where every member is a declaration of the same function).
   *  Only siblings in the SAME statement block are grouped: separate namespaces/functions may each
   *  declare their own `parse`. */
  private collectStatementOverloadGroups(rootNode: Node): Map<number, Node> {
    const keep = new Map<number, Node>()
    const bodyOf = (node: Node): Node | null => {
      const d = declOf(node)
      return d ? d.childForFieldName("body") : null
    }
    const declOf = (node: Node): Node | null => {
      const isFn = (x: Node | null): boolean => {
        if (!x) return false
        const t = String(x.type)
        return (
          t === "function_declaration" ||
          t === "generator_function_declaration" ||
          t === "function_signature"
        )
      }
      if (isFn(node)) return node
      // `export function …` / `export default function …`
      if (node.type === "export_statement") {
        const d = node.childForFieldName("declaration")
        if (d && isFn(d)) return d
      }
      // `declare function …;` is an ambient_declaration wrapping a function_signature, so the
      // signatures of one `.d.ts` overload set live under SEPARATE ambient wrappers and must
      // still group (probe r2-tree7.ts).
      if (node.type === "ambient_declaration") {
        const d = node.namedChild(0)
        if (d && isFn(d)) return d
      }
      return null
    }
    const visit = (n: Node): void => {
      // Group the direct children of a statement block / program.
      if (n.type === "statement_block" || n.type === "program") {
        const groups = new Map<string, Node[]>()
        for (let i = 0; i < n.namedChildCount; i++) {
          const child = n.namedChild(i)
          if (!child) continue
          const d = declOf(child)
          if (!d) continue
          const name = d.childForFieldName("name")?.text
          if (!name) continue
          const list = groups.get(name) ?? []
          list.push(child)
          groups.set(name, list)
        }
        for (const list of groups.values()) {
          if (list.length < 2) continue
          const withBody = list.filter((c) => bodyOf(c))
          // A second same-named declaration WITH a body is a re-declaration, not an overload group —
          // only an overload group has signatures before at most one body.
          if (withBody.length > 1) continue
          const keepNode = withBody.length === 1 ? withBody[0] : list[list.length - 1]
          for (const node of list) {
            if (node === keepNode) continue
            const d = declOf(node)
            if (d) keep.set(d.startIndex, node)
          }
        }
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) visit(c)
      }
    }
    visit(rootNode)
    return keep
  }

  /**
   * Is `node` a DECORATOR boundary? Used as the terminating condition of
   * `inDecoratorPosition`.
   *
   * PERF: this used to climb `.parent` from every node, and web-tree-sitter
   * implements `.parent` with a WASM DESCENDANT SEARCH (`ts_node_child_with_descendant`),
   * so the climb was O(depth) expensive calls per node and O(n x depth) per
   * traversal — measured at 5.2% of total wall clock on the vue lane's profile,
   * because a Vue SFC's TypeScript blocks go through this exact walk. The flag is
   * now THREADED down the recursion instead of recomputed: a decorator child sets
   * it true, any boundary sets it false, otherwise it is inherited. Same answer
   * (the decorator on a METHOD is a sibling of `method_definition`, never an
   * ancestor of the body), one boolean per node instead of a walk per node.
   */
  private isDecoratorBoundary(nodeType: string): boolean {
    return (
      nodeType === "class_declaration" ||
      nodeType === "abstract_class_declaration" ||
      nodeType === "class" ||
      nodeType === "function_declaration" ||
      nodeType === "method_definition" ||
      nodeType === "statement_block" ||
      nodeType === "program"
    )
  }

  /**
   * The decorator-position flag for a CHILD of `n`: a decorator opens the region,
   * a boundary closes it, anything else inherits. Pure and total, so the traversal
   * needs no ancestor bookkeeping beyond this one argument.
   */
  private nextDecoratorFlag(n: Node, inherited: boolean): boolean {
    if (n.type === "decorator") return true
    if (this.isDecoratorBoundary(n.type)) return false
    return inherited
  }

  private inDecoratorPosition(n: Node, ancestorInDecorator?: boolean): boolean {
    // BOTH FIXES ARE KEPT, and they are complementary rather than competing.
    //
    // The threading flag above removes the per-node ancestor walk for files that DO
    // use decorators. This short-circuit removes it for files that do NOT, which is
    // the majority: no `decorator` node anywhere in the tree means no decorator
    // ancestor is reachable, so the walk below cannot return `true` for any node.
    // One pre-pass with an early exit decides it.
    //
    // The measurements differ because the two lanes profiled different corpora — this
    // side measured 133.7 `.type` reads per node and 32.1% of samples on
    // `HttpConnection.test.ts` (12,054 nodes), the other measured 5.2% of wall clock
    // on the vue lane. Neither number is wrong and neither subsumes the other, so the
    // union keeps both guards: the global one first, then the threaded one.
    if (!this.hasAnyDecoratorNode) return false
    if (ancestorInDecorator !== undefined) return ancestorInDecorator
    let p: Node | null = n.parent
    while (p) {
      if (p.type === "decorator") return true
      if (this.isDecoratorBoundary(p.type)) return false
      p = p.parent
    }
    return false
  }

  /**
   * RECEIVER TYPES for a member call, read off the syntax — the input to the STORE'S OWN
   * member-owner channel (`metadata.owner`, read by `src/ast/member-owner-resolution.ts` and
   * called from both resolution paths in `parallel-indexer.ts`).
   *
   * Measured 2026-10-17 on a three-file program (src/used.ts, src/orphan.ts, src/main.ts; both
   * classes declare `run`, and main does `const c = new UsedClass(); return c.run()`): the call
   * published nothing but the LEAF NAME `run`, so the store's name-based binding picked
   * `src/orphan.ts:run` — a file main never imports — at confidence 0.9, and bb_graph served it as
   * a callee while the true `src/used.ts:run` edge was absent. `verify-patterns` caught the
   * symptom: orphan.ts could never be reported as an orphaned file because a fabricated edge
   * "referenced" it. The repair is the channel the store already has: a `calls`/`uses` row
   * carrying `metadata.owner` is re-resolved by `resolveMemberTargetsByOwner` inside that class,
   * and its NAME binding is WITHDRAWN, so a wrong name binding is replaced by the receiver's own.
   *
   * FOUR SYNTACTIC FORMS STATE THE TYPE, and each carries its evidence class on the row
   * (`metadata.ownerEvidence`) so the channel's coverage can be priced per form rather than
   * guessed at:
   *
   *   const c = new UsedClass()        -> c: UsedClass          evidence "assignment"
   *   const c: UsedClass = make()      -> c: UsedClass          evidence "annotation"
   *   function f(c: UsedClass)         -> c: UsedClass          evidence "param"
   *   this.field.m() (field: UsedClass)-> the field's type      evidence "this"
   *
   * `this.field` is resolved one hop: the call's receiver is `this.<field>` and the field's OWN
   * declared type is read from the class body. A field map whose entries disagree (two classes in
   * one file declaring the same field name with different types) is DROPPED whole, not picked
   * between — the same rule the local map uses.
   *
   * Deliberately NOT included: assignment after declaration, `as` casts, factory return types
   * (a call's return type is not in the same file's syntax), destructuring patterns (no single
   * variable), and receiver chains deeper than one `this.` hop. Each needs flow analysis this
   * pass does not have, and a WRONG owner is worse than no owner — the store WITHDRAWS the name
   * binding for an owner-carrying row and then declines if the owner does not resolve, so a bad
   * owner deletes a correct binding instead of improving it.
   *
   * MEASURED ON REAL CODE (graphql-js/src, 24,801 `calls` rows, full re-index of a fresh copy both
   * arms, 2026-10-17, for the `new`+annotation forms only): 958 rows carried a receiver type; of
   * the 493 whose target resolves inside a class, 493/493 agree with the receiver
   * (owner-consistent). The cost is visible and was counted the same way: 423 rows the name
   * binding had resolved became UNRESOLVED, and of those, 404 had landed in a DIFFERENT class than
   * the receiver (`Array.push` bound to QueueExecutorOptions.push; `Map.get` bound to spyOn.get),
   * 16 on a free function, and only 3 in the receiver's own class. Those 423 are built-in
   * receivers the index does not model (Array 214, Map 107, AbortController 60, Set 48), so the
   * honest answer for them is "no target symbol", not a stranger.
   */
  private collectLocalReceiverTypes(root: Node): ReceiverFacts {
    const locals = new Map<string, ReceiverTypeHint>()
    // ── THE SCOPE MAPS. A local binding belongs to the SCOPE it is written in, and a lookup
    // walks OUTWARD from the row's own scope. Without this, two unrelated functions that bind
    // the same name with different types DELETE each other's entry (the conflict rule is
    // written for shadowing WITHIN one scope) and BOTH lose their owner. MEASURED instance and
    // the falsifier: `validation/m14/fixtures/typescript/owner-scope-shadowing.ts`.
    const localsByScope = new Map<
      number,
      Map<string, ReceiverTypeHint | null>
    >()
    const scopeParent = new Map<number, number>()
    const scopedFacts = { localsByScope, scopeParent }
    const scopeOf = (node: Node | null | undefined) => this.scopeIdOf(node)
    const declarationScope = (node: Node) =>
      this.scopeIdOf(node, node.parent?.type === "variable_declaration")
    const buildScopeTree = (node: Node): void => {
      for (let i = 0; i < node.namedChildCount; i++) {
        const c = node.namedChild(i)
        if (!c) continue
        if (
          RECEIVER_FUNCTION_SCOPES.has(c.type) ||
          RECEIVER_BLOCK_SCOPES.has(c.type)
        ) {
          scopeParent.set(c.startIndex + 1, scopeOf(c.parent))
        }
        buildScopeTree(c)
      }
    }
    buildScopeTree(root)
    const classFields = new Map<string, ReceiverTypeHint>()
    /**
     * FIELD FACTS ARE KEYED BY CLASS INSTANCE, which is what `thisFieldOwner` returns
     * (`<startIndex>:instance`) — a key that only means anything INSIDE ONE FILE. A parameter
     * property's declared type is collected here and attached to the field AFTER the class-field
     * walk, by (owner key, field name), so the instance key never has to be reconstructed from a
     * class NAME.
     */
    const parameterPropertyTypes: {
      classNode: Node
      name: string
      type: string
      parameter: Node
    }[] = []
    const topLevelClasses = new Map<string, Node | null>()
    const typeMembers = new Map<string, Map<string, string>>()
    const elementTypes = new Map<number, Map<string, string>>()
    const localTypeArgs = new Map<number, Map<string, (string | null)[]>>()
    const recordFact = <T>(
      values: Map<number, Map<string, T>>,
      scope: number,
      name: string,
      value: T,
    ): void => {
      let bindings = values.get(scope)
      if (!bindings) values.set(scope, (bindings = new Map()))
      bindings.set(name, value)
    }
    const typeParams = new Map<string, string[]>()
    const returnTypes = new Map<number, Map<string, string | null>>()
    const enumMembers = new Map<string, Set<string>>()
    const classMemberNames = new Map<string, Set<string>>()
    const methodReturns = new Map<string, Map<string, string>>()
    const namespaceMemberNames = new Map<string, Set<string>>()
    const conflictedLocals = new Set<string>()
    const conflictedFields = new Set<string>()
    /** THE PER-SCOPE CONFLICT SET — a name ambiguous WITHIN one scope. Sibling scopes do not
     *  conflict with each other (that was the measured defect). */
    const conflictedByScope = new Map<number, Set<string>>()
    /** DESTRUCTURED bindings: `function f({ worker }: Settings)` / `const { worker } = cfg`. Their
     *  binding's type is the TYPE MEMBER's type, which is known only after the class/interface walk
     *  has recorded `typeMembers`, so they are resolved after the walk rather than guessed during it. */
    const pendingPatterns: {
      pattern: Node
      ownerType: string
      evidence: string
    }[] = []
    /**
     * TWO-PHASE COLLECTION. Several of the D7 classes read facts DECLARED ELSEWHERE IN THE FILE — a
     * factory's annotated return type (`makeWidget(): Widget` may be declared after the call), an
     * enum's members, a class's type parameters, a typed source for a destructuring. A single
     * in-order walk resolves them against whatever it has seen so far, so which classes fire depends
     * on source order: measured on the class fixtures, `const w = makeWidget()` carried NO owner when
     * the factory was declared below it and DID when above. Phase 1 collects the declaration facts;
     * phase 2 (below) re-reads the deferred sites in source order against the COMPLETE fact set.
     */
    const pendingDeclarators: Node[] = []
    const pendingFields: Node[] = []
    const inferredFields: {
      key: string
      owner: string | null
      name: string
      isStatic: boolean
    }[] = []
    const pendingAssignments: Node[] = []
    const bindingDeclarations = new Map<string, Node>()
    const declaredBindings = new Set<string>()
    const invalidatedBindings = new Set<string>()
    const writeSites = new Map<string, Node[]>()
    const bindingKey = (scope: number, name: string) => `${scope}:${name}`
    const declarationBindingNames = (node: Node | null): string[] => {
      if (!node) return []
      if (
        ["identifier", "shorthand_property_identifier_pattern"].includes(
          node.type,
        )
      )
        return [node.text]
      if (node.type === "pair_pattern")
        return declarationBindingNames(node.childForFieldName("value"))
      if (
        ["assignment_pattern", "object_assignment_pattern"].includes(node.type)
      )
        return declarationBindingNames(node.childForFieldName("left"))
      if (
        [
          "object_pattern",
          "array_pattern",
          "rest_pattern",
          "parenthesized_expression",
        ].includes(node.type)
      ) {
        return node.namedChildren.flatMap((child) =>
          declarationBindingNames(child),
        )
      }
      return []
    }
    const bindingScope = (node: Node, name: string): number | undefined => {
      let scope: number | undefined = scopeOf(node)
      while (scope !== undefined) {
        if (localsByScope.get(scope)?.has(name)) return scope
        scope = scopeParent.get(scope)
      }
      return undefined
    }
    const pendingForIn: Node[] = []
    const pendingDestructured: { pattern: Node; sourceName: string }[] = []
    /** First declaration wins; a second declaration with a DIFFERENT type drops the name from
     *  the map entirely (shadowing makes the file-level answer ambiguous, and a wrong owner is
     *  worse than none — see the docstring).
     *
     *  **AND THE CONFLICT IS PER SCOPE.** The rule above is written for shadowing WITHIN one
     *  scope, and it was applied FILE-WIDE, which made two unrelated functions that bind the same
     *  name delete each other's entry (the measured `result` instance in the `ReceiverFacts`
     *  docstring). `recordLocal` therefore keeps the conflict per scope: a name bound in two
     *  SIBLING scopes with different types is two different bindings, not one ambiguous one.
     *
     *  THE FLAT `locals` MAP IS KEPT AS A DERIVED VIEW for the readers that do not know the
     *  row's scope: it holds the FIRST binding of each name across the file, which is what a
     *  scope-unaware reader can honestly use (and the pre-fix behaviour).
     */
    const record = (
      into: Map<string, ReceiverTypeHint>,
      conflicted: Set<string>,
      name: string,
      type: string,
      evidence: string,
    ) => {
      if (conflicted.has(name)) return
      const previous = into.get(name)
      if (previous === undefined) into.set(name, { type, evidence })
      else if (previous.type !== type) {
        into.delete(name)
        conflicted.add(name)
      }
    }
    const localBindings = (scope: number) => {
      let bindings = localsByScope.get(scope)
      if (!bindings) localsByScope.set(scope, (bindings = new Map()))
      return bindings
    }
    const declareLocal = (scope: number, name: string): void => {
      const bindings = localBindings(scope)
      if (!bindings.has(name)) bindings.set(name, null)
    }
    const declarePattern = (scope: number, pattern: Node | null): void => {
      if (!pattern) return
      if (
        ["identifier", "shorthand_property_identifier_pattern"].includes(
          pattern.type,
        )
      ) {
        declareLocal(scope, pattern.text)
      } else if (pattern.type === "pair_pattern") {
        declarePattern(scope, pattern.childForFieldName("value"))
      } else if (
        ["assignment_pattern", "object_assignment_pattern"].includes(
          pattern.type,
        )
      ) {
        declarePattern(scope, pattern.childForFieldName("left"))
      } else if (
        ["array_pattern", "object_pattern", "rest_pattern"].includes(
          pattern.type,
        )
      ) {
        for (const child of pattern.namedChildren) declarePattern(scope, child)
      }
    }
    const recordLocal = (
      scope: number,
      name: string,
      type: string,
      evidence: string,
    ): void => {
      if (
        invalidatedBindings.has(bindingKey(scope, name)) ||
        conflictedByScope.get(scope)?.has(name)
      )
        return
      const bindings = localBindings(scope)
      const previous = bindings.get(name)
      if (!previous) {
        bindings.set(name, { type, evidence })
        if (!locals.has(name)) locals.set(name, { type, evidence })
      } else if (previous.type !== type) {
        bindings.set(name, null)
        let conflicted = conflictedByScope.get(scope)
        if (!conflicted) conflictedByScope.set(scope, (conflicted = new Set()))
        conflicted.add(name)
      }
    }
    const recordReturn = (
      scope: number,
      name: string,
      type: string | null,
    ): void => {
      const previous = returnTypes.get(scope)
      recordFact(
        returnTypes,
        scope,
        name,
        previous?.has(name) && previous.get(name) !== type ? null : type,
      )
    }
    const callableAnnotation = (node: Node): string | null => {
      const annotation = this.typeAnnotationNode(node)?.namedChild(0)
      return annotation?.type === "function_type"
        ? this.callableReturnAnnotation(annotation)
        : null
    }
    // ── PHASE 1: declaration facts that do not depend on other deferred facts ──────────────────
    const stack: Node[] = [root]
    while (stack.length) {
      const n = stack.pop()!
      if (n.type === "variable_declarator") {
        pendingDeclarators.push(n)
        const binding = n.childForFieldName("name")
        declarePattern(declarationScope(n), binding)
        for (const name of declarationBindingNames(binding)) {
          const key = bindingKey(declarationScope(n), name)
          bindingDeclarations.set(key, n)
          if (this.typeAnnotationNode(n)) declaredBindings.add(key)
        }
        if (binding?.type === "identifier") {
          const value = n.childForFieldName("value")
          const annotated = this.typeAnnotationNode(n)
          const ret = annotated
            ? callableAnnotation(n)
            : value &&
                ["arrow_function", "function_expression"].includes(value.type)
              ? this.callableReturnAnnotation(value)
              : null
          recordReturn(declarationScope(n), binding.text, ret)
        }
      } else if (n.type === "catch_clause") {
        const parameter = n.childForFieldName("parameter")
        declarePattern(scopeOf(n), parameter)
      } else if (
        n.type === "public_field_definition" ||
        n.type === "property_signature"
      ) {
        pendingFields.push(n)
      } else if (
        [
          "assignment_expression",
          "augmented_assignment_expression",
          "update_expression",
        ].includes(n.type)
      ) {
        pendingAssignments.push(n)
      } else if (n.type === "for_in_statement") {
        pendingForIn.push(n)
        if (
          n.children.some(
            (child) => child && ["const", "let", "var"].includes(child.type),
          )
        ) {
          declarePattern(
            this.scopeIdOf(
              n,
              n.children.some((child) => child?.type === "var"),
            ),
            n.childForFieldName("left"),
          )
        } else {
          pendingAssignments.push(n)
        }
      } else if (
        n.type === "function_declaration" ||
        n.type === "generator_function_declaration" ||
        n.type === "method_definition" ||
        n.type === "method_signature" ||
        n.type === "function_signature"
      ) {
        const nameNode = n.childForFieldName("name") ?? n.namedChild(0)
        // Methods do not bind a bare factory name in the surrounding lexical scope.
        if (
          nameNode?.type === "identifier" &&
          [
            "function_declaration",
            "function_signature",
            "generator_function_declaration",
          ].includes(n.type)
        ) {
          const scope = scopeOf(n.parent)
          declareLocal(scope, nameNode.text)
          recordReturn(
            scope,
            nameNode.text,
            n.type === "generator_function_declaration"
              ? null
              : this.callableReturnAnnotation(n),
          )
        }
        // C11b: a CLASS METHOD's annotated return type, so `this.b().c()` is typed by the
        // method's own annotation (one hop, same-file). Only `method_definition` nodes with a
        // return annotation and an enclosing class name are recorded; a bare function is already
        // covered by `returnTypes` (C5).
        if (n.type === "method_definition" && nameNode) {
          const methodOwner = this.enclosingTypeName(n)
          const methodReturn =
            methodOwner && nameNode
              ? this.callableReturnAnnotation(n)
              : null
          if (methodOwner && methodReturn) {
            const byMethod = methodReturns.get(methodOwner) ?? new Map<string, string>()
            if (!byMethod.has(nameNode.text)) byMethod.set(nameNode.text, methodReturn)
            methodReturns.set(methodOwner, byMethod)
          }
        }
        // C8: a class's declared member names — the proof that `Cls.staticM()` names THIS class's
        // member rather than a same-named thing elsewhere.
        if (
          nameNode &&
          (nameNode.type === "property_identifier" ||
            nameNode.type === "identifier" ||
            // A `#private` METHOD is a declared member too (TS-A2-002, round 2): its symbol keeps
            // the `#` spelling, so `this.#other()` must find it in this set or the `this` receiver
            // is refused and the row carries `typescriptUnresolvedReceiver` although the class
            // declares `#other` one line away.
            nameNode.type === "private_property_identifier")
        ) {
          const owner = this.enclosingTypeName(n)
          if (owner) {
            const members = classMemberNames.get(owner) ?? new Set<string>()
            members.add(nameNode.text)
            classMemberNames.set(owner, members)
          }
        }
      } else if (
        n.type === "class_declaration" ||
        n.type === "abstract_class_declaration" ||
        n.type === "interface_declaration"
      ) {
        const nameNode = n.childForFieldName("name") ?? n.namedChild(0)
        const container =
          n.parent?.type === "export_statement" ? n.parent.parent : n.parent
        if (
          n.type !== "interface_declaration" &&
          container?.type === "program" &&
          nameNode
        ) {
          topLevelClasses.set(
            nameNode.text,
            topLevelClasses.has(nameNode.text) ? null : n,
          )
        }
        // C4: the class's declared TYPE PARAMETERS, in order, so an instantiated `Box<Widget>` can
        // substitute `T -> Widget` for members typed `T`.
        const tp = this.childOfType(n, "type_parameters")
        if (nameNode && tp) {
          const names: string[] = []
          for (let i = 0; i < tp.namedChildCount; i++) {
            const c = tp.namedChild(i)
            if (!c || c.type !== "type_parameter") continue
            const nm = c.childForFieldName("name") ?? c.namedChild(0)
            if (nm) names.push(nm.text)
          }
          if (names.length > 0 && !typeParams.has(nameNode.text))
            typeParams.set(nameNode.text, names)
        }
        if (nameNode && !classMemberNames.has(nameNode.text))
          classMemberNames.set(nameNode.text, new Set())
      } else if (n.type === "enum_declaration") {
        // C7: enum name -> declared member names, so an enum-valued local/field names the enum type.
        const nameNode = n.childForFieldName("name") ?? n.namedChild(0)
        const body =
          n.childForFieldName("body") ?? n.namedChild(n.namedChildCount - 1)
        if (nameNode && body) {
          const members = enumMembers.get(nameNode.text) ?? new Set<string>()
          for (let i = 0; i < body.namedChildCount; i++) {
            const m = body.namedChild(i)
            if (!m) continue
            const nm =
              m.type === "enum_assignment"
                ? (m.childForFieldName("name") ?? m.namedChild(0))
                : m
            if (
              nm &&
              (nm.type === "property_identifier" || nm.type === "identifier")
            )
              members.add(nm.text)
          }
          enumMembers.set(nameNode.text, members)
        }
      } else if (
        n.type === "internal_module" ||
        n.type === "module" ||
        n.type === "module_declaration" ||
        n.type === "namespace_declaration"
      ) {
        // NAMESPACE MEMBER SET (TS-R-028): a namespace's exported members are a receiver's owner
        // candidates for `N.f()`. Only the namespace's own body is scanned; nested namespaces are
        // their own entries.
        const nameNode = n.childForFieldName("name") ?? n.namedChild(0)
        const body = n.childForFieldName("body")
        if (nameNode && body) {
          const members = namespaceMemberNames.get(nameNode.text) ?? new Set<string>()
          for (let i = 0; i < body.namedChildCount; i++) {
            const m = body.namedChild(i)
            if (!m) continue
            // An exported statement may wrap the declaration (`export function f`).
            const decl =
              m.type === "export_statement"
                ? (m.childForFieldName("declaration") ?? m.namedChild(m.namedChildCount - 1))
                : m
            if (!decl) continue
            const nm = decl.childForFieldName?.("name") ?? decl.namedChild?.(0)
            // A `type_identifier` is the NAME NODE of a class/interface/enum/type inside a
            // namespace (`namespace Ns { export class B {} }` -> B is a type_identifier). The
            // namespace receiver proof admitted only identifier/property_identifier, so `Ns.B`
            // in `new Ns.B()` / `extends Ns.B` was never a proven member and the row carried
            // `typescriptUnresolvedReceiver` with no owner, while `Ns.x` on a const did resolve.
            if (
              nm &&
              (nm.type === "identifier" ||
                nm.type === "property_identifier" ||
                nm.type === "type_identifier")
            )
              members.add(nm.text)
            else if (decl.type === "variable_declaration" || decl.type === "lexical_declaration") {
              for (let j = 0; j < decl.namedChildCount; j++) {
                const d = decl.namedChild(j)
                if (!d || d.type !== "variable_declarator") continue
                const vn = d.childForFieldName("name")
                if (vn && vn.type === "identifier") members.add(vn.text)
              }
            }
          }
          namespaceMemberNames.set(nameNode.text, members)
        }
      } else if (
        n.type === "required_parameter" ||
        n.type === "optional_parameter"
      ) {
        const pattern =
          n.childForFieldName("pattern") ??
          n.childForFieldName("name") ??
          n.namedChild(0)
        declarePattern(scopeOf(n), pattern)
        if (this.typeAnnotationNode(n)) {
          for (const name of declarationBindingNames(pattern))
            declaredBindings.add(bindingKey(scopeOf(n), name))
        }
        if (pattern && pattern.type === "identifier") {
          declareLocal(scopeOf(n), pattern.text)
          recordReturn(scopeOf(n), pattern.text, callableAnnotation(n))
          const type = this.annotationTypeName(n)
          // THE PARAMETER'S SCOPE — the scope of the function the parameter BELONGS to. A
          // parameter is bound in its function's scope, and the call sites that use it are in the
          // SAME function's body, so the two must agree. `scopeOf(n)` on a parameter node returns
          // the nearest enclosing function-like ancestor, which IS the parameter's own function
          // (the function node is an ancestor of the parameter node) — so the scope is right, and
          // the LOOKUP must be in the same scope. The measured regression (param 1,092 -> 865)
          // was therefore NOT here; it is at the lookup, and it is fixed by the scope walk.
          if (type) {
            // A type parameter annotation resolves to its CONSTRAINT (TS-A3-009): `t: T` under
            // `<T extends HasId>` states `HasId`; an unconstrained `T` states nothing (so the
            // row stays unresolved rather than carrying an owner named `T`).
            const resolved = this.hasEnclosingTypeParameter(n, type)
              ? this.typeParameterConstraintType(n, type)
              : type
            if (resolved) recordLocal(scopeOf(n), pattern.text, resolved, "param")
          }
          // C3: a parameter annotated `Widget[]` names its ELEMENT type, so `items[0].m()` is typed.
          const ann = this.typeAnnotationNode(n)
          const elementType = ann ? this.elementTypeOfAnnotation(ann) : null
          if (elementType)
            recordFact(elementTypes, scopeOf(n), pattern.text, elementType)
          const args = ann ? this.typeArgsOfAnnotation(ann) : null
          if (args && args.length > 0)
            recordFact(localTypeArgs, scopeOf(n), pattern.text, args)
        } else if (pattern && pattern.type === "object_pattern") {
          const ownerType = this.annotationTypeName(n)
          if (ownerType)
            pendingPatterns.push({ pattern, ownerType, evidence: "param" })
        }
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const child = n.namedChild(i)
        if (child) stack.push(child)
      }
    }

    // Same-file, top-level, bare-name inheritance has an unambiguous lexical parent.
    // Dynamic/qualified parents and nested scopes need stronger binding evidence.
    const classParents = new Map<number, number>()
    const ownClassMembers = new Map<string, Set<string>>()
    const privateClassMembers = new Set<string>()
    for (const node of topLevelClasses.values()) {
      if (!node) continue
      const body = node.childForFieldName("body")
      for (const member of body?.namedChildren ?? []) {
        if (!member) continue
        const name = member.childForFieldName("name")
        if (!name) continue
        // Parameter properties are own fields even when their type is unknown.
        // They must block an inherited hint; ordinary constructor parameters do not.
        if (name.text === "constructor") {
          for (const parameter of member.childForFieldName("parameters")
            ?.namedChildren ?? []) {
            if (
              !parameter ||
              !parameter.children.some(
                (child) =>
                  child &&
                  ["public", "private", "protected", "readonly"].includes(
                    child.text,
                  ),
              )
            )
              continue
            const pattern =
              parameter.childForFieldName("pattern") ??
              parameter.childForFieldName("name")
            if (pattern?.type !== "identifier") continue
            const owner = `${node.startIndex}:instance`
            const names = ownClassMembers.get(owner) ?? new Set<string>()
            names.add(pattern.text)
            ownClassMembers.set(owner, names)
            if (extractModifiersFromNode(parameter).isPrivate)
              privateClassMembers.add(`${owner}:${pattern.text}`)
            // A PARAMETER PROPERTY IS A FIELD THE FILE DECLARES, and its type is written on the
            // parameter. It was recorded as an own MEMBER (so an inherited field cannot shadow it)
            // but never as a TYPED member, so `class A { constructor(private svc: Service) {} }`
            // + `this.svc.run()` produced NO owner, while the plain-field spelling
            // (`svc: Service` in the class body) already resolved through the `this` evidence
            // class. MEASURED on `test/fixtures/m45-studio/src/services/order-service.ts`: at HEAD
            // all six `this.inventory.*` / `this.pricing.*` calls carried `typescriptUnresolvedReceiver`
            // and the store withdrew them; with the type read, all six carry
            // `owner=InventoryService|PricingService`. SIX rows on that file, 5 of them the whole
            // in-corpus population of the shape (see the lane report).
            const parameterType = this.annotationTypeName(parameter)
            if (parameterType)
              parameterPropertyTypes.push({
                classNode: node,
                name: pattern.text,
                type: parameterType,
                parameter,
              })
          }
        }
        const side = extractModifiersFromNode(member).isStatic
          ? "static"
          : "instance"
        const owner = `${node.startIndex}:${side}`
        const names = ownClassMembers.get(owner) ?? new Set<string>()
        names.add(
          [
            "property_identifier",
            "private_property_identifier",
            "identifier",
          ].includes(name.type)
            ? name.text
            : "*",
        )
        ownClassMembers.set(owner, names)
        if (
          name.type === "private_property_identifier" ||
          extractModifiersFromNode(member).isPrivate
        ) {
          privateClassMembers.add(`${owner}:${name.text}`)
        }
      }
      const heritage = this.childOfType(node, "class_heritage")
      const clause = heritage
        ? this.childOfType(heritage, "extends_clause")
        : null
      const parentName = clause?.namedChild(0)
      if (
        parentName &&
        ["identifier", "type_identifier"].includes(parentName.type)
      ) {
        const parent = topLevelClasses.get(parentName.text)
        if (parent) classParents.set(node.startIndex, parent.startIndex)
      }
    }
    const declaringField = (owner: string, name: string): string | null => {
      const [offset, side] = owner.split(":")
      let current: number | undefined = Number(offset)
      const seen = new Set<number>()
      while (current !== undefined && !seen.has(current)) {
        seen.add(current)
        const candidate = `${current}:${side}`
        const names = ownClassMembers.get(candidate)
        if (names?.has(name) || names?.has("*")) {
          if (
            candidate !== owner &&
            privateClassMembers.has(`${candidate}:${name}`)
          )
            return null
          return candidate
        }
        current = classParents.get(current)
      }
      return null
    }

    // `var` loops share their function binding. A second loop declaration or a
    // pre-existing declaration writes that same variable rather than creating a local.
    const varLoops = new Map<string, Node[]>()
    for (const loop of pendingForIn) {
      if (!loop.children.some((child) => child?.type === "var")) continue
      const scope = this.scopeIdOf(loop, true)
      for (const name of declarationBindingNames(
        loop.childForFieldName("left"),
      )) {
        const key = bindingKey(scope, name)
        const loops = varLoops.get(key) ?? []
        loops.push(loop)
        varLoops.set(key, loops)
      }
    }
    for (const [key, loops] of varLoops) {
      if (loops.length > 1 || bindingDeclarations.has(key))
        pendingAssignments.push(...loops)
    }

    // Resolve every write to its lexical binding, including destructuring, updates,
    // logical assignments and writes in closures. Do not preserve initializer evidence
    // for mutable inferred bindings: this pass does not compute a control-flow graph.
    for (const assignment of pendingAssignments) {
      const left =
        assignment.childForFieldName("left") ??
        assignment.childForFieldName("argument")
      for (const name of declarationBindingNames(left)) {
        const scope = bindingScope(assignment, name)
        if (scope === undefined) continue
        const key = bindingKey(scope, name)
        const sites = writeSites.get(key) ?? []
        sites.push(assignment)
        writeSites.set(key, sites)
        returnTypes.get(scope)?.delete(name)
        if (!declaredBindings.has(key)) invalidatedBindings.add(key)
      }
    }

    // ── PHASE 2: the deferred sites, in SOURCE ORDER, against the complete fact set ────────────
    const order = (nodes: Node[]) =>
      nodes.slice().sort((a, b) => a.startIndex - b.startIndex)
    // (a) FIELDS — annotation, `new X()`, or an enum member; and the type-member table every
    // destructured/one-hop class reads.
    for (const n of order(pendingFields)) {
      const nameNode = n.childForFieldName("name") ?? n.namedChild(0)
      if (
        !nameNode ||
        ![
          "property_identifier",
          "identifier",
          "private_property_identifier",
        ].includes(nameNode.type)
      )
        continue
      // A CLASS'S DECLARED MEMBERS INCLUDE ITS FIELDS, not only its methods.
      //
      // `classMemberNames` is the proof that a receiver names THIS class's member rather than
      // a same-named thing elsewhere, and it was populated ONLY from method-shaped nodes. So a
      // class with `private name = "x"` reported the member set `{greet}` and every
      // `this.name` read was refused: measured on the `#816` fixture, `Greeter.greet`'s
      // `this.name` row carried `typescriptUnresolvedReceiver` and was withdrawn
      // `withdrawn-unproven-receiver` even though the class declares the field one line up.
      //
      // Static and instance members go to the SAME set, which is deliberate: the set answers
      // "does this class declare this member", and the instance-vs-static distinction is
      // carried by the caller's own check (`enclosingClassForThis` reports `isStatic` and the
      // C8 branch already required the member to exist). What the set must NOT do is accept a
      // name the class does not declare at all, which is the precision this set exists for.
      {
        const fieldOwner = this.enclosingTypeName(n)
        if (fieldOwner) {
          const members = classMemberNames.get(fieldOwner) ?? new Set<string>()
          members.add(nameNode.text)
          classMemberNames.set(fieldOwner, members)
        }
      }
      const value = n.childForFieldName("value")
      const enumType = value ? this.enumMemberType(value, enumMembers) : null
      const rawFieldType = this.typeAnnotationNode(n)
        ? this.annotationTypeName(n)
        : null
      // TS-A3-009: a field annotated with the class's own type parameter (`w!: T` under
      // `class C<T extends W>`) resolves to the constraint (W) for the RECEIVER facts; the raw
      // declared member type must stay in `typeMembers` so C4 generic propagation can substitute
      // it with the instantiated argument (`Box<Widget>` -> `b.value` is Widget).
      const resolvedFieldType =
        rawFieldType && this.hasEnclosingTypeParameter(n, rawFieldType)
          ? this.typeParameterConstraintType(n, rawFieldType)
          : rawFieldType
      const type = rawFieldType ?? (this.initialiserNewType(n) ?? enumType)
      const receiverType = resolvedFieldType ?? type
      const fieldOwner = this.thisFieldOwner(n)
      if (receiverType && fieldOwner && !this.hasEnclosingTypeParameter(n, receiverType)) {
        record(
          classFields,
          conflictedFields,
          `${fieldOwner}:${nameNode.text}`,
          receiverType,
          enumType ? "enum" : "this",
        )
      }
      const ownerType = this.enclosingTypeName(n)
      if (fieldOwner && type && !this.typeAnnotationNode(n)) {
        inferredFields.push({
          key: `${fieldOwner}:${nameNode.text}`,
          owner: ownerType,
          name: nameNode.text,
          isStatic: extractModifiersFromNode(n).isStatic,
        })
      }
      if (ownerType && type && !extractModifiersFromNode(n).isStatic) {
        // FIRST WRITER WINS, and the guard is PER MEMBER NAME — which is enough for TypeScript's
        // declaration merging: two `interface Settings { ... }` blocks merge into ONE type and
        // contribute DIFFERENT member names, so both are recorded. MEASURED on a two-block
        // fixture: both members resolved before and after any change here, so a "drop the entry
        // on conflict" rule would have had no population and could only remove owners on a
        // construct the language rejects anyway. Kept as-is deliberately.
        const byMember = typeMembers.get(ownerType) ?? new Map<string, string>()
        if (!byMember.has(nameNode.text)) byMember.set(nameNode.text, type)
        typeMembers.set(ownerType, byMember)
      }
    }
    // (a2) PARAMETER PROPERTIES — `constructor(private svc: Service) {}` declares the FIELD `svc`
    // with the type written on the parameter. Attached here rather than during the class-body scan
    // because the field tables are keyed by class INSTANCE, which only exists once the class nodes
    // are known (`thisFieldOwner`).
    //
    // WHY THIS IS A MISS AND NOT A REFUSAL: the interface spelling of the same declaration
    // (`interface A { svc: Service }`) already typed `this.<field>.m()` through the `this` evidence
    // class; a parameter property declared the same member with the same written type and produced
    // NO owner, so the row was withdrawn as an unproven receiver. The source states the type in
    // both spellings; only one was read.
    for (const p of parameterPropertyTypes) {
      const instanceKey = `${p.classNode.startIndex}:instance`
      const staticOwner = extractModifiersFromNode(p.parameter).isStatic
      if (staticOwner) continue
      if (this.hasEnclosingTypeParameter(p.classNode, p.type)) continue
      const previous = classFields.get(`${instanceKey}:${p.name}`)
      if (previous === undefined)
        classFields.set(`${instanceKey}:${p.name}`, {
          type: p.type,
          evidence: "param-property",
        })
      else if (previous.type !== p.type) {
        classFields.delete(`${instanceKey}:${p.name}`)
        conflictedFields.add(`${instanceKey}:${p.name}`)
      }
      // THE SAME ATTACHMENT FOR THE NAME-KEYED MEMBER TABLE, which is what a member chain
      // (`cfg.<paramProperty>.m()` and the destructuring path) reads: the class NAME is the key
      // there, and the declaration merging rule above applies unchanged.
      const className = enclosingTypeDeclName(p.parameter)
      if (className) {
        const byMember = typeMembers.get(className) ?? new Map<string, string>()
        const previousType = byMember.get(p.name)
        if (previousType === undefined) byMember.set(p.name, p.type)
        else if (previousType !== p.type) byMember.delete(p.name)
        typeMembers.set(className, byMember)
      }
    }

    // (b) DECLARATORS — the C1/C2/C3/C4/C6/C7 initialiser and annotation classes.
    for (const n of order(pendingDeclarators)) {
      const nameNode = n.childForFieldName("name") ?? n.namedChild(0)
      const value = n.childForFieldName("value")
      if (nameNode && nameNode.type === "identifier") {
        // C6 THE `as`-CAST CLASS — `const w = x as Widget`: the cast states the type, and it is
        // the strongest same-line evidence available (`x` itself may be an untyped union).
        const castType = value ? this.castTypeName(value) : null
        // C5 FACTORY-RETURN TYPING — `const w = makeWidget()` where `makeWidget` is declared in
        // this file with a return annotation. A call whose callee has no annotated return type
        // states nothing; the initializer's own later members would be a guess.
        const factoryType =
          value && value.type === "call_expression"
            ? this.factoryReturnType(value, returnTypes, scopedFacts)
            : null
        // C7 ENUM-MEMBER RECEIVERS — `const status = Status.Active`: the initialiser names a
        // declared enum's declared member, so the local's type is the ENUM.
        const enumType = value ? this.enumMemberType(value, enumMembers) : null
        const isNew = value !== null && value.type === "new_expression"
        // PRECEDENCE: an EXPLICIT annotation is the binding's declared type and beats every
        // inferred form (`const d: Widget = make()` is an `annotation`, not a `factory` row); a cast
        // and an enum member initialiser are explicit statements about the VALUE; a same-file
        // factory's return annotation and a `new` are the remaining proofs of the value's type.
        // The evidence class records WHICH statement produced the owner, so the order is part of the
        // published contract rather than an accident of evaluation.
        const annotatedRaw = this.annotationTypeName(n)
        // TS-A3-009: a type-parameter annotation resolves to its CONSTRAINT (`const x: T` under
        // `<T extends HasId>` states HasId); an unconstrained T states nothing.
        const annotated =
          annotatedRaw && this.hasEnclosingTypeParameter(n, annotatedRaw)
            ? this.typeParameterConstraintType(n, annotatedRaw)
            : annotatedRaw
        if (this.typeAnnotationNode(n)) {
          if (annotated)
            recordLocal(
              declarationScope(n),
              nameNode.text,
              annotated,
              isNew ? "assignment" : "annotation",
            )
        } else if (castType)
          recordLocal(declarationScope(n), nameNode.text, castType, "cast")
        else if (factoryType)
          recordLocal(
            declarationScope(n),
            nameNode.text,
            factoryType,
            "factory",
          )
        else if (enumType)
          recordLocal(declarationScope(n), nameNode.text, enumType, "enum")
        else {
          const declaredType = this.declaratorTypeName(n)
          if (declaredType)
            recordLocal(
              declarationScope(n),
              nameNode.text,
              declaredType,
              isNew ? "assignment" : "annotation",
            )
        }
        // C3/C4: element type and generic instantiation arguments stated by the declaration.
        const ann = this.typeAnnotationNode(n)
        const elementType = ann
          ? this.elementTypeOfAnnotation(ann)
          : value && value.type === "new_expression"
            ? this.elementTypeOfNew(value)
            : null
        if (
          elementType &&
          !invalidatedBindings.has(
            bindingKey(declarationScope(n), nameNode.text),
          )
        )
          recordFact(
            elementTypes,
            declarationScope(n),
            nameNode.text,
            elementType,
          )
        const args = ann
          ? this.typeArgsOfAnnotation(ann)
          : value && value.type === "new_expression"
            ? this.typeArgsOfNew(value)
            : null
        if (
          args &&
          args.length > 0 &&
          !invalidatedBindings.has(
            bindingKey(declarationScope(n), nameNode.text),
          )
        )
          recordFact(localTypeArgs, declarationScope(n), nameNode.text, args)
      } else if (nameNode && nameNode.type === "object_pattern") {
        const ownerType = this.annotationTypeName(n)
        if (ownerType)
          pendingPatterns.push({
            pattern: nameNode,
            ownerType,
            evidence: "annotation",
          })
        else if (value && value.type === "identifier")
          pendingDestructured.push({
            pattern: nameNode,
            sourceName: value.text,
          })
      }
    }
    // Admit one standalone initialization in the declaration's own block. Conditional,
    // repeated, nested-scope and compound writes cannot establish a single owner here.
    for (const n of order(pendingAssignments)) {
      const left = n.childForFieldName("left")
      const right = n.childForFieldName("right")
      if (
        n.type !== "assignment_expression" ||
        left?.type !== "identifier" ||
        !right
      )
        continue
      const scope = bindingScope(n, left.text)
      if (scope === undefined) continue
      const key = bindingKey(scope, left.text)
      const declaration = bindingDeclarations.get(key)
      if (
        !declaration ||
        declaration.childForFieldName("value") ||
        writeSites.get(key)?.length !== 1
      )
        continue
      if (this.annotationTypeName(declaration)) continue
      // A declared `unknown` can be narrowed by one assignment; `any` and union
      // annotations retain their unsupported declared type instead of borrowing the RHS.
      const annotation = this.typeAnnotationNode(declaration)
      if (annotation && annotation.namedChild(0)?.text !== "unknown") continue
      const statement = n.parent
      if (
        statement?.type !== "expression_statement" ||
        scopeOf(statement.parent) !== scope ||
        !["statement_block", "program"].includes(
          statement.parent?.type ?? "",
        ) ||
        declaration.endIndex > n.startIndex
      )
        continue
      const assigned = this.initialiserTypeName(right, returnTypes, scopedFacts)
      if (assigned) {
        invalidatedBindings.delete(key)
        recordLocal(scope, left.text, assigned, "assignment")
        const hint = localBindings(scope).get(left.text)
        if (hint) hint.availableFrom = n.endIndex
      }
    }
    // (e) C3 ELEMENT BINDING — `for (const item of items)` types `item` as `items`' element type.
    for (const n of order(pendingForIn)) {
      const right =
        n.childForFieldName("right") ?? n.namedChild(n.namedChildCount - 1)
      const elem = right
        ? right.type === "identifier"
          ? (lookupReceiverFact(
              scopedFacts,
              elementTypes,
              scopeOf(n),
              right.text,
            ) ?? null)
          : this.elementTypeOfNew(right)
        : null
      if (!elem) continue
      const left = n.childForFieldName("left") ?? n.namedChild(0)
      if (!left) continue
      const binders: string[] = []
      if (left.type === "identifier") binders.push(left.text)
      else {
        for (let i = 0; i < left.namedChildCount; i++) {
          const c = left.namedChild(i)
          if (!c) continue
          if (c.type === "variable_declarator") {
            const nm = c.childForFieldName("name") ?? c.namedChild(0)
            if (nm && nm.type === "identifier") binders.push(nm.text)
          } else if (c.type === "identifier") binders.push(c.text)
        }
      }
      const declaration = n.children.some(
        (child) => child && ["const", "let", "var"].includes(child.type),
      )
      for (const b of binders) {
        const scope = declaration
          ? this.scopeIdOf(
              n,
              n.children.some((child) => child?.type === "var"),
            )
          : bindingScope(n, b)
        if (scope !== undefined) recordLocal(scope, b, elem, "element")
      }
    }
    // (f) C3b ARRAY-METHOD CALLBACK PARAMETERS (TS-A3-002, round 3) — `items.forEach(it => it.go())`
    // where `items: W[]`. The callback's parameter IS an element of `items`, so it is typed like
    // the `for (const it of items)` binding above. Without it the callback body's call was
    // emitted with `typescriptUnresolvedReceiver` and no owner although the annotation states the
    // element type (probe r3-matrix4.ts forEachCallback/mapCallback/filterCallback/findCallback).
    // Only a BARE identifier parameter of the callback is typed; a destructured parameter would
    // need the element type's own member table and is left alone (precision over coverage).
    {
      const callbackMethods = new Set([
        "forEach",
        "map",
        "filter",
        "find",
        "findLast",
        "some",
        "every",
        "flatMap",
        "sort",
      ])
      const visitCallbacks = (n: Node): void => {
        if (n.type === "call_expression") {
          const callee = n.childForFieldName("function")
          if (callee && callee.type === "member_expression") {
            const prop =
              callee.childForFieldName("property") ?? callee.namedChild(callee.namedChildCount - 1)
            const receiver = callee.childForFieldName("object") ?? callee.namedChild(0)
            if (
              prop &&
              callbackMethods.has(prop.text) &&
              receiver &&
              receiver.type === "identifier"
            ) {
              const elem = lookupReceiverFact(
                scopedFacts,
                elementTypes,
                scopeOf(n),
                receiver.text,
              )
              const args = n.childForFieldName("arguments")
              const callback = args?.namedChild(0) ?? null
              if (
                elem &&
                callback &&
                (callback.type === "arrow_function" || callback.type === "function_expression" ||
                  callback.type === "function")
              ) {
                const params =
                  callback.childForFieldName("parameters") ??
                  callback.childForFieldName("parameter")
                let paramNode: Node | null = null
                if (params) {
                  if (params.type === "identifier") paramNode = params
                  else {
                    const first = params.namedChild(0)
                    if (first) {
                      paramNode =
                        first.type === "required_parameter" || first.type === "optional_parameter"
                          ? (first.childForFieldName("pattern") ??
                            first.childForFieldName("name") ??
                            first.namedChild(0))
                          : first
                    }
                  }
                }
                if (paramNode && paramNode.type === "identifier") {
                  recordLocal(
                    this.scopeIdOf(paramNode),
                    paramNode.text,
                    elem,
                    "element",
                  )
                }
              }
            }
          }
        }
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (c) visitCallbacks(c)
        }
      }
      visitCallbacks(root)
    }
    // Alias provenance is used only to withdraw initializer evidence, never to
    // invent a resolved call owner. All observed assignments are possible origins:
    // without flow analysis, rebinding an alias cannot erase its earlier effects.
    // Every var redeclaration contributes a possible origin to the same binding.
    // Keep the single-declaration map for late-initialization checks separately.
    const aliasDeclarations = new Map<string, Node[]>()
    for (const declaration of pendingDeclarators) {
      for (const name of declarationBindingNames(
        declaration.childForFieldName("name"),
      )) {
        const aliasKey = bindingKey(declarationScope(declaration), name)
        const declarations = aliasDeclarations.get(aliasKey) ?? []
        declarations.push(declaration)
        aliasDeclarations.set(aliasKey, declarations)
      }
    }
    const aliasLoops = new Map<string, Node[]>()
    for (const loop of pendingForIn) {
      // `for-in` produces property keys, not the values stored in an array.
      if (!loop.children.some((child) => child?.type === "of")) continue
      const declaration = loop.children.some(
        (child) => child && ["const", "let", "var"].includes(child.type),
      )
      for (const name of declarationBindingNames(
        loop.childForFieldName("left"),
      )) {
        const scope = declaration
          ? this.scopeIdOf(
              loop,
              loop.children.some((child) => child?.type === "var"),
            )
          : bindingScope(loop, name)
        if (scope === undefined) continue
        const key = bindingKey(scope, name)
        const loops = aliasLoops.get(key) ?? []
        loops.push(loop)
        aliasLoops.set(key, loops)
      }
    }
    // A symbol cannot collide with a real user-written object key or array index.
    const iteratedElement = Symbol("iterated array element")
    type OriginPath = (string | typeof iteratedElement)[]
    // NO REGEX (the owner's DONE criterion, restored 2026-11-17): this block was the
    // one place release 0.1.4 reintroduced literals. Both helpers are module-level and
    // character-driven, and `script/m14/ts-no-regex-count.ts` is the instrument that
    // reads 0 for this file.
    const isArrayIndex = (key: string): boolean => isArrayIndexKey(key)
    const literalKey = (node: Node | null): string | null => {
      if (!node) return null
      if (
        [
          "property_identifier",
          "identifier",
          "shorthand_property_identifier",
          "shorthand_property_identifier_pattern",
        ].includes(node.type)
      )
        return node.text
      if (node.type === "number" && isAsciiDigits(node.text)) return node.text
      if (node.type === "string") {
        const content = literalStringContent(node.text)
        if (content !== null) return content
      }
      if (node.type === "computed_property_name") {
        const value = node.namedChild(0)
        return value && ["string", "number"].includes(value.type)
          ? literalKey(value)
          : null
      }
      return null
    }
    const unwrapAliasValue = (node: Node | null): Node | null => {
      while (
        node &&
        [
          "parenthesized_expression",
          "as_expression",
          "satisfies_expression",
          "non_null_expression",
        ].includes(node.type)
      )
        node = node.namedChild(0)
      return node
    }
    // Container aliases are may-alias links between lexical bindings. Rebinding
    // does not erase a possible earlier relationship; rest copies are not links.
    const containerAliases = new Map<string, Set<string>>()
    const linkContainer = (left: Node | null, right: Node | null): void => {
      left = unwrapAliasValue(left)
      right = unwrapAliasValue(right)
      if (left?.type !== "identifier" || right?.type !== "identifier") return
      const leftScope = bindingScope(left, left.text)
      const rightScope = bindingScope(right, right.text)
      if (leftScope === undefined || rightScope === undefined) return
      const a = bindingKey(leftScope, left.text)
      const b = bindingKey(rightScope, right.text)
      for (const [from, to] of [
        [a, b],
        [b, a],
      ]) {
        const aliases = containerAliases.get(from) ?? new Set<string>()
        aliases.add(to)
        containerAliases.set(from, aliases)
      }
    }
    for (const declaration of pendingDeclarators)
      linkContainer(
        declaration.childForFieldName("name"),
        declaration.childForFieldName("value"),
      )
    type ContainerWrite = {
      path: (string | null)[]
      value: Node
      sourcePath: string[]
    }
    const containerWrites = new Map<string, ContainerWrite[]>()
    const collectContainerWrites = (
      target: Node | null,
      value: Node,
      sourcePath: string[],
    ): void => {
      target = unwrapAliasValue(target)
      if (!target) return
      if (target.type === "pair_pattern") {
        const key = literalKey(target.childForFieldName("key"))
        if (key !== null)
          collectContainerWrites(target.childForFieldName("value"), value, [
            ...sourcePath,
            key,
          ])
      } else if (
        ["assignment_pattern", "object_assignment_pattern"].includes(
          target.type,
        )
      ) {
        collectContainerWrites(
          target.childForFieldName("left"),
          value,
          sourcePath,
        )
        const fallback = target.childForFieldName("right")
        if (fallback)
          collectContainerWrites(target.childForFieldName("left"), fallback, [])
      } else if (target.type === "object_pattern") {
        for (const child of target.namedChildren)
          collectContainerWrites(child, value, sourcePath)
      } else if (target.type === "array_pattern") {
        let index = 0
        for (const child of target.children) {
          if (!child) continue
          if (child.type === ",") index++
          else if (child.isNamed)
            collectContainerWrites(child, value, [...sourcePath, String(index)])
        }
      } else if (
        target.type === "member_expression" ||
        target.type === "subscript_expression"
      ) {
        const path: (string | null)[] = []
        let base: Node | null = target
        while (
          base &&
          ["member_expression", "subscript_expression"].includes(base.type)
        ) {
          const property = unwrapAliasValue(
            base.childForFieldName("property") ??
              base.childForFieldName("index"),
          )
          path.unshift(
            base.type === "subscript_expression" &&
              property?.type === "identifier"
              ? null
              : literalKey(property),
          )
          base = unwrapAliasValue(base.childForFieldName("object"))
        }
        if (base?.type !== "identifier") return
        const scope = bindingScope(base, base.text)
        if (scope === undefined) return
        const key = bindingKey(scope, base.text)
        const writes = containerWrites.get(key) ?? []
        writes.push({ path, value, sourcePath })
        containerWrites.set(key, writes)
      }
    }
    for (const write of pendingAssignments) {
      const left = write.childForFieldName("left")
      const right = write.childForFieldName("right")
      if (
        !left ||
        !right ||
        !(
          write.type === "assignment_expression" ||
          (write.type === "augmented_assignment_expression" &&
            ["&&=", "||=", "??="].includes(
              write.childForFieldName("operator")?.text ?? "",
            ))
        )
      )
        continue
      linkContainer(left, right)
      collectContainerWrites(left, right, [])
    }
    const aliasFieldOwners = (receiver: Node): Set<string> => {
      const owners = new Set<string>()
      let root = receiver
      while (
        [
          "parenthesized_expression",
          "as_expression",
          "satisfies_expression",
          "non_null_expression",
        ].includes(root.type) &&
        root.namedChild(0)
      ) {
        root = root.namedChild(0)!
      }
      let base: Node | null = root
      while (
        base &&
        ["member_expression", "subscript_expression"].includes(base.type)
      ) {
        base = unwrapAliasValue(base.childForFieldName("object"))
      }
      if (
        base?.type !== "identifier" ||
        bindingScope(base, base.text) === undefined
      )
        return owners
      const seen = new Set<string>()
      const active = new Map<string, number>()
      // Project only the binding selected by the pattern. Rest constructs create
      // copies; treating the copy itself as its source would invalidate unrelated fields.
      const visitPattern = (
        pattern: Node | null,
        source: Node | null,
        target: string,
        path: OriginPath,
        tail: OriginPath,
      ): void => {
        if (!pattern) return
        if (
          ["identifier", "shorthand_property_identifier_pattern"].includes(
            pattern.type,
          )
        ) {
          if (pattern.text === target) visitOrigin(source, [...path, ...tail])
        } else if (
          ["assignment_pattern", "object_assignment_pattern"].includes(
            pattern.type,
          )
        ) {
          const left = pattern.childForFieldName("left")
          visitPattern(left, source, target, path, tail)
          visitPattern(
            left,
            pattern.childForFieldName("right"),
            target,
            [],
            tail,
          )
        } else if (pattern.type === "pair_pattern") {
          const key = literalKey(pattern.childForFieldName("key"))
          if (key !== null)
            visitPattern(
              pattern.childForFieldName("value"),
              source,
              target,
              [...path, key],
              tail,
            )
        } else if (pattern.type === "object_pattern") {
          for (const member of pattern.namedChildren) {
            if (!member || member.type === "rest_pattern") continue
            const key =
              member.type === "object_assignment_pattern"
                ? literalKey(member.childForFieldName("left"))
                : member.type === "shorthand_property_identifier_pattern"
                  ? member.text
                  : null
            visitPattern(
              member,
              source,
              target,
              key === null ? path : [...path, key],
              tail,
            )
          }
        } else if (pattern.type === "array_pattern") {
          let index = 0
          for (const member of pattern.children) {
            if (!member) continue
            if (member.type === ",") index++
            else if (member.isNamed)
              visitPattern(
                member,
                source,
                target,
                [...path, String(index)],
                tail,
              )
          }
        }
      }
      const visitOrigin = (value: Node | null, path: OriginPath = []): void => {
        if (!value) return
        if (
          [
            "parenthesized_expression",
            "as_expression",
            "satisfies_expression",
            "non_null_expression",
          ].includes(value.type)
        ) {
          visitOrigin(value.namedChild(0), path)
          return
        }
        // A conditional's test does not become its value. Logical expressions
        // can return either operand; comma expressions return only the last one.
        if (value.type === "ternary_expression") {
          visitOrigin(value.childForFieldName("consequence"), path)
          visitOrigin(value.childForFieldName("alternative"), path)
          return
        }
        if (
          value.type === "binary_expression" &&
          ["&&", "||", "??"].includes(
            value.childForFieldName("operator")?.text ?? "",
          )
        ) {
          visitOrigin(value.childForFieldName("left"), path)
          visitOrigin(value.childForFieldName("right"), path)
          return
        }
        if (value.type === "sequence_expression") {
          visitOrigin(value.namedChild(value.namedChildCount - 1), path)
          return
        }
        if (value.type === "assignment_expression") {
          visitOrigin(value.childForFieldName("right"), path)
          return
        }
        if (
          value.type === "member_expression" ||
          value.type === "subscript_expression"
        ) {
          const property = unwrapAliasValue(
            value.childForFieldName("property") ??
              value.childForFieldName("index"),
          )
          const key =
            value.type === "subscript_expression" &&
            property?.type === "identifier"
              ? null
              : literalKey(property)
          if (key !== null)
            visitOrigin(value.childForFieldName("object"), [key, ...path])
          return
        }
        if (value.type === "object" && path.length > 0) {
          for (const member of value.namedChildren) {
            if (!member) continue
            if (member.type === "spread_element") {
              visitOrigin(member.namedChild(0), path)
              continue
            }
            const key =
              member.type === "pair"
                ? literalKey(member.childForFieldName("key"))
                : literalKey(member)
            if (key === path[0])
              visitOrigin(
                member.type === "pair"
                  ? member.childForFieldName("value")
                  : member,
                path.slice(1),
              )
          }
          return
        }
        if (value.type === "array" && path.length > 0) {
          if (path[0] === iteratedElement) {
            for (const member of value.namedChildren) {
              if (!member) continue
              if (member.type === "spread_element")
                visitOrigin(member.namedChild(0), path)
              else visitOrigin(member, path.slice(1))
            }
            return
          }
          if (typeof path[0] !== "string" || !isArrayIndex(path[0])) return
          // A spread has unknown length; subsequent source positions are not proven.
          if (
            value.namedChildren.some(
              (child) => child?.type === "spread_element",
            )
          )
            return
          let index = 0
          for (const member of value.children) {
            if (!member) continue
            if (member.type === ",") index++
            else if (member.isNamed) {
              if (index === Number(path[0])) visitOrigin(member, path.slice(1))
            }
          }
          return
        }
        if (value.type === "this") {
          const owner = this.thisFieldOwner(value)
          if (owner && path.length === 0) owners.add(owner)
          return
        }
        if (value.type === "new_expression") {
          const name = value.childForFieldName("constructor")
          const owner =
            name?.type === "identifier" ? topLevelClasses.get(name.text) : null
          if (owner && path.length === 0)
            owners.add(`${owner.startIndex}:instance`)
          return
        }
        if (
          !["identifier", "shorthand_property_identifier"].includes(value.type)
        )
          return
        const scope = bindingScope(value, value.text)
        if (scope === undefined) {
          const owner = topLevelClasses.get(value.text)
          if (owner && path.length === 0)
            owners.add(`${owner.startIndex}:static`)
          return
        }
        const key = bindingKey(scope, value.text)
        const projection = `${key}:${JSON.stringify(path)}`
        const activeLength = active.get(key)
        if (
          (activeLength !== undefined && path.length > activeLength) ||
          seen.has(projection)
        )
          return
        seen.add(projection)
        active.set(key, path.length)
        if (path.length > 0) {
          const pending = [key]
          const containers = new Set<string>()
          while (pending.length > 0) {
            const container = pending.pop()!
            if (containers.has(container)) continue
            containers.add(container)
            pending.push(...(containerAliases.get(container) ?? []))
            for (const write of containerWrites.get(container) ?? []) {
              if (
                write.path.length <= path.length &&
                write.path.every(
                  (part, index) =>
                    part === null ||
                    part === path[index] ||
                    (path[index] === iteratedElement && isArrayIndex(part)),
                )
              ) {
                visitOrigin(write.value, [
                  ...write.sourcePath,
                  ...path.slice(write.path.length),
                ])
              }
            }
          }
        }
        // The direct identifier receiver is handled by the ordinary owner path.
        //
        // NODE IDENTITY BY `.id`, NEVER BY WRAPPER EQUALITY (2026-11-25). web-tree-sitter
        // returns a FRESH wrapper object per node access, so `value === receiver` is false
        // even when both describe the SAME node — measured: `root.namedChild(0) ===
        // root.namedChild(0)` is false while both `.id`s are equal. The comparison never
        // fired, so the receiver's own hint was always looked up instead of skipped.
        //
        // MEASURED INERT ON THE CORPUS: 1,579 files, 41,549 calls, 2,054 carrying an owner —
        // identical before and after. The branch only reaches a same-node receiver, and in
        // that case the lookup it performs returns the same hint the skip was meant to
        // avoid, so no row moves. Kept because the dead comparison is a trap for the next
        // reader: it READS as a guard and guards nothing.
        const hint = (
          value.id !== undefined && receiver.id !== undefined
            ? value.id === receiver.id
            : value.startIndex === receiver.startIndex &&
              value.type === receiver.type
        )
          ? null
          : lookupLocalInScope(scopedFacts, scope, value.text, value.startIndex)
        const owner = hint ? topLevelClasses.get(hint.type) : null
        if (owner && path.length === 0)
          owners.add(`${owner.startIndex}:instance`)
        for (const declaration of aliasDeclarations.get(key) ?? []) {
          if (
            declaration.childForFieldName("name")?.type === "identifier" &&
            path.length === 0
          ) {
            visitOrigin(declaration?.childForFieldName("value") ?? null)
          } else {
            visitPattern(
              declaration?.childForFieldName("name") ?? null,
              declaration?.childForFieldName("value") ?? null,
              value.text,
              [],
              path,
            )
          }
        }
        for (const loop of aliasLoops.get(key) ?? []) {
          visitPattern(
            loop.childForFieldName("left"),
            loop.childForFieldName("right"),
            value.text,
            [iteratedElement],
            path,
          )
        }
        for (const write of writeSites.get(key) ?? []) {
          if (
            (write.type === "assignment_expression" ||
              (write.type === "augmented_assignment_expression" &&
                ["&&=", "||=", "??="].includes(
                  write.childForFieldName("operator")?.text ?? "",
                ))) &&
            write.childForFieldName("left")
          ) {
            visitPattern(
              write.childForFieldName("left"),
              write.childForFieldName("right"),
              value.text,
              [],
              path,
            )
          }
        }
        if (activeLength === undefined) active.delete(key)
        else active.set(key, activeLength)
      }
      visitOrigin(root)
      return owners
    }

    // Writes to an inferred field invalidate its initializer evidence for every
    // read of that declaration. Explicit field annotations remain static evidence.
    const fieldWriteTargets = (node: Node | null): Node[] => {
      if (!node) return []
      if (["member_expression", "subscript_expression"].includes(node.type))
        return [node]
      if (node.type === "pair_pattern")
        return fieldWriteTargets(node.childForFieldName("value"))
      if (
        ["assignment_pattern", "object_assignment_pattern"].includes(node.type)
      )
        return fieldWriteTargets(node.childForFieldName("left"))
      if (
        [
          "array_pattern",
          "object_pattern",
          "rest_pattern",
          "parenthesized_expression",
        ].includes(node.type)
      ) {
        return node.namedChildren.flatMap((child) => fieldWriteTargets(child))
      }
      return []
    }
    for (const write of pendingAssignments) {
      for (const target of fieldWriteTargets(
        write.childForFieldName("left") ?? write.childForFieldName("argument"),
      )) {
        const receiver = target.childForFieldName("object")
        const property =
          target.childForFieldName("property") ??
          target.childForFieldName("index")
        if (!receiver || !property) continue
        const name =
          target.type === "member_expression"
            ? property.text
            : property.type === "string"
              ? literalStringContent(property.text)
              : null
        const thisOwner =
          receiver.type === "this" ? this.thisFieldOwner(target) : null
        const hint =
          receiver.type === "identifier"
            ? lookupLocalInScope(
                scopedFacts,
                scopeOf(target),
                receiver.text,
                target.startIndex,
              )
            : undefined
        const staticOwner =
          receiver.type === "identifier" &&
          hint === undefined &&
          classMemberNames.has(receiver.text)
            ? receiver.text
            : null
        const aliases = aliasFieldOwners(receiver)
        for (const field of inferredFields) {
          if (name !== null && name !== field.name) continue
          const instanceClass = hint ? topLevelClasses.get(hint.type) : null
          const staticClass =
            staticOwner !== null ? topLevelClasses.get(staticOwner) : null
          let matchesOwner =
            thisOwner !== null
              ? field.key ===
                `${declaringField(thisOwner, field.name) ?? thisOwner}:${field.name}`
              : instanceClass
                ? field.key ===
                  `${declaringField(`${instanceClass.startIndex}:instance`, field.name)}:${field.name}`
                : staticClass
                  ? field.key ===
                    `${declaringField(`${staticClass.startIndex}:static`, field.name)}:${field.name}`
                  : hint
                    ? field.owner === hint.type && !field.isStatic
                    : staticOwner !== null &&
                      field.owner === staticOwner &&
                      field.isStatic
          for (const owner of aliases) {
            if (
              field.key ===
              `${declaringField(owner, field.name) ?? owner}:${field.name}`
            )
              matchesOwner = true
          }
          if (!matchesOwner) continue
          classFields.delete(field.key)
          if (field.owner && !field.isStatic)
            typeMembers.get(field.owner)?.delete(field.name)
        }
      }
    }

    // Copy only surviving, concrete field facts after write invalidation. A child
    // declaration of unknown type still shadows its ancestor's field.
    for (const [name, node] of topLevelClasses) {
      if (!node) continue
      for (const side of ["instance", "static"]) {
        const owner = `${node.startIndex}:${side}`
        const candidates = new Set<string>()
        let ancestor = classParents.get(node.startIndex)
        const seen = new Set<number>([node.startIndex])
        while (ancestor !== undefined && !seen.has(ancestor)) {
          seen.add(ancestor)
          for (const member of ownClassMembers.get(`${ancestor}:${side}`) ?? [])
            candidates.add(member)
          ancestor = classParents.get(ancestor)
        }
        for (const member of candidates) {
          const declaring = declaringField(owner, member)
          if (!declaring || declaring === owner) continue
          const hint = classFields.get(`${declaring}:${member}`)
          if (!hint) continue
          classFields.set(`${owner}:${member}`, hint)
          if (side === "instance") {
            const members = typeMembers.get(name) ?? new Map<string, string>()
            members.set(member, hint.type)
            typeMembers.set(name, members)
          }
        }
      }
    }

    // (c) C2 DESTRUCTURED ELEMENT TYPES FROM A TYPED SOURCE — `const { worker } = cfg` where `cfg`
    // is a typed local/param: the binding's type is the MEMBER's declared type, one hop. The
    // evidence class is DESTRUCTURING (the type was inferred from a VALUE), not the source's own.
    // THE SOURCE IS LOOKED UP IN ITS OWN SCOPE — a `cfg` typed in a sibling function is a
    // different binding, and using it would type the destructured members wrongly.
    for (const { pattern, sourceName } of pendingDestructured) {
      const sourceHint = lookupLocalInScope(
        scopedFacts,
        scopeOf(pattern),
        sourceName,
        pattern.startIndex,
      )
      if (sourceHint)
        pendingPatterns.push({
          pattern,
          ownerType: sourceHint.type,
          evidence: "destructured",
        })
    }
    // ── DESTRUCTURED BINDINGS, typed from the TYPE MEMBER they name ──────────────────────────
    // `function f({ worker }: Settings)` with `Settings { worker: Widget }` makes `worker.other()`
    // a call on a Widget: the binding's type is the MEMBER's declared type, one hop, read off the
    // file's own interface/class declaration. Evidence class is the source's (annotation on the
    // pattern, the parameter, or the VALUE the binding was destructured from); only the member's
    // OWN type is used — a member whose type is unknown stays unowned rather than guessed.
    for (const { pattern, ownerType, evidence } of pendingPatterns) {
      const byMember = typeMembers.get(ownerType)
      if (!byMember) continue
      for (let i = 0; i < pattern.namedChildCount; i++) {
        const child = pattern.namedChild(i)
        if (!child) continue
        if (child.type === "shorthand_property_identifier_pattern") {
          const memberType = byMember.get(child.text)
          if (memberType)
            recordLocal(scopeOf(pattern), child.text, memberType, evidence)
          continue
        }
        // `{ worker: alias }` (pair) and `{ worker = fallback }` (object_assignment_pattern).
        if (child.type !== "pair" && child.type !== "object_assignment_pattern")
          continue
        const key = child.childForFieldName("key") ?? child.namedChild(0)
        const value =
          child.childForFieldName("value") ??
          child.namedChild(1) ??
          child.namedChild(0)
        if (!key || !value) continue
        const binding =
          value.type === "identifier"
            ? value
            : value.type === "object_assignment_pattern"
              ? (value.childForFieldName("left") ?? value.namedChild(0))
              : null
        if (!binding || binding.type !== "identifier") continue
        const memberType = byMember.get(key.text)
        if (memberType)
          recordLocal(scopeOf(pattern), binding.text, memberType, evidence)
      }
    }
    return {
      locals,
      localsByScope,
      scopeParent,
      classFields,
      typeMembers,
      elementTypes,
      localTypeArgs,
      typeParams,
      returnTypes,
      enumMembers,
      classMemberNames,
      namespaceMemberNames,
      methodReturns,
    }
  }

  /** The name of the class/interface/TYPE ALIAS a member declaration belongs to, walking up to
   *  the body.
   *
   *  `type_alias_declaration` is here for the same reason the interface is: `type Ctx = { svc:
   *  Service }` writes the member `svc` with its type `Service` in THIS FILE, and the receiver
   *  `c: Ctx` then states its own type. It was absent, so every property_signature inside an alias
   *  was collected and then dropped for want of an owner name — MEASURED on a three-line fixture:
   *  `function f(c: Ctx) { c.svc.run() }` published NO owner and the store withdrew the row, while
   *  the identical `interface Ctx { svc: Service }` spelling resolved through the `this`-path
   *  table. The rule is unchanged (a member's declared type, read off the file's own declaration);
   *  only the set of declaration forms it reads was too small.
   *
   *  A `property_signature` can only appear inside an `object_type`, so recognising the alias name
   *  cannot attribute an `= SomeOther` alias's members to itself: it has none. */
  private enclosingTypeName(n: Node): string | null {
    let p: Node | null = n.parent
    while (p) {
      if (
        p.type === "class_declaration" ||
        p.type === "abstract_class_declaration" ||
        p.type === "interface_declaration" ||
        p.type === "type_alias_declaration"
      ) {
        const name = p.childForFieldName("name") ?? p.namedChild(0)
        return name &&
          (name.type === "type_identifier" || name.type === "identifier")
          ? name.text
          : null
      }
      if (
        p.type === "statement_block" ||
        p.type === "function_declaration" ||
        p.type === "method_definition"
      )
        return null
      p = p.parent
    }
    return null
  }

  /** The type a field's `= new X(...)` initialiser names, if the value IS a constructor call. */
  private initialiserNewType(n: Node): string | null {
    const value = n.childForFieldName("value")
    if (!value || value.type !== "new_expression") return null
    const ctor = value.namedChild(0)
    return ctor ? this.typeLeafName(ctor) : null
  }

  /** The class a declarator names, from `= new X(...)` or from a `: X` annotation. */
  private declaratorTypeName(n: Node): string | null {
    const value = n.childForFieldName("value")
    if (value && value.type === "new_expression") {
      const ctor = value.namedChild(0)
      const leaf = ctor ? this.typeLeafName(ctor) : null
      if (leaf) return leaf
    }
    return this.annotationTypeName(n)
  }

  /** The type an annotation names, if this declaration carries one: `: X` -> `X`. */
  private annotationTypeName(n: Node): string | null {
    for (let i = 0; i < n.namedChildCount; i++) {
      const child = n.namedChild(i)
      if (child && child.type === "type_annotation") {
        const inner = child.namedChild(0)
        return inner ? this.typeLeafName(inner) : null
      }
    }
    return null
  }

  /**
   * `UsedClass`, `ns.UsedClass`, `UsedClass<T>` -> `UsedClass`.
   * Unions, intersections and function types return null: they name no single
   * owner, and picking one member of a union would be a guess.
   */
  private typeLeafName(node: Node): string | null {
    if (
      node.type === "identifier" ||
      node.type === "type_identifier" ||
      // A member access's property is a `property_identifier`; the member-expression branch below
      // recurses into it, so the base case must accept it (TS-A3-010, round 3) — otherwise
      // `new Ns.W()` / `x: Ns.I` returned null at the LEAF step and stated no receiver type.
      node.type === "property_identifier"
    ) {
      return isPlainIdentifier(node.text) ? node.text : null
    }
    // A QUALIFIED TYPE NAME IS A `nested_type_identifier` IN THIS GRAMMAR (TS-A3-010, round 3):
    // `x: Ns.I` parses as `(nested_type_identifier module: (identifier) name: (type_identifier))`,
    // and the leaf is its `name` field (`I`). Not handling it made `x: Ns.I` state no receiver
    // type at all (`x.a` stayed unresolved, while `x: I` resolved), the exact shape the heritage
    // reader already handles for its leaf rule.
    if (node.type === "nested_type_identifier") {
      const nameNode = node.childForFieldName("name") ?? node.namedChild(node.namedChildCount - 1)
      return nameNode && (nameNode.type === "type_identifier" || nameNode.type === "identifier")
        ? this.typeLeafName(nameNode)
        : null
    }
    if (
      node.type === "nested_identifier" ||
      node.type === "member_expression"
    ) {
      const property =
        node.childForFieldName("property") ??
        node.namedChild(node.namedChildCount - 1)
      // A MEMBER ACCESS PROPERTY IS A `property_identifier` IN THIS GRAMMAR (TS-A3-010, round 3):
      // `new Ns.W()` / `x: Ns.I` parse the qualified name with a `property_identifier` property,
      // so accepting only `identifier` made `typeLeafName` return null and `const w = new Ns.W()`
      // keep no receiver type (probe r3-newdbg.ts: `w.run()` stayed unresolved while `new W()`
      // resolved). Both spellings are accepted, like the receiver field-name readers elsewhere.
      return property &&
        (property.type === "identifier" || property.type === "property_identifier")
        ? this.typeLeafName(property)
        : null
    }
    if (node.type === "generic_type") {
      const nameNode = node.childForFieldName("name") ?? node.namedChild(0)
      return nameNode ? this.typeLeafName(nameNode) : null
    }
    return null
  }

  // ── D7 RECEIVER-TYPING HELPERS ──────────────────────────────────────────────────────────────
  // Each helper reads ONE syntax shape and returns the NAME it states, or null. A shape that names
  // no single type (unions, function types, untyped initialisers) returns null rather than a guess:
  // a wrong owner is worse than none (the store acts on it), which is the rule this pass started
  // with and every class below keeps.

  /** The type_annotation node a declaration carries (`: T`), either as the `type` field or a child. */
  private typeAnnotationNode(n: Node): Node | null {
    const ty = n.childForFieldName?.("type")
    if (ty) {
      if (ty.type === "type_annotation") return ty
      return ty
    }
    for (let i = 0; i < n.namedChildCount; i++) {
      const child = n.namedChild(i)
      if (child && child.type === "type_annotation") return child
    }
    return null
  }

  /** The first named child of the given type (type_parameters, type_arguments, ...). */
  private childOfType(n: Node, type: string): Node | null {
    for (let i = 0; i < n.namedChildCount; i++) {
      const child = n.namedChild(i)
      if (child && child.type === type) return child
    }
    return null
  }

  /** C6: the type a cast states. `x as T` / `<T>x`; unions give null (no single owner). */
  private castTypeName(value: Node): string | null {
    if (value.type === "as_expression") {
      const right = value.namedChild(value.namedChildCount - 1)
      return right ? this.typeLeafName(right) : null
    }
    if (value.type === "type_assertion") {
      const right = value.namedChild(value.namedChildCount - 1)
      return right ? this.typeLeafName(right) : null
    }
    return null
  }

  /** A return type parameter is not a concrete owner until its call is instantiated. */
  private callableReturnAnnotation(node: Node): string | null {
    const ret = node.childForFieldName("return_type")
    const inner = ret?.type === "type_annotation" ? ret.namedChild(0) : ret
    const leaf = inner ? this.typeLeafName(inner) : null
    if (!leaf) return null
    return this.hasEnclosingTypeParameter(node, leaf) ? null : leaf
  }

  private hasEnclosingTypeParameter(node: Node, name: string): boolean {
    for (
      let ancestor: Node | null = node;
      ancestor;
      ancestor = ancestor.parent
    ) {
      const params = this.childOfType(ancestor, "type_parameters")
      if (
        params?.namedChildren.some(
          (param) =>
            param &&
            (param.childForFieldName("name") ?? param.namedChild(0))?.text ===
              name,
        )
      )
        return true
    }
    return false
  }

  /**
   * THE CONSTRAINT A TYPE PARAMETER NAMES, when it has one (TS-A3-009, round 3).
   *
   * A receiver whose annotation is a TYPE PARAMETER (`put(t: T)` under `<T extends HasId>`) was
   * recorded with the parameter name itself as its receiver type, so the row carried
   * `metadata.owner: "T"` — an owner no class-like declaration can ever be, which the store's
   * owner channel declines as `ownerNotInPopulation` while the name binding was already withdrawn
   * for the owner-carrying row. The constrained parameter DOES state a concrete supertype: `T
   * extends HasId` means every T is a HasId, so the constraint leaf is the provable owner. An
   * UNCONSTRAINED type parameter states nothing (returns null -> the row keeps its unresolved
   * marker and no owner, the honest answer).
   */
  private typeParameterConstraintType(
    node: Node,
    typeName: string,
  ): string | null {
    for (
      let ancestor: Node | null = node;
      ancestor;
      ancestor = ancestor.parent
    ) {
      const params = this.childOfType(ancestor, "type_parameters")
      if (!params) continue
      for (let i = 0; i < params.namedChildCount; i++) {
        const param = params.namedChild(i)
        if (!param || param.type !== "type_parameter") continue
        const nameNode = param.childForFieldName("name") ?? param.namedChild(0)
        if (!nameNode || nameNode.text !== typeName) continue
        const constraint = param.childForFieldName("constraint")
        if (!constraint) return null
        // The grammar wraps the constraint as `(constraint (type_identifier))`; the TYPE it
        // names is the wrapper's first named child. (Probed: `function put<T extends HasId>(t: T)`
        // -> constraint: (constraint (type_identifier)) — reading typeLeafName on the wrapper
        // returned null and left the row unresolved.)
        const typeNode = constraint.namedChild(0) ?? constraint
        const inner = this.typeLeafName(typeNode)
        if (inner) return inner
        return null
      }
    }
    return null
  }

  /**
   * THE CLASS A `this` REFERS TO, for a receiver whose object node is the `this` KEYWORD.
   *
   * WHY THIS IS A SEPARATE WALK AND NOT `enclosingTypeName`. That helper stops at
   * `method_definition` on purpose — it answers "which type DECLARES this node", and a method
   * body does not declare anything. A `this` inside a method body is the case it was built to
   * refuse. The walk here is `thisFieldOwner`'s, which already solved exactly this question for
   * FIELD types (`this.<field>` elsewhere in this file is keyed by the same class), including
   * the boundary that matters: a `this` inside a nested non-arrow `function` is a DIFFERENT
   * `this`, so that walk must fail rather than climb past it.
   *
   * Returns the class's declared NAME and whether the position is static, because
   * `classMemberNames` is keyed by name. `undefined` means "no enclosing class", which for a
   * `this` receiver is the honest answer at module scope or inside a plain function.
   */
  private enclosingClassForThis(node: Node): { type: string; isStatic: boolean } | undefined {
    let isStatic = false
    for (let current: Node | null = node; current; current = current.parent) {
      if (
        current.type === "class_declaration" ||
        current.type === "abstract_class_declaration" ||
        current.type === "class"
      ) {
        const name = current.childForFieldName("name") ?? current.namedChild(0)
        if (!name || (name.type !== "type_identifier" && name.type !== "identifier")) {
          return undefined
        }
        return { type: name.text, isStatic }
      }
      if (current.type === "method_definition") {
        if (current.parent?.type !== "class_body") return undefined
        isStatic = extractModifiersFromNode(current).isStatic
      } else if (current.type === "public_field_definition") {
        isStatic = extractModifiersFromNode(current).isStatic
      } else if (current.type === "class_static_block") {
        isStatic = true
      } else if (
        RECEIVER_FUNCTION_SCOPES.has(current.type) &&
        current.type !== "arrow_function"
      ) {
        // A non-arrow function establishes its own `this`; climbing past it would attribute
        // the receiver to a class the row is not about.
        return undefined
      }
    }
    return undefined
  }

  /** `this` is lexical through arrows, but ordinary functions and object methods rebind it. */
  private thisFieldOwner(node: Node): string | null {
    let isStatic = false
    for (let current: Node | null = node; current; current = current.parent) {
      if (
        ["class", "class_declaration", "abstract_class_declaration"].includes(
          current.type,
        )
      ) {
        return `${current.startIndex}:${isStatic ? "static" : "instance"}`
      }
      if (current.type === "method_definition") {
        if (current.parent?.type !== "class_body") return null
        isStatic = extractModifiersFromNode(current).isStatic
      } else if (current.type === "public_field_definition") {
        isStatic = extractModifiersFromNode(current).isStatic
      } else if (current.type === "class_static_block") {
        isStatic = true
      } else if (
        RECEIVER_FUNCTION_SCOPES.has(current.type) &&
        current.type !== "arrow_function"
      ) {
        return null
      }
    }
    return null
  }

  /** C5: the annotated return type of a same-file callable the call names, if the callee is a bare
   *  identifier (a member call's return type is not this class's evidence). */
  private factoryReturnType(
    call: Node,
    returnTypes: ReceiverFacts["returnTypes"],
    facts: Pick<ReceiverFacts, "localsByScope" | "scopeParent">,
  ): string | null {
    if (call.type !== "call_expression") return null
    const callee = call.namedChild(0)
    if (!callee || callee.type !== "identifier") return null
    return (
      lookupReceiverFact(
        facts,
        returnTypes,
        this.scopeIdOf(call),
        callee.text,
      ) ?? null
    )
  }

  /** C1: the type a right-hand side states for an existing local: `= new T()`, `= x as T`,
   *  `= factory()` with an annotated same-file return. */
  private initialiserTypeName(
    value: Node,
    returnTypes: ReceiverFacts["returnTypes"],
    facts: Pick<ReceiverFacts, "localsByScope" | "scopeParent">,
  ): string | null {
    if (value.type === "new_expression") {
      const ctor = value.namedChild(0)
      return ctor ? this.typeLeafName(ctor) : null
    }
    const cast = this.castTypeName(value)
    if (cast) return cast
    return this.factoryReturnType(value, returnTypes, facts)
  }

  /** C7: `Status.Active` names the ENUM type when the root is a declared enum and the member is one
   *  of its declared members; otherwise null. */
  private enumMemberType(
    expr: Node,
    enumMembers: Map<string, Set<string>>,
  ): string | null {
    if (expr.type !== "member_expression") return null
    const root = expr.childForFieldName("object") ?? expr.namedChild(0)
    const member =
      expr.childForFieldName("property") ??
      expr.namedChild(expr.namedChildCount - 1)
    if (!root || !member || root.type !== "identifier") return null
    const members = enumMembers.get(root.text)
    if (!members || !members.has(member.text)) return null
    return root.text
  }

  /** C3: the ELEMENT type an annotation states: `T[]`, `Array<T>`, `ReadonlyArray<T>`, `Set<T>`. */
  private elementTypeOfAnnotation(ann: Node): string | null {
    const inner =
      ann.type === "type_annotation" ? (ann.namedChild(0) ?? ann) : ann
    if (inner.type === "array_type") {
      const el = inner.namedChild(inner.namedChildCount - 1)
      return el ? this.typeLeafName(el) : null
    }
    if (inner.type === "generic_type") {
      const base = this.typeLeafName(
        inner.childForFieldName("name") ?? inner.namedChild(0) ?? inner,
      )
      const args = this.childOfType(inner, "type_arguments")
      if (
        base &&
        args &&
        (base === "Array" ||
          base === "ReadonlyArray" ||
          base === "Set" ||
          base === "ReadonlySet")
      ) {
        const first = args.namedChild(0)
        return first ? this.typeLeafName(first) : null
      }
    }
    return null
  }

  /** C3/C4: type arguments instantiated by `new Foo<A, B>()` and whether the constructor is a
   *  collection whose first argument is its ELEMENT type. */
  private typeArgsOfNew(value: Node): (string | null)[] | null {
    if (value.type !== "new_expression") return null
    const args = this.childOfType(value, "type_arguments")
    if (!args) return null
    const out: (string | null)[] = []
    for (let i = 0; i < args.namedChildCount; i++) {
      const c = args.namedChild(i)
      if (!c) continue
      const leaf = this.typeLeafName(c)
      // Unknown arguments occupy their own slot; later arguments must never shift.
      out.push(leaf && !this.hasEnclosingTypeParameter(c, leaf) ? leaf : null)
    }
    return out.length > 0 ? out : null
  }

  private elementTypeOfNew(value: Node): string | null {
    if (value.type !== "new_expression") return null
    const ctor = value.namedChild(0)
    const base = ctor ? this.typeLeafName(ctor) : null
    if (!base || (base !== "Array" && base !== "Set")) return null
    const args = this.typeArgsOfNew(value)
    return args && args[0] ? args[0] : null
  }

  /** C3: the element type a CONSTRUCTION states (`new Array<Widget>()`); the identifier case is read
   *  against the collector's own element-types map at the call site. */
  private elementTypeOfExpression(expr: Node | null): string | null {
    if (!expr) return null
    return this.elementTypeOfNew(expr)
  }

  /** C4: the declared type arguments a type annotation instantiates (`Box<Widget>` -> ["Widget"]). */
  private typeArgsOfAnnotation(ann: Node): (string | null)[] | null {
    const inner =
      ann.type === "type_annotation" ? (ann.namedChild(0) ?? ann) : ann
    const args = this.childOfType(inner, "type_arguments")
    if (!args) return null
    const out: (string | null)[] = []
    for (let i = 0; i < args.namedChildCount; i++) {
      const c = args.namedChild(i)
      if (!c) continue
      const leaf = this.typeLeafName(c)
      // Unknown arguments occupy their own slot; later arguments must never shift.
      out.push(leaf && !this.hasEnclosingTypeParameter(c, leaf) ? leaf : null)
    }
    return out.length > 0 ? out : null
  }

  /**
   * C4: resolve a MEMBER's declared type through the receiver's instantiated type arguments —
   * `class Box<T> { value: T }` + `const b = new Box<Widget>()` makes `b.value` a Widget. Only a
   * member whose declared type IS one of the class's type parameters is substituted, and only when
   * the receiver's own type arguments are known; anything else is returned as declared.
   */
  private substituteMemberType(
    facts: ReceiverFacts,
    receiverName: string,
    receiverType: string,
    memberType: string,
    scope: number,
  ): { type: string; substituted: boolean } {
    const params = facts.typeParams.get(receiverType)
    const args = lookupReceiverFact(
      facts,
      facts.localTypeArgs,
      scope,
      receiverName,
    )
    if (!params || !args) return { type: memberType, substituted: false }
    const idx = params.indexOf(memberType)
    if (idx < 0) return { type: memberType, substituted: false }
    const arg = args[idx]
    if (!arg) return { type: memberType, substituted: false }
    return { type: arg, substituted: true }
  }

  /**
   * The owner a member call states, plus the evidence class that stated it, or undefined when
   * the syntax states neither. `super` is left alone (no type in the syntax); a bare `this.m()`
   * is left to the SOURCE symbol's own owner, a different and already-implemented channel, so
   * naming an owner here would double-claim. A one-hop `this.field.m()` IS resolved — the
   * receiver's type there is the FIELD's declared type.
   */
  /** Receiver bindings follow lexical blocks, while var belongs to the function or module. */
  private scopeIdOf(
    node: Node | null | undefined,
    functionOnly = false,
  ): number {
    for (let p = node; p; p = p.parent) {
      if (
        RECEIVER_FUNCTION_SCOPES.has(p.type) ||
        (!functionOnly && RECEIVER_BLOCK_SCOPES.has(p.type))
      ) {
        return p.startIndex + 1
      }
    }
    return 0
  }

  private receiverOwnerType(
    callee: Node,
    facts: ReceiverFacts,
    scope: number,
  ): { type: string; evidence: string } | undefined {
    if (callee.type !== "member_expression") return undefined
    const object = unwrapReceiverWrapper(
      callee.childForFieldName("object") ?? callee.namedChild(0),
    )
    if (!object) return undefined
    // C12 THE `this` RECEIVER — `this.name`, `this.repo.save()`.
    //
    // THE GAP THIS CLOSES, measured on the `#816` fixture. A tree-sitter-typescript parse of
    // `class Greeter { private name = "x"; greet() { return this.name } }` gives the receiver
    // object node the type `this` — a DEDICATED node type, not an `identifier`. So every branch
    // below declined, `receiverOwnerType` returned undefined, and the row was stamped
    // `typescriptUnresolvedReceiver` and WITHDRAWN (`withdrawn-unproven-receiver`): a `uses` row
    // from `Greeter.greet` whose owner the syntax states outright.
    //
    // The proof is `classMemberNames`, the SAME set the C8 class-static branch uses: the
    // enclosing class must DECLARE that member, so a `this` read of a name the class does not
    // declare keeps no owner (precision over coverage — the store acts on the owner).
    if (object.type === "this") {
      const prop =
        callee.childForFieldName("property") ?? callee.namedChild(callee.namedChildCount - 1)
      const owner = this.enclosingClassForThis(callee)
      if (
        owner &&
        prop &&
        (prop.type === "property_identifier" ||
          prop.type === "identifier" ||
          prop.type === "private_property_identifier")
      ) {
        const members = facts.classMemberNames.get(owner.type)
        if (members?.has(prop.text)) return { type: owner.type, evidence: "this" }
      }
      return undefined
    }
    if (object.type === "identifier") {
      // THE SCOPED LOOKUP. The binding of this name VISIBLE FROM THE ROW'S OWN SCOPE — a name
      // bound in a SIBLING function is not this row's binding, and reading it would state a
      // receiver's type that the row's scope does not have. The flat map is the fallback for a
      // caller that built the facts without scope information.
      const hint =
        facts.localsByScope.size > 0
          ? lookupLocalInScope(facts, scope, object.text, callee.startIndex)
          : facts.locals.get(object.text)
      if (hint === null) return undefined
      if (hint) return hint
      // C8 CLASS-STATIC RECEIVERS — `Cls.staticM()`: the receiver root names a CLASS, and the owner
      // is stated only when the class's own body declares that member (the proof that this is the
      // class's member and not a same-named thing elsewhere). A class with no such member keeps no
      // owner: precision over coverage, because the store acts on the owner.
      const members = facts.classMemberNames.get(object.text)
      if (members) {
        const prop =
          callee.childForFieldName("property") ??
          callee.namedChild(callee.namedChildCount - 1)
        if (
          prop &&
          (prop.type === "property_identifier" ||
            prop.type === "identifier" ||
            // A STATIC `#private` FIELD (`A.#x`) is a declared member too (TS-A3-005, round 3):
            // its symbol keeps the `#` spelling, so the property node is a
            // `private_property_identifier`; admitting only the public spellings made `A.#x`
            // carry `typescriptUnresolvedReceiver` although the class declares `#x`.
            prop.type === "private_property_identifier") &&
          members.has(prop.text)
        ) {
          return { type: object.text, evidence: "class-static" }
        }
      }
      // TS-R-028 NAMESPACE RECEIVERS — `N.f()` / `N.x`: the receiver root names a NAMESPACE
      // declared in this file, and the namespace's own body declares that member. Same proof
      // shape as the class-static branch above; the owner is the namespace name.
      const nsMembers =
        facts.namespaceMemberNames?.get(object.text) ??
        (() => {
          // Fall back to the symbol index when the facts carried no namespace map (a caller
          // that built facts before the namespace walk). A single namespace of that name in
          // this file whose declaration body names the member is the proof.
          const bucket = this._symbolIndex?.get(object.text) ?? []
          for (const s of bucket) {
            if (s.kind !== ASTEngine.SymbolKind.Namespace) continue
            return undefined
          }
          return undefined
        })()
      if (nsMembers) {
        const prop =
          callee.childForFieldName("property") ??
          callee.namedChild(callee.namedChildCount - 1)
        if (
          prop &&
          (prop.type === "property_identifier" || prop.type === "identifier") &&
          nsMembers.has(prop.text)
        ) {
          return { type: object.text, evidence: "namespace" }
        }
      }
      // C7b ENUM RECEIVERS — `E.A` read / called: the receiver root names an ENUM declared in this
      // file AND the enum's own body declares that member (TS-A3-001, round 3). Without this
      // branch `E.A` in a function body carried `typescriptUnresolvedReceiver` and no owner, so
      // the store withdrew the row even though the enum member `A` is owned by `E` in this very
      // file (the sibling class-static and namespace branches already exist for the same proof).
      const enumDeclMembers = facts.enumMembers.get(object.text)
      if (enumDeclMembers) {
        const prop =
          callee.childForFieldName("property") ??
          callee.namedChild(callee.namedChildCount - 1)
        if (
          prop &&
          (prop.type === "property_identifier" || prop.type === "identifier") &&
          enumDeclMembers.has(prop.text)
        ) {
          return { type: object.text, evidence: "enum-static" }
        }
      }
      return undefined
    }
    // C3 ELEMENT RECEIVERS — `items[0].m()` where `items` states its element type (`Widget[]`,
    // `Array<Widget>`, `new Array<Widget>()`). The subscript states the element, one hop.
    if (object.type === "subscript_expression") {
      const base = object.childForFieldName("object") ?? object.namedChild(0)
      if (base && base.type === "identifier") {
        const elem = lookupReceiverFact(
          facts,
          facts.elementTypes,
          scope,
          base.text,
        )
        if (elem) return { type: elem, evidence: "element" }
      }
      return undefined
    }
    // C9 CONSTRUCTOR RECEIVERS — `new Worker().run()`. The site NAMES the class outright in
    // the `new_expression`'s own `constructor` field, so the receiver's type is not inferred: it
    // is stated. Without this branch the row carried NO owner and the store fell back to the name
    // model, which binds `run` to whichever same-named member won its tie-break — MEASURED on a
    // three-file repro: `new Worker().run()` in main.ts bound to `Other.run` in another file,
    // because `Worker` and `Other` both declare `run` and nothing withdrew the name binding.
    // C10 THE CAST RECEIVER — `(x as Widget).m()`: the source STATES the type outright.
    // The cast is the strongest same-line evidence there is, so it is read as the owner
    // rather than unwrapped away (a cast is not a wrapper).
    if (object.type === "as_expression" || object.type === "type_assertion") {
      const cast = this.castTypeName(object)
      if (cast) return { type: cast, evidence: "cast" }
      return undefined
    }
    // C11 THE CALL-RESULT RECEIVER — `makeWorker().run()`. The receiver's type is the
    // callee's RETURN type, which the syntax does not state inline: it is knowable only when
    // the callee is declared in THIS file with a return annotation (the same fact C5 uses for
    // `const w = makeWidget()`). When it is, the owner is that type; when it is not
    // (`b.get().run()` off an imported binding, `JSON.parse(...)`), the honest answer is
    // undefined and the row must be WITHDRAWN — see `hasCallResultReceiver`. Without either
    // half the row fell to the store's name model and bound `run` at 0.9 confidence to a
    // same-named member in a file the caller never imports. MEASURED: `b.get().run()` and
    // `JSON.parse("{}").run()` both bound to `other.ts:run`.
    if (object.type === "call_expression") {
      const factory = this.factoryReturnType(object, facts.returnTypes, facts)
      if (factory) return { type: factory, evidence: "factory" }
      // C11b ONE-HOP METHOD CHAIN (TS-A3-004, round 3): `this.b().c()` where `b(): A` is declared
      // on the same class in this file. The receiver of the outer call is the INNER method's
      // annotated return type — the same statement `makeWidget().run()` makes for a free function.
      // Without it the row carried `typescriptUnresolvedReceiver` and no owner although the class
      // declares `b(): A` AND `A.c` in this file.
      const innerCallee =
        object.childForFieldName("function") ?? object.namedChild(0)
      if (innerCallee && innerCallee.type === "member_expression") {
        const innerObj =
          innerCallee.childForFieldName("object") ?? innerCallee.namedChild(0)
        const innerProp =
          innerCallee.childForFieldName("property") ??
          innerCallee.namedChild(innerCallee.namedChildCount - 1)
        if (
          innerObj &&
          innerObj.type === "this" &&
          innerProp &&
          (innerProp.type === "property_identifier" || innerProp.type === "identifier")
        ) {
          const enclosing = this.enclosingClassForThis(callee)
          const methodReturn =
            enclosing
              ? facts.methodReturns.get(enclosing.type)?.get(innerProp.text)
              : undefined
          if (methodReturn) return { type: methodReturn, evidence: "factory" }
        }
        if (
          innerObj &&
          innerObj.type === "identifier" &&
          innerProp &&
          (innerProp.type === "property_identifier" || innerProp.type === "identifier")
        ) {
          const hint =
            facts.localsByScope.size > 0
              ? lookupLocalInScope(facts, scope, innerObj.text, callee.startIndex)
              : facts.locals.get(innerObj.text)
          const methodReturn =
            hint && typeof hint !== "string"
              ? facts.methodReturns.get(hint.type)?.get(innerProp.text)
              : undefined
          if (methodReturn) return { type: methodReturn, evidence: "factory" }
        }
      }
      return undefined
    }
    if (object.type === "new_expression") {
      const ctor = unwrapReceiverWrapper(
        object.childForFieldName("constructor") ?? object.namedChild(0),
      )
      // A QUALIFIED CONSTRUCTOR (`new Ns.W()`) is a `member_expression` in this grammar; its
      // TYPE is the property leaf (`W`) — the same leaf-identity rule `pushInstantiation` and
      // `typeLeafName` already apply (TS-A3-010, round 3). Reading only identifier/type_identifier
      // left `new Ns.W().run()` and `const w = new Ns.W(); w.run()` with no owner at all.
      if (ctor) {
        if (ctor.type === "identifier" || ctor.type === "type_identifier") {
          return { type: ctor.text, evidence: "new-expression" }
        }
        if (ctor.type === "member_expression") {
          const leaf = this.typeLeafName(ctor)
          if (leaf) return { type: leaf, evidence: "new-expression" }
        }
      }
      return undefined
    }
    if (object.type === "member_expression") {
      // CLASS MEMBER ACCESS THROUGH A TYPED LOCAL/PARAM (`cfg.worker.run()`): the receiver chain's
      // ROOT is a local whose type the syntax states, and the FIRST hop is a member whose type the
      // file's own class/interface declaration states. One hop only — a deeper chain needs the
      // member's member, which is a type-inference walk this pass does not have.
      const root = object.childForFieldName("object") ?? object.namedChild(0)
      const firstProperty =
        object.childForFieldName("property") ??
        object.namedChild(object.namedChildCount - 1)
      if (
        root &&
        root.type === "identifier" &&
        firstProperty &&
        (firstProperty.type === "identifier" ||
          firstProperty.type === "property_identifier")
      ) {
        const rootHint =
          facts.localsByScope.size > 0
            ? lookupLocalInScope(facts, scope, root.text, callee.startIndex)
            : facts.locals.get(root.text)
        if (rootHint) {
          const declaredMemberType = facts.typeMembers
            .get(rootHint.type)
            ?.get(firstProperty.text)
          if (declaredMemberType) {
            // C4 GENERIC PROPAGATION: when the member's declared type IS the class's type parameter
            // and the receiver instantiates it (`Box<Widget>`), the owner is the ARGUMENT (Widget),
            // and the evidence class records that the type came through the arguments.
            const resolved = this.substituteMemberType(
              facts,
              root.text,
              rootHint.type,
              declaredMemberType,
              scope,
            )
            if (
              !resolved.substituted &&
              facts.typeParams.get(rootHint.type)?.includes(declaredMemberType)
            )
              return undefined
            return resolved.substituted
              ? { type: resolved.type, evidence: "generic" }
              : { type: declaredMemberType, evidence: rootHint.evidence }
          }
        }
      }
      const inner = object.childForFieldName("object") ?? object.namedChild(0)
      const property =
        object.childForFieldName("property") ??
        object.namedChild(object.namedChildCount - 1)
      // THE FIELD NAME NODE IS A `property_identifier` IN THIS GRAMMAR — not an `identifier`.
      // Measured on the fixture: requiring `identifier` here made the whole `this.<field>.m()`
      // evidence class DEAD (the collector recorded the field, the lookup above found it, and
      // this test rejected the name node, so every such row carried no owner and reported
      // nothing). Both spellings are accepted because a class field is a member in either shape.
      if (
        inner &&
        inner.type === "this" &&
        property &&
        (property.type === "identifier" ||
          property.type === "property_identifier" ||
          property.type === "private_property_identifier")
      ) {
        const owner = this.thisFieldOwner(callee)
        return owner
          ? facts.classFields.get(`${owner}:${property.text}`)
          : undefined
      }
    }
    return undefined
  }

  /** An unknown local receiver must not fall back to a file-wide method-name guess. */
  /** Does this file bind the receiver root through an `import`? A plain `import { w }` or
   *  `import * as ns` names a VALUE whose type the declaration states in ANOTHER file, so this
   *  pass cannot type it — same conclusion as a local binding with no stated type, and the row
   *  must be withdrawn rather than allowed to tie-break by name. */



  /**
   * ONE walk for BOTH edge kinds that need only the enclosing symbol: `calls`
   * and `instantiates`. They were two full-tree traversals that each re-resolved
   * the enclosing symbol at every node (the same `resolveRelationshipSymbol`
   * call, the same module-leaf fallback) and differed only in what they emitted
   * — measured at 25-29% and 5-10% of analyze time respectively. The usage pass
   * stays separate: it carries a per-function `locals` scope, so folding it in
   * would mean carrying that state through a pass that does not want it.
   */
  private extractCallRelationships(
    node: Node,
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
    receiverFacts: ReceiverFacts,
    importedNames: Set<string>,
  ): void {
    // PERF: `ancestorInDecorator` is threaded rather than recomputed per node.
    // See `inDecoratorPosition`: web-tree-sitter's `.parent` is a WASM descendant
    // search, so the old per-node climb was O(n x depth) of expensive calls and
    // profiled at 5.2% of the vue lane's wall clock.
    //
    // THE RECEIVER FACTS ARE BUILT ONCE IN `analyze` and SHARED WITH THE USES WALK (2026-11-17):
    // a call and a read of the same receiver must not be able to disagree, and the twin has kept
    // one collection per file since its audit. See the PHASE 4 note at the call site.
    const receiverTypes = receiverFacts
    const processNode = (
      n: Node,
      currentSymbol: ASTEngine.UniversalSymbol | null,
      ancestorInDecorator = false,
    ): void => {
      currentSymbol = this.resolveRelationshipSymbol(n, symbols, currentSymbol)
      // M59 (#861): no call edge is emitted for a decorator invocation — see
      // inDecoratorPosition. The subtree is skipped whole, so a call nested in a
      // decorator's ARGUMENTS (`@inject(makeToken())`) is decorator position too,
      // which is exactly what the oracle now skips.
      if (this.inDecoratorPosition(n, ancestorInDecorator)) return

      // Extract call expressions, instantiations and JSX component usages
      // TSD4 (JAD2-class): the top-level fallback is the file-level sentinel —
      // the same source imports/exports use — never a "(script)" placeholder no
      // consumer can resolve (JS parity: moduleName).
      //
      // THIS IS A NAME, NOT A SYMBOL (2026-12-30). It used to be a fabricated
      // `UniversalSymbol` (`kind: "module" as any`, `metadata: {} as any`) whose
      // range started at `startLine: 0` — an off-by-one in a file where every
      // real symbol is 1-based, and three `as any` casts deep. Only `.name` was
      // ever read (here and by `pushInstantiation`), so the object carried one
      // real field and five invented ones.
      const callSource = currentSymbol?.name ?? FILE_LEVEL_SOURCE

      if (
        n.type === "call_expression" ||
        n.type === "new_expression" ||
        n.type === "jsx_self_closing_element" ||
        n.type === "jsx_element"
      ) {
        if (n.type === "call_expression") {
          const callee = n.namedChild(0)
          if (callee) {
            // M14 #858: the constructor call of a wrapped `new` is not a call at
            // all — it is the instantiation the grammar failed to build. Emit it
            // through the same helper the new_expression path uses, walk the
            // arguments (nested real calls live there), and emit nothing else.
            if (this.isWrappedNewConstructor(n)) {
              this.pushInstantiation(callee, n, callSource, relationships)
              for (let i = 0; i < n.namedChildCount; i++) {
                const child = n.namedChild(i)
                if (child)
                  processNode(
                    child,
                    currentSymbol,
                    this.nextDecoratorFlag(n, ancestorInDecorator),
                  )
              }
              return
            }
            // M14 #419 T7: dynamic import() is a module dependency, not a
            // call — skip it here so no spurious calls edge to `import` is
            // emitted (the imports edge comes from extractImportRelationships).
            //
            // M49 W4 (T3, rotated-sample finding): skipping the EDGE must not
            // skip the SUBTREE. `return` here (and on the subscript branch
            // below) aborted processNode before its child recursion, so every
            // real call inside the arguments vanished — probe: TS emitted
            // NOTHING for `console[method](message.text())` while the oracle
            // derived calls->text (svelte repo runtime-browser/test.ts:203,
            // surfaced as MISSING once #760's rotation sampled the file).
            // Same defect class as the M49 W1 javascript `continue`-skips-
            // subtree fix; walk the children, then stop.
            // `require` is a module loader, not a call, exactly like `import`:
            // the twin skips both and emits a dependency edge instead. Pre-fix
            // typescript skipped only `import`, so `require("./m")` published
            // `calls -> require` — the file appearing to call a function named
            // `require`, which is not in the program — while the dependency it
            // actually names went unrecorded. The callee must be the BARE
            // identifier; `foo.require(...)` is somebody else's method.
            if (
              callee.text === "import" ||
              callee.type === "import" ||
              (callee.type === "identifier" && callee.text === "require")
            ) {
              for (let i = 0; i < n.namedChildCount; i++) {
                const child = n.namedChild(i)
                if (child)
                  processNode(
                    child,
                    currentSymbol,
                    this.nextDecoratorFlag(n, ancestorInDecorator),
                  )
              }
              return
            }
            const fullCallee = callee.text
            // THE TARGET IS A NAME, REDUCED BY SHAPE — see `calleeLeafName` for the
            // measured ten callee shapes and the corpus defects this replaces. A callee
            // that names nothing (a call of a call, a subscript, `super`, an anonymous
            // function) publishes NO edge; the subtree is still walked below, so calls
            // inside an IIFE body are kept.
            const targetName = calleeLeafName(callee)

            if (targetName === null) {
              // Skip the EDGE, never the SUBTREE.
            } else if (this.isTypeScriptBuiltinCall(targetName, fullCallee)) {
              // Filtered builtins (console output, Object leaf methods, super)
            } else {
              // The receiver's type, when the syntax states one. See
              // collectLocalReceiverTypes for why this is the difference between
              // a fabricated edge and the real one on `const c = new Foo(); c.m()`.
              //
              // TWO KEYS, ONE COMPUTATION, and they are not duplicable state: `owner` is the STORE
              // channel's spelling (src/ast/member-owner-resolution.ts withdraws the name binding
              // and re-resolves inside this class); `ownerEvidence` records WHICH syntactic form
              // stated it — the four original classes ({assignment, annotation, param, this}) plus the
              // D7 extension classes ({destructured, element, generic, factory, cast, enum,
              // class-static}) — so the channel's coverage is a queryable number per evidence class
              // rather than a claim. The field is deliberately named `ownerEvidence`, not a second
              // type key: one value, one spelling.
              const ownerHint = this.receiverOwnerType(
                callee,
                receiverTypes,
                this.scopeIdOf(callee),
              )
              relationships.push({
                source: callSource,
                target: targetName,
                type: ASTEngine.RelationshipType.Calls,
                confidence: 0.9,
                // M59 (#825): the callee LEAF — for `a.b.c()` the property node, so
                // a chain's call does not take the chain's opening line.
                ...this.lineField(
                  callee.type === "member_expression"
                    ? (callee.childForFieldName("property") ?? callee)
                    : callee,
                ),
                metadata: {
                  ...(currentSymbol?.range.startIndex !== undefined
                    ? { sourceStartIndex: currentSymbol.range.startIndex }
                    : {}),
                  callSiteStartIndex: n.startIndex,
                  calleeExpression: callee.text,
                  // The receiver's declared type, when the syntax states one. The
                  // store re-resolves the row inside that class (member-owner pass),
                  // which is what stops `c.run()` binding to another file's `run`.
                  ...(ownerHint
                    ? {
                        owner: ownerHint.type,
                        ownerEvidence: ownerHint.evidence,
                      }
                    : {}),
                  // AN IMPORTED VALUE BINDING IS ALSO A RECEIVER WE CANNOT TYPE, and it must be
                  // WITHDRAWN rather than left to the name model (2026-11-25). `import { w } from
                  // "./used"; w.run()` states no type: the declaration lives in another file, so
                  // this pass has no member set to resolve inside. Without the flag the row fell
                  // to the store's tie-break and bound to a same-named member in a THIRD file —
                  // MEASURED: `workerInstance.run()` bound to `other.ts:run` when the import
                  // names `used.ts`. `hasLocalReceiverBinding` covers names this FILE binds; a
                  // name bound by an `import` is bound here too, so it belongs under the same
                  // withdrawal (the two are one question: does this file bind the name?).
                  // THE GENERAL CONTRACT, replacing three shape-by-shape predicates that kept
                  // missing cases (2026-11-26). A MEMBER CALL whose receiver type this pass did
                  // not prove must be WITHDRAWN — not offered to the name model. `ownerHint ===
                  // null` IS that condition: every receiver type the syntax can state is
                  // produced by `receiverOwnerType`, so its absence means unproven, and an
                  // unproven member call is exactly the row the store then binds by bare name at
                  // 0.9 confidence. MEASURED, each binding to `other.ts:run` in a file the caller
                  // never imports: `b.get().run()`, `JSON.parse("{}").run()`, `arr[0].run()`,
                  // `(b.get() as any).run()`, `[b.get()][0].run()`.
                  //
                  // The previous code asked three narrower questions — does the file bind this
                  // name, is it imported, is the receiver a call result — and every shape it did
                  // not enumerate (a subscript off an import, a cast of a call result, an array
                  // literal element) fell through and guessed. Enumerating reachable shapes is
                  // the bug: the question is not "which shapes are unknown" but "what was proven".
                  //
                  // ONLY member calls: a plain `foo()` has no receiver and gains nothing from a
                  // withdrawal, so `callee.type` gates it. The reserved fields stay because the
                  // store's query keys on the flag, and `importedNames` remains used by
                  // `hasImportedReceiverBinding` for its own callers.
                  ...(!ownerHint && callee.type === "member_expression"
                    ? { typescriptUnresolvedReceiver: true }
                    : {}),
                  // WHICH WRAPPER THE LEAF WAS REDUCED THROUGH, recorded only when there was
                  // one. A consumer can then tell `(foo)()` from `foo()` and `foo!()` from
                  // `foo()` without re-parsing, and an audit of `calleeLeafName`'s allowlist
                  // can enumerate exactly the shapes it fired on. Absent means the callee was
                  // already an identifier or a member expression — the two shapes that need
                  // no reduction — so the field cannot be mistaken for "shape unknown".
                  ...(callee.type !== "identifier" &&
                  callee.type !== "member_expression"
                    ? { calleeShape: callee.type }
                    : {}),
                  line: n.startPosition.row + 1,
                } as any,
              })
            }
          } // closes if(callee)
        } else if (n.type === "new_expression") {
          // Fused in from the former extractInstantiationRelationships: the
          // instantiation edge for a constructor the parser DID build. A `new`
          // whose constructor sits on the next line never reaches this branch
          // (the grammar does not build a new_expression for it — #858); it is
          // emitted above through the same helper, so both spellings produce
          // identical edges rather than merely similar ones.
          const constructor = n.namedChild(0)
          if (constructor)
            this.pushInstantiation(constructor, n, callSource, relationships)
        } else {
          // ── JSX IS A `renders` RELATIONSHIP ────────────────────────────────────────────────
          // A component rendered in a template is not a name MENTIONED in a body; the owner
          // admitted `renders` (src/ast/types.ts) because `uses` could not say which of the two
          // it was. The relabel is 1:1 by construction: same enclosing-symbol source, same
          // component target, same line, same capitalized-name rule (`Foo`, `Foo.Bar` via
          // nested_identifier), same one-row-per-element rule.
          //
          // ONE ROW PER JSX ELEMENT, NOT ONE PER OPENING TAG: `jsx_element` is visited once and
          // its OPENING element is read for the name; the opening node itself never matches this
          // branch (`jsx_self_closing_element` / `jsx_element` are the two matched types), so
          // `<Foo>…</Foo>` emits exactly one row and `<Foo/>` exactly one.
          //
          // WHAT DOES NOT FIRE, each for its own reason: a lowercase intrinsic tag (`<div>`) is
          // an HTML element, not a component — the capitalization test is the language's own
          // component convention; a fragment (`<>…</>`) has no opening identifier to name; a
          // `React.createElement(Foo, …)` call is a CALL of `createElement` with `Foo` as an
          // argument, so it stays a `calls` row (and `Foo` is reached, if at all, by the
          // ordinary argument walk) — it is not a rendered element in the syntax.
          //
          // THE NAME RULE ITSELF LIVES IN `jsxComponentTag` (2026-12-30): this arm and the JSX
          // half of `instantiates` used to spell it twice and the spellings disagreed. See that
          // function's header for the measured cases.
          const tagName = jsxComponentTag(n)
          if (tagName !== null) {
            const identifier = jsxOpeningElement(n)?.namedChild(0) ?? null
            relationships.push({
              source: callSource,
              target: tagName,
              type: ASTEngine.RelationshipType.Renders,
              confidence: 0.9,
              ...this.lineField(identifier),
              metadata: {
                // The pre-relabel key is KEPT: a consumer written against the old row should
                // not have to learn a second metadata spelling for the same fact.
                jsxElement: tagName,
                line: n.startPosition.row + 1,
              } as any,
            })
          }
        }
      }

      // Recurse (avoid descending into nested functions for call context)
      for (let i = 0; i < n.namedChildCount; i++) {
        const child = n.namedChild(i)
        if (child) {
          processNode(
            child,
            currentSymbol,
            this.nextDecoratorFlag(n, ancestorInDecorator),
          )
        }
      }
    }

    processNode(node, null, false)
  }

  private extractUsageRelationships(
    node: Node,
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
    receiverFacts: ReceiverFacts,
  ): void {
    // The usage pass only links usages to KNOWN project symbols. This map
    // was previously declared but never populated, making every References/
    // type-Uses/JSX-Instantiates edge structurally impossible.
    const symbolNames: Record<string, boolean> = {}
    for (const s of symbols) symbolNames[s.name] = true
    const processed: Record<string, boolean> = {}
    // M14 #419 T6 / M37 TSD2: function-local bindings shadow same-named
    // symbols. The binding names are collected per enclosing function (a
    // fresh set on function/method entry, so sibling functions never
    // suppress each other); an identifier reference to a shadowed name is a
    // local usage, never a cross-symbol reference (const { name } = u in
    // main must not emit main --references--> the User.name property, and a
    // plain `const name = ...` must not either — pre-fix the declaration-skip
    // compared web-tree-sitter node OBJECTS (fresh per access), never
    // matched, and the template pass read the local as a symbol usage).
    /**
     * The names a symbol's PARAMETERS bind, read off the symbol's `parameters`
     * payload. That payload stringifies each binding as text — `a`, `{b}`,
     * `...rest` — so the identifier runs are pulled out with plain string
     * splitting rather than a pattern. Destructuring and rest parameters are
     * included because they bind names too.
     */
    const parameterNamesOf = (
      sym: ASTEngine.UniversalSymbol | null,
    ): Set<string> => {
      const out = new Set<string>()
      for (const prm of sym?.parameters ?? []) {
        const raw = typeof prm === "string" ? prm : ((prm as any)?.name ?? "")
        let token = ""
        for (let i = 0; i <= raw.length; i++) {
          const ch = raw[i] ?? ""
          const isWord =
            (ch >= "a" && ch <= "z") ||
            (ch >= "A" && ch <= "Z") ||
            (ch >= "0" && ch <= "9") ||
            ch === "_" ||
            ch === "$"
          if (isWord) token += ch
          else {
            if (token) out.add(token)
            token = ""
          }
        }
      }
      return out
    }
    const collectPatternNames = (pat: Node): string[] => {
      const out: string[] = []
      const walk = (p: Node): void => {
        for (let i = 0; i < p.namedChildCount; i++) {
          const c = p.namedChild(i)
          if (!c) continue
          if (
            c.type === "identifier" ||
            c.type === "shorthand_property_identifier" ||
            c.type === "shorthand_property_identifier_pattern" ||
            c.type === "property_identifier"
          ) {
            out.push(c.text)
          } else if (
            c.type === "object_pattern" ||
            c.type === "array_pattern" ||
            c.type === "pair_pattern" ||
            c.type === "assignment_pattern" ||
            c.type === "rest_pattern" ||
            c.type === "object" ||
            c.type === "array"
          ) {
            walk(c)
          }
        }
      }
      walk(pat)
      return out
    }
    const processNode = (
      n: Node,
      currentSymbol: ASTEngine.UniversalSymbol | null,
      locals: Set<string>,
      refShadowed: Set<string>,
    ): void => {
      const prevSymbol = currentSymbol
      currentSymbol = this.resolveRelationshipSymbol(n, symbols, currentSymbol)
      // M59 (#861): the usage/reference pass is the one that produced the
      // duplicate `references Service -> inject` beside the member-scoped
      // decorator reference. Same rule as the call pass: decorator position is
      // metadata, not a usage by the enclosing scope.
      if (this.inDecoratorPosition(n)) return
      // A MODULE-LEVEL READ HAS NO ACTOR (TS-R-031, round 2). The wave-2 `(file)` fallback made
      // every module-level initializer read publish `references/uses (file)->name`; the TS
      // differential oracle does NOT model module-level reads (see `insideNamedDeclaration` in
      // script/m14/oracles/typescript-{uses,references}.ts), so 162 vue-core and 27 element-plus
      // rows became UNEXPLAINED while no truth row was recovered (module-level CALLS/IMPORTS/
      // EXPORTS still fall back to `(file)` in their own passes, where the oracle does derive them).
      // Reverted to the oracle's scope boundary: the declared-type surface (`extractDeclaredTypeRefs`)
      // still publishes a module-level annotation's reference under its declarator.

      // TSD2: fresh locals set per function/method scope. resolveRelationship
      // Symbol rebinds ONLY on function-like nodes, so a symbol change here
      // means we just entered one; siblings restore their own set via the
      // parameter (automatic on recursion return).
      if (
        currentSymbol &&
        currentSymbol !== prevSymbol &&
        (currentSymbol.kind === ASTEngine.SymbolKind.Function ||
          currentSymbol.kind === ASTEngine.SymbolKind.Method)
      ) {
        // LEXICAL SCOPE IS INHERITED, NOT RESET — a nested function reads its ENCLOSING function's
        // locals, so those names must stay shadowed inside it. The first version reset both sets,
        // and a nested `compileCode` read of the enclosing handler's `let lastSuccessfulCode`
        // published a name-resolved `references` edge to a name that is not a file declaration at
        // all (the differential classified it UNEXPLAINED, 196 rows over two draws). The enclosing
        // PARAMETERS are carried into `refShadowed` for the same reason; they are deliberately not
        // put in `locals`, because the template-interpolation emitter WANTS `uses` edges to
        // parameters (interp-uses pins `greet -> name`).
        locals = new Set(locals)
        refShadowed = new Set(refShadowed)
        for (const b of parameterNamesOf(prevSymbol)) refShadowed.add(b)
      }

      // M14 #419 T6: record destructuring bindings (object_pattern /
      // array_pattern / rest_pattern in variable_declarator name position)
      // so later identifier usages of the same name resolve as locals.
      if (
        (n.type === "object_pattern" ||
          n.type === "array_pattern" ||
          n.type === "rest_pattern") &&
        currentSymbol &&
        (currentSymbol.kind === ASTEngine.SymbolKind.Function ||
          currentSymbol.kind === ASTEngine.SymbolKind.Method)
      ) {
        // ONLY inside a function body. Module/class-level destructuring
        // produces real symbols (extractDestructuringPattern), and references
        // to those from elsewhere must keep resolving to the symbol.
        for (const b of collectPatternNames(n)) locals.add(b)
      }
      // `const name = ...` inside a function must not resolve later reads to
      // a same-named module symbol. Only inside function/method scope:
      // module/class-level declarators ARE symbols.
      if (
        n.type === "variable_declarator" &&
        currentSymbol &&
        (currentSymbol.kind === ASTEngine.SymbolKind.Function ||
          currentSymbol.kind === ASTEngine.SymbolKind.Method)
      ) {
        const nameNode = n.childForFieldName("name")
        if (nameNode) {
          if (nameNode.type === "identifier") locals.add(nameNode.text)
          else {
            for (const b of collectPatternNames(nameNode)) locals.add(b)
          }
        }
      }

      // R13: a `for (const x of xs)` / `for (let k in o)` loop variable and a
      // `catch (e)` binding shadow a same-named file-level symbol, and the
      // reference pass resolved reads of them to that symbol — so a function
      // iterating a list of `file` published `references audit->file` against an
      // unrelated module-level `function file()`. Neither binding is reachable
      // through the `variable_declarator` handler above: tree-sitter places the
      // loop variable as a DIRECT child of `for_in_statement` (a for-of/for-in
      // head contains no `variable_declarator` node at all), and a catch binding
      // hangs off `catch_clause`.
      //
      // WHY THIS IS A SEPARATE SET and not `locals`: `locals` also gates the
      // `uses` edge, and a `uses` edge to a loop variable or catch binding is
      // wanted — the graph records `` `${e}` `` inside a catch as a use of
      // `e`, exactly as R12 keeps `greet -> name` for a parameter. Seeding
      // `locals` with these names removed 891 `uses` edges over 1200 files with
      // zero additions, which is the same over-suppression that mistake already
      // made once in R12. `refShadowed` is read by the `references` guard alone,
      // where the question is only "does this name resolve to a declaration here".
      if (
        currentSymbol &&
        (currentSymbol.kind === ASTEngine.SymbolKind.Function ||
          currentSymbol.kind === ASTEngine.SymbolKind.Method)
      ) {
        if (n.type === "for_in_statement") {
          // The loop variable is the first named child: a bare `identifier`, or
          // a pattern node (patterns are already covered by the
          // object_pattern/array_pattern handler above, so only the bare form
          // is new here — which is why `for (const { a } of xs)` was already
          // right while `for (const file of xs)` was not).
          const lhs = n.namedChild(0)
          if (lhs && lhs.type === "identifier") refShadowed.add(lhs.text)
        }
        if (n.type === "catch_clause") {
          // The binding is the first named child ONLY when there is one; a bare
          // `catch { … }` has `statement_block` first and binds nothing,
          // and a read there genuinely does reach the outer declaration.
          const binding = n.namedChild(0)
          if (binding && binding.type === "identifier")
            refShadowed.add(binding.text)
        }
      }

      // R14: an ARROW FUNCTION's or FUNCTION EXPRESSION's parameters shadow, and
      // nothing covered them. R12 covered a named function's parameters via
      // `parameterNamesOf(currentSymbol)`; R13 covered loop variables and catch
      // bindings. This is the third binding form, and it fell through both for a
      // structural reason: an arrow is not a named declaration, so
      // `resolveRelationshipSymbol` never rebinds on it and the enclosing
      // function stays the current symbol — whose parameter list is a different
      // one. `function f(bbEntry: string) { return (root) => root() }` published
      // `f->root` against a module-level `function root()`, because `root` binds
      // the arrow and the shadow set was built from `f`'s parameters, which are
      // `bbEntry`.
      //
      // Measured: 227 false `references` over 1000 tracked files across 66 of
      // them, the largest of the three shadowing defects, led by the names that
      // collide most — `root`, `env`, `c`, `e`, `name`, `file`, `kind`.
      //
      // The bindings go into `refShadowed` and NOT `locals`, for the reason R13
      // established: `locals` also gates `uses`, and a use of an arrow's
      // parameter is a real use. A fresh set is built rather than adding to the
      // caller's, so the parameters shadow inside the arrow's own extent and
      // nowhere else — an arrow that shadows `root` does not make a later
      // `root()` in the enclosing function a local read.
      if (
        currentSymbol &&
        currentSymbol === prevSymbol &&
        (n.type === "arrow_function" ||
          n.type === "function_expression" ||
          n.type === "generator_function")
      ) {
        const params = n.childForFieldName("parameters")
        if (params) {
          const scoped = new Set(refShadowed)
          for (const p of params.namedChildren) {
            // `required_parameter` / `optional_parameter` hold the binding in
            // their `pattern` field; a bare `identifier` parameter is its own
            // name. Destructuring and rest parameters are already covered by the
            // pattern handler above, and re-adding them is harmless.
            if (!p) continue
            const pattern =
              p.childForFieldName("pattern") ??
              (p.type === "identifier" ? p : null)
            if (pattern && pattern.type === "identifier")
              scoped.add(pattern.text)
          }
          refShadowed = scoped
        }
      }

      // JSX component usage detection — THE `instantiates` HALF OF THE SAME ELEMENT.
      //
      // The component test lives in `jsxComponentTag` and is CALLED here, not re-spelled: the two
      // arms disagreed on three measured shapes before 2026-12-30 (see that function's header).
      // What this arm adds over the `renders` row is the LEAF target, which is the family's
      // constructor contract (`new Ns.Thing()` -> `Thing`) and what `test-intel`/`impact` read.
      //
      // FIVE FIXES, each measured before it was made:
      //   · the actor falls back to the FILE-LEVEL SENTINEL, so module-level JSX
      //     (`export const App = () => <Widget/>`) is no longer half-recorded — it used to get a
      //     `renders` row and no `instantiates` row because this arm required `currentSymbol`;
      //   · the capitalization test is the cased-letter one, so `<Foo._x/>` and `<Foo.$y/>` are no
      //     longer "components" whose leaf names nothing;
      //   · the dedupe key is the WRITTEN TAG, not the leaf: `${source}:${tag}:jsx` keeps `<Foo.Bar/>`
      //     and `<Bar/>` as two rows, where the leaf key collapsed them into one row carrying the
      //     FIRST site's line;
      //   · `line` is the element's own line for the same reason (it used to be the surviving
      //     sibling's);
      //   · the self-reference guard compares the LEAF against the actor, which is what it was
      //     trying to say (`name !== currentSymbol.name`), and it now also holds at file level.
      if (n.type === "jsx_element" || n.type === "jsx_self_closing_element") {
        const tag = jsxComponentTag(n)
        if (tag !== null) {
          const name = jsxTagLeaf(tag)
          const actor = currentSymbol?.name ?? FILE_LEVEL_SOURCE
          if (name.length > 0 && name !== actor) {
            const known = !!symbolNames[name]
            if (known) {
              const key = `${actor}:${tag}:jsx`
              if (!processed[key]) {
                processed[key] = true
                const identifier = jsxOpeningElement(n)?.namedChild(0) ?? null
                relationships.push({
                  source: actor,
                  target: name,
                  type: ASTEngine.RelationshipType.Instantiates,
                  confidence: 0.95,
                  ...this.lineField(identifier),
                  metadata: {
                    isJsxComponent: true,
                    jsxTag: tag,
                    line: n.startPosition.row + 1,
                  },
                })
              }
            }
          }
        }
      }

      // Check identifiers that reference other symbols
      // (template substitutions are owned by the template walk above —
      // letting both walks emit produced Uses+References for one read).
      if ((n.type === "identifier" || n.type === "shorthand_property_identifier") && currentSymbol) {
        // A DECLARATION'S OWN NAME is not a usage, and that holds at module level too (the
        // file-level actor fallback would otherwise emit `references (file)->E` from `enum E`
        // and `references (file)->f` from `function f`, which the second-pass probe measured).
        {
          const declParent = n.parent
          const declNameField = declParent?.childForFieldName("name")
          const declarationNodes = new Set([
            "variable_declarator",
            "function_declaration",
            "class_declaration",
            "method_definition",
            "enum_declaration",
            "enum_assignment",
            "interface_declaration",
            "type_alias_declaration",
            "namespace_declaration",
            "module_declaration",
            "internal_module",
            "import_statement",
            "import_specifier",
            "export_specifier",
            "property_signature",
            "public_field_definition",
            "formal_parameters",
            "required_parameter",
            "optional_parameter",
            "function_signature",
            "method_signature",
            "abstract_method_signature",
            "type_parameter",
          ])
          // Parameter bindings in this grammar sit in a `pattern` field (not `name`): a required/
          // optional parameter node's own identifier is the binding, never a reference. Without
          // this check `declare function f(a: Foo): void` emitted `references (file)->a`.
          const declPatternField = declParent?.childForFieldName("pattern")
          // A DESTRUCTURING PATTERN BINDING NAME IS A BINDING (TS-A-014): `const [a, b] = arr`
          // and `const { a: b } = obj` put the bound identifiers inside array_pattern/object_pattern/
          // pair_pattern/rest_pattern/assignment_pattern nodes rather than directly under the
          // declarator, so the name-field test above never sees them. Climb through the pattern
          // wrappers and treat the identifier as a binding when the climb enters a declarator (or
          // parameter) through that declaration's own NAME/PATTERN field.
          let insideDeclarationName = false
          {
            const patternWrappers = new Set([
              "array_pattern",
              "object_pattern",
              "pair_pattern",
              "rest_pattern",
              "assignment_pattern",
              "object_assignment_pattern",
              "shorthand_property_identifier_pattern",
              "required_parameter",
              "optional_parameter",
              "formal_parameters",
            ])
            let child: Node | null = n
            let q: Node | null = n.parent
            let guard = 0
            while (q && guard++ < 40) {
              if (patternWrappers.has(q.type)) {
                child = q
                q = q.parent
                continue
              }
              const nameOfQ = q.childForFieldName("name")
              const patternOfQ = q.childForFieldName("pattern")
              if (
                (nameOfQ && child && nameOfQ.startIndex <= child.startIndex && child.endIndex <= nameOfQ.endIndex) ||
                (patternOfQ && child && patternOfQ.startIndex <= child.startIndex && child.endIndex <= patternOfQ.endIndex)
              ) {
                insideDeclarationName = true
              }
              break
            }
          }
          if (
            insideDeclarationName ||
            (declParent &&
              declarationNodes.has(declParent.type) &&
              ((declNameField && declNameField.id === n.id) ||
                (declPatternField &&
                  declPatternField.type === "identifier" &&
                  declPatternField.id === n.id)))
          ) {
            for (let i = 0; i < n.namedChildCount; i++) {
              const child = n.namedChild(i)
              if (child)
                processNode(child, currentSymbol, locals, refShadowed)
            }
            return
          }
        }
        let inTemplate = false
        for (let tp = n.parent; tp; tp = tp.parent) {
          if (tp.type === "template_substitution") {
            inTemplate = true
            break
          }
          if (
            tp.type === "function_declaration" ||
            tp.type === "method_definition" ||
            tp.type === "arrow_function" ||
            tp.type === "function_expression" ||
            tp.type === "class_declaration"
          )
            break
        }
        if (!inTemplate) {
          const name = n.text

          // Skip if this is a declaration, not a usage. web-tree-sitter hands
          // out FRESH wrapper objects per access — compare by id, never by
          // reference (the JS J4 quirk; the old `nameField === n` never
          // matched, so declarations leaked through as references).
          const parent = n.parent
          if (
            parent &&
            (parent.type === "variable_declarator" ||
              parent.type === "function_declaration" ||
              parent.type === "class_declaration" ||
              parent.type === "method_definition")
          ) {
            const nameField = parent.childForFieldName("name")
            if (nameField && nameField.id === n.id) {
              // This is a declaration, not a usage
              for (let i = 0; i < n.namedChildCount; i++) {
                const child = n.namedChild(i)
                if (child)
                  processNode(child, currentSymbol, locals, refShadowed)
              }
              return
            }
          }

          // M14 #419 T6 / M37 TSD2: a name bound by a function-local pattern
          // or plain declarator is a local — the identifier usage refers to
          // the local, never to a same-named module/class symbol.
          // TSD5: an identifier in instanceof-RHS position is a TYPE check —
          // extractDeclaredTypeRefs emits the instanceof_check reference, so
          // a second plain references edge here is double-emission.
          // M14 #858 NOTE: the callee of a wrapped `new` is deliberately NOT
          // suppressed here. The unwrapped control (`new Engine(1)` with Engine a
          // declared symbol) also emits this `references` edge today — measured on
          // the fixture at this commit — and the contract this fix establishes is
          // that the wrapped form is INDISTINGUISHABLE from the unwrapped one. An
          // extra suppression limited to the wrapped spelling would have created
          // the very asymmetry the issue is about. Whether a constructed class
          // name should emit `references` at all is a separate, wider question
          // (the oracle derives only `instantiates` for new_expression) and is
          // filed rather than changed inside this fix.
          const rhsOfTypeCheck =
            n.parent?.type === "binary_expression" &&
            (() => {
              const p2 = n.parent!
              for (let i = 0; i < p2.childCount; i++) {
                const c = p2.child(i)
                if (c && !c.isNamed && c.text === "instanceof") return true
              }
              return false
            })()
          // A PARAMETER shadows every module- and class-level name for the whole
          // body of its function, and this pass resolves by NAME: with an
          // `interface Deps { root }` in the file, `function f(root) { return root
          // }` published `f->root`, recording the function as referencing an
          // interface property it never touches. Measured: 160 of 2,880 references
          // (5.6%) over 700 tracked files, led by `n`, `root`, `name`, `src`.
          //
          // The test belongs HERE and not in `locals`, because `locals` is also
          // what suppresses the `uses` edge — and a `uses` edge to a parameter is
          // wanted (interp-uses pins `greet -> name` for a template interpolation of
          // its own parameter). Seeding `locals` with parameters silenced those and
          // the fixture caught it. So: suppress the NAME-RESOLVED reference only.
          if (
            locals.has(name) ||
            refShadowed.has(name) ||
            parameterNamesOf(currentSymbol).has(name) ||
            rhsOfTypeCheck
          ) {
            // still recurse into children (e.g. nested member paths)
          } else if (!!symbolNames[name] && name !== currentSymbol.name) {
            const key = `${currentSymbol.name}:${name}`
            if (!!!processed[key]) {
              processed[key] = true

              relationships.push({
                source: currentSymbol.name,
                target: name,
                type: ASTEngine.RelationshipType.References,
                confidence: 0.8,
                ...this.lineField(n),
                metadata: {
                  line: n.startPosition.row + 1,
                },
              })
            }
          }
        } // !inTemplate
      }

      // Check type references
      if (
        (n.type === "type_identifier" || n.type === "generic_type") &&
        currentSymbol
      ) {
        // A TYPE DECLARATION'S OWN NAME (`interface A`, `type B`, `class C`) is a binding, not a
        // type usage. With the file-level actor fallback this emitted `uses (file)->A` and
        // `uses (file)->B` (second-pass probe R009-ifaceOnly / R009-typeAliasOnly).
        const declParent = n.parent
        const declNameField = declParent?.childForFieldName("name")
        const ownTypeDeclarationName =
          !!declParent &&
          !!declNameField &&
          declNameField.id === n.id &&
          [
            "interface_declaration",
            "type_alias_declaration",
            "class_declaration",
            "abstract_class_declaration",
            "enum_declaration",
            "namespace_declaration",
            "module_declaration",
            "internal_module",
            "type_parameter",
          ].includes(declParent.type)
        if (!ownTypeDeclarationName) {
          // TS-A-013: a type mention OWNED BY A DECLARATION (interface member type, type-alias
          // RHS, variable annotation) is published by `extractDeclaredTypeRefs` under that owner
          // (`references X->T(declared_type/type_alias)` + `uses X->T`). The file-level actor
          // fallback must not ALSO publish `uses (file)->T` for the same mention. A function-level
          // symbol keeps its own `uses X->T` row (the fixtures pin that surface).
          let declarationOwnedByAnother = false
          if (currentSymbol.name === FILE_LEVEL_SOURCE) {
            for (let a = n.parent; a; a = a.parent) {
              if (
                a.type === "interface_declaration" ||
                a.type === "type_alias_declaration" ||
                a.type === "variable_declarator" ||
                a.type === "class_declaration" ||
                a.type === "class" ||
                a.type === "abstract_class_declaration" ||
                a.type === "public_field_definition" ||
                a.type === "property_signature" ||
                a.type === "function_declaration" ||
                a.type === "function_signature" ||
                a.type === "method_definition" ||
                a.type === "method_signature" ||
                a.type === "enum_declaration"
              ) {
                declarationOwnedByAnother = true
                break
              }
              if (a.type === "program") break
            }
          }
          const typeName =
            n.type === "generic_type" ? n.namedChild(0)?.text : n.text

          if (
            !declarationOwnedByAnother &&
            typeName &&
            !!symbolNames[typeName] &&
            typeName !== currentSymbol.name
          ) {
            const key = `${currentSymbol.name}:${typeName}:type`
            if (!!!processed[key]) {
              processed[key] = true

              relationships.push({
                source: currentSymbol.name,
                target: typeName,
                type: ASTEngine.RelationshipType.Uses,
                confidence: 0.9,
                // A `generic_type` starts at its base name, but the USED name here
                // is that base too — take the base node so a multi-line type
                // argument list cannot pull the line onto a bracket (scala
                // mechanism 2).
                ...this.lineField(
                  n.type === "generic_type" ? (n.namedChild(0) ?? n) : n,
                ),
                metadata: {
                  isTypeReference: true,
                  line: n.startPosition.row + 1,
                },
              })
            }
          }
        }
      }

      // M14 #419 T3: template_literal interpolation — `hi ${name} x${n + 1}`
      // reads name and n inside the enclosing function. The substituted
      // identifiers are expression usages, so emit Uses on each identifier
      // child of template_substitution — UNLESS the name is bound by a
      // function-local declarator/pattern (TSD2: the interpolation reads the
      // local, not a same-named module symbol).
      if (n.type === "template_substitution" && currentSymbol) {
        // M49 W4 (J6 twin, javascript/j6): a substituted identifier is a READ
        // only when it is not part of a call's callee expression and not an
        // assignment target — the same gates the field-access rule below
        // applies (a callee is covered by `calls`; a receiver belongs to that
        // callee). Pre-fix `${fn(x)}` fabricated `uses fn` and `${obj.m(x)}`
        // fabricated `uses obj`; the javascript twin's five edges were the
        // measured defect, this is the same rule one language over.
        const inCalleeOrWritePosition = (id: Node): boolean => {
          let cur: any = id
          while (cur) {
            const p = cur.parent
            if (!p || p.type === "template_substitution") break
            if (p.type === "call_expression") {
              const fn = p.childForFieldName("function")
              if (
                fn &&
                fn.startIndex <= id.startIndex &&
                id.endIndex <= fn.endIndex
              )
                return true
            }
            if (
              p.type === "assignment_expression" ||
              p.type === "augmented_assignment_expression"
            ) {
              const left = p.childForFieldName("left") ?? p.namedChild(0)
              if (
                left &&
                left.startIndex <= id.startIndex &&
                id.endIndex <= left.endIndex
              )
                return true
            }
            cur = p
          }
          return false
        }
        const sub = (nn: Node): void => {
          for (let i = 0; i < nn.namedChildCount; i++) {
            const c = nn.namedChild(i)
            if (!c) continue
            if (c.type === "identifier" && c.text !== currentSymbol!.name) {
              if (locals.has(c.text)) continue
              if (inCalleeOrWritePosition(c)) continue
              const key = `${currentSymbol!.name}:${c.text}:template`
              if (!processed[key]) {
                processed[key] = true
                relationships.push({
                  source: currentSymbol!.name,
                  target: c.text,
                  type: ASTEngine.RelationshipType.Uses,
                  confidence: 0.85,
                  ...this.lineField(c),
                  metadata: {
                    isTemplateInterpolation: true,
                    line: c.startPosition.row + 1,
                  },
                })
              }
            } else if (c.type !== "identifier") {
              sub(c)
            }
          }
        }
        sub(n)
      }

      // M14 #419 T4: field-access Uses — member reads are usages of the
      // accessed member. Skip the member when it is the callee of a call
      // (calls edges cover that — TSD6: the old `=== n` object comparison
      // never matched web-tree-sitter's fresh wrappers, so every method call
      // double-emitted calls + uses), skip JSX element tags, and skip the
      // ASSIGNMENT-LHS span (TSD1, JAD1-class: `this.count = 0` is a write,
      // not a read; augmented `+=` shares the left field).
      if (
        (n.type === "member_expression" || n.type === "subscript_expression") &&
        currentSymbol
      ) {
        const isCallCallee =
          n.parent?.type === "call_expression" &&
          n.parent.childForFieldName("function")?.id === n.id
        const isOptionalChainRoot = n.parent?.type === "optional_chain"
        const pType = n.parent?.type
        let isWrite = false
        if (
          pType === "assignment_expression" ||
          pType === "augmented_assignment_expression"
        ) {
          const lhs =
            n.parent!.childForFieldName("left") ?? n.parent!.namedChild(0)
          isWrite =
            !!lhs &&
            lhs.startIndex === n.startIndex &&
            lhs.endIndex === n.endIndex
        }
        if (!isCallCallee && !isOptionalChainRoot && !isWrite) {
          const prop =
            n.childForFieldName("property") ??
            (n.namedChildCount > 0 ? n.namedChild(n.namedChildCount - 1) : null)
          if (prop) {
            const name = prop.text
            // M49 W13 fixed a blind spot here: a PRIVATE member read
            // (`this.#count`) emitted nothing while a public one
            // (`this.count`) and a private METHOD call (`this.#step()`) both
            // did — the membership test compared the node's raw text against
            // a symbol set that stored the stripped name, so it was always
            // false. W13 normalized the LOOKUP against the then-stripped
            // symbols; M49 W15 (#813) instead made the SYMBOL carry the
            // declared `#` spelling, so the node's own text is now exactly the
            // symbol key and both sides agree without normalization. The
            // TARGET keeps the `#` spelling, which is what the calls edge
            // already carried (`calls run->#step`) and what the javascript
            // twin emits (`uses Store->#update_version`).
            // #813: symbols now carry the DECLARED `#` spelling, so the
            // membership test uses the node's own text directly (this rule's
            // old `#`-strip normalization existed only because symbols were
            // stored stripped).
            const lookupName = name
            if (
              !!symbolNames[lookupName] &&
              lookupName !== currentSymbol.name
            ) {
              // THE USES HALF OF THE OWNER CHANNEL (2026-11-17, JS-twin parity). A member READ
              // carries the same receiver evidence a member CALL does, from the SAME per-file
              // collection: `metadata.owner` + `metadata.ownerEvidence` are the keys
              // `member-owner-resolution.ts` reads (it withdraws the name binding for an
              // owner-carrying calls/uses row and re-resolves inside the owner), so without these
              // two keys a read like `cfg.worker.run()`'s `cfg.worker` was bound by the name model
              // and its arbitrary winner — measured 0 of 606 uses rows carried an owner on a
              // 200-file stride before this change.
              //
              // The UNRESOLVED marker is the honest other half, exactly as on the calls side: when
              // the receiver is a local binding whose type this file does not state, a member name
              // cannot identify a declaration, so the row keeps its spelling and the store
              // withdraws the name binding (`typescriptUnresolvedReceiver`, consumed by
              // `claimOwnerCarryingTargets`). Adding the owner WITHOUT the marker would be a
              // one-sided claim — the name model would keep binding every row the analyzer could
              // not type.
              const ownerHint = this.receiverOwnerType(
                n,
                receiverFacts,
                this.scopeIdOf(n),
              )
              // SAME CONTRACT AS THE CALLS PASS (2026-11-26): an unproven receiver is
              // withdrawn, not offered to the name model. The `uses` pass had the identical
              // shape-by-shape predicate and the identical hole.
              const unresolvedReceiver =
                !ownerHint && n.type === "member_expression"
              // THE DEDUPE KEY GAINS THE OWNER when one is stated. Two reads of the SAME member
              // name through receivers of DIFFERENT types are two facts; collapsing them was the
              // calls-side bug the JS audit fixed for `this.<field>` maps (a row from class A could
              // be charged to B). Rows with no owner keep the old key byte for byte, so the
              // no-owner population is unchanged.
              const key = `${currentSymbol.name}:${name}:field${ownerHint ? `:${ownerHint.type}` : ""}`
              if (!processed[key]) {
                processed[key] = true
                relationships.push({
                  source: currentSymbol.name,
                  target: name,
                  type: ASTEngine.RelationshipType.Uses,
                  confidence: 0.85,
                  ...this.lineField(prop),
                  metadata: {
                    isFieldAccess: true,
                    line: prop.startPosition.row + 1,
                    ...(ownerHint
                      ? {
                          owner: ownerHint.type,
                          ownerEvidence: ownerHint.evidence,
                        }
                      : {}),
                    ...(unresolvedReceiver
                      ? { typescriptUnresolvedReceiver: true }
                      : {}),
                  },
                })
              }
            }
          }
        }
      }

      // Recurse
      for (let i = 0; i < n.namedChildCount; i++) {
        const child = n.namedChild(i)
        if (child) {
          processNode(child, currentSymbol, locals, refShadowed)
        }
      }
    }

    processNode(node, null, new Set(), new Set())
  }

  /**
   * M14 #858: emit the instantiation edge for a constructor node. Extracted from
   * the new_expression branch so the wrapped-`new` path (below) and the parser's
   * own new_expression path cannot drift apart — same leaf-identity rule (TSD3),
   * same generic-argument strip, same intrinsic filter.
   */
  private pushInstantiation(
    constructor: Node,
    expressionNode: Node,
    sourceName: string,
    relationships: ASTEngine.UniversalRelationship[],
  ): void {
    // X8 (RULED 2026-09-27): construction candidates are NAMEABLE LEAVES only.
    //
    // Without this, an ANONYMOUS constructor publishes a span of SOURCE TEXT as a
    // name. Measured on this analyzer's own output: `new (e.constructor as any)(...)`
    // published `instantiates -> "constructor as any)"`, `new (getCtor())()` published
    // `"(getCtor())"`, and `new (class {})()` published `"(class {})"` — against a
    // correct `new Foo()` -> `Foo` control. A target that is source text names nothing
    // a consumer can navigate to, which is the unresolvable-identity class reached
    // through a malformed CONSTRUCT rather than a missing edge.
    //
    // This went unnoticed because the typescript ORACLE had the identical bug, so the
    // two agreed and the differential reported 100% — the same shared-premise shape as
    // the svelte reserved-namespace finding. Fixing the truth side is what exposed it;
    // see validation/m49/ledger.json SVELTE1/X8 and the D12-era commit.
    //
    // The list is the javascript twin's, which already carries this guard with the
    // comment "deriving their raw expression text fabricated unmatchable oracle edges
    // (lodash corpus)", plus `nested_identifier`, which the TypeScript grammar emits
    // for a qualified name and which excluding would suppress `new ns.Thing()`. Verified
    // by tree-walk over vue-core: the ONLY non-nameable constructor there is
    // `parenthesized_expression`.
    const NAMEABLE_CTOR = new Set([
      "identifier",
      "member_expression",
      "nested_identifier",
      "qualified_identifier",
      "generic_type",
      "template_type",
      "type_identifier",
      "type_descriptor",
      "primitive_type",
    ])
    if (!NAMEABLE_CTOR.has(constructor.type)) return

    let className = constructor.text

    // Handle generic instantiation: new Map<K, V>()
    if (constructor.type === "generic_type") {
      const typeName = constructor.namedChild(0)
      if (typeName) className = typeName.text
    }
    // TSD3 (leaf identity contract): qualified `new ns.Thing()` — target is the
    // LEAF (Thing), matching the JS analyzer and TS's own member-call reduction;
    // emitting "ns.Thing" fabricated targets no symbol index could join (the
    // import alias is not a type). Also strip generic arguments from member ctors.
    const dot = className.lastIndexOf(".")
    if (dot !== -1 && dot < className.length - 1)
      className = className.slice(dot + 1)
    const lt = className.indexOf("<")
    if (lt !== -1) className = className.slice(0, lt)

    // Global constructor intrinsics/DOM APIs: `new Promise()` is construction of
    // the RUNTIME, not of a project type — same rationale as the JVM stdlib
    // filters (family parity with JS).
    if (JS_GLOBAL_CONSTRUCTORS.has(className)) return

    // TS PARITY WITH JS JA-065 (2026-12-29): a MEMBER-EXPRESSION CONSTRUCTOR
    // (`new ns.Thing()`, `new this.Thing()`) is a RECEIVER reference, not a bare name. The edge
    // target is the LEAF (TSD3 leaf identity), but the leaf alone cannot identify WHICH `Thing`
    // is constructed; publishing it with no receiver evidence let the store's name pass bind
    // `new ns.Thing()` to an unrelated same-named local. Stamp the same unresolved-receiver
    // evidence a member CALL carries (`typescriptUnresolvedReceiver` + `calleeExpression` +
    // `bindReason`) so the owner withdrawal NULLs the name-pass guess and binding-resolution
    // re-attaches only the import-proven ones (namespace / default / require). A BARE
    // `new Thing()` keeps no marker and is unchanged.
    const memberCtor =
      constructor.type === "member_expression" ||
      constructor.type === "nested_identifier"
    relationships.push({
      source: sourceName,
      target: className,
      type: ASTEngine.RelationshipType.Instantiates,
      confidence: 1.0,
      // The CLASS NAME node: for `new ns.Thing()` that is the property leaf,
      // since the target is the leaf (TSD3 leaf identity).
      ...this.lineField(
        constructor.type === "member_expression"
          ? (constructor.childForFieldName("property") ?? constructor)
          : constructor,
      ),
      metadata: {
        // #873: the site line is the SAME node `lineField` stamps above, in the
        // SAME base — a row must not carry two different sites, let alone two
        // different bases (this one differed by up to 5 rows on element-plus).
        line:
          (constructor.type === "member_expression"
            ? (constructor.childForFieldName("property") ?? constructor)
            : constructor
          ).startPosition.row + 1,
        ...(memberCtor
          ? {
              calleeExpression: String(constructor.text ?? ""),
              typescriptUnresolvedReceiver: true,
              bindReason: "receiver-type-unknown",
            }
          : {}),
      } as any,
    })
  }

  /**
   * M14 #858: a `new` whose constructor is written on the NEXT line is not a
   * new_expression in the pinned tsx/typescript grammar. Verified on the wasm:
   *
   *   const b = new        lexical_declaration[ ..., identifier("new") ]
   *     Other(2)           expression_statement[ call_expression[ identifier("Other") ] ]
   *
   * The grammar closes the statement at the bare `new`, so the instantiation was
   * silently lost while a `calls` edge AND a bare-identifier `references` edge
   * were fabricated for a class name that is never called as a method. Recognised
   * from the tree rather than heuristically: the call_expression's previous
   * statement sibling must END with a bare `new` identifier written on an
   * earlier line than the call.
   */
  private isWrappedNewConstructor(call: Node): boolean {
    if (call.type !== "call_expression") return false
    const stmt = call.parent
    if (!stmt || stmt.type !== "expression_statement") return false
    const prev = stmt.previousSibling
    if (!prev) return false
    let last: Node | null = prev
    while (last && last.namedChildCount > 0)
      last = last.namedChild(last.namedChildCount - 1)
    if (!last || last.type !== "identifier" || last.text !== "new") return false
    return last.startPosition.row < call.startPosition.row
  }

  /**
   * A DECORATOR IS A `decorates` RELATIONSHIP — not a `references` row.
   *
   * THE RELABEL, and why it is not cosmetic. `@sealed` on a class is a declaration modifier the
   * JVM/F# family stores as metadata and this lane used to publish as a `references` edge from
   * the decorated symbol to the decorator. A `references` row is a claim that the symbol's body
   * MENTIONS a type/name; a decorator is applied TO the declaration, and the ten stored values
   * had no honest spelling for that. The owner admitted `decorates` (src/ast/types.ts) for it, so
   * the row becomes `Decorates` with the SAME source (the decorated declaration), the SAME target
   * (the decorator's name leaf, `@module.Decorator` -> `Decorator`, from `extractDecoratorName`),
   * the SAME line (the decorator's own line, M59 #860) and the SAME one-row-per-decorator rule.
   *
   * A DECORATOR'S ARGUMENT IS NOT A ROW: `@Get('/path')` publishes `decorates: handler -> Get`
   * only; `/path` is an argument of the decorator, not a declaration the decorator names.
   *
   * NO DOUBLE EMISSION: the call/reference walks skip decorator position (`inDecoratorPosition`),
   * so replacing this type cannot leave the old `references` row behind for the same site — and
   * the `isDecorator` metadata key is kept as the edge's own provenance marker for consumers that
   * were written against the old row.
   *
   * M59 #860: the line travels in metadata.decoratorLines, parallel to symbol.decorators (the
   * same lockstep pattern as extendsLines/implementsLines). A decorator whose line was never
   * recorded stays line-less rather than borrowing the declaration's line — never invent a line
   * (#823).
   */
  private extractDecoratorRelationships(
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
  ): void {
    for (const symbol of symbols) {
      if (symbol.decorators && symbol.decorators.length > 0) {
        const lines = symbol.metadata?.decoratorLines as
          | Array<number | null>
          | undefined
        for (let i = 0; i < symbol.decorators.length; i++) {
          const decorator = symbol.decorators[i]
          const line = lines?.[i]
          relationships.push({
            source: symbol.name,
            target: decorator,
            type: ASTEngine.RelationshipType.Decorates,
            confidence: 1.0,
            ...(typeof line === "number" ? { line_number: line } : {}),
            metadata: {
              isDecorator: true,
              decoratorLine: typeof line === "number" ? line : null,
            },
          })
        }
      }
    }
  }

  /**
   * The first symbol with this name satisfying `pred`, in DECLARATION order —
   * `findItem`'s exact contract, answered from the name index when one exists
   * (R2b). One helper for all three call sites that used to be independent
   * linear scans over the whole symbol array: the enclosing-symbol resolver
   * (twice per declaration node, in two passes) and the override-keyword arm
   * (once per `override` member). Repeated names keep first-wins, which is the
   * contract rather than an accident: two classes each declaring `save()`
   * resolve to the same owner the array scan always chose.
   */
  private firstSymbolNamed(
    name: string,
    pred: (s: ASTEngine.UniversalSymbol) => boolean,
    symbols: ASTEngine.UniversalSymbol[],
  ): ASTEngine.UniversalSymbol | undefined {
    const bucket = this._symbolIndex?.get(name)
    if (bucket) {
      for (const s of bucket) if (pred(s)) return s
      return undefined
    }
    // No index (a caller outside the normal phase order): fall back to the
    // array, so resolution can never be WORSE than it was.
    return findItem(symbols, (s) => s.name === name && pred(s))
  }

  private extractOverrideRelationships(
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
  ): void {
    for (const symbol of symbols) {
      if (symbol.metadata?.isOverride && symbol.ownerName) {
        // Find the parent class
        const parentClass = this.firstSymbolNamed(
          symbol.ownerName,
          (s) => s.kind === ASTEngine.SymbolKind.Class,
          symbols,
        )
        if (parentClass && parentClass.metadata?.extends) {
          const baseClasses = parentClass.metadata.extends as string[]
          for (const baseClass of baseClasses) {
            relationships.push({
              source: `${symbol.ownerName}.${symbol.name}`,
              target: `${baseClass}.${symbol.name}`,
              type: ASTEngine.RelationshipType.Overrides,
              confidence: 0.95,
              // The OVERRIDING declaration's own range (M59 #825): the edge names
              // the member, so it takes the member's line, not the class's.
              ...(symbol.range?.startLine
                ? { line_number: symbol.range.startLine }
                : {}),
              metadata: {
                baseClass,
              },
            })
          }
        }
      }
    }

    // M49 #759 (svelte-wave verification, Spring.subscribe -> Readable.subscribe):
    // interface-heritage member overrides emitted NOTHING — the class pass
    // above requires metadata.isOverride (an `override` keyword concept) and
    // a Class-kind parent, so interface_declaration members were invisible.
    // Structural tier, in-file only, transitive BFS mirroring the oracle's
    // truth walk (deriveTreeEdges depth-10): a member declared in the
    // interface AND anywhere up the heritage chain overrides. Honest
    // abstention: if the interface overloads a name (same name declared
    // twice), no pairing — the oracle's signature gate would decide and the
    // analyzer carries no textual-signature truth.
    const ifaceMembers = new Map<string, ASTEngine.UniversalSymbol[]>()
    const ifaceByName = new Map<string, ASTEngine.UniversalSymbol>()
    for (const s of symbols) {
      if (s.kind === ASTEngine.SymbolKind.Interface) ifaceByName.set(s.name, s)
      if (
        s.ownerKind === ASTEngine.SymbolKind.Interface &&
        (s.kind === ASTEngine.SymbolKind.Method ||
          s.kind === ASTEngine.SymbolKind.Property)
      ) {
        const list = ifaceMembers.get(s.ownerName!) ?? []
        list.push(s)
        ifaceMembers.set(s.ownerName!, list)
      }
    }
    for (const iface of symbols) {
      if (iface.kind !== ASTEngine.SymbolKind.Interface) continue
      const bases = iface.metadata?.extends as string[] | undefined
      if (!bases || bases.length === 0) continue
      const members = ifaceMembers.get(iface.name) ?? []
      if (members.length === 0) continue
      // Overload abstention: a name declared twice in this interface cannot
      // be paired name-only.
      const nameCounts = new Map<string, number>()
      for (const m of members)
        nameCounts.set(m.name, (nameCounts.get(m.name) ?? 0) + 1)
      const seenBase = new Set<string>()
      const queue: string[] = [...bases]
      let depth = 0
      while (queue.length && depth < 10) {
        depth++
        const base = queue.shift()!
        if (seenBase.has(base)) continue
        seenBase.add(base)
        const baseDecl = ifaceByName.get(base)
        if (!baseDecl) continue // external/unresolved base: the analyzer's job, not in-file truth
        const baseMembers = ifaceMembers.get(base) ?? []
        for (const m of members) {
          if ((nameCounts.get(m.name) ?? 0) > 1) continue
          if (baseMembers.some((bm) => bm.name === m.name)) {
            relationships.push({
              source: `${iface.name}.${m.name}`,
              target: `${base}.${m.name}`,
              type: ASTEngine.RelationshipType.Overrides,
              confidence: 0.95,
              // The redeclaring member's own line (M59 #825), from its symbol
              // range rather than the interface's.
              ...(m.range?.startLine ? { line_number: m.range.startLine } : {}),
              metadata: {
                baseInterface: base,
              },
            })
          }
        }
        const baseBases = baseDecl.metadata?.extends as string[] | undefined
        if (baseBases) queue.push(...baseBases)
      }
    }

    // M49 W22 (rotation-found, vue-core `packages/reactivity/src/effect.ts`):
    // a CLASS implementing an in-file INTERFACE emitted no override for the
    // members it supplies, so `ReactiveEffect.notify -> Subscriber.notify` was
    // permanently MISSING. The contract is the one java already carries
    // (clojure `TransformerIterator`: `Empty.add -> Buffer.add`, probe-verified)
    // and the one the oracle derives generically — `declParents` takes
    // `extends` AND `implements` edges whose target resolves in-file, which is
    // why java's lane reads 0 missing while typescript's carried this gap.
    //
    // Lockstep with the oracle's member set, deliberately asymmetric:
    //   - the CLASS side is METHODS only. A class field is
    //     `public_field_definition`, which the oracle excludes by name so truth
    //     cannot outrun the analyzer (`property_signature` is an INTERFACE
    //     member and stays in, because the analyzer's interface-heritage arm
    //     does emit those);
    //   - the BASE side is the interface's methods and properties, walked
    //     transitively along `extends` (depth 10, mirroring the oracle's
    //     declParents walk and this method's interface arm above);
    //   - abstention matches the arm above: an overloaded name on either side
    //     cannot be paired name-only, because the analyzer carries no textual
    //     signature truth — the oracle's `sigCompatible` gate would decide.
    //   - the base name is used VERBATIM (metadata.implements is what emits the
    //     `implements` edge the oracle reads). A qualified or generic target is
    //     therefore unresolved on both sides, which is what lockstep means.
    const classMethods = new Map<string, ASTEngine.UniversalSymbol[]>()
    for (const s of symbols) {
      if (
        s.ownerKind === ASTEngine.SymbolKind.Class &&
        (s.kind === ASTEngine.SymbolKind.Method ||
          // A GET/SET ACCESSOR IS A method_definition IN THE GRAMMAR (TS-A3-006, round 3): the
          // oracle's override member set derives it as a method, and a subclass accessor DOES
          // shadow the base accessor (the oracle's J10 ruling already records that widening). The
          // analyzer classified the accessor as a Property symbol (isAccessor) so the class-side
          // method filter skipped it and `class B { get x(){} } class C extends B { get x(){} }`
          // emitted no `overrides` edge unless the `override` keyword was written. A plain class
          // FIELD (public_field_definition) stays OUT of this set — the oracle excludes it, and
          // the lockstep rule above says class fields must not pair by name.
          (s.kind === ASTEngine.SymbolKind.Property && s.metadata?.isAccessor === true)) &&
        s.ownerName
      ) {
        const list = classMethods.get(s.ownerName) ?? []
        list.push(s)
        classMethods.set(s.ownerName, list)
      }
    }
    const seenOverride = new Set<string>(
      relationships
        .filter((r) => r.type === ASTEngine.RelationshipType.Overrides)
        .map((r) => `${r.source}\u0000${r.target}`),
    )
    // M1: the same structural arm now walks a class's EXTENDS bases too, not
    // only its `implements`. `override` is OPTIONAL in TypeScript (it is only
    // required under `noImplicitOverride`), so the keyword arm above fires for
    // a minority of real overrides: `class Sub extends Base { run() {} }`
    // emitted nothing, while the identical member under `implements` paired.
    // The oracle already derives these as truth — `declParents` takes `extends`
    // AND `implements` edges whose target resolves in-file
    // (script/m14/differential.ts:12469) — so this was a live MISSING, proven
    // by running the oracle on the shape: truth `Sub.run -> Base.run`,
    // analyzer nothing.
    //
    // Lockstep rules, unchanged from the implements arm:
    //   - the CLASS side is METHODS only (a class field is
    //     `public_field_definition`, which the oracle excludes by name so truth
    //     cannot outrun the analyzer);
    //   - the BASE side is an interface's methods+properties, or a base CLASS's
    //     methods — the same member sets the oracle pools per declaration;
    //   - abstention: an overloaded name on either side cannot be paired
    //     name-only (no textual signature truth here; the oracle's
    //     `sigCompatible` gate would decide);
    //   - a base that resolves to no in-file declaration abstains, which is
    //     also how a QUALIFIED base (`extends ns.Base`) abstains — the oracle
    //     skips dotted declParents for the same reason;
    //   - a keyword-emitted edge is never duplicated (seenOverride is seeded
    //     from the edges already pushed).
    const classByName = new Map<string, ASTEngine.UniversalSymbol>()
    for (const s of symbols) {
      if (s.kind === ASTEngine.SymbolKind.Class) classByName.set(s.name, s)
    }
    for (const cls of symbols) {
      if (cls.kind !== ASTEngine.SymbolKind.Class) continue
      const implemented =
        (cls.metadata?.implements as string[] | undefined) ?? []
      const extended = (cls.metadata?.extends as string[] | undefined) ?? []
      const bases = [...implemented, ...extended]
      if (bases.length === 0) continue
      const members = classMethods.get(cls.name) ?? []
      if (members.length === 0) continue
      const memberCounts = new Map<string, number>()
      for (const m of members)
        memberCounts.set(m.name, (memberCounts.get(m.name) ?? 0) + 1)
      const seenBase = new Set<string>()
      const queue: string[] = [...bases]
      let depth = 0
      while (queue.length && depth < 10) {
        depth++
        const base = queue.shift()!
        if (seenBase.has(base) || base === cls.name) continue
        seenBase.add(base)
        const ifaceDecl = ifaceByName.get(base)
        const classDecl = classByName.get(base)
        const baseDecl = ifaceDecl ?? classDecl
        if (!baseDecl) continue // external/unresolved base: not in-file truth
        const isInterfaceBase =
          ifaceDecl !== undefined && classDecl === undefined
        const baseMembers = isInterfaceBase
          ? (ifaceMembers.get(base) ?? [])
          : (classMethods.get(base) ?? [])
        for (const m of members) {
          if ((memberCounts.get(m.name) ?? 0) > 1) continue
          const matching = baseMembers.filter((bm) => bm.name === m.name)
          // Overload abstention on the base side too: two declarations of the
          // name in the base cannot be paired name-only.
          if (matching.length !== 1) continue
          const key = `${cls.name}.${m.name}\u0000${base}.${m.name}`
          if (seenOverride.has(key)) continue
          seenOverride.add(key)
          relationships.push({
            source: `${cls.name}.${m.name}`,
            target: `${base}.${m.name}`,
            type: ASTEngine.RelationshipType.Overrides,
            confidence: 0.95,
            // The IMPLEMENTING member's own line (M59 #825): the edge names the
            // member, so it takes the member's line, not the class's.
            ...(m.range?.startLine ? { line_number: m.range.startLine } : {}),
            metadata: isInterfaceBase
              ? { implementedInterface: base }
              : { extendedClass: base },
          })
        }
        // transitive: an interface base continues along `extends`; a class base
        // along ITS extends/implements — the same links the oracle's declParents
        // pools for that declaration.
        const baseExtends = baseDecl.metadata?.extends as string[] | undefined
        if (baseExtends) queue.push(...baseExtends)
        const baseImplements = baseDecl.metadata?.implements as
          | string[]
          | undefined
        if (baseImplements) queue.push(...baseImplements)
      }
    }
  }

  /**
   * M49 dup-key ruling (Option A — #746): object-literal members collapse
   * last-wins. JS executes the LAST same-key declaration; the TS analyzer
   * must match (web-family contract: same shape, same graph regardless of
   * file extension). Slot model mirrors the JS analyzer's ruled
   * accessor-slot-semantics contract exactly:
   *   - get/set accessor members occupy kind-keyed slots (`x#get`, `x#set`)
   *     and COEXIST (B5 family contract);
   *   - a later PLAIN member (method or data pair) takes the plain slot and
   *     KILLS all accessor slots of that name (data replaces the descriptor);
   *   - class bodies are OVERLOAD territory — never collapsed (this pass
   *     only descends `object` nodes).
   * Dead members are spliced from the symbols array (before the symbol map
   * build); the dead-span list is RETURNED so phantom calls/uses emitted in
   * later phases can be dropped by a post-walk filter
   * (filterPhantomDupKeyEdges) — the calls/uses phases run AFTER this pass,
   * so filtering here would see an empty relationship array.
   */
  private collapseDuplicateObjectMembers(
    rootNode: Node,
    symbols: ASTEngine.UniversalSymbol[],
  ): {
    name: string
    startRow: number
    endRow: number
    startCol: number
    endCol: number
  }[] {
    type Dead = {
      name: string
      startRow: number
      endRow: number
      startCol: number
      endCol: number
    }
    const dead: Dead[] = []
    const accessorKind = (m: Node): "get" | "set" | undefined => {
      for (let i = 0; i < m.childCount; i++) {
        const c = m.child(i)
        if (c && !c.isNamed && (c.text === "get" || c.text === "set"))
          return c.text as "get" | "set"
      }
      for (let i = 0; i < m.namedChildCount; i++) {
        const c = m.namedChild(i)
        if (c && (c.type === "get" || c.type === "set"))
          return c.type as "get" | "set"
      }
      return undefined
    }
    const visit = (n: Node): void => {
      if (n.type === "object") {
        const slots = new Map<
          string,
          { node: Node; plain: boolean; name: string }
        >()
        for (let i = 0; i < n.namedChildCount; i++) {
          const m = n.namedChild(i)
          if (!m || (m.type !== "method_definition" && m.type !== "pair"))
            continue
          const raw =
            m.childForFieldName("name")?.text ??
            m.childForFieldName("key")?.text
          if (!raw) continue
          const acc =
            m.type === "method_definition" ? accessorKind(m) : undefined
          const slot = acc ? `${raw}#${acc}` : raw
          const prev = slots.get(slot)
          if (prev) {
            // Later same-slot declaration wins; earlier one dies.
            dead.push({
              name: prev.name,
              startRow: prev.node.startPosition.row,
              endRow: prev.node.endPosition.row,
              startCol: prev.node.startPosition.column,
              endCol: prev.node.endPosition.column,
            })
          }
          slots.set(slot, { node: m, plain: !acc, name: raw })
          // A plain member replaces the whole descriptor: kill accessor
          // halves of the same name regardless of position order.
          if (!acc) {
            for (const kind of ["get", "set"] as const) {
              const half = slots.get(`${raw}#${kind}`)
              if (half) {
                dead.push({
                  name: half.name,
                  startRow: half.node.startPosition.row,
                  endRow: half.node.endPosition.row,
                  startCol: half.node.startPosition.column,
                  endCol: half.node.endPosition.column,
                })
                slots.delete(`${raw}#${kind}`)
              }
            }
          }
        }
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) visit(c)
      }
    }
    visit(rootNode)
    if (dead.length === 0) return []

    // Splice dead member symbols (positional match on 1-based range).
    for (let i = symbols.length - 1; i >= 0; i--) {
      const s = symbols[i]
      if (!s.range) continue
      const dl = dead.find(
        (d) =>
          d.name === s.name &&
          s.range.startLine === d.startRow + 1 &&
          s.range.startColumn === d.startCol + 1,
      )
      if (dl) symbols.splice(i, 1)
    }
    return dead
  }

  /**
   * M49 dup-key ruling (#746) post-walk half: drop phantom edges sourced
   * from a collapsed (dead) object member's body. Calls/uses/references
   * carry metadata.line — the site row, 1-based and equal to the row's own
   * `line_number` since #873 (it used to be a 0-based `startPosition.row`, so
   * the same row carried two bases); an edge whose source is
   * the dead member's name AND whose site lies inside the dead span
   * belonged to the body runtime never executes.
   */
  private filterPhantomDupKeyEdges(
    relationships: ASTEngine.UniversalRelationship[],
    dead: {
      name: string
      startRow: number
      endRow: number
      startCol: number
      endCol: number
    }[],
  ): void {
    if (dead.length === 0) return
    // #873: `dead[*].startRow/endRow` are 0-based rows; `metadata.line` is now
    // 1-based (the same base as `line_number`), so the span comparison moves with
    // it. Comparing a 1-based site against 0-based bounds would silently widen the
    // dead span by a line at each end.
    const inDead = (name: string, line: unknown): boolean => {
      if (typeof line !== "number") return false
      return dead.some(
        (d) =>
          d.name === name && line >= d.startRow + 1 && line <= d.endRow + 1,
      )
    }
    const kept = relationships.filter((r) => {
      const meta = r.metadata as { line?: unknown } | undefined
      if (
        !meta ||
        typeof meta.line !== "number" ||
        typeof r.source !== "string"
      )
        return true
      return !inDead(r.source, meta.line)
    })
    relationships.length = 0
    relationships.push(...kept)
  }

  private extractImportRelationships(
    node: Node,
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
  ): void {
    if (node.type === "import_statement") {
      const sourceNode = importStatementSource(node)
      if (!sourceNode) return

      const modulePath = stringContent(sourceNode)
      // `import type { T } from "m"` names a dependency the COMPILER erases.
      // The edge was already emitted (the specifiers are read either way), so
      // this adds no edge and removes none; it records which of the two kinds
      // this is, so a consumer reading the graph can tell a type dependency from
      // a runtime one instead of inferring it. Measured before the change: 271
      // of 271 element-plus files with a type-only import emitted an edge and 0
      // of those edges carried any type-only marker.
      const typeOnly = isTypeOnlyImport(node)
      if (isImportRequireClause(node)) {
        const clauseNode = node.namedChildren.find(
          (c: any) => c && c.type === "import_require_clause",
        )
        const bindNode = clauseNode?.namedChildren?.find(
          (c: any) => c && c.type === "identifier",
        )
        // ── THE MODULE-DEPENDENCY CLASS (`*`: require clause, side-effect, namespace, dynamic) ──
        // These edges name a MODULE, not a symbol, and the old spelling `${modulePath}:*` used a
        // COLON: the resolver's key space is `name + qualifiedName`, so a target carrying `:` could
        // never match, and it is not the family's binding spelling either. Measured on the cap-50
        // stride: imports 669 edges / 0 resolved / 0 bindOK (369 of the 669 were this class).
        // The family mechanism for "this edge names a local binding, not a declaration" is
        // `<scope>\u0000<binding>` (BINDING_SEP, src/ast/types.ts) and the gate has the bucket
        // (`bindOK`, verified by incoming-rule.verifyBindingClaim: a non-empty part after the
        // separator verifies). The binding part here is `*` — the whole-module binding — which can
        // never name a declaration, so the claim is unrefutable BY CONSTRUCTION.
        //
        // WHAT THIS DOES NOT DO: package imports (`vue:cloneVNode`, `@scope/pkg:Name`) stay
        // unresolved. Their correct fix is `AnalyzeContext.projectIndex` (resolve the specifier to
        // its project file, then the name to that file's declaration); a bare-name spelling was
        // measured to bind to a project-local symbol that merely SHARES THE NAME (432 ts + 276 js
        // + 5 py external items, recorded at the `bareLocalItem` comment below) — a false binding
        // is worse than an unresolved edge. projectIndex is LEAD-SCOPED separately.
        relationships.push({
          source: FILE_LEVEL_SOURCE,
          target: `${this.moduleLeafName()}${BINDING_SEP}${modulePath}:*`,
          type: ASTEngine.RelationshipType.Imports,
          confidence: 1.0,
          ...this.lineField(bindNode ?? sourceNode),
          metadata: {
            module: modulePath,
            isRequire: true,
            isDefault: !!bindNode,
            isTypeOnly: typeOnly,
            localBinding: true,
            ...(bindNode ? { alias: bindNode.text } : {}),
          },
        })
        return
      }
      const items = extractImportItemsWithNodes(node)

      // A SIDE-EFFECT-ONLY import — `import './style.css'` — has no clause and so
      // contributes no items, and the loop below emitted nothing for it. That is a
      // dependency the file plainly has: element-plus's every component does
      // `import '@element-plus/theme-chalk/src/<name>.scss'` and
      // `import '@element-plus/components/<name>/style'`, and none of them were in
      // the graph, so the style half of every component was invisible. Found by
      // the lane's new `imports` oracle, which derived 12 such rows against an
      // analyzer that published none on a 152-file draw while agreeing on 1,201 of
      // 1,201 named rows.
      //
      // The distinction is `import_clause` ABSENT, not "no items": `import {} from
      // "m"` names a module too, but it is an empty binding list rather than a
      // dependency on the module for its side effects, and only the absent clause
      // says the latter. The target is `*`, the same whole-module shape a namespace
      // import and a `require` publish, because nothing was asked for by name.
      const hasClause = node.namedChildren.some(
        (c: any) => c && c.type === "import_clause",
      )
      if (!hasClause) {
        relationships.push({
          source: FILE_LEVEL_SOURCE,
          // the module-dependency class — binding spelling, reason at the require-clause site above
          target: `${this.moduleLeafName()}${BINDING_SEP}${modulePath}:*`,
          type: ASTEngine.RelationshipType.Imports,
          confidence: 1.0,
          ...this.lineField(sourceNode),
          metadata: {
            module: modulePath,
            isSideEffectImport: true,
            isTypeOnly: typeOnly,
            localBinding: true,
          },
        })
        return
      }

      // Create import relationships (leaf identity: source is the module leaf)
      // THE BINDING KIND RIDES EACH ITEM, because the store's binding index cannot tell a
      // namespace import from a named one without it: `import * as ns` is a whole-module
      // binding whose receiver `ns` members resolve against the module's exports, while a
      // named item binds one exported name. The item text distinguishes `* as ns`; the
      // DEFAULT form (`import utils from './utils'`) is the bare identifier clause member.
      const __clause = extractImportClause(node)
      for (const {
        item,
        node: itemNode,
        typeOnly: itemTypeOnlyFlag,
      } of items) {
        const itemName = item.split(" as ")[0].replace("* as ", "")
        const __isNsItem = item.startsWith("* as ") || item === "*"
        const __isDefaultItem =
          !__isNsItem &&
          item.includes(" as ") === false &&
          __clause.defaultImport === item
        const __itemKind = __isNsItem ? "namespace" : __isDefaultItem ? "default" : "named"
        // Statement-level `import type` erases everything it names, so it wins;
        // otherwise the INLINE `type` modifier on this specifier decides, and a
        // specifier with neither is a runtime dependency.
        const itemTypeOnly = typeOnly || itemTypeOnlyFlag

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
        const bareLocalItem =
          (modulePath.startsWith(".") || modulePath.startsWith("/")) &&
          itemName !== "" &&
          itemName !== "*"
        // A NAMESPACE import (`import * as ns from "m"`) is the module-dependency class: the written
        // binding is the whole module, so it takes the binding spelling, not `${modulePath}:*`.
        const wholeModuleBinding = itemName === "*"
        // AN EXTERNAL ITEM MUST CARRY ITS OWN EXTERNAL CLAIM (ledger R3).
        //
        // This site emits `<module>:<item>` for every NON-LOCAL specifier, and it used to
        // publish no external marker at all — only `module`, `alias`, `isTypeOnly`. The
        // P0-2 gates at the end of resolution are metadata-driven (they read
        // `$.isStdlib` / `$.isExternalTarget` / `$.isPackageQualified`), so with no marker
        // there was nothing for them to fire on: measured on this repository's own index,
        // 12,556 of these rows are BOUND to project-local symbols that merely share the
        // leaf name — `fs:readFileSync` -> a local `readFileSync` in an unrelated script,
        // `node:child_process:execFileSync` -> the same shape. That is the L-1 defect class
        // (errors.New -> session.New) surviving in the one lane whose rows carry no claim.
        //
        // The claim is derivable at emission time without guessing, which is why it belongs
        // here rather than in a post-pass: a specifier is EXTERNAL exactly when it is not
        // relative and not absolute (the same predicate that already gates `bareLocalItem`
        // above), and it is STDLIB when `isBuiltinModule` says so — the pinned Node >= 22
        // table, not the runtime's own list, so classification cannot vary by Node version.
        // Only a bound row needs the marker to be refusable; leaving it off the local half
        // keeps `metadata` unchanged for every specifier whose binding is legitimate.
        // A WORKSPACE-MEMBER IMPORT IS NOT EXTERNAL (TS-A5-003, round 5): the emission-time rule
        // used to mark EVERY bare specifier external, so an import of the project's OWN workspace
        // package (`@element-plus/utils` inside the element-plus monorepo) was claimed external
        // even when `projectPackageNames` could see the workspace member — and in a monorepo it
        // could not, because `findProjectRoot` stops at the member package dir. `_projectPackages`
        // now carries the workspace members (climbed to the root that declares them), so the
        // project's own package names are excluded here as well as in `applyProjectIndexClaims`.
        const isExternalItem =
          !modulePath.startsWith(".") &&
          !modulePath.startsWith("/") &&
          !this.isProjectLocalSpecifier(modulePath, this._projectPackages)
        const externalClaim = isExternalItem
          ? isBuiltinModule(modulePath)
            ? { isStdlib: true, isExternalTarget: true }
            : { isExternalTarget: true }
          : {}
        relationships.push({
          source: FILE_LEVEL_SOURCE,
          target: wholeModuleBinding
            ? `${this.moduleLeafName()}${BINDING_SEP}${modulePath}:*`
            : bareLocalItem
              ? itemName
              : `${modulePath}:${itemName}`,
          type: ASTEngine.RelationshipType.Imports,
          confidence: 1.0,
          // M59 (#825): the imported NAME's own line, not the `import` line.
          ...this.lineField(itemNode),
          metadata: {
            module: modulePath,
            ...(wholeModuleBinding ? { localBinding: true } : {}),
            ...externalClaim,
            declaredKind: __itemKind,
            declaredName: __isNsItem ? "*" : itemName,
            ...(item.indexOf(" as ") !== -1 ? { alias: item.split(" as ")[1] } : {}),
            ...(__isNsItem ? { unresolved: true } : {}),
            isTypeOnly: itemTypeOnly,
          },
        })
      }
      return
    }

    // ── RE-EXPORTS ARE MODULE DEPENDENCIES ──────────────────────────────────────────────────────
    // `export { a } from "./m"`, `export * from "./m"` and `export * as ns from "./m"` cannot be
    // evaluated without `./m`: a barrel file re-exporting forty modules depends on forty. The
    // dependency was recorded only in ParseResult.imports (the brain_import table) and NEVER as a
    // relationship (the graph bb_graph/bb_impact/bb_migrate read), so a barrel appeared to depend
    // on nothing. Fixture `re-export-module-dependency` (authored before this emission) pins the
    // exact contract, including three refusals that are decisions rather than omissions:
    //   * `export * from` publishes the DEPENDENCY (whole-module binding spelling) but NO exports
    //     edge: `*` names no symbol, the X8/R7 unresolvable-endpoint class.
    //   * `export {} from` publishes NOTHING — an empty binding list asserts nothing about the
    //     module's evaluation, unlike a bare `import "./x"` (side effects ARE asserted there).
    //   * the dependency item is the name ASKED FOR (`beta`), never the published alias
    //     (`renamedBeta`): an alias is what THIS file calls it; asking another module for its own
    //     alias asks it for a name it does not export.
    if (node.type === "export_statement") {
      let sourceNode: Node | null = null
      for (let i = 0; i < node.namedChildCount; i++) {
        const c = node.namedChild(i)
        if (c && c.type === "string") {
          sourceNode = c
          break
        }
      }
      // NOT A RE-EXPORT (e.g. `export function f() {...}`) FALLS THROUGH: the subtree can carry
      // dynamic `import(...)` calls, which the dynamic-import branch below must still see. An
      // early return here silently deleted those edges — caught by the lane's own
      // `imports-computed-specifier` fixture, whose literal-template rows vanished while every
      // other row in the file stayed green.
      if (sourceNode) {
        const modulePath = stringContent(sourceNode)
        if (modulePath.length === 0) return
        const typeOnlyReExport = isTypeOnlyExport(node)
        const localModule =
          modulePath.startsWith(".") || modulePath.startsWith("/")
        const exportClause = node.namedChildren.find(
          (c: any) => c && c.type === "export_clause",
        )
        if (exportClause) {
          // An EMPTY clause is a refusal, not an omission — see the fixture's forbid row.
          const specifiers = (exportClause.namedChildren ?? []).filter(
            (c: any) => c && c.type === "export_specifier",
          )
          if (specifiers.length === 0) return
          for (const spec of specifiers) {
            // NARROW THE NULLABLE ELEMENT. `namedChildren` is `(Node | null)[]`, and the filter that
            // builds `specifiers` narrows only inside its predicate — so every dereference here was a
            // TS18047 under the project's strict null checks (measured: 6 errors, whole-project tsc).
            if (!spec) continue
            const nameNode =
              spec.childForFieldName("name") ?? spec.namedChild(0)
            const aliasNode =
              spec.childForFieldName("alias") ??
              (spec.namedChildCount > 1
                ? spec.namedChild(spec.namedChildCount - 1)
                : null)
            const itemName = nameNode ? nameNode.text : ""
            if (itemName.length === 0) continue
            relationships.push({
              source: FILE_LEVEL_SOURCE,
              target: localModule ? itemName : `${modulePath}:${itemName}`,
              type: ASTEngine.RelationshipType.Imports,
              confidence: 1.0,
              // The ITEM's own line — the specifier, exactly where the name is written.
              ...this.lineField(nameNode),
              metadata: {
                module: modulePath,
                isReExport: true,
                // THE CLAUSE'S BOTH NAMES, the fields the barrel resolution reads
                // (`buildBindingIndex` files reexportsByFile from `exportedAs`/`declaredName`).
                // The JavaScript twin emits them; TypeScript did not, so a TS barrel's
                // `export { x } from './m'` was unfiled and `import * as ns` through the barrel
                // could not be resolved. `declaredName` is what the next module declares,
                // `exportedAs` what this file publishes.
                declaredName: itemName,
                exportedAs: aliasNode ? aliasNode.text : itemName,
                alias: aliasNode ? aliasNode.text : undefined,
                ...(typeOnlyReExport ? { isTypeOnly: true } : {}),
              },
            })
          }
          return
        }
        // Star / namespace forms: the module itself is the dependency, so it takes the family's
        // whole-module BINDING spelling (same shape a namespace or side-effect import publishes).
        const namespaceExport = node.namedChildren.find(
          (c: any) => c && c.type === "namespace_export",
        )
        const aliasNode = namespaceExport
          ? namespaceExport.namedChild(namespaceExport.namedChildCount - 1)
          : null
        relationships.push({
          source: FILE_LEVEL_SOURCE,
          target: `${this.moduleLeafName()}${BINDING_SEP}${modulePath}:*`,
          type: ASTEngine.RelationshipType.Imports,
          confidence: 1.0,
          ...this.lineField(sourceNode),
          metadata: {
            module: modulePath,
            isReExport: true,
            localBinding: true,
            // `starForm` IS THE DISCRIMINATOR between a bare `export * from` redistribution
            // (which may be followed for a name this file does not publish) and an
            // `export * as ns from` namespace binding (which may not). The JavaScript twin
            // emits it; TypeScript did not, so `buildBindingIndex` filed no starsByFile entry
            // for a TS barrel and `import * as ns` through it could not be resolved.
            starForm: namespaceExport ? "namespace" : "all",
            ...(aliasNode && aliasNode.type === "identifier"
              ? { alias: aliasNode.text }
              : {}),
            ...(typeOnlyReExport ? { isTypeOnly: true } : {}),
          },
        })
        return
      }
    }

    // M14 #419 T7: dynamic import('./lazy') is a module dependency identical
    // in kind to a static import. Pre-fix the module landed in the imports
    // array but no imports relationship was emitted — and the call walk
    // produced a spurious calls edge to the `import` keyword.
    if (node.type === "call_expression") {
      const callee = node.childForFieldName("function")
      // `require("m")` is a module dependency in the same sense as
      // `import("m")`, and the twin emits it. Pre-fix typescript emitted a
      // `calls → require` edge instead: the dependency was missing AND the
      // module loader was published as if the file called a function named
      // `require` — two wrong edges from one construct.
      const isDynamicImport =
        !!callee && (callee.text === "import" || callee.type === "import")
      const isRequireCall =
        !!callee && callee.type === "identifier" && callee.text === "require"
      if (isDynamicImport || isRequireCall) {
        const args = node.childForFieldName("arguments")
        const pathArg =
          args && args.namedChildCount > 0 ? args.namedChild(0) : null
        // `literalModulePath`, not `stringContent`: a template argument with a
        // substitution is a COMPUTED specifier and its literal prefix is not a
        // module. See the helper for the measured row this replaces.
        const modulePath = pathArg ? literalModulePath(pathArg) : undefined
        if (modulePath) {
          relationships.push({
            source: FILE_LEVEL_SOURCE,
            // the module-dependency class — binding spelling, reason at the require-clause site above
            target: `${this.moduleLeafName()}${BINDING_SEP}${modulePath}:*`,
            type: ASTEngine.RelationshipType.Imports,
            confidence: 1.0,
            // M59 (#825): a dynamic import's target is named by its path argument.
            ...this.lineField(pathArg),
            metadata: {
              module: modulePath,
              // A `require` is a STATIC CommonJS dependency, not a dynamic import.
              // Labelling it `isDynamic` was wrong in the first cut of the require
              // port, which reused the dynamic branch wholesale — the edge was
              // right and its metadata claimed the module was loaded lazily.
              localBinding: true,
              ...(isDynamicImport
                ? { isDynamic: true }
                : { isRequire: true, isDefault: requireBindsDefault(node) }),
              // TS-B2-007: a destructured require (`const { helper: h } = require("m")`) names the
              // module's members; the whole-module edge spelling otherwise hides them and the
              // publisher has no item list to read, so `importedBindings` came out `[]`.
              ...(isRequireCall
                ? (() => {
                    const destructured = requireDestructuredBindings(node)
                    return destructured.length > 0 ? { destructured } : {}
                  })()
                : {}),
            },
          })
        }
      }
    }

    // Recurse
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child) {
        this.extractImportRelationships(child, relationships, symbols)
      }
    }
  }

  private extractExportRelationships(
    exports: ASTEngine.ExportInfo[],
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[],
  ): void {
    for (const item of exports) {
      // M4: an ANONYMOUS default export (`export default function(){}`,
      // `export default 42`) has no binding name, so `default` names no symbol
      // in this or any other file. The ExportInfo row stays — "this module has
      // a default export" is true and worth storing — but the graph edge did
      // not: every `module -> default` edge was a target no index could join,
      // one per statement in a file that default-exports twice.
      if (item.name === "default" && item.type === "default_export_expression")
        continue
      relationships.push({
        source: FILE_LEVEL_SOURCE,
        target: item.name,
        type: ASTEngine.RelationshipType.Exports,
        confidence: 1.0,
        // M59 (#825): the exported NAME's line, from the export's own range when
        // the collector recorded one. Absent rather than invented when it did not
        // — an absent line reads as "unknown" and a guessed one reads as true.
        ...(item.range?.startLine ? { line_number: item.range.startLine } : {}),
        metadata: {
          isDefault: item.isDefault,
          kind: item.type,
        },
      })
    }
  }

  /**
   * The MODULE an `imports` / `exports` edge is sourced from.
   *
   * Leaf identity is the family contract (see the comment block above
   * `hasToken`): sources and targets are leaf names, never file-qualified ids.
   * The leaf is the basename minus its last extension.
   *
   * A DECLARATION file is the one place where that rule names a module nobody
   * else spells. `path.extname("env.d.ts")` is `.ts`, so the leaf came out
   * `env.d` — while TypeScript, and every consumer that joins these edges, calls
   * that module `env`. Measured by script/m14/ts-production-drop.mjs on
   * element-plus: 368 `imports` + `exports` edges across 3 `.d.ts` files were
   * sourced from `env.d` / `components.d` / `index.d`, and a lane oracle run
   * against the same corpus disagreed with the analyzer on 365 of them for that
   * reason alone before the comparison was moved onto the target half.
   *
   * So the `.d` goes too. It is a spelling fix, not a new rule: the module of
   * `foo.d.ts` is `foo`, exactly as the module of `foo.ts` is `foo`.
   *
   * Deliberately NOT fixed here, because it is a family convention rather than a
   * bug and changing it would be a cross-lane decision: leaf identity is
   * ambiguous by construction. Measured on the same run, 10 module leaves are
   * shared by more than one file — `index` by 43 files, `css` by 21, `instance`
   * by 9, `types` by 3, `constants` by 5. Reported, not changed.
   */
  private moduleLeafName(): string {
    const base = path.basename(this.currentFile)
    const ext = path.extname(base)
    let leaf = ext.length > 0 ? base.slice(0, base.length - ext.length) : base
    // `env.d.ts`, `env.d.mts`, `env.d.cts` all declare module `env`. A file
    // literally named `.d.ts` keeps its name: the guard is on the stem being
    // longer than the suffix, not on the pattern.
    if (leaf.length > 2 && leaf.endsWith(".d"))
      leaf = leaf.slice(0, leaf.length - 2)
    return leaf
  }

  // ========================================================================
  // RELATIONSHIP HELPERS (regex-free)
  // ========================================================================

  private addContainmentRelationships(
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
  ): void {
    // R2a: one name -> FIRST-declared CONTAINER index, built in a single pass.
    // This loop was O(n^2): a linear `findItem` per member that has an owner,
    // which is the one surviving half of the "no O(n^2] scans" claim the
    // analyzer doc used to make. `findItem` returned the FIRST name match, so
    // the index keeps the first occurrence per name and the resolution is
    // behaviour-identical — including for the repeated-name case (two classes
    // each with a `save()`), where first-wins is the contract, not an accident.
    //
    // FIRST-WINS IS PER NAME *AND KIND-CLASS* (2026-12-30). The index was keyed on
    // the bare name, so a member of `class Foo` whose `ownerName` is `Foo` attached to
    // whichever declaration of `Foo` came FIRST in the file — including a `const Foo`
    // or a `function Foo` that cannot own members at all. The documented rule
    // ("two classes each with a `save()`") is about REPEATED CONTAINERS and is
    // unchanged; a same-named value declaration stealing a class's members was never
    // that rule. A container kind still wins by first-declaration order among
    // containers, and a non-container is used only when no container names it.
    const CAN_OWN_MEMBERS = new Set<ASTEngine.SymbolKind>([
      ASTEngine.SymbolKind.Class,
      ASTEngine.SymbolKind.Interface,
      ASTEngine.SymbolKind.Enum,
      ASTEngine.SymbolKind.Namespace,
      ASTEngine.SymbolKind.Module,
      ASTEngine.SymbolKind.Type,
    ])
    const firstByName = new Map<string, ASTEngine.UniversalSymbol>()
    for (const s of symbols) {
      const held = firstByName.get(s.name)
      if (!held) {
        firstByName.set(s.name, s)
        continue
      }
      if (!CAN_OWN_MEMBERS.has(held.kind) && CAN_OWN_MEMBERS.has(s.kind))
        firstByName.set(s.name, s)
    }
    for (const symbol of symbols) {
      if (symbol.ownerName) {
        const owner = firstByName.get(symbol.ownerName)
        // TS-R-050: a callback-bound object literal's binding is not a published symbol, so the
        // owner-symbol lookup misses it; the recorded name still containers its member rows.
        if (!owner && this._callbackBoundObjectOwners.has(symbol.ownerName)) {
          relationships.push({
            source: symbol.ownerName,
            target: symbol.name,
            type: ASTEngine.RelationshipType.Contains,
            confidence: 1.0,
            ...(symbol.range?.startLine
              ? { line_number: symbol.range.startLine }
              : {}),
            metadata: { callbackBoundLiteral: true },
          })
          continue
        }
        if (owner) {
          // Leaf identity: container is the namespace full name (Example.Domain)
          // or class/interface/enum leaf (UserService); member is the leaf name.
          relationships.push({
            source: owner.name,
            target: symbol.name,
            type: ASTEngine.RelationshipType.Contains,
            confidence: 1.0,
            // M59 (#825): the MEMBER's declaration line — the edge names the
            // member, so it takes the member's range, not the container's.
            ...(symbol.range?.startLine
              ? { line_number: symbol.range.startLine }
              : {}),
            metadata: {},
          })
        }
      }
    }
  }

  private resolveRelationshipSymbol(
    node: Node,
    symbols: ASTEngine.UniversalSymbol[],
    current: ASTEngine.UniversalSymbol | null,
  ): ASTEngine.UniversalSymbol | null {
    // T6 (review wave): symbol ranges are 1-based (nodeRange +1) but the
    // lookup passed raw 0-based rows/columns, so positional resolution never
    // matched and everything fell back to first-name-match. Overloads and
    // same-named nested/top-level functions resolved positionally blind.
    // R2b: the shared indexed lookup (see firstSymbolNamed) — the scan is
    // shorter, the answer is identical.
    const firstMatchIn = (
      name: string,
      pred: (s: ASTEngine.UniversalSymbol) => boolean,
    ) => this.firstSymbolNamed(name, pred, symbols)
    const byPos = (
      name: string,
      kind: ASTEngine.SymbolKind,
      line: number,
      col: number,
      owner?: string,
    ) =>
      firstMatchIn(
        name,
        (s) =>
          s.kind === kind &&
          s.range.startLine === line + 1 &&
          s.range.startColumn === col + 1 &&
          (!owner || s.ownerName === owner),
      )

    if (
      node.type === "function_declaration" ||
      node.type === "generator_function_declaration"
    ) {
      const name = node.childForFieldName("name")?.text
      if (!name) return current
      return (
        byPos(
          name,
          ASTEngine.SymbolKind.Function,
          node.startPosition.row,
          node.startPosition.column,
        ) ||
        firstMatchIn(name, (s) => s.kind === ASTEngine.SymbolKind.Function) ||
        current
      )
    }

    if (
      node.type === "class_declaration" ||
      node.type === "abstract_class_declaration"
    ) {
      // W3 (web-family contract, JS J5 precedent): static blocks and
      // property initializers have no enclosing function — their calls
      // belong to the CLASS. Pre-fix they fell through to the module leaf
      // ("si -> init" instead of "Service -> init" on the probed shape).
      // Instance method bodies resolve to the method first (this node is
      // only reached when no closer function exists), so this never
      // misattributes method calls (same reasoning as the JS analyzer).
      const nm = node.childForFieldName("name")?.text
      if (nm) {
        const ownerSym = firstMatchIn(
          nm,
          (s) => s.kind === ASTEngine.SymbolKind.Class,
        )
        if (ownerSym) return ownerSym
      }
      return current
    }

    // A CONSTRUCTOR IS ITS OWN ACTOR (TS-A3-011, round 3). `extractConstructor` publishes a
    // `constructor` symbol (kind Constructor, owner the class), and the JavaScript twin attributes
    // a constructor body's calls to `constructor` (`calls:constructor->init`). This resolver had
    // no arm for it: the method branch read the name `constructor`, found no METHOD symbol of that
    // name, and fell back to the enclosing CLASS — so every call/reference in a constructor body
    // was charged to the class (`calls A->init` where the JS twin gives `calls constructor->init`).
    if (node.type === "method_definition" && node.childForFieldName("name")?.text === "constructor") {
      const owner = containerOwnerName(node)
      const ctorSym = firstMatchIn(
        "constructor",
        (s) =>
          s.kind === ASTEngine.SymbolKind.Constructor &&
          (!owner || s.ownerName === owner),
      )
      return ctorSym ?? current
    }
    if (node.type === "method_definition") {
      const raw = node.childForFieldName("name")?.text
      if (!raw) return current
      // A PRIVATE METHOD KEEPS ITS DECLARED `#` SPELLING (TS-A2-001, round 2). The body of
      // `class A { #step() { target() } }` was attributed to `A` because this reader stripped
      // the `#` to look for a public method named `step`, matched nothing, and fell back to the
      // enclosing class — while the SYMBOL is stored as `#step` (M49 W15 #813). A private
      // method's body is that method's, exactly as the JavaScript twin already attributes
      // `calls:#step->target` (probe r2-js-private.ts). The stripped spelling is kept as a
      // second candidate because older stores spelled private members without `#`; only when
      // neither matches does the enclosing scope win.
      const name = raw
      const strippedName = stripPrivatePrefix(raw)
      // R1: ONE owner rule for every member kind, the twin's
      // `containerOwnerName` — the same helper that named the SYMBOL now names
      // the EDGE's source, so the two can never disagree. That disagreement was
      // live and cost a whole class of edges: the old walk only recognised
      // `class_declaration`, so for `const A = class Inner { m() { helper() } }`
      // it fell through to the nearest `variable_declarator` and computed owner
      // `A` while the symbol's ownerName was `Inner`; the owner-scoped lookup
      // then matched nothing and every call inside `m` was emitted against the
      // MODULE leaf (`x -> helper`). The hand-rolled walk also had to
      // re-implement the function-boundary rule that W1 needed, in two places.
      const owner = containerOwnerName(node)
      const row = node.startPosition.row
      const col = node.startPosition.column
      for (const candidate of strippedName === name ? [name] : [name, strippedName]) {
        const found =
          byPos(candidate, ASTEngine.SymbolKind.Method, row, col, owner) ||
          firstMatchIn(
            candidate,
            (s) =>
              s.kind === ASTEngine.SymbolKind.Method &&
              (!owner || s.ownerName === owner),
          )
        if (found) return found
      }
      // A GET/SET ACCESSOR IS A PROPERTY SYMBOL (family contract: `extractMethod` classifies a
      // `get x`/`set x` method_definition as Property, isAccessor). Looking only for Method kind
      // made the accessor body's calls fall through to the enclosing class (or to `(file)` for an
      // object literal) — probe r2-accessor-actor.ts: `class A { get size(){ return this.compute() } }`
      // published `calls A->compute` where the accessor symbol `size` exists at the getter's own
      // position. Positional only: a plain name fallback would credit the getter's body to a
      // SIBLING accessor's symbol (get/set pair, last-wins) that is not the body's declaration.
      let isAccessor = false
      for (let i = 0; i < node.childCount; i++) {
        const c = node.child(i)
        if (c && (c.text === "get" || c.text === "set")) {
          isAccessor = true
          break
        }
      }
      if (isAccessor && owner) {
        // CLASS AND OBJECT-LITERAL ACCESSORS (TS-R-045). The TS differential oracle derives
        // `references size -> compute` for `const o = { get size() { return compute() } }` and the
        // JS twin attributes the same body to the accessor symbol; the pre-existing
        // `object-literal-accessor-pair` fixture pinned `(file)` only as the observed PRE-FIX
        // behaviour (its rationale: "pre-fix that call is attributed to the owner `o` ... verified
        // both ways"), not as a contract to keep. The actor is the accessor Property symbol.
        //
        // The get/set pair collapses to ONE Property symbol at the LAST declaration's position,
        // so the GETTER's position does not match the stored symbol when a setter follows it.
        // Match on the accessor's name+owner instead: there is at most one accessor symbol per
        // name under one owner, and the owner filter keeps a same-named accessor under another
        // owner out.
        const accessorSymbol =
          byPos(name, ASTEngine.SymbolKind.Property, row, col, owner) ||
          firstMatchIn(
            name,
            (s) =>
              s.kind === ASTEngine.SymbolKind.Property &&
              s.metadata?.isAccessor === true &&
              s.ownerName === owner,
          )
        if (accessorSymbol) return accessorSymbol
      }
      return current
    }

    // JS-TWIN PARITY (2026-11-17): a NAMED function expression is its own actor.
    //
    // The javascript walk has rebound reads inside `function handler(){}` to `handler` since its
    // calls walk was written, and its uses walk was measured 53 + 77 rows wrong (bootstrap's
    // bundle, lodash's UMD wrapper) before it caught up. This twin listed `function_expression` in
    // the branch below but only ever consulted a `variable_declarator` parent, so
    // `const inner = function handler() { outerRead(x); x + offset }` charged BOTH reads to
    // whatever enclosed the expression (`outer`) — a name that does not contain the read.
    //
    // A named function expression is a real runtime function and its own name is the closest
    // actor. When that name has no published symbol — the common case, because a function-scope
    // binding is not a symbol in this lane — a synthetic actor is returned: the same mechanism the
    // calls pass's module-leaf fallback already uses, and it keeps the row's source as the name
    // the source wrote instead of a symbol that does not contain the read. An ANONYMOUS function
    // expression keeps the enclosing actor, exactly as the twin does.
    if (node.type === "function_expression") {
      const named = node.childForFieldName("name")?.text
      if (named) {
        const published =
          byPos(
            named,
            ASTEngine.SymbolKind.Function,
            node.startPosition.row,
            node.startPosition.column,
          ) ||
          firstMatchIn(named, (s) => s.kind === ASTEngine.SymbolKind.Function)
        if (published) return published
        const synthetic: ASTEngine.UniversalSymbol = {
          name: named,
          kind: ASTEngine.SymbolKind.Function,
          range: this.nodeRange(node),
          metadata: {},
        } as ASTEngine.UniversalSymbol
        return synthetic
      }
    }

    if (
      node.type === "arrow_function" ||
      node.type === "function_expression" ||
      node.type === "function"
    ) {
      const parent = node.parent
      if (parent?.type === "variable_declarator") {
        const name = parent.childForFieldName("name")?.text
        if (!name) return current
        return (
          byPos(
            name,
            ASTEngine.SymbolKind.Function,
            parent.startPosition.row,
            parent.startPosition.column,
          ) ||
          firstMatchIn(name, (s) => s.kind === ASTEngine.SymbolKind.Function) ||
          current
        )
      }
    }

    return current
  }

  // ========================================================================
  // HELPER METHODS
  // ========================================================================

  private extractParameters(node: Node): ASTEngine.Parameter[] {
    const params: ASTEngine.Parameter[] = []

    // Same correction as findParameterType: `formal_parameters` is a node type,
    // not a field name in the pinned grammar — positional fallback instead.
    const paramsNode =
      node.childForFieldName("parameters") ||
      node.namedChildren.find(
        (c: Node | null) => c?.type === "formal_parameters",
      )
    if (!paramsNode) return params

    for (let i = 0; i < paramsNode.namedChildCount; i++) {
      const paramNode = paramsNode.namedChild(i)
      if (!paramNode) continue

      // Skip decorators
      if (paramNode.type === "decorator") continue

      // Handle rest parameters
      if (paramNode.type === "rest_pattern") {
        const inner = paramNode.namedChild(0)
        if (inner) {
          params.push({
            name: `...${inner.text}`,
            isOptional: false,
          })
        }
        continue
      }

      // Handle required vs optional parameters
      const pattern =
        paramNode.childForFieldName("pattern") ||
        paramNode.childForFieldName("name") ||
        paramNode.namedChild(0)
      if (!pattern) continue

      let name = pattern.text
      let type: string | undefined
      let defaultValue: string | undefined
      let isOptional = false

      // Check for TypeScript parameter properties (public/private/protected/readonly)
      const modifierTexts: string[] = []
      for (let j = 0; j < paramNode.childCount; j++) {
        const child = paramNode.child(j)
        if (child) {
          if (
            ["public", "private", "protected", "readonly"].includes(child.text)
          ) {
            modifierTexts.push(child.text)
          }
        }
      }

      // Extract type annotation
      const typeAnnotation = paramNode.childForFieldName("type")
      if (typeAnnotation) {
        type = stripLeadingColon(typeAnnotation.text)
        // Check for optional type T?
        if (type.endsWith("?")) {
          isOptional = true
          type = type.slice(0, -1)
        }
      }

      // Check for optional marker (?)
      if (this.hasToken(paramNode, "?")) {
        isOptional = true
      }

      // Extract default value. Modifier keywords are carried on
      // param.modifiers — stuffing them into defaultValue made substring
      // checks fabricate parameter properties from string defaults like
      // x: string = "private".
      const valueNode = paramNode.childForFieldName("value")
      if (valueNode) {
        defaultValue = valueNode.text
        isOptional = true // Parameters with defaults are optional
      }

      // Handle assignment pattern (destructuring with defaults)
      if (paramNode.type === "assignment_pattern") {
        const left = paramNode.namedChild(0)
        const right = paramNode.namedChild(1)
        if (left) {
          name = left.text
        }
        if (right) {
          defaultValue = right.text
          isOptional = true
        }
      }

      params.push({
        name,
        type,
        defaultValue,
        isOptional,
        modifiers: modifierTexts.length > 0 ? modifierTexts : undefined,
      } as any)
    }

    return params
  }

  private extractReturnType(node: Node): string {
    const returnType = node.childForFieldName("return_type")
    if (returnType) {
      return stripLeadingColon(returnType.text)
    }

    // Try to find type annotation in the node
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child && child.type === "type_annotation") {
        return stripLeadingColon(child.text)
      }
    }

    // T3 (review wave): absence of an annotation is not evidence of void —
    // infer from return statements (unannotated `() => 42` is number, not
    // void). Bodies without returns still yield "void" from the helper,
    // so the default is unchanged where no information exists.
    return this.typeInference.inferFunctionReturnType(node)
  }

  /**
   * The heritage base NAME for one clause child, with type arguments removed.
   *
   * Applied to CLASS `implements` only, and only after measuring which clause
   * shapes tree-sitter-typescript 0.23.2 actually produces. It produces THREE:
   *
   *   class `extends GenBase<string>`   -> [type_identifier, type_arguments]
   *   class `extends ns.QBase<string>`  -> [member_expression, type_arguments]
   *   class `implements Gen<string>`    -> [generic_type]            <-- ONE node
   *   interface `extends A<string>`     -> [generic_type]            <-- ONE node
   *
   * So a generic heritage entry arrives EITHER as a sibling `type_arguments`
   * node (both class-extends shapes, handled by the existing sibling skip) OR as
   * a single `generic_type` child whose `.text` still carries the arguments
   * (class-implements, and interface-extends, which is why
   * `extractInterfaceExtends` has stripped since M49 #759). The
   * `type_arguments` skip cannot see the second kind, and that is the whole bug.
   *
   * Measured costs when class `implements` kept its arguments:
   *
   *  1. PRODUCTION DELETED THE EDGE. `filterNoiseRelationships`
   *     (src/ast/pool-worker.ts:654) drops any target whose leaf contains `<`
   *     or `>`, so `implements Observer<T>` never reached the index. Measured by
   *     running the analyzer and `parseFile` on the same file and diffing:
   *       rxjs    implements  51 raw ->  43 production,  8 lost (15.69%), 6 files
   *       nest    implements 252 raw -> 213 production, 39 lost (15.48%), 39 files
   *       typeorm implements 158 raw -> 127 production, 31 lost (19.62%), 30 files
   *     78 losses over three corpora, every one of them this shape and nothing
   *     else. After the fix all three read 0 lost.
   *  2. THE ENDPOINT COULD NOT BIND. `Observer<T>` is not a declared name.
   *  3. THE STRUCTURAL OVERRIDE ARM COULD NOT PAIR, because it resolves the base
   *     by name: `ifaceByName.get("Subscribable<T>")` never matches the declared
   *     `Subscribable`, so `ObservableImpl.subscribe -> Subscribable.subscribe`
   *     was missing while both members were in the same file. That one file went
   *     from 1 `overrides` edge to 7.
   *
   * The oracle already does this and has for a long time — differential.ts's
   * heritage `collect` strips at the first `<` for every TYPE node, citing the
   * identical groovy `Cache<T>` case. So this brings the analyzer into lockstep
   * instead of inventing a third spelling.
   *
   * The dotted path was KEPT here for a while (`ns.Base` stayed `ns.Base`), on the argument
   * that the oracle's TYPE branch did the same and the override arms relied on it. That
   * argument is now MEASURABLY WRONG for `implements`: the lane's own fixture
   * `heritage-parameterized-leaves` pins a QUALIFIED parameterised interface
   * (`class Qualified implements Ns.Shape<number>`) to the LEAF `Shape` and FORBIDS
   * `Ns.Shape` — the same TSD4/TSD3 leaf-identity rule `extractInterfaceExtends` has applied
   * since M49 #759. A namespace-imported base's stored `qualified_name` is
   * `<module>.<Type>`, never `<alias>.<Type>`, so the dotted spelling cannot join either;
   * the leaf can (by unique name). The class-EXTENDS arm still publishes its base verbatim
   * and that asymmetry is left alone rather than changed silently — no fixture pins it.
   *
   * No regular expression: `indexOf` + `slice`.
   */
  private static heritageBaseName(text: string): string {
    const lt = text.indexOf("<")
    const head = (lt === -1 ? text : text.slice(0, lt)).trim()
    const dot = head.lastIndexOf(".")
    return dot === -1 ? head : head.slice(dot + 1)
  }

  private extractClassHeritage(node: Node): {
    extends?: string[]
    implements?: string[]
    extendsLines?: number[]
    implementsLines?: number[]
  } {
    const result: {
      extends?: string[]
      implements?: string[]
      extendsLines?: number[]
      implementsLines?: number[]
    } = {}

    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (!child) continue

      if (child.type === "class_heritage") {
        for (let j = 0; j < child.namedChildCount; j++) {
          const heritageClause = child.namedChild(j)
          if (!heritageClause) continue

          if (heritageClause.type === "extends_clause") {
            result.extends = []
            result.extendsLines = []
            for (let k = 0; k < heritageClause.namedChildCount; k++) {
              const type = heritageClause.namedChild(k)
              if (!type) continue
              // Generic heritage `extends Base<string>` parses with the
              // type_arguments as a SEPARATE sibling node — pushing it
              // wholesale fabricated an Extends edge to "<string>". Skip
              // argument nodes; take the base type text only.
              if (!isNameableHeritageNode(type.type)) continue
              // MEASURED, and the reason this call site is NOT stripped even
              // though the implements one below is: every class-extends shape
              // tree-sitter-typescript 0.23.2 produces carries its arguments as a
              // SIBLING `type_arguments` node, so the skip above already removed
              // them. Probed all three shapes:
              //   extends GenBase<string>    -> [type_identifier, type_arguments]
              //   extends ns.QBase<string>   -> [member_expression, type_arguments]
              //   extends ns2.Plain          -> [member_expression]
              // A strip added here was mutant-tested and SURVIVED — no fixture can
              // kill it, because no shape reaches it with arguments still attached.
              // Shipping it would be untestable defensive code, so it is not here.
              // (INTERFACE heritage is the opposite case and does need the strip:
              // `extends A<string>` is a single `generic_type` child, which is why
              // extractInterfaceExtends has carried one since M49 #759.)
              // ⇒⇒⇒ A CALL-SHAPED HERITAGE IS A MIXIN APPLICATION, AND ITS BASE NAME IS THE CALLEE.
              // MEASURED (the fixture `mixin-application` failed on the first run because of this):
              // `class Post extends Tagged(Timestamped)` published an `extends` edge whose target was
              // the WHOLE CALL TEXT, `Tagged(Timestamped)` — a target that names NO SYMBOL, which is
              // the exact defect class this fleet keeps finding. The javascript lane, from the same
              // grammar family, publishes the callee: 76 call-shaped heritage clauses give 76
              // `extends` edges and 83 `mixes_in` edges. So the base name is the callee's name here
              // too, and the site carries BOTH labels (the family convention, measured there).
              // The `mixes_in` row itself is published by `extractMixinApplications`, which is the
              // pass that owns the SHAPE test; this line only keeps `extends` from naming a call.
              const callCallee =
                type.type === "call_expression"
                  ? (type.childForFieldName?.("function") ?? null)
                  : null
              if (callCallee && callCallee.text.length > 0) {
                result.extends.push(callCallee.text)
                result.extendsLines.push(callCallee.startPosition.row + 1)
                continue
              }
              result.extends.push(type.text)
              // M59 (#825): the base TYPE NAME's line, kept parallel to the
              // name list. The subclass's own declaration line is NOT it —
              // `class A extends\n  B {}` writes B on the next line.
              result.extendsLines.push(type.startPosition.row + 1)
            }
          } else if (heritageClause.type === "implements_clause") {
            result.implements = []
            result.implementsLines = []
            for (let k = 0; k < heritageClause.namedChildCount; k++) {
              const type = heritageClause.namedChild(k)
              if (!type || !isNameableHeritageNode(type.type)) continue
              // See heritageBaseName: an implements entry written with type
              // arguments arrives as ONE `generic_type` child, so the
              // `type_arguments` skip above cannot see the arguments.
              result.implements.push(
                TypeScriptAnalysisRunner.heritageBaseName(type.text),
              )
              // M59.A7 (corpus sweep after the M49 W22 fix): the M59 round gave
              // `extends` its base-name line but left `implements` unstamped, so
              // every `implements` edge was the ONE relationship kind the web
              // round's "every edge carries its name's line" claim did not cover
              // (measured: 6 in the four TS corpora + 1 delegated from svelte).
              // The 40-file oracle sample happened to draw none of them, which is
              // why the milestone's own instrument read 0 noLine for typescript.
              result.implementsLines.push(type.startPosition.row + 1)
            }
          }
        }
      }
    }

    return result
  }

  private extractInterfaceExtends(
    node: Node,
  ): { names: string[]; lines: number[] } | undefined {
    // Interface heritage parses as extends_type_clause — NOT extends_clause
    // (that is the CLASS heritage node) and interface_declaration has no
    // "extends" FIELD. The old lookup missed both and returned undefined,
    // silently dropping every interface-inheritance edge.
    let clause: Node | null = null
    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (c && c.type === "extends_type_clause") {
        clause = c
        break
      }
    }
    if (!clause) return undefined

    const types: string[] = []
    const lines: number[] = []
    for (let i = 0; i < clause.namedChildCount; i++) {
      const type = clause.namedChild(i)
      if (!type || !isNameableHeritageNode(type.type)) continue
      // M49 #759: `extends Readable<T>` parses with the type_arguments as a
      // SIBLING subtree folded into the text — pushing it raw emitted
      // extends Spring->"Readable<T>" while the oracle (and every consumer)
      // resolves the clean head. Strip args to the type head, then take the
      // leaf segment (TSD3 convention: TS heritage targets are leaves).
      let t = type.text
      const lt = t.indexOf("<")
      if (lt !== -1) t = t.slice(0, lt).trim()
      const dot = t.lastIndexOf(".")
      const name = dot !== -1 ? t.slice(dot + 1) : t
      // ERROR-RECOVERY GUARD: `interface I extends {}` parses with a zero-width MISSING type_identifier
      // whose text is ""; publishing it would emit an extends edge that names nothing (the gate's
      // `noTarget` disclosure). No name, no row — and no parallel line for it either.
      if (name.trim().length === 0) continue
      types.push(name)
      // M59 (#825): parallel line list — the base type node's own line.
      lines.push(type.startPosition.row + 1)
    }

    return types.length > 0 ? { names: types, lines } : undefined
  }

  /**
   * `mixes_in` — THE MIXIN APPLICATION, R3, NO GRAMMAR CHANGE.
   *
   * TypeScript composes a mixin with `class X extends Mixin(Base) {}`. The extends-expression is a
   * `call_expression`, and THAT is the discriminator against `extends`: the heritage clause of a
   * plain subclass names a type (`extends Base`), while a mixin application CALLS a factory.
   * The javascript lane measured the same shape from the same node types, so the two lanes'
   * `mixes_in` counts are comparable — 76 call-shaped heritage clauses there, 0 here, which is a
   * fact about the two corpora and not about the two instruments.
   *
   * WHY THE TARGET IS THE CALLEE AND NOT THE ARGUMENT: the relation is "this class mixes in the
   * thing the factory produces", and the factory is the name a reader follows. The arguments are
   * captured as metadata (`mixinArgCount`, `mixinCalleeShape`) so a reader can tell
   * `Mixin(Base)` from `ns.Mixin(Base)` without a second edge.
   *
   * IT EMITS NOTHING OVER TODAY'S CORPUS, and that is a MEASURED zero, not an unimplemented type:
   * the census found 0 call-shaped heritage clauses in 17,689 files (2,186 class heritage clauses,
   * 1,107 interface-merging clauses, 0 bases named `*mixin*`). The fixture is what proves the edge
   * fires when the shape IS present.
   */
  private extractMixinApplications(
    rootNode: Node,
    relationships: ASTEngine.UniversalRelationship[],
  ): void {
    const emitted = new Set<string>()
    const visit = (node: Node): void => {
      if (node.type === "class_heritage") {
        // The owning class: `class_heritage` sits under the class declaration, and the name is the
        // declaration's `name` field. An ANONYMOUS class expression (`class extends Base {}`) has no
        // name field, so it has no source and no edge — see the census, which counts those 10 sites
        // separately because they extend a TYPE PARAMETER inside a mixin factory's body.
        let owner: Node | null = node.parent
        while (
          owner &&
          owner.type !== "class_declaration" &&
          owner.type !== "abstract_class_declaration"
        ) {
          owner = owner.parent
        }
        const classNode = owner?.childForFieldName?.("name") ?? null
        const source = classNode?.text ?? ""
        if (source.length > 0) {
          for (let i = 0; i < node.namedChildCount; i++) {
            const clause = node.namedChild(i)
            if (!clause || clause.type !== "extends_clause") continue
            for (let j = 0; j < clause.namedChildCount; j++) {
              const expr = clause.namedChild(j)
              // THE SHAPE TEST, and it is the whole discriminator: only a CALL in the heritage
              // position is a mixin application.
              if (!expr || expr.type !== "call_expression") continue
              const callee = expr.childForFieldName?.("function") ?? null
              const target = callee?.text ?? ""
              if (target.length === 0) continue
              const key = `${source}|${target}`
              if (emitted.has(key)) continue
              emitted.add(key)
              const args = expr.childForFieldName?.("arguments") ?? null
              relationships.push({
                source,
                target,
                type: ASTEngine.RelationshipType.MixesIn,
                confidence: 0.9,
                ...this.lineField(expr),
                metadata: {
                  relationshipType: "mixin_application",
                  mixinCalleeShape: callee?.type ?? "unknown",
                  mixinArgCount: args?.namedChildCount ?? 0,
                },
              })
            }
          }
        }
      }
      for (let i = 0; i < node.namedChildCount; i++) {
        const child = node.namedChild(i)
        if (child) visit(child)
      }
    }
    visit(rootNode)
  }

  /**
   * `extends`/`implements` for an ANONYMOUS class EXPRESSION (TS-R-022).
   *
   * `const A = class extends Base {}` and `const A = class implements I {}` carry heritage but no
   * class symbol (the anonymous class has no name of its own; its members are owned by the binding
   * that holds the value). The named class extractor therefore never sees them, so the heritage
   * edge was lost — while the JS twin emits `extends A -> Base` from the binding. The source is the
   * binding name; a class expression with no binding to name (a call argument, a `return`) stays
   * silent, matching the member-ownership rule.
   */
  private extractAnonymousClassExpressionHeritage(
    rootNode: Node,
    relationships: ASTEngine.UniversalRelationship[],
    symbols: ASTEngine.UniversalSymbol[] = [],
  ): void {
    const emitted = new Set<string>()
    const visit = (node: Node): void => {
      if (node.type === "class" && !node.childForFieldName("name")) {
        // A DEFAULT-EXPORTED anonymous class (`export default class extends Base {}`) has no
        // binding name; its exports/contains actor is the file-level sentinel, so the heritage
        // attaches there too (the terminal tag pass adds fileLevel/scopeName to `(file)` rows).
        let source = bindingNameAbove(node)
        const bound = source !== undefined
        if (!bound) {
          for (let a = node.parent; a; a = a.parent) {
            if (a.type === "export_statement") {
              const hasDefault = (() => {
                for (let i = 0; i < a.childCount; i++) {
                  const c = a.child(i)
                  if (c && !c.isNamed && c.text === "default") return true
                }
                return false
              })()
              if (hasDefault) source = FILE_LEVEL_SOURCE
              break
            }
            if (a.type === "statement_block" || a.type === "function_declaration") break
          }
        }
        if (source) {
          const heritage = this.extractClassHeritage(node)
          const cls = source
          if (heritage.extends && heritage.extendsLines) {
            for (let i = 0; i < heritage.extends.length; i++) {
              const base = heritage.extends[i]
              if (!base || base.trim().length === 0) continue
              const key = `extends|${cls}|${base}`
              if (emitted.has(key)) continue
              emitted.add(key)
              relationships.push({
                source: cls,
                target: base,
                type: ASTEngine.RelationshipType.Extends,
                confidence: 1.0,
                ...(heritage.extendsLines[i] ? { line_number: heritage.extendsLines[i] } : {}),
                metadata: { sourceKind: ASTEngine.SymbolKind.Constant },
              })
            }
          }
          if (heritage.implements && heritage.implementsLines) {
            for (let i = 0; i < heritage.implements.length; i++) {
              const iface = heritage.implements[i]
              if (!iface || iface.trim().length === 0) continue
              const key = `implements|${cls}|${iface}`
              if (emitted.has(key)) continue
              emitted.add(key)
              relationships.push({
                source: cls,
                target: iface,
                type: ASTEngine.RelationshipType.Implements,
                confidence: 1.0,
                ...(heritage.implementsLines[i] ? { line_number: heritage.implementsLines[i] } : {}),
                metadata: {},
              })
            }
            // TS-R-030: the anonymous class's members that implement an in-file interface member get
            // an `overrides` row, like the named-expression form. The member set is the anonymous
            // class body's own method names; the base set is the interface's declared methods.
            const body = node.childForFieldName("body")
            const classMethodNames = new Set<string>()
            if (body) {
              for (let k = 0; k < body.namedChildCount; k++) {
                const m = body.namedChild(k)
                if (!m || m.type !== "method_definition") continue
                const nm = m.childForFieldName("name")
                if (nm) classMethodNames.add(nm.text)
              }
            }
            for (const iface of heritage.implements) {
              const ifaceSym = symbols.find(
                (sym) =>
                  sym.kind === ASTEngine.SymbolKind.Interface && sym.name === iface,
              )
              if (!ifaceSym) continue
              const ifaceMethods = new Set<string>()
              for (const sym of symbols) {
                if (
                  sym.ownerName === iface &&
                  (sym.kind === ASTEngine.SymbolKind.Method ||
                    sym.kind === ASTEngine.SymbolKind.Property)
                ) {
                  ifaceMethods.add(sym.name)
                }
              }
              for (const name of classMethodNames) {
                if (!ifaceMethods.has(name)) continue
                const key = `overrides|${cls}|${name}|${iface}`
                if (emitted.has(key)) continue
                emitted.add(key)
                relationships.push({
                  source: `${cls}.${name}`,
                  target: `${iface}.${name}`,
                  type: ASTEngine.RelationshipType.Overrides,
                  confidence: 0.95,
                  metadata: { implementedInterface: iface },
                })
              }
            }
          }
        }
      }
      for (let i = 0; i < node.namedChildCount; i++) {
        const child = node.namedChild(i)
        if (child) visit(child)
      }
    }
    visit(rootNode)
  }

  /**
   * `part_of` — THE TRIPLE-SLASH REFERENCE DIRECTIVE, R2, AND THE GRAMMAR IS PATCHED BY THIS LANE.
   *
   * `/// <reference path="…" />`, `/// <reference types="…" />` and `/// <reference lib="…" />` are
   * lexed as COMMENTS by the served build (8515404d…), so this pass finds nothing there. The lane's
   * patched build (`8586372d…`, one rule and one program in the derived grammar, proven by
   * `script/m14/ts-partof-grammar-proof.ts`) makes each directive a `reference_directive` node that
   * CARRIES ITS ROLE AND TARGET AS FIELDS — so this pass reads STRUCTURE (`childForFieldName`) and
   * never a comment's text. That distinction is the lane's contract: a relation may not be resolved
   * by matching text, and a directive's role is a field, not a pattern.
   *
   * `metadata.partRole` IS MANDATORY ON EVERY ROW (the lane's ruling): a `part_of` edge that does not
   * say WHICH kind of part it is cannot be checked against the directive that produced it.
   */
  private extractReferenceDirectives(
    rootNode: Node,
    relationships: ASTEngine.UniversalRelationship[],
    file: string,
  ): void {
    const emitted = new Set<string>()
    // ⇒⇒⇒ THE SUFFIX STRIP IS A CHARACTER WALK. The relation's source is the file's STEM, and the rule
    // is "cut the last dot and everything after it" — including the dotfile case, where the whole segment
    // is the suffix. A pattern literal for that is a text operation, and this lane's contract forbids
    // them in the analyzer: the reason is not purity, it is that a pattern cannot be audited against a
    // grammar while a walk over the node data can.
    let stem = ""
    {
      let slash = -1
      for (let i = file.length - 1; i >= 0; i--) {
        if (file.charCodeAt(i) === 47) {
          slash = i
          break
        }
      }
      const segment = slash < 0 ? file : file.slice(slash + 1)
      let dot = -1
      for (let i = segment.length - 1; i >= 0; i--) {
        if (segment.charCodeAt(i) === 46) {
          dot = i
          break
        }
      }
      stem = dot < 0 ? segment : segment.slice(0, dot)
    }
    const visit = (node: Node): void => {
      if (node.type === "reference_directive") {
        // TWO SHAPES, ONE RULE. A build that exposes the directive as FIELDS hands them over; a build
        // that exposes it as ONE ATOMIC TOKEN has already decided STRUCTURALLY that this node is a
        // directive (nothing else can match that token), and its `role` and `target` are read out of
        // the node's OWN fixed spelling. That is not a regex over the file: it is the grammar's own
        // guarantee being unwrapped, the same operation as reading an import's string source.
        // The pinned wasm surfaces no `role`/`target` fields on this node (the grammar audit's
        // field enumeration is the oracle), so the old fast path that read them never fired: the
        // directive is unwrapped by the character walk below, which the lane's contract already
        // calls the real reading. Removed rather than kept as a dead branch.
        let role = ""
        let raw = ""
        if (role === "" || raw === "") {
          const text = node.text ?? ""
          // ⇒⇒⇒ THE DIRECTIVE IS UNWRAPPED BY A CHARACTER WALK OVER THE NODE'S OWN FIXED SPELLING, NOT BY
          // MATCHING FILE TEXT. The distinction is the lane's contract and it is not cosmetic: the
          // grammar has already decided STRUCTURALLY that this node is a directive — nothing else can
          // match the token — so reading `<reference role="target"` off it is the same operation as
          // reading an import's string source. A pattern here would be a text resolution, which is the
          // shape the no-regex rule forbids, and this directive's population (50 occurrences in 34
          // files) was counted while every one of them was still an ordinary comment: the count came
          // from the STRUCTURE the patch exposes, and the emission must come from the same place.
          let at = 0
          while (at + 10 <= text.length) {
            if (
              text.charCodeAt(at) === 60 &&
              text.startsWith("<reference", at)
            ) {
              at += 10
              break
            }
            at++
          }
          const skipSpace = (): void => {
            while (
              at < text.length &&
              (text.charCodeAt(at) === 32 || text.charCodeAt(at) === 9)
            )
              at++
          }
          skipSpace()
          let walkedRole = ""
          while (at < text.length) {
            const c = text.charCodeAt(at)
            const isLetter = (c >= 65 && c <= 90) || (c >= 97 && c <= 122)
            if (!isLetter) break
            walkedRole += text[at]
            at++
          }
          skipSpace()
          if (at < text.length && text.charCodeAt(at) === 61) at++
          skipSpace()
          let walkedTarget = ""
          if (at < text.length && text.charCodeAt(at) === 34) {
            const start = at
            at++
            while (at < text.length && text.charCodeAt(at) !== 34) at++
            if (at < text.length) {
              at++
              walkedTarget = text.slice(start, at)
            }
          }
          const isKnownRole =
            walkedRole === "path" ||
            walkedRole === "types" ||
            walkedRole === "lib"
          if (isKnownRole && walkedTarget.length >= 2) {
            if (role === "") role = walkedRole
            if (raw === "") raw = walkedTarget
          }
        }
        // The target field is the QUOTED literal; the relation's target is the path inside it. Two
        // character tests, not a pattern: strip ONE leading quote and ONE trailing quote, which is what
        // the removed global replacement did (and it is why a single `"` yields an empty target rather
        // than a crash).
        let target = raw
        if (target.length > 0 && target.charCodeAt(0) === 34)
          target = target.slice(1)
        if (target.length > 0 && target.charCodeAt(target.length - 1) === 34)
          target = target.slice(0, -1)
        if (role.length > 0 && target.length > 0) {
          const key = `${stem}|${role}|${target}`
          if (!emitted.has(key)) {
            emitted.add(key)
            relationships.push({
              // THE MODULE IS THE ACTOR, so the source is the file-level sentinel (2026-11-17);
              // `stem` stays in the DEDUPE KEY because it identifies the owner file, and the
              // terminal tag pass adds the leaf back as `metadata.scopeName`.
              source: FILE_LEVEL_SOURCE,
              target,
              type: ASTEngine.RelationshipType.PartOf,
              confidence: 0.95,
              ...this.lineField(node),
              metadata: {
                relationshipType: "reference_directive",
                partRole: role,
              },
            })
          }
        }
      }
      for (let i = 0; i < node.namedChildCount; i++) {
        const child = node.namedChild(i)
        if (child) visit(child)
      }
    }
    visit(rootNode)
  }

  private extractComments(node: Node): string[] | undefined {
    const comments: string[] = []

    // Look for leading comments. For exported/declare-wrapped declarations
    // (`export class X`, `export default class X`, `declare class X`), the
    // JSDoc comment precedes the export/declare keyword, not the declaration
    // node itself — so walk up to the wrapper parent first.
    const scanNode: Node =
      node.parent && node.parent.type === "export_statement"
        ? node.parent
        : node

    let prev = scanNode.previousSibling
    // Contiguity boundary: a blank line between the comment and the anchor
    // ends the leading-comment run. Without this, trailing remarks about the
    // PREVIOUS declaration were stolen across the gap.
    let anchorRow = scanNode.startPosition.row
    while (prev && prev.type === "comment") {
      if (prev.endPosition.row + 1 < anchorRow) break
      comments.unshift(stripCommentMarkers(prev.text))
      anchorRow = prev.startPosition.row
      prev = prev.previousSibling
    }

    // Also check named children for JSDoc comments
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child && child.type === "comment") {
        comments.push(child.text)
      }
    }

    return comments.length > 0 ? comments : undefined
  }

  /**
   * Class-level route base (@Controller("users"), @RequestMapping("/api"),
   * @Path/@Route equivalents) for T5 composition. Reads the nearest
   * enclosing class node's decorators; first string/template argument wins.
   */
  private extractControllerBasePath(): string | undefined {
    const classNode = this.scopeManager.findEnclosingClassNode()
    if (!classNode) return undefined
    const decorators = collectDecoratorsForClass(classNode)
    for (const d of decorators) {
      const stack: Node[] = [d]
      while (stack.length > 0) {
        const n = stack.pop()!
        if (n.type === "call_expression") {
          const callee = n.namedChild(0)
          let base = callee
          if (callee && callee.type === "member_expression") {
            base =
              callee.childForFieldName("property") ||
              callee.namedChild(callee.namedChildCount - 1) ||
              callee
          }
          const decName = base?.text || ""
          if (
            decName === "Controller" ||
            decName === "RequestMapping" ||
            decName === "Path" ||
            decName === "Route"
          ) {
            const args = n.childForFieldName("arguments")
            if (args && args.namedChildCount > 0) {
              const firstArg = args.namedChild(0)
              if (
                firstArg &&
                (firstArg.type === "string" ||
                  firstArg.type === "template_string")
              ) {
                return stringContent(firstArg)
              }
            }
            return undefined
          }
          break
        }
        for (let j = 0; j < n.namedChildCount; j++) {
          const c = n.namedChild(j)
          if (c) stack.push(c)
        }
      }
    }
    return undefined
  }

  private extractApiContract(
    node: any,
    decoratorNodes?: Node[],
  ): { path?: string; method?: string } {
    let contractPath: string | undefined = undefined
    let contractMethod: string | undefined = undefined

    // Decorator-based routes (@Get("/users"), @PostMapping("/api")). The
    // decorator NODES are passed in by the caller because placement is
    // asymmetric: method decorators are class_body siblings, not children
    // of the method_definition.
    const methods = new Set([
      "GET",
      "POST",
      "PUT",
      "DELETE",
      "PATCH",
      "HEAD",
      "OPTIONS",
    ])
    const scanDecorator = (
      child: any,
    ): { path?: string; method: string } | null => {
      let decName = ""
      // T4 (review wave): no path argument means no path — the old default
      // "/" turned every bare @Get() into a phantom root endpoint.
      let route: string | undefined = undefined
      let sawCall = false
      const scan = (n: any) => {
        if (sawCall) return
        if (n.type === "call_expression") {
          sawCall = true
          const callee = n.namedChild(0)
          if (callee) {
            let base = callee
            if (callee.type === "member_expression") {
              base =
                callee.childForFieldName("property") ||
                callee.namedChild(callee.namedChildCount - 1) ||
                callee
            }
            decName = base.text || ""
          }
          const args = n.childForFieldName("arguments")
          if (args && args.namedChildCount > 0) {
            const firstArg = args.namedChild(0)
            if (
              firstArg &&
              (firstArg.type === "string" ||
                firstArg.type === "template_string")
            ) {
              route = stringContent(firstArg)
            }
          }
          return
        }
        for (let j = 0; j < n.namedChildCount; j++) {
          const c = n.namedChild(j)
          if (c) scan(c)
        }
      }
      scan(child)
      // Collapsed form: `@Get` / `@Get()` with no call_expression child —
      // the name rides as a bare identifier/member child. Without this the
      // match below never runs and base-path composition (T5) can't see
      // path-less mappings under a controller base.
      if (!decName) {
        for (let j = 0; j < child.namedChildCount; j++) {
          const c = child.namedChild(j)
          if (!c) continue
          if (c.type === "identifier") {
            decName = c.text
            break
          }
          if (c.type === "member_expression") {
            const prop =
              c.childForFieldName("property") ||
              c.namedChild(c.namedChildCount - 1)
            if (prop) {
              decName = prop.text
              break
            }
          }
        }
      }
      // T2 (review wave): EXACT match after stripping a Mapping suffix —
      // the old prefix match turned @Getter into GET and @PostConstruct
      // (a NestJS lifecycle hook) into POST /. @GetMapping still resolves
      // (strip → Get); bare lifecycle/helper names match nothing.
      let upper = decName.toUpperCase()
      if (upper.endsWith("MAPPING") && upper.length > "MAPPING".length) {
        upper = upper.slice(0, upper.length - "MAPPING".length)
      }
      if (methods.has(upper)) {
        return { path: route, method: upper }
      }
      return null
    }

    if (decoratorNodes) {
      for (const child of decoratorNodes) {
        const hit = scanDecorator(child)
        if (hit) {
          contractPath = hit.path
          contractMethod = hit.method
          break
        }
      }
    } else {
      // Function declarations carry their own decorators as direct children.
      for (let i = 0; i < node.namedChildCount; i++) {
        const child = node.namedChild(i)
        if (child && child.type === "decorator") {
          const hit = scanDecorator(child)
          if (hit) {
            contractPath = hit.path
            contractMethod = hit.method
            break
          }
        }
      }
    }

    const searchCalls = (n: any) => {
      if (contractPath) return
      if (n.type === "call_expression") {
        const callee = n.namedChild(0)
        if (callee) {
          const calleeText = callee.text
          if (calleeText === "fetch" || calleeText.startsWith("axios.")) {
            const args = n.childForFieldName("arguments")
            if (args && args.namedChildCount > 0) {
              let url = ""
              const firstArg = args.namedChild(0)
              // SC-10 (review 2026-12-04): `stringContent` on a TEMPLATE returns
              // the literal PREFIX, and an API path that is a prefix is a URL
              // that does not exist. Measured on the 217,481-symbol reference
              // store: the one non-workflow row was `script/m13/
              // verify-visualize-browser.ts` `openBrowser` -> 'http://127.0.0.1:',
              // extracted from `fetch(`http://127.0.0.1:${port}/json/list`)`.
              // `http://127.0.0.1:` is not a contract — it is the first 17
              // characters of one, and `new URL()` silently normalises it to
              // `http://127.0.0.1/`, a URL with no port that the source never
              // names. That is the same fabricated-target class the
              // `literalModulePath` rule beside it already refuses for module
              // specifiers, so the same answer applies: computed means absent.
              //
              // `literalApiPath` also refuses a template whose substitution was
              // the ONLY thing making it a URL, and any string that parses as a
              // URL with an EMPTY port (the exact truncated shape above).
              if (firstArg) url = literalApiPath(firstArg) ?? ""

              let method = "GET"
              if (calleeText.startsWith("axios.")) {
                const parts = calleeText.split(".")
                if (parts.length > 1) {
                  method = parts[1].toUpperCase()
                }
              } else if (calleeText === "fetch" && args.namedChildCount > 1) {
                const secondArg = args.namedChild(1)
                if (secondArg && secondArg.type === "object") {
                  for (let i = 0; i < secondArg.namedChildCount; i++) {
                    const prop = secondArg.namedChild(i)
                    if (prop && prop.type === "pair") {
                      const key = prop.childForFieldName("key")
                      const val = prop.childForFieldName("value")
                      if (key && key.text === "method" && val) {
                        method = stringContent(val).toUpperCase()
                      }
                    }
                  }
                }
              }

              if (url) {
                contractPath = url
                contractMethod = method
                return
              }
            }
          }
        }
      }

      for (let i = 0; i < n.namedChildCount; i++) {
        const child = n.namedChild(i)
        if (child) searchCalls(child)
      }
    }

    if (
      node.type === "method_definition" ||
      node.type === "function_declaration" ||
      node.type === "arrow_function"
    ) {
      const body = node.childForFieldName("body")
      if (body) {
        searchCalls(body)
      }
    }

    // A method-only result (bare @Get(): method known, path not) must
    // survive — the old path-only gate discarded the method, which also
    // blinded T5 base composition (it keys off apiContract.method).
    return contractPath || contractMethod
      ? { path: contractPath, method: contractMethod }
      : {}
  }

  /** Dotted call paths made by `ownerName`'s body — the java convention
   *  (no argument text: `db.list(user).map` is stored as `db.list.map`).
   *
   *  M3: the walk now crosses nested-function boundaries and REBINDS on every
   *  function-like node through the SAME resolver the relationship pass uses
   *  (`resolveRelationshipSymbol`), which is what the javascript twin's
   *  `qcWalk` does. The old walk stopped at every nested function, so:
   *    - a callback's calls were missing from the payload while the graph
   *      carried the edge (`items.map(i => helper())` emitted `outer->helper`
   *      and listed only `items.map`) — payload and graph disagreed about the
   *      same call, and the two analyzers disagreed with each other
   *      (javascript listed `["items.map","helper"]` for the same source);
   *    - deleting the boundary alone would have been wrong the other way: a
   *      nested function that IS a symbol (a nested `function inner(){}` is
   *      extracted) would list its calls on BOTH symbols.
   *  Rebinding is what makes both correct. Decorator position needs no guard
   *  here: a decorator is a sibling of the definition it decorates, so it
   *  never appears inside the body subtree this walk starts from. */
  private extractQualifiedCalls(
    node: Node,
    owner: ASTEngine.UniversalSymbol,
    symbols: ASTEngine.UniversalSymbol[],
    out: Map<ASTEngine.UniversalSymbol, string[]>,
  ): void {
    const walk = (n: Node, currentOwner: ASTEngine.UniversalSymbol) => {
      // Same rebinding contract as extractCallRelationships: a function-like
      // node that resolves to a symbol owns the calls inside it; anything else
      // (a callback, a local arrow) keeps the enclosing symbol.
      const rebound = this.resolveRelationshipSymbol(n, symbols, null)
      const ownerSym = rebound ?? currentOwner

      if (n.type === "call_expression") {
        const callee = n.namedChild(0)
        if (callee) {
          // T8 (review wave): dynamic import() is a module dependency, not a
          // call — the relationship walk already skips the `import` callee
          // (T7 fix); the qualified-calls payload did not, leaking "import"
          // into symbol call lists.
          // `require` joins `import` here: both are module loaders, not calls.
          // The twin skips both, so a symbol's call list must not contain
          // "require" — it is a dependency edge, emitted above.
          const calleeIsImport =
            callee.type === "import" ||
            (callee.type === "identifier" &&
              (callee.text === "import" || callee.text === "require"))
          if (!calleeIsImport) {
            // Dotted path WITHOUT argument text (family contract with java).
            // Raw callee.text embedded inner-call arguments on chains:
            // `db.list(user).map` was stored as "db.list(user).map".
            const parts: string[] = []
            let cur: Node | null = callee
            while (cur) {
              if (cur.type === "member_expression") {
                const prop = cur.childForFieldName("property")
                parts.unshift(
                  prop
                    ? prop.text
                    : (cur.namedChild(cur.namedChildCount - 1)?.text ?? ""),
                )
                cur = cur.childForFieldName("object")
              } else if (cur.type === "call_expression") {
                cur = cur.namedChild(0)
              } else {
                parts.unshift(cur.text)
                break
              }
            }
            const path = parts.filter(Boolean).join(".")
            if (path) {
              const list = out.get(ownerSym) ?? []
              list.push(path)
              out.set(ownerSym, list)
            }
          }
        }
      }

      for (let i = 0; i < n.namedChildCount; i++) {
        const child = n.namedChild(i)
        if (child) walk(child, ownerSym)
      }
    }

    const body = node.childForFieldName("body")
    if (body) walk(body, owner)
  }

  private extractTaintSources(
    node: Node,
  ): { type: string; snippet: string }[] | undefined {
    const sources: { type: string; snippet: string }[] = []

    const traverse = (n: Node) => {
      if (n.type === "member_expression") {
        // T9 (review wave): receiver-leaf match, not substring — indexOf
        // flagged `myreq.body` (or any `*req.body` suffix) as user input.
        // Only exact receiver roots with exact sensitive leaves qualify.
        const segs: string[] = []
        for (const part of n.text.split(".")) {
          const t = part.trim()
          if (t) segs.push(t)
        }
        const isReqInput =
          segs.length >= 2 &&
          segs[0] === "req" &&
          (segs[1] === "body" || segs[1] === "query" || segs[1] === "params")
        const isEnvRead =
          segs.length >= 2 && segs[0] === "process" && segs[1] === "env"
        if (isReqInput || isEnvRead) {
          sources.push({ type: "user_input", snippet: n.text })
        }
      } else if (n.type === "identifier") {
        if (n.text === "prompt" || n.text === "readLine") {
          sources.push({ type: "user_input", snippet: n.text })
        }
      } else if (n.type === "subscript_expression") {
        // M49 #757-2: bracket-form access `req['body']` never produced a
        // taint source (neither dotted nor pre-T9 substring form matched).
        // Same receiver-leaf contract as the dotted branch: exact root +
        // exact sensitive leaf; the bracket index must be a string literal.
        const obj = n.childForFieldName("object")
        const idx = n.childForFieldName("index")
        if (obj && idx && idx.type === "string") {
          const segs: string[] = []
          for (const part of obj.text.split(".")) {
            const t = part.trim()
            if (t) segs.push(t)
          }
          segs.push(stringContent(idx))
          const isReqInput =
            segs.length >= 2 &&
            segs[0] === "req" &&
            (segs[1] === "body" || segs[1] === "query" || segs[1] === "params")
          const isEnvRead =
            segs.length >= 2 && segs[0] === "process" && segs[1] === "env"
          if (isReqInput || isEnvRead) {
            sources.push({ type: "user_input", snippet: n.text })
          }
        }
      }
      for (let i = 0; i < n.childCount; i++) {
        const child = n.child(i)
        if (child) traverse(child)
      }
    }
    traverse(node)

    // Deduplicate
    const seen = new Set<string>()
    const uniqueSources: { type: string; snippet: string }[] = []
    for (const source of sources) {
      if (!seen.has(source.snippet)) {
        seen.add(source.snippet)
        uniqueSources.push(source)
      }
    }

    return uniqueSources.length > 0 ? uniqueSources : undefined
  }

  private extractTaintSinks(
    node: Node,
  ):
    | { type: string; snippet: string; vulnerability_type: string }[]
    | undefined {
    const sinks: {
      type: string
      snippet: string
      vulnerability_type: string
    }[] = []

    // The sink rules are RECEIVER-based, matching the family contract: java
    // flags `stmt.executeQuery`, python flags `cursor.execute` — never a bare
    // `execute()`. The pre-fix rules matched a bare name or a bare LEAF, so
    // `re.exec(input)` (RegExp.prototype.exec — not a shell at all) and any
    // project-local `execute(q)` were reported as command_injection /
    // sql_injection. That is not a payload-only defect: parallel-indexer
    // multiplies every source by every sink in a symbol into
    // `brain_taint_flow`, and `bb_security` reports that table — so one
    // `req.body` read in a function that also called `.exec()` manufactured a
    // persisted command-injection finding. The source-side rules were already
    // receiver-leaf (TSD17); this aligns the sink side with them.
    const segmentsOf = (text: string): string[] => {
      const out: string[] = []
      for (const part of text.split(".")) {
        const t = part.trim()
        if (t) out.push(t)
      }
      return out
    }

    const traverse = (n: Node) => {
      if (n.type === "call_expression") {
        const calleeText = n.childForFieldName("function")?.text || ""
        const segs = segmentsOf(calleeText)
        const leaf = segs.length > 0 ? segs[segs.length - 1] : ""
        const hasReceiver = segs.length >= 2
        const receiver = hasReceiver ? segs[0] : ""

        // shell execution: a child_process-shaped RECEIVER plus an exec-family
        // LEAF, or a BARE exec-family name in a file that imports
        // child_process (that import is the evidence the name is Node's).
        if (
          (hasReceiver &&
            TS_SHELL_RECEIVERS.has(receiver) &&
            TS_SHELL_LEAVES.has(leaf)) ||
          (!hasReceiver &&
            this._fileSignals.importsChildProcess &&
            TS_SHELL_LEAVES.has(leaf))
        ) {
          sinks.push({
            type: "shell_execution",
            snippet: n.text,
            vulnerability_type: "command_injection",
          })
        }
        // database write: a member call on a query/execute leaf — receiver-based,
        // exactly like the java/python family rules.
        if (hasReceiver && (leaf === "query" || leaf === "execute")) {
          sinks.push({
            type: "database_write",
            snippet: n.text,
            vulnerability_type: "sql_injection",
          })
        }
        // http response: unchanged, already receiver-shaped.
        if (
          calleeText === "res.send" ||
          calleeText === "res.html" ||
          calleeText.endsWith(".innerHTML")
        ) {
          sinks.push({
            type: "http_response",
            snippet: n.text,
            vulnerability_type: "xss",
          })
        }
        // filesystem: unchanged, already receiver-shaped.
        if (
          calleeText === "fs.readFile" ||
          calleeText === "fs.writeFile" ||
          calleeText === "fs.readFileSync" ||
          calleeText === "fs.writeFileSync"
        ) {
          sinks.push({
            type: "file_system",
            snippet: n.text,
            vulnerability_type: "path_traversal",
          })
        }
      }
      for (let i = 0; i < n.childCount; i++) {
        const child = n.child(i)
        if (child) traverse(child)
      }
    }
    traverse(node)

    // Deduplicate
    const seen = new Set<string>()
    const uniqueSinks: {
      type: string
      snippet: string
      vulnerability_type: string
    }[] = []
    for (const sink of sinks) {
      if (!seen.has(sink.snippet)) {
        seen.add(sink.snippet)
        uniqueSinks.push(sink)
      }
    }

    return uniqueSinks.length > 0 ? uniqueSinks : undefined
  }

  private nodeRange(
    node: Node,
    preferParentStatement: boolean = true,
  ): ASTEngine.UniversalSymbol["range"] {
    let targetNode = node

    if (preferParentStatement) {
      // If it's a variable declarator and it's the ONLY declarator in the declaration
      if (
        node.type === "variable_declarator" &&
        node.parent &&
        (node.parent.type === "lexical_declaration" ||
          node.parent.type === "variable_declaration")
      ) {
        let declaratorCount = 0
        for (let i = 0; i < node.parent.namedChildCount; i++) {
          if (node.parent.namedChild(i)?.type === "variable_declarator")
            declaratorCount++
        }
        if (declaratorCount === 1) {
          targetNode = node.parent
        }
      }

      // If the resulting node is wrapped in an export statement, include the export
      if (targetNode.parent?.type === "export_statement") {
        targetNode = targetNode.parent
      } else if (
        targetNode.parent?.type === "declaration" &&
        targetNode.parent?.parent?.type === "export_statement"
      ) {
        targetNode = targetNode.parent.parent
      }
    }

    // M59 (#861): a DECORATED declaration's node STARTS AT ITS DECORATOR in this
    // grammar family — measured on the pinned wasm:
    //
    //   @sealed
    //   export class Service      export_statement children
    //                             [decorator@18, export@19, class_declaration@19]
    //   @inject("db")
    //   private pool: unknown     public_field_definition children
    //                             [decorator@20, accessibility_modifier@21, ...]
    //
    // so the symbol's own line, its `exports` line and its `contains` line all
    // named the line the DECORATOR is written on (18 and 20) instead of the line
    // the declaration's own name is written on (19 and 21) — the M59 contract is
    // the line the named token appears on. Method decorators are class_body
    // SIBLINGS rather than children, which is why methods were already correct.
    // The family rule is the one scala fixed in scala/declaration-lines-825
    // (leading annotations excluded from the range); this makes typescript's the
    // same rule. Advancing to the first NON-decorator child keeps the range
    // coherent — startLine/startColumn/startIndex all move together, to the
    // `export` keyword of a class or the accessibility modifier of a field,
    // which are on the declaration's own line.
    let startSource = targetNode
    {
      let i = 0
      while (
        i < targetNode.childCount &&
        targetNode.child(i)?.type === "decorator"
      )
        i++
      const first = i < targetNode.childCount ? targetNode.child(i) : null
      if (i > 0 && first) startSource = first
    }

    return {
      // tree-sitter rows are 0-indexed; the index convention is 1-based.
      startLine: startSource.startPosition.row + 1,
      startColumn: startSource.startPosition.column + 1,
      endLine: targetNode.endPosition.row + 1,
      endColumn: targetNode.endPosition.column + 1,
      startIndex: startSource.startIndex,
      endIndex: targetNode.endIndex,
    }
  }

  private isTypeScriptBuiltinCall(
    targetName: string,
    fullCallee?: string,
  ): boolean {
    if (targetName === "super") return true
    // Full expression match first: console.log, console.warn, ...
    if (TS_CONSOLE_BUILTINS.has(fullCallee || "")) return true
    // console.* accessed via optional chaining (console?.log) or spaces
    const trimmed = stripWhitespace(fullCallee || "")
    if (TS_CONSOLE_BUILTINS.has(trimmed)) return true
    // The optional-chaining spelling keeps `?.`: `console?.log` is the same builtin call as
    // `console.log` (the chain is a null guard on the console object, not a different callable).
    // Without this normalization the probe emitted `calls:f->log` with an unresolved receiver for
    // every `console?.log(...)` site.
    if (trimmed.includes("?.") && TS_CONSOLE_BUILTINS.has(trimmed.split("?.").join("."))) return true
    // Leaf Object universal methods are always filtered (toString, valueOf,
    // hasOwnProperty, isPrototypeOf, toLocaleString, ...)
    if (TS_OBJECT_LEAF_METHODS.has(targetName)) return true
    return false
  }

  // Relationship identity contract (C#-family): sources/targets are LEAF names
  // — the enclosing method/class/namespace leaf, never file-qualified ids.
  // Calls: Distance -> Sqrt; contains: Example.Features -> Status (namespace
  // qualified for top-level containers, class leaf for members); overrides:
  // UserService.format -> BaseService.format (qualified on both sides).
  // Containers qualify by owner (namespace/class); members use their leaf name.
  private hasToken(node: Node, token: string): boolean {
    for (let i = 0; i < node.childCount; i++) {
      const child = node.child(i)
      if (!child) continue
      if (child.type === token || child.text === token) return true
    }
    return false
  }

  // Project-root lookup, memoized per directory: the walk itself is still
  // filesystem-backed (baseDir anchors absolute imports), but it now runs
  // once per directory per process instead of once per analyzed file.
  private static projectRootCache = new Map<string, string>()

  private findProjectRoot(filePath: string): string {
    let dir = path.dirname(filePath)
    const cache = TypeScriptAnalysisRunner.projectRootCache
    const cached = cache.get(dir)
    if (cached !== undefined) return cached

    let cur = dir
    while (cur !== path.dirname(cur)) {
      const packageJson = path.join(cur, "package.json")
      try {
        if (fs.statSync(packageJson).isFile()) {
          cache.set(dir, cur)
          return cur
        }
      } catch {
        // Continue searching
      }
      cur = path.dirname(cur)
    }

    cache.set(dir, dir)
    return dir
  }

  // ========================================================================
  // METRICS AND QUALITY ASSESSMENT
  // ========================================================================

  private calculateComplexity(node: Node): number {
    // FAMILY CONTRACT (M14 cross-language parity): cyclomatic complexity =
    // 1 + decision points. Decision points are branch constructs and
    // short-circuit operators; an `else` clause NEVER adds (it is not an
    // independent decision). Previously this counter had no base AND
    // double-counted else_clause — two errors that happened to cancel on
    // common shapes, hiding the inconsistency from casual checks.
    let decisions = 0

    const countNode = (n: Node) => {
      // Count control flow structures (else_clause deliberately absent —
      // see contract note above)
      switch (n.type) {
        case "if_statement":
        case "for_statement":
        case "for_in_statement":
        case "while_statement":
        case "do_statement":
        case "switch_case":
        case "catch_clause":
        case "ternary_expression":
        case "conditional_expression":
          decisions++
          break
        case "binary_expression":
          const op = n.childForFieldName("operator")?.text
          if (op === "&&" || op === "||" || op === "??") {
            decisions++
          }
          break
      }

      for (let i = 0; i < n.namedChildCount; i++) {
        const child = n.namedChild(i)
        if (child) countNode(child)
      }
    }

    countNode(node)
    return decisions + 1
  }

  private calculateArchitecturalScore(
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
  ): number {
    let score = 100

    // Deduct for high coupling
    const avgRelationships = relationships.length / Math.max(symbols.length, 1)
    if (avgRelationships > 10) score -= 15
    else if (avgRelationships > 5) score -= 5

    // Deduct for missing documentation
    const documentedCount = filterItems(
      symbols,
      (s) => s.comments !== undefined && s.comments.length > 0,
    ).length
    const docRatio = documentedCount / Math.max(symbols.length, 1)
    if (docRatio < 0.3) score -= 10
    else if (docRatio < 0.5) score -= 5

    // Deduct for too many large classes
    const largeClasses = filterItems(
      symbols,
      (s) =>
        s.kind === ASTEngine.SymbolKind.Class &&
        filterItems(symbols, (m) => m.ownerName === s.name).length > 20,
    ).length
    score -= largeClasses * 5

    // Deduct for deep inheritance
    const hasDeepInheritance =
      filterItems(
        relationships,
        (r) => r.type === ASTEngine.RelationshipType.Extends,
      ).length > 5
    if (hasDeepInheritance) score -= 10

    // Bonus for good patterns
    const hasTests = someItems(
      symbols,
      (s) =>
        s.name.indexOf("test") !== -1 ||
        s.name.indexOf("spec") !== -1 ||
        s.name.indexOf("Test") !== -1,
    )
    if (hasTests) score += 5

    const hasTypeAnnotations =
      filterItems(symbols, (s) => !!s.returnType).length /
      Math.max(symbols.length, 1)
    if (hasTypeAnnotations > 0.7) score += 5

    return Math.max(0, Math.min(100, score))
  }

  private assessCodeQuality(
    symbols: ASTEngine.UniversalSymbol[],
    relationships: ASTEngine.UniversalRelationship[],
    complexity: number,
    cyclomaticComplexity: number,
  ): string {
    let qualityScore = 100

    // Complexity penalty
    if (cyclomaticComplexity > 50) qualityScore -= 30
    else if (cyclomaticComplexity > 30) qualityScore -= 20
    else if (cyclomaticComplexity > 15) qualityScore -= 10

    // Large symbol count can indicate god files
    if (symbols.length > 100) qualityScore -= 15
    else if (symbols.length > 50) qualityScore -= 5

    // Low documentation penalty
    const docRatio =
      filterItems(symbols, (s) => !!s.comments).length /
      Math.max(symbols.length, 1)
    if (docRatio < 0.2) qualityScore -= 10

    // Type annotation bonus
    const typeRatio =
      filterItems(
        symbols,
        (s) =>
          !!s.returnType ||
          (s.parameters ? someItems(s.parameters, (p) => !!p.type) : false),
      ).length / Math.max(symbols.length, 1)
    if (typeRatio > 0.8) qualityScore += 10

    if (qualityScore >= 90) return "excellent"
    if (qualityScore >= 75) return "good"
    if (qualityScore >= 50) return "moderate"
    if (qualityScore >= 25) return "poor"
    return "critical"
  }

  private detectReactHookAntiPatterns(rootNode: Node): ASTEngine.ParseError[] {
    const errors: ASTEngine.ParseError[] = []
    const seen: Record<string, boolean> = {}

    const warn = (node: Node, callee: string, message: string) => {
      const key = `${node.startPosition.row}:${node.startPosition.column}:${message}`
      if (!!seen[key]) return
      seen[key] = true
      // W1: `endPosition.row + 1` is one past the last line when the node ends at the START
      // of the row after its final token — which is exactly what a whole-document node does in
      // a file whose last line is terminated. A symbol ending at the start of line L does not
      // occupy L, so the end is clamped by one. Measured: every such file stored its `module`
      // symbol as `1-<line_count + 1>`, breaking the invariant `line_end <= file.line_count`.
      const endRow = node.endPosition.row + 1
      const endsAtLineStart = node.endPosition.column === 0 && endRow > 1
      const endLine = endsAtLineStart ? endRow - 1 : endRow
      errors.push({
        message: `React Hook "${callee}" ${message}`,
        range: {
          // T7 (review wave): 1-based like every other range in the file
          // (nodeToRange convention) — raw 0-based rows misplaced every
          // hook warning by a line next to 1-based syntax errors.
          startLine: node.startPosition.row + 1,
          startColumn: node.startPosition.column + 1,
          endLine,
          endColumn: node.endPosition.column + 1,
          startIndex: node.startIndex,
          endIndex: node.endIndex,
        },
        severity: "warning",
      })
    }

    const fnName = (node: Node): string | undefined => {
      const direct = node.childForFieldName("name")?.text
      if (direct) return direct
      const p = node.parent
      if (p?.type === "variable_declarator")
        return p.childForFieldName("name")?.text
      if (p?.type === "pair") return p.childForFieldName("key")?.text
      return undefined
    }

    const traverse = (node: Node) => {
      if (node.type === "call_expression") {
        const callee = node.childForFieldName("function") || node.namedChild(0)
        if (
          callee &&
          callee.type === "identifier" &&
          callee.text.startsWith("use") &&
          callee.text.length > 3 &&
          callee.text[3] === callee.text[3].toUpperCase()
        ) {
          let nearestFn: Node | null = null
          let higherFn = false
          let current: Node | null = node.parent
          while (current) {
            if (
              [
                "function_declaration",
                "function_expression",
                "arrow_function",
                "method_definition",
              ].includes(current.type)
            ) {
              if (!nearestFn) {
                nearestFn = current
              } else {
                higherFn = true
              }
            }
            if (
              [
                "if_statement",
                "for_statement",
                "while_statement",
                "do_statement",
                "switch_statement",
              ].includes(current.type)
            ) {
              warn(
                node,
                callee.text,
                "is called conditionally or in a loop, which violates the Rules of Hooks.",
              )
            }
            current = current.parent
          }

          const name = nearestFn ? fnName(nearestFn) : undefined
          const valid =
            !!name &&
            (name.startsWith("use") || name[0] === name[0].toUpperCase())
          if (!valid) {
            warn(
              node,
              callee.text,
              "is called outside a React component or custom hook.",
            )
          }
          if (higherFn) {
            warn(
              node,
              callee.text,
              "is called inside a nested function, which violates the Rules of Hooks.",
            )
          }
        }
      }
      for (let i = 0; i < node.namedChildCount; i++) {
        const child = node.namedChild(i)
        if (child) traverse(child)
      }
    }

    traverse(rootNode)
    return errors
  }
}

function mapItems<T, U>(arr: T[], mapper: (item: T) => U): U[] {
  const result: U[] = []
  if (!arr) return result
  for (let i = 0; i < arr.length; i++) {
    result.push(mapper(arr[i]))
  }
  return result
}

function filterItems<T>(arr: T[], predicate: (item: T) => boolean): T[] {
  const result: T[] = []
  if (!arr) return result
  for (let i = 0; i < arr.length; i++) {
    if (predicate(arr[i])) result.push(arr[i])
  }
  return result
}

function findItem<T>(arr: T[], predicate: (item: T) => boolean): T | undefined {
  if (!arr) return undefined
  for (let i = 0; i < arr.length; i++) {
    if (predicate(arr[i])) return arr[i]
  }
  return undefined
}

function someItems<T>(arr: T[], predicate: (item: T) => boolean): boolean {
  if (!arr) return false
  for (let i = 0; i < arr.length; i++) {
    if (predicate(arr[i])) return true
  }
  return false
}

function everyItem<T>(arr: T[], predicate: (item: T) => boolean): boolean {
  if (!arr) return true
  for (let i = 0; i < arr.length; i++) {
    if (!predicate(arr[i])) return false
  }
  return true
}

function getObjectKeys(obj: any): string[] {
  const keys: string[] = []
  for (const k in obj) {
    if (Object.prototype.hasOwnProperty.call(obj, k)) {
      keys.push(k)
    }
  }
  return keys
}

// Taint sink vocabulary (H1). Receivers and leaves are listed SEPARATELY so the
// rule can demand both: a shell sink needs a child_process-shaped RECEIVER and
// an exec-family LEAF, which is exactly what `RegExp.prototype.exec` and a
// project's own `spawn()` fail. Pure string sets — no regex, no text search.
const TS_SHELL_RECEIVERS = new Set([
  "child_process",
  "childProcess",
  "cp",
  "proc",
  "shell",
  "sh",
  "bash",
  "zsh",
  "execa",
])
const TS_SHELL_LEAVES = new Set([
  "exec",
  "execSync",
  "execFile",
  "execFileSync",
  "spawn",
  "spawnSync",
  "fork",
])

// Global constructor intrinsics/DOM APIs: `new Promise()` is construction
// of the RUNTIME, not of a project type — instantiates edges to these are
// noise (same rationale as the JVM stdlib filters).
const JS_GLOBAL_CONSTRUCTORS = new Set([
  "Promise",
  "Date",
  "Map",
  "Set",
  "WeakMap",
  "WeakSet",
  "Symbol",
  "Proxy",
  "Error",
  "TypeError",
  "RangeError",
  "SyntaxError",
  "URIError",
  "EvalError",
  "AggregateError",
  "RegExp",
  "Array",
  "Object",
  "Function",
  "Boolean",
  "Number",
  "String",
  "BigInt",
  "ArrayBuffer",
  "SharedArrayBuffer",
  "DataView",
  "Int8Array",
  "Uint8Array",
  "Uint8ClampedArray",
  "Int16Array",
  "Uint16Array",
  "Int32Array",
  "Uint32Array",
  "Float32Array",
  "Float64Array",
  "BigInt64Array",
  "BigUint64Array",
  "WeakRef",
  "FinalizationRegistry",
  "AbortController",
  "FormData",
  "Blob",
  "File",
  "URL",
  "URLSearchParams",
  "Headers",
  "Request",
  "Response",
  "Intl",
  "Image",
  "Worker",
  "SharedWorker",
  "CustomEvent",
  "Event",
  "MouseEvent",
  "KeyboardEvent",
  "ResizeObserver",
  "MutationObserver",
  "IntersectionObserver",
  "PerformanceObserver",
  "FileReader",
  "XMLHttpRequest",
  "WebSocket",
  "TextEncoder",
  "TextDecoder",
  "DOMParser",
  "Notification",
  "BroadcastChannel",
  "MessageChannel",
  "FocusEvent",
  "InputEvent",
  "PointerEvent",
  "TouchEvent",
  "DragEvent",
  "ErrorEvent",
  "UIEvent",
  "StorageEvent",
  "PromiseRejectionEvent",
  "HashChangeEvent",
  "PageTransitionEvent",
  "PopStateEvent",
  "ProgressEvent",
  "SpeechSynthesisEvent",
  "AnimationEvent",
  "TransitionEvent",
  "ClipboardEvent",
  "WheelEvent",
  "CompositionEvent",
  "BeforeUnloadEvent",
])

/** The NAME of the class an own MEMBER is written in, read from the declaration's own `name`
 *  field. The one difference from the method `enclosingTypeName` is the STOP rule: this helper
 *  keeps walking through a function boundary, because a parameter property's type belongs to the
 *  class that wrote it even when that class is declared inside a function — and the field tables it
 *  feeds are keyed by class INSTANCE, which is unambiguous regardless of nesting. `enclosingTypeName`
 *  stops at a function boundary on purpose (its answer feeds member WALKS, where a class nested in a
 *  function is not a file-level type). */
function enclosingTypeDeclName(node: Node): string | null {
  for (let p: Node | null = node.parent; p; p = p.parent) {
    if (
      p.type === "class_declaration" ||
      p.type === "abstract_class_declaration" ||
      p.type === "interface_declaration"
    ) {
      const name = p.childForFieldName("name") ?? p.namedChild(0)
      return name &&
        (name.type === "type_identifier" || name.type === "identifier")
        ? name.text
        : null
    }
    if (
      p.type === "statement_block" ||
      p.type === "function_declaration" ||
      p.type === "method_definition"
    )
      return null
  }
  return null
}

export class RealTypeScriptAnalyzer implements ASTEngine.LanguageAnalyzer {
  /**
   * THE LANGUAGE ID THIS INSTANCE WAS REGISTERED FOR (`typescript` or `tsx`).
   *
   * Both ids share this analyzer and only the wasm grammar differs (`engine.ts`
   * `getAnalyzer`), so the two are one implementation but two FACTS about a file. The
   * result used to hard-code `language: "typescript"`, which the engine overwrites for
   * the tsx path — but this analyzer is also driven DIRECTLY by instruments and by
   * `script/m14/run-fixtures.ts:1879` (`lang: result.language ?? runLangLang`), where
   * a tsx run self-reported as typescript and the fixture's own language was whatever
   * the runner guessed. Defaulting keeps every existing `new RealTypeScriptAnalyzer()`
   * call site honest for the `.ts` lane; the engine passes the real id.
   */
  private readonly language: "typescript" | "tsx"

  constructor(language: "typescript" | "tsx" = "typescript") {
    this.language = language
  }

  analyze(
    rootNode: Node,
    content: string,
    filePath: string,
    context?: ASTEngine.AnalyzeContext,
  ): ASTEngine.ParseResult & { metadata: Partial<ASTEngine.FileMetadata> } {
    return new TypeScriptAnalysisRunner(this.language).analyze(
      rootNode,
      content,
      filePath,
      context,
    )
  }
}
