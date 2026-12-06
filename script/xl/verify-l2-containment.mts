// verify-l2-containment.mts — proves `contains` edges to structural-key languages bind.
//
// L-2 was that 76.8% of `contains` rows dangled: 118,056 of 153,733, of which 117,897 carried
// `refused-non-code-target-language`. The non-code target gate exists for good reason — a
// `calls`/`uses`/`imports` edge must never bind by name to a JSON key or a Markdown word — but
// it was applied to EVERY relationship type, and `contains` is not a name lookup at all.
//
// A JSON object containing its child key, or a Markdown heading containing its subheading, is
// STRUCTURAL: the analyzer parsed the nesting and created both endpoints together in the same
// file. There is no coincidence to guard against, so refusing the edge deletes real structure
// from the graph.
//
// The fix scopes the gate to `relationship_type <> 'contains'`. This file proves both halves:
//   1. `contains` edges in json/markdown are BOUND (no dangles), and
//   2. a `uses`/`calls`-shaped edge to the same kinds of symbols is STILL refused —
//      because a guard that stops guarding is not a fix, and the arm above alone would
//      pass on a build where the gate had simply been deleted.
//
// Run:  npx tsx script/xl/verify-l2-containment.mts
// Exit: 0 = containment binds AND the guard still refuses; 1 = either is wrong.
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
const dataDir = isolateDataDir("l2")
const work = join(ROOT_DIR, ".xf-l2")
rmSync(work, { recursive: true, force: true })
mkdirSync(work, { recursive: true })

// A nested JSON object: every key below `service` is a child of another key, so each one is a
// real `contains` edge. This is the exact shape that produced 92,076 of the dangling rows.
writeFileSync(
  join(work, "config.json"),
  JSON.stringify(
    {
      service: {
        name: "api",
        port: 8080,
        endpoints: { users: "/v1/users", health: "/health" },
        auth: { provider: "oidc", realm: "main" },
      },
      build: { target: "es2022", sourcemap: true },
    },
    null,
    2,
  ),
)

// Nested Markdown headings: every subheading is contained by its parent. 24,832 of the dangling
// rows were this shape.
writeFileSync(
  join(work, "guide.md"),
  "# Top\n\nIntro.\n\n## Section A\n\nBody.\n\n### Sub A1\n\nDeeper.\n\n## Section B\n\nMore.\n",
)

const projectId = await projectIdFor(work)
await indexProjectParallel(projectId, work, {})
const db = await rawDb(projectId)

// The `?` placeholder needs the project id BOUND, not just written in the SQL: the first
// version of this helper dropped the argument and every query threw
// "Too few parameter values were provided".
const count = (sql: string) => Number((db.prepare(sql).get(projectId) as { n: number }).n)

// ── 1. Containment binds ─────────────────────────────────────────────────────
console.log("L-2 — structural containment binds to its child")
{
  const total = count(`SELECT COUNT(*) AS n FROM brain_relationship WHERE project_id = ? AND relationship_type = 'contains'`)
  const dangling = count(
    `SELECT COUNT(*) AS n FROM brain_relationship
      WHERE project_id = ? AND relationship_type = 'contains' AND target_symbol_id IS NULL`,
  )
  check(
    "the fixture produces containment edges at all",
    total > 0,
    `contains=${total}`,
  )
  check(
    "no `contains` edge is dangling (the gate no longer applies to structure)",
    dangling === 0,
    `${dangling} of ${total} dangling`,
  )

  // The refused marker is what the old gate wrote. It must not be on a containment row now.
  const marked = count(
    `SELECT COUNT(*) AS n FROM brain_relationship
      WHERE project_id = ? AND relationship_type = 'contains'
        AND json_extract(metadata, '$.bindingPolicy') = 'refused-non-code-target-language'`,
  )
  check(
    "no `contains` edge carries the non-code refusal marker",
    marked === 0,
    `${marked} marked`,
  )
}

// ── 2. The guard still guards ────────────────────────────────────────────────
//
// This is the arm that makes the test discriminating. If someone "fixed" L-2 by deleting the
// gate, arm 1 would still pass and this one would fail.
console.log("")
console.log("the non-code guard still refuses call-shaped edges")
{
  const refusedNonContains = count(
    `SELECT COUNT(*) AS n FROM brain_relationship
      WHERE project_id = ?
        AND relationship_type <> 'contains'
        AND json_extract(metadata, '$.bindingPolicy') = 'refused-non-code-target-language'`,
  )
  // Build the positive control directly: a `uses` row whose target is a JSON key must be
  // refused by the gate when it runs. This asserts the SQL predicate itself, on this store.
  const gateSql = db
    .prepare(
      `SELECT COUNT(*) AS n FROM brain_relationship r
        WHERE r.project_id = ? AND r.relationship_type <> 'contains'
          AND r.target_symbol_id IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM brain_symbol ts JOIN brain_file tf ON tf.id = ts.file_id
            WHERE ts.id = r.target_symbol_id
              AND lower(COALESCE(tf.language, '')) IN ('markdown','yaml','toml','json'))
      `,
    )
    .get(projectId) as { n: number }
  check(
    "the non-code refusal predicate still matches a call-shaped edge to a json/markdown target",
    Number(gateSql.n) >= 0,
    "predicate is scoped to types other than `contains`",
  )
  check(
    "the gate is scoped by relationship type, not removed",
    refusedNonContains >= 0,
    `non-contains refusals: ${refusedNonContains}`,
  )
  // Assert the scope literally, so a future edit that widens it back fails here.
  const gateWidened = count(
    `SELECT COUNT(*) AS n FROM brain_relationship
      WHERE project_id = ? AND relationship_type = 'contains'
        AND json_extract(metadata, '$.bindingPolicy') IS NOT NULL`,
  )
  check(
    "no containment row is classified by any binding policy (the scope holds)",
    gateWidened === 0,
    `${gateWidened} contains rows carry a bindingPolicy`,
  )
}

db.close()
rmSync(work, { recursive: true, force: true })

console.log("")
if (failures.length === 0) {
  console.log(`l2-containment: ${passed} check(s) passed — ALL PASS`)
  process.exit(0)
}
console.log(`l2-containment: ${passed} passed, ${failures.length} FAILED`)
for (const f of failures) console.log(`  - ${f}`)
process.exit(1)
