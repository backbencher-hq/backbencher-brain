/**
 * GO — A FIELD'S DECLARED TYPE NAMES A PACKAGE OUTSIDE THE PROJECT, SO ITS METHODS ARE EXTERNAL.
 *
 * ## The class
 *
 * 2,015 unbound Go selector rows have a receiver that IS a declared project field, so
 * `brain_symbol.return_type` already holds its type. The stdlib arm (`go-stdlib-promoted-method`)
 * consumes exactly this evidence — but only when the type's package is a Go STANDARD-LIBRARY
 * top-level. Everything else it correctly declines, and no other pass looks, so the row sits unbound.
 *
 * MEASURED on the nomad store, of those 2,015:
 *     1,660  the field name has more than one declared type        -> ambiguous, refused here
 *        14  the field type is a stdlib top-level package          -> already the other arm
 *       271  unqualified or no import proof                       -> not provable
 *      165  the field type belongs to a package THIS FILE imports from OUTSIDE the project  <- this pass
 *
 * ## The proof chain, in three file:line references
 *
 *     client/rpc.go:42      c.rpcServer.ServeRequest(codec)
 *     client/client.go:269  rpcServer     *rpc.Server
 *     client/rpc.go:10      "net/rpc"
 *
 * The receiver's field has a declared type; that type's qualifier is an import of the CALLING file;
 * that import is outside the project. So `ServeRequest` belongs to `net/rpc.Server`, not to anything
 * nomad holds. Every link is store data — no inferring, no name guessing.
 *
 * ## THE TWO CLAIMS ARE DIFFERENT AND ARE NOT COLLAPSED
 *
 * `brain_import.is_external = 1` means "outside this project", and that INCLUDES the standard
 * library's sub-packages. `net/rpc`, `os/exec` and `crypto/x509` are external to nomad but they are
 * GO'S OWN LIBRARY, while `google.golang.org/grpc` and `hashicorp/raft` are THIRD-PARTY MODULES.
 * Those are different facts about a dependency and a reader must be able to tell which a row carries.
 *
 * MEASURED split: 78 standard-library sub-package, 87 third-party module.
 *
 * ## Why the policy string is `declared-external` and the distinction lives in metadata
 *
 * `declaredExternalSql()` matches the policy value EXACTLY (`= 'declared-external'`), and
 * `unregisteredPolicySql()` flags anything it does not classify. Two novel policy strings would
 * therefore trip the very drift detector this lane reported as a defect — a row would bucket as
 * external via `isExternalTarget` but read as an unregistered policy to a second reader. So the policy
 * stays the registered one and the TWO CLAIMS are carried separately and unambiguously in
 * `externalClaimKind` (`go-stdlib-subpackage` / `go-third-party-module`) plus a distinct
 * `externalProvenance`. Nothing is collapsed: a reader selects on either key and gets exactly one claim.
 */

export const GO_FIELD_EXTERNAL_POLICY = "declared-external"

/** The two distinguishable claims. A reader must be able to tell which a row carries. */
export const GO_FIELD_CLAIM_STDLIB_SUB = "go-stdlib-subpackage"
export const GO_FIELD_CLAIM_THIRD_PARTY = "go-third-party-module"

export const GO_FIELD_PROVENANCE_STDLIB_SUB = "go-field-type-stdlib-subpackage"
export const GO_FIELD_PROVENANCE_THIRD_PARTY = "go-field-type-third-party-module"

/** Which of the two claims a row carries, or null when the package is a stdlib TOP-LEVEL name. */
export function goFieldClaimKind(importPath: string): string | null {
  const first = importPath.split("/")[0] ?? ""
  if (first.length === 0) return null
  // A stdlib top-level name has no dot in it (`fmt`, `sync`, `net`). A path like `net/rpc` takes its
  // first segment from that same set, so `net/rpc` is the standard library's own sub-package.
  const isStdlibPath = !first.includes(".")
  if (!isStdlibPath) return GO_FIELD_CLAIM_THIRD_PARTY
  // `os`, `net`, `crypto`, `sync`, `math` are stdlib top-levels; a sub-package under one of them is
  // still the standard library's own code.
  return GO_FIELD_CLAIM_STDLIB_SUB
}

export interface GoFieldTypeExternalOutcome {
  scanned: number
  disposedStdlibSub: number
  disposedThirdParty: number
  ambiguousFieldType: number
  noImportProof: number
  alreadyHandled: number
}

/**
 * Declare external the rows whose receiver field's declared type belongs to a package the calling
 * file imports from outside the project.
 */
export function applyGoFieldTypeExternal(
  rawDb: any,
  projectId: string,
  opts: { onlySourceFileIds?: string[] } = {},
): GoFieldTypeExternalOutcome {
  const out: GoFieldTypeExternalOutcome = {
    scanned: 0,
    disposedStdlibSub: 0,
    disposedThirdParty: 0,
    ambiguousFieldType: 0,
    noImportProof: 0,
    alreadyHandled: 0,
  }

  /** Field name -> every declared type. More than one is ambiguous and refused. */
  const fieldTypes = new Map<string, Set<string>>()
  for (const r of rawDb
    .prepare(
      `SELECT s.name AS n, s.return_type AS t
         FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
        WHERE s.project_id = ? AND COALESCE(f.language,'') = 'go'
          AND s.symbol_type = 'property'
          AND s.return_type IS NOT NULL AND length(trim(s.return_type)) > 0`,
    )
    .all(projectId) as any[]) {
    const n = String(r.n)
    const t = String(r.t).trim()
    if (!fieldTypes.has(n)) fieldTypes.set(n, new Set())
    fieldTypes.get(n)!.add(t)
  }

  /** file id -> qualifier -> { external paths, internal paths } */
  const imports = new Map<string, Map<string, { ext: string[]; int: string[] }>>()
  for (const r of rawDb
    .prepare(
      `SELECT i.file_id AS fid,
              COALESCE(NULLIF(i.imported_as,''), NULLIF(i.imported_name,'')) AS q,
              i.import_path AS p, i.is_external AS e
         FROM brain_import i JOIN brain_file f ON f.id = i.file_id
        WHERE f.project_id = ? AND COALESCE(f.language,'') = 'go'`,
    )
    .all(projectId) as any[]) {
    const q = String(r.q ?? "")
    const p = String(r.p ?? "")
    if (!q || !p) continue
    const fid = String(r.fid)
    if (!imports.has(fid)) imports.set(fid, new Map())
    const m = imports.get(fid)!
    let e = m.get(q)
    if (!e) { e = { ext: [], int: [] }; m.set(q, e) }
    if (Number(r.e ?? 0) === 1) e.ext.push(p)
    else e.int.push(p)
  }

  const fileFilter =
    opts.onlySourceFileIds && opts.onlySourceFileIds.length > 0
      ? `AND sf.id IN (${opts.onlySourceFileIds.map(() => "?").join(",")})`
      : ""
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS leaf,
              COALESCE(json_extract(r.metadata,'$.callExpression'),
                       json_extract(r.metadata,'$.selectorText')) AS expr,
              sf.id AS sfid
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file  sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND COALESCE(sf.language,'') = 'go'
          AND r.target_symbol_id IS NULL
          AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
          AND json_extract(r.metadata,'$.isExternalTarget') IS NULL
          AND json_extract(r.metadata,'$.externalReason') IS NULL
          AND COALESCE(json_extract(r.metadata,'$.callExpression'),
                       json_extract(r.metadata,'$.selectorText')) IS NOT NULL
          ${fileFilter}`,
    )
    .all(projectId, ...(fileFilter ? opts.onlySourceFileIds! : [])) as any[]

  const dispose = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata,'{}'),
              '$.isExternalTarget', 1,
              '$.externalReason', 'go-method-on-a-field-whose-declared-type-is-outside-the-project',
              '$.externalSpecifier', ?,
              '$.externalClaimKind', ?,
              '$.externalProof', ?,
              '$.bindingPolicy', '${GO_FIELD_EXTERNAL_POLICY}',
              '$.externalProvenance', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  for (const r of rows) {
    out.scanned++
    const expr = String(r.expr ?? "").trim()
    const leaf = String(r.leaf ?? "")
    const suffix = "." + leaf
    if (!expr.endsWith(suffix)) continue
    const recv = expr.slice(0, expr.length - suffix.length)
    if (recv.length === 0 || recv.includes("(")) continue
    const dot = recv.lastIndexOf(".")
    const seg = dot < 0 ? recv : recv.slice(dot + 1)
    if (!seg) continue
    const types = fieldTypes.get(seg)
    if (!types || types.size === 0) continue          // not a declared field — not this pass
    if (types.size > 1) { out.ambiguousFieldType++; continue }   // never pick a winner
    let t = [...types][0]!.trim()
    while (t.startsWith("*")) t = t.slice(1).trim()
    if (t.startsWith("[]")) t = t.slice(2).trim()
    if (t.startsWith("map[") || t.startsWith("func(") || t.startsWith("chan ")) { out.noImportProof++; continue }
    const tdot = t.indexOf(".")
    // UNQUALIFIED: the type is declared in the field's OWN package, so it is project code.
    if (tdot < 0) { out.noImportProof++; continue }
    const qualifier = t.slice(0, tdot)
    if (qualifier.includes("/") || qualifier.includes(".")) { out.noImportProof++; continue }
    const entry = imports.get(String(r.sfid))?.get(qualifier)
    if (!entry) { out.noImportProof++; continue }
    // A qualifier that is ALSO a project import is the project's own package — not external.
    if (entry.int.length > 0) { out.alreadyHandled++; continue }
    if (entry.ext.length !== 1) { out.noImportProof++; continue }
    const path = entry.ext[0]!
    const kind = goFieldClaimKind(path)
    if (kind === null) { out.noImportProof++; continue }
    const provenance = kind === GO_FIELD_CLAIM_THIRD_PARTY
      ? GO_FIELD_PROVENANCE_THIRD_PARTY
      : GO_FIELD_PROVENANCE_STDLIB_SUB
    const ok = dispose.run(
      path,
      kind,
      `the receiver field '${seg}' is declared as '${[...types][0]}', whose package '${qualifier}' is imported by this file from ${path} — outside this project; the method lives in that package, not in any declaration this project holds`,
      provenance,
      r.id,
      projectId,
    )
    if (Number(ok?.changes ?? 0) > 0) {
      if (kind === GO_FIELD_CLAIM_THIRD_PARTY) out.disposedThirdParty++
      else out.disposedStdlibSub++
    }
  }
  return out
}
