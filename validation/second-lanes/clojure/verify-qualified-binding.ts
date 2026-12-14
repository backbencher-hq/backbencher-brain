// FALSIFIER for the clojure qualified-reference binding — 3 non-vacuous checks, one a CONTROL.
//
// WHAT IT PROVES. A `calls` row spelled `ns/name` (Clojure's qualified var reference) binds to the
// declaration whose `qualified_name` EQUALS that spelling, and ONLY when exactly one such
// declaration exists. The control is the other half of that sentence: a qualified target naming
// nothing in the project must stay UNBOUND, and so must one naming two declarations.
//
// WHY IT RUNS AGAINST A COPY OF THE STORE. It executes the REAL production functions
// (`resolveDottedTargets` from `src/ast/import-resolution.ts`, which is where the arm is wired, and
// then the real `applyP02BindingGates` from `src/ast/parallel-indexer.ts`) rather than a
// re-implementation. A check that re-implements the rule it is checking cannot see the rule being
// reachable from the index path — the failure this campaign keeps finding in other lanes' gates.
//
//   ARM 1 plant-target  exact qualified_name is declared exactly once, the source file's own
//                       `(:require ...)` names that namespace  -> the row MUST bind, and bind to
//                       THAT symbol (not merely to something).
//   ARM 2 plant-gate    the same rows, AFTER the real deferred `applyP02BindingGates` -> they MUST
//                       still be bound. This is the arm that falsifies the actual defect: the gate
//                       re-refused them because the analyzer's `strict-absent` claim survived.
//   ARM 3 control-open  a qualified target naming NOTHING in the project MUST stay unbound after the
//                       same two passes. A bind here is a WRONG BINDING — the class a coverage
//                       metric cannot see. Also covers the ambiguous case (two declarations).
//
// RED/GREEN. Run this before the fix and it exits 1 naming the arms that failed; after the fix it
// exits 0. The `--revert` flag is not needed: reverting the fix in source and re-running is the
// intended usage, so both codes are reported by the same command.
//
// usage: npx tsx validation/second-lanes/clojure/verify-qualified-binding.ts <brain.db> [projectId]
import * as fs from "node:fs"
import * as os from "node:os"
import * as path from "node:path"
import Database from "better-sqlite3"
import { resolveDottedTargets } from "../../../src/ast/import-resolution"
import { applyP02BindingGates } from "../../../src/ast/parallel-indexer"

const srcDb = process.argv[2]
if (!srcDb || !fs.existsSync(srcDb)) {
  console.error(`usage: npx tsx validation/second-lanes/clojure/verify-qualified-binding.ts <brain.db> [projectId]`)
  process.exit(2)
}

// WORK ON A COPY — the pass is destructive and the store under test is evidence.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "clj-qualified-"))
const dbPath = path.join(tmp, "brain.db")
fs.copyFileSync(srcDb, dbPath)
for (const ext of ["-wal", "-shm"]) {
  if (fs.existsSync(srcDb + ext)) fs.copyFileSync(srcDb + ext, dbPath + ext)
}
const real = new Database(dbPath)
const projectId =
  process.argv[3] ??
  (real.prepare(`SELECT project_id AS p FROM brain_file LIMIT 1`).get() as any)?.p

// The pass calls `db.run(sql, ...)` for DDL, which better-sqlite3 only exposes on a statement.
const db: any = {
  prepare: (sql: string) => real.prepare(sql),
  run: (sql: string, ...p: any[]) => real.prepare(sql).run(...p),
}
const q = (s: string, ...a: any[]) => real.prepare(s).all(...a) as any[]

/**
 * The population ARM 1/2 adjudicate: an `ns/name` target carried by the analyzer's `strict-absent`
 * claim, where the project declares that exact `qualified_name` exactly once.
 */
const target = `cljs.env/with-compiler-env`
const rowsFor = (t: string) =>
  q(
    `SELECT id, target_symbol_id AS target FROM brain_relationship
      WHERE project_id = ? AND target_external = ?`,
    projectId,
    t,
  )
const boundCount = (t: string) => rowsFor(t).filter((r) => r.target !== null).length
const declCount = (t: string) =>
  (q(`SELECT COUNT(*) c FROM brain_symbol WHERE project_id = ? AND qualified_name = ?`, projectId, t)[0] as any).c
const declId = (t: string) =>
  (q(`SELECT id FROM brain_symbol WHERE project_id = ? AND qualified_name = ?`, projectId, t)[0] as any)?.id ?? null

const fails: string[] = []
const note = (s: string) => console.log(`  ${s}`)

console.log(`clojure qualified-reference binding — falsifier`)
console.log(`  store   : ${dbPath} (copy of ${srcDb})`)
console.log(`  project : ${projectId}`)
console.log(``)

// ── PRE-CONDITIONS (a vacuous fixture must fail loudly, not pass silently) ────────────────────────
const decls = Number(declCount(target))
note(`fixture : ${rowsFor(target).length} row(s) spelling \`${target}\` · ${decls} declaration(s) with that qualified_name`)
if (rowsFor(target).length === 0) {
  console.error(`FAIL — VACUOUS: no row spells \`${target}\`; the arm has nothing to adjudicate`)
  process.exit(1)
}
if (decls !== 1) {
  console.error(`FAIL — VACUOUS: ${decls} declaration(s) carry \`${target}\`; ARM 1 needs EXACTLY ONE`)
  process.exit(1)
}
const expectSym = declId(target)
const beforeBound = boundCount(target)

// ── RUN THE REAL PASSES ──────────────────────────────────────────────────────────────────────────
const dotted = resolveDottedTargets(db, projectId)
const afterResolve = boundCount(target)
const gate = applyP02BindingGates(db as any, projectId)
const afterGate = boundCount(target)

console.log(``)
note(`pass    : resolveDottedTargets scanned=${dotted.scanned} resolved=${dotted.resolved}`)
note(`pass    : applyP02BindingGates unbound=${gate.unbound}`)
note(`measured: before ${beforeBound} · after resolve ${afterResolve} · after gate ${afterGate}  (of ${rowsFor(target).length})`)
console.log(``)

// ── ARM 1 — plant-target: the exact qualified_name binds, to THAT symbol ─────────────────────────
{
  const wrongSym = rowsFor(target).filter((r) => r.target !== null && String(r.target) !== String(expectSym))
  const ok = afterResolve > 0 && wrongSym.length === 0
  console.log(
    `  ARM 1 plant-target : ${ok ? "PASS" : "FAIL"} — ${afterResolve}/${rowsFor(target).length} bound after resolution` +
      (wrongSym.length ? `, ${wrongSym.length} to the WRONG symbol` : `, all to ${expectSym}`),
  )
  if (!ok) fails.push("ARM 1")
}

// ── ARM 2 — plant-gate: the real deferred gate must NOT re-refuse them ───────────────────────────
{
  const ok = afterGate === afterResolve
  console.log(
    `  ARM 2 plant-gate   : ${ok ? "PASS" : "FAIL"} — after the deferred applyP02BindingGates ` +
      `${afterGate}/${rowsFor(target).length} still bound (was ${afterResolve} before the gate)`,
  )
  if (!ok) fails.push("ARM 2")
}

// ── ARM 3 — control-open: a qualified target naming NOTHING must stay unbound ────────────────────
//
// Two controls, because "names nothing" and "names two things" are different silences:
//   (a) a spelling no symbol carries at all — the pure absence control;
//   (b) a spelling TWO symbols carry — the ambiguity control, which the `decls = 1` guard refuses.
{
  // (a) The pure absence control: pick a ns/name spelling that no symbol's qualified_name equals,
  // preferring one the store actually holds rows for, so the control is about a REAL row.
  const open = q(
    `SELECT r.target_external AS t, COUNT(*) AS c
       FROM brain_relationship r
      WHERE r.project_id = ? AND instr(r.target_external, '/') > 0
        AND (SELECT COUNT(*) FROM brain_symbol s
              WHERE s.project_id = r.project_id AND s.qualified_name = r.target_external) = 0
      GROUP BY 1 ORDER BY c DESC LIMIT 1`,
    projectId,
  )[0] as { t: string; c: number } | undefined
  if (!open) {
    console.error(`  ARM 3 control-open : FAIL — VACUOUS: the store holds no qualified target that names nothing`)
    fails.push("ARM 3 (vacuous)")
  } else {
    const b = boundCount(open.t)
    const c = rowsFor(open.t).length
    const ok = b === 0
    console.log(
      `  ARM 3 control-open : ${ok ? "PASS" : "FAIL"} — \`${open.t}\` names NO declaration (${c} row(s)) and ` +
        `${ok ? "stayed unbound" : `BOUND ${b} row(s) — a wrong binding`}`,
    )
    if (!ok) fails.push("ARM 3 absence")
  }
  // (b) The ambiguity control: an ns/name spelling carried by 2+ symbols must not be resolved by
  // `MIN(id)`. Counted rather than asserted against a specific name, because which spelling is
  // ambiguous is a property of the corpus.
  const amb = q(
    `SELECT r.target_external AS t
       FROM brain_relationship r
      WHERE r.project_id = ? AND instr(r.target_external, '/') > 0
        AND (SELECT COUNT(*) FROM brain_symbol s
              WHERE s.project_id = r.project_id AND s.qualified_name = r.target_external) > 1
      LIMIT 1`,
    projectId,
  )[0] as { t: string } | undefined
  if (amb) {
    const c = rowsFor(amb.t).length
    const boundByOurBasis = q(
      `SELECT COUNT(*) c FROM brain_relationship
        WHERE project_id = ? AND target_external = ?
          AND json_extract(metadata, '$.bindingBasis') = 'clj-qualified-name-exact'`,
      projectId,
      amb.t,
    )[0] as any
    const ok = Number(boundByOurBasis.c) === 0
    console.log(
      `  ARM 3 ambiguity    : ${ok ? "PASS" : "FAIL"} — \`${amb.t}\` is declared by 2+ symbols (${c} row(s)); ` +
        `${ok ? "this arm bound none of them" : `bound ${boundByOurBasis.c} by MIN(id)`}`,
    )
    if (!ok) fails.push("ARM 3 ambiguity")
  } else {
    console.log(`  ARM 3 ambiguity    : PASS (declared absence) — the corpus has no ambiguous ns/name target`)
  }
}

console.log(``)
if (fails.length > 0) {
  console.log(`  VERDICT: FAIL — ${fails.join(", ")}`)
  real.close()
  process.exit(1)
}
console.log(`  VERDICT: PASS — all 3 arms green`)
real.close()
process.exit(0)
