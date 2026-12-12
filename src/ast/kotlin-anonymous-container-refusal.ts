/**
 * KOTLIN — a `contains` row whose target is an ANONYMOUS OBJECT's synthetic container names a
 * declaration the symbol model does not publish, so no binding can ever satisfy it.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE CONSTRUCT, AND WHY THE NAME CANNOT BE RESOLVED
 *
 * `object : IntIdTable() { val x = … }` declares an expression-type with no name in the source. The
 * Kotlin analyzer gives its members a stable synthetic owner (`anonymous_IntIdTable`) so a member
 * symbol and its initialiser call agree about which type they belong to, and it emits a `contains`
 * edge from the enclosing declaration to that owner.
 *
 * But the SYMBOL model deliberately does not publish the anonymous type as a symbol — the analyzer's
 * own note says an object literal is an expression-type and publishing it would pollute the
 * inheritance graph with pseudo-classes. So the container exists as an EDGE TARGET and not as a
 * DECLARATION, and the name resolver — which binds by declaration — can never find it.
 *
 * MEASURED on the Exposed store (`.tmp-un3/kotlin`, 1,215 Kotlin files):
 *
 *     Kotlin-source `contains` GAP rows                       1,235
 *       ... target is an `anonymous_*` container              1,215   <- this module
 *       ... target is some other unbound name                    20   (left alone)
 *     symbols in the WHOLE store named `anonymous_*`              0   <- the measured impossibility
 *
 * The zero is the proof and it is a whole-store count, not a Kotlin-file count: not one symbol of
 * any language in this store carries an `anonymous_` name, so these rows cannot be bound by any
 * name strategy, at any confidence, now or after another resolver pass.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS IS A REFUSAL AND NOT A "GAP TO BE SOLVED"
 *
 * Two other outcomes were considered and both are worse:
 *
 *   · PUBLISH THE ANONYMOUS TYPE AS A SYMBOL. It would add ~1,215 synthetic symbols whose names
 *     collide across files (`anonymous_IntIdTable` occurs once per test class, 605 times), so a
 *     name lookup for one of them is ambiguous by construction. It would also put non-declarations
 *     into every read surface — retrieval, callers, impact — which is the defect class the analyzer
 *     already documented when it chose not to publish them.
 *   · LEAVE THEM IN THE GAP. The row is not a failure to bind: the analyzer examined the
 *     containment, found the container, and recorded it under a name it also knows is not a
 *     declaration. Counting that as "nobody has looked" states something false about the work.
 *
 * So the row gets a NAMED policy that says what is true: the container is an anonymous object
 * literal, the symbol model does not publish it, and no binding can satisfy the edge. That is a
 * language fact about Kotlin's object expressions, not a heuristic about a spelling.
 *
 * IDEMPOTENT: the WHERE clause requires `target_symbol_id IS NULL`, and the guard writes a policy
 * without adding a target, so a second run matches nothing new.
 */

/** The refusal marker written into `metadata.bindingPolicy`. */
export const KOTLIN_ANON_CONTAINER_POLICY = "refused-kotlin-anonymous-object-container"

/** The `metadata.reasonCode`, spelled as a sentence because a reader must not need the code. */
export const KOTLIN_ANON_CONTAINER_REASON =
  "the container is an anonymous object expression, which the symbol model does not publish as a declaration, so no binding can name it"

export interface KotlinAnonContainerResult {
  /** Kotlin-source `contains` GAP rows examined. */
  scanned: number
  /** Rows withdrawn onto the named policy. */
  withdrawn: number
  /** Rows left alone: a target that is not an anonymous-object container. */
  notAnonymous: number
}

export function applyKotlinAnonymousContainerRefusal(
  rawDb: any,
  projectId: string,
): KotlinAnonContainerResult {
  const out: KotlinAnonContainerResult = { scanned: 0, withdrawn: 0, notAnonymous: 0 }

  // The population: unbound Kotlin-source `contains` rows with no decision on them yet.
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.target_external AS te
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_file  sf ON sf.id = ss.file_id
        WHERE r.project_id = ?
          AND COALESCE(sf.language, '') = 'kotlin'
          AND r.relationship_type = 'contains'
          AND r.target_symbol_id IS NULL
          AND COALESCE(json_extract(r.metadata, '$.bindingPolicy'), '') = ''
          AND COALESCE(json_extract(r.metadata, '$.isExternalTarget'), 0) <> 1`,
    )
    .all(projectId) as any[]

  if (rows.length === 0) return out

  // THE IMPOSSIBILITY, MEASURED RATHER THAN ASSUMED: the store must hold NO symbol with this name
  // before the row is refused. If a future analyzer publishes anonymous types, this count becomes
  // non-zero and the guard stops firing — which is the correct direction, because the row would
  // then be bindable and refusing it would be the defect.
  const published = rawDb.prepare(
    `SELECT 1 AS found FROM brain_symbol WHERE project_id = ? AND name = ? LIMIT 1`,
  )
  const withdraw = rawDb.prepare(
    `UPDATE brain_relationship
        SET metadata = json_set(COALESCE(metadata, '{}'),
              '$.bindingPolicy', ?,
              '$.reasonCode', ?,
              '$.refusedTarget', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NULL`,
  )

  for (const r of rows) {
    out.scanned++
    const target = typeof r.te === "string" ? r.te : ""
    if (!target.startsWith("anonymous_")) { out.notAnonymous++; continue }
    if (published.get(projectId, target)) { out.notAnonymous++; continue }
    const ch = withdraw.run(KOTLIN_ANON_CONTAINER_POLICY, KOTLIN_ANON_CONTAINER_REASON, target, r.id, projectId)
    if (Number(ch?.changes ?? 0) > 0) out.withdrawn++
  }

  return out
}
