// verify-sc11-prune.mts — SC-11: removing the dead columns LEGACY stores still carry.
//
// `indexed_at` (brain_file) and `is_dynamic` (brain_import) had no writer and no reader and were
// removed from the DDL. But `ensureSchema` runs `CREATE TABLE IF NOT EXISTS`, so a store created
// before the removal keeps them forever: the DDL is clean and the store is not. The row sat
// PARTIAL because no migration existed — and the reason it did not exist is that
// `ALTER TABLE ... DROP COLUMN` was declined for three real risks. This gate proves the module
// answers all three rather than ignoring them:
//
//   1. an old SQLite is REFUSED by name, not crashed on;
//   2. a column named by an index/trigger/view is REFUSED with the object named;
//   3. a plan does NOT mutate, and only an explicit apply removes anything.
//
// It also proves the removal actually happens on a real legacy-shaped store, because a gate that
// only exercises the refusal paths would pass on a module that could never prune anything.
import Database from "better-sqlite3"
import { pruneDeadColumns, supportsDropColumn, PRUNABLE_COLUMNS } from "../../src/brain/schema-prune"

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

/** A store shaped like one built BEFORE the columns left the DDL. */
function legacyStore(): any {
  const db = new Database(":memory:")
  db.exec(`
    CREATE TABLE brain_file (id TEXT PRIMARY KEY, project_id TEXT, relative_path TEXT, indexed_at TEXT);
    CREATE TABLE brain_import (id TEXT PRIMARY KEY, project_id TEXT, specifier TEXT, is_dynamic INTEGER);
    INSERT INTO brain_file VALUES ('f1','p','a.ts',NULL),('f2','p','b.ts',NULL);
    INSERT INTO brain_import VALUES ('i1','p','react',NULL),('i2','p','lodash',NULL);
  `)
  return db
}

console.log("SC-11 — dead columns are prunable from a legacy store, safely")

// 1. VERSION GUARD: the running library decides, and an old one is refused by name.
check("supportsDropColumn accepts 3.35 and later", supportsDropColumn("3.35.0") && supportsDropColumn("3.49.2"))
check("supportsDropColumn refuses 3.34 and earlier", !supportsDropColumn("3.34.1") && !supportsDropColumn("3.8.0"))
check("a malformed version is refused rather than assumed", !supportsDropColumn("not-a-version"))

// 2. A PLAN MUST NOT MUTATE. This is the property that makes the default safe.
{
  const db = legacyStore()
  const r = pruneDeadColumns(db, { apply: false })
  const stillThere =
    (db.prepare("PRAGMA table_info(brain_file)").all() as any[]).some((c) => c.name === "indexed_at") &&
    (db.prepare("PRAGMA table_info(brain_import)").all() as any[]).some((c) => c.name === "is_dynamic")
  check("a dry run does NOT remove any column", stillThere && r.applied === 0)
  check("a dry run still REPORTS what it would prune", r.findings.filter((f) => f.present).length === 2)
  check("it counts non-NULL rows so 'dead' is a measurement, not an assumption", r.findings.every((f) => f.nonNullRows === 0))
}

// 2b. A POPULATED dead column is still reported as populated. 'Dead' means no reader, not no data:
// a legacy store can have written defaults into the column, and the count must say so rather than
// reporting 0 and implying the column was empty.
{
  const db = new Database(":memory:")
  db.exec(`
    CREATE TABLE brain_file (id TEXT PRIMARY KEY, project_id TEXT, indexed_at TEXT);
    CREATE TABLE brain_import (id TEXT PRIMARY KEY, project_id TEXT, is_dynamic INTEGER);
    INSERT INTO brain_file VALUES ('f1','p','2026-01-01'),('f2','p',NULL);
    INSERT INTO brain_import VALUES ('i1','p',0),('i2','p',1);
  `)
  const r = pruneDeadColumns(db, { apply: false })
  const fi = r.findings.find((f) => f.column === "indexed_at")!
  const im = r.findings.find((f) => f.column === "is_dynamic")!
  check("a populated column reports its true non-NULL count (1 of 2)", fi.nonNullRows === 1, `got ${fi.nonNullRows}`)
  check("a default-populated column counts 0 as a VALUE, not as empty (2 of 2)", im.nonNullRows === 2, `got ${im.nonNullRows}`)
}

// 3. BLOCKER REFUSAL: an index naming the column blocks the drop, and the object is named.
{
  const db = legacyStore()
  db.exec(`CREATE INDEX idx_file_indexed_at ON brain_file(indexed_at)`)
  const r = pruneDeadColumns(db, { apply: true })
  const f = r.findings.find((x) => x.table === "brain_file" && x.column === "indexed_at")!
  check("a column named by an INDEX is refused", f.removed === false)
  check("the refusal NAMES the blocking object", /idx_file_indexed_at/.test(f.refusal ?? ""), f.refusal ?? "(none)")
  // THE REFUSAL MUST BE THE PRE-CHECK, NOT SQLITE'S EXCEPTION.
  //
  // Without this assertion the check above passed even with the blocker test deleted: dropping the
  // column makes SQLite itself throw "error in index idx_file_indexed_at after drop column", which
  // also contains the index name. So the gate was satisfied by the failure mode it exists to
  // prevent — the statement was attempted, and only the library stopped it. The pre-check must
  // refuse BEFORE any DDL runs, which is what "named by" marks.
  check(
    "the refusal comes from the pre-check, not from a failed ALTER",
    /^named by /.test(f.refusal ?? ""),
    `refusal was: ${f.refusal ?? "(none)"}`,
  )
  const stillThere = (db.prepare("PRAGMA table_info(brain_file)").all() as any[]).some((c) => c.name === "indexed_at")
  check("the refused column is still present (nothing was half-done)", stillThere)
}

// 4. THE POSITIVE PATH: an explicit apply really removes them from a legacy store.
{
  const db = legacyStore()
  const before = PRUNABLE_COLUMNS.length
  const r = pruneDeadColumns(db, { apply: true })
  const fileCols = (db.prepare("PRAGMA table_info(brain_file)").all() as any[]).map((c) => c.name)
  const importCols = (db.prepare("PRAGMA table_info(brain_import)").all() as any[]).map((c) => c.name)
  check("apply removes indexed_at from brain_file", !fileCols.includes("indexed_at"))
  check("apply removes is_dynamic from brain_import", !importCols.includes("is_dynamic"))
  check("apply reports both columns removed", r.applied === before, `applied ${r.applied} of ${before}`)
  // The surrounding data must survive: dropping a dead column is not a table rebuild.
  const files = (db.prepare("SELECT COUNT(*) c FROM brain_file").get() as any).c
  const imports = (db.prepare("SELECT COUNT(*) c FROM brain_import").get() as any).c
  check("the rows survive the drop (2 files, 2 imports)", files === 2 && imports === 2, `${files}/${imports}`)
}

// 5. IDEMPOTENCE: a store already clean is a no-op that reports honestly, not an error.
{
  const db = legacyStore()
  pruneDeadColumns(db, { apply: true })
  const again = pruneDeadColumns(db, { apply: true })
  check("a second run is a no-op", again.applied === 0)
  check("a second run reports the columns as absent, not as refusals", again.findings.every((f) => f.refusal === null))
}

console.log(
  failures.length === 0
    ? `\nsc11-prune: ${passed} check(s) passed — ALL PASS`
    : `\nsc11-prune: ${passed} passed, ${failures.length} FAILED\n  - ${failures.join("\n  - ")}`,
)
process.exit(failures.length === 0 ? 0 : 1)
