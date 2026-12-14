// REAL LUA ANALYZER — the production AST analyzer for .lua files.
// Author: Muhammad Ishaq Khan
//
// WHAT THIS FILE IS. tree-sitter-lua in, UniversalSymbols + UniversalRelationships out, pure AST extraction,
// no regex fallback. It covers ten relationship types by name: calls, uses, contains, imports, references,
// exports, extends, overrides, instantiates and decorates. The other four extended values are ruled in
// script/m14/spec/lua-completeness.json (part_of, renders and mixes_in by their measurements there).
// WHERE ITS CONTRACT LIVES: docs/analyzers/lua.md (long form); machine-readable classification
// in script/m14/spec/lua-completeness.json; fixtures in validation/m14/fixtures/lua/; measured clause and
// ambiguity records under validation/m14/verification/ (FOUR-CLAUSE-lua.md and the calls split).
// GRAMMAR: tree-sitter-lua (wasm/tree-sitter-lua.wasm).
// CO-EDIT WHEN THIS FILE CHANGES: script/m14/spec/lua-completeness.json (new node types and emitted kinds must
// be classified — silence is guilt), validation/m14/fixtures/lua/ (expectation files pin the endpoints and the
// module/import surfaces), and docs/analyzers/lua.md. The shared arbiter
// script/m14/incoming-rule.ts and the gate script/m14/completeness-inventory.ts are Lead-owned: propose for
// them, never edit them from a lane.

// Pure-AST Lua analyzer — M12.32 extraction contract.
// Declarations and relationships come from Tree-sitter nodes/fields. No regex
// fallback or source-wide scanning is used.

import type { Node } from "web-tree-sitter"
import * as path from "node:path"
import { ASTEngine } from "./engine"
// THE SHARED FILE CLAIM — one guard for every lane whose edge names a FILE rather than a
// declaration. Imported rather than re-implemented for the reason its own docstring gives: a
// second copy of the guard would be a second rule, and the clause that took refutations from 392
// to 0 across five lanes (the candidate must carry an extension the lane's OWN admitted list
// holds) lives INSIDE it.
import { fileClaimForTarget, foldProjectPath, dirOf, FILE_CLAIM_MAX_BYTES } from "./file-claim"

interface LuaFrame {
  callable?: string
  /**
   * M60 LUA-37: the RESOLVABLE owner of this frame — the container a symbol
   * declared in this body belongs to.
   *
   * `callable` is the LABEL: the full text a body belongs to, so
   * `function Buffer:initialize()` sets it to `"Buffer:initialize"`. That is
   * correct for a scope — a local inside that method is scoped to that method and
   * not to any other — but it is NOT a name any symbol is filed under, because
   * LUA-15 files the method itself as name `initialize` with owner `Buffer`.
   * Using the label as `ownerName` therefore produced owners that resolve to
   * nothing.
   *
   * Measured on 300 kong files: 23.0% of symbols carried a qualified
   * `ownerName`, and 22.6% of `contains` edges carried a qualified SOURCE — of
   * which 100% (2,175 of 2,175) named no symbol in the file. One relationship in
   * five could not be joined to a symbol, so a consumer walking from a symbol to
   * its members hit a wall for a fifth of the graph. The dedicated gate missed it
   * because it checks that a symbol's NAME is not a path, and never checked that
   * its OWNER resolves to one.
   *
   * So the frame carries both: the label for scope, the owner for identity.
   * `qualifiedName` on the symbol's metadata already preserves the full path for
   * display, so nothing is lost by making the owner resolvable.
   */
  owner?: string
  /**
   * M60 LUA-37: the enclosing function's own SYMBOL NAME — the thing a
   * `contains` edge must point at.
   *
   * For `function fs.appendFile(...)` the label is "fs.appendFile", the owner is
   * "fs", and the symbol this frame's body is filed under is named "appendFile".
   * A nested `function write` inside it is contained by the method, so the edge
   * must read `appendFile -> write`. Reading it from the label instead gave
   * `fs.appendFile -> write`, and "fs.appendFile" is not a symbol, so a consumer
   * walking from a symbol to its members could not follow 1,352 luvit edges and
   * 22.6% of kong's. The name is the only one of the three readings that
   * resolves, and the whole point of an edge source is that it can be followed.
   */
  selfName?: string
  localNames: Set<string>
  /**
   * M60 LUA-49: names bound by a for-clause, each carrying the loop's END offset so
   * the re-assignment test can ask whether that loop is still open. A bare
   * `localNames` entry cannot express this, because Lua scopes a loop variable to
   * the loop body and nothing else — the assignment after the loop is a different
   * binding. See `registerLoopBindings`.
   */
  loopBindings?: Array<{ name: string; endIndex: number }>
  /**
   * M60 LUA-20: true inside ANY function body, including a nameless closure.
   * `callable` cannot serve this purpose: a nameless closure at file scope has
   * no callable, so a guard written as `if (frame.callable)` never fires there
   * — which is exactly where a closure's `return` leaked out as a file export.
   * Keying the guard on a synthetic callable would fix the symptom by
   * fabricating a symbol; this records the fact that already exists.
   */
  inFunction: boolean
}

/**
 * M60 LUA-54: the eight standard-library TABLES of Lua 5.4, transcribed from the
 * reference manual §6.1. Not derived from the corpus, and stated as such — a
 * number produced against a hand-typed list is only as good as the list, so the
 * claim `markStdlibExternal` supports is "the receiver names a documented standard
 * table" and nothing wider.
 *
 * EIGHT NAMES, NOT A FIELD LIST, and that is the whole design. A list of every
 * standard FIELD (`insert`, `format`, `sub`, ...) would mark a bare `insert(x)`,
 * which is an undefined global rather than `table.insert(x)`; see the rejected
 * rule on `markStdlibExternal`, measured at 4.1x this rule's population.
 *
 * `package`, `arg`, `bit32` and `jit` are deliberately absent. `package` and
 * `arg` are data tables whose fields are accessed as values rather than called as
 * members, `bit32` and `jit` are not in the 5.4 manual at all, and a member read
 * through them is rare enough that including them would buy a number without
 * buying a fact.
 */
const LUA54_TABLES: ReadonlySet<string> = new Set([
  "string", "table", "math", "io", "os", "coroutine", "debug", "utf8",
])

/**
 * M60 LUA-57: the BASIC-LIBRARY GLOBALS of Lua 5.4, transcribed from the same
 * manual §6.1 that `LUA54_TABLES` comes from (§6.1 "Basic Functions"). Twenty-six
 * names, because that is what the section lists: `assert`, `collectgarbage`,
 * `dofile`, `error`, `getmetatable`, `ipairs`, `load`, `loadfile`, `next`, `pairs`,
 * `pcall`, `print`, `rawequal`, `rawget`, `rawlen`, `rawset`, `require`, `select`,
 * `setmetatable`, `tonumber`, `tostring`, `type`, `warn`, `xpcall`, `_G`,
 * `_VERSION`.
 *
 * WHY THIS IS A DIFFERENT LIST FROM `LUA54_TABLES`, and not a wider one. A member
 * read publishes its FINAL SEGMENT (LUA-13), so `table.insert(x)` and a bare
 * `insert(x)` both arrive with target `insert` — which is exactly why the
 * name-list rule for standard FIELDS was measured and REJECTED here
 * (`markStdlibExternal`, 16,195 edges against the shipped rule's population): Lua
 * 5.4 publishes no global named `insert`, so the name alone cannot tell the
 * standard library from a user's own global.
 *
 * A name in THIS list is the one case where the bare spelling IS the standard
 * library: `_G.tostring` is the documented function, so a call or a read spelled
 * `tostring` with no receiver resolves through `_ENV` to it unless the file binds
 * the name itself. That last clause is not decoration — it is the guard, and the
 * same one-sided test the receiver rule uses (`declaredAt`, at or before the edge's
 * line) decides it.
 *
 * WHAT IS DELIBERATELY ABSENT. `unpack`, `loadstring` and `module` were basic
 * functions in 5.1 and are NOT in the 5.4 manual: `unpack` is `table.unpack`,
 * `loadstring` was removed, `module` was removed. `jit` and `bit32` belong to
 * LuaJIT and 5.2 respectively and are not in the 5.4 reference manual at all.
 * `package` and `arg` are data tables, `_ENV` is an upvalue rather than a readable
 * global, and the eight library TABLES are already handled by `LUA54_TABLES` as
 * RECEIVERS — a bare read of `string` as a VALUE is left unmarked rather than
 * claimed by a second rule. A number produced against a hand-typed list is only as
 * good as the list, so the claim this list supports is stated no wider than the
 * section it is transcribed from.
 */
const LUA54_GLOBALS: ReadonlySet<string> = new Set([
  "assert", "collectgarbage", "dofile", "error", "getmetatable", "ipairs",
  "load", "loadfile", "next", "pairs", "pcall", "print", "rawequal", "rawget",
  "rawlen", "rawset", "require", "select", "setmetatable", "tonumber",
  "tostring", "type", "warn", "xpcall", "_G", "_VERSION",
])

/**
 * THE NEOVIM HOST-API RECEIVERS — the names a Lua plugin's calls reach that are
 * not the Lua standard library and are not declared by the project either.
 *
 * WHY THIS EXISTS AND WHY IT IS A SEPARATE LIST. `markStdlibExternal` claims the
 * Lua 5.4 standard library, and its two lists are transcribed from the language's
 * own manual — that is what makes the claim defensible. But the population this
 * analyzer actually failed to classify on the neovim corpus is DOMINATED by a
 * different vendor surface, and MEASURING it is what named the list rather than
 * taste: of the 454 `calls` rows still reading GAP (`target_symbol_id IS NULL`,
 * no `bindingPolicy`, no `isExternalTarget`, no `externalReason`) in the live
 * `.tmp-s2-lua` store over plenary.nvim, 216 are calls THROUGH one of these
 * receivers, 201 are methods on a project-local table (`state.format_argument`,
 * `assert.register`, `spy.is_spy`), 25 are bare globals and 8 are Lua 5.4 tables.
 * The single largest class after the local-method class is this one, and it is
 * provably external: no Lua file in such a project declares `vim`, `uv` or `jit`,
 * and `vim.api.nvim_buf_set_lines` names `<nvim_buf_set_lines>` in the host — a
 * function no project tree can contain, because it does not exist as Lua source.
 *
 * WHAT IT CLAIMS, AND NOTHING MORE. Exactly one statement per marked edge: the
 * receiver of this member read is a documented Neovim/LuaJIT host table, and this
 * file declares no local of that name at or before the edge's line. The
 * shadowing guard is the SAME one-sided test the stdlib rules use (a Lua local is
 * visible from its declaration line onward, never above it), applied through the
 * same `declaredAt` map — measured at 15 of the 163 `vim.*` GAP calls being
 * shadowed by a file-local `vim`, so the guard is load-bearing on this corpus and
 * not decoration.
 *
 * WHAT IT DOES NOT DO. It does not claim anything about a LOCAL table's methods
 * (`state.snapshot()` targets a symbol this project may well declare, and the
 * name alone cannot tell a local from a rock), it does not resolve `uv` calls to
 * libuv members it has no declaration for, and it rewrites no target. `jit` is
 * LuaJIT rather than Lua 5.4, which is why it is here and not in the manual lists —
 * and why the claim it supports is stated as "the LuaJIT host table", not "the
 * Lua 5.4 standard library".
 *
 * A NAME ON THIS LIST IS NOT THE SAME AS A NAME ON `LUA54_TABLES`: `vim`, `uv` and
 * `_G.jit` are documented host tables, but `vim` is not in any Lua manual, so the
 * `externalKind` they publish names the host (`neovim-api` / `luajit-api`) and a
 * reader can always tell which vendor claim it is looking at.
 */
const HOST_API_RECEIVERS: ReadonlySet<string> = new Set(["vim", "uv", "jit"])

/** The `externalKind` a marked edge publishes for each host receiver. The two
 *  kinds are kept apart because LuaJIT's `jit` table is not part of the Neovim
 *  API and a consumer aggregating "neovim" edges would otherwise absorb it. */
const HOST_API_KIND: ReadonlyMap<string, string> = new Map([
  ["vim", "neovim-api"],
  ["uv", "luv-api"],
  ["jit", "luajit-api"],
])

/**
 * THE MODULE BASES a lua `require` is resolved against — the ONE part of this fix that is lua's
 * and not the shared guard's.
 *
 * `require("a.b.c")` names a MODULE, and which FILE that is depends on `package.path`, which is a
 * RUNTIME value the analyzer cannot read. So the analyzer does not try to read it: it states the
 * four layouts this corpus actually writes and lets the guard confirm ONE candidate against the
 * filesystem, exactly as yaml's `!include` states its two loader conventions. Every base below was
 * measured live before this comment was written
 * (`validation/m14/fixtures/lua/tools/imports-claim-pricing.mts --compare-guard`); the counts are in
 * the lane's completeness spec and NOT copied here, because a number in a comment is a number that
 * stops being true.
 *
 *   root          the project root — `package.path`'s own default begins `./?.lua`, and
 *                 `lua main.lua` from the checkout root is the commonest way this corpus runs
 *   fileDir       the requiring file's own directory — busted puts the spec directory on
 *                 `package.path`, which is how `spec/*_spec.lua` writes `require("helpers")`
 *   luaRoot       the path prefix ending at the file's FIRST `lua/` segment — Neovim's runtimepath
 *                 and the OpenResty plugin layout, where `require("lazy.state")` is
 *                 `<plugin>/lua/lazy/state.lua` and NOT `<plugin>/lazy/state.lua`
 *   fileDir+lua   `<fileDir>/lua/` — a nested module root
 *
 * A base is dropped when it does not exist for this file (a file outside any `lua/` directory has
 * no `luaRoot`), and the ORDER is a statement about `package.path`'s own spelling order rather than
 * a preference. MEASURED, whole population: the order never decided an outcome, because every
 * claimed edge had exactly ONE admitted candidate.
 */
function luaModuleBases(fileRel: string): { label: string; base: string }[] {
  const dir = dirOf(fileRel)
  const segs = fileRel.split("/")
  const all: { label: string; base: string }[] = [{ label: "root", base: "" }, { label: "fileDir", base: dir }]
  let sawLuaSegment = false
  for (let i = 0; i < segs.length - 1; i++) {
    if (segs[i] === "lua") {
      sawLuaSegment = true
      all.push({ label: "luaRoot", base: segs.slice(0, i + 1).join("/") + "/" })
      break
    }
  }
  all.push({ label: "fileDir+lua", base: dir + "lua/" })
  // ── A FILE OUTSIDE ANY `lua/` DIRECTORY STILL RESOLVES AGAINST `<root>/lua/` ─────────────
  //
  // `luaRoot` is derived from the REQUIRING FILE's own path, so it exists only when that path
  // carries a `lua/` segment. A spec under `tests/` or a script under `scripts/` has none, and
  // every one of its module candidates was therefore wrong by construction:
  //
  //   tests/plenary/iterators_spec.lua  require("plenary.iterators")
  //     fileDir   -> tests/plenary/plenary/iterators.lua     (no)
  //     root      -> plenary/iterators.lua                   (no)
  //     fileDir+lua-> tests/plenary/lua/plenary/iterators.lua (no)
  //   the file is lua/plenary/iterators.lua, which NONE of the three can name.
  //
  // MEASURED on the plenary corpus: 8 of 45 unbound require rows were exactly this, all of
  // them from `tests/` (iterators, functional, collections.py_list, async.structs,
  // profile.lua_profiler), and every one of those files sits on disk.
  //
  // This base is not a guess about this corpus. It is Neovim's runtimepath rule — a plugin's
  // `<root>/lua/` directory is on `package.path` no matter where the requiring file lives, which
  // is the same reason `luaRoot` exists for files that ARE under `lua/`. It is added only when
  // the file has no `lua/` segment of its own, so it can never shadow `luaRoot`.
  if (!sawLuaSegment) all.push({ label: "projectLuaRoot", base: "lua/" })
  const seen = new Set<string>()
  return all.filter((b) => {
    if (seen.has(b.base)) return false
    seen.add(b.base)
    return true
  })
}

/**
 * EVERY FILE a lua module name can name, as project-relative POSIX paths in the order the bases
 * above list them. `X.lua` before `X/init.lua` for one base, which is the order the default
 * `package.path` itself writes (`./?.lua;./?/init.lua`).
 *
 * These are the EXTRA spellings handed to the guard; the guard folds the written target itself
 * before them, so nothing here repeats its own two folds.
 */
function luaModuleFileCandidates(moduleName: string, fileRel: string): string[] {
  const stem = moduleName.trim().split(".").join("/")
  if (stem.length === 0) return []
  const out: string[] = []
  for (const { base } of luaModuleBases(fileRel)) {
    for (const suffix of [".lua", "/init.lua"]) {
      const folded = foldProjectPath(base, stem + suffix)
      if (folded !== null && !out.includes(folded)) out.push(folded)
    }
  }
  return out
}

interface LuaContext {
  symbols: ASTEngine.UniversalSymbol[]
  relationships: ASTEngine.UniversalRelationship[]
  imports: ASTEngine.ImportInfo[]
  exports: ASTEngine.ExportInfo[]
  errors: ASTEngine.ParseError[]
  globalVariables: Set<string>
  declaredTables: Set<string>
  /** M60 LUA-35: file-scope returns that carry no NAME. A disclosure, never an export. */
  unpublishedSurface: Array<{ shape: string; detail: string | null; line: number; why: string }>
  frameworks: Set<string>
  patterns: Set<string>
  seenRelationships: Set<string>
  /** M60 LUA-02: counted during the walk, because the stored edge carries the callee FIELD ("create"), not the qualified path ("coroutine.create"). */
  coroutineCalls: number
  /** M60 LUA-44: every function/method declaration, as ONE label -> its declaration
   * lines. Ordered by LINE, not by visit order, because the walk pops a stack and
   * therefore visits siblings in reverse — "the later declaration replaces the
   * earlier one" is a claim about the source order, so it must be read off the
   * source order and never off the traversal. */
  declarationsByLabel: Map<string, Array<{ line: number; owner: string | null; member: string | null }>>
  /** M60 LUA-44: the tables whose members this file declares, keyed by owner, then
   * by member name -> the member's FIRST declaration line. The line is kept
   * because an `overrides` edge must be anchored at a site: a synthesized edge
   * with no line is indistinguishable from one the analyzer invented. */
  membersByOwner: Map<string, Map<string, number>>
  /** M60 LUA-44: derived table -> the tables its member lookup falls back to. Both
   * Lua inheritance forms land here, because both mean the same thing for an
   * override: `setmetatable(D, B)` (direct) and `setmetatable(D, {__index = B})`
   * (through a metatable). */
  supertypeLinks: Map<string, Set<string>>
  /** M60 LUA-51: every link `collectFactorySupertypeLinks` derived, keyed
   * `"derived|base"`, holding BOTH endpoint names and the LINE of the supertype
   * argument. An `extends` edge synthesized with no line is indistinguishable from
   * one the analyzer invented, which is the same reason `membersByOwner` keeps
   * first-declaration lines for `overrides` — and keeping the names in the value
   * rather than re-splitting the key is what stops this map being confused with
   * `supertypeLinks`, which holds two other conventions. */
  factorySupertypeLines: Map<string, { derived: string; base: string; line: number }>
  /**
   * THE NAMES THIS FILE DECLARES AS FUNCTIONS, collected before the walk so a
   * decoration site is order-independent. Lua's decorator idiom is the Python
   * desugaring written out (`X = f(X)` after the declaration), and the decorated
   * name must be a declaration for the relation to be about a DECLARATION rather
   * than a value — see `extractDecoratorApplication`.
   */
  declaredFunctions: Set<string>
  /**
   * THE WRAPPER FACTORIES of this file: declared functions whose own body RETURNS a
   * function definition (`function cache(f) ... return function(x) ... end end`).
   * That is the only STRUCTURAL evidence a `X = f(X)` site is a decorator
   * application and not a value transform — the 186 measured in-function
   * rebindings of a name that happens to be declared somewhere in the file are
   * value assignments (`value = sub(value, ...)`), and a name filter would count
   * them all.
   */
  wrapperFactories: Set<string>
  /** M60 LUA-54: edges whose TARGET is the field of a member read whose RECEIVER
   *  names a documented Lua 5.4 standard table, held back until every symbol this
   *  file declares is known. See `markStdlibExternal`. */
  stdlibCandidates: Array<{ rel: ASTEngine.UniversalRelationship; receiver: string }>
  /** M60 LUA-57: edges whose TARGET is itself the name of a documented Lua 5.4
   *  basic-library GLOBAL — a bare identifier call or read, never a member's field.
   *  Held for the same reason and decided by the same guard; see `LUA54_GLOBALS`. */
  stdlibGlobalCandidates: Array<{ rel: ASTEngine.UniversalRelationship; name: string }>
  /** The NEOVIM/LuaJIT host-API receivers: edges whose TARGET is the field of a
   *  member read whose RECEIVER names a documented host table (`vim`, `uv`, `jit`).
   *  Held back for the same reason as the two lists above and decided by the same
   *  one-sided shadowing guard; see `HOST_API_RECEIVERS`. */
  hostApiCandidates: Array<{ rel: ASTEngine.UniversalRelationship; receiver: string }>
  /** The receiver CHAIN of each host-API candidate, head-first (`vim.loop.fs_open`
   *  is `["vim","loop"]`). `stdlibReceiverOf` returns only an identifier receiver,
   *  so a nested chain's head is not recoverable from it, and the intermediate
   *  segment is what makes the claim checkable: a file that declares `local loop`
   *  is calling its own table, not libuv. */
  hostApiChains: Map<ASTEngine.UniversalRelationship, string[]>
  /**
   * THE PROJECT ROOT and the file's own path, exactly as the caller gave them
   * (`AnalyzeContext.projectRoot` / `analyze`'s `filePath`). Held so a `require` can state the ONE
   * checkable fact about a module name — that the project carries the file it names.
   *
   * BOTH MUST BE ABSOLUTE, and the clause is deliberate rather than defensive: the guard derives the
   * file's project-relative directory from the pair, and a RELATIVE root against an absolute file
   * (or the reverse) would fold a `../..` chain into a path that may well exist — a WRONG candidate
   * is worse than no claim, because a claim is checked before the count. With no usable pair the
   * analyzer simply states no claim, which is the honest reading and the same direction toml and php
   * take.
   */
  projectRoot?: string
  filePath?: string
  /**
   * MEMO FOR THE FILE CLAIM, keyed by module name. One file may `require` the same module several
   * times, and the guard's answer is a pure function of (root, file, name); re-statting the
   * filesystem per edge would make a per-file analyzer's cost proportional to its import COUNT
   * rather than to the modules it names.
   */
  moduleFileClaims?: Map<string, string | null>
}

export class RealLuaAnalyzer implements ASTEngine.LanguageAnalyzer {
  analyze(
    rootNode: Node,
    content: string,
    filePath: string,
    context?: ASTEngine.AnalyzeContext,
  ): ASTEngine.ParseResult {
    // THE ROOT IS READ FROM THE CONTEXT, and the context is read rather than required: a caller
    // with no project root (the fixture runner, a one-off parse) gets exactly the analyzer it had
    // before this field existed, byte for byte, minus one optional metadata key.
    const projectRootRaw = String(context?.projectRoot ?? "")
    const filePathRaw = String(filePath ?? "")
    const rooted = projectRootRaw.length > 0 && filePathRaw.length > 0
      && path.isAbsolute(projectRootRaw) && path.isAbsolute(filePathRaw)
    const ctx: LuaContext = {
      symbols: [],
      relationships: [],
      imports: [],
      exports: [],
      errors: [],
      globalVariables: new Set<string>(),
      declaredTables: new Set<string>(),
      unpublishedSurface: [],
      frameworks: new Set<string>(),
      patterns: new Set<string>(),
      seenRelationships: new Set<string>(),
      coroutineCalls: 0,
      declarationsByLabel: new Map(),
      membersByOwner: new Map(),
      supertypeLinks: new Map(),
      factorySupertypeLines: new Map(),
      declaredFunctions: new Set<string>(),
      wrapperFactories: new Set<string>(),
      stdlibCandidates: [],
      stdlibGlobalCandidates: [],
      hostApiCandidates: [],
      hostApiChains: new Map(),
      ...(rooted ? { projectRoot: projectRootRaw, filePath: filePathRaw } : {}),
      moduleFileClaims: new Map<string, string | null>(),
    }

    this.collectErrors(rootNode, ctx)
    // M60 LUA-06: BEFORE the walk, so a constructor call does not depend on
    // where its table was declared.
    this.collectDeclaredTables(rootNode, ctx)
    // M60 LUA-44: also BEFORE the walk, because a supertype link may be written
    // after the member that overrides it, and an override needs both sides.
    this.collectSupertypeLinks(rootNode, ctx)
    // M60 LUA-51: same reason, and it is a separate convention from the three
    // `collectSupertypeLinks` reads. Also BEFORE the walk.
    this.collectFactorySupertypeLinks(rootNode, ctx)
    // THE DECORATOR IDIOM'S TWO ENDS, collected before the walk for the same
    // reason: a wrapper factory may be declared AFTER the site that applies it, and
    // a decoration is a relation between two DECLARATIONS that the traversal order
    // must not decide. See `collectDecoratorFacts`.
    this.collectDecoratorFacts(rootNode, ctx)
    const rootFrame: LuaFrame = { localNames: new Set<string>(), inFunction: false }
    const stack: { node: Node; frame: LuaFrame }[] = [{ node: rootNode, frame: rootFrame }]

    while (stack.length > 0) {
      const entry = stack.pop()!
      const node = entry.node
      const frame = entry.frame
      if (node.isMissing) continue

      this.processNode(node, frame, ctx)

      let childFrame = frame
      if (node.type === "function_declaration" || node.type === "function_definition") {
        // M60 LUA-20: an ANONYMOUS function establishes a scope too. Only
        // `function_declaration` used to, so a closure shared its enclosing
        // frame entirely, with two measured symptoms:
        //
        //  1. `extractExport`'s guard is `if (frame.callable) return`, so a
        //     closure at FILE scope had no callable and its internal
        //     `return x` was published as the FILE's export. Reproduced:
        //     `local t = { cb = function(x) return x end }` + `return { a = 1 }`
        //     published an export named "x" from inside the closure, while the
        //     file's real `return { a = 1 }` published nothing.
        //  2. A closure's own locals were attributed to the enclosing function:
        //     `local captured` inside `function() return captured end` nested in
        //     `outer` came out with ownerName "outer".
        //
        // A nameless closure has no identity of its own, so it keeps the
        // ENCLOSING callable as its label — inventing a synthetic one would
        // fabricate a symbol — but it gets its own localNames, so a local inside
        // a callback is not confused with one in the enclosing body.
        const functionName = node.type === "function_declaration" ? this.functionName(node) : undefined
        // M60 LUA-21: a closure SEES the enclosing scope's locals — that is what
        // a closure is. Starting from an empty set meant an assignment to an
        // UPVALUE looked like a new declaration. Measured at
        // luvit/deps/utils.lua:99, inside `function (e, ...) ... end` nested in
        // `local function adapt(c, fn, ...)`, the statement `c = nil` emitted
        // `contains adapt -> c` — an edge naming `c`, which has no symbol,
        // because `c` is a PARAMETER of adapt and parameters are not emitted as
        // symbols. The result was a containment edge pointing at nothing.
        // Inheriting the enclosing locals is also simply what the language says:
        // the assignment mutates adapt's parameter, it does not declare anything.
        //
        // REGRESSED AND RESTORED. This line was `new Set<string>(frame.localNames)`
        // and was changed to `new Set<string>()` by c82067ea, a commit titled
        // "test(xml): replace the differential's recall claim with an oracle-free
        // coverage gate" — an XML commit that touched the Lua analyzer and left
        // the paragraph above, which explains exactly why the inheritance is
        // required, still asserting it. The result was LUA-21 reintroduced, and it
        // was invisible to all seven dedicated gates: they read fixtures, and
        // LUA-21 only manifests on real code that writes to an enclosing local.
        //
        // The corpus differential caught it, and that is the only reason it was
        // caught at all: UNEXPLAINED 1 -> 44 and direct-path relationship SPURIOUS
        // 0 -> 42 on the 83-file slice, restored to 1 and 0 by this line. It is
        // the second time in two days that a stale-base commit has dropped Lua
        // analyzer work (41811754 records the first), and both times the comment
        // outlived the code it described.
        const locals = new Set<string>(frame.localNames)
        for (const parameter of this.extractParameters(node)) locals.add(parameter.name)
        if (functionName || node.type === "function_definition") {
          // M60 LUA-37: `callable` is the LABEL and `owner` is the resolvable
          // container. For `function Buffer:initialize()` the label is
          // "Buffer:initialize" — correct as a scope, and not a name any symbol
          // is filed under, because LUA-15 files the method as name `initialize`
          // with owner `Buffer`. An anonymous function has no name, so it inherits
          // the enclosing frame's owner, which is what keeps a local inside a
          // nameless closure attached to something that exists.
          const nameNode = node.childForFieldName("name")
          const bareOwner = (nameNode ? this.functionOwner(nameNode) : undefined) ?? functionName ?? frame.owner ?? frame.callable
          // The symbol name this body is filed under: the member's own name for a
          // method, the function's own name otherwise, and the enclosing frame's
          // for an anonymous closure — which has none of its own.
          const selfName = (nameNode ? this.splitMemberName(nameNode, functionName ?? "").name : functionName) || frame.selfName
          childFrame = {
            callable: functionName ?? frame.callable,
            owner: bareOwner,
            selfName,
            localNames: locals,
            inFunction: true,
          }
        }
      }

      for (let i = node.namedChildCount - 1; i >= 0; i--) {
        const child = node.namedChild(i)
        if (child) stack.push({ node: child, frame: childFrame })
      }
    }

    this.addContainsRelationships(ctx)
    // M60 LUA-51: BEFORE addOverrideRelationships, because that method reads
    // `supertypeLinks` and the factory links must already be in it.
    this.addFactorySupertypeEdges(ctx)
    this.addOverrideRelationships(ctx)
    // M60 LUA-54: LAST, because the shadowing guard needs every symbol this file
    // declares, and a declaration is not known until the walk has passed it.
    this.markStdlibExternal(ctx)
    const detectedFrameworks = [...ctx.frameworks]
    const detectedPatterns = [...ctx.patterns]

    return {
      language: "lua",
      symbols: ctx.symbols,
      relationships: ctx.relationships,
      imports: ctx.imports,
      exports: ctx.exports,
      errors: ctx.errors,
      metadata: {
        // M60 LUA-35. Present ONLY when there is something to say, and every field
        // is derived from the parse: `shape` from the node type, `detail` from the
        // node's own text, `line` from its start position, `why` a fixed reason per
        // shape. Nothing here is a constant shaped like a measurement, which is the
        // LUA-11 rule — a count or score that did not vary with the file would be
        // worse than an absent field, and this is a list that is empty whenever the
        // module's surface is nameable.
        ...(ctx.unpublishedSurface.length ? { unpublishedSurface: ctx.unpublishedSurface } : {}),
        complexity: ctx.symbols.length + ctx.relationships.length,
        linesOfCode: this.lineCount(content),
        cyclomaticComplexity: this.calculateCyclomaticComplexity(rootNode),
        framework: detectedFrameworks[0],
        patterns: detectedPatterns,
        detectedFrameworks,
        frameworkPatterns: detectedFrameworks.map((framework) => ({
          framework,
          patterns: [{ type: "usage", detected: true, description: `${framework} usage detected` }],
        })),
        architecturalInsights: this.generateArchitecturalInsights(ctx),
        architecturalScore: this.calculateArchitecturalScore(ctx),
        codeQuality: this.assessCodeQuality(ctx),
        hasTypeInference: false,
        // M60 LUA-11: performanceScore and memoryEfficiency were the literals
        // 85 and 85 — the two most checkable-looking numbers in this block and
        // the two that were invented. They are gone under those NAMES as well as
        // those values, because a derived number published as "performanceScore"
        // is still a lie: it claims to measure performance, and this analyzer
        // measures no time at all. What replaces them is named for what it is —
        // relationshipDensity and retainedRowKb — and each is either derived
        // from the analysed file or ABSENT.
        relationshipDensity: this.relationshipDensity(ctx),
        retainedRowKb: this.retainedRowKb(ctx),
        // M60 LUA-02: counted from the CALLS the walk actually saw, not from a
        // symbol flag nothing ever set — which made this a structural zero.
        coroutineUsage: this.countCoroutineSymbols(ctx),
        analysisVersion: "4.0.0-lua-m12.32",
      },
    }
  }

  private processNode(node: Node, frame: LuaFrame, ctx: LuaContext): void {
    switch (node.type) {
      case "function_declaration":
        this.extractFunction(node, frame, ctx, this.isLocalFunction(node))
        break
      case "variable_declaration":
        if (this.isLocalVariableDeclaration(node)) this.extractLocalDeclaration(node, frame, ctx)
        // The decorator idiom is an ASSIGNMENT, and a `local X = f(X)` is the same
        // shape as `X = f(X)`; both are accepted and deduplicated by
        // `addRelationship`, so the site is published once either way.
        this.extractDecoratorApplication(node, frame, ctx)
        break
      case "assignment_statement":
        this.extractAssignment(node, frame, ctx)
        this.extractDecoratorApplication(node, frame, ctx)
        break
      case "function_call":
        this.processCall(node, frame, ctx)
        break
      case "return_statement":
        this.extractExport(node, frame, ctx)
        break
      case "for_statement":
        // M60 LUA-49: a for-clause binds names, and the frame never heard of it.
        this.registerLoopBindings(node, frame)
        break
      case "identifier":
        this.detectFrameworks(node.text, ctx)
        // M60 LUA-40: `uses` — a name read as a value. See emitNameRead for why the
        // role is read off the PARENT and never off the text.
        this.emitNameRead(node, frame, ctx)
        break
      case "dot_index_expression":
      case "method_index_expression":
      case "bracket_index_expression":
        // M60 LUA-41: `references` — a member read. The three forms are the whole
        // set the grammar produces for a qualified name, and one node type is one
        // pass over the same role test.
        this.emitMemberRead(node, frame, ctx)
        break
    }
  }

  /**
   * M60 LUA-40 — `uses`: a name this scope READS.
   *
   * Measured before it was written (script/m60/lua-ontology-census.ts, probe
   * B4-bare-name-read): 295,019 bare-name reads across 3,250 corpus files. The
   * type was absent, so the largest read surface the language has was invisible.
   *
   * The rule is a ROLE, read off the parent node, never a text shape. Each
   * exclusion is a different relationship that is already published or is not a
   * declaration at all:
   *
   *   callee of a function_call      -> that is `calls`, published by processCall
   *   a `variable_list` child        -> a DECLARATION, published as a symbol and
   *                                     as `contains`
   *   the LHS of an assignment       -> a WRITE, not a read
   *   a `field`'s key                 -> a table-literal KEY, a declaration site
   *   a `function_declaration` name  -> a member DECLARATION
   *   the RECEIVER of an index expr  -> part of a qualified name; that read is
   *                                     `references` (LUA-41), and publishing both
   *                                     would double-count one fact under two labels
   *   a `parameters` child           -> a parameter BINDING, not a use of it
   *
   * Confidence is 0.9, not 1.0, and the reason is not a hedge: the node proves
   * the file READS A NAME. Which binding that name denotes — a local, an
   * upvalue, a global, a stdlib function, a field of a required module — is not
   * written anywhere in the tree. The machine-readable reason code the honesty
   * contract §4 requires for anything under 1.0 is `evidenceClass:
   * "usage_contextual"`, which is this codebase's existing word for a link
   * established by a NAME in a value position (real-css-analyzer.ts:737).
   */
  /**
   * M60 LUA-45: node identity, the only way that works on this runtime.
   *
   * `web-tree-sitter` returns a FRESH wrapper object on every access, so
   * `parent.namedChild(0) === node` is false even when both name the same span —
   * measured on validation/m14/fixtures/lua/name-reads.lua, where the receiver
   * test silently never fired and published 3 edges it exists to suppress:
   * `apply -> config` at L22, `apply -> helper` at L24 and `never -> helper` at
   * L29. Every one of them states a qualified access twice under two labels.
   *
   * The identity that IS stable is the SPAN, which is what this compares. It is
   * the family's own idiom and not a local invention: real-c-analyzer.ts:2336,
   * :2525 and :6012 all compare `startIndex`/`endIndex` for exactly this reason.
   * `type` is compared too because a span can be covered by more than one node
   * type in a grammar that reuses a token, and a wrong-type match here would
   * suppress a real edge.
   */
  private isSameNode(a: Node | null | undefined, b: Node | null | undefined): boolean {
    if (!a || !b) return false
    return a.type === b.type && a.startIndex === b.startIndex && a.endIndex === b.endIndex
  }

  private emitNameRead(node: Node, frame: LuaFrame, ctx: LuaContext): void {
    const parent = node.parent
    if (!parent) return
    const pt = parent.type
    if (pt === "function_call") {
      if (this.isSameNode(parent.childForFieldName("name"), node) || this.isSameNode(parent.namedChild(0), node)) return
    } else if (pt === "variable_list" || pt === "parameters") {
      return
    } else if (pt === "assignment_statement") {
      if (this.isSameNode(parent.namedChild(0), node)) return
    } else if (pt === "field") {
      if (this.isSameNode(parent.childForFieldName("name"), node)) return
    } else if (pt === "function_declaration") {
      if (this.isSameNode(parent.childForFieldName("name"), node)) return
    } else if (pt === "dot_index_expression" || pt === "method_index_expression") {
      // M60 LUA-47: BOTH halves of a qualified name are excluded, and only the
      // receiver half used to be. `M.field` is a `dot_index_expression` whose
      // named children are the RECEIVER `M` and the FIELD `field`, so excluding
      // `namedChild(0)` alone left the field to reach `uses` as well — and
      // `emitMemberRead` publishes that same field as `references`, or
      // `processCall` publishes it as `calls`. One access, one span, two labels:
      //
      //   local v = tbl.member   ->  uses -> member       AND references -> member
      //   tbl:method()           ->  uses -> method       AND calls      -> method
      //   local v = tbl.inner.member -> uses -> inner, uses -> member,
      //                                references -> inner, references -> member
      //
      // Measured, 400 corpus files: 8,041 member edges carry BOTH a `uses` and a
      // `references` edge for the same member on the same line — 26.07% of every
      // `uses`+`references` edge on the corpus. Reproduce with
      // `npx tsx script/m60/lua-uses-references-double-publish.ts --cap 400`.
      //
      // It survived a reading because the exclusion is CORRECT and its COMMENT is
      // accurate — "the receiver head of a qualified name is not read on its own
      // account" is true, and it is about the head — so nothing asserted that the
      // field was covered, and the fixture that claims to pin this pair
      // (validation/m14/fixtures/lua/name-reads.expectation.json) forbids
      // `uses -> config` and `uses -> helper`, which are both RECEIVERS, and has
      // no row for `uses -> retries` or `uses -> record`, which are both FIELDS.
      // The suite was green on a defect it did not name. `validation/m14/fixtures/
      // lua/read-classes` now forbids all four, and the mutant in
      // script/m60/mutate-lua-read-classes.ts reinstates the old half-rule.
      //
      // The field of a `bracket_index_expression` is deliberately NOT excluded:
      // `tbl[key]` reads `key`, which is a VARIABLE holding the subscript, and
      // reading it is a real bare-name read. A literal `tbl["member"]` has a
      // `string` field, which never reaches here at all. That asymmetry is why the
      // two index forms are separate cases and not one.
      if (this.isSameNode(parent.namedChild(0), node)) return
      if (this.isSameNode(parent.namedChild(parent.namedChildCount - 1), node)) return
    } else if (pt === "bracket_index_expression") {
      // Receiver only — see the case above for why the field stays a `uses`.
      if (this.isSameNode(parent.namedChild(0), node)) return
    }
    // --- A READ OF A LEXICALLY VISIBLE LOCAL IS A TERMINAL BINDING, AND SAYING SO IS THE FIX -----
    //
    // `frame.localNames` already holds every `local x` this body (and its enclosing scopes, inherited by
    // the closure rule at :395) declares. The read emitter never consulted it, so `uses -> i`, `-> k`,
    // `-> v`, `-> n`, `-> state` were published as if they named a project-wide declaration.
    //
    // MEASURED on plenary.nvim (150 files): of 1,051 ambiguous targets, **0** could be tie-broken by the
    // importing file's own imports and 100% were same-scope names like `i`, `v`, `n`, `state`. A census
    // calls that "ambiguous", which is true and useless: the name is not ambiguous, it is LOCAL, and the
    // language already answered it.
    //
    // The policy spelling is the fleet's: `terminal-local-binding` (the same value php and clojure rows
    // carry through the shared taxonomy). Stamping it turns 1,051 "ambiguous" rows into a named
    // disposition — `R3` — without resolving anything the analyzer cannot prove.
    const isLexicalLocal = frame.localNames.has(node.text)
    this.addRelationship(
      ctx,
      frame.callable || "global",
      node.text,
      ASTEngine.RelationshipType.Uses,
      {
        luaSpecific: true,
        relationshipType: "lua_name_read",
        ...(isLexicalLocal ? { bindingPolicy: "terminal-local-binding", isLexicalLocal: true } : {}),
      },
      node,
      { confidence: 0.9 },
    )
  }

  /**
   * M60 LUA-41 — `references`: a MEMBER of a table read without calling it.
   *
   * Measured first, the same way: probe B3-member-read counted 198,720 qualified
   * reads across 2,643 files. A qualified read is the shape the family's
   * `references` is for and the shape this lane was missing: css's `var(--x)`
   * asserts a dependency on a NAME that may be declared in another file, and
   * `M.field` asserts exactly that — `M` is written, `field` is written, and
   * which module owns `field` is not written anywhere.
   *
   * The same four exclusions as `calls`/`contains` already rely on, each for the
   * same reason: a member's CALLEE is a `calls` edge (processCall), a member's
   * DECLARATION is a symbol plus a `contains` edge, a member ASSIGNED TO is a
   * write, and a `field`'s key is a table-literal key.
   *
   * A COMPUTED index (`dao[method or context .. "_by_" .. endpoint_key]`) has no
   * name, and LUA-22's payload lesson applies unchanged: a literal STRING index
   * does (`dao["rows"]`, read as `rows`), a number and a variable-held key do not.
   *
   * The TARGET is the member's own field name, which is what every other lua edge
   * uses for a member (LUA-13/LUA-15: `obj:method()` yields target `method`), and
   * the RECEIVER is recorded in metadata so a consumer that needs the qualified
   * path has it without this edge having to claim an identity it cannot prove.
   * The cost of that choice is measured and declared: two tables in one file can
   * both have a member `run`, and the bare name fuses them. The qualified path is
   * recorded per edge, so the ambiguity is recoverable rather than lost.
   */
  private emitMemberRead(node: Node, frame: LuaFrame, ctx: LuaContext): void {
    const parent = node.parent
    if (parent) {
      const pt = parent.type
      // LUA-45: span comparison, never `===` — see isSameNode.
      if (pt === "function_call" && (this.isSameNode(parent.childForFieldName("name"), node) || this.isSameNode(parent.namedChild(0), node))) return
      if (pt === "function_declaration" && this.isSameNode(parent.childForFieldName("name"), node)) return
      if (pt === "field" && this.isSameNode(parent.childForFieldName("name"), node)) return
      // M60 LUA-46: an assignment TARGET sits inside a `variable_list`, so the
      // `assignment_statement` exclusion below could never fire. Measured on the
      // wired grammar (script/m60/lua-grammar-shape.ts), `a = 1` parses as
      //
      //   assignment_statement {name=identifier}
      //     variable_list {name=identifier}
      //       identifier "a"
      //
      // so a target's PARENT is `variable_list`, and `namedChild(0)` of the
      // assignment_statement is that variable_list — never the target itself. The
      // exclusion was dead code on every write in the language, while the doc
      // comment above already claimed "a member ASSIGNED TO is a write". A comment
      // asserting a behaviour is not evidence that it exists; this lane has now
      // made that mistake twice (LUA-30, and here).
      //
      // MEASURED POPULATION over 3,252 corpus files: 84,354 assignment targets, of
      // which 69,521 are bare identifiers and 14,833 are QUALIFIED names. Each of
      // those 14,833 published a `references` edge for a member that was written
      // and never read — `memberlist_protocol.fields = 1` at
      // docker/contrib/wireshark/memberlist.lua:41, `pinfo.cols.protocol = proto`
      // at :126. That is 6.9% of the 214,155 member-shaped nodes in the corpus
      // stating a read that does not exist, and 4,461 of them duplicate a read of
      // the same member on the right-hand side of the same statement. Reproduce
      // with `npx tsx script/m60/lua-write-as-read.ts --full`.
      //
      // The same node type is a declaration's target list, so this also stops
      // `local x, y = 1, 2` from publishing a read of either bound name.
      if (pt === "variable_list") return
    }
    let member: string | undefined
    let memberNode: Node | undefined
    if (node.type === "bracket_index_expression") {
      const key = node.childForFieldName("field")
      if (key?.type !== "string") return
      member = this.stringValue(key)
      memberNode = key
    } else {
      const last = node.namedChildCount > 0 ? node.namedChild(node.namedChildCount - 1) : undefined
      if (last?.type !== "identifier") return
      member = last.text
      memberNode = last
    }
    if (!member || !memberNode) return
    const receiver = this.nameBearing(node.childForFieldName("table"))
    this.addRelationship(
      ctx,
      frame.callable || "global",
      member,
      ASTEngine.RelationshipType.References,
      {
        luaSpecific: true,
        relationshipType: "lua_member_read",
        ...(receiver ? { receiver } : {}),
      },
      memberNode,
      { confidence: 0.9 },
    )
  }

  private extractFunction(node: Node, frame: LuaFrame, ctx: LuaContext, isLocal: boolean): void {
    // M60 LUA-15: a member's identity is its container plus its own name, and
    // the two are recorded ONCE.
    //
    // This used to be `nameNode?.text`, which for `function Buffer:initialize()`
    // is the string "Buffer:initialize" — a PATH. So the symbol was filed as
    // name "Buffer:initialize" AND ownerName "Buffer" AND ownerKind Class: the
    // container stored twice, once inside the name. M49 W2's ruling is that a
    // member's identity is its container, not its bare name; the old shape
    // satisfied neither reading.
    //
    // The consequence was not cosmetic and is why this matters to a user: a call
    // edge carries the callee's own NAME (`obj:method()` yields target `method`,
    // see callee()), so it could never be joined to a declaration filed as
    // "Buffer:initialize". Call-to-declaration resolution failed for every
    // method in the language, silently — both sides looked well-formed.
    //
    // A declaration's name has three readings, and conflating them is how the
    // first version of the lua truth oracle reported its OWN bug as an analyzer
    // defect: the LABEL (full text — the scope a body belongs to), the NAME (the
    // field — the symbol's identity) and the OWNER (the receiver).
    const nameNode = node.childForFieldName("name") || node.namedChild(0)
    if (!nameNode) return // Anonymous function expressions are expression noise.
    const label = nameNode.text
    if (!label) return
    const { name, owner } = this.splitMemberName(nameNode, label)

    const parameters = this.extractParameters(node)
    const isMethod = !!owner
    // M60 LUA-19: `isLocal` tested for the `local` KEYWORD, which is not what
    // "local" means. A function declared without `local` but NESTED inside
    // another function is still lexically local to it:
    //
    //   local function spawn(...)        -- L72, spawn
    //     local onExit                   -- L74
    //     function onExit(code, signal)  -- L125  <- no `local` keyword
    //
    // was filed with scope "global" and a `contains global -> onExit` edge,
    // because the keyword test said "not local". The lua truth oracle found 47
    // such edges on luvit alone, every one of them a function nested inside
    // another. It is a scope-attribution defect, not a cosmetic one: `scope` is
    // what a consumer reads to decide where a symbol belongs, and a closure
    // declared inside `spawn` does not belong to the file's global scope.
    //
    // Calls INSIDE the nested function were already correct, which is why this
    // showed up only as unexplained `contains` edges and not as misattributed
    // calls: the walk sets childFrame.callable on the way in, so only the
    // symbol's own scope and the edge naming it used the keyword test.
    const lexicallyLocal = isLocal || !!frame.callable
    const symbol: ASTEngine.UniversalSymbol = {
      name,
      kind: isMethod ? ASTEngine.SymbolKind.Method : ASTEngine.SymbolKind.Function,
      range: this.nodeToRange(node),
      scope: lexicallyLocal ? (frame.callable || "global") : "global",
      visibility: lexicallyLocal ? "private" : "public",
      parameters,
      ownerName: owner,
      ownerKind: owner ? ASTEngine.SymbolKind.Class : undefined,
      // M60 LUA-37: the enclosing body's own symbol name, so a declaration nested
      // in this one can be contained BY IT rather than by its label. See
      // addContainsRelationships, which reads this and never reads `scope`.
      frameSelfName: frame.selfName,
      // qualifiedName keeps the full path, which is what it is FOR. The `name`
      // field is the identity; this is the path. Before the fix the path was
      // doing the identity's job and no path was recorded at all.
      qualifiedName: label,
      metadata: { luaSpecific: true, isLocal: lexicallyLocal, isMethod, ownerTable: owner, qualifiedName: label },
    }
    ctx.symbols.push(symbol)
    if (owner) {
      ctx.declaredTables.add(owner)
      ctx.patterns.add("Object-Oriented Programming")
      // M60 LUA-44: a member DECLARATION, which is what an `overrides` edge needs
      // on the overriding side. Recorded here, where the owner/member split has
      // already been made, rather than re-derived in the post-pass.
      const members = ctx.membersByOwner.get(owner) ?? new Map<string, number>()
      if (!members.has(name)) members.set(name, node.startPosition.row + 1)
      ctx.membersByOwner.set(owner, members)
    }
    // M60 LUA-44: the label is the IDENTITY (LUA-15's contract), so two
    // declarations of one label are two declarations of one name — which is
    // exactly what a redefinition is.
    const byLabel = ctx.declarationsByLabel.get(label) ?? []
    byLabel.push({ line: node.startPosition.row + 1, owner: owner ?? null, member: owner ? name : null })
    ctx.declarationsByLabel.set(label, byLabel)
    if (lexicallyLocal) ctx.globalVariables.delete(name)
  }

  // M60 LUA-15: split a declaration's name into its OWN name and its OWNER.
  //
  // In this grammar `function Buffer:initialize()` and `function
  // Buffer.readUInt8()` both put an index expression in the `name` field, with
  // the RECEIVER first and the FIELD last:
  //   method_index_expression
  //     table: (identifier "Buffer")
  //     :     (identifier "initialize")
  // so the field is the LAST named child and the receiver the first. Taking the
  // first yields "Buffer" — the table, not the method.
  private splitMemberName(nameNode: Node, label: string): { name: string; owner?: string } {
    if (nameNode.type !== "dot_index_expression" && nameNode.type !== "method_index_expression") {
      return { name: label }
    }
    const first = nameNode.namedChild(0)
    const last = nameNode.namedChildCount > 1 ? nameNode.namedChild(nameNode.namedChildCount - 1) : undefined
    const owner = first?.type === "identifier" ? first.text : undefined
    return { name: last?.text || label, owner }
  }

  private extractLocalDeclaration(node: Node, frame: LuaFrame, ctx: LuaContext): void {
    // M60 LUA-00: this asked for a `name_list` field, which the pinned grammar
    // does not have. The real shape is
    //   variable_declaration > [anon `local`] > assignment_statement
    //     > variable_list [name=identifier, ...] > expression_list [value=...]
    // so the name list is a `variable_list` CHILD, reached by node TYPE, never
    // by a field name. The old `childForFieldName("name_list") ||
    // namedChild(0)` returned the anon `local` token here, and because
    // plainVariableName rejects non-identifiers the whole declaration was
    // silently dropped: `local c = 3` published no symbol at all.
    // M60 LUA-23: a variable_declaration has TWO shapes, and the LUA-00 fix
    // handled only one:
    //   local a, b = 1, 2  ->  variable_declaration > assignment_statement
    //                                  > variable_list + expression_list
    //   local solo         ->  variable_declaration > variable_list      (no
    //                           assignment_statement at all)
    // Reading namedChild(0) as the assignment and then looking for a
    // variable_list INSIDE it returned nothing for the second shape, so a bare
    // `local x` produced no symbol and no containment edge. It was already broken
    // before LUA-00 and survived that fix, because the corpus measurement was
    // byte-identical across the change and nothing asserted the shape. The
    // committed fixture lane caught it on its first run.
    const first = node.type === "variable_declaration" ? node.namedChild(0) : node
    const assignment = first?.type === "assignment_statement" ? first : undefined
    const variableList = assignment
      ? this.childOfType(assignment, "variable_list")
      : (first?.type === "variable_list" ? first : undefined)
    if (!variableList) return
    for (let i = 0; i < variableList.namedChildCount; i++) {
      const variable = variableList.namedChild(i)
      const name = this.plainVariableName(variable)
      if (!variable || !name) continue
      frame.localNames.add(name)
      // A bare `local x` has no assignment and therefore no value; the two
      // shapes differ here as well as at the lookup above.
      const value = assignment ? this.assignmentValue(assignment) : undefined
      const isTable = this.isTableNode(value)
      if (isTable) ctx.declaredTables.add(name)
      ctx.symbols.push({
        name,
        kind: ASTEngine.SymbolKind.Variable,
        range: this.nodeToRange(variable),
        scope: frame.callable || "global",
        // M60 LUA-37: a declaration inside a body is contained by the FUNCTION whose
      // body it is, so the owner is that function's own name (`selfName`), not the
      // function's own owner. `function fs.appendFile()` has owner "fs" and self
      // "appendFile", and a local inside it must read `appendFile -> localName`:
      // "fs" is the owner of the METHOD, and using it filed the local as a sibling
      // of the method rather than a member of it, which cost 525 unexplained
      // contains edges on an 83-file kong slice.
      ownerName: frame.selfName ?? frame.owner ?? frame.callable,
        frameSelfName: frame.selfName,
        ownerKind: frame.callable ? ASTEngine.SymbolKind.Function : undefined,
        visibility: frame.callable ? "private" : "public",
        metadata: { luaSpecific: true, isLocal: true, isTable, tableFields: isTable ? this.tableFieldNames(value!) : [] },
      })
    }
  }

  /**
   * M60 LUA-49: a for-clause BINDS a name, and the frame never heard of it.
   *
   * `extractAssignment` suppresses a local re-assignment with
   * `frame.localNames.has(name)` — the one line standing between a re-assignment and
   * a fabricated declaration. `localNames` was filled from exactly one place,
   * `variable_declaration` (real-lua-analyzer.ts:649), so every OTHER binding form in
   * the language fell through it. A generic-for clause is the common one:
   *
   *     for _, line in ipairs(lines) do
   *       line = line:match("(.-)%%") or line     <- a re-assignment
   *     end
   *
   * `line` is bound by the clause, so the statement above re-assigns a local and
   * declares nothing. The analyzer had no record of the binding, published a
   * `variable` SYMBOL for it, and `addContainsRelationships` then published
   * `contains get_packages -> line` — a containment edge for a declaration that never
   * happened, sitting on the assignment's line rather than the clause's.
   *
   * Found by the ORACLE rather than by reading: `lua-truth-oracle.ts` records
   * for-clause names in `localsIn` (for its own LUA-26 exemption), so it correctly
   * declined to derive the re-assignment, and the two disagreed. Four unexplained
   * `contains` edges over ~600 corpus files, every one this shape:
   * `contains get_packages -> line` (snacks.nvim/lua/snacks/image/doc.lua:131),
   * `contains json -> item` (snacks.nvim/lua/snacks/picker/source/proc.lua:172),
   * and one each in kong and luarocks.
   *
   * WHAT THIS DOES NOT DO, stated because the omission is the other half of the
   * defect: the loop BINDING itself is still not published as a declaration. Lua
   * binds `line` there, and neither a symbol nor a `contains` edge says so — the
   * edge that used to appear was on the wrong line and for the wrong reason.
   * Publishing the binding is the larger change and it is not made here: `for k, v in
   * pairs(t)` is one of the most frequent constructs in Lua, so it is a symbol-count
   * and payload decision for the whole graph surface, not a lane-local fix. Reported
   * rather than done (§8 of the workstream, and limitation 14 of the doc).
   *
   * Scope: the name is recorded WITH THE LOOP'S END OFFSET, and the re-assignment
   * test asks whether that loop is still lexically open at the assignment. That is
   * not a refinement, it is the whole correctness of the rule: Lua scopes a loop
   * variable to the loop body, so
   *
   *     for _, v in ipairs(t) do v = f(v) end   -- a RE-assignment
   *     v = 5                                    -- a DIFFERENT binding
   *
   * are different facts. Recording the name in `localNames` unconditionally, which is
   * what the first version of this fix did, got the first line right and the second
   * one wrong: it suppressed 18 real `contains` edges on kong alone. The oracle caught
   * it as 18 MISSING, which is the oracle working — it derives the post-loop
   * assignment because the loop really has closed.
   *
   * Lua has no block scope for locals — a `do ... end` does not open one — so the
   * binding goes in the ENCLOSING FUNCTION's frame rather than a block frame, and the
   * loop's own extent is what bounds it. At file scope `frame.callable` is undefined
   * and `extractAssignment`'s existing `frame.callable &&` guard still lets a
   * file-scope assignment declare a global, which is correct: after
   * `for _, v in ...` ends at file scope, `v = 5` assigns a global.
   */
  private registerLoopBindings(node: Node, frame: LuaFrame): void {
    const clause = node.namedChild(0)
    if (!clause) return
    const end = node.endIndex
    const add = (n: Node | null): void => {
      if (n?.type !== "identifier") return
      let list = frame.loopBindings
      if (!list) frame.loopBindings = list = []
      list.push({ name: n.text, endIndex: end })
    }
    if (clause.type === "for_numeric_clause") {
      add(clause.childForFieldName("name"))
      return
    }
    if (clause.type !== "for_generic_clause") return
    for (let i = 0; i < clause.namedChildCount; i++) {
      const list = clause.namedChild(i)
      if (list?.type !== "variable_list") continue
      for (let j = 0; j < list.namedChildCount; j++) add(list.namedChild(j))
    }
  }

  /** Is `name` bound by a for-clause whose loop is still open at byte offset `at`? */
  private inOpenLoopBinding(frame: LuaFrame, name: string, at: number): boolean {
    const list = frame.loopBindings
    if (!list) return false
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].name === name && at < list[i].endIndex) return true
    }
    return false
  }

  /**
   * THE MISSING DECLARATION FORM: `Recv.field = function(...) ... end`.
   *
   * MEASURED DEFECT. `extractAssignment` returns at `plainVariableName`, which is
   * `undefined` for any `dot_index_expression` LHS — and the accompanying comment
   * calls that "field/table mutations are not declarations". That is true of
   * `M.counter = 1`, and FALSE of `M.fn = function() end`, which declares a
   * FUNCTION on the table exactly as `function M.fn() end` does. The two spellings
   * are the same declaration to the language and were not the same declaration to
   * this analyzer, so 109 of them across the plenary corpus produced NO SYMBOL AT
   * ALL. Everything downstream inherits the hole:
   *
   *   `state.lua:87  state.format_argument = function(...)`
   *                 -> no symbol named format_argument
   *   `assert.lua:15 failure_message = astate.format_argument(failure_message)`
   *                 -> `calls` edge targeting `format_argument`, no declaration to
   *                    bind, GAP
   *
   * Measured on the live lua store (`.tmp-s2-lua`, 122 files): 11 of the 132
   * source-symbol-attributed `calls` GAP rows name a field this form declares,
   * across 6 files — and the store carries the 109 declarations as 0 symbols.
   * The gap was recorded as "calls GAP 450", and a share of it is not a binding
   * policy defect at all: the declaration was never published.
   *
   * THE SHAPE IS CHECKED, NOT THE NAME. A `dot_index_expression` LHS is emitted
   * only when the RHS is a `function_definition`. A field assigned a table, a
   * number, a call result or a string is a MUTATION of a value and stays
   * unpublished — that is the guard that keeps this from flooding the store with
   * symbols for every `M.x = nil`. Method form (`Recv:field = function`) is
   * accepted too: it is an implicit-`self` member of the same table.
   *
   * OWNER is the HEAD of the receiver path, for the reason `functionOwner` gives
   * for the `function Recv.field()` form: `a.b.f = function() end` has no symbol
   * filed under `a.b`, so `a` is the only resolvable container. `qualifiedName`
   * keeps the full path, which is what that field is FOR (M60 LUA-15).
   *
   * AND THE CONTAINER IS ADDED TO `declaredTables`, which is not cosmetic: it is
   * what makes `constructorTarget` and `collectSupertypeLinks` see a table that
   * was introduced only by member assignment (`local utils = {}` in one statement,
   * members attached in others), matching what `extractFunction` already does for
   * the `function Recv.field()` spelling.
   */
  private extractFieldFunctionDeclaration(node: Node, frame: LuaFrame, ctx: LuaContext): void {
    const variableList = this.childOfType(node, "variable_list")
    if (!variableList) return
    // READ THE EXPRESSION LIST, not `assignmentValue`. That helper returns
    // `childForFieldName("value")?.namedChild(0)`, and on THIS grammar the `value`
    // field of an assignment_statement is the expression_list's own single child —
    // measured: `variable_list | expression_list` as the two named children, while
    // `childForFieldName("value")` hands back `function_definition` directly. So
    // `assignmentValue` descended one level too far and returned the definition's
    // first named child (`parameters`), which is never a function_definition and
    // made this method a no-op. Reading the expression_list here is the shape every
    // other assignment reader in this file uses.
    const value = this.childOfType(node, "expression_list")?.namedChild(0)
    // A declaration only when the value IS a function. Everything else on a
    // field LHS is a value mutation, which this method deliberately does not
    // publish — see the docstring.
    if (value?.type !== "function_definition") return
    for (let i = 0; i < variableList.namedChildCount; i++) {
      const variable = variableList.namedChild(i)
      if (!variable) continue
      if (variable.type !== "dot_index_expression" && variable.type !== "method_index_expression") continue
      const field = variable.namedChild(variable.namedChildCount - 1)
      const receiver = variable.childForFieldName("table")
      if (field?.type !== "identifier" || receiver?.type !== "identifier") continue
      const name = field.text
      const owner = receiver.text
      if (!name || !owner) continue
      ctx.declaredTables.add(owner)
      ctx.symbols.push({
        name,
        kind: ASTEngine.SymbolKind.Method,
        range: this.nodeToRange(variableList),
        scope: frame.callable || "global",
        ownerName: owner,
        frameSelfName: frame.selfName,
        ownerKind: ASTEngine.SymbolKind.Class,
        visibility: frame.callable ? "private" : "public",
        qualifiedName: `${owner}.${name}`,
        parameters: this.extractParameters(value),
        metadata: {
          luaSpecific: true,
          isLocal: !!frame.callable,
          isMethod: true,
          ownerTable: owner,
          qualifiedName: `${owner}.${name}`,
          // The form is the disclosure: a consumer that must not treat an
          // assignment-declared member as a `function Recv.field` declaration can
          // tell them apart without re-parsing.
          declarationForm: "field-assignment",
        },
      })
      const members = ctx.membersByOwner.get(owner) ?? new Map<string, number>()
      if (!members.has(name)) members.set(name, variable.startPosition.row + 1)
      ctx.membersByOwner.set(owner, members)
    }
  }

  private extractAssignment(node: Node, frame: LuaFrame, ctx: LuaContext): void {
    if (node.parent?.type === "variable_declaration" && this.isLocalVariableDeclaration(node.parent)) return
    // THE DECLARATION FORM, before the NAME form: a `Recv.field = function` LHS is
    // not a plain variable name and would be skipped below.
    this.extractFieldFunctionDeclaration(node, frame, ctx)
    // M60 LUA-00: `name_list` is not a field in this grammar; the name list is
    // a `variable_list` child (see extractLocalDeclaration for the full shape).
    const variableList = this.childOfType(node, "variable_list")
    if (!variableList) return
    const value = this.assignmentValue(node)
    for (let i = 0; i < variableList.namedChildCount; i++) {
      const variable = variableList.namedChild(i)
      const name = this.plainVariableName(variable)
      if (!variable || !name) continue // field/table mutations are not declarations
      // The `frame.callable &&` guard covers the LOCAL case only, and must NOT cover the
      // loop case. At file scope, `x = 1` with no `local` assigns a GLOBAL and does
      // declare a symbol — that is the language's rule and it is why the guard
      // exists. But a for-clause binds a real local at file scope too, so
      //
      //   for _, v in ipairs(X) do
      //     _, v = next(v)          <- a RE-assignment, at FILE SCOPE
      //   end
      //
      // declares nothing. Folding the loop test inside the guard exempted file-scope
      // loops and published 7 fabricated `contains` edges over the 4-repo oracle draw
      // — `contains global -> _` and `-> v` at
      // kong/db/schema/entities/clustering_data_planes.lua:7, `contains global -> l`
      // at plenary.nvim/lua/plenary/scandir.lua:22, and four more. The oracle found
      // all seven, in one shape, which is the strongest evidence available that the
      // rule is one rule and not seven.
      if ((frame.callable && frame.localNames.has(name)) || this.inOpenLoopBinding(frame, name, node.startIndex)) continue // local re-assignment
      const isTable = this.isTableNode(value)
      if (isTable) ctx.declaredTables.add(name)
      ctx.symbols.push({
        name,
        kind: ASTEngine.SymbolKind.Variable,
        range: this.nodeToRange(variable),
        scope: frame.callable || "global",
        ownerName: frame.selfName ?? frame.owner ?? frame.callable,
        frameSelfName: frame.selfName,
        ownerKind: frame.callable ? ASTEngine.SymbolKind.Function : undefined,
        visibility: frame.callable ? "private" : "public",
        metadata: { luaSpecific: true, isGlobal: !frame.callable, isTable, tableFields: isTable ? this.tableFieldNames(value!) : [] },
      })
      if (!frame.callable) ctx.globalVariables.add(name)
    }
  }

  private processCall(node: Node, frame: LuaFrame, ctx: LuaContext): void {
    // M60 LUA-01: there is no `function` field on a function_call in this
    // grammar. The callee is the call's `name` field, and it is either a plain
    // identifier (`require(...)`) or an index expression (`M.new(...)`,
    // `obj:method(...)`). The old `childForFieldName("function") || ... ||
    // namedChild(0)` reached the right node only by accident, through the
    // fallback, which is exactly the arrangement that hid the other four.
    const functionNode = node.childForFieldName("name") || node.namedChild(0)
    if (!functionNode) return
    // M60 LUA-13: `node.text` on a multi-line callee is a SOURCE SNIPPET, not
    // a name. `obj\n  .method()` yields the 4-character-per-line text
    // "obj\n  .method", which is not a symbol, cannot be matched to a
    // declaration, and is dropped downstream by the pool-worker's garbage-target
    // filter (src/ast/pool-worker.ts:391 rejects any target containing a
    // newline). Measured consequence: writing the identical call on one line
    // produced the edge `caller2 -> obj.method` and splitting it across two
    // lines produced NO EDGE AT ALL. So the bug is not merely an ugly name — it
    // silently deletes a call from the graph, and line breaks are ordinary in
    // real Lua.
    //
    // The fix is to read the callee's NAME from its structure: an index
    // expression is `table <op> field`, so the symbol is the field, and the
    // receiver is kept in metadata rather than concatenated into the name. The
    // line still comes from the name-bearing node, which is unchanged.
    const callee = this.callee(functionNode)
    if (!callee) return
    const callName = callee.name
    // IDENTITY is the field; a NAME MATCH is the qualified path. Conflating them
    // is a regression this lane already made once: the LUA-13 fix made the edge
    // target the callee's field, which silently killed every check comparing
    // callName against a dotted name — including the Coroutines pattern, dead
    // from wave 2 until the LUA-02 gate caught it. `coroutine.create(f)` has
    // identity "create" and qualified name "coroutine.create", and only the
    // second can be matched against a library.
    const qualified = functionNode.text
    this.detectFrameworks(qualified, ctx)

    const values = this.callArguments(node)
    const firstString = this.stringValue(values[0])
    if (callName === "require" || callName === "module") {
      if (firstString) this.addImport(firstString, frame, node, ctx)
      return
    }
    if (callName === "pcall" || callName === "xpcall") {
      if (values[0]?.text === "require") {
        const moduleName = this.stringValue(values[1])
        if (moduleName) this.addImport(moduleName, frame, node, ctx)
      }
    }

    const source = frame.callable || "global"
    if (callName !== "pcall" && callName !== "xpcall") {
      // M60 LUA-56: THE CALLEE'S SHAPE TRAVELS WITH THE EDGE. See `callee()`: the branch that
      // produced `callName` also decided whether that name was WRITTEN as a bare identifier or
      // as the FIELD of a receiver this edge does not carry, and the fact was discarded until
      // now. It is additive metadata — every consumer that ignores it sees the identical graph —
      // and it is the fact that separates the two mechanisms LUA-G5 recorded as one class.
      this.addRelationship(ctx, source, callName, ASTEngine.RelationshipType.Calls, { luaSpecific: true, ...callee.shapeMark }, callee.nameNode)
    }

    if (qualified === "coroutine.create" || qualified === "coroutine.wrap") {
      ctx.patterns.add("Coroutines")
      ctx.coroutineCalls++
    }
    if (callName === "setmetatable") {
      ctx.patterns.add("Object-Oriented Programming (Metatables)")
      const target = values[0]
      const metatable = values[1]
      // M60 LUA-32: BOTH arguments must be names, not expressions. The guard below
      // only ever checked the first argument, so `setmetatable(self, { __index =
      // super })` published `extends self -> { __index = super }` — the whole
      // table constructor as the TARGET. Two measured losses on kong:
      // `self -> { __index = super }` at kong/db/dao/init.lua:990 and
      // `_M -> { __call = ..., __index = ... }` at kong/cmd/utils/log.lua:88, whose
      // target spans five lines.
      //
      // That second one is why this hid for so long: the target contains NEWLINES,
      // and pool-worker's target filter rejects any target containing one, so the
      // edge never reached the store. Through the pipeline the defect was
      // INVISIBLE — the edge was simply absent, indistinguishable from an edge that
      // was never derived. It surfaced only from the direct-path/pipeline seam
      // probe added in LUA-31, which compares the two paths per file and reports
      // labels the pipeline drops. Same defect class as LUA-29 on a path LUA-29's
      // whitelist never touched.
      const srcName = this.nameBearing(target)
      const mtName = this.nameBearing(metatable)
      // M60 LUA-48: a table is not its own base. `setmetatable(M, M)` sets M's
      // metatable to itself — an idiom for making a module table self-referential,
      // not an inheritance relation — and the guard published `extends M -> M`, a
      // type relation the language cannot express.
      //
      // Measured by script/m60/lua-labelling-audit.ts over the whole 3,252-file draw:
      // 2 self-edges on `extends`, both of this shape —
      // `return setmetatable(M, M)` at lazy.nvim/lua/lazy/state.lua:45 and
      // `local ret = setmetatable(M, M)` at trouble.nvim/lua/trouble/cache.lua:59 —
      // at confidence 1.0 and `evidenceClass: structural`, i.e. asserted as parse
      // facts. A fabricated edge is what poisons `bb_graph`, `bb_impact` and
      // `bb_migrate`: `extends M -> M` reads downstream as "M inherits from M",
      // which is a cycle no refactoring advice should be built on.
      //
      // The same audit found 3 `contains` self-edges that are NOT this defect and are
      // deliberately left alone: `function sum.sum(a, b)` at
      // luarocks/spec/fixtures/busted_project/sum.lua:3 is a method named `sum` on
      // owner `sum`, and a Lua table may carry a member with its own name. The
      // distinction is whether the relation is TYPE-TO-TYPE or CONTAINER-TO-MEMBER,
      // and only the first is inexpressible.
      if (target && metatable && !this.isTableNode(target) && srcName && mtName && srcName !== mtName) {
        this.addRelationship(ctx, srcName, mtName, ASTEngine.RelationshipType.Extends, { luaSpecific: true, relationshipType: "lua_metatable" }, metatable)
      }
      if (metatable?.type === "identifier") {
        const tableName = metatable.text
        ctx.declaredTables.add(tableName)
      }
    }

    const constructor = this.constructorTarget(functionNode, ctx)
    if (constructor) {
      this.addRelationship(ctx, source, constructor, ASTEngine.RelationshipType.Instantiates, { luaSpecific: true, relationshipType: "instantiates" }, callee.nameNode)
    }

    if (callName === "class" || qualified === "Object:extend" || qualified === "Object.extend") {
      const className = firstString
      if (className) {
        ctx.symbols.push({
          name: className,
          kind: ASTEngine.SymbolKind.Class,
          range: this.nodeToRange(node),
          scope: source,
          ownerName: frame.selfName ?? frame.owner ?? frame.callable,
        frameSelfName: frame.selfName,
          metadata: { luaSpecific: true, isLibraryClass: true },
        })
      }
      ctx.patterns.add("Object-Oriented Programming (Libraries)")
    }
  }

  private addImport(moduleName: string, frame: LuaFrame, node: Node, ctx: LuaContext): void {
    ctx.imports.push({
      module: moduleName,
      items: [],
      isDefaultImport: true,
      isNamespaceImport: false,
      range: this.nodeToRange(node),
      metadata: { luaSpecific: true },
    })
    // THE FILE CLAIM, or nothing.
    //
    // The target of this edge is a MODULE NAME and the gate's key space holds DECLARATIONS, so the
    // edge reads `unresolved` — 5,645 of this lane's `imports` edges, the largest single share of
    // the programme's most repeated cause. "Names no symbol" is not the same as "says nothing
    // checkable": the project can be asked whether it CARRIES THE FILE this module names, and the
    // guard answers that from the filesystem, in the lane's own admitted extension.
    //
    // WHY THIS IS NOT THE `isExternal` MARKER THIS LANE ALREADY MEASURED AND REFUSED. An external
    // owner claim on these targets was priced at 5,485 marked / 1,560 REFUTED (measured
    // 2026-10-09, `incoming-split-lua-full.log`, mark M4): `imports lapis.application` has owner
    // `lapis`, and the project declares `lapis`, so the claim is FALSE as stated. A file claim is a
    // different, CHECKABLE statement about the same edge, and the guard writes it only where the
    // file is really there — so it can never raise `resolved` and it can never excuse a gap the
    // project can disprove.
    const fileClaim = this.moduleFileClaim(moduleName, ctx)
    this.addRelationship(ctx, frame.callable || "global", moduleName, ASTEngine.RelationshipType.Imports, {
      luaSpecific: true,
      relationshipType: "lua_require",
      ...(fileClaim !== null ? { importProjectFile: fileClaim } : {}),
    }, node)
    // A required module name is a real signal and is kept. The bare-identifier
    // rules (World of Warcraft's CreateFrame/UIParent, Wireshark's
    // Proto/DissectorTable) are NOT reproduced here: those are globals that any
    // file may define, and LUA-04 measured exactly that failure.
    if (moduleName.startsWith("resty")) ctx.frameworks.add("OpenResty")
    if (moduleName === "socket" || moduleName === "lfs" || moduleName === "cjson" || moduleName === "ssl") ctx.frameworks.add("LuaRocks Core Modules")
    if (moduleName === "lapis") ctx.frameworks.add("Lapis")
    if (moduleName === "middleclass" || moduleName === "classic" || moduleName === "30log") ctx.patterns.add("Object-Oriented Programming (Libraries)")
    if (moduleName === "hs" || moduleName.startsWith("hs.")) ctx.frameworks.add("Hammerspoon")
    if (moduleName.startsWith("lovr")) ctx.frameworks.add("LÖVR (VR/AR)")
  }

  /**
   * THE FILE CLAIM for one module name, or null when no candidate can be confirmed.
   *
   * WHAT IT ASSERTS, in the exact words of the guard's own contract: the project carries an admitted
   * `.lua` file that this `require` names. It asserts NOTHING about symbols, so it can never raise
   * `resolved`, and it is written ONLY where the guard confirmed a candidate on disk — a claim the
   * project would refute is worse than no claim, because the gate checks a claim BEFORE the count.
   *
   * WHEN IT IS SILENT, and both silences are deliberate:
   *   * NO ROOT, NO CLAIM. `analyze` without an absolute `projectRoot` (the fixture runner, a
   *     one-off parse) states no claim at all rather than guessing a base. A caller that wants the
   *     claim must hand the analyzer the project it is reading inside;
   *   * NO CANDIDATE, NO CLAIM. `require("luarocks.fs")`, `require("tap")` and the rest of the
   *     residue name files this corpus does not carry — those edges keep their target and stay
   *     unresolved, which is TRUE, rather than being marked external to make a column smaller.
   *
   * The candidate arithmetic is `luaModuleFileCandidates`; the ADMITTED-EXTENSION clause, the
   * inside-the-project clause, the size cap and the `statSync` are the shared guard's, so this lane
   * cannot relax them by editing its own spelling of them.
   */
  private moduleFileClaim(moduleName: string, ctx: LuaContext): string | null {
    const { projectRoot, filePath } = ctx
    if (projectRoot === undefined || filePath === undefined) return null
    const cached = ctx.moduleFileClaims?.get(moduleName)
    if (cached !== undefined) return cached
    const fileRel = path.relative(projectRoot, filePath).split(path.sep).join("/")
    const claim = fileClaimForTarget({
      projectRoot,
      filePath,
      // THE TARGET AS WRITTEN. The guard folds it itself before the extras below; the claim is a
      // statement ABOUT this string and never a rewrite of it.
      written: moduleName,
      // THE LANE'S OWN ADMITTED LIST out of the router: lua admits `.lua` alone, so a candidate of
      // any other extension can never verify while a miss still refutes — which is why this clause
      // is the guard's and not this file's.
      admittedExtensions: ["lua"],
      extraCandidates: luaModuleFileCandidates(moduleName, fileRel),
      // The indexer's own admission cap: a file above it is not in the population a claim is
      // checked against, so a claim about it would be REFUTED rather than unverified.
      maxFileSizeBytes: FILE_CLAIM_MAX_BYTES,
    })
    ctx.moduleFileClaims?.set(moduleName, claim)
    return claim
  }

  // M60 LUA-06: this was ORDER-DEPENDENT, and therefore wrong. `declaredTables`
  // was filled during the same single traversal that read it, so whether a
  // constructor call produced an edge depended on whether the table's
  // declaration happened to appear EARLIER IN THE FILE. Proven by probe, with
  // the two files differing only in statement order:
  //
  //   local A = {}            A.new()
  //   function A.new() end    local A = {}
  //   A.new()                 function A.new() end
  //
  //   first  -> instantiates global->A   (edge present)
  //   second -> NO EDGE                  (same semantics, no edge)
  //
  // A relationship that depends on where its declaration sits is not a fact
  // about the program, it is a fact about the traversal. The fix is a PRE-PASS:
  // collect every name this file binds to a table, before any call is examined.
  // One traversal, order-independent.
  private constructorTarget(functionNode: Node, ctx: LuaContext): string | undefined {
    if (!["dot_index_expression", "method_index_expression"].includes(functionNode.type)) return undefined
    const method = functionNode.childForFieldName("method") || functionNode.childForFieldName("field")
    const table = functionNode.childForFieldName("table")
    if ((method?.text === "new" || method?.text === "constructor") && table?.text && ctx.declaredTables.has(table.text)) return table.text
    return undefined
  }

  // M60 LUA-06: collect the file's table-valued names BEFORE the walk, so a
  // constructor call does not depend on the order of the declaration.
  private collectDeclaredTables(root: Node, ctx: LuaContext): void {
    const stack: Node[] = [root]
    while (stack.length > 0) {
      const node = stack.pop()!
      if (node.type === "variable_declaration" || node.type === "assignment_statement") {
        const inner = node.type === "variable_declaration" ? node.namedChild(0) : node
        const list = inner?.type === "assignment_statement" ? inner.namedChild(0) : undefined
        const values = inner?.type === "assignment_statement" ? inner.namedChild(1) : undefined
        const first = values?.namedChild(0)
        if (list?.type === "variable_list" && first?.type === "table_constructor") {
          for (let i = 0; i < list.namedChildCount; i++) {
            const id = list.namedChild(i)
            if (id?.type === "identifier") ctx.declaredTables.add(id.text)
          }
        }
      }
      if (node.type === "function_declaration") {
        const nm = node.childForFieldName("name")
        if (nm && (nm.type === "dot_index_expression" || nm.type === "method_index_expression")) {
          const recv = nm.namedChild(0)
          if (recv?.type === "identifier") ctx.declaredTables.add(recv.text)
        }
      }
      for (let i = 0; i < node.namedChildCount; i++) { const c = node.namedChild(i); if (c) stack.push(c) }
    }
  }

  /**
   * M60 LUA-44: derived table -> the tables its member lookup falls back to.
   *
   * Lua has NO inheritance keyword, so a grammar inventory can never find this
   * relation — it is a CONVENTION over three ordinary constructs, and the
   * ontology-coverage gate's own json ruling says in as many words that a grammar
   * cannot see a convention. All three forms are read here because all three mean
   * the same thing for an override:
   *
   *   setmetatable(D, B)            D's members fall back to B's  (direct)
   *   setmetatable(D, {__index = B})  the same, through an inline metatable
   *   local Mt = {__index = B}; setmetatable(D, Mt)   the same, through a named
   *                                    metatable — kong's idiom, and the shape
   *                                    probe B2 actually found
   *   D.__index = B                 the same, assigned after the fact
   *
   * The named-metatable form needs TWO HOPS and is why this method does not simply
   * read the second argument: `setmetatable(_lmdb, _lmdb_mt)` names a METATABLE,
   * and reading it as a supertype would make every metatable in the corpus look
   * like a base class. Resolving `Mt -> Mt.__index -> Base` is the difference
   * between the two, and it is a derivation over parse facts rather than a guess:
   * both hops are written in the file.
   *
   * The third form is deliberately absent from the B2 probe in
   * script/m60/lua-ontology-census.ts, which reads only the inline
   * `setmetatable` forms and therefore UNDER-counts (1 occurrence). That probe is
   * the falsifiable instrument for the ruling; this is the analyzer's wider read,
   * and the gap between them is disclosed rather than reconciled by widening the
   * probe until the numbers agree.
   */
  private collectSupertypeLinks(root: Node, ctx: LuaContext): void {
    const link = (derived: string | undefined, base: string | undefined): void => {
      if (!derived || !base || derived === base) return
      if (ctx.declaredTables.has(derived) || ctx.declaredTables.has(base)) {
        const set = ctx.supertypeLinks.get(derived) ?? new Set<string>()
        set.add(base)
        ctx.supertypeLinks.set(derived, set)
      }
    }
    /** The `__index = Base` field of a table literal, or undefined. The `field`
     * node's KEY is the role test, so a table literal that merely CONTAINS the
     * string "__index" as a value cannot match. */
    const indexField = (table: Node | null | undefined): string | undefined => {
      if (table?.type !== "table_constructor") return undefined
      for (let i = 0; i < table.namedChildCount; i++) {
        const f = table.namedChild(i)
        if (f?.type !== "field") continue
        const key = f.childForFieldName("name") ?? f.namedChild(0)
        const value = f.namedChild(1)
        if (key?.text === "__index" && value?.type === "identifier") return value.text
      }
      return undefined
    }
    /** Metatable variable -> the table its `__index` names. */
    const metatableIndex = new Map<string, string>()
    /** Deferred, because a metatable variable may be DEFINED AFTER the
     * `setmetatable` call that uses it, and this walk is a stack, not source order. */
    const pending: Array<{ derived: string | undefined; second: Node | null | undefined }> = []
    const stack: Node[] = [root]
    while (stack.length > 0) {
      const node = stack.pop()!
      if (node.type === "function_call") {
        const fn = node.childForFieldName("name")
        const args = node.childForFieldName("arguments")
        if (fn?.type === "identifier" && (fn.text === "setmetatable" || fn.text === "setmetatable2")) {
          const a0 = args?.namedChild(0) ?? null
          pending.push({ derived: a0?.type === "identifier" ? a0.text : undefined, second: args?.namedChild(1) ?? null })
        }
      }
      if (node.type === "variable_declaration" || node.type === "assignment_statement") {
        const inner = node.type === "variable_declaration" ? node.namedChild(0) : node
        if (inner?.type === "assignment_statement") {
          const list = inner.namedChild(0)
          const values = inner.namedChild(1)
          const table = values?.type === "expression_list" ? values.namedChild(0) : undefined
          const base = indexField(table)
          if (base && list?.type === "variable_list") {
            for (let i = 0; i < list.namedChildCount; i++) {
              const id = list.namedChild(i)
              if (id?.type === "identifier") metatableIndex.set(id.text, base)
            }
          }
        }
      }
      for (let i = 0; i < node.namedChildCount; i++) { const c = node.namedChild(i); if (c) stack.push(c) }
    }
    // Resolve the deferred sites now that every metatable variable is known.
    for (const site of pending) {
      const second = site.second
      if (second?.type === "identifier") {
        // A NAMED metatable: follow its `__index` if it has one, otherwise the
        // second argument IS the base (`setmetatable(D, B)`).
        link(site.derived, metatableIndex.get(second.text) ?? second.text)
      } else {
        const base = indexField(second)
        if (base) link(site.derived, base)
      }
    }
    // `D.__index = Base` — the metamethod field assigned after the fact.
    const stack2: Node[] = [root]
    while (stack2.length > 0) {
      const node = stack2.pop()!
      if (node.type === "assignment_statement") {
        const list = node.namedChild(0)
        const values = node.namedChild(1)
        const lhs = list?.type === "variable_list" ? list.namedChild(0) ?? null : null
        const rhs = values?.type === "expression_list" ? values.namedChild(0) ?? null : null
        if (
          (lhs?.type === "dot_index_expression" || lhs?.type === "method_index_expression") &&
          lhs.namedChild(lhs.namedChildCount - 1)?.text === "__index" &&
          rhs?.type === "identifier"
        ) {
          const receiver = lhs.namedChild(0)
          link(receiver?.type === "identifier" ? receiver.text : undefined, rhs.text)
        }
      }
      for (let i = 0; i < node.namedChildCount; i++) { const c = node.namedChild(i); if (c) stack2.push(c) }
    }
  }

  /**
   * M60 LUA-51 — a WRITTEN supertype CLAUSE, expressed as an ordinary call argument.
   *
   * MEASURED BEFORE THIS METHOD EXISTED (script/m60/lua-supertype-arg-probe.ts, over
   * the 3,250 admitted corpus files): 7 written supertype arguments across 5 files,
   * of which 2 are inheritance and neither was emitted. The two:
   *
   *   luarocks/vendor/argparse.lua:277   local Command = class({...}, {...}, Parser)
   *   luarocks/vendor/argparse.lua:328   local Option  = class({...}, {...}, Argument)
   *
   * `extends` read only `setmetatable` (real-lua-analyzer.ts:924) and the `class`
   * branch read only `firstString`, the class's own NAME — so a parent passed in ANY
   * argument position was invisible.
   *
   * ## Why the position is READ and not GUESSED
   *
   * The obvious implementation is "the third argument of a `class` call is the
   * parent", and it is wrong in a way the corpus demonstrates: middleclass's own form
   * is `class("Name", Super)` — second position — and luarocks' is
   * `class(prototype, properties, parent)` — third. A fixed index publishes a wrong
   * edge for one of them and misses the other.
   *
   * So the position comes from the CALLEE'S OWN PARAMETER LIST, which the same file
   * writes down:
   *
   *   local function class(prototype, properties, parent)
   *                        0           1          2      <- the parent slot
   *
   * A parameter whose NAME states the supertype role (`parent`, `super`, `base`,
   * `supertype`, `superclass`, …) identifies its own slot. If the file does not
   * declare such a parameter there is nothing to read, and no edge is published — so
   * the rule cannot invent a relation from a call that never claimed one.
   *
   * ## Why this is `extends` and not `implements`
   *
   * Because the callee's body composes the parent into the object it returns:
   *
   *   if parent then cl.__prototype = deep_update(deep_update({}, parent.__prototype), prototype)
   *
   * The new class's prototype is built FROM the parent's. That is inheritance, and it
   * is the same relation the `setmetatable` forms already publish, so it carries the
   * same label and feeds the same `supertypeLinks` map that `overrides` reads.
   *
   * ## Confidence
   *
   * 0.95, `usage_contextual` — NOT 1.0 and NOT `structural`, and deliberately so.
   * Both endpoint NAMES are written in the file, which is what earns `extends` 1.0
   * elsewhere; what is a convention rather than a fact is the ROLE: that a parameter
   * named `parent` means the supertype. `overrides`' `lua_inherited_member` takes the
   * same 0.95 for the same reason and cites the same family precedent
   * (real-objective-c-analyzer.ts:1020). The corpus shows the cost of reading it as
   * certain: `snacks.nvim/lua/snacks/layout.lua` and three other files declare a
   * `parent` parameter for TREE TRAVERSAL (`_each(widget, parent)`,
   * `add(result, parent)`), and the probe returns all 5 of those alongside the 2 real
   * ones.
   *
   * So the read is narrowed to the case the corpus proves is inheritance: the factory
   * must be ASSIGNED to a top-level name, because `local Command = class(...)` is what
   * makes the edge's SOURCE a name a consumer can follow, and the derived and base
   * names must differ.
   */
  private collectFactorySupertypeLinks(root: Node, ctx: LuaContext): void {
    const SUPERTYPE_ROLES = new Set([
      "parent", "super", "base", "supertype", "superclass", "super_class", "parentclass", "parent_class",
    ])
    /** Parameter names of a `parameters` node, in order. `...` is a
     * `vararg_expression` and is not a slot, so it is skipped rather than counted. */
    const paramNames = (params: Node | null): string[] => {
      const out: string[] = []
      if (!params) return out
      for (let i = 0; i < params.namedChildCount; i++) {
        const c = params.namedChild(i)
        if (!c) continue
        if (c.type === "identifier") out.push(c.text)
        else if (c.type === "vararg_expression") continue
        else out.push("")
      }
      return out
    }
    // Does the factory fold `param` into a METAMETHOD field of the object it builds?
    // That is what inheritance means in Lua, and it is the only discriminator the
    // corpus supports — the parameter NAME is not one, because `parent` is also the
    // ordinary name for a tree-traversal argument.
    //
    // Two shapes, both written in real code:
    //
    //   (a) `parent.__prototype`          luarocks/vendor/argparse.lua:41
    //   (b) `cl.__super = parent`         the same relation, other spelling
    //
    // A parameter role alone is satisfied by five call sites in the corpus that are
    // plain recursion over a tree — `_each(widget, parent)` at
    // snacks.nvim/lua/snacks/layout.lua:186, `add(result, parent)` at
    // snacks.nvim/lua/snacks/picker/source/lsp/init.lua:379 and three more — and
    // publishing `extends` for those asserts that a widget's parent is a supertype.
    const foldsIntoMetamethod = (fn: Node, param: string): boolean => {
      let found = false
      const isRole = (n: Node | null | undefined): boolean => n?.type === "identifier" && n.text === param
      const visit = (n: Node): void => {
        if (found) return
        // (a) `param.__x`
        if (n.type === "dot_index_expression" || n.type === "method_index_expression") {
          if (isRole(n.namedChild(0))) {
            const last = n.namedChild(n.namedChildCount - 1)
            if (last?.text?.startsWith("__")) { found = true; return }
          }
        }
        // (b) `x.__y = param`
        if (n.type === "assignment_statement") {
          const lhs = n.namedChild(0)
          const lhsNode = lhs?.type === "variable_list" ? lhs.namedChild(0) : undefined
          if (lhsNode && (lhsNode.type === "dot_index_expression" || lhsNode.type === "method_index_expression")) {
            const field = lhsNode.namedChild(lhsNode.namedChildCount - 1)
            const rhs = n.namedChild(1)
            const rhsNode = rhs?.type === "expression_list" ? rhs.namedChild(0) : undefined
            if (field?.text?.startsWith("__") && isRole(rhsNode)) { found = true; return }
          }
        }
        for (let i = 0; i < n.namedChildCount; i++) { const c = n.namedChild(i); if (c) visit(c) }
      }
      // Skip the `parameters` node itself so a default value cannot self-satisfy.
      const body = fn.childForFieldName("body") ?? fn
      for (let i = 0; i < body.namedChildCount; i++) { const c = body.namedChild(i); if (c) visit(c) }
      return found
    }

    // Pass 1 — the names this file binds a factory to, keeping only the factories
    // whose body folds the role parameter into a metamethod. A `function M.foo()`
    // binds a FIELD, which is not a call target, so only a plain `function foo()` /
    // `local function foo()` counts.
    const factoryParams = new Map<string, string[]>()
    const stack0: Node[] = [root]
    while (stack0.length > 0) {
      const node = stack0.pop()!
      if (node.type === "function_declaration" || node.type === "function_definition") {
        const nameNode = node.childForFieldName("name")
        if (nameNode?.type === "identifier" && nameNode.text && !factoryParams.has(nameNode.text)) {
          const ps = paramNames(node.childForFieldName("parameters"))
          if (ps.some((p) => SUPERTYPE_ROLES.has(p.toLowerCase()) && foldsIntoMetamethod(node, p))) {
            factoryParams.set(nameNode.text, ps)
          }
        }
      }
      for (let i = 0; i < node.namedChildCount; i++) { const c = node.namedChild(i); if (c) stack0.push(c) }
    }
    if (factoryParams.size === 0) return

    // Pass 2 — calls to those factories, and the name each result is bound to. The
    // binding is read from the ENCLOSING declaration, so the edge's source is a name
    // and not a temporary.
    const stack1: Node[] = [root]
    while (stack1.length > 0) {
      const node = stack1.pop()!
      if (node.type === "variable_declaration" || node.type === "assignment_statement") {
        const inner = node.type === "variable_declaration" ? node.namedChild(0) : node
        const call = inner?.type === "assignment_statement" ? inner.namedChild(1) : node
        const value = call?.type === "expression_list" ? call.namedChild(0) : undefined
        if (value?.type === "function_call" && inner) {
          const callee = value.childForFieldName("name")
          const args = value.childForFieldName("arguments")
          if (callee?.type === "identifier" && args) {
            const ps = factoryParams.get(callee.text)
            if (ps) {
              const list = inner.namedChild(0)
              const derived = list?.type === "variable_list" ? list.namedChild(0) : undefined
              const derivedName = derived?.type === "identifier" ? derived.text : undefined
              ps.forEach((p, slot) => {
                if (!SUPERTYPE_ROLES.has(p.toLowerCase())) return
                const argNode = args.namedChild(slot)
                if (argNode?.type !== "identifier") return
                const baseName = argNode.text
                if (!derivedName || derivedName === baseName) return
                const existing = ctx.supertypeLinks.get(derivedName) ?? new Set<string>()
                existing.add(baseName)
                ctx.supertypeLinks.set(derivedName, existing)
                ctx.factorySupertypeLines.set(`${derivedName}|${baseName}`, {
                  derived: derivedName, base: baseName, line: argNode.startPosition.row + 1,
                })
              })
            }
          }
        }
      }
      for (let i = 0; i < node.namedChildCount; i++) { const c = node.namedChild(i); if (c) stack1.push(c) }
    }
  }

  /**
   * M60 LUA-51 — publish the `extends` edge for a factory supertype clause.
   *
   * `extends` was emitted only from the `setmetatable` call site, so a link collected
   * by `collectFactorySupertypeLinks` reached `overrides` and nothing else. This runs
   * beside it and emits the same relation, deduplicated against the `extends` edges
   * already in the result so a link both readers find is published once.
   *
   * It iterates `factorySupertypeLines` and NOT `supertypeLinks`, and that is the whole
   * correction. The first version walked `supertypeLinks`, which is the union of THREE
   * conventions, and so published the third one — `D.__index = Base` — under this
   * method's `lua_factory_supertype` label. Measured on the file that exposed it:
   *
   *   luarocks/vendor/argparse.lua:99   class_metatable.__index = parent
   *
   * produced `class_metatable -[extends 0.95 lua_factory_supertype]-> parent` — a link
   * the walk had deliberately never published, carrying a label that says "factory" for
   * a construct with no factory in it. `factorySupertypeLines` is keyed only by links
   * `collectFactorySupertypeLinks` created, so iterating it cannot reach the other two.
   */
  private addFactorySupertypeEdges(ctx: LuaContext): void {
    const seen = new Set<string>()
    for (const e of ctx.relationships) {
      if (e.type !== ASTEngine.RelationshipType.Extends) continue
      seen.add(`${e.source}|${e.target}`)
    }
    for (const [key, link] of ctx.factorySupertypeLines) {
      const { derived, base, line } = link
      if (seen.has(key)) continue
      seen.add(key)
      // `evidenceClass` rides in the metadata rather than the options because
      // `addRelationship` derives it from the TYPE alone (`evidenceClassFor`: anything
      // that is not imports/references/uses is `structural`), and a 0.95 edge must not
      // claim `structural`. Its own spread lands after the derived value, so this wins.
      this.addRelationship(
        ctx,
        derived,
        base,
        ASTEngine.RelationshipType.Extends,
        { luaSpecific: true, relationshipType: "lua_factory_supertype", evidenceClass: "usage_contextual" },
        null,
        { confidence: 0.95, symbolRange: { startLine: line } },
      )
    }
  }

  /**
   * `decorates` — THE LUA DECORATOR IDIOM, and the measurement that made it a
   * relation instead of a ruling.
   *
   * ## What the construct is
   *
   * Lua has no annotation syntax. Its decorator idiom is the PYTHON DESUGARING
   * WRITTEN OUT: a declared function is wrapped by a declared higher-order
   * function and rebound to the same name at file scope.
   *
   *     function fib(n) ... end
   *     function cache(f)                -- a WRAPPER FACTORY: returns a function
   *       local c = {}
   *       return function(x) ... end
   *     end
   *     fib = cache(fib)                 -- redis/deps/lua/test/fib.lua:39
   *
   * `@cache def fib` in Python compiles to exactly this sequence — the function
   * object is created, then `cache` is applied to it, then the name is rebound. So
   * the relation is a real runtime application to a DECLARATION, and the edge is
   * `fib -> cache` (the vocabulary's direction: decorated declaration -> decorator).
   *
   * ## Why the discriminator is structural, and what each clause excludes
   *
   * MEASURED over the whole admitted population (3,255 tracked files, artifact
   * validation/m14/measurements/lua-extended-census.json): 1,185 `X = f(X)` sites;
   * 186 whose name is declared somewhere in the file; 3 at file scope; **1** that is
   * a decoration. The clauses below are what separate that one from the other 1,184:
   *
   *   FILE SCOPE ONLY. A decorator is applied while the declaration is created, and
   *   in Lua that is chunk scope. An in-function `X = f(X)` is a value assignment —
   *   measured class: `value = sub(value, 2, -2)`, `payload = json_encode(payload)`.
   *   Publishing those would attach a decoration to a local parameter.
   *
   *   X IS A DECLARED FUNCTION. The decorated endpoint must be a declaration this
   *   file writes (`function X(...)`, including `local function X`). A rebinding of
   *   a table or a scalar is not a declaration being decorated.
   *
   *   f IS A DECLARED WRAPPER FACTORY. `f`'s own body must RETURN a function
   *   definition — that is the structural evidence it is a decorator and not a
   *   transform. `cache` returns `function(x) ... end`; `sub`, `concat`,
   *   `json_encode` return values. This clause is the whole difference between the
   *   185 value rebindings and the 1 decoration, and a name-based filter would not
   *   find it (the dart lane's lesson: a filter on the NAME does not separate the
   *   construct from its impostors).
   *
   *   THE ARGUMENT IS THE DECORATED NAME. `f(X)` with the same identifier that is
   *   rebound; `fib = cache(x)` decorates `x`'s value, not `fib`.
   *
   * ## Confidence and tier
   *
   * 0.95 and `usage_contextual`, NOT 1.0 and NOT `structural`. The application is a
   * real call site and both names are written in the file; what is a CONVENTION is
   * the READING — that a wrapper-factory application to a declaration is a
   * decoration rather than a memoization rebinding. Same number and tier this
   * analyzer already assigns its two other convention edges (`lua_factory_supertype`,
   * `lua_inherited_member`), and the same reason: "a 0.95 edge must not claim
   * `structural`" (see `addFactorySupertypeEdges`).
   */
  private extractDecoratorApplication(node: Node, frame: LuaFrame, ctx: LuaContext): void {
    if (frame.inFunction) return
    const inner = node.type === "variable_declaration" ? node.namedChild(0) : node
    if (inner?.type !== "assignment_statement") return
    const list = this.childOfType(inner, "variable_list")
    const values = this.childOfType(inner, "expression_list")
    const lhs = list?.namedChild(0)
    const call = values?.namedChild(0)
    if (lhs?.type !== "identifier" || call?.type !== "function_call") return
    const callee = call.childForFieldName("name")
    if (callee?.type !== "identifier") return
    const args = call.childForFieldName("arguments")
    const arg0 = args?.namedChild(0)
    if (arg0?.type !== "identifier" || arg0.text !== lhs.text) return
    if (callee.text === lhs.text) return
    if (!ctx.declaredFunctions.has(lhs.text)) return
    if (!ctx.wrapperFactories.has(callee.text)) return
    this.addRelationship(
      ctx,
      lhs.text,
      callee.text,
      ASTEngine.RelationshipType.Decorates,
      {
        luaSpecific: true,
        relationshipType: "lua_decorator_application",
        decorator: callee.text,
        evidenceClass: "usage_contextual",
      },
      call,
      { confidence: 0.95 },
    )
  }

  /**
   * THE PRE-PASS for `decorates`: the file's declared function names and, of those,
   * the ones whose body RETURNS a function (wrapper factories).
   *
   * Order-independent by construction, for the same reason `collectDeclaredTables`
   * and `collectSupertypeLinks` are: a file may apply a factory declared below the
   * site, and a relation that depends on traversal order is a fact about the
   * traversal, not the program.
   *
   * `function X()` and `local function X()` both parse as `function_declaration` with
   * an `identifier` name (verified on the pinned build), so both are declarations for
   * this purpose. A `function M.x()` binds a FIELD — reachable only through the
   * table and not a bare name a decoration site could rebind — and is not collected.
   */
  private collectDecoratorFacts(root: Node, ctx: LuaContext): void {
    const stack: Node[] = [root]
    while (stack.length > 0) {
      const node = stack.pop()!
      if (node.type === "function_declaration") {
        const nm = node.childForFieldName("name")
        if (nm?.type === "identifier") {
          ctx.declaredFunctions.add(nm.text)
          if (this.returnsFunctionDefinition(node)) ctx.wrapperFactories.add(nm.text)
        }
      }
      for (let i = 0; i < node.namedChildCount; i++) { const c = node.namedChild(i); if (c) stack.push(c) }
    }
  }

  /**
   * Does this function's own body RETURN a function definition, at ITS OWN level?
   *
   * The walk stops at a nested function body, because a return inside it belongs to
   * that inner function. `function cache(f) ... return function(x) ... end end`
   * answers true; `function sub(s, i) return s end` answers false; a factory whose
   * inner wrapper itself returns a value (`return function(x) return f(x) end end`)
   * answers true from the OUTER return, which is the one that matters.
   */
  private returnsFunctionDefinition(fn: Node): boolean {
    const body = fn.childForFieldName("body")
    if (!body) return false
    const visit = (n: Node): boolean => {
      if (n.type === "return_statement") {
        // LUA-00's shape note applies here too: the expression list is a CHILD of
        // `return_statement` in this grammar, never a field.
        const list = this.childOfType(n, "expression_list")
        const first = list?.namedChild(0) ?? n.namedChild(0)
        if (first && (first.type === "function_definition" || first.type === "function_declaration")) return true
        return false
      }
      if (n.type === "function_definition" || n.type === "function_declaration") return false
      for (let i = 0; i < n.namedChildCount; i++) { const c = n.namedChild(i); if (c && visit(c)) return true }
      return false
    }
    for (let i = 0; i < body.namedChildCount; i++) { const c = body.namedChild(i); if (c && visit(c)) return true }
    return false
  }

  private extractExport(node: Node, frame: LuaFrame, ctx: LuaContext): void {
    // M60 LUA-20: the guard is "inside any function", not "has a callable" — a
    // nameless closure at file scope has no callable and its `return` was
    // published as the FILE's export.
    if (frame.inFunction) return
    // M60 LUA-00: `return_statement` has no `expression_list` FIELD in this
    // grammar — the expression list is a child of that TYPE. The old lookup
    // returned the anon `return` token, so `values?.namedChild(0)` was
    // undefined and EVERY top-level `return <name>` published no export. The
    // two-file differential never saw it because its fixture returns a name the
    // suite did not assert on.
    const values = this.childOfType(node, "expression_list")
    const target = values?.namedChild(0)
    if (!target) return
    // M60 LUA-42: the module SURFACE is a relationship, not only a list.
    // `exports` was measured at 0 edges over 3,250 corpus files while this very
    // method published 5,173 export NAMES — so the surface existed, was named,
    // and the graph could not see it: no edge says what a file publishes, and
    // `bb_graph` cannot answer "what does this module export" from an array.
    //
    // The SOURCE is the file's global scope, which is this analyzer's existing
    // convention and not an invention: `imports` and a file-scope `calls` edge
    // are already sourced from `global` (addImport, processCall), and c's
    // getRelationshipSource documents the same rule for the family. A Lua chunk
    // has no module symbol, and inventing one from the filename would fabricate
    // a symbol that no source contains.
    //
    // Only the shapes whose SURFACE NAME IS WRITTEN get an edge. The four shapes
    // that carry no name stay silent exactly as they already stayed silent in the
    // export list — `return require("x")`, `return "s"`, `return function() end`
    // and a positional `return {1,2}` publish no name here either, and inventing
    // one would be the fabrication rule. They remain recorded in
    // ctx.unpublishedSurface, which is a disclosure and never an edge.
    if (target.type === "identifier") {
      ctx.exports.push({ name: target.text, isDefault: true, range: this.nodeToRange(node), metadata: { luaSpecific: true } })
      this.addExportEdge(ctx, target.text, target)
      return
    }
    // M60 LUA-09: `return { a = 1, b = 2 }` published NOTHING. Only `return
    // <ident>` was ever handled, and the returned table literal is the dominant
    // way a Lua module publishes its surface — 366 of Kong's 1,309 files and 33
    // of Luvit's 199, carrying 1,377 nameable exports, by the grammar-based
    // census in script/m60/lua-export-census.ts. Not estimated from a guess at
    // prevalence: counted off the wired grammar, because the census also
    // settled which shapes must stay silent (see below).
    //
    // The rule is deliberately narrow, and each exclusion is a measurement or a
    // correctness constraint, not caution for its own sake:
    //
    //   - A member with NO `name` field is a POSITIONAL entry (`return { 1, 2 }`)
    //     and publishes nothing. Publishing it would mean inventing a name that
    //     no source text supports. The existing `tableFieldNames` helper cannot
    //     be reused here: it falls back to `namedChild(0)`, which for a
    //     positional entry is the VALUE, so it would yield the names "1" and
    //     "2". Only the `name` FIELD is read.
    //   - A `["k"] = 1` member puts a STRING node in the `name` field, not an
    //     identifier (measured), with the unquoted text under `content`. An
    //     identifier-only match would silently drop every string key.
    //   - A nested `return { sub = { x = 1 } }` publishes `sub` only. `x` is a
    //     member of sub, not of the module; flattening it would invent a
    //     top-level export.
    //   - `return require("x")`, `return "s"` and `return setmetatable(M, mt)`
    //     stay silent. Naming a re-export would mean inventing an export name
    //     from a module path or a literal, which is a different relationship
    //     entirely. Pinned as silent in the gate so a future change cannot start
    //     inventing them unnoticed.
    // M60 LUA-35: `return setmetatable(M, mt)` names M. The module's surface IS
    // M — the metatable is an attribute OF M, not a second export — so this is
    // the one shape LUA-09 left silent that carries a defensible name and was
    // simply never wired. Measured on kong by
    // script/m60/lua-silent-export-census.ts: 3 files carry a name here
    // (`_M`, `deprecation`), 2 more pass an expression with no name to publish.
    //
    // The other three silent shapes carry NO name and are recorded as a
    // DISCLOSURE instead of an export, because "no exports" otherwise means two
    // indistinguishable things — this module defines nothing, and this module's
    // surface exists but cannot be named. A disclosure separates them while
    // publishing no name at all: an export called "kong.tools.dns" for a
    // re-export of kong.tools.dns would be a fabricated name, which is the same
    // fabrication LUA-22/LUA-29/LUA-32 refused for relationship targets.
    if (target.type === "function_call") {
      // The callee NAME is the call's `name` FIELD, reached exactly as
      // processCall reaches it. Passing the function_call node itself to
      // callee() returns undefined — that is LUA-29's whitelist, which rejects
      // function_call because a call ON a call has no name. Here the node IS the
      // call, so the name has to be read off its field, and getting that wrong
      // made every disclosure read `call-result` with a null detail.
      const nameNode = target.childForFieldName("name") ?? target.namedChild(0)
      const calleeName = nameNode ? this.callee(nameNode)?.name : undefined
      if (calleeName === "setmetatable") {
          const first = this.callArgument(target, 0)
          const named = this.nameBearing(first)
          if (named) {
            ctx.exports.push({ name: named, isDefault: true, range: this.nodeToRange(first!), metadata: { luaSpecific: true, viaMetatable: true } })
            this.addExportEdge(ctx, named, first ?? null)
          } else {
            ctx.unpublishedSurface.push({ shape: "call-result", detail: calleeName ?? null, line: target.startPosition.row + 1, why: "setmetatable's first argument is an expression, so the surface has no name" })
          }
        } else if (calleeName === "require") {
        const arg = this.callArgument(target, 0)
        const path = arg?.type === "string" ? this.stringValue(arg) : null
        ctx.unpublishedSurface.push({ shape: "re-export", detail: path ?? null, line: target.startPosition.row + 1, why: "the surface is another module's, not this module's" })
      } else {
        ctx.unpublishedSurface.push({ shape: "call-result", detail: calleeName ?? null, line: target.startPosition.row + 1, why: "the result of a call is statically unknowable" })
      }
      return
    }
    if (target.type === "string") {
      ctx.unpublishedSurface.push({ shape: "value-literal", detail: this.stringValue(target) ?? null, line: target.startPosition.row + 1, why: "a value is not a name" })
      return
    }
    if (target.type === "function_definition") {
      ctx.unpublishedSurface.push({ shape: "anonymous-function", detail: null, line: target.startPosition.row + 1, why: "an anonymous function has no name" })
      return
    }
    if (target.type === "table_constructor") {
      for (let i = 0; i < target.namedChildCount; i++) {
        const f = target.namedChild(i)
        if (!f || f.type !== "field") continue
        const key = f.childForFieldName("name")
        if (!key) continue
        let name: string | undefined
        if (key.type === "identifier") name = key.text
        else if (key.type === "string") name = this.stringValue(key)
        if (!name) continue
        // M59: the range is the NAME-BEARING node's own, not the `return`
        // statement's. On a multi-line literal those differ, and anchoring on
        // the return would collapse every member onto the `return` line.
        ctx.exports.push({ name, isDefault: false, range: this.nodeToRange(key), metadata: { luaSpecific: true } })
        this.addExportEdge(ctx, name, key)
      }
    }
  }

  /** M60 LUA-42: the `exports` edge for one nameable module-surface name.
   *
   * Confidence 1.0 and `evidenceClass: "structural"`, because both halves of the
   * claim are written in the file: a `return` at chunk scope names this name. That
   * is the difference from `uses`/`references` (LUA-40/LUA-41), where the name is
   * written but the BINDING it denotes is not — the reason those two carry 0.9
   * and those two only.
   */
  private addExportEdge(ctx: LuaContext, name: string, nameNode: Node | null): void {
    this.addRelationship(
      ctx,
      "global",
      name,
      ASTEngine.RelationshipType.Exports,
      { luaSpecific: true, relationshipType: "lua_module_return" },
      nameNode,
    )
  }

  /**
   * M60 LUA-44 — `overrides`, the type this lane was missing.
   *
   * MEASURED BEFORE THIS METHOD EXISTED, on 3,250 corpus files through
   * `parseFile` (script/m60/lua-ontology-census.ts):
   *
   *   B1-override-redefinition   65 occurrences / 37 files
   *   B2-override-inherited       1 occurrence  /  1 file
   *
   * Both non-zero, so `overrides` could NOT be ruled and had to be built. That is
   * the whole reason this method exists: the ontology-coverage gate refuses a
   * ruling whose probe finds a non-zero count, and the lua grammar's 100 node
   * types include no `override_specifier` and no `redefinition` node, so no
   * grammar inventory would ever have found it — instrument A is silent here by
   * construction, and only instrument B could falsify the ruling.
   *
   * TWO SHAPES, two labels, because Lua expresses two different things and fusing
   * them would state one of them falsely:
   *
   *   lua_redefinition    the SAME name declared twice in one chunk. The later
   *                       declaration replaces the earlier one. 1.0, structural —
   *                       both endpoints are nodes this parse saw, and the
   *                       `overridesLine` metadata carries the prior declaration's
   *                       line so the two are distinguishable, exactly as
   *                       real-bash-analyzer.ts:343 does for the same construct.
   *
   *   lua_inherited_member  a member of D that D also inherits from a base B. 0.95,
   *                       structural — the family number for this edge is objc's
   *                       (real-objective-c-analyzer.ts:1020), and perl uses 0.95
   *                       for the same verified-base case. It is not 1.0 because
   *                       the corpus's inheritance is a CONVENTION over
   *                       `setmetatable`/`__index`, and nothing in the tree says
   *                       the link is meant as inheritance.
   *
   * The DIRECTION and the ENDPOINTS deliberately do NOT copy objc's
   * `Derived.member -> Base.member`. This lane's member-identity contract (LUA-15,
   * pinned by validation/m14/fixtures/lua/member-identity.expectation.json) holds
   * that a member's identity is its container plus its own name and that the
   * qualified path must not BE the name — that fixture FORBIDS `Buffer:initialize`
   * as a symbol name. So the edge runs `Derived -> Base`, the same pair `extends`
   * uses, and the overridden member travels in metadata as `member` plus the
   * qualified `memberPath`. Two tables in one file can therefore produce an
   * `overrides` and an `extends` edge between the same pair, under different type
   * labels; the store treats a distinct type on the same pair as a distinct link,
   * which is the property that keeps them from being read as one fact.
   */
  private addOverrideRelationships(ctx: LuaContext): void {
    // Shape 1 — one name declared more than once in this chunk.
    for (const [label, decls] of ctx.declarationsByLabel) {
      if (decls.length < 2) continue
      const byLine = [...decls].sort((a, b) => a.line - b.line)
      const first = byLine[0]
      for (let i = 1; i < byLine.length; i++) {
        const d = byLine[i]
        // TARGET is the MEMBER's own name when the declaration has an owner, so the
        // pair reads exactly like the `contains` pair for the same declaration
        // (`M` -> `serialize`). The first version put the LABEL in the target, which
        // is the qualified path `M.serialize` — the very form LUA-15's
        // member-identity fixture forbids as a symbol name, and a consumer joining
        // `contains` to `overrides` on (source, target) would have found one edge
        // with a bare member and one with a dotted path. Measured on the corpus, that
        // version produced labelShape {bare 54, dotted 8, colon 4}; with the member
        // name the mixed shapes collapse to bare. The path stays in metadata as
        // `qualifiedName`, which is what it is for.
        this.addRelationship(
          ctx,
          d.owner ?? "global",
          d.owner ? (d.member ?? label) : label,
          ASTEngine.RelationshipType.Overrides,
          {
            luaSpecific: true,
            relationshipType: "lua_redefinition",
            redefinition: true,
            qualifiedName: label,
            overridesLine: first.line,
            overriddenOwner: first.owner,
          },
          null,
          { confidence: 1.0, symbolRange: { startLine: d.line } },
        )
      }
    }
    // Shape 2 — a member declared on D that D inherits from a base B.
    for (const [derived, bases] of ctx.supertypeLinks) {
      const derivedMembers = ctx.membersByOwner.get(derived)
      if (!derivedMembers || derivedMembers.size === 0) continue
      for (const base of bases) {
        const baseMembers = ctx.membersByOwner.get(base)
        if (!baseMembers) continue
        for (const [member, line] of derivedMembers) {
          if (!baseMembers.has(member)) continue
          this.addRelationship(
            ctx,
            derived,
            base,
            ASTEngine.RelationshipType.Overrides,
            {
              luaSpecific: true,
              relationshipType: "lua_inherited_member",
              isOverride: true,
              member,
              memberPath: `${derived}.${member} -> ${base}.${member}`,
              // M60 LUA-52: the tier is `usage_contextual`, NOT the `structural` that
              // `evidenceClassFor` hands every type which is not imports/references/uses.
              // The rule this analyzer already wrote for ITSELF is at
              // `addFactorySupertypeEdges` (:1381): "a 0.95 edge must not claim
              // `structural`". `structural` asserts both endpoints are nodes this parse
              // saw, which is true here — and is not the claim. The claim is that a
              // member SHADOWS another through an `__index` chain, and Lua's inheritance
              // is a CONVENTION over `setmetatable`/`__index` with nothing in the tree
              // saying the link is meant as inheritance. Same reason, same 0.95, same
              // tier as `lua_factory_supertype`.
              //
              // MEASURED (validation/m60/lua/ontology-census.json, 3,252 files): 2 of
              // 67 `overrides` edges carried `structural` at confidence 0.95, and the
              // census counted 67 edges before and after this change — the tier is the
              // whole difference. Pinned by
              // `validation/m14/fixtures/lua/override-shapes.expectation.json`, whose
              // forbid half fails an implementation that derives the tier from the
              // type, and by the mutant in script/m60/mutate-lua-evidence-tier.ts.
              evidenceClass: "usage_contextual",
            },
            null,
            { confidence: 0.95, symbolRange: { startLine: line } },
          )
        }
      }
    }
  }

  private addContainsRelationships(ctx: LuaContext): void {
    // M60 LUA-37: the edge SOURCE must be a NAME a consumer can follow, and the
    // symbol's `scope` is a LABEL, not one — a nested function inside
    // `function fs.appendFile(...)` has scope "fs.appendFile" and no ownerName, and
    // the old fallback read the label straight into the edge. Resolution order:
    //
    //   1. `ownerName`            — the container, always a symbol (LUA-37)
    //   2. `frameSelfName`        — the enclosing function's own symbol name
    //   3. "global"               — a file-scope declaration
    //
    // and never `scope`. `frameSelfName` is recorded on the symbol at creation,
    // because by the time this runs the frames are gone; storing it is what makes
    // the edge's source a name rather than a path.
    for (const symbol of ctx.symbols) {
      const owner = symbol.ownerName
        || ((symbol as any).frameSelfName as string | undefined)
        || (symbol.scope === "global" || !symbol.scope ? "global" : (symbol.scope as string))
      // M60 LUA-37 follow-up: a blanket `owner !== symbol.name` skip dropped a real
      // edge — `contains stack -> stack` in examples/app/libs/stack.lua, where L20 is
      // `local stack = {}` and L22 is `function stack.stack(...)`. The method IS a
      // member of that table and the two are distinct symbols (a variable and a
      // method, at different ranges), so the edge is a true statement.
      //
      // The first attempt at fixing it — "emit a self-named edge when another symbol
      // with the same name exists" — was wrong, and the corpus said so immediately:
      // it added 5 false edges on kong. The failing shapes are
      //
      //     local function new_router(version)      -- L347, a function
      //       local new_router, err = ...           -- L426, a local that SHADOWS it
      //
      // Two same-named symbols exist, but they are not a container and a member; the
      // local at L426 merely shares the name of the function it is written inside. The
      // same shape produced `initialize -> initialize`, `logout -> logout`,
      // `failed -> failed` and `sleep_once_for_balancer_init -> …`.
      //
      // So the discriminator is not "does the name occur twice" but "WAS THE OWNER
      // WRITTEN AS A RECEIVER". `splitMemberName` sets `owner` only for a real
      // `function a.b` / `function a:b` receiver, and a receiver is precisely what
      // makes the container real: the source says the method belongs to it. When the
      // owner instead came from the enclosing frame, it is an inference about scope,
      // and two symbols sharing that name prove nothing. `metadata.isMethod` is
      // already set from the same `!!owner`, so no new field is needed.
      const selfNamed = owner === symbol.name
      const ownerWrittenAsReceiver = (symbol.metadata as any)?.isMethod === true
      const containerExists = selfNamed && ownerWrittenAsReceiver && ctx.symbols.some(
        (o: any) => o.name === owner && o !== symbol && (o.range?.startLine !== symbol.range?.startLine || o.kind !== symbol.kind),
      )
      if (owner && (owner !== symbol.name || containerExists)) {
        // M60 LUA-01: a Contains edge and the symbol it names must never
        // disagree about the line — java's declarationLineNode states the rule
        // outright ("the symbol range and its `contains` edge move together") and
        // scala pinned it first. The edge is synthesized here rather than
        // observed at a site, so the line is the SYMBOL's own declaration line,
        // not an invented node. Passing no node would leave the edge lineless,
        // which is the LUA-01 defect all over again on the one kind that CAN
        // name its line honestly.
        this.addRelationship(ctx, owner, symbol.name, ASTEngine.RelationshipType.Contains, {}, undefined, { symbolRange: symbol.range })
      }
    }
  }

  private addRelationship(
    ctx: LuaContext,
    source: string,
    target: string,
    type: ASTEngine.RelationshipType,
    metadata: Record<string, any>,
    // M60 LUA-01: the node whose START is the line this edge belongs to.
    //
    // The contract is M59 (#825)'s, copied from the family rather than
    // invented here. Java states it at real-java-analyzer.ts:967-971: "the line
    // is where the CALL IS WRITTEN — the name field of the method_invocation,
    // not the invocation node's own start. Measured with the M59 oracle on real
    // java: a method_invocation starts at its RECEIVER, so `a.b()\n  .c()` put
    // c on the line a.b() opened on."
    //
    // tree-sitter-lua has the identical hazard — `obj\n  .method()` is a
    // function_call whose dot_index_expression opens on the `obj` line while
    // `method` is written on the next — so the rule transfers unchanged. Before
    // this parameter every lua relationship carried NO line at all: 0 of 15 on
    // a purpose-built probe, against java's line_number:2 through the identical
    // pipeline, which is why M60's matrix reads lua `lines: n/a`.
    //
// A synthesized edge carries no node, so its line comes from `opts.symbolRange`
    // instead. See addContainsRelationships.
    nameNode?: Node | null,
    opts?: { symbolRange?: { startLine: number }; confidence?: number },
  ): void {
    if (!source || !target) return
    const key = `${type}${source}${target}`
    // M60 LUA-01: the dedup is UNCONDITIONAL, and it was already unconditional before
    // this pass — a `dedupe` option existed, was passed `false` at four call sites, and
    // could not change a single output:
    //
    //     if (opts?.dedupe === false) {
    //       if (ctx.seenRelationships.has(key)) return
    //     } else if (ctx.seenRelationships.has(key)) return
    //     ctx.seenRelationships.add(key)
    //
    // Both arms ran the SAME test and the key was recorded either way, so the flag was
    // read and ignored. A flag whose value does not matter is a claim about the output
    // that no reader can check, which is the shape this analyzer has now produced three
    // times — LUA-02's `isCoroutine` counter that could only read 0, LUA-10's dead `+5`
    // scoring branch, and this. `script/m60/lua-dead-flag-probe.ts` measures the
    // population; `script/m60/verify-lua-dedupe-invariant.ts` proves the removal is
    // behaviour-preserving by diffing the whole edge set before and after.
    //
    // WHY UNCONDITIONAL IS THE RIGHT BEHAVIOUR and not merely the current one. A callee
    // called from four places is one edge in the store, which is the intent stated above
    // and in the LUA-01 note. The per-site problem the dedup causes is recorded as its
    // own finding (LUA-01b) and is NOT silently changed here, because whether the store
    // may hold two edges of one kind between one pair of symbols is a schema question
    // above this analyzer.
    //
    // WHAT THAT COSTS, MEASURED. 37 of 90 redefinition attempts corpus-wide land on a key
    // that already exists, so one name declared N times publishes ONE `overrides` edge
    // and the later declarations' own lines are unrepresented. The extreme is 13 attempts
    // on one key — `overrides global enqueue`, a name declared 14 times in one chunk.
    // That is a real shortfall and it is declared (limitation 17) rather than fixed here,
    // because making the flag work would add 37 edges that share (type, source, target)
    // with an edge already stored — LUA-01b's schema question, decided above this file.
    if (ctx.seenRelationships.has(key)) return
    ctx.seenRelationships.add(key)
    const relationship: ASTEngine.UniversalRelationship = {
      source,
      target,
      type,
      confidence: opts?.confidence ?? 1.0,
      metadata,
    }
    // 1-based, on the name-bearing node. Absent rather than 0 or -1 when there
    // is no node to name: a legacy "0 means no line stored" is exactly the
    // ambiguity M62's address owner exists to remove, and inventing a line here
    // would re-create it.
    if (nameNode) relationship.line_number = nameNode.startPosition.row + 1
    else if (opts?.symbolRange) relationship.line_number = opts.symbolRange.startLine
    // M60 LUA-43: every edge carries its evidence tier, from ONE function.
    //
    // Measured before this line: 119,606 of 119,606 lua relationships carried NO
    // `evidenceClass` at all, so the honesty contract §4 requirement — a
    // machine-readable reason code beside every confidence below 1.0 — had
    // nothing to point at, and the three tiers the family already uses
    // (`structural`, `usage_contextual`, `import_based`, spelled out at
    // real-css-analyzer.ts:737) could not be told apart on a lua edge.
    //
    // The mapping is css's, applied per type and for the same reasons:
    //   structural       both endpoints are nodes this parse saw
    //   usage_contextual the link rests on a NAME in a value position
    //   import_based     the endpoint may be declared OUTSIDE this tree
    //
    // `imports` and `references` are `import_based` for the same reason css gives:
    // a `require("x")` module and an `M.field` member are both dependencies on a
    // name that may live in another file, and the property really is imported
    // from somewhere.
    relationship.metadata = { evidenceClass: this.evidenceClassFor(type), ...relationship.metadata }
    // M60 LUA-54: the receiver test is made HERE, at the node, because this is the
    // one place every edge passes through and the one place the node is in hand.
    // Whether the receiver names the standard library is decided in
    // `markStdlibExternal`; what is decided here is only WHICH edges are eligible,
    // which is a structural fact about this edge's own node and needs no list.
    const receiver = nameNode ? this.stdlibReceiverOf(nameNode) : null
    if (receiver) ctx.stdlibCandidates.push({ rel: relationship, receiver })
    // THE HOST-API HALF, on the same funnel and for the same reason: a call through
    // `vim`, `uv` or `jit` names a function that lives in the editor/LuaJIT runtime
    // and can never be declared by the project, so the edge is external by
    // construction. The receiver CHAIN is captured here because this is the only
    // place the node is in hand — see `hostApiChains` for why the head alone is not
    // enough to make the claim checkable.
    if (nameNode) {
      const chain = this.hostApiReceiverChainOf(nameNode)
      if (chain) {
        ctx.hostApiCandidates.push({ rel: relationship, receiver: chain[0]! })
        ctx.hostApiChains.set(relationship, chain)
      }
    }
    // M60 LUA-57: the OTHER half of §6.1, and the same discipline. `calls` and `uses`
    // are the two types whose target IS a name looked up through `_ENV`, so a bare
    // spelling there can be the standard library's own global; every other type
    // names something else with the same node (a `contains` edge has no node at all,
    // `instantiates`/`extends` pass a node whose text is NOT their target), which is
    // why the type test is here rather than inside the name test — and `target ===
    // nameNode.text` is checked too, because an edge whose target and node disagree
    // would otherwise be marked under a name it does not carry.
    const globalName = (type === ASTEngine.RelationshipType.Calls || type === ASTEngine.RelationshipType.Uses)
      && nameNode !== null && nameNode !== undefined && target === nameNode.text
      ? this.stdlibGlobalNameOf(nameNode)
      : null
    if (globalName !== null && LUA54_GLOBALS.has(globalName)) {
      ctx.stdlibGlobalCandidates.push({ rel: relationship, name: globalName })
    }
    ctx.relationships.push(relationship)
  }

  /**
   * M60 LUA-54 — the standard-library receiver of a member read, or `null`.
   *
   * The name node is the edge's own target, so the test is structural rather than
   * a name comparison: walk up to the `dot_index_expression` /
   * `method_index_expression` that OWNS this node, require its receiver to be an
   * `identifier`, and return that identifier's text. `bracket_index_expression` is
   * excluded deliberately — `t["insert"]` is a member read whose key is a STRING
   * literal and never an identifier, so it cannot carry a receiver name, and
   * `stdlibReceiverOf` returning `null` for it is the correct answer rather than a
   * miss. `t[table.insert]` is a real `table.insert` read and is NOT marked: the
   * subscript is a computed value, so the name it denotes is not in the tree.
   *
   * Returns the RECEIVER's text and nothing else. Whether that name is a standard
   * library table is decided by the caller against a transcribed list, so this
   * method holds no list and cannot drift from one.
   */
  private stdlibReceiverOf(nameNode: Node): string | null {
    const owner = nameNode.parent
    if (!owner) return null
    if (owner.type !== "dot_index_expression" && owner.type !== "method_index_expression") return null
    // The node must BE the field, or the receiver we return belongs to an outer
    // expression and names the wrong thing: `table.insert` read as `t.a.b` has the
    // middle node as a receiver, not the leaf.
    const field = owner.childForFieldName("field") ?? owner.childForFieldName("method")
    if (!field || !this.isSameNode(field, nameNode)) return null
    // `object` is not a field of the pinned lua grammar — measured 2026-10-08
    // against the shipped wasm: its 22 field names are alternative, arguments,
    // attribute, body, clause, condition, consequence, content, end, field, left,
    // local_declaration, method, name, operand, operator, parameters, right,
    // start, step, table, value, and `object` is in none of them. A probe over
    // `t.a`, `t["a"]`, `t.a.b` and `t:m()` shows `table` carried by
    // dot_index_expression, bracket_index_expression and method_index_expression
    // — every shape this method accepts. The `object` fallback was therefore a
    // read that always returned null, the same shape as the sql `object` read
    // removed on 2026-10-01, so it is deleted rather than left to look like a
    // second chance at a receiver.
    const receiver = owner.childForFieldName("table")
    if (!receiver || receiver.type !== "identifier") return null
    return receiver.text
  }

  /**
   * THE HOST-API RECEIVER CHAIN of a member read, head-first, or `null`.
   *
   * `stdlibReceiverOf` deliberately returns only an IDENTIFIER receiver, which is
   * the whole truth for `string.format` but not for `vim.loop.fs_open`: there the
   * owning expression's receiver is itself a `dot_index_expression`, so the
   * identifier receiver of the INNER node (``vim.loop``) is `loop`, and a rule
   * keyed on the outer receiver would see `loop` and have to answer "is `loop` a
   * host table" — a question with no defensible answer.
   *
   * So this walks DOWN the chain to the head identifier and returns it with the
   * intermediate segments, which is exactly what the guard needs: the head decides
   * whether the vendor table was read at all, and EVERY intermediate segment has to
   * pass the same shadow test (`local loop = {}` makes `vim.loop.fs_open` the
   * file's own table). Returning `null` for anything that is not a chain of plain
   * identifier/dot segments is the safe direction: no chain, no claim.
   *
   * `bracket_index_expression` is excluded for `stdlibReceiverOf`'s reason — a
   * computed subscript is not a name in the tree — and `method_index_expression`
   * is accepted at the LEAF only when the node is its method, so `vim:foo()` is
   * marked and `t:vim()` is not.
   */
  private hostApiReceiverChainOf(nameNode: Node): string[] | null {
    const owner = nameNode.parent
    if (!owner) return null
    if (owner.type !== "dot_index_expression" && owner.type !== "method_index_expression") return null
    const field = owner.childForFieldName("field") ?? owner.childForFieldName("method")
    if (!field || !this.isSameNode(field, nameNode)) return null
    // The RECEIVER spine only — the callee's own segment is deliberately NOT part of
    // the chain, because shadowing is a property of the RECEIVER and never of the
    // field name. Measured, and it was the difference between right and wrong on the
    // corpus: `vim.deep_equal(...)` inside a file that declares
    // `function List:deep_equal(other)` has a `deep_equal` the file declares at or
    // before the edge, and a chain that carried the callee withheld the mark on a
    // call that reads the host table — 332 unshadowed `vim`/`uv`/`jit` call sites in
    // source against 161 marked, with `vim.deep_equal` and `vim.deep_copy` the
    // visible victims. The field is not a local read: `vim.deep_equal` is a member
    // lookup on `vim`, and `local deep_equal` never changes what it denotes.
    //
    // DESCEND rather than climb: `vim.loop.fs_open` is
    // dot_index(dot_index(vim, loop), fs_open), so the callee's parent holds the
    // receiver `vim.loop`. A first version climbed from the callee UP and returned
    // the head of the INNER owner (`loop`), which is not a host receiver, so every
    // nested call was silently unmarked and the nested count read 0.
    const segments: string[] = []
    let cursor: Node | null = owner.childForFieldName("table")
    while (cursor) {
      if (cursor.type === "identifier") {
        segments.unshift(cursor.text)
        return segments.length >= 1 ? segments : null
      }
      if (cursor.type !== "dot_index_expression" && cursor.type !== "method_index_expression") return null
      const inner = cursor.childForFieldName("field") ?? cursor.childForFieldName("method")
      const innerTable = cursor.childForFieldName("table")
      if (!inner || !innerTable) return null
      segments.unshift(inner.text)
      cursor = innerTable
    }
    return null
  }

  /**
   * M60 LUA-57 — the node's text when the node is a BARE identifier, or `null` when
   * it is a member's name.
   *
   * The inverse question to `stdlibReceiverOf`, and it is answered structurally for
   * the same reason: `("abc"):type()` and `obj.type()` both publish target `type`
   * with a node whose TEXT is `type`, and neither is the standard library global —
   * the first because its receiver is a literal, the second because its receiver is
   * an identifier that is not a documented table. Text alone cannot tell either from
   * a bare `type(x)`, so the shape decides: a name that is the FIELD or METHOD of an
   * index expression is a member's name and never a global read. The RECEIVER half
   * of an index expression is deliberately NOT excluded — it is a genuine bare read
   * of that identifier — but no `calls`/`uses` edge is ever published under it, so
   * the case is unreachable from the only two call sites that consult this.
   */
  private stdlibGlobalNameOf(nameNode: Node): string | null {
    if (nameNode.type !== "identifier") return null
    const owner = nameNode.parent
    if (owner && (owner.type === "dot_index_expression" || owner.type === "method_index_expression")) {
      const field = owner.childForFieldName("field") ?? owner.childForFieldName("method")
      if (field && this.isSameNode(field, nameNode)) return null
    }
    return nameNode.text
  }

  /**
   * M60 LUA-54 — mark the standard-library member edges, from ONE post-pass, after
   * every symbol this file declares is known.
   *
   * ## WHAT IT CLAIMS, AND THE MEASUREMENT BEHIND THE CLAIM
   *
   * An edge is marked `external` when its target is the field of a member read
   * whose receiver is an identifier naming one of the eight documented Lua 5.4
   * standard tables (`string`, `table`, `math`, `io`, `os`, `coroutine`, `debug`,
   * `utf8` — reference manual §6, transcribed into `LUA54_TABLES`), AND this file
   * publishes no symbol under that receiver.
   *
   * Measured on the whole-corpus draw of 3,252 .lua files from 199 repos
   * (drawDigest 502ef2f4..., 3,250 parsed, 219,981 relationships, production
   * `parseFile`): 3,525 edges are marked — 2,738 `calls` and 787 `references` —
   * out of 219,981, by `script/m60/verify-lua-stdlib-external.mts`. It changes NO
   * edge count and creates NO edge: the edge digest is `bc0c38b6...` with and
   * without this method, because the key is additive metadata and every consumer
   * that ignores it sees the identical graph.
   *
   * `script/m60/lua-external-marking.ts` puts the same rule at 3,956 from outside
   * the analyzer. The 431 difference is the outer instrument keying on LINE,
   * which credits a hit to every edge on that line — including the 398 `contains`
   * edges that share a line with a `references` edge and carry no node at all. The
   * two agree exactly on `calls` at 2,725, so the gap sits entirely in the types
   * with no node to test, which is what the analyzer can prove.
   *
   * ## THE RULE THAT WAS REJECTED, because it is the interesting half
   *
   * The first version of this marked any target whose bare name is in a
   * transcribed stdlib surface — 16,195 edges, 4.1x the above — and it is a
   * NAME-MATCH GUESS. This analyzer publishes the FINAL SEGMENT of a member read
   * (LUA-13), so `table.insert(x)` arrives as target `insert`, and a bare
   * `insert(x)` with no receiver arrives as target `insert` too. Lua 5.4
   * publishes no global named `insert`, so the name alone cannot tell the standard
   * library from a user's own global, and marking the second case `external`
   * would move it out of `unresolved` without moving anything toward truth — the
   * arbiter's PASS would then mean less than it did. Measured: **0** edge targets
   * a dotted `table.field` spelling anywhere in the corpus, which is why the name
   * list cannot recover the receiver from the target.
   *
   * ## WHAT IS DELIBERATELY LEFT UNMARKED
   *
   * `imports` targets (6,601 on the same draw) are Lua MODULE paths, not
   * declarations. One file cannot tell a sibling module from a luarocks rock, and
   * `classb-origin` measured both populations — 2,425 dotted targets whose module
   * file is in the corpus against 3,060 whose file is absent. Marking all 6,601
   * would assert the second count for the first.
   *
   * UPDATED 2026-10-11 (LUA-55), because the sentence that used to close this
   * paragraph — "the gate has no bucket for 'this type's target is a module', so they
   * are reported rather than swept" — stopped being true, and a comment that outlives
   * its code is this lane's most expensive defect class (LUA-21, 41811754). The gate
   * HAS a bucket now: `metadata.importProjectFile`, the shared file claim, and
   * `addImport` writes it. The split above is unchanged and is still why an `isExternal`
   * MARK is wrong here (1,560 of 5,485 REFUTED) — but the file claim is a different
   * statement about the same edge, and it is checkable rather than asserted. See
   * LUA-55 in docs/analyzers/lua.md.
   */
  private markStdlibExternal(ctx: LuaContext): void {
    if (ctx.stdlibCandidates.length === 0 && ctx.stdlibGlobalCandidates.length === 0 && ctx.hostApiCandidates.length === 0) return
    // The shadowing guard, on the language's own rule rather than the file's
    // extent.
    //
    // A Lua local is visible FROM ITS DECLARATION LINE to the end of its block,
    // and is not hoisted above that line. So the test that matches the language is
    // one-sided: a receiver is shadowed for this edge iff the file declares that
    // name AT OR BEFORE the edge's line.
    //
    // Two versions were wrong before this one, in opposite directions, and both are
    // recorded because the fixture pins the difference:
    //
    //   file-wide  "does the file declare it anywhere". Wrong by withholding: in
    //     `local r1 = string.format(...)` on line 30 and `local string = {}` on
    //     line 78, line 30 reads the GLOBAL `string`, and the file-wide test
    //     withholds the mark from a read that is genuinely the standard library.
    //   both ends  "startLine <= line <= endLine". Wrong the other way: a local is
    //     published with its DECLARATION POINT as the span, so requiring the edge to
    //     fall inside it makes every mark fail and the whole rule reads 0.
    //   wrong FIELD  reading `symbol.startLine` rather than `symbol.range.startLine`.
    //     This analyzer's own symbols carry `range` and no `startLine`, so every
    //     lookup returned `undefined`, every line 0, and the "unprovable" branch
    //     fired on every candidate — which is why the first run of the FIXED guard
    //     still marked only receivers the file never declares. The CSS lane hit this
    //     same field on this same question.
    //
    // A declaration with no usable startLine is treated as shadowing, so an
    // unprovable claim is not made. That direction is deliberately one-sided: it can
    // lose a mark, never invent one.
    const declaredAt: Map<string, Array<number>> = new Map()
    for (const s of ctx.symbols) {
      // The line lives on `range.startLine`, NOT on a `startLine` field. This
      // analyzer's symbols carry `range: nodeToRange(node)` and nothing else; the
      // published symbol's `startLine`/`endLine` are attached further down the
      // pipeline, so reading `s.startLine` here yields `undefined` for EVERY
      // symbol, `Number(undefined ?? 0)` is 0, and the guard's "unprovable, so
      // treat as shadowed" branch fires on every candidate. The observable symptom
      // was that only receivers the file never declares at all were marked, which
      // is the file-wide guard wearing a lexically-bounded one's name — the same
      // `symbol.range` / `symbol.range.start.line` confusion the CSS lane hit on
      // this exact question.
      const line = Number(s.range?.startLine ?? (s as any).startLine ?? 0)
      if (!s.name) continue
      const arr = declaredAt.get(s.name) ?? []
      arr.push(line)
      declaredAt.set(s.name, arr)
    }
    for (const { rel, receiver } of ctx.stdlibCandidates) {
      if (!LUA54_TABLES.has(receiver)) continue
      const line = Number(rel.line_number ?? 0)
      const lines = declaredAt.get(receiver)
      // Shadowed only when the file DOES declare the name at or before this edge.
      // No declaration at all means the receiver is the global it reads as, which is
      // the case the rule exists to mark.
      if (lines && lines.some(l => l <= 0 || (line > 0 && l <= line))) continue
      rel.metadata.external = true
      rel.metadata.externalKind = "lua54-stdlib"
      rel.metadata.externalReceiver = receiver
      this.publishGateExternalKey(rel.metadata)
    }
    // M60 LUA-57: the basic-library GLOBALS, through the SAME guard and for the same
    // one-sided reason — `tostring(x)` before a later `local tostring` reads the
    // standard library and is marked, and any declaration at or before the edge
    // withholds the mark. `externalReceiver` is deliberately NOT written: there is no
    // receiver, and inventing one would make a global read look like a member read to
    // every consumer that keys on the pair. No second list is consulted here; the
    // membership test was already made at the node and is re-made as a guard in case a
    // caller pushes a candidate this list does not carry.
    for (const { rel, name } of ctx.stdlibGlobalCandidates) {
      if (!LUA54_GLOBALS.has(name)) continue
      const line = Number(rel.line_number ?? 0)
      const lines = declaredAt.get(name)
      if (lines && lines.some(l => l <= 0 || (line > 0 && l <= line))) continue
      rel.metadata.external = true
      rel.metadata.externalKind = "lua54-global"
      this.publishGateExternalKey(rel.metadata)
    }
    // THE HOST-API RECEIVERS, through the SAME guard and for the same one-sided
    // reason. Every segment of the chain is tested, not just the head: `vim.loop.fs_open`
    // is the host table only while NEITHER `vim` nor `loop` is declared at or before
    // the edge, because `local loop = {}` makes `vim.loop` the file's own table. A
    // declaration anywhere on the chain withholds the mark — the direction that can
    // lose a mark and can never invent one.
    for (const { rel, receiver } of ctx.hostApiCandidates) {
      if (!HOST_API_RECEIVERS.has(receiver)) continue
      const chain = ctx.hostApiChains.get(rel) ?? [receiver]
      const line = Number(rel.line_number ?? 0)
      let shadowed = false
      for (const seg of chain) {
        const lines = declaredAt.get(seg)
        if (lines && lines.some(l => l <= 0 || (line > 0 && l <= line))) { shadowed = true; break }
      }
      if (shadowed) continue
      rel.metadata.external = true
      rel.metadata.externalKind = HOST_API_KIND.get(receiver) ?? "host-api"
      rel.metadata.externalReceiver = receiver
      rel.metadata.externalReceiverChain = chain.join(".")
      this.publishGateExternalKey(rel.metadata)
    }
  }

  /**
   * PUBLISH THE SAME EARNED PROOF ON THE KEY THE INCOMING GATE READS.
   *
   * There are TWO external-claim key spaces in this programme and they are not interchangeable:
   *
   *   * `metadata.external` — the key THIS analyzer has always written. It is listed in the
   *     arbiter's `EXTERNAL_KEYS` (`script/m14/incoming-rule.ts`), so the incoming gate DOES read
   *     it and classifies these rows `externalVerified` with `verifiedBy: "target"`.
   *   * `metadata.isExternal` / `metadata.isExternalTarget` — the spellings the fleet's shared
   *     promotion (`parallel-indexer.ts` statement 2c) and the STORE's own generated column
   *     (`brain_relationship.target_basis`, `src/brain/schema-ddl.ts:134-141`) test. Neither one
   *     is written by this analyzer, so a row that is PROVEN external at the gate still reads
   *     `target_basis = 'unresolved'` in the store.
   *
   * MEASURED on the live store, this lane's four corpus languages: 17 of this lane's `lua` rows
   * carry `metadata.external` and NONE of them carries either store-visible spelling, so 17 rows
   * that the gate has already verified are reported by the store as resolution failures. Nine of
   * the 17 are on names no project symbol bears (measured: `tostring` 9, `ipairs` 4, `tonumber` 1,
   * `sort` 1, `ceil` 1, `setmetatable` 1 all have zero declarations in the store's symbol table),
   * so promoting them cannot launder a local name into an external claim.
   *
   * WHY `isExternal` AND NOT `isExternalTarget` DIRECTLY. The program's central fix for this defect
   * class is statement 2c in `parallel-indexer.ts`, which promotes `isExternal` claims that no
   * project symbol refutes. Writing the key 2c verifies keeps ONE promotion rule in the codebase
   * instead of a second copy here — and `isExternal` is also the key BD12's pinned fixture asserts
   * and the arbiter's `EXTERNAL_KEYS` lists first, so the claim is visible to both readers.
   *
   * WHY IT NOW ALSO WRITES `isExternalTarget` — MEASURED, AND IT WAS A LIVE DEFECT.
   *
   * The paragraph above reasoned that `isExternal` was enough because statement 2c verifies it.
   * That reasoning has a hole, and the corpora found it: **2c only promotes rows whose
   * `target_symbol_id IS NULL`**, and the fleet's name resolvers (`i13-ranked`, `r2-bare-name`)
   * bind these rows to a project symbol BEFORE 2c ever runs. So a row could carry a PROVEN
   * external claim, be bound to the wrong symbol, and no gate would act on it: 2c skips it (it is
   * bound) and the external-claim refusal skips it (it reads `isStdlib`/`isExternalTarget`, not
   * `isExternal`). The row shipped as a confident project binding.
   *
   * MEASURED on the kong corpus (1,309 real .lua files, indexed `--force` then `--post`):
   * **2,368 rows carried `isExternal = 1` AND a bound target**, of which 2,358 were cross-file —
   * `kong/admin_gui/init.lua:28` bound `pairs(...)` to `spec/helpers/http_mock/asserts.lua`, a
   * file that declares `local pairs = pairs` and never exports it. Exactly 0 of the 2,368 carried
   * `isStdlib` or `isExternalTarget`, which is why the refusal could not see them.
   *
   * `isExternalTarget` is the truthful spelling of what an external mark on a call means — "the
   * referent of this target is outside the project" — and it is the key the existing refusal gate
   * already reads, so the claim becomes actionable without adding a second rule anywhere.
   *
   * WHAT THIS DOES NOT DO: it does not change the rule that decides marking (that is
   * `markStdlibExternal`'s line guard, untouched), it does not mark a single edge that was not
   * already marked, it does not rewrite the target, and it asserts nothing about a name this file
   * declares. The flags are SPELLINGS of a proof already present on the row.
   */
  private publishGateExternalKey(md: Record<string, any>): void {
    if (md.external !== true) return
    md.isExternal = true
    md.isExternalTarget = true
    md.externalReason = md.externalReason ?? "lua-stdlib-marked"
  }

  /** M60 LUA-43: the evidence tier for a relationship type. See the call site for
   * why these three words and not a fourth. */
  private evidenceClassFor(type: ASTEngine.RelationshipType): "structural" | "usage_contextual" | "import_based" {
    if (type === ASTEngine.RelationshipType.Imports || type === ASTEngine.RelationshipType.References) return "import_based"
    if (type === ASTEngine.RelationshipType.Uses) return "usage_contextual"
    return "structural"
  }

  private functionName(node: Node): string | undefined {
    return node.childForFieldName("name")?.text || node.namedChild(0)?.text
  }

  private hasChildType(node: Node, type: string): boolean {
    for (let i = 0; i < node.childCount; i++) if (node.child(i)?.type === type) return true
    return false
  }

  private isLocalFunction(node: Node): boolean {
    return this.hasChildType(node, "local")
  }

  private isLocalVariableDeclaration(node: Node): boolean {
    return this.hasChildType(node, "local")
  }

  /**
   * The resolvable CONTAINER of a member: the HEAD of the receiver path.
   *
   * M60 LUA-37. `function Buffer:initialize()` has receiver `Buffer`; `function
   * Buffer.meta.index()` has receiver `Buffer.meta`. Returning the receiver's
   * text verbatim makes the second an owner of `"Buffer.meta"`, which no symbol is
   * filed under, so the owner still does not resolve. The head is the only part
   * of the path that is a declared name, and the analyzer already files
   * `Buffer` as a symbol. Returns undefined for a bare name — a plain function
   * has no container, and its own name is its scope.
   */
  private functionOwner(nameNode: Node): string | undefined {
    if (!["dot_index_expression", "method_index_expression"].includes(nameNode.type)) return undefined
    const recv = nameNode.childForFieldName("table")?.text
    if (!recv) return undefined
    const head = recv.split(".")[0]
    return head.length > 0 ? head : undefined
  }

  private extractParameters(node: Node): ASTEngine.Parameter[] {
    const list = node.childForFieldName("parameters")
    if (!list) return []
    const parameters: ASTEngine.Parameter[] = []
    for (let i = 0; i < list.namedChildCount; i++) {
      const child = list.namedChild(i)
      if (!child) continue
      if (child.type === "identifier") parameters.push({ name: child.text, type: "Any" })
      else if (child.type === "vararg_expression") parameters.push({ name: "...", type: "Any", isVariadic: true })
    }
    return parameters
  }

  private plainVariableName(node: Node | null | undefined): string | undefined {
    return node?.type === "identifier" ? node.text : undefined
  }

  private isTableNode(node: Node | undefined): boolean {
    return node?.type === "table_constructor"
  }

  private assignmentValue(node: Node): Node | undefined {
    const expressionList = node.childForFieldName("value") || node.namedChild(1)
    return expressionList?.namedChild(0) || expressionList || undefined
  }

  private callArguments(node: Node): Node[] {
    const argumentList = node.childForFieldName("arguments")
    if (!argumentList) return []
    const source = argumentList
    const values: Node[] = []
    for (let i = 0; i < source.namedChildCount; i++) {
      const child = source.namedChild(i)
      if (child) values.push(child)
    }
    return values
  }

  private callArgument(node: Node, index: number): Node | undefined {
    return this.callArguments(node)[index]
  }

  private stringValue(node: Node | undefined): string | undefined {
    if (!node || node.type !== "string") return undefined
    return this.cleanLuaString(node.text)
  }

  private tableFieldNames(node: Node): string[] {
    const result: string[] = []
    const fieldList = node
    for (let i = 0; i < (fieldList?.namedChildCount || 0); i++) {
      const field = fieldList?.namedChild(i)
      if (!field || field.type !== "field") continue
      // M60 LUA-00: a `field` node in this grammar has no `key` field. Its
      // shape is `field > [anon name=identifier] + [anon `=`] + value`, so the
      // key is the first NAMED child. The old chain asked for `key`, then
      // `name`, then fell back to namedChild(0) — and the grammar resolved
      // neither field, so every table field name came from the fallback or not
      // at all. `name` IS a real field on `field`, so the middle term is kept
      // and only the invented one is dropped.
      const key = field.childForFieldName("name") || field.namedChild(0)
      if (key?.text) result.push(key.text)
    }
    return result
  }

  // M60 LUA-13 + LUA-01: the callee's NAME and the node that CARRIES ITS LINE
  // must be the same node, returned together so they cannot drift apart.
  //
  // Getting this wrong took three measurements, and each wrong answer was
  // plausible enough to nearly ship:
  //   1. `node.text` on the callee — on a call split across lines that is a
  //      SOURCE SNIPPET ("obj\n  .method"), which the pool-worker's
  //      garbage-target filter deletes (pool-worker.ts:391 rejects any target
  //      containing a newline). Consequence: `obj\n.method()` produced NO EDGE
  //      while the identical one-line call produced one. A line break silently
  //      removed a call from the graph.
  //   2. the first identifier in the index expression — that is the RECEIVER
  //      (`obj`), not the thing called.
  //   3. the index expression itself — its start is the receiver's line, so
  //      `obj\n  .method()` reported the `obj` line and the gate caught it.
  //
  // The callee of `table . field` / `table : field` is `field`, and `field` is
  // the LAST named child, so its own start position is the line the method name
  // is written on — which is exactly M59 (#825)'s rule and exactly what java
  // gets from `childForFieldName("name")` on its invocation node.
  // M60 LUA-32: the ONE rule for "is this node a name", shared by the callee
  // whitelist (LUA-29/LUA-30) and the setmetatable path, so the two cannot drift
  // apart the way `table_index_expression` did (LUA-27). Three node forms carry a
  // name; everything else is an expression, and an expression used as a target is
  // a payload — unmatchable, unreferenceable, and unbounded in shape.
  //
  // `dot_index_expression` and `method_index_expression` yield their FULL TEXT
  // (`Account.Meta`), which is a path rather than a bare name. That is kept
  // deliberately: these are relationship ENDPOINTS, not symbols, and the
  // member-identity rule that forbids '.' in a SYMBOL name (verify-lua-member-identity)
  // is a different contract from what a reference to `Account.Meta` may look like.
  private nameBearing(node: Node | null | undefined): string | undefined {
    if (!node) return undefined
    if (node.type === "identifier") return node.text
    if (node.type === "dot_index_expression" || node.type === "method_index_expression") return node.text
    return undefined
  }

  // M60 LUA-56 — WHY THE SHAPE IS RETURNED WITH THE NAME. `calls` is this lane's largest
  // remaining cause (42,889 not-resolved edges, 30,370 ambiguous + 12,519 unresolved, measured
  // on the whole admitted population), and the class is TWO mechanisms wearing one label:
  //
  //   `foo()`      an IDENTIFIER callee — the name the language looks up through the file's
  //                lexical scope and then `_ENV`. This is the only shape about which an
  //                externality question can even be asked, because the target IS the name.
  //   `M.foo()`    an INDEX callee — `callee()` publishes the FIELD (LUA-13), so the target is a
  //   `M:foo()`    member name whose CONTAINER the edge does not carry. "declared nowhere in the
  //   `M["foo"]()` project" is then a statement about a field, not about a global.
  //
  // The distinction is DECIDED BY THE BRANCH THAT PRODUCES THE NAME — the same node test that
  // returns the name decides which form it is — so it is returned from here rather than
  // re-derived at the call site, where a second copy of the node test could silently drift from
  // this one. That is the "one spelling, two places" hazard this lane has paid for repeatedly.
  //
  // THE TWO KEYS ARE A PARTITION of the `calls` population (every edge carries exactly one), and
  // they are marker KEYS rather than one value-carrying key on purpose: the gate's marker table
  // and this lane's own cause reader both group by KEY ONLY ("a value would split one marker into
  // a signature per symbol it names"), so a fact that must be separable there has to be a key.
  //
  // THE THIRD STATE IS DELIBERATE. The fallthrough below publishes a name taken from arbitrary
  // node text — the payload-as-a-name defect LUA-22/LUA-29/LUA-30 closed for every form the
  // pinned grammar can produce — and it carries NO shape key. An edge in that state is therefore
  // visible as a hole (the lane's `calls-file-scope-pricing.mts` reports it as UNPUBLISHED, and a
  // non-zero reading there means the grammar grew a callee form this whitelist has not seen)
  // rather than being silently filed under one of the two shapes.
  private callee(functionNode: Node): { name: string; nameNode: Node; shapeMark: Record<string, true> } | undefined {
    if (functionNode.type === "identifier") return { name: functionNode.text, nameNode: functionNode, shapeMark: { calleeIdentifier: true } }
    if (functionNode.type === "dot_index_expression" || functionNode.type === "method_index_expression") {
      const last = functionNode.namedChildCount > 0 ? functionNode.namedChild(functionNode.namedChildCount - 1) : undefined
      if (last?.text) return { name: last.text, nameNode: last, shapeMark: { calleeIndexed: true } }
    }
    // M60 LUA-22: a call through a COMPUTED index has no name to record.
    // `dao[method or context .. "_by_" .. endpoint_key](...)` —
    // kong/api/endpoints.lua:260 — has a callee that is an EXPRESSION, and
    // falling through to `functionNode.text` published that whole expression as
    // the relationship target. A payload masquerading as a name is the defect
    // class M60 records for other lanes ("publishes the target
    // 'ns.Iface<number>', a payload rather than a name"), and it is worse here:
    // the target is unmatchable, unreferenceable and unbounded in shape.
    //
    // Skipped rather than recorded as a best guess: a computed callee is not a
    // fact about the call graph, and inventing a name for it would be the same
    // fabrication under a different spelling. A literal index (`dao["rows"]`)
    // IS a name and is handled by the dot/method branch above.
    // The node type is `bracket_index_expression` in the WIRED grammar, measured
    // by parsing `dao[expr](x)`. Writing `table_index_expression` here — which is
    // what the 0.5.0 grammar repo's node-types.json calls it — repeated LUA-00's
    // exact error: naming a node type the pinned grammar does not emit, which
    // makes the branch unreachable. verify-lua-grasped-fields caught it, which is
    // the gate doing precisely the job it was built for, on the very defect class
    // it was built to catch, in the same lane.
    // M60 LUA-30: a LITERAL string index IS a name, and LUA-22's fix above threw
    // it away with the computed ones. `dao["rows"]()` names exactly the field
    // `dao.rows()` names, but the measured tree builds both as
    // `bracket_index_expression` — the literal one as {table, field=string}, the
    // computed one as {table, field=<expr>} — so the branch cannot tell them
    // apart by TYPE and the whole class was dropped. Measured on a probe:
    //   dao["rows"]()  ->  NO EDGE      (should be calls:rows)
    //   dao.rows()     ->  calls:rows
    // The comment above this branch claimed "a literal index IS a name and is
    // handled by the dot/method branch above". That was false: a literal index is
    // a bracket_index_expression, never a dot or method one, so the intent was
    // documented and never implemented. A comment asserting a behaviour is not
    // evidence that the behaviour exists.
    //
    // Only a literal STRING names a field. Measured, all three forms:
    //   dao["rows"]()  field=string      -> the name IS the unquoted content
    //   dao[1]()       field=number      -> an array index, not a name
    //   dao[k]()       field=identifier  -> a VARIABLE holding the key, and
    //                                       which key is not statically knowable
    if (functionNode.type === "bracket_index_expression") {
      const field = functionNode.childForFieldName("field")
      if (field?.type !== "string") return undefined
      const literal = this.stringValue(field)
      return literal ? { name: literal, nameNode: field, shapeMark: { calleeIndexed: true } } : undefined
    }
    // M60 LUA-29: a call ON A CALL has no name either, and this fallthrough was
    // publishing one. `require("some.module")()` — the shape at
    // kong/cmd/init.lua:9 and kong/init.lua:58 — has a callee that is itself a
    // `function_call`, so `functionNode.text` produced the relationship target
    // `require("kong.globalpatches")`, a payload rather than a name, the same
    // defect class LUA-22 fixed two lines above for computed indexes and missed
    // here for the adjacent case. Measured on kong: 51 edges whose target is a
    // whole call, e.g. `require("kong.tools.dns")`,
    // `ws_migration_teardown(operations.postgres.teardown)`,
    // `sandbox(expression)`. Unmatchable, unreferenceable, unbounded in shape —
    // every property M60 records for a fabricated target.
    //
    // It survived this long because the ORACLE shared it: script/m60/lua-truth-oracle.ts
    // had no guard here either, so both sides emitted the payload and the
    // differential read the agreement as confirmation. Fixing the oracle's side
    // first is what exposed it — which is the argument the LUA-22 comment makes
    // about an oracle that shares a defect, demonstrated rather than asserted.
    //
    // A WHITELIST, for the reason LUA-27 gives on the oracle side: two blacklists
    // in a row is how `table_index_expression` stayed in the oracle as dead code.
    // These four forms are the only callees that carry a name, and the grammar —
    // not this file's memory of it — is the authority for that list.
    if (functionNode.type === "function_call" || functionNode.type === "table_constructor" ||
        functionNode.type === "binary_expression" || functionNode.type === "parenthesized_expression" ||
        functionNode.type === "string" || functionNode.type === "number") return undefined
    // LUA-56: NO SHAPE KEY ON THIS PATH, and that is the disclosure rather than an omission —
    // see the docstring above. This branch publishes a name it cannot characterise.
    if (functionNode.text) return { name: functionNode.text, nameNode: functionNode, shapeMark: {} }
    return undefined
  }

  // M60 LUA-01: reach a child by node TYPE. The five field literals this
  // analyzer used to ask for (`name_list`, `function`, `expression_list`, `key`)
  // do not exist in the pinned grammar, and every one of them sat behind a
  // `|| namedChild(0)` fallback that turned "this field does not exist" into
  // "quietly use whatever happens to be first" — a wrong answer that could not
  // raise, log, or fail. Type-directed lookup has no fallback to hide behind:
  // either the child is there or the path does not run.
  private childOfType(node: Node | null | undefined, type: string): Node | undefined {
    if (!node) return undefined
    for (let i = 0; i < node.namedChildCount; i++) {
      const child = node.namedChild(i)
      if (child?.type === type) return child
    }
    return undefined
  }

  private cleanLuaString(text: string): string {
    const cleaned = text.trim()
    if (cleaned.length >= 2) {
      const first = cleaned[0]
      const last = cleaned[cleaned.length - 1]
      if ((first === '"' || first === "'") && first === last) return cleaned.substring(1, cleaned.length - 1)
    }
    if (cleaned.startsWith("[[") && cleaned.endsWith("]]")) return cleaned.substring(2, cleaned.length - 2)
    return cleaned
  }

  // M60 LUA-04: framework detection fired on EVERY identifier node and matched
  // BARE NAMES — `use`, `setup`, `GetTime`, `C_Timer`, `Proto`, `UIParent`. So a
  // file containing `local setup = 1` was labelled "Neovim Configuration", and
  // the committed gate for this defect class caught a probe labelled BOTH
  // "Neovim Configuration" AND "World of Warcraft Addon" purely from three
  // ordinary variable names.
  //
  // The analyzer's own header claims "No regex fallback or source-wide scanning
  // is used". A bare-name equality test applied to every identifier is
  // source-wide scanning wearing an AST costume, so this is a contract failure
  // and not only a precision one.
  //
  // The rule now: a framework is claimed only from a QUALIFIED member access
  // (`vim.api`, `love.graphics`, `ngx.timer`) or from a `require`d module name
  // that names it. A bare identifier never names a framework. That is narrower
  // than the old rule on purpose — and the gate asserts the CONVERSE too, so it
  // cannot be satisfied by deleting detection: a file that really does use
  // `vim.api` must still be labelled Neovim.
  private detectFrameworks(text: string, ctx: LuaContext): void {
    // Only qualified accesses count. `text` here is a callee or an identifier
    // node's text; a qualified access always contains a separator, so a name
    // with no separator can be rejected before any comparison is attempted.
    if (!text.includes(".")) return
    const head = text.split(".")[0]
    if (!head) return
    if (head === "vim") ctx.frameworks.add("Neovim Configuration")
    if (head === "love") ctx.frameworks.add("Love2D")
    if (head === "ngx" || head === "resty") ctx.frameworks.add("OpenResty")
    if (head === "display" || head === "system" || head === "transition" || head === "Runtime") ctx.frameworks.add("Corona SDK / Solar2D")
    if (head === "lovr") ctx.frameworks.add("LÖVR (VR/AR)")
    if (head === "redis") ctx.frameworks.add("Redis Scripting")
  }

  private collectErrors(rootNode: Node, ctx: LuaContext): void {
    if (!rootNode.hasError) return
    const stack: Node[] = [rootNode]
    while (stack.length) {
      const node = stack.pop()!
      if (node.type === "ERROR" || node.isMissing) {
        ctx.errors.push({ message: `Syntax ${node.type} detected.`, range: this.nodeToRange(node), severity: "warning" })
      }
      for (let i = node.namedChildCount - 1; i >= 0; i--) {
        const child = node.namedChild(i)
        if (child) stack.push(child)
      }
    }
  }

  private calculateCyclomaticComplexity(rootNode: Node): number {
    let complexity = 1
    const stack: Node[] = [rootNode]
    while (stack.length) {
      const node = stack.pop()!
      if (node.type === "if_statement" || node.type === "for_statement" || node.type === "while_statement" || node.type === "repeat_statement") complexity++
      if (node.type === "binary_expression") {
        const operator = node.childForFieldName("operator")
        if (operator?.text === "and" || operator?.text === "or") complexity++
      }
      for (let i = node.namedChildCount - 1; i >= 0; i--) {
        const child = node.namedChild(i)
        if (child) stack.push(child)
      }
    }
    return complexity
  }

  // M60 LUA-02: this counted `symbol.metadata?.isCoroutine`, which NO code path
  // in the analyzer ever set — processCall adds the string "Coroutines" to
  // ctx.patterns and stops. So the count could only ever read 0, and it was
  // published as a count. It is now counted from the calls the walk actually
  // saw: `coroutine.create` and `coroutine.wrap` are ordinary function_call
  // nodes, so a file that uses them reports a positive number and a file that
  // does not reports 0 that means something.
  // M60 LUA-02. Counted during the walk, not afterwards and not from the stored
  // edges: the edge carries the callee FIELD, so after the LUA-13 fix there is
  // no relationship whose target is "coroutine.create" — the field is "create".
  // Two earlier versions of this fix were wrong in ways the gate caught: the
  // first counted ctx.symbols (a call is not a declaration, so it read 0), the
  // second counted relationship targets (which no longer exist under that name,
  // so it also read 0). Counting at the point where the qualified name is still
  // in hand is the only place the fact exists.
  private countCoroutineSymbols(ctx: LuaContext): number {
    return ctx.coroutineCalls
  }

  // M60 LUA-11: a derived figure, or absent. Returns undefined when there is
  // nothing to measure rather than a number that means nothing.
  private relationshipDensity(ctx: LuaContext): number | undefined {
    if (ctx.symbols.length === 0 && ctx.relationships.length === 0) return undefined
    // Symbols and relationships per unit of analysed surface. A file that
    // yields many relationships per symbol is denser, not better or worse, so
    // this is deliberately labelled a DENSITY figure and bounded rather than
    // dressed up as a judgement.
    const perSymbol = ctx.symbols.length === 0 ? 0 : ctx.relationships.length / ctx.symbols.length
    return Math.max(0, Math.min(100, Math.round(100 - perSymbol * 10)))
  }

  private retainedRowKb(ctx: LuaContext): number | undefined {
    if (ctx.symbols.length === 0 && ctx.relationships.length === 0) return undefined
    // A structural size estimate in KB from the counts actually retained: a
    // symbol row and a relationship row each, at a stated per-row allowance.
    // Named `memoryFootprintKb` rather than `memoryEfficiency` because that is
    // what it is; an "efficiency" score cannot be derived from row counts.
    const SYMBOL_ROW_KB = 0.5
    const RELATIONSHIP_ROW_KB = 0.25
    const kb = ctx.symbols.length * SYMBOL_ROW_KB + ctx.relationships.length * RELATIONSHIP_ROW_KB
    return Math.round(kb * 100) / 100
  }

  // M60 LUA-10: the +5 branch for "Module/Table Pattern" rewarded a string
  // nothing ever added, so a published score was computed from a dead branch —
  // and codeQuality thresholds on that score, so the error propagated into a
  // second published field. The branch is gone rather than wired up: a module
  // table IS this language's module idiom, so awarding points for it would
  // award points to most Lua files, which measures nothing.
  private calculateArchitecturalScore(ctx: LuaContext): number {
    let score = 70
    if (ctx.relationships.length > 0) score += 10
    if (ctx.exports.length > 0) score += 5
    if (ctx.patterns.has("Object-Oriented Programming (Metatables)")) score += 10
    if (ctx.patterns.has("Object-Oriented Programming (Libraries)")) score += 5
    return Math.min(100, score)
  }

  private assessCodeQuality(ctx: LuaContext): string {
    const score = this.calculateArchitecturalScore(ctx)
    if (score >= 90) return "excellent"
    if (score >= 80) return "good"
    if (score >= 60) return "fair"
    return "poor"
  }

  private generateArchitecturalInsights(ctx: LuaContext): any[] {
    const insights: any[] = []
    if (ctx.patterns.has("Object-Oriented Programming (Metatables)")) {
      insights.push({ type: "architecture", category: "lua_oop", message: "Lua object-oriented patterns detected through metatables.", severity: "info" })
    }
    return insights
  }

  private lineCount(content: string): number {
    let count = 1
    for (let i = 0; i < content.length; i++) if (content[i] === "\n") count++
    return count
  }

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
}
