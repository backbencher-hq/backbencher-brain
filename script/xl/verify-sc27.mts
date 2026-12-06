// verify-sc27.mts — proves a REMOVED table is actually removed from old stores.
//
// SC-27 was that `brain_query_cache` was deleted from the DDL on 2026-12-03 while every
// database created before that date kept it. Deleting DDL only fixes databases that do not
// exist yet; a store created earlier keeps the table forever unless something drops it.
//
// Measured on this project's live store: the table AND `sqlite_autoindex_brain_query_cache_1`
// were still present with no producer and no consumer.
//
// This test creates a database WITH the table (simulating an old store), opens it through the
// real migration path, and asserts the table is gone. The second arm asserts idempotency: a
// second open must not throw.
//
// Run:  npx tsx script/xl/verify-sc27.mts
// Exit: 0 = the table is dropped from an old store; 1 = it survives.
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const { isolateDataDir } = await import("../../test/indexing-lifecycle/harness")
const { dropRemovedQueryCacheTable } = await import("../../src/brain/schema-ddl")
const Database = (await import("better-sqlite3")).default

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

const dataDir = isolateDataDir("sc27")
const dbPath = join(dataDir, "old-store.db")
mkdirSync(dataDir, { recursive: true })

// ── Simulate a store created BEFORE the removal ──────────────────────────────
{
  const raw = new Database(dbPath)
  raw.exec(`
    CREATE TABLE brain_query_cache (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL,
      query TEXT NOT NULL,
      result TEXT
    );
    CREATE INDEX idx_brain_query_cache_project ON brain_query_cache(project_id);
  `)
  const present = raw
    .prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name LIKE '%query_cache%'")
    .get() as { n: number }
  check(
    "the simulated old store HAS brain_query_cache (and its index) to begin with",
    Number(present.n) >= 2,
    `objects matching query_cache: ${present.n}`,
  )
  raw.close()
}

// ── Run the real migration ───────────────────────────────────────────────────
{
  const raw = new Database(dbPath)
  dropRemovedQueryCacheTable(raw)

  const after = raw
    .prepare("SELECT name, type FROM sqlite_master WHERE name LIKE '%query_cache%'")
    .all() as Array<{ name: string; type: string }>
  check(
    "the migration drops brain_query_cache from the old store",
    after.length === 0,
    `still present: ${JSON.stringify(after)}`,
  )

  // Idempotency: a second run must be a no-op, not a throw. The open path runs on every
  // database access, including a read-only handle, so a throw here would break reads.
  let threw: string | null = null
  try {
    dropRemovedQueryCacheTable(raw)
  } catch (e: any) {
    threw = e?.message ?? String(e)
  }
  check("a second run is a no-op (idempotent)", threw === null, threw ?? "")

  // A read-only handle must not throw either — the caller may be a read path.
  raw.close()
}

// ── The read-only arm: a refusal is swallowed, never thrown ──────────────────
{
  const ro = new Database(dbPath, { readonly: true })
  let threw: string | null = null
  try {
    // The table is already gone, so this exercises the absent branch on a read-only handle.
    dropRemovedQueryCacheTable(ro)
  } catch (e: any) {
    threw = e?.message ?? String(e)
  }
  check("a read-only handle does not throw", threw === null, threw ?? "")
  ro.close()
}

// ── And it leaves unrelated tables alone ─────────────────────────────────────
{
  const raw = new Database(dbPath)
  raw.exec("CREATE TABLE brain_file (id TEXT PRIMARY KEY, relative_path TEXT)")
  dropRemovedQueryCacheTable(raw)
  const kept = raw
    .prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'brain_file'")
    .get() as { n: number }
  check(
    "unrelated tables survive the migration",
    Number(kept.n) === 1,
    `brain_file present: ${kept.n}`,
  )
  raw.close()
  writeFileSync(join(dataDir, ".done"), "")
}

console.log("")
if (failures.length === 0) {
  console.log(`sc27: ${passed} check(s) passed — ALL PASS`)
  process.exit(0)
}
console.log(`sc27: ${passed} passed, ${failures.length} FAILED`)
for (const f of failures) console.log(`  - ${f}`)
process.exit(1)
