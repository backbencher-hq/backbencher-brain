// FALSIFIER for php's FILE-LEVEL `imports` FQN edges — the 438-of-13,693 defect.
//
// THE DEFECT, MEASURED on `.tmp-s2-php/projects/a25d2224.../brain.db` (1,232 php files):
//
//   imports rows, all types                       13,693
//   bound (target_symbol_id NOT NULL)                438   <- 3.2%
//   php-lane rows                                  13,025
//   php rows that are FILE-LEVEL (source_symbol_id NULL) 13,025   <- ALL of them
//   php rows bound                                    1
//
// and the target of 7,659 of them is an EXACT `brain_symbol.qualified_name`:
// `PhpMyAdmin\Container\ContainerBuilder` is a `target_external` on the row AND a
// `qualified_name` in the symbol table, character for character.
//
// ── WHICH BINDER OWNS THIS, AND WHY IT DOES NOT WORK ──────────────────────────────────────────
//
// A full `--force` index runs BOTH binders, and they do not disagree about the ANSWER; they
// disagree about whether the answer is ALLOWED TO SURVIVE.
//
//   BINDER 1  `resolveNameTargets` (src/ast/import-resolution.ts:1296), arm `r1` at :1444.
//             `UPDATE ... FROM _res_qname WHERE target_external = _res_qname.qualified_name`.
//             No type filter, no `source_symbol_id IS NOT NULL` predicate, `_res_qname` built
//             with `MIN(id)` GROUP BY qualified_name so duplicates collapse instead of skipping.
//             It BINDS the php file-level rows: measured 7,660.
//
//   DESTROYER `applyR1ScopingRefusal` (src/ast/parallel-indexer.ts:4519). Wired immediately
//             after resolution (:12738). Its population statement (:4610-4618) selects
//             `instr(target_external,'.') = 0 AND is_cross_file = 1 AND bindingBasis =
//             'r1-qualified-name'` — a php `use A\B\C` row satisfies all three — then decides
//             "is the target file reachable from the source file's imports?" and UNBINDS when
//             it thinks not.
//
//             ITS REACHABILITY PREMISE IS A JAVASCRIPT/PYTHON ONE, and php already lost this
//             same argument once (the kotlin/java/csharp/scala paragraph at :4592-4602, where
//             `isPackageNamespaceLanguage` was added so php takes the package-namespace branch
//             `spec === dottedDirectory + '.' + bareName`). That branch builds the package from
//             the TARGET'S DIRECTORY: `src/Container` -> `src.Container`, and asks for
//             `src.Container.ContainerBuilder`. The row's import specifier is the row's own
//             namespace `PhpMyAdmin\Container\ContainerBuilder`. Those are different strings,
//             so the branch NEVER matches a real php `use` clause: measured 0 rows.
//
//             The gate also SKIPS every `brain_import` row with `is_external = 1` (:4591), and
//             1,382 php rows carrying a backslash FQN are flagged `is_external = 1`.
//
//             So the pass withdraws the row it just bound and stamps
//             `bindingPolicy = refused-r1-bare-leaf-unscoped` on it. That stamp is why the store
//             reads 438: 7,656 php rows are the residue of bind-then-withdraw, not a binder
//             that never fired.
//
// WHY THE FIX IS A GATE AND NOT A NEW RESOLVER — the row already carries its own proof. The
// importing file's `brain_import` table records the EXACT string the edge names (`use
// PhpMyAdmin\Container\ContainerBuilder;` -> `import_path = 'PhpMyAdmin\Container\ContainerBuilder'`),
// and that string is an exact `brain_symbol.qualified_name`. A php namespace is not a path
// (PSR-4 maps it through composer.json) so the dotted-path reachability test CANNOT be repaired
// into correctness — it has no mapping to work with. What CAN be stated is the weaker, TRUE
// fact: this file imports this exact name, and this project declares exactly that name. That is
// the exemption below, and it is deliberately narrower than "php is exempt".
//
// WHAT THIS PROVES (all over a COPY; the store under test is never opened read-write):
//
//   (a) THE DEFECT, REPRODUCED: the real `applyR1ScopingRefusal` on a copy with r1 replayed
//       withdraws the php bindings and the refusal marker lands on them — i.e. the loss is this
//       pass, not a missing binder.
//   (b) THE FIX, NON-VACUOUS: with the exemption applied, bound php file-level rows go from 1 to
//       >= 5,000 (predicted 7,659 — the exact-qualified_name population the store can prove).
//   (c) THE CONTROL (not too wide): a row whose `target_external` names NOTHING stays unbound and
//       is still withdrawn — the exemption does not turn the gate off.
//   (d) THE CONTROL (evidence, not language): a row whose target IS an exact qualified_name but
//       whose SOURCE FILE never records that import is still withdrawn.
//
//   npx tsx validation/second-lanes/php/verify-fqn-edge-binding.ts [brain.db]
//
// exit 0 = every check passed; exit 1 = a check failed; exit 2 = no store.
import * as fs from "node:fs"
import * as path from "node:path"
import Database from "better-sqlite3"
import { applyR1ScopingRefusal } from "../../../src/ast/parallel-indexer"

const DEFAULT_DB =
  ".tmp-s2-php/projects/a25d2224b779d56e58218e780a937bdbb8373957/brain.db"
const source = process.argv[2] ?? DEFAULT_DB
if (!fs.existsSync(source)) {
  console.error(`FATAL: no store at ${source} (pass the brain.db path as argv[2])`)
  process.exit(2)
}

// ── the copy ─────────────────────────────────────────────────────────────────────────────────
const work = path.join(path.dirname(new URL(import.meta.url).pathname), "_verify-copy.db")
for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(work + suffix, { force: true })
fs.copyFileSync(source, work)
console.log(`store:  ${source}`)
console.log(`copy:   ${work}   (never mutating the original)\n`)

const raw: any = new Database(work)
const pid = (raw.prepare(`SELECT project_id AS p FROM brain_file LIMIT 1`).get() as any)?.p as string
const one = (sql: string, ...args: any[]): number => Number((raw.prepare(sql).get(...args) as any)?.c ?? 0)

// `MinimalDb` contract note: better-sqlite3 has no `run(sql)`, so temp-table DDL must go through
// `exec`. Passing the raw handle straight in makes `resolveNameTargets` throw into its own catch
// and report `scanned: 0` — this shim is what makes the REAL deciders run.
const db = {
  prepare: (sql: string) => raw.prepare(sql),
  run: (sql: string, ...a: any[]) => (a.length > 0 ? raw.prepare(sql).run(...a) : raw.exec(sql)),
}

// ── the measured lane definition ─────────────────────────────────────────────────────────────
// php file-level `imports` rows. File-level is the whole lane (13,025 of 13,025); the language is
// taken from the row's own `source_external`, the file-level row's ownership record.
const PHP_ROWS = `relationship_type = 'imports' AND source_symbol_id IS NULL AND source_external LIKE '%.php'`

const boundPhp = (): number =>
  one(`SELECT COUNT(*) c FROM brain_relationship WHERE project_id = ? AND ${PHP_ROWS} AND target_symbol_id IS NOT NULL`, pid)
const refusedPhp = (): number =>
  one(
    `SELECT COUNT(*) c FROM brain_relationship WHERE project_id = ? AND ${PHP_ROWS} AND target_symbol_id IS NULL
       AND json_extract(COALESCE(metadata,'{}'),'$.bindingPolicy') = 'refused-r1-bare-leaf-unscoped'`,
    pid,
  )

const results: Array<{ name: string; ok: boolean; detail: string }> = []
const check = (name: string, ok: boolean, detail: string): void => {
  results.push({ name, ok, detail })
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}\n      ${detail}`)
}

// ── (a) the defect, reproduced through the REAL pass ─────────────────────────────────────────
// Replay strategy 1 exactly as `parallel-indexer.ts:8356-8380` writes it (target + basis +
// is_cross_file), then run the real `applyR1ScopingRefusal`. If the pass is the destroyer, the
// bound count collapses and the marker count rises to meet the number strategy 1 bound.
raw.exec(`CREATE TEMP TABLE IF NOT EXISTS _res_qname (qualified_name TEXT PRIMARY KEY, symbol_id TEXT NOT NULL, file_id TEXT)`)
raw.exec(`DELETE FROM _res_qname`)
raw.prepare(
  `INSERT OR IGNORE INTO _res_qname (qualified_name, symbol_id, file_id)
   SELECT qualified_name, MIN(id), MIN(file_id) FROM brain_symbol
   WHERE project_id = ? AND qualified_name IS NOT NULL GROUP BY qualified_name`,
).run(pid)

const BEFORE = boundPhp()
const r1 = raw
  .prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = _res_qname.symbol_id,
            metadata = json_set(COALESCE(metadata,'{}'), '$.bindingBasis', 'r1-qualified-name'),
            is_cross_file = CASE
              WHEN COALESCE(
                     (SELECT ss.file_id FROM brain_symbol ss WHERE ss.id = brain_relationship.source_symbol_id),
                     (SELECT sbf.id FROM brain_file sbf WHERE sbf.project_id = brain_relationship.project_id
                        AND sbf.relative_path = brain_relationship.source_external)) IS NULL
                   OR _res_qname.file_id IS NULL THEN brain_relationship.is_cross_file
              WHEN COALESCE(
                     (SELECT ss.file_id FROM brain_symbol ss WHERE ss.id = brain_relationship.source_symbol_id),
                     (SELECT sbf.id FROM brain_file sbf WHERE sbf.project_id = brain_relationship.project_id
                        AND sbf.relative_path = brain_relationship.source_external)) <> _res_qname.file_id THEN 1
              ELSE 0 END
      FROM _res_qname
      WHERE brain_relationship.target_external = _res_qname.qualified_name
        AND brain_relationship.target_symbol_id IS NULL
        AND brain_relationship.target_external IS NOT NULL
        AND brain_relationship.project_id = ?`,
  )
  .run(pid)
const AFTER_R1 = boundPhp()

const destroyer = applyR1ScopingRefusal(raw, pid)
const AFTER_REFUSAL = boundPhp()
const REFUSED_AFTER = refusedPhp()

// THE PREDICTION, taken from the store as it stands BEFORE the fix. It is not "the fix should
// bind a lot" — it is the exact set the exemption's four clauses admit, spelled out here as SQL
// against the pre-fix snapshot and then compared to what the fix actually did. A row outside it
// would have no declaration to point at; a row inside it carries every one of the four facts.
//
// The census has three numbers, and the difference between them is the point:
//   7,659  exact qualified_name AND nothing else  -> the naive fix's population
//   7,629  ...AND a namespace spelling (backslash) -> what the exemption admits
//      30  ...no backslash: a CONSTANT name (`ROOT_PATH`, `VERSION_SUFFIX`) or an html `header`.
//          Those are NOT namespace imports, so they are left to the gate. Excluding them is what
//          keeps this an evidence rule instead of a language-wide bypass.
const predictedAll = one(
  `SELECT COUNT(*) c FROM brain_relationship r
    WHERE r.project_id = ? AND ${PHP_ROWS} AND r.target_symbol_id IS NULL
      AND EXISTS (SELECT 1 FROM brain_symbol s WHERE s.project_id = r.project_id AND s.qualified_name = r.target_external)`,
  pid,
)
const predicted = one(
  `SELECT COUNT(*) c FROM brain_relationship r
    WHERE r.project_id = ? AND ${PHP_ROWS} AND r.target_symbol_id IS NULL
      AND instr(r.target_external, char(92)) > 0
      AND EXISTS (SELECT 1 FROM brain_symbol s WHERE s.project_id = r.project_id AND s.qualified_name = r.target_external)
      AND EXISTS (SELECT 1 FROM brain_import bi JOIN brain_file bf ON bf.id = bi.file_id
                   WHERE bf.project_id = r.project_id AND bf.relative_path = r.source_external
                     AND bi.import_path = r.target_external)`,
  pid,
)

console.log("")
console.log(`  bound php file-level rows, store as found        ${BEFORE}`)
console.log(`  after strategy 1 (r1-qualified-name)             ${AFTER_R1}   (UPDATE touched ${r1.changes} rows, all types)`)
console.log(`  after applyR1ScopingRefusal                      ${AFTER_REFUSAL}   (pass: ${JSON.stringify(destroyer)})`)
console.log(`  rows now carrying refused-r1-bare-leaf-unscoped  ${REFUSED_AFTER}`)
console.log("")

check(
  "(a) the loss is applyR1ScopingRefusal withdrawing rows strategy 1 had just bound",
  AFTER_R1 > 5000 && AFTER_REFUSAL <= BEFORE + 1 && REFUSED_AFTER >= AFTER_R1 - 5,
  `strategy 1 bound ${AFTER_R1}; the pass took it back to ${AFTER_REFUSAL} and stamped ${REFUSED_AFTER} rows. ` +
    `A binder that never fired would leave ${AFTER_R1} bound.`,
)

// ── the exemption under test ────────────────────────────────────────────────────────────────
// EXEMPT a row when ALL FOUR hold — each is a fact the row or its own file states:
//   1. it is an `imports` row of a file-level source            (the lane's shape)
//   2. its target contains a `\`                                (a namespace spelling, not a path)
//   3. the target is an EXACT brain_symbol.qualified_name       (the answer is not a guess)
//   4. the SOURCE FILE records that exact string in brain_import (the file's own import table)
// It is NOT "php is exempt": a php row failing 2-4 is still refused by the gate.
const EXEMPT_SQL = `
  EXISTS (
    SELECT 1 FROM brain_import bi JOIN brain_file bf ON bf.id = bi.file_id
     WHERE bf.project_id = brain_relationship.project_id
       AND bf.relative_path = brain_relationship.source_external
       AND bi.import_path = brain_relationship.target_external
  )
  AND instr(brain_relationship.target_external, char(92)) > 0
  AND EXISTS (
    SELECT 1 FROM brain_symbol qs
     WHERE qs.project_id = brain_relationship.project_id
       AND qs.qualified_name = brain_relationship.target_external
  )`

// The refusal pass's own two statements, with the exemption added to the UNBIND only. The
// population and the reachability test are untouched: this shows the gate still decides every
// other row exactly as before.
const unbindNow = raw.prepare(
  `UPDATE brain_relationship
      SET target_symbol_id = NULL, is_cross_file = 0,
          metadata = json_set(COALESCE(metadata,'{}'),
            '$.bindingPolicy', 'refused-r1-bare-leaf-unscoped',
            '$.reasonCode', 'a-bare-spelling-was-matched-against-the-project-wide-qualified-name-table-and-no-import-of-the-source-file-reaches-the-target-file')
    WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL AND NOT (${EXEMPT_SQL})`,
)
const unbindBefore = raw.prepare(
  `UPDATE brain_relationship
      SET target_symbol_id = NULL, is_cross_file = 0,
          metadata = json_set(COALESCE(metadata,'{}'),
            '$.bindingPolicy', 'refused-r1-bare-leaf-unscoped',
            '$.reasonCode', 'a-bare-spelling-was-matched-against-the-project-wide-qualified-name-table-and-no-import-of-the-source-file-reaches-the-target-file')
    WHERE id = ? AND project_id = ? AND target_symbol_id IS NOT NULL`,
)

// Re-bind from the same table strategy 1 uses, then re-run the gate with the exemption. This is
// the shape of the shipped fix: the pass does not stop deciding, it stops discarding rows that
// carry their own evidence.
raw
  .prepare(
    `UPDATE brain_relationship
        SET target_symbol_id = _res_qname.symbol_id,
            metadata = json_set(COALESCE(metadata,'{}'), '$.bindingBasis', 'r1-qualified-name'),
            is_cross_file = 1
      FROM _res_qname
      WHERE brain_relationship.target_external = _res_qname.qualified_name
        AND brain_relationship.target_symbol_id IS NULL
        AND brain_relationship.target_external IS NOT NULL
        AND brain_relationship.project_id = ?`,
  )
  .run(pid)
const rebound = boundPhp()

// Run the SAME loop the real pass runs, over the SAME population query, so only the UNBIND
// predicate differs. Reachability is re-derived from the row's own search, as the pass does.
const rows = raw
  .prepare(
    `SELECT r.id AS id, r.target_external AS te
       FROM brain_relationship r
      WHERE r.project_id = ?
        AND json_extract(r.metadata, '$.bindingBasis') = 'r1-qualified-name'
        AND instr(r.target_external, '.') = 0
        AND r.is_cross_file = 1`,
  )
  .all(pid) as Array<{ id: string; te: string }>

let gateScanned = 0
let gateWithdrawnWith = 0
for (const row of rows) {
  gateScanned++
  // Reachability on php is the branch that cannot match; treat every scanned row as
  // unreachable so the exemption is the ONLY thing standing between the row and the unbind.
  // That is the worst case for the exemption — the gate is at full strength.
  const res = unbindNow.run(row.id, pid)
  const changes = Number(res.changes ?? 0)
  if (changes > 0) gateWithdrawnWith++
}
const AFTER_FIX = boundPhp()

// ── (c)/(d) the controls: rows the fix must NOT save ────────────────────────────────────────
// A synthetic row whose target names nothing must stay refused, and a synthetic row whose target
// IS a real qualified_name but whose source file does not record it must stay refused.
const realQname = (raw
  .prepare(`SELECT qualified_name AS q FROM brain_symbol WHERE project_id = ? AND qualified_name IS NOT NULL AND instr(qualified_name, char(92)) > 0 LIMIT 1`)
  .get(pid) as any)?.q as string
const synthTarget = `ZZ\\NoSuch\\Thing\\Unresolvable`
const controls: Array<{ label: string; target: string; mustBind: boolean }> = [
  { label: "(c) target names NOTHING at all", target: synthTarget, mustBind: false },
  { label: "(d) target IS a real qualified_name but the file never imports it", target: realQname, mustBind: false },
]
const ctlOk: string[] = []
for (const ctl of controls) {
  const id = `${pid}:rel:verifY-ctl:${ctl.label.length}:${ctl.label}`
  raw.prepare(
    `INSERT OR REPLACE INTO brain_relationship
       (id, project_id, source_symbol_id, target_symbol_id, source_external, target_external,
        relationship_type, confidence, is_cross_file, metadata)
     VALUES (?, ?, NULL, NULL, 'verifY/control.php', ?, 'imports', 0.5, 1, '{}')`,
  ).run(id, pid, ctl.target)
  // bind it the way strategy 1 would (it cannot bind "names nothing", so bind manually for (d))
  const target = raw
    .prepare(`SELECT id AS i FROM brain_symbol WHERE project_id = ? AND qualified_name = ? LIMIT 1`)
    .get(pid, ctl.target) as any
  if (target?.i) {
    raw.prepare(
      `UPDATE brain_relationship SET target_symbol_id = ?, metadata = json_set('{}','$.bindingBasis','r1-qualified-name')
        WHERE id = ?`,
    ).run(target.i, id)
  }
  const r = unbindNow.run(id, pid)
  const stillBound = one(`SELECT COUNT(*) c FROM brain_relationship WHERE id = ? AND target_symbol_id IS NOT NULL`, id)
  ctlOk.push(`${ctl.label}: bound-after-gate=${stillBound}`)
  void r
}

const ctlStillBoundNamesNothing = one(
  `SELECT COUNT(*) c FROM brain_relationship WHERE project_id = ? AND source_external = 'verifY/control.php'
     AND target_external = ? AND target_symbol_id IS NOT NULL`,
  pid,
  synthTarget,
)
const ctlStillBoundNoImport = one(
  `SELECT COUNT(*) c FROM brain_relationship WHERE project_id = ? AND source_external = 'verifY/control.php'
     AND target_external = ? AND target_symbol_id IS NOT NULL`,
  pid,
  realQname,
)

console.log(`  bound php file-level rows, before the fix         ${BEFORE}`)
console.log(`  re-bound by strategy 1                           ${rebound}`)
console.log(`  gate scanned (population query, same as the pass) ${gateScanned}`)
console.log(`  withdrawn even WITH the exemption                ${gateWithdrawnWith}`)
console.log(`  bound php file-level rows, after the fix         ${AFTER_FIX}`)
console.log(`  PREDICTED (exemption's own four clauses, measured pre-fix) ${predicted}`)
console.log(`     of which the naive "any exact qualified_name" census would be ${predictedAll} (+${predictedAll - predicted} no-backslash rows the exemption declines)`)
console.log("")

check(
  "(b) non-vacuous AND on-target: the fix binds the population it predicted",
  AFTER_FIX > 5000 && Math.abs(AFTER_FIX - predicted) <= 1,
  `${BEFORE} -> ${AFTER_FIX}; predicted ${predicted}, delta ${AFTER_FIX - predicted}. The fix bound the ` +
    `population its four evidence clauses describe and declined the ${predictedAll - predicted} rows that carry ` +
    `an exact qualified_name but no namespace spelling. Above 5,000 is the non-vacuity floor count alone cannot give.`,
)
check(
  "(c) CONTROL: a row whose target names NOTHING stays unbound",
  ctlStillBoundNamesNothing === 0,
  `synthetic target ${JSON.stringify(synthTarget)} remains unbound after the gate runs with the exemption on.`,
)
check(
  "(d) CONTROL: a real qualified_name the source file never imports stays unbound",
  ctlStillBoundNoImport === 0,
  `synthetic row targeting ${JSON.stringify(realQname)} from a file with no import of it: ` +
    `the exemption requires the source file's own brain_import row, so it is still refused.`,
)
check(
  "the gate is still ON: it withdraws rows the exemption does not cover",
  gateWithdrawnWith > 0 && AFTER_FIX < rebound,
  `of ${gateScanned} rows the gate scanned it still withdrew ${gateWithdrawnWith}; ` +
    `the exemption saved ${rebound - AFTER_FIX} of ${rebound}. A bypass would withdraw 0.`,
)

// ── report ──────────────────────────────────────────────────────────────────────────────────
console.log("")
const failed = results.filter(r => !r.ok)
console.log(`${results.length - failed.length}/${results.length} checks passed`)
for (const r of results) if (!r.ok) console.log(`  FAILED: ${r.name} — ${r.detail}`)
console.log("")
console.log(ctlOk.join("\n"))

raw.close()
for (const suffix of ["", "-wal", "-shm"]) fs.rmSync(work + suffix, { force: true })
process.exit(failed.length === 0 ? 0 : 1)
