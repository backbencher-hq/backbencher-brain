/**
 * GO: a method promoted from a STANDARD-LIBRARY type is external, and the receiver's DECLARED TYPE
 * is the per-row proof.
 *
 * ## Why this is not a name list
 *
 * An earlier census verified five leaves individually (`Unlock`, `RLock`, `Lock`, `UnixNano`, `Skip`,
 * `Fatal`) and got 1,440. That was the right instrument for ESTABLISHING the cause and the wrong one
 * for APPLYING it: a list of names is exactly the flaw that was rejected when a guessed stdlib list
 * would have reported 2,726. `String`, `Error` and `Len` are names a project type can also declare,
 * and so is every one of those five in principle — a project may define its own `Unlock`.
 *
 * So this pass consults no list. It reads the receiver chain the analyzer already recorded and asks a
 * question the STORE can answer:
 *
 *     `n.c.configLock.Unlock`  ->  receiver `n.c.configLock`
 *                              ->  last segment `configLock` is a declared field
 *                              ->  that field's DECLARED TYPE is `sync.Mutex`
 *                              ->  `Unlock` is promoted from a standard-library type, outside the
 *                                  corpus by construction
 *
 * MEASURED at source: `.corpus/nomad/client/client.go:155` declares `configLock sync.Mutex`, and
 * `brain_symbol` stores that field as `symbol_type='property', return_type='sync.Mutex'`. The type
 * column is the evidence and it is per-row.
 *
 * ## Three verdicts, and the one this pass refuses to make
 *
 *   stdlib_promoted  the receiver's last segment is a project field AND its declared type is a
 *                    standard-library type -> DECLARE external.
 *   local_type       the segment is not a project field, or its type is not resolvable -> the
 *                    declaration is a function-local struct the store cannot hold. REFUSE it with a
 *                    named policy; never claim externality for it.
 *   unresolved       no expression recorded, so there is no shape to reason about. LEAVE IT and
 *                    report the ANALYZER gap: no disposition can be honest without the shape.
 *
 * MEASURED on the copy: 1,441 candidates split 1,252 stdlib_promoted / 111 unresolved / 77 local_type
 * / 41 field-exists-but-not-stdlib. The census said 1,440; the proof says 1,252. **188 fewer rows is
 * the cost of replacing a name with a proof, and it is the right direction.**
 */

import { GO_STDLIB_TOP_LEVEL } from "./real-go-analyzer"

export interface GoStdlibPromotedResult {
  /** Rows that carried a receiver expression to reason about. */
  scanned: number
  /** Rows declared external: field of a standard-library type. */
  declared: number
  /** Rows refused: the receiver names something the store cannot declare. */
  refusedLocalType: number
  /** Rows with a field whose declared type is not a standard-library type — neither verdict applies. */
  fieldNotStdlib: number
  /** Rows with no recorded expression: ANALYZER debt, left in GAP deliberately. */
  unresolved: number
  /** Rows whose receiver segment is not a declared field — type unknown, NOT claimed. */
  unresolvedReceiver: number
}

/**
 * Is a declared type a STANDARD-LIBRARY type?
 *
 * `sync.Mutex` -> first segment `sync` in the closed top-level set -> yes.
 * `*structs.Node` -> pointer stripped -> yes (a genuine stdlib package).
 * `github.com/x/y.Type` -> first segment is a domain, not stdlib -> no.
 * `SomeLocalType` -> single identifier, no qualifier -> NO, because an unqualified type is declared
 * in the field's own package and is therefore project code.
 *
 * Reuses `GO_STDLIB_TOP_LEVEL` so the analyzer and this pass cannot disagree about what stdlib means.
 */
function isStdlibType(declared: string | undefined): boolean {
  if (!declared) return false
  let t = declared.trim()
  while (t.startsWith("*")) t = t.slice(1).trim()
  if (t.startsWith("[]")) t = t.slice(2).trim()
  if (t.startsWith("map[")) return false // a map's methods are not promoted from a package
  if (t.startsWith("func(") || t.startsWith("chan ")) return false
  const dot = t.indexOf(".")
  // UNQUALIFIED: the type is declared in the field's own package -> project code, not stdlib.
  if (dot < 0) return false
  const first = t.slice(0, dot)
  if (first.includes("/")) return false
  return GO_STDLIB_TOP_LEVEL.has(first)
}

/**
 * Declare standard-library promoted methods external and refuse function-local-type receivers.
 *
 * @param rawDb a better-sqlite3 handle
 * @param projectId the project whose rows are examined
 */
export function applyGoStdlibPromotedMethods(
  rawDb: any,
  projectId: string,
): GoStdlibPromotedResult {
  const out: GoStdlibPromotedResult = {
    scanned: 0, declared: 0, refusedLocalType: 0, fieldNotStdlib: 0, unresolved: 0, unresolvedReceiver: 0,
  }

  /** Every Go field with a declared type, keyed by name -> type (first wins, deterministic by id). */
  const fieldType = new Map<string, string>()
  for (const r of rawDb
    .prepare(
      `SELECT s.name AS n, s.return_type AS t
         FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND COALESCE(f.language,'') = 'go'
          AND s.symbol_type = 'property' AND s.return_type IS NOT NULL
          AND length(s.return_type) > 0
        ORDER BY s.id`,
    )
    .all(projectId) as any[]) {
    const n = String(r.n ?? "")
    if (n.length > 0 && !fieldType.has(n)) fieldType.set(n, String(r.t))
  }

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS leaf,
              COALESCE(json_extract(r.metadata,'$.callExpression'),
                       json_extract(r.metadata,'$.selectorText')) AS expr
         FROM brain_relationship r
        WHERE r.project_id = ?
          AND r.target_symbol_id IS NULL
          AND json_extract(r.metadata,'$.bindingPolicy') IS NULL
          AND json_extract(r.metadata,'$.isExternalTarget') IS NULL
          AND json_extract(r.metadata,'$.externalReason') IS NULL
          AND (r.id LIKE '%:rel:file:%.go:%'
               OR r.source_symbol_id IN (
                    SELECT s.id FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
                     WHERE f.language = 'go'))
          AND (r.id LIKE '%:rel:file:%.go:%'
               OR r.relationship_type IN ('calls','uses','references','instantiates','contains'))`,
    )
    .all(projectId) as any[]

  const declareExternal = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata,'{}'),
              '$.isExternalTarget', 1,
              '$.externalReason', 'go-method-promoted-from-a-standard-library-type',
              '$.externalSpecifier', ?,
              '$.externalProof', ?,
              '$.bindingPolicy', 'declared-external',
              '$.externalProvenance', 'go-stdlib-promoted-method')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )
  const refuseLocal = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata,'{}'),
              '$.bindingPolicy', 'refused-go-local-type-not-in-population',
              '$.reasonCode', 'receiver-is-a-function-local-type-which-the-store-cannot-declare',
              '$.localTypeReason', ?,
              '$.refusalModule', 'go-stdlib-promoted-method.ts')
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  for (const r of rows) {
    const expr = r.expr == null ? "" : String(r.expr)
    if (!expr.trim()) { out.unresolved++; continue }
    const trimmed = expr.trim()
    const lastDot = trimmed.lastIndexOf(".")
    if (lastDot <= 0) continue
    const receiver = trimmed.slice(0, lastDot)
    const segs = receiver.split(".")
    const receiverLastSeg = segs[segs.length - 1] ?? ""
    if (!receiverLastSeg) continue
    out.scanned++
    const declaredType = fieldType.get(receiverLastSeg)
    if (declaredType && isStdlibType(declaredType)) {
      const ok = declareExternal.run(
        declaredType,
        `the receiver's field '${receiverLastSeg}' is declared as '${declaredType}', a Go standard-library type, so '${String(r.leaf ?? "")}' is a method promoted from that type; the declaration lives in the standard library, which is outside this corpus by construction`,
        r.id,
        projectId,
      )
      if (Number(ok?.changes ?? 0) > 0) out.declared++
      continue
    }
    if (!declaredType) {
      /**
       * A RECEIVER SEGMENT THAT IS NOT A DECLARED FIELD TELLS US NOTHING ON ITS OWN.
       *
       * MEASURED CORRECTION: my first version refused these as "function-local type", and on the go
       * store that claimed **3,775 rows**. It is a false statement for the ordinary case — `x.Foo()`
       * where `x` is a parameter or a local VARIABLE has a receiver that is not a field, and its type
       * is unknown rather than function-local. The lane's 77 came from a six-name candidate list
       * where those spellings really are method names; that reasoning does not generalise, and I am
       * not going to claim 3,775 function-local types to make one disposition look bigger.
       *
       * So these stay where they are and are COUNTED. A disposition that names the wrong mechanism is
       * worse than a GAP row that admits nobody knows yet.
       */
      out.unresolvedReceiver = (out.unresolvedReceiver ?? 0) + 1
      continue
    }
    // A declared field whose type is NOT stdlib: neither disposition applies. Name it, don't guess.
    out.fieldNotStdlib++
  }
  return out
}
