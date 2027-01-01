// M14 JS lane (2026-10-10) — RESOLUTION BY THE IMPORT GRAPH.
//
// WHY THIS EXISTS. The strategies in `parallel-indexer.resolveRelationships` match a
// bare name against the project's symbol table (`_res_name_unique` needs the name to be
// UNIQUE project-wide; `_res_qname` needs an `Owner.member` spelling; the authoritative
// name pass ranks same-file, then same-language, then lowest id). None of them reads the
// ONE piece of evidence that turns a bare leaf into an exact answer: the row's own import
// statement. On the closed population this lane measures
// (`packages/svelte/src`, 368 files, `script/m14/javascript-import-decidability.ts`),
// **2,581 rows name a symbol the row's file IMPORTS from a module that is in the project
// and declares it** — every one decidable without guessing.
//
// So this pass does two things, and the second is the one that matters:
//
//   ATTACH   a bare target the name passes left NULL, where the file's import names the
//            module and that module declares the symbol.
//   CORRECT  a bare target the name passes attached to a DIFFERENT file's same-named
//            symbol. That is the failure mode that costs the most: the name pass picks by
//            ranking and always produces AN ANSWER, so a wrong file looks exactly like a
//            right one, and `bb_graph`, `bb_impact` and hover all repeat it.
//
// WHAT IT REFUSES, and each refusal is deliberate. It is the same posture as
// `import-resolution.ts`: an unresolved edge is honest, a wrong edge is a confident lie.
//
//   - a target that is not a bare name (`a.b`, `./m:m`) — those populations belong to the
//     qname strategy and the `module:item` resolver;
//   - a target the row's OWN FILE declares. The file's own declaration is the correct
//     answer (an import of the same name would be shadowed), so this pass never overrides
//     it — it is the first gate, not an afterthought;
//   - a target that is a PARAMETER of the row's own source symbol. `import { x }` followed
//     by `function f(x)` makes `x` inside `f` the parameter, not the import. The signature
//     is in `brain_symbol.parameters`, so this is decidable — and this case DETACHES the
//     row rather than merely declining to correct it, because the name passes have already
//     answered with some other file's same-named symbol and that answer is provably wrong;
//   - a module specifier that does not resolve to EXACTLY ONE project file;
//   - a target module that does not declare the name, or declares it more than once;
//   - a target module whose EXPORT SURFACE is recorded and does not contain the name. An
//     import can only bind something the module exports, so this is the semantic gate;
//   - structural labels: `contains` (pinned to the edge's own line), `overrides`
//     (retargeted by its own pass), `imports`/`exports` (module-level, already resolved by
//     `resolveImportTargets`).
//
// The planner is PURE (index + rows in, decisions out) so it can be asserted case by case,
// exactly like `planImportResolutions`.

import { resolveSpecifierPath } from "./import-resolution"

/** The specifier suffixes probed when turning a module string into a project file. */
const PROBE_SUFFIXES = ["", ".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".mts", ".cts", ".vue", ".svelte", ".json"]
const INDEX_BASENAMES = ["index.js", "index.mjs", "index.cjs", "index.ts", "index.tsx", "index.jsx", "index.vue", "index.svelte"]

/** Labels this pass may touch. `contains`/`overrides`/`imports`/`exports` are excluded. */
export const BINDING_LABELS = new Set(["calls", "uses", "instantiates", "references", "extends", "exports", "renders", "imports", "decorates", "mixes_in"])

export interface BindingImport {
  /** The module as the import statement spelled it. */
  module: string
  /** The LOCAL name the importing file writes. */
  local: string
  /** The name the target module declares (`beta as bee` -> `beta`), when known. */
  declared: string
  kind: string
}

export interface BindingRow {
  id: string
  type: string
  target_external: string
  /** `target_symbol_id` as it stands after every name strategy has run. */
  currentTarget: string | null
  /** The file that CONTAINS the row: the source symbol's file, else a file-level path. */
  sourceFileId: string | null
  /** `brain_symbol.parameters` of the row's own source symbol, for the shadow guard. */
  sourceParams: string | null
  /** `metadata.calleeExpression` — the only place a receiver (`ns.member`) is recorded. */
  calleeExpression: string | null
  /** `metadata.localName` on an `exports` row: the LOCAL name an aliased export renames
   *  (`export { alpha as beta }` -> localName alpha). (JA-047, 2026-12-27) */
  localName?: string | null
  /** `metadata.module` on an `imports` row: the module specifier the named item comes from. */
  module?: string | null
  /** `metadata.qualified` — the full receiver chain the analyzer wrote (Python `cookie.name`,
   *  `self.headers`). Present on member reads, absent on bare references. */
  qualified?: string | null
}

/**
 * One clause of a re-export (`export { a as b } from './m'`): the module the name comes
 * FROM and the name THAT module declares. The name this file exports it under is the key
 * it is filed by, because that is the name a consumer of this file asks for.
 */
export interface BindingReexport {
  module: string
  declared: string
}

export interface BindingIndex {
  filePath: Map<string, string>
  fileIdByPath: Map<string, string>
  /** fileId -> symbol name -> symbol ids declared in it. */
  symbolsByFile: Map<string, Map<string, string[]>>
  symbolFile: Map<string, string>
  /** fileId -> its import bindings. */
  importsByFile: Map<string, BindingImport[]>
  /** fileId -> the names its recorded export surface contains, or undefined when none. */
  exportsByFile: Map<string, Set<string>>
  /**
   * fileId -> language label, when the caller supplies it.
   *
   * PYTHON has NO EXPORT LIST: there is no `__all__` edge in the store (measured: 0 exports
   * edges on the requests store), so `exportSurfaceAllows` can never pass for a Python target
   * file. The surface gate is a JavaScript/TypeScript rule ("a name may only be joined when the
   * module's EXPORT SURFACE is recorded and contains it"); for Python the surface is "the file's
   * top-level declarations", which `symbolsByFile` already holds. Optional, like the other
   * Python additions: absent keeps the historical surface-required behaviour.
   */
  languageByFile?: Map<string, string>
  /** fileId -> exported name -> the re-export clauses that provide it. */
  /**
   * SYMBOL IDS THAT ARE CLASS/OBJECT MEMBERS (a property, method or field with an owner), as
   * opposed to declarations that live in LEXICAL scope.
   *
   * WHY THE INDEX HAS TO CARRY THIS. A bare name reference cannot denote a member: in JavaScript
   * a method is reached through a receiver (`this.get(...)`, `obj.get(...)`), never by a bare
   * identifier, and a class member is not in lexical scope at all — it lives on the prototype. So
   * "the file declares a member called `get`" is NOT evidence that a bare `get(s)` refers to it.
   *
   * Optional, and ABSENT means "this caller did not classify members": a hand-built fixture that
   * omits it keeps the historical behaviour rather than silently changing an answer it never
   * modelled.
   */
  memberSymbols?: Set<string>
  /** member symbol id -> owner symbol id (null when it has none: an object-literal method). */
  memberOwner?: Map<string, string | null>
  /** Symbols of a member kind with NO owner — an object-literal method (`export default { m(){} }`). */
  objectLiteralMembers?: Set<string>
  /** fileId -> the symbol(s) declared as the module's DEFAULT export. */
  defaultExportSymbols?: Map<string, string[]>
  /** fileId -> the LOCAL name a default export names (`const utils = {}; export default utils`). */
  defaultExportNames?: Map<string, string[]>
  /**
   * PUBLISHED name -> DECLARED LOCAL name, per file, for a LOCAL export alias.
   *
   * `export { var_builder as var }` puts `var` on the file's surface while the declaration is
   * `var_builder`. A consumer importing `var` is decidable — to `var_builder` — but the surface
   * lists a name the file does not declare, so a lookup by the PUBLISHED name misses and the row
   * stays unresolved. The map is the missing half of that fact.
   *
   * Optional, like `memberSymbols`: absent means "this caller did not classify aliases" and the
   * historical behaviour is kept rather than silently changed.
   */
  localAliasesByFile?: Map<string, Map<string, string>>
  reexportsByFile: Map<string, Map<string, BindingReexport[]>>
  /**
   * fileId -> the modules a BARE `export * from './m'` redistributes from. A redistribution
   * is not a clause: it names no member, so it cannot be filed by name, and the name it
   * carries forward is the SAME name at the next hop. `export * as ns from './m'` is NOT
   * here — that statement binds one name in this file and redistributes nothing — and
   * neither is a re-export edge that does not SAY which form it is: only an explicit
   * `starForm: "all"` is filed, because an indistinguishable record is exactly the record a
   * guess would be wrong about.
   */
  starsByFile: Map<string, string[]>
  /**
   * The project's OWN workspace package names -> project-relative directory, read from the
   * project's own declaration (`package.json#workspaces` / `pnpm-workspace.yaml`) by
   * `buildBindingIndex` from the store's root path. A bare specifier naming a workspace
   * member is PROJECT code: `@element-plus/utils` is the sibling `packages/utils` of the
   * monorepo, not an npm dependency. Without this map `bindingCandidateFiles` refuses every
   * bare specifier as "a package is not a file of the project", so a workspace import's
   * binding (`import { isString } from '@element-plus/utils'`) leaves its call rows as
   * declared-external-import / unbound. Optional and absent = no declaration = historical
   * behaviour (nothing claimed internal).
   */
  workspacePackages?: ReadonlyMap<string, string>
}

export interface BindingResolution {
  id: string
  /**
   * `null` means DETACH — the proven-correct state for this row is "no project symbol",
   * because the name is a local binding of the row's own source symbol. See
   * `shadowed-local-binding` in the planner.
   */
  symbolId: string | null
  fileId: string | null
  via:
    | "import-binding"
    | "import-namespace"
    /** A multi-segment namespace chain: `ns.obj.run()` — middle export, then its member. */
    | "import-namespace-chain"
    /** A dotted target whose import-bound receiver's module does not publish the member (JA-067). */
    | "dotted-receiver-not-exported"
    | "import-alias"
    | "import-local-alias"
    | "own-file-declaration"
    | "shadowed-local-binding"
    /** Reached through a re-export clause (`export { x } from './m'`), one or more hops. */
    | "import-reexport"
    /** An `exports` EDGE re-targeted through the re-export clause that publishes it. */
    | "reexport-chain"
    /**
     * Reached through a BARE `export * from './m'` redistribution — the name is not written
     * in the barrel at all, so no clause can be filed for it (`export * as ns` is a
     * namespace binding and never this).
     */
    | "import-star"
    /** A member reached through a DEFAULT-import binding (`import ns from './m'`; `ns.member`). */
    | "import-default-member"
    /** A member reached through a CommonJS `require` module-object binding (`const r = require('./m')`). */
    | "import-require-member"
}

/**
 * The project-relative BASE path a Python specifier names, from the importing file's path.
 *
 * PEP 328: ONE leading dot is the importer's own package, each further dot climbs one package;
 * dots in the module part are path separators. A dotted absolute module path is resolved from
 * the project root AND from each ancestor directory of the importer, because a `src/`-layout
 * project (`src/requests/structures.py` imported as `requests.structures`) keeps its packages
 * under a layout root. `null` when nothing can be placed.
 */
function pythonSpecifierBase(importerPath: string, spec: string): string | null {
  const text = spec.trim()
  if (text.length === 0) return null
  const importerDir = importerPath.includes("/") ? importerPath.slice(0, importerPath.lastIndexOf("/")) : ""
  if (text.startsWith(".")) {
    const dots = text.length - text.replace(/^\.+/, "").length
    if (dots <= 0) return null
    const rest = text.slice(dots)
    const parts = importerDir ? importerDir.split("/").filter(Boolean) : []
    for (let i = 1; i < dots; i++) {
      if (parts.length === 0) return null
      parts.pop()
    }
    const segs = rest ? rest.split(".").filter((x) => x.length > 0) : []
    return [...parts, ...segs].join("/")
  }
  if (!/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(text)) return null
  return text.replace(/\./g, "/")
}

/** The trailing file component of a specifier, for the last-resort tail match. */
function tailStem(modulePath: string): string {
  const tail = modulePath.split("/").pop() ?? modulePath
  return tail.includes(".") ? tail.slice(0, tail.lastIndexOf(".")) : tail
}

/**
 * Candidate project files for a specifier written BY a known importing file. Importer-first,
 * because that is an exact answer: `./utils.js` means one file from the importer's
 * directory, while the same string project-wide can mean several.
 */
export function bindingCandidateFiles(
  index: BindingIndex,
  importerFileId: string,
  modulePath: string,
): string[] | null {
  const importerPath = index.filePath.get(importerFileId)
  if (!importerPath) return null
  // ── PYTHON SPECIFIERS (PEP 328 / dotted module paths) ────────────────────────────────────
  //
  // A Python relative import counts leading DOTS, not `./`: `.compat` is a sibling module,
  // `..Tempita` climbs one package, `...x` climbs two. A Python absolute import is a DOTTED
  // module path (`requests.structures`). Neither shape is a filesystem path, so the JS arms
  // below refused both. `pythonSpecifierToPath` (import-resolution.ts) documents the same
  // N-1 rule; this is the binding-resolution side of it, probing `.py` and `__init__.py`.
  // Only when the index carries a language map (i.e. a caller that classified files); a
  // hand-built JS fixture that omits it keeps the historical behaviour.
  const importerLang = index.languageByFile?.get(importerFileId)
  if (importerLang === "python") {
    const text = modulePath.trim()
    const base = pythonSpecifierBase(importerPath, text)
    if (!base) return null
    const ids: string[] = []
    const addId = (rel: string): void => {
      const hit = index.fileIdByPath.get(rel)
      if (hit && !ids.includes(hit)) ids.push(hit)
    }
    if (text.startsWith(".")) {
      // A RELATIVE import is placed exactly from the importer's package (PEP 328).
      addId(`${base}.py`)
      addId(`${base}/__init__.py`)
      return ids
    }
    // A dotted ABSOLUTE module resolves from the project root AND from a layout root (`src/`),
    // so a project file whose path is `<base>.py` / `<base>/__init__.py` or ends in
    // `/<base>.py` / `/<base>/__init__.py` is a candidate. Ambiguity (more than one) is
    // refused by the caller (it requires exactly one).
    for (const rel of index.fileIdByPath.keys()) {
      if (
        rel === `${base}.py` ||
        rel === `${base}/__init__.py` ||
        rel.endsWith(`/${base}.py`) ||
        rel.endsWith(`/${base}/__init__.py`)
      ) {
        addId(rel)
      }
    }
    return ids
  }
  if (modulePath.startsWith("./") || modulePath.startsWith("../") || modulePath === "." || modulePath === "..") {
    const base = resolveSpecifierPath(importerPath, modulePath)
    if (!base) return null
    for (const suffix of PROBE_SUFFIXES) {
      const hit = index.fileIdByPath.get(base + suffix)
      if (hit) return [hit]
    }
    for (const name of INDEX_BASENAMES) {
      const hit = index.fileIdByPath.get(`${base}/${name}`)
      if (hit) return [hit]
    }
    return []
  }
  // ── WORKSPACE PACKAGE MEMBERS (TS-R-055) ────────────────────────────────────────────────
  //
  // A PROJECT MONOREPO imports its own packages BY NAME: `import { isString } from
  // '@element-plus/utils'` names the sibling `packages/utils` member the root manifest
  // declares in `workspaces` / `pnpm-workspace.yaml`. Those are project code, exactly like a
  // relative specifier — but a bare specifier cannot be placed by path algebra, so the old
  // rule refused every one of them ("a package is not a file of the project"). The member
  // set is the project's OWN declaration (`buildBindingIndex` reads it), never a package
  // list, so a project that merely DEPENDS on a package claims nothing internal.
  const ws = index.workspacePackages
  if (ws && ws.size > 0 && !modulePath.startsWith(".") && !modulePath.startsWith("/")) {
    const spec = modulePath.replace(/^node:/, "")
    // Longest member name wins, so `@scope/ui` is not shadowed by a member literally named `ui`.
    let bestName = ""
    for (const name of ws.keys()) {
      if ((spec === name || spec.startsWith(name + "/")) && name.length > bestName.length) bestName = name
    }
    if (bestName) {
      const dir = String(ws.get(bestName) ?? "").replace(/\\/g, "/").replace(/^\/+|\/+$/g, "")
      const subpath = spec.slice(bestName.length).replace(/^\//, "")
      const base = subpath ? `${dir}/${subpath}` : dir
      for (const suffix of PROBE_SUFFIXES) {
        const hit = index.fileIdByPath.get(base + suffix)
        if (hit) return [hit]
      }
      for (const name of INDEX_BASENAMES) {
        const hit = index.fileIdByPath.get(`${base}/${name}`)
        if (hit) return [hit]
      }
      // A member whose manifest points at BUILD OUTPUT (`main`/`module`/`types` => ./dist/...)
      // keeps its source entry at `src/index.ts` (the `internal/*` tooling packages of a
      // monorepo). Only the member's own source entry is probed, and only when the manifest
      // path found nothing: a bare `dist`-only member would otherwise stay declared-external
      // (TS-R-055 residual: `@element-plus/build-utils`, `@element-plus/build-constants`).
      for (const name of INDEX_BASENAMES) {
        const hit = index.fileIdByPath.get(`${base}/src/${name}`)
        if (hit) return [hit]
      }
      return []
    }
  }
  // A non-relative specifier that names no workspace member cannot be placed by this pass:
  // without a resolver it is a package, and a package is not a file of the project.
  return null
}

/** How far a re-export chain is followed before the pass gives up. */
export const MAX_REEXPORT_DEPTH = 8

export interface ChainHit {
  symbolId: string
  fileId: string
}

/**
 * THE RE-EXPORT CHAIN — where a name that a module does not declare actually comes from.
 *
 * WHY THIS IS A DIFFERENT ROUTE AND NOT A SPECIAL CASE OF THE IMPORT ROUTE. A barrel module
 * publishes names it does not own: `internal/client/index.js` writes
 * `export { pop } from './context.js'` and declares nothing called `pop`. Every consumer of
 * that barrel (`import { pop } from '#client'`) therefore has an import binding whose module
 * does not DECLARE the name, and the plain import route has to refuse — correctly, by its own
 * rule, because it has no evidence about which module the barrel took it from. The evidence
 * exists, it is one hop away, and the analyzer already publishes it: the clause's own
 * `imports` edge carries `metadata.isReExport`, the source module as the specifier, and the
 * name the source module declares (`declaredName`). So the chain is followed through the
 * clauses, not through the barrel's `exports` edge target — measured on the closed
 * population, that target is WRONG for exactly the names worth chasing:
 * `export { pop } from './context.js'` had `pop` attached to
 * `compiler/phases/1-parse/index.js:pop` and `add_svelte_meta` to a compiler visitor, while
 * the clause named `./context.js` in both cases. Following the clause is exact; following the
 * resolved target would have inherited the very error this pass exists to correct.
 *
 * Bounded (`MAX_REEXPORT_DEPTH`) and cycle-guarded by (file, name), so a barrel that re-exports
 * through itself — or a pair that re-export each other — terminates with no answer instead of
 * recursing. A name declared MORE THAN ONCE in a file is refused at that hop: two declarations
 * of the same name in one module make the chain's answer ambiguous, and an ambiguous answer is
 * not one this pass is willing to store.
 */
export function resolveThroughReexports(
  index: BindingIndex,
  fileId: string,
  name: string,
  depth = 0,
  visited: Set<string> = new Set(),
): ChainHit[] {
  // MECHANISM-TAGGED, and the tag is load-bearing rather than decorative: a clause hop and a
  // star hop at the same (file, name) are different questions, and a shared key let the
  // clause walk block the star walk that FOLLOWS it for the same pair — measured by A28 (a
  // star -> star -> declaration chain), which only resolves once each mechanism owns its own
  // key. `depth` still bounds every ping-pong between the two.
  const key = `${fileId}\u0000${name}\u0000clause`
  if (visited.has(key) || depth > MAX_REEXPORT_DEPTH) return []
  visited.add(key)
  const local = index.symbolsByFile.get(fileId)?.get(name)
  // A local declaration ends the chain, and is only an answer when it is the ONLY one: a
  // module that declares the name twice cannot say which one it re-exports.
  if (local) return local.length === 1 ? [{ symbolId: local[0], fileId }] : []
  // THE DEFAULT BINDING (TS-B2-005): `export { default } from './lib'` asks the target for its
  // DEFAULT export, which the analyzer records as `defaultExportSymbols` under the DECLARED name
  // (`helper`, not `default`), so the plain name lookup above can never find it. A module with
  // exactly one default symbol is the answer; zero or several decline rather than guess.
  if (name === "default") {
    const defaults = index.defaultExportSymbols?.get(fileId) ?? []
    if (defaults.length === 1) return [{ symbolId: defaults[0]!, fileId }]
    if (defaults.length > 1) return []
  }
  const hits = new Map<string, ChainHit>()
  for (const clause of index.reexportsByFile.get(fileId)?.get(name) ?? []) {
    const files = bindingCandidateFiles(index, fileId, clause.module)
    if (!files || files.length !== 1) continue
    for (const hit of resolveThroughReexports(index, files[0], clause.declared, depth + 1, visited)) {
      hits.set(hit.symbolId, hit)
    }
  }
  return [...hits.values()]
}

/**
 * THE STAR REDISTRIBUTION — `export * from './m'` with no clause, and therefore no member
 * name written anywhere in the barrel.
 *
 * WHY THIS IS A DIFFERENT ROUTE FROM THE CLAUSE WALK. A clause names the member it carries
 * (`export { pop } from './context.js'`), so it can be filed by the name a consumer asks
 * for. A bare star writes no name at all: every member of `./m` is redistributed, so the
 * evidence is not a name but the STATEMENT — and the name carried forward is the same name
 * at the next hop. That is also why the barrel's recorded export surface cannot gate this
 * route: the analyzer cannot enumerate the members of a module it has not resolved, so a
 * surface that lacks the name is not evidence that the name is unpublished.
 *
 * WHAT IT REFUSES, and each refusal is the language's rule rather than a policy choice:
 *
 *   - `default`: `export *` never re-exports the default binding, so no hop may answer it;
 *   - AMBIGUITY: two star sources that both declare the name make it unknowable — the
 *     language itself excludes such a name from the module's exports — so the pass declines
 *     instead of picking one. The union is keyed by symbol, so two sources naming the SAME
 *     declaration still answer it;
 *   - a NAMED clause on the same file wins over a star (a named clause shadows a
 *     redistribution, again ES semantics), handled by trying the clause path first;
 *   - a name declared twice in one source module at any hop;
 *   - a specifier that does not resolve to exactly one project file.
 *
 * Depth-bounded by the same `MAX_REEXPORT_DEPTH` and cycle-guarded by (file, name) shared
 * with the clause walk, so the two mechanisms cannot ping-pong through each other.
 */
export function resolveThroughStarSources(
  index: BindingIndex,
  fileId: string,
  name: string,
  depth = 0,
  visited: Set<string> = new Set(),
): ChainHit[] {
  if (name === "default") return []
  // The STAR tag, deliberately different from the clause tag above (see that comment).
  const key = `${fileId}\u0000${name}\u0000star`
  if (visited.has(key) || depth > MAX_REEXPORT_DEPTH) return []
  visited.add(key)
  const local = index.symbolsByFile.get(fileId)?.get(name)
  if (local) return local.length === 1 ? [{ symbolId: local[0], fileId }] : []
  const hits = new Map<string, ChainHit>()
  for (const module of index.starsByFile.get(fileId) ?? []) {
    const files = bindingCandidateFiles(index, fileId, module)
    if (!files || files.length !== 1) continue
    const next = files[0]
    // The next hop may answer the name by declaring it, by a named clause of its own, or by
    // a star of its own — the union below is what makes a chain of mixed hops work.
    for (const hit of resolveThroughReexports(index, next, name, depth + 1, visited)) {
      hits.set(hit.symbolId, hit)
    }
    for (const hit of resolveThroughStarSources(index, next, name, depth + 1, visited)) {
      hits.set(hit.symbolId, hit)
    }
  }
  return [...hits.values()]
}

/**
 * Did this file publish the name through a recorded NAMED clause? There are exactly two
 * mechanisms a barrel can publish a name with, so a resolution that was NOT gated by the
 * clause route went through a star — which is what labels the row, rather than a guess.
 */
function publishedByNamedClause(index: BindingIndex, fileId: string, name: string): boolean {
  return (index.reexportsByFile.get(fileId)?.get(name)?.length ?? 0) > 0
}

/**
 * Follow a Python re-export chain through package `__init__.py` file(s).
 *
 * `from pkg import thing` with `pkg/__init__.py: from .impl import thing` and
 * `pkg/impl.py: def thing(): ...`. Python has no `export` syntax — the re-export IS an import
 * binding on the package file, which is why this walks `importsByFile`, not `reexportsByFile`.
 *
 * Returns the unique declaring symbol, or [] when any hop is ambiguous (two declarations of
 * the name in one file, or more than one module), the name is not declared at the end, or the
 * depth bound is reached. Never picks one of several.
 */
function pythonReexportChain(
  index: BindingIndex,
  fileId: string,
  name: string,
  visited: Set<string>,
  depth = 0,
): ChainHit[] {
  if (depth > MAX_REEXPORT_DEPTH) return []
  const key = `${fileId}\u0000${name}`
  if (visited.has(key)) return []
  visited.add(key)
  const local = index.symbolsByFile.get(fileId)?.get(name)
  if (local) {
    const scope = local.filter((id) => !index.memberSymbols?.has(id))
    return scope.length === 1 ? [{ symbolId: scope[0]!, fileId }] : []
  }
  // The name is not declared here: it must be an import binding on this (package) file.
  const bindings = (index.importsByFile.get(fileId) ?? []).filter(
    (b) => b.local === name && b.kind !== "namespace" && b.kind !== "require",
  )
  if (bindings.length === 0) return []
  const modules = new Set(bindings.map((b) => b.module))
  if (modules.size !== 1) return []
  const files = bindingCandidateFiles(index, fileId, [...modules][0])
  if (!files || files.length !== 1) return []
  const nextFile = files[0]!
  const nextName = bindings.find((b) => b.declared && b.declared !== "*")?.declared ?? name
  return pythonReexportChain(index, nextFile, nextName, visited, depth + 1)
}

/**
 * Plan the attachments and corrections. Pure: every decision is a function of the index
 * and the rows, so each refusal above can be asserted directly.
 */
export function planBindingResolutions(rows: BindingRow[], index: BindingIndex): BindingResolution[] {
  const out: BindingResolution[] = []
  const seen = new Set<string>()

  for (const row of rows) {
    if (seen.has(row.id)) continue
    if (!BINDING_LABELS.has(row.type)) continue
    if (!row.sourceFileId) continue
    const target = row.target_external
    if (!target) continue
    // ── PYTHON `module:item` IMPORT TARGET (R6, PY-R6-01) ──────────────────────────────────
    //
    // A Python `imports` row can carry the item half in `target_external` (`pkg:thing`,
    // `requests.compat:urlparse`). The planner's bare-name precondition used to skip it, so the
    // row stayed with whatever the i13-ranked name pass bound — a DECOY when the package's
    // `__init__.py` re-exports the item from a submodule (measured on a fixture: `pkg:thing`
    // bound to `decoy/other.py:thing` while the call row resolved correctly to `pkg/impl.py`).
    //
    // The item is followed from the MODULE the row names (`metadata.module`, else the target's
    // prefix) — the same evidence the short-form Python import route uses: direct declaration in
    // the module file, else the package `__init__.py` re-export chain (`pythonReexportChain`),
    // else a star source. Unique evidence only: an ambiguous hop declines and never picks.
    if (
      row.type === "imports" &&
      target.includes(":") &&
      index.languageByFile?.get(row.sourceFileId) === "python"
    ) {
      const cut = target.lastIndexOf(":")
      const item = target.slice(cut + 1)
      const modRaw = typeof row.module === "string" && row.module.length > 0 ? row.module : target.slice(0, cut)
      if (item && modRaw) {
        const pyFiles = bindingCandidateFiles(index, row.sourceFileId, modRaw)
        if (pyFiles && pyFiles.length === 1) {
          const pyTarget = pyFiles[0]!
          const pyHits = index.symbolsByFile.get(pyTarget)?.get(item) ?? []
          const pyScope = pyHits.filter((id) => !index.memberSymbols?.has(id))
          if (pyScope.length === 1) {
            out.push({ id: row.id, symbolId: pyScope[0]!, fileId: pyTarget, via: "import-binding" })
            seen.add(row.id)
            continue
          }
          if (pyScope.length === 0) {
            const chain = pythonReexportChain(index, pyTarget, item, new Set())
            if (chain.length === 1) {
              out.push({ id: row.id, symbolId: chain[0]!.symbolId, fileId: chain[0]!.fileId, via: "import-reexport" })
              seen.add(row.id)
              continue
            }
            if (!publishedByNamedClause(index, pyTarget, item) && (index.starsByFile.get(pyTarget)?.length ?? 0) > 0) {
              const star = resolveThroughStarSources(index, pyTarget, item)
              if (star.length === 1) {
                out.push({ id: row.id, symbolId: star[0].symbolId, fileId: star[0].fileId, via: "import-star" })
                seen.add(row.id)
                continue
              }
            }
          }
        }
      }
      continue
    }
    // Bare names only. A dotted target belongs to the qualified-name strategy and a
    // `module:item` target to `resolveImportTargets`.
    const leaf = target.replace(/:\d+$/, "")
    // ── A DOTTED TARGET THROUGH AN IMPORT-BOUND RECEIVER (JA-067) ────────────────────────
    //
    // `import * as ns from './lib/mod.js'; class X extends ns.Base {}` publishes `extends`
    // with the DOTTED target spelling `ns.Base` (the fixture `call-shaped-heritage-mixins`
    // pins it: `Qualified -> Ns.Base`). This planner skipped dotted targets, so the store's
    // name passes bound the LEAF: `ns.Base` became `Base@a_mine.js` via `r3-suffix`/i13-ranked
    // — an unrelated same-named class in another file (probes `.tmp-probe/probe-ext-lead.mts`,
    // `jsxmem-lead.mts`; same in TypeScript). A dotted target whose FIRST segment is an import
    // binding of the row's own file is a module-member reference: resolve it through THAT
    // module (surface / re-export chain / star redistribution — the same evidence rules as the
    // bare routes), and DETACH when the module does not publish the member, so the wrong leaf
    // binding is removed rather than left standing. A dotted target whose first segment is NOT
    // an import binding of this file is untouched (other lanes' qualified paths).
    if (leaf.includes(".")) {
      const dot = leaf.indexOf(".")
      const recv = leaf.slice(0, dot)
      const member = leaf.slice(dot + 1)
      const segs = leaf.split(".")
      // The LEAF symbol name is the LAST segment; `member` (everything after the first dot) is
      // only the member for a two-segment path (`ns.Base`). A multi-segment path (`top.ns.Inner`)
      // resolves its middle segment in the module and looks the LEAF member up under it.
      const leafName = segs[segs.length - 1] ?? member
      // A NAMED import binding (`import { ns as n2 } from './m'`) is a receiver too: `n2.Deep`
      // reads a member of the IMPORTED OBJECT the named clause binds (`declared`), not of the
      // module namespace. It resolves like a namespace chain: the declared name is a module-level
      // symbol, and the member must be OWNED by it. (wave-4 extension, 2026-12-31)
      const namedReceiverBindings = (index.importsByFile.get(row.sourceFileId) ?? []).filter(
        (b) => b.local === recv && b.kind === "named",
      )
      if (segs.length >= 2 && recv.length > 0 && member.length > 0) {
        const dotBindings = (index.importsByFile.get(row.sourceFileId) ?? []).filter(
          (b) => b.local === recv && (b.kind === "namespace" || b.kind === "default" || b.kind === "require" || b.kind === "named"),
        )
        if (dotBindings.length >= 1) {
          const modules = new Set(dotBindings.map((b) => b.module))
          if (modules.size === 1) {
            const files = bindingCandidateFiles(index, row.sourceFileId, [...modules][0])
            if (files && files.length === 1) {
              const targetFile = files[0]!
              // ── A NAMED-IMPORT RECEIVER: `n2.Deep` reads a member of the imported OBJECT ──
              // `n2` binds the module's exported value `ns` (`declared`). The member must be a
              // member OWNED by that value's symbol (`memberOwner`), or a multi-segment chain
              // through it (`n2.inner.Deep`). Anything else detaches: the leaf strategy must not
              // guess a same-named class in another file. (wave-4 extension)
              if (namedReceiverBindings.length >= 1) {
                const declaredNames = new Set(namedReceiverBindings.map((b) => b.declared || b.local))
                let ownerIds: string[] = []
                let memberFile = targetFile
                try {
                  const surface = index.exportsByFile.get(targetFile)
                  for (const dn of declaredNames) {
                    const syms = (index.symbolsByFile.get(targetFile)?.get(dn) ?? []).filter(
                      (id) => !index.memberSymbols?.has(id) && (!surface || surface.has(dn)),
                    )
                    if (syms.length === 1) ownerIds.push(syms[0]!)
                  }
                } catch { ownerIds = [] }
                if (ownerIds.length === 1) {
                  // The member directly owned by the imported object, else a member of the
                  // object's exported-inner value when the path has a middle segment.
                  const direct = (index.symbolsByFile.get(memberFile)?.get(leafName) ?? []).filter(
                    (id) => index.memberOwner?.get(id) === ownerIds[0],
                  )
                  if (direct.length === 1 && segs.length === 2) {
                    out.push({ id: row.id, symbolId: direct[0]!, fileId: memberFile, via: "import-namespace" })
                    seen.add(row.id)
                    continue
                  }
                  if (segs.length >= 3) {
                    const middle = segs[segs.length - 2]!
                    const midDecls = (index.symbolsByFile.get(memberFile)?.get(middle) ?? []).filter(
                      (id) => index.memberOwner?.get(id) === ownerIds[0],
                    )
                    if (midDecls.length === 1) {
                      const inner = (index.symbolsByFile.get(memberFile)?.get(leafName) ?? []).filter(
                        (id) => index.memberOwner?.get(id) === midDecls[0],
                      )
                      if (inner.length === 1) {
                        out.push({ id: row.id, symbolId: inner[0]!, fileId: memberFile, via: "import-namespace-chain" })
                        seen.add(row.id)
                        continue
                      }
                    }
                  }
                }
                out.push({ id: row.id, symbolId: null, fileId: null, via: "dotted-receiver-not-exported" })
                seen.add(row.id)
                continue
              }
              // ── A MULTI-SEGMENT PATH THROUGH A NAMESPACE RECEIVER: `top.ns.Deep` ──────────
              // Mirror of the namespace-chain route: the middle segment is an EXPORTED binding of
              // the module and the leaf is a member OWNED by it. Unique evidence only; anything
              // else detaches. (wave-4 extension)
              if (segs.length >= 3) {
                const middle = segs[segs.length - 2]!
                const midHits = (index.symbolsByFile.get(targetFile)?.get(middle) ?? []).filter(
                  (id) => !index.memberSymbols?.has(id) && exportSurfaceAllows(index, targetFile, middle),
                )
                if (midHits.length === 1) {
                  const inner = (index.symbolsByFile.get(targetFile)?.get(leafName) ?? []).filter(
                    (id) => index.memberOwner?.get(id) === midHits[0],
                  )
                  if (inner.length === 1) {
                    out.push({ id: row.id, symbolId: inner[0]!, fileId: targetFile, via: "import-namespace-chain" })
                    seen.add(row.id)
                    continue
                  }
                }
                out.push({ id: row.id, symbolId: null, fileId: null, via: "dotted-receiver-not-exported" })
                seen.add(row.id)
                continue
              }
              // ── A DEFAULT IMPORT BINDS THE DEFAULT EXPORT VALUE, NOT THE MODULE NAMESPACE ──
              //
              // `import Utils from './lib/named.js'; class F extends Utils.Base {}` is a
              // property read on the DEFAULT export value. With `export default class Utils{}`
              // beside `export class Base{}`, `Utils.Base` is `undefined` at runtime — it is
              // NOT the module's named export `Base`. The surface route below is correct for a
              // NAMESPACE import (`import * as ns`) and for a CommonJS `require` (the exports
              // OBJECT is the property set), and WRONG for a default import (measured 2026-12-31,
              // `.tmp-wave4` probe: `Utils.Base` bound to `lib/named.js:Base` via the namespace
              // arm). A default receiver is therefore resolved from the DEFAULT VALUE's own
              // member evidence — the same three facts the existing default-member route uses:
              // an object-literal member (`defaultObjectMemberAllows`), a member OWNED by the
              // default export symbol (`export default class C { static Base = … }`), or a
              // member of the local symbol the default exports (`const api = {…};
              // export default api`). When none holds, the row is DETACHED (the leaf strategy
              // must not guess), never bound to a namesake export.
              const defaultOnly = dotBindings.every((b) => b.kind === "default")
              if (defaultOnly) {
                const hits = index.symbolsByFile.get(targetFile)?.get(member)
                if (hits && hits.length === 1) {
                  const hit = hits[0]!
                  const defSyms = new Set(index.defaultExportSymbols?.get(targetFile) ?? [])
                  const owner = index.memberOwner?.get(hit) ?? null
                  const defLocal = index.defaultExportNames?.get(targetFile) ?? []
                  const localSyms = defLocal.length === 1 ? (index.symbolsByFile.get(targetFile)?.get(defLocal[0]!) ?? []) : []
                  const isDefaultValueMember =
                    defaultObjectMemberAllows(index, targetFile, hit) ||
                    (owner !== null && (defSyms.has(owner) || (localSyms.length === 1 && localSyms[0] === owner)))
                  if (isDefaultValueMember) {
                    out.push({ id: row.id, symbolId: hit, fileId: targetFile, via: "import-default-member" })
                    seen.add(row.id)
                    continue
                  }
                }
                // The default value carries no such member: DETACH the leaf guess rather than
                // attach it to a same-named named export the default import cannot reach.
                out.push({ id: row.id, symbolId: null, fileId: null, via: "dotted-receiver-not-exported" })
                seen.add(row.id)
                continue
              }
              // A namespace member must be a MODULE-LEVEL export. A file may declare both a
              // module-level `Bar` and a static member `Bar` on some class; only the former is
              // reachable as `ns.Bar`. Prefer the non-member declaration(s) — the same scope rule
              // GATE 1 applies to bare references. (wave-4)
              const rawHits = index.symbolsByFile.get(targetFile)?.get(member) ?? []
              const hits = rawHits.filter((id) => !index.memberSymbols?.has(id))
              if (hits.length === 1 && exportSurfaceAllows(index, targetFile, member)) {
                out.push({ id: row.id, symbolId: hits[0]!, fileId: targetFile, via: "import-namespace" })
                seen.add(row.id)
                continue
              }
              if (hits.length === 0 && exportSurfaceAllows(index, targetFile, member)) {
                const chain = resolveThroughReexports(index, targetFile, member)
                if (chain.length === 1) {
                  out.push({ id: row.id, symbolId: chain[0].symbolId, fileId: chain[0].fileId, via: "import-reexport" })
                  seen.add(row.id)
                  continue
                }
              }
              if (hits.length === 0 && !publishedByNamedClause(index, targetFile, member) && (index.starsByFile.get(targetFile)?.length ?? 0) > 0) {
                const star = resolveThroughStarSources(index, targetFile, member)
                if (star.length === 1) {
                  out.push({ id: row.id, symbolId: star[0].symbolId, fileId: star[0].fileId, via: "import-star" })
                  seen.add(row.id)
                  continue
                }
              }
              // The module does not publish the member: DETACH the wrong leaf binding.
              out.push({ id: row.id, symbolId: null, fileId: null, via: "dotted-receiver-not-exported" })
              seen.add(row.id)
              continue
            }
          }
        }
      }
      continue
    }
    if (leaf.includes(":")) continue
    if (!leaf) continue

    const ownFileHits = index.symbolsByFile.get(row.sourceFileId)?.get(leaf)

    // ── EXPORTS: the OWN-FILE rule, inverted ─────────────────────────────────────
    //
    // An `exports` edge's source is the MODULE, not a symbol, so the name pass resolves it
    // by name like any other row — and it can pick a same-named symbol in ANOTHER file.
    // Measured on the three-file project this gate builds: `lib/parse.js` exports `parse`,
    // `lib/decoy.js` also declares `parse`, and BOTH export rows were attached to the
    // DECOY. Two independent repairs were needed, and neither alone is enough:
    //
    //   the SURFACE (below) is keyed on the edge's own source spelling, so a wrong target
    //   can no longer corrupt which names a module is said to offer — without this, this
    //   pass's own import gate was refusing a correct binding because the surface it
    //   consulted had been poisoned upstream.
    //
    //   the EDGE itself (here) is a published fact — `bb_graph` on a module shows its
    //   exports — and stays wrong until it is re-targeted.
    //
    // The repair is decidable rather than heuristic: an export edge whose source spelling
    // is a file that itself declares the name exactly once names THAT symbol. A re-export
    // (`export { x } from './m'`) declares nothing locally and is left alone, because its
    // target lives in another module and this rule has no evidence for which one.
    if (row.type === "exports") {
      if (ownFileHits && ownFileHits.length === 1) {
        out.push({ id: row.id, symbolId: ownFileHits[0], fileId: row.sourceFileId, via: "own-file-declaration" })
        seen.add(row.id)
        continue
      }
      // A RE-EXPORT row: the module publishes a name it does not declare. The chain follows
      // the clause that publishes it (`export { pop } from './context.js'`), so the row is
      // re-targeted at the symbol that actually declares it instead of whichever same-named
      // symbol the name pass ranked first — measured on the closed population, `pop` was on
      // `compiler/phases/1-parse/index.js` and `add_svelte_meta` on a compiler visitor.
      if (!ownFileHits) {
        // AN ALIASED EXPORT binds its LOCAL name: `export { alpha as beta }` publishes the
        // public name `beta`, and the declared symbol is `alpha` in the SAME file. The export
        // row carries `metadata.localName = alpha`; look it up in the source file (unique only)
        // before the re-export chain, which is for `export { x } from './m'`. (JA-047, 2026-12-27)
        const ln = typeof row.localName === "string" ? row.localName : ""
        if (ln.length > 0) {
          const localHits = index.symbolsByFile.get(row.sourceFileId)?.get(ln)
          if (localHits && localHits.length === 1) {
            out.push({ id: row.id, symbolId: localHits[0], fileId: row.sourceFileId, via: "own-file-declaration" })
            seen.add(row.id)
            continue
          }
        }
        const chain = resolveThroughReexports(index, row.sourceFileId, leaf)
        if (chain.length === 1) {
          out.push({ id: row.id, symbolId: chain[0].symbolId, fileId: chain[0].fileId, via: "reexport-chain" })
          seen.add(row.id)
        }
      }
      continue
    }

    // ── AN `imports` ROW NAMED BY ITS OWN MODULE (`metadata.module`) ──────────────────────
    //
    // A bare-target `imports` row (`import { x } from './lib/barrel.js'`; target_external `x`)
    // used to reach only the EARLIER name passes, which bound `x` to whatever same-named symbol
    // ranked first — measured on the binding-resolution gate fixture: two rows whose module is a
    // STAR barrel (`lib/star.js` -> `lib/parse.js`) bound to the unrelated `lib/decoy.js:parse`.
    // Here the analysis has the module the row itself names (`metadata.module`), so the item is
    // followed through the surface / re-export chain / star redistribution OF THAT MODULE, never
    // by name across the project. Unique evidence only. (JA-064, 2026-12-27)
    if (row.type === "imports") {
      const mod = typeof row.module === "string" ? row.module : ""
      if (mod.length > 0) {
        const files = bindingCandidateFiles(index, row.sourceFileId, mod)
        if (files && files.length === 1) {
          const target = files[0]!
          const wanted = leaf || row.target_external
          const hits = index.symbolsByFile.get(target)?.get(wanted)
          if (hits && hits.length === 1 && exportSurfaceAllows(index, target, wanted)) {
            out.push({ id: row.id, symbolId: hits[0], fileId: target, via: "import-binding" })
            seen.add(row.id)
            continue
          }
          const declared = declaredLocalName(index, target, wanted)
          if (!hits && declared && exportSurfaceAllows(index, target, wanted)) {
            const aliased = index.symbolsByFile.get(target)?.get(declared)
            if (aliased && aliased.length === 1) {
              out.push({ id: row.id, symbolId: aliased[0], fileId: target, via: "import-local-alias" })
              seen.add(row.id)
              continue
            }
          }
          if (!hits && exportSurfaceAllows(index, target, wanted)) {
            const chain = resolveThroughReexports(index, target, wanted)
            if (chain.length === 1) {
              out.push({ id: row.id, symbolId: chain[0].symbolId, fileId: chain[0].fileId, via: "import-reexport" })
              seen.add(row.id)
              continue
            }
          }
          // A STAR BARREL: no clause names the item, the redistribution does.
          if (!hits && !publishedByNamedClause(index, target, wanted) && (index.starsByFile.get(target)?.length ?? 0) > 0) {
            const star = resolveThroughStarSources(index, target, wanted)
            if (star.length === 1) {
              out.push({ id: row.id, symbolId: star[0].symbolId, fileId: star[0].fileId, via: "import-star" })
              seen.add(row.id)
              continue
            }
          }
        }
      }
      continue
    }

    // ── GATE 1 — the row's own file declares it. That IS the answer ... UNLESS the only
    // declaration it has is a MEMBER and the reference is BARE.
    //
    // THE LANGUAGE FACT, not a tie-break: a bare reference resolves in LEXICAL scope — block,
    // then module. A class/object member is not in lexical scope; it is reached only through a
    // receiver (`this.get(...)`, `obj.get(...)`). So when the file's only declaration of the leaf
    // is a member, GATE 1 is consulting a namespace where the name CANNOT exist, and the row's
    // import evidence must be allowed to answer.
    //
    // MEASURED on the svelte store: 1,060 rows have a member as their only own-file declaration;
    // 78 of those also IMPORT the leaf, and those 78 were provably refused despite a decidable
    // answer (reactivity/map.js:112 calls an imported `get(s)` while declaring a `get` METHOD at
    // line 131).
    //
    // THE EXCLUSION IS NARROW ON PURPOSE. It applies only when EVERY own-file hit is a member AND
    // the reference is bare. `obj.get(...)` keeps the member as a legitimate own-file answer, so
    // the member routes are untouched.
    if (ownFileHits) {
      const isMemberIndex = index.memberSymbols
      const allHitsAreMembers =
        !!isMemberIndex && ownFileHits.every((id) => isMemberIndex.has(String(id)))
      // A reference is BARE when nothing records it as a member access. `calleeExpression`
      // carries the receiver when the analyzer saw one; when it is absent the row's target is a
      // bare name, which is this planner's own precondition for being here at all.
      const referenceIsBare =
        !row.calleeExpression || !String(row.calleeExpression).includes(".")
      if (!(allHitsAreMembers && referenceIsBare)) continue
      // Fall through: the member cannot answer a bare name, so the import evidence below decides.
    }

    // GATE 2 — shadowing: a parameter of the row's own source symbol binds the name, so
    // the name is NOT the import. And here the pass does more than decline to correct:
    // it DETACHES the row.
    //
    // WHY DETACH AND NOT LEAVE IT. The name passes always produce an answer, and for a
    // shadowed name that answer is a same-named symbol from somewhere else in the project
    // — measured on the closed population: `store/index-server.js` declares
    // `export function toStore(get, set)` while importing `get`, and its two `get` call
    // rows were attached to `compiler/phases/scope.js:get`; `batch.js` declares
    // `capture(source, value, is_derived)` and its `source` row landed on
    // `compiler/preprocess/index.js:source`. The parameter list of the row's OWN source
    // symbol is scope-exact evidence — a parameter is in scope at every statement of the
    // body, by construction — so the edge is provably not that symbol, and each of these
    // is a confident lie in `bb_graph`, `bb_impact` and hover until it is cleared. An
    // unresolved edge is honest; two of the seven landed in a file that does not even
    // contain the name's owner. This is the SAME rule the gate above applies to decide
    // what NOT to do, applied to the state the store is already in.
    // Only a BARE reference can be shadowed by a parameter. A member read — Python
    // `cookie.name` / `self.headers` (`metadata.qualified` has a dot; JS `o.get` records a
    // receiver on `calleeExpression`) — names a member of the receiver, not the parameter,
    // even when the leaf matches its name. Detaching on the leaf alone (measured on the
    // requests store: 19 `uses` member-read rows detached via `cookie.name` vs the `name`
    // parameter) removed correct member rows while changing nothing about the member.
    const memberReference =
      !!row.calleeExpression && String(row.calleeExpression).includes(".")
      || (!!row.qualified && String(row.qualified).includes("."))
    if (row.sourceParams && !memberReference) {
      try {
        const params = JSON.parse(row.sourceParams)
        if (Array.isArray(params)) {
          const names = params.map((p: any) => (typeof p === "string" ? p : String(p?.name ?? "")))
          if (names.includes(leaf)) {
            out.push({ id: row.id, symbolId: null, fileId: null, via: "shadowed-local-binding" })
            seen.add(row.id)
            continue
          }
        }
      } catch { /* an unparseable signature cannot exclude the name */ }
    }

    const bindings = index.importsByFile.get(row.sourceFileId) ?? []
    // A receiver is only recorded on `metadata.calleeExpression`; `w.get_prototype_of`
    // means the row targets the namespace member `get_prototype_of`.
    // OPTIONAL CHAINING: `ns?.run()` arrives as `calleeExpression: "ns?.run"`, whose first-dot
    // slice is `"ns?"` — never an import binding's local name, so the namespace route declined and
    // the row stayed withdrawn (`withdrawn-unproven-receiver`). Normalise the `?.` spelling to `.`
    // before deriving the receiver and the chain (a `?.` is a member access, not a different
    // name). (wave-4, 2026-12-31)
    const calleeExpr = String(row.calleeExpression ?? "").replace(/\?\./g, ".")
    const receiver = calleeExpr.includes(".")
      ? calleeExpr.slice(0, calleeExpr.indexOf("."))
      : null

    // ── NAMESPACE ────────────────────────────────────────────────────────────────
    if (receiver) {
      const ns = bindings.filter((b) => b.local === receiver && b.kind === "namespace")
      if (ns.length >= 1) {
        const modules = new Set(ns.map((b) => b.module))
        if (modules.size === 1) {
          const files = bindingCandidateFiles(index, row.sourceFileId, [...modules][0])
          if (files && files.length === 1) {
            // A MULTI-SEGMENT NAMESPACE CHAIN: `ns.obj.run()` — the receiver is the namespace
            // `ns`, the MIDDLE segment `obj` is an exported binding of the module, and the leaf
            // `run` is a member OF THAT OBJECT. The direct route below looks for a module-level
            // symbol named `run` and misses; resolve `obj` in the module and then its member.
            // Unique evidence only: exactly one symbol for the middle segment and exactly one
            // member of that owner named `leaf`. (JS namespace chain, 2026-12-26)
            const chainParts = calleeExpr.split(".")
            if (chainParts.length >= 3 && chainParts[0] === receiver) {
              const middle = chainParts[chainParts.length - 2]!
              const midHits = index.symbolsByFile.get(files[0])?.get(middle) ?? []
              const surfaceRecorded = index.exportsByFile.has(files[0])
              // A recorded surface is authoritative: the middle name must BE in it. A missing
              // surface (unknown, not "empty") is the only case that may use the bare declaration
              // (the surface-unknown precedent elsewhere in this file).
              const midSyms = surfaceRecorded
                ? midHits.filter((id) => exportSurfaceAllows(index, files[0], middle))
                : midHits
              if (midSyms.length === 1) {
                const memDecls = index.symbolsByFile.get(files[0])?.get(leaf) ?? []
                const owned = memDecls.filter((id) => index.memberOwner?.get(id) === midSyms[0])
                if (owned.length === 1) {
                  out.push({ id: row.id, symbolId: owned[0]!, fileId: files[0], via: "import-namespace-chain" })
                  seen.add(row.id)
                  continue
                }
              }
            }
            const hits = index.symbolsByFile.get(files[0])?.get(leaf)
            if (hits && hits.length === 1 && exportSurfaceAllows(index, files[0], leaf)) {
              out.push({ id: row.id, symbolId: hits[0], fileId: files[0], via: "import-namespace" })
              seen.add(row.id)
              continue
            }
            // [TRAP 10] the same local-alias fact, reached through a namespace member
            // (`b.var(...)` where builders.js publishes `var` and declares `var_builder`).
            const nsDeclared = declaredLocalName(index, files[0], leaf)
            if (!hits && nsDeclared && exportSurfaceAllows(index, files[0], leaf)) {
              const aliasedNs = index.symbolsByFile.get(files[0])?.get(nsDeclared)
              if (aliasedNs && aliasedNs.length === 1) {
                out.push({ id: row.id, symbolId: aliasedNs[0], fileId: files[0], via: "import-local-alias" })
                seen.add(row.id)
                continue
              }
            }
            // A namespace member the barrel itself does not declare: follow its clause. The
            // surface gate is asked of the BARREL (it is the module the import names), which
            // is what makes importing the name legal at all.
            if (!hits && exportSurfaceAllows(index, files[0], leaf)) {
              const chain = resolveThroughReexports(index, files[0], leaf)
              if (chain.length === 1) {
                out.push({ id: row.id, symbolId: chain[0].symbolId, fileId: chain[0].fileId, via: "import-reexport" })
                seen.add(row.id)
                continue
              }
            }
            // …or the barrel redistributes the whole module and writes no clause. No surface
            // gate here, because a surface CANNOT contain a redistributed name: the analyzer
            // cannot enumerate the members of a module it has not resolved, so asking for the
            // name in the surface would refuse every star-only barrel. The `export *`
            // statement itself is the evidence, and it is on the record.
            if (!hits && !publishedByNamedClause(index, files[0], leaf) && (index.starsByFile.get(files[0])?.length ?? 0) > 0) {
              const star = resolveThroughStarSources(index, files[0], leaf)
              if (star.length === 1) {
                out.push({ id: row.id, symbolId: star[0].symbolId, fileId: star[0].fileId, via: "import-star" })
                seen.add(row.id)
                continue
              }
            }
          }
        }
      }
    }

    // ── DEFAULT-IMPORT AND COMMONJS-REQUIRE MEMBER ACCESS ───────────────────────
    //
    // `import utils from './utils'` binds the module's DEFAULT export under `utils`; `utils.m()`
    // is a member of that export object. `const req = require('./m')` binds the module object;
    // `req.m()` is a member of its exports. Both are module-member references whose receiver is
    // PROVEN by the file's own import clause — the same fact the namespace route uses, and the
    // reason this route exists is measured: the analyzer marks every unknown-type receiver
    // `withdrawn-unproven-receiver`, so `utils.isFunction(x)` and `ns.isFunction(x)` both stayed
    // unresolved while the import proved the target module.
    if (receiver) {
      const defBindings = bindings.filter(
        (b) => b.local === receiver && (b.kind === "default" || b.kind === "require"),
      )
      if (defBindings.length === 1) {
        const modules = new Set(defBindings.map((b) => b.module))
        if (modules.size === 1) {
          const files = bindingCandidateFiles(index, row.sourceFileId, [...modules][0])
          if (files && files.length === 1) {
            const targetFile = files[0]!
            const defKind = defBindings[0]!.kind
            // (a) The default export is an OBJECT whose members the module declares by name
            // (shorthand `export default { m }` or the module's own exported member). The symbol
            // must be uniquely declared in the target module and on its export surface.
            const symbolHits = index.symbolsByFile.get(targetFile)?.get(leaf)
            if (
              symbolHits &&
              symbolHits.length === 1 &&
              (exportSurfaceAllows(index, targetFile, leaf) || defaultObjectMemberAllows(index, targetFile, symbolHits[0]!))
            ) {
              out.push({
                id: row.id,
                symbolId: symbolHits[0]!,
                fileId: targetFile,
                via: defKind === "require" ? "import-require-member" : "import-default-member",
              })
              seen.add(row.id)
              continue
            }
            // (b) THE DEFAULT EXPORT NAMES A LOCAL OBJECT/CLASS: `const utils = {...}; export default
            // utils` (the axios shape). Resolve the local name's symbol in the module; `leaf` is its
            // own member (owner === that symbol) — the member map is what distinguishes it from a
            // same-named unrelated declaration.
            const defLocalNames = index.defaultExportNames?.get(targetFile) ?? []
            if (defLocalNames.length === 1) {
              const localSyms = index.symbolsByFile.get(targetFile)?.get(defLocalNames[0]!) ?? []
              if (localSyms.length === 1) {
                const decls = index.symbolsByFile.get(targetFile)?.get(leaf) ?? []
                const members = decls.filter((id) => index.memberOwner?.get(id) === localSyms[0])
                if (members.length === 1) {
                  out.push({ id: row.id, symbolId: members[0]!, fileId: targetFile, via: "import-default-member" })
                  seen.add(row.id)
                  continue
                }
              }
            }
            // (c) The default export is a CLASS declaration: the member is owned by that class.
            // Look up the class the default declaration names (a unique symbol in the module that
            // carries the default export metadata's localName, or the sole class symbol).
            const owner = defaultExportMemberOwner(index, targetFile, leaf)
            if (owner) {
              out.push({ id: row.id, symbolId: owner.symbolId, fileId: targetFile, via: "import-default-member" })
              seen.add(row.id)
              continue
            }
          }
        }
      }
    }

    // ── DEFAULT-IMPORT BINDING: the local name IS the module's default export ────
    //
    // `import h from './d'; h()` — the import clause binds the local `h` to the module's DEFAULT
    // export, whose declaration may have ANY name (`export default function helper(){}`). The
    // named-binding route looks for a declaration named `h`, finds none, and leaves the call
    // unresolved. The module's default export symbol is the answer.
    {
      const defImport = bindings.filter((b) => b.local === leaf && b.kind === "default")
      if (defImport.length === 1) {
        const modules = new Set(defImport.map((b) => b.module))
        if (modules.size === 1) {
          const files = bindingCandidateFiles(index, row.sourceFileId, [...modules][0])
          if (files && files.length === 1) {
            const defaults = index.defaultExportSymbols?.get(files[0]) ?? []
            if (defaults.length === 1) {
              out.push({
                id: row.id,
                symbolId: defaults[0]!,
                fileId: files[0]!,
                via: "import-binding",
              })
              seen.add(row.id)
              continue
            }
            // ── DEFAULT THROUGH A BARREL (TS-B2-005) ─────────────────────────────
            // `import h from './barrel'; h()` where `barrel` does `export { default } from './lib'`
            // (or `export { default as h } from './lib'`). The barrel declares no default symbol,
            // so `defaultExportSymbols` is empty and the import stayed unresolved. The re-export
            // clause names the module the default comes from — the same chain the named route
            // follows, under the synthetic name `default`. `export *` never re-exports `default`
            // (the resolver refuses it by rule), and ambiguity declines.
            if (defaults.length === 0) {
              const chain = resolveThroughReexports(index, files[0]!, "default")
              if (chain.length === 1) {
                out.push({
                  id: row.id,
                  symbolId: chain[0]!.symbolId,
                  fileId: chain[0]!.fileId,
                  via: "import-reexport",
                })
                seen.add(row.id)
                continue
              }
            }
          }
        }
      }
    }

    // ── NAMED-OBJECT MEMBER: `import { utils } from './m'; utils.f()` ─────────────
    //
    // A named import can bind a module-level OBJECT (`export const utils = { isFunction(){} }`).
    // `utils.isFunction(x)` is a member of that object, whose methods carry the object's symbol as
    // their owner. The plain named-binding route only looks for a declaration spelled `isFunction`
    // in the target module (the member IS there, but it must be the member OF the imported object);
    // the receiver filter below joins it to the object's owner symbol.
    if (receiver) {
      const namedRecv = bindings.filter((b) => b.local === receiver && b.kind === "named")
      if (namedRecv.length === 1) {
        const mods = new Set(namedRecv.map((b) => b.module))
        if (mods.size === 1) {
          const fs2 = bindingCandidateFiles(index, row.sourceFileId, [...mods][0])
          if (fs2 && fs2.length === 1) {
            const tf2 = fs2[0]!
            const ownerName = namedRecv[0]!.declared && namedRecv[0]!.declared !== "*" ? namedRecv[0]!.declared : receiver
            const ownerSyms = index.symbolsByFile.get(tf2)?.get(ownerName) ?? []
            if (ownerSyms.length === 1) {
              const owners = index.memberOwner
              const decls = index.symbolsByFile.get(tf2)?.get(leaf) ?? []
              const members = decls.filter((id) => owners?.get(id) === ownerSyms[0])
              if (members.length === 1) {
                out.push({ id: row.id, symbolId: members[0]!, fileId: tf2, via: "import-binding" })
                seen.add(row.id)
                continue
              }
            }
          }
        }
      }
    }

    // ── NAMED / DEFAULT / ALIASED BINDING ────────────────────────────────────────
    // A MEMBER ACCESS (`o.get(...)`) IS NOT A BARE REFERENCE. The routes above already
    // handled the receivers that ARE import bindings (namespace / default / require / named
    // object). Reaching here with a `receiver` means the receiver is NOT a proven import
    // binding, so the bare spelling `leaf` must not be joined to an imported bare name: the
    // analyzer writes only the LEAF into `target_external` (`o.get()` -> `get`), and without
    // this guard `o.get('x')` binds to an imported `import { get }` function — a wrong edge
    // measured on a two-file fixture (JA-B02, 2026-12-26).
    if (receiver) continue
    // ── PYTHON IMPORT-BOUND BARE NAME (R4) ──────────────────────────────────────────────────
    //
    // A Python `from .compat import urlparse` binds `urlparse` in the file, and a bare
    // `urlparse(...)` is that imported symbol. The JS routes below cannot answer it: they require
    // `exportSurfaceAllows(index, targetFile, wanted)`, and PYTHON EMITS NO EXPORT SURFACE (no
    // `export` statement exists in the language; measured 0 `exports` edges on the requests store).
    // For Python the surface IS the target file's top-level declarations in `symbolsByFile`.
    //
    // The decision is EVIDENCE, not a guess:
    //   - the import must be one of the file's OWN internal imports (filed by build-binding-index
    //     only for internal specifiers) and must name the SAME module when a name is imported twice;
    //   - the module specifier must resolve to EXACTLY ONE project file (a Python module path is
    //     ambiguous when two roots hold the same package, and that declines);
    //   - the target file must declare the DECLARED name exactly ONCE, and that declaration must
    //     not be a class/object MEMBER (a member is not in lexical scope; `self.method` was already
    //     handled by the receiver guard above);
    //   - an own-file declaration already answered by GATE 1 (a local `def` shadows the import) and
    //     a parameter/shadowed binding already answered by GATE 2 stay answered as they are.
    if (index.languageByFile?.get(row.sourceFileId) === "python") {
      const pyDirect = bindings.filter((b) => b.local === leaf && b.kind !== "namespace" && b.kind !== "require")
      if (pyDirect.length > 0) {
        const pyModules = new Set(pyDirect.map((b) => b.module))
        if (pyModules.size === 1) {
          const pyFiles = bindingCandidateFiles(index, row.sourceFileId, [...pyModules][0])
          if (pyFiles && pyFiles.length === 1) {
            const pyTarget = pyFiles[0]!
            const pyWanted =
              pyDirect.find((b) => b.declared && b.declared !== "*")?.declared ?? leaf
            const pyHits = index.symbolsByFile.get(pyTarget)?.get(pyWanted) ?? []
            const pyScopeHits = pyHits.filter((id) => !index.memberSymbols?.has(id))
            if (pyScopeHits.length === 1) {
              out.push({
                id: row.id,
                symbolId: pyScopeHits[0]!,
                fileId: pyTarget,
                via: pyWanted === leaf ? "import-binding" : "import-alias",
              })
              seen.add(row.id)
              continue
            }
            // ── RE-EXPORT THROUGH A PYTHON PACKAGE `__init__.py` (R5, PY-R5-02) ──────────────
            //
            // `from pkg import thing` where `pkg/__init__.py` writes `from .impl import thing`
            // and `pkg/impl.py` declares it. The package file itself declares NOTHING (the symbol
            // lives in the submodule), so the declaration lookup above misses and the row stayed
            // unresolved while the importer's own binding named the exact module and item.
            //
            // The chain is followed through the `__init__` file's OWN import bindings — the SAME
            // evidence as the JS re-export clause route (`resolveThroughReexports` follows
            // `export { x } from './m'`), applied to Python's `from .m import x` which is written
            // in `brain_import`/`importsByFile`, not as an `exports` edge (Python has none).
            // Bounded by MAX_REEXPORT_DEPTH and cycle-guarded; a name declared MORE THAN ONCE in
            // a target file declines; a name not declared in any hop declines. The importer file
            // itself must be a package `__init__.py` (only a package re-exports a name this way).
            {
              const chain = pythonReexportChain(index, pyTarget, pyWanted, new Set())
              if (chain.length === 1) {
                out.push({
                  id: row.id,
                  symbolId: chain[0]!.symbolId,
                  fileId: chain[0]!.fileId,
                  via: "import-reexport",
                })
                seen.add(row.id)
                continue
              }
            }
          }
        }
      }
    }
    const direct = bindings.filter((b) => b.local === leaf && b.kind !== "namespace")
    if (direct.length === 0) continue
    const modules = new Set(direct.map((b) => b.module))
    if (modules.size !== 1) continue // two modules binding the same local name: refuse
    const files = bindingCandidateFiles(index, row.sourceFileId, [...modules][0])
    if (!files || files.length !== 1) continue
    const targetFile = files[0]
    // The DECLARED name when the import recorded one (an alias binds a different name),
    // otherwise the local name itself.
    const wanted = direct.find((b) => b.declared && b.declared !== "*")?.declared ?? leaf
    const hits = index.symbolsByFile.get(targetFile)?.get(wanted)
    if (hits && hits.length === 1 && exportSurfaceAllows(index, targetFile, wanted)) {
      out.push({
        id: row.id,
        symbolId: hits[0],
        fileId: targetFile,
        via: wanted === leaf ? "import-binding" : "import-alias",
      })
      seen.add(row.id)
      continue
    }
    // ── [TRAP 10] THE LOCAL EXPORT ALIAS ───────────────────────────────────────────────────
    // The module publishes the name under a different spelling than it declares: the surface
    // lists it (the import is legal), the declaration lookup misses (there is no symbol called
    // `wanted`), and without this the row stays detached. The alias map names the declaration.
    // The surface gate is asked of the PUBLISHED name — that is what a consumer may import —
    // and the symbol must then exist under the DECLARED spelling, so the two facts cannot be
    // satisfied by different names.
    const declared = declaredLocalName(index, targetFile, wanted)
    if (!hits && declared && exportSurfaceAllows(index, targetFile, wanted)) {
      const aliased = index.symbolsByFile.get(targetFile)?.get(declared)
      if (aliased && aliased.length === 1) {
        out.push({ id: row.id, symbolId: aliased[0], fileId: targetFile, via: "import-local-alias" })
        seen.add(row.id)
        continue
      }
    }
    // THE BARREL CASE: the module the import names does not declare the name, because it
    // publishes it through a re-export clause. The surface gate is still asked of the BARREL
    // (the import is only legal if the barrel exports the name), and the chain answers which
    // module actually declares it.
    if (!hits && exportSurfaceAllows(index, targetFile, wanted)) {
      const chain = resolveThroughReexports(index, targetFile, wanted)
      if (chain.length === 1) {
        out.push({ id: row.id, symbolId: chain[0].symbolId, fileId: chain[0].fileId, via: "import-reexport" })
        seen.add(row.id)
      }
    }
    // THE STAR BARREL, entered only when the clause route found nothing. The label is not a
    // guess: a file can publish a name by a recorded clause or by a redistribution, so a
    // resolution that no clause carries IS the star route.
    if (!hits && !publishedByNamedClause(index, targetFile, wanted) && (index.starsByFile.get(targetFile)?.length ?? 0) > 0) {
      const star = resolveThroughStarSources(index, targetFile, wanted)
      if (star.length === 1) {
        out.push({ id: row.id, symbolId: star[0].symbolId, fileId: star[0].fileId, via: "import-star" })
        seen.add(row.id)
      }
    }
    continue
  }
  return out
}

/**
 * The semantic gate: a name may only be joined when the target module's EXPORT SURFACE is
 * recorded and contains it. When the surface is not recorded at all the name is refused,
 * not guessed — the same rule `import-resolution.ts` applies, and for the same reason (a
 * confidently wrong attachment is worse than an unresolved one).
 */
function exportSurfaceAllows(index: BindingIndex, fileId: string, name: string): boolean {
  const surface = index.exportsByFile.get(fileId)
  return !!surface && surface.has(name)
}

/**
 * A member of an INLINE DEFAULT-EXPORT OBJECT LITERAL: `export default { alpha() {} }`.
 *
 * The analyzer emits the object-literal methods as member symbols of the declaring file with NO
 * owner, and the module's export surface records only the default binding — not the members of
 * the object. `obj.alpha()` through a default import is therefore proven exactly when the file
 * has a DEFAULT export AND `alpha` is a unique member-kind declaration in that file (a top-level
 * function is `function` kind and a class method carries its class as owner, so neither can be
 * mistaken for the object-literal member).
 */
function defaultObjectMemberAllows(index: BindingIndex, fileId: string, memberId: string): boolean {
  // NO SURFACE CHECK: the TypeScript analyzer does not emit an `exports` edge for an anonymous
  // default (`export default { alpha(){} }`) — the module's default binding is recorded on the
  // IMPORT side, which is what put us in this branch (the file's own clause says `default`).
  // The member must be an OBJECT-LITERAL member: a member kind with NO owner. A class method
  // carries its class as owner and is reached through the owner route, never here.
  return index.objectLiteralMembers?.has(memberId) ?? false
}

/**
 * The symbol that owns a member reached through a module's DEFAULT export when that default is a
 * class (`export default class Foo { m() {} }`) or an object whose members are owned by a class.
 *
 * Returns the unique member `leaf` owned by the module's default-exported class, or null. This is
 * deliberately narrow: only a single class-like symbol in the declaring module that is the
 * default export (a class named by the default declaration) is considered, so an ordinary class
 * that happens to share the module cannot satisfy it.
 */
function defaultExportMemberOwner(
  index: BindingIndex & { defaultExportSymbols?: Map<string, string[]> },
  fileId: string,
  leaf: string,
): { symbolId: string } | null {
  const defaults = index.defaultExportSymbols?.get(fileId)
  if (!defaults || defaults.length === 0) return null
  // The member map is not in BindingIndex; callers that did not supply it get no result.
  const m = (index as { memberSymbolsByOwner?: Map<string, Map<string, string[]>> }).memberSymbolsByOwner
  if (!m) return null
  const hits: string[] = []
  for (const cls of defaults) {
    for (const id of m.get(cls)?.get(leaf) ?? []) hits.push(id)
  }
  return hits.length === 1 ? { symbolId: hits[0]! } : null
}

/**
 * The LOCAL name a module declares for a name it PUBLISHES under another spelling.
 *
 * `export { var_builder as var }` means the file publishes `var` and declares `var_builder`. A
 * consumer importing `var` asks for a name that is legal to import and absent from the file's
 * declarations, so every lookup by the imported spelling misses. This returns the declared
 * spelling, or null when the published name is also the declared one (the ordinary case).
 */
function declaredLocalName(index: BindingIndex, fileId: string, publishedName: string): string | null {
  const byPub = index.localAliasesByFile?.get(fileId)
  if (!byPub) return null
  const declared = byPub.get(publishedName)
  return declared && declared !== publishedName ? declared : null
}

export interface MinimalDb {
  prepare(sql: string): { all(...params: any[]): any[]; get(...params: any[]): any; run(...params: any[]): any }
  run(sql: string, ...params: any[]): any
}

export interface BindingResolutionOutcome {
  scanned: number
  attached: number
  corrected: number
  /** Rows CLEARED because their name is a local binding of their own source symbol. */
  detached: number
  agreed: number
  byReason: Record<string, number>
  /**
   * WHICH INDEX DECIDED THIS RUN: `"prebuilt"` when the caller supplied one, `"internal"`
   * when this pass built its own.
   *
   * DECLARED IN THE RESULT, NOT ONLY IN THE LOG, because the two builds are not equivalent and
   * the difference is invisible in every other field. The internal build projects import clauses
   * from `brain_import.imported_as`, which is NULL on 100% of rows in every JavaScript store
   * measured (0 of 478, 0 of 1,621, 0 of 169), so its `importsByFile` is EMPTY and the attach
   * and correct routes cannot fire — the run reports agree/detach only and looks like a clean
   * project rather than a broken wire.
   */
  indexSource: "prebuilt" | "internal"
  /**
   * How many import bindings the deciding index actually held. ZERO IS THE NO-OP SIGNAL: a run
   * with `importsByFile 0` cannot attach anything, so `attached: 0` is a fact about the WIRE and
   * not about the project. Reported so a caller never has to infer it from a plausible-looking
   * all-zero counters line.
   */
  importBindings: number
}

/**
 * Attach and correct edges by the importing file's own import graph. Safe to call when
 * there is nothing to do; never throws into the caller.
 *
 * `opts.onlySourceFileIds` scopes the rows this call ACTS on to those whose SOURCE
 * (or, for a file-level `exports` row, whose exporting) file is one of these — the
 * bounded incremental pass's spelling of ownership, because it knows the files it
 * re-stored and not the row ids the store created. The reads stay project-wide
 * either way: every decision below is a function of the complete tables (the
 * importing file's own import statements, the exported surface of the module it
 * names), so restricting the writes is what keeps the bounded contract without
 * changing an answer. A row with no determinable own file is not kept under a
 * scope — the caller would be writing a row it cannot prove it owns.
 *
 * WHY THE BOUNDED PATH NEEDS THE WHOLE PASS, not just its detach rule: the name
 * strategies bind by a name that is UNIQUE project-wide, which includes a name the
 * row's OWN file binds locally (a parameter of the row's own source symbol, a local
 * `const`) — and this pass is what CLEARS those (`shadowed-local-binding`, GATE 2
 * of the planner), plus the only route that attaches a row through a recorded
 * import clause when the bare name is ambiguous. MEASURED by
 * `script/m14/verify-store-path-parity.ts` on the 250-file draw: with the name and
 * `module:item` half of the bounded resolution but without this call, the parity
 * gate reads **118 rows the full pass left NULL and the re-index bound**, every one
 * of them a `uses` row whose requested name is a parameter of its own source
 * symbol (`count` in `create_sbench_test(label, count, num_sources, fn)`); with it,
 * 0 rows differ.
 */
export function resolveImportBoundTargets(
  db: MinimalDb,
  projectId: string,
  opts: {
    onlySourceFileIds?: string[]
    /** Restrict the rows this call may WRITE to those whose source file has one of these
     *  languages (case-insensitive). Omitted = every language, which is the historical
     *  behaviour; the pipeline passes the JavaScript/TypeScript set so the pass cannot move
     *  another lane's rows. */
    languages?: readonly string[]
    /**
     * AN INDEX THE CALLER ALREADY BUILT, from `buildBindingIndex`.
     *
     * WHY THIS EXISTS, and why it is the parameter rather than an internal fallback: this pass
     * used to build its own index from `brain_import.imported_as`, and that column is NULL on
     * every row in the JavaScript stores measured — so the pass was not merely unreachable, it
     * could not have worked had it been called. Accepting the index makes the dependency
     * EXPLICIT and gives one construction instead of two that can drift (the "same name,
     * different question" failure that has cost this fleet repeatedly).
     *
     * SUPPLYING IT IS THE SUPPORTED WIRE. Omitting it keeps the historical internal build for
     * callers that have no store projection, but that build is DECLARED (`indexSource:
     * "internal"`) so a caller can see which one decided.
     */
    index?: BindingIndex
  } = {},
): BindingResolutionOutcome {
  const byReason: Record<string, number> = {}
  const out: BindingResolutionOutcome = {
    scanned: 0, attached: 0, corrected: 0, detached: 0, agreed: 0, byReason,
    indexSource: opts.index ? "prebuilt" : "internal",
    importBindings: opts.index ? opts.index.importsByFile.size : 0,
  }
  const bump = (k: string) => { byReason[k] = (byReason[k] ?? 0) + 1 }
  try {
    const files = db.prepare(
      "SELECT id AS fileId, relative_path AS relativePath, language FROM brain_file WHERE project_id = ?",
    ).all(projectId) as any[]
    const symbols = db.prepare(
      "SELECT id AS symbolId, file_id AS fileId, name AS name FROM brain_symbol WHERE project_id = ?",
    ).all(projectId) as any[]
    const importRows = db.prepare(
      `SELECT file_id AS fileId, import_path AS importPath, imported_name AS importedName,
              imported_as AS importedAs, import_type AS importType
         FROM brain_import WHERE project_id = ?`,
    ).all(projectId) as any[]
    // The DECLARED name of an aliased import lives on the `imports` EDGE (the record's
    // target spells the local name), so the surface is read here rather than guessed. The
    // SAME rows carry the re-export clauses (`metadata.isReExport`), which is the evidence
    // the chain route follows — one query, because they are one channel.
    const importEdges = db.prepare(
      `SELECT source_external AS src, target_external AS tgt, metadata AS md
         FROM brain_relationship
        WHERE project_id = ? AND relationship_type = 'imports' AND target_external IS NOT NULL`,
    ).all(projectId) as any[]
    // The EXPORTING file is named by the edge's own `source_external` spelling, NOT by
    // wherever the name pass happened to attach its target. Keying the surface by the
    // target symbol's file is what let a wrong attachment corrupt it: on the gated fixture
    // `lib/parse.js` exports `parse` while `lib/decoy.js` declares the same name, and the
    // name pass attached BOTH export rows to the DECOY — so `lib/parse.js`'s surface held
    // `helper` only, and every resolver consulting it was told the module does not export
    // the very symbol it does. The spelling is exact (path branch) or a unique basename.
    const exportEdges = db.prepare(
      `SELECT source_external AS src, target_external AS tgt, target_symbol_id AS sym,
              tf.relative_path AS symFile
         FROM brain_relationship r
         LEFT JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         LEFT JOIN brain_file tf ON tf.id = ts.file_id
        WHERE r.project_id = ? AND r.relationship_type = 'exports'
          AND r.target_external IS NOT NULL`,
    ).all(projectId) as any[]
    // `exports` rows are included because their SOURCE is the module, not a symbol: with no
    // source symbol there is no own-file evidence, so the name strategies resolve them by
    // name like a call — and can pick another file's symbol. `sfx` recovers the exporting
    // file from `source_external` so the own-file rule can answer for them.
    const allRows = db.prepare(
      `SELECT r.id AS id, r.relationship_type AS type, r.target_external AS target_external,
              r.target_symbol_id AS currentTarget, r.metadata AS md,
              COALESCE(sf.id, sfx.id, sfx2.id) AS sourceFileId, ss.parameters AS sourceParams
         FROM brain_relationship r
         LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         LEFT JOIN brain_file sf ON sf.id = ss.file_id
         LEFT JOIN brain_file sfx ON sfx.id = (
               SELECT id FROM brain_file WHERE relative_path = r.source_external LIMIT 1
             )
         -- FILE-LEVEL ROW ANCHOR: a row whose source is a FILE (not a symbol) carries its own
         -- file in the id — \`:rel:file:<path>:<name>:<type>:<line>\` — and its \`source_external\`
         -- holds the module name (JS: \`main\`, not \`main.js\`), so neither \`sf\` nor \`sfx\` answers.
         -- Without this join EVERY module-level JS call row (source_symbol_id NULL) reached
         -- \`planBindingResolutions\` with \`sourceFileId = null\` and was skipped before any
         -- import route could run — so \`Def()\` (default import) and \`u()\` (aliased named import)
         -- at top level stayed unresolved while the same call inside a function resolved.
         LEFT JOIN brain_file sfx2 ON sfx2.id = CASE
               WHEN instr(r.id, ':rel:file:') > 0 THEN (
                 SELECT id FROM brain_file
                  WHERE relative_path =
                    substr(r.id, instr(r.id, ':rel:file:') + length(':rel:file:'),
                           instr(substr(r.id, instr(r.id, ':rel:file:') + length(':rel:file:')), ':') - 1)
                  LIMIT 1)
               END
        WHERE r.project_id = ?
          AND r.target_external IS NOT NULL
          -- PYTHON module:item import targets (R6, PY-R6-01): an imports row whose target
          -- is pkg:item carries the item half in target_external (pkg:thing), so the colon
          -- exclusion kept it OUT of the planner - and the i13-ranked name pass then bound
          -- it to a decoy when the package __init__ re-exports the item. Only imports rows are
          -- admitted with a colon; every other kind keeps the bare-name precondition.
          AND (instr(r.target_external, ':') = 0 OR r.relationship_type = 'imports')
          -- A DOTTED target is admitted for the member-reference types so the import-bound
          -- receiver route can resolve it (JA-067): "extends ns.Base" / JSX member tags were
          -- otherwise only ever leaf-bound by the name passes. The JS-side filter below keeps
          -- ONLY dotted rows whose first segment is an import binding of the row's own file,
          -- so every other lane's qualified path is unchanged.
          -- A Python module:item target ALSO has a dotted module prefix (requests.compat:Morsel),
          -- so a colon-bearing imports row is admitted regardless of its dots (PY-R6-01).
          AND (instr(r.target_external, '.') = 0
               OR r.relationship_type IN ('extends','renders','calls','uses','instantiates','references','decorates','mixes_in')
               OR (r.relationship_type = 'imports' AND instr(r.target_external, ':') > 0))
          AND r.relationship_type IN ('calls','uses','instantiates','references','extends','exports','renders','imports','decorates','mixes_in')`,
    ).all(projectId) as any[]
    // The SCOPE, applied to the rows this call may write. Everything the decision
    // reads (the file table, the symbol table, the import records, the edges that
    // carry the declared names) is already complete above, so a scoped call makes
    // the same decision the full pass makes and only touches the rows it owns.
    const inScope = opts.onlySourceFileIds && opts.onlySourceFileIds.length > 0
      ? new Set(opts.onlySourceFileIds.map(String))
      : null
    let rows = inScope
      ? allRows.filter((r: any) => r.sourceFileId && inScope.has(String(r.sourceFileId)))
      : allRows
    if (opts.languages && opts.languages.length > 0) {
      const allowed = new Set(opts.languages.map((l) => l.toLowerCase()))
      const langByFile = new Map<string, string>()
      for (const f of files) langByFile.set(String(f.fileId), String((f as any).language ?? "").toLowerCase())
      rows = rows.filter((r: any) => r.sourceFileId && allowed.has(langByFile.get(String(r.sourceFileId)) ?? ""))
    }

    // THE DECIDING INDEX. A caller-supplied one is used AS IS — this pass does not merge or
    // patch it, because a partial overlay would give two constructions that can drift, which is
    // the failure this parameter exists to remove. When none is supplied the historical internal
    // build runs below and `indexSource` says so.
    const index: BindingIndex = opts.index ?? {
      filePath: new Map(), fileIdByPath: new Map(), symbolsByFile: new Map(),
      symbolFile: new Map(), importsByFile: new Map(), exportsByFile: new Map(),
      reexportsByFile: new Map(), starsByFile: new Map(),
    }
    const usingPrebuilt = opts.index !== undefined
    if (usingPrebuilt) {
      // The internal arms below populate `index` from the store queries; with a prebuilt index
      // they must not run, or they would OVERWRITE the caller's maps with the brain_import
      // projection this parameter exists to replace. `importBindings` is already reported from
      // the prebuilt map, so nothing here needs to re-count it.
      out.importBindings = index.importsByFile.size
    }
    // EVERY POPULATION ARM BELOW IS GATED ON `!usingPrebuilt`. Ungated, these loops CLEAR-by-
    // overwrite nothing but ADD to the caller's maps from the very brain_import projection the
    // prebuilt index replaces, so a prebuilt run would silently regain the dead `importsByFile`
    // and the two constructions WOULD drift — the exact failure this parameter removes. The gate
    // is one condition per arm rather than one big `if` so each arm stays independently readable.
    if (!usingPrebuilt) for (const f of files) {
      index.filePath.set(String(f.fileId), String(f.relativePath))
      index.fileIdByPath.set(String(f.relativePath), String(f.fileId))
    }
    if (!usingPrebuilt) for (const s of symbols) {
      const fileId = String(s.fileId)
      index.symbolFile.set(String(s.symbolId), fileId)
      let byName = index.symbolsByFile.get(fileId)
      if (!byName) { byName = new Map(); index.symbolsByFile.set(fileId, byName) }
      const arr = byName.get(String(s.name)) ?? []
      arr.push(String(s.symbolId))
      byName.set(String(s.name), arr)
    }
    // Declared names for aliased imports, keyed by (source spelling, module, local name).
    // RE-EXPORT clauses are split out here as well: for one of those the edge target spells
    // the name the SOURCE module declares (`export { a as b } from './m'` writes `./m:a`)
    // and `metadata.exportedAs` spells the name THIS file publishes it under, so the chain is
    // filed by what a consumer asks for and remembers what to ask the next module for. A
    // clause with no `exportedAs` publishes the same name it consumes (`export { pop } from
    // './context.js'`), which is the common case in the corpus.
    const declaredFor = new Map<string, string>()
    if (!usingPrebuilt) for (const e of importEdges) {
      const t = String(e.tgt)
      const colon = t.lastIndexOf(":")
      if (colon <= 0) continue
      const module = t.slice(0, colon)
      const local = t.slice(colon + 1)
      let md: any = null
      try { md = JSON.parse(e.md ?? "{}") } catch { md = null }
      // THE STAR CLAUSE, filed by STATEMENT rather than by name (`local === "*"`): a bare
      // `export *` writes no member. This branch sits BEFORE the `*` guard below, and that
      // placement is the fix for a measured miss: the guard skipped every `*` target, so a
      // bare star was filed nowhere and the route it feeds could never fire (the first run
      // of the star gate read `attached 0` and left both rows detached, which is how the
      // ordering was found). `starForm` is the discriminator the analyzer publishes, and it
      // exists because the two star forms were byte-identical records — `export * as ns from
      // './m'` binds ONE name and redistributes NOTHING, so filing it here would let the pass
      // invent, for a consumer of that file, every member of `./m` that the language does not
      // export. A row written before the field existed has no `starForm`, and the historical
      // `starForm: "all"` is REQUIRED, and that is a deliberate tightening rather than an
      // omission: the field IS the evidence that separates a redistribution from a
      // namespace binding, and the two were indistinguishable in every record written
      // before it existed — so an old row is EXACTLY the row a guess would be wrong about
      // (the gate's B17 measures the invented edge that guess produces). A record without
      // the field is therefore not followed, which is also what every other lane needs: the
      // resolver indexes only `imports` edges, and no other analyzer publishes `isReExport`
      // on one — haskell's `isReExport` rides an `exports` edge and nim's key is
      // `nimReExport` — so this branch cannot be reached by a language that has not stated
      // the distinction.
      if (md?.isReExport === true && local === "*" && md?.starForm === "all") {
        const fileId = e.src ? index.fileIdByPath.get(String(e.src)) : undefined
        if (fileId) {
          const arr = index.starsByFile.get(fileId) ?? []
          arr.push(module)
          index.starsByFile.set(fileId, arr)
        }
        continue
      }
      if (!local || local === "*") continue
      const declared = String(md?.declaredName ?? "")
      if (md?.isReExport === true) {
        const fileId = e.src ? index.fileIdByPath.get(String(e.src)) : undefined
        if (!fileId) continue
        const exportedAs = String(md.exportedAs ?? local)
        if (!exportedAs || exportedAs === "*") continue
        let byName = index.reexportsByFile.get(fileId)
        if (!byName) { byName = new Map(); index.reexportsByFile.set(fileId, byName) }
        const arr = byName.get(exportedAs) ?? []
        arr.push({ module, declared: declared && declared !== "*" ? declared : local })
        byName.set(exportedAs, arr)
        continue
      }
      if (declared && declared !== "*") declaredFor.set(`${module}\u0000${local}`, declared)
    }
    // TRAP: this arm is the DEAD ONE. It gates on `brain_import.imported_as`, which is NULL on
    // 100% of rows in every JavaScript store measured, so it contributes nothing — which is why
    // the prebuilt parameter exists. It stays gated off in prebuilt mode rather than deleted, so
    // the historical internal path is still readable and a caller with no projection still runs.
    if (!usingPrebuilt) for (const i of importRows) {
      const fileId = String(i.fileId)
      const module = String(i.importPath ?? "")
      // ONLY a record that carries a LOCAL BINDING is usable here. A lane that stores its
      // module in `imported_name` and nothing in `imported_as` has not told us which name
      // its file writes, and guessing from the module string would attach nothing (or, on
      // a module whose basename matches a symbol, the wrong thing).
      const local = i.importedAs ? String(i.importedAs) : ""
      if (!module || !local) continue
      const arr = index.importsByFile.get(fileId) ?? []
      arr.push({
        module,
        local,
        declared: declaredFor.get(`${module}\u0000${local}`) ?? local,
        kind: String(i.importType ?? ""),
      })
      index.importsByFile.set(fileId, arr)
    }
    // Path spelling first (exact), then the target symbol's file as a fallback for a lane
    // that names no file. A path spelling also places a RE-EXPORT correctly: the module
    // that re-exports a name is the module whose surface contains it.
    if (!usingPrebuilt) for (const e of exportEdges) {
      const spelled = e.src ? index.fileIdByPath.get(String(e.src)) : undefined
      const fileId = spelled ?? (e.sym ? index.symbolFile.get(String(e.sym)) : undefined)
      if (!fileId) continue
      const set = index.exportsByFile.get(fileId) ?? new Set<string>()
      const t = String(e.tgt)
      const colon = t.lastIndexOf(":")
      set.add(colon >= 0 ? t.slice(colon + 1) : t)
      index.exportsByFile.set(fileId, set)
    }

    out.scanned = rows.length
    if (rows.length === 0) return out

    // ── THE NO-OP GATE ──────────────────────────────────────────────────────────────────────
    //
    // An index with NO import bindings cannot attach or correct anything: `planBindingResolutions`
    // refuses every row for want of import evidence, and the run returns all-zeros that read
    // exactly like a project with nothing to fix. That is how this pass spent months looking
    // healthy while being unable to work.
    //
    // So the condition is RECORDED, by reason, rather than inferred later from a plausible zero.
    // It is not an error: a project genuinely without imports is a legal answer, and the internal
    // build legitimately yields zero here. What must never happen is `attached: 0` being read as
    // evidence when the index could not have attached anything.
    out.importBindings = index.importsByFile.size
    if (out.importBindings === 0) {
      byReason["no-op-empty-import-index"] = rows.length
    }

    // ── DOTTED ROWS ARE ADMITTED ONLY WHEN THE RECEIVER IS AN IMPORT BINDING (JA-067) ───────
    // The planner route handles a dotted target whose first segment is a namespace / default /
    // require binding of the row's own file. Everything else keeps the historical behaviour
    // (skipped by the planner, left to the name strategies).
    rows = rows.filter((r: any) => {
      const te = String(r.target_external ?? "")
      // `mixes_in` is admitted ONLY as a dotted target through an import-bound receiver (JA-067
      // extension): a BARE mixes_in row is left to the name strategies exactly as before, so
      // other lanes' mixing rows keep their current behaviour.
      if (r.type === "mixes_in" && !te.includes(".")) return false
      if (!te.includes(".")) return true
      const dot = te.indexOf(".")
      const recv = te.slice(0, dot)
      if (recv.length === 0 || dot === te.length - 1) return false
      const bindings = index.importsByFile.get(String(r.sourceFileId ?? "")) ?? []
      return bindings.some((b) => b.local === recv && (b.kind === "namespace" || b.kind === "default" || b.kind === "require" || b.kind === "named"))
    })

    const planned = planBindingResolutions(rows.map((r: any) => ({
      id: String(r.id),
      type: String(r.type),
      target_external: String(r.target_external),
      currentTarget: r.currentTarget ? String(r.currentTarget) : null,
      sourceFileId: r.sourceFileId ? String(r.sourceFileId) : null,
      sourceParams: r.sourceParams ?? null,
      calleeExpression: (() => {
        try {
          const md = JSON.parse(r.md ?? "{}")
          const callee = String(md?.calleeExpression ?? "")
          if (callee) return callee
          // A `uses` MEMBER READ records the receiver CHAIN (`receiverPath`, wave-5) instead of a
          // callee: `ns.value` -> receiverPath "ns", `ns.obj.alpha` -> "ns.obj". A synthetic
          // `receiver.leaf` callee lets the existing namespace / default / require routes resolve
          // it exactly as a member CALL, and the planner's `if (receiver) continue` guard still
          // refuses a bare-name guess for a non-import receiver. (wave-5, 2027-01-01)
          const rp = String(md?.receiverPath ?? "")
          return rp ? `${rp}.${String(r.target_external ?? "")}` : null
        } catch { return null }
      })(),
      localName: (() => {
        try { return String(JSON.parse(r.md ?? "{}")?.localName ?? "") || null } catch { return null }
      })(),
      module: (() => {
        try { return String(JSON.parse(r.md ?? "{}")?.module ?? "") || null } catch { return null }
      })(),
      qualified: (() => {
        try { return String(JSON.parse(r.md ?? "{}")?.qualified ?? "") || null } catch { return null }
      })(),
    })), index)

    const update = db.prepare(
      `UPDATE brain_relationship
          SET target_symbol_id = ?,
              is_cross_file = CASE WHEN ? <> (
                    SELECT file_id FROM brain_symbol WHERE id = ? LIMIT 1
                  ) THEN 1 ELSE 0 END,
              metadata = json_set(
                json_remove(COALESCE(metadata, '{}'), '$.bindingPolicy', '$.reasonCode'),
                '$.bindingBasis', ?,
                '$.bindingEvidence', 'the rows own file imports the target module and the target is the name that clause binds (or the member of the module default/namespace it binds)')
        WHERE id = ? AND project_id = ?`,
    )
    const detach = db.prepare(
      `UPDATE brain_relationship
          SET target_symbol_id = NULL, is_cross_file = 0,
              metadata = json_remove(COALESCE(metadata, '{}'), '$.bindingBasis', '$.bindingEvidence')
        WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
    )
    // A DOTTED DETACH NAMES ITS CAUSE (`refused-` family, so the census classifies it by-design;
    // `resolveDottedTargets` at [8/10] reads it and refuses to re-bind the row). Kept separate
    // from the historical shadow detach above so that path stays byte-identical. (JA-067)
    // No `target_symbol_id IS NOT NULL` guard: the POLICY must be written even for a row the
    // name passes never bound, or the later dotted pass (`resolveDottedTargets`, [8/10]) sees an
    // unresolved dotted target with no policy and binds its leaf by suffix/name — the very
    // wrong edge this route exists to prevent.
    const detachDotted = db.prepare(
      `UPDATE brain_relationship
          SET target_symbol_id = NULL, is_cross_file = 0,
              metadata = json_set(
                json_remove(COALESCE(metadata, '{}'), '$.bindingBasis', '$.bindingEvidence'),
                '$.bindingPolicy', 'refused-dotted-receiver-not-exported')
        WHERE id = ? AND project_id = ?`,
    )
    const plannedIds = new Set(planned.map((p) => p.id))
    // id -> the target as it stood, so classifying a plan as ATTACH or CORRECT is a map
    // lookup rather than a scan per row (the scan made the pass O(rows x planned)).
    const currentById = new Map<string, string | null>()
    for (const r of rows) currentById.set(String(r.id), r.currentTarget ? String(r.currentTarget) : null)
    for (const p of planned) {
      const stood = currentById.get(p.id)
      // A DETACH is only meaningful for a row that carries a target: the guard is in the
      // statement, so a row that was already unresolved counts as AGREED rather than as a
      // change the pass did not make.
      if (p.symbolId === null) {
        const isDotted = p.via === "dotted-receiver-not-exported"
        if (!stood && !isDotted) { out.agreed++; continue }
        try {
          const r = (isDotted ? detachDotted : detach).run(p.id, projectId)
          if (stood && (typeof r?.changes === "number" ? r.changes > 0 : true)) out.detached++
        } catch { /* one bad row must not abandon the pass */ }
        continue
      }
      // A planned row that already carried the right target is AGREED, not corrected: a
      // count that lumps "re-set to the same value" into corrections overstates the fix.
      if (stood === p.symbolId) { out.agreed++; continue }
      try {
        update.run(p.symbolId, p.fileId, p.symbolId, p.via, p.id, projectId)
        if (stood) out.corrected++
        else out.attached++
      } catch { /* one bad row must not abandon the pass */ }
    }
    for (const r of rows) {
      const id = String(r.id)
      if (plannedIds.has(id)) continue
      // An unplanned EXPORT row is a different fact from an unplanned call: the file does
      // not declare that name (a re-export, or a name the name pass invented), so it is
      // reported under its own reason rather than as a missing import binding.
      if (String(r.type) === "exports") { bump("exports-not-locally-declared"); continue }
      if (r.currentTarget) out.agreed++
      else bump("no-import-evidence")
    }
    return out
  } catch {
    // A project with no import table, or a store that has not been migrated, must not
    // fail an index run over a relationship class that is a bonus.
    return out
  }
}
