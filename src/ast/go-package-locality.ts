// Author: Muhammad Ishaq Khan
//
// PACKAGE LOCALITY — when a Go referential edge may NOT name a project declaration.
//
// THE DEFECT THIS ANSWERS. The Go analyzer publishes referential edges whose target is a
// LEAF name (`fmt.Errorf` -> `Errorf`, `http.Client` -> `Client`), which is the family
// contract shared with Rust. The store then resolves a leaf by NAME against
// `brain_symbol` — first an exact `qualified_name` match, then a name-uniqueness match,
// then the eager per-file `resolveTargetStmt` lookup whose ordering is
// `(s.file_id = ?) DESC` and whose final tie-break is `s.id` (a TEXT comparison of
// `${fileId}:${name}:${line}`). None of those steps knows anything about Go PACKAGES,
// because the store has no package column: `file_id` is a file, not a package.
//
// So a row whose own source says `http.Client`, in a file that imports `net/http`, can
// bind to a struct the SAME FILE declares and calls `Client`. Measured on a 1,731-file
// consul draw (`.go` files, module github.com/hashicorp/consul): 2,987 such rows were
// bound to a project symbol while their qualifier names an EXTERNAL import, and 3,107
// more were bare callees bound to a symbol in a DIFFERENT package directory — a shape
// Go's own scoping rules cannot produce. Both are provable errors, not merely uncertain
// ones: they are refuted by the calling file's own import list and by the language's
// block scoping, which is exactly the evidence this module encodes.
//
// WHY REFUSING IS THE CORRECT ANSWER, and not a fallback. The rows are still emitted —
// the leaf is still a real fact about the source — but they must not be RESOLVED to a
// declaration the source contradicts. Leaving them unresolved with a named reason is
// STRICTLY better than a confident wrong edge: `bb_graph`, `bb_impact` and
// `bb_visualize` all read a bound target as an identity, so a wrong one propagates
// through every reverse surface. The owner's rule is explicit: a wrong binding is worse
// than an unresolved one.
//
// WHAT THIS FILE IS NOT. It does not decide externality (that is `go-module.ts`'s
// `goImportExternality` and the analyzer's own `isStdlib` proof), it does not touch
// symbol identity, and it never guesses: every answer is `null` unless a proof exists.
// ─────────────────────────────────────────────────────────────────────────────
//
// Pure data in, pure data out: no DB, no fs, no analyzer types — so the analyzer can
// call it per edge and a gate can call it per row without either dragging the other in.

/** One import as the CALLING FILE writes it. */
export interface GoFileImport {
  /** The import path literal, e.g. `net/http`, `github.com/hashicorp/consul/acl`. */
  path: string
  /** The local binding: an explicit alias when written, else the package name. */
  qualifier: string
  /** True when the path is outside the project's own module space. */
  isExternal: boolean
}

/**
 * THE TWO SHAPES A GO REFERENCE CAN TAKE, and the proof each one admits.
 *
 *   qualified   `pkg.Leaf` — the selector names a member of `pkg`, so the target's
 *               package is KNOWN and the binding must agree with it. A bound project
 *               symbol is only admissible when its package directory is the one the
 *               qualifier's import path names.
 *   bare        `Leaf` — the identifier resolves in the file block, then the package
 *               block, and NEVER in another package. A bound project symbol is only
 *               admissible when it lives in the SAME PACKAGE DIRECTORY.
 *
 * `packageDir` is the caller's mapping from an import path to a project-relative
 * directory (the analyzer has the module path; a gate can recompute it from go.mod).
 * Returning `null` for a path means "this run cannot decide where that import lives",
 * and every consumer must treat null as NO PROOF rather than as a refutation.
 */
export type GoReferenceShape =
  | { kind: "qualified"; qualifier: string; leaf: string }
  | { kind: "bare"; leaf: string }
  | { kind: "other" }

/**
 * Split a Go reference expression into its shape.
 *
 * DEEPER CHAINS ARE NOT PACKAGE REFERENCES. `pkg.Sub.Field` and `a.b.C` name no package
 * member directly, and `resolveGoCallLeaf`-based callers already publish them with their
 * own contract; splitting them here would invent a package claim the source does not make.
 * A path-shaped or colon-carrying target is likewise not a Go selector and is left alone.
 */
export function goReferenceShape(expression: string): GoReferenceShape {
  const expr = expression.trim()
  if (expr.length === 0) return { kind: "other" }
  if (expr.includes("/") || expr.includes(":")) return { kind: "other" }
  const firstDot = expr.indexOf(".")
  if (firstDot < 0) {
    // A bare identifier. Reject anything that is not a legal Go identifier so a stray
    // operator or a composite literal's text never reaches the locality test.
    return isGoIdentifier(expr) ? { kind: "bare", leaf: expr } : { kind: "other" }
  }
  if (expr.indexOf(".", firstDot + 1) !== -1) return { kind: "other" }
  const qualifier = expr.slice(0, firstDot)
  const leaf = expr.slice(firstDot + 1)
  if (!isGoIdentifier(qualifier) || !isGoIdentifier(leaf)) return { kind: "other" }
  return { kind: "qualified", qualifier, leaf }
}

/** A Go identifier per the spec's letter/digit rule, ASCII (the corpus is Go source). */
function isGoIdentifier(s: string): boolean {
  if (s.length === 0) return false
  const c0 = s.charCodeAt(0)
  const ok0 = (c0 >= 65 && c0 <= 90) || (c0 >= 97 && c0 <= 122) || c0 === 95
  if (!ok0) return false
  for (let i = 1; i < s.length; i++) {
    const c = s.charCodeAt(i)
    const ok = (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95
    if (!ok) return false
  }
  return true
}

/** Normalise a directory for comparison: POSIX separators, no trailing slash, `.` -> "". */
export function normalizeGoDir(dir: string): string {
  let d = dir.replace(/\\/g, "/")
  while (d.endsWith("/")) d = d.slice(0, -1)
  if (d === ".") return ""
  return d
}

/**
 * THE DECISION. May this row's bound target be the declaration the source means?
 *
 * Returns `null` when the evidence ADMITS the binding (or is silent), and a NAMED REASON
 * when the binding is refuted. `null` is not "correct" — it is "not refuted", which is the
 * only thing an analyzer can honestly say about a binding chosen by a store-side resolver.
 *
 * Inputs are the facts the calling file states; there is no defaulting and no inference.
 *   - `boundPackageDir`  project-relative directory of the bound target's file (`""` root)
 *   - `sourcePackageDir` project-relative directory of the calling file
 *   - `qualifierIsExternal`  the qualifier resolved to an import the store marks external
 *   - `qualifierPackageDir`  the project directory that import names, when the caller can
 *                            map it (null = undecidable, which yields no refutation)
 */
export function refuteGoBinding(input: {
  expression: string
  sourcePackageDir: string
  boundPackageDir: string
  imports: GoFileImport[]
  /** Maps an import path to the project directory it names; null when undecidable. */
  packageDirOf: (importPath: string) => string | null
}): string | null {
  const shape = goReferenceShape(input.expression)
  const srcDir = normalizeGoDir(input.sourcePackageDir)
  const tgtDir = normalizeGoDir(input.boundPackageDir)

  if (shape.kind === "bare") {
    // Go block scoping: a bare identifier can only name a declaration in the SAME package.
    // A bound target in another package directory is refuted by the language itself.
    if (tgtDir !== srcDir) return "bare-callee-outside-its-package"
    return null
  }
  if (shape.kind !== "qualified") return null

  const imp = input.imports.find((i) => i.qualifier === shape.qualifier)
  if (!imp) {
    // The qualifier is not an import of this file, so it is a VARIABLE or a local — the
    // package-locality rule says nothing about it (the receiver-type channel owns that
    // question), and inventing a refutation here would delete real receiver bindings.
    return null
  }
  if (imp.isExternal) {
    // `pkg.Leaf` where `pkg` is outside the project: no declaration in THIS project can be
    // what the selector names. Refuted by the file's own import list.
    return "qualified-by-external-import"
  }
  const pkgDir = input.packageDirOf(imp.path)
  if (pkgDir === null) return null // undecidable here; no proof either way
  if (tgtDir !== normalizeGoDir(pkgDir)) return "qualified-for-another-package"
  return null
}
