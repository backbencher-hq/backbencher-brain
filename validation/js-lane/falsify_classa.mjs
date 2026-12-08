// FALSIFY THE SAME-FILE PREFERENCE — seed known-BAD rows and prove the pass refuses them.
// A preference pass that rebinds anything with a matching name is the exact "bind by name alone"
// failure this campaign forbids. The ambiguity guard and the import guard must both bite.
import Database from 'better-sqlite3'
import { applyJsSameFilePreference } from '<corpus-root>/mcp/backbencher-brain/src/ast/js-same-file-preference.ts'
import fs from 'node:fs'

const SRC = process.argv[2], PID = process.argv[3]
const db = new Database(SRC)
const fails = []

// SEED 1 — AMBIGUOUS: a file that declares the name twice must NOT be rebound.
db.exec(`DROP TABLE IF EXISTS _seed`)
// Seed the duplicate into the file whose rows we then check: benchmarks/compare.js declares
// createTest ONCE, so its rows are legitimately rebindable. Adding a second declaration there is
// what makes the name genuinely ambiguous, and THAT is the population the guard must refuse.
const f = db.prepare("SELECT id FROM brain_file WHERE relative_path='benchmarks/compare.js'").get().id
db.prepare(`INSERT INTO brain_symbol (id, project_id, file_id, name, qualified_name, symbol_type, line_start, line_end, is_declaration)
            VALUES (?,?,?,?,?,?,?,?,1)`).run(PID+':benchmarks/compare.js:createTest#dup', PID, f, 'createTest',
            'benchmarks/compare.js:createTest#dup', 'function', 900, 901)
const before = db.prepare("SELECT COUNT(*) c FROM brain_relationship WHERE json_extract(metadata,'$.bindingPolicy')='rebound-js-same-file-declaration'").get().c
const res = applyJsSameFilePreference(db, PID)
const amb = db.prepare(`SELECT COUNT(*) c FROM brain_relationship r
  WHERE json_extract(r.metadata,'$.bindingPolicy')='rebound-js-same-file-declaration'
    AND r.id LIKE '%benchmarks/compare.js:createTest%'`).get().c
console.log(`SEED 1 ambiguity: ambiguous=${res.ambiguous}, createTest rebound rows in compare.js=${amb}`)
if (amb > 0) fails.push('SEED 1: rebound an AMBIGUOUS name that its file declares twice')
if (res.ambiguous === 0) fails.push('SEED 1: the ambiguity guard never fired (test is vacuous)')

// SEED 2 — the pass must have rebound the UNIQUE case on the same run.
console.log(`rebound total=${res.rebound} (fromWithdrawn=${res.reboundFromWithdrawn}, fromCrossFile=${res.reboundFromCrossFile})`)
if (res.rebound === 0) fails.push('SEED 2: pass rebound nothing at all (test is vacuous)')
const ok = db.prepare(`SELECT COUNT(*) c FROM brain_relationship r JOIN brain_symbol ts ON ts.id=r.target_symbol_id
  JOIN brain_file tf ON tf.id=ts.file_id
  WHERE json_extract(r.metadata,'$.bindingPolicy')='rebound-js-same-file-declaration'
    AND tf.relative_path != (CASE WHEN r.id LIKE '%:rel:file:%'
        THEN substr(r.id, length(r.project_id)+11, instr(substr(r.id, length(r.project_id)+11), ':')-1) ELSE '' END)`).get().c
console.log(`rebinds whose target is NOT in the row's own file: ${ok}`)
if (ok > 0) fails.push(`SEED 3: ${ok} rebinds point OUTSIDE the row's own file`)

// cleanup the seeded duplicate
db.prepare("DELETE FROM brain_symbol WHERE id=?").run(PID+':benchmarks/compare.js:createTest#dup')
db.close()
if (fails.length) { console.error('FALSIFICATION FAILED:'); fails.forEach(x=>console.error('  '+x)); process.exit(1) }
console.log('\nFALSIFICATION PASSED — ambiguity guard bites, unique case rebounds, every rebind is same-file')
