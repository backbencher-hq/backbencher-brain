/**
 * REAL RUST ANALYZER — the `rust` (`rs`) lane of the incoming-graph programme.
 * Author: Muhammad Ishaq Khan.
 *
 * WHAT THIS FILE IS. One tree-sitter Rust file (`web-tree-sitter` + the bundled
 * `wasm/tree-sitter-rust.wasm`) walked once into UniversalSymbols and relationships. It covers all
 * ten ontology relationship types — calls, uses, contains, imports, references, exports, extends,
 * implements, overrides, instantiates — and this file is the only code that decides what each one
 * means for Rust.
 *
 * WHERE THE REST OF THE LANE LIVES. `docs/analyzers/rust.md` (the prose contract) ·
 * `script/m14/spec/rust-completeness.json` (per-type expectation inventory) · `validation/m14/
 * fixtures/rust/**` (fixtures + the probes `call-qualifier-census.mts`, `import-claim-census.mts`,
 * `repointed-call-edges.mts`) · `validation/m14/verification/RUST-STATE.md` (owner ledger, with the
 * residual report folded into its §6 — `RUST-FIX.md` was cited for years without ever existing on
 * disk, so the citation now names the one file that does).
 * WHEN THIS FILE CHANGES, ALSO EDIT: the completeness spec, the fixtures pinning the touched edge
 * type (`bun run script/m14/run-fixtures.ts --lang rust`), the docs above, and the STATE ledger.
 * NEVER edit `script/m14/**` — the arbiter is Lead-owned; write a proposal instead.
 *
 * THE ARBITER CONTRACT. `script/m14/incoming-gate.ts` walks this analyzer over a stride sample and
 * classifies every edge with `script/m14/incoming-rule.ts`: a target either resolves to a key the
 * file's own PROJECT publishes (`name` and `qualifiedName` both count) or carries a claim the
 * project can CHECK — `importProjectFile` against the project's admitted file list,
 * `languageNamespace` against the analyzer's declared roots, etc. A claim the project REFUTES is
 * counted against the lane (`extFAIL`); a claim no check can reach is `ext?` and blocks a PASS.
 * Emit a claim only where the evidence confirming it is available to this per-file analyzer.
 */
import { readdirSync, readFileSync, statSync } from "node:fs"
import * as path from "node:path"
import type { Node } from "web-tree-sitter"
import { ASTEngine } from "./engine"
import { FILE_CLAIM_MAX_BYTES } from "./file-claim"

// Extract the route path from an axum-style method attribute
// (`#[get("/users")]` → `/users`). Pure-String scan — replaces the legacy
// `\[(?:get|post|put|delete)\("([^"]+)"\)\]` regex.
// actix-web spells a route as an attribute. The GUARD that recognised the framework
// and the EXTRACTOR that read the path used two different verb lists — six versus
// four — so `#[head(…)]` and `#[patch(…)]` were detected as actix and then produced
// no route at all, silently. One list, used by both, so they cannot drift again.
// `options`, `trace` and actix's older `#[route("/p", method = "GET")]` were missing
// from both, which cost 4 of the 7 routes in the fixture (RUST-D24).
const ROUTE_VERBS = ["get", "post", "put", "delete", "patch", "head", "options", "trace", "route"]

/**
 * The route verb this attribute declares, or "" when it declares none.
 * ASCII comparison, no regex; requires `(` or whitespace after the verb so
 * `#[getter]` is never mistaken for `#[get]`.
 */
function routeVerbOf(text: string): string {
  if (!text.startsWith("#[")) return ""
  const rest = text.slice(2)
  for (const verb of ROUTE_VERBS) {
    if (!rest.startsWith(verb)) continue
    const next = rest[verb.length] ?? ""
    if (next === "(" || next === " " || next === "\t") return verb
  }
  return ""
}

function extractRoutePath(text: string): string | null {
  if (!routeVerbOf(text)) return null
  // the route is the FIRST string literal in the attribute, which is the path for
  // both `#[get("/p")]` and `#[route("/p", method = "GET")]`
  const open = text.indexOf("(", 2)
  if (open < 0) return null
  const q1 = text.indexOf('"', open)
  if (q1 < 0) return null
  const q2 = text.indexOf('"', q1 + 1)
  if (q2 <= q1 + 1) return null
  return text.slice(q1 + 1, q2)
}

// ASCII word-run membership: exact the same thing `\b(S1|S2|...)\b` decides,
// without a regex. JS `\b` is defined by the ASCII word class, so a manual
// before/after char-code test is an equivalent, not an approximation — and the
// matches here are marker NAMES in a `#[derive(...)]` body, where a substring
// hit (`SerializeAny` for `Serialize`) must not fire.
function hasBareWord(hay: string, word: string): boolean {
  const isWordChar = (c: number): boolean =>
    (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95
  let i = hay.indexOf(word)
  while (i >= 0) {
    const before = i > 0 ? hay.charCodeAt(i - 1) : 0
    const after = i + word.length < hay.length ? hay.charCodeAt(i + word.length) : 0
    if (!isWordChar(before) && !isWordChar(after)) return true
    i = hay.indexOf(word, i + 1)
  }
  return false
}

/** The `^[A-Z]` test as a char-code comparison. Used by the module-file rule, where an
 *  upper-case leaf means ITEM and a lower-case leaf means MODULE — a fact about the spelling,
 *  which is exactly what the char class said and nothing more. */
/** Strip all whitespace from a short source spelling (`pub ( crate )` -> `pub(crate)`).
 *  Pure code-point loop — the lane keeps zero regex literals (review 2026-12-27, RUST-E-01). */
function stripWhitespace(s: string): string {
  let out = ""
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c === 32 || c === 9 || c === 10 || c === 13) continue
    out += s[i]
  }
  return out
}

/** The VISIBILITY a `visibility_modifier` spelling means (review 2026-12-26/27, RUST-A-03 + RUST-E-08):
 *  exactly `pub` is public; `pub(crate)` is crate; `pub(super)` is super; `pub(in …)` is a PATH-
 *  restricted modifier — not externally importable and not `crate`/`super` (the `in` path names
 *  where the visibility is confined, which may be `crate::m`); public(crate)-with-`in` must NOT
 *  read as `crate` just because the text contains "crate".  Anything else is private. */
function visibilitySpelling(text: string): string {
  const t = stripWhitespace(text)
  if (t === "pub") return "public"
  if (t.startsWith("pub(") && !t.startsWith("pub(in")) {
    if (t.includes("crate")) return "crate"
    if (t.includes("super")) return "super"
  }
  return "private"
}

/** True when a WRITTEN type spelling names a callable value: a function pointer (`fn(u32) ->
 *  u32`), a `dyn Fn`/`impl Fn` trait object, or an `Fn`/`FnMut`/`FnOnce` trait bound. Pure code
 *  points so the lane keeps zero regex literals (RUST-W4-D-01). */
function isCallableTypeSpelling(tyText: string): boolean {
  // hasBareWord reads word boundaries on the ORIGINAL spacing: stripping whitespace first would
  // merge `dyn Fn` into `dynFn` and hide the boundary (wave-4 probe `&dyn Fn(...)`).
  if (hasBareWord(tyText, "Fn") || hasBareWord(tyText, "FnMut") || hasBareWord(tyText, "FnOnce")) return true
  const t = stripWhitespace(tyText)
  // `fn(` as a bare type head; a `fn` that is part of an identifier is not a type spelling.
  for (let i = 0; i + 3 <= t.length; i++) {
    if (t.slice(i, i + 3) !== "fn(") continue
    if (i === 0) return true
    const prev = t.charCodeAt(i - 1)
    const isWord = (prev >= 48 && prev <= 57) || (prev >= 65 && prev <= 90) || (prev >= 97 && prev <= 122) || prev === 95
    if (!isWord) return true
  }
  return false
}

/** True when `node`'s generic list or where-clause binds the generic parameter `name` with an
 *  `Fn`-family bound (`fn f<F: FnMut(..)>(matched: F)`, `where F: FnMut(..)`). AST-based
 *  (`type_parameter` / `where_predicate` -> `trait_bounds`), so a comma inside a generic return
 *  type (`Result<(), Self::Error>`) can never truncate the bound. Pure code points (zero regex). */
function genericParamIsFnBounded(node: Node, name: string): boolean {
  const stack: Node[] = [node]
  while (stack.length > 0) {
    const n = stack.pop()!
    if (n.type === "type_parameter" || n.type === "constrained_type_parameter" || n.type === "where_predicate") {
      const left: Node | null = n.namedChild(0)
      let isLeft = false
      if (left && (left.type === "type_identifier" || left.type === "identifier")) isLeft = left.text === name
      else if (left && left.type !== "lifetime_parameter") {
        const w: Node[] = [left]
        while (w.length > 0 && !isLeft) {
          const q = w.pop()!
          if ((q.type === "type_identifier" || q.type === "identifier") && q.text === name) { isLeft = true; break }
          for (let i = 0; i < q.namedChildCount; i++) { const c = q.namedChild(i); if (c) w.push(c) }
        }
      }
      if (isLeft) {
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (c && c.type === "trait_bounds" && isCallableTypeSpelling(String(c.text ?? ""))) return true
        }
      }
    }
    for (let i = 0; i < n.namedChildCount; i++) { const c = n.namedChild(i); if (c) stack.push(c) }
  }
  return false
}

/** The Rust KEYWORDS: a bare (non-raw) spelling is not a legal identifier. */
const RUST_KEYWORD_SET = new Set([
  "as", "async", "await", "break", "const", "continue", "crate", "dyn", "else", "enum", "extern",
  "false", "fn", "for", "if", "impl", "in", "let", "loop", "match", "mod", "move", "mut", "pub",
  "ref", "return", "self", "Self", "static", "struct", "super", "trait", "true", "type", "unsafe",
  "use", "where", "while", "try", "abstract", "become", "box", "do", "final", "macro", "override",
  "priv", "typeof", "unsized", "virtual", "yield",
])

function startsUpperAscii(s: string): boolean {
  if (s.length === 0) return false
  const c = s.charCodeAt(0)
  return c >= 65 && c <= 90
}

/**
 * THE MACRO INVOCATION'S TOKEN TREE, read as the NAMED CHILD it is.
 *
 * `macro_invocation` carries its argument list as a `token_tree` CHILD; the pinned grammar declares
 * NO `token_tree` FIELD on it — measured 2026-11-03 with a parse probe (`include!("a.rs")` and
 * `view! { <X/> }` both give `childForFieldName("token_tree") === null` and named children
 * `[identifier, token_tree]`). Two 2026-10-23 emitters (`part_of`, `renders`) read the field anyway
 * and were carried by a `namedChild(1)` fallback, so the grain was invisible in behaviour and
 * visible only to the grammar audit, which registered both sites as UNREGISTERED field literals and
 * took rust from 0 to 2 unknown field refs. The finder below replaces that dead read: it is
 * node-type driven, positional-assumption free, and was behaviour-identical on the fixture suite.
 */
function macroTokenTreeOf(inv: Node): Node | null {
  for (let i = 0; i < inv.namedChildCount; i++) {
    const c = inv.namedChild(i)
    if (c && c.type === "token_tree") return c
  }
  return null
}

/**
 * `A::b` — exactly TWO identifier segments joined by ONE `::`.
 *
 * This is `^[A-Za-z_][A-Za-z0-9_]*::[A-Za-z_][A-Za-z0-9_]*$`, written as a scan. It is used on
 * the analyzer's OWN `metadata.qualified` spelling (`T::m`), which the analyzer wrote itself — so
 * the check is a shape assertion about a string this file produced, never a read of source text.
 * ASCII identifier classes, exactly as the old expression's char classes said them; a Unicode
 * identifier is refused here for the same reason it was refused there.
 */
function isTwoSegmentIdentPath(s: string): boolean {
  const sep = s.indexOf("::")
  if (sep <= 0 || sep + 3 > s.length) return false
  if (s.indexOf("::", sep + 2) >= 0) return false
  const isStart = (c: number): boolean => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95
  const isPart = (c: number): boolean => isStart(c) || (c >= 48 && c <= 57)
  if (!isStart(s.charCodeAt(0))) return false
  for (let k = 1; k < sep; k++) if (!isPart(s.charCodeAt(k))) return false
  const tail = sep + 2
  if (!isStart(s.charCodeAt(tail))) return false
  for (let k = tail + 1; k < s.length; k++) if (!isPart(s.charCodeAt(k))) return false
  return true
}

/**
 * `^[A-Za-z_][A-Za-z0-9_]*$`, written as a scan — the shape test the two scope claims need
 * (`importedName` requires an identifier-shaped name, and a path ROOT must be one to be a crate).
 * ASCII classes, exactly as the lane's other code-point helpers spell them; a Unicode identifier is
 * refused for the same reason the arbiter's own name test refuses it.
 */
function isIdentifierAscii(s: string): boolean {
  if (s.length === 0) return false
  const first = s.charCodeAt(0)
  const start = (first >= 65 && first <= 90) || (first >= 97 && first <= 122) || first === 95
  if (!start) return false
  for (let i = 1; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (!((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 95)) return false
  }
  return true
}

/**
 * THE ROOT SEGMENT of a written path: `serde_json::Value` -> `serde_json`, `::libc::c_int` -> ``.
 * A LEADING `::` IS AN ABSOLUTE PATH and has NO crate root this lane can name (it is resolved against
 * the extern prelude, which is a property of the crate's manifest rather than of this file), so it
 * yields the empty root and every claim built on it is refused.
 */
function pathRootOf(pathSpelling: string): string {
  if (pathSpelling.startsWith("::")) return ""
  const cut = pathSpelling.indexOf("::")
  return (cut > 0 ? pathSpelling.slice(0, cut) : pathSpelling).trim()
}

/**
 * THE MODULE-FILE RULE — the file a Rust module path names. This is the evidence behind the
 * `importProjectFile` claim the `imports` rows carry, and it is exported so the lane's census
 * (`validation/m14/fixtures/rust/import-claim-census.mts`) prices the SAME arithmetic the
 * analyzer emits rather than a copy of it.
 *
 * WHY A FILE CLAIM, AND NOT AN EXTERNALITY MARKER. `use crate::apis::client::Client;` depends on
 * the MODULE `crate::apis` (a path's leaf is the binding, not the dependency — see
 * `rustImportRows`), and Rust defines that module by exactly one file:
 * `<crate source root>/apis.rs` or `<crate source root>/apis/mod.rs`. The arbiter's file-claim
 * kind (`FILE_CLAIM_KEY = "importProjectFile"`) verifies that against the project's own ADMITTED
 * FILE LIST and refutes it when no candidate is admitted — a question about files, which never
 * consults a declaration name, so it cannot refute a name the project declares. That is the
 * property a bare-name externality marker lacks: `clone`, `new` and `default` are declared all
 * over, and a marker that is only read where nothing is declared is verified by construction
 * (a vacuous pass, refused in `validation/m14/verification/RUST-STATE.md` §6).
 *
 * THE BASE, read from the Rust reference rather than guessed:
 *   crate::a  -> <crate source root>/a.rs | <crate source root>/a/mod.rs
 *   self::a   -> <dir of this file>/a.rs  | <dir of this file>/a/mod.rs
 *   super::a  -> <parent module dir>/a.rs | <parent module dir>/a/mod.rs
 *                (dirname for `x.rs`, dirname(dirname) for `mod.rs`)
 * The crate source root is the nearest ancestor directory holding `lib.rs` or `main.rs`; a Cargo
 * target directory (`src/bin`, `tests`, `examples`, `benches`) is a crate root of its own, and a
 * file with no such ancestor is a crate root itself. MEASURED on the gate's cap-400 sample: of
 * 538 unresolved internal module imports, 376 name an admitted file (351 `crate::`, 4 `self::`,
 * 21 `super::`) and 155 name none — those get NO claim, which is what keeps `extFAIL` at 0.
 */
function rustCrateSourceRoot(filePath: string, projectRoot: string): string {
  const dir = path.dirname(filePath)
  const dirName = path.basename(dir)
  // A Cargo target file that is its own crate root. Children of a crate root are looked up in
  // the root file's own directory, so `src/bin/foo.rs` -> `src/bin/*.rs`, not `src/*.rs` — the
  // ancestor `lib.rs` belongs to a DIFFERENT crate and must not become the base.
  if (dirName === "bin" || dirName === "tests" || dirName === "examples" || dirName === "benches") return dir
  // Review 2026-12-27 (RUST-E-10): a Cargo target crate that owns a SUBDIRECTORY is its own crate
  // too — `src/bin/foo/main.rs` (or `src/bin/foo.rs` beside a `src/bin/foo/` module dir) has its
  // crate root at `src/bin/foo`, NOT at the library's `src/lib.rs` the climb below would find.
  // The first ancestor (from the file's own dir up) whose basename is a Cargo target directory
  // decides the crate root: `src/bin/foo` for the example above; a file directly in the target
  // directory is covered by the branch above.
  {
    let d = dir
    const stopDir = path.resolve(projectRoot)
    for (let guard = 0; guard < 32; guard++) {
      const parent = path.dirname(d)
      const parentName = path.basename(parent)
      if ((parentName === "bin" || parentName === "tests" || parentName === "examples" || parentName === "benches") && d !== parent) {
        // Only when a manifest (or the target directory) marks this as a crate of its own.
        return d
      }
      const up = path.dirname(d)
      if (up === d || !path.resolve(up).startsWith(stopDir)) break
      d = up
    }
  }
  const stop = path.resolve(projectRoot)
  let d = dir
  for (;;) {
    for (const rootFile of ["lib.rs", "main.rs"]) {
      try {
        if (statSync(path.join(d, rootFile)).isFile()) return d
      } catch { /* not this directory: keep walking */ }
    }
    const current = path.resolve(d)
    if (current === stop) break
    const up = path.dirname(d)
    if (up === d || !path.resolve(up).startsWith(stop)) break
    d = up
  }
  return dir
}

/**
 * The candidate module file(s) a module path names, project-root-relative is NOT decided here —
 * these are absolute paths, and the caller confirms them with `statSync` before claiming (an
 * unconfirmed claim is what refutes). Returns `null` when this lane refuses to claim: an `std`/
 * `core`/`alloc` path (there is no project file to name), a `self::`/`super::` path inside an
 * INLINE module (the edge does not carry the mod path, so the base cannot be stated), the
 * two-segment `crate::Foo` form whose leaf is an ITEM at the crate root rather than a module, or an
 * external crate this project does not carry.
 *
 * THE FOURTH FORM — a WORKSPACE-MEMBER crate path (`use cargo_util::ProcessBuilder;`). A bare root
 * names an external crate, and a workspace member IS a crate this project carries: its root file is
 * `<crate dir>/src/lib.rs` (or the `[lib] path` its manifest states), and `use cargo_util::a::b`
 * depends on that crate's `a::b` module file. Membership is read from the manifest of the WORKSPACE
 * THE IMPORTING FILE BELONGS TO (`rustWorkspaceCrates`) — never from a directory name, and never
 * from a crate found elsewhere in the tree.
 *
 * WHY MEMBERSHIP AND NOT "ANY MANIFEST UNDER THE PROJECT": measured 2026-10-17, a walk of every
 * Cargo.toml under cargo's root found a TEST-FIXTURE crate named `serde`
 * (`tests/testsuite/cargo_remove/gc_keep_used_patch/out/serde/src/lib.rs`) and would have claimed
 * it for 11 real `use serde::…` edges — a false statement the admitted-file check cannot catch,
 * because the fixture file really is admitted. A test-fixture crate is not a member of the
 * workspace, and the workspace is the set of crates the importing crate can actually name.
 *
 * The claim is also REFUSED when the importing crate has a local module of the same name — under
 * Rust's uniform paths that local module would be the dependency, and a claim naming the other file
 * would be false about the code.
 */
export function rustModuleFileCandidates(
  module: string,
  filePath: string,
  projectRoot: string,
  atFileScope: boolean,
  /**
   * The INLINE modules this `use` is written inside, outermost first — the mount `self::`/`super::`
   * resolve against (see the branch below). Empty at file scope, which is every `use` the arm's
   * earlier measurements covered. Kept as an optional tail so an older caller stays correct.
   */
  modMount: string[] = [],
): string[] | null {
  const parts = module.split("::").filter((p) => p.length > 0)
  if (parts.length === 0) return null
  const rootWord = parts[0]
  // AN ITEM-SHAPED LEAF IS AN ITEM, NOT A MODULE. `crate::diagnostics::Applicability` and
  // `super::GraceClient` name an item declared by the PREFIX module, so the file the import
  // depends on is the prefix module's file — dropping the leaf IS the arithmetic. (The 2-segment
  // `crate::Filter` case below predates this and stays.) The claim this enables is a
  // FILE-DEPENDENCY claim, verified against the project's admitted list; it says "this names an
  // admitted file", which is true, and it does NOT respell the edge — the edge's target and
  // identity are untouched, which is what keeps `arbitraryTwin` byte-identical.
  //
  // `self::Item` is REFUSED by the self branch below (eff.length < 2): the prefix is this very
  // file, and a claim that confirms itself is not evidence. Lower-case leaves are never treated
  // as items here — a lower-case leaf can be a module or an item and the path does not say which.
  const leafIsItem = parts.length >= 2 && startsUpperAscii(parts[parts.length - 1])
  const eff = leafIsItem ? parts.slice(0, -1) : parts
  if (rootWord === "crate" || rootWord === "self" || rootWord === "super") {
    if (rootWord !== "crate" && !atFileScope && modMount.length === 0) return null
    const dir = path.dirname(filePath)
    if (rootWord === "crate") {
      const base = rustCrateSourceRoot(filePath, projectRoot)
      // `use crate::{…}` (a root GROUP: the written target is the bare word `crate`) and
      // `use crate::Item` (a root ITEM, upper-case leaf, including the `use crate::Filter::*`
      // wildcard) both depend on the CRATE ROOT FILE — that is where a `crate::` path resolves.
      // It is claimed only when exactly one of `lib.rs`/`main.rs` sits there: with both, which
      // crate the importing file belongs to is a fact this edge does not state, so it is refused.
      if (eff.length === 1 || (eff.length === 2 && startsUpperAscii(eff[1]))) {
        return crateRootFileCandidates(base)
      }
      const stem = path.join(base, ...eff.slice(1))
      return [`${stem}.rs`, path.join(stem, "mod.rs")]
    }
    const isModRs = path.basename(filePath) === "mod.rs"
    // ── AN INLINE MODULE IS A DIRECTORY BETWEEN THE FILE AND THE PATH (RUST-D39, 2026-11-27) ──
    // `mod a { mod b { use self::m::T; use super::n::U; } }` resolves against THIS FILE's module
    // prefixed by the inline modules that enclose the `use` — Rust gives an inline module a module
    // directory of its own (`<dir of the file>/a/b/m.rs`), whether or not Cargo ever creates it. The
    // earlier rule refused every `self::`/`super::` written inside an inline module, which made 173
    // measured sites (`use super::…` inside `mod tests`, the corpus's dominant shape) unclaimable
    // although the arithmetic is exact. TWO REFUSALS STAY, and they are the reason this is not a
    // guess: `self::X` with ONE segment names an item of this very file (a claim that confirms
    // itself is not evidence), and from inside an inline module `super::X` names this file's own
    // module, so the same rule applies to it. Only a path with a MODULE segment below the anchor
    // (eff.length >= 2) can name a file this one does not already contain.
    // The MODULE DIRECTORY of the file the `use` is written in (wave-3 fix): a non-root
    // module file `src/foo.rs` IS module `foo`, so its module directory is `src/foo`, not `src`
    // — inline modules inside it live under `src/foo/a/…` and `self::` inside `src/foo.rs`
    // names `src/foo/<x>`. `lib.rs`/`main.rs`/`mod.rs` are the exceptions (the directory is the
    // module). The old code used `dir` for every layout, so `src/foo.rs` + `mod a { use
    // self::b::T }` claimed `src/a/b.rs` and `mod tests { use super::util::T }` claimed
    // `src/util.rs`; both were only suppressed when `confirmModuleFile` happened to find a file
    // there. (The cross-language resolver has the same rule — fixed in the same change.)
    const isCrateRootFile = path.basename(filePath) === "lib.rs" || path.basename(filePath) === "main.rs"
    const stemName = path.basename(filePath).endsWith(".rs") ? path.basename(filePath).slice(0, -3) : path.basename(filePath)
    const moduleDir = isModRs || isCrateRootFile ? dir : (dir === "" ? stemName : path.join(dir, stemName))
    const mountBase = modMount.length === 0 ? moduleDir : path.join(moduleDir, ...modMount)
    if (rootWord === "self") {
      // `use self::{…}` names THIS module, whose file is the edge's own file. The claim would be
      // circular (it would confirm itself), so it is refused rather than counted.
      if (eff.length < 2) return null
      const stem = path.join(mountBase, ...eff.slice(1))
      return [`${stem}.rs`, path.join(stem, "mod.rs")]
    }
    if (modMount.length > 0) {
      if (eff.length < 2) return null
      const base = path.join(moduleDir, ...modMount.slice(0, -1))
      const stem = path.join(base, ...eff.slice(1))
      return [`${stem}.rs`, path.join(stem, "mod.rs")]
    }
    // `super`: the parent module's directory for a child, or the parent module's OWN file when
    // the path is the bare word `super` (`use super::{…}` — a group of the parent's items).
    const base = isModRs ? path.dirname(dir) : dir
    if (eff.length === 1) return [`${base}.rs`, path.join(base, "mod.rs")]
    const stem = path.join(base, ...eff.slice(1))
    return [`${stem}.rs`, path.join(stem, "mod.rs")]
  }
  if (rootWord === "std" || rootWord === "core" || rootWord === "alloc") return null
  // A WORKSPACE-MEMBER CRATE ROOT. The workspace is discovered from the importing file, and its
  // member map is cached per workspace directory, so one index run reads each manifest once.
  const libFile = rustWorkspaceCrates(filePath, projectRoot).get(rootWord)
  if (libFile === undefined) return null
  // THE LOCAL-MODULE AMBIGUITY. `use foo::x` can name a module of THIS crate as well as the crate
  // `foo`; the claim may only be written when the local reading cannot be the dependency.
  const localBase = rustCrateSourceRoot(filePath, projectRoot)
  const localStem = path.join(localBase, rootWord)
  if (isFile(localStem + ".rs") || isFile(path.join(localStem, "mod.rs"))) return null
  if (parts.length === 1) return [libFile]
  const crateSrc = path.dirname(libFile)
  const stem = path.join(crateSrc, ...parts.slice(1))
  return [`${stem}.rs`, path.join(stem, "mod.rs")]
}

/**
 * WORKSPACE-MEMBER MODULE NAME -> ITS LIBRARY ROOT FILE, for the workspace the importing file
 * belongs to; cached per workspace directory.
 *
 * THE WORKSPACE IS FOUND FROM THE FILE, not from the project root: repositories here put the
 * workspace at the root (cargo, ripgrep, r-air), under a subdirectory (`hasura-engine/v3`), or not
 * at all (a single crate such as `Grace/sdk/rust/grace-sdk`). The nearest ancestor manifest that
 * declares `[workspace]` is the workspace root; if there is none, the file's own crate is the whole
 * set. Members come from that manifest's `members` list (globs expanded by one directory level per
 * `*`), and the root package itself is a member whenever the root manifest has `[package]`.
 *
 * A member's library root is its `[lib] path` when declared and `<dir>/src/lib.rs` otherwise; a
 * member with no library root (a binary-only crate) cannot be imported by name and is absent from
 * the map, which refuses the claim rather than guessing.
 */
/**
 * THE NAMESPACE CLAIM (`languageNamespace`, `NAMESPACE_CLAIM_KEY` in script/m14/incoming-rule.ts).
 *
 * An import path rooted at one of Rust's SYSTEM crates — `std`, `core`, `alloc` — names a module
 * that ships with every toolchain and in NO project's source tree. The arbiter verifies the claim
 * against a LIST THE ANALYZER DECLARES (not the project's declaration table), so:
 *   - a path under a declared root is `externalVerified`;
 *   - a path NOT under a declared root is `externalRefuted`, i.e. `extFAIL` — the claim cannot
 *     shelter anything it did not name;
 *   - it can never refute a name the project declares (the internal resolution wins first).
 *
 * PRE-REGISTERED FALSIFIER, pre-registered before the arbiter half landed: **any `extFAIL` on
 * the rows this reaches REFUTES this emission rule.** The roots are exactly the three system crates;
 * adding a fourth name to this list without a measurement is the laundering this claim exists to
 * prevent. The `::`-separator matcher this needs is Lead-owned (`script/m14/incoming-rule.ts`):
 * without it `std::fs` read as ONE dotted segment and the claim was structurally unreachable.
 *
 * A single-segment target (`std` alone) is refused on purpose: `std` is also a legal project module
 * name, so a root-only claim would be a name claim, not a namespace claim.
 */
const RUST_SYSTEM_NAMESPACES = ["std", "core", "alloc"] as const

/**
 * THE LANGUAGE'S OWN BUILT-IN ATTRIBUTES — a CLOSED list, taken from the Rust reference's
 * "built-in attributes" chapter, never from the corpus.
 *
 * WHAT READS IT. Two emitters, and they must read ONE list:
 *   · the `decorates` emitter, which splits `builtin_directive` from `applied_callable_candidate`
 *     (`metadata.attributeKind`) — this set was an inline literal there until 2026-11-27;
 *   · the `languageNamespace` claim, which states that a bare attribute name such as `derive` names a
 *     LANGUAGE DIRECTIVE and not a declaration this project publishes.
 * A second copy would be two rules, and the claim's list is the one that has to be right — so the
 * classifier and the claim read the same array, and the array is the reference's vocabulary.
 *
 * WHY THE CLAIM IS ALLOWED TO EXIST (the four properties `NAMESPACE_CLAIM_KEY` requires):
 *   1. REFUTABLE — a root NOT in this list reads `externalRefuted`. The emitter only claims a name
 *      that IS in the list, so a claim can never be a false statement about membership.
 *   2. THE LIST IS PART OF THE CLAIM — it rides the edge as `metadata.languageNamespace`.
 *   3. A DISTINCT CLAIM KIND, `kind: "namespace"`.
 *   4. CROSS-TABBED like every other claim (extOK / extFAIL), and paired with
 *      `languageNamespacePolicy: "strict-absent"` so it can NEVER displace a name-model answer: a
 *      project that declares its own `test` / `derive` / `path` keeps the declaration's resolution
 *      and the claim falls through (`NAME_POLICY`, cpp's pre-committed falsifier).
 * MEASURED 2026-11-27 (422-file stride sample): 839 of 2,353 `decorates` rows name the bare
 * built-in set, and they were the largest unresolved class of that type.
 */
const RUST_BUILTIN_ATTRIBUTES: string[] = [
  "derive", "allow", "deny", "warn", "forbid", "expect", "cfg", "cfg_attr", "inline", "test",
  "repr", "doc", "path", "no_mangle", "export_name", "link_section", "link", "link_name", "cold",
  "deprecated", "must_use", "feature", "macro_use", "macro_export", "should_panic", "ignore",
  "bench", "global_allocator", "windows_sdk", "windows_subsystem", "no_std", "panic_handler",
  "proc_macro", "proc_macro_derive", "proc_macro_attribute", "non_exhaustive", "track_caller",
  "target_feature", "instruction_set", "optimize", "coverage", "diagnostic", "used", "no_builtins",
  "ffi_returns_twice", "crate_type", "crate_name", "recursion_limit", "type_length_limit",
]

/**
 * THE STANDARD LIBRARY PRELUDE — the names every Rust file has in scope WITHOUT a `use` statement
 * (`std::prelude::rust_2021`, which re-exports `v1`: `core::prelude::v1`'s marker/operator traits
 * and `std`'s types, macros and `ToString`/`ToOwned`).
 *
 * WHY A CLOSED LIST IS THE HONEST EVIDENCE HERE. A `references -> Vec` row names a type whose
 * declaration is in NO project (it ships with the toolchain), so no evidence class can point at it,
 * and the mixer's `derive` half (`mixes_in -> Debug`) has the same shape. The two available honest
 * statements are "this name is one the LANGUAGE puts in scope" (this list) and "this name is one
 * this file's own `use` binds" (the `importedName` claim, which wins where it applies). Both are
 * closed: the prelude is a documented, finite list from the Rust reference, not a vocabulary that
 * grows to cover whatever the corpus contains, which is the laundering shape `PACKAGE_SCOPE_CLAIM_KEY`
 * and `NAMESPACE_CLAIM_KEY` were both written to prevent.
 *
 * THE CLAIM IS EMITTED ONLY WITH `languageNamespacePolicy: "strict-absent"`, so a project that
 * declares its own `Vec`, `String`, `Default` or `Debug` keeps its declaration's resolution.
 * MEASURED 2026-11-27 (422-file stride sample): 1,341 `references` rows and 1,147 `mixes_in` rows
 * name a prelude item.
 */
const RUST_PRELUDE_NAMES: string[] = [
  // core::prelude::v1 — marker and operator traits
  "Copy", "Send", "Sized", "Sync", "Unpin", "Drop", "Fn", "FnMut", "FnOnce",
  "drop", "Box", "ToOwned", "Clone", "PartialEq", "PartialOrd", "Eq", "Ord",
  // core::prelude::v1 — conversions, defaults and the iterator traits (all of them re-exported,
  // which is why `impl From<X> for Y` and `for i in it` compile with no `use` line)
  "From", "Into", "AsRef", "AsMut", "Default",
  "Iterator", "IntoIterator", "DoubleEndedIterator", "ExactSizeIterator", "Extend",
  // the 2021-edition additions
  "TryFrom", "TryInto", "FromIterator",
  // std::prelude::v1 — types, functions and re-exported macros
  "String", "ToString", "Vec", "Option", "Result", "Some", "None", "Ok", "Err",
  "assert", "assert_eq", "assert_ne", "debug_assert", "debug_assert_eq", "debug_assert_ne",
  "format", "matches", "panic", "print", "println", "todo", "unimplemented", "unreachable",
  "write", "writeln", "vec", "include", "include_bytes", "include_str", "concat", "env",
  "file", "line", "column", "module_path", "stringify", "cfg",
  // THE SIX THIS LIST WAS MISSING (2026-11-27, RUST-D38). Every one of them is on the Rust reference's
  // `std::prelude` macro list and was absent here, so each site read `unresolved` although the name
  // is the LANGUAGE's: MEASURED 208 rows over the admitted population (`calls` 190, `uses` 18) —
  // `dbg!` 1.32's debug macro, `eprint!`/`eprintln!`, `format_args!` (stable since 1.0) and
  // `option_env!`, plus `compile_error!` (the one the standard build scripts use). A CLOSED LIST may
  // be corrected against the language's own documentation; it may not be grown to cover whatever a
  // corpus happens to contain, which is why the authority is the reference section and not a census.
  "dbg", "eprint", "eprintln", "format_args", "option_env", "compile_error",
  // the derive macros the prelude re-exports (std::prelude carries the DERIVE names)
  "Debug", "Hash", "Default",
]

/** Membership as a Set for the two emitters that ask it per edge. */
const RUST_BUILTIN_ATTRIBUTE_SET = new Set(RUST_BUILTIN_ATTRIBUTES)
const RUST_PRELUDE_NAME_SET = new Set(RUST_PRELUDE_NAMES)

export function rustSystemNamespaceOf(modulePath: string): string | null {
  if (!modulePath.includes("::")) return null
  for (const root of RUST_SYSTEM_NAMESPACES) {
    if (modulePath.startsWith(root + "::")) return root
  }
  return null
}

const RUST_WORKSPACE_CRATES = new Map<string, Map<string, string>>()

/** Per-run stat cache for `isFile` (wave-3, RUST-E-09): a file's claims ask about the same
 *  `src/<name>.rs` path repeatedly (`isLocalModuleRoot`, module file candidates, crate root
 *  probes). The answer cannot change while one index run is parsing a file, and the map is
 *  bounded like the manifest caches. */
const RUST_IS_FILE_CACHE = new Map<string, boolean>()

function isFile(p: string): boolean {
  const hit = RUST_IS_FILE_CACHE.get(p)
  if (hit !== undefined) return hit
  let r = false
  try {
    r = statSync(p).isFile()
  } catch {
    r = false
  }
  if (RUST_IS_FILE_CACHE.size > 8192) RUST_IS_FILE_CACHE.clear()
  RUST_IS_FILE_CACHE.set(p, r)
  return r
}

/**
 * THE CRATE ROOT FILE a `crate::…` path resolves at — `lib.rs` or `main.rs` in the crate source
 * root, or `null` when BOTH are there. Both means the directory holds a library and a binary, and
 * the edge does not say which crate the importing file belongs to; a claim naming the wrong one
 * would be false about the code, so the ambiguity is refused rather than resolved by preference.
 */
function crateRootFileCandidates(base: string): string[] | null {
  const lib = path.join(base, "lib.rs")
  const main = path.join(base, "main.rs")
  const hasLib = isFile(lib)
  const hasMain = isFile(main)
  if (hasLib && hasMain) return null
  if (hasLib) return [lib]
  if (hasMain) return [main]
  return null
}

function readManifest(dir: string): string {
  try {
    return readFileSync(path.join(dir, "Cargo.toml"), "utf8")
  } catch {
    return ""
  }
}

/**
 * ── THE TOML MANIFEST READER: WHY THE REGEXES ARE GONE, AND WHY THIS IS A READER ────────────────
 *
 * The manifest facts below used to be read by FIVE regex literals (a `name = "…"` scan, a `[lib]`
 * section scan, a `path = "…"` scan, a `[workspace]` test and a `members = […]` scan) and the
 * module-file rule carried two more. The owner's DONE definition says RESOLUTION USES NO REGEX and
 * the lane's analyzer had TEN — every one of them a text read standing in for a parse.
 *
 * WHY A READER AND NOT THE SERVED TOML GRAMMAR. The engine can hand a `Tree` to an analyzer only
 * because it loads the parser itself: `src/ast/engine.ts:2000-2002` says it in so many words ("the
 * analyzer is sync and cannot load parsers itself") and solves it for markdown by pre-parsing the
 * embedded trees into `AnalyzeContext` (`sfcScriptTrees` is the same pattern for svelte/vue).
 * `web-tree-sitter` 0.25.9 exposes ONLY `Language.load(): Promise<…>` — no synchronous load — so a
 * per-file analyzer cannot load `wasm/tree-sitter-toml.wasm` itself. Until the engine pre-parses
 * Cargo.toml into the context, this is the TOML read the analyzer can actually run, and it is NOT
 * a re-pattern: it tokenises TOML — sections, dotted keys, basic/literal strings with escapes,
 * multiline strings, arrays, inline tables — and SKIPS every value it does not need structurally,
 * so no value can desynchronise it.
 *
 * AND IT IS PROVED EQUAL TO THE GRAMMAR, NOT ASSERTED: `script/m14/rust-manifest-ast-verify.ts`
 * reads EVERY tracked `Cargo.toml` in the corpus with BOTH this reader and the served
 * `wasm/tree-sitter-toml.wasm` (through the engine's `getParser`, in an async script where that is
 * legal) and exits non-zero on any disagreement. The verifier is the control; this comment is not.
 */
export interface RustManifestFacts {
  hasWorkspace: boolean
  packageName: string | null
  libPath: string | null
  workspaceMembers: string[]
  /**
   * THE CRATE'S DECLARED DEPENDENCIES, as the manifest spells them, from the THREE sections the
   * arbiter's own reader reads (`manifestDependenciesIn`, `script/m14/manifest-reader.ts`):
   * `[dependencies]`, `[dev-dependencies]`, `[build-dependencies]`. A constant: 1.0 (`structural`).
   *
   * WHY THESE THREE AND NOT EVERY SECTION CARGO ACCEPTS. The claim this feeds (`packageScope`) is
   * verified by the arbiter against the checkout's OWN manifest, read by that reader. A dependency
   * named under `[target.'cfg(unix)'.dependencies]` or `[workspace.dependencies]` is real Cargo, but
   * the arbiter's reader does not see it, so a claim citing it comes back UNVERIFIABLE — it would
   * buy nothing and would put a name in the lane's evidence that no check can confirm. Reading the
   * SAME THREE SECTIONS keeps the analyzer's evidence and the arbiter's evidence the same fact, and
   * `script/m14/rust-manifest-ast-verify.ts` proves it against the served TOML grammar.
   */
  dependencies: string[]
}

/**
 * THE THREE DEPENDENCY SECTIONS Cargo defines, spelled as Cargo spells them. ONE list, read by the
 * manifest reader below and exported so the verifier compares the SAME vocabulary.
 */
export const RUST_DEPENDENCY_SECTIONS = ["dependencies", "dev-dependencies", "build-dependencies"] as const

/**
 * WHAT A SECTION HEADER DECLARES, for dependency purposes — and there are THREE shapes, not one:
 *
 *   [dependencies]                              -> byKey: the KEYS of this section are the crates
 *   [dependencies.serde]                        -> name: `serde` (the section IS the dependency)
 *   [target.'cfg(windows)'.dependencies]        -> byKey: a real dependency of the crate, declared
 *                                                  for one target (the platform crates: winapi,
 *                                                  windows-sys, nix, libc)
 *
 * MEASURED 2026-11-27 over the 748 tracked manifests of the admitted population: the by-key form
 * hides TWO shapes the first reader missed, and both cost real `packageScope` claims:
 *
 *   · a DOTTED KEY inside a dependency section (`anyhow.workspace = true`, the spelling every
 *     workspace member uses) declares the dependency `anyhow`; the reader recorded the whole
 *     dotted spelling as a crate name, so `anyhow` was absent and `anyhow.workspace` was a
 *     dependency no manifest has. 248 such lines across 48 manifests, 117 distinct bogus names.
 *   · a dependency declared as a SUB-TABLE (`[dev-dependencies.serde]`) was invisible: 11 sites.
 *   · a `target.…` dependency section was refused BY NAME in the arbiter's reader, so a
 *     `use windows_sys::Win32::Foundation` claim could not be checked (the proposal in
 *     `validation/m14/proposals/rust-manifest-dependency-sections.md` priced this).
 *
 * `[workspace.dependencies]` is REFUSED ON PURPOSE, and the reason is not fastidiousness: that
 * table lists the dependencies of the WORKSPACE'S MEMBERS, not of the crate whose file is being
 * analysed, so claiming it for a member that does not inherit one would be a false statement about
 * the code — the exact failure mode `extFAIL` exists to catch. A member that inherits a dependency
 * writes `dep.workspace = true` in its OWN `[dependencies]`, which the by-key rule reads correctly.
 *
 * RUST-D35 (2026-11-27): the arbiter's own reader (`script/m14/manifest-reader.ts`) was widened in
 * the SAME commit and by the same three shapes, because a claim the check cannot confirm is an
 * `ext?` row that blocks a PASS and a claim it REFUTES is worse. The two readers are held equal by
 * `script/m14/rust-manifest-ast-verify.ts`, whose grammar-side derivation models Cargo's rule from
 * the TOML AST's own `dotted_key` structure rather than mirroring this reader's string handling.
 */
export function rustDependencySectionOf(header: string): { byKey: boolean; name: string | null } {
  const parts = header.split(".").map((p) => p.trim()).filter((p) => p.length > 0)
  if (parts.length === 0 || parts.includes("workspace")) return { byKey: false, name: null }
  for (let i = 0; i < parts.length; i++) {
    if (!(RUST_DEPENDENCY_SECTIONS as readonly string[]).includes(parts[i])) continue
    // EVERYTHING AFTER THE SECTION names the dependency, and everything after THAT is a field of
    // it (`[dependencies.serde] version = "1"`), which is not a dependency name.
    const rest = parts.slice(i + 1)
    return rest.length === 0 ? { byKey: true, name: null } : { byKey: false, name: rest[0] }
  }
  return { byKey: false, name: null }
}

/** The dependency a KEY declares inside a `<dep-section>`: a dotted key's FIRST segment.
 *  `anyhow.workspace = true` declares `anyhow`; `serde = { … }` declares `serde`. */
export function rustDependencyKeyName(key: string): string {
  const cut = key.indexOf(".")
  return cut > 0 ? key.slice(0, cut) : key
}

export function rustManifestFacts(text: string): RustManifestFacts {
  const facts: RustManifestFacts = { hasWorkspace: false, packageName: null, libPath: null, workspaceMembers: [], dependencies: [] }
  const seenDep = new Set<string>()
  const addDependency = (name: string): void => {
    const n = name.trim()
    if (n.length === 0 || seenDep.has(n)) return
    seenDep.add(n)
    facts.dependencies.push(n)
  }
  const n = text.length
  let i = 0
  let section = ""
  const at = (k: number): number => (k >= 0 && k < n ? text.charCodeAt(k) : -1)
  const skipTrivia = (): void => {
    for (;;) {
      while (i < n && (text.charCodeAt(i) === 32 || text.charCodeAt(i) === 9 || text.charCodeAt(i) === 13 || text.charCodeAt(i) === 10)) i++
      if (i < n && text.charCodeAt(i) === 35 /* # */) {
        while (i < n && text.charCodeAt(i) !== 10) i++
        continue
      }
      break
    }
  }
  /** A TOML string: basic `"…"` with escapes, literal `'…'`, and their `"""` / `'''` multiline forms. */
  const parseString = (): string | null => {
    const q = at(i)
    if (q !== 34 && q !== 39) return null
    const triple = at(i + 1) === q && at(i + 2) === q
    i += triple ? 3 : 1
    let out = ""
    while (i < n) {
      const c = text.charCodeAt(i)
      if (triple) {
        if (c === q && at(i + 1) === q && at(i + 2) === q) { i += 3; return out }
      } else if (c === q) {
        i++
        return out
      }
      if (c === 92 /* \ */ && q === 34) {
        const e = at(i + 1)
        if (e === 34) { out += '"'; i += 2; continue }
        if (e === 92) { out += "\\"; i += 2; continue }
        if (e === 110) { out += "\n"; i += 2; continue }
        if (e === 116) { out += "\t"; i += 2; continue }
        if (e === 114) { out += "\r"; i += 2; continue }
        if (e === 98) { out += "\b"; i += 2; continue }
        if (e === 102) { out += "\f"; i += 2; continue }
        if (e === 117 || e === 85) {
          const len = e === 117 ? 4 : 8
          let hex = ""
          i += 2
          for (let k = 0; k < len && i < n; k++, i++) hex += text[i]
          const cp = parseInt(hex, 16)
          if (Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff) out += String.fromCodePoint(cp)
          continue
        }
        // An unknown escape keeps the escaped character rather than dropping the rest of the file.
        if (i + 1 < n) out += text[i + 1]
        i += 2
        continue
      }
      out += text[i]
      i++
    }
    return null
  }
  /** A key, dotted or not: `a.b` reads "a.b". */
  const parseKey = (): string | null => {
    const parts: string[] = []
    for (;;) {
      while (i < n && (text.charCodeAt(i) === 32 || text.charCodeAt(i) === 9)) i++
      const c = at(i)
      let seg = ""
      if (c === 34 || c === 39) {
        const s = parseString()
        if (s === null) return null
        seg = s
      } else {
        const start = i
        while (i < n) {
          const d = text.charCodeAt(i)
          const bare =
            (d >= 48 && d <= 57) || (d >= 65 && d <= 90) || (d >= 97 && d <= 122) || d === 95 || d === 45
          if (!bare) break
          i++
        }
        if (i === start) return null
        seg = text.slice(start, i)
      }
      parts.push(seg)
      while (i < n && (text.charCodeAt(i) === 32 || text.charCodeAt(i) === 9)) i++
      if (at(i) === 46 /* . */) { i++; continue }
      break
    }
    return parts.join(".")
  }
  /** Skip one value structurally: brackets balanced, strings respected, comments ignored. */
  const skipValue = (): void => {
    let depth = 0
    while (i < n) {
      const c = text.charCodeAt(i)
      if (c === 34 || c === 39) { if (parseString() === null) return; continue }
      if (c === 91 || c === 123) { depth++; i++; continue }
      if (c === 93 || c === 125) { if (depth === 0) return; depth--; i++; continue }
      if (depth === 0 && (c === 10 || c === 44)) return
      if (depth === 0 && c === 35) { while (i < n && text.charCodeAt(i) !== 10) i++; return }
      i++
    }
  }
  type Value = { kind: "string"; value: string } | { kind: "array"; items: string[] } | { kind: "other" }
  const parseValue = (): Value => {
    while (i < n && (text.charCodeAt(i) === 32 || text.charCodeAt(i) === 9)) i++
    const c = at(i)
    if (c === 34 || c === 39) {
      const s = parseString()
      return s === null ? { kind: "other" } : { kind: "string", value: s }
    }
    if (c === 91) {
      i++
      const items: string[] = []
      for (;;) {
        skipTrivia()
        if (i >= n) break
        const d = text.charCodeAt(i)
        if (d === 93) { i++; break }
        if (d === 44) { i++; continue }
        if (d === 34 || d === 39) {
          const s = parseString()
          if (s === null) break
          items.push(s)
          continue
        }
        const before = i
        skipValue()
        if (i === before) i++ // never spin on a byte this reader does not understand
      }
      return { kind: "array", items }
    }
    skipValue()
    return { kind: "other" }
  }

  for (;;) {
    skipTrivia()
    if (i >= n) break
    if (text.charCodeAt(i) === 91 /* [ */) {
      i++
      const arrayOfTables = at(i) === 91
      if (arrayOfTables) i++
      const key = parseKey()
      while (i < n && text.charCodeAt(i) !== 93) i++
      if (i < n) i++
      if (arrayOfTables && at(i) === 93) i++
      if (key !== null) {
        section = key
        if (key === "workspace") facts.hasWorkspace = true
        const depSection = rustDependencySectionOf(key)
        if (depSection.name !== null) addDependency(depSection.name)
      }
      continue
    }
    const key = parseKey()
    if (key === null) { i++; continue }
    skipTrivia()
    if (at(i) !== 61 /* = */) continue // a bare key with no value: the next loop reads on
    i++
    const value = parseValue()
    // DOTTED KEYS ARE THE SAME FACT A SECTION STATES: `package.name = "x"` ≡ `[package] name`.
    let effSection = section
    let effKey = key
    if (effSection === "") {
      const dot = key.lastIndexOf(".")
      if (dot > 0) { effSection = key.slice(0, dot); effKey = key.slice(dot + 1) }
    }
    if (effSection === "package" && effKey === "name" && value.kind === "string" && facts.packageName === null) {
      facts.packageName = value.value
    }
    if (effSection === "lib" && effKey === "path" && value.kind === "string" && facts.libPath === null) {
      facts.libPath = value.value
    }
    if (effSection === "workspace" && effKey === "members" && value.kind === "array" && facts.workspaceMembers.length === 0) {
      facts.workspaceMembers = value.items
    }
    // A DEPENDENCY IS A KEY, not a value: `serde = { version = "1", features = ["derive"] }`
    // declares the crate `serde` whatever its value shape is, which is why the whole value is
    // skipped structurally by `parseValue` and only the KEY is recorded here. A DOTTED key
    // (`anyhow.workspace = true`) declares its FIRST segment — see `rustDependencyKeyName`.
    // The section test runs on the EFFECTIVE section, so a top-level dotted spelling
    // (`dependencies.serde = "1"`) and a bracketed one (`[dependencies]`) reach the same rule.
    if (rustDependencySectionOf(effSection).byKey && effKey.length > 0) {
      addDependency(rustDependencyKeyName(effKey))
    }
  }
  return facts
}

/** Manifest facts are per DIRECTORY and immutable during a run; every file of a crate asks the same
 *  question, so the read is cached (bounded, like the workspace map below). */
const RUST_MANIFEST_FACTS = new Map<string, RustManifestFacts>()

function manifestFactsOf(dir: string): RustManifestFacts {
  const cached = RUST_MANIFEST_FACTS.get(dir)
  if (cached !== undefined) return cached
  const facts = rustManifestFacts(readManifest(dir))
  if (RUST_MANIFEST_FACTS.size > 4096) RUST_MANIFEST_FACTS.clear()
  RUST_MANIFEST_FACTS.set(dir, facts)
  return facts
}

/** The module name a manifest declares, or null when it is not a package. Cargo crate names use
 *  `-` where a Rust path uses `_`, so the member map is keyed by the path spelling. */
function manifestPackageName(dir: string): string | null {
  const raw = manifestFactsOf(dir).packageName
  return raw === null ? null : raw.split("-").join("_")
}

/** The library root file a crate directory declares, or null when it has none. */
function manifestLibFile(dir: string): string | null {
  const facts = manifestFactsOf(dir)
  const libFile = facts.libPath !== null ? path.resolve(dir, facts.libPath) : path.join(dir, "src", "lib.rs")
  return isFile(libFile) ? libFile : null
}

/** Expand one `members` pattern relative to the workspace directory (`*` = one directory level). */
function expandMemberPattern(workspaceDir: string, pattern: string): string[] {
  let bases = [workspaceDir]
  for (const seg of pattern.split("/")) {
    if (seg === "*") {
      const next: string[] = []
      for (const base of bases) {
        try {
          for (const e of readdirSync(base, { withFileTypes: true })) {
            if (e.isDirectory() && !e.name.startsWith(".")) next.push(path.join(base, e.name))
          }
        } catch { /* unreadable directory: the pattern contributes nothing */ }
      }
      bases = next
    } else {
      bases = bases.map((base) => path.join(base, seg))
    }
  }
  return bases
}

/** Workspace discovery is per DIRECTORY, cached: every file of a crate asks the same question. */
const RUST_WORKSPACE_DIRS = new Map<string, string | null>()

function findWorkspaceDir(filePath: string, projectRoot: string): string | null {
  const startDir = path.dirname(filePath)
  const cacheKey = `${projectRoot}\u0000${startDir}`
  const cached = RUST_WORKSPACE_DIRS.get(cacheKey)
  if (cached !== undefined) return cached
  const found = findWorkspaceDirUncached(filePath, projectRoot)
  if (RUST_WORKSPACE_DIRS.size > 4096) RUST_WORKSPACE_DIRS.clear()
  RUST_WORKSPACE_DIRS.set(cacheKey, found)
  return found
}

function findWorkspaceDirUncached(filePath: string, projectRoot: string): string | null {
  const stop = path.resolve(projectRoot)
  let dir = path.dirname(filePath)
  let nearestPackageDir: string | null = null
  for (;;) {
    if (isFile(path.join(dir, "Cargo.toml"))) {
      if (nearestPackageDir === null) nearestPackageDir = dir
      // `[workspace]` — the SECTION KEY, not a line that happens to spell it. The old test was a
      // multiline `/^\s*\[workspace\]/m`, i.e. a text search for a line starting with the token.
      if (manifestFactsOf(dir).hasWorkspace) return dir
    }
    const current = path.resolve(dir)
    if (current === stop) break
    const up = path.dirname(dir)
    if (up === dir || !path.resolve(up).startsWith(stop)) break
    dir = up
  }
  return nearestPackageDir
}

/**
 * THE DEPENDENCY NAMES the manifest governing `filePath` declares, in Cargo's spelling (`-` kept)
 * AND the path spelling (`-` -> `_`), because a Rust path writes the underscore form and a manifest
 * usually writes the hyphenated one (`env_logger` vs `env-logger`).
 *
 * THE GOVERNING MANIFEST IS THE NEAREST ANCESTOR `Cargo.toml` — the same rule the arbiter's
 * `manifestResolutionForFile` walks, and the same rule `rustCrateSourceRoot` already uses for the
 * crate root. The read is cached per directory (`manifestFactsOf`), so a crate's hundreds of files
 * ask one question once.
 */
/**
 * THE DEPENDENCY NAMES the manifest governing `filePath` declares, as a MAP from the spelling a Rust
 * PATH writes to the spelling the MANIFEST writes:
 *
 *   `env-logger = "0.10"`   ->  "env_logger" => "env-logger"
 *   `serde = { … }`         ->  "serde"      => "serde"
 *
 * WHY BOTH SPELLINGS ARE NEEDED. A Rust path writes the underscore form (`env_logger::init`) while a
 * manifest usually writes the hyphenated one, and the arbiter's `verifyPackageScopeClaim` compares the
 * claim's `package` against the manifest's own spelling EXACTLY (lowercased). So the claim must carry
 * the MANIFEST's spelling or it comes back UNVERIFIABLE — buying nothing while putting a name in the
 * lane's evidence that no check can confirm. `script/m14/rust-manifest-ast-verify.ts` is the control:
 * it reads every tracked `Cargo.toml` with this reader and with the served TOML grammar.
 *
 * THE GOVERNING MANIFEST IS THE NEAREST ANCESTOR `Cargo.toml` — the same rule the arbiter's
 * `manifestResolutionForFile` walks, and the same rule `rustCrateSourceRoot` already uses for the
 * crate root. The read is cached per directory (`manifestFactsOf`), so a crate's hundreds of files
 * ask one question once. A file with no manifest anywhere above it gets an empty map, which refuses
 * every claim rather than guessing.
 */
function rustCargoDependencyNames(filePath: string, projectRoot: string): Map<string, string> {
  const out = new Map<string, string>()
  const stop = projectRoot.length > 0 ? path.resolve(projectRoot) : null
  let dir = path.dirname(filePath)
  for (;;) {
    if (isFile(path.join(dir, "Cargo.toml"))) {
      for (const dep of manifestFactsOf(dir).dependencies) {
        const under = dep.split("-").join("_")
        if (!out.has(under)) out.set(under, dep)
        if (!out.has(dep)) out.set(dep, dep)
      }
      return out
    }
    const current = path.resolve(dir)
    if (stop !== null && current === stop) break
    const up = path.dirname(dir)
    if (up === dir) break
    if (stop !== null && !path.resolve(up).startsWith(stop)) break
    dir = up
  }
  return out
}

function rustWorkspaceCrates(filePath: string, projectRoot: string): Map<string, string> {
  const workspaceDir = findWorkspaceDir(filePath, projectRoot)
  if (workspaceDir === null) return new Map()
  const cached = RUST_WORKSPACE_CRATES.get(workspaceDir)
  if (cached !== undefined) return cached
  const out = new Map<string, string>()
  const addCrate = (dir: string): void => {
    const name = manifestPackageName(dir)
    if (name === null || out.has(name)) return
    const libFile = manifestLibFile(dir)
    if (libFile !== null) out.set(name, libFile)
  }
  // The root package is a member, and for a single-crate repository it is the ONLY one.
  addCrate(workspaceDir)
  // `members` is the [workspace] array, read as an ARRAY of strings rather than as the quoted
  // tokens inside a bracketed block. Membership — not "any manifest under the project" — is
  // load-bearing: a whole-tree manifest walk found a test-fixture crate named `serde` and would
  // have claimed 11 real `use serde` edges (see the module-file rule above).
  for (const pattern of manifestFactsOf(workspaceDir).workspaceMembers) {
    for (const dir of expandMemberPattern(workspaceDir, pattern)) addCrate(dir)
  }
  if (RUST_WORKSPACE_CRATES.size > 32) RUST_WORKSPACE_CRATES.clear()
  RUST_WORKSPACE_CRATES.set(workspaceDir, out)
  return out
}

/**
 * Confirm ONE of the candidates against the filesystem and return it project-relative, or `null`.
 *
 * The three confirmation clauses are the shared guard's (`src/ast/file-claim.ts`, which every
 * file-claim lane uses): the candidate must exist, be a FILE, carry an admitted extension, and sit
 * under the population's size cap — beyond the cap the gate's admitted list does not hold it, and
 * a claim about it would be REFUTED rather than merely unconfirmed. The candidate arithmetic
 * itself is Rust's and stays here, exactly as `file-claim.ts`'s header says it must.
 */
function confirmModuleFile(candidates: string[], projectRoot: string): string | null {
  const root = path.resolve(projectRoot)
  for (const cand of candidates) {
    const rel = path.relative(root, cand).split(path.sep).join("/")
    if (rel.length === 0 || rel.startsWith("../") || path.isAbsolute(rel)) continue
    if (!rel.toLowerCase().endsWith(".rs")) continue
    try {
      const st = statSync(cand)
      if (!st.isFile() || st.size > FILE_CLAIM_MAX_BYTES) continue
    } catch { continue }
    return rel
  }
  return null
}

// R8 (M60 standing rule, enforced by G1): the family contract is THREE metadata
// keys — `framework` (the deterministic primary pick), `detectedFrameworks`
// (always an array) and `frameworkPatterns` (aligned) — and rust published two
// of them, so every consumer reading `framework` fell through to the engine's
// `"unknown"` default (`framework-corpus.json` shows rust rows with
// `framework: "unknown", status: "default"`). The pick is a FIXED priority
// order over this lane's own markers, not a second detection pass: an
// application framework outranks the runtime it runs on, which outranks the CLI
// parser and the derive-level markers (serde is the weakest signal — it is
// present in nearly every crate). Mirrors java's `pickJavaFramework` and golang's
// `frameworks[0]?.name`, each lane owning its own order.
const RUST_FRAMEWORK_PRIORITY: string[] = [
  "actix_web", "axum", "rocket", "tokio", "clap", "serde", "thiserror", "tracing",
]

// R10 (M60 standing rule): the declared synthetic name for an impl whose
// implemented TYPE has no nominal name — `impl ToPkgId for (T, U)`,
// `impl Index<Match> for [u8]`. The type has no name, but the impl BLOCK is a
// real construct that owns members and carries an `implements` edge, so it
// still needs one; the family already spells this class this way (c's
// `anonymous_struct` / `anonymous_union` / `anonymous_enum`, cpp's
// `anonymous`), and it is DECLARED in the M60 registers rather than left to a
// reader to infer. It is not a placeholder for an unknown state (R7): the
// state is fully known — the block exists and its type is unnamed — and the
// type's own spelling rides `metadata.implementedType`.
const RUST_UNNAMED_IMPL = "anonymous_impl"

/**
 * R7 (M60 standing rule), the SOURCE half: the family spelling for "this
 * FILE/MODULE is the source of the edge".
 *
 * `metadata.fileLevel: true` is the M60/#910 contract for a module-level edge
 * whose source is the importing FILE rather than a symbol, and
 * `parallel-indexer.ts:3481` acts on exactly that flag — it rewrites the row's
 * `source_external` to the project-relative path and keeps the analyzer's own
 * spelling in `metadata.scopeName`, so nothing is discarded. Six lanes publish
 * this edge shape today (c, graphql, nim, php, powershell, zig) and the LSP
 * file-level reader keys on the rewritten column
 * (`src/lsp/graph_request.ts`, `relationship_type IN ('imports','exports')`).
 *
 * It replaces the literal `"global"`, which named no declaration: measured over
 * the 110-file ripgrep corpus it was the source of 100% of `exports` rows (140)
 * and 83% of `imports` rows (503 of 610), and because `global` is not on the
 * store's `SYMBOL_NAME_DENYLIST` the store did not degrade it — it wrote
 * `source_external = "global"`, which no reader can join on.
 */
const RUST_FILE_SOURCE = "(file)"

interface RustContext {
  tree: { rootNode: Node }
  content: string
  filePath: string
  /**
   * THE PROJECT ROOT, when the caller states one (`parallel-indexer.ts` and the incoming gate both
   * pass `{ projectRoot }`; a bare fixture runner does not). Only the `importProjectFile` claim
   * uses it: the claim is checked against the project's admitted file list, so an analyzer with no
   * project root must NOT emit it — an unconfirmed claim is one the arbiter REFUTES, and `extFAIL`
   * is a lane counter, not a rounding error.
   */
  projectRoot: string
  symbols: ASTEngine.UniversalSymbol[]
  imports: ASTEngine.ImportInfo[]
  relationships: ASTEngine.UniversalRelationship[]
  exports: ASTEngine.ExportInfo[]
  metadata: Partial<ASTEngine.FileMetadata>
  emittedUses: Set<string>
  /**
   * R7: edges REFUSED because no declaration owns them, keyed by relationship
   * type. Countable rather than silent — the honesty contract §4 requires a
   * heuristic's share of the graph to be a queryable number, and an omission is
   * the same kind of decision: it is how much of the language this analyzer
   * declines to name.
   */
  unattributed: Map<string, number>
  /** `uses` edges whose source is a token inside an unexpanded macro argument.
   *  Published because the honesty contract §4 requires a heuristic's share of the
   *  graph to be a queryable number rather than a vibe. */
  macroArgumentReads: number
  // M59.A7 (#825): the constructor candidate carries the 1-based line of the
  // node that NAMES the type it constructs — the edge is emitted in a deferred
  // pass (after the symbol table exists), long after the node is in hand.
  pendingInstantiations: Array<{ source: string; target: string; qualified: string; line?: number; bareSpelling?: boolean; callScope?: string[] }>
  // M14 RUST renders: an angle-tag candidate found in a render-macro token_tree,
  // DEFERRED for the same reason pendingInstantiations is. The component test is
  // "does this file DECLARE the tag name?", and a walk cannot answer it while it
  // is still inside the render site — a component declared BELOW its use is in
  // the symbol table only after the walk has passed it. Resolving at the site
  // made emission order-dependent (measured 2026-11-20: `struct Button` before
  // `fn App` emitted renders; after it, did not), which is a coin flip on where
  // the author put the declaration. The candidate carries the 1-based line of the
  // macro invocation and the enclosing scope's name; the deferred pass decides.
  pendingRenders: Array<{ source: string; target: string; macroName: string; line?: number }>
  // startIndex of call_expression / macro_invocation nodes that sit directly
  // inside an await_expression (`.await`). The DFS visits the inner call node
  // anyway, so the await branch must NOT push a second edge — instead it
  // records the node here and the normal call/macro handler attaches the
  // isAwait marker to its single edge (one edge per call site).
  awaitedCalls: Set<number>
  // M14 RUST RESIDUAL — the call edge -> the qualified key its receiver names.
  //
  // `self.m()` and `Self::m()` are the two receiver forms whose type Rust fixes at
  // PARSE time: `self` IS the enclosing impl type and `Self` is that type's keyword
  // alias. Every other receiver form (`self.repository.find()`, `x.y.z()`) is an
  // arbitrary expression the grammar carries no type for, so it stays on the bare
  // leaf — see `validation/m14/verification/RUST-STATE.md` §6 (the residual report
  // lives there; `RUST-FIX.md` was cited for years without ever existing on disk).
  //
  // The candidate is recorded HERE, at the call site, and APPLIED in
  // `publishQualifiedCallTargets` after the walk, because the test that makes the
  // binding safe — "does this file DECLARE `T::m`?" — cannot be answered while the
  // walk is still inside the first method of the impl (`fn a(&self) { self.b() }`
  // precedes `fn b`).
  qualifiedCallCandidates?: Map<ASTEngine.UniversalRelationship, string>
  /**
   * THE SCOPE-BOUND `use` EVIDENCE — `metadata.importedName`'s evidence and the `importedBinding`
   * claim's, built BEFORE the walk so a read written above its `use` is claimed as well.
   *
   * KEYED BY SCOPE, not by file, because Rust's `use` binds in the MODULE that writes it: a file-scope
   * `use` (key `""`) is not in scope inside `mod inner { … }` — that module needs `use super::…` — and
   * a function-local `use` binds only inside that function. A file-wide map would claim names the
   * language does not bind there, which is a false statement rather than a useful one.
   */
  useBindings: Map<string, Map<string, string>>
  /** Function-local `use` bindings, keyed by enclosing function startIndex (review 2026-12-26). */
  fnUseBindings: Map<number, Map<string, string>>
  /** Edge keys already emitted for `decorates`/`mixes_in`, so a repeated attribute on one
   *  declaration does not publish duplicate rows (review 2026-12-26, RUST-B-11). */
  emittedAttrEdges: Set<string>
  /**
   * RUST-D45 — the TYPE the source WRITES for a local binding, keyed by the binding's enclosing
   * `function_item` startIndex and then by the binding's name. `null` is a CONFLICT record (the
   * name is bound twice with different or unknown types inside one body), and a conflict refuses.
   */
  localReceiverTypes: Map<number, Map<string, string | null>>
  /** File-visible VALUE owners, set so the call-shadow check can tell whether an identifier
   *  initializer names a file function (callable) or a plain value (not callable) — RUST-W5-R-03. */
  valueOwners?: Map<string, Set<string>>
  /** Review 2026-12-27 (RUST-E-12): the SAME-FILE field types — `Type -> fieldName -> written leaf type`
   *  for struct/union field_declarations. Every step is an annotation written in this file, which is
   *  what lets `self.field.m()` and `x.field.m()` resolve the receiver member. */
  receiverFieldTypes: Map<string, Map<string, string>>
  /** Struct/type names declared more than once in the file (different modules) — the field-type
   *  map is keyed by leaf and cannot distinguish them, so those names are not recorded (wave-3). */
  typeNameAmbiguous: Set<string>
  /** Written types of module/file-scope `const`/`static` items (RUST-W4-R-06): `static X: Foo;`
   *  then `X.m()` — the same parse-time annotation D45 accepts for params/lets. Keyed by name;
   *  a duplicate name with a different type is dropped (null), never guessed. */
  namedItemReceiverTypes: Map<string, string | null>
  /**
   * THE GOVERNING MANIFEST'S DEPENDENCIES — path spelling -> manifest spelling (`rustCargoDependencyNames`).
   * The evidence for `metadata.packageScope`, empty when this file has no governing manifest, which
   * refuses every such claim rather than guessing.
   */
  cargoDependencyNames: Map<string, string>
  /** Workspace-member crate names (path spelling): a crate of THIS PROJECT, never an external package. */
  internalCrateNames: Set<string>
  /** The crate source root this file belongs to — the base a top-level local module is looked up in. */
  crateSourceRoot: string
}

export class RealRustAnalyzer implements ASTEngine.LanguageAnalyzer {
  // RSD3: per-file set of symbol ids already handed out, so impl blocks and
  // other same-(owner,name) declarations never share an id (struct Foo + two
  // `impl Foo` blocks previously produced THREE symbols all id "Foo"; 2,852
  // duplicates across cargo+ripgrep). Reset per analyze() call.
  private usedIds = new Set<string>()

  /**
   * M59.A7 (#825): the 1-based line of a syntax node, or `undefined` when the
   * node is absent. Never 0 — a site that cannot be named is OMITTED from the
   * edge (the #820 rule), so a reader can tell "no line" from "line 1".
   */
  private nodeLine(node: Node | null | undefined): number | undefined {
    if (!node || !node.startPosition || typeof node.startPosition.row !== "number") return undefined
    return node.startPosition.row + 1
  }

  /**
   * R7, the SYMBOL-level half: the name of the declaration that owns an edge, or
   * `null` when there is none.
   *
   * The old expression at six call sites was `parent?.name || "global"`, and the
   * fallback was the literal the rule exists to forbid: over the 110-file ripgrep
   * corpus it put `global` into 1,169 edge endpoints. Measured causes, by the
   * enclosing node at the edge's own line (`script/incoming-rust/rust-r7-origin.ts`):
   *
   *   443 `imports`  file-scope `use_declaration`      -> no enclosing declaration
   *   350 `calls`    file-scope `macro_invocation` body -> no enclosing declaration
   *   140 `exports`  a `pub` item, whose OWN name is the target
   *   108 `uses`     a `const` initializer             -> the const declares it
   *   60  `imports`  a `use` inside a function body    -> no enclosing declaration
   *   16  `calls`    a `const` initializer
   *   36  `uses`     file-scope `macro_invocation` body
   *
   * Two of those have a real owner and are fixed by handing the const/static
   * symbol back to the walk. Three genuinely have none, and for those the rule's
   * own words govern: "When a fallback has nothing truthful to say the honest
   * state is ABSENCE, not the string 'unknown'". So the caller OMITS the edge and
   * records the omission in `metadata.unattributedEdges`, which is what makes the
   * loss countable rather than invisible.
   */
  private edgeSource(parent: ASTEngine.UniversalSymbol | null): string | null {
    const n = parent?.name
    return n && n.length > 0 ? n : null
  }

  /** Record one refused edge and return `null`, for `const s = this.edgeSource(p); if (!s) return`. */
  private noOwner(ctx: RustContext, type: string): null {
    ctx.unattributed.set(type, (ctx.unattributed.get(type) ?? 0) + 1)
    return null
  }

  public analyze(
    rootNode: Node,
    content: string,
    filePath: string,
    context?: ASTEngine.AnalyzeContext,
  ): Omit<ASTEngine.ParseResult, "language" | "metadata"> & { metadata?: Partial<ASTEngine.FileMetadata> } {
    const ctx: RustContext = {
      tree: { rootNode },
      content,
      filePath,
      // Absent for a per-file-only caller (the fixture runner calls `analyze` with no context):
      // the file claim is then not emitted at all, which is the safe answer, never a guess.
      projectRoot: typeof context?.projectRoot === "string" ? context.projectRoot : "",
      symbols: [],
      imports: [],
      relationships: [],
      exports: [],
      metadata: {
        language: "rust",
        // R8 (M60 standing rule): the family contract's three keys, ALL
        // declared here. `framework` is the deterministic primary pick and its
        // VALUE is assigned after the walk (below), because detection happens
        // in the attribute handler as the tree is traversed — but the key is
        // part of what this analyzer publishes, so it is declared at
        // construction exactly as the compliant lanes (java's
        // `pickJavaFramework`, go's `frameworks[0]?.name`) declare theirs.
        framework: undefined,
        detectedFrameworks: [],
        frameworkPatterns: [],
      },
      emittedUses: new Set<string>(),
      unattributed: new Map<string, number>(),
      macroArgumentReads: 0,
      pendingInstantiations: [],
      pendingRenders: [],
      awaitedCalls: new Set<number>(),
      // THE CLAIM EVIDENCE (2026-11-27). Built before the walk because a read may be written above
      // the `use` that binds it, and a manifest is a fact about the file's DIRECTORY rather than
      // about its contents. Both are empty when the caller states no project root / the file has no
      // governing manifest, and every claim built on them is then refused — absence, never a guess.
      useBindings: new Map<string, Map<string, string>>(),
      fnUseBindings: new Map<number, Map<string, string>>(),
      receiverFieldTypes: new Map<string, Map<string, string>>(),
      namedItemReceiverTypes: new Map<string, string | null>(),
      typeNameAmbiguous: ((): Set<string> => {
        const seen = new Map<string, number>()
        const walkAmb = (n: Node): void => {
          if (n.type === "struct_item" || n.type === "enum_item" || n.type === "union_item") {
            const nm = n.childForFieldName?.("name") ?? n.namedChild(0)
            const t = nm ? String(nm.text) : ""
            if (t) seen.set(t, (seen.get(t) ?? 0) + 1)
          }
          for (let i = 0; i < n.namedChildCount; i++) { const c = n.namedChild(i); if (c) walkAmb(c) }
        }
        walkAmb(rootNode)
        return new Set([...seen.entries()].filter(([, c]) => c > 1).map(([k]) => k))
      })(),
      emittedAttrEdges: new Set<string>(),
      localReceiverTypes: new Map<number, Map<string, string | null>>(),
      cargoDependencyNames: new Map<string, string>(),
      internalCrateNames: new Set<string>(),
      crateSourceRoot: "",
    }
    if (ctx.projectRoot.length > 0 && path.isAbsolute(filePath)) {
      ctx.cargoDependencyNames = rustCargoDependencyNames(filePath, ctx.projectRoot)
      for (const crate of rustWorkspaceCrates(filePath, ctx.projectRoot).keys()) ctx.internalCrateNames.add(crate)
      ctx.crateSourceRoot = rustCrateSourceRoot(filePath, ctx.projectRoot)
    }
    this.collectUseBindings(rootNode, ctx.useBindings, ctx.fnUseBindings)
    this.usedIds = new Set<string>()

    // R1 (rust review): order-independent resolution sets (CGD26 class):
    // file-visible VALUE names mapped to their owners ("" = file scope),
    // plus use-imported leaves (file-wide visibility). Built BEFORE the
    // main walk so reads before declarations still resolve.
    const valueOwners = new Map<string, Set<string>>()
    this.collectValueOwners(rootNode, valueOwners)
    ctx.valueOwners = valueOwners

    // R1: per-function bound-name sets (flow-insensitive, C-family
    // contract). Residuals (documented): use-before-decl and cross-arm
    // reads, lambda params applied function-wide, UPPERCASE locals read
    // as path-pattern uses.
    // Review 2026-12-26 (RUST-A-06): a `use` binds in the MODULE that writes it (plus its
    // descendants), never file-wide — the resolvability test consults the scope-keyed
    // `ctx.useBindings` map rather than a flat leaf set.
    const useBound = (node: Node, name: string): boolean => this.useBoundInScope(ctx, node, name)
    // Review 2026-12-27 (RUST-E-13, perf): both per-function passes used to walk the whole tree
    // themselves just to find the `function_item` list. Collect it ONCE here and pass it to both.
    const functionItems = this.collectFunctionItems(rootNode)
    const fnBindings = this.collectFunctionBindings(rootNode, valueOwners, useBound, functionItems)

    // RUST-D45: per-function RECEIVER TYPES written in source. A local binding's type is not
    // inferred here — it is the annotation the source spells (`fn f(x: &Foo)`, `let y: Bar = ..`),
    // which is the same kind of parse-time fact `self`/`Self` already are.
    const localReceiverTypes = this.collectLocalReceiverTypes(rootNode, functionItems)
    ctx.localReceiverTypes = localReceiverTypes

    // THE BARE TUPLE-CONSTRUCTOR RULE (fixture `bare-tuple-constructor`, post-RUST-D30 contract):
    // a bare PascalCase CALL is a construction only when this file declares a TUPLE-shape struct of
    // that name AND the declaration is VISIBLE where the call is written (Rust scopes the local item
    // to its own module and its descendants; the prelude's `Ok` is what a sibling module sees).
    const tupleShapeScopes = ((): Map<string, string[][]> => {
      const out = new Map<string, string[][]>()
      const walkShapes = (n: any, scopePath: string[]): void => {
        if (!n) return
        if (n.type === "mod_item") {
          const nm = n.childForFieldName?.("name") ?? n.namedChild(0)
          const childPath = [...scopePath, nm ? String(nm.text) : ""]
          for (let i = 0; i < n.namedChildCount; i++) { const c = n.namedChild(i); if (c && c.type === "declaration_list") walkShapes(c, childPath) }
          return
        }
        if (n.type === "struct_item") {
          let tupleShape = false
          for (let i = 0; i < n.namedChildCount; i++) { const c = n.namedChild(i); if (c && c.type === "ordered_field_declaration_list") tupleShape = true }
          if (tupleShape) {
            const nm = n.childForFieldName?.("name") ?? n.namedChild(0)
            if (nm) { const list = out.get(String(nm.text)) ?? []; list.push(scopePath); out.set(String(nm.text), list) }
          }
        }
        for (let i = 0; i < n.namedChildCount; i++) walkShapes(n.namedChild(i), scopePath)
      }
      walkShapes(rootNode, [])
      return out
    })()
    const scopePrefixOf = (outer: string[], inner: string[]): boolean => {
      if (outer.length > inner.length) return false
      for (let i = 0; i < outer.length; i++) if (outer[i] !== inner[i]) return false
      return true
    }
    const bareTupleCtorVisible = (name: string, callScope: string[]): boolean => {
      for (const declScope of tupleShapeScopes.get(name) ?? []) if (scopePrefixOf(declScope, callScope)) return true
      return false
    }

    if (rootNode.hasError) {
      const errStack: Node[] = [rootNode]
      while (errStack.length > 0) {
        const n = errStack.pop()!
        if (n.type === "ERROR" || n.isMissing) {
          if (!ctx.metadata.errors) ctx.metadata.errors = []
          ctx.metadata.errors.push({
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
    }

    const stack: { node: Node; parent: ASTEngine.UniversalSymbol | null }[] = [{ node: rootNode, parent: null }]

    while (stack.length > 0) {
      const popped = stack.pop()
      if (!popped) continue

      const { node, parent } = popped
      let currentParent = parent

      if (node.type === "struct_item" || node.type === "union_item") {
        // union_item (pub union Pixel { .. }) is structurally identical to
        // struct_item (name field + field_declaration_list) and is a real
        // declaration site — previously unhandled, so Rust unions emitted
        // NO symbol (completeness gap found 2026-08-28).
        currentParent = this.handleStruct(node, ctx, parent) ?? parent
      } else if (node.type === "trait_item") {
        currentParent = this.handleTrait(node, ctx, parent) ?? parent
      } else if (node.type === "impl_item") {
        currentParent = this.handleImpl(node, ctx, parent) ?? parent
      } else if (node.type === "function_item" || node.type === "function_signature_item") {
        currentParent = this.handleFunction(node, ctx, parent) ?? parent
      } else if (node.type === "enum_item") {
        currentParent = this.handleEnum(node, ctx, parent) ?? parent
      } else if (node.type === "const_item" || node.type === "static_item") {
        // R7: a `const`/`static` DECLARES a name, and its initializer is code that
        // runs under that name. The walk used to discard the symbol here, so every
        // read inside the initializer fell through to the `global` fallback: 108
        // `uses` rows in ONE ripgrep file (`crates/core/flags/defs.rs:47-`,` the
        // `FLAGS` array of `&dyn Flag` bindings) and 21 `calls` rows across three
        // files. `let_declaration` stays out of it on purpose -- M11.11's closure
        // boundary: a local binding declares nothing outside its body, so it must
        // not become an owner for the walk either.
        currentParent = this.handleVariable(node, ctx, parent) ?? parent
      } else if (node.type === "let_declaration") {
        this.handleVariable(node, ctx, parent)
      } else if (node.type === "use_declaration") {
        this.handleUseDeclaration(node, ctx, parent)
      } else if (node.type === "macro_definition") {
        this.handleMacro(node, ctx, parent)
      } else if (node.type === "mod_item") {
        currentParent = this.handleMod(node, ctx, parent) ?? parent
      } else if (node.type === "attribute_item") {
        this.handleAttribute(node, ctx)
      } else if (node.type === "inner_attribute_item") {
        // AN INNER ATTRIBUTE (`#![allow(…)]`) DECORATES THE MODULE ITSELF, and the module is not a
        // declaration this file can name — there is no following declaration sibling, and the
        // file-scope source is not an item symbol. The relation is REFUSED AND COUNTED rather than
        // silently dropped: the owner's rule is that an omission must be countable, and the census
        // measures 202 inner attribute sites over the 2,532-file population. Previously this node
        // type had NO handler at all, so all 202 were invisible (the rust lane's D1).
        this.noOwner(ctx, "decorates:inner_attribute")
      } else if (node.type === "call_expression") {
        this.handleCallExpression(node, ctx, parent, fnBindings)
      } else if (node.type === "field_expression") {
        // obj.field or self.field → Uses (family contract: field access is a
        // USES edge, never paired with references; when the field expression
        // is the function of a call (`self.items.push`), the call_expression
        // branch already emits the `calls` edge — one edge per pair).
        const field = node.childForFieldName("field")
        const value = node.childForFieldName("value")
        // RSD5 write-gate (2026-09-05, cargo census): a field on the LEFT of
        // `self.x = v` (assignment_expression) or `self.x += v`
        // (compound_assignment_expr) is a WRITE, not a read — the family
        // contract (csharp/ruby/cpp waves) emits `uses` only for reads.
        // Pure writes leaked bogus uses; read-modify-write keeps its edge via
        // the RHS occurrence. (web-tree-sitter returns fresh wrappers, so
        // compare by exact source span, never object identity.)
        const par = node.parent
        let isAssignLhs = false
        if (par && (par.type === "assignment_expression" || par.type === "compound_assignment_expr")) {
          const left = par.namedChild(0)
          if (left && left.startIndex === node.startIndex && left.endIndex === node.endIndex) isAssignLhs = true
        }
        // field_identifier only — tuple indexing (`tuple.0`) parses as a
        // field_expression with an integer_literal field; numeric indices are
        // not symbols and must not produce uses edges.
        if (
          !isAssignLhs &&
          field &&
          field.type === "field_identifier" &&
          field.text.trim() &&
          !this.isCallCalleeOf(node)
        ) {
          // R7: no enclosing declaration names this read (a field access in a
          // file-scope macro-invocation body). Absence, counted in
          // metadata.unattributedEdges — not the literal "global". The walk
          // CONTINUES either way: this is a guard on the PUSH, not on the
          // traversal, so a nested field expression below still gets its own edge.
          const source = this.edgeSource(parent)
          if (!source) {
            this.noOwner(ctx, "uses:field_expression")
          } else if (!ctx.emittedUses.has(`${source}::uses::${this.canonicalIdent(field.text)}`)) {
            const fieldName = this.canonicalIdent(field.text)
            ctx.emittedUses.add(`${source}::uses::${fieldName}`)
            ctx.relationships.push({
              source,
              target: fieldName,
              type: ASTEngine.RelationshipType.Uses,
              confidence: 0.9,
              // M59.A7 (#825): the FIELD identifier's line, not the receiver's —
              // a `field_expression` starts at its value.
              ...(this.nodeLine(field) ? { line_number: this.nodeLine(field)! } : {}),
              metadata: { relationshipType: "field_access", accessedFrom: value?.text },
            })
          }
        }
      } else if (node.type === "struct_expression") {
        // User { id, name } — struct literal construction → instantiates.
        // Enum-variant literals (MatchStrategy::Suffix { … }) carry a
        // scoped_type_identifier name field; the TARGET is the variant LEAF
        // (Suffix), matching the oracle's lastSegment and the family
        // leaf-target contract (#419-B instantiates pin). D2: a `Self`
        // literal constructs the enclosing impl type.
        const typeNode = node.childForFieldName("name") || node.namedChild(0)
        if (typeNode && (typeNode.type === "type_identifier" || typeNode.type === "scoped_type_identifier")) {
          // R10/R7: an unresolvable `Self` (an impl whose implemented type has
          // no nominal name) is ABSENCE — `?? leaf` kept the raw literal
          // "Self" and emitted `instantiates -> "Self"`, a name no symbol has.
          let leaf: string | null = this.stripGenerics(typeNode.text).split("::").filter(Boolean).pop() ?? typeNode.text
          if (leaf === "Self") leaf = this.enclosingImplType(node)
          const source = leaf ? this.edgeSource(parent) : null
          if (leaf && source) {
            ctx.relationships.push({
              source,
              target: leaf,
              type: ASTEngine.RelationshipType.Instantiates,
              confidence: 0.8,
              // M59.A7 (#825): the constructed TYPE's own line.
              ...(this.nodeLine(typeNode) ? { line_number: this.nodeLine(typeNode)! } : {}),
              metadata: {
                relationshipType: "struct_literal",
                isConstructor: true,
                // THE RESOLUTION CLAIM for a struct literal. `Foo { .. }` whose `Foo` this file IMPORTS
                // is a name the file's own `use` binds (`use crate::config::Config;` then `Config { .. }`),
                // and a path-shaped literal (`ext::Foo { .. }`) names the crate it comes from. Without
                // this the site published an edge whose only terminal state was "nothing here" — the
                // measured 480 unresolved rows of the cap-400 arm, the largest unresolved class after
                // `calls`.
                ...this.resolutionClaimFor(
                  leaf,
                  typeNode.type === "scoped_type_identifier" ? typeNode.text : null,
                  ctx,
                  typeNode,
                  { allowImportedName: true },
                ),
              },
            })
          } else if (leaf) {
            this.noOwner(ctx, "instantiates")
          }
        }
      } else if (node.type === "macro_invocation") {
        this.handleMacroInvocation(node, ctx, parent)
      } else if (node.type === "enum_variant") {
        const variantName = this.extractIdentifier(node, "name")
        if (variantName && parent && parent.kind === ASTEngine.SymbolKind.Enum) {
          const sym = this.createSymbol(variantName, ASTEngine.SymbolKind.EnumMember, node, parent)
          // RUST-W4-S-02 (wave 4): a variant has no visibility modifier of its own — it is as
          // visible as its enum (`pub enum Status { Active }` made `Active` private).
          sym.visibility = parent.visibility ?? "private"
          ctx.symbols.push(sym)
          // Review 2026-12-26 (RUST-A-11): a variant's payload fields are members of the ENUM
          // (`E::Named { field }` / `E::Tuple(0)`), same rule as a struct's fields. The named form
          // is a field_declaration_list; the tuple form is an ordered_field_declaration_list whose
          // positions get the `0`, `1` names Rust uses.
          for (let i = 0; i < node.namedChildCount; i++) {
            const c = node.namedChild(i)
            if (c && c.type === "field_declaration_list") {
              for (let j = 0; j < c.namedChildCount; j++) {
                const fd = c.namedChild(j)
                if (fd && fd.type === "field_declaration") {
                  const fn2 = this.extractIdentifier(fd, "name")
                  if (fn2) {
                    const fs = this.createSymbol(fn2, ASTEngine.SymbolKind.Property, fd, sym, { type: "field" })
                    fs.visibility = this.visibilityOf(fd)
                    ctx.symbols.push(fs)
                  }
                }
              }
            } else if (c && c.type === "ordered_field_declaration_list") {
              let pos = 0
              let pendingVisibility: Node | null = null
              for (let j = 0; j < c.namedChildCount; j++) {
                const f = c.namedChild(j)
                if (f && f.type === "visibility_modifier") { pendingVisibility = f; continue }
                // Skip the per-field attribute (`#[from]`) exactly as the struct field loop does:
                // an attribute is not a positional field (review 2026-12-26; the first-pass loop
                // emitted an extra field named `1` for a one-field attributed variant).
                if (!f || f.type === "comment" || f.type === "line_comment" || f.type === "block_comment" || f.type === "attribute_item") continue
                const fs = this.createSymbol(`${pos}`, ASTEngine.SymbolKind.Property, f, sym, { type: "field", tupleIndex: pos })
                fs.visibility = pendingVisibility ? visibilitySpelling(String(pendingVisibility.text)) : "private"
                pendingVisibility = null
                ctx.symbols.push(fs)
                pos++
              }
            }
          }
        }
      // 'type_alias_declaration' does not exist in this grammar - aliases
      // are type_item nodes (grammar audit). Trait-level associated types
      // (type Item; inside a trait body) are associated_type nodes — a real
      // declaration site that previously emitted NO symbol (completeness
      // gap found 2026-08-28); impl-level `type Item = u32` stays type_item.
      } else if (node.type === "type_item" || node.type === "associated_type") {
        const name = this.extractIdentifier(node, "name")
        if (name) {
          const sym = this.createSymbol(name, ASTEngine.SymbolKind.Type, node, parent, { type: "type_alias" })
          this.applyItemSurface(sym, node)
          ctx.symbols.push(sym)
          // TASK-41 / §21.19 NAMED DEFECT: a top-level `pub type Alias = T;` is a declaration,
          // is public, and IS importable (`use crate::Alias;`), but this branch never joined the
          // publication surface — the struct/enum/trait/fn/mod/const/static handlers all push
          // ctx.exports under the same D3 gate, so `pub type TomlLockfileMetadata` had a type_alias
          // symbol and NO exports row (falsifier: cargo-util-schemas/lockfile.rs:44; ~30 rows per
          // 300-file cargo sample, measured in the D4 residual classification). Same gate as
          // `handleEnum`: `isUnrestrictedPublic` and file scope only — a type alias inside an impl or
          // trait is a member (contains), and a nested one is imported through its module.
          if (this.isUnrestrictedPublic(node) && !parent) {
            ctx.exports.push({
              name,
              type: ASTEngine.SymbolKind.Type,
              range: sym.range,
              isType: true,
            })
          }
        }
      } else if (node.type === "closure_expression") {
        // Anonymous closures have generated names (closure_68_23) and are
        // function-local execution artifacts, not declaration sites. Skip them
        // as symbols — call sites are captured via call_expression.
      } else if (node.type === "extern_crate_declaration") {
        const name = this.extractIdentifier(node, "name")
        if (name) {
          // W1: `endPosition.row + 1` is one past the last line when the node ends at the START
          // of the row after its final token — which is exactly what a whole-document node does in
          // a file whose last line is terminated. A symbol ending at the start of line L does not
          // occupy L, so the end is clamped by one. Measured: every such file stored its `module`
          // symbol as `1-<line_count + 1>`, breaking the invariant `line_end <= file.line_count`.
          const endRow = node.endPosition.row + 1
          const endsAtLineStart = node.endPosition.column === 0 && endRow > 1
          const endLine = endsAtLineStart ? endRow - 1 : endRow
          ctx.imports.push({
            module: name,
            items: ["*"],
            range: {
              startLine: node.startPosition.row + 1, startColumn: node.startPosition.column + 1,
              endLine, endColumn: node.endPosition.column + 1,
              startIndex: node.startIndex, endIndex: node.endIndex,
            },
            metadata: { rustSpecific: true, externalCrate: true },
          })
        }
      } else if (node.type === "unsafe_block") {
        if (!ctx.metadata.patterns) ctx.metadata.patterns = []
        if (ctx.metadata.patterns.indexOf("Unsafe Code") === -1) ctx.metadata.patterns.push("Unsafe Code")
      } else if (node.type === "await_expression") {
        // The DFS descends into the awaited inner node anyway, so a raw edge
        // here would DUPLICATE the call site (probe-confirmed 2026-08-28:
        // `do_connect(host, port).await` emitted BOTH a full-text raw edge
        // and the leaf-qualified call edge). Record the inner node and let
        // handleCallExpression / handleMacroInvocation attach isAwait to the
        // single canonical edge.
        const inner = node.namedChild(0)
        if (inner && (inner.type === "call_expression" || inner.type === "macro_invocation")) {
          ctx.awaitedCalls.add(inner.startIndex)
        }
      } else if (
        node.type === "if_expression" ||
        node.type === "while_expression" || node.type === "loop_expression" ||
        node.type === "for_expression"
      ) {
        // T1 family contract. DEAD literals removed: 'if_let_expression'/
        // 'while_let_expression' do not exist in this grammar - `if let`
        // parses as a plain if_expression (verified live).
        if (!ctx.metadata.cyclomaticComplexity) ctx.metadata.cyclomaticComplexity = 1
        ctx.metadata.cyclomaticComplexity++
      } else if (node.type === "match_arm") {
        // match arms are the Rust analogue of switch cases (per-case family
        // granularity)
        if (!ctx.metadata.cyclomaticComplexity) ctx.metadata.cyclomaticComplexity = 1
        ctx.metadata.cyclomaticComplexity++
      } else if (node.type === "binary_expression") {
        const op = node.childForFieldName("operator")?.text
        if (op === "&&" || op === "||") {
          if (!ctx.metadata.cyclomaticComplexity) ctx.metadata.cyclomaticComplexity = 1
          ctx.metadata.cyclomaticComplexity++
        }
      } else if (node.type === "try_expression") {
        if (!ctx.metadata.patterns) ctx.metadata.patterns = []
        if (ctx.metadata.patterns.indexOf("Error Propagation (?)") === -1) ctx.metadata.patterns.push("Error Propagation (?)")
      } else if (node.type === "where_clause") {
        // R8 (rust review): a bare-identifier bound that names one of the
        // enclosing generic parameters (`where T: Clone`) is locally bound,
        // not a file-type reference. Real path bounds (`String: PartialEq`,
        // fixture-pinned) still emit.
        //
        // R15 (rust review #798, cargo full extent) — two holes in this rule's
        // own words ("the enclosing generic params"), both measured:
        //   1. `function_signature_item` — a TRAIT method declaration, which has
        //      no body — was missing from the item list, so the climb skipped
        //      the signature and stopped at the trait, whose `type_parameters`
        //      are the TRAIT's. A where clause on a method signature therefore
        //      never saw the method's own parameters: `fn try_borrow_with<F,
        //      E>(...) where F: FnOnce() -> ...;` emitted `references -> F`
        //      for exactly the locally-bound name the rule excludes inside a
        //      `function_item` (cargo: once.rs, paths.rs, package_id_spec.rs).
        //   2. The climb took the FIRST enclosing item and stopped, so a bound
        //      naming an OUTER parameter (`impl<N, E> Graph<N, E>` with
        //      `where N: Borrow<Q>` on a method) was read as a file type. The
        //      whole chain is walked now: every enclosing generic item binds.
        const genericParams = new Set<string>()
        let gcur: Node | null = node.parent
        while (gcur) {
          if (
            gcur.type === "function_item" || gcur.type === "function_signature_item" ||
            gcur.type === "trait_item" ||
            gcur.type === "struct_item" || gcur.type === "enum_item" ||
            gcur.type === "type_item" || gcur.type === "impl_item"
          ) {
            const tp = gcur.childForFieldName("type_parameters")
            if (tp) {
              const pw: Node[] = [tp]
              while (pw.length > 0) {
                const m = pw.pop()!
                if (m.type === "type_identifier" || m.type === "identifier") genericParams.add(m.text)
                for (let k = 0; k < m.namedChildCount; k++) {
                  const c = m.namedChild(k)
                  if (c) pw.push(c)
                }
              }
            }
          }
          gcur = gcur.parent
        }
        // R15: the bounded side contributes its type NAME(S), never raw text:
        //   `where T::Err: Display`                published `T::Err`
        //   `where <T as FromStr>::Err: Display`   published `<T as FromStr>::Err`
        //   `where anyhow::Error: From<E>`         published the MODULE `anyhow`
        // — targets no consumer can resolve, the name-surface class the c/cpp
        // #924 round closed: a target is the deepest NAME segment, a path
        // prefix is not a type dependency, and a LIFETIME (`where 'a: 's`)
        // is not a symbol at all, so that predicate contributes nothing.
        // `String: PartialEq` (the fixture pin) is untouched — its left side IS
        // one name. This is the same rule the declared-type pass applies by
        // construction (it reads only `type_identifier` leaves).
        const boundNames = (n: Node | null): Node[] => {
          if (!n) return []
          // A scoped path names one type: the `name` field is the leaf
          // (`anyhow::Error` -> Error, `T::Err` -> Err, `<T as X>::Err` -> Err).
          if (n.type === "scoped_type_identifier" || n.type === "scoped_identifier" || n.type === "qualified_type") {
            const nm = n.childForFieldName("name")
            if (nm) return [nm]
            const last = n.namedChild(n.namedChildCount - 1)
            return last && (last.type === "type_identifier" || last.type === "identifier") ? [last] : []
          }
          const out: Node[] = []
          const w: Node[] = [n]
          while (w.length > 0) {
            const m = w.pop()!
            // Lifetimes are not types: `'a` and its inner identifier
            // contribute nothing (`&'a N` must yield N alone).
            if (m.type === "lifetime") continue
            if (m.type === "type_identifier") out.push(m)
            for (let k = m.namedChildCount - 1; k >= 0; k--) {
              const ch = m.namedChild(k)
              if (ch) w.push(ch)
            }
          }
          return out
        }
        for (let i = 0; i < node.namedChildCount; i++) {
          const c = node.namedChild(i)
          if (!c || c.type !== "where_predicate") continue
          const left = c.namedChild(0)
          // RUST-D44 (2026-11-27): `trait Needs where Self: Marker` IS
          // `trait Needs: Marker` — the where clause is an alternative spelling of
          // the SUPERTRAIT list, and the language states the same fact. It published
          // no `extends` at all (only the `Self` references refusal below), so a
          // supertrait written this way existed nowhere in the graph. Only the trait's
          // OWN where clause counts: on a method inside a trait, `Self` is that
          // method's subject, not a supertrait declaration. MEASURED 1 site on the
          // admitted population (fixture-pinned both ways).
          const traitOwner = node.parent && node.parent.type === "trait_item" ? node.parent : null
          if (traitOwner && left && left.text === "Self") {
            const traitName = traitOwner.childForFieldName("name")?.text
            const bounds = c.namedChild(1)
            if (traitName && bounds && bounds.type === "trait_bounds") {
              for (let j = 0; j < bounds.namedChildCount; j++) {
                const b = bounds.namedChild(j)
                if (!b) continue
                if (b.type !== "type_identifier" && b.type !== "scoped_type_identifier" && b.type !== "generic_type") continue
                const boundTarget = this.extractTraitName(b)
                if (!boundTarget) continue
                ctx.relationships.push({
                  source: traitName,
                  target: boundTarget,
                  type: ASTEngine.RelationshipType.Extends,
                  confidence: 1.0,
                  // M59.A7 (#825): the supertrait's own line in the predicate.
                  ...(this.nodeLine(b) ? { line_number: this.nodeLine(b)! } : {}),
                  metadata: {
                    rustSpecific: true,
                    traitBound: true,
                    whereSupertrait: true,
                    ...this.resolutionClaimFor(boundTarget, this.writtenTypePathOf(b), ctx, b, {
                      allowImportedName: true,
                      allowPrelude: true,
                    }),
                  },
                })
              }
            }
          }
          for (const leaf of boundNames(left)) {
            if (!leaf.text || genericParams.has(leaf.text)) continue
            // `Self` IS A KEYWORD, NOT A NAME (R10 / RUST-D37, 2026-11-27). A predicate `where Self: Bound`
            // — inside an `impl` or a trait — published `references -> Self`, a target no symbol in
            // any project can ever have: the same class the surface gate convicts for `&mut Foo` and
            // `global`. MEASURED 10 rows over the admitted population. `Self` is the enclosing impl
            // type (D2's rule for the declared-type surface), so it resolves to THAT name; in a trait
            // body there is no impl type, and the honest state is ABSENCE, counted.
            let subject = leaf.text
            if (subject === "Self") {
              const implType = this.enclosingImplType(leaf)
              if (implType === null) { this.noOwner(ctx, "references:keyword_bound_subject"); continue }
              subject = implType
            }
            if (subject === "self" || subject === "crate" || subject === "super") {
              this.noOwner(ctx, "references:keyword_bound_subject")
              continue
            }
            const boundSource = this.edgeSource(parent)
            if (!boundSource) { this.noOwner(ctx, "references"); continue }
            ctx.relationships.push({
              source: boundSource,
              target: subject,
              type: ASTEngine.RelationshipType.References,
              // M59.A7 (#825): the bound's own line.
              ...(this.nodeLine(leaf) ? { line_number: this.nodeLine(leaf)! } : {}),
              metadata: {
                rustSpecific: true,
                whereBound: true,
                ...this.resolutionClaimFor(subject, subject === leaf.text ? this.writtenTypePathOf(leaf) : null, ctx, leaf, {
                  allowImportedName: true,
                  allowPrelude: true,
                }),
              },
            })
          }
          // Review 2026-12-27 (RUST-E-02): a where predicate's RIGHT-HAND SIDE names the trait(s)
          // the subject is bounded by — and the branch above only read the SUBJECT, so
          // `fn f<T>(t: T) where T: MyTrait {}` published NO `references -> MyTrait` while the
          // equivalent `<T: MyTrait>` did through the generic-bound pass. Same rule as
          // `trait Foo: Bar`'s bound list: every named type in the bound is a dependency of the
          // declaring item (leaf target, own line, same claims). The bound's own generic arguments
          // are dependencies too (`A + B<C>` -> A, B, C).
          const whereBounds = c.namedChild(1)
          if (whereBounds && whereBounds.type === "trait_bounds") {
            const boundSource = this.edgeSource(parent)
            for (let j = 0; j < whereBounds.namedChildCount; j++) {
              const b = whereBounds.namedChild(j)
              if (!b) continue
              // A bound is any type-shaped node: a bare trait, a generic (`B<C>`), a scoped path,
              // or a function type (`FnMut(u8) -> bool` — one of the prelude's OWN traits, and the
              // shape where a where-bound was still lost after item bounds were accepted).
              if (b.type === "lifetime") continue
              // Bounds on a `Self` subject inside a TRAIT are the supertrait list handled above
              // (extends), not a type reference.
              if (traitOwner && left && left.text === "Self") continue
              const leaves: Node[] = []
              {
                const w: Node[] = [b]
                while (w.length > 0) {
                  const m = w.pop()!
                  if (m.type === "lifetime") continue
                  if (m === b && (m.type === "scoped_type_identifier")) {
                    const nm = m.childForFieldName("name") ?? m.namedChild(m.namedChildCount - 1)
                    if (nm) leaves.push(nm)
                  } else if (m.type === "type_identifier") {
                    leaves.push(m)
                  }
                  for (let k = m.namedChildCount - 1; k >= 0; k--) {
                    const ch = m.namedChild(k)
                    if (ch) w.push(ch)
                  }
                }
              }
              for (const leaf of leaves) {
                if (!leaf.text || genericParams.has(leaf.text)) continue
                if (leaf.text === "Self" || leaf.text === "self" || leaf.text === "crate" || leaf.text === "super") continue
                if (!boundSource) { this.noOwner(ctx, "references"); continue }
                const leafCanon = this.canonicalIdent(leaf.text)
                ctx.relationships.push({
                  source: boundSource,
                  target: leafCanon,
                  type: ASTEngine.RelationshipType.References,
                  ...(this.nodeLine(leaf) ? { line_number: this.nodeLine(leaf)! } : {}),
                  metadata: {
                    rustSpecific: true,
                    whereBound: true,
                    whereTraitBound: true,
                    ...this.resolutionClaimFor(leaf.text, this.writtenTypePathOf(leaf), ctx, leaf, {
                      allowImportedName: true,
                      allowPrelude: true,
                    }),
                  },
                })
              }
            }
          }
        }
      } else if (node.type === "lifetime") {
        if (!ctx.metadata.patterns) ctx.metadata.patterns = []
        if (ctx.metadata.patterns.indexOf("Explicit Lifetimes") === -1) ctx.metadata.patterns.push("Explicit Lifetimes")
      } else if (node.type === "scoped_type_identifier") {
        const name = node.childForFieldName("name") || node.namedChild(node.namedChildCount - 1)
        if (name) {
          const n = name.text
          if (["Send", "Sync", "Sized", "Unpin", "UnwindSafe", "RefUnwindSafe"].includes(n)) {
            if (!ctx.metadata.patterns) ctx.metadata.patterns = []
            if (ctx.metadata.patterns.indexOf("Auto Traits") === -1) ctx.metadata.patterns.push("Auto Traits")
          }
        }
      } else if (node.type === "use_as_clause" || node.type === "scoped_use_list") {
        // Re-exports: pub use foo as bar
        if (this.isPublic(node.parent || node) && node.parent?.type === "use_declaration") {
          if (!ctx.metadata.patterns) ctx.metadata.patterns = []
          if (ctx.metadata.patterns.indexOf("Re-exports") === -1) ctx.metadata.patterns.push("Re-exports")
        }
      } else if (node.type === "identifier") {
        this.handleIdentifierRead(node, ctx, parent, valueOwners, fnBindings)
      }

      for (let i = node.namedChildCount - 1; i >= 0; i--) {
        const child = node.namedChild(i)
        if (child) {
          stack.push({ node: child, parent: currentParent })
        }
      }
    }

    // Add Contains (REAL container ownership only; imports stay in the
    // imports array — Java-family contract, no dangling `references root`)
    // RUST-W4-R-13 (wave 4): dedupe by (source, target) — an inherent `impl S { fn r }` plus a
    // trait `impl T for S { fn r }` (or two trait impls with the same method name) published two
    // identical `contains S -> r` rows. `contains` is keyed by NAME, so the pair is the identity.
    const emittedContains = new Set<string>()
    for (const s of ctx.symbols) {
      const _owner = s.ownerName || s.scope
      if (!_owner) continue
      // A MEMBER WHOSE NAME IS ITS OWNER'S IS NOT A CONTAINMENT EDGE (2026-11-27). The family's
      // `contains` is keyed by NAME, so `enum Packages { Packages(Vec<Package>) }` and
      // `enum InvalidChecksum { … }` with a same-named variant published `contains Packages ->
      // Packages`: the row is indistinguishable from a CYCLE, and it collides with the model's own
      // reading (a container cannot contain itself). MEASURED by `verify-rust-ontology-residual.ts`
      // over the whole 2,532-file population: exactly 3 rows, all of this shape, and the lane's
      // contains oracle already refuses `from === target`. Refused AND COUNTED rather than dropped
      // silently, the way every other omission in this file is.
      if (_owner === s.name) { this.noOwner(ctx, "contains:self_named_member"); continue }
      const containsKey = `${_owner}::${s.name}`
      if (emittedContains.has(containsKey)) continue
      emittedContains.add(containsKey)
      ctx.relationships.push({
        source: _owner,
        target: s.name,
        type: ASTEngine.RelationshipType.Contains,
        confidence: 1.0,
        // M59.A7 (#825): the member's own declaration line.
        ...(s.range?.startLine ? { line_number: s.range.startLine } : {}),
        metadata: {},
      })
    }

    // #383 payload attach: qualified_calls were attached DIRECTLY to the
    // enclosing symbol during the walk (RSD1/RSD2 fix: the old name-keyed
    // qcByFunction map merged every same-named function/method across types
    // and modules into ONE payload, and a whole-file `!metadata.errors` guard
    // wiped payloads from every function in files with ANY parse error).
    for (const sym of ctx.symbols) {
      if (sym.qualified_calls && sym.qualified_calls.length > 0) {
        sym.qualified_calls = [...new Set(sym.qualified_calls)]
      }
    }

    // Deferred instantiation resolution: emit only constructions whose TYPE
    // is declared in this file. Everything else (std/foreign crates) was
    // unresolvable noise.
    {
      const inFile = new Set<string>()
      for (const sym of ctx.symbols) {
        if (
          sym.kind === ASTEngine.SymbolKind.Struct || sym.kind === ASTEngine.SymbolKind.Enum ||
          sym.kind === ASTEngine.SymbolKind.Type || sym.kind === ASTEngine.SymbolKind.Impl
        ) inFile.add(sym.name)
      }
      for (const cand of ctx.pendingInstantiations) {
        if (!inFile.has(cand.target)) continue
        // POST-RUST-D30 (fixture `bare-tuple-constructor`): a bare single-segment callee IS a
        // construction when this file declares a TUPLE-shape struct of that name that is VISIBLE at
        // the call site (module scoping decides; the prelude owns the spelling elsewhere). A bare
        // callee with no visible in-file tuple shape stays dropped — the old blanket ban survives
        // exactly where it was right.
        if (cand.bareSpelling && !bareTupleCtorVisible(cand.target, cand.callScope ?? [])) continue
        ctx.relationships.push({
          source: cand.source,
          target: cand.target,
          fromSymbol: cand.source,
          toSymbol: cand.qualified,
          type: ASTEngine.RelationshipType.Instantiates,
          confidence: 0.8,
          // M59.A7 (#825): recorded at the call site (the type that names the
          // construction), carried through the deferred resolution pass.
          ...(cand.line ? { line_number: cand.line } : {}),
          metadata: { isConstructor: true },
        })
      }

      // M14 RUST renders — THE DEFERRED COMPONENT TEST (2026-11-20).
      //
      // A candidate is published only when the tag names a symbol THIS FILE declares,
      // and that test is now made after the walk (see pendingRenders). Resolving it at
      // the site was order-dependent: a component declared BELOW its use was invisible
      // to `ctx.symbols` at the moment the render macro was walked, so
      // `fn App() { view!{ <Button/> } }` + `struct Button;` emitted NOTHING while
      // `struct Button;` + `fn App() { ... }` emitted a row. Same program, same
      // meaning, different output depending on declaration order — the coin flip the
      // deferred pass removes. A tag with no same-file declaration is still refused
      // and counted, so the impostor class stays visible.
      const declaredNames = new Set<string>()
      for (const s of ctx.symbols) declaredNames.add(s.name)
      for (const cand of ctx.pendingRenders) {
        if (!declaredNames.has(cand.target)) {
          this.noOwner(ctx, "renders:tag_not_a_same_file_symbol")
          continue
        }
        ctx.relationships.push({
          source: cand.source,
          target: cand.target,
          fromSymbol: cand.source,
          toSymbol: cand.target,
          type: ASTEngine.RelationshipType.Renders,
          // The tag identifier and the same-file symbol match are both tree-read — 1.0.
          confidence: 1.0,
          ...(cand.line ? { line_number: cand.line } : {}),
          metadata: {
            renderMacro: cand.macroName,
            isComponentTag: true,
            corpusUnexercised: true,
            rustSpecific: true,
          },
        })
      }
    }

    // File-level complexity field (family contract - was absent; only a
    // cyclomaticComplexity counter existed).
    ctx.metadata.complexity = ctx.metadata.cyclomaticComplexity ?? 1

    // R8: the deterministic primary pick, made HERE rather than in the
    // construction literal because `detectedFrameworks` is filled by the
    // attribute handler as the tree is walked — a pick made at construction
    // time would always read the empty initial array. Absent (not a literal)
    // when nothing was detected, which is the same absence rule R7 enforces on
    // names: `meta.framework` stays undefined and no consumer can match a
    // framework the file does not use.
    ctx.metadata.framework = RUST_FRAMEWORK_PRIORITY.find(
      (fw) => (ctx.metadata.detectedFrameworks ?? []).includes(fw),
    )

    // Declared-type reference graph (R13, rust extreme review — family
    // standard, mirrors go/c/zig; rust had ONLY where-bound references).
    // Parameter types, return types, struct/union field types, enum variant
    // field types, const/static types and type-alias right-hand sides emit
    // `references` to every named type mentioned. Primitives are
    // `primitive_type` nodes (never collected); lifetimes are `lifetime`
    // nodes (never collected); generic parameter LISTS are declarations,
    // not deps (skipped — but a use of a param in a field type still
    // mentions it); where-clauses belong to the R8 branch (skipped here);
    // body-local annotations and turbofish args are execution artifacts
    // (documented boundary). `Self` resolves to the enclosing impl type
    // (D2 rule) and is otherwise skipped — a bare "Self" edge could never
    // resolve to any symbol.
    this.extractRustDeclaredTypeRefs(rootNode, ctx)

    // INCOMING_RUST — the three relationship kinds the lane's own corpus
    // measurement found the language HAS and this analyzer was not reading:
    // `imports`, `exports` and `overrides`. Each is emitted from a construct the
    // analyzer already reads (a `use` declaration, a `pub` item, a trait impl),
    // never from a string the language does not write. See
    // emitRustModuleSurface / emitRustTraitOverrides for the per-edge contract
    // and for what is deliberately refused.
    this.emitRustModuleSurface(rootNode, ctx)
    this.emitRustTraitOverrides(rootNode, ctx)

    // M14 RUST RESIDUAL: the qualifier the CALL side computes is re-spelled onto the target,
    // once the file's own declared member keys exist — see the pass for what it refuses.
    this.publishQualifiedCallTargets(ctx)

    // R7: how much of this file's graph DECLINES to name an owner. Published
    // rather than kept in a log, because the honesty contract §4 requires the
    // heuristic share of a graph to be a queryable number, and an omission is the
    // same class of decision as a low-confidence edge — it is graph this analyzer
    // declines to assert. Absent (not an empty object) when nothing was refused,
    // so a consumer can tell "nothing was refused" from "this analyzer does not
    // measure it".
    if (ctx.macroArgumentReads > 0) {
      ;(ctx.metadata as Record<string, unknown>).macroArgumentReads = ctx.macroArgumentReads
    }
    if (ctx.unattributed.size > 0) {
      ;(ctx.metadata as Record<string, unknown>).unattributedEdges = Object.fromEntries(
        [...ctx.unattributed.entries()].sort((a, b) => a[0].localeCompare(b[0])),
      )
    }

    // #419-D evidence tiers on EVERY edge.
    this.classifyEvidenceTier(ctx.relationships)

    return {
      symbols: ctx.symbols,
      relationships: ctx.relationships,
      imports: ctx.imports,
      exports: ctx.exports,
      metadata: ctx.metadata,
    }
  }

  /** R13: declared-type `references` (see the call site for the contract). */
  private extractRustDeclaredTypeRefs(rootNode: Node, ctx: RustContext): void {
    const emitted = new Set<string>()
    // Generic parameter names of the nearest enclosing generic item (R8's
    // climb): they are LOCALLY BOUND, not dependencies — `fn generic<T>(x:
    // T)` must not emit generic->T (the existing R8 forbid pins exactly
    // this for the where-bound; the param-type mention is the same name).
    //
    // ONLY THE PARAMETER NAMES, and that narrowing is a defect fix (2026-11-27): the set used to be
    // built by collecting EVERY `type_identifier` in the `type_parameters` subtree, which includes the
    // BOUNDS — so `struct Service<T: Repository<u8>>` put `Repository` and `u8` in the "locally bound"
    // set and then REFUSED the very reference the bound states, and a field typed `Display` in a struct
    // bounded `<T: Display>` was refused for the same reason. A parameter's name is its `type_parameter`
    // node's FIRST named child; nothing inside a bound names a parameter.
    const genericParamNamesOf = (holder: Node): Set<string> => {
      const out = new Set<string>()
      const tp = holder.type === "type_parameters" ? holder : holder.childForFieldName("type_parameters")
      if (!tp) return out
      for (let i = 0; i < tp.namedChildCount; i++) {
        const p = tp.namedChild(i)
        if (!p) continue
        if (
          p.type !== "type_parameter" && p.type !== "const_parameter" &&
          p.type !== "lifetime_parameter"
        ) continue
        const nm = p.namedChild(0)
        if (nm && (nm.type === "type_identifier" || nm.type === "identifier")) out.add(nm.text)
      }
      return out
    }
    const genericParamsOf = (item: Node): Set<string> => {
      // THE WHOLE CHAIN, not the first item that has a parameter list. MEASURED 2026-11-27 (the
      // module-and-bounds verifier): `trait Input { fn get_integer<G: Getter<S>>(..) }` published
      // `references get_integer -> S` for SEVEN methods of one hasura trait, because the climb stopped
      // at the FUNCTION (whose only parameter is `G`) and never saw the TRAIT's `S`. `S` is locally
      // bound in that body exactly as `G` is, so the row stated a dependency the declaration does not
      // have. The where-clause branch has climbed the whole chain since R15; this is the same rule
      // applied to the declared-type surface.
      const out = new Set<string>()
      let gcur: Node | null = item
      while (gcur) {
        if (
          gcur.type === "function_item" || gcur.type === "function_signature_item" ||
          gcur.type === "trait_item" ||
          gcur.type === "struct_item" || gcur.type === "enum_item" ||
          gcur.type === "type_item" || gcur.type === "impl_item"
        ) {
          for (const nm of genericParamNamesOf(gcur)) out.add(nm)
        }
        gcur = gcur.parent
      }
      return out
    }
    const push = (source: string | null, leafNode: Node, gparams: Set<string>, extra?: Record<string, unknown>): void => {
      // R7: a declaration with no name owns nothing, and naming its source with a
      // literal is the defect. The omission is counted so the loss is a number.
      if (!source) { this.noOwner(ctx, "references"); return }
      let target = leafNode.text
      if (!target || target === "Self") {
        const resolved = this.enclosingImplType(leafNode)
        if (!resolved) return
        target = resolved
      }
      if (gparams.has(target)) return
      const key = `${source}::references::${target}`
      if (emitted.has(key)) return
      emitted.add(key)
      // THE RESOLUTION CLAIM, from evidence this file holds: the name its own `use` binds, the crate
      // the written path names (a `Cargo.toml` dependency), or the standard-library prelude — the
      // three terminal states a per-file analyzer can honestly state for a TYPE it mentions.
      const refClaim = this.resolutionClaimFor(target, this.writtenTypePathOf(leafNode), ctx, leafNode, {
        allowImportedName: true,
        allowPrelude: true,
      })
      ctx.relationships.push({
        source,
        target,
        type: ASTEngine.RelationshipType.References,
        confidence: 0.9,
        // M59.A7 (#825): the leaf that names the type.
        ...(this.nodeLine(leafNode) ? { line_number: this.nodeLine(leafNode)! } : {}),
        metadata: { relationshipType: "declared_type", ...(extra ?? {}), ...refClaim },
      })
    }
    const collectLeaves = (typeNode: Node | null): Node[] => {
      const out: Node[] = []
      if (!typeNode) return out
      const w: Node[] = [typeNode]
      while (w.length > 0) {
        const m = w.pop()!
        // where-bounds belong to R8; generic parameter lists declare.
        if (m !== typeNode && (m.type === "where_clause" || m.type === "type_parameters")) continue
        if (m.type === "type_identifier") out.push(m)
        for (let i = m.namedChildCount - 1; i >= 0; i--) {
          const c = m.namedChild(i)
          if (c) w.push(c)
        }
      }
      return out
    }
    const walk: Node[] = [rootNode]
    while (walk.length > 0) {
      const n = walk.pop()!
      const t = n.type
      // Macro RULE bodies are templates, not code (same rule as the R1
      // read gate) — never collect type mentions from them.
      if (t === "macro_definition") continue
      if (t === "function_item") {
        // R7: `?? "global"` is replaced by `?? noOwner(...)`, which is null, and
        // `push` refuses a null source. Every one of these node types carries a
        // `name` field in the pinned grammar, so the fallback was unreachable —
        // but an unreachable placeholder is still a placeholder waiting for the
        // grammar to change, and R7 is about the name, not about reachability.
        const src = this.extractIdentifier(n, "name") ?? this.noOwner(ctx, "references")
        const gparams = genericParamsOf(n)
        const params = n.childForFieldName("parameters")
        if (params) {
          for (let i = 0; i < params.namedChildCount; i++) {
            const p = params.namedChild(i)
            if (!p) continue
            if (p.type === "self_parameter") continue
            const ty = p.type === "parameter" ? p.childForFieldName("type") : null
            for (const leaf of collectLeaves(ty)) push(src, leaf, gparams)
          }
        }
        const ret = n.childForFieldName("return_type")
        for (const leaf of collectLeaves(ret)) push(src, leaf, gparams)
      } else if (t === "struct_item" || t === "union_item") {
        const src = this.extractIdentifier(n, "name") ?? this.noOwner(ctx, "references")
        const gparams = genericParamsOf(n)
        // Field types are the non-name direct children of each
        // field_declaration (the name is field_identifier-typed, never
        // collected — only type_identifier leaves resolve).
        const fw: Node[] = [n]
        while (fw.length > 0) {
          const m = fw.pop()!
          if (m !== n && (m.type === "where_clause" || m.type === "type_parameters")) continue
          if (m.type === "field_declaration") {
            for (let i = 0; i < m.namedChildCount; i++) {
              const c = m.namedChild(i)
              if (c && c.type !== "field_identifier" && c.type !== "visibility_modifier" && c.type !== "attribute_item") {
                for (const leaf of collectLeaves(c)) push(src, leaf, gparams)
              }
            }
            continue
          }
          // R14 (rust review #798, ripgrep full extent): a TUPLE struct's
          // field types (`pub struct StandardStream(StandardStreamKind);`,
          // `struct LiteralStrategy(fnv::HashMap<..>);`) were never collected —
          // the named-field path below only walks `field_declaration`, and a
          // tuple struct has none: its fields sit directly in an
          // `ordered_field_declaration_list`, exactly like a tuple ENUM
          // VARIANT's do (that branch already handled them). 13 sites over 10
          // files on ripgrep alone; a tuple field declares a type just as a
          // named one does, so the omission was an extraction gap, not a rule.
          if (m.type === "ordered_field_declaration_list") {
            for (let i = 0; i < m.namedChildCount; i++) {
              const c = m.namedChild(i)
              if (c) for (const leaf of collectLeaves(c)) push(src, leaf, gparams)
            }
            continue
          }
          for (let i = m.namedChildCount - 1; i >= 0; i--) {
            const c = m.namedChild(i)
            if (c) fw.push(c)
          }
        }
      } else if (t === "enum_item") {
        const src = this.extractIdentifier(n, "name") ?? this.noOwner(ctx, "references")
        const gparams = genericParamsOf(n)
        // Struct-variant fields behave like struct fields; tuple-variant
        // fields (`V(Point)`) are bare type children of
        // ordered_field_declaration_list. Variant NAMES are
        // identifier-typed (never collected).
        const ew: Node[] = [n]
        while (ew.length > 0) {
          const m = ew.pop()!
          if (m !== n && (m.type === "where_clause" || m.type === "type_parameters")) continue
          if (m.type === "field_declaration") {
            for (let i = 0; i < m.namedChildCount; i++) {
              const c = m.namedChild(i)
              if (c && c.type !== "field_identifier" && c.type !== "visibility_modifier" && c.type !== "attribute_item") {
                for (const leaf of collectLeaves(c)) push(src, leaf, gparams)
              }
            }
            continue
          }
          if (m.type === "ordered_field_declaration_list") {
            for (let i = 0; i < m.namedChildCount; i++) {
              const c = m.namedChild(i)
              if (c) for (const leaf of collectLeaves(c)) push(src, leaf, gparams)
            }
            continue
          }
          for (let i = m.namedChildCount - 1; i >= 0; i--) {
            const c = m.namedChild(i)
            if (c) ew.push(c)
          }
        }
      } else if (t === "type_item" || t === "associated_type") {
        const src = this.extractIdentifier(n, "name") ?? this.noOwner(ctx, "references")
        const gparams = genericParamsOf(n)
        // The aliased type is the last named child that is not the name
        // itself nor the parameter list (a valueless `type Item;`
        // contributes nothing).
        const nameNode = n.childForFieldName("name") ?? n.namedChild(0)
        for (let i = n.namedChildCount - 1; i >= 0; i--) {
          const c = n.namedChild(i)
          if (!c || c.type === "type_parameters" || c.type === "where_clause") continue
          if (nameNode && c.startIndex === nameNode.startIndex && c.endIndex === nameNode.endIndex) continue
          for (const leaf of collectLeaves(c)) push(src, leaf, gparams)
          break
        }
      } else if (t === "const_item" || t === "static_item") {
        const nm = n.childForFieldName("name")?.text
        if (nm && nm !== "_") {
          const ty = n.childForFieldName("type")
          const gparams = genericParamsOf(n)
          for (const leaf of collectLeaves(ty)) push(nm, leaf, gparams)
        }
      } else if (t === "type_parameter") {
        // ── A GENERIC PARAMETER'S BOUND IS A TYPE DEPENDENCY (added 2026-11-27) ──────────────────
        //
        // `<T: Repository<User>>`, `fn f<I: IntoIterator<Item = u8>>(..)`, `impl<T: Display> Foo<T>` —
        // the bound names a TRAIT the declaration depends on, which is what `references` records. The
        // declared-type pass skipped every `type_parameters` subtree because a parameter LIST declares
        // its own names (so `T` must never become a reference), and that skip took the BOUNDS with it:
        // a bounded parameter contributed nothing at all. MEASURED 2026-11-27 on the 422-file stride
        // sample: 194 `type_parameter` nodes; over the whole population roughly 1,160.
        //
        // The bound's own name is never the parameter itself (Rust forbids `T: T`), so no local-name
        // filter is needed beyond `genericParams`, which is applied by `push`'s caller contract.
        // RUST-D41 (widened 2026-11-28, RUST-D45 follow-up): a bound inside an impl block that
        // names no TYPE of this file — a blanket `impl<T: Copy> Describe for T` or `impl dyn Tr` —
        // is a real dependency, and the block DOES have an identity: the family's declared
        // synthetic container the impl symbol is already published under. Writing it from
        // `anonymous_impl` keeps the parameter out of a source slot (RUST-D41's rule) and keeps the
        // dependency in the graph, which the lane's own oracle (`rust-module-and-bounds.ts`)
        // derives identically. MEASURED 2026-11-28: 4 rows the oracle reported as lost after the
        // first D41 cut, 12 refusals kept for the shapes with no impl above them at all.
        const owner = this.enclosingNamedItem(n) ?? this.enclosingUnnamedImplContainer(n)
        if (owner === null) this.noOwner(ctx, "references:unnameable_impl_source")
        if (owner !== null) {
          const gparams = genericParamsOf(n)
          for (let i = 0; i < n.namedChildCount; i++) {
            const c = n.namedChild(i)
            if (!c || c.type !== "trait_bounds") continue
            for (let j = 0; j < c.namedChildCount; j++) {
              const b = c.namedChild(j)
              if (!b) continue
              if (b.type !== "type_identifier" && b.type !== "scoped_type_identifier" && b.type !== "generic_type") continue
              // EVERY named type in the bound is a dependency: `Repository<User>` depends on the trait
              // AND on its argument, exactly as a declared type does (the same `collectLeaves` rule).
              for (const leaf of collectLeaves(b)) push(owner, leaf, gparams, { genericBound: true })
            }
          }
        }
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) walk.push(c)
      }
    }
  }

  /**
   * INCOMING_RUST — the MODULE SURFACE: `imports` from `use` declarations and
   * `exports` from the `pub` surface.
   *
   * ## Why both, and why they were missing
   *
   * The lane measured 0 `imports` edges and 0 `exports` edges over 110 real
   * `.rs` files of ripgrep through the production entry, and the two are the
   * edges an INBOUND query is made of: "who imports this module" and "what does
   * this module publish". Rust states both explicitly — `use a::b::C;` and
   * `pub fn f` — and this analyzer was already reading both nodes. It recorded
   * them as an `ImportInfo` row and an `ExportInfo` row and stopped there, so
   * `bb_graph`'s file-level reader (`src/lsp/graph_usages.ts` filters
   * `relationship_type IN ('imports','exports')`) could not see either. The
   * information existed; nothing joined on it.
   *
   * The doc's "no references edge (Java-family contract)" rule stays true and is
   * why these are their own KIND: a module path is not a symbol name, and putting
   * `std::io` in a `references` target is the c/#924 defect (a target no
   * declaration can match). `imports` is the family's label for a dependency.
   *
   * ## `imports` — one edge per MODULE PATH
   *
   * Target is the path the `use` writes, verbatim: `std::io`, `crate::flags`,
   * `super::util`, `grep_matcher::Matcher`, `::libc::c_int`. That is a real,
   * stable Rust path — the same string the compiler resolves — not a leaf, not a
   * file name, and not a guess. A brace group's PREFIX is the module
   * (`use std::io::{Read, Write}` → `std::io`) because that is what the group is
   * a use OF; the leaves are bindings, and a binding is the `exports`/`contains`
   * surface of wherever it lives, not a dependency edge.
   *
   * Source is the enclosing inline module, or `global` at file scope — the same
   * convention every other rust edge in this analyzer already uses, so an
   * `imports` row joins with the rest of the file's graph on the same source.
   *
   * ## `exports` — one edge per PUBLISHED NAME
   *
   * Target is a name this file's own symbol table publishes. The gate is
   * `publishedNames.has(name)`, not "the export list is non-empty": an export row
   * whose name is a path prefix (`pub use storage::MemoryStorage` records
   * `storage`) is a PATH and cannot be a target, and `pub use` of a foreign item
   * names something this file does not declare. Those are refused rather than
   * published, which is R7/R10: an unresolvable endpoint is a lie the graph
   * tells. Re-exported ITEM names are published instead, because the item name is
   * what a consumer of this module can actually import.
   *
   * The one pre-existing `exports` edge — an axum/actix route attribute naming a
   * URL — is untouched, and is still not counted here: its target is a route, not
   * a symbol.
   */
  private emitRustModuleSurface(rootNode: Node, ctx: RustContext): void {
    // The M49 export invariant, read from the symbol table rather than restated:
    // an export must be an IMPORTABLE UNIT, so its name must be a symbol no
    // member owns. A method is importable only as `Type::method`, so a `pub`
    // method rides `contains` and never enters this set — which is the same
    // reason the export LIST gate is `!parent` in every handler.
    const importableUnits = new Set<string>()
    for (const s of ctx.symbols) if (s.name && !s.ownerName) importableUnits.add(s.name)
    // `#[macro_export]` puts a macro at the crate ROOT even when declared inside an inline module
    // (review 2026-12-27, RUST-E-03): the symbol's owner is the module, so the owner test above
    // would refuse it. The export flag is the fact.
    for (const s of ctx.symbols) if (s.name && (s.metadata as Record<string, unknown> | undefined)?.macroExport === true) importableUnits.add(s.name)
    /** Distinct keys so a `use` read twice is one dependency, not two. */
    const importRowByKey = new Map<string, ASTEngine.UniversalRelationship>()
    const seenExports = new Set<string>()
    /**
     * Names already in the export LIST. The M49 invariant demands export names
     * be unique — a duplicate cannot identify its provider — and a re-export of
     * a name the file also declares (`pub fn f` plus `pub use self::f`) is two
     * declarations publishing one unit. One row, both facts: the relationship
     * carries `relationshipType: re_export`, the row is the unit.
     */
    const pushedExportNames = new Set(ctx.exports.map((e) => e.name))
    const publishExport = (source: string, name: string, line: number | undefined, kind: string, symbolKind: string, allowForeignName = false): void => {
      // `allowForeignName` is for RE-EXPORTS: `pub use dep::Thing` publishes `Thing` through this
      // module even when this file does not DECLARE it — the name is what a consumer imports through
      // this module, and dropping it made the export surface narrower than the source contract
      // (measured exports divergence 271 truth vs 140 analyzer on ripgrep). A plain pub ITEM still
      // must be a file-scope importable unit.
      if (!name || (!allowForeignName && !importableUnits.has(name))) return
      const key = `${source}::exports::${name}`
      if (seenExports.has(key)) return
      seenExports.add(key)
      // The FILE-SCOPE `use` evidence for this name, if there is any — see the claim below.
      const fileScopeBinding = ctx.useBindings.get("")?.get(name)
      ctx.relationships.push({
        source,
        target: name,
        fromSymbol: source,
        toSymbol: name,
        type: ASTEngine.RelationshipType.Exports,
        confidence: 1.0,
        ...(line ? { line_number: line } : {}),
        metadata: {
          rustSpecific: true,
          relationshipType: kind,
          symbolKind,
          // R7 / M60 #910: an export is published BY the module, so a file-scope
          // export names the FILE as its source. Without this the store wrote
          // `source_external = "global"` and the row was unreachable from the
          // one reader that displays file-level exports.
          ...(source === RUST_FILE_SOURCE ? { fileLevel: true } : {}),
          // A RE-EXPORT (`pub use cargo_util::ProcessBuilder;`) publishes a name this file does not
          // DECLARE but DOES import: the file-scope `use` evidence is what says where the name comes
          // from, and the `importedName` claim is how that statement is checked. Only ever read where
          // the project declares nothing under the name, so a real declaration keeps its answer.
          ...(fileScopeBinding !== undefined
            ? { importedName: { specifier: fileScopeBinding, name } }
            : {}),
        },
      })
    }

    const walk: Node[] = [rootNode]
    while (walk.length > 0) {
      const n = walk.pop()!
      // ── `mod x;` — THE MODULE-FILE DEPENDENCY (2026-11-27) ────────────────────────────────────
      //
      // A file module is a DECLARATION in this file whose body lives in ANOTHER file, so the two
      // files stand in a dependency relation and this is the construct that states it. It is
      // `imports` and not `part_of` because the fleet's own ruling (L-2026-10-21-06) put `mod` out of
      // `part_of`: a module has its own scope and is resolvable as `x::item`, while a `part_of`
      // fragment shares the includer's scope and has no identity (the `include!` case). What is left
      // for `mod` is the honest terminal state the other import rows already use: a FILE claim,
      // statted before it is written, so it can never be refuted.
      //
      // THE FULL POPULATION: MEASURED 2026-11-27 over the admitted 2,532-file population, `mod_item`
      // declarations WITHOUT a body are 1,308 (plus 234 INLINE `mod x { … }`, which are not file
      // dependencies and emit nothing). BEFORE this branch the analyzer published NONE of them: a
      // module file's dependency appeared in the graph only if some other file happened to `use` it.
      if (n.type === "mod_item") {
        let hasBody = false
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (c && c.type === "declaration_list") hasBody = true
        }
        const modName = n.childForFieldName("name")?.text ?? ""
        if (!hasBody && modName.length > 0) {
          const mods = this.enclosingMods(n)
          const modScope = ((): { kind: "file" | "module" | "function"; name: string } => {
            // A `mod x;` inside a function body is legal Rust, and its dependency is still the file's —
            // but the SCOPE it is written in is the function, which is what the edge states (the same
            // three scopes the `use` rows declare).
            let cur: any = n.parent ?? null
            let guard = 0
            while (cur && guard++ < 64) {
              if (cur.type === "function_item") {
                const fnName = cur.childForFieldName?.("name")
                return { kind: "function", name: fnName ? String(fnName.text) : RUST_FILE_SOURCE }
              }
              if (cur.type === "mod_item") {
                const mn = cur.childForFieldName?.("name") ?? cur.namedChild(0)
                return { kind: "module", name: mn ? String(mn.text) : RUST_FILE_SOURCE }
              }
              cur = cur.parent
            }
            return { kind: "file", name: RUST_FILE_SOURCE }
          })()
          const modKey = `${modScope.name}::imports::${modName}`
          if (!importRowByKey.has(modKey)) {
            let modFile: string | null = null
            if (ctx.projectRoot.length > 0 && path.isAbsolute(ctx.filePath)) {
              modFile = confirmModuleFile(
                this.rustModFileCandidates(modName, n, ctx.filePath),
                ctx.projectRoot,
              )
            }
            const modNameNode = n.childForFieldName("name")
            importRowByKey.set(modKey, {
              source: modScope.name,
              target: modName,
              fromSymbol: modScope.name,
              toSymbol: modName,
              type: ASTEngine.RelationshipType.Imports,
              confidence: 1.0,
              ...(this.nodeLine(modNameNode) ? { line_number: this.nodeLine(modNameNode)! } : {}),
              metadata: {
                rustSpecific: true,
                isImport: true,
                importScope: modScope.kind,
                evidenceClass: "import_based",
                relationshipType: "module_declaration",
                modulePath: modName,
                moduleKind: "file_module",
                ...(mods.length > 0 ? { moduleMount: mods.join("::") } : {}),
                ...(modScope.kind === "file" ? { fileLevel: true } : {}),
                ...(modFile !== null ? { importProjectFile: modFile } : {}),
              },
            })
          }
        }
        // An INLINE module is not a file dependency; the walk still descends into it below.
      }
      // ── `extern crate foo;` — THE CRATE DEPENDENCY A `use` DOES NOT STATE (RUST-D34, 2026-11-27) ─
      //
      // The 2015-edition declaration form binds a crate name in the module that writes it, and it
      // is still the only spelling that names a crate with no path at all (`extern crate libc;`,
      // `extern crate alloc;`, the `#[macro_use] extern crate serde_derive;` idiom). The analyzer
      // already recorded an `ImportInfo` row for it and published NO relationship, so the dependency
      // was invisible to every graph reader. MEASURED over the admitted population: 22 sites
      // (Grace's generated SDK declares serde/serde_json/url/reqwest this way), 0 published.
      //
      // The edge is `imports` for the reason the `use` rows are: a crate is a DEPENDENCY, and its
      // honest terminal state is the manifest claim this lane already makes (`packageScope`), never a
      // declaration. It is not `references` (a crate is not a type) and not `part_of` (nothing is
      // spliced). The bound name (`foo`, or the alias of `extern crate foo as f;`) rides
      // `metadata.importedBindings`, exactly as a `use` binding does, because it IS the same fact.
      if (n.type === "extern_crate_declaration") {
        const crateName = n.childForFieldName("name")?.text ?? ""
        if (crateName.length > 0) {
          const scope = ((): { kind: "file" | "module" | "function"; name: string } => {
            let cur: any = n.parent ?? null
            let guard = 0
            while (cur && guard++ < 64) {
              if (cur.type === "function_item") {
                const fnName = cur.childForFieldName?.("name")
                return { kind: "function", name: fnName ? String(fnName.text) : RUST_FILE_SOURCE }
              }
              if (cur.type === "mod_item") {
                const mn = cur.childForFieldName?.("name") ?? cur.namedChild(0)
                return { kind: "module", name: mn ? String(mn.text) : RUST_FILE_SOURCE }
              }
              cur = cur.parent
            }
            return { kind: "file", name: RUST_FILE_SOURCE }
          })()
          const alias = n.childForFieldName("alias")?.text ?? crateName
          const key = `${scope.name}::imports::${crateName}`
          if (!importRowByKey.has(key)) {
            importRowByKey.set(key, {
              source: scope.name,
              target: crateName,
              fromSymbol: scope.name,
              toSymbol: crateName,
              type: ASTEngine.RelationshipType.Imports,
              confidence: 1.0,
              ...(this.nodeLine(n.childForFieldName("name")) ? { line_number: this.nodeLine(n.childForFieldName("name"))! } : {}),
              metadata: {
                rustSpecific: true,
                isImport: true,
                importScope: scope.kind,
                evidenceClass: "import_based",
                relationshipType: "extern_crate",
                modulePath: crateName,
                module: crateName,
                moduleKind: "extern_crate",
                ...(scope.kind === "file" ? { fileLevel: true } : {}),
                items: [alias],
                importedBindings: alias !== "_" ? [alias] : [],
                ...this.resolutionClaimFor(crateName, crateName, ctx, n),
              },
            })
          }
        }
      }
      if (n.type === "use_declaration") {
        // The enclosing inline module, outermost first — the same walk the R1
        // read surface uses, so an `imports` source and a `calls` source agree.
        const mods = this.enclosingMods(n)
        // R7: the importer of a `use` path is the SCOPE that writes it — Rust's own three scopes
        // (RUST-D31, the `use-import-edges` fixture): a function body's `use` is scoped to the
        // FUNCTION, an inline `mod`'s to the MODULE, and only a file-top-level `use` to the file.
        // `"(file)"` is the family's declared spelling for the file scope (the M60/#910 flag
        // `fileLevel: true` tells the store to rewrite it to the project-relative path). Before
        // this, every `use` without an enclosing inline `mod` — INCLUDING every function-local use —
        // was sourced at the file, which contradicted the documented contract and made the
        // differential report one MISSING + one UNEXPLAINED pair per function-scope use.
        const scope = ((): { kind: "file" | "module" | "function"; name: string } => {
          let cur: any = n.parent ?? null
          let guard = 0
          while (cur && guard++ < 64) {
            if (cur.type === "function_item") {
              const fnName = cur.childForFieldName?.("name")
              return { kind: "function", name: fnName ? String(fnName.text) : RUST_FILE_SOURCE }
            }
            if (cur.type === "mod_item") {
              const modName = cur.childForFieldName?.("name") ?? cur.namedChild(0)
              return { kind: "module", name: modName ? String(modName.text) : RUST_FILE_SOURCE }
            }
            cur = cur.parent
          }
          return { kind: "file", name: RUST_FILE_SOURCE }
        })()
        // THE FILE CLAIM KEEPS ITS OWN FILE-SCOPE ARITHMETIC (the verified 7,491 claims are priced on
        // it): the claim is about the PATH's file, which is the same dependency at any scope, so the
        // crate-root candidate selection stays file-scope-based. The SOURCE spelling and the declared
        // scope metadata are the scope facts above; they never feed the claim.
        const atFileScope = mods.length === 0
        const source = scope.name
        const isPublic = this.isUnrestrictedPublic(n)
        // A `pub use` publishes its RE-BINDS; everything else publishes nothing.
        const exportSource = isPublic && atFileScope ? RUST_FILE_SOURCE : null
        // Review 2026-12-26 (RUST-B-05): the dedupe key is the SCOPE IDENTITY, not the bare leaf
        // name — `mod a { use foo::X }` and `fn a() { use foo::Y }` are two scopes and must not
        // merge onto one row. `scope.kind` + the module path (or the function's start offset)
        // distinguishes every enclosing scope a `use` can sit in.
        const scopeId = scope.kind === "function"
            ? `fn:${source}:${((): number => {
                let cur: Node | null = n.parent
                while (cur && cur.type !== "function_item") cur = cur.parent
                return cur ? cur.startIndex : -1
              })()}`
            : scope.kind === "module"
              ? `mod:${mods.join("::")}:${source}`
              : `file:${RUST_FILE_SOURCE}`
        for (const row of this.rustImportRows(n)) {
          const key = `${scopeId}::imports::${row.module}`
          // The names this path makes importable THROUGH this file, recorded
          // whether or not they resolve: a re-export of a foreign item is the
          // fact that this module publishes `Flag`, and dropping it silently is
          // how the export surface lost its re-exports.
          // RUST-W4-R-07 (wave 4): a GLOB re-export (`pub use m::*;`) binds every public name of
          // module `m`. When `m` is an INLINE module of THIS file the names are laid out by the
          // symbol table (ownerName === "m", visibility public), so the glob expands exactly.
          // When `m` is another file (or a crate), the names are not in this file and the glob
          // binds nothing here (the `imports` row still records the dependency). `*` itself is
          // never a re-exported name.
          const reExports: string[] = []
          if (exportSource) {
            if (row.items.includes("*")) {
              const globModule = String(row.module ?? "")
              const inlineLeaf = globModule.split("::").filter((x) => x.length > 0).pop() ?? ""
              if (inlineLeaf.length > 0) {
                for (const sym of ctx.symbols) {
                  if (sym.ownerName === inlineLeaf && sym.name && sym.visibility === "public") reExports.push(sym.name)
                }
              }
            }
            for (const x of row.items) if (x && x !== "*" && x !== "_") reExports.push(x)
          }
          // The PUBLICATION runs before the dependency dedupe, and that ordering
          // is load-bearing. `use crate::flags::Flag;` followed by `pub use
          // crate::flags::Flag;` is ONE dependency read twice, so the second
          // `use` line dedupes onto the first row — and a dedupe placed BEFORE
          // this loop would therefore have skipped the publication entirely,
          // losing every re-export of a path the file already imports. The lane
          // mutant `rust/incoming-exports-unresolvable-target-published` is what
          // found it: widening the unit gate produced no new `exports` row at
          // all, which meant the mutant was measuring a dead branch.
          if (exportSource) {
            for (const item of reExports) {
              publishExport(exportSource, item, row.line, "re_export", "symbol", true)
              if (importableUnits.has(item) && !pushedExportNames.has(item)) {
                pushedExportNames.add(item)
                ctx.exports.push({
                  name: item,
                  type: ASTEngine.SymbolKind.Module,
                  range: {
                    startLine: n.startPosition.row + 1, startColumn: n.startPosition.column + 1,
                    endLine: n.endPosition.row + 1, endColumn: n.endPosition.column + 1,
                    startIndex: n.startIndex, endIndex: n.endIndex,
                  },
                  isType: false,
                })
              }
            }
          }
          const existing = importRowByKey.get(key)
          if (existing) {
            // One dependency per PATH, however many `use` lines read it. A
            // re-export that arrives after a plain import of the same path
            // MERGES onto the row rather than being dropped: `use
            // crate::flags::Flag;` followed by `pub use crate::flags::Flag;` is
            // one dependency and one publication, and a dedupe that kept the
            // first row would have silently lost the second fact.
            if (reExports.length > 0) {
              const md = (existing.metadata ?? {}) as Record<string, unknown>
              md.reExports = [...new Set([...(Array.isArray(md.reExports) ? md.reExports as string[] : []), ...reExports])]
              existing.metadata = md
            }
            // THE BINDINGS MERGE TOO, and this is load-bearing rather than tidy. One module is
            // imported many times in real code — `use serde::Deserialize;` and later
            // `use serde::Serialize;` are ONE dependency (`serde`) read twice — so the dedupe keeps
            // the FIRST row. `metadata.importedBindings` is the evidence the arbiter checks an
            // `importedName` claim against, and a first-row-only list would hold `Deserialize` and
            // not `Serialize`: the claim on `Serialize` then reads REFUTED (bindFAIL, clause 4 — a
            // failure counted against the lane) for a statement that is TRUE. MEASURED on the cap-400
            // arm before this merge: 1,107 refuted `importedName` claims on `calls` alone.
            {
              const md = (existing.metadata ?? {}) as Record<string, unknown>
              const priorItems = Array.isArray(md.items) ? (md.items as string[]) : []
              const priorBinds = Array.isArray(md.importedBindings) ? (md.importedBindings as string[]) : []
              const binds = row.items.filter((x) => !!x && x !== "*" && x !== "_")
              md.items = [...new Set([...priorItems, ...row.items])]
              md.importedBindings = [...new Set([...priorBinds, ...binds])]
              existing.metadata = md
            }
            continue
          }
          // THE FILE CLAIM — `crate::apis` / `self::util` / `super::flags` name a FILE, and the
          // claim says so. Confirmed with `statSync` before it is written: a candidate that does
          // not exist is not claimed at all, so the arbiter can never REFUTE this lane's claim
          // (extFAIL 0). Computed per `use` path, not per binding — `importRowByKey` dedupes the
          // path after this point, so the stat cost is one per distinct module per file.
          const moduleFiles = ctx.projectRoot.length > 0 && path.isAbsolute(ctx.filePath)
            ? rustModuleFileCandidates(row.module, ctx.filePath, ctx.projectRoot, atFileScope, mods)
            : null
          const projectFile = moduleFiles === null ? null : confirmModuleFile(moduleFiles, ctx.projectRoot)
          importRowByKey.set(key, {
            source,
            target: row.module,
            fromSymbol: source,
            toSymbol: row.module,
            type: ASTEngine.RelationshipType.Imports,
            confidence: 1.0,
            ...(row.line ? { line_number: row.line } : {}),
            metadata: {
              rustSpecific: true,
              isImport: true,
              // RUST-D31 declared scope contract (file / module / function) — the fixture pins all three.
              importScope: scope.kind,
              evidenceClass: "import_based",
              relationshipType: "use_import",
              modulePath: row.module,
              // THE SPECIFIER, UNDER THE KEY THE ARBITER PREFERS. `importsByFile` keys its evidence by
              // `metadata.module` when the analyzer publishes one, and falls back to the EDGE TARGET.
              // For Rust the target IS the module path — but the fallback then splits it at the LAST
              // `:`, because that is the `module:item` spelling of most lanes: `crate::util` became
              // specifier `crate:` + item `util`, so an `importedName` claim citing `crate::util`
              // could never find its own evidence and read REFUTED (bindFAIL). MEASURED 2026-11-27 on
              // the cap-400 arm: 2,959 refuted imported-name claims, and one cargo file alone showed
              // 162 of its 185 refuted with the evidence keyed `crate::util:`/`std:`/`self:`.
              module: row.module,
              moduleKind: row.kind,
              // RUST-W3-X-12 (wave 3): the INLINE-MODULE MOUNT of this `use` (`mod a { mod b {
              // use super::util::T; } }` -> "a::b"). `importProjectFile` below already uses the
              // mount for the analyzer's own claim, and storing it on the row lets the
              // cross-language evidence pass resolve `self::`/`super::` against the same mount
              // (without it, a `super::` inside an inline module was resolved from the file's
              // directory and could name the wrong file).
              ...(mods.length > 0 ? { moduleMount: mods.join("::") } : {}),
              // R7 / M60 #910: the source of a FILE-SCOPE dependency is the IMPORTING FILE, and this
              // flag is what makes the store write the project-relative path. It keys on the DECLARED
              // scope, not on "no inline mod": a function-local `use` is sourced at the function, so
              // it must not be rewritten as a file-level edge.
              ...(scope.kind === "file" ? { fileLevel: true } : {}),
              // The names the declaration brings into scope. Carried, not
              // emitted as edges: a binding is not a dependency, and the same
              // binding is re-declared by every file that imports it.
              items: row.items,
              // THE IMPORT-EVIDENCE CHANNEL THE ARBITER READS (`importsByFile`): the local names this
              // declaration binds. `importedName` claims are verified against THIS map (built from the
              // run's own import edges), so a lane that publishes only `items` — which the gate reads
              // for a `module:item` spelling and rust does not use — leaves its own claims with no
              // evidence to check. Alias-aware (`Write as W` binds `W`), wildcards excluded (no name
              // this file can list).
              importedBindings: row.items.filter((x) => !!x && x !== "*" && x !== "_"),
              ...(reExports.length > 0 ? { reExports } : {}),
              // THE ARBITER'S FILE CLAIM (`FILE_CLAIM_KEY` in script/m14/incoming-rule.ts).
              // A project-relative POSIX path the project's own admitted list can CONFIRM; the
              // claim is never written unconfirmed, which is what keeps extFAIL at 0. Not a
              // declaration claim: it says the module this path names is a file this project
              // has, and it is the right terminal state for an import whose declaring file is
              // outside the run's population (the 400-file sample, or a build target).
              ...(projectFile !== null ? { importProjectFile: projectFile } : {}),
              // THE NAMESPACE CLAIM (`NAMESPACE_CLAIM_KEY`), emitted only where the file claim did
              // NOT fire: a path rooted at a system crate names no project file, and before the
              // `::` separator landed in the arbiter's matcher this class was unclaimable. The
              // authority is the analyzer's own declared-root list above, so a root the list does
              // not name reads `externalRefuted` — the pre-registered falsifier is any extFAIL
              // here, which is why the list is three literals and not a pattern.
              ...(projectFile === null && rustSystemNamespaceOf(row.module) !== null
                ? { languageNamespace: [rustSystemNamespaceOf(row.module) as string] }
                : {}),
              // THE PACKAGE-SCOPE CLAIM (`packageScope`), emitted only where NEITHER of the two claims
              // above fired: the path is rooted at a crate this project's own `Cargo.toml` DECLARES, so
              // "this import depends on that dependency" is a fact the checkout can confirm — and a
              // crate the manifest does not name can never be claimed. Measured 2026-11-27 on the
              // cap-400 arm: 311 of 1,830 import rows name a declared dependency (serde, anyhow, tokio,
              // clap …), the largest remaining internal-looking class after the file/namespace claims.
              ...(projectFile === null && rustSystemNamespaceOf(row.module) === null
                ? this.resolutionClaimFor(row.module, row.module, ctx, n)
                : {}),
            },
          })
        }
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) walk.push(c)
      }
    }

    for (const row of importRowByKey.values()) ctx.relationships.push(row)

    // Every export row the collection pass made: `pub fn`, `pub struct`,
    // `pub mod`, `pub const`, `#[macro_export]` — the Rust publication surface,
    // which is what `exports` means in this family. All of them are file scope by
    // construction (`isUnrestrictedPublic(node) && !parent` in every handler), so
    // the source is `global`; the module that owns an export is carried on
    // `metadata.modulePath` for the one case that is not (`pub mod`, which is
    // itself a top-level unit and needs no owner).
    for (const e of ctx.exports) {
      publishExport(RUST_FILE_SOURCE, e.name, e.range?.startLine, "public_item", String(e.type ?? ""))
    }
  }

  /**
   * The `use` declarations of one `use_declaration` node, as
   * (dependency path, bound names, 1-based line, form) rows.
   *
   * Shares no state with `handleUseDeclaration`'s ImportInfo assembly on
   * purpose: that one answers "what does the index store per BINDING" (a row
   * per name, module = the prefix), this one answers "what module does this file
   * DEPEND ON" (a row per PATH, and the leaf is a binding rather than a
   * dependency). The two therefore disagree about `use std::collections::HashMap`
   * — one row there, one dependency here — and they must: a binding is
   * re-declared by every importer, so a binding is not a dependency.
   *
   * A path's LEAF is never the dependency. `use crate::flags::Flag` depends on
   * `crate::flags`; `use serde;` depends on `serde` (a one-segment path is
   * itself the dependency, and it binds its own name).
   */
  private rustImportRows(node: Node): Array<{ module: string; items: string[]; line?: number; kind: string }> {
    const out: Array<{ module: string; items: string[]; line?: number; kind: string }> = []
    /** Full path text of a path-shaped node, verbatim including a leading `::`. */
    const pathOf = (n: Node | null): string | null => {
      if (!n) return null
      if (n.type === "identifier" || n.type === "type_identifier") return n.text
      if (n.type === "crate" || n.type === "super" || n.type === "self") return n.text
      if (n.type === "scoped_identifier") {
        const p = n.childForFieldName("path")
        const name = n.childForFieldName("name") || n.namedChild(n.namedChildCount - 1)
        // A leading `::` has no `path` field at all: `::libc` is a
        // scoped_identifier whose only named child is the name itself.
        if (p) {
          const base = pathOf(p)
          if (base === null) return null
          return `${base}::${name ? name.text : ""}`
        }
        // No `path` field: this node IS the whole path and it may be ABSOLUTE.
        // `::libc` is a scoped_identifier whose only named child is the name, so
        // its own text already carries the leading `::`. Reading the prefix and
        // the name separately and joining them with another `::` produced four
        // colons — a target no path can ever be.
        return `${n.text.startsWith("::") ? "::" : ""}${name ? name.text : ""}`
      }
      return null
    }
    /** `a::b::C` -> dependency `a::b`, binding `C`. `a` -> dependency `a`, binding `a`. */
    const splitLeaf = (full: string): { module: string; item: string } => {
      const parts = full.split("::")
      if (parts.length < 2) return { module: full, item: full }
      const prefix = parts.slice(0, -1).join("::")
      const item = parts[parts.length - 1]
      // R7: a two-segment path rooted at a Rust PATH KEYWORD is the one case
      // where the prefix is not a dependency name. `use super::util;` and
      // `use crate::flags::Flag;` split to `super` and `crate` — and `super`,
      // `crate` and `self` are not crates and not modules, they are RELATIVE
      // ANCHORS. Publishing one as the `imports` target named a keyword no
      // declaration has: 69 rows over 97 ripgrep files (36 `super`, 33 `crate`).
      // The prefix only names a dependency when it has a segment of its own
      // (`a::b` in `a::b::C`, `crate::flags` in `crate::flags::Flag`), so the
      // whole written path is the honest target for the bare-root case.
      if (prefix === "super" || prefix === "crate" || prefix === "self") {
        return { module: full, item }
      }
      return { module: prefix, item }
    }
    /**
     * THE NAMES A PATH BINDS — and `as _` binds NONE. `use std::fmt as _;` imports the item
     * ANONYMOUSLY: the dependency stands and no name enters the scope, so a binding list that
     * records `_` states a name no Rust source can write and no consumer can resolve. MEASURED
     * 2026-11-27 over the admitted population: 132 `use … as _` sites, every one of them publishing
     * `metadata.items: ["_"]` and `metadata.importedBindings: ["_"]` — the evidence channel the
     * arbiter checks an `importedName` claim against, listing a non-name. (RUST-D36.)
     */
    const bindingsOf = (alias: string | null, item: string): string[] => (alias === "_" ? [] : [alias ?? item])
    const pushLeafPath = (full: string | null, alias: string | null, at: Node, kind: string): void => {
      if (!full) return
      const { module, item } = splitLeaf(full)
      if (!module) return
      out.push({ module, items: bindingsOf(alias, item), line: this.nodeLine(at), kind })
    }
    /** The leaves of a `use_list`, plus any NESTED group's own dependency. */
    const groupLeaves = (list: Node | null, base: string): string[] => {
      const items: string[] = []
      if (!list || list.type !== "use_list") return items
      for (let j = 0; j < list.namedChildCount; j++) {
        const leaf = list.namedChild(j)
        if (!leaf || leaf.type === ",") continue
        if (leaf.type === "use_as_clause") {
          const al = leaf.childForFieldName("alias") || leaf.namedChild(leaf.namedChildCount - 1)
          if (al && al.text !== "_") items.push(al.text)
        } else if (leaf.type === "identifier" || leaf.type === "type_identifier") {
          items.push(leaf.text)
        } else if (leaf.type === "self") {
          const last = base.split("::").filter(Boolean).pop()
          if (last) items.push(last)
        } else if (leaf.type === "scoped_identifier") {
          const inner = pathOf(leaf)
          if (inner) {
            const { module, item } = splitLeaf(inner)
            items.push(item)
            // `use std::{env, path::PathBuf}` depends on `std` AND on
            // `std::path`. The inner leaves are bindings; the inner PREFIX is a
            // dependency of its own and was previously invisible.
            if (module && module !== base) {
              out.push({ module: `${base}::${module}`, items: [], line: this.nodeLine(leaf), kind: "nested_group" })
            }
          }
        } else if (leaf.type === "scoped_use_list") {
          const innerBase = pathOf(leaf.namedChild(0))
          if (innerBase) {
            const qualifiedBase = base ? `${base}::${innerBase}` : innerBase
            for (const it of groupLeaves(leaf.namedChild(1), qualifiedBase)) items.push(it)
            out.push({ module: qualifiedBase, items: [], line: this.nodeLine(leaf), kind: "nested_group" })
          }
        }
      }
      return items
    }

    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (!c || c.type === "visibility_modifier" || c.type === "use" || c.type === "crate") continue
      if (c.type === "scoped_use_list") {
        const base = pathOf(c.namedChild(0))
        if (base) out.push({ module: base, items: groupLeaves(c.namedChild(1), base), line: this.nodeLine(c), kind: "group" })
        continue
      }
      if (c.type === "use_list") {
        // A top-level group with NO shared prefix: `use {a::X, b::Y};` is two
        // dependencies, not one path with a comma in it.
        for (let j = 0; j < c.namedChildCount; j++) {
          const leaf = c.namedChild(j)
          if (!leaf || leaf.type === ",") continue
          if (leaf.type === "scoped_use_list") {
            const base = pathOf(leaf.namedChild(0))
            if (base) out.push({ module: base, items: groupLeaves(leaf.namedChild(1), base), line: this.nodeLine(leaf), kind: "top_level_group" })
            continue
          }
          if (leaf.type === "use_as_clause") {
            pushLeafPath(pathOf(leaf.childForFieldName("path") || leaf.namedChild(0)), leaf.childForFieldName("alias")?.text ?? null, leaf, "top_level_group")
            continue
          }
          pushLeafPath(pathOf(leaf), null, leaf, "top_level_group")
        }
        continue
      }
      if (c.type === "use_wildcard") {
        const base = pathOf(c.namedChild(0))
        if (base) out.push({ module: base, items: ["*"], line: this.nodeLine(c), kind: "wildcard" })
        continue
      }
      if (c.type === "use_as_clause") {
        pushLeafPath(pathOf(c.childForFieldName("path") || c.namedChild(0)), c.childForFieldName("alias")?.text ?? null, c, "alias")
        continue
      }
      pushLeafPath(pathOf(c), null, c, "path")
    }
    return out
  }

  /**
   * INCOMING_RUST — `overrides`.
   *
   * ## What the language has, and what it does not
   *
   * Rust has no `override` keyword. Its override is the trait implementation:
   * `impl Display for Foo { fn fmt(&self, …) }` REPLACES `Display::fmt` for the
   * type `Foo`, and the author's writing of both the trait and the method is the
   * assertion — there is nothing to infer. Measured on this lane's corpus
   * (110 ripgrep files): 252 `implements` edges over 44 files, so the construct
   * is not rare, and the previous ruling ("Rust trait impls are captured as
   * `implements`") was a prose justification for a type the language expresses —
   * which is the exact failure the ontology gate was built to catch.
   *
   * What Rust does NOT have is a second declaration replacing a first. A second
   * `impl Foo { }` block RE-OPENS the type; it cannot redefine a method (E0592,
   * duplicate definitions with the same name), so no such edge is derivable and
   * none is emitted. The corpus found 107 such re-opens across 40 files, which
   * is the measurement behind that half of the ruling.
   *
   * ## Endpoints, and why they are dotted
   *
   * `Type.method` → `Trait.method`, the shape java, go and csharp already use,
   * for one reason that is not cosmetic: `parallel-indexer` resolves a relationship
   * target by (1) exact `qualified_name`, (2) a bare `name` that is UNIQUE across
   * the project, (3) everything after the first `.` of a dotted target. This
   * analyzer publishes no `qualifiedName`, so every rust symbol's stored
   * `qualified_name` IS its bare name and a bare target can only resolve while it
   * is project-unique — which for a member name it almost never is. A dotted
   * target takes strategy 3. A bare `method` target would name the right method
   * and still not say WHICH type's, so the qualification is what makes the edge
   * answerable for an incoming query ("who overrides `Trait::method`").
   *
   * ## Confidence: two tiers, and the split is the point
   *
   *   1.0  `local-trait-signature` — the trait is DECLARED IN THIS FILE, so both
   *        ends are facts read out of this file's own items.
   *   0.85 `cross-file-trait-signature` — the trait is not declared here. The
   *        edge is still what the source says (`impl Display for Foo` + `fn
   *        fmt`), so it is not a guess, but the target resolves only once the
   *        whole project is indexed, and it is below the `patterns.ts` default
   *        threshold, so a thresholded consumer never treats it as ground truth.
   *
   * `Drop::drop` is included: `impl Drop for Foo { fn drop(&mut self) }` is
   * Rust's most common override and a reader asking "who overrides drop" wants
   * the answer.
   */
  private emitRustTraitOverrides(rootNode: Node, ctx: RustContext): void {
    /** trait name (this file) -> its method names. */
    const localTraitMethods = new Map<string, Set<string>>()
    /** impl (type, trait) -> its method names, with each method's own line (review 2026-12-26,
     *  RUST-B-09: the line used to be recovered by re-walking the whole tree per override). */
    const impls: Array<{ type: string; trait: string; methods: Map<string, number | undefined>; node: any }> = []
    const seen = new Set<string>()

    const walk: Node[] = [rootNode]
    while (walk.length > 0) {
      const n = walk.pop()!
      if (n.type === "trait_item") {
        const nm = n.childForFieldName("name")?.text
        if (nm) {
          const ms = new Set<string>()
          for (let i = 0; i < n.namedChildCount; i++) {
            const c = n.namedChild(i)
            if (c?.type !== "declaration_list") continue
            for (let j = 0; j < c.namedChildCount; j++) {
              const f = c.namedChild(j)
              // A trait method with a DEFAULT BODY is still a declaration an impl
              // can replace, so `function_item` counts alongside the bodiless
              // `function_signature_item`.
              if (f?.type === "function_signature_item" || f?.type === "function_item") {
                const mn = f.childForFieldName("name")?.text
                if (mn) ms.add(mn)
              }
            }
          }
          localTraitMethods.set(nm, ms)
        }
      } else if (n.type === "impl_item") {
        const traitNode = n.childForFieldName("trait")
        const typeNode = n.childForFieldName("type")
        if (!traitNode || !typeNode) { /* inherent impl: no override, see the header */ }
        else {
          const typeName = this.implSelfTypeName(typeNode)
          const traitName = this.extractTraitName(traitNode)
          if (typeName && traitName) {
            const ms = new Map<string, number | undefined>()
            for (let i = 0; i < n.namedChildCount; i++) {
              const c = n.namedChild(i)
              if (c?.type !== "declaration_list") continue
              for (let j = 0; j < c.namedChildCount; j++) {
                const f = c.namedChild(j)
                if (f?.type === "function_item") {
                  const mn = f.childForFieldName("name")?.text
                  if (mn) ms.set(mn, this.nodeLine(f.childForFieldName("name")))
                }
              }
            }
            impls.push({ type: typeName, trait: traitName, methods: ms, node: n })
          }
        }
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) walk.push(c)
      }
    }

    // A GENERIC PARAMETER is not a type: `impl<'a, M: Greeter> Greeter for &'a M` supplies the method
    // for one caller's reference to whatever M is bound to. Publishing `M.method` names a type
    // parameter as a type (fixture `trait-impl-overrides`, R8 applied to the SOURCE endpoint).
    const genericParamsOfImpl = (implNode: any): Set<string> => {
      const out = new Set<string>()
      for (let i = 0; i < implNode.namedChildCount; i++) {
        const tp = implNode.namedChild(i)
        if (!tp || tp.type !== "type_parameters") continue
        const stack2 = [tp]
        while (stack2.length > 0) {
          const n = stack2.pop()!
          if (n.type === "type_parameter") {
            const id = n.namedChild(0)
            if (id && (id.type === "type_identifier" || id.type === "identifier")) out.add(String(id.text))
          }
          for (let j = 0; j < n.namedChildCount; j++) { const c = n.namedChild(j); if (c) stack2.push(c) }
        }
      }
      return out
    }
    for (const impl of impls) {
      const genericParams = genericParamsOfImpl(impl.node)
      if (genericParams.has(impl.type)) continue
      for (const [m, methodLine] of impl.methods) {
        const declared = localTraitMethods.get(impl.trait)
        // A trait declared here that does NOT declare this method is not an
        // override of it — the impl adds a method, which is `contains` plus the
        // `implements` edge already published. Refusing here is what keeps the
        // label meaning "displaces a declared member".
        if (declared && !declared.has(m)) continue
        const key = `${impl.type}.${m}::${impl.trait}.${m}`
        if (seen.has(key)) continue
        seen.add(key)
        const local = !!declared
        const line = methodLine
        ctx.relationships.push({
          source: `${impl.type}.${m}`,
          // THE TARGET IS THE MEMBER NAME, NOT `Owner.member`: the resolver binds against
          // DECLARATIONS, and a declaration is named by its leaf. Measured: 100% of this lane's
          // overrides targets are dotted, 100% have their leaf declared in the edge's own file, and
          // 100% classify unresolved — a naming problem, not a mechanism problem. `localEdgeName`
          // derives the leaf AFTER the paren deletion `localEdgeLabel` performs, so a dotted
          // parameter list cannot be cut into a non-name (see its doc).
          target: m,
          type: ASTEngine.RelationshipType.Overrides,
          confidence: local ? 1.0 : 0.85,
          ...(line ? { line_number: line } : {}),
          metadata: {
            rustSpecific: true,
            relationshipType: "trait_method_impl",
            reasonCode: local ? "local-trait-signature" : "cross-file-trait-signature",
            implementsType: impl.type,
            trait: impl.trait,
            method: m,
          },
        })
      }
    }
  }

  /** #419-D evidence-tier classification (family rules). */
  private classifyEvidenceTier(relationships: ASTEngine.UniversalRelationship[]): void {
    for (const r of relationships) {
      const md = r.metadata ?? (r.metadata = {})
      if (md.evidenceClass) continue
      const t = String(r.type ?? "")
      const conf = typeof r.confidence === "number" ? r.confidence : 1
      if (t === "contains" || t === "exports") { md.evidenceClass = "structural"; continue }
      if (t === "references") { md.evidenceClass = md.whereBound ? "reference_qualified" : "import_based"; continue }
      // INCOMING_RUST: an `imports` edge is the same kind of fact as a
      // `references` edge with no where-bound — a `use` declaration, written in
      // the file, naming a module. The family's own mapping (bash, css:
      // `Imports || References -> import_based`) puts it there; without this it
      // fell through to `usage_contextual`, which claims the edge came from a
      // usage rather than from the declaration that states it.
      if (t === "imports") { md.evidenceClass = "import_based"; continue }
      if (t === "extends" || t === "implements" || t === "overrides") {
        md.evidenceClass = conf >= 1 ? "structural" : conf >= 0.85 ? "usage_contextual" : "inferred"
        continue
      }
      if (t === "instantiates") {
        md.evidenceClass = conf >= 0.8 && md.isConstructor ? "usage_contextual" : "structural"
        continue
      }
      md.evidenceClass = "usage_contextual"
    }
  }

  private handleAttribute(node: Node, ctx: RustContext): void {
    const text = node.text

    // ── `decorates` FROM `attribute_item` — THE R3 EMISSION, 2026-10-23 ──────────────────────────
    //
    // WHY THIS IS decorates AND NOT A RULING. csharp ruled its attributes PASSIVE metadata and
    // NAMED ITS FALSIFIER: "a runtime callable-wrapper construct — there is none in the grammar."
    // IN RUST THAT FALSIFIER FIRES: `#[proc_macro_attribute] pub fn cargo_test`
    // (.corpus/cargo/crates/cargo-test-macro/src/lib.rs:61) takes the declared item and returns a
    // replacement, and `#[derive]`/`#[tokio::main]`/`#[tracing::instrument]` all TRANSFORM the
    // declaration. ⇒ A RULING TRANSFERS ONLY WHEN ITS FALSIFIER DOES NOT FIRE IN THE NEW LANGUAGE
    // (fleet form 16), and here it fires, so decorates is IMPLEMENTED.
    //
    // BOTH CLASSES ARE PUBLISHED, split by `metadata.attributeKind` (the nim pragma shape, one
    // better: nim ruled the directive class away, this publishes it so a reader can discount it):
    //   · "applied_callable_candidate" — the attribute names something that COULD be an applied
    //     macro (a non-builtin path: qualified `tokio::main`, or a non-derivable bare name).
    //   · "builtin_directive"          — the compiler's own directive set (derive, allow, cfg,
    //     inline, test, repr, doc, path, no_mangle, cold, deprecated, must_use …), still published
    //     because the application IS real — the compiler applies the builtin to the declaration —
    //     and the SPLIT is the fact a reader needs, not a reason to suppress half the construct.
    //
    // SOURCE = the DECORATED DECLARATION (the attribute_item's next named sibling — an outer
    // attribute precedes its item in Rust's grammar, measured in the probe tree), TARGET = the
    // attribute's own name. An INNER attribute (`#![…]`, decorating the module) is refused and
    // counted in the WALK DISPATCH (`decorates:inner_attribute`) — it never reaches this handler,
    // and the three outer drop paths (no declaration sibling / unnamed declaration / attribute
    // without a readable name) are each counted in metadata.unattributedEdges, because an omission
    // must be countable (the census measures 16,195 outer + 202 inner attribute sites).
    {
      const decorated: Node | null = (() => {
        let sib: Node | null = node.nextSibling
        while (sib) {
          const st = String(sib.type)
          if (st === "line_comment" || st === "block_comment" || st === "attribute_item") { sib = sib.nextSibling; continue }
          break
        }
        return sib
      })()
      if (decorated) {
        // The declaration's own name node: every rust item carries `name` except struct/enum/
        // union which carry `type`-spelled `name` fields in this grammar; for an `impl_item` the
        // name is the IMPLEMENTED TYPE (`type` field), never the first identifier child — that
        // fallback picked the `trait` field and published `decorates MyTrait -> cfg` for
        // `#[cfg(test)] impl MyTrait for Foo {}` (review 2026-12-26, RUST-A-02).
        const declName: Node | null =
          decorated.childForFieldName?.("name") ??
          (decorated.type === "impl_item" ? (decorated.childForFieldName?.("type") ?? null) : null) ??
          (() => {
            for (let k = 0; k < decorated.namedChildCount; k++) {
              const c = decorated.namedChild(k)
              const ct = String(c?.type ?? "")
              if (ct === "type_identifier" || ct === "identifier") return c
            }
            return null
          })()
        // Review 2026-12-26 (RUST-A-02 follow-up) + RUST-B-06: the SOURCE spelling of the decorated
        // declaration. For an impl block the node found above is its TYPE node, whose text carries
        // the path/generic wrappers (`crate::Bar`, `Vec<T>`, `&mut Foo`) — the source of every
        // other impl-block edge is the implemented type's NOMINAL LEAF (`handleImpl`), so a
        // decorated impl must name the same type. For `#[unsafe(no_mangle)]` the attribute name is
        // the inner meta item's path, not the `unsafe` wrapper.
        const declSource = (() => {
          if (decorated.type === "impl_item") {
            const leaf = this.implSelfTypeName(decorated.childForFieldName("type"))
            if (leaf) return leaf
          }
          return declName && declName.text ? String(declName.text) : ""
        })()
        if (!declName || !declName.text || declName.text.length === 0) {
          // THE DECORATED NODE IS NOT A DECLARATION THIS WALKER CAN NAME — a `use` tree, an
          // `extern` block, a statement: the attribute is REAL and its declaration has no name node
          // to source the edge from. REFUSED AND COUNTED. These were 265 of the 16,195 outer
          // attribute sites over the whole population and every one of them used to vanish silently
          // (the rust lane's D1: an omission must be countable).
          this.noOwner(ctx, "decorates:unnamed_declaration")
        } else {
          const attr = node.namedChild(0)
          const attrNode = attr ? (attr.childForFieldName?.("path") ?? attr.namedChild(0)) : null
          let attrName = attrNode ? String(attrNode.text) : ""
          // `#[unsafe(no_mangle)]` (Rust 2024 spelling of an unsafe attribute): the meta item's
          // actual attribute name is the inner path inside the parentheses, not the `unsafe`
          // wrapper. Read the wrapper's parenthesized argument list, then the first named child's
          // path spelling (delimiters/commas are anonymous tokens).
          if (attrName === "unsafe" && attr) {
            const inner = attr.namedChild(attr.namedChildCount - 1)
            const innerPath = inner ? (inner.childForFieldName?.("path") ?? inner.namedChild(0)) : null
            if (innerPath && innerPath.startIndex !== attrNode?.startIndex) {
              attrName = String(innerPath.text)
            }
          }
          if (attrName.length === 0) {
            // An attribute node with no readable path spelling: refused and counted rather than
            // dropped (a parse-recovery shape, not a construct this lane can name).
            this.noOwner(ctx, "decorates:attribute_without_name")
          } else {
            const qualified = attrName.includes("::")
            // `#[proc_macro_attribute]` on the macro's own fn marks the APPLIED-CALLABLE ITSELF;
            // its targets are other declarations. It is published with its own kind so the
            // candidate class is countable rather than inferred. THE SET IS MODULE-LEVEL
            // (`RUST_BUILTIN_ATTRIBUTES`) because the `languageNamespace` claim below states the
            // same fact, and two copies of a language list are two rules.
            const kind = RUST_BUILTIN_ATTRIBUTE_SET.has(attrName) ? "builtin_directive" : "applied_callable_candidate"
            const attrClaim = this.resolutionClaimFor(attrName, qualified ? attrName : null, ctx, node, {
              // AN ATTRIBUTE NAME IS A NAME IN SCOPE: `use tracing::instrument;` then `#[instrument]` is a
              // binding this file states, and `use axum::debug_handler;` then `#[debug_handler]` likewise.
              allowImportedName: true,
              allowBuiltinAttribute: true,
              // A BARE attribute name that is NOT a built-in directive is a DERIVE HELPER or a
              // proc-macro crate's own name (`#[serde(rename_all = "camelCase")]`, `#[thiserror(...)]`),
              // and the manifest is what can confirm the crate is a dependency of this checkout.
              allowBarePackageScope: !qualified,
            })
            const decoratesKey = `${declSource}::decorates::${attrName}`
            if (ctx.emittedAttrEdges.has(decoratesKey)) {
              // A repeated attribute on the same declaration is one decoration (RUST-B-11).
            } else {
            ctx.emittedAttrEdges.add(decoratesKey)
            ctx.relationships.push({
              source: declSource,
              target: attrName,
              fromSymbol: declSource,
              toSymbol: `attribute:${attrName}`,
              type: ASTEngine.RelationshipType.Decorates,
              // Both endpoints are read from the tree — the declaration's name node and the
              // attribute's own name node — and the sibling relation is structural, so 1.0.
              confidence: 1.0,
              ...(this.nodeLine(attrNode) ? { line_number: this.nodeLine(attrNode)! } : {}),
              metadata: {
                attributeKind: kind,
                isQualifiedPath: qualified,
                rustSpecific: true,
                decoratesDeclaration: String(decorated.type),
                ...attrClaim,
              },
            })
            }
          }
        }
      } else {
        // AN OUTER ATTRIBUTE WITH NO FOLLOWING SIBLING AT ALL — a partial parse, or an attribute at
        // EOF. REFUSED AND COUNTED. This branch used to be misnamed `decorates:inner_attribute
        // _no_sibling` while `inner_attribute_item` was not routed to this handler at all: the name
        // claimed a class the code never counted (the rust lane's D1). Inner attributes now have
        // their own refusal in the walk dispatch.
        this.noOwner(ctx, "decorates:no_declaration_sibling")
      }
    }
    // Attribute-based framework detection (family contract: python/cpp
    // populate detectedFrameworks from code signals; rust previously only
    // caught actix route macros). Name-scoped — std derives (Debug, Clone)
    // never imply a framework; only ecosystem-specific markers do.
    const detectFw = (name: string): void => {
      if (!ctx.metadata.detectedFrameworks?.includes(name)) {
        ctx.metadata.detectedFrameworks = [...(ctx.metadata.detectedFrameworks || []), name]
      }
    }
    // ── `mixes_in` FROM `#[derive(A, B)]` — THE R3 EMISSION, 2026-10-23 ─────────────────────────────
    //
    // WHY derive IS mixes_in. The contract's discriminator: "a mixin composes behaviour into a
    // type's supertype chain WITHOUT declaring conformance — not `implements` (no conformance is
    // declared), not `extends` (no single base)". `#[derive(Serialize)]` makes the declaration
    // compose trait implementations it does NOT declare: there is no `impl Serialize for Foo`
    // in the source, and the derived methods arrive at build time. MEASURED (422-file stride):
    // 372 derive sites over 17 distinct derived traits (Debug 339 · Clone 297 · Serialize 204 ·
    // PartialEq 192 · Deserialize 162 · Eq 127 · Default 79 · OpenDd 58 …).
    //
    // THE MEASURED ALTERNATIVE, REJECTED BY COUNT: `use Trait as _` (67 use_as_clause, 21 of them
    // `as _`) mixes names into a SCOPE, not into a type's chain, and names no composing type —
    // it is not this relation and emits nothing here.
    //
    // THE DERIVED TRAITS ARE READ FROM THE TREE, not from the text: the derive args are
    // `identifier` (or `scoped_identifier`) NODES inside the attribute's `token_tree`, so a
    // derive inside a comment or a string cannot fire and a spelling change that does not move
    // the nodes cannot break it.
    {
      const decoratedMix: Node | null = (() => {
        let sib: Node | null = node.nextSibling
        while (sib) {
          const st = String(sib.type)
          if (st === "line_comment" || st === "block_comment" || st === "attribute_item") { sib = sib.nextSibling; continue }
          break
        }
        return sib
      })()
      const attrOuterMix = node.namedChild(0)
      const attrNameMix: Node | null = attrOuterMix ? (attrOuterMix.childForFieldName?.("path") ?? attrOuterMix.namedChild(0)) : null
      if (decoratedMix && attrNameMix && String(attrNameMix.text) === "derive") {
        const declNameMix: Node | null =
          decoratedMix.childForFieldName?.("name") ??
          (() => {
            for (let k = 0; k < decoratedMix.namedChildCount; k++) {
              const c = decoratedMix.namedChild(k)
              const ct = String(c?.type ?? "")
              if (ct === "type_identifier" || ct === "identifier") return c
            }
            return null
          })()
        if (declNameMix && declNameMix.text) {
          const ttMix = attrOuterMix ? (attrOuterMix.childForFieldName?.("arguments") ?? attrOuterMix.namedChild(1)) : null
          if (ttMix) {
            const seenMix = new Set<string>()
            // ★ QUALIFIED DERIVE PATHS FLATTEN IN THIS GRAMMAR: `serde::Serialize` is TWO
            // sibling `identifier` nodes inside the token_tree — there is NO scoped_identifier
            // there (probe-measured 2026-10-23). The FIRST version of this emitter read each
            // identifier separately and produced Config->serde AND Config->Serialize for one
            // derive arg. THE FIX IS STRUCTURAL, NOT TEXTUAL: walk ALL children (named and
            // anonymous — the `::` separators are anonymous `::` tokens), group identifiers
            // joined by a `::` separator into ONE path, and take the RIGHTMOST segment as the
            // composed trait (M59.A7's rule: the name, not the path's leftmost segment).
            const args: { text: string; isIdent: boolean; node: Node }[] = []
            for (let k = 0; k < ttMix.childCount; k++) {
              const c: Node | null = ttMix.child(k)
              if (!c) continue
              const isIdent = String(c.type) === "identifier"
              args.push({ text: String(c.text), isIdent, node: c })
            }
            let k2 = 0
            while (k2 < args.length) {
              if (!args[k2].isIdent) { k2++; continue }
              // Collect a run of identifiers joined by `::` — one derive argument.
              let pathEnd = k2
              while (pathEnd + 2 < args.length && args[pathEnd + 1].text === "::" && args[pathEnd + 2].isIdent) pathEnd += 2
              const traitName = args[pathEnd].text
              // THE WRITTEN DERIVE PATH, for the resolution claim: a qualified derive argument
              // (`serde::Serialize`) names the CRATE it comes from, which is what a `packageScope`
              // claim has to state, while a bare one is resolved by this file's own `use` or by the
              // std prelude's closed derive set.
              let derivePath = ""
              for (let q = k2; q <= pathEnd; q++) derivePath += args[q].text
              const deriveClaim = this.resolutionClaimFor(
                traitName,
                derivePath.includes("::") ? derivePath : null,
                ctx,
                node,
                { allowImportedName: true, allowPrelude: true },
              )
              // THE LINE OF THE NODE THAT NAMES THE EDGE (M59.A7) — the RIGHTMOST segment's own
              // node, carried through the collection pass. It used to be `ttMix.namedChild(k2)`,
              // i.e. an ALL-CHILDREN index passed to the NAMED-child accessor: for a qualified
              // derive path (`serde::Serialize`) and for any argument past the named count that
              // read the wrong node or null, which is why the arm's dump shows `mixes_in …
              // Serialize … :null` (the rust lane's D5).
              const lineNode: Node | null = args[pathEnd].node
              if (traitName.length > 0 && !seenMix.has(traitName)) {
                seenMix.add(traitName)
                const mixKey = `${String(declNameMix.text)}::mixes_in::${traitName}`
                if (ctx.emittedAttrEdges.has(mixKey)) { k2 = pathEnd + 1; continue }
                ctx.emittedAttrEdges.add(mixKey)
                ctx.relationships.push({
                  source: String(declNameMix.text),
                  target: traitName,
                  fromSymbol: String(declNameMix.text),
                  toSymbol: `derive:${traitName}`,
                  type: ASTEngine.RelationshipType.MixesIn,
                  // The trait name and the declaration name are both tree-read nodes, and the
                  // derive args are structural children of the attribute — 1.0.
                  confidence: 1.0,
                  ...(this.nodeLine(lineNode) ? { line_number: this.nodeLine(lineNode)! } : {}),
                  metadata: {
                    isMixin: true,
                    deriveComposition: true,
                    rustSpecific: true,
                    decoratesDeclaration: String(decoratedMix.type),
                    ...deriveClaim,
                  },
                })
              }
              k2 = pathEnd + 1
            }
            // A `derive` with an empty or unreadable argument list is REFUSED AND COUNTED.
            if (seenMix.size === 0) this.noOwner(ctx, "mixes_in:derive_no_traits")
          }
        }
      }
    }

    if (text.startsWith("#[")) {
      // derive-name bodies never contain further brackets, so a scan between
      // `derive(` and `)]` is exact for the marker names.
      const dStart = text.indexOf("derive(")
      if (dStart >= 0) {
        const body = text.slice(dStart + 7)
        if (hasBareWord(body, "Serialize") || hasBareWord(body, "Deserialize")) detectFw("serde")
        if (hasBareWord(body, "Parser") || hasBareWord(body, "Subcommand") ||
            hasBareWord(body, "Args") || hasBareWord(body, "ValueEnum")) detectFw("clap")
        // thiserror is signalled by `#[derive(thiserror::Error)]` or the
        // crate-qualified path — bare `Error` is ambiguous with std-style
        // customs and must NOT imply a framework.
        if (text.includes("thiserror")) detectFw("thiserror")
      }
      if (text.includes("tokio::main") || text.includes("tokio::test") || text.includes("tokio::flavor")) detectFw("tokio")
      if (text.includes("axum::")) detectFw("axum")
      if (text.includes("rocket::")) detectFw("rocket")
      if (text.includes("tracing::instrument")) detectFw("tracing")
      if (text.includes("derive(Parser")) detectFw("clap") // keep both spellings honest
    }
    if (routeVerbOf(text)) {
      detectFw("actix_web")
      let existing: any = undefined
      if (ctx.metadata.frameworkPatterns) {
        for (let i = 0; i < ctx.metadata.frameworkPatterns.length; i++) {
          if (ctx.metadata.frameworkPatterns[i].framework === "Actix Web") {
            existing = ctx.metadata.frameworkPatterns[i]
            break
          }
        }
      }
      if (!existing) {
        ctx.metadata.frameworkPatterns = [
          ...(ctx.metadata.frameworkPatterns || []),
          { framework: "Actix Web", patterns: ["route_handlers"] },
        ]
      }

      let targetNode = node.parent
      if (targetNode?.type === "source_file" || targetNode?.type === "declaration_list") {
        targetNode = node.nextNamedSibling
      }
      if (targetNode && targetNode.type === "function_item") {
        const nameNode = targetNode.childForFieldName("name")
        if (nameNode) {
          const routePath = extractRoutePath(text)
          if (routePath) {
            ctx.relationships.push({
              source: nameNode.text,
              target: routePath,
              type: ASTEngine.RelationshipType.Exports,
              // M59.A7 (#825): the function that carries the attribute.
              ...(this.nodeLine(nameNode) ? { line_number: this.nodeLine(nameNode)! } : {}),
              metadata: {},
            })
          }
        }
      }
    }

    // RUST-W4-S-05 (wave 4): classify by the attribute's own NAME, never a substring of its
    // arguments — `#[allow(deprecated)]` is an allow, not a deprecated API; `#[doc = "derives"]`
    // is a doc, not a derive; `#[serde(rename = "must_use")]` is a serde rename. The name of an
    // `attribute_item` is the first identifier after `#[` (bare or a path root).
    const attrName = ((): string => {
      const open = text.indexOf("#[")
      if (open < 0) return ""
      let i = open + 2
      while (i < text.length) {
        const ch = text[i]!
        if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r") { i++; continue }
        break
      }
      let j = i
      while (j < text.length) {
        const ch = text[j]!
        const ok = (ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || (ch >= "0" && ch <= "9") || ch === "_" || ch === ":" || ch === "$"
        if (!ok) break
        j++
      }
      return text.slice(i, j)
    })()
    const attrRoot = attrName.split("::")[0]!
    const attrLeaf = attrName.split("::").pop()!
    if (attrName === "test" || (attrRoot === "cfg" && text.includes("test")) || attrRoot === "tokio" && attrLeaf === "test") {
      if (!ctx.metadata.patterns) ctx.metadata.patterns = []
      if (ctx.metadata.patterns.indexOf("Testing") === -1) ctx.metadata.patterns.push("Testing")
    }
    if (attrName === "derive") {
      if (!ctx.metadata.patterns) ctx.metadata.patterns = []
      if (ctx.metadata.patterns.indexOf("Derive Macros") === -1) ctx.metadata.patterns.push("Derive Macros")
    }
    if (attrName === "must_use") {
      if (!ctx.metadata.patterns) ctx.metadata.patterns = []
      if (ctx.metadata.patterns.indexOf("Must Use") === -1) ctx.metadata.patterns.push("Must Use")
    }
    if (attrName === "deprecated") {
      if (!ctx.metadata.patterns) ctx.metadata.patterns = []
      if (ctx.metadata.patterns.indexOf("Deprecated API") === -1) ctx.metadata.patterns.push("Deprecated API")
    }
  }

  /** The CANONICAL spelling of a raw identifier. A raw identifier and a plain identifier are
   *  the same item (`r#foo` and `foo`), so the `r#` prefix is dropped — EXCEPT when the tail is a
   *  Rust KEYWORD (`r#type`, `r#async`, `r#struct`): the bare spelling is not a legal identifier
   *  at all, and the name-surface gate (F14 R2) refuses a bare keyword segment, so `r#type` must
   *  stay `r#type` on both the symbol and its targets (RUST-W5-S-01). */
  private canonicalIdent(name: string): string {
    if (!name.startsWith("r#")) return name
    const tail = name.slice(2)
    let i = 0
    while (i < tail.length) {
      const c = tail.charCodeAt(i)
      const isWord = (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95
      if (!isWord) break
      i++
    }
    return RUST_KEYWORD_SET.has(tail.slice(0, i)) && i === tail.length ? name : tail
  }

  private extractIdentifier(node: Node, field: string): string | null {
    const child = node.childForFieldName(field)
    if (child) return this.canonicalIdent(child.text)

    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (c && (c.type === "identifier" || c.type === "type_identifier" || c.type === "scoped_identifier")) {
        return this.canonicalIdent(c.text)
      }
    }
    return null
  }

  /** Strip a trailing generic parameter list: `UserService<T>` → `UserService`. */
  private stripGenerics(name: string): string {
    const lt = name.indexOf("<")
    return lt >= 0 ? name.slice(0, lt) : name
  }

  private isPublic(node: Node): boolean {
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child && child.type === "visibility_modifier") {
        return true
      }
    }
    return false
  }

  /**
   * THE VISIBILITY SURFACE (review 2026-12-26, RUST-A-03/A-04): one reader for every symbol-bearing
   * item, so `pub(crate)`/`pub(super)`/`pub(in …)` never report as `public` and every `pub` item
   * actually records it. The mapping is the family spelling: exactly `pub` -> `public`, a restricted
   * modifier naming `crate` -> `crate`, naming `super` -> `super`, anything else (e.g. `pub(in
   * path)`) -> `private` (it is not externally importable and the store vocabulary has no `in`
   * value); no modifier -> `private` (Rust's default).
   */
  private visibilityOf(node: Node): string {
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (!child || child.type !== "visibility_modifier") continue
      return visibilitySpelling(String(child.text))
    }
    return "private"
  }

  /** Review 2026-12-26 (RUST-A-09): the GENERIC PARAMETER LIST of an item as the one-element
   *  `genericParameters` array the family contract uses (same shape `handleTrait`/`handleFunction`
   *  already publish). */
  private genericParametersOf(node: Node): string[] {
    const tp = node.childForFieldName("type_parameters")
    return tp ? [tp.text] : []
  }

  /** Apply the extracted visibility and generic list to a symbol that was just created. */
  private applyItemSurface(
    symbol: ASTEngine.UniversalSymbol,
    node: Node,
    opts: { generic?: boolean } = {},
  ): void {
    symbol.visibility = this.visibilityOf(node)
    if (opts.generic !== false) {
      const params = this.genericParametersOf(node)
      if (params.length > 0) symbol.genericParameters = params
    }
  }

  /** D3 (rust second review): unrestricted `pub` only. `pub(crate)` /
   *  `pub(super)` items are not externally importable and must not enter
   *  the export list (the M49 importable-units invariant). Symbol
   *  visibility fields are untouched — only export gating changes. */
  private isUnrestrictedPublic(node: Node): boolean {
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child && child.type === "visibility_modifier" && child.text.trim() === "pub") {
        return true
      }
    }
    return false
  }

  /** D2 (rust second review): the `Self` type of the enclosing impl block
   *  (`Self { x }` constructs the implementing type). Trait bodies have no
   *  impl to resolve (null → existing filtered behavior).
   *
   *  R10 (M60 standing rule): `Self` is the implemented TYPE, so it resolves to
   *  that type's NOMINAL name — and when the type has no nominal name the
   *  honest answer is ABSENCE (R7), not the impl block's synthetic name:
   *  `Self` in `impl ToPkgId for (T, U)` is `(T, U)`, which is not
   *  `anonymous_impl` and is not a name at all, so no edge is emitted. */
  private enclosingImplType(node: Node | null): string | null {
    let cur = node ? node.parent : null
    while (cur) {
      if (cur.type === "impl_item") return this.implSelfNameOfImpl(cur)
      cur = cur.parent
    }
    return null
  }

  /** The CONTAINER identity of the nearest enclosing impl block THAT NAMES NO TYPE of this file
   *  (`anonymous_impl`), or null when there is no such block above the node. It is the same
   *  synthetic `handleImpl` publishes for a block whose implemented type is a generic parameter or
   *  an unnamed shape, so an edge written from it resolves to a symbol this file declares. */
  private enclosingUnnamedImplContainer(node: Node | null): string | null {
    let cur = node ? node.parent : null
    for (let guard = 0; cur && guard < 32; guard++) {
      if (cur.type === "impl_item") {
        return this.implSelfNameOfImpl(cur) === null ? RUST_UNNAMED_IMPL : null
      }
      cur = cur.parent
    }
    return null
  }
  /** The name a blanked `impl` block's `Self` / impl-source slot may carry, or
   *  null (absence) when the implemented type has no nominal name OR when it is
   *  one of the block's OWN generic parameters (RUST-D41 — a blanket impl
   *  `impl<T: Debug> Describe for T` implements nothing this file names). */
  private implSelfNameOfImpl(implNode: Node): string | null {
    const name = this.implSelfTypeName(implNode.childForFieldName("type"))
    if (name === null) return null
    return this.implTypeParameterNames(implNode).has(name) ? null : name
  }

  /** The generic parameter NAMES an `impl` block binds (`T` in
   *  `impl<T: Debug, const N: usize>`). A parameter is not a type: it may never
   *  occupy a type-name slot (container identity, `implements` source, `Self`). */
  private implTypeParameterNames(implNode: Node): Set<string> {
    const out = new Set<string>()
    const tp = implNode.childForFieldName("type_parameters")
    if (!tp) return out
    const work: Node[] = [tp]
    while (work.length > 0) {
      const m = work.pop()!
      if (m.type === "type_parameter" || m.type === "const_parameter" || m.type === "lifetime_parameter") {
        const id = m.namedChild(0)
        if (id && id.text) out.add(id.text)
      }
      for (let i = 0; i < m.namedChildCount; i++) {
        const c = m.namedChild(i)
        if (c) work.push(c)
      }
    }
    return out
  }

  /**
   * M14 RUST RESIDUAL — the receiver forms whose type Rust fixes at PARSE time.
   *
   * `self` in a method body IS the enclosing impl type, and `Self` is that type's own
   * keyword alias, so `self.m()` / `Self::m()` name the enclosing type with no inference.
   * The turbofish wrappers (`self.m::<T>()`, `Self::m::<T>()`) are unwrapped to the same
   * base. Every other callee shape this analyzer sees — `self.repository.find()`,
   * `x.y.z()`, `Type::new()` — is either an arbitrary receiver EXPRESSION or a path whose
   * first segment is a module or an external type, and none of those is decidable from the
   * tree alone. Returns `null` outside an `impl` block (a trait default body has no impl
   * type, and `Self` there resolves to the trait — not to a member key this lane
   * publishes).
   */
  /** The bare identifier a method call's receiver is written as (`p` in `p.parse()`), or null when
   *  the receiver is any other expression (`self`, `a.b`, `f()`, a literal, a path). This is the
   *  lookup key for RUST-D45's written-type table — never a type itself. */
  private receiverIdentifierOf(functionNode: Node): string | null {
    if (functionNode.type !== "field_expression") return null
    const value = functionNode.childForFieldName("value")
    if (!value || value.type !== "identifier") return null
    const text = value.text
    if (text.length === 0 || text === "self" || text === "Self") return null
    return text
  }

  /**
   * Review 2026-12-27 (RUST-E-12): the WRITTEN type of a RECEIVER EXPRESSION rooted at a
   * same-file field chain:
   *     self.f.m()   ->  impl type T  ->  field f : U  ->  receiver type U   (`T -> f -> U`)
   *     x.f.m()      ->  local x : T  ->  field f : U  ->  receiver type U
   *     a.b.c.m()    ->  recursively: type(a) -> b -> type -> c -> type
   * Every step is an annotation written in THIS file's own source (`field_declaration` type
   * and a `let`/parameter type); the result is only applied where this file declares the member
   * key, so a wrong answer can only fail to match, never re-spell an edge. `recv` is the
   * expression node (the callee's `value`), never the callee.
   */
  private receiverExprType(ctx: RustContext, node: Node, recv: Node | null): string | null {
    if (!recv) return null
    if (recv.type === "parenthesized_expression") return this.receiverExprType(ctx, node, recv.namedChild(0))
    if (recv.type === "identifier" || recv.type === "self") {
      const text = recv.text
      if (!text) return null
      if (text === "self" || recv.type === "self") {
        let cur: Node | null = node
        while (cur && cur.type !== "impl_item") cur = cur.parent
        return cur ? this.implSelfTypeName(cur.childForFieldName("type")) : null
      }
      const local = this.localReceiverTypeOf(ctx, node, text)
      if (local) return local
      // RUST-W4-R-06: a module-scope `static X: Foo` / `const C: Bar` is the same written-type
      // evidence; only when the file's own declaration names a nominal type and the kind is not a
      // generic parameter of the allocation.
      const named = ctx.namedItemReceiverTypes.get(text)
      if (named && !this.isGenericParamOfEnclosing(node, named)) return named
      return null
    }
    if (recv.type === "field_expression") {
      const value = recv.childForFieldName("value")
      const field = recv.childForFieldName("field")
      if (!value || !field || field.type !== "field_identifier") return null
      const ownerType = this.receiverExprType(ctx, node, value)
      if (!ownerType) return null
      // A generic parameter is not a concrete type: `Foo<T> { f: T }` with `impl<T> Foo<T>`
      // must not resolve `self.f.m()` through `T::m` (wave-3 audit).
      if (this.isGenericParamOfEnclosing(node, ownerType)) return null
      return ctx.receiverFieldTypes.get(ownerType)?.get(field.text) ?? null
    }
    return null
  }

  /** True when `name` is a generic parameter bound by an enclosing item (fn, impl, trait, …). */
  private isGenericParamOfEnclosing(node: Node, name: string): boolean {
    let cur: Node | null = node
    for (let guard = 0; cur && guard < 12; guard++) {
      if (
        cur.type === "function_item" || cur.type === "function_signature_item" ||
        cur.type === "impl_item" || cur.type === "trait_item" ||
        cur.type === "struct_item" || cur.type === "enum_item" || cur.type === "type_item"
      ) {
        const tp = cur.childForFieldName("type_parameters")
        if (tp) {
          const w: Node[] = [tp]
          while (w.length > 0) {
            const m = w.pop()!
            if (m.type === "type_parameter") {
              const idn = m.namedChild(0)
              if (idn && String(idn.text) === name) return true
            }
            for (let k = 0; k < m.namedChildCount; k++) { const c = m.namedChild(k); if (c) w.push(c) }
          }
        }
      }
      cur = cur.parent
    }
    return false
  }

  private selfReceiverImplType(node: Node, functionNode: Node): string | null {
    const base = functionNode.type === "generic_function"
      ? functionNode.childForFieldName("function") ?? functionNode
      : functionNode
    if (base.type === "field_expression") {
      if (base.childForFieldName("value")?.text !== "self") return null
    } else if (base.type === "scoped_identifier") {
      if (!base.text.startsWith("Self::")) return null
    } else {
      return null
    }
    return this.enclosingImplType(node)
  }

  /**
   * M14 RUST RESIDUAL — publish the qualifier the lane already computes, ON BOTH ENDS.
   *
   * ## The defect, measured
   *
   * `incoming-gate.ts rust rs 400` reads 42,930 edges / 23,637 unresolved, and the largest
   * unresolved bucket is the call whose callee carries a receiver (13,423). `handleCallExpression`
   * sets `metadata.qualified` (the receiver expression) on every call edge and resolves on the
   * BARE LEAF — and a member name is not identifying, so the edge has no answer.
   *
   * ## What this pass does, and the three things it refuses
   *
   * It re-spells the target as `<ImplType>::<member>` for a `self.m()` / `Self::m()` call
   * **only when THIS FILE declares that exact member key in an `impl` block** (the keys are the
   * `metadata.fqn` values `createSymbol` publishes). Three refusals, each one a measurement:
   *
   *   1. **No dot, ever.** `parallel-indexer` strategy 3 fires on any target containing a `.`:
   *      it reduces the target to everything after the first dot and binds `MIN(sym.id)` — the
   *      arbitrary tie-break the indexer measures ~75% wrong. `::` cannot reach that branch, so
   *      a miss here is an honest NULL rather than a confident wrong answer.
   *   2. **Own file only.** A cross-file member would resolve too, and would move the edge from
   *      `sameFileUnproven` to `arbitraryTwin` in the gate's binding-intent test — the
   *      file-crossing class that must not grow. The own-file test is what keeps it flat.
   *   3. **Calls only.** An `overrides` target rewritten to `<Trait>::<m>` has the same
   *      cross-file hazard (the trait is usually declared elsewhere) and the emitter's own note
   *      records that a dotted variant was measured 100% unresolved; it is left alone.
   *
   * `toSymbol` and `metadata.qualified` are NOT touched: they are the `qualified_calls` PAYLOAD
   * (pinned by `validation/m14/fixtures/rust/qualified-calls-ownership.rs`), a different fact
   * from the resolution key, and re-spelling them would change a pinned surface to serve a
   * resolution it does not perform.
   */
  private publishQualifiedCallTargets(ctx: RustContext): void {
    const declaredMembers = new Set<string>()
    for (const s of ctx.symbols) {
      const fqn = (s.metadata as Record<string, unknown> | undefined)?.fqn
      if (typeof fqn === "string" && fqn) declaredMembers.add(fqn)
    }
    // The candidate cleanup runs UNCONDITIONALLY — a file that declares no members (the old
    // early return here) is exactly the case where a candidate can never be proved and where the
    // private `_receiverTypeCandidate` marker leaked onto unresolved `calls` rows (wave-3 audit).
    const dropCandidates = (): void => {
      for (const rel of ctx.relationships) {
        const md = rel.metadata as Record<string, unknown> | undefined
        if (md && "_receiverTypeCandidate" in md) delete md._receiverTypeCandidate
      }
    }
    if (declaredMembers.size === 0) {
      dropCandidates()
      return
    }

    for (const rel of ctx.relationships) {
      if (rel.type !== ASTEngine.RelationshipType.Calls) continue
      const target = String(rel.target ?? "")
      if (!target || target.includes("::")) continue
      let key = ctx.qualifiedCallCandidates?.get(rel) ?? null
      if (!key) {
        // The `T::m(...)` path form: the analyzer's own `metadata.qualified` IS the qualified
        // spelling, and the file-declares-it test below is the same one the receiver form uses.
        const q = String((rel.metadata as Record<string, unknown> | undefined)?.qualified ?? "")
        if (isTwoSegmentIdentPath(q) && q.endsWith(`::${target}`)) key = q
      }
      if (!key || !declaredMembers.has(key)) continue
      rel.target = key
      // Review 2026-12-26/27: the re-spelling is a PROOF that the member is declared in this file
      // under the receiver's type, so `receiverType` is real evidence; the store's member-call
      // name-only refusal keeps such rows. It is set ONLY here, for a row that actually matched a
      // declared member key — a bare candidate never becomes proof.
      const md = (rel.metadata ?? (rel.metadata = {})) as Record<string, unknown>
      delete md._receiverTypeCandidate
      const sep = key.lastIndexOf("::")
      if (sep > 0 && typeof md.receiverType !== "string") md.receiverType = key.slice(0, sep)
    }
    // Any remaining candidate is a receiver type this file does NOT declare a member for: the
    // binding is still a name-arm outcome, so the candidate marker is dropped (neither proved nor
    // left as a second spelling of proof).
    dropCandidates()
  }

  /**
   * R10 (M60 standing rule) — the NAME of the type an impl implements.
   *
   * An impl symbol is named after the type it implements (stable identity, see
   * `handleImpl`), and an `&mut`/`&`/`*const`/`(...)` wrapper does not change
   * what the type is NAMED: `&mut ProcessBuilder` is the type `ProcessBuilder`
   * behind a reference, so those wrappers are TRANSPARENT here and the
   * innermost nominal name is the answer. The old rule took
   * `stripGenerics(typeNode.text)` verbatim, so for a wrapped type it published
   * SOURCE TEXT as a name — `&mut ProcessBuilder` rode the impl SYMBOL, the
   * `implements` edge's SOURCE and every `Self` resolution inside the block,
   * and the M60 target-spelling census convicted it (6 `references` targets over
   * 2 files: `&mut ProcessBuilder` x5, `&mut Execs` x1). The differential could
   * never see it: its truth derives from the same rule, so both sides spelled
   * the fabrication identically.
   *
   * A type with NO nominal name — a slice `[u8]`, a tuple `(T, U)`, a unit, a
   * never type, a function pointer, `dyn Trait`, `<T as Trait>::Assoc` — has no
   * name to publish, so this returns `null` and each caller decides the honest
   * state: the SYMBOL falls back to the family's declared synthetic
   * (`RUST_UNNAMED_IMPL`, keeping the source spelling in metadata where it is
   * evidence rather than an identifier), and `Self` RESOLUTION falls back to
   * ABSENCE.
   *
   * The two callers then read the SAME unwrapped node two different ways, and
   * the difference is deliberate and pre-existing:
   *
   *   `implTypeSymbolName` keeps a path's QUALIFICATION (`impl From<X> for
   *   std::io::Error` publishes `std::io::Error`) because the deferred
   *   constructor resolution reads in-file SYMBOL names — flattening a foreign
   *   `io::Error` to `Error` would make `Error::new()` inside the impl look like
   *   a local construction. Measured: flattening it added 12 spurious
   *   `instantiates` edges on ripgrep alone.
   *   `implSelfTypeName` takes the LEAF (`Error`), because a `references` or
   *   `instantiates` TARGET is a leaf by the family's leaf-target contract
   *   (#419-B).
   */
  private nominalTypeNode(typeNode: Node | null): Node | null {
    let cur: Node | null = typeNode
    for (let guard = 0; cur && guard < 16; guard++) {
      const t = cur.type
      if (t === "reference_type" || t === "pointer_type" || t === "parenthesized_type") {
        const inner = cur.childForFieldName("type") ?? cur.namedChild(cur.namedChildCount - 1)
        if (!inner) return null
        cur = inner
        continue
      }
      break
    }
    if (!cur) return null
    const t = cur.type
    if (t === "type_identifier" || t === "primitive_type" || t === "scoped_type_identifier" || t === "generic_type") {
      return cur
    }
    return null
  }

  /** The impl SYMBOL's name: the unwrapped type's own spelling, generics
   *  stripped, path qualification PRESERVED (`std::io::Error`, `Vec`). */
  private implTypeSymbolName(typeNode: Node | null): string | null {
    const n = this.nominalTypeNode(typeNode)
    if (!n) return null
    return this.canonicalIdent(this.stripGenerics(n.text)) || null
  }

  /** The name `Self` resolves to inside the impl: the unwrapped type's LEAF
   *  (`Error` for `std::io::Error`), or `null` when the type has no nominal
   *  name at all. */
  private implSelfTypeName(typeNode: Node | null): string | null {
    const n = this.nominalTypeNode(typeNode)
    if (!n) return null
    return this.canonicalIdent(this.stripGenerics(n.text).split("::").filter(Boolean).pop() ?? "") || null
  }

  private createSymbol(
    name: string,
    kind: ASTEngine.SymbolKind,
    node: Node,
    parent: ASTEngine.UniversalSymbol | null,
    extraMetadata: any = {},
  ): ASTEngine.UniversalSymbol {
    // RUST-W4-S-01: a raw identifier (`fn r#foo`) names the same item as `foo`; publish the
    // canonical spelling so a call written `foo()` matches the symbol.
    name = this.canonicalIdent(name)
    let ownerName = parent?.name
    let ownerKind = parent?.kind

    if (parent?.metadata?.type === "impl") {
      // the impl block is a CONTAINER: its members are owned by the implemented TYPE (nominal name),
      // never by the container's distinct `<Type>::r#impl` identity.
      ownerName = parent.metadata?.target ?? parent.name
    }
    // Trait symbols should expose themselves as Interface for ownerKind
    if (parent?.kind === ASTEngine.SymbolKind.Trait) {
      ownerKind = ASTEngine.SymbolKind.Interface
    }
    if (parent?.kind === ASTEngine.SymbolKind.Interface) {
      ownerKind = ASTEngine.SymbolKind.Interface
    }

    // W1: `endPosition.row + 1` is one past the last line when the node ends at the START
    // of the row after its final token — which is exactly what a whole-document node does in
    // a file whose last line is terminated. A symbol ending at the start of line L does not
    // occupy L, so the end is clamped by one. Measured: every such file stored its `module`
    // symbol as `1-<line_count + 1>`, breaking the invariant `line_end <= file.line_count`.
    const endRow = node.endPosition.row + 1
    const endsAtLineStart = node.endPosition.column === 0 && endRow > 1
    const endLine = endsAtLineStart ? endRow - 1 : endRow
    // Review 2026-12-26: Rust DOC COMMENTS (`///` outer line docs, `/** */` block docs) are
    // `line_comment`/`block_comment` nodes carrying an `outer_doc_comment_marker` + `doc_comment`
    // child; they sit as preceding siblings of the declared item, the same shape the attribute
    // walk uses. The store's docstring column was always NULL for Rust because no reader existed.
    // Only OUTER docs (the `///` / `/**` forms) are documentation; `//!` inner docs document the
    // enclosing module, not the next item, and are left alone.
    const docstring = this.rustDocStringOf(node)
    const symbol: ASTEngine.UniversalSymbol = {
      name,
      kind,
      // Rust default visibility is private - never leave it undefined.
      visibility: "private",
      range: {
        startLine: node.startPosition.row + 1,
        // Columns are 1-based family-wide (+1 was missing).
        startColumn: node.startPosition.column + 1,
        endLine,
        endColumn: node.endPosition.column + 1,
        startIndex: node.startIndex,
        endIndex: node.endIndex,
      },
      id: `${parent ? parent.id + "." : ""}${name}`,
      parent: parent ? parent.name : undefined,
      ownerName,
      ownerKind,
      metadata: { ...extraMetadata },
      ...(docstring ? { docstring } : {}),
    }
    symbol.id = this.uniqueId(symbol.id)

    // M14 RUST RESIDUAL — THE DECLARATION SIDE OF THE QUALIFIER.
    //
    // A member declared DIRECTLY inside `impl T` publishes the qualified identity
    // `T::<member>` (at `metadata.fqn`, which `pool-worker.ts:1270` normalises to the
    // symbol's `qualifiedName`). Nothing published it before, so a qualified target had
    // no key to bind to: `parallel-indexer` resolves a relationship target by exact
    // `qualified_name` (strategy 1), then by a project-unique bare name (strategy 2),
    // then by everything after the first `.` of a DOTTED target (strategy 3) — and
    // strategy 3 is the arbitrary tie-break this change deliberately cannot reach,
    // because `::` contains no dot.
    //
    // The alias is derived from the NODE, not from `parent`, so it is the same fact in
    // both places: `implSelfTypeName` is exactly what `Self` resolves to in this analyzer
    // (`enclosingImplType`), and a `declaration_list` directly under an `impl_item` is
    // exactly the set of members the type has here. Trait members are NOT aliased: an
    // `overrides` target rewritten to `<Trait>::<m>` would move an edge whose own file
    // declares the leaf (sameFileUnproven) into the file-crossing class
    // (arbitraryTwin) whenever the trait is declared elsewhere — a rise this change is
    // forbidden from causing.
    if (kind === ASTEngine.SymbolKind.Function || kind === ASTEngine.SymbolKind.Method) {
      const memberList = node.parent
      const implNode = memberList?.parent
      if (memberList?.type === "declaration_list" && implNode?.type === "impl_item") {
        const implType = this.implSelfTypeName(implNode.childForFieldName("type"))
        if (implType) (symbol.metadata as Record<string, unknown>).fqn = `${implType}::${name}`
      }
    }
    return symbol
  }

  /** Hand out a per-file-unique id: first claim wins plain, later claims get
   *  a deterministic numeric suffix (`Foo`, `Foo#2`, …). RSD3. */
  private uniqueId(base: string): string {
    let id = base
    let n = 2
    while (this.usedIds.has(id)) {
      id = `${base}#${n}`
      n++
    }
    this.usedIds.add(id)
    return id
  }

  private handleStruct(
    node: Node,
    ctx: RustContext,
    parent: ASTEngine.UniversalSymbol | null,
  ): ASTEngine.UniversalSymbol | null {
    const name = this.extractIdentifier(node, "name")
    if (!name) return null

    // Use SymbolKind.Struct for Rust structs
    const symbol = this.createSymbol(name, ASTEngine.SymbolKind.Struct, node, parent)
    this.applyItemSurface(symbol, node)
    ctx.symbols.push(symbol)

    // Handle fields
    let fieldDeclarationList: Node | null = null
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child && child.type === "field_declaration_list") {
        fieldDeclarationList = child
        break
      }
    }
    if (fieldDeclarationList) {
      for (let i = 0; i < fieldDeclarationList.namedChildCount; i++) {
        const fieldNode = fieldDeclarationList.namedChild(i)
        if (fieldNode && fieldNode.type === "field_declaration") {
          const fieldName = this.extractIdentifier(fieldNode, "name")
          if (fieldName) {
            const fieldSymbol = this.createSymbol(fieldName, ASTEngine.SymbolKind.Property, fieldNode, symbol, {
              type: "field",
            })
            // Rust fields default to private; only `pub` fields are public
            fieldSymbol.visibility = this.visibilityOf(fieldNode)
            ctx.symbols.push(fieldSymbol)
            // Record the field's WRITTEN type (review 2026-12-27, RUST-E-12) so a `self.field.m()`
            // or `x.field.m()` call can resolve the receiver member from this file's own annotation.
            // The grammar's `field_declaration` carries NO `type` field: its named children are
            // the `field_identifier` name followed by the type node. Read the first named child
            // that is neither the name, a visibility modifier, nor an attribute.
            let fieldTypeNode: Node | null = fieldNode.childForFieldName("type")
            if (!fieldTypeNode) {
              for (let k = 0; k < fieldNode.namedChildCount; k++) {
                const ch = fieldNode.namedChild(k)
                if (!ch) continue
                if (ch.type === "field_identifier" || ch.type === "visibility_modifier" || ch.type === "attribute_item") continue
                fieldTypeNode = ch
                break
              }
            }
            // Wave-3 audit: the field map is keyed by the TYPE's LEAF name and the call is
            // re-spelled only when the file declares `<Leaf>::<member>`, so a field whose written
            // type is module-qualified (`a::Bar`) or a generic parameter (`T`) must NOT be
            // recorded under the bare leaf — `self.b.m()` then re-spelled onto another module's
            // `Bar::m` / `T::m`. Record only a BARE nominal field type, when the struct itself
            // carries no generic parameter of that name, and only when the struct name is unique
            // across the file's modules (duplicate `Foo` in two modules would collide here).
            const fieldTypeLeaf = fieldTypeNode ? this.writtenTypeLeafOf(fieldTypeNode) : null
            const bareNominal = fieldTypeNode && fieldTypeNode.type === "type_identifier"
            if (fieldTypeLeaf && bareNominal && fieldTypeNode && !fieldTypeNode.text.includes("::") && !(fieldTypeNode && (() => {
              const tp = node.childForFieldName("type_parameters")
              if (!tp) return false
              const w: Node[] = [tp]
              while (w.length > 0) {
                const m = w.pop()!
                if (m.type === "type_parameter") {
                  const idn = m.namedChild(0)
                  if (idn && idn.text === fieldTypeLeaf) return true
                }
                for (let k = 0; k < m.namedChildCount; k++) { const c = m.namedChild(k); if (c) w.push(c) }
              }
              return false
            })()) && !ctx.typeNameAmbiguous.has(name)) {
              let m = ctx.receiverFieldTypes.get(name)
              if (!m) ctx.receiverFieldTypes.set(name, (m = new Map()))
              m.set(fieldName, fieldTypeLeaf)
            }
          }
        }
      }
    }
    // Review 2026-12-26 (RUST-A-11): a TUPLE struct's fields (`struct Pair(pub u32, pub String)`)
    // are real, addressable members (`pair.0`) — the named-field path above only walked
    // field_declaration, so their member surface was missing. Emit one property per position,
    // the deterministic name Rust itself gives the field (`0`, `1`, …), visibility from the
    // per-field `pub` modifier when written (tuple fields inherit nothing).
    let orderedFields: Node | null = null
    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (c && c.type === "ordered_field_declaration_list") { orderedFields = c; break }
    }
    if (orderedFields) {
      let position = 0
      let pendingVisibility: Node | null = null
      for (let i = 0; i < orderedFields.namedChildCount; i++) {
        const c = orderedFields.namedChild(i)
        if (c && c.type === "visibility_modifier") { pendingVisibility = c; continue }
        if (!c || c.type === "comment" || c.type === "line_comment" || c.type === "block_comment" || c.type === "attribute_item") continue
        const fieldSymbol = this.createSymbol(`${position}`, ASTEngine.SymbolKind.Property, c, symbol, {
          type: "field",
          tupleIndex: position,
        })
        // For a tuple field the `pub` modifier is the preceding SIBLING node, not a child of the
        // type node, so map it directly (same three-spelling rule `visibilityOf` uses).
        fieldSymbol.visibility = pendingVisibility ? visibilitySpelling(String(pendingVisibility.text)) : "private"
        pendingVisibility = null
        ctx.symbols.push(fieldSymbol)
        position++
      }
    }

    // D3: exports are externally importable units — unrestricted `pub`
    // at true file top level only (mirrors the fn/mod/variable !parent
    // rule; members ride Contains).
    if (this.isUnrestrictedPublic(node) && !parent) {
      ctx.exports.push({
        name,
        type: ASTEngine.SymbolKind.Class,
        range: symbol.range,
        isType: true,
      })
    }
    return symbol
  }

  private handleTrait(
    node: Node,
    ctx: RustContext,
    parent: ASTEngine.UniversalSymbol | null,
  ): ASTEngine.UniversalSymbol | null {
    const nameNode = node.childForFieldName("name")
    let name = nameNode ? nameNode.text : null

    if (!name) return null

    // Use SymbolKind.Trait directly instead of Interface. Strip generic
    // parameter lists (Repository<T> → Repository) so the symbol name is a
    // stable, unqualified identity — generics go into genericParameters.
    const genericParams: string[] = []
    const nextSibling = nameNode ? nameNode.nextNamedSibling : null
    if (nextSibling && nextSibling.type === "type_parameters") {
      genericParams.push(nextSibling.text)
    }
    const symbol = this.createSymbol(name, ASTEngine.SymbolKind.Trait, node, parent, {
      type: "trait",
      ...(genericParams.length > 0 ? { genericParameters: genericParams } : {}),
    })
    if (genericParams.length > 0) symbol.genericParameters = genericParams
    symbol.visibility = this.visibilityOf(node)
    ctx.symbols.push(symbol)

    // Extract trait bounds → Extends relationships (trait Foo: Bar + Baz)
    const boundsNode = node.childForFieldName("bounds")
    if (boundsNode) {
      for (let i = 0; i < boundsNode.namedChildCount; i++) {
        let bound = boundsNode.namedChild(i)
        // RUST-MR: a HIGHER-RANKED bound (`for<'de> Deserialize<'de>` — the
        // lifetime-generic supertrait idiom) wraps its type in a
        // `higher_ranked_trait_bound` node, so the direct-child test below
        // missed it and the supertrait edge was NEVER emitted: serde's
        // `pub trait DeserializeOwned: for<'de> Deserialize<'de> {}` published
        // nothing. The F5 oracle had the mirror-image bug on the same construct
        // — it took the binder's text and FABRICATED `extends -> "for"` — so
        // both sides were wrong in opposite directions and the row surfaced as
        // one MISSING while the real edge never surfaced at all. Measured: 3
        // higher-ranked bounds in 2 files across 2,598, and this is the only
        // construct where a supertrait bound is named but unpublished.
        if (bound?.type === "higher_ranked_trait_bound") {
          for (let j = 0; j < bound.namedChildCount; j++) {
            const inner = bound.namedChild(j)
            if (inner && (inner.type === "type_identifier" || inner.type === "scoped_type_identifier" || inner.type === "generic_type")) { bound = inner; break }
          }
        }
        // Pinned wasm: trait_bounds children are direct type nodes -
        // 'trait_bound' does not exist here (grammar audit).
        if (bound && (bound.type === "type_identifier" || bound.type === "scoped_type_identifier" || bound.type === "generic_type")) {
          const boundTarget = this.extractTraitName(bound)
          ctx.relationships.push({
            source: name,
            target: boundTarget,
            type: ASTEngine.RelationshipType.Extends,
            confidence: 1.0,
            // M59.A7 (#825): the supertrait's own line in the bound list.
            ...(this.nodeLine(bound) ? { line_number: this.nodeLine(bound)! } : {}),
            metadata: {
              rustSpecific: true,
              traitBound: true,
              ...this.resolutionClaimFor(boundTarget, this.writtenTypePathOf(bound), ctx, bound, {
                allowImportedName: true,
                allowPrelude: true,
              }),
            },
          })
        }
      }
    }

    // D3: see struct export gate above.
    if (this.isUnrestrictedPublic(node) && !parent) {
      ctx.exports.push({
        name,
        type: ASTEngine.SymbolKind.Trait,
        range: symbol.range,
        isType: true,
      })
    }
    return symbol
  }

  private handleImpl(
    node: Node,
    ctx: RustContext,
    parent: ASTEngine.UniversalSymbol | null,
  ): ASTEngine.UniversalSymbol | null {
    let traitNode: Node | null = null
    let typeNode: Node | null = null

    traitNode = node.childForFieldName("trait")
    typeNode = node.childForFieldName("type")

    if (!traitNode && !typeNode) {
      let forIndex = -1
      for (let i = 0; i < node.namedChildCount; i++) {
        const c = node.namedChild(i)
        if (c && c.type === "for") {
          forIndex = i
          break
        }
      }

      for (let i = 0; i < node.namedChildCount; i++) {
        const c = node.namedChild(i)
        if (!c) continue
        if (c.type === "type_identifier" || c.type === "scoped_type_identifier" || c.type === "generic_type") {
          if (forIndex !== -1) {
            if (i < forIndex) traitNode = c
            if (i > forIndex) typeNode = c
          } else {
            typeNode = c
          }
        }
      }
    }

    if (!typeNode) return null

    // RUST-D41: a type PARAMETER is not a type. `impl<T: Debug> Describe for T`
    // (a blanket impl) implements Describe for every T, but `T` is not a name
    // this file declares: publishing it as the container identity puts a
    // parameter in a slot only a type name may occupy. Same class as `Self`
    // (RUST-D37) and `&mut Foo` (R10). The block keeps the family's declared
    // synthetic for a construct the language does not name, and the parameter
    // spelling rides metadata.implementedType.
    const implParams = this.implTypeParameterNames(node)
    const nominalSpelling = this.implTypeSymbolName(typeNode)
    const nominal =
      nominalSpelling !== null && implParams.has(nominalSpelling) ? null : nominalSpelling

    // RUST-D42: `impl !Send for X` states the OPPOSITE of an implements edge.
    // The `!` is an anonymous token between `impl` and the trait, so no field
    // carries it; reading the raw children is the only spelling-independent way
    // to see it. Measured 0 sites on the admitted population (the feature is
    // unstable), kept so the statement is never published inverted.
    let isNegativeImpl = false
    for (let i = 0; i < node.childCount; i++) {
      const c = node.child(i)
      if (c && c.type === "!") {
        isNegativeImpl = true
        break
      }
    }

    const traitName = traitNode ? traitNode.text : undefined
    // Impl symbols are named after the type they implement (stable identity);
    // the trait lives on the Implements relationship emitted below. Generic
    // parameter lists are stripped: `impl<T: Repository<User>> UserService<T>`
    // → `UserService`.
    //
    // R10: and the name is the type's NOMINAL name — `&mut ProcessBuilder` is
    // the type `ProcessBuilder` behind a reference, not a name called
    // `&mut ProcessBuilder`. A type with no nominal name at all takes the
    // family's declared synthetic for a construct the language does not name
    // (c's `anonymous_struct`/`anonymous_union`/`anonymous_enum`, cpp's
    // `anonymous`), and its source spelling is kept in metadata — a NAME field
    // may only carry a name.
    // IMPL-SYMBOL DUPLICATION FIX (task-36 defect 1, Lead-approved direction): the impl block is a
    // CONTAINER for its members, not a second DECLARATION of the type. Publishing it under the type's
    // own name put a duplicate declaration in the project key space — `struct Foo` + `impl Foo` read as
    // TWO declarations, so the unique-bare-name rule refused every Foo (the measured 1,672-row
    // instantiates artifact and the same-file ambiguity across instantiates/exports/references/uses).
    // The block keeps a distinct qualified identity `<Type>::r#impl`; its members keep the NOMINAL type as
    // their owner (`metadata.target` below), and the `implements` edge keeps the type as its SOURCE —
    // so every observable edge surface is unchanged except the duplicate declaration itself.
    // THE CONTAINER'S QUALIFIED IDENTITY IS `<Type>::r#impl` — the impl keyword SPELLED AS A RAW
    // IDENTIFIER, which is the only legal Rust source spelling of that segment. The 2026-10-19
    // task-36 decision still holds (a container identity, never a duplicate declaration of the
    // type), but the earlier `<Type>::impl` spelling published a BARE KEYWORD SEGMENT in a symbol
    // name and as a relationship target: the M60-C name-surface gate (R1/R2, #924) measured 1,375
    // impl symbols and 35 `contains` targets named `…::impl` over the full ripgrep+cargo extent —
    // a name no Rust source can write and no consumer can spell. `r#impl` is the one spelling that
    // keeps the distinct identity AND is a rust name path (the gate accepts raw identifiers on the
    // symbol and its targets alike, so the edge still resolves: symbol and target are equal).
    const implName = nominal === null ? RUST_UNNAMED_IMPL : `${nominal}::r#impl`

    // Use SymbolKind.Impl for Rust impl blocks
    const symbol = this.createSymbol(
      implName,
      ASTEngine.SymbolKind.Impl,
      node,
      parent,
      nominal
        ? { type: "impl", target: nominal, ...(isNegativeImpl ? { negativeImpl: true } : {}) }
        : { type: "impl", implementedType: typeNode.text, ...(isNegativeImpl ? { negativeImpl: true } : {}) },
    )
    // Review 2026-12-26 (RUST-A-09): the impl block's own generic parameter list
    // (`impl<T> Holder<T>`); visibility stays private (an impl has no visibility).
    {
      const gp = this.genericParametersOf(node)
      if (gp.length > 0) symbol.genericParameters = gp
    }
    ctx.symbols.push(symbol)

    if (isNegativeImpl) {
      // Counted refusal: the trait edge is a real statement in the source, and
      // the only honest thing to publish is NOTHING (the impl asserts the trait
      // is not implemented). The container symbol above still carries
      // metadata.negativeImpl so a reader can see the block exists.
      this.noOwner(ctx, "implements:negative_impl")
    }

    if (traitNode && traitName && !isNegativeImpl) {
      const implTarget = this.extractTraitName(traitNode)
      ctx.relationships.push({
        source: nominal ?? implName,
        target: implTarget,
        type: ASTEngine.RelationshipType.Implements,
        // INCOMING_RUST: same absent-confidence defect as `calls` — 252 of 252
        // `implements` rows on this lane's corpus carried none. 1.0: the
        // `impl Trait for Type` clause names both ends.
        confidence: 1.0,
        // M59.A7 (#825): the TRAIT reference's line — the site that names the
        // target, not the implementing type's.
        ...(this.nodeLine(traitNode) ? { line_number: this.nodeLine(traitNode)! } : {}),
        metadata: {
          // THE RESOLUTION CLAIM: `impl Display for X` names a trait this file either imports, the
          // standard library's prelude supplies, or a written path names a declared crate of.
          ...this.resolutionClaimFor(implTarget, this.writtenTypePathOf(traitNode), ctx, traitNode, {
            allowImportedName: true,
            allowPrelude: true,
          }),
        },
      })
    }

    return symbol
  }

  /** Leaf type name of a trait reference: `super::Repository<User>` → `Repository`. */
  private extractTraitName(node: Node): string {
    const nameField = node.childForFieldName("name") || node.namedChild(0)
    if (nameField && nameField.type === "type_identifier") return this.canonicalIdent(nameField.text)
    if (nameField && nameField.type === "scoped_type_identifier") {
      const last = nameField.namedChild(nameField.namedChildCount - 1)
      if (last && last.type === "type_identifier") return this.canonicalIdent(last.text)
    }
    if (node.type === "type_identifier") return this.canonicalIdent(node.text)
    return this.canonicalIdent(this.stripGenerics(node.text).split("::").pop() ?? "") || node.text
  }

  private handleMod(
    node: Node,
    ctx: RustContext,
    parent: ASTEngine.UniversalSymbol | null,
  ): ASTEngine.UniversalSymbol | null {
    const name = this.extractIdentifier(node, "name")
    if (!name) return null

    const symbol = this.createSymbol(name, ASTEngine.SymbolKind.Module, node, parent, { type: "mod" })
    this.applyItemSurface(symbol, node, { generic: false })
    ctx.symbols.push(symbol)

    // M49 exports invariant: only TOP-LEVEL modules export (a fn inside
    // `pub mod network` is imported as network::connect, not bare connect —
    // the module is the importable unit). Nested-mod members ride Contains.
    if (this.isUnrestrictedPublic(node) && !parent) {
      ctx.exports.push({
        name,
        type: ASTEngine.SymbolKind.Module,
        range: symbol.range,
        isType: false,
      })
    }
    return symbol
  }

  private handleEnum(
    node: Node,
    ctx: RustContext,
    parent: ASTEngine.UniversalSymbol | null,
  ): ASTEngine.UniversalSymbol | null {
    const name = this.extractIdentifier(node, "name")
    if (!name) return null

    const symbol = this.createSymbol(name, ASTEngine.SymbolKind.Enum, node, parent, { type: "enum" })
    this.applyItemSurface(symbol, node)
    ctx.symbols.push(symbol)

    // D3: see struct export gate above.
    if (this.isUnrestrictedPublic(node) && !parent) {
      ctx.exports.push({
        name,
        type: ASTEngine.SymbolKind.Enum,
        range: symbol.range,
        isType: true,
      })
    }

    return symbol
  }

  private handleFunction(
    node: Node,
    ctx: RustContext,
    parent: ASTEngine.UniversalSymbol | null,
  ): ASTEngine.UniversalSymbol | null {
    const name = this.extractIdentifier(node, "name")
    if (!name) return null

    const isMethod =
      parent &&
      (parent.metadata?.type === "impl" ||
        parent.metadata?.type === "trait" ||
        parent.kind === ASTEngine.SymbolKind.Trait ||
        parent.kind === ASTEngine.SymbolKind.Impl)
    let isConstFn = false
    let isAsyncFn = false
    let isUnsafeFn = false
    // Review 2026-12-26 (RUST-A-05): the pinned grammar wraps `const`/`async`/`unsafe`/`extern` in
    // a `function_modifiers` node, so the old direct-child scan could never fire and every flag was
    // false. Read the modifier node's children when present, keeping the direct scan for grammars
    // that expose them directly.
    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (!c) continue
      if (c.type === "function_modifiers") {
        const mt = String(c.text)
        if (hasBareWord(mt, "const")) isConstFn = true
        if (hasBareWord(mt, "async")) isAsyncFn = true
        if (hasBareWord(mt, "unsafe")) isUnsafeFn = true
      } else if (c.type === "const") isConstFn = true
      else if (c.type === "async") isAsyncFn = true
      else if (c.type === "unsafe") isUnsafeFn = true
    }

    // Review 2026-12-26 (RUST-B-02): the FFI bridge reads brain_symbol.source_text, whose slice
    // starts at the declaration line and therefore EXCLUDES the preceding `#[no_mangle]` /
    // `#[export_name]` attribute block. The attribute is a fact the analyzer reads from the tree, so
    // it is published on the symbol metadata and the bridge can see a Rust foreign export without
    // widening every symbol's source range.
    let ffiExport = false
    let ffiExportName: string | null = null
    {
      let attrSib: Node | null = node.previousSibling
      for (let guard = 0; attrSib && guard < 12; guard++) {
        const st = String(attrSib.type)
        if (st === "line_comment" || st === "block_comment") { attrSib = attrSib.previousSibling; continue }
        if (st !== "attribute_item") break
        const at = String(attrSib.text)
        // Pure-String test (the lane's regex inventory is 0): the attribute is a `no_mangle` /
        // `export_name` spelling, bare or under the Rust 2024 `unsafe(...)` wrapper.
        if (
          at.indexOf("#[") === 0 &&
          (hasBareWord(at, "no_mangle") || hasBareWord(at, "export_name"))
        ) {
          ffiExport = true
          // The exported symbol name: `#[export_name = "renamed_c"]` exports `renamed_c` for a
          // function declared under another name (the old bridge keyed on the Rust name and
          // could never pair; RUST-X-14). Read the first string literal inside the attribute.
          if (hasBareWord(at, "export_name")) {
            const q = at.indexOf('"')
            const q2 = q >= 0 ? at.indexOf('"', q + 1) : -1
            if (q >= 0 && q2 > q + 1) ffiExportName = at.slice(q + 1, q2)
          }
        }
        attrSib = attrSib.previousSibling
      }
    }
    const symbol = this.createSymbol(
      name,
      isMethod ? ASTEngine.SymbolKind.Method : ASTEngine.SymbolKind.Function,
      node,
      parent,
      {
        type: "function",
        isConstFn,
        isAsyncFn,
        isUnsafeFn,
        ...(ffiExport ? { ffiExport: true } : {}),
        ...(ffiExportName ? { ffiExportName } : {}),
        // #612 store-phase: a rust `function_item` carries a body; a
        // `function_signature_item` does not — that node is a trait method
        // signature or an `extern "C" { fn f(); }` FFI declaration. Both used
        // to publish an indistinguishable `function` symbol, so the extern
        // declaration could win name resolution against the definition that
        // implements it in another file. (The node-type discriminator already
        // existed here for scope purposes; only the published fact was absent.)
        ...(node.type === "function_signature_item" ? { isDeclaration: true } : {}),
      },
    )

    if (isConstFn) symbol.metadata = { ...symbol.metadata, isConst: true }
    if (isAsyncFn) symbol.isAsync = true
    if (isUnsafeFn) symbol.metadata = { ...symbol.metadata, isUnsafe: true }

    symbol.visibility = this.visibilityOf(node)
    this.applyItemSurface(symbol, node)

    // Check for impl Trait return types
    const returnTypeNode = node.childForFieldName("return_type")
    if (returnTypeNode) {
      symbol.returnType = returnTypeNode.text
    }

    const typeParametersNode = node.childForFieldName("type_parameters")
    if (typeParametersNode) {
      symbol.genericParameters = [typeParametersNode.text]
    }

    // T1 family contract: per-symbol cyclomatic complexity (was absent).
    symbol.complexity = this.functionComplexityRust(node)

    const parametersNode = node.childForFieldName("parameters")
    if (parametersNode) {
      const params: ASTEngine.Parameter[] = []
      for (let i = 0; i < parametersNode.namedChildCount; i++) {
        const p = parametersNode.namedChild(i)
        if (p && (p.type === "parameter" || p.type === "self_parameter")) {
          // 'self_token' is not a serialized FIELD in this grammar - the
          // self_parameter NODE itself is the fallback (its text is '&self').
          const pName = p.childForFieldName("pattern") ||
            (p.type === "self_parameter" ? p : null)
          const pType = p.childForFieldName("type")
          // R7 (M60 standing rule, enforced by G1): when a fallback has nothing
          // truthful to say, the honest state is ABSENCE, not the string
          // "unknown" — a literal in a name-bearing field becomes a parameter
          // row no source contains, which every consumer downstream can then
          // match, count and display. A self parameter's name IS `self` (the
          // grammar's self_parameter node is its own fallback, and stripping
          // `&`/`mut ` from its text leaves exactly that), so the only shape
          // that can reach the absence path is a `parameter` with no pattern:
          // an ERROR-recovered heading, which is skipped rather than named.
          const typeText = pType ? pType.text : "any"
          // Review 2026-12-26 (RUST-A-12): a DESTRUCTURING parameter (`fn f((a, b): (u32, u32))`,
          // `Foo(a, b): Foo`, `S { a, b }: S`) has no single name — the old code published the WHOLE
          // pattern text as a parameter name (`"(a, b)"`) and kept `_` as a name. Split the pattern
          // into its own bound identifiers, one parameter row each; `_` names nothing.
          if (pName && pName.type !== "identifier" && pName.type !== "self" && pName.type !== "self_parameter") {
            for (const id of this.patternIdentifiers(pName)) {
              if (id && id !== "_") params.push({ name: id, type: typeText })
            }
          } else {
            const name = pName ? pName.text.replace("&", "").replace("mut ", "").trim() : ""
            if (name && name !== "_") params.push({ name, type: typeText })
          }
        }
      }
      if (params.length > 0) symbol.parameters = params
    }

    ctx.symbols.push(symbol)

    // M49 exports invariant: free fns export only at true file top level
    // (no parent at all). A `pub fn` inside `pub mod network` is imported
    // as network::connect — the module is the unit; module members ride
    // Contains. isMethod already excludes impl/trait fns.
    // RUST-D43 (2026-11-27): a declaration INSIDE an `extern "C" { … }` block
    // is not a definition here and not this file's publication — `pub fn
    // strlen(..)` in an extern block declares a symbol libc provides. Publishing
    // it in `exports` claimed this module publishes `strlen`, which is false;
    // the symbol stays (isDeclaration: true) so the call inside the file still
    // resolves. Measured 0 sites on the admitted population; kept so the
    // statement is never inverted on the cross-language surface.
    if (
      this.isUnrestrictedPublic(node) &&
      !isMethod &&
      !parent &&
      !this.insideExternBlock(node)
    ) {
      ctx.exports.push({
        name,
        type: ASTEngine.SymbolKind.Function,
        range: symbol.range,
        isType: false,
      })
    }

    return symbol
  }

  /** R1: file-visible VALUE names mapped to owner sets ("" = file scope).
   *  Kinds that name run-time entities readable bare: Constant
   *  (const/static), Function (callbacks), EnumMember (variants),
   *  Struct/Enum/Union/Type (constructors and unit values). Modules,
   *  macros, traits, methods, properties never resolve bare. Function
   *  bodies and const/static bodies contribute no declarations (locals);
   *  impl/trait members are associated items (never bare-readable).
   *  Use-imported leaves resolve file-wide (imports bind names too). */
  private collectValueOwners(
    rootNode: Node,
    owners: Map<string, Set<string>>,
  ): void {
    const add = (name: string | null, modOwners: string[]): void => {
      if (!name) return
      let s = owners.get(name)
      if (!s) {
        s = new Set<string>()
        owners.set(name, s)
      }
      if (modOwners.length === 0) s.add("")
      else for (const m of modOwners) s.add(m)
    }
    const leftmostId = (n: Node | null): string | null => {
      let cur = n
      while (cur) {
        if (cur.type === "identifier") return cur.text
        // M14.0.F1 (#880): `declarator` is a C/C++ field and this grammar
        // declares none — the old `childForFieldName("declarator")` was copied
        // from the cpp lane, could never match, and the named-child step below
        // carried the walk. Stated once, without the dead probe.
        cur = cur.namedChild(0)
      }
      return null
    }
    const stack: Array<{ n: Node; mods: string[]; inFn: boolean; inImpl: boolean }> = [
      { n: rootNode, mods: [], inFn: false, inImpl: false },
    ]
    while (stack.length > 0) {
      const { n, mods, inFn, inImpl } = stack.pop()!
      const t = n.type
      if (t === "mod_item") {
        const nm = n.childForFieldName("name")?.text
        const body = n.namedChild(n.namedChildCount - 1)
        const hasBody = !!body && body.type === "declaration_list"
        if (nm && hasBody) {
          for (let i = n.namedChildCount - 1; i >= 0; i--) {
            const c = n.namedChild(i)
            if (c) stack.push({ n: c, mods: [...mods, nm], inFn, inImpl })
          }
          continue
        }
      } else if (t === "function_item") {
        // Impl/trait members are associated (never bare-readable); free
        // functions (file or module scope) are values (callbacks).
        if (!inImpl) {
          const nm = n.childForFieldName("name")?.text
          if (nm) {
            if (mods.length === 0) add(nm, [])
            else add(nm, mods)
          }
        }
        for (let i = n.namedChildCount - 1; i >= 0; i--) {
          const c = n.namedChild(i)
          if (c) stack.push({ n: c, mods, inFn: true, inImpl })
        }
        continue
      } else if (t === "impl_item" || t === "trait_item") {
        for (let i = n.namedChildCount - 1; i >= 0; i--) {
          const c = n.namedChild(i)
          if (c) stack.push({ n: c, mods, inFn, inImpl: true })
        }
        continue
      } else if (!inFn && (t === "const_item" || t === "static_item")) {
        const nm = n.childForFieldName("name")?.text ?? leftmostId(n)
        if (nm && nm !== "_" && !inImpl) add(nm, mods)
        // Bodies hold no file-visible declarations; still descend for
        // nested mods (a mod inside a const body is legal, if bizarre).
        for (let i = n.namedChildCount - 1; i >= 0; i--) {
          const c = n.namedChild(i)
          if (c) stack.push({ n: c, mods, inFn: true, inImpl })
        }
        continue
      } else if (
        !inFn && !inImpl &&
        (t === "struct_item" || t === "enum_item" || t === "union_item" || t === "type_item")
      ) {
        const nm = n.childForFieldName("name")?.text
        if (nm) add(nm, mods)
      } else if (t === "enum_variant") {
        // Variants are global constants (C parity) — but mod-scoped when
        // nested, so reads outside the module stay silent.
        const nm = n.childForFieldName("name")?.text ?? n.namedChild(0)?.text
        if (nm && !inFn) add(nm, mods)
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) stack.push({ n: c, mods, inFn, inImpl })
      }
    }
  }

  /** R1: leaf names bound by one `use` (alias-aware, self-aware). Mirrors
   *  handleUseDeclaration's leaf logic without building ImportInfo rows. */
  private useLeafNames(node: Node): string[] {
    const out: string[] = []
    const walk = (n: Node | null): void => {
      if (!n) return
      if (n.type === "identifier" || n.type === "type_identifier") {
        // A bare `use foo;` binds foo.
        if (n.parent && (n.parent.type === "use_declaration" || n.parent.type === "use_list")) out.push(n.text)
        return
      }
      // R11 (rust extreme review): a scoped single-leaf path binds its
      // LEAF (`use std::io::Read` binds Read — previously NOTHING was
      // bound, so every read of a plain-path import stayed silent while
      // braced/aliased imports resolved; the import ROW was recorded
      // correctly, only the R1 name set missed it). Only the last segment
      // binds (intermediate modules are not values); do not recurse inside
      // (the inner path segments bind nothing). A scoped path that is the
      // PREFIX of a brace group (`use foo::bar::{a}`) binds nothing — the
      // group leaves bind on their own; only direct paths and group leaves.
      if (n.type === "scoped_identifier") {
        const par = n.parent
        if (par && (par.type === "use_declaration" || par.type === "use_list")) {
          const last = n.namedChild(n.namedChildCount - 1)
          if (last && (last.type === "identifier" || last.type === "type_identifier")) {
            const t = last.text
            if (t && t !== "self" && t !== "super" && t !== "crate") out.push(t)
          }
        }
        return
      }
      if (n.type === "use_as_clause") {
        const alias = n.childForFieldName("alias") || n.namedChild(n.namedChildCount - 1)
        if (alias) out.push(alias.text)
        return
      }
      if (n.type === "self") return
      for (let i = 0; i < n.namedChildCount; i++) {
        const c = n.namedChild(i)
        if (c) walk(c)
      }
    }
    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (c && c.type !== "visibility_modifier" && c.type !== "use" && c.type !== "crate") walk(c)
    }
    return out
  }

  /** A field expression that IS the callee of a call is a METHOD call, not a
   *  field read — `self.items.push`, and also the turbofish spelling
   *  `it.map::<u8>()`, which wraps the callee in a `generic_function` node.
   *
   *  RUST-D40 (2026-11-27): the guard below tested the IMMEDIATE parent, so it
   *  saw the plain call and missed every turbofish one: `collect::<Vec<_>>()`
   *  published `uses -> collect` — a METHOD name in a field-read slot, a
   *  relationship the language does not state and no member of the type could
   *  ever match. MEASURED 606 such rows over the admitted population (830
   *  turbofish callee sites, of which 606 had no same-named real field read to
   *  collapse into via the pair dedup). The call_expression branch already owns
   *  the edge; this guard is a guard on the PUSH, never on the traversal.
   *
   *  web-tree-sitter returns fresh wrappers per access, so callee identity is
   *  compared by source span, never by object identity. */
  private isCallCalleeOf(node: Node): boolean {
    let cur: Node = node
    for (let guard = 0; guard < 4; guard++) {
      const par = cur.parent
      if (!par) return false
      if (par.type === "generic_function") {
        const fn = par.childForFieldName("function")
        if (!fn || fn.startIndex !== cur.startIndex) return false
        cur = par
        continue
      }
      if (par.type === "call_expression") {
        const fn = par.childForFieldName("function")
        return !!fn && fn.startIndex === cur.startIndex
      }
      return false
    }
    return false
  }

  /** R1: per-function bound names (parameters + all pattern bindings in the
   *  body, closures folded in). Keyed by function_item startIndex. */
  /** R1: enclosing inline-module names for one node (outermost first). */
  private enclosingMods(node: Node | null): string[] {
    const out: string[] = []
    let cur = node ? node.parent : null
    while (cur) {
      if (cur.type === "mod_item") {
        const nm = cur.childForFieldName("name")?.text
        if (nm) out.unshift(nm)
      }
      cur = cur.parent
    }
    return out
  }

  /**
  /**
   * THE NAME of the nearest enclosing DECLARATION — the source a `references` row from inside a
   * generic parameter list is written from. An `impl` block has no `name` field of its own, so its
   * source is the implemented type's nominal name (exactly what `Self` resolves to), which is the
   * identity the rest of this analyzer's impl-block edges already use.
   */
  private enclosingNamedItem(node: Node): string | null {
    let cur: Node | null = node.parent
    for (let guard = 0; cur && guard < 32; guard++) {
      const t = cur.type
      if (t === "impl_item") return this.implSelfNameOfImpl(cur)
      if (
        t === "function_item" || t === "function_signature_item" || t === "struct_item" || t === "union_item" ||
        t === "enum_item" || t === "trait_item" || t === "type_item" || t === "associated_type" ||
        t === "const_item" || t === "static_item" || t === "mod_item"
      ) {
        const nm = cur.childForFieldName("name")
        if (nm && nm.text) return nm.text
        return null
      }
      cur = cur.parent
    }
    return null
  }

  /**
   * THE FILES a file module (`mod x;`) may be defined by — the candidate list the `importProjectFile`
   * claim is statted against. Rust's own arithmetic, spelled out rather than guessed:
   *
   *   lib.rs / main.rs / mod.rs      ->  <dir>/x.rs                  ·  <dir>/x/mod.rs
   *   any other file (Rust 2018)     ->  <dir>/<stem>/x.rs           ·  <dir>/<stem>/x/mod.rs
   *     …and the Rust 2015 spelling   ->  <dir>/x.rs                 ·  <dir>/x/mod.rs
   *   inside an inline `mod a { … }` -> the same, under `<dir>[/<stem>]/a/`
   *   `#[path = "…"] mod x;`        ->  the WRITTEN path, relative to the file's directory (the
   *                                    Rust reference's rule for a path attribute outside an inline
   *                                    module block), which overrides every convention above
   *
   * BOTH CONVENTIONS ARE LISTED because the corpus carries both, and `confirmModuleFile` answers a
   * question about FILES: which spelling the compiler will pick does not change the fact that the
   * project has one of them. MEASURED 2026-11-27 on the 422-file stride sample: 218 of 218 file
   * modules resolve to an existing file under this list, 0 miss.
   */
  private rustModFileCandidates(modName: string, modNode: Node, filePath: string): string[] {
    const dir = path.dirname(filePath)
    const leaf = path.basename(filePath)
    const isModRs = leaf === "mod.rs" || leaf === "lib.rs" || leaf === "main.rs"
    const stem = leaf.endsWith(".rs") ? leaf.slice(0, -3) : leaf
    const mods = this.enclosingMods(modNode)
    const childBase = isModRs ? dir : path.join(dir, stem)
    const mountDir = mods.length > 0 ? path.join(childBase, ...mods) : childBase
    const attrPath = this.modPathAttribute(modNode)
    if (attrPath !== null) {
      // `#[path]` wins: the written file IS the module's body, whatever the convention says.
      return [path.resolve(mods.length > 0 ? path.join(dir, ...mods) : dir, attrPath)]
    }
    const out: string[] = [path.join(mountDir, `${modName}.rs`), path.join(mountDir, modName, "mod.rs")]
    if (!isModRs && mods.length === 0) {
      out.push(path.join(dir, `${modName}.rs`), path.join(dir, modName, "mod.rs"))
    }
    return out
  }

  /**
   * THE `#[path = "…"]` A `mod` ITEM CARRIES, or `null`. An outer attribute is the mod's own
   * PREVIOUS SIBLING in this grammar, and the value is the attribute's string literal — read from the
   * tree (the `attribute` node's argument list) rather than from the attribute's text.
   */
  private modPathAttribute(modNode: Node): string | null {
    let sib: Node | null = modNode.previousSibling
    for (let guard = 0; sib && guard < 8; guard++) {
      const st = String(sib.type)
      if (st === "line_comment" || st === "block_comment") { sib = sib.previousSibling; continue }
      if (st !== "attribute_item") return null
      const attr = sib.namedChild(0)
      const nameNode = attr ? (attr.childForFieldName?.("path") ?? attr.namedChild(0)) : null
      if (nameNode && String(nameNode.text) === "path" && attr) {
        // Review 2026-12-26 (RUST-A-08): this grammar's `attribute` is
        // `attribute -> identifier path, string_literal value` — there is no `arguments` field and
        // the value is the SECOND named child itself, not a wrapper containing string literals.
        // The old code read `attr.namedChild(1)` (the string_literal) and then searched ITS
        // children for a `string_literal`, never finding one, so `#[path = "…"] mod y;` never
        // claimed its module file.
        for (let k = 0; k < attr.namedChildCount; k++) {
          const c = attr.namedChild(k)
          if (c && c.type === "string_literal") {
            const raw = c.text
            return raw.length >= 2 ? raw.slice(1, -1) : raw
          }
        }
      }
      sib = sib.previousSibling
    }
    return null
  }

  /**
   * THE SCOPE KEY a `use` binding and a read share: the enclosing inline-module path, outermost
   * first, joined with `::`; `""` is file (crate-root) scope.
   */
  private scopeKeyOf(node: Node): string {
    const mods = this.enclosingMods(node)
    return mods.length === 0 ? "" : mods.join("::")
  }

  /**
   * THE SCOPE-BOUND `use` MAP — scope key -> (bound name -> the module PATH the `use` names).
   *
   * WHAT IT IS FOR: `metadata.importedName` ("this target is a NAME this file's own `use` brings into
   * scope, from `specifier`"). For Rust that is the honest terminal state of a bare name whose
   * declaration lives outside the run — a crate dependency or `std` — because the FILE states the
   * binding itself. It is the same claim python, dart, cpp and the JS lanes use, verified by the
   * arbiter from the run's own import evidence, and it never raises `resolved`.
   *
   * TWO EXCLUSIONS, BOTH OF THEM THE LANGUAGE'S RULES RATHER THAN CONVENIENCE:
   *   · a FUNCTION-LOCAL `use` binds inside that function and nothing outside it, so it is not
   *     recorded — a module-scope read of the same spelling is a different name;
   *   · the wildcard item `*` binds no name this file can list (`use foo::*` — the names arrive at
   *     compile time), so it contributes nothing and a claim is never built from it.
   * A `use …::self` leaf binds the module's own name (`use std::io::{self}` binds `io`), which
   * `rustImportRows` already spells as the item, so it is recorded like any other binding.
   */
  private collectUseBindings(
    rootNode: Node,
    out: Map<string, Map<string, string>>,
    fnOut?: Map<number, Map<string, string>>,
  ): void {
    const walk: Node[] = [rootNode]
    while (walk.length > 0) {
      const n = walk.pop()!
      if (n.type === "use_declaration") {
        // Function-local `use` binds only inside its function (Review 2026-12-26, RUST-A-06):
        // recorded in `fnOut` keyed by the enclosing function's startIndex for the read-side
        // resolvability test; module-scope uses stay in the scope-keyed map.
        if (this.hasAncestor(n, "function_item", ["mod_item", "impl_item", "trait_item"])) {
          if (fnOut) {
            let fn: Node | null = n.parent
            while (fn && fn.type !== "function_item") fn = fn.parent
            if (fn) {
              let scope = fnOut.get(fn.startIndex)
              if (!scope) fnOut.set(fn.startIndex, (scope = new Map()))
              for (const row of this.rustImportRows(n)) {
                if (!row.module) continue
                for (const item of row.items) {
                  if (!item || item === "*" || item === "_" || item.length === 0) continue
                  if (!scope.has(item)) scope.set(item, row.module)
                }
              }
            }
          }
        } else {
          const key = this.scopeKeyOf(n)
          for (const row of this.rustImportRows(n)) {
            if (!row.module) continue
            let scope = out.get(key)
            if (!scope) out.set(key, (scope = new Map()))
            for (const item of row.items) {
              if (!item || item === "*" || item === "_" || item.length === 0) continue
              if (!scope.has(item)) scope.set(item, row.module)
            }
          }
        }
        continue
      }
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) walk.push(c)
      }
    }
  }

  /**
   * Review 2026-12-26 (RUST-A-06): is `name` BOUND BY A `use` IN AN ENCLOSING SCOPE of `node`?
   *
   * Rust's rule is the module tree: a file-scope `use` binds in the crate root and in every inline
   * module below it; an inline module's `use` binds only inside that module; a function's `use`
   * binds only inside that function. Ascending module prefixes (longest -> shortest) is therefore
   * the language's scoping rule, not a heuristic. A name imported in `mod b` never resolves in a
   * sibling `mod a`, which the old flat leaf set asserted it did.
   */
  private useBoundInScope(ctx: RustContext, node: Node, name: string): boolean {
    let fn: Node | null = node
    while (fn && fn.type !== "function_item") fn = fn.parent
    if (fn && ctx.fnUseBindings.get(fn.startIndex)?.has(name)) return true
    const mods = this.enclosingMods(node)
    for (let len = mods.length; len >= 0; len--) {
      const key = len === 0 ? "" : mods.slice(0, len).join("::")
      if (ctx.useBindings.get(key)?.has(name)) return true
    }
    return false
  }

  /**
   * THE WRITTEN PATH a type leaf was spelled with — `std::fmt::Display` for the `Display` leaf of a
   * `scoped_type_identifier`, `serde_json::Value` for a qualified `Value`, and `null` for a bare
   * `Value`. Only PATH-wrapper nodes are climbed: a generic ARGUMENT list (`Vec<Foo>`) is not the
   * path of its own arguments, and a reference/pointer/tuple wrapper is syntax around the type, not
   * a path.
   *
   * WHY IT MATTERS: a `references`/`implements`/`extends` target is the LEAF (the family's
   * leaf-target contract), while the evidence for WHERE that leaf comes from is the path the author
   * wrote. Climbing it is what lets a `packageScope` claim name the crate (`anyhow::Error` -> the
   * `anyhow` dependency) without respelling the target.
   */
  private writtenTypePathOf(leaf: Node): string | null {
    // THE NODE ITSELF MAY BE THE PATH. A caller that hands this the whole `fmt::Display` trait node
    // (the implements/extends emitters do) used to get null, because the climb started at its PARENT
    // and found nothing scoped there — measured 2026-11-28: `impl fmt::Display for X` published
    // `implements -> Display` with no claim while the same file's `&fmt::Formatter` parameter was
    // claimed. A path is a path whether the caller passed its leaf or its root.
    if (leaf.type === "scoped_type_identifier" || leaf.type === "scoped_identifier" || leaf.type === "qualified_type") {
      return leaf.text.includes("::") ? leaf.text : null
    }
    // Review 2026-12-27 (RUST-E-14): a GENERIC wrapper (`generic_type` -> scoped_type_identifier
    // `de::MapAccess<'de>` in `impl<'de> de::MapAccess<'de> for A`) carries the path in its inner
    // `type` child. The old climb started at its parent, so the scoped path inside a generic was
    // never found and the implements edge published no importedName/packageScope claim.
    {
      let g: Node | null = leaf
      let guard = 0
      while (g && guard++ < 8) {
        if (g.type === "generic_type") {
          const inner: Node | null = g.childForFieldName("type") ?? g.namedChild(0)
          if (inner && (inner.type === "scoped_type_identifier" || inner.type === "scoped_identifier" || inner.type === "qualified_type")) {
            return inner.text.includes("::") ? inner.text : null
          }
          g = inner
          continue
        }
        break
      }
    }
    let top: Node | null = null
    let cur: Node | null = leaf.parent
    for (let guard = 0; cur && guard < 8; guard++) {
      const t = cur.type
      if (t === "scoped_type_identifier" || t === "scoped_identifier" || t === "qualified_type") {
        top = cur
        cur = cur.parent
        continue
      }
      break
    }
    if (!top) return null
    const text = top.text
    return text.includes("::") ? text : null
  }

  /**
   * IS THIS CRATE ROOT NAME A MODULE OF THE PROJECT ITSELF? `use foo::Bar` is resolved under Rust's
   * uniform paths against a CRATE or against a top-level MODULE the crate declares, so the claim
   * `packageScope = {package: "foo"}` is only true when `foo` is a dependency rather than a module of
   * this crate. The test is the module-file rule the import claims already use: a `<crate src root>/foo.rs`
   * or `<crate src root>/foo/mod.rs` makes `foo` LOCAL.
   */
  private isLocalModuleRoot(root: string, ctx: RustContext): boolean {
    if (ctx.crateSourceRoot.length === 0 || root.length === 0) return false
    const stem = path.join(ctx.crateSourceRoot, root)
    return isFile(stem + ".rs") || isFile(path.join(stem, "mod.rs"))
  }

  /**
   * THE RESOLUTION CLAIM for one edge — the last review's answer to the wall, built from evidence a
   * ONE-FILE analyzer actually holds, in priority order. Every branch states a fact about THIS FILE
   * or about the CHECKOUT's own manifest; none renames a target and none invents a declaration.
   *
   *   1. `importedName` — the target is a name this file's own `use` binds IN THIS SCOPE. The
   *      strongest available statement for a bare name: the source text says where it comes from.
   *      The arbiter verifies it against the run's own import evidence and it NEVER raises
   *      `resolved`; it also never displaces a name-model answer (read only where the project
   *      declares nothing under that name), so an internal cross-file name keeps its chance to
   *      resolve.
   *   2. `packageScope` — the written path's ROOT is a dependency the file's governing `Cargo.toml`
   *      declares. A statement about the CHECKOUT, verified by the arbiter against the same manifest
   *      (`Cargo.toml` `[dependencies]`/`[dev-dependencies]`/`[build-dependencies]`). Refused for
   *      `crate`/`self`/`super` (relative anchors), `std`/`core`/`alloc` (the namespace claim's
   *      business), a WORKSPACE-MEMBER crate (a crate of this project, which is internal), and a
   *      top-level LOCAL module of the same name (uniform paths make the module the dependency).
   *   3. `languageNamespace` — the target is one of the LANGUAGE's own built-in attributes or
   *      standard-library prelude names, from a CLOSED documented list (`RUST_BUILTIN_ATTRIBUTES` /
   *      `RUST_PRELUDE_NAMES`). Emitted with `languageNamespacePolicy: "strict-absent"` so a project
   *      that declares its own `test`/`Vec`/`Debug` keeps its declaration's resolution.
   *
   * Returns `{}` when no branch applies — a claim nobody can check is worse than an unresolved row,
   * which is why the std-rooted qualified spellings (`std::fmt::Display`) are left alone: their
   * target is a LEAF, and a namespace claim on a leaf cannot be verified by the list.
   */
  private resolutionClaimFor(
    target: string,
    pathSpelling: string | null,
    ctx: RustContext,
    node: Node,
    opts: {
      allowImportedName?: boolean
      allowPrelude?: boolean
      allowBuiltinAttribute?: boolean
      /**
       * LET A BARE NAME BE TESTED AGAINST THE MANIFEST. A bare attribute name (`#[serde(rename)]`) IS
       * the derive-helper crate's name, so the project's manifest is the only evidence class that can
       * speak for it. A bare CALL or TYPE name is not a crate (`clone` names a method), so every other
       * site leaves this off and only path-shaped spellings reach the manifest branch.
       */
      allowBarePackageScope?: boolean
    } = {},
  ): Record<string, unknown> {
    if (!target) return {}
    const bare = isIdentifierAscii(target)
    // (1) THE FILE'S OWN `use` BINDING (review 2026-12-26, RUST-A-06): a function's own `use`
    // first, then each ENCLOSING module prefix (longest -> shortest) — Rust binds a `use` in the
    // module that writes it and every inline module below it. The old single lookup used only
    // the innermost scope key, so `mod x { use ...; mod y { ...read... } }` found no evidence.
    if (bare && opts.allowImportedName === true) {
      let fn: Node | null = node
      while (fn && fn.type !== "function_item") fn = fn.parent
      const fnSpecifier = fn ? ctx.fnUseBindings.get(fn.startIndex)?.get(target) : undefined
      let specifier = fnSpecifier
      if (specifier === undefined) {
        const mods = this.enclosingMods(node)
        for (let len = mods.length; len >= 0; len--) {
          const key = len === 0 ? "" : mods.slice(0, len).join("::")
          const found = ctx.useBindings.get(key)?.get(target)
          if (found !== undefined) { specifier = found; break }
        }
      }
      if (specifier !== undefined && specifier.length > 0) {
        return { importedName: { specifier, name: target } }
      }
    }
    // (2) THE WRITTEN PATH'S ROOT — the strongest evidence a one-file analyzer holds, and since
    // RUST-D46/D47 it answers in THREE ways rather than one:
    //
    //   (2a) THE ROOT IS A SYSTEM CRATE (`std::fmt::Formatter`, `std::collections::HashMap`,
    //        `core::fmt::Display`, `alloc::vec::Vec`). The source SPELLED the origin; `std`/`core`/
    //        `alloc` cannot be shadowed by a crate (a crate may not be named `std`), so the leaf
    //        names a symbol of the language's own library. Before this branch the row carried NO
    //        claim at all, because the target is a LEAF and a leaf has no root for the arbiter to
    //        check — MEASURED 274 of the 879 unresolved `references` rows on the admitted
    //        population are exactly this shape, and it is the lane's largest claimable class.
    //
    //   (2b) THE ROOT IS A LOCAL NAME THIS FILE'S OWN `use` BINDS, and the IMPORT's specifier is
    //        system-rooted (`use std::fmt;` then `fmt::Formatter`) — the same statement, with the
    //        import as its evidence instead of the path. MEASURED 25 rows.
    //
    //   (2c) THE ROOT (or the bound import's specifier root) IS A DECLARED DEPENDENCY of the file's
    //        governing manifest — `serde_json::Value`, and `use tokio::sync::oneshot;` then
    //        `oneshot::Sender`. The arbiter verifies this against the manifest itself, so it is the
    //        one arm here with a project-side check. MEASURED 70 rows waited on the import-alias
    //        half alone.
    //
    // WHAT THE SYSTEM-ROOT CLAIM ASSERTS, AND WHAT FALSIFIES IT. The claim's list carries the
    // written root AND the target symbol, because the arbiter's namespace check compares the
    // TARGET's segments against the declared list and a leaf has no root. The statement being
    // published is therefore "this leaf was written behind a system-crate root in this row", and the
    // falsifier is the row's OWN spelling: `script/m14/rust-std-path-claim-verify.ts` re-derives the
    // written root from the tree for every claimed row and fails on any row whose root is not
    // `std`/`core`/`alloc` (or whose import does not lead to one). A reference to a system crate's
    // symbol is a fact the COMPILER checks, not this analyzer: code that writes `std::x::Y` and
    // compiles has named a symbol of `std`.
    //
    // Every arm keeps `strict-absent`: where the project DECLARES the name, the name model's answer
    // stands and no claim displaces it.
    const manifestCandidate = opts.allowBarePackageScope === true && bare ? target : null
    const spelling = pathSpelling !== null && pathSpelling.length > 0 ? pathSpelling : manifestCandidate
    if (spelling !== null) {
      const root = pathRootOf(spelling)
      const relative = root === "crate" || root === "self" || root === "super"
      const localModule = root.length > 0 && this.isLocalModuleRoot(root, ctx)
      // The `use` that binds this path's first segment IN THIS SCOPE — `use std::fmt;` binds `fmt`,
      // `use tokio::sync::oneshot;` binds `oneshot`. Null when nothing binds it (a bare crate name
      // still works through the direct-dependency arm below).
      // Review 2026-12-27 (RUST-E-05): the `use` that binds the written path's FIRST SEGMENT is
      // read through the SAME enclosing-scope prefix chain the importedName branch uses. Reading
      // only the node's own scope missed `mod a { use std::fmt; mod b { fn f(x: fmt::Formatter)
      // {} } }`, where `fmt` is bound in `a` and the nested module sees it through the hierarchy.
      let boundSpecifier: string | null = null
      if (root.length > 0) {
        let fnN: Node | null = node
        while (fnN && fnN.type !== "function_item") fnN = fnN.parent
        const fnS = fnN ? ctx.fnUseBindings.get(fnN.startIndex)?.get(root) : undefined
        if (fnS !== undefined) boundSpecifier = fnS
        else {
          const mods = this.enclosingMods(node)
          for (let len = mods.length; len >= 0 && boundSpecifier === null; len--) {
            const key = len === 0 ? "" : mods.slice(0, len).join("::")
            const found = ctx.useBindings.get(key)?.get(root)
            if (found !== undefined) boundSpecifier = found
          }
        }
      }
      const specifierRoot = boundSpecifier !== null ? pathRootOf(boundSpecifier) : ""
      const specifierIsSystem = RUST_SYSTEM_NAMESPACES.includes(specifierRoot as (typeof RUST_SYSTEM_NAMESPACES)[number])
      const rootIsSystem = RUST_SYSTEM_NAMESPACES.includes(root as (typeof RUST_SYSTEM_NAMESPACES)[number])
      if (!relative && !localModule && root.length > 0 && (rootIsSystem || specifierIsSystem)) {
        // A prelude name keeps the PRELUDE claim (the stronger closed list) even when the source
        // also wrote its path — one row, one claim, and the list that documents it best.
        if (bare && opts.allowPrelude === true && RUST_PRELUDE_NAME_SET.has(target)) {
          return {
            languageNamespace: [target],
            languageNamespacePolicy: "strict-absent",
            languageClaimSet: "rust-std-prelude",
          }
        }
        return {
          languageNamespace: [target, ...RUST_SYSTEM_NAMESPACES],
          languageNamespacePolicy: "strict-absent",
          languageClaimSet: "rust-std-path",
          languageNamespaceWrittenRoot: rootIsSystem ? root : specifierRoot,
        }
      }
      if (
        !relative &&
        !localModule &&
        root.length > 0 &&
        !ctx.internalCrateNames.has(root)
      ) {
        // The direct crate root (`serde_json::Value`), then the import-alias form
        // (`use tokio::sync::oneshot;` + `oneshot::Sender`) — the same statement about the
        // project's manifest, reached through the name the file actually binds.
        const manifestSpelling =
          ctx.cargoDependencyNames.get(root) ??
          (specifierRoot.length > 0 ? ctx.cargoDependencyNames.get(specifierRoot) : undefined)
        if (manifestSpelling !== undefined) {
          return { packageScope: { package: manifestSpelling, name: target } }
        }
      }
    }
    // (3) THE LANGUAGE'S CLOSED SETS.
    if (bare && opts.allowBuiltinAttribute === true && RUST_BUILTIN_ATTRIBUTE_SET.has(target)) {
      return {
        languageNamespace: [target],
        languageNamespacePolicy: "strict-absent",
        languageClaimSet: "rust-builtin-attribute",
      }
    }
    if (bare && opts.allowPrelude === true && RUST_PRELUDE_NAME_SET.has(target)) {
      return {
        languageNamespace: [target],
        languageNamespacePolicy: "strict-absent",
        languageClaimSet: "rust-std-prelude",
      }
    }
    return {}
  }

  /** R1: identifiers bound by one PATTERN subtree. In DECLARATION
   *  positions (let/param/for/let-condition patterns) every lowercase
   *  identifier binds, and UPPERCASE ones bind too (the grammar declares —
   *  `let G`, `fn f(G)`). In MATCH positions (arms, or-patterns) lowercase
   *  binds but UPPERCASE is a path pattern (`None`, `RED`) — reported via
   *  `uses` when the probe says resolvable, otherwise bound (harmless).
   *  Tuple-struct HEADS (`Some` in `Some(v)`) never bind anywhere — they
   *  name the constructor (emitted as uses when resolvable). Accepted
   *  residual: UPPERCASE locals read as uses when a same-named global
   *  exists AND the binding sits in match position. */
  private collectPatternIds(
    node: Node | null,
    out: Set<string>,
    resolves: (name: string) => boolean,
    isDecl: boolean,
  ): void {
    if (!node) return
    if (node.type === "identifier" || node.type === "shorthand_field_identifier") {
      // Review 2026-12-26 (RUST-A-07): `let P { x, w } = p` and `match p { P { x, w } => … }` parse
      // the shorthand bindings as `field_pattern -> shorthand_field_identifier`, which the old
      // identifier-only test skipped — so a same-named file const/fn turned every local read into
      // a spurious `uses` edge.
      const nm = node.text
      if (!nm || nm === "_" || nm.startsWith("$")) return
      const first = nm.charCodeAt(0)
      if (first >= 65 && first <= 90 && !isDecl && resolves(nm)) return
      out.add(nm)
      return
    }
    // Type/namespace positions never bind values. (self/Self/super/crate
    // are filtered by the caller/emission gate, not here.)
    if (
      node.type === "type_identifier" || node.type === "scoped_identifier" ||
      node.type === "field_identifier" || node.type === "lifetime" ||
      node.type === "primitive_type"
    ) return
    if (node.type === "tuple_struct_pattern") {
      // First child is the constructor path — never a binding.
      for (let i = 1; i < node.namedChildCount; i++) {
        const c = node.namedChild(i)
        if (c) this.collectPatternIds(c, out, resolves, isDecl)
      }
      return
    }
    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (c) this.collectPatternIds(c, out, resolves, isDecl)
    }
  }

  /** R1: per-function bound-name sets. The uppercase path-pattern rule
   *  needs resolvability: probe = file-scope owners, use-imported leaves,
   *  or the function's own enclosing modules. */
  /**
   * RUST-D45 — THE TYPE THE SOURCE WRITES FOR A LOCAL BINDING, per function body.
   *
   * ## Why this is not inference
   *
   * `self.m()` and `Self::m()` already publish `<ImplType>::<member>` because the receiver's type is
   * fixed at PARSE time (`selfReceiverImplType`). `fn f(p: &Parser) { p.parse() }` is the same kind
   * of fact: the parameter's type is WRITTEN, one token to the right of the name. Nothing here reads
   * a value, an initializer or a return type — a receiver whose type is not spelled in the source
   * keeps the bare leaf it has always had (the measured-75%-wrong `arbitraryTwin` class stays out).
   *
   * ## What it refuses, and why each refusal is not a limitation to fix later
   *
   *   * A name bound MORE THAN ONCE in one body — two annotations of different types, or an
   *     annotation plus an untyped `let`/`for`/closure binding — is recorded as a CONFLICT (`null`)
   *     and never answers. Rust shadowing makes a later binding win, so one map keyed by name cannot
   *     say which binding a given call site sees; refusing is the honest state.
   *   * A type the source writes as a TUPLE, ARRAY, SLICE, FN POINTER, `dyn`, `impl` or `_` shape has
   *     no leaf to name (the rule `nominalTypeNode` already applies to impls) — `null`.
   *   * A generic PARAMETER (`p: T`) is not a type: `T::m` would put a parameter in a name slot, the
   *     class RUST-D41 removed from blanket impls. Refused by `localReceiverTypeOf`.
   *
   * The consumer (`publishQualifiedCallTargets`) applies ONE more test before any target changes:
   * this file must DECLARE the exact `<Type>::<member>` key. A wrong entry here can therefore only
   * fail to match — it can never re-spell an edge onto a key the file does not publish.
   */
  /** One traversal yields every `function_item` in document order (review 2026-12-27, RUST-E-13). */
  private collectFunctionItems(rootNode: Node): Node[] {
    const fns: Node[] = []
    const stack: Node[] = [rootNode]
    while (stack.length > 0) {
      const n = stack.pop()!
      if (n.type === "function_item") fns.push(n)
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) stack.push(c)
      }
    }
    return fns
  }

  private collectLocalReceiverTypes(rootNode: Node, functionItems?: Node[]): Map<number, Map<string, string | null>> {
    const out = new Map<number, Map<string, string | null>>()
    const fns: Node[] = functionItems ?? this.collectFunctionItems(rootNode)
    for (const fn of fns) {
      const map = new Map<string, string | null>()
      const annotate = (name: string, typeNode: Node | null): void => {
        if (!name || name === "_" || name === "self") return
        const leaf = typeNode ? this.writtenTypeLeafOf(typeNode) : null
        if (map.has(name)) {
          // A SECOND binding of the same name: only the SAME written type survives it.
          if (map.get(name) !== leaf) map.set(name, null)
          return
        }
        // An untyped binding record is kept as null: the name IS bound here, and whatever type it
        // holds is not written, so a sibling annotation for the same name may not answer for it.
        map.set(name, leaf)
      }
      const params = fn.childForFieldName("parameters")
      if (params) {
        for (let i = 0; i < params.namedChildCount; i++) {
          const p = params.namedChild(i)
          if (!p || p.type !== "parameter") continue
          const pat = p.childForFieldName("pattern")
          if (pat && pat.type === "identifier") annotate(pat.text, p.childForFieldName("type"))
          else if (pat) for (const id of this.patternIdentifiers(pat)) annotate(id, null)
        }
      }
      // Body walk — a NESTED `function_item` is its own entry (collected as its own `fn` above) and
      // is skipped here; every other binder shape marks its names as bound-with-unknown-type.
      const body: Node[] = []
      for (let i = 0; i < fn.namedChildCount; i++) {
        const c = fn.namedChild(i)
        if (c) body.push(c)
      }
      while (body.length > 0) {
        const m = body.pop()!
        if (m.type === "function_item") continue
        if (m.type === "let_declaration") {
          const pat = m.childForFieldName("pattern")
          if (pat && pat.type === "identifier") annotate(pat.text, m.childForFieldName("type"))
          else if (pat) for (const id of this.patternIdentifiers(pat)) annotate(id, null)
        } else if (m.type === "let_condition" || m.type === "for_expression") {
          const pat = m.namedChild(0)
          if (pat) for (const id of this.patternIdentifiers(pat)) annotate(id, null)
        } else if (m.type === "closure_expression") {
          const cp = m.childForFieldName("parameters")
          if (cp) {
            for (let i = 0; i < cp.namedChildCount; i++) {
              const p = cp.namedChild(i)
              if (!p) continue
              // Review 2026-12-27 (RUST-E-12): a closure parameter can write its type too
              // (`|x: Foo| x.m()` — grammar: closure_parameters -> parameter { pattern, type }).
              // The written type is the same parse-time fact D45 accepts for fn params; it used
              // to be discarded as null. A non-identifier pattern still annotates null.
              const pat = p.childForFieldName("pattern") ?? p
              const ty = p.childForFieldName("type") ?? null
              if (pat && pat.type === "identifier") annotate(pat.text, ty)
              else if (pat) for (const id of this.patternIdentifiers(pat)) annotate(id, null)
            }
          }
        }
        for (let i = m.namedChildCount - 1; i >= 0; i--) {
          const c = m.namedChild(i)
          if (c) body.push(c)
        }
      }
      out.set(fn.startIndex, map)
    }
    return out
  }

  /** Every bare identifier a PATTERN binds (`p`, `Some(v)`, `(a, b)`, `x @ _`). A path pattern
   *  (`Some`, `Foo::Bar`) names a variant or a constant, not a binding, so it contributes nothing. */
  private patternIdentifiers(pat: Node): string[] {
    const out: string[] = []
    const stack: Node[] = [pat]
    while (stack.length > 0) {
      const n = stack.pop()!
      if (n.type === "identifier" || n.type === "shorthand_field_identifier") {
        out.push(n.text)
        continue
      }
      if (n.type === "scoped_identifier" || n.type === "path") continue
      // Review 2026-12-26 (RUST-A-12): a tuple-struct pattern's head (`Foo` in `Foo(a, b)`) is the
      // CONSTRUCTOR, not a binding — the old walk pushed it as a parameter name beside the real
      // bindings (`[Foo, a, b]`). Its children are the bindings; skip the constructor node.
      if (n.type === "tuple_struct_pattern") {
        // The FIRST named child is the constructor path (`Foo`); every later child is a
        // binding pattern. Skip only the head.
        for (let i = n.namedChildCount - 1; i >= 1; i--) {
          const c = n.namedChild(i)
          if (c) stack.push(c)
        }
        continue
      }
      // Walk in reverse so the bindings come out in source order (a stack is LIFO).
      for (let i = n.namedChildCount - 1; i >= 0; i--) {
        const c = n.namedChild(i)
        if (c) stack.push(c)
      }
    }
    return out
  }

  /** The LEAF name of a WRITTEN type (`&'a Foo<T>` -> `Foo`, `model::Err` -> `Err`), or null when
   *  the written type has no nominal leaf (tuple, array, slice, fn pointer, `dyn`, `impl`, `_`). */
  private writtenTypeLeafOf(typeNode: Node | null): string | null {
    let cur: Node | null = typeNode
    for (let guard = 0; cur && guard < 16; guard++) {
      const t = cur.type
      if (t === "reference_type" || t === "pointer_type" || t === "parenthesized_type") {
        const inner = cur.childForFieldName("type") ?? cur.namedChild(cur.namedChildCount - 1)
        if (!inner) return null
        cur = inner
        continue
      }
      if (t === "generic_type") {
        const head = cur.childForFieldName("type") ?? cur.namedChild(0)
        if (!head) return null
        cur = head
        continue
      }
      break
    }
    if (!cur) return null
    if (cur.type !== "type_identifier" && cur.type !== "scoped_type_identifier") return null
    const leaf = this.stripGenerics(cur.text).split("::").filter(Boolean).pop() ?? ""
    return leaf.length > 0 ? leaf : null
  }

  /** The written type of the local binding `ident` at `node`, or null (absent / conflicted / a
   *  generic parameter). The INNERMOST enclosing `function_item` owns the binding. */
  /** True when a function-scope binding of `ident` exists at `node` (the map has the key, even
   *  with a null type). Used to let a local binding shadow a module-scope static/const of the
   *  same name (RUST-W5-R-04). */
  private localBindingExists(ctx: RustContext, node: Node, ident: string): boolean {
    let fn: Node | null = node.parent
    while (fn && fn.type !== "function_item") fn = fn.parent
    if (!fn) return false
    const map = ctx.localReceiverTypes.get(fn.startIndex)
    return !!map && map.has(ident)
  }

  private localReceiverTypeOf(ctx: RustContext, node: Node, ident: string): string | null {
    let fn: Node | null = node.parent
    while (fn && fn.type !== "function_item") fn = fn.parent
    if (!fn) return null
    const map = ctx.localReceiverTypes.get(fn.startIndex)
    if (!map) return null
    const ty = map.get(ident)
    if (!ty) return null
    // A generic parameter is not a type (RUST-D41's rule, on the binding surface).
    let cur: Node | null = fn
    while (cur) {
      if (
        cur.type === "function_item" || cur.type === "function_signature_item" ||
        cur.type === "impl_item" || cur.type === "trait_item" ||
        cur.type === "struct_item" || cur.type === "enum_item" || cur.type === "type_item"
      ) {
        const tp = cur.childForFieldName("type_parameters")
        if (tp) {
          const w: Node[] = [tp]
          while (w.length > 0) {
            const m = w.pop()!
            if (m.type === "type_parameter") {
              const id = m.namedChild(0)
              if (id && id.text === ty) return null
            }
            for (let i = 0; i < m.namedChildCount; i++) {
              const c = m.namedChild(i)
              if (c) w.push(c)
            }
          }
        }
      }
      cur = cur.parent
    }
    return ty
  }

  private collectFunctionBindings(
    rootNode: Node,
    valueOwners: Map<string, Set<string>>,
    useBound: (node: Node, name: string) => boolean,
    functionItems?: Node[],
  ): Map<number, Set<string>> {
    const out = new Map<number, Set<string>>()
    const fns: Node[] = functionItems ?? this.collectFunctionItems(rootNode)
    for (const fn of fns) {
      const bound = new Set<string>()
      const fnMods = this.enclosingMods(fn)
      const resolves = (nm: string): boolean => {
        // Wave-4: an UPPER-CASE pattern name that is a PRELUDE path (`Err(e)`, `Some(v)`, `None`)
        // is a PATH pattern, never a binding — the prelude is not in `valueOwners`, so without this
        // `Err`/`Ok` bound in the match arm and the new call-shadow check then suppressed the
        // legitimate `Err(..)` call in that arm's body.
        if (RUST_PRELUDE_NAME_SET.has(nm)) return true
        const owners = valueOwners.get(nm)
        if (!owners) return useBound(fn, nm)
        if (owners.has("")) return true
        if (useBound(fn, nm)) return true
        for (const m of fnMods) if (owners.has(m)) return true
        return false
      }
      // Parameters (pattern field or the whole parameter node) — declaration
      // context: always binds, even UPPERCASE (`fn f(G: u32)` shadows).
      const params = fn.childForFieldName("parameters")
      if (params) {
        for (let i = 0; i < params.namedChildCount; i++) {
          const p = params.namedChild(i)
          if (!p) continue
          if (p.type === "self_parameter") continue
          const pat = p.childForFieldName("pattern") ?? p
          this.collectPatternIds(pat, bound, resolves, true)
        }
      }
      // Body walk. Declaration contexts (`let` patterns, `for` loop
      // variables) always bind; `let_condition` (if/while-let, refutable)
      // and `match_arm` patterns use match semantics (uppercase = path).
      // Pattern-typed nodes occur ONLY in pattern positions (expressions
      // use tuple_expression/call_expression/struct_expression), so no
      // value subtree is ever misread as a binder.
      const body: Node[] = [fn]
      while (body.length > 0) {
        const m = body.pop()!
        if (m.type === "let_declaration") {
          const pat = m.childForFieldName("pattern") ?? m.namedChild(0)
          this.collectPatternIds(pat, bound, resolves, true)
        } else if (m.type === "let_condition") {
          this.collectPatternIds(m.namedChild(0), bound, resolves, false)
        } else if (m.type === "for_expression") {
          // Loop variable is the first named child (irrefutable → binds).
          this.collectPatternIds(m.namedChild(0), bound, resolves, true)
        } else if (m.type === "closure_expression") {
          // R10 (rust extreme review): closure parameters bind (irrefutable
          // position — `|x|`, `|(a, b)|`, `|*p|` all declare). They were
          // never collected, so a closure param colliding with a file value
          // emitted junk `uses` (probe: `|G| G + 1` with `const G: u32`
          // emitted f->G). Folded into the enclosing function's set per the
          // documented contract (closures share it; a same-named read past
          // the closure stays suppressed — flow-insensitive residual, same
          // class as cross-arm reads).
          for (let i = 0; i < m.namedChildCount; i++) {
            const c = m.namedChild(i)
            if (c && c.type === "closure_parameters") {
              this.collectPatternIds(c, bound, resolves, true)
            }
          }
        } else if (m.type === "match_arm") {
          // Arm patterns (refutable position): sweep pattern-typed nodes
          // with match semantics. Bodies still descend normally below.
          // Nested let/for/condition declarations keep declaration
          // semantics — skip their subtrees here (the main walk binds
          // them with isDecl=true when it descends).
          //
          // R9 (rust extreme review): the arm PATTERN lives in the
          // `pattern` field wrapped in `match_pattern`, and a bare
          // binding (`v => ...`) is a BARE identifier — neither shape was
          // in the sweep list, so the binding never bound: the pattern
          // site itself and every body read of it emitted junk `uses`
          // whenever a file value collided (probe: `v => v` with
          // `const v: u32` emitted f->v). The pattern subtree is swept
          // with match semantics (bare identifiers included); the arm
          // BODY is untouched (its reads are values, never bindings).
          const patField = m.childForFieldName("pattern")
          if (patField) {
            const psub: Node[] = [patField]
            while (psub.length > 0) {
              const q = psub.pop()!
              if (
                q !== patField &&
                (q.type === "let_declaration" || q.type === "let_condition" || q.type === "for_expression")
              ) continue
              if (
                q.type === "match_pattern" || q.type === "identifier" ||
                q.type === "tuple_pattern" || q.type === "struct_pattern" ||
                q.type === "tuple_struct_pattern" || q.type === "ref_pattern" ||
                q.type === "or_pattern" || q.type === "slice_pattern"
              ) {
                this.collectPatternIds(q, bound, resolves, false)
              }
              for (let i = q.namedChildCount - 1; i >= 0; i--) {
                const c = q.namedChild(i)
                if (c) psub.push(c)
              }
            }
          }
          const sub: Node[] = [m]
          while (sub.length > 0) {
            const q = sub.pop()!
            if (
              q !== m &&
              (q.type === "let_declaration" || q.type === "let_condition" || q.type === "for_expression")
            ) continue
            if (
              q.type === "tuple_pattern" || q.type === "struct_pattern" ||
              q.type === "tuple_struct_pattern" || q.type === "ref_pattern" ||
              q.type === "or_pattern" || q.type === "slice_pattern"
            ) {
              this.collectPatternIds(q, bound, resolves, false)
            }
            for (let i = q.namedChildCount - 1; i >= 0; i--) {
              const c = q.namedChild(i)
              if (c) sub.push(c)
            }
          }
        }
        // Do not descend into nested items (a nested fn has its own entry;
        // nested closures share this function's set — documented residual).
        if (m !== fn && (m.type === "function_item" || m.type === "const_item" || m.type === "static_item")) continue
        for (let i = m.namedChildCount - 1; i >= 0; i--) {
          const c = m.namedChild(i)
          if (c) body.push(c)
        }
      }
      out.set(fn.startIndex, bound)
    }
    return out
  }

  /** R1: one bare `identifier` occurrence — emit Uses iff it names a
   *  file-visible VALUE and survives the exclusion discipline (declaration
   *  positions incl. leftmost rule, call callees incl. turbofish climb,
   *  member leaves, qualified non-leaves, preprocessor/macros/attributes/
   *  use-paths, LHS writes, where-bounds, shadowing). */
  private handleIdentifierRead(
    node: Node,
    ctx: RustContext,
    parent: ASTEngine.UniversalSymbol | null,
    valueOwners: Map<string, Set<string>>,
    fnBindings: Map<number, Set<string>>,
  ): void {
    const name = this.canonicalIdent(node.text)
    if (!name || name === "_" || name === "self" || name === "Self" || name === "super" || name === "crate" || name.startsWith("$")) return
    const p = node.parent

    // A LIFETIME's identifier (`'de` in `impl<'de> de::MapAccess<'de>`, `'l` in `fn f<'l>()`) is a
    // lifetime name, never a value read (wave-3 audit: it published `uses A::r#impl -> de` and
    // `uses f -> l` when the name collided with a module/const import). The grammar's `lifetime`
    // node carries the identifier as its text child; `primitive_type`/`type_identifier` were
    // already refused, this completes the non-value node set.
    if (p && p.type === "lifetime") return
    // Macro RULE bodies are templates, not code (CGD5 analog) — but macro
    // INVOCATION arguments are genuine reads.
    if (this.hasAncestor(node, "macro_definition", ["macro_invocation"])) return
    // A macro INVOCATION's NAME is a CALLEE, and the calls branch owns it
    // (RUST-D2 publishes `calls -> bail` for `bail!(…)`). The guard above covers
    // a macro DEFINITION's body; nothing covered the invocation's own `macro`
    // field, so a USE-IMPORTED macro published TWO edges for one name at one
    // line — `calls -> bail` AND `uses -> bail` — while an imported FUNCTION
    // called by name published `calls` only, because the call-callee guard below
    // matches `call_expression` and not `macro_invocation`. Measured 269 sites
    // over a 550-file slice of cargo/tokio/serde/hyper/ripgrep. R1's contract
    // excludes callees, so the read was a fabrication; and the F5 `uses` oracle
    // mirrored it (its only macro rule skips identifiers under a macro
    // DEFINITION, stopping at `macro_invocation`), so the differential agreed
    // with the fabrication and could not see it. The climb mirrors the
    // call-callee climb so a PATH-qualified macro (`std::eprintln!`) is covered
    // too, and the guard is on the `macro` FIELD alone — the invocation's
    // arguments are reads and keep publishing.
    {
      let mtop: Node = node
      let mup: Node | null = p
      while (mup && (mup.type === "scoped_identifier" || mup.type === "generic_function")) {
        mtop = mup
        mup = mup.parent
      }
      if (mup && mup.type === "macro_invocation") {
        const mfield = mup.childForFieldName("macro")
        if (mfield && mfield.startIndex === mtop.startIndex && mfield.endIndex >= mtop.endIndex) return
      }
    }
    // Attributes (`#[derive(Foo)]`) and use paths are metadata/imports.
    if (this.hasAncestor(node, "attribute_item", ["function_item", "struct_item", "enum_item", "impl_item", "trait_item", "mod_item"])) return
    if (this.hasAncestor(node, "use_declaration", null)) return
    // RUST-MR: a parameter of a FUNCTION-POINTER TYPE declares, it does not
    // read. `type PasswordStore = extern "C" fn(schema: *const SecretSchema, …)`
    // is a type alias — no body, therefore no per-function bound-name set to
    // exclude those names by — and when such a name also resolved (a
    // use-imported leaf or a file-visible value) the sweep published
    // `uses -> schema`. A real function's parameters were already excluded by the
    // bound-name set; a type's parameters had no such set. Last of the three
    // declaration-position classes this line audit found, after the macro callee
    // and the trait method signature.
    if (p && p.type === "parameter") {
      const params = p.parent
      const holder = params?.parent
      // `bare_function_type` and `parenthesized_type` are not node types of the
      // pinned rust grammar — measured 2026-10-08 against the shipped wasm, whose
      // function-ish types are function_type / function_item /
      // function_signature_item / function_modifiers, and whose only
      // parenthesised type is `tuple_type` (what `type P = (i32)` and
      // `type U = (i32,)` actually build). Both spellings were dead disjuncts;
      // `function_type` is live and is the shape this guard exists for, measured
      // on `type F = extern "C" fn(x: i32)`: function_type -> parameters ->
      // parameter(x) with no body to bind the name.
      if (params?.type === "parameters" && holder && holder.type === "function_type") return
      // RUST-MR: a TRAIT method SIGNATURE's parameter declares too, and it is the
      // same absence of a body: `collectFunctionBindings` collects
      // `function_item` only, so a bodiless `function_signature_item` has NO
      // bound-name set and its parameter names fell through to the read sweep.
      // Found at FULL extent, not by the 550-file sample — cargo's
      // `src/compiler/mod.rs:142-143` (`fn exec(&self, …, on_stdout_line: &mut
      // dyn FnMut(&str) -> CargoResult<()>, …) -> CargoResult<()>;` inside a
      // trait) published `uses -> on_stdout_line` and `uses -> on_stderr_line`.
      // RUST-D13's fn-pointer guard was one level too shallow: a fn-pointer TYPE
      // is a type alias and a trait SIGNATURE is a declaration, and both have
      // no body to bind a name.
      if (params?.type === "parameters") {
        let owner: Node | null = params.parent
        while (owner && owner.type !== "function_item" && owner.type !== "function_signature_item" && owner.type !== "closure_expression") owner = owner.parent
        if (owner && owner.type === "function_signature_item") return
      }
    }
    // Where-bounds belong to the dedicated where branch (R8).
    if (this.hasAncestor(node, "where_predicate", null)) return

    // Call callee (span-matched; climbs generic_function + parenthesized
    // wrappers like the calls branch's leaf logic) — the calls branch owns it.
    let top: Node = node
    let up: Node | null = p
    while (up && (up.type === "generic_function" || up.type === "parenthesized_expression")) {
      top = up
      up = up.parent
    }
    if (up && up.type === "call_expression") {
      const fnField = up.childForFieldName("function")
      if (fnField && fnField.startIndex === top.startIndex && fnField.endIndex >= top.endIndex) return
      const first = up.namedChild(0)
      if (first && first.startIndex === top.startIndex && first.endIndex >= top.endIndex) return
    }
    // Member leaves — the field path owns them; the OBJECT stays readable.
    if (p && p.type === "field_expression") {
      const field = p.childForFieldName("field")
      if (field && field.startIndex === node.startIndex) return
    }
    // Qualified paths: non-leaf segments never read; the LEAF may (unit
    // variants, assoc consts — the deliberate Rust difference from CPP).
    if (p && p.type === "scoped_identifier") {
      const last = p.namedChild(p.namedChildCount - 1)
      if (!last || last.startIndex !== node.startIndex) return
      // Review 2026-12-26: node is the immediate leaf of p, but if p is itself the `path` of an
      // enclosing scoped_identifier then node is an INTERMEDIATE segment (`io` in
      // `std::io::stdout`), not the path's leaf. It is a namespace segment, never a value read —
      // before this, a `use std::io::{self}` binding made `io` resolve and the intermediate segment
      // published a `uses` row (measured: 4 rows on a 25-file ripgrep sample).
      let outer: Node = p
      while (
        outer.parent && outer.parent.type === "scoped_identifier" &&
        outer.parent.childForFieldName("path")?.startIndex === outer.startIndex
      ) outer = outer.parent
      if (outer !== p) return
      // The LEAF of a path that IS a call's callee (`E::io(e)`, `String::new()`) or a macro's name
      // is a callee, and the call/macro branch owns it — publishing `uses` beside `calls` states
      // the same occurrence twice and claims a namespaced function is a value read. Measured:
      // `uses stderr_to_command_error -> io` for `CommandError::io(err)`. Only the leaf that
      // resolves is affected; the path's segments are already refused above.
      {
        let top: Node = p
        let up: Node | null = p.parent
        while (up && (up.type === "generic_function" || up.type === "parenthesized_expression")) {
          top = up
          up = up.parent
        }
        if (up && up.type === "call_expression") {
          const fnField = up.childForFieldName("function")
          if (fnField && fnField.startIndex === top.startIndex && fnField.endIndex >= top.endIndex) return
        }
        if (up && up.type === "call_expression") {
          const first = up.namedChild(0)
          if (first && first.startIndex === top.startIndex && first.endIndex >= top.endIndex) return
        }
      }
    } else if (p && p.type === "scoped_type_identifier") {
      // A segment of a TYPE path (`io` in `impl io::Write`, `gitignore` in `gitignore::Glob`) is a
      // type/module namespace, never a value read (review 2026-12-26, from the differential's
      // unexplained `uses io` / `uses gitignore` rows).
      return
    } else if (this.hasAncestor(node, "scoped_identifier", ["call_expression", "field_expression"])) {
      return
    }
    // Assignment LHS is a WRITE (family contract).
    if (p && (p.type === "assignment_expression" || p.type === "compound_assignment_expr")) {
      const lhs = p.namedChild(0)
      if (lhs && lhs.startIndex === node.startIndex && lhs.endIndex >= node.endIndex) return
    }
    // Defining occurrences: entity names (first identifier-ish child of an
    // item node) never read. (Pattern bindings are decided by membership
    // below, not position.)
    if (p && this.isItemNamePosition(node, p)) return

    // Shadowing: bound in an enclosing function?
    let fnNode: Node | null = p
    while (fnNode && fnNode.type !== "function_item") fnNode = fnNode.parent
    if (fnNode) {
      const bound = fnBindings.get(fnNode.startIndex)
      if (bound && bound.has(name)) return
    }

    // Resolvability: file scope, a use binding in an ENCLOSING scope, or an enclosing module.
    const owners = valueOwners.get(name)
    let ok = false
    if (owners) {
      if (owners.has("")) ok = true
      else if (this.useBoundInScope(ctx, node, name)) ok = true
      else {
        const mods = this.enclosingMods(node)
        for (const m of mods) {
          if (owners.has(m)) { ok = true; break }
        }
      }
    } else if (this.useBoundInScope(ctx, node, name)) {
      ok = true
    }
    if (!ok) return

    // R7: this read resolves to a name but no declaration owns the READ. Over the
    // 110-file ripgrep corpus this fired 205 times in tests/feature.rs alone and
    // 36 distinct times in total once the (source,target) dedupe collapsed them —
    // every one inside the `token_tree` of a file-scope `macro_invocation`
    // (`rgtest!(f1_sjis, |dir: Dir, mut cmd: TestCommand| { .. })`), which is
    // where a name is resolvable but unowned. Absence, counted: the old fallback
    // wrote the literal "global" here.
    const source = this.edgeSource(parent)
    if (!source) { this.noOwner(ctx, "uses:identifier_read"); return }
    const relKey = `${source}::uses::${name}`
    if (ctx.emittedUses.has(relKey)) return
    ctx.emittedUses.add(relKey)
    // THE MACRO-ARGUMENT CAVEAT, priced rather than asserted. A name inside a
    // macro invocation's `token_tree` is not an expression this file evaluates:
    // tree-sitter-rust deliberately leaves the argument unparsed, because whether
    // it becomes a read depends on the macro's expansion, which this analyzer
    // does not perform. The lane already DECIDED (RUST-MR, rust/macro-callee-read)
    // that a macro's arguments are reads and keep publishing them, and that
    // decision is kept — but it was published at confidence 1.0, which claims the
    // expansion is known. It is not. So the edge is published BELOW the 0.7
    // threshold with a machine-readable reason code, which is what
    // docs/M14-HONESTY-CONTRACT.md §4 requires of any edge under 1.0: a reason
    // code, and a ratio a consumer can compute. 36 of 29,660 ripgrep edges
    // (0.12%) are this class, counted by `metadata.macroArgumentReads`.
    const inMacroArgument = this.hasAncestor(node, "macro_invocation", null)
    ctx.relationships.push({
      source,
      target: name,
      type: ASTEngine.RelationshipType.Uses,
      confidence: inMacroArgument ? 0.6 : 1.0,
      // M59.A7 (#825): the identifier's own line.
      ...(this.nodeLine(node) ? { line_number: this.nodeLine(node)! } : {}),
      metadata: {
        relationshipType: "identifier_usage",
        nodeType: node.type,
        ...(inMacroArgument ? { macroArgument: true, reasonCode: "unexpanded-macro-argument" } : {}),
        // A BARE VALUE READ that resolves through a `use` (`use std::env; env::var(..)` binds `env`,
        // and `use super::CONST; CONST`) is a name this file brings into scope — the same claim the
        // call surface makes, from the same scope-keyed evidence.
        ...this.resolutionClaimFor(name, null, ctx, node, { allowImportedName: true }),
      },
    })
    if (inMacroArgument) ctx.macroArgumentReads++
  }

  /** True when `node` sits under an ancestor of one of `types` before
   *  crossing any node of a stop type (null stops = never stop early). */
  private hasAncestor(node: Node, types: string | string[], stopAt: string[] | null): boolean {
    const want = Array.isArray(types) ? types : [types]
    let cur: Node | null = node.parent
    while (cur) {
      if (want.includes(cur.type)) return true
      if (stopAt) {
        for (const s of stopAt) {
          if (cur.type === s) return false
        }
      }
      cur = cur.parent
    }
    return false
  }

  /** True when `node` is the defining NAME occurrence of its item parent
   *  (first identifier-ish named child of an entity-declaring node). */
  private isItemNamePosition(node: Node, parent: Node): boolean {
    switch (parent.type) {
      case "function_item":
      // RUST-MR: a TRAIT method DECLARATION is a `function_signature_item` (no
      // body), and the switch below listed `function_item` only — so a trait
      // method's own NAME fell through to the read sweep. When the name also
      // resolved (a use-imported leaf of the same name, or a file-visible value)
      // it published a `uses` edge for its own DECLARATION, and at
      // cargo-test-support/src/lib.rs:1477 that edge was a SELF-EDGE
      // (`uses current_dir -> current_dir`). The IMPLEMENTATION of the same
      // method never did, which is what made the class look like a trait quirk
      // rather than a missing node type. 10 sites survived the macro-callee fix
      // in the same 550-file slice; the whole class is trait method signatures
      // whose name collides with an import.
      case "function_signature_item":
      case "struct_item":
      case "enum_item":
      case "trait_item":
      case "mod_item":
      case "type_item":
      case "associated_type":
      case "static_item":
      case "const_item":
      case "enum_variant":
      case "field_declaration":
      case "extern_crate_declaration":
        break
      default:
        return false
    }
    for (let i = 0; i < parent.namedChildCount; i++) {
      const c = parent.namedChild(i)
      if (c && (c.type === "identifier" || c.type === "type_identifier" || c.type === "field_identifier")) {
        return c.startIndex === node.startIndex && c.endIndex === node.endIndex
      }
    }
    return false
  }

  /** Returns the symbol it created, so a `const`/`static` can own its own
   *  initializer's reads (R7). `null` when it declares nothing. */
  private handleVariable(
    node: Node,
    ctx: RustContext,
    parent: ASTEngine.UniversalSymbol | null,
  ): ASTEngine.UniversalSymbol | null {
    let patternNode = node.childForFieldName("pattern")
    if (!patternNode) {
      for (let i = 0; i < node.namedChildCount; i++) {
        const child = node.namedChild(i)
        if (child && child.type === "identifier") {
          patternNode = child
          break
        }
      }
    }
    if (!patternNode) return null

    const name = patternNode.text

    // R12 (rust extreme review): the blank identifier declares nothing —
    // `const _ : u32 = 0;` (valid Rust) minted a `_` Variable symbol
    // (GO5/Z8 class). Reads already skip blanks; extraction must too.
    // R12 (rust extreme review): the blank identifier declares nothing —
    // `const _ : u32 = 0;` (valid Rust) minted a `_` Variable symbol
    // (GO5/Z8 class). Reads already skip blanks; extraction must too.
    if (name === "_") return null

    // Module/impl-level const/static/let are declarations; function-local
    // `let` bindings are execution artifacts (noise), not declaration sites.
    // A parent whose kind is Function/Method/Closure means we are inside a
    // function body — skip those. A parent of a function itself (the symbol
    // pushed by handleFunction) is also a body marker.
    //
    // RUST-MR: that comment says `let`, and `let` is the only one of the three
    // the rule is true for. A function-local `const`/`static` is not a mutable
    // local: it is a NAMED declaration with a type, a value and a line
    // (`const DETERMINISTIC_TIMESTAMP: u64 = 1153704088;` inside
    // `assert_deterministic_mtime`), and it is published everywhere else — the
    // guard was the only thing standing between the form and the graph. Measured
    // in the corpus census: 43 function-local `const` and 22 function-local
    // `static`, 0% covered, against 200/200 module-level `const` and 15/15
    // associated ones. The spec lists both node types as handled_verified, so
    // the exclusion made that claim false at the site level. `let` keeps the
    // skip (M11.11's closure boundary, and a local binding genuinely declares
    // nothing outside its body).
    // M11.11's closure boundary, now TOTAL rather than a test of the immediate
    // parent. A `let` binds inside the block that contains it and declares
    // nothing outside that block, so it publishes no symbol — whatever encloses
    // it. Rust has no module-level `let`, so the old test
    // (`parent.kind === Function|Method`) was a narrower spelling of the same
    // rule, and it stopped being true the moment a `const`/`static` became an
    // owner (R7, two commits up): a function-local
    //
    //   static CHOICES: LazyLock<Vec<String>> = LazyLock::new(|| {
    //       let mut aliases = grep::printer::hyperlink_aliases();
    //
    // in ripgrep's `crates/core/flags/defs.rs:3106` then published `aliases` as
    // a Variable owned by CHOICES, because the immediate parent was a constant
    // rather than the function it sits in. Measured: 3 spurious symbols over
    // 5,150, all of exactly that shape, found by diffing the symbol inventory
    // file by file before and after the R7 change.
    if (node.type === "let_declaration") return null

    const symbol = this.createSymbol(name, ASTEngine.SymbolKind.Variable, node, parent, { type: node.type })
    this.applyItemSurface(symbol, node, { generic: false })
    // RUST-W4-R-06: record the WRITTEN type of a const/static item (same parse-time annotation
    // D45 accepts for fn params and `let` annotations) so `X.m()` on a module-scope item resolves
    // the receiver member. Two different annotations for one name conflict -> null (never guessed).
    if (node.type === "const_item" || node.type === "static_item") {
      let tyNode: Node | null = node.childForFieldName("type")
      if (!tyNode) {
        for (let i = 0; i < node.namedChildCount; i++) {
          const c = node.namedChild(i)
          if (!c) continue
          if (c.type === "type_identifier" || c.type === "generic_type" || c.type === "scoped_type_identifier" || c.type === "reference_type") { tyNode = c; break }
        }
      }
      const leaf = tyNode ? this.writtenTypeLeafOf(tyNode) : null
      if (leaf) {
        if (ctx.namedItemReceiverTypes.has(name)) {
          if (ctx.namedItemReceiverTypes.get(name) !== leaf) ctx.namedItemReceiverTypes.set(name, null)
        } else ctx.namedItemReceiverTypes.set(name, leaf)
      } else if (!ctx.namedItemReceiverTypes.has(name)) ctx.namedItemReceiverTypes.set(name, null)
    }
    // RUST-W4-S-03 (wave 4): a `pub static` inside an `extern "C" { … }` block declares a symbol
    // the LINKER provides (the fn sibling already carries `isDeclaration`); publish the same fact
    // on the static so the "declaration, not this file's publication" reading holds for statics.
    if (this.insideExternBlock(node)) (symbol.metadata as Record<string, unknown>).isDeclaration = true
    ctx.symbols.push(symbol)

    // RUST-D43: a `pub static` inside an `extern "C" { … }` block declares a
    // symbol the LINKER provides (`extern "C" { pub static errno: i32; }`) — it is
    // not this file's publication, exactly as for the extern-block functions above.
    if (
      this.isUnrestrictedPublic(node) &&
      !parent &&
      !this.insideExternBlock(node)
    ) {
      ctx.exports.push({
        name,
        type: ASTEngine.SymbolKind.Variable,
        range: symbol.range,
        isType: false,
      })
    }
    return symbol
  }

  private handleUseDeclaration(node: Node, ctx: RustContext, parent: ASTEngine.UniversalSymbol | null): void {
    const isPublic = this.isPublic(node)
    // Split the import into MODULE (path prefix) and ITEMS (local bindings,
    // alias-aware: `Write as W` binds W, `self` binds the module leaf).
    // Family contract (JS/Java): module = path, items = imported names.
    // Pre-fix, `use std::io::{Read, Write as W}` stored the whole raw text
    // as module and comma-split garbage into items (found 2026-08-28).
    const collect = (n: Node): { path: string; items: string[]; node: Node } => {
      if (n.type === "identifier" || n.type === "type_identifier") {
        return { path: n.text, items: [n.text], node: n }
      }
      if (n.type === "crate" || n.type === "super" || n.type === "self") {
        // RUST-D29 follow-on: `crate::foo` and `super::util` carry a `crate`/`super`
        // NODE in the path field, not an identifier. Restricting the FALLBACK to
        // path-bearing nodes — so that a comment can never become a module — sent this
        // recursion to the refuse branch and the prefix came back "", which is how
        // `crate::foo::{bar, Baz as B}` briefly published module `::foo` instead of
        // `crate::foo`. A path ROOT is path-bearing by definition; that was the gap
        // in the narrower rule, and the fixture caught it on the same run.
        return { path: n.text, items: [n.text], node: n }
      }
      if (n.type === "scoped_identifier") {
        // A LEADING `::` — an absolute path — has NO `path` field at all: the first
        // named child IS the name (`::libc` is a scoped_identifier whose only named
        // child is the identifier `libc`). Falling back to namedChild(0) there used
        // the name as its own prefix and doubled it, so `use ::libc::c_int;`
        // published module `libc::libc::c_int` and items `["c_int"]`. A missing
        // path field means NO PREFIX, not "assume child 0", and the leading `::` is
        // itself part of the path a consumer has to resolve, so it is kept.
        const pathNode = n.childForFieldName("path")
        const name = n.childForFieldName("name") || n.namedChild(n.namedChildCount - 1)
        const p = pathNode ? collect(pathNode).path + "::" : n.text.startsWith("::") ? "::" : ""
        return { path: p + (name ? name.text : ""), items: [name ? name.text : ""], node: n }
      }
      if (n.type === "scoped_use_list") {
        const pathNode = n.namedChild(0)
        const listNode = n.namedChild(1)
        const base = pathNode ? collect(pathNode).path : ""
        const items: string[] = []
        if (listNode && listNode.type === "use_list") {
          for (let i = 0; i < listNode.namedChildCount; i++) {
            const c = listNode.namedChild(i)
            if (!c) continue
            if (c.type === "self") {
              // `use crate::foo::{self}` binds the module itself
              const leaf = base.split("::").filter(Boolean).pop()
              if (leaf) items.push(leaf)
            } else if (c.type === "use_as_clause") {
              const aliasName = c.childForFieldName("alias") || c.namedChild(c.namedChildCount - 1)
              if (aliasName) items.push(aliasName.text)
            } else if (c.type === "identifier" || c.type === "type_identifier") {
              items.push(c.text)
            } else if (c.type === "scoped_identifier") {
              const leaf = c.namedChild(c.namedChildCount - 1)
              if (leaf) items.push(leaf.text)
            } else if (c.type === "scoped_use_list") {
              // RSD6a: `use std::{env, path::{Path, PathBuf}}` — a nested
              // group binds the INNER leaves (Path, PathBuf), never the
              // submodule name unless listed. These were silently DROPPED
              // (65 declarations across cargo+ripgrep; 7,367 use-decls, no
              // import truth in the differential — fixture is the guard).
              const inner = collect(c)
              for (const it of inner.items) items.push(it)
            }
          }
        }
        return { path: base, items, node: n }
      }
      if (n.type === "use_list") {
        const items: string[] = []
        for (let i = 0; i < n.namedChildCount; i++) {
          const c = n.namedChild(i)
          if (!c) continue
          if (c.type === "use_as_clause") {
            const aliasName = c.childForFieldName("alias") || c.namedChild(c.namedChildCount - 1)
            if (aliasName) items.push(aliasName.text)
          } else if (c.type === "identifier" || c.type === "type_identifier") {
            items.push(c.text)
          } else if (c.type === "scoped_identifier") {
            const leaf = c.namedChild(c.namedChildCount - 1)
            if (leaf) items.push(leaf.text)
          }
        }
        return { path: "", items, node: n }
      }
      if (n.type === "use_as_clause") {
        const path = n.childForFieldName("path") || n.namedChild(0)
        const aliasName = n.childForFieldName("alias") || n.namedChild(n.namedChildCount - 1)
        // Review 2026-12-26 (RUST-A-10): `use foo as _;` binds NOTHING (RUST-D36 on the relationship
        // channel); the ImportInfo payload channel still carried the literal "_" as an item.
        const aliasText = aliasName ? aliasName.text : ""
        return {
          path: path ? collect(path).path : n.text,
          items: aliasText === "_" ? [] : [aliasText ? aliasText : (path ? collect(path).items[0] : n.text)],
          node: n,
        }
      }
      if (n.type === "use_wildcard") {
        // use super::util::* — module = path prefix, item = "*"
        const inner = n.namedChild(0)
        const path = inner ? collect(inner).path : n.text
        return { path, items: ["*"], node: n }
      }
      // RUST-D29: the fallback used to accept ANY node and publish its raw text as a
      // module path. In a use_list that means a COMMENT or a stray separator becomes
      // an import: `use {a ,, b}` published module `,`, `use {/* Pre-comment! */
      // Foo, Bar}` published `/* Pre-comment! */`, and a `// FIXME` line inside a
      // group published the whole comment sentence. 14 such rows at full extent, all
      // in parse-recovery or rustfmt-test files — the same shape as the `str!` gap,
      // where the grammar gives up and the recovery tree contains tokens that are not
      // paths. A module path must be spelled from path-bearing nodes only, so the
      // fallback is restricted to those and everything else yields no row at all.
      if (n.type === "use_as_clause" || n.type === "scoped_use_list" || n.type === "use_list" || n.type === "scoped_identifier") {
        return { path: n.text, items: [n.text], node: n }
      }
      return { path: "", items: [], node: n }
    }

    // Aggregate one import row per distinct module prefix. A TOP-LEVEL GROUP
    // import (`use {a::X, b::Y};`) has its use_list as a direct child with NO
    // shared prefix — each binding becomes its own row with its own full
    // module path (RSD6b: the pre-fix code fabricated module 'Read, File' by
    // joining items; 28 such declarations across cargo+ripgrep).
    const rows: { path: string; items: string[]; node: Node }[] = []
    for (let i = 0; i < node.namedChildCount; i++) {
      const c = node.namedChild(i)
      if (!c || c.type === "visibility_modifier" || c.type === "use" || c.type === "crate") continue
      if (c.type === "use_list") {
        for (let j = 0; j < c.namedChildCount; j++) {
          const sub = c.namedChild(j)
          if (!sub || sub.type === ",") continue
          const r = collect(sub)
          if (r.items.length) rows.push(r)
        }
        continue
      }
      const r = collect(c)
      if (r.items.length) rows.push(r)
    }
    if (rows.length === 0) return
    // Merge rows sharing the same module (a multi-item `use std::io::{A, B}`
    // stays ONE row; wildcards never merge into item lists).
    const mergedRows: { path: string; items: string[]; node: Node }[] = []
    for (const r of rows) {
      const ex = mergedRows.find((m) => m.path === r.path && m.items[0] !== "*" && r.items[0] !== "*")
      if (ex) ex.items.push(...r.items)
      else mergedRows.push({ path: r.path, items: [...r.items], node: r.node })
    }

    const modulePath = mergedRows[0].path
    for (const row of mergedRows) {
      ctx.imports.push({
        module: row.path,
        source: row.path,
        items: row.items,
        // RUST-D27: the range is the PATH's, not the whole declaration's. A
        // multi-line group (`use {\n    aho_corasick::AhoCorasick,\n    bstr,\n};`)
        // gave every one of its rows the line of the `use` keyword, so the record
        // pointed at a line that does not bear the path it names — 56 such records
        // in ripgrep alone, found by the first audit ever run over this channel.
        range: (() => {
          const n2 = row.node ?? node
          return {
            startLine: n2.startPosition.row + 1, startColumn: n2.startPosition.column + 1,
            endLine: n2.endPosition.row + 1, endColumn: n2.endPosition.column + 1,
            startIndex: n2.startIndex, endIndex: n2.endIndex,
          }
        })(),
        metadata: { rustSpecific: true, isPublic },
      })
    }

    // D3 / INCOMING_RUST: a `pub use` publishes the names it RE-BINDS, not the
    // path it reads. It used to push one export row whose `name` was the module
    // PREFIX, so `pub use crate::flags::Flag;` published an export named
    // `crate::flags::Flag` — a name no symbol declares and no importer can bind.
    // The M49 export invariant (every export name resolves to a TOP-LEVEL
    // symbol) catches exactly this, and no rust fixture had a top-level
    // `pub use` to catch it with: `construction-exports` pins `pub use` only
    // INSIDE a private `mod`, where the `!parent` gate suppressed the row
    // entirely.
    //
    // The re-binds themselves are published by `emitRustModuleSurface`, which
    // runs after every symbol exists and can therefore gate on a name this file
    // really declares. A re-export of a FOREIGN item publishes its dependency
    // (`imports`) and rides `metadata.reExports`; it names no export, because it
    // declares no top-level symbol here. `modulePath` is read below only to
    // decide whether the declaration had any path at all.
    void modulePath
  }

  // Extract function calls at any scope (not just inside function bodies)
  private handleCallExpression(
    node: Node,
    ctx: RustContext,
    parent: ASTEngine.UniversalSymbol | null,
    fnBindings?: Map<number, Set<string>>,
  ): void {
    const functionNode = node.childForFieldName("function")
    if (!functionNode) return
    const valueOwnersAtCall = ctx.valueOwners
    // Set when the bare callee is a local callable VALUE (parameter/closure binding): the call
    // goes through the binding, so the item-name resolution claim must not be attached (R-02).
    let shadowedValueCall = false
    // RUST-W4-R-01/R-02 (wave 4): a BARE callee that a local binder SHADOWS (`let foo = || 1;
    // foo();`, a closure/param/for/match binding named like a function) is NOT a call of the
    // file's item — the read path already consults `fnBindings` (handleIdentifierRead), the call
    // path never did. Skipping it here also stops the `importedName` claim on a shadowed name
    // (`use std::env::var; let var = 1; var()`) from asserting a dependency that does not exist.
    // Only a bare IDENTIFIER callee is shadowable: a path/member callee names its target by
    // spelling, not by scope.
    if (fnBindings && functionNode.type === "identifier") {
      let ownerFn: Node | null = node.parent
      while (ownerFn && ownerFn.type !== "function_item") ownerFn = ownerFn.parent
      const bound = ownerFn ? fnBindings.get(ownerFn.startIndex) : undefined
      if (bound && bound.has(functionNode.text)) {
        // RUST-W4-R-01 (wave 4): a bare callee that a local binder SHADOWS is the critical case.
        // Three distinctions decide whether the call edge survives:
        //  (1) `let x = x(...)` — the initializer runs BEFORE the binding is in scope, so a call
        //      inside the initializer of the `let` that binds the same name refers to the outer
        //      item (`fn ov(...)`, then `let ov = ov(&[])` in the corpus). Keep the edge.
        //  (2) a binding that is a CALLABLE VALUE (fn pointer param, `dyn Fn`/`impl Fn`, a
        //      generic `F: FnMut(..)`, or a `let f = |…|` closure) is what the call goes through:
        //      keep the edge (the source names the value), and the item's name-claim is dropped
        //      below so the row does not claim a dependency it does not resolve through.
        //  (3) any other binder (a `let` of a plain value, a data parameter, a match/for binding)
        //      makes the call a call through a non-callable value → not a call of the file's item.
        const name = functionNode.text
        // (1) initializer of a `let` that binds `name`
        let initOfOwnBinding = false
        {
          let cur: Node | null = node.parent
          while (cur && cur.type !== "function_item") {
            if (cur.type === "let_declaration") {
              const pat = cur.childForFieldName("pattern")
              // The initializer is the LAST named child; the pattern is the first.
              const init = cur.namedChild(cur.namedChildCount - 1)
              const inInit = init && node.startIndex >= init.startIndex && node.endIndex <= init.endIndex
              if (inInit && pat && pat.type === "identifier" && pat.text === name) { initOfOwnBinding = true; break }
              if (inInit && pat && pat.text && this.patternIdentifiers(pat).includes(name)) { initOfOwnBinding = true; break }
            }
            cur = cur.parent
          }
        }
        let callableParam = false
        if (!initOfOwnBinding) {
          // A CLOSURE parameter that holds a callable value (`|cb: &dyn Fn(..)| cb(x)`) is in
          // `fnBindings` too; its written type says it is callable, so the call is through the
          // binding. Search the closure parameters of the enclosing function for this name.
          if (ownerFn) {
            const cstack: Node[] = [ownerFn]
            while (cstack.length > 0 && !callableParam) {
              const m = cstack.pop()!
              if (m.type === "closure_parameters") {
                for (let i = 0; i < m.namedChildCount; i++) {
                  const cp = m.namedChild(i)
                  if (!cp) continue
                  const cpat = cp.childForFieldName("pattern") ?? (cp.type === "identifier" ? cp : cp.namedChild(0))
                  const cty = cp.childForFieldName("type")
                  const ct = cty ? String(cty.text) : String(cp.text ?? "")
                  if (cpat && cpat.type === "identifier" && cpat.text === name && isCallableTypeSpelling(ct)) callableParam = true
                }
              }
              for (let i = m.namedChildCount - 1; i >= 0; i--) { const c = m.namedChild(i); if (c) cstack.push(c) }
            }
          }
          const params = ownerFn?.childForFieldName("parameters")
          if (!callableParam && params) {
            for (let i = 0; i < params.namedChildCount; i++) {
              const p = params.namedChild(i)
              if (!p || p.type !== "parameter") continue
              const pat = p.childForFieldName("pattern")
              if (!pat) continue
              // `mut replacement: impl FnMut(..)` parses the pattern as mut_pattern -> identifier.
              const patId = pat.type === "identifier" ? pat : pat.type === "mut_pattern" ? (pat.namedChild(0) ?? null) : null
              if (!patId || patId.text !== name) continue
              const ty = p.childForFieldName("type")
              const tyText = ty ? String(ty.text) : String(p.text)
              if (isCallableTypeSpelling(tyText)) callableParam = true
              // A generic type parameter bounded by Fn/FnMut (`fn f<F: FnMut(..)>(matched: F)`,
              // `where F: FnMut(..)`) is a callable value too. Read the bound from the AST
              // (type_parameters / where_predicate) — a text scan over the signature mis-reads the
              // `,` inside a generic return type (`Result<(), Self::Error>`) as the end of the bound.
              if (!callableParam && ownerFn && isIdentifierAscii(tyText.trim())) {
                if (genericParamIsFnBounded(ownerFn, tyText.trim())) callableParam = true
              }
            }
          }
          // A `let f = |…|` closure or `let f = some_fn` binder is a callable value.
          if (!callableParam) {
            let fnNode2: Node | null = node.parent
            while (fnNode2 && fnNode2.type !== "function_item") fnNode2 = fnNode2.parent
            if (fnNode2) {
              const st: Node[] = [fnNode2]
              while (st.length > 0) {
                const m = st.pop()!
                if (m.type === "let_declaration") {
                  const pat = m.childForFieldName("pattern")
                  if (pat && pat.type === "identifier" && pat.text === name) {
                    const init = m.namedChild(m.namedChildCount - 1)
                    // RUST-W5-R-03 (wave 5): an arbitrary `let foo = a` (a Vec/u32/…) is NOT a
                    // callable; only a closure, or an identifier that names a FILE FUNCTION
                    // (`fn g` → `let f = g`), makes the binding a callable value. A field read
                    // (`let f = s.cb`) is callable only when its written field type says so — not
                    // derivable here, so it is refused rather than guessed.
                    if (init && init.type === "closure_expression") callableParam = true
                    else if (init && init.type === "identifier" && valueOwnersAtCall?.get(String(init.text))?.has("")) callableParam = true
                  }
                }
                for (let i = m.namedChildCount - 1; i >= 0; i--) { const c = m.namedChild(i); if (c) st.push(c) }
              }
            }
          }
          if (!callableParam) return
          shadowedValueCall = true
        } else {
          callableParam = true
        }
      }
    }

    let target = ""
    let qualified = ""
    // RUST-D30: set only on the `Self(..)` path, where the callee is a single
    // identifier but a KEYWORD with one meaning. It travels with the call because
    // by the time the instantiation surface runs, `target` is the resolved type.
    let selfSpelling = false
    // M59.A7 (#825): the leaf that NAMES the callee. A `field_expression`
    // starts at its VALUE (`self.repository.find()` starts at `self`) and a
    // `scoped_identifier` at its leftmost segment, so the construct-start node
    // is the wrong site — and Rust allows a call chain to break before the dot
    // (`repo\n.find(id)`), which makes it a line too early in real code.
    let calleeNameNode: Node | null = null

    if (functionNode.type === "field_expression") {
      // obj.method() or self.method()
      const fieldNode = functionNode.childForFieldName("field")
      const valueNode = functionNode.childForFieldName("value")
      if (fieldNode) {
        target = this.canonicalIdent(fieldNode.text)
        qualified = valueNode ? `${valueNode.text}.${fieldNode.text}` : fieldNode.text
        calleeNameNode = fieldNode
      }
    } else if (functionNode.type === "scoped_identifier") {
      // std::fs::read() or crate::foo::bar()
      const nameNode = functionNode.childForFieldName("name") || functionNode.namedChild(functionNode.namedChildCount - 1)
      if (nameNode) {
        target = this.canonicalIdent(nameNode.text)
        qualified = functionNode.text
        calleeNameNode = nameNode
      }
    } else if (functionNode.type === "generic_function") {
      // foo::<T>() / obj.method::<T>() — turbofish wraps the real callee.
      // The TARGET is the LEAF name (field for field_expression, last
      // segment for scoped_identifier), never the whole base text
      // (cap.parse::<u32>() must target `parse`, not `cap.parse`;
      // .cast::<T>() chains must target `cast`, not the whole expression).
      const baseNode = functionNode.childForFieldName("function")
      if (baseNode) {
        if (baseNode.type === "field_expression") {
          const fieldNode = baseNode.childForFieldName("field")
          if (fieldNode) {
            target = this.canonicalIdent(fieldNode.text)
            qualified = baseNode.text
            calleeNameNode = fieldNode
          }
        } else if (baseNode.type === "scoped_identifier") {
          const nameNode = baseNode.childForFieldName("name") || baseNode.namedChild(baseNode.namedChildCount - 1)
          if (nameNode) {
            target = this.canonicalIdent(nameNode.text)
            qualified = baseNode.text
            calleeNameNode = nameNode
          }
        } else if (baseNode.text === "Self") {
          // R10/R7 follow-through on the turbofish form `Self::<T>(x)`.
          const resolved = this.enclosingImplType(node)
          if (!resolved) return
          target = resolved
          qualified = resolved
          calleeNameNode = baseNode
        } else {
          target = baseNode.text
          qualified = baseNode.text
          calleeNameNode = baseNode
        }
      }
    } else {
      // Simple identifier: foo(). Non-identifier callees — parenthesized
      // closure calls ((self.0)(...)) — have no static name and must not
      // fabricate a target (the differential oracle derives none either).
      if (functionNode.type === "identifier") {
        // R10/R7 follow-through (found by the F14 name-surface gate when it
        // was extended to rust): `Self(..)` calls the enclosing impl type's
        // CONSTRUCTOR, and `Self` is a KEYWORD — never a symbol NAME. The lane
        // already refuses it as a name on the read surface
        // (`handleIdentifierRead` skips `self`/`Self`/`super`/`crate`) and
        // already resolves it on the instantiates surface (D2), so publishing
        // the literal here made `calls` the one surface where `Self` was a
        // target — 6 rows on cargo (`Ok(Self(name))` in
        // cargo-util-schemas/src/manifest/mod.rs, `Self(ProcessEnv)` in
        // build-rs/src/input.rs). The callee's name is the enclosing type's,
        // exactly as `Name(..)` is spelled; a trait default body has no impl
        // to resolve (and no tuple struct to construct), so there the callee
        // has NO name and the edge is omitted — absence, not the literal.
        if (functionNode.text === "Self") {
          const resolved = this.enclosingImplType(node)
          if (!resolved) return
          target = resolved
          qualified = resolved
          calleeNameNode = functionNode
          // RUST-D30: `Self(..)` reaches the instantiation branch with `target`
          // already RESOLVED to the enclosing type, so the bare-spelling test there
          // sees `Wrap` and cannot tell it apart from a real `Wrap(..)` call. Mark
          // it here, where the keyword is still visible, as SPELLED evidence: `Self`
          // is a keyword with one meaning and is never ambiguous with the prelude.
          selfSpelling = true
        } else {
          target = this.canonicalIdent(functionNode.text)
          qualified = target
          calleeNameNode = functionNode
        }
      }
    }

    if (!target) return

    // R7: 350 ripgrep call sites sit in a file-scope `macro_invocation` body
    // (`rgtest!(..) |dir: Dir, mut cmd: TestCommand| { .. }` in tests/ and fuzz/),
    // where Rust declares nothing that owns them. Absence, counted; the old
    // fallback wrote the literal "global" and the store could not attribute it.
    const source = this.edgeSource(parent)
    if (!source) { this.noOwner(ctx, "calls:call_expression"); return }

    const metadata: Record<string, any> = { qualified }
    // Review 2026-12-26 (RUST-B-04): a receiver-bearing call whose receiver type is PROVEN from the
    // source (`self.m()` inside an impl, `p.m()` where `p`'s written type is a local nominal type —
    // the same evidence `publishQualifiedCallTargets` re-spells with) records that type so the
    // store's member-call name-only refusal keeps it as a stable binding instead of downgrading it
    // to a candidate. `metadata.qualified` for these rows is the receiver EXPRESSION, which the
    // refusal would otherwise read as an unproven receiver (it only ever looks at metadata keys).
    // Review 2026-12-27 (RUST-E-12 follow-up): the receiver's WRITTEN type is recorded as a
    // CANDIDATE here, not as `receiverType`. `metadata.receiverType` is the store's "the receiver
    // type is proven" evidence (member-call-name-only-refusal.ts) and must only appear when this
    // file DECLARES the `<Type>::<member>` key the call was re-spelled onto (see
    // publishQualifiedCallTargets). Setting it from a written type alone marked a name-arm binding
    // to an unrelated project declaration as proven whenever the type was not declared here.
    if (functionNode.type === "field_expression" || functionNode.type === "scoped_identifier" ||
        (functionNode.type === "generic_function" && functionNode.childForFieldName("function")?.type === "field_expression")) {
      const selfType = this.selfReceiverImplType(node, functionNode)
      if (selfType) {
        metadata._receiverTypeCandidate = selfType
      } else {
        const recvIdent = this.receiverIdentifierOf(functionNode)
        let writtenType = recvIdent !== null ? this.localReceiverTypeOf(ctx, node, recvIdent) : null
        if (!writtenType) {
          const recvExpr: Node | null = functionNode.type === "field_expression"
            ? (functionNode.childForFieldName("value") ?? null)
            : (functionNode.type === "generic_function" ? (functionNode.childForFieldName("function")?.childForFieldName("value") ?? null) : null)
          writtenType = this.receiverExprType(ctx, node, recvExpr)
        }
        if (writtenType) metadata._receiverTypeCandidate = writtenType
      }
    }
    // THE RESOLUTION CLAIM for a call.
    //
    // A BARE callee can be a name this file's own `use` binds (`use anyhow::bail; bail!()`,
    // `use std::fs::read_to_string; read_to_string(p)`) — the `importedName` claim says exactly that.
    // A PATH-QUALIFIED callee (`serde_json::to_string`, `regex::Regex::new`) names the crate it comes
    // from, which is what a `packageScope` claim states, verified against the checkout's Cargo.toml.
    // A METHOD call (`self.repository.find`, `v.clone`) has NO path and no stateable origin — its
    // `qualified` is the receiver EXPRESSION, which is not evidence about any crate — so it carries no
    // claim: the honest terminal state of a method whose receiver type a one-file analyzer cannot know.
    //
    // RUST-D48 (2026-11-28): THE PATH MUST COME FROM A PATH CALLEE. This used to test the
    // `qualified` STRING, which for a method call is the receiver EXPRESSION — so
    // `std::env::var("X").unwrap()` handed `std::env::var("X").unwrap` to the claim builder and
    // the row was claimed as a system/dependency symbol although `unwrap` is a trait method on a
    // value whose type nobody here knows. Found by `rust-std-path-claim-verify.ts`, which could not
    // re-derive a system root at 2,075 claimed rows (the falsifier earning its keep: the pre-fix
    // `packageScope` variant of the same mistake was invisible because a dependency root always
    // verified). A callee that IS a path is the only callee whose spelling is evidence about where
    // the name comes from.
    const pathCalleeNode = functionNode.type === "scoped_identifier"
      ? functionNode
      : (functionNode.type === "generic_function" && functionNode.childForFieldName("function")?.type === "scoped_identifier"
        ? functionNode.childForFieldName("function")
        : null)
    const calleePath = pathCalleeNode !== null && pathCalleeNode.text.includes("::") ? pathCalleeNode.text : null
    Object.assign(
      metadata,
      this.resolutionClaimFor(target, calleePath, ctx, node, {
        // ONLY A BARE CALLEE can be a name this file's `use` binds, or a prelude FUNCTION (`drop(x)`,
        // `panic!(..)` as a call); a METHOD call's leaf is a member, not a scope name.
        // A shadowed value call (`cb: fn(..)`, `let f = |…|`) is the binding, not the item — no
        // name claim (RUST-W4-R-02).
        allowImportedName: functionNode.type === "identifier" && !shadowedValueCall,
        allowPrelude: functionNode.type === "identifier" && !shadowedValueCall,
      }),
    )
    // Awaited call sites carry the isAwait marker on the canonical edge
    // (one edge per call site — the await branch records, it does not emit).
    if (ctx.awaitedCalls.has(node.startIndex)) {
      metadata.rustSpecific = true
      metadata.isAwait = true
    }
    const callRel: ASTEngine.UniversalRelationship = {
      source,
      target,
      fromSymbol: source,
      toSymbol: qualified,
      type: ASTEngine.RelationshipType.Calls,
      // INCOMING_RUST: this edge published NO confidence at all — 17,083 of
      // 17,083 rows on this lane's corpus read `undefined`. Two consequences,
      // both invisible from inside the analyzer: `classifyEvidenceTier` defaults
      // a missing value to 1, so the evidence tier looked right, and every
      // consumer that computes a heuristic/deterministic ratio (honesty
      // contract §4) got no number to compute. The call site is a callee NAME
      // read from the tree, so 1.0 is the honest value and it is the value the
      // lane's own relationship table already claimed.
      confidence: 1.0,
      ...(this.nodeLine(calleeNameNode) ? { line_number: this.nodeLine(calleeNameNode)! } : {}),
      metadata,
    }
    ctx.relationships.push(callRel)

    // M14 RUST RESIDUAL — the call site's own contribution to the qualifier. The
    // keyword-anchored receiver forms (`self`, `Self`) and, since RUST-D45, a receiver whose type
    // the SOURCE WRITES on its binding (`fn f(p: &Parser) { p.parse() }`, `let h: Handle = ..;
    // h.close()`). The target itself is re-spelled in `publishQualifiedCallTargets`, and only for a
    // key this file DECLARES — so the table can only fail to match, never invent a key.
    // Review 2026-12-27 (RUST-E-12): a CHAINED receiver (`self.f.m()` / `x.f.m()`) resolves the
    // field's written type first — the receiver value is a `field_expression`, not `self` itself —
    // before the plain self/local shortcuts, which name the OUTER type.
    const chainValue: Node | null = functionNode.type === "field_expression"
      ? (functionNode.childForFieldName("value") ?? null)
      : (functionNode.type === "generic_function"
        ? (functionNode.childForFieldName("function")?.childForFieldName("value") ?? null)
        : null)
    const chainedType = chainValue && chainValue.type === "field_expression"
      ? this.receiverExprType(ctx, node, chainValue)
      : null
    const selfImplType = chainedType ? null : this.selfReceiverImplType(node, functionNode)
    if (chainedType) {
      const candidates = ctx.qualifiedCallCandidates ?? (ctx.qualifiedCallCandidates = new Map())
      candidates.set(callRel, `${chainedType}::${target}`)
    } else if (selfImplType) {
      const candidates = ctx.qualifiedCallCandidates ?? (ctx.qualifiedCallCandidates = new Map())
      candidates.set(callRel, `${selfImplType}::${target}`)
    } else {
      const recvIdent = this.receiverIdentifierOf(functionNode)
      if (recvIdent !== null) {
        // RUST-W4-R-06: the local binding first, then the module-scope const/static item of the
        // same name (`static X: Foo;` ... `X.m()`), both written-type evidence (receiverExprType).
        // RUST-W5-R-04 (wave 5): a LOCAL binding of the name (even an untyped `let X = Bar`, whose
        // recorded type is null) SHADOWS the module-scope static/const `X` — do not fall through
        // to the static's written type. Only when the function has no local binding of that name
        // does the static map answer.
        const localBound = this.localBindingExists(ctx, node, recvIdent)
        const writtenType = this.localReceiverTypeOf(ctx, node, recvIdent)
          ?? (localBound ? null : ((): string | null => {
            const named = ctx.namedItemReceiverTypes.get(recvIdent)
            return named && !this.isGenericParamOfEnclosing(node, named) ? named : null
          })())
        if (writtenType) {
          const candidates = ctx.qualifiedCallCandidates ?? (ctx.qualifiedCallCandidates = new Map())
          candidates.set(callRel, `${writtenType}::${target}`)
        }
      } else {
        const recvExpr: Node | null = functionNode.type === "field_expression"
          ? (functionNode.childForFieldName("value") ?? null)
          : (functionNode.type === "generic_function" ? (functionNode.childForFieldName("function")?.childForFieldName("value") ?? null) : null)
        const fieldType = this.receiverExprType(ctx, node, recvExpr)
        if (fieldType) {
          const candidates = ctx.qualifiedCallCandidates ?? (ctx.qualifiedCallCandidates = new Map())
          candidates.set(callRel, `${fieldType}::${target}`)
        }
      }
    }

    // #383 payload: calls per enclosing function — attached DIRECTLY to the
    // enclosing fn/method symbol (RSD1: the old name-keyed qcByFunction map
    // merged same-named methods across types and impls — 410 buckets / 749
    // excess entries in cargo+ripgrep). Attach is unconditional (RSD2: a
    // whole-file `!metadata.errors` guard previously wiped payloads from all
    // 4,620 functions across 519 error files; single-token ERROR recovery is
    // precise enough that the symbolRef attach never misattributes).
    const qcOwner = parent &&
      (parent.kind === ASTEngine.SymbolKind.Function || parent.kind === ASTEngine.SymbolKind.Method)
    if (qcOwner) {
      const arr = parent.qualified_calls ?? []
      arr.push(qualified)
      parent.qualified_calls = arr
    }

    // Rust construction:
    //   Foo::new() / Type::default() -> Instantiates of the RECEIVER TYPE
    //   (target 'new' was garbage - the constructed TYPE is the receiver),
    //   PascalCase tuple-struct constructor call -> Instantiates @0.75
    //   (measured Rust convention: functions are snake_case).
    //   D2: `Self` receivers / bare `Self(..)` construct the enclosing
    //   impl type (previously filtered as unresolvable noise).
    let instTarget: string | null = null
    let bareSpelling = false
    if (functionNode.type === "field_expression" || functionNode.type === "scoped_identifier") {
      // Receiver TYPE: value (field_expression) or path (scoped_identifier).
      const receiver =
        functionNode.childForFieldName("value") ??
        functionNode.childForFieldName("path") ??
        functionNode.namedChild(functionNode.namedChildCount - 2)
      if (target === "new" && receiver) {
        const recvText = this.stripGenerics(receiver.text)
        let leaf = recvText.split("::").filter(Boolean).pop() ?? ""
        // R10/R7: an unresolvable `Self` constructs an unnamed type, and an
        // unnamed type has no name — absence, never the raw literal.
        if (leaf === "Self") leaf = this.enclosingImplType(node) ?? ""
        // ≡ /^[A-Z]/ — first char in A-Z (rust upper-camel types).
        if (leaf.length > 0 && leaf.charCodeAt(0) >= 65 && leaf.charCodeAt(0) <= 90) instTarget = leaf
      }
    } else if (target.length > 0 && target.charCodeAt(0) >= 65 && target.charCodeAt(0) <= 90) {
      // RUST-D30: a BARE single-segment callee is ambiguous against the prelude.
      // `Ok(())` is the prelude's variant, and with a local `struct Ok;` in the same
      // file the deferred `inFile` filter resolved it to that struct and published
      // `instantiates -> Ok` — an edge created by a NAME COLLISION, with no
      // relationship to the local type because it was never mentioned. A receiver
      // that is spelled (`LocalType { .. }`, `path::to::LocalType { .. }`, a
      // resolvable `Self(..)`, an imported alias) is evidence; a bare name is not,
      // and the analyzer already refuses to guess for the ambiguous `new`/`from`
      // family, so it must refuse here too. `bareSpelling` carries that fact to the
      // deferred pass, where the in-file filter finally runs.
      instTarget = target
      // `Self(..)` arrives here with `target` ALREADY RESOLVED to the enclosing
      // type, so this branch cannot see that it was a keyword rather than a
      // same-named local identifier \u2014 which is precisely the case D30 exempts.
      if (!selfSpelling) bareSpelling = true
    }
    if (instTarget === "Self") instTarget = this.enclosingImplType(node) ?? null
    // DEFERRED resolution: constructor candidates emit only when the type
    // resolves to an IN-FILE symbol. Immediate emission fired on every
    // std/external type (Arc, Ok, foreign builders) - 90%+ noise that could
    // never resolve to a project symbol.
    if (instTarget) {
      // M59.A7 (#825): the constructed TYPE's naming node — the receiver of
      // `Foo::new()` / `Foo::default()`, or the callee itself for a PascalCase
      // constructor call.
      const instNameNode =
        functionNode.type === "identifier"
          ? functionNode
          : functionNode.type === "scoped_identifier"
            ? (functionNode.childForFieldName("path") ?? functionNode)
            : (functionNode.childForFieldName("value") ?? functionNode)
      ctx.pendingInstantiations.push({
        source,
        target: instTarget,
        qualified,
        line: this.nodeLine(instNameNode),
        bareSpelling,
        ...(bareSpelling ? { callScope: ((): string[] => {
          const scopePath: string[] = []
          let cur: any = node.parent ?? null
          let guard = 0
          while (cur && guard++ < 128) {
            if (cur.type === "mod_item") {
              const nm = cur.childForFieldName?.("name") ?? cur.namedChild(0)
              scopePath.push(nm ? String(nm.text) : "")
            }
            cur = cur.parent
          }
          return scopePath.reverse()
        })() } : {}),
      })
    }
  }

  /** Per-function cyclomatic complexity (T1 family contract). */
  private functionComplexityRust(node: Node): number {
    const decisionTypes = new Set([
      // match ARMS are counted (per-case family granularity) - counting the
      // match_expression TOO would double-count every dispatch.
      "if_expression", "match_arm", "while_expression",
      "loop_expression", "for_expression", "try_expression",
    ])
    let c = 1
    const st: Node[] = [node]
    while (st.length) {
      const n = st.pop()!
      if (decisionTypes.has(n.type)) c++
      else if (n.type === "binary_expression") {
        const op = n.childForFieldName("operator")?.text
        if (op === "&&" || op === "||") c++
      }
      for (let i = 0; i < n.namedChildCount; i++) {
        const ch = n.namedChild(i)
        if (ch) st.push(ch)
      }
    }
    return c
  }

  // Extract macro invocations: println!(), vec![], format!(), etc.
  private handleMacroInvocation(node: Node, ctx: RustContext, parent: ASTEngine.UniversalSymbol | null): void {
    const macroNode = node.childForFieldName("macro")
    if (!macroNode) return

    let macroName = ""
    // M59.A7 (#825): the name node, not the scoped path's leftmost segment.
    let macroNameNode: Node | null = macroNode

    if (macroNode.type === "scoped_identifier") {
      // std::println!() or crate::my_macro!()
      const nameNode = macroNode.childForFieldName("name") || macroNode.namedChild(macroNode.namedChildCount - 1)
      macroName = nameNode ? nameNode.text : macroNode.text
      macroNameNode = nameNode ?? macroNode
    } else {
      macroName = macroNode.text
    }

    if (!macroName) return


    // ── `part_of` FROM `include!("…")` — THE R3 EMISSION, 2026-10-23 ─────────────────────────────
    //
    // WHY THIS CONSTRUCT AND NOT `mod x;`. The fleet's L-2026-10-21-06 ruling says the rust
    // `mod`-ownership precedent is OWNERSHIP/SPLIT, NOT TEXTUAL PART-OF, and the contract's own
    // sentence agrees: "a part shares the library's single scope, imports nothing, and CANNOT BE
    // RESOLVED AS A SEPARATE MODULE". `mod x;` IS a separate module, IS resolvable as `x::item`,
    // and shares nothing — a RESOLVABLE UNIT IS THE OPPOSITE OF A FRAGMENT. The ruling approved
    // `mod` for this cell and the correction is the lane's, upheld: the fleet's implemented
    // `part_of` set is UNANIMOUSLY textual file inclusion (cpp `#include`, fsharp `#load`, php
    // `include`/`require`, erlang `-include`, typescript `/// <reference path>`).
    //
    // `include!("…")` IS that splice: the included file's TOKENS land in the INCLUDING file's
    // scope, it imports nothing, and the fragment has no module identity at all. MEASURED over
    // the whole admitted population (2,532 files): FOUR sites — three a single string literal,
    // one a non-literal expression (REFUSED and counted). The near misses are REFUSED AND
    // COUNTED, never silent: `include_str!` 20 + `include_bytes!` 2 are DATA inclusion, and
    // `mod` 1,898 + inline 227 is the REJECTED near miss (ownership, per the ruling above).
    // A RARE CONSTRUCT MEASURED AT 4 IS WORTH MORE THAN A COMMON ONE MISLABELLED AT 1,898.
    //
    // THE SOURCE IS THE ENCLOSING SCOPE with the same walk the `use` rows use — an `include!`
    // in item context is FILE-scope (all 4 measured sites are), and `"(file)"` is the family's
    // declared spelling for that scope (`fileLevel: true` tells the store to rewrite it to the
    // project-relative path). THE TARGET IS THE PATH (a fragment has no symbol — §8's "the
    // part's file OR ITS MODULE SYMBOL" names a file here), with the `importProjectFile` claim
    // `confirmModuleFile` computes, so a confirmed row lands `extOK` — php's §8 form.
    if (macroName === "include") {
      const tt = macroTokenTreeOf(node)
      let includePath: string | null = null
      if (tt) {
        for (let k = 0; k < tt.namedChildCount; k++) {
          const c = tt.namedChild(k)
          if (c && c.type === "string_literal") {
            // Strip the quotes: the grammar hands the literal WITH them, and the target is the
            // written path inside — `auxiliary/lib.rs`, not `"auxiliary/lib.rs"`.
            const raw = c.text
            includePath = raw.length >= 2 ? raw.slice(1, -1) : raw
            break
          }
        }
      }
      if (includePath !== null && includePath.length > 0) {
        const scope = ((): string => {
          let cur: any = node.parent ?? null
          let guard = 0
          while (cur && guard++ < 64) {
            if (cur.type === "function_item") {
              const fn = cur.childForFieldName?.("name")
              return fn ? String(fn.text) : RUST_FILE_SOURCE
            }
            if (cur.type === "mod_item") {
              const mn = cur.childForFieldName?.("name") ?? cur.namedChild(0)
              return mn ? String(mn.text) : RUST_FILE_SOURCE
            }
            cur = cur.parent
          }
          return RUST_FILE_SOURCE
        })()
        // The FILE CLAIM, statted before it is written — the same rule the `use` rows follow:
        // a candidate that does not exist is not claimed at all, so the arbiter can never
        // REFUTE this lane's claim (extFAIL 0). Resolved against the including file's dir.
        let projectFile: string | null = null
        if (ctx.projectRoot.length > 0 && path.isAbsolute(ctx.filePath)) {
          const cand = path.resolve(path.dirname(ctx.filePath), includePath)
          projectFile = confirmModuleFile([cand], ctx.projectRoot)
        }
        const partMetadata: Record<string, any> = {
          partRole: "library",
          isFileInclusion: true,
          rustSpecific: true,
          macroInvocation: true,
          ...(scope === RUST_FILE_SOURCE ? { fileLevel: true } : {}),
        }
        if (projectFile) partMetadata.importProjectFile = projectFile
        ctx.relationships.push({
          source: scope,
          target: includePath,
          fromSymbol: scope,
          toSymbol: includePath,
          type: ASTEngine.RelationshipType.PartOf,
          // Read from the tree (the literal's own node), and the claim is statted — 1.0.
          confidence: 1.0,
          ...(this.nodeLine(macroNameNode) ? { line_number: this.nodeLine(macroNameNode)! } : {}),
          metadata: partMetadata,
        })
      }
      // A non-literal `include!` argument is REFUSED AND COUNTED, never silently dropped: the
      // census instrument counts the refusal class so the wall is a number rather than a gap.
      else if (tt) {
        this.noOwner(ctx, "part_of:include_non_literal")
      }
    }

    // ── `renders` FROM UI-FRAMEWORK MACROS — R3, CORPUS-UNEXERCISED (2026-10-23) ─────────────────────
    //
    // THE SHAPE SURVIVES THE GRAMMAR AS REAL NODES, not recovery text (probe-measured,
    // hasError:false): `fn App() -> impl IntoView { view! { <MyButton/> } }` parses to a
    // macro_invocation whose token_tree carries the TAG IDENTIFIERS — the component names —
    // as structural children. So the emission is possible TODAY and the lane's census measured
    // the corpus does not exercise it: 0 of 2,532 files carry a render-shaped macro
    // (view!/html!/rsx!/render!/maud!/markup!) and 0 Cargo.toml name leptos/yew/dioxus/maud/
    // askama. THAT IS csharp's class — IMPLEMENTED AND CORPUS-UNEXERCISED, counted once inside
    // implemented with the overlap printed, never an exclusion.
    //
    // THE MUST-NOTS (the lane's measured impostor classes):
    //   · the macro leaf must be in the DECLARED render-macro list — a name filter on shape
    //     alone is the dart impostor lesson;
    //   · an ANGLE-TAG shape must exist inside the token_tree (`<` ... `>` or `<` ... `/>`);
    //   · the tag identifier must name a SAME-FILE callable or type (clojure's
    //     impostor-stopping test) — a bare HTML tag name (`div`, `span`) renders a VALUE,
    //     not a component, and emits nothing.
    if (macroName === "view" || macroName === "html" || macroName === "rsx" || macroName === "render" || macroName === "maud" || macroName === "markup") {
      const ttR = macroTokenTreeOf(node)
      if (ttR) {
        // All children INCLUDING anonymous tokens: an angle tag is `< Ident … [/] >` where the
        // angle brackets are anonymous `token` nodes in this grammar.
        const flat: { text: string; type: string }[] = []
        for (let k = 0; k < ttR.childCount; k++) {
          const c: Node | null = ttR.child(k)
          if (!c) continue
          flat.push({ text: String(c.text), type: String(c.type) })
        }
        // An angle-tag shape: an anonymous `<` followed by an identifier that is NOT a bare
        // HTML tag, with a matching `>` or `/>`.
        const BARE_HTML = new Set(["div","span","p","a","ul","li","ol","h1","h2","h3","h4","h5","h6","br","hr","img","input","button","form","table","tr","td","th","section","header","footer","nav","main","aside","article","label","select","option","textarea","canvas","svg","path","g","template","slot"])
        for (let k = 0; k + 1 < flat.length; k++) {
          if (flat[k].text === "<" && flat[k + 1].type === "identifier") {
            const tag = flat[k + 1].text
            // THE BARE-HTML TEST READS THE WRITTEN SPELLING, NOT A LOWERCASED ONE.
            //
            // It read `BARE_HTML.has(tag.toLowerCase())` until 2026-11-20, and that silently
            // refused a whole class of LEGAL Rust components: any type or fn whose PascalCase
            // name lowercases to an HTML tag. `struct Button`, `struct Form`, `struct Label`,
            // `struct Header`, `struct Main`, `struct Section`, `struct Nav`, `struct Select`,
            // `struct Option`, `struct Template`, `struct Canvas`, `struct Table`, `struct Path`,
            // `struct Input`, `struct Footer`, `struct Article`, `struct Aside` — all refused as
            // "a bare HTML tag", so `view! { <Button/> }` published NO renders edge at all.
            // The impostor class the guard exists to stop is real, and it is LOWERCASE in every
            // UI framework's grammar (`<div>`, `<span>`, `<my-element>`), because that is what
            // HTML spells. Rust components are PascalCase by convention and snake_case at worst
            // (`my_button`), neither of which collides with a lowercase tag spelling. So the
            // exact test keeps every true impostor refused (`div` -> refused) and stops
            // refusing a component whose name merely CASE-INSENSITIVELY matches one. The
            // same-file symbol test below is still what decides whether the tag is a component.
            if (tag.length > 0 && !BARE_HTML.has(tag)) {
              // THE COMPONENT TEST: the tag names a same-file symbol (the impostor stop).
              // It is a DEFERRED test (2026-11-20): "does this file DECLARE the tag?"
              // cannot be answered at the site when the component is declared below the
              // use, which made emission order-dependent. The candidate is buffered and
              // resolved after the walk; `pendingRenders` is drained beside
              // pendingInstantiations.
              const renderScope = this.edgeSource(parent) ?? RUST_FILE_SOURCE
              ctx.pendingRenders.push({
                source: renderScope,
                target: tag,
                macroName,
                line: this.nodeLine(macroNameNode),
              })
            } else {
              this.noOwner(ctx, "renders:bare_html_tag")
            }
            k++ // consumed the identifier
          }
        }
      }
    }

    // R7: same rule as the call edge above — a macro invocation written at file
    // scope owns nothing, and the invocation's own `calls -> macroName` row below
    // is the fact that IS nameable.
    const source = this.edgeSource(parent)
    if (!source) { this.noOwner(ctx, "calls:macro_invocation"); return }

    const metadata: Record<string, any> = { macroInvocation: true }
    // THE RESOLUTION CLAIM for a macro invocation. `println!`/`format!`/`vec!`/`assert!` are PRELUDE
    // MACROS — the language puts them in every file's scope, so the prelude's closed list is the honest
    // terminal state; `serde_json::json!` names a crate (a manifest question); `bail!`/`anyhow!` are
    // names this file's own `use` binds.
    Object.assign(
      metadata,
      // Review 2026-12-26 (RUST-B-07): `macroName` is already the LEAF for a scoped macro, so
      // the old `macroName.includes("::")` test was always false and a qualified macro call
      // (`serde_json::json!`) never carried its packageScope claim. The written path is the
      // macro node's own text when it is a path.
      this.resolutionClaimFor(macroName, macroNode.text.includes("::") ? macroNode.text : null, ctx, node, {
        allowImportedName: true,
        allowPrelude: true,
      }),
    )
    // Awaited macros (foo!().await) carry isAwait on the single macro edge.
    if (ctx.awaitedCalls.has(node.startIndex)) {
      metadata.rustSpecific = true
      metadata.isAwait = true
    }
    ctx.relationships.push({
      source,
      target: macroName,
      fromSymbol: source,
      toSymbol: `macro:${macroName}`,
      type: ASTEngine.RelationshipType.Calls,
      // INCOMING_RUST: same absent-confidence defect as the call edge above —
      // a macro invocation's NAME is a callee read from the tree, so 1.0.
      confidence: 1.0,
      ...(this.nodeLine(macroNameNode) ? { line_number: this.nodeLine(macroNameNode)! } : {}),
      metadata,
    })

    // #383 payload parity with calls edges: macro invocations are real call
    // sites, so a function whose body only invokes macros must still carry a
    // qualified_calls payload (toSymbol-style `macro:name` entries).
    const qcOwner = parent &&
      (parent.kind === ASTEngine.SymbolKind.Function || parent.kind === ASTEngine.SymbolKind.Method)
    if (qcOwner) {
      const arr = parent.qualified_calls ?? []
      arr.push(`macro:${macroName}`)
      parent.qualified_calls = arr
    }

    if (["panic", "todo", "unimplemented", "unreachable"].includes(macroName)) {
      if (!ctx.metadata.patterns) ctx.metadata.patterns = []
      const pName = macroName + "!"
      if (ctx.metadata.patterns.indexOf(pName) === -1) ctx.metadata.patterns.push(pName)
    }
  }

  private handleMacro(node: any, ctx: any, parent: any): any {
    let nameNode = node.childForFieldName("name")
    if (!nameNode) {
      for (let i = 0; i < node.childCount; i++) {
        const child = node.child(i)
        if (child && child.type === "identifier") {
          nameNode = child
          break
        }
      }
    }
    if (!nameNode) return null

    const name = nameNode.text
    // Use symbol type directly instead of metadata for macros
    let macroExported = this.hasOuterAttribute(node, "macro_export")
    if (!macroExported) {
      let sib: Node | null = node.previousSibling
      for (let guard = 0; sib && guard < 8; guard++) {
        const st = String(sib.type)
        if (st === "line_comment" || st === "block_comment") { sib = sib.previousSibling; continue }
        if (st !== "attribute_item") break
        if (String(sib.text).includes("macro_export")) { macroExported = true; break }
        sib = sib.previousSibling
      }
    }
    const symbol = this.createSymbol(name, ASTEngine.SymbolKind.Macro, node, parent)
    symbol.visibility = this.visibilityOf(node)
    // Review 2026-12-27 (RUST-E-03): the macro's export flag is carried on the symbol so the
    // module-surface pass can publish a `#[macro_export]` macro from INSIDE an inline module —
    // Rust places it at the crate root, while its owning module is the inline module. Without the
    // marker the publication gate saw the module owner and refused the row.
    if (macroExported) (symbol.metadata as Record<string, unknown>).macroExport = true
    ctx.symbols.push(symbol)

    // Review 2026-12-26 (RUST-A-01): an outer attribute is a PREVIOUS SIBLING of `macro_definition`
    // in this grammar, so `node.text.includes("#[macro_export]")` could never be true and
    // `isPublic` could never see a `visibility_modifier` on a macro. `#[macro_export]` is the
    // macro's publication: it makes the macro reachable at the crate root, so the export row is
    // read from the preceding attribute siblings (the same walk `modPathAttribute` uses).
    if (macroExported || this.isUnrestrictedPublic(node)) {
      ctx.exports.push({
        name,
        type: ASTEngine.SymbolKind.Macro,
        range: symbol.range,
        isType: false,
      })
    }
    return symbol
  }

  /**
   * True when the declaration `node` carries an OUTER attribute whose name is `attrName`
   * (preceding `attribute_item` siblings, skipping comments). One reader for the attribute-sibling
   * convention the grammars use, so a decoration cannot silently miss the declaration it precedes.
   */
  /**
   * The OUTER doc comment block immediately above an item (review 2026-12-26, docs gap):
   * `///` line comments and block doc comments are `line_comment`/`block_comment` siblings with
   * an `outer_doc_comment_marker` child. Attributes may be interleaved (`/// doc` then `#[cfg]` then
   * the item), so the walk skips attribute_items and non-doc comments. Inner (`//!` / `/*!`) docs do
   * NOT document the next item; their marker's path is `/!` or `*!`-style and the parser puts them
   * as inner_attribute-like siblings, not outer markers — read the marker's own text to tell.
   */
  private rustDocStringOf(node: Node): string | null {
    const parts: string[] = []
    let sib: Node | null = node.previousSibling
    for (let guard = 0; sib && guard < 40; guard++) {
      const st = String(sib.type)
      if (st === "attribute_item") { sib = sib.previousSibling; continue }
      if (st === "line_comment" || st === "block_comment") {
        const marker = sib.namedChildCount > 0 ? sib.namedChild(0) : null
        const mtext = marker ? String(marker.text) : ""
        // `///` and `/**` are outer docs; `//!` and `/*!` are inner (module) docs.
        if (mtext === "/" || mtext === "*") {
          const docChild = sib.namedChild(sib.namedChildCount - 1)
          if (docChild && docChild.type === "doc_comment") {
            parts.unshift(String(docChild.text).trim())
          } else {
            // A doc marker with no doc_comment child (empty `///`): keep the separator line.
            parts.unshift("")
          }
        } else {
          break
        }
        sib = sib.previousSibling
        continue
      }
      break
    }
    const text = parts.join("\n").trim()
    return text.length > 0 ? text : null
  }

  /**
   * True when `node` is declared INSIDE an `extern "C" { … }` block — the normal `foreign_mod_item`
   * shape, OR the parse-recovery shape for `unsafe extern "C" { … }` (review 2026-12-27, RUST-E-04):
   * the pinned grammar has no `unsafe` keyword in that position, so the block arrives as an
   * `ERROR` node carrying the `extern_modifier` followed by an `expression_statement`/`block`.
   * Everything inside such a block is a LINKER-provided declaration, never this file's publication,
   * so an export row for it is false.
   */
  private insideExternBlock(node: Node): boolean {
    if (this.hasAncestor(node, "foreign_mod_item", null)) return true
    let cur: Node | null = node.parent
    for (let guard = 0; cur && guard < 8; guard++) {
      if (cur.type === "block") {
        // The recovery shape is an `ERROR` node ("unsafe extern "C"") PRECEDING the block's
        // `expression_statement` sibling. Check the immediate preceding sibling of the block (or
        // of its expression_statement wrapper) for the extern modifier.
        for (const candidate of [cur, cur.parent]) {
          if (!candidate || (candidate.type !== "block" && candidate.type !== "expression_statement")) continue
          const prev: Node | null = candidate.previousSibling
          if (prev && (prev.type === "ERROR" || String(prev.type).includes("extern"))) {
            if (String(prev.text).includes("extern")) return true
          }
        }
      }
      if (cur.type === "source_file" || cur.type === "declaration_list") break
      cur = cur.parent
    }
    return false
  }

  private hasOuterAttribute(node: Node, attrName: string): boolean {
    let sib: Node | null = node.previousSibling
    for (let guard = 0; sib && guard < 12; guard++) {
      const st = String(sib.type)
      if (st === "line_comment" || st === "block_comment") { sib = sib.previousSibling; continue }
      if (st !== "attribute_item") return false
      const attr = sib.namedChild(0)
      const nameNode = attr ? (attr.childForFieldName?.("path") ?? attr.namedChild(0)) : null
      if (nameNode && String(nameNode.text) === attrName) return true
      sib = sib.previousSibling
    }
    return false
  }
}
