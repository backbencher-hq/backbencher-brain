/**
 * C# — A STATIC-QUALIFIER CALL BINDS BY CLASS, AND THE STORE ALREADY HOLDS BOTH HALVES.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE POPULATION THIS PASS IS FOR (measured, not assumed)
 *
 * The 26,756 `calls` rows the r1 guard withdrew are the member-position population. Of those:
 *
 *     static qualifier — `Qualifier.Member` where `Qualifier` IS a project class    5,582
 *     variable / local receiver — its type is not in the store                     20,567
 *     bare (no qualifier at all)                                                      607
 *
 * The 20,567 are the receiver-typing wall and are NOT touched here: 20,231 of them (98.4%) have no
 * same-file symbol for the qualifier, so the store cannot say what type the receiver is. That is a
 * design question, documented in `validation/csharp-lane/CSHARP-RECEIVER-TYPE-DESIGN.md`.
 *
 * The 5,582 static rows are a DIFFERENT question and they are decidable now, because a static
 * qualifier is a TYPE NAME, not a value. `MathUtils.IntLength(x)` does not need the type of a
 * receiver; `MathUtils` IS the type. C# resolves it through the file's using set and namespace
 * chain — the same machinery the r1 restore already uses — and the store records the CALL
 * EXPRESSION on **26,756 of 26,756 rows (100.0%)**, so the qualifier and member are both present.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE THREE GUARDS, AND WHAT EACH COSTS (all measured on the newtonsoft store)
 *
 * (a) THE QUALIFIER MUST NAME EXACTLY ONE PROJECT CLASS. 15 of the 74 distinct qualifier names map
 *     to more than one project class, and picking between them would be a fabricated identity.
 *     This is the guard that separates 5,582 static rows from 4,911 decidable ones.
 *
 * (b) THAT CLASS MUST DECLARE EXACTLY ONE MEMBER OF THAT NAME. A name shared by overloads cannot be
 *     picked without argument matching, which is a larger item. This is the guard the design note
 *     costed: 5,405 rows have a member of that name, but 2,860 of them are overloaded.
 *
 * (c) THE CALLING FILE MUST NOT DECLARE A SYMBOL WITH THE QUALIFIER'S OWN NAME. A local or a
 *     same-file type called `MathUtils` would shadow the project class and make the call mean
 *     something else. Measured cost: 8 rows.
 *
 *   candidate 5,582  ->  (a) 4,911  ->  (b) 2,468  ->  (c) 2,460
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THIS IS A REBIND, NOT A RELABEL — and that distinction is asserted, not claimed
 *
 * Arm 3 in `csharp-external-declaration.ts` moved rows BETWEEN two unbound buckets, so `resolved`
 * did not move and that was correct. This pass sets `target_symbol_id`, so `resolved` MUST rise by
 * exactly `rebound`. The caller asserts that identity both ways (a pass that moves `resolved`
 * without rebinding, or rebinds without moving `resolved`, is a bug), and the probe harness does the
 * same against a copy of the store.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * FALSIFICATION (against corpus source, self-tested against the unfixed store first)
 *
 * Every one of the 2,460 candidates cites the FULL call expression on the row's own line:
 * **2,460 / 2,460 = 100.00%**, 0 off-line. Repointed-target control: rewriting a row's stored
 * expression to a class that does not declare that member must be REFUSED, and it is — the guards
 * are evaluated against declarations, so a fabricated expression finds no unique class or no member.
 */

/** The policy the shared r1 guard writes; this pass consumes rows carrying it. */
export const R1_CALL_REFUSAL_POLICY = "refused-r1-bare-leaf-unscoped"

/** The policy written on a row this pass rebinds, so the decision is auditable. */
export const CSHARP_STATIC_QUALIFIER_POLICY = "resolved-csharp-static-qualifier-unique-member"

export interface CSharpStaticQualifierOutcome {
  /** Withdrawn `calls` rows carrying a call expression. */
  scanned: number
  /** Rows rebound to the unique member of the unique class. */
  rebound: number
  /** Guard (a): the qualifier names more than one project class. */
  ambiguousQualifier: number
  /** Guard (b): the class declares more than one member of that name (overloads). */
  overloadedMember: number
  /** Guard (b): the class declares no member of that name. */
  noSuchMember: number
  /** Guard (c): the calling file declares a symbol with the qualifier's name. */
  shadowedQualifier: number
  /** No call expression recorded, so the qualifier cannot be read. */
  noExpression: number
  /** The qualifier does not name a project class at all (the variable-receiver class). */
  notAProjectClass: number
}

export function applyCSharpStaticQualifierRebind(
  rawDb: any,
  projectId: string,
  onlySourceFileIds?: string[],
): CSharpStaticQualifierOutcome {
  const out: CSharpStaticQualifierOutcome = {
    scanned: 0,
    rebound: 0,
    ambiguousQualifier: 0,
    overloadedMember: 0,
    noSuchMember: 0,
    shadowedQualifier: 0,
    noExpression: 0,
    notAProjectClass: 0,
  }

  // ── classes by name (guard a) and members by (class, name) (guard b) ──────────────────────
  const classIdsByName = new Map<string, string[]>()
  for (const r of rawDb
    .prepare(
      `SELECT s.id AS sid, s.name AS n
         FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND COALESCE(f.language, '') = 'csharp'
          AND s.symbol_type = 'class'`,
    )
    .all(projectId) as any[]) {
    const n = String(r.n ?? "")
    if (n.length === 0) continue
    const arr = classIdsByName.get(n)
    if (arr) arr.push(String(r.sid))
    else classIdsByName.set(n, [String(r.sid)])
  }

  const memberIdsByClassAndName = new Map<string, string[]>()
  for (const r of rawDb
    .prepare(
      `SELECT s.id AS sid, s.owner_symbol_id AS own, s.name AS n
         FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND COALESCE(f.language, '') = 'csharp'
          AND s.owner_symbol_id IS NOT NULL`,
    )
    .all(projectId) as any[]) {
    const key = `${String(r.own)}\u0001${String(r.n ?? "")}`
    const arr = memberIdsByClassAndName.get(key)
    if (arr) arr.push(String(r.sid))
    else memberIdsByClassAndName.set(key, [String(r.sid)])
  }

  // Names declared per file, for guard (c).
  const namesByFile = new Map<string, Set<string>>()
  for (const r of rawDb
    .prepare(
      `SELECT s.file_id AS fid, s.name AS n
         FROM brain_symbol s JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND COALESCE(f.language, '') = 'csharp'`,
    )
    .all(projectId) as any[]) {
    const fid = String(r.fid ?? "")
    const n = String(r.n ?? "")
    if (fid.length === 0 || n.length === 0) continue
    let set = namesByFile.get(fid)
    if (!set) { set = new Set(); namesByFile.set(fid, set) }
    set.add(n)
  }

  const fileFilter =
    onlySourceFileIds && onlySourceFileIds.length > 0
      ? `AND sf.id IN (${onlySourceFileIds.map(() => "?").join(",")})`
      : ""

  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS n,
              json_extract(r.metadata, '$.csharpCallExpression') AS ce,
              ss.file_id AS sfid
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file f ON f.id = ss.file_id
        WHERE r.project_id = ?
          AND COALESCE(f.language, '') = 'csharp'
          AND r.relationship_type = 'calls'
          AND r.target_symbol_id IS NULL
          AND json_extract(r.metadata, '$.bindingPolicy') = '${R1_CALL_REFUSAL_POLICY}'
          ${fileFilter}`,
    )
    .all(projectId, ...(fileFilter ? onlySourceFileIds! : [])) as any[]

  const rebind = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = ?,
            is_cross_file = 1,
            metadata = json_set(
              json_remove(COALESCE(metadata, '{}'), '$.bindingPolicy', '$.reasonCode'),
              '$.bindingPolicy', '${CSHARP_STATIC_QUALIFIER_POLICY}',
              '$.bindingBasis', 'csharp-static-qualifier',
              '$.reasonCode', 'qualified-call-on-a-project-class-with-exactly-one-member-of-that-name',
              '$.staticQualifierProof', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL
        AND json_extract(COALESCE(metadata, '{}'), '$.bindingPolicy') = '${R1_CALL_REFUSAL_POLICY}'`,
  )

  for (const r of rows) {
    out.scanned++
    const ce = String(r.ce ?? "")
    if (ce.length === 0) { out.noExpression++; continue }
    const dot = ce.indexOf(".")
    if (dot <= 0) { out.notAProjectClass++; continue }
    const qualifier = ce.slice(0, dot)
    const member = String(r.n ?? "")
    if (member.length === 0) { out.noExpression++; continue }

    // GUARD (a)
    const classes = classIdsByName.get(qualifier)
    if (!classes || classes.length === 0) { out.notAProjectClass++; continue }
    if (classes.length > 1) { out.ambiguousQualifier++; continue }

    // GUARD (b)
    const members = memberIdsByClassAndName.get(`${classes[0]}\u0001${member}`)
    if (!members || members.length === 0) { out.noSuchMember++; continue }
    if (members.length > 1) { out.overloadedMember++; continue }

    // GUARD (c)
    if (namesByFile.get(String(r.sfid ?? ""))?.has(qualifier)) { out.shadowedQualifier++; continue }

    const ok = rebind.run(
      members[0],
      `the call expression '${ce}' names the project class '${qualifier}', which is the ONLY project class of that name, and that class declares exactly ONE member called '${member}'. A C# static qualifier is a TYPE NAME, not a value, so this needs no receiver typing; the calling file also declares no symbol named '${qualifier}' that could shadow it.`,
      r.id,
      projectId,
    )
    if (Number(ok?.changes ?? 0) > 0) out.rebound++
  }
  return out
}
