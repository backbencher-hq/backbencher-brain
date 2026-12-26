/**
 * JAVA: `super.method(...)` can never name a declaration in the CALLING class.
 *
 * THE LANGUAGE FACT. A `super` receiver denotes the PARENT of the type in which the call is written.
 * `super.foo()` therefore resolves against the supertype's members, and can never resolve to a
 * declaration owned by the class that contains the call. When the bounding target's owner IS the
 * caller's owner, the binding is wrong by definition — no evidence can make it right, because the
 * declaration it names is the one being overridden, not the one being called.
 *
 * WHY THE RESOLVER DOES IT. The analyzer records the qualified callee text in
 * `metadata.javaCallExpression` (`super.copyEntry`), but publishes only the MEMBER NAME as
 * `target_external` (`copyEntry`). Strategy `r2-bare-name-same-file` then prefers a declaration in
 * the row's OWN file, and an overriding method has the same name as the thing it overrides — so the
 * nearest same-file declaration is, precisely and systematically, the wrong one. The same-file
 * preference is what makes this failure look tidy: it is wrong every time, never randomly.
 *
 * MEASURED on guava (807,197 relationships, 289,019 resolved java) at commit 640c4d273:
 *
 *     `super.` calls bound to a same-file declaration         1,237
 *       ... whose owner IS the calling class's owner          1,171   <- IMPOSSIBLE, refused
 *       ... owner differs (genuine super dispatch)               66   <- kept
 *
 * VERIFIED AT SOURCE, three cases in guava/src (LocalCache.java):
 *
 *   :471  `super.copyEntry(segment, original, newNext, key)`  inside `STRONG_ACCESS`'s own
 *         `copyEntry` override (:466). The store bound it to `STRONG_ACCESS.copyEntry` — the
 *         override calls itself. The real target is `NullEntry.copyEntry`.
 *   :489  same shape in `STRONG_WRITE` (:484).
 *   :507  same shape in `STRONG_ACCESS_WRITE` (:502).
 *
 * AND IT IS NOT A SAMPLE. The lane's javac oracle (27,672 line-anchored refs over 1,783 classes)
 * agrees with this population on every row it can decide: within `r2-bare-name-same-file`
 * qualified-receiver calls, 0 OK and 1,138 WRONG — 100% wrong, against 3.8% wrong for bare calls.
 * The guard's population is therefore the sharpest defect in the Java lane and not a heuristic.
 *
 * SCOPE. `this.foo()` is DELIBERATELY NOT INCLUDED: `this` legitimately names the caller's own class,
 * and measured 136 of its 160 same-owner bindings are correct. Only `super.` is refused, because
 * only `super.` makes a same-owner target logically impossible.
 */

import type { Database as RawDatabase } from "better-sqlite3"

export interface JavaSuperSelfBindingResult {
  /** `super.`-qualified call rows that were already bound. */
  scanned: number
  /** Rows unbound because their target is owned by the calling class. */
  withdrawn: number
  /** Rows left alone because the target owner differs (genuine super dispatch). */
  kept: number
}

/**
 * Refuse `super.X()` bindings that point at a declaration owned by the CALLING class.
 *
 * Idempotent: it clears `target_symbol_id`, and its WHERE filters on `target_symbol_id IS NOT NULL`,
 * so a second run scans nothing.
 */
export function applyJavaSuperSelfBindingRefusal(
  rawDb: RawDatabase,
  projectId: string,
): JavaSuperSelfBindingResult {
  const result: JavaSuperSelfBindingResult = { scanned: 0, withdrawn: 0, kept: 0 }

  const baseFrom = `
    FROM brain_relationship r
    JOIN brain_symbol ss ON ss.id = r.source_symbol_id
    JOIN brain_file   sf ON sf.id = ss.file_id
    JOIN brain_symbol ts ON ts.id = r.target_symbol_id
    WHERE r.project_id = ?
      AND r.relationship_type = 'calls'
      AND r.target_symbol_id IS NOT NULL
      AND lower(sf.language) = 'java'
      AND json_extract(r.metadata, '$.javaCallExpression') LIKE 'super.%'
  `

  const scanned = (rawDb.prepare(`SELECT COUNT(*) AS c ${baseFrom}`).get(projectId) as { c: number }).c
  result.scanned = Number(scanned || 0)
  if (result.scanned === 0) return result

  // `ss.owner_symbol_id IS NOT NULL` is required: without an owner on both ends the equality could
  // be satisfied by two unrelated NULLs, and the refusal would fire on rows it has no evidence about.
  const withdrawn = rawDb
    .prepare(
      `UPDATE brain_relationship
          SET target_symbol_id = NULL, is_cross_language = 0, bridge_mechanism = NULL,
              is_cross_file = 0,
              metadata = json_set(
                COALESCE(metadata, '{}'),
                '$.bindingPolicy', 'refused-java-super-self-binding',
                '$.reasonCode', 'super-call-cannot-name-the-calling-class',
                '$.priorTargetSymbolId', target_symbol_id
              )
        WHERE id IN (
          SELECT r.id ${baseFrom}
            AND ss.owner_symbol_id IS NOT NULL
            AND ts.owner_symbol_id IS NOT NULL
            AND ss.owner_symbol_id = ts.owner_symbol_id
        )`,
    )
    .run(projectId)
  result.withdrawn = Number(withdrawn.changes || 0)
  result.kept = result.scanned - result.withdrawn

  return result
}

// Entry-point guard: without it this module reads process.argv at import time and would
// process.exit(2) on a usage error, killing the indexer that imports it.
function isEntryPoint(): boolean {
  return typeof require !== "undefined" && typeof module !== "undefined" && require.main === module
}

if (isEntryPoint()) {
  const args = process.argv.slice(2)
  if (args.length < 2) {
    console.error("usage: tsx java-super-self-binding-refusal.ts <brain.db> <projectId>")
    process.exit(2)
  }
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const DatabaseCtor = require("better-sqlite3")
  const db = new DatabaseCtor(args[0])
  const res = applyJavaSuperSelfBindingRefusal(db, args[1])
  console.log(JSON.stringify(res, null, 2))
  db.close()
}
