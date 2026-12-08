// FALSIFY THE IMPORT-PROVABLE REBIND — three seeds into a store copy.
// A pass that binds anything imported is the "bind by name alone" failure. Each seed states the
// verdict it MUST produce; any misclassification fails the run.
import Database from 'better-sqlite3'
import { applyJsImportProvableRebind } from '<corpus-root>/mcp/backbencher-brain/src/ast/js-import-provable-rebind.ts'

const db = new Database(process.argv[2])
const PID = process.argv[3]
const fails = []

// SEED 1 — AMBIGUITY. Give one file a SECOND resolved import of the same local name pointing at a
// DIFFERENT symbol. The pass must refuse every row of that file for that name.
const f = db.prepare("SELECT id FROM brain_file WHERE relative_path='src/moment.js'").get().id
db.prepare(`INSERT INTO brain_import (id, project_id, file_id, imported_name, imported_as,
            import_path, import_type, is_external, resolved_symbol_id)
            VALUES (?,?,?,?,?,?,?,0,?)`).run(
  PID+':src/moment.js:import:dup', PID, f, 'now', null, './lib/moment/now#dup', 'named',
  db.prepare("SELECT id FROM brain_symbol WHERE name='updateLocale' LIMIT 1").get().id)

let res = applyJsImportProvableRebind(db, PID)
const nowRows = db.prepare(`SELECT COUNT(*) c FROM brain_relationship
  WHERE json_extract(metadata,'$.bindingPolicy')='rebound-js-import-provable'
    AND target_external='now' AND id LIKE '%src/moment.js%'`).get().c
console.log(`SEED 1 ambiguity: reported ambiguous=${res.ambiguous}, 'now' rebinds in src/moment.js=${nowRows}`)
if (nowRows > 0) fails.push('SEED 1: bound an AMBIGUOUS name (two resolved imports, different symbols)')
if (res.ambiguous === 0) fails.push('SEED 1: ambiguity guard never fired — test is vacuous')

// SEED 2 — SHADOWING. A local declaration of the imported name means the LOCAL wins; the pass must
// not bind the import over it.
db.prepare("DELETE FROM brain_import WHERE id=?").run(PID+':src/moment.js:import:dup')
db.prepare(`INSERT INTO brain_symbol (id, project_id, file_id, name, qualified_name, symbol_type,
            line_start, line_end, is_declaration) VALUES (?,?,?,?,?,?,?,?,1)`).run(
  PID+':src/moment.js:now#local', PID, f, 'now', 'src/moment.js:now#local', 'function', 900, 901)
db.prepare(`DELETE FROM brain_relationship WHERE json_extract(metadata,'$.bindingPolicy')='rebound-js-import-provable'
            AND target_external='now' AND id LIKE '%src/moment.js%'`).run()
res = applyJsImportProvableRebind(db, PID)
const shadowed = db.prepare(`SELECT COUNT(*) c FROM brain_relationship
  WHERE json_extract(metadata,'$.bindingPolicy')='rebound-js-import-provable'
    AND target_external='now' AND id LIKE '%src/moment.js%'`).get().c
console.log(`SEED 2 shadowing: shadowedByLocal=${res.shadowedByLocal}, 'now' rebinds=${shadowed}`)
if (shadowed > 0) fails.push('SEED 2: bound the IMPORT while the file declares the name locally')
if (res.shadowedByLocal === 0) fails.push('SEED 2: shadow guard never fired — test is vacuous')

// SEED 3 — REACH. Every rebind must point at the symbol its import recorded, in the imported file.
db.prepare("DELETE FROM brain_symbol WHERE id=?").run(PID+':src/moment.js:now#local')
const bad = db.prepare(`SELECT COUNT(*) c FROM brain_relationship r
  JOIN brain_symbol ts ON ts.id=r.target_symbol_id
  JOIN brain_file tf ON tf.id=ts.file_id
  JOIN brain_file sf ON sf.id = (
      SELECT id FROM brain_file WHERE relative_path = CASE WHEN r.id LIKE '%:rel:file:%'
        THEN substr(r.id, length(r.project_id)+11, instr(substr(r.id, length(r.project_id)+11), ':')-1)
        ELSE '' END)
  WHERE json_extract(r.metadata,'$.bindingPolicy')='rebound-js-import-provable'
    AND tf.id = sf.id`).get().c
console.log(`SEED 3 reach: rebinds pointing at the row's OWN file=${bad}`)
if (bad > 0) fails.push(`SEED 3: ${bad} rebinds point at the row's own file, not the imported module`)

const total = db.prepare(`SELECT COUNT(*) c FROM brain_relationship
  WHERE json_extract(metadata,'$.bindingPolicy')='rebound-js-import-provable'`).get().c
console.log(`control: total rebinds present = ${total}`)
if (total === 0) fails.push('CONTROL: pass rebound nothing at all — test is vacuous')

db.close()
if (fails.length) { console.error('FALSIFICATION FAILED:'); fails.forEach(x => console.error('  '+x)); process.exit(1) }
console.log('\nFALSIFICATION PASSED — ambiguity refused, shadowing refused, every rebind is cross-file')
