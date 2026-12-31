// M60 / review JD2 — resolution of the `<module>:<item>` import target form.
//
// The problem this exists to solve, measured end to end on a 2-file project
// (imported with the production entry, then read out of brain.db):
//
//   relationship_type='imports'   target_external      target_symbol_id
//   ./widget.js:Widget   (default import)   UNRESOLVED
//   ./widget.js:render   (aliased  {draw as render})  UNRESOLVED
//   ./util.js:helper     (named, unaliased)          UNRESOLVED
//   ./util.js:*          (namespace)                 UNRESOLVED
//
// while `exports` edges (a BARE name) and cross-file `calls` / `instantiates`
// all resolved. The difference is the `path:item` form itself: the three
// strategies in `resolveRelationships` match a bare `name`, a `qualified_name`
// (`Owner.member`), or — for a dotted target — everything after the first `.`.
// `./util.js:helper` satisfies none of them, and `./util.js:helper` is a
// perfectly ordinary internal import. So 100% of `imports` edges in every
// lane that emits this form were permanently unresolved.
//
// WHAT THIS DOES NOT FIX, deliberately:
//
//   - `import * as ns from "./m"`  -> `./m:*`.  A namespace has no single
//     target symbol, so the row stays unresolved. Resolving it would invent a
//     node.
//   - `import { a as b } from "./m"` -> `./m:b`.  The edge names the LOCAL
//     binding while the target symbol carries the declared name `a`. No
//     resolver can fix a wrong name; that is the analyzer's convention
//     question (JD2b), and two fixtures deliberately pin the local-name
//     convention. Left alone rather than papered over.
//   - an ambiguous specifier (`./util` resolving to ten different `util.js`).
//     Left unresolved, because guessing would attach the edge to a file the
//     import does not name. The file-dependency engine's basename fallback
//     remains the documented approximation for that case.
//
// So the honest win is the shape that IS well-defined: a named, unaliased
// import of an internal module, to a unique target file, where the item names
// exactly one symbol there.

import { applyPathAlias, applyPathAliasCandidates, type PathAliasRule } from "./path-aliases"
import { loadWorkspacePackages } from "./workspace-packages"
import { applyClojureQualifiedExactBindings } from "./clojure-qualified-binding"
import { sourceFileIdSql } from "../brain/cross-file"
import { jsRowSourceFile } from "./js-same-file-preference"
export interface ImportTargetRow {
  /** brain_relationship.id — the row to update. */
  id: string
  /** `<module>:<item>` as the analyzer wrote it. */
  target_external: string
  /**
   * The importing file, when the lane spells it as a PATH.
   *
   * The doc here used to read "a module basename for import edges", and the
   * planner's ambiguity refusal was built on it — see the measurement in
   * `planImportResolutions`. Every lane that stamps `metadata.fileLevel`
   * (c, cpp, graphql, kotlin, nim, objc, php, scala, swift, zig, and
   * javascript since the file-level wave) has the store rewrite
   * `source_external` to the project-relative path, so for those lanes the
   * importing file IS in the row and a specifier can be resolved from its
   * directory. Lanes that still spell a basename are unchanged: the planner
   * falls through to the basename-keyed strategies exactly as before.
   */
  source_external: string | null
  /**
   * The name the MODULE DECLARES, when the analyzer recorded it (M60 / JD2b:
   * `declaredName` + `declaredKind` on the relationship's metadata). Present for
   * ESM import edges and absent for lanes that do not record it, in which case
   * the planner falls back to the item spelled in the target.
   */
  metadata?: { declaredName?: string; declaredKind?: string } | null
  /**
   * `brain_relationship.target_symbol_id` as stored — read only by
   * `settleImportTargets`, which re-decides rows that already carry one and so
   * needs to know whether a target is already the settled answer (idempotence)
   * and whether a settled NULL has a target to remove.
   */
  currentTarget?: string | null
  /**
   * The file the row's SOURCE symbol lives in — the second route to the row's
   * own file, for a lane whose `source_external` is not a path this project
   * contains. Settlement only; the planner reads `source_external`.
   */
  sourceFileId?: string | null
}

export interface ImportResolutionIndex {
  /** tsconfig/jsconfig `compilerOptions.paths`, resolved against baseUrl. Without
   *  these, `@/*` imports (the Next.js/Vite/CRA default) resolve to nothing. */
  aliases?: PathAliasRule[]
  /** import specifier -> the file ids it resolves to, built file-aware from brain_import. */
  pathTargets: Map<string, Set<string>>
  /** file id -> relative_path */
  filePath: Map<string, string>
  /**
   * file id -> the language the file was stored as.
   *
   * Exists because ONE import rule is language-dependent and must be scoped, not global:
   * Python has no export list. A module's members ARE its surface (`from pygments.token
   * import Name` works when `token.py` defines `Name` at module or class level), so
   * requiring an `exports` row refuses nearly every real python import - measured on the
   * python lane's store: 4,234 unresolved `imports`, 2,228 of them naming a symbol that
   * IS declared in the module file the specifier names.
   *
   * Widening the export gate globally would let a javascript import join a name a module
   * never exported, which is the wrong-binding class this gate exists to prevent. The
   * relaxation is therefore keyed on the target file's language.
   */
  languageByFile: Map<string, string>
  /**
   * relative_path -> file id, the inverse of `filePath`.
   *
   * Exists for the importer-relative half of the planner: a row whose
   * `source_external` is a path can be resolved from THAT file's directory —
   * an exact answer — instead of the project-wide tail match, whose own
   * comment records it as the approximation it is.
   */
  fileIdByPath: Map<string, string>
  /**
   * file id -> the names the file EXPORTS.
   *
   * This is the gate that makes a resolution trustworthy, and it was added after
   * the first end-to-end run produced a confidently WRONG edge: `import { draw
   * as render }` emits the target `./widget.js:render` (the LOCAL binding), and
   * that file happens to contain an unrelated METHOD named `render`, so a
   * name-only match attached the import to `Widget.render` instead of the
   * function `draw`. An unresolved edge is honest — "we cannot tell". An edge
   * resolved to the wrong symbol is a confident lie that bb_graph, bb_impact
   * and hover will all repeat. So a target must be in the importing module's
   * EXPORT SURFACE before it may be joined, which is also the semantically
   * correct condition: an import can only name something the module exports.
   * When a file's export surface cannot be established, nothing in it resolves.
   */
  exportsByFile: Map<string, Set<string>>
  /**
   * file id -> the symbol id of its DEFAULT export, when it has one.
   *
   * `export default class X {}` publishes a SYMBOL named `X`, not `default`, so
   * a default import (`import Def from "./m"`, whose edge spells the local
   * binding `Def`) can only be resolved through the default-export FLAG on the
   * export edge. That is the same reason the export side emits a literal
   * "default" sentinel for the anonymous case.
   */
  defaultExportByFile: Map<string, string>
  /** file id -> symbol name -> symbol ids */
  symbolsByFile: Map<string, Map<string, string[]>>
  /**
   * file id -> the ids of the file's own file-dependency symbol(s), i.e. its `module` declaration.
   *
   * Exists because a FILE-DEPENDENCY import (a lane that emits `imports <file> -> <specifier>` with no
   * colon, such as solidity) names a FILE and not a declaration, so the only honest target is that
   * file's module symbol. This is keyed by SYMBOL TYPE, never by name: the module symbol is named
   * after the file (`Math.sol`), so a name lookup for "module" binds nothing — measured on the
   * OpenZeppelin store, 900 rows reached that branch and 0 bound.
   */
  fileDependencySymbols?: Map<string, string[]>
  /** file relative_path basename (no extension) -> file ids */
  fileByTail: Map<string, string[]>
  /**
   * The project's OWN workspace members — package name -> project-relative directory.
   *
   * Empty when the project declares no workspaces (`package.json#workspaces`,
   * `pnpm-workspace.yaml`), which is the safe direction: no declaration means no specifier is
   * claimed as internal by this route.
   *
   * WHY THIS EXISTS. A monorepo imports its own packages BY NAME — `scheduler`,
   * `react-dom/server`, `shared/ReactFeatureFlags` — and that is INTERNAL resolution through the
   * workspace declaration, not an npm dependency. Without this map the specifier falls through to
   * "package scope" or stays unresolved depending on the gate. MEASURED on the React store
   * (310,353 js-family edges): of 6,368 colon-form unresolved `imports`, **4,420 name a workspace
   * member** against **58** naming a genuinely external package — the population had been read as
   * declared externality and was wrong by a factor of 80.
   */
  workspacePackages?: ReadonlyMap<string, string>
}

export interface ImportResolution {
  id: string
  symbolId: string
  fileId: string
  /** Why it resolved — recorded so a reader can audit the decision, not just trust it. */
  via: "unique-file+unique-symbol" | "unique-file+qualified-leaf" | "default-export-of-target" | "importer-relative-unique-file" | "analyzer-claimed-project-file" | "workspace-package" | "python-namespace-module"
}

const PROBE_SUFFIXES = [
  "", ".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx", ".mts", ".cts", ".vue", ".svelte", ".json",
  // PYTHON. `pygments.token` must probe `pygments/token.py`; without these the dotted rewrite
  // above produces a base that exists only with a `.py` suffix and still finds nothing.
  ".py", ".pyi",
]
// `"index.js", "index.mjs", ".cjs", …` — the third entry was a copy-paste slip
// that dropped the `index` prefix, so `./bar` probed for `src/bar/.cjs`, a
// dotfile that essentially never exists. Every CommonJS directory import
// (`./bar` where bar/ holds index.cjs) therefore failed to resolve.
const INDEX_BASENAMES = ["index.js", "index.mjs", "index.cjs", "index.ts", "index.tsx", "index.jsx"]

/** Join a specifier onto an importer's directory and normalise `.` / `..`. */
/**
 * Translate a PYTHON relative specifier into the path form `resolveSpecifierPath` understands.
 *
 * Python counts leading dots, then the REST is a dotted module path:
 *   `.color`        -> `./color`      (1 dot = this package, 0 parent steps)
 *   `..config`      -> `../config`    (2 dots = 1 parent step)
 *   `...a.b`        -> `../../a/b`    (3 dots = 2 parent steps)
 *
 * The N-1 rule is python's, and it is why `.color` is a SIBLING of the importer, not a child.
 *
 * UNDERFLOW IS NOT THIS FUNCTION'S JOB AND MUST NOT BE MADE ONE. It returns a specifier, not a
 * file; `resolveSpecifierPath` already refuses a climb above the project root and that refusal is
 * preserved untouched - its comment records the false edge it was written to prevent. Verified on
 * all four python corpora: 0 rows climb out.
 *
 * WHY THIS EXISTS. Python spells a relative import `.color`, and `resolveSpecifierPath` only takes
 * the relative branch for `./` and `../`, so every python relative import fell through to the
 * project-wide tail match and could bind an unrelated file with the same stem. Probed against the
 * live function before writing: resolveSpecifierPath("rich/ansi.py", ".color") === null while
 * ("./color") === "rich/color".
 */
export function pythonSpecifierToPath(spec: string): string | null {
  if (!spec.startsWith(".")) return null
  const n = spec.length - spec.replace(/^\.+/, "").length
  const rest = spec.slice(n)
  const up = "../".repeat(Math.max(0, n - 1))
  const tail = rest.replace(/\./g, "/")
  return up.length > 0 ? up + tail : "./" + tail
}

export function resolveSpecifierPath(
  importerRelPath: string,
  specifier: string,
  aliases: readonly PathAliasRule[] = [],
  workspacePackages: ReadonlyMap<string, string> = new Map(),
): string | null {
  if (!specifier) return null
  // ── THE PROJECT'S OWN WORKSPACE MEMBERS, BEFORE "PACKAGE SCOPE" ──────────────────────────
  //
  // A monorepo imports its own packages BY NAME. `scheduler` and `react-dom/server` are INTERNAL
  // files (`packages/scheduler`, `packages/react-dom/server`) resolved through the workspace
  // declaration — but this function's last branch reads a bare specifier as an npm package and
  // returns null, so every one of them was refused as external.
  //
  // DECIDED BEFORE THE ALIAS AND RELATIVE BRANCHES because a member name is a project-root key,
  // exactly like a tsconfig alias, and cannot be a relative path (the guard rejects `.`-prefixed
  // specifiers).
  //
  // The member set comes from the project's OWN declaration (see `workspace-packages.ts`) and the
  // caller passes `[]` when the project declares none — so this route is INERT on a single-package
  // repo and cannot claim a dependency (`webpack`, `eslint`) as internal. That is the whole
  // reason it is keyed on the declaration and not on a package list.
  if (workspacePackages.size > 0 && !specifier.startsWith(".") && !specifier.startsWith("/")) {
    const spec = specifier.replace(/^node:/, "")
    // Longest match wins so `react-dom` is not shadowed by a member literally named `react`.
    let bestName = ""
    for (const name of workspacePackages.keys()) {
      if ((spec === name || spec.startsWith(name + "/")) && name.length > bestName.length) bestName = name
    }
    if (bestName) {
      const dir = workspacePackages.get(bestName)!
      const subpath = spec.slice(bestName.length).replace(/^\//, "")
      // The member's DIRECTORY is the package root (`packages/react-dom`). A subpath resolves
      // under it. An EMPTY subpath means the specifier names the package itself, whose entry is
      // `index.*` inside that directory — `candidatePaths` probes `index` on a directory base.
      return subpath ? `${dir}/${subpath}` : dir
    }
  }
  // TSCONFIG PATHS FIRST. `@/lib/util` is the DEFAULT alias in Next.js, Vite and CRA,
  // and the bare-specifier branch below returns null for anything starting with `@`
  // (it reads `@` as a package scope), so every alias import was unresolved — 74.1% of
  // internal imports lost on a real Next.js app. An alias is resolved against the
  // project root, not the importer's directory, so it is decided before the relative
  // branch.
  if (aliases.length > 0) {
    const viaAlias = applyPathAlias(specifier, aliases)
    if (viaAlias) return viaAlias.resolved
  }
  if (specifier.startsWith("./") || specifier.startsWith("../") || specifier === "." || specifier === "..") {
    const dir = importerRelPath.includes("/") ? importerRelPath.slice(0, importerRelPath.lastIndexOf("/")) : ""
    const parts = (dir ? dir.split("/") : []).concat(specifier.split("/"))
    const out: string[] = []
    for (const seg of parts) {
      if (seg === "" || seg === ".") continue
      if (seg === "..") {
        // UNDERFLOW means the specifier climbs ABOVE the project root. The old
        // `out.pop()` on an empty array is a silent no-op, so `a.ts` importing
        // `../../escape` clamped to `escape` — and if a real `escape.ts` existed
        // the caller resolved it and emitted a cross-file edge to a module the
        // source never referenced. A false edge is worse than no edge: `bb_graph`
        // and `bb_impact` report it as truth.
        //
        // Climbing WITHIN the project is unaffected and still works:
        // `packages/a/src/index.ts` importing `../../b/src/index.ts` resolves to
        // `packages/b/src/index.ts`, because there is something to pop.
        if (out.length === 0) return null
        out.pop()
        continue
      }
      out.push(seg)
    }
    return out.join("/")
  }
  // A bare specifier is package-shaped unless it names a path we can see.
  if (specifier.includes("/") && !specifier.startsWith("@")) {
    return specifier.replace(/^\.\//, "")
  }
  // ── A DOTTED BARE SPECIFIER IS A MODULE PATH IN LANGUAGES THAT SPELL THEM THAT WAY ──
  //
  // Python writes `from pygments.token import Name`, and the analyzer records the target as
  // `pygments.token:Name`. The branches above only accept a specifier containing `/`, so a
  // DOTTED internal module returned null here and every one of those rows was classified
  // `specifier-not-internal` — refused as though `pygments.token` were a PyPI package.
  //
  // Measured on the python lane's pygments+rich store (receipt: 33,230 table rows): 4,234
  // unresolved `imports`, of which 2,847 were binned `specifier-not-internal` and 2,229 of
  // 2,358 had a real symbol-file match. `pygments.token:Name` is the top row at 252, and
  // `pygments/token.py` DOES declare `Name` (as a `variable`) — the fact was in the store
  // and the resolver never looked at the right key.
  //
  // The rewrite is textual and must not invent a path: dots become slashes, and the caller
  // still requires a real file to exist at the resulting base (candidatePaths probes), so an
  // external `requests.adapters` simply finds nothing and stays unresolved. `@` is excluded
  // because `@scope/pkg` is an npm scope, not a python module.
  if (!specifier.startsWith("@") && /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)+$/.test(specifier)) {
    return specifier.replace(/\./g, "/")
  }
  return null
}

/**
 * Build the index from real rows. `imports` are (fileId, importPath) pairs as
 * stored in brain_import; `files` are (fileId, relativePath); `symbols` are
 * (fileId, name, symbolId).
 */
export function buildImportResolutionIndex(
  files: Array<{ fileId: string; relativePath: string; language?: string }>,
  symbols: Array<{ fileId: string; name: string; symbolId: string; symbolType?: string }>,
  imports: Array<{ fileId: string; importPath: string }>,
  /**
   * Exported names per file, as (fileId, name) pairs. Callers derive these from
   * the `exports` relationships a module emitted; pass [] to refuse everything
   * (the safe direction).
   */
  exports: Array<{ fileId: string; name: string; isDefault?: boolean; symbolId?: string }> = [],
  /** tsconfig paths aliases; [] means "no aliases", which is correct for most projects. */
  aliases: PathAliasRule[] = [],
  /**
   * The project's OWN workspace members (package name -> directory), from its own declaration.
   * `undefined`/empty means "this project declares no workspaces", which is the safe direction:
   * no specifier is claimed as internal by that route. See `workspace-packages.ts`.
   */
  workspacePackages: ReadonlyMap<string, string> | undefined = undefined,
): ImportResolutionIndex {
  const workspaceMap = workspacePackages ?? new Map<string, string>()
  const filePath = new Map<string, string>()
  const fileByTail = new Map<string, string[]>()
  for (const f of files) {
    filePath.set(f.fileId, f.relativePath)
    const tail = f.relativePath.split("/").pop() ?? f.relativePath
    const stem = tail.includes(".") ? tail.slice(0, tail.lastIndexOf(".")) : tail
    const arr = fileByTail.get(stem) ?? []
    arr.push(f.fileId)
    fileByTail.set(stem, arr)
  }

  // file id -> its own `module` symbol ids. Selects by TYPE, never by name: a module symbol is
  // named after its file (`Math.sol`), so the name is not a usable key. A file with no module
  // symbol, or with several, is absent here and the caller refuses rather than picking one.
  // Keyed by file, preferring `module` over `namespace` so the FILE-level entity wins where a lane
  // emits both. The preference is applied at BUILD time: the first type that yields a symbol for a
  // file is the one recorded, so a later `namespace` can never displace a `module`.
  const fileDependencySymbols = new Map<string, string[]>()
  for (const wantedType of FILE_DEPENDENCY_SYMBOL_TYPES) {
    for (const s of symbols) {
      if (s.symbolType !== wantedType) continue
      if (fileDependencySymbols.has(s.fileId)) continue
      const arr = fileDependencySymbols.get(s.fileId) ?? []
      arr.push(s.symbolId)
      fileDependencySymbols.set(s.fileId, arr)
    }
  }

  const symbolsByFile = new Map<string, Map<string, string[]>>()
  for (const s of symbols) {
    let byName = symbolsByFile.get(s.fileId)
    if (!byName) { byName = new Map(); symbolsByFile.set(s.fileId, byName) }
    const arr = byName.get(s.name) ?? []
    arr.push(s.symbolId)
    byName.set(s.name, arr)
  }

  // The file-aware half: resolve every specifier from the directory of the file
  // that wrote it, so `./util` means that importer's `util`, not another's.
  const pathTargets = new Map<string, Set<string>>()
  const byRel = new Map<string, string>()
  for (const [id, p] of filePath) byRel.set(p, id)
  // The inverse map, published on the index so the planner can resolve a
  // specifier against the importing file's own directory (see its note).
  const fileIdByPath = new Map(byRel)
  const languageByFile = new Map<string, string>()
  for (const f of files) languageByFile.set(f.fileId, String(f.language ?? ""))

  for (const imp of imports) {
    const importer = filePath.get(imp.fileId)
    if (!importer) continue
    // An alias can list fallback targets; every one is tried before giving up.
    const aliasTargets = aliases.length > 0 ? applyPathAliasCandidates(imp.importPath, aliases) : []
    const bases = aliasTargets.length > 0
      ? aliasTargets
      : [resolveSpecifierPath(importer, imp.importPath, aliases, workspaceMap)].filter((b): b is string => b !== null)
    if (bases.length === 0) continue
    for (const base of bases) {
      for (const cand of candidatePaths(base)) {
        const hit = byRel.get(cand)
        if (hit) {
          const set = pathTargets.get(imp.importPath) ?? new Set<string>()
          set.add(hit)
          pathTargets.set(imp.importPath, set)
        }
      }
    }
  }
  const exportsByFile = new Map<string, Set<string>>()
  const defaultExportByFile = new Map<string, string>()
  for (const e of exports) {
    const set = exportsByFile.get(e.fileId) ?? new Set<string>()
    set.add(e.name)
    exportsByFile.set(e.fileId, set)
    if (e.isDefault && e.symbolId) defaultExportByFile.set(e.fileId, e.symbolId)
  }

  return { pathTargets, filePath, fileIdByPath, symbolsByFile, fileByTail, exportsByFile, defaultExportByFile, languageByFile, fileDependencySymbols, workspacePackages: workspaceMap }
}

/**
 * Every file name a specifier could name, in probe order.
 *
 * The EXTENSION-SUBSTITUTION step is not speculative. Measured on a real
 * 468k-symbol TypeScript monorepo, the first cut of this function resolved
 * 53% of its resolvable set and reported the rest as "specifier not internal
 * here" — but 15,902 of those were RELATIVE specifiers, not packages, and they
 * failed for one reason: the project writes ESM-style `.js` specifiers that
 * name `.ts` sources (`import { X } from "../common/extHost.protocol.js"`
 * resolving to `.../extHost.protocol.ts`), which is what NodeNext/ESM
 * TypeScript requires. Appending extensions to a base that already ends in
 * `.js` can never produce `.ts`. So a JS-family extension is SWAPPED for each
 * of its TS/JS siblings as well, and the substitution is tried before the
 * append so an exact hit still wins.
 */
const JS_EXT_TO_SIBLINGS: Record<string, string[]> = {
  ".js": [".ts", ".tsx", ".mts", ".cts", ".jsx", ".mjs", ".cjs", ".js"],
  ".mjs": [".mts", ".ts", ".mjs"],
  ".cjs": [".cts", ".ts", ".cjs"],
  ".jsx": [".tsx", ".jsx"],
}

/** The extension/index expansions used for every resolution. Exported so the
 *  indexer tests an alias target against the project's files with the SAME rules. */
export function candidatePaths(base: string): string[] {
  const out: string[] = [base]
  const dot = base.lastIndexOf(".")
  const slash = base.lastIndexOf("/")
  if (dot > slash && dot > 0) {
    const ext = base.slice(dot)
    const stem = base.slice(0, dot)
    for (const sib of JS_EXT_TO_SIBLINGS[ext] ?? []) out.push(stem + sib)
  }
  for (const ext of PROBE_SUFFIXES) {
    if (ext) out.push(base + ext)
  }
  for (const idx of INDEX_BASENAMES) out.push(`${base}/${idx}`)
  // PYTHON PACKAGES. A python package IS a directory with `__init__.py`; every other index
  // basename above is a javascript file. `from . import errors` from `rich/console.py` names
  // `rich/errors/__init__.py`, and `rich/errors.py` for the module case - measured on the
  // pygments+rich store, 14 of the 424 recoverable relative edges land on a package
  // `__init__.py` and the other 410 on a plain `.py` (already covered by PROBE_SUFFIXES).
  // Probed before writing: candidatePaths("rich") returned no `__init__.py` candidate.
  out.push(`${base}/__init__.py`)
  return out
}

/** Files whose written relative imports could name a touched module. */
export function relativeImporterFileIds(db: MinimalDb, projectId: string, touchedPaths: ReadonlySet<string>): string[] {
  if (touchedPaths.size === 0) return []
  const rows = db.prepare(`
    SELECT f.id AS fileId, f.relative_path AS relativePath, i.import_path AS specifier
    FROM brain_import i JOIN brain_file f ON f.id = i.file_id
    WHERE i.project_id = ? AND (i.import_path LIKE './%' OR i.import_path LIKE '../%' OR i.import_path IN ('.', '..'))
  `).all(projectId) as Array<{ fileId: string; relativePath: string; specifier: string }>
  const importers = new Set<string>()
  for (const row of rows) {
    if (importers.has(row.fileId)) continue
    const base = resolveSpecifierPath(row.relativePath.split("\\").join("/"), row.specifier)
    if (base !== null && candidatePaths(base).some(path => touchedPaths.has(path))) importers.add(row.fileId)
  }
  return [...importers]
}

/** Split `path:item` on the LAST colon — a specifier may itself contain one. */
/**
 * The file ids a specifier names when read from the importing file's own
 * directory, or `null` when that question cannot be asked of this row.
 *
 * `null` means "fall through to the basename-keyed strategies": the row carries
 * no importer, or its `source_external` is not a path this project contains (a
 * basename-spelling lane), or the specifier is not path-shaped (a package). An
 * EMPTY set means the specifier is path-shaped and names nothing here, which is
 * also a fall-through — `brain_import` may hold a spelling this probe cannot
 * reconstruct (an extensionless directory import, an alias), and the caller's
 * other strategies know about those.
 */
function importerRelativeFileIds(
  index: ImportResolutionIndex,
  importerPath: string | null,
  specifier: string,
): Set<string> | null {
  if (!importerPath || !index.fileIdByPath.has(importerPath)) return null
  const base = resolveSpecifierPath(importerPath, specifier)
  if (base === null) return null
  const hits = new Set<string>()
  for (const cand of candidatePaths(base)) {
    const hit = index.fileIdByPath.get(cand)
    if (hit) hits.add(hit)
  }
  return hits
}

export function splitImportTarget(targetExternal: string): { path: string; item: string } | null {
  const i = targetExternal.lastIndexOf(":")
  if (i <= 0 || i === targetExternal.length - 1) return null
  return { path: targetExternal.slice(0, i), item: targetExternal.slice(i + 1) }
}

/**
 * The symbol name a FILE-DEPENDENCY import binds to.
 *
 * A file-scope `imports` edge names a module, not a declaration, so the only honest target is the
 * file's own `module` symbol. Measured on the OpenZeppelin store: every one of the 900 import rows
 * whose `metadata.importProjectFile` names an indexed file has exactly one `module` symbol at that
 * path, so this lookup is decisive rather than approximate — and the caller requires `length === 1`,
 * so a file with no module symbol (or several) stays unbound instead of being guessed.
 */
const FILE_DEPENDENCY_SYMBOL_TYPE = "module"

/**
 * The symbol TYPES a file-dependency import may bind to, in preference order.
 *
 * `module` is the fleet's file-level entity (`real-solidity-analyzer.ts` names it after the file).
 * `namespace` is protobuf's — measured on the pb-reference store: 106 `namespace` symbols, **0
 * `module`**, and every one of the 89 unbound `imports` rows resolves to an indexed `.proto` path by
 * suffix. Keying only on `module` made protobuf's whole import population unbindable by construction.
 *
 * The order matters where a lane emits both: a `module` is the file and a `namespace` is usually the
 * PACKAGE (`google.protobuf`), so the file-level entity must win.
 */
const FILE_DEPENDENCY_SYMBOL_TYPES = ["module", "namespace"] as const

/**
 * A `imports` EDGE'S TARGET IS A MODULE SPECIFIER, NOT A SYMBOL NAME — and the bare-name resolvers
 * must never decide one by name coincidence.
 *
 * THE DEFECT, MEASURED ON THE LUA STORE (`.tmp-s2-lua`, 122 files, 64 wrong of 1,266 decided).
 * `require("luassert.assert")` in `lua/luassert/spy.lua` carries `importProjectFile =
 * lua/luassert/assert.lua` (correct) and `target_symbol_id` pointing into **`lua/luassert/array.lua`**,
 * a file whose only relation to the import is that it also declares something named `assert`. Forty
 * rows were wrong this way, in three families, and EVERY ONE is the same error the comment above
 * `applyImportFileClaims` describes — except that the claims pass cannot reach them, for two
 * different reasons:
 *
 *   · `luassert.assert`, `plenary.compat`, `say` — a DOTLESS or DOTTED module whose leaf is declared
 *     in another file. The claims pass detaches these correctly, but only for rows it can still see:
 *     `loadImportInputs` is called with `unresolvedOnly: true`, so a row ONE OF THE NAME ARMS ALREADY
 *     BOUND in the same store is not in its population at all.
 *   · `ffi` and `jit.profile` (ARM 3's control) — a module the corpus does NOT contain, so the row
 *     has no `importProjectFile` and the claims pass has no claim to enforce. `ffi` then matches the
 *     `ffi` LOCAL declared in `lua/plenary/strings.lua` and binds ACROSS FILES to it.
 *
 * Both are the same shape: a name that names a MODULE was matched against a name that names a
 * SYMBOL, and the two namespaces are not the same namespace. `lua/plenary/path.lua`'s
 * `require("ffi")` says nothing about `lua/plenary/strings.lua`, and `require("luassert.assert")`
 * says nothing about `array.lua`.
 *
 * THE RULE IN ONE SENTENCE: a `lua_require` row may be bound by a NAME arm only when the binding
 * stays inside the requiring file — the `local log = require("plenary.log")` alias that the require
 * itself declares — and never across files on a name coincidence.
 *
 * ── WHY THE SCOPE IS THE `lua_require` MARKER AND NOT `relationship_type = 'imports'` ────────────
 *
 * This file is shared by every lane, and `imports` rows in OTHER lanes legitimately bind by name:
 *     javascript/typescript  target is `<specifier>:<item>` — the ITEM is a symbol
 *     python                 the specifier lives in `metadata.module`, the target is the ITEM
 * A blanket refusal over `imports` would have taken those lanes' correct bindings away to fix this
 * one's, which is the "fix by widening until the number looks right" defect the ledger names. The
 * predicate is therefore keyed on the marker THIS analyzer writes (`relationshipType: "lua_require"`,
 * real-lua-analyzer.ts's `addImport`), so it can only ever reach lua rows. A lane that adopts the
 * same reasoning writes its own marker; nothing is inferred from the edge's shape.
 *
 * NOT RULED OUT: `<specifier>:<item>` rows (the item IS a symbol) and rows whose specifier is in
 * `metadata.module` — both keep every arm, by the marker being absent.
 *
 * MEASURED EFFECT: `validation/second-lanes/lua/verify-import-binding.ts` runs the real passes over a
 * COPY of the lua store and prints both numbers.
 */
function moduleSpecifierRowSql(alias: string): string {
  return `NOT (${alias}.relationship_type = 'imports'
               AND json_extract(COALESCE(${alias}.metadata, '{}'), '$.relationshipType') = 'lua_require')`
}

/**
 * The same rule as an ALLOWANCE, for arms that already have a candidate in hand: a `lua_require`
 * row may take a candidate only when that candidate lives in the REQUIRING file.
 *
 * `candidateFileExpr` is the arm's own expression for the candidate's file id — every arm spells
 * that differently (`_res_name.file_id`, `_res_qname.file_id`, a subquery on the picked symbol), so
 * the caller passes its spelling and this function owns the RULE. Keeping the rule in one place is
 * what stops the four arms from drifting apart on it.
 *
 * A NULL source file is NOT the same file and is refused: a file-scope `imports` row (which is what
 * this analyzer writes — the source is the file, not a symbol) that cannot name its own file has no
 * alias to defend, so the coincidence is all that is left and the row stays unbound.
 */
function moduleSpecifierSameFileSql(alias: string, candidateFileExpr: string): string {
  const srcFile = `(SELECT fs.file_id FROM brain_symbol fs WHERE fs.id = ${alias}.source_symbol_id)`
  return `(${moduleSpecifierRowSql(alias)} OR ${candidateFileExpr} = ${srcFile})`
}

/**
 * Plan the updates. Pure: no DB, no I/O — every decision is a function of the
 * index, which is what makes it exhaustively testable.
 */
/**
 * Candidate project files for a specifier already normalised to a dotted/bare module
 * spelling, from the import-derived `pathTargets` table (the same table the other arms
 * read). A direct hit wins; an unresolved specifier returns an empty set, never a guess.
 */
function pathTargetsBySpecifier(index: ImportResolutionIndex, spec: string): Set<string> | null {
  const direct = index.pathTargets.get(spec)
  if (direct && direct.size > 0) return direct
  const tail = spec.slice(spec.lastIndexOf("/") + 1)
  if (tail !== spec) {
    const dotted = index.pathTargets.get(tail)
    if (dotted && dotted.size > 0) return dotted
  }
  return null
}

export function planImportResolutions(
  rows: ImportTargetRow[],
  index: ImportResolutionIndex,
): ImportResolution[] {
  const out: ImportResolution[] = []
  const seen = new Set<string>()

  for (const row of rows) {
    if (seen.has(row.id)) continue
    // ── PYTHON'S ROW SHAPE IS DIFFERENT, AND IT SILENTLY BYPASSED THIS WHOLE PLANNER ──────
    //
    // A javascript import row carries `<specifier>:<item>` in `target_external`, so
    // `splitImportTarget` yields a path and the row proceeds. A PYTHON row carries the ITEM
    // ALONE in `target_external` (`Group`) and the specifier in `metadata.module`
    // (`.console`). `splitImportTarget("Group")` finds no path part and returns null, so every
    // python row hit `continue` here and was never planned at all.
    //
    // That is why patching the relative-specifier logic below changed NOTHING: measured on the
    // pygments+rich store, imports bound stayed at 3,459 of 4,983 before and after, and the
    // planner's own outcome was `specifier-not-internal 530` - it never saw a specifier.
    const pyModuleForSplit = (row.metadata as { module?: unknown } | null)?.module
    const isPythonRow = typeof pyModuleForSplit === "string" && pyModuleForSplit.length > 0
    let path: string
    let item: string
    if (isPythonRow && !String(row.target_external ?? "").includes(":")) {
      // python: item is the whole target, specifier is the module metadata
      path = String(pyModuleForSplit)
      item = String(row.target_external ?? "")
      if (!item) continue
    } else {
      const split = splitImportTarget(row.target_external ?? "")
      if (!split) {
        // ── A FILE-DEPENDENCY SPELLED AS A BARE PATH, RESOLVED BY THE ANALYZER ALREADY ────────
        //
        // `splitImportTarget` needs `<module>:<item>`. Solidity spells an import as the module
        // SPECIFIER alone (`../../utils/math/Math.sol`) — no colon at all — so every solidity return
        // hit this `continue` and was never planned. MEASURED on the OpenZeppelin store: 0 of its
        // 1,065 `imports` rows contained a colon, and 0 of 1,065 had ever bound.
        //
        // The analyzer has ALREADY resolved the specifier: `fileClaimForTarget` writes
        // `metadata.importProjectFile` (project-relative) when the file exists, and
        // `metadata.sourcePathClaim` when it does not. MEASURED: 921 carry importProjectFile, 900 name
        // a file that EXISTS, and 900 of those 900 declare a `module` symbol at that path.
        //
        // The target of such an edge is the FILE, so the symbol is that file's own `module`
        // declaration — the same node every other lane binds a file dependency to. This is keyed on
        // the ANALYZER'S OWN CLAIM, never on a text test of the specifier: a lane that does not write
        // `importProjectFile` is untouched (measured: only solidity 900 and yaml 21 carry it, and
        // both spell colon-free targets, so no colon-bearing family can reach this branch).
        const claimed = (row.metadata as { importProjectFile?: unknown } | null)?.importProjectFile
        if (typeof claimed === "string" && claimed.length > 0) {
          const claimedId = index.fileIdByPath.get(claimed)
          // The module symbol is NAMED AFTER THE FILE, not "module" — measured: the symbol for
          // `contracts/utils/math/Math.sol` is `name='Math.sol'`, `symbol_type='module'`. Keying on the
          // name "module" bound nothing (900 rows reached this branch and 0 bound). So the symbol is
          // selected by its TYPE, and the caller still requires exactly ONE module symbol in the file.
          const modules = claimedId ? index.fileDependencySymbols?.get(claimedId) : undefined
          if (claimedId && modules && modules.length === 1) {
            out.push({ id: row.id, symbolId: modules[0]!, fileId: claimedId, via: "analyzer-claimed-project-file" })
            seen.add(row.id)
          }
        }
        continue
      }
      path = split.path
      item = split.item
    }
    const declaredKind = row.metadata?.declaredKind
    // A namespace/star import has no single target symbol. Declining is the
    // honest answer; resolving it would invent a node.
    //
    // PYTHON NAMESPACE IMPORT (PY-B-014) IS THE ONE CASE WHERE A MODULE *IS* THE
    // NODE. `import pkg.util` has no item to bind to (the analyzer writes
    // `pkg.util:*`), but the project file it names declares exactly one
    // `module` symbol, and that file-identity symbol is the honest target of the
    // edge — the same node the file-dependency branches use for `module`/file
    // imports. A Python source file's `module` symbol is a real row in the store
    // (name == file stem, symbol_type == 'module'), so binding the edge asserts
    // the declared dependency the source actually wrote rather than leaving the
    // edge unresolved by construction. Scoped to PYTHON source rows so the JS
    // `./util.js:*` refusal (`namespace-star-no-single-target`) is untouched; the
    // specifier must resolve to EXACTLY ONE project file with EXACTLY ONE
    // file-identity symbol, so a name coincidence can never be bound.
    const isPythonSourceRow =
      typeof (row as { sourceFileId?: string | null }).sourceFileId === "string" &&
      String(index.languageByFile.get(String((row as { sourceFileId?: string | null }).sourceFileId)) ?? "") === "python"
    if ((item === "*" || declaredKind === "namespace") && isPythonSourceRow) {
      const nsSpecRaw = String((row.metadata as { module?: unknown } | null)?.module ?? "").trim()
      const nsSpec =
        nsSpecRaw.length > 0
          ? nsSpecRaw.startsWith(".")
            ? pythonSpecifierToPath(nsSpecRaw)
            : nsSpecRaw.replace(/\./g, "/")
          : path.replace(/\./g, "/")
      const nsImporterRel =
        index.filePath.get(String((row as { sourceFileId?: string | null }).sourceFileId)) ?? null
      const nsCands = nsSpec
        ? (() => {
            const rel = importerRelativeFileIds(index, nsImporterRel, nsSpec)
            if (rel && rel.size > 0) return rel
            const dotted = pathTargetsBySpecifier(index, path)
            return dotted
          })()
        : null
      if (nsCands && nsCands.size === 1) {
        const nsFileId = [...nsCands][0]!
        const modules = index.fileDependencySymbols?.get(nsFileId) ?? []
        if (modules.length === 1) {
          out.push({ id: row.id, symbolId: modules[0]!, fileId: nsFileId, via: "python-namespace-module" })
          seen.add(row.id)
        }
      }
      continue
    }
    if (item === "*" || declaredKind === "namespace") continue

    // ── IMPORTER-RELATIVE, FIRST ────────────────────────────────────────
    //
    // When the row names the importing file as a PATH, the specifier can be
    // resolved from that file's own directory. MEASURED on the pinned JS draw
    // (250 files, post file-level wave) before this branch existed: 926 of
    // 1,202 `imports` rows were detached, and of the 693 that named a RELATIVE
    // internal module, 234 named a module that is in the sample and declares
    // the item — a should-bind population declined by two gates below, the
    // ambiguity refusal being one of them (`ambiguity-multiple-files`, whose
    // own comment says the tie cannot be broken "because the row carries no
    // importing file"). That premise is what the path spelling removed.
    //
    // It is also strictly better than the alternatives it precedes: the
    // brain_import-derived `pathTargets` map is keyed by the specifier STRING, so
    // one `./utils.js` spelled by three importers yields a 3-element set and the
    // row is refused, even though each importer's meaning is unambiguous.
    // PYTHON SPELLS ITS SPECIFIER IN `metadata.module`, NOT IN `source_external`.
    //
    // Measured on the pygments+rich store: ALL 4,983 python `imports` rows have
    // `source_external IS NULL` (4,723 carry `metadata.module`). `importerRelativeFileIds` reads
    // `source_external`, so for python it had no importer at all and fell through to the
    // project-wide tail match - which can bind an unrelated file with the same stem.
    // `loadImportInputs` already selects `ss.file_id AS sourceFileId`; 0 of 719 unresolved python
    // import edges lack it.
    const pyModuleRaw = (row.metadata as { module?: unknown } | null)?.module
    const pySpec = typeof pyModuleRaw === "string" && pyModuleRaw.startsWith(".")
      ? pythonSpecifierToPath(pyModuleRaw)
      : null
    const pyImporterRel = pySpec !== null
      ? index.filePath.get(((row as { sourceFileId?: string | null }).sourceFileId) ?? "") ?? null
      : null
    const importerRelative = pySpec !== null
      ? importerRelativeFileIds(index, pyImporterRel, pySpec)
      : importerRelativeFileIds(index, row.source_external, path)
    let via: ImportResolution["via"] = "unique-file+unique-symbol"
    let fileIds: Set<string> | undefined
    if (importerRelative && importerRelative.size > 1) continue
    if (importerRelative && importerRelative.size === 1) {
      fileIds = importerRelative
      via = "importer-relative-unique-file"
    } else {
      fileIds = index.pathTargets.get(path)
    }

    if (!fileIds || fileIds.size === 0) {
      // No brain_import row for this specifier (a lane that does not persist
      // per-file imports, or a re-export). Fall back to a project-wide tail
      // match, and accept it ONLY when it is unique.
      const tail = path.split("/").pop() ?? path
      const stem = tail.includes(".") ? tail.slice(0, tail.lastIndexOf(".")) : tail
      const cands = index.fileByTail.get(stem) ?? []
      if (cands.length === 1) fileIds = new Set(cands)
      else continue
    }

    if (fileIds.size > 1) {
      // AMBIGUOUS FOR THIS STRATEGY, and still refused here. The importer-first
      // branch above already broke every tie it can (and this branch is reached
      // exactly when it could not, i.e. when the row carries no importer path
      // or the specifier resolves to several files from that directory). What
      // remains true — and the reason a fallback cannot fix it — is that a
      // strategy matching the specifier string PROJECT-WIDE has no importer to
      // break the tie with; `source_external` for a basename-spelling lane says
      // nothing about which of the candidate TARGET files was meant. (A first
      // cut of this function compared the importer's name against the
      // candidates' names — incoherent, and the unit test caught it: it can
      // never narrow to exactly one. Removed rather than kept as plausible-
      // looking code.)
      //
      // So: refuse. The file-DEPENDENCY engine keeps its documented basename
      // approximation for this case (intelligence/analysis/dependencies.ts,
      // "We approximate"); a symbol-level edge has no such fallback, and
      // guessing one would attach the import to a file it does not name.
      continue
    }

    const fileId = [...fileIds][0]

    // JD2b: a DEFAULT import resolves through the target module's default
    // export, which is the only honest route — the edge spells the local
    // binding and the published symbol carries the declared name.
    if (declaredKind === "default") {
      const def = index.defaultExportByFile.get(fileId)
      if (def) { out.push({ id: row.id, symbolId: def, fileId, via: "default-export-of-target" }); seen.add(row.id) }
      continue
    }

    // JD2b: otherwise prefer the DECLARED name when the analyzer recorded it.
    // `import { a as b }` spells `b` in the target; the declared name is `a`.
    const wanted = row.metadata?.declaredName && row.metadata.declaredName !== "*"
      ? row.metadata.declaredName
      : item
    const byName = index.symbolsByFile.get(fileId)
    if (!byName) continue
    // THE GATE: only a name the target file actually exports may be joined.
    // See exportsByFile's note for the wrongly-resolved `render` this prevents.
    // It tests the DECLARED name, which is the one that can be in the surface.
    const exported = index.exportsByFile.get(fileId)
    // ── PYTHON HAS NO EXPORT LIST, AND REQUIRING ONE REFUSED ITS REAL IMPORTS ──────
    //
    // `from pygments.token import Name` names `Name`, which `pygments/token.py`
    // declares. No `exports` row is emitted for python, so the gate above refused it:
    // measured on the python lane's store, 4,234 unresolved `imports` of which 2,228
    // name a symbol DECLARED in the module file their specifier resolves to.
    //
    // The relaxation is keyed on the TARGET file's language and requires the name to be
    // declared in that file - the same evidence the `exports` row would have carried. It
    // is not a licence to bind by name project-wide: `byName` is that file's own symbol
    // table, so a name the module never declares still refuses.
    const pyModuleSurface =
      String(index.languageByFile.get(fileId) ?? "") === "python" && byName.has(wanted)
    if (!pyModuleSurface && (!exported || !exported.has(wanted))) continue
    const direct = byName.get(wanted)
    if (direct && direct.length === 1) {
      out.push({ id: row.id, symbolId: direct[0], fileId, via })
      seen.add(row.id)
      continue
    }
    // `Owner.member`: the imported name is a member of an exported owner. The
    // analyzer emits `qualified_name` for those, so try the leaf against the
    // file's symbols rather than inventing an owner.
    if (wanted.includes(".")) {
      const leaf = wanted.slice(wanted.lastIndexOf(".") + 1)
      const leafHits = byName.get(leaf)
      if (leafHits && leafHits.length === 1) {
        out.push({ id: row.id, symbolId: leafHits[0], fileId, via: "unique-file+qualified-leaf" })
        seen.add(row.id)
      }
    }
  }
  return out
}

// ---------------------------------------------------------------------------
// The DB-facing wrapper. Both resolver sites call THIS, so the logic exists once.
// (Before this, resolution logic already existed in two places — inline in
// storeResults and standalone in resolveRelationships — which is how a whole
// edge class came to be invisible to both.)
// ---------------------------------------------------------------------------

/** The slice of a better-sqlite3 / bun:sqlite handle this needs. */
export interface MinimalDb {
  prepare(sql: string): {
    all(...params: any[]): any[]
    get(...params: any[]): any
    run(...params: any[]): any
  }
  run(sql: string, ...params: any[]): any
}

export interface ImportResolutionOutcome {
  scanned: number
  resolved: number
  byReason: Record<string, number>
  /** Rows carrying `metadata.importProjectFile` that were BOUND (or re-bound) to the file the
   *  analyzer named. Counted separately from `resolved` so the file-claim rule's own work is
   *  visible rather than folded into a number the name arms also raise. */
  claimsBound: number
  /** Rows whose claim was already honoured — they point into the claimed file. The idempotence
   *  gauge: a second run over the same store counts this and writes nothing. */
  claimsHonoured: number
  /** Rows DETACHED because they pointed into another file and the claimed file offers no
   *  in-file identity to bind to. The one branch that removes a target. */
  claimsDetached: number
}

/**
 * What the SETTLEMENT pass did — see `settleImportTargets`.
 *
 * `corrected` and `settled` are the two halves of the same closure: a row the
 * module-aware planner proves is CORRECTED to the planner's answer (whatever the
 * insert path had attached), and a row it cannot prove is SETTLED by the same
 * leaf ranking the insert path used, re-evaluated over the complete table.
 * `unchanged` is the idempotence gauge: on a second run over the same store it
 * counts every row, and `corrected`/`settled` are 0.
 */
export interface ImportSettlementOutcome {
  scanned: number
  planned: number
  corrected: number
  settled: number
  unresolved: number
  unchanged: number
  /**
   * Rows that carried a target WHEN THE PASS RAN — the population it actually
   * re-decided. A gauge rather than a verdict: on a draw whose `module:item`
   * rows are all detached it reads 0, which says the fixed point was checked on
   * nothing rather than that it held. `scanned` is the population; this is the
   * half of it the pass could disagree with.
   */
  attached: number
  byReason: Record<string, number>
}

/**
 * One candidate the leaf ranking can choose — a symbol plus the two things the
 * ranking compares it against: its file and that file's language.
 */
interface LeafCandidate {
  symbolId: string
  fileId: string
  isDeclaration: number
  language: string
}

/**
 * `resolveTargetStmt`'s ranking, re-evaluated in memory over a symbol table that
 * is COMPLETE.
 *
 * The insert path asks SQLite
 *
 *   ORDER BY COALESCE(s.is_declaration, 0) ASC, (s.file_id = ?) DESC,
 *            (f.language = ?) DESC, s.id
 *   LIMIT 1
 *
 * with `?` the file and language of the file being stored, and with `LIMIT 1`
 * over whatever the table held AT THAT MOMENT. For a parallel index that is a
 * prefix — the batches land as workers finish — so the answer was a function of
 * scheduling rather than of the store. This is the same total order with the
 * same four keys, answered once the table is complete: a definition ahead of a
 * declaration, then the row's own file, then the row's own language, then the
 * id. It is a fixed point (ranking a table cannot change the table), which is
 * what makes the pass built on it idempotent.
 *
 * The id comparison is a string compare, which is what SQLite's default BINARY
 * collation does to these ids byte-for-byte; the two orderings part company
 * only on code points at or above U+10000, where UTF-16 orders a surrogate pair
 * below U+E000 and UTF-8 does not. Ids are `project:path:name:line`, so that
 * needs an astral character in a path AND a tie on all three keys above.
 */
function rankLeafCandidates(
  cands: LeafCandidate[],
  rowFile: string | null,
  rowLang: string,
): string | null {
  if (cands.length === 0) return null
  let best = cands[0]
  for (const c of cands) {
    let cmp = 0
    if (best.isDeclaration !== c.isDeclaration) cmp = best.isDeclaration - c.isDeclaration
    else {
      const bs = rowFile != null && best.fileId === rowFile ? 1 : 0
      const cs = rowFile != null && c.fileId === rowFile ? 1 : 0
      if (bs !== cs) cmp = cs - bs
      else {
        const bl = best.language === rowLang ? 1 : 0
        const cl = c.language === rowLang ? 1 : 0
        if (bl !== cl) cmp = cl - bl
        else cmp = best.symbolId < c.symbolId ? -1 : best.symbolId > c.symbolId ? 1 : 0
      }
    }
    if (cmp > 0) best = c
  }
  return best.symbolId
}

/**
 * The five inputs both import-resolution passes read, loaded once so the export
 * surface is recovered by ONE piece of code rather than two copies.
 */
interface ImportResolutionInputs {
  files: Array<{ fileId: string; relativePath: string; language: string }>
  symbols: Array<{ symbolId: string; fileId: string; name: string; isDeclaration: number; symbolType?: string }>
  imports: Array<{ fileId: string; importPath: string }>
  rows: ImportTargetRow[]
  exports: Array<{ fileId: string; name: string; isDefault?: boolean; symbolId?: string }>
}

/**
 * Load them, or `null` when the store cannot answer.
 *
 * `unresolvedOnly` is the one difference between the two callers, and it is a
 * QUERY-level difference on purpose: `resolveImportTargets` fills NULLs and must
 * not revisit a row another strategy already claimed, while `settleImportTargets`
 * reads EVERY row, because re-deciding rows that already carry a target is
 * exactly its job. The extra columns (`language`, `is_declaration`) are the two
 * keys the leaf ranking compares on and the target-null/`sourceFileId` pair is
 * what settlement needs; they cost nothing to read for the filler, which
 * ignores them.
 */
function loadImportInputs(
  db: MinimalDb,
  projectId: string,
  opts: { unresolvedOnly: boolean; onlySourceFileIds?: string[] },
): ImportResolutionInputs | null {
  try {
    const files = db.prepare(
      `SELECT id AS fileId, relative_path AS relativePath, COALESCE(language, '') AS language
         FROM brain_file WHERE project_id = ?`,
    ).all(projectId) as ImportResolutionInputs["files"]
    const symbols = db.prepare(
      `SELECT id AS symbolId, file_id AS fileId, name AS name, COALESCE(is_declaration, 0) AS isDeclaration,
                symbol_type AS symbolType
         FROM brain_symbol WHERE project_id = ?`,
    ).all(projectId) as ImportResolutionInputs["symbols"]
    const imports = db.prepare(
      `SELECT file_id AS fileId, import_path AS importPath FROM brain_import WHERE project_id = ?`,
    ).all(projectId) as ImportResolutionInputs["imports"]
    // THE COLON TEST USED TO EXCLUDE EVERY PYTHON IMPORT ROW.
    //
    // A javascript row spells `<specifier>:<item>`. A PYTHON row carries the ITEM ALONE
    // (`Group`) and puts the specifier in `metadata.module` (`.console`). Requiring a colon in
    // `target_external` therefore dropped every python row before the planner saw it - which is
    // why fixing the relative-specifier logic changed NOTHING: imports bound stayed 3,459 of
    // 4,983 before and after, and the planner reported `specifier-not-internal 530` without ever
    // having seen a specifier. Python is now admitted on the metadata that carries its specifier;
    // the colon branch is untouched for the lanes it was written for.
    const rows = db.prepare(
      `SELECT r.id AS id, r.target_external AS target_external, r.source_external AS source_external,
              r.metadata AS metadata, r.target_symbol_id AS currentTarget,
              ss.file_id AS sourceFileId
         FROM brain_relationship r
         LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
        WHERE r.project_id = ? AND r.relationship_type IN ('imports','exports')
          AND r.target_external IS NOT NULL
          AND (instr(r.target_external, ':') > 0
               OR json_extract(r.metadata, '$.module') IS NOT NULL
               OR json_extract(r.metadata, '$.importProjectFile') IS NOT NULL)
          ${opts.unresolvedOnly ? "AND r.target_symbol_id IS NULL" : ""}`,
    ).all(projectId) as ImportTargetRow[]
    for (const r of rows) {
      if (typeof r.metadata === "string") {
        try { r.metadata = JSON.parse(r.metadata) } catch { r.metadata = null }
      }
    }

    // The export surface, keyed by FILE. An `exports` edge carries no file on
    // its source side (its source symbol is the module, which is not a symbol),
    // so the file is recovered from `source_external` and the row's own target
    // symbol. TWO spellings occur, and this is the whole of the recovery:
    //
    //   PATH       the file-level lanes write the project-relative path (the
    //              store rewrites it from metadata.fileLevel), so the check is
    //              exact: the spelling must equal the exported symbol's own
    //              file's path. NOTHING ELSE CAN MATCH IT, which is why this is
    //              tried first.
    //   BASENAME   the older spelling, kept for every lane that still writes
    //              one: the basename is accepted only when it is UNIQUE in the
    //              project AND names the same file the symbol lives in.
    //
    // The path branch is not a nicety. Before it, a path-spelling lane's export
    // rows matched no basename key, so EVERY file in the lane had an EMPTY
    // export surface, and the gate below — "a target must be in the importing
    // module's export surface before it may be joined" — then declined every
    // import into the lane, correctly by its own rule and for a reason that had
    // nothing to do with the edges. MEASURED on the pinned JS draw: 234 detached
    // `imports` rows name an internal module whose declaration is in the sample,
    // and this was the gate that declined them.
    const exportRows = db.prepare(
      `SELECT source_external AS src, target_external AS tgt, target_symbol_id AS sym, metadata
         FROM brain_relationship
        WHERE project_id = ? AND relationship_type = 'exports' AND target_external IS NOT NULL`,
    ).all(projectId) as Array<{ src: string | null; tgt: string; sym: string | null; metadata: string | null }>
    const byBase = new Map<string, string[]>()
    for (const f of files) {
      const tail = f.relativePath.split("/").pop() ?? f.relativePath
      const stem = tail.includes(".") ? tail.slice(0, tail.lastIndexOf(".")) : tail
      const arr = byBase.get(stem) ?? []
      arr.push(f.fileId)
      byBase.set(stem, arr)
    }
    const symFile = new Map<string, string>()
    for (const sy of symbols) symFile.set(sy.symbolId, sy.fileId)
    const relPathOfFile = new Map<string, string>()
    const relPathToFile = new Map<string, string>()
    for (const f of files) {
      relPathOfFile.set(String(f.fileId), String(f.relativePath))
      relPathToFile.set(String(f.relativePath), String(f.fileId))
    }
    // (file, name) -> symbol ids, for the recovery below. Built here rather than
    // re-queried so the recovery reads the same rows the rest of this pass does.
    const symIdsByNameInFile = new Map<string, string[]>()
    for (const sy of symbols) {
      const key = `${sy.fileId}\u0000${sy.name}`
      const arr = symIdsByNameInFile.get(key) ?? []
      arr.push(sy.symbolId)
      symIdsByNameInFile.set(key, arr)
    }
    const exports: ImportResolutionInputs["exports"] = []
    for (const er of exportRows) {
      let isDefault = false
      let localName: string | undefined
      if (er.metadata) {
        try {
          const m = JSON.parse(er.metadata)
          isDefault = m?.isDefault === true
          localName = typeof m?.localName === "string" ? m.localName : undefined
        } catch { /* unparsed: not a default */ }
      }
      let symbolId = er.sym
      let fileId = symbolId ? symFile.get(symbolId) : undefined
      // A NAMED default declaration is exported under the name `default`
      // (ECMAScript: `export default function fragment(){}` publishes the name
      // `default`), which is in the symbol denylist and matches no symbol — so
      // the row cannot resolve by name and the default export stays invisible to
      // every importer of that module. MEASURED (`js-default-export-probe.ts`):
      // `export default class Main` stores `exports target=default
      // isDefault=true` with no target symbol, `defaultExportByFile` is empty,
      // and `import Def from "./lib.js"` therefore never resolves — the JD2.4
      // check of script/m40/verify-import-resolution.ts has been red since the
      // naming decision landed.
      //
      // The name is not lost: the analyzer records the declaration's own name in
      // this row's metadata (`viaDefaultDeclaration.localName`, and `localName`
      // for `export { x as default }`) precisely so it can be recovered. This is
      // that recovery — the declaration's name, in the row's OWN file, and only
      // when it identifies exactly one symbol. Nothing is guessed: a file with
      // two same-named symbols stays unresolved.
      if (!fileId && isDefault && localName) {
        const f = relPathToFile.get(String(er.src ?? ""))
        if (f) {
          const ids = symIdsByNameInFile.get(`${f}\u0000${localName}`) ?? []
          if (ids.length === 1) { fileId = f; symbolId = ids[0] }
        }
      }
      // ── A FILE-LEVEL EXPORT ROW CARRIES NO TARGET SYMBOL, AND IT WAS DROPPED ────────────────
      //
      // The `continue` below requires BOTH `fileId` and `symbolId`. A file-level export row has
      // `source_symbol_id IS NULL` (that is what makes it file-level) AND, for most JavaScript
      // rows, `target_symbol_id IS NULL` too — the analyzer records the EXPORTED NAME on the row
      // and does not bind it to a declaration. Both ids were therefore null and every such row
      // was discarded BEFORE the export surface was built, so the module contributed NO exports
      // at all and the gate below ("a target must be in the importing module's export surface
      // before it may be joined") declined every import into it.
      //
      // MEASURED on the rebuilt react store, and the numbers are the reason this is here:
      //   7,115 file-level `exports` rows; **4,960 carry no target symbol**; 7,087 carry the
      //   importing file's PATH in `source_external` (so the FILE is fully recoverable).
      //   Of those 4,960: **2,960 name exactly ONE symbol declared in that same file**, 0 name
      //   more than one, 2,000 name none.
      //   Rebuilding the surface with those 2,960 recovers **293 unresolved import rows** that
      //   the gate then admits, and combined with the suffix branch below **395**.
      //
      // NOTHING IS GUESSED. The file comes from the row's own `source_external` (a path the store
      // rewrote for file-level lanes), the name from the row's own `target_external`, and the
      // binding requires EXACTLY ONE symbol of that name in THAT file. A file declaring two
      // same-named symbols keeps its empty surface, exactly as before — measured 0 such rows
      // here, but the guard is what makes this safe on a corpus that has them.
      if (!fileId && !isDefault && er.src) {
        const f = relPathToFile.get(String(er.src))
        if (f) {
          const ids = symIdsByNameInFile.get(`${f}\u0000${er.tgt}`) ?? []
          if (ids.length === 1) { fileId = f; symbolId = ids[0] }
        }
      }
      if (!fileId || !symbolId) continue
      const spelling = er.src ?? ""
      // Exact for a path spelling; basename-uniqueness for the older one.
      if (relPathOfFile.get(fileId) !== spelling) {
        const cands = byBase.get(spelling) ?? []
        if (cands.length !== 1 || cands[0] !== fileId) continue
      }
      exports.push({ fileId, name: er.tgt, isDefault, symbolId })
    }
    // ── the row's OWN file, for a scoped caller ────────────────────────────
    //
    // `onlySourceFileIds` exists for the bounded incremental pass, which must
    // decide a re-stored file's import rows with the SAME rules the full pass
    // runs while writing only the rows its own run owns. Three routes name the
    // row's own file, in the order the store makes them true:
    //   the source SYMBOL's file      (an attributed row)
    //   the `:rel:file:<path>:` anchor in the row's own id
    //                                 (a FILE-level row: the store writes the
    //                                  anchor exactly when the source did not
    //                                  resolve, so it is a contract, and the
    //                                  match is a containment test rather than a
    //                                  parse because a path may contain ':')
    //   `source_external` as a path   (the file-level lanes' spelling, which the
    //                                  store rewrites to the project-relative
    //                                  path for exactly those rows)
    // A row whose own file cannot be determined is NOT kept: the scoped caller
    // would be writing a row it cannot prove it owns.
    if (opts.onlySourceFileIds && opts.onlySourceFileIds.length > 0) {
      const allowed = opts.onlySourceFileIds
      const allowedPaths = allowed.map((fid) => relPathOfFile.get(String(fid)) ?? "").filter((p) => p.length > 0)
      const anchors = allowedPaths.map((p) => `:rel:file:${p}:`)
      return {
        files,
        symbols,
        imports,
        exports,
        rows: rows.filter((r) => {
          if (r.sourceFileId && allowed.includes(String(r.sourceFileId))) return true
          if (anchors.some((a) => r.id.includes(a))) return true
          const p = typeof r.source_external === "string" ? r.source_external : ""
          return p.length > 0 && allowedPaths.includes(p)
        }),
      }
    }
    return { files, symbols, imports, rows, exports }
  } catch (e: any) {
    // A project with no import table, or a store that has not been migrated,
    // must not fail an index run over a relationship class that is a bonus.
    return null
  }
}

/**
 * THE OWNERSHIP PREDICATE, WRITTEN ONCE.
 *
 * A bounded run may write only the rows IT owns, and the store records ownership in three
 * ways — all three are contracts the store's own code states, so none of them is a guess:
 *
 *   the source SYMBOL's file     `brain_relationship.source_symbol_id` -> `brain_symbol.file_id`.
 *                                An attributed row. The common case.
 *   a FILE-LEVEL row's own file  `source_external` holds the importing file's PROJECT-RELATIVE
 *                                PATH (M60/#910: "the row's `source_external` now holds the
 *                                project-relative path every reader keys on"). The row has no
 *                                source symbol to attribute it to, so this field IS its owner.
 *   a FILE-LEVEL row's target   the target names a symbol declared in one of these files. The
 *                                store writes such a row when the analyzer's source was a file
 *                                scope (`exports`, file-level `uses`/`calls`/`imports`).
 *
 * The THIRD arm alone was not enough, and the failure is measured, not argued: with only the
 * symbol and target arms, the deciders declined a file-level `imports` row whose target is a
 * colon-spelled module item (`zimmerframe:walk` names no symbol), so a routine re-index left
 * it unresolved while a full index bound it — 9 rows of 9,563 in
 * `script/m14/verify-store-path-parity.ts`, every one an `imports` row, and the gate's own
 * "no row LOSES its resolved target" invariant caught it. The `source_external` arm is what
 * proves those rows belong to the run that touched their file.
 *
 * `sourceFileIds` are brain_file ids; the relative paths come from the same table, one query.
 *
 * THE CLAUSE IS WRITTEN AGAINST AN ALIAS, and the caller must give the one its statement uses.
 * It defaults to the QUALIFIED table name (`brain_relationship`) because four of the five call
 * sites write `UPDATE brain_relationship ... FROM ...` and reference the table unaliased. The
 * fifth (`_rn_src`, in `resolveRankedBareNameTargets`) aliases it as `r`, and a clause naming a
 * column of an alias the statement does not have does not weaken the scope — SQLite REJECTS the
 * statement, the decider's own `catch` swallows it, and the pass reports `scanned: 0`. That is
 * how the ranked arm became SILENTLY INERT for one round: lane `c` of
 * `script/m65/verify-refresh-resolution.ts` (the prototype/definition pair the arm was written
 * for) read `scanned: 0` and its three checks failed on exactly the rows the arm exists to
 * bind. An alias parameter makes that unrepresentable rather than documented.
 */
function ownershipScope(
  db: MinimalDb,
  projectId: string,
  sourceFileIds: string[] | undefined,
  alias = "brain_relationship",
): { clause: string; args: any[]; paths: string[] } {
  if (!sourceFileIds || sourceFileIds.length === 0) return { clause: "", args: [], paths: [] }
  const ids = sourceFileIds
  const t = alias.endsWith(".") ? alias : `${alias}.`
  const paths = (db
    .prepare(
      `SELECT relative_path AS p FROM brain_file WHERE project_id = ? AND id IN (${ids.map(() => "?").join(",")})`,
    )
    .all(projectId, ...ids) as Array<{ p: string }>).map((r) => String(r.p ?? "")).filter((p) => p.length > 0)
  const idPh = ids.map(() => "?").join(",")
  const pathPh = paths.length > 0 ? paths.map(() => "?").join(",") : null
  const clause = ` AND (${t}source_symbol_id IN (SELECT id FROM brain_symbol WHERE project_id = ? AND file_id IN (${idPh}))
      OR (${t}source_symbol_id IS NULL AND (
           ${pathPh ? `${t}source_external IN (${pathPh}) OR ` : ""}${t}target_external IN (SELECT qualified_name FROM brain_symbol WHERE project_id = ? AND qualified_name IS NOT NULL AND file_id IN (${idPh}))
        OR ${t}target_external IN (SELECT name FROM brain_symbol WHERE project_id = ? AND file_id IN (${idPh}))
      )))`
  const args: any[] = [projectId, ...ids]
  if (pathPh) args.push(...paths)
  args.push(projectId, ...ids, projectId, ...ids)
  return { clause, args, paths }
}

/**
 * Decide a row's target by NAME, over the COMPLETE symbol table: the qualified
 * name first, then a name that is UNIQUE project-wide. These are the two rules
 * the full pass runs (strategies 1 and 2 of `resolveRelationships`), and this
 * function exists so a second path can make the SAME decision without a second
 * copy of it — the JSD44 lesson, where one list written four times left three
 * copies refusing the names the fourth had just admitted.
 *
 * WHY THE BOUNDED PATH NEEDS IT. `storeResults` no longer ranks a bare name by
 * proximity over the symbol table as it stood when the batch landed (J12): the
 * insert path decides only what the ROW's OWN FILE proves and defers everything
 * else to the passes that read the complete tables. The full index runs
 * `resolveRelationships` after the store, so a deferred row is decided there —
 * but the bounded incremental pass runs neither that pass nor the store's own
 * resolution (its batches are stored with `skipResolution: true`), so after the
 * J12 fix a re-stored file's own cross-file edge had NO decider and stayed NULL.
 * MEASURED by the M40 lifecycle corpus: S2 (`bb_edit` inserting a call to a
 * function in another file) read 0 resolved edges and failed, and S3 then
 * counted the leftover as an orphan (3 rows against a 0 baseline) — both green
 * once this ran, and nothing else in that corpus moved.
 *
 * `opts.sourceFileIds` restricts the writes to rows whose SOURCE symbol lives in
 * one of these files — the rows a bounded run owns. Absent = the whole project
 * (the full pass). Reads are project-wide either way; only the UPDATEs are
 * scoped, which is the bounded path's contract (a `--changed` run must not write
 * a row in a file it never touched).
 *
 * OWN-FILE PREFERENCE IS PART OF THE RULE, not a caller's flourish. The full
 * pass runs four arms in a fixed order — own-file qualified name, own-file
 * name, project-wide qualified name, project-wide unique name — because the two
 * project-wide tables collapse every name to ONE global winner (`MIN(id)`), so
 * a name declared in the row's own file would otherwise bind to a same-named
 * symbol elsewhere (measured on libxslt: 138 of 388 `calls` edges). A scoped
 * caller that skipped the own-file arms would write targets the full pass
 * itself would not have chosen, which is why they are here and first.
 */
export function resolveNameTargets(
  db: MinimalDb,
  projectId: string,
  opts: { sourceFileIds?: string[] } = {},
): { scanned: number; resolved: number } {
  const scopeIds = opts.sourceFileIds && opts.sourceFileIds.length > 0 ? opts.sourceFileIds : null
  // The scope predicate is what "the rows this run owns" means, and it has TWO
  // arms because the store records ownership in two ways:
  //
  //   the source SYMBOL's file     — an attributed row. The common case.
  //   a FILE-LEVEL row whose TARGET names a symbol declared in one of these
  //   files                        — the row the store writes when the analyzer's
  //   source was a file scope (`exports`, file-level `uses`/`calls`/`imports`):
  //   `source_symbol_id` is NULL, so the first arm cannot see it and nothing else
  //   in the row proves which file it belongs to. Its TARGET does: the row exists
  //   because that file publishes the name, and the arms below bind it to exactly
  //   the symbol the full pass binds it to (the same tables, the same SQL).
  //
  // Measured, and why the second arm is not optional: without it a routine
  // refresh left the edited file's `exports` rows unresolved while a full index
  // of the same source bound every one of them (script/m65/verify-refresh-resolution.ts,
  // typescript/javascript/rust/ruby/java before the arm existed).
  //
  // The predicate is the one difference between the two callers; the rules below
  // it are shared verbatim, including the is_cross_file expression (COALESCE to
  // '' so an unknown source file counts as a cross rather than as NULL, which is
  // what the full pass has always written).
  // The scope predicate is the shared ownership contract — see `ownershipScope`. It REPLACED
  // an inline copy that carried only the symbol and target arms; the third arm (`source_external`
  // = the file's relative path, the store's own record for a file-level row) is what lets the
  // deciders write the file-level rows a bounded run owns.
  // No alias: the four arms below write `UPDATE brain_relationship ... FROM ...` and name the
  // table qualified, which is `ownershipScope`'s default.
  const scope = ownershipScope(db, projectId, scopeIds ?? undefined)
  const scopeClause = scope.clause
  const scopeArgs = scope.args
  try {
    db.run(`CREATE TEMP TABLE IF NOT EXISTS _res_qname (qualified_name TEXT PRIMARY KEY, symbol_id TEXT NOT NULL, file_id TEXT)`)
    db.run(`CREATE TEMP TABLE IF NOT EXISTS _res_name (name TEXT, symbol_id TEXT NOT NULL, file_id TEXT, cnt INTEGER)`)
    db.run(`CREATE TEMP TABLE IF NOT EXISTS _res_qname_own (qualified_name TEXT, file_id TEXT, symbol_id TEXT NOT NULL)`)
    db.run(`DROP TABLE IF EXISTS _res_name_own_scoped`)
    db.run(`CREATE TEMP TABLE _res_name_own_scoped (name TEXT, file_id TEXT, symbol_id TEXT NOT NULL, line_start INTEGER)`)
    db.run(`DELETE FROM _res_qname`)
    db.run(`DELETE FROM _res_name`)
    db.run(`DELETE FROM _res_qname_own`)
    db.run(`DELETE FROM _res_name_own_scoped`)
    db.prepare(
      `INSERT OR IGNORE INTO _res_qname (qualified_name, symbol_id, file_id)
       SELECT qualified_name, MIN(id), MIN(file_id) FROM brain_symbol
       WHERE project_id = ? AND qualified_name IS NOT NULL GROUP BY qualified_name`,
    ).run(projectId)
    db.prepare(
      `INSERT OR IGNORE INTO _res_name (name, symbol_id, file_id, cnt)
       SELECT name, id, file_id, COUNT(*) OVER (PARTITION BY name)
       FROM brain_symbol WHERE project_id = ?`,
    ).run(projectId)
    db.prepare(
      `INSERT INTO _res_qname_own (qualified_name, file_id, symbol_id)
       SELECT qualified_name, file_id, MIN(id) FROM brain_symbol
       WHERE project_id = ? AND qualified_name IS NOT NULL GROUP BY qualified_name, file_id`,
    ).run(projectId)
    db.prepare(
      `INSERT INTO _res_name_own_scoped (name, file_id, symbol_id, line_start)
       SELECT name, file_id, id, COALESCE(line_start, 0)
         FROM brain_symbol WHERE project_id = ?`,
    ).run(projectId)
    db.run(`CREATE INDEX IF NOT EXISTS _res_name_idx ON _res_name(name)`)
    db.run(`CREATE INDEX IF NOT EXISTS _res_name_uniq_idx ON _res_name(name, cnt)`)
    db.run(`CREATE INDEX IF NOT EXISTS _res_qname_own_idx ON _res_qname_own(qualified_name, file_id)`)
    db.run(`CREATE INDEX IF NOT EXISTS _res_name_own_scoped_idx ON _res_name_own_scoped(name, file_id)`)

    const scannedRow = db.prepare(
      `SELECT COUNT(*) AS c FROM brain_relationship
        WHERE project_id = ? AND target_symbol_id IS NULL AND target_external IS NOT NULL${scopeClause}`,
    ).get(projectId, ...scopeArgs) as any
    const scanned = Number(scannedRow?.c ?? 0)

    // ── Arm 0: the row's OWN FILE, qualified name, then name ────────────────
    // Both are `is_cross_file = 0` by construction: the declaration is in the
    // row's own file. These run before the project-wide arms for the reason in
    // the docstring above.
    const r0own = db.prepare(`
      UPDATE brain_relationship
      SET target_symbol_id = _res_qname_own.symbol_id,
          is_cross_file = 0
      FROM _res_qname_own
      WHERE brain_relationship.target_external = _res_qname_own.qualified_name
        AND _res_qname_own.file_id = (SELECT file_id FROM brain_symbol WHERE brain_symbol.id = brain_relationship.source_symbol_id LIMIT 1)
        AND ${moduleSpecifierRowSql("brain_relationship")}
        AND brain_relationship.target_symbol_id IS NULL
        AND brain_relationship.target_external IS NOT NULL
        AND brain_relationship.project_id = '${projectId}'${scopeClause}
    `).run(...scopeArgs)

    // RV-B-2: A SAME-FILE NAME MATCH IS NOT A VISIBILITY PROOF.
    //
    // This pass kept ONE symbol per (name, file) — whichever declaration sorted first — and
    // bound EVERY same-file reference to it. Measured on `src/ast/project-index.ts`:
    // `fsharpKindResolver` declares `const visit` at 1002 and calls `visit(node)` at 1020, but
    // the store bound that call to the OTHER `visit` at 1391 — a forward reference 389 lines
    // away, from a function that has never heard of it.
    //
    // A reference resolves to the NEAREST PRECEDING declaration; a following one is used only
    // when nothing precedes it, because declarations hoist and dropping that case would lose
    // real bindings. Keeping every candidate also fixes the older text-comparison defect: the
    // ranking used to pick `MIN(id)` over an id ending in a line number, so it preferred line
    // 100 over line 9.
    //
    // THE SHAPE MATTERS. A first attempt put `brain_relationship.source_symbol_id` directly in
    // the SET subquery's WHERE clause, which SQLite REFUSES — "no such column" — and the throw
    // silently disabled this whole resolver, include-chain included. The source position is
    // materialised in a CTE and joined by row id instead.
    const r0ownName = db.run(`
      WITH src AS (
        SELECT r.id AS rid,
               (SELECT file_id FROM brain_symbol WHERE id = r.source_symbol_id)   AS fid,
               (SELECT line_start FROM brain_symbol WHERE id = r.source_symbol_id) AS sl
          FROM brain_relationship r
         WHERE r.target_symbol_id IS NULL AND r.target_external IS NOT NULL
           AND r.project_id = '${projectId}'${scopeClause}
      )
      UPDATE brain_relationship
      SET target_symbol_id = (
            SELECT c.symbol_id
              FROM _res_name_own_scoped c, src
             WHERE src.rid = brain_relationship.id
               AND c.name = brain_relationship.target_external
               AND c.file_id = src.fid
             ORDER BY
               CASE WHEN c.line_start <= src.sl THEN 0 ELSE 1 END,
               CASE WHEN c.line_start <= src.sl THEN -c.line_start ELSE c.line_start END,
               c.symbol_id
             LIMIT 1
          ),
          is_cross_file = 0,
          metadata = json_set(COALESCE(metadata,'{}'), '$.bindingBasis', 'r2-bare-name-same-file')
      WHERE brain_relationship.target_symbol_id IS NULL
        AND brain_relationship.target_external IS NOT NULL
        AND brain_relationship.project_id = '${projectId}'${scopeClause}
        AND EXISTS (
              SELECT 1 FROM _res_name_own_scoped c, src
               WHERE src.rid = brain_relationship.id
                 AND c.name = brain_relationship.target_external
                 AND c.file_id = src.fid
                 AND ${moduleSpecifierSameFileSql("brain_relationship", "c.file_id")}
            )
    `)

    const r1 = db.prepare(`
      UPDATE brain_relationship
      SET target_symbol_id = _res_qname.symbol_id,
          is_cross_file = CASE
            WHEN ${sourceFileIdSql()} IS NULL OR _res_qname.file_id IS NULL THEN brain_relationship.is_cross_file
            WHEN ${sourceFileIdSql()} <> _res_qname.file_id THEN 1 ELSE 0 END
      FROM _res_qname
      WHERE brain_relationship.target_external = _res_qname.qualified_name
        AND ${moduleSpecifierRowSql("brain_relationship")}
        AND brain_relationship.target_symbol_id IS NULL
        AND brain_relationship.target_external IS NOT NULL
        AND brain_relationship.project_id = '${projectId}'${scopeClause}
    `).run(...scopeArgs)

    const r2 = db.prepare(`
      UPDATE brain_relationship
      SET target_symbol_id = _res_name.symbol_id,
          is_cross_file = CASE
            WHEN ${sourceFileIdSql()} IS NULL OR _res_name.file_id IS NULL THEN brain_relationship.is_cross_file
            WHEN ${sourceFileIdSql()} <> _res_name.file_id THEN 1 ELSE 0 END
      FROM _res_name
      WHERE brain_relationship.target_external = _res_name.name
        AND _res_name.cnt = 1
        AND ${moduleSpecifierRowSql("brain_relationship")}
        AND brain_relationship.target_symbol_id IS NULL
        AND brain_relationship.target_external IS NOT NULL
        AND brain_relationship.project_id = '${projectId}'${scopeClause}
    `).run(...scopeArgs)

    const resolved =
      (Number(r0own?.changes) || 0) +
      (Number(r0ownName?.changes) || 0) +
      (Number(r1?.changes) || 0) +
      (Number(r2?.changes) || 0)
    db.run(`DROP TABLE IF EXISTS _res_qname`)
    db.run(`DROP TABLE IF EXISTS _res_name`)
    db.run(`DROP TABLE IF EXISTS _res_qname_own`)
    db.run(`DROP TABLE IF EXISTS _res_name_own`)
    return { scanned, resolved }
  } catch (e: any) {
    // A store that has not been migrated, or a temp table another pass holds,
    // must not fail an index run over a relationship class that is a bonus.
    try {
      db.run(`DROP TABLE IF EXISTS _res_qname`)
      db.run(`DROP TABLE IF EXISTS _res_name`)
      db.run(`DROP TABLE IF EXISTS _res_qname_own`)
      db.run(`DROP TABLE IF EXISTS _res_name_own`)
    } catch { /* best-effort */ }
    return { scanned: 0, resolved: 0 }
  }
}

/**
 * THE DOTTED/COLON TARGET ARMS — strategies 3, 3b and 3c of the full pass, as a scoped
 * decider.
 *
 * WHY THEY ARE NEEDED HERE
 * A target the analyzer spells as a MEMBER CHAIN or a MODULE:ITEM pair (`A.refTarget`,
 * `a:ref_target_erlang`) is bound by none of the name deciders above: `resolveNameTargets`
 * compares the whole spelling against `name`/`qualified_name`, and a stored `qualified_name`
 * is prefixed with the file stem, so the ordinary `Owner.member` never matches it. The full
 * pass covers these shapes with three stages, in this order:
 *
 *   3   a dotted target by SUFFIX on `qualified_name` (the spelling the store actually holds)
 *   3b  the target's LEAF, when that leaf is declared exactly once in the project
 *   3c  the target's LEAF, RANKED — the target's full name first, then a definition ahead of
 *       a declaration, then the row's own file, then its own language, then the lowest id
 *
 * MEASURED (script/m65/verify-refresh-resolution.ts, lane `erlang`): a caller in `b.erl`
 * naming `a:ref_target_erlang` was bound by a full index to the declaration in `a.erl` and
 * left UNBOUND by an incremental refresh of the caller — the refreshed store held two
 * `calls` rows with no target, and `bb_graph` answered a symbol with two call sites as
 * having none, `truncated: false`. The scoped import planner was asked first and scanned
 * ZERO rows (it is a planner over the import/export surfaces, not over every colon-shaped
 * call), so nothing else in the bounded pass could decide it.
 *
 * Only stages that need the row to be UNRESOLVED apply: the full pass's 3/3b/3c all carry
 * `target_symbol_id IS NULL`, and this port keeps that guard, so it can never re-point a row
 * an earlier decider already decided.
 *
 * The plan is the full pass's, statement for statement (`resolveRelationships` in
 * `src/ast/parallel-indexer.ts`); only the rows WRITTEN are scoped. The drift guard is the
 * 48-lane refreshed-store comparison in the gate named above.
 */
export function resolveDottedTargets(
  db: MinimalDb,
  projectId: string,
  opts: { sourceFileIds?: string[] } = {},
): { scanned: number; resolved: number; byStage: { suffix: number; uniqueLeaf: number; rankedLeaf: number } } {
  const byStage = { suffix: 0, uniqueLeaf: 0, rankedLeaf: 0 }
  const scopeIds = opts.sourceFileIds && opts.sourceFileIds.length > 0 ? opts.sourceFileIds : null
  const scope = ownershipScope(db, projectId, scopeIds ?? undefined, "r")
  const scopeClause = scope.clause
  const scopeArgs = scope.args
  const tables = [
    "_dt_src", "_dt_qsuffix", "_dt_qsuffix_own", "_dt_name", "_dt_leaf", "_dt_best",
  ] as const
  const drop = () => {
    for (const t of tables) {
      try {
        db.run(`DROP TABLE IF EXISTS temp.${t}`)
      } catch {
        /* a temp table another pass holds is not this pass's failure */
      }
    }
  }
  try {
    drop()
    // The scoped row set: unresolved targets that carry a `.` or a `:` — the two shapes the
    // name deciders above cannot bind. Materialised with the source symbol's file and
    // language because the ranking depends on both and neither can be correlated out of a
    // subquery's ORDER BY here.
    db.prepare(
      `CREATE TEMP TABLE _dt_src AS
       SELECT r.id AS rel_id, r.source_symbol_id AS src_id, r.target_external AS full,
              COALESCE(src.file_id, '') AS src_file, COALESCE(sf.language, '') AS src_lang
       FROM brain_relationship r
       LEFT JOIN brain_symbol src ON src.id = r.source_symbol_id
       LEFT JOIN brain_file sf ON sf.id = src.file_id
       WHERE r.project_id = ?
         AND r.target_symbol_id IS NULL
         AND r.target_external IS NOT NULL
         AND (instr(r.target_external, '.') > 0 OR instr(r.target_external, ':') > 0)
         -- REVIEW 2026-12-27 (PY-R2-08): A ROW THE BINDING GATES REFUSED MAY NOT BE RE-BOUND
         -- BY THE IMPORT LANE. applyP02BindingGates unbinds a row carrying the analyzer's
         -- own external claim (isExternalTarget / isStdlib) and tags it
         -- refused-external-claim. resolveDottedTargets runs later (from resolveImportLane
         -- at [8/10]) and selected only target_symbol_id IS NULL, so it re-bound exactly the
         -- rows the gate had just refused — a fresh index of a two-file python project left
         -- from typing import TYPE_CHECKING bound to a local file's TYPE_CHECKING symbol
         -- while carrying the refusal tag. The selector now skips the refused external
         -- claims; the rows stay unresolved (the honest state).
         AND COALESCE(json_extract(COALESCE(r.metadata, '{}'), '$.isExternalTarget'), 0) <> 1
         AND COALESCE(json_extract(COALESCE(r.metadata, '{}'), '$.isStdlib'), 0) <> 1
         AND COALESCE(json_extract(COALESCE(r.metadata, '{}'), '$.bindingPolicy'), '') <> 'refused-external-claim'
         -- A ROW THE BINDING-RESOLUTION PLANNER DETACHED MAY NOT BE RE-BOUND BY A NAME STRATEGY
         -- (JA-067, 2026-12-31). The planner proves the receiver IS an import binding of the row's
         -- own file and the module does NOT publish the member, and detaches with
         -- bindingPolicy refused-dotted-receiver-not-exported (the refused- family, so the census
         -- classifies it by-design). This pass runs LATER (from
         -- resolveImportLane at [8/10]) and selected only target_symbol_id IS NULL, so it
         -- re-bound exactly those rows by their LEAF: measured extends ns.Base -> detach ->
         -- re-bound Base@decoy.js by this pass (probes .tmp-wave4/j67order.mts). By-design
         -- policies are decisions, not gaps; the same guard the refused-external-claim arm
         -- above applies. (Prefix families: refused-/withdrawn-/declined-/suppressed-.)
         AND COALESCE(json_extract(COALESCE(r.metadata, '{}'), '$.bindingPolicy'), '') <> 'refused-dotted-receiver-not-exported'${scopeClause}`,
    ).run(projectId, ...scopeArgs)
    const scanned = Number((db.prepare(`SELECT COUNT(*) AS c FROM _dt_src`).get() as any)?.c ?? 0)
    if (scanned === 0) {
      drop()
      return { scanned: 0, resolved: 0, byStage }
    }
    db.run(`CREATE UNIQUE INDEX temp._dt_src_rel ON _dt_src(rel_id)`)

    // ── stage 3: a DOTTED target, by SUFFIX on qualified_name ──────────────────
    // `ASTEngine.LanguageAnalyzer` is stored as `t0128_engine.ASTEngine.LanguageAnalyzer`,
    // so an exact comparison can never match it; every dot-prefixed truncation of a stored
    // qualified_name is a candidate suffix.
    db.prepare(
      `CREATE TEMP TABLE _dt_qsuffix AS
       WITH RECURSIVE suffixes(suffix, rest, id, file_id) AS (
         SELECT qualified_name, qualified_name, id, file_id
         FROM brain_symbol
         WHERE project_id = ? AND qualified_name IS NOT NULL
         UNION ALL
         SELECT substr(rest, instr(rest, '.') + 1), substr(rest, instr(rest, '.') + 1), id, file_id
         FROM suffixes WHERE instr(rest, '.') > 0
       )
       SELECT suffix, MIN(id) AS symbol_id, MIN(file_id) AS file_id FROM suffixes
       WHERE instr(suffix, '.') > 0 GROUP BY suffix`,
    ).run(projectId)
    db.run(`CREATE INDEX temp._dt_qsuffix_idx ON _dt_qsuffix(suffix)`)
    db.prepare(
      `CREATE TEMP TABLE _dt_qsuffix_own AS
       SELECT suffix, file_id, MIN(symbol_id) AS symbol_id FROM (
         SELECT q.suffix AS suffix, s.file_id AS file_id, s.id AS symbol_id
         FROM brain_symbol s JOIN _dt_qsuffix q ON q.suffix = s.qualified_name
         WHERE s.project_id = ?
       ) GROUP BY suffix, file_id`,
    ).run(projectId)
    db.run(`CREATE UNIQUE INDEX temp._dt_qsuffix_own_key ON _dt_qsuffix_own(suffix, file_id)`)
    const s3own = db.run(
      `UPDATE brain_relationship
       SET target_symbol_id = o.symbol_id, is_cross_file = 0
       FROM _dt_qsuffix_own o
       WHERE brain_relationship.target_external = o.suffix
         AND o.file_id = (SELECT file_id FROM brain_symbol WHERE brain_symbol.id = brain_relationship.source_symbol_id LIMIT 1)
         AND brain_relationship.target_symbol_id IS NULL
         AND instr(brain_relationship.target_external, '.') > 0
         AND ${moduleSpecifierSameFileSql("brain_relationship", "o.file_id")}
         AND brain_relationship.id IN (SELECT rel_id FROM _dt_src)`,
    )
    const s3 = db.run(
      `UPDATE brain_relationship
       SET target_symbol_id = q.symbol_id,
           is_cross_file = CASE
             WHEN ${sourceFileIdSql()} IS NULL OR q.file_id IS NULL THEN brain_relationship.is_cross_file
             WHEN ${sourceFileIdSql()} <> q.file_id THEN 1 ELSE 0 END
       FROM _dt_qsuffix q
       WHERE brain_relationship.target_external = q.suffix
         AND brain_relationship.target_symbol_id IS NULL
         AND instr(brain_relationship.target_external, '.') > 0
         AND ${moduleSpecifierSameFileSql("brain_relationship", "q.file_id")}
         AND brain_relationship.id IN (SELECT rel_id FROM _dt_src)`,
    )
    byStage.suffix = Number(s3own?.changes ?? 0) + Number(s3?.changes ?? 0)

    // ── stage 3b: the target's LEAF, when the project declares that leaf EXACTLY once ──
    db.prepare(
      `CREATE TEMP TABLE _dt_name AS
       SELECT name, MIN(id) AS symbol_id, MIN(file_id) AS file_id, COUNT(*) AS cnt
       FROM brain_symbol WHERE project_id = ? GROUP BY name`,
    ).run(projectId)
    db.run(`CREATE UNIQUE INDEX temp._dt_name_key ON _dt_name(name)`)
    // A PATH IS NOT A MEMBER CHAIN, and the guard is the full pass's `extractLeaf`, SEGMENT
    // FOR SEGMENT — which is not the same test as "does the whole spelling contain a slash".
    // `extractLeaf` splits on ':' first and applies the path test to the LAST COLON SEGMENT,
    // so `./A.svelte:A` (a file-level import whose item is `A`) reduces to `A`, while
    // `synthetic/main.zig` (a file path, no colon) keeps its whole spelling and is left for a
    // file claim rather than binding to a symbol named after its extension. Applying the test
    // to the whole spelling instead was MEASURED here as a seam gap: the gate's `svelte` and
    // `vue` lanes kept their module-path `imports` row unbound after a refresh while a full
    // index bound it (`script/m65/verify-refresh-resolution.ts`).
    // The reduction is computed in JS because SQLite has no "after the last occurrence"
    // function, and a correlated expression here is the shape that made the full pass's first
    // version of stage 3 cost 68 s.
    db.run(`CREATE TEMP TABLE IF NOT EXISTS _dt_leaf (full TEXT, leaf TEXT)`)
    db.run(`DELETE FROM _dt_leaf`)
    const distinctFulls = db.prepare(`SELECT DISTINCT full FROM _dt_src`).all() as Array<{ full: string }>
    const insertLeaf = db.prepare(`INSERT INTO _dt_leaf (full, leaf) VALUES (?, ?)`)
    for (const { full } of distinctFulls) {
      const lastColon = String(full).split(":").pop() ?? ""
      if (lastColon.length === 0) continue
      if (lastColon.includes("/") || lastColon.includes("\\")) continue
      const leaf = lastColon.split(".").pop()
      if (leaf && leaf.length > 0) insertLeaf.run(full, leaf)
    }
    let uniqueLeaf = 0
    const uniq = db.prepare(
      `UPDATE brain_relationship
       SET target_symbol_id = n.symbol_id,
           is_cross_file = CASE
             WHEN ${sourceFileIdSql()} IS NULL OR n.file_id IS NULL THEN brain_relationship.is_cross_file
             WHEN ${sourceFileIdSql()} <> n.file_id THEN 1 ELSE 0 END
       FROM _dt_name n, _dt_leaf l
       WHERE l.full = brain_relationship.target_external
         AND n.name = l.leaf
         AND n.cnt = 1
         AND brain_relationship.target_symbol_id IS NULL
         AND ${moduleSpecifierRowSql("brain_relationship")}
         AND brain_relationship.id IN (SELECT rel_id FROM _dt_src)`,
    ).run()
    uniqueLeaf += Number(uniq?.changes ?? 0)
    byStage.uniqueLeaf = uniqueLeaf

    // ── stage 3c: the same LEAF, RANKED (the full name first, then definition-before-
    // declaration, then the row's own file, then its own language, then the lowest id) ──
    //
    // ── C6 / THE WINDOW IS GONE, AND THE RANKING IS UNCHANGED ──
    //
    // The shape here was `ROW_NUMBER() OVER (PARTITION BY r.target_external,
    // r.source_symbol_id ORDER BY …)` over a join of every unresolved dotted-target edge
    // to every symbol named `full` OR `leaf`. That is the SAME defect as the full pass's
    // `_res_best` (ledger C1), one file over: SQLite plans it as
    // `USE TEMP B-TREE FOR ORDER BY`, i.e. it MATERIALISES AND SORTS the whole R × C
    // fan-out before keeping R rows.
    //
    // `r.id IN (SELECT rel_id FROM _dt_src)` is NOT a bound on this. `_dt_src` is built
    // with `${scopeClause}`, and on an UNSCOPED run (a plain `bb index --post`, or any
    // full index) that clause is the empty string — so the scoped set IS the whole
    // unresolved dotted population, which is the same population that needed ~50 GB of
    // transient storage and failed the run with SQLITE_FULL. The subquery bounds an
    // INCREMENTAL run; it does nothing for the full pass. This never fired before only
    // because the pipeline died at `_res_best` first and never reached this statement.
    //
    // Replaced by the same three-lookup plan the full pass uses, whose equivalence to the
    // window form is measured rather than argued (`.tmp-probe/probe-c6-sample.mjs`, the
    // mirror of the C1 probe). The argument, applied to THIS ordering:
    //
    //   key1 `(s.name = m.full) DESC` — constant FOR A GIVEN NAME, so it decides which
    //        NAME wins, per target: the name `full` when any symbol carries it, else the
    //        name `leaf`. The window computed this per row; it is a function of the edge's
    //        target alone (`_dt_pickname`).
    //   key2 `COALESCE(is_declaration,0) ASC` — depends on the NAME, not the edge, so
    //        one GROUP BY gives the winning tier per name (`_dt_tier`).
    //   key3 same source FILE DESC — within one file the language key cannot reorder
    //        candidates (a file has one language), so the winner there is the lowest id
    //        at the winning tier (`_dt_bf`).
    //   key4 same source LANGUAGE DESC — same argument one level out (`_dt_bl`).
    //   key5 `s.id ASC` — the total tiebreak (`_dt_ba`).
    //
    // The pick is therefore one of exactly three candidates, each a lookup on a UNIQUE
    // index, and the intermediate is bounded by the SYMBOL table instead of by
    // edges × candidates. Numeric detail that must not drift: key4 compared
    // `f.language = (SELECT …)`, and that subquery yields NULL when the source symbol is
    // missing (sourceless rows are 15.3% of this index, ledger D5) — NULL matches nothing,
    // so `_dt_bl` keeps RAW languages and the join uses `bl.lang = src_lang`, NOT a
    // COALESCEd bucket. A COALESCE there would let an '' bucket claim rows the window left
    // to key5, silently changing which symbol an edge binds to.
    db.run(`DROP TABLE IF EXISTS temp._dt_best`)
    db.run(`DROP TABLE IF EXISTS temp._dt_pickname`)
    db.run(`DROP TABLE IF EXISTS temp._dt_tier`)
    db.run(`DROP TABLE IF EXISTS temp._dt_bf`)
    db.run(`DROP TABLE IF EXISTS temp._dt_bl`)
    db.run(`DROP TABLE IF EXISTS temp._dt_ba`)
    db.prepare(
      `CREATE TEMP TABLE _dt_pickname AS
       SELECT m.full AS full,
              CASE WHEN EXISTS (SELECT 1 FROM brain_symbol s
                                WHERE s.project_id = ? AND s.name = m.full)
                   THEN m.full ELSE m.leaf END AS pick_name
       FROM _dt_leaf m`,
    ).run(projectId)
    db.run(`CREATE UNIQUE INDEX temp._dt_pickname_key ON _dt_pickname(full)`)
    db.prepare(
      `CREATE TEMP TABLE _dt_tier AS
       SELECT name, MIN(COALESCE(is_declaration, 0)) AS tier
       FROM brain_symbol WHERE project_id = ? GROUP BY name`,
    ).run(projectId)
    db.run(`CREATE UNIQUE INDEX temp._dt_tier_name ON _dt_tier(name)`)
    db.prepare(
      `CREATE TEMP TABLE _dt_bf AS
       SELECT s.name AS name, s.file_id AS file_id, MIN(s.id) AS symbol_id
       FROM brain_symbol s
       JOIN _dt_tier t ON t.name = s.name AND t.tier = COALESCE(s.is_declaration, 0)
       WHERE s.project_id = ?
       GROUP BY s.name, s.file_id`,
    ).run(projectId)
    db.run(`CREATE UNIQUE INDEX temp._dt_bf_key ON _dt_bf(name, file_id)`)
    db.prepare(
      `CREATE TEMP TABLE _dt_bl AS
       SELECT s.name AS name, f.language AS lang, MIN(s.id) AS symbol_id
       FROM brain_symbol s
       JOIN _dt_tier t ON t.name = s.name AND t.tier = COALESCE(s.is_declaration, 0)
       JOIN brain_file f ON f.id = s.file_id
       WHERE s.project_id = ? AND f.language IS NOT NULL
       GROUP BY s.name, f.language`,
    ).run(projectId)
    db.run(`CREATE UNIQUE INDEX temp._dt_bl_key ON _dt_bl(name, lang)`)
    db.prepare(
      `CREATE TEMP TABLE _dt_ba AS
       SELECT s.name AS name, MIN(s.id) AS symbol_id
       FROM brain_symbol s
       JOIN _dt_tier t ON t.name = s.name AND t.tier = COALESCE(s.is_declaration, 0)
       WHERE s.project_id = ?
       GROUP BY s.name`,
    ).run(projectId)
    db.run(`CREATE UNIQUE INDEX temp._dt_ba_key ON _dt_ba(name)`)
    // The three LEFT JOINs are the plan. `IS NOT NULL` on the pick is load-bearing for the
    // same reason it is in the I13 pass: the apply step is `UPDATE … FROM _dt_best`, so a row
    // carrying a NULL target would write NULL over an edge an earlier strategy already
    // resolved and silently un-bind it.
    db.prepare(
      `CREATE TEMP TABLE _dt_best AS
       SELECT DISTINCT
              src.full AS full,
              src.src_id AS src_id,
              COALESCE(bf.symbol_id, bl.symbol_id, ba.symbol_id) AS symbol_id,
              tgt.file_id AS symbol_file
       FROM _dt_src src
       JOIN _dt_pickname p ON p.full = src.full
       LEFT JOIN _dt_bf bf ON bf.name = p.pick_name AND bf.file_id = src.src_file
       LEFT JOIN _dt_bl bl ON bl.name = p.pick_name AND bl.lang = src.src_lang
       LEFT JOIN _dt_ba ba ON ba.name = p.pick_name
       LEFT JOIN brain_symbol tgt ON tgt.id = COALESCE(bf.symbol_id, bl.symbol_id, ba.symbol_id)
       WHERE COALESCE(bf.symbol_id, bl.symbol_id, ba.symbol_id) IS NOT NULL`,
    ).run()
    db.run(`DROP TABLE IF EXISTS temp._dt_tier`)
    db.run(`DROP TABLE IF EXISTS temp._dt_bf`)
    db.run(`DROP TABLE IF EXISTS temp._dt_bl`)
    db.run(`DROP TABLE IF EXISTS temp._dt_ba`)
    db.run(`CREATE INDEX temp._dt_best_idx ON _dt_best(full, src_id)`)
    const ranked = db.prepare(
      `UPDATE brain_relationship
       SET target_symbol_id = b.symbol_id,
           is_cross_file = CASE
             WHEN ${sourceFileIdSql()} IS NULL OR b.symbol_file IS NULL THEN brain_relationship.is_cross_file
             WHEN ${sourceFileIdSql()} <> b.symbol_file THEN 1 ELSE 0 END
       FROM _dt_best b
       WHERE b.full = brain_relationship.target_external
         AND b.src_id IS brain_relationship.source_symbol_id
         AND brain_relationship.target_symbol_id IS NULL
         AND brain_relationship.target_external IS NOT NULL
         AND brain_relationship.project_id = ?`,
    ).run(projectId)
    byStage.rankedLeaf = Number(ranked?.changes ?? 0)

    const resolved = byStage.suffix + byStage.uniqueLeaf + byStage.rankedLeaf

    // ── THE CLOJURE `ns/name` ARM RUNS LAST, AND IT RUNS HERE ON PURPOSE ─────────────────────────
    //
    // MEASURED: this function ALREADY binds `cljs.env/with-compiler-env` — 170 of 170 on a store
    // copy, with the real statements — and the store still holds 0 of them, because the row carries
    // the analyzer's `strict-absent` claim (`isExternalTarget: 1`) and the DEFERRED
    // `applyP02BindingGates` pass refuses it afterwards. The claim's own precondition is "the
    // project declares nothing with this name"; for these rows the project declares it exactly once.
    //
    // So the repair has to do two things at once — make the binding, AND retire the false claim that
    // would otherwise destroy it one step later. That is a single decision (they are the same fact),
    // so it is one call. It is placed at the END of this pass so it sees the bindings the arms above
    // produced and CONFIRMS them rather than competing with them.
    //
    // It is a no-op for every lane that emits no `strict-absent` claim: the population query is
    // keyed on the claim's own two keys, so a project with no such row scans 0.
    // See `clojure-qualified-binding.ts` for the whole measurement and the three guards.
    try {
      applyClojureQualifiedExactBindings(db, projectId, opts)
    } catch (e: any) {
      if (process.env.BB_DEBUG_DOTTED === "1") console.error("clojure qualified exact arm failed:", e?.message)
    }

    drop()
    return { scanned, resolved, byStage }
  } catch (e: any) {
    if (process.env.BB_DEBUG_DOTTED === "1") console.error("resolveDottedTargets failed:", e?.message)
    drop()
    return { scanned: 0, resolved: 0, byStage }
  }
}

/**
 * THE BARE-NAME RANKED ARM — the full pass's `_i13_pick` plan, as a scoped decider.
 *
 * WHY IT EXISTS, AND WHY IT IS HERE RATHER THAN IN THE FULL PASS
 * The full pass resolves a bare-name edge (no `.` and no `:`) by a RANKING, not by
 * uniqueness: the minimum declaration tier first (`is_declaration = 0`, so a
 * DEFINITION beats a prototype — #612), then the row's own file, then the row's own
 * language, then the lowest id. `resolveNameTargets` above binds a bare name only when
 * the whole project holds exactly one candidate, so every shape with a prototype and
 * its definition — the ordinary C, C++, Objective-C and header-split form — was out of
 * its reach, and so was every name declared twice for any other reason.
 *
 * MEASURED (script/m65/verify-refresh-resolution.ts, lane `c`): a two-file fixture whose
 * caller names a function declared in `a.h` and defined in `a.c` was bound by the full
 * index to `a.c` (the definition) and left UNBOUND by an incremental refresh of the
 * caller — `bb_graph` then answered 0 callers with `truncated: false` for a symbol with
 * two call sites, while a full index of the same source answered 2. The bounded pass had
 * run the shared deciders for that row and they had declined it, because the decision
 * the full pass makes for that row lives in the `_i13_pick` plan and nowhere else. This
 * function is that decision, factored out so there is ONE implementation of it.
 *
 * THE RANKING IS THE FULL PASS'S, STATEMENT FOR STATEMENT (see
 * `resolveRelationships` in `src/ast/parallel-indexer.ts`, whose `_i13_*` plan is
 * whole-project and whose result this reproduces on a scope). What differs is only the
 * SCOPE: `sourceFileIds` restricts the rows WRITTEN to the files a bounded run owns.
 * Every lookup it reads (`tier`, `best_file`, `best_lang`, `best_any`) is built from the
 * complete symbol table either way, so the decision does not depend on the scope — which
 * is the whole point of a scoped decider rather than a second rule set.
 *
 * DRIFT. Two implementations of one ranking is exactly what this file exists to prevent,
 * and the guard is a measurement rather than a comment: the gate named above compares the
 * refreshed store's whole edge state against a full index of the same source, for each of
 * the fleet's 48 lanes (its lane set is read from `src/ast/real-*-analyzer.ts`), so a
 * divergence between this plan and the full pass's is a FAILING CHECK on the lane whose
 * fixture exposes it, not a silent difference.
 *
 * `contains` is excluded for the same reason the full pass excludes it: its target is
 * pinned to the edge's own line rather than to a name, and re-picking it by name would
 * discard the pin.
 */
export function resolveRankedBareNameTargets(
  db: MinimalDb,
  projectId: string,
  opts: { sourceFileIds?: string[] } = {},
): { scanned: number; resolved: number } {
  const scopeIds = opts.sourceFileIds && opts.sourceFileIds.length > 0 ? opts.sourceFileIds : null
  // The two-arm ownership predicate, identical in shape to `resolveNameTargets`': the
  // source SYMBOL's file for an attributed row, and the target's declaring file for a
  // FILE-level row (whose `source_symbol_id` is NULL, so nothing else in the row names
  // its owner). `?` per id, the same spelling the sibling deciders use.
  const scope = ownershipScope(db, projectId, scopeIds ?? undefined, "r")
  const scopeClause = scope.clause
  const scopeArgs = scope.args
  const tables = ["_rn_src", "_rn_tier", "_rn_best_file", "_rn_best_lang", "_rn_best_any", "_rn_pick"] as const
  const drop = () => {
    for (const t of tables) {
      try {
        db.run(`DROP TABLE IF EXISTS temp.${t}`)
      } catch {
        /* a temp table another pass holds is not this pass's failure */
      }
    }
  }
  try {
    drop()
    // The source file and language the ranking depends on, materialised once, for the
    // rows this run owns — and ONLY for them: the aggregate tables below are read-only
    // and the apply step joins this table, so nothing outside the scope can be written.
    db.prepare(
      `CREATE TEMP TABLE _rn_src AS
       SELECT r.id AS rel_id, src.file_id AS src_file, COALESCE(sf.language, '') AS src_lang
       FROM brain_relationship r
       LEFT JOIN brain_symbol src ON src.id = r.source_symbol_id
       LEFT JOIN brain_file sf ON sf.id = src.file_id
       WHERE r.project_id = ?
         AND r.relationship_type <> 'contains'
         AND r.target_external IS NOT NULL
         AND instr(r.target_external, '.') = 0
         AND instr(r.target_external, ':') = 0
         AND ${moduleSpecifierRowSql("r")}${scopeClause}`,
    ).run(projectId, ...scopeArgs)
    const scanned = Number(
      (db.prepare(`SELECT COUNT(*) AS c FROM _rn_src`).get() as any)?.c ?? 0,
    )
    if (scanned === 0) {
      drop()
      return { scanned: 0, resolved: 0 }
    }
    db.run(`CREATE UNIQUE INDEX temp._rn_src_rel ON _rn_src(rel_id)`)
    // (1) The winning declaration tier per name. A DEFINITION (0) outranks a
    // declaration (1), which is #612's rule and the one that decides a
    // prototype/definition pair.
    db.prepare(
      `CREATE TEMP TABLE _rn_tier AS
       SELECT name, MIN(COALESCE(is_declaration, 0)) AS tier
       FROM brain_symbol WHERE project_id = ?
       GROUP BY name`,
    ).run(projectId)
    db.run(`CREATE UNIQUE INDEX temp._rn_tier_name ON _rn_tier(name)`)
    // (2a) lowest id at the minimum tier, within one file.
    db.prepare(
      `CREATE TEMP TABLE _rn_best_file AS
       SELECT s.name AS name, s.file_id AS file_id, MIN(s.id) AS symbol_id
       FROM brain_symbol s
       JOIN _rn_tier t ON t.name = s.name AND t.tier = COALESCE(s.is_declaration, 0)
       WHERE s.project_id = ?
       GROUP BY s.name, s.file_id`,
    ).run(projectId)
    db.run(`CREATE UNIQUE INDEX temp._rn_best_file_key ON _rn_best_file(name, file_id)`)
    // (2b) lowest id at the minimum tier, within one language. The key is the COALESCEd
    // language, so the '' bucket exists and '' matches '', the same comparison the full
    // pass's window key made.
    db.prepare(
      `CREATE TEMP TABLE _rn_best_lang AS
       SELECT s.name AS name, COALESCE(f.language, '') AS lang, MIN(s.id) AS symbol_id
       FROM brain_symbol s
       JOIN _rn_tier t ON t.name = s.name AND t.tier = COALESCE(s.is_declaration, 0)
       LEFT JOIN brain_file f ON f.id = s.file_id
       WHERE s.project_id = ?
       GROUP BY s.name, COALESCE(f.language, '')`,
    ).run(projectId)
    db.run(`CREATE UNIQUE INDEX temp._rn_best_lang_key ON _rn_best_lang(name, lang)`)
    // (2c) lowest id at the minimum tier, no further preference.
    db.prepare(
      `CREATE TEMP TABLE _rn_best_any AS
       SELECT s.name AS name, MIN(s.id) AS symbol_id
       FROM brain_symbol s
       JOIN _rn_tier t ON t.name = s.name AND t.tier = COALESCE(s.is_declaration, 0)
       WHERE s.project_id = ?
       GROUP BY s.name`,
    ).run(projectId)
    db.run(`CREATE UNIQUE INDEX temp._rn_best_any_key ON _rn_best_any(name)`)
    // The pick. The three LEFT JOINs ARE the ranking (own file, then own language, then
    // anything), and the `IS NOT NULL` filter on the COALESCE is load-bearing: the apply
    // step writes this table's target, so a pick row carrying NULL would write NULL over
    // a target an earlier strategy had already resolved. `_rn_best_any` holds a row for
    // every name the project declares, so the COALESCE is NULL exactly when no symbol
    // carries the target name — the no-candidate case.
    db.prepare(
      `CREATE TEMP TABLE _rn_pick AS
       SELECT t.rel_id AS rel_id,
              COALESCE(bf.symbol_id, bl.symbol_id, ba.symbol_id) AS target_symbol_id,
              CASE WHEN bf.symbol_id IS NOT NULL THEN 'file'
                   WHEN bl.symbol_id IS NOT NULL THEN 'lang'
                   ELSE 'any' END AS best_tier
       FROM _rn_src t
       JOIN brain_relationship r ON r.id = t.rel_id
       LEFT JOIN _rn_best_file bf ON bf.name = r.target_external AND bf.file_id = t.src_file
       LEFT JOIN _rn_best_lang bl ON bl.name = r.target_external AND bl.lang = t.src_lang
       LEFT JOIN _rn_best_any  ba ON ba.name = r.target_external
       WHERE r.project_id = ?
         AND COALESCE(bf.symbol_id, bl.symbol_id, ba.symbol_id) IS NOT NULL`,
    ).run(projectId)
    db.run(`CREATE UNIQUE INDEX temp._rn_pick_rel ON _rn_pick(rel_id)`)
    // ── IDX-014: THE RANKED ARM MUST RECORD WHICH STRATEGY BOUND THE ROW ──────────────
    //
    // `resolveNameTargets` above stamps `r2-bare-name-same-file` on its same-file arm, and
    // `resolveImportTargets` stamps its own arms. THIS arm did not stamp anything — so a row
    // bound here carried NO `bindingBasis`, and `binding_quality` (a VIRTUAL generated column
    // over that key) fell to `BINDING_QUALITY_UNKNOWN` = 200, which sorts LAST in
    // `BINDING_QUALITY_ORDER_BY` — the ORDER BY both `rich_hover.ts` and `navigation.ts` use.
    //
    // MEASURED, and it is why this is a defect rather than untidiness: this arm is reached by
    // the BOUNDED INCREMENTAL pass (`reindexFilesParallel` does not run the full strategy
    // ladder), so a reindex of a file whose BYTES DID NOT CHANGE — an mtime touch — replaced
    // rows that a full build had at `r2-bare-name-same-file` (85) with rows at 200. The index
    // then depended on the SEQUENCE OF OPERATIONS that produced it rather than on the TREE,
    // which is precisely the property the bb_index lane exists to prove. Reproduced at 4 of 5
    // rows on a two-file fixture and 6 of 72 on a twelve-file one.
    //
    // The name states the mechanism, exactly as the eager insert's comment requires: this arm
    // picks the best-ranked BARE-NAME candidate (`_rn_best_file` -> `_rn_best_lang` ->
    // `_rn_best_any`), preferring the row's own file, then its own language, then any.
    // `structural-declared-both-ends` (160) would be a LIE here — that tier means the analyzer
    // named both ends and no name guess occurred, which is the opposite of what this arm does.
    // Keeping the two strategies distinguishable is the whole point of the column.
    const applied = db.run(
      `UPDATE brain_relationship
       SET target_symbol_id = p.target_symbol_id,
           metadata = json_set(
             COALESCE(brain_relationship.metadata, '{}'),
             '$.bindingBasis',
             CASE WHEN p.best_tier = 'file' THEN 'r2-bare-name-same-file'
                  ELSE 'r2-bare-name' END
           )
       FROM _rn_pick p
       WHERE brain_relationship.id = p.rel_id`,
    )
    const resolved = Number(applied?.changes ?? 0)
    // The target these rows now hold is not necessarily the one an earlier strategy
    // picked, so `is_cross_file` is recomputed for the scoped bare-name population — the
    // same step, on the same population restricted to this run, that the full pass runs
    // whole-project.
    //
    // IDX-017: this step used to INNER JOIN the SOURCE symbol, so every FILE-LEVEL row
    // (source_symbol_id IS NULL — `exports`, file-level `imports`/`calls`/`uses`) was
    // excluded from the recompute and kept whatever the insert had written. The insert
    // forced 0 when the source had no symbol, so a genuinely cross-file re-export stayed
    // claiming "same file" through every incremental run. The source FILE is known for a
    // file-level row (its `source_external`), so the target join is the only one needed and
    // the source side goes through the shared derivation instead.
    db.prepare(
      `UPDATE brain_relationship
       SET is_cross_file = CASE
             WHEN ${sourceFileIdSql()} IS NULL OR t.file_id IS NULL THEN brain_relationship.is_cross_file
             WHEN ${sourceFileIdSql()} <> t.file_id THEN 1 ELSE 0 END
       FROM brain_symbol t
       WHERE t.id = brain_relationship.target_symbol_id
         AND brain_relationship.project_id = ?
         AND brain_relationship.id IN (SELECT rel_id FROM _rn_src)`,
    ).run(projectId)
    drop()
    return { scanned, resolved }
  } catch (e: any) {
    // A store that has not been migrated, or a temp table another pass holds, must not
    // fail an index run over a relationship class that is a bonus.
    drop()
    return { scanned: 0, resolved: 0 }
  }
}

/**
 * Resolve the `<module>:<item>` import edges this project left unresolved.
 * Safe to call when there is nothing to do; never throws into the caller.
 *
 * `opts.onlyRowIds` restricts the call to a caller-supplied row set. It exists
 * for the bounded incremental pass, which must make the SAME decisions as the
 * full pass — the modules/symbols/exports tables it reads are project-wide
 * either way, and a second copy of these rules is exactly what this file was
 * factored out to prevent — while writing only the rows its own run re-stored,
 * so a `--changed` run cannot silently resolve rows in files it never touched.
 * Absent = the whole project (the full pass).
 *
 * `opts.onlySourceFileIds` is the same scope expressed as the set of files whose
 * rows this run OWNS — the bounded pass's spelling, because it knows the files
 * it re-stored and not their row ids (the store creates those). The row's own
 * file is recovered by `loadImportInputs` (source symbol, id anchor, or path).
 * The two scopes are alternatives; either alone, or both together.
 */

// ────────────────────────────────────────────────────────────────────────────────────────────
// THE FILE CLAIM, ENFORCED AS A BINDING RULE (see the call site for the measured defect).
// ────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The one reading of `metadata.importProjectFile` in this file. The key is an ARRAY in the
 * conserved lanes (`file-claim-resolution.ts` states the contract) and a BARE STRING in the lua
 * lane (`real-lua-analyzer.ts:1418` writes `importProjectFile: fileClaim`), so both spellings are
 * read. Returns `null` for anything that is not a non-empty path — a row whose claim is absent,
 * empty or of an unknown JSON type states nothing about a file.
 */
export function importProjectFileClaim(metadata: unknown): string | null {
  const raw = (metadata as { importProjectFile?: unknown } | null | undefined)?.importProjectFile
  const first = Array.isArray(raw) ? raw[0] : raw
  if (typeof first !== "string") return null
  const trimmed = first.trim()
  return trimmed.length > 0 ? trimmed : null
}

/**
 * Bind every claiming row to the file its analyzer named, or detach it.
 *
 * Runs AFTER the planner and BEFORE the diagnostic classification, so the reason counts below
 * describe the population the claim rule did not decide rather than a population it silently
 * rewrote. Writes only `target_symbol_id`, `is_cross_file` and two metadata keys; the claim
 * itself (`importProjectFile`) is left exactly as the analyzer wrote it, because it is the
 * evidence this pass is enforcing, not a value this pass produces.
 */
export function applyImportFileClaims(
  db: MinimalDb,
  projectId: string,
  files: ImportResolutionInputs["files"],
  symbols: ImportResolutionInputs["symbols"],
  scope: { onlyRowIds?: Set<string>; onlySourceFileIds?: string[] } = {},
  out: ImportResolutionOutcome = { scanned: 0, resolved: 0, byReason: {}, claimsBound: 0, claimsHonoured: 0, claimsDetached: 0 },
): ImportResolutionOutcome {
  const bump = (k: string) => { out.byReason[k] = (out.byReason[k] ?? 0) + 1 }
  // ── THE ROW SET IS THE CLAIMED POPULATION, NOT THE UNBOUND ONE ─────────────────────────────
  //
  // This arm exists to REFUTE a binding, so it must see rows that ALREADY carry a target: the
  // defect is a bound row whose target contradicts its own metadata. `resolveImportTargets`'s
  // `rows` are only the unbound ones, so the population is read here, on the same predicate the
  // analyzer writes (`metadata.importProjectFile IS NOT NULL`) plus the same bounded-run scope.
  const rowIds = scope.onlyRowIds
  const scoped = ownershipScope(db, projectId, scope.onlySourceFileIds, "r")
  const projected = db.prepare(
    `SELECT r.id AS id, r.target_external AS target_external, r.metadata AS metadata,
            r.target_symbol_id AS currentTarget, ss.file_id AS sourceFileId
      FROM brain_relationship r
      LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
      WHERE r.project_id = ?
        AND r.relationship_type = 'imports'
        AND json_extract(COALESCE(r.metadata, '{}'), '$.importProjectFile') IS NOT NULL${scoped.clause}`,
  ).all(projectId, ...scoped.args) as ImportTargetRow[]
  for (const r of projected) {
    if (typeof r.metadata === "string") {
      try { r.metadata = JSON.parse(r.metadata) } catch { r.metadata = null }
    }
  }
  const rows = rowIds ? projected.filter((r) => rowIds.has(r.id)) : projected
  const fileIdByRel = new Map<string, string>()
  for (const f of files) fileIdByRel.set(String(f.relativePath), String(f.fileId))
  const fileIdBySymbol = new Map<string, string>()
  for (const s of symbols) fileIdBySymbol.set(String(s.symbolId), String(s.fileId))
  /** file id -> its file-identity symbols (module preferred) and its symbols by name. */
  const identityByFile = new Map<string, string[]>()
  const namespaceByFile = new Map<string, string[]>()
  const byFileAndName = new Map<string, string[]>()
  const fileLanguage = new Map<string, string>()
  for (const f of files) fileLanguage.set(String(f.fileId), String(f.language ?? "").toLowerCase())
  for (const s of symbols) {
    const fid = String(s.fileId)
    const type = String((s as { symbolType?: string }).symbolType ?? "")
    if (type === FILE_DEPENDENCY_SYMBOL_TYPES[0]) {
      const a = identityByFile.get(fid) ?? []
      a.push(String(s.symbolId))
      identityByFile.set(fid, a)
    } else if (type === FILE_DEPENDENCY_SYMBOL_TYPES[1]) {
      const a = namespaceByFile.get(fid) ?? []
      a.push(String(s.symbolId))
      namespaceByFile.set(fid, a)
    }
    const key = `${fid}\u0000${String(s.name)}`
    const b = byFileAndName.get(key) ?? []
    b.push(String(s.symbolId))
    byFileAndName.set(key, b)
  }

  const update = db.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?,
            is_cross_file = CASE WHEN ? IS NOT NULL AND ? != (
                  SELECT file_id FROM brain_symbol WHERE id = ?
                ) THEN 1 ELSE 0 END,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingBasis', 'import-project-file',
              '$.bindingEvidence', ?)
      WHERE id = ?`,
  )
  const detach = db.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL,
            metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingBasis', 'import-project-file',
              '$.bindingEvidence', ?)
      WHERE id = ?`,
  )
  const KEEP_EVIDENCE =
    "the analyzer statted this import's module file on disk and recorded it as metadata.importProjectFile, so the binding is the file the source names; a same-named symbol in another file is a name coincidence and is never the target"
  const DROP_EVIDENCE =
    "the analyzer statted this import's module file on disk and recorded it as metadata.importProjectFile, so a target that resolved into a DIFFERENT file is refuted by the row's own evidence; it is detached rather than re-pointed, because no other file is claimed and a same-named symbol elsewhere is a coincidence"

  for (const row of rows) {
    const claim = importProjectFileClaim(row.metadata)
    if (claim === null) continue
    const claimedFileId = fileIdByRel.get(claim)
    // A CLAIM THIS STORE CANNOT CHECK IS NOT EVIDENCE ABOUT WHICH FILE. The analyzer statted the
    // path on the filesystem; this index may not hold it (unadmitted extension, skipped file).
    // Forcing a row here would be the mirror of the defect, so the row is left to the other arms.
    if (claimedFileId === undefined) { bump("file-claim-names-no-indexed-file"); continue }

    // A ROW ALREADY POINTING INTO ITS CLAIMED FILE IS CORRECT AND IS LEFT ALONE, whatever basis
    // it carries — this pass exists to refute a CROSS-FILE answer, not to re-label a right one.
    const current = row.currentTarget ?? null
    if (current !== null && fileIdBySymbol.get(String(current)) === claimedFileId) {
      bump("file-claim-already-honoured")
      out.claimsHonoured++
      continue
    }

    const module = identityByFile.get(claimedFileId) ?? []
    const namespace = namespaceByFile.get(claimedFileId) ?? []
    const identity = module.length > 0 ? module : namespace
    let target: string | null = null
    if (identity.length === 1) {
      target = identity[0]!
    } else if (identity.length === 0) {
      const leaf = String(row.target_external ?? "").split(/[.:]/).filter((s) => s.length > 0).pop() ?? ""
      if (leaf.length > 0) {
        const hits = byFileAndName.get(`${claimedFileId}\u0000${leaf}`) ?? []
        if (hits.length === 1) target = hits[0]!
      }
    }

    try {
      if (target !== null && target !== current) {
        const r = update.run(target, claimedFileId, claimedFileId, target, KEEP_EVIDENCE, row.id)
        if (Number((r as { changes?: number })?.changes ?? 0) > 0) { out.claimsBound++; out.resolved++ }
      } else if (target === null && current !== null) {
        const r = detach.run(DROP_EVIDENCE, row.id)
        if (Number((r as { changes?: number })?.changes ?? 0) > 0) out.claimsDetached++
      } else {
        // No in-file identity and no unique leaf: the row keeps the target it has only when it
        // is already in the claimed file (handled above), so this branch is the NULL/NULL pair.
        bump("file-claim-no-identity-in-claimed-file")
      }
    } catch {
      // one bad row must not abandon the pass
    }
  }

  // ── THE REFUTATION ARM: A MODULE THE CORPUS DOES NOT CONTAIN CANNOT BE BOUND ACROSS FILES ─────
  //
  // The loop above decides rows that CARRY a claim. A module the corpus does not contain has no
  // claim to enforce (the analyzer writes `importProjectFile` only where it statted a file on
  // disk), so it falls through here — and the name arms then bind it by leaf collision:
  //
  //   require("ffi")        in lua/plenary/path.lua     -> the `ffi` LOCAL in lua/plenary/strings.lua
  //   require("jit.profile")in lua/plenary/profile/p.lua -> `profile` in lua/plenary/profile.lua
  //
  // Both are WRONG, and worse than unbound: the store asserts a dependency the source does not
  // have. `ffi` and `jit` are LuaJIT's own modules and `plenary/profile/p.lua` requires LuaJIT's
  // profiler, not this project's.
  //
  // THE RULE: a `lua_require` row that the NAME arms bound ACROSS FILES, and whose module the store
  // cannot corroborate with a claim, has no evidence for a file — so its target is detached. This is
  // deliberately narrow, and each clause is load-bearing:
  //   · `lua_require` only              — see `moduleSpecifierRowSql`'s scope note.
  //   · claim IS NULL only              — a row that HAS a claim was already decided above; a claim
  //                                       the store cannot check is still evidence, and re-deciding
  //                                       it here would be the mirror of the defect.
  //   · cross-file only                 — the same-file `local x = require("y")` alias is preserved.
  //   · basis IS a name arm             — a STRUCTURAL basis means the analyzer named both ends
  //                                       (`structural-declared-both-ends`), which is not a guess.
  //
  // MEASURED on the lua store: 3 such rows (`ffi` x2, `jit.profile` x1), all three the oracle's
  // ARM 3 control population.
  try {
    const knownPaths = files.map((f) => String(f.relativePath))
    const fileRelById = new Map<string, string>()
    for (const f of files) fileRelById.set(String(f.fileId), String(f.relativePath))
    // ── `is_cross_file` IS NOT READ HERE, AND THAT IS THE POINT ─────────────────────────────────
    //
    // The predicate would be the obvious one and it is WRONG on exactly this population. Every
    // `lua_require` row is FILE-SCOPE (`source_symbol_id IS NULL`), and the recompute step that
    // writes `is_cross_file` joins the source SYMBOL — the IDX-017 skip documented beside
    // `resolveRankedBareNameTargets`. So a row that plainly binds into another file is stored with
    // `is_cross_file = 0`: measured, all 4 of these rows carry 0 while pointing at
    // `lua/plenary/strings.lua` / `lua/plenary/profile.lua`. A guard that trusted the flag would
    // have decided nothing and reported success, which is this campaign's "instrument measures the
    // wrong population" class. The source file is recovered from the ROW ID instead, by the shared
    // parser every other lane uses.
    const candidates = db
      .prepare(
        `SELECT r.id AS id, r.target_external AS target, r.metadata AS metadata,
                (SELECT f.relative_path FROM brain_symbol ts JOIN brain_file f ON f.id = ts.file_id
                  WHERE ts.id = r.target_symbol_id) AS boundPath
           FROM brain_relationship r
          WHERE r.project_id = ?
            AND r.relationship_type = 'imports'
            AND json_extract(COALESCE(r.metadata, '{}'), '$.relationshipType') = 'lua_require'
            AND json_extract(COALESCE(r.metadata, '{}'), '$.importProjectFile') IS NULL
            AND r.target_symbol_id IS NOT NULL`,
      )
      .all(projectId) as Array<{ id: string; target: string | null; metadata: string | null; boundPath: string | null }>
    const NAME_ARMS = new Set(["i13-ranked", "r2-bare-name", "r2-bare-name-same-file"])
    const detach = db.prepare(
      `UPDATE brain_relationship
          SET target_symbol_id = NULL,
              metadata = json_set(COALESCE(metadata, '{}'),
                '$.bindingBasis', 'lua-module-not-in-corpus',
                '$.bindingEvidence', ?)
        WHERE id = ?`,
    )
    for (const c of candidates) {
      if (c.boundPath === null) continue
      let basis: unknown = null
      try { basis = c.metadata ? (JSON.parse(c.metadata) as Record<string, unknown>).bindingBasis : null } catch { basis = null }
      // A STRUCTURAL basis means the analyzer named both ends; that is not a name guess and this
      // arm does not touch it. Only the name arms are refuted.
      if (typeof basis !== "string" || !NAME_ARMS.has(basis)) continue
      const srcPath = jsRowSourceFile(String(c.id ?? ""), knownPaths)
      if (srcPath === null || srcPath === c.boundPath) continue
      const r = detach.run(
        "a `require` names a MODULE, and this module is not a file this project carries, so there is no " +
          "project file for it to be; a symbol of the same name in another file is a name coincidence and " +
          "is detached rather than kept",
        c.id,
      )
      if (Number((r as { changes?: number })?.changes ?? 0) > 0) out.claimsDetached++
    }
  } catch {
    // a store without the columns this arm reads is not this pass's failure
  }

  return out
}

export function resolveImportTargets(
  db: MinimalDb,
  projectId: string,
  opts: { onlyRowIds?: Set<string>; onlySourceFileIds?: string[] } = {},
): ImportResolutionOutcome {
  const byReason: Record<string, number> = {}
  const bump = (k: string) => { byReason[k] = (byReason[k] ?? 0) + 1 }
  const out: ImportResolutionOutcome = {
    scanned: 0, resolved: 0, byReason, claimsBound: 0, claimsHonoured: 0, claimsDetached: 0,
  }
  const inputs = loadImportInputs(db, projectId, {
    unresolvedOnly: true,
    ...(opts.onlySourceFileIds && opts.onlySourceFileIds.length > 0 ? { onlySourceFileIds: opts.onlySourceFileIds } : {}),
  })
  if (!inputs) return out
  const { files, symbols, imports, exports } = inputs
  const rows = opts.onlyRowIds ? inputs.rows.filter((r) => opts.onlyRowIds!.has(r.id)) : inputs.rows
  out.scanned = rows.length
  if (rows.length === 0) return out

  // tsconfig paths aliases, written to brain_project_meta at index time (import
  // resolution runs with a projectId, not a path). Absent for most projects.
  let aliases: PathAliasRule[] = []
  try {
    const row = db
      .prepare("SELECT value FROM brain_project_meta WHERE project_id = ? AND key = 'path_aliases'")
      .get(projectId) as { value: string | null } | undefined
    if (row?.value) aliases = JSON.parse(row.value) as PathAliasRule[]
    if (!Array.isArray(aliases)) aliases = []
  } catch {
    aliases = []
  }
  // ── THE PROJECT'S OWN WORKSPACE MEMBERS ──────────────────────────────────────────────────────
  //
  // Read from the project's OWN declaration (`package.json#workspaces`, `pnpm-workspace.yaml`) via
  // `workspace-packages.ts`. NEVER a hardcoded package list: a list would resolve this corpus and
  // be wrong on every other one, and would additionally claim `react` as internal in a project
  // that merely DEPENDS on react.
  //
  // The resolver is given a projectId, not a path, so the root is recovered from the store: the
  // absolute `brain_file.path` minus the project-relative `relative_path` is the root for every
  // row. This needs no new meta key and no writer change — and when the arithmetic does not agree
  // across rows (a re-homed index), the map stays EMPTY, which fails closed.
  let workspacePackages: Map<string, string> = new Map()
  try {
    const rootRow = db
      .prepare(
        `SELECT path, relative_path FROM brain_file
          WHERE project_id = ? AND path IS NOT NULL AND relative_path IS NOT NULL LIMIT 1`,
      )
      .get(projectId) as { path: string | null; relative_path: string | null } | undefined
    const absPath = String(rootRow?.path ?? "")
    const relPath = String(rootRow?.relative_path ?? "")
    if (absPath && relPath && absPath.endsWith(relPath)) {
      const root = absPath.slice(0, absPath.length - relPath.length).replace(/\/+$/, "")
      if (root) {
        for (const m of loadWorkspacePackages(root)) workspacePackages.set(m.name, m.directory)
      }
    }
  } catch {
    // an unreadable workspace declaration is not evidence: claim nothing
    workspacePackages = new Map()
  }

  const index = buildImportResolutionIndex(files, symbols, imports, exports, aliases, workspacePackages)
  const plan = planImportResolutions(rows, index)

  const planned = new Set(plan.map((p) => p.id))
  const update = db.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?,
            is_cross_file = CASE WHEN ? IS NOT NULL AND ? != (
                  SELECT file_id FROM brain_symbol WHERE id = ?
                ) THEN 1 ELSE 0 END
      WHERE id = ? AND target_symbol_id IS NULL`,
  )
  let resolved = 0
  for (const p of plan) {
    try {
      // the UPDATE is guarded on `target_symbol_id IS NULL`, so a row another
      // strategy already claimed is left alone and counted once
      const r = update.run(p.symbolId, p.fileId, p.fileId, p.symbolId, p.id)
      const changed = typeof r?.changes === "number" ? r.changes : 1
      if (changed > 0) resolved += changed
    } catch { /* one bad row must not abandon the pass */ }
  }
  out.resolved = resolved

  // ══════════════════════════════════════════════════════════════════════════════════════════
  // THE FILE CLAIM DECIDES THE BINDING — IT DOES NOT JUST DECORATE THE ROW.
  //
  // THE DEFECT THIS CLOSES, MEASURED ON THE LUA STORE (`.tmp-s2-lua`, 122 files).
  //
  // `require("luassert.assert")` in `lua/luassert/spy.lua` stores
  // `metadata.importProjectFile = lua/luassert/assert.lua` — CORRECT, the analyzer statted the
  // module file on disk — and `target_symbol_id` pointing into `lua/luassert/array.lua`, a file
  // whose ONLY relation to the import is that it also declares a member named `assert`. The gate
  // had already scored this class: 57 of 825 decided require edges wrong, 44 of them CROSS-FILE.
  // A WRONG BINDING IS WORSE THAN NO BINDING, and the store held the disproof of its own answer
  // on the same row.
  //
  // WHY IT HAPPENED. `metadata.importProjectFile` was written by the analyzers and read by the
  // incoming gate (which CONFIRMS it and discards it) — but the binding passes never read it.
  // So the row flowed on to the name arms: `r2-bare-name`, `i13-ranked`,
  // `structural-declared-both-ends` matched the edge's TARGET SPELLING (`luassert.assert`) or
  // its LEAF against the symbol table, and the leaf `assert` is declared in `array.lua`, so that
  // is where the edge landed. The file claim is STRONGER EVIDENCE THAN A LEAF MATCH: it names a
  // FILE the analyzer verified, and no name coincidence can outrank it.
  //
  // THE RULE, applied in this order to every row that carries a claim naming an admitted file:
  //
  //   1  the claimed file publishes exactly ONE file-identity symbol (`module`, else `namespace`
  //      — `FILE_DEPENDENCY_SYMBOL_TYPES`) -> bind it. This is the answer for a FILE-DEPENDENCY
  //      import, the shape `file-claim-resolution.ts` already binds for clean/css/html/json.
  //   2  else the item's LEAF is declared EXACTLY ONCE in the claimed file -> bind it.
  //   3  else the row's current target is DETACHED. It is not re-pointed to a same-leaf symbol
  //      somewhere else, because that is precisely the defect; and it is not left in place,
  //      because keeping it would leave a row whose own metadata refutes its binding.
  //
  // A row that ALREADY points into its claimed file is untouched (18 of 116 on the lua store),
  // and a row whose claim names a file this store does not hold is left to the other arms: a
  // claim the store cannot check is not evidence about WHICH file, and forcing it would be the
  // mirror of this defect. Measured on the lua store: 116 claimed rows -> 59 cross-file
  // mis-binds before, 0 after, with 18 already correct and 52 detached.
  // ══════════════════════════════════════════════════════════════════════════════════════════
  applyImportFileClaims(db, projectId, files, symbols, opts, out)

  for (const r of rows) {
    if (planned.has(r.id)) continue
    const t = r.target_external ?? ""
    const i = t.lastIndexOf(":")
    if (i <= 0) {
      // A colon-free target is a FILE DEPENDENCY. If the analyzer claimed a project file, the
      // branch above already tried and failed for a NAMED reason — report which one, so the next
      // reader is not sent to the wrong gate (the same defect the importer-relative comment below
      // describes). Without a claim the row is simply not a symbol-level import at all.
      const claim = (r.metadata as { importProjectFile?: unknown } | null)?.importProjectFile
      bump(
        typeof claim === "string" && claim.length > 0
          ? "file-dependency-claim-did-not-bind"
          : "no-colon-in-target",
      )
      continue
    }
    const item = t.slice(i + 1)
    if (item === "*") { bump("namespace-star-no-single-target"); continue }
    const spec = t.slice(0, i)
    // The classification must know about the importer-relative branch, or it
    // reports the WRONG reason for every row that branch could have resolved:
    // `pathTargets` is keyed by the specifier STRING, so it says "ambiguous"
    // about rows whose file WAS identified from their own importer and whose
    // refusal was really about the item or the export surface. A diagnostic that
    // names the wrong gate sends the next reader to the wrong code.
    const relHits = importerRelativeFileIds(index, r.source_external, spec)
    if (relHits && relHits.size > 1) { bump("importer-relative-multiple-files"); continue }
    if (relHits && relHits.size === 0) { bump("specifier-not-internal"); continue }
    if (relHits && relHits.size === 1) {
      const ex = index.exportsByFile.get([...relHits][0])
      bump(!ex ? "no-export-surface-recorded" : (ex.has(item) ? "no-such-symbol-in-target-file" : "item-not-exported-by-target"))
      continue
    }
    const tg = index.pathTargets.get(spec)
    if (!tg || tg.size === 0) { bump("specifier-not-internal"); continue }
    if (tg.size > 1) { bump("ambiguous-multiple-files"); continue }
    const ex = index.exportsByFile.get([...(tg ?? [])][0])
    bump(!ex ? "no-export-surface-recorded" : (ex.has(item) ? "no-such-symbol-in-target-file" : "item-not-exported-by-target"))
  }
  return out
}

/**
 * SETTLE the `<module>:<item>` targets: make every one of them a function of the
 * COMPLETE tables rather than of the order the parallel batches happened to be
 * stored in.
 *
 * ## The defect this removes
 *
 * `storeResults` resolves each relationship's target as it stores the batch, with
 * `resolveTargetStmt` — ranked on the target's LEAF name, `LIMIT 1`, over
 * whatever the symbol table held AT THAT MOMENT. A parallel index stores batches
 * in worker-completion order, so a leaf match that had two candidate files
 * answered differently from run to run, and every later pass was guarded on
 * `target_symbol_id IS NULL`, which made the first answer FINAL. Measured on the
 * pinned 250-file JS draw, indexing the same source twice:
 *
 *   row identity, symbol identity, planner decisions   0 differences
 *   resolved targets of `imports` rows                 4–42 rows differ per pair
 *
 * Every divergent row is this form, so this pass closes the class: it is the
 * first point at which BOTH tables are complete and the import/export evidence
 * exists, and it re-decides every row rather than only the NULL ones.
 *
 * ## The rule, and why it is this rule
 *
 *   proven by the module-aware planner   → the planner's answer, ALWAYS.
 *     The planner resolves the specifier from the importing file's own directory
 *     and gates on the target module's export surface, so it is evidence rather
 *     than a guess; when it is right it must not lose to a name match the insert
 *     path made against a partial table.
 *   otherwise                            → `rankLeafCandidates` over the
 *     COMPLETE symbol table, the same four keys the insert path used. This is
 *     the insert path's own policy, evaluated correctly; the alternative
 *     (detach everything the planner does not prove) would discard a mechanism
 *     this lane uses everywhere else — a bare `name` target is attached by
 *     exactly this ranking, deterministically, by the I13 pass.
 *
 * Both halves are idempotent: the planner's plan is a pure function of the
 * tables, and ranking a complete table cannot change it. A second run over the
 * same store therefore reports `corrected: 0, settled: 0` with every row counted
 * `unchanged`, which is the property the gate asserts.
 *
 * ## What it costs, measured on the pinned draw (250 files)
 *
 *   1,203 `module:item` import rows
 *    519 attach a target, 684 do not
 *    503 are planner-proven; of the rows that already carried a target, 115
 *        stored something OTHER than the planner's answer and are CORRECTED
 *     22 detached rows gain a target — the ranking can answer them because the
 *        LEAF name exists somewhere in the project. That is the honest price of
 *        determinism, and it is the same answer the insert path already
 *        produced whenever the name happened to be stored early enough; the
 *        other 662 detached rows have no same-named symbol anywhere and stay
 *        detached in every run.
 *      1 attached row the ranking re-rank (the two mechanisms agreed on the
 *        rest).
 *
 * A store that has not been through the insert path at all (a fresh, unwritten
 * project, or a lane whose analyzer emits no `imports` edges) reads as
 * `scanned: 0` and does nothing.
 */
export function settleImportTargets(db: MinimalDb, projectId: string): ImportSettlementOutcome {
  const byReason: Record<string, number> = {}
  const bump = (k: string) => { byReason[k] = (byReason[k] ?? 0) + 1 }
  const out: ImportSettlementOutcome = {
    scanned: 0, planned: 0, corrected: 0, settled: 0, unresolved: 0, unchanged: 0,
    attached: 0, byReason,
  }
  const inputs = loadImportInputs(db, projectId, { unresolvedOnly: false })
  if (!inputs) return out
  const { files, symbols, imports, rows, exports } = inputs
  out.scanned = rows.length
  if (rows.length === 0) return out

  let aliases: PathAliasRule[] = []
  try {
    const row = db
      .prepare("SELECT value FROM brain_project_meta WHERE project_id = ? AND key = 'path_aliases'")
      .get(projectId) as { value: string | null } | undefined
    if (row?.value) aliases = JSON.parse(row.value) as PathAliasRule[]
    if (!Array.isArray(aliases)) aliases = []
  } catch {
    aliases = []
  }
  const index = buildImportResolutionIndex(files, symbols, imports, exports, aliases)
  const plan = planImportResolutions(rows, index)
  const provenById = new Map(plan.map((p) => [p.id, p]))
  out.planned = plan.length

  const fileLang = new Map<string, string>()
  for (const f of files) fileLang.set(f.fileId, f.language)
  const candidatesByName = new Map<string, LeafCandidate[]>()
  for (const s of symbols) {
    const arr = candidatesByName.get(s.name) ?? []
    arr.push({
      symbolId: s.symbolId,
      fileId: s.fileId,
      isDeclaration: s.isDeclaration ?? 0,
      language: fileLang.get(s.fileId) ?? "",
    })
    candidatesByName.set(s.name, arr)
  }

  // TARGET ONLY, deliberately. `is_cross_file` is DERIVED from the settled
  // target, so it has exactly one writer and that writer is the store-wide
  // closure in `resolveRelationships` (`_xf_src`), which runs after this pass and
  // before the cross-language normalization. Writing it here as well was the
  // shape that made the flag differ between runs with the TARGET held fixed: this
  // pass only rewrites the rows whose target it MOVES, so a row whose target it
  // confirms kept whatever the earlier writer (the planner's UPDATE, strategies
  // 1-3, or the insert path) had stored — and which of those ran for a row is
  // itself scheduling-dependent. See JSD51 in the lane doc for the measurement.
  const update = db.prepare(`UPDATE brain_relationship SET target_symbol_id = ? WHERE id = ?`)
  // A settled answer of NULL means "still detached", and a row that carries a
  // target the ranking cannot reproduce is one the insert path attached out of a
  // prefix that the complete table does not support. Detaching it is the
  // deterministic answer, and it is the only branch here that REMOVES an edge.
  const detach = db.prepare(`UPDATE brain_relationship SET target_symbol_id = NULL WHERE id = ?`)

  for (const row of rows) {
    const split = splitImportTarget(row.target_external ?? "")
    if (!split) { bump("not-module-item-form"); continue }
    const proven = provenById.get(row.id)
    // The row's own file: the importing file's PATH when the source spelling is
    // one this project contains (the file-level lanes — the same spelling
    // `importerRelativeFileIds` reads), else the file its source SYMBOL lives in.
    const rowFile = (row.source_external != null
      ? index.fileIdByPath.get(row.source_external) ?? null
      : null) ?? row.sourceFileId ?? null
    const rowLang = rowFile != null ? fileLang.get(rowFile) ?? "" : ""
    const settled = proven
      ? proven.symbolId
      : rankLeafCandidates(candidatesByName.get(split.item) ?? [], rowFile, rowLang)
    const current = row.currentTarget ?? null
    if (current != null) out.attached++

    if (settled == null) {
      out.unresolved++
      if (current != null) {
        try {
          const r = detach.run(row.id)
          if ((typeof r?.changes === "number" ? r.changes : 1) > 0) out.settled++
        } catch { /* one bad row must not abandon the pass */ }
      }
      continue
    }
    if (current === settled) { out.unchanged++; continue }
    try {
      const r = update.run(settled, row.id)
      if ((typeof r?.changes === "number" ? r.changes : 1) > 0) {
        if (proven) out.corrected++
        else out.settled++
      }
    } catch { /* one bad row must not abandon the pass */ }
  }
  return out
}

// ═══════════════════════════════════════════════════════════════════════════
// D1/D2/D3 — the `brain_import` lane, resolved.
//
// `resolveImportTargets` above settles `<module>:<item>` rows against the
// PROJECT's own module graph. It has never touched `brain_import`, and the
// measured consequence is the ledger's D2: 10,672 internal rows with
// `resolved_symbol_id` NULL and 21,945 external rows with `package_name` NULL.
// The table is written by the store (specifier, item, external flag) and never
// read back for resolution, so every consumer of the import lane — the
// dependency engine, orphan detection, the LSP import graph — falls back to
// re-deriving the graph from specifier strings.
//
// This pass closes it in three steps, each of which refuses rather than guesses:
//
//   1. SPECIFIER -> FILE. A relative specifier (`./x`, `../y`) is joined onto
//      the importing file's directory and normalised, then matched against
//      `brain_file.relative_path` with the extension and index resolution Node
//      and TypeScript actually apply: the exact path first, then `.ts .tsx
//      .mts .cts .js .jsx .mjs .cjs .d.ts .json`, then the same list under
//      `<dir>/index`. A specifier that names no indexed file stays unresolved —
//      the file may be skipped by discovery, gitignored, or genuinely absent.
//
//   2. FILE + ITEM -> SYMBOL. The item is `imported_name` (the DECLARED name,
//      which the analyzers already normalise; `imported_as` carries the local
//      binding and is deliberately not used). A symbol of that name must exist
//      in the resolved file. When it does not, the target file is asked the
//      ONE question a re-export answers: does IT import under that name, and
//      does that specifier resolve to a file that declares the symbol? That is
//      the barrel (`export * from "./impl"`) case, and it is followed exactly
//      one hop — a chain of barrels is not evidence, it is a search.
//
//   3. EXTERNAL -> PACKAGE. `package_name` receives the package ROOT, which is
//      the first segment of the specifier, except for a scoped package
//      (`@scope/pkg`) where it is the first two, and a Node builtin where the
//      `node:` prefix is part of the identity the specifier wrote.
//
// Every refusal is counted into `byReason` so the honest remainder is reportable
// rather than silent.
// ═══════════════════════════════════════════════════════════════════════════

/** Extension resolution order, exactly the TypeScript/Node ESM+CJS set the repo uses. */
const IMPORT_EXTENSIONS: readonly string[] = [
  "", ".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs", ".d.ts", ".json",
  // PYTHON. This table is the resolution order for a specifier that names a FILE, and it had no
  // python extension, so no python specifier could ever name a file even after its externality was
  // correctly declared internal — 121 rows blocked behind gate A only to hit this one.
  // `.pyi` is the stub twin of `.py` and is what a typed package ships beside its implementation.
  ".py", ".pyi",
]

/** Directory-index resolution order, appended to `<dir>` when the exact file is absent. */
const IMPORT_INDEXES: readonly string[] = [
  "/index.ts", "/index.tsx", "/index.mts", "/index.cts",
  "/index.js", "/index.jsx", "/index.mjs", "/index.cjs", "/index.d.ts",
]

/** Collapse `.`/`..` segments. Returns "" for a path that escapes the project root. */
function normalizeRelativePath(path: string): string {
  const out: string[] = []
  let escaped = false
  for (const segment of path.split("/")) {
    if (segment === "" || segment === ".") continue
    if (segment === "..") {
      if (out.length === 0) { escaped = true; break }
      out.pop()
      continue
    }
    out.push(segment)
  }
  return escaped ? "" : out.join("/")
}

function directoryOf(relativePath: string): string {
  const at = relativePath.lastIndexOf("/")
  return at < 0 ? "" : relativePath.slice(0, at)
}

/**
 * The package root a specifier names (D3).
 *
 * `node:fs` keeps its scheme because that IS the identity the source wrote and
 * it is not interchangeable with a bare `fs` for a caller asking "is this a
 * builtin". A scoped package keeps both segments. Anything else is its first
 * path segment. A relative or bare-relative specifier names no package.
 */
export function packageRootOfSpecifier(specifier: string): string | null {
  const spec = specifier.trim()
  if (spec === "" || spec.startsWith(".") || spec.startsWith("/")) return null
  if (spec.startsWith("node:")) return spec
  const segments = spec.split("/")
  if (spec.startsWith("@")) return segments.length >= 2 ? `${segments[0]}/${segments[1]}` : segments[0]!
  return segments[0]!
}

export interface ImportLaneResolutionOutcome {
  /** `brain_import` rows examined. */
  scanned: number
  /** Internal rows whose `resolved_symbol_id` this pass set. */
  internalResolved: number
  /** Internal rows whose specifier named no indexed file. */
  internalFileUnresolved: number
  /** Internal rows whose file resolved but no symbol of the imported name exists there. */
  internalSymbolUnresolved: number
  /** External rows whose `package_name` this pass populated. */
  packageNamed: number
  /** How many of `internalResolved` came through a one-hop barrel follow. */
  resolvedViaReExport: number
  /** Refusal reasons, counted — the honest remainder. */
  byReason: Record<string, number>
}

/**
 * Resolve `brain_import` rows: internal specifiers to a symbol, external ones to
 * a package root. Idempotent — the UPDATEs are guarded on the columns being
 * NULL, so a second call over a settled table reports `scanned` and nothing
 * else. Never throws into its caller: an unmigrated store returns a zeroed
 * outcome rather than failing an index run over a bonus lane.
 */
export function resolveImportLane(
  db: MinimalDb,
  projectId: string,
): ImportLaneResolutionOutcome {
  const out: ImportLaneResolutionOutcome = {
    scanned: 0,
    internalResolved: 0,
    internalFileUnresolved: 0,
    internalSymbolUnresolved: 0,
    packageNamed: 0,
    resolvedViaReExport: 0,
    byReason: {},
  }
  const bump = (key: string): void => { out.byReason[key] = (out.byReason[key] ?? 0) + 1 }

  try {
    // ── CHEAP SHORT-CIRCUIT, BEFORE ANY OF THE MAPS ────────────────────────
    //
    // This pass is idempotent by construction (every UPDATE is guarded on the
    // column being NULL), which means its steady state is "nothing to do" — the
    // O(project) work of building the file map, the 566k-symbol name map and the
    // import map would be spent to write zero rows. Measured on this repository:
    // a second run over a settled table took 373 s to report 0 resolved. One
    // indexed count answers the question all of that work was going to reach.
    //
    // The two counts this asks about are exactly the two populations the pass
    // writes, so the shortcut cannot skip real work: if either is non-zero the
    // full pass runs.
    const pending = db
      .prepare(
        "SELECT " +
          "(SELECT COUNT(*) FROM brain_import WHERE project_id = ? AND package_name IS NULL AND import_path IS NOT NULL AND import_path <> '') AS pkg, " +
          "(SELECT COUNT(*) FROM brain_import WHERE project_id = ? AND resolved_symbol_id IS NULL AND COALESCE(is_external, 0) = 0) AS res",
      )
      .get(projectId, projectId) as { pkg: number; res: number } | undefined
    if (Number(pending?.pkg ?? 0) === 0 && Number(pending?.res ?? 0) === 0) {
      out.scanned = Number(
        (db
          .prepare("SELECT COUNT(*) AS c FROM brain_import WHERE project_id = ?")
          .get(projectId) as any)?.c ?? 0,
      )
      out.byReason["already-settled"] = 1
      return out
    }

    // ── the file table, keyed both ways ────────────────────────────────────
    const fileRows = db
      .prepare("SELECT id, relative_path AS rel FROM brain_file WHERE project_id = ?")
      .all(projectId) as Array<{ id: string; rel: string }>
    if (fileRows.length === 0) return out
    const relOfFile = new Map<string, string>()
    const fileOfRel = new Map<string, string>()
    for (const row of fileRows) {
      relOfFile.set(String(row.id), String(row.rel))
      fileOfRel.set(String(row.rel), String(row.id))
    }

    // Every symbol name in the index, grouped by file. Built once rather than
    // queried per import: the alternative is 32,617 point queries.
    const symbolsByFile = new Map<string, Map<string, string[]>>()
    for (const sym of db
      .prepare("SELECT id, file_id, name FROM brain_symbol WHERE project_id = ?")
      .all(projectId) as Array<{ id: string; file_id: string; name: string }>) {
      const fileId = String(sym.file_id)
      let byName = symbolsByFile.get(fileId)
      if (!byName) { byName = new Map(); symbolsByFile.set(fileId, byName) }
      const name = String(sym.name)
      const list = byName.get(name)
      if (list) list.push(String(sym.id))
      else byName.set(name, [String(sym.id)])
    }

    // A file's own imports, for the one-hop re-export follow. TWO shapes reach
    // `brain_import` and they mean different things:
    //
    //   `export { a } from "./m"` / `import { a } from "./m"`
    //       -> imported_name = `a`          (the name ASKED of the module)
    //   `export * from "./m"`
    //       -> imported_name = `./m`        (a whole-module binding: the
    //          analyzer publishes the dependency, and `*` names no symbol)
    //
    // A barrel is almost always the second shape, and a name-keyed lookup alone
    // cannot see it — measured on the fixture: `import { capitalize } from
    // "./utils"` stayed unresolved while `utils/index.ts` re-exported it through
    // `export * from "./strings"`. The whole-module rows are therefore kept in
    // their own list per file, and the follow below consults them.
    const ownImports = new Map<string, string>()
    const wholeModuleReexports = new Map<string, string[]>()
    for (const row of db
      .prepare(
        "SELECT file_id, imported_name, import_path FROM brain_import " +
          "WHERE project_id = ? AND COALESCE(is_external, 0) = 0 ORDER BY id",
      )
      .all(projectId) as Array<{ file_id: string; imported_name: string; import_path: string }>) {
      const fileId = String(row.file_id)
      const name = String(row.imported_name)
      const specifier = String(row.import_path)
      // A path-shaped item is the `export *` spelling; a bare name is the
      // `import {x}` / `export {x}` spelling.
      const pathShaped = name === specifier || name.startsWith("./") || name.startsWith("../")
      if (pathShaped) {
        const list = wholeModuleReexports.get(fileId)
        if (list) list.push(specifier)
        else wholeModuleReexports.set(fileId, [specifier])
        continue
      }
      const key = `${fileId}\u0000${name}`
      if (!ownImports.has(key)) ownImports.set(key, specifier)
    }

    /** Resolve a relative specifier against an importing file's directory. */
    const resolveSpecifier = (importerRel: string, specifier: string): string | null => {
      const dir = directoryOf(importerRel)
      const joined = dir === "" ? specifier : `${dir}/${specifier}`
      const base = normalizeRelativePath(joined)
      // A specifier that climbs out of the project names nothing inside it.
      if (base === "") return null
      for (const ext of IMPORT_EXTENSIONS) {
        const hit = fileOfRel.get(base + ext)
        if (hit) return hit
      }
      for (const index of IMPORT_INDEXES) {
        const hit = fileOfRel.get(base + index)
        if (hit) return hit
      }
      return null
    }

    const updateResolved = db.prepare(
      // DB-T3: the guard used to be `AND resolved_symbol_id IS NULL`, which meant a
      // resolved id could be written once and never corrected. Symbol ids embed the
      // declaration's LINE (`<project>:<path>:<name>:<line>`), so any edit that moves
      // a declaration leaves every import pointing at it holding an id that no longer
      // exists — and the guard made those rows permanently unreachable by this pass.
      //
      // Measured on the live store: 436 rows across 25 distinct ids name a symbol that
      // is not in the table, while the symbols themselves are present (the names exist;
      // the line moved). Re-stamping is safe because this pass computes the value from
      // the CURRENT symbol table on every run: writing the same id again is a no-op for
      // `time_updated` only when it matches, and a correction otherwise.
      //
      // `IS NOT ?` rather than an unguarded write: it keeps the statement from touching
      // rows whose value is already correct, so a steady-state run still writes nothing
      // and the change cannot inflate the write count on every index.
      "UPDATE brain_import SET resolved_symbol_id = ?, time_updated = ? WHERE id = ? AND resolved_symbol_id IS NOT ?",
    )
    const updatePackage = db.prepare(
      "UPDATE brain_import SET package_name = ?, time_updated = ? WHERE id = ? AND package_name IS NULL",
    )
    const now = Date.now()

    const rows = db
      .prepare(
        // `is_external` is read RAW, not COALESCEd: NULL means "the analyzer made no declaration"
        // and must keep the bare-specifier fallback, while 0 means "declared internal" and must be
        // respected. The COALESCE this replaced collapsed those two into 0, which would have made
        // the declaration branch below fire on every row and forced every bare specifier internal.
        "SELECT id, file_id, import_path, imported_name, is_external AS isExternal " +
          "FROM brain_import WHERE project_id = ? ORDER BY id",
      )
      .all(projectId) as Array<{
        id: string
        file_id: string
        import_path: string
        imported_name: string
        isExternal: number | null
      }>
    out.scanned = rows.length

    for (const row of rows) {
      const specifier = String(row.import_path ?? "")
      const item = String(row.imported_name ?? "")
      // ── A DECLARED `is_external = false` IS A DECLARATION, NOT A GAP ────────────────────────
      //
      // This used to OR the bare-specifier shape rule onto the row, which RE-FORCED every bare
      // specifier to external and discarded what the analyzer had proved. `pool-worker.ts` already
      // resolves externality with the analyzer's own declaration winning:
      //     declared.isExternal === false  ->  false   (before the shape rule is ever consulted)
      // so a stored `0` on a bare specifier can ONLY have come from a declaration. Ignoring it here
      // meant the worker's answer was thrown away one file later.
      //
      // Measured by the python lane: `from brain_sdk import SampleAppBrain` is spelled exactly like
      // `from typing import Optional`, and the worker fallback cannot tell them apart. Their
      // analyzer now declares `is_external = 0` for the project's own modules (121 rows), and all
      // 121 were discarded here. The same JS/TS bare-specifier idiom was already killed in the
      // worker — it was still alive one file over.
      //
      // The shape rule remains the fallback for rows with NO declaration (NULL), which is the
      // majority and must keep the historical behaviour.
      const declaredExternal = row.isExternal === null || row.isExternal === undefined
        ? null
        : Number(row.isExternal) !== 0
      const external = declaredExternal !== null
        ? declaredExternal
        : (!specifier.startsWith(".") && !specifier.startsWith("/"))

      // ── external: the package root is the whole contract (D3) ────────────
      if (external) {
        // `actions/checkout@v4` is a GitHub Action reference, not a module:
        // its identity IS the path it writes, so it is kept whole instead of
        // being reduced to `actions`.
        const root = specifier.includes("@") && !specifier.startsWith("@")
          ? specifier
          : packageRootOfSpecifier(specifier)
        if (root == null) { bump("external-no-package-root"); continue }
        try {
          const changed = updatePackage.run(root, now, String(row.id))
          if ((typeof changed?.changes === "number" ? changed.changes : 1) > 0) out.packageNamed++
        } catch { bump("package-write-failed") }
        continue
      }

      // ── internal: specifier -> file -> symbol (D2) ───────────────────────
      const importerRel = relOfFile.get(String(row.file_id))
      if (importerRel == null) { bump("importer-file-not-indexed"); out.internalFileUnresolved++; continue }
      const targetFileId = resolveSpecifier(importerRel, specifier)
      if (targetFileId == null) { bump("specifier-not-in-index"); out.internalFileUnresolved++; continue }

      let symbolId: string | null = null
      let viaReExport = false
      const direct = symbolsByFile.get(targetFileId)?.get(item)
      if (direct && direct.length === 1) {
        symbolId = direct[0]!
      } else if (direct && direct.length > 1) {
        // Two symbols of one name in one file (`Row.target` × re-exports). The
        // declaration-to-declaration edge is the one the row states; the
        // smallest id is the deterministic choice the rest of this file makes
        // for the same ambiguity.
        symbolId = [...direct].sort()[0]!
        bump("ambiguous-in-target-file")
      } else {
        // ONE HOP through a barrel. Two spellings reach here and both are the
        // same question — "does the module I landed on itself depend on a
        // module that declares this name?":
        //
        //   `export { capitalize } from "./strings"` -> a NAMED re-export, so
        //       the barrel's own row carries `imported_name = capitalize`.
        //   `export * from "./strings"`              -> a WHOLE-MODULE row whose
        //       item is the specifier itself, so there is no name to key on and
        //       every such target has to be tried.
        //
        // Tried in that order: a named row is direct evidence, a whole-module
        // row is a search over the barrel's dependencies. Exactly one hop — a
        // chain of barrels is not evidence, it is a walk, and following it would
        // be guessing with extra steps.
        const barrelRel = relOfFile.get(targetFileId) ?? ""
        const hopSpecifier = ownImports.get(`${targetFileId}\u0000${item}`)
        const hops: string[] = hopSpecifier !== undefined
          ? [hopSpecifier]
          : (wholeModuleReexports.get(targetFileId) ?? [])
        for (const candidateSpecifier of hops) {
          const hopFileId = resolveSpecifier(barrelRel, candidateSpecifier)
          const hop = hopFileId == null ? undefined : symbolsByFile.get(hopFileId)?.get(item)
          if (hop && hop.length > 0) {
            symbolId = [...hop].sort()[0]!
            viaReExport = true
            break
          }
        }
        // A whole-module follow that found the name in MORE THAN ONE dependency
        // is an ambiguity, not a resolution — `export *` from two modules that
        // both export the same name is a genuine source of the symbol, and
        // picking one would invent an edge. Only the single-hit case is kept.
        if (!viaReExport && wholeModuleReexports.has(targetFileId)) {
          const hits: string[] = []
          for (const candidateSpecifier of wholeModuleReexports.get(targetFileId) ?? []) {
            const hopFileId = resolveSpecifier(barrelRel, candidateSpecifier)
            const hop = hopFileId == null ? undefined : symbolsByFile.get(hopFileId)?.get(item)
            if (hop && hop.length > 0) hits.push(candidateSpecifier)
          }
          if (hits.length > 1) bump("ambiguous-barrel-re-export")
        }
      }

      if (symbolId == null) {
        bump("no-such-symbol-in-target-file")
        out.internalSymbolUnresolved++
        continue
      }
      try {
        // DB-T3: four binds — the second `?` in the WHERE is the value to compare against.
        const changed = updateResolved.run(symbolId, now, String(row.id), symbolId)
        if ((typeof changed?.changes === "number" ? changed.changes : 1) > 0) {
          out.internalResolved++
          if (viaReExport) out.resolvedViaReExport++
        }
      } catch { bump("resolved-write-failed") }
    }
    // ── THE DOTTED PASS, CALLED WHERE EVERY FULL INDEX REACHES IT (defect 2) ──────────────────────
    //
    // `resolveDottedTargets` existed and was exported, and the FULL index never called it — only the
    // bounded incremental path at parallel-indexer.ts:15214 did. Measured on the clojure store: 108 of
    // 8,396 qualified `calls` bound before the call, and 4,829 after, on A/B store copies. Scala's
    // ARM 1 has the same shape and the same cause: 1,375 rows whose target carries a dot or a colon,
    // which the name deciders above cannot bind BY CONSTRUCTION (a dotted FQN is never a symbol
    // `name`), and which only this pass reads.
    //
    // It runs HERE rather than in the indexer because `import-resolution.ts` is this lane's declared
    // scope and `parallel-indexer.ts` is not; the effect is identical, since `resolveImportLane` is
    // the function the full index calls at [8/10] before ANALYZE.
    //
    // SAFETY: the pass is idempotent (it selects `target_symbol_id IS NULL`), it drops its own temp
    // tables on entry and exit, and a throw is contained so a store without the lane cannot fail an
    // index run — the same discipline the catch below already applies.
    try {
      const dotted = resolveDottedTargets(db, projectId)
      out.byReason["dotted-scanned"] = dotted.scanned
      out.byReason["dotted-resolved"] = dotted.resolved
    } catch { /* a dotted pass that throws must not fail the lane */ }
    return out
  } catch (e: any) {
    // A store without the import lane must not fail an index run over it.
    out.byReason["lane-unavailable"] = 1
    return out
  }
}
