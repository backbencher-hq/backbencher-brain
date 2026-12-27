/**
 * TYPESCRIPT — A `tsconfig.json` `paths` ALIAS IS A PROJECT MODULE, NOT AN EXTERNAL PACKAGE.
 *
 * ## The defect this closes (TS-B2-002)
 *
 * The TS analyzer's `isProjectLocalSpecifier` decides locality from path algebra and the
 * workspace package names: relative (`./`, `../`), absolute, or a manifest-declared package.
 * A `tsconfig.json` `paths` alias (`@/lib/f` -> `src/lib/f`) is NONE of those, so the analyzer
 * stamped `isExternalTarget: true` on the import edge and on every call row it bound to that
 * local name.
 *
 * MEASURED on a 3-file fixture (`src/client.ts` imports `@/lib/f` through `{"@/*":["src/*"]}`):
 *
 *   imports @/lib/f:helper  target src/lib/f.ts:helper  + isExternalTarget=1 + refused-external-claim
 *   calls   helper          target NULL, bindingPolicy declared-external-import
 *   calls   def             target NULL, bindingPolicy declared-external-import
 *
 * The module the alias names is IN the project, so the claim is false. And because the import
 * row was refused, the import-bound pass never saw the binding and the call rows stayed external.
 *
 * ## The rule
 *
 *   1. The project's OWN `path_aliases` table (written by the indexer from the same
 *      tsconfig `compilerOptions.paths`) resolves the row's specifier to a real project file
 *      — the same `applyPathAliasCandidates` + extension expansion the import resolver uses.
 *   2. The alias target module EXPORTS the bound name: a `name` declaration (`target_external`
 *      on an `exports` edge of that file), OR — for a default import — the module's single
 *      `isDefault` export. Exactly one export is required; ambiguity declines.
 *   3. A member call `ns.member()` through a resolved import binds only when the imported
 *      symbol owns exactly ONE member named `member`.
 *
 * IDEMPOTENT: a bound row no longer carries the external claim or a NULL target with the
 * policy, so a second run selects zero. Every decision writes its own proof in `bindingBasis`.
 */

import { applyPathAliasCandidates, type PathAliasRule } from "./path-aliases"

export interface TypeScriptPathAliasResult {
  scanned: number
  bound: number
  importRowsCleared: number
  aliasUnresolved: number
  notExported: number
  ambiguous: number
  memberUnresolved: number
}

export const TS_PATH_ALIAS_BASIS = "ts-path-alias-import"

/** Extensions probed for an alias target, in TypeScript's preference order. No regexes. */
const ALIAS_SUFFIXES = [".ts", ".tsx", ".mts", ".cts", ".d.ts", ".js", ".jsx", ".mjs", ".cjs", ""]
const ALIAS_INDEXES = ["/index.ts", "/index.tsx", "/index.d.ts", "/index.js"]

function pathAliasRules(rawDb: any, projectId: string): PathAliasRule[] {
  try {
    const row = rawDb
      .prepare(`SELECT value FROM brain_project_meta WHERE project_id = ? AND key = 'path_aliases'`)
      .get(projectId) as { value?: string } | undefined
    if (!row?.value) return []
    const parsed = JSON.parse(row.value)
    return Array.isArray(parsed) ? (parsed as PathAliasRule[]) : []
  } catch {
    return []
  }
}

export function applyTypeScriptPathAliasResolution(
  rawDb: any,
  projectId: string,
): TypeScriptPathAliasResult {
  const out: TypeScriptPathAliasResult = {
    scanned: 0,
    bound: 0,
    importRowsCleared: 0,
    aliasUnresolved: 0,
    notExported: 0,
    ambiguous: 0,
    memberUnresolved: 0,
  }
  const rules = pathAliasRules(rawDb, projectId)
  if (rules.length === 0) return out

  // Project-relative path -> file id. Every candidate expansion is looked up here.
  const fileByPath = new Map<string, string>()
  for (const r of rawDb
    .prepare(`SELECT id, relative_path FROM brain_file WHERE project_id = ?`)
    .all(projectId) as Array<{ id: string; relative_path: string }>) {
    fileByPath.set(String(r.relative_path), String(r.id))
  }
  if (fileByPath.size === 0) return out
  const pathByFile = new Map<string, string>()
  for (const [p, id] of fileByPath) pathByFile.set(id, p)

  const resolveAlias = (specifier: string): string | null => {
    for (const root of applyPathAliasCandidates(specifier, rules)) {
      for (const ext of ALIAS_SUFFIXES) {
        if (fileByPath.has(root + ext)) return root + ext
      }
      for (const idx of ALIAS_INDEXES) {
        if (fileByPath.has(root + idx)) return root + idx
      }
    }
    return null
  }

  // The candidate rows: TS/TSX rows that carry the analyzer's imported-binding evidence.
  // A call at MODULE level has no source symbol (`source_symbol_id IS NULL`,
  // `source_external = <relative path>`), and the first version of this query INNER JOINed
  // `brain_symbol`, so every module-level call through an alias stayed unresolved (TS-B3-005).
  // The file is recovered from the source symbol, else from `source_external`.
  const symRows = rawDb
    .prepare(
      `SELECT r.id AS id, r.relationship_type AS kind, r.target_external AS leaf,
              r.metadata AS metadata,
              COALESCE(ss.file_id, sfx.id) AS srcFileId,
              json_extract(r.metadata, '$.importedBinding.specifier') AS spec,
              json_extract(r.metadata, '$.importedBinding.binding') AS binding,
              json_extract(r.metadata, '$.calleeExpression') AS callee
         FROM brain_relationship r
         LEFT JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         LEFT JOIN brain_file   sf ON sf.id = ss.file_id
         LEFT JOIN brain_file  sfx ON sfx.id = (
               SELECT f.id FROM brain_file f WHERE f.project_id = r.project_id
                AND f.relative_path = r.source_external LIMIT 1
             )
        WHERE r.project_id = ?
          AND lower(COALESCE(sf.language, sfx.language, '')) IN ('typescript','tsx','mts','cts')
          AND r.target_symbol_id IS NULL
          AND json_extract(r.metadata, '$.importedBinding.specifier') IS NOT NULL`,
    )
    .all(projectId) as Array<{ id: string; kind: string; leaf: string; metadata: string; srcFileId: string; spec: string; binding: string; callee: string | null }>

  const importRows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS leaf, r.metadata AS metadata,
              json_extract(r.metadata, '$.module') AS spec,
              json_extract(r.metadata, '$.declaredKind') AS declaredKind
         FROM brain_relationship r
         JOIN brain_file sf ON sf.id = (
               SELECT f.id FROM brain_file f WHERE f.project_id = r.project_id
                AND (f.relative_path = r.source_external OR f.id = r.source_symbol_id)
                LIMIT 1
             )
        WHERE r.project_id = ?
          AND r.relationship_type = 'imports'
          AND lower(COALESCE(sf.language, '')) IN ('typescript','tsx','mts','cts')
          AND json_extract(r.metadata, '$.module') IS NOT NULL
          AND (r.target_symbol_id IS NULL
               OR json_extract(r.metadata, '$.isExternalTarget') = 1
               OR json_extract(r.metadata, '$.bindingPolicy') IS NOT NULL)`,
    )
    .all(projectId) as Array<{ id: string; leaf: string; metadata: string; spec: string; declaredKind: string | null }>

  const exportsOf = rawDb.prepare(
    `SELECT target_external AS name, target_symbol_id AS sym,
            json_extract(metadata, '$.isDefault') AS isDefault
       FROM brain_relationship
      WHERE project_id = ? AND relationship_type = 'exports' AND source_external = ?`,
  )
  const membersOf = rawDb.prepare(
    `SELECT id, symbol_type FROM brain_symbol
      WHERE project_id = ? AND owner_symbol_id = ? AND name = ?`,
  )
  const clearImportClaim = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_remove(COALESCE(metadata, '{}'),
              '$.isExternalTarget', '$.externalReason', '$.externalProof', '$.externalSpecifier',
              '$.bindingPolicy', '$.reasonCode')
      WHERE id = ? AND project_id = ?`,
  )
  const bindRow = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?,
            metadata = json_set(
              json_remove(COALESCE(metadata, '{}'),
                '$.isExternalTarget', '$.externalReason', '$.externalProof', '$.externalSpecifier',
                '$.bindingPolicy', '$.reasonCode'),
              '$.bindingBasis', ?,
              '$.bindingEvidence', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  // Cache the export surface per file so a file with many references pays one read.
  const surfaceCache = new Map<string, Array<{ name: string; sym: string | null; isDefault: number }>>()
  const surfaceOf = (fileId: string): Array<{ name: string; sym: string | null; isDefault: number }> => {
    let s = surfaceCache.get(fileId)
    if (!s) {
      s = []
      const rel = pathByFile.get(fileId) ?? ""
      for (const r of exportsOf.all(projectId, rel) as Array<{ name: string; sym: string | null; isDefault: number }>) {
        s.push({ name: String(r.name ?? ""), sym: r.sym ? String(r.sym) : null, isDefault: Number(r.isDefault ?? 0) })
      }
      surfaceCache.set(fileId, s)
    }
    return s
  }

  /** Resolve a local binding to an export of the module the alias names.
   *  Returns the symbol id, or null when the module does not export it / it is ambiguous.
   *  `import { default as X }` records `declaredKind: "named"` with `declaredName: "default"`, so a
   *  lookup of the name `default` is a DEFAULT-export query whatever `declaredKind` says (TS-B3-004). */
  const resolveExport = (
    moduleId: string,
    local: string,
    declaredKind: string | null,
  ): { sym: string | null; status: "ok" | "not-exported" | "ambiguous" } => {
    const surface = surfaceOf(moduleId)
    if (declaredKind === "default" || local === "default") {
      const defaults = surface.filter((e) => e.isDefault === 1 && e.sym)
      if (defaults.length === 0) return { sym: null, status: "not-exported" }
      if (defaults.length > 1) return { sym: null, status: "ambiguous" }
      return { sym: defaults[0]!.sym!, status: "ok" }
    }
    const named = surface.filter((e) => e.name === local)
    if (named.length === 0) return { sym: null, status: "not-exported" }
    if (named.length > 1) return { sym: null, status: "ambiguous" }
    if (!named[0]!.sym) return { sym: null, status: "not-exported" }
    return { sym: named[0]!.sym!, status: "ok" }
  }

  // `import { Foo as Bar } from '@/lib/f'` binds the LOCAL name `Bar` to the module's ORIGINAL
  // export `Foo`. The import edge spells `<specifier>:<declaredName>` (`@/lib/f:Foo`) while the
  // call/type rows carry `importedBinding.binding = "Bar"`, so a lookup of `Bar` in the module's
  // export surface misses. A map local name -> { declaredKind, declaredName } lets the row resolve
  // the export the alias actually names (TS-B3-003).
  const importKindByBinding = new Map<string, string | null>()
  const importDeclaredByBinding = new Map<string, string>()
  for (const r of importRows) {
    out.scanned++
    const moduleRel = resolveAlias(String(r.spec ?? ""))
    if (!moduleRel) { out.aliasUnresolved++; continue }
    const moduleId = fileByPath.get(moduleRel)!
    // Clear the false external classification wherever it was stamped.
    const cleared = clearImportClaim.run(String(r.id), projectId)
    if (Number((cleared as any)?.changes ?? 0) > 0) out.importRowsCleared++
    const rawLeaf = String(r.leaf ?? "")
    const original = rawLeaf.includes(":") ? rawLeaf.split(":").pop()! : rawLeaf
    // The local name(s) this edge binds: `metadata.importedBindings` (for an alias, the local
    // spelling) and `metadata.alias`. Fall back to the original name when no alias is recorded.
    const localNames: string[] = []
    let parsedImported: unknown = null
    try { parsedImported = JSON.parse(String(r.metadata ?? "{}")) } catch { parsedImported = null }
    const md = (parsedImported && typeof parsedImported === "object" ? parsedImported : {}) as Record<string, unknown>
    if (Array.isArray(md.importedBindings)) for (const b of md.importedBindings) if (typeof b === "string" && b.length > 0) localNames.push(b)
    if (typeof md.alias === "string" && md.alias.length > 0) localNames.push(md.alias)
    if (localNames.length === 0 && original) localNames.push(original)
    for (const ln of localNames) {
      importKindByBinding.set(ln, r.declaredKind ?? null)
      if (original) importDeclaredByBinding.set(ln, original)
    }
    if ((r.declaredKind === "default" || original === "default") && original) {
      const ex = resolveExport(moduleId, original, "default")
      if (ex.status === "ok" && ex.sym) {
        const res = bindRow.run(ex.sym, TS_PATH_ALIAS_BASIS, `the specifier '${r.spec}' is a project tsconfig path alias resolving to ${moduleRel}, whose default export is the imported binding`, String(r.id), projectId)
        if (Number((res as any)?.changes ?? 0) > 0) out.bound++
      } else if (ex.status === "ambiguous") out.ambiguous++
      else out.notExported++
    }
  }

  for (const r of symRows) {
    const moduleRel = resolveAlias(String(r.spec ?? ""))
    if (!moduleRel) { out.aliasUnresolved++; continue }
    const moduleId = fileByPath.get(moduleRel)!
    const binding = String(r.binding ?? "")
    if (!binding) continue
    const declaredKind = importKindByBinding.get(binding) ?? "named"
    // The import clause's ORIGINAL name: `import { Foo as Bar }` exports `Foo`, not `Bar`.
    // `importDeclaredByBinding` carries it; fall back to the binding itself when no alias exists.
    const declaredName = importDeclaredByBinding.get(binding) ?? binding
    const callee = String(r.callee ?? "")
    const isMember = callee.includes(".") && callee.slice(0, callee.indexOf(".")) === binding
    // A member call (`OBJ.member`) resolves the RECEIVER'S export first, then the member
    // owned by that symbol. A bare name resolves the binding's own export.
    const ex = resolveExport(moduleId, declaredName, declaredKind)
    if (ex.status !== "ok" || !ex.sym) {
      if (ex.status === "ambiguous") out.ambiguous++
      else out.notExported++
      continue
    }
    let target = ex.sym
    if (isMember) {
      const memberName = callee.slice(callee.indexOf(".") + 1)
      const members = membersOf.all(projectId, ex.sym, memberName) as Array<{ id: string; symbol_type: string }>
      if (members.length !== 1) { out.memberUnresolved++; continue }
      target = String(members[0]!.id)
    }
    const res = bindRow.run(
      target,
      TS_PATH_ALIAS_BASIS,
      `the calling file imports the binding '${binding}' from the tsconfig path alias '${r.spec}', which resolves to ${moduleRel}; that module exports the name`,
      String(r.id),
      projectId,
    )
    if (Number((res as any)?.changes ?? 0) > 0) out.bound++
  }
  return out
}
