// verify-wipe-fails-loud.mts — a wipe that did not happen must not report success.
//
// `wipeProjectData` wrapped every DELETE in a bare `catch {}`, so a REFUSED delete and a
// successful one that removed nothing were indistinguishable: both returned { rowsDeleted: 0 }.
// The caller in `bb index --force` printed "wiped … index in place" and then indexed on top of the
// previous rows. Observed on the reference store: the wipe claimed success, all 6,506 files and
// 420,675 symbols survived, discovery saw every file as unchanged and skipped the parse, and the
// derived tables stayed empty — an index that looked freshly rebuilt while answering from stale
// rows, with no error anywhere.
//
// The contract these checks hold:
//   1. a REFUSED delete throws, and the message names the table;
//   2. a MISSING table does not throw (older stores lack some tables — nothing to wipe);
//   3. a normal wipe still returns the real rowsDeleted count, unchanged for callers.
import { wipeProjectData } from "../../src/ast/parallel-indexer"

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

// A raw handle whose DELETE throws the way a held write lock does (better-sqlite3 SQLITE_BUSY).
function lockedHandle() {
  return {
    run(sql: string) {
      if (/^\s*PRAGMA/i.test(sql)) return { changes: 0 }
      if (/^\s*DELETE\s+FROM/i.test(sql)) throw new Error("database is locked")
      return { changes: 0 }
    },
  }
}

// A raw handle that succeeds on everything and reports 3 rows deleted per table.
function workingHandle() {
  return {
    run(sql: string) {
      if (/^\s*PRAGMA/i.test(sql)) return { changes: 0 }
      if (/^\s*DELETE\s+FROM/i.test(sql)) return { changes: 3 }
      return { changes: 0 }
    },
  }
}

// A raw handle where some tables do not exist (a store predating them).
function legacyHandle() {
  return {
    run(sql: string) {
      if (/^\s*PRAGMA/i.test(sql)) return { changes: 0 }
      if (/^\s*DELETE\s+FROM/i.test(sql)) throw new Error("no such table: brain_query_cache")
      return { changes: 0 }
    },
  }
}

console.log("wipe must fail loudly — a wipe that did not happen is not a wipe")

// 1. THE DEFECT: a refused delete must throw, not return { rowsDeleted: 0 }.
let threw = false
let msg = ""
try {
  wipeProjectData(lockedHandle() as any)
} catch (e: any) {
  threw = true
  msg = String(e?.message ?? e)
}
check("a refused DELETE throws instead of reporting a wipe", threw, threw ? "" : "returned normally")
check("the error names the failure rather than being generic", /wipe failed/i.test(msg), msg.slice(0, 80))
check("the error names at least one table so the cause is locatable", /brain_/.test(msg), msg.slice(0, 120))

// 2. A MISSING table is not a wipe failure — older stores must still wipe cleanly.
let legacyThrew = false
let legacyResult: any = null
try {
  legacyResult = wipeProjectData(legacyHandle() as any)
} catch {
  legacyThrew = true
}
check("a 'no such table' does NOT abort the wipe (legacy stores)", !legacyThrew)
check("the legacy wipe still returns a rowsDeleted count", typeof legacyResult?.rowsDeleted === "number")

// 3. A NORMAL wipe is unchanged for callers: it returns the real count.
const working = wipeProjectData(workingHandle() as any)
check(
  "a successful wipe still returns the true rowsDeleted count",
  working.rowsDeleted === 27,
  `got ${working.rowsDeleted}, expected 27 (3 rows x 9 tables)`,
)

console.log(
  failures.length === 0
    ? `\nwipe-fails-loud: ${passed} check(s) passed — ALL PASS`
    : `\nwipe-fails-loud: ${passed} passed, ${failures.length} FAILED\n  - ${failures.join("\n  - ")}`,
)
process.exit(failures.length === 0 ? 0 : 1)
