// Author: Muhammad Ishaq Khan
//
// ─────────────────────────────────────────────────────────────────────────────
// THE STORE → BindingIndex builder. This definition is what makes
// `resolveImportBoundTargets` reachable: the pass has been correct, tested and measured since
// 2026-10-10, and no code in `src/` or `script/` ever built the index it takes, so nothing could
// call it. This file is the missing half — the ~250 lines that were never written.
//
// WHY IT IS ITS OWN MODULE AND NOT A HELPER SOMEWHERE. The index is a pure projection of five
// store tables, and every table has a trap that turns the wire into a NO-OP if it is read
// naively. Each trap below was found by reading the analyzer's emission rather than by assuming,
// and each one is documented at the site where it is handled. Keeping them together means the
// lead wires ONE call and inherits none of them.
//
// ═════════════════════════════════════════════════════════════════════════════════════════════
// THE NO-OP CHECKLIST — READ THIS FIRST, IN THIS ORDER.
//
// Every item below makes a CORRECT pass read as a healthy no-op: the index comes out smaller
// than it should, the resolver refuses for want of evidence, and the run reports all-zeros that
// are indistinguishable from a clean project. They are listed in the order they bite, and each
// is cited as `TRAP n` at the line that handles it, so the list and the code cannot drift.
//
// Two of these (1 and 6) were hit by THIS FILE before it worked. Both produced a plausible
// number rather than an error, which is the whole hazard.
//
//   [ ] 1. `brain_import` IS NOT THE IMPORT SOURCE for clause members.
//          It looks like the import table and IS populated for Go. For JavaScript it carries
//          only the module: `imported_as` is NULL on 100% of rows (measured 0/478, 0/1621,
//          0/169 across three stores), `imported_name` holds the module leaf. The clause
//          members live on the `imports` RELATIONSHIP's `metadata.importedBindings`.
//          A builder reading `brain_import` gets `importsByFile` EMPTY and every row is
//          refused as "no import evidence". -> SPECIFIER + CLAUSE READ FROM `imports` EDGES.
//
//   [ ] 2. `fileIdByPath` MUST SPELL PATHS THE WAY THE RESOLVER PROBES.
//          `bindingCandidateFiles` joins the importer dir with the specifier and probes
//          `base + ".js"/".ts"/...` and `base + "/index.js"`. Absolute paths, a leading "./",
//          or backslashes make every probe miss and every row is refused as "module not in the
//          project". -> KEYED ON `relative_path`, POSIX, no "./".
//
//   [ ] 3. A NAMESPACE IMPORT BINDS A *NAME*, NOT A MEMBER.
//          `import * as ns` emits `importedBindings: [<local ns>]` and `unresolved: true`; the
//          member leaf is NOT in that array and arrives on the row's `metadata.calleeExpression`.
//          Filing `{local:"ns", declared:"ns"}` makes the pass resolve `ns` itself and never
//          `ns.leaf`. -> `{local: ns, declared: "*", kind: "namespace"}`.
//
//   [ ] 4. AN ALIAS MUST CARRY ITS *DECLARED* NAME.
//          `import { beta as bee }` emits text "beta as bee" and `declared` "beta". Splitting
//          it wrong yields `{local:"bee", declared:"bee"}`, the pass looks for a declaration
//          called `bee`, finds none, and refuses — so the ALIAS ROUTE VANISHES while the named
//          route still works. That is a half-broken pass that survives any smoke test.
//          -> SPLIT ON THE LAST " as ", PREFER `declaredName`.
//
//   [ ] 5. A RE-EXPORT IS NOT AN IMPORT.
//          `export * from "./m"` and `export { x } from "./m"` ride the SAME `imports`
//          relationship type with `metadata.isReExport: true`. Filed as imports, a barrel
//          appears to import every name it publishes. `starForm: "all"` is a REDISTRIBUTION
//          (`starsByFile`); `starForm: "namespace"` binds one local name and redistributes
//          nothing. -> SPLIT ON `isReExport` BEFORE FILING.
//
//   [ ] 6. AN `exports` EDGE IS FILE-LEVEL, SO ITS SOURCE ID IS NULL.
//          `source_symbol_id` is NULL on EVERY exports row (measured 0 of 63). Keying the
//          surface by the source SYMBOL files nothing at all — this builder first produced
//          33 surface entries for 7,006 files. -> KEYED BY `source_external` PATH.
//
//   [ ] 7. A STAR RE-EXPORT CARRIES NO `metadata.module`.
//          Measured on the react store: all 332 `starForm: "all"` rows have `module: null`, and
//          the specifier instead leads `target_external` as `<specifier>:*`. Reading only
//          `metadata.module` filed 332 star edges as zero — the redistribution route silently
//          unreachable. -> `specifierOf()` FALLS BACK TO `target_external`.
//   [ ] 8. AN `imports` EDGE HAS TWO SOURCE FORMS, AND THE SECOND IS THE COMMON ONE.
//          `source_external` is NULL on 828 of 2,646 imports edges (measured), and those are
//          exactly the SYMBOL-LEVEL edges: the row id is `<project>:rel:<symbolId>:<target>:...`
//          rather than `...:rel:file:<relPath>:...`. A parser that only knows the `file:` form
//          returns null for all of them, so every NAMESPACE import (`import * as w from
//          '../warnings.js'`) is silently dropped — the binding never reaches `importsByFile`,
//          the namespace route never fires, and 488 namespace rows measured as detached for a
//          reason entirely inside this projection. -> BOTH FORMS RESOLVED; the symbol form goes
//          through `symbolFile` because a symbol id is the only identity the row carries.

// HOW TO USE THIS LIST: if the wire reports `importBindings: 0`, walk 1 -> 8 in order. Each has
// a counted signal in the returned `stats` (`importEdges`, `importBindings`, `reexportEdges`,
// `starEdges`, and `exportsByFile` size), so which trap fired is usually visible from the stats
// line alone and never needs a debugger.
// ═════════════════════════════════════════════════════════════════════════════════════════════
//
// WHAT THIS BUILDER WILL NOT DO. It never invents a binding, never resolves a specifier to a
// package outside the project (a non-relative specifier is someone else's file, and
// `bindingCandidateFiles` refuses it by rule), and never files an export surface it cannot read
// — an absent `exportsByFile` entry means "no recorded surface", which the resolver treats as
// "cannot prove", not as "exports nothing".
// ─────────────────────────────────────────────────────────────────────────────

import type {
  BindingImport,
  BindingIndex,
  BindingReexport,
} from "./binding-resolution"
import { loadWorkspacePackages } from "./workspace-packages"

/** Rows this builder reads from one store. Declared so a wire can log what it projected. */
export interface BindingIndexBuildStats {
  files: number
  symbols: number
  importEdges: number
  /** Importer rows whose clause members were projected into `importsByFile`. */
  importBindings: number
  /** `imports` edges skipped because they are re-exports (handled on their own maps). */
  reexportEdges: number
  /** `starForm: "all"` edges filed into `starsByFile`. */
  starEdges: number
  /** NAMED re-export clauses filed into `reexportsByFile` (trap 9: absent in the first build). */
  reexportClauses?: number
  /** LOCAL export aliases (`export { X as Y }`) filed into `localAliasesByFile` (trap 10). */
  localExportAliases?: number
  /** Edges whose specifier is not relative, i.e. a package the pass must never place. */
  externalSpecifiers: number
}

/**
 * THE MODULE SPECIFIER OF AN `imports` EDGE, from whichever field actually carries it.
 *
 * [TRAP 7] MEASURED, because assuming cost a working arm: `metadata.module` is present on ordinary
 * clause-bearing imports and is **null** on a `starForm: "all"` re-export, where the specifier
 * instead leads `target_external` as `<specifier>:*`. Reading only `metadata.module` filed zero
 * of the store's 332 star re-exports while the counter for them sat at 332 — a silent
 * half-projection that would have made the redistribution route unreachable.
 */
/**
 * The project file a Python module specifier names, or null when it names no project file.
 *
 * Satisfies the SAME rule `bindingCandidateFiles` uses, against the index's own file map, so a
 * specifier judged internal here is one the resolver can place. A dotted absolute module
 * resolves from the project root or any layout root (`src/`). A relative specifier follows
 * PEP 328: one leading dot is the importer's package, each further dot climbs one.
 */
function resolvePythonModuleFile(
  spec: string,
  importerFileId: string,
  filePath: Map<string, string>,
  fileIdByPath: Map<string, string>,
): string | null {
  const importerPath = filePath.get(importerFileId)
  if (!importerPath) return null
  let base: string | null = null
  if (spec.startsWith(".")) {
    const dots = spec.length - spec.replace(/^\.+/, "").length
    const rest = spec.slice(dots)
    const parts = importerPath.includes("/") ? importerPath.slice(0, importerPath.lastIndexOf("/")).split("/").filter(Boolean) : []
    for (let i = 1; i < dots; i++) {
      if (parts.length === 0) return null
      parts.pop()
    }
    base = [...parts, ...(rest ? rest.split(".") : [])].join("/")
    return fileIdByPath.get(`${base}.py`) ?? fileIdByPath.get(`${base}/__init__.py`) ?? null
  }
  base = spec.replace(/\./g, "/")
  for (const rel of fileIdByPath.keys()) {
    if (
      rel === `${base}.py` ||
      rel === `${base}/__init__.py` ||
      rel.endsWith(`/${base}.py`) ||
      rel.endsWith(`/${base}/__init__.py`)
    ) {
      return fileIdByPath.get(rel) ?? null
    }
  }
  return null
}

const specifierOf = (md: any, targetExternal: unknown): string => {
  const fromMeta = typeof md?.module === "string" ? md.module.trim() : ""
  if (fromMeta.length > 0) return fromMeta
  const t = String(targetExternal ?? "").trim()
  if (t.length === 0) return ""
  // `<specifier>:*` — the wildcard target of an unresolved import/re-export.
  const star = t.lastIndexOf(":*")
  if (star > 0) return t.slice(0, star)
  // `<module>:<item>` — a resolved member target.
  const colon = t.lastIndexOf(":")
  if (colon > 0) {
    const head = t.slice(0, colon)
    // Only treat it as a module if the head looks like a path/specifier, not a bare name.
    if (/[./]/.test(head)) return head
  }
  return /[./]/.test(t) ? t : ""
}

const jsonParse = (s: unknown): any => {
  if (typeof s !== "string" || s.length === 0) return null
  try {
    return JSON.parse(s)
  } catch {
    return null
  }
}

/**
 * Project the store into the index `resolveImportBoundTargets` consumes.
 *
 * @param rawDb a better-sqlite3 handle
 * @param projectId the project to project
 *
 * The four no-op traps are handled inside; see the header. Callers should LOG the returned stats:
 * an index built from a store whose `imports` rows carry no clauses reports `importBindings: 0`,
 * and that zero is the signal that the wire would do nothing, not a signal that the project has
 * no imports.
 */
export function buildBindingIndex(rawDb: any, projectId: string): {
  index: BindingIndex
  stats: BindingIndexBuildStats
} {
  const filePath = new Map<string, string>()
  const fileIdByPath = new Map<string, string>()

  // [TS-R-055] THE PROJECT'S OWN WORKSPACE PACKAGES. A monorepo imports its own members by
  // name (`@element-plus/utils` -> `packages/utils`); those are project code, but a bare
  // specifier is not relative so the old rule discarded the binding and every call through it
  // was left declared-external-import. The member set comes from the project's OWN manifest
  // declaration (workspace-packages.ts reads package.json#workspaces / pnpm-workspace.yaml),
  // never from a package list; the root is the difference between any brain_file's absolute
  // path and its relative_path. No root -> empty map -> historical behaviour (nothing claimed).
  const workspacePackages = new Map<string, string>()
  try {
    const rootRow = rawDb
      .prepare(`SELECT path, relative_path FROM brain_file WHERE project_id = ? AND path IS NOT NULL LIMIT 1`)
      .get(projectId) as { path?: string | null; relative_path?: string | null } | undefined
    const abs = String(rootRow?.path ?? "")
    const rel = String(rootRow?.relative_path ?? "")
    if (abs.length > 0 && rel.length > 0 && abs.endsWith(rel)) {
      const root = abs.slice(0, abs.length - rel.length).replace(/\/+$/, "")
      if (root.length > 0) {
        for (const m of loadWorkspacePackages(root)) {
          if (m.name && m.directory) workspacePackages.set(m.name, m.directory)
        }
      }
    }
  } catch {
    /* no readable manifest is not a declaration; the map stays empty (historical rule) */
  }

  // [TRAP 2] `relative_path` is what the resolver probes against, so the map is keyed on it
  // verbatim — no "./" prefix, no leading slash. `relative_path` is already project-relative and
  // POSIX-spelled by the indexer; normalising it here would break the join in a way that only
  // shows up as every row being refused.
  const languageByFile = new Map<string, string>()
  for (const r of rawDb
    .prepare(`SELECT id, relative_path, COALESCE(language, '') AS language FROM brain_file WHERE project_id = ?`)
    .all(projectId) as any[]) {
    const id = String(r.id)
    let p = String(r.relative_path ?? "").replace(/\\/g, "/")
    if (p.startsWith("./")) p = p.slice(2)
    if (p.length === 0) continue
    filePath.set(id, p)
    languageByFile.set(id, String(r.language ?? "").toLowerCase())
    // A later duplicate overwrites; two files cannot share a relative path inside one project.
    fileIdByPath.set(p, id)
  }

  const symbolsByFile = new Map<string, Map<string, string[]>>()
  const symbolFile = new Map<string, string>()
  // [TRAP 9] A MEMBER IS NOT IN LEXICAL SCOPE. Populated here because `planBindingResolutions`
  // cannot tell from `symbolsByFile` alone whether a declaration is a lexical binding or a class
  // member, and GATE 1 must not refuse a bare reference on the strength of a member.
  const memberSymbols = new Set<string>()
  // A symbol owned by a MODULE is a TOP-LEVEL declaration in the module's lexical scope, not a
  // class/object member. Python gives every top-level function the module's owner symbol, so
  // without this the Python import-bound route would refuse the very functions it must bind
  // (`is_prepared` in `_types.py` is a `function` owned by the `_types` module).
  const moduleOwned = new Set<string>()
  for (const r of rawDb
    .prepare(`SELECT id FROM brain_symbol WHERE project_id = ? AND symbol_type = 'module'`)
    .all(projectId) as any[]) {
    moduleOwned.add(String(r.id))
  }
  // OBJECT-LITERAL METHODS: symbols of a member kind with NO owner. `export default { alpha(){} }`
  // declares `alpha` as a member of the module, not of a class, and the store records it with
  // `owner_symbol_id` NULL — so `memberSymbols` (which keys on an owner) does not carry it.
  const objectLiteralMembers = new Set<string>()
  for (const r of rawDb
    .prepare(`SELECT id, file_id, name, owner_symbol_id, symbol_type FROM brain_symbol WHERE project_id = ?`)
    .all(projectId) as any[]) {
    const sid = String(r.id)
    const fid = String(r.file_id)
    const name = String(r.name ?? "")
    if (name.length === 0) continue
    symbolFile.set(sid, fid)
    if (r.owner_symbol_id && !moduleOwned.has(String(r.owner_symbol_id))) memberSymbols.add(sid)
    else if (["method", "property"].includes(String(r.symbol_type ?? ""))) objectLiteralMembers.add(sid)
    let byName = symbolsByFile.get(fid)
    if (!byName) symbolsByFile.set(fid, (byName = new Map()))
    const list = byName.get(name)
    if (list) list.push(sid)
    else byName.set(name, [sid])
  }

  // ── imports / re-exports, from the `imports` RELATIONSHIP  [TRAP 1] ──────────────────────
  const importsByFile = new Map<string, BindingImport[]>()
  const reexportsByFile = new Map<string, Map<string, BindingReexport[]>>()
  const starsByFile = new Map<string, string[]>()
  const stats: BindingIndexBuildStats = {
    files: filePath.size,
    symbols: symbolFile.size,
    importEdges: 0,
    importBindings: 0,
    reexportEdges: 0,
    starEdges: 0,
    externalSpecifiers: 0,
  }

  const isRelative = (spec: string): boolean =>
    spec.startsWith("./") || spec.startsWith("../") || spec === "." || spec === ".."

  // The importer file is the row's SOURCE. `source_symbol_id` is NULL on these edges (they are
  // file-level), so the file is recovered from `source_external` — which holds the source
  // symbol's name for symbol-level rows and, for a file-level imports edge, the FILE's identity.
  // The reliable route is the id: `<project>:rel:<sourceId>:<targetId>:<type>:<line>`, so the
  // source id is read from the id rather than guessed from `source_external`.
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.metadata AS md, r.target_external AS tgt
         FROM brain_relationship r
        WHERE r.project_id = ? AND r.relationship_type = 'imports'`,
    )
    .all(projectId) as any[]

  for (const r of rows) {
    stats.importEdges++
    const md = jsonParse(r.md) ?? {}

    // [TRAP 5]: a re-export is not an import.
    if (md.isReExport === true) {
      stats.reexportEdges++
      const spec = specifierOf(md, r.tgt)
      const srcFile = importerFileOf(String(r.id), projectId, filePath, symbolFile)
      if (srcFile && spec.length > 0) {
        if (md.starForm === "all") {
          const list = starsByFile.get(srcFile)
          if (list) list.push(spec)
          else starsByFile.set(srcFile, [spec])
          stats.starEdges++
        } else if (md.starForm === "namespace") {
          // Binds ONE local name in this file and redistributes nothing, so it is an ordinary
          // import of a namespace object — not a redistribution, and not a clause with a member.
          //
          // Nothing is filed: a namespace binding carries no member, and the resolver reads
          // members through the receiver on the row itself.
        } else {
          // ── [TRAP 9] A NAMED RE-EXPORT CLAUSE: `export { a as b } from './m'`, and every
          // member of a multi-line `export { ... } from './m'` block. This branch did not exist
          // in the first version — only `starForm` was handled — so `reexportsByFile` stayed
          // EMPTY for every barrel in the corpus and the `import-reexport` route could never
          // fire. MEASURED: 196 re-export edges on `internal/client/index.js` alone produced
          // zero entries, and `user_effect` (exported at line 131 of a multi-line block) was
          // detached despite the barrel's surface listing it.
          //
          // `exportedAs` is the name THIS file publishes; `declaredName` is the name it asks the
          // next module for. Both are recorded, because the chain is followed by what a consumer
          // asks for and remembers what to ask the next hop.
          const publishedAs = String(md.exportedAs ?? md.declaredName ?? "")
          if (publishedAs.length > 0 && publishedAs !== "*") {
            const declared = String(md.declaredName ?? publishedAs)
            let byName = reexportsByFile.get(srcFile)
            if (!byName) reexportsByFile.set(srcFile, (byName = new Map()))
            const arr = byName.get(publishedAs) ?? []
            arr.push({ module: spec, declared: declared && declared !== "*" ? declared : publishedAs })
            byName.set(publishedAs, arr)
            stats.reexportClauses = (stats.reexportClauses ?? 0) + 1
          }
        }
      }
      continue
    }

    const spec = specifierOf(md, r.tgt)
    if (spec.length === 0) continue
    const srcFile = importerFileOf(String(r.id), projectId, filePath, symbolFile)
    if (!srcFile) continue
    // ── PYTHON (R4): a Python import's specifier is a module path, not a relative path ──────
    //
    // `import requests` / `from requests.structures import CaseInsensitiveDict` spell a DOTTED
    // module path, and a relative import (`from .compat import x`, `from .. import y`) counts
    // LEADING DOTS (PEP 328). `isRelative` below accepts neither, so every Python import was
    // refused as a package. The Python branch files exactly the internal ones (relative, or a
    // dotted path that reaches a project file) — an external package stays excluded
    // (`externalSpecifiers`), and `bindingCandidateFiles` resolves the module to a project file.
    if (languageByFile.get(srcFile) === "python") {
      const isPythonRelative = spec.startsWith(".")
      // ── ONE OR MORE SEGMENTS (R5, PY-R5-02) ───────────────────────────────────────────────
      //
      // The first version required a DOT in the module name, so a single-segment project
      // module/package — `from pkg import thing`, `import pkg` where `pkg/__init__.py` or
      // `pkg.py` exists — was classified as an EXTERNAL package and never filed. Measured on
      // the re-export fixture: `consumer.py` imported `thing` from `pkg`, `pkg/__init__.py`
      // re-exported it from `.impl`, and the resolver was given ZERO import bindings for the
      // consumer (`importBindings` undercounted by the whole file). The predicate is now the
      // Python module grammar (one or more identifier segments); INTERNAL vs external is
      // decided by `resolvePythonModuleFile` against the project's own file table — a package
      // that names no project file is still counted external.
      const isPythonModule = isPythonRelative || /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(spec)
      if (isPythonModule) {
        // Resolve the module path to the project file it names, using the oracle the indexer
        // already trusts: the file table. A module is internal only when it names a real
        // project file (or a package directory with `__init__.py`); otherwise it is external.
        const resolvedId = resolvePythonModuleFile(spec, srcFile, filePath, fileIdByPath)
        if (!resolvedId) {
          stats.externalSpecifiers++
          continue
        }
      } else if (!isRelative(spec)) {
        stats.externalSpecifiers++
        continue
      }
      const importedAs = typeof md.importedAs === "string" && md.importedAs.length > 0 ? md.importedAs : ""
      // The item name the row's target carries: `module:item` (external spelling) or the bare
      // item (the analyzer's local spelling), or `module:*` for a namespace import.
      const tgt = String(r.tgt ?? "")
      const colon = tgt.lastIndexOf(":")
      const item = colon > 0 ? tgt.slice(colon + 1) : tgt.includes(":") ? tgt : tgt
      const declared = item && item !== "*" ? item : ""
      const local = importedAs || declared
      if (local.length === 0) continue
      const list = importsByFile.get(srcFile) ?? (importsByFile.set(srcFile, []), importsByFile.get(srcFile)!)
      if (item === "*" || item.length === 0) {
        // `import pkg` / `import pkg.sub` binds the module namespace under the root name.
        const rootBind = importedAs || spec.split(".")[0] || spec
        list.push({ module: spec, local: rootBind, declared: "*", kind: "namespace" })
        stats.importBindings++
        continue
      }
      list.push({ module: spec, local, declared, kind: "named" })
      stats.importBindings++
      continue
    }
    if (!isRelative(spec)) {
      // A PACKAGE THAT IS NOT A WORKSPACE MEMBER is not a file of this project;
      // `bindingCandidateFiles` refuses it by rule, so filing it would only add noise.
      // A WORKSPACE MEMBER (`@element-plus/utils` -> `packages/utils`) IS project code and
      // MUST be filed, or every call through the member import stays `refused-external-claim`
      // / unbound (TS-R-055). The member set is the project's OWN declaration.
      let isWorkspaceMember = false
      for (const name of workspacePackages.keys()) {
        if (spec === name || spec.startsWith(name + "/")) { isWorkspaceMember = true; break }
      }
      if (!isWorkspaceMember) {
        stats.externalSpecifiers++
        continue
      }
    }

    const bindings = Array.isArray(md.importedBindings) ? md.importedBindings : []
    // The analyzer publishes `declaredName` / `declaredKind` beside each clause member; when the
    // row is clause-less (a bare `require`/side-effect import) there is nothing to file.
    const declaredName = typeof md.declaredName === "string" ? md.declaredName : ""
    const declaredKind = typeof md.declaredKind === "string" ? md.declaredKind : ""

    if (bindings.length === 0) continue

    const list = importsByFile.get(srcFile) ?? (importsByFile.set(srcFile, []), importsByFile.get(srcFile)!)

    for (const raw of bindings) {
      // [TRAP 3] [TRAP 4]: the local name and the declared name are DIFFERENT fields.
      //
      // `importedBindings` carries the LOCAL spelling. For `import { beta as bee }` the analyzer
      // records the local `bee` here while `declaredName` carries `beta`. For a namespace import
      // it carries the local `ns` with `declaredName` of `"*"`.
      const text = String(raw ?? "").trim()
      if (text.length === 0) continue
      // A clause that still carries the `a as b` shape (older rows) is split on the LAST " as "
      // so a declared name containing the word cannot be mis-split.
      const asIdx = text.lastIndexOf(" as ")
      const local = asIdx >= 0 ? text.slice(asIdx + 4).trim() : text
      if (local.length === 0) continue

      let declared = declaredName
      if (declared.length === 0 && asIdx >= 0) declared = text.slice(0, asIdx).trim()
      if (declared.length === 0) declared = local

      // A NAMESPACE BINDING'S SHAPE IS NOT ALWAYS IN `declaredKind`. The TypeScript lane emits
      // `import * as ns from './m'` as a whole-module binding (`<leaf>\0<module>:*`,
      // `metadata.localBinding=true`, `metadata.alias=<local ns>`) and carries NO `declaredKind`,
      // so the old test read it as an ordinary named binding and the namespace-member route below
      // could never fire for TypeScript. The whole-module spelling is the same fact the JavaScript
      // lane records as `declaredKind: "namespace"`; read both.
      const wholeModuleTarget =
        typeof r.tgt === "string" && (r.tgt.includes("\u0000") || r.tgt.endsWith(":*"))
      // A CommonJS module load (`const req = require('./m')`) binds the module object itself; the
      // JS analyzer records `isRequire: true` with the local name in `importedBindings` and no
      // `declaredKind`. Classify it by that fact so the member route knows the receiver names the
      // whole module, not one exported symbol.
      const isRequireBinding = md.isRequire === true && md.isDynamicImport !== true && local !== ""
      const isNamespace =
        declaredKind === "namespace" ||
        declared === "*" ||
        (md.unresolved === true && declared === "*") ||
        (md.localBinding === true && wholeModuleTarget && typeof md.alias === "string" && md.alias.length > 0)
      if (isNamespace) {
        // The module namespace binds the local name and nothing else; members arrive through the
        // row's `calleeExpression` receiver, which the resolver already reads.
        list.push({ module: spec, local, declared: "*", kind: "namespace" })
        stats.importBindings++
        continue
      }
      if (isRequireBinding) {
        list.push({ module: spec, local, declared: "*", kind: "require" })
        stats.importBindings++
        continue
      }
      list.push({ module: spec, local, declared, kind: declaredKind || "named" })
      stats.importBindings++
    }
  }

  // ── the recorded EXPORT SURFACE (per file) ───────────────────────────────────────────────
  // `exportsByFile` is the set of names a file is RECORDED as publishing. The resolver uses it
  // to prove a module really offers the name before binding to it. A file absent from this map
  // is "no recorded surface", which the resolver treats as unprovable — deliberately different
  // from "publishes nothing", which is an empty Set.
  //
  // [TRAP 6], and this one made the built index useless before it was found: an `exports` edge is
  // FILE-LEVEL, so `source_symbol_id` is NULL on every one (measured: 0 of 63 on the express
  // store). Keying the surface by `symbolFile.get(source_symbol_id)` therefore filed NOTHING and
  // left `exportsByFile` all but empty (33 entries for 7,006 files). The exporting file is named
  // by the edge's own `source_external` spelling, which is a project-relative path for a
  // file-level export.
  const exportsByFile = new Map<string, Set<string>>()
  // [TRAP 10] published name -> declared LOCAL name, per file (`export { X as Y }`).
  const localAliasesByFile = new Map<string, Map<string, string>>()
  // DEFAULT EXPORT SYMBOL per file: the declaration a default import binds.
  // `import h from './d'; h()` names the module's DEFAULT export. The export row carries
  // `isDefault: true` and (for a named default declaration) its declared symbol id; the
  // import row carries only the local alias `h`. Without this map the default-import call
  // had no name to look up and stayed unresolved.
  const defaultExportSymbols = new Map<string, string[]>()
  // DEFAULT EXPORT BY LOCAL NAME: `const utils = {...}; export default utils` — the default export
  // edge names the local binding (`metadata.localName`) and may carry NO target symbol, so the
  // declaration is found by that name in the exporting file. Members reached through the default
  // import are then the members of that object/class symbol.
  const defaultExportNames = new Map<string, string[]>()
  for (const r of rawDb
    .prepare(
      `SELECT r.source_symbol_id AS sid, r.source_external AS src, r.target_external AS tgt,
              json_extract(r.metadata, '$.localName') AS local_name,
              json_extract(r.metadata, '$.isDefault') AS is_default,
              r.target_symbol_id AS tsid
         FROM brain_relationship r
        WHERE r.project_id = ? AND r.relationship_type = 'exports'`,
    )
    .all(projectId) as any[]) {
    const name = String(r.tgt ?? "").trim()
    if (name.length === 0) continue
    let fid: string | undefined
    if (r.sid) fid = symbolFile.get(String(r.sid))
    if (!fid) fid = fileIdOfPath(String(r.src ?? "").replace(/\\/g, "/").replace(/^\.\//, ""), filePath) ?? undefined
    if (!fid) continue
    const set = exportsByFile.get(fid) ?? (exportsByFile.set(fid, new Set()), exportsByFile.get(fid)!)
    set.add(name)
    if (Number(r.is_default) === 1 && r.tsid) {
      const arr = defaultExportSymbols.get(fid) ?? (defaultExportSymbols.set(fid, []), defaultExportSymbols.get(fid)!)
      arr.push(String(r.tsid))
    }
    if (Number(r.is_default) === 1) {
      const ln = r.local_name === null || r.local_name === undefined ? "" : String(r.local_name).trim()
      // also allow defaultExportLocalName metadata (the default export expression form)
      let local = ln
      if (local.length === 0) {
        const dfl = rawDb
          .prepare(`SELECT json_extract(metadata, '$.defaultExportLocalName') AS n FROM brain_relationship WHERE project_id = ? AND relationship_type = 'exports' AND json_extract(metadata, '$.isDefault') = 1 AND source_external = ? LIMIT 1`)
          .get(projectId, String(r.src ?? ""))
        if (dfl) local = String((dfl as any).n ?? "").trim()
      }
      if (local.length > 0) {
        const arr = defaultExportNames.get(fid) ?? (defaultExportNames.set(fid, []), defaultExportNames.get(fid)!)
        arr.push(local)
        // A NAMED DEFAULT DECLARATION (`export default function make(){}` / `export default
        // class Main {}`) records its declaration's name in `localName` and leaves the export
        // row's target_symbol_id NULL (the name `default` is denylisted, so no name lookup could
        // bind it). With no tsid the default-importer route had nothing to bind to, so
        // `import Def from './d.js'; Def()` stayed unresolved. Recover the ONE same-file symbol
        // that carries that local name — never a guess (more than one, or none, leaves the
        // default unresolved, exactly as before). (JS default import, 2026-12-26)
        if (!r.tsid) {
          const hits = symbolsByFile.get(fid)?.get(local) ?? []
          if (hits.length === 1) {
            const symArr = defaultExportSymbols.get(fid) ?? (defaultExportSymbols.set(fid, []), defaultExportSymbols.get(fid)!)
            if (!symArr.includes(hits[0]!)) symArr.push(hits[0]!)
          }
        }
      }
    }
    // [TRAP 10] A LOCAL EXPORT ALIAS PUBLISHES A NAME THE FILE DOES NOT DECLARE.
    // `export { var_builder as var }` puts `var` on the surface while the declaration is
    // `var_builder`, so a consumer importing `var` is decidable to `var_builder` — and without
    // this map the surface gate passes, the symbol lookup misses, and the row stays detached.
    // The declared name is recorded on the edge as `metadata.localName`; when it is absent the
    // published name IS the declared one and no alias entry is written.
    const localName = r.local_name === null || r.local_name === undefined ? "" : String(r.local_name).trim()
    if (localName.length > 0 && localName !== name) {
      let byPub = localAliasesByFile.get(fid)
      if (!byPub) localAliasesByFile.set(fid, (byPub = new Map()))
      byPub.set(name, localName)
      stats.localExportAliases = (stats.localExportAliases ?? 0) + 1
    }
  }

  // member id -> owner id (null when the member has no owner, i.e. an object-literal method).
  // `defaultObjectMemberAllows` uses this to keep a DEFAULT-EXPORT OBJECT's members apart from a
  // default-exported CLASS's methods: `export default { alpha(){} }` has no owner, while
  // `export default class Foo { alpha(){} }` owns `alpha`.
  const memberOwner = new Map<string, string | null>()
  for (const r of rawDb
    .prepare(`SELECT id, owner_symbol_id FROM brain_symbol WHERE project_id = ?`)
    .all(projectId) as any[]) {
    const sid = String(r.id)
    if (memberSymbols.has(sid)) memberOwner.set(sid, r.owner_symbol_id ? String(r.owner_symbol_id) : null)
  }

  const index: BindingIndex = {
    filePath,
    fileIdByPath,
    languageByFile,
    symbolsByFile,
    symbolFile,
    memberSymbols,
    objectLiteralMembers,
    memberOwner,
    defaultExportSymbols,
    defaultExportNames,
    localAliasesByFile,
    importsByFile,
    exportsByFile,
    reexportsByFile,
    starsByFile,
    workspacePackages,
  }

  return { index, stats }
}

/**
 * The importer FILE of an `imports` edge, from the row id.
 *
 * Row ids are `<project>:rel:<sourceId>:<targetId>:<type>:<line>`. The source id is either a
 * symbol id (`<project>:<relPath>` for file-level rows) or a bare symbol name for symbol-level
 * ones. Reading `source_external` instead would be a guess — it is a NAME, and two files can
 * declare the same name. The id is the identity, so it is what is parsed.
 */
function importerFileOf(
  rowId: string,
  projectId: string,
  filePath: Map<string, string>,
  symbolFile: Map<string, string>,
): string | null {
  // [TRAP 8] AN `imports` EDGE HAS TWO SOURCE FORMS, AND THE SECOND ONE IS THE COMMON ONE.
  //
  // MEASURED: of 2,646 imports edges on the svelte store, 828 carry a NULL `source_external`,
  // and those are exactly the SYMBOL-LEVEL edges — the row id is
  //   <project>:rel:<symbolId>:<target>:imports:<line>
  // where `<symbolId>` is `<project>:<relPath>:<name>:<line>`, NOT the `file:` form
  //   <project>:rel:file:<relPath>:<target>:imports:<line>
  // A parser that only knows the `file:` form returns null for every symbol-level edge, so
  // every namespace import (`import * as w from '../warnings.js'`) is silently DROPPED: the
  // binding never reaches `importsByFile`, the namespace route never fires, and 488 namespace
  // rows measured as detached for a reason that was entirely in this projection.
  //
  // Both forms are therefore resolved, and the symbol form goes through `symbolFile` because a
  // symbol id is the only identity the row carries.
  const marker = ":rel:"
  const at = rowId.indexOf(marker)
  if (at < 0) return null
  let rest = rowId.slice(at + marker.length)
  if (rest.length === 0) return null

  // FORM A: `<project>:rel:file:<relPath>:...`
  if (rest.startsWith("file:")) {
    rest = rest.slice(5)
    const parts = rest.split(":")
    let best: string | null = null
    for (let i = 1; i <= parts.length; i++) {
      const fid = fileIdOfPath(parts.slice(0, i).join(":"), filePath)
      if (fid) best = fid
    }
    return best
  }

  // FORM B: `<project>:rel:<symbolId>:<target>:imports:<line>`. The symbol id is the HEAD; its
  // own colons make a right-split necessary, so every prefix of the remainder is tried as a
  // symbol id and the LONGEST hit wins (a symbol id is unique inside a project).
  const parts = rest.split(":")
  let best: string | null = null
  for (let i = 1; i <= parts.length; i++) {
    const cand = parts.slice(0, i).join(":")
    const fid = symbolFile.get(cand)
    if (fid) best = fid
    // A prefix that is itself a file path also places the edge (a FILE-level row whose source
    // was written without the `file:` marker).
    const byPath = fileIdOfPath(cand, filePath)
    if (byPath) best = byPath
  }
  return best
}

/** A file id for a relative path, by the id convention `<project>:<relPath>` — else by scan. */
function fileIdOfPath(relPath: string, filePath: Map<string, string>): string | null {
  if (relPath.length === 0) return null
  for (const [fid, p] of filePath) {
    if (p === relPath) return fid
  }
  return null
}
