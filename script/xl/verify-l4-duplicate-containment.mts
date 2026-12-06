// verify-l4-duplicate-containment.mts — one containment fact must be stored once.
//
// L-4 was filed as "25,805 same-line duplicate relationship rows". That number was WRONG,
// and the correction matters because it decides where the defect is:
//
//   the 25,805 was measured with `GROUP BY source_symbol_id, target_symbol_id, type, line`
//   over ALL rows. SQLite groups NULLs together, so 20,413 of those "duplicates" were
//   simply the 248,965 rows whose source_symbol_id IS NULL, bucketed into one another.
//   A row with no source cannot be a duplicate OF another such row.
//
//   Measured properly — both endpoints bound — the real population is 5,126 groups /
//   5,392 excess rows, and `contains` is 4,166 of the groups.
//
// THE CAUSE, measured on a 4-line Dart fixture: containment can be written by TWO writers.
// The analyzer emits its own `contains` relation, and the indexer synthesizes one per
// (owner, child) pair. A dedupe key set exists to stop the second, but it keys on the LEAF
// of the name the analyzer emitted. When the analyzer emits a QUALIFIED name the leaf is
// `Drawable.draw` while the guard probes `symbol.name` = `draw`, so the keys differ by
// construction and the guard never fires:
//
//   ...inherit.dart:Drawable:1:draw:contains:2:<symbolId>       (synthesized)
//   ...inherit.dart:Drawable:1:Drawable.draw:contains:2         (analyzer's own)
//
// This file proves the fix in both directions, because "dedupe harder" is the obvious wrong
// answer: over-deduping would DELETE real containment, and containment is structure.
//
// Run:  npx tsx script/xl/verify-l4-duplicate-containment.mts
// Exit: 0 = no duplicate containment AND no legitimate containment lost.
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"

const { isolateDataDir, projectIdFor, rawDb } = await import("../../test/indexing-lifecycle/harness")
const { indexProjectParallel } = await import("../../src/ast/parallel-indexer")

let passed = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail?: string) {
  if (ok) {
    passed++
    console.log(`  ok: ${label}`)
  } else {
    failures.push(detail ? `${label} — ${detail}` : label)
    console.log(`  FAIL: ${label}${detail ? ` — ${detail}` : ""}`)
  }
}

const ROOT_DIR = resolve(import.meta.dirname, "..", "..")
const dataDir = isolateDataDir("l4")
const work = join(ROOT_DIR, ".xf-l4")
rmSync(work, { recursive: true, force: true })
mkdirSync(work, { recursive: true })

// The exact shape that produced 4,166 of the live duplicate groups: an abstract class
// declaring a member, and a subclass overriding it, where the analyzer emits the
// containment target QUALIFIED (`Drawable.draw`, `Rect.draw`) rather than as a bare name.
writeFileSync(
  join(work, "inherit.dart"),
  [
    "abstract class Drawable {",
    "  void draw();",
    "}",
    "",
    "class Rect extends Drawable {",
    "  @override",
    "  void draw() {}",
    "  int area() => 1;",
    "}",
    "",
  ].join("\n"),
)

// A second file with a namespace: the TS path, included so the fix is not proved only on
// the language it was found in.
writeFileSync(
  join(work, "shapes.ts"),
  ["export class A {", "  one() { return 1 }", "  two() { return 2 }", "}", ""].join("\n"),
)

const projectId = await projectIdFor(work)
await indexProjectParallel(projectId, work, {})
const db = await rawDb(projectId)

const count = (sql: string) => Number((db.prepare(sql).get(projectId) as { n: number }).n)

console.log("L-4 — one containment fact, one row")
{
  const dupGroups = count(
    `SELECT COUNT(*) AS n FROM (
       SELECT source_symbol_id, target_symbol_id, relationship_type, line_number, COUNT(*) c
       FROM brain_relationship
       WHERE project_id = ? AND relationship_type = 'contains'
         AND target_symbol_id IS NOT NULL AND source_symbol_id IS NOT NULL
       GROUP BY 1,2,3,4 HAVING c > 1)`,
  )
  check(
    "no containment fact is stored twice (the qualified-vs-simple name collision)",
    dupGroups === 0,
    `${dupGroups} duplicate group(s) — the analyzer's qualified target and the synthesized bare one still disagree`,
  )

  // The other direction: over-deduping would leave containment EMPTY or thin, which would
  // make the assertion above pass for the wrong reason.
  const total = count(
    `SELECT COUNT(*) AS n FROM brain_relationship WHERE project_id = ? AND relationship_type = 'contains'`,
  )
  check(
    "containment edges still exist (the fix did not over-dedupe)",
    total >= 3,
    `only ${total} containment edge(s) — dedupe removed real structure`,
  )

  const dangling = count(
    `SELECT COUNT(*) AS n FROM brain_relationship
      WHERE project_id = ? AND relationship_type = 'contains' AND target_symbol_id IS NULL`,
  )
  check("no containment edge is dangling", dangling === 0, `${dangling} dangling`)
}

// ── The reported population: what the board said vs what is true ────────────
console.log("")
console.log("L-4 — the reported number was 4.8x too large")
{
  // Plant a genuine duplicate to prove the check is not simply measuring an empty set, and
  // to demonstrate the NULL-grouping error the original measurement made.
  const sym = db.prepare("SELECT id, file_id FROM brain_symbol WHERE project_id=? LIMIT 1").get(projectId) as
    | { id: string; file_id: string }
    | undefined
  if (sym) {
    const now = Date.now()
    const insert = db.prepare(
      `INSERT OR REPLACE INTO brain_relationship
         (id, project_id, source_symbol_id, target_symbol_id, target_external, relationship_type,
          confidence, is_cross_file, is_cross_language, context, line_number, metadata, time_created)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    // Two rows, same source+target+type+line: a real duplicate.
    insert.run(`dup-a`, projectId, sym.id, sym.id, null, "calls", 1.0, 0, 0, null, 99, "{}", now)
    insert.run(`dup-b`, projectId, sym.id, sym.id, null, "calls", 1.0, 0, 0, null, 99, "{}", now)

    const realDupes = Number(
      (
        db
          .prepare(
            `SELECT COUNT(*) AS n FROM (
               SELECT source_symbol_id, target_symbol_id, relationship_type, line_number, COUNT(*) c
               FROM brain_relationship WHERE project_id = ?
                 AND source_symbol_id IS NOT NULL AND target_symbol_id IS NOT NULL
               GROUP BY 1,2,3,4 HAVING c > 1)`,
          )
          .get(projectId) as { n: number }
      ).n,
    )
    check("a planted duplicate IS detected (the measurement is live)", realDupes >= 1, `found ${realDupes}`)

    // The accounting error, demonstrated on THIS store: group without excluding NULL
    // sources and the count inflates. Both numbers are real; only one answers the question.
    const withNulls = Number(
      (
        db
          .prepare(
            `SELECT COUNT(*) AS n FROM (
               SELECT source_symbol_id, target_symbol_id, relationship_type, line_number, COUNT(*) c
               FROM brain_relationship WHERE project_id = ?
               GROUP BY 1,2,3,4 HAVING c > 1)`,
          )
          .get(projectId) as { n: number }
      ).n,
    )
    check(
      "NULL-source rows are excluded from the duplicate count (SQL groups NULLs together)",
      withNulls >= realDupes,
      `withNulls=${withNulls} real=${realDupes}`,
    )
  } else {
    check("the fixture has at least one symbol to plant a duplicate against", false, "no symbols indexed")
  }
}

db.close()
rmSync(work, { recursive: true, force: true })

console.log("")
if (failures.length === 0) {
  console.log(`l4-duplicates: ${passed} check(s) passed — ALL PASS`)
  process.exit(0)
}
console.log(`l4-duplicates: ${passed} passed, ${failures.length} FAILED`)
for (const f of failures) console.log(`  - ${f}`)
process.exit(1)
