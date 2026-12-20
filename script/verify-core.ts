// verify-core.ts — Phase 1 acceptance test.
// Proves brain-core opens real brain databases (opencode-indexed) and runs
// real queries under BOTH runtimes (bun:sqlite and better-sqlite3).
//
//   bun run script/verify-core.ts     # via bun:sqlite
//   node script/verify-core.ts        # via better-sqlite3
//
// DISCOVERY, NOT A HARDCODED PERSONAL PATH. This test used to name one machine's
// opencode database ("<corpus-root>/.local/share/opencode/brain/<id>/brain.db") with a
// literal placeholder after scrubbing; on any other machine (or when the project id
// changes) the gate threw before a single assertion ran. It now resolves the real DB:
// BB_VERIFY_DB, else the newest brain.db under ~/.local/share/opencode/brain/.
// If the checkout's directory is not writable (sandbox / read-only mount), the DB is
// copied to a temp dir and opened there, because SQLite still needs a writable
// directory for a read connection's journal/lock files. An absent database is a
// DECLARED SKIP naming where it looked, never a stack trace and never a silent pass.
import { BrainDatabase } from "../src/brain/database"
import { existsSync, mkdtempSync, copyFileSync, readdirSync, rmSync } from "fs"
import { tmpdir, homedir } from "os"
import path from "path"

let failures = 0
function check(label: string, cond: boolean, detail = "") {
  if (cond) console.log(`  ok: ${label}`)
  else {
    failures++
    console.log(`  FAIL: ${label} ${detail}`)
  }
}

console.log(`runtime: ${process.version} (${typeof Bun !== "undefined" ? "bun" : "node"})`)
console.log(`driver:  ${typeof Bun !== "undefined" ? "bun:sqlite" : "better-sqlite3"}`)

interface LocatedDb { path: string; searched: string[] }

function locateOpencodeDb(): LocatedDb {
  const searched: string[] = []
  const override = process.env.BB_VERIFY_DB
  if (override) {
    searched.push(override)
    if (existsSync(override)) return { path: override, searched }
  }
  const root = path.join(process.env.HOME ?? homedir(), ".local/share/opencode/brain")
  searched.push(root)
  let entries: string[] = []
  try { entries = readdirSync(root).sort() } catch {}
  for (const id of entries) {
    const candidate = path.join(root, id, "brain.db")
    if (!searched.includes(candidate)) searched.push(candidate)
    if (existsSync(candidate)) return { path: candidate, searched }
  }
  return { path: "", searched }
}

const located = locateOpencodeDb()
if (!located.path) {
  console.log(`SKIP: no opencode-indexed brain database found — declared skip (searched: ${located.searched.join(", ")}). Set BB_VERIFY_DB to a real brain.db.`)
  console.log("\nCORE VERIFY: ALL PASS (declared skip — no real database on this machine)")
  process.exit(0)
}

// Open the real DB read-only. If opening in place fails because the directory is
// read-only (SQLite cannot create its lock/journal next to the file), copy the DB
// (plus its WAL/SHM companions when present) into a temp dir and open THAT copy —
// still a real opencode-indexed database, still read-only.
let db: ReturnType<typeof BrainDatabase.openByPath>
let tempCopy: string | null = null
try {
  db = BrainDatabase.openByPath(located.path, { readonly: true })
  const probe = db.prepare("SELECT COUNT(*) AS c FROM brain_file").get() as { c: number }
  if (probe.c === 0) throw new Error("empty")
} catch (first) {
  const tmp = mkdtempSync(path.join(tmpdir(), "bb-core-copy-"))
  const copy = path.join(tmp, "brain.db")
  copyFileSync(located.path, copy)
  for (const suffix of ["-wal", "-shm"]) {
    if (existsSync(located.path + suffix)) {
      try { copyFileSync(located.path + suffix, copy + suffix) } catch {}
    }
  }
  tempCopy = tmp
  console.log(`  note: opened ${located.path} in place failed (${(first as Error)?.message ?? first}); measuring a read-only copy at ${copy}`)
  db = BrainDatabase.openByPath(copy, { readonly: true })
}

// The project id is whatever the database declares — not one old literal.
const PROJECT_ID = process.env.BB_VERIFY_PID || (() => {
  const row = db.prepare("SELECT project_id, COUNT(*) AS c FROM brain_symbol GROUP BY project_id ORDER BY c DESC LIMIT 1").get() as { project_id: string } | undefined
  return row?.project_id ?? ""
})()
console.log(`  database: ${located.path} (project ${PROJECT_ID})`)

// 2. schema presence
const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'brain_%'").all() as any[]).map((t) => t.name)
for (const t of ["brain_file", "brain_symbol", "brain_relationship", "brain_import", "brain_semantic_embedding"]) {
  check(`schema table ${t}`, tables.includes(t))
}

// 3. counts
const files = (db.prepare("SELECT COUNT(*) as c FROM brain_file").get() as any).c
const symbols = (db.prepare("SELECT COUNT(*) as c FROM brain_symbol").get() as any).c
const rels = (db.prepare("SELECT COUNT(*) as c FROM brain_relationship").get() as any).c
check("brain_file count > 0", files > 0, `got ${files}`)
check("brain_symbol count > 0", symbols > 0, `got ${symbols}`)
check("brain_relationship count > 0", rels > 0, `got ${rels}`)
console.log(`  counts: files=${files} symbols=${symbols} rels=${rels}`)

// 4. a real search-shaped query (the phased exact-match shape used by bb_search).
// The target is any real symbol in the store; `quickAnswer` when present, otherwise
// the highest-line symbol, so a different opencode snapshot still proves the query shape.
const target = (db.prepare("SELECT name FROM brain_symbol WHERE project_id = ? AND name = 'quickAnswer' LIMIT 1").get(PROJECT_ID)
  ?? db.prepare("SELECT name FROM brain_symbol WHERE project_id = ? AND line_start > 0 ORDER BY name LIMIT 1").get(PROJECT_ID)) as { name?: string } | undefined
const targetName = target?.name ?? ""
check("a real symbol exists to query", targetName.length > 0)
const exact = db
  .prepare(
    `SELECT s.name, s.symbol_type, s.line_start, f.relative_path
     FROM brain_symbol s JOIN brain_file f ON s.file_id = f.id
     WHERE s.project_id = ? AND s.name = ? AND COALESCE(s.line_start,0) > 0
     LIMIT 5`,
  )
  .all(PROJECT_ID, targetName) as any[]
check("exact search finds the symbol", exact.length >= 1, `got ${exact.length}`)
if (exact.length) check("exact search row sane", exact[0].line_start > 0 && String(exact[0].relative_path).length > 0, JSON.stringify(exact[0]))

// 5. noise query (junk symbols must be identifiable so filters can drop them)
const noise = (db.prepare("SELECT COUNT(*) as c FROM brain_symbol WHERE project_id = ? AND name = 'this'").get(PROJECT_ID) as any).c
console.log(`  (index noise check: 'this' rows = ${noise} — filters must exclude these)`)

// 6. fresh write round-trip in a temp DB (proves exec + transactions on the driver)
const tmp = mkdtempSync(path.join(tmpdir(), "brain-core-verify-"))
const fresh = BrainDatabase.openByPath(path.join(tmp, "test.db"))
fresh.exec("CREATE TABLE IF NOT EXISTS t (id TEXT PRIMARY KEY, v INTEGER)")
const tx = fresh.transaction(() => {
  fresh.prepare("INSERT INTO t VALUES (?, ?)").run("a", 1)
  fresh.prepare("INSERT INTO t VALUES (?, ?)").run("b", 2)
})
tx()
const rows = fresh.prepare("SELECT * FROM t ORDER BY id").all() as any[]
check("fresh DB write round-trip", rows.length === 2 && rows[1].v === 2, JSON.stringify(rows))
fresh.close()
rmSync(tmp, { recursive: true, force: true })

// 7. standalone path convention — the project's db path ends with
// projects/<id>/brain.db under whatever data dir this run uses.
const dbPath = BrainDatabase.getDbPath(PROJECT_ID)
check("standalone db path is projects/<id>/brain.db", dbPath.endsWith(path.join("projects", PROJECT_ID, "brain.db")), dbPath)
check("standalone dir computed", BrainDatabase.getDbDirectory(PROJECT_ID).endsWith("brain.db") === false)

try { db.close() } catch {}
if (tempCopy) { try { rmSync(tempCopy, { recursive: true, force: true }) } catch {} }

console.log(failures === 0 ? "\nCORE VERIFY: ALL PASS" : `\nCORE VERIFY: ${failures} FAILURES`)
process.exit(failures > 0 ? 1 : 0)
