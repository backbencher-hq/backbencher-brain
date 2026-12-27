/**
 * JAVA: `a.b().m()` and `a.b.m()` — a member is called on a receiver expression the resolver never
 * typed, and the store binds `m` to a SAME-NAMED DECLARATION IN THE CALLING FILE.
 *
 * THE DEFECT, STATED PRECISELY
 * ----------------------------
 * The analyzer records the full callee path in `metadata.javaCallExpression`
 * (`"sequence.subSequence.toString"`), then binds by bare LEAF name with a same-file preference
 * (`bindingBasis = 'r2-bare-name-same-file'`). The chain is available and discarded. The language
 * rule is JLS 6.5.6 / 15.12: `Primary . Identifier (args)` resolves the member against the type of
 * the primary expression. That type is the RETURN TYPE of `subSequence(...)` — which this analyzer
 * cannot compute. So the store emits a binding it has no evidence for.
 *
 * THE ROW IS NOT MERELY UNPROVEN, IT IS USUALLY WRONG. MEASURED against the javac constant-pool
 * oracle (`validation/java-lane/tools/`), over the 993 rows of this shape the oracle can decide:
 *
 *     bound to a same-file namesake, receiver base is a VALUE  ->  585 WRONG / 14 OK   (97.7%)
 *     bound to a same-file namesake, receiver base is a TYPE   ->  119 WRONG / 275 OK  (30.2%)
 *
 * So the defect is not "a qualified call"; it is specifically **a qualified call whose receiver
 * base is not a type name** — i.e. a value whose type requires inference. That discriminator is
 * what this guard keys on, and it is why the guard refuses rather than rebinding: no type is
 * available to rebind TO.
 *
 * WHY REFUSE AND NOT GUESS. The remaining 14 OK rows are dominated by the oracle's own
 * nested-class blind spot (a member of `Outer$Nested` can never match a file FQN), so the true
 * precision is higher than 97.7%. Guessing a target would repeat the C5 defect
 * (`java-static-receiver-rebind.ts` handles the case where the receiver IS a resolvable type).
 * A refusal is the honest outcome: the store does not know.
 *
 * PRECEDENCE. This runs AFTER `applyJavaSuperSelfBindingRefusal` and
 * `applyJavaStaticReceiverRebind`. `super.m()` and `Foo.m()` both carry a resolver-recoverable
 * receiver, and both are handled more specifically upstream; this guard only sees what is left.
 * It is therefore a REFUSAL OF LAST RESORT for java call rows whose only evidence was a name.
 *
 * MEASURED POPULATION (guava, store `.tmp-java-lane/bb-ship`, 3,309 files / 282,031 java rows):
 *     java `calls` rows bound by r2-bare-name-same-file        32,519
 *       ... callee has a receiver (>= 1 dot)                    4,643
 *       ... receiver base is NOT a type in the file, bound in-file  3,662  -> refused here
 *
 * The guard is idempotent: a refused row has no target and no longer matches the WHERE clause.
 */

/** Symbol types that can be a *receiver type*. Mirrors `java-static-receiver-rebind.ts`. */
const TYPE_KINDS: ReadonlySet<string> = new Set([
  "class",
  "interface",
  "enum",
  "record",
  "annotation",
  "type",
])

export interface JavaUntypedReceiverRefusalResult {
  /** Rows examined: java calls bound by bare same-file name with a receiver in the callee. */
  scanned: number
  /** Rows refused: receiver base is neither a type declared in the file nor an imported type. */
  refused: number
  /** Receiver base named a type in scope — left alone; that is the static-receiver guard's job. */
  receiverIsType: number
  /** Callee had no receiver at all (`m()`), so no receiver claim is being made. */
  noReceiver: number
}

/**
 * Refuse java call rows whose only evidence was "the leaf name matches a declaration in this file"
 * while the source's own callee chain names a receiver whose type the resolver never established.
 *
 * Returns the counts the index log records. Safe to re-run.
 */
export function applyJavaUntypedReceiverRefusal(
  rawDb: any,
  projectId: string,
): JavaUntypedReceiverRefusalResult {
  const out: JavaUntypedReceiverRefusalResult = {
    scanned: 0,
    refused: 0,
    receiverIsType: 0,
    noReceiver: 0,
  }

  // (file, simple name) of every TYPE declared in each java file. `Foo.bar` where `Foo` is one of
  // these is a static receiver, not a value, and belongs to the static-receiver guard.
  const typesByFile = new Map<string, Set<string>>()
  // (file, simple name) of every type the file IMPORTS by simple name or on-demand.
  const importedByFile = new Map<string, Set<string>>()

  const addTo = (m: Map<string, Set<string>>, k: string, v: string): void => {
    let s = m.get(k)
    if (!s) {
      s = new Set()
      m.set(k, s)
    }
    s.add(v)
  }

  for (const r of rawDb
    .prepare(
      `SELECT s.name AS n, s.symbol_type AS k, f.relative_path AS p
         FROM brain_symbol s
         JOIN brain_file f ON f.id = s.file_id
        WHERE f.project_id = ? AND f.language = 'java'`,
    )
    .all(projectId) as { n: string | null; k: string | null; p: string | null }[]) {
    if (!TYPE_KINDS.has(String(r.k ?? ""))) continue
    addTo(typesByFile, String(r.p ?? ""), String(r.n ?? ""))
  }

  for (const r of rawDb
    .prepare(
      `SELECT f.relative_path AS p, ts.name AS n
         FROM brain_relationship r
         JOIN brain_symbol s  ON s.id  = r.source_symbol_id
         JOIN brain_file   f  ON f.id  = s.file_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
        WHERE f.project_id = ? AND f.language = 'java' AND r.relationship_type = 'imports'`,
    )
    .all(projectId) as { p: string | null; n: string | null }[]) {
    addTo(importedByFile, String(r.p ?? ""), String(r.n ?? ""))
  }

  // Candidate rows: the exact population the defect lives in. `bindingPolicy IS NULL` keeps this
  // idempotent and keeps it out of rows a more specific guard has already ruled on.
  const rows = rawDb
    .prepare(
      `SELECT r.id AS id, r.line_number AS ln, r.target_symbol_id AS tid,
              f.relative_path AS srcPath, tf.relative_path AS tgtPath,
              json_extract(r.metadata, '$.javaCallExpression') AS callee,
              json_extract(r.metadata, '$.bindingBasis') AS basis
         FROM brain_relationship r
         JOIN brain_symbol s   ON s.id  = r.source_symbol_id
         JOIN brain_file   f   ON f.id  = s.file_id
         JOIN brain_symbol ts  ON ts.id = r.target_symbol_id
         JOIN brain_file   tf  ON tf.id = ts.file_id
        WHERE r.project_id = ?
          AND r.relationship_type = 'calls'
          AND r.target_symbol_id IS NOT NULL
          AND f.language = 'java'
          AND json_extract(r.metadata, '$.bindingBasis') = 'r2-bare-name-same-file'
          AND json_extract(r.metadata, '$.bindingPolicy') IS NULL`,
    )
    .all(projectId) as {
    id: string
    ln: number | null
    tid: string
    srcPath: string | null
    tgtPath: string | null
    callee: string | null
    basis: string | null
  }[]

  const refuse = rawDb.prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = NULL, is_cross_language = 0, bridge_mechanism = NULL,
            is_cross_file = 0,
            metadata = json_set(
              COALESCE(metadata, '{}'),
              '$.bindingPolicy', 'refused-java-untyped-receiver-member',
              '$.reasonCode',
              'the-callee-chain-names-a-receiver-whose-type-was-never-established-and-the-only-evidence-was-a-same-file-name-match',
              '$.refusedTargetSymbolId', ?)
      WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
  )

  for (const r of rows) {
    const callee = String(r.callee ?? "")
    const dot = callee.lastIndexOf(".")
    // `noReceiver`: an unqualified call makes no receiver claim and is deliberately untouched.
    if (dot <= 0) {
      out.noReceiver++
      continue
    }
    out.scanned++

    const base = callee.slice(0, callee.indexOf("."))
    if (base.length === 0) continue

    const srcPath = String(r.srcPath ?? "")
    // A receiver base that names a type in scope is a static receiver; the dedicated guard owns it.
    if (typesByFile.get(srcPath)?.has(base) || importedByFile.get(srcPath)?.has(base)) {
      out.receiverIsType++
      continue
    }

    // The unsupported step this guard exists to stop: a value receiver bound to a same-file namesake.
    const tgtPath = String(r.tgtPath ?? "")
    if (tgtPath !== srcPath) continue

    const info = refuse.run(r.tid, r.id, projectId)
    if (Number(info?.changes ?? 0) > 0) out.refused++
  }

  return out
}
