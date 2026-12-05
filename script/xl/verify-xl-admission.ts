// verify-xl-admission.ts — proves the ONE admission policy for cross-language bindings.
//
// WHY A UNIT-LEVEL PROOF. The first version of this file indexed fixtures end-to-end and
// asserted on the resulting rows. It passed, and then it also passed with the fix reverted —
// i.e. it certified nothing. The reason is instructive: the fixture's cross-language edge
// (`run -> deploy.sh`) is written by the DERIVED-BRIDGE writer, which does not pass through
// `applyP02BindingGates` at all. Gate #4 only judges rows whose target was resolved BY NAME,
// so a fixture that produces a subprocess edge never exercises it.
//
// So this file exercises the gate directly, on a store it seeds itself. That makes the test
// discriminating by construction: the same rows, the same gate, two policies, opposite
// answers.
//
//   XL-4  (admitting direction)  A row outside P02_BRIDGE_PAIRS that CARRIES a mechanism is
//         a real hand-off and must survive. The old policy refused it because `typescript|bash`
//         is not a declared pair.
//
//   XL-10 (refusing direction)   A row INSIDE a declared pair that carries NO mechanism is a
//         name coincidence and must be withdrawn. The old policy admitted it because the pair
//         was declared, which is how 796 production symbols got bound to probe scripts.
//
// Run:  npx tsx script/xl/verify-xl-admission.ts
// Exit: 0 = both directions hold; 1 = at least one does not.
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs"
import os from "node:os"
import { join, resolve } from "node:path"
import Database from "better-sqlite3"

const ROOT = resolve(import.meta.dirname, "..", "..")
const FIXTURES = join(ROOT, "test/fixtures/polyglot/xl-evidence")

const { applyP02BindingGates, P02_BRIDGE_PAIRS } = await import("../../src/ast/parallel-indexer")
// The indexer resolves its store through BB_DATA_DIR (read on every call), so isolation has
// to be set in the ENV before any DB access. `isolateDataDir` is the lifecycle suite's own
// helper and also scrubs ambient embedding keys, so this script cannot reach the network or
// a developer's real index.
const { isolateDataDir, projectIdFor, rawDb } = await import("../../test/indexing-lifecycle/harness")
const { indexProjectParallel } = await import("../../src/ast/parallel-indexer")
isolateDataDir("xl-admission")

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

const PROJECT = "test-project"

interface Seeded {
  id: string
  sourceLang: string
  targetLang: string
  mechanism: string | null
  relationshipType: string
  isCrossLanguage: number
  /** What the row SHOULD be after the gate runs. */
  expectBound: boolean
  why: string
}

/**
 * Seeds a minimal store: two files in different languages, one symbol in each, and one bound
 * relationship between them. Only the columns the gate reads are populated.
 */
function seed(rows: Seeded[]): { db: any; dir: string } {
  const dir = mkdtempSync(join(os.tmpdir(), "xl-admit-"))
  const db = new Database(join(dir, "brain.db"))
  db.pragma("journal_mode = WAL")
  db.exec(`
    CREATE TABLE brain_file (
      id TEXT PRIMARY KEY, project_id TEXT, relative_path TEXT, language TEXT
    );
    CREATE TABLE brain_symbol (
      id TEXT PRIMARY KEY, project_id TEXT, file_id TEXT, name TEXT, symbol_type TEXT,
      owner_symbol_id TEXT, super_types TEXT, layer TEXT, visibility TEXT
    );
    CREATE TABLE brain_relationship (
      id TEXT PRIMARY KEY, project_id TEXT, source_symbol_id TEXT, target_symbol_id TEXT,
      target_external TEXT, relationship_type TEXT, metadata TEXT, confidence REAL,
      is_cross_file INTEGER, is_cross_language INTEGER, bridge_mechanism TEXT,
      target_basis TEXT, evidence_class TEXT
    );
  `)

  rows.forEach((r, i) => {
    const sf = `${PROJECT}:src/a${i}.x`
    const tf = `${PROJECT}:src/b${i}.x`
    db.prepare(`INSERT INTO brain_file (id, project_id, relative_path, language) VALUES (?,?,?,?)`)
      .run(sf, PROJECT, `src/a${i}.x`, r.sourceLang)
    db.prepare(`INSERT INTO brain_file (id, project_id, relative_path, language) VALUES (?,?,?,?)`)
      .run(tf, PROJECT, `src/b${i}.x`, r.targetLang)
    db.prepare(`INSERT INTO brain_symbol (id, project_id, file_id, name, symbol_type) VALUES (?,?,?,?,?)`)
      .run(`${sf}:caller`, PROJECT, sf, "caller", "function")
    db.prepare(`INSERT INTO brain_symbol (id, project_id, file_id, name, symbol_type) VALUES (?,?,?,?,?)`)
      .run(`${tf}:callee`, PROJECT, tf, "callee", "function")
    db.prepare(
      `INSERT INTO brain_relationship (id, project_id, source_symbol_id, target_symbol_id,
        target_external, relationship_type, metadata, confidence, is_cross_file,
        is_cross_language, bridge_mechanism)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      r.id, PROJECT, `${sf}:caller`, `${tf}:callee`, "callee", r.relationshipType,
      JSON.stringify({ bindingBasis: "r2-bare-name" }), 1.0, 1, r.isCrossLanguage, r.mechanism,
    )
  })
  return { db, dir }
}

function isBound(db: any, id: string): boolean {
  const row = db.prepare(`SELECT target_symbol_id AS t FROM brain_relationship WHERE id = ?`).get(id) as any
  return row?.t != null
}

/**
 * `applyP02BindingGates` takes the indexer's `RawDb` shape, whose `run(sql)` executes one
 * statement and reports `{changes}`. better-sqlite3's own `run` is bound to a PREPARED
 * statement, so a shim is required — and it must report `changes`, because the gate counts
 * its refusals from that number rather than guessing.
 */
function asRawDb(db: any) {
  return {
    run(sql: string) {
      const info = db.prepare(sql).run()
      return { changes: Number(info?.changes ?? 0) }
    },
  }
}

function run(rows: Seeded[]) {
  const { db, dir } = seed(rows)
  try {
    applyP02BindingGates(asRawDb(db), PROJECT)
    for (const r of rows) {
      const bound = isBound(db, r.id)
      check(
        `${r.why} → ${r.expectBound ? "SURVIVES bound" : "is WITHDRAWN"} [${r.sourceLang}->${r.targetLang}, mechanism=${r.mechanism ?? "none"}]`,
        bound === r.expectBound,
        `expected bound=${r.expectBound}, got bound=${bound}`,
      )
    }
  } finally {
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

// Sanity: the fixture's premise must hold, or every assertion below is meaningless.
const tsBashDeclared = P02_BRIDGE_PAIRS.some(
  ([a, b]) => a === "typescript" && b === "bash",
)
const tsJsDeclared = P02_BRIDGE_PAIRS.some(
  ([a, b]) => a === "typescript" && b === "javascript",
)
const bashTypescriptDeclared = P02_BRIDGE_PAIRS.some(
  ([a, b]) => a === "bash" && b === "typescript",
)
console.log("P02_BRIDGE_PAIRS contains")
check("typescript|javascript IS a declared pair (the XL-10 family)", tsJsDeclared)
check(
  "typescript|bash is NOT a declared pair (the XL-4 direction)",
  !tsBashDeclared && !bashTypescriptDeclared,
)

console.log("")
console.log("XL-4 — evidence admits a REAL hand-off outside the pair list")
run([
  {
    id: "r-xl4-mechanism",
    sourceLang: "typescript",
    targetLang: "bash",
    mechanism: "subprocess",
    relationshipType: "calls",
    isCrossLanguage: 0,
    expectBound: true,
    why: "a subprocess hand-off names the script it runs",
  },
])

console.log("")
console.log("XL-10 — absence of evidence refuses a collision INSIDE a declared pair")
run([
  {
    id: "r-xl10-collision",
    sourceLang: "typescript",
    targetLang: "javascript",
    mechanism: null,
    relationshipType: "calls",
    isCrossLanguage: 0,
    expectBound: false,
    why: "a bare name shared inside a declared pair is still a coincidence",
  },
])

console.log("")
console.log("CONTROL — an undeclared pair with NO mechanism is refused (unchanged behaviour)")
run([
  {
    id: "r-control-nomech",
    sourceLang: "typescript",
    targetLang: "bash",
    mechanism: null,
    relationshipType: "calls",
    isCrossLanguage: 0,
    expectBound: false,
    why: "no evidence and no declared pair",
  },
])

// ── XL-5: the include-chain mechanism has a fixture at all ───────────────────
//
// `include-chain` produced 904 of the 905 evidenced cross-language edges on aspnetcore and
// had NO fixture in this repository, so the mechanism the product actually depends on was
// the one nobody could reproduce. This indexes the fixture end-to-end (unlike the gate arms
// above, the chain is exercised by the real evidence pass, so a real index is the right
// test) and asserts the row is BOUND and marked.
console.log("")
console.log("XL-5 — the include-chain mechanism resolves a transitive include")
{
  // A real index is the right test here because the chain is produced by the EVIDENCE
  // pass, not by the gate — unlike the arms above, which seed their own store.
  //
  // The fixture must live INSIDE the project tree: an earlier version copied it into
  // os.tmpdir() and the in-process indexer could not open its store there.
  const fxRoot = join(ROOT, ".xf-xl5")
  rmSync(fxRoot, { recursive: true, force: true })
  mkdirSync(fxRoot, { recursive: true })
  const work = join(fxRoot, "include-chain-fx")
  cpSync(join(FIXTURES, "include-chain"), work, { recursive: true })
  const projectId = await projectIdFor(work)
  await indexProjectParallel(projectId, work, {})
  const db = await rawDb(projectId)

  const rows = db
    .prepare(
      `SELECT ss.name AS "from", ts.name AS "to",
              sf.language || '->' || tf.language AS pair,
              r.bridge_mechanism AS mechanism
         FROM brain_relationship r
         JOIN brain_symbol ss ON ss.id = r.source_symbol_id
         JOIN brain_symbol ts ON ts.id = r.target_symbol_id
         JOIN brain_file  sf ON sf.id = ss.file_id
         JOIN brain_file  tf ON tf.id = ts.file_id
        WHERE ss.file_id <> ts.file_id AND sf.language <> tf.language`,
    )
    .all() as Array<{ from: string; to: string; pair: string; mechanism: string | null }>

  check(
    "the transitive C -> C++ include produces a cross-language row",
    rows.length > 0,
    JSON.stringify(rows),
  )
  check(
    "it is marked with the include-chain mechanism",
    rows.some((r) => r.mechanism === "include-chain"),
    JSON.stringify(rows.map((r) => r.mechanism)),
  )
  // The chain is what makes this non-trivial: `helper_two` is declared only in the C++
  // header, two hops away. A direct-include arm cannot reach it.
  check(
    "the resolved target is the symbol declared two include hops away",
    rows.some((r) => r.to === "helper_two"),
    JSON.stringify(rows.map((r) => r.to)),
  )
  db.close()
  rmSync(fxRoot, { recursive: true, force: true })
}

// ── XL-7: the two cross-language numbers must not be confused ────────────────
//
// There are two populations and only one of them is a hand-off count:
//   · LABEL-BOUNDARY: the two endpoint files carry different language strings.
//   · EVIDENCED:      the row carries a bridge mechanism naming how it was crossed.
//
// Every evidenced row is also a label-boundary row (a mechanism implies two languages),
// but not the reverse — measured on a live index, 871 label-boundary rows against 20
// evidenced ones. A surface that reports the first as "real hand-offs" is reporting a
// coincidence count. This arm asserts the containment so the two can never silently swap.
console.log("")
console.log("XL-7 — evidenced hand-offs are a strict subset of label-boundary rows")
{
  const fxRoot = join(ROOT, ".xf-xl7")
  rmSync(fxRoot, { recursive: true, force: true })
  mkdirSync(fxRoot, { recursive: true })
  const work = join(fxRoot, "xl7-fx")
  cpSync(join(FIXTURES, "include-chain"), work, { recursive: true })
  const projectId = await projectIdFor(work)
  await indexProjectParallel(projectId, work, {})
  const db = await rawDb(projectId)

  const counts = db
    .prepare(
      `SELECT
         SUM(CASE WHEN sf.language <> tf.language
                   AND COALESCE(sf.language,'') NOT IN ('','unknown')
                   AND COALESCE(tf.language,'') NOT IN ('','unknown')
                  THEN 1 ELSE 0 END) AS labelBoundary,
         SUM(CASE WHEN r.is_cross_language = 1 AND r.bridge_mechanism IS NOT NULL
                  THEN 1 ELSE 0 END) AS evidenced
       FROM brain_relationship r
       JOIN brain_symbol ss ON ss.id = r.source_symbol_id
       JOIN brain_symbol ts ON ts.id = r.target_symbol_id
       JOIN brain_file  sf ON sf.id = ss.file_id
       JOIN brain_file  tf ON tf.id = ts.file_id
      WHERE r.target_symbol_id IS NOT NULL`,
    )
    .get() as { labelBoundary: number; evidenced: number }

  const labelBoundary = Number(counts?.labelBoundary ?? 0)
  const evidenced = Number(counts?.evidenced ?? 0)

  check(
    "the fixture produces at least one evidenced hand-off",
    evidenced >= 1,
    `evidenced=${evidenced} labelBoundary=${labelBoundary}`,
  )
  check(
    "evidenced hand-offs never exceed the label-boundary population (they are a subset)",
    evidenced <= labelBoundary,
    `evidenced=${evidenced} labelBoundary=${labelBoundary}`,
  )
  db.close()
  rmSync(fxRoot, { recursive: true, force: true })
}

console.log("")
if (failures.length === 0) {
  console.log(`xl-admission: ${passed} check(s) passed — ALL PASS`)
  process.exit(0)
}
console.log(`xl-admission: ${passed} passed, ${failures.length} FAILED`)
for (const f of failures) console.log(`  - ${f}`)
process.exit(1)
