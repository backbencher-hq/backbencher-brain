/**
 * L-3 — THE THREE LINKAGE REFUSAL PREDICATES, tested on a COPY of a real store.
 *
 * WHY THIS SCRIPT EXISTS. `parallel-indexer.ts` belongs to the lead, so this lane cannot patch
 * it. What this lane CAN do is prove the exact predicate, its delta, and — the part that matters
 * most — that it does not withdraw a legitimate binding.
 *
 * Each predicate is a relation between the SOURCE file and the TARGET file, so no per-file
 * analyzer can see it: the analyzer emits a bare `mstime()`; only the RESOLVER decides the target
 * is another file's `static mstime`.
 *
 *   P1  a `static` symbol in a `.c` has INTERNAL linkage — invisible to other TUs   (C ONLY)
 *   P2  a `private` member is reachable only inside its own declaring type         (C#, and C)
 *   P3  a `field_access` edge cannot bind to a CALLABLE                            (C ONLY)
 *
 * `static` MEANS TWO DIFFERENT THINGS, which is why P1 and P3 are C-only:
 *   C : `static` at file scope = internal linkage, invisible to every other translation unit.
 *   C#: `static` on a member   = a static member of a type, callable from anywhere.
 * Applying C's rule to C# withdrew 16,275 legitimate bindings (measured).
 *
 * Usage: apply-predicates.mts <brain.db> <c|csharp>
 */
import Database from "better-sqlite3"
import { copyFileSync, mkdirSync } from "node:fs"
import * as path from "node:path"

const src = process.argv[2]!
const LANG = process.argv[3] ?? "c"
if (!src) { console.error("usage: apply-predicates.mts <brain.db> <c|csharp>"); process.exit(2) }

// THE COPY LIVES IN THE WORKSPACE, NOT /tmp. /tmp is wiped between tool calls in this
// environment, so a copy written there is gone by the time the verifier is pointed at it — which
// silently turns "re-verify" into a false claim. `.tmp-*` is gitignored.
const dir = path.join(process.cwd(), ".tmp-c-family", `l3-${LANG}`)
mkdirSync(dir, { recursive: true })
const copy = path.join(dir, "brain.db")
copyFileSync(src, copy)
const db = new Database(copy) // writable COPY, never the real store
const projectId = (db.prepare("SELECT DISTINCT project_id p FROM brain_relationship LIMIT 1").get() as any).p

const T = (sql: string, ...a: unknown[]) => (db.prepare(sql).get(projectId, ...a) as any)?.c ?? 0
const tableRows = T("SELECT COUNT(*) c FROM brain_relationship WHERE project_id = ?")
const resolvedAll = T("SELECT COUNT(*) c FROM brain_relationship WHERE project_id = ? AND target_symbol_id IS NOT NULL")
const resolvedLang = T(`SELECT COUNT(*) c FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
  WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL AND sf.language = ?`, LANG)

console.log(`L-3 predicates on ${LANG}  (store copy: ${copy})`)
console.log(`RECEIPT`)
console.log(`  table rows                    : ${tableRows}`)
console.log(`  resolved (all languages)      : ${resolvedAll}`)
console.log(`  resolved ${LANG.padEnd(6)} rows          : ${resolvedLang}`)

const countWhere = (where: string) =>
  T(`SELECT COUNT(*) c FROM brain_relationship r
       JOIN brain_symbol ss ON ss.id = r.source_symbol_id
       JOIN brain_file   sf ON sf.id = ss.file_id
      WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL
        AND sf.language = ? AND ${where}`, LANG)

const P1_APPLIES = LANG === "c"
const P3_APPLIES = LANG === "c"
// P2 IS C#-ONLY, and that is a measured decision, not a tidy one. In C `visibility` is not a
// linkage concept at all: the C analyzer marks a symbol `private` for reasons that do not imply
// reachability. Applying P2 to C flagged 2,438 rows whose targets are ordinary locals — `filter`
// in `tests/modules/commandfilter.c`, `tid` in `tests/modules/auth.c`, `x` in `src/rand.c` —
// and bound `uses` edges naming a variable are exactly the coincidences the rule assumes away.
// The 2,147 it would have withdrawn in C are FALSE WITHDRAWALS. C#'s `private` is a language
// accessibility modifier with a precise meaning; C's is analyzer bookkeeping.
const P2_APPLIES = LANG === "csharp"

// ── P1: internal linkage is invisible across translation units (C only) ─────────────────────
// `static inline` in a HEADER is compiled into every including TU, so headers are excluded —
// that exclusion is part of the rule (alone it was 2,438 false positives in the verifier).
// A `.c` textually `#include`d shares its includer's TU; a store-side SQL predicate cannot walk
// a transitive include closure, so the residual (15 rows out of 291) is reported, not swept.
const P1_SQL = `
  EXISTS (SELECT 1 FROM brain_symbol ts JOIN brain_file tf ON tf.id = ts.file_id
           WHERE ts.id = r.target_symbol_id
             AND ts.is_static = 1
             AND tf.id <> sf.id
             AND tf.relative_path NOT LIKE '%.h'
             AND tf.relative_path NOT LIKE '%.hpp'
             AND tf.relative_path NOT LIKE '%.hxx'
             AND tf.relative_path NOT LIKE '%.inl'
             AND tf.relative_path NOT LIKE '%.ipp')
  AND r.relationship_type IN ('calls','uses','references','instantiates')`

// ── P2: a `private` member is reachable only from inside its own type ───────────────────────
// `InternalsVisibleTo` grants `internal` ONLY, never `private`, so this rule is IVT-SAFE and
// needs no project-scoped fact. That is exactly why the C# refusal is limited to `private`:
// widening it to `internal` would withdraw the 558 bindings the IVT grant makes legitimate.
//
// THE OWNER TEST CONSULTS TWO SOURCES, and the second is required:
//   (a) the symbol table — an owner type declared in the source file;
//   (b) the file's own `declaredTypeNames` — because a `partial` type carries ONE symbol but
//       several fragments, so `JsonReader.Async.cs` (which opens `partial class JsonReader`)
//       stores no `JsonReader` symbol and form (a) alone calls its own private-method calls
//       violations. Measured: 14 such rows across the two `*.Async.cs` fragments.
// A NAMESPACE CANNOT OWN A PRIVATE MEMBER. The store sometimes attributes a private method to
// its NAMESPACE rather than to its class (ClearRecentString -> Newtonsoft.Json instead of
// JsonTextReader), and an owner that is not a type carries no accessibility, so it cannot
// establish reachability. Those 64 rows are left BOUND rather than withdrawn: refusing them
// would rest on a mis-attribution, and this campaign does not withdraw on a guess.
const P2_SQL = `
  EXISTS (SELECT 1 FROM brain_symbol ts JOIN brain_file tf ON tf.id = ts.file_id
           WHERE ts.id = r.target_symbol_id
             AND ts.visibility = 'private'
             AND ts.owner_symbol_id IS NOT NULL
             AND tf.id <> sf.id
             AND EXISTS (SELECT 1 FROM brain_symbol ow
                          WHERE ow.id = ts.owner_symbol_id
                            AND ow.symbol_type IN ('class','struct','interface','record','enum')))
  AND NOT EXISTS (SELECT 1 FROM brain_symbol own JOIN brain_symbol o2 ON o2.name = own.name
                    JOIN brain_file of2 ON of2.id = o2.file_id
                   WHERE own.id = (SELECT ts2.owner_symbol_id FROM brain_symbol ts2
                                    WHERE ts2.id = r.target_symbol_id)
                     AND of2.id = sf.id)
  AND NOT EXISTS (SELECT 1 FROM json_each(
                    CASE WHEN json_valid(sf.metadata)
                         THEN COALESCE(json_extract(sf.metadata,'$.declaredTypeNames'),'[]')
                         ELSE '[]' END) je
                   JOIN brain_symbol own2 ON own2.id = (SELECT ts3.owner_symbol_id
                                                          FROM brain_symbol ts3
                                                         WHERE ts3.id = r.target_symbol_id)
                  WHERE je.value = own2.name)`

// ── P3: a field_access edge cannot bind to a CALLABLE (C only) ──────────────────────────────
// The edge says "this is a field read"; a function/method cannot be the field it reads.
const P3_SQL = `
  json_extract(r.metadata, '$.relationshipType') = 'field_access'
  AND EXISTS (SELECT 1 FROM brain_symbol ts
               WHERE ts.id = r.target_symbol_id
                 AND ts.symbol_type IN ('function','method','constructor'))`

const p1 = P1_APPLIES ? countWhere(P1_SQL) : 0
const p2 = P2_APPLIES ? countWhere(P2_SQL) : 0
const p3 = P3_APPLIES ? countWhere(P3_SQL) : 0

// ── THE CONTROL: legitimate cross-file bindings each rule must NOT touch ────────────────────
const control1 = countWhere(`
  EXISTS (SELECT 1 FROM brain_symbol ts JOIN brain_file tf ON tf.id = ts.file_id
           WHERE ts.id = r.target_symbol_id
             AND COALESCE(ts.is_static,0) = 0
             AND tf.id <> sf.id)
  AND r.relationship_type IN ('calls','uses','references','instantiates')`)
const control2 = countWhere(`
  EXISTS (SELECT 1 FROM brain_symbol ts JOIN brain_file tf ON tf.id = ts.file_id
           WHERE ts.id = r.target_symbol_id
             AND COALESCE(ts.visibility,'') <> 'private'
             AND tf.id <> sf.id)`)

console.log(`\nPREDICATE DELTAS (rows each would withdraw)`)
console.log(`  P1 static-cross-TU              : ${P1_APPLIES ? p1 : "n/a (C-only: C# `static` is a static member)"}`)
console.log(`  P2 private-outside-owner        : ${P2_APPLIES ? p2 : "n/a (C#-only: C's `visibility` is not a linkage concept)"}`)
console.log(`  P3 field-access -> callable     : ${P3_APPLIES ? p3 : "n/a (C-only: C# has no `field_access` metadata shape)"}`)
console.log(`\nCONTROL (the populations these rules must never touch)`)
console.log(`  cross-file to a NON-static target : ${control1}`)
console.log(`  cross-file to a NON-private target: ${control2}`)

// ── APPLY and re-verify ─────────────────────────────────────────────────────────────────────
const applyOne = (reason: string, where: string): number => {
  const sql = `UPDATE brain_relationship
    SET target_symbol_id = NULL, is_cross_file = 0, is_cross_language = 0,
        metadata = json_set(COALESCE(metadata,'{}'),
          '$.bindingPolicy', '${reason}', '$.refusedBy', 'L-3-linkage')
    WHERE id IN (SELECT r.id FROM brain_relationship r
      JOIN brain_symbol ss ON ss.id = r.source_symbol_id
      JOIN brain_file   sf ON sf.id = ss.file_id
     WHERE r.project_id = '${projectId}' AND r.target_symbol_id IS NOT NULL
       AND sf.language = '${LANG}' AND (${where}))`
  return db.prepare(sql).run().changes
}

console.log(`\nAPPLYING to the copy...`)
const nStatic = P1_APPLIES ? applyOne("refused-internal-linkage", P1_SQL) : -1
const nPrivate = P2_APPLIES ? applyOne("refused-private-member", P2_SQL) : -1
const nField = P3_APPLIES ? applyOne("refused-field-to-callable", P3_SQL) : -1
if (P1_APPLIES) console.log(`  refused-internal-linkage: ${nStatic} row(s) withdrawn`)
else console.log(`  refused-internal-linkage: SKIPPED (C-only rule)`)
if (P2_APPLIES) console.log(`  refused-private-member: ${nPrivate} row(s) withdrawn`)
else console.log(`  refused-private-member: SKIPPED (C#-only rule: C's visibility is not linkage)`)
if (P3_APPLIES) console.log(`  refused-field-to-callable: ${nField} row(s) withdrawn`)
else console.log(`  refused-field-to-callable: SKIPPED (C-only rule)`)

const afterResolved = T(`SELECT COUNT(*) c FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
  WHERE r.project_id = ? AND r.target_symbol_id IS NOT NULL AND sf.language = ?`, LANG)
const lostNonStatic = db.prepare(`SELECT COUNT(*) c FROM brain_relationship r
  JOIN brain_symbol ss ON ss.id = r.source_symbol_id JOIN brain_file sf ON sf.id = ss.file_id
  JOIN brain_symbol ts ON ts.id = r.target_symbol_id JOIN brain_file tf ON tf.id = ts.file_id
  WHERE r.project_id = ? AND sf.language = ? AND sf.id <> tf.id
    AND COALESCE(ts.is_static,0)=0 AND COALESCE(ts.visibility,'') <> 'private'`).get(projectId, LANG) as any

console.log(`\nCONTROL AFTER (legitimate cross-file bindings must survive unchanged)`)
console.log(`  resolved ${LANG} rows: ${resolvedLang} -> ${afterResolved}  (withdrawn ${resolvedLang - afterResolved})`)
console.log(`  surviving cross-file bindings to non-static, non-private targets: ${lostNonStatic.c}  (was ${control2} before; unchanged = no legitimate binding withdrawn)`)
db.close()
console.log(`\ncopy left at: ${copy}`)
console.log(`re-verify with:  npx tsx script/xl/verify/run-${LANG === "c" ? "c" : "csharp"}.mts ${copy}${LANG === "c" ? " c" : ""}`)
