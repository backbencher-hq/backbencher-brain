/**
 * TYPESCRIPT — NAMESPACE-QUALIFIED RECEIVERS (`N.f()`, `N.x`) ARE A PROVABLE OWNER CHANNEL.
 *
 * ## The defect this closes (TS-R-028 / TS-A-015)
 *
 * `namespace N { export function f() {} }` then `N.f()` — the analyzer now knows the receiver `N`
 * names a namespace declared in this file whose body declares `f`, and stamps
 * `metadata.owner = "N"` + `metadata.ownerEvidence = "namespace"`. The shared owner channel
 * (`member-owner-resolution.ts`) resolves an owner against `CLASS_LIKE = ["class","interface",
 * "trait","enum"]`, which does NOT include `namespace`, so the row lands in `ownerNotInPopulation`
 * and stays NULL (after being withdrawn by `typescriptUnresolvedReceiver`, which the analyzer no
 * longer stamps for a namespace owner).
 *
 * ## Why a separate, TS-scoped pass
 *
 * Widening CLASS_LIKE would move php/javascript/typescript together and the shared constant is the
 * priced one for the php census (the same reasoning `ruby-module-owner-resolution.ts` records for
 * `module`). This pass's only door is a TS/TSX source AND `ownerEvidence === "namespace"` — the
 * analyzer's own proof — so no other language and no other owner kind can move.
 *
 * ## The rule
 *
 *   1. the row is a `calls`/`uses`, TS/TSX-sourced, target NULL, and carries metadata.owner with
 *      ownerEvidence === "namespace";
 *   2. the owner name finds a namespace declared IN THE ROW'S OWN FILE (declaration merging may
 *      give several namespace symbols of that name in one file — their members are pooled);
 *   3. exactly ONE member of that name exists under those namespaces; a `calls` target must be a
 *      callable kind (`function`/`method`/`constructor`), a `uses` target may be any member.
 *      Ambiguity declines, never guesses.
 *
 * The bind CLEARS the withdrawal policy it replaces (a bound row asserting it was withdrawn is the
 * contradiction this fleet has already paid for) and records its own proof in `bindingBasis`.
 */
import type Database from "better-sqlite3"

export interface TypeScriptNamespaceOwnerResult {
  scanned: number
  bound: number
  ownerNotANamespace: number
  ownerAmbiguous: number
  noSuchMember: number
  memberAmbiguous: number
  notCallable: number
}

export const TS_NAMESPACE_OWNER_BASIS = "ts-namespace-owner"

const CALLABLE_KINDS = ["function", "method", "constructor"] as const

export function resolveTypeScriptNamespaceOwners(
  rawDb: Database.Database | any,
  projectId: string,
): TypeScriptNamespaceOwnerResult {
  const out: TypeScriptNamespaceOwnerResult = {
    scanned: 0,
    bound: 0,
    ownerNotANamespace: 0,
    ownerAmbiguous: 0,
    noSuchMember: 0,
    memberAmbiguous: 0,
    notCallable: 0,
  }

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.relationship_type AS kind, r.metadata AS metadata,
              r.target_external AS leaf, ss.file_id AS srcFileId
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND r.relationship_type IN ('calls','uses')
          AND r.target_symbol_id IS NULL
          AND r.target_external IS NOT NULL AND r.target_external <> ''
          AND r.metadata IS NOT NULL AND r.metadata LIKE '%"owner":%'
          AND lower(COALESCE(sf.language, '')) IN ('typescript','tsx')`,
    )
    .all(projectId) as Array<{ id: string; kind: string; metadata: string; leaf: string; srcFileId: string }>

  const nsInFile = rawDb.prepare(
    `SELECT id FROM brain_symbol
      WHERE project_id = ? AND file_id = ? AND symbol_type = 'namespace' AND name = ?`,
  )
  const membersOf = rawDb.prepare(
    `SELECT id, symbol_type FROM brain_symbol
      WHERE project_id = ? AND owner_symbol_id = ? AND name = ?`,
  )
  const bind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?,
            metadata = json_set(
              json_remove(COALESCE(metadata, '{}'), '$.bindingPolicy', '$.withdrawnReason'),
              '$.bindingBasis', '${TS_NAMESPACE_OWNER_BASIS}')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  for (const row of rows) {
    let owner = ""
    let evidence = ""
    try {
      const md = JSON.parse(String(row.metadata ?? "{}"))
      if (md && typeof md === "object") {
        if (typeof (md as any).owner === "string") owner = (md as any).owner
        if (typeof (md as any).ownerEvidence === "string") evidence = (md as any).ownerEvidence
      }
    } catch { /* unparseable metadata: decline */ }
    if (!owner || evidence !== "namespace") continue
    out.scanned++

    const nsIds = (nsInFile.all(projectId, String(row.srcFileId), owner) as Array<{ id: string }>).map((r) => String(r.id))
    if (nsIds.length === 0) { out.ownerNotANamespace++; continue }
    if (nsIds.length > 1) {
      // Declaration merging: multiple `namespace N` blocks in one file are one namespace and their
      // members are pooled — the member uniqueness test below decides.
    }

    const leaf = String(row.leaf)
    const found: Array<{ id: string; symbol_type: string }> = []
    for (const nsId of nsIds) {
      for (const m of membersOf.all(projectId, nsId, leaf) as Array<{ id: string; symbol_type: string }>) {
        found.push({ id: String(m.id), symbol_type: String(m.symbol_type ?? "") })
      }
    }
    if (found.length === 0) { out.noSuchMember++; continue }
    if (found.length > 1) { out.memberAmbiguous++; continue }
    const member = found[0]!
    const isCall = String(row.kind) === "calls"
    if (isCall && !(CALLABLE_KINDS as readonly string[]).includes(member.symbol_type)) {
      out.notCallable++
      continue
    }
    const res = bind.run(member.id, String(row.id), projectId)
    if (Number((res as any)?.changes ?? 0) > 0) out.bound++
  }

  return out
}
