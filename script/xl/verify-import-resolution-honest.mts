// verify-import-resolution-honest.mts — R13: a package import is not a failed resolution.
//
// The Import Resolution health check measured EVERY row in brain_import, so a bare
// specifier (`react`, `next/link`) counted as a FAILURE to resolve. It cannot resolve:
// dependency folders are never indexed, so no symbol named by a bare specifier exists in
// brain_file. Measured on a real 53-file Next.js portfolio, the check printed:
//
//     Import Resolution: 204 of 204 imports do NOT resolve (0% resolved)   [red ERROR]
//
// on a run where every INTERNAL import had been handled correctly. That reading is
// produced for every JS/TS project — most users, on their first run — and it tells them
// their index is broken when it is not. The damage is not cosmetic: a red 0% in the
// headline health report is the first thing a new user sees.
//
// The contract these checks hold:
//   1. package imports are EXCLUDED from the denominator (they cannot resolve);
//   2. internal imports are STILL measured, and a genuinely broken lane still fails;
//   3. a project that imports only packages reports "does not apply", not 0% or 100%;
//   4. the excluded population is NAMED, so the denominator is auditable.
import Database from "better-sqlite3"
import { checkImportResolution } from "../../src/brain/brain-index-health"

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

const PID = "proj"

/** A store shaped like the real product's import tables. */
function store(rows: Array<{ external: number; resolved: string | null }>) {
  const db = new Database(":memory:")
  db.exec(`
    CREATE TABLE brain_import (
      id TEXT PRIMARY KEY, project_id TEXT, import_path TEXT,
      is_external INTEGER, resolved_symbol_id TEXT
    );
    CREATE TABLE brain_relationship (
      id TEXT PRIMARY KEY, project_id TEXT, relationship_type TEXT, target_symbol_id TEXT
    );
  `)
  const ins = db.prepare("INSERT INTO brain_import VALUES (?,?,?,?,?)")
  rows.forEach((r, i) => ins.run(`i${i}`, PID, `spec${i}`, r.external, r.resolved))
  return db
}

console.log("import resolution must not call a package import a failed resolution")

// 1. THE EXACT DEFECT: a Next.js-shaped project. 8 internal (all resolved) + 196 packages.
{
  const rows = [
    ...Array.from({ length: 8 }, () => ({ external: 0, resolved: "s1" })),
    ...Array.from({ length: 196 }, () => ({ external: 1, resolved: null })),
  ]
  const r = checkImportResolution(store(rows) as any, PID as any)
  check(
    "a project whose only unresolved imports are packages is NOT a red error",
    r.status !== "error",
    `status=${r.status} — ${r.description?.slice(0, 90)}`,
  )
  check("its percentage measures the internal imports, not all imports", r.percentage === 100, `got ${r.percentage}%`)
  check("the denominator is the 8 internal imports, not 204", r.total === 8, `got total=${r.total}`)
  check("the excluded package population is NAMED", /196 .*package import/i.test(r.description ?? ""), r.description?.slice(0, 140))
}

// 2. THE FIX MUST NOT HIDE A REAL FAILURE: a broken internal lane still errors.
{
  // 1 of 20 internal resolved = 5%, which is below the `error` threshold of 20%.
  const rows = [
    { external: 0, resolved: "s1" },
    ...Array.from({ length: 19 }, () => ({ external: 0, resolved: null })),
    ...Array.from({ length: 50 }, () => ({ external: 1, resolved: null })),
  ]
  const r = checkImportResolution(store(rows) as any, PID as any)
  check("a genuinely broken internal lane is still an ERROR", r.status === "error", `status=${r.status}`)
  check("and it reports the internal figure honestly (1 of 20 = 5%)", r.total === 20, `got total=${r.total}`)
  // The band itself must not move: 30% is a WARN, not OK. Otherwise fixing the
  // denominator would have quietly loosened the judgement of a real half-broken lane.
  const mid = checkImportResolution(
    store([
      ...Array.from({ length: 3 }, () => ({ external: 0, resolved: "s1" })),
      ...Array.from({ length: 7 }, () => ({ external: 0, resolved: null })),
    ]) as any,
    PID as any,
  )
  check("a 30% internal lane is a WARN (the bands did not move)", mid.status === "warn", `status=${mid.status}`)
}

// 3. A package-only project: the metric does not APPLY. Not 0%, not 100% — inapplicable.
{
  const rows = Array.from({ length: 40 }, () => ({ external: 1, resolved: null }))
  const r = checkImportResolution(store(rows) as any, PID as any)
  check("a package-only project is not reported as 0% failure", r.status === "ok", `status=${r.status}`)
  check("it says the figure does not apply rather than implying success", /does not apply/i.test(r.description ?? ""), r.description?.slice(0, 120))
}

// 4. UNDECLARED rows (is_external NULL) stay in the denominator. Excusing every undeclared
//    row is how the denominator would quietly become unmeasurable.
{
  const db = new Database(":memory:")
  db.exec(`
    CREATE TABLE brain_import (id TEXT PRIMARY KEY, project_id TEXT, import_path TEXT, is_external INTEGER, resolved_symbol_id TEXT);
    CREATE TABLE brain_relationship (id TEXT PRIMARY KEY, project_id TEXT, relationship_type TEXT, target_symbol_id TEXT);
  `)
  const ins = db.prepare("INSERT INTO brain_import VALUES (?,?,?,?,?)")
  ins.run("a", PID, "x", null, null)
  ins.run("b", PID, "y", null, "s1")
  const r = checkImportResolution(db as any, PID as any)
  check("undeclared (NULL) rows are counted as internal, not excused", r.total === 2, `got total=${r.total}`)
}

console.log(
  failures.length === 0
    ? `\nimport-resolution-honest: ${passed} check(s) passed — ALL PASS`
    : `\nimport-resolution-honest: ${passed} passed, ${failures.length} FAILED\n  - ${failures.join("\n  - ")}`,
)
process.exit(failures.length === 0 ? 0 : 1)
