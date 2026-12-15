/**
 * FALSIFICATION of the ruby module-owner pass — BOTH DIRECTIONS, on a copy of the live store.
 *
 *   npx tsx validation/ruby-lane/module-owner-falsification.ts <brain.db>
 *
 * Four arms, because a pass that always binds and a pass that never binds are both defects:
 *
 *   A. POSITIVE      a planted row whose owner IS a single module declaring one callable member
 *                    -> must bind, and must land on THAT declaration
 *   B. AMBIGUOUS     a planted row whose owner names TWO modules
 *                    -> must NOT bind (two modules is a guess)
 *   C. NO-MEMBER     a planted row whose module declares no member of that name
 *                    -> must NOT bind
 *   D. NON-CALLABLE  a planted row whose module declares only a property (attr_accessor)
 *                    -> must NOT bind (this pass does not admit properties into `calls`)
 *
 * A/B/C/D together mean the pass binds on evidence and only on evidence. The positive arm alone
 * would pass a pass that binds everything; the negatives alone would pass a pass that binds nothing.
 */
import Database from "better-sqlite3"
import { copyFileSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { resolveRubyModuleOwners, RUBY_MODULE_OWNER_BASIS } from "../../src/ast/ruby-module-owner-resolution"

const src = process.argv[2]
if (!src) { console.error("usage: module-owner-falsification.ts <brain.db>"); process.exit(2) }
const dir = mkdtempSync(join(tmpdir(), "rbmod-"))
const dbPath = join(dir, "brain.db")
copyFileSync(src, dbPath)
const db = new Database(dbPath)
const pid = (db.prepare("SELECT project_id p FROM brain_index_status WHERE project_id<>'__schema__' LIMIT 1").get() as any).p

// Find a REAL module with exactly one callable member, and a second module name that is shared.
const single = db.prepare(`
  SELECT m.id oid, m.name mname, s.name mleaf
    FROM brain_symbol m
    JOIN brain_symbol s ON s.owner_symbol_id = m.id
   WHERE m.project_id = ? AND m.symbol_type = 'module'
     AND s.symbol_type IN ('method','function','constructor')
     AND (SELECT COUNT(*) FROM brain_symbol m2 WHERE m2.project_id=m.project_id AND m2.symbol_type='module' AND m2.name=m.name) = 1
     AND (SELECT COUNT(*) FROM brain_symbol s2 WHERE s2.owner_symbol_id=m.id AND s2.name=s.name
            AND s2.symbol_type IN ('method','function','constructor')) = 1
   LIMIT 1`).get(pid) as any
const shared = db.prepare(`
  SELECT name FROM brain_symbol WHERE project_id=? AND symbol_type='module'
   GROUP BY name HAVING COUNT(*) > 1 LIMIT 1`).get(pid) as any
const propOnly = db.prepare(`
  SELECT m.name mname, s.name mleaf FROM brain_symbol m
    JOIN brain_symbol s ON s.owner_symbol_id = m.id
   WHERE m.project_id = ? AND m.symbol_type='module' AND s.symbol_type='property'
     AND NOT EXISTS (SELECT 1 FROM brain_symbol s2 WHERE s2.owner_symbol_id=m.id AND s2.name=s.name
                      AND s2.symbol_type IN ('method','function','constructor'))
   LIMIT 1`).get(pid) as any

if (!single) { console.log("SKIP — no single-member module in this store"); db.close(); rmSync(dir,{recursive:true,force:true}); process.exit(0) }


const ins = db.prepare(`INSERT INTO brain_relationship
  (id, project_id, source_symbol_id, target_symbol_id, relationship_type, target_external, line_number, confidence, metadata, is_cross_file)
  VALUES (?,?,?,NULL,'calls',?,1,0.9, json(?),0)`)
// THE SOURCE MUST BE A RUBY SOURCE. The pass's own door is `lower(sf.language)='ruby'`, so a
// planted row hung off a yaml module is refused by design — the first version of this harness did
// exactly that and the POSITIVE arm failed for the harness's reason, not the pass's.
const srcSym = (db.prepare(`SELECT s.id FROM brain_symbol s JOIN brain_file f ON f.id=s.file_id
   WHERE s.project_id=? AND lower(COALESCE(f.language,''))='ruby' LIMIT 1`).get(pid) as any)?.id
const P = `${pid}:rel:FAKE:`
const mk = (tag: string, leaf: string, owner: string) =>
  ins.run(P + tag, pid, srcSym, leaf, JSON.stringify({ owner, bindingPolicy: "withdrawn-owner-without-provable-member" }))

mk("A", single.mleaf, single.mname)
if (shared?.name) mk("B", "anything", shared.name)
mk("C", "no_such_member_zzq", single.mname)
if (propOnly) mk("D", propOnly.mleaf, propOnly.mname)

const out = resolveRubyModuleOwners(db as any, pid)
const get = (t: string) => db.prepare(`SELECT target_symbol_id t, json_extract(metadata,'$.bindingBasis') b,
  json_extract(metadata,'$.bindingPolicy') p FROM brain_relationship WHERE id=?`).get(P + t) as any
const expected = db.prepare("SELECT id FROM brain_symbol WHERE project_id=? AND owner_symbol_id=? AND name=? AND symbol_type IN ('method','function','constructor')")
  .get(pid, single.oid, single.mleaf) as any

let ok = true
const check = (label: string, got: boolean, want: boolean, extra = "") => {
  const pass = got === want; ok = ok && pass
  console.log(`  ${pass ? "PASS" : "FAIL"}  ${label.padEnd(52)} bound=${String(got).padEnd(5)} want=${want} ${extra}`)
}
console.log(`FALSIFICATION (module=${single.mname}, member=${single.mleaf})`)
const a = get("A")
check("A POSITIVE: single module, one callable member", a?.t !== null, true)
check("  A landed on the INTENDED declaration", String(a?.t) === String(expected?.id), true)
check("  A cleared the withdrawal policy", a?.p === null, true)
check("  A recorded its basis", a?.b === RUBY_MODULE_OWNER_BASIS, true)
if (shared?.name) check("B AMBIGUOUS: two modules share the owner name", get("B")?.t !== null, false)
check("C NO-MEMBER: module declares no such member", get("C")?.t !== null, false)
if (propOnly) check("D NON-CALLABLE: only a property (attr_accessor)", get("D")?.t !== null, false)
console.log(`\npass result: ${JSON.stringify(out)}`)
console.log(`\nFALSIFICATION: ${ok ? "PASS — binds on evidence, refuses without" : "FAIL"}`)
if (!ok) process.exitCode = 1
db.close(); rmSync(dir, { recursive: true, force: true })
